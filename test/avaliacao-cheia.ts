import type { anthropometry } from '@/db/schema';

/**
 * Plano 21 (CS-332): uma avaliação "cheia" — as 20 circunferências novas, as 3 legadas, diâmetros, bioimpedância com %G,
 * gestante, peso estimado, altura do joelho e observação —, para os testes de chaves do portal, da Jornada e da IA. Gravada
 * direto no banco (sessão `nutri`), sem o serviço (que nasce na T4). Cada valor é distinto, para o teste achar vazamento
 * pelo número; os marcadores de texto (`MARCADOR-*`) não podem aparecer em resposta nenhuma.
 */
export const CIRCUNFERENCIAS_CHEIAS: Record<string, number> = {
  braco_relaxado_d: 31.1,
  braco_relaxado_e: 30.9,
  braco_contraido_d: 33.7,
  braco_contraido_e: 33.3,
  antebraco_d: 26.1,
  antebraco_e: 25.9,
  punho_d: 16.1,
  punho_e: 15.9,
  pescoco: 34.3,
  ombro: 104.3,
  peitoral: 96.7,
  cintura: 81.3,
  abdome: 88.7,
  quadril: 101.1,
  panturrilha_d: 36.3,
  panturrilha_e: 36.1,
  coxa_d: 56.3,
  coxa_e: 55.7,
  coxa_proximal_d: 61.3,
  coxa_proximal_e: 60.7,
  // legados (só de leitura)
  braco: 29.9,
  coxa: 54.9,
  panturrilha: 35.9,
};

/** Ids de circunferência que só existem na avaliação cheia e não podem chegar ao app nem à IA (fora das listas fechadas). */
export const CIRCUNFERENCIAS_FORA_DAS_LISTAS = ['braco_contraido_d', 'braco_contraido_e', 'antebraco_d', 'antebraco_e', 'punho_d', 'punho_e', 'pescoco', 'ombro', 'peitoral', 'coxa_proximal_d', 'coxa_proximal_e'];

/** % de gordura da bioimpedância da avaliação cheia (nunca no app nem na IA). */
export const PERC_GORDURA_BIA = 37.3;

type Linha = typeof anthropometry.$inferInsert;
type Base = Pick<Linha, 'tenantId' | 'patientId' | 'data' | 'pesoKg' | 'alturaCm'> & Partial<Linha>;

export function avaliacaoCheia(base: Base): Linha {
  return {
    circunferencias: CIRCUNFERENCIAS_CHEIAS,
    protocolo: 'nenhum',
    metodoComposicao: 'bioimpedancia',
    percGordura: PERC_GORDURA_BIA,
    bioimpedancia: {
      perc_gordura: PERC_GORDURA_BIA,
      massa_gorda_kg: 23.7,
      perc_massa_magra: 62.7,
      massa_magra_kg: 39.9,
      perc_agua: 47.3,
      agua_kg: 30.1,
      peso_osseo_kg: 2.7,
      peso_residual_kg: 13.1,
      peso_muscular_kg: 24.3,
      gordura_visceral_nivel: 7,
      idade_metabolica: 41,
      perc_musculo_esqueletico: 27.9,
      equipamento: 'MARCADOR-EQUIPAMENTO',
      jejum: true,
    },
    diametrosCm: { punho: 5.7, femur: 9.3 },
    alturaJoelhoCm: 48.7,
    fase: 'gestante',
    idadeGestacionalDias: 140,
    pesoPreGestacionalKg: 58.7,
    pesoEstimado: true,
    observacao: 'MARCADOR-OBSERVACAO da avaliação',
    versaoFormulas: 1,
    ...base,
  };
}

/** Textos e chaves da avaliação cheia que nunca podem sair no app nem na IA. */
export const PROIBIDOS_DA_CHEIA = [
  'MARCADOR-EQUIPAMENTO',
  'MARCADOR-OBSERVACAO',
  'bioimpedancia',
  'perc_gordura_',
  'massa_gorda',
  'gordura_visceral',
  'idade_metabolica',
  'femur',
  'diametro',
  'weltman',
  'abdome_1',
  'gestante',
  'gestacional',
  'observacao',
  'joelho',
  'estimad',
  'versao',
  ...CIRCUNFERENCIAS_FORA_DAS_LISTAS,
];

/**
 * Plano 21 (T7): a avaliação "cheia" pelo formulário, para gravar pelo serviço (`registrarAntropometria`): as 20
 * circunferências novas (os legados o serviço recusa), diâmetros, altura do joelho, bioimpedância com %G, gestante, peso
 * estimado e observação. Paciente do sexo F (gestante).
 */
export function formularioCheio(data: string, pesoKg = '77,77'): Record<string, string> {
  const novas = Object.entries(CIRCUNFERENCIAS_CHEIAS).filter(([id]) => !['braco', 'coxa', 'panturrilha'].includes(id));
  return {
    data,
    pesoKg,
    alturaCm: '170',
    pesoEstimado: 'true',
    fase: 'gestante',
    igSemanas: '20',
    igDias: '0',
    pesoPreGestacionalKg: '58,7',
    ...Object.fromEntries(novas.map(([id, v]) => [`circ_${id}`, String(v).replace('.', ',')])),
    diam_punho: '5,7',
    diam_femur: '9,3',
    alturaJoelhoCm: '48,7',
    metodo: 'bioimpedancia',
    bia_perc_gordura: String(PERC_GORDURA_BIA).replace('.', ','),
    bia_massa_gorda_kg: '23,7',
    bia_gordura_visceral_nivel: '7',
    bia_idade_metabolica: '41',
    bia_equipamento: 'MARCADOR-EQUIPAMENTO',
    bia_jejum: 'sim',
    observacao: 'MARCADOR-OBSERVACAO da avaliação',
  };
}
