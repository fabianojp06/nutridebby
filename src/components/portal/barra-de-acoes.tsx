import Link from 'next/link';
import { MSG_G } from './textos';

/**
 * Plano 16 (§4.2): as ações de Hoje. "Foto da refeição" abre o registro do diário com o campo da câmera (Desvio 6); "Enviar
 * exame" só com o recebimento ligado (RN-215); "Agendar" leva a "Minhas consultas" no teto de consultas futuras (a tela já
 * mostra o motivo). Proposta B: a barra fixa embaixo deu lugar à barra de seções (NavInferior); as ações viraram uma fileira
 * de botões em pílula logo depois dos atalhos, com o mesmo nome "Ações" e o mesmo `data-guia="acoes"` (o passo do tour).
 */
export function BarraDeAcoes({ exames, podeAgendar }: { exames: boolean; podeAgendar: boolean }) {
  const acoes = [
    { href: '/p/diario?foto=1#registrar', rotulo: MSG_G.acoes.foto },
    ...(exames ? [{ href: '/p/exames#enviar', rotulo: MSG_G.acoes.exame }] : []),
    { href: podeAgendar ? '/p/agenda/nova' : '/p/agenda', rotulo: MSG_G.acoes.agendar },
  ];
  return (
    <nav aria-label={MSG_G.navAcoes} data-guia="acoes">
      <ul className={`grid gap-2 ${acoes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {acoes.map((a) => (
          <li key={a.href} className="min-w-0">
            <Link href={a.href} className="flex min-h-11 items-center justify-center rounded-full border border-borda bg-cartao px-2 py-2 text-center text-sm font-semibold text-link hyphens-auto wrap-break-word">
              {a.rotulo}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
