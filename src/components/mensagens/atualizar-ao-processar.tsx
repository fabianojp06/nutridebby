'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { acompanharProcessamento } from './processamento';

/**
 * Revisão da T8b (I9): montado só com anexo em processamento na tela (painel e app). Não desenha nada; quando um termina,
 * refaz a página uma vez (o conteúdo vem do render, com auditRead, como sempre). `url` leva só ids de mensagens.
 */
export function AtualizarAoProcessar({ url, total }: { url: string; total: number }) {
  const router = useRouter();
  useEffect(() => acompanharProcessamento(url, total, () => router.refresh()), [url, total, router]);
  return null;
}
