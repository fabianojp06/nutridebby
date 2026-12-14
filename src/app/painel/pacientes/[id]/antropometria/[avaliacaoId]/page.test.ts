import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { anthropometry, auditLog, patients, tenants, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { editarAntropometria, entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_CADASTRO_INCOMPLETO } from '@/modules/pacientes/base';

// Plano 21 (T5, US-337, spec §7): o detalhe, a edição e as versões anteriores com o banco de verdade; o prontuário, as
// actions e o formulário simulados (o formulário recebe as props; a estrutura dele é testada em antropometria-form.test.ts).
const atual = vi.hoisted(() => ({ prontuario: null as unknown, form: null as Record<string, unknown> | null }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('../../prontuario', () => ({ carregarProntuario: async () => atual.prontuario }));
vi.mock('@/modules/pacientes/relatorio-composicao-pedido', () => ({ estadoDoRelatorioDeComposicao: async () => ({ estado: 'nenhum', arquivoId: null }) }));
vi.mock('../actions', () => ({ excluirAntropometriaAction: vi.fn(), editarAntropometriaAction: vi.fn() }));
vi.mock('../antropometria-form', () => ({
  AntropometriaForm: (props: Record<string, unknown>) => {
    atual.form = props;
    return `[AntropometriaForm ${String(props.modo)}${props.somenteLeitura ? ' leitura' : ''}]`;
  },
}));
vi.mock('@/components/confirmar-botao', () => ({ ConfirmarBotao: ({ mensagem, children }: { mensagem: string; children: string }) => `[ConfirmarBotao ${mensagem} | ${children}]` }));
const { default: DetalhePage } = await import('./page');
const { default: EditarPage } = await import('./editar/page');
const { default: VersoesPage } = await import('./versoes/page');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');
const BASE = { data: '2026-09-01', pesoKg: '70', alturaCm: '175', fase: 'adulto' };

async function cenario(o: { status?: 'ativo' | 'bloqueado'; form?: Record<string, string> } = {}) {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  const { id } = await registrarAntropometria(
    T.ctx,
    T.tenant,
    p.id,
    entradaDoFormulario({ ...BASE, metodo: 'dobras', protocolo: 'jp3', dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20', circ_cintura: '80', circ_braco_relaxado_d: '30', ...o.form }),
    { db, now },
  );
  if (o.status === 'bloqueado') await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, p.id)), db);
  const [lido] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
  return { T, paciente: lido, id };
}
async function preparar(T: TenantDeTeste, paciente: PatientRow) {
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  atual.prontuario = { ctx: T.ctx, tenant: tenant as TenantRow, paciente };
}
type Pagina = (p: never) => Promise<unknown>;
async function render(Page: Pagina, T: TenantDeTeste, paciente: PatientRow, avaliacaoId: string, busca: Record<string, string> = {}) {
  await preparar(T, paciente);
  const el = (await Page({ params: Promise.resolve({ id: paciente.id, avaliacaoId }), searchParams: Promise.resolve(busca) } as never)) as ReactElement;
  return renderToStaticMarkup(el);
}

describe('detalhe da avaliação (/antropometria/[avaliacaoId])', () => {
  it('h2 "Avaliação de {data}" focável, "Voltar para Antropometria" abaixo, role="status" sempre montado e nenhum h1', async () => {
    const { T, paciente, id } = await cenario();
    const h = await render(DetalhePage as Pagina, T, paciente, id);
    expect(h).toMatch(/<h2 id="avaliacao-titulo" tabindex="-1"[^>]*>Avaliação de 01\/09\/2026<\/h2>/);
    expect(h.indexOf('Voltar para Antropometria')).toBeGreaterThan(h.indexOf('Avaliação de 01/09/2026'));
    expect(h).toContain('<p role="status"></p>');
    expect(h).not.toContain('<h1');
  });

  it('?ok=alterada: o texto exato no role="status"; com recalculado, a versão das fórmulas; valor fora da lista → vazio', async () => {
    const { T, paciente, id } = await cenario();
    expect(await render(DetalhePage as Pagina, T, paciente, id, { ok: 'alterada' })).toContain('<p role="status">Avaliação alterada. A versão anterior foi guardada.</p>');
    expect(await render(DetalhePage as Pagina, T, paciente, id, { ok: 'alterada', recalculado: '2' })).toContain(
      '<p role="status">Avaliação alterada. A versão anterior foi guardada. O % de gordura foi recalculado com a versão 2 das fórmulas.</p>',
    );
    expect(await render(DetalhePage as Pagina, T, paciente, id, { ok: 'alterada', recalculado: '<b>' })).toContain('<p role="status">Avaliação alterada. A versão anterior foi guardada.</p>');
    expect(await render(DetalhePage as Pagina, T, paciente, id, { ok: 'x' })).toContain('<p role="status"></p>');
    // RN-350 (T6-01): o bloqueio no meio da exclusão volta ao detalhe, no role="alert" sempre montado
    expect(await render(DetalhePage as Pagina, T, paciente, id)).toContain('<p role="alert" class="text-erro"></p>');
    expect(await render(DetalhePage as Pagina, T, paciente, id, { erro: 'bloqueado' })).toContain(
      '<p role="alert" class="text-erro">Paciente bloqueado por pedido de exclusão: o prontuário é só para consulta.</p>',
    );
  });

  it('as medidas, o método e o protocolo, a densidade com a conversão de Siri, o %G e as circunferências em tabela', async () => {
    const { T, paciente, id } = await cenario();
    const h = await render(DetalhePage as Pagina, T, paciente, id);
    expect(h).toContain('70,00 kg');
    expect(h).toContain('Dobras cutâneas');
    expect(h).toContain('Jackson, Pollock e Ward, 3 dobras (1980)');
    expect(h).toContain('Densidade convertida em % de gordura pela equação de Siri (1961).');
    expect(h).toContain('24,44');
    expect(h).toMatch(/<th scope="row"[^>]*>Braço relaxado<\/th><td[^>]*>30,0<\/td><td[^>]*>—<\/td>/);
    expect(h).toMatch(/<th scope="row"[^>]*>Cintura<\/th><td colSpan="2"[^>]*>80,0<\/td>/);
    // estimativa não é conduta: a classificação sempre "segundo {referência}" (OMS ligada na P-08, 13/12/2026; IMC 22,9), nunca "diagnóstico"
    expect(h).toContain('Classificação segundo a OMS (2000): Eutrofia');
    expect(h).not.toMatch(/diagn[óo]stico/i);
  });

  it('"(estimado)" no peso; bioimpedância: "Informado pelo equipamento {equipamento}" junto da idade metabólica e da gordura visceral', async () => {
    const { T, paciente, id } = await cenario({
      form: { metodo: 'bioimpedancia', pesoEstimado: 'true', bia_equipamento: 'Balança X', bia_perc_gordura: '30', bia_idade_metabolica: '40', bia_gordura_visceral_nivel: '8' },
    });
    const h = await render(DetalhePage as Pagina, T, paciente, id);
    expect(h).toContain('70,00 kg (estimado)');
    expect(h).toContain('40 · Informado pelo equipamento Balança X');
    expect(h).toContain('8 · Informado pelo equipamento Balança X');
    expect(h).not.toContain('Siri');
    // revisão (I-1): o % de gordura da bioimpedância aparece uma vez só (a linha geral, não a do laço do equipamento)
    expect(h.match(/<dt[^>]*>% de gordura:<\/dt>/g)).toHaveLength(1);
  });

  it('observação com quebra de linha preservada (whitespace-pre-line e overflow-wrap:anywhere)', async () => {
    const { T, paciente, id } = await cenario({ form: { observacao: 'linha 1\nlinha 2' } });
    expect(await render(DetalhePage as Pagina, T, paciente, id)).toContain('<p class="whitespace-pre-line [overflow-wrap:anywhere]">linha 1\nlinha 2</p>');
  });

  it('"Editar", "Versões anteriores" e "Excluir avaliação"; com o paciente bloqueado, só "Versões anteriores"', async () => {
    const { T, paciente, id } = await cenario();
    const h = await render(DetalhePage as Pagina, T, paciente, id);
    expect(h).toContain(`href="/painel/pacientes/${paciente.id}/antropometria/${id}/editar"`);
    expect(h).toContain(`href="/painel/pacientes/${paciente.id}/antropometria/${id}/versoes"`);
    expect(h).toContain('[ConfirmarBotao Excluir esta avaliação? As fotos e os anexos dela também serão excluídos. Não é possível desfazer. | Excluir avaliação]');
    const b = await cenario({ status: 'bloqueado' });
    const hb = await render(DetalhePage as Pagina, b.T, b.paciente, b.id);
    expect(hb).not.toContain('/editar"');
    expect(hb).not.toContain('[ConfirmarBotao');
    expect(hb).toContain('>Versões anteriores</a>');
  });

  it('"Fotos e anexos" (US-338): a lista sem miniatura nem URL de imagem, "Abrir" pela rota auditada, "Total", "Ver fotos"; bloqueado sem incluir nem excluir', async () => {
    const { incluirArquivoDaAvaliacao } = await import('@/modules/pacientes/avaliacao-arquivos');
    const { default: sharp } = await import('sharp');
    const { T, paciente, id } = await cenario();
    const vazio = await render(DetalhePage as Pagina, T, paciente, id);
    expect(vazio).toMatch(/<h3 id="avaliacao-arquivos"[^>]*>Fotos e anexos<\/h3><p role="status"><\/p>/);
    expect(vazio).toContain('Nenhuma foto ou anexo.');
    expect(vazio).toContain('>Incluir foto</button>');
    expect(vazio).toContain('>Incluir anexo</button>');
    expect(vazio).not.toContain('Ver fotos');
    const jpeg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#999999' } }).jpeg().toBuffer();
    await incluirArquivoDaAvaliacao(T.ctx, paciente.id, id, { tipo: 'foto', posicao: 'costas', concordou: 'on', conteudo: jpeg }, { db });
    await incluirArquivoDaAvaliacao(T.ctx, paciente.id, id, { tipo: 'laudo_equipamento', conteudo: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(400 * 1024)]) }, { db });
    const h = await render(DetalhePage as Pagina, T, paciente, id);
    const hoje = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
    expect(h).toContain(`<span>Foto — Costas · 0,1 MB · incluída em ${hoje}</span>`);
    expect(h).toContain(`<span>Laudo do equipamento · PDF · 0,4 MB · incluído em ${hoje}</span>`);
    expect(h).toMatch(new RegExp(`<a href="/api/painel/pacientes/${paciente.id}/avaliacoes/${id}/arquivos/[0-9a-f-]{36}" aria-label="Abrir o laudo do equipamento"`));
    expect(h).toContain('[ConfirmarBotao Excluir esta foto? Não é possível desfazer. | Excluir]');
    expect(h).toContain('[ConfirmarBotao Excluir este anexo? Não é possível desfazer. | Excluir]');
    expect(h).toContain('Total: 0,4 de 8 MB');
    expect(h).toContain(`href="/painel/pacientes/${paciente.id}/antropometria/${id}/fotos"`);
    expect(h).not.toContain('/api/arquivos');
    expect(h).not.toContain('<img');
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, paciente.id)), db);
    const [bloq] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, paciente.id)), db);
    const hb = await render(DetalhePage as Pagina, T, bloq, id);
    expect(hb).not.toContain('Incluir foto');
    expect(hb).not.toContain('Incluir anexo');
    expect(hb).not.toContain('[ConfirmarBotao');
    expect(hb).toContain('>Ver fotos</a>');
    expect(hb).toContain('aria-label="Abrir o laudo do equipamento"');
  });

  it('avaliação de outro paciente ou id inexistente → 404', async () => {
    const { T, paciente } = await cenario();
    const outro = await novoPaciente(db, T.ctx);
    const { id: daOutra } = await registrarAntropometria(T.ctx, T.tenant, outro.id, entradaDoFormulario({ ...BASE, metodo: 'nenhum' }), { db, now });
    for (const Page of [DetalhePage, EditarPage, VersoesPage] as Pagina[]) {
      await expect(render(Page, T, paciente, daOutra)).rejects.toThrow('notFound');
      await expect(render(Page, T, paciente, randomUUID())).rejects.toThrow('notFound');
    }
  });
});

describe('edição (/antropometria/[avaliacaoId]/editar)', () => {
  it('h2 "Editar a avaliação de {data}", o formulário em modo edição com os valores gravados e o updatedAt da linha', async () => {
    const { T, paciente, id } = await cenario();
    const h = await render(EditarPage as Pagina, T, paciente, id);
    expect(h).toMatch(/<h2 id="editar-avaliacao-titulo" tabindex="-1"[^>]*>Editar a avaliação de 01\/09\/2026<\/h2>/);
    expect(h).toContain('[AntropometriaForm edicao]');
    const [linha] = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, id)), db);
    expect(atual.form?.inicial).toMatchObject({ data: '2026-09-01', pesoKg: '70', alturaCm: '175', metodo: 'dobras', protocolo: 'jp3', dobra_triceps: '20', circ_cintura: '80', updatedAt: linha.updatedAt.toISOString() });
    expect(atual.form?.legados).toEqual([]);
  });

  it('a linha legada (sem método nem fase, com a circunferência antiga sem lado) leva o legado ao formulário (RN-331, RN-338)', async () => {
    const T = await novoTenant(db);
    const p = await novoPaciente(db, T.ctx);
    const [{ id }] = await withTenant(
      T.ctx,
      (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-08-01', pesoKg: 72, alturaCm: 170, circunferencias: { braco: 30, cintura: 80 }, protocolo: 'nenhum' }).returning({ id: anthropometry.id }),
      db,
    );
    await render(EditarPage as Pagina, T, p, id);
    expect(atual.form?.inicial).toMatchObject({ fase: 'adulto', metodo: 'nenhum', circ_braco: '30', legado_braco: 'nao_sei', circ_cintura: '80' });
    expect(atual.form?.legados).toEqual([{ id: 'braco', rotulo: 'Braço', sucessora: 'Braço relaxado', grupo: 'membros_superiores' }]);
  });

  it('revisão (T5-01): linha antiga com dobras + paciente sem nascimento → a edição salva (com o aviso), sem descartar as dobras', async () => {
    const T = await novoTenant(db);
    // sem nascimento nem sexo só o paciente que veio da página pública (CHECK patients_nascimento_e_sexo)
    const p = await novoPaciente(db, T.ctx, { dataNascimento: null, sexo: null, origem: 'agendamento_publico' });
    const [{ id }] = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .insert(anthropometry)
          .values({ tenantId: T.tenantId, patientId: p.id, data: '2026-08-01', pesoKg: 70, alturaCm: 175, protocolo: 'jp3', dobrasMm: { triceps: 20, suprailiaca: 20, coxa: 20 }, densidade: 1.05, percGordura: 24.44 })
          .returning({ id: anthropometry.id }),
      db,
    );
    await render(EditarPage as Pagina, T, p, id);
    // o que o formulário envia: os valores da linha (o protocolo gravado vai no campo oculto) com o peso corrigido
    const enviado: Record<string, string> = { ...(atual.form?.inicial as Record<string, string>), pesoKg: '71' };
    expect(enviado).toMatchObject({ metodo: 'dobras', protocolo: 'jp3' });
    const { updatedAt, ...campos } = enviado;
    const r = await editarAntropometria(T.ctx, T.tenant, p.id, id, { ...entradaDoFormulario(campos), justificativa: 'Peso digitado errado', updatedAt }, { db, now });
    expect(r.avisos).toContain(MSG_CADASTRO_INCOMPLETO);
    const [l] = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, id)), db);
    expect(l).toMatchObject({ pesoKg: 71, protocolo: 'jp3', metodoComposicao: 'dobras', dobrasMm: { triceps: 20, suprailiaca: 20, coxa: 20 } });
    // o detalhe para onde a action redireciona (&cadastro=incompleto) dá o aviso no mesmo role="status"
    const [pac] = await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), db);
    expect(await render(DetalhePage as Pagina, T, pac, id, { ok: 'alterada', cadastro: 'incompleto' })).toContain(
      `<p role="status">Avaliação alterada. A versão anterior foi guardada. ${MSG_CADASTRO_INCOMPLETO}</p>`,
    );
  });

  it('paciente bloqueado: o formulário só de leitura, com o aviso', async () => {
    const { T, paciente, id } = await cenario({ status: 'bloqueado' });
    const h = await render(EditarPage as Pagina, T, paciente, id);
    expect(h).toContain('[AntropometriaForm edicao leitura]');
    expect(h).toContain('Paciente bloqueado por pedido de exclusão');
  });
});

describe('versões anteriores (/antropometria/[avaliacaoId]/versoes)', () => {
  it('sem versão: "Esta avaliação ainda não foi alterada."', async () => {
    const { T, paciente, id } = await cenario();
    const h = await render(VersoesPage as Pagina, T, paciente, id);
    expect(h).toMatch(/<h2 id="versoes-titulo" tabindex="-1"[^>]*>Versões anteriores da avaliação de 01\/09\/2026<\/h2>/);
    expect(h).toContain('Esta avaliação ainda não foi alterada.');
  });

  it('"Versão 1 · dd/mm/aaaa hh:mm · {quem}", a justificativa e as mudanças; a observação com "antes" e "depois" em dois blocos', async () => {
    const { T, paciente, id } = await cenario({ form: { observacao: 'antes\ndo ajuste' } });
    const [l] = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, id)), db);
    await editarAntropometria(
      T.ctx,
      T.tenant,
      paciente.id,
      id,
      {
        ...entradaDoFormulario({ ...BASE, metodo: 'dobras', protocolo: 'jp3', dobra_triceps: '20', dobra_suprailiaca: '20', dobra_coxa: '20', circ_cintura: '82', circ_braco_relaxado_d: '30', observacao: 'depois\ndo ajuste' }),
        justificativa: 'Cintura medida de novo',
        updatedAt: l.updatedAt.toISOString(),
      },
      { db, now },
    );
    const h = await render(VersoesPage as Pagina, T, paciente, id);
    expect(h).toMatch(/<h3[^>]*>Versão 1 · \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · Debby Silva<\/h3>/);
    expect(h).toContain('Justificativa: Cintura medida de novo');
    expect(h).toContain('Cintura: 80,0 → 82,0');
    // uma abertura da tela = um `ler` só (o de antropometria_versoes; o título vem da mesma leitura)
    const leituras = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidadeId, id))), db);
    expect(leituras.map((l) => l.entidade)).toEqual(['antropometria_versoes']);
    expect(h).toMatch(/>Antes<\/p><p class="whitespace-pre-line \[overflow-wrap:anywhere\]">antes\ndo ajuste<\/p><p[^>]*>Depois<\/p><p class="whitespace-pre-line \[overflow-wrap:anywhere\]">depois\ndo ajuste<\/p>/);
  });
});
