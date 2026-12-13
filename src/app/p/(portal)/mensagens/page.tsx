import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AtualizarAoProcessar } from '@/components/mensagens/atualizar-ao-processar';
import { MedidaDoRodape } from '@/components/mensagens/medida-do-rodape';
import { ProvedorDaLeitura } from '@/components/mensagens/leitura';
import { CabecalhoDaConversa, inicialDoNome } from '@/components/portal/cabecalho-conversa';
import { requirePaciente } from '@/lib/paciente-session';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { erroDoUpload, MSG_PORTAL_MENSAGENS, RISCO_DO_TEXTO_FIXO } from '@/modules/mensagens/constantes';
import { minhaConversa } from '@/modules/mensagens/conversa';
import { CABECALHO_SOCORRO, codigoDoSocorro } from '@/modules/mensagens/socorro-flash';
import { formatarTelefone } from '@/modules/pacientes/telefone';
import { ComTelefones } from '../plano/ia/texto-fixo';
import { CampoDoPortal, SituacaoDoPortal } from './conversa-portal';
import { ID_AVISO_URGENCIA } from './ids';
import { IconeRelogio } from './icones';
import { ListaDoPortal } from './lista';
import { Socorro } from './socorro';

export const dynamic = 'force-dynamic';
/** O título da aba do navegador. */
export const metadata: Metadata = { title: MSG_PORTAL_MENSAGENS.titulo };

const P = MSG_PORTAL_MENSAGENS;
const LINK = 'inline-flex min-h-11 items-center font-semibold text-link underline';

/**
 * Plano 25, T7 (US-443; RN-449 a RN-452, RN-463, RN-471 a RN-473; §6.2 e §7.3): a conversa no app. Tela de detalhe de Hoje
 * (CabecalhoDetalhe com "Voltar", CH-D15/CH-D48), aberta pelo link "Mensagens" da faixa ou pelo push (`?v=` do consultório:
 * requirePaciente escolhe o vínculo). Abrir lê com auditRead e avança o "lido" do paciente até a última mensagem da
 * nutricionista mostrada (CH-D72, no módulo). No topo: "Conversa com {nome profissional}, nutricionista, {crn}" e os
 * contatos do perfil (RN-471), o aviso de urgência sempre (RN-450) e o horário, quando ligado (RN-451, RN-472). Depois a
 * lista (com o socorro sob a mensagem de risco, RN-449) e o rodapé `sticky` com a região viva sempre montada e o campo.
 * Só recados (sem a conversa liberada) ou pausada: o texto no rodapé, no lugar do campo. Nunca no cache do service worker
 * (RN-473).
 */
export default async function Mensagens({ searchParams }: PageProps<'/p/mensagens'>) {
  const { ctx, tenant } = await requirePaciente('/p/mensagens');
  const sp = await searchParams;
  const antes = typeof sp.antes === 'string' ? sp.antes : undefined;
  const { estado, horario, mensagens, haAnteriores, ultimaLida, vistoEm, temRecado } = await minhaConversa(ctx, { antes });
  const liberada = estado.liberadaEm !== null;
  // /code-review do PR 2 (nit 3): a regra do link "Mensagens" da faixa (`mensagensNaFaixa`) — sem a conversa liberada e sem
  // recado não há o que mostrar ("só recados" seria falso)
  if (!liberada && !temRecado) redirect('/p/inicio');
  const podeEnviar = liberada && !estado.pausada && estado.titular === 'ativo';
  // §6.2 v0.3: o `?erro=` do envio sem JS (códigos fechados; fora da lista, nada) — junto ao campo ou, sem campo, na região
  const erroDaUrl = erroDoUpload('portal', sp.erro);
  // CH-D84 (/code-review do PR 3, CR-1): o socorro da recusa sem JS — o código do cookie flash da rota da foto, que o proxy
  // repassa no cabeçalho interno (o do cliente nunca chega) e apaga; conferido de novo contra a lista fechada; só com o erro
  const socorroDaRecusa = erroDaUrl ? codigoDoSocorro((await headers()).get(CABECALHO_SOCORRO)) : null;
  const minhas = mensagens.filter((m) => m.minha).map((m) => m.id);
  // revisão da T8b (I9): com foto ou anexo em processamento na tela, a consulta leve refaz a página quando ele termina
  const emProcessamento = mensagens.filter((m) => m.anexo?.status === 'processando').map((m) => m.id);
  const ultima = mensagens.at(-1)?.id ?? null;
  const nomeDaNutri = tenant.nomeProfissional || P.nutricionistaPadrao;
  // layout B: a situação do cabeçalho só com dado que existe (Plano 25): a pausa e o horário de atendimento — nunca presença
  const situacao = estado.pausada
    ? { texto: P.situacao.pausada, tom: 'aviso' as const }
    : podeEnviar && horario.horarioAtivo && horario.faixas.length > 0
      ? horario.foraDoHorario
        ? { texto: P.situacao.foraDoHorario, tom: 'aviso' as const }
        : { texto: P.situacao.emHorario, tom: 'ok' as const }
      : null;
  // "Visto HH:MM": a hora do marcador do consultório no fuso do consultório
  const vistoHora = vistoEm ? partesNoFuso(vistoEm, tenant.fuso).hora : null;
  const contatos = [
    tenant.contatoEmail ? { href: `mailto:${tenant.contatoEmail}`, texto: tenant.contatoEmail } : null,
    tenant.contatoTelefoneE164 ? { href: `tel:${tenant.contatoTelefoneE164}`, texto: formatarTelefone(tenant.contatoTelefoneE164) } : null,
  ].filter((c) => c !== null);

  return (
    // um contêiner só: o Next rola a navegação até o primeiro elemento da página, e pula o `sticky` (o cabeçalho) — a página das
    // anteriores (`?antes=`) abriria rolada até o `<main>`; com o contêiner na frente, o topo fica no topo
    <div className="flex flex-1 flex-col">
      {/* rodada da T7: sem o selo "Offline — exibindo última versão" (aqui nada vem de cópia; sem rede, a região avisa) */}
      <CabecalhoDaConversa titulo={P.titulo} nome={nomeDaNutri} situacao={situacao} voltar={{ href: '/p/inicio', secao: 'Hoje' }} />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-3 px-3.5 pt-3 [--rodape:24rem]">
        <div className="space-y-2">
          {tenant.nomeProfissional && tenant.crn && <p className="text-sm text-suave">{P.conversaCom(tenant.nomeProfissional, tenant.crn)}</p>}
          {contatos.length > 0 && (
            <ul className="flex flex-wrap gap-x-4">
              {contatos.map((c) => (
                <li key={c.href}>
                  <a href={c.href} className={`${LINK} wrap-anywhere`}>
                    {c.texto}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {/* RN-450: sempre, como texto (não um aviso que some); descreve o campo (rodada da T7, I1) */}
          <p id={ID_AVISO_URGENCIA} className="rounded-2xl border-2 border-erro bg-erro-fundo p-3 text-texto">
            <ComTelefones texto={P.avisoUrgencia} />
          </p>
          {/* o horário só com o envio aberto: na conversa pausada, "fica guardada e será lida…" enganaria */}
          {podeEnviar && horario.horarioAtivo && (
            <div className="flex items-start gap-2 rounded-2xl border border-aviso bg-aviso-fundo p-3 text-texto">
              <span className="mt-0.5 text-aviso">
                <IconeRelogio />
              </span>
              <div className="space-y-1">
                {horario.faixas.length === 0 ? <p>{P.semHorario}</p> : <p>{P.horario(horario.resumo)}</p>}
                {horario.foraDoHorario && <p>{P.foraDoHorario}</p>}
              </div>
            </div>
          )}
        </div>

        {/* molde da rodada da T6b (C1): sem `key` — a página que refaz não remonta o campo nem a região viva */}
        <ProvedorDaLeitura minhas={minhas} ultimaLida={ultimaLida}>
          <div className="flex-1 space-y-3">
            {haAnteriores && mensagens[0] && (
              <p className="text-center">
                <Link href={`/p/mensagens?antes=${mensagens[0].id}`} prefetch={false} className={LINK}>
                  {P.verAnteriores}
                </Link>
              </p>
            )}
            {mensagens.length === 0 && podeEnviar && <p className="text-suave">{P.vazio}</p>}
            <ListaDoPortal mensagens={mensagens} fuso={tenant.fuso} inicial={inicialDoNome(nomeDaNutri)} vistoHora={vistoHora} vistoNoId={ultimaLida} />
            {emProcessamento.length > 0 && <AtualizarAoProcessar url={`/api/p/mensagens/processando?ids=${emProcessamento.join(',')}`} total={emProcessamento.length} />}
          </div>
          <div id="rodape-da-conversa" className="sticky bottom-0 -mx-3.5 space-y-2 border-t border-borda bg-fundo px-3.5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <MedidaDoRodape />
            <SituacaoDoPortal depois={ultima} consultar={antes === undefined} abrirNoFim={antes === undefined} aviso={podeEnviar ? '' : (erroDaUrl ?? '')} />
            {/* CH-D84: sem o campo (a conversa pausada no meio), o socorro da recusa fica junto ao aviso da região */}
            {!podeEnviar && socorroDaRecusa && <Socorro risco={RISCO_DO_TEXTO_FIXO[socorroDaRecusa]} recusa />}
            {/* rodada da T7 (I1): só recados ou pausada — o texto no lugar do campo (a tela abre no fim, nunca o esconde) */}
            {/* /code-review do PR 2 (I2): o envio a partir de `?antes=` leva à conversa sem `?antes=` (a mensagem nova aparece) */}
            {podeEnviar ? (
              <CampoDoPortal erroInicial={erroDaUrl} socorroInicial={socorroDaRecusa} naAnterior={antes !== undefined} comExames={Boolean(tenant.examesPacienteAtivadoEm)} />
            ) : !liberada ? (
              <p className="rounded-2xl bg-cartao p-3">{P.soRecados}</p>
            ) : estado.pausada ? (
              <p className="rounded-2xl border border-aviso bg-aviso-fundo p-3">{P.pausada}</p>
            ) : null}
          </div>
        </ProvedorDaLeitura>
      </main>
    </div>
  );
}
