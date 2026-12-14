import { readFile } from 'node:fs/promises';
import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { anthropometry, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { CotaEsgotadaError, motivoDoErro, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { buscarTenant, tenantIsActive } from '@/modules/plataforma/tenant-status';
import { hojeNoFuso, formatarData } from './datas';
import { renderizarRelatorioComposicao } from './relatorio-composicao-pdf';
import { montarRelatorio, type LinhaParaRelatorio } from './relatorio-composicao-regras';
import type { DadosDoJobRelatorio, ResultadoDoJobRelatorio } from './relatorio-composicao-pedido';

/**
 * Entrega 2 (relatório de composição corporal): o worker gera o PDF só da nutricionista. Só o worker importa este arquivo
 * (@react-pdf/renderer fora do grafo do Next, guarda em exportacao.test.ts). O resultado do job (`output` no pg-boss) leva só
 * o estado e o id do arquivo — nunca nome, valor ou texto (regra 3); o log leva só ids e o código do erro.
 *
 * Tipo do arquivo: `avaliacao_laudo` (já do paciente, escondido da sessão de paciente pela política `paciente_arquivos`, e
 * sem linha de `anthropometry_files`): a rede diária `apagarLaudosSemDono` apaga o sem dono com mais de 7 dias e o do titular
 * bloqueado ou anonimizado. Tipo novo exigiria migration (CHECK `stored_files_tipo_valido`), que esta entrega não faz.
 */
export type DepsJobRelatorio = { db: Db; dataDir: string; now?: Date; ultimaTentativa: boolean; renderizar?: typeof renderizarRelatorioComposicao };

class TitularComExclusaoError extends Error {}

export async function gerarRelatorioComposicao(data: DadosDoJobRelatorio, deps: DepsJobRelatorio): Promise<ResultadoDoJobRelatorio> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const ctx: TenantContext = { tenantId: data.tenantId, role: 'worker' };
  if (!(await tenantIsActive(db, data.tenantId))) return { estado: 'ignorado' };
  const lido = await withTenant(
    ctx,
    async (tx) => {
      const [pac] = await tx
        .select({ nome: patients.nome, nascimento: patients.dataNascimento, status: patients.status, anonimizadoEm: patients.anonimizadoEm })
        .from(patients)
        .where(eq(patients.id, data.patientId));
      if (!pac || pac.status === 'bloqueado' || pac.anonimizadoEm) return null;
      // o worker não é usuário: sem `auditRead` aqui; o pedido e o download já foram auditados
      const linhas = await tx.select().from(anthropometry).where(and(eq(anthropometry.patientId, data.patientId)));
      return { pac, linhas: linhas as LinhaParaRelatorio[] };
    },
    db,
  );
  if (!lido) return { estado: 'ignorado' };
  const tenant = await buscarTenant(db, data.tenantId);
  if (!tenant) return { estado: 'ignorado' };
  // o % de gordura só com a marca da nutricionista E a opção do consultório (lida de novo: pode ter mudado desde o pedido)
  const montado = montarRelatorio({
    linhas: lido.linhas,
    nascimento: lido.pac.nascimento ?? null,
    avaliacaoId: data.avaliacaoId,
    incluirGordura: data.incluirGordura && tenant.mostrarPercGorduraPaciente,
  });
  if (!montado.ok) return { estado: 'falhou' };
  try {
    const logo = tenant.logoPath ? await readFile(resolverCaminho(deps.dataDir, tenant.logoPath)).catch(() => null) : null;
    const pdf = await (deps.renderizar ?? renderizarRelatorioComposicao)({
      relatorio: montado.relatorio,
      marca: { nome: tenant.nomeExibicao, nutricionista: tenant.nomeProfissional ?? null, crn: tenant.crn, logo },
      paciente: lido.pac.nome,
      geradoEm: formatarData(hojeNoFuso(tenant.fuso, now)),
      orientacao: data.orientacao,
    });
    const arq = await salvarArquivo(
      ctx,
      {
        tipo: 'avaliacao_laudo',
        conteudo: pdf,
        permitidos: ['pdf'],
        patientId: data.patientId,
        // trava o paciente antes do tenant (a ordem de travas de salvarArquivo) e desiste se o bloqueio ou a anonimização chegou
        antesDaReserva: async (tx) => {
          const [p] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, data.patientId)).for('update');
          if (!p || p.status === 'bloqueado' || p.anonimizadoEm) throw new TitularComExclusaoError();
        },
      },
      { db, dataDir: deps.dataDir },
    );
    return { estado: 'pronto', arquivoId: arq.id };
  } catch (e) {
    if (e instanceof TitularComExclusaoError) return { estado: 'ignorado' };
    if (e instanceof CotaEsgotadaError || deps.ultimaTentativa) {
      logger.warn({ tenantId: data.tenantId, avaliacaoId: data.avaliacaoId, motivo: e instanceof CotaEsgotadaError ? 'cota' : motivoDoErro(e) }, 'relatório de composição não gerado');
      return { estado: 'falhou' };
    }
    throw e; // pg-boss tenta de novo
  }
}
