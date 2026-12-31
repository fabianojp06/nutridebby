'use client';

import { textoMedida } from '@/modules/alimentos/medidas-constantes';
import { lerDecimal } from '@/lib/numero';
import { kcalTexto, nutrientesDoItem, quantidadeDoItem } from '@/modules/plano-alimentar/calculo';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { rotuloDosDias, TODOS_OS_DIAS } from '@/modules/plano-alimentar/dias';
import { MSG_PLANO_DIAS } from '@/modules/portal/plano-regras';
import { gramasDoItem, totalDaRefeicao, type EstadoEditor, type ItemEstado } from './estado';

/** A quantidade como o paciente lê (a mesma `quantidadeDoItem` do PDF e do portal); "—" enquanto ela está em erro. */
function quantidade(i: ItemEstado): string {
  const g = gramasDoItem(i);
  if (g === null) return '—';
  const q = i.medida ? lerDecimal(i.qtdTexto) : null;
  return quantidadeDoItem({ quantidadeG: g, medidaCaseiraTxt: i.medida && q !== null ? textoMedida(q, i.medida) : null });
}

function energia(i: ItemEstado): string {
  const g = gramasDoItem(i);
  const n = g === null ? null : nutrientesDoItem(i.porCem, g);
  return n === null || n.semValor.includes('kcal') ? '' : ` · ${kcalTexto(n.kcal)} kcal`;
}

/**
 * "Ver como paciente": o que está na tela do editor (mesmo antes de salvar) com o conteúdo, a ordem e os textos do app do
 * paciente (`planoDoPaciente` e `RefeicaoDetalhe`). As calorias só com "Mostrar calorias ao paciente" (RN-02, RN-243).
 */
export function PreviaDoPaciente({ estado, seloIa }: { estado: EstadoEditor; seloIa: boolean }) {
  const livre = estado.modo === 'livre';
  const calorias = estado.mostrarCalorias && !livre;
  const refeicoes = [...estado.refeicoes].sort((a, b) => (a.horario === '' ? 1 : 0) - (b.horario === '' ? 1 : 0) || a.horario.localeCompare(b.horario));
  return (
    <div className="space-y-4">
      <div>
        <p className="font-titulo text-xl font-semibold wrap-break-word">{estado.titulo}</p>
        {seloIa && <p className="text-sm text-suave">{MSG_PLANO.seloIa}</p>}
      </div>
      {refeicoes.length === 0 && <p className="text-suave">O plano ainda não tem refeições.</p>}
      {refeicoes.map((r) => (
        <section key={r.id} aria-label={r.nome || 'Refeição sem nome'} className="space-y-2 rounded-2xl border border-borda p-3">
          <h3 className="font-semibold wrap-break-word">{r.nome || 'Refeição sem nome'}{r.horario && <span className="font-normal text-suave"> · {r.horario}</span>}</h3>
          {r.diasSemana.length < TODOS_OS_DIAS.length && <p className="text-sm text-suave">{rotuloDosDias(r.diasSemana)}</p>}
          {calorias && r.itens.length > 0 && <p className="text-sm text-suave">{`Cerca de ${kcalTexto(totalDaRefeicao(r).kcal)} kcal`}</p>}
          {livre && r.descricao && (
            <div className="rounded-xl bg-linha p-3">
              <p className="text-sm font-semibold">{MSG_PLANO_DIAS.suaNutricionista}</p>
              <p className="whitespace-pre-line wrap-break-word">{r.descricao}</p>
            </div>
          )}
          {!livre && (
            <ul className="divide-y divide-borda">
              {r.itens.filter((i) => i.substituiItemId === null).map((i) => {
                const trocas = r.itens.filter((s) => s.substituiItemId === i.id);
                return (
                  <li key={i.id} className="py-2">
                    <p className="flex justify-between gap-3">
                      <span className="wrap-break-word">{i.nome}</span>
                      <span className="text-right font-semibold">{quantidade(i)}{calorias && energia(i)}</span>
                    </p>
                    {trocas.length > 0 && <p className="text-sm text-suave">{trocas.map((s) => `ou ${s.nome}, ${quantidade(s)}`).join(' · ')}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          {r.observacao && (
            <div className="rounded-xl bg-linha p-3">
              <p className="text-sm font-semibold">Observação da sua nutricionista</p>
              <p className="whitespace-pre-line wrap-break-word">{r.observacao}</p>
            </div>
          )}
          {r.receita?.disponivel && <p className="text-sm"><span className="font-semibold">Sugestão de receita: </span>{r.receita.titulo}</p>}
        </section>
      ))}
      {estado.orientacoes && (
        <section aria-label="Orientações do plano" className="rounded-2xl bg-linha p-3">
          <h3 className="font-semibold">Orientações do plano</h3>
          <p className="whitespace-pre-line wrap-break-word">{estado.orientacoes}</p>
        </section>
      )}
    </div>
  );
}
