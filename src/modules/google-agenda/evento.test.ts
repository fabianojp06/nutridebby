import { describe, expect, it } from 'vitest';
import { corpoLevaNome, hashDoEvento, idDoEvento, montarEvento, primeiroNomeEInicial, type OrigemDoEvento } from './evento';

/** Plano 29 (RN-614, RN-615, RN-617, PM-T7, CS-600): o corpo do evento por lista fechada de chaves. */
const C = { fuso: 'America/Sao_Paulo', appUrl: 'https://app.exemplo.com', enderecoDoPerfil: 'Rua do Perfil, 10', comNome: false };
const ID = '0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b';
const consulta = (o: Partial<Extract<OrigemDoEvento, { tipo: 'consulta' }>> = {}): OrigemDoEvento => ({
  tipo: 'consulta',
  id: ID,
  inicio: new Date('2026-12-07T17:00:00Z'),
  fim: new Date('2026-12-07T17:50:00Z'),
  modalidade: 'presencial',
  status: 'agendada',
  local: null,
  nomeDoPaciente: 'Carla Souza',
  ...o,
});
const bloqueio: OrigemDoEvento = { tipo: 'bloqueio', id: ID, inicio: new Date('2026-12-08T12:00:00Z'), fim: new Date('2026-12-08T15:00:00Z') };

describe('montarEvento', () => {
  it('as chaves são fechadas, com e sem location (nada de link, contato, observação, valor)', () => {
    const com = montarEvento(consulta(), C);
    expect(Object.keys(com).sort()).toEqual(['description', 'end', 'extendedProperties', 'id', 'location', 'start', 'status', 'summary', 'transparency']);
    expect(Object.keys(com.start).sort()).toEqual(['dateTime', 'timeZone']);
    expect(Object.keys(com.extendedProperties.private)).toEqual(['nd']);
    const sem = montarEvento(consulta({ modalidade: 'online' }), C);
    expect(Object.keys(sem).sort()).toEqual(['description', 'end', 'extendedProperties', 'id', 'start', 'status', 'summary', 'transparency']);
    const texto = JSON.stringify([com, sem, montarEvento(bloqueio, C)]);
    expect(texto).not.toMatch(/link|@|telefone|observa|valor|motivo|whatsapp/i);
  });

  it('títulos dos quatro tipos e com o nome do local', () => {
    expect(montarEvento(consulta(), C).summary).toBe('Consulta');
    expect(montarEvento(consulta({ modalidade: 'online' }), C).summary).toBe('Consulta online');
    expect(montarEvento(consulta({ status: 'solicitada' }), C).summary).toBe('Pedido de consulta (a confirmar)');
    expect(montarEvento(bloqueio, C).summary).toBe('Horário bloqueado');
    expect(montarEvento(consulta({ local: { nome: 'Clínica Centro', endereco: 'Av. Central, 1' } }), C).summary).toBe('Consulta · Clínica Centro');
    for (const status of ['agendada', 'confirmada', 'realizada', 'faltou'] as const) expect(montarEvento(consulta({ status }), C).summary).toBe('Consulta');
  });

  it('tentative só no pedido; confirmed nos demais e no bloqueio; transparency opaque', () => {
    expect(montarEvento(consulta({ status: 'solicitada' }), C).status).toBe('tentative');
    expect(montarEvento(consulta({ status: 'confirmada' }), C).status).toBe('confirmed');
    expect(montarEvento(bloqueio, C)).toMatchObject({ status: 'confirmed', transparency: 'opaque', description: '' });
  });

  it('location: o endereço do local presencial, senão o do perfil; nunca no online', () => {
    expect(montarEvento(consulta({ local: { nome: 'Clínica', endereco: 'Av. Central, 1' } }), C).location).toBe('Av. Central, 1');
    expect(montarEvento(consulta(), C).location).toBe('Rua do Perfil, 10');
    expect(montarEvento(consulta({ local: { nome: 'Clínica', endereco: null } }), { ...C, enderecoDoPerfil: null })).not.toHaveProperty('location');
    expect(montarEvento(consulta({ modalidade: 'online', local: { nome: 'Sala', endereco: null } }), C)).not.toHaveProperty('location');
  });

  it('descrição só com a URL da consulta; o bloqueio, vazia', () => {
    expect(montarEvento(consulta(), C).description).toBe(`Abra no NutriDebby: https://app.exemplo.com/painel/agenda/consultas/${ID}`);
    expect(montarEvento(consulta(), { ...C, appUrl: 'https://app.exemplo.com/sub' }).description).toContain('https://app.exemplo.com/sub/painel');
  });

  it('com o nome ligado: "Consulta · Carla S. · Clínica Centro"; no pedido e no bloqueio, nunca o nome', () => {
    const local = { nome: 'Clínica Centro', endereco: null };
    expect(montarEvento(consulta({ local }), { ...C, comNome: true }).summary).toBe('Consulta · Carla S. · Clínica Centro');
    expect(montarEvento(consulta({ local }), { ...C, comNome: false }).summary).toBe('Consulta · Clínica Centro');
    expect(montarEvento(consulta({ status: 'solicitada' }), { ...C, comNome: true }).summary).toBe('Pedido de consulta (a confirmar)');
    expect(montarEvento(bloqueio, { ...C, comNome: true }).summary).toBe('Horário bloqueado');
    expect(montarEvento(consulta({ nomeDoPaciente: null }), { ...C, comNome: true }).summary).toBe('Consulta');
  });

  it('dateTime com deslocamento e timeZone do consultório', () => {
    const e = montarEvento(consulta(), C);
    expect(e.start).toEqual({ dateTime: '2026-12-07T14:00:00-03:00', timeZone: 'America/Sao_Paulo' });
    expect(e.end).toEqual({ dateTime: '2026-12-07T14:50:00-03:00', timeZone: 'America/Sao_Paulo' });
    expect(montarEvento(consulta(), { ...C, fuso: 'America/Manaus' }).start.dateTime).toBe('2026-12-07T13:00:00-04:00');
    expect(montarEvento(consulta(), { ...C, fuso: 'Asia/Kolkata' }).start.dateTime).toBe('2026-12-07T22:30:00+05:30');
  });

  it('extendedProperties.private.nd sem dado pessoal: c:{id} e b:{id}', () => {
    expect(montarEvento(consulta(), C).extendedProperties.private.nd).toBe(`c:${ID}`);
    expect(montarEvento(bloqueio, C).extendedProperties.private.nd).toBe(`b:${ID}`);
  });

  it('o hash muda com o horário e com o nome, e é estável para o mesmo corpo', () => {
    const a = montarEvento(consulta(), C);
    expect(hashDoEvento(a)).toBe(hashDoEvento(montarEvento(consulta(), C)));
    expect(hashDoEvento(a)).not.toBe(hashDoEvento(montarEvento(consulta({ inicio: new Date('2026-12-07T18:00:00Z') }), C)));
    expect(hashDoEvento(a)).not.toBe(hashDoEvento(montarEvento(consulta(), { ...C, comNome: true })));
  });

  it('corpoLevaNome só com a opção, consulta que não é pedido e nome presente', () => {
    expect(corpoLevaNome(consulta(), true)).toBe(true);
    expect(corpoLevaNome(consulta(), false)).toBe(false);
    expect(corpoLevaNome(consulta({ status: 'solicitada' }), true)).toBe(false);
    expect(corpoLevaNome(bloqueio, true)).toBe(false);
  });
});

describe('idDoEvento', () => {
  it('determinístico, "nd" + c/b + uuid sem hífens, só caracteres de base32hex, de 5 a 1024', () => {
    expect(idDoEvento({ tipo: 'consulta', id: ID })).toBe('ndc0b8f2a3c1d2e4f508a9b0c1d2e3f4a5b');
    expect(idDoEvento({ tipo: 'bloqueio', id: ID })).toBe('ndb0b8f2a3c1d2e4f508a9b0c1d2e3f4a5b');
    expect(idDoEvento({ tipo: 'consulta', id: ID })).toMatch(/^[0-9a-v]{5,1024}$/);
    expect(idDoEvento({ tipo: 'consulta', id: ID.toUpperCase() })).toBe(idDoEvento({ tipo: 'consulta', id: ID }));
  });
});

describe('primeiroNomeEInicial', () => {
  it.each([
    ['Carla Souza', 'Carla S.'],
    ['Carla', 'Carla'],
    ['  Maria da Silva  ', 'Maria S.'],
    ['Ana Paula de Souza', 'Ana S.'],
    ['João dos Santos Neto', 'João N.'],
    ['Érica Álvares', 'Érica Á.'],
    ['Pedro de', 'Pedro'],
    ['', ''],
  ])('%s → %s', (nome, esperado) => expect(primeiroNomeEInicial(nome)).toBe(esperado));
});
