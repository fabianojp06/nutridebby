import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { comItem } from '../../../../../../test/formulas';
import { ATIVIDADES, FATORES_INJURIA, FORMULAS, REGRA_DE_BOLSO, TETO_FATOR_COM_ATIVIDADES } from '@/modules/pacientes/formulas-gasto';
import { MSG_GASTO } from '@/modules/pacientes/gasto-constantes';
import { CalculoForm, type MedidasDoForm } from './calculo-form';

/**
 * Plano 21 (T11): a marcação do formulário do gasto. Sem DOM (ambiente node): o que depende de clique (filtro, foco) é
 * conferido na marcação e nas funções puras; o comportamento no navegador fica para o E2E. `.test.ts` com `createElement`.
 */
const vazias: MedidasDoForm = { id: null, dataTexto: null, pesoKg: null, alturaCm: null, pesoEstimado: false, alturaEstimada: false, fase: null, idadeGestacionalDias: null };
const comAvaliacao: MedidasDoForm = { ...vazias, id: 'a1', dataTexto: '17/11/2026', pesoKg: 76, alturaCm: 172, pesoEstimado: true };
const acao = async () => ({});
const html = (extra: Partial<Parameters<typeof CalculoForm>[0]> = {}) =>
  renderToStaticMarkup(createElement(CalculoForm, { acao, sexo: 'F', idade: 41, medidas: comAvaliacao, mlg: null, abaInicial: 'adulto', linkAvaliacao: '/x#nova-avaliacao', ...extra }));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('tela do gasto energético (T11)', () => {
  it('só as fórmulas validadas na tabela, com caption, th scope e contêiner rolável focável', () => {
    const h = html();
    for (const f of FORMULAS) expect(h.includes(f.nome), f.id).toBe(f.validada);
    expect(h).toContain('<caption class="sr-only">Comparação das fórmulas</caption>');
    expect(h).toMatch(/role="region"[^>]*tabindex="0"/);
    expect(h).toContain('scope="col"');
    expect(h).toContain('scope="row"');
  });

  it('o filtro é um radiogroup com Adulto e Atleta, sem <form> aninhado nem navegação', () => {
    const h = html();
    expect(h).toContain('role="radiogroup"');
    expect(h).toContain(MSG_GASTO.filtroLegenda);
    expect(h.match(/<form/g)).toHaveLength(1);
    expect(h).toMatch(/name="aba" checked="" value="adulto"/);
    expect(html({ abaInicial: 'atleta' })).toMatch(/name="aba" checked="" value="atleta"/);
  });

  it('Tinsley só na aba Atleta (quando validada) e role="status" sempre montado', async () => {
    await comItem(FORMULAS, 'tinsley_peso', { validada: true }, () => {
      expect(html({ abaInicial: 'adulto' })).not.toContain('Tinsley, com peso (2019)');
      expect(html({ abaInicial: 'atleta' })).toContain('Tinsley, com peso (2019)');
    });
    expect(html()).toContain('role="status"');
  });

  it('"(estimado)" no peso enquanto o valor é o da avaliação; sem avaliação, o link "Registrar avaliação"', () => {
    expect(texto(html())).toContain('Peso (kg) (estimado)');
    expect(texto(html({ medidas: { ...comAvaliacao, pesoEstimado: false } }))).not.toContain('(estimado)');
    const vazio = html({ medidas: vazias });
    expect(vazio).toContain('href="/x#nova-avaliacao"');
    expect(texto(vazio)).toContain(MSG_GASTO.registrarAvaliacao);
    expect(html()).not.toContain('Registrar avaliação');
  });

  it('ids ocultos das avaliações; MLG com a origem sempre visível quando há fórmula de MLG validada', async () => {
    const mlg = { id: 'm1', mlgKg: 58.4, texto: MSG_GASTO.origemMlg('58,4', '10/11/2026', 'dobras', 'Jackson e Pollock, 7 dobras (1978)') };
    const h = html({ mlg });
    expect(h).toContain('name="anthropometryId" value="a1"');
    expect(h).toContain('name="mlgAnthropometryId" value="m1"');
    expect(h).not.toContain('Massa livre de gordura'); // nenhuma fórmula de MLG validada hoje
    await comItem(FORMULAS, 'katch_mcardle', { validada: true }, () => {
      const c = html({ mlg });
      expect(texto(c)).toContain('Massa livre de gordura: 58,4 kg, da avaliação de 10/11/2026 (dobras — Jackson e Pollock, 7 dobras (1978))');
      expect(c).toContain('Katch-McArdle (1996)');
      // sem avaliação com composição: o motivo, na linha da fórmula
      expect(texto(html({ mlg: null }))).toContain('Precisa de uma avaliação com composição corporal.');
    });
  });

  it('EER: nível obrigatório e o texto de que fator, atividades e injúria não se aplicam; fator desabilitado', async () => {
    await comItem(FORMULAS, 'eer_2005', { validada: true }, () => {
      const h = html();
      expect(h).toContain('name="nivel"');
      expect(texto(h)).toContain(MSG_GASTO.eerTotal);
      expect(texto(h)).toContain(MSG_GASTO.escolhaNivel); // linha do EER enquanto o nível não foi escolhido
      expect(texto(html({ idade: 19 }))).not.toContain(MSG_GASTO.precisa19Anos);
      expect(texto(html({ idade: 18 }))).toContain(MSG_GASTO.precisa19Anos);
    });
    expect(html()).not.toContain('name="nivel"');
  });

  it('"Atividades físicas", "Fator de injúria" e "Regra de bolso" só aparecem com a lista validada', async () => {
    const h = html();
    expect(h).not.toContain(MSG_GASTO.atividadesTitulo);
    expect(h).not.toContain('Fator de injúria');
    expect(h).not.toContain(MSG_GASTO.regraTitulo);
    await comItem(ATIVIDADES, 'musculacao', { validada: true }, async () => {
      // atividade validada sem o teto validado: a seção não aparece (o servidor também recusa)
      expect(html()).not.toContain(MSG_GASTO.atividadesTitulo);
      await comItem([TETO_FATOR_COM_ATIVIDADES], 'teto_fator_atividades', { validada: true }, () => {
        const a = html();
        expect(a).toContain(MSG_GASTO.atividadesTitulo);
        expect(a).toContain(MSG_GASTO.incluirAtividade);
        expect(texto(a)).toContain(MSG_GASTO.semExercicioNoFator('1,40'));
      });
    });
    await comItem(FATORES_INJURIA, 'cirurgia_eletiva', { validada: true }, () => {
      const a = html();
      expect(a).toContain('Fator de injúria');
      expect(texto(a)).toContain(MSG_GASTO.incluirInjuria);
    });
    await comItem([REGRA_DE_BOLSO], 'regra_de_bolso', { validada: true }, () => {
      expect(texto(html())).toContain(MSG_GASTO.regraTitulo);
    });
    expect(html()).not.toContain(MSG_GASTO.regraTitulo);
  });

  it('a "Energia para o objetivo" aparece fora do EER, sem texto de conduta', () => {
    const h = html();
    expect(texto(h)).toContain(MSG_GASTO.objetivoTitulo);
    expect(h).toContain('name="pesoDesejadoKg"');
    expect(h).toContain('name="prazoDias"');
    expect(texto(h)).not.toMatch(/recomendad|ideal|diagnóstic/i);
  });
});
