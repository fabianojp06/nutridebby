import { somarDias } from '@/modules/agenda/fuso';
import type { MetaDeHoje } from '@/modules/metas/paciente';
import { refeicaoDoDiario, rotuloDaRefeicao } from './diario-constantes';

/**
 * Plano 16, RN-220 a RN-224 (Proposta B do app do paciente, tela Hoje): o PROGRESSO DO DIA, só com dados que já existem
 * (nenhuma tabela nova). Puro (servidor e cliente: sem banco), porque o cartão de Hoje recalcula no aparelho quando o
 * paciente marca uma meta, sem `router.refresh`.
 *
 * - "Feito" (RN-221): cada tarefa do dia vale 1. As tarefas são (a) cada refeição do plano que vale hoje, feita quando há
 *   registro de hoje dela no diário ("Comi assim", "Comi outra coisa" ou registro avulso da mesma refeição, cada registro
 *   cobre uma refeição só); (b) cada meta que o app mostra, feita quando o registro de hoje é "Cumpri" ("Não cumpri" é
 *   registro, mas não é feito); (c) a consulta confirmável ou confirmada que começa nas próximas 48 h, feita quando está
 *   confirmada. Sem plano, sem meta e sem consulta, o dia não tem tarefa e o anel não aparece.
 * - "Sequência" (RN-222): dias seguidos, no calendário do consultório, com pelo menos UM registro do paciente (diário ou
 *   "Cumpri"/"Não cumpri" de uma meta), contados de hoje para trás. Hoje ainda sem registro não quebra a sequência (o dia
 *   não acabou): a conta parte de ontem. Zerou: só o texto neutro de recomeço, nunca "perdeu".
 * - Os 7 pontos (RN-223): os últimos 7 dias, do mais antigo a hoje, cheio = teve registro.
 */
export const MSG_PROGRESSO = {
  anel: (feitos: number, total: number) => `${feitos} de ${total} tarefas do dia feitas`,
  semTarefas: 'Sem tarefas hoje',
  sequencia: (n: number) => (n === 1 ? '1 dia seguido' : `${n} dias seguidos`),
  /** RN-222: zerada ou ainda sem registro — convite neutro, sem culpa e sem pressão */
  semSequencia: 'Um registro hoje começa uma nova sequência',
  pontos: (n: number) => `Últimos 7 dias: ${n} ${n === 1 ? 'dia com registro' : 'dias com registro'}`,
  tudoFeito: 'Tudo feito por hoje.',
  nadaHoje: 'Nada para marcar hoje.',
  refeicoes: { titulo: 'Refeições', de: (feitas: number, total: number) => `${feitas} de ${total}`, vazio: 'Sem refeições no plano hoje', registrar: 'Registrar' },
  metas: { titulo: 'Metas', de: (feitas: number, total: number) => `${feitas} de ${total}`, vazio: 'Sem metas para hoje', marcar: 'Marcar', ver: 'Ver metas' },
} as const;

/** RN-221 (c): a consulta só vira tarefa do dia quando começa em até 48 h. */
export const HORAS_DA_CONSULTA_NO_DIA = 48;
/** RN-222: quantos dias para trás a sequência é contada (ela nunca passa disso; 120 dias bastam para o app). */
export const DIAS_DA_SEQUENCIA = 120;

export type RefeicaoDeHoje = { nome: string; horario: string };
export type RegistroDeHoje = { refeicao: string; refeicaoDoPlano: string | null; refeicaoSlot: string | null };
export type ConsultaDoProgresso = { inicio: Date; status: string; podeConfirmar: boolean };
/** O que o mural entrega ao progresso (mesma leitura, sem consulta nova ao banco). */
export type FontesDoProgresso = { refeicoes: readonly RefeicaoDeHoje[]; registrosDeHoje: readonly RegistroDeHoje[]; consulta: ConsultaDoProgresso | null };

/** RN-221 (a): quantas refeições do plano de hoje têm registro de hoje (um registro cobre uma refeição só). */
export function refeicoesFeitas(refeicoes: readonly RefeicaoDeHoje[], registros: readonly RegistroDeHoje[]): number {
  const usados = new Set<number>();
  const livres = (i: number) => !usados.has(i);
  let feitas = 0;
  const pendentes: RefeicaoDeHoje[] = [];
  for (const r of refeicoes) {
    const rotulo = rotuloDaRefeicao(r.nome, r.horario);
    const i = registros.findIndex((g, k) => livres(k) && (g.refeicaoDoPlano === rotulo || g.refeicaoSlot === rotulo));
    if (i >= 0) {
      usados.add(i);
      feitas++;
    } else pendentes.push(r);
  }
  for (const r of pendentes) {
    const categoria = refeicaoDoDiario(r.nome);
    if (categoria === 'Outro') continue;
    const i = registros.findIndex((g, k) => livres(k) && g.refeicao === categoria && !g.refeicaoDoPlano && !g.refeicaoSlot);
    if (i >= 0) {
      usados.add(i);
      feitas++;
    }
  }
  return feitas;
}

/** O que a página (servidor) entrega ao cartão (cliente): números e dias, nada de texto de paciente. */
export type BaseDoProgresso = {
  hoje: string;
  refeicoes: { feitas: number; total: number };
  metas: { total: number };
  consulta: { total: 0 | 1; feita: boolean };
  /** há registro de hoje no diário (as metas entram à parte: mudam no aparelho) */
  diarioHoje: boolean;
  /** dias antes de hoje com registro (diário ou meta), 'AAAA-MM-DD' */
  diasAnteriores: string[];
};

export function baseDoProgresso(f: FontesDoProgresso, metas: readonly Pick<MetaDeHoje, 'id'>[], diasComRegistro: readonly string[], hoje: string, agora: Date): BaseDoProgresso {
  const c = f.consulta;
  const naJanela = c !== null && c.inicio.getTime() > agora.getTime() && c.inicio.getTime() <= agora.getTime() + HORAS_DA_CONSULTA_NO_DIA * 3_600_000;
  const confirmada = c?.status === 'confirmada';
  const vira = naJanela && (confirmada || (c?.status === 'agendada' && c.podeConfirmar));
  return {
    hoje,
    refeicoes: { feitas: refeicoesFeitas(f.refeicoes, f.registrosDeHoje), total: f.refeicoes.length },
    metas: { total: metas.length },
    consulta: { total: vira ? 1 : 0, feita: vira && confirmada },
    diarioHoje: f.registrosDeHoje.length > 0,
    diasAnteriores: diasComRegistro.filter((d) => d < hoje),
  };
}

/** O estado das metas de hoje no aparelho: quantas estão "Cumpri" e quantas têm algum registro (cumpri ou não). */
export type EstadoDasMetas = { feitas: number; registradas: number };

export function estadoDasMetas(metas: readonly Pick<MetaDeHoje, 'hoje'>[]): EstadoDasMetas {
  return { feitas: metas.filter((m) => m.hoje === true).length, registradas: metas.filter((m) => m.hoje !== null).length };
}

export type ProgressoDoDia = {
  feitos: number;
  total: number;
  /** 0 a 1 (anel) */
  proporcao: number;
  refeicoes: { feitas: number; total: number };
  metas: { feitas: number; total: number };
  sequencia: number;
  /** os 7 dias, do mais antigo a hoje */
  ultimos7: { dia: string; registro: boolean; hoje: boolean }[];
  /** quantos dos 7 têm registro */
  diasComRegistro7: number;
  falta: string;
};

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** RN-221: a frase do que falta, em tom neutro ("Falta registrar 2 refeições e marcar 1 meta."). */
export function fraseDoQueFalta(o: { refeicoes: number; metas: number; consulta: boolean; total: number }): string {
  if (o.total === 0) return MSG_PROGRESSO.nadaHoje;
  const partes: string[] = [];
  if (o.refeicoes > 0) partes.push(`registrar ${plural(o.refeicoes, 'refeição', 'refeições')}`);
  if (o.metas > 0) partes.push(`marcar ${plural(o.metas, 'meta', 'metas')}`);
  if (o.consulta) partes.push('confirmar a consulta');
  if (partes.length === 0) return MSG_PROGRESSO.tudoFeito;
  const juntas = partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
  return `Falta ${juntas}.`;
}

/** RN-222: dias seguidos de hoje (ou, sem registro hoje, de ontem) para trás. */
export function sequenciaDeDias(hoje: string, comRegistro: ReadonlySet<string>): number {
  let dia = comRegistro.has(hoje) ? hoje : somarDias(hoje, -1);
  let n = 0;
  while (n < DIAS_DA_SEQUENCIA && comRegistro.has(dia)) {
    n++;
    dia = somarDias(dia, -1);
  }
  return n;
}

export function comporProgresso(b: BaseDoProgresso, metas: EstadoDasMetas): ProgressoDoDia {
  const metasFeitas = Math.min(metas.feitas, b.metas.total);
  const total = b.refeicoes.total + b.metas.total + b.consulta.total;
  const feitos = b.refeicoes.feitas + metasFeitas + (b.consulta.feita ? 1 : 0);
  const registroHoje = b.diarioHoje || metas.registradas > 0;
  const dias = new Set(b.diasAnteriores);
  if (registroHoje) dias.add(b.hoje);
  const ultimos7 = Array.from({ length: 7 }, (_, i) => {
    const dia = somarDias(b.hoje, i - 6);
    return { dia, registro: dias.has(dia), hoje: dia === b.hoje };
  });
  return {
    feitos,
    total,
    proporcao: total === 0 ? 0 : Math.min(1, feitos / total),
    refeicoes: b.refeicoes,
    metas: { feitas: metasFeitas, total: b.metas.total },
    sequencia: sequenciaDeDias(b.hoje, dias),
    ultimos7,
    diasComRegistro7: ultimos7.filter((d) => d.registro).length,
    falta: fraseDoQueFalta({ refeicoes: b.refeicoes.total - b.refeicoes.feitas, metas: b.metas.total - metasFeitas, consulta: b.consulta.total === 1 && !b.consulta.feita, total }),
  };
}
