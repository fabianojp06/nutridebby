import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { MSG_INICIO_OUTROS } from '@/modules/inicio/textos';

/**
 * Plano 28 (T10c, RN-585, RN-609): o cartão "Tarefas de hoje" do Início. `dados` = só `{ atrasadas, hoje }` (nunca título de
 * tarefa nem nome de paciente). "{n} para hoje" ("Nenhuma para hoje") e, com atrasada, " · 1 atrasada" / " · {m} atrasadas".
 * Componente de `src/app/painel/inicio/` para o `MAPA_DE_CARTOES` (RN-583).
 */
export function CartaoTarefas({ dados }: { dados: { atrasadas: number; hoje: number } }) {
  const t = MSG_INICIO_OUTROS.tarefas;
  return (
    <Cartao id="tarefas" titulo={t.titulo}>
      <p>
        {t.hoje(dados.hoje)}
        {t.atrasadas(dados.atrasadas)}
      </p>
      <p>
        <Link href="/painel/tarefas" className="inline-flex min-h-11 items-center underline">
          {t.ver}
        </Link>
      </p>
    </Cartao>
  );
}
