import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { lerAba } from '../../../scripts/seeds/planilhas';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { lerCsv } from '@/lib/csv';
import { MEDIDAS_FONTE, sqlSeedMedidas } from './medidas';

type Linhas = Parameters<typeof sqlSeedMedidas>[0];
const inicial = (l: Linhas) => l.slice(0, MEDIDAS_FONTE.linhasIniciais);
const novas = (l: Linhas) => l.slice(MEDIDAS_FONTE.linhasIniciais);
const chave = (l: Linhas[number]) => (l.usda_id ? `usda:${l.usda_id}` : `taco:${l.taco_id}`);
/** Alimento no IBGE (coluna B): a descrição da medida dos leites é só o recipiente, então o alimento é conferido à parte. */
const LEITE_NO_IBGE: Record<string, string> = { '171265': 'LEITE DE VACA INTEGRAL', '171269': 'LEITE DE VACA DESNATADO' };

const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(() => owner.pool.end());
/** A migration desliga a RLS de foods (DDL): reaplicar, só num banco deste arquivo. */
const proprio = bancoProprioParaDdl();

describe('seed de medidas fiel ao IBGE (INT-04, P-10, D3)', () => {
  const zip = readFileSync(MEDIDAS_FONTE.zip);
  const linhas = lerCsv(readFileSync(MEDIDAS_FONTE.csv, 'utf8'));

  it('cada linha do CSV existe no IBGE com os mesmos gramas (descrição exata da referência)', () => {
    expect(createHash('sha256').update(zip).digest('hex')).toBe(MEDIDAS_FONTE.sha256);
    const xls = Buffer.from(unzipSync(new Uint8Array(zip))[MEDIDAS_FONTE.xls]);
    const ibge = new Map<string, Set<number>>();
    for (const l of lerAba(xls, MEDIDAS_FONTE.aba).slice(4)) {
      const d = String(l[10] ?? '').trim();
      if (d) ibge.set(d, (ibge.get(d) ?? new Set()).add(Number(l[8])));
    }
    const fora = linhas.filter((l) => !ibge.get(l.referencia_ibge)?.has(Number(l.gramas)));
    expect(fora).toEqual([]);
    expect(linhas.length).toBeGreaterThan(MEDIDAS_FONTE.linhasIniciais);
  });

  it('cada linha tem exatamente um entre taco_id e usda_id; o leite da USDA só com medida do mesmo leite no IBGE', () => {
    const l = linhas as Linhas;
    expect(l.filter((x) => !!x.taco_id === !!x.usda_id)).toEqual([]);
    const xls = Buffer.from(unzipSync(new Uint8Array(zip))[MEDIDAS_FONTE.xls]);
    const ibge = new Set(lerAba(xls, MEDIDAS_FONTE.aba).slice(4).map((r) => `${String(r[1]).trim()}|${String(r[10] ?? '').trim()}|${Number(r[8])}`));
    const leites = l.filter((x) => x.usda_id);
    expect(leites.filter((x) => !ibge.has(`${LEITE_NO_IBGE[x.usda_id!]}|${x.referencia_ibge}|${Number(x.gramas)}`))).toEqual([]);
    expect(new Set(leites.map((x) => x.usda_id))).toEqual(new Set(['171265', '171269']));
  });

  it('os 28 alimentos da 0042 não voltam no lote novo e nenhuma medida se repete no mesmo alimento', () => {
    const l = linhas as Linhas;
    const antigos = new Set(inicial(l).map(chave));
    expect(antigos.size).toBe(28);
    expect(novas(l).filter((x) => antigos.has(chave(x)))).toEqual([]);
    expect(new Set(l.map((x) => `${chave(x)}|${x.nome}`)).size).toBe(l.length);
  });

  it('usda_id gera a escrita por fonte e fonte_ref; os dois códigos, ou nenhum, são recusados', () => {
    const base = { nome: 'copo americano', plural: 'copos americanos', gramas: '150', referencia_ibge: 'Copo americano' };
    expect(sqlSeedMedidas([{ ...base, taco_id: '', usda_id: '171265' }])).toContain(`WHERE "fonte" = 'usda' AND "fonte_ref" = '171265'`);
    expect(() => sqlSeedMedidas([{ ...base, taco_id: '1', usda_id: '171265' }])).toThrow(/taco_id ou usda_id/);
    expect(() => sqlSeedMedidas([{ ...base, taco_id: '', usda_id: '' }])).toThrow(/taco_id ou usda_id/);
    expect(() => sqlSeedMedidas([{ ...base, taco_id: '', usda_id: "1' OR 1=1" }])).toThrow(/usda_id inválido/);
  });

  it('as migrations são o que o script gera e o banco tem as medidas: as antigas iguais e as novas', async () => {
    const l = linhas as Linhas;
    expect(readFileSync(MEDIDAS_FONTE.migration, 'utf8')).toBe(sqlSeedMedidas(inicial(l), { formatoInicial: true }));
    expect(readFileSync(MEDIDAS_FONTE.migrationBiblioteca, 'utf8')).toBe(sqlSeedMedidas(novas(l)));
    const r = await owner.pool.query(`select fonte, fonte_ref, medidas_caseiras from foods where tenant_id is null and jsonb_array_length(medidas_caseiras) > 0`);
    const noBanco = new Map(r.rows.map((x) => [`${x.fonte}:${x.fonte_ref}`, x.medidas_caseiras]));
    const esperado = new Map<string, unknown[]>();
    for (const x of l) esperado.set(chave(x), [...(esperado.get(chave(x)) ?? []), { nome: x.nome, plural: x.plural, gramas: Number(x.gramas) }]);
    expect(noBanco).toEqual(esperado);
  });

  it('reaplicar a migration nova não escreve em nenhum alimento nem sobrepõe medida que já exista', async () => {
    const c = await proprio.pool.connect();
    const nova = readFileSync(MEDIDAS_FONTE.migrationBiblioteca, 'utf8');
    const de = `from foods where fonte = 'taco' and fonte_ref = '109'`;
    try {
      await c.query('begin');
      await c.query('alter table foods no force row level security');
      await c.query(`update foods set medidas_caseiras = '[{"nome":"pires","plural":"pires","gramas":60}]' where fonte = 'taco' and fonte_ref = '109'`);
      const antes = await c.query(`select xmin ${de}`);
      await c.query(nova);
      const depois = await c.query(`select xmin, medidas_caseiras ${de}`);
      expect(depois.rows[0].medidas_caseiras).toEqual([{ nome: 'pires', plural: 'pires', gramas: 60 }]);
      expect(depois.rows[0].xmin).toBe(antes.rows[0].xmin);
    } finally {
      await c.query('rollback');
      c.release();
    }
  });
});
