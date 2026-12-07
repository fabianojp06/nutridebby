import Link from 'next/link';
import { MSG_ENVIO } from '@/modules/questionarios/constantes';

const N = MSG_ENVIO.nav;
export type SecaoDaAnamnese = 'anamneses' | 'questionarios' | 'recordatorios';

/**
 * Plano 27 (§4.1, §6.2): a navegação da aba Anamnese — "Anamneses · Questionários · Recordatórios", no estilo das seções do Financeiro e da
 * agenda (sublinhado e negrito na atual, não só cor; `aria-current="page"`). "Recordatórios" é o recordatório 24 h (PR 4).
 */
export function NavAnamnese({ patientId, atual }: { patientId: string; atual: SecaoDaAnamnese }) {
  const base = `/painel/pacientes/${patientId}/anamnese`;
  const itens: { id: SecaoDaAnamnese; href: string; rotulo: string }[] = [
    { id: 'anamneses', href: base, rotulo: N.anamneses },
    { id: 'questionarios', href: `${base}/questionarios`, rotulo: N.questionarios },
    { id: 'recordatorios', href: `${base}/recordatorios`, rotulo: N.recordatorios },
  ];
  return (
    <nav aria-label={N.rotulo}>
      <ul className="flex flex-wrap border-b border-borda">
        {itens.map((s) => {
          const ativa = s.id === atual;
          return (
            <li key={s.id}>
              <Link
                href={s.href}
                aria-current={ativa ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center whitespace-nowrap px-3 ${ativa ? 'border-b-2 border-marca font-semibold' : 'text-suave hover:text-texto'}`}
              >
                {s.rotulo}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
