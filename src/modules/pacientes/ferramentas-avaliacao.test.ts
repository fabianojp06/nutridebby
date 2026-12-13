import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { entradaDoFormulario, listarAntropometrias, registrarAntropometria } from './antropometria';
import { comItem } from '../../../test/formulas';
import { MSG_ANTROPO } from './antropometria-constantes';
import {
  ANO_CHUMLEA,
  classificarImc,
  estimarAlturaChumlea,
  estimarPesoChumlea,
  faixaDePesoPeloImc,
  faseDaAvaliacao,
  fasePadrao,
  gestacao,
  LADO_DE_CHUMLEA,
  metodoDaAvaliacao,
  POPULACAO_CHUMLEA,
  rcq,
  REFERENCIAS,
  superficieCorporal,
  trimestreDaIdadeGestacional,
  type IdFerramenta,
} from './ferramentas-avaliacao';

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
      // o serviço do Plano 21 (T4) grava o método derivado do formato antigo: protocolo fora de jp3/jp7 → "nenhum"
      expect(a).toMatchObject({ protocolo: 'nenhum', percGordura: null, metodoComposicao: 'nenhum' });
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

/**
 * Plano 21 (US-335, US-336, RN-339 a RN-341): as ferramentas da avaliação, puras. Todas nascem `validada: false` (C-332):
 * os testes ligam a referência pelo `comItem` (`test/formulas.ts`), e com o padrão cada uma devolve `null`.
 */
const LISTA_REFERENCIAS = Object.values(REFERENCIAS);

/** Liga as referências pedidas (todas, sem argumento) durante `fn`, uma por uma, pelo `comItem`. */
async function comReferencias(fn: () => void, ids: readonly IdFerramenta[] = LISTA_REFERENCIAS.map((r) => r.id)): Promise<void> {
  const [primeira, ...resto] = ids;
  if (primeira === undefined) return fn();
  await comItem(LISTA_REFERENCIAS, primeira, { validada: true }, () => comReferencias(fn, resto));
}

/** Desliga as referências pedidas durante `fn` (as ligadas em 13/12/2026 voltam a `null`). */
async function semReferencias(fn: () => void, ids: readonly IdFerramenta[]): Promise<void> {
  const [primeira, ...resto] = ids;
  if (primeira === undefined) return fn();
  await comItem(LISTA_REFERENCIAS, primeira, { validada: false }, () => semReferencias(fn, resto));
}
const LIGADAS_NA_P08: readonly IdFerramenta[] = ['imc_oms', 'imc_lipschitz', 'rcq_oms', 'faixa_peso', 'mosteller'];

describe('REFERENCIAS (C-332, AF-D34)', () => {
  it('as 8 ferramentas, versão 1, com o texto da referência; 5 ligadas na P-08 (13/12/2026), Chumlea e o ganho gestacional desligados', () => {
    expect(Object.keys(REFERENCIAS).sort()).toEqual(['chumlea_altura', 'chumlea_peso', 'faixa_peso', 'ganho_gestacional', 'imc_lipschitz', 'imc_oms', 'mosteller', 'rcq_oms']);
    for (const [id, r] of Object.entries(REFERENCIAS)) {
      expect(r.id, id).toBe(id);
      expect(r.validada, id).toBe(LIGADAS_NA_P08.includes(id as IdFerramenta));
      expect(r.versao, id).toBe(1);
      expect(r.texto.trim(), id).not.toBe('');
    }
  });

  it('desligadas (as 3 do padrão e as 5 desligadas pelo comItem), todas devolvem null', () => semReferencias(() => {
    expect(classificarImc(27.3, 'adulto')).toBeNull();
    expect(classificarImc(23, 'idoso')).toBeNull();
    expect(rcq(88, 100, 'F')).toBeNull();
    expect(rcq(88, null, 'F')).toBeNull();
    expect(faixaDePesoPeloImc(170, 'adulto')).toBeNull();
    expect(faixaDePesoPeloImc(170, 'idoso')).toBeNull();
    expect(superficieCorporal(70, 170)).toBeNull();
    expect(estimarAlturaChumlea(52, 70, 'F')).toBeNull();
    expect(estimarPesoChumlea({ joelhoCm: 52, bracoRelaxadoCm: 28, panturrilhaCm: 33, subescapularMm: 15, idade: 70, sexo: 'F' })).toBeNull();
    expect(estimarPesoChumlea({ joelhoCm: 52, bracoRelaxadoCm: null, panturrilhaCm: 33, subescapularMm: 15, idade: 70, sexo: 'F' })).toBeNull();
    expect(gestacao({ idadeGestacionalDias: 150, pesoPreKg: 60, pesoAtualKg: 66.2, alturaCm: 158 })).toBeNull();
  }, LIGADAS_NA_P08));
});

describe('classificarImc (RN-339)', () => {
  it('adulto pela OMS (2000), idoso por Lipschitz (1994), gestante nunca', () =>
    comReferencias(() => {
      expect(classificarImc(27.3, 'adulto')).toEqual({ faixa: 'Sobrepeso', texto: 'Classificação segundo a OMS (2000): Sobrepeso' });
      expect(classificarImc(23, 'idoso')).toEqual({ faixa: 'Eutrofia', texto: 'Classificação segundo Lipschitz (1994), usada para pessoas com 60 anos ou mais: Eutrofia' });
      expect(classificarImc(23, 'gestante')).toBeNull();
    }));

  it('os cortes do adulto, com o IMC de 2 casas (o que a tela mostra)', () =>
    comReferencias(() => {
      const faixa = (v: number) => classificarImc(v, 'adulto')?.faixa;
      expect(faixa(18.4)).toBe('Baixo peso');
      expect(faixa(18.5)).toBe('Eutrofia');
      expect(faixa(24.9)).toBe('Eutrofia');
      expect(faixa(24.96)).toBe('Eutrofia'); // aparece 24,96, abaixo de 25
      expect(faixa(29.9)).toBe('Sobrepeso');
      expect(faixa(30)).toBe('Obesidade grau I');
      expect(faixa(35)).toBe('Obesidade grau II');
      expect(faixa(40)).toBe('Obesidade grau III');
    }));

  it('os cortes do idoso', () =>
    comReferencias(() => {
      const faixa = (v: number) => classificarImc(v, 'idoso')?.faixa;
      expect(faixa(21.9)).toBe('Baixo peso');
      expect(faixa(22)).toBe('Eutrofia');
      expect(faixa(27)).toBe('Eutrofia');
      expect(faixa(27.1)).toBe('Sobrepeso');
    }));

  it('a classificação usa o mesmo IMC de 2 casas que a tela mostra (fronteiras da OMS)', () =>
    comReferencias(() => {
      const faixa = (v: number) => classificarImc(v, 'adulto')?.faixa;
      expect(faixa(18.49)).toBe('Baixo peso');
      expect(faixa(18.5)).toBe('Eutrofia');
      expect(faixa(18.504)).toBe('Eutrofia'); // 18,50
      expect(faixa(24.95)).toBe('Eutrofia');
      expect(faixa(24.999)).toBe('Sobrepeso'); // aparece 25,00
      expect(faixa(25.04)).toBe('Sobrepeso');
      expect(faixa(29.96)).toBe('Sobrepeso');
      expect(faixa(30.04)).toBe('Obesidade grau I');
      expect(faixa(34.96)).toBe('Obesidade grau I');
      expect(faixa(35.04)).toBe('Obesidade grau II');
      expect(faixa(39.96)).toBe('Obesidade grau II');
      expect(faixa(40.04)).toBe('Obesidade grau III');
    }));

  it('a classificação do idoso usa o mesmo IMC de 2 casas que a tela mostra (fronteiras de Lipschitz)', () =>
    comReferencias(() => {
      const faixa = (v: number) => classificarImc(v, 'idoso')?.faixa;
      expect(faixa(21.96)).toBe('Baixo peso'); // aparece 21,96, abaixo de 22
      expect(faixa(21.999)).toBe('Eutrofia'); // aparece 22,00
      expect(faixa(22)).toBe('Eutrofia');
      expect(faixa(27)).toBe('Eutrofia');
      expect(faixa(27.004)).toBe('Eutrofia'); // aparece 27,00
      expect(faixa(27.04)).toBe('Sobrepeso'); // aparece 27,04, acima de 27
    }));

  it('cada fase depende só da própria referência', async () => {
    await semReferencias(() => {
      expect(classificarImc(27.3, 'adulto')).not.toBeNull();
      expect(classificarImc(23, 'idoso')).toBeNull();
    }, ['imc_lipschitz']);
    await semReferencias(() => {
      expect(classificarImc(27.3, 'adulto')).toBeNull();
      expect(classificarImc(23, 'idoso')).not.toBeNull();
    }, ['imc_oms']);
  });
});

describe('rcq (RN-339)', () => {
  it('mulher 88/100: acima do ponto de corte de 0,85', () =>
    comReferencias(() => {
      expect(rcq(88, 100, 'F')).toEqual({
        valor: 0.88,
        corte: 0.85,
        posicao: 'acima',
        texto: 'Relação cintura/quadril: 0,88. Ponto de corte da OMS (2008) para mulheres: 0,85. O valor está acima do ponto de corte.',
      });
    }));

  it('homem: corte de 0,90; abaixo e no ponto de corte (pelo valor de 2 casas)', () =>
    comReferencias(() => {
      expect(rcq(85, 100, 'M')).toMatchObject({ posicao: 'abaixo', texto: 'Relação cintura/quadril: 0,85. Ponto de corte da OMS (2008) para homens: 0,90. O valor está abaixo do ponto de corte.' });
      expect(rcq(90.04, 100, 'M')).toMatchObject({ posicao: 'no', texto: 'Relação cintura/quadril: 0,90. Ponto de corte da OMS (2008) para homens: 0,90. O valor está no ponto de corte.' });
    }));

  it('sem cintura ou sem quadril: o texto que pede as duas; sem sexo: null', () =>
    comReferencias(() => {
      expect(rcq(88, null, 'F')).toEqual({ faltando: 'Para a relação cintura/quadril, informe a cintura e o quadril.' });
      expect(rcq(null, 100, 'M')).toEqual({ faltando: 'Para a relação cintura/quadril, informe a cintura e o quadril.' });
      expect(rcq(88, 100, null)).toBeNull();
    }));
});

describe('rcq: só para adultos (OMS 2008)', () => {
  it('gestante e menor de 18 anos: indisponível (null), como o IMC e a faixa de peso da gestante', () =>
    comReferencias(() => {
      expect(rcq(88, 100, 'F', { fase: 'gestante', idade: 30 })).toBeNull();
      expect(rcq(88, 100, 'F', { fase: 'adulto', idade: 17 })).toBeNull();
      expect(rcq(88, 100, 'M', { fase: 'adulto', idade: 12 })).toBeNull();
      expect(rcq(88, null, 'F', { fase: 'gestante', idade: 30 })).toBeNull();
    }));

  it('adulto (18 anos ou mais), idoso e idade ainda desconhecida: calcula', () =>
    comReferencias(() => {
      expect(rcq(88, 100, 'F', { fase: 'adulto', idade: 18 })).toMatchObject({ valor: 0.88, posicao: 'acima' });
      expect(rcq(88, 100, 'F', { fase: 'idoso', idade: 70 })).toMatchObject({ valor: 0.88 });
      expect(rcq(88, 100, 'F', { fase: 'adulto', idade: null })).toMatchObject({ valor: 0.88 });
    }));
});

describe('faixaDePesoPeloImc (RN-339, AF-D11)', () => {
  it('adulto com 1,70 m: de 53,5 a 72,0 kg pela OMS', () =>
    comReferencias(() => {
      const r = faixaDePesoPeloImc(170, 'adulto');
      expect(r?.texto).toBe('Faixa de peso pelo IMC: de 53,5 a 72,0 kg (IMC de 18,5 a 24,9, OMS)');
      expect(r?.deKg).toBeCloseTo(53.465, 6);
      expect(r?.ateKg).toBeCloseTo(71.961, 6);
    }));

  it('idoso pela eutrofia de Lipschitz; gestante nunca', () =>
    comReferencias(() => {
      expect(faixaDePesoPeloImc(160, 'idoso')?.texto).toBe('Faixa de peso pelo IMC: de 56,3 a 69,1 kg (IMC de 22,0 a 27,0, Lipschitz)');
      expect(faixaDePesoPeloImc(160, 'gestante')).toBeNull();
    }));

  it('precisa da própria referência e da classificação da fase', async () => {
    await semReferencias(() => expect(faixaDePesoPeloImc(170, 'adulto')).toBeNull(), ['faixa_peso']);
    await semReferencias(() => expect(faixaDePesoPeloImc(170, 'adulto')).toBeNull(), ['imc_oms']);
    await semReferencias(() => expect(faixaDePesoPeloImc(170, 'idoso')).toBeNull(), ['imc_lipschitz']);
  });
});

describe('superficieCorporal (Mosteller, AF-D44)', () => {
  it('√(P × A / 3600), com 2 casas no texto', () =>
    comReferencias(() => {
      const r = superficieCorporal(70, 170);
      expect(r?.m2).toBeCloseTo(Math.sqrt((70 * 170) / 3600), 10);
      expect(r?.texto).toBe('Superfície corporal: 1,82 m² (Mosteller, 1987)');
    }));
});

describe('Chumlea (RN-340)', () => {
  it('altura pelo joelho, por sexo e idade (coeficientes de Chumlea, 1985)', () =>
    comReferencias(() => {
      expect(estimarAlturaChumlea(52, 70, 'M')).toBeCloseTo(64.19 - 0.04 * 70 + 2.02 * 52, 6);
      expect(estimarAlturaChumlea(52, 70, 'F')).toBeCloseTo(84.88 - 0.24 * 70 + 1.83 * 52, 6);
    }));

  it('peso com os quatro valores do lado da referência (coeficientes de Chumlea, 1988)', () =>
    comReferencias(() => {
      const base = { joelhoCm: 50, bracoRelaxadoCm: 28, panturrilhaCm: 33, subescapularMm: 15, idade: 72 };
      const m = estimarPesoChumlea({ ...base, sexo: 'M' });
      const f = estimarPesoChumlea({ ...base, sexo: 'F' });
      expect(m?.ok && m.pesoKg).toBeCloseTo(0.98 * 33 + 1.16 * 50 + 1.73 * 28 + 0.37 * 15 - 81.69, 6);
      expect(f?.ok && f.pesoKg).toBeCloseTo(1.27 * 33 + 0.87 * 50 + 0.98 * 28 + 0.4 * 15 - 62.35, 6);
    }));

  it('sem a medida do lado da referência: o erro exato, nunca o outro lado', () =>
    comReferencias(() => {
      expect(LADO_DE_CHUMLEA).toBe('e');
      const base = { joelhoCm: 50, bracoRelaxadoCm: 28, panturrilhaCm: 33, subescapularMm: 15, idade: 72, sexo: 'F' as const };
      expect(estimarPesoChumlea({ ...base, bracoRelaxadoCm: null })).toEqual({ ok: false, erro: 'Informe a circunferência do braço relaxado do lado esquerdo.' });
      expect(estimarPesoChumlea({ ...base, panturrilhaCm: null })).toEqual({ ok: false, erro: 'Informe a circunferência da panturrilha do lado esquerdo.' });
      expect(estimarPesoChumlea({ ...base, subescapularMm: null })).toEqual({ ok: false, erro: 'Informe a dobra subescapular do lado esquerdo.' });
      expect(estimarPesoChumlea({ ...base, joelhoCm: null })).toEqual({ ok: false, erro: 'Informe a altura do joelho.' });
    }));

  it('o aviso de cada estimativa traz o ano e a população dela (N-02)', () => {
    expect(MSG_ANTROPO.avisoChumlea(ANO_CHUMLEA.altura, POPULACAO_CHUMLEA.altura)).toBe(
      'Estimativa de Chumlea (1985), criada com pessoas de 60 a 90 anos, para quando não for possível medir.',
    );
    expect(MSG_ANTROPO.avisoChumlea(ANO_CHUMLEA.peso, POPULACAO_CHUMLEA.peso)).toBe(
      'Estimativa de Chumlea (1988), criada com pessoas de 65 a 104 anos, para quando não for possível medir.',
    );
  });

  it('altura e peso dependem cada um da própria referência', async () => {
    await comReferencias(() => {
      expect(estimarAlturaChumlea(52, 70, 'F')).not.toBeNull();
      expect(estimarPesoChumlea({ joelhoCm: 52, bracoRelaxadoCm: 28, panturrilhaCm: 33, subescapularMm: 15, idade: 70, sexo: 'F' })).toBeNull();
    }, ['chumlea_altura']);
  });
});

describe('gestação (US-336, RN-341)', () => {
  it('trimestre pela idade gestacional: até 13s6d, até 27s6d, depois', () => {
    expect(trimestreDaIdadeGestacional(7)).toBe(1);
    expect(trimestreDaIdadeGestacional(97)).toBe(1);
    expect(trimestreDaIdadeGestacional(98)).toBe(2);
    expect(trimestreDaIdadeGestacional(195)).toBe(2);
    expect(trimestreDaIdadeGestacional(196)).toBe(3);
    expect(trimestreDaIdadeGestacional(300)).toBe(3);
  });

  it('pré 60 kg, 1,58 m, atual 66,2 kg: IMC pré, ganho de 6,2 kg e a faixa de Surita et al. (2023)', () =>
    comReferencias(() => {
      const g = gestacao({ idadeGestacionalDias: 150, pesoPreKg: 60, pesoAtualKg: 66.2, alturaCm: 158 });
      expect(g).not.toBeNull();
      expect(g!.imcPre).toBeCloseTo(60 / 1.58 ** 2, 10);
      expect(g!.textoImcPre).toBe('IMC antes da gestação: 24,0. Classificação segundo a OMS (2000): Eutrofia');
      expect(g!.ganhoKg).toBeCloseTo(6.2, 10);
      expect(g!.textoGanho).toBe('Ganho até agora: 6,2 kg');
      expect(g!.faixaTotal).toEqual({ deKg: 8, ateKg: 12, texto: 'Faixa de ganho total na gestação segundo Surita et al. (2023): de 8 a 12 kg' });
      expect(g!.trimestre).toBe(2);
    }));

  it('a faixa de ganho pelo IMC pré (baixo peso, sobrepeso, obesidade)', () =>
    comReferencias(() => {
      const faixa = (pre: number) => gestacao({ idadeGestacionalDias: 100, pesoPreKg: pre, pesoAtualKg: pre + 3, alturaCm: 160 })?.faixaTotal?.texto;
      expect(faixa(45)).toBe('Faixa de ganho total na gestação segundo Surita et al. (2023): de 9,7 a 12,2 kg'); // 17,6
      expect(faixa(70)).toBe('Faixa de ganho total na gestação segundo Surita et al. (2023): de 7 a 9 kg'); // 27,3
      expect(faixa(85)).toBe('Faixa de ganho total na gestação segundo Surita et al. (2023): de 5 a 7,2 kg'); // 33,2
    }));

  it('sem a faixa de ganho validada, a faixa total é null; sem a OMS, nada', async () => {
    expect(gestacao({ idadeGestacionalDias: 150, pesoPreKg: 60, pesoAtualKg: 66.2, alturaCm: 158 })?.faixaTotal).toBeNull();
    await semReferencias(() => {
      expect(gestacao({ idadeGestacionalDias: 150, pesoPreKg: 60, pesoAtualKg: 66.2, alturaCm: 158 })).toBeNull();
    }, ['imc_oms']);
  });
});

describe('fasePadrao (US-336, RN-341)', () => {
  it('60 anos ou mais na data → idoso; sem nascimento → adulto', () => {
    expect(fasePadrao('1962-03-01', '2026-11-17')).toBe('idoso'); // 64 anos
    expect(fasePadrao('1966-11-18', '2026-11-17')).toBe('adulto'); // 59 anos
    expect(fasePadrao('1966-11-17', '2026-11-17')).toBe('idoso'); // 60 no dia
    expect(fasePadrao(null, '2026-11-17')).toBe('adulto');
  });
});
