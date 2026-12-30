import type { ReactNode } from 'react';
import { preencher } from '@/modules/assinatura/textos';
import { CICLOS, FORMAS, precoDoCiclo, type Ciclo, type Forma } from '@/modules/cobranca/regras/periodo';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { previaDaTroca } from '@/modules/cobranca/troca';
import { formatarData } from '@/modules/pacientes/datas';
import { CATALOGO, formatarPreco, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { textoDaCobrancaAberta, textoDosAjustes } from '@/modules/plataforma/renovacao';
import { FormularioDaTroca } from './formulario-troca';
import type { PropsDaSecao } from './secao';
import { agendarNaRenovacaoAction, desfazerAgendamentoAction, subirDePlanoAction } from './troca-actions';

const ehPlano = (v: string | null): v is Plano => v !== null && (PLANOS as readonly string[]).includes(v);
const ehCiclo = (v: string | null): v is Ciclo => v !== null && (CICLOS as readonly string[]).includes(v);
const ehForma = (v: string | null): v is Forma => v !== null && (FORMAS as readonly string[]).includes(v);

const CARTAO = 'space-y-3 rounded-3xl border border-borda bg-cartao p-5';
const BOTAO_SECUNDARIO = 'inline-flex min-h-11 items-center rounded-full border border-campo bg-cartao px-4 hover:bg-linha';

/** "plano Essencial, Anual, Boleto": o que muda na renovação (`assinatura_*_proximo`). */
function mudancaAgendada(t: PropsDaSecao['tenant']): string | null {
  const partes = [
    ...(ehPlano(t.assinaturaPlanoProximo) ? [`plano ${CATALOGO[t.assinaturaPlanoProximo].nome}`] : []),
    ...(ehCiclo(t.assinaturaCicloProximo) ? [M.nomesDosCiclos[t.assinaturaCicloProximo]] : []),
    ...(ehForma(t.assinaturaFormaProxima) ? [M.formas[t.assinaturaFormaProxima]] : []),
  ];
  return partes.length ? partes.join(', ') : null;
}

/**
 * Troca de plano (E3-05, Task 7; §8, Decisões 11 a 14): só na conta `ativa` com o período pago e com o pagamento liberado
 * (Decisão 28). Para cada outro plano, a prévia (`previaDaTroca`): subir mostra a diferença pelos dias que faltam e
 * "Pagar a diferença" (ou, abaixo do mínimo, a subida sem cobrança); descer mostra a data da renovação, o que ajustar e
 * "Agendar para a renovação". Depois, o agendamento atual com "Desfazer" e "Mudar o ciclo ou a forma na renovação". Com uma
 * cobrança aberta, só a frase da Decisão 11. A página (Task 5) a chama como função (`await SecaoTroca(props)`).
 */
export async function SecaoTroca({ ctx, tenant, ambiente, liberado, aberta, hoje }: PropsDaSecao): Promise<ReactNode> {
  const fim = tenant.assinaturaPeriodoFim;
  const atual = tenant.plano;
  const ciclo = tenant.assinaturaCiclo;
  const forma = tenant.assinaturaForma;
  if (!liberado || !ambiente || tenant.assinaturaEstado !== 'ativa' || !fim || !tenant.assinaturaPeriodoInicio || !ehPlano(atual) || !ehCiclo(ciclo) || !ehForma(forma)) return null;

  const agendada = mudancaAgendada(tenant);
  const agendamento = agendada && (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p>{preencher(M.agendado, { data: formatarData(fim), mudanca: agendada })}</p>
      <form action={desfazerAgendamentoAction}>
        <button type="submit" className={BOTAO_SECUNDARIO}>
          {M.desfazer}
        </button>
      </form>
    </div>
  );

  if (aberta) {
    return (
      <section aria-labelledby="troca-titulo" className={CARTAO}>
        <h2 id="troca-titulo" className="font-titulo text-lg font-semibold">
          {M.trocaTitulo}
        </h2>
        <p>{textoDaCobrancaAberta(aberta)}</p>
        {agendamento}
      </section>
    );
  }

  const opcoes = await Promise.all(PLANOS.filter((p) => p !== atual).map(async (plano) => ({ plano, previa: await previaDaTroca(ctx, plano, hoje, { ambiente }) })));
  return (
    <section aria-labelledby="troca-titulo" className={CARTAO}>
      <h2 id="troca-titulo" className="font-titulo text-lg font-semibold">
        {M.trocaTitulo}
      </h2>
      {opcoes.map(({ plano, previa }) => (
        <div key={plano} className="space-y-2 border-t border-linha pt-3">
          <h3 className="font-semibold">{`${CATALOGO[plano].nome}: ${formatarPreco(precoDoCiclo(plano, ciclo))}`}</h3>
          {'erro' in previa ? (
            <p>{previa.erro}</p>
          ) : previa.tipo === 'subir' ? (
            <>
              <p>{previa.semCobranca ? M.trocaSubirSemCobranca : preencher(M.trocaSubir, { valor: formatarPreco(previa.diferencaCentavos), n: previa.diasRestantes })}</p>
              <FormularioDaTroca
                acao={subirDePlanoAction}
                id={`troca-${plano}`}
                plano={plano}
                botao={previa.semCobranca ? M.trocaTitulo : M.pagarDiferenca}
                diferenca={previa.semCobranca ? undefined : { valorCentavos: previa.diferencaCentavos, forma }}
              />
            </>
          ) : (
            <>
              <p>{preencher(M.trocaDescer, { nome: CATALOGO[plano].nome, data: formatarData(previa.naRenovacaoEm) })}</p>
              {textoDosAjustes(previa.ajustes) && <p>{textoDosAjustes(previa.ajustes)}</p>}
              <FormularioDaTroca acao={agendarNaRenovacaoAction} id={`troca-${plano}`} plano={plano} botao={M.agendarNaRenovacao} desabilitado={textoDosAjustes(previa.ajustes) !== null} />
            </>
          )}
        </div>
      ))}
      {agendamento}
      <div className="space-y-2 border-t border-linha pt-3">
        <h3 className="font-semibold">{M.mudarCicloOuForma}</h3>
        <FormularioDaTroca
          acao={agendarNaRenovacaoAction}
          id="troca-ciclo-forma"
          botao={M.agendarNaRenovacao}
          cicloEForma={{ ciclo: ehCiclo(tenant.assinaturaCicloProximo) ? tenant.assinaturaCicloProximo : ciclo, forma: ehForma(tenant.assinaturaFormaProxima) ? tenant.assinaturaFormaProxima : forma }}
        />
      </div>
    </section>
  );
}
