'use client';
import { useContext } from 'react';
import { ContextoDaLeitura } from '@/components/mensagens/leitura';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';
import { IconeEnviada, IconeVisto } from './icones';

const P = MSG_PORTAL_MENSAGENS;

/**
 * RN-448 no layout B: o mesmo "Enviada"/"Lida" do `EstadoDaMinha` (a mesma regra e o mesmo contexto da leitura), com o ícone
 * de visto. A lida mostra "Visto HH:MM" (a hora do marcador do consultório, calculada no servidor no fuso dele) e mantém
 * "Lida" para o leitor de tela. Se a consulta "há novas?" avançou a leitura depois do render (a hora não veio da página),
 * mostra só "Visto". A cor vem da linha da hora (herdada).
 */
export function EstadoDaMinhaNoPortal({ id, vistoHora, vistoNoId }: { id: string; vistoHora: string | null; vistoNoId: string | null }) {
  const { minhas, ultimaLida } = useContext(ContextoDaLeitura);
  const i = minhas.indexOf(id);
  const j = ultimaLida === null ? -1 : minhas.indexOf(ultimaLida);
  if (i < 0) return null;
  if (j >= 0 && i < j) return null;
  if (i === j) {
    return (
      <span className="inline-flex items-center gap-1">
        <IconeVisto />
        <span className="sr-only">{P.lida}</span>
        <span>{P.visto(vistoNoId === id ? vistoHora : null)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      <IconeEnviada />
      <span>{P.enviada}</span>
    </span>
  );
}
