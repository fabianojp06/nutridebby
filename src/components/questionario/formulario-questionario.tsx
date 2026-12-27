'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { linkDaRecusa, recusaDoPortal } from '@/app/p/recusa-api';
import { ehNavegacaoInterna } from '@/app/painel/planos/editor/navegacao';
import { Botao } from '@/components/ui/botao';
import { Carregando } from '@/components/ui/carregando';
import { validarRespostas, type Pergunta } from '@/modules/pacientes/anamnese-tipos';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';

type Valor = string | string[];
type Props = {
  perguntas: Pergunta[];
  /** A rota de API que recebe `{ respostas }` (POST): `/api/p/questionarios/{id}` no app, `/api/questionario/{token}` no link. */
  endpoint: string;
  /** No app, a tela para onde o login volta (a recusa da sessão, `recusaDoPortal`); no link, null (sem sessão). */
  volta: string | null;
};

/** true só no cliente depois da hidratação (no servidor e na hidratação, false) — sem setState em efeito. */
const semInscricao = () => () => {};
const vazio = (v: Valor | undefined) => v === undefined || (typeof v === 'string' ? !v.trim() : v.length === 0);
const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

/** As mensagens da rota (`{ estado, erro }` dos estados do envio e das recusas, `{ erros }` de campo). */
type Corpo = { ok?: boolean; estado?: unknown; erro?: unknown; erros?: Record<string, string> };

/**
 * RN-527 / RN-559: a resposta da rota que fecha o formulário de vez — o envio já foi respondido ou não está mais aberto
 * (409), o link deixou de valer (410) ou, no app, o envio não é deste paciente (404 com `estado`). Devolve o texto final da
 * §6.2 (no envio fechado, `fechadoNoEnvio`: o digitado não foi enviado, decisão de 24/11), ou null quando dá para tentar de novo (erro de campo, 429, rede, servidor).
 * O texto vem do estado, nunca do corpo: a tela não mostra texto arbitrário da rota.
 */
export function estadoFinalDaResposta(status: number, corpo: Corpo): string | null {
  if (status === 409) return corpo.estado === 'respondido' ? M.respondido : M.fechadoNoEnvio;
  if (status === 410) return M.invalido;
  if (status === 404 && typeof corpo.estado === 'string') return M.fechadoNoEnvio;
  return null;
}

/**
 * Plano 27 (US-523, US-524, §4.7, §7, QP-D42, QP-D49): o formulário do questionário, o mesmo no app e no link — controlado
 * (o digitado nunca se perde: erro de campo, falha de rede, sessão vencida ou servidor fora), molde de `anamnese-form.tsx`
 * com alvos ≥ 44 px e `fieldset`/`legend` nas escolhas. Envio por `fetch` à rota de API (nunca o envio nativo: o botão nasce
 * desabilitado até a hidratação, P09-04). Erros: junto de cada campo (`aria-describedby`, `aria-invalid`) e o resumo no topo
 * com links, que recebe o foco. Com resposta digitada, os links internos ("Voltar", faixa, barra) pedem confirmação própria
 * ("Sair sem enviar?…", alvos ≥ 44 px), e o `beforeunload` cobre fechar e recarregar — sem rascunho no aparelho (QP-D42).
 */
export function FormularioQuestionario({ perguntas, endpoint, volta }: Props) {
  const router = useRouter();
  const [valores, setValores] = useState<Record<string, Valor>>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [falha, setFalha] = useState<{ mensagem: string; link: { href: string; texto: string } | null } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  // o envio fechou do outro lado (respondido em outra aba ou pelo link, cancelado, vencido): o formulário sai, com o texto final
  const [final, setFinal] = useState<string | null>(null);
  const [sairPara, setSairPara] = useState<string | null>(null);
  const [focarResumo, setFocarResumo] = useState(0);
  const hidratado = useSyncExternalStore(semInscricao, () => true, () => false);
  const resumo = useRef<HTMLDivElement>(null);
  const sucesso = useRef<HTMLDivElement>(null);
  const dialogo = useRef<HTMLDialogElement>(null);
  const saindo = useRef(false);

  const sujo = !enviado && !final && Object.values(valores).some((v) => !vazio(v));
  const naTela = new Set(perguntas.map((p) => p.id));
  const errosDeCampo = Object.entries(erros).filter(([k]) => naTela.has(k));

  useEffect(() => {
    if (focarResumo) resumo.current?.focus();
  }, [focarResumo]);
  useEffect(() => {
    if (enviado || final) sucesso.current?.focus();
  }, [enviado, final]);
  useLayoutEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (sairPara && !d.open) {
      d.showModal();
      // o foco vai a "Continuar respondendo", nunca ao "Sair" (que descarta): o `autoFocus` do React não vira o atributo
      // `autofocus` num elemento criado no cliente (a navegação suave de Hoje), e o `showModal` focaria o primeiro botão
      d.querySelector<HTMLButtonElement>('[data-continuar]')?.focus();
    }
    if (!sairPara && d.open) d.close();
  }, [sairPara]);

  // QP-D42: fechar a aba ou recarregar com resposta digitada — o aviso do navegador
  useEffect(() => {
    if (!sujo) return;
    const avisar = (e: BeforeUnloadEvent) => {
      if (!saindo.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [sujo]);
  // QP-D42: link interno com resposta digitada — a confirmação própria (captura no document, antes do onClick do <Link>)
  useEffect(() => {
    if (!sujo) return;
    const aoClicar = (e: MouseEvent) => {
      if (saindo.current) return;
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      const link = a instanceof HTMLAnchorElement ? { href: a.href, target: a.target, temDownload: a.hasAttribute('download') } : null;
      if (!link || !ehNavegacaoInterna(e, link, window.location.href)) return;
      e.preventDefault();
      e.stopPropagation();
      setSairPara(link.href);
    };
    document.addEventListener('click', aoClicar, true);
    return () => document.removeEventListener('click', aoClicar, true);
  }, [sujo]);

  const mudar = (id: string, v: Valor) => setValores((x) => ({ ...x, [id]: v }));
  const mostrarErros = (e: Record<string, string>) => {
    setErros(e);
    setFocarResumo((n) => n + 1);
  };

  const enviar = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    setFalha(null);
    // a mesma conferência do servidor (RN-529): obrigatória em branco e valor inválido, sem ida à rede
    const v = validarRespostas(perguntas, valores);
    if (!v.ok) return mostrarErros(v.erros);
    setErros({});
    setEnviando(true);
    try {
      const r = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ respostas: valores }) });
      const corpo = (await r.json().catch(() => ({}))) as Corpo;
      if (r.ok && corpo.ok) {
        saindo.current = true;
        return setEnviado(true);
      }
      // recusa da sessão do portal ({ erro }: 401 expirada, 403 termo/indisponível/escolher) — com o link do login ou da escolha
      const recusa = volta ? recusaDoPortal(r.status, corpo, volta) : null;
      if (recusa) return setFalha({ mensagem: recusa.mensagem, link: linkDaRecusa(recusa) });
      // fechado de vez (409/410): nada mais a enviar daqui — sem o botão, sem o aviso de saída
      const fim = estadoFinalDaResposta(r.status, corpo);
      if (fim) {
        saindo.current = true;
        return setFinal(fim);
      }
      if (corpo.erros && Object.keys(corpo.erros).some((k) => naTela.has(k))) return mostrarErros(corpo.erros);
      if (corpo.erros?.geral) return setFalha({ mensagem: corpo.erros.geral, link: null });
      // os estados do envio (fechado, respondido, link inválido, muitas tentativas): a mensagem da RN-527
      if (typeof corpo.erro === 'string' && corpo.erro.trim() && r.status !== 500) return setFalha({ mensagem: corpo.erro, link: null });
      setFalha({ mensagem: M.falha, link: null });
    } catch {
      setFalha({ mensagem: M.falha, link: null });
    } finally {
      setEnviando(false);
    }
  };

  const sair = () => {
    const destino = sairPara;
    saindo.current = true;
    setSairPara(null);
    if (destino) router.push(destino);
  };

  return (
    <>
      {/* a região viva existe antes do texto (§7): o sucesso, ou o envio fechado do outro lado, é anunciado ao entrar */}
      <div
        ref={sucesso}
        role="status"
        tabIndex={-1}
        className={enviado ? 'rounded-2xl border border-ok bg-ok-fundo p-3 text-ok' : final ? 'rounded-2xl border border-aviso bg-aviso-fundo p-3 text-aviso' : 'sr-only'}
      >
        {enviado ? M.enviado : (final ?? '')}
      </div>
      {!enviado && !final && (
        <form method="post" onSubmit={enviar} noValidate className="space-y-5">
          <div ref={resumo} role="alert" tabIndex={-1} className={errosDeCampo.length ? 'space-y-1 rounded-2xl border border-erro bg-erro-fundo p-3 text-erro' : undefined}>
            {errosDeCampo.length > 0 && (
              <>
                <p className="font-semibold">{M.corrija(errosDeCampo.length)}</p>
                <ul className="list-disc pl-5">
                  {errosDeCampo.map(([id, msg]) => (
                    <li key={id}><a href={`#r_${id}`} className="inline-flex min-h-11 items-center underline wrap-break-word">{msg}</a></li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {perguntas.map((p) => (
            <Campo key={p.id} p={p} valor={valores[p.id]} erro={erros[p.id]} mudar={(v) => mudar(p.id, v)} />
          ))}
          <div role="alert">
            {falha && (
              <p className="rounded-2xl border border-erro bg-erro-fundo p-3 text-erro">
                {falha.mensagem}
                {falha.link && (
                  <>
                    {' '}
                    <a href={falha.link.href} className="inline-flex min-h-11 items-center underline">{falha.link.texto}</a>
                  </>
                )}
              </p>
            )}
          </div>
          <Botao type="submit" disabled={enviando || !hidratado} aria-busy={enviando || undefined} className="gap-2">
            {enviando ? (
              <>
                <Carregando />
                Enviando…
              </>
            ) : (
              M.enviar
            )}
          </Botao>
        </form>
      )}
      <dialog
        ref={dialogo}
        aria-labelledby="questionario-sair"
        onClose={() => setSairPara(null)}
        className="m-auto w-[min(26rem,calc(100vw-1.5rem))] rounded-3xl border border-borda bg-cartao p-6 text-texto shadow-xl backdrop:bg-[rgb(0_0_0/0.55)]"
      >
        <h2 id="questionario-sair" className="text-lg font-semibold">{M.sair.pergunta}</h2>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Botao type="button" variante="secundario" onClick={sair}>{M.sair.sair}</Botao>
          <Botao type="button" data-continuar="" onClick={() => setSairPara(null)}>{M.sair.continuar}</Botao>
        </div>
      </dialog>
    </>
  );
}

/** Um campo por pergunta (molde de `anamnese-form.tsx`): rótulo com "(obrigatória)", erro junto, alvos ≥ 44 px. */
function Campo({ p, valor, erro, mudar }: { p: Pergunta; valor: Valor | undefined; erro?: string; mudar: (v: Valor) => void }) {
  const nome = `r_${p.id}`;
  const rotulo = `${p.rotulo}${p.tipo === 'numero' && p.unidade ? ` (${p.unidade})` : ''}${p.obrigatoria ? M.obrigatoria : ''}`;
  const descrito = erro ? { 'aria-invalid': true as const, 'aria-describedby': `${nome}-erro` } : {};
  const mensagem = erro && <p id={`${nome}-erro`} className="text-sm text-erro wrap-break-word">{erro}</p>;
  const texto = typeof valor === 'string' ? valor : '';
  if (p.tipo === 'sim_nao' || p.tipo === 'escolha_unica' || p.tipo === 'multipla_escolha') {
    const opcoes = p.tipo === 'sim_nao' ? [['sim', 'Sim'], ['nao', 'Não']] : (p.opcoes ?? []).map((o) => [o, o]);
    const multipla = p.tipo === 'multipla_escolha';
    const marcadas = Array.isArray(valor) ? valor : [];
    return (
      <fieldset id={nome} tabIndex={-1} className="space-y-1" {...(erro ? { 'aria-describedby': `${nome}-erro` } : {})}>
        <legend className="font-medium wrap-break-word">{rotulo}</legend>
        {opcoes.map(([v, r], i) => (
          <p key={v} className="flex min-h-11 items-center gap-3">
            <input
              id={`${nome}-${i}`}
              name={nome}
              type={multipla ? 'checkbox' : 'radio'}
              value={v}
              checked={multipla ? marcadas.includes(v) : texto === v}
              onChange={(e) => mudar(multipla ? (e.target.checked ? [...marcadas, v] : marcadas.filter((x) => x !== v)) : v)}
              aria-invalid={erro ? true : undefined}
              className="size-5 shrink-0"
            />
            <label htmlFor={`${nome}-${i}`} className="wrap-break-word">{r}</label>
          </p>
        ))}
        {mensagem}
      </fieldset>
    );
  }
  return (
    <div className="space-y-1">
      <label htmlFor={nome} className="block font-medium wrap-break-word">{rotulo}</label>
      {p.tipo === 'texto_longo' ? (
        <textarea id={nome} name={nome} value={texto} onChange={(e) => mudar(e.target.value)} rows={4} maxLength={5000} className={CAMPO} {...descrito} />
      ) : (
        <input
          id={nome}
          name={nome}
          value={texto}
          onChange={(e) => mudar(e.target.value)}
          className={CAMPO}
          {...descrito}
          {...(p.tipo === 'data' ? { type: 'date' } : p.tipo === 'numero' ? { inputMode: 'decimal' as const } : { maxLength: 200 })}
        />
      )}
      {mensagem}
    </div>
  );
}
