import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import type { Db, Tx } from '@/db/client';
import * as schema from '@/db/schema';
import { assinaturaAvisos, assinaturaHistorico, cobrancas, patients, storedFiles, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { logger } from '@/lib/logger';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { lerConfigDaCobranca } from '@/modules/plataforma/cobranca';
import { emailsDosAdmins } from '@/modules/plataforma/monitoramento';
import { EXPORTACAO_COMPLETA_PATH } from './acesso';
import { FUSO_DA_COBRANCA } from './maquina';
import { rodarMotor } from './motor';

// O motor varre TODAS as contas e lê a chave global da cobrança: um banco clonado só para este arquivo (test/ddl.ts), para
// não mexer nas contas dos outros arquivos que rodam em paralelo no banco compartilhado.
const banco = bancoProprioParaDdl();
let app: { pool: Pool; db: Db };
let dono: Db;
beforeAll(() => {
  app = makeDb(banco.appUrl);
  dono = drizzle({ client: banco.pool, schema }) as unknown as Db;
});
afterAll(async () => {
  await app.pool.end();
});
// Cada teste começa com a cobrança desligada e nenhuma conta elegível (as dos testes anteriores voltam a isenta).
afterEach(async () => {
  await dono.execute(sql`update cobranca_config set ligada_em = null, bloqueio_ligado = false`);
  await dono.execute(sql`update tenants set assinatura_estado = 'isenta', assinatura_pausa_de = null, assinatura_pausa_dias = null, status = 'ativa'`);
});

const APP = 'https://app.teste.dev';
const AGORA = new Date('2027-03-10T11:00:00Z'); // 08:00 de Brasília
const LIGADA = new Date('2027-03-01T12:00:00Z'); // 9 dias antes
const diasAntes = (n: number) => new Date(AGORA.getTime() - n * 86_400_000);

async function config(c: { ligadaEm: Date | null; bloqueioLigado?: boolean }) {
  await dono.execute(sql`update cobranca_config set ligada_em = ${c.ligadaEm?.toISOString() ?? null}, bloqueio_ligado = ${c.bloqueioLigado ?? false}`);
}

type Conta = { tenantId: string; nome: string; email: string };

async function conta(c: {
  estado: EstadoAssinatura;
  estadoEm: Date;
  plano?: string;
  periodoFim?: string;
  status?: string;
  pausaDe?: string;
  pausaDias?: number;
}): Promise<Conta> {
  const nome = `Consultório ${randomUUID().slice(0, 6)}`;
  const T = await novoTenant(app.db, nome);
  await dono
    .update(tenants)
    .set({
      assinaturaEstado: c.estado,
      assinaturaEstadoEm: c.estadoEm,
      plano: c.plano ?? null,
      assinaturaPeriodoFim: c.periodoFim ?? null,
      assinaturaCicloRef: c.estado === 'em_atraso' && c.periodoFim ? c.periodoFim : hojeNoFuso(FUSO_DA_COBRANCA, c.estadoEm),
      assinaturaPausaDe: c.pausaDe ?? null,
      assinaturaPausaDias: c.pausaDias ?? null,
      status: c.status ?? 'ativa',
    })
    .where(eq(tenants.id, T.tenantId));
  const [u] = await app.db.select({ email: user.email }).from(user).where(eq(user.tenantId, T.tenantId));
  return { tenantId: T.tenantId, nome, email: u.email };
}

function caixa(falharPara?: string) {
  const enviados: EmailMessage[] = [];
  return {
    enviados,
    // a mesma assinatura do `enfileirar` do motor; o `tx` não importa ao teste
    enfileirar: async (msg: EmailMessage, tx: Tx) => {
      expect(tx).toBeDefined();
      if (msg.para === falharPara) throw new Error(`fila fora para ${msg.para}`);
      enviados.push(msg);
    },
  };
}

const rodar = (cx: ReturnType<typeof caixa>, agora = AGORA) => rodarMotor(app.db, agora, { enfileirar: cx.enfileirar, appUrl: APP });

const avisosDe = async (tenantId: string) =>
  (await dono.select().from(assinaturaAvisos).where(eq(assinaturaAvisos.tenantId, tenantId)).orderBy(asc(assinaturaAvisos.tipo))).map((a) => ({
    tipo: a.tipo,
    referencia: a.referencia,
    situacao: a.situacao,
  }));
const historicoDe = async (tenantId: string) =>
  (await dono.select().from(assinaturaHistorico).where(eq(assinaturaHistorico.tenantId, tenantId))).map((h) => ({ dia: h.dia, tipo: h.tipo, de: h.de, para: h.para }));
const linha = async (tenantId: string) => (await dono.select().from(tenants).where(eq(tenants.id, tenantId)))[0];

describe('lerConfigDaCobranca', () => {
  it('nasce desligada e lê o que a admin gravou', async () => {
    expect(await lerConfigDaCobranca(app.db)).toEqual({ ligadaEm: null, bloqueioLigado: false });
    await config({ ligadaEm: LIGADA, bloqueioLigado: true });
    expect(await lerConfigDaCobranca(app.db)).toEqual({ ligadaEm: LIGADA, bloqueioLigado: true });
  });
});

describe('rodarMotor (E2-02)', () => {
  it('adormecido: com a cobrança desligada, nenhuma mudança e nenhum aviso', async () => {
    const A = await conta({ estado: 'teste', estadoEm: diasAntes(20) });
    const B = await conta({ estado: 'ativa', plano: 'consultorio', estadoEm: diasAntes(40), periodoFim: '2027-03-01' });
    const cx = caixa();
    expect(await rodar(cx)).toEqual({ mudaram: [], seguradas: [], avisos: 0, aguardandoEliminacao: [], falhas: [], modo: 'so_avisa' });
    expect(cx.enviados).toEqual([]);
    expect(await avisosDe(A.tenantId)).toEqual([]);
    expect((await linha(B.tenantId)).assinaturaEstado).toBe('ativa');
  });

  it('teste no dia 20: um assinatura_aviso teste_20 para cada e-mail da nutricionista e uma linha `enviado`', async () => {
    await config({ ligadaEm: LIGADA });
    const A = await conta({ estado: 'teste', estadoEm: diasAntes(20) });
    const outra = `nutri2-${randomUUID().slice(0, 8)}@teste.dev`;
    await app.db.insert(user).values({ id: randomUUID(), name: 'Outra', email: outra, appRole: 'nutri', tenantId: A.tenantId });
    const cx = caixa();
    const r = await rodar(cx);
    expect(r).toMatchObject({ avisos: 1, mudaram: [], seguradas: [], falhas: [], modo: 'so_avisa' });
    expect(cx.enviados.map((m) => m.para).sort()).toEqual([A.email, outra].sort());
    for (const m of cx.enviados)
      expect(m).toEqual({ tipo: 'assinatura_aviso', para: m.para, aviso: 'teste_20', consultorio: A.nome, ate: '20/03/2027', link: `${APP}/painel/configuracoes/plano` });
    expect(await avisosDe(A.tenantId)).toEqual([{ tipo: 'teste_20', referencia: '2027-02-18', situacao: 'enviado' }]);
  });

  describe('Review Focus 2: o motor roda duas vezes no mesmo dia', () => {
    it('a segunda execução com o mesmo `agora` dá 0 aviso e 0 mudança', async () => {
      await config({ ligadaEm: LIGADA });
      const A = await conta({ estado: 'teste', estadoEm: diasAntes(20) });
      const B = await conta({ estado: 'ativa', plano: 'consultorio', estadoEm: diasAntes(40), periodoFim: '2027-03-09' });
      const r1 = await rodar(caixa());
      expect(r1.avisos).toBe(2); // teste_20 de A e atraso_1 de B
      expect(r1.mudaram).toEqual([{ tenantId: B.tenantId, nome: B.nome, de: 'ativa', para: 'em_atraso' }]);
      const cx2 = caixa();
      const r2 = await rodar(cx2);
      expect(r2).toMatchObject({ avisos: 0, mudaram: [], falhas: [] });
      expect(cx2.enviados).toEqual([]);
      expect((await linha(B.tenantId)).assinaturaEstado).toBe('em_atraso');
      expect(await avisosDe(A.tenantId)).toHaveLength(1);
    });

    it('a primeira execução derrubada no meio (o e-mail da segunda conta falha): a primeira conta não repete; a segunda sai na nova tentativa', async () => {
      await config({ ligadaEm: LIGADA });
      const A = await conta({ estado: 'teste', estadoEm: diasAntes(20) });
      const B = await conta({ estado: 'teste', estadoEm: diasAntes(20) });
      const aviso = vi.spyOn(logger, 'warn');
      const cx1 = caixa(B.email);
      const r1 = await rodar(cx1);
      expect(r1.avisos).toBe(1);
      expect(r1.falhas).toEqual([{ tenantId: B.tenantId, nome: B.nome }]);
      expect(cx1.enviados.map((m) => m.para)).toEqual([A.email]);
      expect(await avisosDe(B.tenantId)).toEqual([]); // a transação da conta B voltou atrás inteira
      expect(await historicoDe(B.tenantId)).toEqual([{ dia: '2027-03-10', tipo: 'falhou', de: 'teste', para: null }]);
      // RNF-11: o log da falha leva só o nome do erro (a mensagem tinha o e-mail)
      const chamadas = JSON.stringify(aviso.mock.calls);
      expect(chamadas).not.toContain(B.email);
      expect(chamadas).toContain('"erro":"Error"');
      aviso.mockRestore();

      const cx2 = caixa();
      const r2 = await rodar(cx2);
      expect(r2).toMatchObject({ avisos: 1, falhas: [] });
      expect(cx2.enviados.map((m) => m.para)).toEqual([B.email]);
      expect(await avisosDe(A.tenantId)).toHaveLength(1);
      expect(await avisosDe(B.tenantId)).toEqual([{ tipo: 'teste_20', referencia: '2027-02-18', situacao: 'enviado' }]);

      const cx3 = caixa();
      expect((await rodar(cx3)).avisos).toBe(0);
      expect(cx3.enviados).toEqual([]);
    });
  });

  describe('só avisa', () => {
    it('teste no dia 31 com o bloqueio desligado continua `teste` e vai para `seguradas`', async () => {
      await config({ ligadaEm: LIGADA, bloqueioLigado: false });
      const A = await conta({ estado: 'teste', estadoEm: diasAntes(31) });
      const r = await rodar(caixa());
      expect(r.mudaram).toEqual([]);
      expect(r.seguradas).toEqual([{ tenantId: A.tenantId, nome: A.nome, para: 'so_exportar' }]);
      expect(r.modo).toBe('so_avisa');
      expect((await linha(A.tenantId)).assinaturaEstado).toBe('teste');
    });

    it('com a chave ligada há menos de 7 dias, continua segurada', async () => {
      await config({ ligadaEm: diasAntes(6), bloqueioLigado: true });
      const A = await conta({ estado: 'teste', estadoEm: diasAntes(31) });
      const r = await rodar(caixa());
      expect(r).toMatchObject({ mudaram: [], seguradas: [{ tenantId: A.tenantId, nome: A.nome, para: 'so_exportar' }], modo: 'so_avisa' });
    });

    it('com a chave ligada e 7 dias depois da ligação, vai a `so_exportar` e sai `exportar_0` (os do teste ficam pulados)', async () => {
      await config({ ligadaEm: LIGADA, bloqueioLigado: true });
      const A = await conta({ estado: 'teste', estadoEm: diasAntes(31) });
      const cx = caixa();
      const r = await rodar(cx);
      expect(r.modo).toBe('bloqueio');
      expect(r.mudaram).toEqual([{ tenantId: A.tenantId, nome: A.nome, de: 'teste', para: 'so_exportar' }]);
      expect(r.seguradas).toEqual([]);
      expect(r.avisos).toBe(1);
      expect(cx.enviados).toEqual([
        { tipo: 'assinatura_aviso', para: A.email, aviso: 'exportar_0', consultorio: A.nome, ate: '08/04/2027', link: `${APP}${EXPORTACAO_COMPLETA_PATH}` },
      ]);
      const t = await linha(A.tenantId);
      expect([t.assinaturaEstado, t.assinaturaEstadoEm.toISOString(), t.assinaturaCicloRef]).toEqual(['so_exportar', AGORA.toISOString(), '2027-03-10']);
      expect(await avisosDe(A.tenantId)).toEqual([
        { tipo: 'exportar_0', referencia: '2027-03-10', situacao: 'enviado' },
        { tipo: 'teste_20', referencia: '2027-02-07', situacao: 'pulado' },
        { tipo: 'teste_27', referencia: '2027-02-07', situacao: 'pulado' },
        { tipo: 'teste_30', referencia: '2027-02-07', situacao: 'pulado' },
      ]);
    });
  });

  it('ativa vencida: `periodo_fim` ontem leva a `em_atraso` mesmo no modo só avisa, e o `atraso_1` sai no mesmo dia', async () => {
    await config({ ligadaEm: LIGADA, bloqueioLigado: false });
    const A = await conta({ estado: 'ativa', plano: 'consultorio', estadoEm: diasAntes(40), periodoFim: '2027-03-09' });
    const cx = caixa();
    const r = await rodar(cx);
    expect(r).toMatchObject({ modo: 'so_avisa', mudaram: [{ tenantId: A.tenantId, nome: A.nome, de: 'ativa', para: 'em_atraso' }], seguradas: [], avisos: 1 });
    const t = await linha(A.tenantId);
    expect([t.assinaturaEstado, t.assinaturaCicloRef, t.assinaturaPeriodoFim]).toEqual(['em_atraso', '2027-03-09', '2027-03-09']);
    expect(cx.enviados).toEqual([
      { tipo: 'assinatura_aviso', para: A.email, aviso: 'atraso_1', consultorio: A.nome, ate: '16/03/2027', link: `${APP}/painel/configuracoes/plano` },
    ]);
    expect(await avisosDe(A.tenantId)).toEqual([{ tipo: 'atraso_1', referencia: '2027-03-09', situacao: 'enviado' }]);
  });

  it('histórico: cada transição e cada segurada gravam uma linha; a segunda execução do dia não grava outra', async () => {
    await config({ ligadaEm: LIGADA });
    const A = await conta({ estado: 'ativa', plano: 'consultorio', estadoEm: diasAntes(40), periodoFim: '2027-03-09' });
    const B = await conta({ estado: 'teste', estadoEm: diasAntes(31) });
    const C = await conta({ estado: 'teste', estadoEm: diasAntes(20) });
    await rodar(caixa());
    await rodar(caixa());
    expect(await historicoDe(A.tenantId)).toEqual([{ dia: '2027-03-10', tipo: 'mudou', de: 'ativa', para: 'em_atraso' }]);
    expect(await historicoDe(B.tenantId)).toEqual([{ dia: '2027-03-10', tipo: 'segurada', de: 'teste', para: 'so_exportar' }]);
    expect(await historicoDe(C.tenantId)).toEqual([]); // só o aviso: nada para o resumo
  });

  it('suspensa, isenta e pausada são puladas', async () => {
    await config({ ligadaEm: LIGADA, bloqueioLigado: true });
    const S = await conta({ estado: 'teste', estadoEm: diasAntes(31), status: 'suspensa' });
    const I = await conta({ estado: 'isenta', estadoEm: diasAntes(31) });
    const P = await conta({ estado: 'pausada', estadoEm: diasAntes(31), pausaDe: 'teste', pausaDias: 10 });
    const cx = caixa();
    const r = await rodar(cx);
    expect(r).toEqual({ mudaram: [], seguradas: [], avisos: 0, aguardandoEliminacao: [], falhas: [], modo: 'bloqueio' });
    expect(cx.enviados).toEqual([]);
    for (const c of [S, I, P]) {
      expect(await avisosDe(c.tenantId)).toEqual([]);
      expect(await historicoDe(c.tenantId)).toEqual([]);
    }
    expect([(await linha(S.tenantId)).assinaturaEstado, (await linha(I.tenantId)).assinaturaEstado, (await linha(P.tenantId)).assinaturaEstado]).toEqual(['teste', 'isenta', 'pausada']);
  });

  it('a conta encerrada entra em `aguardandoEliminacao` todo dia, sem aviso', async () => {
    await config({ ligadaEm: LIGADA });
    const E = await conta({ estado: 'encerrada', estadoEm: diasAntes(3) });
    const cx = caixa();
    const r = await rodar(cx);
    expect(r.aguardandoEliminacao).toEqual([{ tenantId: E.tenantId, nome: E.nome }]);
    expect(r.avisos).toBe(0);
    expect(cx.enviados).toEqual([]);
  });
});

describe('conta encerrada: inventário aos admins, sem eliminar nada (E2-07)', () => {
  const NOME_SECRETO = 'Paciente Secreta do Inventário';

  async function admins(): Promise<string[]> {
    for (let i = 0; i < 2; i++) {
      const id = randomUUID();
      await dono.insert(user).values({ id, name: `Admin ${i}`, email: `adm-${id.slice(0, 8)}@teste.dev`, appRole: 'admin' });
    }
    return (await emailsDosAdmins(app.db)).sort();
  }

  async function encerrando(diasNoSoExportar = 30) {
    const E = await conta({ estado: 'so_exportar', estadoEm: diasAntes(diasNoSoExportar) });
    const T = { tenantId: E.tenantId, role: 'nutri' as const, actorUserId: randomUUID() };
    await novoPaciente(app.db, T, { nome: NOME_SECRETO });
    await novoPaciente(app.db, T, { nome: 'Outra Paciente' });
    for (const bytes of [1_048_576, 1_048_576])
      await dono.insert(storedFiles).values({ tenantId: E.tenantId, tipo: 'logo', caminho: `teste/${randomUUID()}`, bytes, mime: 'image/png' });
    return E;
  }

  it('a entrada em `encerrada` grava o inventário e manda um `eliminacao_pendente` a cada admin; a segunda execução não repete', async () => {
    await config({ ligadaEm: LIGADA, bloqueioLigado: true });
    const para = await admins();
    const E = await encerrando();
    const cx = caixa();
    const r = await rodar(cx);
    expect(r.mudaram).toEqual([{ tenantId: E.tenantId, nome: E.nome, de: 'so_exportar', para: 'encerrada' }]);
    expect(r.aguardandoEliminacao).toEqual([{ tenantId: E.tenantId, nome: E.nome }]);
    const t = await linha(E.tenantId);
    expect(t.assinaturaEstado).toBe('encerrada');
    expect(t.eliminacaoAvisadaEm?.toISOString()).toBe(AGORA.toISOString());
    const inventario = { pacientes: 2, consultas: 0, arquivos: 2, bytes: 2_097_152, lancamentos: 0 };
    expect(t.eliminacaoInventario).toEqual(inventario);
    expect(t.dadosEliminadosEm).toBeNull();

    const pendentes = cx.enviados.filter((m) => m.tipo === 'eliminacao_pendente');
    expect(pendentes.map((m) => m.para).sort()).toEqual(para);
    for (const m of pendentes) expect(m).toEqual({ tipo: 'eliminacao_pendente', para: m.para, consultorio: E.nome, inventario, link: `${APP}/admin/contas/${E.tenantId}` });
    expect(cx.enviados.filter((m) => m.tipo === 'assinatura_aviso')).toEqual([
      expect.objectContaining({ para: E.email, aviso: 'encerrada_0', consultorio: E.nome }),
    ]);
    // E2-09 (revisão, rev1 nº6): a conta encerrada não abre nada (sessão em /indisponivel, login recusado): o aviso vai sem botão
    const encerrada = cx.enviados.find((m) => m.tipo === 'assinatura_aviso' && m.aviso === 'encerrada_0');
    expect(encerrada).not.toHaveProperty('link');
    // nenhum dado de paciente no e-mail
    expect(JSON.stringify(cx.enviados)).not.toContain(NOME_SECRETO);

    const cx2 = caixa();
    const r2 = await rodar(cx2);
    expect(r2.mudaram).toEqual([]);
    expect(r2.aguardandoEliminacao).toEqual([{ tenantId: E.tenantId, nome: E.nome }]);
    expect(cx2.enviados).toEqual([]);
    expect((await linha(E.tenantId)).eliminacaoAvisadaEm?.toISOString()).toBe(AGORA.toISOString());
  });

  it('a falha no e-mail de um admin volta a transição inteira (sem inventário nem encerrada); a nova tentativa grava tudo', async () => {
    await config({ ligadaEm: LIGADA, bloqueioLigado: true });
    const [primeiro] = await admins();
    const E = await encerrando();
    const r = await rodar(caixa(primeiro));
    expect(r.falhas).toEqual([{ tenantId: E.tenantId, nome: E.nome }]);
    const t = await linha(E.tenantId);
    expect([t.assinaturaEstado, t.eliminacaoAvisadaEm, t.eliminacaoInventario]).toEqual(['so_exportar', null, null]);
    const cx2 = caixa();
    await rodar(cx2);
    expect(cx2.enviados.filter((m) => m.tipo === 'eliminacao_pendente').map((m) => m.para)).toContain(primeiro);
    expect((await linha(E.tenantId)).assinaturaEstado).toBe('encerrada');
  });

  it('sem nenhuma ação, nada é apagado depois de 90 dias de motor', async () => {
    await config({ ligadaEm: LIGADA, bloqueioLigado: true });
    await admins();
    const E = await encerrando(29);
    const contar = async () => ({
      pacientes: (await dono.select({ id: patients.id }).from(patients).where(eq(patients.tenantId, E.tenantId))).length,
      arquivos: (await dono.select({ id: storedFiles.id }).from(storedFiles).where(eq(storedFiles.tenantId, E.tenantId))).length,
      conta: (await dono.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, E.tenantId))).length,
    });
    expect(await contar()).toEqual({ pacientes: 2, arquivos: 2, conta: 1 });
    const cx = caixa();
    for (let d = 0; d < 90; d++) await rodar(cx, new Date(AGORA.getTime() + d * 86_400_000));
    expect(await contar()).toEqual({ pacientes: 2, arquivos: 2, conta: 1 });
    const t = await linha(E.tenantId);
    expect([t.assinaturaEstado, t.dadosEliminadosEm]).toEqual(['encerrada', null]);
    const [p] = await dono.select({ nome: patients.nome }).from(patients).where(eq(patients.nome, NOME_SECRETO));
    expect(p?.nome).toBe(NOME_SECRETO); // nem anonimizado
    // o pedido aos admins saiu uma vez só, no dia da entrada em `encerrada`
    expect(new Set(cx.enviados.filter((m) => m.tipo === 'eliminacao_pendente').map((m) => m.para)).size).toBe(cx.enviados.filter((m) => m.tipo === 'eliminacao_pendente').length);
  });
});

describe('marcador do motor (Decisão 11 b)', () => {
  it('nenhum arquivo de src/ (fora dos testes) cita `app.assinatura_motor`, salvo o motor, o comentário do schema e a decisão da guarda do banco', () => {
    const raiz = path.resolve(import.meta.dirname, '../../..');
    const achados: string[] = [];
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        const p = path.join(dir, nome);
        if (statSync(p).isDirectory()) varrer(p);
        else if (/\.(ts|tsx|js|mjs|sql)$/.test(nome) && !/\.test\.tsx?$/.test(nome) && readFileSync(p, 'utf8').includes('app.assinatura_motor'))
          achados.push(path.relative(raiz, p));
      }
    };
    varrer(path.join(raiz, 'src'));
    expect(achados.sort()).toEqual(['src/db/rls-guard.ts', 'src/db/schema/platform.ts', 'src/modules/assinatura/motor.ts']);
    expect(readFileSync(path.join(raiz, 'src/modules/assinatura/motor.ts'), 'utf8').match(/set_config\('app\.assinatura_motor'/g)).toHaveLength(1);
  });

  it('E3 (Task 4): só o motor e a aplicação do pagamento (`src/modules/cobranca/aplicar.ts`) chamam `ligarMarcadorDoMotor(`; arquivo novo que chama quebra aqui', () => {
    const raiz = path.resolve(import.meta.dirname, '../../..');
    const achados: string[] = [];
    const varrer = (dir: string) => {
      for (const nome of readdirSync(dir)) {
        const p = path.join(dir, nome);
        if (statSync(p).isDirectory()) varrer(p);
        else if (/\.(ts|tsx|js|mjs)$/.test(nome) && !/\.test\.tsx?$/.test(nome) && /ligarMarcadorDoMotor\(/.test(readFileSync(p, 'utf8'))) achados.push(path.relative(raiz, p));
      }
    };
    varrer(path.join(raiz, 'src'));
    expect(achados.sort()).toEqual(['src/modules/assinatura/motor.ts', 'src/modules/cobranca/aplicar.ts']);
  });
});

describe('E3-04 (Task 6): compensação do boleto, renovação cancelada e a assinatura do Asaas no motor', () => {
  // Bloqueio liberado: a chave ligada bem antes, com o bloqueio ligado
  const liberar = () => config({ ligadaEm: new Date('2027-01-01T12:00:00Z'), bloqueioLigado: true });
  const as8 = (dia: string) => new Date(`${dia}T11:00:00Z`); // 08:00 de Brasília
  type Job = { fila: string; dados: Record<string, string> };
  const rodarE3 = (cx: ReturnType<typeof caixa>, dia: string, jobs: Job[] = []) =>
    rodarMotor(app.db, as8(dia), {
      enfileirar: cx.enfileirar,
      appUrl: APP,
      ambiente: 'sandbox',
      enfileirarJob: async (j, tx) => {
        expect(tx).toBeDefined();
        jobs.push(j as Job);
      },
    });

  async function boleto(tenantId: string, vencimento: string, status: 'pendente' | 'vencida' | 'cancelada' = 'pendente') {
    await withTenant(
      { tenantId, role: 'worker' },
      (tx) =>
        tx.insert(cobrancas).values({
          tenantId,
          ambiente: 'sandbox',
          tipo: 'periodo',
          plano: 'consultorio',
          ciclo: 'mensal',
          forma: 'boleto',
          valorCentavos: 8990,
          vencimento,
          status,
          asaasId: `pay_motor_${randomUUID().slice(0, 12)}`,
        }),
      app.db,
    );
  }

  it('Review Focus 4: em atraso com fim 29/01 e um boleto vencendo na sexta 05/02 (véspera do Carnaval) só vai a só exportar em 13/02', async () => {
    await liberar();
    const A = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    await boleto(A.tenantId, '2027-02-05');
    const cx = caixa();
    await rodarE3(cx, '2027-02-06'); // dia 8 do atraso
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('em_atraso');
    await rodarE3(cx, '2027-02-12'); // 05/02 + 3 dias úteis (08 e 09/02 são Carnaval)
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('em_atraso');
    const r = await rodarE3(cx, '2027-02-13');
    expect(r.mudaram).toEqual([{ tenantId: A.tenantId, nome: A.nome, de: 'em_atraso', para: 'so_exportar' }]);
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('so_exportar');
  });

  it('(revisão final) o boleto pedido de novo não adia o só exportar além do primeiro do ciclo', async () => {
    await liberar();
    // em atraso com fim 29/01 (sem boleto, só exportar em 06/02). A: três pedidos, cada um cancelando o anterior; o 1º
    // vence 02/02 (+ 3 dias úteis = 05/02, antes do dia 8): nenhum segura. B: dois pedidos; o 1º vence 04/02 (+ 3 dias
    // úteis = 11/02, Carnaval em 08 e 09/02): segura até 11/02, não até o 2º (12/02 + 3 dias úteis = 17/02)
    const A = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    await boleto(A.tenantId, '2027-02-02', 'cancelada');
    await boleto(A.tenantId, '2027-02-05', 'cancelada');
    await boleto(A.tenantId, '2027-02-12');
    const B = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    await boleto(B.tenantId, '2027-02-04', 'cancelada');
    await boleto(B.tenantId, '2027-02-12');
    const cx = caixa();
    await rodarE3(cx, '2027-02-06');
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('so_exportar');
    expect((await linha(B.tenantId)).assinaturaEstado).toBe('em_atraso');
    await rodarE3(cx, '2027-02-11');
    expect((await linha(B.tenantId)).assinaturaEstado).toBe('em_atraso');
    await rodarE3(cx, '2027-02-12');
    expect((await linha(B.tenantId)).assinaturaEstado).toBe('so_exportar');
  });

  it('sem o boleto, a conta em atraso vai a só exportar no dia 8; sem o Asaas (ambiente nulo), o boleto não segura', async () => {
    await liberar();
    const A = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    const B = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    await boleto(B.tenantId, '2027-02-05');
    const cx = caixa();
    await rodarMotor(app.db, as8('2027-02-06'), { enfileirar: cx.enfileirar, appUrl: APP, ambiente: null, enfileirarJob: async () => undefined });
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('so_exportar');
    expect((await linha(B.tenantId)).assinaturaEstado).toBe('so_exportar');
  });

  it('o boleto de outro consultório não segura esta conta', async () => {
    await liberar();
    const A = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    const B = await conta({ estado: 'ativa', plano: 'consultorio', estadoEm: new Date('2027-01-01T11:00:00Z'), periodoFim: '2027-03-01' });
    await boleto(B.tenantId, '2027-02-05');
    await rodarE3(caixa(), '2027-02-06');
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('so_exportar');
    expect((await linha(B.tenantId)).assinaturaEstado).toBe('ativa');
  });

  it('com a renovação cancelada e o período vencido, a ativa vai a só exportar (não a em atraso)', async () => {
    await liberar();
    const A = await conta({ estado: 'ativa', plano: 'consultorio', estadoEm: new Date('2027-01-01T11:00:00Z'), periodoFim: '2027-03-09' });
    await dono.update(tenants).set({ assinaturaRenovacaoCanceladaEm: new Date('2027-02-20T15:00:00Z') }).where(eq(tenants.id, A.tenantId));
    const r = await rodarE3(caixa(), '2027-03-10');
    expect(r.mudaram).toEqual([{ tenantId: A.tenantId, nome: A.nome, de: 'ativa', para: 'so_exportar' }]);
  });

  it('(rev. 2) a ida a só exportar de conta com assinatura do Asaas enfileira o asaas-assinatura-cancelar na mesma transação; sem assinatura, nada', async () => {
    await liberar();
    const A = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    const B = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-30T11:00:00Z'), periodoFim: '2027-01-29' });
    await dono.update(tenants).set({ asaasAmbiente: 'sandbox', asaasClienteId: `cus_m_${randomUUID().slice(0, 8)}`, asaasAssinaturaId: 'sub_do_motor' }).where(eq(tenants.id, A.tenantId));
    const jobs: Job[] = [];
    await rodarE3(caixa(), '2027-02-06', jobs);
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('so_exportar');
    expect((await linha(B.tenantId)).assinaturaEstado).toBe('so_exportar');
    expect(jobs).toEqual([{ fila: 'asaas-assinatura-cancelar', dados: { tenantId: A.tenantId, assinaturaId: 'sub_do_motor' } }]);
    // a segunda execução do dia não enfileira de novo (não há transição)
    await rodarE3(caixa(), '2027-02-06', jobs);
    expect(jobs).toHaveLength(1);
  });

  it('(revisão final) o fim do teste com o mensal no cartão pedido pela tela ontem não enfileira o cancelamento; a sobra da renovação do atraso, sim', async () => {
    await liberar();
    const comAssinatura = async (tenantId: string, assinaturaId: string) =>
      dono.update(tenants).set({ asaasAmbiente: 'sandbox', asaasClienteId: `cus_m_${randomUUID().slice(0, 8)}`, asaasAssinaturaId: assinaturaId }).where(eq(tenants.id, tenantId));
    const daAssinatura = async (tenantId: string, assinaturaId: string, l: { vencimento: string; status: 'pendente' | 'vencida'; daTela: boolean }) => {
      const [u] = await app.db.select({ id: user.id }).from(user).where(eq(user.tenantId, tenantId));
      await withTenant(
        { tenantId, role: 'worker' },
        (tx) =>
          tx.insert(cobrancas).values({
            tenantId,
            ambiente: 'sandbox',
            tipo: 'periodo',
            plano: 'consultorio',
            ciclo: 'mensal',
            forma: 'cartao',
            valorCentavos: 8990,
            vencimento: l.vencimento,
            status: l.status,
            asaasId: `pay_motor_${randomUUID().slice(0, 12)}`,
            asaasAssinaturaId: assinaturaId,
            solicitadoPor: l.daTela ? u.id : null,
          }),
        app.db,
      );
    };
    // teste desde 05/01: o dia 31 é 05/02; o pedido do cartão foi ontem (04/02), a fatura venceu ontem
    const T = await conta({ estado: 'teste', estadoEm: as8('2027-01-05') });
    await comAssinatura(T.tenantId, 'sub_da_tela');
    await daAssinatura(T.tenantId, 'sub_da_tela', { vencimento: '2027-02-04', status: 'vencida', daTela: true });
    // em atraso com fim 28/01 (dia 8 = 05/02): a cobrança vencida é a da renovação (sem `solicitado_por`), não um pedido
    const A = await conta({ estado: 'em_atraso', plano: 'consultorio', estadoEm: new Date('2027-01-29T11:00:00Z'), periodoFim: '2027-01-28' });
    await comAssinatura(A.tenantId, 'sub_da_renovacao');
    await daAssinatura(A.tenantId, 'sub_da_renovacao', { vencimento: '2027-01-28', status: 'vencida', daTela: false });

    const jobs: Job[] = [];
    await rodarE3(caixa(), '2027-02-05', jobs);
    expect((await linha(T.tenantId)).assinaturaEstado).toBe('so_exportar');
    expect((await linha(A.tenantId)).assinaturaEstado).toBe('so_exportar');
    expect(jobs).toEqual([{ fila: 'asaas-assinatura-cancelar', dados: { tenantId: A.tenantId, assinaturaId: 'sub_da_renovacao' } }]);
  });
});
