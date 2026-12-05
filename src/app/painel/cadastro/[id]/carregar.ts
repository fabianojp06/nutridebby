import 'server-only';
import { cache } from 'react';
import { notFound, redirect } from 'next/navigation';
import { requireEquipe } from '@/lib/tenant-session';
import { buscarPacienteDaRecepcao } from '@/modules/pacientes/pacientes';

/**
 * Plano 26 (RN-515, RE-D23): o paciente do cadastro da recepção, lido uma vez por requisição pelo `cache` do React (a
 * página e o cabeçalho). A nutricionista que abre `/painel/cadastro/{id}` vai ao Perfil do prontuário; paciente que a RLS
 * da recepção esconde (bloqueado, anonimizado), de outro consultório ou id malformado → 404, nunca "bloqueado" (RE-D40).
 */
export const carregarCadastro = cache(async (id: string) => {
  const acesso = await requireEquipe(`/painel/cadastro/${id}`);
  if (acesso.papel === 'nutri') redirect(`/painel/pacientes/${id}/perfil`);
  const ctx = { ...acesso.ctx, role: 'recepcao' as const };
  const paciente = await buscarPacienteDaRecepcao(ctx, id);
  if (!paciente) notFound();
  return { ...acesso, ctx, paciente };
});
