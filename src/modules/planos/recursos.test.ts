import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { CATALOGO, ESTADOS_ASSINATURA, LIMITE_PACIENTES_ESSENCIAL, PLANOS, RECURSO_PLANO_MINIMO, type EstadoAssinatura, type Plano, type Recurso } from './catalogo';
import { exigirRecurso, limiteDePacientes, planoEfetivo, podeUsar, recursosDoConsultorio, RecursoForaDoPlano } from './recursos';

const RECURSOS = Object.keys(RECURSO_PLANO_MINIMO) as Recurso[];
const t = (assinaturaEstado: EstadoAssinatura, plano: Plano | null) => ({ assinaturaEstado, plano });
const COMBINACOES = ESTADOS_ASSINATURA.flatMap((e) =>
  [null, ...PLANOS].filter((p) => !((e === 'ativa' || e === 'em_atraso') && p === null)).map((p) => [e, p] as const),
);

describe('planoEfetivo', () => {
  it('isenta e teste dão completo; ativa e em atraso, o plano; pausada, o plano ou completo; o resto, nenhum', () => {
    for (const [e, p] of COMBINACOES) {
      const esperado = e === 'isenta' || e === 'teste' ? 'completo' : e === 'ativa' || e === 'em_atraso' ? p : e === 'pausada' ? (p ?? 'completo') : null;
      expect(planoEfetivo(t(e, p)), `${e}/${p}`).toBe(esperado);
    }
  });
  it('estado desconhecido (fixture parcial sem a assinatura) não libera nada', () => {
    expect(planoEfetivo({ assinaturaEstado: undefined as unknown as EstadoAssinatura, plano: null })).toBeNull();
  });
});

describe('podeUsar e exigirRecurso', () => {
  it('Essencial não usa o site; Consultório usa o site e não a recepção', () => {
    expect(podeUsar(t('ativa', 'essencial'), 'site_profissional')).toBe(false);
    expect(podeUsar(t('ativa', 'consultorio'), 'site_profissional')).toBe(true);
    expect(podeUsar(t('ativa', 'consultorio'), 'recepcao')).toBe(false);
    expect(podeUsar(t('ativa', 'completo'), 'recepcao')).toBe(true);
  });
  it('isenta usa tudo; só exportar e encerrada não usam nada', () => {
    for (const r of RECURSOS) {
      expect(podeUsar(t('isenta', null), r)).toBe(true);
      expect(podeUsar(t('so_exportar', 'completo'), r)).toBe(false);
      expect(podeUsar(t('encerrada', 'completo'), r)).toBe(false);
    }
    expect(Object.values(recursosDoConsultorio(t('isenta', null))).every(Boolean)).toBe(true);
    expect(recursosDoConsultorio(t('ativa', 'essencial'))).toEqual(Object.fromEntries(RECURSOS.map((r) => [r, false])));
  });
  it('exigirRecurso lança RecursoForaDoPlano com o recurso', () => {
    expect(() => exigirRecurso(t('ativa', 'consultorio'), 'site_profissional')).not.toThrow();
    try {
      exigirRecurso(t('ativa', 'essencial'), 'ia_nutri_paciente');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(RecursoForaDoPlano);
      expect((e as RecursoForaDoPlano).recurso).toBe('ia_nutri_paciente');
    }
  });
  it('limite de pacientes: 30 só no Essencial efetivo', () => {
    expect(LIMITE_PACIENTES_ESSENCIAL).toBe(30);
    expect(limiteDePacientes(t('ativa', 'essencial'))).toBe(30);
    expect(limiteDePacientes(t('em_atraso', 'essencial'))).toBe(30);
    expect(limiteDePacientes(t('pausada', 'essencial'))).toBe(30);
    expect(limiteDePacientes(t('ativa', 'consultorio'))).toBeNull();
    expect(limiteDePacientes(t('isenta', null))).toBeNull();
    expect(readFileSync('drizzle/0170_planos_gatilhos.sql', 'utf8')).toContain(`v_ativos >= ${LIMITE_PACIENTES_ESSENCIAL}`);
  });
});

describe('paridade com o banco', () => {
  const app = makeDb(inject('appDatabaseUrl'));
  afterAll(async () => {
    await app.pool.end();
  });
  it('app_plano_efetivo dá o mesmo que planoEfetivo em toda combinação válida', async () => {
    for (const [e, p] of COMBINACOES) {
      const r = (await app.db.execute(sql`select app_plano_efetivo(${e}, ${p}) as p`)).rows[0] as { p: string | null };
      expect(r.p, `${e}/${p}`).toBe(planoEfetivo(t(e, p)));
    }
  });
});

describe('Biblioteca NutriDeby na assinatura (BB-12)', () => {
  it('aparece no que o Essencial inclui e não vira recurso pago', () => {
    expect(CATALOGO.essencial.inclui).toContain('Biblioteca de planos alimentares');
    expect(Object.keys(RECURSO_PLANO_MINIMO)).toEqual([
      'ia_rascunho_plano', 'ia_resumo_historico', 'questionarios_pre_consulta', 'site_profissional', 'recepcao', 'ia_leitura_laudos', 'ia_nutri_paciente',
    ]);
  });
});
