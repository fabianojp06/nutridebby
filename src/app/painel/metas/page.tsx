import Link from 'next/link';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { Aviso } from '@/components/ui/aviso';
import { Botao, BotaoLink } from '@/components/ui/botao';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_METAS, ROTULO_CATEGORIA } from '@/modules/metas/constantes';
import { listarModelosMeta } from '@/modules/metas/modelos';
import { arquivarModeloMetaAction, incluirSugestoesAction } from './actions';

export const dynamic = 'force-dynamic';

const M = MSG_METAS.modelos;

/** Spec §4.1 e §6.2 (US-527, RN-545): a biblioteca de metas do consultório e "Incluir sugestões". */
export default async function ModelosDeMetasPage({ searchParams }: PageProps<'/painel/metas'>) {
  const { ctx } = await requireNutri('/painel/metas');
  const { ok } = await searchParams;
  const { modelos, podeIncluirSugestoes } = await listarModelosMeta(ctx);
  const sucesso = ok === 'salvo' ? M.salvo : ok === 'arquivado' ? M.arquivado : null;
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      {sucesso && <Aviso tipo="ok">{sucesso}</Aviso>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-titulo text-2xl font-semibold">{M.titulo}</h1>
        <div className="flex flex-wrap gap-3">
          {podeIncluirSugestoes && (
            <form action={incluirSugestoesAction}>
              <Botao type="submit" variante="secundario" data-guia="metas-incluir-sugestoes">{M.incluirSugestoes}</Botao>
            </form>
          )}
          <BotaoLink href="/painel/metas/novo" data-guia="metas-novo">{M.novo}</BotaoLink>
        </div>
      </div>
      <p className="text-suave">{M.dica}</p>
      {modelos.length === 0 ? (
        <p className="text-suave">{podeIncluirSugestoes ? M.vazio : M.vazioSemSugestoes}</p>
      ) : (
        <ul className="divide-y divide-linha">
          {modelos.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span className="wrap-break-word">{m.titulo}</span>
                <span className="text-suave">{ROTULO_CATEGORIA[m.categoria]}</span>
              </span>
              <span className="flex gap-4">
                <Link href={`/painel/metas/${m.id}`} className="inline-flex min-h-11 items-center text-link underline" aria-label={`Editar o modelo ${m.titulo}`}>Editar</Link>
                <form action={arquivarModeloMetaAction.bind(null, m.id)}>
                  <ConfirmarBotao mensagem={M.confirmarArquivar} rotulo={`Arquivar o modelo ${m.titulo}`} className="inline-flex min-h-11 items-center text-link underline">
                    Arquivar
                  </ConfirmarBotao>
                </form>
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
