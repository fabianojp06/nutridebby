// Planos e Cobrança (spec 2026-12-29, §2 e §4): os três planos, os estados da assinatura, os recursos pagos e os textos fixos.
// Nenhum outro arquivo escreve nome de plano, preço ou texto de bloqueio: todos leem daqui.

export const PLANOS = ['essencial', 'consultorio', 'completo'] as const;
export type Plano = (typeof PLANOS)[number];

export const ESTADOS_ASSINATURA = ['teste', 'ativa', 'em_atraso', 'so_exportar', 'encerrada', 'isenta', 'pausada'] as const;
export type EstadoAssinatura = (typeof ESTADOS_ASSINATURA)[number];

/** Pacientes `ativo` do Essencial. Replicado no gatilho `patients_limite_do_plano` (0170): mudou aqui, muda lá. */
export const LIMITE_PACIENTES_ESSENCIAL = 30;

/** BB-12: o item da biblioteca em `inclui`; "Plano e cobrança" só o mostra com plano no ar. */
export const ITEM_BIBLIOTECA = 'Biblioteca de planos alimentares';

export const CATALOGO: Record<
  Plano,
  { nome: string; paraQuem: string; mensalCentavos: number; anualCentavos: number; limitePacientesAtivos: number | null; inclui: readonly string[] }
> = {
  essencial: {
    nome: 'Essencial',
    paraQuem: 'Está começando a atender',
    mensalCentavos: 4990,
    anualCentavos: 49900,
    limitePacientesAtivos: LIMITE_PACIENTES_ESSENCIAL,
    inclui: ['Agenda', 'Plano alimentar', ITEM_BIBLIOTECA, 'Exames', 'Financeiro', 'App do paciente'],
  },
  consultorio: {
    nome: 'Consultório',
    paraQuem: 'Tem agenda cheia e quer ganhar tempo',
    mensalCentavos: 8990,
    anualCentavos: 89900,
    limitePacientesAtivos: null,
    inclui: ['Tudo do Essencial', 'Rascunho de plano com IA', 'Resumo do histórico com IA', 'Questionários antes da consulta', 'Site profissional'],
  },
  completo: {
    nome: 'Consultório Completo',
    paraQuem: 'Tem recepção',
    mensalCentavos: 13990,
    anualCentavos: 139900,
    limitePacientesAtivos: null,
    inclui: ['Tudo do Consultório', 'Acesso da recepção', 'Leitura de laudos com IA', 'IA Nutri para o paciente'],
  },
};

/** Plano mínimo de cada recurso pago. Tudo o que não está aqui é livre em todos os planos. */
export const RECURSO_PLANO_MINIMO = {
  ia_rascunho_plano: 'consultorio',
  ia_resumo_historico: 'consultorio',
  questionarios_pre_consulta: 'consultorio',
  site_profissional: 'consultorio',
  recepcao: 'completo',
  ia_leitura_laudos: 'completo',
  ia_nutri_paciente: 'completo',
} as const satisfies Record<string, Plano>;
export type Recurso = keyof typeof RECURSO_PLANO_MINIMO;

export const NOME_DO_RECURSO: Record<Recurso, string> = {
  ia_rascunho_plano: 'Rascunho de plano com IA',
  ia_resumo_historico: 'Resumo do histórico com IA',
  questionarios_pre_consulta: 'Questionários antes da consulta',
  site_profissional: 'Site profissional',
  recepcao: 'Acesso da recepção',
  ia_leitura_laudos: 'Leitura de laudos com IA',
  ia_nutri_paciente: 'IA Nutri para o paciente',
};

/** Um ponto de entrada conferido por `pontos-de-entrada.test.ts`. */
export type EntradaDoPlano = { arquivo: string; recurso: Recurso | 'limite' };

/** 4990 → "R$ 49,90"; 49900 → "R$ 499"; 139900 → "R$ 1.399". */
export function formatarPreco(centavos: number): string {
  const inteiro = centavos % 100 === 0;
  return `R$ ${(centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: inteiro ? 0 : 2, maximumFractionDigits: 2 })}`;
}

// Textos fixos das trilhas da E1-03/E1-04 (nenhuma trilha acrescenta outro)
export const TEXTO_FORA_DO_PLANO_API = 'Este recurso não faz parte do plano do consultório.';
export const TEXTO_IA_NUTRI_INDISPONIVEL = 'A IA Nutri não está disponível no momento.';
export const TEXTO_RECEPCAO_FORA_DO_PLANO = 'O plano do consultório não inclui o acesso da recepção. Fale com a nutricionista responsável.';
export const TEXTO_AGENDAMENTO_ONLINE_INDISPONIVEL = 'Não foi possível concluir o agendamento online. Entre em contato com o consultório.';
