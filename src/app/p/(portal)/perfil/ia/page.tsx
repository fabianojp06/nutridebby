import { redirect } from 'next/navigation';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { CARTAO, CORPO } from '@/components/portal/estilos';
import { MSG_G } from '@/components/portal/textos';
import { Botao, BotaoLink } from '@/components/ui/botao';
import { TextoLegalView } from '@/components/texto-legal';
import { getEnv } from '@/env';
import { requirePaciente } from '@/lib/paciente-session';
import { blocoIaDoApp } from '@/modules/ia/autorizacao';
import { MSG_AUTORIZACAO } from '@/modules/ia/constantes';
import { configIA } from '@/modules/ia/modo';
import { responsavelDoTenant, textoDaAutorizacao, textoExibido, versaoDaAutorizacaoPara } from '@/modules/ia/textos-legais';
import { autorizarIaAction } from '../actions';

export const dynamic = 'force-dynamic';

/**
 * US-106 "Ler e autorizar": a autorização numa página própria, com o texto inteiro e em destaque, separada do termo do app
 * (art. 33, VIII; C12). Só com algo a decidir (IA ativa no consultório do vínculo aberto, perfil completo, não vigente);
 * senão volta a Eu. "Agora não" não grava nada (volta a Eu, na âncora do bloco de IA, com "Tudo bem…"). Plano 16: tela de detalhe de Eu, com o
 * cabeçalho compacto e "Voltar para Eu" (como "Meus documentos"). O "Autorizo…" leva o texto mostrado (versão, usos e
 * destino, `textoExibido`) à ação, que o confere com o de agora antes de gravar (RN-107, revisão da T6).
 */
export default async function AutorizacaoIa() {
  const { ctx, tenant } = await requirePaciente('/p/perfil/ia');
  const ia = configIA(getEnv());
  const bloco = await blocoIaDoApp(ctx, tenant, ia);
  const responsavel = responsavelDoTenant(tenant);
  // Plano 21B (RN-656): com a 1.2 oferecida, a 1.1 vigente (faltamUsos) ainda pode decidir; sem uso a mais, volta a Eu como sempre
  const jaTemTudo = bloco?.situacao.tipo === 'vigente' && bloco.situacao.faltamUsos.length === 0;
  if (!bloco?.podeDecidir || jaTemTudo || !responsavel || !ia.destino) redirect('/p/perfil');
  const texto = textoDaAutorizacao(versaoDaAutorizacaoPara(tenant).versao, { ...responsavel, destino: ia.destino, canal: 'app' });
  if (!texto) redirect('/p/perfil');
  return (
    <>
      <CabecalhoDetalhe titulo={MSG_AUTORIZACAO.blocoTitulo} voltar={{ href: '/p/perfil', secao: MSG_G.titulos.eu }} />
      <main className={CORPO}>
        <p className="text-suave">{tenant.nomeExibicao}</p>
        <section className={`${CARTAO} space-y-3`}>
          <TextoLegalView texto={texto} id="autorizacao-ia" nivel="h2" classeTitulo="font-portal-titulo text-lg font-extrabold" />
        </section>
        <div className="flex flex-wrap gap-3">
          <form action={autorizarIaAction.bind(null, tenant.id, textoExibido(ia.destino, tenant))}>
            <Botao>{MSG_AUTORIZACAO.autorizo}</Botao>
          </form>
          <BotaoLink href="/p/perfil?ia=agora-nao#eu-ia" variante="secundario">
            {MSG_AUTORIZACAO.agoraNao}
          </BotaoLink>
        </div>
      </main>
    </>
  );
}
