# 2. Banco de dados

Este capítulo descreve o banco do NutriDeby como ele está no código (migrations `0000`–`0137`, `drizzle/meta/_journal.json` com 138 entradas em 03/12/2026 — as `0126`–`0137` (a `0136`–`0137` é o Plano 27, PR 1) estão nos parágrafos de cada plano abaixo; as anteriores foram conferidas no branch do Plano 14A em 09/10/2026, a `0110` (migration de dados do prazo de guarda, JUR-01) no mesmo dia as `0111`–`0112` (Plano 14B-1, modelos sugeridos pela IA) no branch `plano-14b-ia-nutri` em 10/10/2026 as `0113`–`0114` (Plano 14B-2, resumo e rascunho pela IA) no branch `plano-14b-2-resumo-rascunho` em 14/10/2026 as `0115`–`0117` (Plano 15, IA Nutri do paciente) no branch `plano-15-ia-nutri-paciente` em 15/10/2026 as `0118`–`0121` (Plano 17, lembretes de rotina, §2.5.11) no branch `plano-17-lembretes-rotina` em 17/11/2026, as `0122`–`0123` (Plano 20, Financeiro do consultório, §2.5.12) na `main` `6c3ee8f` (PR #53) e no branch `plano-20-financeiro` em `7a0e919`, em 17/11/2026, e as `0124`–`0125` (Plano 18, PR 2, `patient_cadastro`, §2.5.4) no branch local `plano-18-pr2` em 17/11/2026, na `main` desde o PR #56 (`07756c4`); as `0147`–`0156` (Plano 19, plano alimentar 2, §2.5.12 — renumeradas sobre a `main` de 06/12/2026; no branch `plano-19-plano-alimentar-2` eram as `0124`–`0133`, conferidas em `a7978a6`, 17/11/2026); a `0126` (SUS-102), as `0136`–`0137` (Plano 22, §2.5.13), a `0129` (Plano 17, TRI-17-20), as `0130`–`0131` (Plano 23, agenda) e as `0132`–`0133` (Plano 25, §2.5.14, na `main` desde o #70); as tabelas e funções dos documentos assinados, `0089`–`0093` e `0104`–`0105`, têm o detalhe no [cap. 9](09-documentos-assinados.md#93-banco), as da IA, `0098`–`0100`, `0107`–`0109` (Plano 14A) e `0111`–`0112` (Plano 14B-1, [§10.12.3](10-ia.md#10123-banco-d18-migrations-0111-e-0112)) `0113`–`0114` (Plano 14B-2, [§10.13.10](10-ia.md#101310-banco-migrations-0113-e-0114)) e `0115`–`0117` (Plano 15, [§10.14.9](10-ia.md#10149-banco-migrations-0115-0116-e-0117)), no [cap. 10](10-ia.md#104-banco), e as dos exames enviados, `0101`–`0102`, no [cap. 11](11-exames-enviados.md#113-banco); `0094`–`0097` são do Plano 09: `app_versao_do_schema()` e `admin_actions`; a `0103`, da sessão da equipe; a `0106`, do Plano 16). Ele explica os roles, as migrations, o catálogo de tabelas, o isolamento por RLS, a auditoria, as guardas de CI e o passo a passo para criar uma tabela nova sem abrir brecha.
Este capítulo descreve o banco do NutriDeby como ele está no código (migrations `0000`–`0135`, `drizzle/meta/_journal.json` com 136 entradas, conferidas no branch do Plano 14A em 09/10/2026, a `0110` (migration de dados do prazo de guarda, JUR-01) no mesmo dia as `0111`–`0112` (Plano 14B-1, modelos sugeridos pela IA) no branch `plano-14b-ia-nutri` em 10/10/2026 as `0113`–`0114` (Plano 14B-2, resumo e rascunho pela IA) no branch `plano-14b-2-resumo-rascunho` em 14/10/2026 as `0115`–`0117` (Plano 15, IA Nutri do paciente) no branch `plano-15-ia-nutri-paciente` em 15/10/2026 as `0118`–`0121` (Plano 17, lembretes de rotina, §2.5.11) no branch `plano-17-lembretes-rotina` em 17/11/2026, as `0122`–`0123` (Plano 20, Financeiro do consultório, §2.5.12) na `main` `6c3ee8f` (PR #53) e no branch `plano-20-financeiro` em `7a0e919`, em 17/11/2026, as `0124`–`0125` (Plano 18, PR 2, `patient_cadastro`, §2.5.4) no branch local `plano-18-pr2` em 17/11/2026, na `main` desde o PR #56 (`07756c4`), a `0126` (SUS-102, gatilho `tenants_por_sessao`, §2.6.8) na `main` desde o PR #62 (`5cebcd0`), as `0127`–`0133` na `main` `c5a4050` (Plano 22, PR 1, `0127`–`0128`, §2.5.13; limpeza dos Minor, `0129`; Plano 23, `0130`–`0131`; Plano 25, PR 1, `0132`–`0133`) e as `0134`–`0135` (Plano 27, PR 1: questionário pré-consulta, recordatório e metas, §2.5.14) no branch `plano-27-fundacao`, regeneradas pelo §5 sobre a `main` `c5a4050` em 24/11/2026 — mudam de novo se outra migration entrar antes (`docs/operacao/sessoes-paralelas.md`, §5); as tabelas e funções dos documentos assinados, `0089`–`0093` e `0104`–`0105`, têm o detalhe no [cap. 9](09-documentos-assinados.md#93-banco), as da IA, `0098`–`0100`, `0107`–`0109` (Plano 14A) e `0111`–`0112` (Plano 14B-1, [§10.12.3](10-ia.md#10123-banco-d18-migrations-0111-e-0112)) `0113`–`0114` (Plano 14B-2, [§10.13.10](10-ia.md#101310-banco-migrations-0113-e-0114)) e `0115`–`0117` (Plano 15, [§10.14.9](10-ia.md#10149-banco-migrations-0115-0116-e-0117)), no [cap. 10](10-ia.md#104-banco), e as dos exames enviados, `0101`–`0102`, no [cap. 11](11-exames-enviados.md#113-banco); `0094`–`0097` são do Plano 09: `app_versao_do_schema()` e `admin_actions`; a `0103`, da sessão da equipe; a `0106`, do Plano 16). Ele explica os roles, as migrations, o catálogo de tabelas, o isolamento por RLS, a auditoria, as guardas de CI e o passo a passo para criar uma tabela nova sem abrir brecha.

Plano 22 (exames do consultório, PR 1 e PR 2; conferido no branch `plano-22-exames-prescricao` em `829b0a7`, 23/11/2026,
antes do merge do PR 1, #58): a `0127` (gerada, `exames_catalogo`) e a `0128` (custom, `rls_exames_catalogo`), com as quatro
tabelas novas, a coluna `exams.mostrar_no_app_em`, a política `paciente_exame_liberado`, os gatilhos de autoria e a função
da anonimização ([§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22)); `drizzle/meta/_journal.json` com 128 entradas. Os números não são reservados e mudam
no rebase (spec do Plano 22, §9; `docs/operacao/sessoes-paralelas.md`, §5).

Plano 26, PR 2 (recepção): a gerada `0134_recepcao` e a custom `0135_rls_recepcao`, geradas sobre a `main` do momento (a última era a `0133`, do Plano 25; 136 arquivos em `drizzle/`, `0000`–`0139`; numeração provisória, refeita na vez do merge — `docs/operacao/recepcao.md`, "Antes do merge"). A tabela nova está na [§2.5.14](#2514-equipe-do-consultório-equipets-plano-26) e a RLS da sessão `recepcao` na [§2.6.9](#269-sessão-da-recepção-plano-26-pr-2).
Plano 22 (PR 4, documentos; conferido no branch `plano-22-exames-prescricao` na T12, 23/11/2026, e nos rebases sobre a `main` `123b78e` e `c5a4050`, 24/11/2026): a `0134` (gerada,
`prescricao_modelos`) e a `0135` (custom, `rls_prescricao_modelos`), com `prescricao_itens_salvos` e `prescricao_modelos`
([§2.5.14](#2514-itens-salvos-e-modelos-de-prescrição-prescricao-modelosts-plano-22-pr-4)); `drizzle/meta/_journal.json`
com 136 entradas. Números do branch, como os do PR 1 (mudam se outra migration entrar antes na `main`).

Convenção de citação: `arquivo:linha` aponta para o código; "Plano NN, Dx" aponta para a tabela de decisões do plano em `docs/superpowers/plans/`; "spec §n" aponta para `docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md`.

---

## 2.1 Visão geral

| Item | Valor | Fonte |
|---|---|---|
| SGBD | PostgreSQL 16 (`postgres:16-alpine` em dev e nos testes) | `docker-compose.dev.yml`, `test/postgres-teste.ts:11` |
| Extensões | `citext`, `pg_trgm`, `unaccent`, `btree_gist` | `drizzle/0000_base_roles_e_rls.sql:1-7` |
| ORM | Drizzle (`drizzle-orm` 0.45.3) com `node-postgres` | `package.json`, `src/db/client.ts:1-2` |
| Schema TS | `src/db/schema/*.ts` (reexportado por `index.ts`) | `drizzle.config.ts:5`, `src/db/schema/index.ts` |
| Migrations | SQL em `drizzle/`, aplicadas pelo migrador do Drizzle | `src/db/migrate.ts:20-30` |
| Fila | pg-boss no schema `pgboss`, dono = role da aplicação | `src/db/migrate.ts:92-93` |
| Chave primária | `uuid` v4 (`gen_random_uuid()`) | Plano 01, "Desvios conscientes da spec" |
| Datas | sempre `timestamptz` (teste quebra com `timestamp` sem fuso) | `src/db/migrate.test.ts:36` |
| Isolamento | RLS **habilitada e forçada** em toda tabela com `tenant_id` | RNF-07; `drizzle/0000_base_roles_e_rls.sql:30-39` |

```mermaid
flowchart LR
  subgraph Processos
    APP["nutri_app<br/>(Next.js)"]
    WK["nutri_worker<br/>(pg-boss)"]
    MIG["scripts/migrate.ts<br/>(só no start do app)"]
    HOST["nutri-backup.sh<br/>(host, systemd)"]
  end
  subgraph nutri_db["nutri_db (PostgreSQL 16)"]
    OWNER["role migrator<br/>dono do banco e do schema<br/>NOSUPERUSER, CREATEROLE"]
    APPR["role da aplicação (login)<br/>NOSUPERUSER, NOBYPASSRLS<br/>membro de nutri_app_role"]
    GRP["nutri_app_role (NOLOGIN)<br/>SELECT/INSERT/UPDATE/DELETE<br/>por ALTER DEFAULT PRIVILEGES"]
    SU["postgres (superusuário)"]
  end
  MIG -- DATABASE_URL_MIGRATOR --> OWNER
  APP -- DATABASE_URL --> APPR
  WK -- DATABASE_URL --> APPR
  APPR --> GRP
  HOST -- "docker exec pg_dump / psql" --> SU
```

---

## 2.2 Roles e credenciais

### 2.2.1 Os roles

| Role | Atributos | Quem cria | Para quê | Fonte |
|---|---|---|---|---|
| Migrator (em produção `nutri_owner`) | `LOGIN NOSUPERUSER CREATEROLE NOCREATEDB NOBYPASSRLS`, dono do banco `nutri` | O dono do servidor, uma vez, como `postgres` | Rodar as migrations; dono de todas as tabelas e funções | Plano 01, Tarefa 13, Step 1b (Ruling R49) |
| `nutri_app_role` | `NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE` | Migration `0000` | Grupo que recebe os privilégios de tabela | `drizzle/0000_base_roles_e_rls.sql:9-19` |
| Role da aplicação (o usuário de `DATABASE_URL`; `nutri_app` em dev e nos testes) | `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE` | `ensureAppLogin` em toda execução de migrations | Conexão do app e do worker | `src/db/migrate.ts:33-97` |
| `postgres` | Superusuário local do container | Imagem do Postgres | Só o script de backup no host (`pg_dump` dentro do container) e a criação do migrator | spec RNF-05; CLAUDE.md regra 10 |

Por que o migrator não é superusuário: o dono das tabelas também obedece à RLS forçada (`FORCE ROW LEVEL SECURITY`). Funções `SECURITY DEFINER` de um dono superusuário passariam por cima da RLS. O teste mensal de restauração recusa o backup se existir função `SECURITY DEFINER` de superusuário (`scripts/backup/nutri-restauracao-teste.sh:67`, `:86`).

Por que `CREATEROLE` basta: no PG 16 quem tem `CREATEROLE` só gerencia os roles que criou. O plano avisa que o passo não é seguro em PG < 16 (Plano 01, Tarefa 13, Step 1b, nota "Atenção"). As extensões da `0000` são *trusted* e o dono do banco pode criá-las (mesma nota).

### 2.2.2 Variáveis de ambiente

| Variável | Quem lê | Regra | Fonte |
|---|---|---|---|
| `DATABASE_URL` | app, worker, `admin:criar`, seed do E2E, migrations (para criar o login do app) | Obrigatória; `postgres://` | `src/env.ts:28-30`, `:281-285` |
| `DATABASE_URL_MIGRATOR` | **só** `scripts/migrate.ts` | Obrigatória para migrar; o usuário tem de ser **diferente** do de `DATABASE_URL` | `src/env.ts:281-298`, `:334-337` |

Isolamento da credencial do migrator (Plano 01, Ruling R37):

- `getEnv()` e `getServerEnv()` não expõem `DATABASE_URL_MIGRATOR` (`src/env.test.ts:40-41`).
- O `docker-entrypoint.sh` roda as migrations e sobe o Next com `env -u DATABASE_URL_MIGRATOR`; o worker e o `admin:criar` sobem sempre sem ela (`docker-entrypoint.sh:5-17`).
- O serviço `nutri_worker` nem tem a variável cadastrada no Easypanel (Plano 01, Tarefa 13, Step 1).

Nunca copie valores dessas variáveis para documentação, log ou chat. O `.env.example` traz só valores de desenvolvimento local.

### 2.2.3 Privilégios de tabela

A `0000` concede ao `nutri_app_role` `SELECT, INSERT, UPDATE, DELETE` em toda tabela futura do schema `public` por `ALTER DEFAULT PRIVILEGES` (`drizzle/0000_base_roles_e_rls.sql:17-19`). Esse comando vale só para objetos criados **pelo role que o executou**. Por isso toda migration roda com `DATABASE_URL_MIGRATOR` (CLAUDE.md regra 7): uma tabela criada por outro role nasce sem permissão para a aplicação.

Exceções (revogações explícitas):

| Tabela | Revogado do `nutri_app_role` | Motivo | Fonte |
|---|---|---|---|
| `audit_log` | `UPDATE`, `DELETE` | Append-only | `drizzle/0002_rls_plataforma.sql:3` |
| `consents` | `UPDATE`, `DELETE` | Prova de aceite append-only; única escrita posterior é `app_anonimizar_aceites` | `drizzle/0009_consents.sql:13` |
| `backup_runs` | `INSERT`, `UPDATE`, `DELETE` | Só o script do host grava; o app só lê | `drizzle/0014_backup_runs_somente_leitura.sql:2` |
| Banco (`TEMPORARY`) | revogado de `PUBLIC` | Tabela temporária fica fora da RLS e já foi vetor de desvio de `search_path` (T4-R2a, M5) | `src/db/migrate.ts:71-87` |

### 2.2.4 O que `ensureAppLogin` faz em cada deploy

`runMigrations` aplica o SQL e depois chama `ensureAppLogin` (`src/db/migrate.ts:20-30`):

1. Valida o nome do role de `DATABASE_URL` (`^[a-z_][a-z0-9_]{2,62}$`) e exige senha (`:25-26`).
2. Cria o role com `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, ou só sincroniza login e senha quando o migrator não é superusuário (`:33-47`).
3. Para com erro se o role tiver `SUPERUSER`, `BYPASSRLS`, `CREATEDB` ou `CREATEROLE` (`:48-55`).
4. `GRANT nutri_app_role` e `GRANT CONNECT` no banco (`:56-58`).
5. `REVOKE TEMPORARY ... FROM PUBLIC` e confere o efeito; se o migrator não for dono do banco, para com mensagem clara (G6, `:59-75`).
6. `GRANT <app> TO CURRENT_USER WITH SET TRUE, INHERIT FALSE` (necessário no PG 16 para o próximo passo, `:76-79`).
7. `CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION <app>` (`:80-81`).

Consequência operacional: a senha do role da aplicação volta sozinha a cada start do app (ela vem de `DATABASE_URL`). A do migrator não; numa restauração de desastre o dono a redefine com `\password` (`docs/operacao/restauracao.md`, passos 3-4).

---

## 2.3 Rodar as migrations

| Ambiente | Comando | Quem é o migrator | Fonte |
|---|---|---|---|
| Dev | `docker compose -f docker-compose.dev.yml up -d` e `pnpm db:migrate` | `nutri_owner` do compose (superusuário do container de dev) | `package.json` (`db:migrate`), `docker-compose.dev.yml` |
| Testes (Vitest) | automático no `globalSetup` | superusuário do Testcontainers | `test/global-setup.ts:9-22` |
| Teste do migrator sem superusuário | `src/db/migrate-owner.test.ts` (cluster próprio montado como o runbook) | role com `CREATEROLE`, dono do banco | `src/db/migrate-owner.test.ts:41-127` |
| CI (E2E) | `pnpm db:migrate` antes do `e2e:seed` | — | `.github/workflows/ci.yml:168` |
| Produção | automático: `docker-entrypoint.sh` roda `scripts/migrate.ts` antes do `next start` | `nutri_owner` | `docker-entrypoint.sh:8-10` |

`pnpm db:migrate` = `tsx --env-file-if-exists=.env.local scripts/migrate.ts`. O script lê `getMigratorEnv()` e chama `runMigrations({ migratorUrl, appUrl })` com um pool de 1 conexão (`scripts/migrate.ts:1-5`, `src/db/migrate.ts:20-30`). Rodar de novo é seguro (`src/db/migrate.test.ts:67`).

**`lock_timeout` de 10 s (Plano 26, RE-D64).** O pool vem de `poolDoMigrador` (`src/db/migrate.ts:16-18`), aberto com `options: '-c lock_timeout=10s'`. O migrador do Drizzle aplica todas as migrations pendentes numa transação só, e o limite vale para **cada espera de trava**, em qualquer comando da execução (não é teto da execução inteira: as esperas somam, e a trava de `user` tomada pela `0138` fica presa até o fim). Estourou (`55P03`, ou o migrador como vítima de um `40P01`): a transação volta inteira, `scripts/migrate.ts` sai com erro, o `docker-entrypoint.sh` (`set -eu`) não chega ao `next start` e o Swarm reinicia o container, que tenta de novo. Por isso a custom não tem `SET LOCAL lock_timeout`. Testes: `src/db/migrate.test.ts:96` (`show lock_timeout` na conexão do migrador = `10s`) e o caso RE-D64 de `src/db/recepcao-banco.test.ts:147` (a custom sem `SET LOCAL`). Roteiro de operação: `docs/operacao/recepcao.md`.

Regras de operação:

- Deploy = merge na `main` (CLAUDE.md regra 6). O start do `nutri_app` aplica as migrations pendentes. Uma migration com erro derruba o start do app.
- Nunca aponte ferramentas de banco (inclusive o MCP `postgres-dev`) para produção (CLAUDE.md regra 5).
- Mudança em banco de produção, inclusive manual, só com confirmação do dono (CLAUDE.md regra 6).

---

## 2.4 Criar migrations

### 2.4.1 Migration gerada pelo schema

1. Altere o schema em `src/db/schema/<módulo>.ts`.
2. `pnpm db:generate` (`drizzle-kit generate`, `package.json`). O `drizzle-kit` compara o schema TS com o último snapshot em `drizzle/meta/` e escreve o SQL.
3. Revise o SQL gerado. Acrescente um comentário no topo quando houver decisão (ver `drizzle/0066_link_online_e_fk_pedido.sql:1-7`).

**Coluna jsonb: sempre `jsonbSeguro`** (SUS-121, regra 3 do CLAUDE.md). O schema não usa o `jsonb` do `drizzle-orm/pg-core`, e sim o `jsonbSeguro` de `src/db/jsonb-seguro.ts`: um `customType` com o mesmo tipo SQL (`jsonb`), a mesma leitura e os mesmos `.$type<T>()`, `.notNull()` e `.default(...)`. Na escrita, `paraJsonbSeguro` tira o NUL e o surrogate UTF-16 sem par de toda string e chave do valor, como o `semInvalidosNoBanco` (`src/lib/texto-seguro.ts`). O motivo: um surrogate sem par num jsonb dá 22P02, e o Postgres põe o trecho do JSON no CONTEXT (`JSON data, line 1: {"t":"…`), no log do banco e no erro do app. O NUL dá 22P05. Num parâmetro `text`, o NUL dá 22021 sem o valor, e o driver troca o surrogate por U+FFFD. Premissa: o 22021 só fica sem o valor enquanto `log_parameter_max_length_on_error = 0` (o padrão do Postgres; com outro valor, o log do erro passa a levar os parâmetros da consulta). Mudar esse parâmetro reabre o risco em todo `text`. Sem caractere suspeito, o custo é o do `JSON.stringify`, mais um teste de regex: cerca de 0,2 ms num plano de 36 KB e de 3 ms em 500 KB. Com ele, a limpeza é feita no próprio texto JSON, em cerca de 4 a 5 ms em 500 KB. A troca não gerou migration: o `drizzle-kit generate` diz "No schema changes", e o `drizzle-kit export` é idêntico ao da main (24 colunas, 24/11/2026). Quem grava jsonb por `sql` (o `set` com `jsonb_set`, `jsonb_to_recordset`, comparações) escreve `${paraJsonbSeguro(valor)}::jsonb`. Hoje são `marcarGuia` (`src/modules/plataforma/preferencias.ts`), `recordAudit` (`src/modules/plataforma/audit.ts`) e `fotosLidas` (`src/modules/documentos/registrar-assinatura.ts`). As guardas estão em `src/db/jsonb-seguro.test.ts`, todas com controle positivo: uma barra o `jsonb(`/`json(` do `drizzle-orm/pg-core` em `src/db/schema/`; outra, um `customType` com `dataType` `'jsonb'`/`'json'` em `src/` e `scripts/` fora de `src/db/jsonb-seguro.ts`; a terceira lê a AST do TypeScript de `src/` e `scripts/` e, dentro de todo template `sql`, recusa a interpolação com cast para json/jsonb (`::jsonb`, `::JSONB`, `::text::jsonb`, `cast(… as jsonb)`, com ou sem espaço) que não seja `paraJsonbSeguro(…)` e todo `JSON.stringify(` fora de um `paraJsonbSeguro(` (a conversão implícita, como `col = ${JSON.stringify(v)}`). Ela não vê o texto JSON montado antes numa variável e interpolado sem cast. A prova do `paraJsonbSeguro` é um teste de propriedade: 3000 valores de um PRNG inteiro (mulberry32) de semente fixa (`SEMENTE_JSONB` troca a semente; ela vai em toda mensagem de erro), comparados com o `semInvalidosNoBanco` aplicado a cada string e chave, e a saída conferida por um lexer como o do jsonb do Postgres (aceita o par válido escapado, recusa o `\u0000` e o escape de surrogate sem par). Contadores com piso provam a cobertura: com a semente 121, 2869 valores pelo caminho lento, 79 com alto + NUL + baixo, 1499 com `\u0000` digitado, 1466 com NUL na chave e 2230 com surrogate na chave. Os mutantes da regex (sem consumir `\\`, uma passada só, par com `\udfff` não reconhecido) derrubam o teste. O teste de banco é `src/db/jsonb-seguro-banco.test.ts` (anamnese, espiões de SQLSTATE e de parâmetros).

**Fora do `jsonbSeguro` (backlog do SUS-121).** O pg-boss grava os jobs por `json_to_recordset($1::json)` numa coluna jsonb (`pgboss.job.data`), fora do schema e das guardas. Hoje todo `boss.send` leva só ids ou conteúdo selado, sem texto do usuário; um `send` futuro com texto digitado seria um vetor (o 22P02 levaria o trecho ao log). Quem acrescentar um `send` assim passa o dado por `paraJsonbSeguro`/`semInvalidosNoBanco` antes, ou guarda só o id.

### 2.4.2 Migration custom (RLS, funções, dados)

`pnpm drizzle-kit generate --custom --name <nome>` cria um arquivo vazio na sequência (CLAUDE.md regra 2; `seeds/fontes/LEIA-ME.md`). Use para:

- Instalar RLS e auditoria (`rls_<tabela>`): ver §2.11.
- Políticas fora dos helpers, funções SQL, gatilhos.
- Restrições que o Drizzle não sabe gerar. Hoje ficam **só no SQL** (o schema TS não as declara):

| Restrição | Por que fora do schema TS | Fonte |
|---|---|---|
| `appointments_sem_sobreposicao` (`EXCLUDE USING gist`) | Drizzle não tem `tstzrange` | `drizzle/0051_rls_consultas.sql:80-84` |
| `consultations_consulta_fk` | Import circular entre arquivos de schema | `drizzle/0064_fk_atendimento_consulta.sql:1-6` |
| `stored_files_paciente_fk` | `platform.ts` não importa `patients` (ciclo) | `drizzle/0072_rls_stored_files_paciente.sql:1-4` |
| `meals_receita_fk` (`ON DELETE SET NULL (recipe_content_id)`) | Drizzle não gera a lista de colunas do `SET NULL` | `drizzle/0082_rls_conteudos.sql:30-33` |
| `foods_busca_idx` (GIN sobre `app_unaccent(lower(nome))`) | Índice sobre função própria | `drizzle/0040_rls_alimentos.sql:5` |

### 2.4.3 Migration de dados

- Em tabela com RLS forçada, o próprio dono só enxerga linhas com contexto. Entre num tenant por vez com `set_config('app.tenant_id', …, true)` e `set_config('app.role', 'worker', true)`, e zere no fim. Exemplo: `drizzle/0072_rls_stored_files_paciente.sql:6-22`.
- Em tabela auditada: o mesmo `set_config` por tenant, ou `DISABLE TRIGGER audit_row_change` só dentro da própria migration (CLAUDE.md regra 8). Exemplo com o gatilho ligado (cada linha alterada vira um "alterar" de ator nulo no `audit_log`): `drizzle/0110_prazo_guarda_bloqueio.sql` (JUR-01), que só aumenta `anonimizar_apos` (`GREATEST`) e é testada com o migrator sem superusuário em `src/db/migrate-owner.test.ts`.
- Linhas sem tenant (TACO em `foods`): o gerador das medidas desliga o `FORCE` só durante os `UPDATE` e religa no fim (`src/modules/alimentos/medidas.ts:33-55`, `drizzle/0042_seed_medidas_ibge.sql`).
- Dados em `tenants` (sem RLS nem auditoria) podem ser alterados direto (ex.: `UPDATE "tenants" SET "agendamento_publico_ativo" = false`, `drizzle/0067_exclusao_e_pagina_publica_desligada.sql:8`).
- Uma migration que pode falhar com dado inesperado deve falhar e deixar o dono decidir, não apagar nada (`drizzle/0072_rls_stored_files_paciente.sql:24-26`).

---

## 2.5 Catálogo de tabelas

São 83 tabelas em `public`: 67 com `tenant_id` sob RLS, 4 com `tenant_id` fora da RLS (`RLS_EXCEPTIONS`) e 12 sem `tenant_id` (Plano 10A: mais 4 sob RLS e `document_verifications` fora dela; Plano 09: `admin_actions`; Plano 11: `ia_tarefas` e `ia_uso` sob RLS e `ia_gasto_plataforma` sem `tenant_id`; Plano 12: `exam_submissions` e `exam_submission_files` sob RLS, com a proteção no [§11.3](11-exames-enviados.md#113-banco); Plano 14A: `ia_autorizacoes` sob RLS; Plano 14B-1: `ia_geracoes_modelos` sob RLS; Plano 15: `ia_nutri_participacoes`, `ia_nutri_mensagens` e `ia_nutri_consentimentos` sob RLS e `ia_nutri_pausa` sem `tenant_id`; Plano 17: `lembretes_rotina` e `lembretes_rotina_envios` sob RLS; Plano 18 (PR 2): `patient_cadastro` sob RLS, §2.5.4; Plano 20: `fin_configuracoes`, `fin_categorias` e `fin_lancamentos` sob RLS, as três `staff_only`; Planos 22 e 23, PR 1 de cada: `exames_catalogo`, `exames_modelos_solicitacao`, `exam_interpretacoes` e `exam_versoes` (0128, [§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22)) e `locais_atendimento` e `aniversario_autorizacoes` (0131) sob RLS; Plano 25: `chat_conversas`, `chat_mensagens`, `chat_leituras`, `chat_configuracoes`, `chat_horarios`, `chat_avisos_nutri` e `recados` sob RLS (0133); Plano 26, PR 2: `equipe_membros` sob RLS, `staff_only`, §2.5.14). Contagem conferida nos `pgTable(` de `src/db/schema/*.ts` (17/11/2026, depois do PR 2 do Plano 18 e do Plano 20; de novo em 24/11/2026 no branch do Plano 26, PR 2, rebaseado sobre o Plano 25: 83 `pgTable(` e 83 tabelas no `pg_class` do banco de dev migrado, 67 com `app_enable_tenant_rls` nas migrations e com `tenant_isolation` no banco).
São 75 tabelas em `public`: 59 com `tenant_id` sob RLS, 4 com `tenant_id` fora da RLS (`RLS_EXCEPTIONS`) e 12 sem `tenant_id` (Plano 10A: mais 4 sob RLS e `document_verifications` fora dela; Plano 09: `admin_actions`; Plano 11: `ia_tarefas` e `ia_uso` sob RLS e `ia_gasto_plataforma` sem `tenant_id`; Plano 12: `exam_submissions` e `exam_submission_files` sob RLS, com a proteção no [§11.3](11-exames-enviados.md#113-banco); Plano 14A: `ia_autorizacoes` sob RLS; Plano 14B-1: `ia_geracoes_modelos` sob RLS; Plano 15: `ia_nutri_participacoes`, `ia_nutri_mensagens` e `ia_nutri_consentimentos` sob RLS e `ia_nutri_pausa` sem `tenant_id`; Plano 17: `lembretes_rotina` e `lembretes_rotina_envios` sob RLS; Plano 18 (PR 2): `patient_cadastro` sob RLS, §2.5.4; Plano 20: `fin_configuracoes`, `fin_categorias` e `fin_lancamentos` sob RLS, as três `staff_only`; Plano 27, PR 1: `questionario_envios`, `recordatorios`, `recordatorio_itens`, `metas_modelos`, `metas_paciente` e `metas_registros` sob RLS, `metas_modelos` `staff_only`, §2.5.13). Contagem conferida nos `pgTable(` de `src/db/schema/*.ts` (23/11/2026, no branch `plano-27-fundacao`).
São 69 tabelas em `public`: 53 com `tenant_id` sob RLS, 4 com `tenant_id` fora da RLS (`RLS_EXCEPTIONS`) e 12 sem `tenant_id` (Plano 10A: mais 4 sob RLS e `document_verifications` fora dela; Plano 09: `admin_actions`; Plano 11: `ia_tarefas` e `ia_uso` sob RLS e `ia_gasto_plataforma` sem `tenant_id`; Plano 12: `exam_submissions` e `exam_submission_files` sob RLS, com a proteção no [§11.3](11-exames-enviados.md#113-banco); Plano 14A: `ia_autorizacoes` sob RLS; Plano 14B-1: `ia_geracoes_modelos` sob RLS; Plano 15: `ia_nutri_participacoes`, `ia_nutri_mensagens` e `ia_nutri_consentimentos` sob RLS e `ia_nutri_pausa` sem `tenant_id`; Plano 17: `lembretes_rotina` e `lembretes_rotina_envios` sob RLS; Plano 18 (PR 2): `patient_cadastro` sob RLS, §2.5.4; Plano 20: `fin_configuracoes`, `fin_categorias` e `fin_lancamentos` sob RLS, as três `staff_only`). Contagem conferida nos `pgTable(` de `src/db/schema/*.ts` (17/11/2026, depois do PR 2 do Plano 18 e do Plano 20).
São 88 tabelas em `public`: 72 com `tenant_id` sob RLS, 4 com `tenant_id` fora da RLS (`RLS_EXCEPTIONS`) e 12 sem `tenant_id` (Plano 10A: mais 4 sob RLS e `document_verifications` fora dela; Plano 09: `admin_actions`; Plano 11: `ia_tarefas` e `ia_uso` sob RLS e `ia_gasto_plataforma` sem `tenant_id`; Plano 12: `exam_submissions` e `exam_submission_files` sob RLS, com a proteção no [§11.3](11-exames-enviados.md#113-banco); Plano 14A: `ia_autorizacoes` sob RLS; Plano 14B-1: `ia_geracoes_modelos` sob RLS; Plano 15: `ia_nutri_participacoes`, `ia_nutri_mensagens` e `ia_nutri_consentimentos` sob RLS e `ia_nutri_pausa` sem `tenant_id`; Plano 17: `lembretes_rotina` e `lembretes_rotina_envios` sob RLS; Plano 18 (PR 2): `patient_cadastro` sob RLS, §2.5.4; Plano 20: `fin_configuracoes`, `fin_categorias` e `fin_lancamentos` sob RLS, as três `staff_only`; Plano 27, PR 1: `questionario_envios`, `recordatorios`, `recordatorio_itens`, `metas_modelos`, `metas_paciente` e `metas_registros` sob RLS, `metas_modelos` `staff_only`, §2.5.14). Contagem conferida nos `pgTable(` de `src/db/schema/*.ts` e no banco migrado (24/11/2026, no branch `plano-27-fundacao` sobre a `main` `c5a4050`: inclui as quatro do Plano 22, as duas do Plano 23 e as sete do Plano 25).
Plano 22 (PR 1): mais `exames_catalogo`, `exames_modelos_solicitacao`, `exam_interpretacoes` e `exam_versoes`, as quatro
sob RLS ([§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22)): **73** tabelas, 57 com `tenant_id` sob RLS (`pgTable(` de `src/db/schema/*.ts`, conferido em
23/11/2026 no branch `plano-22-exames-prescricao`).
Plano 23 (PR 1): mais `locais_atendimento` e `aniversario_autorizacoes`, as duas sob RLS
([§2.12](#212-agenda-2-plano-23-migrations-0130-e-0131)): **75** tabelas, 59 com `tenant_id` sob RLS (`pgTable(` de
`src/db/schema/*.ts`, conferido em 24/11/2026 no branch `plano-23-agenda-2`, `0ba8869e`).

Plano 25 (PR 1, fundação das mensagens; conferido no branch `plano-25-chat-recados` em `fdeefa0`, 23/11/2026): mais sete
tabelas com `tenant_id` sob RLS — `chat_conversas`, `chat_mensagens`, `chat_leituras`, `chat_configuracoes`,
`chat_avisos_nutri`, `chat_horarios` e `recados` ([§2.5.14](#2514-mensagens-e-recados-mensagensts-plano-25)) —, o que dá
**80 tabelas**, 64 com `tenant_id` sob RLS (somadas às 73 do Plano 22 acima, no merge da `main` `123b78e`; as sete conferidas nos `pgTable(` em `fdeefa0`).

Plano 22 (PR 4): mais `prescricao_itens_salvos` e `prescricao_modelos`, as duas sob RLS ([§2.5.14](#2514-itens-salvos-e-modelos-de-prescrição-prescricao-modelosts-plano-22-pr-4)): **84** tabelas, 72 com `tenant_id`, 68 delas sob RLS (contagem dos `pgTable(` de `src/db/schema/*.ts`, conferida no rebase sobre a `main` `a0d85bf1`, 02/12/2026).

Plano 28 (PR 2): mais `site_profissional` e `opinioes`, as duas com `tenant_id` sob RLS ([§2.13](#213-site-profissional-e-opiniões-no-banco-plano-28-pr-2)); a contagem acima não as inclui (some 2 ao total e 2 às sob RLS da `main` do momento).
São 76 tabelas em `public`: 60 com `tenant_id` sob RLS, 4 com `tenant_id` fora da RLS (`RLS_EXCEPTIONS`) e 12 sem `tenant_id` (Plano 19: as 8 da §2.5.12 sob RLS; Plano 20, PR 1: `fin_configuracoes`, `fin_categorias` e `fin_lancamentos` sob RLS e `staff_only`, sem linha na matriz até o fechamento do Plano 20; Plano 10A: mais 4 sob RLS e `document_verifications` fora dela; Plano 09: `admin_actions`; Plano 11: `ia_tarefas` e `ia_uso` sob RLS e `ia_gasto_plataforma` sem `tenant_id`; Plano 12: `exam_submissions` e `exam_submission_files` sob RLS, com a proteção no [§11.3](11-exames-enviados.md#113-banco); Plano 14A: `ia_autorizacoes` sob RLS; Plano 14B-1: `ia_geracoes_modelos` sob RLS; Plano 15: `ia_nutri_participacoes`, `ia_nutri_mensagens` e `ia_nutri_consentimentos` sob RLS e `ia_nutri_pausa` sem `tenant_id`; Plano 17: `lembretes_rotina` e `lembretes_rotina_envios` sob RLS). Contagem conferida nos `pgTable(` de `src/db/schema/*.ts` (17/11/2026, em `a7978a6`).

Legenda da coluna "Proteção":
**T** `tenant_isolation` · **P** `patient_isolation` · **S** `staff_only` · **Pub** comandos liberados ao contexto `publico` · **PE** comandos que a sessão de paciente grava · **A** gatilho de auditoria (entidade) · **X** política própria (ver §2.6.5) · **Rec** comandos liberados à sessão `recepcao` (Plano 26, §2.6.9).

### 2.5.1 Matriz de proteção (tabelas com `tenant_id` sob RLS)

| Tabela | Proteção | Migration da RLS |
|---|---|---|
| `audit_log` | T, P, Pub `insert`, PE `insert`, Rec `insert`, X `paciente_sem_leitura` | 0002, 0007, 0051, 0070, 0085 |
| `stored_files` | T, PE `insert`, X `paciente_arquivos`, `paciente_arquivo_insert` | 0011, 0072, 0080, 0085, 0090 (`paciente_arquivos` sem `documento_base` e `documento_digitalizado`) |
| `patients` | T, P (coluna `id`), Pub `select`/`insert`, PE `update`, Rec `select`/`insert`/`update` (paciente visível; gatilho `patients_da_recepcao`), A `patients`, X `paciente_por_conta`, gatilhos `paciente_colunas` (desde a 0119, também a pausa dos lembretes em `livres`), `patients_ia_quem` (desde a 0109, a ciência e a recusa de IA do Plano 11 congeladas para qualquer sessão do app, RN-128) e `patients_lembretes_do_paciente` (Plano 17: `lembretes_pausados_em` só pela sessão de paciente, pelo worker ou na ida a `bloqueado`) | 0017, 0051, 0070, 0073, 0085, 0099, 0100, 0109, 0119 |
| `patient_tags` | T, S | 0020 |
| `patient_tag_links` | T, P, S, A `etiquetas` | 0020 |
| `consultations` | T, P, A `atendimentos` | 0028 |
| `consultation_notes` | T, P, S, A `notas_privadas` | 0028 |
| `anthropometry` | T, P, A `antropometria` | 0022 |
| `energy_calcs` | T, P, A `gasto_energetico` | 0024 |
| `anamnesis_templates` | T, **S** (desde o Plano 27, QP-D25: modelos de anamnese e de questionário e a configuração do envio automático são da equipe; o paciente recebe as perguntas pela cópia em `questionario_envios.modelo_snapshot`), gatilho `anamnesis_templates_ia_origem` (`app_modelo_ia_origem`, Plano 14B-1: origem IA só pelo `worker`, aprovação uma vez e pela usuária da sessão) | 0026, 0112, 0137 |
| `anamnesis_templates` | T, **S** (desde o Plano 27, QP-D25: modelos de anamnese e de questionário e a configuração do envio automático são da equipe; o paciente recebe as perguntas pela cópia em `questionario_envios.modelo_snapshot`), gatilho `anamnesis_templates_ia_origem` (`app_modelo_ia_origem`, Plano 14B-1: origem IA só pelo `worker`, aprovação uma vez e pela usuária da sessão) | 0026, 0112, 0135 |
| `anamneses` | T, P, A `anamnese` | 0026 |
| `exams` | T, P, A `exames`; UNIQUE (`tenant_id`, `patient_id`, `id`), alvo da FK de `ia_tarefas` | 0030, 0098 |
| `privacy_requests` | T, P, PE `insert`, A `pedidos_titular` | 0033, 0079 |
| `data_exports` | T, P, PE `insert`/`update`, A `exportacoes`, X `paciente_exportacao_titular`, gatilho `paciente_colunas` | 0035, 0079, 0080, 0085 |
| `foods` | T, X `taco_leitura` (também USDA e TBCA, Plano 19; a USDA carregada pela 0160). **Nenhuma política de escrita em `tenant_id` nulo**; dados públicos só pelo molde NO FORCE/FORCE (0042, 0147) | 0040 |
| `food_measures` | T | 0043 |
| `meal_plans` | T, P, A `plano_alimentar`, X `paciente_sem_rascunho`, gatilho `meal_plans_ia_origem` (`app_modelo_ia_origem`, Plano 14B-1); Plano 14B-2: o "Usar como rascunho" grava pelo gatilho de sempre, com `ia_origem_em`; Plano 19: FK `meal_plans_referencia_fk` `SET NULL (referencia_id)` (0156) | 0045, 0112 |
| `meals` | T, P, A `plano_alimentar`, X `paciente_sem_rascunho` | 0045 |
| `meal_items` | T, P, A `plano_alimentar`, X `paciente_sem_rascunho` | 0045 |
| `availability_rules` | T, S, Pub `select`, Rec `select` | 0049, 0051 |
| `availability_blocks` | T, S, Pub `select`, Rec `select` | 0049, 0051 |
| `appointments` | T, P, Pub `select`/`insert`, PE `insert`/`update`, Rec `select`/`insert`/`update` (paciente visível; gatilho `appointments_da_recepcao`), A `agenda` | 0051, 0070 |
| `notifications` | T, P, Pub `select`/`insert`, PE `insert`/`update`, Rec `select`/`insert`/`update` (só os tipos da agenda, paciente visível) (sem auditoria) | 0053, 0070 |
| `public_booking_requests` | T, S, Pub `select`/`insert`/`update` | 0056 |
| `availability_rules` | T, S, Pub `select` | 0049, 0051 |
| `availability_blocks` | T, S, Pub `select` | 0049, 0051 |
| `appointments` | T, P, Pub `select`/`insert`, PE `insert`/`update`, A `agenda`; Plano 23: gatilhos `appointments_regras_pedido` (nascimento e transições do pedido `solicitada`, RN-421, RN-422) e `appointments_link_da_sala` (a sala fixa do local na consulta marcada pelo paciente, AG-D82) | 0051, 0070, 0131 |
| `notifications` | T, P, Pub `select`/`insert`, PE `insert`/`update` (sem auditoria) | 0053, 0070 |
| `public_booking_requests` | T, S, Pub `select`/`insert`/`update`; Plano 23: X `aguardando_fora_do_publico` (RESTRICTIVE `FOR ALL`: o `publico` não vê o pedido aguardando nem grava um aguardando ou resolvido; o aguardando só por `app_pedido_aguardar`) | 0056, 0131 |
| `whatsapp_conexoes` | T, S | 0058 |
| `push_subscriptions` | T, P, PE `insert`/`delete` (sem auditoria) | 0061, 0075 |
| `access_events` | T, P, PE `insert` (sem auditoria) | 0075 |
| `diary_entries` | T, P, PE `insert`, A `diario`, X `paciente_diario_insert` | 0077, 0080 (a `0106` e a `0121` só acrescentam colunas) |
| `contents` | T, X `paciente_conteudo_visivel` | 0082, 0083 |
| `recipes` | T, X `paciente_conteudo_visivel` | 0082, 0083 |
| `recipe_ingredients` | T, X `paciente_conteudo_visivel` | 0082, 0083 |
| `content_audience` | T, P, A `conteudos` | 0082 |
| `content_views` | T, P, PE `insert` (sem auditoria), X `paciente_conteudo_visto` | 0082, 0083 |
| `content_favorites` | T, P, PE `insert`/`delete` (sem auditoria), X `paciente_conteudo_favorito` | 0082, 0083 |
| `signed_documents` | T, P, A `documentos`, X `paciente_so_emitidos`, gatilhos `documento_imutavel` e `documento_versao` | 0090, 0091, 0093, 0105 |
| `signed_document_notes` | T, P, S, A `documentos`, gatilho `notas_imutaveis` | 0090, 0091, 0105 |
| `signed_document_receipts` | T, P, PE `insert`, A `documentos`, X `paciente_recibo_proprio`, `recibo_fora_do_paciente`; `REVOKE UPDATE, DELETE` | 0090, 0092 |
| `document_access_codes` | T, P, PE `insert`/`update` (sem auditoria), X `paciente_codigo_de_assinado`, gatilho `codigo_acesso_regras` | 0090, 0091, 0092 |
| `ia_tarefas` | T, P, S, A `ia`, gatilhos `ia_tarefas_sem_apagar` (DELETE só do `worker` com o paciente anonimizado) e `ia_tarefas_imutavel` (colunas fixas; Plano 14B-2: `carimbo_dados` fixo, salvo a troca do `worker` no portão) | 0099, 0100, 0114 |
| `ia_uso` | T, S (sem `patient_id`, fora da auditoria); `REVOKE DELETE, TRUNCATE` | 0099 |
| `ia_geracoes_modelos` (Plano 14B-1) | T, S (sem `patient_id`, fora da auditoria); `REVOKE DELETE, TRUNCATE`; gatilho `ia_geracoes_modelos_imutavel` (colunas fixas); índice único parcial de um pacote em andamento por tenant | 0112 |
| `ia_autorizacoes` (Plano 14A) | T, P, PE `insert` (sem auditoria, `AUDIT_EXCEPTIONS`), X `paciente_autorizacao_propria` (RESTRICTIVE, só a própria autorização ou retirada, no app com a própria conta ou no link sem conta); `REVOKE UPDATE, DELETE, TRUNCATE`; gatilho `ia_autorizacoes_regras` | 0108 |
| `ia_nutri_participacoes` (Plano 15) | T, P, A `ia_nutri_liberacao` | 0116 |
| `ia_nutri_mensagens` (Plano 15) | T, P, PE `update` (`avaliacao` e `encaminhada_em`; INSERT só pelas funções da 0117), A `ia_nutri`; gatilhos `ia_nutri_mensagens_regras` (colunas por papel; a `nutri` só abre e resolve, e `responde_a` → nulo só pela ação referencial da FK) e `ia_nutri_mensagens_sem_apagar` (DELETE do `worker` só com a mensagem vencida, o titular bloqueado ou anonimizado ou o marcador da revogação; da `nutri` só a pergunta com risco de quem revogou, depois de aberta); FK composta `responde_a` `ON DELETE SET NULL (responde_a)`; índice único parcial de uma pergunta em andamento por paciente | 0115, 0116 |
| `ia_nutri_consentimentos` (Plano 15) | T, P, PE `insert` (sem auditoria, `AUDIT_EXCEPTIONS`), X `paciente_consentimento_proprio` (RESTRICTIVE, só o próprio aceite, canal `app`, com a própria conta); `REVOKE UPDATE, DELETE, TRUNCATE`; gatilho `ia_nutri_consentimentos_regras` (relógio do banco; revogação só com o marcador de `app_ia_nutri_revogar`) | 0116 |
| `lembretes_rotina` (Plano 17) | T, P, PE `update` (só `desligado_pelo_paciente_em`), A `lembretes`; gatilhos `lembretes_rotina_regras` (colunas fixas; o paciente com conta só a própria marca, com o relógio do banco, e o `updated_at` vai ao `now()`; o paciente sem conta nada; a `nutri` nunca a marca e só cria com `criado_por` = a usuária da sessão) e `lembretes_rotina_sem_apagar` (a equipe não apaga o que o paciente desligou, salvo com o titular `bloqueado`) | 0119, 0120, 0129 |
| `lembretes_rotina_envios` (Plano 17) | T, P, S (sem auditoria, `AUDIT_EXCEPTIONS`); gatilhos `lembretes_rotina_envios_do_worker` (INSERT e UPDATE que muda algo só pelo `worker` e pelo contexto vazio; tenant, paciente e lembrete fixos) e `lembretes_rotina_envios_sem_apagar` (DELETE só pelo `worker`, pelo contexto vazio e pela cascata do lembrete, `pg_trigger_depth() > 1`); FK para o lembrete `ON DELETE CASCADE` | 0119, 0129 |
| `patient_cadastro` (Plano 18) | T, P, Rec `select`/`insert`/`update` (Plano 26: paciente visível; gatilho `patient_cadastro_da_recepcao`), A `patients` (como `patients`: o "Alterou" do Histórico, `entidade_id` = id da linha), X `patient_cadastro_paciente_com_conta` (RESTRICTIVE, `FOR ALL`: a sessão de paciente sem login — `semConta` — não lê nem grava nem a própria linha); sem `S`, `Pub` e `PE` (o titular com login só **lê** a própria linha); `REVOKE TRUNCATE`; gatilhos `patient_cadastro_colunas_fixas` (`id`, `tenant_id`, `patient_id` fixos, 42501), `patient_cadastro_sem_apagar` (DELETE só do `worker` com o titular já anonimizado) e `patient_cadastro_titular_ativo` (INSERT/UPDATE recusado com o titular anonimizado, para qualquer papel) | 0125 (tabela na 0124) |
| `fin_configuracoes` (Plano 20) | T, S, Rec `select` com a permissão do Financeiro (sem `patient_id`, sem gatilho; o módulo grava `recordAudit` de `financeiro_configuracoes`); `REVOKE DELETE, TRUNCATE` | 0123 |
| `fin_categorias` (Plano 20) | T, S, Rec `select` com a permissão; gatilho `fin_categorias_fixas` (`tipo` e `chave` fixos; "Consultas" nunca apagada) | 0123 |
| `fin_lancamentos` (Plano 20) | T, P, S, Rec `select`/`insert`/`update` com a permissão e paciente visível ou sem paciente, A `financeiro`; `REVOKE DELETE, TRUNCATE`; gatilho `fin_lancamentos_regras` (contexto vazio e `worker` recusados — o `worker` só no ramo da anonimização —, os outros papéis caem na RLS sem ler `patients`; na sessão `nutri`, autoria e cancelamento pelo banco, colunas fixas, paciente `FOR KEY SHARE`, bloqueado só receber/desfazer/reduzir/cancelar, cancelado e anonimizado imutáveis); índice único parcial de uma cobrança ativa por consulta | 0123 |
| `patient_cadastro` (Plano 18) | T, P, A `patients` (como `patients`: o "Alterou" do Histórico, `entidade_id` = id da linha), X `patient_cadastro_paciente_com_conta` (RESTRICTIVE, `FOR ALL`: a sessão de paciente sem login — `semConta` — não lê nem grava nem a própria linha); sem `S`, `Pub` e `PE` (o titular com login só **lê** a própria linha); `REVOKE TRUNCATE`; gatilhos `patient_cadastro_colunas_fixas` (`id`, `tenant_id`, `patient_id` fixos, 42501), `patient_cadastro_sem_apagar` (DELETE só do `worker` com o titular já anonimizado) e `patient_cadastro_titular_ativo` (INSERT/UPDATE recusado com o titular anonimizado, para qualquer papel) | 0125 (tabela na 0124) |
| `fin_configuracoes` (Plano 20) | T, S (sem `patient_id`, sem gatilho; o módulo grava `recordAudit` de `financeiro_configuracoes`); `REVOKE DELETE, TRUNCATE` | 0123 |
| `fin_categorias` (Plano 20) | T, S; gatilho `fin_categorias_fixas` (`tipo` e `chave` fixos; "Consultas" nunca apagada) | 0123 |
| `fin_lancamentos` (Plano 20) | T, P, S, A `financeiro`; `REVOKE DELETE, TRUNCATE`; gatilho `fin_lancamentos_regras` (contexto vazio e `worker` recusados — o `worker` só no ramo da anonimização —, os outros papéis caem na RLS sem ler `patients`; na sessão `nutri`, autoria e cancelamento pelo banco, colunas fixas, paciente `FOR KEY SHARE`, bloqueado só receber/desfazer/reduzir/cancelar, cancelado e anonimizado imutáveis); índice único parcial de uma cobrança ativa por consulta | 0123 |
| `questionario_envios` (Plano 27) | T, P, PE `update` (só `enviado` → `respondido`, com e sem login), A `questionario`; `REVOKE DELETE, TRUNCATE`; gatilho `questionario_envios_regras` (transições e colunas de cada papel, §2.5.13) | 0137 |
| `nps_envios` (PD-135) | T, P, PE `update` (só o paciente **com conta**: `enviada` → `respondida`/`dispensada`, antes de `expira_em`), A `nps`, RESTRICTIVE `paciente_nps_com_conta`; `REVOKE DELETE, TRUNCATE`; negada à recepção; gatilho `nps_envios_regras` ([§2.z](#2z-pesquisa-de-satisfação-nps-pd-135-migrations-0167-e-0168)) | 0167, 0168 |
| `recordatorios` (Plano 27) | T, P, A `recordatorio`, X `paciente_recordatorio_com_conta` (RESTRICTIVE, `FOR SELECT`: a sessão de paciente sem login não lê, nem a própria linha); `REVOKE DELETE, TRUNCATE`; gatilho `recordatorios_regras` (autoria pelo banco, colunas fixas, `worker` recusado, titular bloqueado ou anonimizado recusado na sessão `nutri`) | 0137 |
| `recordatorio_itens` (Plano 27) | T, P, A `recordatorio_item` (fora do Histórico), X `paciente_recordatorio_com_conta` (como na mãe); DELETE da equipe liberado (a edição apaga os itens que saíram); gatilhos `recordatorio_itens_colunas_fixas` (`id`, `tenant_id`, `patient_id`, `recordatorio_id` fixos), `recordatorio_itens_sem_worker` (o `worker` não grava nem apaga item) e `recordatorio_itens_titular_ativo` (titular bloqueado ou anonimizado: a sessão `nutri` não grava, não altera nem apaga item, como na mãe) | 0137 |
| `metas_modelos` (Plano 27) | T, S (sem `patient_id`, sem gatilho: biblioteca do consultório) | 0137 |
| `metas_paciente` (Plano 27) | T, P, A `metas`; `REVOKE DELETE, TRUNCATE`; gatilho `metas_paciente_regras` (sem ramo de paciente, QP-D34: o paciente só lê; `worker` recusado; meta terminada não muda; titular bloqueado só encerra) | 0137 |
| `metas_registros` (Plano 27) | T, P, PE `insert`/`update` (só o paciente com login; só `cumprida` muda), A `metas_registro`, X `paciente_meta_registro_com_conta` (RESTRICTIVE, `FOR ALL`: o paciente sem login não lê nem grava); `REVOKE DELETE, TRUNCATE`; gatilho `metas_registros_regras` (hoje ou ontem no fuso do tenant; equipe e `worker` recusados) | 0137 |
| `exames_catalogo` (Plano 22) | T, S (sem `patient_id`, fora da auditoria); nada em `Pub` nem `PE` (RN-370) | 0128 (tabela na 0127) |
| `exames_modelos_solicitacao` (Plano 22) | T, S (sem `patient_id`, fora da auditoria) | 0128 (tabela na 0127) |
| `exam_interpretacoes` (Plano 22) | T, P, S, A `exames_nota`; `REVOKE UPDATE, DELETE, TRUNCATE` (só de inclusão, EP-D41); gatilho `exam_interpretacoes_regras` (BEFORE INSERT: contexto vazio e `worker` recusados; autor e hora da sessão `nutri` pelo banco; titular bloqueado ou anonimizado recusado); FK tripla para `exams` `ON DELETE CASCADE` | 0128 (tabela na 0127) |
| `exam_versoes` (Plano 22) | T, P, S, A `exames_versoes`; `REVOKE UPDATE, DELETE, TRUNCATE`; gatilho `exam_versoes_regras` (a mesma ordem); FK tripla para `exams` `ON DELETE CASCADE` | 0128 (tabela na 0127) |
| `prescricao_itens_salvos` (Plano 22, PR 4) | T, S (sem `patient_id`, fora da auditoria); nada em `Pub` nem `PE` (RN-393) | 0135 (tabela na 0134) |
| `prescricao_modelos` (Plano 22, PR 4) | T, S (sem `patient_id`, fora da auditoria) (RN-394) | 0135 (tabela na 0134) |
| `chat_conversas` (Plano 25) | T, P, A `chat_conversa` (fora da tela), X `paciente_com_conta` (RESTRICTIVE, `FOR ALL`: nega a sessão de paciente sem login); `REVOKE DELETE, TRUNCATE`; gatilho `chat_conversas_regras` (só a `nutri` cria, libera e pausa, em nome da usuária, com titular ativo e o carimbo de `tenants`; liberação imutável) | `0133_rls_mensagens` (tabela na `0132_mensagens`) |
| `chat_mensagens` (Plano 25) | T, P, PE `insert`, A `chat`, X `paciente_chat_envio` (RESTRICTIVE `FOR INSERT`) e `paciente_com_conta`; `REVOKE UPDATE, DELETE, TRUNCATE` com `GRANT UPDATE (anexo_status, anexo_path, anexo_original_path, updated_at)`; gatilho `chat_mensagens_regras` (relógio, autor, carimbo, conversa liberada, caminhos e transições do anexo) | `0133_rls_mensagens` (tabela na `0132_mensagens`) |
| `chat_leituras` (Plano 25) | T, P, PE `insert`/`update` (sem auditoria, `AUDIT_EXCEPTIONS`), X `paciente_leitura_propria_insert`/`_update` (só o lado `paciente`) e `paciente_com_conta`; `REVOKE DELETE, TRUNCATE`; gatilho `chat_leituras_regras` (cada lado só o próprio marcador; só avança, até o relógio do banco) | `0133_rls_mensagens` (tabela na `0132_mensagens`) |
| `chat_configuracoes` (Plano 25) | T, X `paciente_com_conta` (sem `patient_id`: a sessão de paciente com conta lê `horario_ativo`; escrita só da equipe, `paciente_sem_*`) | `0133_rls_mensagens` (tabela na `0132_mensagens`) |
| `chat_horarios` (Plano 25) | T, X `paciente_com_conta` (como `chat_configuracoes`); `EXCLUDE chat_horarios_sem_sobreposicao` | `0133_rls_mensagens` (tabela na `0132_mensagens`) |
| `chat_avisos_nutri` (Plano 25, CH-D70) | T, S (sem `patient_id`, sem gatilho); `REVOKE DELETE, TRUNCATE`; a sessão de paciente só chega à linha por `app_chat_aviso_nutri_devido` | `0133_rls_mensagens` (tabela na `0132_mensagens`) |
| `recados` (Plano 25) | T, S (sem `patient_id`, sem gatilho: cada cópia em `chat_mensagens` é auditada); `REVOKE UPDATE, DELETE, TRUNCATE`; gatilho `recados_regras` (só a `nutri`, com carimbo, autoria e relógio) | `0133_rls_mensagens` (tabela na `0132_mensagens`) |
| `locais_atendimento` (Plano 23) | T, S (sem `patient_id`, fora da auditoria; AG-D4: o `link_sala` nunca chega ao paciente nem ao público); sem `Pub`: o `publico` e o paciente leem só pelas projeções `app_locais_para_agendamento` e `app_local_da_consulta` (`SECURITY DEFINER`, §2.12.5) | 0131 (tabela na 0130) |
| `aniversario_autorizacoes` (Plano 23) | T, P, PE `insert` (sem auditoria, `AUDIT_EXCEPTIONS`: prova só de inclusão, como `consents` e `ia_autorizacoes`), X `paciente_aniversario_proprio` (RESTRICTIVE `FOR INSERT`: origem `app` com a própria conta; origem `link` só `retirou`, sem autor e sem conta); `REVOKE UPDATE, DELETE, TRUNCATE`; gatilho `aniversario_autorizacoes_regras` (relógio do banco; a `nutri` só a origem `nutri` em nome da própria usuária; o `worker` não insere; `autorizou` só de titular ativo e não anonimizado); anonimização só por `app_anonimizar_autorizacoes_aniversario` | 0131 (tabela na 0130) |
| `questionario_envios` (Plano 27) | T, P, PE `update` (só `enviado` → `respondido`, com e sem login), A `questionario`; `REVOKE DELETE, TRUNCATE`; gatilho `questionario_envios_regras` (transições e colunas de cada papel, §2.5.14) | 0135 |
| `recordatorios` (Plano 27) | T, P, A `recordatorio`, X `paciente_recordatorio_com_conta` (RESTRICTIVE, `FOR SELECT`: a sessão de paciente sem login não lê, nem a própria linha); `REVOKE DELETE, TRUNCATE`; gatilho `recordatorios_regras` (autoria pelo banco, colunas fixas, `worker` recusado, titular bloqueado ou anonimizado recusado na sessão `nutri`) | 0135 |
| `recordatorio_itens` (Plano 27) | T, P, A `recordatorio_item` (fora do Histórico), X `paciente_recordatorio_com_conta` (como na mãe); DELETE da equipe liberado (a edição apaga os itens que saíram); gatilhos `recordatorio_itens_colunas_fixas` (`id`, `tenant_id`, `patient_id`, `recordatorio_id` fixos), `recordatorio_itens_sem_worker` (o `worker` não grava nem apaga item) e `recordatorio_itens_titular_ativo` (titular bloqueado ou anonimizado: a sessão `nutri` não grava, não altera nem apaga item, como na mãe) | 0135 |
| `metas_modelos` (Plano 27) | T, S (sem `patient_id`, sem gatilho: biblioteca do consultório) | 0135 |
| `metas_paciente` (Plano 27) | T, P, A `metas`; `REVOKE DELETE, TRUNCATE`; gatilho `metas_paciente_regras` (sem ramo de paciente, QP-D34: o paciente só lê; `worker` recusado; meta terminada não muda; titular bloqueado só encerra) | 0135 |
| `metas_registros` (Plano 27) | T, P, PE `insert`/`update` (só o paciente com login; só `cumprida` muda), A `metas_registro`, X `paciente_meta_registro_com_conta` (RESTRICTIVE, `FOR ALL`: o paciente sem login não lê nem grava); `REVOKE DELETE, TRUNCATE`; gatilho `metas_registros_regras` (hoje ou ontem no fuso do tenant; equipe e `worker` recusados) | 0135 |
| `anthropometry_files` (Plano 21) | T, P, S, A `antropometria_arquivos`; `REVOKE TRUNCATE` (sem `REVOKE UPDATE`: o UPDATE sem efeito do teste de isolamento passa); gatilhos `anthropometry_files_regras` (BEFORE INSERT: só a sessão `nutri` grava; autoria, `created_at` e concordância pelo banco; titular bloqueado ou anonimizado → 42501; o arquivo apontado é do mesmo tenant, paciente e tipo), `anthropometry_files_imutavel` (qualquer mudança → 42501) e `anthropometry_files_sem_apagar` (a `nutri` com o paciente ativo ou arquivado; o `worker` com o titular vencido ou anonimizado) | 0125 (tabela na 0124) |
| `anthropometry_versoes` (Plano 21) | T, P, S, A `antropometria_versoes`; `REVOKE UPDATE, DELETE, TRUNCATE` (saem só pela cascata da avaliação; o único UPDATE é o de `app_anonimizar_avaliacoes`); gatilho `anthropometry_versoes_regras` (BEFORE INSERT: `alterado_por` e `alterado_em` pelo banco; na sessão `nutri` do próprio tenant, titular bloqueado ou anonimizado → 42501) | 0125 (tabela na 0124) |
| `referencias_nutrientes` (Plano 19) | T, S (sem `patient_id`, fora da auditoria) | 0148 |
| `refeicoes_modelo` (Plano 19) | T, S (sem `patient_id`, fora da auditoria) | 0149 |
| `refeicoes_modelo_itens` (Plano 19) | T, S (sem `patient_id`, fora da auditoria); `food_id` `RESTRICT` | 0150 |
| `listas_substituicao` (Plano 19) | T, S (sem `patient_id`, fora da auditoria) | 0151 |
| `listas_substituicao_grupos` (Plano 19) | T, S (sem `patient_id`, fora da auditoria) | 0152 |
| `listas_substituicao_itens` (Plano 19) | T, S (sem `patient_id`, fora da auditoria); `food_id` `RESTRICT` | 0153 |
| `plano_listas_substituicao` (Plano 19) | T, P, A `plano_alimentar`, X `paciente_sem_rascunho` (sem escrita do paciente) | 0154 |
| `plano_conteudos` (Plano 19) | T, P, A `plano_alimentar`, X `paciente_sem_rascunho` (sem escrita do paciente); FK `plano_conteudos_conteudo_fk` `SET NULL (content_id)` (0156) | 0155, 0156 |

Toda tabela da matriz tem também `publico_negado` (ou `publico_sem_<cmd>` nos comandos não liberados) e `paciente_sem_<cmd>` nos comandos de escrita não liberados (§2.6.4).

Plano 22 (0128): `exams` ganha a política RESTRICTIVE `paciente_exame_liberado` (`FOR SELECT`): na sessão de paciente, só o
exame com `mostrar_no_app_em` preenchido ([§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22)).

Desde o Plano 26 (PR 2, `0139`), toda tabela da matriz tem também `recepcao_negada` ou, nas de `RECEPCAO_LIBERADO`, as `recepcao_sem_<cmd>` dos comandos não liberados, com as condições `recepcao_cond_*` e os gatilhos de colunas da recepção ([§2.6.9](#269-sessão-da-recepção-plano-26-pr-2)). A tabela nova do plano:

| Tabela | Proteção | Migration da RLS |
|---|---|---|
| `equipe_membros` (Plano 26) | T, S, Rec `select` com `recepcao_cond_propria_linha` (sem `patient_id`, fora da auditoria por gatilho: o módulo grava `recordAudit` da entidade `equipe`); `REVOKE DELETE, TRUNCATE`; gatilho `equipe_membros_regras` | 0133 (tabela na 0132) |
| `site_profissional` (Plano 28) | T, S, Pub `select` (`app_allow_publico`) com a RESTRICTIVE `site_so_publicado_ao_publico` (`FOR SELECT`: o `publico` só vê a linha com `publicado_em`; o nome **não** começa com `publico`, SP-D50), Rec `recepcao_negada`; sem `patient_id`, fora da auditoria por gatilho (RN-599); gatilho `site_profissional_sem_apagar_com_foto`; `REVOKE TRUNCATE` | 0144 |
| `opinioes` (Plano 28) | T, P, A `opinioes`, PE `insert`/`update`/`delete`, X `paciente_opiniao_com_conta` (RESTRICTIVE `FOR ALL`: a sessão de paciente sem conta não lê nem grava), `publico_negado` (o `publico` só lê pelas funções de projeção), Rec `recepcao_negada`; gatilhos `opinioes_regras`, `opinioes_eventos` e `opinioes_sem_apagar`; `REVOKE TRUNCATE` | 0144 |

### 2.5.2 Convenção das chaves: FK composta pelo tenant

Toda tabela filha liga-se à mãe por FK **composta** que inclui `tenant_id` (Plano 03, decisão "Vínculo das tabelas filhas"). A mãe expõe um `UNIQUE (tenant_id, id)` (ex.: `patients_tenant_id_unique`, `drizzle/0016_pacientes.sql:21`). Efeito: o banco recusa uma linha do tenant A apontando para paciente do tenant B, e a FK vale mesmo sem passar pela RLS. Quando a filha também guarda `patient_id`, a FK para a mãe intermediária usa a tripla `(tenant_id, patient_id, id)`, para que uma nota nunca aponte para o atendimento de outro paciente (`consultation_notes_atendimento_fk`, `drizzle/0027_atendimentos.sql:27`).

Paciente nunca é apagado (arquiva, bloqueia, anonimiza): as FKs para `patients` são `NO ACTION` (Plano 03, mesma decisão).

```mermaid
erDiagram
  tenants ||--o{ patients : "tenant_id"
  patients ||--o{ consultations : "(tenant_id, patient_id)"
  consultations ||--o| consultation_notes : "(tenant_id, patient_id, consultation_id) CASCADE"
  consultations ||--o{ anthropometry : "(tenant_id, patient_id, consultation_id)"
  appointments ||--o| consultations : "(tenant_id, patient_id, appointment_id)"
  patients ||--o{ appointments : "(tenant_id, patient_id)"
  appointments ||--o{ notifications : "(tenant_id, patient_id, appointment_id)"
  patients ||--o{ meal_plans : "(tenant_id, patient_id)"
  meal_plans ||--o{ meals : "(tenant_id, plan_id, patient_id) CASCADE"
  meals ||--o{ meal_items : "(tenant_id, plan_id, meal_id) CASCADE"
  contents ||--o| recipes : "(tenant_id, content_id) CASCADE"
  recipes ||--o{ recipe_ingredients : "(tenant_id, content_id) CASCADE"
  contents ||--o{ content_audience : "(tenant_id, content_id) CASCADE"
  patient_tags ||--o{ content_audience : "(tenant_id, tag_id) CASCADE"
  contents ||--o{ meals : "recipe_content_id SET NULL"
  stored_files ||--o{ exams : "caminho SET NULL"
```

### 2.5.3 Plataforma e autenticação (`platform.ts`, `auth.ts`, `access.ts`)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `tenants` | `slug`, `nome_exibicao`, `status` (`ativa`/`suspensa`), `fuso` (padrão `America/Sao_Paulo`), `crn`, `logo_path`, `cor_primaria`, `wa_cota_mensal` (500), `antecedencia_min_h` (12), `cancelamento_min_h` (24), `endereco_consultorio`, `link_online_padrao`, `agendamento_publico_ativo` (padrão `false` desde a 0067), `mostrar_perc_gordura_paciente`, `armazenamento_bytes`, `dpa_aceito_em`, `dpa_versao`, `taxa_faltas_base`, `go_live_em`; Plano 10A: `nome_profissional`, `contato_email`, `contato_telefone_e164`, `fitoterapia_registro`, `fitoterapia_declarada_em`, `fitoterapia_termo_versao`, `documentos_liberados` (padrão `false`); Plano 11: `ia_liberada` (padrão `false`), `ia_ativada_em`, `ia_aditivo_versao`, `ia_cota_mensal_usd` (`numeric(7,2)`, padrão 15), `ia_aviso_mes` | `slug` UNIQUE e regex `^[a-z0-9-]{3,40}$`; CHECKs de faixa (0–72 h, cota ≥ 0, bytes ≥ 0, cor `#rrggbb`, taxa 0–100); Plano 10A: nome profissional 5–120, registro da Fitoterapia 1–60, registro/data/termo juntos ou nulos; Plano 11: `tenants_ia_cota_valida` (0–1000) e o gatilho `tenants_interruptores_da_admin` — `ia_liberada`, `ia_cota_mensal_usd` e `documentos_liberados` só mudam **fora** de `withTenant` (com `app.role` definido, 42501); `tenants` não tem RLS, então sem o gatilho qualquer contexto poderia ligá-los | 0001, 0008, 0067, 0086, 0089, 0098, 0100 |
| `audit_log` | `tenant_id`, `actor_user_id`, `acao`, `entidade`, `entidade_id`, `patient_id`, `ip`, `criado_em` | CHECK `acao` em (`ler`,`criar`,`alterar`,`excluir`,`exportar`,`bloquear`,`anonimizar`); índices (`tenant_id`,`entidade`,`entidade_id`,`criado_em`) e (`tenant_id`,`patient_id`,`criado_em`) | 0001, 0006 |
| `system_heartbeat` | `name` (PK), `beat_at` | Batimento do worker lido pelo `/api/health` | 0001; `src/worker/heartbeat.ts` |
| `stored_files` | `tenant_id`, `patient_id` (nulo = arquivo do consultório), `tipo`, `caminho`, `bytes`, `mime`, `criado_por` | `caminho` UNIQUE; `bytes > 0`; `tipo` em (`logo`,`capa`,`exame`,`plano_pdf`,`diario_foto`,`diario_foto_original`,`orientacao_pdf`,`exportacao`,`documento_base`,`documento_assinado`,`documento_digitalizado`; os três últimos desde a 0089; `exame_original` e `exame_pagina` do Plano 12; `ia_autorizacao_termo` desde a 0107, o termo em papel da autorização de IA; `avaliacao_foto` e `avaliacao_anexo` desde a 0124, as fotos e os anexos da avaliação física, Plano 21; `avaliacao_laudo` desde a 0158, o relatório da balança pendente e o laudo do equipamento, Plano 21B); CHECK `stored_files_dono` (`logo`/`capa`/`orientacao_pdf` ⇔ `patient_id` nulo); FK (`tenant_id`,`patient_id`) → `patients` | 0010, 0071, 0072 |
| `backup_runs` | `tipo` (`banco`/`arquivos`), `ok`, `bytes`, `detalhe`, `iniciado_em`, `concluido_em` | índice (`tipo`,`concluido_em`) | 0013 |
| `admin_actions` (Plano 09) | `admin_user_id` (nulo na CLI), `acao` (`reiniciar_2fa`, `codigo_2fa_recusado`; Plano 11: `liberar_ia`, `bloquear_ia`, `ajustar_cota_ia`), `alvo_user_id`, `alvo_papel`, `alvo_tenant_id` (Plano 11), `origem` (`admin`/`cli`), `criado_em` | Só inclusão para a aplicação (`REVOKE UPDATE, DELETE, TRUNCATE`, 0096); CHECK `admin_actions_alvo_coerente` (0098): o 2FA exige usuário-alvo, as ações de IA exigem `alvo_tenant_id` e usuário e papel nulos, `codigo_2fa_recusado` fica sem alvo. Escrita por `plataforma/reiniciar-2fa.ts`, `contas.ts` (`definirIaLiberada`) e `metricas.ts` (`ajustarCotaIa`); o valor da cota vai só para o log | 0095–0098 |
| `user` | `name`, `email` (citext), `email_verified`, `two_factor_enabled`, `app_role` (`admin`/`nutri`/`paciente`/`recepcao`), `tenant_id` (nutri e recepção), `tema` (`sistema`/`claro`/`escuro`), `guia` (jsonb), `ultimo_acesso_em` (Plano 26: gravado no login da conta `recepcao`, o "Último acesso" da Equipe; RN-516, RE-D43) | `email` UNIQUE; FK `tenant_id` → `tenants`; Plano 26: CHECK `user_recepcao_com_tenant` (`app_role <> 'recepcao' or tenant_id is not null`) | 0003, 0004, 0088, 0132 |
| `session`, `account`, `verification`, `two_factor`, `rate_limit` | Tabelas do Better Auth | FKs `user_id` → `user` `ON DELETE CASCADE` | 0003, 0004 |
| `invites` | `user_id` (nutri e recepção), `tenant_id` e `patient_id` (paciente; o `tenant_id` também no convite da recepção), `tipo` (`nutri`/`paciente`/`recepcao`, Plano 26), `token_hash`, `expira_em`, `usado_em` | `token_hash` UNIQUE; CHECK `invites_alvo` (desde a 0132, o convite `recepcao` exige `user_id` e `tenant_id`, sem paciente); um pendente por usuário e por paciente (índices únicos parciais); FK (`tenant_id`,`patient_id`) → `patients` `CASCADE` | 0008, 0018, 0132 |
| `consents` | `user_id` (nulo no aceite da página pública), `tenant_id`, `patient_id`, `termo_versao` (desde o Plano 11 também `ia-aditivo-<versão>`, o aditivo de IA da nutricionista, com o `tenant_id` do consultório; desde o Plano 26, `sigilo-equipe-<versão>`, o termo de confidencialidade da recepção, com a conta dela e o `tenant_id`), `aceito_em`, `ip` | CHECK `consents_titular` (conta ou paciente); `UNIQUE NULLS NOT DISTINCT (user_id, termo_versao, tenant_id, patient_id)`; FK (`tenant_id`,`patient_id`) → `patients` | 0009, 0018, 0055 |

Decisões: tabelas do Better Auth no lugar de `users` (Plano 01, "Desvios conscientes"); `tema`/`guia` como colunas de `user` (Plano 08, D17); aceite por vínculo em `consents` (Plano 03, "Prova do aceite por vínculo"; Plano 05, D13).

### 2.5.4 Prontuário (`pacientes.ts`)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `patients` | `user_id` (nulo até aceitar o convite), `nome`, `data_nascimento`, `sexo` (`F`/`M`), `telefone_e164`, `email` (citext), `origem` (`nutri`/`agendamento_publico`), `whatsapp_optin_em`, `whatsapp_optin_origem`, `whatsapp_optout_em`, `status` (`ativo`/`arquivado`/`bloqueado`), `bloqueado_em`, `anonimizar_apos`, `anonimizado_em`; Plano 11: `ia_recusada_em`, `ia_aviso_versao`, `ia_aviso_em`, `ia_aviso_canal` (`email`/`em_maos`/`portal`), `ia_aviso_enviado_em` (CHECKs `patients_ia_aviso_junto`, `_canal_valido`, `_versao_tamanho`, 0098; congeladas desde a 0109, Plano 14A: nenhuma sessão do app as grava); Plano 16: `peso_oculto_no_app_em`; Plano 17: `lembretes_pausados_em` ("Pausar todos os lembretes", §2.5.11) | UNIQUE (`tenant_id`,`email`) e (`tenant_id`,`id`); índice único parcial (`tenant_id`,`user_id`); CHECK telefone E.164; nascimento e sexo obrigatórios salvo página pública ou anonimizado; FK `user_id` → `user` `SET NULL` | 0016, 0071, 0106, 0118 |
| `patient_tags` | `nome` (citext, 1–40) | UNIQUE (`tenant_id`,`nome`) e (`tenant_id`,`id`) | 0019 |
| `patient_tag_links` | `patient_id`, `tag_id` | UNIQUE (`patient_id`,`tag_id`); FK etiqueta `CASCADE` | 0019 |
| `consultations` | `patient_id`, `data`, `orientacoes_paciente` (≤ 5000), `appointment_id` | UNIQUE (`tenant_id`,`patient_id`,`id`); índice único parcial por `appointment_id` (um atendimento por consulta) | 0027, 0063, 0064 |
| `consultation_notes` | `consultation_id` (UNIQUE), `texto` (1–20000) | FK tripla → `consultations` `CASCADE` | 0027 |
| `anthropometry` | `data`, `peso_kg`, `altura_cm`, `imc` (GENERATED STORED), `circunferencias`, `dobras_mm`, `protocolo`, `densidade`, `perc_gordura`, `consultation_id`; Plano 21 (§2.5.12): `metodo_composicao`, `fase`, `idade_gestacional_dias`, `peso_pre_gestacional_kg`, `diametros_cm`, `bioimpedancia`, `weltman_cm` (jsonb, padrão `{}`), `altura_joelho_cm`, `altura_estimada`, `peso_estimado` (padrão `false`), `observacao`, `versao_formulas` (padrão 1) | peso 1–400, altura 30–250; `protocolo` em (`jp3`,`jp7`,`guedes3`,`durnin4`,`faulkner4`,`petroski4`,`nenhum`) desde a 0124; UNIQUE `anthropometry_tenant_paciente_id_unique` (`tenant_id`,`patient_id`,`id`), alvo das FKs das tabelas da avaliação; os 19 CHECKs novos do Plano 21 aceitam a linha anterior a ele (método e fase nulos, jsonb vazios, defaults; *expand*, CS-335; `src/db/schema/pacientes.ts`, bloco de `anthropometry`) | 0021, 0027, 0124 |
| `energy_calcs` | `formula` (desde o Plano 21 PR 3, as 11 do CHECK `energy_calcs_formula_valida`; ver §2.5.15),  `peso_kg`, `altura_cm`, `idade` (≥ 18), `sexo`, `fator_atividade` (1,00–2,50), `tmb`, `get` | — | 0023 |
| `anamnesis_templates` | `nome` (1–80), `schema` (jsonb), `padrao`, `arquivado_em`; Plano 14B-1: `ia_geracao_id` (origem IA), `aprovado_em`, `aprovado_por`; Plano 27: `finalidade` (`anamnese`/`questionario`, **default permanente** `'anamnese'`: a imagem anterior grava sem a coluna e continua criando modelo de anamnese), `envio_auto` (`primeira`/`todas`) e `envio_auto_dias` (1–7) | UNIQUE (`tenant_id`,`id`); um `padrao` por tenant **e finalidade** (`anamnesis_templates_padrao_idx` refeito em (`tenant_id`,`finalidade`) `WHERE padrao` na `0136`; o `ON CONFLICT DO NOTHING` sem alvo de `garantirModeloPadrao` continua valendo); FK (`tenant_id`,`ia_geracao_id`) → `ia_geracoes_modelos` (na `0112`); CHECKs `anamnesis_templates_aprovacao_coerente` e `_padrao_aprovado` (o padrão nunca é sugestão sem aprovação); Plano 27: `_finalidade_valida`, `_envio_auto_valido`, `_envio_auto_dias_faixa`, `_envio_auto_coerente` (envio e dias juntos, só em questionário não arquivado) e `_questionario_sem_ia` (questionário nunca vem da IA); índice único parcial `anamnesis_templates_envio_auto_idx` (`tenant_id`) `WHERE envio_auto IS NOT NULL` (um modelo com envio automático por consultório) | 0025, 0111, 0136 |
| `anamneses` | `template_id`, `template_snapshot`, `respostas`, `data` | FK (`tenant_id`,`template_id`) → modelos; Plano 27: UNIQUE `anamneses_tenant_paciente_id_unique` (`tenant_id`,`patient_id`,`id`), alvo da FK da cópia das respostas (`questionario_envios_anamnese_fk`) | 0025, 0136 |
| `anamnesis_templates` | `nome` (1–80), `schema` (jsonb), `padrao`, `arquivado_em`; Plano 14B-1: `ia_geracao_id` (origem IA), `aprovado_em`, `aprovado_por`; Plano 27: `finalidade` (`anamnese`/`questionario`, **default permanente** `'anamnese'`: a imagem anterior grava sem a coluna e continua criando modelo de anamnese), `envio_auto` (`primeira`/`todas`) e `envio_auto_dias` (1–7) | UNIQUE (`tenant_id`,`id`); um `padrao` por tenant **e finalidade** (`anamnesis_templates_padrao_idx` refeito em (`tenant_id`,`finalidade`) `WHERE padrao` na `0134`; o `ON CONFLICT DO NOTHING` sem alvo de `garantirModeloPadrao` continua valendo); FK (`tenant_id`,`ia_geracao_id`) → `ia_geracoes_modelos` (na `0112`); CHECKs `anamnesis_templates_aprovacao_coerente` e `_padrao_aprovado` (o padrão nunca é sugestão sem aprovação); Plano 27: `_finalidade_valida`, `_envio_auto_valido`, `_envio_auto_dias_faixa`, `_envio_auto_coerente` (envio e dias juntos, só em questionário não arquivado) e `_questionario_sem_ia` (questionário nunca vem da IA); índice único parcial `anamnesis_templates_envio_auto_idx` (`tenant_id`) `WHERE envio_auto IS NOT NULL` (um modelo com envio automático por consultório) | 0025, 0111, 0134 |
| `anamneses` | `template_id`, `template_snapshot`, `respostas`, `data` | FK (`tenant_id`,`template_id`) → modelos; Plano 27: UNIQUE `anamneses_tenant_paciente_id_unique` (`tenant_id`,`patient_id`,`id`), alvo da FK da cópia das respostas (`questionario_envios_anamnese_fk`) | 0025, 0134 |
| `exams` | `data`, `titulo` (1–120), `arquivo_path`, `valores` (jsonb; desde o Plano 11 cada linha pode ter `iaTarefaId`, a origem da sugestão da IA) | `arquivo_path` do próprio tenant; FK → `stored_files.caminho` `SET NULL`; UNIQUE `exams_tenant_paciente_id_unique` (0098) | 0029, 0031, 0098 |
| `privacy_requests` | `tipo` (`exportacao`/`exclusao`), `status` (`aberto`/`concluido`), `prazo`, `concluido_em` | um `aberto` por (`tenant_id`,`patient_id`,`tipo`) | 0032, 0078 |
| `data_exports` | `status` (`pendente`/`pronta`/`falhou`/`expirada`), `arquivo_path`, `expira_em`, `solicitado_por` (sem FK desde a 0037), `escopo` (`equipe`/`titular`) | caminho em `<tenant>/exportacao/`; FK → `stored_files.caminho` `SET NULL` | 0034, 0036, 0037, 0071 |
| `patient_cadastro` (Plano 18, D1) | `patient_id`, `cpf` (só os 11 dígitos), `nome_social`, `identidade_genero`, `estado_civil`, `escolaridade`, `ocupacao`, `nacionalidade`, `naturalidade`, `telefone_fixo_e164`, `cep` (8 dígitos), `logradouro`, `numero`, `complemento`, `bairro`, `cidade`, `uf`, `observacao`, `created_at`, `updated_at` | UNIQUE `patient_cadastro_paciente_unique` (`tenant_id`,`patient_id`: uma linha por paciente, alvo do *upsert*); índice único parcial `patient_cadastro_cpf_unico` (`tenant_id`,`cpf`) `WHERE cpf IS NOT NULL` (a última defesa: a repetição é conferida antes, sob trava, [§4.2.11](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)); um CHECK por coluna (regex do CPF, do CEP e do E.164, tamanhos, listas fechadas de identidade, estado civil, escolaridade e UF) — `validarCadastro` confere as mesmas regras antes de gravar, porque o 23514 levaria a linha inteira ao log do Postgres; FK (`tenant_id`,`patient_id`) → `patients` `NO ACTION` | 0124, 0125 |

Notas privadas e etiquetas são tabelas próprias com `staff_only`, porque uma coluna em `consultations` não teria como ser escondida da sessão de paciente (Plano 03, decisão "Notas privadas e etiquetas").

`patient_cadastro` (Plano 18, D1) é a tabela filha do cadastro complementar (Res. CFN 594/2017): nome, nascimento, sexo,
e-mail e celular continuam em `patients`. Ficou fora de `patients` porque `patients` tem `select` liberado ao contexto
`publico` e é lida pela sessão de paciente sem login (convite, link da consulta, WhatsApp, contexto da IA Nutri); a RLS
não esconde coluna (§2.6.3), então CPF, endereço e observação só ficam longe desses caminhos numa tabela própria, com a
política `patient_cadastro_paciente_com_conta`. A linha nasce no primeiro "Salvar" com algum campo preenchido, na mesma
transação de `patients`; esvaziar tudo grava nulo (o DELETE é só da anonimização). Sem `staff_only`: é dado do titular
(D3), que o paciente com login lê.

### 2.5.5 Alimentos e plano alimentar (`alimentos.ts`, `plano-alimentar.ts`)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `foods` | `tenant_id` (**nulo = tabela pública**), `taco_id`, `nome` (2–120), `grupo`, `kcal`, `proteina_g`, `carboidrato_g`, `lipidio_g`, `fibra_g`, `micros`, `medidas_caseiras`, `origem_food_id` (sem FK); Plano 19: `fonte` (`DEFAULT 'propria'` permanente), `fonte_ref`, `nome_original` | `taco_id` UNIQUE; Plano 19: UNIQUE `foods_fonte_ref_unique (fonte, fonte_ref)`, CHECK `foods_origem_valida` refeito (`tenant_id` nulo ⇔ `fonte <> 'propria'`; `fonte_ref` nulo ⇔ `propria`; `taco_id` ⇔ `taco`), `foods_fonte_valida`, `foods_fonte_ref_tamanho`, `foods_nome_original_valido`, `foods_valores_faixa` com kcal até 1000; índice `foods_grupo_idx`; alimento próprio completo | 0038, 0040, 0147 |
| `food_measures` | `food_id`, `nome`, `plural`, `gramas` (0,1–5000) | UNIQUE (`tenant_id`,`food_id`,`nome`); FK `food_id` `CASCADE` | 0041 |
| `meal_plans` | `patient_id` (nulo = modelo), `is_template`, `titulo`, `meta_kcal`, `energy_calc_id` (sem FK), `status` (`rascunho`/`publicado`/`arquivado`), `versao`, `revisao`, `ultimo_envio`, `publicado_em`, `origem_plan_id`, `mostrar_calorias`, `orientacoes`, `pdf_path`, `pdf_status`, `pdf_pedido_em`; Plano 14B-1: `ia_geracao_id` (origem IA, só em modelo), `aprovado_em`, `aprovado_por`; Plano 14B-2: `ia_origem_em` (o plano do paciente nasceu do rascunho da IA: marca no editor e selo no PDF e no app; "Editar" copia); Plano 19: `modo`, `referencia_id`, `nutrientes_exibidos` (`text[]`), `referencia_congelada` (`jsonb`), `macros_prescritos` (`jsonb`), `mostrar_micros_pdf` | UNIQUE (`tenant_id`,`id`) e (`tenant_id`,`id`,`patient_id`); um publicado e um rascunho por paciente (índices parciais); modelo ⇔ sem paciente e sempre rascunho; FK `meal_plans_ia_geracao_fk` (`tenant_id`,`ia_geracao_id`); CHECKs `meal_plans_ia_geracao_so_modelo` e `_aprovacao_coerente`; Plano 14B-2: CHECK `meal_plans_ia_origem_so_paciente` (`ia_origem_em` nunca em modelo); Plano 19: CHECKs `meal_plans_modo_valido`, `meal_plans_nutrientes_exibidos_limite` (≤ 12), `meal_plans_referencia_so_rascunho`, `meal_plans_referencia_congelada_publicada`, `meal_plans_macros_so_livre`; FK `meal_plans_referencia_fk` `SET NULL (referencia_id)` | 0044, 0046, 0047, 0111, 0113, 0147, 0156 |
| `meals` | `plan_id`, `patient_id`, `nome`, `horario`, `ordem`, `observacao`, `recipe_content_id`; Plano 19: `dias_semana` (`smallint[]`, padrão `{0,1,2,3,4,5,6}`), `descricao_livre` | UNIQUE (`tenant_id`,`plan_id`,`id`); FKs para o plano `CASCADE`; `meals_receita_fk` `SET NULL (recipe_content_id)`; Plano 19: CHECKs `meals_dias_validos` (`app_dias_semana_validos`) e `meals_descricao_livre_tamanho` (≤ 2000) | 0044, 0081, 0082, 0147, 0156 |
| `meal_items` | `plan_id`, `meal_id`, `patient_id`, `food_id` (FK `RESTRICT`), `quantidade_g` (0,1–5000), `medida`, `medida_caseira_txt`, `substitui_item_id`, `ordem`, `nutrientes` (Plano 19: formato novo com `fonte`, `fonteVersao`, `fonteOrigem` e `micros`; lido só por `lerCongelados`) | FK para a refeição e para o item principal da mesma refeição `CASCADE` | 0044 |

`meals` e `meal_items` repetem `tenant_id`, `patient_id` e `plan_id` para a RLS por paciente e para a política `paciente_sem_rascunho` olhar o plano sem `JOIN` em duas camadas (spec §7, linhas de `meals` e `meal_items`). `energy_calc_id` não tem FK porque `ON DELETE SET NULL` numa FK composta zeraria também `tenant_id` (spec §7, `meal_plans`).

### 2.5.6 Agenda e notificações (`agenda.ts`)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `availability_rules` | `dia_semana` (0–6), `inicio`, `fim`, `duracao_min` (15–240), `modalidade` (`presencial`/`online`/`ambas`) | `fim > inicio` | 0048 |
| `availability_blocks` | `inicio`, `fim`, `motivo` (≤ 120) | `fim > inicio` | 0048 |
| `appointments` | `patient_id`, `inicio`, `fim`, `modalidade`, `link_online`, `status` (`agendada`/`confirmada`/`cancelada`/`realizada`/`faltou`), `origem`, `confirmada_via`, `cancelado_por` (`nutri`/`paciente`/`sistema`), `cancelada_em`, `motivo_cancelamento`, `pedido_remarcacao_em`, `remarcada_de`, `presenca_em`, `criado_por_recepcao` (Plano 26, R-500: `true` ou nulo, gravado pelo gatilho `appointments_marcador_criador` só na sessão `recepcao`; consulta marcada não leva a sala nos avisos, no link nem no portal; sem backfill) | UNIQUE (`tenant_id`,`id`) e (`tenant_id`,`patient_id`,`id`); duração ≤ 8 h; `link_online` só em online e `https://`; `EXCLUDE` contra sobreposição | 0050, 0051, 0066, 0067, 0163, 0164 |
| `notifications` | `patient_id`, `appointment_id`, `canal` (`email`/`whatsapp`/`push`), `tipo`, `status`, `motivo_ignorada`, `erro` (≤ 60), `provider_msg_id`, `provider_jid`, `conteudo_selado`, `tentativas`, `inicio_consulta`, `agendada_para`, `enviada_em` | `provider_msg_id` UNIQUE; índice único parcial só para lembretes; `conteudo_selado` só em `pendente`/`enviando`; CHECK `notifications_tipo_valido` refeito a cada tipo novo (Plano 27: `questionario_novo`, ainda sem quem o grave no PR 1) | 0052, 0054, 0062, 0068, 0069, 0074, 0084, 0136 |
| `notifications` | `patient_id`, `appointment_id`, `canal` (`email`/`whatsapp`/`push`), `tipo`, `status`, `motivo_ignorada`, `erro` (≤ 60), `provider_msg_id`, `provider_jid`, `conteudo_selado`, `tentativas`, `inicio_consulta`, `agendada_para`, `enviada_em` | `provider_msg_id` UNIQUE; índice único parcial só para lembretes; `conteudo_selado` só em `pendente`/`enviando`; CHECK `notifications_tipo_valido` refeito a cada tipo novo (Plano 27: `questionario_novo`, ainda sem quem o grave no PR 1) | 0052, 0054, 0062, 0068, 0069, 0074, 0084, 0134 |
| `public_booking_requests` | `token_hash` (UNIQUE), `codigo_hash`, `email`, `nome`, `telefone_e164`, `whatsapp_optin`, `inicio`, `modalidade`, `termo_versao`, `ip`, `tentativas`, `expira_em`, `verificado_em`, `concluido_em`, `appointment_id` | FK (`tenant_id`,`appointment_id`) → `appointments` | 0055, 0066 |
| `public_rate_limits` | `chave` (PK), `janela_inicio`, `contagem` | Sem `tenant_id` | 0055 |
| `whatsapp_conexoes` | `instancia` (`nd-<tenant_id>`), `estado`, `numero_e164`, `conectada_em`, `desconectada_em`, `aviso_desconexao_em`, `aviso_cota_mes` | `tenant_id` UNIQUE (uma por tenant) | 0057 |
| `push_subscriptions` | `patient_id`, `endpoint` (https, ≤ 1000), `p256dh`, `auth`, `user_agent` | UNIQUE (`tenant_id`,`patient_id`,`endpoint`); índice em `endpoint` | 0060, 0074 |

Anti-sobreposição (Plano 05, D9): `EXCLUDE USING gist (tenant_id WITH =, tstzrange(inicio, fim, '[)') WITH &&) WHERE (status <> 'cancelada')`. A restrição vale acima da RLS: a corrida entre dois pacientes que não se veem é decidida no banco (`drizzle/0051_rls_consultas.sql:80-84`). O `=` de `uuid` no GiST vem do `btree_gist`.

### 2.5.7 Portal do paciente (`portal.ts`)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `access_events` | `patient_id`, `dia` (no fuso do tenant) | UNIQUE (`tenant_id`,`patient_id`,`dia`) | 0074 |
| `diary_entries` | `data_hora`, `refeicao` (lista fechada), `texto` (1–2000), `foto_path`, `foto_original_path`, `foto_status`, `comentario_nutri` (1–1000), `comentado_em`, `visto_pela_nutri_em` | texto ou foto obrigatório; caminhos do próprio tenant; FKs das fotos → `stored_files.caminho` `SET NULL`; colunas depois: `resposta` e `refeicao_do_plano` (0106) e `refeicao_slot` (0121, anulável, sem CHECK; [§5.5.12](05-agenda-portal-conteudo.md#5512-respostas-no-diário-plano-16-us-192-rn-197-rn-198)) | 0076, 0106, 0121 |

### 2.5.8 Conteúdo (`conteudo.ts`)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `contents` | `tipo` (`video`/`receita`/`orientacao`), `titulo`, `resumo`, `corpo_md`, `video_provider`, `video_id`, `capa_path`, `pdf_path`, `etiquetas text[]`, `visibilidade` (`todos`/`etiquetas`/`pacientes`), `status` (`rascunho`/`publicado`), `publicado_em` | UNIQUE (`tenant_id`,`id`); `publicado_em` ⇔ publicado; até 10 etiquetas de 1–30 caracteres (`app_etiquetas_validas`); formato do vídeo; PDF só em orientação; GIN em `etiquetas` e full-text `portuguese` | 0081, 0082 |
| `recipes` | `content_id` (PK), `rendimento_total_g`, `porcao_g`, `tempo_preparo_min`, `modo_preparo_md` | porção ≤ rendimento | 0081 |
| `recipe_ingredients` | `content_id`, `food_id` (FK `RESTRICT`), `quantidade_g`, `medida_caseira_txt`, `ordem` | FK → `recipes` `CASCADE` | 0081 |
| `content_audience` | `content_id`, `patient_id` ou `tag_id` | CHECK exatamente um alvo; UNIQUE (`content_id`,`patient_id`) e (`content_id`,`tag_id`) | 0081 |
| `content_views` | `content_id`, `patient_id`, `visto_em` | UNIQUE (`content_id`,`patient_id`) | 0081 |
| `content_favorites` | `content_id`, `patient_id` | UNIQUE (`content_id`,`patient_id`) | 0081 |

`content_audience.tag_id` é etiqueta **de paciente** (`patient_tags`); `contents.etiquetas` são rótulos do conteúdo, visíveis ao paciente (Plano 07, D1).

### 2.5.9 Documentos assinados (`documentos.ts`, Plano 10A)

| Tabela | Papel | Detalhe |
|---|---|---|
| `signed_documents` | O documento (receita ou, desde o Plano 13, parecer nutricional; versões pela retificação): estados, conteúdo congelado, código, PDF preparado e final (FKs `NO ACTION` para `stored_files.caminho`, as primeiras do projeto), assinatura, entrega, cancelamento, anonimização, envio digitalizado | [§9.3.1](09-documentos-assinados.md#931-tabelas) |
| `signed_document_notes` | Justificativa de uso, motivo de cancelamento e, desde o Plano 13, motivo da retificação (`staff_only`) | idem |
| `signed_document_receipts` | Recebimento (`aberto`/`recebido`), só INSERT | idem |
| `document_access_codes` | Código do link de uso único (só HMAC) e a sessão curta | idem |
| `document_verifications` | Linha pública da verificação, **fora da RLS** (§2.9) | idem |

### 2.5.10 IA (`ia.ts`, Plano 11)

| Tabela | Papel | Detalhe |
|---|---|---|
| `ia_tarefas` | Um pedido à IA: situação (8 estados), exame (FK composta `ON DELETE SET NULL (exam_id)`, na `0099`), quem pediu, a sugestão (`resultado`, só enquanto `pronta`), motivo de falha, modelo e versão das instruções, reserva e custo, `enviado_em`/`saiu_em`, prazo, quem encerrou. Plano 14B-2: os tipos `resumo_historico` e `rascunho_plano` (CHECK `ia_tarefas_tipo_valido`), `carimbo_dados` (só no resumo, 64 hex, CHECK `ia_tarefas_carimbo_so_resumo`) e o índice único parcial `ia_tarefas_em_andamento_sem_exame_idx` (um resumo e um rascunho em andamento por paciente) | [§10.4](10-ia.md#104-banco), [§10.13.10](10-ia.md#101310-banco-migrations-0113-e-0114) |
| `ia_uso` | Registro técnico de custo, uma linha por tarefa, sem `patient_id` nem conteúdo; `REVOKE DELETE, TRUNCATE` | idem |
| `ia_gasto_plataforma` | Contador do mês de Brasília do teto global, **sem `tenant_id`** (§2.9) | idem |
| `ia_autorizacoes` (Plano 14A) | Um evento por linha da autorização de IA do paciente (`autorizou`, `retirou`, `pedido_email`): versão, usos, destino, canal, quem registrou, `em`/`registrado_em` do relógio do banco, IP e user-agent (app e link), HMAC do e-mail (link), termo em papel (FK `NO ACTION` para `stored_files.caminho`); só de inclusão | [§10.10.1](10-ia.md#10101-banco-ia_autorizacoes) |
| `ia_geracoes_modelos` (Plano 14B-1) | Um pedido de pacote de modelos sugeridos por área (sem paciente): área (CHECK com as 7), situação (`na_fila`, `processando`, `pronta`, `falhou`, `cancelada`), quem pediu, modelo e versão das instruções, reserva e custo, itens descartados, voltas, `enviado_em`; os modelos gravados apontam para ela (`ia_geracao_id`) | [§10.12.3](10-ia.md#10123-banco-d18-migrations-0111-e-0112) |
| `ia_nutri_participacoes` (Plano 15) | A liberação da IA Nutri por paciente (D6): liberada em/por (CHECK de coerência) e bloqueada em; uma por paciente | [§10.14.9](10-ia.md#10149-banco-migrations-0115-0116-e-0117) |
| `ia_nutri_mensagens` (Plano 15) | A conversa: a pergunta do paciente (texto, situação, risco, encaminhamento, abertura e resolução pela nutricionista, saída ao provedor, `contou_no_limite`), a resposta `ia` (texto montado ou código do texto fixo, categoria, tipo, fontes, avaliação) e a mensagem `sistema` do filtro de risco; `revogada_em` e `expira_em` (180 dias; 30 dias para o risco de quem revogou; fim do mês para o esqueleto) | idem |
| `ia_nutri_consentimentos` (Plano 15) | Um evento por linha do consentimento da IA Nutri (`aceite`, `revogacao`): versão e destino só no aceite, canal `app` ou `nutricionista` (só na revogação, DP-17), quem registrou, `registrado_em` do relógio do banco, IP e user-agent; só de inclusão | idem |
| `ia_nutri_pausa` (Plano 15) | Linha única da pausa de emergência da IA Nutri na plataforma (`pausada_em`, `pausada_por`), **sem `tenant_id`** (§2.9); nasce não pausada | [§10.14.5](10-ia.md#10145-a-pausa-de-emergência-e-as-duas-barreiras-rn-185-dp-1-do-1-do-5) |

Colunas novas em `tenants` e `patients` (§2.5.3, §2.5.4) e a UNIQUE de `exams` vêm da `0098`; RLS, auditoria, gatilhos e
`admin_metricas_ia()`, da `0099`; os gatilhos de defesa da revisão final, da `0100`. Plano 14A: `ia_autorizacoes`, a
coluna `ia_tarefas.destino` (o destino gravado no portão do envio; CHECK `ia_tarefas_destino_valido`, imutável depois de
gravado) e o tipo de arquivo `ia_autorizacao_termo`, da `0107`; RLS, política, `REVOKE`, gatilho, funções e
`app_ia_tarefas_imutavel` refeita, da `0108`; `app_patients_ia_quem` refeita (colunas de ciência congeladas), da `0109`.
Plano 14B-1: `ia_geracoes_modelos` e as colunas de origem e aprovação de `meal_plans` e `anamnesis_templates`, da `0111`;
RLS, `staff_only`, `REVOKE`, a FK de `anamnesis_templates` e os gatilhos `app_ia_geracoes_imutavel` e `app_modelo_ia_origem`,
da `0112` (nenhuma migração de dados, nenhum `DISABLE TRIGGER`). Plano 14B-2: os tipos novos de `ia_tarefas`, `carimbo_dados`, o
índice sem exame e `meal_plans.ia_origem_em`, da `0113` (gerada); `app_ia_tarefas_imutavel` refeita com o carimbo, da `0114`
(custom; nenhuma tabela nova, nenhuma migração de dados, nenhum `DISABLE TRIGGER`). Plano 15: as quatro tabelas da IA Nutri, as colunas
`ia_nutri_*` de `tenants`, as ações novas de `admin_actions` e o tipo `duvida_vista` de `notifications`, da `0115` (gerada);
RLS, auditoria, políticas, `REVOKE`, os gatilhos e a linha não pausada, da `0116`; as funções fechadas, da `0117`
([§10.14.9](10-ia.md#10149-banco-migrations-0115-0116-e-0117); nenhuma migração de dados, nenhum `DISABLE TRIGGER`).

### 2.5.11 Lembretes de rotina (`lembretes.ts`, Plano 17)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `lembretes_rotina` | `patient_id`, `tipo` (`agua`/`refeicoes`/`suplemento`/`livre`), `config` (jsonb, validado por tipo no módulo, `src/modules/lembretes/config.ts`), `texto` (nome do suplemento ou texto livre), `ligado` (da equipe, padrão `true`), `desligado_pelo_paciente_em` (do paciente), `criado_por` (sem FK, como `audit_log.actor_user_id`), `created_at`, `updated_at` | UNIQUE (`tenant_id`,`patient_id`,`id`), alvo da FK das marcas; FK (`tenant_id`,`patient_id`) → `patients` (`NO ACTION`); CHECK `lembretes_rotina_tipo_valido`; CHECK `lembretes_rotina_texto_por_tipo` (água e refeições sem texto; suplemento 1–60 e livre 1–120 caracteres, por `char_length(btrim(texto))`); índice único parcial `lembretes_rotina_um_por_tipo` (`tenant_id`,`patient_id`,`tipo`) só para `agua` e `refeicoes` (o limite de 5 suplementos e 5 livres é do módulo) | 0118 |
| `lembretes_rotina_envios` | `lembrete_id` (PK), `patient_id`, `ultimo_slot_em` (a marca do último slot enviado), `updated_at` | FK (`tenant_id`,`patient_id`,`lembrete_id`) → `lembretes_rotina` `ON DELETE CASCADE`; uma linha por lembrete, atualizada no lugar pelo upsert condicional do worker (`marcar`, `src/modules/lembretes/envio.ts:211`) | 0118 |

A coluna `patients.lembretes_pausados_em` ("Pausar todos os lembretes") também é da `0118`. RLS (`app_enable_tenant_rls` e
`app_enable_patient_rls` nas duas), auditoria de `lembretes_rotina` (entidade `lembretes`), `app_allow_paciente_escrita('lembretes_rotina',
'update')`, `app_enable_staff_only('lembretes_rotina_envios')`, os gatilhos `app_lembretes_rotina_regras`,
`app_lembretes_rotina_envios_do_worker` e `app_patients_lembretes_do_paciente` e a `app_paciente_colunas_patients` refeita
(0085 + `lembretes_pausados_em` em `livres`, linha a linha), da `0119`; o gatilho `app_lembretes_rotina_sem_apagar` (BEFORE
DELETE), da `0120` (revisão da Tarefa 1); a `app_lembretes_rotina_regras` refeita (paciente sem conta recusado, `updated_at`
do paciente pelo `now()`, `criado_por` da `nutri` conferido) e o gatilho `app_lembretes_rotina_envios_sem_apagar` (BEFORE
DELETE da marca), da `0129` (limpeza dos Minor, TRI-17-20). Nenhuma migração de dados, nenhum `DISABLE TRIGGER`. Regras de cada gatilho e o
motor de envio em [§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17); testes do banco em
`src/modules/lembretes/banco.test.ts`.

### 2.5.12 Financeiro (`financeiro.ts`, Plano 20)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `fin_configuracoes` | `tenant_id` (PK), `saldo_inicial_centavos`, `saldo_inicial_em` (`date`), `valor_consulta_centavos` (opcional), `created_at`, `updated_at` | Uma linha por consultório; CHECK `fin_configuracoes_saldo_faixa` (−1.000.000.000 a 1.000.000.000 centavos), `fin_configuracoes_saldo_data` (≥ 2000-01-01; o "até hoje" no fuso é do módulo), `fin_configuracoes_valor_consulta_faixa` (nulo ou 1 a 100.000.000) | 0122 |
| `fin_categorias` | `tipo` (`entrada`/`saida`), `nome`, `chave` (só `consultas`), `arquivada_em` | UNIQUE (`tenant_id`,`id`,`tipo`), alvo da FK composta dos lançamentos; índices únicos `fin_categorias_chave_unique` (`tenant_id`,`chave`) onde há chave e `fin_categorias_nome_unique` (`tenant_id`,`tipo`,`lower(nome)`); CHECK de tipo, de nome (1 a 60), `fin_categorias_chave_valida` (chave só `consultas` e só em entrada) e `fin_categorias_chave_nunca_arquivada` | 0122 |
| `fin_lancamentos` | `tipo`, `categoria_id`, `valor_centavos`, `vencimento` e `pago_em` (`date`), `forma_pagamento` (as sete de `FORMAS_DE_PAGAMENTO`, `src/db/schema/financeiro-formas.ts`), `descricao`, `patient_id` e `appointment_id` (opcionais), `criado_por` (sem FK, como `enviado_por`: a semente do E2E recria as contas), `cancelado_em`, `cancelado_por`, `motivo_cancelamento`, `anonimizado_em`, `created_at`, `updated_at` | FK (`tenant_id`,`categoria_id`,`tipo`) → `fin_categorias` (`NO ACTION`: categoria do mesmo tipo garantida pelo banco); FK (`tenant_id`,`patient_id`) → `patients` e (`tenant_id`,`patient_id`,`appointment_id`) → `appointments` (`NO ACTION`); CHECK de faixa (valor 1 a 100.000.000; datas de 2000 a 2100), `fin_lancamentos_pago_tem_forma`, tamanho de descrição e motivo (1 a 200), `fin_lancamentos_saida_sem_paciente`, `fin_lancamentos_consulta_com_paciente` (fecha o furo do `MATCH SIMPLE`), `fin_lancamentos_cancelamento_coerente` e `fin_lancamentos_anonimizado_sem_texto` | 0122 |

Índices de `fin_lancamentos` (`0122_financeiro.sql:70-75`): `fin_lancamentos_consulta_ativa_unique` (**único parcial**
`(tenant_id, appointment_id)` onde há consulta e `cancelado_em` é nulo: uma cobrança ativa por consulta; predicado em
literais para o `ON CONFLICT … WHERE` da cobrança achar o índice), `fin_lancamentos_pago_idx` (`(tenant_id, pago_em)`, pagos
não cancelados: saldo, fluxo, mês recebido), `fin_lancamentos_aberto_idx` (`(tenant_id, vencimento)`, em aberto: previstos e
pendências), `fin_lancamentos_paciente_idx` (`(tenant_id, patient_id, vencimento)`), `fin_lancamentos_criado_idx`
(`(tenant_id, created_at, id)`: "Últimos lançamentos" do Resumo; correção da T4) e `fin_lancamentos_categoria_idx`
(`(tenant_id, categoria_id, tipo)`: a FK composta conferida em cada DELETE de categoria; `/code-review high` do PR 1).

A `0123_rls_financeiro` traz a RLS (`app_enable_tenant_rls` e `app_enable_staff_only` nas três;
`app_enable_patient_rls` e `app_enable_audit('fin_lancamentos', 'financeiro')`), o `REVOKE DELETE, TRUNCATE` de
`fin_lancamentos` e `fin_configuracoes`, os gatilhos `fin_categorias_fixas` (BEFORE UPDATE OR DELETE) e
`fin_lancamentos_regras` (BEFORE INSERT OR UPDATE) e a função `app_anonimizar_financeiro(uuid)` (`SECURITY INVOKER`, só
`worker`, paciente bloqueado com o prazo vencido, marcador local `app.fin_anonimizando` ligado e desligado). Nenhuma
migração de dados, nenhum `DISABLE TRIGGER`. Regras de cada gatilho, da função e das travas em
[§12.3](12-financeiro.md#123-banco); testes do banco em `src/modules/financeiro/banco.test.ts`. As duas migrations foram
**regeneradas** em cima da `0121` antes do merge do PR 1 (`docs/operacao/sessoes-paralelas.md`, §5), e a guarda nova do
journal em `src/db/migrate.test.ts` quebra o CI se uma migration entrar com `when` menor que o da anterior ou com `idx`
fora de ordem (o migrador do Drizzle a pularia em silêncio em produção).

### 2.5.13 Questionário, recordatório e metas (`questionarios-metas.ts`, Plano 27, PR 1)

O PR 1 do Plano 27 (P27-01a a P27-01d) é **só banco**: tabelas, RLS, gatilhos, guardas, isolamento e semente. Não há
tela, módulo, rota nem fila; o questionário pré-consulta, as metas e o recordatório 24 h chegam nos PRs 2, 3 e 4. Spec
`docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md` (v0.3, §9; decisões
QP-D1 a QP-D64); runbook `docs/operacao/questionario-metas.md` (§1, "Volta atrás" do PR 1).

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `questionario_envios` | `patient_id`, `appointment_id` (nulo no envio avulso), `modelo_id` (só informativo), `modelo_snapshot` (jsonb: a cópia do modelo que o paciente responde; editar ou arquivar o modelo não muda o envio), `origem` (`nutri`/`automatico`), `enviado_por` (sem FK), `enviado_em`, `expira_em`, `situacao` (`enviado`/`respondido`/`cancelado`/`expirado`), `respostas` (jsonb), `respondido_em`, `respondido_via` (`app`/`link`), `cancelado_em`, `cancelado_por`, `cancelado_motivo` (`nutri`/`consulta_cancelada`/`paciente_bloqueado`), `anamnese_id` (a anamnese para a qual as respostas foram copiadas, uma vez) | UNIQUE (`tenant_id`,`patient_id`,`id`); FKs compostas `NO ACTION` para `patients`, `appointments` (`tenant_id`,`patient_id`,`appointment_id`), `anamnesis_templates` (`tenant_id`,`modelo_id`) e `anamneses` (`tenant_id`,`patient_id`,`anamnese_id`, a `questionario_envios_anamnese_fk`); `MATCH SIMPLE`: com a coluna nula, a FK não é conferida; CHECKs `_snapshot_objeto`, `_origem_valida`, `_origem_coerente` (`nutri` ⇔ `enviado_por`), `_prazo` (`expira_em > enviado_em`), `_situacao_valida`, `_respostas_tamanho` (objeto de até 2.000.000 bytes), `_via_valida`, `_resposta_coerente`, `_motivo_valido`, `_cancelamento_coerente`, `_cancelado_pela_nutri` e `_anamnese_so_respondido`; índices únicos parciais `questionario_envios_um_por_consulta` (`tenant_id`,`appointment_id`) com consulta e situação `enviado`/`respondido` (alvo do `ON CONFLICT DO NOTHING` do envio automático, `UM_POR_CONSULTA` no schema) e `_uma_anamnese` (`anamnese_id`); `_paciente_idx` (`tenant_id`,`patient_id`,`enviado_em desc`) e `_abertos_idx` (`tenant_id`,`expira_em`) `WHERE situacao = 'enviado'` | 0136, 0137 |
| `recordatorios` | `patient_id`, `dia_relatado` (`date`), `dia_atipico`, `observacao` (1–2000), `criado_por` (sem FK; gravado pelo gatilho) | UNIQUE (`tenant_id`,`patient_id`,`id`); FK → `patients` `NO ACTION`; índice (`tenant_id`,`patient_id`,`dia_relatado desc`) | 0136 |
| `recordatorio_itens` | `id` **sem default** (gerado no cliente, como em `meal_items`), `recordatorio_id`, `refeicao` (as seis de `REFEICOES_DO_DIARIO` e `Outro`), `refeicao_nome` (só com `Outro`, 2–40), `horario` (`time`), `local` (2–60), `food_id`, `alimento_nome` (cópia do nome, 2–200), `quantidade_g` (0,1–5000), `medida` (jsonb), `medida_caseira_txt`, `nutrientes` (jsonb, congelados ao salvar), `descricao`, `ordem` | FK (`tenant_id`,`patient_id`,`recordatorio_id`) → `recordatorios` `ON DELETE CASCADE` (sem FK própria para `tenants`); `food_id` → `foods(id)` `ON DELETE RESTRICT` (FK simples, sem o tenant: o "Meu alimento" usado não se exclui, QP-D38); CHECK `recordatorio_itens_tipo` (item com alimento: nome e quantidade; item sem cadastro: só a descrição, 2–120) e os de tamanho; índices (`tenant_id`,`recordatorio_id`,`ordem`) e (`food_id`) | 0136 |
| `metas_modelos` | `titulo` (3–80), `como_fazer` (1–300), `categoria` (`agua`/`alimentacao`/`atividade`/`sono`/`habitos`/`outra`), `lembrete_sugerido` (`agua`/`refeicoes`/`suplemento`/`livre`, os tipos do Plano 17), `arquivado_em` | UNIQUE (`tenant_id`,`id`); índice único parcial `metas_modelos_titulo_unico` (`tenant_id`, `lower(titulo)`) entre os não arquivados | 0136 |
| `metas_paciente` | `patient_id`, `modelo_id` (só informativo, sem FK), `titulo`, `como_fazer`, `categoria`, `lembrete_sugerido` (os mesmos CHECKs dos modelos), `inicio` e `fim` (`date`), `situacao` (`ativa`/`alcancada`/`encerrada`), `encerrada_em`, `criado_por` (sem FK; gravado pelo gatilho) | UNIQUE (`tenant_id`,`patient_id`,`id`); FK → `patients` `NO ACTION`; CHECKs `_fim_faixa` (`fim` entre `inicio` e `inicio + 365`), `_situacao_valida` e `_encerramento_coerente` (`ativa` ⇔ `encerrada_em` nulo); índice parcial `metas_paciente_ativas_idx` | 0136 |
| `metas_registros` | `patient_id`, `meta_id`, `dia` (`date`), `cumprida`, `registrado_em`, `atualizado_em` | FK (`tenant_id`,`patient_id`,`meta_id`) → `metas_paciente` `NO ACTION`; índice único `metas_registros_um_por_dia` (`tenant_id`,`meta_id`,`dia`; alvo do `ON CONFLICT … DO UPDATE` do mesmo dia) e `metas_registros_meta_idx` | 0136 |

**A custom `0137_rls_questionario_recordatorio_metas`.** Abre com a FK `questionario_envios_anamnese_fk` (`0137:6-7`):
na gerada, o drizzle-kit cria o UNIQUE novo de `anamneses` (tabela que já existia) **depois** das FKs, e a migration
falharia com 42830; ao regenerar o PR sobre a `main`, ela continua na custom. Depois: `app_enable_tenant_rls` e
`app_enable_patient_rls` nas cinco tabelas com titular, `app_enable_staff_only` em `metas_modelos` e, agora, em
`anamnesis_templates` (QP-D25), `app_enable_audit` com as entidades da §2.8.2, `app_allow_paciente_escrita`
(`questionario_envios` `update`; `metas_registros` `insert`, `update`), `REVOKE DELETE, TRUNCATE` em
`questionario_envios`, `recordatorios`, `metas_paciente` e `metas_registros` (QP-D17: nada se apaga; o envio se cancela
ou expira, o recordatório se edita, a meta se encerra), as políticas `paciente_recordatorio_com_conta` e
`paciente_meta_registro_com_conta` (§2.6.5), as funções de fuso `app_dia_no_fuso` e `app_hoje_do_tenant` (`0137:88-106`,
§2.6.8) e os sete gatilhos abaixo. Nenhuma migração de dados, nenhum `DISABLE TRIGGER`: é expansão (as colunas novas de
`anamnesis_templates` têm default ou são anuláveis).

**Padrão dos gatilhos (QP-D35; `0137:108-111`).** O UPDATE sem mudança passa para todo papel (o teste de isolamento o
usa). Tenant de fora da sessão (e, para o paciente, titular de outro) e papel que não é dono da operação (`publico`,
`conta`, `recepcao`; o paciente onde ele não grava) → `RETURN NEW`: a recusa vem da RLS da própria tabela, com a mensagem
que o teste de isolamento espera (`violaRlsDe`). O 42501 do gatilho vem só depois. O contexto vazio (`''`: migration,
semente, fábrica) não tem tenant na sessão: para ele o `tenant_id` é coluna fixa, e as regras valem como escritas
(decisão da revisão da T1b). Todas as funções têm `SET search_path = public, pg_temp` e nomes com `public.`.

| Gatilho (função) | Momento | Regras |
|---|---|---|
| `questionario_envios_regras` (`app_questionario_envios_regras`, `0137:146-328`) | BEFORE INSERT OR UPDATE | **INSERT** só `nutri`, `worker` e contexto vazio; titular lido `FOR KEY SHARE` e só `ativo` não anonimizado (senão 42501, RN-533); `nutri`: `origem = 'nutri'` e `enviado_por` = a usuária da sessão; `worker` e contexto vazio: `origem = 'automatico'`, sem autora; nasce `enviado`, sem resposta, cancelamento ou anamnese; na `nutri` e no `worker`, `enviado_em` e `created_at` := `clock_timestamp()` (o valor mandado não vale) e prazo nulo ou que não vem depois do envio → 42501 antes do CHECK (P27-01d); o contexto vazio grava o que mandou (semente). **UPDATE**, para todos: `id`, `tenant_id`, `patient_id`, `modelo_id`, `modelo_snapshot`, `origem`, `enviado_por`, `enviado_em` e `created_at` fixos; `respostas`, `respondido_em` e `respondido_via` não mudam depois de gravados. **Paciente** (com e sem login): só `enviado` → `respondido` e só as colunas da resposta; `respondido_via` fora de `app`/`link` (ou nulo) e respostas nulas → 42501 antes do CHECK (P27-01c); antes de `expira_em` (relógio do banco); `app` só com login e `link` só sem; titular `ativo` e não anonimizado (`FOR KEY SHARE`); `respondido_em` := `clock_timestamp()`. **`nutri`**: cancela o envio aberto em nome da própria usuária, com motivo `nutri` ou, com o titular já `bloqueado`, `paciente_bloqueado`, e `cancelado_em` do relógio; liga `anamnese_id` uma vez, num envio `respondido`, sem mudar mais nada. **`worker`** (e contexto vazio), só com o envio `enviado`: expira (com `expira_em` vencido ou o início da consulta já passado); cancela pela consulta `cancelada` (`consulta_cancelada`, sem autora, `cancelado_em` do relógio; QP-D59); realinha `expira_em` ao início da consulta (remarcação ou consulta movida, RN-535; a consulta de destino tem de ser do mesmo paciente e não `cancelada`, e o prazo novo tem de vir depois do envio — os dois com 42501 antes do CHECK, P27-01d). Qualquer outro caso: 42501 |
| `recordatorios_regras` (`app_recordatorios_regras`, `0137:337-376`) | BEFORE INSERT OR UPDATE | `worker` no próprio tenant → 42501 (nenhum fluxo do worker grava recordatório, e o papel `worker` também roda no processo web; QP-D59); no UPDATE, `id`, `tenant_id`, `patient_id`, `criado_por` e `created_at` fixos; na sessão `nutri`, titular lido `FOR KEY SHARE`: `bloqueado` ou anonimizado → 42501 no INSERT e no UPDATE (o bloqueio congela o prontuário; `arquivado` segue, RN-540, P27-01d); INSERT da `nutri`: `criado_por` := a usuária da sessão |
| `recordatorio_itens_colunas_fixas` (`0137:380-395`) | BEFORE UPDATE | `id`, `tenant_id`, `patient_id` e `recordatorio_id` fixos (42501): o item nunca muda de recordatório nem de paciente |
| `recordatorio_itens_sem_worker` (`0137:402-426`) | BEFORE INSERT OR UPDATE OR DELETE | O `worker` no próprio tenant → 42501 no INSERT, no UPDATE com mudança e no DELETE, como na mãe (P27-01c); os outros papéis e o contexto vazio seguem |
| `recordatorio_itens_titular_ativo` (`0137:434-466`) | BEFORE INSERT OR UPDATE OR DELETE | Na sessão `nutri`, titular lido `FOR KEY SHARE`: `bloqueado` ou anonimizado → 42501 no INSERT, no UPDATE com mudança e no DELETE do item, como na mãe (o bloqueio congela o prontuário; `arquivado` segue, RN-540; P27-01f, code review do #68). UPDATE sem mudança, tenant de fora e titular de fora seguem (a RLS e a FK para a mãe decidem); os outros papéis (o `worker` fica com `recordatorio_itens_sem_worker`) e o contexto vazio seguem |
| `metas_paciente_regras` (`app_metas_paciente_regras`, `0137:480-548`) | BEFORE INSERT OR UPDATE | **Sem ramo de paciente** (QP-D34: o paciente só lê, e nunca recebe `update` nesta tabela). Só a `nutri` e o contexto vazio gravam; `worker` no próprio tenant → 42501 (a meta "terminada" é derivada na leitura, QP-D55). UPDATE: `id`, `tenant_id`, `patient_id`, `criado_por`, `created_at` fixos; `inicio` fixo depois do primeiro registro; `ativa` → `alcancada`/`encerrada` sem volta, com `encerrada_em` := `clock_timestamp()`; meta terminada não muda mais nada (só `updated_at`; RN-546, P27-01d); `encerrada_em` numa meta `ativa` → 42501 antes do CHECK. INSERT da `nutri`: nasce `ativa`, sem `encerrada_em`, `criado_por` := a usuária da sessão. Na `nutri`, titular `FOR KEY SHARE`: anonimizado → 42501 em tudo; `bloqueado` → 42501, salvo o `ativa` → `encerrada` sem outra coluna (o UPDATE do bloqueio no `atenderPedidoExclusao` do PR 3, RN-550) |
| `metas_registros_regras` (`app_metas_registros_regras`, `0137:558-619`) | BEFORE INSERT OR UPDATE | Só o paciente (com login, pela política) grava; `nutri` e `worker` no próprio tenant → 42501; contexto vazio passa. Paciente: titular `FOR KEY SHARE`, `ativo` e não anonimizado; depois a meta **sem trava** (a sessão de paciente não enxerga a linha num `FOR SHARE`, porque não tem `update` em `metas_paciente`: a trava do titular é que serializa com "Encerrar"/"Editar", QP-D33/QP-D34): do próprio paciente, `ativa`, com `dia` entre `inicio` e `coalesce(fim, dia)` e `dia` = hoje ou ontem no fuso do tenant (`app_hoje_do_tenant()`, RN-547); no UPDATE (o `ON CONFLICT … DO UPDATE` do mesmo dia) só `cumprida` muda; `registrado_em` (INSERT) e `atualizado_em` := `clock_timestamp()` |

**Ordem de travas.** Envio: paciente → envio → consulta (RN-559; a consulta é lida `FOR KEY SHARE`). Registro de meta:
titular `FOR KEY SHARE` antes da meta, e a meta sem trava (QP-D33, QP-D34). Na sessão `nutri`, os gatilhos de
`recordatorios` e `metas_paciente` leem o titular `FOR KEY SHARE` **depois** de a linha estar travada pelo próprio
UPDATE: só a ordem do módulo (travar o paciente antes, QP-D33) evita o ciclo.

**Por que 42501 antes do CHECK.** O 23514 de um CHECK leva a linha inteira ("Failing row contains") ao log do Postgres
(regra 3), salvo quando a RLS está ativa para o papel que grava: aí o Postgres 16 omite a linha do `DETAIL`. O risco
fica com o dono e o migrator (o contexto vazio); por isso os gatilhos recusam antes, com 42501, o que a sessão consegue
mandar errado (via e respostas, prazo, data de encerramento).

Testes do banco em `src/modules/questionarios/banco.test.ts`, `src/modules/metas/banco.test.ts` e
`src/modules/recordatorio/banco.test.ts` (93 chamadas `it(`); as funções de fuso, o REVOKE/GRANT e o registro de meta pelo
gatilho sob `FORCE RLS` em `src/db/migrate-owner.test.ts` (caso "Plano 27"); os rótulos e o Histórico em
`src/modules/plataforma/audit.test.ts`; o isolamento em `test/isolamento.test.ts` ([§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts)).
### 2.5.13 Exames do consultório e filhas do exame (`exames-catalogo.ts`, `exames-filhas.ts`, Plano 22)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `exames_catalogo` | `nome`, `unidade`, `sinonimos` (jsonb, os "Outros nomes"), `componentes` (jsonb, "Exames que compõem este": o painel), `faixas` (jsonb `FaixaDoConsultorio[]`: `sexo` `F`/`M`/nulo, `idadeMin`/`idadeMax` em anos completos, `aPartirDe` inclusivo, `abaixoDe` exclusivo, `categoria`, `fonte`, `atualizadaEm`), `modelo_nota_abaixo`, `modelo_nota_acima`, `created_at`, `updated_at` | Sem `patient_id`; FK `tenant_id` → `tenants`; índice único `exames_catalogo_nome_unico` (`tenant_id`, `lower(nome)`); CHECKs de tamanho (nome 1–80, unidade 1–20, modelos de nota ≤ 1000); CHECKs de array com `case … else false` (até 10 outros nomes, 30 componentes e 20 faixas: um objeto no lugar do array dá 23514, nunca o 22023 de `jsonb_array_length`); `exames_catalogo_painel` (painel sem unidade, faixas nem modelos de nota) e `exames_catalogo_faixa_com_unidade` (RN-374). A unicidade dos outros nomes normalizados é do módulo, sob trava (RN-371, [§4.2.12](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2)) | `drizzle/0127_exames_catalogo.sql:1-22`, `:78` |
| `exames_modelos_solicitacao` | `nome`, `exames` (jsonb `ExameDaLista[]`: `{ nome, painel? }`, cópia do nome sem FK para o catálogo), `orientacoes` (padrão `''`), `created_at`, `updated_at` | Índice único `exames_modelos_solicitacao_nome_unico` (`tenant_id`, `lower(nome)`); CHECKs nome 1–80, 1 a 40 exames (`case`) e orientações ≤ 1000 | `0127:24-35`, `:79` |
| `exam_interpretacoes` | `patient_id`, `exam_id`, `versao`, `texto` (nulo = "Apagar nota"), `criado_por` (sem FK, como `audit_log.actor_user_id`), `criado_em` | UNIQUE `exam_interpretacoes_versao_unique` (`tenant_id`, `exam_id`, `versao`); CHECKs `versao >= 1` e texto nulo ou 1–2000; FK tripla `exam_interpretacoes_exame_fk` (`tenant_id`, `patient_id`, `exam_id`) → `exams` `ON DELETE CASCADE` | `0127:37-49`, `:76` |
| `exam_versoes` | `patient_id`, `exam_id`, `versao`, `titulo`, `data`, `valores` (o estado **de antes** da edição, inteiro, com `iaTarefaId`), `justificativa`, `alterado_por` (sem FK), `alterado_em` | UNIQUE (`tenant_id`, `exam_id`, `versao`); CHECKs `versao >= 1`, justificativa nula ou 5–500, título 1–120 e `valores` sempre array (os dois últimos da revisão da T1, editados à mão na `0127`); FK tripla `exam_versoes_exame_fk` `ON DELETE CASCADE` | `0127:51-69`, `:77` |

Em tabelas que já existiam, a `0134` acrescenta `exams.mostrar_no_app_em` (`timestamptz` nulo, sem default, `:73`; nenhuma
tela a grava ainda: o "Mostrar no app" é do PR 3) e amplia os CHECKs `signed_documents_tipo_valido` e
`document_verifications_tipo_valido` com `'solicitacao_exames'` (`:71-72`, `:80-81`; nenhum fluxo cria documento desse tipo
antes do PR 4). As chaves opcionais `refMin`/`refMax` de `exams.valores` existem só no tipo (`src/db/schema/pacientes.ts`,
`exams`) e na validação do módulo (RN-376): o jsonb continua sem CHECK.

A `0128` (`drizzle/0128_rls_exames_catalogo.sql`, editada à mão):

- **Bibliotecas** (`:3-9`): `app_enable_tenant_rls` + `app_enable_staff_only` em `exames_catalogo` e
  `exames_modelos_solicitacao`. Só a equipe; o admin nunca consulta (RN-370).
- **Filhas do exame** (`:12-35`): `app_enable_tenant_rls`, `app_enable_patient_rls`, `app_enable_staff_only` e
  `app_enable_audit` (entidades `exames_nota`, EP-D61, e `exames_versoes`), com `REVOKE UPDATE, DELETE, TRUNCATE` de
  `nutri_app_role` (`:24`, `:35`): só de inclusão (EP-D41).
- **Gatilhos de autoria** `exam_interpretacoes_regras` (`:46-74`) e `exam_versoes_regras` (`:77-105`), BEFORE INSERT, no
  molde de `app_fin_lancamentos_regras` (0123). O BEFORE roda antes do `WITH CHECK` da RLS, por isso a ordem: (1) contexto
  vazio ou `worker` → 42501, mesmo enviando o autor (o `worker` também roda no processo web, e o `staff_only` só barra o
  paciente); (2) qualquer papel diferente de `nutri` → `RETURN NEW` **sem** ler `patients` — a RLS da própria tabela
  recusa; lido antes, o paciente viria vazio pela RLS e a recusa mudaria de mensagem (o `violaRlsDe` de
  `test/isolamento.test.ts`); (3) na `nutri`: usuário da sessão obrigatório, titular bloqueado ou anonimizado → 42501
  (`status` e `anonimizado_em` lidos `FOR KEY SHARE`, que espera o `FOR UPDATE` de um bloqueio em andamento), e
  `criado_por`/`alterado_por` = `app_current_user()` e `criado_em`/`alterado_em` = `clock_timestamp()` (o valor enviado é
  ignorado).
- **Política** `paciente_exame_liberado` em `exams` (`:109-110`; RN-385, EP-D22): `app_current_role() IS DISTINCT FROM
  'paciente' OR mostrar_no_app_em IS NOT NULL`. As outras sessões seguem só com as políticas de antes. Nenhum leitor de
  `exams` rodava na sessão de paciente; a contagem do "No app" da ficha (contexto de paciente sem login, Plano 18, D16)
  passa a contar só o liberado sem mudar o código (spec do Plano 22, §9.7).
- **A cascata** (spec do Plano 22, §9.5): as notas e as versões saem só com o exame, pela ação referencial da FK, que roda
  como dono da tabela (sem a RLS forçada e sem a permissão revogada). A T1 decidiu pelo `src/db/migrate-owner.test.ts:494`
  (migrator sem superusuário, `FORCE RLS`, como produção): a cascata passa com o `REVOKE DELETE`, e o plano B (gatilho que
  só aceita `pg_trigger_depth() > 1`) não foi preciso. Cada linha filha apagada grava um `excluir` no `audit_log`.
- **Anonimização** (`:119-143`): `app_anonimizar_exames_textos(uuid, uuid)`, `SECURITY DEFINER` (§2.6.8), chamada por
  `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts:596`) depois do `UPDATE` que grava `anonimizado_em`: os exames
  ficam (prontuário), mas a `justificativa` das versões e o `texto` das notas vão a nulo (texto livre, pode citar nome,
  telefone ou terceiros; `/code-review` do PR 1). As linhas ficam.

Listas: as quatro em `STAFF_ONLY` (`src/db/rls-guard.ts:121-124`); nenhuma em `PUBLICO_LIBERADO`, `PACIENTE_ESCREVE` ou
`AUDIT_EXCEPTIONS`. Isolamento (`test/isolamento.test.ts`): as quatro fábricas (`:187-197`; a de `exams`, `:29`, passa a
gravar o exame **liberado**, como `meal_plans` grava `'publicado'`, para o laço genérico continuar provando a leitura da
sessão de paciente), `SO_INSERE` (`:210`), `COM_MAE` (`:403-404`; a recusa dos negativos de INSERT vem de `exams`) e o caso
"Plano 22 (RN-385)" (`:609`: a paciente não vê o exame não liberado nem as filhas). Testes do banco em
`src/modules/exames/banco.test.ts` (CHECKs, gatilhos por papel, só de inclusão, cascata, política e `audit_log`). As funções
de cada tabela estão em [§4.2.12](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2).

### 2.5.14 Equipe do consultório (`equipe.ts`, Plano 26)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `equipe_membros` | `tenant_id`, `user_id` (a conta `recepcao`), `papel` (só `recepcao`: `PAPEIS_DA_EQUIPE`, lista pronta para papéis futuros), `financeiro` (permissão do Financeiro, padrão `false`, RN-502), `convidada_por`, `desativada_em`, `desativada_por`, `created_at`, `updated_at` | `user_id` UNIQUE, FK `NO ACTION` para `user`; FK `tenant_id` → `tenants`; CHECK `equipe_membros_papel_valido` e `equipe_membros_desativacao` (`desativada_em` e `desativada_por` juntos ou nulos); índice parcial `equipe_membros_ativas_idx` (`tenant_id` onde `desativada_em` é nulo: a contagem do limite de 3) | 0132; `src/db/schema/equipe.ts:17-43` |

Proteção (`drizzle/0135_rls_recepcao.sql:76-151`): `app_enable_tenant_rls` e `app_enable_staff_only` (entrada em
`STAFF_ONLY`); a recepção só lê, e só a própria linha (`app_allow_recepcao('equipe_membros', 'select')` e a RESTRICTIVE
`recepcao_cond_propria_linha` `FOR SELECT`, `user_id = app_current_user()`); `REVOKE DELETE, TRUNCATE` (desativa-se, nunca
se apaga, RE-D28). Sem `patient_id`: sem gatilho de auditoria e sem entrada em `AUDIT_EXCEPTIONS`; o módulo grava
`recordAudit` da entidade `equipe` ([§4.1.1](04-modulos-clinicos.md#equipe-do-consultório-plano-26-rn-499-a-rn-503)).
O gatilho `equipe_membros_regras` (BEFORE INSERT OR UPDATE, `app_equipe_membros_regras`, `:103-151`) decide, nesta ordem:

1. contexto vazio e `worker` → 42501 (a equipe só muda pela sessão da nutricionista);
2. `recepcao` → 42501 (ela só lê; o UPDATE e o DELETE dela nem alcançam a linha: `recepcao_sem_update` e o DELETE revogado);
3. no UPDATE, `id`, `tenant_id`, `user_id`, `papel`, `convidada_por` e `created_at` fixos para todo papel (42501 antes da
   RLS: `IMUTAVEIS` no teste de isolamento);
4. paciente, público e conta → `RETURN NEW` sem ler nada (a RLS da própria tabela recusa, para o `violaRlsDe` do teste de
   isolamento ver a recusa da política);
5. sessão `nutri`: no INSERT, linha de outro consultório → `RETURN NEW` sem ler a conta (a RLS recusa sem dizer de quem é o
   `user_id`); no próprio, `convidada_por := app_current_user()`, desativação nula e a conta tem de ser `recepcao` do mesmo
   consultório (senão 42501); no UPDATE, desativar grava `desativada_em` (`clock_timestamp()`) e `desativada_por` (a usuária
   da sessão), reativar limpa, e a desativação já registrada não muda (o módulo nunca reenvia `desativada_em` lida do banco).

O limite de 3 pessoas ativas não é do banco: é do módulo, sob a trava do consultório (RN-499, RN-503). A `0134` também
mexe em tabelas existentes, só por expansão (RNF-486: a imagem anterior roda sobre o banco novo, `docs/operacao/recepcao.md`):
`user.ultimo_acesso_em`, os CHECKs `user_app_role_valido` (com `recepcao`) e `user_recepcao_com_tenant`, e `invites_tipo_valido`
e `invites_alvo` com o convite `recepcao` (§2.5.3). Testes: `src/db/recepcao-banco.test.ts` (`describe` "CHECKs de user e
invites" e "equipe_membros", `:153`, `:188`) e `test/isolamento.test.ts` (fábrica que cria o `user` de recepção no mesmo
comando, num CTE; `SEM_DELETE`, `DELETE_REVOGADO` e `IMUTAVEIS`).
### 2.5.14 Mensagens e recados (`mensagens.ts`, Plano 25)

As sete tabelas vieram no PR 1 (fundação, sem nada visível), nas migrations `0132_mensagens` (gerada) e
`0133_rls_mensagens` (custom) — em produção desde 24/11/2026 (#70, `c5a4050`); o PR 2 não tem migration. Uso
pelo módulo em [§5.14](05-agenda-portal-conteudo.md#514-mensagens-e-recados-plano-25-pr-2); listas de valores em
`src/db/schema/mensagens.ts:7-13` (`AUTORES_CHAT`, `STATUS_ANEXO`, `TIPOS_ANEXO`, `FORMAS_TCLE`, `LADOS_LEITURA`,
`RISCOS_CHAT`, `TIPOS_FILTRO_RECADO`).
### 2.5.14 Questionário, recordatório e metas (`questionarios-metas.ts`, Plano 27, PR 1)

O PR 1 do Plano 27 (P27-01a a P27-01d, e a P27-01f do code review) é **só banco**: tabelas, RLS, gatilhos, guardas,
isolamento e semente. O PR 2 (P27-02 a P27-06b, **sem migration**) trouxe o módulo do questionário pré-consulta, que usa
`questionario_envios` e as colunas novas de `anamnesis_templates` ([§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2)).
O PR 3 (P27-07a a P27-08, também **sem migration**) trouxe as metas, que usam `metas_modelos` (a biblioteca, só a sessão
`nutri`), `metas_paciente` (a equipe dá, edita e encerra; o paciente só lê, pela projeção do módulo) e `metas_registros`
(o paciente com login grava; a equipe só lê) ([§4.2.15](04-modulos-clinicos.md#4215-metas-do-paciente-plano-27-pr-3));
o recordatório 24 h chega no PR 4. Spec
`docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md` (v0.3, §9; decisões
QP-D1 a QP-D64); runbook `docs/operacao/questionario-metas.md` (§1, "Volta atrás" do PR 1; §2, o PR 2; §3, o PR 3).

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `questionario_envios` | `patient_id`, `appointment_id` (nulo no envio avulso), `modelo_id` (só informativo), `modelo_snapshot` (jsonb: a cópia do modelo que o paciente responde; editar ou arquivar o modelo não muda o envio), `origem` (`nutri`/`automatico`), `enviado_por` (sem FK), `enviado_em`, `expira_em`, `situacao` (`enviado`/`respondido`/`cancelado`/`expirado`), `respostas` (jsonb), `respondido_em`, `respondido_via` (`app`/`link`), `cancelado_em`, `cancelado_por`, `cancelado_motivo` (`nutri`/`consulta_cancelada`/`paciente_bloqueado`), `anamnese_id` (a anamnese para a qual as respostas foram copiadas, uma vez) | UNIQUE (`tenant_id`,`patient_id`,`id`); FKs compostas `NO ACTION` para `patients`, `appointments` (`tenant_id`,`patient_id`,`appointment_id`), `anamnesis_templates` (`tenant_id`,`modelo_id`) e `anamneses` (`tenant_id`,`patient_id`,`anamnese_id`, a `questionario_envios_anamnese_fk`); `MATCH SIMPLE`: com a coluna nula, a FK não é conferida; CHECKs `_snapshot_objeto`, `_origem_valida`, `_origem_coerente` (`nutri` ⇔ `enviado_por`), `_prazo` (`expira_em > enviado_em`), `_situacao_valida`, `_respostas_tamanho` (objeto de até 2.000.000 bytes), `_via_valida`, `_resposta_coerente`, `_motivo_valido`, `_cancelamento_coerente`, `_cancelado_pela_nutri` e `_anamnese_so_respondido`; índices únicos parciais `questionario_envios_um_por_consulta` (`tenant_id`,`appointment_id`) com consulta e situação `enviado`/`respondido` (alvo do `ON CONFLICT DO NOTHING` do envio automático, `UM_POR_CONSULTA` no schema) e `_uma_anamnese` (`anamnese_id`); `_paciente_idx` (`tenant_id`,`patient_id`,`enviado_em desc`) e `_abertos_idx` (`tenant_id`,`expira_em`) `WHERE situacao = 'enviado'` | 0134, 0135 |
| `recordatorios` | `patient_id`, `dia_relatado` (`date`), `dia_atipico`, `observacao` (1–2000), `criado_por` (sem FK; gravado pelo gatilho) | UNIQUE (`tenant_id`,`patient_id`,`id`); FK → `patients` `NO ACTION`; índice (`tenant_id`,`patient_id`,`dia_relatado desc`) | 0134 |
| `recordatorio_itens` | `id` **sem default** (gerado no cliente, como em `meal_items`), `recordatorio_id`, `refeicao` (as seis de `REFEICOES_DO_DIARIO` e `Outro`), `refeicao_nome` (só com `Outro`, 2–40), `horario` (`time`), `local` (2–60), `food_id`, `alimento_nome` (cópia do nome, 2–200), `quantidade_g` (0,1–5000), `medida` (jsonb), `medida_caseira_txt`, `nutrientes` (jsonb, congelados ao salvar), `descricao`, `ordem` | FK (`tenant_id`,`patient_id`,`recordatorio_id`) → `recordatorios` `ON DELETE CASCADE` (sem FK própria para `tenants`); `food_id` → `foods(id)` `ON DELETE RESTRICT` (FK simples, sem o tenant: o "Meu alimento" usado não se exclui, QP-D38); CHECK `recordatorio_itens_tipo` (item com alimento: nome e quantidade; item sem cadastro: só a descrição, 2–120) e os de tamanho; índices (`tenant_id`,`recordatorio_id`,`ordem`) e (`food_id`) | 0134 |
| `metas_modelos` | `titulo` (3–80), `como_fazer` (1–300), `categoria` (`agua`/`alimentacao`/`atividade`/`sono`/`habitos`/`outra`), `lembrete_sugerido` (`agua`/`refeicoes`/`suplemento`/`livre`, os tipos do Plano 17), `arquivado_em` | UNIQUE (`tenant_id`,`id`); índice único parcial `metas_modelos_titulo_unico` (`tenant_id`, `lower(titulo)`) entre os não arquivados | 0134 |
| `metas_paciente` | `patient_id`, `modelo_id` (só informativo, sem FK), `titulo`, `como_fazer`, `categoria`, `lembrete_sugerido` (os mesmos CHECKs dos modelos), `inicio` e `fim` (`date`), `situacao` (`ativa`/`alcancada`/`encerrada`), `encerrada_em`, `criado_por` (sem FK; gravado pelo gatilho) | UNIQUE (`tenant_id`,`patient_id`,`id`); FK → `patients` `NO ACTION`; CHECKs `_fim_faixa` (`fim` entre `inicio` e `inicio + 365`), `_situacao_valida` e `_encerramento_coerente` (`ativa` ⇔ `encerrada_em` nulo); índice parcial `metas_paciente_ativas_idx` | 0134 |
| `metas_registros` | `patient_id`, `meta_id`, `dia` (`date`), `cumprida`, `registrado_em`, `atualizado_em` | FK (`tenant_id`,`patient_id`,`meta_id`) → `metas_paciente` `NO ACTION`; índice único `metas_registros_um_por_dia` (`tenant_id`,`meta_id`,`dia`; alvo do `ON CONFLICT … DO UPDATE` do mesmo dia) e `metas_registros_meta_idx` | 0134 |

**A custom `0135_rls_questionario_recordatorio_metas`.** Abre com a FK `questionario_envios_anamnese_fk` (`0135:6-7`):
na gerada, o drizzle-kit cria o UNIQUE novo de `anamneses` (tabela que já existia) **depois** das FKs, e a migration
falharia com 42830; ao regenerar o PR sobre a `main`, ela continua na custom. Depois: `app_enable_tenant_rls` e
`app_enable_patient_rls` nas cinco tabelas com titular, `app_enable_staff_only` em `metas_modelos` e, agora, em
`anamnesis_templates` (QP-D25), `app_enable_audit` com as entidades da §2.8.2, `app_allow_paciente_escrita`
(`questionario_envios` `update`; `metas_registros` `insert`, `update`), `REVOKE DELETE, TRUNCATE` em
`questionario_envios`, `recordatorios`, `metas_paciente` e `metas_registros` (QP-D17: nada se apaga; o envio se cancela
ou expira, o recordatório se edita, a meta se encerra), as políticas `paciente_recordatorio_com_conta` e
`paciente_meta_registro_com_conta` (§2.6.5), as funções de fuso `app_dia_no_fuso` e `app_hoje_do_tenant` (`0135:88-106`,
§2.6.8) e os sete gatilhos abaixo. Nenhuma migração de dados, nenhum `DISABLE TRIGGER`: é expansão (as colunas novas de
`anamnesis_templates` têm default ou são anuláveis).

**Padrão dos gatilhos (QP-D35; `0135:108-111`).** O UPDATE sem mudança passa para todo papel (o teste de isolamento o
usa). Tenant de fora da sessão (e, para o paciente, titular de outro) e papel que não é dono da operação (`publico`,
`conta`, `recepcao`; o paciente onde ele não grava) → `RETURN NEW`: a recusa vem da RLS da própria tabela, com a mensagem
que o teste de isolamento espera (`violaRlsDe`). O 42501 do gatilho vem só depois. O contexto vazio (`''`: migration,
semente, fábrica) não tem tenant na sessão: para ele o `tenant_id` é coluna fixa, e as regras valem como escritas
(decisão da revisão da T1b). Todas as funções têm `SET search_path = public, pg_temp` e nomes com `public.`.

| Gatilho (função) | Momento | Regras |
|---|---|---|
| `questionario_envios_regras` (`app_questionario_envios_regras`, `0135:149-342`) | BEFORE INSERT OR UPDATE | **INSERT** só `nutri`, `worker` e contexto vazio; titular lido `FOR KEY SHARE` e só `ativo` não anonimizado (senão 42501, RN-533); `nutri`: `origem = 'nutri'` e `enviado_por` = a usuária da sessão; `worker` e contexto vazio: `origem = 'automatico'`, sem autora; na `nutri` e no `worker`, com consulta, a consulta é lida `FOR KEY SHARE` depois do titular (QP-D33) e `solicitada` (pedido do paciente ainda não confirmado, Plano 23) ou `cancelada` → 42501 (P27-01g, defesa em profundidade; o módulo já recusa); nasce `enviado`, sem resposta, cancelamento ou anamnese; na `nutri` e no `worker`, `enviado_em` e `created_at` := `clock_timestamp()` (o valor mandado não vale) e prazo nulo ou que não vem depois do envio → 42501 antes do CHECK (P27-01d); o contexto vazio grava o que mandou (semente). **UPDATE**, para todos: `id`, `tenant_id`, `patient_id`, `modelo_id`, `modelo_snapshot`, `origem`, `enviado_por`, `enviado_em` e `created_at` fixos; `respostas`, `respondido_em` e `respondido_via` não mudam depois de gravados. **Paciente** (com e sem login): só `enviado` → `respondido` e só as colunas da resposta; `respondido_via` fora de `app`/`link` (ou nulo) e respostas nulas → 42501 antes do CHECK (P27-01c); antes de `expira_em` (relógio do banco); `app` só com login e `link` só sem; titular `ativo` e não anonimizado (`FOR KEY SHARE`); `respondido_em` := `clock_timestamp()`. **`nutri`**: cancela o envio aberto em nome da própria usuária, com motivo `nutri` ou, com o titular já `bloqueado`, `paciente_bloqueado`, e `cancelado_em` do relógio; liga `anamnese_id` uma vez, num envio `respondido`, sem mudar mais nada. **`worker`** (e contexto vazio), só com o envio `enviado`: expira (com `expira_em` vencido ou o início da consulta já passado); cancela pela consulta `cancelada` (`consulta_cancelada`, sem autora, `cancelado_em` do relógio; QP-D59); realinha `expira_em` ao início da consulta (remarcação ou consulta movida, RN-535; a consulta de destino tem de ser do mesmo paciente e nem `solicitada` nem `cancelada` (P27-01d, P27-01g), e o prazo novo tem de vir depois do envio — os dois com 42501 antes do CHECK, P27-01d). Qualquer outro caso: 42501 |
| `recordatorios_regras` (`app_recordatorios_regras`, `0135:351-390`) | BEFORE INSERT OR UPDATE | `worker` no próprio tenant → 42501 (nenhum fluxo do worker grava recordatório, e o papel `worker` também roda no processo web; QP-D59); no UPDATE, `id`, `tenant_id`, `patient_id`, `criado_por` e `created_at` fixos; na sessão `nutri`, titular lido `FOR KEY SHARE`: `bloqueado` ou anonimizado → 42501 no INSERT e no UPDATE (o bloqueio congela o prontuário; `arquivado` segue, RN-540, P27-01d); INSERT da `nutri`: `criado_por` := a usuária da sessão |
| `recordatorio_itens_colunas_fixas` (`0135:394-409`) | BEFORE UPDATE | `id`, `tenant_id`, `patient_id` e `recordatorio_id` fixos (42501): o item nunca muda de recordatório nem de paciente |
| `recordatorio_itens_sem_worker` (`0135:416-440`) | BEFORE INSERT OR UPDATE OR DELETE | O `worker` no próprio tenant → 42501 no INSERT, no UPDATE com mudança e no DELETE, como na mãe (P27-01c); os outros papéis e o contexto vazio seguem |
| `recordatorio_itens_titular_ativo` (`0135:448-480`) | BEFORE INSERT OR UPDATE OR DELETE | Na sessão `nutri`, titular lido `FOR KEY SHARE`: `bloqueado` ou anonimizado → 42501 no INSERT, no UPDATE com mudança e no DELETE do item, como na mãe (o bloqueio congela o prontuário; `arquivado` segue, RN-540; P27-01f, code review do #68). UPDATE sem mudança, tenant de fora e titular de fora seguem (a RLS e a FK para a mãe decidem); os outros papéis (o `worker` fica com `recordatorio_itens_sem_worker`) e o contexto vazio seguem |
| `metas_paciente_regras` (`app_metas_paciente_regras`, `0135:494-562`) | BEFORE INSERT OR UPDATE | **Sem ramo de paciente** (QP-D34: o paciente só lê, e nunca recebe `update` nesta tabela). Só a `nutri` e o contexto vazio gravam; `worker` no próprio tenant → 42501 (a meta "terminada" é derivada na leitura, QP-D55). UPDATE: `id`, `tenant_id`, `patient_id`, `criado_por`, `created_at` fixos; `inicio` fixo depois do primeiro registro; `ativa` → `alcancada`/`encerrada` sem volta, com `encerrada_em` := `clock_timestamp()`; meta terminada não muda mais nada (só `updated_at`; RN-546, P27-01d); `encerrada_em` numa meta `ativa` → 42501 antes do CHECK. INSERT da `nutri`: nasce `ativa`, sem `encerrada_em`, `criado_por` := a usuária da sessão. Na `nutri`, titular `FOR KEY SHARE`: anonimizado → 42501 em tudo; `bloqueado` → 42501, salvo o `ativa` → `encerrada` sem outra coluna (o UPDATE do bloqueio no `atenderPedidoExclusao` do PR 3, RN-550) |
| `metas_registros_regras` (`app_metas_registros_regras`, `0135:572-633`) | BEFORE INSERT OR UPDATE | Só o paciente (com login, pela política) grava; `nutri` e `worker` no próprio tenant → 42501; contexto vazio passa. Paciente: titular `FOR KEY SHARE`, `ativo` e não anonimizado; depois a meta **sem trava** (a sessão de paciente não enxerga a linha num `FOR SHARE`, porque não tem `update` em `metas_paciente`: a trava do titular é que serializa com "Encerrar"/"Editar", QP-D33/QP-D34): do próprio paciente, `ativa`, com `dia` entre `inicio` e `coalesce(fim, dia)` e `dia` = hoje ou ontem no fuso do tenant (`app_hoje_do_tenant()`, RN-547); no UPDATE (o `ON CONFLICT … DO UPDATE` do mesmo dia) só `cumprida` muda; `registrado_em` (INSERT) e `atualizado_em` := `clock_timestamp()` |

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `chat_conversas` | `patient_id`, `liberada_em`, `liberada_por`, `tcle_forma` (`termo_assinado`/`aceite_escrito`), `liberada_nome`, `liberada_crn` (CH-D74), `pausada_em`, `pausada_por`, `pausada_nome`, `pausada_crn`, `created_at`, `updated_at` | Uma por paciente (`chat_conversas_paciente_unique`, `tenant_id`,`patient_id`), alvo das FKs das mensagens e do marcador; FK → `patients` `NO ACTION`; `liberada_por`/`pausada_por` sem FK (como `audit_log.actor_user_id`); CHECK `chat_conversas_liberacao` (os cinco campos da liberação juntos), `chat_conversas_tcle_forma_valida`, `chat_conversas_pausa` (os quatro da pausa juntos) e `chat_conversas_pausa_so_liberada` | `0127` |
| `chat_mensagens` | `patient_id`, `autor` (`nutri`/`paciente`), `autor_user_id` (sem FK), `autor_nome`, `autor_crn` (carimbo), `texto`, `recado_id`, `duvida_em`, `risco`, `anexo_status` (`sem_anexo` → `processando` → `pronto`/`falhou` → `removido`, CH-D41), `anexo_path`, `anexo_original_path`, `anexo_tipo`, `anexo_nome`, `anexo_bytes`, `criada_em` (`default clock_timestamp()`), `updated_at` | FK (`tenant_id`,`patient_id`) → `chat_conversas` e (`tenant_id`,`recado_id`) → `recados`, `NO ACTION`; `anexo_path`/`anexo_original_path` com FK `NO ACTION` para `stored_files (caminho)`, `UNIQUE` e o prefixo do tenant e do tipo (`<tenant>/chat_anexo/…`, `<tenant>/chat_anexo_original/…`); CHECKs de texto (1 a 2.000 por `char_length(btrim)`), conteúdo (texto ou anexo), carimbo (obrigatório na `nutri`, nulo no paciente), PDF só da nutricionista, recado só texto da `nutri`, dúvida só da `nutri`, risco só do paciente, nome do anexo só da `nutri` (1 a 120), `pronto` com caminho, `processando` com original (salvo PDF), `sem_anexo` e `removido` sem caminho (CH-D60); índices `chat_mensagens_conversa_idx` (`tenant_id`,`patient_id`,`criada_em`,`id`), `_do_paciente_idx` (parcial, `autor = 'paciente'`), `_recado_idx` e `_processando_idx` (parciais) | `0127` |
| `chat_leituras` | PK (`tenant_id`,`patient_id`,`lado`), `lado` (`consultorio`/`paciente`), `lida_ate`, `updated_at` | FK → `chat_conversas` `NO ACTION`; CHECK `chat_leituras_lado_valido` | `0127` |
| `chat_configuracoes` | `tenant_id` (PK), `horario_ativo` (padrão `false`), `updated_at` | Uma linha por consultório | `0127` |
| `chat_avisos_nutri` | `tenant_id` (PK), `aviso_email` (padrão `true`), `aviso_nutri_em` (marca do último e-mail à nutricionista), `updated_at` | Uma linha por consultório; nasce na configuração ou em `app_chat_aviso_nutri_devido` (CH-D70: fora de `chat_configuracoes`, que o paciente lê — pela data da marca ele saberia que outro paciente escreveu) | `0127` |
| `chat_horarios` | `dia_semana` (0 = domingo … 6), `inicio_min`, `fim_min` (minutos do dia no fuso do consultório) | CHECK `chat_horarios_dia_valido` e `chat_horarios_faixa_valida` (0 a 1440, múltiplos de 15, início antes do fim); `EXCLUDE USING gist (tenant_id WITH =, dia_semana WITH =, int4range(inicio_min, fim_min) WITH &&)` na custom (o Drizzle não o escreve); até 3 por dia no módulo | `0127`, `0128` |
| `recados` | `texto`, `filtro` (jsonb com `tipo`), `filtro_rotulo`, `destinatarios`, `autor_nome`, `autor_crn`, `criado_por` (sem FK), `criado_em` (`default clock_timestamp()`) | `UNIQUE (tenant_id, id)`, alvo da FK das cópias; CHECK de texto (1 a 1.000), `recados_filtro_valido` (`coalesce(filtro ->> 'tipo', '')` em `todos`/`etiquetas`/`local`), rótulo (1 a 300) e destinatários positivos; índice `recados_tenant_criado_idx`. Sem tela no PR 2; telas e envio no PR 3 ([§5.14.15](05-agenda-portal-conteudo.md#51415-recados-plano-25-pr-3-us-448-rn-462-rn-463-rn-456-rn-453-ch-d16-a-ch-d18-ch-d42-ch-d83)) | `0127` |

A `0127` também amplia três CHECKs (expansão, nunca contração, spec §9.9): `notifications_tipo_valido` (+ `chat_mensagem`,
`recado`), `stored_files_tipo_valido` (+ `chat_anexo`, `chat_anexo_original`) e `ia_nutri_mensagens_resolucao`
(+ `respondida`, usada no PR 3).

A `0128` traz, nesta ordem: `app_enable_tenant_rls` nas sete; `app_enable_patient_rls` em `chat_conversas`,
`chat_mensagens` e `chat_leituras`; `app_enable_staff_only` em `chat_avisos_nutri` e `recados`; `app_enable_audit` de
`chat_conversas` (entidade `chat_conversa`) e `chat_mensagens` (`chat`); `app_allow_paciente_escrita` de `chat_mensagens`
(`insert`) e `chat_leituras` (`insert`, `update`) com as políticas RESTRICTIVE `paciente_chat_envio` (`:50`: autor
`paciente` em nome da própria conta, sem recado, dúvida, anexo convertido nem nome de anexo, `anexo_status` `sem_anexo` ou
`processando`, o original — se houver — um `chat_anexo_original` do mesmo paciente, conversa liberada e não pausada e
titular ativo e não anonimizado, tudo por `EXISTS` sob a RLS da própria sessão) e `paciente_leitura_propria_insert`/`_update`
(`:72`, `:75`); a RESTRICTIVE `paciente_com_conta` (`FOR ALL`, `app_current_role() IS DISTINCT FROM 'paciente' OR
app_current_user() IS NOT NULL`) nas cinco `chat_*` com paciente ou lidas por ele (`:81-99`; molde
`patient_cadastro_paciente_com_conta`, CH-D47); a `paciente_arquivo_insert` de `stored_files` refeita com
`chat_anexo_original` (`:103-106`); os `REVOKE`/`GRANT` (`:109-122`); o `EXCLUDE` (`:125`); os quatro gatilhos BEFORE
(`app_chat_conversas_regras`, `:152`; `app_chat_mensagens_regras`, `:263`; `app_chat_leituras_regras`, `:398`;
`app_recados_regras`, `:438`) e as três funções `SECURITY DEFINER` (§2.6.8). Os gatilhos devolvem `NEW`, antes de ler
qualquer tabela, onde a RLS já recusa (outro tenant, outro paciente, `publico`, `conta` e a sessão de paciente onde a
política a nega), para os testes negativos do isolamento verem a recusa da política da própria tabela; o contexto vazio
(migration, semente sem `withTenant`) passa, e papel fora da lista fechada (`nutri`, `paciente`, `worker`, `publico`,
`conta`) recebe o `42501` do gatilho — falha fechada, que hoje inclui a `recepcao` do Plano 26 enquanto ele não estiver
na `main` (CH-D57, CH-D71). Testes do banco em
`src/modules/mensagens/banco.test.ts`; as funções, em `src/db/migrate-owner.test.ts` (§2.6.8).
A `0135` (`drizzle/0135_rls_prescricao_modelos.sql`, custom): `app_enable_tenant_rls` + `app_enable_staff_only` nas duas;
nenhuma em `PUBLICO_LIBERADO`, `PACIENTE_ESCREVE` ou `AUDIT_EXCEPTIONS` (sem `patient_id`, sem auditoria). Listas: as duas em
`STAFF_ONLY` (`src/db/rls-guard.ts`) e em `FABRICAS` de `test/isolamento.test.ts` (o item salvo da fábrica é um suplemento
válido, por causa do CHECK de coerência). Os tetos (300 itens e 100 modelos por consultório) e a unicidade são conferidos
pelo módulo sob `pg_advisory_xact_lock` (`src/modules/documentos/modelos.ts`); o índice único é a última defesa. Testes do
banco em `src/modules/documentos/banco-modelos.test.ts`; o módulo em [§9.12.5](09-documentos-assinados.md#9125-itens-salvos-e-modelos-de-prescrição-t10a-t10b-us-379-rn-393-rn-394-ep-d29-ep-d30).
A solicitação de exames não tem tabela própria: é um tipo de `signed_documents` (CHECKs `signed_documents_tipo_valido` e
`document_verifications_tipo_valido` ampliados na `0127`, PR 1, EP-D49).

Plano 25, PR 3 (anexos, "Responder na conversa" e recados; branch `plano-25-pr3` em `c6cd334e`, 24/11/2026): **sem
migration**; usa o que o PR 1 deixou pronto. `chat_anexo` e `chat_anexo_original` entram em `TipoDeArquivo` e
`TIPOS_DO_PACIENTE` (`src/modules/plataforma/armazenamento.ts:16-25`); a foto do paciente usa a
`paciente_arquivo_insert` refeita na `0133` (o motivo de `PACIENTE_ESCREVE.stored_files` cita a conversa,
`src/db/rls-guard.ts:200`) e a `paciente_chat_envio` (`processando` com o original do próprio paciente). A conversão
leva a mensagem a `pronto` com o `anexo_path` (o gatilho `chat_mensagens_regras` confere a amarra ao `stored_files` do
mesmo paciente e tipo, CH-D60) e `app_chat_soltar_anexo` solta o original — também no job e na varredura, não só na
anonimização. A resolução `respondida` de `ia_nutri_mensagens` passa a ser gravada (`marcarRespondida`, em nome da
usuária; o gatilho `ia_nutri_mensagens_regras` não mudou). Os recados gravam `recados` e as cópias em `chat_mensagens`
(com `recado_id`) e criam conversas sem liberação. Duas travas consultivas novas, sempre o primeiro comando da transação:
`pg_advisory_xact_lock(hashtext('chat-anexos-tenant'), hashtext(tenantId))` (os 100 anexos do dia por consultório,
dentro do `antesDaReserva` de `salvarArquivo`) e `pg_advisory_xact_lock(hashtext('recados-tenant'), hashtext(tenantId))`
(os 10 recados do dia). Ordem de travas do recado: `recados-tenant` → pacientes `FOR SHARE` em ordem de id → conversas
(`INSERT … ON CONFLICT DO NOTHING`, depois `FOR NO KEY UPDATE` em ordem de paciente) → cópias → `notifications`
pendentes `FOR UPDATE` em ordem de id. Detalhe em [§5.14.12](05-agenda-portal-conteudo.md#51412-anexos-da-nutricionista-e-foto-do-paciente-plano-25-pr-3-us-441-us-443-rn-447-rn-454-rn-455-ch-d60-ch-d78-ch-d80)
a §5.14.15.
**Ordem de travas.** Envio: paciente → envio → consulta (RN-559; a consulta é lida `FOR KEY SHARE`). Registro de meta:
titular `FOR KEY SHARE` antes da meta, e a meta sem trava (QP-D33, QP-D34; `registrarMeta`, `src/modules/metas/paciente.ts:160`).
Atribuir, editar e encerrar meta travam o paciente `FOR UPDATE` (`carregarPacienteParaEscrita`) antes de ler ou gravar a
meta; o limite de 8 vigentes é contado sob essa trava (o banco não tem contador). Na exclusão atendida (PR 3, RN-550), as
metas vão a `encerrada` num UPDATE próprio depois do dos envios, sem trava de linha prévia: paciente → consultas futuras →
tenant → envios → metas (`src/modules/pacientes/lgpd.ts:207-221`). Na sessão `nutri`, os gatilhos de
`recordatorios` e `metas_paciente` leem o titular `FOR KEY SHARE` **depois** de a linha estar travada pelo próprio
UPDATE: só a ordem do módulo (travar o paciente antes, QP-D33) evita o ciclo.

**Por que 42501 antes do CHECK.** O 23514 de um CHECK leva a linha inteira ("Failing row contains") ao log do Postgres
(regra 3), salvo quando a RLS está ativa para o papel que grava: aí o Postgres 16 omite a linha do `DETAIL`. O risco
fica com o dono e o migrator (o contexto vazio); por isso os gatilhos recusam antes, com 42501, o que a sessão consegue
mandar errado (via e respostas, prazo, data de encerramento).

Testes do banco em `src/modules/questionarios/banco.test.ts`, `src/modules/metas/banco.test.ts` e
`src/modules/recordatorio/banco.test.ts` (93 chamadas `it(`); as funções de fuso, o REVOKE/GRANT e o registro de meta pelo
gatilho sob `FORCE RLS` em `src/db/migrate-owner.test.ts` (caso "Plano 27"); os rótulos e o Histórico em
`src/modules/plataforma/audit.test.ts`; o isolamento em `test/isolamento.test.ts` ([§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts)).
### 2.5.15 Avaliação física (`avaliacao-fisica.ts`, Plano 21)

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `anthropometry_files` | `patient_id`, `anthropometry_id`, `tipo` (`foto`/`anexo`/`laudo_equipamento`), `posicao` (`frente`/`direita`/`esquerda`/`costas`/`livre`, só na foto), `arquivo_path`, `formato` (`jpg`/`png`/`pdf`; a foto é sempre `jpg`), `bytes`, `concordancia_em` e `concordancia_por` (só na foto), `criado_por`, `created_at` | FK (`tenant_id`,`patient_id`) → `patients` e FK tripla (`tenant_id`,`patient_id`,`anthropometry_id`) → `anthropometry`, as duas `NO ACTION`; FK `arquivo_path` → `stored_files.caminho` `NO ACTION` e UNIQUE `anthropometry_files_arquivo_unique`; CHECKs `_tipo_valido`, `_posicao_valida`, `_posicao_so_foto`, `_formato_valido`, `_foto_jpg`, `_bytes_positivo`, `_concordancia_so_foto` (foto ⇔ concordância) e `_concordancia_par` (data e autora juntas); índices únicos parciais `anthropometry_files_posicao_unica` (uma foto por posição) e `anthropometry_files_laudo_unico` (um laudo por avaliação) | 0124 |
| `anthropometry_versoes` | `patient_id`, `anthropometry_id`, `versao` (`smallint` ≥ 1), `dados` (jsonb objeto: o OLD das 20 colunas de `COLUNAS_DA_VERSAO`, `antropometria-constantes.ts:443`, com os nomes do banco), `justificativa` (5–500), `alterado_por`, `alterado_em` | FK tripla → `anthropometry` **`ON DELETE CASCADE`** (as versões saem com a avaliação); FK → `patients` `NO ACTION`; UNIQUE (`anthropometry_id`,`versao`) | 0124 |

Fonte: `src/db/schema/avaliacao-fisica.ts:15-100`; as colunas novas de `anthropometry`, em `src/db/schema/pacientes.ts` (§2.5.4).

**Gasto energético 2 (Plano 21, PR 3).** `energy_calcs` ganha, na migration gerada `0157_gasto_energetico_2` (sem custom:
a RLS e a auditoria são da `0024`): `tmb` e `fator_atividade` sem `NOT NULL` (EER), `nivel_atividade`, `mlg_kg`
(`numeric(5,2)`, 10 a 200), `mlg_metodo`, `anthropometry_id` e `mlg_anthropometry_id` (sem FK: ligação informativa, o
cálculo é um retrato), `peso_estimado`, `altura_estimada`, `atividades` (jsonb array ≤ 10, `jsonbSeguro`), `fator_injuria`
(1,00 a 2,50) e `injuria_motivo`, `fase`, `idade_gestacional_dias`, `peso_desejado_kg`, `prazo_dias`, `energia_objetivo`
(`numeric(12,6)`) e `versao_formula`; CHECKs `energy_calcs_eer_*`, `_mlg*`, `_atividades`, `_injuria*`, `_fase_valida`,
`_gestacao_ig`, `_gestante_eer_2005`, `_objetivo`, `_versao_formula_valida` e o `_formula_valida` ampliado, todos aceitando
a linha antiga (*expand*, CS-335). Como SQL extra no fim do mesmo arquivo, o gatilho `energy_calcs_imutavel` (função
`app_energy_calcs_imutavel`, `SET search_path = public, pg_temp`): qualquer UPDATE que mude a linha dá 42501 para todo
papel; o UPDATE sem efeito passa; `energy_calcs` entra em `IMUTAVEIS` de `test/isolamento.test.ts`. O número `0157` é o
que o `db:generate` deu sobre a `main` de 06/12/2026.

**Migrations (números provisórios).** O PR 1 do Plano 21 tem uma migration gerada, `0124_avaliacao_fisica` (tabelas, colunas e
CHECKs), e uma custom, `0125_rls_avaliacao_fisica` (RLS, `staff_only`, auditoria, `REVOKE`, a política `paciente_arquivos`
recriada, os gatilhos e a função da anonimização). O PR 2 não tem migration. Os números valem só neste branch: a `main` já
usa `0124`–`0125` para o `patient_cadastro` do Plano 18 (PR #56), e o §5 de `docs/operacao/sessoes-paralelas.md` gera de
novo a migration e recria a custom antes do PR (nada é reservado). Duas edições à mão precisam ser refeitas a cada geração:
o UNIQUE `anthropometry_tenant_paciente_id_unique` vem **antes** das FKs `anthropometry_files_avaliacao_fk` e
`anthropometry_versoes_avaliacao_fk` (gerado depois, a migration falha com 42830; comentário em
`drizzle/0124_avaliacao_fisica.sql`), e a política `paciente_arquivos` da custom é a da `main` do momento mais os dois tipos
novos (a última migration que recria a política vence; `drizzle/0125_rls_avaliacao_fisica.sql:31-43`). Nenhuma migration de
dados e nenhum `DISABLE TRIGGER`: as linhas antigas ficam com `metodo_composicao` e `fase` nulos (sem *backfill*) e quem lê
decide por `metodoDaAvaliacao`/`faseDaAvaliacao` ([§4.7](04-modulos-clinicos.md#47-avaliação-física-plano-21-prs-1-e-2)).

**A versão exigida na mesma transação (AF-D57, RN-342).** `app_anthropometry_colunas_fixas` (BEFORE UPDATE de
`anthropometry`, `drizzle/0125_rls_avaliacao_fisica.sql:64-121`), no molde de `app_fin_lancamentos_regras` (0123), roda nesta ordem:

1. `id`, `tenant_id`, `patient_id`, `consultation_id` e `created_at` fixos para todo papel → 42501 (antes do `WITH CHECK` da
   RLS; por isso `anthropometry` está em `IMUTAVEIS` do teste de isolamento).
2. A mudança é detectada **por diferença** (`to_jsonb(NEW) − to_jsonb(OLD)`, sem `updated_at` e sem `imc`, a coluna gerada),
   não por lista: uma coluna clínica criada por um plano futuro também não muda sem versão. Sem mudança, o UPDATE passa e
   `updated_at` fica (o UPDATE sem efeito do teste de isolamento).
3. Exceção da anonimização (AF-D48), só com tudo junto: contexto `worker`, o marcador local `app.avaliacao_anonimizando = '1'`
   (ligado só por `app_anonimizar_avaliacoes`), o titular `bloqueado`, ainda não anonimizado e com o prazo vencido no fuso do
   consultório, e `observacao` indo a nula como **única** mudança. O gatilho não confia no marcador (qualquer sessão liga um
   GUC local) e confere o resto.
4. Na sessão `nutri` do próprio tenant, titular bloqueado ou anonimizado → 42501 (`FOR KEY SHARE` no paciente; revisão da
   T1a, molde da 0123). Outros papéis e outro tenant não leem nada aqui: a recusa, quando houver, é da RLS ou do passo 5.
5. Fora da exceção, exige em `anthropometry_versoes` uma linha desta avaliação com a `versao` **máxima** e
   `alterado_em >= transaction_timestamp()` — gravada nesta transação; sem ela → 42501. O `updated_at` sai do relógio do
   banco (`clock_timestamp()`): o valor mandado pelo UPDATE não vale (concorrência otimista, RN-342).

`editarAntropometria` (`src/modules/pacientes/antropometria.ts:612`) grava, na mesma transação e depois das travas, a versão
`max + 1` com o OLD e a justificativa e só então o UPDATE ([§4.7](04-modulos-clinicos.md#47-avaliação-física-plano-21-prs-1-e-2)).
Limite conhecido (backlog T1a-01): o passo 5 olha o relógio do início da transação, então a versão gravada por **outra**
transação já confirmada depois desse instante também satisfaz o gatilho; a proteção contra a edição concorrente é a trava
`FOR UPDATE` da avaliação e a conferência do `updatedAt` no módulo.

**Arquivos (RN-347, RN-348, AF-D55, AF-D62).** `app_anthropometry_files_regras` (BEFORE INSERT, `:137-181`) segue a ordem da
0123, porque o BEFORE roda antes do `WITH CHECK` da RLS: contexto vazio ou `worker` → 42501; outro papel que não `nutri` →
devolve a linha **sem ler nada** (paciente, público e conta são recusados pela RLS da própria tabela, com a mensagem dela);
outro tenant → idem (a `tenant_isolation` recusa). Só então: `criado_por`, `created_at` e, quando o módulo mandou a
concordância preenchida, `concordancia_por`/`concordancia_em` pela sessão e pelo relógio do banco; titular bloqueado ou
anonimizado → 42501; o arquivo apontado tem de ser do mesmo tenant, do mesmo paciente e do tipo certo (`avaliacao_foto` para
foto, `avaliacao_anexo` para anexo e laudo) — um ponteiro errado faria a anonimização de um titular apagar o arquivo de
outro. `app_anthropometry_files_imutavel` (`:184-194`) recusa qualquer UPDATE que mude algo (uma posição se troca excluindo
e incluindo). `app_anthropometry_files_sem_apagar` (`:200-226`) deixa apagar só a sessão `nutri` com o paciente `ativo` ou
`arquivado` (nunca bloqueado: no pedido de exclusão as fotos ficam, como prontuário) e o `worker` com o titular bloqueado e
o prazo vencido (a anonimização) ou já anonimizado (a rede de segurança); o resto, inclusive o contexto vazio, → 42501.

**Versões só de inclusão (RN-343, AF-D55).** `app_anthropometry_versoes_regras` (BEFORE INSERT, `:232-257`) grava
`alterado_por = app_current_user()` e `alterado_em = clock_timestamp()` para qualquer papel e, só na sessão `nutri` do
próprio tenant, recusa o titular bloqueado ou anonimizado. `UPDATE`, `DELETE` e `TRUNCATE` revogados de `nutri_app_role`:
as versões saem só pela cascata da FK (as ações referenciais rodam como dono da tabela, sem a RLS forçada nem o `REVOKE`;
precedentes `exam_submission_files` e `lembretes_rotina_envios`), sem gatilho de profundidade.

**Política `paciente_arquivos` (AF-D58).** Recriada na `0125` (`:34-43`) a partir da da `0102`: a sessão de paciente também
não vê as linhas `avaliacao_foto` e `avaliacao_anexo` de `stored_files` — nem quantas existem, nem quando entraram, nem o
caminho. As duas tabelas novas são `staff_only` (em `STAFF_ONLY`, `src/db/rls-guard.ts:121-122`), sem nada em
`PUBLICO_LIBERADO` nem em `PACIENTE_ESCREVE`: o titular recebe fotos, anexos e versões só pela exportação.

**Anonimização (AF-D48, RN-352).** `app_anonimizar_avaliacoes(uuid)` (`SECURITY DEFINER`, `:268-299`, §2.6.8) troca a
justificativa de cada versão por "Texto removido na anonimização." (dentro dos 5 a 500 caracteres do CHECK), tira a chave
`observacao` de `dados` e anula `anthropometry.observacao`; a avaliação, as versões com os valores clínicos e os cálculos
ficam. O marcador liga só durante os dois UPDATEs (desligado no fim, para não valer até o fim da transação).

Testes do banco: `src/db/avaliacao-fisica-schema.test.ts` (colunas e CHECKs, o gatilho da versão, as tabelas novas, as
políticas com a prova própria das tabelas em `COM_MAE`, a auditoria e a função) e `src/db/migrate-owner.test.ts` (a função
`SECURITY DEFINER` com o dono sem superusuário, como em produção).
### 2.5.12 Plano alimentar 2 (`biblioteca-plano.ts`, `plano-alimentar.ts`, `alimentos.ts`, Plano 19)
Migrations `0147`–`0156` (e a `0160_seed_usda`, do PR do seed; a `0161` e a `0162` são do Plano 21B, veja a §2.y), na ordem que o §5 de `docs/operacao/sessoes-paralelas.md` manda reaplicar ao regenerar:
| Migration | O que faz |
| `0147_plano19_plano_alimentar_2` (gerada, **editada à mão**) | As oito tabelas novas, as colunas novas de `foods`, `meal_plans` e `meals`, os CHECKs e índices. Entre o `ADD COLUMN` de `foods` e os CHECKs novos, o bloco marcado `-- Plano 19 (editado à mão)`: `ALTER TABLE "foods" NO FORCE ROW LEVEL SECURITY` → `UPDATE "foods" SET "fonte" = 'taco', "fonte_ref" = "taco_id"::text WHERE "tenant_id" IS NULL` → `FORCE` (`:118-126`, molde da `0042`). Só expansão: toda coluna nova tem default que a imagem antiga satisfaz (`foods.fonte DEFAULT 'propria'` permanente) |
| `0148`–`0153` `rls_<tabela>` | `app_enable_tenant_rls` + `app_enable_staff_only` em `referencias_nutrientes`, `refeicoes_modelo`, `refeicoes_modelo_itens`, `listas_substituicao`, `listas_substituicao_grupos` e `listas_substituicao_itens` (biblioteca do consultório, sem paciente, sem auditoria) |
| `0154`–`0155` `rls_<tabela>` | `plano_listas_substituicao` e `plano_conteudos`: `app_enable_tenant_rls` + `app_enable_patient_rls` + `app_enable_audit('<tabela>', 'plano_alimentar')` + a política RESTRICTIVE `paciente_sem_rascunho` (molde da `0045`: `EXISTS` em `meal_plans` com `status <> 'rascunho'`, em `USING` e `WITH CHECK`). Sem escrita do paciente (fora de `PACIENTE_ESCREVE`) |
| `0156_plano19_fks_dias_conteudos` (custom) | A função `app_dias_semana_validos(smallint[])` (`IMMUTABLE`, `SET search_path = pg_catalog, pg_temp`, porque vai num CHECK e passa pela restauração do backup; 1 a 7 valores de 0 a 6, em ordem crescente, sem repetição e sem nulo — `array_position(d, NULL) IS NULL` — e nunca devolve `NULL`) e o CHECK `meals_dias_validos`; as FKs `meal_plans_referencia_fk` `ON DELETE SET NULL (referencia_id)` e `plano_conteudos_conteudo_fk` `ON DELETE SET NULL (content_id)` (molde da `0082`, lista de colunas do PG 15+, porque `tenant_id` é `NOT NULL`); `DROP`/`CREATE` de `paciente_conteudo_visivel` com o ramo novo da RN-253 (§2.6.7) |
| `0160_seed_usda` (custom, **PR do seed**, Tarefa 12; depois da `0159` do Plano 21B) | Migration de dados: `ALTER TABLE "foods" NO FORCE ROW LEVEL SECURITY` → INSERT das 6622 linhas `usda` (14 comandos de 500) → `CREATE INDEX foods_busca_original_idx …` → `FORCE`. Nenhuma política nova em `foods`. Gerada por `pnpm seed:usda` a partir de `seeds/usda-alimentos.csv` ([§4.3.9](04-modulos-clinicos.md#439-seed-da-usda-plano-19-tarefa-12-rn-231-rnf-231)) |
| `referencias_nutrientes` | `nome` (1–80, único no tenant), `fonte` (2–300, obrigatória), `valores jsonb` (`{ chave: { meta?, maximo? } }`), carimbos | `UNIQUE (tenant_id, id)` (alvo da FK composta de `meal_plans`); CHECK `referencias_nutrientes_valores_objeto` |
| `refeicoes_modelo` | `nome` (1–60), `tipo` (CHECK com `TIPOS_DE_REFEICAO`), `horario`, `modo`, `descricao_livre`, `observacao` (≤ 2000), carimbos | `UNIQUE (tenant_id, id)`; índice `(tenant_id, tipo)` |
| `refeicoes_modelo_itens` | `refeicao_id`, `food_id`, `quantidade_g` (0,1–5000), `medida jsonb`, `substitui_item_id`, `ordem` | FK composta para a refeição em cascata; `food_id` **RESTRICT**; substituição para o principal da mesma refeição; CHECK `refeicoes_modelo_itens_nao_substitui_a_si` |
| `listas_substituicao` | `nome` (1–80, único no tenant), `orientacao` (≤ 1000), carimbos | `UNIQUE (tenant_id, id)` |
| `listas_substituicao_grupos` | `lista_id`, `nome` (1–60), `ordem` | FK composta em cascata |
| `listas_substituicao_itens` | `lista_id`, `grupo_id`, `food_id`, `quantidade_g` (0,1–5000), `medida jsonb`, `ordem` | FK composta para o grupo em cascata; `food_id` **RESTRICT** |
| `plano_listas_substituicao` | `patient_id` (nulo em modelo), `plan_id`, `lista_origem_id` (sem FK, informativo), `nome`, `orientacao`, `conteudo jsonb`, `copiada_em`, `ordem` | FKs compostas `(tenant_id, plan_id)` e `(tenant_id, plan_id, patient_id)` → `meal_plans` em cascata; CHECK `plano_listas_substituicao_conteudo_valido` (`jsonb_typeof = 'object'` e `octet_length(conteudo::text) <= 524288`, o pior caso de 20 grupos × 30 itens, spec §9.2 v0.3) |
| `plano_conteudos` | `patient_id` (nulo em modelo), `plan_id`, `content_id`, `titulo` (cópia, 1–120), `ordem` | UNIQUE `plano_conteudos_unique (plan_id, content_id)`; FKs para `meal_plans` como acima; `content_id` `SET NULL`; índice `(tenant_id, content_id) where content_id is not null` (a política de `contents` procura por ele) |
Testes: `src/db/plano19-banco.test.ts` (o INSERT de `foods` sem `fonte` da imagem antiga continua válido; CHECKs de
origem e de kcal até 1000; nenhuma política de escrita em `tenant_id` nulo; `dias_semana`; `staff_only` também com
`semConta`; ligado ao rascunho não vaza; ligação só no próprio plano; RN-12 ampliada; `referencia_id` só no rascunho;
lista cheia cabe; auditoria contada dentro do `withTenant` com controle positivo) e `src/db/migrate-owner.test.ts`
(preenchimento de `foods` pelo migrator sem superusuário). No isolamento (`test/isolamento.test.ts`), as oito em
`FABRICAS`, as filhas em `COM_MAE` e `listas_substituicao_grupos`, `listas_substituicao` e `refeicoes_modelo` no fim de
`ULTIMAS` (a cascata zeraria as linhas de B antes da contagem); as duas ligações nascem de um plano `arquivado` e
`plano_conteudos.content_id` nulo (FK anulável fica de fora, regra 9). `test/restauracao.test.ts` passou com o CHECK de
`app_dias_semana_validos` (17/11/2026).
**Auditoria.** As duas ligações gravam `audit_log` pelo gatilho, com a entidade `plano_alimentar`; as seis da biblioteca
não (sem `patient_id`; fora de `AUDIT_EXCEPTIONS`, que só lista tabela com `patient_id`). A migration só acrescentou
colunas com `DEFAULT` às tabelas auditadas (sem `UPDATE` de linhas, sem `DISABLE TRIGGER`). Efeito colateral aceito: o
`SET NULL` de `plano_conteudos.content_id` ao excluir um conteúdo grava "alterar Plano alimentar" no Histórico de cada
paciente com o conteúdo ligado, inclusive em plano publicado
([cap. 4, divergência 19](04-modulos-clinicos.md#divergências-encontradas)); o perfil não tem esse efeito, porque a
publicação zera `referencia_id`.

---

## 2.6 RLS em detalhe

### 2.6.1 Os GUCs do contexto

A RLS lê variáveis de sessão (`current_setting(..., true)`) pelas funções de `0000` e `0007`. Todas usam `nullif(…, '')`: fora de contexto o valor é nulo e as políticas não casam (0 linhas), em vez de dar erro de conversão.

| GUC | Função SQL | Quem define | Fonte |
|---|---|---|---|
| `app.tenant_id` | `app_current_tenant()` → `uuid` | `withTenant`; `withConta` grava `''` | `drizzle/0000_base_roles_e_rls.sql:21-22` |
| `app.role` | `app_current_role()` → `text` | `withTenant` (`nutri`/`paciente`/`worker`/`publico`/`recepcao`); `withConta` (`conta`) | `drizzle/0000_base_roles_e_rls.sql:27-28` |
| `app.patient_id` | `app_current_patient()` → `uuid` | `withTenant`, só para `paciente` | `drizzle/0000_base_roles_e_rls.sql:24-25` |
| `app.user_id` | `app_current_user()` → `uuid` | `withTenant` (`actorUserId`), `withConta` (a conta) | `drizzle/0007_auditoria_funcoes.sql:1-2` |
| `app.ip` | `app_current_ip()` → `text` | `withTenant` (`ip`) | `drizzle/0007_auditoria_funcoes.sql:4-5` |
| `app.receitas_do_plano` | lido direto nas políticas de conteúdo | `liberarReceitasDoPlano(tx)` | `src/modules/conteudo/audiencia.ts:47` |

Tudo é gravado com `set_config(..., true)`, local à transação. Depois do commit, a mesma conexão do pool volta a ver nada (Plano 01, Review Focus 1; teste em `src/db/tenant.test.ts:64`).

### 2.6.2 `withTenant` e `withConta`

`withTenant(ctx, fn, db?)` (`src/db/tenant.ts:93-113`):

1. `assertContext(ctx)` valida antes de tocar no banco (`src/db/tenant.ts:58-81`): `tenantId` uuid; papel na lista `ROLES` (o `admin` não existe ali, de propósito); `patientId` obrigatório e exclusivo do `paciente`; `actorUserId` obrigatório para `nutri`, para `paciente` com login e, desde o Plano 26, para `recepcao` (`:78`; `patientId` e `semConta` continuam exclusivos do `paciente`, então a recepção os tem recusados); `semConta: true` só para `paciente` sem ator; IP válido.
2. Abre uma transação e executa um único `select set_config(...)` com os cinco GUCs.
3. Roda `fn(tx)`.
4. Qualquer erro passa por `sanitizarErroDeBanco`: o erro do Drizzle leva SQL e parâmetros na mensagem, que não podem chegar a log nem Sentry (RNF-11; `src/db/tenant.ts:109-112`). A mesma sanitização vale para toda consulta, pelo *patch* em `PgPreparedQuery.queryWithCache` (`src/db/client.ts:8-27`).

`semConta` (N7, Plano 08) marca o paciente agindo sem sessão de login (link assinado da consulta, resposta pelo WhatsApp, convite). Só sete arquivos podem usar (desde o Plano 15, também `src/modules/ia/nutri-paciente/contexto.ts`: o contexto da IA Nutri lido pelo worker na sessão do paciente, sem login; desde o Plano 18, `src/modules/ficha/no-app.ts`): `SEM_CONTA_PERMITIDOS` (`src/db/tenant.ts:44-52`; `src/modules/documentos/link-documento.ts` é o link do documento do Plano 10A e `src/modules/ia/autorizacao-link.ts`, o link da autorização de IA do Plano 14A), conferido por `src/db/sem-conta-guarda.test.ts`. Plano 18 (D16, RN-281): o
`withTenant(ctx, fn, db?)` (`src/db/tenant.ts:87-107`):

1. `assertContext(ctx)` valida antes de tocar no banco (`src/db/tenant.ts:54-75`): `tenantId` uuid; papel na lista `ROLES` (o `admin` não existe ali, de propósito); `patientId` obrigatório e exclusivo do `paciente`; `actorUserId` obrigatório para `nutri` e para `paciente` com login; `semConta: true` só para `paciente` sem ator; IP válido.
2. Abre uma transação e executa um único `select set_config(...)` com os cinco GUCs.
3. Roda `fn(tx)`.
4. Qualquer erro passa por `sanitizarErroDeBanco`: o erro do Drizzle leva SQL e parâmetros na mensagem, que não podem chegar a log nem Sentry (RNF-11; `src/db/tenant.ts:103-106`). A mesma sanitização vale para toda consulta, pelo *patch* em `PgPreparedQuery.queryWithCache` (`src/db/client.ts:8-27`).

`semConta` (N7, Plano 08) marca o paciente agindo sem sessão de login (link assinado da consulta, resposta pelo WhatsApp, convite). Só sete arquivos podem usar (desde o Plano 15, também `src/modules/ia/nutri-paciente/contexto.ts`: o contexto da IA Nutri lido pelo worker na sessão do paciente, sem login; desde o Plano 18, `src/modules/ficha/no-app.ts`): `SEM_CONTA_PERMITIDOS` (`src/db/tenant.ts:39-48`; `src/modules/documentos/link-documento.ts` é o link do documento do Plano 10A e `src/modules/ia/autorizacao-link.ts`, o link da autorização de IA do Plano 14A), conferido por `src/db/sem-conta-guarda.test.ts`. Plano 18 (D16, RN-281): o
`withTenant(ctx, fn, db?)` (`src/db/tenant.ts:88-108`):

1. `assertContext(ctx)` valida antes de tocar no banco (`src/db/tenant.ts:55-76`): `tenantId` uuid; papel na lista `ROLES` (o `admin` não existe ali, de propósito); `patientId` obrigatório e exclusivo do `paciente`; `actorUserId` obrigatório para `nutri` e para `paciente` com login; `semConta: true` só para `paciente` sem ator; IP válido.
2. Abre uma transação e executa um único `select set_config(...)` com os cinco GUCs.
3. Roda `fn(tx)`.
4. Qualquer erro passa por `sanitizarErroDeBanco`: o erro do Drizzle leva SQL e parâmetros na mensagem, que não podem chegar a log nem Sentry (RNF-11; `src/db/tenant.ts:104-107`). A mesma sanitização vale para toda consulta, pelo *patch* em `PgPreparedQuery.queryWithCache` (`src/db/client.ts:8-27`).

`semConta` (N7, Plano 08) marca o paciente agindo sem sessão de login (link assinado da consulta, resposta pelo WhatsApp, convite). Só oito arquivos podem usar (desde o Plano 15, também `src/modules/ia/nutri-paciente/contexto.ts`: o contexto da IA Nutri lido pelo worker na sessão do paciente, sem login; desde o Plano 18, `src/modules/ficha/no-app.ts`; desde o PR 2 do Plano 27, `src/modules/questionarios/link.ts`, a página e a resposta do questionário pelo link do e-mail): `SEM_CONTA_PERMITIDOS` (`src/db/tenant.ts:39-49`; `src/modules/documentos/link-documento.ts` é o link do documento do Plano 10A e `src/modules/ia/autorizacao-link.ts`, o link da autorização de IA do Plano 14A), conferido por `src/db/sem-conta-guarda.test.ts`. Plano 18 (D16, RN-281): o
`no-app.ts` abre o contexto do paciente sem login **pela
nutricionista**, só para contar o que o app mostra ("No app do paciente", [§4.2.11](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2));
a guarda procura a palavra em qualquer `.ts`/`.tsx` fora de teste, inclusive em comentário. Nenhum desses contextos lê
`patient_cadastro` (política `patient_cadastro_paciente_com_conta`, §2.5.1) nem, desde o Plano 27, `recordatorios`,
`recordatorio_itens` (`paciente_recordatorio_com_conta`) e `metas_registros` (`paciente_meta_registro_com_conta`, que
também nega a escrita); pelo banco, o paciente sem login só **responde** o questionário (`questionario_envios`, canal
`link`), pela página `/questionario/<token>` (`link.ts`: o MAC do token conferido com o e-mail atual sob a trava do
titular, antes de qualquer outra leitura; [§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2)).

`withConta(userId, fn, db?)` (`src/db/tenant.ts:121-136`; Plano 06, D2): grava `app.role = 'conta'`, `app.user_id = userId` e `app.tenant_id = ''`. Serve para a conta de paciente (sem tenant) achar os próprios vínculos. Só `src/modules/portal/vinculos.ts` usa (CLAUDE.md regra 1).
`withConta(userId, fn, db?)` (`src/db/tenant.ts:115-130`; Plano 06, D2): grava `app.role = 'conta'`, `app.user_id = userId` e `app.tenant_id = ''`. Serve para a conta de paciente (sem tenant) achar os próprios vínculos. Só `src/modules/portal/vinculos.ts` usa (CLAUDE.md regra 1).
`withConta(userId, fn, db?)` (`src/db/tenant.ts:116-131`; Plano 06, D2): grava `app.role = 'conta'`, `app.user_id = userId` e `app.tenant_id = ''`. Serve para a conta de paciente (sem tenant) achar os próprios vínculos. Só `src/modules/portal/vinculos.ts` usa (CLAUDE.md regra 1).

```mermaid
sequenceDiagram
  participant R as Rota / Server Action / job
  participant W as withTenant
  participant PG as PostgreSQL
  R->>W: ctx {tenantId, role, patientId?, actorUserId?, ip?}
  W->>W: assertContext (falha = TenantContextError)
  W->>PG: BEGIN
  W->>PG: select set_config('app.tenant_id',…,true), … app.role, app.patient_id, app.user_id, app.ip
  R->>PG: consultas de fn(tx) — RLS filtra por linha
  PG-->>PG: gatilho audit_row_change grava audit_log (escritas em tabela de saúde)
  W->>PG: COMMIT (GUCs locais somem)
  W-->>R: resultado (erro sanitizado, sem SQL nem parâmetros)
```

### 2.6.3 Contextos

| Contexto | Como entra | O que vê e grava | Fonte |
|---|---|---|---|
| `nutri` (equipe) | `requireNutri` / `requireApiNutri` | Tudo do próprio tenant. As políticas RESTRICTIVE só restringem `paciente`, `publico` e, desde o Plano 26, `recepcao` | `src/lib/tenant-session.ts:28-34`, `:53` |
| `worker` | Jobs do worker, com `tenant_id` no payload; sem ator | Igual à equipe no tenant do job; varreduras entre tenants partem de `tenants` | spec §4.1 "Worker"; ex. `src/modules/notificacoes/agendar.ts:212` |
| `recepcao` (Plano 26) | `requireEquipe` / `requireApiEquipe` (só as rotas de `ROTAS_DA_RECEPCAO`), com ator e IP; `lerMembroDaEquipe` (`src/modules/plataforma/membro-da-equipe.ts:22`) também a usa, para a própria linha de `equipe_membros` | Negada por padrão: só as tabelas e os comandos de `RECEPCAO_LIBERADO`, com as condições `recepcao_cond_*` e os gatilhos de colunas; nunca o paciente bloqueado ou anonimizado ([§2.6.9](#269-sessão-da-recepção-plano-26-pr-2)) | `src/lib/tenant-session.ts:104-114`, `:125-141`; RN-498, RN-505 |
| `paciente` | `requirePaciente` / `requireApiPaciente`; tenant e paciente vêm dos vínculos da conta | Só linhas próprias (`patient_isolation`), nada de `staff_only`, nada de rascunho, conteúdo só pela audiência, escrita só em `PACIENTE_ESCREVE` e com colunas conferidas | `src/lib/paciente-session.ts` (`requirePaciente`, que monta o `ctx` no fim, e `requireApiPaciente`); Plano 06, D1 |
| `paciente` + `semConta` | Seis fluxos sem login (`SEM_CONTA_PERMITIDOS`; o link do documento desde o Plano 10A, o da autorização de IA desde o Plano 14A e o contexto da IA Nutri no worker desde o Plano 15) e, desde o Plano 18, a contagem do "No app do paciente" pela nutricionista (`no-app.ts`, D16: só contagens e ids) | Mesma RLS do paciente; `audit_log` sem ator; `patient_cadastro` negada (0 linhas) | `src/db/tenant.ts:26-52` |
| `nutri` (equipe) | `requireNutri` / `requireApiNutri` | Tudo do próprio tenant. As políticas RESTRICTIVE só restringem `paciente` e `publico` | `src/lib/tenant-session.ts:22-28`, `:47` |
| `worker` | Jobs do worker, com `tenant_id` no payload; sem ator | Igual à equipe no tenant do job; varreduras entre tenants partem de `tenants` | spec §4.1 "Worker"; ex. `src/modules/notificacoes/agendar.ts:222` |
| `paciente` | `requirePaciente` / `requireApiPaciente`; tenant e paciente vêm dos vínculos da conta | Só linhas próprias (`patient_isolation`), nada de `staff_only`, nada de rascunho, conteúdo só pela audiência, escrita só em `PACIENTE_ESCREVE` e com colunas conferidas | `src/lib/paciente-session.ts` (`requirePaciente`, que monta o `ctx` no fim, e `requireApiPaciente`); Plano 06, D1 |
| `paciente` + `semConta` | Sete fluxos sem login (`SEM_CONTA_PERMITIDOS`, oito arquivos com o `no-app.ts`; o link do documento desde o Plano 10A, o da autorização de IA desde o Plano 14A, o contexto da IA Nutri no worker desde o Plano 15 e o link do questionário, `questionarios/link.ts`, desde o PR 2 do Plano 27) e, desde o Plano 18, a contagem do "No app do paciente" pela nutricionista (`no-app.ts`, D16: só contagens e ids) | Mesma RLS do paciente; `audit_log` sem ator; `patient_cadastro`, `recordatorios`, `recordatorio_itens` e `metas_registros` negadas (0 linhas; Planos 18 e 27) | `src/db/tenant.ts:21-49` |
| `publico` | Página pública `/n/<slug>`, link da consulta, horários livres; sem ator | Só `PUBLICO_LIBERADO`, só nos comandos listados; o resto nega | Plano 05, D11; `src/db/tenant.ts:8-13`; ex. `src/modules/agenda/agendamento-publico.ts:74` |
| `paciente` + `semConta` | Seis fluxos sem login (`SEM_CONTA_PERMITIDOS`; o link do documento desde o Plano 10A, o da autorização de IA desde o Plano 14A e o contexto da IA Nutri no worker desde o Plano 15) e, desde o Plano 18, a contagem do "No app do paciente" pela nutricionista (`no-app.ts`, D16: só contagens e ids) | Mesma RLS do paciente; `audit_log` sem ator; `patient_cadastro` negada (0 linhas) | `src/db/tenant.ts:21-48` |
| `publico` | Página pública `/n/<slug>`, link da consulta, horários livres; sem ator | Só `PUBLICO_LIBERADO`, só nos comandos listados; o resto nega | Plano 05, D11; `src/db/tenant.ts:8-13`; ex. `src/modules/agenda/agendamento-publico.ts:117` |
| `conta` | `withConta` | Só `patients` da própria conta (`paciente_por_conta`, `SELECT`) e a TACO; nada é gravado | Plano 06, D2; `drizzle/0073_conta_vinculos.sql` |
| admin | Não tem contexto: `withTenant` recusa | Lê tabelas fora da RLS (`tenants`, `user`…) e as contagens das funções `SECURITY DEFINER` de métricas | `src/db/tenant.ts:61`; `src/modules/plataforma/metricas.ts:25`, `:46`; spec §3 |
| admin | Não tem contexto: `withTenant` recusa | Lê tabelas fora da RLS (`tenants`, `user`…) e as contagens das funções `SECURITY DEFINER` de métricas | `src/db/tenant.ts:57`; `src/modules/plataforma/metricas.ts:25`, `:46`; spec §3 |
| admin | Não tem contexto: `withTenant` recusa | Lê tabelas fora da RLS (`tenants`, `user`…) e as contagens das funções `SECURITY DEFINER` de métricas | `src/db/tenant.ts:58`; `src/modules/plataforma/metricas.ts:25`, `:46`; spec §3 |

A RLS não restringe **colunas**. Por isso o `publico` só roda dentro de funções fechadas de `src/modules/agenda` que devolvem o mínimo (`src/db/tenant.ts:8-13`), e a sessão de paciente tem gatilhos que conferem colunas (§2.6.6).

### 2.6.4 Como as políticas se combinam

O Postgres libera uma linha quando **ao menos uma** política PERMISSIVE passa **e todas** as RESTRICTIVE passam. No projeto só três políticas são PERMISSIVE: `tenant_isolation`, `taco_leitura` e `paciente_por_conta`. Todas as outras são RESTRICTIVE e começam por `app_current_role() IS DISTINCT FROM '<papel>' OR …`, isto é, só pesam para o papel que miram.

```mermaid
flowchart TD
  Q["Linha candidata"] --> P{"Alguma PERMISSIVE passa?<br/>tenant_isolation: tenant_id = app_current_tenant()<br/>taco_leitura (foods, SELECT): tenant_id IS NULL<br/>paciente_por_conta (patients, SELECT, papel conta)"}
  P -- não --> N["Invisível / escrita recusada (42501)"]
  P -- sim --> R{"Todas as RESTRICTIVE passam?<br/>patient_isolation · staff_only · publico_* · paciente_sem_* · recepcao_*<br/>paciente_sem_rascunho · paciente_conteudo_* · paciente_arquivos …"}
  R -- não --> N
  R -- sim --> OK["Linha visível / escrita aceita"]
```

### 2.6.5 Funções que instalam políticas

| Função | Migration (versão atual) | O que cria | Observações |
|---|---|---|---|
| `app_enable_tenant_rls(tbl)` | 0000 → 0051 → 0070 → **0139** | `ENABLE` e `FORCE ROW LEVEL SECURITY`; `tenant_isolation` (PERMISSIVE, ALL); chama `app_deny_publico`, `app_deny_paciente_escrita` e, desde a 0139, `app_deny_recepcao` | Tabela nova nasce fechada para `publico`, para a escrita do paciente e para a recepção (`drizzle/0070_paciente_sem_escrita.sql:39-50`; corpo atual, o da 0070 mais a negação da recepção, em `drizzle/0135_rls_recepcao.sql:52-64`) |
| `app_enable_patient_rls(tbl, col = 'patient_id')` | 0000 | `patient_isolation` (RESTRICTIVE, ALL): para `paciente`, `col = app_current_patient()` | Em `patients` a coluna é `id` (`drizzle/0017_rls_pacientes.sql:4`) |
| `app_enable_staff_only(tbl)` | 0020 | `staff_only` (RESTRICTIVE, ALL): nega o papel `paciente`, inclusive as próprias linhas | US-016, US-019 |
| `app_deny_publico(tbl)` | 0051 | `publico_negado` (RESTRICTIVE, ALL) | Remove `publico_sem_*` antes |
| `app_allow_publico(tbl, VARIADIC comandos)` | 0051 | Troca `publico_negado` por uma `publico_sem_<cmd>` por comando **não** liberado | Comando fora de `select/insert/update/delete` dá erro. `SELECT … FOR UPDATE/SHARE` exige `update`; `INSERT … RETURNING/ON CONFLICT` exige `select` (`drizzle/0051_rls_consultas.sql:17-18`) |
| `app_deny_paciente_escrita(tbl)` | 0070 | `paciente_sem_insert` (WITH CHECK), `paciente_sem_update` e `paciente_sem_delete` (USING) | Sem a política de `UPDATE`, `SELECT … FOR UPDATE/SHARE` do paciente não enxerga a linha (`drizzle/0070_paciente_sem_escrita.sql:15-16`) |
| `app_allow_paciente_escrita(tbl, VARIADIC comandos)` | 0070 | Recria as três negações e remove só as dos comandos liberados | Idempotente; aceita só `insert/update/delete` |
| `app_deny_recepcao(tbl)` (Plano 26) | 0139 | `recepcao_negada` (RESTRICTIVE, ALL, `USING` e `WITH CHECK` `app_current_role() IS DISTINCT FROM 'recepcao'`) | Remove `recepcao_sem_*` antes (`drizzle/0135_rls_recepcao.sql:13-25`) |
| `app_allow_recepcao(tbl, VARIADIC comandos)` (Plano 26) | 0139 | Troca `recepcao_negada` por uma `recepcao_sem_<cmd>` por comando **não** liberado (molde de `app_allow_publico`) | Não toca as condições `recepcao_cond_*`; comando fora de `select/insert/update/delete` dá erro (`:30-49`) |
| `app_enable_audit(tbl, entidade, col = 'patient_id')` | 0007 | Gatilho `audit_row_change` `AFTER INSERT OR UPDATE OR DELETE` | Recusa coluna do titular inexistente (T4-R2b) |

As migrations `0051`, `0070` e `0135` aplicaram as negações também às tabelas que já existiam, percorrendo `pg_policies` onde há `tenant_isolation` (`drizzle/0051_rls_consultas.sql:53-60`, `drizzle/0070_paciente_sem_escrita.sql:52-59`; na `0135`, `:66-73`, só no schema `public`).

Políticas criadas à mão (fora dos helpers):

| Política | Tabela | Tipo / comando | Regra | Decisão / Fonte |
|---|---|---|---|---|
| `taco_leitura` | `foods` | PERMISSIVE, SELECT | `tenant_id IS NULL` | Plano 04, D1; `drizzle/0040_rls_alimentos.sql:11` |
| `paciente_sem_rascunho` | `meal_plans`, `meals`, `meal_items` | RESTRICTIVE, ALL | Paciente só vê/grava plano com `status <> 'rascunho'` | Plano 04, D12; `drizzle/0045_rls_planos_alimentares.sql:19-34` |
| `paciente_arquivos` | `stored_files` | RESTRICTIVE, ALL | Paciente: próprios arquivos, `logo` e `capa` de conteúdo visível a ele | Plano 06, D4; refeita na 0085 (N38); `drizzle/0085_paciente_colunas.sql:59-68` |
| `paciente_por_conta` | `patients` | PERMISSIVE, SELECT | Papel `conta` e `user_id = app_current_user()` | Plano 06, D2; `drizzle/0073_conta_vinculos.sql:6-7` |
| `paciente_diario_insert` | `diary_entries` | RESTRICTIVE, INSERT | Sem foto convertida, comentário nem "visto"; foto original tem de ser `stored_files` `diario_foto_original` do próprio paciente | `drizzle/0080_paciente_restricoes.sql:9-20` |
| `paciente_exportacao_titular` | `data_exports` | RESTRICTIVE, ALL | Paciente só vê/grava `escopo = 'titular'` | `drizzle/0080_paciente_restricoes.sql:24-26` |
| `paciente_arquivo_insert` | `stored_files` | RESTRICTIVE, INSERT | Paciente só grava `diario_foto_original` | `drizzle/0080_paciente_restricoes.sql:30-31` |
| `paciente_conteudo_visivel` | `contents`, `recipes`, `recipe_ingredients` | RESTRICTIVE, SELECT | Publicado e da audiência; filhas herdam por `EXISTS` em `contents` | Plano 07, D2; `drizzle/0083_audiencia_conteudos.sql:42-67` |
| `paciente_conteudo_visto` / `paciente_conteudo_favorito` | `content_views` / `content_favorites` | RESTRICTIVE, INSERT | Só conteúdo visível **pela audiência**, nunca com `app.receitas_do_plano` ligado | `drizzle/0083_audiencia_conteudos.sql:69-79` |
| `paciente_sem_leitura` | `audit_log` | RESTRICTIVE, SELECT | Paciente não lê o `audit_log` (B-6) | Plano 08, D9; `drizzle/0085_paciente_colunas.sql:52-54` |
| `paciente_arquivos` (refeita) | `stored_files` | RESTRICTIVE, ALL | Como na 0085, menos `documento_base` e `documento_digitalizado` | Plano 10A; `drizzle/0090_rls_documentos.sql` |
| `paciente_so_emitidos` | `signed_documents` | RESTRICTIVE, ALL | Paciente só vê assinado/substituído/cancelado e nunca grava | Plano 10A; `drizzle/0090_rls_documentos.sql` |
| `paciente_recibo_proprio` | `signed_document_receipts` | RESTRICTIVE, INSERT | Paciente só grava recibo de documento `assinado` dele, nunca `pessoalmente` | Plano 10A, D11; 0090 |
| `recibo_fora_do_paciente` | `signed_document_receipts` | RESTRICTIVE, INSERT | Fora da sessão de paciente, só `pessoalmente` com `registrado_por = app_current_user()` | Plano 10A; `drizzle/0092_documentos_defesa.sql` |
| `paciente_codigo_de_assinado` | `document_access_codes` | RESTRICTIVE, INSERT | Sessão de paciente só cria código de documento `assinado` | Plano 10A; 0092 |
| `paciente_recordatorio_com_conta` | `recordatorios`, `recordatorio_itens` | RESTRICTIVE, SELECT | A sessão de paciente sem login (link, contexto da IA Nutri, "No app do paciente") não lê recordatório nem item, nem os próprios; o titular com login lê (molde de `patient_cadastro_paciente_com_conta`). Sem escrita do paciente nessas tabelas, basta `FOR SELECT` | Plano 27, P27-01d; `drizzle/0137_rls_questionario_recordatorio_metas.sql:46-50` |
| `paciente_meta_registro_com_conta` | `metas_registros` | RESTRICTIVE, ALL (USING e WITH CHECK) | A sessão de paciente sem login não registra meta nem lê os registros | Plano 27, RN-547; `drizzle/0137_rls_questionario_recordatorio_metas.sql:81-83` |
| `paciente_recordatorio_com_conta` | `recordatorios`, `recordatorio_itens` | RESTRICTIVE, SELECT | A sessão de paciente sem login (link, contexto da IA Nutri, "No app do paciente") não lê recordatório nem item, nem os próprios; o titular com login lê (molde de `patient_cadastro_paciente_com_conta`). Sem escrita do paciente nessas tabelas, basta `FOR SELECT` | Plano 27, P27-01d; `drizzle/0135_rls_questionario_recordatorio_metas.sql:46-50` |
| `paciente_meta_registro_com_conta` | `metas_registros` | RESTRICTIVE, ALL (USING e WITH CHECK) | A sessão de paciente sem login não registra meta nem lê os registros | Plano 27, RN-547; `drizzle/0135_rls_questionario_recordatorio_metas.sql:81-83` |

### 2.6.6 Conferência de colunas na sessão de paciente

A RLS decide **onde** o paciente grava. Os gatilhos `BEFORE UPDATE` `paciente_colunas` decidem **o quê** (Plano 08, D9, B-4; `drizzle/0085_paciente_colunas.sql`). Eles só agem com `app.role = 'paciente'` e recusam com `42501`, o mesmo código da RLS.

| Tabela | Função | O paciente pode |
|---|---|---|
| `patients` | `app_paciente_colunas_patients()` | Mudar só `user_id` (de nulo para a própria conta), opt-in do WhatsApp com origem `paciente` ou opt-out a partir de agora, e `updated_at` (`:4-36`); desde a `0119` (Plano 17, refeita linha a linha), também `lembretes_pausados_em`, cujas regras (pausar com o relógio do banco, retomar) ficam no gatilho `patients_lembretes_do_paciente` (`drizzle/0119_rls_lembretes_rotina.sql:84-147`) |
| `data_exports` | `app_paciente_colunas_exports()` | Só passar `status` de `pendente` para `falhou` (e `updated_at`) (`:39-50`) |

Os documentos do Plano 10A têm gatilhos de colunas que valem para **todo** papel, não só o do paciente:
`app_documento_imutavel` (`signed_documents`, 0091/0093/0105) e `app_documento_versao` (o INSERT da versão nova, 0105),
`app_notas_imutaveis` (`signed_document_notes`, 0091/0105),
`app_codigo_acesso_regras` (`document_access_codes`) e `app_verificacao_situacao` (`document_verifications`, 0092).
Detalhe em [§9.3.3](09-documentos-assinados.md#933-gatilhos-e-funções).

Os lembretes do Plano 17 também (`0119`, `0120`, `0129`): `app_lembretes_rotina_regras` (a sessão de paciente com conta só
muda `desligado_pelo_paciente_em`, a sem conta nada; a `nutri` nunca a muda e só cria em nome próprio),
`app_lembretes_rotina_envios_do_worker`, `app_lembretes_rotina_envios_sem_apagar` e `app_lembretes_rotina_sem_apagar` ([§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17)).

A sessão da recepção (Plano 26) tem os gatilhos de colunas dela, por lista branca, em `patients`, `patient_cadastro` e `appointments`, e o `tenants_so_nutri` (§2.6.9).
Os do Plano 27 (`0137`) também: `app_questionario_envios_regras` (a sessão de paciente só passa o envio de `enviado`
Os do Plano 27 (`0135`) também: `app_questionario_envios_regras` (a sessão de paciente só passa o envio de `enviado`
para `respondido`, com as colunas da resposta) e `app_metas_registros_regras` (só `cumprida` muda), mais os de
`recordatorios`, `recordatorio_itens` e `metas_paciente`, que valem para a equipe e o worker ([§2.5.14](#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1)).

### 2.6.7 Conteúdo pela audiência e a exceção do plano

A sessão de paciente só vê conteúdo `publicado` **e** da audiência: `todos`; `pacientes` com linha própria em `content_audience`; `etiquetas` pela função `app_conteudo_por_etiqueta` (Plano 07, D2; RN-12). A receita sugerida numa refeição do plano **publicado** do próprio paciente aparece só com `app.receitas_do_plano = 'on'` na transação. Esse GUC é ligado por `liberarReceitasDoPlano(tx)` (`src/modules/conteudo/audiencia.ts:47`) apenas por `planoDoPaciente` (`src/modules/portal/plano.ts:92`), por `conteudoDoPaciente(…, { doPlano: true })` e, desde o Plano 19, por `caminhoDoPdfDoConteudo(…, { doPlano: true })` (`conteudos.ts:187`, a rota do PDF com `?de=plano`). Plano 19 (RN-253, D24): com o GUC ligado, também passa o conteúdo **publicado** de qualquer tipo ligado por `plano_conteudos` a um plano **publicado** do próprio paciente (ramo novo da política, refeita por `DROP`/`CREATE` na `drizzle/0156_plano19_fks_dias_conteudos.sql`); conteúdo em rascunho, ou ligado só a rascunho ou a plano arquivado, não passa. O teste `src/modules/portal/conteudos.test.ts:179-210` quebra se outro arquivo ligar a exceção ou se a chamada sair da função certa (CLAUDE.md regra 2). O portal nunca filtra a audiência à mão.

### 2.6.8 Funções `SECURITY DEFINER`

Todas seguem o mesmo molde:

- `SET search_path = public, pg_temp` e nomes qualificados (`public.tabela`) contra desvio por tabela temporária (T4-R2a; `drizzle/0012_metricas_admin.sql:4-6`).
- `REVOKE ALL … FROM PUBLIC` e `GRANT EXECUTE … TO nutri_app_role`.
- O dono é o migrator, não superusuário: a RLS forçada vale dentro da função. Por isso ela entra no tenant com `set_config(…, true)` e **devolve o contexto do chamador** antes de retornar.
- Cobertas por `src/db/migrate-owner.test.ts:128-384`, com migrator sem superusuário.

| Função | Migration | Chamada por | Guarda de entrada | Faz |
|---|---|---|---|---|
| `admin_tenant_metrics()` | 0012 → 0015 → 0017 → 0059 → 0131 → **0166** (PD-134: `plano_novo` entra nos WhatsApps do mês, como em `CONTA_COTA`) | `src/modules/plataforma/metricas.ts:25` | Recusa com `55000` se houver `app.tenant_id` (dentro de `withTenant` apagaria o contexto, M13) | Por tenant: arquivos, bytes, pacientes ativos, consultas e WhatsApps do mês no fuso do tenant |
| `admin_metricas_sucesso()` | 0087 | `src/modules/plataforma/metricas.ts:46` | Mesma | CS-02 e CS-03 por tenant (Plano 08, D15) |
| `admin_metricas_ia()` | 0099 | `metricasDeIaPorTenant` (`src/modules/plataforma/metricas.ts`) | Mesma | Tarefas e custo do mês (fuso do tenant) por tenant, só contagens e somas de `ia_uso` (Plano 11, US-100) |
| `app_anonimizar_aceites(uuid)` | 0065 | `src/modules/pacientes/lgpd.ts:587` | Só `worker` de um tenant; paciente `bloqueado` ainda não anonimizado (senão `42501`) | Tira IP e conta dos aceites do termo; mantém versão e data |
| `app_soltar_endpoint_push(text)` | 0075 | `src/modules/portal/push-inscricao.ts:89` | Só `paciente` com conta; endpoint `https://` ≤ 1000 | Apaga o endpoint de toda **outra** conta em todos os tenants; diz se havia linha da própria conta (Plano 06, D26) |
| `app_conta_sem_outro_vinculo(uuid)` | 0079 | `src/modules/pacientes/conta-titular.ts:11` | Só `worker` de um tenant | Trava a conta (`FOR UPDATE`), lê vínculos no papel `conta`, devolve se não há outro vínculo não anonimizado (Plano 06, D18) |
| `app_conteudo_por_etiqueta(uuid)` | 0083 | A política `paciente_conteudo_visivel` | Fora da sessão de paciente responde `false` | Lê `patient_tag_links` (staff_only) como `worker` do mesmo tenant e responde só sim/não |
| `app_ia_autorizacao_soltar_termo(uuid)` | 0108 | `apagarTermosDeAutorizacao` (`src/modules/pacientes/lgpd.ts`), no `naMesmaTransacao` do `apagarArquivo` | Só `worker` de um tenant (senão `42501`) | Anula o `arquivo_path` do termo em papel só com o titular `bloqueado` ou anonimizado; devolve se anulou (Plano 14A, US-113; o UPDATE foi revogado) |
| `app_anonimizar_autorizacoes_ia(uuid)` | 0108 | `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts`), logo depois de `app_anonimizar_aceites` | Só `worker` de um tenant; paciente `bloqueado` ainda não anonimizado, travado `FOR UPDATE` (senão `42501`) | Tira IP, user-agent e HMAC do e-mail de `ia_autorizacoes` e, só no canal `app`, a conta de quem registrou; mantém evento, versão, usos, destino, canal e datas (Plano 14A) |
| `app_ia_nutri_perguntar(text, text, text, text, text)` | 0117 | `perguntar` (`src/modules/ia/nutri-paciente/conversa.ts`) | Só sessão de paciente **com conta** (tenant, paciente e conta do contexto, nunca de parâmetro); texto de 1 a 500; risco e texto fixo coerentes (senão `22023`) | Troca o papel para `worker` só dentro da função (molde 0083) e volta antes do `RETURN`; trava o paciente; confere liberação, o último evento do consentimento (versão mínima e destino vindos do servidor), plano publicado, uma por vez e 10/dia e 100/mês no fuso do consultório; grava a pergunta (ou a com risco e a mensagem `sistema` do texto fixo — fora da fila, acima de 10 no dia, o de transtorno vira o de emergência); devolve o código e o id. **Não enfileira** (o módulo TS enfileira na mesma transação) (Plano 15, RN-179) |
| `app_ia_nutri_enviar_a_nutri(text, text, text)` | 0117 | `enviarANutri` (`conversa.ts`) | Mesma | A mesma parte do paciente; até 3 dúvidas abertas sem risco; grava a pergunta já encaminhada, sem resposta, sem job e sem contar no limite (DP-16) |
| `app_ia_nutri_revogar(text, text, uuid)` | 0117 | `desativarNoApp` e `desativarPelaNutri` (`consentimento.ts`) | Sessão de paciente com conta e `p_patient` nulo (canal `app`) **ou** sessão `nutri` com `p_patient` do tenant (canal `nutricionista`, DP-17); senão `42501` | Com o último evento `aceite`: grava a revogação com o marcador local `app.ia_nutri_revogando`, cancela a fila, guarda a pergunta com risco não aberta até 30 dias (D22) e esvazia o resto até o fim do mês (esqueleto, D32); devolve o id da revogação e o número de canceladas |
| `app_anonimizar_consentimentos_ia_nutri(uuid)` | 0117 | `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts`) | Só `worker` de um tenant; paciente `bloqueado` ainda não anonimizado, travado (senão `42501`) | Tira IP, user-agent e conta; mantém evento, versão, destino, canal e data (Plano 15) |
| `admin_metricas_ia_nutri()` | 0117 | `metricasDeIaPorEscopo` (`src/modules/plataforma/metricas.ts`) | Recusa com `55000` dentro de `withTenant` | Por tenant: perguntas do mês e os dois escopos de `ia_uso` (`conversa_paciente` × o resto) no mesmo `SELECT` (DP-11) |
| `app_anonimizar_exames_textos(uuid, uuid)` | 0128 | `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts:594`), depois do `UPDATE` que grava `anonimizado_em` | Só `worker` do próprio tenant (`p_tenant` igual ao do contexto) e paciente **já** anonimizado, travado `FOR UPDATE` (senão `42501`) | Anula `exam_versoes.justificativa` e `exam_interpretacoes.texto` do titular; as linhas, as versões e os valores ficam (prontuário). Idempotente. Plano 22, [§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22); testes em `src/modules/pacientes/lgpd.test.ts:1091` e `src/db/migrate-owner.test.ts:543` |
| `app_retorno_das_consultas(date, date)` (Plano 26) | 0139 | Pelos Relatórios e pela agenda na sessão da recepção (PR 3; no PR 2 só o banco) | Só `nutri` e `recepcao` com tenant (outro papel → vazio); período de no máximo 13 meses (senão `22023`) | Troca o papel para `worker` sem paciente (molde 0083) e volta antes do fim; devolve só `(appointment_id, retorno)` das consultas de paciente visível no período (RN-510, RN-416) |
| `app_previsoes_de_retorno(date, date)` (Plano 26) | 0139 | Idem | Mesma | Só `(patient_id, previsto_em)`: a previsão do último atendimento com previsão de cada paciente visível, quando cai no período (RN-510, RN-430) |
| `app_consulta_tem_atendimento(uuid)` (Plano 26) | 0139 | Gatilho `appointments_da_recepcao` (o "Faltou") e, no PR 3, `registrarPresenca` na sessão da recepção | Só `nutri` e `recepcao` com tenant; nulo para consulta não achada (outro tenant, paciente escondido) ou outro papel | Só o booleano: há linha de `consultations` com aquele `appointment_id`? `consultations` é negada à recepção, e a busca pela RLS dela voltaria vazia (RE-D62) |
| `app_cpf_em_uso(text, uuid)` (Plano 26) | 0139 | `conferirCpf` (`src/modules/pacientes/cadastro.ts`) na sessão da recepção, sob a trava consultiva por consultório e CPF | Só `nutri` e `recepcao` com tenant e CPF; senão nulo (quem chama trata como recusa) | Só sim/não: o CPF está em **outro** cadastro do consultório, de qualquer paciente (também o bloqueado, que a recepção não vê)? Sem ela, o INSERT da recepção cairia no índice único e o `23505` levaria o CPF ao log do Postgres (RE-D71) |
| `app_anonimizar_exames_textos(uuid, uuid)` | 0128 | `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts:596`), depois do `UPDATE` que grava `anonimizado_em` | Só `worker` do próprio tenant (`p_tenant` igual ao do contexto) e paciente **já** anonimizado, travado `FOR UPDATE` (senão `42501`) | Anula `exam_versoes.justificativa` e `exam_interpretacoes.texto` do titular; as linhas, as versões e os valores ficam (prontuário). Idempotente. Plano 22, [§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22); testes em `src/modules/pacientes/lgpd.test.ts:1091` e `src/db/migrate-owner.test.ts:543` |
| `app_chat_soltar_anexo(uuid, text)` (Plano 25) | `0133_rls_mensagens` | `apagarConversaDoTitular` (`src/modules/mensagens/lgpd.ts`, no `naMesmaTransacao` do `apagarArquivo`); no PR 3, também o job e a varredura dos anexos | Só `worker` de um tenant; o caminho tem de ser o ponteiro atual da mensagem (travada `FOR UPDATE`); senão `42501` | Solta **um** ponteiro: o original só fora de `processando`; o convertido só depois do original (CH-D59) e só com o titular na anonimização (bloqueado com `anonimizar_apos` antes de hoje no fuso do consultório, ou já anonimizado) — a mensagem vai a `removido`. Liga o marcador local `app.chat_soltando` só durante o `UPDATE` e o zera antes de cada `RETURN` e no erro |
| `app_chat_aviso_nutri_devido(boolean)` (Plano 25, CH-D70) | `0133_rls_mensagens` | `gravarDoPaciente` (`src/modules/mensagens/envio.ts`), antes do INSERT de todo envio gravado (CH-D72) | Só sessão de paciente com conta (tenant, usuário, papel `paciente` e paciente conferidos **antes** da troca de papel); senão `42501` | Troca o papel para `worker`, cria a linha de `chat_avisos_nutri` se faltar (aviso ligado), trava-a `FOR UPDATE` e devolve `true` só com o aviso ligado, `p_no_horario` verdadeiro (nulo = fora) e sem e-mail nas últimas 2 h — aí grava `aviso_nutri_em`; restaura papel e paciente antes de retornar e no erro. Devolve só o booleano |
| `app_chat_apagar_do_titular(uuid)` (Plano 25) | `0133_rls_mensagens` | `apagarConversaDoTitular` (anonimização e rede de limpeza) | Só `worker` de um tenant; titular travado `FOR UPDATE` e na anonimização (bloqueado com `anonimizar_apos` antes de hoje no fuso do consultório — nunca `current_date` — ou já anonimizado); senão `42501` | Trava a conversa e as mensagens do titular, recusa se alguma ainda aponta arquivo ou está em `processando` (falha fechada) e apaga marcadores, mensagens (as cópias de recado inclusive) e a conversa, nessa ordem; as exclusões passam pelo gatilho de auditoria |
| `app_anonimizar_avaliacoes(uuid)` | 0125 (número provisório, §2.5.15) | `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts:564`), na transação do UPDATE de `patients`, depois de `app_anonimizar_consentimentos_ia_nutri` | Só `worker` de um tenant; paciente `bloqueado` ainda não anonimizado e com `anonimizar_apos` vencido no fuso do consultório, travado `FOR UPDATE` (senão `42501`) | Liga o marcador local `app.avaliacao_anonimizando`, troca a justificativa das versões por "Texto removido na anonimização.", tira `observacao` de `anthropometry_versoes.dados`, anula `anthropometry.observacao` e desliga o marcador. `SECURITY DEFINER` porque o UPDATE das versões foi revogado; o `app_current_role()` continua o da sessão, e o gatilho `anthropometry_colunas_fixas` confere de novo papel, titular e coluna (Plano 21, AF-D48) |

`app_anonimizar_documentos(uuid)` (0091, Plano 10A) segue o molde (`search_path` fixo, `REVOKE`/`GRANT`) mas é
**`SECURITY INVOKER`**: o gatilho `app_documento_imutavel` já exige o contexto `worker`, e rodar com o papel de quem chama
não dá privilégio a mais (desvio consciente da spec v0.3; [§9.3.3](09-documentos-assinados.md#933-gatilhos-e-funções)).

Gatilhos de defesa do Plano 11 (sem `SECURITY DEFINER`, recusam com 42501): `app_ia_tarefas_sem_apagar` (0099),
`app_patients_ia_quem` (0099, refeita na 0100: a sessão `nutri` não grava o canal `email` em INSERT nem muda versão, data
ou canal mantendo `email`; trocar para `em_maos` — nova entrega em mãos, `registrarEntregaEmMaos` — continua permitido), `app_ia_tarefas_imutavel` (0100) e `app_tenants_interruptores_da_admin` (0100). Testes em
`src/db/ia-schema.test.ts`, com os ramos que liberam (worker apagando tarefa de paciente anonimizado). Plano 14A:
`app_patients_ia_quem` refeita na `0109` (com qualquer `app.role`, recusa INSERT que preencha e UPDATE que mude qualquer
das cinco colunas de ciência e recusa; só o contexto vazio passa — RN-128), `app_ia_tarefas_imutavel` refeita na `0108`
(o `destino` gravado não muda nem volta a nulo) e o gatilho novo `app_ia_autorizacoes_regras` (BEFORE INSERT em
`ia_autorizacoes`, [§10.10.1](10-ia.md#10101-banco-ia_autorizacoes)); testes em `src/db/ia-autorizacoes.test.ts`. Plano 14B-1:
`app_ia_geracoes_imutavel` (BEFORE UPDATE em `ia_geracoes_modelos`: id, tenant, área, quem pediu, modelo, versão das
instruções e data do pedido fixos) e `app_modelo_ia_origem` (BEFORE INSERT OR UPDATE em `meal_plans` e
`anamnesis_templates`: `ia_geracao_id` só pelo `worker`, nunca já aprovado e imutável; a aprovação vai de nula a
preenchida uma vez, com `aprovado_por = app_current_user()`), na `0112`; testes em `src/db/ia-modelos.test.ts`. Plano 14B-2:
`app_ia_tarefas_imutavel` refeita na `0114` a partir da `0108`, linha a linha, com `carimbo_dados` fixo salvo a troca do
`worker` no portão (`OLD.status = 'processando'`, `OLD.enviado_em` nulo e `NEW.enviado_em` preenchido no mesmo `UPDATE`);
testes em `src/db/ia-resumo-rascunho.test.ts`. Plano 15 (0116): `app_ia_nutri_consentimentos_regras` (BEFORE INSERT),
`app_ia_nutri_mensagens_regras` (BEFORE UPDATE), `app_ia_nutri_mensagens_sem_apagar` (BEFORE DELETE),
`app_ia_nutri_pausa_da_admin` (BEFORE UPDATE em `ia_nutri_pausa`: recusa com `app.role` preenchido),
`app_tenants_interruptores_da_admin` refeita a partir da 0100 com `ia_nutri_cota_mensal_usd` e o gatilho novo
`app_tenants_ia_nutri_da_equipe` (as sessões de paciente, público e conta não mudam `ia_nutri_ativada_em`,
`ia_nutri_aviso_mes` nem `ia_nutri_risco_aviso_em`); as regras de cada um estão na regra 2 do `CLAUDE.md` e na
[§10.14.9](10-ia.md#10149-banco-migrations-0115-0116-e-0117); testes em `src/db/ia-nutri-schema.test.ts`. Plano 17 (0119, 0120):
`app_lembretes_rotina_regras` (BEFORE INSERT OR UPDATE; colunas fixas; a sessão de paciente só a própria marca, com
`clock_timestamp()`; a `nutri` nunca a marca, nem ao criar; público e conta, `42501`), `app_lembretes_rotina_envios_do_worker`
(BEFORE INSERT OR UPDATE; só `worker` e contexto vazio gravam a marca; o UPDATE sem mudança passa, para o teste de
isolamento), `app_patients_lembretes_do_paciente` (BEFORE INSERT OR UPDATE em `patients`, no molde do
`app_patients_ia_quem`) e `app_lembretes_rotina_sem_apagar` (BEFORE DELETE); na 0129 (TRI-17-20), `app_lembretes_rotina_regras` refeita
(paciente sem conta recusado, `updated_at` do paciente pelo `now()`, `criado_por` da `nutri` conferido) e
`app_lembretes_rotina_envios_sem_apagar` (BEFORE DELETE da marca: `worker`, contexto vazio e a cascata do lembrete); testes em `src/modules/lembretes/banco.test.ts`. Plano 20 (0123):
`app_fin_categorias_fixas` (BEFORE UPDATE OR DELETE) e `app_fin_lancamentos_regras` (BEFORE INSERT OR UPDATE), ambas com
`SET search_path = public, pg_temp` e nomes com `public.`, e a `app_anonimizar_financeiro(uuid)`, que segue o molde da
`app_anonimizar_documentos`: `SECURITY INVOKER`, só `worker`, chamada por `anonimizarVencidos` só quando o paciente tem
lançamento ([§12.3](12-financeiro.md#123-banco)); testes em `src/modules/financeiro/banco.test.ts` e
`src/db/migrate-owner.test.ts`. SUS-102 (0126): `app_tenants_por_sessao` (BEFORE INSERT OR UPDATE OR DELETE em `tenants`, gatilho `tenants_por_sessao`, roda depois dos dois de antes): só o `worker` e o contexto vazio (admin, seed) criam e apagam consultório; paciente, público e conta só tocam a linha do próprio consultório (a conta, nenhuma), mesmo num UPDATE sem mudança, e não mudam coluna nenhuma (o paciente só sobe `armazenamento_bytes` do próprio consultório até `COTA_BYTES`, teto replicado na migration, na reserva de cota de `salvarArquivo`/`salvarArquivos`); a `nutri` só toca a própria linha, sem trocar o `id` nem mudar as colunas da admin (`status`, `wa_cota_mensal`, `taxa_faltas_base`, `go_live_em`, `dpa_*`), com `armazenamento_bytes` livre (o `apagarArquivo` dela devolve o espaço); `worker`, admin e contexto vazio livres no UPDATE; testes em `src/db/tenants-gatilho.test.ts`. Plano 27 (0137, PR 1): `app_questionario_envios_regras`, `app_recordatorios_regras`, `app_recordatorio_itens_colunas_fixas`, `app_recordatorio_itens_sem_worker`, `app_recordatorio_itens_titular_ativo` (P27-01f), `app_metas_paciente_regras` e `app_metas_registros_regras` (gatilhos BEFORE, `SECURITY INVOKER`, com `SET search_path = public, pg_temp` e nomes com `public.`; o padrão QP-D35 e as regras de cada papel na [§2.5.13](#2513-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1)); testes em `src/modules/questionarios/banco.test.ts`, `src/modules/metas/banco.test.ts` e `src/modules/recordatorio/banco.test.ts`.
`src/db/migrate-owner.test.ts`. SUS-102 (0126): `app_tenants_por_sessao` (BEFORE INSERT OR UPDATE OR DELETE em `tenants`, gatilho `tenants_por_sessao`, roda depois dos dois de antes): só o `worker` e o contexto vazio (admin, seed) criam e apagam consultório; paciente, público e conta só tocam a linha do próprio consultório (a conta, nenhuma), mesmo num UPDATE sem mudança, e não mudam coluna nenhuma (o paciente só sobe `armazenamento_bytes` do próprio consultório até `COTA_BYTES`, teto replicado na migration, na reserva de cota de `salvarArquivo`/`salvarArquivos`); a `nutri` só toca a própria linha, sem trocar o `id` nem mudar as colunas da admin (`status`, `wa_cota_mensal`, `taxa_faltas_base`, `go_live_em`, `dpa_*`), com `armazenamento_bytes` livre (o `apagarArquivo` dela devolve o espaço); `worker`, admin e contexto vazio livres no UPDATE; testes em `src/db/tenants-gatilho.test.ts`.
`src/db/migrate-owner.test.ts`. SUS-102 (0126): `app_tenants_por_sessao` (BEFORE INSERT OR UPDATE OR DELETE em `tenants`, gatilho `tenants_por_sessao`, roda depois dos dois de antes): só o `worker` e o contexto vazio (admin, seed) criam e apagam consultório; paciente, público e conta só tocam a linha do próprio consultório (a conta, nenhuma), mesmo num UPDATE sem mudança, e não mudam coluna nenhuma (o paciente só sobe `armazenamento_bytes` do próprio consultório até `COTA_BYTES`, teto replicado na migration, na reserva de cota de `salvarArquivo`/`salvarArquivos`); a `nutri` só toca a própria linha, sem trocar o `id` nem mudar as colunas da admin (`status`, `wa_cota_mensal`, `taxa_faltas_base`, `go_live_em`, `dpa_*`), com `armazenamento_bytes` livre (o `apagarArquivo` dela devolve o espaço); `worker`, admin e contexto vazio livres no UPDATE; testes em `src/db/tenants-gatilho.test.ts`. Plano 27 (0135, PR 1): `app_questionario_envios_regras`, `app_recordatorios_regras`, `app_recordatorio_itens_colunas_fixas`, `app_recordatorio_itens_sem_worker`, `app_recordatorio_itens_titular_ativo` (P27-01f), `app_metas_paciente_regras` e `app_metas_registros_regras` (gatilhos BEFORE, `SECURITY INVOKER`, com `SET search_path = public, pg_temp` e nomes com `public.`; o padrão QP-D35 e as regras de cada papel na [§2.5.14](#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1)); testes em `src/modules/questionarios/banco.test.ts`, `src/modules/metas/banco.test.ts` e `src/modules/recordatorio/banco.test.ts`.
Plano 22 (0128): `app_exam_interpretacoes_regras` e `app_exam_versoes_regras` (BEFORE INSERT; contexto vazio e `worker`
recusados antes de tudo, os papéis que não são `nutri` caem na RLS sem ler `patients`, e na `nutri` o autor e a hora vêm
do banco e o titular bloqueado ou anonimizado é recusado; a ordem e o porquê em [§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22));
testes em `src/modules/exames/banco.test.ts`.

Plano 26 (0139): as quatro peças `SECURITY DEFINER` da recepção estão na tabela acima (testes no `describe` "Plano 26: peças SECURITY DEFINER da recepção com dono NOBYPASSRLS", `src/db/migrate-owner.test.ts:1574`); a `app_recepcao_tem_financeiro()` é `SECURITY INVOKER` (§2.6.9). Os gatilhos de defesa do plano — `app_equipe_membros_regras`, `app_patients_da_recepcao`, `app_patient_cadastro_da_recepcao`, `app_appointments_da_recepcao`, `app_tenants_so_nutri` — e as funções refeitas `app_fin_lancamentos_regras` e `app_appointments_regras_pedido` estão na [§2.6.9](#269-sessão-da-recepção-plano-26-pr-2); testes em `src/db/recepcao-banco.test.ts`.
`app_patients_ia_quem`) e `app_lembretes_rotina_sem_apagar` (BEFORE DELETE); testes em `src/modules/lembretes/banco.test.ts`. Plano 21
(0125, número provisório): `app_anthropometry_colunas_fixas` (BEFORE UPDATE em `anthropometry`: colunas fixas, mudança
clínica só com a versão desta transação, `updated_at` pelo banco), `app_anthropometry_files_regras` (BEFORE INSERT),
`app_anthropometry_files_imutavel` (BEFORE UPDATE), `app_anthropometry_files_sem_apagar` (BEFORE DELETE) e
`app_anthropometry_versoes_regras` (BEFORE INSERT); as regras de cada um na §2.5.15; testes em
`src/db/avaliacao-fisica-schema.test.ts`.

Funções sem `SECURITY DEFINER` de apoio: `app_unaccent` (wrapper `IMMUTABLE` para índice, Plano 04, D6; `0040`), `app_versao_atende(text, text)` (o `versaoAtende` de `textos-legais.ts` em SQL, usado pelas funções da IA Nutri; Plano 15, `0117`), `app_etiquetas_validas` (CHECK de etiquetas; `0082`), `app_audit_row_change` (gatilho; §2.8) e as `app_paciente_colunas_*` (§2.6.6).
Plano 25 (`0133_rls_mensagens`, em produção desde 24/11/2026, #70): os gatilhos BEFORE `app_chat_conversas_regras`, `app_chat_mensagens_regras`,
`app_chat_leituras_regras` e `app_recados_regras` (`SECURITY INVOKER`, `search_path` fixo, `42501`; regras na
[§2.5.14](#2514-mensagens-e-recados-mensagensts-plano-25) e na regra 2 do `CLAUDE.md`) e as três funções da tabela acima,
no molde da `0083`/`0117` (troca de papel com `set_config(…, true)` e contexto restaurado). As três são provadas no
cluster com dono sem superusuário e `NOBYPASSRLS`, como em produção: `describe('Plano 25: peças SECURITY DEFINER com dono
NOBYPASSRLS')` em `src/db/migrate-owner.test.ts:593` (CH-D51), inclusive o "hoje" no fuso do consultório.

Funções sem `SECURITY DEFINER` de apoio: `app_unaccent` (wrapper `IMMUTABLE` para índice, Plano 04, D6; `0040`), `app_versao_atende(text, text)` (o `versaoAtende` de `textos-legais.ts` em SQL, usado pelas funções da IA Nutri; Plano 15, `0117`), `app_etiquetas_validas` (CHECK de etiquetas; `0082`), `app_audit_row_change` (gatilho; §2.8), as `app_paciente_colunas_*` (§2.6.6) e, do Plano 27 (QP-D56, `0137:88-106`), `app_dia_no_fuso(timestamptz, text)` (função pura: o dia de um instante no fuso dado; os testes a chamam com um instante fixo) e `app_hoje_do_tenant()` (o "hoje" no fuso do tenant de `app.tenant_id`, com o `now()` da transação; nulo sem `app.tenant_id`; lê `tenants`, que não tem RLS), as duas `STABLE`, `SECURITY INVOKER`, com `search_path` fixo e `REVOKE ALL … FROM PUBLIC` + `GRANT EXECUTE … TO nutri_app_role` (provado com migrator sem superusuário em `src/db/migrate-owner.test.ts`, caso "Plano 27"); `app_hoje_do_tenant()` é a régua do "hoje ou ontem" de `metas_registros_regras`.

### 2.6.9 Sessão da recepção (Plano 26, PR 2)

Negação por padrão em duas camadas (RE-D15, RE-D16): no banco, toda tabela com `tenant_id` nasce negada à sessão
`recepcao` e só as de `RECEPCAO_LIBERADO` ganham comandos; no app, só as rotas de `ROTAS_DA_RECEPCAO` aceitam a recepção
(`requireEquipe`, [§3.7](03-autenticacao-e-acesso.md#37-guardas-por-papel)). Tudo na custom `drizzle/0135_rls_recepcao.sql`, escrita em três tarefas (RE-D54): blocos 1
e 2 na T4, o 3 na T5a, o 4 e o 5 na T5b, e o 6 no rebase sobre o Plano 25. As políticas novas só pegam o papel `recepcao`: para `nutri`, `paciente`,
`worker`, `publico` e `conta` nada muda.

**Bloco 1, negação (RN-505).** `app_deny_recepcao` e `app_allow_recepcao` (§2.6.5); `app_enable_tenant_rls` refeita com o
corpo da 0070 e `PERFORM app_deny_recepcao(tbl)` no fim (`:52-64`); um laço sobre `pg_policies` (`schemaname = 'public'`,
`policyname = 'tenant_isolation'`) põe `recepcao_negada` em toda tabela que já existia (`:66-73`). Sem `SET LOCAL
lock_timeout`: o limite vem da conexão do migrador (§2.3, RE-D64).

**Bloco 6, o Plano 25 diante da recepção (CH-D33 e CH-D71 da spec do 25).** As sete tabelas do chat e dos recados
(`chat_configuracoes`, `chat_horarios`, `chat_conversas`, `chat_mensagens`, `chat_leituras`, `chat_avisos_nutri`, `recados`)
já existem quando a custom roda e ganham a `recepcao_negada` pelo laço do bloco 1; nenhuma entra em `RECEPCAO_LIBERADO`
(conversa é prontuário; recado e configuração por simplicidade no v1). O bloco refaz os quatro gatilhos do 25
(`app_chat_conversas_regras`, `app_chat_mensagens_regras`, `app_chat_leituras_regras`, `app_recados_regras`) com o corpo da
`0133_rls_mensagens` e a `recepcao` na lista dos papéis que a RLS nega (devolvem `NEW`; a recusa vem da `recepcao_negada`,
não do 42501 "papel desconhecido" do gatilho, que continua para qualquer outro valor). As três `SECURITY DEFINER` do 25
recusam a recepção pela própria guarda e ficam como estão (`FUNCOES_COM_PAPEL`: "recusa"). Prova em
`src/modules/mensagens/banco.test.ts` ("papel desconhecido … a recepcao cai na RLS").

**Bloco 3, liberações e condições (RN-506 a RN-508; `:153-394`).**

| Tabela | Comandos (`app_allow_recepcao`) | Condições (RESTRICTIVE) e gatilhos |
|---|---|---|
| `patients` | select, insert, update | `recepcao_cond_paciente_visivel` (`status <> 'bloqueado' AND anonimizado_em IS NULL`, no `USING` e no `WITH CHECK`: ela também não leva ninguém a bloqueado); gatilho `patients_da_recepcao` |
| `patient_cadastro` | select, insert, update | `recepcao_cond_paciente_visivel` (por `EXISTS` no paciente, com os filtros escritos, sem depender da RLS de `patients` dentro da subconsulta); gatilho `patient_cadastro_da_recepcao` |
| `appointments` | select, insert, update | `recepcao_cond_paciente_visivel` (`EXISTS`); gatilho `appointments_da_recepcao` |
| `notifications` | select, insert, update | `recepcao_cond_paciente_visivel` (`EXISTS`) e `recepcao_cond_notificacoes_da_agenda` (`tipo` em `TIPOS_DA_AGENDA`: `lembrete_24h`, `lembrete_2h`, `consulta_marcada`, `consulta_cancelada`, `resposta_confirmacao`, `resposta_remarcar` e `pedido_nao_confirmado`; sem `convite_paciente`, RE-D37, nem `aniversario`) |
| `availability_rules`, `availability_blocks` | select | — (o motivo do bloqueio não sai do módulo) |
| `audit_log` | insert | — (o gatilho de auditoria e o `auditRead` gravam com o papel de quem age; a recepção não lê a trilha) |
| `fin_configuracoes`, `fin_categorias` | select | `recepcao_cond_financeiro` |
| `fin_lancamentos` | select, insert, update | `recepcao_cond_financeiro` e `recepcao_cond_paciente_visivel` (`patient_id IS NULL OR EXISTS`); `fin_lancamentos_regras` refeita |
| `locais_atendimento` (Plano 23) | select | — (continua `staff_only`; o link da sala não sai do módulo) |
| `equipe_membros` | select | `recepcao_cond_propria_linha` (§2.5.14) |

`public_booking_requests` (pedidos de pessoa nova, Plano 23) continua negada (RE-D59): os pedidos de paciente cadastrado
são consultas `solicitada` em `appointments`. Toda condição começa por `app_current_role() IS DISTINCT FROM 'recepcao' OR
…`: para os outros papéis o `OR` para no primeiro termo. `recepcao_cond_financeiro` chama `(SELECT
app_recepcao_tem_financeiro())` — `SECURITY INVOKER`, `STABLE`, `search_path` fixo, lê pela RLS da recepção a própria
linha ativa de `equipe_membros` com `financeiro` (`:237-244`); dentro do `SELECT` vira um `InitPlan`, avaliado uma vez por
consulta (caso "a permissão é avaliada uma vez por consulta" de `src/db/recepcao-banco.test.ts:544`). Desativada ou sem
a linha: falso. Paciente escondido (bloqueado ou anonimizado) é falha fechada (RE-D40): o SELECT e o UPDATE não alcançam a
linha, e o INSERT com o id dele é recusado pela política.

`fin_lancamentos_regras` refeita (`:274-390`, corpo da 0123): os ramos "papel diferente de `nutri` → a RLS recusa" passam a
"papel fora de (`nutri`, `recepcao`)"; na recepção, linha de outro consultório → `RETURN NEW` sem ler o paciente (a RLS
recusa), e o paciente lido `FOR KEY SHARE` e **não achado** → 42501 "paciente não encontrado" (`:306`, `:375`), no INSERT
e no UPDATE — sem isso, `v_status` nulo passaria. A nutricionista segue como na 0123 (RN-315); `criado_por`,
`cancelado_por` e `cancelado_em` vêm da sessão e do relógio para as duas.

**Bloco 4, gatilhos de colunas por lista branca (RN-508, RN-509, RN-512; RE-D41).** Só agem na sessão `recepcao` e no
consultório da sessão (linha de outro consultório → `RETURN NEW`, e a RLS recusa com a mensagem que o teste de isolamento
espera). Comparam `to_jsonb(NEW)` sem as colunas livres com o padrão: coluna nova de outro plano nasce fixa para a recepção
até alguém decidir liberá-la. Todos com `SET search_path = public, pg_temp`.

| Gatilho (BEFORE) | INSERT | UPDATE |
|---|---|---|
| `patients_da_recepcao` (`:407-429`) | Só `nome`, `data_nascimento`, `sexo`, `email`, `telefone_e164` (e `id`, `tenant_id`, `created_at`, `updated_at`), com `status = 'ativo'`, `origem = 'nutri'` e o resto nulo (`user_id`, bloqueio, anonimização, IA, peso oculto, lembretes, WhatsApp); `created_at := now()` (os novos do relatório de Pacientes) | Só mudam `nome`, `data_nascimento`, `sexo`, `telefone_e164` e `updated_at`; o **e-mail é fixo** (RE-D37); reenviar o mesmo valor passa (compara o valor, não a presença no `SET`) |
| `patient_cadastro_da_recepcao` (`:436-457`) | Só CPF, nome social, estado civil, escolaridade, ocupação, nacionalidade, naturalidade, telefone fixo e endereço (e as colunas de sistema); o resto nulo — a `observacao` e a `identidade_genero` (RE-D38) | O que está fora da lista não muda, nem para apagar |
| `appointments_da_recepcao` (`:473-531`; dispara antes de `appointments_link_da_sala` e `appointments_regras_pedido`, ordem alfabética) | Só a consulta `agendada` de `origem = 'nutri'`, sem presença, confirmação, cancelamento, motivo, pedido de remarcação nem `remarcada_de`; paciente, horário, modalidade, link e local livres; `created_at := now()` | Mudam só horário, modalidade, link, local, situação, confirmação, cancelamento, pedido de remarcação, presença e `updated_at` (paciente, origem, `remarcada_de` e o motivo do cancelamento fixos, RE-D44). Situação: agendada ⇄ confirmada; agendada/confirmada → cancelada por `'nutri'`; agendada/confirmada → faltou depois do início, sem mudar o início e com `app_consulta_tem_atendimento` falso (nulo também recusa, RE-D62); solicitada → agendada (aceite) ou → cancelada por `'pedido_recusado'` (recusa). Nunca → realizada; consulta encerrada (cancelada, realizada, faltou) não muda em nada. `cancelada_em` e `presenca_em` do `clock_timestamp()`; `confirmada_via` só fica como está ou vai a nulo |
| `tenants_so_nutri` (`:536-546`) | — (INSERT e DELETE já recusados a toda sessão por `tenants_por_sessao`) | Todo UPDATE de `tenants` na sessão dela → 42501, mesmo sem mudança (RN-512); os outros papéis passam |

O bloco 4 também refaz `app_appointments_regras_pedido` (`:552-658`) com o corpo da 0131 (Plano 23) e a recepção só nos
dois pontos do papel: o aceite (`solicitada → agendada`, `:602`) e a recusa (`('recepcao', 'pedido_recusado')`, `:608`),
como a nutricionista (RE-D59); os ramos do paciente, do público, do `worker` e do `'sistema'` não mudam. Mudou a função
depois (outro plano): recopiar na custom o corpo mais recente e manter o papel `recepcao` nos dois pontos — o teste
`src/db/recepcao-gatilhos-copiados.test.ts` compara o corpo da custom com o da última migration anterior a ela no
`_journal.json` que define a função, com só as duas trocas (o mesmo vale para os quatro gatilhos do chat do bloco 6).

**Bloco 5, peças `SECURITY DEFINER` (RN-510, RE-D62, RE-D71; `:660-827`).** `app_retorno_das_consultas`,
`app_previsoes_de_retorno`, `app_consulta_tem_atendimento` e `app_cpf_em_uso`, no molde da 0083: só `nutri` e `recepcao`
com tenant; guardam `app.role` e `app.patient_id`, trocam para `worker` sem paciente, filtram à mão pelo tenant e pelo
paciente visível (a `app_cpf_em_uso`, por qualquer paciente, sem devolver qual) e devolvem o contexto do chamador antes de
retornar; `search_path` fixo, nomes com `public.`, `REVOKE ALL … FROM PUBLIC` e `GRANT EXECUTE … TO nutri_app_role`
(tabela da §2.6.8). Devolvem só ids, o selo, a previsão ou o booleano. Guarda de módulo liberado à recepção que leia
tabela negada a ela (como `consultations`) volta vazia pela RLS e passaria calada: vira função booleana assim, ou recusa.

**As quatro listas** (fonte da verdade; cada uma tem a sua guarda):

| Lista | Onde | O que declara | Guarda |
|---|---|---|---|
| `RECEPCAO_LIBERADO` | `src/db/rls-guard.ts:310` | Tabela → comandos liberados e o motivo (a matriz acima) | `findRecepcaoViolations` (`:410`) |
| `RECEPCAO_CONDICOES` | `src/db/rls-guard.ts:369` | Tabela → política `recepcao_cond_<assunto>` → comando e a **expressão inteira** do `USING` e do `WITH CHECK`, escrita como o Postgres a guarda (com os `::text`) e comparada por igualdade depois de normalizar | idem |
| `FUNCOES_COM_PAPEL` | `src/db/rls-guard.ts:494` | Função → decisão para a recepção (`recusa`, `como nutri`, `não se aplica`, `sem mudança`, `só recepcao`; `DecisaoDaRecepcao`, `:491`) e o motivo | `findPapelEmFuncoesViolations` (`:585`) |
| `ROTAS_DA_RECEPCAO` e `FORA_DO_PAINEL` (app) | `src/app/painel/rotas-da-recepcao.ts:15`, `:29` | As páginas, rotas da API e actions do painel que chamam `requireEquipe`; fora do painel, as rotas que aceitam a recepção pela lista de papéis | Testes de fonte `rotas-da-recepcao.test.ts` e `papeis-fora-do-painel.test.ts` ([§7.4.3](07-testes-qualidade-e-processo.md#743-guardas-de-código-leitura-do-fonte)) |

`findRecepcaoViolations`: toda política `recepcao*` do schema `public` tem um dos três nomes (`recepcao_negada`,
`recepcao_sem_<cmd>`, `recepcao_cond_<assunto>`, `NOME_DA_RECEPCAO`, `:403`); toda condição é RESTRICTIVE, está em
`RECEPCAO_CONDICOES`, começa pela negação da recepção seguida de `OR` e bate em comando e expressão, e toda condição
declarada existe no banco; toda tabela com `tenant_id` fora de `RLS_EXCEPTIONS` tem só a `recepcao_negada` (ALL,
RESTRICTIVE, a negação nos dois lados) ou, se está em `RECEPCAO_LIBERADO`, exatamente as `recepcao_sem_<cmd>` dos comandos
não liberados, com comando, RESTRICTIVE e a expressão (como a B-5). Conferir a expressão inteira, e não um trecho, fecha
`… OR NOT (…)` e `… OR true` (revisão da T4). `findPapelEmFuncoesViolations`: toda função do `public` cujo corpo
(`prosrc` e, nas `BEGIN ATOMIC`, `pg_get_function_sqlbody`) cita `'nutri'`, `app_current_role` ou
`current_setting('app.role'` (`CITA_PAPEL`, `:576`), e todo gatilho de tabela de `RECEPCAO_LIBERADO` que lê `patients` ou uma
tabela negada à recepção (a classe da RE-D62), precisa de decisão; nome na lista que não existe em `pg_proc` também quebra.
`findStaleExceptions` cobre `RECEPCAO_LIBERADO` e `RECEPCAO_CONDICOES`. Testes: `src/db/rls-guard.test.ts:310-502`, com
controles positivos em tabelas e funções de rascunho.

Plano que entrar depois do PR 2 com tabela nova: nada a fazer para negar (o `app_enable_tenant_rls` já nega); para liberar
à recepção, `app_allow_recepcao` + `RECEPCAO_LIBERADO` (e a condição em `RECEPCAO_CONDICOES`); função nova que olha o papel,
ou gatilho de tabela liberada que lê `patients`, ganha a decisão em `FUNCOES_COM_PAPEL`; tipo novo de `notifications`
entra em `TIPOS_DA_AGENDA` (e na política) ou em `TIPOS_FORA_DA_RECEPCAO` (`src/modules/notificacoes/tipos.ts:94`, `:109`;
teste "tipos da agenda × política × CHECK" em `tipos.test.ts:32`).
Funções sem `SECURITY DEFINER` de apoio: `app_unaccent` (wrapper `IMMUTABLE` para índice, Plano 04, D6; `0040`), `app_versao_atende(text, text)` (o `versaoAtende` de `textos-legais.ts` em SQL, usado pelas funções da IA Nutri; Plano 15, `0117`), `app_etiquetas_validas` (CHECK de etiquetas; `0082`), `app_audit_row_change` (gatilho; §2.8), as `app_paciente_colunas_*` (§2.6.6) e, do Plano 27 (QP-D56, `0135:88-106`), `app_dia_no_fuso(timestamptz, text)` (função pura: o dia de um instante no fuso dado; os testes a chamam com um instante fixo) e `app_hoje_do_tenant()` (o "hoje" no fuso do tenant de `app.tenant_id`, com o `now()` da transação; nulo sem `app.tenant_id`; lê `tenants`, que não tem RLS), as duas `STABLE`, `SECURITY INVOKER`, com `search_path` fixo e `REVOKE ALL … FROM PUBLIC` + `GRANT EXECUTE … TO nutri_app_role` (provado com migrator sem superusuário em `src/db/migrate-owner.test.ts`, caso "Plano 27"); `app_hoje_do_tenant()` é a régua do "hoje ou ontem" de `metas_registros_regras`.

---

## 2.7 Guardas no CI

As listas de `src/db/rls-guard.ts` e `src/db/audit-guard.ts` são a fonte da verdade do código. Os testes comparam cada lista com o catálogo do banco (`pg_policies`, `pg_trigger`) nos dois sentidos possíveis e também com nomes que não existem mais (`findStaleExceptions`, `src/db/rls-guard.ts:85`). Rodam no `pnpm test` do CI (`.github/workflows/ci.yml:118`, job `test`, no runner próprio). O porquê de conferir a expressão (e não só o nome) e de "negar por padrão" está em [§7.4.1](07-testes-qualidade-e-processo.md#741-guardas-de-banco-catálogo-do-postgres).

| Lista | Conteúdo hoje | Guarda | Teste |
|---|---|---|---|
| `RLS_EXCEPTIONS` (`rls-guard.ts:9`) | `user`, `consents`, `invites`, `document_verifications` (Plano 10A) | `findRlsViolations` (`:57`): toda tabela com `tenant_id` fora da lista tem RLS habilitada, forçada e `tenant_isolation`; com `patient_id` (ou `patients`), também `patient_isolation` | `src/db/rls-guard.test.ts:57-88` |
| `PATIENT_POLICY_EXCEPTIONS` (`:20`) | `stored_files` (política própria `paciente_arquivos`) | idem | idem |
| `STAFF_ONLY` (`:105`) | `patient_tags`, `patient_tag_links`, `consultation_notes`, `availability_rules`, `availability_blocks`, `public_booking_requests`, `whatsapp_conexoes`, `signed_document_notes` (Plano 10A), `ia_tarefas`, `ia_uso` (Plano 11), `ia_geracoes_modelos` (Plano 14B-1), `lembretes_rotina_envios` (Plano 17), `fin_configuracoes`, `fin_categorias` e `fin_lancamentos` (Plano 20, F-D1: o titular recebe o que é dele pela exportação, por inclusão explícita), `equipe_membros` (Plano 26, `:126`), `anthropometry_files`, `anthropometry_versoes` (Plano 21), `referencias_nutrientes`, `refeicoes_modelo`, `refeicoes_modelo_itens`, `listas_substituicao`, `listas_substituicao_grupos`, `listas_substituicao_itens` (Plano 19: biblioteca do consultório) | `findStaffOnlyViolations` (`:129`): cada tabela da lista tem `staff_only` RESTRICTIVE | `rls-guard.test.ts:90-106` |
| `PUBLICO_LIBERADO` (`:147`) | `availability_rules` e `availability_blocks` (`select`); `appointments`, `patients`, `notifications` (`select`, `insert`); `audit_log` (`insert`); `public_booking_requests` (`select`, `insert`, `update`) | `findPublicoViolations` (`:158`): fora da lista, exatamente `publico_negado`; na lista, exatamente as `publico_sem_<cmd>` dos comandos negados, com comando e RESTRICTIVE certos | `rls-guard.test.ts:108-148` |
| `PACIENTE_ESCREVE` (`:194`) | `patients` (`update`); `appointments`, `notifications`, `data_exports` (`insert`, `update`); `audit_log`, `stored_files`, `access_events`, `diary_entries`, `privacy_requests`, `content_views`, `signed_document_receipts` (`insert`); `push_subscriptions`, `content_favorites` (`insert`, `delete`); `document_access_codes` (`insert`, `update`; Plano 10A); `exam_submissions` (`insert`, `update`) e `exam_submission_files` (`insert`) (Plano 12); `ia_autorizacoes` (`insert`; Plano 14A, `:211`); `ia_nutri_mensagens` (`update`) e `ia_nutri_consentimentos` (`insert`) (Plano 15, `:212-213`); `lembretes_rotina` (`update`; Plano 17, `:214`); o motivo de `patients` cita a pausa dos lembretes desde o Plano 17 | `findPacienteEscritaViolations` (`:223`): cada comando não liberado tem `paciente_sem_<cmd>` com nome, comando, RESTRICTIVE **e a expressão** certa (B-5); comando liberado não pode ter a negação | `rls-guard.test.ts:150-219` |
| `CONTEUDO_POR_AUDIENCIA` (`:252`) | `contents`, `recipes`, `recipe_ingredients` | `findConteudoAudienciaViolations` (`:280`): `paciente_conteudo_visivel` RESTRICTIVE `FOR SELECT` com trechos obrigatórios da expressão (R11; desde o Plano 19, também `fromplano_conteudos` e `pl.status='publicado'::text`, `AUDIENCIA_EXIGE`) | `rls-guard.test.ts:221+` |
| `ESCRITA_POR_AUDIENCIA` (`:274`) | `content_views` → `paciente_conteudo_visto`; `content_favorites` → `paciente_conteudo_favorito` | idem, `FOR INSERT` | idem |
| `AUDIT_EXCEPTIONS` (`audit-guard.ts:4`) | `audit_log`, `invites`, `consents`, `notifications`, `push_subscriptions`, `access_events`, `stored_files`, `content_views`, `content_favorites`, `document_access_codes` (Plano 10A), `ia_autorizacoes` (Plano 14A: consentimento, não dado de saúde; a linha é a prova, como `consents`), `ia_nutri_consentimentos` (Plano 15, pelo mesmo motivo), `lembretes_rotina_envios` (Plano 17: registro técnico do último horário enviado, sem dado clínico; a configuração, em `lembretes_rotina`, é auditada) | `findAuditViolations` (`:24`): toda tabela com `patient_id` (ou `patients`) tem o gatilho `audit_row_change` | `src/db/audit-guard.test.ts:10-50` |
| `RECEPCAO_LIBERADO` (Plano 26, `:310`) | `equipe_membros` (`select`); `patients`, `patient_cadastro`, `appointments`, `notifications`, `fin_lancamentos` (`select`, `insert`, `update`); `availability_rules`, `availability_blocks`, `fin_configuracoes`, `fin_categorias`, `locais_atendimento` (`select`); `audit_log` (`insert`) | `findRecepcaoViolations` (`:410`): fora da lista, exatamente `recepcao_negada`; na lista, exatamente as `recepcao_sem_<cmd>` dos comandos negados, com nome, comando, RESTRICTIVE e a expressão (B-5); nome `recepcao_*` fora dos três padrões quebra ([§2.6.9](#269-sessão-da-recepção-plano-26-pr-2)) | `rls-guard.test.ts:310-448` |
| `RECEPCAO_CONDICOES` (Plano 26, `:369`) | `recepcao_cond_propria_linha` (`equipe_membros`), `recepcao_cond_paciente_visivel` (`patients`, `patient_cadastro`, `appointments`, `notifications`, `fin_lancamentos`), `recepcao_cond_notificacoes_da_agenda` (`notifications`), `recepcao_cond_financeiro` (as três `fin_*`) | idem: toda `recepcao_cond_*` RESTRICTIVE, declarada, começando pela negação da recepção e com o comando e a expressão inteira iguais; toda declarada existe | idem |
| `FUNCOES_COM_PAPEL` (Plano 26, `:494`) | Cada função do `public` que olha o papel e cada gatilho de tabela liberada à recepção que lê `patients` ou tabela negada a ela, com a decisão (`recusa`, `como nutri`, `não se aplica`, `sem mudança`, `só recepcao`) | `findPapelEmFuncoesViolations` (`:585`): função ou gatilho sem decisão, ou nome que não existe em `pg_proc` | `rls-guard.test.ts:450-502` |
| `STAFF_ONLY` (`:105`) | `patient_tags`, `patient_tag_links`, `consultation_notes`, `availability_rules`, `availability_blocks`, `public_booking_requests`, `whatsapp_conexoes`, `signed_document_notes` (Plano 10A), `ia_tarefas`, `ia_uso` (Plano 11), `ia_geracoes_modelos` (Plano 14B-1), `lembretes_rotina_envios` (Plano 17), as três `fin_*` (Plano 20), `anthropometry_files` e `anthropometry_versoes` (Plano 21, `:121-122`) | `findStaffOnlyViolations` (`:125`): cada tabela da lista tem `staff_only` RESTRICTIVE | `rls-guard.test.ts:59-76` |
| `PUBLICO_LIBERADO` (`:138`) | `availability_rules` e `availability_blocks` (`select`); `appointments`, `patients`, `notifications` (`select`, `insert`); `audit_log` (`insert`); `public_booking_requests` (`select`, `insert`, `update`) | `findPublicoViolations` (`:149`): fora da lista, exatamente `publico_negado`; na lista, exatamente as `publico_sem_<cmd>` dos comandos negados, com comando e RESTRICTIVE certos | `rls-guard.test.ts:77-118` |
| `PACIENTE_ESCREVE` (`:185`) | `patients` (`update`); `appointments`, `notifications`, `data_exports` (`insert`, `update`); `audit_log`, `stored_files`, `access_events`, `diary_entries`, `privacy_requests`, `content_views`, `signed_document_receipts` (`insert`); `push_subscriptions`, `content_favorites` (`insert`, `delete`); `document_access_codes` (`insert`, `update`; Plano 10A); `exam_submissions` (`insert`, `update`) e `exam_submission_files` (`insert`) (Plano 12); `ia_autorizacoes` (`insert`; Plano 14A, `:202`); `ia_nutri_mensagens` (`update`) e `ia_nutri_consentimentos` (`insert`) (Plano 15, `:203-204`); `lembretes_rotina` (`update`; Plano 17, `:205`); o motivo de `patients` cita a pausa dos lembretes desde o Plano 17 | `findPacienteEscritaViolations` (`:213`): cada comando não liberado tem `paciente_sem_<cmd>` com nome, comando, RESTRICTIVE **e a expressão** certa (B-5); comando liberado não pode ter a negação | `rls-guard.test.ts:119-189` |
| `CONTEUDO_POR_AUDIENCIA` (`:242`) | `contents`, `recipes`, `recipe_ingredients` | `findConteudoAudienciaViolations` (`:270`): `paciente_conteudo_visivel` RESTRICTIVE `FOR SELECT` com trechos obrigatórios da expressão (R11) | `rls-guard.test.ts:190+` |
| `ESCRITA_POR_AUDIENCIA` (`:264`) | `content_views` → `paciente_conteudo_visto`; `content_favorites` → `paciente_conteudo_favorito` | idem, `FOR INSERT` | idem |
| `AUDIT_EXCEPTIONS` (`audit-guard.ts:4`) | `audit_log`, `invites`, `consents`, `notifications`, `push_subscriptions`, `access_events`, `stored_files`, `content_views`, `content_favorites`, `document_access_codes` (Plano 10A), `ia_autorizacoes` (Plano 14A: consentimento, não dado de saúde; a linha é a prova, como `consents`), `ia_nutri_consentimentos` (Plano 15, pelo mesmo motivo), `lembretes_rotina_envios` (Plano 17: registro técnico do último horário enviado, sem dado clínico; a configuração, em `lembretes_rotina`, é auditada) | `findAuditViolations` (`:23`): toda tabela com `patient_id` (ou `patients`) tem o gatilho `audit_row_change` | `src/db/audit-guard.test.ts:10-46` |

A guarda de `STAFF_ONLY` confere só o sentido lista → banco. Uma `staff_only` criada sem entrada na lista não quebra o CI; a regra 2 do CLAUDE.md manda fazer as duas coisas. Pior: **nenhuma guarda detecta a tabela que deveria ser `staff_only` quando se esquecem o SQL e a lista**. `findStaffOnlyViolations` (`rls-guard.ts:129`) e a matriz de `test/isolamento.test.ts` só percorrem as tabelas já listadas em `STAFF_ONLY`; a tabela esquecida fica só com `patient_isolation`, e o paciente continua lendo as próprias linhas. Quem decide que a tabela é interna da equipe é a revisão, não o CI.

Outros testes de isolamento:

- `test/isolamento.test.ts` (RNF-07, US-006; detalhe em [§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts)): exige uma fábrica em `FABRICAS` (`:24`) para **toda** tabela com `tenant_id` fora de `RLS_EXCEPTIONS` (`:463-466`). Com dois tenants e dois pacientes por tenant, tenta ler, alterar, excluir e gravar linha alheia em cada contexto (`nutri` de outro tenant, `paciente`, `publico`, `conta`). Tabela-mãe com FK `NO ACTION` entra em `ULTIMAS` (`:300`), apagada por último (desde o Plano 17, também `lembretes_rotina`, mãe com cascata de `lembretes_rotina_envios`; `fin_categorias`, do Plano 20, fica fora: a única filha, `fin_lancamentos`, está em `SEM_DELETE`, e `SO_APAGA.fin_categorias` deixa de fora as categorias com lançamento). Fábrica que a equipe não pode semear roda com outro papel por `PAPEL_DA_FABRICA` (`:215`; Plano 17: `lembretes_rotina_envios` como `worker`).
| `STAFF_ONLY` (`:105`) | `patient_tags`, `patient_tag_links`, `consultation_notes`, `availability_rules`, `availability_blocks`, `public_booking_requests`, `whatsapp_conexoes`, `signed_document_notes` (Plano 10A), `ia_tarefas`, `ia_uso` (Plano 11), `ia_geracoes_modelos` (Plano 14B-1), `lembretes_rotina_envios` (Plano 17), `fin_configuracoes`, `fin_categorias` e `fin_lancamentos` (Plano 20, F-D1: o titular recebe o que é dele pela exportação, por inclusão explícita), `anamnesis_templates` (Plano 27, QP-D25: o paciente recebe as perguntas pela cópia no envio) e `metas_modelos` (Plano 27, `:121-122`), `anthropometry_files`, `anthropometry_versoes` (Plano 21) | `findStaffOnlyViolations` (`:125`): cada tabela da lista tem `staff_only` RESTRICTIVE | `rls-guard.test.ts:85-101` |
| `PUBLICO_LIBERADO` (`:143`) | `availability_rules` e `availability_blocks` (`select`); `appointments`, `patients`, `notifications` (`select`, `insert`); `audit_log` (`insert`); `public_booking_requests` (`select`, `insert`, `update`) | `findPublicoViolations` (`:154`): fora da lista, exatamente `publico_negado`; na lista, exatamente as `publico_sem_<cmd>` dos comandos negados, com comando e RESTRICTIVE certos | `rls-guard.test.ts:103-143` |
| `PACIENTE_ESCREVE` (`:190`) | `patients` (`update`); `appointments`, `notifications`, `data_exports` (`insert`, `update`); `audit_log`, `stored_files`, `access_events`, `diary_entries`, `privacy_requests`, `content_views`, `signed_document_receipts` (`insert`); `push_subscriptions`, `content_favorites` (`insert`, `delete`); `document_access_codes` (`insert`, `update`; Plano 10A); `exam_submissions` (`insert`, `update`) e `exam_submission_files` (`insert`) (Plano 12); `ia_autorizacoes` (`insert`; Plano 14A, `:207`); `ia_nutri_mensagens` (`update`) e `ia_nutri_consentimentos` (`insert`) (Plano 15, `:208-209`); `lembretes_rotina` (`update`; Plano 17, `:210`); `questionario_envios` (`update`: o paciente, com e sem login, só responde) e `metas_registros` (`insert`, `update`: só o paciente com login, pela política `paciente_meta_registro_com_conta`) (Plano 27, `:211-212`); o motivo de `patients` cita a pausa dos lembretes desde o Plano 17 | `findPacienteEscritaViolations` (`:220`): cada comando não liberado tem `paciente_sem_<cmd>` com nome, comando, RESTRICTIVE **e a expressão** certa (B-5); comando liberado não pode ter a negação | `rls-guard.test.ts:145-214` |
| `CONTEUDO_POR_AUDIENCIA` (`:249`) | `contents`, `recipes`, `recipe_ingredients` | `findConteudoAudienciaViolations` (`:277`): `paciente_conteudo_visivel` RESTRICTIVE `FOR SELECT` com trechos obrigatórios da expressão (R11) | `rls-guard.test.ts:216+` |
| `ESCRITA_POR_AUDIENCIA` (`:271`) | `content_views` → `paciente_conteudo_visto`; `content_favorites` → `paciente_conteudo_favorito` | idem, `FOR INSERT` | idem |
| `AUDIT_EXCEPTIONS` (`audit-guard.ts:4`) | `audit_log`, `invites`, `consents`, `notifications`, `push_subscriptions`, `access_events`, `stored_files`, `content_views`, `content_favorites`, `document_access_codes` (Plano 10A), `ia_autorizacoes` (Plano 14A: consentimento, não dado de saúde; a linha é a prova, como `consents`), `ia_nutri_consentimentos` (Plano 15, pelo mesmo motivo), `lembretes_rotina_envios` (Plano 17: registro técnico do último horário enviado, sem dado clínico; a configuração, em `lembretes_rotina`, é auditada) | `findAuditViolations` (`:23`): toda tabela com `patient_id` (ou `patients`) tem o gatilho `audit_row_change` | `src/db/audit-guard.test.ts:10-50` |

A guarda de `STAFF_ONLY` confere só o sentido lista → banco. Uma `staff_only` criada sem entrada na lista não quebra o CI; a regra 2 do CLAUDE.md manda fazer as duas coisas. Pior: **nenhuma guarda detecta a tabela que deveria ser `staff_only` quando se esquecem o SQL e a lista**. `findStaffOnlyViolations` (`rls-guard.ts:125`) e a matriz de `test/isolamento.test.ts` só percorrem as tabelas já listadas em `STAFF_ONLY`; a tabela esquecida fica só com `patient_isolation`, e o paciente continua lendo as próprias linhas. Quem decide que a tabela é interna da equipe é a revisão, não o CI.

Outros testes de isolamento:

- `test/isolamento.test.ts` (RNF-07, US-006; detalhe em [§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts)): exige uma fábrica em `FABRICAS` (`:24`) para **toda** tabela com `tenant_id` fora de `RLS_EXCEPTIONS` (`:466-468`). Com dois tenants e dois pacientes por tenant, tenta ler, alterar, excluir e gravar linha alheia em cada contexto (`nutri` de outro tenant, `paciente`, `publico`, `conta`). Tabela-mãe com FK `NO ACTION` entra em `ULTIMAS` (`:307`), apagada por último (desde o Plano 17, também `lembretes_rotina`, mãe com cascata de `lembretes_rotina_envios`; `fin_categorias`, do Plano 20, fica fora: a única filha, `fin_lancamentos`, está em `SEM_DELETE`, e `SO_APAGA.fin_categorias` deixa de fora as categorias com lançamento). Fábrica que a equipe não pode semear roda com outro papel por `PAPEL_DA_FABRICA` (`:215`; Plano 17: `lembretes_rotina_envios` como `worker`; Plano 27: `metas_registros` com o valor `'dono'`, que roda a fábrica pelo `owner.pool`, no contexto vazio, porque o gatilho recusa a equipe e o `worker`). Plano 27: as tabelas com DELETE revogado e linha do titular (`questionario_envios`, `recordatorios`, `metas_paciente`, `metas_registros`) seguram a FK de `patients` e entram no filtro de `SO_APAGA.patients`; `recordatorio_itens` e `metas_registros` em `COM_MAE`.

A guarda de `STAFF_ONLY` confere só o sentido lista → banco. Uma `staff_only` criada sem entrada na lista não quebra o CI; a regra 2 do CLAUDE.md manda fazer as duas coisas. Pior: **nenhuma guarda detecta a tabela que deveria ser `staff_only` quando se esquecem o SQL e a lista**. `findStaffOnlyViolations` (`rls-guard.ts:128`) e a matriz de `test/isolamento.test.ts` só percorrem as tabelas já listadas em `STAFF_ONLY`; a tabela esquecida fica só com `patient_isolation`, e o paciente continua lendo as próprias linhas. Quem decide que a tabela é interna da equipe é a revisão, não o CI.

Plano 25 (só acréscimos no fim de cada lista): `STAFF_ONLY` ganha `recados` e `chat_avisos_nutri`
(`src/db/rls-guard.ts:121-122`); `PACIENTE_ESCREVE`, `chat_mensagens` (`insert`) e `chat_leituras` (`insert`, `update`)
(`:211-212`); `AUDIT_EXCEPTIONS`, `chat_leituras` (`src/db/audit-guard.ts:20`: marcador técnico, como `access_events`).
Nenhuma tabela nova em `PUBLICO_LIBERADO` nem em `SEM_CONTA_PERMITIDOS`; a negação da sessão de paciente sem login é a
política `paciente_com_conta` de cada `chat_*`, que nenhuma lista confere (a prova está em
`src/modules/mensagens/banco.test.ts`).


Outros testes de isolamento:

- `test/isolamento.test.ts` (RNF-07, US-006; detalhe em [§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts)): exige uma fábrica em `FABRICAS` (`:24`) para **toda** tabela com `tenant_id` fora de `RLS_EXCEPTIONS` (`:434-436`). Com dois tenants e dois pacientes por tenant, tenta ler, alterar, excluir e gravar linha alheia em cada contexto (`nutri` de outro tenant, `paciente`, `publico`, `conta`). Tabela-mãe com FK `NO ACTION` entra em `ULTIMAS` (`:288`), apagada por último (desde o Plano 17, também `lembretes_rotina`, mãe com cascata de `lembretes_rotina_envios`; `fin_categorias`, do Plano 20, fica fora: a única filha, `fin_lancamentos`, está em `SEM_DELETE`, e `SO_APAGA.fin_categorias` deixa de fora as categorias com lançamento). Fábrica que a equipe não pode semear roda com outro papel por `PAPEL_DA_FABRICA` (`:207`; Plano 17: `lembretes_rotina_envios` como `worker`).
- `test/isolamento.test.ts` (RNF-07, US-006; detalhe em [§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts)): exige uma fábrica em `FABRICAS` (`:24`) para **toda** tabela com `tenant_id` fora de `RLS_EXCEPTIONS` (`:425`). Com dois tenants e dois pacientes por tenant, tenta ler, alterar, excluir e gravar linha alheia em cada contexto (`nutri` de outro tenant, `paciente`, `publico`, `conta`). Tabela-mãe com FK `NO ACTION` entra em `ULTIMAS` (`:278`), apagada por último (desde o Plano 17, também `lembretes_rotina`, mãe com cascata de `lembretes_rotina_envios`; Plano 21: `anthropometry` **imediatamente antes de `patients`** — exceção registrada ao "só acrescentar no fim", AF-D55: na ordem alfabética ela viria antes de `anthropometry_files`, que a referencia com FK `NO ACTION` (23503), e a cascata zeraria as versões de B antes da contagem). Fábrica que a equipe não pode semear roda com outro papel por `PAPEL_DA_FABRICA` (`:198`; Plano 17: `lembretes_rotina_envios` como `worker`). Plano 21: `anthropometry_files` e `anthropometry_versoes` em `FABRICAS` (`:185`, `:192`) e `COM_MAE` (a mãe é criada no mesmo comando; a prova própria da política está em `src/db/avaliacao-fisica-schema.test.ts`), `anthropometry_versoes` em `SO_INSERE` (`:202`), `anthropometry_files` e `anthropometry` em `IMUTAVEIS` (`:231`).
- `src/db/tenant.test.ts`: contexto inválido, reaproveitamento do pool, `audit_log` sem `UPDATE`/`DELETE`, `withConta`.
- `src/db/migrate.test.ts:15-29`: o role da aplicação não é superusuário nem `BYPASSRLS` e é membro de `nutri_app_role` (Plano 01, Review Focus 2: o superusuário do Testcontainers mascararia a RLS). Desde o Plano 20, também a guarda do journal (`drizzle/meta/_journal.json` com `idx` sem buraco e `when` estritamente crescente; §2.5.12).
- `src/db/jsonb-seguro.test.ts` (SUS-121): nenhum `jsonb(`/`json(` do `drizzle-orm/pg-core` em `src/db/schema/`, nenhum `customType` json/jsonb fora de `src/db/jsonb-seguro.ts` e, pela AST, nenhum cast para jsonb sem `paraJsonbSeguro` nem `JSON.stringify` solto dentro de um `sql` em `src/` e `scripts/` (§2.4.1). Premissa da regra 3: `log_parameter_max_length_on_error = 0` (o padrão), para o 22021 do NUL em `text` não levar o valor ao log.
- Fixtures de teste `rls_fixture_patient_items` e `audit_fixture_registros`, criadas só no `globalSetup` (`test/global-setup.ts:24-48`).
- Plano 22: as quatro tabelas do catálogo e das filhas do exame em `STAFF_ONLY` (`src/db/rls-guard.ts:121-124`); no
  isolamento, as fábricas (`test/isolamento.test.ts:187-197`, com a de `exams` liberada, `:29`), `SO_INSERE` (`:210`),
  `COM_MAE` (`:403-404`) e o caso "Plano 22 (RN-385)" (`:609`) — detalhe em [§2.5.13](#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22).
- Plano 23: `locais_atendimento` em `STAFF_ONLY` (`src/db/rls-guard.ts:125`); `aniversario_autorizacoes` em
  `PACIENTE_ESCREVE` (`:214`) e em `AUDIT_EXCEPTIONS` (`src/db/audit-guard.ts:20`); no isolamento, as fábricas
  (`test/isolamento.test.ts:200`, `:203-204`), `locais_atendimento` em `ULTIMAS` logo depois de `appointments` (`:288`),
  `aniversario_autorizacoes` em `SO_INSERE` (`:210`) e no filtro de `SO_APAGA.patients` (`:276`) — detalhe em
  [§2.12.3](#2123-rls-políticas-e-listas-das-guardas).
- Plano 25 em `test/isolamento.test.ts`: fábricas das sete tabelas (`:190-210`), nenhuma em `COM_MAE`; o `beforeAll`
  grava o carimbo profissional nos tenants A e B (`:332`) e passou a aceitar fábrica da sessão de paciente, com o próprio
  paciente e um ator (`:350`; CH-D58: `chat_leituras` em `PAPEL_DA_FABRICA`, `:213`). Detalhe em
  [§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts).

---

## 2.8 Auditoria

### 2.8.1 Modelo

Decisão do Plano 02 ("API de auditoria"): **escrita** auditada por gatilho, sem código de aplicação; **leitura** auditada explicitamente com `auditRead`. RNF-08 e US-007.

`audit_log` (`drizzle/0001_plataforma.sql:1-11`, `0006`):

| Coluna | Conteúdo |
|---|---|
| `tenant_id` | do registro alterado (gatilho) ou `app_current_tenant()` (`recordAudit`) |
| `actor_user_id` | `app_current_user()`; nulo = "Sistema" (worker, `publico`, paciente sem login) |
| `acao` | `ler`, `criar`, `alterar`, `excluir`, `exportar`, `bloquear`, `anonimizar` |
| `entidade` | chave da entidade (ex.: `antropometria`) |
| `entidade_id` | `id` do registro |
| `patient_id` | titular (coluna indicada em `app_enable_audit`) |
| `ip` | `app_current_ip()` |
| `criado_em` | `clock_timestamp()` (ações na mesma transação ficam em ordem) |

Proteções: `REVOKE UPDATE, DELETE` (append-only, `0002`); `patient_isolation` (`0007:52`); `paciente_sem_leitura` (`0085`). O `INSERT` é liberado a `publico` e `paciente` porque o gatilho e o `auditRead` rodam com o papel de quem age (`PUBLICO_LIBERADO` e `PACIENTE_ESCREVE`, motivos em `src/db/rls-guard.ts:152`, `:198`). Os IPs do `audit_log` ficam mesmo após a anonimização, como registro de responsabilização (spec RNF-08, "Plano 05").
Proteções: `REVOKE UPDATE, DELETE` (append-only, `0002`); `patient_isolation` (`0007:52`); `paciente_sem_leitura` (`0085`). O `INSERT` é liberado a `publico` e `paciente` porque o gatilho e o `auditRead` rodam com o papel de quem age (`PUBLICO_LIBERADO` e `PACIENTE_ESCREVE`, motivos em `src/db/rls-guard.ts:143`, `:190`). Os IPs do `audit_log` ficam mesmo após a anonimização, como registro de responsabilização (spec RNF-08, "Plano 05").
Proteções: `REVOKE UPDATE, DELETE` (append-only, `0002`); `patient_isolation` (`0007:52`); `paciente_sem_leitura` (`0085`). O `INSERT` é liberado a `publico` e `paciente` porque o gatilho e o `auditRead` rodam com o papel de quem age (`PUBLICO_LIBERADO` e `PACIENTE_ESCREVE`, motivos em `src/db/rls-guard.ts:146`, `:193`). Os IPs do `audit_log` ficam mesmo após a anonimização, como registro de responsabilização (spec RNF-08, "Plano 05").

### 2.8.2 Gatilho `audit_row_change`

`app_audit_row_change()` (`drizzle/0007_auditoria_funcoes.sql:14-32`):

- Converte `NEW` (ou `OLD` no `DELETE`) em `jsonb` e grava **só** `tenant_id`, `id` e o titular. Nenhum conteúdo da linha vai para o log.
- `acao` = `criar`/`alterar`/`excluir` conforme `TG_OP`.
- `SET search_path = public, pg_temp` e `INSERT INTO public.audit_log`: uma tabela temporária `audit_log` não desvia a auditoria (T4-R2a).
- Não é `SECURITY DEFINER`: roda com o papel de quem escreve e passa pela RLS do `audit_log`.

Entidades instaladas e o rótulo do "Histórico de acessos" (`ENTIDADE_ROTULO`, `src/modules/plataforma/audit.ts:49-91`):
Entidades instaladas e o rótulo do "Histórico de acessos" (`ENTIDADE_ROTULO`, `src/modules/plataforma/audit.ts:49-90`; os rótulos de ação próprios em `rotuloDaAcao`, `:120`; o filtro do que fica fora da tela em `visivelNoHistorico`, `:169`):

| Tabela | Entidade | Rótulo |
|---|---|---|
| `patients` (titular = `id`) | `patients` | Cadastro do paciente |
| `patient_tag_links` | `etiquetas` | Etiquetas |
| `anthropometry` | `antropometria` | Antropometria. Plano 21: o `ler` também no detalhe e na edição da avaliação (`avaliacaoDetalhada`, com o id da avaliação) e, no portal e na Jornada, em `avaliacoesParaOPortalNaTransacao` (um por requisição) |
| `energy_calcs` | `gasto_energetico` | Gasto energético |
| `anamneses` | `anamnese` | Anamnese |
| `consultations` | `atendimentos` | Atendimento |
| `consultation_notes` | `notas_privadas` | Notas privadas |
| `exams` | `exames` | Exames |
| `privacy_requests` | `pedidos_titular` | Pedido do titular (LGPD) |
| `data_exports` | `exportacoes` | Exportação de dados |
| `meal_plans`, `meals`, `meal_items` | `plano_alimentar` | Plano alimentar |
| `appointments` | `agenda` | Agenda |
| `diary_entries` | `diario` | Diário alimentar |
| `content_audience` | `conteudos` | Público de conteúdo |
| `signed_documents`, `signed_document_notes`, `signed_document_receipts` | `documentos` | Documentos assinados |
| `ia_tarefas` | `ia` | Inteligência artificial (Plano 11). O `criar` aparece como **"Pediu leitura à IA"** (Plano 14B-2: **"Pediu resumo à IA"**, **"Pediu rascunho à IA"** ou, com a tarefa já apagada, "Pediu uso da IA", pelo `tipo` lido em `ia_tarefas`; o `exportar` do portão, "Laudo enviado à IA" ou **"Dados enviados à IA"**, D22); o `alterar` com ator nulo (mudanças de situação do worker) fica no `audit_log` mas **fora** da tela, na contagem e na página de `listAccessHistory` |
| — (`ia_autorizacoes` fica sem gatilho) | `ia_autorizacao` | Autorização de IA (Plano 14A): só o `ler` de "Ver termo assinado" (`auditRead` em `caminhoDoTermo`, `src/modules/ia/autorizacao.ts`) |
| `ia_nutri_mensagens` | `ia_nutri` | IA Nutri (conversa com o paciente), Plano 15. O `criar` do gatilho (pergunta, resposta do worker, mensagem do filtro) e os `alterar` de ator nulo ficam **fora** da tela; o "Perguntou à IA" é o `criar` de `ia_nutri_pergunta`, o "Enviou dúvida à nutricionista", o de `ia_nutri_duvida`, e o "Desativou a IA Nutri", o de `ia_nutri_revogacao` (P15-02a; os `alterar` da própria revogação, em nome de quem revogou, ficam **fora** da tela), gravados pelo módulo; o `exportar` "Pergunta enviada à IA" (ator nulo) é gravado uma vez por pergunta, só quando o pedido pode ter saído (`registrarSaida`, `saida.ts`; nunca com `nao_enviado`) |
| `ia_nutri_participacoes` | `ia_nutri_liberacao` | IA Nutri — liberação (Plano 15): liberar e bloquear o paciente |
| — (`ia_nutri_consentimentos` fica sem gatilho) | — | Consentimento da IA Nutri (Plano 15): a linha é a prova, em `AUDIT_EXCEPTIONS` |
| `lembretes_rotina` | `lembretes` | Lembretes no app (Plano 17): escritas da equipe e do paciente (desligar, religar); o `ler` de `lembretesDoPaciente` (painel) e de `meusLembretes` (portal), só quando há lembrete |
| — (`lembretes_rotina_envios` fica sem gatilho) | — | Marca técnica do worker (Plano 17), em `AUDIT_EXCEPTIONS`: auditada, cada push viraria uma linha de `audit_log` |
| `fin_lancamentos` | `financeiro` | Financeiro (Plano 20, RN-319): "Criou" e "Alterou" (inclusive o cancelamento e, com ator nulo, a anonimização); o `ler` das telas de um paciente identificado (RN-318) e o `exportar` do CSV (RN-321), gravados pelo módulo ([§12.8](12-financeiro.md#128-auditoria-e-privacidade)) |
| — (só `recordAudit`, sem paciente) | `relatorios` | Relatórios (Plano 26, RN-493): o `exportar` do CSV e da impressão, gravado na transação da leitura (no Ranking, um por paciente da lista) |
| — (`equipe_membros` fica sem gatilho, sem `patient_id`) | `equipe` | Equipe (Plano 26, RN-516): convidar, reenviar, permissão, desativar e reativar (`recordAudit` de `equipe.ts`), sem paciente — fora do Histórico do paciente |
| — (`fin_configuracoes` fica sem gatilho, sem `patient_id`) | `financeiro_configuracoes` | Sem rótulo: o `alterar` de cada gravação do saldo e do valor da consulta (`recordAudit`, RN-320) fica fora do Histórico do paciente, para o registro das operações |
| `questionario_envios` | `questionario` | Questionário pré-consulta (Plano 27, QP-D36). O `criar` aparece como **"Enviou questionário"** (ator nulo = envio automático, "Sistema"); o `alterar` com ator nulo (worker: expirar, cancelar pela consulta, realinhar o prazo; e a resposta pelo link) e o `alterar` do mesmo ator e do mesmo envio de um `criar` de `questionario_resposta` (a resposta pelo app, que o gatilho também grava) ficam **fora** da tela; o `alterar` da nutricionista (cancelar, ligar a anamnese) aparece |
| — (só `recordAudit`, sem tabela) | `questionario_resposta` | Questionário pré-consulta: o `criar` aparece como **"Respondeu questionário"**. Gravado por `responderQuestionario` (`src/modules/questionarios/paciente.ts`) na transação da resposta, nos dois canais (no link, ator nulo e IP; PR 2) |
| `recordatorios` | `recordatorio` | Recordatório alimentar (Plano 27): um "Criou"/"Alterou" por salvamento |
| `recordatorio_itens` | `recordatorio_item` | Sem rótulo e **fora** do Histórico: nenhum "Excluiu" por item removido na edição (QP-D36) |
| `metas_paciente` | `metas` | Metas (Plano 27) |
| `metas_registros` | `metas_registro` | Metas: o `criar` e o `alterar` aparecem como **"Registrou meta"** (o paciente marca e troca o registro de hoje ou de ontem) |
| `exam_interpretacoes` | `exames_nota` | Nota de interpretação do exame (Plano 22, EP-D61): o `criar` de cada "Salvar nota" e também do "Apagar nota" (a linha de texto nulo), com `entidade_id` = id da **linha** da nota; "Apagar nota" grava ainda um `excluir` pelo `recordAudit`, com `entidade_id` = id do **exame** ([§4.2.12](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2)); o `ler` de `notasAnteriores` (id do exame) |
| `exam_versoes` | `exames_versoes` | Versões do exame (Plano 22): o `criar` de cada edição (junto do `alterar` de `exames` do mesmo `UPDATE`); o `ler` de `versoesDoExame` (id do exame) |
| `chat_mensagens` (Plano 25) | `chat` | Mensagens (conversa com o paciente): as escritas das mensagens e, por `auditRead`, a abertura da conversa no painel e no app (`entidadeId` nulo, o `patient_id` da linha lida) |
| `chat_conversas` (Plano 25) | `chat_conversa` | "Mensagens — conversa", **fora** da tela (`visivelNoHistorico`): o gatilho não distingue liberar, pausar e retomar de uma conversa nascida de recado. Os atos vêm do `recordAudit` do módulo nas entidades `chat_liberacao`, `chat_pausa` e `chat_retomada` (rótulo "Mensagens (conversa com o paciente)"; ação "Liberou…", "Pausou…" e "Retomou a conversa por mensagens", `rotuloDaAcao`, `src/modules/plataforma/audit.ts:137-140`; CH-D39) |
| — (`chat_leituras` fica sem gatilho) | — | Marcador técnico de leitura (Plano 25), em `AUDIT_EXCEPTIONS`; `recados`, `chat_configuracoes`, `chat_avisos_nutri` e `chat_horarios` não têm `patient_id` (cada cópia do recado em `chat_mensagens` é auditada) |
| `anthropometry_files` | `antropometria_arquivos` | Fotos e anexos da avaliação (Plano 21): incluir e excluir foto, anexo ou laudo (gatilho); o `ler` a cada abertura de "Ver fotos" (`fotosDaAvaliacao`), de "Comparar fotos" (`compararFotos`, um por avaliação mostrada, só quando mostra foto) e de "Abrir" anexo (`urlDoAnexo`) |
| `anthropometry_versoes` | `antropometria_versoes` | Versões da avaliação física (Plano 21): cada edição grava uma versão (gatilho); o `ler` ao abrir "Versões anteriores" (`versoesDaAvaliacao`, mesmo sem versões) |

Entidades gravadas só por `recordAudit` (sem tabela de gatilho), do Plano 10A: `perfil_profissional` ("Perfil
profissional", sem paciente: dados para documentos e habilitação em Fitoterapia) e `tentativa_assinatura` ("Tentativa de
assinatura com código recusado", no histórico do paciente do documento). Do Plano 11: `exportar` da entidade `ia`, gravado
pelo worker no portão do envio ("Laudo enviado à IA", ator nulo = "Sistema"), e o `ler` da abertura da sugestão
(`auditRead`, "Visualizou").

### 2.8.3 Leitura auditada

`recordAudit(tx, entries)` insere uma ou várias linhas com `app_current_tenant()`, ator e IP do contexto; fora de `withTenant` falha de propósito (tenant nulo) (`src/modules/plataforma/audit.ts:10-25`). `auditRead(tx, …)` é o atalho com `acao = 'ler'` (`:27-34`). Chame-o **na mesma transação** que devolveu o dado de saúde (CLAUDE.md regra 8).

Não chamam `auditRead`, por decisão:

| Leitura | Motivo | Decisão |
|---|---|---|
| Agenda (nome, hora, situação) e lista de pacientes | Não é prontuário | Plano 05, D10 |
| Conteúdo lido pelo paciente; lista "Quem viu" | Registro de uso | Plano 07, D6 |
| Contagem do diário no Início | Auditada no máximo uma vez por paciente por dia, por ator | spec RNF-08, "Plano 08" |
| Listas de documentos no painel e no portal (tipo, data, situação, assinatura, recibos) | Como a agenda; o conteúdo e o PDF são auditados | Plano 10A, D17 |
| Fila "Dúvidas dos pacientes", o contador do menu e a situação das perguntas no portal (`GET /api/p/ia-nutri/situacao`: só id e status) | Só listam ou dão estado; abrir a dúvida, a aba da ficha e a conversa do paciente são auditados | Plano 15, RN-183 |
| `temLembretes` e `temLembretesNaTela` (cartão de Hoje e seção de Eu) e a leitura dos lembretes pelo worker | Só sim/não, ou conferência de estado que não volta a nenhuma usuária; a lista do painel e a do portal são auditadas | Plano 17 |
| Financeiro: Resumo, lista de lançamentos sem filtro de paciente, lista de "Pagamentos pendentes" (nome, total e data), relatórios, o chip "Paciente: {nome}" e o aviso do bloqueado | Como a agenda; o financeiro de **um** paciente identificado (lista filtrada, edição, detalhe das pendências, seção "Cobrança" e a mensagem do atendimento) grava **um** `ler` por abertura, só com linha | Plano 20, RN-318 |
| A lista "Fotos e anexos" do detalhe da avaliação (`arquivosDaAvaliacao`: posição, tipo, formato, tamanho e data, sem URL) e as contagens por avaliação da lista e da Evolução (`arquivosPorAvaliacao`) | A lista sai dentro da leitura auditada do detalhe; a contagem só diz quantos há. Abrir foto, comparação ou anexo é auditado (`antropometria_arquivos`); id de outro paciente → 404 sem `auditRead` | Plano 21, RN-349, RN-367 |
| Seções do Início da ficha (`secoesDoInicio`: contador e os 3 últimos com rótulo genérico, data e situação) e o cartão Resumo (`cartaoResumo`: aniversário, "Paciente desde" e a data do plano publicado) | Sem conteúdo clínico (nunca o nome do modelo da anamnese nem o do exame), como a agenda e as listas de documentos; o paciente já foi lido e auditado por `carregarProntuario`, e a última antropometria do cabeçalho grava **um** `ler` (`antropometria`) por execução do layout. Seção que devolve dado auditado declara `leitura: { entidade }` e `inicio.ts` grava um `auditRead` dela, só com itens ([§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1)) | Plano 18, D13, D14, RN-276, RN-277 |
| Plano 18, PR 2: a nota "Cadastro incompleto" (`presencaDoCadastro`: só expressões `campo is not null`), o nome social na lista e no cabeçalho (projeção `nome_social` em `listarPacientes`/`buscarPaciente`) e o "No app do paciente" (`noAppDoPaciente`: contagens, datas, ids e marcas sim/não, inclusive o diário dos últimos 30 dias) | Presença, nome exibido e números, nunca o valor do cadastro nem conteúdo clínico; `buscarPaciente` já audita a abertura (`patients`). Os **valores** do cadastro só saem na aba Perfil, por `cadastroDoPaciente`, com `auditRead` (entidade `patients`, `entidade_id` = id da linha de `patient_cadastro`, "Cadastro do paciente") | Plano 18, D16, D20, RN-268, RN-269, RN-281 |
| Plano 22, PR 2: o catálogo de exames e os modelos de solicitação (`listarCatalogo`, `abrirExameDoCatalogo`, `listarModelosSolicitacao`, `bibliotecasParaExames`, `exameDosModelos`); "Versões anteriores" e "Notas anteriores" sem nenhuma linha anterior | As bibliotecas são do consultório, sem `patient_id` e sem dado de paciente; sem versão ou nota anterior, nada de saúde foi devolvido. O detalhe (`abrirExame`), a edição (`exameParaEditar`), o comparativo (um `ler` por exame mostrado), as versões e as notas anteriores chamam; a aba continua com **um** `ler` por abertura (`listarExames`, `entidade_id` nulo) | Plano 22, RN-370, RN-378, RN-383, RN-384 |
| Plano 26: as seções dos Relatórios (contagens, somas e o Ranking, lista nominal como a de pacientes), o Início da recepção (`inicioDaRecepcao`: agenda do dia, presença a registrar, solicitações e novidades da agenda) e a lista da Equipe (`listarEquipe`) | Agregado, agenda e equipe, sem conteúdo clínico; o CSV e a impressão gravam `exportar` | Plano 26, RN-493, RN-514, RN-516 |
| Plano 25: a caixa de Mensagens, o contador do menu e das abas, a "Nova conversa", a situação (`GET /api/painel/mensagens/situacao` e `GET /api/p/mensagens/situacao`: só `{ novas, ultimaLida }`), o link "Mensagens" da faixa do portal e a seção "Mensagens" do Início da ficha | Nome, data, tipo, contagem e selo, nunca o texto (teste das chaves); abrir a conversa é que lê e grava **um** `auditRead` (`chat`) por render ([§5.14.4](05-agenda-portal-conteudo.md#5144-leitura-lida-e-cursores-rn-446-rn-448-rn-452-rn-453-ch-d40-ch-d72)) | Plano 25, RN-453, RN-468 |
| Plano 25, PR 3: `anexosEmProcessamento` (rotas `processando`, só `{ processando: n }`), `duvidaParaResponder` (a faixa de "Responder na conversa": id, data e risco), `alcanceDoRecado` e `listarRecados` (contagens, o rótulo do filtro, o começo do texto e "Lido por") | Estado, contagem ou texto do consultório, não prontuário; "Abrir" o anexo (`caminhoDoAnexo`) e a tela da dúvida são auditados (a foto no balão, pela rota `/foto`, grava uma linha `ler` por pessoa, foto e janela de 30 min: `fotoDoAnexo` e `auditReadNaJanela`, CH-D85), e cada cópia do recado em `chat_mensagens` passa pelo gatilho (entidade `chat`) | Plano 25 (RN-453, RN-460) |
| Plano 27, PR 3: a seção "Metas" do Início (`secaoMetas`: rótulo "Meta", início e situação, nunca o título), o "No app" das metas (contagem com `META_VISIVEL`) e a biblioteca `metas_modelos` (sem paciente) | Sem conteúdo clínico; a seção Metas da ficha, o registro da meta, o card "Metas de hoje" e "Minhas metas" gravam **um** `ler` de `metas` por abertura, só com meta (RN-548, QP-D57; [§4.2.15](04-modulos-clinicos.md#4215-metas-do-paciente-plano-27-pr-3)) | Plano 27, QP-D57 |

Tabelas com `patient_id` sem gatilho estão em `AUDIT_EXCEPTIONS`, cada uma com o motivo (`src/db/audit-guard.ts:4-19`).

```mermaid
flowchart LR
  E["Escrita em tabela de saúde"] --> G["gatilho audit_row_change<br/>(AFTER, por linha)"] --> L[("audit_log")]
  Lr["Leitura de dado de saúde"] --> AR["auditRead(tx, …)<br/>mesma transação"] --> L
  L --> H["listAccessHistory<br/>Histórico de acessos (painel)"]
```

---

## 2.9 Tabelas fora da RLS e quem as acessa

Estas tabelas não têm RLS. A proteção é o código: acesso só pelos arquivos listados, sempre filtrando por dono (CLAUDE.md regra 1).

| Tabela | Por que fora | Quem acessa | Fonte |
|---|---|---|---|
| `tenants` | Sem `tenant_id`; o admin precisa listar | Services do M1, admin, varreduras do worker, funções de métricas | spec §4.1 |
| `user` (tem `tenant_id`) | Identidade global; o login acontece antes do contexto | `src/lib/auth.ts`, `admin-bootstrap.ts`, `audit.ts`, `contas.ts`, `convites.ts`, `dpa.ts`, `suspensao.ts`, `monitoramento.ts`, `preferencias.ts`, `equipe.ts` (plataforma; o `equipe.ts` desde o Plano 26, só na sessão `nutri` e pelo consultório da sessão); `convite-paciente.ts`, `exportacao-job.ts`, `conta-titular.ts` (pacientes); `aviso-nutri.ts` (agenda); `src/modules/ia/nutri-paciente/contexto.ts` (só `user.name` das contas `nutri` do tenant, para a máscara; Plano 15); `scripts/e2e-seed.ts`; `test/sessao.ts`, `test/pacientes.ts`, `test/portal.ts`, `test/carga/seed.ts` | `RLS_EXCEPTIONS.user`; CLAUDE.md regra 1 |
| `session`, `account`, `verification`, `two_factor`, `rate_limit` | Internas do Better Auth | `src/lib/auth.ts` | spec §7 |
| `consents` (tem `tenant_id`) | Aceite gravado antes da sessão; append-only | `dpa.ts`, `convite-paciente.ts`, `agendamento-publico.ts`, `exportacao-job.ts`, `portal/termo.ts`, `test/portal.ts`, `scripts/e2e-seed.ts`, `test/carga/seed.ts`; desde o Plano 26, `convites.ts` (grava o `sigilo-equipe-<versão>` no aceite do convite da recepção), `membro-da-equipe.ts` (lê esse aceite na sessão da recepção) e `test/equipe.ts`; anonimização só por `app_anonimizar_aceites` | `src/db/rls-guard.ts:11-12` |
| `document_verifications` (tem `tenant_id`) | Lida pelo código antes de existir contexto de tenant (verificação pública); sem dado de saúde nem do paciente | Só `src/modules/documentos/verificacao.ts` (guarda em `verificacao.test.ts`); `UPDATE` só de `situacao`/`situacao_em`, `DELETE` revogado; a situação só avança (gatilho) | `src/db/rls-guard.ts:15`; 0090, 0092 |
| `invites` (tem `tenant_id`) | Lido pelo token antes de existir conta | `plataforma/convites.ts`, `pacientes/convite-paciente.ts`, `plataforma/contas.ts` e, desde o Plano 26, `plataforma/equipe.ts` (convite `recepcao`: lista e desativação), sempre por tipo ou `user_id` (e tenant no de paciente e no da recepção) | `src/db/rls-guard.ts:13-14` |
| `ia_nutri_pausa` (Plano 15) | Sem `tenant_id`: a linha única da pausa de emergência da IA Nutri, sem dado de tenant nem de saúde; nasce não pausada | Escrita só por `src/modules/plataforma/ia-nutri-pausa.ts` (admin, fora do contexto de tenant; gatilho `ia_nutri_pausa_da_admin`, `REVOKE INSERT, DELETE, TRUNCATE`); lida por qualquer contexto (`lerPausa`) | `drizzle/0116_rls_ia_nutri.sql` |
| `ia_gasto_plataforma` (Plano 11) | Sem `tenant_id`: contador do teto global de IA, sem dado de tenant nem de saúde | Só `src/modules/ia/cota.ts`; `REVOKE DELETE, TRUNCATE` | `drizzle/0099_rls_ia.sql:23` |
| `admin_actions` (Plano 09) | Sem `tenant_id`; trilha da admin, só inclusão | `plataforma/reiniciar-2fa.ts`, `contas.ts`, `metricas.ts` e, desde o Plano 15, `ia-nutri-pausa.ts` (`pausar_ia_nutri`, `retomar_ia_nutri`; `ajustar_cota_ia_nutri` em `metricas.ts`) | `drizzle/0095_admin_actions.sql`, `0096` |
| `backup_runs` | Escrita do script do host; app só lê | Script de backup; `monitoramento.ts` | `drizzle/0014_backup_runs_somente_leitura.sql`; CLAUDE.md regra 10 |
| `public_rate_limits` | Contadores com HMAC do IP/e-mail e marca anti-repetição do webhook; desde o Plano 10A também a verificação pública, o link do documento e o código do 2FA ao assinar | Só `src/modules/agenda/limite-ip.ts` (o webhook do WhatsApp usa `consumirLimite` dele) | `src/modules/agenda/limite-ip.ts:29`; `src/modules/notificacoes/whatsapp/webhook.ts:133-139` |
| `biblioteca_planos`, `biblioteca_refeicoes`, `biblioteca_itens` | Sem `tenant_id`: a Biblioteca NutriDeby, igual para todos; sem dado de tenant nem de saúde | Leitura por `src/modules/biblioteca/*` e `plano-alimentar/carregar.ts`; a app não grava (carga por migration) | `drizzle/0175`, `0176` |
| `biblioteca_usos` | Sem `tenant_id`: contador por plano, dia e ação | Gravada só por `biblioteca/usar.ts` na sessão `nutri` (gatilho `biblioteca_usos_da_nutri`); lida por `totais.ts` e pela ordem de `consulta.ts` | `drizzle/0176` |
| `system_heartbeat` | Batimento do worker; marcas dos alertas | `src/worker/heartbeat.ts`, `src/app/api/health/route.ts`, `monitoramento.ts`, `src/modules/ia/alertas.ts` (`avisarComMarca`: marcas `alerta_ia_credencial` e `alerta_ia_teto`, Plano 11; roda no worker e também no app, pelo teto em `pedirLeituraExame`, `tarefas.ts:199`, e, desde o Plano 14B-2, em `falhaDoPedidoDoAssistente`, `tarefas.ts:123`) | `drizzle/0001_plataforma.sql:13-16` |
| Schema `pgboss` | Fila; dono = role da aplicação | pg-boss | `src/db/migrate.ts:92-93` |

Plano 22 (EP-D53): `src/modules/plataforma/audit.ts` também lê `user` em `nomesDosAtores` (`audit.ts:228`: só `name` e
`app_role` pelos ids, o mesmo `select` de `listAccessHistory`), chamada **fora** de `withTenant` por
`src/modules/exames/edicao.ts` (`versoesDoExame`) e `src/modules/exames/interpretacao.ts` (`notasAnteriores`) para o nome
de quem gravou cada versão; id sem conta → "Usuário removido".

Limite conhecido (P06-12): a negação de escrita da sessão de paciente não alcança estas tabelas (spec §4.1, "Escrita do paciente negada por padrão").

---

## 2.10 Seeds

| Seed | Origem | Migration | Como regenerar | Garantia |
|---|---|---|---|---|
| TACO 4ª ed. (597 alimentos) | `seeds/fontes/Taco_4a_edicao_2011.xls` (sha256 conferido) → `seeds/taco-4ed.csv` | `drizzle/0039_seed_taco.sql` (antes da RLS de `foods`, que entra na `0040`) | `pnpm seed:taco` (`scripts/seeds/gerar-taco.ts`) | `taco-fonte.test.ts` refaz CSV e SQL e compara; ids determinísticos `00000000-0000-4000-8000-<taco_id 12 dígitos>` (Plano 04, D2, D3) |
| Medidas caseiras IBGE (80 alimentos, 139 medidas: 78 da TACO e 2 da USDA) | `seeds/medidas-ibge.csv` (curadoria manual citando a linha do IBGE; `seeds/fontes/ibge-tabelamedidas_bd.zip`); cada linha tem um só código, `taco_id` ou `usda_id` (os leites líquidos) | `drizzle/0042_seed_medidas_ibge.sql` (as primeiras 44 linhas, 28 alimentos) e `drizzle/0178_seed_medidas_biblioteca.sql` (as demais, BB-04: só preenche alimento público ainda sem medida); `UPDATE foods SET medidas_caseiras` com `NO FORCE`/`FORCE` em volta | Acrescentar linhas no fim do CSV, `pnpm drizzle-kit generate --custom --name medidas_ibge_<n>`, `pnpm seed:medidas <arquivo>` (gera tudo depois das 44 linhas da `0042`) | `medidas-fonte.test.ts` confere cada linha contra a planilha (Plano 04, D5) |

Fontes: `seeds/fontes/LEIA-ME.md`, `src/modules/alimentos/taco.ts:5-9`, `src/modules/alimentos/medidas.ts:15-19`, spec INT-04.

A TACO é imutável para a aplicação: `foods_origem_valida` liga `tenant_id` nulo a uma fonte pública (desde o Plano 19, `fonte <> 'propria'`; `taco_id` ⇔ `fonte = 'taco'`), e `tenant_isolation` impede gravar linha com `tenant_id` nulo (Plano 04, D1). **Proibido** criar política de escrita em `foods` para `tenant_id` nulo (um consultório poderia envenenar a tabela pública): toda escrita de dado público é migration com o molde NO FORCE/FORCE (`0042`, o preenchimento de `fonte` na `0124`).

**USDA e TBCA (Plano 19).** O seed da USDA FoodData Central (Foundation e SR Legacy) vem num PR seguinte ao do código (Tarefa 12, spec D29): `scripts/usda/preparar-seed.ts` → `seeds/usda-*.csv` → `pnpm seed:usda` → migration custom `seed_usda` com NO FORCE/FORCE e o índice de trigramas de `nome_original` **depois** dos INSERTs; `usda-fonte.test.ts` no molde de `taco-fonte.test.ts`; contagem `usda` > 0 em `migrate-owner.test.ts`. Até lá, nenhuma linha `usda`. A TBCA não tem seed: `fontes.test.ts` falha se uma migration ou seed inserir `tbca` com `TBCA_AUTORIZADA = false` (RN-232).

Não há seed de dados de negócio nas migrations. Dados de teste vêm de `scripts/e2e-seed.ts` (E2E) e `test/carga/seed.ts` (pilha de carga separada, nunca contra produção; spec RNF-02).

Plano 27 (PR 1): na limpeza da agenda do E2E, a condição `comLancamento` virou `comVinculo` (`scripts/e2e-seed.ts:119-120`):
a consulta com lançamento **ou** com envio de questionário fica, cancelada pelo "sistema" (o envio aponta para ela com FK
`NO ACTION`, não se apaga e só muda de consulta enquanto `enviado`); as outras saem. A semente da carga lê o modelo padrão
de anamnese com `finalidade = 'anamnese'` (`test/carga/seed.ts:201`), porque o padrão agora é um por finalidade.

---

## 2.11 Passo a passo: tabela nova com `tenant_id`

Segue as regras 1, 2, 7, 8 e 9 do CLAUDE.md. Exemplo: tabela `minha_tabela` com dado de saúde do paciente.

1. **Schema TS** em `src/db/schema/<módulo>.ts`, no molde de `accessEvents` (`src/db/schema/portal.ts:7-21`):
   - `tenantId: uuid('tenant_id').notNull().references(() => tenants.id)`.
   - `patientId` com FK **composta** para `patients`: `foreignKey({ columns: [t.tenantId, t.patientId], foreignColumns: [patients.tenantId, patients.id], name: 'minha_tabela_paciente_fk' })`.
   - Se outra tabela vai apontar para esta, `unique().on(t.tenantId, t.id)` (e `t.patientId`, se a filha também tiver titular).
   - Datas sempre `timestamp(…, { withTimezone: true })` (`src/db/migrate.test.ts:36`).
   - Caminho de arquivo? FK para `stored_files.caminho` e CHECK `like tenant_id::text || '/<tipo>/%'` (ex.: `diary_entries_foto_do_tenant`, `drizzle/0076_diario.sql:21`).
2. **Gerar o SQL**: `pnpm db:generate`. Revise.
3. **Migration custom de RLS**: `pnpm drizzle-kit generate --custom --name rls_minha_tabela`, com:

   ```sql
   SELECT app_enable_tenant_rls('minha_tabela');            -- RLS forçada, tenant_isolation, publico_negado, paciente_sem_*, recepcao_negada
   --> statement-breakpoint
   SELECT app_enable_patient_rls('minha_tabela');           -- se tiver patient_id
   --> statement-breakpoint
   SELECT app_enable_audit('minha_tabela', 'minha_entidade'); -- se for dado de saúde (regra 8)
   ```

   Conforme o caso, acrescente:

   | Precisa de | SQL | E também |
   |---|---|---|
   | Paciente nunca vê, nem as próprias linhas | `SELECT app_enable_staff_only('minha_tabela');` | Entrada em `STAFF_ONLY`. Atenção: se esquecer **as duas** coisas, nenhuma guarda avisa (§2.7) |
   | Fluxo público lê/grava | `SELECT app_allow_publico('minha_tabela', 'select', …);` | Entrada em `PUBLICO_LIBERADO` (comandos idênticos) |
   | Portal do paciente grava | `SELECT app_allow_paciente_escrita('minha_tabela', 'insert', …);` | Entrada em `PACIENTE_ESCREVE`; avaliar política RESTRICTIVE e/ou gatilho `paciente_colunas` para conferir **o que** é gravado (0080, 0085) |
   | Conteúdo sem `patient_id` lido pela audiência | Política RESTRICTIVE `paciente_conteudo_visivel` `FOR SELECT` herdando de `contents` por `EXISTS` (ligando `c.id` e `c.tenant_id`) | Entrada em `CONTEUDO_POR_AUDIENCIA` |
   | `patient_id` mas não é dado de saúde | Sem `app_enable_audit` | Entrada justificada em `AUDIT_EXCEPTIONS` |
   | Escrita do paciente só em conteúdo que ele vê pela audiência | Política RESTRICTIVE de `INSERT` (como `paciente_conteudo_visto`, `paciente_conteudo_favorito`) | Entrada em `PACIENTE_ESCREVE` **e** em `ESCRITA_POR_AUDIENCIA` (`rls-guard.ts:274`) |
   | Escrita do paciente só em conteúdo que ele vê pela audiência | Política RESTRICTIVE de `INSERT` (como `paciente_conteudo_visto`, `paciente_conteudo_favorito`) | Entrada em `PACIENTE_ESCREVE` **e** em `ESCRITA_POR_AUDIENCIA` (`rls-guard.ts:271`) |
   | Escrita do paciente só em conteúdo que ele vê pela audiência | Política RESTRICTIVE de `INSERT` (como `paciente_conteudo_visto`, `paciente_conteudo_favorito`) | Entrada em `PACIENTE_ESCREVE` **e** em `ESCRITA_POR_AUDIENCIA` (`rls-guard.ts:273`) |
   | `patient_id` sem a política `patient_isolation` padrão (política própria) | Política própria no lugar de `app_enable_patient_rls` (caso de `stored_files`: `paciente_arquivos`) | Entrada justificada em `PATIENT_POLICY_EXCEPTIONS` (`rls-guard.ts:20`) |
   | Titular na coluna `id` (como `patients`) | `app_enable_patient_rls('t', 'id')` e `app_enable_audit('t', 'e', 'id')` | — |
   | A recepção lê ou grava (Plano 26) | `SELECT app_allow_recepcao('minha_tabela', 'select', …);` e, se precisar, uma condição `recepcao_cond_<assunto>` `AS RESTRICTIVE` com o comando declarado | Entrada em `RECEPCAO_LIBERADO` (e em `RECEPCAO_CONDICOES`, com a expressão inteira); com `patient_id`, a condição do paciente visível; gatilho que olha o papel ou lê `patients` entra em `FUNCOES_COM_PAPEL` (§2.6.9) |

4. **Rodar com o migrator**: `pnpm db:migrate` (usa `DATABASE_URL_MIGRATOR`). Outro role deixaria a tabela sem permissão para `nutri_app_role` (regra 7).
5. **Acesso no código**: toda consulta por `withTenant(ctx, fn)` (regra 1). Ao **devolver** dado de saúde, `auditRead(tx, …)` na mesma transação. Acrescente a entidade em `ENTIDADE_ROTULO` (`src/modules/plataforma/audit.ts:49`).
6. **Arquivos**: gravar e apagar só por `salvarArquivo`/`apagarArquivo`; o registro que aponta para o arquivo nasce no `registrar` e morre no `naMesmaTransacao`; servir só por `signFileUrl` (regra 9; [§4.1.3](04-modulos-clinicos.md#413-armazenamento-com-cota-e-url-assinada-rn-18-regra-9-do-claudemd)).
7. **Teste de isolamento**: fábrica em `FABRICAS` de `test/isolamento.test.ts:24`. Se precisar de linha-mãe, crie a mãe no mesmo comando (CTE). Se for mãe com FK `NO ACTION`, ponha em `ULTIMAS` (`:300`), salvo se a filha estiver em `SEM_DELETE` e `SO_APAGA` deixar de fora a mãe com filha (caso de `fin_categorias`, Plano 20).
7. **Teste de isolamento**: fábrica em `FABRICAS` de `test/isolamento.test.ts:24`. Se precisar de linha-mãe, crie a mãe no mesmo comando (CTE). Se for mãe com FK `NO ACTION`, ponha em `ULTIMAS` (`:307`), salvo se a filha estiver em `SEM_DELETE` e `SO_APAGA` deixar de fora a mãe com filha (caso de `fin_categorias`, Plano 20). Se nem a equipe nem o `worker` podem semear a tabela (gatilho que só aceita o paciente, como `metas_registros`, Plano 27), use `PAPEL_DA_FABRICA` `'dono'` (`:215`): a fábrica roda pelo `owner.pool`, no contexto vazio. Tabela com DELETE revogado e linha do titular entra no filtro de `SO_APAGA.patients` (`:281`) e, se o paciente a lê, em `SEM_DELETE_DO_PACIENTE` (`:385`).
7. **Teste de isolamento**: fábrica em `FABRICAS` de `test/isolamento.test.ts:24`. Se precisar de linha-mãe, crie a mãe no mesmo comando (CTE). Se for mãe com FK `NO ACTION`, ponha em `ULTIMAS` (`:288`), salvo se a filha estiver em `SEM_DELETE` e `SO_APAGA` deixar de fora a mãe com filha (caso de `fin_categorias`, Plano 20).
8. **LGPD**: decida se a tabela entra na exportação, no bloqueio e na anonimização do titular (spec RNF-08; `src/modules/pacientes/lgpd.ts`, `exportacao-job.ts`). Coluna nova em `patients` ou em `patient_cadastro` (Plano 18) também entra no mapa de `src/modules/pacientes/colunas-decididas.test.ts` (exportação, anonimização e IA): o teste lê `information_schema.columns` e quebra com coluna sem decisão.
9. **Rodar `pnpm test`**: as guardas de §2.7 quebram se faltar política, entrada de lista ou gatilho.

```mermaid
flowchart TD
  A["schema TS<br/>tenant_id + FK composta"] --> B["pnpm db:generate"]
  B --> C["migration custom rls_tabela<br/>app_enable_tenant_rls<br/>+ patient_rls + audit"]
  C --> D{"staff_only? publico?<br/>paciente grava? audiência?"}
  D -->|sim| E["helper SQL + entrada na lista<br/>de src/db/rls-guard.ts"]
  D -->|não| F
  E --> F["pnpm db:migrate<br/>(DATABASE_URL_MIGRATOR)"]
  F --> G["código só via withTenant<br/>+ auditRead + ENTIDADE_ROTULO"]
  G --> H["fábrica em test/isolamento.test.ts"]
  H --> I["pnpm test: guardas de RLS,<br/>auditoria e isolamento"]
```

---

## Divergências encontradas

| # | Spec diz | Código faz | Onde |
|---|---|---|---|
| 1 | §7: a política 🔒 é `tenant_id = current_setting('app.tenant_id')::uuid` | `tenant_id = app_current_tenant()`, com `nullif(current_setting('app.tenant_id', true), '')::uuid`: fora de contexto dá 0 linhas, não erro de conversão | `drizzle/0000_base_roles_e_rls.sql:21-22`, `:36-38` |
| 2 | §7, linha de `consultations`: campo `notas_privadas` | Não existe a coluna; as notas ficam na tabela `consultation_notes` com `staff_only` | `drizzle/0027_atendimentos.sql:1-11`, `drizzle/0028_rls_atendimentos.sql:7-13` |
| 3 | §7, linha de `invites`: `tipo` (`nutri`), sem tenant | `tipo` em (`nutri`,`paciente`), colunas `tenant_id` e `patient_id`, CHECK `invites_alvo`, índice de pendente por paciente | `drizzle/0018_convite_paciente.sql` |
| 4 | §4.1, item "Tabelas sem `tenant_id`": lista `users`, `consents` e `invites` | As três têm `tenant_id` e estão em `RLS_EXCEPTIONS` (o item "Escrita do paciente negada por padrão" da mesma seção já diz isso) | `drizzle/0003_auth.sql:57`, `drizzle/0018_convite_paciente.sql:4-5`; `src/db/rls-guard.ts:9-15` |
| 5 | §7 não lista `system_heartbeat`; §4.1 não a cita entre as tabelas fora da RLS | A tabela existe (`name`, `beat_at`) e é usada pelo worker e pelo `/api/health` | `drizzle/0001_plataforma.sql:13-16`; `src/worker/heartbeat.ts` |
| 6 | §4.1: `withTenant` faz `SET LOCAL` de `app.tenant_id`, `app.role` e `app.patient_id` | `set_config(…, true)` de cinco GUCs: também `app.user_id` e `app.ip` (usados pela auditoria e por `paciente_por_conta`) | `src/db/tenant.ts:101-106` |
| 7 | CLAUDE.md regra 2: tabela `staff_only` exige a entrada em `STAFF_ONLY`, e "a guarda quebra o CI se esquecer" (para as outras listas) | A guarda de `STAFF_ONLY` só confere lista → banco; `staff_only` instalada sem entrada na lista não quebra o CI | `src/db/rls-guard.ts:129-138` |
| 8 | `CLAUDE.md`, regra 1: lista das tabelas fora da RLS (`tenants`, `backup_runs`, `public_rate_limits`, `ia_gasto_plataforma`) | `admin_actions` (Plano 09, sem `tenant_id`, só inclusão) também fica fora da RLS e não aparece nessa lista; a regra a cita só no trecho de `reiniciar-2fa.ts`. As escritas de IA nela (`contas.ts`, `metricas.ts`) seguem a mesma proteção (fora de `withTenant`, só a admin) | `drizzle/0095_admin_actions.sql`; `src/modules/plataforma/contas.ts` (`definirIaLiberada`), `metricas.ts` (`ajustarCotaIa`) |
| 9 | `CLAUDE.md`, regras 2 e 8: cada plano com tabela nova anota ali as listas, os gatilhos e a auditoria (Planos 11 a 15) | **Resolvida (revisão final do Plano 17, 17/11/2026):** a anotação entrou no fim das regras 2 e 8 (`lembretes_rotina` (`PACIENTE_ESCREVE` `update`, entidade `lembretes`, gatilhos `lembretes_rotina_regras` e `lembretes_rotina_sem_apagar`), `lembretes_rotina_envios` (`STAFF_ONLY`, `AUDIT_EXCEPTIONS`, gatilho do worker, `PAPEL_DA_FABRICA`/`COM_MAE`/`IMUTAVEIS` no isolamento) e a exceção da sessão `nutri` em `patients_lembretes_do_paciente` (a limpeza na ida a `bloqueado`); detalhe na §2.5.11) | `drizzle/0119_rls_lembretes_rotina.sql`, `0120`; `src/db/rls-guard.ts:214`; `src/db/audit-guard.ts:19` |
| 6 | §4.1: `withTenant` faz `SET LOCAL` de `app.tenant_id`, `app.role` e `app.patient_id` | `set_config(…, true)` de cinco GUCs: também `app.user_id` e `app.ip` (usados pela auditoria e por `paciente_por_conta`) | `src/db/tenant.ts:94-99` |
| 6 | §4.1: `withTenant` faz `SET LOCAL` de `app.tenant_id`, `app.role` e `app.patient_id` | `set_config(…, true)` de cinco GUCs: também `app.user_id` e `app.ip` (usados pela auditoria e por `paciente_por_conta`) | `src/db/tenant.ts:96-101` |
| 7 | CLAUDE.md regra 2: tabela `staff_only` exige a entrada em `STAFF_ONLY`, e "a guarda quebra o CI se esquecer" (para as outras listas) | A guarda de `STAFF_ONLY` só confere lista → banco; `staff_only` instalada sem entrada na lista não quebra o CI | `src/db/rls-guard.ts:125-134` |
| 8 | `CLAUDE.md`, regra 1: lista das tabelas fora da RLS (`tenants`, `backup_runs`, `public_rate_limits`, `ia_gasto_plataforma`) | `admin_actions` (Plano 09, sem `tenant_id`, só inclusão) também fica fora da RLS e não aparece nessa lista; a regra a cita só no trecho de `reiniciar-2fa.ts`. As escritas de IA nela (`contas.ts`, `metricas.ts`) seguem a mesma proteção (fora de `withTenant`, só a admin) | `drizzle/0095_admin_actions.sql`; `src/modules/plataforma/contas.ts` (`definirIaLiberada`), `metricas.ts` (`ajustarCotaIa`) |
| 9 | `CLAUDE.md`, regras 2 e 8: cada plano com tabela nova anota ali as listas, os gatilhos e a auditoria (Planos 11 a 15) | **Resolvida (revisão final do Plano 17, 17/11/2026):** a anotação entrou no fim das regras 2 e 8 (`lembretes_rotina` (`PACIENTE_ESCREVE` `update`, entidade `lembretes`, gatilhos `lembretes_rotina_regras` e `lembretes_rotina_sem_apagar`), `lembretes_rotina_envios` (`STAFF_ONLY`, `AUDIT_EXCEPTIONS`, gatilho do worker, `PAPEL_DA_FABRICA`/`COM_MAE`/`IMUTAVEIS` no isolamento) e a exceção da sessão `nutri` em `patients_lembretes_do_paciente` (a limpeza na ida a `bloqueado`); detalhe na §2.5.11) | `drizzle/0119_rls_lembretes_rotina.sql`, `0120`; `src/db/rls-guard.ts:210`; `src/db/audit-guard.ts:19` |
| 10 | Spec dos lembretes (`docs/superpowers/specs/2026-11-13-nutridebby-lembretes-de-rotina-design.md`) §5.5: a configuração "é parte da conduta" e por isso é auditada | O comentário da `0119` repete isso (`:6`), mas `atenderPedidoExclusao` classifica a configuração como "ajuste do app, não prontuário" para fins de guarda (NORMAS-03) e a apaga na hora. Leitura coerente: auditada como escrita sobre o titular (regra 8), fora do prazo de guarda do prontuário ([§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17)) | `drizzle/0119_rls_lembretes_rotina.sql:6`; `src/modules/pacientes/lgpd.ts:222-231` |
| 11 | Spec do Plano 18 (`docs/superpowers/specs/2026-11-16-nutridebby-18-ficha-cadastro-design.md`) §9.1: dois gatilhos em `patient_cadastro` (`_colunas_fixas` com `tenant_id` e `patient_id`; `_sem_apagar`) | Três: `patient_cadastro_colunas_fixas` também fixa o `id` (o `entidade_id` da trilha), e `patient_cadastro_titular_ativo` (BEFORE INSERT OR UPDATE) recusa gravar o cadastro de titular já anonimizado, para qualquer papel — uma imagem antiga no deploy ou a tela aberta durante a anonimização traria CPF e endereço de volta (revisão da T5) | `drizzle/0125_rls_patient_cadastro.sql:18-30`, `:49-63` |
| 12 | Spec do Financeiro (`docs/superpowers/specs/2026-11-16-nutridebby-20-financeiro-design.md`) RN-316 e plano, Tarefa 9: `anonimizarVencidos` chama `app_anonimizar_financeiro` para o paciente vencido | Só quando ele tem lançamento: a função confere o prazo pelo relógio do banco, e o `now` do job pode ser outro (decisão da execução; [§12.13](12-financeiro.md#1213-divergências-conhecidas), #1) | `src/modules/pacientes/lgpd.ts:565` (a conferência em `temLancamentos`, `src/modules/financeiro/titular.ts`) |
| 13 | Spec do Plano 27 (`docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md`) RN-530, RN-544, RN-548 e QP-D36: leituras auditadas das telas e o `recordAudit` da resposta (`questionario_resposta`, no link com ator nulo e IP) | **Pend.** O PR 1 é só banco: existem as entidades, os gatilhos, os rótulos e o filtro do Histórico; nenhum módulo grava `questionario_resposta` nem chama `auditRead` dessas tabelas (PRs 2 a 4) | `src/modules/plataforma/audit.ts:82-89`, `:138-142`, `:180-185` |
| 14 | Spec do Plano 27 §9.3 e QP-D38: `recordatorio_itens.food_id` → `foods (id)` `ON DELETE RESTRICT` (molde de `meal_items`) | **Pend.** A FK é simples, sem o tenant: o banco aceita no item um "Meu alimento" de outro consultório (a RLS de `foods` só filtra a leitura); a conferência da visibilidade do `food_id` fica no módulo do recordatório (T9a, PR 4) | `drizzle/0136_questionario_recordatorio_metas.sql:147` |
| 15 | Spec do Plano 27 RN-529 e RNF-522: o servidor valida as respostas e o tamanho (até 1.900.000 bytes) antes de gravar; o gatilho recusa com 42501, antes do CHECK, via inválida e respostas nulas (P27-01c) | **Pend.** O módulo é do PR 2 (T4). Até lá só há o banco: `respostas` que não é objeto ou passa de 2.000.000 bytes cai no 23514 de `questionario_envios_respostas_tamanho`, não no 42501 (com a RLS ativa para o papel, o Postgres 16 não põe a linha no `DETAIL`) | `drizzle/0137_rls_questionario_recordatorio_metas.sql:225-227`; `0136:82` |
| 16 | Spec do Plano 27 §9.6: quatro funções de gatilho do 27 entram em `FUNCOES_COM_PAPEL` (Plano 26) | **Pend.** São sete as funções que olham o papel: também `app_recordatorio_itens_colunas_fixas`, `app_recordatorio_itens_sem_worker` (P27-01c) e `app_recordatorio_itens_titular_ativo` (P27-01f). `FUNCOES_COM_PAPEL` ainda não existe na `main` (Plano 26, PR 2): decide quem entrar depois | `drizzle/0137_rls_questionario_recordatorio_metas.sql:380-466` |
| 6 | §4.1: `withTenant` faz `SET LOCAL` de `app.tenant_id`, `app.role` e `app.patient_id` | `set_config(…, true)` de cinco GUCs: também `app.user_id` e `app.ip` (usados pela auditoria e por `paciente_por_conta`) | `src/db/tenant.ts:95-100` |
| 7 | CLAUDE.md regra 2: tabela `staff_only` exige a entrada em `STAFF_ONLY`, e "a guarda quebra o CI se esquecer" (para as outras listas) | A guarda de `STAFF_ONLY` só confere lista → banco; `staff_only` instalada sem entrada na lista não quebra o CI | `src/db/rls-guard.ts:128-137` |
| 8 | `CLAUDE.md`, regra 1: lista das tabelas fora da RLS (`tenants`, `backup_runs`, `public_rate_limits`, `ia_gasto_plataforma`) | `admin_actions` (Plano 09, sem `tenant_id`, só inclusão) também fica fora da RLS e não aparece nessa lista; a regra a cita só no trecho de `reiniciar-2fa.ts`. As escritas de IA nela (`contas.ts`, `metricas.ts`) seguem a mesma proteção (fora de `withTenant`, só a admin) | `drizzle/0095_admin_actions.sql`; `src/modules/plataforma/contas.ts` (`definirIaLiberada`), `metricas.ts` (`ajustarCotaIa`) |
| 9 | `CLAUDE.md`, regras 2 e 8: cada plano com tabela nova anota ali as listas, os gatilhos e a auditoria (Planos 11 a 15) | **Resolvida (revisão final do Plano 17, 17/11/2026):** a anotação entrou no fim das regras 2 e 8 (`lembretes_rotina` (`PACIENTE_ESCREVE` `update`, entidade `lembretes`, gatilhos `lembretes_rotina_regras` e `lembretes_rotina_sem_apagar`), `lembretes_rotina_envios` (`STAFF_ONLY`, `AUDIT_EXCEPTIONS`, gatilho do worker, `PAPEL_DA_FABRICA`/`COM_MAE`/`IMUTAVEIS` no isolamento) e a exceção da sessão `nutri` em `patients_lembretes_do_paciente` (a limpeza na ida a `bloqueado`); detalhe na §2.5.11) | `drizzle/0119_rls_lembretes_rotina.sql`, `0120`; `src/db/rls-guard.ts:213`; `src/db/audit-guard.ts:19` |
| 10 | Spec dos lembretes (`docs/superpowers/specs/2026-11-13-nutridebby-lembretes-de-rotina-design.md`) §5.5: a configuração "é parte da conduta" e por isso é auditada | O comentário da `0119` repete isso (`:6`), mas `atenderPedidoExclusao` classifica a configuração como "ajuste do app, não prontuário" para fins de guarda (NORMAS-03) e a apaga na hora. Leitura coerente: auditada como escrita sobre o titular (regra 8), fora do prazo de guarda do prontuário ([§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17)) | `drizzle/0119_rls_lembretes_rotina.sql:6`; `src/modules/pacientes/lgpd.ts:196-205` |
| 11 | Spec do Plano 18 (`docs/superpowers/specs/2026-11-16-nutridebby-18-ficha-cadastro-design.md`) §9.1: dois gatilhos em `patient_cadastro` (`_colunas_fixas` com `tenant_id` e `patient_id`; `_sem_apagar`) | Três: `patient_cadastro_colunas_fixas` também fixa o `id` (o `entidade_id` da trilha), e `patient_cadastro_titular_ativo` (BEFORE INSERT OR UPDATE) recusa gravar o cadastro de titular já anonimizado, para qualquer papel — uma imagem antiga no deploy ou a tela aberta durante a anonimização traria CPF e endereço de volta (revisão da T5) | `drizzle/0125_rls_patient_cadastro.sql:18-30`, `:49-63` |
| 12 | Spec do Financeiro (`docs/superpowers/specs/2026-11-16-nutridebby-20-financeiro-design.md`) RN-316 e plano, Tarefa 9: `anonimizarVencidos` chama `app_anonimizar_financeiro` para o paciente vencido | Só quando ele tem lançamento: a função confere o prazo pelo relógio do banco, e o `now` do job pode ser outro (decisão da execução; [§12.13](12-financeiro.md#1213-divergências-conhecidas), #1) | `src/modules/pacientes/lgpd.ts:565` (a conferência em `temLancamentos`, `src/modules/financeiro/titular.ts`) |
| 13 | Spec do Plano 22 (`docs/superpowers/specs/2026-11-17-nutridebby-22-exames-prescricao-design.md`) §9.5a e RN-399: `exams`, `exam_versoes` e `exam_interpretacoes` "ficam como prontuário" na anonimização; §9.9 não cita função nova | Ficam, mas sem o texto livre: `app_anonimizar_exames_textos` (`SECURITY DEFINER`, só `worker` com o titular já anonimizado) anula a `justificativa` das versões e o `texto` das notas (`/code-review` do PR 1). Versão, valores e autoria continuam | `drizzle/0128_rls_exames_catalogo.sql:119-143`; `src/modules/pacientes/lgpd.ts:596` |
| 14 | Spec do Plano 22 §9.8: `ENTIDADE_ROTULO` ganha `exame_no_app_liberado` e `exame_no_app_retirado` | **Pendência do PR 3** (T6, "Mostrar no app"): hoje só `exames_versoes` e `exames_nota` (`src/modules/plataforma/audit.ts:85-86`); a coluna `exams.mostrar_no_app_em` e a política já existem, mas nenhuma tela as usa | `src/modules/plataforma/audit.ts:82-86` |

---

## 2.12 Tarefas, notas, formulários e Google Agenda no banco (Plano 29, PR 1)

Conferido no branch `plano-29-c` em `b9d8caf` (T1 a T5b do PR 1 e os Minors da revisão da T5b; base `main` `96d6f94` mais a spec e o plano em `07012d3`),
em 24/11/2026, antes do rebase e do merge. Spec `docs/superpowers/specs/2026-11-17-nutridebby-29-google-tarefas-formularios-design.md`
(v0.3, §9) e plano `docs/superpowers/plans/2026-11-17-nutridebby-29-google-tarefas-formularios.md` (Task 1). O PR 1 traz
**todo** o banco do plano (TN-D1): as tarefas e as notas já têm módulo e telas ([§5.11](05-agenda-portal-conteudo.md#511-tarefas-e-notas-no-painel-plano-29-pr-1));
`formularios_impressao` e as duas tabelas do Google Agenda só existem no banco (o código delas é dos PRs 2 e 3; o PR 2 trouxe o dos formulários, [§5.16](05-agenda-portal-conteudo.md#516-formulários-para-imprimir-plano-29-pr-2), sem migration).

**Números das migrations (refeitos em 03/12/2026 pelo §5).** A gerada é `0140_tarefas_google_formularios` e a custom é
`0141_rls_tarefas_google_formularios`. A `main` já usa a 0132 e a 0133 (PR #70, Plano 25, `c5a4050`): na vez do trem, o §5 de
`docs/operacao/sessoes-paralelas.md` gera as duas de novo com outros números. Por isso o manual cita sempre o nome inteiro
(`0140_tarefas_google_formularios.sql:N`, `0141_rls_tarefas_google_formularios.sql:N`), nunca o número sozinho: a
renumeração é um find/replace de `0140_tarefas_google_formularios` e `0141_rls_tarefas_google_formularios` em
`docs/manual-tecnico/`. A custom é colada inteira de novo (as linhas citadas não mudam); a gerada sai do `db:generate`, e as
linhas dela podem andar se a `main` do momento mudar os CHECKs de `stored_files`.

Contagem com o PR 1: **80** tabelas em `public` (`pgTable(` de `src/db/schema/*.ts`; 75 antes), **64** com
`app_enable_tenant_rls` e **25** em `STAFF_ONLY` (conferido em 24/11/2026 no branch). As cinco novas ficam em três arquivos de
schema novos, cada um com um `export *` no fim de `src/db/schema/index.ts` (TN-D61).

### 2.12.1 As cinco tabelas

| Tabela | Colunas principais | Chaves e restrições | Proteção | Fonte |
|---|---|---|---|---|
| `tarefas` | `patient_id` (**anulável**), `titulo`, `detalhes`, `prazo` (`date`), `concluida_em`, `concluida_por`, `criada_por`, `created_at`, `updated_at` | CHECKs `tarefas_titulo` (1–200), `tarefas_detalhes` (≤ 2000) e `tarefas_conclusao` (`concluida_em` e `concluida_por` juntos ou nulos); FK composta `tarefas_paciente_fk` (`tenant_id`, `patient_id`) → `patients` `NO ACTION`; índices parciais `tarefas_abertas_idx` (`tenant_id`, `prazo`) das abertas (lista e contador do menu), `tarefas_concluidas_idx` e `tarefas_paciente_idx` | T, P, S, A `tarefas`; `REVOKE TRUNCATE`; gatilho `tarefas_regras` | `src/db/schema/tarefas.ts:14-42`; `0140_tarefas_google_formularios.sql:76-91`, `:107`, `:110-112` |
| `notas` | `titulo`, `texto`, `fixada`, `criada_por`, `atualizada_por`, `created_at`, `updated_at` | Sem `patient_id` (sem coluna); CHECKs `notas_titulo` (1–120) e `notas_texto` (1–10000); índice `notas_lista_idx` (`tenant_id`, `fixada` desc, `updated_at` desc) | T, S; sem auditoria (sem paciente, fora da guarda); `REVOKE TRUNCATE`; gatilho `notas_regras` | `src/db/schema/tarefas.ts:49-68`; `0140_tarefas_google_formularios.sql:62-74`, `:109` |
| `formularios_impressao` | `tipo` (`anamnese`, `avaliacao_fisica`, `questionario`), `modelo_id`, `chave`, `status` (`pendente`, `pronto`, `falhou`, `sem_cota`), `pdf_path`, `pedido_em`, `gerado_em`, `pedido_por` | UNIQUE `formularios_impressao_tipo_modelo_unique` (`tenant_id`, `tipo`, `modelo_id`) **`NULLS NOT DISTINCT`** (uma avaliação física por consultório); CHECKs de tipo, de status, `formularios_impressao_modelo` (só a avaliação física sem modelo) e `formularios_impressao_pdf` (o caminho começa por `{tenant_id}/formulario_pdf/` e `pronto` sempre tem PDF); FK `pdf_path` → `stored_files (caminho)` e FK composta do modelo → `anamnesis_templates`, as duas `NO ACTION` | T, S; sem auditoria; `REVOKE TRUNCATE`; gatilho `formularios_impressao_regras` | `src/db/schema/formularios.ts:23-52`; `0140_tarefas_google_formularios.sql:1-19`, `:101-102` |
| `google_agenda_conexoes` | `conectado_por`, `conectado_em`, `google_email`, `refresh_token_selado`, `calendario_id`, `enviar_nome` (+ `_alterado_em`, `_alterado_por`), `estado` (`ativa`, `reconectar`, `desconectando`), `motivo` (`token_revogado`, `agenda_apagada`), `ultimo_envio_em`, `ultima_falha_em`, `falhando_desde`, `aviso_reconectar_em` | UNIQUE `google_agenda_conexoes_tenant_unique` (uma por consultório, alvo do `ON CONFLICT (tenant_id)` do retorno do OAuth, TN-D4); CHECKs de estado, `google_agenda_conexoes_motivo` (motivo só com `reconectar`), `google_agenda_conexoes_selado` (`~ '^v1\.'`, o formato de `sealSecret`), e-mail ≤ 320 e agenda ≤ 300 | T, S; sem auditoria; `REVOKE TRUNCATE`; gatilho `google_agenda_conexoes_regras`; em `SEM_DELETE` | `src/db/schema/google-agenda.ts:26-57`; `0140_tarefas_google_formularios.sql:21-46` |
| `google_agenda_eventos` | `origem` (`consulta`, `bloqueio`), `origem_id` (sem FK), `calendario_id`, `google_event_id`, `conteudo_hash` (nulo = intenção gravada antes da chamada, TN-D71), `com_nome`, `enviado_em` | UNIQUE (`tenant_id`, `origem`, `origem_id`); índice `google_agenda_eventos_calendario_idx`; CHECK de origem | T, S; sem auditoria; `REVOKE TRUNCATE`; gatilho `google_agenda_eventos_do_worker`; em `SEM_DELETE` e `PAPEL_DA_FABRICA` | `src/db/schema/google-agenda.ts:65-84`; `0140_tarefas_google_formularios.sql:48-60`, `:108` |

Os autores (`criada_por`, `concluida_por`, `atualizada_por`, `pedido_por`, `conectado_por`, `enviar_nome_alterado_por`) são
`uuid` **sem FK** para `user`, no molde do Plano 20: a semente do E2E recria as contas com outro id. Na sessão `nutri`, quem
grava o autor é o gatilho, nunca o valor enviado (§2.12.3).

**`stored_files`.** A gerada refaz os dois CHECKs com o tipo novo `formulario_pdf` no fim: `stored_files_tipo_valido` e
`stored_files_dono` (na lista sem dono, ao lado de `logo`, `capa` e `orientacao_pdf`; `src/db/schema/platform.ts:136`, `:143`).
Os dois `ADD CONSTRAINT` levam **`NOT VALID`**, editado à mão na gerada, com o comentário no próprio SQL
(`0140_tarefas_google_formularios.sql:93-99`, `:113-114`; pedido da orquestradora em 24/11/2026). O porquê: o migrador do
Drizzle roda todas as migrations numa transação só, e um CHECK validado varreria `stored_files` inteira segurando o
`ACCESS EXCLUSIVE` do `DROP`/`ADD` até o commit, com o app sem ler nem gravar arquivos durante o boot (o mesmo risco da
0107). Com `NOT VALID`, as linhas novas já são conferidas; as antigas cumprem a regra (o tipo novo só acrescenta). O
`VALIDATE CONSTRAINT` (trava `SHARE UPDATE EXCLUSIVE`) fica para uma migration de um deploy seguinte (SUS-116). **No §5 a
edição tem de ser refeita** (o `db:generate` não gera `NOT VALID`): `grep -c "NOT VALID"` na gerada tem de dar 2
(runbook `docs/operacao/google-agenda.md`, "PR 1 — Volta atrás"). No PR 1 nenhum código gravava `formulario_pdf`; desde o
PR 2 o tipo está em `TipoDeArquivo` (`src/modules/plataforma/armazenamento.ts:20`) e só `gerarFormularioPdf` o grava
([§6.14.2](06-worker-seguranca-operacao.md#6142-geração-e-troca-do-pdf-rn-623-tn-d40-regra-9)).

### 2.12.2 RLS, `staff_only` e auditoria (custom)

Ordem da `0141_rls_tarefas_google_formularios.sql` (uma custom só, colada de novo a cada regeneração):

1. `app_enable_tenant_rls` das cinco (`:9-17`): `tenant_isolation`, `publico_negado` e `paciente_sem_*` (§2.6.4).
2. `app_enable_patient_rls('tarefas')` (`:21`): a linha **sem** paciente não casa com `app_current_patient()` (`NULL = x`
   não é verdadeiro) e fica invisível a toda sessão de paciente, mesmo sem o `staff_only` (PM-T3).
3. `app_enable_staff_only` das cinco (`:23-31`): o paciente não vê nem as próprias tarefas (TN-D18); recebe as dele pela
   exportação (RN-612, §2.12.5).
4. `app_enable_audit('tarefas', 'tarefas')` (`:34`; regra 8, RN-607): toda escrita vira `audit_log` (entidade `tarefas`,
   rótulo "Tarefas" em `ENTIDADE_ROTULO`, `src/modules/plataforma/audit.ts:88`); a tarefa sem paciente grava `patient_id`
   nulo, fora do Histórico de acessos de qualquer paciente. As outras quatro não têm `patient_id` e ficam fora de
   `src/db/audit-guard.ts` (nada em `AUDIT_EXCEPTIONS`).
5. `REVOKE TRUNCATE` das cinco de `nutri_app_role` (`:36`).

Nada em `PUBLICO_LIBERADO` nem em `PACIENTE_ESCREVE`. **Sem função `SECURITY DEFINER`** (TN-D41): o contexto `worker` apaga
as tarefas pela própria RLS. O Plano 26 (recepção) não estava na `main` da conferência: sem `recepcao_negada` nem
`FUNCOES_COM_PAPEL` (o passo 2 dos gatilhos já devolve a linha à RLS para qualquer papel fora de `nutri`/`worker`).

### 2.12.3 Os cinco gatilhos (ordem TN-D39)

Todos `BEFORE`, `plpgsql`, `SET search_path = public, pg_temp`, nomes com `public.`, `coalesce(app_current_role(), '')` e
`ERRCODE = '42501'` em toda recusa, na mesma ordem (comentário em `0141_rls_tarefas_google_formularios.sql:38-46`):

1. linha de outro tenant (`NEW.tenant_id`, ou `OLD.tenant_id` no DELETE, diferente de `app_current_tenant()`) → `RETURN` sem
   erro: a RLS recusa com a mensagem dela;
2. papel fora de `nutri` e `worker` (paciente, `publico`, `conta`, `recepcao`, contexto vazio) → `RETURN`: a RLS recusa;
3. só então as regras de `nutri` e de `worker`;
4. comparações com `IS DISTINCT FROM`; o UPDATE sem mudança (`to_jsonb(NEW) = to_jsonb(OLD)`, como o `set tenant_id =
   tenant_id` do teste de isolamento) passa em qualquer papel.

O BEFORE roda antes do `WITH CHECK` da RLS: um 42501 próprio do gatilho antes dos passos 1 e 2 trocaria a mensagem e
quebraria `violaRlsDe` de `test/isolamento.test.ts`, e o "conserto" de tirar o `NOT FOUND` do paciente viraria fail-open.
Por isso nenhuma das cinco entra em `IMUTAVEIS` nem em `COM_MAE`: os negativos recebem a recusa da RLS da própria tabela.

| Gatilho | Eventos | Sessão `nutri` | `worker` | Fonte |
|---|---|---|---|---|
| `tarefas_regras` | INSERT, UPDATE, DELETE | `criada_por` = usuária da sessão no INSERT e fixo depois; `id` e `created_at` fixos; conclusão pela passagem de `concluida_em` (nulo → não nulo: `clock_timestamp()` e a usuária, o valor enviado é ignorado; não nulo → nulo: os dois nulos; nas outras, os de `OLD`; RN-602); paciente novo ou trocado lido `FOR KEY SHARE` no próprio tenant e recusado com `NOT FOUND`, `bloqueado` ou anonimizado (RN-604); UPDATE e DELETE de tarefa cujo titular (`OLD.patient_id`) está bloqueado ou anonimizado → 42501 (TN-D72) | INSERT e UPDATE com mudança → 42501; DELETE livre (anonimização e rede, sem conferir o titular: resíduo aceito, TN-D41) | `0141_rls_tarefas_google_formularios.sql:54-127` |
| `notas_regras` | INSERT, UPDATE | `criada_por` no INSERT e fixo depois; `atualizada_por` = usuária no INSERT e em todo UPDATE que muda alguma coluna (inclusive o "Fixar no topo"); `id` e `created_at` fixos. O DELETE fica só com a RLS | 42501 (o DELETE passa pela RLS: a semente do E2E apaga as notas assim) | `:131-155` |
| `formularios_impressao_regras` | INSERT, UPDATE | Só `status = 'pendente'`; `pdf_path` e `gerado_em` nunca (no INSERT nem mudando no UPDATE); `pedido_por` := usuária e `pedido_em` := `clock_timestamp()` (os 2 min e os 30 min da RN-622); `id`, `tenant_id`, `tipo` e `modelo_id` fixos no UPDATE (para os dois papéis) | Não insere; no UPDATE só `status`, `pdf_path`, `gerado_em` e `updated_at` | `:162-202` |
| `google_agenda_conexoes_regras` | INSERT, UPDATE, DELETE | INSERT só `ativa` com `conectado_por` = a usuária (outro → 42501), `conectado_em` do relógio, `enviar_nome` desligado e as marcas do worker nulas; UPDATE só (a) o nome no evento (`enviar_nome_alterado_*` pela sessão e pelo relógio), (b) a desconexão (`ativa` ou `reconectar` → `desconectando`, o `motivo` sai junto) ou (c) a reconexão, só de `reconectar` para `ativa` (token, agenda e e-mail novos; `conectado_por` forçado à usuária; outro `google_email` desliga o nome, TN-D82); DELETE → 42501 | Não insere; só a saúde (`ultimo_envio_em`, `ultima_falha_em`, `falhando_desde`, `aviso_reconectar_em`) e `ativa` → `reconectar` com `motivo` (nunca a volta); DELETE só com `desconectando` | `:213-302` |
| `google_agenda_eventos_do_worker` | INSERT, UPDATE, DELETE | Só lê; o UPDATE sem mudança passa, o resto → 42501 | Livre | `:308-325` |

**Ordem de travas das tarefas: paciente → tarefa.** A anonimização trava o paciente `FOR UPDATE` e depois apaga as tarefas
dele. O gatilho lê o titular `FOR KEY SHARE` **dentro** do UPDATE da tarefa (tarefa já travada → paciente), o que fecharia um
ciclo com ela (40P01). Por isso o módulo trava o titular (e o paciente novo da troca) **antes** de travar a tarefa `FOR
UPDATE` (`travarTarefa`, `src/modules/tarefas/tarefas.ts:177`; teste de intercalação em `tarefas.test.ts`, que com a ordem
invertida dá `40P01`). A janela que sobra (o `patient_id` muda entre a leitura e a trava) é documentada no próprio
`travarTarefa`: só fecha um ciclo se uma terceira transação travar o titular novo `FOR UPDATE` e depois tocar em `tarefas`, e
nenhum caminho de hoje faz isso (o bloqueio do pedido de exclusão não toca em `tarefas`).

### 2.12.4 Listas das guardas e isolamento

| Onde | O que entrou | Fonte |
|---|---|---|
| `STAFF_ONLY` | As cinco, com o motivo da spec §9.1–§9.5 | `src/db/rls-guard.ts:126-130` |
| `FABRICAS` | As cinco; autoria com `coalesce(app_current_user(), gen_random_uuid())` (na sessão `nutri` o gatilho grava a usuária; nos contextos sem usuário a RLS recusa antes do `NOT NULL`); `formularios_impressao` e `google_agenda_conexoes` com `ON CONFLICT DO NOTHING` (uma por tenant) | `test/isolamento.test.ts:205-226` |
| `PAPEL_DA_FABRICA` | `google_agenda_eventos: 'worker'` | `test/isolamento.test.ts:229-233` |
| `SEM_DELETE` | `google_agenda_conexoes` e `google_agenda_eventos` | `test/isolamento.test.ts:252` |
| `IMUTAVEIS`, `COM_MAE`, `ULTIMAS`, `SO_APAGA`, `SO_INSERE` | Nada (TN-D39): a sessão `nutri` apaga as tarefas e `naOrdemDeExclusao` as apaga antes de `patients` | — |

Testes do banco: `src/modules/tarefas/banco.test.ts` (as duas tabelas e os dois gatilhos, inclusive "nutri de B inserindo
com o tenant e o paciente de A → row-level security" e o UPDATE sem mudança nos dois papéis),
`src/modules/formularios/banco.test.ts` (o `NULLS NOT DISTINCT`, o caminho do PDF de outro tenant → 23514, a FK
`NO ACTION` para `stored_files`, os CHECKs de `stored_files` com `formulario_pdf`) e `src/modules/google-agenda/banco.test.ts`
(todas as transições por papel). Detalhe dos testes em [§7.14](07-testes-qualidade-e-processo.md#714-testes-do-plano-29-pr-1).

### 2.12.5 LGPD das tarefas no banco (RN-612, TN-D41, TN-D64)

- **Pedido de exclusão atendido** (`atenderPedidoExclusao`): não toca nas tarefas. Elas ficam guardadas e escondidas, como o
  prontuário (RN-604): a visibilidade do módulo (`tarefaVisivel`) e o gatilho tiram de cena o titular bloqueado. Decisão
  provisória da orquestradora, até o E-09 (itens 24 a 26) e o CRN responderem se a tarefa ligada a paciente é prontuário
  (P-T6).
- **Anonimização** (`anonimizarVencidos`): `tx.delete(tarefas)` do titular na mesma transação, depois do `UPDATE` que grava
  `anonimizado_em` (o paciente já está travado: ordem paciente → tarefa) e logo depois do de `ia_tarefas`
  (`src/modules/pacientes/lgpd.ts:618`). O ramo `worker` de `tarefas_regras` deixa apagar e o `audit_row_change` grava o
  `excluir` com ator nulo.
- **Rede diária** `apagarTarefasDosAnonimizados(tx)` (`src/modules/pacientes/lgpd.ts:685`, exportada; devolve quantas
  apagou): apaga as tarefas de todo titular com `anonimizado_em` não nulo do tenant do contexto (cobre o titular anonimizado
  pela imagem anterior ao Plano 29 e uma falha no meio da anonimização). Roda no começo de cada tenant da varredura, logo
  depois da rede do cadastro, pelo envoltório `redeDasTarefas` (`:697`, chamado em `:515`), num `withTenant` `worker` próprio
  com `try/catch` e log só com `{ motivo, tenantId }`. Mora em `pacientes/lgpd.ts` e não em `tarefas/titular.ts` (como a
  spec e o plano previam): `lgpd.ts` é alcançável pelo portal (`portal/meus-dados.ts`), e a guarda da RN-611
  (`src/modules/tarefas/guardas.test.ts`) recusaria o caminho portal → `lgpd.ts` → `tarefas/titular.ts`.
- **Exportação**: a seção `tarefas` do `dados.json` sai por `tarefasParaExportacao` (`src/modules/tarefas/titular.ts:16`),
  por inclusão explícita (a tabela é `staff_only`); detalhe em [§5.11.6](05-agenda-portal-conteudo.md#5116-lgpd-e-privacidade).

### 2.12.6 O que está no banco e ainda não tem código

`formularios_impressao`, `google_agenda_conexoes` e `google_agenda_eventos` nascem no PR 1 com RLS, gatilhos e testes de
banco, sem módulo, fila, rota nem tela: os PRs 2 (formulários, sem migration) e 3 (Google Agenda, sem migration) usam o
banco como está. **PR 2 (`8d370e9b`):** `formularios_impressao` e `formulario_pdf` ganharam o módulo, as filas
`formulario-pdf` e `expirar-formulario-pdf`, a tela e as rotas ([§5.16](05-agenda-portal-conteudo.md#516-formulários-para-imprimir-plano-29-pr-2),
[§6.14](06-worker-seguranca-operacao.md#614-formulários-para-imprimir-no-worker-plano-29-pr-2)); o banco não mudou. Só o
Google Agenda segue sem código. Nenhuma fila nova em `src/jobs/queues.ts` e nenhuma variável nova em `src/env.ts` no PR 1. A imagem anterior
roda sobre o banco do PR 1 (só tabelas novas e CHECKs com um tipo a mais).

### Divergências do Plano 29 (PR 1) no banco

Continuação da tabela de [Divergências encontradas](#divergências-encontradas) (o código é a referência):

| # | Spec diz | Código faz | Onde |
|---|---|---|---|
| 15 | Spec do Plano 29, §9: "A gerada não tem edição à mão" | A gerada recria os dois CHECKs de `stored_files` com `NOT VALID`, editados à mão, e um comentário (pedido da orquestradora em 24/11/2026); o `VALIDATE CONSTRAINT` fica para um deploy seguinte (SUS-116). A edição tem de ser refeita no §5 | `0140_tarefas_google_formularios.sql:93-99`, `:113-114` |
| 16 | Spec do Plano 29, §4.2: `apagarTarefasDosAnonimizados(db)` em `src/modules/tarefas/titular.ts` | `apagarTarefasDosAnonimizados(tx)` em `src/modules/pacientes/lgpd.ts`, com o envoltório `redeDasTarefas` por tenant (guarda da RN-611). A spec e o plano ganharam a nota da T5a (24/11/2026) | `src/modules/pacientes/lgpd.ts:685`, `:697` |
| 17 | Spec do Plano 29, §9.1 e §9.2: fábricas de `tarefas` e `notas` sem a coluna de autoria | As fábricas mandam `criada_por`/`atualizada_por` com `coalesce(app_current_user(), gen_random_uuid())` (coluna `NOT NULL`; molde do Plano 20) | `test/isolamento.test.ts:208-214` |
| 18 | Spec do Plano 29, §9.3 e §9.4 (o que cada papel faz) | Decisões da T1b onde a spec não fixava: `pedido_por` e o `conectado_por` da reconexão **forçados** à usuária (no INSERT da conexão, outro valor é recusado); o `worker` não insere em `formularios_impressao` nem em `google_agenda_conexoes`; a desconexão a partir de `reconectar` anula o `motivo` (senão o CHECK do motivo daria 23514); `id` e `created_at` fixos em `tarefas` e `notas`; `enviar_nome` muda em qualquer estado | `0141_rls_tarefas_google_formularios.sql:93-95`, `:146-148`, `:175-178`, `:230-233`, `:259-283` |
| 19 | Spec do Plano 29, §9.7: com o Plano 26 na `main`, `recepcao_negada` e os gatilhos em `FUNCOES_COM_PAPEL` | Pendência do rebase: o Plano 26 não estava na `main` da conferência | `src/db/rls-guard.ts` |
| 15 | Spec do Plano 26 (`docs/superpowers/specs/2026-11-17-nutridebby-26-relatorios-recepcionista-design.md`) §4.3, linha de `patient_cadastro`: a condição do paciente visível usa o `EXISTS` porque "a RLS de `patients` vale dentro da subconsulta da política" | O `EXISTS` repete os filtros (`status <> 'bloqueado' AND anonimizado_em IS NULL`) e não depende da RLS de `patients` dentro da subconsulta; o mesmo nas outras filhas | `drizzle/0135_rls_recepcao.sql:185-224` |
| 16 | Spec do Plano 26, RN-505: `RECEPCAO_CONDICOES` guarda "os trechos exigidos na expressão (molde de `AUDIENCIA_EXIGE`)" | Guarda a **expressão inteira** do `USING` e do `WITH CHECK`, comparada por igualdade depois de normalizar: conferir por trecho deixaria passar `… OR NOT (…)` ou `… OR true` (revisão da T4) | `src/db/rls-guard.ts:331-345` |
| 17 | Spec do Plano 26, §4.4 e RN-511: três decisões ("recusa", "como nutri", "não se aplica"); a guarda olha o gatilho de tabela liberada "que lê `patients`" | Cinco decisões (também "sem mudança" e "só recepcao"); a guarda também exige decisão para o gatilho de tabela liberada que lê **tabela negada** à recepção (a classe da RE-D62, como `consultations`) | `src/db/rls-guard.ts:491`, `:578-590` |
| 18 | Spec do Plano 26, §9.3 e RN-510: três peças `SECURITY DEFINER` (`app_retorno_das_consultas`, `app_consulta_tem_atendimento`, `app_previsoes_de_retorno`) | Quatro: também `app_cpf_em_uso` (RE-D71, decisão do portão do PR 2: o CPF de paciente bloqueado sem o `23505` no log), chamada por `conferirCpf` na sessão da recepção. As decisões RE-D70 e RE-D71 ainda não estão na spec (§14); entram no fechamento do plano (T12) | `drizzle/0135_rls_recepcao.sql:797-827`; `src/modules/pacientes/cadastro.ts:268-297` |
| 19 | Spec do Plano 26, RN-509: no INSERT da recepção, `status = 'agendada'` "(ou o estado de pedido que o gatilho do 23 decidir)"; o UPDATE só fixa paciente, origem, `remarcada_de` e motivo | O INSERT só aceita `agendada` (pedido nunca nasce pela recepção); o UPDATE também não muda consulta encerrada, tira `created_at`, `cancelada_em` e `presenca_em` do relógio do banco e só deixa `confirmada_via` ficar ou ir a nulo (revisão da T5b) | `drizzle/0135_rls_recepcao.sql:459-531` |
| 20 | Spec do Plano 26, R-498: o laço trava "~100 tabelas" e o `lock_timeout` de 10 s vale "para a execução inteira" | O `lock_timeout` vale **por espera de trava** (as esperas somam, e a trava de `user` tomada pela `0138` fica até o fim da transação); o laço pega as 66 tabelas com `tenant_isolation` que já existiam (com as sete do Plano 25), e a 67ª, `equipe_membros`, nasce negada pelo `app_enable_tenant_rls` | `src/db/migrate.ts:8-18`; `drizzle/0135_rls_recepcao.sql:4-8`, `:66-73` |
| 21 | Spec do Plano 26, RNF-486: "o CHECK de `user` só ganha um valor" | A `0138` também cria o CHECK `user_recepcao_com_tenant`, a coluna `user.ultimo_acesso_em` (anulável) e troca `invites_tipo_valido` e `invites_alvo` (com o convite `recepcao`); tudo segue sendo expansão (nenhuma linha antiga fica inválida) | `drizzle/0134_recepcao.sql:16-28` |

---

## 2.12 Agenda 2 (Plano 23, migrations 0130 e 0131)

Spec `docs/superpowers/specs/2026-11-17-nutridebby-23-agenda-2-design.md` (§9; regras RN-4xx, decisões AG-Dn); plano
`docs/superpowers/plans/2026-11-17-nutridebby-23-agenda-2.md`, Tarefa 1 (P23-01a a P23-01c). As duas migrations são do PR 1
(fundação no banco), **regeneradas** pelo §5 de `docs/operacao/sessoes-paralelas.md` sobre a `0129` (commit `55533ce`; antes
eram `0126`/`0127`): `0130_agenda_2` (gerada pelo Drizzle) e `0131_rls_agenda_2` (custom, colada de novo a cada
regeneração). Mescladas no PR #59 (`16f944a`), em produção desde 23/11/2026. O journal tem 132 entradas (`0000`–`0131`);
`src/db/schema/*.ts` tem 75 `pgTable(` neste branch (as 69 do Plano 20, as 4 do PR 1 do Plano 22 — documentadas na `main`
— e as 2 desta seção). Conferido em `f0122aa` (24/11/2026), no fechamento do PR 3 (T6–T10), que não tem migration: o
código dos pedidos, do retorno e do aniversário usa o que está aqui; reconferido no fechamento do plano (T12) em
`0ba8869e`, depois do rebase sobre a `main` `96d6f94`: o PR 4 (T11) e as decisões AG-D79 a AG-D82 também não têm migration ([§5.12](05-agenda-portal-conteudo.md#512-agenda-2-solicitações-previsão-de-retorno-e-aniversariantes-plano-23-pr-3)).

### 2.12.1 Tabelas novas

| Tabela | Colunas principais | Chaves e restrições | Fonte |
|---|---|---|---|
| `locais_atendimento` | `nome`, `tipo` (`presencial`/`online`), `endereco`, `cidade`, `mostrar_endereco`, `link_sala`, `agendamento_online`, `principal`, `arquivado_em` | UNIQUE (`tenant_id`, `id`, `tipo`), alvo das FKs compostas; CHECK de nome (2 a 60), tipo, endereço (só presencial, até 300), cidade (até 80), `link_sala` (só online, `^https://\S+$`, até 500), `locais_atendimento_agendamento` (agendamento só em local ativo e presencial ou com sala) e `locais_atendimento_principal_ativo`; índices únicos parciais `locais_atendimento_principal_unique` (um principal ativo por tenant) e `locais_atendimento_nome_unique` (`lower(nome)` entre os ativos) | `drizzle/0130_agenda_2.sql:17-39`, `:57-58`; `src/db/schema/agenda.ts:352` |
| `aniversario_autorizacoes` | `patient_id`, `evento` (`autorizou`/`retirou`), `origem` (`nutri`/`app`/`link`), `registrado_em`, `registrado_por` (sem FK, como `criado_por` do Plano 20), `forma` (`escrito`/`mensagem`/`verbal`) | FK (`tenant_id`, `patient_id`) → `patients`; CHECK `aniversario_autorizacoes_forma` (a forma só na origem `nutri` e obrigatória no `autorizou` dela; a retirada não pede, AG-D61) e `aniversario_autorizacoes_link` (origem `link` só `retirou` e sem autor); índice `(tenant_id, patient_id, registrado_em desc)` para o "último evento" | `0130:1-15`, `:54`, `:56`; `src/db/schema/agenda.ts:410` |

### 2.12.2 Colunas, CHECKs e índices novos em tabelas existentes

| Tabela | O que mudou | Fonte |
|---|---|---|
| `appointments` | `local_id` com FK composta `(tenant_id, local_id, modalidade)` → `locais_atendimento (tenant_id, id, tipo)` `NO ACTION` (a modalidade é sempre o tipo do local); status `solicitada` (o pedido do paciente, RN-421) no CHECK `appointments_status_valido`; `cancelado_por` ganha `pedido_desistido`, `pedido_recusado` e `pedido_vencido`; CHECK `appointments_solicitada_do_paciente` (o pedido só com `origem = 'paciente'`); índice `appointments_local_idx` (`tenant_id`, `local_id`, `inicio`). O `EXCLUDE` contra sobreposição não mudou: só a `cancelada` sai, e o pedido segura o horário (AG-D17) | `0130:44`, `:59`, `:62`, `:66-68` |
| `availability_rules` | `local_id` com a mesma FK composta; CHECK `availability_rules_local_sem_ambas` (regra com local nunca é `ambas`) | `0130:45`, `:60`, `:69` |
| `public_booking_requests` | `fim`, `local_id` (FK composta), `aguardando_desde`, `resolvido_em`, `resolucao` (`aceito`/`recusado`/`vencido`/`desistido`); CHECKs `public_booking_requests_aguardando_completo` (aguardando só com código verificado, `fim` e local), `_resolvido_so_aguardando` e `_resolucao` (resolvido ⇔ resolução); índices parciais do aguardando não resolvido: `public_booking_requests_aguardando_idx` (`tenant_id`, `inicio`) e o **único** `public_booking_requests_aguardando_email_unique` (`tenant_id`, `lower(email)`: um pedido aguardando por e-mail, rede do `app_pedido_aguardar`) | `0130:46-50`, `:61`, `:64-65`, `:71-74` |
| `notifications` | Tipos `aniversario` e `pedido_nao_confirmado` no CHECK `notifications_tipo_valido`; índice único parcial `notifications_aniversario_unique` (`tenant_id`, `patient_id`, `date_part('year', timezone('UTC', agendada_para))`) `WHERE tipo = 'aniversario'`: uma mensagem por paciente por ano **UTC** (a expressão vem de `ANIVERSARIO_UM_POR_ANO`, `src/db/schema/agenda.ts:147`, usada também no `ON CONFLICT` do envio) | `0130:63`, `:70` |
| `tenants` | `agenda_confirmar_pedidos` (`boolean`, padrão `false`): a chave "Confirmar os pedidos antes de marcar" (US-407) | `0130:51`; `src/db/schema/platform.ts:62` |
| `consultations` | `retorno_previsto_em` (`date`) e CHECK `consultations_retorno_previsto_faixa` (entre a data do atendimento e + 730 dias, RN-430) | `0130:52`, `:75`; `src/db/schema/pacientes.ts:144`, `:152` |

### 2.12.3 RLS, políticas e listas das guardas

| Tabela | Proteção | Listas |
|---|---|---|
| `locais_atendimento` | T, S (AG-D4: o `link_sala` nunca chega ao paciente nem ao público); sem `patient_id`, fora da auditoria; sem `app_allow_publico` (`publico_negado`) | `STAFF_ONLY` (`src/db/rls-guard.ts:125`); `FABRICAS` (`test/isolamento.test.ts:200`) e `ULTIMAS` logo depois de `appointments` (`:288`: `appointments`, `availability_rules` e `public_booking_requests` apontam para ela com `NO ACTION`) |
| `aniversario_autorizacoes` | T, P, PE `insert`, X `paciente_aniversario_proprio` (RESTRICTIVE `FOR INSERT`: na sessão de paciente, origem `app` com `registrado_por = app_current_user()`, ou origem `link` só `retirou`, sem autor e sem conta); `REVOKE UPDATE, DELETE, TRUNCATE` de `nutri_app_role` (prova só de inclusão); sem gatilho de auditoria; gatilho `aniversario_autorizacoes_regras` | `PACIENTE_ESCREVE` (`rls-guard.ts:214`); `AUDIT_EXCEPTIONS` (`src/db/audit-guard.ts:20`); `FABRICAS` (`isolamento.test.ts:203`, origem `nutri`), `SO_INSERE` (`:210`) e o filtro de `SO_APAGA.patients` (`:276`) |
| `public_booking_requests` | Ganha a política RESTRICTIVE `aguardando_fora_do_publico` (`FOR ALL`): o `USING` esconde do `publico` a linha com `aguardando_desde`; o `WITH CHECK` recusa todo INSERT ou UPDATE do `publico` que deixe a linha aguardando ou resolvida, com ou sem `WHERE`/`RETURNING` (uma política só de `SELECT` não pegava o INSERT sem `RETURNING` nem o UPDATE sem `WHERE`; correção da T1a). O nome não começa com `publico` (AG-D64): `findPublicoViolations` lê toda política `publico%` e, numa tabela de `PUBLICO_LIBERADO`, só aceita as `publico_sem_<comando>` | `PUBLICO_LIBERADO` sem mudança |

Fonte: `drizzle/0131_rls_agenda_2.sql:8-37`. Desde o fechamento do plano (T12, 24/11/2026), a matriz da §2.5.1 e as listas
da §2.7 também têm estas linhas.

### 2.12.4 Gatilhos

| Gatilho (função) | Quando | Regra | Fonte |
|---|---|---|---|
| `appointments_regras_pedido` (`app_appointments_regras_pedido`) | BEFORE INSERT OR UPDATE em `appointments` | **INSERT:** nas sessões `paciente` e `publico` o status é do banco — `solicitada` com `tenants.agenda_confirmar_pedidos` ligada, `agendada` com ela desligada ou na remarcação (o marcador local `app.agenda_remarcavel` aponta para a consulta de origem, do mesmo paciente e consultório; limpo no uso, AG-D24); `nutri` e `worker` nunca criam `solicitada`; nenhum INSERT nasce com motivo de pedido. **UPDATE:** nada leva a `solicitada`; de `solicitada`, horário, local, modalidade e paciente fixos, e só o aceite (`agendada`, só `nutri`) ou o cancelamento com o par papel × motivo da RN-422 — `paciente`/`pedido_desistido`, `nutri`/`pedido_recusado`, `worker`/`pedido_vencido` (só com `inicio − antecedencia_min_h ≤ now()`, o relógio do **banco**) e `nutri`/`sistema` (só com o titular `bloqueado`: exclusão LGPD). Na sessão `paciente` (que tem UPDATE de todas as colunas da própria consulta, 0070): horário, local, modalidade, link, origem, `remarcada_de`, presença e `created_at` fixos; encerrada não muda; só agendada → confirmada, agendada/confirmada → cancelada (`paciente`) e solicitada → cancelada (`pedido_desistido`); o marcador da remarcação é ligado só no cancelamento pelo próprio paciente de consulta que ainda não começou. Contexto vazio (migration, semente): só as regras de dado do UPDATE. Recusa com 42501 | `0131:306-413` |
| `appointments_link_da_sala` (`app_appointments_link_da_sala`, `SECURITY DEFINER`) | BEFORE INSERT e BEFORE UPDATE OF `local_id` | Consulta com local de origem `paciente` num local online **com sala**: `link_online := link_sala`, em qualquer papel (o aceite da pessoa nova roda na sessão `nutri`); sem sala, fica o link do código e decide o CHECK `appointments_link_online`. Nas sessões `paciente` e `publico`, local arquivado ou sem agendamento → 42501 "o local não aceita agendamento pelo paciente" (`localRecusado`, [§5.11.3](05-agenda-portal-conteudo.md#5113-local-fora-do-painel-us-402-us-403-rn-405-rn-406)). Consulta sem local passa intacta. Dispara antes de `appointments_regras_pedido` (ordem alfabética). AG-D82 (24/11/2026): fica assim — o banco decide; no painel, o "Alterar" da consulta de origem `paciente` num local online com sala mostra o "Link da chamada" só leitura com "Sala fixa do local" ([§5.13.4](05-agenda-portal-conteudo.md#5134-decisões-ag-d79-a-ag-d82)) | `0131:426-466` |
| `tenants_agenda_da_equipe` (`app_tenants_agenda_da_equipe`) | BEFORE UPDATE em `tenants` | `agenda_confirmar_pedidos` só muda com `app.role` vazio ou `nutri`: paciente, público, conta e `worker` (o processo web também usa o papel `worker`) recebem 42501 (RN-420) | `0131:471-482` |
| `aniversario_autorizacoes_regras` (`app_aniversario_autorizacoes_regras`) | BEFORE INSERT em `aniversario_autorizacoes` | Grava `registrado_em = clock_timestamp()`; o `worker` não registra; a sessão `nutri` só pela origem `nutri` e em nome da própria usuária; `autorizou` só de titular visível `ativo` e não anonimizado (o titular invisível passa e a RLS recusa, com a mensagem de RLS que o teste de isolamento espera). Recusa com 42501 (RN-433, AG-D61) | `0131:490-518` |

### 2.12.5 Funções `SECURITY DEFINER`

Todas no molde da `0083` (§2.6.8): guardam `app.role` e `app.patient_id`, fora do papel esperado ou sem tenant devolvem
vazio (ou `invalido`), trocam para `worker` sem paciente com `set_config(…, true)`, filtram à mão pelo tenant da sessão (e
pelo paciente guardado, quando é o caso) e devolvem o contexto do chamador antes de retornar; `search_path` fixo, nomes com
`public.`, `REVOKE ALL … FROM PUBLIC` e `GRANT EXECUTE` só a `nutri_app_role`. A troca de papel é provada com o dono
`NOBYPASSRLS`, como em produção (`src/db/migrate-owner.test.ts:658`, "Plano 23: peças SECURITY DEFINER com dono
NOBYPASSRLS": com o dono superusuário dos outros testes, uma troca esquecida passaria).

| Função | Fonte | Chamada por | Papéis | Faz |
|---|---|---|---|---|
| `app_locais_para_agendamento()` | `0131:50` | `locaisParaAgendamento` (`src/modules/agenda/locais.ts:394`) | `publico`, `paciente` | Todos os locais ativos do tenant, sem a sala; `nome`/`cidade` só dos que aceitam agendamento, `endereco` só com `mostrar_endereco`; ordem principal → `created_at` → `id` (AG-D62) |
| `app_local_da_consulta(uuid)` | `0131:87` | `localDaConsulta` (`locais.ts`) | `paciente` (com ou sem conta) | Nome, tipo, cidade e endereço do local de uma consulta **dele**; nunca a sala |
| `app_pedidos_aguardando(timestamptz, timestamptz)` | `0131:119` | `horariosLivres` (`src/modules/agenda/consultas.ts:375`) e `conferirAguardando` (`src/modules/agenda/agendamento-paciente.ts:44`) | `publico`, `paciente` | Só os `tstzrange` dos pedidos da pessoa nova aguardando que cruzam o período, sem dado pessoal (RN-409, AG-D58) |
| `app_pedido_aguardar(uuid, uuid, timestamptz, timestamptz)` | `0131:157-225` | `aguardar` em `gravarPedido` (`src/modules/agenda/agendamento-publico.ts:342`) | `publico` | Toma a trava `agenda-pedidos-tenant` e, como `worker`: pedido do tenant com código verificado há até 30 min (inclusive; a mesma conta de `verificadoValido`), não concluído nem aguardando, e local ativo com agendamento → senão `invalido`; depois `teto_tenant` (20 aguardando), `email` (1 por e-mail) e `ocupado` (consulta não cancelada, bloqueio ou outro aguardando no intervalo); grava local, modalidade = tipo do local, início, fim e `aguardando_desde = now()` e devolve `ok` (RN-424, RN-425) |
| `app_pedido_publico_desistir(text, boolean)` | `0131:237-288` | `desistirDoPedidoPublico` (`agendamento-publico.ts:572`) | `publico` | Sob a trava do tenant, acha o pedido pelo hash do token: `aguardando` (GET, nada gravado), `cancelado` (gravou agora — `resolvido_em`, `resolucao = 'desistido'`, `gravou` e o primeiro nome para o aviso à nutricionista — ou já tinha desistido) ou `invalido` (inexistente, aceito, recusado, vencido, inclusive o vencido ainda não processado). F5 e leitores de link não repetem o aviso (AG-D42, AG-D48, AG-D63) |
| `app_anonimizar_autorizacoes_aniversario(uuid)` | `0131:524-545` | `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts:571`), depois de `app_anonimizar_consentimentos_ia_nutri` | `worker` de um tenant; titular `bloqueado` não anonimizado, travado `FOR UPDATE` (senão 42501) | Anula só o `registrado_por` de origem `app` (a conta do paciente); o da nutricionista é autoria e o do link já é nulo (RN-438). Única escrita depois do INSERT (UPDATE revogado do app) |

`admin_tenant_metrics()` e `admin_metricas_sucesso()` foram refeitas por `CREATE OR REPLACE` (corpo da última definição da
`main`, `0059` e `0087`) só para trocar `<> 'cancelada'` por `NOT IN ('cancelada', 'solicitada')`: o pedido não conta nas
métricas do admin (R-410, RN-423; `0131:620-700`).

### 2.12.6 Locais iniciais e regras com local (bloco P23-BACKFILL)

`0131:549-619`, no molde da `0042` (`NO FORCE ROW LEVEL SECURITY` → dados → `FORCE`, sem auditoria: locais e regras não têm
`patient_id`). Idempotente (só tenant sem local e só regra com `local_id` nulo), para o teste rodar o bloco de novo. Por
tenant sem local: o "Consultório" (presencial, endereço do Perfil) quando há endereço, regra presencial ou `ambas`, ou
nenhuma regra online; a "Videoconferência" (online, sala = link padrão no formato do CHECK) quando há regra online ou
`ambas`, ou link padrão; o principal é o Consultório, se existir; `agendamento_online` = presencial ou com sala, sem olhar
`agendamento_publico_ativo` (AG-D40). Cada regra vai ao local ativo do tipo (o principal primeiro, depois o mais antigo); a
`ambas` vira presencial e ganha a cópia online (AG-D47). O consultório criado depois da migration recebe o mesmo pelo
código, `garantirLocaisIniciais` ([§5.11.1](05-agenda-portal-conteudo.md#5111-locais-de-atendimento-us-400-rn-400-a-rn-405)).

### 2.12.7 O status `solicitada` no código

`STATUS_ATIVOS` continua `agendada`/`confirmada` (`src/modules/agenda/consultas.ts:72`: o que o paciente e a nutricionista
podem alterar); `STATUS_OCUPA` (`src/modules/agenda/status.ts:16`) acrescenta `solicitada` onde o pedido ocupa ou conta
como futura (spec §4.3, tabela fechada). Onde cada um vale:

| Ponto | Regra | Fonte |
|---|---|---|
| Teto de 3 futuras (portal e página pública) | `STATUS_OCUPA`: o pedido conta | `agendamento-paciente.ts` (`agendarComoPaciente`), `agendamento-publico.ts` (`gravarPedido`) |
| "Próximas" do portal, seção "Consultas" da ficha, marcador de retorno | `STATUS_OCUPA` com `fim > agora` | `src/modules/portal/agenda.ts`, `src/modules/ficha/secoes/consultas.ts`, `src/modules/agenda/retorno.ts` |
| Exclusão LGPD | `cancelarFuturasPelaExclusao` cancela também o pedido (`STATUS_OCUPA`, `nutri`/`sistema` com o titular já bloqueado) | `src/modules/agenda/cancelamento.ts:131` |
| Presença | Recusada no pedido (`naoAlteravel`); `motivoParaNaoIniciarAtendimento` → `'pedido'` ("Aceite o pedido antes de registrar o atendimento.") | `src/modules/agenda/presenca.ts:48`, `:151-153`; `src/modules/pacientes/atendimentos.ts:24` |
| Indicadores e Início | Os três contadores com `status not in ('cancelada', 'solicitada')`; na agenda de hoje o pedido aparece com o selo e sai do número | `presenca.ts:97`; `src/modules/agenda/inicio.ts:53` |
| Notificações | Nada sai de consulta que ainda é pedido (`consulta_nao_aceita`); `pedido_nao_confirmado` só com a cancelada e antes do horário pedido (AG-D81: depois, `prazo_passado`) | `src/modules/notificacoes/enviar.ts:72-95` |
| Alterar, cancelar, remarcar, confirmar, mural e jornada | `STATUS_ATIVOS`: o pedido fica de fora | `consultas.ts`, `cancelamento.ts`, `acoes-link.ts`, `portal/mural.ts`, `portal/jornada.ts` |

**Guarda** `src/modules/agenda/status-guarda.test.ts` (R-400, I-03): conta, em `src/modules` e `src/app` (fora dos testes),
as comparações e filtros de status **de consulta** (`status === '<status>'`, `eq/ne/inArray/notInArray(appointments.status`
também por namespace e alias, SQL cru com `<> | != | = | not in | in` literal ou parametrizado, `.includes(…status)`) e exige
a contagem exata de cada arquivo em `EXCECOES` (`:43-73`, com o motivo; por arquivo, não por linha); arquivo novo com
comparação, ou comparação nova num listado, quebra o CI até alguém decidir pela §4.3. Mapa por status é sempre
`Record<StatusConsulta, …>` (padrão sem exceção). Os falsos positivos (status HTTP, de documento, de mensagem) entram com
o motivo.

### 2.12.8 Testes

- `src/modules/agenda/banco.test.ts:104` (T1a: RLS, CHECKs, FKs) e `:457` (T1b: gatilhos, com os ramos que liberam e os que
  recusam por papel).
- `src/db/migrate-owner.test.ts:658`: as funções `SECURITY DEFINER` e o gatilho da sala com dono `NOBYPASSRLS`, o contexto
  devolvido, os negativos entre tenants; o bloco P23-BACKFILL rodado duas vezes.
- `test/isolamento.test.ts`: as fábricas das duas tabelas (`:200`, `:203`) e as listas citadas na §2.12.3.
- `src/modules/agenda/aniversarios.test.ts`: o alvo e o predicado do `ON CONFLICT` (`ALVO_UM_POR_ANO`, `ONDE_UM_POR_ANO`,
  `src/modules/agenda/aniversarios.ts:71-72`) comparados com o `indexdef` de `notifications_aniversario_unique` em
  `pg_indexes`, com controle negativo (com outro alvo, o Postgres não acha o índice e recusa com 42P10).

### 2.12.9 Divergências do Plano 23

Os números 13 e 14 deste capítulo são do Plano 22 (na `main`); estes continuam a partir do 15.

| # | Spec diz | Código faz | Onde |
|---|---|---|---|
| 15 | RN-425: no aceite da pessoa nova, "trava do tenant → linha do pedido" | Também o paciente do e-mail (`FOR NO KEY UPDATE`) logo depois, antes do cadastro (AG-D65) | `aceitarPedidoPublico`, `src/modules/agenda/agendamento-publico.ts:494-505` |
| 16 | RN-427: o pedido vence em `inicio − antecedencia_min_h ≤ agora` | O módulo usa o `agora` do job; o gatilho confere o `pedido_vencido` pelo `now()` do banco. Com o relógio do app adiantado, o UPDATE recebe 42501, o erro vai ao log só com o código e o pedido vence na volta seguinte (nota da T6) | `0131:363-367`; `vencerSolicitacoes` |
| 17 | RN-432 e §9.8: "uma por paciente por ano" | O ano do índice é o de **UTC** (Minor #9 do `/code-review` do #59). Em Manaus e Rio Branco, a noite de 31/12 já é 01/01 em UTC; o código contorna gravando `agendada_para` sempre às 09:00 locais e limitando a nova tentativa ao último segundo do ano UTC ([§5.12.9](05-agenda-portal-conteudo.md#5129-envio-uma-por-ano-e-nova-tentativa-rn-431-rn-432)) | `0130:63`; `enviarMensagensDeAniversario`, `novaTentativa` |
| 18 | RN-432: aniversário só por e-mail; RN-428: "nada por WhatsApp" | O CHECK de `notifications` não liga tipo a canal: o banco aceita `aniversario` e `pedido_nao_confirmado` no canal `whatsapp`; só o código impede (`textoWhatsapp` devolve `null`, nenhum dos dois em `CONTA_COTA`). Minor da revisão final do PR 1, no backlog | `0130:70` |
| 19 | RN-425: `app_pedido_aguardar` "confere" o pedido | Não confere a chave, a página pública ligada nem o início no futuro: quem confere é `gravarPedido` (a chave relida sob a trava) e a escolha do horário. Minor da revisão final do PR 1 | `0131:157-225` |
| 20 | RN-422: na sessão do paciente, só as transições listadas | O ramo `paciente` do gatilho fixa o motivo fora do cancelamento, mas não `cancelado_por` nem `cancelada_em` sem mudança de status (Minor da revisão final do PR 1; o módulo nunca grava isso) | `0131:380-403` |
| 21 | — | O motivo da exceção de `metricas-sucesso.ts` em `status-guarda.test.ts:62` ainda cita "as funções SQL da 0127" (hoje `0131`). **Resolvida no fechamento (T12):** o motivo cita a `0131` | comentário |
| 22 | Spec do Plano 25 (`docs/superpowers/specs/2026-11-17-nutridebby-25-chat-recados-design.md` v0.4) RN-458 e RN-472: `aviso_email` e `aviso_nutri_em` em `chat_configuracoes` | Em `chat_avisos_nutri`, `staff_only` (CH-D70, já na §9.4 da spec); `chat_configuracoes` só tem `horario_ativo`. O plano ainda fala em "seis tabelas"; são sete | `src/db/schema/mensagens.ts` (`chatAvisosNutri`); `0133_rls_mensagens.sql` |
| 23 | Spec do Plano 25 v0.4, `paciente_com_conta` (CH-D47): nada do chat para a sessão de paciente sem conta (`semConta`) | A política `paciente_arquivos` de `stored_files` deixa a sessão sem conta ver os metadados técnicos dos arquivos do próprio paciente, inclusive `chat_anexo*` (tipo, caminho gerado, bytes, mime e datas); o nome original fica em `chat_mensagens.anexo_nome`, sob `paciente_com_conta`. Nenhum código lista `stored_files` nesse contexto; esconder exige migration e fica para a próxima que tocar `stored_files` (CH-D79, registrada na T8a; teste em `src/modules/mensagens/anexos.test.ts`) | `drizzle/0090_rls_documentos.sql:56` (`paciente_arquivos` refeita) |
| 12 | Spec do Financeiro (`docs/superpowers/specs/2026-11-16-nutridebby-20-financeiro-design.md`) RN-316 e plano, Tarefa 9: `anonimizarVencidos` chama `app_anonimizar_financeiro` para o paciente vencido | Só quando ele tem lançamento: a função confere o prazo pelo relógio do banco, e o `now` do job pode ser outro (decisão da execução; [§12.13](12-financeiro.md#1213-divergências-conhecidas), #1) | `src/modules/pacientes/lgpd.ts:579` (a conferência em `temLancamentos`, `src/modules/financeiro/titular.ts`) |
| 12 | Spec do Financeiro (`docs/superpowers/specs/2026-11-16-nutridebby-20-financeiro-design.md`) RN-316 e plano, Tarefa 9: `anonimizarVencidos` chama `app_anonimizar_financeiro` para o paciente vencido | Só quando ele tem lançamento: a função confere o prazo pelo relógio do banco, e o `now` do job pode ser outro (decisão da execução; [§12.13](12-financeiro.md#1213-divergências-conhecidas), #1) | `src/modules/pacientes/lgpd.ts:591` (a conferência em `temLancamentos`, `src/modules/financeiro/titular.ts`) |
| 13 | Spec do Plano 22 (`docs/superpowers/specs/2026-11-17-nutridebby-22-exames-prescricao-design.md`) §9.5a e RN-399: `exams`, `exam_versoes` e `exam_interpretacoes` "ficam como prontuário" na anonimização; §9.9 não cita função nova | Ficam, mas sem o texto livre: `app_anonimizar_exames_textos` (`SECURITY DEFINER`, só `worker` com o titular já anonimizado) anula a `justificativa` das versões e o `texto` das notas (`/code-review` do PR 1). Versão, valores e autoria continuam | `drizzle/0128_rls_exames_catalogo.sql:119-143`; `src/modules/pacientes/lgpd.ts:594` |
| 14 | Spec do Plano 22 §9.8: `ENTIDADE_ROTULO` ganha `exame_no_app_liberado` e `exame_no_app_retirado` | **Pendência do PR 3** (T6, "Mostrar no app"): hoje só `exames_versoes` e `exames_nota` (`src/modules/plataforma/audit.ts:85-86`); a coluna `exams.mostrar_no_app_em` e a política já existem, mas nenhuma tela as usa | `src/modules/plataforma/audit.ts:82-86` |
| 15 | Spec do Plano 27 (`docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md`) RN-530, RN-544, RN-548 e QP-D36: leituras auditadas das telas e o `recordAudit` da resposta (`questionario_resposta`, no link com ator nulo e IP) | **Pend. (em parte).** Questionário: **resolvido no PR 2** (as leituras da RN-530 e o `recordAudit` da resposta, [§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2)). Metas: **resolvido no PR 3** (RN-548: `metasDoPaciente`, `detalheDaMeta`, `metasDeHoje` e `minhasMetas`, [§4.2.15](04-modulos-clinicos.md#4215-metas-do-paciente-plano-27-pr-3)). Recordatório (RN-544): nenhum módulo ainda (PR 4) | `src/modules/questionarios/envios.ts` (`listarEnvios`, `abrirEnvio`), `paciente.ts` (`abrirParaResponder`, `suasRespostas`, `responderQuestionario`), `link.ts` (`abrirPeloLink`); `src/modules/plataforma/audit.ts:82-89`, `:138-142`, `:180-185` |
| 16 | Spec do Plano 27 §9.3 e QP-D38: `recordatorio_itens.food_id` → `foods (id)` `ON DELETE RESTRICT` (molde de `meal_items`) | **Pend.** A FK é simples, sem o tenant: o banco aceita no item um "Meu alimento" de outro consultório (a RLS de `foods` só filtra a leitura); a conferência da visibilidade do `food_id` fica no módulo do recordatório (T9a, PR 4) | `drizzle/0134_questionario_recordatorio_metas.sql:147` |
| 17 | Spec do Plano 27 RN-529 e RNF-522: o servidor valida as respostas e o tamanho (até 1.900.000 bytes) antes de gravar; o gatilho recusa com 42501, antes do CHECK, via inválida e respostas nulas (P27-01c) | **Resolvida no PR 2:** `responderQuestionario` limpa U+0000 e metades de par substituto, valida pelo snapshot (`validarRespostas`) e confere `LIMITE_BYTES_RESPOSTAS` (1.900.000 de `JSON.stringify`, com margem para o `respostas::text` do CHECK de 2.000.000) antes do `UPDATE`; a rota recusa o corpo acima do limite + 256 KiB com 413. O 23514 só sobra para quem escreve fora do módulo | `src/modules/questionarios/paciente.ts` (`responderQuestionario`), `constantes.ts:191`; `drizzle/0135_rls_questionario_recordatorio_metas.sql:225-227`; `0127:82` |
| 18 | Spec do Plano 27 §9.6: quatro funções de gatilho do 27 entram em `FUNCOES_COM_PAPEL` (Plano 26) | **Pend.** São sete as funções que olham o papel: também `app_recordatorio_itens_colunas_fixas`, `app_recordatorio_itens_sem_worker` (P27-01c) e `app_recordatorio_itens_titular_ativo` (P27-01f). `FUNCOES_COM_PAPEL` ainda não existe na `main` (Plano 26, PR 2): decide quem entrar depois | `drizzle/0135_rls_questionario_recordatorio_metas.sql:380-466` |
| 9 | `CLAUDE.md`, regras 2 e 8: cada plano com tabela nova anota ali as listas, os gatilhos e a auditoria (Planos 11 a 15) | **Resolvida (revisão final do Plano 17, 17/11/2026):** a anotação entrou no fim das regras 2 e 8 (`lembretes_rotina` (`PACIENTE_ESCREVE` `update`, entidade `lembretes`, gatilhos `lembretes_rotina_regras` e `lembretes_rotina_sem_apagar`), `lembretes_rotina_envios` (`STAFF_ONLY`, `AUDIT_EXCEPTIONS`, gatilho do worker, `PAPEL_DA_FABRICA`/`COM_MAE`/`IMUTAVEIS` no isolamento) e a exceção da sessão `nutri` em `patients_lembretes_do_paciente` (a limpeza na ida a `bloqueado`); detalhe na §2.5.11) | `drizzle/0119_rls_lembretes_rotina.sql`, `0120`; `src/db/rls-guard.ts:205`; `src/db/audit-guard.ts:19` |
| 10 | Spec dos lembretes (`docs/superpowers/specs/2026-11-13-nutridebby-lembretes-de-rotina-design.md`) §5.5: a configuração "é parte da conduta" e por isso é auditada | O comentário da `0119` repete isso (`:6`), mas `atenderPedidoExclusao` classifica a configuração como "ajuste do app, não prontuário" para fins de guarda (NORMAS-03) e a apaga na hora. Leitura coerente: auditada como escrita sobre o titular (regra 8), fora do prazo de guarda do prontuário ([§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17)) | `drizzle/0119_rls_lembretes_rotina.sql:6`; `src/modules/pacientes/lgpd.ts:189-198` |

Plano 21, PRs 1 e 2 (avaliação física; conferido no branch `plano-21-avaliacao-fisica` em `8622137`, 17/11/2026, contra a
spec `docs/superpowers/specs/2026-11-17-nutridebby-21-avaliacao-fisica-design.md`). A numeração continua depois da #11, do
Plano 18 (PR 2), que já está na `main` e entra neste capítulo no rebase.

| # | Spec diz | Código faz | Onde |
|---|---|---|---|
| 12 | Plano 21, "Global Constraints": migrations do PR 1 com o número que o `db:generate` der | Neste branch, `0124`/`0125`; a `main` já usa esses números para o `patient_cadastro` (Plano 18, PR #56). **Pendência**: o §5 de `docs/operacao/sessoes-paralelas.md` renumera antes do PR 1, refazendo à mão o UNIQUE antes das FKs e a política `paciente_arquivos` da `main` + os dois tipos novos; depois, trocar `0124`/`0125` neste manual (`grep -rn "012[45]" docs/manual-tecnico`) | §2.5.12; `drizzle/0124_avaliacao_fisica.sql`, `drizzle/0125_rls_avaliacao_fisica.sql` |
| 13 | AF-D57 / RN-342: a edição exige a versão gravada **na mesma transação** | O gatilho confere a versão máxima com `alterado_em >= transaction_timestamp()`: uma versão de outra transação, confirmada depois do início desta, também passa. Quem segura a edição concorrente é a trava `FOR UPDATE` da avaliação e a conferência do `updatedAt` em `editarAntropometria` (backlog T1a-01) | `drizzle/0125_rls_avaliacao_fisica.sql:108-116`; `src/modules/pacientes/antropometria.ts:612` |
| 14 | RN-342 e a revisão da T1a: o banco confere o titular bloqueado ou anonimizado na versão, na edição e nos arquivos | O INSERT de `anthropometry` (avaliação nova) não tem gatilho de titular: só o módulo recusa, por `carregarPacienteParaEscrita` (backlog da T1a) | `src/modules/pacientes/antropometria.ts:555` |


---

## 2.13 Site profissional e opiniões no banco (Plano 28, PR 2)

Spec `docs/superpowers/specs/2026-11-17-nutridebby-28-site-opinioes-painel-design.md` §9 (v0.3; decisões SP-D3, SP-D40 a SP-D51, SP-D57, SP-D64 a SP-D68, SP-D76). Migrations `0143_site_opinioes` (gerada) e `0144_rls_site_opinioes` (custom, colada de novo a cada regeneração; `sessoes-paralelas.md` §5). Só **expandem** o banco (RNF-566): a imagem anterior ao PR 2 continua de pé contra ele ([§6.8.1](06-worker-seguranca-operacao.md#681-roteiro-de-volta-atrás)). Código e telas em [§5.15](05-agenda-portal-conteudo.md#515-site-profissional-e-opiniões-dos-pacientes-plano-28-pr-2); runbook em `docs/operacao/site-opinioes.md`.

### 2.13.1 As duas tabelas e o `stored_files`

`src/db/schema/site.ts`.

- **`site_profissional`** (PK `tenant_id`, uma linha por consultório, criada no primeiro "Salvar" ou na primeira foto): `publicado_em` (nulo = não publicado), `indexavel`, `estilo` (`claro`, `verde`, `areia`), `foto_path` (FK para `stored_files.caminho`, `ON DELETE SET NULL`, `UNIQUE`), `chamada` (até 80), `apresentacao` (até 1.500), `areas_atuacao` e `formacao` (`text[]`, até 8 itens cada; o tamanho de cada item é do `siteSchema`), os seis links (`link_instagram` … `link_site`, CHECK `^https://\S+$` e até 200), `mostrar_email`, `mostrar_telefone`, `mostrar_whatsapp` (padrão desligados), `mostrar_locais` (padrão ligado), `opinioes_ativas`, `opinioes_no_site` e `opinioes_aviso_lido_em`. CHECKs: `site_profissional_foto_do_tenant` (`starts_with(foto_path, tenant_id || '/site_foto/')`, não `like`: o `_` seria curinga) e `site_profissional_opinioes_aviso_lido` (`opinioes_no_site` só com o aviso lido).
- **`opinioes`** (uma por paciente: `UNIQUE (tenant_id, patient_id)`, FK composta `opinioes_paciente_fk` para `patients (tenant_id, id)`): `nota` (1 a 5), `comentario` (até 600), `autorizou_publicar_em` e `autorizacao_versao` (os dois ou nenhum; a versão no formato `opiniao-publicar-{n}.{n}`, SP-D67), `mostrar_como` (`iniciais` ou `anonimo`, padrão `anonimo`), `nome_no_site` (até 40), `situacao` (`nova`, `publicada`, `nao_publicada`), `moderada_por`/`moderada_em`, `resposta` (até 600) com `respondida_por`/`respondida_em` (os três juntos ou nenhum), `versao` e as datas. `moderada_por` e `respondida_por` são a usuária da sessão **sem FK** para `user` (molde `criado_por` do Plano 20: a semente do E2E recria contas). CHECKs que repetem as regras: `opinioes_publicada_autorizada`, `opinioes_moderada_em_situacao` (`nova` é a única sem `moderada_em`) e `opinioes_moderada_por_com_data`. Índices `opinioes_situacao_idx (tenant_id, situacao, created_at desc)` (lista e contador) e `opinioes_criada_idx (tenant_id, created_at)` (as estatísticas de 24 meses).
- **`stored_files`**: o tipo `site_foto` entra em `stored_files_tipo_valido` e em `stored_files_dono` (arquivo do consultório, sem `patient_id`). Os dois CHECKs foram refeitos por `DROP`/`ADD`, sem `NOT VALID`/`VALIDATE` (SP-D64): o migrador do Drizzle roda as migrations pendentes numa transação só, e o `DROP CONSTRAINT` já pega `ACCESS EXCLUSIVE` até o commit.

### 2.13.2 RLS e listas das guardas

| Tabela | Aplicado em `0144` |
|---|---|
| `site_profissional` | `app_enable_tenant_rls`, `app_enable_staff_only` (o rascunho não é do paciente), `app_allow_publico('select')` + a RESTRICTIVE `site_so_publicado_ao_publico`. O nome fora do prefixo `publico` (SP-D50, molde AG-D64) é por causa de `findPublicoViolations`, que lê toda política `publico%` e, em tabela de `PUBLICO_LIBERADO`, aceita só `publico_sem_<comando>`. `FOR SELECT` basta: INSERT, UPDATE e DELETE do `publico` já caem em `publico_sem_*`, e o `SELECT … FOR UPDATE` também |
| `opinioes` | `app_enable_tenant_rls`, `app_enable_patient_rls` (o paciente vê a própria), `app_enable_audit('opinioes', 'opinioes')`, `app_allow_paciente_escrita('insert', 'update', 'delete')` e a RESTRICTIVE `paciente_opiniao_com_conta`. Fora de `staff_only` e de `PUBLICO_LIBERADO` |

Listas de `src/db/rls-guard.ts` que ganharam entrada: `STAFF_ONLY` (`site_profissional`), `PUBLICO_LIBERADO` (`site_profissional`, `select`), `PACIENTE_ESCREVE` (`opinioes`: `insert`, `update`, `delete`) e, pelo Plano 26 (já na `main`), `recepcao_negada` nas duas tabelas (nenhuma entra em `RECEPCAO_LIBERADO`) e as seis funções em `FUNCOES_COM_PAPEL` ([§2.7](#27-guardas-no-ci)):

| Função | Decisão | Motivo da lista |
|---|---|---|
| `app_opinioes_regras`, `app_opinioes_sem_apagar`, `app_opiniao_apagar_a_pedido` | `recusa` | `opinioes` é negada à recepção; o gatilho e a função a recusam com 42501 |
| `app_opinioes_config`, `app_opinioes_publicadas`, `app_opinioes_resumo` | `recusa` | Devolvem vazio ou falso fora de `paciente`/`publico` |

`app_opinioes_eventos` e `app_site_profissional_sem_apagar_com_foto` não olham o papel e ficam fora da lista. Em `test/isolamento.test.ts`: fábricas das duas tabelas (`site_profissional` com `publicado_em = now()`, para o teste do `publico` ter o que ler; `opinioes`), `opinioes` semeada pelo dono (`'dono'` em `PAPEL_DA_FABRICA`), em `SEM_DELETE`, fora de `COM_MAE` e em `RECUSA_DA_RECEPCAO_NO_GATILHO` ([§7.16](07-testes-qualidade-e-processo.md#716-testes-do-plano-28-site-opiniões-início-e-busca)).

### 2.13.3 Os gatilhos

- **`opinioes_regras`** (`BEFORE INSERT OR UPDATE`, `SECURITY INVOKER`, `search_path` fixo). Decide o papel **antes de ler qualquer outra tabela** (SP-D51): tenant de fora, `publico`, `conta` e paciente gravando para outro titular saem por `RETURN NEW` e a RLS recusa ("row-level security"); contexto vazio (migrations, semente de teste pelo dono) passa. **INSERT**: só o paciente com conta, com o pedido ligado (`app_opinioes_config().ativas`), titular `ativo` e não anonimizado, 18 anos ou mais no fuso do consultório com data de nascimento e atendimento (uma consulta `realizada` ou um atendimento registrado); a autorização só com `no_site`; o gatilho zera moderação e resposta, fixa `versao = 1` e as datas, grava "Paciente" em `nome_no_site` quando `anonimo` e **ignora** a `autorizou_publicar_em` que o cliente mande. **UPDATE do paciente**: lista branca de colunas (`nota`, `comentario`, `mostrar_como`, `nome_no_site`, `autorizacao_versao`, `autorizou_publicar_em`, `updated_at`), comparada por `to_jsonb(NEW) - lista` contra o `OLD`; só a `autorizacao_versao` decide (nula retira; diferente autoriza com a data do relógio; igual mantém a data); mudar nota, comentário ou nome sobe a `versao` e volta a `nova` (SP-D66); retirar leva a `nao_publicada`; reautorizar depois de `nao_publicada` volta a `nova` e anula a moderação (SP-D68). **UPDATE da nutricionista**: só `situacao` (`publicada` ou `nao_publicada`) e `resposta`, com usuária na sessão; publicar sem autorização, 42501. Qualquer outro papel (`worker`, `recepcao`), 42501. As recusas são do gatilho (42501) antes de qualquer CHECK ou NOT NULL, para o 23514/23502 não levar a linha, com o comentário, ao log do Postgres.
- **`opinioes_eventos`** (`AFTER INSERT OR UPDATE`): grava no `audit_log`, com `patient_id = NEW.patient_id` (SP-D63; sem ele a `patient_isolation` recusaria o evento do paciente e o da nutricionista sumiria do Histórico) e `clock_timestamp()`, os eventos `opiniao_autorizou` (`'{id}|{versão}'`), `opiniao_retirou`, `opiniao_publicou` (`'{id}|v{versão}'`) e `opiniao_nao_publicou` (só quando há `moderada_por`, ou seja, não na retirada pelo paciente). O `alterar` do gatilho de auditoria do mesmo UPDATE continua visível ao lado. Rótulos no Histórico em `rotuloDaAcao` (`src/modules/plataforma/audit.ts`): "Autorizou publicar", "Retirou a autorização", "Publicou no site", "Não publicou", entidade "Opiniões sobre o atendimento".
- **`opinioes_sem_apagar`** (`BEFORE DELETE`): passa o contexto vazio e a sessão `paciente` (a RLS limita à própria); a `nutri` só com o titular `bloqueado` (a exclusão atendida, na mesma transação) ou, a pedido do titular **sem acesso ao portal** (não `ativo`, anonimizado ou sem conta; SP-D40), só dentro de `app_opiniao_apagar_a_pedido`, que liga o marcador local `app.opiniao_a_pedido` com o id; o `worker` só com o titular bloqueado ou anonimizado; o resto, 42501.
- **`site_profissional_sem_apagar_com_foto`** (`BEFORE DELETE`, M4 da revisão da T4a): a linha com `foto_path` não se apaga (a foto ficaria órfã em `stored_files`, contada na cota). A foto sai antes por `removerFotoDoSite`; a FK `SET NULL` solta o ponteiro e só então a linha. A semente do E2E faz exatamente isso.

### 2.13.4 As funções

| Função | Tipo | Faz |
|---|---|---|
| `app_opinioes_config()` | `SECURITY DEFINER` (molde 0083: troca para `worker`, devolve `app.role` e `app.patient_id`) | Na sessão `paciente` com tenant, devolve `(ativas, no_site)` lendo só as duas chaves do consultório: `ativas` = pedido ligado; `no_site` = site publicado, com CRN e nome profissional, e "Mostrar opiniões no site". Falso e falso sem linha, com o consultório suspenso (SP-D76) e fora do papel. O gatilho `opinioes_regras` a chama no INSERT |
| `app_opinioes_publicadas(p_limite)` | `SECURITY DEFINER` | Só no `publico`: até `p_limite` (cortado a 1..20; nulo = 1) opiniões `publicada` e autorizadas de titular `ativo`, não anonimizado, com conta e 18 anos ou mais no fuso do consultório, com site publicado e "Mostrar opiniões no site", consultório `ativa` com CRN e nome profissional. Chaves fechadas: `nota`, `comentario`, `nome_no_site`, `mes` (primeiro dia do mês de `created_at` no fuso) e `resposta`; ordem `moderada_em desc, id`. O site mostra 6 (`OPINIOES_NO_SITE`) |
| `app_opinioes_resumo()` | `SECURITY DEFINER` | Sempre uma linha: a média (uma casa) e o total de **todas** as opiniões dos últimos 24 meses (publicadas ou não, autorizadas ou não: a média não conta só as boas; CDC, art. 37) dos mesmos titulares e das mesmas condições; `(null, null)` abaixo de 5 notas (o agregado menor identificaria alguém; LGPD, art. 12) e em toda recusa. O `pg` entrega `media` como texto |
| `app_opiniao_apagar_a_pedido(p_opiniao, p_canal)` | **`SECURITY INVOKER`** (desde a T4c) | Só a sessão `nutri` com usuária; o canal de uma lista fechada (`whatsapp`, `email`, `telefone`, `presencial`, `outro`; nunca texto livre, regra 3); titular ativo, não anonimizado e com conta → 42501 (ele apaga no app); trava paciente (`FOR SHARE`) e depois a opinião (`FOR UPDATE`), grava o evento `opiniao_apagada_a_pedido` (`'{id}|{canal}'`) e apaga com o marcador. Roda como a sessão da `nutri`, com a RLS e o gatilho dela; `search_path` fixo, `REVOKE ALL … FROM PUBLIC` e `EXECUTE` só para `nutri_app_role` |

As três `SECURITY DEFINER` são provadas com o dono `NOBYPASSRLS` em `src/db/migrate-owner.test.ts` (`describe('Plano 28: peças SECURITY DEFINER com dono NOBYPASSRLS')`, SP-D57; um teste confere que nenhuma outra função da custom é `SECURITY DEFINER`). A guarda `findPapelEmFuncoesViolations` pede decisão para toda função que **cita o papel**, não só para as `SECURITY DEFINER`: por isso `app_opiniao_apagar_a_pedido` continua em `FUNCOES_COM_PAPEL`.

### 2.13.5 LGPD no banco

A exclusão atendida apaga as opiniões do titular na mesma transação do bloqueio (a opinião não é prontuário: sem a guarda da Res. CFN 594/2017; SP-D39); `anonimizarVencidos` apaga o que sobrar depois do UPDATE que grava `anonimizado_em`; e a rede de segurança `apagarOpinioesDosBloqueadosEAnonimizados` (`src/modules/pacientes/lgpd.ts`, contexto `worker`, sem fila nova) roda dentro de `anonimizarVencidos`, no job `retencao-lgpd` das 04h BRT ([§6.2.3](06-worker-seguranca-operacao.md#623-filas)). O `dados.json` da exportação ganhou a chave `opinioes`, por inclusão explícita (sem quem moderou nem quem respondeu). Retenção além disso (opinião de titular arquivado ou sem conta): a v1 guarda a linha e a tira do site e da média; o prazo é pergunta ao advogado (pacote E-09, P-S2).

### 2.13.6 Divergências do Plano 28 no banco

| # | Fonte | O que diz | O que o código faz |
|---|---|---|---|
| 1 | Manual §5.15, como o PR 2 o deixou | `app_opiniao_apagar_a_pedido` entre as funções `SECURITY DEFINER` | `SECURITY INVOKER` desde a T4c (a versão `SECURITY DEFINER` furava a RLS no banco de teste com dono superusuário); continua em `FUNCOES_COM_PAPEL` porque cita o papel. Corrigido no §5.15 |
| 2 | Spec §9.6 | "não se aplica" para as funções dos gatilhos | No Plano 26, "não se aplica" é tabela negada **sem ramo próprio**; estas têm o ramo que recusa com 42501, então a decisão é `recusa` (molde `app_ia_nutri_revogar`) |
| 3 | Spec §9.2 (silente sobre a FK de autoria) | — | Sem FK para `user` (molde do Plano 20): a semente do E2E recria as contas |
| 4 | Spec (silente; decisão posterior) | — | O filtro de idade do site é provisório, por decisão da orquestradora de 24/11/2026 até o advogado (E-09, item 23; LGPD, art. 14): `data_nascimento` nula ou menor de 18 tira a opinião do site e da média pública sem apagá-la; a média do painel (RN-582) não usa o filtro |

## 2.x Leitura do relatório da balança pela IA (Plano 21B, PR 1: migrations `0158` e `0159`)

Nenhuma tabela nova (nada em `STAFF_ONLY`, `PUBLICO_LIBERADO`, `PACIENTE_ESCREVE` nem `AUDIT_EXCEPTIONS`). A migration gerada
`0158_leitura_bioimpedancia` (expand: colunas nulas, CHECKs que aceitam as linhas de hoje) e a custom `0159_rls_leitura_bioimpedancia`
(gatilhos, política e funções refeitas; cópia linha a linha da versão em vigor, só com o acréscimo marcado "21B").

- **`ia_tarefas`**: tipo `leitura_bioimpedancia` no CHECK `ia_tarefas_tipo_valido`; `laudo_path` (FK `ia_tarefas_laudo_fk` `NO ACTION`
  para `stored_files.caminho`, UNIQUE `ia_tarefas_laudo_unico`, índice único parcial `ia_tarefas_um_relatorio_pendente_idx`: um
  relatório pendente por paciente); CHECKs `_laudo_so_bia`, `_bia_com_laudo` (na fila, processando e pronta exigem o ponteiro) e
  `_aplicada_sem_laudo`. A tarefa é a **dona** do relatório pendente até a avaliação ser salva: o ponteiro passa para
  `anthropometry_files` na mesma transação, na ordem INSERT da avaliação → UPDATE da tarefa (`laudo_path := null`) → INSERT do laudo.
- **Gatilhos**: `ia_tarefas_laudo` (BEFORE INSERT OR UPDATE OF `laudo_path`: contexto vazio e `worker` com ponteiro → 42501; só
  `avaliacao_laudo` do mesmo tenant e paciente; nunca um caminho que já está em `anthropometry_files`), `app_ia_tarefas_imutavel`
  refeita (a tarefa só solta o relatório, nunca o troca) e `app_ia_tarefas_sem_apagar` refeita (DELETE de tarefa com relatório →
  42501 para todo papel: a anonimização da imagem anterior ao PR 2 desfaz-se e tenta no dia seguinte, e a rede diária apaga o que
  sobrar). `app_anthropometry_files_regras` refeita: o laudo do equipamento aceita `avaliacao_laudo` (e `avaliacao_anexo`, para a
  imagem anterior durante o deploy) e o caminho não pode ser de uma tarefa (exclusão mútua nos dois sentidos).
- **`anthropometry`**: origem por valor da IA (`bia_ia_tarefa_id`, `bia_ia_campos`, `bia_ia_conferido_por`, `bia_ia_conferido_em`;
  sem FK, a anonimização apaga a tarefa); CHECKs `anthropometry_bia_ia_junto`, `_campos` (a lista é `CAMPOS_LIDOS_PELA_IA`, 14 ids) e
  `_metodo`. Gatilho `anthropometry_origem_ia` (roda depois de `anthropometry_colunas_fixas`): INSERT só pela `nutri`, com tarefa
  `pronta` não vencida do mesmo paciente e o id com valor gravado; `conferido_por` e `conferido_em` da sessão e do relógio; UPDATE só
  encolhe, e o id cujo valor mudou sai sozinho (e toda a origem sai se o método deixa de ser bioimpedância). Três das quatro colunas
  entram em `COLUNAS_DA_VERSAO` (sem `conferido_por`).
- **`stored_files`**: tipo `avaliacao_laudo`; a política `paciente_arquivos` o esconde da sessão de paciente. **`ia_autorizacoes.usos`**
  aceita `leitura_bioimpedancia`.
- Divergência spec × código: a spec dá "trocar o método para dobras → a origem sai" por consequência dos valores; o gatilho faz isso
  de forma explícita (sem ela, `peso_kg` igual deixaria a origem de pé e o CHECK `_metodo` recusaria a linha).


## 2.y Fechamento da revisão do PR 1 do 21B (PR 2: migrations `0161` e `0162`)

- **`0161_fecha_revisao_leitura_bia` (gerada):** CHECK `ia_autorizacoes_bia_so_1_2` — o uso `leitura_bioimpedancia` só existe a partir da versão 1.2
  (0.1, 1.0 e 1.1 com ele → 23514). Valida a tabela inteira (nenhuma linha tem o uso novo hoje: a função é dormente).
- **`0162_rls_fecha_revisao_leitura_bia` (custom):** `app_anthropometry_origem_ia` refeita por cópia da 0159, acrescentando no INSERT com origem: o
  `resultado` da tarefa `pronta` (lida `FOR KEY SHARE`) tem de trazer, para cada id da lista, a linha `ok` com o mesmo valor gravado (ou o mesmo
  equipamento). Ids fora dos 14 ficam com o CHECK `anthropometry_bia_ia_campos`. O UPDATE não muda.

## 2.z Pesquisa de satisfação (NPS) (PD-135, migrations `0167` e `0168`)

Spec: `docs/superpowers/specs/2026-12-15-nutridebby-nps-design.md` (RN-NPS-01 a RN-NPS-14). Só expand. Números: a 0166 ficou
para o PR do WhatsApp em andamento; a orquestradora renumera no merge se preciso (o `idx` do journal é a posição, a `tag` é o
nome do arquivo).

- **`0167_nps_envios`** (gerada): a tabela `nps_envios`, a coluna `tenants.nps_ativado_em` (nula = desligada; sem default, só
  metadado no PG 16) e o CHECK `notifications_tipo_valido` refeito (DROP/ADD, aditivo: o tipo `nps_pesquisa` entra; nenhum sai; o ADD `NOT VALID` e depois `VALIDATE CONSTRAINT`, edição
  à mão da gerada).
- **`0168_rls_nps_envios`** (custom): `app_enable_tenant_rls`, `app_enable_patient_rls`, `app_enable_audit('nps_envios', 'nps')`,
  `app_allow_paciente_escrita('nps_envios', 'update')`, a RESTRICTIVE `paciente_nps_com_conta` (FOR ALL, USING e WITH CHECK:
  a sessão de paciente sem login não lê nem grava), `REVOKE DELETE, TRUNCATE` de `nutri_app_role`, a função
  `app_nps_envios_regras()` (`SECURITY INVOKER`, `search_path` fixo) e o gatilho `nps_envios_regras` (BEFORE INSERT OR UPDATE).
  Nenhuma função `SECURITY DEFINER` (nada a provar em `migrate-owner.test.ts`).

**Colunas** de `nps_envios`: `id`, `tenant_id`, `patient_id`, `appointment_id` (a consulta `realizada`; FK composta
`nps_envios_consulta_fk`), `status` (`enviada`, `respondida`, `dispensada`, `expirada`), `enviado_em`, `expira_em`, `nota`
(smallint 0–10), `motivo` (text, 1–500 caracteres), `respondido_em`, `dispensado_em`, `created_at`, `updated_at`. CHECKs
`nps_envios_status_valido`, `_prazo`, `_nota_faixa`, `_motivo_tamanho`, `_resposta_coerente` (respondida ⇔ nota e
`respondido_em`), `_motivo_so_respondida`, `_dispensa_coerente`. Índices: `nps_envios_uma_por_consulta` (único, parcial),
`nps_envios_uma_aberta` (único por paciente com `status = 'enviada'`), `nps_envios_paciente_idx` (tenant, paciente,
`enviado_em desc`), `nps_envios_abertas_idx` e `nps_envios_respondidas_idx`.

**Gatilho `nps_envios_regras`**, na ordem: UPDATE sem mudança passa; tenant ou titular de fora da sessão, `publico`, `conta`,
`recepcao` e o INSERT do paciente → `RETURN NEW` (a RLS recusa com "row-level security"); **INSERT** só `worker` e contexto
vazio, nascendo `enviada` sem resposta; no `worker`, a trava `pg_advisory_xact_lock(hashtext('nps_envios'),
hashtext(tenant_id || ':' || patient_id))` **antes** de ler, o titular `FOR KEY SHARE` (ativo, não anonimizado, com conta), o
consultório com `nps_ativado_em`, a consulta `realizada` do mesmo titular e nenhuma pesquisa com `enviado_em` nos 90 dias
anteriores (o EXISTS roda depois da trava: snapshot novo por comando na função VOLATILE), e `enviado_em`/`created_at`/
`updated_at` := `clock_timestamp()`, `expira_em` := +14 dias; **UPDATE** com colunas fixas (`id`, `tenant_id`, `patient_id`,
`appointment_id`, `enviado_em`, `expira_em`, `created_at`); o **paciente** só da `enviada`, antes de `expira_em`, titular ativo
(`FOR KEY SHARE`): `respondida` (lista branca `status`, `nota`, `motivo`, `respondido_em`, `updated_at`; nota 0–10 e motivo
1–500 conferidos com 42501 antes do CHECK; `respondido_em` do relógio) ou `dispensada` (`dispensado_em` do relógio); o
**`worker`**/contexto vazio: `enviada` → `expirada` (só o status) com o prazo vencido ou o titular fora, e `motivo` → nulo (só
ele) com o titular bloqueado ou anonimizado; a **nutricionista** só anula o motivo (só ele) com o titular já `bloqueado` (a
exclusão atendida, na mesma transação); o resto, 42501.

**Listas das guardas**: `PACIENTE_ESCREVE` (`nps_envios`: `update`) e `FUNCOES_COM_PAPEL` (`app_nps_envios_regras`: "não se
aplica"). Fora de `STAFF_ONLY`, `PUBLICO_LIBERADO` e `RECEPCAO_LIBERADO`. `TIPOS_FORA_DA_RECEPCAO` ganha `nps_pesquisa`. Em
`test/isolamento.test.ts`: fábrica (semeada pelo dono, `PAPEL_DA_FABRICA` `'dono'`), `SEM_DELETE`, `DELETE_REVOGADO`,
`SEM_DELETE_DO_PACIENTE`, `IMUTAVEIS`, `UPDATE_DO_PACIENTE` e o filtro de `SO_APAGA.patients`. Em
`src/modules/pacientes/colunas-decididas.test.ts`: o mapa `NPS_ENVIOS` (exportação, anonimização e IA de cada coluna).

## 2.aa Planos e Cobrança, Entrega 1 (migrations `0169` e `0170`)

Spec: `docs/superpowers/specs/2026-12-29-nutrideby-planos-e-cobranca-design.md` (§4 e §6); plano: `docs/superpowers/plans/2026-12-29-nutrideby-planos-entrega-1.md`. Só expand.

- **`0169_planos_assinatura`** (gerada): três colunas em `tenants` (`src/db/schema/platform.ts`): `plano` (text, nulo; CHECK `tenants_plano_valido`: `essencial`, `consultorio`, `completo`), `assinatura_estado` (text, `NOT NULL DEFAULT 'isenta'`; CHECK `tenants_assinatura_estado_valido`: `teste`, `ativa`, `em_atraso`, `so_exportar`, `encerrada`, `isenta`, `pausada`) e `assinatura_estado_em` (timestamptz, `NOT NULL DEFAULT now()`, a data da última troca de estado). Todo consultório existente nasce `isenta` (plano efetivo `completo`: nada muda em produção). Refaz os CHECKs de `admin_actions` (`admin_actions_acao_valida`, `admin_actions_alvo_coerente`) para aceitar a ação `definir_assinatura`, que exige `alvo_tenant_id` e nenhum alvo de usuário.
- **`0170_planos_gatilhos`** (custom): uma função e dois gatilhos, todos `SECURITY INVOKER` com `search_path` fixo (nenhuma `SECURITY DEFINER`).
  - **`app_plano_efetivo(estado, plano)`** (`IMMUTABLE`): `isenta` e `teste` → `completo`; `ativa` e `em_atraso` → o plano (nulo se não houver); `pausada` → o plano, ou `completo` sem plano; `so_exportar`, `encerrada` e qualquer outro → nulo (nada liberado). A cópia em TypeScript é `planoEfetivo` (`src/modules/planos/recursos.ts`); **as duas andam juntas**.
  - **`tenants_assinatura_da_admin`** (BEFORE UPDATE em `tenants`; função `app_tenants_assinatura_da_admin`): se o papel da sessão não é `''` (contexto vazio, a admin) nem `worker`, e `plano`, `assinatura_estado` ou `assinatura_estado_em` mudam, recusa com **42501**. UPDATE que não toca essas colunas passa; a `nutri` nunca muda o próprio plano. Na lista `app_*` de `src/db/rls-guard.ts`: decisão `recusa`.
  - **`patients_limite_do_plano`** (BEFORE INSERT OR UPDATE OF `status` em `patients`; função `app_patients_limite_do_plano`): quando a linha passa a `ativo` (INSERT, ou UPDATE de outro status para `ativo`: a reativação) e o plano efetivo do consultório é `essencial`, toma `pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext(tenant_id))`, conta os outros pacientes `ativo` do consultório e, se já são 30, recusa com **P0001** e a mensagem fixa `limite de pacientes ativos do plano` (`MENSAGEM_SEGURA`, `src/db/errors.ts`). A trava serializa dois cadastros simultâneos no 30º. Vale em todas as sessões que gravam paciente (`nutri`, `recepcao`, `worker` e `publico`, esta pelo cadastro da pessoa nova em `gravarPedido`); como `SECURITY INVOKER`, a contagem usa a RLS da sessão, e todas essas veem todos os ativos do consultório. O número 30 vive em `LIMITE_PACIENTES_ESSENCIAL` (`src/modules/planos/catalogo.ts`) e no corpo do gatilho: **mudou num, muda no outro**. Na lista `app_*` de `rls-guard.ts`: `sem mudança`.
- **Testes:** `src/db/planos-banco.test.ts` (tabela de `app_plano_efetivo`, 42501 por papel, limite de 30 com cadastro e reativação, corrida no 30º, inclusive pela sessão `publico`).
- **Quem grava:** só a admin, por `definirAssinatura` (`src/modules/plataforma/assinatura.ts`, contexto vazio, com linha em `admin_actions`); o `worker` poderá gravar na Entrega 3 (cobrança). Nenhuma tabela nova, então nada entra nas listas de RLS por tabela.

## 2.bb Biblioteca NutriDeby (migrations `0175`, `0176` e `0177`)

Schema: `src/db/schema/biblioteca-nutrideby.ts`. Só expand. As quatro tabelas não têm `tenant_id` e ficam fora da RLS.

| Tabela | Colunas principais | Restrições |
|---|---|---|
| `biblioteca_planos` | `codigo` (único), `tipo`, `titulo`, `descricao`, `objetivo`, `condicao`, `padrao`, `publico`, `energia_kcal`, `contem`, `orientacoes`, `fontes`, `versao`, `revisado_em`, `revisado_por`, `crn`, `hash`, `retirado_em` | CHECKs das listas fechadas, dos tamanhos e da energia |
| `biblioteca_refeicoes` | `plano_id` (CASCADE), `ordem`, `nome`, `horario`, `observacao` | Tamanhos |
| `biblioteca_itens` | `refeicao_id` (CASCADE), `ordem`, `food_id` (RESTRICT), `quantidade_g`, `medida`, `substitui_item_id` | FK do principal na mesma refeição |
| `biblioteca_usos` | `plano_id` (RESTRICT), `dia` (horário de Brasília), `acao` (`paciente`/`modelo`), `total` | PK (`plano_id`, `dia`, `acao`) |

- **Privilégios (`0176`):** o app só tem `SELECT` no conteúdo (`REVOKE INSERT, UPDATE, DELETE, TRUNCATE`); `biblioteca_usos`
  sem `DELETE` nem `TRUNCATE`, e o gatilho `biblioteca_usos_da_nutri` (função `app_biblioteca_usos_da_nutri`, em
  `FUNCOES_COM_PAPEL` como "recusa") só deixa a sessão `nutri` inserir ou somar (42501 nas outras).
- **Colunas novas em tabelas existentes:** `meal_plans.biblioteca_plano_id` e `biblioteca_versao` (`0175`) e
  `meal_plans.com_apoio_ia` e `refeicoes_modelo.com_apoio_ia` (`0177`, `boolean NOT NULL DEFAULT false`).
- **Coluna (`0179`):** `meal_plans.pdf_refazer` (`smallint`, nula ou 0 a 3; índice parcial `meal_plans_pdf_refazer_idx` onde
  > 0): o PDF a refazer com o selo de IA.
- **Dados (`0180`, custom):** marca os modelos e planos de paciente que já existiam e vieram de plano com selo ou de modelo da
  IA ([§10.13.4](10-ia.md#10134-selo-rn-117-a-d13-d16)). Um consultório por vez com `set_config` (molde da `0110`).
- **Carga 1 (`0181_seed_biblioteca`, custom, BB-14):** os 20 planos aprovados de `conteudo/biblioteca/planos`, gerados por
  `pnpm seed:biblioteca` (não editar à mão). Só escreve em `biblioteca_planos`, `biblioteca_refeicoes` e `biblioteca_itens`; é ela que
  faz `bibliotecaAberta()` virar verdadeiro. Repetida, deixa as mesmas linhas (`src/db/biblioteca-carga.test.ts`). Voltar atrás =
  migration que preenche `retirado_em`; nada é apagado. Teste que olha a biblioteca inteira usa banco próprio e `esvaziarBiblioteca`.
- **Testes:** `src/db/biblioteca-nutrideby.test.ts`.
