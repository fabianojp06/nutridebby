import { describe, expect, it } from 'vitest';
import { criarSimuladorAsaas } from '../../../../test/asaas-simulador';
import { criarClienteAsaas, ErroAsaas, PRAZO_DA_CRIACAO_MS, PRAZO_DA_LEITURA_MS, type LoggerDoAsaas } from './cliente';
import { configDoAsaas, URL_DO_ASAAS } from './config';
import { paraCentavos, paraReais } from './valores';

// Dados inventados (CPF de teste, e-mail .test): nada real passa por aqui.
const CPF = '52998224725';
const EMAIL = 'debby.teste@nutridebby.test';
const NOME = 'Débora Teste da Silva';

/** Um logger espião: guarda tudo o que o cliente quis escrever. */
function espiao(): LoggerDoAsaas & { tudo: () => string } {
  const linhas: unknown[] = [];
  const guardar = (...a: unknown[]) => void linhas.push(a);
  return { info: guardar, warn: guardar, error: guardar, tudo: () => JSON.stringify(linhas) };
}

function montar() {
  const sim = criarSimuladorAsaas();
  const log = espiao();
  const asaas = criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: log });
  return { sim, log, asaas };
}

/** O erro lançado (ou falha o teste). */
async function erroDe(p: Promise<unknown>): Promise<ErroAsaas> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ErroAsaas) return e;
    throw e;
  }
  throw new Error('era para lançar');
}

/** Nada de dado pessoal, da chave nem do corpo do Asaas no log nem no erro. */
function semSegredos(texto: string, chave: string) {
  for (const s of [CPF, EMAIL, NOME, chave, chave.slice(11), 'description', 'simulador recusou']) expect(texto).not.toContain(s);
}

describe('valores', () => {
  it('centavos ↔ reais', () => {
    expect(paraReais(4990)).toBe(49.9);
    expect(paraReais(49900)).toBe(499);
    expect(paraCentavos(49.9)).toBe(4990);
    expect(paraCentavos(0.1 + 0.2)).toBe(30);
    expect(paraCentavos(1399)).toBe(139900);
  });
});

describe('configDoAsaas', () => {
  it('sem ambiente ou sem chave → null; a URL vem do ambiente e ASAAS_BASE_TESTE a troca', () => {
    expect(configDoAsaas({})).toBeNull();
    expect(configDoAsaas({ ASAAS_AMBIENTE: 'sandbox' })).toBeNull();
    expect(configDoAsaas({ ASAAS_API_KEY: '$aact_hmlg_x' })).toBeNull();
    expect(configDoAsaas({ ASAAS_AMBIENTE: 'sandbox', ASAAS_API_KEY: '$aact_hmlg_x' })).toEqual({ ambiente: 'sandbox', apiKey: '$aact_hmlg_x', baseUrl: 'https://api-sandbox.asaas.com/v3' });
    expect(configDoAsaas({ ASAAS_AMBIENTE: 'producao', ASAAS_API_KEY: '$aact_prod_x' })?.baseUrl).toBe(URL_DO_ASAAS.producao);
    expect(configDoAsaas({ ASAAS_AMBIENTE: 'sandbox', ASAAS_API_KEY: '$aact_hmlg_x', ASAAS_BASE_TESTE: 'http://127.0.0.1:4598/v3/' })?.baseUrl).toBe('http://127.0.0.1:4598/v3');
  });
});

describe('cliente da API do Asaas (com o simulador)', () => {
  it('criarCliente: POST /customers com notificationDisabled (Decisão 7) e os cabeçalhos em toda chamada', async () => {
    const { sim, log, asaas } = montar();
    const c = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 'tenant-1' });
    expect(c.id).toMatch(/^cus_/);
    await asaas.lerCobranca(
      (await asaas.criarCobranca({ clienteId: c.id, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'NutriDeby Essencial', referencia: 'cob-1', parcelas: 1 })).id,
    );
    const [primeira] = sim.chamadas;
    expect(primeira).toMatchObject({ metodo: 'POST', caminho: '/customers', corpo: { name: NOME, cpfCnpj: CPF, email: EMAIL, externalReference: 'tenant-1', notificationDisabled: true } });
    expect(sim.chamadas).toHaveLength(3);
    for (const ch of sim.chamadas) {
      expect(ch.cabecalhos['access_token']).toBe(sim.config.apiKey);
      expect(ch.cabecalhos['user-agent']).toBe('NutriDeby/1.0');
      expect(ch.cabecalhos['content-type']).toBe('application/json');
    }
    semSegredos(log.tudo(), sim.config.apiKey);
  });

  it('criarCobranca mensal (à vista): value em reais, nunca installment*', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const cob = await asaas.criarCobranca({ clienteId: cliente, forma: 'BOLETO', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'Essencial mensal', referencia: 'cob-m', parcelas: 1 });
    const ch = sim.chamadas.at(-1)!;
    expect(ch).toMatchObject({ metodo: 'POST', caminho: '/payments' });
    expect(ch.corpo).toEqual({ customer: cliente, billingType: 'BOLETO', value: 49.9, dueDate: '2027-01-13', description: 'Essencial mensal', externalReference: 'cob-m' });
    expect(cob).toMatchObject({ status: 'PENDING', valorCentavos: 4990, vencimento: '2027-01-13', forma: 'BOLETO', clienteId: cliente, referencia: 'cob-m', parcelamentoId: null, assinaturaId: null, excluida: false, pagaEm: null });
    expect(cob.linkFatura).toMatch(/^https?:\/\//);
    expect(cob.linkBoleto).toMatch(/^https?:\/\//);
  });

  it('(rev. 9) anual em 3x: installmentCount e totalValue, sem value nem installmentValue; três parcelas com o mesmo installment', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const cob = await asaas.criarCobranca({ clienteId: cliente, forma: 'CREDIT_CARD', valorCentavos: 49900, vencimento: '2027-01-13', descricao: 'Essencial anual', referencia: 'cob-a', parcelas: 3 });
    const corpo = sim.chamadas.at(-1)!.corpo as Record<string, unknown>;
    expect(corpo).toMatchObject({ installmentCount: 3, totalValue: 499, billingType: 'CREDIT_CARD' });
    expect(corpo).not.toHaveProperty('value');
    expect(corpo).not.toHaveProperty('installmentValue');
    expect(cob.parcelamentoId).toMatch(/^ins_/);

    const parcelas = await asaas.cobrancasDoParcelamento(cob.parcelamentoId!);
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'GET', caminho: `/installments/${cob.parcelamentoId}/payments` });
    expect(new Set(parcelas.map((p) => p.id)).size).toBe(3);
    expect(parcelas.map((p) => p.id)).toContain(cob.id);
    expect(parcelas.every((p) => p.parcelamentoId === cob.parcelamentoId)).toBe(true);
    expect(parcelas.reduce((s, p) => s + p.valorCentavos, 0)).toBe(49900);

    // Decisão 3: o cartão aprova o total de uma vez (a confirmar no sandbox)
    sim.pagar(cob.id, '2027-01-10');
    expect((await asaas.cobrancasDoParcelamento(cob.parcelamentoId!)).map((p) => p.status)).toEqual(['CONFIRMED', 'CONFIRMED', 'CONFIRMED']);
  });

  it('parcelas que não são um inteiro de 1 para cima são recusadas antes de chamar', async () => {
    const { sim, asaas } = montar();
    for (const parcelas of [0, 1.5, -2]) {
      await expect(asaas.criarCobranca({ clienteId: 'cus_x', forma: 'PIX', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'x', referencia: 'r', parcelas })).rejects.toThrow(/parcelas/);
    }
    expect(sim.chamadas).toHaveLength(0);
  });

  it('buscarCobrancaPorReferencia, lerCobranca, qrCodePix e cancelarCobranca', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const cob = await asaas.criarCobranca({ clienteId: cliente, forma: 'PIX', valorCentavos: 8990, vencimento: '2027-01-13', descricao: 'Consultório', referencia: 'cob-ref', parcelas: 1 });

    expect(await asaas.buscarCobrancaPorReferencia('cob-ref')).toMatchObject({ id: cob.id, referencia: 'cob-ref' });
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'GET', caminho: '/payments', consulta: { externalReference: 'cob-ref' } });
    expect(await asaas.buscarCobrancaPorReferencia('nao-existe')).toBeNull();

    expect(await asaas.lerCobranca(cob.id)).toMatchObject({ id: cob.id, valorCentavos: 8990, forma: 'PIX' });
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'GET', caminho: `/payments/${cob.id}` });

    const qr = await asaas.qrCodePix(cob.id);
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'GET', caminho: `/payments/${cob.id}/pixQrCode` });
    expect(qr.imagemBase64.length).toBeGreaterThan(0);
    expect(qr.copiaECola.length).toBeGreaterThan(0);
    expect(qr.expiraEm).toMatch(/^\d{4}-\d{2}-\d{2}/);

    await asaas.cancelarCobranca(cob.id);
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'DELETE', caminho: `/payments/${cob.id}` });
    expect(await asaas.lerCobranca(cob.id)).toMatchObject({ excluida: true });
  });

  it('pagamento: pagaEm = confirmedDate ?? paymentDate; vencer e estornar mudam o status', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const pix = await asaas.criarCobranca({ clienteId: cliente, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'x', referencia: 'a', parcelas: 1 });
    const boleto = await asaas.criarCobranca({ clienteId: cliente, forma: 'BOLETO', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'x', referencia: 'b', parcelas: 1 });
    sim.pagar(pix.id, '2027-01-12');
    expect(await asaas.lerCobranca(pix.id)).toMatchObject({ status: 'RECEIVED', pagaEm: '2027-01-12' });
    sim.vencer(boleto.id);
    expect((await asaas.lerCobranca(boleto.id)).status).toBe('OVERDUE');
    sim.estornar(pix.id);
    expect((await asaas.lerCobranca(pix.id)).status).toBe('REFUNDED');
  });

  it('assinatura: POST /subscriptions mensal no cartão, PUT com updatePendingPayments e DELETE', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const a = await asaas.criarAssinatura({ clienteId: cliente, valorCentavos: 4990, proximoVencimento: '2027-01-10', descricao: 'Essencial mensal', referencia: 'tenant-1' });
    expect(a.id).toMatch(/^sub_/);
    expect(sim.chamadas.at(-1)).toMatchObject({
      metodo: 'POST',
      caminho: '/subscriptions',
      corpo: { customer: cliente, billingType: 'CREDIT_CARD', cycle: 'MONTHLY', value: 49.9, nextDueDate: '2027-01-10', description: 'Essencial mensal', externalReference: 'tenant-1' },
    });

    await asaas.atualizarAssinatura(a.id, { valorCentavos: 8990 });
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'PUT', caminho: `/subscriptions/${a.id}`, corpo: { value: 89.9, updatePendingPayments: true } });
    expect((sim.chamadas.at(-1)!.corpo as Record<string, unknown>).nextDueDate).toBeUndefined();
    const [pendente] = await asaas.cobrancasDaAssinatura(a.id);
    expect(pendente).toMatchObject({ valorCentavos: 8990, assinaturaId: a.id });
    await asaas.atualizarAssinatura(a.id, { proximoVencimento: '2027-02-15' });
    expect(sim.chamadas.at(-1)!.corpo).toEqual({ nextDueDate: '2027-02-15', updatePendingPayments: true });

    await asaas.cancelarAssinatura(a.id);
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'DELETE', caminho: `/subscriptions/${a.id}` });
    expect(sim.assinatura(a.id)?.deleted).toBe(true);
  });

  it('(rev. 1) no simulador, a assinatura criada em 10/01 tem em 01/02 as cobranças de 10/01, 10/02 e 10/03 (40 dias antes), e o cartão é debitado no vencimento', async () => {
    const { sim, asaas } = montar();
    sim.avancarDia('2027-01-10');
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const a = await asaas.criarAssinatura({ clienteId: cliente, valorCentavos: 4990, proximoVencimento: '2027-01-10', descricao: 'Essencial mensal', referencia: 'tenant-1' });
    sim.avancarDia('2027-02-01');
    const lista = await asaas.cobrancasDaAssinatura(a.id);
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'GET', caminho: `/subscriptions/${a.id}/payments` });
    expect(lista.map((c) => c.vencimento)).toEqual(['2027-01-10', '2027-02-10', '2027-03-10']);
    expect(new Set(lista.map((c) => c.id)).size).toBe(3);
    expect(lista.every((c) => c.assinaturaId === a.id && c.forma === 'CREDIT_CARD')).toBe(true);
    // a primeira fatura espera o cartão (Decisão 2): sem ele, vence; paga na fatura, o cartão fica guardado
    expect(lista[0].status).toBe('OVERDUE');
    sim.pagar(lista[0].id, '2027-02-01');
    sim.avancarDia('2027-02-10');
    const depois = await asaas.cobrancasDaAssinatura(a.id);
    expect(depois.map((c) => c.status)).toEqual(['CONFIRMED', 'CONFIRMED', 'PENDING']);
    expect(depois[1].pagaEm).toBe('2027-02-10');
  });

  it('nota fiscal: POST /invoices com observations, effectiveDate e taxes (rev. 16) e GET /invoices?payment=', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const cob = await asaas.criarCobranca({ clienteId: cliente, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'x', referencia: 'a', parcelas: 1 });
    sim.pagar(cob.id, '2027-01-12');
    const nota = await asaas.agendarNota({ pagamentoId: cob.id, valorCentavos: 4990, descricao: 'Assinatura NutriDeby Essencial', data: '2027-01-12', servico: { id: null, codigo: '1.03', nome: 'Licenciamento de software' }, aliquotaIss: 2 });
    expect(sim.chamadas.at(-1)).toMatchObject({
      metodo: 'POST',
      caminho: '/invoices',
      corpo: {
        payment: cob.id,
        serviceDescription: 'Assinatura NutriDeby Essencial',
        observations: 'Assinatura NutriDeby Essencial',
        value: 49.9,
        deductions: 0,
        effectiveDate: '2027-01-12',
        municipalServiceCode: '1.03',
        municipalServiceName: 'Licenciamento de software',
        taxes: { retainIss: false, iss: 2, cofins: 0, csll: 0, inss: 0, ir: 0, pis: 0 },
      },
    });
    expect(sim.chamadas.at(-1)!.corpo).not.toHaveProperty('municipalServiceId');
    expect(nota).toMatchObject({ status: 'SCHEDULED', pagamentoId: cob.id, clienteId: cliente, pdfUrl: null });
    expect(nota.id).toMatch(/^inv_/);
    expect(await asaas.notasDoPagamento(cob.id)).toEqual([nota]);
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'GET', caminho: '/invoices', consulta: { payment: cob.id } });
  });

  it('confirmarNoSandbox: POST /sandbox/payment/{id}/confirm; em produção lança antes de chamar', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const cob = await asaas.criarCobranca({ clienteId: cliente, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'x', referencia: 'a', parcelas: 1 });
    await asaas.confirmarNoSandbox(cob.id);
    expect(sim.chamadas.at(-1)).toMatchObject({ metodo: 'POST', caminho: `/sandbox/payment/${cob.id}/confirm` });
    expect((await asaas.lerCobranca(cob.id)).status).toBe('RECEIVED');

    const antes = sim.chamadas.length;
    const prod = criarClienteAsaas({ ...sim.config, ambiente: 'producao' }, { fetchImpl: sim.fetch });
    await expect(prod.confirmarNoSandbox(cob.id)).rejects.toThrow(/só no sandbox/);
    expect(sim.chamadas).toHaveLength(antes);
  });

  it('401 → nao_autorizado (chave errada), sem a chave no erro nem no log', async () => {
    const sim = criarSimuladorAsaas();
    const log = espiao();
    const errada = '$aact_hmlg_chave-errada-inventada-para-o-teste';
    const asaas = criarClienteAsaas({ ...sim.config, apiKey: errada }, { fetchImpl: sim.fetch, logger: log });
    const e = await erroDe(asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' }));
    expect(e).toMatchObject({ tipo: 'nao_autorizado', status: 401, codigos: [] });
    expect(e.message).toBe('Asaas: criarCliente nao_autorizado');
    semSegredos(log.tudo() + JSON.stringify(e) + e.message + String(e.stack), errada);
    expect(log.tudo()).toContain('nao_autorizado');
  });

  it('400 com errors[].code → recusado com os códigos; a descrição (que repete o CPF) não vai ao log', async () => {
    const { sim, log, asaas } = montar();
    sim.falharProxima('recusado', { codigo: 'invalid_value' });
    const e = await erroDe(asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' }));
    expect(e).toMatchObject({ tipo: 'recusado', status: 400, codigos: ['invalid_value'] });
    // o simulador também confere o documento, como o Asaas: a descrição traz o valor enviado
    const e2 = await erroDe(asaas.criarCliente({ nome: NOME, cpfCnpj: '123', email: EMAIL, referencia: 't' }));
    expect(e2).toMatchObject({ tipo: 'recusado', codigos: ['invalid_cpfCnpj'] });
    const tudo = log.tudo() + JSON.stringify([e, e2]) + e.message + e2.message;
    semSegredos(tudo, sim.config.apiKey);
    expect(tudo).not.toContain('123');
    expect(log.tudo()).toContain('invalid_cpfCnpj');
  });

  it('404 → nao_encontrado; 5xx e falha de rede → indisponivel', async () => {
    const { sim, asaas } = montar();
    expect(await erroDe(asaas.lerCobranca('pay_nao_existe'))).toMatchObject({ tipo: 'nao_encontrado', status: 404 });
    sim.falharProxima('indisponivel');
    expect(await erroDe(asaas.lerCobranca('pay_x'))).toMatchObject({ tipo: 'indisponivel', status: 503 });
    const semRede = criarClienteAsaas(sim.config, {
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
      logger: espiao(),
    });
    expect(await erroDe(semRede.lerCobranca('pay_x'))).toMatchObject({ tipo: 'indisponivel', status: null });
  });

  it('prazo estourado numa criação → tempo_esgotado, e não há segunda chamada', async () => {
    const { sim, log, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const antes = sim.chamadas.length;
    sim.falharProxima('tempo_esgotado');
    const e = await erroDe(asaas.criarCobranca({ clienteId: cliente, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'x', referencia: 'cob-t', parcelas: 1 }));
    expect(e).toMatchObject({ tipo: 'tempo_esgotado', status: null });
    expect(sim.chamadas).toHaveLength(antes + 1);
    // `processar`: o Asaas criou mas a resposta não chegou — a referência acha a cobrança depois (Task 6)
    sim.falharProxima('tempo_esgotado', { processar: true });
    await erroDe(asaas.criarAssinatura({ clienteId: cliente, valorCentavos: 4990, proximoVencimento: '2027-01-13', descricao: 'x', referencia: 'sub-t' }));
    expect(sim.chamadas).toHaveLength(antes + 2);
    expect(sim.assinaturas()).toHaveLength(1);
    semSegredos(log.tudo(), sim.config.apiKey);
  });

  it('prazos: 60 s nas criações e 15 s nas leituras, sempre com um signal', async () => {
    expect(PRAZO_DA_CRIACAO_MS).toBe(60_000);
    expect(PRAZO_DA_LEITURA_MS).toBe(15_000);
    const { sim, asaas } = montar();
    await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    await asaas.buscarCobrancaPorReferencia('x');
    expect(sim.chamadas.every((c) => c.comPrazo)).toBe(true);
  });

  it('listas paginadas: junta as páginas de 100', async () => {
    const { sim, asaas } = montar();
    sim.avancarDia('2027-01-10');
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const a = await asaas.criarAssinatura({ clienteId: cliente, valorCentavos: 4990, proximoVencimento: '2027-01-10', descricao: 'x', referencia: 'r' });
    // cartão guardado e 12 anos depois: 140+ cobranças da assinatura
    sim.pagar((await asaas.cobrancasDaAssinatura(a.id))[0].id, '2027-01-10');
    sim.avancarDia('2038-12-31');
    const antes = sim.chamadas.length;
    const todas = await asaas.cobrancasDaAssinatura(a.id);
    expect(todas.length).toBeGreaterThan(100);
    expect(new Set(todas.map((c) => c.id)).size).toBe(todas.length);
    expect(sim.chamadas.slice(antes).map((c) => c.consulta.offset)).toEqual(['0', '100']);
  });

  it('o evento do webhook traz o payment igual ao do GET', async () => {
    const { sim, asaas } = montar();
    const { id: cliente } = await asaas.criarCliente({ nome: NOME, cpfCnpj: CPF, email: EMAIL, referencia: 't' });
    const cob = await asaas.criarCobranca({ clienteId: cliente, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-01-13', descricao: 'x', referencia: 'a', parcelas: 1 });
    sim.pagar(cob.id, '2027-01-12');
    const ev = sim.evento('PAYMENT_RECEIVED', cob.id);
    const corpo = JSON.parse(ev.corpo) as { id: string; event: string; dateCreated: string; payment: unknown };
    expect(corpo).toMatchObject({ id: ev.id, event: 'PAYMENT_RECEIVED' });
    expect(corpo.dateCreated).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(corpo.payment).toEqual(sim.cobranca(cob.id));
    expect(sim.evento('PAYMENT_RECEIVED', cob.id).id).not.toBe(ev.id);
  });
});
