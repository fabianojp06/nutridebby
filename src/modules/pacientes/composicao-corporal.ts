/**
 * Composição corporal (proposta de 14/12/2026, entrega 1): os textos e o desenho dos cartões da aba "Composição" da ficha
 * da nutricionista. Sem import de servidor. Os valores aparecem COMO DIGITADOS (AF-D50): sem cor, sem classificação, sem
 * faixa ideal. Nada daqui vai ao app do paciente nem à IA (RN-345, RN-346).
 */
export type CampoDaComposicao = { id: string; unidade: '%' | 'kg' | 'nivel' | 'anos'; sufixo: string };
export type CartaoDaComposicao = { id: string; titulo: string; campos: readonly CampoDaComposicao[] };

const kg = (id: string): CampoDaComposicao => ({ id, unidade: 'kg', sufixo: 'kg' });
const pc = (id: string): CampoDaComposicao => ({ id, unidade: '%', sufixo: '%' });

/** Os ids são os de `CAMPOS_BIA` (`perc_gordura` é a coluna `perc_gordura`; o resto, chaves de `bioimpedancia`). */
export const CARTOES_DA_COMPOSICAO: readonly CartaoDaComposicao[] = [
  { id: 'gorda', titulo: 'Massa gorda', campos: [kg('massa_gorda_kg'), pc('perc_gordura')] },
  { id: 'magra', titulo: 'Massa magra', campos: [kg('massa_magra_kg'), pc('perc_massa_magra')] },
  { id: 'agua', titulo: 'Água', campos: [kg('agua_kg'), pc('perc_agua')] },
  { id: 'musculo', titulo: 'Músculo', campos: [kg('peso_muscular_kg'), pc('perc_musculo_esqueletico')] },
  { id: 'osseo', titulo: 'Peso ósseo', campos: [kg('peso_osseo_kg')] },
  { id: 'residual', titulo: 'Peso residual', campos: [kg('peso_residual_kg')] },
  { id: 'visceral', titulo: 'Gordura visceral', campos: [{ id: 'gordura_visceral_nivel', unidade: 'nivel', sufixo: 'nível do equipamento' }] },
  { id: 'idade', titulo: 'Idade metabólica', campos: [{ id: 'idade_metabolica', unidade: 'anos', sufixo: 'anos' }] },
];

export const MSG_COMPOSICAO = {
  titulo: 'Composição corporal',
  vazio: 'Nenhuma avaliação com bioimpedância ainda.',
  vazioLink: 'Registrar uma avaliação',
  ultimaTitulo: 'Última avaliação com bioimpedância',
  avaliacaoDe: (data: string) => `Avaliação de ${data}`,
  equipamento: (nome: string) => `Equipamento: ${nome}`,
  fase: (fase: string) => `Fase da vida: ${fase}`,
  abrirAvaliacao: 'Abrir a avaliação',
  semClassificacao: 'Valores como digitados na avaliação. O sistema não os classifica.',
  campoLinha: (sufixo: string) => `Em ${sufixo}`,
  diferencaTitulo: 'Diferença para a avaliação anterior e para a primeira',
  colunaMedida: 'Medida',
  colunaUltima: 'Última',
  colunaAnterior: (data: string) => `Diferença para a anterior (${data})`,
  colunaPrimeira: (data: string) => `Diferença para a primeira (${data})`,
  semDadoNaOutra: 'Não registrado nessa avaliação.',
  umaSoNaFase: 'Só há uma avaliação com bioimpedância nesta fase da vida. A diferença aparece a partir da segunda.',
  outrasFases: 'Avaliações de outra fase da vida não entram na comparação.',
  verNaEvolucao: 'Abrir a Evolução, que filtra por fase',
  mesmoMetodo: 'A comparação vale só entre avaliações por bioimpedância da mesma fase da vida.',
  graficosTitulo: 'Gráficos',
  empilhadoTitulo: 'Massa magra e massa gorda',
  empilhadoUmaSo: 'O gráfico aparece a partir de duas avaliações com bioimpedância nesta fase da vida.',
  empilhadoSemMassas: 'Nenhuma avaliação desta fase tem a massa magra e a massa gorda em kg.',
  magra: 'Massa magra',
  gorda: 'Massa gorda',
  soma: 'Soma',
  gorduraTitulo: '% de gordura por método',
} as const;

/** A unidade da DIFERENÇA nesta aba: pontos percentuais para o que é % ("−1,0 p.p."); o nível não tem unidade. Só a aba Composição usa. */
export function unidadeDaDiferenca(unidade: CampoDaComposicao['unidade']): string {
  return unidade === '%' ? 'p.p.' : unidade === 'nivel' ? '' : unidade;
}
