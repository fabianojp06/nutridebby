import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ConteudoLigado, ListaLigada } from '@/modules/plano-alimentar/tipos';
import type { EstadoEditor } from './estado';
import { PreviaDoPaciente } from './previa-do-paciente';

const TODOS = [0, 1, 2, 3, 4, 5, 6];
const porCem = { kcal: 200, proteina: 1, carboidrato: 1, lipidio: 1, fibra: 1, sodioMg: 1 };
const item = (id: string, nome: string, substituiItemId: string | null = null) => ({ id, foodId: id, nome, fonte: 'taco', porCem, medida: null, medidas: [], qtdTexto: '', quantidadeTexto: '100', substituiItemId });
const refeicao = (id: string, nome: string, diasSemana = TODOS) => ({ id, nome, horario: '12:00', observacao: '', descricao: '', diasSemana, itens: [item(`${id}-a`, 'Arroz'), item(`${id}-b`, 'Pão francês', `${id}-a`)], receita: null });
const estado = (o: object = {}) => ({ titulo: 'Plano', metaTexto: '', modo: 'calculado', mostrarCalorias: true, orientacoes: '', refeicoes: [refeicao('r1', 'Almoço')], ...o }) as unknown as EstadoEditor;
const lista = { id: 'l1', nome: 'Frutas', orientacao: 'Escolha uma.', grupos: [{ nome: 'Grupo 1', itens: [{ nome: 'Banana', quantidadeG: 50, medidaCaseiraTxt: null, porCem }] }] } as unknown as ListaLigada;
const conteudo = (id: string, titulo: string, situacao: string) => ({ id, contentId: id, titulo, tipo: 'receita', situacao }) as unknown as ConteudoLigado;
const ver = (e: EstadoEditor, ligados: { listas: ListaLigada[]; conteudos: ConteudoLigado[] } = { listas: [], conteudos: [] }) =>
  renderToStaticMarkup(createElement(PreviaDoPaciente, { estado: e, seloIa: false, ligados })).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('PreviaDoPaciente: o que o paciente recebe', () => {
  it('o total do dia só com as calorias à mostra, sem somar a substituição; "ou" com inicial minúscula', () => {
    expect(ver(estado())).toContain('Total do dia: 200 kcal');
    expect(ver(estado())).toContain('ou pão francês, 100 g');
    expect(ver(estado({ mostrarCalorias: false }))).not.toContain('kcal');
  });
  it('com dias diferentes, um total por grupo de dias', () => {
    const t = ver(estado({ refeicoes: [refeicao('r1', 'Almoço'), refeicao('r2', 'Jantar', [1, 2, 3, 4, 5])] }));
    expect(t.match(/Total do dia/g)).toHaveLength(2);
    expect(t).toContain('Total do dia: 400 kcal');
  });
  it('as listas ligadas e só os conteúdos publicados', () => {
    const ligados = { listas: [lista], conteudos: [conteudo('c1', 'Bolo de banana', 'publicado'), conteudo('c2', 'Receita em rascunho', 'nao_publicado')] };
    const t = ver(estado(), ligados);
    for (const x of ['Ligado ao seu plano', 'Frutas', 'Escolha uma.', '50 g · 100 kcal', 'Bolo de banana']) expect(t).toContain(x);
    expect(t).not.toContain('Receita em rascunho');
    expect(ver(estado({ mostrarCalorias: false }), ligados)).not.toContain('kcal');
    expect(ver(estado())).not.toContain('Ligado ao seu plano');
  });
});
