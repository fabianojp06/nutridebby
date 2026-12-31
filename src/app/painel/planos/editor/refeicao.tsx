'use client';

import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import { BuscaAlimento, Selo } from '@/app/painel/alimentos/busca-alimento';
import { casasDecimais, formatarDecimal, lerDecimal } from '@/lib/numero';
import { maxLengthPorCaracteres } from '@/lib/text';
import { MSG_BUSCA } from '@/modules/alimentos/busca-avancada-constantes';
import { MSG_RECEITA } from '@/modules/conteudo/constantes';
import type { ReceitaParaPlano } from '@/modules/conteudo/receitas';
import type { MinhaRefeicaoDaLista } from '@/modules/plano-alimentar/biblioteca-constantes';
import { diferencaKcalDoItem, kcalTexto, nutrientesDoItem } from '@/modules/plano-alimentar/calculo';
import { MAX_TEXTO, MSG_DIAS, MSG_PLANO, MSG_TEXTO_LIVRE } from '@/modules/plano-alimentar/constantes';
import { DIA_CURTO, ORDEM_DIAS, rotuloDosDias, type DiaDaSemana } from '@/modules/plano-alimentar/dias';
import { chaveDoPainel, comTodos, itemComErro, type PainelDaRefeicao } from './aberturas';
import type { DestinoDaBusca } from './dialogo-busca';
import { gramasDoItem, medidaDaOpcao, opcaoDaMedida, opcoesDeMedida, referenciaDosEquivalentes, totalDaRefeicao, type Acao, type ItemEstado, type RefeicaoEstado } from './estado';
import { ITEM_DO_MENU, MenuSuspenso } from './menu-suspenso';
import { SalvarComoMinhaRefeicao } from './minhas-refeicoes';

export const CAMPO = 'w-full min-h-11 rounded-xl border border-campo bg-cartao p-2 text-texto';
/** `aria-describedby` com os ids que existem (dica fixa e erro do campo). */
export const descritoPor = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;
/** Abre o diálogo "Buscar alimento" (US-234) e guarda o botão que abriu, para o foco voltar a ele ao fechar. */
export type AbrirBusca = (destino: DestinoDaBusca, abridor: HTMLElement) => void;

const novoId = () => crypto.randomUUID(); // D8: gerado no evento, nunca no render
const LINK_PEQUENO = 'inline-flex min-h-11 items-center text-sm underline disabled:opacity-50';
/** As colunas do alimento: no celular, nome e menu na 1ª linha e medida, quantidade e energia na 2ª. */
const COLUNAS = 'grid grid-cols-[minmax(0,1fr)_4.5rem_5rem] items-center gap-x-3 gap-y-1 md:grid-cols-[minmax(0,1fr)_9rem_5rem_4rem_5.5rem_2.75rem] xl:grid-cols-[minmax(0,1fr)_14rem_5rem_4rem_5.5rem_2.75rem]';

const Seta = ({ aberta }: { aberta: boolean }) => (
  <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 motion-safe:transition-transform ${aberta ? 'rotate-90' : ''}`}><path d="m6 3 5 5-5 5" /></svg>
);

type Props = {
  r: RefeicaoEstado;
  /** O nome único na tela (`nomesAcessiveis`): "Almoço (seg a sex)" quando o nome se repete. */
  nome: string;
  livre: boolean;
  /** O dia do filtro (null em "Todos"): a refeição fixada na tela que não vale nele diz isso no cartão. */
  filtroDia: DiaDaSemana | null;
  aberta: boolean;
  aoAlternar: () => void;
  /** Os painéis abertos do rodapé (chaves de `chaveDoPainel`). */
  paineis: ReadonlySet<string>;
  aoAlternarPainel: (p: PainelDaRefeicao) => void;
  despachar: (a: Acao) => void;
  somenteLeitura: boolean;
  erros: Record<string, string>;
  podeAdicionarItem: boolean;
  receitas: ReceitaParaPlano[];
  abrirBusca: AbrirBusca;
  planId: string;
  /** US-237: com a biblioteca (rascunho ou modelo editável), "Salvar como minha refeição"; null = sem o botão. */
  aoSalvarMinha: ((m: MinhaRefeicaoDaLista) => void) | null;
};

/**
 * Uma refeição do plano: a linha com horário, nome e energia, que abre e fecha, e, aberta, os alimentos em colunas e o rodapé com
 * "Nome, horário e dias", "Receita" e "Observação". O conteúdo fechado continua montado (`hidden`): o que está sendo digitado, a
 * busca e as substituições abertas não se perdem.
 */
export function Refeicao({ r, nome, livre, filtroDia, aberta, aoAlternar, paineis, aoAlternarPainel, despachar, somenteLeitura, erros, podeAdicionarItem, receitas, abrirBusca, planId, aoSalvarMinha }: Props) {
  const totalRefeicao = totalDaRefeicao(r); // guardado por refeição (PM-PA9): só a editada é recalculada
  const [trocas, setTrocas] = useState<ReadonlySet<string>>(new Set());
  // a substituição com erro aparece e continua à vista depois de corrigida (o foco está nela)
  const trocasComErro = comTodos(trocas, r.itens.flatMap((i) => (i.substituiItemId && itemComErro(i, erros) ? [i.substituiItemId] : [])));
  if (trocasComErro !== trocas) setTrocas(trocasComErro);
  const chave = `refeicao:${r.id}`;
  const erro = (campo: string): string | undefined => erros[`${chave}:${campo}`];
  // RN-246: sem dia nenhum o servidor recusa (CHECK); o aviso já aparece ao desmarcar o último
  const erroDias = erro('dias') ?? (r.diasSemana.length === 0 ? MSG_DIAS.nenhum : undefined);
  const erroTexto = erro('descricaoLivre');
  const foraDoFiltro = filtroDia !== null && !r.diasSemana.includes(filtroDia);
  const dias = rotuloDosDias(r.diasSemana);
  const diasNaLinha = r.diasSemana.length > 0 && r.diasSemana.length < ORDEM_DIAS.length && !nome.includes(dias);
  const painelAberto = (p: PainelDaRefeicao) => paineis.has(chaveDoPainel(r.id, p));
  const mostrarTrocas = (id: string, mostrar: boolean) => setTrocas((t) => new Set(mostrar ? [...t, id] : [...t].filter((x) => x !== id)));
  const botaoDoPainel = (p: PainelDaRefeicao, texto: string) => (
    <button type="button" aria-expanded={painelAberto(p)} aria-controls={`${r.id}-painel-${p}`} onClick={() => aoAlternarPainel(p)} className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full px-3 text-left font-medium text-link hover:bg-linha">
      <Seta aberta={painelAberto(p)} />
      <span className="min-w-0 truncate">{texto}</span>
      <span className="sr-only">: {nome}</span>
    </button>
  );
  return (
    <section aria-labelledby={`${r.id}-titulo`} className="rounded-2xl border border-borda bg-cartao">
      <h2>
        <button type="button" aria-expanded={aberta} aria-controls={`${r.id}-corpo`} onClick={aoAlternar} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-2 text-left hover:bg-linha">
          <Seta aberta={aberta} />
          {/* a publicação exige o horário (US-025): a falta aparece mesmo com a refeição fechada */}
          {r.horario ? <span className="text-suave tabular-nums">{r.horario}</span> : !somenteLeitura && <span className="text-sm font-semibold text-aviso">sem horário</span>}
          <span className="min-w-0 flex-1">
            <span id={`${r.id}-titulo`} className="text-lg font-semibold wrap-break-word">{nome}</span>
            {diasNaLinha && <span className="block text-sm text-suave">{dias}</span>}
          </span>
          {!livre && <span className="whitespace-nowrap font-semibold tabular-nums">{kcalTexto(totalRefeicao.kcal)} kcal</span>}
        </button>
      </h2>

      <div id={`${r.id}-corpo`} hidden={!aberta} className="border-t border-borda">
        {livre ? (
          // RN-243: o texto da refeição no lugar dos alimentos; o id `<refeição>-descricao` é o alvo do link do erro
          <div className="space-y-1 p-4">
            <label htmlFor={`${r.id}-descricao`} className="block font-medium">O que comer<span className="sr-only"> em {nome}</span></label>
            <p id={`${r.id}-descricao-dica`} className="text-sm text-suave">{MSG_TEXTO_LIVRE.apareceNoApp}</p>
            <textarea
              id={`${r.id}-descricao`}
              rows={4}
              maxLength={maxLengthPorCaracteres(MAX_TEXTO)}
              disabled={somenteLeitura}
              value={r.descricao}
              onChange={(e) => despachar({ tipo: 'refeicao', id: r.id, campo: 'descricao', valor: e.target.value })}
              aria-invalid={erroTexto ? true : undefined}
              aria-describedby={descritoPor(`${r.id}-descricao-dica`, erroTexto && `${r.id}-descricao-erro`)}
              className={CAMPO}
            />
            {erroTexto && <p id={`${r.id}-descricao-erro`} role="alert" className="text-sm text-erro">{erroTexto}</p>}
          </div>
        ) : (
          <>
            {r.itens.length > 0 && (
              // só visual: cada campo tem o próprio nome acessível
              <div aria-hidden="true" className={`${COLUNAS} max-md:hidden px-4 py-2 text-sm font-medium text-suave`}>
                <span>Alimento</span><span>Medida</span><span>Quantidade</span><span className="text-right">Peso</span><span className="text-right">Energia</span><span />
              </div>
            )}
            <ul className="divide-y divide-borda md:border-t md:border-borda">
              {r.itens.map((i) => {
                const principal = r.itens.find((x) => x.id === i.substituiItemId) ?? null;
                if (principal && !trocas.has(principal.id)) return null;
                return (
                  <ItemLinha
                    key={i.id}
                    i={i}
                    refeicaoId={r.id}
                    refeicao={nome}
                    principal={principal}
                    trocas={r.itens.filter((x) => x.substituiItemId === i.id).length}
                    trocasAbertas={trocas.has(i.id)}
                    mostrarTrocas={mostrarTrocas}
                    despachar={despachar}
                    somenteLeitura={somenteLeitura}
                    erros={erros}
                    podeAdicionarItem={podeAdicionarItem}
                    limiteId={`${r.id}-limite`}
                    abrirBusca={abrirBusca}
                  />
                );
              })}
            </ul>
            {!somenteLeitura && (
              <div className={`px-4 py-3 ${r.itens.length > 0 ? 'border-t border-borda' : ''}`}>
                {podeAdicionarItem ? (
                  <>
                    <BuscaAlimento rotulo={`Adicionar alimento em ${nome}`} aoEscolher={(a) => despachar({ tipo: 'adicionarItem', refeicaoId: r.id, id: novoId(), alimento: a })} />
                    {/* §4.3: o diálogo com esta refeição como destino; o nome acessível leva a refeição (RNF-232) */}
                    <button type="button" onClick={(e) => abrirBusca({ refeicaoId: r.id, refeicao: nome, referencia: null, aba: 'lista' }, e.currentTarget)} className={LINK_PEQUENO}>
                      {MSG_BUSCA.maisOpcoes}<span className="sr-only"> em {nome}</span>
                    </button>
                  </>
                ) : (
                  <p id={`${r.id}-limite`} className="text-sm text-suave">{MSG_PLANO.limite}</p>
                )}
              </div>
            )}
          </>
        )}

        <div className="flex flex-wrap items-center gap-x-1 border-t border-borda px-2 py-1">
          {botaoDoPainel('dados', 'Nome, horário e dias')}
          {botaoDoPainel('receita', r.receita ? `Receita: ${r.receita.titulo || MSG_RECEITA.indisponivel}` : 'Receita')}
          {botaoDoPainel('obs', r.observacao ? 'Observação (preenchida)' : 'Observação')}
          {!somenteLeitura && (
            <div className="ml-auto">
              <MenuSuspenso rotulo={`Mais ações de ${nome}`} manter>
                {({ fechar }) => (
                  <>
                    {aoSalvarMinha && <SalvarComoMinhaRefeicao planId={planId} refeicao={r} nome={nome} modo={livre ? 'livre' : 'calculado'} aoSalvar={aoSalvarMinha} />}
                    <button
                      type="button"
                      className={ITEM_DO_MENU}
                      onClick={() => {
                        if (!window.confirm(`Remover ${r.nome || 'esta refeição'}?`)) return;
                        fechar();
                        despachar({ tipo: 'removerRefeicao', id: r.id });
                      }}
                    >
                      Remover refeição
                    </button>
                  </>
                )}
              </MenuSuspenso>
            </div>
          )}
        </div>

        <div id={`${r.id}-painel-dados`} hidden={!painelAberto('dados')} className="px-4 pb-4">
          <fieldset disabled={somenteLeitura} className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor={`${r.id}-nome`} className="block font-medium">Refeição</label>
              <input id={`${r.id}-nome`} value={r.nome} onChange={(e) => despachar({ tipo: 'refeicao', id: r.id, campo: 'nome', valor: e.target.value })} className={CAMPO} />
              {erro('nome') && <p role="alert" className="text-sm text-erro">{erro('nome')}</p>}
            </div>
            <div className="space-y-1">
              <label htmlFor={`${r.id}-horario`} className="block font-medium">Horário<span className="sr-only"> de {nome}</span></label>
              <input id={`${r.id}-horario`} type="time" value={r.horario} onChange={(e) => despachar({ tipo: 'refeicao', id: r.id, campo: 'horario', valor: e.target.value })} className={CAMPO} />
              {erro('horario') && <p role="alert" className="text-sm text-erro">{erro('horario')}</p>}
            </div>
            {/* RN-246: o id `<refeição>-dias` é o alvo do link do erro da publicação (campo-do-erro.ts) */}
            <fieldset id={`${r.id}-dias`} tabIndex={-1} aria-describedby={descritoPor(foraDoFiltro && `${r.id}-dias-filtro`, erroDias && `${r.id}-dias-erro`)} className="space-y-1 sm:col-span-3">
              <legend className="font-medium">Dias<span className="sr-only"> de {nome}</span></legend>
              <div className="flex flex-wrap gap-x-3">
                {ORDEM_DIAS.map((d) => (
                  <label key={d} className="inline-flex min-h-11 min-w-11 items-center gap-1">
                    <input type="checkbox" checked={r.diasSemana.includes(d)} onChange={(e) => despachar({ tipo: 'dia', id: r.id, dia: d, marcado: e.target.checked })} />
                    {DIA_CURTO[d]}
                  </label>
                ))}
              </div>
              {/* região viva já na tela com o filtro de um dia: o aviso é lido ao desmarcar o dia filtrado */}
              {filtroDia !== null && (
                <p id={`${r.id}-dias-filtro`} role="status" className="text-sm font-semibold text-aviso">{foraDoFiltro ? MSG_DIAS.foraDoFiltro(DIA_CURTO[filtroDia]) : ''}</p>
              )}
              {erroDias && <p id={`${r.id}-dias-erro`} role="alert" className="text-sm text-erro">{erroDias}</p>}
            </fieldset>
          </fieldset>
        </div>

        <div id={`${r.id}-painel-receita`} hidden={!painelAberto('receita')} className="space-y-1 px-4 pb-4">
          <label htmlFor={`${r.id}-receita`} className="block font-medium">Sugestão de receita<span className="sr-only"> em {nome}</span></label>
          <select
            id={`${r.id}-receita`}
            disabled={somenteLeitura}
            value={r.receita?.id ?? ''}
            onChange={(e) => {
              const x = receitas.find((y) => y.id === e.target.value);
              despachar({ tipo: 'receita', id: r.id, receita: x ? { id: x.id, titulo: x.titulo } : null });
            }}
            aria-invalid={erro('receita') ? true : undefined}
            aria-describedby={erro('receita') ? `${r.id}-receita-erro` : r.receita && !r.receita.disponivel ? `${r.id}-receita-aviso` : undefined}
            className={CAMPO}
          >
            <option value="">Nenhuma</option>
            {r.receita && !r.receita.disponivel && <option value={r.receita.id}>{r.receita.titulo || MSG_RECEITA.indisponivel}</option>}
            {receitas.map((x) => <option key={x.id} value={x.id}>{x.titulo}</option>)}
          </select>
          {erro('receita') && <p id={`${r.id}-receita-erro`} role="alert" className="text-sm text-erro">{erro('receita')}</p>}
        </div>
        {/* fora do painel: a receita que saiu do ar é avisada mesmo com ele fechado */}
        {r.receita && !r.receita.disponivel && <p id={`${r.id}-receita-aviso`} className="px-4 pb-4 text-sm font-semibold text-aviso">{MSG_RECEITA.indisponivel}</p>}

        <div id={`${r.id}-painel-obs`} hidden={!painelAberto('obs')} className="space-y-1 px-4 pb-4">
          <label htmlFor={`${r.id}-obs`} className="block font-medium">Observação</label>
          <p id={`${r.id}-obs-dica`} className="text-sm text-suave">{MSG_TEXTO_LIVRE.apareceNoApp}</p>
          <textarea
            id={`${r.id}-obs`}
            rows={2}
            maxLength={maxLengthPorCaracteres(MAX_TEXTO)}
            disabled={somenteLeitura}
            value={r.observacao}
            onChange={(e) => despachar({ tipo: 'refeicao', id: r.id, campo: 'observacao', valor: e.target.value })}
            aria-invalid={erro('observacao') ? true : undefined}
            aria-describedby={descritoPor(`${r.id}-obs-dica`, erro('observacao') && `${r.id}-obs-erro`)}
            className={CAMPO}
          />
          {erro('observacao') && <p id={`${r.id}-obs-erro`} role="alert" className="text-sm text-erro">{erro('observacao')}</p>}
        </div>
      </div>
    </section>
  );
}

type ItemLinhaProps = {
  i: ItemEstado;
  refeicaoId: string;
  /** O nome único da refeição na tela (destino do diálogo de busca). */
  refeicao: string;
  principal: ItemEstado | null;
  /** Quantas substituições o alimento tem e se elas estão à vista. */
  trocas: number;
  trocasAbertas: boolean;
  mostrarTrocas: (itemId: string, mostrar: boolean) => void;
  despachar: (a: Acao) => void;
  somenteLeitura: boolean;
  erros: Record<string, string>;
  podeAdicionarItem: boolean;
  /** Id do aviso de limite da refeição: o botão de substituição desabilitado aponta para ele. */
  limiteId: string;
  abrirBusca: AbrirBusca;
};

function ItemLinha({ i, refeicaoId, refeicao, principal, trocas, trocasAbertas, mostrarTrocas, despachar, somenteLeitura, erros, podeAdicionarItem, limiteId, abrirBusca }: ItemLinhaProps) {
  const id = useId();
  const linha = useRef<HTMLLIElement>(null);
  const [substituindo, setSubstituindo] = useState(false);
  const g = gramasDoItem(i);
  const n = g === null ? null : nutrientesDoItem(i.porCem, g);
  const gp = principal ? gramasDoItem(principal) : null;
  const np = principal && gp !== null ? nutrientesDoItem(principal.porCem, gp) : null;
  const dif = n && np ? diferencaKcalDoItem(n, np) : null; // sem kcal na TACO de um dos lados: nenhuma, como no PDF
  const errQ = erros[`item:${i.id}:quantidadeG`] ?? erros[`item:${i.id}:medida`] ?? (g === null ? MSG_PLANO.quantidade : undefined);
  const errAlimento = erros[`item:${i.id}:foodId`];
  const referencia = referenciaDosEquivalentes(i); // nula com a quantidade em erro: "Equivalentes" fica desabilitado
  const comErroNoCampo = { 'aria-invalid': errQ ? true : undefined, 'aria-describedby': errQ ? `${i.id}-erro` : undefined } as const;
  const peso = g === null ? '—' : `${formatarDecimal(g, casasDecimais(g))} g`;
  // com a medida gravada fora da lista (medida própria excluída), o select aparece mesmo sem outras medidas
  const comMedidas = i.medidas.length > 0 || Boolean(i.medida && !somenteLeitura);
  return (
    <li ref={linha} className={`px-4 py-2 ${principal ? 'bg-linha pl-8' : ''}`}>
      <div className={COLUNAS}>
        <div className="col-span-2 md:col-span-1">
          <p className="wrap-break-word">{principal && <span className="text-sm text-suave">ou </span>}<span className="font-medium">{i.nome}</span> <Selo fonte={i.fonte} /></p>
          {trocas > 0 && (
            <button type="button" aria-expanded={trocasAbertas} onClick={() => mostrarTrocas(i.id, !trocasAbertas)} className="inline-flex min-h-8 items-center text-sm text-link underline">
              {trocasAbertas ? 'Ocultar' : 'Ver'} {trocas === 1 ? '1 substituição' : `${trocas} substituições`}<span className="sr-only"> de {i.nome}</span>
            </button>
          )}
        </div>
        <fieldset disabled={somenteLeitura} className="contents">
          <div className="max-md:row-start-2">
            {comMedidas ? (
              <>
                <label htmlFor={`${i.id}-medida`} className="sr-only">Medida de {i.nome}</label>
                <select id={`${i.id}-medida`} value={opcaoDaMedida(i)} onChange={(e) => despachar({ tipo: 'medida', itemId: i.id, medida: medidaDaOpcao(i, e.target.value) })} className={CAMPO}>
                  <option value="">gramas</option>
                  {opcoesDeMedida(i).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                </select>
              </>
            ) : (
              // publicado ou arquivado: a medida do alimento em texto (a lista de medidas não vem com o plano)
              i.medida ? <span className="block px-3 wrap-break-word">{(lerDecimal(i.qtdTexto) ?? 1) < 2 ? i.medida.nome : i.medida.plural}</span> : <span aria-hidden="true" className="px-3 text-suave">gramas</span>
            )}
          </div>
          <div className="max-md:row-start-2">
            {i.medida ? (
              <>
                <label htmlFor={`${i.id}-qtd`} className="sr-only">Quantidade de {i.nome}</label>
                <input id={`${i.id}-qtd`} inputMode="decimal" value={i.qtdTexto} onChange={(e) => despachar({ tipo: 'qtdMedida', itemId: i.id, valor: e.target.value })} {...comErroNoCampo} className={`${CAMPO} text-right`} />
              </>
            ) : (
              <>
                <label htmlFor={`${i.id}-g`} className="sr-only">Gramas de {i.nome}</label>
                <input id={`${i.id}-g`} inputMode="decimal" value={i.quantidadeTexto} onChange={(e) => despachar({ tipo: 'quantidade', itemId: i.id, valor: e.target.value })} {...comErroNoCampo} className={`${CAMPO} text-right`} />
              </>
            )}
          </div>
        </fieldset>
        <p className="max-md:hidden text-right text-sm tabular-nums">{peso}</p>
        <p className="text-right text-sm tabular-nums max-md:row-start-2" data-testid={`kcal-${i.id}`}>
          {n === null ? '—' : n.semValor.includes('kcal') ? MSG_PLANO.semValor(i.fonte) : `${kcalTexto(n.kcal)} kcal`}
          {dif && ' '}
          {dif && <span className="block text-suave">({dif})</span>}
          {/* no celular não cabe a coluna do peso: com medida caseira, os gramas vêm junto da energia */}
          {i.medida && ' '}
          {i.medida && <span className="block text-suave md:hidden">{peso}</span>}
        </p>
        <div data-menu-do-item className="justify-self-end max-md:col-start-3 max-md:row-start-1">
          {!somenteLeitura && (
            <MenuSuspenso rotulo={`Mais ações de ${i.nome}`}>
              {({ fechar, gatilho }) => (
                <>
                  {principal === null && (
                    <>
                      <button
                        type="button"
                        className={ITEM_DO_MENU}
                        disabled={!podeAdicionarItem}
                        aria-describedby={podeAdicionarItem ? undefined : limiteId}
                        onClick={() => {
                          fechar();
                          setSubstituindo(true);
                          mostrarTrocas(i.id, true);
                          requestAnimationFrame(() => document.getElementById(id)?.querySelector('input')?.focus());
                        }}
                      >
                        Adicionar substituição<span className="sr-only"> para {i.nome}</span>
                      </button>
                      {/* US-234: o diálogo já na aba Equivalentes, com o item como referência; o escolhido entra como substituição */}
                      <button
                        type="button"
                        className={ITEM_DO_MENU}
                        disabled={!referencia}
                        aria-describedby={referencia ? undefined : errQ ? `${i.id}-erro` : undefined}
                        onClick={() => {
                          const abridor = gatilho();
                          if (!referencia || !abridor) return;
                          fechar();
                          mostrarTrocas(i.id, true);
                          abrirBusca({ refeicaoId, refeicao, aba: 'equivalentes', referencia: { itemId: i.id, nomeItem: i.nome, ...referencia } }, abridor);
                        }}
                      >
                        {MSG_BUSCA.abas.equivalentes}<span className="sr-only"> de {i.nome}</span>
                      </button>
                    </>
                  )}
                  {/* o menu continua aberto: subir ou descer várias posições seguidas */}
                  <button type="button" className={ITEM_DO_MENU} onClick={() => despachar({ tipo: 'moverItem', itemId: i.id, direcao: -1 })}>Subir<span className="sr-only"> {i.nome}</span></button>
                  <button type="button" className={ITEM_DO_MENU} onClick={() => despachar({ tipo: 'moverItem', itemId: i.id, direcao: 1 })}>Descer<span className="sr-only"> {i.nome}</span></button>
                  {i.medidas.length === 0 && <Link href={`/painel/alimentos/${i.foodId}`} target="_blank" className={ITEM_DO_MENU}>Cadastrar medida caseira<span className="sr-only"> de {i.nome}</span></Link>}
                  <button type="button" className={ITEM_DO_MENU} onClick={() => despachar({ tipo: 'removerItem', itemId: i.id })}>Remover<span className="sr-only"> {i.nome}</span></button>
                </>
              )}
            </MenuSuspenso>
          )}
        </div>
      </div>
      {errQ && <p id={`${i.id}-erro`} role="alert" className="text-sm text-erro">{errQ}</p>}
      {errAlimento && <p role="alert" className="text-sm text-erro">{errAlimento}</p>}
      {substituindo && podeAdicionarItem && (
        <div id={id} className="space-y-1 py-2">
          <BuscaAlimento
            rotulo={`Substituição para ${i.nome}`}
            aoEscolher={(a) => {
              despachar({ tipo: 'adicionarItem', refeicaoId, id: novoId(), alimento: a, substituiItemId: i.id });
              setSubstituindo(false);
            }}
          />
          <button type="button" className={LINK_PEQUENO} onClick={() => {
              setSubstituindo(false);
              linha.current?.querySelector<HTMLElement>('[data-menu-do-item] > div > button')?.focus();
            }}>Cancelar<span className="sr-only"> a substituição para {i.nome}</span></button>
        </div>
      )}
    </li>
  );
}
