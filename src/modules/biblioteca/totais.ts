/** Totais de uso da Biblioteca NutriDeby para o admin (spec §7): só soma por plano, sem consultório, usuária ou paciente. */
import { asc, eq, sql } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { bibliotecaPlanos, bibliotecaUsos } from '@/db/schema';

export type TotalDoPlano = { codigo: string; titulo: string; energiaKcal: number; paciente: number; modelo: number; retirado: boolean };

const soma = (acao: 'paciente' | 'modelo') => sql<number>`coalesce(sum(${bibliotecaUsos.total}) filter (where ${bibliotecaUsos.acao} = ${acao}), 0)::int`;

/** Todos os planos (também os retirados e os sem uso), de todo o período: os mais usados primeiro, depois título e energia. */
export async function totaisDaBiblioteca(db: Db = getDb()): Promise<TotalDoPlano[]> {
  return db
    .select({
      codigo: bibliotecaPlanos.codigo,
      titulo: bibliotecaPlanos.titulo,
      energiaKcal: bibliotecaPlanos.energiaKcal,
      paciente: soma('paciente'),
      modelo: soma('modelo'),
      retirado: sql<boolean>`${bibliotecaPlanos.retiradoEm} is not null`,
    })
    .from(bibliotecaPlanos)
    .leftJoin(bibliotecaUsos, eq(bibliotecaUsos.planoId, bibliotecaPlanos.id))
    .groupBy(bibliotecaPlanos.id)
    .orderBy(
      sql`coalesce(sum(${bibliotecaUsos.total}), 0) desc`,
      sql`app_unaccent(lower(${bibliotecaPlanos.titulo}))`,
      asc(bibliotecaPlanos.energiaKcal),
      asc(bibliotecaPlanos.codigo),
    );
}
