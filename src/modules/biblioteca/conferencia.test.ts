import { describe, expect, it } from 'vitest';
import { idTaco } from '@/modules/alimentos/taco';
import { idUsda } from '@/modules/alimentos/usda';
import { aprovar, baseDeTeste, fichaFicticia, item, lerTextosDaBase, planoFicticioA, planoFicticioB, taco, usda } from '../../../test/biblioteca';
import { montarBase } from './base';
import { aprovacaoValida, conferirPlano, hashDoConteudo, sqlSeedBiblioteca } from './conferencia';
import type { FichaDeCriterios, PlanoConteudo } from './ficha';
import { htmlDaFicha, htmlDoPlano } from './folha';

const base = baseDeTeste();
const conferir = (p: PlanoConteudo, ficha: FichaDeCriterios = fichaFicticia()) => conferirPlano(p, ficha, base);
const erros = (p: PlanoConteudo, ficha?: FichaDeCriterios) => conferir(p, ficha).erros.join('\n');
const com = (mudar: (p: PlanoConteudo) => void, p = planoFicticioA()) => {
  mudar(p);
  return p;
};
/** Primeiro item do almoço: trocar o alimento principal, sem substituição. */
const noAlmoco = (alimento: ReturnType<typeof taco>) => com((p) => p.refeicoes[2].itens.push(item(alimento)));

describe('montarBase: medidas caseiras', () => {
  it('a medida do leite da USDA (coluna usda_id) entra no leite certo (BB-04)', () => {
    expect(base.get('usda:171265')!.medidas).toContainEqual({ nome: 'copo americano', plural: 'copos americanos', gramas: 150 });
    expect(base.get('usda:171269')!.medidas).toContainEqual({ nome: 'copo de requeijão', plural: 'copos de requeijão', gramas: 240 });
  });
});

describe('conferirPlano', () => {
  it('os dois planos fictícios passam sem erro', () => {
    expect(conferir(planoFicticioA()).erros).toEqual([]);
    expect(conferir(planoFicticioB()).erros).toEqual([]);
  });

  it('energia: 5,0% da referência passa; 5,1% é erro com os dois valores; substituições não contam', () => {
    const comPao = (ultimo: number) =>
      com((p) => {
        p.contem = ['gluten'];
        p.energiaKcal = 2000;
        p.refeicoes = p.refeicoes.map((r, i) => ({ ...r, itens: [item(taco(53, i === 4 ? ultimo : 140), taco(53, 140))] }));
      });
    // 4 × 140 g + 140 g de pão (300 kcal/100 g) = 2.100 kcal
    expect(erros(comPao(140))).not.toContain('Energia');
    expect(erros(comPao(140.67))).toContain('Energia calculada de 2102 kcal está a 5,1% da referência de 2000 kcal');
  });

  it('leite da TACO sem kcal é erro; o da USDA passa; qualquer outro da USDA é erro', () => {
    expect(erros(noAlmoco(taco(458, 100)))).toContain('sem kcal');
    expect(erros(noAlmoco(usda(171269, 20)))).not.toContain('USDA');
    expect(erros(noAlmoco(usda(167516, 20)))).toContain('usda:167516');
    expect(erros(noAlmoco(taco(9999, 20)))).toContain('taco:9999');
  });

  it('óleo com proteína vazia conta zero; macro vazio em outro alimento é erro', () => {
    const oleo = com((p) => {
      p.contem.push('soja');
      p.refeicoes[2].itens.push(item(taco(272, 2)));
    });
    expect(conferir(oleo).erros).toEqual([]);
    const comAguardente = montarBase({ ...lerTextosDaBase(), alergenicos: { ...lerTextosDaBase().alergenicos, 'taco:472': [] } });
    expect(conferirPlano(noAlmoco(taco(472, 5)), fichaFicticia(), comAguardente).erros.join('\n')).toMatch(/Cana, aguardente 1.*sem proteína, carboidrato, gordura/);
  });

  it('"contém" tem que bater com itens e substituições', () => {
    // o peixe só está numa substituição
    expect(erros(com((p) => (p.contem = ['leite', 'gluten', 'ovo'])))).toContain('falta "peixe"');
    expect(erros(com((p) => p.contem.push('amendoim')))).toContain('"amendoim" sem alimento');
  });

  it('padrão alimentar recusa alimento incompatível', () => {
    const a = (padrao: PlanoConteudo['padrao']) => erros(com((p) => (p.padrao = padrao)));
    expect(a('sem_lactose')).toMatch(/sem lactose.*Leite/i);
    expect(a('sem_gluten')).toMatch(/sem glúten.*Pão/i);
    expect(a('vegetariano')).toMatch(/vegetariano.*Frango/i);
    expect(a('vegetariano')).toMatch(/vegetariano.*Salmão/i);
    expect(a('vegetariano')).not.toMatch(/vegetariano.*(Ovo|Queijo)/i);
    expect(a('vegano')).toMatch(/vegano.*Ovo/i);
    expect(a('vegano')).toMatch(/vegano.*Leite/i);
    const comMel = com((p) => p.refeicoes[1].itens.push(item(taco(507, 10))), planoFicticioB());
    expect(erros(comMel)).toMatch(/vegano.*Mel/);
  });

  it('prato preparado com carne, fora do grupo de carnes, não entra em vegetariano', () => {
    const b = montarBase({ ...lerTextosDaBase(), alergenicos: { ...lerTextosDaBase().alergenicos, 'taco:540': [] } });
    const p = com((x) => x.refeicoes[1].itens.push(item(taco(540, 50))), planoFicticioB());
    expect(conferirPlano(p, fichaFicticia(), b).erros.join('\n')).toMatch(/vegano.*Feijoada/);
  });

  const comNoMapaVazio = (ref: number, padrao: 'vegetariano' | 'vegano') => {
    const textos = lerTextosDaBase();
    const b = montarBase({ ...textos, alergenicos: { ...textos.alergenicos, [`taco:${ref}`]: [] } });
    const p = com((x) => {
      x.padrao = padrao;
      x.refeicoes[1].itens.push(item(taco(ref, 20)));
    }, planoFicticioB());
    return conferirPlano(p, fichaFicticia(), b)
      .erros.filter((e) => e.includes('incompatível'))
      .join('\n');
  };

  it.each([
    ['maria mole (gelatina)', 504, 'Maria mole'],
    ['maria mole com coco', 505, 'Maria mole, coco queimado'],
    ['acarajé (camarão seco)', 525, 'Acarajé'],
    ['baião de dois', 527, 'Baião de dois'],
    ['pastel de carne, fora do grupo de carnes', 55, 'Pastel, de carne'],
    ['macarrão instantâneo (tempero pronto)', 39, 'Macarrão, instantâneo'],
    ['prato preparado só de legumes: receita desconhecida', 546, 'Salada, de legumes, cozida'],
  ])('vegetariano e vegano recusam %s mesmo sem alergênico no mapa', (_, ref, nome) => {
    expect(comNoMapaVazio(ref, 'vegetariano')).toContain(nome);
    expect(comNoMapaVazio(ref, 'vegano')).toContain(nome);
  });

  it.each([
    [41, 'Macarrão, trigo, cru, com ovos'],
    [140, 'Pão, de queijo'],
  ])('vegano recusa alimento com colesterol na tabela, mesmo sem alergênico no mapa (%i)', (ref, nome) => {
    expect(comNoMapaVazio(ref, 'vegano')).toContain(nome);
    expect(comNoMapaVazio(ref, 'vegetariano')).toBe('');
  });

  it('pescado no mapa sem "peixe" nem "crustaceos" é erro na montagem da base', () => {
    const textos = lerTextosDaBase();
    const montar = (lista: string[]) => () => montarBase({ ...textos, alergenicos: { ...textos.alergenicos, 'taco:317': lista } });
    expect(montar([])).toThrow(/taco:317.*peixe.*crustaceos/);
    expect(montar(['leite'])).toThrow(/taco:317/);
    expect(montar(['crustaceos'])).not.toThrow();
  });

  it('alimento ausente do mapa de alergênicos é erro', () => {
    expect(erros(noAlmoco(taco(4, 10)))).toContain('alergenicos.json');
  });

  it('grupo da TACO completa o mapa: leite marcado como "não contém" continua leite', () => {
    const b = montarBase({ ...lerTextosDaBase(), alergenicos: { ...lerTextosDaBase().alergenicos, 'taco:461': [] } });
    expect(b.get('taco:461')?.alergenicos).toEqual(['leite']);
  });

  it('5 ou 6 refeições, com substituição em cada uma', () => {
    expect(erros(com((p) => p.refeicoes.pop()))).toContain('5 ou 6 refeições');
    expect(erros(com((p) => p.refeicoes.push(p.refeicoes[1], p.refeicoes[1])))).toContain('5 ou 6 refeições');
    expect(erros(com((p) => (p.refeicoes[1].itens[0].substituicoes = [])))).toContain('Lanche da manhã: sem substituição');
  });

  it('substituição fora da diferença máxima da ficha é erro', () => {
    const p = com((x) => (x.refeicoes[1].itens[0].substituicoes = [taco(179, 130)]));
    expect(erros(p)).toMatch(/Lanche da manhã.*Banana, nanica.*22,0%/);
    expect(erros(p, { ...fichaFicticia(), difMaxSubstituicaoPct: 25 })).not.toContain('Banana');
  });

  it('critério calculável fora da faixa é erro', () => {
    const ficha = { ...fichaFicticia(), criterios: [{ nutriente: 'sodio_mg' as const, min: null, max: 10 }] };
    // sem o azeite (a TACO não traz o sódio dele), o sódio dos dois planos é calculável
    const semAzeite = com((x) => x.refeicoes[2].itens.pop());
    expect(erros(semAzeite, ficha)).toMatch(/sódio \(mg\): .* fora do critério \(máximo 10,0\)/);
  });

  describe('nutriente vazio na tabela (o que tem valor é o mínimo garantido)', () => {
    const so = (nutriente: 'sodio_mg' | 'fibra_g' | 'gordura_saturada_pct', min: number | null, max: number | null) => ({
      ...fichaFicticia(),
      criterios: [{ nutriente, min, max }],
    });

    it('o que já passa do máximo é erro, mesmo com alimento sem valor', () => {
      const r = conferir(planoFicticioA(), so('sodio_mg', null, 10));
      expect(r.erros).toEqual([expect.stringMatching(/sódio \(mg\): pelo menos 598,0.*máximo 10,0.*Azeite/)]);
      expect(r.avisos).toEqual([]);
    });

    it('abaixo do máximo, o total fica em aberto: aviso com o parcial e os alimentos sem valor', () => {
      const r = conferir(planoFicticioA(), so('sodio_mg', null, 2000));
      expect(r.erros).toEqual([]);
      expect(r.avisos).toEqual([expect.stringMatching(/sódio \(mg\): não calculado \(pelo menos 598,0; sem valor na tabela: Azeite/)]);
    });

    it('mínimo já atingido e sem máximo: dentro, sem aviso nem erro', () => {
      expect(conferir(planoFicticioA(), so('fibra_g', 10, null))).toEqual({ erros: [], avisos: [] });
    });

    it('mínimo ainda não atingido: aviso com o parcial, sem erro', () => {
      const r = conferir(planoFicticioA(), so('fibra_g', 1000, null));
      expect(r.erros).toEqual([]);
      expect(r.avisos[0]).toMatch(/fibra \(g\): não calculado \(pelo menos 16,5; sem valor na tabela: .*Frango, peito/);
    });

    it('nenhum alimento com o dado: aviso sem número', () => {
      // plano B não usa leite da USDA; a TACO não tem gordura saturada
      const r = conferir(planoFicticioB(), so('gordura_saturada_pct', null, 0));
      expect(r.erros).toEqual([]);
      expect(r.avisos[0]).toMatch(/gordura saturada.*não calculado \(sem valor na tabela: Pão, trigo, francês/);
      expect(r.avisos[0]).not.toContain('pelo menos');
    });
  });

  it('formato: campo desconhecido, lista fechada, ficha de outro tipo e medida que não existe são erros', () => {
    expect(erros({ ...planoFicticioA(), extra: 1 } as PlanoConteudo)).toContain('extra');
    expect(erros(com((p) => (p.padrao = 'carnivoro' as PlanoConteudo['padrao'])))).toContain('padrao');
    expect(erros(planoFicticioA(), fichaFicticia('outro'))).toContain('ficha');
    expect(erros(com((p) => (p.refeicoes[2].itens[0].medida = { nome: 'balde', plural: 'baldes', gramas: 150, qtd: 1 })))).toContain('medida');
  });

  it('medida do IBGE com os gramas certos passa', () => {
    const [m] = base.get('taco:3')!.medidas;
    const p = com((x) => {
      x.refeicoes[2].itens[0].medida = { ...m, qtd: 6 };
      x.refeicoes[2].itens[0].gramas = m.gramas * 6;
    });
    expect(erros(p)).not.toContain('medida');
  });
});

describe('aprovação', () => {
  it('cai quando o conteúdo muda, não quando muda só a ordem das chaves', () => {
    const p = aprovar(planoFicticioA());
    expect(aprovacaoValida(p)).toBe(true);
    const reordenado = Object.fromEntries(Object.entries(p).reverse()) as PlanoConteudo;
    expect(aprovacaoValida(reordenado)).toBe(true);
    expect(hashDoConteudo(reordenado)).toBe(hashDoConteudo(p));
    p.refeicoes[0].itens[0].gramas += 1;
    expect(aprovacaoValida(p)).toBe(false);
    expect(() => sqlSeedBiblioteca([p])).toThrow('ficticio-teste-a');
  });

  it('sem aprovação, ou sem nome e CRN, não vale', () => {
    expect(aprovacaoValida(planoFicticioA())).toBe(false);
    const p = aprovar(planoFicticioA());
    expect(aprovacaoValida({ ...p, aprovacao: { ...p.aprovacao!, crn: ' ' } })).toBe(false);
    expect(() => sqlSeedBiblioteca([planoFicticioA()])).toThrow('ficticio-teste-a');
  });
});

describe('sqlSeedBiblioteca', () => {
  const planos = () => [aprovar(planoFicticioA()), aprovar(planoFicticioB())];

  it('faz upsert por código, troca refeições e itens e é determinístico', () => {
    const sql = sqlSeedBiblioteca(planos());
    expect(sql).toBe(sqlSeedBiblioteca(planos().reverse()));
    expect(sql).toContain('ON CONFLICT ("codigo") DO UPDATE SET');
    expect(sql).not.toContain('"retirado_em"');
    expect(sql.match(/DELETE FROM "biblioteca_itens"/g)).toHaveLength(2);
    expect(sql.match(/DELETE FROM "biblioteca_refeicoes"/g)).toHaveLength(2);
    expect(sql).toContain(idTaco(53));
    expect(sql).toContain(idUsda(171265));
    expect(sql).toContain('--> statement-breakpoint');
    // nome e CRN de quem aprovou vão para a tabela; a substituição aponta para o principal
    expect(sql).toContain("'Pessoa Fictícia de Teste'");
  });

  it('a linha da substituição leva o id do principal, e os DELETEs vêm antes dos INSERTs', () => {
    const sql = sqlSeedBiblioteca([aprovar(planoFicticioA())]);
    // primeira refeição: pão (principal) e banana (substituição dele)
    const linha = (ordem: number, ref: number) => sql.match(new RegExp(`\\('([0-9a-f-]{36})', '[0-9a-f-]{36}', ${ordem}, '${idTaco(ref)}', [^\\n]*, (NULL|'[0-9a-f-]{36}')\\)`))!;
    const [, idPrincipal, doPrincipal] = linha(0, 53);
    const [, , daSubstituicao] = linha(1, 182);
    expect(doPrincipal).toBe('NULL');
    expect(daSubstituicao).toBe(`'${idPrincipal}'`);

    const pos = (t: string) => sql.indexOf(t);
    const ultimoDelete = Math.max(pos('DELETE FROM "biblioteca_itens"'), pos('DELETE FROM "biblioteca_refeicoes"'));
    expect(pos('DELETE FROM "biblioteca_itens"')).toBeGreaterThan(-1);
    expect(pos('DELETE FROM "biblioteca_itens"')).toBeLessThan(pos('DELETE FROM "biblioteca_refeicoes"'));
    expect(ultimoDelete).toBeLessThan(pos('INSERT INTO "biblioteca_refeicoes"'));
    expect(ultimoDelete).toBeLessThan(pos('INSERT INTO "biblioteca_itens"'));
  });

  it.each(['por', 'crn'] as const)('recusa marcador do migrator e NUL em aprovacao.%s', (campo) => {
    for (const ruim of ['a\n--> statement-breakpoint\nb', 'a\0b']) {
      const p = aprovar(planoFicticioA());
      p.aprovacao![campo] = ruim;
      expect(() => sqlSeedBiblioteca([p])).toThrow(`aprovacao.${campo}`);
    }
  });

  it('escapa aspas e recusa o marcador de instrução do migrator', () => {
    const p = com((x) => (x.descricao = "Copo d'água'); DROP TABLE x; --"));
    expect(sqlSeedBiblioteca([aprovar(p)])).toContain("'Copo d''água''); DROP TABLE x; --'");
    const q = com((x) => (x.descricao = 'a\n--> statement-breakpoint\nb'));
    expect(() => sqlSeedBiblioteca([aprovar(q)])).toThrow('ficticio-teste-a');
  });

  it('recusa código repetido', () => {
    expect(() => sqlSeedBiblioteca([aprovar(planoFicticioA()), aprovar(planoFicticioA())])).toThrow('repetido');
  });
});

describe('folha de revisão', () => {
  it('mostra refeições, totais, critérios, não calculados, contém, fontes, código, versão e hash, com HTML escapado', () => {
    const p = com((x) => (x.titulo = '<script>alert(1)</script>'));
    const ficha = { ...fichaFicticia(), criterios: [...fichaFicticia().criterios, { nutriente: 'gordura_saturada_pct' as const, min: null, max: 10 }] };
    const html = htmlDoPlano(p, ficha, base);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    for (const t of ['Café da manhã', 'Pão, trigo, francês', '50 g', 'Salmão', 'dentro', 'não calculado', 'açúcar (fictício)', 'Glúten', 'Fonte fictícia', 'ficticio-teste-a', hashDoConteudo(p), 'FoodData Central']) {
      expect(html).toContain(t);
    }
  });

  it('mostra o parcial e avisa que o sódio não inclui o sal de preparo, com o texto do sal ao lado', () => {
    const html = htmlDoPlano(planoFicticioA(), fichaFicticia(), base);
    expect(html).toContain('pelo menos 598,0');
    expect(html).toContain('O sódio dos alimentos não inclui o sal de preparo. Sal de preparo: Texto fictício de teste.');
  });

  it('lista os alergênicos mapeados de cada alimento, principal ou substituição, e "nenhum" quando não há', () => {
    const html = htmlDoPlano(planoFicticioA(), fichaFicticia(), base);
    const secao = html.slice(html.indexOf('Alergênicos por alimento'), html.indexOf('<h2>Orientações'));
    expect(secao).toContain('<td>Pão, trigo, francês</td><td>Glúten</td>');
    expect(secao).toContain('<td>Salmão, sem pele, fresco, grelhado</td><td>Peixe</td>');
    expect(secao).toContain('<td>Banana, prata, crua</td><td>nenhum</td>');
    expect(secao.match(/Arroz, tipo 1, cozido/g)).toHaveLength(1);
  });

  it('ficha: critérios e hash, escapados', () => {
    const f = { ...fichaFicticia(), salDePreparo: '<b>sal</b>' };
    const html = htmlDaFicha(f);
    expect(html).toContain('&lt;b&gt;sal');
    expect(html).toContain(hashDoConteudo(f));
  });
});
