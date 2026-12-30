/**
 * Regras puras do período pago (E3-02, Decisões 4, 5, 12 e 26). Sem banco, sem relógio, sem Date.now(): quem chama passa
 * `hoje` (AAAA-MM-DD em Brasília, `FUSO_DA_COBRANCA`). Datas como AAAA-MM-DD; diferenças de dias por `Date.UTC`.
 */
import { CATALOGO, type EstadoAssinatura, type Plano } from '@/modules/planos/catalogo';
import { somarAnos } from '@/modules/pacientes/datas';

export const CICLOS = ['mensal', 'anual'] as const;
export type Ciclo = (typeof CICLOS)[number];

export const FORMAS = ['cartao', 'pix', 'boleto'] as const;
export type Forma = (typeof FORMAS)[number];

/** PIX, boleto e anual no cartão: a cobrança da renovação nasce 10 dias antes do fim do período (§12.5). */
export const ANTECEDENCIA_DA_RENOVACAO_DIAS = 10;
/** Cobrança pedida na tela vence em hoje + 3 dias corridos (Decisão 5). */
export const VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS = 3;
/** O anual no cartão sai em até 3x sem acréscimo. */
export const MAX_PARCELAS = 3;
/** Mínimo de uma cobrança no Asaas (a confirmar no sandbox); diferença abaixo dele sobe sem cobrança (Decisão 12). */
export const VALOR_MINIMO_COBRANCA_CENTAVOS = 500;
/** (rev. 1) O Asaas cria cada cobrança da assinatura 40 dias antes do vencimento (FAQ de assinaturas do Asaas). */
export const ANTECEDENCIA_DA_ASSINATURA_ASAAS_DIAS = 40;

export function precoDoCiclo(plano: Plano, ciclo: Ciclo): number {
  const p = CATALOGO[plano];
  return ciclo === 'mensal' ? p.mensalCentavos : p.anualCentavos;
}

function partes(iso: string): [number, number, number] {
  const [a, m, d] = iso.split('-').map(Number);
  return [a, m, d];
}

const paraIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Mesmo dia `meses` adiante (ou atrás); sem esse dia no mês de destino, o último dia dele (31/01 → 28/02). */
function somarMeses(iso: string, meses: number): string {
  const [a, m, d] = partes(iso);
  const ultimoDoDestino = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
  return paraIso(Date.UTC(a, m - 1 + meses, Math.min(d, ultimoDoDestino)));
}

/** Dias corridos de `de` até `ate` (negativo se `ate` vem antes). */
export function diasCorridos(de: string, ate: string): number {
  const [a1, m1, d1] = partes(de);
  const [a2, m2, d2] = partes(ate);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}

/** Fim do período que começa em `iso`: o mesmo dia do mês (ou do ano) seguinte; sem esse dia, o último do mês. */
export function adicionarCiclo(iso: string, ciclo: Ciclo): string {
  return ciclo === 'mensal' ? somarMeses(iso, 1) : somarAnos(iso, 1);
}

export function subtrairCiclo(iso: string, ciclo: Ciclo): string {
  return ciclo === 'mensal' ? somarMeses(iso, -1) : somarAnos(iso, -1);
}

/**
 * Diferença proporcional da subida de plano (Decisão 12, rev. 5), em centavos e arredondada para baixo:
 * `floor((novo − atual) × (periodoFim − hoje) / (periodoFim − periodoInicio))`, em dias corridos, com o início gravado.
 * 0 quando o novo não é maior ou quando não sobra dia do período.
 */
export function diferencaProporcional(i: {
  planoAtual: Plano;
  planoNovo: Plano;
  ciclo: Ciclo;
  periodoInicio: string;
  periodoFim: string;
  hoje: string;
}): number {
  const diferenca = precoDoCiclo(i.planoNovo, i.ciclo) - precoDoCiclo(i.planoAtual, i.ciclo);
  const total = diasCorridos(i.periodoInicio, i.periodoFim);
  const restam = Math.min(diasCorridos(i.hoje, i.periodoFim), total);
  if (diferenca <= 0 || total <= 0 || restam <= 0) return 0;
  return Math.floor((diferenca * restam) / total);
}

/**
 * O período comprado por um pagamento de `periodo` (Decisão 4). A renovação de `ativa` ou `em_atraso` com período mantém a
 * data (`periodoFim` → `adicionarCiclo(periodoFim)`), salvo (rev. 6) quando `adicionarCiclo(periodoFim) ≤ hoje`; na
 * `pausada` (rev. 4) só com `pausaDe = 'ativa'` e `periodoFim ≥ hoje`. Nos outros casos, o período começa hoje.
 */
export function periodoAposPagamento(i: {
  estado: EstadoAssinatura;
  pausaDe: EstadoAssinatura | null;
  periodoFim: string | null;
  ciclo: Ciclo;
  hoje: string;
}): { inicio: string; fim: string } {
  const deHoje = { inicio: i.hoje, fim: adicionarCiclo(i.hoje, i.ciclo) };
  if (!i.periodoFim) return deHoje;
  const renovacao =
    i.estado === 'ativa' || i.estado === 'em_atraso' || (i.estado === 'pausada' && i.pausaDe === 'ativa' && i.periodoFim >= i.hoje);
  if (!renovacao) return deHoje;
  const fim = adicionarCiclo(i.periodoFim, i.ciclo);
  return fim <= i.hoje ? deHoje : { inicio: i.periodoFim, fim };
}
