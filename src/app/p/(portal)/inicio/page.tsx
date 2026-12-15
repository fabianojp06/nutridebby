import Link from 'next/link';
import { BarraDeAcoes } from '@/components/portal/barra-de-acoes';
import { CabecalhoSecao } from '@/components/portal/cabecalho-secao';
import { MiniJornada } from '@/components/portal/mini-jornada';
import { NavInferior } from '@/components/portal/nav-inferior';
import { MSG_G } from '@/components/portal/textos';
import { getEnv } from '@/env';
import { requirePaciente } from '@/lib/paciente-session';
import { GUIA_PORTAL } from '@/modules/ajuda/portal';
import { configIA } from '@/modules/ia/modo';
import { entradaDoPaciente } from '@/modules/ia/nutri-paciente/estado';
import { temLembretes } from '@/modules/lembretes/paciente';
import { chaveDoRegistro } from '@/modules/metas/constantes';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { pesquisaAberta } from '@/modules/nps/paciente';
import { lerGuia } from '@/modules/plataforma/preferencias';
import { dataCompletaDaFaixa } from '@/modules/portal/datas-portal';
import { faixaDeHoje } from '@/modules/portal/hoje';
import { muralDoPaciente } from '@/modules/portal/mural';
import { MSG_MURAL, saudacao } from '@/modules/portal/mural-regras';
import { baseDoProgresso } from '@/modules/portal/progresso-dia-regras';
import { mensagensDaFaixa, molduraComExames } from '../../moldura';
import { AtualizarAoVoltar } from './atualizar-ao-voltar';
import { CardMetas } from './card-metas';
import { CardPesquisa } from './card-pesquisa';
import { CardQuestionario } from './card-questionario';
import { CartoesDoAparelho } from './cartoes-do-aparelho';
import { ConviteIaNutri } from './convite-ia-nutri';
import { GuiaDoPortal } from './guia-do-portal';
import { MuralLista } from './mural-lista';
import { AtalhosDoDia, CartaoDeProgresso, PainelDoDia } from './painel-do-dia';

export const dynamic = 'force-dynamic';

/**
 * Proposta B (13/12/2026; Plano 16, RN-220 a RN-224): Hoje = cabeçalho claro (data, "Bom dia, {nome}", conversa), cartão de
 * progresso do dia (anel, sequência, 7 pontos), atalhos Refeições e Metas, os cartões de atenção (questionário, manual, convites,
 * aparelho), as ações, "Metas de hoje", a mini-jornada e o mural em cartões compactos, com as seções numa barra embaixo.
 * Plano 16 (US-191, §4.3): Hoje — a faixa com a saudação e a mini-jornada, o mural do consultório (leitura: nada é
 * gravado para ele existir; não é chat, RN-193), os cartões do aparelho e a barra de ações. O mural e a faixa em duas
 * transações curtas (D2; a faixa leva a mini-jornada, o aviso e a seção "Exames": faixaDeHoje, P08-13). O manual guiado do portal (T14, RN-212): o progresso é o da conta da sessão (`lerGuia` com o
 * `userId` de requirePaciente, CLAUDE.md regra 1); `?tour=portal-novidades` abre o tour ("Ver o tour de novo" de /p/ajuda).
 * Plano 15 (§7.8): o convite da IA Nutri, só com a entrada `decidir` (liberado pela nutricionista e ainda sem decisão).
 * Plano 17 (Tarefa 6): com lembretes ligados (`temLembretes`), o cartão de notificações fala dos lembretes.
 * Plano 27 (§4.7, QP-D41): o card "Questionário para responder" no topo do `main`, lido na transação da faixa (sem auditRead).
 * Plano 27 (T8, US-529): o card "Metas de hoje" depois dos cartões do aparelho, lido na mesma transação (um auditRead de
 * `metas` só com metas, RN-548). A chave é o que o servidor leu, o dia e os registros (`chaveDoRegistro`, T8d): o
 * `router.refresh` da volta ao app (AtualizarAoVoltar) remonta o card quando os registros ou o dia mudam — também com os
 * mesmos valores num dia novo —; o toque, não (estado local, o foco fica no botão). O `hoje` vai em cada pedido (a guarda
 * da virada no servidor, com o card visível à meia-noite).
 */
export default async function Hoje({ searchParams }: PageProps<'/p/inicio'>) {
  const acesso = await requirePaciente('/p/inicio');
  const { ctx, tenant, vinculo, data } = acesso;
  const agora = new Date();
  const hoje = hojeNoFuso(tenant.fuso, agora);
  const [mural, { mini, jaUsava, exames, questionarios, metas, diasComRegistro }, progresso, entradaIaNutri, comLembretes, mensagens, { tour }, pesquisa] = await Promise.all([
    muralDoPaciente(ctx, tenant, agora),
    faixaDeHoje(ctx, tenant, agora, hoje),
    lerGuia(data.user.id),
    entradaDoPaciente(ctx, tenant, configIA(getEnv())),
    temLembretes(ctx),
    mensagensDaFaixa(ctx), // Plano 25: o atalho para a conversa
    searchParams,
    pesquisaAberta(ctx), // PD-135 (RN-NPS-07): só id e prazo, sem auditRead
  ]);
  const moldura = molduraComExames(tenant, exames, mensagens);
  const titulo = MSG_G.titulos.hoje(saudacao(partesNoFuso(agora, tenant.fuso).minutos), mural.primeiroNome);
  const base = baseDoProgresso(mural.paraProgresso, metas, diasComRegistro, hoje, agora);
  return (
    <>
      <CabecalhoSecao marca={moldura.marca} titulo={titulo} data={dataCompletaDaFaixa(hoje)} mensagens={moldura.mensagens} />
      <main data-guia="mural" className="flex-1 space-y-4 px-4 pb-4 pt-2">
        <PainelDoDia base={base} metasIniciais={metas}>
          <CartaoDeProgresso />
          <CardQuestionario abertos={questionarios} fuso={tenant.fuso} />
          <CardPesquisa pesquisa={pesquisa} fuso={tenant.fuso} />
          <GuiaDoPortal progresso={progresso} abrir={tour === GUIA_PORTAL.id} jaUsava={jaUsava} />
          {entradaIaNutri === 'decidir' && <ConviteIaNutri dono={vinculo.patientId} />}
          <CartoesDoAparelho conta={data.user.id} dono={vinculo.patientId} chavePublica={getEnv().VAPID_PUBLIC_KEY ?? null} comLembretes={comLembretes} />
          <AtalhosDoDia />
          <BarraDeAcoes exames={Boolean(tenant.examesPacienteAtivadoEm)} podeAgendar={mini.podeAgendar} />
          <CardMetas key={chaveDoRegistro(hoje, metas)} metas={metas} hoje={hoje} />
        </PainelDoDia>
        <MiniJornada variante="cartao" linha1={mini.linha1} linha2={mini.linha2} complemento={mini.complemento} pontos={mini.pontos} fuso={tenant.fuso} />
        <h2 className="font-portal-titulo px-1 pt-2 text-lg font-extrabold">{MSG_MURAL.titulo}</h2>
        {/* antes do mural, como sempre foi: quatro cartões (IA Nutri, notificações, instalar, opinião) levam o foco para este id quando somem */}
        <p>
          <Link id="ver-todo-diario" href="/p/diario" className="inline-flex min-h-11 items-center font-semibold text-link underline">{MSG_MURAL.verTodoDiario}</Link>
        </p>
        <MuralLista mural={mural} fuso={tenant.fuso} dono={vinculo.patientId} />
        <p className="text-sm text-suave">{MSG_MURAL.rodape}</p>
      </main>
      <NavInferior secoes={moldura.secoes} atual="/p/inicio" />
      <AtualizarAoVoltar />
    </>
  );
}
