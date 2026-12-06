import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { textoDoPdf } from '../../../test/pdf';
import { randomUUID } from 'node:crypto';
import { energyCalcs } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { montarPedidoDoResumo } from '@/modules/ia/resumo-dados';
import { contextoDoPaciente } from '@/modules/plano-alimentar/meta';
import { CIRCUNFERENCIAS_LEGADAS, IDS_DE_CIRCUNFERENCIA, rotuloDaCircunferencia } from './antropometria-constantes';
import { montarDados } from './exportacao-job';
import { DOBRAS, rotuloDoProtocolo, SEM_PROTOCOLO } from './formulas-composicao';
import { nomeDaFormula } from './formulas-gasto';
import { renderizarProntuario } from './prontuario-pdf';

/**
 * Plano 21 (T8, R17, AF-D22, AF-D73): todo id que o banco aceita tem rótulo — os protocolos do CHECK
 * `anthropometry_protocolo_valido` (lidos do banco, não copiados à mão) por `rotuloDoProtocolo` e as circunferências
 * (`IDS_DE_CIRCUNFERENCIA` e `CIRCUNFERENCIAS_LEGADAS`) por `rotuloDaCircunferencia`: não vazio, sem "undefined" e sem o
 * id cru, na tela (fonte única, sem mapa local), na exportação (`protocoloRotulo`) e no PDF do prontuário.
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const TODAS_AS_CIRCUNFERENCIAS = [...IDS_DE_CIRCUNFERENCIA, ...CIRCUNFERENCIAS_LEGADAS.map((l) => l.id)];
/** O id cru que não se confunde com uma palavra do rótulo ("coxa" é rótulo; "coxa_d" e "jp7" não). */
const idTecnico = (id: string) => /[_\d]/.test(id);

async function idsDoCheck(): Promise<string[]> {
  const { rows } = await app.pool.query<{ def: string }>(`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'anthropometry_protocolo_valido'`);
  expect(rows, 'o CHECK existe (controle positivo)').toHaveLength(1);
  return [...rows[0].def.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

const semDefeito = (rotulo: string, id: string) => {
  expect(rotulo.trim(), id).not.toBe('');
  expect(rotulo, id).not.toContain('undefined');
  expect(rotulo, id).not.toBe(id);
  if (idTecnico(id)) expect(rotulo, id).not.toContain(id);
};

describe('Plano 21 (T8): rótulo por id — protocolos e circunferências', () => {
  it('cada id do CHECK do protocolo (com `nenhum` = "—") e cada circunferência tem rótulo, nos dois sexos e sem sexo', async () => {
    const ids = await idsDoCheck();
    expect(ids).toContain('nenhum');
    expect(ids.length).toBeGreaterThanOrEqual(7);
    for (const id of ids) {
      for (const sexo of ['F', 'M', null] as const) {
        const r = rotuloDoProtocolo(id, sexo);
        if (id === 'nenhum') expect(r).toBe(SEM_PROTOCOLO);
        else semDefeito(r, id);
      }
    }
    expect(SEM_PROTOCOLO).toBe('—');
    expect(TODAS_AS_CIRCUNFERENCIAS).toHaveLength(23);
    for (const id of TODAS_AS_CIRCUNFERENCIAS) semDefeito(rotuloDaCircunferencia(id), id);
  });

  it('na exportação (protocoloRotulo) e no PDF do prontuário: todos os protocolos, as 23 circunferências e as 9 dobras com o rótulo, nunca o id cru', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx); // sexo F
    const ids = await idsDoCheck();
    const todasAsCircunferencias = Object.fromEntries(TODAS_AS_CIRCUNFERENCIAS.map((id, i) => [id, 20 + i]));
    const todasAsDobras = Object.fromEntries(DOBRAS.map((d, i) => [d.id, 10 + i]));
    await withTenant(
      T.ctx,
      async (tx) => {
        let dia = 1;
        for (const id of ids) {
          const metodo = id === 'nenhum' ? 'nenhum' : 'dobras';
          await tx.execute(
            sql`insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, protocolo, metodo_composicao, fase) values (${T.tenantId}, ${p.id}, ${`2026-01-${String(dia++).padStart(2, '0')}`}, 60, 165, ${id}, ${metodo}, 'adulto')`,
          );
        }
        // linha anterior ao Plano 21 (método e fase nulos): todas as circunferências (as 3 antigas também) e as 9 dobras
        await tx.execute(
          sql`insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, circunferencias, dobras_mm) values (${T.tenantId}, ${p.id}, '2026-02-01', 60, 165, ${JSON.stringify(todasAsCircunferencias)}::jsonb, ${JSON.stringify(todasAsDobras)}::jsonb)`,
        );
      },
      app.db,
    );
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, new Date('2026-10-01T15:00:00Z'), 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.antropometria).toHaveLength(ids.length + 1);
    for (const a of dados.antropometria) {
      expect(a.protocoloRotulo, a.protocolo).toBe(rotuloDoProtocolo(a.protocolo, 'F'));
      if (a.protocolo !== 'nenhum') semDefeito(a.protocoloRotulo, a.protocolo);
    }

    const texto = textoDoPdf(await renderizarProntuario(dados, 'Debby Silva'));
    for (const id of ids.filter((x) => x !== 'nenhum')) expect(texto, id).toContain(rotuloDoProtocolo(id, 'F'));
    for (const id of TODAS_AS_CIRCUNFERENCIAS) expect(texto, id).toContain(`${rotuloDaCircunferencia(id)} ${todasAsCircunferencias[id]} cm`);
    for (const d of DOBRAS) expect(texto, d.id).toContain(`${d.rotulo} ${todasAsDobras[d.id]} mm`);
    expect(texto).not.toContain('undefined');
    for (const id of [...ids, ...TODAS_AS_CIRCUNFERENCIAS, ...DOBRAS.map((d) => d.id)].filter(idTecnico)) expect(texto, id).not.toContain(id);
  });

  it('na tela: nenhum mapa local de rótulo de protocolo ou de circunferência (a fonte única é rotuloDoProtocolo/rotuloDaCircunferencia e as listas)', () => {
    const raiz = path.resolve(__dirname, '../../..');
    const arquivos = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const f = path.join(dir, n);
        if (statSync(f).isDirectory()) return arquivos(f);
        return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [f] : [];
      });
    const telas = [
      ...arquivos(path.join(raiz, 'src/app/painel/pacientes/[id]/antropometria')),
      ...arquivos(path.join(raiz, 'src/app/painel/pacientes/[id]/evolucao')),
      path.join(raiz, 'src/modules/pacientes/prontuario-pdf.tsx'),
      path.join(raiz, 'src/modules/pacientes/exportacao-job.ts'),
    ];
    expect(telas.length, 'os arquivos são lidos (controle positivo)').toBeGreaterThan(5);
    for (const f of telas) {
      const fonte = readFileSync(f, 'utf8');
      const rel = path.relative(raiz, f);
      expect(fonte, rel).not.toMatch(/\b(jp3|jp7|guedes3|durnin4|faulkner4|petroski4)\s*:/);
      expect(fonte, rel).not.toMatch(/\bbraco_relaxado_d\s*:|\{\s*id:\s*'braco'/);
    }
  });
});


describe('Plano 21 (T10, DEP-AF4, R-338, AF-D70): rótulo por id — as 11 fórmulas do gasto', () => {
  async function formulasDoCheck(): Promise<string[]> {
    const { rows } = await app.pool.query<{ def: string }>(`select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'energy_calcs_formula_valida'`);
    expect(rows, 'o CHECK existe (controle positivo)').toHaveLength(1);
    return [...rows[0].def.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  }

  it('cada id do CHECK energy_calcs_formula_valida tem o nome com o ano (nomeDaFormula), na exportação, no PDF, no meta.ts; no resumo da IA vai o id', async () => {
    const ids = await formulasDoCheck();
    expect(ids).toHaveLength(11);
    for (const id of ids) semDefeito(nomeDaFormula(id), id);
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx); // F, 35 anos
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(energyCalcs).values(
          ids.map((formula, i) => {
            const eer = formula === 'eer_2005' || formula === 'eer_2023';
            const comMlg = formula === 'katch_mcardle' || formula === 'tinsley_mlg';
            return {
              tenantId: T.tenantId,
              patientId: p.id,
              formula,
              pesoKg: 60,
              alturaCm: 165,
              idade: 35,
              sexo: 'F',
              fatorAtividade: eer ? null : 1.5,
              tmb: eer ? null : 1300 + i,
              get: 2000 + i,
              nivelAtividade: eer ? 'ativo' : null,
              mlgKg: comMlg ? 45 : null,
              mlgMetodo: comMlg ? 'dobras' : null,
              mlgAnthropometryId: comMlg ? randomUUID() : null,
              createdAt: new Date(Date.UTC(2026, 8, 1 + i, 15)),
            };
          }),
        ),
      app.db,
    );
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, new Date('2026-10-01T15:00:00Z'), 'America/Sao_Paulo', 'equipe'), app.db);
    expect(dados.gastoEnergetico.map((g) => g.formula)).toEqual(ids.map(nomeDaFormula));
    const texto = textoDoPdf(await renderizarProntuario(dados, 'Debby Silva'));
    for (const id of ids) expect(texto, id).toContain(nomeDaFormula(id));
    expect(texto).not.toContain('undefined');
    for (const id of ids.filter(idTecnico)) expect(texto, id).not.toContain(id);
    const { calculos } = await contextoDoPaciente(T.ctx, p.id, 'America/Sao_Paulo', app.db);
    expect(calculos).toHaveLength(11);
    for (const c of calculos) {
      expect(c.rotulo).not.toContain('undefined');
      for (const id of ids.filter(idTecnico)) expect(c.rotulo, id).not.toContain(id);
    }
    expect(calculos.map((c) => c.rotulo.split(' · ')[0]).sort()).toEqual(ids.map(nomeDaFormula).sort());
    // AF-D70: o resumo da IA continua mandando o id da fórmula (só os 3 cálculos mais recentes)
    const w = { tenantId: T.tenantId, role: 'worker' as const };
    const r = await withTenant(w, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: false, agora: new Date('2026-10-01T15:00:00Z'), fuso: 'America/Sao_Paulo' }), app.db);
    for (const g of r.dados.gasto as { formula: string }[]) expect(ids).toContain(g.formula);
  });

  it('na tela, na exportação e no meta.ts: nenhum mapa local de nome de fórmula (a fonte única é nomeDaFormula)', () => {
    const raiz = path.resolve(__dirname, '../../..');
    const arquivos = [
      ...readdirSync(path.join(raiz, 'src/app/painel/pacientes/[id]/gasto-energetico')).map((n) => path.join(raiz, 'src/app/painel/pacientes/[id]/gasto-energetico', n)),
      path.join(raiz, 'src/modules/pacientes/prontuario-pdf.tsx'),
      path.join(raiz, 'src/modules/pacientes/exportacao-job.ts'),
      path.join(raiz, 'src/modules/plano-alimentar/meta.ts'),
    ].filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    expect(arquivos.length, 'os arquivos são lidos (controle positivo)').toBeGreaterThan(4);
    for (const f of arquivos) {
      const fonte = readFileSync(f, 'utf8');
      const rel = path.relative(raiz, f);
      expect(fonte, rel).not.toMatch(/\b(harris_benedict|mifflin|fao_oms)\s*:/);
      expect(fonte, rel).not.toMatch(/NOME_FORMULA|FORMULAS_TMB\.map\(\(f\) => \[f\.id, f\.nome\]\)/);
    }
  });
});
