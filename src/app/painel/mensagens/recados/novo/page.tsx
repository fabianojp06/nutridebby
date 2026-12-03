import type { Metadata } from 'next';
import Link from 'next/link';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_RECADOS } from '@/modules/mensagens/constantes';
import { listarEtiquetas } from '@/modules/pacientes/etiquetas';
import { ComLinkDoPerfil } from '../../[patientId]/link-do-perfil';
import { RecadoForm } from '../recado-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: MSG_RECADOS.novo.titulo };

/**
 * US-448 (§6.2 "Novo recado", §7 item 4): o formulário em dois passos ("Revisar" é a confirmação). As etiquetas do
 * consultório para o filtro; sem o carimbo (nome profissional e CRN, RN-475), o texto com o link ao Perfil no lugar do
 * formulário. Sem as abas (só na caixa, na fila e em Recados).
 */
export default async function NovoRecado() {
  const { ctx, tenant } = await requireNutri('/painel/mensagens/recados');
  const etiquetas = await listarEtiquetas(ctx);
  const carimbo = tenant.nomeProfissional && tenant.crn ? { nome: tenant.nomeProfissional, crn: tenant.crn } : null;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 p-4 md:p-6">
      <p>
        <Link href="/painel/mensagens/recados" prefetch={false} className="inline-flex min-h-11 items-center text-link underline">
          {MSG_RECADOS.titulo}
        </Link>
      </p>
      <h1 className="font-titulo text-2xl font-semibold">{MSG_RECADOS.novo.titulo}</h1>
      {carimbo ? (
        <RecadoForm etiquetas={etiquetas.map((e) => ({ id: e.id, nome: e.nome }))} carimbo={carimbo} />
      ) : (
        <p>
          <ComLinkDoPerfil texto={MSG_RECADOS.erros.semCarimbo} />
        </p>
      )}
    </main>
  );
}
