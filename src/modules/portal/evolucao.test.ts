import { afterAll, describe, expect, inject, it } from 'vitest';
import { and, count, eq, sql } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { avaliacaoCheia, formularioCheio, PERC_GORDURA_BIA, PROIBIDOS_DA_CHEIA } from '../../../test/avaliacao-cheia';
import { makeDb } from '../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { anthropometry, auditLog } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { CIRCUNFERENCIAS_DO_APP } from '@/modules/pacientes/antropometria-constantes';
import { definirPesoOculto } from '@/modules/pacientes/peso-oculto';
import { evolucaoParaPaciente } from './evolucao';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const leituras = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select({ entidade: auditLog.entidade, n: count() }).from(auditLog).where(and(eq(auditLog.patientId, patientId), eq(auditLog.acao, 'ler'))).groupBy(auditLog.entidade), app.db).then((r) =>
    Object.fromEntries(r.map((x) => [x.entidade, x.n])),
  );

async function comAvaliacoes() {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx);
  await withTenant(
    T.ctx,
    async (tx) => {
      // linhas legadas como o serviço de hoje grava: %G só com jp3/jp7 (RN-338)
      await tx.execute(sql`insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, protocolo, perc_gordura, dobras_mm, circunferencias) values
        (${T.tenantId}, ${p.id}, '2026-08-01', 80, 170, 'jp3', 30.5, '{"triceps": 20}', '{"cintura": 90}'),
        (${T.tenantId}, ${p.id}, '2026-09-01', 77, 170, 'jp3', 28.1, '{"triceps": 18}', '{"cintura": 86}')`);
      await tx.execute(sql`insert into exams (tenant_id, patient_id, data, titulo, valores) values (${T.tenantId}, ${p.id}, '2026-09-01', 'Glicemia', '[{"nome":"Glicose","valor":90,"unidade":"mg/dL","referencia":null}]')`);
      // A nota privada fica em consultation_notes (staff_only, US-016), não em consultations
      const [c] = (await tx.execute<{ id: string }>(sql`insert into consultations (tenant_id, patient_id, data, orientacoes_paciente) values (${T.tenantId}, ${p.id}, '2026-09-01', 'Caminhar 30 min') returning id`)).rows;
      await tx.execute(sql`insert into consultation_notes (tenant_id, patient_id, consultation_id, texto) values (${T.tenantId}, ${p.id}, ${c.id}, 'segredo da nutri')`);
    },
    app.db,
  );
  return { T, p };
}

describe('Minha evolução (US-044, D14)', () => {
  it('peso, IMC e circunferências; sem % de gordura (opção desligada), sem dobras e sem exames; sem orientações (moram na Jornada)', async () => {
    const { T, p } = await comAvaliacoes();
    const e = await evolucaoParaPaciente(ctxPaciente(T.tenantId, p.id), { mostrarPercGorduraPaciente: false }, app.db);
    expect(e.series.map((s) => s.id)).toEqual(['peso', 'imc', 'circ_cintura']);
    expect(e.diferencas.map((d) => d.rotulo)).not.toContain('% de gordura');
    expect(e).not.toHaveProperty('orientacoes'); // moram na Jornada (Plano 16, T9)
    expect(JSON.stringify(e)).not.toMatch(/Glicose|segredo|triceps/);
  });

  it('com "Mostrar % de gordura ao paciente" ligada, a série aparece', async () => {
    const { T, p } = await comAvaliacoes();
    const e = await evolucaoParaPaciente(ctxPaciente(T.tenantId, p.id), { mostrarPercGorduraPaciente: true }, app.db);
    expect(e.series.map((s) => s.id)).toContain('perc_gordura');
  });

  it('só em sessão de paciente', async () => {
    const { T } = await comAvaliacoes();
    await expect(evolucaoParaPaciente(T.ctx, { mostrarPercGorduraPaciente: false }, app.db)).rejects.toThrow(/sessão de paciente/);
  });

  it('Plano 16 (RN-203, CS-194): com "Não mostrar peso no app", nem peso nem IMC saem do módulo — a cintura continua', async () => {
    const { T, p } = await comAvaliacoes();
    await definirPesoOculto(T.ctx, p.id, true, { db: app.db });
    const e = await evolucaoParaPaciente(ctxPaciente(T.tenantId, p.id), { mostrarPercGorduraPaciente: true }, app.db);
    expect(e.series.map((s) => s.id)).toEqual(['perc_gordura', 'circ_cintura']);
    expect(e.diferencas.map((d) => d.rotulo)).toEqual(['% de gordura', 'Cintura']);
    expect(e).not.toHaveProperty('orientacoes'); // moram na Jornada (Plano 16, T9)
    // os valores de peso (80 e 77) e de IMC (27,68 e 26,64 com 170 cm) não estão em lugar nenhum da resposta
    expect(JSON.stringify(e)).not.toMatch(/"peso"|"imc"|27\.68|26\.64|"valor":80|"valor":77/);
  });
});

describe('CS-332 / RN-345: lista fechada no app com a avaliação "cheia" (Plano 21)', () => {
  /**
   * 1. legada jp3 (80 kg, IMC 27,68, %G 30,5, braço 31, cintura 90); 2. "cheia": gestante, bioimpedância com %G 37,3, peso
   * estimado (77,77 kg), as 20 circunferências + as 3 legadas, diâmetros, observação; 3. gestante sem método (79,3 kg, IMC
   * 27,44 fora); 4. dobras com a altura estimada (76 kg e IMC 26,3 fora, %G 28,1 dentro).
   */
  async function comCheia() {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const base = { tenantId: T.tenantId, patientId: p.id };
    await withTenant(
      T.ctx,
      async (tx) => {
        await tx.insert(anthropometry).values([
          { ...base, data: '2026-07-01', pesoKg: 80, alturaCm: 170, protocolo: 'jp3', densidade: 1.03, percGordura: 30.5, dobrasMm: { triceps: 20 }, circunferencias: { braco: 31, cintura: 90 } },
          avaliacaoCheia({ ...base, data: '2026-08-01', pesoKg: 77.77, alturaCm: 170 }),
          { ...base, data: '2026-09-01', pesoKg: 79.3, alturaCm: 170, metodoComposicao: 'nenhum', fase: 'gestante', idadeGestacionalDias: 180, pesoPreGestacionalKg: 58, circunferencias: { cintura: 86, braco_relaxado_d: 30.5 } },
          { ...base, data: '2026-10-01', pesoKg: 76, alturaCm: 170, alturaEstimada: true, metodoComposicao: 'dobras', fase: 'adulto', protocolo: 'jp3', densidade: 1.04, percGordura: 28.1, dobrasMm: { triceps: 18 } },
        ]);
      },
      app.db,
    );
    return { T, p, ctx: ctxPaciente(T.tenantId, p.id) };
  }

  it('só peso, IMC, %G de dobras e as circunferências de CIRCUNFERENCIAS_DO_APP; sem %G de bioimpedância, sem peso/IMC estimados, sem IMC da gestante', async () => {
    const { T, p, ctx } = await comCheia();
    const e = await evolucaoParaPaciente(ctx, { mostrarPercGorduraPaciente: true }, app.db);
    expect(e.series.map((s) => s.id)).toEqual(['peso', 'imc', 'perc_gordura', ...CIRCUNFERENCIAS_DO_APP.map((id) => `circ_${id}`)]);
    const pontos = (id: string) => e.series.find((s) => s.id === id)?.pontos.map((x) => x.valor);
    expect(pontos('peso')).toEqual([80, 79.3]); // sem o estimado (77,77) nem o da altura estimada (76)
    expect(pontos('imc')).toEqual([27.68]); // sem o da gestante (27,44) nem os estimados
    expect(pontos('perc_gordura')).toEqual([30.5, 28.1]); // sem a bioimpedância (37,3)
    expect(pontos('circ_braco')).toEqual([31, 29.9]); // a série legada continua separada (AF-D51)
    expect(pontos('circ_braco_relaxado_d')).toEqual([31.1, 30.5]); // a sucessora com lado
    expect(pontos('circ_cintura')).toEqual([90, 81.3, 86]);
    expect(e.series.find((s) => s.id === 'circ_braco_relaxado_d')?.rotulo).toBe('Braço relaxado (direito)');
    expect(e.series.find((s) => s.id === 'circ_braco')?.rotulo).toBe('Braço');
    const json = JSON.stringify(e);
    expect(json).not.toContain('circ_braco_contraido_d');
    for (const x of PROIBIDOS_DA_CHEIA) expect(json, x).not.toContain(x);
    for (const n of [PERC_GORDURA_BIA, 77.77, 26.91, 27.44, 26.3, 76]) expect(json, String(n)).not.toMatch(new RegExp(`"valor":${n}[,}]`));
    expect(Object.keys(e).sort()).toEqual(['avaliacoes', 'diferencas', 'series']);
    for (const s of e.series) expect(Object.keys(s).sort(), s.id).toEqual(['casas', 'id', 'pontos', 'rotulo', 'unidade']);
    // abrir "Todas as medidas" grava UM "ler" de antropometria com o paciente
    expect(await leituras(T, p.id)).toEqual({ antropometria: 1 });
  });

  it('peso oculto: nada muda do comportamento de hoje (peso e IMC nem lidos); a lista fechada continua', async () => {
    const { T, p, ctx } = await comCheia();
    await definirPesoOculto(T.ctx, p.id, true, { db: app.db });
    const e = await evolucaoParaPaciente(ctx, { mostrarPercGorduraPaciente: false }, app.db);
    expect(e.series.map((s) => s.id)).toEqual(CIRCUNFERENCIAS_DO_APP.map((id) => `circ_${id}`));
    const json = JSON.stringify(e);
    for (const x of [...PROIBIDOS_DA_CHEIA, '"peso"', '"imc"', 'perc_gordura']) expect(json, x).not.toContain(x);
  });
});

describe('Plano 21 (T7): a avaliação "cheia" gravada pelo serviço; fase e marca nunca saem do portal', () => {
  const deps = { db: app.db, now: new Date('2026-11-17T15:00:00Z') };
  /**
   * 1. legada jp3 (adulto pelo nascimento, 80 kg, %G 30,5, braço 31, cintura 90); 2. adulto pelo serviço, 78 kg, cintura
   * 88, braço relaxado direito 31,5; 3. a "cheia" pelo serviço (gestante, bioimpedância, peso estimado); 4. gestante pelo
   * serviço (79,3 kg, cintura 86); 5. adulto pelo serviço com dobras (76 kg, %G 28,1, cintura 84).
   */
  async function pelaUi() {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const reg = (v: Record<string, string>) => registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario(v), deps);
    await withTenant(
      T.ctx,
      (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-06-01', pesoKg: 80, alturaCm: 170, protocolo: 'jp3', densidade: 1.03, percGordura: 30.5, dobrasMm: { triceps: 20 }, circunferencias: { braco: 31, cintura: 90 } }),
      app.db,
    );
    await reg({ data: '2026-07-01', pesoKg: '78', alturaCm: '170', fase: 'adulto', metodo: 'nenhum', circ_cintura: '88', circ_braco_relaxado_d: '31,5' });
    await reg(formularioCheio('2026-08-01'));
    await reg({ data: '2026-09-01', pesoKg: '79,3', alturaCm: '170', fase: 'gestante', igSemanas: '24', igDias: '0', pesoPreGestacionalKg: '58', metodo: 'nenhum', circ_cintura: '86' });
    await reg({ data: '2026-10-01', pesoKg: '76', alturaCm: '170', fase: 'adulto', metodo: 'dobras', protocolo: 'jp3', dobra_peitoral: '10', dobra_abdominal: '20', dobra_coxa: '20', dobra_triceps: '18', dobra_suprailiaca: '15', circ_cintura: '84' });
    return { T, p, ctx: ctxPaciente(T.tenantId, p.id) };
  }

  it('"Braço relaxado (direito)" aparece, "Braço" antiga continua separada; nenhuma perc_gordura_*; nenhuma chave nova; pontos só { data, valor }', async () => {
    const { ctx } = await pelaUi();
    const e = await evolucaoParaPaciente(ctx, { mostrarPercGorduraPaciente: true }, app.db);
    const ids = e.series.map((s) => s.id);
    expect(ids.filter((id) => !['peso', 'imc', 'perc_gordura', ...CIRCUNFERENCIAS_DO_APP.map((c) => `circ_${c}`)].includes(id))).toEqual([]);
    expect(ids.some((id) => id.startsWith('perc_gordura_'))).toBe(false);
    expect(e.series.find((s) => s.id === 'circ_braco')).toMatchObject({ rotulo: 'Braço', pontos: [{ data: '2026-06-01', valor: 31 }] });
    expect(e.series.find((s) => s.id === 'circ_braco_relaxado_d')).toMatchObject({ rotulo: 'Braço relaxado (direito)', pontos: [{ data: '2026-07-01', valor: 31.5 }, { data: '2026-08-01', valor: 31.1 }] });
    // o rótulo do app não muda: "% de gordura", sem o método
    expect(e.series.find((s) => s.id === 'perc_gordura')?.rotulo).toBe('% de gordura');
    expect(Object.keys(e).sort()).toEqual(['avaliacoes', 'diferencas', 'series']);
    for (const s of e.series) {
      expect(Object.keys(s).sort(), s.id).toEqual(['casas', 'id', 'pontos', 'rotulo', 'unidade']);
      for (const x of s.pontos) expect(Object.keys(x).sort(), s.id).toEqual(['data', 'valor']);
    }
    for (const d of e.diferencas) {
      expect(Object.keys(d).sort()).toEqual(['casas', 'primeiro', 'rotulo', 'texto', 'ultimo', 'unidade']);
      expect(Object.keys(d.primeiro).sort()).toEqual(['data', 'valor']);
      expect(Object.keys(d.ultimo).sort()).toEqual(['data', 'valor']);
    }
    const json = JSON.stringify(e);
    for (const x of [...PROIBIDOS_DA_CHEIA, 'Gestante', '"fase"', '"marca"', '"grupo"', 'Fases diferentes', 'medida antiga', 'dobras']) expect(json, x).not.toContain(x);
    for (const n of [PERC_GORDURA_BIA, 77.77]) expect(json, String(n)).not.toMatch(new RegExp(`"valor":${n}[,}]`));
  });

  it('diferença do portal só na mesma fase: a cintura vai de adulto (90) a adulto (84); o peso, de adulto a adulto, sem o estimado', async () => {
    const { ctx } = await pelaUi();
    const e = await evolucaoParaPaciente(ctx, { mostrarPercGorduraPaciente: true }, app.db);
    const dif = (rotulo: string) => e.diferencas.find((d) => d.rotulo === rotulo);
    expect(dif('Cintura')).toMatchObject({ primeiro: { data: '2026-06-01', valor: 90 }, ultimo: { data: '2026-10-01', valor: 84 }, texto: '−6,0 cm' });
    expect(dif('Peso')).toMatchObject({ primeiro: { valor: 80 }, ultimo: { valor: 76 } });
  });

  it('diferença do portal com a primeira e a última em fases diferentes: a linha fica sem diferença (nada de "Fases diferentes" no app)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const reg = (v: Record<string, string>) => registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario(v), deps);
    await reg({ data: '2026-07-01', pesoKg: '78', alturaCm: '170', fase: 'adulto', metodo: 'nenhum', circ_cintura: '88' });
    await reg({ data: '2026-09-01', pesoKg: '79,3', alturaCm: '170', fase: 'gestante', igSemanas: '24', igDias: '0', pesoPreGestacionalKg: '58', metodo: 'nenhum', circ_cintura: '92' });
    const e = await evolucaoParaPaciente(ctxPaciente(T.tenantId, p.id), { mostrarPercGorduraPaciente: false }, app.db);
    expect(e.series.find((s) => s.id === 'circ_cintura')?.pontos).toEqual([{ data: '2026-07-01', valor: 88 }, { data: '2026-09-01', valor: 92 }]);
    expect(e.diferencas).toEqual([]);
    expect(JSON.stringify(e)).not.toMatch(/Fases diferentes|Gestante|gestante|fase/);
  });

  it('as páginas do portal chamam o GraficoLinha sem marca', () => {
    for (const f of ['src/app/p/(portal)/evolucao/page.tsx', 'src/app/p/(portal)/jornada/page.tsx', 'src/app/p/(portal)/evolucao/tabela-medidas.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/marca|fase/);
    }
  });
});
