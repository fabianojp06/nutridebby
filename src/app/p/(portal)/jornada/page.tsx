import Link from 'next/link';
import { CabecalhoSecao } from '@/components/portal/cabecalho-secao';
import { NavInferior } from '@/components/portal/nav-inferior';
import { requirePaciente } from '@/lib/paciente-session';
import { GraficoLinha } from '@/modules/pacientes/ui/grafico-linha';
import { jornadaDoPaciente } from '@/modules/portal/jornada';
import { MSG_RESPOSTA } from '@/modules/questionarios/constantes';
import { contarQuestionariosDoPaciente } from '@/modules/questionarios/paciente';
import { MSG_JORNADA } from '@/modules/portal/jornada-regras';
import { molduraDaSecao } from '../../moldura';
import { LinhaDoTempo } from './linha-do-tempo';

export const dynamic = 'force-dynamic';

const BOTAO = 'inline-flex min-h-11 items-center rounded-full border border-borda bg-cartao px-4 font-semibold';

/**
 * Plano 16 (US-194, RN-190): a seção Jornada — o gráfico de peso nas consultas (ou de cintura, com o peso visível e menos
 * de 2 pesos; com o peso oculto, sem gráfico — G-D16 a; nenhuma mensagem sobre o peso faltar) e a linha do tempo. "Todas
 * as medidas" e "Minhas consultas" ficam a um toque (§4.10). Plano 27 (QP-D41): "Meus questionários" só com algum envio
 * visível (aberto ou respondido; a contagem não grava leitura, RN-530).
 */
export default async function Jornada() {
  const acesso = await requirePaciente('/p/jornada');
  const { ctx, tenant } = acesso;
  const [moldura, j, questionarios] = await Promise.all([molduraDaSecao(acesso), jornadaDoPaciente(ctx, tenant, new Date()), contarQuestionariosDoPaciente(ctx)]);
  return (
    <>
      <CabecalhoSecao marca={moldura.marca} titulo={j.titulo} mensagens={moldura.mensagens} />
      <main className="flex-1 space-y-4 px-4 pb-4 pt-2">
        {/* título visível (§4.5, GV-Jornada): o <title> do SVG não aparece no celular, e o gráfico pode ser de cintura (G-D16 a) */}
        {j.grafico && (
          <section aria-labelledby="grafico-jornada-h" className="space-y-2">
            <h2 id="grafico-jornada-h" className="font-portal-titulo text-lg font-bold">{j.grafico.rotulo}</h2>
            <GraficoLinha id="grafico-jornada" titulo={j.grafico.rotulo} unidade={j.grafico.unidade} casas={j.grafico.casas} pontos={j.grafico.pontos} />
          </section>
        )}
        <p className="flex flex-wrap gap-2">
          <Link href="/p/evolucao" className={BOTAO}>{MSG_JORNADA.todasAsMedidas}</Link>
          <Link href="/p/agenda" className={BOTAO}>{MSG_JORNADA.minhasConsultas}</Link>
          {j.podeAgendar && <Link href="/p/agenda/nova" className={BOTAO}>{MSG_JORNADA.agendar}</Link>}
          {questionarios > 0 && <Link href="/p/questionarios" className={BOTAO}>{MSG_RESPOSTA.meus}</Link>}
        </p>
        {j.vazia ? <p>{MSG_JORNADA.comeca}</p> : <LinhaDoTempo marcos={j.marcos} fuso={tenant.fuso} />}
      </main>
      <NavInferior secoes={moldura.secoes} atual="/p/jornada" />
    </>
  );
}
