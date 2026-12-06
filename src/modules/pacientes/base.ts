import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@/db/client';
import { patients, type PatientRow } from '@/db/schema';
import type { CampoDoCadastro } from './cadastro';

export const MSG_BLOQUEADO = 'Paciente bloqueado por pedido de exclusão: o prontuário é só para consulta.';
export const MSG_CADASTRO_INCOMPLETO = 'Complete a data de nascimento e o sexo do paciente no cadastro.';

export type ErrosPaciente = Partial<
  Record<'nome' | 'dataNascimento' | 'sexo' | 'email' | 'telefone' | 'whatsappAutorizado' | 'enviarConviteWhatsapp' | CampoDoCadastro | 'geral', string>
>;

/**
 * Erros de validação do cadastro, um por campo (mensagens da spec, nunca com o valor digitado). Fica aqui, e não em
 * `pacientes.ts`, porque `cadastro.ts` (que `pacientes.ts` importa) estende a classe (`CpfRepetidoError`).
 */
export class PacienteError extends Error {
  override name = 'PacienteError';
  constructor(readonly erros: ErrosPaciente) {
    super('Dados do paciente inválidos');
  }
}

export class PacienteNaoEncontradoError extends Error {
  override name = 'PacienteNaoEncontradoError';
  constructor() {
    super('Paciente não encontrado');
  }
}

export class PacienteBloqueadoError extends Error {
  override name = 'PacienteBloqueadoError';
  constructor() {
    super(MSG_BLOQUEADO);
  }
}

/** O id costuma vir da URL; sem isto, o cast para uuid no Postgres vira erro 500 (M6/G5 do Plano 02). */
export const idValido = (id: unknown): id is string => typeof id === 'string' && z.guid().safeParse(id).success;

/**
 * Paciente travado (FOR UPDATE) antes de qualquer escrita no prontuário. Chamar dentro de withTenant:
 * a RLS já esconde paciente de outro tenant (→ não encontrado). Bloqueado ou anonimizado é só leitura
 * (US-018 "mantido … só para consulta da nutricionista"). Arquivado continua editável.
 */
export async function carregarPacienteParaEscrita(tx: Tx, patientId: string): Promise<PatientRow> {
  if (!idValido(patientId)) throw new PacienteNaoEncontradoError();
  const [p] = await tx.select().from(patients).where(eq(patients.id, patientId)).for('update'); // nutri: a recepção tem a projeção própria (RNF-484 h)
  if (!p) throw new PacienteNaoEncontradoError();
  if (p.status === 'bloqueado' || p.anonimizadoEm) throw new PacienteBloqueadoError();
  return p;
}

/**
 * Plano 26 (RE-D40, RNF-484 h): o mesmo travamento para a sessão da recepção, por colunas — nunca a linha inteira, que traz
 * `ia_*` e `peso_oculto_no_app_em`. Falha fechada: o paciente que a RLS dela esconde (bloqueado, anonimizado) não vem, e a
 * resposta é "não encontrado" (nunca "bloqueado", que diria à recepção o que ela não vê).
 */
export type PacienteTravadoDaRecepcao = Pick<PatientRow, 'id' | 'email' | 'userId' | 'status'>;
export async function carregarPacienteDaRecepcaoParaEscrita(tx: Tx, patientId: string): Promise<PacienteTravadoDaRecepcao> {
  if (!idValido(patientId)) throw new PacienteNaoEncontradoError();
  const [p] = await tx
    .select({ id: patients.id, email: patients.email, userId: patients.userId, status: patients.status })
    .from(patients)
    .where(eq(patients.id, patientId))
    .for('update');
  if (!p || p.status === 'bloqueado') throw new PacienteNaoEncontradoError();
  return p;
}
