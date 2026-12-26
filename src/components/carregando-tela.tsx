import { Carregando } from '@/components/ui/carregando';

/**
 * Enquanto a próxima tela carrega (26/12/2026): o que o Next mostra no `loading.tsx` ao navegar para uma página que consulta o
 * banco. Antes, o toque num link deixava a tela antiga parada, sem sinal nenhum, até a nova chegar. O texto é visível e a região
 * fica `aria-busy`; sem `role="status"`, para não duplicar as regiões vivas das telas (o e2e as procura por esse papel).
 */
export function CarregandoTela({ texto = 'Carregando…' }: { texto?: string }) {
  return (
    <div aria-busy="true" className="flex min-h-[40vh] items-center justify-center gap-3 p-6 text-suave">
      <Carregando className="size-6" />
      <span>{texto}</span>
    </div>
  );
}
