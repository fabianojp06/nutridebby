'use client';
import { useRouter } from 'next/navigation';
import { useActionState, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { aplicarResposta } from '@/components/mensagens/campo';
import { useDepoisDoEnvio } from '@/components/mensagens/depois-do-envio';
import { arquivoDoFormulario, enviarArquivo, revalidarSemDerrubar } from '@/components/mensagens/envio-de-arquivo';
import { rolarAteOFim } from '@/components/mensagens/rolagem';
import { Botao, classeDoBotao } from '@/components/ui/botao';
import { ERROS_DO_UPLOAD_PAINEL, MSG_MENSAGENS, TEXTO_MAX } from '@/modules/mensagens/constantes';
import { revalidarConversaAction, type EstadoDoEnvio } from './actions';
import { seguraFalhaDeRede } from './rede';

const C = MSG_MENSAGENS.conversa;
const E = MSG_MENSAGENS.erros;
const nada = () => () => undefined;
/** Verdadeiro só depois da hidratação: com JS, a action devolve o estado; sem JS, o servidor volta pela página (redirect). */
const useComJs = () => useSyncExternalStore(nada, () => true, () => false);
const marcaNova = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
/** RN-454: o que o seletor oferece (a conferência de verdade é pelo conteúdo, no servidor). */
const ACEITOS = 'image/jpeg,image/png,image/heic,image/heif,.heic,.heif,application/pdf';
const rotaDoAnexo = (patientId: string) => `/api/painel/mensagens/${patientId}/anexo`;
const textoDe = (dados: FormData) => (typeof dados.get('texto') === 'string' ? (dados.get('texto') as string) : '');
/** "1,2 MB" / "350 KB" (só para mostrar). */
const tamanho = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
/** Rodada da T8a (M1): os erros do anexo ficam ligados ao seletor (ou à prévia); `vazio`/`longo`, ao texto (aria-invalid). */
const ERROS_DO_ANEXO: readonly string[] = [E.formato, E.tamanho, E.cota, E.limiteAnexos];
const ERROS_DO_TEXTO: readonly string[] = [E.semConteudo, E.textoLongo];

/**
 * T8a (RN-454): o envio com anexo, com JS — a rota do anexo, com o texto e o arquivo escolhido (enviarArquivo: 10 MB
 * conferidos antes de subir, 413 sem JSON e a lista fechada de erros, rodada da T8a I2/M2). Gravou → o campo limpa; erro →
 * o texto da §6.2 com o texto de volta (o anexo continua escolhido: ele mora no estado, não no `<input>` que o reset do
 * formulário limpa). Rede caída → a rejeição vai para o `seguraFalhaDeRede`, que devolve o texto.
 */
async function enviarComAnexo(patientId: string, arquivo: File, dados: FormData): Promise<EstadoDoEnvio> {
  const texto = textoDe(dados);
  const r = await enviarArquivo({
    url: rotaDoAnexo(patientId),
    campo: 'arquivo',
    arquivo,
    texto,
    permitidos: Object.values(ERROS_DO_UPLOAD_PAINEL),
    textos: { tamanho: E.tamanho, falha: E.falha },
  });
  return r.ok ? { marca: marcaNova(), erro: null, texto: '', enviada: true } : { marca: marcaNova(), erro: r.erro, texto, enviada: false };
}

/**
 * T8a (§6.2, §7.2): "Anexar arquivo" com a ajuda (RN-454: receita, parecer e plano vão por Documentos) e, com JS, a prévia
 * do escolhido (miniatura local da imagem JPG/PNG; nome e tamanho) com "Remover anexo" — o foco volta ao seletor. O
 * `<input>` leva `name="arquivo"` sempre (rodada da T8a, I5): sem JS, vai no formulário à rota do anexo; com JS, o escolhido
 * fica no estado do campo — e o escolhido antes da hidratação entra no estado na montagem (e, por garantia, a action o lê do
 * formulário). Rodada da T8a: a prévia é um grupo com nome ("Anexar arquivo") e o foco vai a "Remover anexo" ao escolher
 * (I6); a miniatura nasce na escolha, não num useMemo (M5); `descritoPor` liga o erro do anexo ao seletor ou à prévia (M1).
 */
function Anexar({
  comJs,
  arquivo,
  escolher,
  remover,
  descritoPor,
  desabilitado,
}: {
  comJs: boolean;
  arquivo: File | null;
  escolher: (f: File | null) => void;
  remover: () => void;
  descritoPor: string | undefined;
  /** Revisão da T8b (I8): durante o envio com anexo, nem trocar nem remover. */
  desabilitado: boolean;
}) {
  const [previa, setPrevia] = useState<{ de: File; url: string } | null>(null);
  const removerRef = useRef<HTMLButtonElement>(null);
  const seletorRef = useRef<HTMLInputElement>(null);
  const anterior = useRef<File | null>(null);
  // M5: a miniatura local nasce na escolha e é revogada na troca e ao desmontar (nunca dentro de um useMemo)
  const urlDaPrevia = useRef<string | null>(null);
  /** A miniatura nasce na escolha (no evento, não num efeito nem num useMemo) e a anterior é revogada; a última, ao desmontar. */
  const escolherComPrevia = useCallback(
    (f: File | null) => {
      if (urlDaPrevia.current) URL.revokeObjectURL(urlDaPrevia.current);
      const url = f && /^image\/(jpeg|png)$/.test(f.type) ? URL.createObjectURL(f) : null;
      urlDaPrevia.current = url;
      setPrevia(f && url ? { de: f, url } : null);
      escolher(f);
    },
    [escolher],
  );
  useEffect(
    () => () => {
      if (urlDaPrevia.current) URL.revokeObjectURL(urlDaPrevia.current);
    },
    [],
  );
  // I6: escolheu (de nenhum para um arquivo) → o foco vai a "Remover anexo" (o seletor que tinha o foco sumiu)
  useEffect(() => {
    if (arquivo && !anterior.current) removerRef.current?.focus();
    // rodada da T9 (pendência da T8, M3): o arquivo saiu ("Remover anexo" ou o envio que deu certo) → a miniatura já é revogada
    if (!arquivo && urlDaPrevia.current) {
      URL.revokeObjectURL(urlDaPrevia.current);
      urlDaPrevia.current = null;
    }
    anterior.current = arquivo;
  }, [arquivo]);
  // I5: escolhido antes da hidratação — o `<input>` já tem o arquivo, e o estado ainda não (rodada da T9, M3: com a miniatura)
  useEffect(() => {
    const recuperado = seletorRef.current?.files?.[0];
    if (comJs && recuperado) escolherComPrevia(recuperado);
  }, [comJs, escolherComPrevia]);
  if (comJs && arquivo)
    return (
      <div role="group" aria-label={C.anexarArquivo} aria-describedby={descritoPor} className="flex flex-wrap items-center gap-3 rounded-xl border border-borda bg-cartao p-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura local (blob:), antes de enviar */}
        {previa?.de === arquivo && <img src={previa.url} alt="" className="h-16 w-16 rounded object-cover" />}
        <p id="anexo-escolhido" className="min-w-0 flex-1 text-sm wrap-anywhere">
          {arquivo.name} · {tamanho(arquivo.size)}
        </p>
        {/* rodada da T9 (pendência da T8, M4): o botão diz qual arquivo sai */}
        <button ref={removerRef} type="button" disabled={desabilitado} onClick={remover} aria-describedby="anexo-escolhido" className={classeDoBotao('secundario')}>
          {C.removerAnexo}
        </button>
      </div>
    );
  return (
    <div className="space-y-1">
      <label htmlFor="arquivo-mensagem" className="block font-medium">
        {C.anexarArquivo}
      </label>
      <input
        ref={seletorRef}
        id="arquivo-mensagem"
        type="file"
        name="arquivo"
        // /code-review do PR 3 (CR-3, como a I7 do app): sem JS, `required` deixa o seletor `:valid` só com o arquivo
        // escolhido — e o CSS do formulário troca o "Enviar" da Server Action pelo da rota do anexo. Com JS, sai.
        required={!comJs}
        accept={ACEITOS}
        disabled={desabilitado}
        aria-describedby={['ajuda-anexo', descritoPor].filter(Boolean).join(' ')}
        aria-invalid={descritoPor ? true : undefined}
        onChange={(e) => escolherComPrevia(e.target.files?.[0] ?? null)}
        className="block min-h-11 w-full max-w-full disabled:opacity-60"
      />
      <p id="ajuda-anexo" className="text-sm text-suave">
        {C.ajudaAnexo}
      </p>
    </div>
  );
}

/**
 * O texto do campo: UM `textarea` só, nunca remontado (rodada da T6b, C1: mensagem nova ou "Lida" que muda não tocam no
 * rascunho). A cada resposta da action (`estado`, novo objeto por resposta), o valor vira o texto devolvido — no erro, o que
 * foi escrito; no sucesso, vazio — e, depois de enviar, o foco volta ao campo e a tela rola até o fim (§7.2). Correção do
 * E2E "rodada T6b (I4)": a versão anterior remontava o `textarea` por `key` a cada resposta; depois de uma falha de rede, o
 * envio seguinte deixava o `textarea` velho (com o rascunho) no formulário ao lado do novo (o reset automático do formulário
 * pelo React e a troca do nó no mesmo commit) — o campo "não limpava". `defaultValue` cobre o render sem JS (RNF-443).
 */
function Texto({
  estado,
  idErro,
  invalido,
  depois,
  descricao,
}: {
  estado: EstadoDoEnvio | null;
  idErro: string | undefined;
  invalido: boolean;
  depois: (focar: () => void) => void;
  /** Rodada da T9 (M4): os ids que descrevem o campo além do erro (a dica e o protocolo da faixa da dúvida). */
  descricao: string[];
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (!aplicarResposta(ref.current, estado)) return;
    // T9: a resposta à dúvida gravada — o campo já esvaziou; a navegação é do efeito abaixo (o foco vai à região viva)
    if (estado?.irPara) return;
    // /code-review do PR 2 (I2): da página `?antes=`, o foco espera a conversa sem `?antes=` chegar (useDepoisDoEnvio)
    depois(() => {
      ref.current?.focus({ preventScroll: true });
      rolarAteOFim(); // rodada da T7 (I3): até o fim do documento, não até o rodapé sticky
    });
  }, [estado, depois]); // `depois` é estável: só a resposta da action dispara
  // T9 (US-447): a resposta à dúvida gravada → `?ok=respondida` (ou `respondida_risco`), onde a região viva anuncia e recebe o
  // foco. Rodada da T9 (I2): a action não refaz a página `?duvida=` (que mostraria "Esta dúvida já foi tratada." por um
  // instante); aqui a tela vai a `irPara` e, depois, refaz a árvore inteira (o contador do menu, no layout)
  useEffect(() => {
    if (!estado?.enviada || !estado.irPara) return;
    router.replace(estado.irPara, { scroll: false });
    router.refresh();
  }, [estado, router]);
  const descritoPor = [...descricao, idErro].filter(Boolean).join(' ') || undefined;
  return (
    <textarea
      ref={ref}
      id="texto-mensagem"
      name="texto"
      rows={3}
      defaultValue={estado?.texto ?? ''}
      // rodada da T8a (I4): sem JS, o `longo` não chega à rota do anexo (que perderia o texto no 303)
      maxLength={TEXTO_MAX}
      aria-describedby={descritoPor}
      aria-invalid={invalido || undefined}
      className="block w-full resize-y rounded-xl border border-campo bg-cartao p-2 text-texto"
    />
  );
}

/**
 * US-441 (§7.2): o rodapé com o campo "Mensagem" e "Enviar" — `textarea` (Enter quebra linha; nada envia sozinho). Sem JS
 * (RNF-443), o formulário é a própria Server Action (`useActionState`, com o estado no erro e o redirect no sucesso). Com
 * JS, a mesma action embrulhada por `seguraFalhaDeRede` (rodada da T6b, I4): a rede caída vira "Não foi possível enviar.
 * Tente de novo." com o texto de volta, em vez de cair no error boundary. O erro fica junto ao campo (`role="alert"`,
 * reanunciado a cada resposta). /code-review do PR 2: enviou da página das anteriores (`naAnterior`) → a conversa sem
 * `?antes=` (I2); com o retorno de um ato na URL (`limparRetorno`), a URL perde o `?ok=` (nit 4). T8a: "Anexar arquivo" —
 * com JS, o envio com anexo vai à rota do anexo por `fetch` (o texto continua pela action); sem JS, só com o arquivo
 * escolhido o CSS troca o "Enviar" pelo da rota do anexo, que manda o formulário inteiro e volta à conversa com 303 (e
 * `?erro=` no erro) — o texto sozinho continua pela Server Action (CH-D78; /code-review do PR 3, CR-3).
 */
export function CampoDaConversa({
  patientId,
  enviar: doServidor,
  naAnterior = false,
  limparRetorno = false,
  erroInicial = null,
  duvidaId,
  riscoNaDuvida = false,
}: {
  patientId: string;
  /**
   * E2E do PR 3: a action do envio já ligada ao paciente, NA PÁGINA (servidor). Um `.bind` aqui, no render, criava a cada render
   * uma referência com uma promessa `bound` nova: sem JS, quando a action devolve um estado (vazio, longo, dúvida já
   * tratada), o SSR da página confere a assinatura por essa promessa, suspende e refaz o render — e a resposta nunca saía.
   */
  enviar: (anterior: EstadoDoEnvio | null, dados: FormData) => Promise<EstadoDoEnvio>;
  naAnterior?: boolean;
  limparRetorno?: boolean;
  /** §6.2 v0.3: o texto do `?erro=` do envio sem JS (código fechado), junto ao campo até a primeira resposta. */
  erroInicial?: string | null;
  /**
   * T9 (US-447): a dúvida da faixa (`?duvida=`) — o envio vai com ela (campo escondido) e a resolve. Só texto: sem "Anexar
   * arquivo", e sem JS o "Enviar" é a própria Server Action (a rota do anexo não conhece a dúvida). Trocar a dúvida (ou
   * "Cancelar resposta") não remonta o campo: o rascunho fica.
   */
  duvidaId?: string;
  /** Rodada da T9 (revisão CFN): a dúvida da faixa tem o selo `risco` — o protocolo da faixa também descreve o campo. */
  riscoNaDuvida?: boolean;
}) {
  // rodada da T9 (I1): "Cancelar resposta" tira a dúvida (e o link que tinha o foco some com a faixa) — o foco, que caiu no
  // body, vai ao campo, sem rolar; o rascunho fica. Depois do envio, a região viva já tem o foco (não é o body): nada muda
  const duvidaAnterior = useRef(duvidaId);
  useEffect(() => {
    if (duvidaAnterior.current && !duvidaId && document.activeElement === document.body) document.getElementById('texto-mensagem')?.focus({ preventScroll: true });
    duvidaAnterior.current = duvidaId;
  }, [duvidaId]);
  const depois = useDepoisDoEnvio(`/painel/mensagens/${patientId}`, { naAnterior, limpar: limparRetorno });
  // T8a: o anexo escolhido (com JS) mora aqui — o reset do formulário depois da action não o perde no erro. A action de cada
  // render fecha sobre o escolhido daquele render (o useActionState chama a action da última renderização)
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [estadoSemJs, acaoSemJs] = useActionState<EstadoDoEnvio | null, FormData>(doServidor, null);
  const [estadoComJs, acaoComJs, enviando] = useActionState<EstadoDoEnvio | null, FormData>(
    seguraFalhaDeRede(
      async (anterior: EstadoDoEnvio | null, dados: FormData) => {
        // rodada da T8a (I5): o escolhido antes da hidratação vem do formulário
        const f = duvidaId ? null : (arquivo ?? arquivoDoFormulario(dados, 'arquivo'));
        if (!f) return doServidor(anterior, dados);
        const r = await enviarComAnexo(patientId, f, dados);
        if (r.enviada) {
          setArquivo(null);
          // rodada da T8a (I3): aguardada — a lista nova chega na mesma transição, antes do foco e da rolagem
          await revalidarSemDerrubar(revalidarConversaAction); // onda final do PR 3 (M1): a falha aqui não desfaz o envio
        }
        return r;
      },
      (dados) => ({ marca: marcaNova(), erro: E.falha, texto: textoDe(dados), enviada: false }),
    ),
    null,
  );
  const comJs = useComJs();
  const estado = estadoComJs ?? estadoSemJs;
  const erro = estado ? estado.erro : erroInicial;
  const idErro = erro ? 'erro-mensagem' : undefined;
  // rodada da T8a (M1): o erro do anexo descreve o seletor (ou a prévia); o resto, o campo de texto
  const doAnexo = !!erro && ERROS_DO_ANEXO.includes(erro);
  // rodada da T9 (M4): a dica da faixa (e o protocolo, com o selo `risco`) descreve o campo
  const descricaoDaDuvida = duvidaId ? (riscoNaDuvida ? ['risco-da-duvida', 'dica-da-duvida'] : ['dica-da-duvida']) : [];
  const remover = () => {
    setArquivo(null);
    // o seletor volta no lugar da prévia: o foco vai para ele (o botão que tinha o foco sumiu)
    requestAnimationFrame(() => document.getElementById('arquivo-mensagem')?.focus());
  };
  return (
    <form action={comJs ? acaoComJs : acaoSemJs} data-guia="conversa-campo" className={comJs ? 'space-y-2' : 'group space-y-2'} aria-busy={enviando || undefined}>
      {comJs && <input type="hidden" name="js" value="1" />}
      {duvidaId && <input type="hidden" name="duvida" value={duvidaId} />}
      <label htmlFor="texto-mensagem" className="block font-medium">
        {C.campo}
      </label>
      {/* sem `key`: o mesmo textarea a cada resposta (o texto devolvido entra pelo efeito do Texto) */}
      <Texto estado={estado} idErro={doAnexo ? undefined : idErro} invalido={!!erro && ERROS_DO_TEXTO.includes(erro)} depois={depois} descricao={descricaoDaDuvida} />
      {!duvidaId && <Anexar comJs={comJs} arquivo={arquivo} escolher={setArquivo} remover={remover} descritoPor={doAnexo ? idErro : undefined} desabilitado={enviando && !!arquivo} />}
      {/* revisão da T8b (I8): o envio com anexo anunciado (sempre montada; só o texto muda) */}
      <p role="status" className="text-sm text-suave empty:m-0">
        {enviando && arquivo ? C.enviando : ''}
      </p>
      {estado?.erro ? (
        <p key={estado.marca} id="erro-mensagem" role="alert" className="text-erro">
          {estado.erro}
        </p>
      ) : (
        !estado &&
        erroInicial && (
          <p id="erro-mensagem" role="alert" className="text-erro">
            {erroInicial}
          </p>
        )
      )}
      <div className="flex justify-end">
        {/* CH-D78 (/code-review do PR 3, CR-3: só com anexo): sem JS, com o arquivo escolhido (o seletor `required` fica
            `:valid`), o "Enviar" manda o formulário inteiro (texto e anexo) à rota do anexo — a Server Action não recebe
            10 MB. O invólucro esconde o botão até lá (o `hidden` no próprio Botao brigaria com o `inline-flex` dele) */}
        {!comJs && !duvidaId && (
          <span className="hidden group-has-[#arquivo-mensagem:valid]:contents">
            <Botao type="submit" formAction={rotaDoAnexo(patientId)} formMethod="post" formEncType="multipart/form-data">
              {C.enviar}
            </Botao>
          </span>
        )}
        <Botao
          type="submit"
          // sem JS: a Server Action (só o texto; no erro, ela devolve o texto) — não valida o seletor `required` e some
          // quando há arquivo escolhido (CR-3). T9: com a dúvida, sempre ela (sem seletor)
          formNoValidate={!comJs || undefined}
          aria-disabled={enviando || undefined}
          // um envio de cada vez: o segundo toque com o primeiro em andamento não manda a mensagem de novo
          onClick={(e) => {
            if (enviando) e.preventDefault();
          }}
          className={`aria-disabled:opacity-60 ${comJs ? '' : 'group-has-[#arquivo-mensagem:valid]:hidden'}`}
        >
          {enviando ? C.enviando : C.enviar}
        </Botao>
      </div>
    </form>
  );
}
