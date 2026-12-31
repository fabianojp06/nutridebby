import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoTenant } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import { adminActions, cobrancaConfig, tenants } from '@/db/schema';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { rodarMotor } from '@/modules/assinatura/motor';
import { bloqueioLiberado } from '@/modules/assinatura/maquina';
import {
  definirBloqueio,
  definirConsultoriosDeTeste,
  definirNotaFiscal,
  lerConfigCompletaDaCobranca,
  ligarCobranca,
  PAGAMENTO_DISPONIVEL,
  previaDaLigacao,
  prontoParaCobrar,
  type ConfigDaCobranca,
} from './cobranca';
import { reativarConta, suspenderConta } from './suspensao';

// O clone não tem as tabelas do pg-boss (o produtor as cria no banco compartilhado): a suspensão e a reativação enfileiram
// o job da agenda pela transação (`fromDrizzle(tx)`), então aqui a fila só confirma o envio. O assunto é a assinatura.
vi.mock('@/jobs/boss', () => ({ getBoss: async () => ({ send: async () => randomUUID() }), stopBoss: async () => undefined }));

// A ligação varre TODAS as contas e grava a chave global da cobrança: um banco clonado só para este arquivo (test/ddl.ts,
// molde do motor.test.ts), para não pôr em teste as contas dos outros arquivos que rodam em paralelo.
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
// Cada teste começa com a cobrança desligada e nenhuma conta elegível nem isenta pela admin (as das fixtures e dos testes
// anteriores ficam isentas, sem DPA e sem a marca).
beforeEach(async () => {
  // (E3-09a) a nota fiscal configurada e o bloqueio desligado: o ponto de partida de quem pode ligar
  await dono.execute(
    sql`update cobranca_config set ligada_em = null, ligada_por = null, bloqueio_ligado = false, consultorios_de_teste = '{}',
        nf_servico_id = 'svc_1', nf_servico_codigo = null, nf_servico_nome = 'Licença de software', nf_aliquota_iss = 2.5, nf_descricao = 'Assinatura do NutriDeby'`,
  );
  await dono.execute(
    sql`update tenants set assinatura_estado = 'isenta', plano = null, assinatura_pausa_de = null, assinatura_pausa_dias = null, assinatura_isenta_pela_admin = false, dpa_aceito_em = null, status = 'ativa'`,
  );
});

// 23:30 de 09/03 em Brasília (02:30 UTC do dia 10): o dia do início do teste é o 09/03 (Review Focus 1)
const AGORA = new Date('2027-03-10T02:30:00Z');
const COM_PAGAMENTO = { pagamentoDisponivel: true, asaas: { ambiente: 'producao' as const } };
const admin = randomUUID();

type Conta = { id: string; nome: string };
async function conta(c: { dpa?: boolean; status?: 'ativa' | 'suspensa'; isentaPelaAdmin?: boolean } = {}): Promise<Conta> {
  const nome = `Consultório ${randomUUID().slice(0, 6)}`;
  const T = await novoTenant(app.db, nome);
  await dono
    .update(tenants)
    .set({ dpaAceitoEm: c.dpa === false ? null : new Date('2027-01-05T12:00:00Z'), status: c.status ?? 'ativa', assinaturaIsentaPelaAdmin: c.isentaPelaAdmin ?? false })
    .where(eq(tenants.id, T.tenantId));
  return { id: T.tenantId, nome };
}
const linha = async (id: string) => (await dono.select().from(tenants).where(eq(tenants.id, id)))[0];
const config = async () => (await dono.select().from(cobrancaConfig))[0];
const ligacoes = async () => (await dono.select().from(adminActions).where(eq(adminActions.acao, 'ligar_cobranca'))).length;

async function cenario() {
  const elegivel = await conta();
  const debby = await conta({ isentaPelaAdmin: true });
  const semDpa = await conta({ dpa: false });
  const suspensa = await conta({ status: 'suspensa' });
  return { elegivel, debby, semDpa, suspensa };
}

describe('PAGAMENTO_DISPONIVEL (rev.)', () => {
  it('E3-03: com a tela de pagamento, o pagamento está disponível', () => {
    expect(PAGAMENTO_DISPONIVEL).toBe(true);
  });
});

describe('previaDaLigacao (E2-08)', () => {
  it('separa quem entra em teste, as isentas pela admin, as sem convite aceito e as suspensas', async () => {
    const c = await cenario();
    const p = await previaDaLigacao(app.db);
    expect(p.entramEmTeste).toEqual([c.elegivel]);
    expect(p.isentasPelaAdmin).toEqual([c.debby]);
    expect(p.semConviteAceito).toEqual(expect.arrayContaining([c.semDpa]));
    expect(p.semConviteAceito.map((x) => x.id)).not.toContain(c.elegivel.id);
    expect(p.suspensas).toEqual([c.suspensa]);
  });
});

describe('ligarCobranca (E2-08)', () => {
  it('liga: as elegíveis vão a `teste` com a data da ligação; a isenta pela admin, a sem DPA e a suspensa ficam isentas', async () => {
    const c = await cenario();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO)).toEqual({ ok: true, emTeste: 1 });
    const t = await linha(c.elegivel.id);
    expect([t.assinaturaEstado, t.assinaturaEstadoEm.toISOString(), t.assinaturaCicloRef]).toEqual(['teste', AGORA.toISOString(), '2027-03-09']);
    for (const x of [c.debby, c.semDpa, c.suspensa]) expect((await linha(x.id)).assinaturaEstado).toBe('isenta');
    const cfg = await config();
    expect([cfg.ligadaEm?.toISOString(), cfg.ligadaPor, cfg.bloqueioLigado]).toEqual([AGORA.toISOString(), admin, false]);
    const [acao] = await dono.select().from(adminActions).where(eq(adminActions.acao, 'ligar_cobranca')).orderBy(sql`criado_em desc`).limit(1);
    expect(acao).toMatchObject({ adminUserId: admin, origem: 'admin', alvoTenantId: null });
  });

  it('a segunda ligação dá erro com a data da primeira e não muda nada', async () => {
    await cenario();
    await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO);
    const nova = await conta();
    const antes = await ligacoes();
    const r = await ligarCobranca(app.db, { adminUserId: randomUUID(), agora: new Date('2027-03-20T12:00:00Z') }, COM_PAGAMENTO);
    expect(r).toEqual({ erro: 'A cobrança já está ligada desde 09/03/2027.' });
    expect((await linha(nova.id)).assinaturaEstado).toBe('isenta');
    expect((await config()).ligadaEm?.toISOString()).toBe(AGORA.toISOString());
    expect(await ligacoes()).toBe(antes);
  });

  it('(rev.) sem o pagamento disponível: erro e nada muda', async () => {
    const c = await cenario();
    const antes = await ligacoes();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, { pagamentoDisponivel: false })).toEqual({
      erro: 'A cobrança só pode ser ligada quando o pagamento pelo NutriDeby estiver disponível.',
    });
    expect((await linha(c.elegivel.id)).assinaturaEstado).toBe('isenta');
    expect((await config()).ligadaEm).toBeNull();
    expect(await ligacoes()).toBe(antes);
  });

  it('(rev.) sem nenhuma conta isenta pela admin: erro e nada muda', async () => {
    const elegivel = await conta();
    const antes = await ligacoes();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO)).toEqual({ erro: 'Marque antes como Isenta as contas que não serão cobradas.' });
    expect((await linha(elegivel.id)).assinaturaEstado).toBe('isenta');
    expect((await config()).ligadaEm).toBeNull();
    expect(await ligacoes()).toBe(antes);
  });
});

describe('reativarConta com a cobrança ligada (rev.)', () => {
  it('a suspensa no dia da ligação fica isenta e vai a `teste` na reativação', async () => {
    const c = await cenario();
    await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO);
    expect((await linha(c.suspensa.id)).assinaturaEstado).toBe('isenta');
    await reativarConta(c.suspensa.id, admin, app.db);
    const t = await linha(c.suspensa.id);
    expect([t.status, t.assinaturaEstado, t.assinaturaCicloRef]).toEqual(['ativa', 'teste', hojeNoFuso('America/Sao_Paulo')]);
    expect(Date.now() - t.assinaturaEstadoEm.getTime()).toBeLessThan(60_000);
  });

  it('reativar a isenta pela admin, ou sem a cobrança ligada, mantém isenta', async () => {
    const debby = await conta({ isentaPelaAdmin: true, status: 'suspensa' });
    const semLigacao = await conta({ status: 'suspensa' });
    await reativarConta(semLigacao.id, admin, app.db);
    expect((await linha(semLigacao.id)).assinaturaEstado).toBe('isenta');
    await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO);
    await reativarConta(debby.id, admin, app.db);
    expect((await linha(debby.id)).assinaturaEstado).toBe('isenta');
    // a suspensão de novo não muda a assinatura
    await suspenderConta(debby.id, admin, app.db);
    expect((await linha(debby.id)).assinaturaEstado).toBe('isenta');
  });
});


// --- E3-09a --------------------------------------------------------------------------------------------------------------

const CONFIG: ConfigDaCobranca = {
  ligadaEm: null, bloqueioLigado: false, nfServicoId: 'svc_1', nfServicoCodigo: null, nfServicoNome: 'Licença de software', nfAliquotaIss: 2.5, nfDescricao: 'Assinatura', consultoriosDeTeste: [],
};

describe('prontoParaCobrar (Review Focus 5, §12.12)', () => {
  it('só com o Asaas de produção e a nota configurada', () => {
    expect(prontoParaCobrar(CONFIG, { ambiente: 'producao' })).toEqual({ ok: true });
    expect(prontoParaCobrar({ ...CONFIG, nfServicoId: null, nfServicoCodigo: '1.05' }, { ambiente: 'producao' })).toEqual({ ok: true });
  });
  it('sem o Asaas ou com o sandbox: a recusa da produção, antes da nota', () => {
    const erro = { erro: 'A cobrança só pode ser ligada com o Asaas de produção configurado.' };
    expect(prontoParaCobrar(CONFIG, null)).toEqual(erro);
    expect(prontoParaCobrar(CONFIG, { ambiente: 'sandbox' })).toEqual(erro);
    expect(prontoParaCobrar({ ...CONFIG, nfServicoNome: null }, { ambiente: 'sandbox' })).toEqual(erro);
  });
  it('sem o nome do serviço ou sem os dois códigos: manda configurar a nota', () => {
    const erro = { erro: 'Configure antes a nota fiscal, na seção Nota fiscal.' };
    expect(prontoParaCobrar({ ...CONFIG, nfServicoNome: null }, { ambiente: 'producao' })).toEqual(erro);
    expect(prontoParaCobrar({ ...CONFIG, nfServicoNome: '  ' }, { ambiente: 'producao' })).toEqual(erro);
    expect(prontoParaCobrar({ ...CONFIG, nfServicoId: null, nfServicoCodigo: null }, { ambiente: 'producao' })).toEqual(erro);
  });
});

describe('ligarCobranca com o Asaas e a nota (E3-09a)', () => {
  it('com o sandbox, sem o Asaas ou sem a nota: erro e nada muda', async () => {
    const c = await cenario();
    const antes = await ligacoes();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, { pagamentoDisponivel: true, asaas: { ambiente: 'sandbox' } })).toEqual({ erro: 'A cobrança só pode ser ligada com o Asaas de produção configurado.' });
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, { pagamentoDisponivel: true })).toEqual({ erro: 'A cobrança só pode ser ligada com o Asaas de produção configurado.' });
    await dono.execute(sql`update cobranca_config set nf_servico_nome = null`);
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO)).toEqual({ erro: 'Configure antes a nota fiscal, na seção Nota fiscal.' });
    expect((await linha(c.elegivel.id)).assinaturaEstado).toBe('isenta');
    expect((await config()).ligadaEm).toBeNull();
    expect(await ligacoes()).toBe(antes);
  });

  it('com produção e a nota: liga', async () => {
    await cenario();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO)).toEqual({ ok: true, emTeste: 1 });
    expect((await config()).ligadaEm?.toISOString()).toBe(AGORA.toISOString());
  });
});

describe('definirBloqueio (E3-09a, §7 trava 3)', () => {
  const ligadaEm = AGORA; // 09/03/2027 em Brasília: o 7º dia é 16/03
  const acoes = async (acao: string) => (await dono.select().from(adminActions).where(eq(adminActions.acao, acao))).length;
  async function cobrancaLigada() {
    await cenario();
    await ligarCobranca(app.db, { adminUserId: admin, agora: ligadaEm }, COM_PAGAMENTO);
  }

  it('com a cobrança desligada: "Ligue antes a cobrança." e nada grava', async () => {
    const antes = await acoes('ligar_bloqueio');
    expect(await definirBloqueio(app.db, { adminUserId: admin, ligado: true, agora: new Date('2027-04-01T12:00:00Z') })).toEqual({ erro: 'Ligue antes a cobrança.' });
    expect((await config()).bloqueioLigado).toBe(false);
    expect(await acoes('ligar_bloqueio')).toBe(antes);
  });

  it('no 6º dia: erro com a data do 7º; nada muda', async () => {
    await cobrancaLigada();
    const antes = await acoes('ligar_bloqueio');
    const r = await definirBloqueio(app.db, { adminUserId: admin, ligado: true, agora: new Date('2027-03-15T14:00:00Z') });
    expect(r).toEqual({ erro: 'O bloqueio automático só pode ser ligado depois da semana só avisando, a partir de 16/03/2027.' });
    expect((await config()).bloqueioLigado).toBe(false);
    expect(await acoes('ligar_bloqueio')).toBe(antes);
  });

  it('no 7º dia: liga e grava `ligar_bloqueio`; desligar grava `desligar_bloqueio`', async () => {
    await cobrancaLigada();
    const antes = [await acoes('ligar_bloqueio'), await acoes('desligar_bloqueio')];
    expect(await definirBloqueio(app.db, { adminUserId: admin, ligado: true, agora: new Date('2027-03-16T11:00:00Z') })).toEqual({ ok: true });
    expect((await config()).bloqueioLigado).toBe(true);
    expect(await acoes('ligar_bloqueio')).toBe(antes[0] + 1);
    expect(await definirBloqueio(app.db, { adminUserId: admin, ligado: false, agora: new Date('2027-03-17T11:00:00Z') })).toEqual({ ok: true });
    expect((await config()).bloqueioLigado).toBe(false);
    expect(await acoes('desligar_bloqueio')).toBe(antes[1] + 1);
  });

  it('desligar vale sempre, até com a cobrança desligada', async () => {
    expect(await definirBloqueio(app.db, { adminUserId: admin, ligado: false, agora: AGORA })).toEqual({ ok: true });
  });

  it('com `bloqueio_ligado` o motor da E2 bloqueia no dia seguinte: o teste vencido vai a só exportar', async () => {
    await cobrancaLigada();
    // a conta no teste desde 40 dias antes de 17/03 (o teste dura 30 dias)
    const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
    await dono.update(tenants).set({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date('2027-02-05T15:00:00Z'), assinaturaCicloRef: '2027-02-05', status: 'ativa' }).where(eq(tenants.id, T.tenantId));
    const dia17 = new Date('2027-03-17T11:00:00Z'); // 08:00 de Brasília
    // dia 16, só avisando: o motor segura
    await rodarMotor(app.db, new Date('2027-03-16T11:00:00Z'), { enfileirar: async () => undefined, appUrl: 'https://app.teste.dev' });
    expect((await linha(T.tenantId)).assinaturaEstado).toBe('teste');
    await definirBloqueio(app.db, { adminUserId: admin, ligado: true, agora: new Date('2027-03-16T15:00:00Z') });
    expect(bloqueioLiberado(await lerConfigCompletaDaCobranca(dono), dia17)).toBe(true);
    await rodarMotor(app.db, dia17, { enfileirar: async () => undefined, appUrl: 'https://app.teste.dev' });
    expect((await linha(T.tenantId)).assinaturaEstado).toBe('so_exportar');
  });
});

describe('definirNotaFiscal (E3-09a)', () => {
  const dados = { servicoId: 'svc_9', servicoCodigo: '1.05', servicoNome: 'Licenciamento de software', aliquotaIss: 2, descricao: 'Assinatura do NutriDeby' };
  const acoes = async () => (await dono.select().from(adminActions).where(eq(adminActions.acao, 'configurar_nota_fiscal'))).length;

  it('grava os cinco campos e a ação `configurar_nota_fiscal`', async () => {
    const antes = await acoes();
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados })).toEqual({ ok: true });
    expect(await lerConfigCompletaDaCobranca(dono)).toMatchObject({ nfServicoId: 'svc_9', nfServicoCodigo: '1.05', nfServicoNome: 'Licenciamento de software', nfAliquotaIss: 2, nfDescricao: 'Assinatura do NutriDeby' });
    expect(await acoes()).toBe(antes + 1);
  });

  it('um dos códigos basta: o vazio vira nulo', async () => {
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, servicoId: '  ', servicoCodigo: '1.05' })).toEqual({ ok: true });
    expect(await lerConfigCompletaDaCobranca(dono)).toMatchObject({ nfServicoId: null, nfServicoCodigo: '1.05' });
  });

  it('recusa alíquota fora de 0 a 5, nome e descrição vazios e a falta dos dois códigos, sem gravar', async () => {
    const antes = await acoes();
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, aliquotaIss: 6 })).toEqual({ erro: 'A alíquota do ISS vai de 0 a 5%.' });
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, aliquotaIss: -1 })).toEqual({ erro: 'A alíquota do ISS vai de 0 a 5%.' });
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, aliquotaIss: Number.NaN })).toEqual({ erro: 'A alíquota do ISS vai de 0 a 5%.' });
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, servicoNome: ' ' })).toEqual({ erro: 'Informe o nome do serviço.' });
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, descricao: '' })).toEqual({ erro: 'Informe a descrição na nota.' });
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, servicoId: null, servicoCodigo: null })).toEqual({ erro: 'Informe o código do serviço no Asaas ou o código do serviço municipal.' });
    expect(await acoes()).toBe(antes);
    expect((await lerConfigCompletaDaCobranca(dono)).nfServicoId).toBe('svc_1');
  });

  it('aceita as bordas 0 e 5', async () => {
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, aliquotaIss: 0 })).toEqual({ ok: true });
    expect(await definirNotaFiscal(app.db, { adminUserId: admin, ...dados, aliquotaIss: 5 })).toEqual({ ok: true });
    expect((await lerConfigCompletaDaCobranca(dono)).nfAliquotaIss).toBe(5);
  });
});

describe('definirConsultoriosDeTeste (Decisão 28)', () => {
  const acoes = async () => (await dono.select().from(adminActions).where(eq(adminActions.acao, 'definir_consultorios_teste'))).length;

  it('com um id inexistente (ou que não é uuid): erro e nada grava', async () => {
    const a = await conta();
    const antes = await acoes();
    expect(await definirConsultoriosDeTeste(app.db, { adminUserId: admin, tenantIds: [a.id, randomUUID()] })).toEqual({ erro: 'Um dos consultórios escolhidos não existe.' });
    expect(await definirConsultoriosDeTeste(app.db, { adminUserId: admin, tenantIds: ['não-é-uuid'] })).toEqual({ erro: 'Um dos consultórios escolhidos não existe.' });
    expect((await lerConfigCompletaDaCobranca(dono)).consultoriosDeTeste).toEqual([]);
    expect(await acoes()).toBe(antes);
  });

  it('com ids válidos grava a lista (sem repetidos) e a ação; a lista vazia limpa', async () => {
    const a = await conta();
    const b = await conta();
    const antes = await acoes();
    expect(await definirConsultoriosDeTeste(app.db, { adminUserId: admin, tenantIds: [a.id, b.id, a.id] })).toEqual({ ok: true });
    expect([...(await lerConfigCompletaDaCobranca(dono)).consultoriosDeTeste].sort()).toEqual([a.id, b.id].sort());
    expect(await acoes()).toBe(antes + 1);
    expect(await definirConsultoriosDeTeste(app.db, { adminUserId: admin, tenantIds: [] })).toEqual({ ok: true });
    expect((await lerConfigCompletaDaCobranca(dono)).consultoriosDeTeste).toEqual([]);
  });
});
