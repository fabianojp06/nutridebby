import { getDb, type Db } from '@/db/client';
import type { PatientRow, TenantRow } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { formatarDataNoFuso, hojeNoFuso, idadeEm } from '@/modules/pacientes/datas';
import { situacaoIaDoPaciente } from '../autorizacao';
import { situacaoDaCotaIa } from '../cota';
import { estadoIaComPaciente, type ConfigIA } from '../modo';
import { IA_BIA_ADITIVO_VERSAO_MIN, versaoAtende } from '../textos-legais';
import { relatorioPendente } from './conferencia';
import { iaNaLeituraBia, type IaNaLeituraBia } from './estado';
import { leituraBiaLiberada } from './liberacao';

/**
 * Plano 21B (T8, US-640): o `iaNaLeituraBia` do paciente, montado no SERVIDOR (`page.tsx`) com o que cada linha da tabela
 * precisa. Com a função desligada (`leituraBiaLiberada()` falso) não consulta nada: o formulário é o de hoje (LB-D25, "liberada
 * false: nada muda"). Só a nutricionista (`ctx.role === 'nutri'`).
 */
export async function estadoDaLeituraBia(
  ctx: TenantContext,
  tenant: TenantRow,
  paciente: Pick<PatientRow, 'id' | 'status' | 'anonimizadoEm' | 'dataNascimento'>,
  ia: ConfigIA,
  o: { agora?: Date; db?: Db } = {},
): Promise<IaNaLeituraBia> {
  if (!leituraBiaLiberada()) return { tipo: 'nada' };
  const agora = o.agora ?? new Date();
  const db = o.db ?? getDb();
  const estadoIa = estadoIaComPaciente(tenant, ia);
  const bloqueado = paciente.status === 'bloqueado' || paciente.anonimizadoEm !== null;
  // antes da tabela chegar a ler o paciente, o consultório já pode ter decidido (nada, ou um aviso dele)
  const situacao = estadoIa === 'ausente' || estadoIa === 'nao_ativada' || estadoIa === 'suspensa' || bloqueado ? ({ tipo: 'nunca' } as const) : await situacaoIaDoPaciente(ctx, paciente.id, ia.destino, db);
  const cota = estadoIa === 'ativa' ? await situacaoDaCotaIa(ctx, tenant, agora, db) : null;
  const pendente = estadoIa === 'ativa' && !bloqueado ? await relatorioPendente(ctx, paciente.id, db) : null;
  return iaNaLeituraBia({
    liberada: true,
    estadoIa,
    aditivoBiaOk: versaoAtende(tenant.iaAditivoVersao, IA_BIA_ADITIVO_VERSAO_MIN),
    pacienteBloqueadoOuAnonimizado: bloqueado,
    situacao,
    menorDeIdade: !paciente.dataNascimento || idadeEm(paciente.dataNascimento, hojeNoFuso(tenant.fuso, agora)) < 18,
    cota,
    pendente: pendente ? { tarefaId: pendente.tarefaId, criadoEm: formatarDataNoFuso(pendente.criadoEm, tenant.fuso), status: pendente.status, motivo: pendente.motivo } : null,
  });
}
