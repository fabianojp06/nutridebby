'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useCallback, useState } from 'react';
import { Carregando } from '@/components/ui/carregando';
import { Botao } from '@/components/ui/botao';
import { maxLengthPorCaracteres } from '@/lib/text';
import {
  LIMITE_DO_TEXTO,
  LIMITES_LAMINA,
  maxItensDe,
  maxLinhasDe,
  modeloPorId,
  MSG_LAMINA,
  valoresPadrao,
  type BlocoDoModelo,
  type IdDoModelo,
  type ValorDeDestaque,
  type ValorDeGrade,
  type ValorDeAnotacoes,
  type ValorDeLista,
  type ValorDeQuadro,
  type ValorDeTabela,
  type ValorDeTexto,
} from '@/modules/conteudo/lamina-modelos';
import { contarMarcadores } from '@/modules/conteudo/lamina-validacao';
import type { LaminaState } from '../actions';
import { AtualizarLamina } from '../atualizar-lamina';

const CAMPO = 'block min-h-11 w-full rounded-xl border border-campo bg-cartao px-3 py-2 text-texto';
const PEQUENO = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-campo bg-cartao px-3 text-sm text-texto hover:bg-linha disabled:opacity-60';

type Valores = Record<string, unknown>;
type Erros = Record<string, string>;

/** Move o item `i` para `i + d` (botões Subir/Descer; sem arrastar). */
function mover<T>(lista: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= lista.length) return lista;
  const nova = [...lista];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return nova;
}

const dica = (n: number) => `Até ${n} caracteres.`;

/** O erro do campo (sempre com id, para o `aria-describedby`). */
function Erro({ id, erro }: { id: string; erro?: string }) {
  return erro ? (
    <p id={id} className="text-sm text-erro">
      {erro}
    </p>
  ) : null;
}

function CampoTexto({ id, rotulo, valor, limite, erro, multilinha, aoMudar }: { id: string; rotulo: string; valor: string; limite: number; erro?: string; multilinha?: boolean; aoMudar: (v: string) => void }) {
  const props = {
    id,
    value: valor,
    maxLength: maxLengthPorCaracteres(limite),
    'aria-invalid': erro ? true : undefined,
    'aria-describedby': `${id}-dica${erro ? ` ${id}-erro` : ''}`,
    className: CAMPO,
  } as const;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {rotulo}
      </label>
      {multilinha ? <textarea {...props} rows={4} onChange={(e) => aoMudar(e.target.value)} /> : <input {...props} type="text" onChange={(e) => aoMudar(e.target.value)} />}
      <p id={`${id}-dica`} className="text-sm text-suave">
        {dica(limite)}
      </p>
      <Erro id={`${id}-erro`} erro={erro} />
    </div>
  );
}

/** Subir, Descer e Remover de um item (alvo de 44 px; o nome acessível diz qual item). */
function BotoesDoItem({ nome, i, total, aoMover, aoRemover }: { nome: string; i: number; total: number; aoMover: (d: number) => void; aoRemover: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={PEQUENO} disabled={i === 0} onClick={() => aoMover(-1)} aria-label={`Subir ${nome} ${i + 1}`}>
        Subir
      </button>
      <button type="button" className={PEQUENO} disabled={i === total - 1} onClick={() => aoMover(1)} aria-label={`Descer ${nome} ${i + 1}`}>
        Descer
      </button>
      <button type="button" className={PEQUENO} onClick={aoRemover} aria-label={`Remover ${nome} ${i + 1}`}>
        Remover
      </button>
    </div>
  );
}

function EditorDoBloco({ b, valor, erros, aoMudar }: { b: BlocoDoModelo; valor: unknown; erros: Erros; aoMudar: (v: unknown) => void }) {
  const pre = `lam-${b.id}`;
  switch (b.tipo) {
    case 'titulo':
    case 'subtitulo':
    case 'paragrafo':
    case 'rodape': {
      const v = valor as ValorDeTexto;
      return <CampoTexto id={pre} rotulo={b.rotulo} valor={v.texto} limite={LIMITE_DO_TEXTO[b.tipo]} erro={erros[b.id]} multilinha={b.tipo === 'paragrafo'} aoMudar={(t) => aoMudar({ texto: t })} />;
    }
    case 'destaque': {
      const v = valor as ValorDeDestaque;
      return (
        <fieldset className="space-y-3 rounded-2xl border border-borda p-4">
          <legend className="px-1 font-semibold">{b.rotulo}</legend>
          <CampoTexto id={`${pre}-titulo`} rotulo="Título da caixa" valor={v.titulo} limite={LIMITES_LAMINA.destaqueTitulo} erro={erros[`${b.id}.titulo`]} aoMudar={(t) => aoMudar({ ...v, titulo: t })} />
          <CampoTexto id={`${pre}-texto`} rotulo="Texto da caixa" valor={v.texto} limite={LIMITES_LAMINA.destaqueTexto} erro={erros[`${b.id}.texto`]} multilinha aoMudar={(t) => aoMudar({ ...v, texto: t })} />
        </fieldset>
      );
    }
    case 'lista': {
      const v = valor as ValorDeLista;
      const max = maxItensDe(b);
      return (
        <fieldset className="space-y-3 rounded-2xl border border-borda p-4">
          <legend className="px-1 font-semibold">{b.rotulo}</legend>
          <CampoTexto id={`${pre}-titulo`} rotulo="Título da lista" valor={v.titulo} limite={LIMITES_LAMINA.listaTitulo} erro={erros[`${b.id}.titulo`]} aoMudar={(t) => aoMudar({ ...v, titulo: t })} />
          <ol className="space-y-3">
            {v.itens.map((item, i) => (
              <li key={i} className="space-y-2">
                <CampoTexto id={`${pre}-item-${i}`} rotulo={`Item ${i + 1}`} valor={item} limite={LIMITES_LAMINA.item} erro={erros[`${b.id}.itens.${i}`]} aoMudar={(t) => aoMudar({ ...v, itens: v.itens.map((x, k) => (k === i ? t : x)) })} />
                <BotoesDoItem nome="o item" i={i} total={v.itens.length} aoMover={(d) => aoMudar({ ...v, itens: mover(v.itens, i, d) })} aoRemover={() => aoMudar({ ...v, itens: v.itens.filter((_, k) => k !== i) })} />
              </li>
            ))}
          </ol>
          <p className="text-sm text-suave">{`Até ${max} itens.`}</p>
          <Erro id={`${pre}-itens-erro`} erro={erros[`${b.id}.itens`]} />
          <button type="button" className={PEQUENO} disabled={v.itens.length >= max} onClick={() => aoMudar({ ...v, itens: [...v.itens, ''] })}>
            {MSG_LAMINA.adicionarItem}
          </button>
        </fieldset>
      );
    }
    case 'tabela': {
      const v = valor as ValorDeTabela;
      const max = maxLinhasDe(b);
      const nomeDaColuna = (j: number) => v.cabecalho[j] || `Coluna ${j + 1}`;
      return (
        <fieldset className="space-y-3 rounded-2xl border border-borda p-4">
          <legend className="px-1 font-semibold">{b.rotulo}</legend>
          <div className="grid gap-3 md:grid-cols-3">
            {v.cabecalho.map((c, j) => (
              <CampoTexto key={j} id={`${pre}-cab-${j}`} rotulo={`Título da coluna ${j + 1}`} valor={c} limite={LIMITES_LAMINA.cabecalho} erro={erros[`${b.id}.cabecalho.${j}`]} aoMudar={(t) => aoMudar({ ...v, cabecalho: v.cabecalho.map((x, k) => (k === j ? t : x)) })} />
            ))}
          </div>
          <ol className="space-y-4">
            {v.linhas.map((linha, i) => (
              <li key={i} className="space-y-2 border-t border-linha pt-3">
                <p className="font-medium">{`Linha ${i + 1}`}</p>
                <div className="grid gap-3 md:grid-cols-3">
                  {linha.map((cel, j) => (
                    <CampoTexto
                      key={j}
                      id={`${pre}-l${i}-c${j}`}
                      rotulo={`${nomeDaColuna(j)} (linha ${i + 1})`}
                      valor={cel}
                      limite={LIMITES_LAMINA.celula}
                      erro={erros[`${b.id}.linhas.${i}.${j}`]}
                      aoMudar={(t) => aoMudar({ ...v, linhas: v.linhas.map((l, k) => (k === i ? l.map((x, m) => (m === j ? t : x)) : l)) })}
                    />
                  ))}
                </div>
                <BotoesDoItem nome="a linha" i={i} total={v.linhas.length} aoMover={(d) => aoMudar({ ...v, linhas: mover(v.linhas, i, d) })} aoRemover={() => aoMudar({ ...v, linhas: v.linhas.filter((_, k) => k !== i) })} />
              </li>
            ))}
          </ol>
          <p className="text-sm text-suave">{`Até ${max} linhas.`}</p>
          <Erro id={`${pre}-linhas-erro`} erro={erros[`${b.id}.linhas`]} />
          <button type="button" className={PEQUENO} disabled={v.linhas.length >= max} onClick={() => aoMudar({ ...v, linhas: [...v.linhas, v.cabecalho.map(() => '')] })}>
            {MSG_LAMINA.adicionarLinha}
          </button>
        </fieldset>
      );
    }
    case 'grade': {
      const v = valor as ValorDeGrade;
      const max = maxLinhasDe(b);
      return (
        <fieldset className="space-y-3 rounded-2xl border border-borda p-4">
          <legend className="px-1 font-semibold">{b.rotulo}</legend>
          <p className="text-sm text-suave">{`Os dias são fixos (${v.colunas.join(', ')}). Deixe em branco o que o paciente vai preencher.`}</p>
          <ol className="space-y-4">
            {v.linhas.map((linha, i) => (
              <li key={i} className="space-y-2 border-t border-linha pt-3">
                <CampoTexto id={`${pre}-l${i}-rotulo`} rotulo={`Refeição da linha ${i + 1}`} valor={linha.rotulo} limite={LIMITES_LAMINA.rotuloGrade} erro={erros[`${b.id}.linhas.${i}.rotulo`]} aoMudar={(t) => aoMudar({ ...v, linhas: v.linhas.map((l, k) => (k === i ? { ...l, rotulo: t } : l)) })} />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                  {linha.celulas.map((cel, j) => {
                    const id = `${pre}-l${i}-c${j}`;
                    const erro = erros[`${b.id}.linhas.${i}.${j}`];
                    return (
                      <div key={j} className="space-y-1">
                        <label htmlFor={id} className="block text-sm font-medium">
                          {`${v.colunas[j]} (${linha.rotulo || `linha ${i + 1}`})`}
                        </label>
                        <input
                          id={id}
                          type="text"
                          value={cel}
                          maxLength={maxLengthPorCaracteres(LIMITES_LAMINA.celulaGrade)}
                          aria-invalid={erro ? true : undefined}
                          aria-describedby={erro ? `${id}-erro` : undefined}
                          className={CAMPO}
                          onChange={(e) => aoMudar({ ...v, linhas: v.linhas.map((l, k) => (k === i ? { ...l, celulas: l.celulas.map((x, m) => (m === j ? e.target.value : x)) } : l)) })}
                        />
                        <Erro id={`${id}-erro`} erro={erro} />
                      </div>
                    );
                  })}
                </div>
                <BotoesDoItem nome="a linha" i={i} total={v.linhas.length} aoMover={(d) => aoMudar({ ...v, linhas: mover(v.linhas, i, d) })} aoRemover={() => aoMudar({ ...v, linhas: v.linhas.filter((_, k) => k !== i) })} />
              </li>
            ))}
          </ol>
          <p className="text-sm text-suave">{`Até ${max} linhas; cada espaço com até ${LIMITES_LAMINA.celulaGrade} caracteres.`}</p>
          <Erro id={`${pre}-linhas-erro`} erro={erros[`${b.id}.linhas`]} />
          <button type="button" className={PEQUENO} disabled={v.linhas.length >= max} onClick={() => aoMudar({ ...v, linhas: [...v.linhas, { rotulo: '', celulas: v.colunas.map(() => '') }] })}>
            {MSG_LAMINA.adicionarLinha}
          </button>
        </fieldset>
      );
    }
    case 'quadro': {
      const v = valor as ValorDeQuadro;
      return (
        <fieldset className="space-y-3 rounded-2xl border border-borda p-4">
          <legend className="px-1 font-semibold">{b.rotulo}</legend>
          <p className="text-sm text-suave">{MSG_LAMINA.emBranco(v.linhas)}</p>
          <div className="grid gap-3 md:grid-cols-3">
            {v.cabecalho.map((c, j) => (
              <CampoTexto key={j} id={`${pre}-cab-${j}`} rotulo={`Título da coluna ${j + 1}`} valor={c} limite={LIMITES_LAMINA.cabecalho} erro={erros[`${b.id}.cabecalho.${j}`]} aoMudar={(t) => aoMudar({ ...v, cabecalho: v.cabecalho.map((x, k) => (k === j ? t : x)) })} />
            ))}
          </div>
        </fieldset>
      );
    }
    case 'anotacoes': {
      const v = valor as ValorDeAnotacoes;
      return (
        <fieldset className="space-y-3 rounded-2xl border border-borda p-4">
          <legend className="px-1 font-semibold">{b.rotulo}</legend>
          <p className="text-sm text-suave">{MSG_LAMINA.emBranco(v.linhas)}</p>
          <CampoTexto id={`${pre}-titulo`} rotulo="Título das anotações" valor={v.titulo} limite={LIMITES_LAMINA.listaTitulo} erro={erros[`${b.id}.titulo`]} aoMudar={(t) => aoMudar({ ...v, titulo: t })} />
        </fieldset>
      );
    }
  }
}

/** A mensagem do fim da geração que não deu certo (o "pronto" leva ao conteúdo). */
const MSG_DO_FIM: Record<string, string> = { nao_coube: MSG_LAMINA.naoCoube, cota: MSG_LAMINA.cota };

/**
 * Lâminas com a marca (PD-136): o formulário de um modelo — um editor por bloco, na ordem do modelo (os textos ficam no
 * estado do cliente, controlados: a recusa do servidor não apaga nada). Os limites aparecem como dica; quem decide é o
 * servidor. Enviado: "Gerando…" com a atualização automática; pronto → o conteúdo; não coube ou falhou → a mensagem e o
 * mesmo rascunho é reaproveitado no próximo envio (`conteudo`).
 */
export function LaminaForm({ modeloId, acao }: { modeloId: IdDoModelo; acao: (prev: LaminaState, f: FormData) => Promise<LaminaState> }) {
  const modelo = modeloPorId(modeloId)!;
  const router = useRouter();
  const [valores, setValores] = useState<Valores>(() => valoresPadrao(modelo));
  const [estado, enviar, pendente] = useActionState(acao, {} as LaminaState);
  const [fim, setFim] = useState<{ de: LaminaState; estado: string } | null>(null);
  // o rascunho da tentativa que não coube ou falhou: reaproveitado no próximo envio (mesmo depois de uma recusa de validação)
  const [rascunho, setRascunho] = useState('');
  const gerando = Boolean(estado.gerando) && fim?.de !== estado;
  const terminou = useCallback(
    (e: string) => {
      if (e === 'pronto' && estado.gerando) router.push(`/painel/conteudos/${estado.gerando}?lamina=pronta`);
      else {
        setFim({ de: estado, estado: e });
        if (estado.gerando) setRascunho(estado.gerando);
      }
    },
    [estado, router],
  );
  const erros = estado.erros ?? {};
  const marcadores = contarMarcadores(valores);
  const falha = fim?.de === estado && fim.estado !== 'pronto' ? (MSG_DO_FIM[fim.estado] ?? MSG_LAMINA.falhou) : '';
  const alerta = erros.geral ?? (Object.keys(erros).length ? MSG_LAMINA.revise : falha);
  const restaurar = () => {
    if (window.confirm('Voltar aos textos do modelo? O que você editou nesta tela será perdido.')) setValores(valoresPadrao(modelo));
  };
  return (
    <form action={enviar} className="space-y-5">
      <input type="hidden" name="lamina" value={JSON.stringify({ blocos: valores })} />
      <input type="hidden" name="conteudo" value={rascunho} />
      {modelo.blocos.map((b) => (
        <EditorDoBloco key={b.id} b={b} valor={valores[b.id]} erros={erros} aoMudar={(v) => setValores((atual) => ({ ...atual, [b.id]: v }))} />
      ))}
      <p className="text-sm text-suave">{marcadores ? MSG_LAMINA.marcadores(marcadores) : ''}</p>
      <p role="status" className="inline-flex items-center gap-2">
        {gerando ? (
          <>
            <Carregando />
            {MSG_LAMINA.gerando}
            <AtualizarLamina contentId={estado.gerando!} aoTerminar={terminou} />
          </>
        ) : (
          ''
        )}
      </p>
      <p role="alert" className="text-erro">
        {alerta}
      </p>
      <div className="flex flex-wrap gap-3">
        <Botao type="submit" disabled={pendente || gerando} aria-busy={pendente || gerando} data-carga-propria className="gap-2">
          {pendente || gerando ? <Carregando /> : null}
          {falha ? MSG_LAMINA.gerarDeNovo : MSG_LAMINA.gerar}
        </Botao>
        <Botao type="button" variante="secundario" onClick={restaurar} disabled={pendente || gerando}>
          {MSG_LAMINA.restaurar}
        </Botao>
      </div>
    </form>
  );
}
