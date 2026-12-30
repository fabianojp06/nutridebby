import Link from 'next/link';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { FocoNaAncora } from '@/components/foco-na-ancora';
import { getEnv } from '@/env';
import { estadoDaLeituraBia } from '@/modules/ia/bioimpedancia/estado-servidor';
import { configIA } from '@/modules/ia/modo';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { avaliacoesComArquivos } from '@/modules/pacientes/antropometria';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { faseDaAvaliacao, metodoDaAvaliacao } from '@/modules/pacientes/ferramentas-avaliacao';
import type { Sexo } from '@/modules/pacientes/formulas-composicao';
import { MSG_BLOQUEADO } from '@/modules/pacientes/base';
import { carregarProntuario } from '../prontuario';
import { excluirAntropometriaAction, registrarAntropometriaAction } from './actions';
import { podeUsar } from '@/modules/planos/recursos';
import { avisoForaDoPlano } from '../ia-assistente';
import { AntropometriaForm } from './antropometria-form';
import { alturaNaTela, decimalOuTraco, metodoNaTela, pesoNaTela } from './apresentacao';
import { FocoNoTitulo } from './foco-no-titulo';

export const dynamic = 'force-dynamic';

const M = MSG_ANTROPO;

/**
 * Plano 21 (spec §4.1, §7): "Nova avaliação" (o formulário em seções) e "Avaliações" (Data · Fase · Peso · Altura · IMC ·
 * % de gordura · Método · Fotos · Ações, num contêiner rolável focável). `?ok=excluida` aparece no `role="status"` sempre montado
 * acima da lista, com o foco no h2 "Avaliações". Paciente bloqueado: formulário só de leitura e sem "Excluir".
 */
export default async function AntropometriaPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/antropometria'>) {
  const { id } = await params;
  const { atendimento, ok, erro } = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  // RNF-331: as avaliações e as contagens de fotos e anexos numa transação (uma consulta para a coluna "Fotos")
  const { avaliacoes: lista, arquivos } = await avaliacoesComArquivos(ctx, paciente.id);
  const bloqueado = paciente.status === 'bloqueado';
  const excluida = ok === 'excluida' ? M.avaliacaoExcluida : null;
  // RN-350 (revisão da T6): o bloqueio no meio da exclusão volta com `?erro=bloqueado`, no `role="alert"` sempre montado
  const recusa = erro === 'bloqueado' ? MSG_BLOQUEADO : null;
  const base = `/painel/pacientes/${paciente.id}`;
  // Plano 21B (T8, LB-D39): o painel de leitura do relatório da balança é decidido AQUI, no servidor (a função liberada só é
  // lida no servidor); o formulário recebe o resultado por props. Com a função desligada: `nada` e o formulário é o de hoje.
  const estadoDaIa = await estadoDaLeituraBia(ctx, tenant, paciente, configIA(getEnv()));
  // Planos e Cobrança (E1-03): fora do plano o envio do relatório vira o aviso; o relatório já pendente segue (trabalho aceito termina)
  const estadoBia = estadoDaIa.tipo === 'envio' && !podeUsar(tenant, 'ia_leitura_laudos') ? ({ tipo: 'aviso', texto: avisoForaDoPlano('ia_leitura_laudos') } as const) : estadoDaIa;
  return (
    <div className="space-y-8">
      <FocoNaAncora />
      <FocoNoTitulo alvo="avaliacoes" chave={excluida ?? recusa} />
      <section aria-labelledby="nova-avaliacao" className={`${estadoBia.tipo === 'nada' ? 'max-w-3xl' : 'max-w-3xl lg:max-w-none'} space-y-3`}>
        <h2 id="nova-avaliacao" tabIndex={-1} className="text-lg font-semibold">
          {M.tela.novaAvaliacao}
        </h2>
        <AntropometriaForm
          acao={registrarAntropometriaAction.bind(null, paciente.id)}
          modo="nova"
          hoje={hojeNoFuso(tenant.fuso)}
          sexo={(paciente.sexo as Sexo | null) ?? null}
          dataNascimento={paciente.dataNascimento}
          perfilHref={`${base}/perfil`}
          somenteLeitura={bloqueado}
          consultationId={typeof atendimento === 'string' ? atendimento : undefined}
          leituraBia={estadoBia.tipo === 'nada' ? undefined : { patientId: paciente.id, nomePaciente: paciente.nome, estado: estadoBia }}
        />
      </section>
      <section aria-labelledby="avaliacoes" className="space-y-3">
        <h2 id="avaliacoes" tabIndex={-1} className="text-lg font-semibold">
          {M.tela.avaliacoes}
        </h2>
        <p role="status">{excluida ?? ''}</p>
        <p role="alert" className="text-erro">
          {recusa ?? ''}
        </p>
        {lista.length === 0 ? (
          <p>{M.tela.semAvaliacoes}</p>
        ) : (
          <div role="region" aria-labelledby="avaliacoes" tabIndex={0} className="overflow-x-auto focus-visible:outline-offset-[-3px]">
            <table className="w-full text-left">
              <caption className="sr-only">{M.tela.legendaDaLista}</caption>
              <thead className="text-sm text-suave">
                <tr>
                  <th scope="col" className="px-2 py-1">{M.colunas.data}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.fase}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.peso}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.altura}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.imc}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.percGordura}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.metodo}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.fotos}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.acoes}</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((a) => {
                  const data = formatarData(a.data);
                  const n = arquivos.get(a.id);
                  return (
                    <tr key={a.id} className="border-t border-linha">
                      <td className="px-2 py-1 whitespace-nowrap">{data}</td>
                      <td className="px-2 py-1">{M.fases[faseDaAvaliacao(a, paciente.dataNascimento)]}</td>
                      <td className="px-2 py-1 whitespace-nowrap">{pesoNaTela(a)}</td>
                      <td className="px-2 py-1 whitespace-nowrap">{alturaNaTela(a)}</td>
                      <td className="px-2 py-1">{decimalOuTraco(a.imc, 2)}</td>
                      <td className="px-2 py-1">{decimalOuTraco(a.percGordura, 2)}</td>
                      <td className="px-2 py-1">{metodoNaTela(metodoDaAvaliacao(a))}</td>
                      <td className="px-2 py-1 whitespace-nowrap">{M.arquivos.contagem(n?.fotos ?? 0, n?.anexos ?? 0)}</td>
                      <td className="px-2 py-1">
                        <div className="flex flex-wrap items-center gap-x-3">
                          <Link href={`${base}/antropometria/${a.id}`} prefetch={false} aria-label={M.abrirAvaliacao(data)} className="inline-flex min-h-11 items-center text-link underline">
                            {M.abrir}
                          </Link>
                          {!bloqueado && (
                            <form action={excluirAntropometriaAction.bind(null, paciente.id, a.id)}>
                              <ConfirmarBotao mensagem={M.confirmarExcluirAvaliacao} rotulo={M.excluirAvaliacaoDe(data)} className="inline-flex min-h-11 items-center text-link underline">
                                {M.excluir}
                              </ConfirmarBotao>
                            </form>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
