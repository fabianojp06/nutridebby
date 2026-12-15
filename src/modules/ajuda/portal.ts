import { NOME_IA_NUTRI } from '@/modules/ia/nutri-paciente/constantes';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';
import type { ProgressoGuia } from '@/modules/plataforma/preferencias-tipos';
import { MSG_MURAL } from '@/modules/portal/mural-regras';
import type { Guia } from './conteudo';

/**
 * Plano 16 (RN-212, US-199): o manual guiado do portal, no modelo do painel (P08-10). Fora de GUIAS: aqueles casam por rota
 * do painel; este só abre em Hoje. Texto RASCUNHO até a Debby revisar (G-D10 ★). Sobe a versão quando o texto mudar de
 * verdade (o aviso volta uma vez, com `avisoDoGuia`). Versão 2 (Plano 15, ★ DO-6 ajustada à DO-1 = não): a IA Nutri vai ao
 * ar ligada pela nutricionista e o guia muda para todos — mural, privacidade e "Onde fica cada coisa" (emendas à spec G,
 * C-191, C-192, C-197, RN-193, RN-194, RN-209; os textos já dizem "quando liberada"). Versão 3 (Plano 17, Tarefa 6): os
 * lembretes de rotina em "Perguntas comuns" (com a ressalva "se a sua nutricionista configurou": o guia é o mesmo para
 * todos); o tour não muda. A subida mostra "O manual do app foi atualizado" uma vez a quem já viu a versão 2.
 * Plano 22: versão 4 (T6, EP-D52) — Exames também mostra os resultados que a nutricionista liberar no app ("Mostrar no app",
 * US-375); o menu passa a ter "Exames" com eles, mesmo sem o recebimento ligado. O tour não muda.
 * Versão 5 (Plano 23, T12): o local na marcação, o pedido que espera a confirmação da nutricionista (com a ressalva "se a
 * sua nutricionista confirma os pedidos") e a mensagem de aniversário em Eu; o tour não muda. Texto ao paciente: vai
 * também ao pacote do advogado (E-09).
 * Versão 6 (Plano 25, T7): "Mensagens" no passo da faixa ("quando o consultório liberar": o link só aparece com a conversa
 * liberada ou com recado) e a pergunta da urgência em "Perguntas comuns" (§6.2 "Portal: ajuda", sem prometer prazo de leitura,
 * CH-D73).
 * Versão 7 (Plano 22, T11, EP-D52): "Compartilhar" o PDF assinado em Eu › Meus documentos (US-380), em "Perguntas comuns", com o
 * aviso de dado de saúde; o tour não muda.
 * Versão 8 (Plano 25, PR 3; CH-D55: a do PR 2 + 1): "Enviar foto" e os recados do consultório em "Perguntas comuns"; o tour não muda.
 * Versão 10 (Proposta B, tela Hoje; +1 sobre a 9 da main): Hoje ganhou cabeçalho com a data e a saudação, o cartão de progresso do dia,
 * os atalhos Refeições e Metas e a barra de seções embaixo; o passo "Seu acompanhamento" e o resumo deixam de dizer "no topo".
 * Versão 11 (Proposta B, PR 3; +1 sobre a 10 da main): a barra de seções embaixo também em Jornada, Plano, Exames e Eu, que perdem a faixa
 * colorida (cabeçalho com o nome da parte e do consultório); o ícone de mensagens fica no canto do cabeçalho de cada parte. O passo
 * "Seu acompanhamento" diz isso; os alvos do tour não mudam.
 * Versão 12 (PD-135, +1 sobre a 11 da main): a pesquisa de satisfação em "Perguntas comuns" (com a ressalva "se o consultório
 * usa": o guia é o mesmo para todos), dizendo que a resposta é vista pela nutricionista; o tour não muda.
 */
export const GUIA_PORTAL: Guia = {
  id: 'portal-novidades',
  versao: 12,
  padrao: /^\/p\/inicio$/,
  titulo: 'Como usar o app',
  ajuda: {
    resumo: 'O app do seu acompanhamento tem cinco partes, na barra de navegação: Hoje, Jornada, Plano, Exames e Eu.',
    secoes: [
      {
        titulo: 'Onde fica cada coisa',
        itens: [
          'Hoje: o que importa no dia — a próxima refeição, o que você registrou, os comentários da sua nutricionista e os avisos do consultório. O diário completo fica em "Ver todo o diário".',
          // RN-203/RN-214: igual para todos e sem a palavra "peso" (quem tem o peso oculto não pode ler aqui que ele existe)
          'Jornada: suas consultas, as medidas e as orientações de cada atendimento, "Todas as medidas" e "Minhas consultas".',
          // Plano 19 (RN-247 c): a página Plano abre no dia de hoje; os outros dias ficam em "Ver outros dias"
          `Plano: as refeições de hoje (as dos outros dias em "Ver outros dias"), o PDF, a lista de compras, os conteúdos e, quando liberada, a ${NOME_IA_NUTRI}.`,
          // Plano 22 (T6): os resultados liberados pela nutricionista ("Mostrar no app")
          'Exames: enviar um exame (quando o consultório recebe exames pelo app), acompanhar os que você enviou e ver os resultados que a sua nutricionista liberar.',
          'Eu: sua conta, documentos, notificações, privacidade, a mensagem de aniversário, este manual e o Sair.',
        ],
      },
      {
        titulo: 'Perguntas comuns',
        itens: [
          // Plano 15 (D34): a mesma redação do rodapé do mural (um lugar só)
          MSG_MURAL.rodape,
          '"Comi assim" registra a refeição no seu diário, sem escrever. Você tem 10 segundos para desfazer.',
          'Sem internet, o app mostra a última versão do seu plano.',
          // Plano 14A (desvio 11) e Plano 15 (§7.8): dois pedidos separados — a autorização dos exames e o consentimento da IA Nutri
          `Se o seu consultório usar IA, você pode receber dois pedidos separados: um para os exames (em Eu › Privacidade) e outro para a ${NOME_IA_NUTRI} (em Plano). Cada um é opcional. Recusar ou retirar não muda nada no seu atendimento.`,
          // Plano 17: depende da nutricionista ter configurado (o guia é o mesmo para todos os pacientes)
          'Se a sua nutricionista configurou lembretes, eles ficam em Eu › Lembretes, e você pode desligar qualquer um.',
          // Plano 19 (RN-252, RN-253): depende da nutricionista ter ligado (o guia é o mesmo para todos os pacientes)
          'Quando a sua nutricionista ligar listas de substituição, receitas ou materiais ao seu plano, eles ficam em Plano, em "Ligado ao seu plano".',
          // Plano 25, PR 3 (versão 6): a foto do paciente e os recados, com os rótulos da tela. PROVISÓRIO — texto sem revisão da
          // Debby nem do guardião (o guardião não deixou texto pronto em .sessoes/plano25-ajuda-pr3.md).
          `Quando a conversa estiver liberada, em Mensagens você pode tocar em "${MSG_PORTAL_MENSAGENS.enviarFoto}" para mandar uma foto à sua nutricionista. Os recados do consultório também chegam em Mensagens, marcados como "Recado do consultório".`,
          // Plano 25 (§6.2 "Portal: ajuda"): o canal não é para urgências e a conversa fica no prontuário
          `${MSG_PORTAL_MENSAGENS.ajuda.pergunta} ${MSG_PORTAL_MENSAGENS.ajuda.resposta}`,
          // Plano 23 (US-403, US-408): depende do consultório (a confirmação dos pedidos é uma chave da nutricionista)
          'Se o consultório atende em mais de um local, escolha onde você quer ser atendido ao agendar. Se a sua nutricionista confirma os pedidos, a consulta fica "Aguardando confirmação da nutricionista" até ela responder, e a resposta chega por e-mail. Antes disso, você pode tocar em "Desistir do pedido".',
          // Plano 23 (US-414)
          'Em Eu, você autoriza ou retira a mensagem de aniversário da sua nutricionista quando quiser.',
          // Plano 22 (T11, US-380): o paciente compartilha pelo aparelho, com quem ele escolher (a plataforma não envia)
          // PD-135 (RN-NPS-05 a RN-NPS-08): depende do consultório ligar a pesquisa (o guia é o mesmo para todos os pacientes)
          'Se o seu consultório usa a pesquisa de satisfação, um dia depois da consulta aparece em Hoje o cartão "Pesquisa de satisfação": uma nota de 0 a 10 e, se quiser, o motivo. A resposta é vista pela sua nutricionista, com o seu nome, e não é publicada. Se preferir, toque em "Agora não".',
          'Quando a sua nutricionista emitir um documento assinado, ele fica em Eu › Meus documentos. Para mandá-lo à farmácia, ao laboratório ou a quem você escolher, toque em "Preparar para compartilhar" e depois em "Compartilhar". O PDF tem dados da sua saúde: envie só a quem você quiser que veja.',
        ],
      },
    ],
  },
  passos: [
    {
      alvo: 'faixa',
      titulo: 'Seu acompanhamento',
      texto:
        'No topo de Hoje ficam a data, a saudação e o nome do consultório; as outras partes abrem com o nome da parte e do consultório. A barra de baixo, sempre à vista, leva de uma parte do app a outra. Um cartão com o resumo da sua jornada leva à Jornada. Quando o consultório liberar, o ícone de mensagens, no canto do cabeçalho de cada parte do app, abre a conversa com a sua nutricionista e os recados do consultório.',
    },
    { alvo: 'mural', titulo: 'Hoje', texto: 'Aqui aparecem a próxima refeição, o que você registrou, os comentários da sua nutricionista e os avisos do consultório.' },
    // o alvo só existe com uma refeição na janela de 90 min: o texto não depende de haver uma na tela (sem alvo, o passo aparece centralizado)
    { alvo: 'respostas', titulo: 'Responder à refeição', texto: 'Quando uma refeição estiver perto do horário, ela aparece em Hoje. Toque em "Comi assim" para registrar no diário sem escrever. Se comeu outra coisa, abra a refeição e toque em "Comi outra coisa".' },
    { alvo: 'acoes', titulo: 'Atalhos', texto: 'Aqui: foto da refeição, enviar exame e agendar consulta.' },
    { alvo: 'secao-eu', titulo: 'Eu', texto: 'Sua conta, documentos, notificações, privacidade, este passeio e o Sair ficam em Eu.' },
  ],
};

/**
 * US-199. G-D17 = a (R7): `boasVindas` para quem não tem acesso ao app antes de hoje (`jaUsavaOApp`); `pergunta` para quem já
 * usava. Plano 15 (§7.8): `atualizado` para quem já viu uma versão anterior do guia (novo, à Debby).
 */
export const AVISO_PORTAL = {
  pergunta: 'O app mudou. Quer ver onde ficou cada coisa?',
  boasVindas: 'Boas-vindas ao app do seu acompanhamento. Quer ver como funciona?',
  atualizado: 'O manual do app foi atualizado. Quer ver o que há de novo?',
  ver: 'Ver como funciona',
  agoraNao: 'Agora não',
  reverTour: 'Ver o tour de novo',
  comoUsar: 'Como usar o app',
} as const;

/**
 * §7.8 (Plano 15): quem já viu uma versão ANTERIOR do guia recebe "atualizado" (em qualquer consultório: as frases do mural,
 * da privacidade e de "Onde fica cada coisa" mudaram para todos); "O app mudou" só para quem já usava o app e nunca viu o
 * guia (Plano 16, G-D17). `v` = a versão vista, o mesmo campo que `precisaDoGuia` lê.
 */
export function avisoDoGuia(progresso: ProgressoGuia, jaUsava: boolean, guia: { id: string; versao: number } = GUIA_PORTAL): string {
  const visto = progresso[guia.id]?.v ?? 0;
  if (visto > 0 && visto < guia.versao) return AVISO_PORTAL.atualizado;
  return jaUsava ? AVISO_PORTAL.pergunta : AVISO_PORTAL.boasVindas;
}
