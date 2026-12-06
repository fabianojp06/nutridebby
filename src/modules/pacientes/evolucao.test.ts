import { afterAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import sharp from 'sharp';
import { anthropometry, auditLog } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from './antropometria';
import { IDS_DE_CIRCUNFERENCIA, MSG_ANTROPO } from './antropometria-constantes';
import { incluirArquivoDaAvaliacao } from './avaliacao-arquivos';
import { casasDoMarcador, diferencas, evolucaoDoPaciente, formatarDiferenca, seriesDasAvaliacoes, seriesDisponiveis, type AvaliacaoParaSeries } from './evolucao';
import { criarExame } from './exames';

const app = makeDb(inject('appDatabaseUrl'));
const now = new Date('2026-10-01T15:00:00Z');
const deps = { db: app.db, now };
afterAll(() => app.pool.end());

// AF-D64: o tipo estrutural das séries, com método e fase obrigatórios
const av = (data: string, pesoKg: number | null, extra: Partial<AvaliacaoParaSeries> = {}): AvaliacaoParaSeries => ({
  data, createdAt: new Date(`${data}T12:00:00Z`), pesoKg, imc: pesoKg === null ? null : Math.round((pesoKg / 1.65 ** 2) * 100) / 100,
  circunferencias: {}, percGordura: null, metodo: 'nenhum', fase: 'adulto', ...extra,
});

describe('evolução (US-017)', () => {
  it('valor de exame mostra as casas que foram digitadas (até 3): 0,85 não vira 0,9, nem 5,95 vira 6,0', () => {
    const pts = (...v: number[]) => v.map((valor, i) => ({ data: `2026-0${i + 1}-01`, valor }));
    expect(casasDoMarcador(pts(110, 95))).toBe(0);
    expect(casasDoMarcador(pts(0.85, 1.2))).toBe(2);
    expect(casasDoMarcador(pts(5.95, 6))).toBe(2);
    expect(casasDoMarcador(pts(0.12345))).toBe(3);
  });

  it('séries em ordem cronológica: peso, IMC, %G (só onde houve) e cada circunferência medida', () => {
    const s = seriesDasAvaliacoes([
      av('2026-09-01', 69.2, { percGordura: 26.1, metodo: 'dobras', circunferencias: { cintura: 80 } }),
      av('2026-06-01', 72.4, { percGordura: 28.4, metodo: 'dobras', circunferencias: { cintura: 84, quadril: 100 } }),
      av('2026-07-01', 71, { circunferencias: {} }),
      av('2026-08-01', 70.1, { circunferencias: { cintura: 82 } }),
    ]);
    // Plano 21 (RN-355): por grupo — Medidas básicas, Circunferências, Composição corporal
    expect(s.map((x) => x.id)).toEqual(['peso', 'imc', 'circ_cintura', 'circ_quadril', 'perc_gordura']);
    expect(s[0].pontos.map((p) => p.data)).toEqual(['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01']);
    expect(s[4].pontos).toEqual([{ data: '2026-06-01', valor: 28.4, fase: 'adulto' }, { data: '2026-09-01', valor: 26.1, fase: 'adulto' }]);
    const d = diferencas(s);
    expect(d.find((x) => x.rotulo === 'Peso')?.texto).toBe('−3,2 kg');
    expect(d.find((x) => x.rotulo === MSG_ANTROPO.seriesDeGordura.dobras)?.texto).toBe('−2,30 %');
    expect(d.find((x) => x.rotulo === 'Cintura')?.texto).toBe('−4,0 cm');
    expect(d.find((x) => x.rotulo === 'Quadril')).toBeUndefined(); // um ponto só não tem diferença
  });

  it('formatarDiferenca: sinal de menos tipográfico, mais explícito, zero sem sinal', () => {
    expect(formatarDiferenca(-3.2, 1, 'kg')).toBe('−3,2 kg');
    expect(formatarDiferenca(1, 1, 'kg')).toBe('+1,0 kg');
    expect(formatarDiferenca(0, 2, '')).toBe('0,00');
    expect(formatarDiferenca(-0.004, 2, '%')).toBe('0,00 %');
  });

  it('formatarDiferenca arredonda o módulo (simétrico): −3,25 → −3,3 e +3,25 → +3,3', () => {
    expect(formatarDiferenca(-3.25, 1, 'kg')).toBe('−3,3 kg');
    expect(formatarDiferenca(3.25, 1, 'kg')).toBe('+3,3 kg');
    expect(formatarDiferenca(-2.5, 0, 'cm')).toBe('−3 cm');
  });

  it('do banco: avaliações e marcadores do paciente, com a leitura auditada; outro tenant não vê nada', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const p = await novoPaciente(app.db, A.ctx);
    for (const [data, pesoKg] of [['2026-06-01', '72,4'], ['2026-09-01', '69,2']] as const) {
      await registrarAntropometria(A.ctx, A.tenant, p.id, entradaDoFormulario({ data, pesoKg, alturaCm: '165', protocolo: 'nenhum' }), deps);
    }
    await criarExame(A.ctx, A.tenant, p.id, { titulo: 'Rotina', data: '2026-06-01', valores: [{ nome: 'Glicemia de jejum', valor: '110', unidade: 'mg/dL' }], arquivo: null }, deps);
    const e = await evolucaoDoPaciente(A.ctx, p.id, app.db);
    expect(e.avaliacoes).toBe(2);
    expect(e.diferencas.find((d) => d.rotulo === 'Peso')?.texto).toBe('−3,2 kg');
    expect(e.marcadores.map((m) => m.nome)).toEqual(['Glicemia de jejum']);
    const leituras = await withTenant(A.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'ler'))), app.db);
    expect(new Set(leituras.map((l) => l.entidade))).toEqual(new Set(['antropometria', 'exames']));
    expect(await evolucaoDoPaciente(B.ctx, p.id, app.db)).toMatchObject({ avaliacoes: 0, series: [], diferencas: [], marcadores: [], temFoto: false });
  });
});

describe('Evolução 2 (Plano 21, RN-355, US-340)', () => {
  it('%G por método: dobras (e legado JP) em perc_gordura; bioimpedância e Weltman em séries próprias; "nenhum" fora', () => {
    const s = seriesDasAvaliacoes([
      av('2026-01-01', 80, { metodo: 'dobras', percGordura: 30 }),
      av('2026-02-01', 79, { metodo: 'bioimpedancia', percGordura: 35 }),
      av('2026-03-01', 78, { metodo: 'weltman', percGordura: 31 }),
      av('2026-04-01', 77, { metodo: 'dobras', percGordura: 28 }),
      av('2026-05-01', 76, { metodo: 'bioimpedancia', percGordura: 33 }),
      av('2026-06-01', 75, { metodo: 'nenhum', percGordura: 99 }), // nunca: sem método não há %G
    ]);
    const serie = (id: string) => s.find((x) => x.id === id);
    expect(serie('perc_gordura')?.pontos.map((p) => p.valor)).toEqual([30, 28]);
    expect(serie('perc_gordura_bioimpedancia')?.pontos.map((p) => p.valor)).toEqual([35, 33]);
    expect(serie('perc_gordura_weltman')?.pontos.map((p) => p.valor)).toEqual([31]);
    expect(s.map((x) => [x.id, x.grupo, x.rotulo])).toEqual([
      ['peso', 'medidas_basicas', 'Peso'],
      ['imc', 'medidas_basicas', 'IMC'],
      ['perc_gordura', 'composicao', '% de gordura — dobras'],
      ['perc_gordura_bioimpedancia', 'composicao', '% de gordura — bioimpedância'],
      ['perc_gordura_weltman', 'composicao', '% de gordura — Weltman'],
    ]);
    expect(JSON.stringify(s)).not.toContain('99');
  });

  it('circunferências: os 20 ids pela fonte única; os legados em série própria "{rótulo} (medida antiga)", nunca somados à sucessora', () => {
    const todas = Object.fromEntries(IDS_DE_CIRCUNFERENCIA.map((id, i) => [id, 20 + i]));
    const s = seriesDasAvaliacoes([
      av('2026-01-01', 70, { circunferencias: { braco: 30, coxa: 50, panturrilha: 35 } }),
      av('2026-02-01', 70, { circunferencias: todas }),
    ]);
    const circ = s.filter((x) => x.grupo === 'circunferencias');
    expect(circ.map((x) => x.id)).toEqual([...IDS_DE_CIRCUNFERENCIA.map((id) => `circ_${id}`), 'circ_braco', 'circ_coxa', 'circ_panturrilha']);
    expect(circ.find((x) => x.id === 'circ_braco')).toMatchObject({ rotulo: 'Braço (medida antiga)', pontos: [{ data: '2026-01-01', valor: 30 }] });
    expect(circ.find((x) => x.id === 'circ_braco_relaxado_d')).toMatchObject({ rotulo: 'Braço relaxado (direito)', pontos: [{ data: '2026-02-01', valor: 20 }] });
    expect(circ.every((x) => !x.rotulo.includes('undefined') && !x.rotulo.includes('_'))).toBe(true);
  });

  it('marca: "Gestante" nos pontos da gestante, "estimado" no peso e no IMC com peso estimado e no IMC com altura estimada', () => {
    const s = seriesDasAvaliacoes([
      av('2026-01-01', 60, { circunferencias: { cintura: 70 } }),
      av('2026-02-01', 66, { fase: 'gestante', circunferencias: { cintura: 80 } }),
      av('2026-03-01', 62, { pesoEstimado: true, circunferencias: { cintura: 72 } }),
      av('2026-04-01', 61, { alturaEstimada: true }),
      av('2026-05-01', 67, { fase: 'gestante', pesoEstimado: true }),
    ]);
    const marcas = (id: string) => s.find((x) => x.id === id)?.pontos.map((p) => p.marca);
    expect(marcas('peso')).toEqual([undefined, 'Gestante', 'estimado', undefined, 'Gestante, estimado']);
    expect(marcas('imc')).toEqual([undefined, 'Gestante', 'estimado', 'estimado', 'Gestante, estimado']);
    expect(marcas('circ_cintura')).toEqual([undefined, 'Gestante', undefined]);
    expect(s.find((x) => x.id === 'peso')?.pontos.map((p) => p.fase)).toEqual(['adulto', 'gestante', 'adulto', 'adulto', 'gestante']);
    // sem marca, a chave nem existe (o GraficoLinha sai idêntico ao de hoje)
    expect(Object.keys(s[0].pontos[0]).sort()).toEqual(['data', 'fase', 'valor']);
  });

  it('diferença só na mesma fase: primeira gestante e última adulto → "Fases diferentes"; com fase "adulto", entre a primeira e a última de adulto', () => {
    const s = seriesDasAvaliacoes([
      av('2026-01-01', 68, { fase: 'gestante' }),
      av('2026-03-01', 64),
      av('2026-06-01', 62),
    ]);
    const peso = (d: ReturnType<typeof diferencas>) => d.find((x) => x.rotulo === 'Peso');
    expect(peso(diferencas(s))?.texto).toBe(MSG_ANTROPO.fasesDiferentes);
    expect(MSG_ANTROPO.fasesDiferentes).toBe('Fases diferentes');
    expect(peso(diferencas(s, { fase: 'adulto' }))).toMatchObject({ texto: '−2,0 kg', primeiro: { data: '2026-03-01' }, ultimo: { data: '2026-06-01' } });
    expect(peso(diferencas(s, { fase: 'gestante' }))).toBeUndefined(); // um ponto só
    expect(diferencas(s, { fase: 'idoso' })).toEqual([]);
  });

  it('seriesDisponiveis: grupos na ordem, com o rótulo e o número de pontos de cada série; grupo vazio some', () => {
    const s = seriesDasAvaliacoes([av('2026-01-01', 70, { circunferencias: { cintura: 80 } }), av('2026-02-01', 69)]);
    expect(seriesDisponiveis(s)).toEqual([
      { grupo: 'medidas_basicas', rotulo: 'Medidas básicas', series: [{ id: 'peso', rotulo: 'Peso', pontos: 2 }, { id: 'imc', rotulo: 'IMC', pontos: 2 }] },
      { grupo: 'circunferencias', rotulo: 'Circunferências', series: [{ id: 'circ_cintura', rotulo: 'Cintura', pontos: 1 }] },
    ]);
  });

  it('do banco (AF-D64): bioimpedância gravada pelo serviço e lida pelo painel cai em perc_gordura_bioimpedancia, nunca em perc_gordura; o legado JP em perc_gordura; fase legada pelo nascimento; "Comparar fotos" só com foto', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { dataNascimento: '1950-01-01', sexo: 'F' });
    const BIA = { bia_perc_gordura: '30,5', bia_equipamento: 'InBody 270', bia_jejum: 'sim' };
    const bia = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-06-01', pesoKg: '70', alturaCm: '160', fase: 'idoso', metodo: 'bioimpedancia', ...BIA }), deps);
    await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-07-01', pesoKg: '69', alturaCm: '160', fase: 'idoso', metodo: 'bioimpedancia', ...BIA, bia_perc_gordura: '29' }), deps);
    // linha legada (antes do Plano 21): método e fase nulos, jp3 com %G
    await withTenant(T.ctx, (tx) => tx.insert(anthropometry).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-05-01', pesoKg: 71, alturaCm: 160, protocolo: 'jp3', percGordura: 33.3, dobrasMm: { triceps: 20 }, circunferencias: { braco: 30 } }), app.db);
    const e = await evolucaoDoPaciente(T.ctx, p.id, app.db);
    const serie = (id: string) => e.series.find((x) => x.id === id);
    expect(serie('perc_gordura')?.pontos).toEqual([{ data: '2026-05-01', valor: 33.3, fase: 'idoso' }]);
    expect(serie('perc_gordura_bioimpedancia')?.pontos.map((x) => x.valor)).toEqual([30.5, 29]);
    expect(serie('circ_braco')?.rotulo).toBe('Braço (medida antiga)');
    expect(e.temFoto).toBe(false);
    const jpeg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#778899' } }).jpeg().toBuffer();
    await incluirArquivoDaAvaliacao(T.ctx, p.id, bia.id, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: jpeg }, { db: app.db });
    expect((await evolucaoDoPaciente(T.ctx, p.id, app.db)).temFoto).toBe(true);
    // a linha crua não sai daqui (nem observação, nem bioimpedância)
    expect(JSON.stringify(e)).not.toMatch(/InBody|equipamento|jejum/);
  });
});
