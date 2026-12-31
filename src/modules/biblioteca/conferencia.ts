/** Conferência do conteúdo da biblioteca, hash da aprovação e SQL de carga. Puro: sem banco, disco ou IA. */
import { createHash } from 'node:crypto';
import { arredondar, formatarDecimal } from '@/lib/numero';
import { idTaco } from '@/modules/alimentos/taco';
import { idUsda } from '@/modules/alimentos/usda';
import { distribuicaoMacros, nutrientesDoItem, totalDoDia, type ItemCalculo, type Nutrientes } from '@/modules/plano-alimentar/calculo';
import { chaveDoAlimento, type AlimentoDaBase, type BaseDeAlimentos } from './base';
import { ROTULOS, type Alergenico, type Criterio, type FichaDeCriterios, type ItemConteudo, type NutrienteDeCriterio, type Padrao, type PlanoConteudo } from './ficha';
import { errosDeFormato, schemaFicha, schemaPlano } from './formato';

/** Spec §5.3: energia calculada a até 5% da referência. */
const DESVIO_ENERGIA_MAX = 0.05;

export const NOME_DO_CRITERIO: Record<NutrienteDeCriterio, string> = {
  proteina_pct: 'proteína (% da energia)',
  carboidrato_pct: 'carboidrato (% da energia)',
  lipidio_pct: 'gordura (% da energia)',
  fibra_g: 'fibra (g)',
  sodio_mg: 'sódio (mg)',
  gordura_saturada_pct: 'gordura saturada (% da energia)',
};

type Porcao = Omit<ItemConteudo, 'substituicoes'>;

const porcoes = (p: PlanoConteudo): Porcao[] => p.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes]));
const principais = (p: PlanoConteudo): Porcao[] => p.refeicoes.flatMap((r) => r.itens);
const um = (n: number) => formatarDecimal(arredondar(n, 1), 1);

/** Macro vazio em óleo e azeite conta como zero (spec §5.3). */
const ehOleo = (a: AlimentoDaBase) => a.grupo === 'Gorduras e óleos' && /^(Óleo|Azeite),/.test(a.nome);

export function porCemDaBiblioteca(a: AlimentoDaBase): AlimentoDaBase['porCem'] {
  if (!ehOleo(a)) return a.porCem;
  const { proteinaG, carboidratoG, lipidioG } = a.porCem;
  return { ...a.porCem, proteinaG: proteinaG ?? 0, carboidratoG: carboidratoG ?? 0, lipidioG: lipidioG ?? 0 };
}

const itemCalculo = (i: Porcao, base: BaseDeAlimentos): ItemCalculo[] => {
  const a = base.get(chaveDoAlimento(i.alimento));
  return a ? [{ id: chaveDoAlimento(i.alimento), quantidadeG: i.gramas, porCem: porCemDaBiblioteca(a), substituiItemId: null }] : [];
};

/** Totais do dia só com os itens principais (a mesma conta do editor). */
export const totaisDoPlano = (p: PlanoConteudo, base: BaseDeAlimentos): Nutrientes =>
  totalDoDia(p.refeicoes.map((r) => ({ itens: r.itens.flatMap((i) => itemCalculo(i, base)) })));

/** `valor` só com todos os alimentos preenchidos; `parcial` é o mínimo garantido quando algum está vazio. */
export type CriterioAvaliado = Criterio & { valor: number | null; parcial: number | null; situacao: 'dentro' | 'fora' | 'nao_calculado'; semValor: string[] };

const POR_CEM: Record<NutrienteDeCriterio, (a: AlimentoDaBase) => number | null> = {
  proteina_pct: (a) => porCemDaBiblioteca(a).proteinaG,
  carboidrato_pct: (a) => porCemDaBiblioteca(a).carboidratoG,
  lipidio_pct: (a) => porCemDaBiblioteca(a).lipidioG,
  fibra_g: (a) => a.porCem.fibraG,
  sodio_mg: (a) => a.micros.sodio_mg,
  gordura_saturada_pct: (a) => a.micros.gordura_saturada_g,
};

/** Nestes, a soma do que tem valor só pode crescer. Macro vazio é erro do alimento. */
const COM_PARCIAL: NutrienteDeCriterio[] = ['fibra_g', 'sodio_mg', 'gordura_saturada_pct'];

/** Vazio nunca conta como zero: a soma dos preenchidos é um mínimo, que decide só o que não pode mais mudar. */
export function avaliarCriterios(p: PlanoConteudo, ficha: FichaDeCriterios, base: BaseDeAlimentos): CriterioAvaliado[] {
  const total = totaisDoPlano(p, base);
  const macros = distribuicaoMacros(total, null);
  return ficha.criterios.map((c) => {
    const semValor = new Set<string>();
    let comValor = 0;
    let soma = 0;
    for (const i of principais(p)) {
      const a = base.get(chaveDoAlimento(i.alimento));
      const v = a ? POR_CEM[c.nutriente](a) : null;
      if (v === null) semValor.add(a?.nome ?? chaveDoAlimento(i.alimento));
      else {
        comValor++;
        soma += (v * i.gramas) / 100;
      }
    }
    let somado: number | null = null;
    if (c.nutriente === 'proteina_pct') somado = macros.proteina.pctVet;
    else if (c.nutriente === 'carboidrato_pct') somado = macros.carboidrato.pctVet;
    else if (c.nutriente === 'lipidio_pct') somado = macros.lipidio.pctVet;
    else if (c.nutriente === 'gordura_saturada_pct') somado = total.kcal > 0 ? arredondar(((soma * 9) / total.kcal) * 100, 6) : null;
    else somado = arredondar(soma, 6);

    const valor = semValor.size ? null : somado;
    const parcial = semValor.size && comValor && COM_PARCIAL.includes(c.nutriente) ? somado : null;
    const acima = (n: number) => c.max !== null && n > c.max;
    let situacao: CriterioAvaliado['situacao'] = 'nao_calculado';
    if (valor !== null) situacao = acima(valor) || (c.min !== null && valor < c.min) ? 'fora' : 'dentro';
    else if (parcial !== null && acima(parcial)) situacao = 'fora';
    else if (parcial !== null && c.max === null && (c.min === null || parcial >= c.min)) situacao = 'dentro';
    return { ...c, valor, parcial, situacao, semValor: [...semValor] };
  });
}

export const faixaTexto = (c: Criterio): string =>
  [c.min === null ? null : `mínimo ${um(c.min)}`, c.max === null ? null : `máximo ${um(c.max)}`].filter(Boolean).join(', ') || 'sem limite';

/** De "Alimentos preparados" não se sabe a receita: fora de vegetariano e vegano, sem exceção. */
const naoVegetariano = (a: AlimentoDaBase) =>
  a.deAnimalAbatido || a.grupo === 'Alimentos preparados' || !!a.alergenicos?.some((x) => x === 'peixe' || x === 'crustaceos');

const incompativel: Record<Padrao, (a: AlimentoDaBase) => boolean> = {
  onivoro: () => false,
  vegetariano: naoVegetariano,
  vegano: (a) =>
    naoVegetariano(a) ||
    a.grupo === 'Leite e derivados' ||
    a.grupo === 'Ovos e derivados' ||
    a.nome.startsWith('Mel,') ||
    (a.micros.colesterol_mg ?? 0) > 0 ||
    !!a.alergenicos?.some((x) => x === 'leite' || x === 'ovo'),
  sem_lactose: (a) => !!a.alergenicos?.includes('leite'),
  sem_gluten: (a) => !!a.alergenicos?.includes('gluten'),
};

function errosDaPorcao(i: Porcao, a: AlimentoDaBase): string[] {
  const erros: string[] = [];
  if (a.porCem.kcal === null) erros.push(`${a.nome}: sem kcal na tabela`);
  const { proteinaG, carboidratoG, lipidioG } = porCemDaBiblioteca(a);
  const vazios = [proteinaG === null && 'proteína', carboidratoG === null && 'carboidrato', lipidioG === null && 'gordura'].filter(Boolean);
  if (vazios.length) erros.push(`${a.nome}: sem ${vazios.join(', ')} na tabela`);
  if (a.alergenicos === null) erros.push(`${a.nome} (${chaveDoAlimento(i.alimento)}): falta em alergenicos.json`);
  const m = i.medida;
  if (m) {
    const existe = a.medidas.some((x) => x.nome === m.nome && x.plural === m.plural && x.gramas === m.gramas);
    if (!existe) erros.push(`${a.nome}: medida "${m.nome}" de ${um(m.gramas)} g não existe para o alimento`);
    else if (Math.abs(m.qtd * m.gramas - i.gramas) > 0.05) erros.push(`${a.nome}: medida de ${um(m.qtd * m.gramas)} g não bate com os ${um(i.gramas)} g do item`);
  }
  return erros;
}

export function conferirPlano(p: PlanoConteudo, ficha: FichaDeCriterios, base: BaseDeAlimentos): { erros: string[]; avisos: string[] } {
  const formato = [...errosDeFormato(schemaPlano.safeParse(p)), ...errosDeFormato(schemaFicha.safeParse(ficha)).map((e) => `Ficha: ${e}`)];
  if (formato.length) return { erros: formato, avisos: [] };

  const erros = new Set<string>();
  const avisos: string[] = [];
  if (ficha.tipo !== p.tipo) erros.add(`O plano é do tipo "${p.tipo}" e a ficha de critérios é "${ficha.tipo}"`);
  if (p.refeicoes.length < 5 || p.refeicoes.length > 6) erros.add(`O plano precisa de 5 ou 6 refeições (tem ${p.refeicoes.length})`);
  for (const r of p.refeicoes) if (!r.itens.some((i) => i.substituicoes.length)) erros.add(`${r.nome}: sem substituição`);

  const presentes = new Set<Alergenico>();
  for (const i of porcoes(p)) {
    const a = base.get(chaveDoAlimento(i.alimento));
    if (!a) {
      erros.add(`Alimento não permitido ou inexistente: ${chaveDoAlimento(i.alimento)} (só TACO e, da USDA, os leites 171265 e 171269)`);
      continue;
    }
    for (const e of errosDaPorcao(i, a)) erros.add(e);
    for (const x of a.alergenicos ?? []) presentes.add(x);
    if (incompativel[p.padrao](a)) erros.add(`Plano ${ROTULOS.padrao[p.padrao].toLowerCase()} com alimento incompatível: ${a.nome}`);
  }
  for (const x of presentes) if (!p.contem.includes(x)) erros.add(`"Contém": falta "${x}"`);
  for (const x of p.contem) if (!presentes.has(x)) erros.add(`"Contém": "${x}" sem alimento que o tenha`);

  const { kcal } = totaisDoPlano(p, base);
  const desvio = arredondar(Math.abs(kcal - p.energiaKcal) / p.energiaKcal, 6);
  if (desvio > DESVIO_ENERGIA_MAX) erros.add(`Energia calculada de ${arredondar(kcal, 0)} kcal está a ${um(desvio * 100)}% da referência de ${p.energiaKcal} kcal (máximo 5%)`);

  const kcalDe = (i: Porcao) => {
    const a = base.get(chaveDoAlimento(i.alimento));
    return a && a.porCem.kcal !== null ? nutrientesDoItem(porCemDaBiblioteca(a), i.gramas).kcal : null;
  };
  for (const r of p.refeicoes) {
    for (const principal of r.itens) {
      for (const s of principal.substituicoes) {
        const [de, para] = [kcalDe(principal), kcalDe(s)];
        if (de === null || para === null) continue; // já é erro de "sem kcal" ou de alimento
        const pct = arredondar(de > 0 ? (Math.abs(para - de) / de) * 100 : para > 0 ? 100 : 0, 6);
        if (pct > ficha.difMaxSubstituicaoPct) {
          erros.add(`${r.nome}: a substituição ${base.get(chaveDoAlimento(s.alimento))!.nome} difere ${um(pct)}% em energia (máximo ${um(ficha.difMaxSubstituicaoPct)}%)`);
        }
      }
    }
  }

  for (const c of avaliarCriterios(p, ficha, base)) {
    const nome = NOME_DO_CRITERIO[c.nutriente];
    const sem = `sem valor na tabela: ${c.semValor.join('; ')}`;
    const parcial = c.parcial === null ? '' : `pelo menos ${um(c.parcial)}`;
    if (c.situacao === 'nao_calculado') avisos.push(`${nome}: não calculado (${parcial ? `${parcial}; ` : ''}${sem})`);
    else if (c.situacao === 'fora' && c.valor !== null) erros.add(`${nome}: ${um(c.valor)} fora do critério (${faixaTexto(c)})`);
    else if (c.situacao === 'fora') erros.add(`${nome}: ${parcial}, acima do critério (${faixaTexto(c)}); ${sem}`);
  }
  return { erros: [...erros], avisos };
}

/** JSON com as chaves em ordem: reformatar o arquivo não derruba a aprovação. */
function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function hashDoConteudo(c: PlanoConteudo | FichaDeCriterios): string {
  return sha256(canonico({ ...c, aprovacao: undefined }));
}

export function aprovacaoValida(c: PlanoConteudo | FichaDeCriterios): boolean {
  const a = c.aprovacao;
  if (!a || !a.por?.trim() || !a.crn?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(a.em)) return false;
  const data = new Date(`${a.em}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(a.em) && a.hash === hashDoConteudo(c);
}

const sqlTexto = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sqlTextoOuNulo = (s: string | null) => (s === null ? 'NULL' : sqlTexto(s));
const sqlLista = (l: string[]) => `ARRAY[${l.map(sqlTexto).join(', ')}]::text[]`;

/** Mesmo id em todo ambiente e em toda geração: UUID tirado do sha256 do código e da posição. */
function uuidDe(semente: string): string {
  const h = sha256(semente);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const COLUNAS_DO_PLANO = ['codigo', 'tipo', 'titulo', 'descricao', 'objetivo', 'condicao', 'padrao', 'publico', 'energia_kcal', 'contem', 'orientacoes', 'fontes', 'versao', 'revisado_em', 'revisado_por', 'crn', 'hash'];

function sqlDoPlano(p: PlanoConteudo): string[] {
  const planoId = uuidDe(`${p.codigo}/plano`);
  const a = p.aprovacao!;
  const valores = [
    sqlTexto(p.codigo), sqlTexto(p.tipo), sqlTexto(p.titulo), sqlTexto(p.descricao), sqlTexto(p.objetivo), sqlTextoOuNulo(p.condicao), sqlTexto(p.padrao),
    sqlTexto(p.publico), String(p.energiaKcal), sqlLista(p.contem), sqlTexto(p.orientacoes), sqlLista(p.fontes), String(p.versao),
    sqlTexto(a.em), sqlTexto(a.por), sqlTexto(a.crn), sqlTexto(a.hash),
  ];
  // `retirado_em` fica fora do upsert: uma nova carga não traz de volta um plano retirado
  const atualizar = COLUNAS_DO_PLANO.filter((c) => c !== 'codigo').map((c) => `"${c}" = EXCLUDED."${c}"`);
  const refeicoes: string[] = [];
  const itens: string[] = [];
  p.refeicoes.forEach((r, iRefeicao) => {
    const refeicaoId = uuidDe(`${p.codigo}/refeicao/${iRefeicao}`);
    refeicoes.push(`(${sqlTexto(refeicaoId)}, ${sqlTexto(planoId)}, ${iRefeicao}, ${sqlTexto(r.nome)}, ${sqlTexto(r.horario)}, ${sqlTexto(r.observacao)})`);
    let ordem = 0;
    const linha = (i: Porcao, principalId: string | null) => {
      const id = uuidDe(`${p.codigo}/refeicao/${iRefeicao}/item/${ordem}`);
      const foodId = i.alimento.fonte === 'taco' ? idTaco(i.alimento.ref) : idUsda(i.alimento.ref);
      const medida = i.medida ? `${sqlTexto(JSON.stringify(i.medida))}::jsonb` : 'NULL';
      itens.push(`(${sqlTexto(id)}, ${sqlTexto(refeicaoId)}, ${ordem++}, ${sqlTexto(foodId)}, ${i.gramas}, ${medida}, ${sqlTextoOuNulo(principalId)})`);
      return id;
    };
    for (const i of r.itens) {
      const principalId = linha(i, null);
      for (const s of i.substituicoes) linha(s, principalId);
    }
  });
  const doPlano = `SELECT "id" FROM "biblioteca_refeicoes" WHERE "plano_id" = ${sqlTexto(planoId)}`;
  return [
    `INSERT INTO "biblioteca_planos" ("id", ${COLUNAS_DO_PLANO.map((c) => `"${c}"`).join(', ')}) VALUES\n(${sqlTexto(planoId)}, ${valores.join(', ')})\nON CONFLICT ("codigo") DO UPDATE SET ${atualizar.join(', ')};`,
    `DELETE FROM "biblioteca_itens" WHERE "refeicao_id" IN (${doPlano});`,
    `DELETE FROM "biblioteca_refeicoes" WHERE "plano_id" = ${sqlTexto(planoId)};`,
    `INSERT INTO "biblioteca_refeicoes" ("id", "plano_id", "ordem", "nome", "horario", "observacao") VALUES\n${refeicoes.join(',\n')};`,
    `INSERT INTO "biblioteca_itens" ("id", "refeicao_id", "ordem", "food_id", "quantidade_g", "medida", "substitui_item_id") VALUES\n${itens.join(',\n')};`,
  ];
}

/** Primeira linha de toda carga: é por ela que se sabe se a biblioteca já foi carregada. */
export const CABECALHO_DA_CARGA = '-- Gerado por `pnpm seed:biblioteca` a partir de conteudo/biblioteca/planos. Não editar.\n';

/**
 * Migration de dados da biblioteca. Aqui: formato, código repetido e aprovação. As regras que dependem da ficha e das
 * tabelas (`conferirPlano`) rodam antes, no `seed:biblioteca`.
 */
export function sqlSeedBiblioteca(planos: PlanoConteudo[]): string {
  if (!planos.length) throw new Error('Nenhum plano para carregar');
  const ordenados = [...planos].sort((a, b) => (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
  ordenados.forEach((p, i) => {
    const erros = errosDeFormato(schemaPlano.safeParse(p));
    if (erros.length) throw new Error(`${p.codigo}: ${erros.join('; ')}`);
    if (!aprovacaoValida(p)) throw new Error(`${p.codigo}: sem aprovação válida (o conteúdo mudou ou não foi aprovado)`);
    if (i > 0 && ordenados[i - 1].codigo === p.codigo) throw new Error(`Código repetido: ${p.codigo}`);
  });
  return `${CABECALHO_DA_CARGA}${ordenados.flatMap((p) => sqlDoPlano(p)).join('\n--> statement-breakpoint\n')}\n`;
}
