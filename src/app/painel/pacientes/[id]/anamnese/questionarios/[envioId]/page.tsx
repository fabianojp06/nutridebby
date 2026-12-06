import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { Aviso } from '@/components/ui/aviso';
import { Botao, BotaoLink, classeDoBotao } from '@/components/ui/botao';
import { Selo } from '@/components/ui/selo';
import { ListaDeRespostas } from '@/components/questionario/texto-da-resposta';
import { formatarData } from '@/modules/pacientes/datas';
import { primeiroNome } from '@/modules/notificacoes/mensagens';
import { impedimentoDoPaciente, MSG_ENVIO as M } from '@/modules/questionarios/constantes';
import { abrirEnvio, dataEHora } from '@/modules/questionarios/envios';
import { NavAnamnese } from '../../nav-anamnese';
import { carregarProntuario } from '../../../prontuario';
import { cancelarEnvioAction, reenviarAction } from '../actions';
import { avisoDoQuestionario, situacaoNaLista } from '../avisos';

export const dynamic = 'force-dynamic';

const R = M.respostas;

/**
 * Plano 27, Tarefa 3 (US-525, RN-525, RN-530; spec §7): o envio aberto na ficha — cabeçalho com a situação, a origem e as
 * datas; as respostas em `dl` (texto livre com `whitespace-pre-line wrap-break-word`) e o aviso fixo de imutabilidade
 * (RN-529); "Copiar para uma anamnese" no respondido ainda não copiado (T6, RN-531) e, depois, "Copiado para a anamnese de
 * {data}" com o link; "Cancelar envio" (com confirmação) no aguardando, com a dica do e-mail corrigido (RN-525); "Reenviar" no
 * cancelado e no vencido. A abertura grava um `auditRead` com o id (`abrirEnvio`).
 */
export default async function EnvioDoQuestionarioPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/anamnese/questionarios/[envioId]'>) {
  const { id, envioId } = await params;
  const sp = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const e = await abrirEnvio(ctx, paciente.id, envioId);
  if (!e) notFound();
  const aviso = avisoDoQuestionario(sp.ok ?? sp.erro, primeiroNome(paciente.nomeSocial ?? paciente.nome));
  const enviado = dataEHora(e.enviadoEm, tenant.fuso);
  const consulta = e.consultaInicio ? dataEHora(e.consultaInicio, tenant.fuso) : null;
  const respondido = e.respondidoEm ? dataEHora(e.respondidoEm, tenant.fuso) : null;
  const impedimento = impedimentoDoPaciente(paciente);
  const soLeitura = paciente.status === 'bloqueado' || !!paciente.anonimizadoEm;
  return (
    <div className="space-y-6">
      <NavAnamnese patientId={paciente.id} atual="questionarios" />
      <p className="text-sm"><Link href={`/painel/pacientes/${paciente.id}/anamnese`} className="text-link underline">{M.voltar}</Link></p>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      <section aria-labelledby="envio-titulo" className="max-w-3xl space-y-4">
        <header className="space-y-1">
          <h2 id="envio-titulo" className="wrap-break-word text-lg font-semibold">{e.snapshot.nome}</h2>
          <p>
            {situacaoNaLista(e, tenant.fuso)}
            {e.origem === 'automatico' && <> <Selo>{M.automatico}</Selo></>}
          </p>
          <p className="text-sm">{`${M.colunas.enviadoEm}: ${M.dataHora(enviado.data, enviado.hora)}`}</p>
          {consulta && <p className="text-sm">{`${M.colunas.consulta}: ${M.dataHora(consulta.data, consulta.hora)}`}</p>}
          {respondido && e.respondidoVia && <p>{R.respondidoPor(respondido.data, respondido.hora, e.respondidoVia)}</p>}
        </header>
        {e.situacao === 'respondido' && e.respostas && (
          <>
            <Aviso tipo="aviso" papel="nenhum">{R.imutavel}</Aviso>
            <ListaDeRespostas perguntas={e.snapshot.perguntas} respostas={e.respostas} />
            {e.anamneseId && e.anamneseData ? (
              <p><Link href={`/painel/pacientes/${paciente.id}/anamnese/${e.anamneseId}`} className="text-link underline">{R.copiado(formatarData(e.anamneseData))}</Link></p>
            ) : (
              // RN-531: uma cópia por envio; o titular bloqueado ou anonimizado fica só em leitura. prefetch={false}: o destino
              // devolve as respostas e grava um auditRead (só na visita de verdade)
              !soLeitura && (
                <p>
                  <BotaoLink href={`/painel/pacientes/${paciente.id}/anamnese/nova?questionario=${e.id}`} prefetch={false} variante="secundario">
                    {R.copiar}
                  </BotaoLink>
                </p>
              )
            )}
          </>
        )}
        {e.situacao === 'enviado' &&
          // US-521: titular bloqueado ou anonimizado — os envios ficam só em leitura
          (soLeitura ? (
            <p>{M.bloqueado}</p>
          ) : (
            <>
              <p className="text-sm">{R.dicaEmail}</p>
              <form action={cancelarEnvioAction.bind(null, paciente.id, e.id, null)}>
                <ConfirmarBotao mensagem={R.confirmarCancelar} className={classeDoBotao('secundario')}>{R.cancelar}</ConfirmarBotao>
              </form>
            </>
          ))}
        {(e.situacao === 'cancelado' || e.situacao === 'expirado') &&
          (impedimento ? (
            <p>{impedimento}</p>
          ) : (
            <form action={reenviarAction.bind(null, paciente.id, e.id, null)}>
              <Botao variante="secundario">{R.reenviar}</Botao>
            </form>
          ))}
      </section>
    </div>
  );
}
