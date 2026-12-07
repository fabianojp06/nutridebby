import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente } from '../../../../test/pacientes';
import { autorizacaoNoBanco, pdfDeTeste } from '../../../../test/ia';
import { cenaDeBia, relatorioPendente as relatorioDaFabrica, reservaDaTarefa, tarefaDe } from '../../../../test/bia';
import { anthropometry, anthropometryFiles, iaTarefas, iaUso, patients, storedFiles } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { AUTORIZACAO_IA_USOS_1_2 } from '../textos-legais';
import { registrarRetiradaPelaNutri } from '../autorizacao';
import { entradaDoFormulario, ImportacaoRecusada, origemCalculada, registrarAntropometria, type Importacao } from '@/modules/pacientes/antropometria';
import { relatorioPendente as retomar } from './conferencia';
import { validarRespostaBia } from './resposta';
import { RESPOSTA_SANDBOX_BIA } from '../provedor-sandbox';

/**
 * Plano 21B (T7, RN-650, RN-651, RN-668, RN-670, US-642): o "Salvar" com a importação — valores, origem por valor e laudo numa
 * transação só, na ordem INSERT da avaliação → encerramento da tarefa → INSERT do laudo. Nenhuma chamada à IA.
 */
const h = vi.hoisted(() => ({ removerFalha: false }));
vi.mock('@/modules/ia/bioimpedancia/pedido', async (orig) => {
  const real = await orig<typeof import('@/modules/ia/bioimpedancia/pedido')>();
  return { ...real, removerRelatorio: vi.fn(async (...a: Parameters<typeof real.removerRelatorio>) => (h.removerFalha ? Promise.reject(new Error('falha forçada')) : real.removerRelatorio(...a))) };
});
const app = makeDb(inject('appDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-bia-grav-'));
afterAll(async () => {
  await app.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});
const agora = new Date();

const IDS_OK = ['peso_kg', 'perc_gordura', 'massa_gorda_kg', 'perc_massa_magra', 'massa_magra_kg', 'perc_agua', 'agua_kg', 'gordura_visceral_nivel', 'idade_metabolica'];
const FORM = {
  data: '2026-09-01', pesoKg: '81,2', alturaCm: '170', fase: 'adulto', metodo: 'bioimpedancia', bia_equipamento: 'Balança fictícia B-100',
  bia_perc_gordura: '24,4', bia_massa_gorda_kg: '19,8', bia_perc_massa_magra: '75,6', bia_massa_magra_kg: '61,4', bia_perc_agua: '55,1', bia_agua_kg: '44,7', bia_gordura_visceral_nivel: '7', bia_idade_metabolica: '34',
};
const resultado = () => {
  const v = validarRespostaBia(JSON.parse(JSON.stringify(RESPOSTA_SANDBOX_BIA)), { hoje: '2026-12-06' });
  if (!v.ok) throw new Error('sandbox inválido');
  return v.resultado;
};

type Cena = Awaited<ReturnType<typeof cenaDeBia>>;
async function cena(status: 'pronta' | 'na_fila' | 'processando' | 'falhou' | 'descartada' | 'expirada' | 'cancelada' = 'pronta', o: { erro?: string; enviado?: boolean; vencida?: boolean; autorizacao?: '1.2' | '1.1' } = {}) {
  const C = await cenaDeBia(app.db, { autorizacao: o.autorizacao });
  const r = await relatorioDaFabrica(app.db, C.T.ctx, C.p.id, {
    dataDir, conteudo: await pdfDeTeste({ paginas: 1 }), status, enviadoEm: o.enviado ? agora : undefined,
    extra: { ...(status === 'falhou' ? { erro: (o.erro ?? 'provedor_indisponivel') as never } : {}), ...(status === 'pronta' ? { resultado: resultado(), expiraEm: new Date(o.vencida ? agora.getTime() - 5000 : Date.now() + 86_400_000) } : {}), ...(o.enviado ? { saiuEm: agora, destino: 'teste' } : {}) },
  });
  await reservaDaTarefa(app.db, C.T.ctx, r.tarefaId);
  return { C, ...r };
}
const salvar = (C: Cena, importacao?: Importacao, form: Record<string, string> = FORM, extra: Partial<NonNullable<Parameters<typeof registrarAntropometria>[4]>> = {}) =>
  registrarAntropometria(C.T.ctx, C.T.tenant, C.p.id, entradaDoFormulario(form), { db: app.db, now: agora, dataDir, destino: 'teste', importacao, ...extra });
const imp = (tarefaId: string, iaCampos: string[] = IDS_OK, anexarRelatorio = false): Importacao => ({ tarefaId, iaCampos, anexarRelatorio });
const avaliacoes = (C: Cena) => withTenant(C.T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.patientId, C.p.id)), app.db);
const laudos = (C: Cena) => withTenant(C.T.ctx, (tx) => tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.patientId, C.p.id)), app.db);
const sfLaudos = (C: Cena) => withTenant(C.T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'avaliacao_laudo')), app.db);
const usoDe = async (C: Cena, id: string) => (await withTenant(C.T.ctx, (tx) => tx.select().from(iaUso).where(eq(iaUso.tarefaId, id)), app.db))[0];
const recusa = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as Error | null;
const nadaGravado = async (C: Cena) => {
  expect(await avaliacoes(C)).toEqual([]);
  expect(await laudos(C)).toEqual([]);
};

describe('origemCalculada (pura)', () => {
  const s = resultado();
  const g = { pesoKg: 81.2, percGordura: 24.4, bioimpedancia: { perc_gordura: 24.4, massa_gorda_kg: 19.8, equipamento: 'Balança fictícia B-100' } as Record<string, number | string | boolean> };
  it('marcado e igual entra; editado não; igual sem marcar não; id fora da lista ou repetido é ignorado', () => {
    expect(origemCalculada(s, g, ['perc_gordura', 'massa_gorda_kg', 'peso_kg'])).toEqual(['perc_gordura', 'massa_gorda_kg', 'peso_kg']);
    expect(origemCalculada(s, { ...g, percGordura: 24.6, bioimpedancia: { ...g.bioimpedancia, perc_gordura: 24.6 } }, ['perc_gordura', 'massa_gorda_kg'])).toEqual(['massa_gorda_kg']);
    expect(origemCalculada(s, g, ['massa_gorda_kg'])).toEqual(['massa_gorda_kg']);
    expect(origemCalculada(s, g, ['jejum', 'qualquer', 'perc_gordura', 'perc_gordura'])).toEqual(['perc_gordura']);
  });
  it('equipamento igual entra (a sugestão já é o texto limpo); diferente, não; linha que não é ok (ambígua) ou sem valor, não', () => {
    expect(origemCalculada(s, g, ['equipamento'])).toEqual(['equipamento']);
    expect(origemCalculada(s, { ...g, bioimpedancia: { ...g.bioimpedancia, equipamento: 'Outro' } }, ['equipamento'])).toEqual([]);
    expect(origemCalculada(s, { ...g, bioimpedancia: { ...g.bioimpedancia, peso_residual_kg: 1234 } }, ['peso_residual_kg'])).toEqual([]);
    expect(origemCalculada(s, g, ['peso_osseo_kg'])).toEqual([]);
  });
});

describe('registrarAntropometria com importação (RN-650)', () => {
  it('9 campos marcados: origem com 9 ids (quem e quando pelo banco), laudo anexado (mesmo caminho, sem cópia), tarefa aplicada, sugestão esvaziada', async () => {
    const { C, tarefaId, caminho } = await cena();
    const r = await salvar(C, imp(tarefaId));
    expect(r.importacao).toEqual({ desfecho: 'anexado' });
    const [a] = await avaliacoes(C);
    expect(a.biaIaCampos).toHaveLength(9);
    expect([...a.biaIaCampos!].sort()).toEqual([...IDS_OK].sort());
    expect(a.biaIaTarefaId).toBe(tarefaId);
    expect(a.biaIaConferidoPor).toBe(C.T.nutriId);
    expect(Math.abs(a.biaIaConferidoEm!.getTime() - Date.now())).toBeLessThan(60_000);
    const [l] = await laudos(C);
    expect(l).toMatchObject({ tipo: 'laudo_equipamento', arquivoPath: caminho, formato: 'pdf', anthropometryId: a.id });
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'aplicada', linhasAplicadas: 9, resultado: null, laudoPath: null, encerradoPor: C.T.nutriId });
    expect(await sfLaudos(C)).toHaveLength(1);
    expect(existsSync(path.join(dataDir, caminho))).toBe(true);
  });
  it('um campo editado depois de preencher não ganha a origem; "igual sem marcar" também não', async () => {
    const { C, tarefaId } = await cena();
    await salvar(C, imp(tarefaId, ['perc_gordura', 'massa_gorda_kg', 'peso_kg']), { ...FORM, bia_perc_gordura: '24,6' });
    const [a] = await avaliacoes(C);
    expect([...a.biaIaCampos!].sort()).toEqual(['massa_gorda_kg', 'peso_kg']);
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'aplicada', linhasAplicadas: 2 });
  });
  it('nenhum campo ficou com a origem: pronta → descartada, o relatório é anexado, sem origem', async () => {
    const { C, tarefaId } = await cena();
    const r = await salvar(C, imp(tarefaId, []));
    expect(r.importacao).toEqual({ desfecho: 'anexado_sem_origem' });
    const [a] = await avaliacoes(C);
    expect(a.biaIaTarefaId).toBeNull();
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'descartada', laudoPath: null, resultado: null });
    expect(await laudos(C)).toHaveLength(1);
  });
  it('erro de validação: nada gravado, a importação continua pendente', async () => {
    const { C, tarefaId, caminho } = await cena();
    expect((await recusa(salvar(C, imp(tarefaId), { ...FORM, pesoKg: '' })))?.name).toBe('AntropometriaError');
    await nadaGravado(C);
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'pronta', laudoPath: caminho });
  });
  it('sem importação é a gravação de hoje; o método "dobras" com importação ignora tudo e o relatório continua pendente', async () => {
    const { C, tarefaId, caminho } = await cena();
    const r = await salvar(C, imp(tarefaId), { data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' });
    expect(r.importacao).toBeUndefined();
    expect((await avaliacoes(C))[0].biaIaTarefaId).toBeNull();
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'pronta', laudoPath: caminho });
    expect(await laudos(C)).toEqual([]);
    const D = await cena();
    const r2 = await salvar(D.C, undefined);
    expect(r2.importacao).toBeUndefined();
  });
  it('importação de outro paciente ou de outro tipo: gravada sem origem e sem relatório; a tarefa de fora não muda', async () => {
    const A = await cena();
    const B = await cena();
    const Cc = await cenaDeBia(app.db);
    const r = await salvar(Cc, imp(B.tarefaId));
    expect(r.importacao).toBeUndefined();
    expect((await avaliacoes(Cc))[0].biaIaTarefaId).toBeNull();
    expect(await tarefaDe(app.db, B.C.T.ctx, B.tarefaId)).toMatchObject({ status: 'pronta' });
    const exame = await (await import('../../../../test/ia')).tarefaNoBanco(app.db, A.C.T.ctx, A.C.p.id, null, { status: 'pronta' });
    const r2 = await salvar(A.C, imp(exame));
    expect(r2.importacao).toBeUndefined();
    expect(await tarefaDe(app.db, A.C.T.ctx, A.tarefaId)).toMatchObject({ status: 'pronta' });
  });
  it('paciente bloqueado: nada gravado; sessão de paciente com importação → erro, nunca vazio', async () => {
    const { C, tarefaId } = await cena();
    await withTenant(C.T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: agora, anonimizarApos: '2099-01-01' }).where(eq(patients.id, C.p.id)), app.db);
    expect((await recusa(salvar(C, imp(tarefaId))))?.name).toBe('PacienteBloqueadoError');
    await nadaGravado(C);
    const paciente = { tenantId: C.T.tenantId, role: 'paciente' as const, patientId: C.p.id, actorUserId: C.p.id };
    await expect(registrarAntropometria(paciente, C.T.tenant, C.p.id, entradaDoFormulario(FORM), { db: app.db, importacao: imp(tarefaId) })).rejects.toThrow(/só da sessão da nutricionista/);
  });
});

describe('RN-670: a marca "IA" é sempre verdadeira — recusa inteira, antes de qualquer escrita', () => {
  const recusada = async (C: Cena, tarefaId: string, motivo: 'sugestao' | 'autorizacao') => {
    const e = await recusa(salvar(C, imp(tarefaId)));
    expect(e).toBeInstanceOf(ImportacaoRecusada);
    expect((e as ImportacaoRecusada).motivo).toBe(motivo);
    await nadaGravado(C);
  };
  it('sugestão vencida, descartada, cancelada, aplicada em outra aba e sem ponteiro → sugestao', async () => {
    for (const status of ['descartada', 'cancelada', 'expirada', 'falhou'] as const) {
      const { C, tarefaId, caminho } = await cena(status);
      await recusada(C, tarefaId, 'sugestao');
      expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).laudoPath).toBe(caminho); // a importação fica como estava
    }
    const v = await cena('pronta', { vencida: true });
    await recusada(v.C, v.tarefaId, 'sugestao');
    // aplicada noutra aba: sem ponteiro
    const o = await cena();
    await salvar(o.C, imp(o.tarefaId, ['perc_gordura']));
    const e = await recusa(salvar(o.C, imp(o.tarefaId, ['perc_gordura']), { ...FORM, data: '2026-09-02' }));
    expect((e as ImportacaoRecusada).motivo).toBe('sugestao');
    expect(await avaliacoes(o.C)).toHaveLength(1);
  });
  it('autorização retirada depois do pedido → autorizacao, mesmo com a tarefa ainda pronta (o job ia-retirada não rodou)', async () => {
    const { C, tarefaId } = await cena();
    await autorizacaoNoBanco(app.db, C.T.tenantId, C.p.id, { evento: 'retirou' }); // só o evento: o job que cancela a fila ainda não rodou
    await recusada(C, tarefaId, 'autorizacao');
    expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).status).toBe('pronta');
    // com a retirada pela nutricionista, que já cancela a tarefa, o texto continua o da autorização (conferida primeiro)
    const D = await cena();
    await registrarRetiradaPelaNutri(D.C.T.ctx, D.C.p.id, { db: app.db, agora: new Date() });
    await recusada(D.C, D.tarefaId, 'autorizacao');
  });
  it('retirada seguida de nova autorização: a tarefa de antes não vale (D14)', async () => {
    const { C, tarefaId } = await cena();
    await autorizacaoNoBanco(app.db, C.T.tenantId, C.p.id, { evento: 'retirou' });
    await autorizacaoNoBanco(app.db, C.T.tenantId, C.p.id, { versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2] });
    expect((await tarefaDe(app.db, C.T.ctx, tarefaId)).status).toBe('pronta');
    await recusada(C, tarefaId, 'autorizacao');
  });
  it('a mesma tarefa com ia_campos vazio: gravada sem origem, relatório anexado se ainda pendente, senão relatorioIndisponivel', async () => {
    const { C, tarefaId } = await cena('descartada');
    const r = await salvar(C, imp(tarefaId, []));
    expect(r.importacao).toEqual({ desfecho: 'anexado_sem_origem' });
    expect(await laudos(C)).toHaveLength(1);
    const D = await cena();
    await salvar(D.C, imp(D.tarefaId, []));
    const r2 = await salvar(D.C, imp(D.tarefaId, []), { ...FORM, data: '2026-09-02' });
    expect(r2.importacao).toEqual({ desfecho: 'indisponivel' });
    expect(await avaliacoes(D.C)).toHaveLength(2);
    expect(await laudos(D.C)).toHaveLength(1);
  });
  it('id adulterado (valor diferente do sugerido) só não ganha a origem; id fora da lista é ignorado', async () => {
    const { C, tarefaId } = await cena();
    await salvar(C, imp(tarefaId, ['perc_gordura', 'jejum', 'nao_existe']), { ...FORM, bia_perc_gordura: '25' });
    const [a] = await avaliacoes(C);
    expect(a.biaIaTarefaId).toBeNull();
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'descartada' });
  });
});

describe('tarefa em andamento ou em situação final ao salvar (RN-653)', () => {
  it.each([
    ['na_fila', {}, 'cancelada', 'estornado'],
    ['processando', {}, 'cancelada', 'estornado'],
    ['processando', { enviado: true }, 'cancelada', 'incerto'],
  ] as const)('%s %j → %s, a avaliação gravada sem origem, o relatório anexado e a reserva %s (sem 23514)', async (status, o, final, reserva) => {
    const { C, tarefaId } = await cena(status, o);
    const r = await salvar(C, imp(tarefaId, []));
    expect(r.importacao).toEqual({ desfecho: 'cancelada_ao_salvar' });
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: final, laudoPath: null });
    expect((await usoDe(C, tarefaId)).situacao).toBe(reserva);
    expect(await laudos(C)).toHaveLength(1);
  });
  it('falhou (provedor): o relatório é anexado e a tarefa continua falhou', async () => {
    const { C, tarefaId } = await cena('falhou');
    const r = await salvar(C, imp(tarefaId, []));
    expect(r.importacao).toEqual({ desfecho: 'anexado_sem_origem' });
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'falhou', erro: 'provedor_indisponivel', laudoPath: null });
    expect(await laudos(C)).toHaveLength(1);
  });
});

describe('RN-668: arquivo que não é relatório não vira laudo sozinho', () => {
  it.each(['documento_nao_reconhecido', 'arquivo_invalido'])('%s sem anexar_relatorio: gravada sem laudo; a transação não toca a tarefa; depois do commit o arquivo é removido', async (erro) => {
    const { C, tarefaId, caminho } = await cena('falhou', { erro });
    const r = await salvar(C, imp(tarefaId, [], false));
    expect(r.importacao).toEqual({ desfecho: 'removido' });
    expect(await avaliacoes(C)).toHaveLength(1);
    expect(await laudos(C)).toEqual([]);
    expect(await sfLaudos(C)).toEqual([]); // nenhum avaliacao_laudo sem dono
    expect(existsSync(path.join(dataDir, caminho))).toBe(false);
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'falhou', laudoPath: null });
  });
  it('com a remoção falhando: a avaliação fica gravada, a tarefa continua falhou COM o ponteiro (remocao_pendente) e o painel a devolve em "Retomar"', async () => {
    const { C, tarefaId, caminho } = await cena('falhou', { erro: 'documento_nao_reconhecido' });
    h.removerFalha = true;
    try {
      const r = await salvar(C, imp(tarefaId, [], false));
      expect(r.importacao).toEqual({ desfecho: 'remocao_pendente' });
    } finally {
      h.removerFalha = false;
    }
    expect(await avaliacoes(C)).toHaveLength(1);
    expect(await tarefaDe(app.db, C.T.ctx, tarefaId)).toMatchObject({ status: 'falhou', laudoPath: caminho });
    expect(await retomar(C.T.ctx, C.p.id, app.db)).toMatchObject({ tarefaId, status: 'falhou', motivo: 'documento_nao_reconhecido' });
    expect(await laudos(C)).toEqual([]);
  });
  it('com anexar_relatorio=1 o arquivo é anexado como laudo', async () => {
    const { C, tarefaId } = await cena('falhou', { erro: 'documento_nao_reconhecido' });
    const r = await salvar(C, imp(tarefaId, [], true));
    expect(r.importacao).toEqual({ desfecho: 'anexado_sem_origem' });
    expect(await laudos(C)).toHaveLength(1);
  });
});

describe('origem e importação não vazam para a anonimização nem para o outro paciente', () => {
  it('o relatório de um paciente não é anexado à avaliação de outro (a tarefa é do paciente da URL)', async () => {
    const A = await cena();
    const outro = await novoPaciente(app.db, A.C.T.ctx, { dataNascimento: '1990-01-01' });
    const r = await registrarAntropometria(A.C.T.ctx, A.C.T.tenant, outro.id, entradaDoFormulario(FORM), { db: app.db, now: agora, dataDir, destino: 'teste', importacao: imp(A.tarefaId) });
    expect(r.importacao).toBeUndefined();
    expect(await tarefaDe(app.db, A.C.T.ctx, A.tarefaId)).toMatchObject({ status: 'pronta' });
    expect(await withTenant(A.C.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.patientId, outro.id)), app.db)).toEqual([]);
  });
});

describe('edição, detalhe e versões com a origem (RN-651, RN-652, US-644)', () => {
  async function gravada() {
    const { C, tarefaId } = await cena();
    await salvar(C, imp(tarefaId, ['perc_gordura', 'massa_gorda_kg', 'peso_kg']));
    const [a] = await avaliacoes(C);
    return { C, a };
  }
  const editar = async (C: Cena, a: { id: string; updatedAt: Date }, v: Record<string, string>, justificativa = 'Correção do valor') => {
    const { editarAntropometria } = await import('@/modules/pacientes/antropometria');
    return editarAntropometria(C.T.ctx, C.T.tenant, C.p.id, a.id, { ...entradaDoFormulario({ ...FORM, ...v }), justificativa, updatedAt: a.updatedAt.toISOString() }, { db: app.db, now: agora });
  };
  it('mudar o % de gordura tira só esse id; a versão guarda a origem de antes; os outros ficam; o laudo fica', async () => {
    const { C, a } = await gravada();
    await editar(C, a, { bia_perc_gordura: '25' });
    const [d] = await avaliacoes(C);
    expect([...d.biaIaCampos!].sort()).toEqual(['massa_gorda_kg', 'peso_kg']);
    expect(d.biaIaTarefaId).toBe(a.biaIaTarefaId);
    const { versoesDaAvaliacao, avaliacaoDetalhada } = await import('@/modules/pacientes/antropometria');
    const v = await versoesDaAvaliacao(C.T.ctx, C.p.id, a.id, app.db);
    expect(v?.versoes).toHaveLength(1);
    // os rótulos, nunca os ids; a mudança da origem aparece na versão
    const origem = v!.versoes[0].mudancas.find((m) => m.campo === 'Origem dos valores');
    expect(origem).toBeTruthy();
    expect(origem!.antes).toContain('% de gordura');
    expect(JSON.stringify(v)).not.toContain('perc_gordura');
    const det = await avaliacaoDetalhada(C.T.ctx, C.p.id, a.id, app.db);
    expect(det?.origem?.campos.sort()).toEqual(['massa_gorda_kg', 'peso_kg']);
    expect(det?.origem?.conferidoEm).toBeInstanceOf(Date);
    expect(JSON.stringify(det?.origem)).not.toContain(C.T.nutriId);
    expect(await laudos(C)).toHaveLength(1);
  });
  it('mudar todos os valores marcados leva a origem a nulo; mudar o método para dobras tira a origem e o laudo fica; a edição nunca acrescenta', async () => {
    const { C, a } = await gravada();
    await editar(C, a, { bia_perc_gordura: '25', bia_massa_gorda_kg: '20', pesoKg: '82' });
    expect((await avaliacoes(C))[0]).toMatchObject({ biaIaTarefaId: null, biaIaCampos: null, biaIaConferidoPor: null, biaIaConferidoEm: null });
    const D = await gravada();
    await editar(D.C, D.a, { metodo: 'nenhum' });
    expect((await avaliacoes(D.C))[0].biaIaTarefaId).toBeNull();
    expect(await laudos(D.C)).toHaveLength(1);
    const { origemAposEdicao } = await import('@/modules/pacientes/antropometria');
    const antes = { biaIaTarefaId: null, biaIaCampos: null, pesoKg: 80, percGordura: 20, bioimpedancia: {} };
    expect(origemAposEdicao(antes, { pesoKg: 80, percGordura: 20, bioimpedancia: {}, metodoComposicao: 'bioimpedancia' })).toEqual({});
  });
  it('editar só o que não é da origem (observação) mantém a origem como está', async () => {
    const { C, a } = await gravada();
    await editar(C, a, { observacao: 'Paciente em jejum' });
    expect([...(await avaliacoes(C))[0].biaIaCampos!].sort()).toEqual(['massa_gorda_kg', 'perc_gordura', 'peso_kg']);
  });
});
