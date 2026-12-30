# Planos e Cobrança — Entrega 2 (motor de estados, só avisando) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a assinatura de cada consultório passa a seguir sozinha o ciclo da spec §6 (teste → ativa → em atraso → só exportar → encerrada), com avisos por e-mail e faixa no painel, resumo diário aos admins, o estado "só exportar" com a exportação completa e, na conta encerrada, o inventário do que seria eliminado enviado aos admins (a execução da eliminação fica para uma entrega própria; ver a Decisão 9). Tudo sai **sem bloquear ninguém**: o motor só avisa enquanto a chave global do bloqueio estiver desligada, e ela só liga na Entrega 3.

**Architecture:** uma máquina de estados pura (`src/modules/assinatura/maquina.ts`, relógio injetado, dias contados no fuso de Brasília) decide, para cada consultório, a transição e o aviso do dia. Um job diário do pg-boss (08:00 de Brasília) aplica a decisão, uma transação por consultório, com o marcador local `app.assinatura_motor` (o único caminho do `worker` para mudar a assinatura). Os avisos e as transições ficam registrados em tabelas próprias com chave única, o que dá idempotência (e o resumo diário é montado do que foi gravado, não da memória de uma execução). Uma função de acesso (`acessoDoConsultorio`: aberto, só exportar ou fechado) passa a ser o ponto único das sessões, do portal, da página pública e dos jobs.

**Tech Stack:** Node 24 · Next.js 16 (App Router; leia `node_modules/next/dist/docs/` antes de criar página ou rota) · PostgreSQL 16 · Drizzle · pg-boss · Vitest + Testcontainers.

**Spec:** `docs/superpowers/specs/2026-12-29-nutrideby-planos-e-cobranca-design.md` (aprovado em 29/12/2026, 20:08; §6, §7, §9, §10, §11 "Entrega 2", §12.3, §12.4, §12.8, §12.9, §12.10, §12.11, §12.13, §12.14). Plano anterior: `docs/superpowers/plans/2026-12-29-nutrideby-planos-entrega-1.md`. Cronograma vivo: https://claude.ai/artifact/BXP1ETtv6BycHSr76mu5n3 (etapas E2-01 a E2-09).

**Base:** este plano foi escrito em 30/12, 03:00–07:30, no branch `planos-entrega-2` tirado da `main` **antes** do merge do PR-1 (#174). O PR-1 foi mesclado em 30/12 às 09:00 e a `main` já foi trazida ao branch (66ad290f). Antes da Task 1, `git merge origin/main` de novo se a `main` andou, e só começar com o PR-1 em produção.

**Revisão independente (30/12, 09:08–09:20):** 3 críticos, 10 importantes e 7 menores, todos tratados nesta versão do plano. Cada mudança está marcada com **(rev.)** e tem um item na seção "Achados da revisão" no fim. Tudo o que este plano chama de "da Entrega 1" (`planoEfetivo`, `podeUsar`, `COLUNAS_DA_ASSINATURA`, `definirAssinatura`, `RecursoBloqueado`, migrations 0169/0170) vem do PR-1.

## Global Constraints

- Estados: `teste`, `ativa`, `em_atraso`, `so_exportar`, `encerrada`, `isenta`, `pausada` (spec §12.2; `ESTADOS_ASSINATURA` da Entrega 1).
- Fuso de todos os prazos: `America/Sao_Paulo` (constante `FUSO_DA_COBRANCA`), nunca o fuso do servidor nem o do consultório.
- Contagem (spec §12.3): o dia do início é o dia 0. O teste vira no dia 31. Avisos do teste nos dias **20, 27 e 30**. Atraso conta a partir do vencimento (dia 0 = vencimento), avisos nos dias **1, 3 e 6**, "só exportar" no dia **8** (7 dias de tolerância). Só exportar dura **30** dias, avisos nos dias **23 e 29**, "encerrada" no dia 30. Cada aviso sai **uma vez**. O motor **nunca** avança dois estados no mesmo dia.
- Motor às **08:00** de Brasília, todos os dias (spec §12.4).
- Modo "só avisa" (spec §7, trava 3, e §12.13): o motor só aplica uma transição **bloqueante** (→ `so_exportar`, → `encerrada`) com `cobranca_config.bloqueio_ligado = true` **e** a data atual ≥ `ligada_em + 7 dias`. Fora disso a transição fica segurada e vai para o resumo como "seria bloqueada". **Nesta entrega nenhuma tela liga `bloqueio_ligado`**: o botão é da Entrega 3.
- Antes de o dono ligar a cobrança (`cobranca_config.ligada_em` nulo), o motor não faz nada. Em produção, a Entrega 2 entra adormecida.
- `isenta` nunca é cobrada nem bloqueada. `pausada` congela os prazos e reabre o uso (spec §12.9). A suspensão manual (`tenants.status = 'suspensa'`) vence sobre a assinatura (spec §6).
- O sistema **nunca** elimina dados sozinho: só depois do clique de um admin, com registro de quem e quando (spec §9, §12.14). **(rev.)** Nesta entrega não existe código que elimine nada: a conta encerrada só gera o inventário e o pedido aos admins (Decisão 9).
- **(rev.)** Os e-mails do ciclo e do DPA (`assinatura_aviso`, `exportacao_consultorio_pronta`) precisam sair com a conta em `so_exportar` e `encerrada`: o job de e-mail continua decidindo só pelo `tenants.status` (`tenantIsActive`), nunca pela assinatura.
- **(rev.)** Ligar a cobrança só é possível com o pagamento disponível (`PAGAMENTO_DISPONIVEL`, falso nesta entrega; vira verdadeiro na Entrega 3). Em produção, a Entrega 2 não tem como ser ligada pela tela.
- Resumo diário e inventário da conta encerrada vão para **todos os admins**. **(rev.)** Dentro de uma transação já aberta, use `emailsDosAdmins(tx)` e `enqueueEmail(…, tx)`, nunca `avisarAdmins` (que abre outra transação, `src/modules/plataforma/monitoramento.ts:79-91`).
- Nenhum e-mail nem log leva dado de paciente. O resumo e o pedido de eliminação citam só o nome do consultório e contagens.
- Regras do `CLAUDE.md` do repositório valem integralmente: `withTenant`, RLS e guardas, `FUNCOES_COM_PAPEL`, migrations com `DATABASE_URL_MIGRATOR` só no dev, padrão "expandir", texto pt-BR, horário de Brasília na tela.

## Decisões deste plano (o dono pode corrigir)

Cada uma vira uma linha `Ruling:` no registro da execução.
1. **A virada do dia acontece às 08:00, quando o motor roda, e não às 00:00** (§12.3 × §12.4). Entre 00:00 e 08:00 do dia 31 a conta continua em teste, o que favorece a cliente.
2. **Motor parado:** ao voltar, sai só o aviso mais recente que venceu no estado atual. Os anteriores ficam registrados como `pulado`, para a nutricionista não receber três e-mails no mesmo dia. A transição aplicada recebe `assinatura_estado_em` = o momento da execução, e os prazos do estado novo contam dali. Também favorece a cliente. **(rev.)** Exceção: no `em_atraso` os prazos contam do vencimento (`assinatura_periodo_fim`), não da execução; com o motor parado, a conta pode entrar em atraso já no dia 6 ou depois e ir a só exportar no dia seguinte. Não acontece nesta entrega (o vencimento só é gravado na Entrega 3), mas a regra fica escrita.
3. **"Ligar a cobrança"** põe em teste quem está `isenta` **sem** a marca de isenta pela admin, com o DPA aceito (convite aceito) e `status = 'ativa'`. A Entrega 1 deixou todas as contas isentas por padrão. A marca nova `assinatura_isenta_pela_admin` separa a isenção escolhida pelo dono da isenção padrão. Por isso, **antes de ligar, o dono marca de novo como "Isenta" a Debby e quem mais ficar de fora** (a tela da ligação mostra a lista). **(rev.)** `ligarCobranca` recusa enquanto nenhuma conta estiver isenta pela admin ("Marque antes como Isenta as contas que não serão cobradas."). Conta `suspensa` no dia da ligação fica isenta sem a marca e entra em teste quando o admin a reativar (`reativarConta`), se a cobrança estiver ligada.
4. **Conta nova depois da ligação:** entra em teste no aceite do convite da nutricionista (§6, §12.10). Antes da ligação, continua isenta.
5. **Faixa no painel:** só para a nutricionista. No teste, a partir do dia 20; em atraso, sempre. A recepção não vê.
6. **Resumo diário:** sai todo dia depois da ligação, mesmo sem novidade ("nada mudou hoje"), para o dono saber que o motor rodou. "Quem pagou" entra na Entrega 3.
7. **Conta suspensa:** o motor a pula (nem transição, nem aviso).
8. **Planilhas da exportação completa:** CSV em UTF-8 com BOM, separador `;`, datas `dd/mm/aaaa hh:mm` no fuso do consultório (abre direto no Excel em pt-BR). Os arquivos ficam 7 dias e a nutricionista pode gerar de novo.
9. **(rev.) Eliminação: nesta entrega, só o inventário; a execução fica para uma entrega própria (recomendação do assistente, a confirmar pelo dono).** A versão anterior anonimizava pelo caminho da retenção LGPD, que **mantém** o conteúdo clínico de propósito (exames, avaliações, versões), e ainda assim o e-mail diria "foram eliminados do servidor": uma afirmação falsa na confirmação por escrito da cláusula 13 do DPA. Nesta entrega: a conta vai a `encerrada`, o motor grava o inventário (só contagens) e manda aos admins o pedido com a lista do que seria eliminado; a página da conta no admin mostra o inventário e o texto "A eliminação dos dados entra numa entrega própria, antes da primeira conta encerrada de verdade." Não há botão nem job de eliminação. A entrega da eliminação (exclusão física de verdade, com a revogação do Google Agenda, o site, os dados profissionais e a confirmação gravada na mesma transação do e-mail; ver "Pendências para a entrega da eliminação") precisa estar em produção antes da primeira conta chegar a `encerrada` de verdade: isso não acontece antes de o bloqueio ligar (Entrega 3) mais 30 dias de teste e 30 de exportação, ou seja, não antes de março de 2027. Custo se o dono preferir outra coisa: mais uma entrega no cronograma.
10. **(rev.) Página da exportação fora do painel:** a exportação completa fica em `/conta/exportacao-completa`, ao lado de `/conta/seguranca`, fora do layout do painel. Dentro do painel, o próprio layout (`requireEquipe('/painel', …)`, `src/app/painel/layout.tsx:33`) redirecionaria a página para ela mesma, em laço.
11. **Menores adiadas da Entrega 1 que entram aqui:** (a) a admin não consegue pôr o plano efetivo Essencial num consultório com mais de 30 pacientes ativos (§12.8), e o gatilho recusa com a contagem; (b) o `worker` só muda a assinatura com o marcador local `app.assinatura_motor` (registro da E1: "worker no gatilho da assinatura").

## Review Focus

1. **Fuso perto da meia-noite:** uma conta que entra em teste às 23:30 de Brasília (02:30 UTC do dia seguinte) tem o dia 0 na data de Brasília. Teste na Task 2.
2. **O motor roda duas vezes no mesmo dia** (nova tentativa do pg-boss depois de uma falha no meio da varredura): nenhum aviso sai de novo e nenhuma conta avança duas vezes. Teste na Task 3.
3. **Recepção e paciente com sessão aberta quando a conta vai a "só exportar":** a próxima requisição é recusada (sessão, API e escolha de vínculo do portal). A nutricionista só abre a exportação completa e a Segurança, e a página da exportação abre com 200, sem redirecionar (rev.). Testes nas Tasks 6 e 7.
4. **Download da exportação completa com nome de arquivo forjado** (`../`, arquivo de outro pedido, pedido de outro consultório): responde 404 e não grava auditoria. Teste na Task 7.
5. **Essencial com exatamente 30 ativos** passa e com 31 é recusado na admin, inclusive ao pausar com plano Essencial vindo de `teste` ou de `isenta` (rev.: a retomada de uma pausa `ativa/essencial` nunca entra no Essencial vinda de outro plano efetivo, então não confere). Testes nas Tasks 1 e 9.

---

## Mapa de arquivos

- `drizzle/0171_*.sql` (gerada): colunas novas de `tenants`, tabelas `cobranca_config`, `assinatura_avisos`, `assinatura_historico`, `assinatura_resumos` e `exportacoes_consultorio`, CHECKs de `admin_actions`.
- `drizzle/0172_assinatura_motor.sql` (custom): RLS das tabelas novas, gatilhos, `app_pacientes_ativos_do_tenant`, gatilho da assinatura refeito, linha única de `cobranca_config`.
- `src/modules/assinatura/maquina.ts`: máquina de estados pura e tipos de aviso.
- `src/modules/assinatura/acesso.ts`: `acessoDoConsultorio` e rotas do "só exportar".
- `src/modules/assinatura/textos.ts`: todos os textos (e-mails, faixa, telas) desta entrega.
- `src/modules/assinatura/motor.ts`: a varredura diária.
- `src/modules/assinatura/resumo.ts`: o resumo aos admins.
- `src/modules/assinatura/exportacao-completa.ts`, `exportacao-completa-job.ts`: o pedido e a geração.
- `src/modules/plataforma/cobranca.ts`: config global e ligação em lote.
- `src/modules/assinatura/inventario.ts`: o inventário da conta encerrada (contagens, no contexto `worker` do tenant).
- `src/worker/assinatura.ts`: filas e handlers desta entrega, chamado uma vez de `src/worker/index.ts`.
- `src/app/painel/faixa-da-assinatura.tsx`, `src/app/conta/exportacao-completa/page.tsx` (rev.: fora do layout do painel), `src/app/api/painel/exportacao-completa/[id]/[arquivo]/route.ts`.
- `src/app/admin/cobranca-secao.tsx`, seção do inventário em `src/app/admin/contas/[id]/page.tsx`.

---

### Task 1 (E2-01a): Banco: colunas, config global, avisos, exportação e gatilhos

**Files:**
- Modify: `src/db/schema/platform.ts` (`tenants`, `adminActions`), schema de `assinatura_avisos` e `exportacoes_consultorio` em `src/db/schema/assinatura.ts` (novo, exportado pelo índice do schema), `cobranca_config` no mesmo arquivo.
- Create: `drizzle/0171_<gerado>.sql` (`pnpm db:generate`), `drizzle/0172_assinatura_motor.sql` (`pnpm drizzle-kit generate --custom --name assinatura_motor`).
- Modify: `src/db/rls-guard.ts` (`STAFF_ONLY`, `FUNCOES_COM_PAPEL`), `test/isolamento.test.ts`, `src/db/migrate-owner.test.ts`.
- Test: `src/db/assinatura-banco.test.ts`.

**Interfaces:**
- Produces:
  - **Em `tenants`** (Drizzle entre parênteses): `assinatura_periodo_fim date` (`assinaturaPeriodoFim`; vencimento do período pago, gravado pela Entrega 3), `assinatura_pausa_de text` (`assinaturaPausaDe`), `assinatura_pausa_dias integer` (`assinaturaPausaDias`), `assinatura_isenta_pela_admin boolean not null default false` (`assinaturaIsentaPelaAdmin`), `eliminacao_avisada_em timestamptz`, `eliminacao_inventario jsonb` (só contagens), `dados_eliminados_em timestamptz`; **(rev.)** `assinatura_ciclo_ref date` (`assinaturaCicloRef`; a data de referência dos avisos do ciclo atual, no fuso de Brasília: gravada na entrada de cada estado do ciclo — pelo motor, pela ligação, pelo aceite do convite e pela reativação — e **mantida** na pausa e na retomada; no atraso, o vencimento). Sem as colunas `eliminacao_confirmada_*` (rev.: vão com a entrega da eliminação).
  - **CHECKs:** `tenants_pausa_coerente` (`assinatura_estado = 'pausada' or (assinatura_pausa_de is null and assinatura_pausa_dias is null)`) e `tenants_pausa_de_valida` (`assinatura_pausa_de is null or assinatura_pausa_de in ('teste','ativa','em_atraso','so_exportar')`).
  - **`cobranca_config`**, linha única no molde de `ia_nutri_pausa` (`src/db/schema/ia-nutri.ts:161`): `id boolean pk default true`, `ligada_em timestamptz`, `ligada_por uuid`, `bloqueio_ligado boolean not null default false`, `updated_at`. CHECK `cobranca_config_linha_unica`. Gatilho `cobranca_config_da_admin`: só o contexto vazio muda, as outras sessões recebem 42501. `REVOKE INSERT, DELETE, TRUNCATE`. A linha nasce na 0172, desligada.
  - **`assinatura_avisos`**: `id uuid`, `tenant_id`, `tipo text` (CHECK com `TIPOS_DE_AVISO` da Task 2), `referencia date` (o dia de início do estado no fuso de Brasília; no atraso, o vencimento), `situacao text` (CHECK `in ('enviado','pulado')`), `registrado_em timestamptz default clock_timestamp()`. `UNIQUE (tenant_id, tipo, referencia)`. Recebe `app_enable_tenant_rls` e `app_enable_staff_only` e entra em `STAFF_ONLY`. `REVOKE UPDATE, DELETE, TRUNCATE`. No gatilho `assinatura_avisos_do_worker`, só o `worker` insere e as outras sessões recebem 42501.
  - **(rev.) `assinatura_historico`**: `id uuid`, `tenant_id`, `dia date` (o dia da execução em Brasília), `tipo text` (CHECK `in ('mudou','segurada','falhou')`), `de text`, `para text`, `registrado_em timestamptz default clock_timestamp()`. `UNIQUE (tenant_id, dia, tipo)`. Mesmas regras de `assinatura_avisos` (RLS, `STAFF_ONLY`, só o `worker` insere, `REVOKE UPDATE, DELETE, TRUNCATE`; gatilho `assinatura_historico_do_worker`). É a fonte do resumo diário.
  - **(rev.) `assinatura_resumos`**: `dia date primary key`, `enviado_em timestamptz not null default clock_timestamp()`. Sem `tenant_id`, fora da RLS (como `ia_gasto_plataforma`), escrita só por `src/modules/assinatura/resumo.ts` no contexto `worker` (gatilho `assinatura_resumos_do_worker`: outras sessões, 42501), `REVOKE UPDATE, DELETE, TRUNCATE`. Marca o resumo do dia enviado: o INSERT `on conflict do nothing returning` e os e-mails vão na mesma transação.
  - **`exportacoes_consultorio`**: `id uuid`, `tenant_id`, `solicitado_por uuid not null`, `status text` (CHECK `in ('pendente','pronta','falhou','expirada')`), `arquivos jsonb` (`[{ nome, bytes, patientId? }]`, nulo até pronta; rev.: o `patientId` do ZIP de cada paciente, para a auditoria e a recusa do anonimizado), `created_at`, `pronta_em`, `expira_em`, `updated_at`. Recebe `app_enable_tenant_rls` e `app_enable_staff_only` e entra em `STAFF_ONLY`. `REVOKE DELETE, TRUNCATE`. Regras do gatilho `exportacoes_consultorio_regras`: a sessão `nutri` só insere `pendente`, com `solicitado_por = app_current_user()`, e não faz UPDATE; o `worker` muda `status`, `arquivos`, `pronta_em`, `expira_em` e `updated_at`, com as outras colunas fixas; a `recepcao` fica fora pela RLS. Índice `(tenant_id, created_at)`.
  - **`app_pacientes_ativos_do_tenant(p_tenant uuid) RETURNS integer`**: SECURITY DEFINER no molde da 0083 (troca para `worker`, conta `patients.status = 'ativo'` do tenant, devolve o contexto, `search_path` fixo, `REVOKE … FROM PUBLIC`, `GRANT EXECUTE … TO nutri_app_role`). Só aceita o contexto vazio e o `worker`; outra sessão recebe 42501.
  - **`app_tenants_assinatura_da_admin()` refeita:** protege também as colunas novas de `tenants` acima. O `worker` só passa com `current_setting('app.assinatura_motor', true) = 'on'`; sem o marcador, recebe 42501 com a mesma mensagem. Sobre o plano efetivo Essencial: quando `app_plano_efetivo(NEW…) = 'essencial'` e o de `OLD` era outro, toma `pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext(NEW.id::text))` (a mesma trava do gatilho do limite, 0170), e, se `app_pacientes_ativos_do_tenant(NEW.id) > 30`, recusa com `RAISE EXCEPTION 'o plano Essencial não comporta os pacientes ativos do consultório' USING ERRCODE = 'P0001'`.
  - **(rev.) `app_patients_limite_do_plano()` refeita** (corpo da 0170 mais a mudança): toma a trava `pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext(tenant_id::text))` **sempre** que o paciente fica `ativo`, antes de ler o plano, e só depois lê o tenant. Sem isso, um cadastro concorrente lê "completo", não trava, e a troca para o Essencial confirma com 31.
  - **`admin_actions`:** ação nova `ligar_cobranca` (sem alvo), nas listas de `admin_actions_acao_valida` e `admin_actions_alvo_coerente`. (rev.: `confirmar_eliminacao` vai com a entrega da eliminação.)

- [ ] **Step 1: Testes de banco que falham** em `src/db/assinatura-banco.test.ts` (molde `src/db/planos-banco.test.ts` da Entrega 1):
  - `worker sem o marcador não muda a assinatura`: em `withTenant({ role: 'worker' })`, `update tenants set assinatura_estado = 'teste'` dá `42501`. Com `select set_config('app.assinatura_motor','on',true)` antes, passa. O contexto vazio passa sem marcador. A `nutri` dá `42501` também nas colunas novas (`assinatura_pausa_de`, `assinatura_ciclo_ref`, `eliminacao_inventario`).
  - `Essencial só cabendo`: com tenant `isenta` e 31 ativos, `update … set assinatura_estado='ativa', plano='essencial'` no contexto vazio dá `P0001` com a mensagem acima. Com 30 ativos passa. Com `consultorio` e 31 passa. Já `ativa/essencial` com 31 (gravado antes do gatilho, por `set session_replication_role` no teste) recebendo UPDATE de outra coluna passa (só a **entrada** no Essencial confere). **(rev.)** `pausada` com plano Essencial vinda de `teste` com 31 ativos dá `P0001`.
  - **(rev.) corrida do Essencial:** duas conexões, uma cadastrando o 31º paciente e outra trocando o plano para Essencial com 30; em qualquer ordem, uma das duas é recusada e o consultório termina com no máximo 30 ativos no Essencial.
  - `app_pacientes_ativos_do_tenant`: conta só `ativo` do tenant pedido. Na sessão `nutri` dá `42501`.
  - `cobranca_config`: a linha existe com `ligada_em` nulo e `bloqueio_ligado = false`. UPDATE pela `nutri` e pelo `worker` dá `42501`, e pelo contexto vazio passa. INSERT e DELETE são recusados (`42501`, privilégio).
  - `assinatura_avisos`: o `worker` insere; o mesmo `(tenant, tipo, referencia)` com `on conflict do nothing` não duplica; a `nutri` insere e dá `42501`; UPDATE e DELETE são recusados.
  - `exportacoes_consultorio`: a `nutri` insere `pendente` com o próprio id; com `status='pronta'` ou `solicitado_por` de outra pessoa dá `42501`; UPDATE pela `nutri` dá `42501`; o `worker` leva a `pronta`; a `recepcao` não lê.
  - `assinatura_historico`: o `worker` insere; a `nutri` dá `42501`; o mesmo `(tenant, dia, tipo)` não duplica. `assinatura_resumos`: o `worker` insere o dia uma vez; a `nutri` e o admin dão `42501`.
  - `admin_actions` aceita `ligar_cobranca` sem alvo.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/db/assinatura-banco.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Esquema Drizzle e `pnpm db:generate`** (0171: só `ADD COLUMN` com default, `CREATE TABLE` e troca de CHECK, no padrão "expandir"; nenhuma linha muda de comportamento).
- [ ] **Step 4: Migration custom 0172**, com cabeçalho explicando o porquê (molde da 0170). Inclui RLS, gatilhos e funções acima e o `INSERT INTO cobranca_config DEFAULT VALUES`. `CREATE OR REPLACE` de `app_tenants_assinatura_da_admin` com o corpo da 0170 mais as regras novas.
- [ ] **Step 5: Guardas.** `STAFF_ONLY` recebe `assinatura_avisos`, `assinatura_historico` e `exportacoes_consultorio`. `FUNCOES_COM_PAPEL` recebe `app_tenants_assinatura_da_admin` (motivo atualizado: "admin, e worker só com o marcador do motor"), `app_patients_limite_do_plano` (motivo atualizado: trava sempre), `app_assinatura_avisos_do_worker` (recusa), `app_assinatura_historico_do_worker` (recusa), `app_assinatura_resumos_do_worker` (recusa), `app_exportacoes_consultorio_regras` (recusa), `app_cobranca_config_da_admin` (recusa) e `app_pacientes_ativos_do_tenant` (recusa). Em `test/isolamento.test.ts`, as três tabelas com `tenant_id` entram em `FABRICAS`; `assinatura_avisos` e `assinatura_historico` também em `SO_INSERE` e `PAPEL_DA_FABRICA` (`worker`); `exportacoes_consultorio` também em `SEM_DELETE`, `DELETE_REVOGADO` e `IMUTAVEIS`. Em `src/db/migrate-owner.test.ts`, `app_pacientes_ativos_do_tenant` com dono `NOBYPASSRLS`.
- [ ] **Step 6: Aplicar no dev e rodar.** `pnpm db:migrate && pnpm vitest run src/db/assinatura-banco.test.ts src/db/planos-banco.test.ts src/db/rls-guard.test.ts src/db/migrate.test.ts src/db/migrate-owner.test.ts test/isolamento.test.ts`. Esperado: PASS.
- [ ] **Step 7: Commit.** `feat(assinatura): colunas do ciclo, config global, avisos e exportação no banco (E2-01)`.

---

### Task 2 (E2-01b): Máquina de estados pura e acesso do consultório

**Files:**
- Create: `src/modules/assinatura/maquina.ts`, `src/modules/assinatura/acesso.ts`, `src/modules/assinatura/textos.ts`.
- Test: `src/modules/assinatura/maquina.test.ts`, `src/modules/assinatura/acesso.test.ts`.

**Interfaces:**
- Consumes: `EstadoAssinatura` (`src/modules/planos/catalogo.ts`), `hojeNoFuso`/`somarDias` (`src/modules/pacientes/datas.ts:23,53`).
- Produces (`maquina.ts`):
  - `FUSO_DA_COBRANCA = 'America/Sao_Paulo'`; `DIAS_DO_TESTE = 30`, `DIAS_DE_TOLERANCIA = 7`, `DIAS_DE_EXPORTACAO = 30`, `DIAS_SO_AVISA = 7`.
  - `TIPOS_DE_AVISO = ['teste_20','teste_27','teste_30','atraso_1','atraso_3','atraso_6','exportar_0','exportar_23','exportar_29','encerrada_0'] as const`, `type TipoDeAviso`.
  - `type SituacaoDoCiclo = { estado: EstadoAssinatura; estadoEm: Date; periodoFim: string | null; cicloRef: string | null }` (`periodoFim` e `cicloRef` em `AAAA-MM-DD`).
  - `diaDoCiclo(s: SituacaoDoCiclo, hoje: string): number`: no atraso, dias desde `periodoFim`; nos outros estados, dias desde a data de `estadoEm` em `FUSO_DA_COBRANCA`.
  - `referenciaDoAviso(s: SituacaoDoCiclo): string`: **(rev.)** `cicloRef` quando gravado; sem ele (contas antigas), `periodoFim` no atraso e, nos outros, a data de `estadoEm` em Brasília. A pausa e a retomada não mudam `cicloRef`, então os avisos já enviados continuam contando.
  - `type Passo = { para: EstadoAssinatura | null; bloqueante: boolean; seguradaPeloModo: EstadoAssinatura | null; aviso: TipoDeAviso | null; pulados: TipoDeAviso[] }`.
  - `proximoPasso(s: SituacaoDoCiclo, hoje: string, regras: { bloqueioLiberado: boolean }, jaRegistrados: ReadonlySet<TipoDeAviso>): Passo`.
  - `avisoDeEntrada(estado: EstadoAssinatura): TipoDeAviso | null` (`so_exportar` → `exportar_0`, `encerrada` → `encerrada_0`, os outros → `null`).
  - `bloqueioLiberado(config: { ligadaEm: Date | null; bloqueioLigado: boolean }, agora: Date): boolean`.
  - `diasRestantesDoTeste(estadoEm: Date, hoje: string): number` (`30 − dia`, mínimo 0).
- Produces (`acesso.ts`): `type AcessoDoConsultorio = 'aberto' | 'so_exportar' | 'fechado'`; `acessoDoConsultorio(t: { status: string; assinaturaEstado: string; dadosEliminadosEm?: Date | null }): AcessoDoConsultorio`, que dá `fechado` para `suspensa`, `encerrada` e eliminado, `so_exportar` para `so_exportar` e `aberto` para o resto; `EXPORTACAO_COMPLETA_PATH = '/conta/exportacao-completa'` (rev.: fora do layout do painel); `ROTAS_DO_SO_EXPORTAR`, com `EXPORTACAO_COMPLETA_PATH`, `/api/painel/exportacao-completa` (prefixo) e `SECURITY_PATH`.
- Produces (`textos.ts`): `MSG_ASSINATURA` com os textos fixos das Tasks 4–9 (copiados daqui, nenhuma trilha cria outro).

**Regras de `proximoPasso`** (a tabela do teste é a especificação):
- `teste`: aviso devido em `dia ≥ 20/27/30`; `dia ≥ 31` → `so_exportar` (bloqueante).
- `ativa`: `periodoFim` não nulo e `hoje > periodoFim` → `em_atraso` (não bloqueante); sem avisos.
- `em_atraso`: avisos em `dia ≥ 1/3/6`; `dia ≥ 8` → `so_exportar` (bloqueante).
- `so_exportar`: avisos em `dia ≥ 23/29` (`exportar_0` é de entrada); `dia ≥ 30` → `encerrada` (bloqueante).
- `encerrada`, `isenta`, `pausada`: nada.
- O aviso é o **maior** devido que não está em `jaRegistrados`; os devidos menores não registrados vão para `pulados`.
- Se a data de `estadoEm` em Brasília é `hoje`, `para = null` (nunca dois estados no mesmo dia).
- Bloqueante com `!regras.bloqueioLiberado`: `para = null` e `seguradaPeloModo = <o estado que seria>`.

- [ ] **Step 1: Testes que falham.**
  - Tabela de `proximoPasso` por estado × dia: teste nos dias 0, 19, 20, 26, 27, 30, 31 e 45; atraso nos dias 0, 1, 2, 3, 6, 7, 8; só exportar nos dias 0, 23, 29, 30; com `bloqueioLiberado` verdadeiro e falso.
  - O caso de recuperação: teste no dia 28 sem nada registrado dá `aviso: 'teste_27'` e `pulados: ['teste_20']`.
  - **(rev.)** `referenciaDoAviso` com `cicloRef` gravado devolve `cicloRef` mesmo com `estadoEm` recalculado por uma retomada.
  - `nunca dois estados`: `estadoEm` hoje e dia calculado 31 dá `para: null`.
  - **Review Focus 1:** `estadoEm = 2027-01-06T02:30:00Z` (05/01 às 23:30 de Brasília) tem `diaDoCiclo` 0 em `'2027-01-05'` e 31 em `'2027-02-05'`.
  - `bloqueioLiberado` é falso com `ligadaEm` nulo, falso no dia 6 depois da ligação com a chave ligada e verdadeiro no dia 7 com a chave ligada.
  - `acessoDoConsultorio` nas 7 × 2 combinações de estado × status e com `dadosEliminadosEm`.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/assinatura`. Esperado: FAIL.
- [ ] **Step 3: Implementar** as três unidades, sem acesso a banco, relógio nem `Date.now()`.
- [ ] **Step 4: Rodar.** Mesmo comando → PASS. `pnpm typecheck && pnpm lint` sem erro.
- [ ] **Step 5: Commit.** `feat(assinatura): máquina de estados pura e acesso do consultório (E2-01)`.

---

### Task 3 (E2-02): Motor diário, idempotente, só avisando

**Files:**
- Create: `src/modules/assinatura/motor.ts`, `src/worker/assinatura.ts`, `src/modules/plataforma/cobranca.ts` (só `lerConfigDaCobranca` nesta tarefa).
- Modify: `src/jobs/queues.ts`, `src/worker/index.ts` (uma chamada a `registrarFilasDaAssinatura`), `src/email/types.ts`, `src/email/templates.tsx`.
- Test: `src/modules/assinatura/motor.test.ts`, `src/email/render.test.ts`.

**Interfaces:**
- Consumes: Task 1 (colunas, `assinatura_avisos`, marcador), Task 2 (`proximoPasso`, `avisoDeEntrada`, `bloqueioLiberado`, `referenciaDoAviso`), `emailsDaNutri` (`src/modules/agenda/aviso-nutri.ts:19`), `enqueueEmail` (`src/email/queue.ts`).
- Produces:
  - `lerConfigDaCobranca(q: Queryable): Promise<{ ligadaEm: Date | null; bloqueioLigado: boolean }>`. Sem a linha, devolve desligada.
  - `ligarMarcadorDoMotor(tx: Tx): Promise<void>` (`set_config('app.assinatura_motor','on',true)`), usada só por `motor.ts` (rev.: a ligação, o aceite do convite, a pausa, a retomada e a reativação rodam no contexto vazio, que o gatilho já aceita sem marcador) — guarda por `grep` no teste do motor: nenhum outro arquivo de `src/` cita `app.assinatura_motor`.
  - `type ResultadoDoMotor = { mudaram: { tenantId: string; nome: string; de: EstadoAssinatura; para: EstadoAssinatura }[]; seguradas: { tenantId: string; nome: string; para: EstadoAssinatura }[]; avisos: number; aguardandoEliminacao: { tenantId: string; nome: string }[]; falhas: { tenantId: string; nome: string }[]; modo: 'so_avisa' | 'bloqueio' }`.
  - `rodarMotor(db: Db, agora: Date, deps?: { enfileirar?: (msg: EmailMessage, tx: Tx) => Promise<unknown> }): Promise<ResultadoDoMotor>`.
  - **Todos os tipos de e-mail novos desta entrega** (para as trilhas não disputarem `types.ts` e `templates.tsx`): `assinatura_aviso` `{ para; aviso: TipoDeAviso; consultorio: string; ate: string; link: string }`, `resumo_assinaturas` `{ para; data: string; modo; mudaram; seguradas; aguardandoEliminacao; falhas; painelUrl }` (só nomes de consultório), `eliminacao_pendente` `{ para; consultorio: string; inventario: Inventario; link: string }`, `exportacao_consultorio_pronta` `{ para; link: string; validoAte: string }`. (rev.: `eliminacao_concluida` vai com a entrega da eliminação.) Os textos ficam em `MSG_ASSINATURA` (Task 4).
  - Fila `assinaturas-motor` em `QUEUES` (`{ retryLimit: 2, retryDelay: 600, expireInSeconds: 1800 }`), agendada `'0 8 * * *'` com `tz: 'America/Sao_Paulo'`. **(rev.)** Fila `assinaturas-resumo` (`{ retryLimit: 3, retryDelay: 600, expireInSeconds: 900 }`), agendada `'30 8 * * *'` no mesmo fuso, independente do motor (uma falha do resumo nunca faz o motor rodar de novo). Fila `exportacao-consultorio` (`{ retryLimit: 2, retryDelay: 300, expireInSeconds: 3600, deleteAfterSeconds: 86_400 }`) já declarada aqui; o handler vem na Task 7. (rev.: sem a fila `eliminar-consultorio` nesta entrega.)

**Fluxo de `rodarMotor`:** lê a config; sem `ligadaEm`, devolve o resultado vazio. Lista as contas (`tenants`, fora da RLS, só em `src/modules/plataforma` e aqui pela regra 1: acrescente `src/modules/assinatura/motor.ts` à lista do `CLAUDE.md` na Task 10) com `status = 'ativa'`, `dados_eliminados_em is null` e estado em (`teste`, `ativa`, `em_atraso`, `so_exportar`, `encerrada`). Para cada conta, numa transação `withTenant({ tenantId, role: 'worker' })`: `select … from tenants … for no key update` (rev.: como `src/modules/ia/ativacao.ts:33`; o `for update` travaria toda gravação com chave estrangeira para o tenant), `ligarMarcadorDoMotor`, leitura dos avisos já registrados da `referenciaDoAviso` atual, `proximoPasso`. Depois: UPDATE da transição (`assinatura_estado`, `assinatura_estado_em = agora`, `assinatura_ciclo_ref` = hoje em Brasília; no `→ em_atraso`, o vencimento), a linha de `assinatura_historico` (`mudou` ou `segurada`, rev.), inserção dos avisos (`enviado` e `pulados`) com `on conflict do nothing returning`, o aviso de entrada do estado novo, uma segunda chamada a `proximoPasso` com a situação já transicionada (o `para` sai nulo pela regra do mesmo dia, mas o aviso devido sai, como o `atraso_1` no dia seguinte ao vencimento) e o e-mail de cada `enviado` **efetivamente inserido**, pela mesma `tx`. Erro numa conta: registra só o nome do erro (regra RNF-11), grava `falhou` em `assinatura_historico` numa transação nova (rev.) e segue para a próxima. O uso de `emailsDaNutri` pelo motor entra na lista do `CLAUDE.md` na Task 10 (rev.).

- [ ] **Step 1: Testes que falham** (`motor.test.ts`, com `makeDb`, `novoTenant` e relógio passado como parâmetro):
  - `adormecido`: com a config desligada, nenhuma mudança e nenhum aviso.
  - `teste no dia 20`: com a cobrança ligada e uma conta em teste há 20 dias, um `assinatura_aviso` `teste_20` para cada e-mail da nutricionista e uma linha `enviado`.
  - **Review Focus 2, `duas vezes no mesmo dia`:** a segunda execução com o mesmo `agora` dá 0 aviso e 0 mudança. O mesmo com a primeira execução derrubada no meio (um `enfileirar` que lança na segunda conta): a primeira conta não repete, a segunda sai na nova tentativa.
  - `só avisa`: teste no dia 31 com `bloqueio_ligado = false` continua `teste`, e o resultado traz `seguradas: [{ para: 'so_exportar' }]`. Com a chave ligada e 7 dias depois da ligação, vai a `so_exportar` e sai `exportar_0`.
  - `ativa vencida`: `periodo_fim` ontem leva a `em_atraso` mesmo no modo só avisa (não bloqueia).
  - **(rev.) histórico:** cada transição e cada segurada gravam uma linha em `assinatura_historico`; a segunda execução do dia não grava outra.
  - `suspensa`, `isenta` e `pausada` são puladas.
  - `marcador`: `grep` em `src/` não acha `app.assinatura_motor` fora dos três arquivos permitidos.
  - `render.test.ts`: cada tipo novo renderiza assunto e corpo sem `undefined`.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/assinatura/motor.test.ts src/email/render.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** `cobranca.ts` (leitura), `motor.ts`, os tipos e modelos de e-mail e `src/worker/assinatura.ts`, com `registrarFilasDaAssinatura(boss: PgBoss, deps: { getDb: () => Db; paraAdmins: … })` e o handler do motor, que chama `rodarMotor` e faz `logger.info` com as contagens (rev.: o resumo é outro job, Task 5).
- [ ] **Step 4: Rodar.** Mesmo comando → PASS. `pnpm vitest run src/jobs src/worker` → PASS (guarda das filas).
- [ ] **Step 5: Commit.** `feat(assinatura): motor diário idempotente, só avisando (E2-02)`.

---

### Task 4 (E2-03): Avisos por e-mail e faixa no painel

**Files:**
- Modify: `src/modules/assinatura/textos.ts`, `src/email/templates.tsx` (corpo dos modelos da Task 3), `src/app/painel/layout.tsx`, `src/app/painel/configuracoes/plano/page.tsx` (Entrega 1).
- Create: `src/app/painel/faixa-da-assinatura.tsx`.
- Test: `src/modules/assinatura/textos.test.ts`, `src/app/painel/faixa-da-assinatura.test.tsx`, `src/app/painel/configuracoes/plano/page.test.ts`.

**Interfaces:**
- Consumes: `diaDoCiclo`, `diasRestantesDoTeste` (Task 2).
- Produces: `textoDaFaixa(t: { assinaturaEstado: string; assinaturaEstadoEm: Date; assinaturaPeriodoFim: string | null }, hoje: string): { texto: string; tom: 'aviso' | 'alerta' } | null`.

**Textos fixos** (`MSG_ASSINATURA`; `{x}` é substituído):

| Aviso | Assunto do e-mail | Frase principal |
|---|---|---|
| `teste_20` | Faltam 10 dias do seu teste do NutriDeby | O teste do consultório {consultorio} termina em {ate}. Para continuar, escolha um plano em Configurações › Plano e cobrança. |
| `teste_27` | Faltam 3 dias do seu teste do NutriDeby | (a mesma) |
| `teste_30` | Hoje é o último dia do seu teste do NutriDeby | O teste do consultório {consultorio} termina hoje. A partir de amanhã, o acesso fica limitado à exportação dos dados até que um plano seja pago. |
| `atraso_1`, `atraso_3`, `atraso_6` | O pagamento do NutriDeby está em atraso | O pagamento do consultório {consultorio} venceu. Tudo continua funcionando até {ate}; depois disso, o acesso fica limitado à exportação dos dados. |
| `exportar_0` | O acesso ao NutriDeby está limitado à exportação | O consultório {consultorio} pode baixar todos os dados até {ate}, em Exportação completa. Depois desse prazo, a conta é encerrada. |
| `exportar_23` | Faltam 7 dias para baixar os dados do NutriDeby | (a do `exportar_0`) |
| `exportar_29` | Amanhã termina o prazo para baixar os dados do NutriDeby | (a do `exportar_0`) e a frase da guarda |
| `encerrada_0` (nutricionista) | O prazo de exportação do NutriDeby terminou | A conta do consultório {consultorio} foi encerrada. Nenhum dado é apagado sem a confirmação do NutriDeby. + frase da guarda |

Frase da guarda (DPA, cláusula 13): "Lembre-se: a guarda do prontuário dos seus pacientes continua sendo dever seu. Guarde a exportação em lugar seguro."
Faixa: teste nos dias 20 a 29: "Faltam {n} dias do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança." (tom `aviso`). Teste no dia 30: "Hoje é o último dia do teste do NutriDeby. Veja o plano em Configurações › Plano e cobrança." (tom `alerta`). Teste no dia 31 ou mais, enquanto segurado pelo modo só avisa: "O teste do NutriDeby terminou. Fale com o suporte para escolher um plano." (tom `alerta`). Em atraso: "O pagamento do NutriDeby está em atraso. Para não perder o acesso, regularize até {data}." (tom `alerta`).
Tela Plano e cobrança, no teste: "Teste até {data do dia 30}. Faltam {n} dias."

- [ ] **Step 1: Testes que falham.** `textoDaFaixa` nos dias 19 (nulo), 20, 29, 30 e 35 do teste, em atraso, e nulo em `isenta`, `ativa`, `pausada` e `so_exportar`. A faixa aparece no layout para `nutri` e não para `recepcao` (teste do componente com o papel). A tela Plano e cobrança mostra "Faltam 12 dias" no dia 18. Cada e-mail de aviso tem o assunto e a frase da tabela, e o `exportar_29` e o `encerrada_0` levam a frase da guarda.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/assinatura/textos.test.ts src/app/painel/faixa-da-assinatura.test.tsx src/app/painel/configuracoes/plano src/email/render.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** (a faixa é server component com `role="status"` e cores dos tokens de aviso e alerta que o painel já usa; nada de `value` controlado).
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/painel/rotas-axe.test.ts`. Esperado: PASS.
- [ ] **Step 5: Commit.** `feat(assinatura): avisos por e-mail e faixa no painel (E2-03)`.

---

### Task 5 (E2-04): Resumo diário aos admins

**Files:**
- Create: `src/modules/assinatura/resumo.ts`.
- Modify: `src/worker/assinatura.ts`, `src/email/templates.tsx` (corpo do `resumo_assinaturas`).
- Test: `src/modules/assinatura/resumo.test.ts`.

**Interfaces:**
- Consumes: `assinatura_historico` e `assinatura_resumos` (Task 1), `emailsDosAdmins(tx)` (`monitoramento.ts`).
- Produces: **(rev.)** `enviarResumo(db: Db, agora: Date, deps: { enfileirar? }): Promise<number>` (quantos admins), handler da fila `assinaturas-resumo` (08:30). Monta o resumo **do que foi gravado** no dia em Brasília (`assinatura_historico`) e das contas `encerrada` com inventário enviado; numa transação, `insert into assinatura_resumos (dia) … on conflict do nothing returning` e, só se inseriu, um e-mail por admin. Não envia quando a cobrança está desligada.

Texto: assunto "NutriDeby: resumo das assinaturas de {dd/mm/aaaa}". Seções, nesta ordem e só com o nome do consultório: "Mudaram de situação" ("{nome}: {de} → {para}"); "Seriam bloqueadas hoje, mas o motor só está avisando" ("{nome}: iria para {para}"); "Aguardando a sua confirmação para eliminar os dados"; "Falhas" ("{nome}: o motor não conseguiu processar; tenta de novo amanhã"). Sem nada: "Nada mudou hoje." Rodapé: "Modo: só avisa" ou "Modo: bloqueio automático ligado".

- [ ] **Step 1: Testes que falham.** O resumo com as quatro listas, o resumo vazio ("Nada mudou hoje."), nenhum envio com a cobrança desligada, um e-mail por admin na mesma transação, **(rev.)** o resumo que falha no envio e roda de novo sai uma vez só e com as mudanças do dia, a segunda execução no mesmo dia não manda nada, e nenhum nome de paciente no corpo (o teste monta uma conta com paciente "Maria Teste" e confere que o nome não aparece).
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/assinatura/resumo.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** e registrar o handler de `assinaturas-resumo` em `src/worker/assinatura.ts`.
- [ ] **Step 4: Rodar.** Mesmo comando → PASS.
- [ ] **Step 5: Commit.** `feat(assinatura): resumo diário aos admins (E2-04)`.

---

### Task 6 (E2-05): "Só exportar" nas regras de sessão, no portal, na página pública e nos jobs

**Files:**
- Modify: (rev.: mais os cinco arquivos de paciente e públicos da guarda abaixo) `src/lib/session-rules.ts` (`evaluateSession` :158), `src/lib/session.ts` (:84), `src/lib/api-auth.ts` (:60), `src/lib/auth.ts` (`session.create.before` :110 e `after` :128), `src/modules/plataforma/tenant-status.ts`, `src/modules/portal/vinculos.ts` (`tenantStatus`), `src/modules/agenda/agendamento-publico.ts` (:145), `src/modules/notificacoes/agendar.ts` (:226) e os chamadores de `tenantIsActive` da guarda abaixo.
- Test: `src/lib/session-rules.test.ts`, `src/modules/portal/vinculos.test.ts`, `src/modules/agenda/agendamento-publico.test.ts`, `src/modules/assinatura/acesso-guarda.test.ts`.

**Interfaces:**
- Consumes: `acessoDoConsultorio`, `ROTAS_DO_SO_EXPORTAR`, `EXPORTACAO_COMPLETA_PATH` (Task 2).
- Produces:
  - `evaluateSession`: a entrada `tenantStatus` dá lugar a `acesso?: AcessoDoConsultorio | null`. O `SessionDecision` ganha `'so-exportar'`. Regras: `fechado` → `'suspended'`. `so_exportar` → a `nutri` recebe `'ok'` só em caminho que começa por um item de `ROTAS_DO_SO_EXPORTAR` e `'so-exportar'` nos outros; `recepcao` e `paciente` recebem `'suspended'`. Em `requireUserComTenant`, `'so-exportar'` vira `redirect(EXPORTACAO_COMPLETA_PATH)`; em `api-auth.ts`, 403 pelo `recusaApi` (`{ erro, … }`, `src/lib/api-auth.ts:30-31`; rev.) com `MSG_ASSINATURA.soExportarApi` (texto: "O acesso a este consultório está limitado à exportação dos dados.").
  - `getAcessoDoConsultorio(db: Db, tenantId: string): Promise<AcessoDoConsultorio | null>` e `tenantEmUso(db: Db, tenantId: string): Promise<boolean>` (`=== 'aberto'`), em `tenant-status.ts`.
  - `auth.ts`: uma sessão nova é recusada com `CONTA_SUSPENSA` quando o acesso é `fechado`, ou quando é `so_exportar` e o papel não é `nutri`.
  - `vinculos.ts`: `tenantStatus` = `'ativa'` só com o acesso `aberto` (lê também `assinatura_estado`); com isso o portal e a escolha de vínculo já recusam.
  - `agendamento-publico.ts:145`: `acessoDoConsultorio(t) !== 'aberto'` → `{ estado: 'suspensa' }`.
- **Guarda `acesso-guarda.test.ts`:** lista fechada de cada arquivo de `src/` (fora de testes) que chama `tenantIsActive(` ou `getTenantStatus(` **ou lê o status do tenant direto** (rev.: busca também `status: tenants.status`, `tenant.status !== 'ativa'`, `tenant.status === 'ativa'`, `t.status` em arquivo que lê `tenants`), com a decisão de cada um. Arquivo novo na busca ou decisão faltando quebra o teste. O motivo vai escrito ao lado de cada item. Decisões:
  - `tenantEmUso` (ou `acessoDoConsultorio(t) !== 'aberto'`): os jobs que agem por conta própria para paciente ou equipe (`lamina-job.ts`, `plano-pdf-job.ts`, `documento-pdf-job.ts`, `relatorio-composicao-job.ts`, `formulario-pdf-job.ts`, `google-agenda/sincronizar.ts`, `notificacoes/agendar.ts`, o handler `google-agenda` de `src/worker/index.ts` :405) e, **(rev.)**, os fluxos de paciente e públicos que leem o status direto: `src/modules/nps/envio-job.ts:112`, `src/modules/documentos/link-documento.ts:117`, `src/modules/questionarios/paciente.ts:143`, `src/modules/agenda/acoes-link.ts:80` e `src/modules/agenda/agendamento-publico.ts:197` (`gravarPedido`: o POST direto não pode agendar).
  - Ficam no status só (`tenantIsActive`): **(rev.) o job de e-mail** (`src/worker/index.ts:105` → `processEmailJob`, `src/email/job.ts:16`: os avisos do ciclo e do DPA precisam sair em só exportar e encerrada), `password-links.ts` (a nutricionista em só exportar precisa redefinir a senha) e `pacientes/exportacao-job.ts` (pedido feito antes).

- [ ] **Step 1: Testes que falham.**
  - `session-rules.test.ts` (**Review Focus 3**): `nutri` + `so_exportar` em `/painel/pacientes` dá `'so-exportar'`, em `EXPORTACAO_COMPLETA_PATH` dá `'ok'`, em `/api/painel/exportacao-completa/x/y` dá `'ok'` e em `SECURITY_PATH` dá `'ok'`; `recepcao` + `so_exportar` dá `'suspended'`; `paciente` + `so_exportar` dá `'suspended'`; `fechado` dá `'suspended'` para todos; `aberto` não muda nada (os casos existentes passam com `acesso: 'aberto'` no lugar de `tenantStatus: 'ativa'`).
  - `vinculos.test.ts`: o vínculo de consultório em `so_exportar` volta com `tenantStatus: 'suspensa'`, e o de outro consultório aberto continua `ativa`.
  - `agendamento-publico.test.ts`: `/n/[slug]` de consultório em `so_exportar` dá `estado: 'suspensa'`, e **(rev.)** `gravarPedido` direto também é recusado.
  - **(rev.)** `email/job.test.ts`: `processEmailJob` de um `assinatura_aviso` para conta em `so_exportar` dá `'enviado'`; para conta `suspensa`, `'ignorado'`.
  - **(rev.)** um teste por fluxo novo da guarda (NPS, link do documento, questionário do paciente, link da consulta): com o consultório em `so_exportar`, recusado como suspenso.
  - `acesso-guarda.test.ts`: a lista confere com o `grep`.
  - O teste de `auth.ts` que já cobre `CONTA_SUSPENSA` ganha os dois casos novos.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/lib src/modules/portal src/modules/agenda/agendamento-publico.test.ts src/modules/assinatura/acesso-guarda.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Troque `tenantStatus` por `acesso` nos dois chamadores de `evaluateSession`, sem leitura nova de banco (o `tenant` já vem lido; a assinatura está nele).
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app` → PASS.
- [ ] **Step 5: Commit.** `feat(assinatura): estado só exportar nas sessões, no portal e nos jobs (E2-05)`.

---

### Task 7 (E2-06): Exportação completa do consultório

**Files:**
- Create: `src/modules/assinatura/exportacao-completa.ts`, `src/modules/assinatura/exportacao-completa-job.ts`, `src/app/conta/exportacao-completa/{page.tsx,actions.ts}` (rev.: fora do layout do painel, como `src/app/conta/seguranca`), `src/app/api/painel/exportacao-completa/[id]/[arquivo]/route.ts`.
- Modify: `src/modules/pacientes/exportacao-job.ts` (extrair a escrita do ZIP de um paciente de `gerarExportacao` :1468 numa função reaproveitável, sem mudar o comportamento), `src/worker/assinatura.ts`, `src/worker/index.ts` (handler `retencao-lgpd`; rev.), `src/modules/plataforma/audit.ts` (`ENTIDADE_ROTULO`; rev.), `src/app/painel/configuracoes/page.tsx` (`CARTOES`), `e2e/painel-rotas.ts`, `src/modules/busca/telas.ts`.
- Test: `src/modules/assinatura/exportacao-completa.test.ts`, `src/app/api/painel/exportacao-completa/[id]/[arquivo]/route.test.ts`, `src/app/conta/exportacao-completa/page.test.ts`, um E2E em `e2e/` (rev.).

**Interfaces:**
- Consumes: Task 1 (`exportacoes_consultorio`), Task 2 (`EXPORTACAO_COMPLETA_PATH`), Task 6 (`getAcessoDoConsultorio`), `recordAudit` (`src/modules/plataforma/audit.ts:15`), `montarDados` (`exportacao-job.ts:984`).
- Produces:
  - **(rev.)** `zipDoPaciente(db: Db, tenant: TenantRow, patientId: string, deps: { dataDir: string; now: Date }): Promise<Buffer>`, em `exportacao-job.ts`, com o mesmo conteúdo do escopo `equipe`; cada chamador grava do seu jeito (`gerarExportacao` continua por `salvarArquivo`, com a trava do paciente e a cota, `exportacao-job.ts:1530-1583`; a exportação completa grava na pasta dela).
  - `pedirExportacaoCompleta(ctx: TenantContext, deps?: { db?; boss?; now? }): Promise<string>`: só `ctx.role === 'nutri'`; com acesso `fechado`, `ExportacaoIndisponivelError`; reaproveita a pendente de menos de 30 min; enfileira `exportacao-consultorio` `{ tenantId, exportacaoId }` na mesma transação.
  - `ultimaExportacaoCompleta(ctx: TenantContext): Promise<{ id; status; arquivos; expiraEm } | null>`.
  - `gerarExportacaoCompleta(data: { tenantId: string; exportacaoId: string }, deps: { db; dataDir; now; enfileirar? }): Promise<'pronta' | 'falhou' | 'ignorada'>`: um ZIP por paciente não anonimizado (`paciente-<id>.zip`, nunca o nome no arquivo), `agenda.csv` e `financeiro.csv` em `${dataDir}/exportacoes-consultorio/<tenantId>/<exportacaoId>/`; `pronta` com `arquivos` e `expira_em = now + 7 dias`; e-mail `exportacao_consultorio_pronta` para quem pediu. Roda no contexto `worker` do tenant. **(rev.)** Na nova tentativa, pula o ZIP de paciente que já está na pasta com o tamanho certo (continua de onde parou).
  - `expirarExportacoesCompletas(db, now, deps): Promise<number>`: apaga a pasta e marca `expirada`; **(rev.)** a `pendente` com mais de 2 horas vira `falhou` (como `expirarExportacoesVencidas`). Chamada no handler `retencao-lgpd` de `src/worker/index.ts` (ao lado de `expirarExportacoesVencidas`).
  - Rota GET: `requireApiNutri` (`src/lib/tenant-session.ts:53`; rev.); `id` que não é UUID → 404 (rev.: sem isso, 22P02 e 500); a exportação do próprio tenant, `pronta` e não vencida; `arquivo` tem de ser exatamente um `nome` de `arquivos` (sem `/` nem `..`); **(rev.)** ZIP de paciente que foi anonimizado depois da geração → 404; `recordAudit(tx, { acao: 'exportar', entidade: 'exportacao_consultorio', entidadeId: id, patientId })` antes do stream, com `patientId` = o do ZIP (o download aparece no Histórico de acessos do paciente, como a exportação por paciente, `exportacao.ts:107`) e `null` nas planilhas; a entidade nova entra em `ENTIDADE_ROTULO` (`audit.ts:61`) como "Exportação completa do consultório". Fora disso, 404 sem auditoria.
  - Colunas do CSV: agenda = `Data;Hora;Paciente;Situação;Local;Tipo`; financeiro = `Data;Tipo;Categoria;Descrição;Paciente;Valor;Situação;Forma de pagamento` (as leituras do financeiro na sessão `worker` seguem o padrão de `src/modules/financeiro/titular.ts`, e o arquivo entra na lista do `CLAUDE.md` na Task 10).
  - Página "Exportação completa do consultório" em `/conta/exportacao-completa` (`requireNutri(EXPORTACAO_COMPLETA_PATH, { permitirDpaPendente: true })`; rev.: com o DPA pendente ela também abre, para a exportação nunca ficar presa atrás de outra tela; com link "Voltar ao painel" só com o acesso `aberto`): texto normal "Baixe de uma vez os dados de todos os pacientes, a agenda e o financeiro. Os arquivos ficam disponíveis por 7 dias."; em `so_exportar`, antes dele, "O acesso ao NutriDeby está limitado à exportação dos dados até {data}." (data = dia 30 do estado); botão "Gerar a exportação completa"; lista de links com o tamanho de cada arquivo; pendente: "Gerando a exportação. Avisamos por e-mail quando terminar." Cartão em `CARTOES` com título "Exportação completa" e descrição "Todos os dados do consultório em arquivos.".

- [ ] **Step 1: Testes que falham.** O job gera um ZIP por paciente (2 pacientes, 1 anonimizado → 1 ZIP), mais `agenda.csv` com BOM, `;` e data no fuso, mais `financeiro.csv`; `gerarExportacao` continua passando nos testes atuais. O pedido pela `recepcao` é recusado. Com acesso `fechado`, recusado. Uma segunda pendente reaproveita a primeira. **Review Focus 4 (rota):** `..%2Fx`, arquivo fora da lista, pedido de outro tenant e pedido vencido dão 404 e 0 linhas de auditoria; o arquivo válido dá 200 e 1 linha de auditoria. A expiração apaga a pasta. A página em `so_exportar` mostra o aviso com a data. **(rev.)** A auditoria do ZIP leva o `patientId`; o ZIP de paciente anonimizado depois da geração dá 404; `id` inválido dá 404; a `pendente` antiga vira `falhou`; a nova tentativa não refaz os ZIPs prontos. **(rev.) E2E:** nutricionista com o consultório em `so_exportar` abre `/conta/exportacao-completa` com 200, sem redirecionar, e `/painel/pacientes` leva até ela.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/assinatura/exportacao-completa.test.ts src/app/api/painel/exportacao-completa src/app/conta/exportacao-completa src/modules/pacientes/exportacao`. Esperado: FAIL.
- [ ] **Step 3: Implementar** (`gerarExportacaoCompleta` processa os pacientes em sequência, um de cada vez, para não somar memória).
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/painel/rotas-axe.test.ts src/modules/busca/telas.test.ts src/app/formularios-post.test.ts` → PASS.
- [ ] **Step 5: Commit.** `feat(assinatura): exportação completa do consultório (E2-06)`.

---

### Task 8 (E2-07): Conta encerrada e inventário aos admins (rev.: sem execução da eliminação)

**Files:**
- Create: `src/modules/assinatura/inventario.ts`, `src/app/admin/contas/[id]/inventario-secao.tsx`.
- Modify: `src/modules/assinatura/motor.ts` (na entrada em `encerrada`), `src/email/templates.tsx` (corpo do `eliminacao_pendente`), `src/app/admin/contas/[id]/page.tsx`.
- Test: `src/modules/assinatura/inventario.test.ts`, `src/modules/assinatura/motor.test.ts`, `src/app/admin/contas/[id]/page.test.ts`.

**Interfaces:**
- Consumes: Task 1 (`eliminacao_avisada_em`, `eliminacao_inventario`), Task 3 (motor), `emailsDosAdmins(tx)`.
- Produces:
  - `type Inventario = { pacientes: number; consultas: number; arquivos: number; bytes: number; lancamentos: number }`; `inventarioDoConsultorio(tx: Tx): Promise<Inventario>` (no contexto `worker` do tenant; só `count(*)` e soma de bytes, nenhum dado pessoal).
  - Motor: ao aplicar `→ encerrada`, na mesma transação, grava `eliminacao_avisada_em` e `eliminacao_inventario` e manda `eliminacao_pendente` a cada admin (`emailsDosAdmins(tx)`, link `/admin/contas/<id>`), com o aviso `encerrada_0` à nutricionista. Contas `encerrada` entram em `aguardandoEliminacao` do resumo todo dia.
  - Texto de `eliminacao_pendente`: assunto "NutriDeby: o consultório {consultorio} foi encerrado"; corpo "O prazo de exportação do consultório {consultorio} terminou e a conta foi encerrada. Nada foi apagado. O que seria eliminado: {n} pacientes, {n} consultas, {n} arquivos ({tamanho}), {n} lançamentos. A eliminação dos dados entra numa entrega própria do NutriDeby."
  - Seção da admin (`/admin/contas/[id]`, visível só em `encerrada`; lê só `tenants`): o inventário ("{n} pacientes, {n} consultas, {n} arquivos ({tamanho}), {n} lançamentos"), "Encerrada em {data}." e "A eliminação dos dados entra numa entrega própria, antes da primeira conta encerrada de verdade." Sem botão.

- [ ] **Step 1: Testes que falham.** A entrada em `encerrada` grava o inventário e um e-mail por admin, e a segunda execução não repete. **Sem nenhuma ação, nada é apagado depois de 90 dias de motor** (o loop chama `rodarMotor` 90 vezes e confere os pacientes, arquivos e contas intactos). O inventário conta só o próprio consultório. O e-mail e a seção não têm nome de paciente. A seção não aparece fora de `encerrada`.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/assinatura/inventario.test.ts src/modules/assinatura/motor.test.ts src/app/admin/contas`. Esperado: FAIL.
- [ ] **Step 3: Implementar** inventário, a parte do motor, o modelo de e-mail e a seção (`src/app/admin/sem-tabelas-tenant.test.ts` continua passando: a seção não importa nada de `src/modules/assinatura/inventario.ts`).
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/admin` → PASS.
- [ ] **Step 5: Commit.** `feat(assinatura): conta encerrada com inventário aos admins, sem eliminar nada (E2-07)`.

---

### Task 9 (E2-08): Ligar a cobrança em lote; isentar, pausar e retomar; teste no aceite do convite

**Files:**
- Modify: `src/modules/plataforma/cobranca.ts`, `src/modules/plataforma/assinatura.ts` (Entrega 1), `src/modules/plataforma/convites.ts` (`aceitarConvite` :99), `src/modules/plataforma/suspensao.ts` (`reativarConta` :33; rev.), `src/app/admin/actions.ts`, `src/app/admin/page.tsx`, `src/app/admin/contas/[id]/assinatura-form.tsx` (Entrega 1).
- Create: `src/app/admin/cobranca-secao.tsx`.
- Test: `src/modules/plataforma/cobranca.test.ts`, `src/modules/plataforma/assinatura.test.ts`, `src/modules/plataforma/convites.test.ts`.

**Interfaces:**
- Consumes: Task 1 (colunas, `cobranca_config`, `ligar_cobranca`, gatilho do Essencial, `app_pacientes_ativos_do_tenant`), Task 2 (`diaDoCiclo`).
- Produces:
  - `PAGAMENTO_DISPONIVEL = false` (rev.), em `cobranca.ts`: vira `true` na Entrega 3, junto com a tela de pagamento.
  - `previaDaLigacao(db: Db): Promise<{ entramEmTeste: { id: string; nome: string }[]; isentasPelaAdmin: { id: string; nome: string }[]; semConviteAceito: { id: string; nome: string }[]; suspensas: { id: string; nome: string }[] }>` (rev.: as suspensas entram em teste na reativação).
  - `ligarCobranca(db: Db, input: { adminUserId: string; agora: Date }): Promise<{ ok: true; emTeste: number } | { erro: string }>`: no contexto vazio, com a config `FOR UPDATE`. Já ligada → `{ erro: 'A cobrança já está ligada desde {dd/mm/aaaa}.' }`. **(rev.)** Sem `PAGAMENTO_DISPONIVEL` → `{ erro: 'A cobrança só pode ser ligada quando o pagamento pelo NutriDeby estiver disponível.' }`. Nenhuma conta isenta pela admin → `{ erro: 'Marque antes como Isenta as contas que não serão cobradas.' }`. Senão, UPDATE para `teste` com `assinatura_estado_em = agora` e `assinatura_ciclo_ref` = hoje em Brasília onde `assinatura_estado = 'isenta' and not assinatura_isenta_pela_admin and dpa_aceito_em is not null and status = 'ativa'`; grava `ligada_em`/`ligada_por` e `admin_actions` `ligar_cobranca`.
  - `definirAssinatura` (Entrega 1) passa a gravar `assinatura_isenta_pela_admin = (estado === 'isenta')` e **(rev.)** lê o tenant `FOR UPDATE` antes de calcular a pausa (sem isso, corre com o motor). Ao pausar a partir de `teste`, `ativa`, `em_atraso` ou `so_exportar`, grava `assinatura_pausa_de` e `assinatura_pausa_dias = diaDoCiclo(...)` (no atraso, os dias desde o vencimento) e **mantém o plano** da conta (rev.: pausar de `ativa` ou `em_atraso` com o plano vazio do formulário daria 23514 na retomada). **(rev.)** Sair de `pausada` para qualquer estado limpa `assinatura_pausa_de` e `assinatura_pausa_dias` (sem isso, o CHECK `tenants_pausa_coerente` recusa com 23514). Converte o `P0001` do gatilho do Essencial em `{ erro: 'O consultório tem {n} pacientes ativos, e o plano Essencial permite 30. A nutricionista precisa arquivar {n − 30} antes da troca.' }` (`n` por `app_pacientes_ativos_do_tenant`).
  - `retomarCiclo(db: Db, input: { adminUserId: string; tenantId: string; agora: Date }): Promise<{ ok: true } | { erro: string }>`: só de `pausada` com `assinatura_pausa_de`. O estado volta a `pausa_de`, com `assinatura_estado_em = agora − pausa_dias` (no atraso, `assinatura_periodo_fim = hoje − pausa_dias`), **`assinatura_ciclo_ref` sem mudar** (rev.: os avisos já enviados continuam contando) e os campos da pausa limpos. Grava `admin_actions` `definir_assinatura`. Sem `pausa_de`: `{ erro: 'Esta pausa não guardou um ciclo para retomar.' }`.
  - `aceitarConvite` (convite `nutri`): na mesma transação, depois do aceite do DPA, se a config tem `ligada_em` e o tenant está `isenta` sem a marca da admin, vai a `teste` com `assinatura_estado_em = now` e `assinatura_ciclo_ref` = hoje.
  - **(rev.)** `reativarConta`: com a cobrança ligada, conta `isenta` sem a marca da admin e DPA aceito vai a `teste` na reativação, na mesma transação.
  - Seção "Cobrança" em `/admin`. Desligada: "A cobrança está desligada. Nenhuma conta é cobrada nem avisada.", a prévia (as quatro listas, com os nomes) e, **(rev.)** sem `PAGAMENTO_DISPONIVEL`, a frase "A cobrança poderá ser ligada quando o pagamento pelo NutriDeby estiver disponível." no lugar do botão; com ele, `ConfirmarBotao` "Ligar a cobrança" com a mensagem "{n} consultórios entram hoje no teste de 30 dias. {m} isentos ficam de fora. Isso não pode ser desfeito por esta tela." Ligada: "Cobrança ligada em {data}. Bloqueio automático: desligado (o motor só avisa)." No formulário da assinatura, com `pausa_de`, o botão "Retomar o ciclo ({estado}, dia {n})" e a linha "Pacientes ativos: {n}".

- [ ] **Step 1: Testes que falham.** (Os testes de ligação trocam `PAGAMENTO_DISPONIVEL` pela injeção `deps.pagamentoDisponivel`.) Na prévia e na ligação: a isenta pela admin fica de fora; a conta sem DPA aceito fica de fora; a suspensa fica de fora e vai a `teste` na reativação (rev.); as outras vão a `teste` com a data da ligação; a segunda ligação dá erro e não muda nada; **(rev.)** sem pagamento disponível, erro e nada muda; sem nenhuma isenta pela admin, erro e nada muda. O convite aceito depois da ligação põe a conta em `teste`, e antes da ligação ela continua `isenta`. Pausar no dia 12 do teste e retomar 5 dias depois dá dia 12 na retomada. Pausar em atraso no dia 3 e retomar mantém o dia 3. **(rev.)** Pausar no dia 22 do teste e retomar não gera um novo `teste_20` no motor. **(rev.)** Sair de `pausada` para `ativa` e para `isenta` passa (campos da pausa limpos). **Review Focus 5:** Essencial com 30 ativos passa e com 31 devolve o erro com "31" e "arquivar 1" em `definirAssinatura`, inclusive ao pausar com plano Essencial vindo de `teste` ou de `isenta`. Marcar `isenta` grava a marca da admin; marcar `ativa` a apaga.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run src/modules/plataforma/cobranca.test.ts src/modules/plataforma/assinatura.test.ts src/modules/plataforma/convites.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** módulo, actions (`ligarCobrancaAction(): Promise<void>` e `retomarCicloAction(tenantId: string): Promise<void>`, ambas com `requireUser(['admin'], '/admin')` antes de tudo) e telas (formulários sem JS, `<select defaultValue>`).
- [ ] **Step 4: Rodar.** Mesmo comando, mais `pnpm vitest run src/app/admin src/app/formularios-post.test.ts src/app/formularios-reset.test.ts src/app/admin/sem-tabelas-tenant.test.ts` → PASS (`cobranca.ts` entra em `ARQUIVOS_DO_ADMIN` da guarda: lê só `tenants`, `cobranca_config` e `admin_actions`).
- [ ] **Step 5: Commit.** `feat(assinatura): ligar a cobrança em lote, pausar e retomar o ciclo (E2-08)`.

---

### Task 10 (E2-09): Simulação ponta a ponta, revisão, documentação e PR-2

**Files:**
- Create: `src/modules/assinatura/simulacao.test.ts`, `scripts/assinatura-simular.ts` (com `pnpm assinatura:simular` no `package.json`).
- Modify: `CLAUDE.md`, `docs/manual-tecnico/` (seção "Planos e assinatura"), spec §11-B (datas reais da E2).

- [ ] **Step 1: Simulação automatizada** (`simulacao.test.ts`, relógio passado a `rodarMotor` às 08:00 de Brasília de cada dia, com a cobrança ligada no dia 0 e `bloqueio_ligado = true` gravado pelo helper do teste no contexto vazio):
  - Conta A em teste: avisos `teste_20`, `teste_27` e `teste_30` exatamente nos dias 20, 27 e 30 (a ligação foi no dia 0, então o bloqueio já está liberado desde o dia 7). Ela vai a `so_exportar` no dia 31, com `exportar_0`; recebe `exportar_23` no dia 54 e `exportar_29` no dia 60; vai a `encerrada` no dia 61, com `encerrada_0` e `eliminacao_pendente`; até o dia 150 nada é apagado (rev.).
  - Conta B: `ativa` com `periodo_fim` no dia 10. Vai a `em_atraso` no dia 11, recebe os avisos dos dias 1, 3 e 6 (dias 11, 13 e 16) e vai a `so_exportar` no dia 18.
  - Conta C: pausada no dia 15 do teste e retomada no dia 25 da simulação; as datas dos avisos andam 10 dias. **(rev.)** Conta C2: pausada no dia 22 (já com `teste_20`) e retomada 5 dias depois; `teste_20` não sai de novo.
  - Conta D: o motor fica parado do dia 18 ao dia 28; no dia 28 sai só `teste_27` (`teste_20` fica `pulado`) e no dia 31 a conta vira (um estado por dia).
  - Com `bloqueio_ligado = false`, as quatro nunca chegam a `so_exportar`, e o resumo de cada dia lista as seguradas.
  - Em todos os dias, nenhum aviso duplicado (a chave única) e nenhum nome de paciente nos e-mails.
- [ ] **Step 2: Script de simulação no dev** (`scripts/assinatura-simular.ts <slug> <AAAA-MM-DD>`): recusa `DATABASE_URL` que não seja `127.0.0.1`/`localhost`; roda `rodarMotor(db, <data às 08:00 de Brasília>)` e `enviarResumo` e imprime o resultado. **(rev.)** Com `--ligar`, grava a cobrança ligada direto no banco do dev (no contexto vazio), já que a tela não liga antes da Entrega 3. Serve ao aceite "num consultório de teste" (spec §11) com o Mailpit do dev.
- [ ] **Step 3: Rodar a suíte.** `pnpm lint && pnpm typecheck && pnpm test`: tudo verde (anotar a duração); `pnpm test:tempo`.
- [ ] **Step 4: `git merge origin/main`** no branch antes do CI (regra do deploy reaproveitar o CI); conflitos resolvidos e Step 3 de novo se algo mudou.
- [ ] **Step 5: Documentação.** No `CLAUDE.md`, regra 1: `cobranca_config` fora da RLS (só `src/modules/plataforma/cobranca.ts` escreve, no contexto vazio; gatilho `cobranca_config_da_admin`); `src/modules/assinatura/motor.ts` lê `tenants` entre consultórios; o marcador `app.assinatura_motor` (só os arquivos da guarda da Task 3); `assinatura_resumos` fora da RLS (só `resumo.ts`); o novo uso de `emailsDaNutri` pelo motor; as leituras de financeiro do `worker` em `exportacao-completa-job.ts`. Regra 2: `assinatura_avisos`, `assinatura_historico` e `exportacoes_consultorio` (RLS, `STAFF_ONLY`, gatilhos e listas do teste de isolamento). Manual técnico: a máquina de estados (a tabela da Task 2), o motor, o modo só avisa e como o bloqueio liga na Entrega 3, a exportação completa e a eliminação. Spec §11-B: horários reais.
- [ ] **Step 6: Revisão do PR, uma vez** (CLAUDE.md "Revisão a cada entrega"): `revisor-rls` (diff de `drizzle/` e `src/db/`), `revisor-interface` (faixa, exportação, admin), `/code-review high` (há migration), `/security-review` (sessão, rota de download, guarda de acesso). Corrigir os críticos e importantes, cada um com teste que falha antes; os menores vão ao registro.
- [ ] **Step 7: Abrir o PR-2** ("Planos e Cobrança — Entrega 2: motor de estados, só avisando"). O corpo diz: o que muda em produção (nada até o dono ligar a cobrança; e, depois de ligada, nenhum bloqueio, porque a chave do bloqueio só liga na Entrega 3); as migrations 0171/0172 (padrão "expandir", rodam no deploy com a confirmação do dono); as decisões 1 a 11 deste plano para o dono revisar, com destaque para a 3 (marcar de novo as isentas antes de ligar) e a 9 (a eliminação fica para uma entrega própria); o roteiro de conferência no dev (`pnpm assinatura:simular`, Mailpit).
- [ ] **Step 8:** acompanhar o CI; com tudo verde, **parar e pedir o OK do dono** para o merge (marco M3: PR-2 no ar em 03/01, 12:00).

---

## Ordem e paralelismo (para o cronograma)

| Etapa | Tarefas | Quem | Depende de |
|---|---|---|---|
| E2-01 | Task 1, depois Task 2 | em sequência | merge do PR-1 |
| E2-02 | Task 3 | em sequência | Tasks 1 e 2 |
| E2-03, E2-04 | Tasks 4 e 5 (trilha A) | workflow, com OK do dono | Task 3 |
| E2-05 | Task 6 (trilha B) | workflow | Task 2 |
| E2-06 | Task 7 (trilha C) | workflow | Tasks 3 e 6 (a página usa a rota liberada no só exportar) |
| E2-07, E2-08 | Tasks 8 e 9 (trilha D, em sequência: as duas mexem em `src/app/admin/`) | workflow | Task 3 |
| E2-09 | Task 10 | em sequência | todas |

Arquivos disputados entre trilhas (rev.): `src/worker/assinatura.ts` (A acrescenta o handler do resumo e C o da exportação, em blocos separados); `src/worker/index.ts` (Task 3 a chamada única, B o handler `google-agenda` e C o `retencao-lgpd`); `src/email/templates.tsx` (A preenche os corpos que a Task 3 deixou, e D o do `eliminacao_pendente`). A integração (fase D do padrão do workflow) resolve os conflitos e roda o lint. Sem workflow, as Tasks 4 a 9 rodam em sequência na mesma ordem, em cerca de 2× o tempo.

---

## Achados da revisão independente (30/12, 09:08–09:20) e o que mudou

Críticos:
1. O "só exportar" entrava em laço de redirecionamento (a página da exportação ficava dentro do layout do painel, que redireciona para ela). → Página em `/conta/exportacao-completa` (Decisão 10, Tasks 2 e 7) e E2E.
2. O job de e-mail ia para a regra da assinatura e descartaria em silêncio os avisos do DPA no só exportar. → Fica no status (Global Constraints, Task 6) e teste.
3. A "eliminação" anonimizava mantendo o conteúdo clínico, mas a confirmação por escrito diria "eliminados do servidor". → Nesta entrega só o inventário; a execução vai para uma entrega própria (Decisão 9, Task 8).

Importantes: 4–6 (segredos e dados do consultório que sobravam, funções do banco que conferem o prazo vencido, e-mails guardados em memória na eliminação) → "Pendências para a entrega da eliminação" abaixo; 7 (pausa e retomada duplicavam avisos e violavam o CHECK) → `assinatura_ciclo_ref`, limpeza dos campos da pausa, plano mantido e `FOR UPDATE` (Tasks 1, 2 e 9); 8 (o teste da retomada do Essencial não provava nada) → Review Focus 5 trocado; 9 (resumo montado em memória e duplicado em nova tentativa) → `assinatura_historico`, `assinatura_resumos` e job próprio às 08:30 (Tasks 1, 3 e 5); 10 (fluxos de paciente e públicos que liam o status direto) → guarda ampliada com os cinco arquivos (Task 6); 11 (auditoria sem o paciente, ZIP de anonimizado, assinatura do ZIP que não servia a `gerarExportacao`) → Task 7; 12 (guarda do admin quebraria com a eliminação) → some com a Decisão 9; a seção lê só `tenants`; 13 (ligar antes do pagamento, Debby sem a marca, suspensas) → `PAGAMENTO_DISPONIVEL`, recusa sem isentas e reativação (Decisão 3, Task 9).

Menores tratados: 14 (`recusaApi`, `requireApiNutri`, id não UUID), 15 (corrida do Essencial: trava sempre no gatilho de pacientes), 16 (`for no key update`, `emailsDosAdmins(tx)`, `emailsDaNutri` no `CLAUDE.md`), 17 (arquivos disputados), 18 (exceção do atraso na Decisão 2), 20 (pendente perdida vira `falhou`; nova tentativa continua). Menor 19: "Plano e cobrança" fora das rotas do só exportar fica para a Entrega 3 (com a tela de pagamento); o DPA pendente não prende a exportação (`permitirDpaPendente`).

## Pendências para a entrega da eliminação (antes da primeira conta encerrada de verdade)

- Exclusão física das linhas do consultório (não anonimização), com a lista fechada de cada tabela e a decisão (apaga, ou fica sem dado pessoal, e por quê), contra os gatilhos `*_sem_apagar` e os `REVOKE DELETE`.
- Revogar o token do Google Agenda e apagar a conexão (`google_agenda_conexoes.refresh_token_selado`) e os eventos criados no Google da nutricionista, pelo caminho do worker; tirar do ar o site profissional; tratar os dados profissionais de `tenants` (nome, CRN).
- As funções do banco que exigem o prazo de guarda vencido (0123 :113 e :187, 0133 :348 e :525, 0139 :337 e :1028, 0146 :88, :211 e :281) precisam aceitar o caminho da eliminação confirmada.
- O último passo grava a eliminação e enfileira a confirmação por escrito na mesma transação, lendo os e-mails nela (sem guardar em memória).
- Botão do admin com `confirmar_eliminacao` em `admin_actions`, arquivos separados (o do admin lê só `tenants`; a execução num arquivo de job), texto fiel do que foi eliminado, aprovado pelo dono.
