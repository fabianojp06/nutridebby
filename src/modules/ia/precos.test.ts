import { describe, expect, it } from 'vitest';
import { custoMaximoDoArquivo, custoMaximoMicroUsd, custoMicroUsd, MAX_TOKENS_CONVERSA, MULTIPLICADOR_GEO, PRECOS_IA, PRECOS_IA_DATA, reservaDaLeitura, TOKENS_ENTRADA_TETO_CONVERSA } from './precos';

describe('preços (spec §6, 06/10/2026) — micro-dólares inteiros, região us = ×1,1', () => {
  it('laudo de 3 páginas no Opus 5.5 us (~19 mil de entrada, 4 mil de saída) ≈ US$ 0,17', () => {
    const c = custoMicroUsd('claude-opus-5-5', 'us', { entrada: 19_000, cacheLeitura: 0, cacheGravacao: 0, saida: 4_000, geo: 'us' });
    expect(c).toBe(Math.ceil((19_000 * 4 + 4_000 * 20) * 1.1)); // 171.600 µUS$
  });

  it('Sonnet 5.5 custa metade; global sem acréscimo; cache lido e gravado entram', () => {
    expect(custoMicroUsd('claude-sonnet-5-5', 'global', { entrada: 1_000_000, cacheLeitura: 1_000_000, cacheGravacao: 1_000_000, saida: 1_000_000, geo: null })).toBe(2_000_000 + 200_000 + 2_500_000 + 10_000_000);
  });

  it('reserva do app (RN-104): PDF pelo teto de 15 páginas; foto pelo teto de uma imagem', () => {
    expect(reservaDaLeitura('claude-opus-5-5', 'us', 'pdf')).toBe(custoMaximoMicroUsd('claude-opus-5-5', 'us', 15 * 8700 + 3000, 16_000));
    expect(reservaDaLeitura('claude-opus-5-5', 'us', 'pdf')).toBe(Math.ceil((133_500 * 4 + 16_000 * 20) * 1.1)); // ≈ US$ 0,94
    expect(reservaDaLeitura('claude-opus-5-5', 'us', 'imagem')).toBe(Math.ceil(((4784 + 3000) * 4 + 16_000 * 20) * 1.1)); // ≈ US$ 0,39
  });

  it('teto pelas páginas contadas (portão do envio): nunca passa da reserva do app', () => {
    expect(custoMaximoDoArquivo('claude-opus-5-5', 'us', { tipo: 'pdf', paginas: 2 })).toBe(custoMaximoMicroUsd('claude-opus-5-5', 'us', 2 * 8700 + 3000, 16_000));
    expect(custoMaximoDoArquivo('claude-opus-5-5', 'us', { tipo: 'pdf', paginas: 15 })).toBe(reservaDaLeitura('claude-opus-5-5', 'us', 'pdf'));
    expect(custoMaximoDoArquivo('claude-opus-5-5', 'us', { tipo: 'imagem' })).toBe(reservaDaLeitura('claude-opus-5-5', 'us', 'imagem'));
  });

  it('Plano 14A (D5): o perfil eu. do Bedrock custa 1,1× (prêmio do endpoint regional)', () => {
    expect(MULTIPLICADOR_GEO.eu).toBe(1.1);
    expect(custoMicroUsd('claude-sonnet-5-5', 'eu', { entrada: 1_000_000, cacheLeitura: 0, cacheGravacao: 0, saida: 0, geo: 'eu' })).toBe(2_200_000);
  });
});

describe('Plano 15 (D5, DP-8, §8): o Haiku 5.5 da IA Nutri do paciente', () => {
  it('preço da tabela (09/10/2026): US$ 0,10 / 0,50 por milhão; cache 1,25× e 0,1× da entrada (sem uso, D35)', () => {
    expect(PRECOS_IA_DATA).toBe('2026-10-09');
    expect(PRECOS_IA['claude-haiku-5-5']).toEqual({ entrada: 0.1, saida: 0.5, cacheGravacao: 0.125, cacheLeitura: 0.01 });
  });

  it('uma pergunta típica (≈ 11 mil de entrada, 195 de saída, região us) ≈ US$ 0,0013', () => {
    expect(custoMicroUsd('claude-haiku-5-5', 'us', { entrada: 11_050, saida: 195, cacheLeitura: 0, cacheGravacao: 0, geo: 'us' })).toBe(Math.ceil((11_050 * 0.1 + 195 * 0.5) * 1.1));
    expect(custoMicroUsd('claude-haiku-5-5', 'us', { entrada: 11_050, saida: 195, cacheLeitura: 0, cacheGravacao: 0, geo: 'us' })).toBe(1323);
  });

  it('a reserva da pergunta pelo teto fixo (40 mil de entrada, 2 mil de saída) = US$ 0,0055', () => {
    expect(TOKENS_ENTRADA_TETO_CONVERSA).toBe(40_000);
    expect(MAX_TOKENS_CONVERSA).toBe(2_000);
    expect(custoMaximoMicroUsd('claude-haiku-5-5', 'us', TOKENS_ENTRADA_TETO_CONVERSA, MAX_TOKENS_CONVERSA)).toBe(Math.ceil((40_000 * 0.1 + 2_000 * 0.5) * 1.1));
    expect(custoMaximoMicroUsd('claude-haiku-5-5', 'us', TOKENS_ENTRADA_TETO_CONVERSA, MAX_TOKENS_CONVERSA)).toBe(5500);
  });
});

describe('Plano 21B (m4, RN-658): a reserva da leitura do relatório da balança', () => {
  it('PDF com o teto de 2 páginas e a saída curta; imagem; o exame continua com 15 páginas', async () => {
    const { reservaDaLeituraBia, PAGINAS_MAX_BIA } = await import('./precos');
    const { MAX_TOKENS_BIA } = await import('./bioimpedancia/instrucoes');
    expect(PAGINAS_MAX_BIA).toBe(2);
    expect(reservaDaLeituraBia('claude-opus-5-5', 'us', 'pdf')).toBe(custoMaximoMicroUsd('claude-opus-5-5', 'us', 2 * 8700 + 3000, MAX_TOKENS_BIA));
    expect(reservaDaLeituraBia('claude-opus-5-5', 'us', 'imagem')).toBe(custoMaximoMicroUsd('claude-opus-5-5', 'us', 4784 + 3000, MAX_TOKENS_BIA));
    expect(reservaDaLeituraBia('claude-opus-5-5', 'us', 'pdf')).toBeLessThan(reservaDaLeitura('claude-opus-5-5', 'us', 'pdf'));
    expect(reservaDaLeitura('claude-opus-5-5', 'us', 'pdf')).toBe(Math.ceil((133_500 * 4 + 16_000 * 20) * 1.1));
  });
});
