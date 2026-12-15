import { casasDecimais, formatarDecimal } from '@/lib/numero';
import { semInvalidosNoBanco } from '@/lib/texto-seguro';
import { CIRCUNFERENCIAS_LEGADAS, IDS_DE_CIRCUNFERENCIA, MSG_ANTROPO, rotuloDaCircunferencia, type Fase, type MetodoComposicao } from './antropometria-constantes';
import { formatarData } from './datas';
import { formatarDiferenca } from './evolucao-regras';
import { faseDaAvaliacao, metodoDaAvaliacao } from './ferramentas-avaliacao';

/**
 * Entrega 2 da proposta "Relatório de composição corporal" (14/12/2026): as regras puras do PDF só da nutricionista — que
 * avaliações se comparam, o que aparece e como cada número é escrito. Sem import de servidor (o pedido, o job e o
 * documento importam daqui; o painel também). NÃO há regra paralela de método e fase: os helpers `metodoDaAvaliacao` e
 * `faseDaAvaliacao` (RN-338) decidem, e a diferença usa `formatarDiferenca` de `evolucao-regras.ts` (AF-D37: variação só
 * entre avaliações do mesmo método e da mesma fase da vida). Valores do equipamento como digitados (AF-D50, C-333): nenhuma
 * cor, classificação ou faixa de referência sai daqui.
 */

/** Limite da "Orientação da nutricionista", em caracteres (como o `char_length` do Postgres conta). */
export const ORIENTACAO_MAX = 1500;
/** E de linhas (quebras de linha digitadas): a orientação tem de caber na terceira folha (A4 fixo, 3 folhas). */
export const ORIENTACAO_LINHAS_MAX = 20;
/** Pontos dos gráficos: acima disso os rótulos se sobrepõem. */
export const AVALIACOES_NOS_GRAFICOS = 12;

export const MSG_RELATORIO = {
  titulo: 'Relatório de composição corporal',
  secao: 'Relatório de composição corporal',
  explicacao: 'PDF só para você, com a composição corporal desta avaliação e a evolução entre avaliações do mesmo método e da mesma fase. Nada disto vai para o app do paciente.',
  incluirGordura: 'Incluir % de gordura',
  gorduraDesligada: 'O % de gordura fica fora do relatório porque a opção "Mostrar % de gordura ao paciente" está desligada nas configurações do consultório (Configurações > Perfil e marca).',
  orientacao: 'Orientação da nutricionista (opcional)',
  orientacaoDica: (max: number, linhas: number) => `Texto livre que sai na última folha, com até ${max} caracteres e ${linhas} linhas.`,
  orientacaoMax: (max: number) => `A orientação deve ter no máximo ${max} caracteres.`,
  orientacaoLinhas: (max: number) => `A orientação deve ter no máximo ${max} linhas.`,
  gerar: 'Gerar relatório em PDF',
  gerando: 'Gerando o relatório…',
  demorando: 'Está demorando; atualize a página.',
  baixar: 'Baixar PDF',
  falhou: 'Não foi possível gerar o relatório. Tente de novo.',
  pedido: 'Pedido recebido. O relatório está sendo gerado.',
  jaGerando: 'O relatório já está sendo gerado.',
  gerarDeNovo: 'Gerar relatório de novo',
  validade: 'O arquivo fica disponível por alguns dias; depois, gere de novo.',
  semDados: 'Esta avaliação não tem bioimpedância nem circunferências para o relatório. Preencha uma dessas seções (Editar) e gere de novo.',
  bloqueado: 'Paciente bloqueado: não é possível gerar relatório novo.',
  semComparacao: 'Esta é a primeira avaliação do mesmo método e da mesma fase da vida: ainda não há o que comparar.',
  somenteMesmoMetodo: 'Só entre avaliações do mesmo método e da mesma fase da vida.',
  rodape1: 'Valores como digitados do equipamento; não é diagnóstico.',
  rodape2: 'Medidas como digitadas; não é diagnóstico.',
  rodape3: 'Este relatório não é diagnóstico. A interpretação é da nutricionista.',
} as const;

/** A entrada de uma avaliação (linha de `anthropometry` e só as colunas que o relatório usa). */
export type LinhaParaRelatorio = {
  id: string;
  data: string;
  createdAt: Date;
  pesoKg: number;
  pesoEstimado: boolean;
  percGordura: number | null;
  circunferencias: Record<string, number>;
  bioimpedancia: Record<string, number | string | boolean>;
  metodoComposicao: string | null;
  protocolo: string;
  fase: string | null;
};

export type Cartao = { id: 'peso' | 'massa_magra' | 'massa_gorda' | 'perc_gordura'; rotulo: string; valor: string; unidade: string; variacao: string | null; serie: number[] };
export type LinhaDeDiferenca = { rotulo: string; primeira: string; anterior: string; atual: string; difPrimeira: string; difAnterior: string };
export type MedidaDoRelatorio = { id: string; rotulo: string; primeira: string; atual: string; variacao: string };
export type PontoDeMapa = { id: string; rotulo: string; atual: string; variacao: string };

export type RelatorioMontado = {
  dataAtual: string;
  fase: Fase;
  faseRotulo: string;
  metodo: MetodoComposicao;
  metodoRotulo: string;
  equipamento: string | null;
  avaliacoes: number;
  /** Quando o grupo passa de 12, os gráficos mostram só as últimas 12 (a "primeira" das diferenças continua a real). */
  ultimas: number | null;
  primeiraData: string;
  cartoes: Cartao[];
  composicao: { gordaKg: number; magraKg: number; gorda: string; magra: string; fracaoGorda: number } | null;
  outros: { rotulo: string; valor: string }[];
  diferencas: LinhaDeDiferenca[];
  /** Só uma avaliação no grupo (mesmo método e fase): a tabela não existe e o texto diz por quê. */
  semComparacao: boolean;
  mapa: PontoDeMapa[];
  medidas: MedidaDoRelatorio[];
  evolucaoMassas: { datas: string[]; magra: number[]; gorda: number[] } | null;
  evolucaoGordura: { datas: string[]; valores: number[] } | null;
  incluiGordura: boolean;
};

export type EntradaDoRelatorio = {
  linhas: readonly LinhaParaRelatorio[];
  nascimento: string | null;
  avaliacaoId: string;
  /** "Incluir % de gordura" marcado E a opção do consultório ligada (a decisão final; quem chama faz o E). */
  incluirGordura: boolean;
};

export type ResultadoDoRelatorio = { ok: true; relatorio: RelatorioMontado } | { ok: false; recusa: string };

const ehNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const casasDe = (...v: number[]) => Math.max(...v.map(casasDecimais));
const texto = (v: number, casas = casasDecimais(v)) => formatarDecimal(v, casas);
/** Peso, massas e %: no mínimo uma casa ("70,0"), como o modelo; mais, só se foi digitado. */
const t1 = (v: number) => texto(v, Math.max(1, casasDecimais(v)));

/** "−2,9 kg"; sem diferença (depois do arredondamento), "0,0 kg" (a regra de formatarDiferenca). */
function dif(de: number, para: number, unidade: string, casasMin = 1): string {
  return formatarDiferenca(para - de, Math.max(casasMin, casasDe(de, para)), unidade);
}

/** Variação de uma circunferência: "−5,5 cm (−6,4%)", ou "sem variação" quando não mudou. */
function variacaoDeMedida(de: number, para: number): string {
  const casas = Math.max(1, casasDe(de, para));
  const d = formatarDiferenca(para - de, casas, 'cm');
  if (Number(d.replace(/[^0-9]/g, '')) === 0) return 'sem variação';
  return `${d} (${formatarDiferenca(((para - de) / de) * 100, 1, '')}%)`;
}

const ORDEM_DAS_MEDIDAS: readonly string[] = [...IDS_DE_CIRCUNFERENCIA, ...CIRCUNFERENCIAS_LEGADAS.map((l) => l.id)];

/** Pontos do mapa do corpo: id da circunferência e o rótulo curto do modelo aprovado. */
const MAPA: readonly { id: string; rotulo: string }[] = [
  { id: 'pescoco', rotulo: 'Pescoço' },
  { id: 'peitoral', rotulo: 'Peitoral' },
  { id: 'braco_relaxado_d', rotulo: 'Braço relaxado D' },
  { id: 'cintura', rotulo: 'Cintura' },
  { id: 'coxa_d', rotulo: 'Coxa D' },
  { id: 'panturrilha_d', rotulo: 'Panturrilha D' },
  { id: 'ombro', rotulo: 'Ombro' },
  { id: 'braco_relaxado_e', rotulo: 'Braço relaxado E' },
  { id: 'abdome', rotulo: 'Abdome' },
  { id: 'quadril', rotulo: 'Quadril' },
  { id: 'coxa_e', rotulo: 'Coxa E' },
  { id: 'panturrilha_e', rotulo: 'Panturrilha E' },
];

const rotuloDaMedida = (id: string) => rotuloDaCircunferencia(id);

/**
 * Monta o relatório da avaliação `avaliacaoId`. O grupo de comparação é só o das avaliações do MESMO método e da MESMA fase
 * (pelos helpers da RN-338), da primeira até a avaliação do relatório (as posteriores não entram: o relatório é "até ela").
 * Cada número só aparece se existe na avaliação (nada de 0 nem traço inventado). Sem bioimpedância e sem circunferência na
 * avaliação, `ok: false` com a mensagem de `semDados`.
 */
export function montarRelatorio(e: EntradaDoRelatorio): ResultadoDoRelatorio {
  const base = e.linhas.find((l) => l.id === e.avaliacaoId);
  if (!base) return { ok: false, recusa: MSG_RELATORIO.semDados };
  const metodo = metodoDaAvaliacao(base);
  const fase = faseDaAvaliacao(base, e.nascimento);
  const ate = [...e.linhas]
    .filter((l) => metodoDaAvaliacao(l) === metodo && faseDaAvaliacao(l, e.nascimento) === fase)
    .sort((a, b) => a.data.localeCompare(b.data) || a.createdAt.getTime() - b.createdAt.getTime());
  const iAtual = ate.findIndex((l) => l.id === base.id);
  const grupo = ate.slice(0, iAtual + 1);
  const atual = grupo[grupo.length - 1];

  const bia = metodo === 'bioimpedancia' ? atual.bioimpedancia : {};
  const doEquip = (l: LinhaParaRelatorio, k: string): number | null => {
    if (metodoDaAvaliacao(l) !== 'bioimpedancia') return null;
    const v = l.bioimpedancia[k];
    return ehNumero(v) ? v : null;
  };
  const magraAtual = doEquip(atual, 'massa_magra_kg');
  const gordaAtual = doEquip(atual, 'massa_gorda_kg');
  const temCirc = ORDEM_DAS_MEDIDAS.some((id) => ehNumero(atual.circunferencias[id]));
  const temBia = metodo === 'bioimpedancia' && (magraAtual !== null || gordaAtual !== null || ['agua_kg', 'peso_muscular_kg', 'gordura_visceral_nivel', 'idade_metabolica'].some((k) => ehNumero(bia[k])));
  const percAtual = metodo === 'bioimpedancia' && e.incluirGordura && ehNumero(atual.percGordura) ? atual.percGordura : null;
  if (!temBia && !temCirc) return { ok: false, recusa: MSG_RELATORIO.semDados };

  // as séries do grupo (a avaliação que não tem o valor fica de fora da série daquele valor)
  type P = { data: string; valor: number };
  const serie = (valor: (l: LinhaParaRelatorio) => number | null): P[] => grupo.flatMap((l) => { const v = valor(l); return v === null ? [] : [{ data: l.data, valor: v }]; });
  const sPeso = serie((l) => l.pesoKg);
  const sMagra = serie((l) => doEquip(l, 'massa_magra_kg'));
  const sGorda = serie((l) => doEquip(l, 'massa_gorda_kg'));
  const sPerc = percAtual === null ? [] : serie((l) => (metodoDaAvaliacao(l) === 'bioimpedancia' && ehNumero(l.percGordura) ? l.percGordura : null));

  const desde = (s: P[], unidade: string, casasMin = 1): string | null => (s.length >= 2 ? `${dif(s[0].valor, s[s.length - 1].valor, unidade, casasMin)} desde ${formatarData(s[0].data)}` : null);
  const cartoes: Cartao[] = [
    { id: 'peso', rotulo: atual.pesoEstimado ? 'Peso (estimado)' : 'Peso', valor: t1(atual.pesoKg), unidade: 'kg', variacao: desde(sPeso, 'kg'), serie: sPeso.slice(-AVALIACOES_NOS_GRAFICOS).map((p) => p.valor) },
  ];
  if (magraAtual !== null) cartoes.push({ id: 'massa_magra', rotulo: 'Massa magra', valor: t1(magraAtual), unidade: 'kg', variacao: desde(sMagra, 'kg'), serie: sMagra.slice(-AVALIACOES_NOS_GRAFICOS).map((p) => p.valor) });
  if (gordaAtual !== null) cartoes.push({ id: 'massa_gorda', rotulo: 'Massa gorda', valor: t1(gordaAtual), unidade: 'kg', variacao: desde(sGorda, 'kg'), serie: sGorda.slice(-AVALIACOES_NOS_GRAFICOS).map((p) => p.valor) });
  if (percAtual !== null) cartoes.push({ id: 'perc_gordura', rotulo: '% de gordura', valor: t1(percAtual), unidade: '%', variacao: desde(sPerc, 'p.p.'), serie: sPerc.slice(-AVALIACOES_NOS_GRAFICOS).map((p) => p.valor) });

  const composicao =
    magraAtual !== null && gordaAtual !== null && magraAtual + gordaAtual > 0
      ? { gordaKg: gordaAtual, magraKg: magraAtual, gorda: `${t1(gordaAtual)} kg`, magra: `${t1(magraAtual)} kg`, fracaoGorda: gordaAtual / (gordaAtual + magraAtual) }
      : null;

  const outros: { rotulo: string; valor: string }[] = [];
  if (ehNumero(bia.agua_kg)) outros.push({ rotulo: 'Água corporal', valor: `${t1(bia.agua_kg)} kg` });
  if (ehNumero(bia.peso_muscular_kg)) outros.push({ rotulo: 'Peso muscular', valor: `${t1(bia.peso_muscular_kg)} kg` });
  if (ehNumero(bia.gordura_visceral_nivel)) outros.push({ rotulo: 'Gordura visceral', valor: `nível ${texto(bia.gordura_visceral_nivel)}` });
  if (ehNumero(bia.idade_metabolica)) outros.push({ rotulo: 'Idade metabólica', valor: `${texto(bia.idade_metabolica)} anos` });

  // tabela "Diferença entre avaliações": só a linha com pelo menos dois pontos (o primeiro e o atual)
  const linhaDeDif = (rotulo: string, s: P[], unidade: string, casasMin = 1): LinhaDeDiferenca | null => {
    if (s.length < 2) return null;
    const primeiro = s[0].valor;
    const anterior = s[s.length - 2].valor;
    const at = s[s.length - 1].valor;
    return { rotulo, primeira: t1(primeiro), anterior: t1(anterior), atual: t1(at), difPrimeira: dif(primeiro, at, unidade, casasMin), difAnterior: dif(anterior, at, unidade, casasMin) };
  };
  const unidadeDe = (u: string) => (u === 'p.p.' ? 'p.p.' : '');
  const diferencas = [
    linhaDeDif('Peso (kg)', sPeso, ''),
    percAtual !== null ? linhaDeDif('% de gordura', sPerc, unidadeDe('p.p.')) : null,
    gordaAtual !== null ? linhaDeDif('Massa gorda (kg)', sGorda, '') : null,
    magraAtual !== null ? linhaDeDif('Massa magra (kg)', sMagra, '') : null,
  ].filter((l): l is LinhaDeDiferenca => l !== null);

  // circunferências: o valor atual e a primeira medida do mesmo id dentro do grupo
  const medidas: MedidaDoRelatorio[] = [];
  const mapaDe = new Map<string, PontoDeMapa>();
  for (const id of ORDEM_DAS_MEDIDAS) {
    const v = atual.circunferencias[id];
    if (!ehNumero(v)) continue;
    const primeiro = grupo.find((l) => ehNumero(l.circunferencias[id]));
    const compara = primeiro !== undefined && primeiro.id !== atual.id;
    const p = compara ? primeiro.circunferencias[id] : null;
    const variacao = p !== null ? variacaoDeMedida(p, v) : '';
    medidas.push({ id, rotulo: rotuloDaMedida(id), primeira: p !== null ? texto(p, Math.max(1, casasDecimais(p))) : '', atual: texto(v, Math.max(1, casasDecimais(v))), variacao });
    mapaDe.set(id, { id, rotulo: MAPA.find((m) => m.id === id)?.rotulo ?? rotuloDaMedida(id), atual: `${texto(v, Math.max(1, casasDecimais(v)))} cm`, variacao });
  }
  const mapa = MAPA.flatMap((m) => {
    const p = mapaDe.get(m.id);
    return p ? [p] : [];
  });

  // gráficos: só as avaliações do grupo em que o dado existe (massas: as duas juntas)
  const ambas = grupo.slice(-AVALIACOES_NOS_GRAFICOS).filter((l) => doEquip(l, 'massa_magra_kg') !== null && doEquip(l, 'massa_gorda_kg') !== null);
  const evolucaoMassas = ambas.length
    ? { datas: ambas.map((l) => l.data), magra: ambas.map((l) => doEquip(l, 'massa_magra_kg')!), gorda: ambas.map((l) => doEquip(l, 'massa_gorda_kg')!) }
    : null;
  const pGrafico = sPerc.slice(-AVALIACOES_NOS_GRAFICOS);
  const evolucaoGordura = pGrafico.length ? { datas: pGrafico.map((p) => p.data), valores: pGrafico.map((p) => p.valor) } : null;

  return {
    ok: true,
    relatorio: {
      dataAtual: formatarData(atual.data),
      fase,
      faseRotulo: MSG_ANTROPO.fases[fase],
      metodo,
      metodoRotulo: MSG_ANTROPO.metodos[metodo],
      equipamento: typeof bia.equipamento === 'string' && bia.equipamento.trim() ? bia.equipamento.trim() : null,
      avaliacoes: grupo.length,
      ultimas: grupo.length > AVALIACOES_NOS_GRAFICOS ? AVALIACOES_NOS_GRAFICOS : null,
      primeiraData: formatarData(grupo[0].data),
      cartoes,
      composicao,
      outros,
      diferencas,
      semComparacao: grupo.length < 2,
      mapa,
      medidas,
      evolucaoMassas,
      evolucaoGordura,
      incluiGordura: percAtual !== null,
    },
  };
}

/**
 * A "Orientação da nutricionista": texto livre e opcional. Tira o NUL e o surrogate sem par (regra 3, texto-seguro), os
 * demais controles (menos a quebra de linha), as pontas e as linhas em branco repetidas; vazio → `null`. Acima do limite → erro.
 */
export function normalizarOrientacao(v: unknown): { ok: true; valor: string | null } | { ok: false; erro: string } {
  if (v === undefined || v === null) return { ok: true, valor: null };
  if (typeof v !== 'string') return { ok: false, erro: MSG_RELATORIO.orientacaoMax(ORIENTACAO_MAX) };
  const t = semInvalidosNoBanco(v.replace(/\u0000/g, ' '))
    .replace(/\r\n?/g, '\n')
    // tira os controles da digitação (o \n e o \t ficam)
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!t) return { ok: true, valor: null };
  if ([...t].length > ORIENTACAO_MAX) return { ok: false, erro: MSG_RELATORIO.orientacaoMax(ORIENTACAO_MAX) };
  if (t.split('\n').length > ORIENTACAO_LINHAS_MAX) return { ok: false, erro: MSG_RELATORIO.orientacaoLinhas(ORIENTACAO_LINHAS_MAX) };
  return { ok: true, valor: t };
}
