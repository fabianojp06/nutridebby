/**
 * Logo do sistema (modelo 5, "Corte": um alimento cortado ao meio, em D). Aqui o SÍMBOLO é desenho e o nome "NutriDeby" é texto de verdade,
 * ao lado (acessível e legível por leitor de tela). A logo completa, com o logotipo desenhado, está em public/marca/logo-*.svg e vai no login. A logo de cada consultório (marca.logoUrl) continua onde está.
 * Cores pelos tokens --nd-logo-* (globals.css, que mudam com o tema, D24): casca #1F5F4A, polpa #E3EDB4, semente #D9682B; no escuro, casca branca, sem polpa e semente #F0A35E (public/marca/simbolo-*.svg).
 * Decorativo (aria-hidden): quem precisa do nome lê o texto.
 */
export function SimboloNutriDebby({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 240" aria-hidden="true" focusable="false" className={className} data-logo-nutridebby="simbolo">
      <path className="fill-(--nd-logo-polpa)" d="M76 58H106A62 62 0 0 1 106 182H76A8 8 0 0 1 68 174V66A8 8 0 0 1 76 58Z" />
      <path
        className="fill-(--nd-logo-casca)"
        fillRule="evenodd"
        d="M52 24H106A96 96 0 0 1 106 216H52A20 20 0 0 1 32 196V44A20 20 0 0 1 52 24ZM76 58A8 8 0 0 0 68 66V174A8 8 0 0 0 76 182H106A62 62 0 0 0 106 58Z"
      />
      <circle cx="111" cy="128" r="32" className="fill-(--nd-logo-semente)" />
    </svg>
  );
}

/** Símbolo + o nome do sistema ("NutriDeby") em texto. `tamanho`: classes do símbolo; `className`: do conjunto. */
export function MarcaNutriDebby({ className = '', tamanho = 'size-8' }: { className?: string; tamanho?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`.trim()} data-logo-nutridebby="marca">
      <SimboloNutriDebby className={tamanho} />
      <span className="font-titulo font-extrabold tracking-tight">NutriDeby</span>
    </span>
  );
}
