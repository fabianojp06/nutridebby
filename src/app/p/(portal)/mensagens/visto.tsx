'use client';
import { useContext } from 'react';
import { ContextoDaLeitura } from '@/components/mensagens/leitura';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';
import { IconeEnviada, IconeVisto } from './icones';

const P = MSG_PORTAL_MENSAGENS;

/**
 * RN-448 no layout B: o mesmo "Enviada"/"Lida" do `EstadoDaMinha` (a mesma regra e o mesmo contexto da leitura), com o ícone
 * de visto. A lida mostra "Visto" (sem hora: não há coluna com a hora real da leitura, só o marcador `lida_ate`) e mantém
 * "Lida" para o leitor de tela. A cor vem da linha da hora (herdada).
 */
export function EstadoDaMinhaNoPortal({ id }: { id: string }) {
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
        <span>{P.visto}</span>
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
