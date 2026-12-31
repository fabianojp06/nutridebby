import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, esvaziarBiblioteca, planoFicticioA } from '../../../test/biblioteca';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { totaisDaBiblioteca } from './totais';

// Banco próprio (clone): os totais olham a biblioteca inteira.
const owner = bancoProprioParaDdl();
beforeAll(() => esvaziarBiblioteca(owner.pool));
const app = makeDb(owner.appUrl);
afterAll(() => app.pool.end());

const plano = (codigo: string, titulo: string, energiaKcal: number) => aprovadoComCodigo({ ...planoFicticioA(), titulo, energiaKcal }, codigo);
const usos = (codigo: string, total: number, dia: string, acao: string) =>
  owner.pool.query(
    // o gatilho do contador só aceita a sessão nutri: o dono liga o papel na própria instrução
    `with papel as (select set_config('app.role', 'nutri', true)) insert into biblioteca_usos (plano_id, dia, acao, total)
     select p.id, $2::date, $3, $4 from biblioteca_planos p, papel where p.codigo = $1`,
    [codigo, dia, acao, total],
  );

describe('totais de uso para o admin', () => {
  it('biblioteca vazia: lista vazia', async () => {
    expect(await totaisDaBiblioteca(app.db)).toEqual([]);
  });

  it('uma linha por plano, somando todos os dias por ação; sem uso em zero e retirado marcado; mais usados, título e energia', async () => {
    await carregarBiblioteca(owner.pool, [
      plano('sem-uso-2000', 'Zeta', 2000),
      plano('sem-uso-1500', 'Zeta', 1500),
      plano('agua', 'Água', 1800),
      plano('usado', 'Usado', 1600),
      plano('saiu', 'Saiu', 1700),
    ]);
    await usos('usado', 2, '2000-01-01', 'paciente');
    await usos('usado', 3, '2000-01-02', 'paciente');
    await usos('usado', 1, '2000-01-01', 'modelo');
    await usos('saiu', 4, '2000-01-01', 'modelo');
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = 'saiu'`);
    const linha = (codigo: string, titulo: string, energiaKcal: number, paciente = 0, modelo = 0, retirado = false) =>
      ({ codigo, titulo, energiaKcal, paciente, modelo, retirado });
    expect(await totaisDaBiblioteca(app.db)).toEqual([
      linha('usado', 'Usado', 1600, 5, 1),
      linha('saiu', 'Saiu', 1700, 0, 4, true),
      linha('agua', 'Água', 1800),
      linha('sem-uso-1500', 'Zeta', 1500),
      linha('sem-uso-2000', 'Zeta', 2000),
    ]);
  });
});
