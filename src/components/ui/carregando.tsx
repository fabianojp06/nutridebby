/**
 * Indicador de "em andamento" para botões e linhas de espera (25/12/2026): um arco girando, só decorativo (`aria-hidden`);
 * quem anuncia o estado é o texto ao lado ("Criando o plano…") e a região viva da tela. Com "reduzir movimento" ligado o
 * arco fica parado: o texto continua dizendo que algo está acontecendo. Usa `currentColor`, então segue a cor do texto.
 */
export function Carregando({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className={['size-4 flex-none motion-safe:animate-spin', className].filter(Boolean).join(' ')}>
      <circle cx="12" cy="12" r="9" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" strokeLinecap="round" />
    </svg>
  );
}
