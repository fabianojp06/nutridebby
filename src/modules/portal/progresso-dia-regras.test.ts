import { describe, expect, it } from 'vitest';
import { contraste, misturar } from '@/lib/tema/contraste';
import { TOKENS_PORTAL } from '@/lib/tema/tokens';
import { baseDoProgresso, comporProgresso, fraseDoQueFalta, MSG_PROGRESSO, refeicoesFeitas, sequenciaDeDias, type FontesDoProgresso } from './progresso-dia-regras';

const agora = new Date('2026-12-15T12:00:00Z');
const hoje = '2026-12-15';
const R = [
  { nome: 'Café da manhã', horario: '07:30' },
  { nome: 'Almoço', horario: '12:30' },
  { nome: 'Jantar', horario: '19:30' },
];
const reg = (o: Partial<{ refeicao: string; refeicaoDoPlano: string | null; refeicaoSlot: string | null }>) => ({ refeicao: 'Outro', refeicaoDoPlano: null, refeicaoSlot: null, ...o });

describe('progresso do dia (RN-221)', () => {
  it('refeição feita: registro de hoje ligado a ela (resposta ou slot) ou avulso da mesma refeição, um registro por refeição', () => {
    expect(refeicoesFeitas(R, [])).toBe(0);
    expect(refeicoesFeitas(R, [reg({ refeicao: 'Almoço', refeicaoDoPlano: 'Almoço · 12:30' })])).toBe(1);
    expect(refeicoesFeitas(R, [reg({ refeicao: 'Jantar', refeicaoSlot: 'Jantar · 19:30' })])).toBe(1);
    expect(refeicoesFeitas(R, [reg({ refeicao: 'Café da manhã' }), reg({ refeicao: 'Café da manhã' })])).toBe(1);
    expect(refeicoesFeitas(R, [reg({ refeicao: 'Outro' })])).toBe(0);
    expect(refeicoesFeitas(R, [reg({ refeicao: 'Almoço', refeicaoDoPlano: 'Almoço · 12:30' }), reg({ refeicao: 'Almoço' })])).toBe(1);
  });

  const fontes = (o: Partial<FontesDoProgresso> = {}): FontesDoProgresso => ({ refeicoes: R, registrosDeHoje: [], consulta: null, ...o });
  it('tarefas = refeições + metas + consulta confirmável ou confirmada em até 48 h', () => {
    const em = (h: number) => new Date(agora.getTime() + h * 3_600_000);
    const b = (c: FontesDoProgresso['consulta']) => baseDoProgresso(fontes({ consulta: c }), [{ id: 'm1' }, { id: 'm2' }], [], hoje, agora).consulta;
    expect(b({ inicio: em(30), status: 'agendada', podeConfirmar: true })).toEqual({ total: 1, feita: false });
    expect(b({ inicio: em(30), status: 'confirmada', podeConfirmar: false })).toEqual({ total: 1, feita: true });
    expect(b({ inicio: em(30), status: 'agendada', podeConfirmar: false })).toEqual({ total: 0, feita: false });
    expect(b({ inicio: em(72), status: 'agendada', podeConfirmar: true })).toEqual({ total: 0, feita: false });
    const p = comporProgresso(baseDoProgresso(fontes({ registrosDeHoje: [reg({ refeicao: 'Almoço' })] }), [{ id: 'm1' }, { id: 'm2' }], [], hoje, agora), { feitas: 1, registradas: 2 });
    expect([p.feitos, p.total]).toEqual([2, 5]);
    expect(p.falta).toBe('Falta registrar 2 refeições e marcar 1 meta.');
  });

  it('"Não cumpri" é registro (sequência) mas não é feito; metas feitas nunca passam do total', () => {
    const b = baseDoProgresso(fontes({ refeicoes: [] }), [{ id: 'm1' }], [], hoje, agora);
    const p = comporProgresso(b, { feitas: 0, registradas: 1 });
    expect(p.feitos).toBe(0);
    expect(p.sequencia).toBe(1);
    expect(comporProgresso(b, { feitas: 9, registradas: 1 }).feitos).toBe(1);
  });

  it('sem tarefas: anel vazio e frase neutra; tudo feito: frase de conclusão', () => {
    const p = comporProgresso(baseDoProgresso(fontes({ refeicoes: [] }), [], [], hoje, agora), { feitas: 0, registradas: 0 });
    expect([p.total, p.proporcao, p.falta]).toEqual([0, 0, MSG_PROGRESSO.nadaHoje]);
    expect(fraseDoQueFalta({ refeicoes: 0, metas: 0, consulta: false, total: 3 })).toBe(MSG_PROGRESSO.tudoFeito);
    expect(fraseDoQueFalta({ refeicoes: 1, metas: 1, consulta: true, total: 3 })).toBe('Falta registrar 1 refeição, marcar 1 meta e confirmar a consulta.');
  });
});

describe('sequência e pontos (RN-222, RN-223)', () => {
  const dias = (...d: string[]) => new Set(d);
  it('conta de hoje para trás; hoje sem registro não quebra (parte de ontem); dia faltando quebra', () => {
    expect(sequenciaDeDias(hoje, dias('2026-12-15', '2026-12-14', '2026-12-13'))).toBe(3);
    expect(sequenciaDeDias(hoje, dias('2026-12-14', '2026-12-13'))).toBe(2);
    expect(sequenciaDeDias(hoje, dias('2026-12-15', '2026-12-13'))).toBe(1);
    expect(sequenciaDeDias(hoje, dias('2026-12-13'))).toBe(0);
    expect(sequenciaDeDias(hoje, dias())).toBe(0);
  });
  it('virada de mês e de ano', () => {
    expect(sequenciaDeDias('2027-01-01', dias('2027-01-01', '2026-12-31', '2026-12-30'))).toBe(3);
  });
  it('os 7 pontos, do mais antigo a hoje; o aria diz o total; zerada: texto neutro, sem "perdeu"', () => {
    const b = baseDoProgresso({ refeicoes: [], registrosDeHoje: [], consulta: null }, [], ['2026-12-09', '2026-12-13', '2026-12-14', '2025-01-01'], hoje, agora);
    const p = comporProgresso(b, { feitas: 0, registradas: 0 });
    expect(p.ultimos7.map((d) => d.dia)).toEqual(['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15']);
    expect(p.ultimos7.map((d) => d.registro)).toEqual([true, false, false, false, true, true, false]);
    expect(p.sequencia).toBe(2);
    expect(MSG_PROGRESSO.pontos(p.diasComRegistro7)).toBe('Últimos 7 dias: 3 dias com registro');
    const zerada = comporProgresso(baseDoProgresso({ refeicoes: [], registrosDeHoje: [], consulta: null }, [], ['2026-12-01'], hoje, agora), { feitas: 0, registradas: 0 });
    expect(zerada.sequencia).toBe(0);
    expect(MSG_PROGRESSO.semSequencia).not.toMatch(/perd|quebr|falh/i);
  });
  it('um diário de hoje conta como registro de hoje', () => {
    const p = comporProgresso(baseDoProgresso({ refeicoes: [], registrosDeHoje: [reg({})], consulta: null }, [], [], hoje, agora), { feitas: 0, registradas: 0 });
    expect(p.sequencia).toBe(1);
    expect(p.ultimos7[6].registro).toBe(true);
  });
});

describe('cartão de progresso: contraste do marco sobre a cor do consultório com a camada de 15% de preto', () => {
  it('o âmbar (p-marco) tem ≥ 3:1 (WCAG 1.4.11) sobre toda cor que aceita o branco a 4,5:1', () => {
    let s = 7;
    const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const cores = Array.from({ length: 4000 }, () => `#${Math.floor(rnd() * 0xffffff).toString(16).padStart(6, '0')}`).filter((c) => contraste(c, '#ffffff') >= 4.5);
    expect(cores.length).toBeGreaterThan(500);
    for (const c of cores) expect(contraste(TOKENS_PORTAL['p-marco'][0], misturar(c, '#000000', 0.15)), c).toBeGreaterThanOrEqual(3);
  });
});
