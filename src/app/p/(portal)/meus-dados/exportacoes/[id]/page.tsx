import { notFound } from 'next/navigation';
import { requirePaciente } from '@/lib/paciente-session';
import { signFileUrl } from '@/lib/signed-url';
import { formatarQuando } from '@/modules/agenda/fuso';
import { idValido } from '@/modules/pacientes/base';
import { estadoDosMeusDados, MSG_MEUS_DADOS } from '@/modules/portal/meus-dados';
import { classeDoBotao } from '@/components/ui/botao';
import { CARTAO, CORPO } from '@/components/portal/estilos';
import { CabecalhoDetalhe } from '@/components/portal/cabecalho-detalhe';

export const dynamic = 'force-dynamic';

/** US-046 / D16: destino do link do e-mail "Exportação de dados pronta" pedida pelo titular. Download por URL assinada de 5 min. */
export default async function MeusDadosExportacao({ params }: PageProps<'/p/meus-dados/exportacoes/[id]'>) {
  const { id } = await params;
  if (!idValido(id)) notFound();
  const { ctx, tenant } = await requirePaciente(`/p/meus-dados/exportacoes/${id}`);
  const e = await estadoDosMeusDados(ctx, id);
  if (e.estado === 'inexistente') notFound();
  return (
    <>
      <CabecalhoDetalhe titulo="Seus dados" voltar={{ href: '/p/perfil', secao: 'Eu' }} />
      <main className={CORPO}>
        {e.estado === 'pronta' && (
          <div className={CARTAO}>
            <p>{MSG_MEUS_DADOS.pronta(formatarQuando(e.expiraEm, tenant.fuso))}</p>
            <a href={signFileUrl(e.caminho)} className={classeDoBotao()}>
              Baixar arquivo
            </a>
          </div>
        )}
        {e.estado === 'pendente' && <p role="status" className={CARTAO}>{MSG_MEUS_DADOS.preparando}</p>}
        {e.estado === 'expirada' && <p className={CARTAO}>{MSG_MEUS_DADOS.expirada}</p>}
        {e.estado === 'falhou' && <p role="alert" className={CARTAO}>{MSG_MEUS_DADOS.falhou}</p>}
      </main>
    </>
  );
}
