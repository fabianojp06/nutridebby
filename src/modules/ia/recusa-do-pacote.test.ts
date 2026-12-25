import { describe, expect, it } from 'vitest';
import type { AlimentoEncontrado } from '@/modules/alimentos/busca';
import { novoCatalogo } from './ferramentas-alimentos';
import { lerPacote, lerPacoteComRecusa } from './modelos-job';

const alimento: AlimentoEncontrado = {
  id: '00000000-0000-4000-8000-000000000001', nome: 'Alimento 1', nomeOriginal: null, grupo: 'G', fonte: 'taco', origem: 'TACO', micros: {},
  porCem: { kcal: 100, proteinaG: 1, carboidratoG: 1, lipidioG: 1, fibraG: 1 }, medidas: [{ id: null, origem: 'IBGE', nome: 'unidade', plural: 'unidades', gramas: 50 }],
};
const cat = (() => {
  const c = novoCatalogo();
  c.porLocal.set('A1', alimento);
  c.localDe.set(alimento.id, 'A1');
  return c;
})();
const plano = (extra: object = {}) => ({ titulo: 'Plano', meta_kcal: null, orientacoes: '', refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [{ alimento: 'A1', gramas: 100, medida: null, substitui: null }] }], ...extra });
const anamnese = { nome: 'Primeira consulta', perguntas: [{ tipo: 'texto_curto', rotulo: 'Qual é o seu objetivo?', obrigatoria: true, unidade: null, opcoes: null }] };
const pacote = (extra: object = {}) => JSON.stringify({ planos: [plano(), plano({ titulo: 'Plano B' })], anamnese, ...extra });

describe('lerPacoteComRecusa (diagnóstico, RNF-104): o motivo é um código, nunca o conteúdo da resposta', () => {
  it('texto que não é JSON, ou JSON que não é objeto → json_invalido', () => {
    expect(lerPacoteComRecusa('{"planos": [', cat)).toEqual({ ok: false, recusa: 'json_invalido' });
    expect(lerPacoteComRecusa('null', cat)).toEqual({ ok: false, recusa: 'json_invalido' });
  });

  it('sem a lista de planos, com planos a menos ou a mais, ou sem anamnese: um código para cada', () => {
    expect(lerPacoteComRecusa(JSON.stringify({ anamnese }), cat)).toEqual({ ok: false, recusa: 'planos_ausentes' });
    expect(lerPacoteComRecusa(JSON.stringify({ planos: [plano()], anamnese }), cat)).toEqual({ ok: false, recusa: 'planos_1' });
    expect(lerPacoteComRecusa(JSON.stringify({ planos: [plano(), plano(), plano()], anamnese }), cat)).toEqual({ ok: false, recusa: 'planos_3' });
    expect(lerPacoteComRecusa(JSON.stringify({ planos: [plano(), plano()] }), cat)).toEqual({ ok: false, recusa: 'anamnese_ausente' });
  });

  it('plano ruim: o número do plano e o motivo dele; plano sem refeição válida tem o seu código', () => {
    const ruim = JSON.stringify({ planos: [plano(), plano({ titulo: '' })], anamnese });
    expect(lerPacoteComRecusa(ruim, cat)).toEqual({ ok: false, recusa: 'plano_2:titulo_vazio' });
    const vazio = JSON.stringify({ planos: [plano({ refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [{ alimento: 'A99', gramas: 100, medida: null, substitui: null }] }] }), plano()], anamnese });
    expect(lerPacoteComRecusa(vazio, cat)).toEqual({ ok: false, recusa: 'plano_1:sem_refeicoes:item_alimento=1,id_a9=1,refeicao_sem_principal=1' });
  });

  it('anamnese inválida: só os nomes dos campos com erro', () => {
    const l = lerPacoteComRecusa(pacote({ anamnese: { nome: '', perguntas: [] } }), cat);
    expect(l.ok).toBe(false);
    expect(!l.ok && l.recusa).toMatch(/^anamnese:/);
  });

  it('pacote bom passa, e lerPacote devolve o mesmo pacote', () => {
    const l = lerPacoteComRecusa(pacote(), cat);
    expect(l.ok).toBe(true);
    const igual = lerPacote(pacote(), cat);
    expect(igual?.planos).toEqual(l.ok ? l.pacote.planos : null); // o id de cada pergunta é novo a cada leitura
    expect(igual?.anamnese.perguntas).toHaveLength(1);
    expect(lerPacote('{"planos": [', cat)).toBeNull();
  });
});
