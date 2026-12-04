import { partesNoFuso } from '@/modules/agenda/fuso';

/** Plano 28 (T1): os pedaços que mais de um cartão do Início usa (movidos de `page.tsx` sem mudar nada). */
export type PropsDoCartao<T> = { dados: T; fuso: string };

export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
export const hora = (d: Date, fuso: string) => partesNoFuso(d, fuso).hora;
// links do cartão de destaque: branco sobre a cor do consultório (o foco é branco ali, data-sobre-marca do Cartao)
export const LINK_CLARO = 'inline-flex min-h-11 items-center rounded-full bg-white px-5 font-semibold text-[#14211d]';
export const LINK_PILULA = 'inline-flex min-h-11 items-center rounded-full border border-current px-4';
