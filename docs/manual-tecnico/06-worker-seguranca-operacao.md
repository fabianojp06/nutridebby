# 6. Worker, segurança e operação

Este capítulo descreve o processo de fundo (worker pg-boss), as defesas de segurança da camada HTTP, a
observabilidade, o backup e a restauração, o teste de carga, o checklist do go-live e a rotina de operação.

Convenções:

- Caminhos são relativos à raiz do repositório. `arquivo:N` aponta a linha; quando a linha muda com facilidade,
  cito o nome da função.
- Horários do código estão em `America/Sao_Paulo` (BRT). A VPS e os logs estão em UTC, 3 h à frente
  (`docs/operacao/carga.md:3-4`). Ex.: o `retencao-lgpd` das 04h BRT aparece às 07h UTC no log
  (`docs/operacao/go-live.md`, último item de "Produto e acessibilidade").
- "Dono" é o dono do servidor e do produto. Tudo que muda produção passa por ele (seção 6.10).
- Segredos aparecem só pelo **nome** da variável. Nenhum valor está neste documento.

---

## 6.1 Visão geral

```mermaid
flowchart LR
  subgraph VPS["VPS (Easypanel / Docker Swarm)"]
    APP["nutri_app<br/>Next.js 16<br/>(produtor da fila)"]
    WK["nutri_worker<br/>mesma imagem, modo worker<br/>(consumidor + agendador)"]
    DB[("nutri_db<br/>PostgreSQL 16<br/>schema public + schema pgboss")]
    DATA[/"volume /data"/]
    HOST["host: systemd<br/>nutri-backup.timer 03h"]
    CRON["host: cron do deploy<br/>nutri-saude.sh a cada 5 min"]
  end
  APP -- "boss.send (na transação do negócio)" --> DB
  WK -- "boss.work / boss.schedule" --> DB
  APP --- DATA
  WK --- DATA
  HOST -- "docker exec pg_dump / psql" --> DB
  HOST -- "rclone sync /data" --> DATA
  HOST -- "rclone crypt" --> R2[("Cloudflare R2<br/>(cifrado)")]
  HOST -- "insert backup_runs" --> DB
  WK -- "monitor-backup 07h" --> DB
  WK -- "e-mail (Resend)" --> EXT1["Resend"]
  WK -- "WhatsApp" --> EVO["nutri_evolution"]
  WK -- "web-push" --> PUSH["serviços de push"]
  CRON -- "GET /api/health pelo endereço público" --> APP
  CRON -- "ping se 200, /fail se não" --> HC["healthchecks.io (externo)<br/>sem ping em 10 min = alerta"]
  APP -- "erros filtrados" --> SEN["Sentry SaaS"]
  WK -- "erros filtrados" --> SEN
```

Fontes: `src/worker/index.ts`, `src/jobs/boss.ts`, `scripts/backup/*`, `infra/monitor/nutri-saude.sh`, spec §4
(`docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md:80-110`), D1 e D3 do Plano 08
(`docs/superpowers/plans/2026-10-04-nutridebby-08-go-live.md:35,37`).

Princípios que atravessam o capítulo:

1. **O app só enfileira; o worker executa.** Trabalho lento ou que fala com terceiros (e-mail, WhatsApp, push, PDF,
   conversão de imagem, ZIP) roda no worker (Plano 02, "Architecture",
   `docs/superpowers/plans/2026-09-28-nutridebby-02-plataforma.md:5`).
2. **A fila mora no Postgres** (schema `pgboss`), sem Redis (spec §4, linha 95).
3. **Nada sensível sai do processo** — nem no log, nem no Sentry, nem no `output` do job (CLAUDE.md, regra 3).
4. **Backup fora do worker**, no host (CLAUDE.md, regra 10; decisão "Onde roda o backup" do Plano 02).

---

## 6.2 Worker pg-boss

### 6.2.1 Processo e ciclo de vida

| Item | Como é | Onde |
|---|---|---|
| Imagem | A mesma do app. O `ENTRYPOINT` escolhe o modo pelo 1º argumento ou por `APP_ROLE` | `Dockerfile:43`, `docker-entrypoint.sh:3` |
| Comando | `node --import tsx src/worker/index.ts`, **sem** `DATABASE_URL_MIGRATOR` no ambiente (`env -u`) | `docker-entrypoint.sh:12-13` |
| Healthcheck da imagem (16/12/2026) | Teste de "está vivo" para o deploy sem queda: o Swarm (start-first) só para o contêiner antigo quando o novo fica `healthy`. No app, chama `/api/health` e aceita 200 **e** 503 (banco fora ou worker parado não se resolvem reiniciando o app); só falha se o app não responder. No worker (e em todo modo que não seja `next start`, lido do processo 1), sai 0 | `Dockerfile` (`HEALTHCHECK`), `scripts/healthcheck.mjs` |
| Dev | `pnpm worker` (`tsx --env-file-if-exists=.env.local src/worker/index.ts`) | `package.json:21` |
| Variáveis | Validadas por `getWorkerEnv()` (Zod, `workerSchema`); falha rápido se faltar algo | `src/env.ts:229` e seguintes, `src/worker/index.ts:350` |
| Role do banco | O mesmo da aplicação (`DATABASE_URL`, sem `BYPASSRLS`) | spec §4.1, linha 127 |
| Schema da fila | `pgboss`, criado pelas migrations com dono = role da aplicação; o worker usa `createSchema: false` | `src/db/migrate.ts:92-93`, `src/worker/index.ts:67-72` |
| Variáveis | Validadas por `getWorkerEnv()` (Zod, `workerSchema`); falha rápido se faltar algo | `src/env.ts:229` e seguintes, `src/worker/index.ts:351` |
| Role do banco | O mesmo da aplicação (`DATABASE_URL`, sem `BYPASSRLS`) | spec §4.1, linha 127 |
| Schema da fila | `pgboss`, criado pelas migrations com dono = role da aplicação; o worker usa `createSchema: false` | `src/db/migrate.ts:80-81`, `src/worker/index.ts:68-73` |
| Filas | Criadas **e atualizadas** a cada subida por `ensureQueues` (`createQueue` + `updateQueue`): o código é a fonte da verdade | `src/jobs/queues.ts:54-59` |
| Parada | `SIGTERM`/`SIGINT` ouvidos antes de iniciar (`rodarComSinais`): no ar → `boss.stop({ graceful: true, timeout: 30_000 })`, fecha o Sentry e o pool; ainda esperando o schema → corta a espera e fecha Sentry e pool; idempotente; sai com 128 + sinal (143/130, `CODIGO_DE_SAIDA`), nunca 0: o serviço usa `restart: on-failure` e, com 0, um sinal que não veio do Swarm deixava o worker parado (P15-05, 14 e 15/10/2026) | `src/worker/sinais.ts`, `src/worker/index.ts` |
| Erro não tratado | O worker **não** usa a integração `OnUnhandledRejection` do Sentry: a rejeição derruba o processo e o Swarm o reinicia | `src/lib/sentry.ts:87-91,110` |

Variáveis do worker (nomes; `src/env.ts`, `serverSchema` e `workerSchema`): `DATABASE_URL`, `LOG_LEVEL`,
`SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `APP_URL`, `ENCRYPTION_KEY`, `DATA_DIR`, `EMAIL_FROM`, `EMAIL_TRANSPORT`,
`RESEND_API_KEY`, `MAILPIT_URL`, `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `WHATSAPP_SANDBOX`, `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` e, desde o Plano 11, `IA_PROVEDOR`, `IA_DESLIGADA`, `IA_MODELO_LEITURA`,
`IA_INFERENCE_GEO`, `IA_TETO_GLOBAL_MENSAL_USD` e `ANTHROPIC_API_KEY` (só no worker; o app não a declara) e, desde o
Plano 14A, `IA_RETENCAO_ZERO`, `IA_BEDROCK_REGIAO` (app e worker), `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY` (só no
worker, juntas) e, desde a A-D27 (09/10/2026), `IA_RETENCAO_ACEITA_30_DIAS` (app e worker; só com `IA_PROVEDOR=anthropic`,
[§10.10.10](10-ia.md#101010-retenção-aceita-e-textos-10-a-d27-09102026)) e, desde o Plano 14B-1, `IA_MODELO_ASSISTENTE`
(o modelo do resumo, do rascunho e dos modelos sugeridos; padrão `claude-sonnet-5-5`) e `IA_TETO_RASCUNHO_USD` (teto por
tarefa de rascunho, 0,05–5, padrão 1; desde o Plano 14B-2 é a reserva e o teto do laço de cada rascunho, D5, a ajustar pela avaliação), ambas no app e no worker, e, desde o Plano 15, `IA_MODELO_PACIENTE` (o modelo da IA Nutri do paciente; sem ela, Haiku 5.5 na Anthropic direta e Sonnet 5.5 no Bedrock) e `IA_NUTRI_DESLIGADA` (a segunda barreira da IA Nutri, RN-185), no app e no worker. Regras cruzadas no `superRefine` (`src/env.ts`, fim do `workerSchema`):
Resend exige `RESEND_API_KEY`; Evolution exige as duas variáveis juntas; `WHATSAPP_SANDBOX=1` é recusado em produção;
as três do VAPID vêm juntas e do mesmo par; em produção, `IA_PROVEDOR` `sandbox`/`fake` é recusado e, com
`IA_PROVEDOR=anthropic`, `IA_INFERENCE_GEO` só aceita `us`; com `IA_PROVEDOR=bedrock-eu`, `IA_BEDROCK_REGIAO` é obrigatória
e `IA_MODELO_LEITURA` e `IA_MODELO_ASSISTENTE` (e `IA_MODELO_PACIENTE`, quando escrita) têm de estar em `MODELOS_BEDROCK_EU` (`conferirIa`); as duas chaves da AWS vêm juntas e a de acesso
só no formato `AKIA…`. **O worker não sobe** com `AWS_BEARER_TOKEN_BEDROCK`, `AWS_SESSION_TOKEN`, `AWS_PROFILE`,
`ANTHROPIC_BEDROCK_BASE_URL` ou `ANTHROPIC_CUSTOM_HEADERS` definidas: o SDK do provedor as leria sozinho (Plano 14A, D2,
`proibidaNoWorker`, `src/env.ts:311-315`). Ao subir, o worker loga `IA de laudos` com o modo, o provedor (só o nome), o
modelo e `chave: presente`/`ausente` (nunca a chave) e, desde o Plano 14B-1, `IA Nutri` com o `modeloAssistente` (desde o Plano 15, também o `modeloPaciente` e o `nutriDesligada`). Tabela completa: [§1.9 Variáveis de ambiente](01-visao-geral-e-arquitetura.md#19-variáveis-de-ambiente).

**Imagem do worker (Plano 14A).** O SDK do Bedrock (`@anthropic-ai/bedrock-sdk`, com `@aws-sdk/*` e `@smithy/*`) roda só
no worker; o `Dockerfile` poda dele os fontes (`src`), as declarações e os mapas (dos `@aws-sdk`/`@smithy`, o
`dist-types` e os `.map`; ficam `dist-cjs` e `dist-es`). A fumaça do job `image` do CI chama o provedor contra um `fetch`
falso que exige a assinatura SigV4, para provar que a poda não tirou o que roda. Medida da T3: 264,4 MB comprimidos, no
orçamento de 265 MB, com folga de ≈ 0,6 MB (risco R1 do plano: passou, decisão do dono).

**Espera do schema (P09-02).** Antes de subir o pg-boss, `esperarVersaoDoSchema` (`src/worker/versao-schema.ts`) confere
pela função `app_versao_do_schema()` (0094) que a última migration do `drizzle/meta/_journal.json` da imagem já foi
aplicada pelo app; confere de novo a cada 3 s por até 5 min (`INTERVALO_SCHEMA_MS`, `PRAZO_SCHEMA_MS`). Passou do prazo:
log `schema do banco atrás do worker` (com a migration esperada, o `when` da última aplicada lida, o nome do erro e o
SQLSTATE), o processo sai com erro e o Swarm o reinicia. Um `SIGTERM` durante a espera a corta na hora (code review do
PR #22: com node como PID 1, sem o ouvinte o Swarm esperaria o grace period). Em dev, `pnpm worker` num banco sem
as migrations do branch espera e sai com a mesma mensagem: rode `pnpm db:migrate`.

### 6.2.2 Produtor e consumidor

Há **duas** instâncias do pg-boss, com papéis diferentes.

| | Produtor (app, scripts, testes) | Consumidor (worker) |
|---|---|---|
| Criação | `getBoss()` | `new PgBoss(...)` em `startWorker` |
| Arquivo | `src/jobs/boss.ts:18-39` | `src/worker/index.ts:69-76` |
| Pool | Próprio, `max: 2` | Próprio do pg-boss |
| Supervisão / agendamento | `supervise: false`, `schedule: false` | Ligados (padrão) |
| Dentro do worker | — | `useBoss(boss)` registra a instância do worker para os envios feitos nos jobs (`src/jobs/boss.ts:42-44`) |

**Por que o produtor tem pool próprio** (revisão 2 da T12 do Plano 05, comentário em `src/jobs/boss.ts:10-17`):
quem enfileira dentro de uma transação segura uma conexão do app enquanto espera o `getBoss`. Com o produtor no pool
do app, dez envios assim logo após um deploy ocupavam as 10 conexões e o `start` do pg-boss esperava para sempre.

**Envio transacional.** Todo produtor que grava junto passa `{ db: fromDrizzle(tx, sql) }`: o job só existe se a
transação do negócio confirmar (`src/email/queue.ts:10-25`). Exemplos: conta criada ⇔ convite enfileirado; pedido de
exportação ⇔ job `exportacao-paciente` (`src/modules/pacientes/exportacao.ts:113-117`).

### 6.2.3 Filas

São **36 filas** (17 até o Plano 08, 3 do Plano 10A, 2 do Plano 11, 3 do Plano 12 — `exame-envio`, `exame-envio-limpar`
e `expirar-exame-envio`, descritas no [§11.2](11-exames-enviados.md#112-peças) —, 1 do Plano 14A, `ia-retirada`, 1 do
Plano 14B-1, `ia-assistente`, e 5 do Plano 15 — `ia-paciente`, `expirar-ia-paciente`, `ia-nutri-risco`, `ia-nutri-revogacao`
e `ia-nutri-retencao`, descritas no [§10.14.8](10-ia.md#10148-filas-e-varreduras-dp-6-dp-9-dp-10) —, e 1 do Plano 17,
`lembretes-rotina`, descrita no [§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17), 1 do Plano 19, `plano-pdf-2`, a mesma geração do PDF do plano numa fila que só o worker novo registra ([§4.4.5](04-modulos-clinicos.md#445-pdf-do-plano-no-worker-us-026-plano-04-d13-d14)), e 2 do Plano 25
(PR 3), `chat-anexo` e `expirar-chat-anexo`, descritas no [§5.14.12](05-agenda-portal-conteudo.md#51412-anexos-da-nutricionista-e-foto-do-paciente-plano-25-pr-3-us-441-us-443-rn-447-rn-454-rn-455-ch-d60-ch-d78-ch-d80)
e no [§5.14.13](05-agenda-portal-conteudo.md#51413-varredura-dos-anexos-plano-25-pr-3-rn-474-ch-d59-ch-d81)), todas em
`QUEUES` (`src/jobs/queues.ts`) e todas registradas em `src/worker/index.ts` pelo `work` embrulhado (seção 6.2.7). A guarda
`src/worker/sem-detalhe.test.ts` exige pelo menos 17 registros (`await work(`; o piso não subiu com os Planos 10A, 11, 12 e
14A, 14B-1, 15, 17, 19 e 25, e hoje são 36 filas em 35 chamadas: `plano-pdf` e `plano-pdf-2` são registradas num laço, `src/worker/index.ts:219`).
São **35 filas** (17 até o Plano 08, 3 do Plano 10A, 2 do Plano 11, 3 do Plano 12 — `exame-envio`, `exame-envio-limpar`
e `expirar-exame-envio`, descritas no [§11.2](11-exames-enviados.md#112-peças) —, 1 do Plano 14A, `ia-retirada`, 1 do
Plano 14B-1, `ia-assistente`, e 5 do Plano 15 — `ia-paciente`, `expirar-ia-paciente`, `ia-nutri-risco`, `ia-nutri-revogacao`
e `ia-nutri-retencao`, descritas no [§10.14.8](10-ia.md#10148-filas-e-varreduras-dp-6-dp-9-dp-10) —, e 1 do Plano 17,
`lembretes-rotina`, descrita no [§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17), 1 do Plano 19, `plano-pdf-2`, a mesma geração do PDF do plano numa fila que só o worker novo registra ([§4.4.5](04-modulos-clinicos.md#445-pdf-do-plano-no-worker-us-026-plano-04-d13-d14)), e 1 do
Plano 27, `questionarios-automaticos`, descrita no [§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2)), todas em
`QUEUES` (`src/jobs/queues.ts`) e todas registradas em `src/worker/index.ts` pelo `work` embrulhado (seção 6.2.7). A guarda
`src/worker/sem-detalhe.test.ts` exige pelo menos 17 registros (`await work(`; o piso não subiu com os Planos 10A, 11, 12 e
14A, 14B-1, 15, 17, 19 e 27, e hoje são 35 filas em 34 chamadas: `plano-pdf` e `plano-pdf-2` são registradas num laço, `src/worker/index.ts:219`).

Legenda das colunas de tentativa (opções do pg-boss 12, `package.json:39`): **retry** = `retryLimit` (número de
**novas** tentativas, leitura da INT-02 no Plano 02, linha "Fila de e-mail"); **atraso** = `retryDelay` em segundos,
com `↗` quando `retryBackoff: true` (exponencial com sorteio); **expira** = `expireInSeconds` (tempo máximo de uma
execução); **apaga** = `deleteAfterSeconds`.

| Fila | Gatilho | O que faz | retry / atraso / expira / apaga | Payload |
|---|---|---|---|---|
| `heartbeat` | cron `* * * * *` (`index.ts:83`) | Grava `system_heartbeat(name='worker')` (`recordHeartbeat`) | 0 / — / 60 / — | `{}` |
| `email` | Produtor `enqueueEmail` (`src/email/queue.ts:15`) | Abre o selo, renderiza e envia (Resend ou Mailpit); ignora tenant suspenso (RN-15); `idempotencyKey` = id do job (`processEmailJob`, `src/email/job.ts`). O `aposEnviar`/`aoDesistir` da ciência do aviso de IA (Plano 11) saiu no Plano 14A (RN-128): um e-mail do tipo legado `aviso_ia` que esteja na fila no deploy termina `ignorado`, sem renderizar, enviar nem gravar (`TIPOS_LEGADOS`, `src/email/job.ts:9`; log só com o id do job, o tipo e o tenant). Tipos novos do Plano 14A: `autorizacao_ia` e `autorizacao_ia_confirmada` | 3 / 60↗ / 60 / 86 400 | `{ tenantId, selado }` |
| `notificacoes` | cron `* * * * *` (`index.ts:110`) e produtor `dispararEnvio` (`src/modules/notificacoes/agendar.ts:209`) | Motor de lembretes RN-05: varre os tenants (ou um só) e envia e-mail, WhatsApp e push; até `LOTE_POR_EXECUCAO = 40` por execução (`enviar.ts:61`), WhatsApp a no máximo `WHATSAPP_POR_MINUTO = 8` por tenant (`enviar.ts:207`) | 0 / — / 300 / 3 600 | `{ tenantId? }` |
| `lembretes-rotina` | cron `* * * * *` (`index.ts:117`) | Plano 17: lembretes de rotina por push (água, refeições, diário, suplemento, livre). Por tenant ativo: leitura em lote, o slot devido mais antigo de cada paciente (tolerância de 10 min), a marca gravada com upsert condicional sob `pg_advisory_xact_lock('lembretes-rotina', tenant)` e o envio depois do commit, até 10 em paralelo, TTL 1800 s; sem VAPID, nada sai (`processarLembretes`, `src/modules/lembretes/envio.ts:278`; §5.3.9). Sem retry: o estado fica em `lembretes_rotina_envios` e o slot perdido não volta | 0 / — / 120 / 3 600 | `{}` |
| `agenda-tenant` | Produtor na suspensão/reativação (`src/modules/plataforma/suspensao.ts:11`) | Suspenso: pendentes viram `ignorada`/`tenant_suspenso`; reativado: lembretes de consultas futuras voltam (`ignorarPendentesDoTenant`, `reagendarTenantReativado`) | 3 / 60↗ / 300 / 86 400 | `{ tenantId, evento }` |
| `whatsapp-evento` | Produtor na rota do webhook (`src/modules/notificacoes/whatsapp/webhook.ts:91`) | Conexão, status de entrega e resposta "1"/"2"; idempotente (`processarEventoWhatsapp`) | 3 / 30↗ / 60 / 86 400 | `{ selado }` |
| `agenda-limpeza` | cron `30 4 * * *` (`index.ts:134`) | Apaga pedidos da página pública com mais de 24 h, contadores de limite com mais de 1 dia, `access_events` com mais de 400 dias (D13 do Plano 08) e, desde o Plano 10A, os códigos do link do documento vencidos há mais de 1 dia (`limparCodigosDeDocumentoVencidos`; campo `codigos` no log "limpeza da agenda pública", `index.ts:139-140`) | 2 / 600 / 300 / — | `{}` |
| `monitor-backup` | cron `0 7 * * *` (`index.ts:150`) | Confere `backup_runs` e avisa os admins por e-mail (seção 6.5.6) | 2 / 300 / 120 / — | `{}` |
| `monitor-disco` | cron `0 * * * *` (`index.ts:160`) | Mede o disco de `DATA_DIR`; ≥ 70% → e-mail aos admins, no máximo 1 a cada 24 h (RNF-13) | 0 / — / 60 / — | `{}` |
| `retencao-lgpd` | cron `0 4 * * *` (`index.ts:172`) | Anonimiza bloqueados com prazo de guarda vencido (`anonimizarVencidos`; desde o Plano 28, a rede dela também apaga a opinião de titular bloqueado ou anonimizado, `apagarOpinioesDosBloqueadosEAnonimizados`) e, mesmo se falhar, apaga exportações vencidas (`expirarExportacoesVencidas`) | 2 / 600 / 900 / — | `{}` |
| `exportacao-paciente` | Produtor no pedido (`src/modules/pacientes/exportacao.ts:113`) | Gera o ZIP (JSON + PDF), marca "pronta", enfileira o e-mail e o `expirar-exportacao`, tudo na transação do arquivo (`gerarExportacao`) | 2 / 60↗ / 300 / 86 400 | `{ tenantId, exportId }` |
| `expirar-exportacao` | Produtor com `startAfter` = 24 h (`exportacao-job.ts:984-985`) | Apaga o ZIP e marca "expirada" (`expirarExportacao`) | 3 / 300 / 120 / — | `{ tenantId, exportId }` |
| `exclusao-atendida` | Produtor no atendimento do pedido (`src/modules/pacientes/lgpd.ts:213`) | Apaga as fotos do diário e só depois manda "pedido de exclusão atendido"; na última tentativa o aviso sai assim mesmo (`concluirExclusaoAtendida`) | 5 / 60↗ / 300 / 86 400 | `{ tenantId, patientId }` |
| `expirar-exportacao` | Produtor com `startAfter` = 24 h (`exportacao-job.ts:975-976`) | Apaga o ZIP e marca "expirada" (`expirarExportacao`) | 3 / 300 / 120 / — | `{ tenantId, exportId }` |
| `exclusao-atendida` | Produtor no atendimento do pedido (`src/modules/pacientes/lgpd.ts:227`) | Apaga as fotos do diário e só depois manda "pedido de exclusão atendido"; na última tentativa o aviso sai assim mesmo (`concluirExclusaoAtendida`) | 5 / 60↗ / 300 / 86 400 | `{ tenantId, patientId }` |
| `expirar-exportacao` | Produtor com `startAfter` = 24 h (`exportacao-job.ts:1032-1033`) | Apaga o ZIP e marca "expirada" (`expirarExportacao`) | 3 / 300 / 120 / — | `{ tenantId, exportId }` |
| `exclusao-atendida` | Produtor no atendimento do pedido (`src/modules/pacientes/lgpd.ts:239`) | Apaga as fotos do diário e só depois manda "pedido de exclusão atendido"; na última tentativa o aviso sai assim mesmo (`concluirExclusaoAtendida`) | 5 / 60↗ / 300 / 86 400 | `{ tenantId, patientId }` |
| `plano-pdf` | Produtor na publicação (`src/modules/plano-alimentar/publicacao.ts:72,145`) | Gera o PDF do plano publicado (`gerarPdfDoPlano`) | 2 / 30↗ / 120 / 86 400 | `{ tenantId, planId }` |
| `diario-foto` | Produtor no envio do diário (`src/modules/portal/diario.ts:102`) | Converte para JPEG ≤ 1600 px sem EXIF/GPS e apaga o original (`converterFotoDoDiario`, RN-07) | 2 / 30↗ / 120 / 86 400 | `{ tenantId, entryId }` |
| `expirar-diario-foto` | cron `*/15 * * * *` (`index.ts:222`) | Foto "processando" há mais de 30 min sem job vivo → "falhou" e o original sai (`expirarFotosPendentes`) | 1 / 60 / 300 / — | `{}` |
| `expirar-plano-pdf` | cron `*/15 * * * *` (`index.ts:226`) | PDF "pendente" há mais de 1 h → "falhou" (`expirarPdfsPendentes`) | 1 / 60 / 120 / — | `{}` |
| `refazer-plano-pdf` | cron `*/5 * * * *` | Refaz até 20 PDFs de plano gerados sem o selo de IA (`refazerPdfsDePlano`, `meal_plans.pdf_refazer`, [§10.13.4](10-ia.md#10134-selo-rn-117-a-d13-d16)) | 0 / — / 600 / 1 h | `{}` |
| `limpar-tmp` | cron `0 4 * * *` (`index.ts:330`) | Apaga `.tmp` órfãos de `salvarArquivo` com mais de 24 h (`limparTmpOrfaos`) | 1 / 600 / 300 / — | `{}` |
| `plano-pdf` | Desde o Plano 19, nenhum produtor no app novo: só os jobs que a imagem antiga enfileirou (janela do deploy, volta atrás) | Gera o PDF do plano publicado (`gerarPdfDoPlano`), o mesmo handler da `plano-pdf-2` (`FILAS_DO_PDF_DO_PLANO`, `src/worker/index.ts:207-214`) | 2 / 30↗ / 120 / 86 400 | `{ tenantId, planId }` |
| `plano-pdf-2` | Produtor na publicação e no "Gerar o PDF de novo" (`publicarPlano`, `pedirNovoPdf`, `src/modules/plano-alimentar/publicacao.ts:72,187`; `FILA_DO_PDF_DO_PLANO`, `src/jobs/queues.ts:106`) | Plano 19 (R-244): a mesma geração, numa fila que só o worker novo registra — o worker antigo geraria um PDF sem dias nem texto livre para um plano publicado no app novo e o marcaria `pronto` ([§4.4.5](04-modulos-clinicos.md#445-pdf-do-plano-no-worker-us-026-plano-04-d13-d14)); teste `src/worker/filas-plano-pdf.test.ts` | 2 / 30↗ / 120 / 86 400 | `{ tenantId, planId }` |
| `documento-pdf` | Produtor no preparo e no "Gerar o PDF de novo" (`src/modules/documentos/documentos.ts`, `prepararParaAssinatura`, `pedirNovoPdfDocumento`) | PDF preparado da receita com marca, carimbo, quadro "Assinatura digital", código e QR (`gerarPdfDoDocumento`; Plano 10A) | 2 / 30↗ / 120 / 86 400 | `{ tenantId, documentoId }` |
| `documento-digitalizado` | Produtor no envio das fotos (`receberDigitalizada`, `src/modules/documentos/digitalizada.ts`) | Normaliza as fotos, monta o PDF e assina como "digitalizada" (`montarPdfDigitalizado`); foto ilegível ou cota: falha sem nova tentativa | 2 / 30↗ / 180 / 86 400 | `{ tenantId, documentoId, userId }` |
| `expirar-documento-pdf` | cron `*/15 * * * *` (`index.ts:243`) | PDF `pendente` ou digitalização `recebendo`/`pendente` há mais de 1 h → `falhou` (`expirarPdfsDeDocumentoPendentes`); PDF base e fotos sem referência há mais de 1 h e ponteiros que sobraram num documento emitido → apagados (`limparArquivosOrfaosDeDocumentos`) | 1 / 60 / 300 / — | `{}` |
| `documento-pdf-2` | Plano 22 (EP-D34): o produtor de `documento-pdf` no app novo (`FILA_DO_PDF_DO_DOCUMENTO`, `src/jobs/queues.ts`) | O mesmo `gerarPdfDoDocumento`, também a solicitação de exames e a fórmula fitoterápica; o worker novo consome as duas filas (`FILAS_DO_PDF_DO_DOCUMENTO`) | 2 / 30↗ / 120 / 86 400 | `{ tenantId, documentoId }` |
| `documento-digitalizado-2` | Plano 22: o produtor de `documento-digitalizado` no app novo (`FILA_DA_DIGITALIZADA`) | O mesmo `montarPdfDigitalizado`, com o título pelo `switch` de `rotuloDoTipo`; o worker novo consome as duas (`FILAS_DA_DIGITALIZADA`). Volta atrás e janela do deploy: runbook no [cap. 9, §9.12.7](09-documentos-assinados.md#9127-runbook-da-volta-atrás-r-375-e-janela-do-deploy-m9) | 2 / 30↗ / 180 / 86 400 | `{ tenantId, documentoId, userId }` |
| `ia` | Produtor no pedido de leitura (`pedirLeituraExame`, `src/modules/ia/tarefas.ts`, na transação que cria a tarefa e reserva a cota) | Leitura de laudo com IA (`processarTarefaIA`, Plano 11): prepara o arquivo sem metadados, passa pelo **portão do envio** e chama o provedor **uma vez**; grava a sugestão ou a falha e acerta o custo. Um job por vez; `abortado` = sinal do pg-boss (expiração ou parada). Nova tentativa só quando o provedor não processou ou mandou repetir (RN-105); o resto termina sem relançar ([§10.6](10-ia.md#106-erros-e-novas-tentativas-d4-rn-105)) | 2 / 30↗ / 300 / 86 400 | `{ tenantId, tarefaId }` |
| `expirar-ia` | cron `*/15 * * * *` (`index.ts:264`) | `processando` há mais de 15 min → `falhou` (`interrompida`; estorno se nada saiu); `na_fila` há mais de 30 min → `falhou` com estorno; `pronta` vencida (7 dias) → `expirada`, conteúdo esvaziado (`expirarTarefasIA`, com o destino em uso). Desde o Plano 14A (D15), também cancela as tarefas ativas de paciente sem autorização vigente para o uso da tarefa ou criadas antes da última retirada (fila com estorno; `processando` com estorno ou incerta; pronta esvaziada); loga `varredura das tarefas de IA` só quando mexeu em algo, com `canceladas`. Desde o Plano 14B-1 (D20), no mesmo job e mesmo se a das tarefas falhar (`finally`), a varredura das gerações de modelos sugeridos (`expirarGeracoesIA`, `modelos-job.ts`): `processando` há mais de 15 min → `falhou` (`interrompida`; estorno se nada saiu, reserva incerta se saiu); `na_fila` há mais de 30 min → `falhou` com estorno; trava o tenant antes das gerações | 1 / 60 / 300 / — | `{}` |
| `ia-retirada` | Produtor na retirada da autorização pelo paciente (`retirarNoApp`, `src/modules/ia/autorizacao.ts`; `retirarPeloLink`, `autorizacao-link.ts`), na mesma transação do evento `retirou` | Plano 14A (RN-108, D14): no contexto `worker`, trava o paciente, confere que a retirada é dele, relê a situação e cancela a fila (estorno) e as sugestões prontas (esvaziadas); com o paciente já autorizado de novo, só as tarefas criadas antes da retirada (`processarRetiradaIa`, `index.ts:276`); loga só o tenant e a contagem | 3 / 30↗ / 120 / 86 400 | `{ tenantId, patientId, retiradaId }` |
| `ia-assistente` | Produtor no pedido de um pacote de modelos sugeridos (`pedirModelos`, `src/modules/ia/modelos-sugeridos.ts`, na transação que cria a geração e reserva US$ 1,00) e, desde o Plano 14B-2, no pedido do resumo e do rascunho (`criarTarefaDoAssistente`, `src/modules/ia/tarefas.ts:87`, chamada por `pedirResumo` e `pedirRascunhoIa`, na transação que cria a tarefa e reserva a cota) | Plano 14B-1 (D3): o roteador `processarJobAssistente` (`assistente-job.ts:15`) chama `processarGeracaoModelos` (`modelos-job.ts`): portão sem paciente, laço de ferramentas (até 24 voltas, 12 min e o teto da reserva) e a gravação dos 3 modelos juntos ([§10.12.4](10-ia.md#10124-pedido-fila-job-e-varredura-d3-d19-d20)). Plano 14B-2: com `tarefaId`, lê só o `tipo` da tarefa e chama `processarResumo` (`resumo-job.ts`: portão do paciente que monta o pedido pseudonimizado, uma chamada sem ferramentas) ou `processarRascunho` (`rascunho-job.ts`: portão do paciente e o laço de até 12 voltas com a autorização reconferida a cada volta); tarefa inexistente ou de outro tipo → ignorada ([§10.13](10-ia.md#1013-ia-nutri--resumo-e-rascunho-plano-14b-2)). Só a 1ª volta (ou a única chamada do resumo) repete (D4); `abortado` = sinal do pg-boss | 2 / 30↗ / 900 / 86 400 | `{ tenantId, geracaoId }` ou `{ tenantId, tarefaId }` |
| `ia-paciente` | Produtor na pergunta do paciente à IA Nutri (`perguntar`, `src/modules/ia/nutri-paciente/conversa.ts`, na transação em que `app_ia_nutri_perguntar` grava a pergunta, com o `criar` de "Perguntou à IA") | Plano 15 (§4.2, RN-180): `processarPerguntaIaNutri` (`job.ts`): reconfere a RN-170 e reserva no escopo `paciente` → contexto na sessão de paciente → portão do envio → `gerar` sem ferramentas, 45 s → validação e releitura dos trechos → grava a resposta montada ou o texto fixo ([§10.14.1](10-ia.md#10141-o-fluxo-42-com-os-nomes-reais)). Plano 19: o contexto leva os dias de cada refeição e o dia de hoje, o texto livre e a lista de substituição ligada (`#L`), mascarados, e cabe na reserva por prioridade, com o marcador "(resumido: detalhes não incluídos)" no que fica de fora (R-239); instruções `conversa-2026-11-17` ([§10.14.3](10-ia.md#10143-o-que-vai-e-o-que-não-vai-ao-provedor-73-d9--a-pm-3)). **Duas por vez** (`localConcurrency: 2`, `index.ts:300`) e no máximo 3 em andamento por consultório (DP-9); a nova tentativa só antes do envio | 1 / 5 / 120 / 86 400 | `{ tenantId, mensagemId }` |
| `expirar-ia-paciente` | cron `* * * * *` (`index.ts:307`) | Plano 15 (RN-180, DP-10): pergunta `na_fila`/`processando` há mais de 3 min → `falhou` (`interrompida`) com a resposta de texto fixo `falha`, estorno se não saiu e `incerto` se saiu; conciliação de `ia_uso` `reservado` de pergunta já `falhou`/`cancelada`; trava o paciente com `SKIP LOCKED` antes da mensagem (`expirarPerguntasIaNutri`, `varredura.ts`); loga `varredura da IA Nutri` só quando mexeu | 0 / — / 50 / — | `{}` |
| `ia-nutri-risco` | Produtor na pergunta com sinal de risco (`perguntar`) e no job `ia-paciente` quando o modelo classifica `risco`, na mesma transação | Plano 15 (D10 = a, DP-6): o e-mail genérico `risco_ia_nutri` às nutricionistas, no máximo 1 a cada 15 min por tenant (`ia_nutri_risco_aviso_em`, tenant `FOR NO KEY UPDATE`); dentro da janela, um job adiado (`startAfter`, `singletonKey` = tenant, só se `findJobs` não achar outro pendente, R7) (`avisarRiscoIaNutri`, `risco-job.ts`) | 3 / 30↗ / 60 / 86 400 | `{ tenantId }` |
| `ia-nutri-revogacao` | Produtor na revogação da IA Nutri (`desativarNoApp`, `desativarPelaNutri`, `consentimento.ts`), na transação de `app_ia_nutri_revogar` | Plano 15 (RN-182, D30): o estorno das reservas das perguntas canceladas pela revogação (a que saiu fica `incerto`), no contexto `worker`, paciente → tenant → mensagens → `ia_uso` (`processarRevogacaoIaNutri`, `revogacao-job.ts`, `index.ts:280`) | 3 / 30↗ / 120 / 86 400 | `{ tenantId, patientId, revogacaoId }` |
| `ia-nutri-retencao` | cron `15 4 * * *` (`index.ts:312`) | Plano 15 (RN-181, D8 = 180 dias, D22): as conversas vencidas apagadas (ou esvaziadas, com a dúvida aberta), a pergunta com risco de quem revogou reduzida ao aviso mínimo depois de 30 dias e o e-mail aos admins (`alerta_ia`, motivo `risco_ia_nutri`, no máximo um por dia de Brasília) de risco não aberto há mais de 72 h (`expurgarIaNutri`, `retencao.ts`); uma transação por tenant | 2 / 600 / 600 / — | `{}` |
| `chat-anexo` | Produtor no envio da imagem da nutricionista (`salvarAnexoDaNutri`) e da foto do paciente (`salvarFotoDoPaciente`), no `registrar` de `salvarArquivo` (`fromDrizzle`: na mesma transação da mensagem) | Plano 25, PR 3 (RN-454): `converterAnexo` (`src/modules/mensagens/anexo-job.ts`, `src/worker/index.ts:332`): JPEG ≤ 1.600 px sem metadados (40 MP no máximo), a mensagem `processando → pronto` no `registrar` e o original solto por `app_chat_soltar_anexo`; desiste se a mensagem mudou (anonimização); na falha definitiva, `falhou` e o original sai; um por vez | 2 / 30↗ / 120 / 86 400 | `{ tenantId, mensagemId }` |
| `expirar-chat-anexo` | cron `*/15 * * * *` (`index.ts:336`) | Plano 25, PR 3 (RN-474, CH-D81): `varrerAnexosDoChat` — `processando` há mais de 1 h sem job vivo de `chat-anexo` (o `created` velho só conta como morto com o worker de pé há mais de 1 h, `process.uptime()`) → `falhou` e o original sai; original que sobrou em `pronto`/`falhou` → apagado; `chat_*` sem mensagem há mais de 1 h → apagado | 1 / 60 / 300 / — | `{}` |
| `ia-nutri-revogacao` | Produtor na revogação da IA Nutri (`desativarNoApp`, `desativarPelaNutri`, `consentimento.ts`), na transação de `app_ia_nutri_revogar` | Plano 15 (RN-182, D30): o estorno das reservas das perguntas canceladas pela revogação (a que saiu fica `incerto`), no contexto `worker`, paciente → tenant → mensagens → `ia_uso` (`processarRevogacaoIaNutri`, `revogacao-job.ts`, `index.ts:274`) | 3 / 30↗ / 120 / 86 400 | `{ tenantId, patientId, revogacaoId }` |
| `ia-nutri-retencao` | cron `15 4 * * *` (`index.ts:306`) | Plano 15 (RN-181, D8 = 180 dias, D22): as conversas vencidas apagadas (ou esvaziadas, com a dúvida aberta), a pergunta com risco de quem revogou reduzida ao aviso mínimo depois de 30 dias e o e-mail aos admins (`alerta_ia`, motivo `risco_ia_nutri`, no máximo um por dia de Brasília) de risco não aberto há mais de 72 h (`expurgarIaNutri`, `retencao.ts`); uma transação por tenant | 2 / 600 / 600 / — | `{}` |
| `questionarios-automaticos` | cron `*/30 * * * *` (`index.ts:332`) | Plano 27 (RN-533 a RN-535, QP-D52): por tenant de `listarTenantsParaVarredura` (também os suspensos), contexto `worker`, duas transações: **criar** os envios do automático (só consultório `ativa` com modelo automático; um por paciente, a consulta mais próxima; lote de 200; `INSERT … ON CONFLICT DO NOTHING` no índice por consulta, cada um no seu SAVEPOINT; e-mail e push só com a linha devolvida) e, depois do COMMIT, **manter** os abertos (remarcação, consulta movida, vencidos, consulta cancelada), cada mudança com o envio e a consulta pegos com `SKIP LOCKED` (`pegarEnvio`); nunca trava `tenants` (`processarQuestionariosAutomaticos`, `src/modules/questionarios/automatico-job.ts`). Log só com contagens, ids, etapa e SQLSTATE. Uma nova tentativa; a rodada seguinte retoma o que faltou | 1 / 60 / 300 / — | `{}` |
| `lamina-pdf` | Produtor no "Gerar lâmina em PDF" (`pedirLamina`, `src/modules/conteudo/lamina-pedido.ts`, depois de criar a orientação em rascunho; sem `singletonKey`) | PD-136: desenha a lâmina com a marca em UMA folha A4 (letra reduzida até o mínimo; senão `nao_coube`) e a anexa à orientação por `trocarPdf(…, { soSemArquivo: true })` (`gerarLamina`, `lamina-job.ts`; manual 05 §5.6.11); o `output` leva só o estado | 2 / 30↗ / 120 / 86 400 | `{ tenantId, contentId, lamina }` (o texto da lâmina: material genérico, sem dado de paciente; nunca em log) |

Ordem do dia (BRT): 03h backup no host → 04h `retencao-lgpd` e `limpar-tmp` → 04h15 `ia-nutri-retencao` (Plano 15) → 04h30 `agenda-limpeza` → 07h
`monitor-backup`. A retenção roda **depois** do backup de propósito (comentário em `src/jobs/queues.ts:16`).

**`notificacoes` não tem retry** (`src/jobs/queues.ts:41-43`; nem `lembretes-rotina`, `:44-47`): o estado fica na tabela `notifications`; o que falhou
volta como "pendente" com a próxima tentativa na varredura seguinte. É uma fila **serial** — um job por vez no worker
(padrão `localConcurrency 1`; D16 do Plano 05, comentário em `src/worker/index.ts:108`).

### 6.2.4 Novas tentativas, "última tentativa" e redes de segurança

Padrão usado nas filas com efeito no disco ou no usuário (`index.ts:130,194,203,214,220,234,240,259`):

```ts
ultimaTentativa: job.retryCount >= job.retryLimit
```

O job recebe esse booleano e decide: nas tentativas intermediárias relança o erro (o pg-boss tenta de novo); na
última grava o estado final ("falhou") ou executa o fallback (o aviso da exclusão sai mesmo sem confirmar o disco).

Todos esses jobs são **idempotentes** — só agem sobre o estado esperado (`pendente`, `processando`). Exemplos:
`gerarExportacao` só age sobre pedido `pendente` (`exportacao-job.ts`, comentário antes de `gerarExportacao`);
`gerarPdfDoPlano` só com `pdf_status = 'pendente'`.

Quando o worker cai na última tentativa, o pg-boss expira o job e o registro ficaria parado. Por isso existem
**redes de segurança** periódicas:

| Estado esquecido | Quem resolve | Limite |
|---|---|---|
| Foto do diário "processando" | `expirar-diario-foto` | 30 min (`FOTO_PENDENTE_MAX_MS`, `diario-foto-job.ts`) |
| PDF do plano "pendente" | `expirar-plano-pdf` | 1 h (`PDF_PENDENTE_MAX_MS`, `plano-pdf-job.ts`) |
| Exportação pronta vencida ou pendente esquecida | `retencao-lgpd` → `expirarExportacoesVencidas` | 24 h / 1 dia |
| `.tmp` de gravação interrompida | `limpar-tmp` | 24 h |
| Tarefa de IA parada, esquecida na fila ou com sugestão vencida (Plano 11; desde o Plano 14B-2 também o resumo e o rascunho, pela tarefa e não pelo tipo — o job regrava `iniciado_em` a cada tentativa, R7) | `expirar-ia` | 15 min / 30 min / 7 dias |
| Tarefa de IA de paciente que retirou a autorização e cujo job `ia-retirada` não rodou (Plano 14A, D15) | `expirar-ia` | 15 min |
| Pacote de modelos sugeridos parado ou esquecido na fila (Plano 14B-1, D20) | `expirar-ia` → `expirarGeracoesIA` | 15 min / 30 min |
| Pergunta da IA Nutri parada ou esquecida na fila, e reserva de `ia_uso` de pergunta já encerrada (Plano 15, DP-10) | `expirar-ia-paciente` (e `app_ia_nutri_perguntar`, para as do mesmo paciente) | 3 min |
| Reserva de pergunta cancelada pela revogação cujo job `ia-nutri-revogacao` não rodou (Plano 15) | `expirar-ia-paciente` (conciliação) | 1 min |

A foto esquecida **não** é reconvertida: se a queda foi falta de memória com aquela foto, cada varredura derrubaria
o worker de novo (comentário de `expirarFotosPendentes`).

### 6.2.5 Payload cifrado (AES-256-GCM)

Um job que carrega dado pessoal ou link com token não fica em claro na tabela do pg-boss. A mensagem inteira vai
selada.

| Item | Valor | Onde |
|---|---|---|
| Algoritmo | AES-256-GCM, IV aleatório de 12 bytes, tag de 16 bytes | `src/lib/crypto.ts:34-40` |
| Chave | `ENCRYPTION_KEY`, 32 bytes em base64 na forma canônica (44 caracteres) — recusada no boot se colada errado | `src/env.ts`, `encryptionKeySchema`; `src/lib/crypto.ts:26-28` |
| AAD | A **finalidade**: um selo de uma fila não abre em outro uso | `src/lib/crypto.ts:30-37` |
| Formato | `v1.<iv>.<cifrado>.<tag>` em base64url | `src/lib/crypto.ts:39` |
| Abertura | Recusa IV ≠ 12 bytes e tag ≠ 16 bytes antes de decifrar (tag truncada facilitaria forjar); erro vira `SealError` genérico | `src/lib/crypto.ts:42-60` |

Finalidades em uso:

| Finalidade | Usada por | Onde |
|---|---|---|
| `email-job` | Fila `email` | `src/email/queue.ts:8,20`; aberta em `src/email/job.ts:17` |
| `whatsapp-evento` | Fila `whatsapp-evento` | `src/modules/notificacoes/whatsapp/webhook.ts:22,91`; aberta em `src/worker/index.ts:129` |
| `notificacao-conteudo` | Coluna `notifications.conteudo_selado` (hoje nenhum fluxo grava; o banco só aceita o texto antes do envio) | `src/modules/notificacoes/mensagens.ts:83-88` |
| `email-job` | Fila `email` | `src/email/queue.ts:8,19`; aberta em `src/email/job.ts:17` |
| `whatsapp-evento` | Fila `whatsapp-evento` | `src/modules/notificacoes/whatsapp/webhook.ts:22,91`; aberta em `src/worker/index.ts:128` |
| `notificacao-conteudo` | Coluna `notifications.conteudo_selado` (hoje nenhum fluxo grava; o banco só aceita o texto antes do envio) | `src/modules/notificacoes/mensagens.ts:53-58` |

As demais filas carregam **só ids** (`tenantId`, `patientId`, `planId`…). O conteúdo é lido do banco na hora do
job (comentário de `DadosExclusaoAtendida` em `src/modules/pacientes/lgpd.ts`).

```mermaid
sequenceDiagram
  participant A as App (Server Action)
  participant DB as Postgres (public + pgboss)
  participant W as Worker
  participant R as Resend
  A->>DB: BEGIN; escrita do negócio
  A->>DB: boss.send('email', {tenantId, selado}) via fromDrizzle(tx)
  A->>DB: COMMIT (job e negócio juntos)
  W->>DB: busca job 'email'
  W->>DB: tenant ativo? (RN-15)
  W->>W: openSecret(selado, 'email-job')
  W->>R: send(..., idempotencyKey = id do job)
  W->>W: log: jobId, tipo, tenantId (sem destinatário nem link)
```

Fonte: `src/email/queue.ts`, `src/email/job.ts`. Decisão: "Fila de e-mail" do Plano 02
(`docs/superpowers/plans/2026-09-28-nutridebby-02-plataforma.md`, tabela "Decisões de desenho").

### 6.2.6 Heartbeat

- O job `heartbeat` roda a cada minuto e faz *upsert* em `system_heartbeat` (`src/worker/heartbeat.ts:7-12`). O worker
  também bate uma vez ao subir (`src/worker/index.ts:336`).
  também bate uma vez ao subir (`src/worker/index.ts:337`).
- `/api/health` lê essa linha. Mais de 10 min sem batida (`HEARTBEAT_MAX_AGE_MS`, `heartbeat.ts:5`) = 503
  (seção 6.4.3).
- A mesma tabela guarda a marca `alerta_disco` (último alerta de disco), usada para o limite de 1 alerta por 24 h
  (`src/modules/plataforma/monitoramento.ts:115-124`).

### 6.2.7 Erro de job sem detalhe (regra 3)

O erro que um job relança vai para o `output` do job no pg-boss, serializado com mensagem, pilha e propriedades
(`path` com `/data/<tenantId>/…`, e-mail do destinatário num erro de SMTP). Por isso todo handler passa por
`workSemDetalhe(boss)` (`src/worker/sem-detalhe.ts:38-44`, usado em `src/worker/index.ts:80`):

1. `semDetalhe` captura o erro original e manda ao Sentry por `capturarErroDoJob` (o filtro tira a mensagem; teto na
   seção 6.4.4).
2. Relança `erroSemDetalhe(fila, err)`: um `Error` novo com o texto `falha no job <fila> (<código>)`, onde o código é
   `ENOENT`, um SQLSTATE etc. (`motivoDoErro`, `src/modules/plataforma/armazenamento.ts`), ou o nome da classe.
3. O pg-boss continua vendo a falha (nova tentativa / `failed`).

Guarda: `src/worker/sem-detalhe.test.ts` falha se `src/worker/index.ts` chamar `boss.work(` direto e confere, com um
pg-boss real, que o `output` de um job falho não contém `/data/` nem o UUID.

### 6.2.8 Como adicionar uma fila

1. Entrada em `QUEUES` (`src/jobs/queues.ts`) com retry, atraso, expiração e, se o job carrega id de dado, `deleteAfterSeconds`.
   O `ensureQueues` cria ou atualiza no próximo boot.
2. Payload só com ids. Se precisar levar texto ou link, sele com `sealSecret(..., '<finalidade-nova>')`.
3. Produtor: `boss.send(nome, data, { db: fromDrizzle(tx, sql) })` dentro da transação do negócio; confira o retorno
   (`null` = recusado).
4. Consumidor: `await work(nome, ...)` em `startWorker` — **nunca** `boss.work` direto. Atualize o mínimo de registros
   na guarda de `sem-detalhe.test.ts`.
5. Tabela com `tenant_id`: dentro do job, `withTenant({ tenantId, role: 'worker' }, …)` (exemplo:
   `ignorarPendentesDoTenant`, `src/modules/notificacoes/agendar.ts:220-228`). Varredura entre tenants parte de `tenants`
   (spec §4.1, linha 127).
6. Job que manda algo ao paciente (e-mail, push, WhatsApp, PDF, exportação) confere o tenant suspenso (RN-15) com `getTenantStatus(tx, tenantId, { aguardarSuspensao: true })` ou `tenantIsActive`, relido sob trava na mesma transação (exemplos: `src/modules/notificacoes/enviar.ts:299-301`, `agendar.ts:224`). O papel `'worker'` só existe em código do worker; rota e Server Action usam o contexto de `requireNutri`/`requirePaciente`.
7. Log só com ids, contagens e `motivoDoErro(err)`. Nada de mensagem de erro, caminho ou e-mail.
8. Se o job pode morrer na última tentativa deixando estado intermediário, crie a rede de segurança (seção 6.2.4).
9. Cron: `boss.schedule(nome, '<cron>', {}, { tz: 'America/Sao_Paulo' })`.

---

## 6.3 Segurança

### 6.3.1 Cabeçalhos globais

Definidos em `CABECALHOS_SEGURANCA` (`src/lib/csp.ts:43-49`) e aplicados a **todas** as rotas, inclusive `/api`,
por `next.config.ts:12`. `poweredByHeader: false` tira o `x-powered-by` (`next.config.ts:8`).

| Cabeçalho | Valor | Decisão |
|---|---|---|
| `Strict-Transport-Security` | `max-age=63072000` (2 anos), **sem** `includeSubDomains` e **sem** `preload` | D8 do Plano 08 |
| `X-Content-Type-Options` | `nosniff` | RNF-06 |
| `Referrer-Policy` | `strict-origin-when-cross-origin`; `no-referrer` em `/convite/*`, `/consulta/*`, `/api/arquivos` e, desde o Plano 10A, em `/documento/*`, `/api/documento/*` (estas duas também com `Cache-Control: no-store`) e `/v/*` (`next.config.ts:15-25`); desde o Plano 23, só `Cache-Control: no-store` em `/painel/agenda/imprimir` (`next.config.ts:30`: a impressão tem nomes de pacientes e grava um `exportar` a cada render) | M7 (Plano 02), D20 (Plano 05), RN-156 e RN-158 (Plano 10A), AG-D71 (Plano 23) |
| `Referrer-Policy` | `strict-origin-when-cross-origin`; `no-referrer` em `/convite/*`, `/consulta/*`, `/api/arquivos` e, desde o Plano 10A, em `/documento/*`, `/api/documento/*` (estas duas também com `Cache-Control: no-store`) e `/v/*`; desde o Plano 14A, `/autorizacao-ia/*` e `/api/autorizacao-ia/*`, e desde o Plano 27, `/questionario/*` e `/api/questionario/*` (as quatro também com `Cache-Control: no-store`) (`next.config.ts:15-32`) | M7 (Plano 02), D20 (Plano 05), RN-156 e RN-158 (Plano 10A), US-107 (Plano 14A), RN-528 (Plano 27) |
| `X-Frame-Options` | `DENY` | RNF-06 |
| `Permissions-Policy` | `camera=(self), microphone=(), geolocation=(), payment=(), usb=()` | RNF-06 |

**Por que a CSP não está aqui:** no Next 16, uma chave do `next.config.ts` **apaga** a mesma chave posta por um Route
Handler. Uma CSP global sumiria com o `default-src 'none'; sandbox` de `/api/arquivos` (comentário em
`src/lib/csp.ts:37-42`). Por isso a CSP de documento sai do `proxy.ts`.

**Por que HSTS sem subdomínios (D8):** outros subdomínios de `wsscloud.tech` (o CRM, o Easypanel) não ficam obrigados
a HTTPS por causa do NutriDeby; `preload` é difícil de desfazer.

### 6.3.2 CSP com nonce (D7 do Plano 08)

```mermaid
sequenceDiagram
  participant N as Navegador
  participant P as src/proxy.ts
  participant X as Next (página)
  N->>P: GET /painel (pode trazer CSP forjada no pedido)
  P->>P: requestId = randomUUID(); nonce = novoNonce()
  P->>P: apaga content-security-policy* do pedido
  P->>X: pedido com CSP (nonce), x-nonce, x-request-id
  X->>X: aplica o nonce aos próprios <script>
  X-->>P: resposta
  P-->>N: resposta + Content-Security-Policy + x-request-id
```

Fonte: `src/proxy.ts:17-49`; diretivas em `montarCsp` (`src/lib/csp.ts:9-35`).

| Diretiva | Valor | Por quê |
|---|---|---|
| `default-src` | `'self'` | — |
| `script-src` | `'self' 'nonce-<n>' 'strict-dynamic' https://challenges.cloudflare.com` (+ `'unsafe-eval'` só em dev) | Nonce por requisição; `strict-dynamic` cobre o `api.js` do Turnstile |
| `style-src` | `'self' 'unsafe-inline'` | Atributos `style` do React (cor da marca, gráficos) não aceitam nonce |
| `img-src` | `'self' data: blob:` | Capas locais, QR do 2FA (`data:`), prévia da foto do diário (`blob:`) |
| `font-src` | `'self'` | `next/font` serve as fontes |
| `connect-src` | `'self'` | O navegador não fala com o Sentry (D1) |
| `frame-src` | `https://www.youtube-nocookie.com https://player.vimeo.com https://challenges.cloudflare.com` | Players (D10 do Plano 07) e Turnstile |
| `worker-src`, `manifest-src` | `'self'` | PWA |
| `media-src` | `'self' blob:` | — |
| `object-src` / `base-uri` | `'none'` | — |
| `form-action` | `'self'` | Server Actions |
| `frame-ancestors` | `'none'` | Anti-clickjacking |
| `upgrade-insecure-requests` | Só se `APP_URL` começa com `https://` | — |

Pontos de atenção:

- **O `matcher` do proxy exclui `/api/`, `/serwist/`, `/_next/static`, `/_next/image`, `favicon.ico` e o manifest**
  (`src/proxy.ts:54-56`). Motivo (D2): o Next copia para a memória o corpo de toda requisição que passa pelo proxy,
  com corte silencioso em 10 MB; o exame de até 20 MB chegaria cortado. **Não aumente o `proxyClientMaxBodySize`.**
- Com o nonce, o layout raiz é dinâmico: **todas as páginas são dinâmicas** (D7). O LCP foi medido depois disso (D4).
- **Modo de emergência:** `CSP_MODO=relatorio` (variável do Easypanel, `src/env.ts:158`) troca para
  `Content-Security-Policy-Report-Only` com `report-uri /api/csp-relatorio`. A rota só registra a diretiva e a
  origem bloqueada; com a CSP valendo, ela não registra nada (`src/app/api/csp-relatorio/route.ts:12-35`).
- `/api/arquivos` tem CSP própria `default-src 'none'; sandbox`, só na resposta 200 (`src/app/api/arquivos/route.ts:42`); as respostas de erro (`route.ts:18`) têm apenas `cache-control: no-store` e os cabeçalhos globais.
- Cloudflare com proxy laranja: Rocket Loader, Email Obfuscation e Web Analytics automático injetam script sem nonce
  e quebram o app (`docs/operacao/go-live.md`, item da Cloudflare).

### 6.3.3 Rotas protegidas no proxy

O proxy só confere a **presença** do cookie de sessão (`nd`) em `/admin`, `/painel`, `/p`, `/conta` e `/inicio`; sem
cookie, redireciona para `/entrar?volta=<caminho>` (`src/proxy.ts:7,22-27`). A decisão de acesso real é de
`requireUser`/`requirePaciente` em cada página (`src/lib/session.ts:67`): ver
[§3.13 Proxy e redirecionamento seguro](03-autenticacao-e-acesso.md#313-proxy-e-redirecionamento-seguro) e
[§3.7 Guardas por papel](03-autenticacao-e-acesso.md#37-guardas-por-papel).

### 6.3.4 Limites de tentativa (rate limits)

| Onde | Limite | Chave | Armazenamento | Fonte |
|---|---|---|---|---|
| Better Auth, padrão | 100 / 60 s | IP + rota | Banco (`rate_limit`) | `src/lib/auth.ts:151-155` |
| Login, 2FA, recuperação de senha, troca de senha, `verify-password`, ativar/desativar 2FA, `/two-factor/get-totp-uri` (`auth.ts:166`), códigos de backup, `delete-user` | 5 / 15 min | IP + rota | Banco | `src/lib/auth.ts:156-169` |
| Página pública de agendamento: pedido | 10 / h | HMAC do IP (IPv6 pelo /64) | `public_rate_limits` | `src/modules/agenda/agendamento-publico.ts:60,122-123` |
| Página pública: código por e-mail | 5 / h | HMAC de tenant + e-mail | `public_rate_limits` | `agendamento-publico.ts:61,158` |
| Better Auth, padrão | 100 / 60 s | IP + rota | Banco (`rate_limit`) | `src/lib/auth.ts:122-126` |
| Login, 2FA, recuperação de senha, troca de senha, `verify-password`, ativar/desativar 2FA, `/two-factor/get-totp-uri` (`auth.ts:137`), códigos de backup, `delete-user` | 5 / 15 min | IP + rota | Banco | `src/lib/auth.ts:127-140` |
| Página pública de agendamento: pedido | 10 / h | HMAC do IP (IPv6 pelo /64) | `public_rate_limits` | `src/modules/agenda/agendamento-publico.ts:102,193` |
| Página pública: código por e-mail | 5 / h | HMAC de tenant + e-mail | `public_rate_limits` | `agendamento-publico.ts:103,231` |
| Webhook do WhatsApp (anti-repetição) | 1 por janela de aceite | HMAC do JWT + corpo | `public_rate_limits`, na transação do evento | `src/modules/notificacoes/whatsapp/webhook.ts:138` |
| `POST /api/erro-cliente` | 20 / min | IP (/64 no IPv6) | Memória | `src/app/api/erro-cliente/route.ts:13,25` |
| `POST /api/csp-relatorio` (só no modo relatório) | 60 / min | IP (/64) | Memória | `src/app/api/csp-relatorio/route.ts:9,20` |
| `POST /api/p/push` | 20 / 10 min | Conta | Memória | `src/app/api/p/push/route.ts:16,51` |
| Verificação pública `/v/<código>` (Plano 10A) | 30 / h | HMAC do IP (`verificacao-ip`, /64) | `public_rate_limits` | `src/modules/documentos/verificacao.ts` (`consultarVerificacao`) |
| Link do documento: pedir código (Plano 10A) | 20 / h por IP; 5 / h e 1 / min por documento | `documento-ip`; `documento-envio` | `public_rate_limits` (+ data do último código) | `src/modules/documentos/link-documento.ts` (`pedirCodigoDocumento`) |
| Link do documento: confirmar código (Plano 10A) | 30 / h por IP; 5 erros por código | `documento-codigo-ip`; `tentativas` na linha | `public_rate_limits`; `document_access_codes` | `link-documento.ts` (`confirmarCodigoDocumento`) |
| Código do 2FA ao assinar (Plano 10A) | 5 erros / 15 min por usuária; mesmo código recusado por 90 s | `totp-erro`, `totp-usado` (HMAC do id) | `public_rate_limits` | `src/lib/confirmar-2fa.ts` |
| `POST /api/painel/documentos/[id]/digitalizada` (Plano 10A) | 2 envios processando por processo, 1 por usuária | Memória | Memória | `src/app/api/painel/documentos/[id]/digitalizada/route.ts` |
| Link do questionário sem login (Plano 27): abrir a página e responder | 30 / 10 min | HMAC do IP (`questionario`, /64), contado antes de ler o token | `public_rate_limits` | `src/modules/questionarios/link.ts` (`LIMITE_LINK`, `abrirPeloLink`, `responderPeloLink`) |

As rotas do Better Auth com limite de 5/15 min, uma a uma, estão em [§3.3 Limite de tentativas](03-autenticacao-e-acesso.md#limite-de-tentativas).

Detalhes:

- **IP real:** `TRUSTED_PROXIES` (CIDRs do Traefik/Swarm) tira os saltos do proxy da direita para a esquerda
  (`src/lib/ip.ts:3-22`, `src/lib/auth.ts:182`). Sem a variável em produção, o app não sobe (Plano 02, "Itens
  adiados do Plano 01"). `clientIp` devolve o IPv6 completo (auditoria, Turnstile); `clientIpDoLimite` usa o /64.
- **`public_rate_limits` guarda HMAC, nunca o IP ou o e-mail** (chave derivada por HKDF de `ENCRYPTION_KEY`,
  `src/modules/agenda/limite-ip.ts:13-20`). O contador é atômico (`INSERT … ON CONFLICT`, `consumirLimite`) e o
  `agenda-limpeza` apaga as linhas com mais de 1 dia (`limparLimites`).
- **Limites em memória valem para 1 réplica** (`src/lib/limite-memoria.ts:3-5`). Escalar o app muda o limite efetivo
  (anotado no backlog, "Notas do Plano 08").
- **Login por IP + rota, não por IP + e-mail** (D11 do Plano 08): um balde por e-mail permitiria travar a conta de
  alguém de propósito. Risco aceito: CGNAT. O checklist confere o 429 com o IP real.

### 6.3.5 Turnstile (INT-06)

`verifyTurnstile` (`src/lib/turnstile.ts:18-80`) valida o token no `siteverify` da Cloudflare **antes de qualquer
escrita**. Resultado em três estados:

| Resultado | Quando | O usuário vê |
|---|---|---|
| `ok` | `success: true` e `hostname` igual ao de `APP_URL` | — |
| `invalido` | Token ausente, > 2048 caracteres, vencido, repetido ou de outro domínio | "Confirme que você não é um robô." |
| `indisponivel` | Rede, timeout (5 s), 5xx, corpo não-JSON, segredo errado (`config`) | "Tente novamente em alguns minutos" — **nunca** segue sem verificar |

Usado em: "Esqueci minha senha" (`src/lib/auth.ts:198-204`, cabeçalho `x-turnstile-token`) e página pública de
agendamento (`src/app/api/n/[slug]/resposta.ts:41`). Falhas vão ao log só com motivo, status e até 5 códigos
(`src/lib/turnstile-log.ts:9-12`), nunca token, segredo ou IP.

### 6.3.6 Upload: tipo pelo conteúdo

- `detectarTipo` (`src/lib/file-type.ts:24`) decide pelos primeiros bytes: PNG, JPEG, PDF, WebP, HEIC (só com marca
  HEVC e sem marca AV1), ZIP e SVG. Nome e `Content-Type` do cliente são ignorados (RNF-06).
- SVG com `<!ENTITY` é recusado (XXE, "billion laughs"); a regex do SVG evita *backtracking* exponencial.
- `salvarArquivo` (`src/modules/plataforma/armazenamento.ts:65-154`) recusa tipo não permitido e **SVG sempre**
  (o logo SVG é convertido em PNG antes). O caminho é montado pelo servidor, nunca com texto do usuário, e
  `resolverCaminho` recusa caminho fora de `DATA_DIR` (CLAUDE.md, regra 9).
- Gravação em `.tmp` antes da transação, cota de 5 GB reservada na transação, `rename` no fim: fluxo e diagrama em
  [§4.1.3 Armazenamento com cota e URL assinada](04-modulos-clinicos.md#413-armazenamento-com-cota-e-url-assinada-rn-18-regra-9-do-claudemd).
- Plano 25, PR 3: o anexo da conversa (`POST /api/painel/mensagens/[patientId]/anexo`: JPG, PNG, HEIC/HEIF ou PDF) e a
  foto do paciente (`POST /api/p/mensagens/foto`: JPG, PNG ou HEIC/HEIF; PDF com nome `.jpg` recusado) também decidem
  pelo conteúdo, com corpo até 10 MB + 64 KB lido por `lerCorpoLimitado` (prazo de 60 s), no máximo 2 envios por
  processo e, na da foto, 1 por conta; a imagem vira JPEG sem metadados só no worker (fila `chat-anexo`), e o original
  nunca é servido ([§5.14.12](05-agenda-portal-conteudo.md#51412-anexos-da-nutricionista-e-foto-do-paciente-plano-25-pr-3-us-441-us-443-rn-447-rn-454-rn-455-ch-d60-ch-d78-ch-d80)).

### 6.3.7 URLs assinadas

`signFileUrl` (`src/lib/signed-url.ts:16`): HMAC-SHA256 com `FILE_URL_SECRET`, validade de 300 s; `GET /api/arquivos`
confere em tempo constante e responde 403/410/404 só com `cache-control: no-store` (mais os cabeçalhos globais); o 200 leva `default-src 'none'; sandbox`, `nosniff` e `no-referrer`. A
rota não reabre a sessão: a assinatura é emitida por quem já conferiu o acesso. Detalhe (formato do caminho,
cabeçalhos, `attachment` × `inline`) em [§4.1.3](04-modulos-clinicos.md#413-armazenamento-com-cota-e-url-assinada-rn-18-regra-9-do-claudemd).

### 6.3.8 Regra 3: nada sensível em log, Sentry ou mensagem

Camadas, de dentro para fora:

| Camada | O que faz | Onde |
|---|---|---|
| Código | Loga ids, contagens e `motivoDoErro(err)` (código `ENOENT`, SQLSTATE) ou `nomeDoErro(err)` (nome da classe), nunca a mensagem | `src/modules/plataforma/armazenamento.ts` (`motivoDoErro`), `src/lib/logger.ts:44-46` |
| pino `redact` | Censura `password`, `newPassword`, `currentPassword`, `token`, `accessToken`, `refreshToken`, `sessionToken`, `secret`, `url`, `cookie`, `authorization` e, desde o Plano 11, `apiKey`, `x-api-key` (caminho entre colchetes), `parametros` e `resultado`, até 2 níveis, e os cabeçalhos de cookie/autorização. O `censor` (`censurar`) troca tudo por `[removido]`, salvo em `resultado`/`parametros` um texto com formato de código (`^[a-z][a-z0-9_]{0,39}$`, como `enviada`) — o conteúdo de `ia_tarefas` (objeto, lista, texto livre) nunca passa (code review do PR #23) | `src/lib/logger.ts` (`REDACT_KEYS`, `censurar`, `redactPaths`) |
| IA (Plano 11) | O erro do SDK vira `ErroProvedor` (tipo, status, `request-id`) antes de sair de `provedor-anthropic.ts`; a recusa do preparo loga só o nome ou o código do erro; teste com textos marcadores no log, na fila, no erro do job e no Sentry (RNF-104) | `src/modules/ia/provedor.ts`, `preparar-arquivo.ts` (`registrarRecusa`), `logs.test.ts`; [§10.7](10-ia.md#107-privacidade) |
| Better Auth | Logger próprio: só nível e mensagem fixa; os args (erro do Drizzle com SQL e parâmetros) ficam fora | `src/lib/auth.ts`, opção `logger` |
| Worker | `semDetalhe` limpa o erro do job (seção 6.2.7) | `src/worker/sem-detalhe.ts` |
| Health | Só o SQLSTATE/código e qual leitura falhou | `src/app/api/health/route.ts:21-27` |
| Sentry | Filtro de lista branca + SDK sem coleta (seção 6.4.4) | `src/lib/sentry-filtro.ts`, `src/lib/sentry.ts` |
| Backup | `stderr` do `pg_dump`, `rclone` e `pg_restore` descartado; só mensagens fixas | `scripts/backup/*.sh` |
| Fora das camadas: o stderr do Next | O próprio Next imprime no stderr do contêiner o erro não tratado **com a mensagem**, por fora do pino e do filtro do Sentry. Seguro enquanto nenhuma mensagem de erro do código citar dado de pessoa: as montadas com variáveis levam só códigos, ids e textos fixos (47 conferidas em 16/12/2026), e o erro do banco sai limpo na origem (`src/db/client.ts`). Mensagem de erro nova: só código, id ou texto fixo | `next start` (`docker-entrypoint.sh`) |
| Texto digitado (SUS-109) | `semInvalidosNoBanco` tira o NUL e o surrogate UTF-16 sem par antes de gravar ou de usar como parâmetro de busca: o Postgres recusaria (22021, 22P05, 22P02) com um trecho do conteúdo na mensagem do erro. Nas Mensagens, via `textoDoFormulario` (texto, recado) e `nomeDoAnexo`; também nos documentos e nos exames | `src/lib/texto-seguro.ts:12`; `src/modules/mensagens/texto.ts:9` |

---

## 6.4 Observabilidade

### 6.4.1 Logs (pino)

- JSON no stdout, `base: { app: 'nutridebby' }`, nível por `LOG_LEVEL` (padrão `info`) (`src/lib/logger.ts:24-36`).
- Lidos com `docker service logs nutri_app` / `nutri_worker` (Plano 02, Tarefa 14, passo 7). O log do Swarm **não tem
  rotação** (comentário em `src/app/api/csp-relatorio/route.ts:14-15`): não crie log por requisição.
- Linhas úteis do worker: `worker iniciado`, `canal de WhatsApp` (`ligado`/`desligado`, nunca URL), `canal de push`,
  `limpeza da agenda pública`, `retenção LGPD concluída`, `exportações vencidas apagadas`,
  `alerta de monitoramento sem destinatário` (`src/worker/index.ts`, `src/modules/plataforma/monitoramento.ts:91`).
  Da IA (Plano 11; só ids, tipo, status e motivo): `IA de laudos` (na subida), `leitura de laudo pela IA não concluída`,
  `provedor de IA recusou ou falhou`, `laudo recusado no preparo para a IA`, `varredura das tarefas de IA`,
  `falha na varredura das tarefas de IA`, `falha no aviso de 80% da IA`, `leitura de laudo pela IA` (info de cada leitura
  concluída: tokens, custo, duração, status e motivo; `src/modules/ia/leitura-job.ts:227`),
  `aviso de IA não enviado: o paciente volta a "não informado"` (`aoDesistir` do job `email`, `src/worker/index.ts:99`;
  conta os avisos desfeitos), `falha ao desistir do e-mail` (`src/email/job.ts:46`); do app: `IA ativada pela nutricionista`,
  concluída: tokens, custo, duração, status e motivo; `src/modules/ia/leitura-job.ts:256`); da fila `email`:
  `e-mail enviado`, `e-mail ignorado: conta suspensa (RN-15)` e `e-mail de tipo legado descartado (RN-128)`
  (`src/email/job.ts:17`, `:22`, `:28`) — o erro do envio (modelo desconhecido, SMTP) **não** vira linha de log
  (`semDetalhe`, §6.2.7); do app: `IA ativada pela nutricionista`,
  `IA desativada pela nutricionista`, `IA liberada/bloqueada pelo admin`, `limite de IA ajustado`,
  `falha ao avisar os admins do teto da IA` (`src/modules/ia/tarefas.ts:195`; desde o Plano 14B-2 também em `falhaDoPedidoDoAssistente`, `:119`).

### 6.4.2 `request_id` (D2 do Plano 08)

| Tipo de rota | Origem do id | Volta ao cliente? | Onde aparece |
|---|---|---|---|
| Páginas e Server Actions | `novoRequestId()` no `proxy.ts`; o do cliente é sobrescrito | Sim, `x-request-id` | Linha de log de erro e tag do Sentry |
| `/api/*` e `/serwist/*` | Novo no `onRequestError` (o cabeçalho do cliente seria forjável) | Não | Linha de log de erro e tag do Sentry |

Fontes: `src/proxy.ts:19,38,47`, `src/instrumentation.ts:13-21`, `src/lib/request-id.ts` (só UUID v4 é aceito).

O id **não** vai em toda linha de log: com o `AsyncContextFrame` do Node 24, um `enterWith` dentro do `requireUser`
não chega à página (D2). O `tenant_id` também não vai na linha de erro nem no Sentry (desvio registrado na spec).

### 6.4.3 `/api/health`

`GET /api/health` (`src/app/api/health/route.ts`) faz `select 1`, lê `system_heartbeat` e chama `evaluateHealth`
(`src/worker/heartbeat.ts:14-25`). Resposta sem cache (`cache-control: no-store`).

| Situação | HTTP | Corpo |
|---|---|---|
| Banco ok e batida há ≤ 10 min | 200 | `{"status":"ok"}` |
| `select 1` falhou | 503 | `reason: "banco indisponível"` |
| Banco respondeu, leitura do heartbeat falhou | 503 | `reason: "heartbeat ilegível"` |
| Nenhuma batida gravada | 503 | `reason: "worker sem heartbeat"` |
| Última batida há mais de 10 min | 503 | `reason: "worker sem heartbeat há mais de 10 min"` |

Dica do próprio código: um `42501` no log `health: leitura do banco falhou` com `leitura: heartbeat` costuma ser
migration rodada com o role errado (regra 7) (`route.ts:22-24`).

**Monitor externo (D3; trocado pelo dono em 20/10/2026):** no ar desde 20/10/2026, ~13:56 BRT, no healthchecks.io
(grátis, conta do dono), no lugar do UptimeRobot que a D3 escolheu. É um *dead man's switch*: o cron do `deploy` roda
`infra/monitor/nutri-saude.sh` a cada 5 min, consulta este `GET /api/health` pelo endereço público (DNS, Traefik, app,
banco e heartbeat) e pinga o check "NutriDeby – site no ar" se vier 200, ou manda `/fail` com o código HTTP. Com
`/fail` (um 503 acima), o e-mail do dono sai na hora; sem ping nenhum (VPS parada ou congelada, como em 19–20/10/2026),
sai depois de período + tolerância (5 + 5 min). A URL do check fica em `~/.config/nutri-saude/hc.url` do `deploy` (600)
e chega ao `curl` pela entrada padrão. Ele não olha de fora da rede da VPS nem testa `/entrar`; o UptimeRobot (ou o
HetrixTools, de 1 min) ainda pode somar-se, grátis. Uptime Kuma na própria VPS foi descartado: cai junto com ela.
Instalação, alerta de teste e pausa: `docs/operacao/monitor-externo.md`.

### 6.4.4 Sentry (D1 do Plano 08)

**Decisão:** Sentry SaaS no plano gratuito, SDK `@sentry/node` 11.4 (`package.json:31`) **só no servidor e no
worker**. Erros do navegador vão por uma rota própria. Alternativas descartadas: GlitchTip autohospedado (+3
serviços, ~1 GB de RAM) e `@sentry/nextjs` no navegador (bundle maior, mais superfície para vazar nome de paciente).

Inicialização:

- App: `register()` em `src/instrumentation.ts:4-10` (só runtime Node). Worker: `src/worker/index.ts:63`.
- Sem `SENTRY_DSN`, nada liga (`iniciarSentry`, `src/lib/sentry.ts:115-120`).
- Opções únicas em `opcoesDoSentry` (`src/lib/sentry.ts:93-112`); a guarda `src/lib/sentry-guarda.test.ts` exige
  `Sentry.init` só nesse arquivo e nenhum SDK de navegador, Replay ou tracing.

| Opção | Valor | Por quê |
|---|---|---|
| `dataCollection` | Tudo desligado (usuário, cookies, cabeçalhos, corpos, query string, dados de query, filas, variáveis, linhas de código) | No v11 o padrão é coletar tudo |
| `includeLocalVariables` | `false` | — |
| Tracing | Desligado: nenhuma taxa declarada, `traceLifecycle: 'static'`, `beforeSendTransaction: () => null` | Taxa zero não desliga o tracing no v8+ |
| `tracePropagationTargets` | `[]` | Nenhum cabeçalho do Sentry sai para Resend, Evolution, push |
| `beforeSend` / `beforeBreadcrumb` | `filtrarEvento` / `filtrarBreadcrumb` | Filtro único |
| `maxBreadcrumbs` | 30 | — |
| Tag inicial | `papel` = `app` ou `worker` | — |

**Filtro** (`src/lib/sentry-filtro.ts:96-135`). Regra: o que não está na lista do que pode sair, sai.

| Campo do evento | O que sobra |
|---|---|
| `extra`, `logentry` | Removidos |
| `message` | `[removido]`, salvo `MENSAGENS_FIXAS` (`'erro no navegador'`) |
| `exception.values[].value` | `[removido]`, salvo classes de texto fixo (`TenantContextError`, `CorpoGrandeError`, `CorpoLentoError`, até 200 caracteres) |
| `exception…frames` | Sem `vars`, `context_line`, `pre_context`, `post_context` |
| `request` | Só `method` e `url` reduzida por `caminhoSeguro` (sem query; UUID → `:id`; segmento longo → `:token`; convite, consulta e, desde o Plano 10A, `/documento/<token>` e `/api/documento/<token>` → `:token`; `/v/<código>` → `/v/:codigo`; `src/lib/sentry-filtro.ts:53-54`) |
| `user` | Só `id` |
| `breadcrumbs` | Só `http`/`fetch`, com método, status e **origem** da URL |
| `tags` | Só `TAGS_PERMITIDAS` (`request_id`, `tenant_id`, `papel`, `rota`, `tipo_rota`, `fila`, `motivo`, `digest`, `nome_erro`) com valor no formato seguro; desde o Plano 11, `motivo` só com formato de código (`VALOR_DE_MOTIVO = /^[A-Za-z0-9_]{1,60}$/`: `err.code`, SQLSTATE ou motivo da RN-112 da IA; não é lista fechada, lacuna registrada na spec da IA §5.7) |
| `contexts` | Só `runtime`, `os`, `trace` |
| `transaction` | Método + caminho seguro |

**Limites de eventos** (protegem a cota mensal de 5 mil erros do plano gratuito; comentários em
`src/lib/sentry.ts:17-59`):

| Origem | Regra | Teto |
|---|---|---|
| Navegador (`/api/erro-cliente`) | Mesmo `nome`, `rota` e `digest` uma vez por 24 h | 30 por dia (~900/mês) |
| Jobs do worker (`capturarErroDoJob`) | Mesmo par `fila` + `motivo` uma vez por hora | 50 por dia (~1 500/mês) |
| Requisições (`onRequestError`) | Sem teto no código | Rate limit diário da chave no Sentry (checklist) |

Os tetos ficam em memória: um reinício zera o dia. Por isso o checklist pede também o *Rate Limit* por dia da chave
no painel do Sentry, abaixo de cota ÷ 30 (`docs/operacao/go-live.md`).

**Erros do navegador** (`src/app/api/erro-cliente/route.ts`): o cliente (`src/components/reportar-erro.ts`) manda só
`digest`, nome e rota. A rota exige mesma origem, limite por IP, corpo ≤ 1 KB e campos por regex; repassa com
`captureMessage('erro no navegador')` e *fingerprint* próprio (`src/lib/sentry.ts:148-160`).

**No painel do Sentry (dono):** *Data Scrubber*, *Default Scrubbers* e *Prevent Storing of IP Addresses* ligados;
**não** criar `SENTRY_TRACES_SAMPLE_RATE` (`docs/operacao/go-live.md`; runbook do Plano 08, passo 5).

---

## 6.5 Backup e restauração (RNF-05, regra 10)

### 6.5.1 Decisão: backup no host

Decisão do Plano 02 ("Onde roda o backup", tabela "Decisões de desenho"): **o backup roda no host por systemd**, não
no worker.

- `postgresql-client-16` + `rclone` na imagem somariam ≈ 40 MB comprimidos por versão e estourariam os 500 MB grátis
  do GHCR (2 versões mantidas).
- O worker não precisa de `BYPASSRLS`: o `pg_dump` roda **dentro** do container `nutri_db` como superusuário local.
- O worker só **confere** `backup_runs` e alerta.

Metas (RNF-05): 03h BRT; cifrado (rclone crypt) no R2; 7 diários + 4 semanais; `/data` com histórico de 30 dias;
dado excluído por LGPD some dos backups em até 35 dias; **RPO 24 h, RTO 4 h**; teste de restauração mensal.

```mermaid
flowchart TB
  T["nutri-backup.timer<br/>03:00 America/Sao_Paulo<br/>Persistent=true"] --> S["nutri-backup.service<br/>oneshot, Nice=10, IO idle"]
  S --> SH["/usr/local/lib/nutri-backup/nutri-backup.sh<br/>env: /etc/nutri-backup/backup.env (600)"]
  SH --> B1["docker exec nutri_db pg_dump -Fc"]
  B1 -->|"rclone rcat"| R1["cripto:db/diario/nutri-AAAA-MM-DD.dump"]
  R1 -->|"domingo: copyto"| R2["cripto:db/semanal/"]
  SH --> B2["docker exec pg_dumpall --globals-only --no-role-passwords"]
  B2 -->|"rcat .novo → moveto"| R3["cripto:db/globais.sql"]
  SH --> B3["rclone sync DATA_DIR<br/>--backup-dir historico/&lt;dia&gt;<br/>--exclude exportacao, exame_pagina, exame_original"]
  B3 --> R4["cripto:data/atual + data/historico/"]
  SH --> REG["psql: insert backup_runs<br/>(tipo banco | arquivos)"]
  REG --> W["worker: monitor-backup 07h"]
  W -->|"falta ou falha"| E["e-mail aos admins"]
```

### 6.5.2 Unidades systemd

| Arquivo | Conteúdo relevante |
|---|---|
| `scripts/backup/nutri-backup.timer` | `OnCalendar=*-*-* 03:00:00 America/Sao_Paulo`, `Persistent=true` (roda no boot se perdeu o horário) |
| `scripts/backup/nutri-backup.service` | `Type=oneshot`, `TimeoutStartSec=4h`, `EnvironmentFile=/etc/nutri-backup/backup.env`, `ExecStart=/usr/local/lib/nutri-backup/nutri-backup.sh`, `Nice=10`, `IOSchedulingClass=idle`, `PrivateTmp=true`, `NoNewPrivileges=true`; depois de `docker.service` |

### 6.5.3 Variáveis do backup (só nomes)

Arquivo `/etc/nutri-backup/backup.env`, `root:root`, modo 600, fora do Easypanel (desvio do §9.6 registrado no
Plano 02). Modelo: `scripts/backup/backup.env.example`.

| Variável | Papel |
|---|---|
| `NUTRI_DATA_DIR` | Pasta do volume `/data` no host (obrigatória) |
| `NUTRI_BACKUP_REMOTE` | Remoto de destino (padrão `cripto:`) |
| `NUTRI_DB_CONTAINER_FILTER`, `NUTRI_DB_USER`, `NUTRI_DB_NAME` | Opcionais (padrões `nutri_db`, `postgres`, `nutri`) |
| `RCLONE_CONFIG_R2_*` | Remoto S3 do R2 (tipo, provedor, chave de acesso, segredo, endpoint, `NO_CHECK_BUCKET`) |
| `RCLONE_CONFIG_CRIPTO_*` | Remoto `crypt` sobre o R2; `PASSWORD` e `PASSWORD2` são a saída de `rclone obscure` da `BACKUP_PASSPHRASE` e do salt |

A passphrase e o salt originais ficam **fora da VPS**, no gerenciador de senhas do dono. Sem eles o backup é
irrecuperável (`docs/operacao/restauracao.md:6-9`).

### 6.5.4 O que o script faz

`scripts/backup/nutri-backup.sh`:

1. Acha o container do banco (`docker ps -f name=nutri_db`). Sem ele, pula só o banco; `/data` segue (linhas 22-26).
2. **Banco** (`backup_banco`, linhas 73-111): `pg_dump -Fc` → `rclone rcat` em `db/diario/nutri-<dia>.dump`; no
   domingo copia para `db/semanal/`; grava os **roles** (D6) em `.novo` e só promove para `db/globais.sql` se o dump e o
   envio derem certo; poda 7 diários e 4 semanais. Falha no dump apaga o arquivo parcial.
3. **Arquivos** (`backup_arquivos`, linhas 113-137): `rclone sync` de `NUTRI_DATA_DIR` para `data/atual`, com
   `--backup-dir data/historico/<dia>`; poda o histórico com mais de 30 dias. O ZIP de exportação fica **fora**
   (`--exclude '/*/exportacao/**'`): vive 24 h e é refeito do banco (US-018). Plano 12 (PM-11, D8): também ficam fora
   `--exclude '/*/exame_pagina/**'` e `--exclude '/*/exame_original/**'` — as imagens de página e os originais do exame
   enviado pelo paciente são temporários (saem na revisão, minutos depois ou na falha; o original pode ter EXIF/GPS); o PDF
   limpo (`exame/`), que vira laudo, vai normalmente. Mudou o script → o dono reinstala no host (regra 10, P02-11).
4. Cada etapa grava uma linha em `backup_runs` (`tipo`, `ok`, `bytes`, `detalhe`, `iniciado_em`) via `psql` dentro do
   container (linhas 28-38). Detalhes possíveis: `pg_dump ou envio falhou`, `roles falhou`, `retenção falhou`,
   `rclone sync falhou`.
5. Sai com o número de etapas que falharam (linha 146).
6. Log: só mensagens fixas (`banco ok (N bytes)`, `arquivos ok`, `ERRO …`). `stderr` das ferramentas descartado (G2).

Layout no remoto cifrado:

| Caminho | Conteúdo | Retenção |
|---|---|---|
| `db/diario/nutri-AAAA-MM-DD.dump` | Dump custom do banco `nutri` | 7 |
| `db/semanal/nutri-AAAA-MM-DD.dump` | Cópia do dump de domingo | 4 |
| `db/globais.sql` | Roles, sem senha | Última cópia boa |
| `data/atual/` | Espelho de `/data` (sem exportações) | — |
| `data/historico/AAAA-MM-DD/` | Arquivos alterados/apagados naquele dia | 30 dias |

O banco `evolution` (WhatsApp) **não** está no backup (`docs/operacao/restauracao.md:46`).

### 6.5.5 `backup_runs`

- Sem `tenant_id`, sem RLS (CLAUDE.md, regra 1). Escrita **só pelo script**; o role da aplicação lê, mas não insere,
  altera nem apaga (teste em `test/backup.test.ts:259`).

### 6.5.6 Alerta do worker

`monitor-backup` às 07h BRT chama `verificarBackups` (`src/modules/plataforma/monitoramento.ts:96`): falta, falha
ou execução com mais de 26 h de cada tipo (`banco`, `arquivos`) gera um e-mail `alerta_backup` por admin, todos na
mesma transação, citando só os tipos — `backup_runs.detalhe` nunca sai do banco. Sem admin cadastrado, só o aviso
`alerta de monitoramento sem destinatário` no log. `monitor-disco` segue o mesmo caminho com 70%. Funções e
constantes em [§4.1.4 Monitoramento de backup e disco](04-modulos-clinicos.md#414-monitoramento-de-backup-e-disco-rnf-05-rnf-13).

### 6.5.7 Testes no CI

| Teste | O que cobre |
|---|---|
| `test/backup.test.ts` | Roda o script contra um remoto `crypt` sobre pasta local (sem R2, decisão "Alvo S3 nos testes" do Plano 02): domingo com semanal, histórico datado e poda, falhas do dump, do envio, da retenção, dos roles e da promoção do `globais.sql`, container ausente, sem `stderr` no log; e que **nenhum outro código cita o script** (linha 247) |
| `test/restauracao.test.ts` | Restaura num banco descartável e confere as guardas; `SECURITY DEFINER` com dono superusuário reprova; `globais.sql` vazio = ausente; dump sem as tabelas do app falha; dia sem dump falha |

No CI, o `rclone` e o `docker` do host são montados só leitura no contêiner do job `test` do runner próprio, que confere
que existem antes dos testes (`.github/workflows/ci.yml:91-92`, `:101-106`); sem `rclone`, o teste falha no CI
(`test/backup.test.ts:20`). O `docker exec` do teste vai ao Docker rootless do CI, que não vê os contêineres de produção.
**Nunca rode `nutri-backup.sh` fora desse teste** — há bancos de produção no host (regra 10).

### 6.5.8 Teste de restauração mensal

`scripts/backup/nutri-restauracao-teste.sh`, no host, com OK do dono a cada execução (lê o backup de produção).
Roteiro: `docs/operacao/restauracao.md:16-27`.

1. Sobe `postgres:16-alpine` com `--network none` e dados em `tmpfs`; senha descartável só no ambiente; container
   apagado no fim (`trap limpar EXIT`) — é dado de saúde (linhas 27-32).
2. Aplica `db/globais.sql` como o superusuário de instalação (D6: no PG 16 só ele recria as filiações `GRANTED BY`).
3. `pg_restore --exit-on-error` do dump do dia (`NUTRI_RESTAURAR_DIA`).
4. Imprime **só contagens** e só diz `restauracao ok` depois de todas as guardas (linhas 59-90):

| Guarda | Esperado |
|---|---|
| `tabelas_sem_rls` (tabelas com `tenant_id`, exceto `user`, `consents`, `invites`, sem RLS forçada) | 0 |
| `migrations` (`drizzle.__drizzle_migrations`) | > 0 |
| `tenants`, `pacientes` | Números legíveis |
| `funcoes_definer_superusuario` | 0 (`NUTRI_RESTAURAR_PERMITIR_DEFINER_SUPER` é só do CI; **nunca** no host) |
| `roles` | `ok` (`nutri_app_role` sem login, um membro com login, todo dono de tabela com login) |

5. Arquivos: `rclone cryptcheck` (só hashes) com o mesmo `--exclude`; restaurar **um** logo numa pasta 0700 e apagar.
6. Registrar em `docs/operacao/restauracao-AAAA-MM.md`. Duração > 1 h → avisar o dono.

### 6.5.9 Restauração de desastre (resumo)

Fonte completa: `docs/operacao/restauracao.md:29-48`.

```mermaid
flowchart TB
  A["Easypanel: projeto nutri<br/>(nutri_db, nutri_app, nutri_worker)"] --> B["nutri_db vazio"]
  B --> C["globais.sql como superusuário de instalação<br/>(ou roles à mão)"]
  C --> D["pg_restore --exit-on-error do dump mais recente"]
  D --> E["Dono: \password no psql para o role do migrator<br/>(sem eco, nunca no chat)"]
  E --> F["rclone copy cripto:data/atual → /data"]
  F --> G["Variáveis do Easypanel a partir do gerenciador de senhas"]
  G --> H["Subir nutri_app (migrations regravam a senha do role do app) e nutri_worker"]
  H --> I["/api/health 200 · login · prontuário · arquivo"]
  I --> J["WhatsApp: novo QR · reaplicar exclusões LGPD posteriores ao dump"]
```

Os roles voltam **sem senha** (`--no-role-passwords`). Sem a senha do migrator, o `docker-entrypoint.sh` roda
`scripts/migrate.ts` antes do `next start`, a autenticação falha e o app não sobe.

### 6.5.10 Estado atual

O backup ainda **não roda**: está **parcial**. Os scripts e as unidades estão no host desde 30/09/2026
(`/etc/systemd/system/nutri-backup.{service,timer}`, `/usr/local/lib/nutri-backup/`, `/etc/nutri-backup/`), mas o
timer está desabilitado (`systemctl list-unit-files 'nutri*'`: `nutri-backup.service static`, `nutri-backup.timer
disabled`). Falta o passo do dono: chaves no `backup.env` e habilitar o timer (P02-11 passo 6), sem refazer a
instalação do zero. P02-11 está 🔄 no backlog (`docs/superpowers/plans/2026-09-27-nutridebby-backlog.md:63`) e é o
primeiro item de "Antes do go-live (dono)" (linha 299). Sem ele, nada de paciente real (`docs/operacao/go-live.md`,
"Bloqueia"). A instalação copia os **dois** scripts para `/usr/local/lib/nutri-backup/`
(`docs/operacao/restauracao.md`, "Instalação no host"; Plano 02, Tarefa 14, passos 6 e 8); a cada mudança dos scripts
o dono reinstala (regra 10).

---

## 6.6 Teste de carga (k6)

Decisões D4 e D5 do Plano 08; roteiro em `docs/operacao/carga.md`.

| Item | Como é |
|---|---|
| Onde | Pilha **separada** na VPS (`docker-compose.carga.yml`): banco próprio, a imagem do GHCR do merge, portas só em `127.0.0.1`, segredos novos (`test/carga/gerar-env.sh`). **Nunca** contra produção nem com dado real |
| Quando | De madrugada (BRT), com snapshot no hPanel e OK do dono |
| Dados | `test/carga/seed.ts`: 50 consultórios × 300 pacientes (15 mil), sessões em `test/carga/.sessoes.json` (fora do git) |
| Ferramenta | `grafana/k6:2.3.0` por `docker run` (versão fixa: as consultas `jq` do relatório dependem dela); Lighthouse 12 por `pnpm dlx`; nada no `package.json` |
| Cenário | `test/carga/cenario.js`; rota nova entra na lista `ROTAS` |
| Duração | 13 min (2 de subida, 10 no alvo, 1 de descida) |
| Limites da rodada 1 | Variáveis `CARGA_*` (padrões em `docker-compose.carga.yml:14-42`) |

**Critério de aceite (D4):** APIs p95 ≤ 300 ms; páginas p95 ≤ 800 ms; falhas < 1% (sem os 429 esperados); job
`notificacoes` < 20 s com 15 mil pacientes; LCP ≤ 2,5 s em `/p/inicio` e `/p/plano`; ≥ 2 vCPU livres no host.

**Critério de parada** (`docs/operacao/carga.md:26-28`): interromper se a CPU ociosa ficar abaixo de 25% (2 vCPU) por
mais de 1 min, se o `cursoia_crm` piorar ou se a memória livre do host cair abaixo de 2 GB.

**Medir o worker:** duração do `notificacoes` em `pgboss.job` do banco **da carga**
(`max(completed_on - started_on)`), e antes da rodada conferir que `notifications` tem milhares de `pendente`
(`docs/operacao/carga.md:39-48`).

Fim: `docker compose … down -v` e apagar `.env.carga*`, `.sessoes.json`, `resumo.json`. Relatório em
`docs/operacao/carga-AAAA-MM-DD.md` num PR curto de docs.

**Estado (22/10/2026).** A **rodada 1** rodou em 21/10/2026, de dia por decisão do dono, na pilha `nutridebby-carga`
com a imagem de produção (`0bc1d94`) e os limites padrão (app 1 vCPU/1 GiB); relatório em
`docs/operacao/carga-2026-10-21.md`. Resultado contra a D4: **reprovada nos tempos**, com **zero falhas** (0% de falhas,
100% dos checks): p95 das APIs 840 ms (meta 300), p95 das páginas 4.515 ms (meta 800), p95 de `/p/*` 4.825 ms, push com
50 tenants 783 ms, LCP de `/p/inicio` 4,2 s e de `/p/plano` 3,0 s (meta 2,5 s). Aprovados: falhas, checks e o job
`notificacoes` (5,9 s, meta 20 s). Gargalo apontado: o app no teto de 1 vCPU enquanto o host tinha CPU ociosa, e a tela
Hoje pesada no servidor e no celular. Não bloqueia o uso da Debby (1 consultório); bloqueia a venda a outras
nutricionistas até os ajustes.

O **P08-13** (tela Hoje e portal mais leves) é a resposta da **parte de código**: `requirePaciente` uma vez por
requisição com o consultório no join dos vínculos (§3.8 do capítulo 03), a faixa de Hoje numa transação (`faixaDeHoje`)
e as consultas futuras pelo índice do paciente (§5.5.13 do capítulo 05), as fontes do painel sem preload e os textos dos
guias do painel fora do JS de Hoje (§5.7 e §5.8 do capítulo 05). A medição local antes/depois está no fim do mesmo
relatório (seção "Depois: P08-13"; não é a rodada 2 e os números não se comparam com os da rodada 1). A **rodada 2** rodou na noite de 21/10/2026 (k6 às 21h35 de Brasília) com o app em 2 vCPU (`CARGA_APP_CPUS=2`, P08-12)
e a imagem do P08-13 (`9c44e58`); relatório em `docs/operacao/carga-2026-10-22.md`. Ainda **reprovada nos tempos**, com
zero falhas, mas com o p95 das páginas em 2.123 ms (era 4.515), o das APIs em 509 ms (era 840) e o app sem ficar no teto
(mediana 132% de 200%); 1 linha de `audit_log` por abertura de Hoje. Em 22/10/2026 o `nutri_app` de produção passou a
**2 vCPU** no Easypanel (RNF-03, spec v1.14). Continuam pendentes a rodada 3 com 2 réplicas do app (P08-12), as rotas do
painel (`/painel/pacientes` 2,9 s) e o teto de lembretes (P08-14; o envio não foi medido na rodada 2, que caiu no
horário silencioso).

**Plano 18 (CS-263, RNF-260): cenário "abrir a ficha".** O `cenario.js` tem um quarto cenário, `ficha` (5 VUs tirados dos
25 da nutricionista): lista → Início (as seções do registro numa transação, o cabeçalho e o cartão "No app", contado no
contexto do paciente) → Perfil → "No app do paciente", com pacientes variados a cada iteração. As rotas
`/painel/pacientes/:id/perfil` e `/painel/pacientes/:id/app` entraram em `ROTAS`, e o Início ganhou threshold próprio
(`http_req_duration{nome:/painel/pacientes/:id}` p95 < 800 ms). A semente (`seed.ts`) passou a gravar o cadastro
complementar (*upsert* em `(tenant_id, patient_id)`, CPF nulo ou único por consultório, sem DELETE: o gatilho
`patient_cadastro_sem_apagar` não deixa) e o registro clínico das seções (antropometria, gasto energético, anamneses,
atendimentos, exames, envios e documentos), e liga os documentos e o recebimento de exames em todos os consultórios;
rodar a semente duas vezes seguidas tem de terminar sem erro e com "0 registros clínicos novos" (idempotência). A linha do
relatório está em `docs/operacao/carga.md`. **O p95 do CS-263 ainda não foi medido** (a pilha de carga não rodou com o
PR 2; pendência para a próxima rodada, com OK do dono).

**Plano 27, PR 3 (RNF-521, CS-523): Hoje com os cards e as metas.** `ROTAS` ganhou `/p/metas` e `/api/p/metas/:id`; o
perfil do paciente abre "Minhas metas" e registra o dia (pula quando a sessão não tem `metas`), e os thresholds novos são
`/p/inicio` e `/p/metas` p95 < 800 ms e `/api/p/metas/:id` p95 < 300 ms (`test/carga/cenario.js`). A semente
(`semearMetasEQuestionario`, `test/carga/seed.ts`) dá aos 6 pacientes de sessão de cada consultório 3 metas (início 10 a
12 dias antes, uma com fim), os registros de hoje e de ontem pela sessão do paciente (`registrarMeta`) e 1 questionário
aberto, uma vez por consultório (com alguma meta já gravada, não grava nada; a segunda rodada da semente semeia só quem
ainda não tem); o `.sessoes.json` ganha `metas`. **Não medido**:
fica para antes do merge do PR 3, com o roteiro de sempre (runbook `questionario-metas.md`, seção 3).


**Plano 28 (T11; CS-564, CS-565, RNF-560): Início completo, busca e site com opiniões.** `cenario.js` ganhou três cenários, com thresholds próprios (a rodada passa de 108 para 121 VUs):

| Cenário (`exec`) | VUs | Mede | Meta | Threshold |
|---|---|---|---|---|
| `inicioCompleto` | 5 | `/painel` da nutricionista (o registro de cartões numa transação), tag `/painel (Início com todos os cartões)` | p95 ≤ 800 ms (CS-564) | `http_req_duration{nome:/painel (Início com todos os cartões)}` |
| `buscaDoCabecalho` | 5 | `GET /api/painel/busca?q=` com 3 termos por iteração, no consultório `carga-busca` (3.000 pacientes) | p95 ≤ 300 ms (CS-565) | `http_req_duration{nome:/api/painel/busca}` (a rota entrou em `ROTAS`) |
| `siteComOpinioes` | 3 | `/n/carga-00` (site publicado, 40 opiniões, 10 publicadas: uma transação no contexto `publico`), sem sessão, tag `/n/:slug (site com opiniões)` | p95 ≤ 600 ms (RNF-560) | `http_req_duration{nome:/n/:slug (site com opiniões)}` |

A semente (`seed.ts`) é sintética: 40 opiniões por consultório (30 `nova` e 10 `publicada`, gravadas pelo dono, que o gatilho `opinioes_regras` aceita com o contexto vazio), o site publicado e o CRN e o nome profissional fictícios só em `carga-00`, e o consultório `carga-busca` com 3.000 pacientes (`CARGA_PACIENTES_BUSCA`; nome social em 1 de 10). Na segunda rodada da semente, tudo é refeito só onde falta (`on conflict do nothing`) e o `.sessoes.json` ganha `busca` e `site` (o antigo, sem eles, faz os dois cenários pularem). O Início "com todos os cartões" tem dado para documentos, tarefas, aniversariantes, opiniões novas, agenda e métricas; `solicitacoes`, `mensagens` e `pedidos-titular` voltam `null` na semente (só a leitura delas é medida). Se a busca passar de 300 ms, o índice trigram sobre a expressão de `pacientesDaBusca` vira migration de um plano seguinte (SP-D33), registrado no backlog. **Não medido** no fechamento do Plano 28: o host é compartilhado com o CI; rodar com o roteiro de sempre e OK do dono.

---

## 6.7 Checklist do go-live

`docs/operacao/go-live.md` (P08-09). Assina-se só com **todos** os itens de "Bloqueia" marcados. Nunca colar segredo
nele.

| Grupo | Itens (resumo) | Quem |
|---|---|---|
| Bloqueia | Backup instalado e com `banco ok`/`arquivos ok`; teste de restauração registrado; segredos no gerenciador de senhas; Plano 08 e textos legais mergeados; DPA v1.0 aceito; prazo de guarda confirmado; Sentry recebendo erro **sem** o texto sintético; scrubbers e "IP não guardado" no Sentry; rate limit diário da chave; monitor externo com alerta de teste; `curl -sI` com CSP, HSTS e sem `x-powered-by`; Cloudflare sem Rocket Loader etc.; relatório do k6 aprovado; 6ª tentativa de login dá 429 com o IP real | Dono / Dev |
| Ambiente | Limites do Easypanel revistos; WhatsApp ou go-live sem ele (D16); log da Evolution com retenção curta; `VAPID_PUBLIC_KEY` igual no app e no worker; Turnstile e Resend reais, DMARC `p=quarantine`; admin com 2FA; dados de teste; snapshot antes do merge final | Dono |
| Produto e acessibilidade | PWA no Android e no iPhone; vídeos; acessibilidade fora do axe; painel nos dois modos; validação da Debby; treinamento; `retencao-lgpd` rodou em produção | Dono / Debby / Dev |

---

## 6.8 Deploy e volta atrás

Merge na `main` = deploy (só com OK do dono, regra 6 do CLAUDE.md). O pipeline completo (CI, imagem no GHCR com
`:<sha>` e `:latest`, poda para 2 versões, webhooks do Easypanel, migrations no boot do `nutri_app`) está em
[§7.7 Pipeline do CI e deploy](07-testes-qualidade-e-processo.md#77-pipeline-do-ci-e-deploy). Desde 12/10/2026 o CI roda
no runner próprio da VPS; com ele fora do ar, o deploy normal fica parado e só sobra a publicação de emergência sem CI
(disparo manual do `deploy.yml` na `main` com `PUBLICAR-SEM-CI`), com validação local e OK do dono
(`docs/operacao/runner-proprio.md`). Antes do merge, o dono tira o snapshot no hPanel
(`docs/operacao/go-live.md:31`).

O worker que sobe antes das migrations cai e volta sozinho (`docs/operacao/carga.md:17`).

### 6.8.1 Roteiro de volta atrás

Por que não basta "redeploy": `nutri_app` e `nutri_worker` usam `ghcr.io/fabianojp06/nutridebby:latest` (§1.8). Um
redeploy puxa de novo o `:latest`, que é a imagem quebrada. É preciso fixar o SHA anterior. Toda troca de imagem é
feita pelo dono no Easypanel (regra 1 do servidor; regra 6 do `CLAUDE.md`) e reinicia serviço (regra 3 do servidor).

1. **Achar o SHA anterior.** O `deploy.yml` publica `:<sha do commit>` e `:latest` (`.github/workflows/deploy.yml:103-105`)
   e poda o pacote para as 2 versões mais recentes (`deploy.yml:113-121`). A anterior é o merge de antes na `main`
   (`git log --first-parent main`) e aparece na lista de versões do pacote no GHCR.
2. **Conferir as migrations.** O Drizzle só avança: não há migration de volta, e o banco fica no schema novo. Se o
   deploy quebrado aplicou uma migration de **contração** (removeu ou renomeou coluna, tabela ou função que a versão
   antiga usa), a imagem antiga quebra contra esse schema. Nesse caso, não volte a imagem: corrija para frente
   (passo 5). Migration só de expansão (spec §9.7; §1.8) é compatível com a imagem anterior. Contração **de
   comportamento** também conta: depois da `0109` (Plano 14A), a imagem anterior ainda tem os caminhos que gravam a
   ciência e a recusa de IA do Plano 11 ("Entreguei o aviso", "Não usar IA", o pós-envio do `aviso_ia`), e o gatilho os
   recusa com 42501 — inócuo sem `IA_PROVEDOR` em produção, relevante se a IA estiver ligada (revisão da T10). Depois da
   `0115`–`0117` (Plano 15) só há expansão, mas a imagem da 14B-2 não conhece o escopo da cota: com perguntas da IA Nutri
   já em `ia_uso` (`conversa_paciente`), o `gastoDoMes` antigo as soma na cota da nutricionista e a página da conta do
   admin mostra o total misturado (`admin_metricas_ia`, 0099), até o mês virar ou a imagem nova voltar (revisão da T5).
3. **Fixar a imagem (dono).** No Easypanel, trocar a imagem de `nutri_app` **e** de `nutri_worker` para
   `ghcr.io/fabianojp06/nutridebby:<sha anterior>` e implantar. Os dois juntos: app e worker dividem o código de
   domínio e as filas.
4. **Conferir.** `GET /api/health` (`src/app/api/health/route.ts`) responde com o banco e o heartbeat do worker; logs
   dos dois serviços sem erro (`docker service logs`, leitura livre pela regra 2 do servidor).
5. **Corrigir para frente.** A correção segue o fluxo normal: PR → revisão → OK do dono. **Antes do merge**, o dono
   volta os dois serviços para `:latest` no Easypanel. Por quê: o webhook só manda o Easypanel reimplantar a imagem
   configurada (`deploy.yml:122-129`); com o SHA fixado, o merge da correção reimplanta a versão antiga. E a poda do
   GHCR remove esse SHA dois deploys depois.
6. **Snapshot do hPanel só como último recurso** (banco corrompido, servidor sem subir). O snapshot volta a VPS
   inteira: inclusive o `cursoia_crm` e os outros projetos do servidor, e perde tudo o que foi gravado depois dele
   (consultas, prontuário, aceites e pedidos LGPD). Exige OK do dono e registro do que se perdeu. Para perder menos, a
   Para voltar só o NutriDeby, sem tocar nos outros projetos, a alternativa é a restauração pelo backup das 03h
   ([§6.5.9](#659-restauração-de-desastre-resumo)); ela também perde o que foi gravado depois do dump, e o backup
   ainda não está instalado no host (§6.5.10).

**Voltar atrás depois do Plano 16 (app do paciente no layout G).** A migration `0106_app_paciente_g` é só de expansão:
a imagem anterior sobe contra o schema novo. Mas ela **não lê** `patients.peso_oculto_no_app_em` e volta a mostrar peso
e IMC no app a todo paciente com "Não mostrar peso no app" ligado — o dano que a opção existe para evitar (US-195,
[§5.5.14](05-agenda-portal-conteudo.md#5514-não-mostrar-peso-no-app-plano-16-us-195-rn-203-a-rn-206)). Antes de qualquer
volta atrás, com o OK do dono: contar os pacientes com a opção ligada (pelo painel de cada nutricionista ou por uma
função agregada, **nunca** SQL ad hoc no banco de produção) e avisar as nutricionistas — ou, de preferência, **corrigir
para a frente** (passo 5). Na janela start-first de um deploy normal, a instância antiga ignora a opção por segundos
(aceito). A imagem antiga também mostra cada "Comi assim" (sem texto nem foto) como um registro em branco no feed do
diário e no registro aberto do painel, porque não conhece a coluna `resposta`. Runbook: `docs/operacao/app-paciente.md`,
passo 7.

**Voltar atrás depois do Plano 18, PR 2 (cadastro complementar).** As migrations `0124_patient_cadastro` e
`0125_rls_patient_cadastro` só **acrescentam** (tabela nova, política e gatilhos): a imagem anterior sobe contra o schema
novo e não lê nem grava `patient_cadastro`. O que muda enquanto ela roda:

- **Anonimização.** A `anonimizarVencidos` da imagem antiga marca `anonimizado_em` sem apagar a linha do cadastro
  complementar (CPF, endereço, observação). A linha fica até a imagem nova voltar: a primeira varredura dela apaga, no
  início de cada tenant, a linha de todo titular já anonimizado (`apagarCadastrosDosAnonimizados`, `lgpd.ts:654`;
  início de cada tenant, a linha de todo titular já anonimizado (`apagarCadastrosDosAnonimizados`, `lgpd.ts:666`;
  início de cada tenant, a linha de todo titular já anonimizado (`apagarCadastrosDosAnonimizados`, `lgpd.ts:678`;
  [§4.2.8](04-modulos-clinicos.md#428-lgpd-arquivar-pedido-de-exclusão-e-anonimização-us-018-rnf-08)). Nenhuma ação
  manual; **nunca** apagar à mão no banco de produção. O gatilho `patient_cadastro_titular_ativo` impede que algo grave
  de novo o cadastro de quem já foi anonimizado.
- **Exportação.** O `dados.json` da imagem antiga sai **sem** `paciente.cadastro` e o `prontuario.pdf` sem a
  identificação nova (nome social, endereço, estado civil…), embora os dados estejam guardados. Pedido de cópia do
  titular gerado nessa janela fica incompleto (LGPD, art. 18, II): depois de voltar a imagem nova, gerar de novo a
  exportação dos pedidos desse período (os últimos pedidos de cópia ficam na aba Privacidade de cada paciente,
  `exportacoesRecentes`; sem SQL ad hoc em produção).
- **Telas.** A imagem antiga volta à lista sem abas e ao formulário sem as seções novas: o cadastro complementar
  gravado não aparece, mas não se perde; nada do que ela grava em `patients` apaga a linha.
- **Na janela start-first de um deploy normal**, o mesmo vale por segundos (aceito).

**Voltar atrás depois do Plano 20 (Financeiro, PR 2).** O PR 2 não tem migration (as tabelas `fin_*` vieram no PR 1, só de
expansão), mas a imagem anterior tem dois efeitos ([§12.11](12-financeiro.md#1211-operação)):

- **DPA.** O PR 2 sobe o DPA para a 1.1. Quem já aceitou a 1.1 fica com `tenants.dpa_versao = '1.1'`; a imagem anterior
  (`DPA_VERSAO = '1.0'`) leva essa nutricionista a `/painel/dpa`, e o aceite **não destrava**: `registrarAceiteDpa` só grava
  `tenants.dpa_versao` quando insere a linha de `consents`, e a `dpa-1.0` dela já existe (T6-R2b). Todo o painel fica
  parado para quem aceitou a 1.1. Saída preferida: **corrigir para a frente** (passo 5). Se a volta da imagem for
  inevitável: com o OK do dono (regra 3 do servidor) e o role migrator, `UPDATE tenants SET dpa_versao = '1.0' WHERE
  dpa_versao = '1.1'`, com o motivo registrado (os aceites `dpa-1.1` ficam em `consents` como prova). No avanço
  seguinte não precisa de SQL: desde a revisão final do PR 2, `registrarAceiteDpa` regrava o tenant quando a linha da
  versão já existe e o tenant está noutra versão (com o `aceito_em` da prova, sem linha nova). Runbook
  `docs/operacao/financeiro.md` §6, "Volta atrás e DPA (#153)"; [§12.13](12-financeiro.md#1213-divergências-conhecidas), #12.
- **Anonimização (R-314).** A imagem anterior não chama `app_anonimizar_financeiro` nem exporta a seção `financeiro`; o
  paciente vencido no meio ganha `anonimizado_em`, e a função (que exige `anonimizado_em` nulo) nunca mais anonimiza os
  lançamentos dele. Risco prático nulo hoje (o primeiro vencimento é bloqueio + 20 anos, nenhum antes de 2046); se
  acontecer, anonimizar à mão, com o dono (P20-16). Runbook: `docs/operacao/financeiro.md`, §6.

**Voltar atrás depois do Plano 26, PR 2 (recepção).** As migrations `0134_recepcao` e `0135_rls_recepcao` só
**acrescentam** (RNF-486: tabela nova, coluna anulável, CHECKs com um valor a mais, políticas que só pegam o papel
`recepcao`, gatilhos que só agem na sessão dela, funções novas): a imagem anterior sobe contra o schema novo. Antes do
merge, o OK do dono ao texto do termo `sigilo-equipe-1.0` (RE-D72, texto legal novo). O que muda:

- **Boot da imagem nova** (RE-D64): o migrador tem `lock_timeout` de 10 s **por espera de trava**
  ([§2.3](02-banco-de-dados.md#23-rodar-as-migrations)). Estourou: a transação volta inteira, o processo sai, o Swarm
  reinicia o container e tenta de novo, com a imagem anterior servindo. Em laço (o log repete `canceling statement due to
  lock timeout`): ver quem segura a trava em `pg_stat_activity`, **sem matar nada sem o OK do dono**, e tentar de novo num
  horário calmo.
- **A recepção na imagem anterior** entra em **laço de redirecionamento**: o `forbidden` leva a `/conta/outro-papel`, que
  nela também recusa `recepcao` (o `/inicio`, destino do login, também); nenhum dado aparece e as APIs respondem 403. No
  PR 2 não há conta `recepcao` em produção (a Equipe nasce desligada, RE-D52); depois do PR 3, avisar a nutricionista de
  que a recepção fica fora até a imagem nova voltar (README, divergência #175).
- **Desativar pela Equipe** só existe na imagem nova; as linhas de `equipe_membros` seguem como estavam.
- **Não desfazer as migrations**: nada nelas quebra a imagem anterior; se for preciso, migration nova, com o dono.

Runbook: `docs/operacao/recepcao.md` ("Deploy", "Volta atrás", "Depois do deploy do PR 2").
Plano 25, PR 3 (sem migration): a volta atrás por parte do PR está no §3 de
[`docs/operacao/mensagens.md`](../operacao/mensagens.md) ("Volta atrás" de anexos, fotos e varredura, dúvida e recados).
Com o worker anterior, as filas `chat-anexo` e `expirar-chat-anexo` ficam sem consumidor: as imagens ficam em
"Imagem em processamento…" e o original no disco, nunca servido, até a imagem nova voltar (a varredura, com a CH-D81,
espera 1 h de worker de pé antes de dar o job `created` por morto). Com o app anterior, a dúvida `respondida` aparece
como aberta, mas não volta à fila; os recados já enviados ficam (`recados` não aceita DELETE). Não reenviar recado à
mão durante a janela.
**Voltar atrás depois do Plano 27, PR 2 (questionário pré-consulta).** Sem migration (o banco é o do PR 1). Antes de voltar
para a imagem do PR 1: desligar o envio automático (na imagem antiga, "Arquivar" do modelo automático dá 23514 no CHECK
`anamnesis_templates_envio_auto_coerente`, porque o código que desliga junto é do PR 2) e cancelar os envios abertos pela
tela (a imagem antiga não tem a página do link: o link do e-mail daria 404). Com a imagem antiga no ar, os modelos de
questionário aparecem no seletor da anamnese (ela não filtra a finalidade) e os bloqueios do período não cancelam os
envios abertos (o gatilho barra a resposta de quem não está `ativo`; a volta à imagem nova não refaz). Também, na imagem
antiga: editar um modelo de questionário apaga o "Texto de abertura" (o `salvarModelo` do PR 1 grava o `schema` só com
as perguntas), a anamnese copiada aparece sem a nota SIC (lida pelo vínculo `questionario_envios.anamnese_id`, que só a
imagem nova conhece) e a exportação sai sem `questionarios` no `dados.json` e sem a seção SIC no `prontuario.pdf` — a
cópia ao titular pedida no período sai incompleta e é refeita com a imagem nova. **Janela do deploy (R-535):** com o app
novo e o worker antigo, o e-mail `questionario_link` lança no `renderEmail` ("Tipo de e-mail desconhecido",
`src/email/templates.tsx:481`), esgota as 3 novas tentativas da fila `email` e se perde; o envio fica "Aguardando
resposta". **O log não mostra a perda:** `processEmailJob` não registra o erro e o `semDetalhe`
(`src/worker/sem-detalhe.ts:23-31`) só o manda ao Sentry (hoje desligado, E-07) e relança `falha no job email (Error)`
para o `output` do job; o `boss.on('error')` (`src/worker/index.ts:74`) não dispara para erro de handler. A conferência é
pela tela (os envios "Aguardando resposta" criados na janela: "Cancelar envio" + "Reenviar") ou, pelo dono, nos jobs
`email` em `failed` do `pgboss.job` no mesmo dia (a fila apaga em 1 dia). Runbook `docs/operacao/questionario-metas.md`,
seção 2.

**Voltar atrás depois do Plano 27, PR 3 (metas).** Sem migration e sem job: nada a fazer antes de voltar para a imagem do
PR 2. Na imagem antiga somem o card "Metas de hoje", `/p/metas` (404), a seção "Metas" da ficha e do Início e "Modelos de
metas"; os registros ficam no banco (sem DELETE) e voltam com a imagem nova. Enquanto ela estiver no ar: os bloqueios não
encerram as metas e a volta à imagem nova não refaz — o paciente bloqueado não registra (o gatilho exige titular `ativo`),
mas a meta fica "Ativa" na ficha e, como a ficha do bloqueado é só consulta, não há como encerrá-la pela tela (divergência
#33 do [cap. 4](04-modulos-clinicos.md#divergências-encontradas)); e a exportação sai sem `metas` e sem a seção "Metas" do
`prontuario.pdf` (refazer a do titular atendido no período). Runbook `docs/operacao/questionario-metas.md`, seção 3.
**Voltar atrás depois do Plano 21 (avaliação física; PRs 1 e 2, [§4.7](04-modulos-clinicos.md#47-avaliação-física-plano-21-prs-1-e-2)).**
As migrations do PR 1 (`0124`–`0125` neste branch, números provisórios) são só de expansão: colunas com default ou nulas,
CHECKs que aceitam a linha antiga, tabelas e gatilhos novos (CS-335). O PR 2 não tem migration, então o worker antigo que
sobrevive na janela do deploy do PR 2 não espera versão de schema e roda contra o mesmo banco. Plano 21, "Global
Constraints" (PM-AF13, RLS-08):

- **Do PR 2 para o PR 1** (e o worker antigo na janela do deploy do PR 2): excluir uma avaliação que tem foto ou anexo é
  recusado pelo banco (23503 da FK `NO ACTION` de `anthropometry_files`), sem perda de dado; a exportação sai sem as fotos,
  as versões e as colunas novas até a imagem nova voltar — o pedido de exportação feito nessa janela deve ser refeito; a
  tela antiga mostra o protocolo novo pelo mapa local de antes (sem rótulo). A edição (com versão) e as telas de fotos
  somem; as linhas gravadas ficam.
- **Para antes do PR 1**: a anonimização antiga não conhece os arquivos da avaliação e nem chama
  `app_anonimizar_avaliacoes`. As fotos e os anexos de quem for anonimizado nessa janela ficam no disco até a rede de
  segurança diária rodar de novo com a imagem nova (`apagarArquivosDosAnonimizados`, [§6.12](#612-arquivos-e-anonimização-da-avaliação-física-plano-21));
  a observação e as justificativas desse titular **ficam** (a rede só cobre arquivos; decisão da spec, R-346). Além disso,
  com avaliações do PR 2 já gravadas, a imagem anterior ao PR 1 volta às listas abertas de antes: o app mostra o %G de
  qualquer método como "% de gordura", o peso e o IMC estimados e o IMC da gestante, e o resumo da IA (com IA ligada) volta
  a mandar o `jsonb` inteiro de circunferências, o %G de qualquer método e os valores estimados (ver divergência 11). Com
  avaliação nova gravada, prefira **corrigir para a frente** (passo 5).
- **PR 3** (gasto energético, ainda não feito): voltar para antes dele com cálculos EER gravados mostra TMB 0 nos leitores
  antigos (`Math.round(null)`); por isso o EER só liga na tela depois do PR 3 estável em produção (R-338).


**Voltar atrás depois do Plano 28 (site, opiniões, Início em registro e busca).** Runbook completo: `docs/operacao/site-opinioes.md`.

- **PR 1 (Início em registro e busca) e Fase B:** sem migration e sem job. A imagem anterior volta ao Início de antes do registro de cartões (sem os cartões de Tarefas e de Mensagens do Plano 28 na nutricionista) e sem o campo "Buscar" nem a página `/painel/busca` (a recepção também volta sem busca); nada fica no banco que ela não entenda.
- **PR 2 (site e opiniões; migrations `0143` e `0144`):** só de expansão (duas tabelas novas e o tipo `site_foto` nos CHECKs de `stored_files`), então a imagem anterior roda sobre o banco novo (RNF-566). **Voltar é seguro; não apague tabela nem desfaça migration à mão.** O que muda na janela:
  - **Página pública.** `/n/<slug>` volta a ser a página de agendamento de hoje, mesmo com o site publicado; o site reaparece como estava quando a imagem nova voltar.
  - **Opiniões.** A imagem anterior não mostra nem grava; as que existem ficam intactas. Some o convite do mural, o link "Sua opinião" e a tela de moderação.
  - **Exportação e LGPD.** O `dados.json` gerado na janela sai **sem** a seção `opinioes` (refazer a do titular que tiver opinião), e a exclusão atendida e a anonimização da imagem anterior **não apagam** as opiniões dele: a rede `apagarOpinioesDosBloqueadosEAnonimizados`, dentro do `retencao-lgpd` das 04h, apaga o que sobrou na primeira execução com a imagem nova. Se a volta atrás passar de um dia, avisar o dono.
  - **Foto do site.** Continua em `DATA_DIR` e em `stored_files` (conta na cota, entra no backup como o logo); a imagem anterior não a serve nem a apaga.
  - Corrija para a frente com um PR de correção (passo 5 do roteiro). **Sem snapshot da Hostinger com a produção no ar** (aviso de 06/11/2026); o backup diário cobre o banco.
- **Retenção das opiniões:** sem prazo próprio na v1. A opinião vive enquanto o titular tem acesso ao portal; arquivado ou sem conta, sai do site e da média pública, mas a linha fica até ele pedir (apagar a pedido, `app_opiniao_apagar_a_pedido`) ou ser bloqueado ou anonimizado (apagada, [§4.2.8](04-modulos-clinicos.md#428-lgpd-arquivar-pedido-de-exclusão-e-anonimização-us-018-rnf-08)). O prazo depois do fim do acompanhamento é pergunta ao advogado (pacote E-09, P-S2).

---

## 6.9 Rotina de incidentes

Antes de qualquer ação que mude produção: snapshot no hPanel e confirmação do dono (CLAUDE.md do servidor, regras 3
e 5). Leitura (logs, `inspect`, `ps`, `stats`) é livre (regra 2 do servidor). **Subagentes nunca consultam o banco de
produção.**

```mermaid
flowchart TB
  A["Alerta: healthchecks.io, e-mail de backup/disco, Sentry, usuário"] --> B{"/api/health"}
  B -->|"sem resposta (nem SSH)"| V["VPS parada ou congelada:<br/>hPanel (estado, console); reboot pelo dono"]
  B -->|"503 banco indisponível"| C["docker service ls / logs nutri_db<br/>disco (df), memória (free)"]
  B -->|"503 heartbeat ilegível"| D["log 'health: leitura do banco falhou'<br/>42501 = migration com role errado (regra 7)"]
  B -->|"503 worker sem heartbeat"| E["docker service logs nutri_worker<br/>'worker iniciado'? variável faltando?"]
  B -->|"200"| F{"Tipo"}
  F -->|"Tela quebrada após deploy"| G["Console com 'Content Security Policy'?<br/>CSP_MODO=relatorio (dono) + reinício com OK"]
  F -->|"E-mail de backup"| H["journalctl -u nutri-backup<br/>backup_runs (leitura com OK)"]
  F -->|"Disco ≥ 70%"| I["df -h; tamanho de /data por tenant;<br/>.tmp órfãos; logs do Swarm"]
  F -->|"Erro no Sentry"| J["request_id da tag → linha 'erro na requisição' no log"]
  C & D & E & G & H & I & J --> K["Correção: PR → revisão → merge com OK (= deploy)<br/>ou volta para a imagem anterior"]
  V --> L
  K --> L["Registrar o incidente; LGPD: avaliar comunicação à controladora (DPA)"]
```

Fontes de cada ramo: motivos do health (`src/worker/heartbeat.ts:14-25`, `src/app/api/health/route.ts:21-27`); CSP de
emergência (runbook do Plano 08, passo 6); journal do backup (Plano 02, Tarefa 14, passo 8); correlação pelo
`request_id` (D2); restauração perdida reaplica exclusões LGPD e registra no relatório de incidente
(`docs/operacao/restauracao.md:47-48`); o DPA 1.0 (cláusula 11) prevê avisar a controladora em até 24 horas depois de saber do
incidente (`DPA_PARAGRAFOS`, `dpa.ts`). O plano formal de resposta a incidente (ANPD e titulares) foi
pedido ao advogado (runbook do Plano 08, passo 2, item k) e ainda não existe no repositório.

**Sem resposta nenhuma** (nem `/api/health`, nem SSH): a VPS parou ou congelou, e os alertas internos pararam junto; só
o healthchecks.io avisa, pela falta de ping (§6.4.3). O dono olha o hPanel (estado da VPS, console) e reinicia por ele;
depois, `uptime -s`, o `/api/health` e o log do worker (crons perdidos, [§8.2.2](08-sustentacao.md#822-cron-perdido-não-volta)).
Foi o incidente de 19–20/10/2026 (P15-07): às 07:43 BRT de 19/10 o host da Hostinger congelou o disco pelo
qemu-guest-agent (`guest-fsfreeze`, num backup ou snapshot do lado dela) e não o descongelou; tudo parou ~25 h, até o
reboot de 20/10 às 09:02 BRT, sem *panic* nem OOM e sem ninguém saber (ainda não havia monitor externo). Chamado
aberto pelo dono; a prevenção em estudo está no [§8.6](08-sustentacao.md#86-lacunas-o-que-hoje-não-é-vigiado), item 28.

Comandos de leitura usados nos runbooks: `docker service ls --filter name=nutri_`,
`docker service logs --tail 50 nutri_worker`, `curl -s -o /dev/null -w "%{http_code}\n" https://<domínio>/api/health`
(Plano 02, Tarefa 14, passo 7); `journalctl -u nutri-backup --since '10 min ago'` (passo 8).

### 6.9.1 Segredo vazado

A reação a um segredo vazado é trocar a variável. Cada troca tem efeito colateral; alguns são graves. Leia a linha
antes de trocar. Só os nomes aparecem aqui; os valores ficam no Easypanel e no gerenciador de senhas do dono
(`docs/operacao/restauracao.md:6-9`).

| Variável | Efeito da troca (no código) | O que refazer |
|---|---|---|
| `AUTH_SECRET` | Assina os cookies de sessão (`src/lib/auth.ts:57`): **todas as sessões caem**. É também a chave do segredo TOTP e dos códigos de recuperação em `two_factor` (cifrados pelo Better Auth, `storeBackupCodes: "encrypted"` por padrão; §3.5): **toda conta com 2FA fica sem conseguir entrar**, inclusive o admin, para quem o 2FA é obrigatório (`src/lib/session-rules.ts:189`; desde o Plano 26, também a recepção) | Plano para o 2FA abaixo. Depois, todos entram de novo |
| `ENCRYPTION_KEY` | (1) Jobs já na fila `email` e `whatsapp-evento` estão selados com a chave antiga e falham com `SealError` (`src/email/job.ts:17`, `src/worker/index.ts:107`, `src/lib/crypto.ts:58`), assim como o convite com conteúdo selado ainda pendente em `notifications` (`src/modules/notificacoes/mensagens.ts:86`). (2) Todo link de consulta já enviado por e-mail deixa de abrir (chave derivada, `src/modules/agenda/link-consulta.ts:14`). (3) Os códigos de agendamento público em andamento deixam de conferir (`src/modules/agenda/agendamento-publico.ts:69`). (4) Os contadores de limite e as marcas anti-repetição do webhook zeram (`src/modules/agenda/limite-ip.ts:13`), inclusive os do 2FA ao assinar e da verificação pública. (5) Plano 10A: todo link de documento já enviado deixa de abrir (`chaveDoLinkDocumento`, `src/modules/documentos/link-documento.ts:26`) e os códigos de 6 dígitos pendentes deixam de conferir | Reenviar os e-mails e convites que falharam; avisar que links de consulta antigos não abrem (o paciente usa o portal ou pede outro); para cada receita entregue por link a paciente sem app, usar "Reenviar link por e-mail" no documento. Trocar no app **e** no worker ao mesmo tempo |
| `AUTH_SECRET` | Assina os cookies de sessão (`src/lib/auth.ts:54`): **todas as sessões caem**. É também a chave do segredo TOTP e dos códigos de recuperação em `two_factor` (cifrados pelo Better Auth, `storeBackupCodes: "encrypted"` por padrão; §3.5): **toda conta com 2FA fica sem conseguir entrar**, inclusive o admin, para quem o 2FA é obrigatório (`src/lib/session-rules.ts:57`) | Plano para o 2FA abaixo. Depois, todos entram de novo |
| `ENCRYPTION_KEY` | (1) Jobs já na fila `email` e `whatsapp-evento` estão selados com a chave antiga e falham com `SealError` (`src/email/job.ts:17`, `src/worker/index.ts:109`, `src/lib/crypto.ts:58`), assim como o convite com conteúdo selado ainda pendente em `notifications` (`src/modules/notificacoes/mensagens.ts:116`). (2) Todo link de consulta já enviado por e-mail deixa de abrir (chave derivada, `src/modules/agenda/link-consulta.ts:14`). (3) Os códigos de agendamento público em andamento deixam de conferir (`src/modules/agenda/agendamento-publico.ts:112`). (4) Os contadores de limite e as marcas anti-repetição do webhook zeram (`src/modules/agenda/limite-ip.ts:13`), inclusive os do 2FA ao assinar e da verificação pública. (5) Plano 10A: todo link de documento já enviado deixa de abrir (`chaveDoLinkDocumento`, `src/modules/documentos/link-documento.ts:26`) e os códigos de 6 dígitos pendentes deixam de conferir | Reenviar os e-mails e convites que falharam; avisar que links de consulta antigos não abrem (o paciente usa o portal ou pede outro); para cada receita entregue por link a paciente sem app, usar "Reenviar link por e-mail" no documento. Trocar no app **e** no worker ao mesmo tempo |
| `AUTH_SECRET` | Assina os cookies de sessão (`src/lib/auth.ts:54`): **todas as sessões caem**. É também a chave do segredo TOTP e dos códigos de recuperação em `two_factor` (cifrados pelo Better Auth, `storeBackupCodes: "encrypted"` por padrão; §3.5): **toda conta com 2FA fica sem conseguir entrar**, inclusive o admin, para quem o 2FA é obrigatório (`src/lib/session-rules.ts:57`) | Plano para o 2FA abaixo. Depois, todos entram de novo |
| `ENCRYPTION_KEY` | (1) Jobs já na fila `email` e `whatsapp-evento` estão selados com a chave antiga e falham com `SealError` (`src/email/job.ts:20`, `src/worker/index.ts:129`, `src/lib/crypto.ts:58`), assim como o convite com conteúdo selado ainda pendente em `notifications` (`src/modules/notificacoes/mensagens.ts:86`). (2) Todo link de consulta já enviado por e-mail deixa de abrir (chave derivada, `src/modules/agenda/link-consulta.ts:14`). (3) Os códigos de agendamento público em andamento deixam de conferir (`src/modules/agenda/agendamento-publico.ts:69`). (4) Os contadores de limite e as marcas anti-repetição do webhook zeram (`src/modules/agenda/limite-ip.ts:14`), inclusive os do 2FA ao assinar e da verificação pública. (5) Plano 10A: todo link de documento já enviado deixa de abrir (`chaveDoLinkDocumento`, `src/modules/documentos/link-documento.ts:26`) e os códigos de 6 dígitos pendentes deixam de conferir | Reenviar os e-mails e convites que falharam; avisar que links de consulta antigos não abrem (o paciente usa o portal ou pede outro); para cada receita entregue por link a paciente sem app, usar "Reenviar link por e-mail" no documento. Trocar no app **e** no worker ao mesmo tempo |
| `EVOLUTION_WEBHOOK_SECRET` | A chave do JWT do webhook de cada consultório é derivada dele (`src/modules/notificacoes/whatsapp/jwt.ts:8`): os eventos das instâncias atuais passam a ser recusados | Cada consultório reconecta em "Conectar WhatsApp", que reconfigura o webhook (comentário em `jwt.ts:6`) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | As inscrições de push foram criadas com a chave pública antiga (`src/app/p/notificacoes.tsx:78`); o serviço de push recusa os envios (4xx definitivo, `src/modules/notificacoes/push.ts:44`) | Pacientes reativam as notificações no portal. A pública tem de ser igual no app e no worker (§6.7) |
| `FILE_URL_SECRET` | Só as URLs de arquivo já emitidas deixam de valer; duram 5 min (`FILE_URL_TTL_S`, `src/lib/signed-url.ts:5`) | Nada |
| `DATABASE_URL` (senha do role do app) | O `ensureAppLogin` regrava a senha do role a partir da variável a cada start do app (`src/db/migrate.ts:33`) | Trocar no app e no worker; o app aplica no boot |
| `DATABASE_URL_MIGRATOR` | Não se regrava sozinha | O dono troca a senha do role com `\password` no `psql` (sem eco, nunca no chat) e atualiza a variável do app |
| `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, `EVOLUTION_API_KEY`, `SENTRY_DSN`, chaves do R2 | Sem efeito em dado guardado | Gerar a nova no provedor, trocar a variável, revogar a antiga |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (Plano 14A, só no worker, com `bedrock-eu`) | Sem efeito em dado guardado. Entre revogar a antiga e pôr a nova, cada leitura falha como `credencial_invalida` (401/403 do Bedrock), com estorno e e-mail aos admins (1 por hora) | Criar a chave de acesso de longo prazo nova do usuário IAM `nutridebby-ia-producao`, trocar as duas variáveis juntas só no `nutri_worker`, desativar e apagar a antiga e conferir o log `IA de laudos` com `chave: presente`; nunca `AWS_SESSION_TOKEN`, `AWS_PROFILE` nem `AWS_BEARER_TOKEN_BEDROCK` (o worker não sobe) |
| `ANTHROPIC_API_KEY` (Plano 11, só no worker) | Sem efeito em dado guardado. Entre revogar a antiga e pôr a nova, cada leitura falha como `credencial_invalida`, com estorno da reserva e e-mail aos admins (1 por hora) | Gerar a nova no workspace **de produção** do Console, trocar só no `nutri_worker`, revogar a antiga e conferir o log `IA de laudos` com `chave: presente` |

**Plano para o 2FA ao trocar `AUTH_SECRET`.**
- Se der tempo (troca planejada): antes da troca, cada conta com 2FA o desativa em `/conta/seguranca`; depois da troca,
  o admin é levado de novo à configuração (`setup-2fa`) e a nutricionista reativa se quiser.
- Se não der (vazamento ativo): troque primeiro. Depois da troca, um admin que ainda entra reinicia o 2FA das contas
  travadas em **/admin/seguranca › Verificação em duas etapas** (aba "Segurança" do admin desde o Plano 16, T17; P09-02: apaga a linha de `two_factor`, desliga o 2FA, revoga as
  sessões, registra em `admin_actions` e avisa a conta por e-mail). O painel pede o código atual do 2FA da própria
  admin (code review do PR #22: `confirmarCodigo2fa`, 5 tentativas em 15 min, o mesmo código não vale duas vezes em
  90 s; a recusa fica em `admin_actions` como `codigo_2fa_recusado`, sem conta-alvo) e recusa conta de paciente, que só
  o comando abaixo reinicia. Se nenhum admin consegue entrar, o dono roda, com
  OK explícito e snapshot no hPanel antes, `docker exec -it <container do nutri_app> /app/docker-entrypoint.sh
  admin:reiniciar-2fa <email do admin>` (o modo roda sem `DATABASE_URL_MIGRATOR`, `env -u`, como o `admin:criar`;
  nunca por subagente).

**Ordem.** (1) Snapshot no hPanel. (2) O dono troca a variável no Easypanel, no app e no worker (regra 1 do servidor).
(3) Reinício dos serviços com OK do dono. (4) `/api/health` 200 e logs sem `SealError` inesperado. (5) Refazer o que a
tabela pede. (6) Atualizar o gerenciador de senhas e registrar o incidente; LGPD: avaliar a comunicação à controladora
(DPA), como no fluxo acima.

---

## 6.10 O que só o dono faz

| Ação | Por quê / fonte |
|---|---|
| Mudar variáveis, domínio, imagem, volumes e limites dos serviços **no Easypanel** | O Easypanel sobrescreve `docker service update` (CLAUDE.md do servidor, regra 1; CLAUDE.md do projeto, regra 6) |
| Autorizar reinício de serviço, mexer no banco de produção, firewall, SSH, pacotes | Regra 3 do servidor. Nunca reiniciar o próprio Easypanel (regra 4) |
| Tirar snapshot no hPanel antes de mudança arriscada e antes de cada merge | Regra 5 do servidor; `docs/operacao/go-live.md` |
| Dar OK ao merge na `main` (= deploy) | CLAUDE.md do projeto, regra 6 |
| Guardar `BACKUP_PASSPHRASE`, salt, `AUTH_SECRET`, `ENCRYPTION_KEY`, `FILE_URL_SECRET`, `VAPID_*`, `EVOLUTION_*`, chaves do R2, Turnstile e Resend no gerenciador de senhas, fora da VPS | `docs/operacao/restauracao.md:6-9`. Sem `AUTH_SECRET` o TOTP não decifra; sem `ENCRYPTION_KEY`, jobs selados e links assinados de consulta não abrem. Troca após vazamento: §6.9.1 |
| Instalar e reinstalar o backup no host a cada mudança dos scripts; preencher `backup.env` | Regra 10 do projeto |
| Autorizar cada teste de restauração (lê produção) e devolver a senha do migrator por `\password` | `docs/operacao/restauracao.md` |
| Configurar Sentry (scrubbers, IP, rate limit) e o monitor externo (check do healthchecks.io, URL sem expô-la, alerta de teste) | `docs/operacao/go-live.md`; `docs/operacao/monitor-externo.md` |
| Autorizar e acompanhar a rodada de carga | `docs/operacao/carga.md:3` |
| Assinar o checklist do go-live | `docs/operacao/go-live.md`, "Assinatura" |
| Fazer (ou pedir ao Claude, só os itens de leitura) a rotina de sustentação e registrá-la na issue mensal | [Cap. 8](08-sustentacao.md); checklist em `docs/operacao/sustentacao.md` |
| Liberar a IA para uso real (Plano 11): conta da empresa e workspaces no Console da Anthropic, pedido de ZDR, advogado, avaliação com laudos fictícios e a chave de **dev**, variáveis `IA_*` no app e no worker e `ANTHROPIC_API_KEY` só no worker, "Liberar" na coluna "IA" do admin; nunca definir outra `ANTHROPIC_*` no worker (o SDK lê `ANTHROPIC_CUSTOM_HEADERS`) | Runbook `docs/operacao/ia.md` (P11-18); [§10.9](10-ia.md#109-divergências-conhecidas) |
| Liberar a IA com dado real depois do Plano 14A: escolher o provedor antes do primeiro pedido de autorização (decisão F1: `bedrock-eu`, com as três condições), conta AWS em nome do CNPJ com o `GetInferenceProfile` só com destinos UE/EEE (regra P0, F7) e o registro de invocações desligado, avaliação com `bedrock-eu`, `IA_RETENCAO_ZERO=1`, advogado (B1–B5) e a versão `1.0` dos textos, CRN-3 (F8), variáveis no Easypanel (`AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` só no worker; nunca `AWS_SESSION_TOKEN`, `AWS_PROFILE`, `AWS_BEARER_TOKEN_BEDROCK`, `ANTHROPIC_BEDROCK_BASE_URL` nem `ANTHROPIC_CUSTOM_HEADERS`), perfil profissional da Debby completo e "Liberar" no admin | Runbook `docs/operacao/ia.md`, seção "Plano 14A" (P14A-13); [§10.10](10-ia.md#1010-autorização-do-paciente-e-provedor-na-ue-plano-14a) |
| Emergência da IA: `IA_DESLIGADA=1` no app e no worker (esconde a IA de todos; a retirada da autorização continua possível) ou "Bloquear" na página da conta no admin (um consultório); a chave vazada se troca no Console (Anthropic) ou no IAM (AWS) e só no worker | Runbook `docs/operacao/ia.md`, passo 7 do Plano 11 e passo 8 do Plano 14A; §6.9.1 |

A rotina periódica (diária a anual), o catálogo dos serviços externos com cotas e vencimentos, quem confere cada item
e onde fica o registro estão no [capítulo 8, Sustentação](08-sustentacao.md).

---

## 6.11 Decisões de projeto deste capítulo

| Decisão | Plano / nº | Escolha | Alternativa descartada |
|---|---|---|---|
| Onde roda o backup | Plano 02, "Decisões de desenho" | Host, systemd, `pg_dump` dentro do `nutri_db`, rclone crypt | Job do worker com cliente na imagem (estoura o GHCR, exige `BYPASSRLS`) |
| Fila de e-mail | Plano 02, "Decisões de desenho" | pg-boss, payload cifrado (AAD `email-job`), envio transacional, idempotência no Resend | — |
| Produtor com pool próprio | Plano 05, revisão 2 da T12 | Pool de 2 conexões só do pg-boss | Pool do app (travava o app após deploy) |
| Fila serial e ritmo do WhatsApp | Plano 05, D16 | 1 job por vez; 8 msgs/min por tenant | Disparo em massa |
| Sentry | Plano 08, D1 | SaaS grátis, `@sentry/node` só no servidor/worker, filtro por lista branca, tetos | GlitchTip; SDK no navegador |
| `request_id` | Plano 08, D2 | Proxy para páginas; `onRequestError` para APIs; não em toda linha | Proxy em `/api` (corta corpo > 10 MB) |
| Monitor | Plano 08, D3; trocado pelo dono em 20/10/2026 | healthchecks.io como *dead man's switch*: cron do `deploy` a cada 5 min, ping se o `/api/health` público dá 200, `/fail` se não; sem ping em 10 min = alerta (avisa também VPS congelada) | UptimeRobot a cada 5 min (a escolha da D3; ainda pode somar-se para a visão de fora e o `/entrar`); HetrixTools; Worker da Cloudflare; Uptime Kuma local (cai junto com a VPS) |
| Carga | Plano 08, D4/D5 | Pilha separada, metas bloqueantes | Só relatório |
| Roles no backup | Plano 08, D6 | `pg_dumpall --globals-only --no-role-passwords` | Roles à mão na crise |
| CSP | Plano 08, D7 | Nonce + `strict-dynamic`, valendo direto, modo relatório por variável | Report-Only por uma semana |
| HSTS | Plano 08, D8 | Sem subdomínios, sem `preload` | Com eles |
| Limite de login | Plano 08, D11 | IP + rota, 5/15 min | IP + e-mail |
| IA só no worker, uma chamada por pedido | Plano 11, D4, D11; spec da IA §5.6 | Fila `ia` serial (300 s), SDK com `maxRetries: 0` e `timeout` de 120 s, portão do envio antes da chamada, nova tentativa só quando o provedor não processou | SDK no app; novas tentativas do SDK (cobrariam de novo); `count_tokens` (o laudo sairia duas vezes) |
| Travas do tenant na IA | Plano 11, revisão final | `FOR NO KEY UPDATE` (serializa com outros pedidos e com o `UPDATE tenants`, não com o `FOR KEY SHARE` das FKs e da auditoria) | `FOR UPDATE` (deadlock com o worker gravando a auditoria) |
| Ciência do aviso de IA por e-mail | Plano 11, D5; decisão do dono A-D21 (07/10/2026) | Gravada no pós-envio, quando o Resend aceita; desfeita se o job desiste | Esperar o webhook de entrega do Resend (backlog P11-19) |


**Voltar atrás depois do Plano 19 (plano alimentar 2).** As migrations `0147`–`0156` são só de expansão
(`foods.fonte DEFAULT 'propria'` permanente; colunas novas com default; nenhuma coluna removida ou renomeada): a imagem
anterior sobe contra o schema novo. Mas, enquanto ela estiver no ar:

- **Dias da semana:** ela não lê `meals.dias_semana`, então mostra todas as refeições todo dia (no app, no mural, no
  PDF e nos lembretes) e soma os dois "Almoço" (seg–sex e sáb–dom) no total do dia.
- **Texto livre:** o plano em texto livre aparece **vazio** (ela não lê `meals.descricao_livre` nem `meal_plans.modo`).
- **"Editar":** a cópia feita pela imagem anterior **perde** `dias_semana` (as refeições voltam aos 7 dias pelo default),
  `descricao_livre` e as listas e conteúdos ligados (`plano_listas_substituicao`, `plano_conteudos`).
- **Publicar:** um rascunho com `referencia_id` publicado na imagem antiga cai em **23514**
  (`meal_plans_referencia_so_rascunho`), porque ela não zera o ponteiro.
- **PDF:** os jobs `plano-pdf-2` enfileirados pelo app novo ficam **esperando o worker novo** (o antigo só registra
  `plano-pdf`); o PDF fica `pendente` e a varredura `expirar-plano-pdf` o marca `falhou` depois de 1 h, com "Gerar o PDF
  de novo".

**Depois do seed da USDA (Tarefa 12, PR seguinte), não voltar abaixo do PR do código: corrigir para a frente** (passo 5),
porque a imagem anterior decide a origem por `tenant_id`, rotula a USDA como "TACO" na tela e congela `origem: 'TACO'`
no plano publicado (imutável), além de entregar a USDA às ferramentas da IA sem o filtro de fonte (spec D29, R-244).
---

## 6.12 Arquivos e anonimização da avaliação física (Plano 21)

**Arquivos.** Dois tipos novos em `stored_files` (CHECK `stored_files_tipo_valido`, `TIPOS_DO_PACIENTE` em
`src/modules/plataforma/armazenamento.ts:22`): `avaliacao_foto` (sempre JPEG sem metadados) e `avaliacao_anexo` (anexo e
laudo do equipamento: PDF, JPEG ou PNG). Contam na cota do consultório, entram no backup dos arquivos como os outros (não
são temporários) e só se servem por `signFileUrl` (5 min). Gravação, tetos, conversão e leitura em
[§4.7.4](04-modulos-clinicos.md#474-fotos-e-anexos-rn-347-a-rn-350-af-d18-af-d65-af-d66). A conversão (`sharp`) roda no
**app**, não no worker, com no máximo 2 conversões ao mesmo tempo **por processo** (`conversoesDaAvaliacao`,
`criarSemaforo(2)`, `src/lib/semaforo.ts`; a fila espera até 10 s e responde 503; sem estado fora do processo, cada instância
do Node conta as suas) e entrada limitada a 15 MB e 40 MP (RNF-335, AF-D65). A rota de upload fica fora do `proxy.ts`, que
não bufferiza `/api`.

**Bloqueio (pedido de exclusão).** As fotos e os anexos **ficam**, como prontuário (Res. CFN 594, art. 1º, "imagens";
RN-352): o gatilho `anthropometry_files_sem_apagar` recusa o DELETE da sessão `nutri` com o paciente bloqueado.

**Anonimização (`retencao-lgpd`, cron `0 4 * * *`; `anonimizarVencidos`, `src/modules/pacientes/lgpd.ts`).** Nenhuma fila
nova. Por tenant, em contexto `worker`:

1. **Rede de segurança** (`apagarArquivosDosAnonimizados`, `src/modules/pacientes/avaliacao-arquivos.ts:65`, chamada em
   `lgpd.ts:509`, antes da lista dos vencidos): paciente já anonimizado que ainda tenha linha em `anthropometry_files` —
   resíduo de uma volta atrás para antes do PR 1 — perde os arquivos e as linhas. Erro só no log com o código e o tenant
   (a mensagem de disco leva o caminho, RNF-11); um paciente com erro não para os outros.
2. Para cada titular vencido, depois dos documentos, dos envios de exame e dos termos em papel da IA, o passo próprio
   `apagarArquivosDasAvaliacoes` (`avaliacao-arquivos.ts:26`, chamado em `lgpd.ts:543`) **antes** do laço de
   `anexosDoPaciente`, que não recebe os tipos novos (a FK `NO ACTION` de `anthropometry_files.arquivo_path` daria 23503
   lá): cada arquivo no seu `apagarArquivo` com `removerAntesDoCommit` e a linha apagada no `naMesmaTransacao`; a linha
   que outra execução já tirou não apaga o arquivo de novo (idempotente). Sem `carregarPacienteParaEscrita` (recusaria o
   bloqueado): quem confere o titular é o gatilho `anthropometry_files_sem_apagar`.
3. Na transação do UPDATE de `patients`, depois das funções de aceites, autorizações de IA e consentimentos da IA Nutri,
   `app_anonimizar_avaliacoes` (`lgpd.ts:564`): justificativas → "Texto removido na anonimização.", `observacao` fora das
   versões e da avaliação; avaliação, versões e cálculos ficam ([§2.5.15](02-banco-de-dados.md#2515-avaliação-física-avaliacao-fisicats-plano-21)).
4. Depois do UPDATE, com o paciente travado, `arquivosDeAvaliacaoRestantes` (`lgpd.ts:588`): um arquivo gravado depois
   da lista desfaz a transação ("arquivo de avaliação novo durante a anonimização") e o dia seguinte tenta de novo.

O passo e a rede entraram no **PR 1** (no-op até o PR 2 gravar arquivos), para proteger a volta atrás do PR 2 para o PR 1
(§6.8.1). Testes em `src/modules/pacientes/lgpd.test.ts` e `src/db/avaliacao-fisica-schema.test.ts`. O prazo de resposta
ao titular (`PRAZO_RESPOSTA_DIAS`) mudou para `src/modules/pacientes/lgpd-prazos.ts` (sem import), para o portal não
alcançar `lgpd.ts`, que importa `avaliacao-arquivos.ts` (guarda RN-351, AF-D76); `lgpd.ts` reexporta.

---

## Divergências encontradas

Spec × código (e runbooks). As marcadas como **registradas** já constam como desvio consciente na spec v1.11; as
**novas** não foram registradas.

1. **Payload dos jobs com `tenant_id` — nova.** A spec §4.1 diz "todo job carrega `tenant_id` no payload e roda dentro
   de `withTenant`" (`docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md:127`). No código, as filas de cron
   (`heartbeat`, `monitor-*`, `retencao-lgpd`, `agenda-limpeza`, `limpar-tmp`, `expirar-*`) têm payload `{}` e
   varrem os tenants; `notificacoes` tem `tenantId` opcional; `whatsapp-evento` leva só `{ selado }`
   (o tenant está dentro do selo); `email` aceita `tenantId: null`. `monitor-backup`/`monitor-disco` leem `user` e
   `backup_runs` fora de `withTenant` (exceções da regra 1). A segunda frase da spec ("varreduras partem de
   `tenants`") é seguida.
2. **Heartbeat — nova (redação).** RNF-04: "se nenhum job for processado em 10 min, a resposta é 503". O código mede
   só a fila dedicada `heartbeat` (cron de 1 min, `src/worker/index.ts:82-85`). Uma fila travada (ex.:
   `notificacoes` em erro contínuo) não derruba o health se o `heartbeat` continuar rodando.
3. **Limites do worker — nova (documentos).** RNF-03 diz `nutri_worker` 512 MB; `docs/operacao/carga.md:91-92` chama
   de "limites atuais" `nutri_worker` 1 vCPU/1 GiB, e `docker-compose.carga.yml:41-42` usa esse padrão. Não é
   verificável no repositório qual vale no Easypanel; a spec diz que a RNF-03 será revista depois do k6. **Plano 12
   (R-D5):** o controlador conferiu em 07/10/2026 (`docker service inspect nutri_worker`: `MemoryBytes` 1073741824, 1 GiB)
   e a RNF-03 da spec do MVP passou a registrar 1 GiB; o job `exame-envio` usa até 400 MiB somando o processo filho da
   rasterização ([§11.5](11-exames-enviados.md#115-rasterização)).
4. **`request_id` e `tenant_id` nos logs — registrada.** RNF-11 pede ambos nos logs; o código põe o `request_id` só
   na linha de erro e no Sentry, e não põe `tenant_id` na linha de erro nem como tag (a tag existe em
   `TAGS_PERMITIDAS`, mas nada a preenche). Backlog.
5. **Monitor a cada 5 min — registrada** (RNF-04: 1 min / alerta ≤ 2 min; D3). Desde 20/10/2026 o monitor é o
   healthchecks.io, não o UptimeRobot da D3 e da spec (decisão do dono, §6.4.3): aviso na hora com o health falho e em
   ~10 min sem ping; a spec não foi mudada.
6. **CSP `connect-src` e `style-src` — registradas** (RNF-06 original: "próprio + Sentry"; código: `'self'` e
   `'unsafe-inline'` em estilos; D1, D7).
7. **HSTS sem subdomínios — registrada** (D8).
8. **Limite de login por IP + rota, não IP + e-mail — registrada** (Plano 01; D11).
9. **Backup no host, não no worker; sem `postgresql-client-16` no host — registradas** (Plano 02; D6).
10. **`@sentry/node` em vez de `@sentry/nextjs` — registrada** (D1).

---

## 6.12 Agenda 2: vencimento, links com token e saída de um clique (Plano 23, PR 3)

Plano 23, Tarefas 6 a 10 (detalhe funcional na
[§5.12](05-agenda-portal-conteudo.md#512-agenda-2-solicitações-previsão-de-retorno-e-aniversariantes-plano-23-pr-3); banco na
[§2.12](02-banco-de-dados.md#212-agenda-2-plano-23-migrations-0130-e-0131)). Conferido em `f0122aa` (24/11/2026). O PR 3
não mexe em `src/worker/index.ts` nem em `src/jobs/queues.ts`: continuam as 33 filas da §6.2.3, e nenhuma variável de
ambiente nova.

### 6.12.1 Vencimento dentro do job `notificacoes` (RN-427, AG-D19, AG-D67)

- `processarNotificacoes` (`src/modules/notificacoes/enviar.ts:514`) chama `vencerComSeguranca` (`:498`) com a mesma lista
  de tenants da volta (`:518`), **antes** da varredura de envio: o "não confirmado" de um pedido vencido sai na mesma volta.
  Vale para o cron de 1 min (todos os tenants da varredura) e para o envio imediato de um tenant (`dispararEnvio` →
  `{ tenantId }`: só aquele consultório vence). Um `try/catch` por tenant: o vencimento nunca derruba os envios; o log
  ("falha ao vencer os pedidos de consulta do tenant") leva só `tenantId`, o nome do erro e o SQLSTATE.
- `vencerSolicitacoes` (`src/modules/agenda/solicitacoes.ts:316`) faz, por tenant, uma transação curta de leitura (as
  consultas `solicitada` e as pessoas novas aguardando com `inicio − antecedencia_min_h ≤ agora`) e depois uma transação
  **por pedido**, papel `worker`, com `set_config('lock_timeout', '2s', true)`: o job de minuto não espera trava alheia (o
  55P03 vai ao log e o pedido vence na volta seguinte). Custo: duas consultas por tenant por minuto, mais uma transação por
  pedido vencido.
- O gatilho confere o prazo do `pedido_vencido` pelo `now()` do banco ([§2.12.9](02-banco-de-dados.md#2129-divergências-do-plano-23), #16).
- A limpeza das 04h30 (`agenda-limpeza`, `limparPedidosPublicos`) ficou como rede: apaga também o pedido aguardando nunca
  resolvido cujo horário passou há mais de 24 h; a contagem continua no campo `pedidos` do log "limpeza da agenda pública".

### 6.12.2 Rotas e páginas com token (AG-D71)

| Caminho | Método | Token | Cabeçalhos (`next.config.ts`) | Observações |
|---|---|---|---|---|
| `/n/[slug]/pedido/[token]` | GET (página) | O do próprio pedido da pessoa nova (43 caracteres base64url; só o SHA-256 no banco) | `Referrer-Policy: no-referrer` e `Cache-Control: no-store` (`:33`); `metadata` com `referrer` e `robots: noindex` | Mostra e não grava; limite por IP `pedido-link-ip` |
| `/api/n/[slug]/pedido/[token]` | POST (formulário, sem JS) | Idem | Idem (`:34`) | Slug `[a-z0-9-]{1,80}` e token conferidos antes de tudo (senão 404); grava pela função do banco; 303 para a página com `?ok=1` ou `?erro=limite`. Pasta `n` já fora da guarda de mesma origem |
| `/aniversario/sair/[token]` | GET (página) | HMAC da finalidade `aniversario_sair` (66 caracteres), sem validade | `no-referrer` e `no-store` (`:37`) | Mostra e não grava (`semConta` só para ler o estado) |
| `/api/aniversario/sair/[token]` | POST | Idem | Idem (`:38`) | URL do `List-Unsubscribe`: o provedor de e-mail faz o POST de um clique (RFC 8058) sem cookie e de outra origem; a pasta `aniversario` entra em `EXCLUIDAS` da guarda de mesma origem (`src/app/api/mesma-origem-rotas.test.ts:29`). Um clique → 200 sem corpo (também com token que não confere) ou 429; formulário da página → 303; outro corpo → 400. O token só vai ao `Location` depois de conferido o formato |

A regra 3 vale nas quatro: nome, e-mail, IP e token nunca em log; o token de saída só entra no banco como HMAC
(`chaveDoLimite('aniversario-sair', token)`), e o token que não confere nem chega ao banco.

### 6.12.3 Limites novos (`public_rate_limits`)

| Onde | Limite | Chave | Fonte |
|---|---|---|---|
| Link "Desistir do pedido": abrir a página (GET) | 30 / h | HMAC do IP (`pedido-link-ip`, /64) | `LIMITE_LINK_PEDIDO_HORA`, `src/modules/agenda/agendamento-publico.ts:106`, `:562-563` |
| Link "Desistir do pedido": o botão (POST) | 10 / h | O mesmo balde `ip` da página pública (pedido de código) | `LIMITE_IP_HORA`, `:102` |
| Saída do aniversário (um clique e "Confirmar") | 10 / h | HMAC do **token** (`aniversario-sair`), nunca do IP: os POSTs vêm dos IPs do provedor de e-mail; consumido só depois de o MAC conferir | `LIMITE_SAIDA_POR_HORA`, `src/modules/agenda/aniversarios.ts:64`, `:359` |

Os dois tipos novos estão no fim da união de `chaveDoLimite` (`src/modules/agenda/limite-ip.ts:18`); a limpeza diária apaga
os contadores com mais de 1 dia, como os outros.

### 6.12.4 E-mail: cabeçalhos e envio adiado

- `OutgoingEmail.headers?` (`src/email/transport.ts:13`) é repassado ao Resend como `headers` e ao Mailpit como `Headers`, só
  quando existe (`:33`, `:54`); `RenderedEmail.headers?` sai do modelo (`src/email/types.ts`) e é passado pelo motor das
  notificações (`enviarEmail`, `src/modules/notificacoes/enviar.ts:127`) e pela fila `email` (`src/email/job.ts:27`). Hoje
  só o modelo `aniversario` o usa (`List-Unsubscribe` e `List-Unsubscribe-Post: List-Unsubscribe=One-Click`).
- **DKIM a conferir em produção:** Gmail e Yahoo só honram o um clique se os dois cabeçalhos estiverem cobertos pela
  assinatura DKIM. Conferir no primeiro e-mail de aniversário real que o `h=` do `DKIM-Signature` do Resend lista
  `List-Unsubscribe` e `List-Unsubscribe-Post` (revisão de normas da T10). Sem isso, o link "Não quero mais receber
  mensagens de aniversário" do corpo continua valendo.
- `enqueueEmail(…, { startAfter })` (`src/email/queue.ts:17-22`, AG-D75) usa o `startAfter` do pg-boss, dentro da transação
  quando há `tx`, sem fila nova: o "não confirmado" da pessoa nova no horário silencioso sai às 08:00 no fuso.

### 6.12.5 Volta atrás

`docs/operacao/agenda-2.md`, seções "PR 3 (pedidos) — Volta atrás com a chave ligada (T6)", "… com a tela das Solicitações
(T8)" e "PR 3 (previsão de retorno) — Volta atrás para a imagem do PR 2 (T9)". O PR 3 não tem migration: voltar é trocar a
imagem pela do PR 2 (nunca por uma anterior ao PR 1). Antes, com a chave ligada: desligar a chave, responder ou deixar
vencer os pendentes e conferir no banco (só leitura, com o OK do dono) `solicitada` e pessoa nova aguardando = 0; senão a
imagem antiga agenda lembretes e "consulta marcada" para o pedido, ninguém o vence e o link de desistência dá 404. Na
imagem do PR 2, editar a data de atendimento com previsão para fora da faixa dá 23514 e o `DETAIL` leva a linha ao log do
banco (tratar como dado de saúde no log). A parte do aniversário entrou no fechamento (T12; §6.12.6, #12).

### 6.12.6 Divergências do Plano 23 (PR 3)

11. **DKIM dos cabeçalhos do um clique — pendente.** A RN-434 conta com o um clique do provedor; os cabeçalhos ainda não
    foram vistos assinados num e-mail real (§6.12.4).
12. **Volta atrás do aniversário — pendente.** O runbook não diz o que a imagem do PR 2 faz com o que o PR 3 gravou: o
    motor antigo não tem modelo para `aniversario` nem para `pedido_nao_confirmado` (`emailDaNotificacao` só conhece os
    tipos de consulta), e a linha pendente vira `falhou` com `erro = 'sem_modelo'`; a de aniversário continua ocupando o ano
    do índice, e a mensagem daquele ano não sai mais, nem depois de voltar ao PR 3. A página e a rota de saída dão 404 (os
    e-mails já enviados levam esse link). Tarefa 12. **Resolvida no fechamento (T12):** seção "PR 3 (aniversariantes) —
    Volta atrás para a imagem do PR 2 (T10)" de `docs/operacao/agenda-2.md`.
13. **Balde do botão de desistência — nova.** O POST "Desistir do pedido" conta no mesmo limite `ip` (10/h) do pedido de
    código da página pública: quem desiste gasta uma vaga do próprio IP para pedir outro código (spec silenciosa).
14. **`APP_URL` no vencimento — nova.** `vencerComSeguranca` não repassa o `appUrl` das dependências do worker;
    `vencerSolicitacoes` usa `getEnv().APP_URL` (mesmo valor em produção; só os testes injetam outro).

## 6.13 Agenda 2: fechamento do plano (PR 4 e AG-D81)

Plano 23, Tarefa 11 (PR 4) e as correções das decisões AG-D79 a AG-D82; detalhe funcional na
[§5.13](05-agenda-portal-conteudo.md#513-agenda-2-filtro-de-local-fora-da-agenda-e-decisões-do-fechamento-plano-23-pr-4).
Conferido em `0ba8869e` (24/11/2026), depois do rebase sobre a `main` `96d6f94`. Sem migration, sem fila nova e sem
variável de ambiente nova: continuam as 33 filas da §6.2.3.

- **AG-D81 no vencimento** (`notificacoes`, cron de 1 min, §6.12.1): `vencerSolicitacoes`
  (`src/modules/agenda/solicitacoes.ts:316`) só cria o `pedido_nao_confirmado` do paciente com o horário ainda por vir
  (`:358-362`); para a pessoa nova, `resolverPedidoPublico` (`:190`) marca `resolvido_em`/`resolucao` e só enfileira o
  e-mail se o horário pedido não passou (`:192-193`) nem passaria antes da saída adiada às 08:00 da AG-D75 (`:197-198`). No
  envio, a linha que sobrar (criada antes da imagem do PR 4, ou pela recusa) termina `ignorada`/`prazo_passado`
  (`motivoParaIgnorar`, `src/modules/notificacoes/enviar.ts:79-82`). Depois de uma parada longa do worker, a volta só
  acerta os estados.
- **Volta atrás.** `docs/operacao/agenda-2.md`, "PR 4 (filtro de local em Pacientes e no Financeiro) — Volta atrás (T11)":
  o PR 4 só lê; voltar é trocar a imagem pela do PR 3, e um link salvo com `?local=` passa a ser ignorado. Na imagem do
  PR 3, o vencimento volta a avisar o horário passado (o comportamento da #59 da
  [§5.14.13](05-agenda-portal-conteudo.md#51213-divergências-do-plano-23-pr-3)).
- **Regra 3.** O filtro de local não leva nome de local nem de paciente a log; o CSV só leva o recorte no **nome do
  arquivo** em ASCII (`sufixoDoLocal`, `src/app/api/painel/financeiro/navegacao.ts:82`), nunca texto cru no
  `content-disposition`.
11. **Volta atrás para antes do PR 1 do Plano 21 — nova.** O plano (Global Constraints, PM-AF13) só registra que as fotos
    de quem for anonimizado nessa janela ficam no disco até a rede de segurança. Com avaliações do PR 2 já gravadas, a
    imagem anterior ao PR 1 também lê `anthropometry` pelas listas abertas de antes: no app, `perc_gordura` de qualquer
    método, peso e IMC estimados e o IMC da gestante (séries de `seriesDasAvaliacoes` sem filtro de método, fase ou
    estimado); no resumo da IA, `circunferencias_cm` com o `jsonb` inteiro e os mesmos valores (o PR 1 fechou essas duas
    aberturas, RN-345 e RN-346). Registrado na §6.8.1; a decisão (aceitar a janela ou só corrigir para a frente) é do dono.

## 6.14 Formulários para imprimir no worker (Plano 29, PR 2)

Conferido no branch `plano-29-c` em `8d370e9b` (24/11/2026). Tela, módulo e PDF em
[§5.16](05-agenda-portal-conteudo.md#516-formulários-para-imprimir-plano-29-pr-2); banco (`formularios_impressao`, o gatilho
`formularios_impressao_regras` e o tipo `formulario_pdf` de `stored_files`) em
[§2.12](02-banco-de-dados.md#212-tarefas-notas-formulários-e-google-agenda-no-banco-plano-29-pr-1). Nenhuma variável de
ambiente nova; nenhuma migration.

### 6.14.1 Filas

São **35 filas** com o PR 2 (as 33 do [§6.2.3](#623-filas), mais duas). As duas entram no **fim** de `QUEUES` e o registro
no fim de `startWorker`, logo depois de `limpar-tmp`, como pede o plano (arquivos disputados):

| Fila | Gatilho | O que faz | retry / atraso / expira / apaga | Payload |
|---|---|---|---|---|
| `formulario-pdf` | Produtor no "Gerar PDF"/"Tentar de novo" (`pedirFormulario`, `src/modules/formularios/formularios.ts:139`, na transação do pedido, `singletonKey` = id só como rótulo) | Gera o PDF do formulário em branco e grava `pronto` (`gerarFormularioPdf`, `formulario-pdf-job.ts:58`; §6.14.2), com `ultimaTentativa: job.retryCount >= job.retryLimit` (`src/worker/index.ts:332-334`) | 2 / 30↗ / 120 / 86 400 (`src/jobs/queues.ts:96`) | `{ tenantId, formularioId }` |
| `expirar-formulario-pdf` | cron `*/15 * * * *`, `tz: 'America/Sao_Paulo'` (`index.ts:335`) | `expirarFormulariosPendentes` e, num `finally` (roda mesmo se a primeira falhar), `limparFormulariosOrfaos` (`index.ts:336-343`; §6.14.3) | 0 / — / 300 / — (`queues.ts:98`) | `{}` |

O import do job em `src/worker/index.ts:60` é o único caminho até `formulario-pdf.tsx` e `formulario-pdf-job.ts` (e, com eles,
`@react-pdf/renderer`): a guarda de grafo da RN-639 em `src/modules/pacientes/exportacao.test.ts` (caso "Plano 29 (RN-639)")
percorre todo `src/` fora de `src/worker/**` e confere que nenhum dos dois é alcançado, e que o grafo do worker os alcança; a
lista `proibido` do teste do grafo do Next também ganhou os dois. `formularios.ts` (sem o renderizador) é importado pelo app,
pelo job e pela semente do E2E.

**Redes** (continuação da tabela do [§6.2.4](#624-novas-tentativas-última-tentativa-e-redes-de-segurança)):

| Estado esquecido | Quem resolve | Limite |
|---|---|---|
| Formulário `pendente` (worker caiu na última tentativa, job expirado) | `expirar-formulario-pdf` → `expirarFormulariosPendentes` | 30 min pelo `pedido_em` (`PENDENTE_MAX_MS`) |
| `formulario_pdf` sem linha apontando (troca interrompida) | `expirar-formulario-pdf` → `limparFormulariosOrfaos` | 1 h pelo `created_at` de `stored_files` (`ORFAO_MAX_MS`) |
| Linha e PDF de modelo de anamnese arquivado | `expirar-formulario-pdf` → `limparFormulariosOrfaos` | 30 dias pelo `arquivado_em` (`ARQUIVADO_MAX_MS`) |

### 6.14.2 Geração e troca do PDF (RN-623, TN-D40, regra 9)

`gerarFormularioPdf(d, { db, dataDir, ultimaTentativa })` (`src/modules/formularios/formulario-pdf-job.ts:58`), no contexto
`worker`, nesta ordem:

1. **Tenant suspenso** (`tenantIsActive` falso) → a linha `pendente` vai a `falhou` e o job termina (`ignorado`).
2. **Leitura curta** (uma transação): a linha (só `pendente`; outra situação ou outro tenant → `ignorado`), o modelo pela
   mesma regra do pedido (`modeloDoFormulario`: modelo que deixou de ser usável → `falhou`, só se a chave ainda é a lida) e
   a marca (`marcaNaTransacao`). Chave recalculada diferente da do pedido (o modelo ou a marca mudaram entre o pedido e o
   job) → `ignorado`: o pedido novo gera.
3. **Renderiza fora da transação** (o logo lido do disco por `resolverCaminho`; falha de leitura = sem logo).
4. **`salvarArquivo`** com `tipo: 'formulario_pdf'`, `permitidos: ['pdf']` e **`substitui`** = o `pdf_path` da primeira
   leitura (a cota confere pela diferença: trocar um PDF não dobra o consumo). O `registrar` (`:117`) trava a linha `FOR
   UPDATE`, confere de novo `pendente` e a chave (senão `PedidoMudouError` → nada gravado e o `salvarArquivo` desfaz o
   arquivo novo e o `.tmp`), **guarda o `pdf_path` lido sob a trava** e grava só o ponteiro novo, `status = 'pronto'` e
   `gerado_em`. A linha-dona é travada **depois** da reserva do tenant (o inverso da ordem dono → tenant de
   `armazenamento.ts`): vale só porque nenhum caminho trava `formularios_impressao` e depois `tenants` em modo conflitante; o
   comentário em `:114-116` pede a quem criar um que trave a linha no `antesDaReserva` (revisor-rls, T6).
5. **Depois do commit**, o anterior sai: para cada caminho distinto entre o lido sob a trava e o da primeira leitura
   (`:131`; se o ponteiro trocou no meio, o arquivo do meio também sai já, sem esperar a rede de 1 h), `apagarSeSolto`
   (`:34`) chama `apagarArquivo` com o `naMesmaTransacao` que confere que **nenhuma** linha de `formularios_impressao` aponta
   para ele (a FK `NO ACTION` é a última defesa). Falha aí só vai ao log ("PDF de formulário anterior não apagado (fica
   para a limpeza)", com `tenantId`, `motivo` e o nome do erro); a rede de órfãos apaga depois.

**Nunca `apagarArquivo` dentro do `registrar`**: ele abre o próprio `withTenant` numa segunda conexão, que esperaria a trava
da primeira (a FK `NO ACTION` e a linha do tenant da cota) enquanto a primeira espera a segunda no JS — um impasse que o
PostgreSQL não detecta e que prenderia o job até o `expireInSeconds` (achado I1 da revisão da spec; RN-623). O teste "duas
gerações seguidas (modelo editado entre elas) terminam em menos de 5 s cada, com um arquivo só no banco e no disco e a cota
de um arquivo" prova a troca sem impasse e sem sobra.

**Erros.** `CotaEsgotadaError` → `sem_cota` em qualquer tentativa (TN-D50: "Espaço de armazenamento esgotado…" e "Tentar de
novo"). Outro erro antes da última tentativa → relança (o pg-boss tenta de novo; o erro sai do worker só com a fila e o
código, §6.2.7); na última → `falhou`. O `marcar` só muda linha ainda `pendente` e com a chave lida (um pedido novo não é
sobrescrito).

**Regra 3.** O log leva só ids, contagens, o motivo (`cota` ou o nome do erro) e códigos: nunca o nome do modelo, as
perguntas, a marca nem a mensagem de um erro (teste "sem o nome do modelo no log", com espião no `logger`).

**Tempo (RNF-602, R-614).** O teste "RNF-602: o PDF de um modelo de 100 perguntas fica pronto em menos de 30 s (renderizador
de verdade)" (`formulario-pdf-job.test.ts:223`) imprime `[RNF-602] PDF de 100 perguntas em N ms`; na execução da T6 a medida
foi **794 ms** (a execução do job — leitura, renderização, gravação e troca — até o `pronto`, no Vitest da sessão, com o Postgres do Testcontainers). Folga larga sobre os 30 s e
sobre o `expireInSeconds` de 120 s.

### 6.14.3 Expiração e limpeza (RN-623, RN-627)

As duas percorrem `listarTenantsParaVarredura` com um `withTenant` `worker` por tenant (sem tenant, a RLS devolveria 0
linhas); erro num tenant só vai ao log (o nome do erro e o `tenantId`) e a varredura segue.

- `expirarFormulariosPendentes(db, agora)` (`formulario-pdf-job.ts:148`): `pendente` com `pedido_em` há mais de 30 min →
  `falhou` ("Tentar de novo"). Loga `PDFs de formulário pendentes há mais de 30 min marcados como falhou` com a contagem, só
  quando mexeu.
- `limparFormulariosOrfaos(db, agora, { dataDir })` (`:179`), por tenant: (a) as linhas de modelo com `arquivado_em` há mais
  de 30 dias, cada uma num `DELETE … RETURNING pdf_path` próprio — a linha sai **com** o ponteiro (anular `pdf_path` de uma
  linha `pronto` violaria o CHECK `formularios_impressao_pdf`, 23514, e o gatilho não deixa o `worker` fazer isso) — e depois
  o PDF por `apagarSeSolto`; (b) todo `formulario_pdf` do tenant sem linha que aponte para ele e criado há mais de 1 hora,
  por `apagarSeSolto`. Devolve quantas linhas e órfãos saíram.

### 6.14.4 Regra 9 e LGPD

`formulario_pdf` é arquivo do consultório (fora de `TIPOS_DO_PACIENTE`, `src/modules/plataforma/armazenamento.ts:16-20`): conta
na cota do tenant, não entra no ZIP da exportação nem na anonimização, e o `rclone sync` do backup não o exclui (pequeno, do
consultório; spec §9.3). Grava só `gerarFormularioPdf`, por `salvarArquivo({ …, substitui })` com o ponteiro no `registrar`;
apaga só `apagarSeSolto` (troca e rede), por `apagarArquivo` com a conferência no `naMesmaTransacao`, sempre **fora** de outra
transação; serve só a rota `GET /api/painel/formularios/[id]/pdf`, por `signFileUrl` (5 min). Até o PR 2, o `substitui` de
`salvarArquivo` só tinha um uso (a foto do diário, tabela de parâmetros do [§4.1.3](04-modulos-clinicos.md#413-armazenamento-com-cota-e-url-assinada-rn-18-regra-9-do-claudemd)); o formulário é o
segundo.

### 6.14.5 Volta atrás

Sem migration: a imagem do PR 1 roda sobre o banco do PR 2 sem mudança. Com ela, a tela, as duas rotas e o cartão do hub somem
(404), e o `ensureQueues` dela não conhece as duas filas novas (não as cria nem as apaga). Os jobs `formulario-pdf` que
estiverem na fila ficam sem consumidor e as linhas `pendente` ficam paradas; voltando o PR 2, o worker processa o que ainda
estiver na fila (só age com `pendente` e a mesma chave) e o `expirar-formulario-pdf` leva a `falhou` o que passou de 30 min.
Os `formulario_pdf` já gravados ficam no disco e na cota (o CHECK de `stored_files` do PR 1 já aceita o tipo) até a rede de
órfãos ou a troca seguinte.

### Divergências do Plano 29 (PR 2) no worker

Continuação da lista de [Divergências encontradas](#divergências-encontradas):

11. **Contagem de filas fora desta seção.** O §6.2.3 e o README ("Tabela única das 33 filas", "Filas do worker (33)") ainda
    dizem 33: o PR 2 é documentado só com acréscimos (arquivos disputados entre planos paralelos), e o número e as duas linhas
    entram na tabela do §6.2.3 no fechamento do plano (T12), depois do rebase. Pendência de documento.
12. **Tenant suspenso.** A spec não diz o que o job do formulário faz com o tenant suspenso (a RN-630 é do Google Agenda); o
    código leva o pedido a `falhou` e não gera.
13. **Tempo medido.** A RNF-602 pede p95 ≤ 30 s; há uma medida só (794 ms, uma execução do Vitest), não um p95 de carga. O
    cenário de carga do Plano 29 não mede o formulário.

## 6.15 Google Agenda no worker (Plano 29, PR 3)

**Filas** (`src/jobs/queues.ts`, no fim, TN-D79): `google-agenda-varredura` (`retryLimit` 0, 120 s), `google-agenda` (`retryLimit` 0, 300 s,
`deleteAfterSeconds` 3 600; payload `{ tenantId }`, `singletonKey` = tenantId) e `google-agenda-desconectar` (`retryLimit` 2, `retryDelay` 60).
**Handlers** (`src/worker/index.ts`, no fim): com `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET`, o worker agenda
`google-agenda-varredura` (`*/2 * * * *`, `America/Sao_Paulo`); **sem elas**, faz `boss.unschedule('google-agenda-varredura')` (um `schedule` gravado
antes continua no pg-boss) e os handlers de varredura e de `google-agenda` saem sem chamar o Google (RN-629). A varredura
(`sincronizarTodos`) percorre os consultórios com um `withTenant` `worker` por consultório e enfileira `google-agenda` dos que têm
conexão `ativa`; consultório suspenso é pulado, a desconexão não (RN-630).

**Variáveis**: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` (app e worker, juntas ou nenhuma; a mensagem de erro do `env.ts` não repete o
valor) e `GOOGLE_BASE_TESTE` (E2E; recusada em produção por `emProducao`). Nenhuma credencial existe no repositório: a P-T1 é do dono
([runbook](../operacao/google-agenda.md)). **Segredo e log (RN-633)**: token, código, `state`, e-mail Google, nome de paciente e título de
evento nunca em log, Sentry ou mensagem de erro; o log da rodada leva `tenantId`, contagens e códigos (testes com espiões em
`sincronizar.test.ts` e `desconectar-job.test.ts`). **Volta atrás**: desconectar pela tela antes de voltar a imagem; o runbook diz como parar o envio
tirando as variáveis do Easypanel.

## 6.x Relatório da balança pendente: varredura, rede e anonimização (Plano 21B, PR 1)

Ordem de travas única (RN-664): **paciente → tenant → tarefa**, em todo caminho que mexe na tarefa dona do relatório
(`src/modules/ia/bioimpedancia/conferencia.ts`: `travarImportacao` e `encerrarImportacao`; nunca `cancelarTarefas` para encerrar
uma importação). `encerrarImportacao` trata cada situação num UPDATE só, com `laudo_path := null`: na fila → cancelada com estorno;
processando → cancelada (com `enviado_em`, a reserva fica incerta); pronta → descartada ou aplicada; finais só soltam o ponteiro.
O arquivo sai sempre por `apagarArquivo`, com o ponteiro anulado no `naMesmaTransacao`.

- **Varredura (`expirar-ia`, 15 em 15 min)**: depois da varredura de cada tenant, `soltarRelatoriosEncerrados` solta o relatório de
  tarefa em situação final (`falhou`, `descartada`, `cancelada`, `expirada`) há mais de 7 dias, e o de titular bloqueado ou
  anonimizado em situação final, já. A `processando` de titular bloqueado fica (o worker a resolve).
- **Rede diária** (`anonimizarVencidos`): `apagarLaudosSemDono` (em `avaliacao-arquivos.ts`, porque cita `anthropometry_files`) apaga
  o `avaliacao_laudo` sem dono (nem tarefa nem avaliação) de titular bloqueado ou com mais de 7 dias; a conferência dos dois donos é
  refeita com o paciente travado.
- **Anonimização**: `apagarRelatoriosPendentes` (depois de `apagarArquivosDasAvaliacoes`, antes do laço dos anexos) e
  `relatoriosPendentesRestantes` (depois do UPDATE de `patients`: relatório novo desfaz a anonimização e o dia seguinte resolve).
- **Exportação**: `bioimpedanciaOrigem` (`campos`, `conferidoEm`, `tarefaId`; nunca quem conferiu) em cada avaliação e o relatório
  pendente no ZIP (`avaliacoes/relatorio-pendente-AAAA-MM-DD.<ext>`) e em `relatoriosPendentes`, nos dois escopos.
- **Volta atrás (§6.8.1)**: voltar a imagem para antes do PR 2 é coberto pelo DELETE de tarefa com relatório recusado (a anonimização
  antiga desfaz-se e tenta no dia seguinte) e pela rede diária; o job `ia` de hoje, diante da tarefa `leitura_bioimpedancia`, falha
  sem chamar o provedor e mantém o ponteiro (a varredura solta o relatório em 7 dias).

