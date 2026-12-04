import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { tenants } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { MAPA_DE_CARTOES } from '@/app/painel/inicio/mapa';
import { lerInicio } from '@/modules/agenda/inicio';
import { CARTOES_DO_INICIO, type CartaoDoInicio } from './cartoes';
import { MSG_INICIO_CARTOES } from './textos';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());
const agora = new Date('2026-10-20T15:00:00Z');

const dado = (r: Awaited<ReturnType<typeof lerInicio>>, id: string) => r.cartoes.find((c) => c.id === id)?.dados;
async function inicioDe(T: Awaited<ReturnType<typeof novoTenant>>) {
  const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  return lerInicio(T.ctx, tenant, agora, { whatsappLigado: false }, app.db);
}

describe('registro de cartões do Início (Plano 28, T1, RN-583)', () => {
  it('ids únicos, na ordem de hoje (spec §4.3, com os cartões do Plano 23 depois dos critérios), só da nutricionista', () => {
    const ids = CARTOES_DO_INICIO.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'proxima', 'hoje', 'diarios', 'agenda-dia', 'app-semana', 'agenda-resumo', 'criterios',
      'solicitacoes', 'aniversariantes', 'opinioes-novas', 'pedidos-titular', 'documentos-aguardando', 'atalhos',
    ]);
    for (const c of CARTOES_DO_INICIO) expect(c.papeis, c.id).toEqual(['nutri']);
  });

  it('todo id do registro tem componente no mapa e vice-versa', () => {
    expect(Object.keys(MAPA_DE_CARTOES).sort()).toEqual(CARTOES_DO_INICIO.map((c) => c.id).sort());
  });

  it('todo `guia` declarado aparece literal (data-guia="…") no .tsx do cartão (o manual guiado aponta para ele)', () => {
    for (const c of CARTOES_DO_INICIO.filter((x) => x.guia)) {
      const arquivo = readFileSync(`src/app/painel/inicio/${c.id}.tsx`, 'utf8');
      expect(arquivo, c.id).toContain(`data-guia="${c.guia}"`);
    }
  });

  it('os títulos dos cartões são os de antes da refatoração (US-570: "Cartões de hoje sem mudança")', () => {
    expect(MSG_INICIO_CARTOES).toEqual({
      proxima: 'Próxima consulta',
      hoje: 'Hoje',
      diarios: 'Diários para ver',
      agendaDoDia: 'Agenda do dia',
      appSemana: 'Pacientes no app esta semana',
      agendaResumo: 'Agenda',
      criterios: 'Critérios de sucesso',
      pedidosTitular: 'Pedidos do titular',
      documentosAguardando: 'Documentos aguardando assinatura',
      atalhos: 'Atalhos',
    });
  });

  it('RN-584: "Diários para ver" não aparece sem paciente ativo com conta e sem registro novo; aparece com paciente ativo com conta', async () => {
    const T = await novoTenant(app.db);
    await novoPaciente(app.db, T.ctx); // sem conta no app
    expect(dado(await inicioDe(T), 'diarios')).toBeUndefined();
    await pacienteComConta(app.db, T);
    expect(dado(await inicioDe(T), 'diarios')).toBe(0);
  });

  it('um `ler` que lança derruba o Início (RN-586), e o cartão novo entra no fim com uma linha', async () => {
    const T = await novoTenant(app.db);
    const lista = CARTOES_DO_INICIO as CartaoDoInicio[];
    const ok: CartaoDoInicio = { id: 'teste-ok', papeis: ['nutri'], aparece: () => true, ler: async () => 7 };
    lista.push(ok);
    try {
      expect(dado(await inicioDe(T), 'teste-ok')).toBe(7);
      lista.pop();
      lista.push({ id: 'teste-quebrado', papeis: ['nutri'], aparece: () => true, ler: async () => { throw new Error('falhou'); } });
      await expect(inicioDe(T)).rejects.toThrow('falhou');
    } finally {
      while (lista.some((c) => c.id.startsWith('teste-'))) lista.pop();
    }
  });
});
