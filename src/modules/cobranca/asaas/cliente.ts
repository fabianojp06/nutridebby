import { logger as loggerPadrao } from '@/lib/logger';
import type { ConfigAsaas } from './config';
import { paraCentavos, paraReais } from './valores';

/**
 * Entrega 3 (E3-01): o cliente fino da API v3 do Asaas, por `fetch` nativo (nenhum SDK). Único caminho do NutriDeby até o
 * Asaas; os testes usam o simulador (`test/asaas-simulador.ts`), nunca o Asaas de verdade.
 *
 * Segredos (spec §4, regra 3 do CLAUDE.md): a chave só vai no cabeçalho `access_token`. Nada daqui loga nem põe em erro a
 * chave, o CPF/CNPJ, o e-mail, o nome, a URL nem o corpo do Asaas (nem o `description` dos erros): só a operação, o tipo, o
 * status HTTP e os `errors[].code`.
 *
 * Prazos: 60 s nas criações (o Asaas recomenda pelo menos 60 s para não duplicar) e 15 s nas leituras. Uma criação que estoura
 * o prazo NUNCA é repetida aqui: ela pode ter sido feita, e quem chama a procura pela referência (`buscarCobrancaPorReferencia`).
 */

export const PRAZO_DA_CRIACAO_MS = 60_000;
export const PRAZO_DA_LEITURA_MS = 15_000;
/** O maior `limit` das listas do Asaas. */
const TAMANHO_DA_PAGINA = 100;
/** Rede contra laço sem fim numa lista que nunca acaba (100 páginas = 10 mil itens). */
const MAX_PAGINAS = 100;

export type TipoErroAsaas = 'tempo_esgotado' | 'nao_autorizado' | 'recusado' | 'nao_encontrado' | 'indisponivel';

export class ErroAsaas extends Error {
  override name = 'ErroAsaas';
  constructor(
    readonly operacao: string,
    readonly tipo: TipoErroAsaas,
    readonly status: number | null,
    readonly codigos: string[] = [],
  ) {
    super(`Asaas: ${operacao} ${tipo}`);
  }
}

export type FormaAsaas = 'BOLETO' | 'PIX' | 'CREDIT_CARD';

export type CobrancaAsaas = {
  id: string;
  status: string;
  valorCentavos: number;
  vencimento: string;
  forma: string;
  linkFatura: string | null;
  linkBoleto: string | null;
  parcelamentoId: string | null;
  assinaturaId: string | null;
  clienteId: string;
  referencia: string | null;
  excluida: boolean;
  pagaEm: string | null;
};

/** A nota fiscal de serviço (campos a confirmar no sandbox). */
export type NotaAsaas = { id: string; status: string; pdfUrl: string | null; pagamentoId: string | null; clienteId: string | null };

export type ClienteAsaas = {
  criarCliente(i: { nome: string; cpfCnpj: string; email: string; referencia: string }): Promise<{ id: string }>;
  criarCobranca(i: { clienteId: string; forma: FormaAsaas; valorCentavos: number; vencimento: string; descricao: string; referencia: string; parcelas: number }): Promise<CobrancaAsaas>;
  buscarCobrancaPorReferencia(referencia: string): Promise<CobrancaAsaas | null>;
  lerCobranca(id: string): Promise<CobrancaAsaas>;
  qrCodePix(id: string): Promise<{ imagemBase64: string; copiaECola: string; expiraEm: string }>;
  cancelarCobranca(id: string): Promise<void>;
  criarAssinatura(i: { clienteId: string; valorCentavos: number; proximoVencimento: string; descricao: string; referencia: string }): Promise<{ id: string }>;
  cobrancasDaAssinatura(id: string): Promise<CobrancaAsaas[]>;
  cobrancasDoParcelamento(id: string): Promise<CobrancaAsaas[]>;
  atualizarAssinatura(id: string, i: { valorCentavos?: number; proximoVencimento?: string }): Promise<void>;
  cancelarAssinatura(id: string): Promise<void>;
  agendarNota(i: {
    pagamentoId: string;
    valorCentavos: number;
    descricao: string;
    data: string;
    servico: { id: string | null; codigo: string | null; nome: string };
    aliquotaIss: number;
  }): Promise<NotaAsaas>;
  notasDoPagamento(pagamentoId: string): Promise<NotaAsaas[]>;
  confirmarNoSandbox(id: string): Promise<void>;
};

/** O pedaço do pino que o cliente usa (os testes passam um espião). */
export type LoggerDoAsaas = { warn: (obj: object, msg: string) => void; info: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void };

type Json = Record<string, unknown>;

const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Só códigos com cara de código (`invalid_value`); qualquer outra coisa não sai daqui. */
const CODIGO = /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/;
function codigosDe(corpo: unknown): string[] {
  const erros = (corpo as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(erros)) return [];
  return erros.map((e) => (e as { code?: unknown } | null)?.code).filter((c): c is string => typeof c === 'string' && CODIGO.test(c));
}

function tipoDoStatus(status: number): TipoErroAsaas {
  if (status === 401 || status === 403) return 'nao_autorizado';
  if (status === 404) return 'nao_encontrado';
  if (status === 429 || status >= 500) return 'indisponivel';
  return 'recusado';
}

/** O `AbortSignal.timeout` rejeita com um `DOMException` de nome `TimeoutError` (ou `AbortError`, conforme a versão). */
const ehTempoEsgotado = (e: unknown) => typeof e === 'object' && e !== null && ['TimeoutError', 'AbortError'].includes(String((e as { name?: unknown }).name));

export function criarClienteAsaas(cfg: ConfigAsaas, deps: { fetchImpl?: typeof fetch; logger?: LoggerDoAsaas } = {}): ClienteAsaas {
  const f = deps.fetchImpl ?? fetch;
  const log: LoggerDoAsaas = deps.logger ?? loggerPadrao;

  function falha(operacao: string, tipo: TipoErroAsaas, status: number | null, codigos: string[] = []): ErroAsaas {
    log.warn({ operacao, tipo, status, codigos }, 'asaas: falha');
    return new ErroAsaas(operacao, tipo, status, codigos);
  }

  /** Uma chamada, sem repetir. Devolve o JSON (ou `null` sem corpo); erro → `ErroAsaas`. */
  async function chamar(operacao: string, metodo: 'GET' | 'POST' | 'PUT' | 'DELETE', caminho: string, o: { corpo?: Json; consulta?: Record<string, string>; criacao?: boolean } = {}): Promise<unknown> {
    const url = new URL(`${cfg.baseUrl}${caminho}`);
    for (const [k, v] of Object.entries(o.consulta ?? {})) url.searchParams.set(k, v);
    let r: Response;
    try {
      r = await f(url, {
        method: metodo,
        headers: { access_token: cfg.apiKey, 'User-Agent': 'NutriDeby/1.0', 'Content-Type': 'application/json' },
        body: o.corpo === undefined ? undefined : JSON.stringify(o.corpo),
        signal: AbortSignal.timeout(o.criacao ? PRAZO_DA_CRIACAO_MS : PRAZO_DA_LEITURA_MS),
      });
    } catch (e) {
      throw falha(operacao, ehTempoEsgotado(e) ? 'tempo_esgotado' : 'indisponivel', null);
    }
    let corpo: unknown = null;
    try {
      const bruto = await r.text();
      corpo = bruto ? JSON.parse(bruto) : null;
    } catch (e) {
      if (ehTempoEsgotado(e)) throw falha(operacao, 'tempo_esgotado', r.status);
      if (r.ok) throw falha(operacao, 'indisponivel', r.status); // 2xx sem JSON: resposta que não sabemos ler
    }
    if (!r.ok) {
      const tipo = tipoDoStatus(r.status);
      throw falha(operacao, tipo, r.status, tipo === 'recusado' ? codigosDe(corpo) : []);
    }
    return corpo;
  }

  /** Lê um objeto do Asaas com `id`; sem ele, a resposta não é a esperada. */
  function objeto(operacao: string, corpo: unknown): Json & { id: string } {
    const j = corpo as Json | null;
    if (!j || typeof j !== 'object' || typeof j.id !== 'string' || !j.id) throw falha(operacao, 'indisponivel', 200);
    return j as Json & { id: string };
  }

  function cobranca(operacao: string, corpo: unknown): CobrancaAsaas {
    const p = objeto(operacao, corpo);
    if (typeof p.value !== 'number' || typeof p.dueDate !== 'string' || typeof p.customer !== 'string') throw falha(operacao, 'indisponivel', 200);
    return {
      id: p.id,
      status: String(p.status ?? ''),
      valorCentavos: paraCentavos(p.value),
      vencimento: p.dueDate,
      forma: String(p.billingType ?? ''),
      linkFatura: texto(p.invoiceUrl),
      linkBoleto: texto(p.bankSlipUrl),
      parcelamentoId: texto(p.installment),
      assinaturaId: texto(p.subscription),
      clienteId: p.customer,
      referencia: texto(p.externalReference),
      excluida: p.deleted === true,
      pagaEm: texto(p.confirmedDate) ?? texto(p.paymentDate),
    };
  }

  function nota(operacao: string, corpo: unknown): NotaAsaas {
    const n = objeto(operacao, corpo);
    return { id: n.id, status: String(n.status ?? ''), pdfUrl: texto(n.pdfUrl), pagamentoId: texto(n.payment), clienteId: texto(n.customer) };
  }

  /** Uma lista do Asaas inteira, em páginas de 100 (`data`, `hasMore`). */
  async function lista(operacao: string, caminho: string, consulta: Record<string, string> = {}): Promise<unknown[]> {
    const itens: unknown[] = [];
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      const corpo = (await chamar(operacao, 'GET', caminho, { consulta: { ...consulta, limit: String(TAMANHO_DA_PAGINA), offset: String(pagina * TAMANHO_DA_PAGINA) } })) as { data?: unknown; hasMore?: unknown } | null;
      if (!corpo || !Array.isArray(corpo.data)) throw falha(operacao, 'indisponivel', 200);
      itens.push(...corpo.data);
      if (corpo.hasMore !== true || corpo.data.length === 0) return itens;
    }
    throw falha(operacao, 'indisponivel', 200);
  }

  const id = (v: string) => encodeURIComponent(v);

  return {
    async criarCliente(i) {
      const corpo = await chamar('criarCliente', 'POST', '/customers', {
        criacao: true,
        corpo: { name: i.nome, cpfCnpj: i.cpfCnpj, email: i.email, externalReference: i.referencia, notificationDisabled: true },
      });
      return { id: objeto('criarCliente', corpo).id };
    },

    async criarCobranca(i) {
      if (!Number.isInteger(i.parcelas) || i.parcelas < 1) throw new Error('Asaas: criarCobranca com parcelas inválidas (um inteiro de 1 para cima)');
      // Parcelado: o total e o número de parcelas; nunca `installmentValue` (o Asaas dividiria um valor já arredondado)
      const valor = i.parcelas >= 2 ? { installmentCount: i.parcelas, totalValue: paraReais(i.valorCentavos) } : { value: paraReais(i.valorCentavos) };
      const corpo = await chamar('criarCobranca', 'POST', '/payments', {
        criacao: true,
        corpo: { customer: i.clienteId, billingType: i.forma, ...valor, dueDate: i.vencimento, description: i.descricao, externalReference: i.referencia },
      });
      return cobranca('criarCobranca', corpo);
    },

    async buscarCobrancaPorReferencia(referencia) {
      const corpo = (await chamar('buscarCobrancaPorReferencia', 'GET', '/payments', { consulta: { externalReference: referencia } })) as { data?: unknown } | null;
      if (!corpo || !Array.isArray(corpo.data)) throw falha('buscarCobrancaPorReferencia', 'indisponivel', 200);
      const achadas = corpo.data.map((p) => cobranca('buscarCobrancaPorReferencia', p));
      return achadas.find((c) => !c.excluida) ?? achadas[0] ?? null;
    },

    async lerCobranca(cobrancaId) {
      return cobranca('lerCobranca', await chamar('lerCobranca', 'GET', `/payments/${id(cobrancaId)}`));
    },

    async qrCodePix(cobrancaId) {
      const q = (await chamar('qrCodePix', 'GET', `/payments/${id(cobrancaId)}/pixQrCode`)) as Json | null;
      const imagemBase64 = texto(q?.encodedImage);
      const copiaECola = texto(q?.payload);
      const expiraEm = texto(q?.expirationDate);
      if (!imagemBase64 || !copiaECola || !expiraEm) throw falha('qrCodePix', 'indisponivel', 200);
      return { imagemBase64, copiaECola, expiraEm };
    },

    async cancelarCobranca(cobrancaId) {
      await chamar('cancelarCobranca', 'DELETE', `/payments/${id(cobrancaId)}`);
    },

    async criarAssinatura(i) {
      const corpo = await chamar('criarAssinatura', 'POST', '/subscriptions', {
        criacao: true,
        corpo: {
          customer: i.clienteId,
          billingType: 'CREDIT_CARD',
          cycle: 'MONTHLY',
          value: paraReais(i.valorCentavos),
          nextDueDate: i.proximoVencimento,
          description: i.descricao,
          externalReference: i.referencia,
        },
      });
      return { id: objeto('criarAssinatura', corpo).id };
    },

    async cobrancasDaAssinatura(assinaturaId) {
      return (await lista('cobrancasDaAssinatura', `/subscriptions/${id(assinaturaId)}/payments`)).map((p) => cobranca('cobrancasDaAssinatura', p));
    },

    async cobrancasDoParcelamento(parcelamentoId) {
      return (await lista('cobrancasDoParcelamento', `/installments/${id(parcelamentoId)}/payments`)).map((p) => cobranca('cobrancasDoParcelamento', p));
    },

    async atualizarAssinatura(assinaturaId, i) {
      await chamar('atualizarAssinatura', 'PUT', `/subscriptions/${id(assinaturaId)}`, {
        corpo: {
          ...(i.valorCentavos === undefined ? {} : { value: paraReais(i.valorCentavos) }),
          ...(i.proximoVencimento === undefined ? {} : { nextDueDate: i.proximoVencimento }),
          updatePendingPayments: true,
        },
      });
    },

    async cancelarAssinatura(assinaturaId) {
      await chamar('cancelarAssinatura', 'DELETE', `/subscriptions/${id(assinaturaId)}`);
    },

    async agendarNota(i) {
      const corpo = await chamar('agendarNota', 'POST', '/invoices', {
        criacao: true,
        corpo: {
          payment: i.pagamentoId,
          serviceDescription: i.descricao,
          observations: i.descricao,
          value: paraReais(i.valorCentavos),
          deductions: 0,
          effectiveDate: i.data,
          ...(i.servico.id ? { municipalServiceId: i.servico.id } : {}),
          ...(i.servico.codigo ? { municipalServiceCode: i.servico.codigo } : {}),
          municipalServiceName: i.servico.nome,
          taxes: { retainIss: false, iss: i.aliquotaIss, cofins: 0, csll: 0, inss: 0, ir: 0, pis: 0 },
        },
      });
      return nota('agendarNota', corpo);
    },

    async notasDoPagamento(pagamentoId) {
      return (await lista('notasDoPagamento', '/invoices', { payment: pagamentoId })).map((n) => nota('notasDoPagamento', n));
    },

    async confirmarNoSandbox(cobrancaId) {
      if (cfg.ambiente !== 'sandbox') throw new Error('Asaas: confirmarNoSandbox só no sandbox');
      await chamar('confirmarNoSandbox', 'POST', `/sandbox/payment/${id(cobrancaId)}/confirm`);
    },
  };
}
