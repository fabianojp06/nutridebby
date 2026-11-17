import { getTableColumns } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { anthropometry, anthropometryFiles, anthropometryVersoes, energyCalcs } from '@/db/schema';
import { CAMPOS_BIA, CHAVES_DE_DIAMETRO, CHAVES_WELTMAN, CIRCUNFERENCIAS_DA_IA, CIRCUNFERENCIAS_DO_APP, CIRCUNFERENCIAS_LEGADAS, IDS_DE_CIRCUNFERENCIA } from './antropometria-constantes';

/**
 * Plano 21 (§9.8, US-342, RN-345, RN-346, AF-D48): cada coluna de `anthropometry`, `anthropometry_files`,
 * `anthropometry_versoes` e `energy_calcs`, e cada chave dos jsonb da avaliação, tem o destino decidido em quatro frentes:
 * exportação (por escopo), anonimização, IA e portal. Coluna ou chave nova sem decisão quebra este teste com o nome dela:
 * quem a criou decide (e acerta `exportacao-job.ts`, `app_anonimizar_avaliacoes`, `resumo-dados.ts` e
 * `portal/avaliacoes.ts`) antes do merge. Arquivo próprio (molde de `colunas-decididas.test.ts` do Plano 18), para não
 * conflitar. A T8 confere a exportação de verdade contra estas decisões; as colunas de `energy_calcs` do PR 3 entram na T10.
 */
type Exportacao =
  | 'sai' // no dados.json
  | 'derivado' // sai outra coisa no lugar (o caminho no ZIP, a data no fuso, o rótulo)
  | 'não sai'; // técnica, interna ou da equipe
type Anonimizacao =
  | 'fica' // não identifica (prontuário desidentificado com o titular, LGPD art. 5º, III e XI)
  | 'sai' // a linha (e o arquivo) saem (fotos e anexos, RN-352)
  | 'desidentifica'; // texto livre da equipe: marcador ou nulo (AF-D48)
type Ia =
  | 'nunca'
  | 'enviado' // sai como está
  | 'lista fechada' // só o que está em CIRCUNFERENCIAS_DA_IA, %G só de dobras, nulo quando estimado/gestante (RN-346)
  | 'derivado'; // sai só o derivado (kcal inteiros, a data no fuso)
type Portal =
  | 'nunca'
  | 'enviado'
  | 'lista fechada'; // só o que está em CIRCUNFERENCIAS_DO_APP, %G só de dobras, sem estimado nem IMC da gestante (RN-345)
type Decisao = { exportacao: { equipe: Exportacao; titular: Exportacao }; anonimizacao: Anonimizacao; ia: Ia; portal: Portal };

const d = (exportacao: Exportacao | [Exportacao, Exportacao], anonimizacao: Anonimizacao, ia: Ia = 'nunca', portal: Portal = 'nunca'): Decisao => ({
  exportacao: Array.isArray(exportacao) ? { equipe: exportacao[0], titular: exportacao[1] } : { equipe: exportacao, titular: exportacao },
  anonimizacao,
  ia,
  portal,
});

/** Coluna do banco → decisão. */
const DECISOES: Record<'anthropometry' | 'anthropometry_files' | 'anthropometry_versoes' | 'energy_calcs', Record<string, Decisao>> = {
  anthropometry: {
    id: d('não sai', 'fica'),
    tenant_id: d('não sai', 'fica'),
    patient_id: d('não sai', 'fica'),
    consultation_id: d('não sai', 'fica'), // a Jornada liga a avaliação ao atendimento, mas o id não chega à resposta
    data: d('sai', 'fica', 'enviado', 'enviado'),
    peso_kg: d('sai', 'fica', 'lista fechada', 'lista fechada'), // nulo quando estimado; o peso oculto (RN-203) por cima no portal
    altura_cm: d('sai', 'fica', 'lista fechada'), // nulo na IA quando estimada; o portal não mostra a altura
    imc: d('sai', 'fica', 'lista fechada', 'lista fechada'), // nulo com peso ou altura estimados e na gestante
    circunferencias: d('sai', 'fica', 'lista fechada', 'lista fechada'), // chaves: CIRCUNFERENCIAS_DECIDIDAS
    dobras_mm: d('sai', 'fica'),
    protocolo: d('sai', 'fica'),
    densidade: d('sai', 'fica'),
    perc_gordura: d('sai', 'fica', 'lista fechada', 'lista fechada'), // só de dobras (metodoDaAvaliacao); no portal, com a opção do consultório
    created_at: d('não sai', 'fica'),
    updated_at: d('não sai', 'fica'), // marca do carimbo da IA (D11), nunca enviada
    metodo_composicao: d('sai', 'fica'),
    fase: d('sai', 'fica'),
    idade_gestacional_dias: d('sai', 'fica'),
    peso_pre_gestacional_kg: d('sai', 'fica'),
    diametros_cm: d('sai', 'fica'), // chaves: CHAVES_DE_DIAMETRO
    bioimpedancia: d('sai', 'fica'), // chaves: CAMPOS_BIA
    weltman_cm: d('sai', 'fica'), // chaves: CHAVES_WELTMAN
    altura_joelho_cm: d('sai', 'fica'),
    altura_estimada: d('sai', 'fica'),
    peso_estimado: d('sai', 'fica'),
    observacao: d('sai', 'desidentifica'), // anulada por app_anonimizar_avaliacoes (AF-D48)
    versao_formulas: d('sai', 'fica'),
  },
  // RN-351: nunca na IA nem no portal; a lista sai na exportação (arquivosDaAvaliacao) e os arquivos no ZIP (avaliacoes/)
  anthropometry_files: {
    id: d('não sai', 'sai'),
    tenant_id: d('não sai', 'sai'),
    patient_id: d('não sai', 'sai'),
    anthropometry_id: d('não sai', 'sai'),
    tipo: d('sai', 'sai'),
    posicao: d('sai', 'sai'),
    arquivo_path: d('derivado', 'sai'), // o caminho no ZIP, nunca o do disco
    formato: d('sai', 'sai'),
    bytes: d('não sai', 'sai'),
    concordancia_em: d('sai', 'sai'),
    concordancia_por: d('não sai', 'sai'), // da equipe
    criado_por: d('não sai', 'sai'), // da equipe
    created_at: d('sai', 'sai'),
  },
  // RN-342/RN-343: as versões saem (sem a justificativa no escopo do titular); ficam desidentificadas na anonimização
  anthropometry_versoes: {
    id: d('não sai', 'fica'),
    tenant_id: d('não sai', 'fica'),
    patient_id: d('não sai', 'fica'),
    anthropometry_id: d('não sai', 'fica'),
    versao: d('sai', 'fica'),
    dados: d('sai', 'desidentifica'), // a chave `observacao` sai na anonimização (AF-D48)
    justificativa: d(['sai', 'não sai'], 'desidentifica'), // texto da equipe: só na cópia da equipe; marcador na anonimização
    alterado_por: d('não sai', 'fica'), // da equipe
    alterado_em: d('sai', 'fica'),
  },
  // de hoje (US-014); as colunas do PR 3 entram na T10
  energy_calcs: {
    id: d('não sai', 'fica'),
    tenant_id: d('não sai', 'fica'),
    patient_id: d('não sai', 'fica'),
    formula: d('derivado', 'fica', 'enviado'), // o rótulo na exportação; o id da fórmula na IA
    peso_kg: d('sai', 'fica'),
    altura_cm: d('sai', 'fica'),
    idade: d('sai', 'fica'),
    sexo: d('não sai', 'fica'),
    fator_atividade: d('sai', 'fica', 'enviado'),
    tmb: d('derivado', 'fica', 'derivado'), // kcal inteiros
    get: d('derivado', 'fica', 'derivado'),
    created_at: d('derivado', 'fica', 'derivado'), // a data no fuso
  },
};

/** Chave de jsonb → decisão (as quatro frentes, como as colunas). Diâmetros, bioimpedância e Weltman nunca vão à IA nem ao app. */
const CHAVE_DE_PRONTUARIO = d('sai', 'fica');
const CIRCUNFERENCIAS_DECIDIDAS: Record<string, Decisao> = {
  braco_relaxado_d: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  braco_relaxado_e: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  braco_contraido_d: CHAVE_DE_PRONTUARIO,
  braco_contraido_e: CHAVE_DE_PRONTUARIO,
  antebraco_d: CHAVE_DE_PRONTUARIO,
  antebraco_e: CHAVE_DE_PRONTUARIO,
  punho_d: CHAVE_DE_PRONTUARIO,
  punho_e: CHAVE_DE_PRONTUARIO,
  pescoco: CHAVE_DE_PRONTUARIO,
  ombro: CHAVE_DE_PRONTUARIO,
  peitoral: CHAVE_DE_PRONTUARIO,
  cintura: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  abdome: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  quadril: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  panturrilha_d: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  panturrilha_e: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  coxa_d: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  coxa_e: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  coxa_proximal_d: CHAVE_DE_PRONTUARIO,
  coxa_proximal_e: CHAVE_DE_PRONTUARIO,
  // legados só de leitura (RN-331): continuam no app e na IA como hoje (AF-D51)
  braco: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  coxa: d('sai', 'fica', 'lista fechada', 'lista fechada'),
  panturrilha: d('sai', 'fica', 'lista fechada', 'lista fechada'),
};
const CHAVES_DECIDIDAS: Record<'bioimpedancia' | 'diametros_cm' | 'weltman_cm', Record<string, Decisao>> = {
  // perc_gordura vai também para a coluna perc_gordura, que leva a decisão dela (só dobras na IA e no app)
  bioimpedancia: Object.fromEntries(
    [
      'perc_gordura',
      'massa_gorda_kg',
      'perc_massa_magra',
      'massa_magra_kg',
      'perc_agua',
      'agua_kg',
      'peso_osseo_kg',
      'peso_residual_kg',
      'peso_muscular_kg',
      'gordura_visceral_nivel',
      'idade_metabolica',
      'perc_musculo_esqueletico',
      'equipamento',
      'jejum',
    ].map((k) => [k, CHAVE_DE_PRONTUARIO]),
  ),
  diametros_cm: { punho: CHAVE_DE_PRONTUARIO, femur: CHAVE_DE_PRONTUARIO },
  weltman_cm: { abdome_1: CHAVE_DE_PRONTUARIO, abdome_2: CHAVE_DE_PRONTUARIO },
};

const TABELAS = { anthropometry, anthropometry_files: anthropometryFiles, anthropometry_versoes: anthropometryVersoes, energy_calcs: energyCalcs } as const;
const colunasDe = (t: keyof typeof TABELAS) => Object.values(getTableColumns(TABELAS[t])).map((c) => c.name);

describe('Plano 21 (§9.8): toda coluna e toda chave da avaliação física tem destino decidido (exportação, anonimização, IA, portal)', () => {
  for (const tabela of Object.keys(TABELAS) as (keyof typeof TABELAS)[]) {
    it(`${tabela}: as colunas do schema são as do mapa`, () => {
      const colunas = colunasDe(tabela);
      expect(colunas.length, 'a tabela é lida (controle positivo)').toBeGreaterThan(5);
      expect(
        colunas.filter((c) => !(c in DECISOES[tabela])),
        `coluna nova em ${tabela}: decida exportação, anonimização, IA e portal e acrescente em DECISOES`,
      ).toEqual([]);
      expect(
        Object.keys(DECISOES[tabela]).filter((c) => !colunas.includes(c)),
        `coluna que saiu de ${tabela}: tire de DECISOES`,
      ).toEqual([]);
    });
  }

  it('as chaves dos jsonb são as das listas (CAMPOS_BIA, CHAVES_DE_DIAMETRO, CHAVES_WELTMAN, IDS_DE_CIRCUNFERENCIA e os legados)', () => {
    const esperadas = {
      bioimpedancia: CAMPOS_BIA.map((c) => c.id),
      diametros_cm: [...CHAVES_DE_DIAMETRO],
      weltman_cm: [...CHAVES_WELTMAN],
    };
    for (const [jsonb, chaves] of Object.entries(esperadas) as [keyof typeof CHAVES_DECIDIDAS, string[]][]) {
      expect(chaves.filter((k) => !(k in CHAVES_DECIDIDAS[jsonb])), `chave nova em ${jsonb}: decida e acrescente em CHAVES_DECIDIDAS`).toEqual([]);
      expect(Object.keys(CHAVES_DECIDIDAS[jsonb]).filter((k) => !chaves.includes(k)), `chave que saiu de ${jsonb}`).toEqual([]);
    }
    const circ = [...IDS_DE_CIRCUNFERENCIA, ...CIRCUNFERENCIAS_LEGADAS.map((l) => l.id)];
    expect(circ.filter((k) => !(k in CIRCUNFERENCIAS_DECIDIDAS)), 'circunferência nova: decida e acrescente em CIRCUNFERENCIAS_DECIDIDAS').toEqual([]);
    expect(Object.keys(CIRCUNFERENCIAS_DECIDIDAS).filter((k) => !circ.includes(k)), 'circunferência que saiu').toEqual([]);
  });

  it('a IA e o portal recebem uma circunferência só se ela estiver na lista fechada de cada um (AF-D4, AF-D5)', () => {
    for (const [id, dec] of Object.entries(CIRCUNFERENCIAS_DECIDIDAS)) {
      expect(dec.ia === 'lista fechada', `IA × CIRCUNFERENCIAS_DA_IA: ${id}`).toBe(CIRCUNFERENCIAS_DA_IA.includes(id));
      expect(dec.portal === 'lista fechada', `portal × CIRCUNFERENCIAS_DO_APP: ${id}`).toBe(CIRCUNFERENCIAS_DO_APP.includes(id));
    }
  });

  it('nada novo na IA nem no app (C-339): diâmetros, bioimpedância, Weltman, fase, gestação, observação, versões e arquivos nunca', () => {
    for (const mapa of Object.values(CHAVES_DECIDIDAS)) for (const [k, dec] of Object.entries(mapa)) expect([k, dec.ia, dec.portal]).toEqual([k, 'nunca', 'nunca']);
    for (const tabela of ['anthropometry_files', 'anthropometry_versoes'] as const) {
      for (const [c, dec] of Object.entries(DECISOES[tabela])) expect([tabela, c, dec.ia, dec.portal]).toEqual([tabela, c, 'nunca', 'nunca']);
    }
    const doApp = Object.entries(DECISOES.anthropometry).filter(([, dec]) => dec.portal !== 'nunca').map(([c]) => c);
    expect(doApp).toEqual(['data', 'peso_kg', 'imc', 'circunferencias', 'perc_gordura']);
    const daIa = Object.entries(DECISOES.anthropometry).filter(([, dec]) => dec.ia !== 'nunca').map(([c]) => c);
    expect(daIa).toEqual(['data', 'peso_kg', 'altura_cm', 'imc', 'circunferencias', 'perc_gordura']);
    expect(Object.values(DECISOES.energy_calcs).every((dec) => dec.portal === 'nunca')).toBe(true);
  });

  it('as decisões que a spec fixa: justificativa só na equipe; criado_por, concordancia_por e alterado_por ficam e não saem; textos livres desidentificados', () => {
    expect(DECISOES.anthropometry_versoes.justificativa.exportacao).toEqual({ equipe: 'sai', titular: 'não sai' });
    for (const [tabela, coluna] of [
      ['anthropometry_files', 'criado_por'],
      ['anthropometry_files', 'concordancia_por'],
      ['anthropometry_versoes', 'alterado_por'],
    ] as const) {
      const dec = DECISOES[tabela][coluna];
      expect(dec.exportacao, `${tabela}.${coluna}`).toEqual({ equipe: 'não sai', titular: 'não sai' });
      // fotos e anexos saem inteiros na anonimização (RN-352); nas versões, quem alterou fica (é da equipe)
      expect(dec.anonimizacao, `${tabela}.${coluna}`).toBe(tabela === 'anthropometry_files' ? 'sai' : 'fica');
    }
    // só a justificativa difere entre os escopos
    const diferem = Object.entries(DECISOES).flatMap(([t, m]) => Object.entries(m).filter(([, dec]) => dec.exportacao.equipe !== dec.exportacao.titular).map(([c]) => `${t}.${c}`));
    expect(diferem).toEqual(['anthropometry_versoes.justificativa']);
    const desidentifica = Object.entries(DECISOES).flatMap(([t, m]) => Object.entries(m).filter(([, dec]) => dec.anonimizacao === 'desidentifica').map(([c]) => `${t}.${c}`));
    expect(desidentifica).toEqual(['anthropometry.observacao', 'anthropometry_versoes.dados', 'anthropometry_versoes.justificativa']);
    expect(new Set(Object.values(DECISOES.anthropometry_files).map((dec) => dec.anonimizacao))).toEqual(new Set(['sai']));
  });
});
