import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Aviso } from '@/components/ui/aviso';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { DIAS_PARA_TRAS_MAX, MSG_RECORDATORIO as M } from '@/modules/recordatorio/constantes';
import { abrirRecordatorio } from '@/modules/recordatorio/recordatorios';
import { carregarProntuario } from '../../../prontuario';
import { NavAnamnese } from '../../nav-anamnese';
import { EditorRecordatorio } from '../editor-recordatorio';
import { estadoInicial } from '../estado';

export const dynamic = 'force-dynamic';

/**
 * Plano 27, Tarefa 9b (US-526, RN-544): Anamnese › Recordatórios › um recordatório — abrir grava um `auditRead` com o id. O
 * `<title>` é o do layout (nunca o alimento nem o dia). Bloqueado ou anonimizado: só leitura, com o texto da §6.2.
 */
export default async function RecordatorioPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/anamnese/recordatorios/[recordatorioId]'>) {
  const { id, recordatorioId } = await params;
  const sp = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const aberto = await abrirRecordatorio(ctx, paciente.id, recordatorioId, tenant);
  if (!aberto) notFound();
  const hoje = hojeNoFuso(tenant.fuso);
  const somenteLeitura = paciente.status === 'bloqueado' || paciente.anonimizadoEm !== null;
  return (
    <div className="space-y-6">
      <NavAnamnese patientId={paciente.id} atual="recordatorios" />
      <p className="text-sm"><Link href={`/painel/pacientes/${paciente.id}/anamnese/recordatorios`} className="text-link underline">{M.titulo}</Link></p>
      {somenteLeitura && <Aviso tipo="aviso">{M.bloqueado}</Aviso>}
      <EditorRecordatorio
        patientId={paciente.id}
        recordatorioId={aberto.id}
        inicial={estadoInicial(aberto, aberto.diaRelatado)}
        hoje={hoje}
        desde={somarDias(hoje, -DIAS_PARA_TRAS_MAX)}
        pesoKg={aberto.pesoKg}
        metaKcal={aberto.metaKcal}
        getKcal={aberto.getKcal}
        somenteLeitura={somenteLeitura}
        salvoAoAbrir={sp.ok === 'salvo'}
      />
    </div>
  );
}
