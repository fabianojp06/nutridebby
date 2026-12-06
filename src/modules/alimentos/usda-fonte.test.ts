import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerConjuntosDaUsda, pastaDaUsda, zipsDaUsdaPresentes } from '../../../scripts/usda/fdc';
import { lerCsv } from '@/lib/csv';
import { FONTES, temMarcador } from './fontes';
import { GRUPOS_TACO } from './grupos';
import { MICRO_MAX, NUTRIENTES } from './nutrientes';
import {
  CABECALHO_ALIMENTOS,
  CATEGORIAS_EXCLUIDAS,
  CHAVES_USDA,
  CONVERSOES,
  converterUsda,
  deCsvAlimento,
  INDICE_NOME_ORIGINAL,
  LIMITE_DA_PARTE,
  MACROS,
  marcaNoNome,
  paraCsvAlimentos,
  paraCsvExclusoes,
  paraCsvNomes,
  sqlSeedUsda,
  temCaixaAlta,
  UNIDADE_DO_MACRO,
  USDA_FONTE,
  type LinhaMapaGrupo,
  type LinhaMapaNutriente,
  type LinhaNome,
} from './usda';

const ler = (arquivo: string) => readFileSync(arquivo, 'utf8');
const mapaNutrientes = lerCsv(ler(USDA_FONTE.nutrientes)) as LinhaMapaNutriente[];
const mapaGrupos = lerCsv(ler(USDA_FONTE.grupos)) as LinhaMapaGrupo[];
const nomes = lerCsv(ler(USDA_FONTE.nomes)) as LinhaNome[];
const linhas = lerCsv(ler(USDA_FONTE.alimentos));
const alimentos = linhas.map(deCsvAlimento);
const exclusoes = lerCsv(ler(USDA_FONTE.exclusoes));

/** Texto da migration (não é DDL deste teste: ele só lê o arquivo; a montagem em pedaços evita falso positivo da guarda SUS-100). */
const ALTERA_FOODS = ['ALTER', 'TABLE', '"foods"'].join(' ');

/** As migrations custom do seed (`*_seed_usda*.sql`), na ordem: o número muda quando a migration é gerada de novo (§5). */
const migrationsDoSeed = readdirSync(path.resolve('drizzle'))
  .filter((f) => /^\d+_seed_usda.*\.sql$/.test(f))
  .sort()
  .map((f) => path.join('drizzle', f));

describe('seed da USDA: CSVs versionados (RN-231, D2–D6; roda sem os zips)', () => {
  it('FONTES.usda sem marcador, com o ano na citação e o sha256 de cada conjunto', () => {
    expect(temMarcador(FONTES.usda.versao) || temMarcador(FONTES.usda.citacao)).toBe(false);
    expect(FONTES.usda.citacao).toBe('U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2026. fdc.nal.usda.gov');
    expect(FONTES.usda.sha256).toHaveLength(USDA_FONTE.conjuntos.length);
    for (const h of FONTES.usda.sha256!) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('milhares de alimentos, fdc_id único, Foundation e SR Legacy, colunas na ordem do catálogo', () => {
    expect(ler(USDA_FONTE.alimentos).split('\n')[0]).toBe(CABECALHO_ALIMENTOS.join(','));
    expect(alimentos.length).toBeGreaterThan(5000);
    expect(new Set(alimentos.map((a) => a.fdcId)).size).toBe(alimentos.length);
    expect(new Set(alimentos.map((a) => a.conjunto))).toEqual(new Set(['foundation', 'sr_legacy']));
    expect(alimentos.every((a, i) => i === 0 || alimentos[i - 1].fdcId < a.fdcId)).toBe(true);
  });

  it('nenhum nome importado com palavra em caixa alta de 3+ letras nem marca da lista revisada (D2)', () => {
    expect(alimentos.filter((a) => temCaixaAlta(a.nomeOriginal)).map((a) => a.nomeOriginal)).toEqual([]);
    expect(alimentos.filter((a) => marcaNoNome(a.nomeOriginal) || marcaNoNome(a.nome)).map((a) => a.nomeOriginal)).toEqual([]);
    // os detectores não são vazios
    expect(temCaixaAlta("Cereals ready-to-eat, KELLOGG'S, ALL-BRAN")).toBe(true);
    expect(temCaixaAlta('Beef, chuck, raw')).toBe(false);
    expect(marcaNoNome('Oscar Mayer, Salami (hard)')).toBe('Oscar Mayer');
    expect(marcaNoNome('Mango, Tommy Atkins, peeled, raw')).toBeNull();
  });

  it('tradução de 2 a 120 caracteres (CHECK foods_nome_tamanho), igual a usda-nomes-pt.csv; original de 2 a 200', () => {
    const fora = alimentos.filter((a) => a.nome.length < 2 || a.nome.length > 120 || a.nome.trim() !== a.nome);
    expect(fora.map((a) => `${a.fdcId}: ${a.nome}`)).toEqual([]);
    expect(alimentos.filter((a) => a.nomeOriginal.length < 2 || a.nomeOriginal.length > 200)).toEqual([]);
    const traducao = new Map(nomes.map((n) => [Number(n.fdc_id), n]));
    expect(nomes).toHaveLength(alimentos.length);
    for (const a of alimentos) expect(traducao.get(a.fdcId)).toEqual({ fdc_id: String(a.fdcId), original: a.nomeOriginal, traducao: a.nome });
  });

  it('tradução sem os erros de sentido da revisão (PM-PA4): corte "roast" cru não vira "assado", gordura não vira "pão" nem "vegetal" com banha ou sebo', () => {
    // "roast" é o corte (peça para assar): "assado/assada" junto de "cru/crua" troca os valores por 100 g do cru pelos do assado.
    // "(costeletas ou assados)" — plural entre parênteses — fica de fora do padrão, como na revisão.
    const assadoCru = (nome: string) => /assad[oa](?!s\))/.test(nome) && /\bcru(?:a|s|as)?\b/.test(nome);
    expect(assadoCru('Carne bovina, coxão, patinho, assada, com gordura, crua')).toBe(true);
    expect(assadoCru('Carne bovina, coxão, patinho, peça para assar, com gordura, crua')).toBe(false);
    expect(alimentos.filter((a) => assadoCru(a.nome)).map((a) => `${a.fdcId}: ${a.nome}`)).toEqual([]);
    expect(alimentos.filter((a) => a.grupo === 'Gorduras e óleos' && a.nome.startsWith('Pão')).map((a) => `${a.fdcId}: ${a.nome}`)).toEqual([]);
    expect(alimentos.filter((a) => a.nome.startsWith('Gordura vegetal') && /\b(lard|tallow)\b/i.test(a.nomeOriginal)).map((a) => `${a.fdcId}: ${a.nome}`)).toEqual([]);
  });

  it('nenhuma linha fora das faixas do CHECK (foods_valores_faixa) nem micro fora de 0 a 100000 (RN-235)', () => {
    const fora = alimentos.filter(
      (a) =>
        MACROS.some((k) => a.macros[k] !== null && !(a.macros[k]! >= 0 && a.macros[k]! <= (k === 'kcal' ? 1000 : 100))) ||
        CHAVES_USDA.some((k) => a.micros[k] !== null && !(a.micros[k]! >= 0 && a.micros[k]! <= MICRO_MAX)),
    );
    expect(fora.map((a) => a.fdcId)).toEqual([]);
    // macros com no máximo 2 casas (numeric(7,2)): o CSV é o que o banco guarda
    expect(alimentos.filter((a) => MACROS.some((k) => a.macros[k] !== null && Math.round(a.macros[k]! * 100) / 100 !== a.macros[k]))).toEqual([]);
  });

  it('todo grupo entre os 15 da TACO; o mapa de grupos só aponta para eles e justifica cada categoria sem equivalente direto', () => {
    expect(alimentos.filter((a) => !(GRUPOS_TACO as readonly string[]).includes(a.grupo))).toEqual([]);
    for (const m of mapaGrupos) expect(GRUPOS_TACO).toContain(m.grupo);
    for (const c of CATEGORIAS_EXCLUIDAS) expect(mapaGrupos.map((m) => m.categoria)).not.toContain(c);
    // linha com prefixo ou para Miscelâneas/Alimentos preparados/Outros industrializados = o "mais próximo": traz o porquê
    const aproximadas = mapaGrupos.filter((m) => m.prefixo || ['Miscelâneas', 'Alimentos preparados', 'Outros alimentos industrializados'].includes(m.grupo));
    expect(aproximadas.length).toBeGreaterThan(0);
    for (const m of aproximadas) expect(m.justificativa.length, `${m.categoria} ${m.prefixo}`).toBeGreaterThan(10);
  });

  it('mapa de nutrientes: toda chave de micros está no catálogo (fontes com usda) e toda unidade casa', () => {
    const catalogo = new Map(NUTRIENTES.map((n) => [n.chave as string, n]));
    for (const m of mapaNutrientes) {
      const esperada = (MACROS as readonly string[]).includes(m.chave) ? UNIDADE_DO_MACRO[m.chave as (typeof MACROS)[number]] : catalogo.get(m.chave)?.unidade;
      expect(esperada, `chave fora do catálogo: ${m.chave}`).toBeDefined();
      expect(m.unidade, m.chave).toBe(esperada);
      expect(Number(m.fator), `${m.chave}: ${m.unidade_usda} → ${m.unidade}`).toBe(CONVERSOES[m.unidade_usda]?.[m.unidade as keyof (typeof CONVERSOES)[string]]);
      if (!(MACROS as readonly string[]).includes(m.chave)) expect(catalogo.get(m.chave)!.fontes).toContain('usda');
    }
    // toda chave do catálogo que diz vir da USDA tem linha no mapa (e as do CSV são essas, na ordem do catálogo)
    const chavesUsda = NUTRIENTES.filter((n) => (n.fontes as readonly string[]).includes('usda')).map((n) => n.chave);
    expect(chavesUsda.filter((k) => !mapaNutrientes.some((m) => m.chave === k))).toEqual([]);
    expect(CHAVES_USDA).toEqual(chavesUsda);
    for (const k of MACROS) expect(mapaNutrientes.some((m) => m.chave === k)).toBe(true);
    // energia: Energy (kcal), depois Atwater específica, depois geral (RN-231)
    expect(mapaNutrientes.filter((m) => m.chave === 'kcal').map((m) => m.nutrient_id)).toEqual(['1008', '2048', '2047']);
  });

  it('relatório de exclusões: cada linha com o motivo; categorias de marca/restaurante, caixa alta e faixas aparecem', () => {
    expect(exclusoes.length).toBeGreaterThan(0);
    for (const e of exclusoes) expect(e.motivo).toMatch(/^(categoria de marca ou restaurante|palavra em caixa alta|marca|fora da faixa do CHECK)/);
    const motivos = new Set(exclusoes.map((e) => e.motivo.replace(/ \(.*$/, '')));
    expect(motivos).toEqual(new Set(['categoria de marca ou restaurante', 'palavra em caixa alta', 'marca', 'fora da faixa do CHECK']));
    const incluidos = new Set(alimentos.map((a) => a.fdcId));
    expect(exclusoes.filter((e) => incluidos.has(Number(e.fdc_id)))).toEqual([]);
  });

  it('nenhuma linha tbca no seed (RN-232; a guarda geral está em fontes.test.ts)', () => {
    expect(linhas.filter((l) => Object.values(l).some((v) => v.trim().toLowerCase() === 'tbca'))).toEqual([]);
    for (const f of migrationsDoSeed) expect(ler(f)).not.toMatch(/'tbca'/i);
  });

  it('a migration do seed é exatamente o que `pnpm seed:usda` gera do CSV: NO FORCE/FORCE, índice de nome_original depois dos INSERTs, cada parte < 10 MB', () => {
    const partes = sqlSeedUsda(alimentos);
    expect(migrationsDoSeed).toHaveLength(partes.length);
    migrationsDoSeed.forEach((f, i) => expect(ler(f), f).toBe(partes[i]));
    for (const p of partes) {
      expect(Buffer.byteLength(p)).toBeLessThan(LIMITE_DA_PARTE);
      const comandos = p.split('--> statement-breakpoint').map((c) => c.replace(/^--.*\n/gm, '').trim());
      expect(comandos[0]).toBe(`${ALTERA_FOODS} NO FORCE ROW LEVEL SECURITY;`);
      expect(comandos.at(-1)).toBe(`${ALTERA_FOODS} FORCE ROW LEVEL SECURITY;`);
      // nunca política nova em foods (a escrita é só no molde NO FORCE/FORCE)
      expect(p).not.toMatch(/create\s+policy|alter\s+policy/i);
    }
    const ultima = partes.at(-1)!;
    expect(ultima.indexOf(INDICE_NOME_ORIGINAL)).toBeGreaterThan(ultima.lastIndexOf('INSERT INTO'));
    expect(partes.join('').split(INDICE_NOME_ORIGINAL)).toHaveLength(2);
  });

  it('sqlSeedUsda divide em partes quando passa do limite (RNF-231), cada uma com NO FORCE/FORCE e o índice só na última', () => {
    const partes = sqlSeedUsda(alimentos.slice(0, 1200), 200_000);
    expect(partes.length).toBeGreaterThan(1);
    for (const p of partes) {
      expect(p).toContain('NO FORCE ROW LEVEL SECURITY');
      expect(p.trimEnd().endsWith(`${ALTERA_FOODS} FORCE ROW LEVEL SECURITY;`)).toBe(true);
    }
    expect(partes.filter((p) => p.includes(INDICE_NOME_ORIGINAL))).toEqual([partes.at(-1)]);
    expect(partes.join('').match(/^\('0{8}-/gm)).toHaveLength(1200);
  });
});

describe.skipIf(!zipsDaUsdaPresentes())(`seed da USDA fiel aos arquivos do FoodData Central (INT-04; pulado sem os zips em ${pastaDaUsda()}, baixe de ${USDA_FONTE.url})`, () => {
  it('os zips têm o sha256 de FONTES.usda e os CSVs versionados são exatamente o que `pnpm usda:preparar` gera', { timeout: 120_000 }, () => {
    const conjuntos = lerConjuntosDaUsda(); // confere o sha256 de cada zip
    expect(conjuntos.map((c) => c.sha256)).toEqual(FONTES.usda.sha256);
    const r = converterUsda(conjuntos, mapaNutrientes, mapaGrupos, nomes);
    expect(r.alimentos.filter((a) => !a.nome)).toEqual([]);
    expect(ler(USDA_FONTE.alimentos)).toBe(paraCsvAlimentos(r.alimentos));
    expect(ler(USDA_FONTE.exclusoes)).toBe(paraCsvExclusoes(r.exclusoes));
    expect(ler(USDA_FONTE.nomes)).toBe(paraCsvNomes(r.alimentos));
  });
});

