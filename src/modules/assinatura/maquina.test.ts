import { describe, expect, it } from 'vitest';
import {
  avisoDeEntrada, bloqueioLiberado, diaDoCiclo, diasRestantesDoTeste, proximoPasso, referenciaDoAviso,
  ultimoDiaDaExportacao, ultimoDiaDoEstado, type SituacaoDoCiclo, type TipoDeAviso,
} from './maquina';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';

const INICIO = '2027-03-01';
const EM = new Date('2027-03-01T15:00:00Z'); // 12:00 em Brasília
const dia = (n: number) => new Date(Date.UTC(2027, 2, 1 + n)).toISOString().slice(0, 10);
const vazio = new Set<TipoDeAviso>();
const LIBERADO = { bloqueioLiberado: true, compensacaoAte: null };
const SEGURADO = { bloqueioLiberado: false, compensacaoAte: null };

function s(estado: EstadoAssinatura, extra: Partial<SituacaoDoCiclo> = {}): SituacaoDoCiclo {
  return { estado, estadoEm: EM, periodoFim: null, cicloRef: null, renovacaoCancelada: false, ...extra };
}

describe('diaDoCiclo', () => {
  it('conta a partir da data de estadoEm em Brasília', () => {
    expect(diaDoCiclo(s('teste'), INICIO)).toBe(0);
    expect(diaDoCiclo(s('teste'), dia(31))).toBe(31);
  });
  it('Review Focus 1: 23:30 de Brasília (02:30Z do dia seguinte) é dia 0 na data de Brasília', () => {
    const sit = s('teste', { estadoEm: new Date('2027-01-06T02:30:00Z') });
    expect(diaDoCiclo(sit, '2027-01-05')).toBe(0);
    expect(diaDoCiclo(sit, '2027-02-05')).toBe(31);
  });
  it('no atraso conta desde periodoFim', () => {
    expect(diaDoCiclo(s('em_atraso', { periodoFim: '2027-02-20' }), '2027-02-23')).toBe(3);
  });
});

describe('referenciaDoAviso', () => {
  it('usa cicloRef quando gravado, mesmo com estadoEm recalculado por uma retomada', () => {
    expect(referenciaDoAviso(s('teste', { cicloRef: '2027-02-01', estadoEm: new Date('2027-03-10T12:00:00Z') }))).toBe('2027-02-01');
  });
  it('sem cicloRef: periodoFim no atraso, data de estadoEm em Brasília nos outros', () => {
    expect(referenciaDoAviso(s('em_atraso', { periodoFim: '2027-02-20' }))).toBe('2027-02-20');
    expect(referenciaDoAviso(s('teste', { estadoEm: new Date('2027-01-06T02:30:00Z') }))).toBe('2027-01-05');
  });
});

describe('proximoPasso — teste', () => {
  const casos: Array<[number, string | null, TipoDeAviso | null]> = [
    [0, null, null], [19, null, null], [20, null, 'teste_20'], [26, null, 'teste_20'],
    [27, null, 'teste_27'], [30, null, 'teste_30'], [31, 'so_exportar', 'teste_30'], [45, 'so_exportar', 'teste_30'],
  ];
  it.each(casos)('dia %i com bloqueio liberado', (n, para, aviso) => {
    const p = proximoPasso(s('teste'), dia(n), LIBERADO, vazio);
    expect(p.para).toBe(para);
    expect(p.aviso).toBe(aviso);
    expect(p.bloqueante).toBe(para !== null);
    expect(p.seguradaPeloModo).toBeNull();
  });
  it.each([[31], [45]])('dia %i com bloqueio não liberado fica segurado', (n) => {
    const p = proximoPasso(s('teste'), dia(n), SEGURADO, vazio);
    expect(p.para).toBeNull();
    expect(p.seguradaPeloModo).toBe('so_exportar');
    expect(p.bloqueante).toBe(true);
  });
  it('recuperação: dia 28 sem nada registrado envia teste_27 e pula teste_20', () => {
    const p = proximoPasso(s('teste'), dia(28), LIBERADO, vazio);
    expect(p.aviso).toBe('teste_27');
    expect(p.pulados).toEqual(['teste_20']);
  });
  it('o que já foi registrado não volta', () => {
    const p = proximoPasso(s('teste'), dia(28), LIBERADO, new Set<TipoDeAviso>(['teste_20', 'teste_27']));
    expect(p.aviso).toBeNull();
    expect(p.pulados).toEqual([]);
  });
  it('nunca dois estados no mesmo dia: estadoEm hoje e dia calculado 8 no atraso dá para null', () => {
    const atraso = s('em_atraso', { periodoFim: '2027-02-20', estadoEm: new Date('2027-02-28T15:00:00Z') });
    expect(diaDoCiclo(atraso, '2027-02-28')).toBe(8);
    const p = proximoPasso(atraso, '2027-02-28', LIBERADO, vazio);
    expect(p.para).toBeNull();
    expect(p.seguradaPeloModo).toBeNull();
  });
  it('nunca dois estados no mesmo dia: teste com estadoEm hoje nunca passa do dia 0', () => {
    expect(proximoPasso(s('teste'), INICIO, LIBERADO, vazio).para).toBeNull();
  });
});

describe('proximoPasso — em_atraso', () => {
  const base = s('em_atraso', { periodoFim: '2027-02-20', estadoEm: new Date('2027-02-21T15:00:00Z') });
  const casos: Array<[string, string | null, TipoDeAviso | null]> = [
    ['2027-02-20', null, null], ['2027-02-21', null, 'atraso_1'], ['2027-02-22', null, 'atraso_1'],
    ['2027-02-23', null, 'atraso_3'], ['2027-02-26', null, 'atraso_6'], ['2027-02-27', null, 'atraso_6'],
    ['2027-02-28', 'so_exportar', 'atraso_6'],
  ];
  it.each(casos)('em %s', (hoje, para, aviso) => {
    const p = proximoPasso(base, hoje, LIBERADO, vazio);
    expect(p.para).toBe(para);
    expect(p.aviso).toBe(aviso);
  });
  it('dia 8 sem liberação fica segurado', () => {
    const p = proximoPasso(base, '2027-02-28', SEGURADO, vazio);
    expect(p.para).toBeNull();
    expect(p.seguradaPeloModo).toBe('so_exportar');
  });
});

describe('proximoPasso — so_exportar', () => {
  const casos: Array<[number, string | null, TipoDeAviso | null]> = [
    [0, null, null], [23, null, 'exportar_23'], [29, null, 'exportar_29'], [30, 'encerrada', 'exportar_29'],
  ];
  it.each(casos)('dia %i', (n, para, aviso) => {
    const p = proximoPasso(s('so_exportar'), dia(n), LIBERADO, vazio);
    expect(p.para).toBe(para);
    expect(p.aviso).toBe(aviso);
  });
  it('dia 30 sem liberação fica segurado', () => {
    const p = proximoPasso(s('so_exportar'), dia(30), SEGURADO, vazio);
    expect(p.para).toBeNull();
    expect(p.seguradaPeloModo).toBe('encerrada');
  });
});

describe('proximoPasso — ativa e estados parados', () => {
  it('ativa vence → em_atraso, não bloqueante, sem aviso, mesmo sem liberação', () => {
    const sit = s('ativa', { periodoFim: '2027-03-10' });
    expect(proximoPasso(sit, '2027-03-10', SEGURADO, vazio).para).toBeNull();
    const p = proximoPasso(sit, '2027-03-11', SEGURADO, vazio);
    expect(p).toMatchObject({ para: 'em_atraso', bloqueante: false, seguradaPeloModo: null, aviso: null });
  });
  it('ativa sem periodoFim não faz nada', () => {
    expect(proximoPasso(s('ativa'), dia(90), LIBERADO, vazio).para).toBeNull();
  });
  it.each(['encerrada', 'isenta', 'pausada'] as const)('%s não faz nada', (estado) => {
    expect(proximoPasso(s(estado, { periodoFim: '2020-01-01' }), dia(90), LIBERADO, vazio))
      .toEqual({ para: null, bloqueante: false, seguradaPeloModo: null, aviso: null, pulados: [] });
  });
});

// E3-02: renovação cancelada e compensação do boleto
describe('proximoPasso — renovação cancelada (E3)', () => {
  const sit = s('ativa', { periodoFim: '2027-03-10', renovacaoCancelada: true });
  it('ativa com a renovação cancelada, vencida ontem, bloqueio liberado → so_exportar (bloqueante)', () => {
    expect(proximoPasso(sit, '2027-03-11', LIBERADO, vazio)).toMatchObject({ para: 'so_exportar', bloqueante: true, seguradaPeloModo: null });
  });
  it('sem a liberação fica segurada no so_exportar', () => {
    expect(proximoPasso(sit, '2027-03-11', SEGURADO, vazio)).toMatchObject({ para: null, bloqueante: true, seguradaPeloModo: 'so_exportar' });
  });
  it('no último dia do período não faz nada', () => {
    expect(proximoPasso(sit, '2027-03-10', LIBERADO, vazio).para).toBeNull();
  });
  it('sem a marca → em_atraso, como na E2', () => {
    expect(proximoPasso({ ...sit, renovacaoCancelada: false }, '2027-03-11', LIBERADO, vazio)).toMatchObject({ para: 'em_atraso', bloqueante: false });
  });
});

describe('proximoPasso — compensação do boleto (E3)', () => {
  const atraso = s('em_atraso', { periodoFim: '2027-02-20', estadoEm: new Date('2027-02-21T15:00:00Z') });
  it('em_atraso no dia 8 com compensacaoAte = hoje → para null, não segurada pelo modo', () => {
    const p = proximoPasso(atraso, '2027-02-28', { bloqueioLiberado: true, compensacaoAte: '2027-02-28' }, vazio);
    expect(p.para).toBeNull();
    expect(p.seguradaPeloModo).toBeNull();
    expect(p.aviso).toBe('atraso_6');
  });
  it('também sem a liberação a compensação vale (não vai ao resumo como segurada)', () => {
    const p = proximoPasso(atraso, '2027-02-28', { bloqueioLiberado: false, compensacaoAte: '2027-02-28' }, vazio);
    expect(p.para).toBeNull();
    expect(p.seguradaPeloModo).toBeNull();
  });
  it('com compensacaoAte ontem → so_exportar', () => {
    expect(proximoPasso(atraso, '2027-02-28', { bloqueioLiberado: true, compensacaoAte: '2027-02-27' }, vazio).para).toBe('so_exportar');
  });
  it('teste no dia 31 com compensação futura → para null', () => {
    const p = proximoPasso(s('teste'), dia(31), { bloqueioLiberado: true, compensacaoAte: dia(33) }, vazio);
    expect(p.para).toBeNull();
    expect(p.seguradaPeloModo).toBeNull();
  });
  it('não segura o so_exportar → encerrada nem a ativa → em_atraso', () => {
    expect(proximoPasso(s('so_exportar'), dia(30), { bloqueioLiberado: true, compensacaoAte: dia(33) }, vazio).para).toBe('encerrada');
    expect(proximoPasso(s('ativa', { periodoFim: '2027-03-10' }), '2027-03-11', { bloqueioLiberado: true, compensacaoAte: '2027-03-15' }, vazio).para).toBe('em_atraso');
  });
});

describe('avisoDeEntrada', () => {
  it('só so_exportar e encerrada têm', () => {
    expect(avisoDeEntrada('so_exportar')).toBe('exportar_0');
    expect(avisoDeEntrada('encerrada')).toBe('encerrada_0');
    expect(avisoDeEntrada('teste')).toBeNull();
    expect(avisoDeEntrada('em_atraso')).toBeNull();
  });
});

describe('bloqueioLiberado', () => {
  const ligadaEm = new Date('2027-03-01T15:00:00Z');
  it('falso com ligadaEm nulo', () => {
    expect(bloqueioLiberado({ ligadaEm: null, bloqueioLigado: true }, new Date('2027-06-01T12:00:00Z'))).toBe(false);
  });
  it('falso sem a chave', () => {
    expect(bloqueioLiberado({ ligadaEm, bloqueioLigado: false }, new Date('2027-06-01T12:00:00Z'))).toBe(false);
  });
  it('falso no dia 6, verdadeiro no dia 7 com a chave ligada', () => {
    expect(bloqueioLiberado({ ligadaEm, bloqueioLigado: true }, new Date('2027-03-07T12:00:00Z'))).toBe(false);
    expect(bloqueioLiberado({ ligadaEm, bloqueioLigado: true }, new Date('2027-03-08T12:00:00Z'))).toBe(true);
  });
});

describe('diasRestantesDoTeste', () => {
  it('30 − dia, mínimo 0', () => {
    expect(diasRestantesDoTeste(EM, dia(18))).toBe(12);
    expect(diasRestantesDoTeste(EM, dia(45))).toBe(0);
  });
});

// E2-09 (revisão, rev1 nº1 / rev2 nº3 / rev3 nº2): o último dia do estado, o mesmo para os e-mails do motor e a página da
// exportação. O "só exportar" encerra no dia 30 às 08:00: o último dia de uso é o 29.
describe('ultimoDiaDoEstado', () => {
  it('teste: dia 30; atraso: vencimento + 7; só exportar: dia 29 (a conta é encerrada no dia 30)', () => {
    expect(ultimoDiaDoEstado(s('teste'))).toBe(dia(30));
    expect(ultimoDiaDoEstado(s('em_atraso', { periodoFim: '2027-02-20' }))).toBe('2027-02-27');
    expect(ultimoDiaDoEstado(s('so_exportar'))).toBe(dia(29));
    expect(proximoPasso(s('so_exportar'), dia(29), LIBERADO, vazio).para).toBeNull();
    expect(proximoPasso(s('so_exportar'), dia(30), LIBERADO, vazio).para).toBe('encerrada');
  });
  it('nos estados sem prazo, nulo', () => {
    for (const e of ['ativa', 'isenta', 'pausada', 'encerrada'] as const) expect(ultimoDiaDoEstado(s(e))).toBeNull();
  });
});

describe('ultimoDiaDaExportacao', () => {
  const expira = new Date('2027-03-27T15:00:00Z'); // 27/03 em Brasília
  it('fora do "só exportar", o dia em que os arquivos expiram', () => {
    expect(ultimoDiaDaExportacao(expira, s('ativa'))).toBe('2027-03-27');
    expect(ultimoDiaDaExportacao(expira, null)).toBe('2027-03-27');
  });
  it('no "só exportar", não passa do último dia do estado', () => {
    expect(ultimoDiaDaExportacao(new Date('2027-04-02T15:00:00Z'), s('so_exportar'))).toBe(dia(29));
    expect(ultimoDiaDaExportacao(new Date('2027-03-10T15:00:00Z'), s('so_exportar'))).toBe('2027-03-10');
  });
});
