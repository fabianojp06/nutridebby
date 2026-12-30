import type { TipoDeAviso } from '@/db/schema/assinatura';
import type { Forma } from '@/modules/cobranca/regras/periodo';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';

/**
 * Planos e Cobrança, Entrega 2 (E2-07): o que seria eliminado de uma conta encerrada, só contagens (nenhum dado pessoal).
 * `inventarioDoConsultorio` (`src/modules/assinatura/inventario.ts`, Task 8) devolve este tipo.
 */
export type Inventario = { pacientes: number; consultas: number; arquivos: number; bytes: number; lancamentos: number };

/** Toda mensagem que o sistema envia. `link` pode conter token: por isso o job inteiro vai cifrado. */
export type EmailMessage =
  | { tipo: 'convite_nutri'; para: string; nome: string; link: string }
  | { tipo: 'redefinir_senha'; para: string; link: string }
  | { tipo: 'alerta_disco'; para: string; percentual: number; painelUrl: string }
  | { tipo: 'alerta_backup'; para: string; detalhe: string; painelUrl: string }
  | { tipo: 'convite_paciente'; para: string; nome: string; nutri: string; link: string; contaExistente: boolean }
  | { tipo: 'exclusao_atendida'; para: string; nome: string; nutri: string; anonimizarApos: string }
  /** `titular`: pedida pelo paciente no portal (US-046) — o link abre o portal, não o painel. */
  | { tipo: 'exportacao_pronta'; para: string; link: string; titular?: boolean }
  /** US-046 / D17: o titular pediu a exclusão pelo portal; `prazo` = dd/mm/aaaa (15 dias no fuso do tenant). */
  | { tipo: 'pedido_exclusao_registrado'; para: string; nutri: string; prazo: string }
  /** US-025: a nutricionista publicou um plano novo; `link` = /p/plano. Sem dado de saúde. */
  | { tipo: 'plano_novo'; para: string; link: string }
  /** US-145 / RN-152: documento novo no portal; sem tipo de documento, item ou produto. `nome` = primeiro nome. */
  | { tipo: 'documento_novo'; para: string; nome: string; consultorio: string; link: string }
  /** RN-158 / D3 b: paciente sem conta — o link de uso único (pede um código no e-mail para abrir). */
  | { tipo: 'documento_link'; para: string; nome: string; consultorio: string; link: string }
  /** US-149 / D11: documento cancelado — e-mail neutro (nem o tipo do documento, nem o motivo); link do portal ou de uso único. */
  | { tipo: 'documento_atualizado'; para: string; nome: string; consultorio: string; link: string }
  /** RN-158 / D3 b: código de 6 dígitos para abrir o documento pelo link (neutro: sem tipo nem conteúdo do documento). */
  | { tipo: 'codigo_documento'; para: string; codigo: string; consultorio: string }
  /** RN-16: código de 6 dígitos da página pública (o job da fila `email` vai cifrado, como todos). */
  | { tipo: 'codigo_agendamento'; para: string; nutri: string; codigo: string }
  | {
      tipo: 'consulta';
      /** `resposta_remarcar`: o paciente respondeu "2" no WhatsApp (US-035) — e-mail novo com o link para remarcar. */
      evento: 'lembrete_24h' | 'lembrete_2h' | 'consulta_marcada' | 'consulta_cancelada' | 'resposta_remarcar';
      para: string;
      nome: string;
      nutri: string;
      /** "sex., 16/10/2026 às 14:00 (horário de Brasília)" */
      quando: string;
      hora: string;
      modalidade: 'presencial' | 'online';
      /** Endereço (presencial) ou link da chamada (online). */
      local: string | null;
      /** Link assinado da consulta (D20); nulo no cancelamento. Não passa pela fila: é renderizado no envio. */
      link: string | null;
      /** Só em `resposta_remarcar`: antecedência mínima do consultório para cancelar/remarcar pelo link (RN-04). */
      prazoH?: number;
    }
  | {
      tipo: 'aviso_agenda';
      para: string;
      /** Plano 23 (§6.2): `pedido` (novo pedido de consulta, link da fila Solicitações) e `pedido_desistido` (o paciente o retirou). */
      evento: 'marcada' | 'remarcada' | 'cancelada' | 'pedido_remarcacao' | 'novo_paciente_publico' | 'pedido' | 'pedido_desistido';
      paciente: string;
      /** "sex., 16/10/2026 às 09:00 (horário de Brasília)" */
      quando: string;
      link: string;
    }
  /**
   * Fechamento do Plano 05 (US-018): o pedido de exclusão atendido cancelou as consultas futuras do paciente (sem aviso a
   * ele). `paciente` = primeiro nome; sem dado de saúde.
   */
  | { tipo: 'exclusao_consultas_canceladas'; para: string; paciente: string; quantidade: number }
  /** D18: o celular saiu de "Aparelhos conectados" (não foi pelo painel); `link` = /painel/whatsapp. */
  | { tipo: 'whatsapp_desconectado'; para: string; link: string }
  /** US-036: 80% (ou mais) da cota de WhatsApp do mês, uma vez por mês; `link` = /painel/whatsapp. */
  | { tipo: 'cota_whatsapp'; para: string; usadas: number; cota: number; link: string }
  /** P09-02 (b): o admin (ou o comando no servidor) reiniciou o 2FA da conta; sem link (aviso de segurança). */
  | { tipo: 'aviso_2fa_reiniciado'; para: string }
  /** Plano 11 (US-102): 80% da cota de IA do mês, uma vez por mês; `link` = /painel/configuracoes. Sem valores em US$. */
  | { tipo: 'cota_ia'; para: string; link: string }
  /**
   * Plano 15 (US-176, DP-7): os pacientes usaram 80% da cota da IA Nutri do mês (escopo `paciente`), uma vez por mês, à
   * equipe; `link` = /painel/configuracoes. Sem nome de paciente, texto de conversa nem valores em US$.
   */
  | { tipo: 'cota_ia_nutri'; para: string; link: string }
  /** Plano 11 (RN-105): aos admins — credencial do provedor inválida (1 por hora) ou teto/limite de gasto atingido (1 por mês). */
  | { tipo: 'alerta_ia'; para: string; motivo: 'credencial' | 'teto' | 'risco_ia_nutri'; painelUrl: string }
  /** Plano 14A (US-105, US-107): o pedido de autorização de IA — `link` = /autorizacao-ia/<token> (sem login, 7 dias). Sem dado de saúde. */
  | { tipo: 'autorizacao_ia'; para: string; consultorio: string; link: string }
  /**
   * Plano 14A (US-106 a US-108): a confirmação, com o resumo do que foi autorizado e o link de RETIRADA (não vence, D11). `destino` = o rótulo.
   * Plano 14B (F2): `usos` = os usos da versão gravada; opcional porque o job que já estava na fila no deploy não o tem (só leitura).
   */
  | { tipo: 'autorizacao_ia_confirmada'; para: string; consultorio: string; destino: string; versao: string; usos?: string[]; link: string }
  /**
   * Plano 12 (RN-168, D16 = a): exames novos enviados por pacientes, às nutricionistas do tenant (no máximo 1 a cada 6 h);
   * `pendentesAntigos` = há envio aguardando há mais de 30 dias (US-165). Sem nome de paciente, de exame nem arquivo (C-05).
   */
  | { tipo: 'exames_recebidos'; para: string; link: string; pendentesAntigos: boolean }
  /**
   * Plano 15 (D10 = a, DP-6, RNF-166): pergunta com sinal de risco na fila "Dúvidas da IA Nutri" (Plano 25), às nutricionistas do
   * tenant (no máximo 1 a cada 15 min); `link` = /painel/duvidas. Genérico: sem nome de paciente, texto nem categoria (C-05).
   */
  | { tipo: 'risco_ia_nutri'; para: string; link: string }
  /**
   * Plano 26 (RN-499, §6.2): o convite da recepção — `link` = /convite/<token> (72 h, uso único). `nome` = o nome da pessoa
   * convidada; `nutricionista` = o nome de quem convidou; `consultorio` = o nome de exibição. Sem dado de paciente.
   */
  | { tipo: 'convite_recepcao'; para: string; nome: string; nutricionista: string; consultorio: string; link: string }
  /**
   * Plano 25 (RN-457, CS-440): mensagem nova da nutricionista no app, 30 min depois do push (agrupado). `nome` = primeiro
   * nome do paciente; `nutri` = nome profissional do consultório; `link` = /p/mensagens do consultório. Nunca o texto nem o anexo.
   */
  | { tipo: 'chat_mensagem'; para: string; nome: string; nutri: string; link: string }
  /**
   * Plano 25 (RN-458, CS-440): mensagens novas de pacientes, às nutricionistas do tenant (no máximo 1 a cada 2 h, no horário
   * de mensagens); `link` = /painel/mensagens?filtro=nao-lidas. Sem nome de paciente nem texto.
   */
  | { tipo: 'aviso_mensagens_nutri'; para: string; link: string }
  /**
   * Plano 23 (RN-428, AG-D23): o pedido de consulta do paciente foi recusado ou venceu. `quando` com o fuso; `link` = "Escolha
   * outro horário" (o portal ou a página pública ligada) ou nulo. Nunca o motivo da recusa (só a nutricionista vê).
   */
  | { tipo: 'pedido_nao_confirmado'; para: string; quando: string; link: string | null }
  /**
   * Plano 23 (RN-426, AG-D42): "Recebemos seu pedido de consulta", o mesmo para paciente e pessoa nova, depois do código;
   * `linkDesistir` = /n/<slug>/pedido/<token> só na pessoa nova (o token do próprio pedido), nulo no paciente.
   */
  | { tipo: 'pedido_recebido'; para: string; quando: string; linkDesistir: string | null }
  /**
   * Plano 23 (RN-428, AG-D23): o pedido da pessoa nova foi recusado ou venceu. `link` = a página pública (/n/<slug>) só
   * ligada; senão nulo. Nunca motivo (a recusa da pessoa nova nem tem campo de motivo).
   */
  | { tipo: 'pedido_nao_confirmado_publico'; para: string; quando: string; link: string | null }
  /**
   * Plano 23 (RN-432, RN-434, AG-D35): a mensagem de aniversário — `nome` = primeiro nome (o social, quando houver);
   * `nutricionista` = o nome profissional, ou o de exibição; `link` = a página de saída (/aniversario/sair/<token>) e
   * `umClique` = a rota do List-Unsubscribe (RFC 8058). Texto fixo, sem dado de saúde.
   */
  | { tipo: 'aniversario'; para: string; nome: string; nutricionista: string; link: string; umClique: string }
  /**
   * Plano 27 (RN-526, §6.2): o questionário pré-consulta — `link` = /questionario/<token> (sem login, RN-527). `nome` = primeiro
   * nome; `consulta` e `validoAte` = data e hora no fuso do consultório (consulta nula: envio sem consulta). Neutro: nem o nome do
   * modelo, nem as perguntas (CS-521, RN-551).
   */
  | { tipo: 'questionario_link'; para: string; nome: string; consultorio: string; consulta: { data: string; hora: string } | null; validoAte: { data: string; hora: string }; link: string }
  /**
   * Plano 29 (RN-619, §6.2): o Google recusou o acesso ou a agenda foi apagada — às nutricionistas do consultório, no máximo um
   * a cada 24 h; `link` = /painel/configuracoes/google-agenda. Genérico: sem e-mail Google, sem nome de paciente, sem motivo.
   */
  | { tipo: 'google_agenda_reconectar'; para: string; link: string }
  /**
   * PD-135 (RN-NPS-09): a pesquisa de satisfação no app — `nome` = primeiro nome; `consultorio` = nome de exibição; `link` =
   * /p/pesquisa do consultório (`?v=`). Neutro: nem nota, nem consulta, nem dado de saúde.
   */
  | { tipo: 'nps_pesquisa'; para: string; nome: string; consultorio: string; link: string }
  /**
   * Planos e Cobrança, Entrega 2 (E2-02/E2-03): o aviso do ciclo à nutricionista (um por tipo e ciclo, `assinatura_avisos`).
   * `consultorio` = nome de exibição; `ate` = dd/mm/aaaa do prazo do estado; `link` = Plano e cobrança ou a exportação
   * completa; sem `link` (o `encerrada_0`: a conta encerrada não abre página nenhuma, E2-09), o e-mail vai sem botão. Os
   * textos ficam em `MSG_ASSINATURA` (`src/modules/assinatura/textos.ts`). Sem dado de paciente.
   */
  | { tipo: 'assinatura_aviso'; para: string; aviso: TipoDeAviso; consultorio: string; ate: string; link?: string }
  /**
   * E2-04: o resumo diário aos admins, montado do que o motor gravou (`assinatura_historico`). Só o nome do consultório e o
   * estado; `data` = dd/mm/aaaa em Brasília.
   */
  | {
      tipo: 'resumo_assinaturas';
      para: string;
      data: string;
      modo: 'so_avisa' | 'bloqueio';
      mudaram: { nome: string; de: EstadoAssinatura; para: EstadoAssinatura }[];
      seguradas: { nome: string; para: EstadoAssinatura }[];
      aguardandoEliminacao: { nome: string }[];
      falhas: { nome: string }[];
      /** E3 (Task 10 preenche): quem pagou no dia anterior em Brasília; `valor` e `forma` já formatados. Vazia: a seção some. */
      pagaram: { nome: string; valor: string; forma: string }[];
      /** E3 (Task 10 preenche): só o nome do consultório e o motivo (textos de `MSG_COBRANCA.resumo`). Vazia: a seção some. */
      falhasDaCobranca: { nome: string; motivo: string }[];
      painelUrl: string;
    }
  /** E2-07: a conta encerrada, aos admins, com o inventário (só contagens); `link` = /admin/contas/<id>. Nada foi apagado. */
  | { tipo: 'eliminacao_pendente'; para: string; consultorio: string; inventario: Inventario; link: string }
  /** E2-06: a exportação completa do consultório ficou pronta; `link` = /conta/exportacao-completa; `validoAte` = dd/mm/aaaa. */
  | { tipo: 'exportacao_consultorio_pronta'; para: string; link: string; validoAte: string }
  /**
   * Planos e Cobrança, Entrega 3 (Task 4: todos os e-mails da entrega nascem aqui). À nutricionista; `consultorio` = nome de
   * exibição; `valor` já formatado ("R$ 49,90"); datas em dd/mm/aaaa (Brasília); `link` = APP_URL + /conta/pagamento. Os
   * textos ficam em `MSG_COBRANCA.emails` (`src/modules/cobranca/textos.ts`). Nenhum dado de paciente nem do Asaas (sem
   * CPF/CNPJ, sem id de cobrança).
   */
  | { tipo: 'cobranca_gerada'; para: string; consultorio: string; valor: string; vencimento: string; forma: Forma; link: string }
  | { tipo: 'pagamento_confirmado'; para: string; consultorio: string; valor: string; periodoAte: string; link: string }
  | { tipo: 'cobranca_estornada'; para: string; consultorio: string; valor: string }
  /** (rev. 12) `motivo` = o que ajustar (frase de `MSG_COBRANCA`); `ate` = o prazo para ajustar (o fim do período). */
  | { tipo: 'troca_nao_aplicada'; para: string; consultorio: string; plano: string; motivo: string; ate: string }
  | { tipo: 'renovacao_cancelada'; para: string; consultorio: string; ate: string };

/** Payload do job `email` no pg-boss: nada legível além do tenant (RN-15). */
export type EmailJobData = { tenantId: string | null; selado: string };

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
  /** Plano 23 (RN-434): cabeçalhos do e-mail (List-Unsubscribe e List-Unsubscribe-Post), só no aniversário. */
  headers?: Record<string, string>;
};
