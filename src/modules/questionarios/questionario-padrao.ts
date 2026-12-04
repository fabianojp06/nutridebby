import type { ModeloSchema, Pergunta } from '@/modules/pacientes/anamnese-tipos';
import { NOME_QUESTIONARIO_PADRAO } from './constantes';

/** Spec §6.3 (QP-D3): a abertura do questionário padrão. */
export const INTRODUCAO_PADRAO = 'Estas perguntas ajudam a aproveitar melhor o tempo da consulta. Responda com calma; se não souber alguma, deixe em branco.';

/**
 * RN-522 (spec §6.3): o "Questionário pré-consulta" que o consultório ganha na primeira leitura da lista. Texto nosso,
 * as 12 perguntas na ordem da spec; só a primeira é obrigatória. Puro (sem import de servidor).
 */
export function questionarioPadrao(): { nome: string; schema: ModeloSchema } {
  const p = (tipo: Pergunta['tipo'], rotulo: string, extra: Partial<Pergunta> = {}): Pergunta => ({ id: crypto.randomUUID(), tipo, rotulo, obrigatoria: false, ...extra });
  return {
    nome: NOME_QUESTIONARIO_PADRAO,
    schema: {
      introducao: INTRODUCAO_PADRAO,
      perguntas: [
        p('texto_longo', 'Qual é o principal motivo da consulta?', { obrigatoria: true }),
        p('texto_longo', 'Você tem algum problema de saúde diagnosticado? Qual?'),
        p('texto_longo', 'Usa algum medicamento, vitamina ou suplemento? Quais?'),
        p('texto_curto', 'Tem alergia ou intolerância a algum alimento?'),
        p('numero', 'Quantas refeições você faz por dia, em média?'),
        p('numero', 'Quantos copos de água bebe por dia, em média?', { unidade: 'copos' }),
        p('sim_nao', 'Pratica atividade física?'),
        p('texto_curto', 'Se pratica, qual e quantas vezes por semana?'),
        p('escolha_unica', 'Com que frequência seu intestino funciona?', { opcoes: ['Todos os dias', 'A cada 2 ou 3 dias', 'Menos de 3 vezes por semana', 'Não sei'] }),
        p('numero', 'Quantas horas dorme por noite, em média?', { unidade: 'horas' }),
        p('texto_longo', 'Há alimentos que você não come ou não gosta? Quais?'),
        p('texto_longo', 'Quer contar mais alguma coisa à sua nutricionista?'),
      ],
    },
  };
}
