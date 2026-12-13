import { FocarTitulo } from './focar-titulo';
import { MSG_G } from './textos';
import { Voltar } from './voltar';

/** A inicial do nome (para o avatar): primeira letra, em maiúscula; sem nome, "N". */
export const inicialDoNome = (nome: string | null): string => (nome?.trim() ? Array.from(nome.trim())[0].toLocaleUpperCase('pt-BR') : 'N');

/**
 * Layout B (conversa do paciente): o cabeçalho da conversa, no estilo de aplicativo de mensagens — "Voltar" (44 px), o avatar
 * da nutricionista (a inicial, decorativa), o nome e, só quando o dado existe hoje (horário de atendimento ligado, pausa),
 * a situação. Nunca presença nem "digitando" (não há esse dado). O `<h1 id="titulo-da-tela">` continua sendo "Mensagens"
 * (nome da tela e alvo do foco ao abrir, RNF-191), só que fora da vista; o que se vê é o nome da nutricionista.
 */
export function CabecalhoDaConversa({
  titulo,
  nome,
  situacao,
  voltar,
}: {
  titulo: string;
  nome: string;
  situacao: { texto: string; tom: 'ok' | 'aviso' } | null;
  voltar: { href: string; secao: string };
}) {
  return (
    <>
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-borda bg-fundo px-2 py-2 text-texto">
        <Voltar href={voltar.href} rotulo={MSG_G.voltarPara(voltar.secao)} />
        <div aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-destaque font-portal-titulo text-lg font-extrabold text-white">
          {inicialDoNome(nome)}
        </div>
        <div className="min-w-0 leading-tight">
          <h1 id="titulo-da-tela" tabIndex={-1} className="sr-only">
            {titulo}
          </h1>
          <p className="font-portal-titulo text-lg font-bold wrap-break-word">{nome}</p>
          {situacao && <p className={`text-sm font-bold ${situacao.tom === 'ok' ? 'text-ok' : 'text-aviso'}`}>{situacao.texto}</p>}
        </div>
      </header>
      <FocarTitulo />
    </>
  );
}
