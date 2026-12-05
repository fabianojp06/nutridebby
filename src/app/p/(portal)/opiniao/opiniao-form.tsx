'use client';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { COMENTARIO_OPINIAO_MAX, MSG_OPINIAO_PACIENTE as MSG, NOTAS_DA_OPINIAO, ROTULO_DA_NOTA, TELA_DA_OPINIAO, type RetornoDaOpiniao } from '@/modules/site/constantes';
import { sinaisNaOpiniao } from '@/modules/site/textos';
import { alterarOpiniaoAction, apagarOpiniaoAction, enviarOpiniaoAction, retirarAutorizacaoAction, type OpiniaoState } from './actions';
import { comRecusaDaRede, type ValoresDaOpiniao } from './valores';
import { semResetAutomatico } from '@/lib/form-sem-reset';

const CAMPO = 'w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
const BOTAO = 'min-h-11 rounded-xl bg-destaque px-4 font-semibold text-white disabled:opacity-60';
const BOTAO_COM_BORDA = 'min-h-11 rounded-xl border border-borda bg-cartao px-4 disabled:opacity-60';
/** Interface M5: o destrutivo só com a borda de erro (sem `border-borda` brigando com ela). */
const BOTAO_DESTRUTIVO = 'min-h-11 rounded-xl border border-erro bg-cartao px-4 text-erro disabled:opacity-60';

/** Caracteres (code points), como o `char_length` do banco e o módulo: um emoji conta 1. */
const tamanho = (t: string) => [...t].length;

/**
 * Interface I1 e M6: a marca (`&t=`) da última ação feita NESTA sessão de página. Só o retorno com essa marca é anunciado
 * (e uma vez): duas "Opinião alterada." seguidas têm marcas diferentes, e o recarregar com `?ok=&t=` na URL (a variável
 * nasce vazia a cada carregamento) não rouba o foco nem lê a mensagem velha.
 */
let marcaPendente: string | null = null;
let contador = 0;

/** Re-revisão da T7 (M-c): as regiões de retorno montadas (uma por página), para a ação nova apagar o sucesso velho. */
const retornosNaTela = new Set<HTMLParagraphElement>();
/** Uma ação começou ou terminou com erro: o retorno anterior ("Opinião alterada.") sai da tela, não fica junto do erro. */
function limparRetornoNaTela() {
  for (const p of retornosNaTela) p.textContent = '';
}

/** Depois da ação: a tela de novo, com o retorno no `?ok=` (lista fechada) e a marca da ação (`&t=`). */
function useVoltarComRetorno(tela: string) {
  const router = useRouter();
  // interface M4: `navegando` segue verdadeiro até o router.replace terminar (o botão continua desabilitado)
  const [navegando, iniciar] = useTransition();
  return {
    navegando,
    voltar: (ok: RetornoDaOpiniao) => {
      contador += 1;
      const marca = `${Date.now().toString(36)}${contador.toString(36)}`;
      marcaPendente = marca;
      iniciar(() => router.replace(`${tela}?ok=${ok}&t=${marca}`));
    },
    recarregar: () => router.refresh(),
  };
}

/**
 * RNF-10: a região do retorno ("Obrigado. Sua opinião foi enviada…", "Opinião apagada.") existe desde o início; quando o
 * retorno de uma ação desta página chega (a `marca` do `&t=` é a pendente), o texto entra e o foco vai para ela (o botão
 * que a pediu pode ter saído da tela, como no "Apagar"). Vazia, não ocupa espaço (`empty:sr-only`, interface M6). O texto
 * entra pelo DOM no efeito (o React nunca escreve filhos aqui): esvaziar e escrever de novo faz a mesma frase ser anunciada
 * outra vez.
 */
export function RetornoNaTela({ texto, marca }: { texto: string; marca: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const p = ref.current;
    if (!p) return;
    retornosNaTela.add(p);
    return () => {
      retornosNaTela.delete(p);
    };
  }, []);
  useEffect(() => {
    const p = ref.current;
    if (!p || !texto || !marca || marca !== marcaPendente) return;
    marcaPendente = null;
    p.textContent = '';
    p.textContent = texto;
    p.focus();
  }, [texto, marca]);
  return <p ref={ref} tabIndex={-1} role="status" className="font-semibold empty:sr-only" />;
}

type Props = {
  modo: 'enviar' | 'alterar';
  /** `app_opinioes_config().no_site`: só com ele aparecem a frase da média, o texto da autorização, a caixa e "Mostrar como". */
  noSite: boolean;
  nomeProfissional: string;
  /** "Ana S." (RN-577), calculado agora pelo nome exibido. */
  nomeComIniciais: string;
  /**
   * A versão vigente, o texto dela e "Versão 1.0 · {data}" (SP-D67: a versão vai em campo oculto e o módulo a confere;
   * normas M-2). `anterior`: a autorização de pé é de um texto anterior — o rótulo dele (normas I-3, interface M2).
   */
  autorizacao: { versao: string; paragrafos: readonly string[]; rotulo: string; anterior?: string | null };
  inicial: ValoresDaOpiniao;
};

type Campo = 'nota' | 'comentario' | 'geral';

/**
 * Plano 28 (US-565, US-566, RN-575 a RN-577, §7.4): a nota em cinco rádios grandes (alvo ≥ 44 px), a frase da média logo
 * abaixo (com o site mostrando opiniões), o comentário com o contador "{n} de 600" (sem `maxLength`: nada é cortado em
 * silêncio), o texto da autorização ANTES da caixa (`aria-describedby`), "Mostrar como" numa região que a caixa controla
 * (`aria-expanded`/`aria-controls`), nascendo em "Paciente (sem nome)" (D2), e o aviso de resultado em `role="status"`
 * sempre montado logo abaixo deles (interface I3). Os campos são controlados: na recusa (do servidor ou da rede) o que foi
 * digitado fica; o erro de um campo some quando ele muda (M3) e o foco vai ao primeiro campo com erro (I2).
 *
 * Normas I-3: na alteração, a caixa só nasce marcada com a autorização da versão vigente (`inicial.autorizar`, conferido
 * pela página). Enquanto ela está como nasceu, vai o campo oculto `manter` e o módulo mantém a versão gravada (também a de
 * um texto anterior); só marcar autoriza com o texto vigente, e só desmarcar retira.
 */
export function OpiniaoForm({ modo, noSite, nomeProfissional, nomeComIniciais, autorizacao, inicial }: Props) {
  const { voltar, recarregar, navegando } = useVoltarComRetorno(TELA_DA_OPINIAO);
  const [nota, setNota] = useState(inicial.nota);
  const [comentario, setComentario] = useState(inicial.comentario);
  // como a caixa nasceu (fixo até o formulário montar de novo, pelo `key` da página)
  const [autorizarInicial] = useState(noSite && inicial.autorizar);
  const [autorizar, setAutorizar] = useState(autorizarInicial);
  const [mostrarComo, setMostrarComo] = useState(inicial.mostrarComo);
  const [estado, acao, enviando] = useActionState(async (anterior: OpiniaoState, fd: FormData): Promise<OpiniaoState> => {
    limparRetornoNaTela();
    // a rede falhou (ou a sessão caiu no meio): a mensagem, com o que foi escrito preservado
    const r = await comRecusaDaRede(modo === 'enviar' ? enviarOpiniaoAction : alterarOpiniaoAction, MSG.falhou)(anterior, fd);
    if (r.ok) voltar(r.ok);
    else limparRetornoNaTela();
    // SP-D67: o texto mudou entre a abertura e o envio — a tela traz o texto novo e a caixa volta a como nasceu
    // (desmarcada: só quem a marcou chega aqui), com `manter` valendo de novo — o próximo "Salvar alterações" não retira
    // sem querer (normas I-3); nota, comentário e "Mostrar como" ficam
    if (r.erros?.geral === MSG.textoMudou) {
      setAutorizar(autorizarInicial);
      recarregar();
    }
    return r;
  }, {});
  // interface M3: o erro de um campo some quando o paciente mexe nele (até a próxima resposta da ação)
  const [limpos, setLimpos] = useState<{ de: OpiniaoState; campos: Campo[] }>({ de: estado, campos: [] });
  const limpar = (c: Campo) => setLimpos((l) => ({ de: estado, campos: l.de === estado ? [...l.campos, c] : [c] }));
  const erros: Partial<Record<Campo, string>> = Object.fromEntries(
    Object.entries(estado.erros ?? {}).filter(([c]) => !(limpos.de === estado && limpos.campos.includes(c as Campo))),
  );
  const refNota = useRef<HTMLFieldSetElement>(null);
  const refComentario = useRef<HTMLTextAreaElement>(null);
  const refGeral = useRef<HTMLParagraphElement>(null);
  // interface I2: a cada recusa, o foco vai ao primeiro campo com erro (a nota, o comentário ou o aviso geral)
  useEffect(() => {
    const e = estado.erros;
    if (!e) return;
    (e.nota ? refNota.current : e.comentario ? refComentario.current : e.geral ? refGeral.current : null)?.focus();
  }, [estado]);
  const n = tamanho(comentario);
  const acimaDoLimite = n > COMENTARIO_OPINIAO_MAX;
  const erroComentario = acimaDoLimite ? MSG.maximo : erros.comentario;
  const sinais = noSite && autorizar ? sinaisNaOpiniao(comentario) : [];
  const ocupado = enviando || navegando;
  const descricao = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;
  return (
    <form action={acao} ref={semResetAutomatico} className="space-y-4" noValidate>
      <fieldset
        ref={refNota}
        tabIndex={-1}
        className="space-y-1"
        aria-invalid={erros.nota ? true : undefined}
        aria-describedby={erros.nota ? 'nota-erro' : undefined}
      >
        <legend className="font-semibold">{MSG.suaNota}</legend>
        {NOTAS_DA_OPINIAO.map((k) => (
          <label key={k} className="flex min-h-11 items-center gap-3 rounded-xl px-1">
            <input
              type="radio"
              name="nota"
              value={String(k)}
              checked={nota === String(k)}
              onChange={() => {
                setNota(String(k));
                limpar('nota');
              }}
              className="size-5 shrink-0"
            />
            <span>{MSG.nota(k, ROTULO_DA_NOTA[k])}</span>
          </label>
        ))}
        {erros.nota && (
          <p id="nota-erro" role="alert" className="text-sm text-erro">
            {erros.nota}
          </p>
        )}
      </fieldset>
      {noSite && <p className="text-sm">{MSG.fraseDaMedia(nomeProfissional)}</p>}

      <div className="space-y-1">
        <label htmlFor="comentario" className="block font-semibold">
          {MSG.comentario}
        </label>
        <p id="comentario-ajuda" className="text-sm text-suave">
          {MSG.comentarioAjuda}
        </p>
        <textarea
          ref={refComentario}
          id="comentario"
          name="comentario"
          rows={5}
          value={comentario}
          onChange={(e) => {
            setComentario(e.target.value);
            limpar('comentario');
          }}
          aria-invalid={erroComentario ? true : undefined}
          aria-describedby={descricao('comentario-ajuda', 'comentario-contador', erroComentario && 'comentario-erro')}
          className={`${CAMPO} wrap-anywhere`}
        />
        <p id="comentario-contador" className={`text-sm ${acimaDoLimite ? 'text-erro' : 'text-suave'}`}>
          {MSG.contador(n)}
        </p>
        {erroComentario && (
          <p id="comentario-erro" role="alert" className="text-sm text-erro">
            {erroComentario}
          </p>
        )}
      </div>

      {/* normas I-3: a caixa como nasceu mantém a autorização gravada (também quando a tela não mostrou a caixa) */}
      {modo === 'alterar' && autorizar === autorizarInicial && <input type="hidden" name="manter" value="1" />}
      {noSite && (
        <div className="space-y-2 rounded-xl border border-borda p-3">
          <input type="hidden" name="versao" value={autorizacao.versao} />
          {/* RN-576: o texto sempre visível ANTES da caixa, ligado a ela por aria-describedby, com a versão e a data (M-2) */}
          <div id="autorizacao-texto" className="space-y-2 text-sm">
            {autorizacao.paragrafos.map((p) => (
              <p key={p}>{p}</p>
            ))}
            <p className="text-suave">{autorizacao.rotulo}</p>
            {autorizacao.anterior && !autorizar && <p className="font-semibold">{MSG.autorizacaoAnterior(autorizacao.anterior)}</p>}
          </div>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              name="autorizar"
              checked={autorizar}
              onChange={(e) => setAutorizar(e.target.checked)}
              aria-describedby="autorizacao-texto"
              aria-expanded={autorizar}
              aria-controls="mostrar-como"
              className="size-5 shrink-0"
            />
            <span className="font-semibold">{MSG.autorizo(nomeProfissional)}</span>
          </label>
          <fieldset id="mostrar-como" hidden={!autorizar} className="space-y-1">
            <legend className="font-semibold">{MSG.mostrarComo}</legend>
            {(
              [
                ['anonimo', MSG.anonimo],
                ['iniciais', nomeComIniciais],
              ] as const
            ).map(([valor, rotulo]) => (
              <label key={valor} className="flex min-h-11 items-center gap-3">
                <input type="radio" name="mostrarComo" value={valor} checked={mostrarComo === valor} onChange={() => setMostrarComo(valor)} className="size-5 shrink-0" />
                <span>{rotulo}</span>
              </label>
            ))}
          </fieldset>
          {/* RN-575, interface I3: sempre montado, logo abaixo da caixa e do "Mostrar como"; o texto aparece antes do envio
              quando a opinião iria ao site com sinal de resultado */}
          <p role="status" className="text-sm">
            {sinais.length > 0 ? MSG.avisoDeResultado : ''}
          </p>
        </div>
      )}

      {/* normas M-3: antes do envio, para todos */}
      <p className="text-sm">{MSG.vistaPelaNutri(nomeProfissional)}</p>
      {erros.geral && (
        <p ref={refGeral} tabIndex={-1} role="alert" className="text-erro">
          {erros.geral}
        </p>
      )}
      <button type="submit" disabled={ocupado} className={BOTAO}>
        {ocupado ? MSG.enviando : modo === 'enviar' ? MSG.enviar : MSG.salvarAlteracoes}
      </button>
    </form>
  );
}

/**
 * "Retirar autorização de publicar" e "Apagar minha opinião" (US-566), cada um com a confirmação da spec e a mensagem de
 * falha própria (interface I5, `falhou`). `tela`: para onde o retorno volta — `/p/opiniao`, ou a visão mínima com o termo
 * do app pendente (normas I-2). Depois do "OK" da confirmação, o botão fica desabilitado e diz "Enviando…" até a tela voltar
 * (re-revisão da T7, M-a: como o "Salvar alterações", interface M4).
 */
export function AcaoDaOpiniao({ tipo, falhou, tela = TELA_DA_OPINIAO }: { tipo: 'retirar' | 'apagar'; falhou: string; tela?: string }) {
  const { voltar, navegando } = useVoltarComRetorno(tela);
  const [estado, acao, enviando] = useActionState(async (anterior: OpiniaoState, fd: FormData): Promise<OpiniaoState> => {
    limparRetornoNaTela();
    const r = await comRecusaDaRede(tipo === 'retirar' ? retirarAutorizacaoAction : apagarOpiniaoAction, falhou)(anterior, fd);
    if (r.ok) voltar(r.ok);
    else limparRetornoNaTela();
    return r;
  }, {});
  const ocupado = enviando || navegando;
  return (
    <form action={acao} ref={semResetAutomatico} className="space-y-1">
      <ConfirmarBotao
        mensagem={tipo === 'retirar' ? MSG.confirmarRetirar : MSG.confirmarApagar}
        className={tipo === 'retirar' ? BOTAO_COM_BORDA : BOTAO_DESTRUTIVO}
        disabled={ocupado}
      >
        {ocupado ? MSG.enviando : tipo === 'retirar' ? MSG.retirar : MSG.apagar}
      </ConfirmarBotao>
      {/* a falha do módulo (banco) ou da rede: a mensagem desta ação, nunca a do envio */}
      {estado.erros?.geral && (
        <p role="alert" className="text-sm text-erro">
          {falhou}
        </p>
      )}
    </form>
  );
}
