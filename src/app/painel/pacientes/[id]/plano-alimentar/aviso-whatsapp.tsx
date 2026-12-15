import type { PatientRow } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { formatarQuando } from '@/modules/agenda/fuso';
import { MSG_AVISO_PLANO_WHATSAPP } from '@/modules/notificacoes/aviso-plano';
import { situacaoDaNotificacao } from '@/modules/notificacoes/tipos';
import { provedorDoApp } from '@/modules/notificacoes/whatsapp/conexao';
import { situacaoDoAvisoDoPlano, type TenantDoAviso } from '@/modules/plano-alimentar/aviso-whatsapp';
import { avisarPorWhatsappAction } from './actions';
import { BotaoAvisarWhatsapp } from './botao-avisar-whatsapp';

const M = MSG_AVISO_PLANO_WHATSAPP;

/**
 * PD-134, proposta 1, Opção A: "Avisar o paciente por WhatsApp" na tela do plano PUBLICADO (a página só chama com o plano
 * publicado e o paciente não bloqueado). Mostra a prévia do texto (sem dado de saúde: só o consultório, o primeiro nome e o
 * link do app), o botão — desabilitado com o motivo quando falta telefone, autorização, conexão, cota ou acesso ao app, ou
 * dentro do limite de 6 h — e a situação do último aviso deste plano.
 */
export async function SecaoAvisoWhatsapp({ ctx, tenant, paciente, planId, ligado = provedorDoApp() !== null }: { ctx: TenantContext; tenant: TenantDoAviso; paciente: PatientRow; planId: string; ligado?: boolean }) {
  const s = await situacaoDoAvisoDoPlano(ctx, tenant, paciente, planId, { ligado });
  if (!s) return null;
  const bloqueio = s.motivo ? M.motivos[s.motivo] : s.proximoEm ? M.limite(formatarQuando(s.proximoEm, tenant.fuso)) : null;
  return (
    <section aria-labelledby="aviso-whatsapp-titulo" className="space-y-3 rounded-2xl border border-linha bg-cartao p-4">
      <h3 id="aviso-whatsapp-titulo" className="font-semibold">{M.titulo}</h3>
      <p className="text-sm text-suave">{M.explicacao}</p>
      <figure className="space-y-1">
        <figcaption className="text-sm text-suave">{M.previa}</figcaption>
        <blockquote className="rounded-xl border border-campo bg-fundo p-3 text-sm text-texto wrap-break-word">{s.previa}</blockquote>
      </figure>
      <BotaoAvisarWhatsapp acao={avisarPorWhatsappAction.bind(null, paciente.id, planId)} bloqueio={bloqueio} />
      {s.ultimo && <p className="text-sm text-suave">{M.ultimo(situacaoDaNotificacao(s.ultimo, tenant.fuso))}</p>}
    </section>
  );
}
