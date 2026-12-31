import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { bibliotecaPlanos, contents, foods, iaGeracoesModelos, mealItems, mealPlans, meals } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { seloDaFonte, type Fonte } from '@/modules/alimentos/fontes';
import { medidasDeVarios } from '@/modules/alimentos/medidas';
import { ehChaveNutriente, microsDoCatalogo } from '@/modules/alimentos/nutrientes';
import { idValido } from '@/modules/pacientes/base';
import { auditRead } from '@/modules/plataforma/audit';
import { lerCongelados, type Congelado } from './congelados';
import type { DiaDaSemana } from './dias';
import { ligadosNaTransacao } from './ligados';
import type { ModoPlano, OrigemIaDoModelo, PlanoCompleto, PlanoDoCliente, ReceitaDaRefeicao, StatusPlano } from './tipos';

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '');

/**
 * RN-237: o item publicado só pela cópia congelada, lida por `lerCongelados` (formato antigo e novo). Um congelado sem
 * fonte nem `origem` conhecida (nunca gravado assim pela publicação) não derruba a página: a fonte sai do alimento,
 * que não muda de fonte (`foods.fonte` acompanha `tenant_id`, CHECK `foods_origem_valida`); o resto continua da cópia.
 */
function congeladoDoItem(n: unknown, fonteDoAlimento: Fonte): Congelado {
  try {
    return lerCongelados(n);
  } catch {
    const copia = typeof n === 'object' && n !== null && !Array.isArray(n) ? n : {};
    return lerCongelados({ ...copia, fonte: fonteDoAlimento });
  }
}

/**
 * Plano inteiro na transação. Rascunho/modelo: valores atuais dos alimentos + medidas para trocar (só se o chamador
 * for mostrar o editor: `comMedidas: false` na publicação e na exportação, que não as usam).
 * Publicado/arquivado: a cópia congelada na publicação (D10), sem medidas para trocar.
 * `comLigados: false` (o mural, que só mostra as refeições do dia) não lê as listas e os conteúdos ligados: `listas` e
 * `conteudos` saem vazios.
 */
export async function lerPlanoNaTransacao(tx: Tx, planId: string, opts: { auditar?: boolean; comMedidas?: boolean; comLigados?: boolean } = {}): Promise<PlanoCompleto | null> {
  if (!idValido(planId)) return null;
  const [p] = await tx.select().from(mealPlans).where(eq(mealPlans.id, planId));
  if (!p) return null;
  const rs = await tx.select().from(meals).where(eq(meals.planId, p.id)).orderBy(asc(meals.ordem));
  const its = await tx
    .select({ i: mealItems, f: { nome: foods.nome, fonte: foods.fonte, kcal: foods.kcal, proteinaG: foods.proteinaG, carboidratoG: foods.carboidratoG, lipidioG: foods.lipidioG, fibraG: foods.fibraG, micros: foods.micros } })
    .from(mealItems)
    .innerJoin(foods, eq(foods.id, mealItems.foodId))
    .where(and(eq(mealItems.planId, p.id)))
    .orderBy(asc(mealItems.ordem));
  // US-054: título e situação da receita sugerida. Na sessão de paciente a RLS só devolve a publicada (e, fora da
  // audiência, só porque planoDoPaciente ligou a liberação das receitas do plano nesta transação) — a despublicada fica fora do
  // mapa e a refeição sai sem `disponivel` (o portal esconde o cartão)
  const idsReceita = [...new Set(rs.flatMap((r) => (r.recipeContentId ? [r.recipeContentId] : [])))];
  const receitas = new Map(
    idsReceita.length
      ? (await tx.select({ id: contents.id, titulo: contents.titulo, status: contents.status }).from(contents).where(inArray(contents.id, idsReceita))).map((c) => [c.id, c])
      : [],
  );
  const receitaDa = (id: string | null): { receita?: ReceitaDaRefeicao } => {
    if (!id) return {};
    const c = receitas.get(id);
    return { receita: c ? { id, titulo: c.titulo, disponivel: c.status === 'publicado' } : { id, titulo: '', disponivel: false } };
  };
  const editavel = p.status === 'rascunho';
  const medidas = editavel && opts.comMedidas !== false ? await medidasDeVarios(tx, its.map((x) => x.i.foodId)) : new Map();
  // US-123: só modelo tem origem IA (CHECK meal_plans_ia_geracao_so_modelo); a equipe lê a geração (staff_only), o
  // paciente nunca chega a um modelo
  let origemIa: OrigemIaDoModelo | null = null;
  if (p.iaGeracaoId) {
    const [g] = await tx.select({ descartados: iaGeracoesModelos.itensDescartados }).from(iaGeracoesModelos).where(eq(iaGeracoesModelos.id, p.iaGeracaoId));
    origemIa = { sugestao: p.aprovadoEm === null, aprovadoEm: p.aprovadoEm?.toISOString() ?? null, descartados: g?.descartados ?? 0 };
  }
  // Biblioteca NutriDeby: de qual plano e versão a cópia veio (só o editor mostra; o portal monta a própria projeção)
  const [daBiblioteca] = p.bibliotecaPlanoId
    ? await tx.select({ codigo: bibliotecaPlanos.codigo, titulo: bibliotecaPlanos.titulo }).from(bibliotecaPlanos).where(eq(bibliotecaPlanos.id, p.bibliotecaPlanoId))
    : [];
  // RN-252/RN-253: a lista ligada é a cópia; o conteúdo ligado, com o título e a situação que esta sessão enxerga
  const ligados = opts.comLigados === false ? { listas: [], conteudos: [] } : await ligadosNaTransacao(tx, p.id);
  if (opts.auditar !== false && p.patientId) await auditRead(tx, { entidade: 'plano_alimentar', entidadeId: p.id, patientId: p.patientId });
  return {
    id: p.id,
    patientId: p.patientId,
    isTemplate: p.isTemplate,
    titulo: p.titulo,
    metaKcal: p.metaKcal,
    energyCalcId: p.energyCalcId,
    status: p.status as StatusPlano,
    versao: p.versao,
    revisao: p.revisao,
    publicadoEm: p.publicadoEm?.toISOString() ?? null,
    mostrarCalorias: p.mostrarCalorias,
    orientacoes: p.orientacoes,
    modo: p.modo as ModoPlano,
    macrosPrescritos: p.macrosPrescritos ?? null,
    // RN-238/RN-239: o perfil do rascunho ou modelo, ou a cópia do publicado; chave fora do catálogo não sai
    referenciaId: p.referenciaId,
    referenciaCongelada: p.referenciaCongelada ?? null,
    nutrientesExibidos: p.nutrientesExibidos.filter(ehChaveNutriente),
    mostrarMicrosPdf: p.mostrarMicrosPdf,
    pdfStatus: p.pdfStatus as PlanoCompleto['pdfStatus'],
    pdfPath: p.pdfPath,
    refeicoes: rs.map((r) => ({
      id: r.id,
      nome: r.nome,
      horario: hhmm(r.horario),
      observacao: r.observacao,
      diasSemana: r.diasSemana as DiaDaSemana[],
      descricaoLivre: r.descricaoLivre,
      ...receitaDa(r.recipeContentId),
      itens: its
        .filter((x) => x.i.mealId === r.id)
        .map(({ i, f }) => {
          // RN-230: no rascunho, valores e fonte do alimento (foods.fonte, nunca tenant_id); no publicado, a cópia
          // congelada, só por lerCongelados (RN-237). Publicado sem cópia não existe (a publicação confere as linhas).
          const congelado = !editavel && i.nutrientes ? congeladoDoItem(i.nutrientes, f.fonte) : null;
          const v = congelado ?? { ...f, micros: microsDoCatalogo(f.micros) };
          return {
            id: i.id,
            foodId: i.foodId,
            nome: v.nome,
            fonte: v.fonte,
            origem: seloDaFonte(v.fonte),
            // RN-233: a fonte de origem do "Meu alimento" duplicado, para o rodapé do PDF (só a cópia congelada a tem)
            ...(congelado ? { fonteOrigem: congelado.fonteOrigem } : {}),
            porCem: { kcal: v.kcal, proteinaG: v.proteinaG, carboidratoG: v.carboidratoG, lipidioG: v.lipidioG, fibraG: v.fibraG },
            // RN-237: nulo no congelado de antes do Plano 19 ("Micronutrientes não registrados nesta versão do plano.")
            micros: v.micros,
            medidas: medidas.get(i.foodId) ?? [],
            quantidadeG: i.quantidadeG,
            medida: i.medida ?? null,
            medidaCaseiraTxt: i.medidaCaseiraTxt,
            substituiItemId: i.substituiItemId,
          };
        }),
    })),
    listas: ligados.listas,
    conteudos: ligados.conteudos,
    origemIa,
    iaOrigemEm: p.iaOrigemEm?.toISOString() ?? null,
    ...(daBiblioteca ? { biblioteca: { ...daBiblioteca, versao: p.bibliotecaVersao! } } : {}),
  };
}

/** Plano para o cliente (props do editor, JSON da API): sem o caminho interno do arquivo do PDF. */
export function paraCliente(p: PlanoCompleto): PlanoDoCliente {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { pdfPath, ...resto } = p;
  return resto;
}

/** Leitura auditada (RNF-08) de um plano do tenant; modelo não tem paciente e não gera leitura auditada. */
export async function carregarPlano(ctx: TenantContext, planId: string, db: Db = getDb()): Promise<PlanoCompleto | null> {
  if (!idValido(planId)) return null;
  return withTenant(ctx, (tx) => lerPlanoNaTransacao(tx, planId), db);
}

/**
 * Só o estado da geração do PDF de um plano do paciente (polling do "Seu PDF está sendo preparado", US-026).
 * Sem auditoria: não devolve dado de saúde (nem o caminho do arquivo). Plano de outro paciente ou de outro tenant
 * (RLS) → undefined.
 */
export async function statusDoPdf(ctx: TenantContext, planId: string, patientId: string, db: Db = getDb()): Promise<PlanoCompleto['pdfStatus'] | undefined> {
  if (!idValido(planId) || !idValido(patientId)) return undefined;
  const [p] = await withTenant(ctx, (tx) => tx.select({ pdfStatus: mealPlans.pdfStatus }).from(mealPlans).where(and(eq(mealPlans.id, planId), eq(mealPlans.patientId, patientId))), db);
  return p ? (p.pdfStatus as PlanoCompleto['pdfStatus']) : undefined;
}

/**
 * Só a revisão do plano (D7): o editor confere ao abrir se a página não veio do cache do "Voltar" do navegador (ou
 * se outra aba gravou depois). Sem auditoria: não devolve dado de saúde. `patientId` nulo = modelo. Plano de outro
 * paciente, de outro tenant (RLS), modelo pedido como plano de paciente ou o contrário → undefined.
 */
export async function revisaoDoPlano(ctx: TenantContext, planId: string, patientId: string | null, db: Db = getDb()): Promise<number | undefined> {
  if (!idValido(planId) || (patientId !== null && !idValido(patientId))) return undefined;
  const doDono = patientId === null ? isNull(mealPlans.patientId) : eq(mealPlans.patientId, patientId);
  const [p] = await withTenant(ctx, (tx) => tx.select({ revisao: mealPlans.revisao }).from(mealPlans).where(and(eq(mealPlans.id, planId), doDono)), db);
  return p?.revisao;
}

/** Versões do plano do paciente (mais nova primeiro) — tela "Plano alimentar" do prontuário. */
export async function listarPlanosDoPaciente(ctx: TenantContext, patientId: string, db: Db = getDb()) {
  if (!idValido(patientId)) return [];
  return withTenant(
    ctx,
    async (tx) => {
      const r = await tx
        .select({ id: mealPlans.id, versao: mealPlans.versao, status: mealPlans.status, titulo: mealPlans.titulo, publicadoEm: mealPlans.publicadoEm, pdfStatus: mealPlans.pdfStatus })
        .from(mealPlans)
        .where(eq(mealPlans.patientId, patientId))
        .orderBy(desc(mealPlans.versao));
      if (r.length) await auditRead(tx, { entidade: 'plano_alimentar', entidadeId: null, patientId });
      return r.map((x) => ({ ...x, status: x.status as StatusPlano, pdfStatus: x.pdfStatus as PlanoCompleto['pdfStatus'], publicadoEm: x.publicadoEm?.toISOString() ?? null }));
    },
    db,
  );
}
