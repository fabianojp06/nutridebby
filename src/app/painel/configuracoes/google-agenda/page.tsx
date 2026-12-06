import { MensagemComFoco } from '@/components/mensagem-com-foco';
import { Aviso } from '@/components/ui/aviso';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { Botao, classeDoBotao } from '@/components/ui/botao';
import { Selo } from '@/components/ui/selo';
import { getEnv } from '@/env';
import { agora as agoraDoApp } from '@/lib/agora';
import { requireNutri } from '@/lib/tenant-session';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { credenciaisDoGoogle } from '@/modules/google-agenda/ambiente';
import { lerConexao } from '@/modules/google-agenda/conexao';
import {
  FALHA_AVISA_APOS_HORAS,
  MSG_GOOGLE,
  textoAgendaAntiga,
  textoConectado,
  textoConectadoPor,
  textoFalhaDesde,
  textoUltimoEnvio,
} from '@/modules/google-agenda/constantes';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { desconectarAction, enviarAgoraAction } from './actions';
import { AtualizarConexao } from './atualizar-conexao';
import { NomeForm } from './nome-form';
import { marcadorDaUrl, okDaUrl, textoDoErro, textoDoOk, TELA_DO_GOOGLE } from './url';

export const dynamic = 'force-dynamic';

const M = MSG_GOOGLE;
const SECAO = 'space-y-3 rounded-3xl border border-borda bg-cartao p-5';

/** "05/12/2026 às 14:30" no fuso do consultório (RNF-12). */
const quando = (iso: string, fuso: string) => `${formatarDataNoFuso(iso, fuso)} às ${partesNoFuso(new Date(iso), fuso).hora}`;

/**
 * Plano 29 (US-606 a US-611, spec §7): a tela do Google Agenda — "Como funciona", os quatro estados da conexão (não conectada,
 * `ativa`, `reconectar`, `desconectando`), "Indisponível" sem as credenciais (RN-629), o nome do paciente e o desligar. Só a
 * nutricionista (a recepção cai em "Sem permissão" no `requireNutri`, US-613). O e-mail Google aparece só aqui (RN-634).
 */
export default async function GoogleAgendaPage({ searchParams }: PageProps<'/painel/configuracoes/google-agenda'>) {
  const { ctx, tenant } = await requireNutri(TELA_DO_GOOGLE);
  const sp = await searchParams;
  const disponivel = credenciaisDoGoogle(getEnv()) !== null;
  const c = await lerConexao(ctx);
  const erro = textoDoErro(sp.erro);
  const ok = okDaUrl(sp.ok);
  const agora = agoraDoApp().getTime();
  const falhaLonga = c.estado === 'ativa' && !!c.falhandoDesde && agora - new Date(c.falhandoDesde).getTime() > FALHA_AVISA_APOS_HORAS * 3_600_000;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">{M.titulo}</h1>
      <MensagemComFoco texto={erro || textoDoOk(sp.ok)} tipo={erro ? 'erro' : 'ok'} marcador={marcadorDaUrl(sp.envio)} />
      {sp.outra === '1' && c.estado === 'ativa' && <Aviso tipo="aviso" papel="nenhum">{M.outraConta}</Aviso>}

      <section aria-labelledby="como" className={SECAO}>
        <h2 id="como" className="font-titulo text-lg font-semibold">{M.secoes.comoFunciona}</h2>
        <p className="break-words">{M.comoFunciona}</p>
        <p className="break-words">{M.semNome}</p>
        <p className="break-words">{M.local}</p>
      </section>

      {!disponivel ? (
        <p role="status" className="break-words">{M.indisponivel}</p>
      ) : c.estado === 'nao_conectado' ? (
        <section className={SECAO}>
          {/* C-611: o Google é outro site, e a rota grava o cookie do estado: <a>, não next/link */}
          <a href="/api/painel/google-agenda/conectar" className={classeDoBotao()}>{M.conectar}</a>
        </section>
      ) : c.estado === 'desconectando' ? (
        <section className={SECAO}>
          <p role="status" className="break-words">{M.ok.desconectando}</p>
          <AtualizarConexao modo="desconectando" ultimoEnvioEm={null} />
        </section>
      ) : (
        <>
          <section aria-labelledby="conexao" data-guia="google-conexao" className={SECAO}>
            <h2 id="conexao" className="flex flex-wrap items-center gap-2 font-titulo text-lg font-semibold">
              {c.estado === 'reconectar' ? <Selo variante="alerta">{M.reconectar.selo}</Selo> : 'Conexão'}
            </h2>
            {c.estado === 'reconectar' && (
              <Aviso tipo="erro" papel="nenhum">{c.motivo ? M.reconectar[c.motivo] : M.reconectar.token_revogado}</Aviso>
            )}
            <ul className="space-y-1 break-words">
              <li>{textoConectado(c.googleEmail!, formatarDataNoFuso(c.conectadoEm!, tenant.fuso))}</li>
              {c.conectadoPor?.nome && <li>{textoConectadoPor(c.conectadoPor.nome)}</li>}
              <li>{M.agendaNoGoogle}</li>
              <li>{c.ultimoEnvioEm ? textoUltimoEnvio(quando(c.ultimoEnvioEm, tenant.fuso)) : M.ultimoEnvioNunca}</li>
            </ul>
            {falhaLonga && <Aviso tipo="aviso" papel="nenhum">{textoFalhaDesde(quando(c.falhandoDesde!, tenant.fuso))}</Aviso>}
            {c.estado === 'reconectar' && c.outraUsuaria && c.conectadoPor?.nome && <p className="break-words">{textoAgendaAntiga(c.conectadoPor.nome)}</p>}
            {c.estado === 'reconectar' ? (
              <a href="/api/painel/google-agenda/conectar" className={classeDoBotao()}>{M.conectarDeNovo}</a>
            ) : (
              <form action={enviarAgoraAction}>
                <Botao type="submit">{M.enviarAgora}</Botao>
              </form>
            )}
            {ok === 'enviando' && c.estado === 'ativa' && <AtualizarConexao modo="envio" ultimoEnvioEm={c.ultimoEnvioEm ?? null} />}
          </section>

          {c.estado === 'ativa' && (
            <section aria-labelledby="nome" data-guia="google-nome" className={SECAO}>
              <h2 id="nome" className="font-titulo text-lg font-semibold">{M.secoes.nome}</h2>
              <NomeForm ligado={!!c.enviarNome} />
            </section>
          )}

          <section aria-labelledby="desconectar" className={SECAO}>
            <h2 id="desconectar" className="sr-only">{M.desconectar}</h2>
            <p className="break-words">{M.avisoOutroConsultorio}</p>
            <form action={desconectarAction}>
              <ConfirmarBotao mensagem={M.confirmarDesconectar} className={classeDoBotao('secundario')}>
                {M.desconectar}
              </ConfirmarBotao>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
