import Link from 'next/link';
import { MensagemComFoco } from '@/components/mensagem-com-foco';
import { Botao, BotaoLink } from '@/components/ui/botao';
import { Selo } from '@/components/ui/selo';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_NOTAS } from '@/modules/tarefas/constantes';
import { listarNotas } from '@/modules/tarefas/notas';
import { AbasDeTarefas } from '../abas';
import { marcadorDaUrl } from '../url';
import { fixarNotaAction } from './actions';
import { AvisoDasNotas } from './aviso';
import { erroDaLista, textoDaAtualizacao, textoDoOkDaNota } from './url';

export const dynamic = 'force-dynamic';

const M = MSG_NOTAS;

/**
 * US-602 (§4.1, §7, RN-610, TN-D57, TN-D58): a lista de Notas — abas, h1 com "Nova nota", o aviso fixo numa caixa neutra, a
 * região da mensagem (sempre montada, recebe o foco com `?ok=`) e os cartões: título (link para a nota), a prévia em 3
 * linhas, "Atualizada em …", o selo "Fixada" e "Fixar no topo"/"Desafixar" (um formulário POST por cartão, com o nome
 * acessível "{ação}: {título}"). Com 10 fixadas, a action volta com `?erro=fixadas&nota={id}` e o texto aparece junto do
 * cartão, ligado ao botão por aria-describedby, e recebe o foco. Sem paciente, sem auditRead (TN-D20).
 */
export default async function NotasPage({ searchParams }: PageProps<'/painel/tarefas/notas'>) {
  const { ctx, tenant } = await requireNutri('/painel/tarefas/notas');
  const sp = await searchParams;
  const lista = await listarNotas(ctx);
  const marcador = marcadorDaUrl(sp.envio);
  const erro = erroDaLista(sp.erro, sp.nota);
  // o limite vai junto do cartão; se a nota não está na lista (apagada no meio), para a região do topo
  const noCartao = erro?.nota && lista.some((n) => n.id === erro.nota) ? erro.nota : null;
  const topo = textoDoOkDaNota(sp.ok) ? { texto: textoDoOkDaNota(sp.ok), tipo: 'ok' as const } : erro && !noCartao ? { texto: erro.texto, tipo: 'erro' as const } : { texto: '', tipo: 'ok' as const };
  return (
    <>
      <AbasDeTarefas atual="notas" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="titulo-notas" tabIndex={-1} className="font-titulo text-2xl font-semibold">
          {M.titulo}
        </h1>
        <BotaoLink href="/painel/tarefas/notas/nova">{M.nova}</BotaoLink>
      </div>
      <AvisoDasNotas />
      <MensagemComFoco texto={topo.texto} tipo={topo.tipo} marcador={marcador} />
      {lista.length === 0 ? (
        <p>{M.vazia}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {lista.map((n) => {
            const acao = n.fixada ? M.fixar.desafixar : M.fixar.fixar;
            const idDoErro = `erro-fixar-${n.id}`;
            const comErro = noCartao === n.id;
            return (
              <li key={n.id} className="flex min-w-0 flex-col gap-2 rounded-3xl border border-borda bg-cartao p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="min-w-0 flex-1 font-semibold">
                    <Link href={`/painel/tarefas/notas/${n.id}`} className="break-words text-link underline">
                      {n.titulo}
                    </Link>
                  </h2>
                  {n.fixada && <Selo>{M.fixar.selo}</Selo>}
                </div>
                <p className="line-clamp-3 whitespace-pre-line break-words">{n.previa}</p>
                <p className="text-sm text-suave">{textoDaAtualizacao(n.atualizadaEm, tenant.fuso)}</p>
                <form action={fixarNotaAction} className="mt-auto">
                  <input type="hidden" name="id" value={n.id} />
                  <input type="hidden" name="fixar" value={n.fixada ? '0' : '1'} />
                  <Botao type="submit" variante="secundario" aria-label={M.fixar.rotulo(acao, n.titulo)} aria-describedby={comErro ? idDoErro : undefined}>
                    {acao}
                  </Botao>
                </form>
                {comErro && <MensagemComFoco id={idDoErro} texto={erro!.texto} tipo="erro" marcador={marcador} />}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
