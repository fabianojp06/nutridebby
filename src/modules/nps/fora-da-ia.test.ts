import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { caminhoAte, fontesDe, grafoDeImports } from '../../../test/grafo-de-imports';
import { autorizacaoNoBanco, iaPronta, prontuarioCompleto } from '../../../test/ia';
import { ligarNps, pesquisaDireta } from '../../../test/nps';
import { ctxPaciente, novoTenant } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { closeDb } from '@/db/client';
import { tenants, type TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { montarPedidoDoRascunho, validarMetas } from '@/modules/ia/rascunho-dados';
import { montarPedidoDoResumo } from '@/modules/ia/resumo-dados';
import { responderPesquisa } from './paciente';

/**
 * PD-135 (RN-NPS-11): a IA — leitura de exame, resumo do histórico, rascunho de plano, modelos sugeridos, IA Nutri do paciente,
 * leitura da balança — nunca lê a pesquisa de satisfação (a nota e o motivo). Molde das guardas do Financeiro
 * (`financeiro/guardas.test.ts`, RN-323) e do questionário (`questionarios/fora-da-ia.test.ts`, QP-D24): (1) pelo grafo de
 * imports, nada alcançável a partir de `src/modules/ia/**` é do módulo da pesquisa — salvo `constantes.ts` (só textos, sem
 * banco), que o e-mail e o push leem — e o schema `nps` só é alcançado pelo barril; (2) nenhum arquivo de `src/modules/ia/**`
 * cita a tabela; (3) no banco, com uma resposta com marcador no motivo, o que o resumo e o rascunho montam não o contém.
 */
const SCHEMA_DO_NPS = 'src/db/schema/nps.ts';
const BARRIL = 'src/db/schema/index.ts';
const SO_TEXTOS = 'src/modules/nps/constantes.ts';
const importaSchema = (arquivo: string, fonte: string) =>
  /['"][^'"]*\bschema\/nps['"]/.test(fonte) || (arquivo.startsWith('src/db/schema/') && /['"]\.\/nps['"]/.test(fonte));

describe('RN-NPS-11: a pesquisa de satisfação fica fora da IA (grafo e texto)', () => {
  const raizes = fontesDe('src/modules/ia');
  const g = grafoDeImports(raizes);

  it('o grafo anda de verdade (a IA alcança o banco e outros módulos)', () => {
    expect(raizes.length).toBeGreaterThan(10);
    expect(g.arquivos.has('src/db/tenant.ts')).toBe(true);
    expect(g.arquivos.has(BARRIL)).toBe(true);
  });

  it('nenhum arquivo alcançável a partir de src/modules/ia/** é do módulo da pesquisa (salvo os textos)', () => {
    const proibidos = [...g.arquivos.keys()].filter((a) => a.startsWith('src/modules/nps/') && a !== SO_TEXTOS);
    expect(proibidos.map((p) => caminhoAte(g, p).join(' → '))).toEqual([]);
  });

  it('os textos da pesquisa não alcançam o banco (drizzle nem o schema)', () => {
    const t = grafoDeImports([SO_TEXTOS]);
    expect(t.pacotes.get('drizzle-orm'), 'drizzle-orm importado por').toBeUndefined();
    expect(t.arquivos.has(SCHEMA_DO_NPS)).toBe(false);
  });

  it('o schema da pesquisa só é alcançado pelo barril, nunca importado direto por um arquivo do grafo da IA', () => {
    const diretos = [...g.arquivos.keys()].filter((a) => a !== BARRIL && a !== SCHEMA_DO_NPS && importaSchema(a, readFileSync(a, 'utf8')));
    expect(diretos).toEqual([]);
  });

  it('nenhum arquivo de src/modules/ia/** (testes incluídos) cita a tabela da pesquisa', () => {
    const arquivos = readdirSync('src/modules/ia', { recursive: true, encoding: 'utf8' })
      .map((f) => path.join('src/modules/ia', f))
      .filter((f) => /\.(tsx?|jsx?|mjs|cjs|sql)$/.test(f));
    expect(arquivos.length).toBeGreaterThan(10);
    expect(arquivos.filter((f) => /nps_envios|npsEnvios|modules\/nps\//.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const MARCADOR = 'NPS-MARCADOR-FORA-DA-IA';
const METAS = { metaKcal: '1800', proteinaPct: '20', carboidratoPct: '50', lipidioPct: '30', refeicoes: [{ nome: 'Almoço', horario: '12:00' }], restricoes: '', considerarAnamnese: true };

describe('RN-NPS-11: no banco, o que a IA monta não leva a resposta da pesquisa', () => {
  it('paciente autorizado, com prontuário e a pesquisa respondida: nem o resumo nem o rascunho contêm a nota ou o motivo', async () => {
    const T = await novoTenant(app.db);
    await iaPronta(app.db, T.tenantId);
    await ligarNps(owner.db, T.tenantId);
    const { paciente: p, userId } = await pacienteComConta(app.db, T);
    await autorizacaoNoBanco(app.db, T.tenantId, p.id);
    await prontuarioCompleto(app.db, T.ctx, p.id);
    const id = await pesquisaDireta(owner.db, T, p.id);
    expect(await responderPesquisa(ctxPaciente(T.tenantId, p.id, userId), id, { nota: '3', motivo: `${MARCADOR} dor de estômago` }, { db: app.db })).toEqual({ ok: true });
    const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    const worker: TenantContext = { tenantId: T.tenantId, role: 'worker' };
    const agora = new Date();
    const resumo = await withTenant(worker, (tx) => montarPedidoDoResumo(tx, p, { notasPrivadas: true, agora, fuso: (tenant as TenantRow).fuso }), app.db);
    const v = validarMetas(METAS);
    if (!v.ok) throw new Error('metas');
    const rascunho = await withTenant(worker, (tx) => montarPedidoDoRascunho(tx, p, v.metas, { agora, fuso: (tenant as TenantRow).fuso }), app.db);
    for (const saida of [JSON.stringify(resumo), JSON.stringify(rascunho)]) {
      expect(saida.length).toBeGreaterThan(100); // montou de verdade
      expect(saida).not.toContain(MARCADOR);
      expect(saida).not.toMatch(/nps|satisfa/i);
    }
  });
});
