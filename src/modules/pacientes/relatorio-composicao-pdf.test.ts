import { describe, expect, it, vi } from 'vitest';
import { paginasDoPdf, textoDoPdf, textosPorPagina } from '../../../test/pdf';
import { renderizarRelatorioComposicao } from './relatorio-composicao-pdf';
import { linha } from '../../../test/relatorio-composicao';
import { montarRelatorio, ORIENTACAO_LINHAS_MAX, ORIENTACAO_MAX, type LinhaParaRelatorio } from './relatorio-composicao-regras';

const TODAS = ['pescoco', 'ombro', 'peitoral', 'braco_relaxado_d', 'braco_relaxado_e', 'braco_contraido_d', 'braco_contraido_e', 'antebraco_d', 'antebraco_e', 'punho_d', 'punho_e', 'cintura', 'abdome', 'quadril', 'coxa_d', 'coxa_e', 'coxa_proximal_d', 'coxa_proximal_e', 'panturrilha_d', 'panturrilha_e'];

function cenario(o: { gordura: boolean; completo?: boolean; n?: number }) {
  const linhas: LinhaParaRelatorio[] = [];
  const n = o.n ?? 5;
  for (let i = 0; i < n; i++) {
    const circ = Object.fromEntries(TODAS.map((id, k) => [id, 30 + k + (n - 1 - i) * 0.5]));
    linhas.push(
      linha({
        data: `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
        pesoKg: 70 - i,
        percGordura: 34.3 - i * 1.2,
        circunferencias: o.completo === false ? {} : circ,
        bioimpedancia: { massa_magra_kg: 46 + i * 0.4, massa_gorda_kg: 24 - i * 1.1, agua_kg: 35.2, peso_muscular_kg: 44.8, gordura_visceral_nivel: 8, idade_metabolica: 41, equipamento: 'Balança de teste' },
      }),
    );
  }
  const r = montarRelatorio({ linhas, nascimento: null, avaliacaoId: linhas[n - 1].id, incluirGordura: o.gordura });
  if (!r.ok) throw new Error('cenário');
  return r.relatorio;
}
const dados = (relatorio: ReturnType<typeof cenario>, orientacao: string | null = null) => ({
  relatorio,
  marca: { nome: 'Consultório Debby', nutricionista: 'Debby Silva', crn: 'CRN-4 12345', logo: null },
  paciente: 'Ana Souza',
  geradoEm: '14/12/2026',
  orientacao,
});

describe('PDF do relatório de composição corporal', () => {
  it('3 folhas A4, com o conteúdo do modelo na ordem, rodapés e sem NaN, undefined ou classificação', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pdf = await renderizarRelatorioComposicao(dados(cenario({ gordura: true }), 'Beba mais água e volte em 30 dias.'));
    expect(aviso).not.toHaveBeenCalled();
    aviso.mockRestore();
    expect(paginasDoPdf(pdf)).toBe(3);
    const t = textoDoPdf(pdf);
    const em = (s: string) => t.indexOf(s);
    const ordem = ['Relatório de composição corporal', 'Resumo da avaliação atual', 'Composição do peso', 'Outros dados do equipamento', 'Diferença entre avaliações', 'Mapa de medidas corporais', 'Todas as medidas', 'Evolução: massa magra e massa gorda', 'Orientação da nutricionista'];
    for (const s of ordem) expect(em(s), s).toBeGreaterThan(-1);
    expect(ordem.map(em)).toEqual([...ordem.map(em)].sort((a, b) => a - b));
    for (const s of ['Consultório Debby', 'Debby Silva', 'CRN-4 12345', 'Ana Souza', 'Balança de teste', '% de gordura', 'Folha 1 de 3', 'Folha 2 de 3', 'Folha 3 de 3', 'Gerado em 14/12/2026', 'Beba mais água e volte em 30 dias.', 'Valores como digitados do equipamento; não é diagnóstico.', 'A interpretação é da nutricionista.', 'Pescoço', 'Panturrilha E', 'nível 8', '41 anos']) expect(t, s).toContain(s);
    expect(t).not.toMatch(/NaN|undefined/);
    expect(t).not.toMatch(/,\d{5,}/); // nenhum número com resto de ponto flutuante
    expect(t).not.toMatch(/normal|ideal|elevad|saudável|risco/i);
    // o rodapé de cada folha dentro da página
    for (const textos of textosPorPagina(pdf)) expect(textos.some((x) => x.texto.startsWith('Folha '))).toBe(true);
  });

  it('sem "Incluir % de gordura": nenhum % de gordura no documento', async () => {
    const pdf = await renderizarRelatorioComposicao(dados(cenario({ gordura: false })));
    expect(paginasDoPdf(pdf)).toBe(3);
    const t = textoDoPdf(pdf);
    expect(t).not.toContain('% de gordura');
    expect(t).not.toContain('Orientação da nutricionista'); // opcional: sem texto, sem a caixa
  });

  it('só com bioimpedância (sem circunferências): continua em 3 folhas e não inventa o mapa', async () => {
    const pdf = await renderizarRelatorioComposicao(dados(cenario({ gordura: true, completo: false })));
    expect(paginasDoPdf(pdf)).toBe(3);
    const t = textoDoPdf(pdf);
    expect(t).toContain('Esta avaliação não tem circunferências.');
    expect(t).not.toContain('Todas as medidas');
  });

  it('orientação no limite (1500 caracteres em 20 linhas) e as 20 circunferências: ainda 3 folhas', async () => {
    const texto = Array.from({ length: ORIENTACAO_LINHAS_MAX }, (_, i) => `linha ${String(i).padStart(2, '0')} ${'x'.repeat(68)}`).join('\n').slice(0, ORIENTACAO_MAX);
    const pdf = await renderizarRelatorioComposicao(dados(cenario({ gordura: true }), texto));
    expect(paginasDoPdf(pdf)).toBe(3);
    expect(textoDoPdf(pdf)).toContain('linha 19');
    const longa = 'palavra '.repeat(187).trim(); // 1500 caracteres numa linha só, quebrada pela largura
    expect(paginasDoPdf(await renderizarRelatorioComposicao(dados(cenario({ gordura: true }), longa)))).toBe(3);
  });

  it('30 avaliações com orientação no limite: exatamente 3 folhas, as últimas 12 no gráfico e um só "Folha 3 de 3"', async () => {
    const texto = Array.from({ length: ORIENTACAO_LINHAS_MAX }, (_, i) => `linha ${String(i).padStart(2, '0')} ${'x'.repeat(68)}`).join('\n').slice(0, ORIENTACAO_MAX);
    const pdf = await renderizarRelatorioComposicao(dados(cenario({ gordura: true, n: 30 }), texto));
    expect(paginasDoPdf(pdf)).toBe(3);
    const t = textoDoPdf(pdf);
    expect(t.match(/Folha 3 de 3/g)).toHaveLength(1);
    expect(t).toContain('Últimas 12 avaliações do mesmo método e da mesma fase (de 30).');
  });

  it('sem método (nenhum), a faixa não diz "Nenhum"; sem as massas, não sobra título solto', async () => {
    const l = [linha({ data: '2026-01-10', metodoComposicao: 'nenhum', percGordura: null, bioimpedancia: {}, circunferencias: { cintura: 80 } })];
    const r = montarRelatorio({ linhas: l, nascimento: null, avaliacaoId: l[0].id, incluirGordura: true });
    if (!r.ok) throw new Error();
    const t = textoDoPdf(await renderizarRelatorioComposicao(dados(r.relatorio)));
    expect(t).not.toContain('Nenhum');
    expect(t).not.toMatch(/Evolução(?!:)/);
  });

  it('o texto digitado passa por paraWinAnsi (emoji vira "?"), nunca quebra o PDF', async () => {
    const pdf = await renderizarRelatorioComposicao(dados(cenario({ gordura: true }), 'Ótimo 😀 progresso'));
    expect(textoDoPdf(pdf)).toContain('Ótimo ? progresso');
  });
});
