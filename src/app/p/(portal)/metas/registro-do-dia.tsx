'use client';
import { useRef, useState } from 'react';
import { Carregando } from '@/components/ui/carregando';
import { IconeDoDia } from '@/components/metas/icone-do-dia';
import { MSG_METAS } from '@/modules/metas/constantes';
import { linkDaRecusa, recusaDoPortal } from '../../recusa-api';

const M = MSG_METAS.portal;

export type Quando = 'hoje' | 'ontem';
/** O registro de um dia na tela: cumpriu, não cumpriu ou sem registro (null). */
export type Valor = boolean | null;
/** O que a tela anuncia depois de um toque: o status ("Registrado: …") ou o erro (com o link do login ou da escolha). */
export type ResultadoNaTela = { ok: true; status: string } | { ok: false; erro: string; link: { href: string; texto: string } | null };

/** Um toque: a meta, o dia ("hoje" | "ontem"), o valor e o dia que a tela leu do servidor ('AAAA-MM-DD'). */
export type PedidoDeRegistro = { metaId: string; quando: Quando; cumprida: boolean; hoje: string };

/**
 * US-529 / §6.2: manda `{ quando, cumprida, hoje }` à rota (nunca o dia a gravar: ele sai do banco, QP-D56; `hoje` é o dia
 * que a tela leu, só a guarda da virada, T8d) e traduz a resposta no texto da tela. 200 → "Registrado: cumpriu hoje." (e os
 * outros três); 401/403 da sessão → a mensagem de `recusaDoPortal` com o link; 409 `dia_virou` → "O dia virou. Confira as
 * metas de hoje."; outro 404/409 → "Esta meta não está mais ativa."; sem rede, 5xx ou o resto → "Não foi possível
 * registrar. Confira a internet e tente de novo.". Puro (o `fetch` entra por parâmetro): o teste não precisa de navegador.
 */
export async function enviarRegistro({ metaId, quando, cumprida, hoje }: PedidoDeRegistro, volta: string, f: typeof fetch = fetch): Promise<ResultadoNaTela> {
  let r: Response;
  try {
    r = await f(`/api/p/metas/${metaId}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quando, cumprida, hoje }) });
  } catch {
    return { ok: false, erro: M.falha, link: null };
  }
  if (r.ok) return { ok: true, status: M.registrado(cumprida, quando) };
  const corpo: unknown = await r.json().catch(() => null);
  const recusa = recusaDoPortal(r.status, corpo, volta);
  if (recusa) return { ok: false, erro: recusa.mensagem, link: linkDaRecusa(recusa) };
  if (r.status === 409 && corpo && typeof corpo === 'object' && (corpo as { motivo?: unknown }).motivo === 'dia_virou') return { ok: false, erro: M.diaVirou, link: null };
  if (r.status === 404 || r.status === 409) return { ok: false, erro: M.naoAtiva, link: null };
  return { ok: false, erro: M.falha, link: null };
}

/** Depois da resposta: o valor pedido fica; na recusa ou na falha, o botão volta ao estado anterior (§6.2). */
export const valorDepois = (anterior: Valor, pedido: boolean, r: ResultadoNaTela): Valor => (r.ok ? pedido : anterior);

const chave = (metaId: string, quando: Quando) => `${metaId}:${quando}`;

/**
 * Os avisos da tela: o de cada meta (perto dos botões dela, para quem enxerga ver a explicação junto do botão que voltou) e
 * o último (o status fixo no fim do card de Hoje, §6.2). Um toque novo limpa todos (um aviso por vez na tela, e o mesmo
 * texto volta a ser anunciado); a resposta grava o aviso só na meta tocada.
 */
export type AvisosNaTela = { porMeta: Record<string, ResultadoNaTela>; ultimo: ResultadoNaTela | null };
export const SEM_AVISOS: AvisosNaTela = { porMeta: {}, ultimo: null };
export const comAviso = (a: AvisosNaTela, metaId: string, r: ResultadoNaTela): AvisosNaTela => ({ porMeta: { ...a.porMeta, [metaId]: r }, ultimo: r });

/**
 * O estado local dos botões de uma tela (o card de Hoje ou "Minhas metas"), sem `router.refresh`: o toque marca na hora
 * (`aria-pressed`), a resposta confirma (status) ou desfaz (erro). Um pedido por meta e dia de cada vez. O foco fica no
 * botão tocado: nada é desabilitado nem remontado. `aviso(metaId)` é o da meta (as regiões vivas dentro do item dela);
 * `ultimo`, o da tela. `hoje`: o dia que o servidor leu para esta tela (vai em cada pedido; quem chama dá à tela a `key`
 * de `chaveDoRegistro`, que muda com ele, T8d).
 */
export function useRegistroDoDia(iniciais: Record<string, Valor>, volta: string, hoje: string) {
  const [valores, setValores] = useState(iniciais);
  const [avisos, setAvisos] = useState<AvisosNaTela>(SEM_AVISOS);
  const pendentes = useRef(new Set<string>());
  // espelho de `pendentes` em estado, só para a tela redesenhar (o ref sozinho não renderiza)
  const [emCurso, setEmCurso] = useState<ReadonlySet<string>>(new Set());
  const valor = (metaId: string, quando: Quando): Valor => valores[chave(metaId, quando)] ?? null;
  const aviso = (metaId: string): ResultadoNaTela | null => avisos.porMeta[metaId] ?? null;
  const registrar = async (metaId: string, quando: Quando, cumprida: boolean) => {
    const k = chave(metaId, quando);
    if (pendentes.current.has(k)) return;
    const anterior = valores[k] ?? null;
    if (anterior === cumprida) return; // já marcado: nada a gravar (não há "desmarcar", RN-547)
    pendentes.current.add(k);
    setEmCurso(new Set(pendentes.current));
    setValores((v) => ({ ...v, [k]: cumprida }));
    setAvisos(SEM_AVISOS);
    try {
      const r = await enviarRegistro({ metaId, quando, cumprida, hoje }, volta);
      setValores((v) => ({ ...v, [k]: valorDepois(anterior, cumprida, r) }));
      setAvisos((a) => comAviso(a, metaId, r));
    } finally {
      pendentes.current.delete(k);
      setEmCurso(new Set(pendentes.current));
    }
  };
  const pendente = (metaId: string, quando: Quando) => emCurso.has(chave(metaId, quando));
  return { valor, registrar, aviso, pendente, ultimo: avisos.ultimo };
}

/** As chaves do estado inicial (`metaId:hoje`, `metaId:ontem`). */
export const valoresIniciais = (itens: { id: string; hoje: Valor; ontem?: Valor }[]): Record<string, Valor> =>
  Object.fromEntries(itens.flatMap((m) => [[chave(m.id, 'hoje'), m.hoje] as const, ...(m.ontem === undefined ? [] : [[chave(m.id, 'ontem'), m.ontem] as const])]));

const BOTAO = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 font-semibold';
const MARCADO = 'bg-destaque text-white';
const DESMARCADO = 'border border-campo bg-cartao text-texto hover:bg-linha';

/**
 * "Cumpri" e "Não cumpri" de um dia, dentro do `role="group"` de quem chama (que dá o nome: a meta, e o dia em "Minhas
 * metas"). `aria-pressed` diz qual está marcado; o ✓ (só enfeite, em SVG: `IconeDoDia`) e o preenchimento mostram o mesmo a quem vê.
 */
export function BotoesDoDia({ valor, aoTocar, pendente = false }: { valor: Valor; aoTocar: (cumprida: boolean) => void; pendente?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {([true, false] as const).map((c) => (
        <button key={String(c)} type="button" aria-pressed={valor === c} aria-busy={(pendente && valor === c) || undefined} onClick={() => aoTocar(c)} className={`${BOTAO} ${valor === c ? MARCADO : DESMARCADO}`}>
          {valor === c && (pendente ? <Carregando /> : <IconeDoDia estado="marcado" className="" />)}
          {c ? M.cumpri : M.naoCumpri}
        </button>
      ))}
    </div>
  );
}

/**
 * As regiões vivas, montadas desde o início (vazias) para o leitor de tela anunciar o texto quando ele chega: o erro
 * (`role="alert"`, com o link do login ou da escolha do consultório) e o status ("Registrado: …"). Quem chama as põe
 * perto dos botões da meta (o erro junto do campo, RNF-520); o card de Hoje põe o status fixo no fim (§6.2).
 */
export function AlertaDoRegistro({ aviso, className = '' }: { aviso: ResultadoNaTela | null; className?: string }) {
  return (
    <p role="alert" className={`text-erro ${className}`.trim()}>
      {aviso && !aviso.ok && aviso.erro}
      {aviso && !aviso.ok && aviso.link && (
        <>
          {' '}
          <a href={aviso.link.href} className="inline-flex min-h-11 items-center underline">{aviso.link.texto}</a>
        </>
      )}
    </p>
  );
}

export function StatusDoRegistro({ aviso }: { aviso: ResultadoNaTela | null }) {
  return <p role="status" className="text-sm">{aviso?.ok ? aviso.status : ''}</p>;
}

/** As duas, juntas num bloco (uma meta de "Minhas metas"). */
export function AvisosDoRegistro({ aviso }: { aviso: ResultadoNaTela | null }) {
  return (
    <div>
      <AlertaDoRegistro aviso={aviso} />
      <StatusDoRegistro aviso={aviso} />
    </div>
  );
}
