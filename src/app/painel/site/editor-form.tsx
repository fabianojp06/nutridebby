'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { ESTILOS_DO_SITE, LIMITES_DO_SITE, MSG_SITE, REDES, ROTULO_DO_ESTILO } from '@/modules/site/constantes';
import type { EntradaDoSite } from '@/modules/site/site';
import { salvarSiteAction, type SiteState } from './actions';
import { ID_DO_EDITOR } from './ids';
import { ListaItens, useComJs } from './lista-itens';
import { useInformarEnvio } from './publicar';
const PERFIL = '/painel/configuracoes/perfil';
const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
const SECAO = 'space-y-3 rounded-3xl border border-borda bg-cartao p-5';
const H2 = 'font-titulo text-lg font-semibold';

/** "… em Perfil e marca." com "Perfil e marca" como link para o Perfil (§6.2: "com o link"). */
export function ComLinkDoPerfil({ texto }: { texto: string }) {
  const i = texto.indexOf(MSG_SITE.perfilEMarca);
  if (i < 0) return <>{texto}</>;
  return (
    <>
      {texto.slice(0, i)}
      <Link href={PERFIL} className="text-link underline">
        {MSG_SITE.perfilEMarca}
      </Link>
      {texto.slice(i + MSG_SITE.perfilEMarca.length)}
    </>
  );
}

/**
 * O id do campo de cada erro, para os links do resumo: com JS, `areas.1` → o campo do item e `areas` → o título da lista;
 * sem JS, as duas → a caixa de texto (`areas-texto`, um item por linha).
 */
export const alvoDoErro = (chave: string, comJs: boolean) => {
  const [campo, i] = chave.split('.');
  if (campo === 'publicar') return null;
  if (campo === 'areas' || campo === 'formacao') return !comJs ? `${campo}-texto` : i === undefined ? `${campo}-titulo` : `${campo}-${i}`;
  return campo;
};

const ROTULO_DO_CAMPO: Readonly<Record<string, string>> = {
  chamada: MSG_SITE.chamada,
  apresentacao: MSG_SITE.apresentacao,
  areas: MSG_SITE.secaoAreas,
  formacao: MSG_SITE.secaoFormacao,
  ...Object.fromEntries(REDES.map((r) => [r.campo, r.rotulo])),
};

/** O texto do link do resumo, com o campo na frente ("Chamada: …", "Áreas de atuação, item 2: …"). */
export const textoDoErro = (chave: string, msg: string) => {
  const [campo, i] = chave.split('.');
  const rotulo = ROTULO_DO_CAMPO[campo];
  if (!rotulo) return msg;
  return MSG_SITE.erroNoResumo(i === undefined ? rotulo : MSG_SITE.itemDaLista(rotulo, Number(i) + 1), msg);
};

function Erro({ id, erro }: { id: string; erro?: string }) {
  return erro ? (
    <p id={`${id}-erro`} className="text-sm text-erro">
      {erro}
    </p>
  ) : null;
}

function Caixa({ id, rotulo, marcada, desabilitada, descricao }: { id: string; rotulo: string; marcada: boolean; desabilitada?: boolean; descricao?: string }) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-2">
      <input id={id} name={id} type="checkbox" defaultChecked={marcada && !desabilitada} disabled={desabilitada} aria-describedby={descricao} className="h-5 w-5" />
      <span>{rotulo}</span>
    </label>
  );
}

/**
 * Plano 28 (US-560, US-561, §7.1): o formulário do editor. "Salvar" e "Publicar site" (o botão do topo, `form=` este
 * formulário) mandam os mesmos campos; em erro, os valores digitados voltam (`valores`) e o resumo no topo leva aos campos.
 * A foto fica fora daqui (formulário próprio, RN-568). Contatos: sem o dado no Perfil, a chave fica desabilitada (RN-565).
 */
type PropsDoEditor = { inicial: EntradaDoSite; contatos: { email: boolean; telefone: boolean } };

/**
 * `envio` (o `?envio=` das ações do editor) remonta o editor: o estado da ação (erros e valores de um
 * envio anterior) recomeça e os campos voltam ao que foi gravado. A chave só muda com um `envio` novo — a URL sem ele
 * (depois do `history.replaceState`, ou depois da troca da foto e do "Tirar do ar", que não levam `envio`) não remonta, e o que está digitado
 * e ainda não foi salvo continua nos campos.
 */
export function EditorDoSite({ envio, ...props }: PropsDoEditor & { envio: string }) {
  const [chave, setChave] = useState(envio);
  if (envio && envio !== chave) setChave(envio);
  return <Editor key={chave} {...props} />;
}

function Editor({ inicial, contatos }: PropsDoEditor) {
  const [state, acao, enviando] = useActionState<SiteState, FormData>(salvarSiteAction, {});
  useInformarEnvio(enviando);
  const comJs = useComJs();
  const v = state.valores ?? inicial;
  const erros = state.erros ?? {};
  // o formulário remonta a cada resposta (`key`): sem isto, o foco caía no body; vai ao resumo, que leva aos campos. O
  // resumo não tem `role="alert"`: o foco já leva o leitor de tela a ele, e os dois juntos o liam duas vezes
  const resumoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.envio && state.erros && Object.keys(state.erros).length) resumoRef.current?.focus();
  }, [state.envio, state.erros]);
  const itemErros = (nome: 'areas' | 'formacao') =>
    Object.fromEntries(Object.entries(erros).flatMap(([k, m]) => (k.startsWith(`${nome}.`) ? [[Number(k.slice(nome.length + 1)), m]] : [])));
  const desc = (id: string, ...outros: (string | false | undefined)[]) => [...outros, erros[id] ? `${id}-erro` : null].filter(Boolean).join(' ') || undefined;
  const resumo = Object.entries(erros);

  return (
    <form
      key={state.envio ?? 0}
      id={ID_DO_EDITOR}
      action={acao}
      data-guia="site-editor"
      aria-label={MSG_SITE.titulo}
      className="space-y-6 [&_:is(input,textarea)]:scroll-mb-28"
    >
      {resumo.length > 0 && (
        <div ref={resumoRef} tabIndex={-1} className="space-y-1 rounded-2xl border border-erro bg-erro-fundo p-3 text-erro">
          <p className="font-semibold">{MSG_SITE.revise}</p>
          <ul className="list-disc space-y-1 pl-5">
            {resumo.map(([chave, msg]) => {
              const alvo = alvoDoErro(chave, comJs);
              return <li key={chave}>{alvo ? <a href={`#${alvo}`} className="underline">{textoDoErro(chave, msg)}</a> : <ComLinkDoPerfil texto={msg} />}</li>;
            })}
          </ul>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="apresentacao-titulo" className={SECAO}>
            <h2 id="apresentacao-titulo" className={H2}>{MSG_SITE.secaoApresentacao}</h2>
            <div className="space-y-1">
              <label htmlFor="chamada" className="block font-medium">{MSG_SITE.chamada}</label>
              <input id="chamada" name="chamada" defaultValue={v.chamada} aria-invalid={erros.chamada ? true : undefined} aria-describedby={desc('chamada', 'chamada-ajuda')} className={CAMPO} />
              <p id="chamada-ajuda" className="text-sm text-suave">{MSG_SITE.chamadaAjuda}</p>
              <Erro id="chamada" erro={erros.chamada} />
            </div>
            <div className="space-y-1">
              <label htmlFor="apresentacao" className="block font-medium">{MSG_SITE.apresentacao}</label>
              <textarea
                id="apresentacao"
                name="apresentacao"
                rows={8}
                defaultValue={v.apresentacao}
                aria-invalid={erros.apresentacao ? true : undefined}
                aria-describedby={desc('apresentacao', 'apresentacao-ajuda')}
                className="w-full rounded-xl border border-campo bg-cartao p-2 text-texto"
              />
              <p id="apresentacao-ajuda" className="text-sm text-suave">{MSG_SITE.apresentacaoAjuda}</p>
              <Erro id="apresentacao" erro={erros.apresentacao} />
            </div>
          </section>
          <Lista nome="areas" titulo={MSG_SITE.secaoAreas} rotuloDoItem={MSG_SITE.itemArea} acrescentar={MSG_SITE.acrescentarArea} ajuda={MSG_SITE.areasAjuda} itens={v.areas} erros={itemErros('areas')} erro={erros.areas} />
          <Lista nome="formacao" titulo={MSG_SITE.secaoFormacao} rotuloDoItem={MSG_SITE.itemFormacao} acrescentar={MSG_SITE.acrescentarFormacao} ajuda={MSG_SITE.formacaoAjuda} itens={v.formacao} erros={itemErros('formacao')} erro={erros.formacao} />
          <section aria-labelledby="contatos-titulo" className={SECAO}>
            <h2 id="contatos-titulo" className={H2}>{MSG_SITE.secaoContatos}</h2>
            <p id="contatos-ajuda" className="text-sm text-suave">
              <ComLinkDoPerfil texto={MSG_SITE.contatosDoPerfil} />
            </p>
            <Caixa id="mostrarEmail" rotulo={MSG_SITE.mostrarEmail} marcada={v.mostrarEmail} desabilitada={!contatos.email} descricao="contatos-ajuda" />
            <Caixa id="mostrarTelefone" rotulo={MSG_SITE.mostrarTelefone} marcada={v.mostrarTelefone} desabilitada={!contatos.telefone} descricao={contatos.telefone ? 'contatos-ajuda' : 'sem-telefone'} />
            <Caixa id="mostrarWhatsapp" rotulo={MSG_SITE.mostrarWhatsapp} marcada={v.mostrarWhatsapp} desabilitada={!contatos.telefone} descricao={contatos.telefone ? 'contatos-ajuda' : 'sem-telefone'} />
            {!contatos.telefone && (
              <p id="sem-telefone" className="text-sm text-suave">
                <ComLinkDoPerfil texto={MSG_SITE.informeTelefone} />
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              {REDES.map((r) => (
                <div key={r.campo} className="min-w-0 space-y-1">
                  <label htmlFor={r.campo} className="block font-medium">{r.rotulo}</label>
                  <input
                    id={r.campo}
                    name={r.campo}
                    inputMode="url"
                    autoComplete="url"
                    placeholder="https://"
                    defaultValue={v.links[r.campo]}
                    aria-invalid={erros[r.campo] ? true : undefined}
                    aria-describedby={desc(r.campo)}
                    className={CAMPO}
                  />
                  <Erro id={r.campo} erro={erros[r.campo]} />
                </div>
              ))}
            </div>
          </section>
          <section aria-labelledby="onde-titulo" className={SECAO}>
            <h2 id="onde-titulo" className={H2}>{MSG_SITE.secaoOnde}</h2>
            <p id="onde-ajuda" className="text-sm text-suave">{MSG_SITE.ondeAjuda}</p>
            <Caixa id="mostrarLocais" rotulo={MSG_SITE.mostrarLocais} marcada={v.mostrarLocais} descricao="onde-ajuda" />
          </section>
        </div>
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="aparencia-titulo" className={SECAO}>
            <h2 id="aparencia-titulo" className={H2}>{MSG_SITE.secaoAparencia}</h2>
            <fieldset className="min-w-0 space-y-1">
              <legend className="font-medium">{MSG_SITE.estilo}</legend>
              {ESTILOS_DO_SITE.map((e) => (
                <label key={e} htmlFor={`estilo-${e}`} className="flex min-h-11 items-center gap-2">
                  <input id={`estilo-${e}`} type="radio" name="estilo" value={e} defaultChecked={v.estilo === e} className="h-5 w-5" />
                  <span>{ROTULO_DO_ESTILO[e]}</span>
                </label>
              ))}
            </fieldset>
          </section>
          <section aria-labelledby="publicacao-titulo" className={SECAO}>
            <h2 id="publicacao-titulo" className={H2}>{MSG_SITE.secaoPublicacao}</h2>
            <Caixa id="indexavel" rotulo={MSG_SITE.indexavel} marcada={v.indexavel} />
          </section>
        </div>
      </div>
      <div className="sticky bottom-0 -mx-4 border-t border-borda bg-fundo px-4 py-3 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <button type="submit" name="intencao" value="salvar" disabled={enviando} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95 disabled:opacity-60">
          {MSG_SITE.salvar}
        </button>
      </div>
    </form>
  );
}

function Lista(p: {
  nome: 'areas' | 'formacao';
  titulo: string;
  rotuloDoItem: string;
  acrescentar: string;
  ajuda?: string;
  itens: string[];
  erros: Record<number, string>;
  erro?: string;
}): ReactNode {
  return (
    <section aria-labelledby={`${p.nome}-titulo`} className={SECAO}>
      <h2 id={`${p.nome}-titulo`} tabIndex={-1} className={H2}>{p.titulo}</h2>
      {p.ajuda && (
        <p id={`${p.nome}-ajuda`} className="text-sm text-suave">
          {p.ajuda}
        </p>
      )}
      <ListaItens
        nome={p.nome}
        titulo={p.titulo}
        rotuloDoItem={p.rotuloDoItem}
        rotuloAcrescentar={p.acrescentar}
        maximo={LIMITES_DO_SITE.itens}
        iniciais={p.itens}
        erros={p.erros}
        erroDaLista={p.erro}
        ajudaId={p.ajuda ? `${p.nome}-ajuda` : undefined}
      />
    </section>
  );
}
