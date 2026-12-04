import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import type { Consulta } from '@/modules/agenda/consultas';
import { MSG_INICIO } from '@/modules/agenda/inicio';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import { hora, type PropsDoCartao } from './comum';

export function CartaoAgendaDoDia({ dados: agenda, fuso }: PropsDoCartao<Consulta[]>) {
  return (
    <Cartao id="agenda-dia" titulo={MSG_INICIO_CARTOES.agendaDoDia}>
        {agenda.length ? (
          <ul className="space-y-1">
            {agenda.map((c) => (
              <li key={c.id}>
                <Link href={`/painel/agenda/consultas/${c.id}`} className="flex min-h-11 items-center gap-3 rounded-xl px-2 hover:bg-linha">
                  <span className="font-semibold">{hora(c.inicio, fuso)}</span>
                  <span>{c.paciente}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-suave">{MSG_INICIO.semConsultaHoje}</p>
        )}
      </Cartao>
  );
}
