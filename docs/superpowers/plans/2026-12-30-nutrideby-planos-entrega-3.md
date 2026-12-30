# Planos e Cobrança — Entrega 3 (Asaas e bloqueio real) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a nutricionista paga o NutriDeby dentro do sistema (cartão, PIX ou boleto, pelo Asaas, com nota fiscal), troca de plano com o proporcional, cancela a renovação e vê o histórico. Cada pagamento confirmado move a assinatura sozinho (reabre a conta em "só exportar"), e o dono liga o bloqueio automático depois da semana só avisando.

**Architecture:** a assinatura continua no nosso banco (spec §5, abordagem 1). O Asaas só cobra. Um cliente HTTP fino (`src/modules/cobranca/asaas/`) fala com a API v3. O webhook (`/api/webhooks/asaas`) só autentica, grava o id do evento e enfileira. O job relê a cobrança no Asaas e aplica a situação dela com o marcador do motor da Entrega 2, numa transação por consultório. Regras puras (período, proporcional, dias úteis, status) ficam em `src/modules/cobranca/regras/`. A máquina da E2 ganha duas entradas: renovação cancelada e compensação do boleto. Jobs de renovação (10 dias antes) e de conciliação (de hora em hora) garantem que nada dependa só do webhook. Um simulador do Asaas em memória cobre o CI, que não tem internet nem chaves.

**Tech Stack:** Node 24 · Next.js 16 (App Router; leia `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md` e `01-app/03-api-reference/03-file-conventions/route.md` § Webhooks antes da rota) · PostgreSQL 16 · Drizzle · pg-boss · Vitest + Testcontainers · Playwright · API do Asaas v3.

**Spec:** `docs/superpowers/specs/2026-12-29-nutrideby-planos-e-cobranca-design.md` (aprovada em 29/12/2026, 20:08; §4, §6, §7, §8, §10, §11 "Entrega 3", §12.1, §12.5, §12.6, §12.8, §12.12, §12.13, §12.15, §14). Planos anteriores: `docs/superpowers/plans/2026-12-29-nutrideby-planos-entrega-1.md` e `docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-2.md`. Cronograma vivo: https://claude.ai/artifact/BXP1ETtv6BycHSr76mu5n3 (etapas E3-01 a E3-10).

**Base (leia antes da Task 1):** o plano foi escrito em 30/12 no branch `planos-entrega-3`, que saiu de `planos-entrega-2`. Esse branch já tem a `main` com a Entrega 1 em produção. **A Entrega 2 ainda não foi construída.** A execução só começa depois do merge do PR-2. Antes da Task 1, rode `git merge origin/main` e confira que existem `src/modules/assinatura/{maquina,motor,acesso,resumo}.ts`, `src/modules/plataforma/cobranca.ts` e as migrations 0171/0172. Os nomes da E2 citados aqui vêm das Interfaces do plano da E2. Se a E2 mudou algum nome na construção, use o da E2 e anote um `Ruling:`.

**Execução:** como nas Entregas 1 e 2, inline e com workflow em trilhas paralelas (tabela "Ordem e paralelismo"). A execução para só no pedido de OK do merge.

## Global Constraints

- Preços (centavos, `CATALOGO` da E1): Essencial 4990 mensal / 49900 anual; Consultório 8990 / 89900; Completo 13990 / 139900. O anual em cartão sai em **até 3x sem acréscimo**: a cliente paga o total do anual.
- Formas: cartão (recorrente), PIX e boleto (spec §8). Nota fiscal de serviço pelo Asaas **a cada pagamento**. Sem ela configurada, a cobrança real não liga (§12.12).
- PIX e boleto: a cobrança nasce **10 dias antes** do vencimento do período, com e-mail (§12.5). A tolerância de **7 dias** conta a partir do vencimento (E2). Com um boleto emitido e ainda no prazo, o bloqueio espera o vencimento dele **mais 3 dias úteis** (§12.5).
- Troca de plano (§8, §12.1, §12.6): subir vale **quando a diferença proporcional for paga** (cobrança avulsa; à vista no PIX e no boleto, até 3x no cartão). Descer **só na renovação** e **só se couber** (Essencial com até **30** ativos; sair do Completo exige recepção desativada). Enquanto houver cobrança de troca pendente, não há outra troca. No anual vale a mesma regra.
- Cancelamento (§8): a nutricionista cancela a renovação. O plano vale até o fim do período pago, depois a conta vai a `so_exportar`, e o Asaas não cobra de novo. O reembolso integral nos **7 primeiros dias depois do primeiro pagamento** é feito pelo dono no painel do Asaas. O sistema só registra o estorno.
- Bloqueio (§7 trava 3, §12.13): o motor só bloqueia com `cobranca_config.bloqueio_ligado = true` **e** a data ≥ `ligada_em + 7 dias` (`bloqueioLiberado`, E2). O botão que liga `bloqueio_ligado` é desta entrega, com registro em `admin_actions`.
- Anti-objetivos (spec §3): nunca bloquear quem está em dia (por webhook atrasado, repetido, fora de ordem, fuso ou duplicidade); nunca cobrar duas vezes o mesmo período; nunca mudar as contas atuais antes de o dono ligar a cobrança.
- Segredos (§4): `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` **só no Easypanel**. Nunca no código, no repositório, no chat, em log, no Sentry nem em mensagem de erro (regra 3 do `CLAUDE.md`). Nenhum log leva CPF/CNPJ, e-mail, nome nem corpo do Asaas: só a operação, o status HTTP e os `errors[].code`.
- O CI não acessa a internet e não tem chave. Todo teste automatizado usa o simulador (`test/asaas-simulador.ts`). O que só se confirma no Asaas de verdade está marcado **(a confirmar no sandbox)** e vai para a Task 11.
- Datas e prazos em `America/Sao_Paulo` (`FUSO_DA_COBRANCA` da E2). Datas do Asaas (`dueDate`, `paymentDate`) são `AAAA-MM-DD` sem hora e são lidas como datas de Brasília.
- Regras do `CLAUDE.md` do repositório valem integralmente: `withTenant`, RLS, `STAFF_ONLY`, `FUNCOES_COM_PAPEL`, listas de `test/isolamento.test.ts`, migrations "expandir" com `DATABASE_URL_MIGRATOR` só no dev, SECURITY DEFINER no molde da 0083, textos pt-BR, horário de Brasília na tela, deploy e merge fora de 03h–07h30.

## Decisões deste plano (o dono pode corrigir)

Cada uma vira uma linha `Ruling:` no registro da execução. Só entram aqui as escolhas que a spec deixou em aberto.
1. **O cartão é digitado na fatura do Asaas (`invoiceUrl`), nunca no NutriDeby.** A tela mostra o link "Abrir a fatura no Asaas", sem redirecionar (o `form-action 'self'` da CSP, `src/lib/csp.ts:29`, barra o redirecionamento de um POST para outro domínio). Custo se errado: tela de cartão própria, com tokenização e os requisitos de PCI.
2. **Mensal no cartão = assinatura do Asaas** (`cycle: MONTHLY`, `billingType: CREDIT_CARD`, sem dados de cartão). **(a confirmar no sandbox)** que as mensalidades seguintes são debitadas sozinhas. Se não forem, o mensal no cartão passa a usar o caminho do PIX (fatura 10 dias antes, Decisão 3). Custo se errado: a cliente digita o cartão todo mês.
3. **Anual no cartão (1x a 3x) = cobrança parcelada criada pelo sistema a cada ano**, 10 dias antes, com as parcelas do ano anterior. A assinatura do Asaas não aceita `installmentCount` (o schema de `POST /v3/subscriptions` não tem o campo). Custo se errado: nenhum no valor; a cliente digita o cartão uma vez por ano.
4. **O período começa no dia em que o pagamento é confirmado** quando a conta vem de `teste`, `so_exportar`, `encerrada` ou de `ativa` sem período. A renovação paga em dia ou na tolerância mantém a data (`adicionarCiclo(periodoFim)`). No teste, os dias que faltam não viram bônus, e a tela avisa: "Ao pagar agora, o plano começa hoje." Custo se o dono quiser o bônus: ajustar o `nextDueDate` da assinatura do Asaas depois do primeiro pagamento (a confirmar no sandbox).
5. **Cobrança pedida na tela vence em hoje + 3 dias corridos.** A da renovação vence no fim do período. Custo: nenhum valor; muda só o prazo do boleto.
6. **CPF/CNPJ pedido uma vez, enviado ao Asaas e nunca guardado no NutriDeby.** Guardamos só o id do cliente do Asaas, em `tenants`, por ambiente. Custo: na troca de sandbox para produção, a nutricionista digita o documento de novo.
7. **Os avisos de cobrança saem do NutriDeby.** O cliente do Asaas nasce com `notificationDisabled: true`, para a nutricionista não receber dois e-mails. **(a confirmar no sandbox)** se o e-mail da nota fiscal continua saindo. Custo se errado: ligar de novo as notificações do Asaas.
8. **O webhook só avisa; a verdade é a cobrança relida no Asaas** (`GET /v3/payments/{id}`) antes de aplicar. Isso torna a ordem de chegada irrelevante. Uma conciliação de hora em hora (aos :30, então também às 07:30, antes do motor das 08:00) relê as cobranças abertas. Custo: uma chamada à API por evento e por cobrança aberta a cada hora.
9. **O status da cobrança só avança** (`criando < pendente < vencida < paga < estornada`; `cancelada` e `falhou` só saem para `paga`). Cobrança `cancelada` que for paga: aplica se a conta não estiver `ativa`; se estiver, registra e vai ao resumo como "pagamento em duplicidade: conferir e reembolsar". Custo: o dono reembolsa à mão no Asaas.
10. **Uma cobrança aberta (`criando`, `pendente` ou `vencida`) por tipo e por consultório.** Pedir outra forma de pagamento cancela a anterior no Asaas (`DELETE /v3/payments/{id}`) antes de criar a nova. Custo: o boleto já impresso deixa de valer (a confirmar no sandbox se o banco ainda o aceita; se aceitar, vale a Decisão 9).
11. **Nenhuma troca com qualquer cobrança aberta**, não só a de troca. Nos 10 dias antes da renovação, subir de plano espera o pagamento da renovação. Custo: alguns dias de espera para subir. A alternativa é cancelar e refazer a renovação, mais código.
12. **Proporcional arredondado para baixo, em centavos.** Diferença abaixo do mínimo do Asaas (`VALOR_MINIMO_COBRANCA_CENTAVOS = 500`, a confirmar no sandbox) sobe na hora, sem cobrança. Custo: até R$ 4,99 por troca.
13. **Ciclo (mensal/anual) e forma mudam só na renovação**, como o descer de plano (`assinatura_*_proximo`). Custo: quem quer passar ao anual no meio do mês espera a renovação.
14. **Descer de plano que não cabe mais na renovação:** mantém o plano atual, cobra o preço atual e manda à nutricionista o e-mail `troca_nao_aplicada`. Custo: ela paga mais um período do plano maior.
15. **Essencial pago que deixou de caber até a confirmação** (ela cadastrou pacientes entre pagar e confirmar; o gatilho da E2 recusa a entrada no Essencial): o período fica `ativa`/`consultorio` e o Essencial fica agendado para a renovação. Custo: um período do Consultório pelo preço do Essencial.
16. **Estorno do pagamento do período (§12.15):** registra, cancela a renovação e põe o fim do período no dia do estorno. O motor leva a conta a `so_exportar` no dia seguinte e respeita o modo só avisa. Estorno da diferença de troca só registra e avisa os admins. Custo: um dia de uso depois do estorno. A §12.15 ainda espera a confirmação do dono.
17. **"Desfazer o cancelamento" fica disponível até o fim do período pago.** No mensal em cartão, recria a assinatura do Asaas com vencimento no fim do período. Custo: um botão e uma chamada à API.
18. **Dias úteis** = segunda a sexta fora dos feriados bancários nacionais: 01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12, 31/12, Carnaval (segunda e terça), Sexta-feira Santa e Corpus Christi. Feriado municipal não entra. Custo: num feriado municipal, a compensação conta um dia a menos.
19. **Ambiente fixo por `ASAAS_AMBIENTE`** (`sandbox` ou `producao`), com a URL derivada dele. A chave precisa ter o prefixo do ambiente: `$aact_hmlg_` no sandbox e `$aact_prod_` na produção, como diz a documentação de chaves do Asaas. Cada cobrança e cada cliente guardam o ambiente, e nada de um ambiente é lido no outro. O sandbox pode rodar no servidor de produção com a cobrança desligada, para o teste de entrega dos webhooks. `ligarCobranca` recusa o sandbox. Custo: nenhum.
20. **A nota fiscal é agendada pelo worker na confirmação** (`POST /v3/invoices` com `payment`), com os dados fiscais na seção "Nota fiscal" do admin (`cobranca_config`). Não usamos a configuração automática do painel do Asaas, que não cobre as cobranças avulsas. Custo: o dono preenche cinco campos que o contador informa.
21. **Conta `ativa` sem ciclo (marcada pela admin na E1) nunca é cobrada pelo sistema.** Custo: nenhum. É o caso das parcerias.
22. **Pagamento de conta `encerrada` ainda com os dados reabre o uso.** Com `dados_eliminados_em` gravado, não reabre e vai ao resumo como "pagou depois da eliminação: reembolsar". Pagamento de conta `isenta` só registra e avisa. Pagamento de conta `pausada` estende o período e a conta continua pausada. Custo: reembolsos manuais raros.
23. **Chargeback** (`PAYMENT_CHARGEBACK_*`) só registra e vai ao resumo. Não muda o estado. Custo: o dono decide à mão.
24. **O resumo diário lista "Pagaram ontem"** (o dia anterior em Brasília) e "Falhas da cobrança". Custo: o pagamento de hoje aparece amanhã.
25. **Os ids dos eventos do webhook ficam 90 dias** (o Asaas guarda os eventos por 14). Custo: uma tabela pequena.

## Review Focus

1. **Webhook repetido e fora de ordem:** o mesmo evento duas vezes, `PAYMENT_CONFIRMED` e depois `PAYMENT_RECEIVED` da mesma cobrança, e `PAYMENT_OVERDUE` chegando depois do pagamento. O período é estendido **uma vez**, nenhuma cobrança volta de `paga` e nada é cobrado de novo. Testes na Task 4.
2. **Pagamento confirmado de conta em "só exportar"** (e de conta `encerrada` sem eliminação): a conta volta a `ativa` na hora, com `assinatura_estado_em` e `assinatura_ciclo_ref` novos, e a sessão seguinte da recepção e do paciente passa. Pagamento de cobrança `cancelada` com a conta já `ativa` não estende duas vezes. Testes na Task 4.
3. **Proporcional na virada do mês e do ano e no ano bissexto:** período de 31/01 (fim em 28/02), período mensal que passa por 29/02/2028, anual que contém 29/02 (366 dias), upgrade em 31/12. Os valores ficam na tabela do teste da Task 3.
4. **Boleto pago no fim de semana ou no feriado:** com um boleto pendente vencendo na sexta 05/02/2027, véspera do Carnaval, a conta em atraso não vai a "só exportar" antes de 13/02/2027 (05/02 + 3 dias úteis = 12/02). Testes nas Tasks 3 e 6.
5. **Chave de sandbox em produção:** `ASAAS_AMBIENTE=producao` com chave `$aact_hmlg_`, ou com a chave sem o `$` (o painel pode tê-lo engolido), derruba o boot com a mensagem do nome da variável, sem o valor. `ASAAS_BASE_TESTE` em produção é recusada. `ligarCobranca` com o sandbox é recusada. Testes nas Tasks 2 e 10.

---

## Mapa de arquivos

- `drizzle/0173_*.sql` (gerada): colunas novas de `tenants` e de `cobranca_config`, tabelas `cobrancas` e `asaas_eventos`, CHECKs de `admin_actions`.
- `drizzle/0174_cobranca_asaas.sql` (custom): RLS de `cobrancas`, gatilhos, `app_tenants_assinatura_da_admin` refeita.
- `src/db/schema/cobranca.ts`: `cobrancas`, `asaas_eventos`.
- `src/modules/cobranca/asaas/{config,cliente,valores}.ts`: ambiente e cliente HTTP.
- `src/modules/cobranca/regras/{periodo,dias-uteis,status}.ts`: regras puras.
- `src/modules/cobranca/{webhook,eventos-job,aplicar}.ts`: webhook, job e aplicação do pagamento.
- `src/modules/cobranca/{pagamento,cabe,textos}.ts`: pedido de pagamento, conferência do plano e textos.
- `src/modules/cobranca/{renovacao,conciliacao,compensacao}.ts`: jobs e compensação do boleto.
- `src/modules/cobranca/{troca,historico,nota-fiscal}.ts`.
- `src/modules/plataforma/{assinatura-asaas,renovacao,cancelamento}.ts`: escritas em `tenants`, no contexto vazio.
- `src/worker/cobranca.ts`: filas e handlers desta entrega, chamado uma vez de `src/worker/index.ts`.
- `src/app/api/webhooks/asaas/route.ts`, `src/app/conta/pagamento/*` (fora do layout do painel, como a exportação completa da E2).
- `test/asaas-simulador.ts` (em memória, Vitest) e `e2e/asaas-falso.ts` (HTTP, Playwright).
- `scripts/cobranca-sandbox.ts` (roteiro contra o sandbox de verdade, só no dev).

---

### Task 1 (E3-01a): Banco: cobranças, eventos do webhook, colunas da assinatura

**Files:**
- Create: `src/db/schema/cobranca.ts` (exportado pelo índice do schema), `drizzle/0173_<gerado>.sql`, `drizzle/0174_cobranca_asaas.sql` (`pnpm drizzle-kit generate --custom --name cobranca_asaas`).
- Modify: `src/db/schema/platform.ts` (`tenants`, `adminActions`), `cobranca_config` em `src/db/schema/assinatura.ts` (E2), `src/db/rls-guard.ts`, `test/isolamento.test.ts`.
- Test: `src/db/cobranca-banco.test.ts`.

**Interfaces:**
- Produces:
  - **Em `tenants`** (Drizzle entre parênteses), todas nulas: `assinatura_ciclo text` (`assinaturaCiclo`, CHECK `in ('mensal','anual')`), `assinatura_forma text` (`assinaturaForma`, CHECK `in ('cartao','pix','boleto')`), `assinatura_plano_proximo`, `assinatura_ciclo_proximo`, `assinatura_forma_proxima` (mesmos CHECKs dos planos, ciclos e formas), `assinatura_renovacao_cancelada_em timestamptz`, `assinatura_primeiro_pagamento_em timestamptz`, `asaas_ambiente text` (CHECK `in ('sandbox','producao')`), `asaas_cliente_id text`, `asaas_assinatura_id text`. CHECK `tenants_asaas_coerente`: `(asaas_ambiente is null) = (asaas_cliente_id is null)`. UNIQUE `(asaas_ambiente, asaas_cliente_id)`.
  - **`app_tenants_assinatura_da_admin()` refeita** (o corpo da 0172 mais estas colunas): as colunas acima entram na lista protegida. A `nutri` e os outros papéis recebem 42501. O `worker` só passa com `app.assinatura_motor = 'on'`, e o contexto vazio passa.
  - **`cobranca_config`** (E2) ganha `nf_servico_id text`, `nf_servico_codigo text`, `nf_servico_nome text`, `nf_aliquota_iss numeric(5,2)`, `nf_descricao text`. O gatilho `cobranca_config_da_admin` continua valendo.
  - **`cobrancas`**: `id uuid pk`, `tenant_id`, `ambiente text not null` (CHECK sandbox/producao), `tipo text not null` (CHECK `in ('periodo','diferenca')`), `plano text not null`, `ciclo text not null`, `forma text not null`, `parcelas integer not null default 1` (CHECK `parcelas between 1 and 3 and (parcelas = 1 or forma = 'cartao')`), `valor_centavos integer not null` (CHECK `> 0`), `vencimento date not null`, `status text not null` (CHECK `in ('criando','pendente','vencida','paga','cancelada','estornada','falhou')`), `asaas_id text`, `asaas_parcelamento_id text`, `asaas_assinatura_id text`, `link_fatura text`, `solicitado_por uuid` (nulo = sistema), `pago_em timestamptz`, `estornado_em timestamptz`, `duplicidade boolean not null default false`, `nota_status text` (CHECK nulo ou `in ('agendada','autorizada','erro','cancelada')`), `nota_asaas_id text`, `nota_url text`, `created_at`, `updated_at`. UNIQUE `(ambiente, asaas_id)`. Índice único parcial `cobrancas_uma_aberta` em `(tenant_id, ambiente, tipo) where status in ('criando','pendente','vencida')` (Decisão 10). Índice `(tenant_id, created_at desc)`.
  - RLS de `cobrancas`: `app_enable_tenant_rls` (já fecha para a recepção, 0139) e `app_enable_staff_only`. Entra em `STAFF_ONLY`. `REVOKE DELETE, TRUNCATE`. Gatilho `cobrancas_regras`, na ordem tenant → papel → regras (TN-D39): a `nutri` só insere com `status = 'criando'` e `solicitado_por = app_current_user()`; no UPDATE, a `nutri` só leva a própria linha `criando` a `pendente` ou `falhou` (gravando `asaas_id`, `asaas_parcelamento_id`, `asaas_assinatura_id`, `link_fatura`) e uma linha aberta a `cancelada`; o `worker` muda tudo menos `id`, `tenant_id`, `ambiente`, `tipo` e `created_at`; os outros papéis recebem 42501.
  - **`asaas_eventos`** (sem `tenant_id`, fora da RLS como `public_rate_limits` e `assinatura_resumos`: o evento chega antes de se saber o consultório e guarda só ids do Asaas e o tipo): `id text pk` (o `id` do evento), `evento text not null`, `recurso_id text`, `cliente_id text`, `recebido_em timestamptz default clock_timestamp()`, `processado_em timestamptz`, `resultado text` (CHECK nulo ou `in ('aplicado','ignorado','sem_consultorio','ja_processado')`). Gatilho `asaas_eventos_sem_papel`: sessão com `app_current_role()` não nulo recebe 42501, e só o contexto vazio escreve. `REVOKE TRUNCATE`.
  - **`admin_actions`:** ações novas `ligar_bloqueio`, `desligar_bloqueio` e `configurar_nota_fiscal` (sem alvo).

- [ ] **Step 1: Testes de banco que falham** em `src/db/cobranca-banco.test.ts` (molde `src/db/assinatura-banco.test.ts` da E2):
  - `nutri não muda as colunas novas da assinatura`: `update tenants set asaas_cliente_id = 'cus_x', asaas_ambiente = 'sandbox'` em `withTenant(A.ctx)` dá `42501`. O mesmo com `assinatura_renovacao_cancelada_em` e `assinatura_plano_proximo`. No `worker` sem marcador dá `42501` e com marcador passa. No contexto vazio passa.
  - `cliente do Asaas único por ambiente`: dois tenants com `('sandbox','cus_1')` dão `23505`. `('producao','cus_1')` passa.
  - `cobrancas`: a `nutri` insere `criando`, e com `pendente` ou com `solicitado_por` de outra pessoa dá `42501`. A `nutri` leva a própria `criando` a `pendente` e não leva uma `pendente` a `paga` (`42501`). O `worker` leva a `paga`. A `recepcao` não lê nenhuma linha. DELETE é recusado. **Uma aberta por tipo:** a segunda `criando` do mesmo tipo e ambiente dá `23505`, e uma `diferenca` ao lado de uma `periodo` aberta passa. `parcelas = 2` com `forma = 'pix'` dá `23514`.
  - `asaas_eventos`: o contexto vazio insere e o mesmo `id` com `on conflict do nothing` não duplica. Sessão `worker` ou `nutri` dá `42501`.
  - `admin_actions` aceita as três ações novas sem alvo.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/db/cobranca-banco.test.ts`. Esperado: FAIL (colunas e tabelas não existem).
- [ ] **Step 3: Esquema Drizzle e `pnpm db:generate`.** A 0173 tem só `ADD COLUMN` nulo, `CREATE TABLE` e troca de CHECK, no padrão "expandir". Nenhuma linha muda de comportamento.
- [ ] **Step 4: Migration custom 0174**, com o cabeçalho do porquê (molde da 0172): RLS, `cobrancas_regras`, `asaas_eventos_sem_papel` e o `CREATE OR REPLACE` de `app_tenants_assinatura_da_admin`.
- [ ] **Step 5: Guardas.** `STAFF_ONLY` recebe `cobrancas`. `FUNCOES_COM_PAPEL` recebe `app_cobrancas_regras` ("nutri só cria e liga a própria cobrança; o worker aplica o pagamento") e `app_asaas_eventos_sem_papel` (recusa), e o motivo de `app_tenants_assinatura_da_admin` é atualizado ("admin; worker só com o marcador do motor; inclui as colunas do Asaas"). Em `test/isolamento.test.ts`, `cobrancas` entra em `FABRICAS` (status `criando`), `SEM_DELETE`, `DELETE_REVOGADO` e `IMUTAVEIS`.
- [ ] **Step 6: Aplicar no dev e rodar.** `pnpm db:migrate && pnpm vitest run src/db/cobranca-banco.test.ts src/db/assinatura-banco.test.ts src/db/planos-banco.test.ts src/db/rls-guard.test.ts src/db/migrate.test.ts test/isolamento.test.ts`. Esperado: PASS.
- [ ] **Step 7: Commit.** `feat(cobranca): cobranças, eventos do webhook e colunas do Asaas no banco (E3-01)`.

---

### Task 2 (E3-01b): Variáveis de ambiente, cliente da API do Asaas e simulador

**Files:**
- Create: `src/modules/cobranca/asaas/config.ts`, `src/modules/cobranca/asaas/cliente.ts`, `src/modules/cobranca/asaas/valores.ts`, `test/asaas-simulador.ts`, `e2e/asaas-falso.ts`.
- Modify: `src/env.ts` (`appSchema` :206, `workerSchema` :337, conferência no molde de `conferirGoogle` :90), `src/env.test.ts`, `.env.example` (só os nomes, vazios), `playwright.config.ts` (sobe o `asaas-falso` como o `google-falso`).
- Test: `src/modules/cobranca/asaas/cliente.test.ts`.

**Interfaces:**
- Produces:
  - Variáveis: `ASAAS_AMBIENTE` (`sandbox` | `producao`), `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` (só no app, mínimo 32 caracteres), `ASAAS_BASE_TESTE` (URL, só fora de produção). App: as três juntas ou nenhuma. Worker: `ASAAS_AMBIENTE` e `ASAAS_API_KEY` juntas ou nenhuma. Prefixo da chave: `$aact_hmlg_` no sandbox e `$aact_prod_` na produção. Mensagens: "ASAAS_API_KEY não é uma chave de produção do Asaas (deve começar com $aact_prod_; confira se o painel não removeu o $)", a equivalente do sandbox, "ASAAS_BASE_TESTE só fora de produção (troca o Asaas pelo simulador do E2E)" e "Configure ASAAS_AMBIENTE, ASAAS_API_KEY e ASAAS_WEBHOOK_TOKEN juntas (ou nenhuma)". Nenhuma repete o valor.
  - `config.ts`: `type AmbienteAsaas = 'sandbox' | 'producao'`; `URL_DO_ASAAS = { sandbox: 'https://api-sandbox.asaas.com/v3', producao: 'https://api.asaas.com/v3' }`; `type ConfigAsaas = { ambiente: AmbienteAsaas; apiKey: string; baseUrl: string }`; `configDoAsaas(env: { ASAAS_AMBIENTE?; ASAAS_API_KEY?; ASAAS_BASE_TESTE? }): ConfigAsaas | null` (sem as variáveis, `null`: a tela mostra "Pagamento indisponível no momento" e os jobs não rodam).
  - `valores.ts`: `paraReais(centavos: number): number` e `paraCentavos(reais: number): number` (`Math.round(reais * 100)`).
  - `cliente.ts`: `criarClienteAsaas(cfg: ConfigAsaas, deps?: { fetchImpl?: typeof fetch }): ClienteAsaas`, com cabeçalhos `access_token`, `User-Agent: NutriDeby/1.0` e `Content-Type: application/json`. Prazo: `AbortSignal.timeout(60_000)` nas criações (o Asaas recomenda pelo menos 60 s para não duplicar) e `15_000` nas leituras. Nunca repete sozinha uma criação que estourou o prazo.
  - `class ErroAsaas extends Error { readonly tipo: 'tempo_esgotado' | 'nao_autorizado' | 'recusado' | 'nao_encontrado' | 'indisponivel'; readonly status: number | null; readonly codigos: string[] }`. Mapeia 401 → `nao_autorizado`, 400 → `recusado` (com os `errors[].code`), 404 → `nao_encontrado`, 5xx e falha de rede → `indisponivel`. O `message` é só "Asaas: <operação> <tipo>". A descrição do Asaas não vai para o log.
  - Tipos: `type FormaAsaas = 'BOLETO' | 'PIX' | 'CREDIT_CARD'`; `type CobrancaAsaas = { id: string; status: string; valorCentavos: number; vencimento: string; forma: string; linkFatura: string | null; linkBoleto: string | null; parcelamentoId: string | null; assinaturaId: string | null; clienteId: string; referencia: string | null; excluida: boolean; pagaEm: string | null }` (de `id`, `status`, `value`, `dueDate`, `billingType`, `invoiceUrl`, `bankSlipUrl`, `installment`, `subscription`, `customer`, `externalReference`, `deleted`, `confirmedDate ?? paymentDate`); `type NotaAsaas = { id: string; status: string; pdfUrl: string | null; pagamentoId: string | null; clienteId: string | null }` (campos a confirmar no sandbox).
  - Métodos de `ClienteAsaas`: `criarCliente(i: { nome; cpfCnpj; email; referencia }): Promise<{ id: string }>` (`POST /customers`, com `notificationDisabled: true`, Decisão 7); `criarCobranca(i: { clienteId; forma: FormaAsaas; valorCentavos; vencimento; descricao; referencia; parcelas: number }): Promise<CobrancaAsaas>` (`POST /payments`; com `parcelas ≥ 2`, `installmentCount` e `totalValue`, nunca `installmentValue`); `buscarCobrancaPorReferencia(ref): Promise<CobrancaAsaas | null>` (`GET /payments?externalReference=`); `lerCobranca(id): Promise<CobrancaAsaas>`; `qrCodePix(id): Promise<{ imagemBase64: string; copiaECola: string; expiraEm: string }>` (`GET /payments/{id}/pixQrCode`: `encodedImage`, `payload`, `expirationDate`); `cancelarCobranca(id): Promise<void>` (`DELETE /payments/{id}`); `criarAssinatura(i: { clienteId; valorCentavos; proximoVencimento; descricao; referencia }): Promise<{ id: string }>` (`POST /subscriptions`, `cycle: 'MONTHLY'`, `billingType: 'CREDIT_CARD'`); `cobrancasDaAssinatura(id): Promise<CobrancaAsaas[]>` (`GET /subscriptions/{id}/payments`); `atualizarAssinatura(id, i: { valorCentavos?; proximoVencimento? }): Promise<void>` (`PUT`, com `updatePendingPayments: true`); `cancelarAssinatura(id): Promise<void>` (`DELETE /subscriptions/{id}`); `agendarNota(i: { pagamentoId; valorCentavos; descricao; data; servico: { id: string | null; codigo: string | null; nome: string }; aliquotaIss: number }): Promise<NotaAsaas>` (`POST /invoices`); `notasDoPagamento(pagamentoId): Promise<NotaAsaas[]>` (`GET /invoices?payment=`); `confirmarNoSandbox(id): Promise<void>` (`POST /sandbox/payment/{id}/confirm`, recusa com `Error` quando `ambiente !== 'sandbox'`).
  - `test/asaas-simulador.ts`: `criarSimuladorAsaas(): SimuladorAsaas`, com `fetch: typeof fetch` (implementa as rotas acima em memória, confere o `access_token` e o prefixo da URL), `pagar(id: string, quando?: string)`, `vencer(id)`, `estornar(id)`, `gerarCobrancaDaAssinatura(assinaturaId, vencimento)`, `falharProxima(tipo: 'tempo_esgotado' | 'indisponivel' | 'recusado')` e `evento(tipo: string, recursoId: string): { id: string; corpo: string }` (o corpo do webhook: `{ id, event, dateCreated, payment | invoice }`, com o `payment` igual ao do GET). Nenhum dado real.
  - `e2e/asaas-falso.ts`: o simulador num servidor HTTP (porta `ASAAS_FALSO_PORTA`, padrão 4598) com as rotas de teste `/teste/pagar/{id}`, `/teste/estado` e `/teste/reiniciar`. `/teste/pagar` também manda o webhook ao app com o `asaas-access-token`. O app não importa nada daqui.
- [ ] **Step 1: Testes que falham.**
  - `env.test.ts` (**Review Focus 5**): produção com `$aact_hmlg_…` dá a mensagem de produção; produção com `aact_prod_…` (sem `$`) também; sandbox com `$aact_prod_…` dá a do sandbox; `ASAAS_BASE_TESTE` em produção é recusada; só duas das três no app dá a mensagem "juntas"; token com 31 caracteres é recusado; nenhuma mensagem contém o valor da chave.
  - `cliente.test.ts` (com o simulador): cada método manda o caminho, o método e o corpo certos (`installmentCount: 3` e `totalValue: 499` no anual em 3x; `value: 49.9` no mensal); o cabeçalho `access_token` vai em toda chamada; 401 → `ErroAsaas('nao_autorizado')`; 400 com `errors: [{ code: 'invalid_value' }]` → `recusado` com `codigos: ['invalid_value']`; o prazo estourado numa criação dá `tempo_esgotado` e **não** há segunda chamada; `confirmarNoSandbox` em produção lança antes de chamar; um `logger` espião não recebe CPF, chave, e-mail nem corpo em nenhum dos casos.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/env.test.ts src/modules/cobranca/asaas`. Esperado: FAIL.
- [ ] **Step 3: Implementar** a config, o cliente, os valores, o simulador e o servidor falso (fetch nativo; nenhum SDK do Asaas).
- [ ] **Step 4: Rodar.** Mesmo comando → PASS. `pnpm typecheck && pnpm lint` sem erro.
- [ ] **Step 5: Commit.** `feat(cobranca): cliente da API do Asaas, variáveis e simulador (E3-01)`.

---

### Task 3 (E3-02a): Regras puras: período, proporcional, dias úteis, status e a máquina da E2

**Files:**
- Create: `src/modules/cobranca/regras/periodo.ts`, `src/modules/cobranca/regras/dias-uteis.ts`, `src/modules/cobranca/regras/status.ts`.
- Modify: `src/modules/assinatura/maquina.ts` (E2).
- Test: `src/modules/cobranca/regras/{periodo,dias-uteis,status}.test.ts`, `src/modules/assinatura/maquina.test.ts`.

**Interfaces:**
- Consumes: `CATALOGO`, `Plano` (`src/modules/planos/catalogo.ts`), `somarDias` (`src/modules/pacientes/datas.ts:53`), `SituacaoDoCiclo`, `proximoPasso` (E2 Task 2).
- Produces (`periodo.ts`): `CICLOS = ['mensal','anual'] as const`, `type Ciclo`; `FORMAS = ['cartao','pix','boleto'] as const`, `type Forma`; `ANTECEDENCIA_DA_RENOVACAO_DIAS = 10`; `VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS = 3`; `MAX_PARCELAS = 3`; `VALOR_MINIMO_COBRANCA_CENTAVOS = 500`; `precoDoCiclo(plano: Plano, ciclo: Ciclo): number`; `adicionarCiclo(iso: string, ciclo: Ciclo): string` (mesmo dia do mês ou do ano seguinte; sem esse dia, o último do mês: 31/01 → 28/02, 29/02/2028 → 28/02/2029); `subtrairCiclo(iso, ciclo): string`; `diferencaProporcional(i: { planoAtual: Plano; planoNovo: Plano; ciclo: Ciclo; periodoFim: string; hoje: string }): number` (`floor((novo − atual) × (periodoFim − hoje) / (periodoFim − subtrairCiclo(periodoFim)))`, em dias corridos; 0 quando o novo não é maior); `periodoAposPagamento(i: { estado: EstadoAssinatura; periodoFim: string | null; ciclo: Ciclo; hoje: string }): string` (Decisão 4).
- Produces (`dias-uteis.ts`): `DIAS_UTEIS_DE_COMPENSACAO = 3`; `pascoa(ano: number): string` (algoritmo de Meeus/Jones/Butcher); `feriadosBancarios(ano: number): ReadonlySet<string>` (Decisão 18); `ehDiaUtil(iso: string): boolean`; `somarDiasUteis(iso: string, n: number): string`.
- Produces (`status.ts`): `STATUS_DA_COBRANCA` (os 7 da Task 1), `type StatusDaCobranca`; `statusDoAsaas(c: Pick<CobrancaAsaas, 'status' | 'excluida'>): StatusDaCobranca | null` (`CONFIRMED`, `RECEIVED`, `RECEIVED_IN_CASH` → `paga`; `OVERDUE` → `vencida`; `REFUNDED` → `estornada`; `PENDING`, `AWAITING_RISK_ANALYSIS` → `pendente`; `deleted` → `cancelada`; o resto → `null`, a confirmar no sandbox); `podeIrPara(atual: StatusDaCobranca, novo: StatusDaCobranca): boolean` (Decisão 9).
- Produces (`maquina.ts`, mudança da E2): `SituacaoDoCiclo` ganha `renovacaoCancelada: boolean`; o `regras` de `proximoPasso` ganha `compensacaoAte: string | null`. Regras novas:
  - `ativa` com `renovacaoCancelada` e `hoje > periodoFim` → `so_exportar` (bloqueante), no lugar de `em_atraso`.
  - Transição bloqueante que sai de `teste` ou de `em_atraso` com `compensacaoAte` não nulo e `hoje ≤ compensacaoAte` → `para = null` (não é "segurada pelo modo"; não vai ao resumo como segurada).
  - Tudo o mais da tabela da E2 fica igual. Os chamadores da E2 passam `renovacaoCancelada: false` e `compensacaoAte: null` até a Task 6.
- [ ] **Step 1: Testes que falham** (as tabelas são a especificação):
  - `adicionarCiclo`: `('2027-01-31','mensal') → '2027-02-28'`, `('2028-01-31','mensal') → '2028-02-29'`, `('2027-12-15','mensal') → '2028-01-15'`, `('2028-02-29','anual') → '2029-02-28'`, `('2027-03-01','anual') → '2028-03-01'`.
  - `diferencaProporcional` (**Review Focus 3**): Essencial → Consultório, mensal, fim `'2027-02-28'` (início 28/01), hoje `'2027-02-14'` → `2000`; Consultório → Completo, mensal, fim `'2028-03-10'`, hoje `'2028-02-25'` (período de 29 dias) → `2413`; Essencial → Consultório, anual, fim `'2028-03-01'`, hoje `'2027-09-01'` (366 dias, restam 182) → `19890`; Essencial → Consultório, mensal, fim `'2027-01-15'`, hoje `'2026-12-31'` → `1935`; Completo → Essencial → `0`; no último dia do período (hoje = fim) → `0`.
  - `periodoAposPagamento`: `ativa` com fim `'2027-02-10'`, mensal → `'2027-03-10'`; `em_atraso` com fim `'2027-02-10'`, pago em `'2027-02-14'` → `'2027-03-10'`; `teste`, hoje `'2027-01-20'`, anual → `'2028-01-20'`; `so_exportar`, hoje `'2027-05-02'`, mensal → `'2027-06-02'`.
  - `pascoa`: 2027 → `'2027-03-28'`, 2028 → `'2028-04-16'`. `feriadosBancarios(2027)` contém `'2027-02-08'`, `'2027-02-09'`, `'2027-03-26'`, `'2027-05-27'`, `'2027-11-20'` e `'2027-12-31'`.
  - `somarDiasUteis` (**Review Focus 4**): `('2027-02-05', 3) → '2027-02-12'` (Carnaval); `('2027-01-08', 3) → '2027-01-13'` (sábado e domingo); `('2027-12-29', 3) → '2028-01-04'` (31/12 e 01/01).
  - `podeIrPara`: `paga → vencida` falso; `paga → estornada` verdadeiro; `cancelada → paga` verdadeiro; `pendente → criando` falso; `estornada → paga` falso.
  - `maquina.test.ts`: `ativa` com renovação cancelada, `periodoFim` ontem, bloqueio liberado → `so_exportar`; o mesmo sem a marca → `em_atraso` (como na E2); `em_atraso` no dia 8 com `compensacaoAte = hoje` → `para: null`, `seguradaPeloModo: null`; com `compensacaoAte` ontem → `so_exportar`; `teste` no dia 31 com compensação futura → `para: null`. Os casos da E2 continuam passando.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/cobranca/regras src/modules/assinatura/maquina.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** as três unidades e a mudança da máquina, sem banco, relógio nem `Date.now()`. Datas como `AAAA-MM-DD` e diferença de dias por `Date.UTC`.
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/modules/assinatura` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): período, proporcional, dias úteis e renovação cancelada na máquina (E3-02)`.

---

### Task 4 (E3-02b): Webhook do Asaas, job do evento e aplicação do pagamento

**Files:**
- Create: `src/app/api/webhooks/asaas/route.ts`, `src/modules/cobranca/webhook.ts`, `src/modules/cobranca/eventos-job.ts`, `src/modules/cobranca/aplicar.ts`, `src/modules/cobranca/textos.ts`, `src/worker/cobranca.ts`.
- Modify: `src/jobs/queues.ts`, `src/worker/index.ts` (uma chamada a `registrarFilasDaCobranca`), `src/email/types.ts`, `src/email/templates.tsx`, `src/app/api/mesma-origem-rotas.test.ts:24` (motivo de `webhooks`: "chamada dos provedores (WhatsApp e Asaas): sem cookie; confere a assinatura ou o token"), o teste da guarda do marcador da E2 (`src/modules/assinatura/motor.test.ts`).
- Test: `src/modules/cobranca/webhook.test.ts`, `src/modules/cobranca/aplicar.test.ts`, `src/modules/cobranca/eventos-job.test.ts`, `src/app/api/webhooks/asaas/route.test.ts`, `src/email/render.test.ts`.

**Interfaces:**
- Consumes: Task 1 (tabelas e colunas), Task 2 (`ClienteAsaas`, `CobrancaAsaas`, `configDoAsaas`), Task 3 (`statusDoAsaas`, `podeIrPara`, `periodoAposPagamento`), da E2 `ligarMarcadorDoMotor(tx)` (importar de onde a E2 a definiu, Task 3 da E2), `FUSO_DA_COBRANCA`, `emailsDaNutri` (`src/modules/agenda/aviso-nutri.ts:19`), `enqueueEmail(msg, { tenantId, tx })` (`src/email/queue.ts:15`), `lerCorpoLimitado` (`src/lib/corpo.ts:15`).
- Produces:
  - `tokenConfere(recebido: string, esperado: string): boolean`: `timingSafeEqual` entre os SHA-256 dos dois (tempo constante também no tamanho; o `safeEqual` de `src/lib/crypto.ts:18` sai cedo quando os tamanhos diferem).
  - `receberWebhookAsaas(req: Request, o: { token: string | undefined; db?: Db; enfileirar?: (eventoId: string, tx: Tx) => Promise<void> }): Promise<Response>`. Sem token configurado → 404. Cabeçalho `asaas-access-token` ausente ou diferente → 401 `{ erro: 'Não autorizado.' }` (log só do motivo). Corpo > 64 KB → 413. JSON inválido ou sem `id`/`event` string → 400. Senão, numa transação do contexto vazio, `insert into asaas_eventos (id, evento, recurso_id, cliente_id) … on conflict do nothing returning`. Só se inseriu, enfileira `asaas-evento` `{ eventoId }` na mesma transação (`boss.send` com `fromDrizzle(tx, sql)` e `singletonKey: eventoId`, molde `src/modules/notificacoes/whatsapp/webhook.ts:91`). Responde 200 `{ ok: true }` também no repetido e no evento desconhecido. `getBoss()` sobe antes da transação.
  - Rota `POST` em `src/app/api/webhooks/asaas/route.ts`, com `export const dynamic = 'force-dynamic'`, que chama `receberWebhookAsaas(req, { token: getEnv().ASAAS_WEBHOOK_TOKEN })`. Sem GET.
  - `tenantDoClienteAsaas(db: Db, ambiente: AmbienteAsaas, clienteId: string): Promise<string | null>` (lê `tenants` no contexto vazio; `eventos-job.ts` entra na lista da regra 1 do `CLAUDE.md` na Task 12).
  - `processarEventoAsaas(data: { eventoId: string }, deps: { db: Db; asaas: ClienteAsaas; ambiente: AmbienteAsaas; agora: Date; enfileirar?: (msg: EmailMessage, tx: Tx) => Promise<unknown> }): Promise<'aplicado' | 'ignorado' | 'sem_consultorio' | 'ja_processado'>`. Lê o evento (já com `processado_em` → `ja_processado`). `PAYMENT_*` → `lerCobranca(recurso_id)` **fora** da transação; `INVOICE_*` → `notasDoPagamento`/leitura da nota; outros → `ignorado`. Resolve o tenant pelo `customer`; sem tenant → `sem_consultorio`. Aplica em `withTenant({ tenantId, role: 'worker' })` e marca `processado_em`/`resultado` no fim (contexto vazio, depois do commit da aplicação; a reaplicação é idempotente).
  - `aplicarSituacaoDaCobranca(tx: Tx, tenantId: string, c: CobrancaAsaas, agora: Date, deps: { ambiente; enfileirar? }): Promise<'pago' | 'mudou' | 'sem_mudanca' | 'duplicidade' | 'desconhecida'>`. Usada pelo job e pela conciliação (Task 6). Passos: `select … from tenants … for no key update` (como o motor da E2); acha a cobrança por `(ambiente, asaas_id)`, ou pela `referencia` (= `cobrancas.id`) e então grava o `asaas_id`, ou, para cobrança de assinatura do Asaas desconhecida (`c.assinaturaId` = `tenants.asaas_assinatura_id`), cria a linha `periodo` com `plano = coalesce(plano_proximo, plano)`, `ciclo = 'mensal'`, `forma = 'cartao'` e o vencimento do Asaas; `statusDoAsaas` + `podeIrPara`; UPDATE da cobrança `… where status = <lido> returning` (só quem muda segue). Quando vira `paga`:
    - `tipo = 'periodo'`: `ligarMarcadorDoMotor(tx)`; `assinatura_estado = 'ativa'` (de `teste`, `ativa`, `em_atraso`, `so_exportar` e `encerrada` sem eliminação); `plano` da cobrança (o `P0001` do Essencial que não cabe vira `consultorio` com `assinatura_plano_proximo = 'essencial'`, Decisão 15; `savepoint` em volta do UPDATE); `assinatura_periodo_fim = periodoAposPagamento(...)`; `assinatura_ciclo`/`assinatura_forma` da cobrança; `assinatura_estado_em = agora` e `assinatura_ciclo_ref` = hoje em Brasília **só se o estado mudou** (regra da E2); `assinatura_primeiro_pagamento_em` se nulo; limpa os `*_proximo` aplicados; e-mail `pagamento_confirmado` para cada nutricionista. Exceções: Decisões 9 e 22 (`duplicidade = true`, sem mudar a assinatura), `pausada` (estende o período e continua pausada) e `isenta` (só registra).
    - `tipo = 'diferenca'`: `plano` = o da cobrança (com o marcador); nada muda no período; no mensal em cartão, `atualizarAssinatura(asaas_assinatura_id, { valorCentavos })` vai por um job depois do commit (`asaas-assinatura-valor`, chamada externa fora da transação).
    - Quando vira `estornada` (Decisão 16): `estornado_em`; no `periodo`, `assinatura_renovacao_cancelada_em = agora` e `assinatura_periodo_fim` = hoje em Brasília (com o marcador), e o cancelamento da assinatura do Asaas vai para a conciliação; e-mail `cobranca_estornada`. Chargeback e status desconhecido → `desconhecida`, sem mudar nada.
    - Toda transação que paga também enfileira `asaas-nota` `{ tenantId, cobrancaId }` (o handler é da Task 9).
  - `MSG_COBRANCA` em `textos.ts`: todos os textos desta entrega (telas, e-mails e erros). As Tasks 5 a 10 leem daqui e nenhuma trilha cria outro arquivo de texto. Os textos citados nas tasks seguintes são escritos aqui nesta tarefa.
  - **Todos os e-mails novos** (para as trilhas não disputarem `types.ts` e `templates.tsx`): `cobranca_gerada` `{ para; consultorio; valor: string; vencimento: string; forma: Forma; link: string }`, `pagamento_confirmado` `{ para; consultorio; valor; periodoAte: string; link }`, `cobranca_estornada` `{ para; consultorio; valor }`, `troca_nao_aplicada` `{ para; consultorio; plano: string; motivo: string }`, `renovacao_cancelada` `{ para; consultorio; ate: string }`. O `resumo_assinaturas` da E2 ganha `pagaram: { nome: string; valor: string; forma: string }[]` e `falhasDaCobranca: { nome: string; motivo: string }[]` (só nome do consultório). Os assuntos: "Sua cobrança do NutriDeby está disponível", "Pagamento do NutriDeby confirmado", "Estorno registrado no NutriDeby", "A troca de plano do NutriDeby não foi feita", "A renovação do NutriDeby foi cancelada". `link` = `${APP_URL}/conta/pagamento`.
  - Filas em `QUEUES`: `asaas-evento` `{ retryLimit: 5, retryDelay: 60, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 }`; `asaas-nota` `{ retryLimit: 3, retryDelay: 300, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 }`; `asaas-assinatura-valor` `{ retryLimit: 3, retryDelay: 300, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 }`; `cobranca-renovacao` `{ retryLimit: 2, retryDelay: 600, expireInSeconds: 1800 }` (agendada `'0 7 * * *'`); `cobranca-conciliacao` `{ retryLimit: 1, retryDelay: 300, expireInSeconds: 1500 }` (agendada `'30 * * * *'`), tudo com `tz: 'America/Sao_Paulo'`. O handler de `asaas-assinatura-valor` (chama `atualizarAssinatura` com o preço do plano atual da conta, idempotente) e o de `asaas-evento` são desta tarefa. Os de renovação e conciliação vêm na Task 6 e o da nota na Task 9; aqui as filas ficam só declaradas, sem agenda.
  - `registrarFilasDaCobranca(boss: PgBoss, deps: { getDb: () => Db; env: WorkerEnv }): Promise<void>` em `src/worker/cobranca.ts`. Sem `configDoAsaas` (`null`), não registra nenhum handler e desagenda as filas (molde do Google, `src/worker/index.ts:395-396`).
  - **Guarda do marcador:** o teste da E2 que acha `app.assinatura_motor` passa a conferir também a lista fechada de quem chama `ligarMarcadorDoMotor(`: `src/modules/assinatura/motor.ts` e `src/modules/cobranca/aplicar.ts`.
- [ ] **Step 1: Testes que falham.**
  - `webhook.test.ts`: sem token → 404; sem cabeçalho → 401; token errado do mesmo tamanho e de outro tamanho → 401; corpo de 65 KB → 413; `{` → 400; sem `id` → 400; o certo → 200, uma linha em `asaas_eventos` e um job; **o mesmo corpo de novo** → 200, nenhuma linha nova e nenhum job; evento `SUBSCRIPTION_CREATED` → 200 e linha gravada; `tokenConfere` usa `timingSafeEqual` (espião) nos dois tamanhos; o log não leva o token nem o corpo.
  - `route.test.ts`: o POST real com `ASAAS_WEBHOOK_TOKEN` do teste devolve 200, e o GET dá 405.
  - `aplicar.test.ts` (com `makeDb`, `novoTenant` e o simulador):
    - `teste → ativa`: PIX da tela pago → `ativa`, `periodo_fim` = hoje + 1 mês, `ciclo_ref` = hoje, `primeiro_pagamento_em` gravado e um `pagamento_confirmado` por nutricionista.
    - **Review Focus 1:** `CONFIRMED` depois `RECEIVED` da mesma cobrança → o período estende uma vez; `OVERDUE` depois do `RECEIVED` → continua `paga`; o mesmo evento processado duas vezes → `ja_processado`; dois jobs concorrentes da mesma cobrança (`Promise.allSettled`) → uma só extensão.
    - **Review Focus 2:** conta em `so_exportar` paga → `ativa` na hora, e `acessoDoConsultorio` (E2) dá `aberto`; conta `encerrada` sem eliminação → `ativa`; com `dados_eliminados_em` → continua `encerrada` e `duplicidade = true`; cobrança `cancelada` paga com a conta `ativa` → `duplicidade = true` e período intacto; cobrança `cancelada` paga com a conta em `so_exportar` → reabre.
    - `renovação em atraso`: `em_atraso` com fim `'2027-02-10'`, pago em 14/02 → fim `'2027-03-10'`.
    - `Essencial que não cabe`: 31 ativos na confirmação → `ativa`/`consultorio` e `plano_proximo = 'essencial'`.
    - `diferença`: paga → `plano` novo, período igual e um job `asaas-assinatura-valor` no mensal em cartão.
    - `estorno do período`: → `estornada`, renovação cancelada, `periodo_fim` = hoje e `cobranca_estornada`; o motor no dia seguinte (bloqueio liberado) leva a `so_exportar`.
    - `chargeback` → `desconhecida`, nada muda. `pausada` paga → continua `pausada` com o período estendido.
  - `eventos-job.test.ts`: cliente desconhecido → `sem_consultorio`; o job lê o Asaas antes de abrir a transação (o simulador registra a ordem); o `asaas-nota` é enfileirado só quando paga.
  - Guarda do marcador: um arquivo novo que chama `ligarMarcadorDoMotor` quebra o teste.
  - `render.test.ts`: cada tipo novo renderiza sem `undefined`, e o resumo com `pagaram` e `falhasDaCobranca` vazios não mostra as seções.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/cobranca/webhook.test.ts src/modules/cobranca/aplicar.test.ts src/modules/cobranca/eventos-job.test.ts src/app/api/webhooks src/email/render.test.ts src/modules/assinatura/motor.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** webhook, rota, job, aplicação, textos, e-mails, filas e `src/worker/cobranca.ts`.
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/jobs src/worker src/app/api/mesma-origem-rotas.test.ts` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): webhook do Asaas idempotente e pagamento que move a assinatura (E3-02)`.

---

### Task 5 (E3-03): Tela de pagamento: plano, ciclo e forma

**Files:**
- Create: `src/app/conta/pagamento/{page.tsx,actions.ts,formulario.tsx,arquivar-actions.ts}`, `src/app/conta/pagamento/secao-troca.tsx`, `src/app/conta/pagamento/secao-renovacao.tsx`, `src/app/conta/pagamento/historico.tsx` (as três últimas devolvem `null`; as Tasks 7, 8 e 9 as preenchem), `src/modules/cobranca/pagamento.ts`, `src/modules/cobranca/cabe.ts`, `src/modules/cobranca/documento.ts`, `src/modules/plataforma/assinatura-asaas.ts`.
- Modify: `src/modules/assinatura/acesso.ts` (`ROTAS_DO_SO_EXPORTAR`, E2), `src/app/conta/exportacao-completa/page.tsx` (E2: link "Pagar para reabrir o acesso"), `src/app/painel/configuracoes/plano/page.tsx` (E1: troca "Para mudar de plano, fale com o suporte" pelo link "Pagar ou trocar de plano"), `src/modules/plataforma/cobranca.ts` (`PAGAMENTO_DISPONIVEL = true`), `e2e/painel-rotas.ts`.
- Test: `src/modules/cobranca/pagamento.test.ts`, `src/modules/cobranca/cabe.test.ts`, `src/modules/cobranca/documento.test.ts`, `src/app/conta/pagamento/page.test.ts`, `src/lib/session-rules.test.ts`.

**Interfaces:**
- Consumes: Tasks 1–4, `requireNutri(path, { permitirDpaPendente: true })` (`src/lib/tenant-session.ts:28`), `pacientesAtivos` (`src/modules/planos/limite.ts:39`), `arquivarPaciente(ctx, patientId, db)` (`src/modules/pacientes/lgpd.ts:71`), `normalizarCpf`/`cpfValido` (`src/modules/pacientes/cpf.ts:8,21`), `LIMITE_PACIENTES_ESSENCIAL`.
- Produces:
  - `PAGAMENTO_PATH = '/conta/pagamento'` (em `acesso.ts`, junto da `EXPORTACAO_COMPLETA_PATH` da E2) e a entrada em `ROTAS_DO_SO_EXPORTAR` (resolve a menor 19 da revisão da E2). A página fica fora do layout do painel pelo mesmo motivo da Decisão 10 da E2.
  - `documento.ts`: `normalizarDocumento(s: string): { tipo: 'cpf' | 'cnpj'; digitos: string } | null` e `cnpjValido(digitos: string): boolean`.
  - `cabe.ts`: `ajustesParaOPlano(tx: Tx, tenantId: string, plano: Plano): Promise<{ pacientesAMais: number; recepcaoAtiva: number }>` (Essencial: `pacientesAtivos − 30`, mínimo 0; fora do Completo: `equipe_membros` com `desativada_em is null`); `pacientesAtivosDoConsultorio(ctx: TenantContext): Promise<{ id: string; nome: string }[]>` (só nome, a mesma leitura da lista de pacientes, sem `auditRead`, regra 8 do `CLAUDE.md`).
  - `assinatura-asaas.ts` (contexto vazio; a regra 1 do `CLAUDE.md` ganha o arquivo na Task 12): `gravarClienteAsaas(db: Db, tenantId: string, c: { ambiente: AmbienteAsaas; clienteId: string }): Promise<void>`, `gravarAssinaturaAsaas(db: Db, tenantId: string, assinaturaId: string | null): Promise<void>` e `limparAgendamento(db: Db, tenantId: string): Promise<void>` (zera os três `assinatura_*_proximo`). São o único caminho, fora de `aplicar.ts`, para os jobs e as telas mexerem nessas colunas.
  - `pagamento.ts`:
    - `type PedidoDePagamento = { plano: Plano; ciclo: Ciclo; forma: Forma; parcelas: number; documento?: string; nomeNaNota?: string }`.
    - `iniciarPagamento(ctx: TenantContext, p: PedidoDePagamento, deps?: { db?; asaas?: ClienteAsaas | null; ambiente?; agora? }): Promise<{ ok: true; cobrancaId: string } | { erro: string; pacientesAMais?: number }>`. Só `nutri`, nos estados `teste`, `so_exportar`, `em_atraso` sem cobrança aberta e `ativa` sem período (Decisão 21: a de ciclo nulo da admin pode pagar para sair do "sem cobrança"). Valida `parcelas` (1 fora do anual em cartão; 1 a 3 no anual em cartão) e o Essencial (`pacientesAMais > 0` → erro com a contagem, §12.8). Sem cliente no ambiente atual, exige o documento válido e cria o cliente (nome = `nomeNaNota` ou `nomeExibicao`, e-mail da nutricionista, `referencia` = `tenantId`). Cancela a `periodo` aberta anterior (Decisão 10). Insere a cobrança `criando` (`vencimento` = hoje + 3) e só depois chama o Asaas com `referencia` = `cobrancas.id`: mensal em cartão → `criarAssinatura` (`proximoVencimento` = hoje) e a primeira de `cobrancasDaAssinatura`; anual em cartão → `criarCobranca('CREDIT_CARD', parcelas)`; PIX e boleto → `criarCobranca`. Grava `pendente` com o `asaas_id` e o `link_fatura` e, no cartão mensal, `tenants.asaas_assinatura_id` por `gravarAssinaturaAsaas`. Em `tempo_esgotado`, a linha fica `criando` e a resposta é `MSG_COBRANCA.confirmando`; a conciliação (Task 6) a recupera pela referência. Em `recusado`, a linha vai a `falhou` e a resposta é `MSG_COBRANCA.recusada`.
    - `cobrancaAberta(ctx): Promise<{ id; tipo; forma; valorCentavos; vencimento; linkFatura; status } | null>` e `pixDaCobranca(ctx, cobrancaId): Promise<{ imagemBase64; copiaECola } | null>` (só da própria cobrança aberta de PIX).
  - Página `/conta/pagamento` (`requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true })`; título "Plano e cobrança"; link "Voltar ao painel" só com o acesso `aberto`):
    - Sem `configDoAsaas`: "O pagamento pelo NutriDeby está indisponível no momento." No sandbox, em todo estado: "Ambiente de testes do Asaas: nada é cobrado de verdade."
    - `isenta`: "Seu consultório não paga pelo NutriDeby." `pausada`: "A assinatura está pausada. Fale com o suporte do NutriDeby."
    - Com cobrança aberta: valor, vencimento e forma. PIX: a imagem (`<img src="data:image/png;base64,…">`, que a CSP já aceita), o "copia e cola" num `<input readOnly>` e "Assim que o pagamento for confirmado, o acesso é liberado. Atualize esta página." Cartão e boleto: o link "Abrir a fatura no Asaas" (`target="_blank" rel="noopener noreferrer"`, Decisão 1).
    - Formulário (sem cobrança aberta): plano (três opções com `CATALOGO` e o preço do ciclo), ciclo ("Mensal" / "Anual: paga 10 meses"), forma ("Cartão de crédito", "PIX", "Boleto"), parcelas ("1x", "2x sem acréscimo", "3x sem acréscimo"; só no anual em cartão, com o valor de cada uma) e, sem cliente no ambiente, "CPF ou CNPJ de quem paga" e "Nome ou razão social para a nota fiscal". No teste: "Ao pagar agora, o plano começa hoje. Seu teste termina em {data}." Botão "Gerar a cobrança". Formulário sem JS, `<select defaultValue>`, com o estado da action.
    - **Essencial com mais de 30 ativos (§12.8):** a opção mostra "O plano Essencial permite 30 pacientes ativos. Arquive {n} para escolher este plano.", com a lista (nome e botão "Arquivar" por paciente, `arquivarPacienteAction(patientId)` em `arquivar-actions.ts`, que chama `arquivarPaciente`). A opção fica desabilitada até caber, e a action recusa do mesmo jeito.
    - Ordem: situação, cobrança aberta ou formulário, `<SecaoTroca/>`, `<SecaoRenovacao/>`, `<Historico/>`.
  - `pagarAction(_prev, form: FormData): Promise<EstadoDoPagamento>` e `arquivarPacienteAction(patientId: string): Promise<void>`, ambas com `requireNutri` antes de tudo.
- [ ] **Step 1: Testes que falham.**
  - `pagamento.test.ts` (simulador): PIX no teste cria o cliente uma vez (o segundo pedido reaproveita) e uma cobrança `pendente` com vencimento hoje + 3; anual em cartão em 3x manda `installmentCount: 3` e `totalValue: 899`; parcelas 2 no PIX dão erro; Essencial com 31 ativos dá o erro com `pacientesAMais: 1` e nada no Asaas; **prazo esgotado** → linha `criando`, `MSG_COBRANCA.confirmando`, e um segundo pedido não cria outra (índice da Task 1) e devolve a mesma mensagem; `recusado` → `falhou`; pedir PIX com um boleto aberto cancela o boleto no Asaas e cria o PIX; a `recepcao` é recusada; CPF inválido → "Confira o CPF ou CNPJ."; o documento não aparece em nenhuma linha do banco (busca pelo texto em `cobrancas`, `tenants` e `audit_log`).
  - `cabe.test.ts`: 31 ativos → `pacientesAMais: 1` para o Essencial e `0` para o Consultório; uma recepção ativa → `recepcaoAtiva: 1` para o Consultório e `0` para o Completo.
  - `documento.test.ts`: CPF e CNPJ válidos e inválidos, com e sem pontuação.
  - `page.test.ts`: o sandbox mostra o aviso; `isenta` não mostra formulário nem "R$"; a cobrança PIX aberta mostra a imagem e o copia e cola; o anual mostra "3x sem acréscimo" só com o cartão; o Essencial com 31 ativos mostra a lista e a opção desabilitada; a recepção não abre.
  - `session-rules.test.ts`: `nutri` + `so_exportar` em `PAGAMENTO_PATH` dá `'ok'`.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/cobranca/pagamento.test.ts src/modules/cobranca/cabe.test.ts src/modules/cobranca/documento.test.ts src/app/conta/pagamento src/lib/session-rules.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** módulos, página, actions e os três componentes vazios.
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/painel/rotas-axe.test.ts src/app/formularios-post.test.ts src/app/formularios-reset.test.ts src/app/painel/configuracoes/plano` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): tela de pagamento com plano, ciclo e forma (E3-03)`.

---

### Task 6 (E3-04): Renovação 10 dias antes, conciliação e compensação do boleto no motor

**Files:**
- Create: `src/modules/cobranca/renovacao.ts`, `src/modules/cobranca/conciliacao.ts`, `src/modules/cobranca/compensacao.ts`.
- Modify: `src/worker/cobranca.ts` (handlers e agenda de `cobranca-renovacao` e `cobranca-conciliacao`), `src/modules/assinatura/motor.ts` (E2: passa `renovacaoCancelada` e `compensacaoAte`), `src/modules/assinatura/acesso-guarda.test.ts` (E2: `renovacao.ts` e `conciliacao.ts` leem `tenants.status` e entram na lista com a decisão "só o status: a cobrança e a conciliação continuam em só exportar e encerrada, para o pagamento reabrir a conta").
- Test: `src/modules/cobranca/renovacao.test.ts`, `src/modules/cobranca/conciliacao.test.ts`, `src/modules/assinatura/motor.test.ts`.

**Interfaces:**
- Consumes: Tasks 1–4, `ajustesParaOPlano` (Task 5), `rodarMotor` (E2).
- Produces:
  - `compensacaoDoBoleto(tx: Tx, ambiente: AmbienteAsaas): Promise<string | null>`: o maior `vencimento` de `cobrancas` `boleto` com status `pendente` ou `vencida` do tenant da transação, mais `DIAS_UTEIS_DE_COMPENSACAO` por `somarDiasUteis`, ou `null`. No motor, chamada dentro da transação de cada conta. Sem Asaas configurado, o motor passa `null`.
  - `rodarRenovacoes(db: Db, agora: Date, deps: { asaas: ClienteAsaas; ambiente: AmbienteAsaas; enfileirar? }): Promise<{ criadas: number; atualizadas: number; trocasRecusadas: number; falhas: { tenantId: string; nome: string }[] }>`. Contas `ativa` ou `em_atraso` com `periodo_fim`, `ciclo` e `forma` gravados, sem `renovacao_cancelada_em`, `status = 'ativa'` e o cliente no ambiente atual. Para cada uma, numa transação `withTenant` `worker`, quando `hoje ≥ periodo_fim − 10`:
    - Troca agendada (`*_proximo`): confere `ajustesParaOPlano`. Se não couber, chama `limparAgendamento` (Task 5), manda `troca_nao_aplicada` com o motivo ("O consultório tem {n} pacientes ativos, e o plano Essencial permite 30." ou "A recepção precisa estar desativada para sair do Consultório Completo.") e segue com o plano atual (Decisão 14).
    - PIX, boleto ou anual em cartão: sem `periodo` aberta, cria a cobrança (vencimento = `max(periodo_fim, hoje + 3)`, plano, ciclo e forma da renovação; no anual em cartão, as `parcelas` da última `periodo` paga) pelo mesmo caminho "insere `criando`, chama o Asaas, grava `pendente`" da Task 5, e manda `cobranca_gerada`.
    - Mensal em cartão: só com troca de plano, `atualizarAssinatura` com o preço novo. Mudança para outra forma ou para o anual: `cancelarAssinatura` e a cobrança da nova forma. Mudança do PIX ou boleto para o mensal em cartão: `criarAssinatura` com `proximoVencimento = periodo_fim`. O id da assinatura é gravado ou limpo por `gravarAssinaturaAsaas`.
    - Erro numa conta: nome do erro no log, a conta vai a `falhas` e o laço segue.
  - `rodarConciliacao(db: Db, agora: Date, deps: { asaas; ambiente; enfileirar? }): Promise<{ conferidas: number; aplicadas: number; recuperadas: number; canceladas: number; eventosApagados: number }>`, que faz, de hora em hora:
    - Relê no Asaas cada cobrança `pendente` ou `vencida` do ambiente e aplica `aplicarSituacaoDaCobranca` (Decisão 8).
    - Recupera a `criando` com mais de 10 minutos por `buscarCobrancaPorReferencia`: achou → `pendente` com o `asaas_id`; não achou e tem mais de 30 minutos → `falhou`.
    - Para a assinatura do Asaas de quem cancelou a renovação ou teve estorno e ainda tem `asaas_assinatura_id`, chama `cancelarAssinatura` e limpa o id por `gravarAssinaturaAsaas(db, tenantId, null)`.
    - Cancela no Asaas a `diferenca` aberta depois de `somarDiasUteis(vencimento, 3)`.
    - Apaga `asaas_eventos` com mais de 90 dias (Decisão 25).
    - Reenfileira `asaas-nota` da `paga` sem `nota_status` há mais de 1 hora.
  - Agenda: `cobranca-renovacao` às 07:00, `cobranca-conciliacao` aos :30 de cada hora.
- [ ] **Step 1: Testes que falham** (simulador e relógio passado como parâmetro):
  - `renovação PIX`: conta `ativa` mensal PIX com fim `'2027-03-10'`: nada em 27/02; em 28/02 uma cobrança com vencimento `'2027-03-10'` e um `cobranca_gerada`; a segunda execução do dia não cria outra; o job parado de 28/02 a 05/03 cria em 05/03 com vencimento 10/03.
  - `renovação cancelada` e `ativa` sem ciclo (Decisão 21): nada é criado.
  - `anual em cartão`: as parcelas da última paga (3) vão na nova.
  - `descer`: `plano_proximo = 'essencial'` com 30 ativos → a cobrança sai a 4990; com 31 → sai a 8990, o agendamento é limpo e um `troca_nao_aplicada` é enviado.
  - `mensal em cartão com troca`: um `PUT` com o valor novo e nenhuma cobrança criada pelo sistema.
  - `conciliação`: um pagamento feito no simulador sem webhook é aplicado na rodada seguinte; a `criando` órfã é recuperada pela referência e a perdida vira `falhou`; a assinatura de quem cancelou é apagada no Asaas; o evento de 91 dias some e o de 89 fica.
  - `motor.test.ts` (**Review Focus 4**): conta `em_atraso` com fim `'2027-01-29'` e um boleto pendente vencendo em `'2027-02-05'`, com bloqueio liberado: em 06/02 (dia 8) e em 12/02 continua `em_atraso`; em 13/02 vai a `so_exportar`. Sem o boleto, vai no dia 8. Com a renovação cancelada e o período vencido, vai a `so_exportar` e não a `em_atraso`.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/cobranca/renovacao.test.ts src/modules/cobranca/conciliacao.test.ts src/modules/assinatura/motor.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** os três módulos, os handlers e a leitura do motor.
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/modules/assinatura src/jobs src/worker` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): renovação 10 dias antes, conciliação e compensação do boleto (E3-04)`.

---

### Task 7 (E3-05): Troca de plano com o proporcional

**Files:**
- Create: `src/modules/cobranca/troca.ts`, `src/modules/plataforma/renovacao.ts`, `src/app/conta/pagamento/troca-actions.ts`.
- Modify: `src/app/conta/pagamento/secao-troca.tsx` (Task 5).
- Test: `src/modules/cobranca/troca.test.ts`, `src/modules/plataforma/renovacao.test.ts`, `src/app/conta/pagamento/secao-troca.test.tsx`.

**Interfaces:**
- Consumes: `diferencaProporcional`, `precoDoCiclo`, `VALOR_MINIMO_COBRANCA_CENTAVOS` (Task 3), o caminho de criação da Task 5, `ajustesParaOPlano` e `limparAgendamento` (Task 5). Esta tarefa não chama `ligarMarcadorDoMotor`: a troca sem cobrança grava no contexto vazio.
- Produces:
  - `previaDaTroca(ctx: TenantContext, plano: Plano, hoje: string): Promise<{ tipo: 'subir'; diferencaCentavos: number; semCobranca: boolean } | { tipo: 'descer'; ajustes: { pacientesAMais: number; recepcaoAtiva: number }; naRenovacaoEm: string } | { erro: string }>`. Só `ativa` com período, ciclo e forma. Com qualquer cobrança aberta: `{ erro: MSG_COBRANCA.trocaComCobrancaAberta }` ("Há uma cobrança em aberto de {valor}, com vencimento em {data}. A troca de plano fica disponível depois que ela for paga.", Decisão 11).
  - `subirDePlano(ctx, i: { plano: Plano; forma: Forma; parcelas: number }, deps?): Promise<{ ok: true; cobrancaId: string | null } | { erro: string }>`. Cria a `diferenca` (vencimento hoje + 3; parcelas 1 a 3 só no cartão). Com a diferença abaixo do mínimo, aplica o plano na hora sem cobrança (Decisão 12) por `aplicarPlanoSemCobranca`.
  - `src/modules/plataforma/renovacao.ts` (contexto vazio, depois de `requireNutri`; a regra 1 do `CLAUDE.md` ganha o arquivo): `agendarNaRenovacao(db: Db, i: { tenantId; userId; plano?: Plano; ciclo?: Ciclo; forma?: Forma; agora: Date }): Promise<{ ok: true } | { erro: string }>` (grava `assinatura_*_proximo`; descer exige `ajustesParaOPlano` zerado, senão `{ erro }` com a lista do que ajustar, §8) e `desfazerAgendamento(db, { tenantId; userId }): Promise<void>` (chama `limparAgendamento`); `aplicarPlanoSemCobranca(db, { tenantId; plano }): Promise<void>`.
  - Seção "Trocar de plano" (`secao-troca.tsx`, só em `ativa` com período): para subir, "Diferença de {valor} pelos {n} dias que faltam. O plano novo vale assim que ela for paga." e o botão "Pagar a diferença"; para descer, "O plano {nome} começa na renovação, em {data}.", a lista do que ajustar e o botão "Agendar para a renovação"; o agendamento atual com "Desfazer"; "Mudar o ciclo ou a forma na renovação" (Decisão 13).
- [ ] **Step 1: Testes que falham.** Subir do Essencial ao Consultório no dia 14 de um período de 28 dias cria uma `diferenca` de 2000, e o webhook pago (Task 4) troca o plano sem mudar o fim do período; com uma `periodo` aberta, erro e nada criado; com uma `diferenca` aberta, erro (índice); diferença de 300 → sobe sem cobrança; descer para o Essencial com 31 ativos → erro com "arquivar 1"; com 30 → agenda, e a renovação (Task 6) cobra 4990; sair do Completo com uma recepção ativa → erro com "desative a recepção"; anual: subir com 182 de 366 dias cobra 19890; a recepção não troca; a seção mostra a diferença e a data.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/cobranca/troca.test.ts src/modules/plataforma/renovacao.test.ts src/app/conta/pagamento/secao-troca.test.tsx`. Esperado: FAIL.
- [ ] **Step 3: Implementar** módulos, actions (`subirDePlanoAction`, `agendarNaRenovacaoAction`, `desfazerAgendamentoAction`, com `requireNutri` antes de tudo) e a seção.
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/conta src/app/formularios-post.test.ts` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): troca de plano com o proporcional (E3-05)`.

---

### Task 8 (E3-06): Cancelar a renovação; estorno registrado

**Files:**
- Create: `src/modules/plataforma/cancelamento.ts`, `src/app/conta/pagamento/renovacao-actions.ts`.
- Modify: `src/app/conta/pagamento/secao-renovacao.tsx` (Task 5).
- Test: `src/modules/plataforma/cancelamento.test.ts`, `src/app/conta/pagamento/secao-renovacao.test.tsx`.

**Interfaces:**
- Consumes: Task 1 (colunas), `ClienteAsaas` (Task 2), o estorno já aplicado pela Task 4, a conciliação (Task 6) para a chamada que falhar.
- Produces (contexto vazio, depois de `requireNutri`):
  - `cancelarRenovacao(db: Db, i: { tenantId; userId; agora: Date }, deps: { asaas: ClienteAsaas | null }): Promise<{ ok: true; ate: string } | { erro: string }>`. Só de `ativa` com período. Grava `assinatura_renovacao_cancelada_em` e cancela a `periodo` aberta no banco, na mesma transação. Depois do commit, `cancelarAssinatura` e `cancelarCobranca` no Asaas; se falharem, a conciliação repete. Manda `renovacao_cancelada` (`ate` = `periodo_fim`).
  - `desfazerCancelamento(db, i: { tenantId; userId; agora: Date }, deps): Promise<{ ok: true } | { erro: string }>`. Só com a marca, estado `ativa` e hoje ≤ `periodo_fim` (Decisão 17). No mensal em cartão, `criarAssinatura` com `proximoVencimento = periodo_fim` e grava o id novo por `gravarAssinaturaAsaas`.
  - Seção "Renovação" (`secao-renovacao.tsx`): "Seu plano renova em {data}." e `ConfirmarBotao` "Cancelar a renovação" com a mensagem "O plano continua até {data}. Depois disso, o acesso fica limitado à exportação dos dados por 30 dias. O reembolso integral vale nos 7 primeiros dias depois do primeiro pagamento: peça ao suporte do NutriDeby.". Já cancelada: "A renovação foi cancelada. O plano vale até {data}." e o botão "Desfazer o cancelamento". Estorno registrado: "O pagamento de {data} foi estornado."
- [ ] **Step 1: Testes que falham.** Cancelar grava a marca, apaga a assinatura no simulador e cancela a cobrança aberta; com o Asaas fora do ar, a marca fica e a conciliação apaga a assinatura depois; o motor no dia seguinte ao fim do período leva a `so_exportar` e o Asaas não recebe cobrança nova (a renovação da Task 6 pula); desfazer antes do fim recria a assinatura com o vencimento certo; desfazer depois do fim dá erro; cancelar em `teste` dá erro; a recepção não cancela; a seção mostra as três situações.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/plataforma/cancelamento.test.ts src/app/conta/pagamento/secao-renovacao.test.tsx`. Esperado: FAIL.
- [ ] **Step 3: Implementar** módulo, actions (`cancelarRenovacaoAction`, `desfazerCancelamentoAction`) e a seção.
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/conta src/app/formularios-post.test.ts` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): cancelar e desfazer a renovação, estorno na tela (E3-06)`.

---

### Task 9 (E3-07): Histórico de cobranças e notas fiscais

**Files:**
- Create: `src/modules/cobranca/historico.ts`, `src/modules/cobranca/nota-fiscal.ts`.
- Modify: `src/app/conta/pagamento/historico.tsx` (Task 5), `src/worker/cobranca.ts` (handler `asaas-nota`), `src/modules/cobranca/eventos-job.ts` (só o ramo `INVOICE_*`, que chama `aplicarEventoDaNota`).
- Test: `src/modules/cobranca/historico.test.ts`, `src/modules/cobranca/nota-fiscal.test.ts`, `src/app/conta/pagamento/historico.test.tsx`.

**Interfaces:**
- Consumes: `cobrancas` e `cobranca_config` (Task 1), `agendarNota`/`notasDoPagamento` (Task 2).
- Produces:
  - `historicoDeCobrancas(ctx: TenantContext, ambiente: AmbienteAsaas): Promise<{ id; criadaEm: Date; descricao: string; forma: Forma; parcelas: number; valorCentavos: number; status: StatusDaCobranca; linkFatura: string | null; notaUrl: string | null }[]>` (as 24 mais novas). Descrição: "Mensalidade {plano}", "Anuidade {plano}" ou "Diferença para o {plano}".
  - `agendarNotaDaCobranca(db: Db, data: { tenantId; cobrancaId }, deps: { asaas; ambiente; agora }): Promise<'agendada' | 'ja_existe' | 'sem_config' | 'nao_paga'>`: lê a config fiscal no contexto vazio (sem ela → `sem_config`, que vai a "Falhas da cobrança" no resumo); confere `notasDoPagamento` antes (idempotência); agenda com `descricao` = `nf_descricao` ("Assinatura do NutriDeby, plano {plano}, {período}"), `data` = hoje e `aliquotaIss`; grava `nota_status = 'agendada'` e `nota_asaas_id`.
  - `aplicarEventoDaNota(tx: Tx, n: NotaAsaas): Promise<void>`: `INVOICE_AUTHORIZED` → `autorizada` e `nota_url = pdfUrl`; `INVOICE_ERROR` → `erro`; `INVOICE_CANCELED` → `cancelada` (nomes e corpo a confirmar no sandbox).
  - Tabela "Histórico de cobranças" (`historico.tsx`) com as colunas "Data", "Descrição", "Forma", "Valor", "Situação" e "Nota fiscal" (link "Ver nota" com `nota_url`). As situações na tela são "Aguardando pagamento", "Vencida", "Paga", "Cancelada", "Estornada", "Não gerada" e "Gerando". A pendente leva o link "Pagar". Vazia: "Nenhuma cobrança ainda." Tabela com `<caption>` e cabeçalhos `scope="col"`.
- [ ] **Step 1: Testes que falham.** A nota é agendada uma vez mesmo com o job rodando duas vezes; sem config fiscal → `sem_config` e nada no Asaas; `INVOICE_AUTHORIZED` grava o link e `INVOICE_ERROR` marca erro; o histórico não mostra cobrança do outro ambiente nem de outro consultório; a tabela mostra "Ver nota" só com a nota autorizada e "Pagar" só na pendente.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/cobranca/historico.test.ts src/modules/cobranca/nota-fiscal.test.ts src/app/conta/pagamento/historico.test.tsx`. Esperado: FAIL.
- [ ] **Step 3: Implementar** módulos, handler e tabela.
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/modules/cobranca src/app/painel/rotas-axe.test.ts` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): histórico de cobranças e nota fiscal por pagamento (E3-07)`.

---

### Task 10 (E3-09a): Admin: bloqueio automático, nota fiscal, ligar a cobrança e resumo

**Files:**
- Modify: `src/modules/plataforma/cobranca.ts` (E2), `src/app/admin/cobranca-secao.tsx` (E2), `src/app/admin/actions.ts`, `src/app/admin/contas/[id]/page.tsx`, `src/modules/assinatura/resumo.ts` (E2), `src/app/admin/sem-tabelas-tenant.test.ts` (se a guarda pedir).
- Create: `src/app/admin/nota-fiscal-form.tsx`.
- Test: `src/modules/plataforma/cobranca.test.ts`, `src/modules/assinatura/resumo.test.ts`, `src/app/admin/contas/[id]/page.test.ts`.

**Interfaces:**
- Consumes: `lerConfigDaCobranca`, `ligarCobranca`, `previaDaLigacao`, `enviarResumo` (E2), `configDoAsaas` (Task 2).
- Produces:
  - `prontoParaCobrar(config: ConfigDaCobranca, asaas: ConfigAsaas | null): { ok: true } | { erro: string }`, com as recusas "A cobrança só pode ser ligada com o Asaas de produção configurado." (sem Asaas ou com o sandbox, Review Focus 5) e "Configure antes a nota fiscal, na seção Nota fiscal." (sem `nf_servico_nome` e um entre `nf_servico_id`/`nf_servico_codigo`, §12.12). `ligarCobranca` (E2) passa a chamá-la depois da conferência de `PAGAMENTO_DISPONIVEL`, com `deps.asaas` injetável.
  - `definirBloqueio(db: Db, i: { adminUserId: string; ligado: boolean; agora: Date }): Promise<{ ok: true } | { erro: string }>`: config `FOR UPDATE` no contexto vazio. Ligar antes de `ligada_em + 7 dias` → `{ erro: 'O bloqueio automático só pode ser ligado depois da semana só avisando, a partir de {dd/mm/aaaa}.' }`; com a cobrança desligada → `{ erro: 'Ligue antes a cobrança.' }`. Grava `bloqueio_ligado` e `admin_actions` `ligar_bloqueio` ou `desligar_bloqueio`.
  - `definirNotaFiscal(db, i: { adminUserId; servicoId: string | null; servicoCodigo: string | null; servicoNome: string; aliquotaIss: number; descricao: string }): Promise<{ ok: true } | { erro: string }>` (alíquota de 0 a 5; nome e descrição obrigatórios) e `admin_actions` `configurar_nota_fiscal`.
  - Seção "Cobrança" (E2) acrescida: "Asaas: ambiente de testes (sandbox)", "Asaas: produção" ou "Asaas: não configurado"; com a cobrança ligada e o bloqueio desligado, "Bloqueio automático: desligado (o motor só avisa)." e, a partir do 7º dia, `ConfirmarBotao` "Ligar o bloqueio automático" com a mensagem "A partir de amanhã às 08:00, contas com o teste vencido ou com 7 dias de atraso passam a só exportar os dados."; antes do 7º dia, "O bloqueio automático poderá ser ligado a partir de {data}."; ligado, "Bloqueio automático: ligado desde {data}." e o botão "Desligar o bloqueio automático". Formulário "Nota fiscal" (`nota-fiscal-form.tsx`) com "Código do serviço no Asaas", "Código do serviço municipal", "Nome do serviço", "Alíquota do ISS (%)" e "Descrição na nota".
  - Página da conta no admin (lê só `tenants`): "Ciclo: {Mensal|Anual} · Forma: {…} · Período pago até {data}", "Renovação cancelada em {data}" e "Primeiro pagamento em {data}; reembolso integral até {data + 7 dias}".
  - Resumo (E2): seções novas depois de "Mudaram de situação": "Pagaram ontem" ("{nome}: {valor} ({forma})", lido de `cobrancas` `paga` com `pago_em` no dia anterior em Brasília, conta a conta no contexto `worker`, como a E2 lê `assinatura_historico`) e "Falhas da cobrança" ("{nome}: {motivo}", com cobrança `falhou`, nota com `erro` ou `sem_config`, `duplicidade`, estorno, chargeback e `asaas_eventos` `sem_consultorio` do dia, este sem nome: "Evento do Asaas de um cliente desconhecido").
- Actions: `definirBloqueioAction(ligado: boolean): Promise<void>` e `definirNotaFiscalAction(form: FormData): Promise<void>`, com `requireUser(['admin'], '/admin')` antes de tudo.
- [ ] **Step 1: Testes que falham.** `ligarCobranca` com o sandbox → erro e nada muda; sem a nota → erro; com produção e nota → liga. `definirBloqueio` no dia 6 → erro com a data; no dia 7 → liga e grava `ligar_bloqueio`; desligar grava `desligar_bloqueio`; com `bloqueio_ligado` o motor (E2) bloqueia no dia seguinte. `definirNotaFiscal` com alíquota 6 → erro. O resumo traz "Pagaram ontem" com o valor e "Falhas da cobrança" com a nota sem config, e nenhum nome de paciente. A página da conta mostra o prazo do reembolso.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/plataforma/cobranca.test.ts src/modules/assinatura/resumo.test.ts src/app/admin/contas`. Esperado: FAIL.
- [ ] **Step 3: Implementar** módulo, actions, seção e formulário (sem JS, `<select defaultValue>`).
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/admin src/app/formularios-post.test.ts src/app/formularios-reset.test.ts src/app/admin/sem-tabelas-tenant.test.ts` → PASS.
- [ ] **Step 5: Commit.** `feat(cobranca): bloqueio automático, nota fiscal e resumo com os pagamentos (E3-09)`.

---

### Task 11 (E3-08): Ciclo ponta a ponta: simulação automatizada, E2E e roteiro do sandbox

**Files:**
- Create: `src/modules/cobranca/simulacao.test.ts`, `e2e/pagamento.spec.ts`, `scripts/cobranca-sandbox.ts` (com `pnpm cobranca:sandbox` no `package.json`).

- [ ] **Step 1: Simulação automatizada** (`simulacao.test.ts`, simulador, relógio passado a `rodarMotor`, `rodarRenovacoes` e `rodarConciliacao` nos horários deles, cobrança ligada no dia 0 e bloqueio ligado no dia 7 por `definirBloqueio`). **Aceite da spec §11:**
  - Conta A: `teste` → paga PIX no dia 25 (webhook) → `ativa` com fim no dia 25 + 1 mês → renovação PIX criada 10 dias antes → não paga → `em_atraso` no dia seguinte ao fim → `so_exportar` no dia 8 do atraso → paga pela tela (cobrança nova; a vencida cancelada) → `ativa` na hora, com período novo contado do pagamento.
  - **Webhook repetido não cobra nem libera duas vezes:** cada evento entregue duas vezes e `CONFIRMED` + `RECEIVED` da mesma cobrança; no fim, o simulador tem exatamente as cobranças esperadas, e cada período foi estendido uma vez.
  - Conta B: boleto da renovação pendente vencendo numa sexta antes do Carnaval; o motor segura até o 3º dia útil.
  - Conta C: mensal em cartão (assinatura do simulador); `gerarCobrancaDaAssinatura` mês a mês; estorno no dia 3 → renovação cancelada → `so_exportar` no dia seguinte; a conciliação apaga a assinatura.
  - Conta D: sobe de plano no meio do período; a diferença paga troca o plano e a assinatura do cartão recebe o valor novo.
  - Conta E: pagamento sem webhook nenhum (fila do Asaas pausada) entra pela conciliação antes das 08:00 e não é bloqueada.
  - Em nenhum dia uma conta em dia vai a `em_atraso` ou `so_exportar`, e nenhum e-mail traz nome de paciente.
- [ ] **Step 2: E2E** (`e2e/pagamento.spec.ts`, com `e2e/asaas-falso.ts` e `ASAAS_BASE_TESTE`): a nutricionista em teste abre `/conta/pagamento`, gera um PIX e vê o QR; `/teste/pagar` manda o webhook; ao atualizar, a cobrança aparece "Paga" no histórico e a faixa do teste some do painel. A nutricionista em `so_exportar` vai de `/conta/exportacao-completa` a `/conta/pagamento` com 200 e, depois de pagar, abre `/painel`.
- [ ] **Step 3: Roteiro do sandbox de verdade** (`scripts/cobranca-sandbox.ts`, só no dev): recusa `DATABASE_URL` fora de `127.0.0.1`/`localhost` e `ASAAS_AMBIENTE` diferente de `sandbox`. Com um consultório do dev, ele: cria o cliente com um CPF de teste gerado pelo script (nunca um real); cria PIX, boleto, cartão anual em 3x e a assinatura mensal; confirma por `confirmarNoSandbox`; relê e imprime os status; repassa o corpo real de cada cobrança como webhook à rota local com o token; estorna um PIX; agenda uma nota. Imprime só ids e status. Ele confirma no sandbox os itens marcados (lista em "O que fica a confirmar no sandbox") e o resultado vai ao registro da execução. Precisa da chave do sandbox no ambiente do dev. Quem a coloca é o dono, e o executor nunca a lê nem a imprime.
- [ ] **Step 4: Rodar.** `pnpm vitest run src/modules/cobranca/simulacao.test.ts && pnpm test:e2e e2e/pagamento.spec.ts` → PASS. O Step 3 roda quando o dono tiver a chave do sandbox no dev (pendência E3-08b, fora do CI).
- [ ] **Step 5: Commit.** `test(cobranca): ciclo completo no simulador, E2E do pagamento e roteiro do sandbox (E3-08)`.

---

### Task 12 (E3-09b): Revisão, documentação, PR-3 e o roteiro do dono em produção

**Files:**
- Modify: `CLAUDE.md`, `docs/manual-tecnico/` (seção "Planos e assinatura": "Cobrança pelo Asaas"), spec §11-B (datas reais da E3).
- Create: `docs/operacao/cobranca-asaas.md` (o roteiro do dono abaixo, sem nenhum valor de segredo).

- [ ] **Step 1: Suíte.** `pnpm lint && pnpm typecheck && pnpm test` verde (anotar a duração); `pnpm test:tempo`.
- [ ] **Step 2: `git merge origin/main`** antes do CI (regra do deploy reaproveitar o CI). Com conflito, resolver e repetir o Step 1.
- [ ] **Step 3: Documentação.**
  - No `CLAUDE.md`, regra 1: `asaas_eventos` fora da RLS (só `webhook.ts` e `eventos-job.ts`/`conciliacao.ts`, no contexto vazio; gatilho `asaas_eventos_sem_papel`); as colunas do Asaas e os agendamentos em `tenants` (escritos só por `src/modules/plataforma/{assinatura-asaas,renovacao,cancelamento}.ts` no contexto vazio e por `aplicar.ts` com o marcador); as leituras de `tenants` em `eventos-job.ts`, `renovacao.ts` e `conciliacao.ts`; os dois chamadores de `ligarMarcadorDoMotor`.
  - No `CLAUDE.md`, regra 2: `cobrancas` (RLS, `STAFF_ONLY`, `cobrancas_regras`, listas do isolamento).
  - No `CLAUDE.md`, regra nova curta: "Asaas só por `src/modules/cobranca/asaas/cliente.ts`; teste só com `test/asaas-simulador.ts`; a verdade do pagamento é a cobrança relida, nunca o corpo do webhook".
  - No manual técnico: estados × pagamento, fluxo do webhook, renovação, conciliação, proporcional (a tabela da Task 3) e dias úteis.
- [ ] **Step 4: Revisão do PR, uma vez** (CLAUDE.md "Revisão a cada entrega"): `revisor-rls` (`drizzle/`, `src/db/`), `revisor-interface` (tela de pagamento, seções e admin), `normas-cfn-lgpd` (CPF enviado ao Asaas, textos de cancelamento e reembolso), `/code-review high` (há migration), `/security-review` (webhook, rota pública, segredos, sessão). Corrigir Critical e Important, cada um com teste que falha antes. Os Minor vão ao registro.
- [ ] **Step 5: Abrir o PR-3** ("Planos e Cobrança — Entrega 3: Asaas e bloqueio real"). O corpo traz:
  - o que muda em produção: nada enquanto o Asaas não estiver configurado, e, configurado, só a tela de pagamento, sem ninguém ser cobrado até o dono ligar a cobrança;
  - as migrations 0173/0174 (padrão "expandir"; rodam no deploy com a confirmação do dono);
  - as Decisões 1 a 25, com destaque para a 2, a 4, a 11, a 16 e a 20;
  - a lista "a confirmar no sandbox";
  - o roteiro do dono.
- [ ] **Step 6:** acompanhar o CI e, com tudo verde, **parar e pedir o OK do dono** para o merge (marco M4: PR-3 no ar em 05/01, 14:00).

**Roteiro do dono em produção (vai para `docs/operacao/cobranca-asaas.md`; o executor não faz nenhum destes passos):**
1. **Pré-condição E3-10 (do dono, não é código):** os Termos de Uso com cobrança, renovação automática, cancelamento e reembolso (integral nos 7 primeiros dias depois do primeiro pagamento), e a decisão sobre a nova versão do DPA (cláusula 13, exportação pelo painel). Sem isso, a cobrança real não liga. Versão nova de texto aceito exige novo aceite.
2. **Contador:** confirmar que o Asaas atende a prefeitura da empresa e pegar o código do serviço municipal e a alíquota do ISS (§12.12, §14.2).
3. **Sandbox no servidor:** no Easypanel, nos serviços `app` e `worker` do projeto `nutri`, criar `ASAAS_AMBIENTE` = `sandbox` e `ASAAS_API_KEY` (a chave de sandbox, que começa com `$aact_hmlg_`; conferir que o painel não removeu o `$`). Só no `app`, criar `ASAAS_WEBHOOK_TOKEN` (um texto aleatório de pelo menos 32 caracteres, gerado com `openssl rand -base64 48`, nunca a chave da API). Implantar. Antes, lembrar o snapshot e o risco dele (regra 5 do servidor).
4. **Webhook no painel do Asaas (sandbox):** URL `https://<domínio do app>/api/webhooks/asaas`, o mesmo token, envio **não sequencial**, eventos de cobrança (`PAYMENT_*`) e de nota (`INVOICE_*`). Com uma conta de teste marcada `ativa` pela admin, pagar um PIX de teste e conferir "Paga" no histórico. Reenviar o mesmo evento pelo painel do Asaas e conferir que nada muda.
5. **Produção:** trocar `ASAAS_AMBIENTE` para `producao`, `ASAAS_API_KEY` para a chave de produção (`$aact_prod_`) e `ASAAS_WEBHOOK_TOKEN` para um token novo; configurar o webhook de produção do mesmo jeito; preencher a seção "Nota fiscal" no admin.
6. **Ligar a cobrança** (M5, 06/01, 11:00): marcar como Isenta a Debby e quem ficar de fora, conferir a prévia e clicar em "Ligar a cobrança". Começa a semana só avisando: ler o resumo diário todo dia.
7. **Ligar o bloqueio** (M6, a partir de 13/01, 11:00): na seção Cobrança, "Ligar o bloqueio automático". O registro fica em `admin_actions`. "Desligar" volta ao só avisar.
8. **Reembolso:** a pedido da nutricionista e dentro do prazo mostrado na página da conta, estornar no painel do Asaas. O sistema registra sozinho (Decisão 16).

---

## Ordem e paralelismo (para o cronograma)

| Etapa | Tarefas | Quem | Depende de |
|---|---|---|---|
| E3-01 | Task 1, depois Tasks 2 e 3 em paralelo (arquivos separados) | em sequência / 2 trilhas | merge do PR-2 |
| E3-02 | Task 4 | em sequência | Tasks 1, 2 e 3 |
| E3-03 | Task 5 | em sequência | Task 4 |
| E3-04 | Task 6 (trilha A) | workflow | Task 5 |
| E3-05 | Task 7 (trilha B) | workflow | Task 5 |
| E3-06 | Task 8 (trilha C) | workflow | Task 5 |
| E3-07 | Task 9 (trilha D) | workflow | Task 5 |
| E3-09a | Task 10 (trilha E) | workflow | Task 5 (as duas mexem em `src/modules/plataforma/cobranca.ts`) |
| E3-08 | Task 11 | em sequência | todas as trilhas |
| E3-09b | Task 12 | em sequência | Task 11 |
| E3-10 | Termos e DPA | o dono | antes do passo 6 do roteiro |

Cada trilha escreve só nos arquivos da sua tarefa. Os componentes vazios da Task 5 (`secao-troca.tsx`, `secao-renovacao.tsx`, `historico.tsx`) e os arquivos próprios de actions existem para as trilhas B, C e D não disputarem a página. Todos os e-mails, filas e textos nascem na Task 4.

**Arquivos disputados:**
- `src/worker/cobranca.ts`: A acrescenta os handlers de renovação e conciliação e D o da nota, em blocos separados.
- `src/modules/cobranca/eventos-job.ts`: D mexe só no ramo `INVOICE_*`.
- `src/modules/cobranca/textos.ts`: nenhuma trilha acrescenta texto; o que faltar é corrigido na integração.
- `src/modules/assinatura/motor.ts`: só A.
- `src/modules/plataforma/cobranca.ts`: a Task 5 troca só `PAGAMENTO_DISPONIVEL`, e E faz o resto.
- `src/app/conta/pagamento/page.tsx`: só a Task 5.

A integração (fase D do padrão do workflow) resolve os conflitos e roda o lint. Sem workflow, as Tasks 6 a 10 rodam em sequência na mesma ordem, em cerca de 2× o tempo.

## O que fica a confirmar no sandbox (Task 11, Step 3)

- Assinatura `CREDIT_CARD` sem dados de cartão: a primeira fatura (`invoiceUrl`) e o débito automático das seguintes (Decisão 2).
- Parcelado no cartão: a cliente paga só o total (taxa do parcelamento com o vendedor; a opção de repassar juros desligada na conta), e as parcelas confirmam de uma vez.
- Valor mínimo de cobrança e de parcela (`VALOR_MINIMO_COBRANCA_CENTAVOS = 500`).
- Quantos dias antes o Asaas gera a cobrança da assinatura e se `externalReference` passa da assinatura às cobranças.
- Os filtros `externalReference` de `GET /payments` e `GET /subscriptions`, e `payment` de `GET /invoices`.
- O `payment` do webhook igual ao do `GET`, e os status menos comuns (`RECEIVED_IN_CASH`, `REFUND_REQUESTED`, `CHARGEBACK_*`).
- O corpo dos eventos `INVOICE_*` (`pdfUrl`, `status`, `customer`) e os campos de `taxes` exigidos pela prefeitura.
- Se o `DELETE` de um boleto impede o pagamento dele no banco (Decisão 10).
- Se `notificationDisabled` também cala o e-mail da nota (Decisão 7).
- `PUT /subscriptions/{id}` com `updatePendingPayments: true` muda a cobrança já gerada.
- Se o Easypanel guarda o `$` do começo da chave.
