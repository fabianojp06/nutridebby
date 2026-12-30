import { withTenant } from '@/db/tenant';
import { requireEquipe } from '@/lib/tenant-session';
import Link from 'next/link';
import { mensagemDoLimite, pacientesAtivos } from '@/modules/planos/limite';
import { limiteDePacientes } from '@/modules/planos/recursos';
import { provedorDoApp, situacaoDoWhatsapp } from '@/modules/notificacoes/whatsapp/conexao';
import { MSG_RECEPCAO } from '@/modules/plataforma/equipe-textos';
import { criarPacienteAction } from '../actions';
import { PacienteForm } from '../paciente-form';
import { avisoDoConviteWhatsapp, VALORES_VAZIOS } from '../valores';

export const dynamic = 'force-dynamic';

/**
 * Plano 18 (§8.4): o mesmo formulário em seções do Perfil, sem Acesso ao app (o convite sai ao salvar) e sem Etiquetas.
 * Plano 26 (RN-508, RN-513): a recepção também cadastra, na variante dela — sem identidade de gênero, observação,
 * autorização do WhatsApp nem "Convite também por WhatsApp" — e sem ler a conexão do WhatsApp; o paciente nasce sem convite
 * (a nutricionista o envia, RE-D37).
 */
export default async function NovoPacientePage() {
  const { ctx, tenant, papel } = await requireEquipe('/painel/pacientes/novo');
  // E1-04: Essencial com o limite atingido — o aviso no lugar do formulário (o gatilho do banco é a defesa)
  const limite = limiteDePacientes(tenant);
  if (limite !== null && (await withTenant(ctx, (tx) => pacientesAtivos(tx, ctx.tenantId))) >= limite) {
    return (
      <main className="mx-auto max-w-xl space-y-4 p-6">
        <h1 className="font-titulo text-2xl font-semibold">Novo paciente</h1>
        <div role="status" className="space-y-2 rounded-xl border border-campo bg-cartao p-4">
          <p>{mensagemDoLimite(papel)}</p>
          {papel === 'recepcao' ? null : (
            <p>
              <Link href="/painel/configuracoes/plano" className="underline">
                Ver o plano do consultório
              </Link>
            </p>
          )}
        </div>
      </main>
    );
  }
  if (papel === 'recepcao') {
    return (
      <>
        <main className="mx-auto max-w-xl space-y-4 p-6">
          <h1 className="font-titulo text-2xl font-semibold">Novo paciente</h1>
          <PacienteForm acao={criarPacienteAction} inicial={VALORES_VAZIOS} botao="Cadastrar paciente" recepcao={{ emailSomenteLeitura: false, dicaDoEmail: MSG_RECEPCAO.emailSoNutri }} />
        </main>
      </>
    );
  }
  // US-010 (rodada 1): a opção continua valendo; o aviso diz quando o convite iria só por e-mail
  const aviso = avisoDoConviteWhatsapp(await situacaoDoWhatsapp(ctx, provedorDoApp() !== null));
  return (
    <>
      <main className="mx-auto max-w-xl space-y-4 p-6">
        <h1 className="font-titulo text-2xl font-semibold">Novo paciente</h1>
        <PacienteForm acao={criarPacienteAction} inicial={VALORES_VAZIOS} botao="Cadastrar paciente" conviteWhatsapp={{ aviso }} />
      </main>
    </>
  );
}
