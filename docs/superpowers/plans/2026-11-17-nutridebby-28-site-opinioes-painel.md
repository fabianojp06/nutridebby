# Plano 28 — Site profissional, opiniões, painel inicial e busca — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a nutricionista publica um site profissional em `/n/<slug>` (foto, apresentação, áreas de atuação, formação, contatos, redes e, com o 23, onde atende), num de três estilos, sem promessa nem resultado; os pacientes atendidos dão a opinião pelo app, com autorização expressa para publicar, e ela publica, não publica, responde e vê as estatísticas; o Início vira um registro de cartões que os outros planos estendem com uma linha; e um campo "Buscar" no cabeçalho acha pacientes, telas, conteúdos e modelos sem rastro de leitura de prontuário.

**Architecture:** três PRs. **PR 1 (sem migration):** registro `CARTOES_DO_INICIO` em `src/modules/inicio/` lido na transação única do `lerInicio`, e a busca (`src/modules/busca/`: catálogo `TELAS_DO_PAINEL` em código, fontes por `withTenant`, API `no-store` de chaves fechadas, combobox ARIA 1.2 no cabeçalho e `/painel/busca` sem JS). **PR 2 (com migration):** tabelas `site_profissional` (`staff_only` + `select` do `publico` só da linha publicada, RESTRICTIVE `site_so_publicado_ao_publico`) e `opinioes` (`patient_rls`, auditoria, escrita do paciente pelo gatilho `opinioes_regras`, eventos de consentimento no `audit_log` pelo gatilho `opinioes_eventos`, apagar só pelo paciente ou com o titular bloqueado/anonimizado); o `publico` lê opiniões só por funções `SECURITY DEFINER` de projeção (molde 0083); foto pelo tipo `site_foto` (regra 9); editor, página pública, prévia, portal e painel das opiniões; LGPD (exportação, exclusão atendida, anonimização e rede). **PR 3 (Fase B, fatiado):** "Onde atendo" (23), busca da recepção (26), cartões "Mensagens" (25) e "Tarefas de hoje" (29), telas novas no catálogo — cada fatia quando o plano dono estiver na `main`.

**Tech Stack:** Node 24 · Next.js 16 (App Router; ler `node_modules/next/dist/docs/` antes de rotas, layouts, Server Actions, Route Handlers e `generateMetadata`) · Drizzle · PostgreSQL 16 (RLS) · Better Auth · Vitest + Testcontainers · Playwright · axe.

**Spec:** `docs/superpowers/specs/2026-11-17-nutridebby-28-site-opinioes-painel-design.md` **v0.3** (painel de revisão da spec aplicado: revisor-rls, normas-cfn-lgpd e revisor-interface, §17.1–17.2; revisão do plano aplicada: revisor-rls e crítico de completude, §17.3; decisões SP-D1 a SP-D52 na spec e SP-D53 a SP-D77 neste plano). Backlog Paridade Dietbox, onda 4: PD-120, PD-121, PD-122, PD-123. Plano conferido contra a `main` 07756c4 e os worktrees dos Planos 19 a 29 em 17/11/2026 ("Conferência" no fim). As decisões novas deste plano continuam a numeração da spec (SP-D53 em diante) e vão para a spec na T11.

## Ambiente da sessão

| Item | Valor |
|---|---|
| Worktree de código | o da sessão que a orquestradora designar (`../nutridebby-a`, `-b` ou `-c`, `docs/operacao/sessoes-paralelas.md` §3) quando ela fechar a sessão anterior. O worktree `../nutridebby-28` (branch `plano-28-site-opinioes-painel`) é só de documento: removido antes de abrir a sessão de código, com OK do dono (SP-D53) |
| Branch | `plano-28-site-opinioes-painel` (spec e plano; base `origin/main` 07756c4). PR 1 em `plano-28-pr1-inicio-busca`, PR 2 em `plano-28-pr2-site-opinioes`, fatias da Fase B em `plano-28-fase-b-<fatia>` (ver "Ordem de entrega") |
| Porta / banco | os da sessão (3101/`nutri_dev_a`, 3102/`nutri_dev_b` ou 3103/`nutri_dev_c`); `pnpm exec next dev -p 310x` (nunca `pnpm dev`, que fixa a 3100) |
| Preparar | `scripts/sessao-paralela.sh <x> plano-28-site-opinioes-painel` (worktree, `.env.local`, banco, `pnpm install --frozen-lockfile`, `pnpm db:migrate`) |
| Variáveis | nenhuma `DATABASE_URL`, `DATABASE_URL_MIGRATOR`, `APP_URL` ou `DATA_DIR` exportada; conferir só os nomes: `env \| cut -d= -f1 \| grep -E '^(DATABASE_URL\|APP_URL\|DATA_DIR)'` |
| Olhar o banco | `docker compose -f ../nutridebby/docker-compose.dev.yml exec db psql -U nutri_owner -d nutri_dev_<x>` (o MCP `postgres-dev` aponta para o banco do principal; **nunca** produção, regra 5) |
| E2E | `pnpm e2e:seed && pnpm build && APP_URL=http://localhost:310x pnpm test:e2e <spec>`; parar o `pnpm worker` da sessão antes; **um E2E de cada vez entre as sessões** (Mailpit único). Bloco de IP **`10.9.28.100`–`.139`** (o `10.9.28.26` já é do Plano 14B-1, `e2e/ia-modelos.spec.ts:5`; SP-D54) |
| Vitest | `pnpm vitest run <arquivos>` sobe o próprio Postgres (Testcontainers); escalonar com as outras sessões |

Proibido nesta sessão: tocar produção (nem leitura), `docker service update`, push e merge sem o OK do dono (a orquestradora conduz), editar outros worktrees, `nutri-backup.sh`, subagente consultando banco de produção.

## Global Constraints

- Regras 1, 2, 3, 7, 8 e 9 do `CLAUDE.md`. Toda consulta a tabela com `tenant_id` por `withTenant(ctx, fn)`; o admin nunca consulta; as funções do painel conferem `ctx.role === 'nutri'` e lançam `Error('site: só a sessão nutri')` **antes** de abrir a transação (RN-560); `ctx` com `actorUserId` e `ip`. A busca é a única com ramo por papel (RN-596).
- **Migrations:** só no PR 2 — uma gerada (`pnpm db:generate --name site_opinioes`, **sem edição à mão**: o DROP/ADD dos CHECKs `stored_files_tipo_valido` e `stored_files_dono` sai do schema, como nas outras migrations; SP-D64) e uma custom (`pnpm drizzle-kit generate --custom --name rls_site_opinioes`), com `DATABASE_URL_MIGRATOR` (regra 7). Número = o que o `db:generate` der sobre a `main` do momento; **nada reservado**. Antes de abrir o PR 2 (e de novo se outro PR com migration entrar antes): `sessoes-paralelas.md` §5, passos 1 a 8 — guardar a custom; rebase em `origin/main`; apagar as duas e voltar o journal ao da `main`; em `src/db/schema/platform.ts`, partir dos CHECKs da `main` do momento (o 25 acrescenta `chat_anexo*`, o 29 `formulario_pdf`) com `'site_foto'` no fim; `db:generate` de novo; recriar a custom colando o SQL guardado; se o 26 PR 2 já estiver na `main`, acrescentar as entradas de `FUNCOES_COM_PAPEL` (spec §9.6); conferir `idx`, `prevId`, `pnpm drizzle-kit check` e `grep -rn "<número antigo>" src test docs CLAUDE.md`; recriar o banco da sessão (com OK do dono); `pnpm vitest run src/db/rls-guard.test.ts src/db/audit-guard.test.ts test/isolamento.test.ts src/db/migrate.test.ts src/db/migrate-owner.test.ts src/modules/site/banco.test.ts`.
- **Expansão, nunca contração** (RNF-566): tabelas novas, tipo novo em `stored_files` só acrescentado. A imagem anterior ao PR 2 roda sobre o banco novo (a página pública dela ignora `site_profissional`; a anonimização dela não apaga opiniões — a rede de segurança da T9a apaga depois).
- **Sem fila nova e sem mexer em `src/worker/index.ts` nem em `src/jobs/queues.ts`** (C-562). A rede de segurança roda dentro de `anonimizarVencidos` (job de retenção que já existe).
- **Privacidade (regra 3, RNF-564, RNF-567):** o termo da busca, nomes de paciente, comentários e respostas nunca em log, Sentry ou mensagem de erro; erro loga só o nome do erro e o código — **cada ação do site e das opiniões tem um teste com erro forçado que procura o texto digitado no log capturado** (T5, T7, T8), como a busca (T2). A busca e as leituras das opiniões no painel (lista, estatísticas, prévia) não chamam `auditRead` (C-569, RN-598) — e isso vai escrito na regra 8 do `CLAUDE.md`. O Início mantém o `auditarDiarioUmaVezNoDia` da "Próxima consulta" (RN-586, SP-D62).
- **Recepção (Plano 26):** se o 26 estiver na `main` quando cada PR do 28 fizer o rebase, a T1 preserva o ramo `InicioDaRecepcao` de `src/app/painel/page.tsx`, a T3 passa a `busca` ao cabeçalho só com `role === 'nutri'` (SP-D70) e a T4 decide as funções novas em `FUNCOES_COM_PAPEL` (spec §9.6); `findRecepcaoViolations` e `findPapelEmFuncoesViolations` entram no Step 4 da T4.
- **Arquivos (regra 9):** a foto só por `trocarFotoDoSite`/`removerFotoDoSite` (`salvarArquivo` com o ponteiro no `registrar`; `apagarArquivo` com o `naMesmaTransacao`), servida só por `signFileUrl`.
- **Nada do site, das opiniões ou da busca na IA** (RN-597): `src/modules/ia/**` não importa `src/modules/site/**`, `src/modules/busca/**` nem `src/modules/inicio/**`; `src/modules/ia/campos-enviados.test.ts` verde sem mudança.
- **Textos** em pt-BR, **exatos** da spec §6.2, em `MSG_SITE`, `MSG_OPINIOES`, `MSG_OPINIAO_PACIENTE`, `MSG_BUSCA` e `MSG_INICIO_CARTOES`. Rótulos citados entre aspas nos guias existem num `.tsx` ou numa pasta de `TSX_FORA` (`src/modules/site`, `src/modules/busca`, `src/modules/inicio` entram na T3/T5).
- **Guia junto com a página** (`src/modules/ajuda/conteudo.test.ts`, "tem guia ou está em SEM_AJUDA"): a tarefa que cria um `page.tsx` em `/painel/*` cria o guia (ou a entrada em `SEM_AJUDA`) na mesma tarefa; a versão + 1 dos guias que mudam fica no fechamento de cada PR.
- **Rotas novas do painel** entram em `e2e/painel-rotas.ts` na mesma tarefa (um caminho por `page.tsx`, `rotas-axe.test.ts`).
- **Cores só por token** (`src/app/painel/cores.test.ts`): `src/app/n` entra em `PASTAS` na T6a; a exceção `bg-white` do Início muda de chave na T1.
- **Arquivos disputados** (`sessoes-paralelas.md` §6) — **só acrescentar**, no fim da lista, do objeto ou do bloco, no formato da `main` no rebase: `src/db/rls-guard.ts`, `src/db/audit-guard.ts`, `test/isolamento.test.ts`, `CLAUDE.md`, `src/db/schema/*`, `src/modules/plataforma/{armazenamento,audit}.ts`, `src/app/painel/navegacao.ts`, `src/app/painel/cabecalho.tsx`, `src/app/painel/configuracoes/page.tsx` (`CARTOES`), `src/app/p/navegacao.ts`, `src/modules/portal/mural-regras.ts`, `src/modules/pacientes/{lgpd,exportacao-job}.ts`, `scripts/e2e-seed.ts`, `e2e/painel-rotas.ts`, `e2e/acessibilidade*.spec.ts`, `src/modules/ajuda/{conteudo,portal}.ts` (e testes), `src/app/painel/cores.test.ts`, `test/carga/*`, `docs/manual-tecnico/`, `.claude/agent-memory/**`.
- **`CLAUDE.md` no rebase:** cada regra é uma linha física; ficar com a linha da `main` e reacrescentar só a frase "Plano 28" no fim das regras 2, 8 e 9; conferir `grep -c "Plano 2[0-9]" CLAUDE.md` antes e depois (não pode cair).

## Review Focus

1. **RLS e o `publico`** — `site_profissional` só a linha publicada ao `publico` (RESTRICTIVE fora do prefixo, SP-D50), nunca ao paciente (`staff_only`); `opinioes` negada ao `publico` e à `conta`; as três funções `SECURITY DEFINER` (troca de papel, filtro à mão por tenant, contexto restaurado, `search_path`, `REVOKE`/`GRANT`, chaves fechadas, filtro de titular com acesso ao portal). Provadas em `src/db/migrate-owner.test.ts` (dono `NOBYPASSRLS`). T4.
2. **Gatilho `opinioes_regras`** — papel decidido antes de qualquer leitura (`RETURN NEW` para a RLS recusar tenant, paciente e papéis alheios), `NOT FOUND` = recusa, elegibilidade só no INSERT, retirar/alterar/apagar sem portão (SP-D41), colunas por papel, `versao`, datas forçadas. T4.
3. **Prova do consentimento** — `opinioes_eventos` grava os quatro eventos no `audit_log` em todo caminho, com `patient_id` (SP-D46, SP-D63), e eles aparecem no Histórico de acessos com rótulo próprio; a retirada grava só "retirou" e não apaga o histórico. T4, T7, T8.
4. **Corrida da moderação** — `FOR UPDATE` + `versao` + sinais sobre a linha travada (SP-D47); teste com duas conexões. T8.
5. **LGPD do titular** — exclusão atendida apaga na mesma transação depois do bloqueio; anonimização; rede de segurança; `dados.json`; `opinioes_sem_apagar` por estado (SP-D48). T4, T9a.
6. **Busca sem rastro** — nenhum `audit_log`, nenhum termo em log; sem bloqueado, anonimizado, plano de paciente ou outro tenant; chaves fechadas; `no-store`. T2.
7. **Início numa transação** — todos os `ler` sobre o mesmo `tx`; ids, `data-guia` e ordem de hoje preservados; a leitura auditada do diário da "Próxima consulta" continua (uma por paciente por dia). T1.
8. **Acessibilidade** — combobox ARIA 1.2 sem atalho de uma tecla; regiões vivas; foco depois das ações; estilos do site AA nos dois modos; 320 px sem rolagem. T3, T5–T8, T9b.

## Ordem de entrega

| PR | Tarefas | Quando | Por quê |
|---|---|---|---|
| **PR 1 — Início por registro + busca** | T1, T2, T3 | **Sem migration** (não entra na fila de migrations, só no trem de CI). Depois do PR do 23 que mexe no Início (hoje o 23 PR 3: cartões "Solicitações" e "Aniversariantes de hoje"); se o 23 atrasar, a orquestradora pode inverter, e o 23 acrescenta as duas linhas do registro no rebase dele (SP-D55) | O registro reduz os conflitos seguintes no Início a uma linha; a busca não depende de banco novo |
| **PR 2 — Site e opiniões** | T4 (4a, 4b, 4c), T5, T6a, T6b, T7, T8, T9a, T9b | Na **fila de migrations** (uma por vez), depois do PR 3 do 23 (o último que mexe em `src/app/n/[slug]/*` e no `agendar-form.tsx`) e depois de todo PR com migration já na fila | Tabelas, gatilhos, funções, telas e LGPD; a T4 é revisada pelo `revisor-rls` antes das telas |
| **PR 3 — Fase B** (fatias) | T10a "Onde atendo" · T10b busca da recepção · T10c cartões "Mensagens"/"Tarefas de hoje" · T10d telas novas no catálogo | Cada fatia num PR pequeno **sem migration**, quando o plano dono estiver na `main`: T10a com o 23 PR 1 (`app_locais_para_agendamento`) e o PR 2 do 28; T10b com o 26 PR 2; T10c com o 25 (`contadorDeMensagensNaTransacao`) e/ou o 29 (`tarefasDoInicioNaTransacao`); T10d a cada plano com telas novas que entrar antes do fechamento (SP-D56) | Nenhuma fatia espera as outras; quem entrar **depois** do fechamento do 28 acrescenta a própria linha (contrato da RN-585 e do §13) |
| — | T11 | Fecha o plano (depois do PR 2; as fatias da Fase B que faltarem ficam registradas no backlog com o portão) | Manuais, ajuda, carga, runbook, decisões para a spec |

O fechamento de cada PR (axe das rotas novas, `e2e/painel-rotas.ts`, manual técnico do que mudou, guias + 1, e a Central de Ajuda e o manual do usuário do que foi a produção — SP-D75) é o passo final da última tarefa do PR (T3 e T9b; nas fatias da Fase B, o passo final da fatia); a T11 só fecha o plano.

**Branches.** `plano-28-pr1-inicio-busca` sai de `plano-28-site-opinioes-painel` com as T1–T3. Depois do merge do PR 1, `plano-28-pr2-site-opinioes` sai de `origin/main` (rebase da spec e do plano por cima) e recebe as T4–T9b. Cada fatia da Fase B sai de `origin/main` do momento.

Merge sempre com OK do dono (merge = deploy; a migration do PR 2 roda no boot); nunca das 03h às 07h30 BRT; **sem snapshot da Hostinger** (congela a VPS): migration só aditiva e o backup restic diário. Runbook `docs/operacao/site-opinioes.md` criado na T4 (seção "Volta atrás" do PR 2: a imagem anterior ignora o site — `/n/<slug>` volta à página de agendamento — e não apaga opiniões na anonimização; voltar é seguro; a rede da T9a limpa depois) e completado na T9b e na T11 (SP-D59).

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/modules/inicio/cartoes.ts` (novo) | `CartaoDoInicio`, `ContextoDoInicio`, `CARTOES_DO_INICIO` (ordem da tela), `lerCartoesDoInicio(tx, c)` |
| `src/modules/inicio/textos.ts` (novo, puro) | `MSG_INICIO_CARTOES` e os plurais ("1 opinião para ler", "Nenhuma para hoje · 1 atrasada") |
| `src/app/painel/inicio/*.tsx` (novos) | Um componente por cartão + `MAPA_DE_CARTOES`; `data-guia` literal no `.tsx` |
| `src/modules/agenda/inicio.ts` (muda) | `lerInicio` monta o `ContextoDoInicio` e chama `lerCartoesDoInicio` no mesmo `tx`; não lê `site_profissional` (SP-D77); `auditarDiarioUmaVezNoDia` continua no `ler` da "Próxima consulta" (SP-D62) |
| `src/app/painel/page.tsx` (muda) | Renderiza na ordem do registro; faixas de topo como hoje; o ramo `InicioDaRecepcao` do 26, se já estiver na `main`, fica como está |
| `src/modules/busca/busca.ts` (novo) | `normalizarTermo`, `buscar(ctx, q, { limite })` com ramo por papel, `FONTES_DA_BUSCA`, `FONTES_DE_MODELOS` |
| `src/modules/busca/telas.ts` (novo, puro) | `TELAS_DO_PAINEL` (rótulo, `href`, caminho, sinônimos, `papeis`, condição) |
| `src/modules/busca/textos.ts` (novo, puro) | `MSG_BUSCA` |
| `src/app/api/painel/busca/route.ts` (novo) | `GET` com `requireApiNutri` (Fase B: `requireApiEquipe`), `Cache-Control: no-store`, JSON de chaves fechadas |
| `src/app/painel/busca/page.tsx` (novo) | `/painel/busca?q=` (sem JS; `<title>` "Buscar") |
| `src/app/painel/busca-cabecalho.tsx` (novo, cliente) | Combobox ARIA 1.2, Ctrl+K/Cmd+K, espera de 250 ms, `AbortController`, região viva, link do celular |
| `src/app/painel/cabecalho.tsx` (muda) | Prop opcional `busca`; bloco entre o menu e a direita |
| `src/app/painel/layout.tsx` (muda) | Passa `busca` só com `role === 'nutri'` até a T10b (SP-D70) |
| `src/db/schema/site.ts` (novo) + `src/db/schema/index.ts` (uma linha) | `siteProfissional`, `opinioes`, constantes (`ESTILOS_DO_SITE`, `SITUACOES_OPINIAO`, `MOSTRAR_COMO`) |
| `src/db/schema/platform.ts` (muda) | CHECKs de `stored_files` com `site_foto` no fim |
| `drizzle/<NNNN>_site_opinioes.sql` (gerada, sem edição à mão) + `drizzle/<NNNN+1>_rls_site_opinioes.sql` (custom) | Tabelas e CHECKs (DROP/ADD dos de `stored_files`); RLS, funções, gatilhos |
| `src/modules/site/constantes.ts` (novo, puro) | `ESTILOS_DO_SITE`, `REDES`, limites, `AUTORIZACAO_OPINIAO_VERSAO`, `MSG_SITE`, `MSG_OPINIOES`, `MSG_OPINIAO_PACIENTE` |
| `src/modules/site/textos.ts` (novo, puro) | `sinaisDeResultado`, `sinaisNaOpiniao`, `termosDeSaudeNaResposta`, `nomeNaOpiniao` |
| `src/modules/site/site.ts` (novo) | `carregarSite`, `salvarSite`, `publicarSite` (salva e publica), `tirarDoAr`, `siteParaPrevia`, `siteSchema` |
| `src/modules/site/foto.ts` (novo) | `processarFotoDoSite`, `trocarFotoDoSite`, `removerFotoDoSite` |
| `src/modules/site/publico.ts` (novo) | `carregarSitePublico(slug, deps)` (chaves fechadas) |
| `src/modules/site/opinioes.ts` (novo) | Paciente e nutricionista (spec §4.2), `opinioesParaPrevia(tx)` |
| `src/app/painel/site/{page,actions,editor-form,lista-itens,foto-form,abas}.tsx` (novos) | Editor, abas, foto fora do `<form>` |
| `src/app/painel/site/previa/page.tsx` (novo) | Prévia (`noindex`, faixa, sem formulário de agendamento) |
| `src/app/painel/site/opinioes/{page,actions,config-form,lista}.tsx` (novos) | Opiniões no painel |
| `src/app/api/painel/site/foto/route.ts` (novo) | `POST`/`DELETE` (molde `/api/painel/marca/logo`) |
| `src/components/site/site-profissional.tsx` (novo) | Componente do site (público e prévia), `data-estilo-site` |
| `src/app/n/[slug]/{page,agendar-form}.tsx` (mudam) | Site publicado ou a página de hoje; formulário com tokens, `#agendar`, `nivelTitulo` |
| `src/app/globals.css` (muda, só acrescentar) | Blocos `[data-estilo-site=…]` claros e escuros |
| `src/app/p/(portal)/opiniao/{page,actions,opiniao-form}.tsx` (novos) | Opinião no portal |
| `src/app/p/(portal)/perfil/page.tsx`, `src/app/p/navegacao.ts`, `src/modules/portal/{mural-regras,mural}.ts`, `src/app/p/(portal)/inicio/mural-lista.tsx` (mudam) | Link em "Eu", seção "Eu", item do mural |
| `src/modules/pacientes/{lgpd,exportacao-job}.ts` (mudam) | Exclusão atendida, anonimização, rede, `dados.json` |
| `src/db/{rls-guard,audit-guard}.ts`, `src/modules/plataforma/{armazenamento,audit}.ts`, `test/isolamento.test.ts`, `CLAUDE.md` (mudam, só acrescentar) | Listas da §9.6 da spec (com `FUNCOES_COM_PAPEL` se o 26 estiver na `main`); `ENTIDADE_ROTULO` e `rotuloDaAcao` dos eventos (SP-D63) |
| `scripts/e2e-seed.ts` (muda, só acrescentar) | `e2e-consultorio` sem site (foto removida por `removerFotoDoSite`); consultório `e2e-site` com o site publicado e pacientes em cada estado do portal (SP-D72) |
| `docs/operacao/site-opinioes.md` (novo) | Runbook (volta atrás, conferência da Debby) |
| Testes novos | `src/modules/inicio/cartoes.test.ts`, `src/modules/busca/{busca,telas}.test.ts`, `src/app/api/painel/busca/route.test.ts`, `src/app/painel/layout.test.ts` (ou o teste do cabeçalho: `busca` só da `nutri`), `src/modules/site/{banco,textos,site,foto,publico,opinioes,opinioes-corrida,lgpd}.test.ts`, `src/app/painel/site/lista-itens.test.tsx`, `src/app/n/[slug]/page.test.ts` (casos novos), `e2e/site-opinioes.spec.ts`, `e2e/busca.spec.ts` |

---

## PR 1 — Início por registro e busca (sem migration)

### Task 1: Registro de cartões do Início

**Files:**
- Create: `src/modules/inicio/cartoes.ts`, `src/modules/inicio/textos.ts`, `src/modules/inicio/cartoes.test.ts`, `src/app/painel/inicio/{proxima,hoje,diarios,agenda-dia,app-semana,agenda-resumo,criterios,pedidos-titular,documentos-aguardando,atalhos,mapa}.tsx`
- Modify: `src/modules/agenda/inicio.ts` (`lerInicio`, `:102`), `src/app/painel/page.tsx`, `src/app/painel/cores.test.ts` (chave da exceção `bg-white`, se a classe sair de `page.tsx` para o cartão), `src/modules/agenda/inicio.test.ts`

**Interfaces:**
```ts
export type ContextoDoInicio = { ctx: TenantContext; tenant: TenantDoInicio; agora: Date; ligados: RecursosLigados };
export type CartaoDoInicio<T = unknown> = {
  id: string; guia?: string; papeis: readonly 'nutri'[];
  aparece: (c: ContextoDoInicio) => boolean;            // só chave de recurso
  ler: (tx: Tx, c: ContextoDoInicio) => Promise<T | null>; // contagens aqui; null = não mostra
};
export const CARTOES_DO_INICIO: readonly CartaoDoInicio[]; // ordem de hoje (spec §4.3) + comentários dos ids reservados
export async function lerCartoesDoInicio(tx: Tx, c: ContextoDoInicio): Promise<{ id: string; dados: unknown }[]>;
```
- Os `ler` rodam **em sequência** (nada de `Promise.all` no mesmo `tx`); `aparece` falso não lê; um `ler` que lança derruba a página (RN-586).
- Ids reservados em comentário, na posição deles: `solicitacoes`, `aniversariantes` (23), `tarefas` (29), `mensagens` (25), `opinioes-novas` (28 PR 2). Nenhum código morto.
- `RecursosLigados` nasce com o que existe na `main` (documentos, pedidos do titular); o PR 2 **não** acrescenta chave das opiniões: o cartão "Opiniões novas" tem `aparece` sempre verdadeiro e só o `ler` conta (RN-584, SP-D77).
- O `ler` da "Próxima consulta" continua chamando `resumoDoDiaNaTransacao`, com o `auditarDiarioUmaVezNoDia` de hoje (RN-586, SP-D62).
- Se o 26 PR 2 já estiver na `main` no rebase, o ramo `InicioDaRecepcao` de `page.tsx` fica como está, antes do registro (RN-587).

- [ ] **Step 1: Testes que falham** (`src/modules/inicio/cartoes.test.ts`, `src/modules/agenda/inicio.test.ts`):
  - unidade: ids únicos; todo `id` de `CARTOES_DO_INICIO` tem componente em `MAPA_DE_CARTOES` e vice-versa (RN-583); a ordem é a de hoje (`proxima`, `hoje`, `diarios`, `agenda-dia`, `app-semana`, `agenda-resumo`, `criterios`, `pedidos-titular`, `documentos-aguardando`, `atalhos`); todo `guia` declarado aparece **literal** (`data-guia="…"`) no `.tsx` do cartão.
  - integração: `lerInicio` abre **uma** transação (contar `BEGIN` no pool espiado, como o teste do "achado 3"); "Diários para ver" devolve `null` sem paciente ativo com conta e sem registro não visto, e aparece com um dos dois (RN-584); **auditoria da abertura (RN-586, SP-D62)**, com uma semente **que tem próxima consulta**: a primeira abertura grava exatamente uma linha `ler`/`diario` do paciente da próxima consulta e nenhuma outra linha no `audit_log`; a segunda abertura no mesmo dia não grava nada; o caso "a linha `diario` continua depois de mover o cartão para o registro" fica explícito (não pode ser apagado para o teste passar); um `ler` que lança derruba `lerInicio`.
  - recepção (só se o 26 estiver na `main`): a sessão `recepcao` continua vendo o `InicioDaRecepcao`, sem o registro.
  - snapshot dos textos: com a semente de hoje, os títulos e textos dos cartões são os mesmos de antes (US-570 "Cartões de hoje sem mudança").
- [ ] **Step 2:** `pnpm vitest run src/modules/inicio src/modules/agenda/inicio.test.ts` → FAIL.
- [ ] **Step 3:** implementar; mover cada `<Cartao>` de `page.tsx` (`:65-181`) para o arquivo dele sem mudar classe, `id` nem `data-guia`; atualizar a chave da exceção em `cores.test.ts`.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/app/painel/cores.test.ts src/modules/ajuda/conteudo.test.ts src/app/painel/rotas-axe.test.ts`; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(inicio): registro de cartões do Início (P28-01)`.

**Pronto quando:** o Início abre igual ao de hoje (E2E existente do painel e o tour `boas-vindas` passam), numa transação, com a mesma auditoria do diário de hoje, e um plano novo pendura um cartão com uma linha e um componente. **Revisores obrigatórios:** `revisor-rls` (uma transação, só a leitura `diario` de hoje no `audit_log`) e `revisor-interface` (sem mudança visual, `data-guia`).

---

### Task 2: Busca — módulo, catálogo de telas e API

**Files:**
- Create: `src/modules/busca/{busca,telas,textos}.ts`, `src/modules/busca/{busca,telas}.test.ts`, `src/app/api/painel/busca/route.ts`, `src/app/api/painel/busca/route.test.ts`
- Modify: `src/app/api/mesma-origem-rotas.test.ts` só se a guarda exigir entrada para `GET` (não exige para `GET`; conferir)

**Interfaces:**
```ts
export type ItemDaBusca = { id?: string; rotulo: string; detalhe: string; href: string };
export type ResultadoDaBusca = { pacientes: ItemDaBusca[]; telas: ItemDaBusca[]; conteudos: ItemDaBusca[]; modelos: ItemDaBusca[] };
export function normalizarTermo(q: string | null): string | null; // trim, espaços, 2..60 (corta em 60), null abaixo de 2
export async function buscar(ctx: TenantContext, q: string, o: { limite: 5 | 20 }, db?: Db): Promise<ResultadoDaBusca>;
export type FonteDeModelos = { tipo: string; rotulo: string; ler: (tx: Tx, termo: string, limite: number) => Promise<ItemDaBusca[]> };
export const FONTES_DE_MODELOS: readonly FonteDeModelos[]; // planos (meal_plans, patient_id is null) e anamnese (sem arquivado_em; finalidade = 'anamnese' com o 27)
export const FORA_DA_BUSCA: Readonly<Record<string, string>>; // href do menu/DO_HUB/CARTOES fora do catálogo → motivo
```
- Modelos sugeridos pela IA ainda não aprovados aparecem com " · Sugestão da IA — revise" no detalhe (`ia_geracao_id is not null and aprovado_em is null`; SP-D69). O texto mora em `MSG_BUSCA` (a busca não importa `src/modules/ia`, RN-597).
- Fonte de anamnese com `finalidade = 'anamnese'` se a coluna do Plano 27 já estiver na `main` no rebase do PR 1; senão, pedir à orquestradora que o 27 acrescente o filtro na fonte da busca no rebase dele (com o teste negativo).
- Uma transação por pesquisa, fontes em sequência, cada uma com `limit` (RN-593). Pacientes pela regra de `listarPacientes` (`unaccent(col) ilike unaccent(termo)` com o escape de `%`, `_`, `\`; `status in ('ativo','arquivado')`, `anonimizado_em is null`; nome exibido; "Inativo" no arquivado; ordem "começa com" → contém → nome exibido → `id`), **sem** e-mail, telefone ou idade no resultado (RN-589).
- `TELAS_DO_PAINEL` (RN-590): destinos do menu, do hub e as abas principais, com sinônimos; `papeis: ['nutri']` (a recepção entra na T10b); condições `exames` e `duvidas` como `itensDoMenu`. Financeiro e Relatórios só entram com o 20 PR 2 / 26 na `main` (T10d).
- `buscar` na sessão `recepcao` ainda não existe no código da `main`: até a T10b, papel diferente de `nutri` → `Error` antes da transação; a rota responde 403.

- [ ] **Step 1: Testes que falham:**
  - `telas.test.ts`: todo `href` de `TELAS_DO_PAINEL` existe como `page.tsx` em `src/app/painel` (ou fora dele, como `/conta/seguranca`); rótulos únicos; "horário" acha "Horários de atendimento" com "Configurações › Horários de atendimento"; "logo" acha "Perfil e marca" (sinônimo); **guarda inversa (SP-D71):** todo `href` de `itensDoMenu` (todas as condições ligadas), de `DO_HUB` e de `CARTOES` (lido do fonte de `src/app/painel/configuracoes/page.tsx`, que não pode exportar constante: arquivo de página) está em `TELAS_DO_PAINEL` ou em `FORA_DA_BUSCA` com motivo não vazio; controle positivo com um `href` de rascunho.
  - `busca.test.ts` (Testcontainers): `normalizarTermo` (1 letra → `null`; 61 → 60; `%`, `_` e `\` literais); "ana" acha "Ana Souza" arquivada com "Inativo", não acha "Ana Lima" bloqueada nem anonimizada, nem paciente de outro tenant, nem o plano "Plano da Ana" de paciente (só modelos com `patient_id is null`), nem modelo de anamnese arquivado; modelo de plano sugerido pela IA não aprovado aparece com "Sugestão da IA — revise" e, aprovado, sem a marca; com o 27 na `main`, um questionário "Anamnese da Ana" não aparece no grupo de anamnese; conteúdos em rascunho com "Rascunho" e o tipo; os pacientes devolvidos formam o **mesmo conjunto** de `listarPacientes({ aba: 'todos', busca })` (mesma expressão, RN-588; conjuntos, porque a ordem da busca — "começa com" antes de "contém" — é outra; M12); **nenhuma linha em `audit_log`** depois de `buscar` (CS-565, RN-592); limites 5 e 20.
  - `route.test.ts`: 401 sem sessão; 403 papel sem acesso; 200 com grupos vazios para termo curto; `Cache-Control: no-store`; JSON só com as chaves `{ pacientes, telas, conteudos, modelos }` e cada item só `{ id?, rotulo, detalhe, href }` (teste das chaves); **o termo não aparece no log capturado** do handler, nem num erro forçado (R-567).
- [ ] **Step 2:** `pnpm vitest run src/modules/busca src/app/api/painel/busca` → FAIL.
- [ ] **Step 3:** implementar (ler `node_modules/next/dist/docs/` sobre Route Handlers e `NextRequest`).
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/ia/campos-enviados.test.ts` e a guarda de importação da IA (RN-597: `src/modules/ia/**` não importa `src/modules/busca/**`; acrescentar o padrão à guarda existente de grafo).
- [ ] **Step 5:** commit `feat(busca): módulo, catálogo de telas e API (P28-02)`.

**Pronto quando:** a API responde nos limites, sem `audit_log` e sem o termo em log, e o catálogo não tem link morto nem destino do menu ou do hub esquecido. **Revisores obrigatórios:** `revisor-rls` (RLS, sem `auditRead`, filtros de bloqueado e plano de paciente, termo fora de log).

---

### Task 3: Busca — cabeçalho, página, manual guiado e fechamento do PR 1

**Files:**
- Create: `src/app/painel/busca-cabecalho.tsx`, `src/app/painel/busca/page.tsx`, `e2e/busca.spec.ts`
- Modify: `src/app/painel/cabecalho.tsx` (prop opcional `busca`, bloco entre o menu e a direita, só com o DPA `completo`), `src/app/painel/layout.tsx` (passa a prop **só com `role === 'nutri'`** até a T10b, SP-D70 — com o 26 na `main`, o layout já é `requireEquipe` e a recepção veria um campo que dá 403), `src/modules/ajuda/conteudo.ts` (passo `busca` no `boas-vindas` com o texto da spec §6.2 "Textos dos guias", versão 3 → 4 **sobre a da `main`**; `/painel/busca` em `SEM_AJUDA`), `src/modules/ajuda/conteudo.test.ts` (`TSX_FORA` + `src/modules/busca`, `src/modules/inicio`), `e2e/painel-rotas.ts` (`/painel/busca`), `e2e/acessibilidade-painel.spec.ts`, `src/app/formularios-post.test.ts` (`GET_PERMITIDOS` + o `<form>` GET da busca, com o motivo "só o termo vai à URL, como o `?busca=` da lista")

**Comportamento (spec RN-594, RN-595, §4.1, §7.5, US-571, US-572):**
- `<form role="search" action="/painel/busca" method="get">` com `input name="q"` e rótulo "Buscar"; sem JS, Enter abre a página.
- Com JS: combobox ARIA 1.2 (`role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; `listbox` com `role="group"` + `aria-labelledby` por grupo); espera de 250 ms; `AbortController` cancela a anterior; região `role="status"` sempre montada ("Buscando…", "{n} resultados", "1 resultado", "Nada encontrado para “{q}”.", "Não foi possível buscar. Tente de novo."); 401 → `location.assign('/entrar')`; setas, Enter, Esc (fecha a lista e o texto fica); Enter sem item ativo → `/painel/busca?q=`.
- Atalho só **Ctrl+K / Cmd+K** (`preventDefault`), dica "Atalho: Ctrl+K"; nenhum atalho de uma tecla (SP-D52).
- Largura 12–20rem; com o menu quebrando, o campo vai inteiro para a linha de baixo. < 768 px: link "Buscar" para `/painel/busca` (com JS abre o campo em largura total; Esc fecha e devolve o foco ao link). `data-guia="busca"` no `<form>` e no link.
- `/painel/busca`: h1 "Resultados para “{q}”", `<title>` "Buscar" (`generateMetadata` fixo), até 20 por grupo, "Ver todos na lista de pacientes" → `/painel/pacientes?aba=todos&busca={q}`; termo curto → "Digite pelo menos 2 letras.".

- [ ] **Step 1: Testes que falham:** teste de componente do combobox (papéis e atributos ARIA, região viva com os cinco textos, Ctrl+K foca, `/` **não** foca, Esc, abort da anterior); `page.test.ts` de `/painel/busca` (título fixo sem o termo; grupos; termo curto); teste do layout (a prop `busca` vai ao cabeçalho com `role === 'nutri'` e não vai com outro papel — com o 26 na `main`, a sessão `recepcao`); `conteudo.test.ts` (guia `boas-vindas` com o passo `busca` e alvo existente; `/painel/busca` em `SEM_AJUDA`).
- [ ] **Step 2:** `pnpm vitest run src/app/painel/busca src/app/painel/busca-cabecalho.test.tsx src/modules/ajuda` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/app/painel/rotas-axe.test.ts src/app/formularios-post.test.ts src/app/painel/cores.test.ts`.
- [ ] **Step 5 (fechamento do PR 1):** E2E `e2e/busca.spec.ts` (IP `10.9.28.100`–`.104`): Ctrl+K, digitar "ana", setas e Enter abre a ficha; Enter sem item abre `/painel/busca`; sem JS (`javaScriptEnabled: false`) o formulário abre a página; 375 px com o link "Buscar". Axe de `/painel/busca` e do cabeçalho com a lista aberta, nos três modos, a 360 px. `pnpm e2e:seed && pnpm build && APP_URL=http://localhost:310x pnpm test:e2e e2e/busca.spec.ts e2e/acessibilidade-painel.spec.ts e2e/painel.spec.ts`. Manual técnico pelo `guardiao-manual`: cap. 05 (Início por registro e busca; seções novas no fim), cap. 01 (§1.5 mapa de `src/` com `src/modules/busca` e `src/modules/inicio`; §1.6 módulos; §1.7 rotas `/painel/busca` e `/api/painel/busca`), cap. 07 (guarda inversa do catálogo, teste de log sem o termo, contagem de transações do Início) e o glossário do README (registro de cartões, `TELAS_DO_PAINEL`). **Manual do usuário e Central de Ajuda (SP-D75):** o PR 1 vai a produção bem antes da T11, então o fechamento dele prepara, para a orquestradora publicar no merge, o artigo "Busca" da Central de Ajuda e o trecho do Início e do cabeçalho no manual do usuário (Docs), com as capturas novas (cabeçalho com a lista aberta, `/painel/busca`) — proposta em `../.sessoes/plano28-propostas-manual-usuario-e-ajuda.md` (fora do repositório), molde dos Planos 17 a 19. Commit `feat(busca): campo no cabeçalho e página de resultados (P28-03)`.

**Pronto quando:** PR 1 completo e pronto para o fluxo "Depois das tarefas". **Revisores obrigatórios:** `revisor-interface` (combobox, foco, região viva, celular, guia, recepção sem o campo) e `guardiao-manual` (manual técnico, guia, proposta da ajuda).

---

## PR 2 — Site e opiniões (com migration)

### Task 4: Banco — tabelas, RLS, funções, gatilhos, guardas e semente

> **Divisão (SP-D58):** um PR só, em três subtarefas, cada uma com o próprio ciclo TDD, commit (`P28-04a`, `-04b`, `-04c`) e revisão do `revisor-rls`. A custom `rls_site_opinioes` é uma só; cada subtarefa acrescenta o seu trecho na ordem da §9.5 da spec. **T4a** — schema, gerada (sem edição à mão, SP-D64), RLS das duas tabelas, RESTRICTIVE `site_so_publicado_ao_publico` e `paciente_opiniao_com_conta`, listas das guardas, isolamento, `TipoDeArquivo`, `CLAUDE.md`, runbook. **T4b** — gatilhos `opinioes_regras`, `opinioes_eventos`, `opinioes_sem_apagar`, `ENTIDADE_ROTULO` e `rotuloDaAcao` (SP-D63). **T4c** — funções `app_opinioes_config`, `app_opinioes_publicadas`, `app_opinioes_resumo`, `migrate-owner.test.ts`, semente do E2E (SP-D72). Em cada subtarefa, com o 26 PR 2 na `main`: a entrada das funções dela em `FUNCOES_COM_PAPEL` (spec §9.6).

**Files:**
- Create: `src/db/schema/site.ts`, `drizzle/<NNNN>_site_opinioes.sql` (gerada), `drizzle/<NNNN+1>_rls_site_opinioes.sql` (custom), `src/modules/site/banco.test.ts`, `docs/operacao/site-opinioes.md`
- Modify: `src/db/schema/index.ts` (uma linha), `src/db/schema/platform.ts` (CHECKs de `stored_files`, `'site_foto'` no fim e na lista dos sem dono), `src/modules/plataforma/armazenamento.ts` (`TipoDeArquivo` + `'site_foto'`, fora de `TIPOS_DO_PACIENTE`), `src/modules/plataforma/audit.ts` (`ENTIDADE_ROTULO`: `opinioes` e os quatro eventos com "Opiniões sobre o atendimento"; `rotuloDaAcao`: os quatro `criar` com a ação própria, §6.2 da spec), `src/db/rls-guard.ts` (`STAFF_ONLY` + `site_profissional`; `PUBLICO_LIBERADO` + `site_profissional: ['select']`; `PACIENTE_ESCREVE` + `opinioes: ['insert','update','delete']`; com o 26 na `main`, `FUNCOES_COM_PAPEL` com as cinco funções e a decisão da spec §9.6; motivos da spec §9.6), `test/isolamento.test.ts`, `src/db/migrate-owner.test.ts` (`describe` novo no fim, achando a custom por `endsWith('_rls_site_opinioes.sql')`), `scripts/e2e-seed.ts`, `CLAUDE.md` (frases "Plano 28" nas regras 2, 8 e 9, texto da spec §9.6)

**Interfaces (schema, fonte única para as outras tarefas):**
```ts
export const ESTILOS_DO_SITE = ['claro', 'verde', 'areia'] as const;
export const SITUACOES_OPINIAO = ['nova', 'publicada', 'nao_publicada'] as const;
export const MOSTRAR_COMO = ['iniciais', 'anonimo'] as const;
export const siteProfissional = pgTable('site_profissional', { tenantId /* pk */, publicadoEm, indexavel, estilo, fotoPath, chamada,
  apresentacao, areasAtuacao, formacao, linkInstagram, linkFacebook, linkTiktok, linkYoutube, linkLinkedin, linkSite,
  mostrarEmail, mostrarTelefone, mostrarWhatsapp, mostrarLocais, opinioesAtivas, opinioesNoSite, opinioesAvisoLidoEm, createdAt, updatedAt }, …);
export const opinioes = pgTable('opinioes', { id, tenantId, patientId, nota, comentario, autorizouPublicarEm, autorizacaoVersao,
  mostrarComo, nomeNoSite, situacao, moderadaPor, moderadaEm, resposta, respondidaPor, respondidaEm, versao, createdAt, updatedAt }, …);
```
- CHECKs, FKs e índices exatamente da spec §9.1 e §9.2 (FK composta `NO ACTION` para `patients`; `foto_path` FK `stored_files(caminho)` `ON DELETE SET NULL`, prefixo do tenant, `UNIQUE`; `moderada_por`/`respondida_por` sem FK para `user`, molde `criado_por` do Plano 20).
- Custom, nesta ordem: `app_enable_tenant_rls('site_profissional')` + `app_enable_staff_only('site_profissional')` + `app_allow_publico('site_profissional','select')` + `CREATE POLICY site_so_publicado_ao_publico ON site_profissional AS RESTRICTIVE FOR SELECT USING (app_current_role() IS DISTINCT FROM 'publico' OR publicado_em IS NOT NULL)`; `app_enable_tenant_rls('opinioes')` + `app_enable_patient_rls('opinioes')` + `app_enable_audit('opinioes','opinioes')` + `app_allow_paciente_escrita('opinioes','insert','update','delete')` + `paciente_opiniao_com_conta` (RESTRICTIVE `FOR ALL`, `USING`/`WITH CHECK (app_current_role() IS DISTINCT FROM 'paciente' OR app_current_user() IS NOT NULL)`); funções; gatilhos; `REVOKE TRUNCATE ON site_profissional, opinioes FROM nutri_app_role`.
- Gatilhos e funções **ao pé da letra** da spec §9.2 e §9.3 (comparações `IS DISTINCT FROM`; `ERRCODE = '42501'`; `SET search_path = public, pg_temp`; nomes `public.`; nas funções, `REVOKE ALL … FROM PUBLIC; GRANT EXECUTE … TO nutri_app_role`, guarda e restauração de `app.role` e `app.patient_id` antes de cada `RETURN`).
- `test/isolamento.test.ts`: `FABRICAS.site_profissional = (t) => sql\`insert into site_profissional (tenant_id, publicado_em, chamada) values (${t}, now(), 'Chamada') on conflict (tenant_id) do nothing\``; `FABRICAS.opinioes = (t, p) => sql\`insert into opinioes (tenant_id, patient_id, nota, nome_no_site) values (${t}, ${p}, 5, 'Paciente')\``; `const SEMEADA_PELO_DONO = new Set(['opinioes'])` e, no laço do `beforeAll` (`:309-315`), `if (SEMEADA_PELO_DONO.has(t)) { for (const p of PAC[tenantId]) await owner.db.execute(FABRICAS[t](tenantId, p)); continue; }` com o comentário "contexto vazio: o gatilho opinioes_regras recusa a equipe e a sessão de paciente exigiria site ligado, idade e atendimento de cada paciente (SP-D51)"; `UPDATE_DO_PACIENTE.opinioes = sql\`comentario = 'alterado'\``; `SEM_DELETE` + `opinioes`; `IMUTAVEIS` + `opinioes`; `SO_APAGA.patients` + a linha `and not exists (select 1 from opinioes o where o.tenant_id = patients.tenant_id and o.patient_id = patients.id)`. **Fora de `COM_MAE`.**
- `scripts/e2e-seed.ts` (SP-D72):
  - `e2e-consultorio`: a cada execução, se a linha de `site_profissional` tiver `foto_path`, chama `removerFotoDoSite` na sessão `nutri` (esse passo entra na T5, junto da função; na T4c a semente só apaga a linha, que ainda não tem foto) (regra 9; sem isso a `site_foto` fica órfã em `stored_files` do banco de dev, como o `logoPath` hoje) e depois apaga a linha (junto da agenda, como `worker`); **não** cria opinião (o E2E da T9b cria um paciente novo por execução e mira a opinião dele).
  - Consultório novo `e2e-site` (slug `e2e-site`, nutricionista `E2E_SITE`, CRN e nome profissional preenchidos, agendamento público ligado): linha de `site_profissional` reposta a cada execução (publicado, estilo `claro`, `opinioes_ativas` e `opinioes_no_site` com `opinioes_aviso_lido_em`, sem foto) pela sessão `nutri`; pacientes com conta e aceite do termo criados **uma vez** (busca por e-mail, `onConflictDoNothing`), um por estado do portal da spec §7.4: elegível sem opinião (formulário), com opinião publicada sem resposta, com opinião publicada e resposta, sem atendimento, 16 anos, sem data de nascimento; mais cinco pacientes com opinião para a média do site aparecer (≥ 5 notas). Consultas `realizada` pela sessão `nutri`; as opiniões pela **sessão de cada paciente** (`withTenant({ role: 'paciente', patientId, actorUserId })`: o gatilho recusa `worker` e a sessão da aplicação não tem contexto vazio), só se o paciente ainda não tiver; publicar e responder pela sessão `nutri`. O estado "opiniões não abertas" usa um paciente do `e2e-consultorio` (sem linha de site). Duas execuções seguidas sem erro.

- [ ] **Step 1: Testes que falham** em `src/modules/site/banco.test.ts` (sessões por `withTenant`; helpers de `test/sessao.ts`, `test/pacientes.ts`, `test/portal.ts`, `test/agenda.ts`):
  - **T4a** — `site_profissional`: `nutri` cria, lê e altera; `paciente` não lê nem grava (`staff_only`); `publico` lê **só** a linha com `publicado_em` (e nada com `SELECT … FOR UPDATE`); a política `site_so_publicado_ao_publico` existe, é RESTRICTIVE, FOR SELECT, e o `qual` contém `publicado_em` (`pg_policies`); `findPublicoViolations()`, `findPacienteEscritaViolations()` e as outras guardas sem violação; CHECKs (estilo fora da lista, link sem `https://`, 9 áreas, `opinioes_no_site` sem `opinioes_aviso_lido_em`, `foto_path` fora do prefixo) → 23514; `stored_files` aceita `site_foto` sem dono e recusa com dono. `opinioes`: `publico` e `conta` não leem; `paciente` `semConta` não lê nem grava (`paciente_opiniao_com_conta`); P2 não lê a de P1; CHECKs da §9.2 (nota 0 e 6, comentário de 601, `situacao = 'publicada'` sem autorização, versão sem data, três da resposta) → 23514; FK para paciente de outro tenant → 23503; TRUNCATE → 42501.
  - **T4b** — `opinioes_regras`: INSERT do paciente com conta elegível passa e nasce `nova`, `versao = 1`, moderação e resposta nulas, `created_at`/`updated_at` = `clock_timestamp()` (mesmo se o módulo mandar outra data), `nome_no_site = 'Paciente'` com `anonimo`, `autorizou_publicar_em` do gatilho; recusas com 42501 do gatilho: pedido desligado, sem data de nascimento, 17 anos (no fuso do tenant, véspera do aniversário às 23h30 com servidor em UTC), sem consulta realizada nem atendimento, titular arquivado, `nutri`, `worker`, `recepcao` (com o 26); recusa **da RLS** (mensagem "row-level security"): `nutri` de B gravando em A, `publico`, `conta`, P2 gravando para P1. UPDATE do paciente: muda nota → `versao + 1`, `nova`, moderação nula; muda só `nome_no_site` numa opinião publicada → **`versao + 1`, `nova`, moderação nula** (SP-D66); retira a autorização → `nao_publicada`, `moderada_em` preenchido, `moderada_por` nulo; reautoriza uma opinião que a `nutri` tinha marcado `nao_publicada` antes da retirada → `nova` com `moderada_em` e `moderada_por` nulos (SP-D68); `autorizacao_versao` fora do formato `opiniao-publicar-{n}.{n}` → 23514; tenta `situacao`, `resposta`, `moderada_*`, `versao`, `patient_id` → 42501; com o pedido **desligado**, alterar, retirar e apagar passam (SP-D41). UPDATE da `nutri`: publica com autorização (grava `moderada_por` = a usuária); `publicada` sem autorização → 23514; tenta `nota`/`comentario`/`versao` → 42501; **move `patient_id` para outro paciente do mesmo tenant, ou muda `id` ou `created_at` → 42501 do gatilho** (o caso que a RLS não barra; M8); resposta grava `respondida_*` e a ida a nulo limpa os três. UPDATE do `worker` → 42501. `opinioes_eventos` (SP-D63): autorizar, retirar, publicar e não publicar gravam **uma** linha cada no `audit_log` com a entidade certa, o ator, **`patient_id` = o titular nos quatro** (o evento da sessão de paciente passa pela `patient_isolation`; o da `nutri` não fica nulo) e `entidade_id` = `'{id}|opiniao-publicar-1.0'` ou `'{id}|v{versao}'`, sem comentário em nenhuma coluna; a retirada (que leva a `nao_publicada`) grava **só** `opiniao_retirou`, nunca também `opiniao_nao_publicou`; o UPDATE sem mudança não grava; `listAccessHistory` do titular devolve os quatro com `rotuloDaAcao` "Autorizou publicar", "Retirou a autorização", "Publicou no site" e "Não publicou" (nunca "Criou") e a entidade "Opiniões sobre o atendimento", e o `alterar` de `opinioes` do mesmo UPDATE continua listado. Com o 26 na `main`: sessão `recepcao` → 42501 no INSERT e no UPDATE. `opinioes_sem_apagar`: paciente apaga a própria; `nutri` → 42501 com titular ativo e passa com `bloqueado`; `worker` → 42501 com titular ativo e passa com `bloqueado` ou anonimizado; contexto vazio passa. Escritas viram `audit_log` (entidade `opinioes`).
  - **T4c** — em `src/db/migrate-owner.test.ts` (`describe('Plano 28: peças SECURITY DEFINER com dono NOBYPASSRLS')`): as três funções devolvem vazio ou falso com o consultório suspenso (`tenants.status <> 'ativa'`, SP-D76) e, com o 26 na `main`, na sessão `recepcao`; `app_opinioes_config()` no `paciente` devolve `(ativas, no_site)` do próprio tenant (falso/falso sem linha; `no_site` falso com o site não publicado, sem CRN ou com `opinioes_no_site` desligada), e `(false,false)` no `nutri`/`publico`; `app_opinioes_publicadas(6)` no `publico` devolve só `nota`, `comentario`, `nome_no_site`, `mes`, `resposta` (teste das chaves), só `publicada` + autorizada, **sem** titular arquivado, bloqueado, anonimizado ou sem conta, na ordem `moderada_em desc`, `p_limite` fora de 1..20 → corta, vazio com o site não publicado ou `opinioes_no_site` desligada, e vazio no `paciente`/`nutri`; `mes` no fuso do tenant (opinião de 31/10 às 23h30 em São Paulo = outubro); `app_opinioes_resumo()` → `null,null` com 4 notas, média e total com 5, só 24 meses, mesmos filtros de titular; **propriedade (CS-563):** para semente aleatória, `media` = média de todas as notas válidas arredondada a uma casa; depois de cada chamada, `current_setting('app.role')` e `app.patient_id` são os de antes. `pnpm e2e:seed` duas vezes seguidas sem erro, com o `e2e-site` em todos os estados (SP-D72) e nenhuma `site_foto` órfã no `e2e-consultorio`.
- [ ] **Step 2:** `pnpm vitest run src/modules/site/banco.test.ts src/db/migrate-owner.test.ts` → FAIL (tabelas não existem).
- [ ] **Step 3:** schema, `pnpm db:generate --name site_opinioes` (sem edição à mão), custom, `pnpm db:migrate` (com o `DATABASE_URL_MIGRATOR` do `.env.local`); listas das guardas (e `FUNCOES_COM_PAPEL`, com o 26 na `main`); isolamento; semente; `CLAUDE.md`; runbook com a seção "Volta atrás" do PR 2.
- [ ] **Step 4:** `pnpm vitest run src/modules/site/banco.test.ts src/db/migrate.test.ts src/db/migrate-owner.test.ts src/db/rls-guard.test.ts src/db/audit-guard.test.ts src/db/sem-conta-guarda.test.ts test/isolamento.test.ts src/modules/plataforma` → PASS (com o 26 na `main`, o `rls-guard.test.ts` inclui `findRecepcaoViolations()` e `findPapelEmFuncoesViolations()` vazios); `pnpm typecheck && pnpm lint`; `pnpm e2e:seed` duas vezes.
- [ ] **Step 5:** commits `feat(site): … no banco (P28-04a|b|c)`, um por subtarefa.

**Pronto quando:** guardas e isolamento verdes, as peças `SECURITY DEFINER` provadas com dono sem superusuário, `drizzle/` só com as duas migrations a mais que a `main`. **Revisores obrigatórios:** `revisor-rls` (obrigatório em cada subtarefa: políticas, gatilhos, funções, listas do isolamento) e `normas-cfn-lgpd` (T4b: eventos de consentimento e regra de apagar).

---

### Task 5: Editor do site, foto e publicação

**Files:**
- Create: `src/modules/site/{constantes,textos,site,foto}.ts`, `src/modules/site/{textos,site,foto}.test.ts`, `src/app/painel/site/{page,actions,editor-form,lista-itens,foto-form,abas}.tsx`, `src/app/painel/site/lista-itens.test.tsx`, `src/app/api/painel/site/foto/route.ts` (+ teste)
- Modify: `src/app/painel/configuracoes/page.tsx` (`CARTOES` + "Site profissional" no fim), `src/app/painel/navegacao.ts` (`DO_HUB` + `'/painel/site'` no fim) e `navegacao.test.ts`, `src/modules/busca/telas.ts` ("Site profissional" no catálogo, senão a guarda inversa da T2 quebra com o `CARTOES` novo; "Opiniões dos pacientes" entra na T8, com a página), `src/modules/ajuda/conteudo.ts` (guia `site` com os textos e alvos da spec §6.2 "Textos dos guias", padrão `/^\/painel\/site(\/previa)?$/`, **depois** do guia `opinioes` que a T8 cria — nesta tarefa, o guia `site` com só o padrão do editor e a prévia; `configuracoes` + 1 sobre a da `main`, com o `resumo` da §6.2), `conteudo.test.ts` (`TSX_FORA` + `src/modules/site`), `e2e/painel-rotas.ts` (`/painel/site`), `scripts/e2e-seed.ts` (remoção da foto do `e2e-consultorio` por `removerFotoDoSite`, SP-D72)

**Comportamento:** spec US-560, US-561, US-562, RN-561 a RN-569, RN-573, §6.2 e §7.1.
- `sinaisDeResultado` e `sinaisNaOpiniao` puros, com a tabela de casos da RN-566 (positivos e falsos positivos, inclusive "Atendo com bioimpedância" passando em `sinaisDeResultado` e caindo em `sinaisNaOpiniao`); `termosDeSaudeNaResposta`; `nomeNaOpiniao` (partículas, uma palavra, emoji, nome social).
- `salvarSite` (`insert … on conflict (tenant_id) do update`; a linha nasce no primeiro "Salvar", RN-561); `siteSchema` (zod) com os limites, sem repetição (sem maiúsculas e acentos), hosts das redes (RN-564; "Outro site" recusa o host do NutriDebby), `sinaisDeResultado` em chamada, apresentação, áreas e formação (mensagem com os trechos entre aspas).
- `publicarSite(ctx, input)` salva e publica na mesma transação (SP-D45); sem CRN ou nome profissional → mensagem e nada gravado; `tirarDoAr`. O editor avisa "Seu site saiu do ar porque o CRN foi apagado do Perfil." quando `publicado_em` está preenchido e o CRN sumiu (RN-569).
- Lista de áreas e formação como estado do cliente (`type="button"`; envio por `areas[]`/`formacao[]`; sem JS, textarea de um item por linha); nomes acessíveis com o item; `aria-live`; foco depois de remover (RN-563).
- Foto: `processarFotoDoSite` = `processarCapa(conteudo, ['jpg','png'])` com lado de 800 px; `trocarFotoDoSite` (`salvarArquivo` com, no `antesDaReserva`, `insert into site_profissional (tenant_id) … on conflict (tenant_id) do nothing` e `select foto_path … for update` — a foto pode chegar antes do primeiro "Salvar" e dois envios ao mesmo tempo não deixam arquivo órfão na cota, RN-561, SP-D65; o ponteiro no `registrar`; a anterior apagada depois, molde `conteudo/arquivos.ts:43-48`) e `removerFotoDoSite` (`apagarArquivo` com o `naMesmaTransacao`); rota `POST`/`DELETE` no molde `/api/painel/marca/logo`; formulário próprio **fora** do `<form>` do editor, com "Enviando…" e erro de rede (RN-568).
- Mensagem de retorno em `role="status"` sempre montado abaixo do h1; `?ok=` removido da URL depois de mostrado (`router.replace`).
- Contatos: chaves desabilitadas sem o dado no Perfil (RN-565); WhatsApp `https://wa.me/{número}` sem texto.

- [ ] **Step 1: Testes que falham:** `textos.test.ts` (tabelas de casos das duas listas, `termosDeSaudeNaResposta`, `nomeNaOpiniao` — partículas, uma palavra, emoji, nome social e **primeiro nome longo cortado para caber em 40**); `site.test.ts` (só `nutri` — `Error` antes da transação; linha nasce no primeiro salvar; repetição sem acento; host errado de cada rede; texto com sinal recusado sem gravar; publicar sem CRN não grava nada; publicar salva o que veio no envio; tirar do ar; o aviso do CRN apagado; **regra 3:** salvar com erro forçado não põe a chamada, a apresentação nem os itens no log capturado, só o nome do erro); `foto.test.ts` (JPG de 4 MB vira JPEG ≤ 800 px sem EXIF; PDF e HEIC → mensagem da spec; > 10 MB; a troca apaga a anterior e mantém o ponteiro na transação do arquivo; remover limpa o ponteiro; cota reservada; **foto antes do primeiro "Salvar"** cria a linha com os padrões; dois envios ao mesmo tempo sem linha → um espera o outro, um só `site_foto` sobra em `stored_files` e a cota conta só ele); `route.test.ts` da foto (401, 403, tipo pelo conteúdo); `lista-itens.test.tsx` (RN-563: botões `type="button"`; "Subir: {item}"/"Descer: {item}"/"Remover: {item}"; a região viva anuncia "Movido para a posição {n} de {total}."; depois de "Remover", o foco vai ao item seguinte ou a "Acrescentar …"; "Este item já está na lista." junto do item com `aria-describedby`; sem JS, a caixa de texto de um item por linha); `page.test.ts` do editor (abas com `aria-current`, cartão do hub, `DO_HUB` marca "Configurações"; **contatos, RN-565:** sem telefone no Perfil, "Mostrar o telefone" e "Mostrar o botão do WhatsApp" desabilitados com "Informe o telefone em Perfil e marca."; sem e-mail, "Mostrar o e-mail" desabilitado).
- [ ] **Step 2:** `pnpm vitest run src/modules/site/textos.test.ts src/modules/site/site.test.ts src/modules/site/foto.test.ts src/app/painel/site src/app/api/painel/site src/app/painel/navegacao.test.ts` → FAIL.
- [ ] **Step 3:** implementar (ler `node_modules/next/dist/docs/` sobre Server Actions, `useActionState` e `formAction`).
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/ajuda src/modules/busca src/app/painel/rotas-axe.test.ts src/app/painel/cores.test.ts src/app/formularios-post.test.ts src/app/api/mesma-origem-rotas.test.ts`.
- [ ] **Step 5:** commit `feat(site): editor, foto e publicação do site profissional (P28-05)`.

**Pronto quando:** a nutricionista salva, publica (salvando junto), tira do ar e troca a foto, com as mensagens da spec. **Revisores obrigatórios:** `revisor-interface` (editor, listas, foto fora do form, região viva, textos), `normas-cfn-lgpd` (detector, ajuda de "Áreas de atuação", identificação) e `revisor-rls` (foto: regra 9).

---

### Task 6a: Formulário de agendamento em tokens (SP-D73)

Subtarefa à parte porque mexe no fluxo do Plano 23 (pedidos, local, CRN no cabeçalho): parte do `agendar-form.tsx` da `main` do momento (depois do 23 PR 3) e não muda comportamento.

**Files:**
- Modify: `src/app/n/[slug]/agendar-form.tsx` (tokens, `semanaHref` com `#agendar` quando `dentroDoSite`, prop `nivelTitulo`) e o teste dele, `src/app/painel/cores.test.ts` (`PASTAS` + `src/app/n`)

**Comportamento:** spec RN-570, §7.2.
- `text-red-700` → `text-erro`/`Aviso`; `bg-emerald-*` → botão de `components/ui` e `Aviso`; `rounded border` → `border-campo`; `semanaHref` com `#agendar` quando `dentroDoSite`; `nivelTitulo` (`h2` padrão, `h3` no site). A página de agendamento de hoje (site não publicado) fica visualmente igual.

- [ ] **Step 1: Testes que falham:** teste do `AgendarForm` (sem cor fixa: `cores.test.ts` com `src/app/n`; `semanaHref` com âncora só com `dentroDoSite`; `h3` com `nivelTitulo`; sem as props, a saída de hoje).
- [ ] **Step 2:** `pnpm vitest run "src/app/n/[slug]" src/app/painel/cores.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/agenda/agendamento-publico.test.ts src/modules/agenda/publico-guarda.test.ts`; E2E da agenda pública existente (`e2e/agenda.spec.ts`) verde.
- [ ] **Step 5:** commit `refactor(site): formulário de agendamento com tokens e âncora (P28-06a)`.

**Pronto quando:** o formulário só usa tokens e o fluxo do 23 continua igual. **Revisores obrigatórios:** `revisor-interface` (sem mudança visual, contraste, hierarquia).

---

### Task 6b: Página pública, estilos e prévia

**Files:**
- Create: `src/modules/site/publico.ts` (+ teste), `src/components/site/site-profissional.tsx`, `src/app/painel/site/previa/page.tsx`, `src/modules/site/estilos.test.ts`
- Modify: `src/app/n/[slug]/page.tsx` e `page.test.ts`, `src/app/globals.css` (blocos `[data-estilo-site=…]`, claros e escuros, no fim), `e2e/painel-rotas.ts` (`/painel/site/previa`), `e2e/acessibilidade.spec.ts` (`/n/e2e-site` com o site, SP-D72)

**Comportamento:** spec US-563, RN-562, RN-565, RN-567, RN-570, RN-571, RN-573, §7.2.
- `carregarSitePublico(slug, deps)`: tenant pelo slug (como `abrir`), linha de `site_profissional` no contexto `publico` (a RESTRICTIVE só entrega a publicada), `tenants.crn`/`nome_profissional` (sem CRN → não há site); devolve um objeto de chaves fechadas (teste das chaves). Embrulhada em `cache()` do React: `generateMetadata` e a página leem o mesmo resultado numa transação só por requisição (RNF-560). As opiniões entram na T9b; "Onde atendo" na T10a.
- Ordem dos estados da RN-570; `force-dynamic`; nada de cache compartilhado entre requisições; metadados da RN-571 (`noindex` com `indexavel` falso; prévia sempre `noindex`).
- Wrapper `data-tema="sistema"` + `data-estilo-site`; `break-words` nos textos livres; alvos ≥ 44 px; links das redes com "(abre em nova aba)" e `rel="noopener noreferrer"`; foto por `signFileUrl` (5 min) no render, `alt` "Foto de {nome profissional}", iniciais sem foto; rodapé "{nome profissional} · Nutricionista · {CRN}" e "Página criada com o NutriDebby." (RN-573).
- Contatos (RN-565): com a chave desligada, ou sem o dado no Perfil, o e-mail e o telefone **nem entram** no objeto público; WhatsApp como `https://wa.me/{número}` sem `?text=`.
- Prévia: dentro do layout do painel (segue o tema da usuária), faixa "Prévia: só você vê esta página.", "Voltar ao editor", texto no lugar do formulário (nada de pedido nem e-mail).

- [ ] **Step 1: Testes que falham:** `publico.test.ts` (chaves fechadas; site não publicado → `null`; sem CRN → `null`; suspenso → estado de hoje; nunca `patient_id` nem e-mail de paciente; com `mostrar_email`/`mostrar_telefone`/`mostrar_whatsapp` desligados, o objeto não tem e-mail nem telefone; com o WhatsApp ligado, o link é `https://wa.me/{número}` sem texto; `generateMetadata` e a página abrem **uma** transação por requisição); `page.test.ts` de `/n/[slug]` (estados da RN-570; seção `#agendar` com `tabIndex=-1` só com `agendamento_publico_ativo`; botão "Escolher um horário"; metadados e `noindex`; **rodapé com "{nome profissional} · Nutricionista · {CRN}"**, CFN 599, art. 21); `estilos.test.ts` (contraste ≥ 4,5:1 do texto e ≥ 3:1 dos componentes em cada estilo, claro e escuro; a cor do consultório nos links contra o fundo de cada estilo — reprovada → token de link do estilo); prévia (`noindex`, sem `AgendarForm`).
- [ ] **Step 2:** `pnpm vitest run src/modules/site/publico.test.ts src/modules/site/estilos.test.ts "src/app/n/[slug]" src/app/painel/site/previa` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/agenda/agendamento-publico.test.ts src/modules/agenda/publico-guarda.test.ts src/app/painel/rotas-axe.test.ts src/modules/ajuda/conteudo.test.ts src/app/painel/cores.test.ts`.
- [ ] **Step 5:** commit `feat(site): página pública, estilos e prévia (P28-06b)`.

**Pronto quando:** `/n/<slug>` mostra o site publicado nos três estilos, claro e escuro, sem rolagem a 320 px, e a página de agendamento de hoje continua igual sem o site. **Revisores obrigatórios:** `revisor-interface` (estilos, contraste, `#agendar`, hierarquia, 320 px), `revisor-rls` (contexto `publico`, chaves fechadas, contatos fora do objeto) e `normas-cfn-lgpd` (identificação no rodapé, nada de preço ou resultado).

---

### Task 7: Opinião no portal, mural e "Eu"

**Files:**
- Create: `src/modules/site/opinioes.ts` (parte do paciente) e `opinioes.test.ts`, `src/app/p/(portal)/opiniao/{page,actions,opiniao-form}.tsx` (+ testes)
- Modify: `src/app/p/navegacao.ts` (`/p/opiniao` no fim do `tambem` de "Eu") e `navegacao.test.ts`, `src/app/p/(portal)/perfil/page.tsx` (link), `src/modules/portal/mural-regras.ts` (tipo `opiniao`, fonte `opiniao: { convidar: boolean }`, regra dos 14 dias com `quando = agora`) e `mural-regras.test.ts`, `src/modules/portal/mural.ts` (lê a fonte), `src/app/p/(portal)/inicio/mural-lista.tsx` (caso novo com "Dar minha opinião" e "Agora não", molde `convite-ia-nutri.tsx` + `cartoes-dispensados`, 30 dias), `e2e/acessibilidade.spec.ts` (`ROTAS` + `/p/opiniao` nos estados da spec §7.4, entrando como cada paciente semeado do `e2e-site` e, para "opiniões não abertas", um do `e2e-consultorio`; SP-D72)

**Comportamento:** spec US-565, US-566, RN-574 a RN-578, RN-581 (resposta no app), §6.2 e §7.4.
- `situacaoDoPortal(ctx)`: `app_opinioes_config()`, elegibilidade (motivo: sem atendimento, menor/sem data, pedido desligado) e **se existe** opinião (sem ler nota nem comentário), numa transação, **sem `auditRead`** — é o que o mural de "Hoje" e o link em "Eu" usam (senão cada abertura de "Hoje" gravaria no Histórico; RN-598); o link em "Eu" com opinião sempre, sem opinião só elegível com o pedido ligado (SP-D41).
- `minhaOpiniao(ctx)`: a leitura da própria opinião (nota, comentário, situação, resposta) só da página `/p/opiniao`, com `auditRead` (entidade `opinioes`; regra 8, SP-D60).
- `enviarOpiniao`: só `paciente` com conta (`Error` antes da transação em `semConta`); trava o paciente (`FOR NO KEY UPDATE`, molde das ações do portal) antes do INSERT; `nome_no_site` calculado pelo módulo (`nomeNaOpiniao`, cortado para caber em 40); com `no_site` falso, ignora a autorização e "Mostrar como" do envio. **Versão da autorização (SP-D67):** o formulário envia em campo oculto a versão do texto que mostrou; o módulo compara, na transação, com `AUTORIZACAO_OPINIAO_VERSAO` — diferente → "O texto da autorização mudou. Leia de novo antes de enviar." sem gravar, com os valores digitados de volta; vale também no `alterarOpiniao` que liga a autorização. `alterarOpiniao` (recalcula `nome_no_site`), `retirarAutorizacao`, `apagarOpiniao` sem portão de configuração.
- Formulário: rádios com alvo ≥ 44 px; frase da média abaixo da nota (só com `no_site`); texto da autorização **antes** da caixa (`aria-describedby`); "Mostrar como" controlado pela caixa (`aria-expanded`/`aria-controls`); contador "{n} de 600" sem `maxLength` que corte em silêncio; aviso de resultado (`sinaisNaOpiniao`) em `role="status"` sempre montado; erros junto do campo; o estado da ação devolve os valores digitados.
- `{nome profissional}` = `nome_profissional` ou `nome_exibicao`.

- [ ] **Step 1: Testes que falham:** `opinioes.test.ts` (paciente): elegível envia e recebe a mensagem; `semConta` → `Error` sem transação; arquivado não entra (o portal não abre); menor, sem data e sem atendimento → motivo certo; pedido desligado → "As opiniões não estão abertas…", sem gravar; segunda opinião → mensagem, não 23505; com `no_site` falso a autorização enviada é ignorada; com o pedido desligado depois de opinar, alterar/retirar/apagar passam; alterar fora do site devolve só "Opinião alterada."; **concorrência**: `enviarOpiniao` × `atenderPedidoExclusao` em duas conexões — o envio que espera a trava do paciente é recusado depois do bloqueio (sem 40P01); `auditRead` em `minhaOpiniao` e **nenhum** `audit_log` em `situacaoDoPortal` (abrir "Hoje" duas vezes não grava); versão da autorização diferente da vigente → mensagem, nada gravado; **RN-577:** `alterarOpiniao` recalcula `nome_no_site` pelo nome exibido de agora, e mudar o nome no cadastro sem alterar a opinião não muda o `nome_no_site` gravado; primeiro nome de 45 letras → `nome_no_site` com 40 no máximo, sem 23514; **resposta no portal (RN-581):** com resposta, a página mostra "Resposta de {nome profissional}" com o texto e a data, também com a opinião fora do site; **regra 3:** envio com erro forçado não põe o comentário no log capturado. `mural-regras.test.ts`: item só elegível, sem opinião, nos 14 dias depois da última consulta realizada (ou atendimento), com `quando = agora`; some com a opinião; texto impessoal. Teste do `mural-lista.tsx` (RN-578): "Agora não" esconde o item por 30 dias no aparelho (`cartoes-dispensados`, relógio falso: some no dia 29, volta no 31). `navegacao.test.ts`: toda página de `/p/(portal)` marca exatamente uma seção (RN-191) — `/p/opiniao` marca "Eu". Testes do formulário (valores preservados no erro; textos da spec; versão do texto em campo oculto).
- [ ] **Step 2:** `pnpm vitest run src/modules/site/opinioes.test.ts "src/app/p/(portal)/opiniao" src/app/p/navegacao.test.ts src/modules/portal/mural-regras.test.ts "src/app/p/(portal)/perfil" "src/app/p/(portal)/inicio"` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/portal src/modules/ajuda/portal.test.ts src/app/p`.
- [ ] **Step 5:** commit `feat(opinioes): opinião do paciente no portal, mural e Eu (P28-07)`.

**Pronto quando:** o paciente elegível opina, autoriza (na versão do texto que leu), altera, retira e apaga; o titular com opinião sempre acha o caminho para retirar e apagar. **Revisores obrigatórios:** `normas-cfn-lgpd` (texto da autorização, versão exibida, frase da média, retirada sem portão, menores), `revisor-interface` (formulário, região viva, erros, mural, 320 px) e `revisor-rls` (sessão com conta, trava, `auditRead` só em `/p/opiniao`).

---

### Task 8: Opiniões no painel e cartão "Opiniões novas"

**Files:**
- Modify: `src/modules/site/opinioes.ts` (parte da nutricionista) e `opinioes.test.ts`, `src/modules/inicio/cartoes.ts` (linha `opinioes-novas` na posição reservada, `aparece: () => true`; nenhuma chave nova em `RecursosLigados` e nenhuma leitura de `site_profissional` no `lerInicio`, SP-D77), `src/modules/busca/telas.ts` ("Opiniões dos pacientes", sinônimos "avaliações", "depoimentos"), `src/modules/ajuda/conteudo.ts` (guia `opinioes` com os textos e alvos da spec §6.2 "Textos dos guias", padrão `/^\/painel\/site\/opinioes$/`, **antes** do guia `site`), `e2e/painel-rotas.ts` (`/painel/site/opinioes`)
- Create: `src/app/painel/site/opinioes/{page,actions,config-form,lista}.tsx` (+ testes), `src/app/painel/inicio/opinioes-novas.tsx`, `src/modules/site/opinioes-corrida.test.ts`

**Comportamento:** spec US-564, US-567, US-568, RN-579, RN-581, RN-582, RN-584, RN-598, §6.2 e §7.3.
- `listarOpinioes(ctx, filtro)` (50 por página, "Mostrar mais"), `estatisticasDasOpinioes(ctx)` — **sem `auditRead`** (RN-598), só os campos da tela, nome como na lista de pacientes (Plano 18 D7).
- `publicarOpiniao(ctx, id, versao)`, `naoPublicarOpiniao(ctx, id, versao)`, `responderOpiniao(ctx, id, versao, texto)`: `SELECT … FOR UPDATE` da linha, versão diferente → `{ erro: 'mudou' }` sem gravar; no publicar, `sinaisNaOpiniao` sobre o texto travado e autorização presente (SP-D47); resposta com `sinaisDeResultado` → recusa; `termosDeSaudeNaResposta` → aviso.
- `salvarConfigDasOpinioes`: chaves no topo, "Salvar configuração", "Li o aviso" obrigatório para `opinioes_no_site` (CHECK do banco traduzido em mensagem); aviso sempre visível com a chave desligada (também sem JS).
- Selos "Nova", "No site", "Não publicada"; "Opinião publicada." + a frase extra quando o site não mostra; foco para a próxima opinião (ou o h1); vazios da §6.2; distribuição "5 de 5: 8 opiniões" com barras `aria-hidden`.
- Cartão "Opiniões novas" (`ler`: conta `nova`, `null` com zero; aparece com o pedido ligado ou não, RN-584).

- [ ] **Step 1: Testes que falham:** `opinioes.test.ts` (nutricionista): **RN-560:** cada função do painel (`listarOpinioes`, `publicarOpiniao`, `naoPublicarOpiniao`, `responderOpiniao`, `estatisticasDasOpinioes`, `salvarConfigDasOpinioes`) com papel diferente de `nutri` lança `Error` **antes** de abrir a transação (pool espiado sem `BEGIN`); lista e estatísticas sem `audit_log`; só os campos da tela (teste das chaves); publicar sem autorização → mensagem, sem 23514 cru; publicar com sinal → mensagem; **resposta (RN-581):** com sinal de resultado ("Que bom que perdeu 5 kg") → recusada com a mensagem da RN-566, nada gravado; com termo de saúde sem resultado ("diabetes") → gravada com o aviso "Sua resposta cita um termo de saúde: confira se não expõe o paciente."; filtro "Novas" marcado por padrão; **estatísticas (RN-582):** com os filtros de titular (arquivado e sem conta fora), opinião de 24 meses menos um dia conta e a de 24 meses mais um dia não, e "Total desde o início" conta as duas; configuração sem "Li o aviso" → mensagem; **regra 3:** responder com erro forçado não põe a resposta no log capturado. `opinioes-corrida.test.ts` (duas conexões): a tela lê a versão 1; o paciente altera para "Perdi 8 kg" (versão 2); `publicarOpiniao(…, 1)` → `mudou`, nada gravado, nenhum evento `opiniao_publicou`; `naoPublicar` e `responder` idem; publicar e o paciente alterar ao mesmo tempo → um espera o outro, sem 40P01. `cartoes.test.ts`: "Opiniões novas" com 2 novas e o pedido desligado aparece; com 0, não. Testes da página (chaves no topo, vazios, selos, região viva, foco).
- [ ] **Step 2:** `pnpm vitest run src/modules/site/opinioes.test.ts src/modules/site/opinioes-corrida.test.ts src/app/painel/site/opinioes src/modules/inicio` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm vitest run src/modules/ajuda src/modules/busca src/app/painel/rotas-axe.test.ts src/modules/agenda/inicio.test.ts`.
- [ ] **Step 5:** commit `feat(opinioes): opiniões no painel, estatísticas e cartão do Início (P28-08)`.

**Pronto quando:** a nutricionista lê, publica, não publica e responde sem nunca publicar uma versão que não leu, e o Início mostra as novas. **Revisores obrigatórios:** `revisor-rls` (corrida, `FOR UPDATE`, sem `auditRead`, eventos), `revisor-interface` (chaves, vazios, foco, distribuição) e `normas-cfn-lgpd` (aviso ao ligar, resposta).

---

### Task 9a: Opiniões do titular — exclusão, anonimização, rede e exportação (SP-D73)

**Files:**
- Modify: `src/modules/pacientes/lgpd.ts` (exclusão atendida, anonimização, rede), `src/modules/pacientes/exportacao-job.ts` (seção `opinioes`), `src/modules/pacientes/termo-paciente-textos.ts` **não muda** (C-566)
- Create: `src/modules/site/lgpd.test.ts`

**Comportamento:** spec US-574, RN-580, §10.
- `atenderPedidoExclusao`: `tx.delete(opinioes).where(eq(opinioes.patientId, p.id))` **depois** do UPDATE para `bloqueado` e junto do DELETE de `lembretes_rotina` (`lgpd.ts:186-212`), com o comentário da SP-D39.
- Anonimização: o mesmo DELETE depois de `anonimizado_em`.
- Rede em `anonimizarVencidos` (molde `apagarCadastrosDosAnonimizados`, `lgpd.ts:647`; contexto `worker`): apaga opinião de titular `bloqueado` ou anonimizado; erro registra só o motivo e o tenant (regra 3); sem fila nova.
- `dados.json`: `opinioes[]` com nota, comentário, autorização (data e versão), "mostrar como", situação, resposta e datas (US-574).
- Guarda da IA (RN-597): `src/modules/ia/**` não importa `src/modules/site/**`.

- [ ] **Step 1: Testes que falham:** `lgpd.test.ts`: exclusão atendida apaga na mesma transação e o evento `excluir` fica no `audit_log` (com `patient_id`); a opinião sai do site e da média na hora; anonimização apaga; rede apaga a opinião sobrevivente de bloqueado (semeada pelo dono, simulando a imagem antiga) e de anonimizado, e não toca a de titular ativo; `exportacao.test.ts` (seção `opinioes` com as chaves da US-574; nenhuma opinião de outro paciente); guarda da IA.
- [ ] **Step 2:** `pnpm vitest run src/modules/site/lgpd.test.ts src/modules/pacientes/lgpd.test.ts src/modules/pacientes/exportacao.test.ts src/modules/ia` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(opinioes): direitos do titular sobre as opiniões (P28-09a)`.

**Pronto quando:** a exclusão atendida, a anonimização e a rede apagam, e a exportação leva as opiniões. **Revisores obrigatórios:** `revisor-rls` (ordem das travas, rede, `opinioes_sem_apagar`) e `normas-cfn-lgpd` (exclusão, exportação).

---

### Task 9b: Opiniões no site e fechamento do PR 2

**Files:**
- Modify: `src/modules/site/publico.ts` (`app_opinioes_resumo()`, `app_opinioes_publicadas(6)`), `src/components/site/site-profissional.tsx` (seção "Opiniões de pacientes" com a média, as opiniões, a resposta e o aviso), `src/modules/site/opinioes.ts` (`opinioesParaPrevia(tx)`, sem `auditRead`, RN-598), `CLAUDE.md` (conferir as frases da T4; regra 8 com a prévia), `docs/operacao/site-opinioes.md`
- Create: `e2e/site-opinioes.spec.ts`

**Comportamento:** spec US-569, RN-582, §9.3.
- Site: média e total com 5 ou mais; até 6 opiniões com "{n} de 5", nome, mês/ano, comentário e resposta; aviso fixo; plurais ("1 opinião").

- [ ] **Step 1: Testes que falham:** `publico.test.ts` (opiniões no site: limiar, chaves, ordem, titular arquivado ou sem conta fora — SP-D40; prévia × público iguais sobre a mesma semente; `opinioesParaPrevia` sem `audit_log`).
- [ ] **Step 2:** `pnpm vitest run src/modules/site/publico.test.ts src/modules/site/opinioes.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `pnpm test` da sessão (escalonado), `pnpm typecheck && pnpm lint`.
- [ ] **Step 5 (fechamento do PR 2):** E2E `e2e/site-opinioes.spec.ts` (IP `10.9.28.110`–`.129`; tudo no consultório `e2e-site` com a nutricionista `E2E_SITE`, para o `e2e/agenda.spec.ts` da mesma rodada continuar vendo `/n/e2e-consultorio` sem site; um paciente novo por execução: maior, com conta e consulta realizada criados pelo próprio teste, e cada passo mira **a opinião desse paciente** — as das execuções anteriores continuam em "Novas"): a nutricionista preenche e publica o site e abre `/n/e2e-site` a 375 px (CS-560); liga as opiniões; o paciente opina com autorização; a nutricionista publica; o site mostra a opinião; o paciente retira a autorização e ela some na próxima requisição (CS-561); o paciente altera e a nutricionista recebe "Esta opinião mudou" ao publicar a versão antiga. Axe (no `e2e-site`, SP-D72) de `/painel/site`, `/painel/site/previa`, `/painel/site/opinioes`, `/n/e2e-site` nos três estilos (a nutricionista `E2E_SITE` troca o "Estilo do site" pelo editor e salva antes de cada rodada; claro e escuro por `emulateMedia`) e `/p/opiniao` nos estados da §7.4 (pacientes semeados), nos três modos, a 320/360 px. `pnpm e2e:seed && pnpm build && APP_URL=http://localhost:310x pnpm test:e2e e2e/site-opinioes.spec.ts e2e/agenda.spec.ts e2e/acessibilidade.spec.ts e2e/acessibilidade-painel.spec.ts e2e/portal.spec.ts`. Manual técnico pelo `guardiao-manual`: cap. 02 (tabelas, funções, gatilhos, eventos com `patient_id`), cap. 05 (site, opiniões), cap. 01 (§1.5–1.7: `src/modules/site`, rotas `/painel/site*`, `/api/painel/site/foto`, `/p/opiniao`), cap. 04 (§4.2.8: a exclusão atendida e a anonimização apagam as opiniões), cap. 06 (o job de retenção apaga opiniões de titular bloqueado ou anonimizado; volta atrás do PR 2 perto da seção da imagem antiga) e cap. 07 (semente `e2e-site`, `SEMEADA_PELO_DONO`, testes com duas conexões); guias `site`, `opinioes` e `configuracoes` + 1 sobre a `main`. Manual do usuário e Central de Ajuda (SP-D75): proposta dos artigos "Site profissional" e "Opiniões dos pacientes" e do artigo do paciente "Sua opinião", com as capturas, em `../.sessoes/plano28-propostas-manual-usuario-e-ajuda.md`. Runbook com a seção "Volta atrás" final. Commit `feat(opinioes): opiniões no site e fechamento do PR 2 (P28-09b)`.

**Pronto quando:** PR 2 completo; nenhuma opinião vai ao site sem autorização e aprovação da versão lida. **Revisores obrigatórios:** `revisor-rls` (projeções, prévia sem `auditRead`), `normas-cfn-lgpd` (aviso do site) e `guardiao-manual`.

---

## PR 3 — Fase B (fatias, sem migration)

### Task 10: Fase B — "Onde atendo", busca da recepção, cartões de 25 e 29, telas novas

Cada fatia é um PR pequeno a partir da `origin/main` do momento, com o próprio ciclo TDD e commit. Se o plano dono entrar na `main` **depois** do fechamento do 28, a fatia vira tarefa daquele plano (o contrato está na spec, RN-585 e §13).

**T10a — "Onde atendo" (portão: 23 PR 1 e 28 PR 2 na `main`).** Files: `src/modules/site/publico.ts`, `src/components/site/site-profissional.tsx`, `src/app/painel/site/editor-form.tsx` (chave "Mostrar onde atendo"). Comportamento (RN-572, SP-D74): `app_locais_para_agendamento()` devolve todos os locais ativos; o módulo filtra `agendamento_online` e mantém a ordem da projeção; presencial com nome, cidade e endereço só com `mostrar_endereco`; online como "{nome} · Online", sem cidade nem endereço. Testes: só os locais com `agendamento_online` (um local ativo sem ele fica fora), nome e cidade, endereço só com `mostrar_endereco`, o online com "Online" e sem cidade, nunca `link_sala` nem arquivado (chaves fechadas, US-563 "Onde atendo"); chave desligada → some. Fechamento da fatia: manual técnico cap. 05, artigo "Site profissional" da Central de Ajuda (proposta) e, se a T11 já tiver fechado, a conferência da Debby (CS-560) refeita com "onde atende". Revisores: `revisor-rls`, `revisor-interface`. Commit `feat(site): onde atendo (P28-10a)`.

**T10b — Busca da recepção (portão: 26 PR 2 na `main`).** Files: `src/modules/busca/{busca,telas}.ts` (ramo `recepcao`: só `pacientes` pela projeção e RLS dela, link `/painel/cadastro/{id}`, e telas com `papeis` incluindo `recepcao` e `href` em `ROTAS_DA_RECEPCAO`; conteúdos e modelos nem consultados), `src/app/api/painel/busca/route.ts` (`requireApiEquipe`), `src/app/painel/rotas-da-recepcao.ts` (+ `/painel/busca` e `/api/painel/busca`, se o 26 não acrescentou), `src/app/painel/layout.tsx` (a condição `role === 'nutri'` da T3 sai: a prop `busca` vai a `nutri` e `recepcao`), cabeçalho da recepção, `src/modules/ajuda/conteudo.ts` (passo `busca` no guia `recepcao-inicio` do 26, + 1). Testes (CS-566, US-573): sessão `recepcao` vê só os grupos "Pacientes" e "Telas", sem bloqueado/anonimizado, sem "Site profissional", "Conteúdos", "Configurações"; nenhuma consulta a `contents`/`meal_plans`/`anamnesis_templates` (espiar o SQL); sem `audit_log`; o layout passa a `busca` à recepção. Fechamento da fatia: manual técnico cap. 03 (§3.7 Guardas por papel: o ramo por papel da busca) e cap. 05; manual do usuário, aba "Recepção" (o campo Buscar), e o artigo "Busca" da Central de Ajuda com o que a recepção acha (proposta). Revisores: `revisor-rls`, `guardiao-manual`. Commit `feat(busca): busca da recepção (P28-10b)`.

**T10c — Cartões "Mensagens" (25) e "Tarefas de hoje" (29) (portão: o plano dono na `main` com a variante `(tx)`).** O pedido das variantes `contadorDeMensagensNaTransacao(tx)` e `tarefasDoInicioNaTransacao(tx)` ainda não está nos documentos do 25 nem do 29 (a spec do 29, RN-609, cita só `tarefasDoInicio(ctx)`): a orquestradora confirma com as sessões e o pedido entra nos planos deles; sem a variante, a fatia não abre (abrir `withTenant` dentro do `ler` quebraria a transação única, RN-585). Files: `src/modules/inicio/cartoes.ts` (linhas `mensagens`, `tarefas` nas posições reservadas), `src/app/painel/inicio/{mensagens,tarefas}.tsx`. Testes: só números, sem nome nem texto; plurais da §6.2 ("Nenhuma para hoje · 1 atrasada"); continua **uma** transação no `lerInicio` (o `ler` usa `contadorDeMensagensNaTransacao(tx)` / `tarefasDoInicioNaTransacao(tx)`); sem `audit_log`. Os cartões "Solicitações" e "Aniversariantes de hoje" do 23 entram aqui só se o 23 não os tiver acrescentado no rebase dele. Revisores: `revisor-rls`, `revisor-interface`. Commit `feat(inicio): cartões de mensagens e tarefas (P28-10c)`.

**T10d — Telas novas no catálogo (a cada plano que entrar).** Files: `src/modules/busca/telas.ts` e `FORA_DA_BUSCA`, `FONTES_DE_MODELOS`. Lista conferida nos planos em 17/11/2026 (reconferir a cada rebase; a guarda inversa da T2 pega o que faltar no menu, no `DO_HUB` e em `CARTOES`, mas não as abas):
- **19:** telas `/painel/planos/refeicoes`, `/painel/planos/listas` e `/painel/planos/referencias` (`/painel/alimentos` já existe e entra na T2); fontes de modelo `refeicoes_modelo` ("Refeição pronta", link `/painel/planos/refeicoes/{id}`) e `listas_substituicao` ("Lista de substituição", link `/painel/planos/listas/{id}`), sempre sem linha de paciente.
- **20 PR 2 e 26:** Financeiro e Relatórios.
- **21:** Avaliação física.
- **22:** `/painel/exames` (catálogo e modelos de solicitação), `/painel/prescricao` e `/painel/prescricao/itens`; fontes de modelo de solicitação de exames **e** de modelo de prescrição e itens salvos.
- **23:** "Locais de atendimento" (`/painel/agenda/locais`), `/painel/agenda/solicitacoes`, `/painel/agenda/aniversariantes`, `/painel/agenda/imprimir`.
- **25:** Mensagens. **27:** Questionários (`/painel/questionarios`), Metas; fonte própria de questionário (`anamnesis_templates` com `finalidade = 'questionario'`, sem `arquivado_em`, "Questionário", link `/painel/questionarios/{id}`) e de metas; a fonte de anamnese ganha `finalidade = 'anamnese'` se o 27 não a pôs no rebase dele. **29:** Tarefas, Formulários.

Teste: o de RN-590 (rota existe), a guarda inversa e, nas fontes novas, os mesmos testes negativos da T2 (sem modelo de paciente, sem `audit_log`; com o 27, o questionário só no grupo dele). Revisor: `revisor-rls` nas fontes. Commit `feat(busca): telas e modelos de <plano> (P28-10d)`.

**Pronto quando:** cada fatia verde e revisada; as que ficarem para depois do fechamento registradas no backlog com o portão.

---

### Task 11: Fechamento do plano

**Files:** `docs/superpowers/specs/2026-11-17-nutridebby-28-site-opinioes-painel-design.md` (decisões SP-D53 a SP-D77 para a §14), `docs/superpowers/specs/2026-09-27-nutridebby-mvp-historias.md` (tabela "Textos de interface e mensagens" do Plano 28 no fim, com os textos da §6.2 da spec), `docs/manual-tecnico/{README,01,02,03,04,05,06,07}.md`, `test/carga/{seed.ts,cenario.js}`, `docs/operacao/site-opinioes.md`, índice dos planos, backlog, Central de Ajuda e manual do usuário (Docs), `.claude/agent-memory/**`, `../.sessoes/pacote-advogado-e09.md` (fora do repositório).

- [ ] **Step 1:** guias e testes (`pnpm vitest run src/modules/ajuda`): cada rótulo citado entre aspas existe num `.tsx` ou numa pasta de `TSX_FORA`.
- [ ] **Step 2: Carga (CS-564, CS-565, RNF-560):** cenários novos no fim de `test/carga/cenario.js` — "Início com todos os cartões ligados" (p95 ≤ 800 ms, uma transação), "busca com 3.000 pacientes" (p95 ≤ 300 ms) e "site público com opiniões" (`/n/<slug>` do consultório de carga, p95 ≤ 600 ms, uma transação no contexto `publico`); semente sintética em `test/carga/seed.ts` (opiniões e site publicado do consultório de carga). Se a busca passar do p95: índice trigram sobre a expressão de `listarPacientes` vira migration de um plano seguinte (SP-D33), registrado no backlog.
- [ ] **Step 3:** manuais — técnico pelo `guardiao-manual`, conferindo o que os fechamentos dos PRs escreveram: caps. 01 (§1.5 mapa de `src/` com `site`, `busca` e `inicio`; §1.6 módulos; §1.7 rotas novas, inclusive `/api/painel/busca` e `/api/painel/site/foto`), 02, 03 (§3.7, se a T10b entrou), 04 (§4.2.8), 05, 06 (retenção e volta atrás) e 07 (o que muda: guarda inversa do catálogo, semente `e2e-site`, `SEMEADA_PELO_DONO`, testes com duas conexões, cenários de carga), glossário e divergências no `README.md`; usuário: abas da nutricionista, do paciente ("Sua opinião") e, com a T10b, da recepção, com as capturas novas; Central de Ajuda: artigos "Site profissional", "Opiniões dos pacientes", "Busca" e o do paciente "Sua opinião" (conferir o que os PRs 1 e 2 já publicaram). Pendências externas: P-S1 em `.claude/agent-memory/normas-cfn-lgpd/pendencias-consulta-crn3.md`; **P-S2 em `../.sessoes/pacote-advogado-e09.md`** (texto da autorização, aviso do site, base legal da opinião não publicada, retenção); P-S3 (conferir o DOU em dezembro) e P-S4 (a Debby confere os textos, os guias, os estilos e a tabela de casos do detector) como itens do backlog; runbook com a conferência da Debby (CS-560: publicar em menos de 15 minutos, sem ajuda — se a T10a ainda não entrou, a conferência fica registrada sem "onde atende" e é refeita no fechamento da T10a).
- [ ] **Step 4:** `pnpm test` inteiro (escalonado), `pnpm lint`, `pnpm typecheck`, E2E completo.
- [ ] **Step 5:** commit `docs(site): fechamento do Plano 28 (P28-11)`.

**Revisores obrigatórios:** `guardiao-manual` (manuais e ajuda) e `normas-cfn-lgpd` (pacote E-09, perguntas ao CRN-3).

---

## Depois das tarefas (fluxo do CLAUDE.md)

Para cada PR (1, 2 e cada fatia da Fase B): revisão final do branch (workflow, com `revisor-rls` — RLS, funções `SECURITY DEFINER`, gatilhos, eventos, `staff_only`, `site_so_publicado_ao_publico`, busca sem rastro —, `normas-cfn-lgpd` — publicidade do CFN, autorização, exclusão, exportação —, `revisor-interface` — combobox, estilos, regiões vivas, foco, 320 px, os dois temas — e `guardiao-manual`) → uma onda de correções → `/code-review high` no PR **uma vez** → correções Critical/Important (Minor para o backlog) → re-revisão **só do diff das correções** → `/security-review` (contexto `publico`, projeções, foto e `signFileUrl`, links externos, termo da busca, corrida da moderação) → merge **só com o OK do dono** (merge = deploy; sem merge das 03h às 07h30 BRT; sem snapshot da Hostinger). Se sobrar Critical/Important confirmado depois da re-revisão, parar e avisar o dono.

Agentes por tarefa (resumo): `revisor-rls` (T1, T2, T4, T5, T6b, T7, T8, T9a, T9b, T10a–d), `normas-cfn-lgpd` (T4b, T5, T6b, T7, T8, T9a, T9b, T11), `revisor-interface` (T1, T3, T5, T6a, T6b, T7, T8, T10a, T10c), `guardiao-manual` (T3, T9b, T10b, T11). A sessão avisa a orquestradora a cada etapa (início, PR aberto, CI verde, revisão, pronto para merge) para o painel do backlog Paridade Dietbox. Antes do merge do PR 2: runbook pronto e as chaves das opiniões desligadas por padrão (o site também nasce não publicado).

---

## Conferência do plano contra o código (17/11/2026)

Feita no worktree `nutridebby-28` (`main` 07756c4 + spec v0.2) e nos worktrees dos Planos 19 a 29.

| Achado | Onde no código | Tratamento |
|---|---|---|
| `findPublicoViolations` exige só `publico_sem_<cmd>` em tabela liberada | `src/db/rls-guard.ts:152-176` | Nome `site_so_publicado_ao_publico` (SP-D50), como o 23 (AG-D64) |
| O isolamento semeia como `nutri`, em ordem alfabética, e os negativos esperam a mensagem da RLS da própria tabela | `test/isolamento.test.ts:187,309-315,379-383` | `SEMEADA_PELO_DONO`, fora de `COM_MAE`, gatilho decide o papel antes (SP-D51) |
| O teste do `publico` exige linha visível em tabela liberada | `test/isolamento.test.ts:474` | Fábrica com `publicado_em = now()` |
| Arquivado não entra no portal | `src/modules/portal/vinculos.ts:10` | Projeções só com titular com acesso (SP-D40) |
| O `audit_log` não copia conteúdo | `drizzle/0007_auditoria_funcoes.sql:7-8` | Eventos próprios por gatilho (SP-D46) |
| Moldes de "sem apagar" por estado | `drizzle/0120_lembretes_rotina_sem_apagar.sql`, `drizzle/0125_rls_patient_cadastro.sql:35-47` | `opinioes_sem_apagar` (SP-D48) |
| A exclusão atendida apaga o que não é obrigatório na hora | `src/modules/pacientes/lgpd.ts:186-212`; rede em `:647` | T9a |
| `processarCapa` não aceita HEIC | `src/modules/conteudo/capa.ts:8,15` | HEIC fora (RN-568) |
| `AgendarForm` com cores fixas e `semanaHref` sem âncora | `src/app/n/[slug]/agendar-form.tsx:51,119,121,126,149,164,173` | T6a |
| `/n` só no claro; `cores.test.ts` não varre `src/app/n` | `src/app/globals.css:10-13`; `src/app/painel/cores.test.ts:7` | T6a, T6b |
| Ids, `data-guia` e ordem do Início | `src/app/painel/page.tsx:46-181` | T1 |
| `guiaDaRota` pega o primeiro guia; versões de `boas-vindas` (3) e `configuracoes` (8); `TSX_FORA` | `src/modules/ajuda/conteudo.ts:20,347,428`; `conteudo.test.ts:13` | T3, T5, T8 |
| Mural: união fechada, janela de 7 dias | `src/modules/portal/mural-regras.ts:14,57,83-91` | T7 |
| Seções do portal | `src/app/p/navegacao.ts:8-14` | T7 |
| Busca de `listarPacientes` usa `unaccent(...) ilike` | `src/modules/pacientes/pacientes.ts:299-301` | RN-588 e T2 |
| Semente do E2E apaga a agenda do `e2e-consultorio` a cada execução | `scripts/e2e-seed.ts:108-121` | T4 apaga também o site |
| `contadorDeMensagens(ctx)` do 25 e `tarefasDoInicio(ctx)` do 29 abrem `withTenant` próprio | plano do 25 (`:231`); spec do 29 (RN-609) | Variantes `(tx)` (RN-585), T10c |
| `10.9.28.26` já usado | `e2e/ia-modelos.spec.ts:5` | Bloco `10.9.28.100`–`.139` (SP-D54) |
| O Início grava `auditRead` `diario` do paciente da próxima consulta (uma vez por dia) | `src/modules/agenda/inicio.ts:60,73-80` | RN-586 reescrita, T1 (SP-D62) |
| `audit_log` com `patient_isolation`; Histórico filtra por `audit_log.patient_id`; rótulo por `rotuloDaAcao` | `drizzle/0007_auditoria_funcoes.sql:52`, `0000:41-50`; `src/modules/plataforma/audit.ts:112-150`; `historico-acessos.tsx:35-36` | Eventos com `patient_id` e rótulos próprios, T4b (SP-D63) |
| O migrador do Drizzle roda as migrations pendentes numa transação só | `drizzle-orm/pg-core/dialect.js` (`session.transaction`) | Sem `NOT VALID`/`VALIDATE` (SP-D64) |
| O molde da foto trava a linha dona no `antesDaReserva` | `src/modules/conteudo/arquivos.ts:43-48` | Foto antes do primeiro "Salvar" (SP-D65), T5 |
| Modelo sugerido pela IA não aprovado abre no editor (`buscarModelo` sem `usavel`) e a lista o marca | `src/modules/pacientes/anamnese.ts:70,77`; `plano-alimentar/modelos.ts:15,44` | Aparece na busca com a marca (SP-D69), T2 |
| A página pública só tem cor fixa no formulário | `src/app/n/[slug]/agendar-form.tsx:51,119,121,126` | T6a separada (SP-D73) |
| Semente do E2E roda com o papel `worker` e arquiva os pacientes do `e2e-consultorio` | `scripts/e2e-seed.ts:109,130` | Consultório `e2e-site` semeado pelas sessões de cada papel (SP-D72) |
| Pacote do advogado fora do repositório | `../.sessoes/pacote-advogado-e09.md` | P-S2 na T11 |

---

## Coordenação

Conferido em 17/11/2026: `nutridebby-b` (19, `plano-19-seed-usda`, 67b21d3), `nutridebby-c` (23 em execução, `plano-23-agenda-2`, 0f5a4a0, T1 na fila), `nutridebby-21` (0c7c2a1), `nutridebby-22` (17cd303), `nutridebby-25` (fb13aba), `nutridebby-26` (3794be9), `nutridebby-27` (540b395, spec) e `nutridebby-29` (spec, sem commit). Os branches andam: reconferir na T1, antes do §5 do PR 2 e antes de cada fatia da Fase B.

### Conflitos com os Planos 19 a 23

| Onde | Quem | Conflito | Como resolver |
|---|---|---|---|
| `drizzle/` | 19, 21, 22, 23 (cada um com migration) | Números, journal e `when` | §5: o PR 2 gera de novo sobre a `main`; um PR com migration por vez; o PR 1 e a Fase B não têm migration |
| `src/app/painel/page.tsx`, `src/modules/agenda/inicio.ts` (+ teste) | 23 (cartões "Solicitações" e "Aniversariantes de hoje"; `inicio.test.ts` nas T2, T8 e T10 de lá) | O 28 troca a grade fixa pelo registro | PR 1 do 28 depois do 23 PR 3; se inverter, o 23 acrescenta duas linhas do registro (SP-D55) |
| `src/app/n/[slug]/{page,agendar-form}.tsx`, `agendamento-publico.ts` (+ testes) | 23 (local, CRN no cabeçalho, pedidos; PR 2 e PR 3) | Site em volta da página; formulário com tokens | PR 2 do 28 depois do 23 PR 3; o site usa o cabeçalho com CRN do 23; a migração do formulário parte do arquivo da `main` |
| `app_locais_para_agendamento()` | 23 PR 1 | "Onde atendo" | T10a (sem função nova) |
| `src/db/schema/platform.ts` (`stored_files`), `armazenamento.ts` (`TipoDeArquivo`) | 21, 22 (tipos de arquivo de documento/exame, se criarem) | Mesmo CHECK | Na regeneração, partir do CHECK da `main` e acrescentar `site_foto` no fim |
| `src/app/painel/configuracoes/page.tsx` (`CARTOES`), guia `configuracoes` | 19, 21, 22, 23 | Cartão "Site profissional"; versão do guia | Cartão no fim; versão + 1 sobre a da `main`, uma vez por plano |
| `src/modules/pacientes/{lgpd,exportacao-job}.ts` (+ testes) | 19, 20 PR 2, 21, 22, 23 | Seções do `dados.json`, passos da exclusão e da anonimização | Só acrescentar; o DELETE das opiniões ao lado do de `lembretes_rotina`, depois do bloqueio |
| `test/isolamento.test.ts`, `rls-guard.ts`, `audit-guard.ts`, `CLAUDE.md`, `ENTIDADE_ROTULO` | 19, 21, 22, 23 | Entradas novas; o `SEMEADA_PELO_DONO` é constante nova | Só acrescentar; `SEMEADA_PELO_DONO` logo depois de `PAPEL_DA_FABRICA` |
| `src/modules/busca/telas.ts`, `FONTES_DE_MODELOS` | 19 (`/painel/planos/{refeicoes,listas,referencias}`; modelos `refeicoes_modelo` e `listas_substituicao`; marcador de modelo em `meal_plans`, se mudar), 20 (Financeiro), 21 (Avaliação física), 22 (`/painel/exames/*`, `/painel/prescricao` e `/prescricao/itens`; modelos de solicitação e de prescrição), 23 (`/painel/agenda/{locais,solicitacoes,aniversariantes,imprimir}`) | Telas e modelos | T10d com a lista completa, ou o plano que entrar depois acrescenta; a guarda inversa da T2 quebra o CI se um destino do menu, do `DO_HUB` ou de `CARTOES` ficar fora; o filtro `patient_id is null` é reconferido no rebase do 19 |
| `e2e/painel-rotas.ts`, `e2e/acessibilidade*.spec.ts`, `scripts/e2e-seed.ts` | todos | Rotas e semente | Só acrescentar; blocos de IP próprios (21 = `10.9.21.x`, 22 = `10.9.22.x`, 23 = `10.9.23.x`, 28 = `10.9.28.100`–`.139`) |
| `src/modules/ajuda/conteudo.ts` (+ teste) | 19, 20 PR 2, 21, 22, 23 | Guias `boas-vindas`, `configuracoes`, novos | Só acrescentar; versão + 1 sobre a da `main` |
| `docs/manual-tecnico/{02,05}` | todos | Seções novas | Seções no fim; rebase |
| `src/worker/index.ts`, `src/jobs/queues.ts` | 19, 22, 29 | — | O 28 não mexe (C-562) |

### Conflitos com os Planos 25 a 29 (mesma onda ou seguinte)

| Onde | Quem | Conflito | Como resolver |
|---|---|---|---|
| `src/app/painel/cabecalho.tsx`, `navegacao.ts`, `menu-painel.tsx` | 25 (item "Mensagens"), 26 (`MenuConta`, menu por papel), 29 (`ITEM_TAREFAS`) | Campo de busca; `DO_HUB` | Bloco novo entre o menu e a direita, prop opcional; `DO_HUB` só no fim; o 28 não acrescenta item de menu |
| Cartões do Início | 25, 29 | Contrato RN-585 | **Pedido à orquestradora (ainda não confirmado: os documentos do 25 e do 29 não têm as variantes; a spec do 29, RN-609, cita só `tarefasDoInicio(ctx)`):** o 25 exporta `contadorDeMensagensNaTransacao(tx)` e o 29 `tarefasDoInicioNaTransacao(tx)` (a versão `(ctx)` chama a `(tx)`), e o pedido entra nos planos deles; T10c só abre com a variante |
| `ROTAS_DA_RECEPCAO`, `recepcao_negada` | 26 | Busca da recepção; tabelas novas negadas | T10b; se o 26 PR 2 entrar antes do PR 2 do 28, `app_enable_tenant_rls` já nega a recepção; se depois, o laço do 26 nega |
| `src/app/painel/layout.tsx` (`requireEquipe`), `src/app/painel/page.tsx` (`InicioDaRecepcao`) | 26 T8 | A prop `busca` no layout; o `page.tsx` reescrito pela T1 | `busca` só com `role === 'nutri'` até a T10b (SP-D70, teste); a T1 preserva o ramo da recepção |
| `FUNCOES_COM_PAPEL`, `findPapelEmFuncoesViolations`, `findRecepcaoViolations` (`rls-guard.ts`) | 26 PR 2 (RN-511, T5b) | As funções novas do 28 citam `'nutri'`/`app_current_role` e quebrariam o CI | Entradas com a decisão para a `recepcao` (spec §9.6) na T4, se o 26 PR 2 entrar antes do 28 PR 2; senão, o Step 0 da T5b do 26 decide (avisar pela orquestradora) |
| `anamnesis_templates.finalidade` | 27 PR 1 | Questionários no grupo "Modelos" como anamnese (link 404) | Filtro na T2 se a coluna já existir; senão o 27 acrescenta no rebase dele (avisar pela orquestradora); fonte de questionário na T10d (SP-D69) |
| `stored_files_tipo_valido` | 25 (`chat_anexo`, `chat_anexo_original`), 29 (`formulario_pdf`) | Mesmo CHECK | Partir do CHECK da `main` na regeneração |
| `src/app/p/navegacao.ts` (`tambem` de "Eu"), `mural-regras.ts` | 25 (portal da conversa), 27 (questionário e metas no portal) | `/p/opiniao` em "Eu"; tipo `opiniao` no mural | Só acrescentar no fim |
| `src/modules/ajuda/conteudo.ts` | 25, 26, 27, 29 (`boas-vindas`, `configuracoes`, `modelos` + 1) | Versões | + 1 sobre a da `main` no rebase |
| Busca de tarefas e notas | 29 | O 29 recomenda não buscar notas nem detalhes de tarefa na v1 | O 28 não busca; o 29 pode acrescentar títulos de tarefa a `FONTES_DA_BUSCA` |
| Cartão "Questionários respondidos" | 27 (sugere) | Fora do briefing | Não entra na v1 (SP-D28 vale); o 27 pode acrescentar a linha no registro |
| Numeração | 27 (520–559), 29 (600–639) | — | 28 em 560–599 e SP-Dn |

### Ordem no trem (proposta; a orquestradora decide)

1. Trem das ondas 1–3 como está (… 19 → 20 PR 2/PR 3 → 23 PR 1 → 21/22 PR 1 na fila de migrations, pela prontidão → 23 PR 2 → 23 PR 3 → 25 → 26).
2. **28 PR 1** (sem migration) logo depois do 23 PR 3 — pode furar a fila de migrations (só o trem de CI).
3. **28 PR 2** na fila de migrations, depois do 23 PR 3 e de todo PR com migration já na fila (25, 26, 27, 29 na ordem de prontidão); refaz o §5 a cada PR com migration que entrar antes.
4. **28 Fase B**, cada fatia quando o dono estiver na `main` (T10a logo depois do 28 PR 2; T10b depois do 26 PR 2; T10c depois do 25/29).

---

## Decisões

### Decisões da spec que este plano usa

SP-D1 a SP-D52 (spec §14.1), todas. As que mudam a forma das tarefas: SP-D2/SP-D3/SP-D50 (tabela própria, `staff_only`, RESTRICTIVE fora do prefixo: T4), SP-D26 e SP-D29 (registro, recepção à parte: T1), SP-D30 a SP-D36 e SP-D52 (busca: T2, T3, T10b), SP-D37 (dois PRs: "Ordem de entrega"), SP-D39/SP-D48 (apagar: T4, T9), SP-D40/SP-D41 (titular com acesso; retirada sem portão: T4, T7, T9), SP-D42 (duas listas: T5, T7, T8), SP-D43 (estilos: T6), SP-D45 (publicar salva: T5), SP-D46 (eventos: T4), SP-D47 (versão: T4, T8), SP-D49 (chaves no topo: T8), SP-D51 (isolamento: T4).

### Decisões novas deste plano (vão para a spec na T11)

| ID | Decisão | Porquê |
|---|---|---|
| SP-D53 | **O código do 28 roda na sessão (a, b ou c) que a orquestradora designar**; o worktree `../nutridebby-28` é só de documento e sai antes, com OK do dono | O git não deixa o mesmo branch em dois worktrees, e porta e banco são os da sessão (§3) |
| SP-D54 | **Bloco de IP do E2E `10.9.28.100`–`.139`** (`.100`–`.104` busca, `.110`–`.129` site e opiniões, `.130`–`.139` Fase B) | Regra da orquestradora (sufixo = número do plano); o `10.9.28.26` já é do Plano 14B-1 |
| SP-D55 | **PR 1 sem migration**, fora da fila de migrations; vai depois do 23 PR 3, ou antes se a orquestradora inverter (o 23 acrescenta duas linhas do registro) | O registro de cartões e a busca não dependem de banco novo; segurar o PR 1 atrás da fila não reduz risco |
| SP-D56 | **Fase B fatiada** (T10a–T10d), cada fatia um PR pequeno quando o dono estiver na `main` | Os donos (23, 25, 26, 29) entram em momentos diferentes; nenhuma fatia espera as outras |
| SP-D57 | **Peças `SECURITY DEFINER` provadas num `describe` novo no fim de `src/db/migrate-owner.test.ts`** | Único cluster com dono `NOBYPASSRLS`, como em produção; com o superusuário dos outros testes passariam sem provar nada (molde AG-D54) |
| SP-D58 | **T4 em três subtarefas (4a schema/RLS, 4b gatilhos, 4c funções), um PR só** | Revisão do `revisor-rls` por peça, sem PR de banco sem uso |
| SP-D59 | **Runbook `docs/operacao/site-opinioes.md` desde a T4**, com "Volta atrás" por PR | A imagem anterior ignora o site e não apaga opiniões; documentar que voltar é seguro e que a rede limpa depois |
| SP-D60 | **A leitura da própria opinião pelo paciente chama `auditRead`** (entidade `opinioes`); a lista e as estatísticas do painel não | O portal lê dado do titular como as outras telas do portal (regra 8); a exceção do painel (RN-598) é a da avaliação do serviço em lista, escrita na regra 8 |
| SP-D61 | **`SEMEADA_PELO_DONO` fica logo depois de `PAPEL_DA_FABRICA`** em `test/isolamento.test.ts` | Arquivo disputado: posição fixa facilita o rebase dos outros planos |
| SP-D62 | **O Início mantém o `auditarDiarioUmaVezNoDia` da "Próxima consulta"**; só os cartões novos ficam sem `auditRead`, e o teste confere a linha `diario` de hoje e mais nenhuma | A contagem do diário de um paciente nomeado é leitura de saúde (regra 8; decisão do dono de 04/10/2026); "nenhum `audit_log`" levaria a apagá-la (revisão rls I1) |
| SP-D63 | **Eventos das opiniões com `patient_id = NEW.patient_id`**; no Histórico, ação própria em `rotuloDaAcao` ("Autorizou publicar", "Retirou a autorização", "Publicou no site", "Não publicou") e entidade "Opiniões sobre o atendimento"; o `alterar` do mesmo UPDATE continua visível; a retirada grava só "retirou" | Sem `patient_id`, a `patient_isolation` recusa o evento do paciente e o da nutricionista some do Histórico; sem rótulo, aparece "Criou"; o `audit_log` não tem id de transação para esconder o `alterar` com segurança (revisão rls I2; completude 7) |
| SP-D64 | **CHECKs de `stored_files` por DROP/ADD na gerada, sem `NOT VALID`/`VALIDATE`** | O migrador roda tudo numa transação; o `DROP CONSTRAINT` já pega ACCESS EXCLUSIVE até o commit (revisão rls M1) |
| SP-D65 | **A foto pode chegar antes do primeiro "Salvar"**: o `antesDaReserva` cria a linha (`on conflict do nothing`) e a trava (`for update`) | Dois envios ao mesmo tempo sem linha deixariam um `stored_files` órfão contado na cota; exigir salvar antes é atrito sem ganho (revisão rls M2) |
| SP-D66 | **`nome_no_site` sobe a `versao`** como nota, comentário e "mostrar como" | Senão o "Aparece como" de uma opinião publicada mudaria sem nova leitura (SP-D47; revisão rls M3) |
| SP-D67 | **A versão da autorização vem do formulário e é comparada na transação**; o banco aceita só o formato `opiniao-publicar-{n}.{n}` | Um deploy entre a tela e o envio gravaria uma versão que o paciente não leu (molde 14A T6); fixar a versão no gatilho pediria migration a cada texto (revisão rls M4, em parte) |
| SP-D68 | **Reautorizar volta a "Novas" e anula a moderação**, mesmo depois de um "Não publicar" | O CHECK exige moderação nula com `nova`; a autorização nova é um consentimento novo e pede nova decisão (revisão rls M5) |
| SP-D69 | **Busca de modelos:** sugestão da IA não aprovada aparece com " · Sugestão da IA — revise"; anamnese só `finalidade = 'anamnese'` com o 27; questionário em fonte própria (T10d) | A lista de modelos mostra a sugestão com a mesma marca e abre o editor dela; sem o filtro, o questionário levaria a um 404 (completude 3 e 15) |
| SP-D70 | **Campo de busca só para a `nutri` até a T10b**, e a T1 preserva o Início da recepção do 26 | Com o layout do 26 (`requireEquipe`), a recepção veria um campo que dá 403 (completude 2) |
| SP-D71 | **Guarda inversa do catálogo** (menu, `DO_HUB`, `CARTOES` no catálogo ou em `FORA_DA_BUSCA` com motivo); as abas ficam à mão | O teste da RN-590 só pega link morto, não tela esquecida; as abas não têm fonte comum (completude 4, em parte) |
| SP-D72 | **Consultório E2E `e2e-site`** semeado pelas sessões de cada papel, com o site publicado e um paciente por estado do portal; o E2E das opiniões roda nele; o `e2e-consultorio` fica sem site, com a foto removida por `removerFotoDoSite` | O axe pede o site nos três estilos e os estados da §7.4, e o `agenda.spec.ts` da mesma rodada precisa da página de agendamento sem site; regra 9 na semente (completude 5; revisão rls M11) |
| SP-D73 | **T6 em T6a (formulário em tokens) e T6b (página, estilos, prévia); T9 em T9a (LGPD do titular) e T9b (site e fechamento do PR 2)** | O formulário mexe no fluxo do 23; a T9 juntava seis frentes com revisores diferentes (completude 17 e 18) |
| SP-D74 | **"Onde atendo" filtra `agendamento_online` no módulo**; local online como "{nome} · Online", sem cidade nem endereço | A projeção do 23 devolve todos os locais ativos (AG-D62); o local online não tem cidade (completude 21) |
| SP-D75 | **Cada PR e cada fatia fecham com a Central de Ajuda e o manual do usuário do que vai a produção** (proposta em `../.sessoes/`) | O PR 1 vai a produção bem antes da T11; a busca não pode ficar sem artigo (completude 24) |
| SP-D76 | **As funções de projeção conferem `tenants.status = 'ativa'`** | Defesa a mais: a página já filtra antes (revisão rls M9) |
| SP-D77 | **O cartão "Opiniões novas" não lê `site_profissional`** (`aparece` sempre verdadeiro; `RecursosLigados` sem chave das opiniões) | A RN-584 manda mostrar com o pedido ligado ou não; a leitura não teria uso (completude 27) |

### Registro da revisão do plano (17/11/2026)

O que entrou, o que ficou em parte e o que foi descartado está na §17.3 da spec. Resumo dos descartes: a versão fixa no gatilho (SP-D67, em parte), a guarda inversa sobre as abas (SP-D71, em parte), esconder o `alterar` que acompanha o evento no Histórico (SP-D63) e a quebra da T7 (mantida, com a T9 dividida). As variantes `(tx)` do 25 e do 29 ficam com a orquestradora (T10c).
