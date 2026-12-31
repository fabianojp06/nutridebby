/** Formato dos arquivos JSON de `conteudo/biblioteca/`. Campo desconhecido é erro: tudo entra no hash e na aprovação. */
import { z } from 'zod';
import { QUANTIDADE_MAX, QUANTIDADE_MIN } from '@/modules/plano-alimentar/constantes';
import { ALERGENICOS, CONDICOES, NUTRIENTES_DE_CRITERIO, OBJETIVOS, PADROES } from './ficha';

/** Os textos vão para a migration: o marcador do migrator do Drizzle partiria a instrução no meio. */
const texto = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .refine((s) => !s.includes('--> statement-breakpoint') && !s.includes('\0'), 'texto com marcador ou caractere proibido');
const codigo = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use minúsculas, números e hífen').max(60);

const aprovacao = z.strictObject({ por: texto(0, 200), crn: texto(0, 60), em: z.string(), hash: z.string() }).nullable();

const porcao = {
  alimento: z.strictObject({ fonte: z.enum(['taco', 'usda']), ref: z.int().positive() }),
  gramas: z.number().min(QUANTIDADE_MIN).max(QUANTIDADE_MAX),
  medida: z.strictObject({ nome: texto(1, 60), plural: texto(1, 60), gramas: z.number().positive(), qtd: z.number().positive() }).nullable(),
};

const refeicao = z.strictObject({
  nome: texto(1, 60),
  horario: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'use HH:MM'),
  observacao: texto(0, 2000),
  itens: z.array(z.strictObject({ ...porcao, substituicoes: z.array(z.strictObject(porcao)) })).min(1),
});

export const schemaPlano = z.strictObject({
  codigo,
  tipo: codigo,
  titulo: texto(1, 120),
  descricao: texto(1, 500),
  objetivo: z.enum(OBJETIVOS),
  condicao: z.enum(CONDICOES).nullable(),
  padrao: z.enum(PADROES),
  publico: z.literal('adulto'),
  energiaKcal: z.int().min(500).max(10000),
  contem: z.array(z.enum(ALERGENICOS)),
  orientacoes: texto(0, 2000),
  fontes: z.array(texto(1, 500)).min(1),
  versao: z.int().min(1),
  refeicoes: z.array(refeicao),
  aprovacao,
});

export const schemaFicha = z.strictObject({
  tipo: codigo,
  criterios: z.array(z.strictObject({ nutriente: z.enum(NUTRIENTES_DE_CRITERIO), min: z.number().nullable(), max: z.number().nullable() })),
  difMaxSubstituicaoPct: z.number().min(0).max(100),
  salDePreparo: texto(1, 1000),
  naoCalculados: z.array(texto(1, 500)),
  fontes: z.array(texto(1, 500)).min(1),
  aprovacao,
});

export const errosDeFormato = (r: { success: boolean; error?: z.ZodError }): string[] =>
  r.success ? [] : r.error!.issues.map((i) => `Formato: ${i.path.join('.') || '(raiz)'}: ${i.message}`);
