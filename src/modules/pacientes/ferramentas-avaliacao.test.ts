import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { entradaDoFormulario, listarAntropometrias, registrarAntropometria } from './antropometria';
import { faseDaAvaliacao, metodoDaAvaliacao } from './ferramentas-avaliacao';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

/** Plano 21 (RN-338, AF-D7, AF-D69): método e fase de uma linha de `anthropometry`, com o legado (colunas nulas) derivado. */
describe('metodoDaAvaliacao (RN-338)', () => {
  it('legado (método nulo): jp3/jp7 → dobras; nenhum → nenhum', () => {
    expect(metodoDaAvaliacao({ metodoComposicao: null, protocolo: 'jp3', percGordura: 15.08 })).toBe('dobras');
    expect(metodoDaAvaliacao({ metodoComposicao: null, protocolo: 'jp7', percGordura: null })).toBe('dobras');
    expect(metodoDaAvaliacao({ metodoComposicao: null, protocolo: 'nenhum', percGordura: null })).toBe('nenhum');
  });

  it('o valor gravado vence o protocolo', () => {
    expect(metodoDaAvaliacao({ metodoComposicao: 'bioimpedancia', protocolo: 'nenhum', percGordura: 24 })).toBe('bioimpedancia');
    expect(metodoDaAvaliacao({ metodoComposicao: 'weltman', protocolo: 'nenhum', percGordura: 30 })).toBe('weltman');
    expect(metodoDaAvaliacao({ metodoComposicao: 'dobras', protocolo: 'guedes3', percGordura: 20 })).toBe('dobras');
    expect(metodoDaAvaliacao({ metodoComposicao: 'nenhum', protocolo: 'nenhum', percGordura: null })).toBe('nenhum');
  });

  it('valor fora da lista (o CHECK do banco não deixa gravar) lança, sem o valor na mensagem', () => {
    expect(() => metodoDaAvaliacao({ metodoComposicao: 'xyz-segredo', protocolo: 'jp3', percGordura: null })).toThrow();
    try {
      metodoDaAvaliacao({ metodoComposicao: 'xyz-segredo', protocolo: 'jp3', percGordura: null });
    } catch (e) {
      expect(String(e)).not.toContain('xyz-segredo');
    }
  });

  it('o serviço de hoje só grava %G com jp3/jp7: protocolo "nenhum" com as dobras completas sai sem %G (nenhuma linha legada tem "nenhum" com %G)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { sexo: 'M', dataNascimento: '1996-01-15' });
    const dobras = { dobra_peitoral: '15', dobra_abdominal: '20', dobra_coxa: '15', dobra_triceps: '12', dobra_subescapular: '14', dobra_axilar_media: '10', dobra_suprailiaca: '15' };
    for (const protocolo of ['nenhum', 'qualquer', 'guedes3']) {
      await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '175', protocolo, ...dobras }), { db: app.db, now: new Date('2026-10-01T15:00:00Z') });
    }
    const linhas = await listarAntropometrias(T.ctx, p.id, app.db);
    expect(linhas).toHaveLength(3);
    for (const a of linhas) {
      expect(a).toMatchObject({ protocolo: 'nenhum', percGordura: null, metodoComposicao: null });
      expect(metodoDaAvaliacao(a)).toBe('nenhum');
    }
  });
});

describe('faseDaAvaliacao (RN-338)', () => {
  const NASC = '1966-05-10';
  it('legado (fase nula): 60 anos ou mais na data da avaliação → idoso; senão adulto', () => {
    expect(faseDaAvaliacao({ fase: null, data: '2026-05-09' }, NASC)).toBe('adulto'); // 59 anos e 364 dias
    expect(faseDaAvaliacao({ fase: null, data: '2026-05-10' }, NASC)).toBe('idoso'); // 60 anos no dia
    expect(faseDaAvaliacao({ fase: null, data: '2030-01-01' }, NASC)).toBe('idoso');
    expect(faseDaAvaliacao({ fase: null, data: '2026-05-10' }, null)).toBe('adulto'); // sem nascimento
    // 29/02: completa ano em 01/03 nos anos comuns (idadeEm)
    expect(faseDaAvaliacao({ fase: null, data: '2024-02-28' }, '1964-02-29')).toBe('adulto');
    expect(faseDaAvaliacao({ fase: null, data: '2024-02-29' }, '1964-02-29')).toBe('idoso');
  });

  it('o valor gravado vence a idade', () => {
    expect(faseDaAvaliacao({ fase: 'adulto', data: '2030-01-01' }, NASC)).toBe('adulto');
    expect(faseDaAvaliacao({ fase: 'gestante', data: '2026-01-01' }, '1991-03-10')).toBe('gestante');
    expect(faseDaAvaliacao({ fase: 'idoso', data: '2026-01-01' }, null)).toBe('idoso');
  });

  it('valor fora da lista lança, sem o valor na mensagem', () => {
    expect(() => faseDaAvaliacao({ fase: 'crianca-segredo', data: '2026-01-01' }, null)).toThrow();
    try {
      faseDaAvaliacao({ fase: 'crianca-segredo', data: '2026-01-01' }, null);
    } catch (e) {
      expect(String(e)).not.toContain('crianca-segredo');
    }
  });
});
