# Plano 29 — Google Agenda, tarefas e notas, formulários para imprimir e DB360 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a nutricionista anota o que precisa fazer (tarefas com prazo, ligadas ou não a um paciente, e notas gerais do consultório), imprime a anamnese, a folha de avaliação física e o questionário pré-consulta em branco, em PDF com a marca e a identificação dela, e vê as consultas e os bloqueios numa agenda própria no Google Agenda, em mão única e, por padrão, **sem o nome do paciente**. O DB360 não entra (TN-D32): o plano só registra a decisão.

**Architecture:** cinco tabelas novas, todas `staff_only` e negadas ao público e à recepção (Plano 26): `tarefas` (com `patient_id` anulável, auditada), `notas`, `formularios_impressao` (ponteiro do PDF, regra 9), `google_agenda_conexoes` (refresh token selado por tenant) e `google_agenda_eventos` (registro técnico escrito só pelo worker). Todos os gatilhos novos seguem a mesma ordem — linha de outro tenant e papel fora da equipe vão para a RLS; só depois as regras de `nutri` e de `worker` (TN-D39). O PDF é gerado no worker (`@react-pdf/renderer`), trocado por `salvarArquivo({ substitui })` e o anterior apagado depois do commit (TN-D40). O Google recebe cópia por uma **varredura por diferença** a cada 2 min no worker, com hash por evento e id determinístico, sem tocar nos caminhos que gravam a agenda (TN-D9), por `fetch` (sem `googleapis`), com o estado da conexão conferido sob trava a cada gravação (TN-D44).

**Tech Stack:** Node 24 · Next.js 16 (App Router; ler `node_modules/next/dist/docs/` antes de rotas, layouts, Server Actions, Route Handlers e cookies) · Drizzle · PostgreSQL 16 (RLS) · Better Auth · pg-boss · `@react-pdf/renderer` (já no projeto, só no worker) · Vitest + Testcontainers · Playwright.

**Spec:** `docs/superpowers/specs/2026-11-17-nutridebby-29-google-tarefas-formularios-design.md` **v0.3** (painel de revisão aplicado, §17; revisão do plano aplicada, §17.4; decisões TN-D1 a TN-D58, TN-D69 revista e TN-D71 a TN-D85, §14.1b). Backlog Paridade Dietbox, onda 4: PD-75, PD-124, PD-125 e PD-126. Plano conferido contra a `main` 07756c4 e contra os worktrees e branches dos Planos 19 a 28 em 17/11/2026 ("Conferência do plano contra o código" e "Coordenação", no fim). As decisões novas deste plano continuam a numeração: TN-D59 a TN-D68 e TN-D70 vão para a spec no fechamento (T12); TN-D69 (revista) e TN-D71 a TN-D85, da revisão do plano, já estão na spec v0.3 porque mudam regras.

## Ambiente da sessão

| Item | Valor |
|---|---|
| Worktree de código | Definido pela orquestradora: a sessão (A, B ou C) que fechar primeiro depois da onda em curso, preparada com `scripts/sessao-paralela.sh <a\|b\|c> plano-29-google-tarefas-formularios` (`sessoes-paralelas.md` §4). O worktree `../nutridebby-29`, onde a spec e este plano foram escritos, é só de documento e sai antes (`git worktree remove`, com OK do dono): o mesmo branch não fica em dois worktrees (TN-D59) |
| Branch | `plano-29-google-tarefas-formularios` (spec e plano; base `origin/main` 07756c4). Cada PR sai de um branch próprio criado a partir dele no momento do PR (`plano-29-pr1`, `-pr2`, `-pr3`, `-pr4`), como no Plano 23 |
| Porta e banco | Os da sessão escolhida (§3 de `sessoes-paralelas.md`: 3101/`nutri_dev_a`, 3102/`nutri_dev_b`, 3103/`nutri_dev_c`), banco recriado do zero na abertura (com OK do dono: é apagar, mesmo em dev). Nunca `pnpm dev` (fixa a 3100 do principal): `pnpm exec next dev -p <porta>` |
| Variáveis | Nenhuma `DATABASE_URL`, `DATABASE_URL_MIGRATOR`, `APP_URL`, `DATA_DIR` ou `GOOGLE_*` exportada no shell; conferir só os nomes: `env \| cut -d= -f1 \| grep -E '^(DATABASE_URL\|APP_URL\|DATA_DIR\|GOOGLE_)'`. As credenciais reais do Google **nunca** entram em dev nem em chat (P-T1 é do dono, no Easypanel) |
| Olhar o banco | `docker compose -f ../nutridebby/docker-compose.dev.yml exec db psql -U nutri_owner -d <banco da sessão>` (o MCP `postgres-dev` aponta para o banco do principal; **nunca** produção, regra 5) |
| E2E | `pnpm e2e:seed && pnpm build && APP_URL=http://localhost:<porta> pnpm test:e2e <spec>` (a `APP_URL` só nesse comando); parar o `pnpm worker` da sessão antes; **um E2E de cada vez entre as sessões** (Mailpit único). Bloco de IP: **`10.9.29.100`–`.149`** (`.31`, `.51` e `.61`–`.64` do bloco 10.9.29 já são do Plano 15; TN-D60): `.100`–`.119` tarefas e notas, `.120`–`.129` formulários, `.130`–`.149` Google |
| Vitest | `pnpm vitest run <arquivos>` sobe o próprio Postgres (Testcontainers); escalonar com as outras sessões |
| Google | Nenhum teste fala com o Google de verdade: `fetch` injetado nos testes de unidade e integração; servidor falso no E2E (`e2e/google-falso.ts`, `GOOGLE_BASE_TESTE`, TN-D54). Sem as credenciais do dono, o PR 3 vai a produção com "Indisponível" (RN-629) |

Proibido nesta sessão: tocar produção (nem leitura), `docker service update`, push, merge, editar outros worktrees, `nutri-backup.sh`, subagente consultando banco de produção, criar projeto ou credencial no Google Cloud (P-T1 é do dono).

## Global Constraints

- **Regras 1, 2, 3, 7, 8 e 9 do `CLAUDE.md`.** Toda consulta a tabela com `tenant_id` por `withTenant(ctx, fn)`; o admin nunca consulta; as funções do painel conferem `ctx.role === 'nutri'` e lançam `Error('<módulo>: só a sessão nutri')` **antes** de abrir a transação (RN-600); `ctx` com `actorUserId` e `ip`. O único leitor novo da tabela `user` é `src/modules/google-agenda/conexao.ts` (só `user.name`, tenant e `app_role = 'nutri'`, TN-D45), com a frase na regra 1 na T8.
- **Migrations:** uma gerada (`pnpm db:generate --name tarefas_google_formularios`, sem edição à mão) e uma custom (`pnpm drizzle-kit generate --custom --name rls_tarefas_google_formularios`), **só no PR 1**, com `DATABASE_URL_MIGRATOR` (regra 7). Número = o que o `db:generate` der em cima da `main` do momento; **nada reservado**. Antes de abrir o PR 1 (e de novo se outro PR com migration entrar antes — 19, 21, 22, 23, 25, 26, 27 ou 28), `docs/operacao/sessoes-paralelas.md` §5, passos 1 a 8: guardar a custom, rebase em `origin/main`, apagar as duas e voltar o journal ao da `main`, gerar de novo, recriar a custom colando o SQL guardado, **partir do CHECK `stored_files_tipo_valido` e `stored_files_dono` da `main` do momento** (21, 22 e 25 também acrescentam tipos; `formulario_pdf` entra no fim, na lista sem dono), conferir encadeamento (`idx`, `prevId`, `pnpm drizzle-kit check`, `grep -rn "<número antigo>" src test docs CLAUDE.md`), recriar o banco da sessão (com OK do dono) e rodar `pnpm vitest run src/db/rls-guard.test.ts src/db/audit-guard.test.ts test/isolamento.test.ts src/db/migrate.test.ts src/db/migrate-owner.test.ts src/modules/tarefas/banco.test.ts src/modules/formularios/banco.test.ts src/modules/google-agenda/banco.test.ts`.
- **Expansão, nunca contração:** só tabelas novas e dois CHECKs de `stored_files` refeitos com um tipo a mais; nenhuma coluna nova em `patients`, `appointments`, `tenants` ou `anamnesis_templates` (C-605). A imagem anterior roda sobre o banco do PR 1.
- **Ordem dos gatilhos (TN-D39, spec §9.1):** em todo gatilho novo, (1) `NEW.tenant_id IS DISTINCT FROM app_current_tenant()` (no DELETE, `OLD`) → `RETURN`; (2) papel fora de `nutri`/`worker` → `RETURN`; (3) só então as regras; (4) comparações com `IS DISTINCT FROM` e o UPDATE sem mudança passa. `ERRCODE = '42501'`; `SET search_path = public, pg_temp`; nomes com `public.`; condições com `coalesce(app_current_role(), '')`. Nenhuma tabela nova em `IMUTAVEIS` nem em `COM_MAE`: os negativos do isolamento recebem a mensagem da RLS da própria tabela.
- **Sem função `SECURITY DEFINER` neste plano** (TN-D41). O `worker` apaga tarefas pela RLS.
- **Datas** no fuso do consultório (`tenants.fuso`): "hoje" = `hojeNoFuso(tenant.fuso, agora)` (`src/modules/pacientes/datas.ts:23`); **não editar** `src/modules/agenda/fuso.ts` (C-610). Jobs agendados com `tz: 'America/Sao_Paulo'`, como todos os outros de `src/worker/index.ts` (TN-D68).
- **Privacidade (regra 3, RN-633, RNF-606):** título de tarefa, texto de nota, nome de paciente, e-mail Google, token, código de autorização, `state`, corpo de evento e corpo de resposta do Google nunca em log, Sentry ou mensagem de erro; o log leva só `tenantId`, contagens e códigos. Teste de log na varredura (T9) e no retorno do OAuth (T8).
- **Token (CS-602, RN-638):** `refresh_token_selado` só aparece em `src/modules/google-agenda/token.ts` e no schema (guarda de grep, T8); `lerConexao` e a rota de situação devolvem projeções sem ele (teste das chaves). Finalidade do selo `google-agenda-refresh:{tenantId}`; o cookie do estado com a finalidade `google-oauth-estado`.
- **Grafo de imports (RN-639, guarda em `src/modules/pacientes/exportacao.test.ts`):** `formulario-pdf.tsx`, `formulario-pdf-job.ts`, `sincronizar.ts` e `desconectar-job.ts` só importados por `src/worker/**`; `@react-pdf/renderer` nunca no grafo do Next. `src/modules/ia/**` e `src/modules/portal/**` não importam `@/modules/tarefas`, `@/modules/formularios` nem `@/modules/google-agenda` (RN-611, RN-637).
- **Não tocar nos caminhos que gravam a agenda** (C-603): `consultas.ts`, `agendamento-*.ts`, `cancelamento.ts`, `presenca.ts`, `acoes-link.ts`, `webhook.ts` e os do 23 e do 26. A varredura só lê `appointments` e `availability_blocks`.
- **Sem dependência nova** (RNF-604): a API do Google por `fetch`, tempo-limite de 15 s por chamada (`AbortSignal.timeout`).
- **Enfileirar na transação:** o tipo é `PgBoss` (não existe `Enfileirador` no código), com `boss.send(fila, dados, opções)` e `{ db: fromDrizzle(tx, sql) }`, molde `src/modules/pacientes/exportacao.ts:113-116`. Toda fila usada numa tarefa é declarada em `src/jobs/queues.ts` **na mesma tarefa**: `QueueName` é `keyof typeof QUEUES` (`queues.ts:97`), e o typecheck quebra sem ela; todo nome agendado também está em `QUEUES` (molde `expirar-plano-pdf`).
- **Funções do worker sem `tenantId` na assinatura** (`sincronizarTodos`, `expirarFormulariosPendentes`, `limparFormulariosOrfaos`) percorrem os tenants (`listarTenantsParaVarredura`) e abrem um `withTenant` `worker` por tenant: com FORCE RLS, uma consulta sem tenant devolve 0 linhas sem erro. Cada uma tem um teste com dois tenants.
- **Nenhuma chamada HTTP com transação aberta** (RN-616): ler no `tx`, fechar, chamar o Google, abrir outra transação curta para gravar. Vale também para a renovação do token (TN-D85).
- **Status das consultas (Plano 23, guarda R-400):** nada de `inArray(appointments.status`, `status === '`, `<> 'cancelada'` nem `Record<string` por status fora da tabela fechada da §4.3 da spec 23. Com o 23 na `main`, `sincronizar.ts` e `evento.ts` usam `src/modules/agenda/status.ts` e entram na tabela dele; o título por status é um `switch` exaustivo sobre o tipo (TN-D73).
- **Textos** em pt-BR, **exatos** da spec §6.2, em `MSG_TAREFAS`, `MSG_NOTAS` (`src/modules/tarefas/constantes.ts`), `MSG_FORMULARIOS` (`src/modules/formularios/constantes.ts`) e `MSG_GOOGLE` (`src/modules/google-agenda/constantes.ts`). Rótulo que um guia cita entre aspas precisa existir num `.tsx` ou num módulo da `TSX_FORA` de `src/modules/ajuda/conteudo.test.ts` — a tarefa que cria o guia acrescenta `src/modules/tarefas`, `src/modules/formularios` e `src/modules/google-agenda` à `TSX_FORA`.
- **Guia junto com a página** (`conteudo.test.ts`, "%s tem guia ou está em SEM_AJUDA"): a tarefa que cria um `page.tsx` cria ou amplia o guia dele na mesma tarefa. Guias novos ficam **antes** de `configuracoes` em `GUIAS` (`guiaDaRota` pega o primeiro que casa, e o `padrao` de `configuracoes` engole `/painel/configuracoes/*`). Cada guia existente sobe **uma vez por PR que muda a tela dele**, sobre a versão da `main` no rebase (TN-D63).
- **Axe junto com a página** (`src/app/painel/rotas-axe.test.ts`, "tem exatamente um caminho por page.tsx"): a tarefa que cria um `page.tsx` em `src/app/painel` acrescenta a rota em `ROTAS_DO_PAINEL` (`e2e/painel-rotas.ts`) e, com parâmetro, o campo em `IdsDoPainel` e a criação em `prepararTelasComId` (`e2e/painel.ts:73`).
- **Acessibilidade (RNF-605, TN-D51):** mensagem do `?ok=`/`?erro=` numa região `role="status"` com `tabIndex={-1}` que recebe o foco ao montar; botões repetidos com `aria-label` "{ação}: {título}"; erros e ajudas com `aria-describedby`; `min-h-11`; selos com texto, não só cor; `break-words` em todo texto livre.
- **Server Actions que mudam tarefa** chamam `revalidatePath('/painel', 'layout')` (contador do menu, RN-606).
- **Arquivos disputados** (`sessoes-paralelas.md` §6) — **só acrescentar**, no fim da lista, do objeto ou do bloco, no formato que a `main` tiver no rebase: `src/db/rls-guard.ts`, `test/isolamento.test.ts`, `CLAUDE.md`, `src/db/schema/index.ts`, `src/db/schema/platform.ts` (CHECKs de `stored_files`), `src/modules/plataforma/{armazenamento,audit}.ts`, `src/modules/pacientes/{lgpd,exportacao-job}.ts` (e testes), `src/modules/ficha/secoes/index.ts`, `src/modules/ficha/registro.test.ts` (`IMPORTS_PERMITIDOS`), `src/app/painel/{navegacao.ts,navegacao.test.ts,layout.tsx,cabecalho.tsx,menu-painel.tsx}`, `src/app/painel/configuracoes/page.tsx` (`CARTOES`), `src/jobs/queues.ts`, `src/worker/index.ts`, `src/email/{types.ts,templates.tsx}`, `src/env.ts`, `src/modules/ajuda/conteudo.ts` (e teste), `e2e/painel-rotas.ts`, `e2e/painel.ts`, `e2e/acessibilidade-painel.spec.ts`, `scripts/e2e-seed.ts`, `playwright.config.ts`, `docs/manual-tecnico/`, `.claude/agent-memory/**`, índice dos planos e backlog. Em `SO_APAGA.patients`, o filtro novo é uma linha `and not exists …` no fim da expressão.
- **`CLAUDE.md` no rebase:** cada regra é uma linha física. Ficar com a linha da `main` e reacrescentar só a frase "Plano 29" no fim das regras 1, 2, 8 e 9; conferir `grep -c "Plano 29" CLAUDE.md` antes e depois (não pode cair).
- **Recepção (Plano 26):** nada deste plano é liberado. Se o 26 já estiver na `main` no rebase: as tabelas nascem com `recepcao_negada` (vem de `app_enable_tenant_rls`), os cinco gatilhos entram em `FUNCOES_COM_PAPEL` com "não se aplica" (o passo 2 da ordem devolve `NEW` à `recepcao`), as rotas novas ficam fora de `ROTAS_DA_RECEPCAO`, `ITEM_TAREFAS` fora do menu dela e `contarTarefasDoDia` só chamada na sessão `nutri` (RN-600). Se não estiver, nada a fazer: o 26 lista as funções do 29 pela `pg_proc` no rebase dele.

## Review Focus

1. **Ordem dos gatilhos e isolamento** (TN-D39) — os cinco gatilhos com tenant → papel → regras; `NOT FOUND` do paciente recusando só no ramo `nutri` do próprio tenant; UPDATE sem mudança passando; `google_agenda_eventos` com `PAPEL_DA_FABRICA = 'worker'`; nenhuma tabela nova em `IMUTAVEIS`/`COM_MAE`. Provado por `test/isolamento.test.ts` sem mudar `violaRlsDe` e por testes próprios "a recusa traz 'row-level security'" (T1).
2. **Troca do PDF do formulário** (TN-D40) — `salvarArquivo({ substitui })`, `registrar` só com o ponteiro novo, `apagarArquivo` depois do commit com a conferência, rede de órfãos; teste com duas gerações seguidas que termina em menos de 5 s (sem o impasse) e deixa um arquivo só (T6).
3. **Concorrência da conexão Google** (TN-D44) — reconexão só de `reconectar`; retorno recusando `desconectando`; desconexão com `DELETE … WHERE estado = 'desconectando' AND calendario_id = <lido>` sob `FOR UPDATE`; varredura com `FOR SHARE` e conferência de estado e agenda; `reconectar` só a partir de `ativa`; evento de outra agenda tratado como ausente. Testes de intercalação com duas conexões ao banco (T8, T9, T10).
4. **OAuth e segredo** — `state` de 32 bytes, PKCE S256, cookie `__Host-` selado e amarrado a tenant e usuária, 10 min, apagado no retorno; refresh token só em `token.ts`; access token só em memória; nada de token, código ou e-mail em log (T8).
5. **O que sai para o Google** (CS-600, RN-614, RN-615) — chaves fechadas de `montarEvento` com e sem o Plano 23; nunca `link_sala`/`link_online`, contato, motivo, valor, observação; nome só com a opção ligada, titular ativo ou arquivado, nunca no `solicitada` nem no bloqueio; `exportar` por envio com nome (T9).
6. **LGPD das tarefas** — exportação do titular, guarda no bloqueio, DELETE na anonimização pelo `worker`, rede para os anonimizados, `auditRead` só na tela da tarefa com paciente, `alterar` no titular antigo (T2, T5).
7. **Interface** — menu por `href` com e sem os itens dos Planos 20 e 26, contador fresco, foco na mensagem, polling com teto e texto de demora, estados do Google no axe (T3, T4, T7, T8, T10).

## Ordem de entrega

| PR | Tarefas | Quando | Por quê |
|---|---|---|---|
| **PR 1 — banco, Tarefas e Notas** | T1 (T1a, T1b), T2, T3, T4, T5 (T5a, T5b) | Entra na fila de migrations (uma por vez), depois de todo PR com migration que já estiver nela. O código não depende de nenhum PR aberto | TN-D1: todo o banco do plano (cinco tabelas, gatilhos, guardas) e a parte que não depende de terceiros. Revisão `revisor-rls` na T1 |
| **PR 2 — Formulários para imprimir** | T6, T7 | Depois do merge do PR 1 | Sem migration: só o trem de CI |
| **PR 3 — Google Agenda** | T8 (T8a, T8b), T9, T10 (T10a, T10b) | Depois do merge do PR 1 (independe do PR 2) | Sem migration. Vai a produção com "Indisponível" até o dono fazer a P-T1 (TN-D15); runbook `docs/operacao/google-agenda.md` com o passo a passo da P-T1 (TN-D67) |
| **PR 4 — Fase B** | T11 | **Portão:** o Plano 27 na `main` (a `finalidade` de `anamnesis_templates` e a função de modelos de questionário usáveis) | Só código: o CHECK e a FK do tipo `questionario` já vêm no PR 1 (TN-D49). Se o 27 atrasar, o PR 4 espera sem travar o fechamento (T12 registra) |
| — | T12 | Depois do último PR (ou do PR 3, com o PR 4 pendente registrado) | Manuais, ajuda, backlog, spec |

O fechamento de cada PR (axe das rotas novas, `ROTAS_DO_PAINEL`, manual técnico do que mudou, guia da tela nova) é o passo final da última tarefa do PR; a T12 só fecha o plano. **Divisão (TN-D81, molde TN-D62):** T1, T5, T8 e T10 têm duas subtarefas cada, com o próprio ciclo TDD, commit e revisão.

**Branch do PR 2 e do PR 3 depois do merge do PR 1.** O §5 regenera as migrations no branch do PR 1; o `plano-29-google-tarefas-formularios` continua com os commits velhos da T1. Depois do merge do PR 1:

```bash
git fetch origin
git rebase --onto origin/main <último commit da T5b> plano-29-google-tarefas-formularios   # descarta T1–T5, já na main
git diff origin/main -- drizzle/                                                          # tem de sair vazio
```

Depois, recriar o banco da sessão do zero (§5, passo 7, **com OK do dono**).

Merge sempre com OK do dono (merge = deploy; a migration do PR 1 roda no boot); nunca das 03h às 07h30 BRT; **sem snapshot da Hostinger** (congela a VPS): migration só aditiva e o backup restic diário. A descrição de cada PR leva a seção "Volta atrás": PR 1 — a imagem anterior roda sobre o banco novo (tabelas novas sem uso); PR 2 — os PDFs gerados ficam em `/data` até a limpeza; PR 3 — antes de voltar a imagem, desconectar pela tela (senão a agenda do Google fica sem atualização: o texto do runbook diz isso).

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/db/schema/tarefas.ts`, `src/db/schema/formularios.ts`, `src/db/schema/google-agenda.ts` (novos) | `tarefas`, `notas`; `formulariosImpressao`; `googleAgendaConexoes`, `googleAgendaEventos`. Uma linha de `export *` cada no fim de `src/db/schema/index.ts` (TN-D61) |
| `src/db/schema/platform.ts` (modificar) | `formulario_pdf` em `stored_files_tipo_valido` e na lista sem dono de `stored_files_dono` |
| `drizzle/<NNNN>_tarefas_google_formularios.sql` (gerada) + `drizzle/<NNNN+1>_rls_tarefas_google_formularios.sql` (custom) | Tabelas, FKs, CHECKs, índices; RLS, `staff_only`, auditoria, gatilhos, `REVOKE TRUNCATE` |
| `src/modules/tarefas/{constantes,tarefas,notas,titular}.ts` (novos) | Textos e limites; tarefas; notas; exportação e rede da anonimização |
| `src/modules/ficha/secoes/tarefas.ts` (novo) | Seção "Tarefas" do Início e a entrada do Adicionar |
| `src/modules/formularios/{constantes,formularios,folha-avaliacao}.ts` (novos) | Textos e tipos; pedidos e leitura; a folha a partir das constantes |
| `src/modules/formularios/{formulario-pdf.tsx,formulario-pdf-job.ts}` (novos, só worker) | Renderizador; geração, expiração e limpeza |
| `src/modules/google-agenda/{constantes,oauth,token,conexao,evento,api}.ts` (novos) | Textos e limites; OAuth com PKCE e cookie selado; o único leitor do token; a conexão; o corpo do evento; a API por `fetch` |
| `src/modules/google-agenda/{sincronizar,desconectar-job}.ts` (novos, só worker) | Varredura por diferença; desconexão |
| Telas novas | `src/app/painel/tarefas/{page.tsx,actions.ts,abas.tsx,paginacao.tsx,tarefa-form.tsx,nova/page.tsx,[id]/page.tsx}`, `src/app/painel/tarefas/notas/{page.tsx,actions.ts,nota-form.tsx,nova/page.tsx,[id]/page.tsx}`, `src/app/painel/configuracoes/formularios/{page.tsx,actions.ts,atualizar-formulario.tsx}`, `src/app/painel/configuracoes/google-agenda/{page.tsx,actions.ts,nome-form.tsx,atualizar-conexao.tsx}` |
| Rotas novas | `src/app/api/painel/formularios/[id]/route.ts` (situação), `src/app/api/painel/formularios/[id]/pdf/route.ts` (302 para `signFileUrl`), `src/app/api/painel/google-agenda/{conectar,retorno,situacao}/route.ts` (todas GET) |
| Mudam | `src/app/painel/{navegacao.ts,navegacao.test.ts,layout.tsx,cabecalho.tsx,menu-painel.tsx}`, `src/app/painel/configuracoes/page.tsx`, `src/app/painel/anamnese/modelos/[modeloId]/page.tsx`, `src/modules/ficha/secoes/index.ts`, `src/modules/ficha/registro.test.ts`, `src/modules/plataforma/{armazenamento,audit}.ts`, `src/modules/pacientes/{lgpd,exportacao-job}.ts`, `src/modules/agenda/aviso-nutri.ts` (só a docstring), `src/email/{types.ts,templates.tsx}`, `src/env.ts`, `src/jobs/queues.ts`, `src/worker/index.ts`, `src/modules/ajuda/conteudo.ts`, `src/db/rls-guard.ts`, `test/isolamento.test.ts`, `src/modules/pacientes/exportacao.test.ts`, `CLAUDE.md`, `e2e/{painel-rotas.ts,painel.ts,acessibilidade-painel.spec.ts}`, `scripts/e2e-seed.ts`, `playwright.config.ts`, `.dockerignore` (só se `src/` importar arquivo novo de `e2e/`), `.env.example`, `src/modules/ficha/tipos.ts` e o componente do Adicionar (só sem o 20 "ficha" na `main`, TN-D74), `src/modules/busca/telas.ts` (só com o 28 na `main`, TN-D75), `test/carga/seed.ts` e `docs/operacao/carga.md` (RNF-603) |
| Testes novos | `src/modules/tarefas/{banco,tarefas,notas,titular,guardas}.test.ts`, `src/modules/ficha/secoes/tarefas.test.ts`, `src/modules/formularios/{banco,formularios,folha-avaliacao,formulario-pdf,formulario-pdf-job}.test.ts`, `src/modules/google-agenda/{banco,oauth,token,conexao,evento,api,sincronizar,desconectar-job,guardas}.test.ts`, testes de página e de rota ao lado de cada arquivo, `e2e/{tarefas,formularios,google-agenda}.spec.ts`, `e2e/google-falso.ts` |
| Documentos | `docs/operacao/google-agenda.md` (runbook: P-T1 passo a passo, volta atrás, "Indisponível"), manual técnico caps. 02, 03, 05, 06, 07 e 08 e README; tabela "Textos de interface" de `docs/superpowers/specs/2026-09-27-nutridebby-mvp-historias.md`; `.sessoes/plano29-propostas-manual-usuario-e-ajuda.md` (fora do repositório) |

---

### Task 1: Banco — schema, migrations, RLS, gatilhos, guardas (PR 1)

> **Divisão (TN-D62):** um PR, duas subtarefas com o próprio ciclo TDD, commit (`P29-01a`, `-01b`) e revisão do `revisor-rls`. A custom é uma só; a T1b acrescenta os gatilhos no fim dela. **T1a** — schema, gerada, RLS (`tenant_rls`, `patient_rls`, `staff_only`, auditoria), `REVOKE`, CHECKs, listas das guardas, isolamento, `CLAUDE.md` (regras 2 e 8). **T1b** — os cinco gatilhos e os testes de gatilho.

**Files:**
- Create: `src/db/schema/tarefas.ts`, `src/db/schema/formularios.ts`, `src/db/schema/google-agenda.ts`; Modify: `src/db/schema/index.ts` (três `export *` no fim), `src/db/schema/platform.ts` (os dois CHECKs de `stored_files` com `formulario_pdf` no fim)
- Create: `drizzle/<NNNN>_tarefas_google_formularios.sql` (`pnpm db:generate --name tarefas_google_formularios`), `drizzle/<NNNN+1>_rls_tarefas_google_formularios.sql` (`pnpm drizzle-kit generate --custom --name rls_tarefas_google_formularios`). Se o drizzle-kit não gerar `NULLS NOT DISTINCT`, o índice único de `formularios_impressao` vai para a custom
- Modify: `src/db/rls-guard.ts` — `STAFF_ONLY` + as cinco, com os motivos da spec §9.1–§9.5
- Modify: `test/isolamento.test.ts` — `FABRICAS` (as cinco, textos da spec §9), `PAPEL_DA_FABRICA` (`google_agenda_eventos: 'worker'`, com o comentário "gatilho google_agenda_eventos_do_worker: só o worker grava; sem mãe, a ordem tenant → papel do gatilho deixa os negativos com a mensagem da RLS (TN-D39)"), `SEM_DELETE` (`google_agenda_conexoes`, `google_agenda_eventos`), nada em `SO_APAGA` (a sessão `nutri` apaga as tarefas e `naOrdemDeExclusao` as apaga antes de `patients`). **Nada** em `IMUTAVEIS`, `COM_MAE` ou `ULTIMAS`
- Modify: `CLAUDE.md` — frases "Plano 29" no fim das regras 2 e 8 (texto da spec §9.7; a da regra 1 entra na T8 e a da regra 9 na T6)
- Create: `src/modules/tarefas/banco.test.ts`, `src/modules/formularios/banco.test.ts`, `src/modules/google-agenda/banco.test.ts`

**Interfaces** (schema, fonte única para as outras tarefas):
```ts
// tarefas.ts
export const tarefas = pgTable('tarefas', { id, tenantId, patientId /* null */, titulo, detalhes /* null */, prazo /* date null */, concluidaEm, concluidaPor, criadaPor, createdAt, updatedAt }, …);
export const notas = pgTable('notas', { id, tenantId, titulo, texto, fixada, criadaPor, atualizadaPor, createdAt, updatedAt }, …);
export type TarefaRow = typeof tarefas.$inferSelect; export type NotaRow = typeof notas.$inferSelect;
// formularios.ts
export const TIPOS_DE_FORMULARIO = ['anamnese', 'avaliacao_fisica', 'questionario'] as const;
export const STATUS_DO_FORMULARIO = ['pendente', 'pronto', 'falhou', 'sem_cota'] as const;
export const formulariosImpressao = pgTable('formularios_impressao', { id, tenantId, tipo, modeloId, chave, status, pdfPath, pedidoEm, geradoEm, pedidoPor, createdAt, updatedAt }, …);
// google-agenda.ts
export const ESTADOS_DA_CONEXAO = ['ativa', 'reconectar', 'desconectando'] as const;
export const MOTIVOS_DA_CONEXAO = ['token_revogado', 'agenda_apagada'] as const;
export const googleAgendaConexoes = pgTable('google_agenda_conexoes', { id, tenantId /* unique */, conectadoPor, conectadoEm, googleEmail, refreshTokenSelado, calendarioId, enviarNome, enviarNomeAlteradoEm, enviarNomeAlteradoPor, estado, motivo, ultimoEnvioEm, ultimaFalhaEm, falhandoDesde, avisoReconectarEm, createdAt, updatedAt }, …);
export const ORIGENS_DO_EVENTO = ['consulta', 'bloqueio'] as const;
export const googleAgendaEventos = pgTable('google_agenda_eventos', { id, tenantId, origem, origemId /* sem FK */, calendarioId, googleEventId, conteudoHash /* null = intenção, TN-D71 */, comNome, enviadoEm }, …);
```
- `criada_por`, `concluida_por`, `atualizada_por`, `pedido_por`, `conectado_por`, `enviar_nome_alterado_por`: `uuid` **sem FK** para `user` (molde do Plano 20: a semente recria as contas; as fábricas usam `coalesce(app_current_user(), gen_random_uuid())`).
- FKs compostas: `tarefas (tenant_id, patient_id)` → `patients (tenant_id, id)` `NO ACTION`; `formularios_impressao (tenant_id, modelo_id)` → `anamnesis_templates (tenant_id, id)` `NO ACTION`; `formularios_impressao.pdf_path` → `stored_files (caminho)` `NO ACTION`.
- CHECKs (nomes estáveis, para o módulo traduzir): `tarefas_titulo` (1–200), `tarefas_detalhes` (≤ 2000), `tarefas_conclusao` (`(concluida_em is null) = (concluida_por is null)`), `notas_titulo` (1–120), `notas_texto` (1–10000), `formularios_impressao_tipo`, `formularios_impressao_status`, `formularios_impressao_modelo` (`(tipo = 'avaliacao_fisica') = (modelo_id is null)`), `formularios_impressao_pdf` (`pdf_path like tenant_id::text || '/formulario_pdf/%'` e `status = 'pronto'` ⇒ `pdf_path is not null`), `google_agenda_conexoes_estado`, `google_agenda_conexoes_motivo` (só com `reconectar`), `google_agenda_conexoes_selado` (`~ '^v1\.'`), `google_agenda_conexoes_email` (≤ 320), `google_agenda_conexoes_calendario` (≤ 300), `google_agenda_eventos_origem`.
- Índices da spec §9: `tarefas (tenant_id, prazo) where concluida_em is null`, `(tenant_id, concluida_em desc) where concluida_em is not null`, `(tenant_id, patient_id) where patient_id is not null`; `notas (tenant_id, fixada desc, updated_at desc)`; `formularios_impressao (tenant_id, tipo, modelo_id) NULLS NOT DISTINCT` único; `google_agenda_conexoes (tenant_id)` único; `google_agenda_eventos (tenant_id, origem, origem_id)` único e `(tenant_id, calendario_id)`.
- Custom, nesta ordem: `app_enable_tenant_rls` das cinco; `app_enable_patient_rls('tarefas')`; `app_enable_staff_only` das cinco; `app_enable_audit('tarefas', 'tarefas')`; `REVOKE TRUNCATE ON <cinco> FROM nutri_app_role`; (T1b) as funções e os gatilhos `tarefas_regras` (BEFORE INSERT OR UPDATE OR DELETE, TN-D72), `notas_regras` (BEFORE INSERT OR UPDATE), `formularios_impressao_regras` (BEFORE INSERT OR UPDATE), `google_agenda_conexoes_regras` (BEFORE INSERT OR UPDATE OR DELETE), `google_agenda_eventos_do_worker` (BEFORE INSERT OR UPDATE OR DELETE), cada um no esqueleto:

```sql
-- Plano 29 (TN-D39): tenant → papel → regras. O BEFORE roda antes do WITH CHECK da RLS; um 42501 próprio aqui quebraria
-- violaRlsDe (test/isolamento.test.ts). Comparações com IS DISTINCT FROM: o UPDATE sem mudança passa em qualquer papel.
CREATE OR REPLACE FUNCTION app_<tabela>_regras() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  linha record := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  IF linha.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN linha; END IF;   -- (1) a RLS recusa
  IF r NOT IN ('nutri', 'worker') THEN RETURN linha; END IF;                              -- (2) paciente, publico, conta, recepcao: a RLS recusa
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;  -- (4)
  -- (3) regras de nutri e de worker da spec §9.1–§9.5
  …
END $$;
```

- [ ] **Step 1: Testes que falham** (sessões por `withTenant`; helpers de `test/sessao.ts`, `test/pacientes.ts`, `test/portal.ts`):
  - `src/modules/tarefas/banco.test.ts` (T1a): `tarefas` e `notas` — `nutri` cria e lê; paciente (com conta, inclusive o titular da tarefa) e `publico` não leem nenhuma linha (`staff_only`, `publico_negado`); linha sem paciente invisível a toda sessão de paciente (PM-T3); CHECKs de tamanho → 23514; FK do paciente de outro tenant → 23503; escrita com paciente vira `audit_log` (entidade `tarefas`, com o `patient_id`); escrita sem paciente vira `audit_log` com `patient_id` nulo; `notas` sem gatilho de auditoria; `TRUNCATE` → 42501 de permissão.
  - (T1b) `tarefas_regras`: `criada_por` = a usuária da sessão mesmo se o INSERT mandar outro; `criada_por` não muda no UPDATE; concluir grava `concluida_em` = `clock_timestamp()` (o valor mandado é ignorado) e `concluida_por` = a usuária; reabrir anula os dois; mudar outra coluna de tarefa concluída mantém `concluida_em`; paciente bloqueado, anonimizado ou inexistente **no próprio tenant** → 42501 do gatilho ("Escolha um paciente ativo." no módulo); tirar o paciente passa; `worker` INSERT/UPDATE → 42501; `worker` DELETE passa, também de titular bloqueado e anonimizado; **`nutri` UPDATE (concluir, mudar o título, tirar o paciente) e DELETE de tarefa de titular bloqueado ou anonimizado → 42501** (TN-D72); **nutri de B inserindo com o tenant e o paciente de A → 42501 com "row-level security"** (passo 1); **paciente P2 inserindo tarefa de P1 → "row-level security"** (passo 2); UPDATE `set tenant_id = tenant_id` passa no `nutri` e no `worker`.
  - `notas_regras`: autoria pela sessão no INSERT; `atualizada_por` muda no UPDATE com mudança; UPDATE sem mudança passa; `worker` → 42501; negativos de outro tenant e de paciente → "row-level security".
  - `src/modules/formularios/banco.test.ts`: `nutri` grava só `pendente` com `pedido_por` = a própria usuária e `pedido_em` do gatilho (o valor mandado é trocado por `clock_timestamp()`); `nutri` gravando `pdf_path`, `pronto`, `falhou` ou `sem_cota` → 42501; mudar `tipo`, `modelo_id` ou `tenant_id` → 42501 (ou a RLS, no `tenant_id` para outro tenant); `worker` leva a `pronto` com `pdf_path` de `stored_files` do tenant; CHECK do caminho com outro tenant → 23514; `pronto` sem `pdf_path` → 23514; anamnese sem `modelo_id` → 23514; avaliação física com `modelo_id` → 23514; segunda linha da avaliação física no tenant → 23505 (`NULLS NOT DISTINCT`); `questionario` com `modelo_id` de `anamnesis_templates` passa; apagar `stored_files` apontado → 23503 (`NO ACTION`); `stored_files` aceita `formulario_pdf` sem `patient_id` e recusa com `patient_id` (CHECK `stored_files_dono`); negativos de outro tenant e de paciente → "row-level security".
  - `src/modules/google-agenda/banco.test.ts`: `nutri` INSERT `ativa` com `conectado_por` = a própria usuária passa, com outro → 42501; INSERT com `enviar_nome = true` grava `false`; reconexão com outro `google_email` grava `enviar_nome = false` e renova `conectado_em`, com o mesmo e-mail mantém `enviar_nome`; `nutri` liga `enviar_nome` (o gatilho grava `enviar_nome_alterado_por/_em`); `nutri` leva `ativa` → `desconectando` e `reconectar` → `desconectando`; `nutri` faz a reconexão só de `reconectar` (de `desconectando` e de `ativa` → 42501); `nutri` DELETE → 42501; `worker` leva `ativa` → `reconectar` com `motivo`, e `reconectar` → `ativa` → 42501; `worker` DELETE com `desconectando` passa, com `ativa` → 42501; `motivo` sem `reconectar` → 23514; selo sem `v1.` → 23514; segunda conexão no tenant → 23505. `google_agenda_eventos`: `worker` grava (também com `conteudo_hash` nulo) e apaga; `nutri` lê e INSERT/UPDATE com mudança/DELETE → 42501; `nutri` UPDATE sem mudança passa; negativos de outro tenant (nutri de B) e de paciente → "row-level security".
  - `test/isolamento.test.ts` inteiro verde **sem mudar `violaRlsDe`, `negado` nem o corpo dos testes**.
- [ ] **Step 2:** `pnpm vitest run src/modules/tarefas/banco.test.ts src/modules/formularios/banco.test.ts src/modules/google-agenda/banco.test.ts test/isolamento.test.ts` → FAIL (tabelas não existem).
- [ ] **Step 3:** schema, `pnpm db:generate --name tarefas_google_formularios`, custom, `pnpm db:migrate` (com o `DATABASE_URL_MIGRATOR` do `.env.local`); listas das guardas; `CLAUDE.md`.
- [ ] **Step 4:** `pnpm vitest run src/modules/tarefas/banco.test.ts src/modules/formularios/banco.test.ts src/modules/google-agenda/banco.test.ts src/db/migrate.test.ts src/db/migrate-owner.test.ts src/db/rls-guard.test.ts src/db/audit-guard.test.ts test/isolamento.test.ts` → PASS; `pnpm typecheck && pnpm lint`; `pnpm e2e:seed` duas vezes seguidas sem erro. Depois da T1b, que acrescenta os gatilhos à custom já aplicada na T1a, **recriar o banco da sessão (com OK do dono)** e rodar `pnpm db:migrate` de novo antes do seed e do E2E: o `db:migrate` não reaplica uma migration já registrada, e o banco ficaria sem os gatilhos.
- [ ] **Step 5:** commits `feat(banco): tarefas, notas, formulários e Google Agenda no banco (P29-01a|b)`.

**Revisores:** `revisor-rls` (obrigatório, cada subtarefa: ordem dos gatilhos, `staff_only`, `patient_rls` com nulo, auditoria, CHECKs de `stored_files`, isolamento).

**Pronto quando:** testes verdes; `isolamento.test.ts` sem mudança fora das listas; `pnpm e2e:seed` repetível; revisão sem Critical/Important.

---

### Task 2: Tarefas — módulo (PR 1)

**Files:**
- Create: `src/modules/tarefas/constantes.ts` (`MSG_TAREFAS`, `MSG_NOTAS`, limites), `src/modules/tarefas/tarefas.ts`
- Test: `src/modules/tarefas/tarefas.test.ts`, `src/modules/tarefas/guardas.test.ts`

**Interfaces:**
```ts
export const TITULO_MAX = 200, DETALHES_MAX = 2000, NOTA_TITULO_MAX = 120, NOTA_TEXTO_MAX = 10_000, POR_PAGINA = 50, NOTAS_FIXADAS_MAX = 10;
export type FiltroDeTarefas = 'abertas' | 'hoje' | 'atrasadas' | 'concluidas';
export type SituacaoDaTarefa = 'atrasada' | 'hoje' | 'aberta' | 'concluida';
export type TarefaNaLista = { id: string; titulo: string; prazo: string | null; situacao: SituacaoDaTarefa; concluidaEm: string | null; paciente: { id: string; nome: string } | null };
export type TarefaNaTela = TarefaNaLista & { detalhes: string | null; criadaEm: string };
export class TarefaError extends Error { constructor(readonly erros: Partial<Record<'titulo' | 'detalhes' | 'prazo' | 'paciente' | 'geral', string>>) }
export async function listarTarefas(ctx: TenantContext, o: { filtro: FiltroDeTarefas; pacienteId?: string; pagina: number }, deps?: { db?: Db; agora?: Date }): Promise<{ itens: TarefaNaLista[]; total: number; pagina: number; totalPaginas: number; paciente: { id: string; nome: string } | null }>;
export async function contarTarefasDoDia(ctx: TenantContext, deps?): Promise<number>;            // RN-606
export async function tarefasDoInicio(ctx: TenantContext, deps?): Promise<{ atrasadas: number; hoje: number; itens: { id: string; titulo: string; prazo: string | null; situacao: SituacaoDaTarefa; paciente?: string }[] }>; // RN-609, contrato do Plano 28
export async function tarefasDoInicioNaTransacao(tx: Tx, fuso: string, agora: Date): Promise<Awaited<ReturnType<typeof tarefasDoInicio>>>; // RN-585 do 28: sobre o tx do lerInicio; a versão (ctx) abre o withTenant e chama esta (TN-D75)
export async function abrirTarefa(ctx: TenantContext, id: string, deps?): Promise<TarefaNaTela | null>; // auditRead com paciente (TN-D42)
export async function criarTarefa(ctx: TenantContext, input: Record<string, unknown>, deps?): Promise<{ id: string }>;
export async function atualizarTarefa(ctx: TenantContext, id: string, input: Record<string, unknown>, deps?): Promise<void>; // recordAudit do titular antigo (RN-604)
export async function concluirTarefa / reabrirTarefa / excluirTarefa(ctx: TenantContext, id: string, deps?): Promise<void>;
export async function tarefasDoPaciente(tx: Tx, patientId: string, fuso: string): Promise<{ total: number; ultimos: { id: string; data: string; situacao: string }[] }>; // seção da ficha (T5)
```
- Visibilidade (RN-604) num fragmento só, `tarefaVisivel` (`patient_id is null or exists (paciente do tenant com status <> 'bloqueado' and anonimizado_em is null)`), usado por lista, contador, `tarefasDoInicio`, `abrirTarefa`, a seção **e as escritas**: `atualizarTarefa`, `concluirTarefa`, `reabrirTarefa` e `excluirTarefa` leem a linha `FOR UPDATE` com `tarefaVisivel` e lançam `TarefaError({ geral: MSG_TAREFAS.naoEncontrada })` se ela não aparecer (molde `carregarPacienteParaEscrita`; TN-D72). O gatilho da T1b é a segunda barreira.
- Validação com Zod e as mensagens de `MSG_TAREFAS`; espaços normalizados no título; prazo `AAAA-MM-DD` entre `ano − 5` e `ano + 5` de `hojeNoFuso`; o 42501 do gatilho no paciente vira `pacienteInvalido`; 23514 dos CHECKs vira a mensagem do campo (defesa: o Zod já recusa).
- `abrirTarefa`: tarefa invisível → `null` (a tela mostra `naoEncontrada`); com paciente, `auditRead(tx, { entidade: 'tarefas', entidadeId: id, patientId })` na mesma transação.
- `atualizarTarefa`: lê a linha `FOR UPDATE`; se `patient_id` muda e o antigo não é nulo, `recordAudit(tx, { acao: 'alterar', entidade: 'tarefas', entidadeId: id, patientId: antigo })`.

- [ ] **Step 1: Testes que falham** (`tarefas.test.ts`):
  - criar sem título → `semTitulo`; 201 caracteres → `tituloLongo`; detalhes 2001 → `detalhesLongos`; prazo `2040-01-01` com hoje em 2026 → "Informe uma data entre 2021 e 2031."; paciente bloqueado → `pacienteInvalido`; paciente de outro tenant → `pacienteInvalido` (o gatilho não acha); sessão de paciente e de `recepcao` simulada (`role: 'paciente'`) → erro do assert **antes** da transação.
  - filtros com o relógio injetado e `tenants.fuso = 'America/Sao_Paulo'`, servidor em UTC, às 23h30 BRT (já é o dia seguinte em UTC): "Para hoje", "Atrasadas", "Abertas" (ordem prazo asc, sem prazo no fim), "Concluídas" (`concluida_em` desc); paginação de 50 (51 tarefas → 2 páginas); filtro por paciente com o nome; `pacienteId` de outro tenant ou bloqueado → lista sem filtro e `paciente: null`.
  - `contarTarefasDoDia` = atrasadas + hoje, sem as concluídas, sem as de titular bloqueado ou anonimizado, com as sem paciente.
  - `tarefasDoInicio`: até 5 itens, contagens separadas, mesma visibilidade.
  - `abrirTarefa` com paciente grava um `audit_log` `visualizar` (entidade `tarefas`); sem paciente, nenhum; tarefa de titular bloqueado → `null`.
  - trocar o paciente de A para B: o `audit_log` tem o `alterar` do gatilho com B e o `recordAudit` com A; tirar o paciente: o `alterar` com A.
  - concluir duas vezes não muda a data da primeira; reabrir anula; excluir apaga e audita com o paciente.
  - tarefa de titular bloqueado: `excluirTarefa`, `concluirTarefa`, `reabrirTarefa` e `atualizarTarefa` (inclusive tirando o paciente) → "não encontrada" e a linha intacta (TN-D72).
  - título com espaços repetidos e nas pontas gravado normalizado (RN-601).
  - `tarefasDoInicioNaTransacao` dentro de um `withTenant` do chamador devolve o mesmo que `tarefasDoInicio`.
  - teste de log: nenhuma chamada a `logger.*` leva o título nem os detalhes (espião no logger).
  - `guardas.test.ts`: nenhum arquivo de `src/modules/ia/**` e `src/modules/portal/**` importa `@/modules/tarefas` (RN-611); controle positivo (a guarda acha um import plantado num texto de teste).
- [ ] **Step 2:** `pnpm vitest run src/modules/tarefas/tarefas.test.ts src/modules/tarefas/guardas.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(tarefas): módulo de tarefas (P29-02)`.

**Revisores:** `revisor-rls` (visibilidade, `auditRead`, `recordAudit` do titular antigo, assert de papel).

**Pronto quando:** testes verdes; revisão sem Critical/Important.

---

### Task 3: Tarefas — telas, menu, contador e guia (PR 1)

**Files:**
- Create: `src/app/painel/tarefas/{page.tsx,actions.ts,abas.tsx,paginacao.tsx,tarefa-form.tsx}`, `src/app/painel/tarefas/nova/page.tsx`, `src/app/painel/tarefas/[id]/page.tsx`, componente de mensagem com foco (`src/components/mensagem-com-foco.tsx`; antes de criar, conferir se `FocoNaAncora` ou o padrão de `gerando-modelos.tsx` já resolvem, e reaproveitar)
- Modify: `src/app/painel/navegacao.ts` (`ITEM_TAREFAS`; `itensDoMenu` por `href`, TN-D55) e `navegacao.test.ts`; `src/app/painel/layout.tsx`, `cabecalho.tsx`, `menu-painel.tsx` (prop `tarefas`); `src/modules/ajuda/conteudo.ts` (guia novo `tarefas` antes de `configuracoes`, `padrao: /^\/painel\/tarefas(\/.*)?$/`; `boas-vindas` + 1 com o passo do menu citando "Tarefas", sem passo novo — `e2e/manual.spec.ts` conta 6 cliques em "Próximo") e `conteudo.test.ts` (`TSX_FORA` + `src/modules/tarefas`); `e2e/painel-rotas.ts` (3 rotas; `IdsDoPainel` + `tarefa`), `e2e/painel.ts` (`prepararTelasComId` cria uma tarefa com paciente pela UI)
- Test: `src/app/painel/tarefas/page.test.ts`, `src/app/painel/tarefas/[id]/page.test.ts`, `src/app/painel/tarefas/actions.test.ts`, `src/app/painel/navegacao.test.ts`, `src/app/painel/cabecalho.test.ts`, `src/app/painel/layout.test.ts` (novo ou caso novo)

**Interfaces:**
```ts
// navegacao.ts
export const ITEM_TAREFAS = { href: '/painel/tarefas', rotulo: 'Tarefas' } as const;
export function itensDoMenu(o: { exames: boolean; duvidas?: boolean; tarefas?: boolean }): { href: string; rotulo: string }[];
// âncoras por href: Tarefas depois de '/painel/agenda'; Exames depois de '/painel/diarios'; Dúvidas antes de '/painel/conteudos'
// itemAtual: [...ITENS_DO_MENU, ITEM_EXAMES, ITEM_DUVIDAS, ITEM_TAREFAS]
```
- O layout passa `tarefas={{ mostrar: true, pendentes }}` com `pendentes = completo && ctx.role === 'nutri' ? await contarTarefasDoDia(ctx) : 0`, e `itensDoMenu({ …, tarefas: true })`; o rebase sobre o Plano 26 troca `true` pelo papel.
- Actions: `criar`, `salvar`, `concluir`, `reabrir`, `excluir` — `requireNutri`, módulo, `revalidatePath('/painel', 'layout')`, `redirect` com `?ok=`; erro de validação devolve o estado do formulário (`useActionState`) com o foco no primeiro erro. "Concluir"/"Reabrir" da lista redirecionam à lista com o mesmo filtro e página.
- Página `[id]`: `abrirTarefa`; `null` → `naoEncontrada` com o link (sem `notFound()`).

- [ ] **Step 1: Testes que falham:**
  - `navegacao.test.ts`: sete itens com Tarefas (Início, Pacientes, Agenda, Tarefas, Diários, Conteúdos, Configurações); com exames, "Exames recebidos" logo depois de "Diários" **com e sem** Tarefas; com dúvidas, antes de "Conteúdos"; com uma lista que tenha "Financeiro" entre "Conteúdos" e "Configurações" (simulada), a ordem continua certa; `itemAtual('/painel/tarefas/notas/{id}')` = `/painel/tarefas`; `rotuloDoItem('Tarefas', 2)` = "Tarefas (2)". Os testes antigos "seis itens" e os de ordem passam a sete, com a mudança justificada no comentário.
  - `cabecalho.test.ts`: o menu mostra "Tarefas (2)" com a prop; sem a prop, "Tarefas".
  - `page.test.ts`: abas com `aria-current`; filtros com `aria-current`; `ordemAbertas` só em "Abertas"; vazio por filtro (os quatro textos); selo "Atrasada" em texto; `aria-label` "Concluir: {título}"; paginação com "Anterior"/"Próxima" ausentes nas pontas e `aria-current` na página; `Paciente: {nome} · Limpar` só com paciente válido; região de mensagem com `tabIndex=-1` e o texto do `?ok=`.
  - `[id]/page.test.ts`: ajudas `ajudaTitulo` e `ajudaDetalhes` ligadas por `aria-describedby`; `<select>` com todos os ativos e arquivados (sem teto) e sem os bloqueados; `?paciente=` inválido sem seleção; tarefa invisível → "Tarefa não encontrada." e "Voltar para Tarefas".
  - `actions.test.ts`: cada ação chama `revalidatePath('/painel', 'layout')`; sessão sem papel `nutri` não chega ao módulo; erro inesperado de gravação → `MSG_TAREFAS.erroGeral`.
  - `layout.test.ts`: sem DPA aceito, ou com papel diferente de `nutri`, o layout não chama `contarTarefasDoDia` (espião) e renderiza (RN-600, RN-606). Com o 26 na `main`: a recepção abrindo `/painel/tarefas` e `/painel/tarefas/notas` cai em "Sem permissão" (US-613; as telas de formulários e do Google entram no mesmo teste na T7 e na T8b).
- [ ] **Step 2:** `pnpm vitest run src/app/painel/navegacao.test.ts src/app/painel/cabecalho.test.ts src/app/painel/layout.test.ts src/app/painel/tarefas` → FAIL.
- [ ] **Step 3:** implementar; ler `node_modules/next/dist/docs/` (Server Actions, `searchParams` como `Promise`, `revalidatePath`).
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/app/painel/rotas-axe.test.ts src/app/formularios-post.test.ts src/modules/ajuda/conteudo.test.ts` → PASS.
- [ ] **Step 5:** commit `feat(tarefas): telas, menu e contador (P29-03)`.

**Revisores:** `revisor-interface` (menu, abas, filtros, foco na mensagem, nomes acessíveis, 360 px, os dois temas).

**Pronto quando:** testes verdes; revisão sem Critical/Important.

---

### Task 4: Notas (PR 1)

**Files:**
- Create: `src/modules/tarefas/notas.ts`, `src/app/painel/tarefas/notas/{page.tsx,actions.ts,nota-form.tsx}`, `src/app/painel/tarefas/notas/nova/page.tsx`, `src/app/painel/tarefas/notas/[id]/page.tsx`
- Modify: `src/modules/ajuda/conteudo.ts` (passo "Notas" no guia `tarefas`, criado na T3 — mesma versão, ainda não na `main`), `e2e/painel-rotas.ts` (3 rotas; `IdsDoPainel` + `nota`), `e2e/painel.ts`
- Test: `src/modules/tarefas/notas.test.ts`, `src/app/painel/tarefas/notas/page.test.ts`, `src/app/painel/tarefas/notas/[id]/page.test.ts`

**Interfaces:**
```ts
export type NotaNaLista = { id: string; titulo: string; previa: string; fixada: boolean; atualizadaEm: string };
export class NotaError extends Error { constructor(readonly erros: Partial<Record<'titulo' | 'texto' | 'fixar', string>>) }
export async function listarNotas(ctx: TenantContext, deps?): Promise<NotaNaLista[]>;     // fixadas, depois updated_at desc
export async function abrirNota(ctx: TenantContext, id: string, deps?): Promise<(NotaNaLista & { texto: string }) | null>;
export async function criarNota / atualizarNota(ctx, …): Promise<{ id: string } | void>;
export async function fixarNota(ctx: TenantContext, id: string, fixar: boolean, deps?): Promise<void>;  // trava pg_advisory_xact_lock(hashtext('notas-fixadas'), hashtext(tenantId)); 11ª → NotaError({ fixar })
export async function excluirNota(ctx: TenantContext, id: string, deps?): Promise<void>;
```
- "Fixar no topo"/"Desafixar" só no cartão da lista (TN-D58), cada um num formulário POST com `aria-label` "{ação}: {título}"; com 10 fixadas, a lista volta com `?erro=fixadas&nota={id}` e o texto aparece junto do cartão, ligado ao botão por `aria-describedby`.
- Aviso das notas numa caixa neutra (`rounded-2xl border border-borda bg-linha p-3 text-texto`) no topo da lista e do formulário (TN-D57).

- [ ] **Step 1: Testes que falham:**
  - `notas.test.ts`: limites e mensagens; ordem; 11ª fixada → `fixar`; duas fixações concorrentes com 9 fixadas terminam com 10 (uma recusa); `atualizada_por` = a usuária; nenhum log com título ou texto; sessão sem `nutri` → erro antes da transação.
  - `page.test.ts`: `line-clamp-3 break-words` na prévia; selo "Fixada"; `aria-label` dos botões; texto das fixadas visível junto do cartão; vazio "Nenhuma nota ainda." com "Nova nota"; `?ok=` com os cinco textos; aviso fora do componente `Aviso`.
  - `[id]/page.test.ts`: sem "Fixar" na página; aviso no topo do formulário; ajudas com os limites; texto completo com `whitespace-pre-wrap break-words`.
- [ ] **Step 2:** `pnpm vitest run src/modules/tarefas/notas.test.ts src/app/painel/tarefas/notas` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/app/painel/rotas-axe.test.ts src/modules/ajuda/conteudo.test.ts`.
- [ ] **Step 5:** commit `feat(tarefas): notas do consultório (P29-04)`.

**Revisores:** `revisor-interface` (cartões, fixar, aviso neutro, foco, 360 px).

**Pronto quando:** testes verdes; revisão sem Critical/Important.

---

### Task 5: Ficha, cópia do titular e anonimização (T5a); E2E, carga e fechamento do PR 1 (T5b) (PR 1)

> **Divisão (TN-D81):** **T5a** — seção da ficha, Adicionar (com o `hrefDoPaciente`), `titular.ts`, exportação, anonimização e rede (commit `P29-05a`; revisores `revisor-rls`, `normas-cfn-lgpd`, `revisor-interface`). **T5b** — `e2e/tarefas.spec.ts`, estados do axe, pilha de carga (RNF-603), catálogo da busca do 28 (se na `main`), manual técnico e guia do PR 1, "Volta atrás" (commit `P29-05b`; revisores `guardiao-manual`, `revisor-interface`).

**Files:**
- Create: `src/modules/ficha/secoes/tarefas.ts`, `src/modules/tarefas/titular.ts`
- Modify: `src/modules/ficha/secoes/index.ts` (uma linha no fim), `src/modules/ficha/registro.test.ts` (`@/modules/tarefas/constantes` e `@/modules/tarefas/tarefas` — só `tarefasDoPaciente`, que não audita — no fim de `IMPORTS_PERMITIDOS`, com o motivo; o teste do Adicionar com "Tarefa" no grupo `outros`), `src/modules/pacientes/exportacao-job.ts` (seção `tarefas`, escopos titular e equipe), `src/modules/pacientes/lgpd.ts` (`tx.delete(tarefas)` em `anonimizarVencidos`, no bloco das outras limpezas, e a rede `apagarTarefasDosAnonimizados` no começo de `anonimizarVencidos`, molde `apagarCadastrosDosAnonimizados` em `lgpd.ts:647`; TN-D64), `src/modules/plataforma/audit.ts` (`ENTIDADE_ROTULO.tarefas` = "Tarefas"), `src/modules/ajuda/conteudo.ts` (`inicio-paciente` + 1: seção "Tarefas" e o item "Tarefa" do Adicionar), `e2e/acessibilidade-painel.spec.ts` (estados: tarefa com erro de formulário; nota com 10 fixadas), (T5b) `docs/manual-tecnico/{02-banco-de-dados,05-agenda-portal-conteudo,07-testes-qualidade-e-processo}.md` e o `README.md` (o que o PR 1 entrega e as divergências spec × código dele), pelo `guardiao-manual`; (T5b) `test/carga/seed.ts` (2.000 tarefas e 50 notas por consultório sintético; nunca importado pelo app nem pelo Vitest) e `docs/operacao/carga.md` (medida da lista e do contador, RNF-603, R-610); (T5b, só com o 28 na `main`) `src/modules/busca/telas.ts` (Tarefas e Notas, papel `nutri`, TN-D75); (T5a, só sem o 20 "ficha" na `main`) `src/modules/ficha/tipos.ts` e o componente do Adicionar (`hrefDoPaciente`, TN-D74)
- Create: `e2e/tarefas.spec.ts` (IPs `10.9.29.100`–`.119`)
- Test: `src/modules/ficha/secoes/tarefas.test.ts`, `src/modules/tarefas/titular.test.ts`, `src/modules/pacientes/exportacao-job.test.ts` (caso novo), `src/modules/pacientes/lgpd.test.ts` (casos novos)

**Interfaces:**
```ts
// ficha/secoes/tarefas.ts
export const secaoTarefas: SecaoDaFicha = {
  id: 'tarefas', titulo: MSG_TAREFAS.titulo, aba: '', verTodos: (id) => `/painel/tarefas?paciente=${id}`,
  disponivel: () => true,
  resumo: async (tx, patientId, fuso) => { /* tarefasDoPaciente → itens { rotulo: MSG_TAREFAS.rotuloSecao, data, situacao, href: `/painel/tarefas/${id}` } */ },
  adicionar: [{ grupo: 'outros', rotulo: MSG_TAREFAS.adicionar, destino: { hrefDoPaciente: (id) => `/painel/tarefas/nova?paciente=${id}` } }], // TN-D74
};
// titular.ts
export async function tarefasParaExportacao(tx: Tx, patientId: string): Promise<{ titulo: string; detalhes: string | null; prazo: string | null; criadaEm: string; concluidaEm: string | null }[]>;
export async function apagarTarefasDosAnonimizados(tx: Tx): Promise<number>; // contexto worker, por tenant
```
- **Nota da T5a (24/11/2026):** `apagarTarefasDosAnonimizados` ficou em `src/modules/pacientes/lgpd.ts` (exportada; o envoltório com `try/catch` por tenant é `redeDasTarefas`), não em `tarefas/titular.ts`: `lgpd.ts` é alcançável pelo portal (`portal/meus-dados.ts`) e a guarda da RN-611 (`tarefas/guardas.test.ts`) recusa o caminho portal → `lgpd.ts` → `tarefas/titular.ts`. `titular.ts` só tem `tarefasParaExportacao`.
- **Destino do Adicionar (TN-D74):** na `main` 07756c4, `DestinoDoAdicionar` é `{ href } | { acao }` (`src/modules/ficha/tipos.ts:28`), sem interpolação. O branch `plano-20-ficha` acrescenta `{ hrefDoPaciente: (patientId: string) => string }` ao tipo e ao componente do Adicionar. Com o 20 "ficha" na `main`, a T5a usa o dele; sem ele, a T5a traz a **mesma** extensão, com o mesmo texto do 20 (tipo, comentário e ramo do componente), e quem fizer o rebase depois fica com uma cópia só. Teste no `registro.test.ts` (ou no do componente): o destino "Tarefa" abre `/painel/tarefas/nova?paciente={id}` com o id da ficha.

- [ ] **Step 1: Testes que falham:**
  - `secoes/tarefas.test.ts`: `total` = abertas visíveis do paciente; até 3 itens com rótulo "Tarefa" (nunca o título — teste das chaves e dos valores), prazo ascendente, `data` = prazo ou criação, `situacao`; `verTodos`; o arquivo não importa `auditRead`; a seção da Carla bloqueada não lista nada.
  - `registro.test.ts`: lista com a seção no fim; títulos das 8 do Plano 18 intactos; Adicionar com "Tarefa" em `outros`.
  - `titular.test.ts` e `exportacao-job.test.ts`: o `dados.json` traz `tarefas` com as cinco chaves (sem quem criou), nos escopos titular e equipe; titular sem tarefa → seção vazia (`[]`).
  - `lgpd.test.ts`: pedido de exclusão atendido **não** apaga as tarefas (ficam, escondidas); `anonimizarVencidos` apaga as tarefas do titular vencido na mesma transação e grava o `excluir` no `audit_log` com ator nulo; a rede apaga as tarefas de um titular com `anonimizado_em` não nulo (simulando a imagem anterior: anonimizado sem apagar) e não toca nas de titular só bloqueado; erro na rede não impede a anonimização (molde `try/catch` de `lgpd.ts:662-690`).
  - `e2e/tarefas.spec.ts`: da ficha da Carla, "Adicionar > Tarefa" abre "Nova tarefa" com a Carla; salvar; a seção do Início mostra "Tarefas (1)"; o menu mostra "Tarefas (1)" com prazo hoje; concluir pela lista; "Tarefa concluída." com o foco na mensagem; nota criada, fixada e desafixada; axe nos dois temas nas telas novas.
  - (T5b) carga: `test/carga/seed.ts` com 2.000 tarefas por consultório; lista e contador medidos pelo cenário de `docs/operacao/carga.md`, p95 ≤ 800 ms (RNF-603), resultado registrado no `carga.md`. Com o 28 na `main`: o teste de `TELAS_DO_PAINEL` com as rotas novas e sem `recepcao` nos papéis.
- [ ] **Step 2:** `pnpm vitest run src/modules/ficha src/modules/tarefas/titular.test.ts src/modules/pacientes/exportacao-job.test.ts src/modules/pacientes/lgpd.test.ts` → FAIL.
- [ ] **Step 3:** implementar; manual técnico do PR 1.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/ajuda src/app/painel/rotas-axe.test.ts test/isolamento.test.ts`; `pnpm typecheck && pnpm lint`; E2E `e2e/tarefas.spec.ts`, `e2e/ficha.spec.ts`, `e2e/manual.spec.ts`, `e2e/acessibilidade-painel.spec.ts`.
- [ ] **Step 5:** commits `feat(tarefas): ficha, titular e anonimização (P29-05a)` e `test(tarefas): E2E, carga e fechamento do PR 1 (P29-05b)`. §5 do `sessoes-paralelas.md` sobre a `main` do momento; descrição do PR 1 com "Volta atrás".

**Revisores:** `revisor-rls` (exportação, DELETE do `worker`, rede, `IMPORTS_PERMITIDOS`), `normas-cfn-lgpd` (guarda no bloqueio, cópia do titular, P-T6), `revisor-interface` (seção da ficha), `guardiao-manual` (manual técnico do PR 1 e guias).

**Pronto quando:** testes e E2E verdes; revisões sem Critical/Important; PR 1 pronto para abrir (sem push sem o OK; a orquestradora conduz).

---

### Task 6: Formulários — módulo, folha, renderizador e job (PR 2)

**Files:**
- Create: `src/modules/formularios/{constantes.ts,formularios.ts,folha-avaliacao.ts,formulario-pdf.tsx,formulario-pdf-job.ts}`
- Modify: `src/modules/plataforma/armazenamento.ts` (`TipoDeArquivo` + `formulario_pdf`, fora de `TIPOS_DO_PACIENTE`), `src/jobs/queues.ts` (`formulario-pdf`: `retryLimit` 2, `expireInSeconds` 120, `deleteAfterSeconds` 86 400; `expirar-formulario-pdf`: `retryLimit` 0 — **linhas no fim**), `src/worker/index.ts` (`work('formulario-pdf')` e `schedule('expirar-formulario-pdf', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' })` no fim), `src/modules/pacientes/exportacao.test.ts` (grafo: os dois arquivos do worker), `CLAUDE.md` (frase "Plano 29" no fim da regra 9, texto da spec §9.7)
- Test: `src/modules/formularios/{formularios,folha-avaliacao,formulario-pdf,formulario-pdf-job}.test.ts`

**Interfaces:**
```ts
// constantes.ts (puro)
export const LAYOUT_VERSAO = 1;
export const MSG_FORMULARIOS = { … } as const; // spec §6.2
// formularios.ts
export type LinhaDeFormulario = { tipo: TipoDeFormulario; modeloId: string | null; nome: string; formularioId: string | null; status: StatusDoFormulario | 'nunca' };
export async function listarFormularios(ctx: TenantContext, deps?): Promise<{ anamnese: LinhaDeFormulario[]; avaliacaoFisica: LinhaDeFormulario; questionario: LinhaDeFormulario[] | null }>; // null sem o Plano 27
export async function pedirFormulario(ctx: TenantContext, o: { tipo: TipoDeFormulario; modeloId: string | null }, deps: { db?: Db; boss: PgBoss }): Promise<{ formularioId: string; status: StatusDoFormulario }>;
export async function situacaoDoFormulario(ctx: TenantContext, id: string, deps?): Promise<StatusDoFormulario | null>;
export async function caminhoDoFormulario(ctx: TenantContext, id: string, deps?): Promise<{ caminho: string; nome: string } | null>;
export function chaveDoFormulario(i: { layout: number; modeloAtualizadoEm: string | null; marca: { nomeExibicao: string; nomeProfissional: string | null; crn: string | null; logoPath: string | null; corPrimaria: string | null } }): string; // sha256, TN-D48, TN-D77; modeloAtualizadoEm = Date do Drizzle .toISOString(), igual no app e no worker
// folha-avaliacao.ts (puro)
export function folhaDeAvaliacao(): { secoes: { titulo: string; campos: { rotulo: string; unidade: string; colunas?: 3 }[] }[] }; // a partir de CIRCUNFERENCIAS e DOBRAS; com o 21: GRUPOS_DE_CIRCUNFERENCIA, DOBRAS de formulas-composicao.ts, diâmetros e altura do joelho, sem CAMPOS_BIA (TN-D83)
// formulario-pdf.tsx (só worker)
export type EntradaDoPdf = { marca: { nome: string; nutricionista: string; crn: string | null; logo: Buffer | null; cor: string }; titulo: string; conteudo: { tipo: 'perguntas'; perguntas: PerguntaDoModelo[] } | { tipo: 'folha'; folha: ReturnType<typeof folhaDeAvaliacao> } };
export async function renderizarFormulario(e: EntradaDoPdf): Promise<Buffer>;
// formulario-pdf-job.ts (só worker)
export async function gerarFormularioPdf(d: { tenantId: string; formularioId: string }, deps: { db: Db; dataDir: string; ultimaTentativa: boolean }): Promise<void>;
export async function expirarFormulariosPendentes(db: Db, agora: Date): Promise<number>; // percorre os tenants, withTenant worker por tenant
export async function limparFormulariosOrfaos(db: Db, agora: Date, deps: { dataDir: string }): Promise<number>; // idem
```
- `listarFormularios` usa `listarModelosUsaveis` (TN-D49); sem o 27 na `main`, `questionario` = `null` (a seção não aparece, US-605).
- `pedirFormulario`: confere o modelo com `buscarModeloUsavel` (`src/modules/pacientes/anamnese.ts:75`; com o 27, a função do questionário) na mesma transação e recusa o que não for usável, sem gravar linha; trava a linha (`FOR UPDATE`, ou INSERT `ON CONFLICT DO NOTHING` e relê); `pronto` com a mesma chave → devolve; `pendente` há menos de 2 min → devolve; senão grava `pendente` e a chave nova (`pedido_em` pelo gatilho) e enfileira na mesma transação (`singletonKey = formularioId`).
- `gerarFormularioPdf` (TN-D40), nesta ordem: lê linha, modelo (usável) e marca numa transação curta; sai se não `pendente` ou se a chave mudou; renderiza fora da transação; `salvarArquivo(ctx, { tipo: 'formulario_pdf', conteudo, permitidos: ['pdf'], substitui: anterior ?? undefined, registrar: (tx, a) => { trava a linha; confere chave e pendente; guarda o pdf_path lido sob a trava; grava pdf_path, pronto, gerado_em } })`; depois do retorno, se o `registrar` leu um `pdf_path` anterior (o lido sob a trava, não o da primeira leitura: se o ponteiro mudou no meio, o arquivo do meio também sai já, não só pela rede de 1 h), `apagarArquivo(ctx, { caminho: anterior }, { naMesmaTransacao: (tx) => nenhuma linha de formularios_impressao com pdf_path = anterior })`; erro de cota (`CotaEsgotadaError` ou o que `salvarArquivo` lançar) → `sem_cota`; outro erro na última tentativa → `falhou`. Logo pela leitura do arquivo do tenant, como `plano-pdf-job.ts`.
- `limparFormulariosOrfaos` (no job `expirar-formulario-pdf`, depois de `expirarFormulariosPendentes`): (a) linha de modelo arquivado há mais de 30 dias — numa transação apaga a linha (sem anular o ponteiro antes: `pronto` com `pdf_path` nulo viola `formularios_impressao_pdf` e dá 23514; o gatilho não libera o `worker` para anular o ponteiro); depois `apagarArquivo` do PDF com a conferência; (b) `stored_files` `formulario_pdf` do tenant sem nenhuma linha apontando, criado há mais de 1 hora → `apagarArquivo` com a conferência. Erro por tenant só no log (código), segue para o próximo.

- [ ] **Step 1: Testes que falham:**
  - `folha-avaliacao.test.ts`: toda constante de `CIRCUNFERENCIAS` e `DOBRAS` (com o 21 na `main`: de `GRUPOS_DE_CIRCUNFERENCIA`, das 9 `DOBRAS`, os diâmetros e a altura do joelho; nenhum campo de `CAMPOS_BIA`, TN-D83) entra na folha, com a unidade; dobras com três colunas "1ª", "2ª", "3ª"; "Observações" com 6 linhas (RN-628).
  - `formularios.test.ts`: `listarFormularios` sem sugestão da IA não aprovada e sem arquivado; com um aprovado, entra; `chaveDoFormulario` muda com o modelo, o nome, o nome profissional, o CRN, o logo e a cor, e **não** muda com outra coluna de `tenants` (cota de IA, agenda); a chave do pedido (app) e a do job (worker) batem para o mesmo modelo (os dois lados leem `updated_at` pelo Drizzle); `pedirFormulario` com o id de uma sugestão da IA não aprovada ou de modelo arquivado → recusado sem gravar linha; `pedirFormulario` reaproveita `pronto` da mesma chave, não reenfileira `pendente` recente, regrava `pendente` depois de mudar o modelo; dois pedidos concorrentes deixam uma linha e um job; sessão sem `nutri` → erro antes.
  - `formulario-pdf.test.ts`: a entrada do renderizador tem só as chaves de `EntradaDoPdf` (CS-604); o texto extraído do PDF (`textoDoPdf` de `test/pdf.ts`) tem "Nome completo:", "Data de nascimento:", "Data:", o bloco de assinatura, o rodapé "Depois de preenchido…" com "Página 1 de N", "Nutricionista: {nome}" e o CRN **uma vez** (`"CRN-3 12345"`, sem "CRN CRN-3"); sem CRN, "CRN: ________"; os sete tipos de pergunta com o campo da RN-624; obrigatória com " *" e a legenda; nenhum dado de paciente (o teste planta um paciente no tenant e confere que o nome não aparece).
  - `formulario-pdf-job.test.ts`: gera e grava `pronto`; **duas gerações seguidas do mesmo formulário (modelo editado entre elas) terminam em menos de 5 s cada, deixam um único `formulario_pdf` no `stored_files` e no disco e a cota igual à de um arquivo** (prova de que não há impasse nem sobra); chave mudada durante a renderização → nada gravado e o arquivo novo apagado; cota esgotada → `sem_cota`; última tentativa com erro → `falhou`; `expirarFormulariosPendentes` leva a `falhou` com 30 min; `limparFormulariosOrfaos` apaga a linha `pronto` de modelo arquivado há 31 dias e o PDF (sem 23514), e o `formulario_pdf` sem linha há mais de 1 hora; nenhum log com o nome do modelo; `expirarFormulariosPendentes` e `limparFormulariosOrfaos` com dois tenants agem nos dois; o ponteiro trocado entre a primeira leitura e o `registrar` → o arquivo do meio sai junto; o PDF de um modelo de 100 perguntas fica pronto em menos de 30 s (RNF-602; o tempo medido vai para o manual técnico).
  - `exportacao.test.ts` (grafo): `formulario-pdf.tsx` e `formulario-pdf-job.ts` só alcançáveis por `src/worker/**`.
- [ ] **Step 2:** `pnpm vitest run src/modules/formularios src/modules/pacientes/exportacao.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/plataforma/armazenamento.test.ts src/jobs`; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(formularios): PDF de formulário em branco no worker (P29-06)`.

**Revisores:** `revisor-rls` (regra 9: `substitui`, ordem, conferência, órfãos; grafo), `normas-cfn-lgpd` (identificação, assinatura, rodapé, nenhum dado de paciente).

**Pronto quando:** testes verdes; revisões sem Critical/Important.

---

### Task 7: Formulários — tela, botão no modelo, guia, E2E e fechamento do PR 2 (PR 2)

**Files:**
- Create: `src/app/painel/configuracoes/formularios/{page.tsx,actions.ts,atualizar-formulario.tsx}`, `src/app/api/painel/formularios/[id]/route.ts`, `src/app/api/painel/formularios/[id]/pdf/route.ts`, `e2e/formularios.spec.ts` (IPs `10.9.29.120`–`.129`)
- Modify: `src/app/painel/configuracoes/page.tsx` (cartão "Formulários para imprimir" no fim de `CARTOES`), `src/app/painel/anamnese/modelos/[modeloId]/page.tsx` (`<BotaoLink>` "Imprimir em branco" só com `!sugestaoIa && !arquivado`; destino `?modelo={id}#modelo-{id}`), `src/modules/ajuda/conteudo.ts` (guia novo `formularios` antes de `configuracoes`, com a guarda do papel preenchido; `modelos` + 1 com o botão; `configuracoes` + 1 com o cartão) e `conteudo.test.ts` (`TSX_FORA` + `src/modules/formularios`), `e2e/painel-rotas.ts` (`/painel/configuracoes/formularios`), `e2e/acessibilidade-painel.spec.ts` (estados `pendente`, `falhou`, `sem_cota` e a demora), `docs/manual-tecnico/{05,06}` (pelo `guardiao-manual`)
- Test: `src/app/painel/configuracoes/formularios/page.test.ts`, `actions.test.ts`, `src/app/api/painel/formularios/[id]/route.test.ts`, `src/app/api/painel/formularios/[id]/pdf/route.test.ts`, `src/app/painel/anamnese/modelos/[modeloId]/page.test.ts` (caso novo)

**Interfaces:**
- `GET /api/painel/formularios/[id]` → `requireApiNutri`; `{ status }` sem mais nada (rota leve, sem auditoria, `CONSULTA_AUTOMATICA` no cliente, como `atualizar-enquanto.tsx`).
- `GET /api/painel/formularios/[id]/pdf` → `requireApiNutri`; linha do tenant e `pronto` → 302 para `signFileUrl(pdf_path)` (5 min); o arquivo baixa como "documento.pdf" (TN-D78: `signFileUrl` e `/api/arquivos` não mudam); senão 404.
- `AtualizarFormulario({ formularioId })`: molde `AtualizarEnquanto` (3 s, 20 ciclos); quando o estado sai de `pendente`, `router.refresh()`; no teto, mostra `MSG_FORMULARIOS.estados.demora` e o botão "Atualizar" numa região `role="status"`.
- Linhas com `id="modelo-{id}"`/`id="avaliacao-fisica"` e `tabIndex={-1}`; `?modelo={id}` fora da lista → `MSG_FORMULARIOS.indisponivel`.

- [ ] **Step 1: Testes que falham:**
  - `page.test.ts`: três seções (h2), sem a do questionário sem o 27; "Nenhum modelo de anamnese ativo." com "Criar modelo"; cada estado da linha (nunca, `pendente` com o componente, `pronto` com "Baixar PDF", `falhou` e `sem_cota` com "Tentar de novo" e o texto certo); `aria-label` "Gerar PDF: Anamnese — {modelo}"; `id` e `tabIndex` nas linhas; `?modelo=` de sugestão não aprovada e de modelo arquivado → `indisponivel`; sem JS, o texto de "atualize".
  - `actions.test.ts`: `pedirFormulario` com o tipo e o modelo; redireciona com a âncora; sessão sem `nutri` não chega ao módulo.
  - rotas: 401/403 sem sessão; linha de outro tenant → 404; `pronto` → 302 com URL assinada de 5 min; JSON da situação só com `status`.
  - editor do modelo: "Imprimir em branco" some na sugestão não aprovada e no arquivado.
  - com o 26 na `main`: a recepção abrindo `/painel/configuracoes/formularios` cai em "Sem permissão" (US-613; caso no `layout.test.ts` da T3).
  - `e2e/formularios.spec.ts`: gerar a anamnese padrão, esperar "Baixar PDF" (com o worker do E2E), baixar e conferir `application/pdf`; do editor do modelo, "Imprimir em branco" leva à linha com o foco; axe nos dois temas.
- [ ] **Step 2:** `pnpm vitest run src/app/painel/configuracoes/formularios src/app/api/painel/formularios src/app/painel/anamnese` → FAIL.
- [ ] **Step 3:** implementar; ler `node_modules/next/dist/docs/` (Route Handlers, `redirect`, `searchParams`).
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/app/painel/rotas-axe.test.ts src/app/formularios-post.test.ts src/app/api/mesma-origem-rotas.test.ts src/modules/ajuda/conteudo.test.ts`; E2E `e2e/formularios.spec.ts`, `e2e/acessibilidade-painel.spec.ts`, `e2e/manual.spec.ts`.
- [ ] **Step 5:** commit `feat(formularios): tela de formulários para imprimir (P29-07)`. Descrição do PR 2 com "Volta atrás".

**Revisores:** `revisor-interface` (linhas, polling com teto, foco na âncora, nomes acessíveis, 360 px), `guardiao-manual` (guias e manual técnico do PR 2).

**Pronto quando:** testes e E2E verdes; revisões sem Critical/Important.

---

### Task 8: Google Agenda — credenciais, OAuth, token e rotas (T8a); conexão, tela, nome, guia e runbook (T8b) (PR 3)

> **Divisão (TN-D81):** **T8a** — `env.ts` e `.env.example`, `constantes.ts`, `oauth.ts`, `token.ts`, as três filas em `queues.ts` (TN-D79), as rotas `conectar`, `retorno` e `situacao` (com `estadoAntesDeConectar` e `situacaoDaConexao`, que nascem em `conexao.ts`), a guarda do token e os testes de intercalação (commit `P29-08a`; revisor `revisor-rls`). **T8b** — o resto de `conexao.ts`, a tela, `nome-form.tsx`, `AtualizarConexao`, o cartão do hub, o guia, o runbook, a regra 1 do `CLAUDE.md` e `ENTIDADE_ROTULO` (commit `P29-08b`; revisores `revisor-rls`, `normas-cfn-lgpd`, `revisor-interface`).

**Files:**
- Create: `src/modules/google-agenda/{constantes.ts,oauth.ts,token.ts,conexao.ts}`, `src/app/api/painel/google-agenda/{conectar,retorno,situacao}/route.ts`, `src/app/painel/configuracoes/google-agenda/{page.tsx,actions.ts,nome-form.tsx,atualizar-conexao.tsx}`, `docs/operacao/google-agenda.md` (runbook: P-T1 em passos, com a URL de retorno, os escopos, "Em produção" e a conferência de escopo sensível; como ver que está "Indisponível"; volta atrás; suspensão do consultório e saída da nutricionista que conectou, TN-D84; TN-D67)
- Modify: `src/env.ts` (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` — opcionais, juntas ou nenhuma, mensagem do Zod sem o valor —, `GOOGLE_BASE_TESTE` recusada com `emProducao`, no app e no worker), `.env.example` (as três variáveis vazias, com comentário no molde das `EVOLUTION_*`), `src/jobs/queues.ts` (T8a, porque o retorno, `pedirEnvio` e `pedirDesconexao` já enfileiram; TN-D79 — `google-agenda-varredura`: `retryLimit` 0, `expireInSeconds` 120; `google-agenda`: `retryLimit` 0, `expireInSeconds` 300, `deleteAfterSeconds` 3 600; `google-agenda-desconectar`: `retryLimit` 2, `retryDelay` 60 — **no fim**), `src/app/painel/configuracoes/page.tsx` (cartão "Google Agenda" no fim de `CARTOES`), `src/modules/plataforma/audit.ts` (`ENTIDADE_ROTULO.google_agenda` = "Google Agenda"), `src/modules/ajuda/conteudo.ts` (guia novo `google-agenda` antes de `configuracoes`; `configuracoes` + 1 com o cartão) e `conteudo.test.ts` (`TSX_FORA` + `src/modules/google-agenda`), `e2e/painel-rotas.ts` (`/painel/configuracoes/google-agenda`), `CLAUDE.md` (frase "Plano 29" no fim da regra 1: `conexao.ts`, TN-D45)
- Test: `src/modules/google-agenda/{oauth,token,conexao,guardas}.test.ts`, `src/env.test.ts` (casos novos), rotas e página ao lado

**Interfaces:**
```ts
// constantes.ts (puro)
export const ESCOPOS = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.app.created'] as const;
export const JANELA_PASSADO_DIAS = 30, JANELA_FUTURO_DIAS = 365, MAX_CHAMADAS_POR_RODADA = 300, PRAZO_DA_RODADA_MS = 120_000, TEMPO_LIMITE_MS = 15_000;
export const NOME_DA_AGENDA = 'NutriDebby — Consultas'; export const AVISO_NOME_VERSAO = 'aviso-1';
export const MSG_GOOGLE = { … } as const; // spec §6.2
export type EnderecosGoogle = { auth: string; token: string; revoke: string; api: string }; export function enderecosGoogle(baseTeste?: string): EnderecosGoogle;
// oauth.ts
export function iniciarConexao(o: { tenantId: string; userId: string; clientId: string; redirectUri: string; enderecos: EnderecosGoogle; agora?: Date }): { url: string; cookie: { nome: '__Host-nd-google'; valor: string; maxAge: 600 } };
export function conferirEstado(cookie: string | undefined, state: string, o: { tenantId: string; userId: string; agora?: Date }): { verificador: string } | null;
export async function trocarCodigo(o: { code: string; verificador: string; clientId: string; clientSecret: string; redirectUri: string; enderecos: EnderecosGoogle; fetch?: typeof fetch }): Promise<{ refreshToken: string; accessToken: string; email: string }>;
export async function revogar(o: { token: string; enderecos: EnderecosGoogle; fetch?: typeof fetch }): Promise<void>;
// token.ts — único leitor/escritor de refresh_token_selado
export type ResultadoDaGravacao = 'conectado' | 'conta' | 'ocupado';
export async function gravarConexaoComToken(tx: Tx, d: { tenantId: string; userId: string; email: string; refreshToken: string; calendarioId: string }): Promise<{ resultado: ResultadoDaGravacao; outraConta: boolean }>; // RN-621, sob FOR UPDATE / ON CONFLICT; outraConta = reconexão com google_email diferente (TN-D82)
export async function accessToken(db: Db, tenantId: string, deps: { fetch?: typeof fetch; enderecos: EnderecosGoogle; clientId: string; clientSecret: string }): Promise<{ token: string } | { erro: 'token_revogado' | 'erro_google' }>; // lê o selado num withTenant worker curto, fecha, e só então renova no Google (TN-D85)
export async function lerTokenParaRevogar(tx: Tx, tenantId: string): Promise<string | null>; // só o desconectar-job
// conexao.ts
export type ConexaoNaTela = { estado: 'nao_conectado' | 'ativa' | 'reconectar' | 'desconectando'; googleEmail?: string; conectadoEm?: string; conectadoPor?: { id: string; nome: string }; enviarNome?: boolean; ultimoEnvioEm?: string | null; falhandoDesde?: string | null; motivo?: string | null; outraUsuaria?: boolean };
export async function lerConexao(ctx: TenantContext, deps?): Promise<ConexaoNaTela>;           // sem token (teste das chaves); nome por user.name (regra 1)
export async function estadoAntesDeConectar(ctx: TenantContext, deps?): Promise<'livre' | 'reconectar' | 'conta' | 'ocupado'>; // lido depois da troca do código e antes de calendars.insert (TN-D69)
export async function situacaoDaConexao(ctx: TenantContext, deps?): Promise<{ estado: ConexaoNaTela['estado']; ultimoEnvioEm: string | null }>;
export async function salvarNome(ctx: TenantContext, o: { ligar: boolean; confirmar: boolean }, deps?): Promise<'ligado' | 'desligado' | 'sem_mudanca'>; // TN-D52; recordAudit com AVISO_NOME_VERSAO
export async function pedirEnvio(ctx: TenantContext, deps: { boss: PgBoss }): Promise<void>;           // singletonKey = tenantId
export async function pedirDesconexao(ctx: TenantContext, deps: { boss: PgBoss }): Promise<void>;      // ativa|reconectar → desconectando + job
```
- Rota `conectar`: sem credenciais → 404; `requireApiNutri`; conexão `ativa` ou `desconectando` → redireciona à tela com `?erro=conta`/`ocupado` sem ir ao Google; grava o cookie e responde 302 para o Google. A tela usa `<a href=… className={classeDoBotao()}>` (C-611).
- Rota `retorno`: sem credenciais → 404; `requireApiNutri`; `error=access_denied` → `?erro=recusado`; `conferirEstado` falha → `?erro=estado`; apaga o cookie sempre; troca o código; **lê o estado (`estadoAntesDeConectar`) antes de criar qualquer agenda** — `conta` ou `ocupado` → redireciona com o erro, sem `calendars.insert` e **sem `revoke`** (TN-D69 revista: o `revoke` retira o acesso inteiro da conta Google, e a mesma conta pode estar na conexão ativa deste ou de outro consultório); `livre` → `calendars.insert` com `NOME_DA_AGENDA`; `reconectar` → reaproveita o `calendario_id` se a agenda ainda existir na conta conectada (`calendars.get` 200) e cria outra se não (TN-D70); falha do Google → `?erro=falha`; `gravarConexaoComToken` → `conectado` (enfileira `google-agenda`, `?ok=conectado`; com `outraConta`, a tela mostra `MSG_GOOGLE.outraConta`), ou `conta`/`ocupado` na corrida (outra aba gravou entre a leitura e a gravação): apaga **só** a agenda criada nesta requisição, com o access token desta troca, e redireciona com o erro, sem `revoke`. Log só com `tenantId` e o código do resultado.
- Rota `situacao`: `requireApiNutri`, só `{ estado, ultimoEnvioEm }`.
- `nome-form.tsx`: caixa do nome; com JS, a confirmação aparece ao marcar (só na transição); sem JS, as duas visíveis; o aviso (três parágrafos) visível sempre com o nome ligado e ligado à caixa por `aria-describedby`; erro junto da caixa, foco nela.
- `AtualizarConexao`: molde `AtualizarEnquanto`, consulta a rota de situação depois do "Enviar agora" e no `desconectando`; recarrega quando muda; no teto, `MSG_GOOGLE.demora`.

- [ ] **Step 1: Testes que falham:**
  - `src/env.test.ts`: só o ID ou só o segredo → erro com o nome da variável e **sem** o valor; `GOOGLE_BASE_TESTE` com `NODE_ENV=production` e `APP_URL` pública → erro; em localhost passa.
  - `oauth.test.ts`: URL com os três escopos, `access_type=offline`, `prompt=consent`, `code_challenge_method=S256` e o desafio do verificador; `state` de 32 bytes em base64url; cookie selado com a finalidade `google-oauth-estado`, `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 600 s; `conferirEstado` recusa outro tenant, outra usuária, outro `state`, vencido e cookie adulterado; `trocarCodigo` contra um `fetch` falso manda `code_verifier` e lê o e-mail do `id_token`; nenhum log com `code`, `state` ou token.
  - `token.test.ts`: o selo usa `google-agenda-refresh:{tenantId}` (abrir com a finalidade de outro tenant falha); `gravarConexaoComToken` — sem linha → `conectado`; `reconectar` → `conectado` com o token novo; `ativa` → `conta`; `desconectando` → `ocupado`; **intercalação** (duas conexões ao banco): retorno e `pedirDesconexao` ao mesmo tempo terminam ou em `desconectando` (e o retorno devolve `ocupado`) ou em `ativa` com a desconexão vindo depois — nunca uma linha `ativa` com o token novo apagada pelo job; `accessToken` com `invalid_grant` → `token_revogado`; `accessToken` não chama o `fetch` com transação aberta (o `fetch` falso confere que a conexão do `withTenant` já voltou ao pool); reconexão com outro e-mail devolve `outraConta` e desliga o nome.
  - `guardas.test.ts`: `refresh_token_selado`/`refreshTokenSelado` só em `token.ts` e no schema (grep em `src/` e `scripts/`, com controle positivo); `lerConexao` e a rota de situação sem chave de token (teste das chaves); `src/modules/ia/**` não importa `@/modules/google-agenda` nem `@/modules/formularios` (RN-637).
  - `conexao.test.ts`: `salvarNome` — desligado → ligado sem confirmar → erro; com confirmar → `ligado` e `audit_log` com `enviar_nome:ligado:aviso-1`; ligado → ligado → `sem_mudanca` sem gravar nada; desligar → `enviar_nome:desligado`; `lerConexao` com "Conectado por {nome}" de uma nutricionista do tenant e `outraUsuaria` quando `conectado_por` difere da sessão; `pedirDesconexao` de `ativa` e de `reconectar`; sessão sem `nutri` → erro antes.
  - rotas: sem credenciais → 404 nas duas; cada `?erro=` do retorno; o retorno com `ativa` (com o mesmo e-mail e com outro) **não** chama `/revoke` nem `calendars.insert`; na corrida (a gravação devolve `conta` depois de criar a agenda), apaga só a agenda criada e não chama `/revoke` (o `fetch` falso registra as chamadas); o cookie `__Host-nd-google` sai com `Secure` também em `http://localhost` (premissa: o Chromium trata localhost como contexto seguro e os projetos do Playwright são todos Chrome; o E2E da T10b confere; o cookie de sessão de hoje só tem `Secure` em produção); a guarda de origem continua verde (rotas só GET).
  - página: os quatro estados; `ativa` com `falhando_desde` há mais de 6 h mostra "Não conseguimos enviar ao Google desde…" e com menos não (TN-D80); "Último envio: ainda não houve" sem envio; `MSG_GOOGLE.outraConta` depois da reconexão com outra conta; `nome-form` sem JS com as duas caixas visíveis e a conferência no servidor (RNF-607); com o 26 na `main`, a recepção em "Sem permissão" (US-613); `<a>` (não `next/link`) no "Conectar"; "Indisponível" sem botão; aviso de outro consultório antes do "Desconectar"; textos exatos.
- [ ] **Step 2:** `pnpm vitest run src/modules/google-agenda src/env.test.ts src/app/api/painel/google-agenda src/app/painel/configuracoes/google-agenda` → FAIL.
- [ ] **Step 3:** implementar; ler `node_modules/next/dist/docs/` (Route Handlers, `cookies()`, `redirect`).
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/app/painel/rotas-axe.test.ts src/app/api/mesma-origem-rotas.test.ts src/modules/ajuda/conteudo.test.ts`; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commits `feat(google-agenda): OAuth, token e rotas (P29-08a)` e `feat(google-agenda): tela da conexão e nome do paciente (P29-08b)`.

**Revisores:** `revisor-rls` (token, cookie, regra 1, gravação sob trava, intercalação), `normas-cfn-lgpd` (aviso do nome, versão, P-T2), `revisor-interface` (estados, `<a>`, confirmação, polling, foco).

**Pronto quando:** testes verdes; revisões sem Critical/Important.

---

### Task 9: Google Agenda — evento, API e varredura (PR 3)

**Files:**
- Create: `src/modules/google-agenda/{evento.ts,api.ts,sincronizar.ts}`
- Modify: `src/worker/index.ts` (com as credenciais: `schedule('google-agenda-varredura', '*/2 * * * *', {}, { tz: 'America/Sao_Paulo' })` + `work('google-agenda-varredura')`, que chama `sincronizarTodos`, e `work('google-agenda')` por tenant; **sem** elas, `boss.unschedule('google-agenda-varredura')`; os dois handlers conferem as credenciais e saem sem chamar o Google — **no fim**; as filas já vieram na T8a, TN-D79), `src/modules/plataforma/audit.ts` (`acaoDoItem` do `exportar` de `google_agenda`: "Horário enviado ao Google Agenda (com o primeiro nome)"), `src/modules/pacientes/exportacao.test.ts` (grafo: `sincronizar.ts`)
- Test: `src/modules/google-agenda/{evento,api,sincronizar}.test.ts`, `src/modules/plataforma/audit.test.ts` (rótulo)

**Interfaces:**
```ts
// evento.ts (puro)
export type OrigemDoEvento =
  | { tipo: 'consulta'; id: string; inicio: Date; fim: Date; modalidade: 'presencial' | 'online'; status: StatusNoGoogle /* Exclude<StatusConsulta, 'cancelada'>: com o 23, inclui 'solicitada' (TN-D73) */; local: { nome: string; endereco: string | null } | null; nomeDoPaciente: string | null }
  | { tipo: 'bloqueio'; id: string; inicio: Date; fim: Date };
export type CorpoDoEvento = { id: string; summary: string; description: string; location?: string; start: { dateTime: string; timeZone: string }; end: { dateTime: string; timeZone: string }; status: 'confirmed' | 'tentative'; transparency: 'opaque'; extendedProperties: { private: { nd: string } } };
export function idDoEvento(o: Pick<OrigemDoEvento, 'tipo' | 'id'>): string;            // 'nd' + 'c'|'b' + uuid sem hífens (base32hex)
export function montarEvento(o: OrigemDoEvento, c: { fuso: string; appUrl: string; enderecoDoPerfil: string | null; comNome: boolean }): CorpoDoEvento;
export function primeiroNomeEInicial(nomeDeRegistro: string): string;                  // "Carla S."
export function hashDoEvento(c: CorpoDoEvento): string;
// api.ts
export type ErroGoogle = 'token_revogado' | 'agenda_apagada' | 'limite' | 'erro_google' | 'ja_existe' | 'nao_existe';
export function criarApi(d: { fetch?: typeof fetch; enderecos: EnderecosGoogle; accessToken: string }): {
  criarAgenda(nome: string): Promise<{ id: string } | { erro: ErroGoogle }>; agendaExiste(id: string): Promise<boolean | { erro: ErroGoogle }>; apagarAgenda(id: string): Promise<'ok' | { erro: ErroGoogle }>;
  inserir(cal: string, c: CorpoDoEvento): Promise<'ok' | { erro: ErroGoogle }>; atualizar(cal: string, c: CorpoDoEvento): Promise<'ok' | { erro: ErroGoogle }>; apagar(cal: string, id: string): Promise<'ok' | { erro: ErroGoogle }>;
};
// sincronizar.ts (só worker)
export async function sincronizarTenant(db: Db, tenantId: string, agora: Date, deps: { fetch?: typeof fetch; enderecos: EnderecosGoogle; clientId: string; clientSecret: string; appUrl: string; relogio?: () => number }): Promise<{ inseridos: number; alterados: number; apagados: number; falhas: number; parouPor?: 'teto' | 'prazo' | 'recusa' | 'conexao_mudou' }>;
export async function sincronizarTodos(db: Db, agora: Date, deps: { boss: PgBoss }): Promise<number>; // percorre os tenants (withTenant worker por tenant) e enfileira um job por tenant ativo com conexão 'ativa' (singletonKey = tenantId)
```
- Origens: consultas com `status` em `STATUS_NO_GOOGLE` (abaixo) e bloqueios, `fim ≥ hoje − 30` e `inicio < hoje + 365` no fuso. Com o Plano 23 na `main`, o local vem de `locais_atendimento` lido no contexto `worker` (nome e endereço, **nunca** `link_sala`); sem o 23, a modalidade e `tenants.endereco_consultorio`. O nome do paciente só com `enviar_nome`, titular `ativo`/`arquivado`, não anonimizado, e status diferente de `solicitada` (RN-615).
- **`STATUS_NO_GOOGLE` (TN-D73):** com o 23 na `main`, `[...STATUS_OCUPA, 'realizada', 'faltou']` de `src/modules/agenda/status.ts` (inclui `solicitada`), e `sincronizar.ts` e `evento.ts` entram na tabela fechada da §4.3 da spec 23 (guarda R-400); sem o 23, `[...STATUS_ATIVOS, 'realizada', 'faltou']`, e o aviso vai à sessão do 23 pela orquestradora para ela acrescentar os dois arquivos à tabela e o caso `solicitada` ao `switch` (o typecheck exaustivo aponta). Decisão de rebase, nunca detecção do CHECK em tempo de execução. Títulos por um `switch` exaustivo sobre o tipo, sem `status === '` nem `Record<string`.
- Ordem por rodada: (1) transação curta lê a conexão (`estado`, `calendario_id`, `enviar_nome`), as origens e os eventos; (2) linhas de outro `calendario_id` saem da tabela (sem chamar o Google); (3) diferenças ordenadas pela proximidade de hoje — linha com `conteudo_hash` nulo conta como diferente (patch) e, sem origem, vira delete; (4) para cada uma, confere `chamadas < 300` e `relogio() − início < 120 s`; **antes de insert ou patch**, a transação curta de intenção trava a conexão `FOR SHARE`, confere `ativa` e o mesmo `calendario_id` (senão para com `conexao_mudou`), faz o upsert da linha com `conteudo_hash = null` e o `com_nome` do corpo e, se o corpo leva nome, `recordAudit({ acao: 'exportar', entidade: 'google_agenda', entidadeId: appointmentId, patientId })` com ator nulo (TN-D71); chama a API **sem transação aberta** (insert 409 → patch; patch 404/410 → insert; delete 404/410 → feito); a transação curta de resultado, com a mesma trava e a mesma conferência (senão para com `conexao_mudou`: a intenção fica e a próxima rodada a trata), grava o hash ou apaga a linha; (5) no fim, a saúde da TN-D80: rodada sem falha temporária → `ultimo_envio_em = agora` e `falhando_desde = null`; falha temporária → `ultima_falha_em = agora` e `falhando_desde = coalesce(falhando_desde, agora)`. As recusas definitivas são da T10a.

- [ ] **Step 1: Testes que falham:**
  - `evento.test.ts` (PM-T7, CS-600): chaves fechadas do corpo (`Object.keys` exatas, com e sem `location`); títulos dos quatro tipos e com local; `tentative` no pedido; online sem `location`; descrição só com a URL da consulta, vazia no bloqueio; com `comNome` e consulta → "Consulta · Carla S. · Clínica Centro"; **com `comNome` e `solicitada` → sem nome**; bloqueio nunca com nome nem motivo; `idDoEvento` determinístico e só com caracteres de base32hex; `dateTime` com deslocamento e `timeZone` do tenant; `primeiroNomeEInicial` com nome de uma palavra, com partícula ("da", "de") e com acento; nenhuma chave com `link`, e-mail, telefone, observação, valor.
  - `api.test.ts`: cada código HTTP vira o `ErroGoogle` certo (401, 403 `rateLimitExceeded`/`userRateLimitExceeded`, 404, 409, 410, 429, 5xx); tempo-limite de 15 s → `erro_google`; o corpo da resposta nunca vai para o retorno nem para o log.
  - `sincronizar.test.ts` (PM-T6, com o `fetch` falso e o relógio injetado): inserir; mudar a hora; cancelar (sai); remarcar pelo portal (sai uma, entra outra); pedido do 23 (com o 23 na `main`); bloqueio criado e apagado; fora da janela (sai); nada a mudar → nenhuma chamada e ≤ 2 s com 2.000 origens (RNF-601); nome ligado e desligado (o hash muda e o patch sai); titular bloqueado perde o nome e as futuras canceladas saem (RN-636); anonimizado sem nome; 409 → patch; 404 no patch → insert; 404 no delete → feito; teto de 300 (a 301ª fica para a próxima, a mais próxima de hoje primeiro); **prazo de 120 s com o relógio injetado**; linha de evento com outro `calendario_id` sai sem chamada; **intercalação**: a conexão muda para `desconectando` entre a chamada e a gravação → a rodada para sem gravar (`conexao_mudou`); `exportar` gravado só nos envios com nome e com ator nulo; **queda simulada** entre a chamada e a gravação (o `fetch` falso registra o insert e o processo "cai" antes da transação de resultado), seguida do cancelamento da consulta → o evento sai do Google na rodada seguinte (TN-D71); `conexao_mudou` depois de um envio com nome → o `exportar` existe; consulta gravada por SQL direto, fora de qualquer módulo → aparece na rodada seguinte (CS-601); presencial sem o 23 leva `tenants.endereco_consultorio` em `location` (RN-614); com nome social em `patient_cadastro`, o título usa o nome de registro (RN-615, TN-D36); o patch leva todas as chaves da RN-614 (RN-618); `realizada` e `faltou` continuam no Google, e o limite de `fim = hoje − 30 dias` no fuso (no limite está, um minuto antes não) (RN-613); paciente arquivado com o nome ligado leva o nome (RN-635); saúde: falha, sucesso, falha → `falhando_desde` recomeça na segunda falha (TN-D80); `sincronizarTodos` com dois tenants enfileira os dois; tenant suspenso pulado por `sincronizarTodos` (RN-630); sem credenciais, o worker faz `unschedule` e os handlers saem sem chamar o `fetch` (RN-629); log só com contagens e códigos (espião).
  - `exportacao.test.ts`: `sincronizar.ts` fora do grafo do Next.
- [ ] **Step 2:** `pnpm vitest run src/modules/google-agenda/evento.test.ts src/modules/google-agenda/api.test.ts src/modules/google-agenda/sincronizar.test.ts src/modules/pacientes/exportacao.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/plataforma/audit.test.ts src/jobs`; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(google-agenda): envio dos horários por varredura (P29-09)`.

**Revisores:** `revisor-rls` (contexto `worker` na leitura do local, travas, `exportar`, grafo, log), `normas-cfn-lgpd` (conteúdo do evento, nome, pedido sem nome).

**Pronto quando:** testes verdes; revisões sem Critical/Important.

---

### Task 10: Google Agenda — recusas, desconexão, e-mail e cópia do titular (T10a); servidor falso, E2E, axe e fechamento do PR 3 (T10b) (PR 3)

> **Divisão (TN-D81):** **T10a** — recusas da RN-619 em `sincronizar.ts`, `desconectar-job.ts`, `work('google-agenda-desconectar')`, e-mail e `compartilhamentos` (commit `P29-10a`; revisores `revisor-rls`, `normas-cfn-lgpd`). **T10b** — `e2e/google-falso.ts`, `playwright.config.ts`, `scripts/e2e-seed.ts`, estados do axe, `e2e/google-agenda.spec.ts`, manual técnico e runbook, "Volta atrás" (commit `P29-10b`; revisores `revisor-interface`, `guardiao-manual`).

**Files:**
- Create: `src/modules/google-agenda/desconectar-job.ts`, `e2e/google-falso.ts` (servidor HTTP mínimo: `/o/oauth2/v2/auth` redireciona ao retorno com `code` e `state`; `/token`, `/revoke`, `/calendar/v3/calendars`, `/calendar/v3/calendars/{id}/events[/{id}]` em memória; endpoint `/teste/estado` para o spec ler o que foi enviado e `/teste/revogar` para simular a retirada), `e2e/google-agenda.spec.ts` (IPs `10.9.29.130`–`.149`)
- Modify: `src/modules/google-agenda/sincronizar.ts` (recusas da RN-619), `src/worker/index.ts` (`work('google-agenda-desconectar')` no fim; a fila já veio na T8a), `src/email/types.ts` e `templates.tsx` (`google_agenda_reconectar`, no fim), `src/modules/agenda/aviso-nutri.ts` (só a docstring de `emailsDaNutri`), `src/modules/pacientes/exportacao-job.ts` (`compartilhamentos`, RN-631), `src/modules/pacientes/exportacao.test.ts` (grafo: `desconectar-job.ts`), `playwright.config.ts` (terceiro `webServer` com o servidor falso; `GOOGLE_OAUTH_CLIENT_ID=e2e`, `GOOGLE_OAUTH_CLIENT_SECRET=e2e-segredo`, `GOOGLE_BASE_TESTE=http://127.0.0.1:<porta>` no `env` do app e do worker; TN-D65), `scripts/e2e-seed.ts` (apaga conexão e eventos do consultório E2E: `nutri` leva a `desconectando`, `worker` apaga), `e2e/acessibilidade-painel.spec.ts` (Google `ativa` com a caixa marcada e a confirmação visível, `reconectar`, `desconectando`, nos dois temas), (T10b) `docs/manual-tecnico/{03-autenticacao-e-acesso,05-agenda-portal-conteudo,06-worker-seguranca-operacao,07-testes-qualidade-e-processo,08-sustentacao}.md`, o `README.md` (divergências spec × código: TN-D59 a TN-D85, "documento.pdf") e `docs/operacao/google-agenda.md`, pelo `guardiao-manual`
- Test: `src/modules/google-agenda/desconectar-job.test.ts`, `src/modules/google-agenda/sincronizar.test.ts` (casos de recusa), `src/email/render.test.ts` (modelo novo), `src/modules/pacientes/exportacao-job.test.ts` (compartilhamentos)

**Interfaces:**
```ts
export async function desconectarTenant(d: { tenantId: string }, deps: { db: Db; fetch?: typeof fetch; enderecos: EnderecosGoogle; ultimaTentativa: boolean }): Promise<'apagada' | 'nada' | 'tentar_de_novo'>;
```
- Desconexão (RN-620, TN-D44): (1) transação curta: `estado = 'desconectando'`? senão `nada`; lê `calendario_id` e o token (`lerTokenParaRevogar`); (2) sem transação: `apagarAgenda` e `revogar`; erro do Google e não é a última tentativa → `tentar_de_novo` (lança, o pg-boss tenta de novo); (3) transação: `select … for update` da conexão; `delete … where estado = 'desconectando' and calendario_id = <lido>`; só com linha apagada, `delete from google_agenda_eventos where tenant_id = …`. Desconexão roda com o tenant suspenso (RN-630).
- Recusas na varredura (RN-619): `invalid_grant`/401 depois da renovação → `token_revogado`; 404 na agenda → `agenda_apagada`; `UPDATE … SET estado = 'reconectar', motivo = … WHERE estado = 'ativa' AND calendario_id = <lido>`; com linha afetada e `aviso_reconectar_em` nulo ou de mais de 24 h, `enqueueEmail` do `google_agenda_reconectar` para cada e-mail de `emailsDaNutri` e grava `aviso_reconectar_em`, na mesma transação. 429/403 de limite/5xx → para a rodada, `ultima_falha_em`, `falhando_desde` (regra da TN-D80; a tela avisa depois de 6 h).
- `compartilhamentos` (RN-631): existe `google_agenda_eventos` com `com_nome` para consulta do titular **ou** `audit_log` `exportar` de `google_agenda` com o `patient_id` → a entrada com os textos da spec; senão a chave fica fora.

- [ ] **Step 1: Testes que falham:**
  - `desconectar-job.test.ts`: caminho feliz (agenda apagada, token revogado, linha e eventos apagados); Google fora do ar → lança nas duas primeiras e apaga na última; **intercalação**: a conexão sai de `desconectando` (não pode, pelo gatilho — o teste confirma o 42501) e uma reconexão no meio → o DELETE com `calendario_id` antigo não apaga a linha nova e os eventos ficam; estado não `desconectando` → `nada` sem chamar o Google; tenant suspenso desconecta; nenhum log com token.
  - `sincronizar.test.ts` (recusas): `invalid_grant` → `reconectar` com `token_revogado` e um e-mail por nutricionista; segunda rodada em 24 h sem e-mail; 404 na agenda → `agenda_apagada`; com a conexão em `desconectando` no meio, o UPDATE não afeta linha e nenhum e-mail sai; 429 → para sem mudar o estado; 6 h de falha → `falhando_desde` conferível pela tela.
  - `render.test.ts`: assunto, corpo e o botão "Abrir as configurações do Google Agenda" com a URL.
  - `exportacao-job.test.ts`: com envio com nome → `compartilhamentos` com `destino` e `dados` exatos; sem → sem a chave.
  - `e2e/google-agenda.spec.ts` (servidor falso): conectar (o navegador passa pelo `/o/oauth2/v2/auth` falso e volta com "Google Agenda conectado."; o cookie `__Host-nd-google` foi gravado em `http://localhost`, premissa do `Secure`); marcar uma consulta e ver o evento no `/teste/estado` sem nome; ligar o nome com a confirmação e ver "Consulta · {primeiro nome} {inicial}." na rodada seguinte (o spec dispara o job pelo "Enviar agora"); `/teste/revogar` → a tela mostra "Precisa reconectar" e o Mailpit recebe o e-mail; "Conectar de novo"; desconectar e ver "Google Agenda desconectado." pela consulta da situação; rodar o `e2e:seed` duas vezes seguidas sem "Este consultório já tem…".
- [ ] **Step 2:** `pnpm vitest run src/modules/google-agenda src/email/render.test.ts src/modules/pacientes/exportacao-job.test.ts src/modules/pacientes/exportacao.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/app/painel/rotas-axe.test.ts src/modules/ajuda`; `pnpm typecheck && pnpm lint`; E2E `e2e/google-agenda.spec.ts`, `e2e/acessibilidade-painel.spec.ts`, `e2e/agenda.spec.ts` (nada muda na agenda).
- [ ] **Step 5:** commits `feat(google-agenda): recusas, desconexão e cópia do titular (P29-10a)` e `test(google-agenda): servidor falso, E2E e fechamento do PR 3 (P29-10b)`. Descrição do PR 3 com "Volta atrás" e o lembrete da P-T1 (passo do dono; sem ela, "Indisponível").

**Revisores:** `revisor-rls` (desconexão sob trava, recusas, e-mail, `compartilhamentos`), `normas-cfn-lgpd` (compartilhamentos, aviso, e-mail), `revisor-interface` (estados no axe, e-mail), `guardiao-manual` (manual técnico e runbook do PR 3).

**Pronto quando:** testes e E2E verdes; revisões sem Critical/Important.

---

### Task 11: Fase B — questionário pré-consulta em branco (PR 4, com portão)

**Portão:** o Plano 27 na `main` (`anamnesis_templates.finalidade`, a função de modelos de questionário usáveis do 27 e `listarModelosUsaveis` filtrando `anamnese`). Até lá, a T11 não começa; se o 27 não entrar antes da T12, a T12 registra a pendência no backlog e o PR 4 sai depois, sozinho.

**Files:**
- Modify: `src/modules/formularios/formularios.ts` (`listarFormularios` com a seção do questionário pela função do 27; `pedirFormulario` confere `finalidade = 'questionario'` para o tipo `questionario` e `anamnese` para `anamnese`), `src/modules/formularios/formulario-pdf-job.ts` (lê o modelo com a finalidade; a introdução do questionário — `ModeloSchema.introducao`, RN-521 do 27 — sai no topo do PDF), `src/app/painel/configuracoes/formularios/page.tsx` (a seção aparece), o editor do questionário do 27 (botão "Imprimir em branco", mesmas regras), `src/modules/ajuda/conteudo.ts` (guia `formularios` + 1 e o guia da tela do editor do questionário do 27 + 1, pelo botão novo; TN-D63)
- Test: `src/modules/formularios/formularios.test.ts`, `formulario-pdf.test.ts`, `formulario-pdf-job.test.ts`, página (casos novos)

- [ ] **Step 1: Testes que falham:** a seção lista os questionários usáveis; um modelo de anamnese pedido como `questionario` (ou o contrário) → recusado; o PDF do questionário tem a introdução e o mesmo cabeçalho, assinatura e rodapé; a anamnese continua sem os questionários.
- [ ] **Step 2:** `pnpm vitest run src/modules/formularios src/app/painel/configuracoes/formularios` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/ajuda`; E2E `e2e/formularios.spec.ts` (caso do questionário).
- [ ] **Step 5:** commit `feat(formularios): questionário pré-consulta em branco (P29-11)`.

**Revisores:** `revisor-interface` (seção, botão no editor do 27), `normas-cfn-lgpd` (questionário preenchido pelo paciente: P-T6 b).

**Pronto quando:** testes verdes; revisões sem Critical/Important.

---

### Task 12: Fechamento do plano

**Files:**
- Modify: `src/modules/ajuda/conteudo.ts` (+ teste): conferir que cada guia subiu uma vez por PR que mudou a tela dele (TN-D63) e que todo rótulo citado existe; nenhuma versão nova aqui se nada mudou desde os PRs
- Modify: `docs/manual-tecnico/{02,03,05,06,07,08}` (conferir o que cada PR deixou) e o `README.md` (glossário: "agenda NutriDebby no Google", "formulário em branco"; divergências spec × código) pelo `guardiao-manual`; `docs/superpowers/specs/2026-09-27-nutridebby-mvp-historias.md` (tabela "Textos de interface e mensagens" do Plano 29, da spec §6.2); `CLAUDE.md` (conferir as frases do Plano 29 nas regras 1, 2, 8 e 9); `docs/superpowers/plans/2026-09-27-nutridebby-backlog.md` (PD-75, PD-124, PD-125 entregues; PD-126 decidido; itens da §2.2 "Fora" e as pendências P-T1 a P-T6); `docs/superpowers/plans/2026-09-27-nutridebby-00-indice.md` (linha do Plano 29); a spec (decisões TN-D59 em diante, §17 com a revisão do plano); `docs/operacao/google-agenda.md`
- Manual do usuário (Docs) e Central de Ajuda: `.sessoes/plano29-propostas-manual-usuario-e-ajuda.md` (molde dos Planos 17 a 19), com os artigos novos (Tarefas, Notas, Formulários para imprimir, Google Agenda) e os que mudam (Ficha/Adicionar, Configurações, Modelos de anamnese, cópia dos dados com `compartilhamentos`); capturas no banco de dev da sessão, nunca produção — as do Google só com o servidor falso (`GOOGLE_BASE_TESTE`); textos de política de privacidade e termo 1.1 vão à orquestradora (P-T3), um texto legal por vez
- E2E completo: `e2e/tarefas.spec.ts`, `e2e/formularios.spec.ts`, `e2e/google-agenda.spec.ts`, `e2e/ficha.spec.ts`, `e2e/agenda.spec.ts`, `e2e/manual.spec.ts`, `e2e/acessibilidade*.spec.ts`

- [ ] **Step 1:** guias e testes (`pnpm vitest run src/modules/ajuda`).
- [ ] **Step 2:** manuais, backlog, índice e spec.
- [ ] **Step 3:** `pnpm test` inteiro (escalonado com as outras sessões), `pnpm lint`, `pnpm typecheck`, E2E completo.
- [ ] **Step 4:** CS-605 combinado com a Debby (2 semanas de Tarefas e, com a P-T1 feita, do Google Agenda), registrado no runbook; P-T4 (folha de avaliação física) conferida com ela.
- [ ] **Step 5:** commit `docs: fechamento do Plano 29 (P29-12)`.

**Revisores:** `guardiao-manual` (obrigatório), `normas-cfn-lgpd` (textos da ajuda sobre o nome no Google e a guarda do papel).

---

## Depois das tarefas (fluxo do CLAUDE.md)

Para cada PR (1, 2, 3 e 4): revisão final do branch (workflow, com `revisor-rls` — ordem dos gatilhos, `staff_only`, isolamento, regra 9, token, travas da conexão, `exportar` —, `normas-cfn-lgpd` — tarefas do titular, formulário, nome no Google, compartilhamentos —, `revisor-interface` — menu, foco, polling, estados, 360 px, os dois temas — e `guardiao-manual` — manual técnico, guias, runbook) → uma onda de correções → `/code-review high` no PR **uma vez** → correções Critical/Important (Minor para o backlog) → re-revisão **só do diff das correções** → `/security-review` (OAuth: `state`, PKCE, cookie, redirecionamento aberto no retorno; token selado; URLs assinadas do PDF; isolamento; log) → merge **só com o OK do dono** (merge = deploy; sem merge das 03h às 07h30 BRT; sem snapshot da Hostinger). Se sobrar Critical/Important confirmado depois da re-revisão, parar e avisar o dono.

Agentes por tarefa: `revisor-rls` (T1a, T1b, T2, T5a, T6, T8a, T8b, T9, T10a), `normas-cfn-lgpd` (T5a, T6, T8b, T9, T10a, T11, T12), `revisor-interface` (T3, T4, T5a, T5b, T7, T8b, T10b, T11), `guardiao-manual` (T5b, T7, T10b — fechamento de cada PR — e T12). A sessão avisa a orquestradora a cada etapa (início, PR aberto, CI verde, revisão, pronto para merge) para o painel do backlog Paridade Dietbox. Antes do merge do PR 3: runbook com a P-T1 pronto e a frase da P-T3 (política de privacidade) entregue à orquestradora — o Google exige a política publicada para pôr o app "Em produção".

---

## Conferência do plano contra o código (17/11/2026)

Feita no worktree `nutridebby-29` (`main` 07756c4 + spec v0.2) e nos worktrees e branches dos Planos 19 a 28. O que a spec não dizia ou dizia de outro jeito, e como o plano trata:

| Achado | Onde no código | Tratamento |
|---|---|---|
| Os jobs agendados usam `tz: 'America/Sao_Paulo'`; a RN-616 dizia "`tz` do servidor" | `src/worker/index.ts:81-258` | Mesmo `tz` dos outros (TN-D68) |
| O bloco de IP `10.9.29.x` já tem `.31`, `.51` e `.61`–`.64` do Plano 15 | `e2e/acessibilidade.spec.ts:443`, `e2e/acessibilidade-painel.spec.ts:27`, `e2e/ia-nutri-paciente.spec.ts:22-24` | Faixa `10.9.29.100`–`.149` (TN-D60) |
| A rede de "anonimizado sem a limpeza" já existe para `patient_cadastro`, dentro de `anonimizarVencidos` | `src/modules/pacientes/lgpd.ts:642-660` | A rede das tarefas segue o mesmo molde, sem job nem fila (TN-D64) |
| A seção da ficha só importa módulos da lista fechada; os títulos das 8 seções do 18 são conferidos | `src/modules/ficha/registro.test.ts:24-78` | `@/modules/tarefas/{constantes,tarefas}` no fim de `IMPORTS_PERMITIDOS`; o título "Tarefas" em `MSG_TAREFAS`, não em `MSG_FICHA.titulos` (T5) |
| `salvarArquivo` já aceita `substitui` (cota pela diferença) e não apaga o substituído | `src/modules/plataforma/armazenamento.ts:83-99` | `apagarArquivo` do anterior depois do retorno (T6, TN-D40) |
| A guarda de origem só varre POST/PUT/PATCH/DELETE | `src/app/api/mesma-origem-rotas.test.ts:29` | As rotas do Google e dos formulários são GET; o retorno se protege pelo `state` e pelo PKCE (T8) |
| O Playwright já sobe o app e o worker com `env` próprio | `playwright.config.ts:21-36` | Terceiro `webServer` com o servidor falso e as variáveis de teste (T10, TN-D65) |
| `emProducao` e `SESSAO_TESTE_MS` são o molde de variável só de teste | `src/env.ts:145,207-220` | `GOOGLE_BASE_TESTE` igual (T8) |
| O Plano 20 põe "Financeiro" dentro de `ITENS_DO_MENU`; o 22 mexe em `DO_HUB`; o 25 troca `ITEM_DUVIDAS` por `ITEM_MENSAGENS` e a assinatura de `itensDoMenu` | branches `plano-20-financeiro`, `plano-22-exames-prescricao`, plano do 25 (T6) | Âncoras por `href` e `ITEM_TAREFAS` fora da lista; no rebase, juntar as opções de `itensDoMenu` (T3) |
| O Plano 27 guarda o questionário em `anamnesis_templates` com `finalidade` | spec do 27, RN-520 | Tipo e FK no PR 1; Fase B só código (T11) |
| O schema tem um arquivo por domínio, e `agenda.ts`/`platform.ts` são disputados por 21, 22, 23 e 25 | `src/db/schema/` | Três arquivos novos; em `platform.ts`, só os dois CHECKs de `stored_files` (TN-D61) |
| Não existe tipo `Enfileirador`; `QueueName` é `keyof typeof QUEUES`; o enfileiramento na transação usa `fromDrizzle(tx, sql)` | `src/jobs/queues.ts:97`, `src/modules/pacientes/exportacao.ts:113-116` | `PgBoss` nas assinaturas; as três filas do Google declaradas na T8a (TN-D79) |
| `signFileUrl` não recebe nome; `/api/arquivos` baixa todo PDF como "documento.pdf" (com teste) | `src/lib/signed-url.ts:16`, `src/app/api/arquivos/route.ts:44`, `route.test.ts:53` | O formulário baixa como "documento.pdf" (TN-D78) |
| `DestinoDoAdicionar` é `{ href } \| { acao }`, sem o id do paciente; o `plano-20-ficha` acrescenta `{ hrefDoPaciente }` | `src/modules/ficha/tipos.ts:28`; branch `plano-20-ficha` (4b05730) | TN-D74 (T5a) |
| A spec do 23 tem guarda de grep de status (R-400) e cria `src/modules/agenda/status.ts` | spec 23, §4.3 e R-400 (`nutridebby-c`, 0f5a4a0) | TN-D73 (T9) |
| A spec do 28 pede `tarefasDoInicioNaTransacao(tx)` e um catálogo de telas por papel | spec 28, RN-585 e RN-590 | TN-D75 (T2, T5b, T7, T8b) |
| O PDF do plano usa `tenants.cor_primaria` | `src/modules/plano-alimentar/plano-pdf-job.ts:66`, `plano-pdf.tsx:42` | Cor na chave (TN-D77) |
| O Plano 21 move `DOBRAS` para `formulas-composicao.ts` e cria `CAMPOS_BIA`, diâmetros e altura do joelho | `nutridebby-21` (46459c9), `antropometria-constantes.ts:12,101`, `formulas-composicao.ts:22` | TN-D83 (T6) |

---

## Coordenação

Conferido com `git diff --name-only 07756c4...<branch>` em 17/11/2026: `plano-19-plano-alimentar-2` e `plano-19-seed-usda` (`nutridebby-b`, 67b21d3), `plano-20-financeiro` (sem worktree; o código do 20 PR 2), `plano-21-avaliacao-fisica` (`nutridebby-21`, 0c7c2a1), `plano-22-exames-prescricao` (`nutridebby-22`, 1da766c), `plano-23-agenda-2` (`nutridebby-c`, 0f5a4a0, em execução), `plano-25-chat-recados` (`nutridebby-25`, fb13aba, só documento), `plano-26-relatorios-recepcionista` (`nutridebby-26`, 3794be9, só documento), `plano-27-questionario-recordatorio-metas` (`nutridebby-27`, 540b395) e `plano-28-site-opinioes-painel` (`nutridebby-28`, 07756c4). Os branches andam: reconferir no começo da T1 (antes do §5) e antes de cada PR.

### Planos 19 a 23

| Onde | Quem | Conflito | Como resolver |
|---|---|---|---|
| `drizzle/` | 19 (0124–0134 no branch), 21 (0124–0125), 22 (0126–0127), 23 (0126–0127) | Números, journal e `when` | §5: o PR 1 gera de novo sobre a `main` do momento; nada reservado; um PR com migration por vez na fila |
| `src/db/schema/platform.ts` (`stored_files_tipo_valido`, `stored_files_dono`) | 21, 23 (e 22 e 25 pelos tipos novos) | CHECKs refeitos | Partir do CHECK da `main` na regeneração e acrescentar `formulario_pdf` no fim; o resto do arquivo não muda |
| `src/db/rls-guard.ts`, `test/isolamento.test.ts` | 19, 21, 22, 23 | Entradas novas | Só acrescentar; nada em `ULTIMAS`, `COM_MAE` ou `IMUTAVEIS`; `PAPEL_DA_FABRICA` ganha uma chave no fim |
| `src/modules/pacientes/{exportacao-job,lgpd}.ts` (+ testes) | 19, 21, 22 | Seções e limpezas novas | Só acrescentar (seção `tarefas` e `compartilhamentos` no fim; o DELETE das tarefas no bloco de limpeza de `anonimizarVencidos`; a rede no começo, depois da de `patient_cadastro`) |
| `src/modules/plataforma/{armazenamento,audit}.ts` | 21, 22 | `TipoDeArquivo`, `ENTIDADE_ROTULO` | Só acrescentar |
| `src/jobs/queues.ts`, `src/worker/index.ts` | 19 (`plano-pdf-2`) | Filas novas | Linhas no **fim**, sem reordenar |
| `src/app/painel/configuracoes/page.tsx` (`CARTOES`) e guia `configuracoes` | 19 (três cartões), 22 (dois), 23 ("Locais de atendimento") | Cartões e versão | Cartões no fim; `configuracoes` + 1 sobre a versão da `main` no rebase, em cada PR do 29 que acrescenta cartão (T7, T8) |
| `src/app/painel/navegacao.ts` (+ teste) | 20 PR 2 ("Financeiro" em `ITENS_DO_MENU`), 22 (`DO_HUB`) | Itens e testes de ordem | `ITEM_TAREFAS` fora da lista e âncoras por `href` (TN-D55); no rebase, os testes de ordem ficam com todos os itens; `DO_HUB` não muda no 29 |
| `src/email/templates.tsx`, `src/email/types.ts` | 20 PR 2, 23 | Modelos novos | Só no fim da união (T10) |
| `src/modules/ajuda/{conteudo.ts,conteudo.test.ts}` | 19, 21, 22, 23 | Guias e versões | Guias novos antes de `configuracoes`; versões + 1 sobre a `main` no rebase; `TSX_FORA` só acrescentar |
| `src/modules/ficha/tipos.ts` e o componente do Adicionar | 20 (`plano-20-ficha`: `{ hrefDoPaciente }`) | O destino "Tarefa" precisa do id | TN-D74: com o 20 "ficha" na `main`, usar o dele; sem ele, a T5a traz a mesma extensão, idêntica; o rebase fica com uma cópia |
| `src/modules/ficha/secoes/index.ts`, `registro.test.ts` | 20 PR 2 (`plano-20-ficha`: seção do Financeiro), 23 (seção "Consultas", `IMPORTS_PERMITIDOS`) | Uma linha cada no fim | Só acrescentar; a seção "Tarefas" fica depois das que já estiverem na `main` |
| `src/modules/pacientes/antropometria-constantes.ts`, `formulas.ts` | 21 (`GRUPOS_DE_CIRCUNFERENCIA`, `DOBRAS` ampliado) | A folha lê as constantes | `folhaDeAvaliacao` importa as constantes; se o 21 entrar antes da T6, ler `GRUPOS_DE_CIRCUNFERENCIA` (com lados D/E, sem as legadas) e o teste "toda constante entra" cobre os grupos, as 9 `DOBRAS` de `formulas-composicao.ts`, os diâmetros e a altura do joelho, sem a bioimpedância (TN-D83); se entrar depois, o 21 ajusta `folha-avaliacao.ts` no rebase dele (aviso pela orquestradora) |
| `appointments.local_id`, `solicitada`, `locais_atendimento` | 23 | O evento usa local e pedido | `montarEvento` com e sem o 23 (teste das chaves nos dois); a leitura do local no contexto `worker`, nunca `link_sala`; status por `src/modules/agenda/status.ts` e os dois arquivos na tabela da R-400; `solicitada` por decisão de rebase (TN-D73) |
| `scripts/e2e-seed.ts`, `e2e/painel-rotas.ts`, `e2e/painel.ts`, `e2e/acessibilidade-painel.spec.ts`, `playwright.config.ts` | 19, 21, 22, 23 | Rotas, sementes, ids | Só acrescentar; IPs `10.9.29.100`–`.149`; o `webServer` do servidor falso no fim da lista |
| `docs/manual-tecnico/{02,05,06}` | 19 a 23 | Seções novas | Seções no fim; rebase |

### Planos 25 a 28

| Onde | Quem | Conflito | Como resolver |
|---|---|---|---|
| `navegacao.ts`, `layout.tsx`, `cabecalho.tsx`, `menu-painel.tsx` | 25 (`ITEM_MENSAGENS` e `itensDoMenu({ exames, mensagens })`), 26 (menu por papel, "Relatórios", layout da recepção) | Assinatura de `itensDoMenu` e props de contador | Quem entrar depois junta as opções (`{ exames, mensagens, tarefas, papel }`); a âncora das mensagens por `href` antes de `/painel/conteudos`; com o 26, `contarTarefasDoDia` e `ITEM_TAREFAS` só no papel `nutri` |
| `app_enable_tenant_rls` (ganha `recepcao_negada`), `FUNCOES_COM_PAPEL`, `ROTAS_DA_RECEPCAO` | 26 | Tabelas, gatilhos e rotas novas | Ver Global Constraints ("Recepção"). Aviso à sessão do 26 pela orquestradora: cinco gatilhos novos, todos com o passo 2 devolvendo `NEW` à `recepcao` |
| `anamnesis_templates.finalidade`, `listarModelosUsaveis` | 27 | Formulários de anamnese e de questionário | Sem o 27, `listarModelosUsaveis` como está; com o 27, filtra `anamnese` sozinho e a T11 acrescenta o questionário |
| Painel inicial e busca geral | 28 | O 28 lê as tarefas; catálogo de telas | Contrato `tarefasDoInicio(ctx)` e `tarefasDoInicioNaTransacao(tx, fuso, agora)` (RN-585 do 28) em `src/modules/tarefas/tarefas.ts` (T2), estável desde o PR 1; `TELAS_DO_PAINEL` (RN-590 do 28): quem entrar depois acrescenta Tarefas e Notas (PR 1, T5b), Formulários para imprimir (PR 2, T7) e Google Agenda (PR 3, T8b), só `nutri` (TN-D75); a busca do 28 não busca notas nem detalhes de tarefa (spec §13) |
| `drizzle/`, `rls-guard.ts`, `isolamento.test.ts`, `exportacao-job.ts`, `lgpd.ts`, `templates.tsx`, `queues.ts`, `worker/index.ts`, `conteudo.ts`, `CLAUDE.md` | 25, 26, 27, 28 | Os mesmos arquivos disputados | Só acrescentar; §5 na fila de migrations |
| Textos legais | 25 a 28 | — | O 29 não muda texto legal (C-607); P-T3 (política de privacidade com o Google) e o termo do paciente 1.1 pela orquestradora, um por vez |

**Ordem no trem (a orquestradora decide):** o PR 1 do 29 entra na fila de migrations como qualquer PR com migration, na ordem em que ficar pronto, depois dos PRs 1 dos Planos 21, 22 e 23 que já estiverem na fila; os PRs 2 e 3 do 29 (sem migration) entram no trem de CI logo depois do merge do PR 1, em qualquer ordem, e de preferência **depois** do 20 PR 2 e do 25 PR 2 (que mexem em `navegacao.ts`), para o rebase do menu acontecer uma vez; o PR 4 espera o 27. Cada PR faz rebase e roda o CI depois do deploy do anterior.

---

## Decisões

### Decisões da spec que este plano usa

TN-D1 a TN-D58 (spec §14.1 e §14.1a), todas. As que mudam a forma das tarefas: TN-D1 (três PRs mais a Fase B: "Ordem de entrega"), TN-D9 e TN-D10 (varredura e id determinístico: T9), TN-D11 (token: T8), TN-D13 (sem recriar a agenda: T10), TN-D14 (`exportar` por envio com nome: T9), TN-D15 (Indisponível: T8), TN-D19 e TN-D41 (tarefas do titular: T5), TN-D22 e TN-D55 (menu: T3), TN-D24 e TN-D43 (seção da ficha: T5), TN-D26 a TN-D29, TN-D40, TN-D46, TN-D48 a TN-D50 (formulários: T6, T7, T11), TN-D38 (`<a>` no Conectar: T8), TN-D39 (ordem dos gatilhos: T1), TN-D42 (`auditRead` na tela: T2), TN-D44 (travas da conexão: T8 a T10), TN-D45 (regra 1: T8), TN-D47 e TN-D52 (nome: T8, T9), TN-D51 (foco e nomes acessíveis: T3, T4, T7, T8), TN-D53 (desconexão sem estado final: T10), TN-D54 (servidor falso: T10), TN-D56 (prazo da rodada: T9), TN-D57 e TN-D58 (notas: T4).

### Decisões novas deste plano (vão para a spec na T12)

| ID | Decisão | Porquê |
|---|---|---|
| TN-D59 | **O código do Plano 29 roda numa sessão de código (A, B ou C) escolhida pela orquestradora**; o worktree `../nutridebby-29` (só documento) sai antes, com OK do dono | O `sessao-paralela.sh` só conhece `a`, `b` e `c`, com porta e banco próprios (§3), e o git não deixa o mesmo branch em dois worktrees (molde AG-D46 do 23) |
| TN-D60 | **Bloco de IP do E2E `10.9.29.100`–`.149`** | O sufixo do plano é 29, mas `.31`, `.51` e `.61`–`.64` já são do Plano 15; a faixa alta está livre em todos os worktrees em 17/11/2026 |
| TN-D61 | **Schema em três arquivos novos** (`tarefas.ts`, `formularios.ts`, `google-agenda.ts`), com uma linha cada no fim de `schema/index.ts`; em `platform.ts`, só os dois CHECKs de `stored_files` | `agenda.ts` e `platform.ts` são disputados por 21, 22, 23 e 25; arquivo novo não conflita |
| TN-D62 | **T1 em T1a (schema, RLS, listas) e T1b (gatilhos)**, num PR só | Cinco gatilhos com regras por papel são grandes demais para um ciclo de revisão; o `revisor-rls` recebe uma peça por vez (molde AG-D69) |
| TN-D63 | **Guias novos nascem com a tela** (`tarefas` na T3, `formularios` na T7, `google-agenda` na T8), antes de `configuracoes` em `GUIAS`; **cada guia existente sobe uma vez por PR que muda a tela dele** (`boas-vindas` na T3, `inicio-paciente` na T5, `modelos` e `configuracoes` na T7, `configuracoes` de novo na T8, `formularios` na T11) | `conteudo.test.ts` exige guia para toda página no mesmo commit; cada PR vai a produção sozinho, e quem já viu o tour precisa revê-lo quando a tela muda. Subir só no fechamento deixaria PRs em produção com o tour antigo |
| TN-D64 | **A rede das tarefas de titular anonimizado roda no começo de `anonimizarVencidos`** (molde da rede de `patient_cadastro`, `lgpd.ts:642-660`), sem job nem fila nova | O job `retencao-lgpd` já roda todo dia às 04h; uma fila nova mexeria em `worker/index.ts` sem necessidade |
| TN-D65 | **Servidor falso do Google como terceiro `webServer` do Playwright**, com `GOOGLE_OAUTH_CLIENT_ID`/`_SECRET` falsos e `GOOGLE_BASE_TESTE` só no `env` do app e do worker de E2E | Sobe e desce com o E2E, sem tocar o `.env` das sessões; `emProducao` impede o uso fora de localhost |
| TN-D66 | **Fase B (questionário) como PR 4 com portão no Plano 27**; o fechamento (T12) não espera por ela | O CHECK e a FK já estão no PR 1 (TN-D49); só falta código que depende de funções do 27 |
| TN-D67 | **Runbook `docs/operacao/google-agenda.md`** desde a T8, com a P-T1 em passos, a volta atrás e o que fazer com "Indisponível" | A P-T1 é do dono, no console do Google e no Easypanel; o passo a passo e a URL de retorno precisam estar escritos antes do merge do PR 3 |
| TN-D68 | **Jobs com `tz: 'America/Sao_Paulo'`**, como todos os de `src/worker/index.ts` (a RN-616 dizia "`tz` do servidor") | Consistência; para `*/2 * * * *` não muda nada (a frase da RN-616 já foi corrigida na spec v0.2) |
| TN-D69 | **(Revista na revisão do plano; na spec v0.3, §14.1b.)** No retorno, o estado da conexão é lido **antes** de criar a agenda; recusado (`conta`, `ocupado`), nada é criado e **nenhum `revoke`** é feito; na corrida, só a agenda criada naquela requisição é apagada | O `revoke` do Google retira o acesso inteiro da conta: revogar o token recusado derrubaria a conexão ativa da mesma conta (duas abas, conta compartilhada do consultório, outro consultório). O acesso concedido e não usado fica sob o controle da dona da conta |
| TN-D70 | **Na reconexão, a agenda antiga é reaproveitada se ainda existir** (`calendars.get` 200 na conta conectada); senão, cria outra | `token_revogado` com a mesma conta não apagou a agenda: recriar duplicaria a "NutriDebby — Consultas" no Google da nutricionista |

### Decisões da revisão do plano (já na spec v0.3, §14.1b, com o porquê)

| ID | Decisão | Tarefa |
|---|---|---|
| TN-D71 | Intenção gravada antes do insert/patch (`conteudo_hash` nulo) com o `exportar`; hash depois da chamada | T1a (coluna anulável), T9 |
| TN-D72 | Escritas em tarefa de titular bloqueado ou anonimizado recusadas no módulo (`FOR UPDATE` com a visibilidade) e no gatilho (UPDATE e DELETE pelo `OLD.patient_id`) | T1b, T2 |
| TN-D73 | Status das consultas pelo módulo do 23 e os dois arquivos na tabela da R-400; `solicitada` por rebase | T9 |
| TN-D74 | Destino "Tarefa" por `{ hrefDoPaciente }` do 20; sem ele na `main`, a mesma extensão, idêntica | T5a |
| TN-D75 | `tarefasDoInicioNaTransacao` e as telas novas em `TELAS_DO_PAINEL` (só `nutri`) | T2, T5b, T7, T8b |
| TN-D76 | Filtro e legenda "Google Agenda" na agenda não entram | T12 (backlog) |
| TN-D77 | Chave com `cor_primaria`; `updated_at` por `toISOString()` de um `Date` do Drizzle nos dois lados | T6 |
| TN-D78 | Download como "documento.pdf" | T7 |
| TN-D79 | Filas `google-agenda-varredura`, `google-agenda` e `google-agenda-desconectar` na T8a; `unschedule` sem credenciais | T8a, T9 |
| TN-D80 | Regra de `falhando_desde` | T9, T8b (tela) |
| TN-D81 | T5, T8 e T10 em duas subtarefas | — |
| TN-D82 | Reconexão com outra conta desliga o nome e renova `conectado_em` | T1b, T8a, T8b |
| TN-D83 | Folha com diâmetros e altura do joelho do 21, sem bioimpedância | T6 |
| TN-D84 | Sem desconexão automática na suspensão nem na saída da nutricionista; runbook e guia | T8b, T10b |
| TN-D85 | Access token renovado fora de transação | T8a |

---

## Revisão do plano

Painel de 17/11/2026 sobre a versão anterior deste plano: `revisor-rls` (0 Critical, 3 Important, 11 Minor) e crítica de completude (0 Critical, 11 Important, 18 Minor). Cada achado foi conferido no código do worktree `nutridebby-29` (`main` 07756c4) e nos worktrees e branches dos Planos 20, 21, 23 e 28; o que muda regra foi também para a spec (v0.3, §14.1b e §17.4).

### `revisor-rls`

| Achado | Conferido | Situação e onde |
|---|---|---|
| I1 — envio registrado só depois da chamada: evento órfão no Google e transferência sem `exportar` | Desenho da RN-616/RN-632; a diferença só apagava eventos com linha na tabela | **Entrou** (TN-D71): intenção com `conteudo_hash` nulo e `exportar` antes da chamada; T1a (coluna anulável), T9 (ordem e os dois testes pedidos); spec RN-616, RN-617, RN-632, §9.5 |
| I2 — bloqueio só nas leituras; concluir, editar e excluir livres | §9.1 (o DELETE não passava pelo gatilho; o gatilho só conferia o `patient_id` novo) | **Entrou** (TN-D72): T2 (escritas `FOR UPDATE` com `tarefaVisivel`, três testes), T1b (gatilho BEFORE INSERT OR UPDATE OR DELETE, ramo `nutri` pelo `OLD.patient_id`); spec RN-604, RN-612, §9.1, P-T6 (a) |
| I3 — revogar no retorno recusado derruba a conexão ativa da mesma conta | RN-620 já admitia que o `revoke` retira o acesso inteiro | **Entrou em parte** (TN-D69 revista): estado lido antes do `calendars.insert` e teste "retorno em `conta` não chama `/revoke`" (T8a). **Descartado:** revogar quando o e-mail difere — a conta diferente pode estar conectada em **outro** consultório (o mesmo cenário da RN-620), e o retorno não pode consultar outro tenant (regra 1); então nenhum retorno recusado revoga |
| Minor 1 — limpeza anulando `pdf_path` em linha `pronto` dá 23514 | CHECK `formularios_impressao_pdf` (T1) | **Entrou**: T6 (apaga a linha e depois o arquivo); spec RN-627, §9.3 |
| Minor 2 — `pedirFormulario` não confere o modelo | `buscarModeloUsavel` em `anamnese.ts:75` | **Entrou**: T6 e teste; spec RN-622 |
| Minor 3 — `pedido_em` e `enviar_nome` escolhidos pela `nutri` | §9.3, §9.4 | **Entrou**: gatilhos (T1b) e testes; spec §9.3, §9.4 |
| Minor 4 — reconexão com outra conta Google | §9.4 (`conectado_em` fixo), RN-615 | **Entrou** (TN-D82): nome desligado, `conectado_em` renovado, texto `MSG_GOOGLE.outraConta`, runbook; texto ao `normas-cfn-lgpd` na T8b |
| Minor 5 — `accessToken(tx, …)` faz HTTP dentro da transação | Interface da T8 | **Entrou** (TN-D85): `accessToken(db, tenantId, …)`, teste do pool |
| Minor 6 — filas criadas depois de usadas; `Enfileirador` não existe | `queues.ts:97` (`QueueName`), `exportacao.ts:113-116` | **Entrou** (TN-D79): três filas na T8a; `PgBoss` + `fromDrizzle` nas Global Constraints |
| Minor 7 — funções do worker sem `tenantId` | FORCE RLS devolve 0 sem erro | **Entrou**: Global Constraints e testes com dois tenants (T6, T9) |
| Minor 8 — serialização da data na chave | — | **Entrou** (TN-D77): T6 e teste app × worker |
| Minor 9 — banco de dev sem os gatilhos da T1b | O `db:migrate` não reaplica migration registrada | **Entrou**: T1 Step 4 (recriar o banco com OK do dono) |
| Minor 10 — anterior lido antes da trava | — | **Entrou**: o `registrar` devolve o `pdf_path` lido sob a trava (T6, teste); spec RN-623 |
| Minor 11 — nome `apagarCadastrosDosAnonimizados`; linha redundante em `SO_APAGA.patients` | `lgpd.ts:647`; `naOrdemDeExclusao` (`isolamento.test.ts:285`) apaga `tarefas` antes de `patients` | **Entrou**: nome corrigido (T5a); linha tirada de T1, Coordenação e spec §9.1/§9.7 |

### Crítica de completude — Important

| Achado | Conferido | Situação e onde |
|---|---|---|
| 1 — guarda de status do Plano 23 (R-400) | spec 23, §4.3 e R-400 (`nutridebby-c`, 0f5a4a0; `status.ts` ainda não existe no branch) | **Entrou** (TN-D73): Global Constraints, T9 (`STATUS_NO_GOOGLE`, `switch` exaustivo), Coordenação; spec RN-613, §13 |
| 2 — destino do "Adicionar > Tarefa" sem o id | `ficha/tipos.ts:28` na `main`; `plano-20-ficha` com `{ hrefDoPaciente }` | **Entrou** (TN-D74): T5a, Coordenação; spec RN-608, §4.2, §13 |
| 3 — contratos do Plano 28 (`tarefasDoInicioNaTransacao`, `TELAS_DO_PAINEL`) | spec 28, RN-585, RN-590 e §13 | **Entrou** (TN-D75): T2 (variante e teste), T5b/T7/T8b (catálogo, com o 28 na `main`), Coordenação; spec RN-609, §13 |
| 4 — filtro e legenda "Google Agenda" herdados do 23 | spec 23, §2.2 ("Google Agenda (PD-75), filtro e legenda") | **Entrou** (TN-D76): spec §2.2 "Fora", §13; backlog na T12 |
| 5 — chave sem `cor_primaria` | `plano-pdf-job.ts:66`, `plano-pdf.tsx:42` | **Entrou** (TN-D77): T6 (interface e teste); spec RN-622, US-603 |
| 6 — nome sugerido do arquivo inviável | `signed-url.ts:16`; `api/arquivos/route.ts:44` e `route.test.ts:53` | **Entrou** (TN-D78): "documento.pdf", rota compartilhada intacta; T7; spec RN-626, §4.1; backlog |
| 7 — fila do job agendado, `unschedule`, nome do job | `queues.ts`; `worker/index.ts:225` (`expirar-plano-pdf`) | **Entrou** (TN-D79): T8a (filas), T9 (`unschedule`, handlers conferem, teste); spec RN-616 e RN-629 com os nomes |
| 8 — regra de `falhando_desde` sem definição nem teste | RN-619 | **Entrou** (TN-D80): spec RN-616, RN-619, US-609; T9 (teste falha → sucesso → falha) e T8b (estado na página) |
| 9 — T8 e T10 grandes demais (T5 no limite) | — | **Entrou** (TN-D81): T5a/T5b, T8a/T8b, T10a/T10b |
| 10 — RNF-603, R-610 e RNF-602 sem tarefa | `test/carga/seed.ts`, `docs/operacao/carga.md` | **Entrou**: carga na T5b; RNF-602 na T6. **Em parte:** o RNF-602 fala de p95; o teste mede uma geração (< 30 s) e o tempo vai para o manual técnico, sem pilha de carga para PDF |
| 11 — manuais e textos esquecidos | `docs/manual-tecnico/` tem os caps. 03, 07 e 08; tabela "Textos de interface" em `2026-09-27-nutridebby-mvp-historias.md`; propostas dos Planos 17 a 19 em `.sessoes/` | **Entrou**: T5b, T10b, T12, Estrutura de arquivos; spec §2.1 (TN-07), §15 (PM-T13) |

### Crítica de completude — Minor

| Achado | Situação e onde |
|---|---|
| Regras sem teste (RN-601, RN-613, RN-614, RN-615/TN-D36, RN-618, RN-627, RN-635, RN-600/RN-606 no layout, US-613, RNF-607) | **Entrou**: T2 (espaços), T3 (`layout.test.ts`, recepção), T7 (arquivado), T8b (recepção, `nome-form` sem JS), T9 (limite da janela, `realizada`/`faltou`, `location` sem o 23, nome social, patch com todas as chaves, arquivado com nome) |
| CS-601 "para cada caminho" | **Entrou** reescrito: cenários representativos e um de SQL direto, que prova que o caminho não importa (spec CS-601, T9) |
| Textos faltando na §6.2 | **Entrou**: `MSG_TAREFAS.criadaEm`, `abas`, `erroGeral`; `MSG_NOTAS.nova`, `erroGeral`; "Último envio: ainda não houve"; `MSG_GOOGLE.secoes`, `outraConta`; rótulo `google_agenda` |
| Guia da tela do 27 na T11 | **Entrou**: T11 |
| Plano 21 (diâmetros, altura do joelho, BIA, `DOBRAS` movida) | **Entrou** (TN-D83): T6, Coordenação; spec RN-628, §13 |
| Variáveis em `.env.example` | **Entrou**: T8a |
| Cookie `__Host-` com `Secure` em localhost | **Entrou** como premissa registrada (T8a) e conferida no E2E (T10b) |
| Suspensão e saída da nutricionista | **Entrou em parte** (TN-D84): runbook, guia e P-T2 (d). **Descartado:** desconectar sozinho na suspensão ou no fim do contrato — apagar a agenda no Google é irreversível e a suspensão pode ser revertida; a suspensão já para o envio (RN-630) |
| `ROTULO_MAX_SECAO` sobrando | **Entrou**: tirado da T2 |
| Bloqueio sem local (23) | **Entrou**: spec §13 |
| Função de tarefas do Dietbox | **Entrou em parte**: spec §2.2 cita atribuição e lembrete com a TN-D21 e a TN-D25; sem descrever a função do Dietbox, que as sessões não navegam e que não tem documentação pública conferida |
