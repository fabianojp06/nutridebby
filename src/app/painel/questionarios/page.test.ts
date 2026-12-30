import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../test/pacientes';
import { ASSINATURA_ISENTA, definirAssinaturaDeTeste } from '../../../../test/planos';

/** Plano 27, Tarefa 2 (US-520, US-522; spec §6.2): as telas dos questionários pré-consulta com o banco de verdade. */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('./actions', () => ({ salvarQuestionarioAction: vi.fn(), arquivarQuestionarioAction: vi.fn(), configurarEnvioAutomaticoAction: vi.fn() }));
vi.mock('@/app/painel/anamnese/modelos/actions', () => ({ salvarModeloAction: vi.fn(), arquivarModeloAction: vi.fn(), aprovarModeloAnamneseAction: vi.fn() }));
vi.mock('@/components/confirmar-botao', () => ({ ConfirmarBotao: ({ mensagem, children }: { mensagem: string; children: string }) => `[ConfirmarBotao ${mensagem} | ${children}]` }));

const { default: Lista } = await import('./page');
const { default: Novo } = await import('./novo/page');
const { default: Editar } = await import('./[modeloId]/page');
const { default: ModelosDeAnamnese } = await import('@/app/painel/anamnese/modelos/page');
const { EnvioAutomaticoForm } = await import('./envio-automatico');
const { closeDb } = await import('@/db/client');
const { listarModelos } = await import('@/modules/pacientes/anamnese');
const { MSG_QUESTIONARIO: M } = await import('@/modules/questionarios/constantes');
const { arquivarQuestionario, configurarEnvioAutomatico, listarQuestionarios, salvarQuestionario } = await import('@/modules/questionarios/modelos');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

async function tenant(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant, ...ASSINATURA_ISENTA } };
  return T;
}
const lista = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await Lista({ searchParams: Promise.resolve(sp) } as never));
const editar = async (id: string) => renderToStaticMarkup(await Editar({ params: Promise.resolve({ modeloId: id }) } as never));
const tag = (h: string, id: string) => new RegExp(`<(?:input|select|textarea)[^>]*id="${id}"[^>]*>`).exec(h)?.[0] ?? '';
/** O elemento do formulário do cartão na árvore da página (antes de renderizar): a `key` decide se o React o remonta. */
type No = { type?: unknown; key?: string | null; props?: { children?: unknown } };
const formularioDoAutomatico = (no: unknown): No | null => {
  if (Array.isArray(no)) {
    for (const filho of no) {
      const achado = formularioDoAutomatico(filho);
      if (achado) return achado;
    }
    return null;
  }
  if (!no || typeof no !== 'object') return null;
  const el = no as No;
  return el.type === EnvioAutomaticoForm ? el : formularioDoAutomatico(el.props?.children);
};
const chaveDoAutomatico = async () => formularioDoAutomatico(await Lista({ searchParams: Promise.resolve({}) } as never))?.key;
const linhaDe = (h: string, nome: string) => new RegExp(`<li[^>]*>(?:(?!</li>)[\\s\\S])*${nome}(?:(?!</li>)[\\s\\S])*</li>`).exec(h)?.[0] ?? '';

describe('/painel/questionarios (US-520, US-522)', () => {
  it('os textos da spec §6.2 nas constantes', () => {
    expect(M.titulo).toBe('Questionários pré-consulta');
    expect(M.cartaoConfiguracoes).toBe('Perguntas que o paciente responde antes da consulta.');
    expect(M.vazio).toBe('Nenhum questionário. Toque em Novo questionário para criar o primeiro.');
    expect(M.confirmarArquivarAutomatico).toBe('Arquivar este questionário? O envio automático será desligado.');
    expect(M.introducaoDica).toBe('Aparece no topo, antes das perguntas. Ex.: por que você pede as respostas.');
    expect(M.automatico.estado({ quando: 'primeira', dias: 2 })).toBe('Envio automático ligado: 2 dias antes da primeira consulta.');
    expect(M.automatico.estado({ quando: 'todas', dias: 2 })).toBe('Envio automático ligado: 2 dias antes de toda consulta.');
    expect(M.automatico.estado({ quando: 'primeira', dias: 1 })).toBe('Envio automático ligado: 1 dia antes da primeira consulta.');
    expect(M.automatico.estado(null)).toBe('Envio automático desligado.');
    expect([1, 2, 7].map(M.automatico.dias)).toEqual(['1 dia antes', '2 dias antes', '7 dias antes']);
  });

  it('primeiro acesso: h1, "Novo questionário" com o alvo do guia, o padrão com o selo "Padrão" e "12 perguntas"; o cartão desligado; nenhum aviso de sucesso', async () => {
    await tenant();
    const h = await lista();
    expect(h).toContain('<h1 class="font-titulo text-2xl font-semibold">Questionários pré-consulta</h1>');
    expect(h).toMatch(/<a[^>]*href="\/painel\/questionarios\/novo"[^>]*data-guia="questionarios-novo"[^>]*>Novo questionário<\/a>|<a[^>]*data-guia="questionarios-novo"[^>]*href="\/painel\/questionarios\/novo"[^>]*>Novo questionário<\/a>/);
    const padrao = linhaDe(h, 'Questionário pré-consulta');
    expect(padrao).toContain('<span class="rounded-full bg-linha px-2 py-0.5 text-sm text-texto">Padrão</span>');
    expect(padrao).toContain('12 perguntas');
    expect(padrao).toContain(`[ConfirmarBotao ${M.confirmarArquivar} | Arquivar]`);
    expect(h).toMatch(/<section[^>]*data-guia="questionarios-automatico"[^>]*aria-labelledby="envio-automatico"|<section[^>]*aria-labelledby="envio-automatico"[^>]*data-guia="questionarios-automatico"/);
    expect(h).toContain('<h2 id="envio-automatico" class="font-titulo text-lg font-semibold">Envio automático</h2>');
    expect(h).toContain('<p class="mb-4">Envio automático desligado.</p>');
    expect(tag(h, 'automatico-ligado')).toMatch(/type="checkbox"/);
    expect(tag(h, 'automatico-ligado')).not.toContain('checked');
    expect(h).toContain('<label for="automatico-ligado" class="font-medium">Enviar sozinho</label><span id="automatico-ligado-estado" class="text-suave">Desligado</span>');
    for (const t of ['Questionário', 'Antecedência']) expect(h).toContain(`>${t}</label>`);
    expect(h).toContain('<legend class="font-medium">Quando</legend>');
    for (const t of ['Só antes da primeira consulta', 'Antes de toda consulta', '1 dia antes', '7 dias antes', 'Salvar envio automático']) expect(h).toContain(t);
    expect(h).not.toContain('role="status"');
  });

  it('?ok=salvo mostra "Questionário salvo."; ?ok=automatico, "Envio automático salvo."; outro valor, nada', async () => {
    await tenant();
    expect(await lista({ ok: 'salvo' })).toMatch(/<p role="status"[^>]*>Questionário salvo\.<\/p>/);
    expect(await lista({ ok: 'automatico' })).toMatch(/<p role="status"[^>]*>Envio automático salvo\.<\/p>/);
    expect(await lista({ ok: 'outro' })).not.toContain('role="status"');
  });

  it('automático ligado com 1 dia: o estado no singular, a caixa marcada, o modelo e a regra escolhidos; "Arquivar" dele com a confirmação da RN-532', async () => {
    const T = await tenant();
    const outro = await salvarQuestionario(T.ctx, null, { nome: 'Retorno mensal', perguntas: [{ tipo: 'sim_nao', rotulo: 'Melhorou?', obrigatoria: false }] }, app.db);
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: outro, quando: 'todas', dias: 1 }, { db: app.db });
    const h = await lista();
    expect(h).toContain('<p class="mb-4">Envio automático ligado: 1 dia antes de toda consulta.</p>');
    expect(tag(h, 'automatico-ligado')).toContain('checked=""');
    expect(h).toContain('<span id="automatico-ligado-estado" class="text-suave">Ligado</span>');
    expect(h).toMatch(new RegExp(`<option value="${outro}" selected="">Retorno mensal</option>`));
    expect(tag(h, 'automatico-quando-todas')).toContain('checked=""');
    expect(tag(h, 'automatico-quando-primeira')).not.toContain('checked');
    expect(h).toMatch(/<option value="1" selected="">1 dia antes<\/option>/);
    expect(linhaDe(h, 'Retorno mensal')).toContain(`[ConfirmarBotao ${M.confirmarArquivarAutomatico} | Arquivar]`);
    expect(linhaDe(h, 'Retorno mensal')).toContain('1 pergunta');
    expect(linhaDe(h, 'Questionário pré-consulta')).toContain(`[ConfirmarBotao ${M.confirmarArquivar} | Arquivar]`);
  });

  it('arquivar o modelo do automático (o "Arquivar" só revalida): o cartão remonta pela chave e abre desligado, sem o modelo arquivado', async () => {
    const T = await tenant();
    const outro = await salvarQuestionario(T.ctx, null, { nome: 'Retorno mensal', perguntas: [{ tipo: 'sim_nao', rotulo: 'Melhorou?', obrigatoria: false }] }, app.db);
    await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: outro, quando: 'todas', dias: 3 }, { db: app.db });
    const antes = await chaveDoAutomatico();
    expect(tag(await lista(), 'automatico-ligado')).toContain('checked=""');
    await arquivarQuestionario(T.ctx, outro, app.db);
    const depois = await chaveDoAutomatico();
    expect(antes).toBeTruthy();
    expect(depois).toBeTruthy();
    expect(depois).not.toBe(antes);
    const h = await lista();
    expect(h).toContain('<p class="mb-4">Envio automático desligado.</p>');
    expect(tag(h, 'automatico-ligado')).not.toContain('checked');
    expect(h).toContain('<span id="automatico-ligado-estado" class="text-suave">Desligado</span>');
    expect(h).not.toContain(`value="${outro}"`);
    expect(h).toMatch(/<option value="[^"]+" selected="">Questionário pré-consulta<\/option>/);
    expect(h).not.toContain('Escolha o questionário');
    // sem mudar nada gravado, a chave é a mesma (o formulário não remonta à toa)
    expect(await chaveDoAutomatico()).toBe(depois);
  });

  it('arquivar o modelo escolhido com o automático desligado também troca a chave (o seletor não fica no modelo que saiu)', async () => {
    const T = await tenant();
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    await salvarQuestionario(T.ctx, null, { nome: 'Retorno mensal', perguntas: [{ tipo: 'sim_nao', rotulo: 'Melhorou?', obrigatoria: false }] }, app.db);
    const antes = await chaveDoAutomatico();
    await arquivarQuestionario(T.ctx, padrao.id, app.db);
    expect(await chaveDoAutomatico()).not.toBe(antes);
    expect(await lista()).toMatch(/<option value="[^"]+" selected="">Retorno mensal<\/option>/);
  });

  it('todos arquivados: o vazio da spec, e o seletor do cartão pede "Escolha o questionário"', async () => {
    const T = await tenant();
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    await arquivarQuestionario(T.ctx, padrao.id, app.db);
    const h = await lista();
    expect(h).toContain('<p class="text-suave">Nenhum questionário. Toque em Novo questionário para criar o primeiro.</p>');
    expect(h).toContain('<option value="" selected="">Escolha o questionário</option>');
  });
});

describe('editor do questionário (spec §6.2, "Editor")', () => {
  it('novo: os rótulos do questionário e o "Texto de abertura" com a dica ligada ao campo', async () => {
    await tenant();
    const h = renderToStaticMarkup(await Novo());
    expect(h).toContain('>Novo questionário</h1>');
    expect(h).toContain('<label for="nome-modelo" class="block font-medium">Nome do questionário</label>');
    expect(h).toContain('<label for="introducao-modelo" class="block font-medium">Texto de abertura</label>');
    expect(h).toContain('<p id="introducao-modelo-dica" class="text-sm text-suave">Aparece no topo, antes das perguntas. Ex.: por que você pede as respostas.</p>');
    expect(tag(h, 'introducao-modelo')).toMatch(/maxLength="600"/i);
    expect(tag(h, 'introducao-modelo')).toContain('aria-describedby="introducao-modelo-dica"');
    expect(h).toMatch(/<button[^>]*>Salvar questionário<\/button>/);
    expect(h).not.toContain('Salvar modelo');
  });

  it('editar: abre o modelo com a abertura; modelo de anamnese, arquivado ou id inválido → 404', async () => {
    const T = await tenant();
    const [padrao] = await listarQuestionarios(T.ctx, app.db);
    const h = await editar(padrao.id);
    expect(h).toContain('>Editar questionário</h1>');
    expect(h).toContain('value="Questionário pré-consulta"');
    expect(h).toContain('Estas perguntas ajudam a aproveitar melhor o tempo da consulta.');
    const [anamnese] = await listarModelos(T.ctx, app.db);
    await arquivarQuestionario(T.ctx, padrao.id, app.db);
    for (const id of [anamnese.id, padrao.id, 'abc']) await expect(editar(id), id).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });

  it('a anamnese continua com "Nome do modelo" e "Salvar modelo", sem "Texto de abertura"; a lista dela marca o padrão com o selo "Padrão"', async () => {
    const T = await tenant();
    const [anamnese] = await listarModelos(T.ctx, app.db);
    const { default: EditarAnamnese } = await import('@/app/painel/anamnese/modelos/[modeloId]/page');
    const h = renderToStaticMarkup(await EditarAnamnese({ params: Promise.resolve({ modeloId: anamnese.id }) } as never));
    expect(h).toContain('<label for="nome-modelo" class="block font-medium">Nome do modelo</label>');
    expect(h).toMatch(/<button[^>]*>Salvar modelo<\/button>/);
    expect(h).not.toContain('Texto de abertura');
    const l = renderToStaticMarkup(await ModelosDeAnamnese());
    expect(l).toContain('<span>Anamnese geral</span><span class="rounded-full bg-linha px-2 py-0.5 text-sm text-texto">Padrão</span>');
    expect(l).not.toContain('(padrão)');
  });
});

describe('plano do consultório (Planos e Cobrança, E1-03/E1-05)', () => {
  const CONVITE = 'Este recurso faz parte do plano Consultório';
  async function comPlano(estado: 'ativa' | 'isenta', plano: 'essencial' | 'consultorio' | null) {
    const T = await tenant();
    await definirAssinaturaDeTeste(owner.db, T.tenantId, estado, plano);
    const [m] = await listarQuestionarios(T.ctx, app.db);
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant, plano, assinaturaEstado: estado } };
    return { T, modeloId: m.id };
  }

  it('ativa/essencial: lista, novo e editar mostram o convite, sem editor nem modelos', async () => {
    const { modeloId } = await comPlano('ativa', 'essencial');
    for (const h of [await lista(), renderToStaticMarkup(await Novo()), await editar(modeloId)]) {
      expect(h).toContain(CONVITE);
      expect(h).toMatch(/<h1[^>]*>Questionários antes da consulta<\/h1>/); // a tela bloqueada tem o título de nível 1
      expect(h).toContain('O plano do seu consultório é o Essencial');
      expect(h).not.toContain('Envio automático');
      expect(h).not.toContain('Questionário pré-consulta</span>');
    }
  });

  it('ativa/consultorio e isenta continuam vendo a tela normal', async () => {
    for (const [estado, plano] of [['ativa', 'consultorio'], ['isenta', null]] as const) {
      const { modeloId } = await comPlano(estado, plano);
      expect(await lista()).not.toContain(CONVITE);
      expect(await lista()).toContain('Envio automático');
      expect(renderToStaticMarkup(await Novo())).not.toContain(CONVITE);
      expect(await editar(modeloId)).not.toContain(CONVITE);
    }
  });
});
