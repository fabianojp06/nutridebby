'use client';

import { useActionState } from 'react';
import { Botao } from '@/components/ui/botao';
import type { CopiaState } from './actions';

export function CopiarParaModelos({ acao }: { acao: (estado: CopiaState) => Promise<CopiaState> }) {
  const [estado, enviar, pendente] = useActionState(acao, {});
  return (
    <form action={enviar} className="space-y-2">
      <Botao disabled={pendente}>Copiar para meus modelos</Botao>
      {estado.erro && <p role="alert" className="text-erro">{estado.erro}</p>}
    </form>
  );
}
