import { desc, eq } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { anthropometry } from '@/db/schema';
import { TenantContextError, withTenant, type TenantContext } from '@/db/tenant';
import { formatarDecimal } from '@/lib/numero';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { idValido } from '@/modules/pacientes/base';
import { formatarData } from '@/modules/pacientes/datas';
import { metodoDaAvaliacao } from '@/modules/pacientes/ferramentas-avaliacao';
import { auditRead } from '@/modules/plataforma/audit';
import { MSG_FICHA } from './textos';

/**
 * Medidas da última avaliação, já formatadas (pt-BR, RN-275); `null` sem avaliação. Plano 21 (RN-340, RN-338): as marcas de
 * estimado e o método do %G (o rótulo curto, `MSG_ANTROPO.tela.metodoCurto`; `null` sem método).
 */
export type Cabecalho = {
  data: string;
  alturaM: string | null;
  pesoKg: string | null;
  imc: string | null;
  gordura: string | null;
  alturaEstimada: boolean;
  pesoEstimado: boolean;
  metodo: string | null;
} | null;

const casas = (v: number | null, n: number): string | null => (v === null ? null : formatarDecimal(v, n));

/**
 * Plano 18 (D13, RN-275): a última antropometria do paciente (`data desc, created_at desc, id desc`: o id só desempata), só as medidas e a data, com
 * UM auditRead (entidade `antropometria`, id da avaliação) na mesma transação; sem avaliação, nenhuma leitura gravada.
 * Na ficha, só por `carregarCabecalho` (`cache()` por id, `src/app/painel/pacientes/[id]/prontuario.ts`): uma linha
 * "Visualizou" por execução do layout. Só a sessão da nutricionista (como `secoesDoInicio`).
 */
export async function lerCabecalho(ctx: TenantContext, patientId: string, deps: { db?: Db } = {}): Promise<Cabecalho> {
  if (ctx.role !== 'nutri') throw new TenantContextError('o cabeçalho da ficha é só da sessão da nutricionista');
  if (!idValido(patientId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [a] = await tx
        .select({
          id: anthropometry.id,
          data: anthropometry.data,
          pesoKg: anthropometry.pesoKg,
          alturaCm: anthropometry.alturaCm,
          imc: anthropometry.imc,
          percGordura: anthropometry.percGordura,
          alturaEstimada: anthropometry.alturaEstimada,
          pesoEstimado: anthropometry.pesoEstimado,
          metodoComposicao: anthropometry.metodoComposicao,
          protocolo: anthropometry.protocolo,
        })
        .from(anthropometry)
        .where(eq(anthropometry.patientId, patientId))
        .orderBy(desc(anthropometry.data), desc(anthropometry.createdAt), desc(anthropometry.id))
        .limit(1);
      if (!a) return null;
      await auditRead(tx, { entidade: 'antropometria', entidadeId: a.id, patientId });
      const metodo = metodoDaAvaliacao(a); // RN-338: o legado (método nulo) pelo helper
      return {
        data: formatarData(a.data),
        alturaM: casas(a.alturaCm === null ? null : a.alturaCm / 100, 2),
        pesoKg: casas(a.pesoKg, 1),
        imc: casas(a.imc, 1),
        gordura: casas(a.percGordura, 1),
        alturaEstimada: a.alturaEstimada,
        pesoEstimado: a.pesoEstimado,
        metodo: a.percGordura !== null && metodo !== 'nenhum' ? MSG_ANTROPO.tela.metodoCurto[metodo] : null,
      };
    },
    deps.db ?? getDb(),
  );
}

/**
 * "Última avaliação em 12/10/2026: altura 1,65 m · peso 72,4 kg (estimado) · IMC 26,6 · gordura 28,1% (dobras)" (gordura só
 * quando houver). Plano 21: "(estimado)" e o método por `MSG_ANTROPO`, nunca por `MSG_FICHA.cabecalho` (o Plano 18 PR 2 o toca).
 */
export function linhaDoCabecalho(c: Cabecalho): string {
  const t = MSG_FICHA.cabecalho;
  if (!c) return t.semAvaliacao;
  const estimado = (texto: string, marca: boolean) => (marca ? `${texto} ${MSG_ANTROPO.estimado}` : texto);
  const medidas = [
    c.alturaM === null ? null : estimado(t.altura(c.alturaM), c.alturaEstimada),
    c.pesoKg === null ? null : estimado(t.peso(c.pesoKg), c.pesoEstimado),
    c.imc === null ? null : t.imc(c.imc),
    c.gordura === null ? null : c.metodo === null ? t.gordura(c.gordura) : MSG_ANTROPO.tela.comMetodo(t.gordura(c.gordura), c.metodo),
  ].filter((x): x is string => x !== null);
  return t.ultimaAvaliacao(c.data, medidas.join(' · '));
}
