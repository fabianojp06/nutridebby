import { describe, expect, it } from 'vitest';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import type { SituacaoAutorizacao } from '../autorizacao';
import { MSG_AUTORIZACAO, MSG_IA } from '../constantes';
import type { SituacaoCotaIa } from '../cota';
import { iaNaLeituraBia, type EntradaDoEstado, type IaNaLeituraBia } from './estado';

/** Plano 21B (T8, US-640): as 18 linhas da tabela "Estado → o que a nutricionista vê", na ordem; a primeira que casa vence. */
const VIGENTE: SituacaoAutorizacao = { tipo: 'vigente', id: 'a', em: new Date(), canal: 'link', versao: '1.2', destino: 'teste', usos: ['leitura_laudos', 'resumo_historico', 'rascunho_plano', 'leitura_bioimpedancia'], faltamUsos: [] };
const cota = (nivel: SituacaoCotaIa['nivel']): SituacaoCotaIa => ({ usadoMicroUsd: 0, cotaMicroUsd: 1, percentual: 0, nivel });
const PENDENTE = { tarefaId: 't', criadoEm: '20/11/2026', status: 'falhou' as const, motivo: 'recusa' as const };
const tudoCerto: EntradaDoEstado = { liberada: true, estadoIa: 'ativa', aditivoBiaOk: true, pacienteBloqueadoOuAnonimizado: false, situacao: VIGENTE, menorDeIdade: false, cota: cota('ok'), pendente: null };
const com = (o: Partial<EntradaDoEstado>): IaNaLeituraBia => iaNaLeituraBia({ ...tudoCerto, ...o });
const aviso = (texto: string, extra: object = {}): IaNaLeituraBia => ({ tipo: 'aviso', texto, ...extra });

describe('iaNaLeituraBia: as 18 linhas, na ordem', () => {
  const nada: IaNaLeituraBia = { tipo: 'nada' };
  const casos: [string, Partial<EntradaDoEstado>, IaNaLeituraBia][] = [
    ['1 função desligada', { liberada: false }, nada],
    ['2 consultório ausente', { estadoIa: 'ausente' }, nada],
    ['2 consultório não ativado (nunca vê aviso)', { estadoIa: 'nao_ativada' }, nada],
    ['3 suspensa', { estadoIa: 'suspensa' }, nada],
    ['4 não liberada pela admin', { estadoIa: 'nao_liberada' }, aviso(MSG_IA.naoLiberada)],
    ['5 emergência', { estadoIa: 'emergencia' }, aviso(MSG_IA.indisponivel)],
    ['5 sem retenção', { estadoIa: 'sem_retencao' }, aviso(MSG_IA.indisponivel)],
    ['6 aditivo abaixo do mínimo geral', { estadoIa: 'aditivo_desatualizado' }, aviso(MSG_IA.aditivoDesatualizado)],
    ['7 aditivo abaixo de 1.3 (com o link)', { aditivoBiaOk: false }, aviso(MSG_LEITURA_BIA.aditivoBia, { linkConfiguracoes: true })],
    ['8 paciente bloqueado ou anonimizado', { pacienteBloqueadoOuAnonimizado: true }, nada],
    ['9 nunca autorizou', { situacao: { tipo: 'nunca' } }, aviso(MSG_IA.semAutorizacao)],
    ['10 retirou', { situacao: { tipo: 'retirada', id: 'r', em: new Date(), canal: 'link' } }, aviso(MSG_IA.retirouAutorizacao)],
    ['11 versão antiga', { situacao: { tipo: 'versao_antiga', id: 'v', em: new Date(), canal: 'link', versao: '0.1' } }, aviso(MSG_AUTORIZACAO.versaoAntiga('0.1'))],
    ['12 outro destino', { situacao: { tipo: 'outro_destino', id: 'd', em: new Date(), canal: 'link', versao: '1.2', destino: 'anthropic-us' } }, aviso(MSG_AUTORIZACAO.destinoTrocado('anthropic-us'))],
    ['13 vigente sem o uso novo (1.1)', { situacao: { ...VIGENTE, versao: '1.1', usos: ['leitura_laudos', 'resumo_historico', 'rascunho_plano'], faltamUsos: ['leitura_bioimpedancia'] } as SituacaoAutorizacao }, aviso(MSG_LEITURA_BIA.semUsoBia)],
    ['14 menor de 18 anos', { menorDeIdade: true }, aviso(MSG_LEITURA_BIA.menorDeIdade)],
    ['15 cota esgotada', { cota: cota('esgotada') }, aviso(MSG_IA.cotaAcabou)],
    ['16 relatório pendente', { pendente: PENDENTE }, { tipo: 'pendente', pendente: PENDENTE }],
    ['17 cota em 80%', { cota: cota('aviso') }, { tipo: 'envio', avisoDaCota: MSG_IA.aviso80 }],
    ['18 tudo certo', {}, { tipo: 'envio', avisoDaCota: null }],
  ];
  it.each(casos)('%s', (_n, entrada, esperado) => {
    expect(com(entrada)).toEqual(esperado);
  });
  it('a ordem decide: a função desligada vence tudo; o consultório vence o paciente; o paciente vence a cota e o pendente', () => {
    expect(com({ liberada: false, estadoIa: 'nao_liberada', situacao: { tipo: 'nunca' } })).toEqual(nada);
    expect(com({ estadoIa: 'nao_liberada', aditivoBiaOk: false, situacao: { tipo: 'nunca' } })).toEqual(aviso(MSG_IA.naoLiberada));
    expect(com({ aditivoBiaOk: false, situacao: { tipo: 'nunca' } })).toEqual(aviso(MSG_LEITURA_BIA.aditivoBia, { linkConfiguracoes: true }));
    expect(com({ situacao: { tipo: 'nunca' }, cota: cota('esgotada'), pendente: PENDENTE })).toEqual(aviso(MSG_IA.semAutorizacao));
    expect(com({ menorDeIdade: true, cota: cota('esgotada') })).toEqual(aviso(MSG_LEITURA_BIA.menorDeIdade));
    expect(com({ cota: cota('esgotada'), pendente: PENDENTE })).toEqual(aviso(MSG_IA.cotaAcabou));
    expect(com({ cota: cota('aviso'), pendente: PENDENTE })).toEqual({ tipo: 'pendente', pendente: PENDENTE });
  });
});
