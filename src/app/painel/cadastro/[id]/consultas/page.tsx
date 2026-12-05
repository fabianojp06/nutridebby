import { consultasDoPaciente } from '@/modules/agenda/consultas';
import { MSG_RECEPCAO } from '@/modules/plataforma/equipe-textos';
import { ItemConsulta } from '../../../agenda/item-consulta';
import { CabecalhoDoCadastro } from '../cabecalho-do-cadastro';
import { carregarCadastro } from '../carregar';

export const dynamic = 'force-dynamic';

/**
 * Plano 26 (RN-515): a aba "Consultas" do cadastro da recepção — as consultas do paciente, como a lista da agenda filtrada,
 * sem leitura auditada (D10) e sem nada do prontuário: cada item leva à consulta na agenda (nunca ao prontuário).
 */
export default async function ConsultasDoCadastroPage({ params }: PageProps<'/painel/cadastro/[id]/consultas'>) {
  const { id } = await params;
  const { ctx, tenant, paciente } = await carregarCadastro(id);
  const lista = await consultasDoPaciente(ctx, paciente.id);
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <CabecalhoDoCadastro id={paciente.id} aba="consultas" />
      {lista.length === 0 ? (
        <p>{MSG_RECEPCAO.cadastro.semConsultas}</p>
      ) : (
        <ul className="max-w-2xl space-y-2" aria-label="Consultas do paciente">
          {lista.map((c) => <ItemConsulta key={c.id} c={c} fuso={tenant.fuso} dentroDeBloqueio={false} comData />)}
        </ul>
      )}
    </main>
  );
}
