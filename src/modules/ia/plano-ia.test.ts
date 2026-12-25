import { describe, expect, it } from 'vitest';
import type { AlimentoEncontrado } from '@/modules/alimentos/busca';
import { novoCatalogo } from './ferramentas-alimentos';
import { alimentoDoCodigo, formaDoCodigo, lerPlanoIa, limparTexto, normalizarHorario, resumoDescartes, validarPlanoIa } from './plano-ia';

const alimento = (n: number, extra: Partial<AlimentoEncontrado> = {}): AlimentoEncontrado => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, nome: `Alimento ${n}`, nomeOriginal: null, grupo: 'G', fonte: 'taco', origem: 'TACO', micros: {},
  porCem: { kcal: 100, proteinaG: 1, carboidratoG: 1, lipidioG: 1, fibraG: 1 }, medidas: [{ id: null, origem: 'IBGE', nome: 'unidade', plural: 'unidades', gramas: 50 }], ...extra,
});
function catalogo(...as: AlimentoEncontrado[]) {
  const c = novoCatalogo();
  as.forEach((a, i) => { c.porLocal.set(`A${i + 1}`, a); c.localDe.set(a.id, `A${i + 1}`); });
  return c;
}
const item = (alimento: string, gramas: number, extra: object = {}) => ({ alimento, gramas, medida: null, substitui: null, ...extra });

describe('validarPlanoIa (RN-121, RN-124, D14): nada do modelo passa sem revalidar', () => {
  it('ids locais viram foodId; descarta alimento inexistente e gramas fora de 0,1–5000, contando', () => {
    const p = validarPlanoIa({ titulo: 'T', meta_kcal: 1800, orientacoes: '', refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [item('A1', 150), item('A99', 100), item('A1', 6000), item('A1', 0.05)] }] }, catalogo(alimento(3)))!;
    expect(p.refeicoes[0].itens).toEqual([{ foodId: alimento(3).id, quantidadeG: 150, medida: null, substitui: null }]);
    expect(p.descartados).toBe(3);
  });

  it('medida caseira: gramas pelo sistema (quantidade × gramas da medida), ignorando os do modelo', () => {
    const p = validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: [{ nome: 'Lanche', horario: '16:00', itens: [item('A1', 999, { medida: { indice: 1, quantidade: 2 } }), item('A1', 10, { medida: { indice: 7, quantidade: 1 } })] }] }, catalogo(alimento(1)))!;
    expect(p.refeicoes[0].itens[0]).toMatchObject({ quantidadeG: 100, medida: { nome: 'unidade', plural: 'unidades', gramas: 50, qtd: 2 } });
    expect(p.descartados).toBe(1); // medida 7 não existe
  });

  it('substituição só de um principal válido da mesma refeição; refeição sem principal válido sai inteira', () => {
    const p = validarPlanoIa({
      titulo: 'T', meta_kcal: null, orientacoes: '',
      refeicoes: [
        { nome: 'Café', horario: '07:00', itens: [item('A1', 50), item('A2', 40, { substitui: 1 }), item('A2', 40, { substitui: 5 })] },
        { nome: 'Ceia', horario: '22:00', itens: [item('A99', 50)] },
      ],
    }, catalogo(alimento(1), alimento(2)))!;
    expect(p.refeicoes).toHaveLength(1);
    expect(p.refeicoes[0].itens.map((i) => i.substitui)).toEqual([null, 0]);
    expect(p.descartados).toBe(2); // a substituição órfã e o item da ceia
  });

  it('limites: horário HH:MM, nome ≤ 60, título ≤ 120, orientações ≤ 2000; os do rascunho da IA, 15 refeições e 200 itens (RN-249, o editor vai a 50/400); meta 500–10000', () => {
    // SUS-114: título e nome da refeição contam code points (120 e 60 emojis cabem; um a mais não)
    const com = (titulo: string, nome = 'Almoço') => validarPlanoIa({ titulo, meta_kcal: null, orientacoes: '', refeicoes: [{ nome, horario: '12:00', itens: [item('A1', 50)] }] }, catalogo(alimento(1)));
    expect(com('🙂'.repeat(120))).not.toBeNull();
    expect(com('🙂'.repeat(121))).toBeNull();
    expect(com('T', '🙂'.repeat(60))?.refeicoes).toHaveLength(1);
    expect(com('T', '🙂'.repeat(61))?.refeicoes).toHaveLength(0);
    expect(validarPlanoIa({ titulo: 'x'.repeat(121), meta_kcal: null, orientacoes: '', refeicoes: [] }, catalogo())).toBeNull();
    expect(validarPlanoIa({ titulo: 'T', meta_kcal: 100, orientacoes: '', refeicoes: [] }, catalogo())).toMatchObject({ metaKcal: null });
    const muitas = Array.from({ length: 16 }, (_, i) => ({ nome: `R${i}`, horario: '08:00', itens: [item('A1', 10)] }));
    expect(validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: muitas }, catalogo(alimento(1)))).toBeNull();
    expect(validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: muitas.slice(0, 15) }, catalogo(alimento(1)))).not.toBeNull();
    const itens201 = Array.from({ length: 10 }, (_, i) => ({ nome: `R${i}`, horario: '08:00', itens: Array.from({ length: i ? 20 : 21 }, () => item('A1', 10)) }));
    expect(validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: itens201 }, catalogo(alimento(1)))).toBeNull();
    expect(validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: itens201.slice(1) }, catalogo(alimento(1)))).not.toBeNull();
    const ruim = validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: [{ nome: 'Jantar', horario: '25:00', itens: [item('A1', 10)] }] }, catalogo(alimento(1)))!;
    expect(ruim.refeicoes).toEqual([]);
    expect(ruim.descartados).toBe(1);
  });

  it('texto sem URL nem caractere de controle (§5.8); fora do formato → null', () => {
    const p = validarPlanoIa({ titulo: 'Plano\u0007 https://exemplo.invalid', meta_kcal: null, orientacoes: 'Veja www.exemplo.invalid', refeicoes: [] }, catalogo())!;
    expect(p.titulo).toBe('Plano');
    expect(p.orientacoes).toBe('Veja');
    expect(validarPlanoIa('não é json', catalogo())).toBeNull();
  });

  it('§5.8 como na leitura: link de qualquer esquema ou partido por invisível sai; orientações mantêm parágrafos; título numa linha', () => {
    expect(limparTexto('Leia ht\u200btps://x.invalid ou ftp://y.invalid já')).toBe('Leia ou já');
    expect(limparTexto('Linha 1\r\n\n\n\nLinha\t 2\u0007  ')).toBe('Linha 1\n\nLinha 2');
    const p = validarPlanoIa({ titulo: 'Plano\nnovo', meta_kcal: null, orientacoes: 'a\nb', refeicoes: [{ nome: 'Al\nmoço', horario: '12:00', itens: [item('A1', 10)] }] }, catalogo(alimento(1)))!;
    expect(p).toMatchObject({ titulo: 'Plano novo', orientacoes: 'a\nb', refeicoes: [{ nome: 'Al moço' }] });
  });
});

describe('lerPlanoIa (diagnóstico, RNF-104): o motivo da recusa é só um código, nunca o conteúdo do modelo', () => {
  const cat = catalogo(alimento(1));
  const plano = (extra: object = {}) => ({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [item('A1', 100)] }], ...extra });

  it('plano bom: ok, e validarPlanoIa devolve o mesmo plano', () => {
    const l = lerPlanoIa(plano(), cat);
    expect(l.ok).toBe(true);
    expect(validarPlanoIa(plano(), cat)).toEqual(l.ok ? l.plano : null);
  });

  it('texto que não é JSON → json_invalido', () => {
    expect(lerPlanoIa('```json {', cat)).toEqual({ ok: false, recusa: 'json_invalido' });
  });

  it('erro de formato: o caminho do campo e o tipo do erro, sem o valor enviado', () => {
    const l = lerPlanoIa(plano({ refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [{ alimento: 'A1', gramas: 'SEGREDO-DO-MODELO', medida: null, substitui: null }] }] }), cat);
    expect(l).toEqual({ ok: false, recusa: 'formato:refeicoes.0.itens.0.gramas:invalid_type' });
    expect(JSON.stringify(l)).not.toContain('SEGREDO');
    expect(lerPlanoIa({ titulo: 'T' }, cat)).toMatchObject({ ok: false, recusa: expect.stringMatching(/^formato:meta_kcal:/) });
  });

  it('título vazio ou longo, orientações longas e itens demais têm cada um o seu código', () => {
    expect(lerPlanoIa(plano({ titulo: '   ' }), cat)).toEqual({ ok: false, recusa: 'titulo_vazio' });
    expect(lerPlanoIa(plano({ titulo: 'x'.repeat(121) }), cat)).toEqual({ ok: false, recusa: 'titulo_longo' });
    expect(lerPlanoIa(plano({ orientacoes: 'x'.repeat(2001) }), cat)).toEqual({ ok: false, recusa: 'orientacoes_longas' });
    const demais = plano({ refeicoes: [{ nome: 'A', horario: '12:00', itens: Array.from({ length: 201 }, () => item('A1', 10)) }] });
    expect(lerPlanoIa(demais, cat)).toEqual({ ok: false, recusa: 'itens_demais:201' });
  });
});

describe('horário e descartes (diagnóstico, RNF-104): variações óbvias de horário passam; o que sai é contado por motivo', () => {
  const cat = catalogo(alimento(1));
  const plano = (refeicoes: object[]) => ({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes });
  const ref = (horario: string, itens: object[] = [item('A1', 100)], nome = 'Almoço') => ({ nome, horario, itens });

  it('normalizarHorario: 7:30, 07h30, 07.30, 7h30 e 07:30:00 viram HH:MM; o resto não é horário', () => {
    for (const h of ['7:30', '07h30', '07.30', '7h30', ' 07:30:00 ', '07 : 30']) expect(normalizarHorario(h), h).toBe('07:30');
    for (const h of ['25:00', '7:60', 'manhã', '', '07:30–08:00', '730']) expect(normalizarHorario(h), h).toBeNull();
  });

  it('o plano com horários soltos é aceito e gravado em HH:MM', () => {
    const l = lerPlanoIa(plano([ref('7:30'), ref('12h00', [item('A1', 100)], 'Almoço'), ref('19.45', [item('A1', 100)], 'Jantar')]), cat);
    expect(l.ok && l.plano.refeicoes.map((r) => r.horario)).toEqual(['07:30', '12:00', '19:45']);
    expect(l.ok && l.descartes).toEqual({});
  });

  it('conta, por motivo, o que saiu: horário, nome, alimento, gramas, medida, substituição e refeição sem principal', () => {
    const l = lerPlanoIa(
      plano([
        ref('manhã'),
        ref('08:00', [item('A1', 100)], 'x'.repeat(61)),
        ref('09:00', [item('A99', 100), item('A1', 6000), item('A1', 10, { medida: { indice: 9, quantidade: 1 } })], 'Lanche'),
        ref('12:00', [item('A1', 100), item('A1', 50, { substitui: 7 })], 'Almoço'),
      ]),
      cat,
    );
    expect(l.ok && l.descartes).toEqual({ refeicao_horario: 1, refeicao_nome: 1, item_alimento: 1, id_a9: 1, item_gramas: 1, item_medida: 1, refeicao_sem_principal: 1, item_substitui: 1 });
    expect(l.ok && l.plano.refeicoes).toHaveLength(1);
  });

  it('resumoDescartes: chave=contagem, ou "vazio"; nunca texto do modelo', () => {
    expect(resumoDescartes({ item_alimento: 3, refeicao_horario: 1 })).toBe('item_alimento=3,refeicao_horario=1');
    expect(resumoDescartes({})).toBe('vazio');
  });
});

describe('código do alimento (A1, A2…): variações óbvias valem; o que não existe no catálogo continua recusado', () => {
  const cat = catalogo(alimento(1), alimento(2), alimento(3));
  it('alimentoDoCodigo: a7, " A 7 ", A07 e 7 são o A7; nada inventa alimento', () => {
    for (const c of ['A2', 'a2', ' A 2 ', 'A02', '2', '02']) expect(alimentoDoCodigo(cat, c)?.id, c).toBe(alimento(2).id);
    for (const c of ['A9', '9', 'A0', '', 'arroz', 'A2x', alimento(2).id]) expect(alimentoDoCodigo(cat, c), c).toBeUndefined();
  });
  it('um plano com os códigos em outro formato é aceito, e os itens apontam para o alimento certo', () => {
    const p = validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [item('a1', 100), item('3', 50), item('A 02', 20)] }] }, cat);
    expect(p?.refeicoes[0].itens.map((i) => i.foodId)).toEqual([alimento(1).id, alimento(3).id, alimento(2).id]);
    expect(p?.descartados).toBe(0);
  });
  it('formaDoCodigo: só a forma (letras → a, dígitos → 9), nunca o conteúdo', () => {
    expect(formaDoCodigo('A12')).toBe('a9');
    expect(formaDoCodigo('Arroz integral cozido')).toBe('a_a_a');
    expect(formaDoCodigo(alimento(2).id)).toMatch(/^[a9_]+$/);
    expect(formaDoCodigo('')).toBe('vazio');
    expect(formaDoCodigo('7')).toBe('9');
  });
  it('recusa por alimento fora do catálogo: a contagem traz a forma do código, não o código', () => {
    const l = lerPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [item('Arroz branco', 100), item('Feijão', 50), item('A44', 20)] }] }, cat);
    expect(l.ok && resumoDescartes(l.descartes)).toBe('item_alimento=3,id_a_a=2,id_a9=1,refeicao_sem_principal=1');
    expect(JSON.stringify(l)).not.toContain('Arroz');
  });
});

describe('o NOME do alimento no JSON final (25/12, 14:37 e 19:15: 20 de 20 itens vieram com o nome e nenhum casou)', () => {
  const feijao = alimento(1, { nome: 'Feijão, carioca, cozido' });
  const arroz = alimento(2, { nome: 'Arroz, tipo 1, cozido' });
  const cat = catalogo(feijao, arroz);
  it('o nome que bate exatamente (sem acento, caixa nem pontuação) vale, e o item aponta para o alimento certo', () => {
    for (const n of ['Feijão, carioca, cozido', 'feijao carioca cozido', 'FEIJÃO CARIOCA COZIDO', ' Feijao;  carioca  cozido. ']) expect(alimentoDoCodigo(cat, n)?.id, n).toBe(feijao.id);
    expect(alimentoDoCodigo(cat, 'Arroz, tipo 1, cozido')?.id).toBe(arroz.id);
    const p = validarPlanoIa({ titulo: 'T', meta_kcal: null, orientacoes: '', refeicoes: [{ nome: 'Almoço', horario: '12:00', itens: [item('Arroz, tipo 1, cozido', 100), item('feijao carioca cozido', 80)] }] }, cat);
    expect(p?.refeicoes[0].itens.map((i) => i.foodId)).toEqual([arroz.id, feijao.id]);
    expect(p?.descartados).toBe(0);
  });
  it('nome parecido, parcial ou de alimento fora do catálogo continua recusado', () => {
    for (const n of ['Feijão', 'Feijão carioca', 'Feijão preto, cozido', 'Arroz integral', 'Frango grelhado']) expect(alimentoDoCodigo(cat, n), n).toBeUndefined();
  });
  it('nome ambíguo (dois alimentos com o mesmo nome) é recusado: nunca se escolhe um dos dois', () => {
    const dup = catalogo(alimento(1, { nome: 'Pão francês' }), alimento(2, { nome: 'Pão, francês' }));
    expect(alimentoDoCodigo(dup, 'Pão francês')).toBeUndefined();
    expect(alimentoDoCodigo(dup, 'A1')?.nome).toBe('Pão francês'); // o código continua valendo
  });
  it('o código ainda vale primeiro, mesmo que um nome também case', () => {
    expect(alimentoDoCodigo(cat, 'A2')?.id).toBe(arroz.id);
  });
});

