import { cadastroDoPaciente, MSG_CADASTRO } from '@/modules/pacientes/cadastro';
import { MSG_RECEPCAO } from '@/modules/plataforma/equipe-textos';
import { atualizarPacienteAction } from '../../pacientes/actions';
import { PacienteForm } from '../../pacientes/paciente-form';
import { valoresDoPaciente } from '../../pacientes/valores';
import { CabecalhoDoCadastro } from './cabecalho-do-cadastro';
import { carregarCadastro } from './carregar';

export const dynamic = 'force-dynamic';

/**
 * Plano 26 (RN-515, RE-D23, §7.3): o cadastro do paciente pela recepção — o formulário do Perfil do Plano 18 sem etiquetas,
 * WhatsApp, peso no app, IA, observação e identidade de gênero; o e-mail só para leitura ("Para corrigir o e-mail, peça à
 * nutricionista."); o acesso ao app como texto ("A nutricionista envia o convite do app."). Lê o cadastro pela projeção dela,
 * com a leitura auditada de "Cadastro do paciente" (a única que a recepção grava, R-482).
 */
export default async function CadastroPage({ params }: PageProps<'/painel/cadastro/[id]'>) {
  const { id } = await params;
  const { ctx, paciente } = await carregarCadastro(id);
  const cadastro = await cadastroDoPaciente(ctx, paciente.id);
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <CabecalhoDoCadastro id={paciente.id} aba="cadastro" />
      <div className="max-w-xl space-y-8">
        <PacienteForm
          acao={atualizarPacienteAction.bind(null, paciente.id)}
          inicial={valoresDoPaciente(paciente, cadastro)}
          botao="Salvar cadastro"
          recepcao={{ emailSomenteLeitura: true, dicaDoEmail: MSG_RECEPCAO.emailSoNutri }}
        />
        <section aria-labelledby="acesso-titulo" className="space-y-2">
          <h2 id="acesso-titulo" className="text-lg font-semibold">{MSG_CADASTRO.secoes.acessoAoApp}</h2>
          <p>{MSG_RECEPCAO.cadastro.acessoAoApp}</p>
        </section>
      </div>
    </main>
  );
}
