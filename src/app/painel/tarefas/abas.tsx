import Link from 'next/link';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';

const A = MSG_TAREFAS.abas;
const ABAS = [
  { chave: 'tarefas', href: '/painel/tarefas', rotulo: A.tarefas },
  { chave: 'notas', href: '/painel/tarefas/notas', rotulo: A.notas },
] as const;

/**
 * §4.1: "Tarefas · Notas", só nas duas listas (não nas telas de edição). Links com `aria-current="page"` na atual, no
 * estilo da navegação do Financeiro (sublinhado e negrito na atual, não só cor). A página diz qual é a atual. O alvo
 * `tarefas-notas` é o do passo "Notas" do guia (T4), só no link "Notas".
 */
export function AbasDeTarefas({ atual }: { atual: (typeof ABAS)[number]['chave'] }) {
  return (
    <nav aria-label={A.rotulo}>
      <ul className="flex flex-wrap border-b border-borda">
        {ABAS.map((a) => {
          const ativa = a.chave === atual;
          const props = {
            href: a.href,
            'aria-current': ativa ? ('page' as const) : undefined,
            className: `inline-flex min-h-11 items-center whitespace-nowrap px-3 ${ativa ? 'border-b-2 border-marca font-semibold' : 'text-suave hover:text-texto'}`,
          };
          return (
            <li key={a.chave}>
              {/* o alvo do guia escrito por extenso: conteudo.test.ts procura `data-guia="…"` no fonte */}
              {a.chave === 'notas' ? (
                <Link {...props} data-guia="tarefas-notas">
                  {a.rotulo}
                </Link>
              ) : (
                <Link {...props}>{a.rotulo}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
