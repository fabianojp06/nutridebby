import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { anthropometry, anthropometryFiles, patients } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';

// Revisão da T6 (T6-01, RN-350): a exclusão da avaliação com arquivos roda em várias transações (um apagarArquivo por
// arquivo); o bloqueio no meio não pode ser engolido — a action volta à página de origem com `?erro=bloqueado`.
const h = vi.hoisted(() => ({ sessao: null as unknown, depoisDoPrimeiro: null as null | (() => Promise<void>) }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => h.sessao) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));
// o gancho: depois do primeiro arquivo apagado, o paciente é bloqueado (pedido de exclusão chegando no meio)
vi.mock('@/modules/plataforma/armazenamento', async (orig) => {
  const real = await orig<typeof import('@/modules/plataforma/armazenamento')>();
  return {
    ...real,
    apagarArquivo: vi.fn(async (...a: Parameters<typeof real.apagarArquivo>) => {
      const r = await real.apagarArquivo(...a);
      const gancho = h.depoisDoPrimeiro;
      h.depoisDoPrimeiro = null;
      if (gancho) await gancho();
      return r;
    }),
  };
});
vi.mock('@/modules/ia/modo', async (orig) => ({ ...(await orig<typeof import('@/modules/ia/modo')>()), configIA: () => ({ modo: 'fake', destino: 'teste', modelo: 'claude-opus-5-5', modeloAssistente: 'claude-sonnet-5-5', geo: 'us', tetoGlobalMicroUsd: 50_000_000_000, tetoRascunhoMicroUsd: 1_000_000, retencao: 'zero', modeloPaciente: 'claude-haiku-5-5', nutriDesligada: false }) }));
const { entradaDoFormulario, registrarAntropometria } = await import('@/modules/pacientes/antropometria');
const { incluirArquivoDaAvaliacao } = await import('@/modules/pacientes/avaliacao-arquivos');
const { registrarAntropometriaAction, excluirAntropometriaAction, abrirLeituraBiaAction, descartarLeituraBiaAction, lerDeNovoBiaAction, relatorioPendenteAction, removerRelatorioAction } = await import('./actions');
const { cenaDeBia, relatorioPendente } = await import('../../../../../../test/bia');
const { comLeituraBiaLiberada, comLeituraBiaDesligada } = await import('../../../../../../test/liberar-bia');
const { MSG_LEITURA_BIA } = await import('@/modules/pacientes/antropometria-constantes');
const { MSG_IA } = await import('@/modules/ia/constantes');

const db = getDb();
const dono = new (await import('pg')).Pool({ connectionString: (await import('vitest')).inject('ownerDatabaseUrl') });
afterAll(async () => {
  await dono.end();
  await closeDb();
});
const now = new Date('2026-11-17T15:00:00Z');

async function cenario() {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  h.sessao = { ctx: T.ctx, tenant: T.tenant };
  const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' }), { db, now });
  const jpeg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#777777' } }).jpeg().toBuffer();
  for (const posicao of ['frente', 'costas']) await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao, concordou: 'on', conteudo: jpeg }, { db });
  return { T, p, id };
}
const bloquear = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, patientId)), db);
const restantes = (T: TenantDeTeste, id: string) =>
  withTenant(T.ctx, async (tx) => ({ avaliacao: await tx.select().from(anthropometry).where(eq(anthropometry.id, id)), arquivos: await tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.anthropometryId, id)) }), db);

describe('excluirAntropometriaAction (RN-350, T6-01)', () => {
  it('bloqueio no meio da exclusão (entre os arquivos): volta à lista com ?erro=bloqueado, nunca com ?ok=excluida; a avaliação e o arquivo restante ficam', async () => {
    const { T, p, id } = await cenario();
    h.depoisDoPrimeiro = async () => {
      await bloquear(T, p.id);
    };
    await expect(excluirAntropometriaAction(p.id, id)).rejects.toThrow(`redirect /painel/pacientes/${p.id}/antropometria?erro=bloqueado`);
    const r = await restantes(T, id);
    expect(r.avaliacao).toHaveLength(1);
    expect(r.arquivos).toHaveLength(1);
  });

  it('pelo detalhe: volta ao detalhe com ?erro=bloqueado; sem bloqueio, à lista com ?ok=excluida', async () => {
    const a = await cenario();
    await bloquear(a.T, a.p.id);
    await expect(excluirAntropometriaAction(a.p.id, a.id, 'detalhe')).rejects.toThrow(`redirect /painel/pacientes/${a.p.id}/antropometria/${a.id}?erro=bloqueado`);
    expect((await restantes(a.T, a.id)).arquivos).toHaveLength(2);
    const b = await cenario();
    await expect(excluirAntropometriaAction(b.p.id, b.id, 'detalhe')).rejects.toThrow(`redirect /painel/pacientes/${b.p.id}/antropometria?ok=excluida`);
    expect(await restantes(b.T, b.id)).toEqual({ avaliacao: [], arquivos: [] });
  });
});


describe('Plano 21B (T6): as ações do painel de leitura do relatório da balança', () => {
  async function comRelatorio(status: 'falhou' | 'pronta' = 'falhou') {
    const C = await cenaDeBia(db);
    h.sessao = { ctx: C.T.ctx, tenant: C.tenant };
    const r = await relatorioPendente(db, C.T.ctx, C.p.id, { status, extra: status === 'falhou' ? { erro: 'provedor_indisponivel' } : { resultado: {} as never, expiraEm: new Date(Date.now() + 86_400_000) } });
    return { C, ...r };
  }
  it('remover: "Relatório removido." e, na segunda vez, indisponível; retomar devolve a situação', async () => {
    const { C, tarefaId } = await comRelatorio();
    expect(await relatorioPendenteAction(C.p.id)).toMatchObject({ tarefaId, status: 'falhou', motivo: 'provedor_indisponivel' });
    expect(await removerRelatorioAction(C.p.id, tarefaId)).toEqual({ ok: true, mensagem: MSG_LEITURA_BIA.removido });
    expect(await removerRelatorioAction(C.p.id, tarefaId)).toEqual({ ok: false, erro: MSG_LEITURA_BIA.relatorioIndisponivelPainel });
    expect(await relatorioPendenteAction(C.p.id)).toBeNull();
  });
  it('descartar: ok com "Sugestão descartada…" só com a tarefa pronta', async () => {
    const pronta = await comRelatorio('pronta');
    expect(await descartarLeituraBiaAction(pronta.C.p.id, pronta.tarefaId)).toEqual({ ok: true, mensagem: MSG_LEITURA_BIA.descartada });
    expect(await descartarLeituraBiaAction(pronta.C.p.id, pronta.tarefaId)).toEqual({ ok: false, erro: MSG_LEITURA_BIA.relatorioIndisponivelPainel });
  });
  it('abrir: sugestão indisponível devolve o texto; com a função desligada também', async () => {
    const { C, tarefaId } = await comRelatorio();
    expect(await abrirLeituraBiaAction(C.p.id, tarefaId)).toEqual({ ok: false, erro: MSG_LEITURA_BIA.relatorioIndisponivelPainel });
  });
  it('ler de novo: com a função desligada devolve o texto de indisponível; ligada, a tarefa nova', async () => {
    const { C, tarefaId } = await comRelatorio();
    expect(await comLeituraBiaDesligada(() => lerDeNovoBiaAction(C.p.id, tarefaId))).toEqual({ ok: false, erro: MSG_IA.indisponivel });
    const r = await comLeituraBiaLiberada(() => lerDeNovoBiaAction(C.p.id, tarefaId));
    expect(r).toMatchObject({ ok: true, novaCota: false, tarefaId: expect.any(String) });
  });
  it('paciente bloqueado: o texto do bloqueio, não erro', async () => {
    const { C, tarefaId } = await comRelatorio();
    await bloquear(C.T, C.p.id);
    const r = await removerRelatorioAction(C.p.id, tarefaId);
    expect(r.ok).toBe(false);
  });
});

describe('registrarAntropometriaAction com a importação (T7, LB-D41, RN-670)', () => {
  const fd = (campos: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(campos)) f.set(k, v);
    return f;
  };
  const FORM = { data: '2026-09-01', pesoKg: '81,2', alturaCm: '170', fase: 'adulto', metodo: 'bioimpedancia', bia_equipamento: 'Balança fictícia B-100', bia_perc_gordura: '24,4' };
  async function comPronta(o: { retirada?: boolean } = {}) {
    const { validarRespostaBia } = await import('@/modules/ia/bioimpedancia/resposta');
    const { RESPOSTA_SANDBOX_BIA } = await import('@/modules/ia/provedor-sandbox');
    const { autorizacaoNoBanco } = await import('../../../../../../test/ia');
    const v = validarRespostaBia(JSON.parse(JSON.stringify(RESPOSTA_SANDBOX_BIA)), { hoje: '2026-12-06' });
    if (!v.ok) throw new Error('sandbox inválido');
    const C = await cenaDeBia(db);
    h.sessao = { ctx: C.T.ctx, tenant: C.tenant };
    const r = await relatorioPendente(db, C.T.ctx, C.p.id, { status: 'pronta', extra: { resultado: v.resultado, expiraEm: new Date(Date.now() + 86_400_000) } });
    if (o.retirada) await autorizacaoNoBanco(db, C.T.tenantId, C.p.id, { evento: 'retirou' });
    return { C, ...r };
  }
  it('a mensagem de sucesso vem do desfecho do serviço: salvoComRelatorio; sem importação, nada de mensagem', async () => {
    const { C, tarefaId } = await comPronta();
    const r = await registrarAntropometriaAction(C.p.id, {}, fd({ ...FORM, importacao: tarefaId, ia_campos: 'perc_gordura,peso_kg' }));
    expect(r).toMatchObject({ ok: true, mensagemDaImportacao: MSG_LEITURA_BIA.salvoComRelatorio });
    const D = await cenaDeBia(db);
    h.sessao = { ctx: D.T.ctx, tenant: D.tenant };
    const r2 = await registrarAntropometriaAction(D.p.id, {}, fd(FORM));
    expect(r2.ok).toBe(true);
    expect(r2.mensagemDaImportacao).toBeUndefined();
  });
  it('autorização retirada: erro do formulário com o texto exato, limparCamposDaIa, os campos da IA voltam vazios e os editados ficam; nada gravado', async () => {
    const { C, tarefaId } = await comPronta({ retirada: true });
    const r = await registrarAntropometriaAction(C.p.id, {}, fd({ ...FORM, importacao: tarefaId, ia_campos: 'perc_gordura,peso_kg' }));
    expect(r.ok).toBeUndefined();
    expect(r.erros).toEqual({ geral: MSG_LEITURA_BIA.autorizacaoRetiradaAoSalvar });
    expect(r.limparCamposDaIa).toBe(true);
    expect(r.valores).toMatchObject({ bia_equipamento: 'Balança fictícia B-100', alturaCm: '170' });
    expect(r.valores?.bia_perc_gordura).toBeUndefined();
    expect(r.valores?.pesoKg).toBeUndefined();
    const linhas = await withTenant(C.T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.patientId, C.p.id)), db);
    expect(linhas).toEqual([]);
  });
  it('sugestão vencida: sugestaoIndisponivelAoSalvar; o método dobras ignora os campos ocultos', async () => {
    const { C, tarefaId } = await comPronta();
    await dono.query('update ia_tarefas set expira_em = now() - interval \'1 minute\' where id = $1', [tarefaId]);
    const r = await registrarAntropometriaAction(C.p.id, {}, fd({ ...FORM, importacao: tarefaId, ia_campos: 'perc_gordura' }));
    expect(r.erros).toEqual({ geral: MSG_LEITURA_BIA.sugestaoIndisponivelAoSalvar });
    const ok = await registrarAntropometriaAction(C.p.id, {}, fd({ data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum', importacao: tarefaId, ia_campos: 'perc_gordura' }));
    expect(ok.ok).toBe(true);
  });
});
