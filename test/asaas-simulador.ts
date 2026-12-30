import { URL_DO_ASAAS, type AmbienteAsaas, type ConfigAsaas } from '../src/modules/cobranca/asaas/config';
import { ANTECEDENCIA_DA_ASSINATURA_ASAAS_DIAS } from '../src/modules/cobranca/regras/periodo';

/**
 * Entrega 3 (E3-01): o Asaas em memória, para o Vitest e para o servidor falso do E2E (`e2e/asaas-falso.ts`). O CI não tem
 * internet nem chave: todo teste fala com isto, pelo `fetch` que ele devolve (passado ao `criarClienteAsaas`). Ele confere o
 * `access_token` e o prefixo da URL, implementa as rotas que o cliente usa e guarda cada chamada em `chamadas`. Nenhum dado
 * real: ids, links e QR são inventados.
 *
 * O que o simulador imita (e o que fica a confirmar no sandbox, Task 11):
 * - cobrança à vista: `PENDING` → `RECEIVED` (PIX e boleto) ou `CONFIRMED` (cartão) em `pagar`; `OVERDUE` em `vencer` ou
 *   quando `avancarDia` passa do vencimento; `REFUNDED` em `estornar`; `DELETE` marca `deleted` (o GET ainda a devolve);
 * - **(rev. 9)** parcelado: N cobranças de ids próprios com o mesmo `installment`; no cartão, pagar uma confirma todas (Decisão 3);
 * - **(rev. 1)** assinatura mensal no cartão: a primeira cobrança nasce na criação; `avancarDia(hoje)` cria as de vencimento até
 *   `hoje + 40` dias (FAQ de assinaturas do Asaas) e, depois de a cliente pagar uma fatura (o cartão fica guardado), debita o
 *   cartão no vencimento; sem cartão, a cobrança vence. O `DELETE` da assinatura apaga as pendentes dela (a confirmar no sandbox);
 * - nota fiscal: `POST /invoices` agenda (`SCHEDULED`), com `observations`, `effectiveDate` e `taxes` obrigatórios.
 */


export const CHAVE_DO_SIMULADOR = '$aact_hmlg_simulador-do-nutrideby-sem-valor-real';

export type ChamadaAsaas = {
  metodo: string;
  caminho: string;
  consulta: Record<string, string>;
  corpo: unknown;
  cabecalhos: Record<string, string>;
  comPrazo: boolean;
};

export type FalhaSimulada = 'tempo_esgotado' | 'indisponivel' | 'recusado';

type Json = Record<string, unknown>;
type Cobranca = Json & { id: string; status: string; dueDate: string; billingType: string; customer: string; deleted: boolean };
type Assinatura = Json & { id: string; customer: string; value: number; deleted: boolean };
type Interno = { ancora: string; geradas: number; cartao: boolean };

export type SimuladorAsaas = {
  /** A configuração que o simulador aceita (sandbox, chave inventada). */
  config: ConfigAsaas;
  fetch: typeof fetch;
  chamadas: ChamadaAsaas[];
  /** O dia de hoje do simulador (`AAAA-MM-DD`), definido por `avancarDia`; `null` até lá. */
  hoje(): string | null;
  pagar(id: string, quando?: string): void;
  vencer(id: string): void;
  estornar(id: string, quando?: string): void;
  avancarDia(hoje: string): void;
  /** A próxima chamada falha. `processar`: o tempo esgota depois de o Asaas ter feito a operação. */
  falharProxima(tipo: FalhaSimulada, opcoes?: { processar?: boolean; codigo?: string }): void;
  /** O corpo do webhook: `{ id, event, dateCreated, payment | invoice }`, com o `payment` igual ao do GET. */
  evento(tipo: string, recursoId: string): { id: string; corpo: string };
  cobranca(id: string): Json | undefined;
  cobrancas(): Json[];
  assinatura(id: string): Json | undefined;
  assinaturas(): Json[];
  notas(): Json[];
  clientes(): { id: string; externalReference: string | null }[];
};

// --- datas AAAA-MM-DD (sem hora; lidas como datas de Brasília) ---
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const paraData = (d: Date) => d.toISOString().slice(0, 10);
const somarDias = (data: string, dias: number) => {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return paraData(d);
};
/** Mesmo dia `meses` depois; no mês curto, o último dia (31/01 + 1 mês = 28/02). */
const somarMeses = (data: string, meses: number) => {
  const [a, m, d] = data.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return paraData(alvo);
};
const hojeEmBrasilia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const ABERTAS = new Set(['PENDING', 'OVERDUE']);
const PAGAS = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);
const FORMAS = new Set(['BOLETO', 'PIX', 'CREDIT_CARD', 'UNDEFINED']);

export function criarSimuladorAsaas(opcoes: { baseUrl?: string; apiKey?: string; ambiente?: AmbienteAsaas } = {}): SimuladorAsaas {
  const ambiente = opcoes.ambiente ?? 'sandbox';
  const config: ConfigAsaas = { ambiente, apiKey: opcoes.apiKey ?? CHAVE_DO_SIMULADOR, baseUrl: (opcoes.baseUrl ?? URL_DO_ASAAS[ambiente]).replace(/\/+$/, '') };
  const chamadas: ChamadaAsaas[] = [];
  const clientes = new Map<string, Json & { id: string }>();
  const cobrancas = new Map<string, Cobranca>();
  const assinaturas = new Map<string, Assinatura>();
  const internos = new Map<string, Interno>();
  const notas = new Map<string, Json & { id: string }>();
  const falhas: { tipo: FalhaSimulada; processar: boolean; codigo: string }[] = [];
  let hoje: string | null = null;
  let seq = 0;
  // (Task 4) uma marca por simulador: dois simuladores no mesmo banco de teste não repetem ids (cliente único por ambiente,
  // UNIQUE (ambiente, asaas_id) das cobranças)
  const marca = Math.random().toString(36).slice(2, 8);
  const novoId = (prefixo: string) => `${prefixo}_sim${marca}${String(++seq).padStart(8, '0')}`;
  const dia = () => hoje ?? hojeEmBrasilia();
  const copia = <T>(o: T): T => structuredClone(o);

  // --- respostas ---
  const json = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
  const recusa = (status: number, codigo: string, descricao: string) => json(status, { errors: [{ code: codigo, description: descricao }] });
  const listaDe = (itens: unknown[], consulta: Record<string, string>) => {
    const limit = Math.min(Number(consulta.limit ?? 10) || 10, 100);
    const offset = Number(consulta.offset ?? 0) || 0;
    const data = itens.slice(offset, offset + limit);
    return json(200, { object: 'list', hasMore: offset + data.length < itens.length, totalCount: itens.length, limit, offset, data });
  };
  const porVencimento = (a: Cobranca, b: Cobranca) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.id < b.id ? -1 : 1);

  function novaCobranca(c: { customer: string; billingType: string; valorCentavos: number; dueDate: string; description: unknown; externalReference: unknown; installment?: string; installmentNumber?: number; subscription?: string }): Cobranca {
    const id = novoId('pay');
    const p: Cobranca = {
      object: 'payment',
      id,
      dateCreated: dia(),
      customer: c.customer,
      subscription: c.subscription ?? null,
      installment: c.installment ?? null,
      installmentNumber: c.installmentNumber ?? null,
      value: c.valorCentavos / 100,
      netValue: c.valorCentavos / 100,
      description: typeof c.description === 'string' ? c.description : null,
      billingType: c.billingType,
      status: 'PENDING',
      dueDate: c.dueDate,
      originalDueDate: c.dueDate,
      paymentDate: null,
      clientPaymentDate: null,
      confirmedDate: null,
      refundedDate: null,
      invoiceUrl: `https://asaas.simulador.test/i/${id}`,
      bankSlipUrl: c.billingType === 'BOLETO' ? `https://asaas.simulador.test/b/pdf/${id}` : null,
      externalReference: typeof c.externalReference === 'string' ? c.externalReference : null,
      deleted: false,
    };
    cobrancas.set(id, p);
    return p;
  }

  /** As cobranças da assinatura com vencimento até `limite`; sem limite, só a primeira (nasce na criação, como no Asaas). */
  function gerarDaAssinatura(a: Assinatura, limite: string | null) {
    const i = internos.get(a.id)!;
    const gerar = () => {
      const venc = somarMeses(i.ancora, i.geradas);
      novaCobranca({ customer: a.customer, billingType: 'CREDIT_CARD', valorCentavos: Math.round(a.value * 100), dueDate: venc, description: a.description, externalReference: a.externalReference, subscription: a.id });
      i.geradas++;
      a.nextDueDate = somarMeses(i.ancora, i.geradas);
    };
    if (limite === null) {
      if (i.geradas === 0) gerar();
      return;
    }
    while (somarMeses(i.ancora, i.geradas) <= limite) gerar();
  }

  function pagarCobranca(p: Cobranca, quando: string) {
    if (p.deleted || !ABERTAS.has(p.status)) throw new Error(`simulador do Asaas: ${p.id} não está aberta (${p.status})`);
    if (p.billingType === 'CREDIT_CARD') {
      // Decisão 3: o cartão aprova o parcelamento inteiro de uma vez (a confirmar no sandbox)
      const doMesmo = p.installment ? [...cobrancas.values()].filter((c) => c.installment === p.installment && !c.deleted && ABERTAS.has(c.status)) : [p];
      for (const c of doMesmo) Object.assign(c, { status: 'CONFIRMED', confirmedDate: quando, clientPaymentDate: quando });
      if (typeof p.subscription === 'string') internos.get(p.subscription)!.cartao = true;
    } else {
      Object.assign(p, { status: 'RECEIVED', paymentDate: quando, clientPaymentDate: quando, confirmedDate: quando });
    }
  }

  const cobrancaOuErro = (id: string) => {
    const p = cobrancas.get(id);
    if (!p) throw new Error(`simulador do Asaas: cobrança ${id} não existe`);
    return p;
  };

  // --- as rotas ---
  function rotear(metodo: string, caminho: string, consulta: Record<string, string>, corpo: Json): Response {
    let m: RegExpExecArray | null;

    if (caminho === '/customers' && metodo === 'POST') {
      const doc = typeof corpo.cpfCnpj === 'string' ? corpo.cpfCnpj : '';
      // como o Asaas, a descrição repete o valor recebido: o cliente nunca a lê
      if (!/^(\d{11}|\d{14})$/.test(doc)) return recusa(400, 'invalid_cpfCnpj', `O CPF/CNPJ ${doc} informado é inválido.`);
      if (typeof corpo.name !== 'string' || !corpo.name) return recusa(400, 'invalid_name', 'O nome do cliente é obrigatório.');
      const id = novoId('cus');
      const c = { object: 'customer', id, name: corpo.name, cpfCnpj: doc, email: corpo.email ?? null, externalReference: corpo.externalReference ?? null, notificationDisabled: corpo.notificationDisabled === true, deleted: false };
      clientes.set(id, c);
      return json(200, c);
    }

    if (caminho === '/payments' && metodo === 'POST') {
      const customer = String(corpo.customer ?? '');
      if (!clientes.has(customer)) return recusa(400, 'invalid_customer', 'Cliente inexistente.');
      const forma = String(corpo.billingType ?? '');
      if (!FORMAS.has(forma)) return recusa(400, 'invalid_billingType', 'Forma de pagamento inválida.');
      const dueDate = String(corpo.dueDate ?? '');
      if (!DATA.test(dueDate)) return recusa(400, 'invalid_dueDate', 'Data de vencimento inválida.');
      if ('installmentValue' in corpo) return recusa(400, 'invalid_installmentValue', 'O simulador só aceita totalValue.');
      const parcelas = Number(corpo.installmentCount ?? 1);
      if (parcelas >= 2) {
        const total = Math.round(Number(corpo.totalValue) * 100);
        if (!Number.isInteger(parcelas) || !(total > 0)) return recusa(400, 'invalid_value', 'Valor inválido.');
        const installment = novoId('ins');
        const base = Math.floor(total / parcelas);
        let primeira: Cobranca | null = null;
        for (let k = 0; k < parcelas; k++) {
          const valor = k === parcelas - 1 ? total - base * (parcelas - 1) : base;
          const p = novaCobranca({ customer, billingType: forma, valorCentavos: valor, dueDate: somarMeses(dueDate, k), description: corpo.description, externalReference: corpo.externalReference, installment, installmentNumber: k + 1 });
          primeira ??= p;
        }
        return json(200, primeira);
      }
      const valor = Math.round(Number(corpo.value) * 100);
      if (!(valor > 0)) return recusa(400, 'invalid_value', 'Valor inválido.');
      return json(200, novaCobranca({ customer, billingType: forma, valorCentavos: valor, dueDate, description: corpo.description, externalReference: corpo.externalReference }));
    }

    if (caminho === '/payments' && metodo === 'GET') {
      const itens = [...cobrancas.values()]
        .filter((p) => (consulta.externalReference === undefined || p.externalReference === consulta.externalReference) && (consulta.customer === undefined || p.customer === consulta.customer))
        .sort(porVencimento);
      return listaDe(itens, consulta);
    }

    if ((m = /^\/payments\/([^/]+)\/pixQrCode$/.exec(caminho)) && metodo === 'GET') {
      const p = cobrancas.get(m[1]);
      if (!p || p.deleted) return recusa(404, 'not_found', 'Cobrança não encontrada.');
      if (p.billingType === 'CREDIT_CARD') return recusa(400, 'invalid_billingType', 'Cobrança sem PIX.');
      return json(200, { encodedImage: Buffer.from(`qr-simulador-${p.id}`).toString('base64'), payload: `00020101021226SIMULADOR${p.id}`, expirationDate: `${somarDias(p.dueDate, 1)} 23:59:59` });
    }

    if ((m = /^\/payments\/([^/]+)$/.exec(caminho))) {
      const p = cobrancas.get(m[1]);
      if (metodo === 'GET') return p ? json(200, p) : recusa(404, 'not_found', 'Cobrança não encontrada.');
      if (metodo === 'DELETE') {
        if (!p || p.deleted) return recusa(404, 'not_found', 'Cobrança não encontrada.');
        if (!ABERTAS.has(p.status)) return recusa(400, 'invalid_action', 'Só a cobrança aberta pode ser removida.');
        p.deleted = true;
        return json(200, { deleted: true, id: p.id });
      }
    }

    if ((m = /^\/sandbox\/payment\/([^/]+)\/confirm$/.exec(caminho)) && metodo === 'POST') {
      const p = cobrancas.get(m[1]);
      if (ambiente !== 'sandbox' || !p || p.deleted) return recusa(404, 'not_found', 'Cobrança não encontrada.');
      if (!ABERTAS.has(p.status)) return recusa(400, 'invalid_action', 'Cobrança não está aberta.');
      pagarCobranca(p, dia());
      return json(200, p);
    }

    if ((m = /^\/installments\/([^/]+)\/payments$/.exec(caminho)) && metodo === 'GET') {
      const itens = [...cobrancas.values()].filter((p) => p.installment === m![1]).sort(porVencimento);
      return itens.length ? listaDe(itens, consulta) : recusa(404, 'not_found', 'Parcelamento não encontrado.');
    }

    if (caminho === '/subscriptions' && metodo === 'POST') {
      const customer = String(corpo.customer ?? '');
      if (!clientes.has(customer)) return recusa(400, 'invalid_customer', 'Cliente inexistente.');
      const nextDueDate = String(corpo.nextDueDate ?? '');
      if (!DATA.test(nextDueDate)) return recusa(400, 'invalid_nextDueDate', 'Data inválida.');
      if (corpo.cycle !== 'MONTHLY' || corpo.billingType !== 'CREDIT_CARD') return recusa(400, 'invalid_cycle', 'O simulador só faz assinatura mensal no cartão.');
      if ('installmentCount' in corpo) return recusa(400, 'invalid_installmentCount', 'Assinatura não aceita parcelas.');
      const valor = Math.round(Number(corpo.value) * 100);
      if (!(valor > 0)) return recusa(400, 'invalid_value', 'Valor inválido.');
      const id = novoId('sub');
      const a: Assinatura = { object: 'subscription', id, dateCreated: dia(), customer, billingType: 'CREDIT_CARD', cycle: 'MONTHLY', value: valor / 100, nextDueDate, description: corpo.description ?? null, externalReference: corpo.externalReference ?? null, status: 'ACTIVE', deleted: false };
      assinaturas.set(id, a);
      internos.set(id, { ancora: nextDueDate, geradas: 0, cartao: false });
      gerarDaAssinatura(a, null);
      if (hoje) gerarDaAssinatura(a, somarDias(hoje, ANTECEDENCIA_DA_ASSINATURA_ASAAS_DIAS));
      return json(200, a);
    }

    if ((m = /^\/subscriptions\/([^/]+)\/payments$/.exec(caminho)) && metodo === 'GET') {
      if (!assinaturas.has(m[1])) return recusa(404, 'not_found', 'Assinatura não encontrada.');
      return listaDe([...cobrancas.values()].filter((p) => p.subscription === m![1]).sort(porVencimento), consulta);
    }

    if ((m = /^\/subscriptions\/([^/]+)$/.exec(caminho))) {
      const a = assinaturas.get(m[1]);
      if (!a || a.deleted) return recusa(404, 'not_found', 'Assinatura não encontrada.');
      if (metodo === 'GET') return json(200, a);
      if (metodo === 'PUT') {
        if (corpo.value !== undefined) {
          const valor = Math.round(Number(corpo.value) * 100);
          if (!(valor > 0)) return recusa(400, 'invalid_value', 'Valor inválido.');
          a.value = valor / 100;
          if (corpo.updatePendingPayments === true) {
            for (const p of cobrancas.values()) if (p.subscription === a.id && !p.deleted && p.status === 'PENDING') Object.assign(p, { value: a.value, netValue: a.value });
          }
        }
        if (corpo.nextDueDate !== undefined) {
          if (!DATA.test(String(corpo.nextDueDate))) return recusa(400, 'invalid_nextDueDate', 'Data inválida.');
          internos.set(a.id, { ...internos.get(a.id)!, ancora: String(corpo.nextDueDate), geradas: 0 });
          a.nextDueDate = corpo.nextDueDate;
        }
        return json(200, a);
      }
      if (metodo === 'DELETE') {
        Object.assign(a, { deleted: true, status: 'INACTIVE' });
        // (rev. 2) as pendentes dela somem junto (a confirmar no sandbox)
        for (const p of cobrancas.values()) if (p.subscription === a.id && ABERTAS.has(p.status)) p.deleted = true;
        return json(200, { deleted: true, id: a.id });
      }
    }

    if (caminho === '/invoices' && metodo === 'POST') {
      const p = cobrancas.get(String(corpo.payment ?? ''));
      if (!p) return recusa(400, 'invalid_payment', 'Cobrança inexistente.');
      for (const campo of ['serviceDescription', 'observations', 'effectiveDate', 'municipalServiceName'] as const) {
        if (typeof corpo[campo] !== 'string' || !corpo[campo]) return recusa(400, `invalid_${campo}`, `O campo ${campo} é obrigatório.`);
      }
      if (!corpo.municipalServiceId && !corpo.municipalServiceCode) return recusa(400, 'invalid_municipalService', 'Informe o serviço municipal.');
      if (typeof corpo.taxes !== 'object' || corpo.taxes === null || typeof (corpo.taxes as Json).iss !== 'number') return recusa(400, 'invalid_taxes', 'Impostos obrigatórios.');
      const id = novoId('inv');
      const n = { object: 'invoice', id, status: 'SCHEDULED', customer: p.customer, payment: p.id, value: corpo.value, serviceDescription: corpo.serviceDescription, observations: corpo.observations, effectiveDate: corpo.effectiveDate, pdfUrl: null, xmlUrl: null, deleted: false };
      notas.set(id, n);
      return json(200, n);
    }

    if (caminho === '/invoices' && metodo === 'GET') {
      return listaDe([...notas.values()].filter((n) => consulta.payment === undefined || n.payment === consulta.payment), consulta);
    }

    return recusa(404, 'not_found', 'Rota desconhecida no simulador.');
  }

  const fetchDoSimulador: typeof fetch = async (entrada, init) => {
    const href = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    if (!href.startsWith(`${config.baseUrl}/`)) throw new TypeError('simulador do Asaas: URL fora da API do Asaas');
    const url = new URL(href);
    const metodo = (init?.method ?? 'GET').toUpperCase();
    const caminho = url.pathname.slice(new URL(config.baseUrl).pathname.replace(/\/+$/, '').length);
    const consulta = Object.fromEntries(url.searchParams);
    const bruto = typeof init?.body === 'string' ? init.body : '';
    const corpo = bruto ? (JSON.parse(bruto) as Json) : {};
    const cabecalhos = Object.fromEntries(new Headers(init?.headers).entries());
    chamadas.push({ metodo, caminho, consulta, corpo: bruto ? copia(corpo) : undefined, cabecalhos, comPrazo: init?.signal instanceof AbortSignal });

    const falha = falhas.shift();
    if (falha?.tipo === 'indisponivel') return new Response(null, { status: 503 });
    if (falha?.tipo === 'recusado') return recusa(400, falha.codigo, 'simulador recusou a chamada');
    const tempoEsgotado = () => new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    if (falha?.tipo === 'tempo_esgotado' && !falha.processar) throw tempoEsgotado();

    if (cabecalhos['access_token'] !== config.apiKey) return recusa(401, 'invalid_access_token', 'Chave de API inválida.');
    const resposta = rotear(metodo, caminho, consulta, corpo);
    if (falha?.tipo === 'tempo_esgotado') throw tempoEsgotado();
    return resposta;
  };

  return {
    config,
    fetch: fetchDoSimulador,
    chamadas,
    hoje: () => hoje,
    pagar(id, quando) {
      pagarCobranca(cobrancaOuErro(id), quando ?? dia());
    },
    vencer(id) {
      const p = cobrancaOuErro(id);
      if (p.status !== 'PENDING') throw new Error(`simulador do Asaas: ${id} não está pendente (${p.status})`);
      p.status = 'OVERDUE';
    },
    estornar(id, quando) {
      const p = cobrancaOuErro(id);
      if (!PAGAS.has(p.status)) throw new Error(`simulador do Asaas: ${id} não está paga (${p.status})`);
      Object.assign(p, { status: 'REFUNDED', refundedDate: quando ?? dia() });
    },
    avancarDia(novo) {
      if (!DATA.test(novo)) throw new Error('simulador do Asaas: avancarDia espera AAAA-MM-DD');
      if (hoje && novo < hoje) throw new Error('simulador do Asaas: o dia só avança');
      hoje = novo;
      for (const a of assinaturas.values()) if (!a.deleted) gerarDaAssinatura(a, somarDias(novo, ANTECEDENCIA_DA_ASSINATURA_ASAAS_DIAS));
      for (const p of cobrancas.values()) {
        if (p.deleted || !ABERTAS.has(p.status) || p.dueDate > novo) continue;
        const sub = typeof p.subscription === 'string' ? internos.get(p.subscription) : undefined;
        // o cartão guardado é debitado no vencimento; sem ele (ou fora da assinatura), a cobrança vence
        if (sub?.cartao && p.status === 'PENDING') Object.assign(p, { status: 'CONFIRMED', confirmedDate: p.dueDate, clientPaymentDate: p.dueDate });
        else if (p.status === 'PENDING' && p.dueDate < novo) p.status = 'OVERDUE';
      }
    },
    falharProxima(tipo, o = {}) {
      falhas.push({ tipo, processar: o.processar === true, codigo: o.codigo ?? 'invalid_value' });
    },
    evento(tipo, recursoId) {
      const id = `evt_${novoId('sim').slice(4)}`;
      const ehNota = tipo.startsWith('INVOICE_');
      const recurso = ehNota ? notas.get(recursoId) : cobrancas.get(recursoId);
      if (!recurso) throw new Error(`simulador do Asaas: ${recursoId} não existe`);
      const corpo = { id, event: tipo, dateCreated: `${dia()} 12:00:00`, [ehNota ? 'invoice' : 'payment']: copia(recurso) };
      return { id, corpo: JSON.stringify(corpo) };
    },
    cobranca: (id) => (cobrancas.has(id) ? copia(cobrancas.get(id)) : undefined),
    cobrancas: () => [...cobrancas.values()].sort(porVencimento).map(copia),
    assinatura: (id) => (assinaturas.has(id) ? copia(assinaturas.get(id)) : undefined),
    assinaturas: () => [...assinaturas.values()].map(copia),
    notas: () => [...notas.values()].map(copia),
    clientes: () => [...clientes.values()].map((c) => ({ id: c.id, externalReference: typeof c.externalReference === 'string' ? c.externalReference : null })),
  };
}
