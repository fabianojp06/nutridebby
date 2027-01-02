'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { Dialogo } from '@/components/dialogo';
import { Selo } from '@/components/ui/selo';
import type { ReferenciaParaPlano } from '@/modules/alimentos/referencias-constantes';
import type { ReceitaParaPlano } from '@/modules/conteudo/receitas';
import type { ConteudoParaLigar, ListaDaBiblioteca, MinhaRefeicaoDaLista } from '@/modules/plano-alimentar/biblioteca-constantes';
import { kcalTexto } from '@/modules/plano-alimentar/calculo';
import { MAX_TEXTO, MSG_DIAS, MSG_PLANO, MSG_TEXTO_LIVRE } from '@/modules/plano-alimentar/constantes';
import { DIA_CURTO } from '@/modules/plano-alimentar/dias';
import type { ContextoPaciente } from '@/modules/plano-alimentar/meta';
import type { ModoPlano, PlanoDoCliente } from '@/modules/plano-alimentar/tipos';
import { lerDecimal } from '@/lib/numero';
import { maxLengthPorCaracteres } from '@/lib/text';
import { alternarRefeicao, chaveDoPainel, comTodos, EVENTO_MOSTRAR_CAMPO, ondeFicaOCampo, paineisComErro, refeicaoComErro, type PainelDaRefeicao } from './aberturas';
import {
  errosSemCampo, estadoInicial, legendaDosDias, nomesAcessiveis, paraEnvio, podeAdicionarItem, podeAdicionarRefeicao, podeCarregar, reduzir, refeicoesDoFiltro, totaisDoFiltro, totalDeItens, trocaPerdeAlgo,
  type Acao, type EstadoEditor, type FiltroDia, type MacrosTexto,
} from './estado';
import { CarregarMinhaRefeicao } from './minhas-refeicoes';
import { DialogoBuscaAlimento, type DestinoDaBusca } from './dialogo-busca';
import { FiltroDias } from './filtro-dias';
import { LigadoAoPlano } from './ligado-ao-plano';
import { MenuSuspenso } from './menu-suspenso';
import { filtroQueMostra } from './navegacao';
import { NutrientesDoPaciente } from './nutrientes-do-paciente';
import { PainelTotais } from './painel-totais';
import { PreviaDoPaciente } from './previa-do-paciente';
import { CAMPO, Refeicao, type AbrirBusca } from './refeicao';
import { SalvamentoContext } from './salvamento-contexto';
import { useSalvamento } from './use-salvamento';

type Props = {
  plano: PlanoDoCliente;
  contexto: ContextoPaciente | null;
  somenteLeitura?: boolean;
  /** As ações à vista no alto: a principal ("Publicar") e, no publicado, "Editar" e o PDF. */
  acoes?: ReactNode;
  /** As ações menos usadas do plano ("Salvar como modelo", "Descartar rascunho"), no "⋯" do alto. */
  maisAcoes?: ReactNode;
  /** O plano do paciente: o título da página, acima do título do plano. Sem ele (modelo), a página já tem o próprio título. */
  cabecalho?: ReactNode;
  /** A linha de origem (Biblioteca NutriDeby), abaixo das etiquetas. */
  origem?: ReactNode;
  /** US-054: receitas publicadas para sugerir. */
  receitas?: ReceitaParaPlano[];
  /** US-233 (RN-238): os perfis de referência do consultório para "Nutrientes do paciente" (o publicado usa a cópia). */
  perfis?: ReferenciaParaPlano[];
  /**
   * US-237 (RN-250): as minhas refeições do consultório — com a lista (mesmo vazia), o editor oferece "Salvar como
   * minha refeição" em cada refeição e "Carregar minha refeição"; sem ela (somente leitura), nenhum dos dois.
   */
  minhasRefeicoes?: MinhaRefeicaoDaLista[];
  /** Fuso do consultório: a data da cópia da lista ligada ("Cópia de {data}…", RN-252). */
  fuso: string;
  /**
   * US-239 (RN-252, RN-253): as listas de substituição e os conteúdos do consultório para "Ligado ao plano" — com eles
   * (rascunho editável), a seção liga, atualiza e remove; sem eles (somente leitura), só mostra o que está ligado.
   */
  ligaveis?: { listas: ListaDaBiblioteca[]; conteudos: ConteudoParaLigar[] };
};

const novoId = () => crypto.randomUUID(); // D8: gerado no evento, nunca no render
/** Somente leitura: versão publicada ou arquivada, ou rascunho de paciente bloqueado. */
const ROTULO_STATUS = { rascunho: 'Rascunho', publicado: 'Publicado', arquivado: 'Arquivado' } as const;
const ROTULO_MACRO: Record<keyof MacrosTexto, string> = { proteina: 'Proteína (%)', carboidrato: 'Carboidrato (%)', lipidio: 'Lipídio (%)' };
const SEM_FIXADAS: ReadonlySet<string> = new Set();
const BOTAO = 'inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha disabled:opacity-50';
/** Tela sem espaço para o resumo ao lado (o `lg` do Tailwind): uma refeição aberta por vez. */
const telaEstreita = () => !window.matchMedia('(min-width: 64rem)').matches;

/**
 * Remonta o editor (geração nova na `key`) só quando a conferência ao abrir achou o servidor adiante da página e os
 * dados recarregados (`router.refresh()`) chegaram: o estado local nasce de novo do plano atual. Outra renderização
 * da página com revisão nova (ex.: a action de "Salvar como modelo" revalida e a página vem com a revisão que este
 * editor mesmo gravou) não remonta: o editor continua com o que está na tela, a revisão dele já é a do servidor.
 */
export function EditorPlano(props: Props) {
  const router = useRouter();
  const [geracao, setGeracao] = useState(0);
  const [esperada, setEsperada] = useState<number | null>(null); // revisão do servidor que a página ainda não trouxe
  if (esperada !== null && props.plano.revisao >= esperada) {
    setEsperada(null);
    setGeracao((g) => g + 1);
  }
  const aoDesatualizar = useCallback(
    (revisao: number) => {
      setEsperada(revisao);
      router.refresh();
    },
    [router],
  );
  return <Editor key={geracao} {...props} aoDesatualizar={aoDesatualizar} />;
}

function Editor({ plano, contexto, somenteLeitura = false, acoes, maisAcoes, cabecalho, origem, receitas = [], perfis = [], minhasRefeicoes, fuso, ligaveis, aoDesatualizar }: Props & { aoDesatualizar: (revisao: number) => void }) {
  // `edicoes` conta as ações: é o que dispara o salvamento (D7). Contador dentro do estado do reducer, que segue puro.
  const [{ estado, edicoes }, despachar] = useReducer(
    (s: { estado: EstadoEditor; edicoes: number }, a: Acao) => {
      const novo = reduzir(s.estado, a);
      return novo === s.estado ? s : { estado: novo, edicoes: s.edicoes + 1 }; // ação recusada (limite do plano) não é edição
    },
    plano,
    (p) => ({ estado: estadoInicial(p), edicoes: 0 }),
  );
  // somente leitura não grava, então a revisão não muda: nada a conferir
  const salvamento = useSalvamento(plano.id, plano.revisao, (rev) => paraEnvio(estado, rev), somenteLeitura ? 0 : edicoes, somenteLeitura ? null : { paciente: plano.patientId, aoDesatualizar });
  // Plano 19 (RN-247 a): o filtro de dias é da tela, não do plano (não conta como edição nem vai no PUT)
  const [filtro, setFiltro] = useState<FiltroDia>('todos');
  // Refeições em que a nutricionista mexeu nos dias com este filtro: ficam na tela até o filtro mudar
  // (`refeicoesDoFiltro`), para o cartão não sumir com o foco no checkbox nem levar junto o erro dos dias.
  const [fixadas, setFixadas] = useState<ReadonlySet<string>>(SEM_FIXADAS);
  const escolherFiltro = (f: FiltroDia) => {
    if (f === filtro) return;
    setFiltro(f);
    setFixadas(SEM_FIXADAS);
  };
  const despacharNaTela = (a: Acao) => {
    if (a.tipo === 'dia' && filtro !== 'todos' && !fixadas.has(a.id)) setFixadas(new Set(fixadas).add(a.id));
    despachar(a);
  };
  const totais = useMemo(() => totaisDoFiltro(estado, filtro), [estado, filtro]);
  const legenda = useMemo(() => legendaDosDias(estado), [estado]);
  const nomes = useMemo(() => nomesAcessiveis(estado), [estado]);
  const meta = (() => {
    const n = lerDecimal(estado.metaTexto);
    return n === null || Number.isNaN(n) ? null : n;
  })();
  const erro = (chave: string) => salvamento.erros[chave];
  const comPaciente = plano.patientId !== null;
  const livre = estado.modo === 'livre';
  const avisos = errosSemCampo(estado, salvamento.erros, filtro, fixadas);
  const podeRefeicao = podeAdicionarRefeicao(estado);
  const podeItem = podeAdicionarItem(estado);
  const visiveis = refeicoesDoFiltro(estado, filtro, fixadas);
  // US-237: a lista do "Carregar minha refeição" ganha na hora a que foi salva nesta tela
  const [minhas, setMinhas] = useState<MinhaRefeicaoDaLista[]>(() => minhasRefeicoes ?? []);
  const biblioteca = !somenteLeitura && minhasRefeicoes !== undefined;
  const aoSalvarMinha = (r: MinhaRefeicaoDaLista) => setMinhas((m) => [...m.filter((x) => x.id !== r.id), r]);

  // US-234 (§4.3): o diálogo "Buscar alimento", com a refeição (e, pelos equivalentes, o item) como destino. Montado a
  // cada abertura (`n` na key); ao fechar, o foco volta ao botão que abriu (RNF-232).
  const [busca, setBusca] = useState<{ destino: DestinoDaBusca; n: number } | null>(null);
  const abridor = useRef<HTMLElement | null>(null);
  const abrirBusca: AbrirBusca = (destino, el) => {
    abridor.current = el;
    setBusca((b) => ({ destino, n: (b?.n ?? 0) + 1 }));
  };

  // O que está aberto na tela (não é edição do plano): a primeira refeição ao abrir; as novas nascem abertas
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(() => new Set(estado.refeicoes.slice(0, 1).map((r) => r.id)));
  const [paineis, setPaineis] = useState<ReadonlySet<string>>(new Set());
  const [configurando, setConfigurando] = useState(!somenteLeitura && estado.refeicoes.length === 0);
  const [previa, setPrevia] = useState(false);
  const [ligados, setLigados] = useState({ listas: plano.listas, conteudos: plano.conteudos });
  const resumo = useRef<HTMLElement>(null);
  const erroNaConfiguracao = Boolean(erro('titulo') || erro('metaKcal') || erro('macrosPrescritos'));
  // O que tem erro entra no que está aberto (e não só aparece enquanto o erro existe): assim continua aberto quando a
  // correção tira o erro, com o foco ainda no campo.
  const filtroDia = filtro === 'todos' ? null : filtro;
  const abertasComErro = comTodos(abertas, estado.refeicoes.filter((r) => refeicaoComErro(r, livre, salvamento.erros)).map((r) => r.id));
  if (abertasComErro !== abertas) setAbertas(abertasComErro);
  const paineisAbertos = comTodos(paineis, visiveis.flatMap((r) => paineisComErro(r, salvamento.erros, filtroDia).map((p) => chaveDoPainel(r.id, p))));
  if (paineisAbertos !== paineis) setPaineis(paineisAbertos);
  if (erroNaConfiguracao && !configurando) setConfigurando(true);
  const todasAbertas = visiveis.every((r) => abertas.has(r.id));
  const abrirRefeicao = (id: string, painel?: PainelDaRefeicao | null) => {
    setAbertas((a) => (a.has(id) ? a : alternarRefeicao(a, id, telaEstreita())));
    if (painel) setPaineis((p) => new Set(p).add(chaveDoPainel(id, painel)));
  };
  const alternarPainel = (id: string, painel: PainelDaRefeicao) =>
    setPaineis((p) => {
      const novo = new Set(p);
      if (!novo.delete(chaveDoPainel(id, painel))) novo.add(chaveDoPainel(id, painel));
      return novo;
    });

  // O link de um erro de campo ("A refeição "Almoço" está sem texto.", BotaoPublicar) avisa qual é o
  // campo (EVENTO_MOSTRAR_CAMPO; a âncora #<id> faz o mesmo): o editor abre o que o esconde (a configuração, a refeição, o painel
  // dela), o filtro de dias volta para "Todos" se preciso e, depois do render, o foco vai ao campo.
  const focoPendente = useRef<string | null>(null);
  // cada pedido renderiza, mesmo sem nada a abrir: o efeito do foco consome o alvo na hora, e não na próxima tecla
  const [, pedirFoco] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const mostrar = (alvo: string) => {
      const onde = alvo ? ondeFicaOCampo(alvo, estado.refeicoes) : null;
      if (!onde) return;
      focoPendente.current = alvo;
      pedirFoco();
      if (onde.tipo === 'configurar') setConfigurando(true);
      else {
        setAbertas((a) => new Set(a).add(onde.id));
        if (onde.painel) setPaineis((p) => new Set(p).add(chaveDoPainel(onde.id, onde.painel!)));
      }
      const novo = filtroQueMostra(alvo, estado.refeicoes, filtro, fixadas);
      if (novo === filtro) return;
      setFiltro(novo);
      setFixadas(SEM_FIXADAS);
    };
    const aoMudarAncora = () => mostrar(decodeURIComponent(window.location.hash.slice(1)));
    const aoPedir = (e: Event) => mostrar(String((e as CustomEvent<unknown>).detail ?? ''));
    window.addEventListener('hashchange', aoMudarAncora);
    window.addEventListener(EVENTO_MOSTRAR_CAMPO, aoPedir);
    return () => {
      window.removeEventListener('hashchange', aoMudarAncora);
      window.removeEventListener(EVENTO_MOSTRAR_CAMPO, aoPedir);
    };
  }, [estado.refeicoes, filtro, fixadas]);
  useEffect(() => {
    const alvo = focoPendente.current;
    if (!alvo) return;
    focoPendente.current = null;
    const campo = document.getElementById(alvo);
    campo?.scrollIntoView({ block: 'center' });
    campo?.focus();
  });

  /** RN-245: a troca de modo pede confirmação quando apaga algo (alimentos, ou texto e distribuição). */
  const trocarModo = (modo: ModoPlano) => {
    if (modo === estado.modo) return;
    if (trocaPerdeAlgo(estado) && !window.confirm(modo === 'livre' ? MSG_TEXTO_LIVRE.paraLivre : MSG_TEXTO_LIVRE.paraCalculado)) return;
    despachar({ tipo: 'modo', modo });
  };
  const erroMacros = erro('macrosPrescritos');

  return (
    <div data-guia="editor-plano" className="space-y-4">
      <header className="relative flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-2xl border border-borda bg-cartao p-4">
        <div className="min-w-0 flex-1 basis-80 space-y-1">
          {cabecalho}
          {cabecalho && <p className="font-titulo text-2xl font-semibold wrap-break-word">{estado.titulo}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {!somenteLeitura && <Selo>{ROTULO_STATUS[plano.status]}</Selo>}
            {plano.iaOrigemEm && <Selo>{MSG_PLANO.marcaIa}</Selo>}
            <p role="status" aria-live="polite" className={`text-sm ${salvamento.status === 'salvo' ? 'text-suave' : 'font-semibold text-aviso'}`}>
              {somenteLeitura ? `Versão ${plano.versao} · ${ROTULO_STATUS[plano.status]}` : salvamento.mensagem}
              {salvamento.status === 'parado' && (
                <button type="button" onClick={() => window.location.reload()} className="ml-2 underline">Recarregar</button>
              )}
            </p>
          </div>
          {origem}
        </div>
        <SalvamentoContext value={salvamento.status}>
          <div className="flex flex-wrap items-start gap-2">
            <button data-guia="modo-plano" type="button" aria-expanded={configurando} aria-controls="configuracao-do-plano" onClick={() => setConfigurando(!configurando)} className={BOTAO}>
              Configurar
            </button>
            {comPaciente && <button type="button" onClick={() => setPrevia(true)} className={BOTAO}>Ver como paciente</button>}
            {acoes}
            {maisAcoes && <MenuSuspenso rotulo="Mais ações do plano" largo manter>{() => maisAcoes}</MenuSuspenso>}
          </div>
        </SalvamentoContext>
      </header>
      <Dialogo aberto={previa} titulo="Como o paciente vê" descricao={plano.status === 'rascunho' ? 'O plano como está agora na tela. O paciente só o recebe depois de publicado.' : `Versão ${plano.versao} · ${ROTULO_STATUS[plano.status]}`} aoFechar={() => setPrevia(false)}>
        <PreviaDoPaciente estado={estado} seloIa={plano.iaOrigemEm !== null} ligados={ligados} />
      </Dialogo>
      {avisos.map((m) => (
        <p key={m} role="alert" className="text-sm text-erro">{m}</p>
      ))}

      <section id="configuracao-do-plano" aria-label="Configuração do plano" hidden={!configurando} className="rounded-2xl border border-borda bg-cartao p-4">
      <fieldset disabled={somenteLeitura} className="grid gap-3 sm:grid-cols-3">
        <fieldset className="space-y-1 sm:col-span-3">
          <legend className="font-medium">Como montar o plano</legend>
          <div className="flex flex-wrap gap-x-6">
            <label className="inline-flex min-h-11 items-center gap-2">
              <input type="radio" name="modo-plano" checked={!livre} onChange={() => trocarModo('calculado')} />
              Com alimentos e quantidades
            </label>
            <label className="inline-flex min-h-11 items-center gap-2">
              <input type="radio" name="modo-plano" checked={livre} onChange={() => trocarModo('livre')} />
              Texto livre por refeição
            </label>
          </div>
        </fieldset>
        <div className="space-y-1 sm:col-span-2">
          <label htmlFor="titulo" className="block font-medium">Título</label>
          <input id="titulo" value={estado.titulo} onChange={(e) => despachar({ tipo: 'titulo', valor: e.target.value })} aria-invalid={erro('titulo') ? true : undefined} className={CAMPO} />
          {erro('titulo') && <p role="alert" className="text-sm text-erro">{erro('titulo')}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor="meta" className="block font-medium">Meta (kcal)</label>
          <input id="meta" inputMode="numeric" value={estado.metaTexto} onChange={(e) => despachar({ tipo: 'meta', valor: e.target.value })} aria-invalid={erro('metaKcal') ? true : undefined} className={CAMPO} />
          {erro('metaKcal') && <p role="alert" className="text-sm text-erro">{erro('metaKcal')}</p>}
        </div>
        {comPaciente && contexto && contexto.calculos.length > 0 && (
          <div className="space-y-1 sm:col-span-3">
            <label htmlFor="calculo" className="block font-medium">Usar como meta do plano</label>
            <select
              id="calculo"
              value={estado.energyCalcId ?? ''}
              onChange={(e) => {
                const c = contexto.calculos.find((x) => x.id === e.target.value);
                if (c) despachar({ tipo: 'usarCalculo', id: c.id, kcal: c.kcal });
              }}
              className={CAMPO}
            >
              <option value="">Escolha um cálculo de gasto energético…</option>
              {contexto.calculos.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
            </select>
          </div>
        )}
        {livre && (
          // RN-244: opcional; o id `macros` é o alvo do link do erro da publicação (campo-do-erro.ts)
          <fieldset id="macros" tabIndex={-1} aria-describedby={erroMacros ? 'macros-erro' : undefined} className="space-y-1 sm:col-span-3">
            <legend className="font-medium">Distribuição prescrita (opcional)</legend>
            <div className="flex flex-wrap gap-3">
              {(Object.keys(ROTULO_MACRO) as (keyof MacrosTexto)[]).map((c) => (
                <div key={c} className="space-y-1">
                  <label htmlFor={`macros-${c}`} className="block text-sm">{ROTULO_MACRO[c]}</label>
                  <input
                    id={`macros-${c}`}
                    inputMode="numeric"
                    value={estado.macros[c]}
                    onChange={(e) => despachar({ tipo: 'macro', campo: c, valor: e.target.value })}
                    aria-invalid={erroMacros ? true : undefined}
                    aria-describedby={erroMacros ? 'macros-erro' : undefined}
                    className="w-24 rounded-xl border border-campo bg-cartao p-2 text-texto"
                  />
                </div>
              ))}
            </div>
            {erroMacros && <p id="macros-erro" role="alert" className="text-sm text-erro">{erroMacros}</p>}
          </fieldset>
        )}
        {/* RN-243: no modo livre não há cálculo, então a caixa some */}
        {comPaciente && !livre && (
          <label className="flex items-center gap-2 sm:col-span-3">
            <input type="checkbox" checked={estado.mostrarCalorias} onChange={(e) => despachar({ tipo: 'mostrarCalorias', valor: e.target.checked })} />
            Mostrar calorias ao paciente
          </label>
        )}
      </fieldset>
      </section>

      <div className={livre ? 'space-y-4' : 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]'}>
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <FiltroDias filtro={filtro} aoEscolher={escolherFiltro} legenda={legenda} />
            {visiveis.length > 1 && (
              <button type="button" onClick={() => setAbertas(todasAbertas ? new Set() : new Set(visiveis.map((r) => r.id)))} className="inline-flex min-h-11 items-center text-link underline max-lg:hidden">
                {todasAbertas ? 'Fechar todas' : 'Abrir todas'}
              </button>
            )}
          </div>
          {filtro !== 'todos' && visiveis.length === 0 && <p className="text-suave">{MSG_DIAS.semRefeicoes(DIA_CURTO[filtro])}</p>}
          {visiveis.map((r) => (
            <Refeicao
              key={r.id}
              r={r}
              nome={nomes.get(r.id) ?? r.nome}
              livre={livre}
              filtroDia={filtroDia}
              aberta={abertas.has(r.id)}
              aoAlternar={() => {
                setAbertas(alternarRefeicao(abertas, r.id, telaEstreita()));
                // a que fechou acima encurta a página: a que abriu continua à vista
                if (!abertas.has(r.id)) requestAnimationFrame(() => document.getElementById(`${r.id}-titulo`)?.scrollIntoView({ block: 'nearest' }));
              }}
              paineis={paineis}
              aoAlternarPainel={(p) => alternarPainel(r.id, p)}
              despachar={despacharNaTela}
              somenteLeitura={somenteLeitura}
              erros={salvamento.erros}
              podeAdicionarItem={podeItem}
              receitas={receitas}
              abrirBusca={abrirBusca}
              planId={plano.id}
              aoSalvarMinha={biblioteca ? aoSalvarMinha : null}
            />
          ))}
          <div className="flex flex-wrap items-start gap-2">
      {!somenteLeitura && (
        <div className="space-y-1">
          <button type="button" disabled={!podeRefeicao} aria-describedby={podeRefeicao ? undefined : 'limite-refeicoes'} onClick={() => {
              const id = novoId();
              despachar({ tipo: 'novaRefeicao', id });
              abrirRefeicao(id, 'dados');
            }} className="inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha disabled:opacity-50">Adicionar refeição</button>
          {!podeRefeicao && <p id="limite-refeicoes" className="text-sm text-suave">{MSG_PLANO.limite}</p>}
        </div>
      )}
      {biblioteca && (
        <CarregarMinhaRefeicao
          planId={plano.id}
          tela={{ refeicoes: estado.refeicoes.length, itens: totalDeItens(estado) }}
          jaMarcado={Boolean(plano.iaOrigemEm)}
          minhas={minhas}
          modo={estado.modo}
          cabe={(itens) => podeCarregar(estado, itens)}
          aoCarregar={(refeicao) => {
            despachar({ tipo: 'carregarRefeicao', refeicao });
            abrirRefeicao(refeicao.id, 'dados');
            // o foco vai ao nome da refeição carregada (no fim do plano), depois do render
            requestAnimationFrame(() => document.getElementById(`${refeicao.id}-nome`)?.focus());
          }}
        />
      )}
          </div>
          {/* no celular o resumo fica abaixo das refeições: o total acompanha a edição nesta barra */}
          {!livre && (
            <div data-barra-do-total className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t border-borda bg-cartao px-4 py-2 md:-mx-6 md:px-6 lg:hidden">
              {totais.perfis.length > 0 ? <p className="text-sm">O total muda conforme o dia.</p> : <p><strong className="tabular-nums">{kcalTexto(totais.total.kcal)} kcal</strong>{meta !== null && ` de ${kcalTexto(meta)}`}</p>}
              <button
                type="button"
                className={BOTAO}
                onClick={() => {
                  resumo.current?.focus({ preventScroll: true });
                  resumo.current?.scrollIntoView({ block: 'start' });
                }}
              >
                Ver resumo
              </button>
            </div>
          )}
        </div>
        {!livre && (
          <aside ref={resumo} tabIndex={-1} aria-label="Resumo do dia" className="space-y-4 lg:sticky lg:top-4 lg:-m-2 lg:p-2 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
            <PainelTotais total={totais.total} perfis={totais.perfis} meta={meta} pesoKg={contexto?.pesoKg ?? null} pesoEstimado={contexto?.pesoEstimado ?? false} mostrarGkg={comPaciente} />
            {/* US-233 (RN-243): some no modo livre; no publicado, o perfil é a cópia congelada (RN-238) */}
            <NutrientesDoPaciente
              estado={estado}
              filtro={filtro}
              perfis={perfis}
              congelado={plano.status === 'rascunho' ? undefined : plano.referenciaCongelada}
              comPaciente={comPaciente}
              somenteLeitura={somenteLeitura}
              despachar={despachar}
              erro={erro('nutrientesExibidos')}
            />
          </aside>
        )}
      </div>
      {busca && !somenteLeitura && !livre && (
        <DialogoBuscaAlimento
          key={busca.n}
          destino={busca.destino}
          podeAdicionar={podeItem}
          aoAdicionar={(a, o) => despacharNaTela({ tipo: 'adicionarItem', refeicaoId: busca.destino.refeicaoId, id: novoId(), alimento: a, ...(o ?? {}) })}
          aoFechar={() => {
            setBusca(null);
            abridor.current?.focus();
          }}
        />
      )}

      <div className="space-y-1 rounded-2xl border border-borda bg-cartao p-4">
        <label htmlFor="orientacoes" className="block font-medium">Orientações gerais</label>
        <textarea id="orientacoes" rows={4} maxLength={maxLengthPorCaracteres(MAX_TEXTO)} disabled={somenteLeitura} value={estado.orientacoes} onChange={(e) => despachar({ tipo: 'orientacoes', valor: e.target.value })} aria-invalid={erro('orientacoes') ? true : undefined} aria-describedby={erro('orientacoes') ? 'orientacoes-erro' : undefined} className={CAMPO} />
        {erro('orientacoes') && <p id="orientacoes-erro" role="alert" className="text-sm text-erro">{erro('orientacoes')}</p>}
      </div>

      <LigadoAoPlano planId={plano.id} patientId={plano.patientId} listas={plano.listas} conteudos={plano.conteudos} fuso={fuso} biblioteca={somenteLeitura ? undefined : ligaveis} aoMudar={setLigados} />
    </div>
  );
}
