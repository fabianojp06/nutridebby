/** Sem acento nem maiúscula, para comparar texto digitado. Sem imports: vai ao navegador. */
export const semAcento = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
