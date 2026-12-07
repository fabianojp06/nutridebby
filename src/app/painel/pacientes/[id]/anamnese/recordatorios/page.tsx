import Link from 'next/link';
import { Aviso } from '@/components/ui/aviso';
import { BotaoLink } from '@/components/ui/botao';
import { Selo } from '@/components/ui/selo';
import { formatarData } from '@/modules/pacientes/datas';
import { kcalTexto } from '@/modules/plano-alimentar/calculo';
import { MSG_RECORDATORIO as M } from '@/modules/recordatorio/constantes';
import { listarRecordatorios } from '@/modules/recordatorio/recordatorios';
import { carregarProntuario } from '../../prontuario';
import { NavAnamnese } from '../nav-anamnese';

export const dynamic = 'force-dynamic';

/**
 * Plano 27, Tarefa 9b (US-526, RN-544; spec §7): Anamnese › Recordatórios — a lista (dia relatado, itens, energia) e o botão
 * "Novo recordatório". A leitura grava um `auditRead` de lista quando há linhas. A 1280 px, tabela com `caption` e `th scope`;
 * a 360 px, cartões. O paciente arquivado grava (RN-540); bloqueado ou anonimizado é só leitura.
 */
export default async function RecordatoriosPage({ params }: PageProps<'/painel/pacientes/[id]/anamnese/recordatorios'>) {
  const { id } = await params;
  const { ctx, paciente } = await carregarProntuario(id);
  const lista = await listarRecordatorios(ctx, paciente.id);
  const somenteLeitura = paciente.status === 'bloqueado' || paciente.anonimizadoEm !== null;
  const base = `/painel/pacientes/${paciente.id}/anamnese/recordatorios`;
  const energia = (kcal: number | null) => (kcal === null ? M.semCalculo : `${kcalTexto(kcal)} kcal`);
  return (
    <div className="space-y-6">
      <NavAnamnese patientId={paciente.id} atual="recordatorios" />
      <p className="text-sm"><Link href={`/painel/pacientes/${paciente.id}/anamnese`} className="text-link underline">{M.voltar}</Link></p>
      {somenteLeitura && <Aviso tipo="aviso">{M.bloqueado}</Aviso>}
      <section aria-labelledby="recordatorios-titulo" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="recordatorios-titulo" className="text-lg font-semibold">{M.titulo}</h2>
          {!somenteLeitura && <BotaoLink href={`${base}/novo`} prefetch={false}>{M.novo}</BotaoLink>}
        </div>
        {lista.length === 0 ? (
          <p>{M.vazio}</p>
        ) : (
          <>
            <table className="hidden w-full text-left md:table">
              <caption className="sr-only">{M.caption}</caption>
              <thead className="text-sm text-suave">
                <tr>
                  <th scope="col" className="px-2 py-1">{M.colunas.dia}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.itens}</th>
                  <th scope="col" className="px-2 py-1">{M.colunas.energia}</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((r) => (
                  <tr key={r.id} className="border-t border-linha">
                    <td className="px-2 py-1">
                      <Link href={`${base}/${r.id}`} prefetch={false} className="text-link underline">{formatarData(r.diaRelatado)}</Link>
                      {r.diaAtipico && <> <Selo>{M.foraDoComum}</Selo></>}
                    </td>
                    <td className="px-2 py-1">{r.itens}</td>
                    <td className="px-2 py-1 whitespace-nowrap">{energia(r.kcal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="space-y-3 md:hidden" aria-label={M.caption}>
              {lista.map((r) => (
                <li key={r.id} className="space-y-1 rounded-2xl border border-borda bg-cartao p-4">
                  <p className="font-medium">
                    <Link href={`${base}/${r.id}`} prefetch={false} className="text-link underline">{formatarData(r.diaRelatado)}</Link>
                    {r.diaAtipico && <> <Selo>{M.foraDoComum}</Selo></>}
                  </p>
                  <p className="text-sm">{`${M.colunas.itens}: ${r.itens}`}</p>
                  <p className="text-sm">{`${M.colunas.energia}: ${energia(r.kcal)}`}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
