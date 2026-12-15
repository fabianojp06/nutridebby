import { describe, expect, it } from 'vitest';
import { frase, laminaDe, valoresNoLimite } from '../../../test/laminas';
import { IDS_DOS_MODELOS, LIMITES_LAMINA, MARCADOR, MODELOS_DE_LAMINA, modeloPorId, RESSALVA_LAMINA, valoresPadrao } from './lamina-modelos';
import { contarMarcadores, limparTexto, PALAVRA_MAX, PALAVRA_MAX_GRADE, validarLamina } from './lamina-validacao';

/** Todos os textos de um valor de bloco, achatados. */
const textos = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(textos) : v && typeof v === 'object' ? Object.values(v).flatMap(textos) : []);

describe('modelos de lâmina (PD-136)', () => {
  it('7 modelos, ids únicos e na ordem da lista; cada um com título, rodapé e pelo menos um bloco de conteúdo', () => {
    expect(MODELOS_DE_LAMINA.map((m) => m.id)).toEqual([...IDS_DOS_MODELOS]);
    expect(MODELOS_DE_LAMINA).toHaveLength(7);
    for (const m of MODELOS_DE_LAMINA) {
      expect(m.blocos[0].tipo, m.id).toBe('titulo');
      expect(m.blocos.at(-1)!.tipo, m.id).toBe('rodape');
      expect(new Set(m.blocos.map((b) => b.id)).size, m.id).toBe(m.blocos.length);
      expect(m.blocos.some((b) => ['paragrafo', 'lista', 'destaque', 'tabela', 'grade'].includes(b.tipo)), m.id).toBe(true);
      expect(m.nome.length && m.descricao.length && m.icone.length).toBeTruthy();
    }
    expect(modeloPorId('trocas')?.nome).toBe('Trocas e substituições alimentares');
    expect(modeloPorId('outro')).toBeNull();
    expect(modeloPorId(undefined)).toBeNull();
  });

  it('o texto padrão de cada modelo valida (limites e caracteres) e vira a lâmina', () => {
    for (const m of MODELOS_DE_LAMINA) {
      const r = validarLamina(m, { blocos: valoresPadrao(m) });
      expect(r.ok, `${m.id}: ${JSON.stringify(!r.ok && r.erros)}`).toBe(true);
      if (r.ok) expect(r.lamina.titulo).toBe((m.blocos[0].padrao as { texto: string }).texto);
    }
  });

  it('cada modelo no LIMITE de todos os campos (itens e linhas no máximo) valida', () => {
    for (const m of MODELOS_DE_LAMINA) {
      const r = validarLamina(m, { blocos: valoresNoLimite(m) });
      expect(r.ok, `${m.id}: ${JSON.stringify(!r.ok && r.erros)}`).toBe(true);
    }
  });

  it('textos padrão conservadores: sem número, dose, unidade, promessa, alegação clínica nem nome de produto', () => {
    // palavra inteira com letras acentuadas (o \b do JS sem /u trata "á" como fronteira: o "g" de "gás" casaria)
    const proibido = /\d|(?<!\p{L})(mg|mcg|g|kg|ml|l|kcal|doses?|c[aá]psulas?|comprimidos? de|cura|curar|garant\p{L}*|emagre\p{L}*|perder peso|perda de peso|elimin\p{L}*|desintoxic\p{L}*|detox|queima\p{L}*|milagr\p{L}*|tratamento|tratar|previne|prevenir|imunidade|whey|creatina|col[aá]geno|vitaminas?|ômega|omega)(?!\p{L})/iu;
    for (const m of MODELOS_DE_LAMINA)
      for (const b of m.blocos) for (const t of textos(b.padrao)) expect(t, `${m.id}/${b.id}: ${t}`).not.toMatch(proibido);
  });

  it('suplementos sem dose nem nome; exame de sangue sem mandar mexer em remédio; o que depende da pessoa leva o marcador', () => {
    const sup = textos(modeloPorId('suplementos')!.blocos.map((b) => b.padrao)).join(' ');
    expect(sup).toContain('não indica suplemento nem quantidade');
    const exame = textos(modeloPorId('exame-de-sangue')!.blocos.map((b) => b.padrao)).join(' ');
    expect(exame).toContain('Não pare nem mude remédios por conta própria');
    for (const id of ['trocas', 'exame-de-sangue', 'hidratacao'] as const) expect(contarMarcadores(valoresPadrao(modeloPorId(id)!)), id).toBeGreaterThan(0);
    expect(textos(valoresPadrao(modeloPorId('hidratacao')!)).join(' ')).toContain(MARCADOR);
    // o jejum é do laboratório (a introdução manda seguir o laboratório), não da nutricionista
    expect(exame).toContain('Tempo de jejum para o seu exame: [confirme com o laboratório]');
    expect(exame).not.toContain(MARCADOR);
    expect(textos(valoresPadrao(modeloPorId('hidratacao')!)).join(' ')).toContain('Se você tem orientação para limitar líquidos, siga-a.');
    expect(textos(valoresPadrao(modeloPorId('rotina-da-semana')!)).join(' ')).toContain('o que entra em cada refeição é o que você combinou com a sua nutricionista');
  });

  it('revisão: o que é individual (suplemento e horário, condutas e data do retorno) não se digita — sai em branco para preencher à mão', () => {
    const sup = modeloPorId('suplementos')!;
    expect(sup.blocos.find((b) => b.id === 'quadro')).toMatchObject({ tipo: 'quadro', padrao: { cabecalho: ['Suplemento', 'Quando', 'Observação'], linhas: 4 } });
    expect(sup.blocos.some((b) => b.tipo === 'tabela')).toBe(false);
    expect(modeloPorId('pos-consulta' as never)).toBeNull();
    const depois = modeloPorId('depois-da-consulta')!;
    expect(depois.nome).toBe('Depois da consulta');
    expect(depois.blocos.map((b) => b.tipo)).toEqual(['titulo', 'subtitulo', 'lista', 'destaque', 'anotacoes', 'rodape']);
    const t = textos(valoresPadrao(depois)).join(' ');
    expect(t).toContain('Data do retorno: ____/____/______');
    expect(contarMarcadores(valoresPadrao(depois))).toBe(0); // nenhum convite a escrever conduta ou meta do paciente
    expect(t).not.toMatch(/conduta|meta /i);
    // o número de linhas em branco é do modelo: o que vier do formulário é ignorado
    const r = validarLamina(sup, { blocos: { ...valoresPadrao(sup), quadro: { cabecalho: ['A', 'B', 'C', 'D'], linhas: 99 } } });
    expect(r.ok && r.lamina.blocos.find((b) => b.id === 'quadro')?.valor).toEqual({ cabecalho: ['A', 'B', 'C'], linhas: 4 });
    const a = validarLamina(depois, { blocos: { ...valoresPadrao(depois), anotacoes: { titulo: 'Minhas notas', linhas: 50 } } });
    expect(a.ok && a.lamina.blocos.find((b) => b.id === 'anotacoes')?.valor).toEqual({ titulo: 'Minhas notas', linhas: 7 });
    const v = valoresPadrao(sup) as Record<string, { cabecalho: string[] }>;
    v.quadro.cabecalho = ['x'.repeat(31), 'Quando', 'Obs'];
    expect(validarLamina(sup, { blocos: v })).toEqual({ ok: false, erros: { 'quadro.cabecalho.0': 'Use no máximo 30 caracteres.' } });
  });

  it('a ressalva fixa é a do pedido do dono', () => {
    expect(RESSALVA_LAMINA).toBe('Orientações gerais; não substituem a orientação individual da sua nutricionista.');
  });

  it('valoresPadrao devolve uma cópia (editar não muda o modelo)', () => {
    const m = modeloPorId('orientacao-geral')!;
    const v = valoresPadrao(m) as Record<string, { itens: string[] }>;
    v['dia-a-dia'].itens.push('x');
    expect((valoresPadrao(m) as Record<string, { itens: string[] }>)['dia-a-dia'].itens).not.toContain('x');
  });
});

describe('validação da lâmina (servidor)', () => {
  const m = modeloPorId('orientacao-geral')!;
  const base = () => valoresPadrao(m) as Record<string, Record<string, unknown>>;
  const erros = (blocos: unknown) => {
    const r = validarLamina(m, { blocos });
    return r.ok ? {} : r.erros;
  };

  it('cada limite, com a chave do campo: título, subtítulo, parágrafo, item, título da lista, caixa', () => {
    const v = base();
    v.titulo.texto = frase(LIMITES_LAMINA.titulo + 1);
    v.subtitulo.texto = frase(LIMITES_LAMINA.subtitulo + 1);
    v.introducao.texto = frase(LIMITES_LAMINA.paragrafo + 1);
    (v['dia-a-dia'].itens as string[])[1] = frase(LIMITES_LAMINA.item + 1);
    v['dia-a-dia'].titulo = frase(LIMITES_LAMINA.listaTitulo + 1);
    v.lembrar.texto = frase(LIMITES_LAMINA.destaqueTexto + 1);
    v.lembrar.titulo = frase(LIMITES_LAMINA.destaqueTitulo + 1);
    v.rodape.texto = frase(LIMITES_LAMINA.rodape + 1);
    expect(erros(v)).toEqual({
      titulo: 'Use no máximo 80 caracteres.',
      subtitulo: 'Use no máximo 120 caracteres.',
      introducao: 'Use no máximo 600 caracteres.',
      'dia-a-dia.titulo': 'Use no máximo 80 caracteres.',
      'dia-a-dia.itens.1': 'Use no máximo 160 caracteres.',
      'lembrar.titulo': 'Use no máximo 80 caracteres.',
      'lembrar.texto': 'Use no máximo 400 caracteres.',
      rodape: 'Use no máximo 200 caracteres.',
    });
  });

  it('quantidade: itens acima do máximo do bloco, linhas da tabela e da grade', () => {
    const v = base();
    v['dia-a-dia'].itens = Array.from({ length: 8 }, () => 'Item');
    expect(erros(v)).toEqual({ 'dia-a-dia.itens': 'Use no máximo 7 itens.' });
    const t = modeloPorId('trocas')!;
    const vt = valoresPadrao(t) as Record<string, { linhas: string[][] }>;
    vt.tabela.linhas = Array.from({ length: 9 }, () => ['a', 'b', 'c']);
    expect(validarLamina(t, { blocos: vt })).toEqual({ ok: false, erros: { 'tabela.linhas': 'Use no máximo 8 linhas.' } });
    const g = modeloPorId('rotina-da-semana')!;
    const vg = valoresPadrao(g) as Record<string, { linhas: unknown[] }>;
    vg.grade.linhas = Array.from({ length: 7 }, () => ({ rotulo: 'Lanche', celulas: [] }));
    expect(validarLamina(g, { blocos: vg })).toEqual({ ok: false, erros: { 'grade.linhas': 'Use no máximo 6 linhas.' } });
  });

  it('parágrafo: até 6 linhas; quebra repetida vira uma; o resto numa linha só, sem espaço sobrando', () => {
    const v = base();
    v.introducao.texto = Array.from({ length: 7 }, () => 'linha').join('\n');
    expect(erros(v)).toEqual({ introducao: 'Use no máximo 6 linhas.' });
    v.introducao.texto = 'um\r\n\r\n\r\n  dois  ';
    v.titulo.texto = '  Título \n com   espaço ';
    const r = validarLamina(m, { blocos: v });
    expect(r.ok && r.lamina.blocos.find((b) => b.id === 'introducao')?.valor).toEqual({ texto: 'um\ndois' });
    expect(r.ok && r.lamina.titulo).toBe('Título com espaço');
  });

  it('regra 3: NUL e surrogate sem par saem (nunca chegam ao banco nem ao PDF); emoji e símbolo fora do WinAnsi são recusados', () => {
    expect(limparTexto('Ana\u0000Souza\ud800 ok')).toBe('Ana Souza ok');
    expect(limparTexto('≥ 2 → 3 − 1\tx')).toBe('>= 2 -> 3 - 1 x');
    const v = base();
    v.titulo.texto = 'Comer bem 😀';
    (v['dia-a-dia'].itens as string[])[0] = 'Seta ▲ e ▼';
    expect(erros(v)).toEqual({ titulo: expect.stringContaining('emoji'), 'dia-a-dia.itens.0': expect.stringContaining('emoji') });
    v.titulo.texto = 'Aspas “curvas”, travessão – e • marcador: ok';
    (v['dia-a-dia'].itens as string[])[0] = 'Ação, coração, pão — à vontade';
    expect(erros(v)).toEqual({});
  });

  it('palavra sem espaço acima de 40 letras é recusada (sairia da folha)', () => {
    const v = base();
    v.subtitulo.texto = `Veja ${'a'.repeat(PALAVRA_MAX + 1)}`;
    expect(erros(v)).toEqual({ subtitulo: expect.stringContaining('40 letras') });
    v.subtitulo.texto = `Veja ${'a'.repeat(PALAVRA_MAX)}`;
    expect(erros(v)).toEqual({});
    // na célula da grade (coluna de um dia), o limite da palavra é menor
    const g = modeloPorId('rotina-da-semana')!;
    const lg = (cel: string) => validarLamina(g, { blocos: { titulo: { texto: 'T' }, grade: { linhas: [{ rotulo: 'Almoço', celulas: [cel] }] } } });
    expect(lg(`Arroz ${'a'.repeat(PALAVRA_MAX_GRADE + 1)}`)).toEqual({ ok: false, erros: { 'grade.linhas.0.0': expect.stringContaining(`${PALAVRA_MAX_GRADE} letras`) } });
    expect(lg('Arroz, feijão e requeijão').ok).toBe(true);
  });

  it('título obrigatório; só título e rodapé não bastam; bloco vazio sai da folha; bloco desconhecido e lixo são ignorados', () => {
    const v = base();
    v.titulo.texto = '   ';
    expect(erros(v)).toEqual({ titulo: 'Informe o título da lâmina (até 80 caracteres).' });
    expect(erros({ titulo: { texto: 'Só o título' }, rodape: { texto: 'x' } })).toEqual({ geral: 'Preencha pelo menos um bloco além do título.' });
    const r = validarLamina(m, { blocos: { titulo: { texto: 'T' }, introducao: { texto: 'Texto' }, 'dia-a-dia': { titulo: 'Lista', itens: ['', '  ', 42] }, extra: { texto: 'x' }, lembrar: 'lixo' } });
    expect(r.ok && r.lamina.blocos.map((b) => b.id)).toEqual(['titulo', 'introducao']);
    expect(validarLamina(m, null).ok).toBe(false);
    expect(validarLamina(m, { blocos: [] }).ok).toBe(false);
  });

  it('tabela: o número de colunas é o do modelo; linha toda vazia sai; grade: dias do modelo, célula vazia fica', () => {
    const t = modeloPorId('trocas')!;
    const l = laminaDe(t, { titulo: { texto: 'T' }, tabela: { cabecalho: ['A', 'B', 'C', 'D'], linhas: [['1', '2', '3', '4'], ['', '', ''], ['x']] } });
    expect(l.blocos.find((b) => b.id === 'tabela')?.valor).toEqual({ cabecalho: ['A', 'B', 'C'], linhas: [['1', '2', '3'], ['x', '', '']] });
    const g = modeloPorId('rotina-da-semana')!;
    const lg = laminaDe(g, { titulo: { texto: 'T' }, grade: { colunas: ['X'], linhas: [{ rotulo: 'Almoço', celulas: ['arroz'] }, { rotulo: '', celulas: [] }] } });
    expect(lg.blocos.find((b) => b.id === 'grade')?.valor).toEqual({ colunas: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'], linhas: [{ rotulo: 'Almoço', celulas: ['arroz', '', '', '', '', '', ''] }] });
  });

  it('contarMarcadores conta os trechos entre colchetes que sobraram', () => {
    expect(contarMarcadores({ a: { texto: `Meta: ${MARCADOR}` }, b: { itens: ['[x]', 'sem'] } })).toBe(2);
    expect(contarMarcadores({})).toBe(0);
  });
});
