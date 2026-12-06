import { getDb, type Db } from '@/db/client';
import type { FinCategoriaRow, TipoLancamento } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { MSG_FILTRO_LOCAL } from '@/modules/agenda/constantes';
import { localDasOpcoes, locaisDoFiltro, type LocalDoFiltro, type OpcoesDeLocal } from '@/modules/agenda/locais';
import { idValido } from '@/modules/pacientes/base';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { categoriasNaTransacao, configuracaoNaTransacao, type Configuracao } from './configuracoes';
import { exigirFinanceiro } from './erros';
import {
  diaMaisAntigoNaTransacao,
  lancamentoNaTransacao,
  listaNaTransacao,
  pacienteNaTransacao,
  pacientesNaTransacao,
  type ListaDeLancamentos,
  type PacienteDoFinanceiro,
  type PacienteParaLancamento,
} from './lancamentos';
import {
  dozeMesesNaTransacao,
  fluxoNaTransacao,
  pendentesNaTransacao,
  type EntradasESaidasDoMes,
  type PagamentoPendente,
} from './resumo';
import { SEM_LOCAL, type FiltrosLista, type FluxoDoAno, type LancamentoNaTela } from './tipos';

/**
 * RNF-301: "cada tela em uma transação". As telas dos lançamentos (Plano 20, T6), de Pagamentos pendentes e de Relatórios
 * (T8) e a das Configurações leem tudo o que mostram num `withTenant` só — uma conexão do pool por requisição, uma fotografia consistente do
 * banco —, com as mesmas consultas e a mesma auditoria (RN-318) das funções avulsas de `lancamentos.ts`,
 * `configuracoes.ts` e `resumo.ts`, que continuam para quem só precisa de uma.
 */
type Deps = { db?: Db; agora?: Date };
type Tenant = { fuso: string };
export type CategoriaDoFormulario = { id: string; nome: string };

export type TelaDeLancamentos =
  | { config: null }
  | {
      config: Configuracao;
      lista: ListaDeLancamentos;
      categorias: FinCategoriaRow[];
      paciente: PacienteDoFinanceiro | null;
      /** Plano 23 (US-416, AG-D79): as opções de "Local" e o local aplicado (o pedido, se for uma delas; senão null). */
      locais: OpcoesDeLocal;
      local: LocalDoFiltro | null;
    };

/**
 * Plano 23 (US-416, RN-437, AG-D79): o local pedido, se for "Sem local" ou uma das opções do filtro (ativo, ou arquivado
 * com lançamento); senão null — `?local=` inválido ou desconhecido é descartado (lista normal, "Todos os locais").
 */
export function localEscolhido(opcoes: OpcoesDeLocal, localId: string | undefined): LocalDoFiltro | null {
  if (localId === SEM_LOCAL) return { id: SEM_LOCAL, nome: MSG_FILTRO_LOCAL.semLocal };
  return localDasOpcoes(opcoes, localId);
}

/**
 * A lista (US-302, RN-306). Sem configuração (RN-301), só a configuração nula — o primeiro acesso não mostra mais nada.
 * Com ela: o paciente do filtro (chip, sem `auditRead`), a lista com o `ler` da RN-318 e as categorias do filtro. Plano 23
 * (US-416, AG-D79): e as opções do filtro "Local" (os ativos e os arquivados com lançamento, só id e nome); o local
 * pedido fora delas é descartado.
 */
export async function telaDeLancamentos(ctx: TenantContext, tenant: Tenant, filtros: FiltrosLista, deps: Deps = {}): Promise<TelaDeLancamentos> {
  exigirFinanceiro(ctx);
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  return withTenant(
    ctx,
    async (tx) => {
      const config = await configuracaoNaTransacao(tx);
      if (!config) return { config: null };
      const paciente = idValido(filtros.pacienteId) ? await pacienteNaTransacao(tx, filtros.pacienteId) : null;
      const locais = await locaisDoFiltro(tx, 'financeiro');
      const local = localEscolhido(locais, filtros.localId);
      const lista = await listaNaTransacao(tx, ctx.tenantId, hoje, { ...filtros, localId: local?.id });
      const categorias = await categoriasNaTransacao(tx);
      return { config, lista, categorias, paciente, locais, local };
    },
    deps.db ?? getDb(),
  );
}

export type FormularioNovo = {
  config: Configuracao;
  /** As categorias ativas do tipo, na ordem das Configurações. */
  categorias: CategoriaDoFormulario[];
  /** Só na entrada (F-D28): ativos e arquivados, sem bloqueados nem anonimizados. */
  pacientes: PacienteParaLancamento[] | undefined;
  /** O paciente pedido, se puder receber lançamento; senão ''. */
  escolhido: string;
  /** O paciente pedido está bloqueado (o aviso da §6.2). Anonimizado, de outro consultório ou inválido: false. */
  bloqueado: boolean;
};

/**
 * "Nova entrada" / "Nova saída" (US-301, §4.1). Sem configuração (RN-301) → null. `tipo` nulo (fora da lista): só a
 * configuração, para a página decidir entre o aviso e o 404. `pacienteId` só vale na entrada (F-D24); a action confere tudo
 * de novo sob a trava (RN-317).
 */
export async function formularioNovo(
  ctx: TenantContext,
  tipo: TipoLancamento | null,
  pacienteId: string | undefined,
  deps: Deps = {},
): Promise<FormularioNovo | null> {
  exigirFinanceiro(ctx);
  const pedido = tipo === 'entrada' && idValido(pacienteId) ? pacienteId : null;
  return withTenant(
    ctx,
    async (tx) => {
      const config = await configuracaoNaTransacao(tx);
      if (!config) return null;
      if (!tipo) return { config, categorias: [], pacientes: undefined, escolhido: '', bloqueado: false };
      const categorias = (await categoriasNaTransacao(tx)).filter((c) => c.tipo === tipo && c.arquivadaEm === null).map((c) => ({ id: c.id, nome: c.nome }));
      const pacientes = tipo === 'entrada' ? await pacientesNaTransacao(tx) : undefined;
      const escolhido = pedido && pacientes?.some((p) => p.id === pedido) ? pedido : '';
      const bloqueado = !!pedido && !escolhido && !!(await pacienteNaTransacao(tx, pedido))?.bloqueado;
      return { config, categorias, pacientes, escolhido, bloqueado };
    },
    deps.db ?? getDb(),
  );
}

export type TelaDeEdicao = {
  lancamento: LancamentoNaTela;
  /** Do tipo do lançamento, ativas ou a atual (mesmo arquivada); vazia no cancelado e no anonimizado (só leitura). */
  categorias: CategoriaDoFormulario[];
};

/** A edição (US-302): o lançamento, com o `ler` da RN-318, e as categorias do formulário. Inválido ou de fora → null. */
export async function telaDeEdicao(ctx: TenantContext, tenant: Tenant, id: string, deps: Deps = {}): Promise<TelaDeEdicao | null> {
  exigirFinanceiro(ctx);
  if (!idValido(id)) return null;
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  return withTenant(
    ctx,
    async (tx) => {
      const l = await lancamentoNaTransacao(tx, id, hoje);
      if (!l) return null;
      if (l.anonimizado || l.situacao === 'cancelado') return { lancamento: l, categorias: [] };
      const categorias = (await categoriasNaTransacao(tx))
        .filter((c) => c.tipo === l.tipo && (c.arquivadaEm === null || c.id === l.categoria.id))
        .map((c) => ({ id: c.id, nome: c.nome }));
      return { lancamento: l, categorias };
    },
    deps.db ?? getDb(),
  );
}

export type TelaDeConfiguracoes = { config: null; categorias: [] } | { config: Configuracao; categorias: FinCategoriaRow[] };

/**
 * "Configurações do Financeiro" (US-300): a configuração e as categorias (arquivadas também, RN-303) numa transação
 * (RNF-301). Sem configuração (primeiro acesso, RN-301), as categorias ainda não existem (nascem na primeira gravação,
 * RN-302): nem as lê.
 */
export async function telaDeConfiguracoes(ctx: TenantContext, deps: Deps = {}): Promise<TelaDeConfiguracoes> {
  exigirFinanceiro(ctx);
  return withTenant(
    ctx,
    async (tx): Promise<TelaDeConfiguracoes> => {
      const config = await configuracaoNaTransacao(tx);
      if (!config) return { config: null, categorias: [] };
      return { config, categorias: await categoriasNaTransacao(tx) };
    },
    deps.db ?? getDb(),
  );
}

export type TelaDePendencias = { config: null } | { config: Configuracao; pendentes: PagamentoPendente[] };

/** "Pagamentos pendentes" (US-304). Sem configuração (RN-301), só a configuração nula. Sem `auditRead` (RN-318). */
export async function telaDePendencias(ctx: TenantContext, tenant: Tenant, deps: Deps = {}): Promise<TelaDePendencias> {
  exigirFinanceiro(ctx);
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  return withTenant(
    ctx,
    async (tx) => {
      const config = await configuracaoNaTransacao(tx);
      if (!config) return { config: null };
      return { config, pendentes: await pendentesNaTransacao(tx, ctx.tenantId, hoje) };
    },
    deps.db ?? getDb(),
  );
}

export type TelaDeRelatorios =
  | { config: null }
  | {
      config: Configuracao;
      /** O ano mostrado: o pedido, se estiver em `anos`; senão o atual. */
      ano: number;
      /** As opções de "Ano", do mais recente ao mais antigo: do ano atual até o do saldo ou do lançamento mais antigo. */
      anos: number[];
      fluxo: FluxoDoAno;
      dozeMeses: EntradasESaidasDoMes[];
      /** Plano 23 (US-416, AG-D79): as opções do filtro "Local" e o local aplicado aos 12 meses (`localEscolhido`), ou null. */
      locais: OpcoesDeLocal;
      local: LocalDoFiltro | null;
    };

/**
 * "Relatórios" (US-306): o fluxo de caixa do ano e as entradas e saídas dos últimos 12 meses, na mesma transação (RNF-301).
 * `pedido.ano` vem da URL (`?ano=`): fora da lista, o ano atual no fuso. Sem `auditRead` (RN-318). Plano 23 (US-416,
 * RN-437): `pedido.localId` (`?local=`) recorta só os 12 meses; o fluxo de caixa e o saldo são de todos os locais.
 */
export async function telaDeRelatorios(
  ctx: TenantContext,
  tenant: Tenant,
  pedido: { ano?: string; localId?: string },
  deps: Deps = {},
): Promise<TelaDeRelatorios> {
  exigirFinanceiro(ctx);
  const anoPedido = pedido.ano;
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  const atual = Number(hoje.slice(0, 4));
  return withTenant(
    ctx,
    async (tx) => {
      const config = await configuracaoNaTransacao(tx);
      if (!config) return { config: null };
      const antigo = await diaMaisAntigoNaTransacao(tx, ctx.tenantId);
      const primeiro = Math.min(atual, Number(config.saldoInicialEm.slice(0, 4)), antigo ? Number(antigo.slice(0, 4)) : atual);
      const anos = Array.from({ length: atual - primeiro + 1 }, (_, i) => atual - i);
      const numero = Number(anoPedido);
      const ano = anoPedido && /^\d{4}$/.test(anoPedido) && anos.includes(numero) ? numero : atual;
      const fluxo = await fluxoNaTransacao(tx, ctx.tenantId, ano, config);
      const locais = await locaisDoFiltro(tx, 'financeiro');
      const local = localEscolhido(locais, pedido.localId);
      const dozeMeses = await dozeMesesNaTransacao(tx, ctx.tenantId, hoje, local?.id);
      return { config, ano, anos, fluxo, dozeMeses, locais, local };
    },
    deps.db ?? getDb(),
  );
}
