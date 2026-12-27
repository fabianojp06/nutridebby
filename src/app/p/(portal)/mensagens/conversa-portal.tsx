'use client';
import { useRouter } from 'next/navigation';
import {
  useActionState,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';
import { ContextoDaLeitura } from '@/components/mensagens/leitura';
import { seguraFalhaDeRede } from '@/components/mensagens/rede';
import { aplicarResposta } from '@/components/mensagens/campo';
import { useDepoisDoEnvio } from '@/components/mensagens/depois-do-envio';
import {
  arquivoDoFormulario,
  enviarArquivo,
  revalidarSemDerrubar,
} from '@/components/mensagens/envio-de-arquivo';
import { rolarAteOFim } from '@/components/mensagens/rolagem';
import {
  acompanharSituacao,
  novasNaTela,
  primeiraNovaDepois,
} from '@/components/mensagens/situacao';
import { useOnline } from '@/components/portal/online';
import { Carregando } from '@/components/ui/carregando';
import { detectarRisco } from '@/modules/ia/nutri-paciente/sinais-risco';
import {
  ERROS_DO_UPLOAD_PORTAL,
  MSG_PORTAL_MENSAGENS,
  RISCO_DO_TEXTO_FIXO,
  TEXTO_MAX,
  type CodigoTextoFixo,
} from '@/modules/mensagens/constantes';
import { enviarMensagemAction, revalidarConversaAction, type EstadoDoEnvioPortal } from './actions';
import { IconeCamera, IconeEnviar, IconeMais } from './icones';
import { Socorro } from './socorro';
import { ID_AVISO_URGENCIA } from './ids';

const P = MSG_PORTAL_MENSAGENS;
const nada = () => () => undefined;
/** Verdadeiro só depois da hidratação: com JS, a action devolve o estado; sem JS, o servidor volta pela página (redirect). */
const useComJs = () =>
  useSyncExternalStore(
    nada,
    () => true,
    () => false,
  );
const marcaNova = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** T8b (RN-455): o que o seletor oferece (a conferência de verdade é pelo conteúdo, no servidor: PDF é recusado). */
const ACEITAS = 'image/jpeg,image/png,image/heic,image/heif,.heic,.heif';
const ROTA_DA_FOTO = '/api/p/mensagens/foto';
/** Rodada da T8a (M1): os erros que são da foto (descrevem o seletor ou a prévia, não o campo de texto). */
const ERROS_DA_FOTO: readonly string[] = [
  P.erros.formato,
  P.erros.tamanho,
  P.erros.cota,
  P.erros.limiteFotos,
];
const textoDe = (dados: FormData) =>
  typeof dados.get('texto') === 'string' ? (dados.get('texto') as string) : '';
/** "1,2 MB" / "350 KB" (só para mostrar). */
const tamanho = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * T8b (RN-455): o envio com foto, com JS — a rota da foto (`?js=1`: JSON também no erro de tamanho, antes de ler o corpo),
 * com o texto e a foto escolhida. Gravou → o campo limpa (o socorro, se houver, sob a mensagem); erro → o texto do portal
 * com o rascunho de volta e o socorro da recusa (CH-D77: o que a rota mandar, senão o do texto recusado). A foto escolhida
 * continua no estado. Rede caída → a rejeição vai para o `seguraFalhaDeRede`.
 */
async function enviarComFoto(foto: File, dados: FormData): Promise<EstadoDoEnvioPortal> {
  const texto = textoDe(dados);
  const r = await enviarArquivo({
    url: ROTA_DA_FOTO,
    campo: 'foto',
    arquivo: foto,
    texto,
    permitidos: Object.values(ERROS_DO_UPLOAD_PORTAL),
    textos: { tamanho: P.erros.tamanho, falha: P.erros.falha },
  });
  if (r.ok)
    return { marca: marcaNova(), erro: null, texto: '', enviada: true, textoFixo: r.textoFixo };
  // CH-D77: o socorro da recusa — o que a rota mandou, senão o do texto recusado
  return {
    marca: marcaNova(),
    erro: r.erro,
    texto,
    enviada: false,
    textoFixo: r.textoFixo ?? detectarRisco(texto)?.textoFixo ?? null,
  };
}

/**
 * T8b (§6.2, §7.3): a foto. Com JS, o "+" (rótulo "Enviar foto") é o seletor (`<input type="file">` dentro do rótulo) e, escolhida,
 * a prévia (miniatura local da JPG/PNG, nome e tamanho) com "Remover foto" — o foco volta ao seletor. A ajuda manda o exame em PDF
 * para Exames (sem a entrada "Exames" visível, para o consultório). O `<input>` leva `name="foto"` sempre (rodada da T8a,
 * I5): a foto escolhida antes da hidratação entra no estado na montagem (e, por garantia, a action a lê do formulário).
 * Sem JS (CH-D80, rodada da T8a/T8b, I7), o seletor ("Foto") é `required`: com a foto escolhida, o CSS troca o "Enviar"
 * pelo "Enviar foto" (rota da foto, com o texto) — o "Enviar" nunca leva arquivo à Server Action (que recusaria o corpo
 * grande com a página de erro, ou descartaria a foto pequena sem aviso). Rodada da T8a: a prévia é um grupo com nome ("Foto") e o foco vai a "Remover foto" ao escolher (I6); a
 * miniatura nasce na escolha, não num useMemo (M5). Layout B: o estado da foto (`useFotoEscolhida`) fica no campo, porque o "+" e
 * a câmera moram na linha do campo e a prévia, acima dela.
 */
function useFotoEscolhida(comJs: boolean, foto: File | null, escolher: (f: File | null) => void) {
  const [previa, setPrevia] = useState<{ de: File; url: string } | null>(null);
  const removerRef = useRef<HTMLButtonElement>(null);
  const seletorRef = useRef<HTMLInputElement>(null);
  const anterior = useRef<File | null>(null);
  const urlDaPrevia = useRef<string | null>(null);
  /** A foto que já estava no seletor da página sem JS quando ela hidratou (o seletor do app com JS é outro elemento). */
  const capturada = useRef<File | null>(null);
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
  useEffect(() => {
    if (foto && !anterior.current) removerRef.current?.focus();
    // rodada da T9 (pendência da T8, M3): a foto saiu ("Remover foto" ou o envio que deu certo) → a miniatura já é revogada
    if (!foto && urlDaPrevia.current) {
      URL.revokeObjectURL(urlDaPrevia.current);
      urlDaPrevia.current = null;
    }
    anterior.current = foto;
  }, [foto]);
  // a foto escolhida antes da hidratação (rodada da T9, M3: com a miniatura): guardada na montagem, antes de o seletor do app
  // (outro elemento, na linha do campo) tomar o lugar do seletor da página sem JS
  useEffect(() => {
    capturada.current = seletorRef.current?.files?.[0] ?? null;
  }, []);
  useEffect(() => {
    const recuperada = seletorRef.current?.files?.[0] ?? capturada.current;
    if (comJs) capturada.current = null;
    if (comJs && recuperada) escolherComPrevia(recuperada);
  }, [comJs, escolherComPrevia]);
  return { previa, removerRef, seletorRef, escolherComPrevia };
}

/** O `<input type="file" name="foto">` — um só, no mesmo `id`, com o seletor da página sem JS (visível) e o do app (dentro do "+"). */
function SeletorDaFoto({
  comJs,
  seletorRef,
  escolherComPrevia,
  desabilitado,
  descritoPor,
}: {
  comJs: boolean;
  seletorRef: React.RefObject<HTMLInputElement | null>;
  escolherComPrevia: (f: File | null) => void;
  desabilitado: boolean;
  descritoPor: string | undefined;
}) {
  return (
    <input
      ref={seletorRef}
      id="foto-mensagem"
      type="file"
      name="foto"
      // I7 (CH-D80): sem JS, `required` deixa o seletor `:valid` só com foto escolhida — e o CSS do formulário troca o
      // "Enviar" (Server Action, nunca com arquivo) pelo "Enviar foto" (rota da foto, com o texto). Com JS, sai.
      required={!comJs}
      accept={ACEITAS}
      disabled={desabilitado}
      aria-describedby={['ajuda-foto', descritoPor].filter(Boolean).join(' ')}
      aria-invalid={descritoPor ? true : undefined}
      onChange={(e) => escolherComPrevia(e.target.files?.[0] ?? null)}
      className={comJs ? 'sr-only' : 'block min-h-11 w-full max-w-full disabled:opacity-60'}
    />
  );
}

const ANEL_NO_ROTULO =
  'has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(--nd-foco)';
const BOTAO_REDONDO = `relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full ${ANEL_NO_ROTULO}`;

/** Layout B, com JS: o "+" (anexar foto) à esquerda do campo. O rótulo "Enviar foto" nomeia o seletor; 44 × 44 px. */
function BotaoMais(p: {
  seletorRef: React.RefObject<HTMLInputElement | null>;
  escolherComPrevia: (f: File | null) => void;
  desabilitado: boolean;
  descritoPor: string | undefined;
}) {
  return (
    <label
      className={`${BOTAO_REDONDO} size-11 bg-p-clara text-link ${p.desabilitado ? 'opacity-60' : ''}`}
    >
      <IconeMais />
      <span className="sr-only">{P.enviarFoto}</span>
      <SeletorDaFoto
        comJs
        seletorRef={p.seletorRef}
        escolherComPrevia={p.escolherComPrevia}
        desabilitado={p.desabilitado}
        descritoPor={p.descritoPor}
      />
    </label>
  );
}

/** Layout B, com JS: a câmera, dentro do campo. É outro seletor (`capture`), sem `name`: a foto entra no mesmo estado do "+". */
function BotaoCamera({
  escolherComPrevia,
  desabilitado,
}: {
  escolherComPrevia: (f: File | null) => void;
  desabilitado: boolean;
}) {
  return (
    <label
      className={`${BOTAO_REDONDO} mb-0.5 mr-1 size-11 text-suave ${desabilitado ? 'opacity-60' : ''}`}
    >
      <IconeCamera />
      <span className="sr-only">{P.tirarFoto}</span>
      <input
        type="file"
        accept={ACEITAS}
        capture="environment"
        disabled={desabilitado}
        onChange={(e) => {
          escolherComPrevia(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
        className="sr-only"
      />
    </label>
  );
}

function Foto({
  comJs,
  foto,
  remover,
  comExames,
  desabilitado,
  descritoPor,
  previa,
  removerRef,
  seletorRef,
  escolherComPrevia,
}: {
  comJs: boolean;
  foto: File | null;
  remover: () => void;
  comExames: boolean;
  desabilitado: boolean;
  descritoPor: string | undefined;
  previa: { de: File; url: string } | null;
  removerRef: React.RefObject<HTMLButtonElement | null>;
  seletorRef: React.RefObject<HTMLInputElement | null>;
  escolherComPrevia: (f: File | null) => void;
}) {
  if (comJs && foto)
    return (
      <div
        role="group"
        aria-label={P.foto}
        aria-describedby={descritoPor}
        className="mb-2 flex flex-wrap items-center gap-3 rounded-2xl border border-borda bg-cartao p-2"
      >
        {previa?.de === foto && (
          // eslint-disable-next-line @next/next/no-img-element -- miniatura local (blob:), antes de enviar
          <img src={previa.url} alt="" className="h-16 w-16 rounded-xl object-cover" />
        )}
        <p id="foto-escolhida" className="min-w-0 flex-1 text-sm wrap-anywhere">
          {foto.name} · {tamanho(foto.size)}
        </p>
        {/* rodada da T9 (pendência da T8, M4): o botão diz qual foto sai */}
        <button ref={removerRef} type="button" disabled={desabilitado} onClick={remover} aria-describedby="foto-escolhida" className="inline-flex min-h-11 items-center rounded-full border border-borda bg-cartao px-4 font-semibold disabled:opacity-60" >
          {P.removerFoto}
        </button>
      </div>
    );
  // com JS, o seletor é o "+" da linha do campo; aqui só a ajuda (descreve o seletor)
  if (comJs)
    return (
      <p id="ajuda-foto" className="mb-2 text-sm text-suave">
        {comExames ? P.ajudaFoto : P.ajudaFotoSemExames}
      </p>
    );
  return (
    <div className="space-y-1">
      <label htmlFor="foto-mensagem" className="block font-semibold">
        {P.foto}
      </label>
      <SeletorDaFoto
        comJs={false}
        seletorRef={seletorRef}
        escolherComPrevia={escolherComPrevia}
        desabilitado={desabilitado}
        descritoPor={descritoPor}
      />
      <p id="ajuda-foto" className="text-sm text-suave">
        {comExames ? P.ajudaFoto : P.ajudaFotoSemExames}
      </p>
    </div>
  );
}

export { ID_AVISO_URGENCIA };

/**
 * Rodada da T7 (CFN M2, CH-D77): a rede caída no envio — o rascunho de volta, o erro genérico e o sinal de risco do texto
 * recusado, calculado no aparelho (`detectarRisco` é puro, sem import de servidor): o socorro aparece sem dizer "enviada".
 */
export function estadoDaFalhaDeRede(dados: FormData): EstadoDoEnvioPortal {
  const texto = typeof dados.get('texto') === 'string' ? (dados.get('texto') as string) : '';
  return {
    marca: marcaNova(),
    erro: P.erros.falha,
    texto,
    enviada: false,
    textoFixo: detectarRisco(texto)?.textoFixo ?? null,
  };
}

/** RN-452: a rota leve da situação no app — só o id da última mensagem mostrada (o paciente vem da sessão). */
export const urlDaSituacaoDoPortal = (depois: string | null): string =>
  `/api/p/mensagens/situacao?depois=${encodeURIComponent(depois ?? '')}`;

/**
 * O texto da região viva do app: sem rede, "Sem conexão. Escreva quando voltar." (RN-473, vence tudo); com mensagens novas,
 * "Nova mensagem da sua nutricionista."; senão o aviso da página (o `?erro=` quando não há campo), menos o já visto num
 * "Mostrar novas mensagens".
 */
export function textoDaRegiaoDoPortal(o: {
  online: boolean;
  novas: number;
  aviso: string;
  avisoVisto: string | null;
}): string {
  if (!o.online) return P.erros.semInternet;
  if (o.novas > 0) return P.novaMensagem;
  return o.aviso === o.avisoVisto ? '' : o.aviso;
}

/**
 * US-443 (§7.3, RN-452, RN-473): a região viva da conversa no app, sempre montada junto ao rodapé (só o texto muda, molde
 * `selo-offline.tsx`), com a mesma consulta "há novas?" do painel (15 s com a aba visível, 60 s depois de 5 min parado,
 * nada com a aba escondida ou sem rede). Com novas, anuncia "Nova mensagem da sua nutricionista." sem nenhum texto de
 * mensagem (a consulta só traz `novas` e `ultimaLida`); "Mostrar novas mensagens" refaz a página (o conteúdo vem do
 * servidor, com auditRead) e leva o foco à primeira nova. Sem rede, "Sem conexão. Escreva quando voltar.". Com `aviso` (o
 * `?erro=` numa conversa sem campo), o foco vai à região sem rolar; senão, com `abrirNoFim` (nunca na visão `?antes=`), a
 * tela abre rolada até o fim.
 */
export function SituacaoDoPortal({
  depois,
  consultar,
  abrirNoFim,
  aviso,
}: {
  depois: string | null;
  consultar: boolean;
  abrirNoFim: boolean;
  aviso: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const regiao = useRef<HTMLParagraphElement>(null);
  const { setConsultada } = useContext(ContextoDaLeitura);
  const [consulta, setConsulta] = useState<{ de: string | null; n: number } | null>(null);
  const [avisoVisto, setAvisoVisto] = useState<string | null>(null);
  /** O id da última mensagem que estava na tela no toque: depois do refresh, o foco vai à seguinte. */
  const focarDepoisDe = useRef<string | null | undefined>(undefined);
  const [pendente, iniciar] = useTransition();
  const novas = novasNaTela(consulta, depois);

  // re-revisão da T7: rola até o fim só ao abrir no fim — a visão `?antes=` (as anteriores) fica no lugar
  useEffect(() => {
    if (aviso) regiao.current?.focus({ preventScroll: true });
    else if (abrirNoFim) rolarAteOFim();
  }, [aviso, abrirNoFim]);

  useEffect(() => {
    if (!consultar) return undefined;
    return acompanharSituacao(urlDaSituacaoDoPortal(depois), (s) => {
      setConsulta({ de: depois, n: s.novas });
      setConsultada(s.ultimaLida);
    });
  }, [consultar, depois, setConsultada]);

  // a página refez com as mensagens novas (`depois` mudou): o foco vai à primeira nova
  useEffect(() => {
    const anterior = focarDepoisDe.current;
    if (anterior === undefined || anterior === depois) return;
    focarDepoisDe.current = undefined;
    const ids = Array.from(document.querySelectorAll<HTMLElement>('[data-mensagem]')).map(
      (el) => el.dataset.mensagem!,
    );
    const alvo = primeiraNovaDepois(ids, anterior);
    if (alvo) document.querySelector<HTMLElement>(`[data-mensagem="${alvo}"]`)?.focus();
  }, [depois]);

  const mostrarNovas = () => {
    focarDepoisDe.current = depois;
    // a consulta não é zerada aqui: o botão fica na tela (com o arco) até a página refeita trazer `depois` novo, e então
    // `novasNaTela` já devolve 0 sozinha
    setAvisoVisto(aviso);
    iniciar(() => router.refresh());
  };

  return (
    <div className="space-y-2">
      <p
        ref={regiao}
        id="regiao-da-conversa"
        role="status"
        tabIndex={-1}
        className="text-sm font-semibold focus-visible:outline-offset-2"
      >
        {textoDaRegiaoDoPortal({ online, novas, aviso, avisoVisto })}
      </p>
      {online && novas > 0 && (
        <button
          type="button"
          onClick={mostrarNovas}
          disabled={pendente}
          aria-busy={pendente || undefined}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-destaque px-5 font-semibold text-white disabled:opacity-60"
        >
          {pendente && <Carregando />}
          {P.mostrarNovas}
        </button>
      )}
    </div>
  );
}

/**
 * O texto do campo: UM `textarea` só, nunca remontado (molde da rodada da T6b, C1: mensagem nova, "Lida" novo ou a rede que
 * cai não tocam no rascunho — sem rede, o campo só fica desabilitado, com o texto dentro, RN-473). A cada resposta da action
 * (`estado`, novo objeto por resposta), o valor vira o texto devolvido (no erro, o que foi escrito; no sucesso, vazio) e,
 * depois de enviar, o foco volta ao campo (a tela rola até o fim) — ou, com sinal de risco, vai ao socorro (RN-449).
 * Correção do E2E "rodada T6b (I4)" (o mesmo padrão do painel): remontar o `textarea` por `key` deixava, depois de uma
 * falha de rede, o nó velho com o rascunho no formulário ao lado do novo. `defaultValue` cobre o render sem JS.
 */
function Texto({
  estado,
  idErro,
  desabilitado,
  depois,
  compacto,
}: {
  estado: EstadoDoEnvioPortal | null;
  idErro: string | undefined;
  desabilitado: boolean;
  depois: (focar: () => void) => void;
  /** Layout B, com JS: uma linha que cresce com o texto, dentro do campo arredondado (sem borda própria). */
  compacto: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!aplicarResposta(ref.current, estado)) return;
    const comSocorro = !!estado?.textoFixo;
    // /code-review do PR 2 (I2): da página `?antes=`, o foco espera a conversa sem `?antes=` chegar (com a mensagem nova
    // e o socorro sob ela) — useDepoisDoEnvio
    depois(() => {
      if (comSocorro) {
        const socorros = document.querySelectorAll<HTMLElement>('[data-mensagem] [data-socorro]');
        const ultimo = socorros[socorros.length - 1];
        if (ultimo) {
          ultimo.focus();
          return;
        }
      }
      ref.current?.focus({ preventScroll: true });
      rolarAteOFim();
    });
  }, [estado, depois]); // `depois` é estável (useCallback): só a resposta da action dispara
  return (
    <textarea
      ref={ref}
      id="texto-mensagem"
      name="texto"
      rows={2}
      placeholder={compacto ? P.campoApoio : undefined}
      defaultValue={estado?.texto ?? ''}
      // rodada da T8a (I4, também no app): o `longo` nem chega a ser digitado
      maxLength={TEXTO_MAX}
      disabled={desabilitado}
      aria-describedby={idErro ? `${ID_AVISO_URGENCIA} ${idErro}` : ID_AVISO_URGENCIA}
      aria-invalid={idErro ? true : undefined}
      className={
        compacto
          ? 'block max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-4 py-2.5 text-texto field-sizing-content placeholder:text-suave focus-visible:outline-offset-[-3px] disabled:opacity-60'
          : 'block w-full resize-y rounded-2xl border border-campo bg-cartao p-3 text-texto disabled:opacity-60'
      }
    />
  );
}

/**
 * US-443 (§7.3): o campo "Escreva sua mensagem" e "Enviar" — `textarea` (Enter quebra linha; nada envia sozinho). Sem JS
 * (RNF-443), o formulário é a própria Server Action (`useActionState`: o estado no erro e o redirect no sucesso). Com JS, a
 * mesma action embrulhada por `seguraFalhaDeRede`: a rede caída vira "Não foi possível enviar. Tente de novo." com o
 * rascunho de volta. Sem rede (RN-473), o campo e o botão ficam desabilitados e o texto fica. O erro junto ao campo
 * (`role="alert"`, reanunciado a cada resposta); `erroInicial` = o `?erro=` do envio sem JS. "Muitas" com sinal de risco
 * no texto recusado — ou qualquer outra recusa, inclusive a rede caída (CH-D77) — mostra também o socorro, sem dizer
 * "enviada" (RN-449; a mensagem não foi gravada). /code-review do PR 2 (I2): enviou da página das anteriores
 * (`naAnterior`) → a conversa sem `?antes=`, onde a mensagem nova aparece. T8b: a foto — com JS, escolhida no seletor
 * "Enviar foto" e enviada com o texto pelo "Enviar" (fetch à rota da foto); sem JS, pelo botão "Enviar foto" (CH-D80).
 */
export function CampoDoPortal({
  erroInicial,
  socorroInicial = null,
  naAnterior = false,
  comExames = true,
}: {
  erroInicial: string | null;
  /** CH-D84 (/code-review do PR 3, CR-1): o socorro da recusa sem JS (cookie flash da rota da foto), junto ao `erroInicial`. */
  socorroInicial?: CodigoTextoFixo | null;
  naAnterior?: boolean;
  comExames?: boolean;
}) {
  const online = useOnline();
  const depois = useDepoisDoEnvio('/p/mensagens', { naAnterior });
  // T8b: a foto escolhida (com JS) mora aqui — o reset do formulário depois da action não a perde no erro. A action de cada
  // render fecha sobre a escolhida daquele render (o useActionState chama a action da última renderização)
  const [foto, setFoto] = useState<File | null>(null);
  const [estadoSemJs, acaoSemJs] = useActionState<EstadoDoEnvioPortal | null, FormData>(
    enviarMensagemAction,
    null,
  );
  const [estadoComJs, acaoComJs, enviando] = useActionState<EstadoDoEnvioPortal | null, FormData>(
    seguraFalhaDeRede(async (anterior: EstadoDoEnvioPortal | null, dados: FormData) => {
      // rodada da T8a (I5): a foto escolhida antes da hidratação vem do formulário
      const f = foto ?? arquivoDoFormulario(dados, 'foto');
      if (!f) return enviarMensagemAction(anterior, dados);
      const r = await enviarComFoto(f, dados);
      if (r.enviada) {
        setFoto(null);
        // rodada da T8a (I3): aguardada — a lista nova chega na mesma transição, antes do foco e da rolagem
        await revalidarSemDerrubar(revalidarConversaAction); // onda final do PR 3 (M1): a falha aqui não desfaz o envio
      }
      return r;
    }, estadoDaFalhaDeRede),
    null,
  );
  const comJs = useComJs();
  const { previa, removerRef, seletorRef, escolherComPrevia } = useFotoEscolhida(
    comJs,
    foto,
    setFoto,
  );
  const remover = () => {
    setFoto(null);
    // o seletor volta no lugar da prévia: o foco vai para ele (o botão que tinha o foco sumiu)
    requestAnimationFrame(() => document.getElementById('foto-mensagem')?.focus());
  };
  const estado = estadoComJs ?? estadoSemJs;
  const erro = estado ? estado.erro : erroInicial;
  // o socorro da recusa: o da resposta da action (CH-D77) ou, antes dela, o da recusa sem JS (CH-D84)
  const socorro = estado ? (estado.erro ? estado.textoFixo : null) : socorroInicial;
  const idErro = erro ? 'erro-mensagem' : undefined;
  // rodada da T8a (M1, também no app): o erro da foto descreve o seletor (ou a prévia); o resto, o campo de texto
  const daFoto = !!erro && ERROS_DA_FOTO.includes(erro);
  const bloqueado = !online || enviando;
  const descritoPorDaFoto = daFoto ? idErro : undefined;
  const fotoProps = {
    comJs,
    foto,
    remover,
    comExames,
    desabilitado: !online || (enviando && !!foto),
    descritoPor: descritoPorDaFoto,
    previa,
    removerRef,
    seletorRef,
    escolherComPrevia,
  };
  // revisão da T8b (I8): "Enviando foto…" anunciado (sempre montada; só o texto muda)
  const statusDoEnvio = (
    <p role="status" className="mb-2 text-sm text-suave empty:m-0">
      {enviando && foto ? P.enviandoFoto : ''}
    </p>
  );
  const alerta = erro && (
    // re-revisão da T7 (1): o socorro da recusa (CH-D77: o texto recusado, sem dizer "enviada") fica DENTRO do alerta —
    // o leitor de tela ouve o erro e o 188/192 juntos; o campo continua descrito só pelo erro (`erro-mensagem`)
    <div key={estado?.marca ?? 'url'} role="alert" className="mb-2 space-y-2">
      <p id="erro-mensagem" className="text-erro">
        {erro}
      </p>
      {socorro && <Socorro risco={RISCO_DO_TEXTO_FIXO[socorro]} recusa />}
    </div>
  );
  /** O "Enviar" (Server Action, nunca com arquivo): sem JS, o texto "Enviar"; com JS, o botão redondo com o ícone. */
  const botaoEnviar = (
    <button
      type="submit"
      // sem JS: não valida o seletor `required` (o texto sozinho vai), e some quando há foto escolhida (I7)
      formNoValidate={!comJs || undefined}
      disabled={!online}
      aria-disabled={bloqueado || undefined}
      // um envio de cada vez: o segundo toque com o primeiro em andamento não manda a mensagem de novo
      onClick={(e) => {
        if (enviando) e.preventDefault();
      }}
      className={
        comJs
          ? 'inline-flex size-12 items-center justify-center rounded-full bg-destaque text-white disabled:opacity-60 aria-disabled:opacity-60'
          : 'min-h-11 rounded-full bg-destaque px-5 font-semibold text-white disabled:opacity-60 aria-disabled:opacity-60 group-has-[#foto-mensagem:valid]:hidden'
      }
    >
      {comJs ? (
        <>
          <IconeEnviar />
          <span className="sr-only">{P.enviar}</span>
        </>
      ) : (
        P.enviar
      )}
    </button>
  );
  return (
    <form
      action={comJs ? acaoComJs : acaoSemJs}
      className={comJs ? 'flex flex-col' : 'group space-y-2'}
      aria-busy={enviando || undefined}
    >
      {comJs ? (
        <>
          <input type="hidden" name="js" value="1" />
          <label htmlFor="texto-mensagem" className="sr-only">
            {P.campo}
          </label>
          {statusDoEnvio}
          {alerta}
          <Foto {...fotoProps} />
          <div className="flex items-end gap-2">
            {!foto && (
              <BotaoMais
                seletorRef={seletorRef}
                escolherComPrevia={escolherComPrevia}
                desabilitado={!online || (enviando && !!foto)}
                descritoPor={descritoPorDaFoto}
              />
            )}
            <div className="flex min-w-0 flex-1 items-end rounded-3xl border border-campo bg-cartao">
              {/* sem `key`: o mesmo textarea a cada resposta (o texto devolvido entra pelo efeito do Texto) */}
              <Texto estado={estado} idErro={daFoto ? undefined : idErro} desabilitado={!online} depois={depois} compacto />
              {!foto && (
                <BotaoCamera
                  escolherComPrevia={escolherComPrevia}
                  desabilitado={!online || (enviando && !!foto)}
                />
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-3">{botaoEnviar}</div>
          </div>
        </>
      ) : (
        <>
          <label htmlFor="texto-mensagem" className="block font-semibold">
            {P.campo}
          </label>
          {/* sem `key`: o mesmo textarea a cada resposta (o texto devolvido entra pelo efeito do Texto) */}
          <Texto estado={estado} idErro={daFoto ? undefined : idErro} desabilitado={!online} depois={depois} compacto={false} />
          <Foto {...fotoProps} />
          {statusDoEnvio}
          {alerta}
          <div className="flex flex-wrap justify-end gap-3">
            {/* CH-D80 (rodada da T8a, I7): sem JS, "Enviar foto" manda o formulário inteiro (texto e foto) à rota da foto — só aparece
            com a foto escolhida (o seletor `required` fica `:valid`), no lugar do "Enviar", que nunca leva arquivo à Server Action */}
            <button
              type="submit"
              formAction={ROTA_DA_FOTO}
              formMethod="post"
              formEncType="multipart/form-data"
              className="hidden min-h-11 items-center rounded-full bg-destaque px-5 font-semibold text-white group-has-[#foto-mensagem:valid]:inline-flex"
            >
              {P.enviarFoto}
            </button>
            {botaoEnviar}
          </div>
        </>
      )}
    </form>
  );
}
