import Link from 'next/link';
import type { ReactNode } from 'react';
import { FocoNaAncora } from '@/components/foco-na-ancora';
import { MensagemComFoco } from '@/components/mensagem-com-foco';
import { Botao, classeDoBotao } from '@/components/ui/botao';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_FORMULARIOS } from '@/modules/formularios/constantes';
import { listarFormularios, type LinhaDeFormulario } from '@/modules/formularios/formularios';
import { pedirFormularioAction } from './actions';
import { AtualizarFormulario } from './atualizar-formulario';
import { ancoraDaLinha, marcadorDaUrl } from './url';

export const dynamic = 'force-dynamic';

const M = MSG_FORMULARIOS;

/**
 * Plano 29 (US-603, US-604, US-605, RN-622 a RN-627, spec §4.1 e §7): "Formulários para imprimir" — fichas em branco com a
 * marca do consultório, sem nenhum dado de paciente. Uma seção (h2) por tipo — o questionário pré-consulta só com o Plano 27
 * (`questionario` nulo: a seção não aparece) — e uma linha por formulário, com `id="modelo-{id}"`/`id="avaliacao-fisica"` e
 * `tabIndex={-1}` (a âncora do "Imprimir em branco" e da volta do "Gerar PDF" leva o foco a ela; `FocoNaAncora` remonta a
 * cada `?envio=`). Cada linha: o nome, a situação numa região `role="status"` própria e a ação do estado. `?modelo=` que não
 * está na lista (arquivado, sugestão da IA não aprovada, outro consultório, lixo) → `MSG_FORMULARIOS.indisponivel` na região
 * do topo, que recebe o foco. Sem paciente: sem auditRead.
 */
export default async function FormulariosPage({ searchParams }: PageProps<'/painel/configuracoes/formularios'>) {
  const { ctx } = await requireNutri('/painel/configuracoes/formularios');
  const sp = await searchParams;
  const { anamnese, avaliacaoFisica, questionario } = await listarFormularios(ctx);
  const marcador = marcadorDaUrl(sp.envio);
  const pedido = typeof sp.modelo === 'string' ? sp.modelo : null;
  const indisponivel = pedido !== null && !anamnese.some((l) => l.modeloId === pedido) && !(questionario ?? []).some((l) => l.modeloId === pedido);
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
      <FocoNaAncora key={marcador} />
      <h1 className="font-titulo text-2xl font-semibold">{M.titulo}</h1>
      <p className="max-w-prose text-suave">{M.intro}</p>
      <MensagemComFoco texto={indisponivel ? M.indisponivel : ''} tipo="erro" marcador={`${pedido ?? ''}${marcador}`} />
      <Secao id="secao-anamnese" titulo={M.secoes.anamnese} data-guia="formularios-anamnese">
        {anamnese.length === 0 ? (
          <p className="flex flex-wrap items-center gap-3">
            <span>{M.semModelo.texto}</span>
            <Link href="/painel/anamnese/modelos/novo" className="inline-flex min-h-11 items-center text-link underline">
              {M.semModelo.link}
            </Link>
          </p>
        ) : (
          <ul className="space-y-3">
            {anamnese.map((l) => (
              <Linha key={l.modeloId} l={l} />
            ))}
          </ul>
        )}
      </Secao>
      <Secao id="secao-avaliacao-fisica" titulo={M.secoes.avaliacaoFisica} data-guia="formularios-avaliacao">
        <ul className="space-y-3">
          <Linha l={avaliacaoFisica} />
        </ul>
      </Secao>
      {questionario && (
        <Secao id="secao-questionario" titulo={M.secoes.questionario}>
          <ul className="space-y-3">
            {questionario.map((l) => (
              <Linha key={l.modeloId} l={l} />
            ))}
          </ul>
        </Secao>
      )}
    </main>
  );
}

function Secao({ id, titulo, children, ...resto }: { id: string; titulo: string; children: ReactNode; 'data-guia'?: string }) {
  return (
    <section aria-labelledby={id} data-guia={resto['data-guia']} className="space-y-3">
      <h2 id={id} className="font-titulo text-xl font-semibold">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

/** "Gerar PDF" (nunca) e "Tentar de novo" (falhou, sem_cota): o mesmo pedido, num formulário POST que funciona sem JS. */
function Pedir({ l, acao }: { l: LinhaDeFormulario; acao: string }) {
  return (
    <form action={pedirFormularioAction}>
      <input type="hidden" name="tipo" value={l.tipo} />
      {l.modeloId && <input type="hidden" name="modelo" value={l.modeloId} />}
      <Botao type="submit" variante="secundario" aria-label={M.nomeAcessivel(acao, l.nome)}>
        {acao}
      </Botao>
    </form>
  );
}

function Linha({ l }: { l: LinhaDeFormulario }) {
  let situacao: ReactNode = null;
  let acao: ReactNode = null;
  if (l.status === 'nunca' || !l.formularioId) acao = <Pedir l={l} acao={M.acoes.gerar} />;
  else if (l.status === 'pendente') situacao = <AtualizarFormulario formularioId={l.formularioId} linha={l.nome} />;
  else if (l.status === 'pronto') {
    situacao = M.estados.pronto;
    // <a> e não <Link>: a rota responde com o 302 para a URL assinada (o download), não com uma página
    acao = (
      <a href={`/api/painel/formularios/${l.formularioId}/pdf`} aria-label={M.nomeAcessivel(M.acoes.baixar, l.nome)} className={classeDoBotao()}>
        {M.acoes.baixar}
      </a>
    );
  } else {
    situacao = l.status === 'sem_cota' ? M.cota : M.estados.falhou;
    acao = <Pedir l={l} acao={M.acoes.tentar} />;
  }
  const falha = l.status === 'falhou' || l.status === 'sem_cota';
  return (
    <li id={ancoraDaLinha(l.modeloId)} tabIndex={-1} className="flex flex-wrap items-center gap-3 rounded-3xl border border-borda bg-cartao p-4">
      <span className="min-w-0 flex-1 basis-56 break-words font-semibold">{l.nome}</span>
      <div role="status" className={`min-w-0 basis-56 break-words ${falha ? 'text-erro' : 'text-suave'}`}>
        {situacao}
      </div>
      {acao}
    </li>
  );
}
