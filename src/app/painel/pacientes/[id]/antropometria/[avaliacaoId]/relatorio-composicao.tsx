import type { TenantContext } from '@/db/tenant';
import { estadoDoRelatorioDeComposicao, type EstadoDoRelatorio } from '@/modules/pacientes/relatorio-composicao-pedido';
import { MSG_RELATORIO } from '@/modules/pacientes/relatorio-composicao-regras';
import { BotaoLink } from '@/components/ui/botao';
import { Carregando } from '@/components/ui/carregando';
import { gerarRelatorioAction } from './actions';
import { AtualizarRelatorio } from './atualizar-relatorio';
import { FormularioRelatorio } from './formulario-relatorio';

/**
 * O que a seção mostra, por estado do job: "Gerando…" (com a atualização automática), "Baixar PDF" (rota que audita e
 * redireciona para a URL assinada) e "tente de novo". Puro: recebe o estado pronto (testado com renderToStaticMarkup).
 */
export function BlocoDoRelatorio({ patientId, avaliacaoId, estado, opcaoDeGordura, bloqueado }: { patientId: string; avaliacaoId: string; estado: EstadoDoRelatorio; opcaoDeGordura: boolean; bloqueado: boolean }) {
  return (
    <section aria-labelledby="avaliacao-relatorio" className="space-y-3">
      <h3 id="avaliacao-relatorio" className="font-semibold">
        {MSG_RELATORIO.secao}
      </h3>
      <p className="text-sm text-suave">{MSG_RELATORIO.explicacao}</p>
      {estado === 'gerando' && (
        <p role="status" className="inline-flex items-center gap-2 text-suave">
          <Carregando />
          {MSG_RELATORIO.gerando}
          <AtualizarRelatorio patientId={patientId} avaliacaoId={avaliacaoId} />
        </p>
      )}
      {estado === 'pronto' && (
        <div className="space-y-1">
          <BotaoLink href={`/api/painel/pacientes/${patientId}/avaliacoes/${avaliacaoId}/relatorio-composicao`} variante="secundario" prefetch={false}>
            {MSG_RELATORIO.baixar}
          </BotaoLink>
          <p className="text-sm text-suave">{MSG_RELATORIO.validade}</p>
        </div>
      )}
      {estado === 'falhou' && (
        <p role="alert" className="text-erro">
          {MSG_RELATORIO.falhou}
        </p>
      )}
      {bloqueado ? (
        <p className="text-suave">{MSG_RELATORIO.bloqueado}</p>
      ) : (
        <FormularioRelatorio
          acao={gerarRelatorioAction.bind(null, patientId, avaliacaoId)}
          opcaoDeGordura={opcaoDeGordura}
          gerando={estado === 'gerando'}
          rotuloDoBotao={estado === 'pronto' || estado === 'falhou' ? MSG_RELATORIO.gerarDeNovo : MSG_RELATORIO.gerar}
        />
      )}
    </section>
  );
}

/**
 * O estado vem do job (pg-boss) e a PÁGINA o lê (`await`), passando o resultado ao bloco síncrono. Se não der para ler (ou
 * demorar mais de 1,5 s), a seção aparece sem ele: nunca derruba nem segura a página da avaliação.
 */
export async function lerEstadoDoRelatorio(ctx: TenantContext, patientId: string, avaliacaoId: string): Promise<EstadoDoRelatorio> {
  const limite = new Promise<EstadoDoRelatorio>((resolve) => setTimeout(() => resolve('nenhum'), 1500).unref?.());
  const lido = estadoDoRelatorioDeComposicao(ctx, patientId, avaliacaoId).then((e) => e.estado, () => 'nenhum' as const);
  return Promise.race([lido, limite]);
}
