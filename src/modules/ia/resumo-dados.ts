import { createHash } from 'node:crypto';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { anamneses, anthropometry, consultationNotes, consultations, diaryEntries, energyCalcs, exams, mealItems, mealPlans, meals, type PatientRow } from '@/db/schema';
import { arredondar, casasDecimais, formatarDecimal } from '@/lib/numero';
import { CIRCUNFERENCIAS_DA_IA } from '@/modules/pacientes/antropometria-constantes';
import { formatarData, hojeNoFuso, idadeEm } from '@/modules/pacientes/datas';
import { faseDaAvaliacao, metodoDaAvaliacao } from '@/modules/pacientes/ferramentas-avaliacao';
import { lerCongelados } from '@/modules/plano-alimentar/congelados';
import { FORMULAS } from '@/modules/pacientes/formulas-gasto';
import type { Categoria } from './campos-enviados';
import { nomeSocialNaTransacao } from './nome-social';
import { comNomeSocial, mascarar, respostasMascaradas, textoLivre } from './pseudonimizar';
import type { Fonte, LinhaDadosUsados } from './tipos';

export type { Fonte, LinhaDadosUsados };
export type PedidoDoResumo = {
  /** O que sai para a IA: só as categorias de CATEGORIAS_POR_USO.resumo_historico. */
  dados: Partial<Record<Categoria, unknown>>;
  /** '#n' → rótulo do registro (fica na tarefa; a tela troca o índice pelo rótulo). Nunca sai para a IA. */
  fontes: Fonte[];
  /** "Dados usados" (US-120), calculada pelo sistema. Nunca sai para a IA. */
  tabela: LinhaDadosUsados[];
  /** D11: SHA-256 (hex) dos registros usados + nascimento, sexo e a escolha das notas. */
  carimbo: string;
  /** Tamanho do JSON de `dados` em bytes (UTF-8): a base da reserva (D12). */
  bytes: number;
  /** Nenhum registro do prontuário (só idade e sexo): "Ainda não há histórico para resumir." */
  vazio: boolean;
};

const DIAS_DO_DIARIO = 30;
const CATEGORIAS_DE_REGISTRO: readonly Categoria[] = ['medidas', 'gasto', 'exames', 'anamnese', 'orientacoes', 'plano', 'diario', 'notas'];

/**
 * Plano 14B (RN-120, D10, D11): o que sai no resumo — só as categorias de CATEGORIAS_POR_USO.resumo_historico (o teste
 * campos-enviados.test.ts confere), cada registro com um índice local "#n" (a tela troca pelo rótulo de `fontes`), sem id
 * do banco, sem campo do cadastro (idade no lugar do nascimento), sem a faixa de referência nem o título dos exames
 * (A-D17), diário sem foto e sem o comentário da nutricionista (A-D8), notas só com a caixa; todo texto livre pela
 * máscara (RN-115). Datas de instantes (cálculo, diário, publicação) no fuso do consultório (RN-06). Lê dentro do
 * withTenant de quem chama (app no pedido, worker no portão); não devolve nada à tela (sem auditRead). Plano 18 (RN-282):
 * o nome social entra só na máscara (`outrosNomes`).
 */
export async function montarPedidoDoResumo(tx: Tx, p: PatientRow, o: { notasPrivadas: boolean; agora: Date; fuso: string }): Promise<PedidoDoResumo> {
  const alvo = comNomeSocial({ nome: p.nome, email: p.email, telefone: p.telefoneE164 }, await nomeSocialNaTransacao(tx, p.id));
  const fontes: Fonte[] = [];
  const marcas: string[] = [];
  const indice = (rotulo: string, tabela: string, id: string, atualizado: Date) => {
    marcas.push(`${tabela}:${id}:${atualizado.toISOString()}`);
    const i = `#${fontes.length + 1}`;
    fontes.push({ indice: i, rotulo });
    return i;
  };
  const diaNoFuso = (d: Date) => hojeNoFuso(o.fuso, d);

  const ant = (
    await tx.select().from(anthropometry).where(eq(anthropometry.patientId, p.id)).orderBy(desc(anthropometry.data), desc(anthropometry.createdAt)).limit(10)
  ).reverse();
  const calc = (await tx.select().from(energyCalcs).where(eq(energyCalcs.patientId, p.id)).orderBy(desc(energyCalcs.createdAt)).limit(3)).reverse();
  const exs = (
    await tx
      .select()
      .from(exams)
      .where(and(eq(exams.patientId, p.id), sql`jsonb_array_length(${exams.valores}) > 0`))
      .orderBy(desc(exams.data), desc(exams.createdAt))
      .limit(10)
  ).reverse();
  const [ana] = await tx.select().from(anamneses).where(eq(anamneses.patientId, p.id)).orderBy(desc(anamneses.data), desc(anamneses.createdAt)).limit(1);
  const ats = (
    await tx.select().from(consultations).where(eq(consultations.patientId, p.id)).orderBy(desc(consultations.data), desc(consultations.createdAt)).limit(10)
  ).reverse();
  const notas =
    o.notasPrivadas && ats.length
      ? await tx
          .select()
          .from(consultationNotes)
          .where(and(eq(consultationNotes.patientId, p.id), inArray(consultationNotes.consultationId, ats.map((a) => a.id))))
      : [];
  const [pub] = await tx.select().from(mealPlans).where(and(eq(mealPlans.patientId, p.id), eq(mealPlans.status, 'publicado')));
  const desde = new Date(o.agora.getTime() - DIAS_DO_DIARIO * 86_400_000);
  const dia = (
    await tx.select().from(diaryEntries).where(and(eq(diaryEntries.patientId, p.id), gte(diaryEntries.dataHora, desde))).orderBy(desc(diaryEntries.dataHora))
  ).reverse();

  const dados: Partial<Record<Categoria, unknown>> = {
    idade: p.dataNascimento ? idadeEm(p.dataNascimento, hojeNoFuso(o.fuso, o.agora)) : null,
    sexo: p.sexo ?? null,
  };
  // Plano 21 (RN-346, RN-340, AF-D5, C-339): lista fechada — as mesmas chaves de antes; circunferências só de
  // CIRCUNFERENCIAS_DA_IA, %G só de dobras, peso, altura e IMC nulos com peso ou altura estimados (RN-340), IMC nulo na
  // gestante. Nunca diâmetros, bioimpedância, Weltman, fase, gestação, observação, versões, fotos ou anexos. A tabela
  // "Dados usados" sai destes mesmos valores (o que a tela mostra é o que a IA recebeu).
  const medidas: MedidaEnviada[] = ant.map((a) => {
    const estimado = a.pesoEstimado || a.alturaEstimada;
    return {
      indice: indice(`antropometria de ${formatarData(a.data)}`, 'anthropometry', a.id, a.updatedAt),
      data: a.data,
      peso_kg: estimado ? null : a.pesoKg,
      altura_cm: estimado ? null : a.alturaCm,
      imc: estimado || faseDaAvaliacao(a, p.dataNascimento) === 'gestante' ? null : a.imc,
      gordura_pct: metodoDaAvaliacao(a) === 'dobras' ? a.percGordura : null,
      circunferencias_cm: circunferenciasDaIa(a.circunferencias),
    };
  });
  if (medidas.length) dados.medidas = medidas;
  if (calc.length) {
    dados.gasto = calc.map((c): GastoEnviado => {
      const data = diaNoFuso(c.createdAt);
      // Plano 21, minimização (RN-340, RN-346): nível, atividades, injúria, MLG e objetivo nunca vão, nem pela conta.
      // Com peso ou altura estimados, ou numa fórmula que usa a MLG (Katch-McArdle, Tinsley: TMB = f(MLG), que com o peso
      // de `medidas` dá o %G), a TMB e o GET deixariam a IA inferir a medida — os dois saem nulos.
      const usaMlg = FORMULAS.find((f) => f.id === c.formula)?.entradas.includes('mlg') ?? false;
      const semKcal = c.pesoEstimado || c.alturaEstimada || usaMlg;
      // GET = TMB × fator × injúria + atividades: com injúria ou atividades, TMB e fator saem nulos (o GET sozinho não
      // revela os componentes). No EER (GET direto), TMB e fator já são nulos.
      const semComponentes = c.fatorInjuria !== null || c.atividades.length > 0;
      // energy_calcs não tem updated_at (o cálculo não é editado): o created_at marca o registro (D11)
      return {
        indice: indice(`cálculo de gasto energético de ${formatarData(data)}`, 'energy_calcs', c.id, c.createdAt),
        data,
        formula: c.formula, // o id, não o nome com o ano (AF-D70)
        fator_atividade: semComponentes ? null : c.fatorAtividade,
        tmb_kcal: semKcal || semComponentes || c.tmb === null ? null : Math.round(c.tmb),
        get_kcal: semKcal ? null : Math.round(c.get),
      };
    });
  }
  if (exs.length) {
    dados.exames = exs.map((e) => ({
      indice: indice(`exame de ${formatarData(e.data)}`, 'exams', e.id, e.updatedAt),
      data: e.data,
      // A-D17: sem a faixa de referência; sem o título (texto livre que não é preciso) nem o id da tarefa de IA
      valores: e.valores.map((v) => ({ marcador: mascarar(v.nome, alvo), valor: v.valor, unidade: v.unidade })),
    }));
  }
  if (ana) {
    dados.anamnese = { indice: indice(`anamnese de ${formatarData(ana.data)}`, 'anamneses', ana.id, ana.updatedAt), data: ana.data, respostas: respostasMascaradas(ana, alvo) };
  }
  const comOrientacao = ats.filter((a) => a.orientacoesPaciente?.trim());
  if (comOrientacao.length) {
    dados.orientacoes = comOrientacao.map((a) => ({
      indice: indice(`atendimento de ${formatarData(a.data)}`, 'consultations', a.id, a.updatedAt),
      data: a.data,
      texto: textoLivre(a.orientacoesPaciente, alvo),
    }));
  }
  if (pub) {
    const rs = await tx.select().from(meals).where(eq(meals.planId, pub.id)).orderBy(meals.ordem);
    const its = await tx.select().from(mealItems).where(eq(mealItems.planId, pub.id)).orderBy(mealItems.ordem);
    const publicadoEm = diaNoFuso(pub.publicadoEm ?? pub.updatedAt);
    // sem o título do plano (texto livre que não é preciso); só os itens principais (as substituições ficam de fora).
    // Plano 19 (D26, RN-109: nada novo sai): o nome do item pelo leitor único dos congelados (RN-237); a refeição em texto
    // livre vai sem itens e SEM o texto (`descricao_livre` nunca sai); dias, lista de substituição, materiais, micros e
    // perfil de referência também não
    dados.plano = {
      indice: indice(`plano publicado em ${formatarData(publicadoEm)}`, 'meal_plans', pub.id, pub.updatedAt),
      publicado_em: publicadoEm,
      refeicoes: rs.map((r) => ({
        nome: textoLivre(r.nome, alvo),
        horario: r.horario?.slice(0, 5) ?? null,
        itens: its.filter((i) => i.mealId === r.id && !i.substituiItemId).map((i) => ({ alimento: nomeCongelado(i.nutrientes), gramas: i.quantidadeG })),
      })),
      orientacoes: textoLivre(pub.orientacoes, alvo),
    };
  }
  if (dia.length) {
    dados.diario = dia.map((d) => {
      const data = diaNoFuso(d.dataHora);
      // A-D8: sem a foto e sem o comentário da nutricionista
      return { indice: indice(`diário de ${formatarData(data)}`, 'diary_entries', d.id, d.updatedAt), data, refeicao: d.refeicao, resposta: d.resposta, texto: textoLivre(d.texto, alvo) };
    });
  }
  if (notas.length) {
    const ordem = new Map(ats.map((a, i) => [a.id, i]));
    const dataDe = new Map(ats.map((a) => [a.id, a.data]));
    dados.notas = [...notas]
      .sort((a, b) => ordem.get(a.consultationId)! - ordem.get(b.consultationId)!)
      .map((x) => ({
        indice: indice(`nota privada de ${formatarData(dataDe.get(x.consultationId)!)}`, 'consultation_notes', x.id, x.updatedAt),
        data: dataDe.get(x.consultationId)!,
        texto: textoLivre(x.texto, alvo),
      }));
  }
  const vazio = !CATEGORIAS_DE_REGISTRO.some((k) => k in dados);
  const carimbo = createHash('sha256')
    .update([...marcas.sort(), `nasc:${p.dataNascimento ?? ''}`, `sexo:${p.sexo ?? ''}`, `notas:${o.notasPrivadas}`].join('\n'))
    .digest('hex');
  return { dados, fontes, tabela: tabelaDadosUsados(medidas, exs), carimbo, bytes: Buffer.byteLength(JSON.stringify(dados), 'utf8'), vazio };
}

/** Só as circunferências de CIRCUNFERENCIAS_DA_IA presentes, por id exato (RN-346). */
function circunferenciasDaIa(todas: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of CIRCUNFERENCIAS_DA_IA) {
    const v = todas[id];
    if (typeof v === 'number' && Number.isFinite(v)) out[id] = v;
  }
  return out;
}

/** O nome congelado na publicação (RN-237, só por `lerCongelados`); congelado ausente ou fora do formato → null (como antes). */
function nomeCongelado(n: unknown): string | null {
  if (n === null || n === undefined) return null;
  try {
    return lerCongelados(n).nome || null;
  } catch {
    return null;
  }
}

const sinal = (d: number) => (d > 0 ? '+' : d < 0 ? '−' : '');
const num = (v: number) => formatarDecimal(v, casasDecimais(v));

/** US-120 "Dados usados": do primeiro ao último dos registros enviados (os mesmos valores do pedido), com a diferença calculada pelo sistema. */
/** Uma avaliação como sai no resumo (`dados.medidas[i]`). */
type MedidaEnviada = {
  indice: string;
  data: string;
  peso_kg: number | null;
  altura_cm: number | null;
  imc: number | null;
  gordura_pct: number | null;
  circunferencias_cm: Record<string, number>;
};

/**
 * Um cálculo de gasto no pedido do resumo: a lista fechada de hoje (Plano 21, RN-346: nenhuma chave nova). Minimização
 * (RN-340, RN-346): `tmb_kcal` e `fator_atividade` nulos no EER; `tmb_kcal` e `get_kcal` nulos com peso ou altura
 * estimados e nas fórmulas que usam a MLG (a TMB é função só dela); `tmb_kcal` e `fator_atividade` nulos com injúria ou
 * atividades (com os três, a IA recuperaria o fator de injúria ou a parcela das atividades).
 */
export type GastoEnviado = {
  indice: string;
  data: string;
  formula: string;
  fator_atividade: number | null;
  tmb_kcal: number | null;
  get_kcal: number | null;
};

function tabelaDadosUsados(medidas: readonly MedidaEnviada[], exs: (typeof exams.$inferSelect)[]): LinhaDadosUsados[] {
  const linha = (rotulo: string, unidade: string, a: { v: number; d: string }, b: { v: number; d: string }): LinhaDadosUsados => {
    // a diferença com as casas do valor mais preciso (82,4 → 78,9 dá −3,5, sem o resto da conta em ponto flutuante)
    const dif = arredondar(b.v - a.v, Math.max(casasDecimais(a.v), casasDecimais(b.v)));
    const u = unidade ? ` ${unidade}` : '';
    return { rotulo, texto: `${num(a.v)}${u} em ${formatarData(a.d)} → ${num(b.v)}${u} em ${formatarData(b.d)} (${sinal(dif)}${num(Math.abs(dif))}${u})` };
  };
  const out: LinhaDadosUsados[] = [];
  // Plano 21 (RN-346): das medidas ENVIADAS (já sem estimados, sem o IMC da gestante e com o %G só de dobras): primeiro e
  // último ponto com valor de cada uma, com 2 pontos ou mais
  const deMedida = (rotulo: string, unidade: string, valor: (m: MedidaEnviada) => number | null) => {
    const pts = medidas.flatMap((m) => {
      const v = valor(m);
      return v === null ? [] : [{ v, d: m.data }];
    });
    if (pts.length >= 2) out.push(linha(rotulo, unidade, pts[0], pts.at(-1)!));
  };
  deMedida('Peso', 'kg', (m) => m.peso_kg);
  deMedida('IMC', 'kg/m²', (m) => m.imc);
  deMedida('Gordura corporal', '%', (m) => m.gordura_pct);
  const series = new Map<string, { nome: string; unidade: string; pontos: { v: number; d: string }[] }>();
  for (const e of exs) {
    for (const v of e.valores) {
      const k = `${v.nome}|${v.unidade ?? ''}`;
      const s = series.get(k) ?? { nome: v.nome, unidade: v.unidade ?? '', pontos: [] };
      s.pontos.push({ v: v.valor, d: e.data });
      series.set(k, s);
    }
  }
  for (const s of series.values()) if (s.pontos.length >= 2) out.push(linha(s.nome, s.unidade, s.pontos[0], s.pontos.at(-1)!));
  return out;
}
