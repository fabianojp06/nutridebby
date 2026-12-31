/** Biblioteca NutriDeby: listas fechadas, tipos e rótulos. Sem banco e sem Node: o cliente importa daqui. */
import type { MedidaDoItem } from '@/modules/plano-alimentar/tipos';

export const OBJETIVOS = ['reeducacao', 'emagrecimento', 'ganho_de_massa', 'manutencao'] as const;
export const CONDICOES = ['diabetes_2', 'hipertensao', 'colesterol'] as const;
export const PADROES = ['onivoro', 'vegetariano', 'vegano', 'sem_lactose', 'sem_gluten'] as const;
export const ALERGENICOS = ['leite', 'gluten', 'ovo', 'amendoim', 'castanhas', 'soja', 'peixe', 'crustaceos'] as const;
export const NUTRIENTES_DE_CRITERIO = ['proteina_pct', 'carboidrato_pct', 'lipidio_pct', 'fibra_g', 'sodio_mg', 'gordura_saturada_pct'] as const;

export type Objetivo = (typeof OBJETIVOS)[number];
export type Condicao = (typeof CONDICOES)[number];
export type Padrao = (typeof PADROES)[number];
export type Alergenico = (typeof ALERGENICOS)[number];
export type NutrienteDeCriterio = (typeof NUTRIENTES_DE_CRITERIO)[number];

export const ROTULOS: {
  objetivo: Record<Objetivo, string>;
  condicao: Record<Condicao, string>;
  padrao: Record<Padrao, string>;
  alergenico: Record<Alergenico, string>;
} = {
  objetivo: { reeducacao: 'Reeducação alimentar', emagrecimento: 'Emagrecimento', ganho_de_massa: 'Ganho de massa', manutencao: 'Manutenção' },
  condicao: { diabetes_2: 'Diabetes tipo 2', hipertensao: 'Hipertensão', colesterol: 'Colesterol alto' },
  padrao: { onivoro: 'Onívoro', vegetariano: 'Vegetariano', vegano: 'Vegano', sem_lactose: 'Sem lactose', sem_gluten: 'Sem glúten' },
  alergenico: { leite: 'Leite', gluten: 'Glúten', ovo: 'Ovo', amendoim: 'Amendoim', castanhas: 'Castanhas', soja: 'Soja', peixe: 'Peixe', crustaceos: 'Crustáceos' },
};

export type Alimento = { fonte: 'taco' | 'usda'; ref: number };
export type ItemConteudo = { alimento: Alimento; gramas: number; medida: MedidaDoItem | null; substituicoes: Omit<ItemConteudo, 'substituicoes'>[] };
export type RefeicaoConteudo = { nome: string; horario: string; observacao: string; itens: ItemConteudo[] };
export type PlanoConteudo = {
  codigo: string;
  tipo: string;
  titulo: string;
  descricao: string;
  objetivo: Objetivo;
  condicao: Condicao | null;
  padrao: Padrao;
  publico: 'adulto';
  energiaKcal: number;
  contem: Alergenico[];
  orientacoes: string;
  fontes: string[];
  versao: number;
  refeicoes: RefeicaoConteudo[];
  aprovacao: { por: string; crn: string; em: string; hash: string } | null;
};
export type Criterio = { nutriente: NutrienteDeCriterio; min: number | null; max: number | null };
export type FichaDeCriterios = {
  tipo: string;
  criterios: Criterio[];
  difMaxSubstituicaoPct: number;
  salDePreparo: string;
  naoCalculados: string[];
  fontes: string[];
  aprovacao: PlanoConteudo['aprovacao'];
};

export const MSG_BIBLIOTECA = {
  saiu: 'Este plano saiu da biblioteca. Escolha outro.',
  nenhum: 'Nenhum plano encontrado com esses filtros.',
  /** Spec 3 (CFN): fixa na interface, só para a nutricionista (prévia e rascunho do paciente). */
  adaptar: 'Este plano é um ponto de partida: adapte ao paciente antes de publicar.',
  /** Só para a nutricionista, no editor: o app e o PDF do paciente não mostram a origem. */
  origem: (versao: number) => `Criado a partir da Biblioteca NutriDeby (versão ${versao})`,
};
