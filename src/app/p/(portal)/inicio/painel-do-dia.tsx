'use client';
import Link from 'next/link';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { comporProgresso, estadoDasMetas, MSG_PROGRESSO, type BaseDoProgresso, type EstadoDasMetas } from '@/modules/portal/progresso-dia-regras';

/**
 * Proposta B (tela Hoje; RN-220 a RN-224): o cartão de progresso do dia e os dois atalhos (Refeições e Metas). O estado das
 * metas mora aqui para o anel, a sequência e o atalho "Metas" acompanharem o "Cumpri" do card "Metas de hoje" na hora (o card
 * avisa por `useAvisarMetas`; sem `router.refresh`: o foco continua no botão tocado). As regras são as de
 * `progresso-dia-regras` (puras): este arquivo só desenha.
 */
type Contexto = { base: BaseDoProgresso; metas: EstadoDasMetas; avisar: (m: EstadoDasMetas) => void };
const Ctx = createContext<Contexto | null>(null);

export function PainelDoDia({ base, metasIniciais, children }: { base: BaseDoProgresso; metasIniciais: readonly { hoje: boolean | null }[]; children?: ReactNode }) {
  const [metas, setMetas] = useState<EstadoDasMetas>(() => estadoDasMetas(metasIniciais));
  const valor = useMemo(() => ({ base, metas, avisar: setMetas }), [base, metas]);
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

/** O card "Metas de hoje" conta ao painel quantas metas estão "Cumpri" e quantas têm registro (só números). */
export function useAvisarMetas(): (m: EstadoDasMetas) => void {
  return useContext(Ctx)?.avisar ?? (() => {});
}

function useProgresso() {
  const c = useContext(Ctx);
  if (!c) throw new Error('PainelDoDia ausente');
  return useMemo(() => comporProgresso(c.base, c.metas), [c.base, c.metas]);
}

const RAIO = 36;
const CIRCUNFERENCIA = 2 * Math.PI * RAIO;

/**
 * O anel "x/y feitos" (role="img" com o texto: não depende de cor), a sequência, os 7 pontos e a frase do que falta. Cor de
 * destaque do consultório com texto branco; a camada escura de 15% (bg-black/15) garante o contraste do âmbar do marco
 * (p-marco) com toda cor que o perfil aceita (testado). `data-sobre-marca`: o foco branco sobre a cor (T12).
 */
export function CartaoDeProgresso() {
  const p = useProgresso();
  const semTarefas = p.total === 0;
  return (
    <section aria-label="Progresso do dia" data-sobre-marca="" className="overflow-hidden rounded-[26px] bg-destaque text-white">
      <div className="flex items-center gap-4 bg-black/15 p-4">
        <div className="relative size-22 shrink-0">
          <svg viewBox="0 0 88 88" className="size-22" role="img" aria-label={semTarefas ? MSG_PROGRESSO.semTarefas : MSG_PROGRESSO.anel(p.feitos, p.total)}>
            <circle cx="44" cy="44" r={RAIO} fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="9" />
            {!semTarefas && p.proporcao > 0 && (
              <circle
                cx="44"
                cy="44"
                r={RAIO}
                fill="none"
                className="stroke-p-marco motion-safe:transition-[stroke-dasharray] motion-safe:duration-500"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={`${(p.proporcao * CIRCUNFERENCIA).toFixed(1)} ${CIRCUNFERENCIA.toFixed(1)}`}
                transform="rotate(-90 44 44)"
              />
            )}
          </svg>
          <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center leading-none">
            <span className="font-portal-titulo text-2xl font-extrabold">{semTarefas ? '—' : `${p.feitos}/${p.total}`}</span>
            <span className="mt-0.5 text-xs">{semTarefas ? 'livre' : 'feitos'}</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="flex items-center gap-1.5 text-base font-bold">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 fill-p-marco stroke-p-marco" strokeWidth="1.5" strokeLinejoin="round">
              <path d="M13 3L5 14h6l-1 7 8-11h-6z" />
            </svg>
            <span>{p.sequencia > 0 ? MSG_PROGRESSO.sequencia(p.sequencia) : MSG_PROGRESSO.semSequencia}</span>
          </p>
          <div role="img" aria-label={MSG_PROGRESSO.pontos(p.diasComRegistro7)} className="flex gap-1.5">
            {p.ultimos7.map((d) => (
              <span key={d.dia} className={`size-5 rounded-full border-2 ${d.registro ? 'border-p-marco bg-p-marco' : 'border-white'}`} />
            ))}
          </div>
          <p className="text-sm leading-snug">{p.falta}</p>
        </div>
      </div>
    </section>
  );
}

const ICONE = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

function Atalho({ id, titulo, icone, feitas, total, vazio, children }: { id: string; titulo: string; icone: ReactNode; feitas: number; total: number; vazio: string; children: ReactNode }) {
  const pct = total === 0 ? 0 : Math.round((feitas / total) * 100);
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2 rounded-[22px] border border-borda bg-cartao p-3.5">
      <h2 id={id} className="flex items-center gap-2 text-base font-bold text-link">
        <svg {...ICONE} className="shrink-0">{icone}</svg>
        {titulo}
      </h2>
      {total === 0 ? (
        <p className="min-h-[2.1rem] text-sm text-suave">{vazio}</p>
      ) : (
        <p className="font-portal-titulo text-2xl font-extrabold leading-none">
          {feitas} <span className="text-base font-semibold text-suave">{`de ${total}`}</span>
        </p>
      )}
      <div aria-hidden="true" className="h-2 rounded bg-p-clara">
        <div className="h-2 rounded bg-marca motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${pct}%` }} />
      </div>
      {children}
    </section>
  );
}

const BOTAO = 'inline-flex min-h-11 items-center justify-center rounded-full px-3 text-base font-bold';

/** Os dois atalhos em grade de duas colunas: "Refeições" (x de y do dia) e "Metas" (x de y de hoje). */
export function AtalhosDoDia() {
  const p = useProgresso();
  const R = MSG_PROGRESSO.refeicoes;
  const M = MSG_PROGRESSO.metas;
  return (
    <div className="grid grid-cols-2 gap-3">
      <Atalho
        id="atalho-refeicoes"
        titulo={R.titulo}
        feitas={p.refeicoes.feitas}
        total={p.refeicoes.total}
        vazio={R.vazio}
        icone={<path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10" />}
      >
        <Link href="/p/diario#registrar" className={`${BOTAO} border-2 border-marca text-link`}>
          {R.registrar}
        </Link>
      </Atalho>
      <Atalho
        id="atalho-metas"
        titulo={M.titulo}
        feitas={p.metas.feitas}
        total={p.metas.total}
        vazio={M.vazio}
        icone={
          <>
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="12" r="4.5" />
            <path d="M12 12h.01" />
          </>
        }
      >
        {p.metas.total > 0 ? (
          <Link href="#card-metas" className={`${BOTAO} bg-destaque text-white`}>
            {M.marcar}
          </Link>
        ) : (
          <Link href="/p/metas" prefetch={false} className={`${BOTAO} border-2 border-marca text-link`}>
            {M.ver}
          </Link>
        )}
      </Atalho>
    </div>
  );
}
