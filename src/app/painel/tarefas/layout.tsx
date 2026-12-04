/**
 * Plano 29: o contêiner das telas de Tarefas (e das Notas, T4). O título, as abas e a região de mensagens ficam em cada
 * página. O layout não é barreira: cada página chama requireNutri. Largura alinhada ao cabeçalho (`max-w-[1360px]`), como
 * Financeiro e Início.
 */
export default function TarefasLayout({ children }: LayoutProps<'/painel/tarefas'>) {
  return <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">{children}</main>;
}
