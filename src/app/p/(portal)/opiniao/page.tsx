import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { CARTAO, CORPO } from '@/components/portal/estilos';
import { MSG_G } from '@/components/portal/textos';
import { requirePaciente } from '@/lib/paciente-session';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import {
  AUTORIZACAO_OPINIAO_VERSAO,
  MSG_DO_RETORNO,
  MSG_OPINIAO_PACIENTE as MSG,
  numeroDaVersao,
  RETORNOS_DA_OPINIAO,
  rotuloDaVersao,
  TELA_DA_OPINIAO,
  textoDaAutorizacao,
} from '@/modules/site/constantes';
import { minhaOpiniao, MSG_DO_MOTIVO } from '@/modules/site/opinioes';
import { CARTAO_DA_OPINIAO, CartaoDaOpiniao, retornoDaBusca } from './cartao';
import { AcaoDaOpiniao, OpiniaoForm, RetornoNaTela } from './opiniao-form';

export const dynamic = 'force-dynamic';

/**
 * Plano 28 (US-565, US-566, RN-574 a RN-581, §7.4): "Sua opinião sobre o atendimento" — tela de detalhe de "Eu" (marca a
 * seção pelo `tambem`, RN-191). A leitura é `minhaOpiniao` (com `auditRead`, a única do portal que lê a opinião, RN-598).
 * Sem opinião: o motivo de não poder opinar (pedido desligado, idade, sem atendimento) ou o formulário. Com opinião: a
 * opinião enviada, a situação, a resposta da nutricionista (sempre no app, RN-581), o formulário de alteração e, sem
 * portão de configuração (SP-D41), "Retirar autorização de publicar" e "Apagar minha opinião". O retorno vem só da lista
 * fechada do `?ok=` (nunca o texto da URL), anunciado só depois de uma ação desta página (`&t=`, interface I1/M6).
 * Exige o termo do app aceito (como todo o portal); com ele pendente, a visão mínima é `/p/termo/opiniao` (normas I-2).
 *
 * Normas I-3 / interface M2: a caixa só nasce marcada com a autorização da versão vigente; com a de um texto anterior,
 * nasce desmarcada, com a nota de que a autorização anterior continua valendo (o formulário manda `manter`).
 */
export default async function OpiniaoPage({ searchParams }: PageProps<'/p/opiniao'>) {
  const { ctx, tenant } = await requirePaciente(TELA_DA_OPINIAO);
  const [dados, busca] = await Promise.all([minhaOpiniao(ctx), searchParams]);
  const retorno = retornoDaBusca(busca, RETORNOS_DA_OPINIAO, MSG_DO_RETORNO);
  const o = dados.opiniao;
  const anterior = o?.autorizacaoVersao && o.autorizacaoVersao !== AUTORIZACAO_OPINIAO_VERSAO ? (rotuloDaVersao(o.autorizacaoVersao) ?? numeroDaVersao(o.autorizacaoVersao)) : null;
  const autorizacao = {
    versao: AUTORIZACAO_OPINIAO_VERSAO,
    paragrafos: textoDaAutorizacao(AUTORIZACAO_OPINIAO_VERSAO, dados.nomeProfissional) ?? [],
    rotulo: rotuloDaVersao(AUTORIZACAO_OPINIAO_VERSAO) ?? '',
    anterior,
  };
  const comum = { noSite: dados.noSite, nomeProfissional: dados.nomeProfissional, nomeComIniciais: dados.nomeComIniciais, autorizacao };
  return (
    <>
      <CabecalhoDetalhe titulo={MSG.titulo} voltar={{ href: '/p/perfil', secao: MSG_G.titulos.eu }} />
      <main className={CORPO}>
        <RetornoNaTela texto={retorno.texto} marca={retorno.marca} />
        {o ? (
          <>
            <CartaoDaOpiniao opiniao={o} noSite={dados.noSite} fuso={tenant.fuso} />
            {o.resposta && (
              <section aria-labelledby="opiniao-resposta" className={CARTAO_DA_OPINIAO}>
                <h2 id="opiniao-resposta" className="font-portal-titulo text-lg font-extrabold">
                  {MSG.respostaDe(dados.nomeProfissional)}
                </h2>
                <p className="whitespace-pre-line">{o.resposta.texto}</p>
                <p className="text-sm text-suave">{formatarDataNoFuso(o.resposta.em, tenant.fuso)}</p>
              </section>
            )}
            <OpiniaoForm
              key={`${o.nota}|${o.comentario ?? ''}|${o.autorizacaoVersao ?? ''}|${o.mostrarComo}`}
              modo="alterar"
              {...comum}
              inicial={{ nota: String(o.nota), comentario: o.comentario ?? '', autorizar: o.autorizacaoVersao === AUTORIZACAO_OPINIAO_VERSAO, mostrarComo: o.mostrarComo }}
            />
            {o.autorizacaoVersao && <AcaoDaOpiniao tipo="retirar" falhou={MSG.falhouRetirar} />}
            <AcaoDaOpiniao tipo="apagar" falhou={MSG.falhouApagar} />
          </>
        ) : dados.motivo ? (
          <p className={CARTAO}>{MSG_DO_MOTIVO[dados.motivo]}</p>
        ) : (
          <OpiniaoForm modo="enviar" {...comum} inicial={{ nota: '', comentario: '', autorizar: false, mostrarComo: 'anonimo' }} />
        )}
      </main>
    </>
  );
}
