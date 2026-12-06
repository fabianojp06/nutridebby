import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { geracaoNoBanco } from '../../../../../test/ia';
import { novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';

/**
 * Plano 29, T7 (US-603, US-604, US-605, RN-622 a RN-627, spec §4.1 e §7): a tela "Formulários para imprimir" com o banco de
 * verdade — h1, a introdução, as seções (h2; o questionário só com o Plano 27), uma linha por formulário com `id` e
 * `tabIndex={-1}` (a âncora leva o foco), a situação e a ação de cada estado, o nome acessível "{ação}: {linha}", o
 * `?modelo=` que não está na lista ("indisponível") e o texto sem JavaScript do "Gerando o PDF…".
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
// o HTML do servidor fora do App Router (o `AtualizarFormulario` só usa o router depois de montar)
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ refresh: () => {} }) }));

const { default: Formularios } = await import('./page');
const { closeDb } = await import('@/db/client');
const { anamnesisTemplates, formulariosImpressao } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { stopBoss, getBoss } = await import('@/jobs/boss');
const { MSG_FORMULARIOS: M } = await import('@/modules/formularios/constantes');
const { pedirFormulario } = await import('@/modules/formularios/formularios');
const { gerarFormularioPdf } = await import('@/modules/formularios/formulario-pdf-job');
const { arquivarModelo, salvarModelo } = await import('@/modules/pacientes/anamnese');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

async function tenant(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
  return T;
}
const html = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await Formularios({ searchParams: Promise.resolve(sp) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ');
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const h2s = (h: string) => [...h.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
/** A linha (`<li id=…>`) da âncora. */
const linha = (h: string, id: string) => new RegExp(`<li id="${escapar(id)}"[^>]*>([\\s\\S]*?)</li>`).exec(h)?.[0] ?? '';
const botao = (h: string, rotulo: string) => new RegExp(`<button ([^>]*)>${escapar(rotulo)}</button>`).exec(h)?.[1] ?? '';
const link = (h: string, rotulo: string) => new RegExp(`<a ([^>]*)>${escapar(rotulo)}</a>`).exec(h)?.[1] ?? '';
const dataDir = process.env.DATA_DIR!;
const PDF_FALSO = async () => Buffer.from('%PDF-1.4 formulario de teste');
const novoModelo = (T: TenantDeTeste, nome: string) => salvarModelo(T.ctx, null, { nome, perguntas: [{ tipo: 'texto_curto', rotulo: 'Queixa principal', obrigatoria: false }] }, app.db);
const pedir = async (T: TenantDeTeste, tipo: 'anamnese' | 'avaliacao_fisica', modeloId: string | null) =>
  (await pedirFormulario(T.ctx, { tipo, modeloId }, { db: app.db, boss: await getBoss() })).formularioId;
const gerar = (T: TenantDeTeste, formularioId: string) =>
  gerarFormularioPdf({ tenantId: T.tenantId, formularioId }, { db: app.db, dataDir, ultimaTentativa: false, renderizar: PDF_FALSO });
const situacao = (id: string, status: 'falhou' | 'sem_cota') => owner.db.update(formulariosImpressao).set({ status }).where(eq(formulariosImpressao.id, id));
const padraoDe = async (T: TenantDeTeste) =>
  (await withTenant(T.ctx, (tx) => tx.select({ id: anamnesisTemplates.id, nome: anamnesisTemplates.nome }).from(anamnesisTemplates).where(eq(anamnesisTemplates.padrao, true)), app.db))[0];

describe('/painel/configuracoes/formularios (US-603, US-604, US-605)', () => {
  it('h1, a introdução e as duas seções (h2), sem a do questionário sem o Plano 27; a folha de avaliação física sempre', async () => {
    await tenant();
    const h = await html();
    expect(h).toMatch(new RegExp(`<h1[^>]*>${escapar(M.titulo)}</h1>`));
    expect(texto(h)).toContain(M.intro);
    expect(h2s(h)).toEqual([M.secoes.anamnese, M.secoes.avaliacaoFisica]);
    expect(texto(h)).not.toContain(M.secoes.questionario);
    expect(texto(linha(h, 'avaliacao-fisica'))).toContain(M.linha.avaliacaoFisica);
  });

  it('linhas com id="modelo-{id}"/"avaliacao-fisica" e tabIndex=-1; "nunca": "Gerar PDF" num formulário POST com o nome acessível', async () => {
    const T = await tenant();
    const m = await novoModelo(T, 'Primeira consulta');
    const h = await html();
    const l = linha(h, `modelo-${m}`);
    expect(l).toMatch(new RegExp(`^<li id="modelo-${m}" tabindex="-1"`));
    expect(linha(h, 'avaliacao-fisica')).toMatch(/^<li id="avaliacao-fisica" tabindex="-1"/);
    expect(texto(l)).toContain(M.linha.anamnese('Primeira consulta'));
    expect(botao(l, M.acoes.gerar)).toContain(`aria-label="${M.nomeAcessivel(M.acoes.gerar, M.linha.anamnese('Primeira consulta'))}"`);
    expect(botao(l, M.acoes.gerar)).toContain('aria-label="Gerar PDF: Anamnese — Primeira consulta"');
    expect(botao(l, M.acoes.gerar)).toMatch(/class="[^"]*\bmin-h-11\b/);
    expect(l).toContain('<input type="hidden" name="tipo" value="anamnese"/>');
    expect(l).toContain(`<input type="hidden" name="modelo" value="${m}"/>`);
    const f = linha(h, 'avaliacao-fisica');
    expect(botao(f, M.acoes.gerar)).toContain(`aria-label="Gerar PDF: ${M.linha.avaliacaoFisica}"`);
    expect(f).toContain('<input type="hidden" name="tipo" value="avaliacao_fisica"/>');
    expect(f).not.toContain('name="modelo"');
    // o nome do modelo (texto livre) quebra a linha no celular
    expect(l).toMatch(/class="[^"]*\bbreak-words\b[^"]*">Anamnese — Primeira consulta</);
  });

  it('pendente: "Gerando o PDF…" com o componente que consulta; sem JS, o texto de "atualize"; nada de botão', async () => {
    const T = await tenant();
    await pedir(T, 'avaliacao_fisica', null);
    const l = linha(await html(), 'avaliacao-fisica');
    // o HTML do servidor é o de quem está sem JavaScript; o componente troca pelo "Gerando o PDF…" ao montar
    expect(texto(l)).toContain(M.estados.semJs);
    expect(l).toMatch(/role="status"/);
    expect(l).not.toContain('<button');
    expect(l).not.toContain(M.acoes.baixar);
  });

  it('pronto: "PDF pronto." e "Baixar PDF" (link para a rota do PDF, com o nome acessível)', async () => {
    const T = await tenant();
    const id = await pedir(T, 'avaliacao_fisica', null);
    await gerar(T, id);
    const l = linha(await html(), 'avaliacao-fisica');
    expect(texto(l)).toContain(M.estados.pronto);
    const a = link(l, M.acoes.baixar);
    expect(a).toContain(`href="/api/painel/formularios/${id}/pdf"`);
    expect(a).toContain(`aria-label="Baixar PDF: ${M.linha.avaliacaoFisica}"`);
    expect(a).toMatch(/class="[^"]*\bmin-h-11\b/);
    expect(l).not.toContain(M.acoes.gerar);
  });

  it('falhou e sem_cota: o texto certo e "Tentar de novo" (formulário POST, com o nome acessível)', async () => {
    const T = await tenant();
    const m = await novoModelo(T, 'Retorno');
    const a = await pedir(T, 'anamnese', m);
    const f = await pedir(T, 'avaliacao_fisica', null);
    await situacao(a, 'falhou');
    await situacao(f, 'sem_cota');
    const h = await html();
    const falhou = linha(h, `modelo-${m}`);
    expect(texto(falhou)).toContain(M.estados.falhou);
    expect(botao(falhou, M.acoes.tentar)).toContain(`aria-label="Tentar de novo: ${M.linha.anamnese('Retorno')}"`);
    expect(falhou).toContain(`<input type="hidden" name="modelo" value="${m}"/>`);
    const cota = linha(h, 'avaliacao-fisica');
    expect(texto(cota)).toContain(M.cota);
    expect(texto(cota)).not.toContain(M.estados.falhou);
    expect(botao(cota, M.acoes.tentar)).toContain(`aria-label="Tentar de novo: ${M.linha.avaliacaoFisica}"`);
  });

  it('modelo editado depois do PDF: a linha volta a "Gerar PDF"', async () => {
    const T = await tenant();
    const m = await novoModelo(T, 'Primeira consulta');
    await gerar(T, await pedir(T, 'anamnese', m));
    expect(link(linha(await html(), `modelo-${m}`), M.acoes.baixar)).not.toBe('');
    await salvarModelo(T.ctx, m, { nome: 'Primeira consulta', perguntas: [{ tipo: 'texto_curto', rotulo: 'Outra', obrigatoria: false }] }, app.db);
    const l = linha(await html(), `modelo-${m}`);
    expect(botao(l, M.acoes.gerar)).not.toBe('');
    expect(l).not.toContain(M.acoes.baixar);
  });

  it('sem modelo ativo: "Nenhum modelo de anamnese ativo." com o link "Criar modelo"', async () => {
    const T = await tenant();
    await html(); // a lista cria o "Anamnese geral" na primeira vez
    const padrao = await padraoDe(T);
    expect(padrao).toBeTruthy();
    await arquivarModelo(T.ctx, padrao.id, app.db);
    const h = await html();
    expect(texto(h)).toContain(M.semModelo.texto);
    expect(link(h, M.semModelo.link)).toContain('href="/painel/anamnese/modelos/novo"');
    expect(h).not.toContain(`id="modelo-${padrao.id}"`);
  });

  it('?modelo= de sugestão da IA não aprovada, de modelo arquivado ou fora da lista → "indisponível" na região com foco; do modelo listado, nada', async () => {
    const T = await tenant();
    const m = await novoModelo(T, 'Primeira consulta');
    const arquivado = await novoModelo(T, 'Antigo');
    await arquivarModelo(T.ctx, arquivado, app.db);
    const g = await geracaoNoBanco(app.db, T.ctx, { status: 'pronta' });
    const [sugerido] = await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx
          .insert(anamnesisTemplates)
          .values({ tenantId: T.tenantId, nome: 'Sugestão da IA', schema: { perguntas: [{ id: randomUUID(), tipo: 'texto_curto', rotulo: 'Glicemia', obrigatoria: false }] }, iaGeracaoId: g })
          .returning({ id: anamnesisTemplates.id }),
      app.db,
    );
    const regiao = (h: string) => /<p role="status" tabindex="-1"[^>]*>([^<]*)<\/p>/.exec(h)?.[1] ?? null;
    for (const modelo of [sugerido.id, arquivado, randomUUID(), 'abc']) {
      const h = await html({ modelo });
      expect(regiao(h), modelo).toBe(M.indisponivel);
      expect(h).not.toContain(`id="modelo-${sugerido.id}"`);
    }
    const ok = await html({ modelo: m });
    expect(regiao(ok)).toBe('');
    expect(ok).toContain(`id="modelo-${m}"`);
    expect(regiao(await html())).toBe('');
  });

  it('dados de outro consultório não aparecem', async () => {
    const B = await tenant();
    const deB = await novoModelo(B, 'Modelo do outro consultório');
    await tenant();
    const h = await html();
    expect(h).not.toContain(deB);
    expect(texto(h)).not.toContain('Modelo do outro consultório');
  });
});
