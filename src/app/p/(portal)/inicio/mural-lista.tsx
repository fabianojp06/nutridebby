import Link from 'next/link';
import { ComiAssim } from '@/components/portal/comi-assim';
import { signFileUrl } from '@/lib/signed-url';
import { MSG_DIARIO, ROTULO_RESPOSTA } from '@/modules/portal/diario-constantes';
import { MSG_MURAL, type ItemDoMural, type Mural } from '@/modules/portal/mural-regras';
import { QuandoLocal } from '../../quando-local';
import { ConfirmarNoMural } from './confirmar-no-mural';
import { IconeDoMural } from './icone-do-mural';
import { ConviteOpiniao } from './convite-opiniao';

const B = MSG_MURAL.botoes;
const LINK = 'inline-flex min-h-11 items-center rounded-full border border-borda bg-cartao px-3 text-sm font-semibold text-link';

function Acoes({ item, guia }: { item: ItemDoMural; guia: boolean }) {
  const link = (href: string, texto: string, extra?: string) => (
    <Link href={href} className={LINK}>
      {texto}
      {extra && <span className="sr-only">{` ${extra}`}</span>}
    </Link>
  );
  switch (item.tipo) {
    case 'refeicao':
      return (
        <div data-guia={guia ? 'respostas' : undefined} className="flex flex-col items-stretch gap-2">
          {link(`/p/plano/refeicao/${item.refeicaoId}`, B.verRefeicao)}
          {!item.respondida && <ComiAssim refeicaoId={item.refeicaoId} />}
        </div>
      );
    case 'registro':
    case 'comentario':
      return link('/p/diario', B.verDiario);
    case 'exame':
      return link('/p/exames', B.verExames);
    case 'consulta':
      return (
        <div className="flex flex-col items-stretch gap-2">
          {link(`/p/agenda/${item.consultaId}`, B.verConsulta)}
          {/* sempre montado: depois do refresh (podeConfirmar = false) a confirmação continua na tela e anunciada */}
          <ConfirmarNoMural id={item.consultaId} podeConfirmar={item.podeConfirmar} />
        </div>
      );
    case 'plano':
      return link('/p/plano', B.verPlano);
    case 'conteudo':
      return link(`/p/conteudos/${item.conteudoId}`, B.abrir, item.titulo);
    case 'documentos':
      return link('/p/documentos', B.verDocumentos);
    case 'opiniao':
      return null; // o convite tem as ações dele (ConviteOpiniao)
  }
}

function Corpo({ item, fuso }: { item: ItemDoMural; fuso: string }) {
  switch (item.tipo) {
    case 'registro':
      return (
        <>
          <p className="font-medium">{`${item.refeicao}${item.resposta ? ` · ${ROTULO_RESPOSTA[item.resposta]}` : ''}`}</p>
          {item.texto && <p className="whitespace-pre-line">{item.texto}</p>}
          {item.foto.estado === 'pronta' && (
            // eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 min (CLAUDE.md regra 9)
            <img src={signFileUrl(item.foto.caminho)} alt={`Foto do registro de ${item.refeicao}`} className="max-h-60 rounded-xl" />
          )}
          {item.foto.estado === 'processando' && <p className="text-sm">{MSG_DIARIO.processando}</p>}
          {item.foto.estado === 'falhou' && <p className="text-sm text-erro">{MSG_DIARIO.fotoFalhou}</p>}
        </>
      );
    case 'consulta':
      return <p><QuandoLocal semFuso={item.texto.semFuso} comFuso={item.texto.comFuso} fuso={fuso} /></p>;
    default:
      return <p className="whitespace-pre-line">{item.texto}</p>;
  }
}

/**
 * RNF-191, RN-194, §11.1 (correção da revisão do plano): autor VISÍVEL em todo item — "Você", "Aviso do app" ou o rótulo do
 * comentário dela —, não só o lado ou a cor do balão (que lembraria um chat, R-190). O comentário da nutricionista tem
 * estilo próprio (borda de destaque), diferente do aviso automático.
 */
// wrap-break-word (overflow-wrap, herdado pelo corpo e pelo rótulo do autor): o texto livre — comentário com um link longo
// (RN-194), o diário, o título do conteúdo — quebra dentro do balão e nunca alarga a página a 320 px (RNF-191, CS-193)
// Proposta B: cartão compacto — miniatura, contexto + texto e a ação à direita (que desce quando falta largura, a 360 px)
const BASE = 'flex flex-wrap items-center gap-3 rounded-[22px] border border-borda p-3 wrap-break-word';
const ESTILO = {
  voce: `${BASE} bg-p-clara`,
  consultorio: `${BASE} bg-cartao`,
  nutricionista: `${BASE} border-l-4 border-l-marca bg-cartao`,
} as const;
function Item({ item, fuso, guia, dono }: { item: ItemDoMural; fuso: string; guia: boolean; dono: string }) {
  // Plano 28 (RN-578): o convite da opinião, com "Agora não" (30 dias no aparelho) — componente de cliente, como o da IA Nutri
  if (item.tipo === 'opiniao') return <ConviteOpiniao dono={dono} autor={MSG_MURAL.autor.consultorio} texto={item.texto} />;
  const autor = item.tipo === 'comentario' ? MSG_MURAL.nutricionistaComentou(item.sobre) : MSG_MURAL.autor[item.autor];
  return (
    <li className={ESTILO[item.autor]}>
      <IconeDoMural tipo={item.tipo} />
      <div className="min-w-0 flex-1 basis-40 space-y-1">
        <p className="text-sm text-suave">
          <span className="font-semibold text-texto">{autor}</span>
          {item.hora && ' · '}
          {item.hora && <QuandoLocal semFuso={item.hora.semFuso} comFuso={item.hora.comFuso} fuso={fuso} />}
        </p>
        <Corpo item={item} fuso={fuso} />
      </div>
      <Acoes item={item} guia={guia} />
    </li>
  );
}

/**
 * Plano 16 (§4.3, RN-195): "Dias anteriores" recolhido acima; Hoje em ordem crescente; vazio com o texto da spec.
 * Plano 28 (RN-578): `dono` (o patientId do vínculo) chaveia o "Agora não" do convite da opinião. O convite pode sumir no
 * aparelho: com ele sozinho em Hoje, o texto de vazio continua na tela (Hoje nunca fica em branco).
 */
export function MuralLista({ mural, fuso, dono = '' }: { mural: Mural; fuso: string; dono?: string }) {
  const primeiraRefeicao = mural.hoje.find((i) => i.tipo === 'refeicao')?.chave;
  const soConvite = mural.hoje.length > 0 && mural.hoje.every((i) => i.tipo === 'opiniao');
  return (
    <>
      {mural.anteriores.length > 0 && (
        <details className="rounded-2xl border border-borda bg-cartao p-3">
          <summary className="min-h-11 cursor-pointer font-semibold">{MSG_MURAL.diasAnteriores}</summary>
          {mural.anteriores.map((d) => (
            <section key={d.dia} aria-labelledby={`dia-${d.dia}`} className="mt-3 space-y-2">
              <h3 id={`dia-${d.dia}`} className="text-center text-sm font-semibold text-suave">{d.rotulo}</h3>
              <ol className="space-y-2">
                {d.itens.map((i) => <Item key={i.chave} item={i} fuso={fuso} guia={false} dono={dono} />)}
              </ol>
            </section>
          ))}
        </details>
      )}
      {/* decide pelo dia, não pelo mural todo: com itens só em "Dias anteriores" (toda manhã de quem já usa o app), Hoje
          ainda diz o texto da spec (§4.3) em vez de ficar em branco */}
      {(mural.hoje.length === 0 || soConvite) && <p>{mural.semPlano ? MSG_MURAL.vazio : mural.semRefeicaoHoje ? MSG_MURAL.semRefeicaoHoje : MSG_MURAL.nadaAgora}</p>}
      {/* interface M7: o convite sozinho pode sumir no aparelho ("Agora não"): ele traz a própria lista, que some junto */}
      {soConvite &&
        mural.hoje.map((i) => (i.tipo === 'opiniao' ? <ConviteOpiniao key={i.chave} dono={dono} autor={MSG_MURAL.autor.consultorio} texto={i.texto} lista="Hoje" /> : null))}
      {mural.hoje.length > 0 && !soConvite && (
        <ol aria-label="Hoje" className="space-y-2">
          {mural.hoje.map((i) => <Item key={i.chave} item={i} fuso={fuso} guia={i.chave === primeiraRefeicao} dono={dono} />)}
        </ol>
      )}
    </>
  );
}
