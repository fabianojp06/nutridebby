import Link from 'next/link';
import type { ReactNode } from 'react';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { Aviso } from '@/components/ui/aviso';
import { Botao, classeDoBotao } from '@/components/ui/botao';
import type { TenantContext } from '@/db/tenant';
import { planoEfetivo, podeUsar, type AssinaturaDoTenant } from '@/modules/planos/recursos';
import { primeiroNome } from '@/modules/notificacoes/mensagens';
import { MSG_ENVIO } from '@/modules/questionarios/constantes';
import { dataEHora, opcoesDeEnvio, questionarioDaConsulta } from '@/modules/questionarios/envios';
import { cancelarEnvioAction, enviarQuestionarioAction, reenviarAction } from '../../../pacientes/[id]/anamnese/questionarios/actions';
import { avisoDoQuestionario } from '../../../pacientes/[id]/anamnese/questionarios/avisos';
import { EnviarForm } from '../../../pacientes/[id]/anamnese/questionarios/enviar-form';

const B = MSG_ENVIO.bloco;
const R = MSG_ENVIO.respostas;
export const ID_DO_BLOCO = 'questionario-pre-consulta';

/**
 * Plano 27, Tarefa 3 (RN-539, US-521): o bloco "Questionário pré-consulta" da página da consulta — só na sessão `nutri` (a
 * página já exige `requireNutri`; a recepção do Plano 26 não vê). Só a situação e as datas (sem `auditRead`); "Ver respostas"
 * leva à tela do envio na ficha (lá, auditada). Consulta passada, cancelada ou fora de `agendada`/`confirmada`: sem formulário
 * e sem "Reenviar" (o envio novo sairia sem consulta, fora do bloco); no vencido ou cancelado, o link "Enviar questionário"
 * leva a Anamnese › Questionários (`#enviar`).
 * `aviso`: o código da ação que voltou (`?questionario=`).
 */
export async function QuestionarioDaConsulta({ ctx, fuso, assinatura, consultaId, paciente, aviso }: { ctx: TenantContext; fuso: string; assinatura: AssinaturaDoTenant; consultaId: string; paciente: string; aviso: unknown }) {
  // Planos e Cobrança (E1-03): sem o recurso, o convite no lugar do bloco (nada de questionário é lido)
  if (!podeUsar(assinatura, 'questionarios_pre_consulta')) return <RecursoBloqueado recurso="questionarios_pre_consulta" planoAtual={planoEfetivo(assinatura)} />;
  const b = await questionarioDaConsulta(ctx, consultaId);
  if (!b) return null;
  const opcoes = b.podeEnviar ? await opcoesDeEnvio(ctx, b.consulta.patientId) : null;
  const mensagem = avisoDoQuestionario(aviso, primeiroNome(paciente));
  const pid = b.consulta.patientId;
  const respostas = (envioId: string) => `/painel/pacientes/${pid}/anamnese/questionarios/${envioId}`;
  const data = (d: Date) => dataEHora(d, fuso).data;
  let corpo: ReactNode;
  if (b.envio?.situacao === 'enviado') {
    corpo = (
      <>
        <p>{B.aguardando(data(b.envio.enviadoEm))}</p>
        {b.soLeitura ? (
          <p>{MSG_ENVIO.bloqueado}</p>
        ) : (
          <form action={cancelarEnvioAction.bind(null, pid, b.envio.id, consultaId)}>
            <ConfirmarBotao mensagem={R.confirmarCancelar} className={classeDoBotao('secundario')}>{R.cancelar}</ConfirmarBotao>
          </form>
        )}
      </>
    );
  } else if (b.envio?.situacao === 'respondido') {
    corpo = (
      <>
        <p>{B.respondido(data(b.envio.respondidoEm ?? b.envio.enviadoEm))}</p>
        <p><Link href={respostas(b.envio.id)} prefetch={false} className="text-link underline">{B.verRespostas}</Link></p>
      </>
    );
  } else if (b.daRemarcada) {
    corpo = (
      <>
        <p>{B.respondidoParaConsulta(data(b.daRemarcada.consultaInicio))}</p>
        <p><Link href={respostas(b.daRemarcada.id)} prefetch={false} className="text-link underline">{B.verRespostas}</Link></p>
      </>
    );
  } else if (b.envio) {
    corpo = (
      <>
        <p>{b.envio.situacao === 'expirado' ? B.vencido : B.cancelado}</p>
        {b.podeReenviar ? (
          <form action={reenviarAction.bind(null, pid, b.envio.id, consultaId)}>
            <Botao variante="secundario">{R.reenviar}</Botao>
          </form>
        ) : b.impedimento ? (
          <p>{b.impedimento}</p>
        ) : (
          // consulta passada ou cancelada: o reenvio sairia sem consulta, fora deste bloco — o envio novo é pela ficha
          <p><Link href={`/painel/pacientes/${pid}/anamnese/questionarios#enviar`} className="text-link underline">{MSG_ENVIO.enviarTitulo}</Link></p>
        )}
      </>
    );
  } else {
    corpo = (
      <>
        <p>{B.nenhum}</p>
        {opcoes && (opcoes.aviso ? <p>{opcoes.aviso}</p> : <EnviarForm acao={enviarQuestionarioAction.bind(null, pid, consultaId)} modelos={opcoes.modelos} selecionado={opcoes.selecionado} consultas={null} prefixo="questionario" />)}
        {b.consultaAberta && b.impedimento && <p>{b.impedimento}</p>}
      </>
    );
  }
  return (
    <section aria-labelledby={ID_DO_BLOCO} className="space-y-2">
      <h2 id={ID_DO_BLOCO} tabIndex={-1} className="text-lg font-semibold">{B.titulo}</h2>
      {mensagem && <Aviso tipo={mensagem.tipo}>{mensagem.texto}</Aviso>}
      {corpo}
    </section>
  );
}
