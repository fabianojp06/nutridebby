import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { and, asc, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { comItem } from '../../../test/formulas';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { anthropometry, anthropometryVersoes, auditLog } from '@/db/schema';
import { TenantContextError, withTenant } from '@/db/tenant';
import {
  AntropometriaError,
  avaliacaoDetalhada,
  AvaliacaoNaoEncontradaError,
  editarAntropometria,
  entradaDoFormulario,
  MSG_ANTROPO,
  registrarAntropometria,
  versoesDaAvaliacao,
} from './antropometria';
import { PacienteBloqueadoError } from './base';
import { PROTOCOLOS } from './formulas-composicao';

/** Plano 21 (US-337, RN-342, RN-343, AF-D57): editar com versão, "Versões anteriores" e o detalhe. */
const app = makeDb(inject('appDatabaseUrl'));
const now = new Date('2026-10-01T15:00:00Z');
const deps = { db: app.db, now };
afterAll(() => app.pool.end());

const BASE = { data: '2026-09-01', pesoKg: '70', alturaCm: '165', fase: 'adulto', metodo: 'nenhum' };
const SETE = { dobra_peitoral: '10', dobra_axilar_media: '12', dobra_triceps: '15', dobra_subescapular: '14', dobra_abdominal: '20', dobra_suprailiaca: '16', dobra_coxa: '22' };
const form = (v: Record<string, string>) => entradaDoFormulario({ ...BASE, ...v });

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AntropometriaError) return e.erros;
    throw e;
  }
  throw new Error('esperava AntropometriaError');
};

async function atual(T: TenantDeTeste, id: string) {
  const [l] = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, id)), app.db);
  return l;
}
async function versoes(T: TenantDeTeste, id: string) {
  return withTenant(T.ctx, (tx) => tx.select().from(anthropometryVersoes).where(eq(anthropometryVersoes.anthropometryId, id)).orderBy(asc(anthropometryVersoes.versao)), app.db);
}
async function leituras(T: TenantDeTeste, entidade: string) {
  return withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidade, entidade))), app.db);
}
/** Edita com o `updatedAt` atual da linha (o que o formulário manda: ISO em ms). */
async function editar(T: TenantDeTeste, patientId: string, id: string, v: Record<string, string>, justificativa = 'Valor digitado errado') {
  const l = await atual(T, id);
  return editarAntropometria(T.ctx, T.tenant, patientId, id, { ...form(v), justificativa, updatedAt: l.updatedAt.toISOString() }, deps);
}

describe('editarAntropometria (RN-342)', () => {
  it('cintura 82 → 84 com justificativa: versão 1 com os valores de antes, autoria pelo banco, mesmo id, updated_at novo pelo banco', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    const antes = await atual(T, id);
    expect(await editar(T, p.id, id, { circ_cintura: '84' })).toEqual({ recalculadoComVersao: null, avisos: [] });
    const depois = await atual(T, id);
    expect(depois).toMatchObject({ id, circunferencias: { cintura: 84 }, createdAt: antes.createdAt });
    expect(depois.updatedAt.getTime()).toBeGreaterThan(antes.updatedAt.getTime());
    const [v, ...resto] = await versoes(T, id);
    expect(resto).toEqual([]);
    expect(v).toMatchObject({ versao: 1, justificativa: 'Valor digitado errado', alteradoPor: T.nutriId, patientId: p.id });
    expect(v.dados).toMatchObject({ circunferencias: { cintura: 82 }, peso_kg: 70, altura_cm: 165, metodo_composicao: 'nenhum', fase: 'adulto', observacao: null, versao_formulas: 1 });
    expect(Object.keys(v.dados).sort()).toEqual(
      [
        'data', 'peso_kg', 'altura_cm', 'circunferencias', 'dobras_mm', 'protocolo', 'densidade', 'perc_gordura', 'metodo_composicao', 'fase', 'idade_gestacional_dias',
        'peso_pre_gestacional_kg', 'diametros_cm', 'bioimpedancia', 'weltman_cm', 'altura_joelho_cm', 'altura_estimada', 'peso_estimado', 'observacao', 'versao_formulas', 'bia_ia_tarefa_id', 'bia_ia_campos', 'bia_ia_conferido_em',
      ].sort(),
    );
  });

  it('sem justificativa (ou curta, ou com NUL): o texto exato e nada gravado', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    for (const j of ['', '  abc ', 'x'.repeat(501)]) {
      expect(await erros(editar(T, p.id, id, { circ_cintura: '84' }, j))).toEqual({ justificativa: 'Informe por que a avaliação foi alterada (de 5 a 500 caracteres).' });
    }
    expect(await erros(editar(T, p.id, id, { circ_cintura: '84' }, 'Valor\0errado'))).toEqual({ justificativa: MSG_ANTROPO.formulario });
    // o mesmo validador do registro: os erros dos campos saem junto com o da justificativa
    expect(await erros(editar(T, p.id, id, { circ_cintura: '4,5' }, ''))).toEqual({ circ_cintura: MSG_ANTROPO.circunferencia, justificativa: MSG_ANTROPO.justificativaFaixa });
    expect(await versoes(T, id)).toEqual([]);
    expect((await atual(T, id)).circunferencias).toEqual({ cintura: 82 });
  });

  it('concorrência otimista: duas edições com o mesmo updated_at — a segunda perde e nada grava; updatedAt inválido também', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    const aberto = (await atual(T, id)).updatedAt.toISOString();
    await editarAntropometria(T.ctx, T.tenant, p.id, id, { ...form({ circ_cintura: '84' }), justificativa: 'Primeira aba', updatedAt: aberto }, deps);
    const segunda = editarAntropometria(T.ctx, T.tenant, p.id, id, { ...form({ circ_cintura: '86' }), justificativa: 'Segunda aba', updatedAt: aberto }, deps);
    expect(await erros(segunda)).toEqual({ geral: 'Esta avaliação foi alterada por outra pessoa ou em outra aba. Abra de novo para ver a versão atual.' });
    for (const updatedAt of ['', 'ontem', undefined, 123]) {
      expect(await erros(editarAntropometria(T.ctx, T.tenant, p.id, id, { ...form({ circ_cintura: '86' }), justificativa: 'Segunda aba', updatedAt }, deps))).toEqual({ geral: MSG_ANTROPO.alteradaPorOutro });
    }
    expect((await versoes(T, id)).map((v) => v.justificativa)).toEqual(['Primeira aba']);
    expect((await atual(T, id)).circunferencias).toEqual({ cintura: 84 });
  });

  it('updated_at com microssegundos no banco: o ISO em ms do formulário passa (a conferência é em TS, não em SQL)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const [l] = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .insert(anthropometry)
          .values({ tenantId: T.tenantId, patientId: p.id, data: '2026-09-01', pesoKg: 70, alturaCm: 165, circunferencias: { cintura: 82 }, updatedAt: sql`'2026-09-01 10:00:00.123456+00'::timestamptz` as unknown as Date })
          .returning(),
      app.db,
    );
    const iso = l.updatedAt.toISOString();
    expect(iso).toBe('2026-09-01T10:00:00.123Z');
    const [{ igual }] = (await withTenant(T.ctx, (tx) => tx.execute<{ igual: boolean }>(sql`select updated_at = ${iso}::timestamptz as igual from anthropometry where id = ${l.id}`), app.db)).rows;
    expect(igual).toBe(false); // um `where updated_at = $1` nunca casaria
    await editarAntropometria(T.ctx, T.tenant, p.id, l.id, { ...form({ circ_cintura: '84' }), justificativa: 'Valor digitado errado', updatedAt: iso }, deps);
    expect((await atual(T, l.id)).circunferencias).toEqual({ cintura: 84 });
  });

  it('sem mudança nenhuma: "Nada foi alterado." (também numa linha legada, sem método nem fase gravados)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82', observacao: 'Mediu de manhã.' }), deps);
    expect(await erros(editar(T, p.id, id, { circ_cintura: '82,0', observacao: 'Mediu de manhã.' }))).toEqual({ geral: 'Nada foi alterado.' });
    const [legada] = await withTenant(
      T.ctx,
      (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-08-01', pesoKg: 70, alturaCm: 165, circunferencias: { braco: 31, cintura: 80 } }).returning(),
      app.db,
    );
    expect(await erros(editar(T, p.id, legada.id, { data: '2026-08-01', circ_braco: '31', legado_braco: 'nao_sei', circ_cintura: '80' }))).toEqual({ geral: MSG_ANTROPO.nadaAlterado });
    expect(await versoes(T, legada.id)).toEqual([]);
    expect(await atual(T, legada.id)).toMatchObject({ metodoComposicao: null, fase: null });
  });

  it('legado: "braco" 31 com lado d vai para braco_relaxado_d e a versão guarda o "braco"; destino preenchido → o erro exato; legado numa avaliação sem ele → recusa', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const [l] = await withTenant(
      T.ctx,
      (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-08-01', pesoKg: 70, alturaCm: 165, circunferencias: { braco: 31, cintura: 80, coxa: 54 } }).returning(),
      app.db,
    );
    const legadas = { data: '2026-08-01', circ_braco: '31', circ_cintura: '80', circ_coxa: '54', legado_coxa: 'nao_sei' };
    expect(await erros(editar(T, p.id, l.id, { ...legadas, legado_braco: 'd', circ_braco_relaxado_d: '30' }))).toEqual({
      legado_braco: 'O lado direito já tem Braço relaxado. Apague um dos valores.',
    });
    expect(await erros(editar(T, p.id, l.id, { ...legadas, legado_braco: 'x' }))).toEqual({ legado_braco: MSG_ANTROPO.formulario });
    expect(await erros(editar(T, p.id, l.id, { ...legadas, legado_braco: 'd', circ_panturrilha: '36' }))).toEqual({ circ_panturrilha: MSG_ANTROPO.formulario });
    await editar(T, p.id, l.id, { ...legadas, legado_braco: 'd' });
    expect((await atual(T, l.id)).circunferencias).toEqual({ braco_relaxado_d: 31, cintura: 80, coxa: 54 });
    const [v] = await versoes(T, l.id);
    expect(v.dados).toMatchObject({ circunferencias: { braco: 31, cintura: 80, coxa: 54 }, metodo_composicao: null, fase: null });
    // lado esquerdo da coxa
    await editar(T, p.id, l.id, { data: '2026-08-01', circ_braco_relaxado_d: '31', circ_cintura: '80', circ_coxa: '54', legado_coxa: 'e' }, 'Lado da coxa conferido');
    expect((await atual(T, l.id)).circunferencias).toEqual({ braco_relaxado_d: 31, cintura: 80, coxa_e: 54 });
  });

  it('JP 7 gravada com versao_formulas 1 e o protocolo agora na versão 2: recalcula e devolve recalculadoComVersao 2', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ metodo: 'dobras', protocolo: 'jp7', ...SETE }), deps);
    const antes = await atual(T, id);
    expect(antes.versaoFormulas).toBe(1);
    await comItem(PROTOCOLOS, 'jp7', { versao: 2 }, async () => {
      expect(await editar(T, p.id, id, { metodo: 'dobras', protocolo: 'jp7', ...SETE }, 'Fórmulas atualizadas')).toEqual({ recalculadoComVersao: 2, avisos: [] });
    });
    expect(await atual(T, id)).toMatchObject({ versaoFormulas: 2, percGordura: antes.percGordura });
    expect((await versoes(T, id))[0].dados).toMatchObject({ versao_formulas: 1, protocolo: 'jp7' });
  });

  it('paciente bloqueado: a mensagem de carregarPacienteParaEscrita; avaliação de outro paciente: não encontrada; sessão sem ser nutri: erro do assert', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    const aberto = (await atual(T, id)).updatedAt.toISOString();
    await expect(editarAntropometria(T.ctx, T.tenant, outro.id, id, { ...form({ circ_cintura: '84' }), justificativa: 'Valor digitado errado', updatedAt: aberto }, deps)).rejects.toBeInstanceOf(
      AvaliacaoNaoEncontradaError,
    );
    await expect(editarAntropometria(T.ctx, T.tenant, p.id, 'nao-e-uuid', { ...form({ circ_cintura: '84' }), justificativa: 'Valor digitado errado', updatedAt: aberto }, deps)).rejects.toBeInstanceOf(
      AvaliacaoNaoEncontradaError,
    );
    await expect(
      editarAntropometria(ctxPaciente(T.tenantId, p.id), T.tenant, p.id, id, { ...form({ circ_cintura: '84' }), justificativa: 'Valor digitado errado', updatedAt: aberto }, deps),
    ).rejects.toBeInstanceOf(TenantContextError);
    // o INSERT direto não confere o titular (só o módulo recusa): a avaliação de um paciente já bloqueado
    const bloqueado = await novoPaciente(app.db, T.ctx, { status: 'bloqueado' });
    const [b] = await withTenant(T.ctx, (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: bloqueado.id, data: '2026-09-01', pesoKg: 70, alturaCm: 165 }).returning(), app.db);
    await expect(
      editarAntropometria(T.ctx, T.tenant, bloqueado.id, b.id, { ...form({ circ_cintura: '84' }), justificativa: 'Valor digitado errado', updatedAt: b.updatedAt.toISOString() }, deps),
    ).rejects.toBeInstanceOf(PacienteBloqueadoError);
    expect(await versoes(T, b.id)).toEqual([]);
    expect(await versoes(T, id)).toEqual([]);
  });

  it('a edição não muda o atendimento ligado nem a data de criação', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    const antes = await atual(T, id);
    await editarAntropometria(T.ctx, T.tenant, p.id, id, { ...form({ circ_cintura: '84' }), consultationId: randomUUID(), justificativa: 'Valor digitado errado', updatedAt: antes.updatedAt.toISOString() }, deps);
    expect(await atual(T, id)).toMatchObject({ consultationId: null, createdAt: antes.createdAt, patientId: p.id });
  });
});

describe('versoesDaAvaliacao e avaliacaoDetalhada (RN-343, RN-367)', () => {
  it('da mais recente para a mais antiga, com quem, justificativa e as mudanças; um `ler` de antropometria_versoes', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    await editar(T, p.id, id, { circ_cintura: '84' });
    await editar(T, p.id, id, { circ_cintura: '84', pesoKg: '71,5', observacao: 'Mediu de tarde.' }, 'Peso conferido na balança');
    expect(await leituras(T, 'antropometria_versoes')).toEqual([]);
    const r = await versoesDaAvaliacao(T.ctx, p.id, id, app.db);
    expect(r?.data).toBe('2026-09-01');
    const lista = r?.versoes;
    expect(lista?.map((v) => v.versao)).toEqual([2, 1]);
    expect(lista?.[1]).toMatchObject({ versao: 1, quem: 'Debby Silva', justificativa: 'Valor digitado errado', mudancas: [{ campo: 'Cintura', antes: '82,0', depois: '84,0' }] });
    expect(lista?.[1].mudancas.map((m) => MSG_ANTROPO.mudanca(m.campo, m.antes, m.depois))).toEqual(['Cintura: 82,0 → 84,0']);
    expect(lista?.[0]).toMatchObject({
      versao: 2,
      justificativa: 'Peso conferido na balança',
      mudancas: [
        { campo: 'Peso', antes: '70,00', depois: '71,50' },
        { campo: 'Observação', antes: '—', depois: 'Mediu de tarde.' },
      ],
    });
    expect(lista?.[0].alteradoEm).toBeInstanceOf(Date);
    const ler = await leituras(T, 'antropometria_versoes');
    expect(ler).toHaveLength(1);
    expect(ler[0]).toMatchObject({ entidadeId: id, patientId: p.id, actorUserId: T.nutriId });
  });

  it('sem versões: lista vazia (e o `ler`); quem não existe mais → "Usuário removido"', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    expect(await versoesDaAvaliacao(T.ctx, p.id, id, app.db)).toEqual({ data: '2026-09-01', versoes: [] });
    expect(await leituras(T, 'antropometria_versoes')).toHaveLength(1);
    const removida = { ...T.ctx, actorUserId: randomUUID() };
    const l = await atual(T, id);
    await editarAntropometria(removida, T.tenant, p.id, id, { ...form({ circ_cintura: '83' }), justificativa: 'Valor digitado errado', updatedAt: l.updatedAt.toISOString() }, deps);
    expect((await versoesDaAvaliacao(T.ctx, p.id, id, app.db))?.versoes[0].quem).toBe('Usuário removido');
  });

  it('avaliação de outro paciente na URL: null e nenhum `ler`; sessão de paciente: erro do assert (não lista vazia)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ circ_cintura: '82' }), deps);
    expect(await versoesDaAvaliacao(T.ctx, outro.id, id, app.db)).toBeNull();
    expect(await versoesDaAvaliacao(T.ctx, p.id, randomUUID(), app.db)).toBeNull();
    expect(await versoesDaAvaliacao(T.ctx, p.id, 'nao-e-uuid', app.db)).toBeNull();
    expect(await avaliacaoDetalhada(T.ctx, outro.id, id, app.db)).toBeNull();
    expect(await leituras(T, 'antropometria_versoes')).toEqual([]);
    expect((await leituras(T, 'antropometria')).filter((l) => l.entidadeId === id)).toEqual([]);
    await expect(versoesDaAvaliacao(ctxPaciente(T.tenantId, p.id), p.id, id, app.db)).rejects.toBeInstanceOf(TenantContextError);
    await expect(avaliacaoDetalhada(ctxPaciente(T.tenantId, p.id), p.id, id, app.db)).rejects.toBeInstanceOf(TenantContextError);
  });

  it('avaliacaoDetalhada: a linha, o método e a fase pelos helpers, sexo, idade na data, número de versões; `ler` de antropometria com o id', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx); // F, 1991-03-10
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ metodo: 'dobras', protocolo: 'jp7', ...SETE }), deps);
    await editar(T, p.id, id, { metodo: 'dobras', protocolo: 'jp7', ...SETE, circ_cintura: '80' });
    const d = await avaliacaoDetalhada(T.ctx, p.id, id, app.db);
    expect(d).toMatchObject({ metodo: 'dobras', fase: 'adulto', sexo: 'F', idade: 35, versoes: 1 });
    expect(d?.avaliacao).toMatchObject({ id, protocolo: 'jp7', circunferencias: { cintura: 80 } });
    expect((await leituras(T, 'antropometria')).filter((l) => l.entidadeId === id)).toHaveLength(1);
    // linha legada: método e fase derivados
    const [legada] = await withTenant(T.ctx, (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-08-01', pesoKg: 70, alturaCm: 165, protocolo: 'jp3' }).returning(), app.db);
    expect(await avaliacaoDetalhada(T.ctx, p.id, legada.id, app.db)).toMatchObject({ metodo: 'dobras', fase: 'adulto', versoes: 0 });
    const semCadastro = await novoPaciente(app.db, T.ctx, { origem: 'agendamento_publico', sexo: null, dataNascimento: null });
    const s = await registrarAntropometria(T.ctx, T.tenant, semCadastro.id, form({}), deps);
    expect(await avaliacaoDetalhada(T.ctx, semCadastro.id, s.id, app.db)).toMatchObject({ sexo: null, idade: null, fase: 'adulto' });
  });

  it('linha legada (sem método nem fase) editada uma vez: só a circunferência muda — nada de "Método: — → Nenhum" nem "Fase: — → Adulto" (RN-338)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const [l] = await withTenant(
      T.ctx,
      (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-08-01', pesoKg: 70, alturaCm: 165, circunferencias: { braco: 31, cintura: 80 } }).returning(),
      app.db,
    );
    await editar(T, p.id, l.id, { data: '2026-08-01', circ_braco: '31', legado_braco: 'd', circ_cintura: '80' });
    const r = await versoesDaAvaliacao(T.ctx, p.id, l.id, app.db);
    expect(r?.versoes[0].mudancas).toEqual([
      { campo: 'Braço relaxado (direito)', antes: '—', depois: '31,0' },
      { campo: 'Braço (medida antiga)', antes: '31,0', depois: '—' },
    ]);
    // a linha legada com jp3 (método derivado "dobras") também não mostra o método
    const [jp] = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .insert(anthropometry)
          .values({ tenantId: T.tenantId, patientId: p.id, data: '2026-07-01', pesoKg: 70, alturaCm: 165, protocolo: 'jp3', dobrasMm: { triceps: 20, suprailiaca: 20, coxa: 20 }, densidade: 1.04178, percGordura: 25.15 })
          .returning(),
      app.db,
    );
    await editar(T, p.id, jp.id, { data: '2026-07-01', metodo: 'dobras', protocolo: 'jp3', dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20', circ_cintura: '79' });
    const campos = (await versoesDaAvaliacao(T.ctx, p.id, jp.id, app.db))?.versoes[0].mudancas.map((m) => m.campo);
    expect(campos).toContain('Cintura');
    expect(campos).not.toContain(MSG_ANTROPO.colunas.metodo);
    expect(campos).not.toContain(MSG_ANTROPO.colunas.fase);
  });

  it('idade gestacional nas versões: singular e plural, sem "e 0 dias"', async () => {
    expect(MSG_ANTROPO.tela.idadeGestacionalValor(1, 0)).toBe('1 semana');
    expect(MSG_ANTROPO.tela.idadeGestacionalValor(1, 1)).toBe('1 semana e 1 dia');
    expect(MSG_ANTROPO.tela.idadeGestacionalValor(20, 3)).toBe('20 semanas e 3 dias');
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const gest = { fase: 'gestante', pesoPreGestacionalKg: '58', metodo: 'nenhum' };
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, form({ ...gest, igSemanas: '20', igDias: '0' }), deps);
    await editar(T, p.id, id, { ...gest, igSemanas: '21', igDias: '1' });
    expect((await versoesDaAvaliacao(T.ctx, p.id, id, app.db))?.versoes[0].mudancas).toEqual([{ campo: 'Idade gestacional', antes: '20 semanas', depois: '21 semanas e 1 dia' }]);
  });
});
