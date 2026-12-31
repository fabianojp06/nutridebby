import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PreviaDoPlano } from '@/components/biblioteca/previa';
import { alergiasRegistradas, type AlergiaRegistrada } from '@/modules/biblioteca/alergias';
import { previaDaBiblioteca } from '@/modules/biblioteca/consulta';
import { MSG_BLOQUEADO } from '@/modules/pacientes/base';
import { formatarData } from '@/modules/pacientes/datas';
import { listarPlanosDoPaciente } from '@/modules/plano-alimentar/carregar';
import { MSG_CRIANDO, MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { carregarProntuario } from '../../../prontuario';
import { BotaoAcao } from '../../botao-acao';
import { usarNoPacienteAction } from '../actions';

export const dynamic = 'force-dynamic';

const ORIGEM = { anamnese: 'anamnese', questionario: 'questionário' } as const;

/** Lista vazia quer dizer "nada encontrado", nunca "sem alergias". O aviso vale com ou sem resposta. */
function Alergias({ respostas }: { respostas: AlergiaRegistrada[] }) {
  return (
    <section aria-labelledby="alergias" className="space-y-2 rounded-2xl border border-borda bg-cartao p-3">
      <h3 id="alergias" className="font-titulo text-lg font-semibold">Alergias e intolerâncias</h3>
      {respostas.length ? (
        <ul className="space-y-1">
          {respostas.map((a, i) => (
            <li key={i} className="break-words">
              {a.pergunta} ({ORIGEM[a.origem]} de {formatarData(a.data)}): &quot;{a.resposta}&quot;
            </li>
          ))}
        </ul>
      ) : (
        <p>Nenhuma informação de alergia encontrada na anamnese nem nos questionários. Confirme com o paciente.</p>
      )}
      <p className="font-medium">Confira a ficha: o sistema não compara alergias automaticamente.</p>
    </section>
  );
}

export default async function PreviaDoPacientePage({ params }: PageProps<'/painel/pacientes/[id]/plano-alimentar/biblioteca/[bibliotecaId]'>) {
  const { id, bibliotecaId } = await params; // id opaco: o código diz a condição de saúde e a URL fica em log
  const { ctx, paciente } = await carregarProntuario(id);
  const previa = await previaDaBiblioteca({ id: bibliotecaId }); // retirado, inexistente, não uuid ou biblioteca fechada → null
  if (!previa) notFound();
  // a falha ao ler as alergias derruba a tela: nunca vira "nada encontrado"
  const [respostas, planos] = await Promise.all([alergiasRegistradas(ctx, paciente.id), listarPlanosDoPaciente(ctx, paciente.id)]);
  const rascunho = planos.find((p) => p.status === 'rascunho');
  const base = `/painel/pacientes/${paciente.id}/plano-alimentar`;
  return (
    <PreviaDoPlano
      previa={previa}
      voltarHref={`${base}/biblioteca`}
      nivelDoTitulo={2}
      extra={<Alergias respostas={respostas} />}
      acoes={
        paciente.status === 'bloqueado' ? (
          <p role="status">{MSG_BLOQUEADO}</p>
        ) : rascunho ? (
          <div className="space-y-2">
            <p>{MSG_PLANO.rascunhoExiste}</p>
            <Link href={`${base}/${rascunho.id}`} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95">{MSG_PLANO.continuarRascunho(rascunho.versao)}</Link>
          </div>
        ) : (
          <BotaoAcao acao={usarNoPacienteAction.bind(null, paciente.id, previa.id)} rotulo="Usar neste paciente" emAndamento={MSG_CRIANDO.plano} />
        )
      }
    />
  );
}
