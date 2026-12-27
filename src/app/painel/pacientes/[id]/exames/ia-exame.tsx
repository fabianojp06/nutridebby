import Link from 'next/link';
import { Carregando } from '@/components/ui/carregando';
import { MSG_FALHA, MSG_IA } from '@/modules/ia/constantes';
import type { IaNoExame } from '@/modules/ia/estado-na-tela';
import type { SituacaoDoExame } from '@/modules/ia/tarefas';
import { pedirLeituraAction } from './actions';
import { EstadoIa } from './estado-ia';
import { PedirLeituraForm } from './pedir-leitura-form';

// Plano 21B (T8): a base do estado na tela mora em `src/modules/ia/estado-na-tela.ts` (o painel da balança a usa); reexportada aqui
export { iaNoExame, type IaNoExame } from '@/modules/ia/estado-na-tela';

type Props = { patientId: string; exame: { id: string; titulo: string }; situacao: SituacaoDoExame | undefined; ia: IaNoExame; agora: Date };

/**
 * US-110/US-112: o que a IA mostra em cada exame com laudo. Sugestão pronta e vigente aparece mesmo sem poder pedir (D19,
 * R7). Tudo dentro de uma região viva que fica na tela: quando o EstadoIa recarrega a página, o fim da leitura (link) ou a
 * falha troca o conteúdo DENTRO dela e é anunciado ao leitor de tela (revisão da T13).
 */
export function IaDoExame(p: Props) {
  return (
    <div aria-live="polite">
      <ConteudoDaIa {...p} />
    </div>
  );
}

function ConteudoDaIa({ patientId, exame, situacao, ia, agora }: Props) {
  if (situacao && (situacao.status === 'na_fila' || situacao.status === 'processando')) {
    return (
      <p className="inline-flex items-center gap-2 text-sm">
        <Carregando />
        {MSG_IA.lendo}
        <EstadoIa tarefaId={situacao.id} />
      </p>
    );
  }
  if (situacao?.status === 'pronta' && situacao.expiraEm && situacao.expiraEm > agora) {
    return (
      <Link href={`/painel/pacientes/${patientId}/exames?conferir=${situacao.id}#conferencia`} className="text-link underline">
        Ver valores encontrados<span className="sr-only">{` no exame ${exame.titulo}`}</span>
      </Link>
    );
  }
  if (!ia.podePedir) return ia.aviso ? <p className="text-sm text-suave">{ia.aviso}</p> : null;
  return (
    <div className="space-y-1">
      {situacao?.status === 'falhou' && situacao.erro && <p className="text-sm">{MSG_FALHA[situacao.erro]}</p>}
      <PedirLeituraForm acao={pedirLeituraAction.bind(null, patientId, exame.id)} examId={exame.id} titulo={exame.titulo} />
    </div>
  );
}
