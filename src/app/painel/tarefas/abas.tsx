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
 * `tarefas-notas` é o do passo "Notas" do guia (T4).
 */
export function AbasDeTarefas({ atual }: { atual: (typeof ABAS)[number]['chave'] }) {
  return (
    <nav aria-label={A.rotulo} data-guia="tarefas-notas">
      <ul className="flex flex-wrap border-b border-borda">
        {ABAS.map((a) => {
          const ativa = a.chave === atual;
          return (
            <li key={a.chave}>
              <Link
                href={a.href}
                aria-current={ativa ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap px-3 ${ativa ? 'border-b-2 border-marca font-semibold' : 'text-suave hover:text-texto'}`}
              >
                {a.rotulo}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
