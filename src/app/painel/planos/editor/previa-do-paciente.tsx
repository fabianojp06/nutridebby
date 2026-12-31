'use client';

import { ROTULO_TIPO_CONTEUDO } from '@/modules/conteudo/constantes';
import { textoMedida } from '@/modules/alimentos/medidas-constantes';
import { lerDecimal } from '@/lib/numero';
import { kcalTexto, nutrientesDoItem, quantidadeDoItem } from '@/modules/plano-alimentar/calculo';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { rotuloDosDias, rotuloDosDiasPorExtenso, TODOS_OS_DIAS } from '@/modules/plano-alimentar/dias';
import type { ConteudoLigado, ListaLigada } from '@/modules/plano-alimentar/tipos';
import { MSG_PLANO_DIAS } from '@/modules/portal/plano-regras';
import { gramasDoItem, totaisDoFiltro, totalDaRefeicao, type EstadoEditor, type ItemEstado } from './estado';

const minuscula = (s: string) => s.charAt(0).toLocaleLowerCase('pt-BR') + s.slice(1); // "ou pão…", como no app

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
export function PreviaDoPaciente({ estado, seloIa, ligados }: { estado: EstadoEditor; seloIa: boolean; ligados: { listas: ListaLigada[]; conteudos: ConteudoLigado[] } }) {
  const livre = estado.modo === 'livre';
  const calorias = estado.mostrarCalorias && !livre;
  const refeicoes = [...estado.refeicoes].sort((a, b) => (a.horario === '' ? 1 : 0) - (b.horario === '' ? 1 : 0) || a.horario.localeCompare(b.horario));
  const totais = totaisDoFiltro(estado, 'todos');
  // um grupo de dias só, mas não a semana toda: o app diz os dias acima do total
  const diasDoTotal = estado.refeicoes.length > 0 && estado.refeicoes[0].diasSemana.length < TODOS_OS_DIAS.length ? `${rotuloDosDiasPorExtenso(estado.refeicoes[0].diasSemana)}: ` : '';
  const conteudos = ligados.conteudos.filter((c) => c.situacao === 'publicado' && c.contentId && c.tipo); // só o publicado chega ao app
  return (
    <div className="space-y-4">
      <div>
        <p className="font-titulo text-xl font-semibold wrap-break-word">{estado.titulo}</p>
        {seloIa && <p className="text-sm text-suave">{MSG_PLANO.seloIa}</p>}
      </div>
      {calorias && refeicoes.length > 0 && (
        totais.perfis.length > 0
          ? <ul>{totais.perfis.map((p) => <li key={p.rotulo}>{`${p.rotulo}: Total do dia: ${kcalTexto(p.total.kcal)} kcal`}</li>)}</ul>
          : <p>{`${diasDoTotal}Total do dia: ${kcalTexto(totais.total.kcal)} kcal`}</p>
      )}
      {refeicoes.length === 0 && <p className="text-suave">O plano ainda não tem refeições.</p>}
      {refeicoes.map((r) => (
        <section key={r.id} aria-label={r.nome || 'Refeição sem nome'} className="space-y-2 rounded-2xl border border-borda p-3">
          <h3 className="font-semibold wrap-break-word">{r.nome || 'Refeição sem nome'}{r.horario && <span className="font-normal text-suave"> · {r.horario}</span>}</h3>
          {r.diasSemana.length < TODOS_OS_DIAS.length && <p className="text-sm text-suave">{rotuloDosDias(r.diasSemana)}</p>}
          {calorias && <p className="text-sm text-suave">{`Cerca de ${kcalTexto(totalDaRefeicao(r).kcal)} kcal`}</p>}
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
                    {trocas.length > 0 && <p className="text-sm text-suave">{trocas.map((s) => `ou ${minuscula(s.nome)}, ${quantidade(s)}`).join(' · ')}</p>}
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
      {(ligados.listas.length > 0 || conteudos.length > 0) && (
        <section aria-label={MSG_PLANO_DIAS.ligado} className="space-y-3">
          <h3 className="font-semibold">{MSG_PLANO_DIAS.ligado}</h3>
          {ligados.listas.map((l) => (
            <details key={l.id} className="rounded-2xl border border-borda">
              <summary className="min-h-11 cursor-pointer p-3 wrap-break-word">{`${MSG_PLANO_DIAS.lista}: ${l.nome}`}</summary>
              <div className="space-y-3 px-3 pb-3">
                {l.orientacao && (
                  <div className="rounded-xl bg-linha p-3">
                    <p className="text-sm font-semibold">{MSG_PLANO_DIAS.suaNutricionista}</p>
                    <p className="whitespace-pre-line wrap-break-word">{l.orientacao}</p>
                  </div>
                )}
                {l.grupos.map((g, gi) => (
                  <div key={gi} className="space-y-1">
                    <h4 className="font-semibold wrap-break-word">{g.nome}</h4>
                    <ul className="divide-y divide-borda">
                      {g.itens.map((i, ii) => {
                        const n = nutrientesDoItem(i.porCem, i.quantidadeG);
                        return (
                          <li key={ii} className="flex justify-between gap-3 py-2">
                            <span className="wrap-break-word">{i.nome}</span>
                            <span className="text-right font-semibold">{quantidadeDoItem(i)}{calorias && !n.semValor.includes('kcal') && ` · ${kcalTexto(n.kcal)} kcal`}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          ))}
          {conteudos.length > 0 && (
            <div>
              <h4 className="font-semibold">{MSG_PLANO_DIAS.conteudos}</h4>
              <ul>{conteudos.map((c) => <li key={c.id} className="wrap-break-word">{c.titulo} <span className="text-sm text-suave">{`(${ROTULO_TIPO_CONTEUDO[c.tipo!]})`}</span></li>)}</ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
