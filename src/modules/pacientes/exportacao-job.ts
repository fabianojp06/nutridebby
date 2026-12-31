import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { fromDrizzle, type PgBoss } from 'pg-boss';
import type { Db, Tx } from '@/db/client';
import {
  anamneses,
  aniversarioAutorizacoes,
  anthropometry,
  anthropometryFiles,
  anthropometryVersoes,
  appointments,
  consents,
  consultations,
  contents,
  dataExports,
  diaryEntries,
  energyCalcs,
  examSubmissions,
  exams,
  examVersoes,
  examInterpretacoes,
  foods,
  iaAutorizacoes,
  iaTarefas,
  lembretesRotina,
  mealItems,
  mealPlans,
  meals,
  metasPaciente,
  metasRegistros,
  notifications,
  opinioes,
  patientCadastro,
  patients,
  planoConteudos,
  planoListasSubstituicao,
  privacyRequests,
  pushSubscriptions,
  questionarioEnvios,
  recordatorioItens,
  recordatorios,
  storedFiles,
  user,
  locaisAtendimento,
  type CategoriaMeta,
  type LembreteSugerido,
  type SituacaoEnvio,
  type SituacaoMeta,
  type ViaResposta,
  type MacrosPrescritos,
  type PlanoConteudoRow,
  type ValoresDaReferencia,
  type TenantRow,
} from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { enqueueEmail } from '@/email/queue';
import { getBoss } from '@/jobs/boss';
import { getEnv } from '@/env';
import { logger } from '@/lib/logger';
import {
  apagarArquivo,
  CotaEsgotadaError,
  motivoDoErro,
  resolverCaminho,
  salvarArquivo,
} from '@/modules/plataforma/armazenamento';
import {
  buscarTenant,
  listarTenantsParaVarredura,
  tenantIsActive,
} from '@/modules/plataforma/tenant-status';
import type { Fonte } from '@/modules/alimentos/fontes';
import type { TipoConteudo } from '@/modules/conteudo/constantes';
import { conteudosDoTitular, type ConteudosDoTitular } from '@/modules/conteudo/titular';
import { MSG_LIGADOS } from '@/modules/plano-alimentar/biblioteca-constantes';
import type { MicrosPorCem } from '@/modules/plano-alimentar/calculo';
import { lerCongelados, type Congelado } from '@/modules/plano-alimentar/congelados';
import { agruparRefeicoes } from '@/modules/recordatorio/itens';
import { rotuloDosDiasPorExtenso, type DiaDaSemana } from '@/modules/plano-alimentar/dias';
import { gruposDaCopia } from '@/modules/plano-alimentar/ligados';
import type { GrupoDaListaLigada } from '@/modules/plano-alimentar/tipos';
import { DESTINO_ROTULO, ROTULO_DESTINO_LEGADO, type DestinoIA } from '@/modules/ia/constantes';
import { iaNutriParaExportacao, type IaNutriExportado } from '@/modules/ia/nutri-paciente/lgpd';
import { documentosParaExportacao, type DocumentoExportado } from '@/modules/documentos/lgpd-documentos';
import { financeiroParaExportacao, type FinanceiroExportado } from '@/modules/financeiro/titular';
import { pesquisasParaExportacao, type PesquisaExportada } from '@/modules/nps/titular';
import { compartilhamentosDoTitular, type Compartilhamento } from '@/modules/google-agenda/compartilhamentos';
import { tarefasParaExportacao, type TarefaExportada } from '@/modules/tarefas/titular';
import { mensagensParaExportacao, type ConversaExportada, type MensagemExportada } from '@/modules/mensagens/lgpd';
import { ROTULO_RESPOSTA, type RespostaDoDiario } from '@/modules/portal/diario-constantes';
import { respostaParaCampo, type Pergunta, type Resposta } from './anamnese-tipos';
import { ESCOLARIDADES, ESTADOS_CIVIS, IDENTIDADES_DE_GENERO, type Opcao } from './cadastro-textos';
import { formatarCep } from './cep';
import { formatarCpf } from './cpf';
import { POSICOES_DE_FOTO, type Fase, type MetodoComposicao } from './antropometria-constantes';
import { ROTULO_MOTIVO_RECUSA, type MotivoRecusa } from './exames-enviados-constantes';
import { hojeNoFuso } from './datas';
import { faseDaAvaliacao, metodoDaAvaliacao } from './ferramentas-avaliacao';
import { EXPORTACAO_VALIDADE_MS, linkDaExportacao } from './exportacao';
import { kcal, nomeDaFormula, rotuloDoProtocolo } from './formulas';
import { formatarTelefone } from './telefone';
import { renderizarProntuario } from './prontuario-pdf';

// Só o worker importa este arquivo (e o PDF): @react-pdf/renderer fica fora do grafo do Next.

/** Plano 18 (§10): o cadastro complementar no `dados.json`. */
export type CadastroExportado = {
  cpf: string | null;
  nomeSocial: string | null;
  identidadeDeGenero: string | null;
  estadoCivil: string | null;
  escolaridade: string | null;
  ocupacao: string | null;
  nacionalidade: string | null;
  naturalidade: string | null;
  telefoneFixo: string | null;
  endereco: {
    cep: string | null;
    rua: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
  };
  observacao: string | null;
};

/** O rótulo da tela de um valor de lista fechada (um valor fora da lista, que o CHECK não deixa gravar, sai como está). */
const rotuloDe = (opcoes: readonly Opcao<string>[], valor: string | null) =>
  valor === null ? null : (opcoes.find((o) => o.valor === valor)?.rotulo ?? valor);

/**
 * Plano 18 (§10, D18): o cadastro complementar por inclusão explícita — cada coluna nomeada aqui (as decisões de cada
 * coluna em `colunas-decididas.test.ts`); uma coluna nova da tabela não entra sem passar por lá.
 */
async function cadastroParaExportacao(tx: Tx, patientId: string): Promise<CadastroExportado | null> {
  const [c] = await tx
    .select({
      cpf: patientCadastro.cpf,
      nomeSocial: patientCadastro.nomeSocial,
      identidadeGenero: patientCadastro.identidadeGenero,
      estadoCivil: patientCadastro.estadoCivil,
      escolaridade: patientCadastro.escolaridade,
      ocupacao: patientCadastro.ocupacao,
      nacionalidade: patientCadastro.nacionalidade,
      naturalidade: patientCadastro.naturalidade,
      telefoneFixoE164: patientCadastro.telefoneFixoE164,
      cep: patientCadastro.cep,
      logradouro: patientCadastro.logradouro,
      numero: patientCadastro.numero,
      complemento: patientCadastro.complemento,
      bairro: patientCadastro.bairro,
      cidade: patientCadastro.cidade,
      uf: patientCadastro.uf,
      observacao: patientCadastro.observacao,
    })
    .from(patientCadastro)
    .where(eq(patientCadastro.patientId, patientId));
  if (!c) return null;
  return {
    cpf: c.cpf ? formatarCpf(c.cpf) : null,
    nomeSocial: c.nomeSocial,
    identidadeDeGenero: rotuloDe(IDENTIDADES_DE_GENERO, c.identidadeGenero),
    estadoCivil: rotuloDe(ESTADOS_CIVIS, c.estadoCivil),
    escolaridade: rotuloDe(ESCOLARIDADES, c.escolaridade),
    ocupacao: c.ocupacao,
    nacionalidade: c.nacionalidade,
    naturalidade: c.naturalidade,
    telefoneFixo: c.telefoneFixoE164 ? formatarTelefone(c.telefoneFixoE164) : null,
    endereco: {
      cep: c.cep ? formatarCep(c.cep) : null,
      rua: c.logradouro,
      numero: c.numero,
      complemento: c.complemento,
      bairro: c.bairro,
      cidade: c.cidade,
      uf: c.uf,
    },
    observacao: c.observacao,
  };
}

/** US-046 (Plano 06): `equipe` = pedida pela nutricionista; `titular` = pelo paciente no portal (sem rascunho). */
export type EscopoExportacao = 'equipe' | 'titular';

/**
 * Plano 21 (US-342, RN-353, AF-D43): uma versão anterior da avaliação — quando foi alterada, o número e os valores de
 * antes (`anthropometry_versoes.dados`, o OLD das colunas clínicas, com os nomes do banco). A `justificativa` é texto da
 * equipe: só no escopo `equipe` (precedentes do motivo de cancelamento da nutricionista e do `motivo_retificacao`); no
 * `titular`, a chave não existe. Nunca quem alterou.
 */
export type VersaoExportada = { data: string; versao: number; valores: Record<string, unknown>; justificativa?: string };
/**
 * Plano 21 (RN-353): uma foto, anexo ou laudo do equipamento da avaliação — data, tipo, posição (só a foto), formato, a
 * concordância do paciente (só a foto) e o caminho no ZIP (`avaliacoes/AAAA-MM-DD_<n>/…`) ou "fora do ZIP" (teto de
 * memória ou arquivo sumido). Nunca o caminho do disco, o tamanho nem quem incluiu.
 */
export type ArquivoExportado = {
  data: string;
  tipo: 'foto' | 'anexo' | 'laudo_equipamento';
  posicao: (typeof POSICOES_DE_FOTO)[number] | null;
  formato: 'jpg' | 'png' | 'pdf';
  concordanciaEm: string | null;
  caminho: string;
};
/** O caminho do arquivo da avaliação que não foi no ZIP (US-342: "fora do ZIP" na lista). */
export const FORA_DO_ZIP = 'fora do ZIP';
/**
 * Plano 21 (§9.1, RN-353): a avaliação física com as colunas novas, nos dois escopos e também com o peso oculto (RN-204).
 * Método e fase pelos helpers (`metodoDaAvaliacao`, `faseDaAvaliacao`: a linha anterior ao Plano 21 tem os dois nulos);
 * `protocolo` é o id e `protocoloRotulo` o rótulo da fonte única (`rotuloDoProtocolo`, pelo sexo do cadastro). As chaves dos
 * jsonb são os ids gravados (rótulos em `GRUPOS_DE_CIRCUNFERENCIA`, `DOBRAS` e `CAMPOS_BIA`). Nunca a classificação, a
 * faixa, o fracionamento ou outra estimativa calculada na leitura (C-333).
 */
export type AvaliacaoExportada = {
  data: string;
  fase: Fase;
  pesoKg: number;
  pesoEstimado: boolean;
  alturaCm: number;
  alturaEstimada: boolean;
  imc: number | null;
  idadeGestacionalDias: number | null;
  pesoPreGestacionalKg: number | null;
  metodoComposicao: MetodoComposicao;
  protocolo: string;
  protocoloRotulo: string;
  densidade: number | null;
  percGordura: number | null;
  versaoFormulas: number;
  circunferencias: Record<string, number>;
  dobrasMm: Record<string, number>;
  diametrosCm: Record<string, number>;
  bioimpedancia: Record<string, number | string | boolean>;
  weltmanCm: Record<string, number>;
  alturaJoelhoCm: number | null;
  observacao: string | null;
  /**
   * Plano 21B (RN-651, LB-D10, §9.2): quais valores da bioimpedância a IA leu do relatório da balança e a nutricionista
   * conferiu (`campos` = os ids, como o resto do dados.json; `conferidoEm` em ISO; `tarefaId` = o pedido à IA). Nos dois
   * escopos; NUNCA quem conferiu (`bia_ia_conferido_por` é da equipe). `null` = sem origem de IA (digitada, ou a origem
   * saiu quando o valor mudou).
   */
  bioimpedanciaOrigem?: { campos: string[]; conferidoEm: string; tarefaId: string } | null;
  versoes: VersaoExportada[];
  arquivos: ArquivoExportado[];
};
/** Plano 28 (US-574): a opinião do titular no `dados.json` (datas em ISO). */
export type OpiniaoExportada = {
  nota: number;
  comentario: string | null;
  autorizouPublicarEm: string | null;
  autorizacaoVersao: string | null;
  mostrarComo: string;
  nomeNoSite: string;
  situacao: string;
  resposta: string | null;
  respondidaEm: string | null;
  criadaEm: string;
  atualizadaEm: string;
};

export type DadosExportacao = {
  versao: 1;
  geradoEm: string;
  /** Data da emissão no fuso do tenant (RN-06): 22h em São Paulo ainda é o mesmo dia. */
  dataEmissao: string;
  paciente: {
    nome: string;
    dataNascimento: string | null;
    sexo: string | null;
    email: string;
    telefone: string | null;
    status: string;
    cadastradoEm: string;
    /**
     * Plano 11 (legado, RN-128): a ciência do aviso de IA e o "Não usar IA" — saem só quando preenchidos (as colunas estão
     * congeladas desde o Plano 14A; o esperado em produção é nunca).
     */
    avisoIa?: { versao: string; em: string; canal: string };
    avisoIaEnviadoEm?: string;
    recusouIaEm?: string;
    /**
     * Plano 14A (US-113, LGPD art. 18): cada evento da autorização de IA — autorizou, retirou, pedido por e-mail — com a
     * versão, os usos, o destino (código e rótulo, RN-109), o canal, o ato, o registro, o IP e o user-agent (nulos no papel,
     * no pedido e na retirada pela nutricionista); `termo` = a foto ou o PDF do termo em papel no ZIP (`autorizacao-ia/…`).
     * O HMAC do e-mail não sai (não serve ao titular).
     */
    autorizacoesIa: {
      evento: string;
      versao: string | null;
      usos: string[] | null;
      destino: { codigo: string; rotulo: string } | null;
      canal: string;
      em: string;
      registradoEm: string;
      ip: string | null;
      userAgent: string | null;
      termo: string | null;
    }[];
    /**
     * Plano 16 (G-D1, D6 ★ revista na revisão do plano): preferência de exibição no app definida pela nutricionista ("Não
     * mostrar peso no app", desde quando) — nos DOIS escopos: é dado pessoal do titular (LGPD art. 5º, I; art. 18, II). Tirar
     * da cópia do titular só com o parecer do advogado (E-09) e a base no LEIA-ME. O peso das avaliações vai nos dois (RN-204).
     */
    pesoOcultoNoAppEm: string | null;
    /** Plano 17 (§5.5): "Pausar todos os lembretes" (desde quando), escolha do próprio titular — nos dois escopos. */
    lembretesPausadosEm: string | null;
    /**
     * Plano 18 (§10, D18, RN-262): o cadastro complementar (`patient_cadastro`) — nos dois escopos. CPF e telefone fixo
     * formatados como a tela; identidade de gênero, estado civil e escolaridade pelo rótulo que a tela mostra (LGPD, art.
     * 18, II e V; art. 19, § 3º); CEP como a tela. O único lugar fora do formulário com o CPF (RN-262). Sem linha (nunca
     * preenchido): `null`.
     */
    cadastro: CadastroExportado | null;
  };
  anamneses: {
    data: string;
    modelo: string;
    respostas: { pergunta: string; resposta: string }[];
    /**
     * Plano 27 (RN-531): a anamnese copiada de um questionário — quando o paciente respondeu (ISO e o dia no fuso do
     * consultório), pelo vínculo do envio; o prontuario.pdf leva a nota SIC. Nulo na anamnese comum.
     */
    origemQuestionario: { respondidoEm: string; diaDaResposta: string } | null;
  }[];
  antropometria: AvaliacaoExportada[];
  /**
   * Plano 21 (RN-353, §9.4): as colunas do gasto 2 — `formula` com o nome e o ano (fonte única `nomeDaFormula`); no EER,
   * `fatorAtividade` e `tmbKcal` nulos. Os ids das avaliações (`anthropometry_id`, `mlg_anthropometry_id`) não saem.
   */
  gastoEnergetico: {
    data: string;
    formula: string;
    pesoKg: number;
    alturaCm: number;
    idade: number;
    fatorAtividade: number | null;
    tmbKcal: number | null;
    getKcal: number;
    nivelAtividade: string | null;
    mlgKg: number | null;
    mlgMetodo: string | null;
    pesoEstimado: boolean;
    alturaEstimada: boolean;
    atividades: { id: string; met: number; minutosDia: number; diasSemana: number }[];
    fatorInjuria: number | null;
    injuriaMotivo: string | null;
    fase: string | null;
    idadeGestacionalDias: number | null;
    pesoDesejadoKg: number | null;
    prazoDias: number | null;
    energiaObjetivoKcal: number | null;
    versaoFormula: number;
  }[];
  exames: {
    data: string;
    titulo: string;
    temLaudo: boolean;
    /** Caminho do laudo dentro do ZIP (`laudos/…`); null se não há laudo ou se ele ficou de fora. */
    laudo: string | null;
    /**
     * Plano 11: `iaTarefaId` = a linha veio de uma sugestão da IA conferida (liga com `ia[].id`). Plano 22 (RN-376):
     * `refMin`/`refMax`, a faixa numérica do laudo, quando informada.
     */
    valores: { nome: string; valor: number; unidade: string | null; referencia: string | null; iaTarefaId?: string; refMin?: number; refMax?: number }[];
    /**
     * Plano 22 (RN-378, EP-D41; Review Focus 6): o estado do exame antes de cada edição (`exam_versoes`, staff_only, por
     * inclusão explícita), da mais antiga para a mais nova — sem a justificativa e sem o autor (RN-399).
     */
    versoesAnteriores: {
      versao: number;
      titulo: string;
      data: string;
      valores: { nome: string; valor: number; unidade: string | null; referencia: string | null; iaTarefaId?: string; refMin?: number; refMax?: number }[];
      alteradoEm: string;
    }[];
    /**
     * Plano 22 (RN-383, RN-399, EP-D19; Review Focus 6): a nota de interpretação em vigor (`exam_interpretacoes`,
     * staff_only, por inclusão explícita) — nos dois escopos: é a interpretação clínica do exame do próprio titular
     * (prontuário), não nota privada; o campo diz isso à nutricionista. `null` sem nota (ou apagada). Nunca vai ao PDF.
     */
    notaDeInterpretacao: string | null;
    /** Só no escopo da equipe: as versões da nota antes da em vigor (`texto` nulo = "Apagar nota"), sem o autor. */
    notasAnteriores?: { versao: number; texto: string | null; criadoEm: string }[];
    /**
     * Plano 22 (RN-385, RN-399; Review Focus 6): desde quando o exame aparece no app do paciente ("Mostrar no app"), em
     * ISO; `null` = não aparece. Quem ligou e quem retirou ficam no audit_log, não aqui.
     */
    mostradoNoAppEm: string | null;
  }[];
  /** Só as orientações: notas privadas (staff_only) nunca saem (US-016). */
  /** Plano 23 (RN-438): a previsão de retorno do atendimento (a exportação lista as colunas de `consultations` à mão). */
  atendimentos: { data: string; orientacoes: string | null; retornoPrevistoEm: string | null }[];
  /** Planos alimentares: todas as versões; o rascunho só no escopo da equipe. Publicado/arquivado com os valores congelados (D10). */
  planos: {
    versao: number;
    status: string;
    titulo: string;
    publicadoEm: string | null;
    metaKcal: number | null;
    orientacoes: string;
    /** Plano 19 (RN-257; RN-243): `calculado` (alimentos e quantidades) ou `livre` (texto por refeição). */
    modo: string;
    /** RN-244: a distribuição de macros do plano, em % do VET (só no modo livre). */
    macrosPrescritos: MacrosPrescritos | null;
    /** RN-238: a cópia do perfil de referência feita na publicação (só publicado/arquivado; nula sem perfil). */
    referencia: { nome: string; fonte: string; valores: ValoresDaReferencia } | null;
    /** RN-239: as chaves dos nutrientes mostrados em "Nutrientes do paciente". */
    nutrientesExibidos: string[];
    refeicoes: {
      nome: string;
      horario: string;
      observacao: string;
      /** RN-246: os dias em que a refeição vale — o rótulo ("Segunda a sexta") e os números (0 = domingo … 6 = sábado). */
      diasSemana: { rotulo: string; numeros: number[] };
      /** RN-243: o texto da refeição no plano em texto livre (nulo no calculado). */
      descricaoLivre: string | null;
      /** US-054 (Plano 07): o título da receita sugerida na refeição (null sem sugestão ou se o conteúdo não existe mais). */
      sugestaoDeReceita: string | null;
      /**
       * RN-257: `fonte` e `micros` (por 100 g) como congelados na publicação (RN-237); no rascunho, a fonte atual do
       * alimento e `micros` nulo (nada congelado). `micros` nulo no publicado = plano publicado antes do Plano 19.
       */
      itens: { alimento: string; quantidadeG: number; medida: string | null; substituiDe: string | null; fonte: Fonte; micros: MicrosPorCem | null }[];
    }[];
    /** RN-252: as listas de substituição ligadas (as cópias feitas na ligação). */
    listasSubstituicao: { nome: string; orientacao: string; copiadaEm: string; grupos: GrupoDaListaLigada[] }[];
    /**
     * RN-253: receitas e materiais ligados (tipo e título). No escopo `titular`, só o conteúdo que ainda existe e está
     * publicado (como a sugestão de receita); na `equipe`, todos — o excluído como "{título} (excluído)", com tipo nulo.
     */
    conteudosLigados: { tipo: TipoConteudo | null; titulo: string }[];
  }[];
  pedidosLgpd: { tipo: string; status: string; prazo: string; concluidoEm: string | null }[];
  /**
   * Plano 05: consultas da agenda. O motivo do cancelamento só quando o paciente cancelou: o da nutricionista é
   * anotação dela ("Só você vê.", como as notas privadas — US-016).
   */
  consultas: {
    inicio: string;
    fim: string;
    modalidade: string;
    status: string;
    origem: string;
    canceladoPor: string | null;
    motivoCancelamento: string | null;
    /** Plano 23 (RN-438): o nome do local (null na consulta anterior ao Plano 23); nunca o endereço nem a sala. */
    local: string | null;
  }[];
  /** Plano 05: mensagens ao titular (tipo, canal, situação e datas) — sem texto, número de destino nem ids do provedor. */
  lembretes: { tipo: string; canal: string; status: string; agendadaPara: string; enviadaEm: string | null; motivoNaoEnviado: string | null }[];
  /**
   * Plano 17 (§5.5): lembretes de rotina por push (configuração da equipe, o nome do suplemento ou o texto livre e a escolha
   * do titular de desligar) — nos dois escopos. Sem a marca do último envio (lembretes_rotina_envios: registro técnico do
   * worker, STAFF_ONLY) nem quem criou. A chave `lembretes` é das mensagens das consultas (Plano 05).
   */
  lembretesDeRotina: { tipo: string; config: unknown; texto: string | null; ligado: boolean; desligadoPeloPacienteEm: string | null; criadoEm: string }[];
  /** D13: aceites do termo do paciente neste consultório (pela conta ou pela página pública), com o IP do aceite. */
  aceitesDoTermo: { termoVersao: string; aceitoEm: string; ip: string | null }[];
  /** D14 / T13: aparelhos inscritos para notificação no app — só a data e o navegador (nunca o endereço ou as chaves). */
  dispositivosPush: { criadaEm: string; navegador: string | null }[];
  /**
   * Plano 06: diário alimentar (US-042/043) — texto, refeição, a resposta à refeição do plano (Plano 16), comentário da
   * nutricionista e a foto (em `diario/`).
   */
  diario: {
    dataHora: string;
    refeicao: string;
    texto: string | null;
    foto: string | null;
    comentarioNutri: string | null;
    /** Plano 16 (RN-197): "como_no_plano" | "outra_coisa" | null. */
    resposta: string | null;
    /** O texto que o paciente viu: "Comi assim" | "Comi outra coisa" | null (LGPD art. 19, II). */
    respostaRotulo: string | null;
    /** "{nome} · {HH:MM}" da refeição do plano (cópia). */
    refeicaoDoPlano: string | null;
  }[];
  /** Plano 07 (D15): conteúdos que o titular abriu e favoritou (título e data). */
  conteudos: ConteudosDoTitular;
  /**
   * Plano 10A (US-150 base): receitas; o titular recebe só as emitidas (D15 = (b): com a justificativa de uso). Plano 13: os
   * pareceres. Plano 22 (T8, RN-399): as solicitações de exames (exames, indicação clínica e orientações; sem justificativa).
   */
  documentos: DocumentoExportado[];
  /**
   * Plano 11 (spec §5.3; LGPD art. 18, VII, e art. 37): pedidos à IA — id (liga com `exames[].valores[].iaTarefaId`), tipo,
   * situação, datas, se o laudo saiu ao provedor (`enviadoEm` = `saiu_em`) e para quem. Nunca a sugestão (ia_tarefas é
   * staff_only: inclusão explícita).
   */
  ia: {
    id: string;
    tipo: string;
    status: string;
    criadoEm: string;
    encerradoEm: string | null;
    enviadoEm: string | null;
    /**
     * RN-109: o código gravado no portão do envio; `provedor` é o rótulo dele — tarefa antiga com saída e sem destino =
     * Anthropic, EUA, o único provedor do Plano 11.
     */
    destino: string | null;
    provedor: string | null;
  }[];
  /**
   * Plano 21B (LB-D45, RN-660): o relatório da balança importado e ainda não anexado a nenhuma avaliação (dado de saúde do
   * titular, ainda de uma tarefa de IA): vai ao ZIP como `avaliacoes/relatorio-pendente-AAAA-MM-DD.<ext>` (data da importação
   * no fuso do consultório; um só por paciente) e aqui, nos dois escopos. Nunca texto do usuário nem o nome do arquivo.
   */
  relatoriosPendentes?: { importadoEm: string; formato: 'pdf' | 'jpg' | 'png'; tarefaId: string; caminho: string }[];
  /**
   * Plano 12 (§13.3): exames enviados pelo paciente pelo app — envio, coleta, nome, observação, situação e motivo da recusa.
   * `pdf` = o PDF limpo no ZIP (`envios/…`), só dos que aguardam revisão (o dos aceitos já sai em `laudos/`, como exame).
   * Nunca as imagens de página nem os originais.
   */
  examesEnviados: {
    enviadoEm: string;
    dataColeta: string;
    nome: string | null;
    observacao: string | null;
    situacao: string;
    motivoRecusa: string | null;
    /** Revisão do plano (LGPD art. 19, II — origem do dado): quando a nutricionista aceitou ou recusou. */
    revisadoEm: string | null;
    /** Revisão do plano: o exame em que o envio aceito se transformou (o mesmo de `exames[]`); null se não aceito ou excluído. */
    exame: { data: string; titulo: string } | null;
    pdf: string | null;
  }[];
  /**
   * Plano 15 (§7.6, RN-109): a conversa com a IA Nutri e os consentimentos — o titular e a equipe recebem; nunca índices,
   * motivo técnico, modelo nem custo. Cópia integral do que é do titular (LGPD art. 19, § 3º; revisão da T10): IP e
   * user-agent dos consentimentos, a avaliação das respostas, e nas perguntas enviadas à nutricionista a data e a situação
   * da dúvida. Datas em ISO 8601, como os outros blocos; `enviadaEm` e `destino` só nas perguntas que saíram ao provedor.
   * Na equipe, a pergunta com risco de quem desativou a IA Nutri vem sem o texto (D22: lê-se uma vez, pela fila).
   */
  iaNutri: IaNutriExportado;
  /**
   * Plano 25 (RN-467, CH-D74): a conversa por mensagens com a nutricionista — a liberação (forma do TCLE, nome e CRN de quem
   * liberou), a pausa e as mensagens (o carimbo só nas da nutricionista) — nos dois escopos: é prontuário (CH-D2).
   */
  conversa: ConversaExportada | null;
  mensagens: MensagemExportada[];
  /**
   * Os laudos, fotos do diário, PDFs de documentos, termos ou fotos e anexos da avaliação física passaram do teto de memória da
   * exportação e não foram no ZIP.
   */
  laudosForaDoZip: boolean;
  /**
   * Plano 20 (US-307, spec §10, F-D22): os lançamentos do Financeiro com o titular — nos dois escopos, só aqui (o
   * prontuario.pdf não muda). Cópia integral do que é do titular (LGPD art. 19, § 3º): descrição, categoria e motivo do
   * cancelamento inclusive; nunca quem lançou nem quem cancelou (dado da equipe). fin_lancamentos é staff_only: inclusão explícita.
   */
  financeiro: FinanceiroExportado[];
  /**
   * Plano 29 (RN-612): as tarefas da equipe ligadas ao titular (título, detalhes, prazo, criada em, concluída em) — nos dois
   * escopos, só aqui (o prontuario.pdf não muda), também as guardadas no bloqueio. Nunca quem criou nem quem concluiu.
   * tarefas é staff_only: inclusão explícita.
   */
  tarefas: TarefaExportada[];
  /**
   * Plano 29 (RN-631, LGPD art. 18, VII): para quem os dados foram enviados — só existe quando alguma consulta do titular foi
   * enviada ao Google com o primeiro nome (ou o registro desse envio está no histórico); sem envio, a chave fica fora.
   */
  compartilhamentos?: Compartilhamento[];
  /**
   * Plano 28 (US-574, RN-580): a opinião do titular sobre o atendimento (uma por paciente) — nos dois escopos: nota, comentário,
   * a autorização de publicar (data e versão do texto), "mostrar como" e o nome que aparece, a situação, a resposta e as
   * datas. Nunca quem moderou nem quem respondeu. `opinioes` tem `patient_id` e sai por inclusão explícita aqui.
   */
  opinioes: OpiniaoExportada[];
  /**
   * PD-135 (RN-NPS-14): as pesquisas de satisfação (NPS) do titular — nos dois escopos, todas as situações: a situação, as datas
   * (ISO), a nota e o motivo que ele escreveu (nulo depois da anonimização). Nenhum id interno nem a consulta. Só no dados.json.
   */
  pesquisasDeSatisfacao: PesquisaExportada[];
  /**
   * Plano 23 (RN-438): a autorização de mensagens de aniversário — cada evento (autorizou, retirou), a origem (nutri, app,
   * link), a forma (só na da nutricionista) e a data; nunca quem registrou. Nos dois escopos. No JSON, logo antes de
   * `financeiro` (a última seção, Plano 20).
   */
  aniversario: { evento: string; origem: string; forma: string | null; data: string }[];
  /**
   * Plano 27 (US-531, RN-553): os questionários pré-consulta — nos dois escopos, todas as situações: o nome e as perguntas do
   * snapshot com as respostas por rótulo (`respostaParaCampo`; `null` sem resposta), situação, datas (ISO; `diaDaResposta` no
   * fuso do consultório, para o PDF), canal e a consulta (o início). Quem enviou e quem cancelou (ids internos da equipe) só
   * no escopo da equipe. O prontuario.pdf leva só os respondidos.
   */
  questionarios: QuestionarioExportado[];
  /**
   * Plano 27 (US-531, RN-553): os recordatórios 24 h — nos dois escopos, do dia relatado mais antigo ao mais novo: o dia, "dia
   * fora do comum", a observação, as refeições com os itens (alimento ou item sem cadastro, quantidade, medida, preparo) e os
   * nutrientes congelados por 100 g com a fonte (`lerCongelados`). Quem registrou (`criadoPor`, id interno da equipe) só no
   * escopo da equipe. O prontuario.pdf leva os itens e os totais.
   */
  recordatorios: RecordatorioExportado[];
  /**
   * Plano 27 (US-531, RN-553): as metas do titular — nos dois escopos, todas as situações: título, "Como fazer", categoria e
   * lembrete sugerido (os códigos do banco), o período, a situação (`encerradaEm` em ISO; `diaDoEncerramento` no fuso do consultório) e os registros por dia (`dia` no fuso
   * do consultório, `cumprida`). Quem deu a meta (`criadoPor`, id interno da equipe) só no escopo da equipe. O prontuario.pdf
   * leva a lista com a adesão.
   */
  metas: MetaExportada[];
};

export type MetaExportada = {
  titulo: string;
  comoFazer: string | null;
  categoria: CategoriaMeta;
  lembreteSugerido: LembreteSugerido | null;
  inicio: string;
  fim: string | null;
  situacao: SituacaoMeta;
  encerradaEm: string | null;
  /** O dia de `encerradaEm` no fuso do consultório (para o PDF). */
  diaDoEncerramento: string | null;
  registros: { dia: string; cumprida: boolean }[];
  /** Só no escopo da equipe. */
  criadoPor?: string;
};

export type QuestionarioExportado = {
  modelo: string;
  origem: 'nutri' | 'automatico';
  situacao: SituacaoEnvio;
  consulta: string | null;
  enviadoEm: string;
  expiraEm: string;
  respondidoEm: string | null;
  diaDaResposta: string | null;
  respondidoVia: ViaResposta | null;
  canceladoEm: string | null;
  canceladoMotivo: string | null;
  perguntas: { pergunta: string; resposta: string | null }[];
  /** Só no escopo da equipe. */
  enviadoPor?: string | null;
  /** Só no escopo da equipe. */
  canceladoPor?: string | null;
};

export type RecordatorioExportado = {
  diaRelatado: string;
  diaAtipico: boolean;
  observacao: string | null;
  refeicoes: {
    refeicao: string;
    /** O nome digitado, só em "Outro". */
    nome: string | null;
    horario: string | null;
    local: string | null;
    itens: {
      /** Nulo no item sem cadastro (o texto está em `descricao`). */
      alimento: string | null;
      quantidadeG: number | null;
      medida: string | null;
      /** Item sem cadastro: o item; com alimento: como foi preparado. */
      descricao: string | null;
      /** Os valores por 100 g congelados ao salvar (RN-541); nulo no item sem cadastro. */
      nutrientes: { fonte: string; fonteVersao: string | null; kcal: number | null; proteinaG: number | null; carboidratoG: number | null; lipidioG: number | null; fibraG: number | null; micros: Congelado['micros'] } | null;
    }[];
  }[];
  /** Só no escopo da equipe. */
  criadoPor?: string;
};

/**
 * Arquivo a copiar para o ZIP: laudo (`indice` em `exames`), foto do diário (`indice` em `diario`), PDF assinado de
 * documento (`indice` em `documentos`, Plano 10A), PDF limpo de exame enviado aguardando revisão (`indice` em
 * `examesEnviados`, Plano 12), termo em papel da autorização de IA (`indice` em `paciente.autorizacoesIa`, Plano 14A) ou
 * foto, anexo ou laudo do equipamento da avaliação física (`indice` em `antropometria`, `arquivo` em `arquivos` dela,
 * Plano 21); `nome` sem texto do usuário (data + posição).
 */
type AnexoParaZip = { tipo: 'laudo' | 'foto' | 'documento' | 'envio' | 'termo' | 'mensagem' | 'avaliacao' | 'relatorio'; indice: number; arquivo?: number; caminho: string; nome: string };

/** O ZIP é montado em memória no worker: acima disto, laudos e fotos ficam de fora (com aviso), não a exportação. */
export const LIMITE_LAUDOS_BYTES = 100 * 1024 ** 2;

/** "Sim"/"Não" só na pergunta sim/não: em texto livre, "nao" é o que foi digitado. */
const texto = (tipo: string, v: string | string[]) =>
  Array.isArray(v) ? v.join(', ') : tipo === 'sim_nao' ? ({ sim: 'Sim', nao: 'Não' }[v] ?? v) : v;
/** A resposta gravada como o dados.json a mostra (com a unidade do número), a mesma da anamnese e do questionário. */
const respostaEmTexto = (q: Pergunta, r: Resposta) => `${texto(q.tipo, respostaParaCampo(r))}${q.tipo === 'numero' && q.unidade ? ` ${q.unidade}` : ''}`;

/**
 * Plano 27 (US-531, RN-553): os envios do questionário do titular, do mais antigo ao mais novo, com a consulta (o início).
 * `questionario_envios` não é staff_only: o titular lê os próprios. Sem `enviado_por`/`cancelado_por` no escopo do titular.
 */
async function questionariosParaExportacao(tx: Tx, patientId: string, fuso: string, escopo: EscopoExportacao): Promise<QuestionarioExportado[]> {
  const r = await tx
    .select({ e: questionarioEnvios, consulta: appointments.inicio })
    .from(questionarioEnvios)
    .leftJoin(appointments, eq(appointments.id, questionarioEnvios.appointmentId))
    .where(eq(questionarioEnvios.patientId, patientId))
    .orderBy(asc(questionarioEnvios.enviadoEm), asc(questionarioEnvios.id));
  return r.map(({ e, consulta }) => ({
    modelo: e.modeloSnapshot.nome,
    origem: e.origem,
    situacao: e.situacao,
    consulta: consulta?.toISOString() ?? null,
    enviadoEm: e.enviadoEm.toISOString(),
    expiraEm: e.expiraEm.toISOString(),
    respondidoEm: e.respondidoEm?.toISOString() ?? null,
    diaDaResposta: e.respondidoEm ? hojeNoFuso(fuso, e.respondidoEm) : null,
    respondidoVia: e.respondidoVia,
    canceladoEm: e.canceladoEm?.toISOString() ?? null,
    canceladoMotivo: e.canceladoMotivo,
    perguntas: e.modeloSnapshot.perguntas.map((q) => ({ pergunta: q.rotulo, resposta: e.respostas?.[q.id] !== undefined ? respostaEmTexto(q, e.respostas[q.id]) : null })),
    ...(escopo === 'equipe' ? { enviadoPor: e.enviadoPor, canceladoPor: e.canceladoPor } : {}),
  }));
}
/**
 * Plano 27 (US-531, RN-553): os recordatórios 24 h do titular, do dia relatado mais antigo ao mais novo, com os itens na ordem
 * gravada, agrupados por refeição (`agruparRefeicoes`, a mesma da tela). `recordatorios` e `recordatorio_itens` não são
 * staff_only. Sem `criado_por` no escopo do titular.
 */
async function recordatoriosParaExportacao(tx: Tx, patientId: string, escopo: EscopoExportacao): Promise<RecordatorioExportado[]> {
  const maes = await tx.select().from(recordatorios).where(eq(recordatorios.patientId, patientId)).orderBy(asc(recordatorios.diaRelatado), asc(recordatorios.createdAt), asc(recordatorios.id));
  if (!maes.length) return [];
  const itens = await tx.select().from(recordatorioItens).where(eq(recordatorioItens.patientId, patientId));
  return maes.map((m) => ({
    diaRelatado: m.diaRelatado,
    diaAtipico: m.diaAtipico,
    observacao: m.observacao,
    refeicoes: agruparRefeicoes(itens.filter((i) => i.recordatorioId === m.id)).map((r) => ({
      refeicao: r.refeicao,
      nome: r.refeicaoNome,
      horario: r.horario,
      local: r.local,
      itens: r.itens.map((i) => ({
        alimento: i.foodId ? (i.alimentoNome ?? i.congelado?.nome ?? null) : null,
        quantidadeG: i.quantidadeG,
        medida: i.medidaCaseiraTxt,
        descricao: i.descricao,
        nutrientes: i.congelado
          ? { fonte: i.congelado.fonte, fonteVersao: i.congelado.fonteVersao, kcal: i.congelado.kcal, proteinaG: i.congelado.proteinaG, carboidratoG: i.congelado.carboidratoG, lipidioG: i.congelado.lipidioG, fibraG: i.congelado.fibraG, micros: i.congelado.micros }
          : null,
      })),
    })),
    ...(escopo === 'equipe' ? { criadoPor: m.criadoPor } : {}),
  }));
}

/** RN-237: o item congelado, só por `lerCongelados`; congelado fora do formato → null (a exportação sai com os dados atuais). */
function congeladoDe(n: unknown): Congelado | null {
  if (n === null || n === undefined) return null;
  try {
    return lerCongelados(n);
  } catch {
    return null;
  }
}

type ConteudoAtual = { titulo: string; tipo: string; status: string };

/**
 * RN-253/RN-257: a ligação como sai no dados.json. O titular recebe só o conteúdo que ainda existe e está publicado (P-16 b,
 * como a sugestão de receita: o título de um conteúdo despublicado — talvez renomeado como rascunho interno — não vai ao
 * titular); a equipe recebe todos, e o excluído (`content_id` nulo pelo SET NULL) com o título copiado "(excluído)".
 */
function conteudoLigado(c: PlanoConteudoRow, atual: ConteudoAtual | undefined, escopo: EscopoExportacao): { tipo: TipoConteudo | null; titulo: string } | null {
  if (!c.contentId || !atual) return escopo === 'titular' ? null : { tipo: null, titulo: c.contentId ? c.titulo : MSG_LIGADOS.excluido(c.titulo) };
  if (escopo === 'titular' && atual.status !== 'publicado') return null;
  return { tipo: atual.tipo as TipoConteudo, titulo: atual.titulo };
}

/**
 * D04-1: todas as versões do plano em 6 consultas fixas — planos, refeições, itens, listas ligadas, conteúdos ligados e os
 * títulos dos conteúdos (receitas da refeição e ligados) — em vez de uma leitura completa por versão. Publicado/arquivado
 * com os nomes, a fonte e os micros congelados na publicação (D10 do Plano 04, RN-237, só por `lerCongelados`); o
 * rascunho com os atuais. Mais a sugestão de receita da refeição (o título, se ainda existir — D13; para o titular, só se
 * estiver publicada) e, no Plano 19 (RN-257), modo, macros, perfil congelado, nutrientes exibidos, dias, texto livre,
 * listas e conteúdos ligados.
 */
/**
 * Plano 27 (US-531, RN-553): as metas do titular, da mais antiga à mais nova, com os registros por dia (do mais antigo).
 * `metas_paciente` e `metas_registros` não são staff_only: o titular lê os próprios. Sem `criado_por` no escopo do titular.
 */
async function metasParaExportacao(tx: Tx, patientId: string, fuso: string, escopo: EscopoExportacao): Promise<MetaExportada[]> {
  const metas = await tx.select().from(metasPaciente).where(eq(metasPaciente.patientId, patientId)).orderBy(asc(metasPaciente.inicio), asc(metasPaciente.createdAt), asc(metasPaciente.id));
  if (!metas.length) return [];
  const registros = await tx
    .select({ metaId: metasRegistros.metaId, dia: metasRegistros.dia, cumprida: metasRegistros.cumprida })
    .from(metasRegistros)
    .where(eq(metasRegistros.patientId, patientId))
    .orderBy(asc(metasRegistros.dia));
  return metas.map((m) => ({
    titulo: m.titulo,
    comoFazer: m.comoFazer,
    categoria: m.categoria,
    lembreteSugerido: m.lembreteSugerido,
    inicio: m.inicio,
    fim: m.fim,
    situacao: m.situacao,
    encerradaEm: m.encerradaEm?.toISOString() ?? null,
    diaDoEncerramento: m.encerradaEm ? hojeNoFuso(fuso, m.encerradaEm) : null,
    registros: registros.filter((r) => r.metaId === m.id).map((r) => ({ dia: r.dia, cumprida: r.cumprida })),
    ...(escopo === 'equipe' ? { criadoPor: m.criadoPor } : {}),
  }));
}

async function planosParaExportacao(tx: Tx, ids: string[], escopo: EscopoExportacao): Promise<DadosExportacao['planos']> {
  if (!ids.length) return [];
  const ps = await tx.select().from(mealPlans).where(inArray(mealPlans.id, ids)).orderBy(asc(mealPlans.versao));
  const rs = await tx.select().from(meals).where(inArray(meals.planId, ids)).orderBy(asc(meals.ordem));
  const its = await tx
    .select({ i: mealItems, nome: foods.nome, fonte: foods.fonte })
    .from(mealItems)
    .innerJoin(foods, eq(foods.id, mealItems.foodId))
    .where(inArray(mealItems.planId, ids))
    .orderBy(asc(mealItems.ordem));
  const ls = await tx.select().from(planoListasSubstituicao).where(inArray(planoListasSubstituicao.planId, ids)).orderBy(asc(planoListasSubstituicao.ordem), asc(planoListasSubstituicao.createdAt));
  const cs = await tx.select().from(planoConteudos).where(inArray(planoConteudos.planId, ids)).orderBy(asc(planoConteudos.ordem), asc(planoConteudos.createdAt));
  const idsConteudo = [...new Set([...rs.flatMap((r) => (r.recipeContentId ? [r.recipeContentId] : [])), ...cs.flatMap((c) => (c.contentId ? [c.contentId] : []))])];
  const atuais = new Map<string, ConteudoAtual>(
    idsConteudo.length
      ? (await tx.select({ id: contents.id, titulo: contents.titulo, tipo: contents.tipo, status: contents.status }).from(contents).where(inArray(contents.id, idsConteudo))).map((c) => [c.id, c])
      : [],
  );
  // P-16 b / D13: o titular vê a sugestão só da receita publicada, como no portal (o cartão some) — o título de uma
  // receita despublicada (e talvez renomeada como rascunho interno) não vai para o dados.json dele; a equipe vê todas
  const tituloDaReceita = (id: string): string | null => {
    const c = atuais.get(id);
    return c && (escopo !== 'titular' || c.status === 'publicado') ? c.titulo : null;
  };
  // publicado/arquivado: a cópia congelada; o rascunho não tem (os valores atuais do alimento)
  const rascunhos = new Set(ps.filter((p) => p.status === 'rascunho').map((p) => p.id));
  const congelados = new Map(its.map((x) => [x.i.id, rascunhos.has(x.i.planId) ? null : congeladoDe(x.i.nutrientes)]));
  const nomeDo = (x: (typeof its)[number]) => congelados.get(x.i.id)?.nome || x.nome;
  return ps.map((p) => {
    const ref = rascunhos.has(p.id) ? null : p.referenciaCongelada;
    return {
      versao: p.versao,
      status: p.status,
      titulo: p.titulo,
      publicadoEm: p.publicadoEm?.toISOString() ?? null,
      metaKcal: p.metaKcal,
      orientacoes: p.orientacoes,
      modo: p.modo,
      macrosPrescritos: p.macrosPrescritos ?? null,
      referencia: ref ? { nome: ref.nome, fonte: ref.fonte, valores: ref.valores } : null,
      nutrientesExibidos: p.nutrientesExibidos,
      refeicoes: rs
        .filter((r) => r.planId === p.id)
        .map((r) => {
          const itens = its.filter((x) => x.i.mealId === r.id);
          return {
            nome: r.nome,
            horario: r.horario ? r.horario.slice(0, 5) : '',
            observacao: r.observacao,
            diasSemana: { rotulo: rotuloDosDiasPorExtenso(r.diasSemana as DiaDaSemana[]), numeros: [...r.diasSemana].sort((a, b) => a - b) },
            descricaoLivre: r.descricaoLivre,
            sugestaoDeReceita: r.recipeContentId ? tituloDaReceita(r.recipeContentId) : null,
            itens: itens.map((x) => {
              const principal = x.i.substituiItemId ? itens.find((y) => y.i.id === x.i.substituiItemId) : undefined;
              const c = congelados.get(x.i.id);
              return {
                alimento: nomeDo(x),
                quantidadeG: x.i.quantidadeG,
                medida: x.i.medidaCaseiraTxt,
                substituiDe: principal ? nomeDo(principal) : null,
                fonte: c?.fonte ?? x.fonte,
                micros: c?.micros ?? null,
              };
            }),
          };
        }),
      listasSubstituicao: ls
        .filter((l) => l.planId === p.id)
        .map((l) => ({ nome: l.nome, orientacao: l.orientacao, copiadaEm: l.copiadaEm.toISOString(), grupos: gruposDaCopia(l.conteudo) })),
      conteudosLigados: cs.filter((c) => c.planId === p.id).flatMap((c) => conteudoLigado(c, c.contentId ? atuais.get(c.contentId) : undefined, escopo) ?? []),
    };
  });
}

/**
 * Plano 21 (US-342, RN-353): as versões e os arquivos das avaliações do paciente, por avaliação, com consultas próprias na
 * transação do worker — não as do serviço (`versoesDaAvaliacao`, `arquivosDaAvaliacao`), que conferem a sessão da
 * nutricionista e auditam: o registro é o "exportar" do pedido. As duas tabelas são staff_only, e a exportação as lê de
 * propósito (o titular tem direito à cópia, LGPD art. 18, II), sem a justificativa no escopo do titular. A pasta no ZIP é
 * `avaliacoes/<data>_<n>/` (`n` = a ordem da avaliação no dia) e os nomes são gerados (`frente.jpg`, `anexo-1.pdf`,
 * `laudo-equipamento.pdf`), sem texto do usuário (regra 9).
 */
async function avaliacoesParaExportacao(
  tx: Tx,
  patientId: string,
  an: (typeof anthropometry.$inferSelect)[],
  p: { sexo: string | null; dataNascimento: string | null },
  escopo: EscopoExportacao,
): Promise<{ avaliacoes: AvaliacaoExportada[]; anexos: AnexoParaZip[] }> {
  const vs = await tx
    .select({ anthropometryId: anthropometryVersoes.anthropometryId, versao: anthropometryVersoes.versao, dados: anthropometryVersoes.dados, justificativa: anthropometryVersoes.justificativa, alteradoEm: anthropometryVersoes.alteradoEm })
    .from(anthropometryVersoes)
    .where(eq(anthropometryVersoes.patientId, patientId))
    .orderBy(asc(anthropometryVersoes.versao));
  const linhas = await tx
    .select({
      anthropometryId: anthropometryFiles.anthropometryId,
      tipo: anthropometryFiles.tipo,
      posicao: anthropometryFiles.posicao,
      formato: anthropometryFiles.formato,
      concordanciaEm: anthropometryFiles.concordanciaEm,
      createdAt: anthropometryFiles.createdAt,
      caminho: anthropometryFiles.arquivoPath,
    })
    .from(anthropometryFiles)
    .where(eq(anthropometryFiles.patientId, patientId))
    .orderBy(asc(anthropometryFiles.createdAt), asc(anthropometryFiles.id));
  // a ordem da tela (arquivosDaAvaliacao): fotos na ordem das posições, depois o laudo e os anexos na ordem em que entraram
  const grupo = (t: string) => (t === 'foto' ? 0 : t === 'laudo_equipamento' ? 1 : 2);
  const posicao = (x: string | null) => (x === null ? POSICOES_DE_FOTO.length : (POSICOES_DE_FOTO as readonly string[]).indexOf(x));
  const sexo = p.sexo === 'F' || p.sexo === 'M' ? p.sexo : null;
  const noDia = new Map<string, number>();
  const anexos: AnexoParaZip[] = [];
  const avaliacoes = an.map((a, i): AvaliacaoExportada => {
    const n = (noDia.get(a.data) ?? 0) + 1;
    noDia.set(a.data, n);
    let nAnexo = 0;
    const arquivos = linhas
      .filter((f) => f.anthropometryId === a.id)
      .toSorted((x, y) => grupo(x.tipo) - grupo(y.tipo) || posicao(x.posicao) - posicao(y.posicao))
      .map((f, j): ArquivoExportado => {
        const nome = f.tipo === 'foto' ? (f.posicao ?? 'foto') : f.tipo === 'laudo_equipamento' ? 'laudo-equipamento' : `anexo-${++nAnexo}`;
        anexos.push({ tipo: 'avaliacao', indice: i, arquivo: j, caminho: f.caminho, nome: `avaliacoes/${a.data}_${n}/${nome}.${f.formato}` });
        return {
          data: f.createdAt.toISOString(),
          tipo: f.tipo as ArquivoExportado['tipo'],
          posicao: f.posicao as ArquivoExportado['posicao'],
          formato: f.formato as ArquivoExportado['formato'],
          concordanciaEm: f.concordanciaEm?.toISOString() ?? null,
          caminho: FORA_DO_ZIP,
        };
      });
    return {
      data: a.data,
      fase: faseDaAvaliacao(a, p.dataNascimento),
      pesoKg: a.pesoKg,
      pesoEstimado: a.pesoEstimado,
      alturaCm: a.alturaCm,
      alturaEstimada: a.alturaEstimada,
      imc: a.imc,
      idadeGestacionalDias: a.idadeGestacionalDias,
      pesoPreGestacionalKg: a.pesoPreGestacionalKg,
      metodoComposicao: metodoDaAvaliacao(a),
      protocolo: a.protocolo,
      protocoloRotulo: rotuloDoProtocolo(a.protocolo, sexo),
      densidade: a.densidade,
      percGordura: a.percGordura,
      versaoFormulas: a.versaoFormulas,
      circunferencias: a.circunferencias,
      dobrasMm: a.dobrasMm,
      diametrosCm: a.diametrosCm,
      bioimpedancia: a.bioimpedancia,
      weltmanCm: a.weltmanCm,
      alturaJoelhoCm: a.alturaJoelhoCm,
      observacao: a.observacao,
      bioimpedanciaOrigem:
        a.biaIaTarefaId && a.biaIaCampos && a.biaIaConferidoEm
          ? { campos: a.biaIaCampos, conferidoEm: a.biaIaConferidoEm.toISOString(), tarefaId: a.biaIaTarefaId }
          : null,
      versoes: vs
        .filter((v) => v.anthropometryId === a.id)
        .map((v) => ({
          data: v.alteradoEm.toISOString(),
          versao: v.versao,
          valores: v.dados,
          // texto da equipe: só na cópia da equipe (RN-353; no titular, a chave não existe)
          ...(escopo === 'equipe' ? { justificativa: v.justificativa } : {}),
        })),
      arquivos,
    };
  });
  return { avaliacoes, anexos };
}

/**
 * Todas as tabelas do paciente, menos as staff_only (notas privadas, etiquetas; ia_tarefas, fin_lancamentos e `tarefas`
 * — Plano 29, RN-612, `tarefasParaExportacao` — entram por inclusão explícita), salvo as versões e os arquivos da avaliação física (`anthropometry_versoes`, `anthropometry_files`, Plano 21, `avaliacoesParaExportacao`) e `exam_versoes` (Plano 22, EP-D41) e `exam_interpretacoes` (EP-D19) — inclusive o cadastro
 * complementar (`patient_cadastro`, Plano 18, por inclusão explícita: `cadastroParaExportacao`). Consultas em sequência:
 * uma transação é uma conexão só, e consultas paralelas nela geram o aviso de descontinuação do pg 8.23
 * (erro no pg 9).
 */
export async function montarDados(
  tx: Tx,
  patientId: string,
  now: Date,
  fuso: string,
  escopo: EscopoExportacao = 'equipe',
): Promise<{ dados: DadosExportacao; laudos: AnexoParaZip[] }> {
  const [p] = await tx.select().from(patients).where(eq(patients.id, patientId));
  const cadastro = await cadastroParaExportacao(tx, patientId); // Plano 18 (§10): os dois escopos
  const as = await tx
    .select()
    .from(anamneses)
    .where(eq(anamneses.patientId, patientId))
    .orderBy(asc(anamneses.data));
  // Plano 27 (RN-531): a origem das anamneses copiadas de um questionário, pelo vínculo do envio
  const copiadas = new Map(
    (
      await tx
        .select({ anamneseId: questionarioEnvios.anamneseId, respondidoEm: questionarioEnvios.respondidoEm })
        .from(questionarioEnvios)
        .where(and(eq(questionarioEnvios.patientId, patientId), sql`${questionarioEnvios.anamneseId} is not null`))
    ).map((x) => [x.anamneseId, x.respondidoEm]),
  );
  const questionarios = await questionariosParaExportacao(tx, patientId, fuso, escopo); // Plano 27 (RN-553): os dois escopos
  const recordatoriosDoTitular = await recordatoriosParaExportacao(tx, patientId, escopo); // Plano 27 (RN-553): os dois escopos
  const metas = await metasParaExportacao(tx, patientId, fuso, escopo); // Plano 27 (RN-553): os dois escopos
  const an = await tx
    .select()
    .from(anthropometry)
    .where(eq(anthropometry.patientId, patientId))
    .orderBy(asc(anthropometry.data), asc(anthropometry.createdAt), asc(anthropometry.id));
  const gs = await tx
    .select()
    .from(energyCalcs)
    .where(eq(energyCalcs.patientId, patientId))
    .orderBy(asc(energyCalcs.createdAt));
  const ex = await tx
    .select()
    .from(exams)
    .where(eq(exams.patientId, patientId))
    .orderBy(asc(exams.data));
  // Plano 22 (EP-D41): as versões anteriores, por inclusão explícita (staff_only), só as colunas que saem
  const vs = await tx
    .select({ examId: examVersoes.examId, versao: examVersoes.versao, titulo: examVersoes.titulo, data: examVersoes.data, valores: examVersoes.valores, alteradoEm: examVersoes.alteradoEm })
    .from(examVersoes)
    .where(eq(examVersoes.patientId, patientId))
    .orderBy(asc(examVersoes.examId), asc(examVersoes.versao));
  const versoesPorExame = new Map<string, DadosExportacao['exames'][number]['versoesAnteriores']>();
  for (const v of vs) {
    const lista = versoesPorExame.get(v.examId) ?? [];
    lista.push({ versao: v.versao, titulo: v.titulo, data: v.data, valores: v.valores, alteradoEm: v.alteradoEm.toISOString() });
    versoesPorExame.set(v.examId, lista);
  }
  // Plano 22 (EP-D19): a nota de interpretação, por inclusão explícita (staff_only), sem o autor; da mais nova para a mais antiga
  const notasDosExames = await tx
    .select({ examId: examInterpretacoes.examId, versao: examInterpretacoes.versao, texto: examInterpretacoes.texto, criadoEm: examInterpretacoes.criadoEm })
    .from(examInterpretacoes)
    .where(eq(examInterpretacoes.patientId, patientId))
    .orderBy(asc(examInterpretacoes.examId), desc(examInterpretacoes.versao));
  const notasPorExame = new Map<string, { versao: number; texto: string | null; criadoEm: string }[]>();
  for (const n of notasDosExames) {
    const lista = notasPorExame.get(n.examId) ?? [];
    lista.push({ versao: n.versao, texto: n.texto, criadoEm: n.criadoEm.toISOString() });
    notasPorExame.set(n.examId, lista);
  }
  const at = await tx
    .select({ data: consultations.data, orientacoes: consultations.orientacoesPaciente, retornoPrevistoEm: consultations.retornoPrevistoEm })
    .from(consultations)
    .where(eq(consultations.patientId, patientId))
    .orderBy(asc(consultations.data));
  const pr = await tx
    .select()
    .from(privacyRequests)
    .where(eq(privacyRequests.patientId, patientId))
    .orderBy(asc(privacyRequests.createdAt));
  const cs = await tx.select().from(appointments).where(eq(appointments.patientId, patientId)).orderBy(asc(appointments.inicio));
  const ns = await tx
    .select({ tipo: notifications.tipo, canal: notifications.canal, status: notifications.status, agendadaPara: notifications.agendadaPara, enviadaEm: notifications.enviadaEm, motivo: notifications.motivoIgnorada })
    .from(notifications)
    .where(eq(notifications.patientId, patientId))
    .orderBy(asc(notifications.agendadaPara), asc(notifications.createdAt));
  // consents fica fora da RLS (RLS_EXCEPTIONS): filtra pelo tenant do contexto e pelo titular (prontuário ou conta)
  const ac = await tx
    .select({ termoVersao: consents.termoVersao, aceitoEm: consents.aceitoEm, ip: consents.ip })
    .from(consents)
    .where(and(eq(consents.tenantId, p.tenantId), or(eq(consents.patientId, p.id), p.userId ? eq(consents.userId, p.userId) : undefined)))
    .orderBy(asc(consents.aceitoEm));
  const ps = await tx
    .select({ criadaEm: pushSubscriptions.createdAt, navegador: pushSubscriptions.userAgent })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.patientId, patientId))
    .orderBy(asc(pushSubscriptions.createdAt));
  const lr = await tx
    .select({ tipo: lembretesRotina.tipo, config: lembretesRotina.config, texto: lembretesRotina.texto, ligado: lembretesRotina.ligado, desligadoPeloPacienteEm: lembretesRotina.desligadoPeloPacienteEm, criadoEm: lembretesRotina.createdAt })
    .from(lembretesRotina)
    .where(eq(lembretesRotina.patientId, patientId))
    .orderBy(asc(lembretesRotina.createdAt), asc(lembretesRotina.id));
  const di = await tx.select().from(diaryEntries).where(eq(diaryEntries.patientId, patientId)).orderBy(asc(diaryEntries.dataHora));
  const ee = await tx.select().from(examSubmissions).where(eq(examSubmissions.patientId, patientId)).orderBy(asc(examSubmissions.createdAt));
  // P-16 (b): o titular não recebe o rascunho (a sessão de paciente também não o vê — paciente_sem_rascunho)
  const ids = await tx
    .select({ id: mealPlans.id })
    .from(mealPlans)
    .where(and(eq(mealPlans.patientId, patientId), escopo === 'titular' ? ne(mealPlans.status, 'rascunho') : undefined))
    .orderBy(asc(mealPlans.versao));
  const planos = await planosParaExportacao(tx, ids.map((x) => x.id), escopo); // a exportação já registra "exportar"
  const conteudos = await conteudosDoTitular(tx, patientId);
  const docs = await documentosParaExportacao(tx, patientId, escopo);
  const tarefasIa = await tx
    .select({ id: iaTarefas.id, tipo: iaTarefas.tipo, status: iaTarefas.status, criadoEm: iaTarefas.criadoEm, encerradoEm: iaTarefas.encerradoEm, saiuEm: iaTarefas.saiuEm, destino: iaTarefas.destino, laudoPath: iaTarefas.laudoPath })
    .from(iaTarefas)
    .where(eq(iaTarefas.patientId, patientId))
    .orderBy(asc(iaTarefas.criadoEm));
  // Plano 14A (US-113): os eventos da autorização de IA, na ordem em que foram registrados (o titular lê os próprios — sem staff_only)
  const autorizacoes = await tx
    .select({
      evento: iaAutorizacoes.evento,
      versao: iaAutorizacoes.versao,
      usos: iaAutorizacoes.usos,
      destino: iaAutorizacoes.destino,
      canal: iaAutorizacoes.canal,
      em: iaAutorizacoes.em,
      registradoEm: iaAutorizacoes.registradoEm,
      ip: iaAutorizacoes.ip,
      userAgent: iaAutorizacoes.userAgent,
      arquivoPath: iaAutorizacoes.arquivoPath,
    })
    .from(iaAutorizacoes)
    .where(eq(iaAutorizacoes.patientId, patientId))
    .orderBy(asc(iaAutorizacoes.registradoEm), asc(iaAutorizacoes.id));
  // Plano 15 (§7.6): a conversa com a IA Nutri e os consentimentos (os dois escopos; na equipe, sem o texto da D22)
  const iaNutri = await iaNutriParaExportacao(tx, patientId, escopo);
  // Plano 25 (RN-467): a conversa por mensagens (os dois escopos)
  const chat = await mensagensParaExportacao(tx, patientId, { fuso });
  // Plano 20 (US-307): a situação no dia da exportação, no fuso do consultório (RN-305)
  const financeiro = await financeiroParaExportacao(tx, patientId, hojeNoFuso(fuso, now));
  // Plano 29 (RN-612): as tarefas do titular (os dois escopos)
  const tarefasDoTitular = await tarefasParaExportacao(tx, patientId);
  // Plano 29 (RN-631): o envio ao Google com o nome, quando houve
  const compartilhamentos = await compartilhamentosDoTitular(tx, patientId);
  // Plano 28 (US-574): a opinião do titular (os dois escopos); sem moderada_por nem respondida_por
  const opinioesDoTitular = await tx
    .select({
      nota: opinioes.nota,
      comentario: opinioes.comentario,
      autorizouPublicarEm: opinioes.autorizouPublicarEm,
      autorizacaoVersao: opinioes.autorizacaoVersao,
      mostrarComo: opinioes.mostrarComo,
      nomeNoSite: opinioes.nomeNoSite,
      situacao: opinioes.situacao,
      resposta: opinioes.resposta,
      respondidaEm: opinioes.respondidaEm,
      criadaEm: opinioes.createdAt,
      atualizadaEm: opinioes.updatedAt,
    })
    .from(opinioes)
    .where(eq(opinioes.patientId, patientId))
    .orderBy(asc(opinioes.createdAt), asc(opinioes.id));
  // PD-135 (RN-NPS-14): as pesquisas de satisfação do titular (os dois escopos)
  const pesquisasDoTitular = await pesquisasParaExportacao(tx, patientId);
  // Plano 23 (RN-438): os eventos da autorização de aniversário, do mais antigo ao mais novo (sem `registrado_por`)
  const aniv = await tx
    .select({ evento: aniversarioAutorizacoes.evento, origem: aniversarioAutorizacoes.origem, forma: aniversarioAutorizacoes.forma, em: aniversarioAutorizacoes.registradoEm })
    .from(aniversarioAutorizacoes)
    .where(eq(aniversarioAutorizacoes.patientId, patientId))
    .orderBy(asc(aniversarioAutorizacoes.registradoEm), asc(aniversarioAutorizacoes.id));
  // Plano 21 (RN-353): as versões e os arquivos da avaliação física (consultas próprias, sem auditRead)
  const avaliacoes = await avaliacoesParaExportacao(tx, patientId, an, p, escopo);
  // O termo em papel no ZIP: a data do ato (no fuso do consultório, como a escolhida no registro) e a ordem entre os
  // termos — sem texto do usuário (regra 9)
  let nTermo = 0;
  const termos: AnexoParaZip[] = autorizacoes.flatMap((a, i) =>
    a.arquivoPath
      ? [{ tipo: 'termo' as const, indice: i, caminho: a.arquivoPath, nome: `autorizacao-ia/${hojeNoFuso(fuso, a.em)}-${String(++nTermo).padStart(2, '0')}${path.extname(a.arquivoPath)}` }]
      : [],
  );
  const laudos: AnexoParaZip[] = ex.flatMap((e, i) =>
    e.arquivoPath
      ? [
          {
            tipo: 'laudo' as const,
            indice: i,
            caminho: e.arquivoPath,
            nome: `laudos/${e.data}-${String(i + 1).padStart(2, '0')}${path.extname(e.arquivoPath)}`,
          },
        ]
      : [],
  );
  // Fotos do diário (JPEG convertido): no ZIP, no mesmo teto dos laudos; o original nunca vai
  const fotos: AnexoParaZip[] = di.flatMap((e, i) =>
    e.fotoStatus === 'pronta' && e.fotoPath
      ? [{ tipo: 'foto' as const, indice: i, caminho: e.fotoPath, nome: `diario/${hojeNoFuso(fuso, e.dataHora)}-${i + 1}.jpg` }]
      : [],
  );
  // Plano 12: o PDF limpo dos envios que aguardam revisão (nome sem texto do usuário: data da coleta + posição)
  const envios: AnexoParaZip[] = ee.flatMap((e, i) =>
    e.status === 'recebido' && e.arquivoPath
      ? [{ tipo: 'envio' as const, indice: i, caminho: e.arquivoPath, nome: `envios/${e.dataColeta}-${String(i + 1).padStart(2, '0')}.pdf` }]
      : [],
  );
  // Plano 21B (LB-D45, RN-660): o relatório da balança pendente (a tarefa de IA ainda o guarda); um por paciente (índice
  // `ia_tarefas_um_relatorio_pendente_idx`); o nome no ZIP é só data e extensão
  const relatorios = tarefasIa.flatMap((t) => (t.laudoPath ? [{ ...t, laudoPath: t.laudoPath, formato: path.extname(t.laudoPath).slice(1) as 'pdf' | 'jpg' | 'png' }] : []));
  const relatoriosParaZip: AnexoParaZip[] = relatorios.map((r, i) => ({
    tipo: 'relatorio' as const,
    indice: i,
    caminho: r.laudoPath,
    nome: `avaliacoes/relatorio-pendente-${hojeNoFuso(fuso, r.criadoEm)}${i ? `-${i + 1}` : ''}.${r.formato}`,
  }));
  // Plano 23 (RN-438): o nome de cada local das consultas (o worker lê a tabela; só o nome)
  const idsDosLocais = [...new Set(cs.flatMap((c) => (c.localId ? [c.localId] : [])))];
  const nomesDosLocais = new Map(
    idsDosLocais.length ? (await tx.select({ id: locaisAtendimento.id, nome: locaisAtendimento.nome }).from(locaisAtendimento).where(inArray(locaisAtendimento.id, idsDosLocais))).map((l) => [l.id, l.nome]) : [],
  );
  const dados: DadosExportacao = {
    versao: 1,
    geradoEm: now.toISOString(),
    dataEmissao: hojeNoFuso(fuso, now),
    paciente: {
      nome: p.nome,
      dataNascimento: p.dataNascimento,
      sexo: p.sexo,
      email: p.email,
      telefone: p.telefoneE164 ? formatarTelefone(p.telefoneE164) : null,
      status: p.status,
      cadastradoEm: p.createdAt.toISOString(),
      ...(p.iaAvisoVersao && p.iaAvisoEm && p.iaAvisoCanal ? { avisoIa: { versao: p.iaAvisoVersao, em: p.iaAvisoEm.toISOString(), canal: p.iaAvisoCanal } } : {}),
      ...(p.iaAvisoEnviadoEm ? { avisoIaEnviadoEm: p.iaAvisoEnviadoEm.toISOString() } : {}),
      ...(p.iaRecusadaEm ? { recusouIaEm: p.iaRecusadaEm.toISOString() } : {}),
      autorizacoesIa: autorizacoes.map((a) => ({
        evento: a.evento,
        versao: a.versao,
        usos: a.usos,
        destino: a.destino ? { codigo: a.destino, rotulo: DESTINO_ROTULO[a.destino as DestinoIA] } : null,
        canal: a.canal,
        em: a.em.toISOString(),
        registradoEm: a.registradoEm.toISOString(),
        ip: a.ip,
        userAgent: a.userAgent,
        termo: null,
      })),
      pesoOcultoNoAppEm: p.pesoOcultoNoAppEm?.toISOString() ?? null, // D6 ★ revista: nos dois escopos
      lembretesPausadosEm: p.lembretesPausadosEm?.toISOString() ?? null,
      cadastro,
    },
    anamneses: as.map((a) => {
      const respondidoEm = copiadas.get(a.id);
      return {
        data: a.data,
        modelo: a.templateSnapshot.nome,
        respostas: a.templateSnapshot.perguntas.filter((q) => a.respostas[q.id] !== undefined).map((q) => ({ pergunta: q.rotulo, resposta: respostaEmTexto(q, a.respostas[q.id]) })),
        origemQuestionario: respondidoEm ? { respondidoEm: respondidoEm.toISOString(), diaDaResposta: hojeNoFuso(fuso, respondidoEm) } : null,
      };
    }),
    antropometria: avaliacoes.avaliacoes,
    gastoEnergetico: gs.map((g) => ({
      data: hojeNoFuso(fuso, g.createdAt),
      formula: nomeDaFormula(g.formula),
      pesoKg: g.pesoKg,
      alturaCm: g.alturaCm,
      idade: g.idade,
      fatorAtividade: g.fatorAtividade,
      tmbKcal: g.tmb === null ? null : kcal(g.tmb),
      getKcal: kcal(g.get),
      nivelAtividade: g.nivelAtividade,
      mlgKg: g.mlgKg,
      mlgMetodo: g.mlgMetodo,
      pesoEstimado: g.pesoEstimado,
      alturaEstimada: g.alturaEstimada,
      atividades: g.atividades,
      fatorInjuria: g.fatorInjuria,
      injuriaMotivo: g.injuriaMotivo,
      fase: g.fase,
      idadeGestacionalDias: g.idadeGestacionalDias,
      pesoDesejadoKg: g.pesoDesejadoKg,
      prazoDias: g.prazoDias,
      energiaObjetivoKcal: g.energiaObjetivo === null ? null : kcal(g.energiaObjetivo),
      versaoFormula: g.versaoFormula,
    })),
    exames: ex.map((e) => ({
      data: e.data,
      titulo: e.titulo,
      temLaudo: !!e.arquivoPath,
      laudo: null,
      valores: e.valores,
      versoesAnteriores: versoesPorExame.get(e.id) ?? [],
      notaDeInterpretacao: notasPorExame.get(e.id)?.[0]?.texto ?? null,
      ...(escopo === 'equipe' ? { notasAnteriores: (notasPorExame.get(e.id) ?? []).slice(1) } : {}),
      mostradoNoAppEm: e.mostrarNoAppEm?.toISOString() ?? null,
    })),
    atendimentos: at,
    planos,
    pedidosLgpd: pr.map((r) => ({
      tipo: r.tipo,
      status: r.status,
      prazo: r.prazo,
      concluidoEm: r.concluidoEm?.toISOString() ?? null,
    })),
    consultas: cs.map((c) => ({
      inicio: c.inicio.toISOString(),
      fim: c.fim.toISOString(),
      modalidade: c.modalidade,
      status: c.status,
      origem: c.origem,
      canceladoPor: c.canceladoPor,
      motivoCancelamento: c.canceladoPor === 'paciente' ? c.motivoCancelamento : null,
      local: c.localId ? (nomesDosLocais.get(c.localId) ?? null) : null,
    })),
    lembretes: ns.map((n) => ({
      tipo: n.tipo,
      canal: n.canal,
      status: n.status,
      agendadaPara: n.agendadaPara.toISOString(),
      enviadaEm: n.enviadaEm?.toISOString() ?? null,
      motivoNaoEnviado: n.motivo,
    })),
    aceitesDoTermo: ac.map((a) => ({ termoVersao: a.termoVersao, aceitoEm: a.aceitoEm.toISOString(), ip: a.ip })),
    dispositivosPush: ps.map((d) => ({ criadaEm: d.criadaEm.toISOString(), navegador: d.navegador })),
    lembretesDeRotina: lr.map((l) => ({
      tipo: l.tipo,
      config: l.config,
      texto: l.texto,
      ligado: l.ligado,
      desligadoPeloPacienteEm: l.desligadoPeloPacienteEm?.toISOString() ?? null,
      criadoEm: l.criadoEm.toISOString(),
    })),
    diario: di.map((e) => ({
      dataHora: e.dataHora.toISOString(),
      refeicao: e.refeicao,
      texto: e.texto,
      foto: null,
      comentarioNutri: e.comentarioNutri,
      resposta: e.resposta,
      respostaRotulo: e.resposta ? ROTULO_RESPOSTA[e.resposta as RespostaDoDiario] : null,
      refeicaoDoPlano: e.refeicaoDoPlano,
    })),
    conteudos,
    documentos: docs.documentos,
    // RN-109 (Plano 14A): o destino gravado no portão; tarefa antiga com saída e sem destino = Anthropic, EUA (Plano 11)
    ia: tarefasIa.map((t) => ({
      id: t.id,
      tipo: t.tipo,
      status: t.status,
      criadoEm: t.criadoEm.toISOString(),
      encerradoEm: t.encerradoEm?.toISOString() ?? null,
      enviadoEm: t.saiuEm?.toISOString() ?? null,
      destino: t.destino,
      provedor: t.saiuEm ? (t.destino ? DESTINO_ROTULO[t.destino as DestinoIA] : ROTULO_DESTINO_LEGADO) : null,
    })),
    relatoriosPendentes: relatorios.map((r) => ({ importadoEm: r.criadoEm.toISOString(), formato: r.formato, tarefaId: r.id, caminho: FORA_DO_ZIP })),
    examesEnviados: ee.map((e) => {
      const exame = e.examId ? ex.find((x) => x.id === e.examId) : undefined;
      return {
        enviadoEm: e.createdAt.toISOString(),
        dataColeta: e.dataColeta,
        nome: e.nome,
        observacao: e.observacao,
        situacao: e.status,
        motivoRecusa: e.motivoRecusa === 'outro' ? e.motivoRecusaTexto : e.motivoRecusa ? ROTULO_MOTIVO_RECUSA[e.motivoRecusa as MotivoRecusa] : null,
        revisadoEm: e.revisadoEm?.toISOString() ?? null,
        exame: exame ? { data: exame.data, titulo: exame.titulo } : null,
        pdf: null,
      };
    }),
    iaNutri,
    conversa: chat.conversa,
    mensagens: chat.mensagens,
    laudosForaDoZip: false,
    aniversario: aniv.map((a) => ({ evento: a.evento, origem: a.origem, forma: a.forma, data: a.em.toISOString() })),
    financeiro,
    tarefas: tarefasDoTitular,
    ...(compartilhamentos ? { compartilhamentos } : {}),
    questionarios,
    recordatorios: recordatoriosDoTitular,
    metas,
    opinioes: opinioesDoTitular.map((o) => ({
      nota: o.nota,
      comentario: o.comentario,
      autorizouPublicarEm: o.autorizouPublicarEm?.toISOString() ?? null,
      autorizacaoVersao: o.autorizacaoVersao,
      mostrarComo: o.mostrarComo,
      nomeNoSite: o.nomeNoSite,
      situacao: o.situacao,
      resposta: o.resposta,
      respondidaEm: o.respondidaEm?.toISOString() ?? null,
      criadaEm: o.criadaEm.toISOString(),
      atualizadaEm: o.atualizadaEm.toISOString(),
    })),
    pesquisasDeSatisfacao: pesquisasDoTitular,
  };
  // Plano 10A: o PDF assinado (nunca o preparado) em documentos/, no mesmo teto dos laudos
  const pdfsDeDocumentos: AnexoParaZip[] = docs.anexos.map((a) => ({ tipo: 'documento', ...a }));
  // Plano 25 (RN-467, T8b): os anexos `pronto` da conversa em mensagens/, com nome gerado (nunca o anexo_nome)
  const anexosDoChat: AnexoParaZip[] = chat.anexos.map((a) => ({ tipo: 'mensagem', ...a }));
  // Plano 21 (RN-353): as fotos e os anexos da avaliação física entram no teto depois de todos os outros
  return { dados, laudos: [...laudos, ...fotos, ...envios, ...pdfsDeDocumentos, ...termos, ...anexosDoChat, ...avaliacoes.anexos, ...relatoriosParaZip] };
}

/**
 * Lê os anexos (laudos, fotos do diário, PDFs assinados de documentos, PDFs limpos de exames enviados, termos em papel da autorização de IA e fotos e anexos da avaliação física) de /data para o ZIP e marca em `dados` onde cada um ficou. Acima do teto,
 * o que não cabe não vai (e `laudosForaDoZip` avisa); arquivo que sumiu do disco fica de fora sem derrubar a exportação.
 */
async function lerAnexos(
  dados: DadosExportacao,
  laudos: AnexoParaZip[],
  dataDir: string,
  limite: number,
  tenantId: string,
): Promise<Record<string, Uint8Array>> {
  const presentes: (AnexoParaZip & { bytes: number })[] = [];
  let ausentes = 0;
  for (const l of laudos) {
    try {
      presentes.push({ ...l, bytes: (await stat(resolverCaminho(dataDir, l.caminho))).size });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      ausentes++;
    }
  }
  // Entram os que cabem no teto, na ordem dos exames; os demais ficam de fora com o aviso
  const arquivos: Record<string, Uint8Array> = {};
  let total = 0;
  for (const l of presentes) {
    if (total + l.bytes > limite) {
      dados.laudosForaDoZip = true;
      continue;
    }
    let conteudo: Buffer;
    try {
      conteudo = await readFile(resolverCaminho(dataDir, l.caminho));
    } catch (err) {
      // Exame excluído entre o stat e a leitura: fica de fora como o que já não estava no disco
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      ausentes++;
      continue;
    }
    arquivos[l.nome] = conteudo;
    if (l.tipo === 'laudo') dados.exames[l.indice].laudo = l.nome;
    else if (l.tipo === 'foto') dados.diario[l.indice].foto = l.nome;
    else if (l.tipo === 'documento') dados.documentos[l.indice].pdf = l.nome;
    else if (l.tipo === 'envio') dados.examesEnviados[l.indice].pdf = l.nome;
    else if (l.tipo === 'termo') dados.paciente.autorizacoesIa[l.indice].termo = l.nome;
    else if (l.tipo === 'mensagem' && dados.mensagens[l.indice].anexo) dados.mensagens[l.indice].anexo!.arquivo = l.nome;
    else if (l.tipo === 'avaliacao') dados.antropometria[l.indice].arquivos[l.arquivo!].caminho = l.nome;
    else if (l.tipo === 'relatorio') dados.relatoriosPendentes![l.indice].caminho = l.nome;
    total += conteudo.length;
  }
  if (ausentes)
    logger.warn({ tenantId, ausentes }, 'anexo ausente no disco ficou fora da exportação');
  return arquivos;
}

/**
 * E2-06 (rev.): o ZIP de um paciente (`dados.json`, `prontuario.pdf` e os anexos que cabem no teto), montado no contexto
 * `worker` do tenant. Cada chamador grava do seu jeito: `gerarExportacao` por `salvarArquivo` (trava do paciente e cota) e
 * a exportação completa do consultório na pasta dela. `escopo` padrão `equipe` (a exportação completa); `conferir` roda na
 * transação da leitura, antes de montar os dados; `renderizar` e `limiteLaudosBytes` são trocados pelos testes.
 */
export async function zipDoPaciente(
  db: Db,
  tenant: Pick<TenantRow, 'id' | 'fuso' | 'nomeExibicao'>,
  patientId: string,
  deps: {
    dataDir: string;
    now: Date;
    escopo?: EscopoExportacao;
    conferir?: (tx: Tx) => Promise<void>;
    renderizar?: typeof renderizarProntuario;
    limiteLaudosBytes?: number;
  },
): Promise<Buffer> {
  const ctx: TenantContext = { tenantId: tenant.id, role: 'worker' };
  const { dados, laudos } = await withTenant(
    ctx,
    async (tx) => {
      await deps.conferir?.(tx);
      return montarDados(tx, patientId, deps.now, tenant.fuso, deps.escopo ?? 'equipe');
    },
    db,
  );
  const arquivosDosLaudos = await lerAnexos(dados, laudos, deps.dataDir, deps.limiteLaudosBytes ?? LIMITE_LAUDOS_BYTES, tenant.id);
  const pdf = await (deps.renderizar ?? renderizarProntuario)(dados, tenant.nomeExibicao);
  const zip = zipSync({
    'dados.json': strToU8(JSON.stringify(dados, null, 2)),
    'prontuario.pdf': new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.length),
    // Laudo (PDF/JPEG/PNG) já vem comprimido: guardado sem recomprimir, para poupar CPU do worker
    ...Object.fromEntries(Object.entries(arquivosDosLaudos).map(([nome, u8]) => [nome, [u8, { level: 0 }] as const])),
  });
  return Buffer.from(zip.buffer, zip.byteOffset, zip.length);
}

type DadosJob = { tenantId: string; exportId: string };
type DepsJob = {
  db: Db;
  dataDir: string;
  appUrl: string;
  now?: Date;
  boss?: PgBoss;
  /** pg-boss: esta é a última tentativa (retryCount ≥ retryLimit) — em erro, marca "falhou". */
  ultimaTentativa: boolean;
  /** Testes trocam o PDF. */
  renderizar?: typeof renderizarProntuario;
  /** Testes baixam o teto dos laudos. */
  limiteLaudosBytes?: number;
};

/** Outro worker marcou o pedido antes: o `registrar` desiste e o salvarArquivo desfaz ZIP, registro e cota. */
class JaConcluidaError extends Error {}
/** A anonimização (retencao-lgpd) passou no meio: o ZIP montado antes teria dados identificados. */
class PacienteAnonimizadoError extends Error {}
/**
 * L-2: pedido do titular (portal) de quem deixou de ser ativo (bloqueado, arquivado): o link do e-mail cairia em
 * /p/sem-acesso. Decisão (débitos pré-go-live): vira "falhou", sem e-mail; os dados ficam com a nutricionista (US-018).
 */
class TitularSemAcessoError extends Error {}

/**
 * Job `exportacao-paciente`. Idempotente: só age sobre pedido `pendente` (um retry depois do sucesso
 * não gera outro ZIP). Tenant suspenso: não gera (RN-15) e marca "falhou" — senão o pedido ficaria
 * pendente para sempre e "Exportar dados" devolveria o mesmo id sem job. Erro: o pg-boss tenta de novo;
 * na última tentativa, "falhou" (a nutricionista pede de novo). ZIP, pedido "pronta", e-mail e job de
 * expiração vão na MESMA transação (`registrar`): uma queda no meio não deixa ZIP sem dono em /data.
 */
export async function gerarExportacao(
  data: DadosJob,
  deps: DepsJob,
): Promise<'pronta' | 'ignorada' | 'falhou'> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const ctx: TenantContext = { tenantId: data.tenantId, role: 'worker' };
  const marcarFalhou = () =>
    withTenant(
      ctx,
      (tx) =>
        tx
          .update(dataExports)
          .set({ status: 'falhou', updatedAt: now })
          .where(and(eq(dataExports.id, data.exportId), eq(dataExports.status, 'pendente'))),
      db,
    );
  if (!(await tenantIsActive(db, data.tenantId))) {
    await marcarFalhou();
    return 'ignorada';
  }
  const [pedido] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select()
        .from(dataExports)
        .where(and(eq(dataExports.id, data.exportId), eq(dataExports.status, 'pendente'))),
    db,
  );
  if (!pedido) return 'ignorada';
  try {
    const tenant = await buscarTenant(db, data.tenantId);
    const zip = await zipDoPaciente(
      db,
      { id: data.tenantId, fuso: tenant?.fuso ?? 'America/Sao_Paulo', nomeExibicao: tenant?.nomeExibicao ?? 'NutriDeby' },
      pedido.patientId,
      {
        dataDir: deps.dataDir,
        now,
        escopo: pedido.escopo as EscopoExportacao,
        // L-2 (achado 8 do /code-review): conferência barata antes de montar o PDF e o ZIP inteiros; a definitiva, com o
        // paciente travado, continua em antesDaReserva
        conferir: async (tx) => {
          if (pedido.escopo !== 'titular') return;
          const [p] = await tx.select({ status: patients.status }).from(patients).where(eq(patients.id, pedido.patientId));
          if (p?.status !== 'ativo') throw new TitularSemAcessoError();
        },
        renderizar: deps.renderizar,
        limiteLaudosBytes: deps.limiteLaudosBytes,
      },
    );
    const boss = deps.boss ?? (await getBoss());
    const expiraEm = new Date(now.getTime() + EXPORTACAO_VALIDADE_MS);
    await salvarArquivo(
      ctx,
      {
        tipo: 'exportacao',
        conteudo: zip,
        permitidos: ['zip'],
        naoBarrarPelaCota: true,
        patientId: pedido.patientId,
        // Trava o paciente (mesma ordem de travas dos laudos) e desiste se a anonimização chegou antes;
        // a anonimização, por sua vez, confere os anexos com o paciente travado (lgpd.ts).
        antesDaReserva: async (tx) => {
          const [p] = await tx
            .select({ anonimizadoEm: patients.anonimizadoEm, status: patients.status })
            .from(patients)
            .where(eq(patients.id, pedido.patientId))
            .for('update');
          if (!p || p.anonimizadoEm) throw new PacienteAnonimizadoError();
          // com o paciente travado: o atendimento da exclusão (ou o arquivamento) que chegar depois já acha "pronta"
          if (pedido.escopo === 'titular' && p.status !== 'ativo') throw new TitularSemAcessoError();
        },
        registrar: async (tx, arquivo) => {
          const [e] = await tx
            .update(dataExports)
            .set({ status: 'pronta', arquivoPath: arquivo.caminho, expiraEm, updatedAt: now })
            .where(and(eq(dataExports.id, pedido.id), eq(dataExports.status, 'pendente')))
            .returning({ id: dataExports.id });
          if (!e) throw new JaConcluidaError();
          const [quem] = pedido.solicitadoPor
            ? await tx
                .select({ email: user.email })
                .from(user)
                .where(eq(user.id, pedido.solicitadoPor))
            : [];
          if (quem)
            await enqueueEmail(
              {
                tipo: 'exportacao_pronta',
                para: quem.email,
                link: linkDaExportacao(deps.appUrl, { tenantId: data.tenantId, patientId: pedido.patientId, id: pedido.id, escopo: pedido.escopo as EscopoExportacao }),
                titular: pedido.escopo === 'titular',
              },
              { tenantId: data.tenantId, tx, boss },
            );
          await boss.send('expirar-exportacao', data, {
            startAfter: expiraEm,
            db: fromDrizzle(tx, sql),
          });
        },
      },
      { db, dataDir: deps.dataDir },
    );
    await expirarAnteriores(ctx, pedido.patientId, pedido.id, pedido.escopo as EscopoExportacao, { db, dataDir: deps.dataDir });
    return 'pronta';
  } catch (err) {
    if (err instanceof JaConcluidaError) return 'ignorada';
    if (err instanceof TitularSemAcessoError) {
      await marcarFalhou();
      logger.info({ tenantId: data.tenantId, exportId: data.exportId }, 'exportação do titular sem acesso ao portal: não gerada');
      return 'falhou';
    }
    const definitivo =
      deps.ultimaTentativa ||
      err instanceof CotaEsgotadaError ||
      err instanceof PacienteAnonimizadoError;
    logger.error(
      {
        motivo: motivoDoErro(err),
        tenantId: data.tenantId,
        exportId: data.exportId,
        definitivo,
      },
      'falha ao gerar exportação',
    );
    // o worker limpa o erro relançado ao pg-boss (semDetalhe: só a fila e o código — RNF-11, achado 5 do /code-review)
    if (!definitivo) throw err;
    await marcarFalhou();
    return 'falhou';
  }
}

/**
 * Rede de segurança do "some em 24 h", chamada pelo job diário `retencao-lgpd`: pedidos prontos já
 * vencidos (o `expirar-exportacao` esgotou as tentativas) perdem o ZIP; pendentes esquecidos há mais de
 * um dia (worker caiu na última tentativa) viram "falhou".
 */
export async function expirarExportacoesVencidas(
  db: Db,
  now: Date,
  deps: { dataDir?: string } = {},
): Promise<{ expiradas: number }> {
  let expiradas = 0;
  for (const t of await listarTenantsParaVarredura(db)) {
    const ctx: TenantContext = { tenantId: t.id, role: 'worker' };
    try {
      const vencidas = await withTenant(
        ctx,
        (tx) =>
          tx
            .select({ id: dataExports.id })
            .from(dataExports)
            .where(and(eq(dataExports.status, 'pronta'), lt(dataExports.expiraEm, now))),
        db,
      );
      for (const { id } of vencidas) {
        await expirarExportacao(
          { tenantId: t.id, exportId: id },
          { db, dataDir: deps.dataDir ?? getEnv().DATA_DIR },
        );
        expiradas++;
      }
      await withTenant(
        ctx,
        (tx) =>
          tx
            .update(dataExports)
            .set({ status: 'falhou', updatedAt: now })
            .where(
              and(
                eq(dataExports.status, 'pendente'),
                lt(dataExports.createdAt, new Date(now.getTime() - EXPORTACAO_VALIDADE_MS)),
              ),
            ),
        db,
      );
    } catch (err) {
      logger.error(
        { motivo: motivoDoErro(err), tenantId: t.id },
        'falha ao expirar exportações vencidas',
      );
    }
  }
  return { expiradas };
}

/**
 * Um ZIP válido por paciente e escopo: o novo pronto apaga os anteriores do mesmo escopo (cota e disco) — o do
 * titular não apaga o que a nutricionista acabou de pedir, nem o contrário (D16). Falha aqui não desfaz a
 * exportação nova — o job de expiração e a varredura diária apagam o resto.
 */
async function expirarAnteriores(
  ctx: TenantContext,
  patientId: string,
  atual: string,
  escopo: EscopoExportacao,
  deps: { db: Db; dataDir: string },
) {
  try {
    const anteriores = await withTenant(
      ctx,
      (tx) =>
        tx
          .select({ id: dataExports.id })
          .from(dataExports)
          .where(
            and(
              eq(dataExports.patientId, patientId),
              eq(dataExports.escopo, escopo),
              eq(dataExports.status, 'pronta'),
              ne(dataExports.id, atual),
            ),
          ),
      deps.db,
    );
    for (const { id } of anteriores)
      await expirarExportacao({ tenantId: ctx.tenantId, exportId: id }, deps);
  } catch (err) {
    logger.warn(
      { motivo: motivoDoErro(err), tenantId: ctx.tenantId },
      'falha ao apagar exportação anterior',
    );
  }
}

/** Job `expirar-exportacao` (24 h depois): apaga o ZIP e marca o pedido como expirado. */
export async function expirarExportacao(
  data: DadosJob,
  deps: { db: Db; dataDir: string },
): Promise<void> {
  const ctx: TenantContext = { tenantId: data.tenantId, role: 'worker' };
  const [e] = await withTenant(
    ctx,
    (tx) => tx.select().from(dataExports).where(eq(dataExports.id, data.exportId)),
    deps.db,
  );
  if (!e) return;
  // CLAUDE.md regra 9: o pedido deixa de apontar para o ZIP na mesma transação que apaga o arquivo
  const expirar = async (tx: Tx) => {
    // Ordem de travas da anonimização (apagarArquivo: stored_files → data_exports pelo SET NULL):
    // trava o arquivo antes do pedido, senão as duas juntas se travam em ordem inversa (deadlock)
    if (e.arquivoPath)
      await tx
        .select({ id: storedFiles.id })
        .from(storedFiles)
        .where(eq(storedFiles.caminho, e.arquivoPath))
        .for('update');
    await tx
      .update(dataExports)
      .set({ status: 'expirada', arquivoPath: null, updatedAt: new Date() })
      .where(eq(dataExports.id, e.id));
    return true;
  };
  if (e.arquivoPath)
    await apagarArquivo(ctx, { caminho: e.arquivoPath }, { ...deps, naMesmaTransacao: expirar });
  else await withTenant(ctx, expirar, deps.db);
}
