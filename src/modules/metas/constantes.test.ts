import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import * as schema from '@/db/schema/questionarios-metas';
import { withTenant } from '@/db/tenant';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { CATEGORIAS_META, diasDaMeta, LEMBRETES_SUGERIDOS, META_VISIVEL, metaTerminada, MSG_METAS, ROTULO_CATEGORIA, ROTULO_DIA, ROTULO_LEMBRETE } from './constantes';
import { SUGESTOES_DE_METAS } from './sugestoes';

/** Plano 27, Tarefa 7a: as listas, as regras puras e o filtro `META_VISIVEL` das metas (QP-D55, RN-548, RN-556). */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

describe('listas e textos (US-527, spec §6.2)', () => {
  it('categorias e lembretes: os rótulos da US-527, na ordem, com as chaves dos CHECKs do banco', () => {
    expect(CATEGORIAS_META).toEqual([...schema.CATEGORIAS_META]);
    expect(LEMBRETES_SUGERIDOS).toEqual([...schema.LEMBRETES_SUGERIDOS]);
    expect(Object.values(ROTULO_CATEGORIA)).toEqual(['Água', 'Alimentação', 'Atividade física', 'Sono', 'Hábitos', 'Outra']);
    expect([MSG_METAS.modelos.nenhum, ...Object.values(ROTULO_LEMBRETE)]).toEqual(['Nenhum', 'Água', 'Refeições', 'Suplemento', 'Lembrete livre']);
    expect(Object.values(ROTULO_DIA)).toEqual(['Cumpriu', 'Não cumpriu', 'Sem registro', 'Antes do início']);
  });

  it('os textos da §6.2 com variável', () => {
    const P = MSG_METAS.painel;
    expect(P.ativaDesde('17/11/2026')).toBe('Ativa · desde 17/11/2026');
    expect(P.alcancadaEm('30/11/2026')).toBe('Alcançada em 30/11/2026');
    expect(P.encerradaEm('30/11/2026')).toBe('Encerrada em 30/11/2026');
    expect(P.terminouEm('30/11/2026')).toBe('Terminou em 30/11/2026');
    expect(P.erroInicio('17/12/2026')).toBe('Escolha uma data de hoje até 17/12/2026');
    expect(P.adesao(5, 6)).toBe('Últimos 30 dias: cumpriu em 5 de 6 dias registrados');
    expect(P.adesao(1, 1)).toBe('Últimos 30 dias: cumpriu em 1 de 1 dia registrado');
    expect((['agua', 'refeicoes', 'suplemento', 'livre'] as const).map(P.criarLembrete)).toEqual([
      'Criar lembrete de água',
      'Criar lembrete de refeições',
      'Criar lembrete de suplemento',
      'Criar lembrete',
    ]);
    expect(MSG_METAS.portal.registrado(true, 'hoje')).toBe('Registrado: cumpriu hoje.');
    expect(MSG_METAS.portal.registrado(false, 'hoje')).toBe('Registrado: não cumpriu hoje.');
    expect(MSG_METAS.portal.registrado(false, 'ontem')).toBe('Registrado: não cumpriu ontem.');
  });

  it('as sugestões são as 6 da §6.3, dentro dos CHECKs', () => {
    expect(SUGESTOES_DE_METAS.map((s) => s.titulo)).toEqual([
      'Beber 2 L de água por dia',
      'Comer 3 porções de fruta por dia',
      'Incluir verduras e legumes no almoço e no jantar',
      'Movimentar-se pelo menos 30 minutos por dia',
      'Dormir pelo menos 7 horas',
      'Fazer as refeições sem celular ou TV',
    ]);
    for (const s of SUGESTOES_DE_METAS) {
      expect([...s.titulo].length).toBeLessThanOrEqual(80);
      expect(CATEGORIAS_META).toContain(s.categoria);
      if (s.lembreteSugerido) expect(LEMBRETES_SUGERIDOS).toContain(s.lembreteSugerido);
    }
  });

  it('constantes e sugestões sem import de servidor (vão ao cliente)', () => {
    for (const f of ['src/modules/metas/constantes.ts', 'src/modules/metas/sugestoes.ts']) {
      const imports = [...readFileSync(f, 'utf8').matchAll(/^import (type )?.* from '([^']+)';$/gm)].filter((m) => !m[1]).map((m) => m[2]);
      expect(imports.filter((i) => !['drizzle-orm', '@/modules/pacientes/datas'].includes(i)), f).toEqual([]);
    }
  });
});

describe('regras puras (RN-548, QP-D55)', () => {
  it('diasDaMeta: os n últimos dias até hoje, do mais antigo ao de hoje; antes do início, "Antes do início", nunca "Sem registro"', () => {
    const registros = new Map([['2026-11-16', true], ['2026-11-15', false], ['2026-11-10', true]]);
    expect(diasDaMeta('2026-11-17', 7, '2026-11-13', registros)).toEqual([
      { dia: '2026-11-11', estado: 'antes_do_inicio' },
      { dia: '2026-11-12', estado: 'antes_do_inicio' },
      { dia: '2026-11-13', estado: 'sem_registro' },
      { dia: '2026-11-14', estado: 'sem_registro' },
      { dia: '2026-11-15', estado: 'nao_cumpriu' },
      { dia: '2026-11-16', estado: 'cumpriu' },
      { dia: '2026-11-17', estado: 'sem_registro' },
    ]);
    expect(diasDaMeta('2026-03-01', 30, '2026-01-01', new Map()).map((d) => d.dia).slice(0, 2)).toEqual(['2026-01-31', '2026-02-01']);
  });

  it('diasDaMeta com o "hoje" do fuso: às 22h de Brasília (01h UTC do dia seguinte) o último dia é o do Brasil', () => {
    const hoje = hojeNoFuso('America/Sao_Paulo', new Date('2026-11-18T01:00:00Z'));
    expect(hoje).toBe('2026-11-17');
    expect(diasDaMeta(hoje, 7, '2026-11-01', new Map()).at(-1)?.dia).toBe('2026-11-17');
  });

  it('metaTerminada: só ativa com fim antes de hoje', () => {
    expect(metaTerminada({ situacao: 'ativa', fim: '2026-11-16' }, '2026-11-17')).toBe(true);
    expect(metaTerminada({ situacao: 'ativa', fim: '2026-11-17' }, '2026-11-17')).toBe(false);
    expect(metaTerminada({ situacao: 'ativa', fim: null }, '2026-11-17')).toBe(false);
    expect(metaTerminada({ situacao: 'alcancada', fim: '2026-11-01' }, '2026-11-17')).toBe(false);
    expect(metaTerminada({ situacao: 'encerrada', fim: '2026-11-01' }, '2026-11-17')).toBe(false);
  });
});

describe('META_VISIVEL (RN-556, QP-D55, QP-D56)', () => {
  it('ativa dentro do período, com o "hoje" do banco: fora a futura, a terminada e a encerrada', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const hoje = hojeNoFuso(T.tenant.fuso);
    const metas = [
      ['sem fim', hoje, null],
      ['termina hoje', somarDias(hoje, -3), hoje],
      ['futura', somarDias(hoje, 1), null],
      ['terminada', somarDias(hoje, -5), somarDias(hoje, -1)],
    ] as const;
    await withTenant(
      T.ctx,
      async (tx) => {
        for (const [titulo, inicio, fim] of metas)
          await tx.execute(sql`insert into metas_paciente (tenant_id, patient_id, titulo, categoria, inicio, fim, criado_por) values (${T.tenantId}, ${p}, ${titulo}, 'agua', ${inicio}, ${fim}, ${T.nutriId})`);
        // a meta nasce ativa (gatilho metas_paciente_regras): "Encerrar" é um UPDATE
        await tx.execute(sql`insert into metas_paciente (tenant_id, patient_id, titulo, categoria, inicio, criado_por) values (${T.tenantId}, ${p}, 'encerrada', 'agua', ${hoje}, ${T.nutriId})`);
        await tx.execute(sql`update metas_paciente set situacao = 'encerrada', encerrada_em = now() where titulo = 'encerrada'`);
      },
      app.db,
    );
    const visiveis = await withTenant(T.ctx, (tx) => tx.execute(sql`select titulo from metas_paciente where ${META_VISIVEL()} order by titulo`), app.db);
    expect(visiveis.rows.map((r) => r.titulo)).toEqual(['sem fim', 'termina hoje']);
  });
});
