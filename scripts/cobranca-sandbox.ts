import { randomInt } from 'node:crypto';

/**
 * Planos e Cobrança, Entrega 3 (E3-08, Task 11 Step 3): o roteiro do aceite da spec §11 contra o SANDBOX DE VERDADE do Asaas,
 * só no dev. Molde: `scripts/assinatura-simular.ts` (E2). Não roda no CI nem em teste: precisa da chave do sandbox no ambiente
 * do dev (quem a coloca é o dono; este arquivo nunca lê arquivo de ambiente, nunca imprime a chave nem o token e imprime só ids
 * e status).
 *
 * Uso: pnpm cobranca:sandbox <slug>
 * Ambiente (variáveis do processo, do `.env.local` do dev pelo `tsx --env-file-if-exists`): `DATABASE_URL` em 127.0.0.1 ou
 * localhost; `ASAAS_AMBIENTE=sandbox`; `ASAAS_API_KEY` (chave do sandbox); `ASAAS_WEBHOOK_TOKEN` (obrigatório: a parte 1 passa pelo webhook local); `APP_URL` do app do dev no ar
 * (só para a parte 2, que repassa o webhook à rota local; sem eles a parte 2 pula esse item e diz).
 *
 * Parte 1 (ciclo, com o relógio simulado do NOSSO lado; o Asaas fica com as datas reais): `teste` → paga (PIX pela
 * `iniciarPagamento`, confirmado por `confirmarNoSandbox`, aplicado pelo webhook local e conferido pela `rodarConciliacao`) →
 * `rodarRenovacoes` 10 dias antes do fim → não paga → `rodarMotor` no dia seguinte ao fim (`em_atraso`) e no dia 8
 * (`so_exportar`, bloqueio ligado) → paga de novo pela `iniciarPagamento` → `ativa`. Confere o estado a cada passo e PARA no
 * primeiro que divergir (saída 1). O atraso e o só exportar vêm do nosso motor, não do status do Asaas.
 * Parte 2 (mesmo consultório, cada item independente; falha de um não para os outros): cliente com CPF de teste gerado aqui
 * (nunca um real), PIX, boleto, cartão anual em 3x e assinatura mensal; confirma no sandbox; relê e imprime os status; repassa
 * cada cobrança como webhook à rota local; estorna um PIX; agenda uma nota.
 *
 * Grava no banco do dev: `cobranca_config` (ligada, bloqueio ligado) e o consultório do `slug` (precisa estar em `teste` ou
 * `isenta`, sem cliente do Asaas: use um consultório de teste recém-criado). Cria dados no sandbox do Asaas.
 */
const MSG_USO = 'Uso: pnpm cobranca:sandbox <slug>';
const HOSTS_LOCAIS = new Set(['127.0.0.1', 'localhost']);

/** O host da URL do banco, ou null se a URL não puder ser lida. */
export function hostDoBanco(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Confere o ambiente ANTES de abrir conexão ou falar com o Asaas. Devolve a recusa (texto sem nenhum valor do ambiente) ou
 * `null` se pode seguir. `ASAAS_BASE_TESTE` também é recusada: com ela a "API" é o simulador, não o sandbox de verdade.
 */
export function recusaDoAmbiente(env: Record<string, string | undefined>): string | null {
  const host = hostDoBanco(env.DATABASE_URL);
  if (!host || !HOSTS_LOCAIS.has(host)) return 'Recusado: DATABASE_URL precisa apontar para 127.0.0.1 ou localhost (só o banco do dev).';
  if (env.ASAAS_AMBIENTE !== 'sandbox') return 'Recusado: ASAAS_AMBIENTE precisa ser sandbox.';
  if (!env.ASAAS_API_KEY) return 'Recusado: falta ASAAS_API_KEY (a chave do sandbox, no ambiente do dev).';
  if (!env.ASAAS_API_KEY.startsWith('$aact_hmlg_')) return 'Recusado: ASAAS_API_KEY não é a chave do sandbox (ela começa com $aact_hmlg_; confira as aspas simples no .env.local).';
  // a parte 1 aplica o pagamento pelo webhook local: sem o token ele responde 404 e o roteiro pararia no meio, com dados já no sandbox
  if (!env.ASAAS_WEBHOOK_TOKEN) return 'Recusado: falta ASAAS_WEBHOOK_TOKEN (qualquer texto aleatório de 32+ caracteres, no ambiente do dev).';
  if (env.ASAAS_WEBHOOK_TOKEN.length < 32) return 'Recusado: ASAAS_WEBHOOK_TOKEN precisa de pelo menos 32 caracteres (gere com openssl rand -base64 48).';
  if (env.ASAAS_BASE_TESTE) return 'Recusado: ASAAS_BASE_TESTE aponta para o simulador; este roteiro é só contra o sandbox de verdade.';
  if (env.NODE_ENV === 'production') return 'Recusado: NODE_ENV=production.';
  return null;
}

/** Um CPF válido (dígitos verificadores certos) sorteado agora: de teste, nunca de uma pessoa real escolhida por nós. */
export function cpfDeTeste(sorteio: () => number = () => randomInt(0, 10)): string {
  for (;;) {
    const d = Array.from({ length: 9 }, sorteio);
    if (new Set(d).size === 1) continue; // 111.111.111-xx e parentes são recusados
    const dv = (base: number[]) => {
      const soma = base.reduce((s, n, i) => s + n * (base.length + 1 - i), 0);
      const r = (soma * 10) % 11;
      return r === 10 ? 0 : r;
    };
    const d1 = dv(d);
    const d2 = dv([...d, d1]);
    return [...d, d1, d2].join('');
  }
}

const dia = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** 08:00 de Brasília (UTC-3, sem horário de verão desde 2019) do dia AAAA-MM-DD. */
export const manhaDeBrasilia = (iso: string) => new Date(`${iso}T08:00:00-03:00`);

class Divergiu extends Error {}

async function principal(): Promise<void> {
  const slug = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!slug) {
    console.error(MSG_USO);
    process.exit(1);
  }
  const recusa = recusaDoAmbiente(process.env);
  if (recusa) {
    console.error(recusa);
    process.exit(1);
  }

  const { and, eq, sql } = await import('drizzle-orm');
  const { closeDb, getDb } = await import('@/db/client');
  const { cobrancas, tenants, user } = await import('@/db/schema');
  const { withTenant } = await import('@/db/tenant');
  const { stopBoss } = await import('@/jobs/boss');
  const { rodarMotor } = await import('@/modules/assinatura/motor');
  const { FUSO_DA_COBRANCA } = await import('@/modules/assinatura/maquina');
  const { criarClienteAsaas } = await import('@/modules/cobranca/asaas/cliente');
  const { configDoAsaas } = await import('@/modules/cobranca/asaas/config');
  const { iniciarPagamento } = await import('@/modules/cobranca/pagamento');
  const { rodarRenovacoes } = await import('@/modules/cobranca/renovacao');
  const { rodarConciliacao } = await import('@/modules/cobranca/conciliacao');
  const { processarEventoAsaas } = await import('@/modules/cobranca/eventos-job');
  const { receberWebhookAsaas } = await import('@/modules/cobranca/webhook');
  const { agendarNotaDaCobranca } = await import('@/modules/cobranca/nota-fiscal');
  const { hojeNoFuso } = await import('@/modules/pacientes/datas');

  const cfg = configDoAsaas({ ASAAS_AMBIENTE: 'sandbox', ASAAS_API_KEY: process.env.ASAAS_API_KEY });
  if (!cfg) throw new Error('configuração do Asaas ausente'); // inalcançável: recusaDoAmbiente já conferiu
  const asaas = criarClienteAsaas(cfg);
  const ambiente = cfg.ambiente;
  const db = getDb();
  const mostrar = (...p: unknown[]) => console.log(...p);
  const confere = (rotulo: string, obtido: unknown, esperado: unknown) => {
    const ok = JSON.stringify(obtido) === JSON.stringify(esperado);
    mostrar(`${ok ? 'ok     ' : 'DIVERGE'} ${rotulo}: ${JSON.stringify(obtido)}${ok ? '' : ` (esperado ${JSON.stringify(esperado)})`}`);
    if (!ok) throw new Divergiu(rotulo);
  };

  try {
    const [t] = await db.select({ id: tenants.id, estado: tenants.assinaturaEstado, clienteId: tenants.asaasClienteId }).from(tenants).where(eq(tenants.slug, slug));
    if (!t) {
      console.error(`Consultório não encontrado: ${slug}`);
      process.exitCode = 1;
      return;
    }
    if (!['teste', 'isenta'].includes(t.estado) || t.clienteId) {
      console.error(`Recusado: o consultório precisa estar em teste (ou isenta) e sem cliente do Asaas; está em ${t.estado}${t.clienteId ? ' e já tem cliente' : ''}. Use um consultório de teste novo.`);
      process.exitCode = 1;
      return;
    }
    const [nutri] = await db.select({ id: user.id }).from(user).where(and(eq(user.tenantId, t.id), eq(user.appRole, 'nutri'))).limit(1);
    if (!nutri) {
      console.error('Recusado: o consultório não tem nutricionista.');
      process.exitCode = 1;
      return;
    }
    const ctx = { tenantId: t.id, role: 'nutri' as const, actorUserId: nutri.id };
    const estadoDoConsultorio = async () => {
      const [x] = await db
        .select({ estado: tenants.assinaturaEstado, plano: tenants.plano, periodoFim: tenants.assinaturaPeriodoFim, ciclo: tenants.assinaturaCiclo })
        .from(tenants)
        .where(eq(tenants.id, t.id));
      return x;
    };
    const ultimaCobranca = async () => {
      const [c] = await withTenant(ctx, (tx) => tx.select().from(cobrancas).where(and(eq(cobrancas.tenantId, t.id), eq(cobrancas.ambiente, ambiente))).orderBy(sql`${cobrancas.createdAt} desc`).limit(1), db);
      return c;
    };

    // o webhook local com o corpo mínimo que o nosso receptor lê (id do evento, evento, payment.id e payment.customer); o job
    // relê a cobrança no Asaas e a verdade é a releitura, nunca este corpo. O token vem do ambiente e nunca é impresso.
    let seq = 0;
    const eventoLocal = async (evento: string, cobrancaId: string, clienteId: string, agora: Date) => {
      const id = `evt_sandbox_${Date.now()}_${seq++}`;
      const req = new Request('http://local/api/webhooks/asaas', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'asaas-access-token': process.env.ASAAS_WEBHOOK_TOKEN ?? '' },
        body: JSON.stringify({ id, event: evento, payment: { id: cobrancaId, customer: clienteId } }),
      });
      const resp = await receberWebhookAsaas(req, { token: process.env.ASAAS_WEBHOOK_TOKEN, db, enfileirar: async () => undefined });
      if (resp.status !== 200) throw new Divergiu(`webhook local recusado (HTTP ${resp.status}); confira ASAAS_WEBHOOK_TOKEN`);
      return processarEventoAsaas({ eventoId: id }, { db, asaas, ambiente, agora, enfileirarJob: async () => undefined });
    };
    const depsDaRenovacao = { asaas, ambiente, enfileirarJob: async () => undefined };

    // ---------------------------------------------------------------- parte 1: o ciclo
    const inicio = hojeNoFuso(FUSO_DA_COBRANCA, new Date());
    const dia0 = manhaDeBrasilia(inicio);
    mostrar(`== Parte 1: o ciclo (dia 0 = ${inicio}) ==`);
    // a cobrança ligada no dia 0 há mais de 7 dias, para o bloqueio valer nos dias do roteiro (como o `--ligar` do E2)
    const ligadaEm = manhaDeBrasilia(dia(inicio, -8));
    await db.execute(sql`update cobranca_config set ligada_em = ${ligadaEm.toISOString()}, bloqueio_ligado = true`);
    if (t.estado === 'isenta')
      await db.update(tenants).set({ assinaturaEstado: 'teste', assinaturaEstadoEm: dia0, assinaturaCicloRef: inicio, updatedAt: dia0 }).where(eq(tenants.id, t.id));
    confere('estado inicial', (await estadoDoConsultorio()).estado, 'teste');

    // 1) paga: PIX mensal do Essencial pela iniciarPagamento, confirmado no sandbox, aplicado pelo webhook local
    const cpf = cpfDeTeste();
    const r1 = await iniciarPagamento(ctx, { plano: 'essencial', ciclo: 'mensal', forma: 'pix', parcelas: 1, documento: cpf, nomeNaNota: 'Consultório de teste do sandbox' }, { db, asaas, ambiente, agora: dia0, emProducao: false });
    if (!('ok' in r1)) throw new Divergiu('iniciarPagamento recusou');
    const c1 = await ultimaCobranca();
    mostrar(`cobrança criada: ${c1.id} asaas=${c1.asaasId} status=${c1.status}`);
    confere('cobrança aberta depois do pedido', ['pendente', 'criando'].includes(c1.status), true);
    if (!c1.asaasId) throw new Divergiu('a cobrança não tem id no Asaas');
    await asaas.confirmarNoSandbox(c1.asaasId);
    const lida1 = await asaas.lerCobranca(c1.asaasId);
    mostrar(`Asaas relido: ${c1.asaasId} status=${lida1.status}`);
    confere('Asaas confirmou o PIX', ['RECEIVED', 'CONFIRMED'].includes(lida1.status), true);
    mostrar(`webhook local: ${await eventoLocal('PAYMENT_RECEIVED', c1.asaasId, lida1.clienteId, dia0)}`);
    let conta = await estadoDoConsultorio();
    confere('estado depois de pagar', conta.estado, 'ativa');
    const fim1 = conta.periodoFim;
    if (!fim1) throw new Divergiu('sem fim de período depois do pagamento');
    mostrar(`período até ${fim1}`);
    const conc0 = await rodarConciliacao(db, dia0, depsDaRenovacao);
    mostrar(`rodarConciliacao (nada a mudar): ${JSON.stringify(conc0)}`);
    confere('estado depois da conciliação', (await estadoDoConsultorio()).estado, 'ativa');

    // 2) renovação 10 dias antes do fim, não paga
    const diaDaRenovacao = manhaDeBrasilia(dia(fim1, -10));
    const ren = await rodarRenovacoes(db, diaDaRenovacao, depsDaRenovacao);
    mostrar(`rodarRenovacoes em ${dia(fim1, -10)}: criadas=${ren.criadas} atualizadas=${ren.atualizadas} falhas=${ren.falhas.length}`);
    const cRen = await ultimaCobranca();
    mostrar(`cobrança da renovação: ${cRen.id} asaas=${cRen.asaasId} status=${cRen.status} vencimento=${cRen.vencimento}`);
    confere('a renovação gerou uma cobrança nova e aberta', cRen.id !== c1.id && ['pendente', 'criando'].includes(cRen.status), true);

    // 3) não paga: o motor no dia seguinte ao fim e no dia 8
    const motorAtraso = await rodarMotor(db, manhaDeBrasilia(dia(fim1, 1)), { ambiente });
    mostrar(`rodarMotor em ${dia(fim1, 1)}: modo=${motorAtraso.modo} mudaram=${motorAtraso.mudaram.length}`);
    confere('estado no dia seguinte ao fim', (await estadoDoConsultorio()).estado, 'em_atraso');
    const motorSo = await rodarMotor(db, manhaDeBrasilia(dia(fim1, 8)), { ambiente });
    mostrar(`rodarMotor em ${dia(fim1, 8)}: modo=${motorSo.modo} mudaram=${motorSo.mudaram.length}`);
    confere('estado no dia 8 (bloqueio ligado)', (await estadoDoConsultorio()).estado, 'so_exportar');

    // 4) paga de novo pela iniciarPagamento (a aberta é aproveitada ou uma nova nasce) → ativa; aplicado pela conciliação
    const diaDoPagamento2 = manhaDeBrasilia(dia(fim1, 9));
    const r2 = await iniciarPagamento(ctx, { plano: 'essencial', ciclo: 'mensal', forma: 'pix', parcelas: 1 }, { db, asaas, ambiente, agora: diaDoPagamento2, emProducao: false });
    if (!('ok' in r2)) throw new Divergiu('iniciarPagamento recusou em só exportar');
    const c2 = await ultimaCobranca();
    mostrar(`cobrança do pagamento atrasado: ${c2.id} asaas=${c2.asaasId} status=${c2.status}`);
    if (!c2.asaasId) throw new Divergiu('a segunda cobrança não tem id no Asaas');
    await asaas.confirmarNoSandbox(c2.asaasId);
    const conc2 = await rodarConciliacao(db, diaDoPagamento2, depsDaRenovacao);
    mostrar(`rodarConciliacao: ${JSON.stringify(conc2)}`);
    conta = await estadoDoConsultorio();
    if (conta.estado !== 'ativa') {
      // a conciliação só relê as cobranças paradas; o webhook local faz o mesmo caminho do app
      mostrar(`webhook local (a conciliação ainda não tinha visto): ${await eventoLocal('PAYMENT_RECEIVED', c2.asaasId, (await asaas.lerCobranca(c2.asaasId)).clienteId, diaDoPagamento2)}`);
      conta = await estadoDoConsultorio();
    }
    confere('estado depois de pagar de novo', conta.estado, 'ativa');
    mostrar('Parte 1 completa.');

    // ---------------------------------------------------------------- parte 2: as formas e os eventos
    mostrar('== Parte 2: formas de pagamento, webhook, estorno e nota ==');
    const falhas: string[] = [];
    const item = async (nome: string, f: () => Promise<unknown>) => {
      try {
        mostrar(`${nome}: ${JSON.stringify(await f())}`);
      } catch (e) {
        falhas.push(nome);
        mostrar(`FALHOU ${nome}: ${e instanceof Error ? e.name + ' ' + e.message.slice(0, 120) : 'erro'}`);
      }
    };
    const cliente = await asaas.criarCliente({ nome: 'Cliente de teste do sandbox', cpfCnpj: cpfDeTeste(), email: 'sandbox@nutridebby.test', referencia: `sandbox-${t.id}` });
    mostrar(`cliente criado: ${cliente.id}`);
    const amanha = dia(hojeNoFuso(FUSO_DA_COBRANCA, new Date()), 3);
    const base = { clienteId: cliente.id, vencimento: amanha, descricao: 'Teste do sandbox', parcelas: 1 };
    const ref = (s: string) => `sandbox-${s}-${Date.now()}`;
    const criadas: { nome: string; id: string }[] = [];
    const criar = (nome: string, forma: 'PIX' | 'BOLETO' | 'CREDIT_CARD', valorCentavos: number, parcelas: number) =>
      item(`cria ${nome}`, async () => {
        const c = await asaas.criarCobranca({ ...base, forma, valorCentavos, parcelas, referencia: ref(nome) });
        criadas.push({ nome, id: c.id });
        return { id: c.id, status: c.status, parcelamento: c.parcelamentoId };
      });
    await criar('pix', 'PIX', 5000, 1);
    await criar('boleto', 'BOLETO', 5000, 1);
    await criar('cartao-anual-3x', 'CREDIT_CARD', 54000, 3);
    await item('cria assinatura mensal', async () => {
      const a = await asaas.criarAssinatura({ clienteId: cliente.id, valorCentavos: 5000, proximoVencimento: dia(amanha, 1), descricao: 'Teste do sandbox', referencia: ref('assinatura') });
      const geradas = await asaas.cobrancasDaAssinatura(a.id);
      return { assinatura: a.id, cobrancas: geradas.map((g) => ({ id: g.id, status: g.status, referencia: g.referencia !== null })) };
    });
    for (const c of criadas) await item(`confirma ${c.nome}`, async () => (await asaas.confirmarNoSandbox(c.id), 'confirmada'));
    for (const c of criadas)
      await item(`relê ${c.nome}`, async () => {
        const l = await asaas.lerCobranca(c.id);
        const parcelas = l.parcelamentoId ? (await asaas.cobrancasDoParcelamento(l.parcelamentoId)).map((p) => ({ id: p.id, status: p.status })) : undefined;
        return { id: l.id, status: l.status, parcelas };
      });
    // o webhook local: sem o app do dev no ar, o item falha e diz; o job só relê, então um corpo mínimo basta
    const appUrl = process.env.APP_URL;
    for (const c of criadas)
      await item(`webhook na rota local de ${c.nome}`, async () => {
        if (!appUrl || !process.env.ASAAS_WEBHOOK_TOKEN) return 'pulado (faltam APP_URL e ASAAS_WEBHOOK_TOKEN)';
        const r = await fetch(`${appUrl.replace(/\/+$/, '')}/api/webhooks/asaas`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'asaas-access-token': process.env.ASAAS_WEBHOOK_TOKEN },
          body: JSON.stringify({ id: `evt_sandbox_rota_${c.id}_${Date.now()}`, event: 'PAYMENT_RECEIVED', payment: { id: c.id, customer: cliente.id } }),
        });
        return { http: r.status };
      });
    const pix = criadas.find((c) => c.nome === 'pix');
    if (pix) {
      // o estorno não existe no cliente (o app não estorna; o estorno é do suporte, no painel do Asaas): só aqui, no sandbox
      await item('estorna o PIX', async () => {
        const r = await fetch(`${cfg.baseUrl}/payments/${encodeURIComponent(pix.id)}/refund`, {
          method: 'POST',
          headers: { access_token: cfg.apiKey, 'User-Agent': 'NutriDeby/1.0', 'Content-Type': 'application/json' },
          body: '{}',
          signal: AbortSignal.timeout(30_000),
        });
        const status = r.ok ? (await asaas.lerCobranca(pix.id)).status : null;
        return { http: r.status, statusDepois: status };
      });
      await item('webhook do estorno na rota local', async () => {
        if (!appUrl || !process.env.ASAAS_WEBHOOK_TOKEN) return 'pulado (faltam APP_URL e ASAAS_WEBHOOK_TOKEN)';
        const r = await fetch(`${appUrl.replace(/\/+$/, '')}/api/webhooks/asaas`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'asaas-access-token': process.env.ASAAS_WEBHOOK_TOKEN },
          body: JSON.stringify({ id: `evt_sandbox_estorno_${pix.id}_${Date.now()}`, event: 'PAYMENT_REFUNDED', payment: { id: pix.id, customer: cliente.id } }),
        });
        return { http: r.status };
      });
    }
    // a nota: pela cobrança PAGA do ciclo (a da parte 1), que o consultório tem; precisa dos dados fiscais em `cobranca_config`
    await item('agenda a nota da cobrança paga', async () => agendarNotaDaCobranca(db, { tenantId: t.id, cobrancaId: c1.id }, { asaas, ambiente }));
    mostrar(falhas.length ? `Parte 2: ${falhas.length} item(ns) falharam: ${falhas.join(', ')}. Registre cada um no registro da execução.` : 'Parte 2 completa.');
    process.exitCode = falhas.length ? 2 : 0;
  } catch (e) {
    if (e instanceof Divergiu) {
      console.error(`PAROU no primeiro passo que divergiu: ${e.message}`);
      process.exitCode = 1;
    } else {
      // só o nome e o tipo do erro: a mensagem de um erro de rede ou do banco pode carregar o endereço
      console.error(`ERRO: ${e instanceof Error ? e.name : 'desconhecido'}${e instanceof Error && 'tipo' in e ? ` (${String((e as { tipo: unknown }).tipo)})` : ''}`);
      process.exitCode = 1;
    }
  } finally {
    await stopBoss();
    await closeDb();
  }
}

// Só roda como comando (o teste da recusa importa as funções sem disparar o roteiro)
if (process.argv[1]?.endsWith('cobranca-sandbox.ts')) await principal();
