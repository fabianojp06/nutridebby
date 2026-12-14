'use client';

import { useActionState } from 'react';
import { Botao } from '@/components/ui/botao';
import { maxLengthPorCaracteres } from '@/lib/text';
import { MSG_RELATORIO, ORIENTACAO_LINHAS_MAX, ORIENTACAO_MAX } from '@/modules/pacientes/relatorio-composicao-regras';
import type { GerarRelatorioState } from './actions';

const CAMPO = 'block min-h-11 w-full rounded-xl border border-campo bg-cartao px-3 py-2 text-texto';

/**
 * Entrega 2: o formulário de "Relatório de composição corporal". A caixa "Incluir % de gordura" só existe com a opção do
 * consultório ligada; desligada, a explicação ocupa o lugar. O texto do `role="status"` e o do `role="alert"` ficam sempre
 * montados (leitor de tela). `acao` é a action com paciente e avaliação já ligados.
 */
export function FormularioRelatorio({ acao, opcaoDeGordura, gerando, rotuloDoBotao }: { acao: (prev: GerarRelatorioState, f: FormData) => Promise<GerarRelatorioState>; opcaoDeGordura: boolean; gerando: boolean; rotuloDoBotao: string }) {
  const [estado, enviar, pendente] = useActionState(acao, {} as GerarRelatorioState);
  return (
    <form action={enviar} className="space-y-3">
      {opcaoDeGordura ? (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="incluirGordura" defaultChecked={estado.valores?.incluirGordura ?? false} className="size-5" />
          <span>{MSG_RELATORIO.incluirGordura}</span>
        </label>
      ) : (
        <p className="text-sm text-suave">{MSG_RELATORIO.gorduraDesligada}</p>
      )}
      <div className="space-y-1">
        <label htmlFor="relatorio-orientacao" className="block font-medium">
          {MSG_RELATORIO.orientacao}
        </label>
        <textarea id="relatorio-orientacao" name="orientacao" rows={4} defaultValue={estado.valores?.orientacao ?? ''} maxLength={maxLengthPorCaracteres(ORIENTACAO_MAX)} aria-describedby="relatorio-orientacao-dica" aria-invalid={estado.campo === 'orientacao' ? true : undefined} className={CAMPO} />
        <p id="relatorio-orientacao-dica" className="text-sm text-suave">
          {MSG_RELATORIO.orientacaoDica(ORIENTACAO_MAX, ORIENTACAO_LINHAS_MAX)}
        </p>
      </div>
      <p role="status">{estado.ok ?? ''}</p>
      <p role="alert" className="text-erro">
        {estado.erro ?? ''}
      </p>
      <Botao type="submit" variante="secundario" disabled={pendente || gerando}>
        {rotuloDoBotao}
      </Botao>
    </form>
  );
}
