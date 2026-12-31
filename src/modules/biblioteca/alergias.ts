/**
 * BB-09: as respostas sobre alergia e intolerância registradas do paciente, para a prévia da biblioteca. É informação de
 * segurança: de qualquer anamnese ou questionário respondido, aparece toda resposta não vazia a uma pergunta do assunto,
 * toda resposta que fale do assunto sob qualquer pergunta e a da pergunta logo depois de um "Sim" do assunto.
 * Lista vazia quer dizer "nada encontrado", nunca "sem alergias". Nada aqui compara com o plano, vai à IA ou a log.
 */
import { and, desc, eq } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { anamneses, questionarioEnvios, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { semAcento } from '@/modules/busca/telas';
import { respostaParaCampo, type Pergunta, type Resposta } from '@/modules/pacientes/anamnese-tipos';
import { dataValida, formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { auditRead } from '@/modules/plataforma/audit';

export type AlergiaRegistrada = { origem: 'anamnese' | 'questionario'; data: string; pergunta: string; resposta: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const doAssunto = (texto: string) => /alerg|intoler/.test(semAcento(texto));

/** A resposta como texto; '' = vazia. Formato inesperado sai como está gravado, para não sumir. */
function emTexto(p: Pergunta, r: unknown): string {
  if (r === undefined || r === null) return '';
  if (typeof r === 'boolean') return r ? 'Sim' : 'Não';
  if (Array.isArray(r)) return r.map((x) => emTexto(p, x)).filter(Boolean).join(', ');
  if (typeof r === 'object') return JSON.stringify(r);
  const t = String(respostaParaCampo(r as Resposta)).trim();
  return p.tipo === 'data' && dataValida(t) ? formatarData(t) : t;
}

type Achada = AlergiaRegistrada & { em: Date; chave: string };

function achadas(origem: Achada['origem'], perguntas: Pergunta[], respostas: Record<string, Resposta>, data: string, em: Date): Achada[] {
  // "Tem alergia?" "Sim" seguido de "Se sim, qual?": o que importa está na pergunta seguinte
  const abre = (p?: Pergunta) => p?.tipo === 'sim_nao' && doAssunto(p.rotulo) && semAcento(emTexto(p, respostas[p.id])) === 'sim';
  return perguntas.flatMap((p, i) => {
    const resposta = emTexto(p, respostas[p.id]);
    if (!resposta || !(doAssunto(p.rotulo) || doAssunto(resposta) || abre(perguntas[i - 1]))) return [];
    return [{ origem, data, pergunta: p.rotulo, resposta, em, chave: JSON.stringify([p.id, p.rotulo, resposta]) }];
  });
}

/**
 * Da mais nova para a mais antiga; `data` é 'AAAA-MM-DD' no fuso do consultório. A resposta do questionário que foi copiada
 * para a anamnese e continua igual aparece uma vez, como questionário (a origem e a data verdadeiras; a data da cópia a
 * faria parecer a informação mais recente). A anamnese editada depois mantém a data original: a ordem não reflete a edição.
 * Só a sessão `nutri`; grava a leitura de `anamnese` e de `questionario` quando lê alguma linha, mesmo que nada dela
 * apareça. Paciente de outro consultório → [].
 */
export async function alergiasRegistradas(ctx: TenantContext, patientId: string, db: Db = getDb()): Promise<AlergiaRegistrada[]> {
  if (ctx.role !== 'nutri') throw new Error('alergias: só a sessão nutri');
  if (!UUID.test(patientId)) return [];
  return withTenant(
    ctx,
    async (tx) => {
      const fichas = await tx
        .select({ id: anamneses.id, snapshot: anamneses.templateSnapshot, respostas: anamneses.respostas, data: anamneses.data, em: anamneses.createdAt })
        .from(anamneses)
        .where(eq(anamneses.patientId, patientId))
        .orderBy(desc(anamneses.data), desc(anamneses.createdAt));
      const envios = await tx
        .select({
          snapshot: questionarioEnvios.modeloSnapshot,
          respostas: questionarioEnvios.respostas,
          em: questionarioEnvios.respondidoEm,
          anamneseId: questionarioEnvios.anamneseId,
          fuso: tenants.fuso,
        })
        .from(questionarioEnvios)
        .innerJoin(tenants, eq(tenants.id, questionarioEnvios.tenantId))
        .where(and(eq(questionarioEnvios.patientId, patientId), eq(questionarioEnvios.situacao, 'respondido')))
        .orderBy(desc(questionarioEnvios.respondidoEm));
      const lidas = [...(fichas.length ? ['anamnese'] : []), ...(envios.length ? ['questionario'] : [])];
      if (lidas.length) await auditRead(tx, lidas.map((entidade) => ({ entidade, entidadeId: null, patientId })));

      const porFicha = new Map(fichas.map((f) => [f.id, achadas('anamnese', f.snapshot.perguntas, f.respostas, f.data, f.em)]));
      const dosEnvios = envios.flatMap((e) => {
        const doEnvio = achadas('questionario', e.snapshot.perguntas, e.respostas ?? {}, hojeNoFuso(e.fuso, e.em!), e.em!);
        const copia = e.anamneseId ? porFicha.get(e.anamneseId) : undefined;
        if (copia) {
          const chaves = new Set(doEnvio.map((x) => x.chave));
          porFicha.set(e.anamneseId!, copia.filter((x) => !chaves.has(x.chave)));
        }
        return doEnvio;
      });
      return [...porFicha.values()]
        .flat()
        .concat(dosEnvios)
        .sort((a, b) => b.data.localeCompare(a.data) || b.em.getTime() - a.em.getTime())
        .map(({ origem, data, pergunta, resposta }) => ({ origem, data, pergunta, resposta }));
    },
    db,
  );
}
