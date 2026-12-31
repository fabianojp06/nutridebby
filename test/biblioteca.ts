import { readFileSync } from 'node:fs';
import type { Pool } from 'pg';
import { montarBase, type BaseDeAlimentos } from '../src/modules/biblioteca/base';
import { hashDoConteudo, sqlSeedBiblioteca } from '../src/modules/biblioteca/conferencia';
import type { FichaDeCriterios, ItemConteudo, PlanoConteudo, RefeicaoConteudo } from '../src/modules/biblioteca/ficha';

/**
 * Conteúdo FICTÍCIO, só para teste: não é orientação clínica, não foi revisado por ninguém e nunca vai para
 * `conteudo/biblioteca/`. Os gramas foram escolhidos para a conta do teste, não para alimentar uma pessoa.
 */
export const APROVADOR_FICTICIO = { por: 'Pessoa Fictícia de Teste', crn: 'CRN-0 00000 (fictício)', em: '2000-01-01' };

export function lerTextosDaBase() {
  const ler = (f: string) => readFileSync(f, 'utf8');
  return {
    taco: ler('seeds/taco-4ed.csv'),
    usda: ler('seeds/usda-alimentos.csv'),
    medidas: ler('seeds/medidas-ibge.csv'),
    alergenicos: JSON.parse(ler('conteudo/biblioteca/alergenicos.json')) as Record<string, string[]>,
  };
}

let base: BaseDeAlimentos | undefined;
export const baseDeTeste = (): BaseDeAlimentos => (base ??= montarBase(lerTextosDaBase()));

type Sub = ItemConteudo['substituicoes'][number];
export const taco = (ref: number, gramas: number): Sub => ({ alimento: { fonte: 'taco', ref }, gramas, medida: null });
export const usda = (ref: number, gramas: number): Sub => ({ alimento: { fonte: 'usda', ref }, gramas, medida: null });
export const item = (principal: Sub, ...substituicoes: Sub[]): ItemConteudo => ({ ...principal, substituicoes });
const refeicao = (nome: string, horario: string, ...itens: ItemConteudo[]): RefeicaoConteudo => ({ nome, horario, observacao: '', itens });

export function fichaFicticia(tipo = 'ficticio'): FichaDeCriterios {
  return {
    tipo,
    criterios: [
      { nutriente: 'proteina_pct', min: 5, max: 40 },
      { nutriente: 'sodio_mg', min: null, max: 100000 },
    ],
    difMaxSubstituicaoPct: 15,
    salDePreparo: 'Texto fictício de teste.',
    naoCalculados: ['açúcar (fictício)'],
    fontes: ['Fonte fictícia de teste'],
    aprovacao: null,
  };
}

/** Onívoro: leite (principal e substituição), glúten, ovo e peixe (o peixe só numa substituição). */
export function planoFicticioA(): PlanoConteudo {
  return {
    codigo: 'ficticio-teste-a',
    tipo: 'ficticio',
    titulo: 'PLANO FICTÍCIO DE TESTE A (não usar)',
    descricao: 'Conteúdo fictício, só para testes automáticos.',
    objetivo: 'manutencao',
    condicao: null,
    padrao: 'onivoro',
    publico: 'adulto',
    energiaKcal: 1320,
    contem: ['leite', 'gluten', 'ovo', 'peixe'],
    orientacoes: 'Texto fictício de teste.',
    fontes: ['Fonte fictícia de teste'],
    versao: 1,
    refeicoes: [
      refeicao('Café da manhã', '07:00', item(taco(53, 50), taco(182, 150)), item(usda(171265, 200))),
      refeicao('Lanche da manhã', '10:00', item(taco(182, 100), taco(179, 100))),
      refeicao('Almoço', '12:30', item(taco(3, 150), taco(1, 155)), item(taco(561, 100)), item(taco(410, 120)), item(taco(260, 8))),
      refeicao('Lanche da tarde', '16:00', item(taco(488, 50), taco(461, 28))),
      refeicao('Jantar', '19:30', item(taco(3, 150), taco(53, 65)), item(taco(410, 100), taco(317, 65))),
    ],
    aprovacao: null,
  };
}

/** Vegano: só glúten e soja. */
export function planoFicticioB(): PlanoConteudo {
  return {
    ...planoFicticioA(),
    codigo: 'ficticio-teste-b',
    titulo: 'PLANO FICTÍCIO DE TESTE B (não usar)',
    padrao: 'vegano',
    energiaKcal: 920,
    contem: ['gluten', 'soja'],
    refeicoes: [
      refeicao('Café da manhã', '07:00', item(taco(53, 50), taco(182, 150))),
      refeicao('Lanche da manhã', '10:00', item(taco(182, 100), taco(179, 100))),
      refeicao('Almoço', '12:30', item(taco(3, 150), taco(1, 155)), item(taco(561, 100)), item(taco(260, 8))),
      refeicao('Lanche da tarde', '16:00', item(taco(584, 100), taco(3, 50))),
      refeicao('Jantar', '19:30', item(taco(3, 150), taco(1, 155)), item(taco(561, 100))),
    ],
  };
}

export const aprovar = <T extends PlanoConteudo | FichaDeCriterios>(c: T): T => ({ ...c, aprovacao: { ...APROVADOR_FICTICIO, hash: hashDoConteudo(c) } });

/** Plano fictício aprovado, com código próprio: os testes que gravam no banco compartilhado não se atropelam. */
export const aprovadoComCodigo = (p: PlanoConteudo, codigo: string): PlanoConteudo => aprovar({ ...p, codigo });

/** Aplica a carga gerada como o migrator faz: instrução a instrução, numa transação, pelo dono do banco. */
export async function carregarBiblioteca(owner: Pool, planos: PlanoConteudo[]): Promise<void> {
  const c = await owner.connect();
  try {
    await c.query('begin');
    for (const s of sqlSeedBiblioteca(planos).split('--> statement-breakpoint')) await c.query(s);
    await c.query('commit');
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

/**
 * Tira os planos que as migrations de carga já trazem (BB-14). Só em banco próprio (bancoProprioParaDdl): os testes que olham a
 * biblioteca inteira partem dela vazia e carregam os planos fictícios.
 */
export async function esvaziarBiblioteca(owner: Pool): Promise<void> {
  const { banco } = (await owner.query('select current_database() as banco')).rows[0] as { banco: string };
  if (!banco.startsWith('ddl_')) throw new Error(`esvaziarBiblioteca: só em banco próprio (bancoProprioParaDdl), não em ${banco}`);
  await owner.query('delete from biblioteca_planos');
}
