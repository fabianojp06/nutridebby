import Link from 'next/link';
import { FocoNaAncora } from '@/components/foco-na-ancora';
import { Aviso } from '@/components/ui/aviso';
import { Cartao } from '@/components/ui/cartao';
import { Selo } from '@/components/ui/selo';
import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { planoEfetivo, podeUsar } from '@/modules/planos/recursos';
import { primeiroNome } from '@/modules/notificacoes/mensagens';
import { MSG_ENVIO as M } from '@/modules/questionarios/constantes';
import { dataEHora, listarEnvios, opcoesDeEnvio, type EnvioNaLista } from '@/modules/questionarios/envios';
import { NavAnamnese } from '../nav-anamnese';
import { carregarProntuario } from '../../prontuario';
import { enviarQuestionarioAction } from './actions';
import { avisoDoQuestionario, situacaoNaLista } from './avisos';
import { EnviarForm } from './enviar-form';

export const dynamic = 'force-dynamic';

/**
 * Plano 27, Tarefa 3 (US-521, RN-523, RN-530; spec §7): Anamnese › Questionários — o cartão "Enviar questionário" (âncora
 * `#enviar` no título, com `tabIndex={-1}`: o "Adicionar" do Início chega aqui) e a lista dos envios (a leitura grava um
 * `auditRead` de lista). A 1280 px, tabela com `caption` e `th scope`; a 360 px, cartões.
 */
export default async function QuestionariosDoPacientePage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/anamnese/questionarios'>) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  // Planos e Cobrança (E1-03): sem o recurso, o convite no lugar do cartão e da lista, antes de qualquer leitura de questionário
  if (!podeUsar(tenant, 'questionarios_pre_consulta')) {
    return (
      <div className="space-y-6">
        <NavAnamnese patientId={paciente.id} atual="questionarios" />
        <RecursoBloqueado recurso="questionarios_pre_consulta" planoAtual={planoEfetivo(tenant)} />
      </div>
    );
  }
  const [lista, opcoes] = await Promise.all([listarEnvios(ctx, paciente.id), opcoesDeEnvio(ctx, paciente.id)]);
  const aviso = avisoDoQuestionario(sp.ok ?? sp.erro, primeiroNome(paciente.nomeSocial ?? paciente.nome));
  const base = `/painel/pacientes/${paciente.id}/anamnese/questionarios`;
  const consulta = (e: EnvioNaLista) => {
    if (!e.consultaInicio) return '—';
    const c = dataEHora(e.consultaInicio, tenant.fuso);
    return M.dataHora(c.data, c.hora);
  };
  return (
    <div className="space-y-6">
      <FocoNaAncora />
      <NavAnamnese patientId={paciente.id} atual="questionarios" />
      <p className="text-sm"><Link href={`/painel/pacientes/${paciente.id}/anamnese`} className="text-link underline">{M.voltar}</Link></p>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      <Cartao id="enviar" titulo={M.enviarTitulo} tituloFocavel className="max-w-3xl">
        {opcoes.impedimento ? (
          <p>{opcoes.impedimento}</p>
        ) : opcoes.aviso ? (
          <p>{opcoes.aviso}</p>
        ) : (
          <EnviarForm
            acao={enviarQuestionarioAction.bind(null, paciente.id, null)}
            modelos={opcoes.modelos}
            selecionado={opcoes.selecionado}
            consultas={opcoes.consultas.map((c) => ({ id: c.id, rotulo: c.rotulo }))}
            prefixo="enviar"
          />
        )}
      </Cartao>
      <section aria-labelledby="questionarios-titulo" className="space-y-3">
        <h2 id="questionarios-titulo" className="text-lg font-semibold">{M.titulo}</h2>
        {lista.length === 0 ? (
          <p>{M.vazio}</p>
        ) : (
          <>
            <table className="hidden w-full text-left md:table">
              <caption className="sr-only">{M.caption}</caption>
              <thead className="text-sm text-suave">
                <tr>
                  <th scope="col" className="px-2 py-1">{M.colunas.questionario}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.consulta}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.enviadoEm}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.situacao}</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((e) => (
                  <tr key={e.id} className="border-t border-linha">
                    <td className="px-2 py-1 wrap-break-word">
                      <Link href={`${base}/${e.id}`} prefetch={false} className="text-link underline">{e.nomeModelo}</Link>
                      {e.origem === 'automatico' && <> <Selo>{M.automatico}</Selo></>}
                    </td>
                    <td className="px-2 py-1 whitespace-nowrap">{consulta(e)}</td>
                    <td className="px-2 py-1 whitespace-nowrap">{dataEHora(e.enviadoEm, tenant.fuso).data}</td>
                    <td className="px-2 py-1">{situacaoNaLista(e, tenant.fuso)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="space-y-3 md:hidden" aria-label={M.caption}>
              {lista.map((e) => (
                <li key={e.id} className="space-y-1 rounded-2xl border border-borda bg-cartao p-4">
                  <p className="wrap-break-word font-medium">
                    <Link href={`${base}/${e.id}`} prefetch={false} className="text-link underline">{e.nomeModelo}</Link>
                    {e.origem === 'automatico' && <> <Selo>{M.automatico}</Selo></>}
                  </p>
                  <p className="text-sm">{`${M.colunas.consulta}: ${consulta(e)}`}</p>
                  <p className="text-sm">{`${M.colunas.enviadoEm}: ${dataEHora(e.enviadoEm, tenant.fuso).data}`}</p>
                  <p className="text-sm">{situacaoNaLista(e, tenant.fuso)}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
