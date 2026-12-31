/**
 * Biblioteca NutriDeby: usar no paciente, copiar para os modelos do consultório e contar o uso. A cópia é independente
 * (mudar ou retirar o plano da biblioteca não a altera) e guarda de qual plano e versão veio. Só a nutricionista. Sem IA.
 */
import { and, eq, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { bibliotecaUsos, mealItems, mealPlans, meals } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { textoMedida } from '@/modules/alimentos/medidas-constantes';
import { carregarPacienteParaEscrita } from '@/modules/pacientes/base';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { META_MAX, META_MIN, MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { PlanoError } from '@/modules/plano-alimentar/erros';
import { contextoDoPaciente } from '@/modules/plano-alimentar/meta';
import { criarRascunhoTx } from '@/modules/plano-alimentar/rascunho';
import { lerDaBiblioteca, type ChaveDoPlano } from './consulta';
import { MSG_BIBLIOTECA } from './ficha';

type Deps = { db?: Db; now?: Date };
type DaBiblioteca = NonNullable<Awaited<ReturnType<typeof lerDaBiblioteca>>>;

/** O "dia" do contador é o de Brasília, qualquer que seja o fuso do consultório. */
const FUSO_DO_CONTADOR = 'America/Sao_Paulo';

function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('biblioteca: só a sessão nutri');
}

async function planoNoAr(tx: Tx, chave: ChaveDoPlano): Promise<DaBiblioteca> {
  const lido = await lerDaBiblioteca(tx, chave);
  if (!lido) throw new PlanoError({ geral: MSG_BIBLIOTECA.saiu });
  return lido;
}

/** Refeições e itens (ids novos, substituições religadas) num plano que acabou de nascer. */
async function copiarRefeicoes(tx: Tx, dono: { tenantId: string; patientId: string | null; planId: string }, lido: DaBiblioteca): Promise<void> {
  const refeicaoIds = new Map(lido.refeicoes.map((r) => [r.id, crypto.randomUUID()]));
  await tx.insert(meals).values(lido.refeicoes.map((r) => ({ ...dono, id: refeicaoIds.get(r.id)!, nome: r.nome, horario: r.horario, ordem: r.ordem, observacao: r.observacao })));
  const itens = lido.refeicoes.flatMap((r) => r.itens);
  const itemIds = new Map(itens.map((i) => [i.id, crypto.randomUUID()]));
  const linha = (i: (typeof itens)[number]) => ({
    ...dono,
    id: itemIds.get(i.id)!,
    mealId: refeicaoIds.get(i.refeicaoId)!,
    foodId: i.foodId,
    quantidadeG: i.quantidadeG,
    medida: i.medida,
    medidaCaseiraTxt: i.medida ? textoMedida(i.medida.qtd, i.medida) : null,
    substituiItemId: i.substituiItemId ? itemIds.get(i.substituiItemId)! : null,
    ordem: i.ordem,
  });
  // principais antes das substituições (FK meal_items_principal_fk)
  await tx.insert(mealItems).values(itens.filter((i) => !i.substituiItemId).map(linha));
  const subs = itens.filter((i) => i.substituiItemId).map(linha);
  if (subs.length) await tx.insert(mealItems).values(subs);
}

/** Na mesma transação da cópia: se ela falha, não conta. Sem consultório, usuária ou paciente. */
async function contarUso(tx: Tx, planoId: string, acao: 'paciente' | 'modelo', agora: Date): Promise<void> {
  await tx
    .insert(bibliotecaUsos)
    .values({ planoId, acao, dia: hojeNoFuso(FUSO_DO_CONTADOR, agora), total: 1 })
    .onConflictDoUpdate({ target: [bibliotecaUsos.planoId, bibliotecaUsos.dia, bibliotecaUsos.acao], set: { total: sql`${bibliotecaUsos.total} + 1` } });
}

/** O cálculo cuja meta o rascunho recebe (o mais recente, se couber na meta do editor); a tela mostra este mesmo valor. */
export async function metaDoPaciente(ctx: TenantContext, patientId: string, fuso: string, db: Db = getDb()) {
  const [calculo] = (await contextoDoPaciente(ctx, patientId, fuso, db)).calculos;
  return calculo && calculo.kcal >= META_MIN && calculo.kcal <= META_MAX ? calculo : null;
}

/**
 * Rascunho novo do paciente a partir da biblioteca (D11: só se não houver rascunho). A meta é a do cálculo mais recente do
 * paciente (ou nenhuma), nunca a energia de referência do plano. Travas: paciente → plano.
 */
export async function usarNoPaciente(ctx: TenantContext, chave: ChaveDoPlano, patientId: string, fuso: string, deps: Deps = {}): Promise<{ id: string }> {
  soNutri(ctx);
  const db = deps.db ?? getDb();
  const agora = deps.now ?? new Date();
  // antes da transação: as duas leituras têm a própria e não podem esperar outra conexão com o paciente travado
  const meta = await metaDoPaciente(ctx, patientId, fuso, db);
  return withTenant(
    ctx,
    async (tx) => {
      await carregarPacienteParaEscrita(tx, patientId);
      const [existe] = await tx.select({ id: mealPlans.id }).from(mealPlans).where(and(eq(mealPlans.patientId, patientId), eq(mealPlans.status, 'rascunho')));
      if (existe) throw new PlanoError({ geral: MSG_PLANO.rascunhoExiste });
      const lido = await planoNoAr(tx, chave);
      const id = await criarRascunhoTx(tx, ctx.tenantId, patientId, {
        titulo: lido.plano.titulo,
        orientacoes: lido.plano.orientacoes,
        metaKcal: meta?.kcal ?? null,
        energyCalcId: meta?.id ?? null,
        iaOrigemEm: agora, // RN-117: o conteúdo da biblioteca foi preparado com apoio de IA
        bibliotecaPlanoId: lido.plano.id,
        bibliotecaVersao: lido.plano.versao,
      });
      await copiarRefeicoes(tx, { tenantId: ctx.tenantId, patientId, planId: id }, lido);
      await contarUso(tx, lido.plano.id, 'paciente', agora);
      return { id };
    },
    db,
  );
}

/** Modelo do consultório, editável. Sem meta de kcal: a energia de referência passaria ao paciente. */
export async function copiarParaModelos(ctx: TenantContext, codigo: string, deps: Deps = {}): Promise<{ id: string }> {
  soNutri(ctx);
  const agora = deps.now ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const lido = await planoNoAr(tx, codigo);
      const [m] = await tx
        .insert(mealPlans)
        .values({ tenantId: ctx.tenantId, isTemplate: true, titulo: lido.plano.titulo, orientacoes: lido.plano.orientacoes, bibliotecaPlanoId: lido.plano.id, bibliotecaVersao: lido.plano.versao })
        .returning({ id: mealPlans.id });
      await copiarRefeicoes(tx, { tenantId: ctx.tenantId, patientId: null, planId: m.id }, lido);
      await contarUso(tx, lido.plano.id, 'modelo', agora);
      return m;
    },
    deps.db ?? getDb(),
  );
}
