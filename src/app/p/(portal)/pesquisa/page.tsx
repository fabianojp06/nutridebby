import type { Metadata } from 'next';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';
import { CARTAO, CORPO } from '@/components/portal/estilos';
import { Aviso } from '@/components/ui/aviso';
import { BotaoLink } from '@/components/ui/botao';
import { requirePaciente } from '@/lib/paciente-session';
import { nomeDaNutricionista } from '@/modules/agenda/constantes';
import { MSG_NPS, TELA_DA_PESQUISA } from '@/modules/nps/constantes';
import { pesquisaParaResponder } from '@/modules/nps/paciente';
import { PesquisaForm } from './pesquisa-form';

export const dynamic = 'force-dynamic';
// RN-NPS-09: o <title> é fixo (nunca nota nem motivo)
export const metadata: Metadata = { title: MSG_NPS.paciente.tituloDaPagina };

const M = MSG_NPS.paciente;
const VOLTAR = { href: '/p/inicio', secao: M.voltar };
/** O retorno das ações (`?ok=`), de uma lista fechada: nunca o texto da URL. */
const RETORNOS = { respondida: M.obrigado, dispensada: M.dispensada } as const;

/**
 * PD-135 (RN-NPS-05 a RN-NPS-08, §7.1 da spec): a pesquisa de satisfação no app — tela de detalhe de Hoje ("Voltar para
 * Hoje"), aberta pelo cartão de Hoje, pelo push e pelo link do e-mail. Com a pesquisa aberta, a pergunta (com o nome da
 * nutricionista ou do consultório), as notas de 0 a 10, o motivo e "Enviar"/"Agora não"; depois da ação, o retorno; sem
 * pesquisa aberta (respondida, dispensada, vencida), o aviso. Lê só id e prazo (sem `auditRead`: nenhuma nota nem motivo
 * volta à tela).
 */
export default async function PesquisaDeSatisfacao({ searchParams }: PageProps<'/p/pesquisa'>) {
  const { ctx, tenant } = await requirePaciente(TELA_DA_PESQUISA);
  const [aberta, busca] = await Promise.all([pesquisaParaResponder(ctx), searchParams]);
  const ok = typeof busca.ok === 'string' && Object.hasOwn(RETORNOS, busca.ok) ? RETORNOS[busca.ok as keyof typeof RETORNOS] : null;
  return (
    <>
      <CabecalhoDetalhe titulo={M.tituloDaPagina} voltar={VOLTAR} />
      <main className={CORPO}>
        {ok ? (
          <>
            <Aviso tipo="ok">{ok}</Aviso>
            <BotaoLink href="/p/inicio" variante="secundario">
              {M.voltar}
            </BotaoLink>
          </>
        ) : aberta ? (
          <div className={CARTAO}>
            <PesquisaForm envioId={aberta.id} pergunta={M.pergunta(nomeDaNutricionista(tenant))} />
          </div>
        ) : (
          <p className={CARTAO}>{M.nenhuma}</p>
        )}
      </main>
    </>
  );
}
