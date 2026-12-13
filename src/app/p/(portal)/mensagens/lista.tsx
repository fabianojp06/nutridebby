import type { ReactNode } from 'react';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { MSG_MENSAGENS, MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';
import type { MensagemNaTela } from '@/modules/mensagens/conversa';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { IconeImagem, IconeRecado } from './icones';
import { Socorro } from './socorro';
import { EstadoDaMinhaNoPortal } from './visto';

const P = MSG_PORTAL_MENSAGENS;
const C = MSG_MENSAGENS.conversa;

/** 'AAAA-MM-DD' do dia anterior (calendário puro). */
function diaAnterior(data: string): string {
  const [a, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d - 1)).toISOString().slice(0, 10);
}
/** O separador do dia: "Hoje", "Ontem" ou "dd/mm/aaaa", no fuso do consultório. */
const rotuloDoDia = (dia: string, hoje: string) => (dia === hoje ? C.hoje : dia === diaAnterior(hoje) ? C.ontem : formatarData(dia));
/** "1,2 MB" / "350 KB" (só para mostrar). */
const tamanho = (bytes: number | null) =>
  !bytes ? '' : bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * O que aparece do anexo, como um cartão dentro do balão: a foto do paciente (o envio é da T8b) e o arquivo da nutricionista —
 * pronto, com "Abrir" (T8a, RN-454): um `<a>` comum para a rota que audita a leitura e redireciona para a URL assinada (5 min)
 * no clique; nunca a URL assinada no HTML (nem no cache do app), nunca prefetch, e por isso nunca a miniatura da imagem
 * (cada exibição seria uma leitura auditada). Nas próprias mensagens (balão de cor da marca) o texto é branco.
 */
function Anexo({ m }: { m: MensagemNaTela }) {
  const a = m.anexo!;
  const cor = m.minha ? 'text-white' : 'text-texto';
  const link = m.minha ? 'text-white' : 'text-link';
  const abrir = (
    <a href={`/api/p/mensagens/anexos/${m.id}`} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center font-semibold underline ${link}`}>
      {C.abrirAnexo}
      <span className="sr-only"> ({MSG_MENSAGENS.duvida.abreEmNovaAba})</span>
    </a>
  );
  const cartao = `flex flex-wrap items-center gap-x-3 rounded-xl px-3 py-1 text-sm ${m.minha ? 'bg-white/15' : 'bg-p-clara'} ${cor}`;
  if (m.minha) {
    if (a.status === 'processando') return <p className={`${cartao} min-h-11`}>{P.enviandoFoto}</p>;
    if (a.status === 'falhou') return <p className={`${cartao} min-h-11 font-semibold`}>{P.fotoFalhou}</p>;
    if (a.status !== 'pronto') return null;
    // T8b: a própria foto, já convertida (sem metadados), também abre pela rota que audita a leitura
    return (
      <p className={cartao}>
        <IconeImagem />
        <span>{P.foto}</span>
        {abrir}
      </p>
    );
  }
  if (a.status === 'processando') return <p className={`${cartao} min-h-11`}>{C.imagemProcessando}</p>;
  if (a.status === 'falhou') return <p className="min-h-11 rounded-xl bg-erro-fundo px-3 py-2 text-sm text-erro">{C.imagemFalhou}</p>;
  if (a.status !== 'pronto') return null;
  return (
    <p className={cartao}>
      <IconeImagem />
      <span className="wrap-anywhere">{a.tipo === 'pdf' ? C.arquivoPdf(a.nome, tamanho(a.bytes)) : MSG_MENSAGENS.caixa.tipos.imagem}</span>
      {abrir}
    </p>
  );
}

/** Mensagens seguidas do mesmo autor (no mesmo dia) formam um bloco: o autor uma vez, no começo. O recado é um bloco só. */
const chaveDoBloco = (m: MensagemNaTela) => (m.recado ? `recado:${m.id}` : m.minha ? 'eu' : `nutri:${m.autorNome}:${m.autorCrn}`);

/** RN-471: "Você"; o carimbo "{nome} · Nutricionista · {CRN}" da linha; o recado com "Recado do consultório · {nome} · Nutricionista · {CRN}". */
function autorDo(m: MensagemNaTela): string {
  if (m.minha) return P.voce;
  if (!m.autorNome || !m.autorCrn) return '';
  return m.recado ? P.carimboRecado(m.autorNome, m.autorCrn) : P.carimbo(m.autorNome, m.autorCrn);
}

/**
 * O canto reto no encontro do grupo (desenho B): com mensagem do mesmo autor antes, o canto de cima do lado do autor fica
 * reto; com mensagem depois, o de baixo. `rounded-md` = 6 px; o resto, `rounded-[20px]`.
 */
function cantos(minha: boolean, comAntes: boolean, comDepois: boolean): string {
  const topo = comAntes ? (minha ? 'rounded-tr-md' : 'rounded-tl-md') : '';
  const base = comDepois ? (minha ? 'rounded-br-md' : 'rounded-bl-md') : '';
  return `rounded-[20px] ${topo} ${base}`;
}

/**
 * US-443 + layout B (§6.2, §7.3, RN-471): as mensagens no estilo de aplicativo de mensagens — a marca do dia ("Hoje", "Ontem"
 * ou a data, no fuso do consultório), as do paciente à direita (cor da marca) e as da nutricionista à esquerda, agrupadas por
 * autor: o carimbo gravado na linha no começo do bloco (nunca "CRN " antes do CRN, que já vem com o prefixo), o avatar só na
 * última do grupo, a hora (`<time datetime>`) e "Enviada"/"Visto HH:MM" em cada própria, o recado num cartão em destaque e,
 * logo abaixo da mensagem de risco, o socorro (RN-449). Texto como texto (RNF-444). Cada mensagem recebe o foco
 * (`tabIndex=-1`) depois de "Mostrar novas mensagens", com a margem de rolagem do cabeçalho e do rodapé `sticky`.
 */
export function ListaDoPortal({
  mensagens,
  fuso,
  inicial,
  vistoHora,
  vistoNoId,
}: {
  mensagens: MensagemNaTela[];
  fuso: string;
  /** A inicial do nome da nutricionista, no avatar. */
  inicial: string;
  /** A hora do "Visto" (no fuso do consultório) e a mensagem a que ela vale (a última lida do render). */
  vistoHora: string | null;
  vistoNoId: string | null;
}) {
  const hoje = hojeNoFuso(fuso);
  const itens: ReactNode[] = [];
  mensagens.forEach((m, i) => {
    const p = partesNoFuso(m.criadaEm, fuso);
    const ant = mensagens[i - 1];
    const prox = mensagens[i + 1];
    const diaAnt = ant ? partesNoFuso(ant.criadaEm, fuso).data : null;
    const diaProx = prox ? partesNoFuso(prox.criadaEm, fuso).data : null;
    const inicio = !ant || p.data !== diaAnt || chaveDoBloco(ant) !== chaveDoBloco(m);
    const fim = !prox || p.data !== diaProx || chaveDoBloco(prox) !== chaveDoBloco(m);
    const autor = autorDo(m);
    const bolha = m.recado
      ? 'w-full rounded-2xl border-2 border-marca bg-cartao text-texto'
      : `max-w-[80%] ${cantos(m.minha, !inicio, !fim)} ${m.minha ? 'bg-destaque text-white' : 'border border-borda bg-cartao text-texto'}`;
    itens.push(
      <li
        key={m.id}
        data-mensagem={m.id}
        data-recado={m.recado ? '' : undefined}
        tabIndex={-1}
        className={`flex scroll-mt-24 scroll-mb-(--rodape) flex-col gap-1 ${m.minha ? 'items-end' : 'items-stretch'} ${inicio ? 'mt-3' : 'mt-0.5'}`}
      >
        {p.data !== diaAnt && (
          <p className="w-full py-2 text-center">
            <span className="rounded-full bg-p-clara px-3 py-1 text-sm font-semibold text-texto">{rotuloDoDia(p.data, hoje)}</span>
          </p>
        )}
        {inicio && autor && !m.recado && <p className={`text-sm font-semibold ${m.minha ? 'sr-only' : 'pl-10 text-suave'}`}>{autor}</p>}
        <div className={`flex items-end gap-2 ${m.minha ? 'justify-end' : ''}`}>
          {!m.minha && !m.recado && (
            // o avatar só na última do grupo; nas outras, o espaço dele (o balão fica alinhado)
            <span aria-hidden="true" className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${fim ? 'bg-destaque text-white' : ''}`}>
              {fim ? inicial : ''}
            </span>
          )}
          <div className={`space-y-1 px-3.5 py-2.5 ${bolha}`}>
            {m.recado && autor && (
              <p className="flex items-start gap-2 text-sm font-semibold text-link">
                <IconeRecado />
                <span className="wrap-anywhere">{autor}</span>
              </p>
            )}
            {m.texto !== null && <p className="wrap-break-word whitespace-pre-line">{m.texto}</p>}
            {m.anexo && <Anexo m={m} />}
            <p className={`flex flex-wrap items-center justify-end gap-x-3 text-sm ${m.minha ? 'text-white' : 'text-suave'}`}>
              <time dateTime={m.criadaEm.toISOString()}>{p.hora}</time>
              {m.minha && <EstadoDaMinhaNoPortal id={m.id} vistoHora={vistoHora} vistoNoId={vistoNoId} />}
            </p>
          </div>
        </div>
        {m.minha && m.risco && <Socorro risco={m.risco} />}
      </li>,
    );
  });
  return (
    <ul aria-label={P.titulo} className="flex flex-col">
      {itens}
    </ul>
  );
}
