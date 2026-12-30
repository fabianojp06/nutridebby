import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { consultaDireta } from '../../../../../../../test/agenda';
import { makeDb } from '../../../../../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../../test/pacientes';
import { ASSINATURA_ISENTA, definirAssinaturaDeTeste } from '../../../../../../../test/planos';

/**
 * Plano 27, Tarefa 3 (US-521, US-525, RN-525, RN-530; spec §6.2, §7): Anamnese › Questionários (navegação, "Enviar
 * questionário", a lista em tabela e em cartões) e a tela do envio (respostas em `dl`, aviso de imutabilidade, cancelar,
 * reenviar), com o banco de verdade.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown; paciente: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useActionState: (_acao: unknown, inicial: unknown) => [inicial, () => {}, false],
}));
vi.mock('../../prontuario', () => ({ carregarProntuario: vi.fn(async () => sessao.atual) }));
vi.mock('./actions', () => ({ enviarQuestionarioAction: vi.fn(), cancelarEnvioAction: vi.fn(), reenviarAction: vi.fn() }));
vi.mock('../actions', () => ({ preencherAnamneseAction: vi.fn(), atualizarAnamneseAction: vi.fn(), preencherDoQuestionarioAction: vi.fn() }));
vi.mock('@/components/confirmar-botao', () => ({ ConfirmarBotao: ({ mensagem, children }: { mensagem: string; children: string }) => `[ConfirmarBotao ${mensagem} | ${children}]` }));
vi.mock('@/components/foco-na-ancora', () => ({ FocoNaAncora: () => null }));

const { default: Lista } = await import('./page');
const { default: Envio } = await import('./[envioId]/page');
const { default: Anamneses } = await import('../page');
const { default: NovaAnamnese } = await import('../nova/page');
const { default: AnamneseLida } = await import('../[anamneseId]/page');
const { atualizarAnamnese, preencherAnamneseDoQuestionario } = await import('@/modules/pacientes/anamnese');
const { closeDb } = await import('@/db/client');
const { patients, questionarioEnvios } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { stopBoss } = await import('@/jobs/boss');
const { MSG_ENVIO: M } = await import('@/modules/questionarios/constantes');
const { cancelarEnvio, enviarQuestionario } = await import('@/modules/questionarios/envios');
const { arquivarQuestionario, listarQuestionarios, salvarQuestionario } = await import('@/modules/questionarios/modelos');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const deps = { db: app.db, appUrl: 'https://nutri.exemplo.com' };
const TEXTO_LIVRE = 'whitespace-pre-line wrap-break-word';

async function cenario(extra: Parameters<typeof novoPaciente>[2] = {}) {
  const T = await novoTenant(app.db);
  const [padrao] = await listarQuestionarios(T.ctx, app.db);
  const p = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza', ...extra });
  const usar = async () => {
    const [atual] = await owner.db.select().from(patients).where(eq(patients.id, p.id));
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, fuso: FUSO, nomeExibicao: T.tenant.nomeExibicao, ...ASSINATURA_ISENTA }, paciente: { ...atual, nomeSocial: null } };
  };
  await usar();
  return { T, p, modeloId: padrao.id, usar };
}
const lista = async (id: string, sp: Record<string, string> = {}) => renderToStaticMarkup(await Lista({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) } as never));
const envio = async (id: string, envioId: string, sp: Record<string, string> = {}) =>
  renderToStaticMarkup(await Envio({ params: Promise.resolve({ id, envioId }), searchParams: Promise.resolve(sp) } as never));
const navDe = (h: string) => /<nav aria-label="Seções da anamnese">[\s\S]*?<\/nav>/.exec(h)?.[0] ?? '';
const responder = (T: TenantDeTeste, patientId: string, envioId: string, respostas: Record<string, unknown>) =>
  withTenant(
    ctxPaciente(T.tenantId, patientId),
    (tx) => tx.execute(sql`update questionario_envios set situacao = 'respondido', respostas = ${JSON.stringify(respostas)}::jsonb, respondido_via = 'app' where id = ${envioId}`),
    app.db,
  );

describe('Anamnese › Questionários (US-521, §7)', () => {
  it('navegação "Anamneses · Questionários" com aria-current na atual; "Voltar para Anamnese"; cartão "Enviar questionário" com o título focável (#enviar)', async () => {
    const { p } = await cenario();
    const h = await lista(p.id);
    const nav = navDe(h);
    expect(nav).toContain('>Anamneses</a>');
    expect(nav).toMatch(/<a [^>]*aria-current="page"[^>]*>Questionários<\/a>/);
    expect(nav).not.toMatch(/aria-current="page"[^>]*>Anamneses</);
    expect(h).toContain(`href="/painel/pacientes/${p.id}/anamnese"`);
    expect(h).toContain('>Voltar para Anamnese</a>');
    expect(h).toMatch(/<h2 id="enviar" tabindex="-1"[^>]*>Enviar questionário<\/h2>/);
    expect(h).toContain('<label for="enviar-modelo" class="block font-medium">Questionário</label>');
    expect(h).toContain('<label for="enviar-consulta" class="block font-medium">Consulta</label>');
    expect(h).toContain('<option value="" selected="">Sem consulta ligada</option>'); // sem consulta futura, a única opção
    expect(h).toMatch(/<option value="[0-9a-f-]{36}" selected="">Questionário pré-consulta<\/option>/);
    expect(h).toContain('>Enviar questionário</button>');
    expect(h).toContain('<p>Nenhum questionário enviado.</p>');
  });

  it('com consulta futura: o seletor traz "{data} às {hora}" (a mais próxima selecionada) e "Sem consulta ligada" por último', async () => {
    const { T, p } = await cenario();
    const c = await consultaDireta(app.db, T.ctx, p.id, new Date(Date.now() + 3 * 86_400_000));
    const h = await lista(p.id);
    const seletor = /<select id="enviar-consulta"[\s\S]*?<\/select>/.exec(h)![0];
    expect(seletor).toMatch(new RegExp(`<option value="${c}" selected="">\\d{2}/\\d{2}/\\d{4} às \\d{2}:\\d{2}</option><option value="">Sem consulta ligada</option></select>$`));
  });

  it('a lista: tabela com caption e th scope (1280 px) e cartões (360 px); situação em texto; "Automático"; o nome do modelo leva às respostas', async () => {
    const { T, p, modeloId } = await cenario();
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId }, deps);
    // um envio do worker (automático)
    await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx.insert(questionarioEnvios).values({ tenantId: T.tenantId, patientId: p.id, modeloId, modeloSnapshot: { nome: 'Questionário pré-consulta', perguntas: [] }, origem: 'automatico', expiraEm: new Date(Date.now() + 3 * 86_400_000) }),
      app.db,
    );
    const h = await lista(p.id);
    expect(h).toContain('<caption class="sr-only">Questionários enviados</caption>');
    for (const c of ['Questionário', 'Consulta', 'Enviado em', 'Situação']) expect(h).toContain(`<th scope="col" class="px-2 py-1">${c}</th>`);
    expect(h).toMatch(/<table class="hidden w-full text-left md:table">/);
    expect(h).toMatch(/<ul class="space-y-3 md:hidden" aria-label="Questionários enviados">/);
    expect(h).toMatch(/Aguardando resposta · vence em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
    expect(h).toContain('>Automático</span>');
    expect(h).toContain(`href="/painel/pacientes/${p.id}/anamnese/questionarios/${id}"`);
    expect(h).toContain('Consulta: —');
  });

  it('sucesso do envio pelo `?ok=enviado` (com o primeiro nome) e do cancelamento; código desconhecido não mostra nada', async () => {
    const { p } = await cenario();
    expect(await lista(p.id, { ok: 'enviado' })).toContain('Questionário enviado. Ana recebe o link por e-mail e, se usar o app, um aviso no celular.');
    expect(await lista(p.id, { ok: 'cancelado' })).toContain('Envio cancelado.');
    const h = await lista(p.id, { ok: '<script>' });
    expect(h).not.toContain('role="status"');
  });

  it('paciente arquivado, bloqueado ou sem e-mail: o texto da §6.2 no lugar do formulário', async () => {
    for (const [extra, texto] of [
      [{ status: 'arquivado' }, M.arquivado],
      [{ email: '' }, M.semEmail],
    ] as const) {
      const { p } = await cenario(extra);
      const h = await lista(p.id);
      expect(h, texto).toContain(`<p>${texto}</p>`);
      expect(h).not.toContain('>Enviar questionário</button>');
    }
    const { p, usar } = await cenario();
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    await usar();
    expect(await lista(p.id)).toContain('<p>Paciente bloqueado: só consulta.</p>');
  });

  it('todos os modelos arquivados: "Nenhum questionário ativo…" no lugar do formulário', async () => {
    const { T, p, modeloId } = await cenario();
    await arquivarQuestionario(T.ctx, modeloId, app.db);
    const h = await lista(p.id);
    expect(h).toContain('<p>Nenhum questionário ativo. Crie um em Configurações › Questionários pré-consulta.</p>');
    expect(h).not.toContain('>Enviar questionário</button>');
  });

  it('a aba Anamneses ganha a mesma navegação, com "Anamneses" como a atual', async () => {
    const { p } = await cenario();
    const h = renderToStaticMarkup(await Anamneses({ params: Promise.resolve({ id: p.id }) } as never));
    expect(navDe(h)).toMatch(/<a [^>]*aria-current="page"[^>]*>Anamneses<\/a>/);
    expect(navDe(h)).toContain(`href="/painel/pacientes/${p.id}/anamnese/questionarios"`);
  });
});

describe('tela do envio (US-525, RN-525)', () => {
  it('aguardando: a situação, "Cancelar envio" com a confirmação e a dica do e-mail corrigido; sem respostas', async () => {
    const { T, p, modeloId } = await cenario();
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId }, deps);
    const h = await envio(p.id, id);
    expect(navDe(h)).toMatch(/aria-current="page"[^>]*>Questionários</);
    expect(h).toContain('<h2 id="envio-titulo" class="wrap-break-word text-lg font-semibold">Questionário pré-consulta</h2>');
    expect(h).toMatch(/Aguardando resposta · vence em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}/);
    expect(h).toContain('Corrigiu o e-mail do paciente? Cancele este envio e reenvie: o link antigo deixa de valer.');
    expect(h).toContain('[ConfirmarBotao Cancelar este envio? O link deixa de funcionar. | Cancelar envio]');
    expect(h).not.toContain('<dl');
    expect(h).not.toContain('Respostas enviadas pelo paciente.');
    expect(await envio(p.id, id, { erro: 'respondido' })).toContain('Este envio já foi respondido.');
  });

  it('titular bloqueado: o envio aguardando fica só em leitura ("Paciente bloqueado: só consulta.", sem "Cancelar envio")', async () => {
    const { T, p, modeloId, usar } = await cenario();
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId }, deps);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    await usar();
    const h = await envio(p.id, id);
    expect(h).toContain('<p>Paciente bloqueado: só consulta.</p>');
    expect(h).not.toContain('Cancelar envio');
  });

  it('respondido: "Respondido pelo paciente em … · pelo app", o aviso fixo de imutabilidade e as respostas em dl (texto livre, sim/não, número com unidade, lista, "Sem resposta")', async () => {
    const T = await novoTenant(app.db);
    const modeloId = await salvarQuestionario(
      T.ctx,
      null,
      {
        nome: 'Retorno',
        perguntas: [
          { tipo: 'texto_longo', rotulo: 'Como foi o mês?', obrigatoria: true },
          { tipo: 'sim_nao', rotulo: 'Treinou?', obrigatoria: false },
          { tipo: 'numero', rotulo: 'Copos de água', obrigatoria: false, unidade: 'copos' },
          { tipo: 'multipla_escolha', rotulo: 'Refeições', obrigatoria: false, opcoes: ['Café', 'Almoço', 'Jantar'] },
          { tipo: 'texto_curto', rotulo: 'Algo mais?', obrigatoria: false },
        ],
      },
      app.db,
    );
    const p = await novoPaciente(app.db, T.ctx);
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, fuso: FUSO, ...ASSINATURA_ISENTA }, paciente: { ...p, nomeSocial: null } };
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId }, deps);
    const [e] = await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.id, id));
    const [q1, q2, q3, q4] = e.modeloSnapshot.perguntas.map((x) => x.id);
    await responder(T, p.id, id, { [q1]: 'Bem.\nMelhor que o anterior.', [q2]: true, [q3]: 6.5, [q4]: ['Café', 'Jantar'] });
    const h = await envio(p.id, id);
    expect(h).toMatch(/Respondido pelo paciente em \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2} · pelo app/);
    expect(h).toContain('Respostas enviadas pelo paciente. Não podem ser alteradas; para corrigir ou completar, copie para uma anamnese.');
    expect(h).toContain(`<dt class="font-medium ${TEXTO_LIVRE}">Como foi o mês?</dt><dd class="${TEXTO_LIVRE}"><span class="${TEXTO_LIVRE}">Bem.\nMelhor que o anterior.</span></dd>`);
    expect(h).toContain('>Sim</dd>');
    expect(h).toContain('>6,5 copos</dd>');
    expect(h).toMatch(/<ul class="list-disc pl-5"><li class="whitespace-pre-line wrap-break-word">Café<\/li><li class="whitespace-pre-line wrap-break-word">Jantar<\/li><\/ul>/);
    expect(h).toContain('<span class="text-suave">Sem resposta</span>');
    expect(h).not.toContain('Cancelar envio');
    expect(h).not.toContain('>Reenviar<');
  });

  it('cancelado: "Reenviar"; com o paciente arquivado, o texto do arquivado no lugar; de outro paciente → 404', async () => {
    const { T, p, modeloId, usar } = await cenario();
    const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId }, deps);
    await cancelarEnvio(T.ctx, p.id, id, deps);
    const h = await envio(p.id, id, { ok: 'cancelado' });
    expect(h).toContain('Envio cancelado.');
    expect(h).toContain('>Cancelado<');
    expect(h).toContain('>Reenviar</button>');
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, p.id)), app.db);
    await usar();
    const arquivado = await envio(p.id, id);
    expect(arquivado).toContain(`<p>${M.arquivado}</p>`);
    expect(arquivado).not.toContain('>Reenviar</button>');
    const outro = await novoPaciente(app.db, T.ctx);
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, fuso: FUSO, ...ASSINATURA_ISENTA }, paciente: { ...outro, nomeSocial: null } };
    await expect(envio(outro.id, id)).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });
});

describe('Plano 27, Tarefa 6 (US-525, RN-531): "Copiar para uma anamnese", a faixa da cópia e a nota SIC', () => {
  const nova = async (id: string, sp: Record<string, string>) =>
    renderToStaticMarkup(await NovaAnamnese({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) } as never));
  const lida = async (id: string, anamneseId: string) => renderToStaticMarkup(await AnamneseLida({ params: Promise.resolve({ id, anamneseId }) } as never));
  const hojeEmSP = () => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO }).format(new Date());

  async function respondido() {
    const c = await cenario();
    const { id } = await enviarQuestionario(c.T.ctx, c.p.id, { modeloId: c.modeloId }, deps);
    const [e] = await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.id, id));
    const [q1] = e.modeloSnapshot.perguntas;
    await responder(c.T, c.p.id, id, { [q1.id]: 'Emagrecer com saúde\nhttps://exemplo.com.br/um-link-bem-comprido-sem-espaco' });
    return { ...c, envioId: id, q1, nome: e.modeloSnapshot.nome };
  }

  it('o respondido mostra "Copiar para uma anamnese" (link sem prefetch para a cópia); depois de copiado, "Copiado para a anamnese de {data}" com o link, no lugar', async () => {
    const { T, p, envioId, q1 } = await respondido();
    const antes = await envio(p.id, envioId);
    expect(antes).toMatch(new RegExp(`<a[^>]*href="/painel/pacientes/${p.id}/anamnese/nova\\?questionario=${envioId}"[^>]*>Copiar para uma anamnese</a>`));
    const anamneseId = await preencherAnamneseDoQuestionario(T.ctx, { fuso: FUSO }, p.id, envioId, { [q1.id]: 'Emagrecer' }, { db: app.db });
    const depois = await envio(p.id, envioId);
    expect(depois).not.toContain('Copiar para uma anamnese');
    expect(depois).toContain(`<a class="text-link underline" href="/painel/pacientes/${p.id}/anamnese/${anamneseId}">Copiado para a anamnese de ${hojeEmSP()}</a>`);
  });

  it('titular bloqueado: o respondido fica só em leitura, sem "Copiar para uma anamnese"', async () => {
    const { p, envioId, usar } = await respondido();
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    await usar();
    expect(await envio(p.id, envioId)).not.toContain('Copiar para uma anamnese');
  });

  it('a cópia abre o formulário de sempre com o nome " (questionário)", a faixa "Veio do questionário de {data}…" e as respostas preenchidas; já copiado → o link', async () => {
    const { T, p, envioId, q1, nome } = await respondido();
    const h = await nova(p.id, { questionario: envioId });
    expect(h).toContain(`>${nome} (questionário)</h2>`);
    expect(h).toContain(`Veio do questionário de ${hojeEmSP()}. Confira e complete antes de salvar.`);
    expect(h).toContain('Emagrecer com saúde\nhttps://exemplo.com.br/um-link-bem-comprido-sem-espaco</textarea>');
    expect(h).toMatch(/<button[^>]*>Salvar anamnese<\/button>/);
    await preencherAnamneseDoQuestionario(T.ctx, { fuso: FUSO }, p.id, envioId, { [q1.id]: 'Emagrecer' }, { db: app.db });
    const ja = await nova(p.id, { questionario: envioId });
    expect(ja).toContain(`>Copiado para a anamnese de ${hojeEmSP()}</a>`);
    expect(ja).not.toContain('Salvar anamnese');
    // envio aguardando, de outro paciente ou id inválido → 404
    const { id: aguardando } = await enviarQuestionario(T.ctx, p.id, { modeloId: (await listarQuestionarios(T.ctx, app.db))[0].id }, deps);
    for (const x of [aguardando, 'abc']) await expect(nova(p.id, { questionario: x })).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
  });

  it('a anamnese copiada mostra a nota SIC (também depois de editar); a lista leva o nome com "(questionário)"', async () => {
    const { T, p, envioId, q1 } = await respondido();
    const anamneseId = await preencherAnamneseDoQuestionario(T.ctx, { fuso: FUSO }, p.id, envioId, { [q1.id]: 'Emagrecer' }, { db: app.db });
    await atualizarAnamnese(T.ctx, p.id, anamneseId, { [q1.id]: 'Emagrecer e dormir melhor' }, app.db);
    const nota = `Contém respostas do questionário respondido pelo paciente em ${hojeEmSP()} (SIC — segundo informações coletadas).`;
    expect(await lida(p.id, anamneseId)).toContain(nota);
    const anamneses = renderToStaticMarkup(await Anamneses({ params: Promise.resolve({ id: p.id }) } as never));
    expect(anamneses).toContain('(questionário)');
  });
});

describe('plano do consultório (Planos e Cobrança, E1-03/E1-05)', () => {
  it('ativa/essencial: o convite no lugar do cartão e da lista; a navegação da anamnese continua', async () => {
    const { T, p, modeloId } = await cenario();
    await enviarQuestionario(T.ctx, p.id, { modeloId }, deps);
    const [atual] = await owner.db.select().from(patients).where(eq(patients.id, p.id));
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, fuso: FUSO, plano: 'essencial', assinaturaEstado: 'ativa' }, paciente: { ...atual, nomeSocial: null } };
    const h = await lista(p.id);
    expect(h).toContain('Este recurso faz parte do plano Consultório');
    expect(h).not.toContain(M.enviarTitulo);
    expect(h).not.toContain(M.caption);
    expect(navDe(h)).toContain('Questionários');
  });

  it('isenta: a página de sempre, com o cartão de envio', async () => {
    const { p } = await cenario();
    await definirAssinaturaDeTeste(owner.db, (await owner.db.select().from(patients).where(eq(patients.id, p.id)))[0].tenantId, 'isenta', null);
    const h = await lista(p.id);
    expect(h).not.toContain('Este recurso faz parte do plano');
    expect(h).toContain(M.enviarTitulo);
  });
});
