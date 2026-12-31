import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import { anamnesisTemplates, contents, examesModelosSolicitacao, mealPlans, metasModelos, patientCadastro, patients, prescricaoItensSalvos, prescricaoModelos, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { normalizarTexto } from '@/lib/text';
import { bibliotecaAberta } from '@/modules/biblioteca/consulta';
import { semAcento, telasDaBusca, type PapelDaBusca } from './telas';
import { MSG_BUSCA } from './textos';

/**
 * Plano 28 (US-571, US-572, RN-588 a RN-597): a busca do cabeçalho e de `/painel/busca`. Pacientes, telas, conteúdos e
 * modelos — nada do prontuário (SP-D31). **Sem rastro:** nenhuma fonte chama `auditRead` (C-569, RN-592; a lista de
 * pacientes também não chama, regra 8), e o termo nunca vai a log nem a mensagem de erro (regra 3: pode ser nome de
 * paciente; o `withTenant` já troca o erro do Drizzle, que traz os parâmetros, por um `DbError` só com o SQLSTATE).
 * **Fora da IA** (RN-597): este módulo não importa `src/modules/ia` e a IA não importa este (guarda em
 * `src/modules/ia/guardas.test.ts`).
 */

/** Item de qualquer grupo: chaves fechadas (RN-592). `id` só nas linhas do banco (as telas não têm). */
export type ItemDaBusca = { id?: string; rotulo: string; detalhe: string; href: string };
export type ResultadoDaBusca = { pacientes: ItemDaBusca[]; telas: ItemDaBusca[]; conteudos: ItemDaBusca[]; modelos: ItemDaBusca[] };
/** Sugestões do combobox (5) e a página `/painel/busca` (20), por grupo. */
export type LimiteDaBusca = 5 | 20;

const TERMO_MIN = 2;
const TERMO_MAX = 60;

/**
 * NUL (o Postgres recusa em `text`, SQLSTATE 22021: um `?q=%00` derrubaria a busca com 500) e surrogates sem par (o
 * driver os trocaria por U+FFFD). Função local: no rebase sobre o #74, vira o `semInvalidosNoBanco` de
 * `src/lib/texto-seguro.ts`.
 */
const INVALIDOS_NO_BANCO = /\0|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const semInvalidosNoBanco = (s: string): string => s.replace(INVALIDOS_NO_BANCO, '');

/**
 * RN-588: sem NUL e surrogates sem par, `trim`, um espaço só entre palavras, de 2 a 60 caracteres (menos = `null`, nada
 * pesquisado; mais = cortado em 60, contando caracteres e não metades de um emoji). `%`, `_` e `\` ficam como digitados:
 * o escape é da consulta (`padrao`).
 */
export function normalizarTermo(q: string | null | undefined): string | null {
  if (typeof q !== 'string') return null;
  const termo = Array.from(normalizarTexto(semInvalidosNoBanco(q)))
    .slice(0, TERMO_MAX)
    .join('')
    .trimEnd();
  return Array.from(termo).length >= TERMO_MIN ? termo : null;
}

/** O escape de `listarPacientes` (`src/modules/pacientes/pacientes.ts`): `%`, `_` e `\` digitados são literais. */
const escapar = (termo: string) => termo.replace(/[\\%_]/g, (c) => `\\${c}`);
const padrao = (termo: string) => ({ contem: `%${escapar(termo)}%`, comeca: `${escapar(termo)}%` });

/** "Começa com" antes de "contém" (RN-589), pela mesma expressão sem acento. */
const comecaPrimeiro = (coluna: SQL, comeca: string) => asc(sql`case when unaccent(${coluna}) ilike unaccent(${comeca}) then 0 else 1 end`);

/**
 * RN-589: a regra de `listarPacientes` na aba "todos" (`ativo` e `arquivado`), sem bloqueado (ele fica em "Ver
 * bloqueados") e sem anonimizado; nome, nome social e e-mail pela mesma expressão (`unaccent(col) ilike unaccent(termo)`,
 * e o e-mail sem `unaccent`). Projeção sem e-mail, telefone ou idade (a sugestão aparece por cima da tela, SP-D34). Ordem:
 * começa com → contém → nome exibido → id. Exportada para o teste do 22021.
 */
export async function pacientesDaBusca(tx: Tx, termo: string, limite: number, papel: PapelDaBusca = 'nutri'): Promise<ItemDaBusca[]> {
  const { contem, comeca } = padrao(termo);
  const exibido = sql`coalesce(${patientCadastro.nomeSocial}, ${patients.nome})`;
  const r = await tx
    .select({ id: patients.id, nome: patients.nome, nomeSocial: patientCadastro.nomeSocial, status: patients.status })
    .from(patients)
    .leftJoin(patientCadastro, and(eq(patientCadastro.tenantId, patients.tenantId), eq(patientCadastro.patientId, patients.id)))
    .where(
      and(
        inArray(patients.status, ['ativo', 'arquivado']),
        isNull(patients.anonimizadoEm),
        sql`(unaccent(${patients.nome}) ilike unaccent(${contem}) or unaccent(${patientCadastro.nomeSocial}) ilike unaccent(${contem}) or ${patients.email}::text ilike ${contem})`,
      ),
    )
    .orderBy(comecaPrimeiro(exibido, comeca), asc(sql`unaccent(lower(${exibido}))`), asc(patients.id))
    .limit(limite);
  return r.map((p) => ({
    id: p.id,
    rotulo: p.nomeSocial ?? p.nome,
    detalhe: p.status === 'arquivado' ? MSG_BUSCA.inativo : '',
    // a recepção abre o cadastro (RN-515); o prontuário é só da nutricionista
    href: papel === 'recepcao' ? `/painel/cadastro/${p.id}` : `/painel/pacientes/${p.id}`,
  }));
}

/** RN-591: `contents.titulo`, todos os tipos e situações; o tipo e "Rascunho" no detalhe. */
async function conteudosDaBusca(tx: Tx, termo: string, limite: number): Promise<ItemDaBusca[]> {
  const { contem, comeca } = padrao(termo);
  const titulo = sql`${contents.titulo}`;
  const r = await tx
    .select({ id: contents.id, titulo: contents.titulo, tipo: contents.tipo, status: contents.status })
    .from(contents)
    .where(sql`unaccent(${contents.titulo}) ilike unaccent(${contem})`)
    .orderBy(comecaPrimeiro(titulo, comeca), asc(sql`unaccent(lower(${contents.titulo}))`), asc(contents.id))
    .limit(limite);
  return r.map((c) => {
    const tipo = MSG_BUSCA.tipos[c.tipo as keyof typeof MSG_BUSCA.tipos] ?? '';
    return {
      id: c.id,
      rotulo: c.titulo,
      detalhe: c.status === 'rascunho' ? `${tipo} · ${MSG_BUSCA.rascunho}` : tipo,
      href: `/painel/conteudos/${c.id}`,
    };
  });
}

/** SP-D69: o modelo sugerido pela IA ainda não aprovado aparece, com a marca, como na lista de modelos (US-123). */
const comMarca = (rotulo: string, sugestao: boolean) => (sugestao ? `${rotulo}${MSG_BUSCA.sugestaoIa}` : rotulo);

export type FonteDeModelos = { tipo: string; rotulo: string; ler: (tx: Tx, termo: string, limite: number) => Promise<ItemDaBusca[]> };

/**
 * T10d: a fonte de modelo mais simples — uma tabela de modelo do consultório (sem linha de paciente, `staff_only`), o nome
 * e o `id`, com um filtro opcional (arquivado, finalidade). Sem `auditRead`: só nome e link, como as outras fontes.
 */
function fonteDeNome(o: { tipo: string; rotulo: string; de: PgTable; id: AnyPgColumn; nome: AnyPgColumn; onde?: SQL; href: (id: string) => string }): FonteDeModelos {
  return {
    tipo: o.tipo,
    rotulo: o.rotulo,
    ler: async (tx, termo, limite) => {
      const { contem, comeca } = padrao(termo);
      const filtro = sql`unaccent(${o.nome}) ilike unaccent(${contem})`;
      const r = await tx
        .select({ id: o.id, nome: o.nome })
        .from(o.de)
        .where(o.onde ? and(o.onde, filtro) : filtro)
        .orderBy(comecaPrimeiro(sql`${o.nome}`, comeca), asc(sql`unaccent(lower(${o.nome}))`), asc(o.id))
        .limit(limite);
      return r.map((m) => ({ id: String(m.id), rotulo: String(m.nome), detalhe: o.rotulo, href: o.href(String(m.id)) }));
    },
  };
}

/**
 * RN-591: o ponto de extensão dos modelos. Cada fonte com `limit`; quem acrescentar (Planos 19, 22, 27, pela T10d ou no
 * rebase deles) põe a linha no fim. Anamnese: sem `arquivado_em`; o filtro `finalidade = 'anamnese'` (Plano 27, já na main)
 * do Plano 27 (pedido registrado nos desvios da T2), com o teste negativo do questionário de mesmo nome.
 */
export const FONTES_DE_MODELOS: readonly FonteDeModelos[] = [
  {
    tipo: 'plano',
    rotulo: MSG_BUSCA.modeloDePlano,
    ler: async (tx, termo, limite) => {
      const { contem, comeca } = padrao(termo);
      // só os de modelo: o filtro `patient_id is null` fica no SQL (o plano de um paciente nunca aparece, RN-591)
      const r = await tx
        .select({ id: mealPlans.id, titulo: mealPlans.titulo, iaGeracaoId: mealPlans.iaGeracaoId, aprovadoEm: mealPlans.aprovadoEm })
        .from(mealPlans)
        .where(and(isNull(mealPlans.patientId), sql`unaccent(${mealPlans.titulo}) ilike unaccent(${contem})`))
        .orderBy(comecaPrimeiro(sql`${mealPlans.titulo}`, comeca), asc(sql`unaccent(lower(${mealPlans.titulo}))`), asc(mealPlans.id))
        .limit(limite);
      return r.map((m) => ({
        id: m.id,
        rotulo: m.titulo,
        detalhe: comMarca(MSG_BUSCA.modeloDePlano, m.iaGeracaoId !== null && m.aprovadoEm === null),
        href: `/painel/planos/modelos/${m.id}`,
      }));
    },
  },
  {
    tipo: 'anamnese',
    rotulo: MSG_BUSCA.modeloDeAnamnese,
    ler: async (tx, termo, limite) => {
      const { contem, comeca } = padrao(termo);
      const r = await tx
        .select({ id: anamnesisTemplates.id, nome: anamnesisTemplates.nome, iaGeracaoId: anamnesisTemplates.iaGeracaoId, aprovadoEm: anamnesisTemplates.aprovadoEm })
        .from(anamnesisTemplates)
        .where(and(isNull(anamnesisTemplates.arquivadoEm), eq(anamnesisTemplates.finalidade, 'anamnese'), sql`unaccent(${anamnesisTemplates.nome}) ilike unaccent(${contem})`))
        .orderBy(comecaPrimeiro(sql`${anamnesisTemplates.nome}`, comeca), asc(sql`unaccent(lower(${anamnesisTemplates.nome}))`), asc(anamnesisTemplates.id))
        .limit(limite);
      return r.map((m) => ({
        id: m.id,
        rotulo: m.nome,
        detalhe: comMarca(MSG_BUSCA.modeloDeAnamnese, m.iaGeracaoId !== null && m.aprovadoEm === null),
        href: `/painel/anamnese/modelos/${m.id}`,
      }));
    },
  },
  // T10d (Planos 22 e 27, já na main): sempre sem linha de paciente; cada uma só com o próprio filtro
  fonteDeNome({ tipo: 'solicitacao-exames', rotulo: MSG_BUSCA.modeloDeSolicitacao, de: examesModelosSolicitacao, id: examesModelosSolicitacao.id, nome: examesModelosSolicitacao.nome, href: (id) => `/painel/exames/modelos/${id}` }),
  fonteDeNome({ tipo: 'prescricao', rotulo: MSG_BUSCA.modeloDePrescricao, de: prescricaoModelos, id: prescricaoModelos.id, nome: prescricaoModelos.nome, href: (id) => `/painel/prescricao/modelos/${id}` }),
  fonteDeNome({ tipo: 'item-prescricao', rotulo: MSG_BUSCA.itemDePrescricao, de: prescricaoItensSalvos, id: prescricaoItensSalvos.id, nome: prescricaoItensSalvos.nome, href: (id) => `/painel/prescricao/itens/${id}` }),
  {
    // o modelo de questionário vive em `anamnesis_templates` com `finalidade = 'questionario'` (RN-533): fonte e link próprios
    tipo: 'questionario',
    rotulo: MSG_BUSCA.questionario,
    ler: async (tx, termo, limite) => {
      const { contem, comeca } = padrao(termo);
      const r = await tx
        .select({ id: anamnesisTemplates.id, nome: anamnesisTemplates.nome, iaGeracaoId: anamnesisTemplates.iaGeracaoId, aprovadoEm: anamnesisTemplates.aprovadoEm })
        .from(anamnesisTemplates)
        .where(and(isNull(anamnesisTemplates.arquivadoEm), eq(anamnesisTemplates.finalidade, 'questionario'), sql`unaccent(${anamnesisTemplates.nome}) ilike unaccent(${contem})`))
        .orderBy(comecaPrimeiro(sql`${anamnesisTemplates.nome}`, comeca), asc(sql`unaccent(lower(${anamnesisTemplates.nome}))`), asc(anamnesisTemplates.id))
        .limit(limite);
      return r.map((m) => ({
        id: m.id,
        rotulo: m.nome,
        detalhe: comMarca(MSG_BUSCA.questionario, m.iaGeracaoId !== null && m.aprovadoEm === null),
        href: `/painel/questionarios/${m.id}`,
      }));
    },
  },
  fonteDeNome({ tipo: 'metas', rotulo: MSG_BUSCA.modeloDeMetas, de: metasModelos, id: metasModelos.id, nome: metasModelos.titulo, onde: isNull(metasModelos.arquivadoEm), href: (id) => `/painel/metas/${id}` }),
];

/** Os modelos de todas as fontes, juntos: começa com → contém → título sem acento → id; corta no limite do grupo. */
async function modelosDaBusca(tx: Tx, termo: string, limite: number): Promise<ItemDaBusca[]> {
  const todos: ItemDaBusca[] = [];
  for (const f of FONTES_DE_MODELOS) todos.push(...(await f.ler(tx, termo, limite))); // em sequência: o mesmo tx (RN-593)
  const t = semAcento(termo);
  const chave = (i: ItemDaBusca) => [semAcento(i.rotulo).startsWith(t) ? 0 : 1, semAcento(i.rotulo), i.id ?? ''] as const;
  return todos
    .map((i) => ({ i, k: chave(i) }))
    .sort((a, b) => a.k[0] - b.k[0] || (a.k[1] < b.k[1] ? -1 : a.k[1] > b.k[1] ? 1 : 0) || (a.k[2] < b.k[2] ? -1 : a.k[2] > b.k[2] ? 1 : 0))
    .slice(0, limite)
    .map(({ i }) => i);
}

/**
 * As condições do menu (`itensDoMenu`) lidas do consultório, no mesmo tx: as telas de exames e de dúvidas só ligadas. A
 * recepção não lê `tenants` (as duas telas são só da nutricionista): o catálogo dela é fixo (`TELAS_DA_RECEPCAO`) e o
 * Financeiro depende da permissão da sessão (`financeiro`).
 */
async function telasDoConsultorio(tx: Tx, c: ContextoDaFonte): Promise<ItemDaBusca[]> {
  if (c.ctx.role === 'recepcao') return telasDaBusca(c.termo, { papel: 'recepcao', ligadas: { exames: false, duvidas: false, biblioteca: false }, limite: c.limite, financeiro: c.financeiro });
  const [t] = await tx.select({ exames: tenants.examesPacienteAtivadoEm, duvidas: tenants.iaNutriAtivadaEm }).from(tenants).where(eq(tenants.id, c.ctx.tenantId));
  return telasDaBusca(c.termo, { papel: 'nutri', ligadas: { exames: !!t?.exames, duvidas: !!t?.duvidas, biblioteca: await bibliotecaAberta(tx) }, limite: c.limite });
}

type ContextoDaFonte = { ctx: TenantContext; termo: string; limite: number; financeiro: boolean };
type FonteDaBusca = { grupo: keyof ResultadoDaBusca; papeis: readonly PapelDaBusca[]; ler: (tx: Tx, c: ContextoDaFonte) => Promise<ItemDaBusca[]> };

/**
 * RN-593: as fontes, na ordem dos grupos, lidas em sequência no mesmo tx (nada de `Promise.all` num tx só). RN-596: a recepção
 * só tem `pacientes` e `telas`; as fontes de `conteudos` e `modelos` (tabelas negadas a ela) nem são consultadas — fonte nova
 * nasce só da nutricionista, e `papeis` com a recepção é decisão explícita.
 */
export const FONTES_DA_BUSCA: readonly FonteDaBusca[] = [
  { grupo: 'pacientes', papeis: ['nutri', 'recepcao'], ler: (tx, c) => pacientesDaBusca(tx, c.termo, c.limite, c.ctx.role === 'recepcao' ? 'recepcao' : 'nutri') },
  { grupo: 'telas', papeis: ['nutri', 'recepcao'], ler: telasDoConsultorio },
  { grupo: 'conteudos', papeis: ['nutri'], ler: (tx, c) => conteudosDaBusca(tx, c.termo, c.limite) },
  { grupo: 'modelos', papeis: ['nutri'], ler: (tx, c) => modelosDaBusca(tx, c.termo, c.limite) },
];

const vazio = (): ResultadoDaBusca => ({ pacientes: [], telas: [], conteudos: [], modelos: [] });

/**
 * A busca da sessão `nutri` ou `recepcao`, numa transação só (RN-593). Termo fora do limite → grupos vazios, sem abrir
 * transação. RN-596: a recepção recebe só "Pacientes" (pela RLS dela: sem bloqueado nem anonimizado; link do cadastro) e
 * "Telas" (as dela, o Financeiro só com `financeiro`); `conteudos` e `modelos` vêm vazios e a tabela nem é lida. Outro papel
 * recebe `Error` antes da transação (a rota responde 403 antes: `requireApiEquipe`). `financeiro` só vale na recepção
 * (a nutricionista sempre tem); ausente = sem a permissão (falha fechada).
 */
export async function buscar(ctx: TenantContext, q: string, o: { limite: LimiteDaBusca; financeiro?: boolean }, db: Db = getDb()): Promise<ResultadoDaBusca> {
  if (ctx.role !== 'nutri' && ctx.role !== 'recepcao') throw new Error('busca: só a sessão da equipe (nutri ou recepcao)');
  const termo = normalizarTermo(q);
  if (termo === null) return vazio();
  const financeiro = ctx.role === 'nutri' || o.financeiro === true;
  return withTenant(
    ctx,
    async (tx) => {
      const r = vazio();
      for (const f of FONTES_DA_BUSCA) if (f.papeis.includes(ctx.role as PapelDaBusca)) r[f.grupo] = await f.ler(tx, { ctx, termo, limite: o.limite, financeiro });
      return r;
    },
    db,
  );
}
