import Link from 'next/link';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { Aviso } from '@/components/ui/aviso';
import { BotaoLink } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { Selo } from '@/components/ui/selo';
import { RecursoBloqueado } from '@/components/recurso-bloqueado';
import { planoEfetivo, podeUsar } from '@/modules/planos/recursos';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_QUESTIONARIO as M } from '@/modules/questionarios/constantes';
import { envioAutomaticoAtual, listarQuestionarios } from '@/modules/questionarios/modelos';
import { arquivarQuestionarioAction, configurarEnvioAutomaticoAction } from './actions';
import { EnvioAutomaticoForm } from './envio-automatico';

export const dynamic = 'force-dynamic';

/** Spec §4.1 e §6.2 (US-520, US-522): os modelos de questionário e o cartão "Envio automático". */
export default async function QuestionariosPage({ searchParams }: PageProps<'/painel/questionarios'>) {
  const { ctx, tenant } = await requireNutri('/painel/questionarios');
  if (!podeUsar(tenant, 'questionarios_pre_consulta')) return <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6"><RecursoBloqueado recurso="questionarios_pre_consulta" planoAtual={planoEfetivo(tenant)} nivel={1} /></main>;
  const { ok } = await searchParams;
  const modelos = await listarQuestionarios(ctx);
  const automatico = await envioAutomaticoAtual(ctx);
  const sucesso = ok === 'salvo' ? M.salvo : ok === 'automatico' ? M.automatico.salvo : null;
  const inicial = {
    ligado: !!automatico,
    modeloId: automatico?.modeloId ?? modelos[0]?.id ?? '',
    quando: automatico?.quando ?? 'primeira',
    dias: automatico?.dias ?? 2,
  } as const;
  // o "Arquivar" só revalida (sem redirect): o formulário do cartão continua montado e guardaria o estado de antes (a caixa
  // marcada com o modelo já arquivado). A chave com o que está gravado e os modelos da lista o remonta quando um deles muda.
  const chaveDoAutomatico = [inicial.ligado ? 'ligado' : 'desligado', inicial.modeloId, inicial.quando, inicial.dias, ...modelos.map((m) => m.id)].join('|');
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      {sucesso && <Aviso tipo="ok">{sucesso}</Aviso>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-titulo text-2xl font-semibold">{M.titulo}</h1>
        <BotaoLink href="/painel/questionarios/novo" data-guia="questionarios-novo">{M.novo}</BotaoLink>
      </div>
      {modelos.length === 0 ? (
        <p className="text-suave">{M.vazio}</p>
      ) : (
        <ul className="divide-y divide-linha">
          {modelos.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span className="flex flex-wrap items-baseline gap-2">
                <span className="wrap-break-word">{m.nome}</span>
                {m.padrao && <Selo>{M.padrao}</Selo>}
                <span className="text-suave">{M.perguntas(m.perguntas)}</span>
              </span>
              <span className="flex gap-4">
                <Link href={`/painel/questionarios/${m.id}`} className="inline-flex min-h-11 items-center text-link underline" aria-label={`Editar o questionário ${m.nome}`}>Editar</Link>
                <form action={arquivarQuestionarioAction.bind(null, m.id)}>
                  <ConfirmarBotao
                    mensagem={automatico?.modeloId === m.id ? M.confirmarArquivarAutomatico : M.confirmarArquivar}
                    rotulo={`Arquivar o questionário ${m.nome}`}
                    className="inline-flex min-h-11 items-center text-link underline"
                  >
                    Arquivar
                  </ConfirmarBotao>
                </form>
              </span>
            </li>
          ))}
        </ul>
      )}
      <Cartao id="envio-automatico" titulo={M.automatico.titulo} data-guia="questionarios-automatico" className="max-w-2xl">
        <p className="mb-4">{M.automatico.estado(automatico)}</p>
        <EnvioAutomaticoForm
          key={chaveDoAutomatico}
          acao={configurarEnvioAutomaticoAction}
          modelos={modelos.map((m) => ({ id: m.id, nome: m.nome }))}
          inicial={inicial}
        />
      </Cartao>
    </main>
  );
}
