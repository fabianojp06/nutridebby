'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BuscaAlimento, Selo } from '@/app/painel/alimentos/busca-alimento';
import { ehNavegacaoInterna } from '@/app/painel/planos/editor/navegacao';
import { Botao } from '@/components/ui/botao';
import { Carregando } from '@/components/ui/carregando';
import { casasDecimais, formatarDecimal } from '@/lib/numero';
import { formatarNutriente, NUTRIENTES, type ChaveNutriente } from '@/modules/alimentos/nutrientes';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { distribuicaoMacros, gTexto, kcalTexto, nutrientesDoItem } from '@/modules/plano-alimentar/calculo';
import { comparacaoDoRecordatorio, microsDoRecordatorio, totalDoRecordatorio } from '@/modules/recordatorio/calculo';
import { MAX_ITENS_RECORDATORIO, MAX_REFEICOES_RECORDATORIO, MSG_RECORDATORIO as M, REFEICOES_DO_DIARIO } from '@/modules/recordatorio/constantes';
import { salvarRecordatorioAction } from './actions';
import {
  errosParaOEstado, gramasDoItem, idDoCampo, itemDoAlimento, itemSemCadastro, paraCalculo, paraEnvio, refeicaoVazia, resumoDosErros, rotuloDaRefeicao,
  type EstadoEd, type ItemEd, type RefeicaoEd,
} from './estado';

const SALVANDO = 'Salvando…';
const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
const BOTAO_PEQUENO = 'inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-4 text-texto hover:bg-linha disabled:opacity-50';

type Props = {
  patientId: string;
  /** Nulo = recordatório novo. */
  recordatorioId: string | null;
  inicial: EstadoEd;
  hoje: string;
  desde: string;
  pesoKg: number | null;
  metaKcal: number | null;
  getKcal: number | null;
  somenteLeitura: boolean;
  /** Chegou do "Salvar" de um recordatório novo: a mensagem de salvo já aparece. */
  salvoAoAbrir?: boolean;
};

/**
 * Plano 27, Tarefa 9b (US-526, §7): o editor do recordatório 24 h — controlado, um `fieldset` por refeição, cartões por item
 * (a 360 px não há tabela larga), "Total do dia" calculado aqui enquanto digita, SEM `aria-live` (a região viva é só a
 * mensagem de salvo, montada antes do texto), foco depois de "Remover" e confirmação própria ao sair com mudança não salva.
 * Salvar por botão, nunca por autosave (registro clínico datado e auditado, QP-D32).
 */
export function EditorRecordatorio({ patientId, recordatorioId, inicial, hoje, desde, pesoKg, metaKcal, getKcal, somenteLeitura, salvoAoAbrir }: Props) {
  const router = useRouter();
  const [e, setE] = useState<EstadoEd>(inicial);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState(salvoAoAbrir ? M.salvo : ''); // vindo do "Salvar" de um novo: a mensagem já está lá
  const [sairPara, setSairPara] = useState<string | null>(null);
  const [foco, setFoco] = useState<{ id: string; n: number } | null>(null);
  const [focarResumo, setFocarResumo] = useState(0);
  const [salvoEm, setSalvoEm] = useState(() => JSON.stringify(paraEnvio(inicial))); // o que está gravado: a mudança não salva é a diferença
  const saindo = useRef(false);
  const pedidosDeFoco = useRef(0);
  const resumo = useRef<HTMLDivElement>(null);
  const dialogo = useRef<HTMLDialogElement>(null);

  const sujo = !somenteLeitura && JSON.stringify(paraEnvio(e)) !== salvoEm;
  const itensDoDia = useMemo(() => paraCalculo(e), [e]);
  const total = useMemo(() => totalDoRecordatorio(itensDoDia), [itensDoDia]);
  const macros = distribuicaoMacros(total.total, pesoKg);
  const comparacao = comparacaoDoRecordatorio(total.total.kcal, metaKcal, getKcal);
  const nItens = e.refeicoes.reduce((n, r) => n + r.itens.length, 0);

  useEffect(() => {
    if (focarResumo) resumo.current?.focus();
  }, [focarResumo]);
  useEffect(() => {
    if (!foco) return;
    const el = document.getElementById(foco.id);
    (el?.matches('input, button') ? el : el?.querySelector('input'))?.focus();
  }, [foco]);
  useLayoutEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (sairPara && !d.open) {
      d.showModal();
      d.querySelector<HTMLButtonElement>('[data-continuar]')?.focus(); // o foco vai a "Continuar editando", nunca ao "Sair"
    }
    if (!sairPara && d.open) d.close();
  }, [sairPara]);
  // fechar a aba ou recarregar com mudança não salva
  useEffect(() => {
    if (!sujo) return;
    const avisar = (ev: BeforeUnloadEvent) => {
      if (!saindo.current) ev.preventDefault();
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [sujo]);
  // link interno com mudança não salva: a confirmação própria (captura no document, antes do onClick do <Link>)
  useEffect(() => {
    if (!sujo) return;
    const aoClicar = (ev: MouseEvent) => {
      if (saindo.current) return;
      const a = ev.target instanceof Element ? ev.target.closest('a[href]') : null;
      const link = a instanceof HTMLAnchorElement ? { href: a.href, target: a.target, temDownload: a.hasAttribute('download') } : null;
      if (!link || !ehNavegacaoInterna(ev, link, window.location.href)) return;
      ev.preventDefault();
      ev.stopPropagation();
      setSairPara(link.href);
    };
    document.addEventListener('click', aoClicar, true);
    return () => document.removeEventListener('click', aoClicar, true);
  }, [sujo]);

  const mudou = (f: (x: EstadoEd) => EstadoEd) => {
    setMensagem('');
    setE(f);
  };
  const naRefeicao = (rid: string, f: (r: RefeicaoEd) => RefeicaoEd) => mudou((x) => ({ ...x, refeicoes: x.refeicoes.map((r) => (r.id === rid ? f(r) : r)) }));
  const noItem = (iid: string, f: (i: ItemEd) => ItemEd) => mudou((x) => ({ ...x, refeicoes: x.refeicoes.map((r) => ({ ...r, itens: r.itens.map((i) => (i.id === iid ? f(i) : i)) })) }));

  const removerItem = (r: RefeicaoEd, i: ItemEd) => {
    const k = r.itens.findIndex((x) => x.id === i.id);
    const proximo = r.itens[k + 1] ?? r.itens[k - 1];
    naRefeicao(r.id, (x) => ({ ...x, itens: x.itens.filter((y) => y.id !== i.id) }));
    // depois de "Remover", o foco vai ao item seguinte (ou ao anterior), ou à busca da refeição se era o único
    setFoco({ id: proximo ? `remover-${proximo.id}` : `busca-${r.id}`, n: ++pedidosDeFoco.current });
  };

  const salvar = async () => {
    setSalvando(true);
    setMensagem('');
    try {
      const r = await salvarRecordatorioAction(patientId, recordatorioId, paraEnvio(e));
      if (!r.ok) {
        setErros(errosParaOEstado(r.erros, e));
        setFocarResumo((n) => n + 1);
        return;
      }
      setErros({});
      setSalvoEm(JSON.stringify(paraEnvio(e)));
      const base = `/painel/pacientes/${patientId}/anamnese/recordatorios`;
      if (recordatorioId === null) {
        saindo.current = true;
        router.replace(`${base}/${r.id}?ok=salvo`);
      } else {
        setMensagem(M.salvo);
        router.refresh();
      }
    } catch {
      setErros({ geral: M.erro.invalido });
      setFocarResumo((n) => n + 1);
    } finally {
      setSalvando(false);
    }
  };

  const sair = () => {
    const destino = sairPara;
    saindo.current = true;
    setSairPara(null);
    if (destino) router.push(destino);
  };

  const lista = Object.entries(erros);
  const erro = (chave: string) => erros[chave];
  const campoErro = (chave: string) => (erro(chave) ? { 'aria-invalid': true as const, 'aria-describedby': `${idDoCampo(chave)}-erro` } : {});
  const textoErro = (chave: string) => (erro(chave) ? <p id={`${idDoCampo(chave)}-erro`} role="alert" className="text-sm text-erro">{erro(chave)}</p> : null);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-6">
        {/* a região viva existe antes do texto: o "salvo" é anunciado ao entrar */}
        <p role="status" data-guia="recordatorio-salvo" className={mensagem ? 'rounded-2xl border border-ok bg-ok-fundo p-3 text-ok' : 'sr-only'}>{mensagem}</p>
        <div ref={resumo} role="alert" tabIndex={-1} className={lista.length ? 'space-y-1 rounded-2xl border border-erro bg-erro-fundo p-3 text-erro' : undefined}>
          {lista.length > 0 && (
            <>
              <p className="font-semibold">{resumoDosErros(lista.length)}</p>
              <ul className="list-disc pl-5">
                {lista.map(([k, v]) => (
                  <li key={k}><a href={`#${idDoCampo(k)}`} className="underline" onClick={(ev) => { ev.preventDefault(); document.getElementById(idDoCampo(k))?.focus(); }}>{v}</a></li>
                ))}
              </ul>
            </>
          )}
        </div>

        <fieldset disabled={somenteLeitura || salvando} className="space-y-4 border-0 p-0">
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <label htmlFor={idDoCampo('diaRelatado')} className="block font-medium">{M.diaRelatado}</label>
              <input
                id={idDoCampo('diaRelatado')} type="date" min={desde} max={hoje} value={e.diaRelatado}
                onChange={(ev) => mudou((x) => ({ ...x, diaRelatado: ev.target.value }))} className={CAMPO} {...campoErro('diaRelatado')}
                aria-describedby={erro('diaRelatado') ? `${idDoCampo('diaRelatado')}-erro` : 'dica-dia'}
              />
              <p id="dica-dia" className="text-sm text-suave">{M.diaDica}</p>
              {textoErro('diaRelatado')}
            </div>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={e.diaAtipico} onChange={(ev) => mudou((x) => ({ ...x, diaAtipico: ev.target.checked }))} className="size-5" />
              {M.diaForaDoComum}
            </label>
          </div>

          {e.refeicoes.map((r) => {
            const rotulo = rotuloDaRefeicao(r);
            const ch = `refeicao:${r.id}`;
            return (
              <fieldset key={r.id} id={idDoCampo(ch)} tabIndex={-1} className="space-y-3 rounded-2xl border border-borda bg-cartao p-4">
                <legend className="px-1 font-semibold">{rotulo}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label htmlFor={idDoCampo(`${ch}:refeicao`)} className="block text-sm">{M.editor.refeicao}</label>
                    <select id={idDoCampo(`${ch}:refeicao`)} value={r.refeicao} onChange={(ev) => naRefeicao(r.id, (x) => ({ ...x, refeicao: ev.target.value }))} className={CAMPO} {...campoErro(`${ch}:refeicao`)}>
                      {REFEICOES_DO_DIARIO.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                  {r.refeicao === 'Outro' && (
                    <div className="space-y-1">
                      <label htmlFor={idDoCampo(`${ch}:refeicaoNome`)} className="block text-sm">{M.editor.nomeDaRefeicao}</label>
                      <input id={idDoCampo(`${ch}:refeicaoNome`)} value={r.refeicaoNome} onChange={(ev) => naRefeicao(r.id, (x) => ({ ...x, refeicaoNome: ev.target.value }))} className={CAMPO} {...campoErro(`${ch}:refeicaoNome`)} />
                      {textoErro(`${ch}:refeicaoNome`)}
                    </div>
                  )}
                  <div className="space-y-1">
                    <label htmlFor={idDoCampo(`${ch}:horario`)} className="block text-sm">{M.editor.horario}</label>
                    <input id={idDoCampo(`${ch}:horario`)} type="time" value={r.horario} onChange={(ev) => naRefeicao(r.id, (x) => ({ ...x, horario: ev.target.value }))} className={CAMPO} {...campoErro(`${ch}:horario`)} />
                    {textoErro(`${ch}:horario`)}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={idDoCampo(`${ch}:local`)} className="block text-sm">{M.editor.local}</label>
                    <input id={idDoCampo(`${ch}:local`)} value={r.local} onChange={(ev) => naRefeicao(r.id, (x) => ({ ...x, local: ev.target.value }))} className={CAMPO} {...campoErro(`${ch}:local`)} />
                    {textoErro(`${ch}:local`)}
                  </div>
                </div>
                {textoErro(`${ch}:refeicao`)}
                {textoErro(ch)}

                <ul className="space-y-3">
                  {r.itens.map((i) => (
                    <LinhaDoItem key={i.id} i={i} rotuloRefeicao={rotulo} aoMudar={(f) => noItem(i.id, f)} aoRemover={() => removerItem(r, i)} erro={erro} campoErro={campoErro} textoErro={textoErro} />
                  ))}
                </ul>

                <div id={`busca-${r.id}`} className="space-y-2">
                  <BuscaAlimento
                    rotulo={`${M.incluirAlimento} em ${rotulo}`}
                    aoEscolher={(a) => nItens < MAX_ITENS_RECORDATORIO && naRefeicao(r.id, (x) => ({ ...x, itens: [...x.itens, itemDoAlimento(a)] }))}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={BOTAO_PEQUENO} disabled={nItens >= MAX_ITENS_RECORDATORIO} onClick={() => naRefeicao(r.id, (x) => ({ ...x, itens: [...x.itens, itemSemCadastro()] }))}>
                      {M.itemSemCadastro}
                    </button>
                    {e.refeicoes.length > 1 && (
                      <button type="button" className={BOTAO_PEQUENO} aria-label={M.editor.removerRefeicao(rotulo)} onClick={() => mudou((x) => ({ ...x, refeicoes: x.refeicoes.filter((y) => y.id !== r.id) }))}>
                        Remover refeição
                      </button>
                    )}
                  </div>
                </div>
              </fieldset>
            );
          })}

          <button type="button" data-guia="recordatorio-incluir-refeicao" className={BOTAO_PEQUENO} disabled={e.refeicoes.length >= MAX_REFEICOES_RECORDATORIO} onClick={() => mudou((x) => ({ ...x, refeicoes: [...x.refeicoes, refeicaoVazia('Almoço')] }))}>
            {M.incluirRefeicao}
          </button>

          <div className="space-y-1">
            <label htmlFor={idDoCampo('observacao')} className="block font-medium">{M.observacao}</label>
            <textarea id={idDoCampo('observacao')} rows={3} value={e.observacao} onChange={(ev) => mudou((x) => ({ ...x, observacao: ev.target.value }))} className={`${CAMPO} whitespace-pre-line wrap-break-word`} {...campoErro('observacao')} />
            {textoErro('observacao')}
          </div>
        </fieldset>

        {!somenteLeitura && (
          <Botao type="button" onClick={salvar} disabled={salvando} aria-busy={salvando || undefined}>
            {salvando ? (
              <>
                <Carregando />
                {SALVANDO}
              </>
            ) : (
              M.salvar
            )}
          </Botao>
        )}
      </div>

      <aside className="space-y-3 rounded-2xl border border-borda bg-cartao p-4 lg:sticky lg:top-4 lg:self-start" data-guia="recordatorio-total">
        <h2 className="font-titulo text-lg font-semibold">{M.totalDoDia}</h2>
        <p className="text-2xl font-semibold">{kcalTexto(total.total.kcal)} kcal</p>
        {total.semValor.kcal > 0 && <p className="text-sm text-suave">{M.semValorNaTabela(total.semValor.kcal)}</p>}
        <dl className="space-y-1 text-sm">
          {([['Proteína', macros.proteina], ['Carboidrato', macros.carboidrato], ['Lipídio', macros.lipidio]] as const).map(([nome, m]) => (
            <div key={nome} className="flex flex-wrap justify-between gap-x-3">
              <dt>{nome}</dt>
              <dd>{gTexto(m.g)} g{m.gPorKg !== null && ` · ${formatarDecimal(m.gPorKg, 1)} g/kg`}{m.pctVet !== null && ` · ${formatarDecimal(m.pctVet, 0)}% do VET`}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-x-3"><dt>Fibra</dt><dd>{gTexto(macros.fibraG)} g</dd></div>
        </dl>
        {pesoKg === null && <p className="text-sm text-suave">{MSG_PLANO.semPeso}</p>}
        {total.semCalculo > 0 && <p className="text-sm">{M.itensSemCalculo(total.semCalculo)}</p>}
        {comparacao.meta && <p className="text-sm">{comparacao.meta}</p>}
        {comparacao.get && <p className="text-sm">{comparacao.get}</p>}
        <Micros itens={itensDoDia} />
      </aside>

      <dialog
        ref={dialogo}
        aria-labelledby="recordatorio-sair"
        onClose={() => setSairPara(null)}
        className="m-auto w-[min(26rem,calc(100vw-1.5rem))] rounded-3xl border border-borda bg-cartao p-6 text-texto shadow-xl backdrop:bg-[rgb(0_0_0/0.55)]"
      >
        <h2 id="recordatorio-sair" className="text-lg font-semibold">{M.sairSemSalvar}</h2>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Botao type="button" variante="secundario" onClick={sair}>{M.sair.sair}</Botao>
          <Botao type="button" data-continuar="" onClick={() => setSairPara(null)}>{M.sair.continuar}</Botao>
        </div>
      </dialog>
    </div>
  );
}

/** "Ver todos os nutrientes": cada nutriente do catálogo do Plano 19 com o total e, quando houver, "{n} itens sem valor na tabela". */
function Micros({ itens }: { itens: ReturnType<typeof paraCalculo> }) {
  const chaves = useMemo(() => NUTRIENTES.map((n) => n.chave) as ChaveNutriente[], []);
  const micros = useMemo(() => microsDoRecordatorio(itens, chaves), [itens, chaves]);
  return (
    <details className="text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium underline">{M.verNutrientes}</summary>
      <ul className="mt-2 space-y-1">
        {NUTRIENTES.map((n) => {
          const m = micros[n.chave];
          return (
            <li key={n.chave} className="flex flex-wrap justify-between gap-x-3">
              <span>{n.nome}</span>
              <span>{formatarNutriente(n.chave, m.total)}{m.semValor > 0 && <span className="text-suave"> · {M.semValorNaTabela(m.semValor)}</span>}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

type LinhaProps = {
  i: ItemEd;
  rotuloRefeicao: string;
  aoMudar: (f: (i: ItemEd) => ItemEd) => void;
  aoRemover: () => void;
  erro: (chave: string) => string | undefined;
  campoErro: (chave: string) => Record<string, unknown>;
  textoErro: (chave: string) => React.ReactNode;
};

function LinhaDoItem({ i, rotuloRefeicao, aoMudar, aoRemover, campoErro, textoErro }: LinhaProps) {
  const ch = `item:${i.id}`;
  const g = gramasDoItem(i);
  const n = i.foodId && i.porCem && g !== null ? nutrientesDoItem(i.porCem, g) : null;
  const nome = i.foodId ? i.nome : (i.descricao || M.itemSemCadastro);
  return (
    <li id={idDoCampo(`${ch}:foodId`)} tabIndex={-1} className="space-y-2 rounded-2xl border border-linha p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 font-medium wrap-break-word">{i.foodId ? <>{i.nome} {i.fonte && <Selo fonte={i.fonte} />}</> : M.itemSemCadastro}</p>
        <button type="button" id={`remover-${i.id}`} className={BOTAO_PEQUENO} aria-label={M.editor.removerItem(nome, rotuloRefeicao)} onClick={aoRemover}>Remover</button>
      </div>
      {i.foodId === null ? (
        <div className="space-y-1">
          <label htmlFor={idDoCampo(`${ch}:descricao`)} className="block text-sm">{M.editor.descricaoSemCadastro}</label>
          <input id={idDoCampo(`${ch}:descricao`)} value={i.descricao} onChange={(ev) => aoMudar((x) => ({ ...x, descricao: ev.target.value }))} className={CAMPO} {...campoErro(`${ch}:descricao`)} />
          {textoErro(`${ch}:descricao`)}
          <p className="text-sm text-suave">{M.semCalculo}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-end gap-3">
            {(i.medidas.length > 0 || i.medida) && (
              <div className="space-y-1">
                <label htmlFor={`${i.id}-medida`} className="block text-sm">Medida de {i.nome}</label>
                <select
                  id={`${i.id}-medida`}
                  value={i.medida ? String(i.medidas.findIndex((m) => m.nome === i.medida!.nome && m.gramas === i.medida!.gramas)) : ''}
                  onChange={(ev) => aoMudar((x) => {
                    const m = ev.target.value === '' ? undefined : x.medidas[Number(ev.target.value)];
                    if (m) return { ...x, medida: m, qtdTexto: '1' };
                    if (ev.target.value !== '') return x; // a medida gravada que saiu da lista: fica como está
                    return { ...x, medida: null, quantidadeTexto: g === null ? x.quantidadeTexto : String(g).replace('.', ',') };
                  })}
                  className={CAMPO}
                >
                  <option value="">gramas</option>
                  {i.medidas.map((m, k) => <option key={k} value={k}>{`${m.nome} (${formatarDecimal(m.gramas, casasDecimais(m.gramas))} g)`}</option>)}
                  {i.medida && !i.medidas.some((m) => m.nome === i.medida!.nome && m.gramas === i.medida!.gramas) && <option value="-1">{`${i.medida.nome} (gravada)`}</option>}
                </select>
              </div>
            )}
            {i.medida ? (
              <div className="space-y-1">
                <label htmlFor={idDoCampo(`${ch}:quantidadeG`)} className="block text-sm">Quantidade de {i.nome}</label>
                <input id={idDoCampo(`${ch}:quantidadeG`)} inputMode="decimal" value={i.qtdTexto} onChange={(ev) => aoMudar((x) => ({ ...x, qtdTexto: ev.target.value }))} className={`${CAMPO} w-24`} {...campoErro(`${ch}:quantidadeG`)} />
              </div>
            ) : (
              <div className="space-y-1">
                <label htmlFor={idDoCampo(`${ch}:quantidadeG`)} className="block text-sm">Gramas de {i.nome}</label>
                <input id={idDoCampo(`${ch}:quantidadeG`)} inputMode="decimal" value={i.quantidadeTexto} onChange={(ev) => aoMudar((x) => ({ ...x, quantidadeTexto: ev.target.value }))} className={`${CAMPO} w-28`} {...campoErro(`${ch}:quantidadeG`)} />
              </div>
            )}
            <p className="pb-2 text-sm" data-testid={`kcal-${i.id}`}>
              {i.medida && g !== null && <span>{formatarDecimal(g, casasDecimais(g))} g · </span>}
              {n === null ? '—' : n.semValor.includes('kcal') ? MSG_PLANO.semValor(i.fonte!) : `${kcalTexto(n.kcal)} kcal`}
            </p>
          </div>
          {n && <p className="text-sm text-suave">{`PTN ${gTexto(n.proteinaG)} g · CHO ${gTexto(n.carboidratoG)} g · LIP ${gTexto(n.lipidioG)} g`}</p>}
          {textoErro(`${ch}:quantidadeG`)}
          {textoErro(`${ch}:foodId`)}
          <div className="space-y-1">
            <label htmlFor={idDoCampo(`${ch}:preparo`)} className="block text-sm">{M.editor.preparo}</label>
            <input id={idDoCampo(`${ch}:preparo`)} value={i.preparo} onChange={(ev) => aoMudar((x) => ({ ...x, preparo: ev.target.value }))} className={CAMPO} {...campoErro(`${ch}:preparo`)} />
            {textoErro(`${ch}:preparo`)}
          </div>
        </div>
      )}
    </li>
  );
}
