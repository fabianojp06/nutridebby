import Link from 'next/link';
import { BotaoSair } from '@/components/botao-sair';
import { Aviso } from '@/components/ui/aviso';
import { withTenant } from '@/db/tenant';
import { requireNutri } from '@/lib/tenant-session';
import { acessoDoConsultorio, PAGAMENTO_PATH } from '@/modules/assinatura/acesso';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { preencher, ultimoDiaDoTeste } from '@/modules/assinatura/textos';
import { ajustesParaOPlano, pacientesAtivosDoConsultorio } from '@/modules/cobranca/cabe';
import { asaasDoApp, cobrancaAberta, pagamentoLiberadoPara, pixDaCobranca } from '@/modules/cobranca/pagamento';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { formatarPreco, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { ehTema } from '@/modules/plataforma/preferencias-tipos';
import { pagarAction } from './actions';
import { arquivarPacienteAction } from './arquivar-actions';
import { FormularioDePagamento, type InicialDoFormulario } from './formulario';
import { Historico } from './historico';
import { SecaoRenovacao } from './secao-renovacao';
import { SecaoTroca } from './secao-troca';
import { recusaDoCodigo } from './recusa';
import type { PropsDaSecao } from './secao';

export const dynamic = 'force-dynamic';

const ehPlano = (v: string | null): v is Plano => v !== null && (PLANOS as readonly string[]).includes(v);
const CICLO = (v: string | null): InicialDoFormulario['ciclo'] => (v === 'anual' ? 'anual' : 'mensal');
const FORMA = (v: string | null): InicialDoFormulario['forma'] => (v === 'cartao' || v === 'boleto' ? v : 'pix');

/**
 * E3-03 (spec §8, Decisões 1, 6, 10 e 28): "Plano e cobrança", fora do layout do painel (como a exportação completa: o
 * layout levaria a conta em "só exportar" de volta à exportação). Abre com o DPA pendente; só a nutricionista
 * (`requireNutri`; a recepção vai a "Sem permissão"). Ordem: situação, a cobrança aberta ou o formulário, a troca de plano
 * (Task 7), a renovação (Task 8) e o histórico (Task 9) — as três seções são das trilhas, chamadas como função.
 *
 * O cartão é digitado na fatura do Asaas (link, nunca redirecionamento: a CSP barra o POST para outro domínio). O PIX
 * mostra o QR (`data:image/png`, que a CSP aceita) e o "copia e cola".
 */
export default async function PagamentoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx, tenant, data } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  const tema = ehTema(data.user.tema) ? data.user.tema : 'sistema';
  const acesso = acessoDoConsultorio(tenant);
  const { cfg, asaas, emProducao } = asaasDoApp();
  const liberado = await pagamentoLiberadoPara(ctx.tenantId, { asaas: cfg, emProducao });
  const ambiente = cfg?.ambiente ?? null;
  const hoje = hojeNoFuso(FUSO_DA_COBRANCA);
  const estado = tenant.assinaturaEstado;
  const aberta = liberado ? await cobrancaAberta(ctx, { ambiente }) : null;
  const recusa = recusaDoCodigo((await searchParams).recusa);
  const props: PropsDaSecao = { ctx, tenant, ambiente, liberado, aberta, hoje, recusa };
  const conteudo = liberado ? await Conteudo({ ...props, asaas }) : null;
  const troca = await SecaoTroca(props);
  const renovacao = await SecaoRenovacao(props);
  const historico = await Historico(props);
  return (
    <div data-tema={tema} className="min-h-dvh bg-fundo font-sans text-texto">
      <main className="mx-auto max-w-lg space-y-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-titulo text-2xl font-semibold">{M.titulo}</h1>
          <BotaoSair className="inline-flex min-h-11 items-center rounded-full border border-campo px-4" />
        </div>
        {acesso === 'aberto' && (
          <p>
            <Link href="/painel" className="underline">
              {M.voltarAoPainel}
            </Link>
          </p>
        )}
        {ambiente === 'sandbox' && <Aviso tipo="aviso">{M.sandbox}</Aviso>}
        {!liberado ? (
          <Aviso tipo="aviso">{M.indisponivel}</Aviso>
        ) : estado === 'isenta' ? (
          <p>{M.isenta}</p>
        ) : estado === 'pausada' ? (
          <p>{M.pausada}</p>
        ) : null}
        {conteudo}
        {troca}
        {renovacao}
        {historico}
      </main>
    </div>
  );
}

/** A cobrança aberta (com o PIX ou o link da fatura e, na renovação, a troca da forma) ou o formulário do primeiro pagamento. */
async function Conteudo({ ctx, tenant, ambiente, aberta, asaas }: PropsDaSecao & { asaas: ReturnType<typeof asaasDoApp>['asaas'] }) {
  const estado = tenant.assinaturaEstado;
  if (estado === 'isenta' || estado === 'pausada') return null;
  const pedirDocumento = !(tenant.asaasAmbiente === ambiente && tenant.asaasClienteId);
  const inicial: InicialDoFormulario = {
    plano: ehPlano(tenant.plano) ? tenant.plano : 'consultorio',
    ciclo: CICLO(tenant.assinaturaCiclo),
    forma: FORMA(tenant.assinaturaForma),
    parcelas: 1,
  };

  if (aberta) {
    if (aberta.status === 'criando') return <Aviso tipo="aviso">{M.confirmando}</Aviso>;
    const pix = aberta.forma === 'pix' ? await pixDaCobranca(ctx, aberta.id, { asaas, ambiente }) : null;
    const renovacao = aberta.tipo === 'periodo' && (estado === 'em_atraso' || (estado === 'ativa' && tenant.assinaturaPeriodoFim !== null));
    return (
      <>
        <section aria-labelledby="cobranca-aberta" className="space-y-3 rounded-3xl border border-borda bg-cartao p-5">
          <p id="cobranca-aberta">{preencher(M.cobrancaAberta, { valor: formatarPreco(aberta.valorCentavos), data: formatarData(aberta.vencimento), forma: M.formas[aberta.forma] })}</p>
          {pix ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- o QR vem do Asaas como data:image/png (a CSP aceita data:) */}
              <img src={`data:image/png;base64,${pix.imagemBase64}`} alt={M.pixImagem} width={240} height={240} className="mx-auto" />
              <div className="space-y-1">
                <label htmlFor="pix-copia-e-cola" className="block font-medium">
                  {M.pixCopiaECola}
                </label>
                <input id="pix-copia-e-cola" readOnly value={pix.copiaECola} className="w-full rounded-xl border border-campo bg-cartao p-2 text-texto" />
              </div>
              <p>{M.pixInstrucao}</p>
            </>
          ) : (
            aberta.linkFatura && (
              <p>
                <a href={aberta.linkFatura} target="_blank" rel="noopener noreferrer" className="underline">
                  {M.abrirFatura}
                </a>
              </p>
            )
          )}
        </section>
        {renovacao && (
          <section aria-labelledby="trocar-forma" className="space-y-3">
            <h2 id="trocar-forma" className="font-titulo text-lg font-semibold">
              {M.trocarForma}
            </h2>
            <FormularioDePagamento acao={pagarAction} modo="trocarForma" inicial={{ ...inicial, forma: aberta.forma }} pedirDocumento={pedirDocumento} essencialBloqueado={false} avisoDoTeste={null} />
          </section>
        )}
      </>
    );
  }

  // sem cobrança aberta: o primeiro pagamento (rev. 7: em atraso, só a forma, com o plano e o ciclo da renovação)
  const emAtraso = estado === 'em_atraso';
  const novo = estado === 'teste' || estado === 'so_exportar' || (estado === 'encerrada' && !tenant.dadosEliminadosEm) || (estado === 'ativa' && !tenant.assinaturaPeriodoFim);
  if (!novo && !emAtraso) return null;
  const { pacientesAMais } = emAtraso ? { pacientesAMais: 0 } : await withTenant(ctx, (tx) => ajustesParaOPlano(tx, ctx.tenantId, 'essencial'));
  const paraArquivar = pacientesAMais > 0 ? await pacientesAtivosDoConsultorio(ctx) : [];
  const avisoDoTeste = estado === 'teste' ? preencher(M.comecaHoje, { data: formatarData(ultimoDiaDoTeste(tenant.assinaturaEstadoEm)) }) : null;
  if (pacientesAMais > 0 && inicial.plano === 'essencial') inicial.plano = 'consultorio';
  if (emAtraso) {
    inicial.plano = ehPlano(tenant.assinaturaPlanoProximo) ? tenant.assinaturaPlanoProximo : inicial.plano;
    inicial.ciclo = tenant.assinaturaCicloProximo ? CICLO(tenant.assinaturaCicloProximo) : inicial.ciclo;
  }
  return (
    <>
      {pacientesAMais > 0 && (
        <section aria-labelledby="essencial-nao-cabe" className="space-y-2 rounded-3xl border border-borda bg-cartao p-5">
          <p id="essencial-nao-cabe">{preencher(M.essencialNaoCabe, { n: pacientesAMais })}</p>
          <ul className="space-y-2">
            {paraArquivar.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3">
                <span>{p.nome}</span>
                <form action={arquivarPacienteAction.bind(null, p.id)}>
                  <button type="submit" aria-label={`${M.arquivar} ${p.nome}`} className="inline-flex min-h-11 items-center rounded-full border border-campo bg-cartao px-4 hover:bg-linha">
                    {M.arquivar}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      <FormularioDePagamento
        acao={pagarAction}
        modo={emAtraso ? 'trocarForma' : 'novo'}
        inicial={inicial}
        pedirDocumento={pedirDocumento}
        essencialBloqueado={pacientesAMais > 0}
        avisoDoTeste={avisoDoTeste}
      />
    </>
  );
}
