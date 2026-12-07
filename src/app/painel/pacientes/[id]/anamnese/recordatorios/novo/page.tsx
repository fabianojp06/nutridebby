import Link from 'next/link';
import { Aviso } from '@/components/ui/aviso';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { DIAS_PARA_TRAS_MAX, MSG_RECORDATORIO as M } from '@/modules/recordatorio/constantes';
import { referenciasDoPaciente } from '@/modules/recordatorio/recordatorios';
import { carregarProntuario } from '../../../prontuario';
import { NavAnamnese } from '../../nav-anamnese';
import { EditorRecordatorio } from '../editor-recordatorio';
import { estadoInicial } from '../estado';

export const dynamic = 'force-dynamic';

/** Plano 27, Tarefa 9b (US-526): Anamnese › Recordatórios › Novo — o dia relatado já vem como ontem ("Normalmente, o dia anterior à consulta."). */
export default async function NovoRecordatorioPage({ params }: PageProps<'/painel/pacientes/[id]/anamnese/recordatorios/novo'>) {
  const { id } = await params;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const base = `/painel/pacientes/${paciente.id}/anamnese/recordatorios`;
  const somenteLeitura = paciente.status === 'bloqueado' || paciente.anonimizadoEm !== null;
  const hoje = hojeNoFuso(tenant.fuso);
  const ref = somenteLeitura ? { pesoKg: null, metaKcal: null, getKcal: null } : await referenciasDoPaciente(ctx, paciente.id, tenant);
  return (
    <div className="space-y-6">
      <NavAnamnese patientId={paciente.id} atual="recordatorios" />
      <p className="text-sm"><Link href={base} className="text-link underline">{M.titulo}</Link></p>
      <h2 className="text-lg font-semibold">{M.novo}</h2>
      {somenteLeitura ? (
        <Aviso tipo="aviso">{M.bloqueado}</Aviso>
      ) : (
        <EditorRecordatorio
          patientId={paciente.id}
          recordatorioId={null}
          inicial={estadoInicial(null, somarDias(hoje, -1))}
          hoje={hoje}
          desde={somarDias(hoje, -DIAS_PARA_TRAS_MAX)}
          {...ref}
          somenteLeitura={false}
        />
      )}
    </div>
  );
}
