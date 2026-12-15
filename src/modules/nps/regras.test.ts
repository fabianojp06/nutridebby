import { describe, expect, it } from 'vitest';
import { DIAS_DE_PRAZO, DIAS_ENTRE_PESQUISAS, MOTIVO_MAX, MSG_NPS, NOTAS } from './constantes';
import { calcularNps, categoria, consultaNaJanela, contar, dentroDos90Dias, limitesDaJanela, noHorarioDoEnvio, percentual, poucasRespostas, tamanhoDoMotivo, validarResposta } from './regras';

/** PD-135: as regras puras da pesquisa de satisfação (RN-NPS-02, RN-NPS-03, RN-NPS-06, RN-NPS-10). */
const H = 3_600_000;
const DIA = 24 * H;

describe('categoria e NPS (RN-NPS-10)', () => {
  it('9 e 10 promotores, 7 e 8 neutros, 0 a 6 detratores; fora de 0 a 10 é erro de programação', () => {
    expect(NOTAS.map(categoria)).toEqual(['detrator', 'detrator', 'detrator', 'detrator', 'detrator', 'detrator', 'detrator', 'neutro', 'neutro', 'promotor', 'promotor']);
    for (const n of [-1, 11, 7.5, Number.NaN]) expect(() => categoria(n), String(n)).toThrow(RangeError);
  });

  it('NPS = % promotores − % detratores, arredondado; sem resposta, nulo (nunca 0)', () => {
    expect(calcularNps(contar([10, 9, 8, 6]))).toBe(25);
    expect(calcularNps(contar([10, 10, 10]))).toBe(100);
    expect(calcularNps(contar([0, 3, 6]))).toBe(-100);
    expect(calcularNps(contar([7, 8]))).toBe(0);
    expect(calcularNps(contar([10, 6, 8]))).toBe(0);
    expect(calcularNps(contar([10, 9, 0]))).toBe(33); // 66,7 − 33,3
    expect(calcularNps(contar([10, 0, 0]))).toBe(-33);
    expect(calcularNps(contar([]))).toBeNull();
    expect(Object.is(calcularNps({ respostas: 3, promotores: 1, detratores: 1 }), 0)).toBe(true); // nunca −0
    // o meio arredonda para longe do zero nos dois lados (simétrico)
    expect(calcularNps({ respostas: 8, promotores: 1, detratores: 0 })).toBe(13); // +12,5
    expect(calcularNps({ respostas: 8, promotores: 0, detratores: 1 })).toBe(-13); // −12,5
    expect(calcularNps({ respostas: 8, promotores: 3, detratores: 0 })).toBe(38); // +37,5
    expect(calcularNps({ respostas: 8, promotores: 0, detratores: 3 })).toBe(-38);
  });

  it('poucas respostas: de 1 a 4 no período, com a ressalva; 0 (sem nota) e 5 ou mais, sem', () => {
    expect([0, 1, 4, 5, 20].map(poucasRespostas)).toEqual([false, true, true, false, false]);
    expect(MSG_NPS.relatorio.poucas(1)).toBe('Poucas respostas (1 resposta): cada uma muda muito a nota. Leia junto com as respostas abaixo.');
    expect(MSG_NPS.relatorio.poucas(3)).toContain('(3 respostas)');
  });

  it('contagens e percentual com uma casa', () => {
    expect(contar([10, 9, 8, 7, 6, 0])).toEqual({ respostas: 6, promotores: 2, neutros: 2, detratores: 2 });
    expect(percentual(1, 3)).toBe(33.3);
    expect(percentual(2, 3)).toBe(66.7);
    expect(percentual(0, 0)).toBeNull();
  });
});

describe('validarResposta (RN-NPS-06)', () => {
  it('nota: inteiro de 0 a 10, como texto do formulário ou número', () => {
    for (const n of ['0', '7', '10', ' 9 ', 0, 10]) expect(validarResposta({ nota: n, motivo: null }), String(n)).toMatchObject({ ok: true });
    for (const n of ['', '11', '-1', '7.5', '07a', 'dez', null, undefined, 11, 3.5, {}]) {
      expect(validarResposta({ nota: n, motivo: null }), String(n)).toEqual({ ok: false, erros: { nota: MSG_NPS.paciente.escolhaNota } });
    }
  });

  it('motivo opcional: aparado, vazio vira nulo, sem NUL nem surrogate sem par; acima de 500 caracteres recusado (nunca cortado)', () => {
    expect(validarResposta({ nota: '8', motivo: '   ' })).toEqual({ ok: true, valor: { nota: 8, motivo: null } });
    expect(validarResposta({ nota: '8', motivo: undefined })).toEqual({ ok: true, valor: { nota: 8, motivo: null } });
    expect(validarResposta({ nota: '8', motivo: ' Bom\u0000 \uD800atendimento ' })).toEqual({ ok: true, valor: { nota: 8, motivo: 'Bom atendimento' } });
    expect(validarResposta({ nota: '8', motivo: '😀'.repeat(MOTIVO_MAX) })).toMatchObject({ ok: true }); // emoji conta 1
    expect(validarResposta({ nota: '8', motivo: 'a'.repeat(MOTIVO_MAX + 1) })).toEqual({ ok: false, erros: { motivo: MSG_NPS.paciente.motivoLongo } });
    expect(validarResposta({ nota: '', motivo: 'a'.repeat(MOTIVO_MAX + 1) })).toEqual({ ok: false, erros: { nota: MSG_NPS.paciente.escolhaNota, motivo: MSG_NPS.paciente.motivoLongo } });
    expect(validarResposta({ nota: '8', motivo: 42 })).toMatchObject({ ok: false });
    expect(tamanhoDoMotivo('ação😀')).toBe(5);
  });

  it('a mensagem nunca leva o valor recusado', () => {
    const r = validarResposta({ nota: 'SEGREDO', motivo: `SEGREDO${'x'.repeat(600)}` });
    expect(JSON.stringify(r)).not.toContain('SEGREDO');
  });
});

describe('janela, horário e 90 dias (RN-NPS-02, RN-NPS-03, RN-NPS-04)', () => {
  const agora = new Date('2026-12-15T15:00:00Z');
  it('a consulta encerrada entre 24 h e 72 h atrás', () => {
    expect(consultaNaJanela(new Date(agora.getTime() - 23 * H), agora)).toBe(false);
    expect(consultaNaJanela(new Date(agora.getTime() - 24 * H), agora)).toBe(true);
    expect(consultaNaJanela(new Date(agora.getTime() - 72 * H), agora)).toBe(true);
    expect(consultaNaJanela(new Date(agora.getTime() - 73 * H), agora)).toBe(false);
    expect(limitesDaJanela(agora)).toEqual({ de: new Date(agora.getTime() - 72 * H), ate: new Date(agora.getTime() - 24 * H) });
  });

  it('das 9h (inclusive) às 20h (exclusive) no relógio do consultório', () => {
    expect([8 * 60 + 59, 9 * 60, 19 * 60 + 59, 20 * 60].map(noHorarioDoEnvio)).toEqual([false, true, true, false]);
  });

  it('uma pesquisa a cada 90 dias (qualquer situação da anterior); a pesquisa vale 14 dias', () => {
    expect(DIAS_ENTRE_PESQUISAS).toBe(90);
    expect(DIAS_DE_PRAZO).toBe(14);
    expect(dentroDos90Dias(null, agora)).toBe(false);
    expect(dentroDos90Dias(new Date(agora.getTime() - 89 * DIA), agora)).toBe(true);
    expect(dentroDos90Dias(new Date(agora.getTime() - 90 * DIA), agora)).toBe(false);
  });
});

describe('textos (§6 da spec)', () => {
  it('a pergunta, a identificação e os botões', () => {
    const M = MSG_NPS.paciente;
    expect(M.pergunta('Débora Silva')).toBe('De 0 a 10, quanto você recomendaria o atendimento de Débora Silva a um amigo?');
    expect(M.identificada).toContain('Sua resposta é vista pela sua nutricionista');
    expect([M.enviar, M.agoraNao]).toEqual(['Enviar', 'Agora não']);
    expect(MSG_NPS.configuracao.rotulo).toBe('Enviar pesquisa de satisfação (NPS)');
    expect(MSG_NPS.relatorio.aba).toBe('Satisfação (NPS)');
    expect(MSG_NPS.relatorio.nps(25)).toBe('NPS +25');
    expect(MSG_NPS.relatorio.nps(-10)).toBe('NPS -10');
    expect(MSG_NPS.relatorio.nps(null)).toBe('NPS: sem respostas no período');
  });

  it('o e-mail e o push são neutros: sem nota, consulta nem dado de saúde', () => {
    const corpo = MSG_NPS.email.corpo('Ana', 'Consultório Debby');
    for (const t of [corpo, MSG_NPS.push, MSG_NPS.email.assunto]) expect(t).not.toMatch(/nota|consulta|\d{2}\/\d{2}/i);
  });
});
