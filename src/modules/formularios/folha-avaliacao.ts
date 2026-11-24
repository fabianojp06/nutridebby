import { CIRCUNFERENCIAS } from '@/modules/pacientes/antropometria-constantes';
import { DOBRAS } from '@/modules/pacientes/formulas';
import { MSG_FORMULARIOS } from './constantes';

export type CampoDaFolha = { rotulo: string; unidade: string; colunas?: 3 };
export type FolhaDeAvaliacao = {
  secoes: { titulo: string; campos: CampoDaFolha[] }[];
  /** Cabeçalho das três medidas repetidas das dobras. */
  colunasDasMedidas: readonly ['1ª', '2ª', '3ª'];
  observacoes: { titulo: string; linhas: number };
};

/**
 * Plano 29 (RN-628, US-604): a folha de avaliação física em branco, montada a partir das constantes da antropometria —
 * medida nova na antropometria entra na folha sem mexer aqui. A bioimpedância fica fora (leitura do aparelho, TN-D83).
 * Com o Plano 21 na `main`: as circunferências por grupo e lado (`GRUPOS_DE_CIRCUNFERENCIA`), as 9 dobras de
 * `formulas-composicao.ts`, os diâmetros (punho e fêmur) e a altura do joelho. Puro.
 */
export function folhaDeAvaliacao(): FolhaDeAvaliacao {
  return {
    secoes: [
      { titulo: 'Dados', campos: [{ rotulo: 'Peso', unidade: 'kg' }, { rotulo: 'Altura', unidade: 'cm' }] },
      { titulo: 'Circunferências (cm)', campos: CIRCUNFERENCIAS.map((c) => ({ rotulo: c.rotulo, unidade: 'cm' })) },
      { titulo: 'Dobras cutâneas (mm)', campos: DOBRAS.map((d) => ({ rotulo: d.rotulo, unidade: 'mm', colunas: 3 as const })) },
    ],
    colunasDasMedidas: ['1ª', '2ª', '3ª'],
    observacoes: { titulo: MSG_FORMULARIOS.pdfNome.observacoes, linhas: 6 },
  };
}
