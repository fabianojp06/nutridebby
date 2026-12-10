# Plano 21B — Leitura do relatório da balança de bioimpedância pela IA — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** na nova avaliação física, com o método "Bioimpedância", a nutricionista envia o relatório da balança (Tanita, InBody e outras; PDF de até 2 páginas, JPEG ou PNG), a IA lê os valores no worker pelo mesmo caminho da leitura de exame (fila `ia`, portão do envio, autorização do paciente, cota, auditoria), e ela confere valor a valor, com o relatório ao lado e as caixas desmarcadas, antes de preencher o formulário. Nenhum valor entra no prontuário até o "Salvar" da avaliação, que grava os valores pela validação de sempre, a origem por valor ("IA · conferido em {data}") calculada pelo servidor e o relatório como "Laudo do equipamento" (AF-04), na mesma transação. Sem a autorização do paciente para esse uso, com a IA desligada ou se a leitura falhar, o fluxo manual do Plano 21 continua igual.

**Architecture:** nenhuma tabela nova. `ia_tarefas` ganha o tipo `leitura_bioimpedancia` e o ponteiro `laudo_path` (FK `NO ACTION` para `stored_files`, `UNIQUE`, um pendente por paciente): enquanto a avaliação não é salva, a tarefa é a dona do relatório. `stored_files` ganha o tipo `avaliacao_laudo` (o pendente e, daqui em diante, o laudo da AF-04), escondido da sessão de paciente. `anthropometry` ganha 4 colunas de origem por valor, protegidas por um gatilho (só a `nutri` grava, só com tarefa `pronta` do mesmo paciente, só encolhe, e o id cujo valor mudou sai sozinho). "Um dono só" fica no banco: exclusão mútua entre `ia_tarefas.laudo_path` e `anthropometry_files`, DELETE de tarefa com ponteiro recusado, passagem em ordem fixa e uma rede diária. O job `ia` ganha um roteador por tipo; instrução, schema fechado e validador próprios; o número nunca vem do modelo (`lerValorLaudo`). A autorização do paciente 1.2 (uso novo) e o aditivo 1.3 (finalidade f) entram dormentes e só são oferecidos com `LEITURA_BIOIMPEDANCIA.liberada = true`.

**Tech Stack:** Node 24 · Next.js 16 (App Router; ler `node_modules/next/dist/docs/` antes de rotas, actions e Route Handlers) · Drizzle · PostgreSQL 16 (RLS) · pg-boss · `pdf-lib` e `sharp` (já instalados; só no worker e em `src/lib/jpeg.ts`) · Vitest + Testcontainers · Playwright.

**Spec:** `docs/superpowers/specs/2026-11-24-nutridebby-21b-laudo-balanca-design.md` **v0.3** (revisada pelas lentes `revisor-rls`, `revisor-interface` e `normas-cfn-lgpd`, §17; a de normas na §17.3, "Revisão de normas da spec (24/11/2026)"). Backlog Paridade Dietbox, onda 3: **PD-44**, com o pré-requisito E-09 item 1 e a NGS1.08.09 vindos do Plano 21 (AF-D33). Decisões delegadas pelo dono à orquestradora: LB-D1 a LB-D33 e LB-D43 a LB-D47 (spec §14) e as deste plano, LB-D34 a LB-D42 ("Decisões"). Plano conferido contra o código do worktree `nutridebby-21b` (HEAD `b8d2207b`, base `plano-21-avaliacao-fisica`) e contra a `main` `f02a7859` em 24/11/2026: ver "Conferência do plano contra o código". Revisado contra a spec em 24/11/2026 (0 Critical, 10 Important, 17 Minor; os 10 Important aplicados aqui e na spec, §17.4): ver "Revisão do plano (24/11/2026)".

> **Pré-requisito: o Plano 21 na `main`.** Este plano usa `CAMPOS_BIA`, `anthropometry_files`, `anthropometry_versoes`, os gatilhos da `rls_avaliacao_fisica`, o formulário em seções e a rota de arquivos da avaliação, que só existem no branch `plano-21-avaliacao-fisica` (em 24/11/2026, **fora da `main`**: `git merge-base --is-ancestor` negativo; as migrations dele estão numeradas 0124–0126 no branch, e a `main` já vai até a 0133). **Nenhuma tarefa de código começa antes do merge do PR 2 do Plano 21** (avaliação física; o PR 3, gasto energético, não é necessário). Até lá, este worktree é só de documento. Ao começar: rebasear o `plano-21b-laudo-balanca` sobre a `main` (`git rebase --onto origin/main b8d2207b plano-21b-laudo-balanca`, descartando os commits do 21) e conferir de novo, contra a `main` do momento, cada número de linha citado na spec (R-648).

## Ambiente da sessão

| Item | Valor |
|---|---|
| Worktree | O da sessão de código que a orquestradora atribuir (`../nutridebby-a`, `-b` ou `-c`: o `scripts/sessao-paralela.sh` só conhece esses três). O `../nutridebby-21b`, onde a spec e este plano foram escritos, é só de documento: o mesmo branch não pode estar em dois worktrees; removê-lo antes, com OK do dono (LB-D34). Em 24/11/2026: `-a` ainda é o do Plano 17 (já na `main`, com `.claude/agent-memory/**` pendente), `-b` está no `fix/sus-119-relogio-e2e` e `-c` no `plano-29-c` |
| Branch | `plano-21b-laudo-balanca` (hoje em `b8d2207b` + spec e plano). Cada PR sai de um branch próprio criado a partir dele: `plano-21b-fundacao` (PR 1), `plano-21b-leitura` (PR 2), `plano-21b-avaliacao` (PR 3), `plano-21b-liga` (PR 4); ver "Ordem de entrega" |
| Porta | A da sessão (`3101` na `a`, `3102` na `b`, `3103` na `c`; `pnpm exec next dev -p <porta>`; nunca `pnpm dev`, que fixa a 3100 do principal) |
| Banco | `nutri_dev_<x>` no Postgres de dev (`127.0.0.1:54329`), recriado do zero na abertura e depois de cada PR com migration que entrar na `main` (§5, passo 7, **com OK do dono**) |
| Variáveis | nenhuma `DATABASE_URL`, `DATABASE_URL_MIGRATOR`, `APP_URL`, `DATA_DIR` ou `IA_*` exportada no shell (venceriam o `.env.local`); conferir só os nomes: `env \| cut -d= -f1 \| grep -E '^(DATABASE_URL\|APP_URL\|DATA_DIR\|IA_)'`. O `.env.local` da sessão usa o provedor `sandbox` (nunca o real) |
| Olhar o banco | `docker compose -f ../nutridebby/docker-compose.dev.yml exec db psql -U nutri_owner -d nutri_dev_<x>` (o MCP `postgres-dev` aponta para o banco do principal; **nunca** produção, regra 5) |
| Arquivos | `DATA_DIR=./data` relativo. Só relatórios fictícios, gerados por script, sem marca de fabricante (C-644): PDF pelo `pdf-lib` e imagem pelo `sharp` nos testes; nunca relatório de pessoa real nem foto de balança de consultório |
| E2E | `pnpm e2e:seed && pnpm build && APP_URL=http://localhost:<porta> pnpm test:e2e <spec>` (a `APP_URL` só nesse comando); parar o `pnpm worker` da sessão antes, salvo no E2E da leitura, que precisa do worker com o `sandbox` (molde de `e2e/ia-laudos.spec.ts`); **um E2E de cada vez entre as sessões** (Mailpit único). Bloco de IP do 21B: **`10.9.212.x`** (livre em todos os worktrees em 24/11/2026; LB-D35, a confirmar com a orquestradora) |
| Vitest | `pnpm vitest run <arquivos>` sobe o próprio Postgres (Testcontainers); escalonar com as outras sessões |
| Avaliação da IA (T10) | Só fora do CI, com `.env.avaliacao` (provedor real) na máquina do dono ou num ambiente de avaliação, **com OK do dono** a cada execução (custo); nunca no VPS de produção, nunca com dado real |

Proibido nesta sessão: tocar produção (nem leitura), `docker service update`, push e merge sem o OK do dono, editar outros worktrees, `nutri-backup.sh`, subagente consultando banco de produção, abrir o Dietbox ou copiar marca, texto ou layout dele.

## Global Constraints

- **Regras 1, 2, 3, 7, 8 e 9 do `CLAUDE.md`.** Toda consulta a `ia_tarefas`, `anthropometry`, `anthropometry_files` e `stored_files` por `withTenant(ctx, fn)`; o admin nunca consulta. **Nenhuma tabela nova** (LB-D1): nenhum `app_enable_*` novo, nada em `STAFF_ONLY`, `PUBLICO_LIBERADO`, `PACIENTE_ESCREVE` nem `AUDIT_EXCEPTIONS`. A regra 1 não muda (a tela não lê a tabela `user`: a marca mostra só a data, LB-D10). Migrations com `DATABASE_URL_MIGRATOR`. Arquivos só por `salvarArquivo`/`apagarArquivo`/`signFileUrl`; o ponteiro sai no `naMesmaTransacao` do `apagarArquivo` ou passa ao novo dono na mesma transação.
- **Migrations (spec §9; §5 de `docs/operacao/sessoes-paralelas.md`):** só o **PR 1** tem migration: uma gerada (`pnpm db:generate`, nome `leitura_bioimpedancia`) e uma custom (`pnpm drizzle-kit generate --custom --name rls_leitura_bioimpedancia`). PR 2, PR 3 e PR 4 **sem migration**. O número é o que o `db:generate` der sobre a `main` do momento, depois do merge do Plano 21; **nada reservado**. Antes de abrir o PR 1 (e de novo se outro PR com migration entrar antes — 25 PR 2/3, 26, 27, 28, 29 ou o 21 PR 3), refazer o §5, passos 1 a 8: guardar a custom (é toda à mão), regenerar a gerada e reaplicar as edições à mão, conferir o encadeamento e o `when`, recriar o banco da sessão com OK do dono.
- **Funções SQL refeitas por cópia da versão em vigor na `main`** (R-648, R-652): `app_ia_tarefas_imutavel` (hoje 0114), `app_ia_tarefas_sem_apagar` (0099), `app_anthropometry_files_regras` (a da `rls_avaliacao_fisica` do 21, com o número que ela tiver na `main`), a política `paciente_arquivos` (a da última migration que a recriou: `grep -ln "POLICY paciente_arquivos" drizzle/*.sql \| tail -1`) e o CHECK `stored_files_tipo_valido` (a lista da `main` + `avaliacao_laudo`; os Planos 28 e 29 também o recriam). Copiar linha a linha e só acrescentar; o teste de banco prova que o comportamento de antes continua.
- **Tudo *expand* (CS-645):** CHECKs que aceitam as linhas de hoje; colunas nulas sem default; nenhum UPDATE de dados em tabela auditada; o laudo da AF-04 continua aceito com o tipo antigo `avaliacao_anexo` (a imagem anterior grava contra o schema novo).
- **Volta atrás:** o DELETE de tarefa com ponteiro recusado (§9.4, item 2b) e a rede diária (RN-667) entram no PR 1, antes de qualquer relatório pendente existir: voltar a imagem para antes do PR 2 não deixa relatório sem dono (a anonimização antiga é desfeita pelo gatilho e tenta no dia seguinte; a rede apaga o que sobrar). Voltar do PR 4 para o PR 3 desliga a função e as versões oferecidas voltam a 1.1/1.2; o que foi autorizado na 1.2 continua valendo (a 1.2 tem os 3 usos da 1.1).
- **Ordem de travas única (RN-664, LB-D30):** paciente → tenant → tarefa em todo caminho que mexe na tarefa dona do relatório (pedido, portão, gravação do resultado, "Salvar", "Remover", "Tentar de novo"/"Ler de novo", varredura, anonimização, rede). Nunca `cancelarTarefas` para encerrar uma importação: `encerrarImportacao` (molde do ramo `semAutorizacao` de `expirarTarefasDoTenant`).
- **Pré-condições do pedido em duas etapas (RN-642):** o que depende do paciente no `antesDaReserva`; o que depende do consultório (RN-100, aditivo, limites da RN-103) no `registrar`, com o tenant já travado pelo UPDATE da cota de espaço (D16 do Plano 11).
- **Nada gravado sem "Salvar" (CS-641):** a tarefa pronta não muda `anthropometry` nem `anthropometry_files`; "Preencher" só escreve no navegador; a origem "IA" só vale para o id enviado em `ia_campos`, com a tarefa `pronta` e não vencida, a autorização vigente **para a tarefa** (`autorizacaoDaTarefa`, D14) e o valor gravado igual ao sugerido (número de `lerValorLaudo`; equipamento depois de `limpar`).
- **Valor da IA nunca sem a marca (RN-670, LB-D43):** `ia_campos` = os campos que ainda têm o valor da IA (editar tira o id); "Descartar", "Remover" e a troca do método limpam esses campos; o "Salvar" com `ia_campos` não vazio e a sugestão fora de `pronta` válida ou a autorização não vigente para a tarefa é **recusado inteiro** (nada gravado, importação como estava, campos limpos, `autorizacaoRetiradaAoSalvar`/`sugestaoIndisponivelAoSalvar`).
- **A IA transcreve, não interpreta (RN-646, RN-647):** schema fechado (Zod `.strict()`), só número como texto por id de `CAMPOS_LIDOS_PELA_IA`, unidade e página; nunca classificação, faixa, meta, recomendação, TMB, nome, idade, sexo, altura, ID nem histórico; não converte unidade. Nenhum texto de `MSG_LEITURA_BIA`/`MSG_FALHA_BIA` contém "diagnóstico", "recomendado", "ideal", "meta" nem imperativo de conduta (teste de texto, T4 e T8).
- **Foto e anexo nunca saem para a IA (CS-642, RN-661):** nenhum arquivo de `src/modules/ia/**`, `src/modules/portal/**` ou `src/app/p/**` importa `avaliacao-arquivos` (nem alcança pelo grafo de imports: `avaliacao-guardas.test.ts:21-27`) nem contém `avaliacao_foto`, `avaliacao_anexo`, `anthropometry_files` ou `anthropometry_versoes` (`:38-43`); dentro de `src/modules/ia/**`, `avaliacao_laudo` só em `bioimpedancia/**`. Por isso, tudo o que precisa de `anthropometry_files` ou da conversão/semáforo da avaliação mora fora de `src/modules/ia`: a rede `apagarLaudosSemDono` em `avaliacao-arquivos.ts` (I-1) e a conversão do JPEG/PNG na rota de importação (I-2); `bia_ia_`/`biaIa` nunca no portal, no `src/app/p/**` nem no resumo/rascunho da IA. O banco garante o tipo do ponteiro e a política `paciente_arquivos` esconde `avaliacao_laudo` da sessão de paciente.
- **Arquivo dentro do pedido (C-646):** base64 no bloco `document`/`image` de `lerDocumento`, nunca pela Files API. Mesmo modelo e esforço da leitura de exame (LB-D16); nenhuma variável de ambiente nova.
- **Textos dormentes (LB-D25):** `versaoDaAutorizacaoPara(tenant)` e `versaoDoAditivoAtual()` só oferecem 1.2/1.3 com a função liberada; com a constante `false` (PR 1 a PR 3), nenhuma tela do paciente ou da nutricionista muda, e todo pedido grava a 1.1 e toda ativação a 1.2. Teste "liberada false: nada muda" em cada tela tocada.
- **Só o servidor lê a liberação (LB-D39):** todo leitor chama `leituraBiaLiberada()` (`src/modules/ia/bioimpedancia/liberacao.ts`, só servidor), que lê `LEITURA_BIOIMPEDANCIA.liberada` **na hora da chamada** (nunca desestruturada no carregamento do módulo, para o `test/liberar-bia.ts` valer) e, a partir da T8, também `E2E_LIBERAR_BIA` (recusada em produção pelo `src/env.ts`). O formulário (`'use client'`) recebe o resultado por props (`iaNaLeituraBia` calculada em `page.tsx`); nenhum arquivo `'use client'` importa `LEITURA_BIOIMPEDANCIA` nem `liberacao.ts` (guarda de texto e de grafo).
- **Contrato do painel no formulário (RN-669, §7.1):** botões `type="button"`, arquivo e caixas sem `name`, arquivo por `fetch`, estado em `AntropometriaForm`; só `importacao`, `ia_campos` e `anexar_relatorio` no FormData do "Salvar", e só com o método `bioimpedancia`.
- **Funções que mexem na importação conferem `ctx.role === 'nutri'`** antes de abrir a transação (numa sessão de paciente, `staff_only` devolveria vazio em silêncio); exceções do `worker`: job, portão, varredura, rede, exportação e anonimização.
- **Privacidade em log (regra 3, RN-662, RNF-640):** valores lidos, texto do relatório, equipamento, nome do paciente e nome de arquivo nunca vão para log, Sentry ou mensagem de erro; o erro loga o código, o motivo técnico e o id da tarefa.
- **Textos:** pt-BR, **exatos** da spec §6.2: `MSG_LEITURA_BIA` em `antropometria-constantes.ts` (sem import), `MSG_FALHA_BIA` em `src/modules/ia/constantes.ts`. As chaves existentes de `MSG_IA`, `MSG_ANTROPO` e `MSG_AUTORIZACAO` não mudam; só se acrescentam chaves (as da spec §6.2: `MSG_AUTORIZACAO.autorizouSemUsoBia`, `versaoNovaApp`, `verVersaoNova`; `MSG_IA.aditivoBiaConfig`, `lerAditivo13`); `MSG_IA.ambiguo` continua o do exame. Nenhum texto de tela fora da §6.2 (inclusive `preenchidoPelaIa` e `abrirConfiguracoesIa`, que a revisão do plano levou à §6.2).
- **Sem dependência nova** (C-643, RNF-647). Sem mudança na CSP (LB-D28). Sem mudança no `nutri-backup.sh` (spec §9.5).
- **Desvios registrados:** RN-109 (LB-D4: a 1.1 continua valendo para os 3 usos dela); ECF.17.12 (lista de campos no código); NGS1.08.09 com o texto do requisito ainda a conferir (spec §11).
- **Arquivos disputados** (`sessoes-paralelas.md` §6 e spec §13): `src/db/schema/platform.ts` e `armazenamento.ts` (tipos de arquivo; 28 e 29), `src/modules/plataforma/audit.ts`, `src/modules/pacientes/{lgpd,exportacao-job}.ts`, `test/isolamento.test.ts`, `CLAUDE.md`, `src/modules/ajuda/conteudo.ts`, `e2e/painel.ts`, `scripts/e2e-seed.ts`, `docs/manual-tecnico/`, backlog, índice dos planos, `.claude/agent-memory/**`, `src/app/p/(portal)/perfil/page.tsx` (28), `src/env.ts` (variáveis de teste; T8). **Só acrescentar**; quem entra depois resolve no rebase.
- **`CLAUDE.md` no rebase:** cada regra é uma linha física. Ficar com a linha da `main` e reacrescentar só a frase do Plano 21B no fim das regras **2** (T1), **8** (T3) e **9** (T1 e T3); conferir `grep -c "Plano 21B" CLAUDE.md` antes e depois. A regra 1 não muda.
- **Sem snapshot da Hostinger** antes de migration (congela a VPS): a migration é só aditiva e o backup restic é diário. Merge só com OK do dono (merge = deploy), nunca das 03h às 07h30 BRT.

## Review Focus

1. **Um dono só, no banco** — exclusão mútua `ia_tarefas.laudo_path` × `anthropometry_files` (42501 nos dois sentidos); DELETE de tarefa com ponteiro recusado para todo papel; passagem na ordem INSERT da avaliação → UPDATE da tarefa → INSERT do laudo; rede diária; nenhum `stored_files` `avaliacao_laudo` sem dono depois de remoção, varredura, anonimização e volta atrás (T1, T3, T7).
2. **Encerramento e travas** — `encerrarImportacao` com cada situação (na fila, processando com e sem `enviado_em`, pronta, finais) num UPDATE só com o ponteiro; nenhum 23514 no "Remover" e no "Salvar" com a tarefa `processando`; ordem paciente → tenant → tarefa; "Remover"/"Salvar" com `desativarIa` em paralelo sem deadlock; pedido concorrente com `desativarIa` sem tarefa órfã (T3, T6, T7).
3. **Origem por valor** — calculada pelo servidor; gatilho: só `nutri`, tarefa `pronta` não vencida do mesmo paciente, id com valor gravado, só encolhe, id do valor que mudou sai sozinho (também na imagem anterior); a versão guarda a origem de antes; nada da origem no portal, no resumo nem no rascunho da IA; valor da IA nunca gravado sem a marca (RN-670: recusa com `autorizacaoDaTarefa` e com a sugestão inválida; limpeza no "Descartar", "Remover" e na troca do método) (T1, T7, T8).
4. **Portão do envio com o relatório** — `laudo_path` igual ao lido no preparo, `stored_files.tipo = 'avaliacao_laudo'`, autorização vigente para o uso, tarefa ainda `processando`; relatório removido no meio → nada sai, estorno; resultado descartado se a tarefa foi encerrada (T5).
5. **A IA transcreve** — schema fechado, número só de `lerValorLaudo`, unidade incompatível bloqueada sem conversão, faixas da RN-335, nada de classificação, instrução escondida ignorada (T4, T10).
6. **Painel no formulário** — Enter salva a avaliação e não importa; arquivo escolhido não vai no "Salvar"; erro de validação mantém a sugestão; trocar o método e voltar mantém a leitura; foco e anúncios da §7.3; relatório ao lado a 360 e 1280 px; axe nos três modos (T8, T9).
7. **Textos dormentes** — com `liberada: false`, app, link, papel, e-mail, Privacidade e Configurações iguais aos de hoje; com `liberada: true` e aditivo 1.3, o estado `faltamUsos`, sem redirecionamento, e `ja_vigente` só com os 4 usos (T2).
8. **LGPD** — exportação com `bioimpedanciaOrigem` nos dois escopos, sem quem conferiu; relatório pendente **no ZIP** e em `relatoriosPendentes` (LB-D45); textos 1.2/1.3 com as correções da LB-D46; prévia antes do envio (LB-D44); bloqueio, retirada e anonimização com relatório pendente; rótulos do Histórico; `auditRead` só na abertura da sugestão e no clique do relatório (T3, T6, T7).

## Ordem de entrega

| PR | Tarefas | Quando | Por quê |
|---|---|---|---|
| **PR 1 — fundação** | T1, T2, T3 | Depois do merge do PR 2 do Plano 21, na fila de migrations da onda 3 (um PR com migration por vez; ordem pela prontidão, decidida pela orquestradora) | Fixa a única migration do 21B; entra com os textos dormentes (nenhuma tela muda: LB-D25) e com as proteções de dono e de anonimização já ativas (no-op até o PR 2), protegendo a volta atrás do PR 2 |
| **PR 2 — leitura** | T4 a T9 | Depois do merge do PR 1 | **Sem migration** (não espera a fila de migrations, só o trem de CI). Tudo com `LEITURA_BIOIMPEDANCIA.liberada = false`: o painel não aparece em produção; o E2E liga a constante só no teste (`test/liberar-bia.ts`) |
| **PR 3 — avaliação da IA e ajuda** | T10, T11 | Depois do merge do PR 2 | Os 20 relatórios fictícios, o script de avaliação e o relatório do CS-640; o item do guia e o fechamento. Ainda sem ligar |
| **PR 4 — liga** | T12 | Com a avaliação aprovada (CS-640) **e** a decisão do dono sobre a publicação da autorização 1.2 e do aditivo 1.3 (spec §14.3, itens 1 e 2) | Uma linha (`liberada: true`), com o relatório da avaliação na descrição do PR. Liga junto: o painel, a rota, a oferta da 1.2 ao paciente e a do aditivo 1.3 |

**Portão da revisão de normas (I-10 da revisão do plano): cumprido em 24/11/2026.** A revisão da spec pela lente `normas-cfn-lgpd` (`.superpowers/sdd/2026-11-24-plano21b/revisao-spec-normas.md`: 0 Critical, 7 Important, 8 Minor) e o parecer (`…/parecer-normas.md`) entraram na spec 0.3 (§17.3: os 7 Important aceitos). Este plano foi ajustado na T2 (textos da LB-D46, comentários da RN-109, `campos-enviados.ts`), na T3 (relatório pendente no ZIP, LB-D45), na T7 (recusa da RN-670 com `autorizacaoDaTarefa`, LB-D43), na T8 (prévia, LB-D44; limpeza dos campos da IA, RN-670), na T9 (E2E) e na T10 ("covered model" nas duas variantes). A T2 e a T3 já podem começar junto com a T1, depois do merge do Plano 21 PR 2.

**Branches.** O `plano-21b-fundacao` sai do `plano-21b-laudo-balanca` rebaseado sobre a `main` (com o 21 PR 2 dentro). O §5 regenera as migrations no `plano-21b-fundacao`. Depois do merge do PR 1:

```bash
git fetch origin
git rebase --onto origin/main <último commit da T3> plano-21b-laudo-balanca   # descarta os commits da T1–T3, já na main
git diff origin/main -- drizzle/                                               # tem de sair vazio
git switch -c plano-21b-leitura
```

Depois, recriar o `nutri_dev_<x>` do zero (§5, passo 7, **com OK do dono**). O PR 3 sai do `plano-21b-leitura` rebaseado depois do merge do PR 2; o PR 4, da `main` depois do merge do PR 3.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/db/schema/ia.ts` (modificar) | `ia_tarefas`: tipo novo no CHECK, `laudoPath` com FK `NO ACTION`, `UNIQUE`, CHECKs `ia_tarefas_laudo_so_bia`, `ia_tarefas_bia_com_laudo`, `ia_tarefas_aplicada_sem_laudo`, índice `ia_tarefas_um_relatorio_pendente_idx`; `ia_autorizacoes_usos` com o uso novo (spec §9.1) |
| `src/db/schema/pacientes.ts` (modificar; só o bloco de `anthropometry`) | 4 colunas de origem e os CHECKs `anthropometry_bia_ia_junto`, `_campos`, `_metodo` (spec §9.2) |
| `src/db/schema/platform.ts`, `src/modules/plataforma/armazenamento.ts` (modificar) | `avaliacao_laudo` no CHECK `stored_files_tipo_valido`, em `TipoDeArquivo` e em `TIPOS_DO_PACIENTE` (no fim) |
| `drizzle/<NNNN>_leitura_bioimpedancia.sql` + `drizzle/<NNNN+1>_rls_leitura_bioimpedancia.sql` (PR 1) | Schema; gatilhos `ia_tarefas_laudo`, `app_ia_tarefas_imutavel` e `app_ia_tarefas_sem_apagar` refeitas, `app_bia_ia_valor`, `anthropometry_origem_ia`, `app_anthropometry_files_regras` refeita, política `paciente_arquivos` recriada (spec §9.4) |
| `src/modules/pacientes/antropometria-constantes.ts` (modificar; sem import) | `CAMPOS_LIDOS_PELA_IA`, `LEITURA_BIOIMPEDANCIA = { liberada: false }`, `MSG_LEITURA_BIA` (spec §6.2); as 3 colunas de origem em `COLUNAS_DA_VERSAO` |
| `src/modules/ia/constantes.ts` (modificar) | `TIPOS_TAREFA`, `USOS_IA`, `USO_DA_TAREFA` com `leitura_bioimpedancia`; motivo `relatorio_longo`; `MSG_FALHA_BIA` (cobre todo `MotivoFalha`); `MSG_AUTORIZACAO.autorizouSemUsoBia`, `versaoNovaApp`, `verVersaoNova` |
| `src/modules/ia/textos-legais.ts` (modificar) | Autorização 1.2 (4 usos) ao lado da 1.1; aditivo 1.3 ao lado do 1.2; `versaoDaAutorizacaoPara(tenant)`, `versaoDoAditivoAtual()`, `IA_BIA_ADITIVO_VERSAO_MIN = '1.3'`; `conferirTextoExibido` pela versão oferecida |
| `src/modules/ia/autorizacao.ts`, `autorizacao-link.ts` (modificar) | `faltamUsos` na situação `vigente`; `ja_vigente`/`ja_autorizou`/papel com os usos da versão oferecida; `blocoIaDoApp` com o estado novo |
| `src/app/p/(portal)/perfil/page.tsx`, `perfil/ia/page.tsx`, `src/app/painel/pacientes/[id]/privacidade/uso-ia.tsx`, `src/app/painel/configuracoes/ia-secao.tsx` (modificar) | Telas do estado novo e do aceite do aditivo 1.3 (US-645, US-646), só com a função liberada |
| `src/modules/ia/bioimpedancia/conferencia.ts` (novo) | `travarImportacao`, `encerrarImportacao` (T3); `abrirLeituraBia`, `descartarLeituraBia`, `relatorioPendente` (T6) |
| `src/modules/ia/bioimpedancia/varredura.ts` (novo) | `soltarRelatoriosEncerrados` (na `expirar-ia`; só lê `ia_tarefas` e `stored_files`) e o helper `ponteiroDeTarefa(tx, caminho)` (o caminho ainda está em `ia_tarefas.laudo_path`?), usado pela rede |
| `src/modules/ia/bioimpedancia/liberacao.ts` (novo; só servidor) | `leituraBiaLiberada()`: a constante lida na hora da chamada e, a partir da T8, `E2E_LIBERAR_BIA` (LB-D39) |
| `src/modules/ia/bioimpedancia/instrucoes.ts`, `resposta.ts` (novos) | `SISTEMA_BIA`, `INSTRUCAO_BIA`, `PROMPT_VERSAO_BIOIMPEDANCIA`, `MAX_TOKENS_BIA`; JSON Schema, Zod, `validarRespostaBia` |
| `src/modules/ia/bioimpedancia/job.ts` (novo) | `processarLeituraBioimpedancia` (preparo, portão, provedor, validação, gravação) |
| `src/modules/ia/bioimpedancia/pedido.ts` (novo) | `importarRelatorio`, `lerDeNovo`, `removerRelatorio` |
| `src/modules/ia/estado-na-tela.ts`, `src/modules/ia/bioimpedancia/estado.ts` (novos; sem import de servidor) | `iaNoExame` extraída de `exames/ia-exame.tsx` (que a reexporta); `iaNaLeituraBia` (tabela de 18 linhas da US-640) |
| `src/modules/ia/leitura-job.ts`, `tarefas.ts`, `preparar-arquivo.ts`, `preparar-pdf-thread.ts`, `provedor.ts`, `provedor-sandbox.ts`, `provedor-fake.ts`, `tipos.ts`, `resposta-leitura.ts` (modificar) | Roteador por tipo; helper comum do miolo do pedido; `estadoDaTarefa` com `comRelatorio` só no tipo novo (I-6); limite de páginas por parâmetro; `PedidoLeitura.finalidade`; sandbox e fake com a resposta de bioimpedância; `ResultadoBioimpedancia`; `limpar` exportada |
| `src/modules/pacientes/antropometria.ts` (modificar) | `registrarAntropometria` com a importação; `editarAntropometria` encolhendo a origem; `avaliacaoDetalhada` e `versoesDaAvaliacao` com a origem |
| `src/modules/pacientes/avaliacao-arquivos.ts` (modificar) | Laudo da AF-04 como `avaliacao_laudo`; `anexarRelatorioImportado(tx, …)`; `apagarLaudosSemDono` (rede diária da RN-667, ao lado de `apagarArquivosDosAnonimizados`, I-1); a conversão do JPEG/PNG exportada para a rota de importação, que usa o mesmo semáforo `conversoesDaAvaliacao` (I-2). Nada de `src/modules/ia` importa este arquivo |
| `src/env.ts` (modificar; T8) | `E2E_LIBERAR_BIA` opcional, recusada com `emProducao` (molde da `SESSAO_TESTE_MS`, já na base) |
| `src/modules/pacientes/lgpd.ts`, `exportacao-job.ts` (modificar) | `apagarRelatoriosPendentes`, `relatoriosPendentesRestantes`, a rede na varredura diária; `bioimpedanciaOrigem` em `antropometria[i]` |
| `src/modules/plataforma/audit.ts` (modificar) | `PEDIU_IA.leitura_bioimpedancia` e o `exportar` do tipo novo em `rotuloDaAcao` |
| `src/app/api/painel/pacientes/[id]/avaliacoes/importacoes/route.ts` e `…/importacoes/[tarefaId]/relatorio/route.ts` (novos) | Upload do relatório (com a conversão do JPEG/PNG na vaga do semáforo, fora da guarda de grafo); abertura do relatório pendente (`auditRead`, 303, `no-store`) |
| `src/app/painel/pacientes/[id]/antropometria/leitura-bia.tsx` (novo), `antropometria-form.tsx`, `actions.ts`, `[avaliacaoId]/**` (modificar) | O painel; o estado da importação no formulário; as ações; a marca de origem no detalhe, na edição e nas versões |
| `src/modules/ia/avaliacao/relatorios-bia-ficticios.ts`, `avaliar-bia.ts`, `scripts/ia-relatorios-bia.ts` (novos), `scripts/ia-avaliar.ts` (modificar) | Os 20 relatórios fictícios, o gabarito e `IA_AVALIACAO_TAREFA=bioimpedancia` (T10) |
| `src/modules/ajuda/conteudo.ts` (modificar) | Item em "Perguntas comuns" do guia `avaliacao-fisica`, sem subir a versão (T11) |
| `test/liberar-bia.ts` (novo) | `comLeituraBiaLiberada(fn)`: liga a constante e restaura num `finally` (testes de T2 a T9) |
| `e2e/leitura-bia.spec.ts` (novo) | E2E com o `sandbox` (bloco `10.9.212.x`) |

---

### Task 1: Banco — schema, migrations, gatilhos, política e guardas (PR 1)

**Objetivo:** toda a §9 da spec numa migration gerada e numa custom, com as garantias de "um dono só" e da origem no banco, antes de qualquer código que as use.

**Files:**
- Modify: `src/db/schema/ia.ts`, `src/db/schema/pacientes.ts` (bloco de `anthropometry`), `src/db/schema/platform.ts`, `src/modules/plataforma/armazenamento.ts` (`TipoDeArquivo`, `TIPOS_DO_PACIENTE`)
- Create: `drizzle/<NNNN>_leitura_bioimpedancia.sql` (gerada; nome pelo `db:generate`), `drizzle/<NNNN+1>_rls_leitura_bioimpedancia.sql` (custom, spec §9.4, com o `expira_em` no `PERFORM` da origem)
- Modify: `src/modules/pacientes/antropometria-constantes.ts` (`CAMPOS_LIDOS_PELA_IA`, `LEITURA_BIOIMPEDANCIA = { liberada: false }`, `COLUNAS_DA_VERSAO` + 3), `src/modules/pacientes/avaliacao-arquivos.ts` (o laudo da AF-04 passa a gravar `avaliacao_laudo`; foto e anexo comum não mudam)
- Modify: `src/modules/pacientes/avaliacao-guardas.test.ts` (RN-661: dentro de `src/modules/ia/**`, `avaliacao_laudo` só em `bioimpedancia/**` — `avaliacao-arquivos.ts`, fora da IA, também o cita; `bia_ia_`/`biaIa` fora do portal, do `src/app/p/**` e de `src/modules/ia/{resumo,rascunho}*`), `src/modules/pacientes/avaliacao-colunas-decididas.test.ts` (as 4 colunas: exportação `campos`, `conferidoEm`, `tarefaId` nos dois escopos, `conferido_por` não; anonimização ficam; IA e portal nunca)
- Modify: `test/isolamento.test.ts` (só conferir: `ia_tarefas` e `anthropometry` em `IMUTAVEIS`; a fábrica de `ia_tarefas` continua `leitura_exame`; o UPDATE sem efeito passa pelos gatilhos novos)
- Test: `src/db/leitura-bia-schema.test.ts` (novo), `src/db/migrate-owner.test.ts` (estendido), `src/modules/pacientes/antropometria-constantes.test.ts` (estendido), `src/modules/pacientes/avaliacao-arquivos.test.ts` (laudo com o tipo novo)
- Modify: `CLAUDE.md` — frase do Plano 21B no fim da regra **2** (`ia_tarefas`: tipo `leitura_bioimpedancia`, `laudo_path` e os gatilhos `ia_tarefas_laudo`, `ia_tarefas_sem_apagar` refeito; `anthropometry`: gatilho `anthropometry_origem_ia`; nada em `STAFF_ONLY`) e da regra **9** (tipo `avaliacao_laudo`; a tarefa como dona do relatório pendente; exclusão mútua com `anthropometry_files`)

**Interfaces:**
```ts
// antropometria-constantes.ts (sem import)
export const CAMPOS_LIDOS_PELA_IA = ['perc_gordura', 'massa_gorda_kg', 'perc_massa_magra', 'massa_magra_kg', 'perc_agua', 'agua_kg',
  'peso_osseo_kg', 'peso_residual_kg', 'peso_muscular_kg', 'gordura_visceral_nivel', 'idade_metabolica',
  'perc_musculo_esqueletico', 'equipamento', 'peso_kg'] as const;
export type CampoLidoPelaIa = (typeof CAMPOS_LIDOS_PELA_IA)[number];
export const LEITURA_BIOIMPEDANCIA: { liberada: boolean } = { liberada: false }; // RN-663: muda só no PR 4
// Comentário obrigatório na constante (m16): lida só por leituraBiaLiberada(), na hora da chamada; nunca desestruturada
// no carregamento do módulo nem importada por arquivo 'use client' (LB-D39).
```

- [ ] **Step 1: Testes que falham** (`src/db/leitura-bia-schema.test.ts`, com o papel do app e, onde indicado, com o migrator sem superusuário):
  - `ia_tarefas`: `laudo_path` em `leitura_exame` → 23514; `leitura_bioimpedancia` em `na_fila`/`processando`/`pronta` sem ponteiro → 23514; `aplicada` com ponteiro → 23514; dois pendentes do mesmo paciente → 23505; ponteiro para `avaliacao_foto`, `avaliacao_anexo`, outro paciente ou outro tenant → 42501; ponteiro para um caminho que já está em `anthropometry_files` → 42501; troca de ponteiro (não nulo → outro) → 42501; ir a nulo em `falhou`/`cancelada`/`descartada`/`expirada` passa; contexto vazio e `worker` inserindo com ponteiro → 42501; paciente, público e conta → recusa da RLS (mensagem da RLS, não do gatilho).
  - `ia_tarefas_sem_apagar`: `worker` com titular anonimizado e tarefa **sem** ponteiro apaga (como hoje); com ponteiro → 42501; o mesmo DELETE como a imagem anterior faria (`delete from ia_tarefas where patient_id = …` depois do UPDATE de `patients`) desfaz a transação.
  - `anthropometry_files_regras`: laudo com `avaliacao_laudo` e com `avaliacao_anexo` passam; laudo cujo caminho ainda está em `ia_tarefas.laudo_path` → 42501; foto e anexo comum como hoje.
  - `anthropometry_origem_ia`: INSERT com origem pela `nutri` e tarefa `pronta` do mesmo paciente → grava `conferido_por`/`conferido_em` da sessão e do relógio (ignora o enviado); tarefa de outro paciente, de outro tipo, não `pronta` ou vencida → 42501; id sem valor gravado → 42501; id fora da lista → 23514; `worker` e contexto vazio com origem → 42501; método diferente de `bioimpedancia` com origem → 23514. UPDATE: acrescentar id → 42501; trocar a tarefa ou a conferência → 42501; mudar `perc_gordura` (com a versão) → o id sai sozinho; mudar o único id → as 4 colunas vão a nulo; mudar valor de um campo fora da lista → a origem fica; trocar o método para dobras → a origem sai; UPDATE sem efeito → passa; a origem nascer numa edição → 42501.
  - `paciente_arquivos`: a sessão de paciente lê 0 linhas de `avaliacao_laudo` com as dela existindo e continua lendo os tipos que lê hoje (o caso do `logo` e da `capa`).
  - `stored_files_tipo_valido`: os tipos da `main` e `avaliacao_laudo` passam; um tipo inventado → 23514.
  - `ia_autorizacoes_usos`: os 4 usos passam; uso inventado → 23514; as linhas de hoje (3 usos) continuam válidas.
  - Passagem do ponteiro (molde do Plano 12, com o papel do app): na mesma transação, INSERT de `anthropometry` com origem → UPDATE da tarefa a `aplicada` com `laudo_path := null` → INSERT de `anthropometry_files` com o mesmo caminho: passa; na ordem invertida (laudo antes do UPDATE da tarefa) → 42501.
  - `src/db/migrate-owner.test.ts`: a custom aplica com o migrator `NOBYPASSRLS`; a passagem e o DELETE recusado se comportam igual.
  - `antropometria-constantes.test.ts`: `CAMPOS_LIDOS_PELA_IA` igual à lista do CHECK (lida da migration) e contida em `CAMPOS_BIA` (ids) + `peso_kg`; `COLUNAS_DA_VERSAO` com as 3 colunas (e o teste de `avaliacao-fisica-schema.test.ts` que confere a lista).
- [ ] **Step 2:** `pnpm vitest run src/db/leitura-bia-schema.test.ts src/db/migrate-owner.test.ts src/modules/pacientes/antropometria-constantes.test.ts` → FAIL.
- [ ] **Step 3:** schema → `pnpm db:generate` (nome `leitura_bioimpedancia`) → `pnpm drizzle-kit generate --custom --name rls_leitura_bioimpedancia` → colar a §9.4 com as funções refeitas **copiadas da `main` do momento**; `pnpm db:migrate` com `DATABASE_URL_MIGRATOR`; constantes; laudo da AF-04 com o tipo novo; guardas; `CLAUDE.md`.
- [ ] **Step 4:** o mesmo comando + `src/db/rls-guard.test.ts src/db/audit-guard.test.ts test/isolamento.test.ts src/db/avaliacao-fisica-schema.test.ts src/db/ia-schema.test.ts src/db/ia-autorizacoes.test.ts src/db/migrate.test.ts src/modules/pacientes/avaliacao-guardas.test.ts src/modules/pacientes/avaliacao-colunas-decididas.test.ts src/modules/pacientes/avaliacao-arquivos.test.ts src/modules/ia/guardas.test.ts` → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(ia): banco da leitura do relatório da balança, um dono só e origem por valor (P21B-01)`.

**Pronto quando:** testes verdes; `revisor-rls` sem Critical/Important (gatilhos na ordem da 0125, `search_path`, cópia fiel das funções refeitas, exclusão mútua, DELETE recusado, origem que encolhe e sai sozinha, política do paciente, *expand*).

---

### Task 2: Autorização 1.2 e aditivo 1.3, dormentes (PR 1)

**Objetivo:** os textos legais e as telas do estado novo prontos e desligados: com `liberada: false` nada muda; com `liberada: true` (e o aditivo 1.3 no consultório, para o paciente) a 1.2 e o 1.3 passam a ser oferecidos (LB-D25, LB-D26, RN-656, RN-657).

**Files:**
- Modify: `src/modules/ia/textos-legais.ts` (texto 1.2 da autorização com o uso (4) — com "O relatório enviado fica anexado à sua avaliação física, no prontuário." —, o "O que é enviado" — com "As fotos da sua avaliação física nunca são enviadas." — e o fecho da spec §10.2; aditivo 1.3 com a finalidade (f) e, **item por item como na §10.2 (LB-D46)**: "(a) a (d) e (f)" nos itens 2 e 7 (o texto em vigor diz "(a) a (d)", `:377` e `:386`), "(a) a (c) e (f)" nos itens 4 e 8, "nem a avaliação física" no fecho do item 2, o item 5 e o dever (g) do item 7; os comentários da RN-109 em `:11` e `:27` passam a citar o desvio da LB-D4, para ninguém "corrigir" o mínimo depois (M-2); `DATA_DA_VERSAO['1.2']`; `DESCRICAO_DO_USO.leitura_bioimpedancia` — o mapa mora aqui, `textos-legais.ts:42`; os textos 1.1 e 1.2 do aditivo continuam), `src/modules/ia/constantes.ts` (**`TIPOS_TAREFA` + `leitura_bioimpedancia`, `USOS_IA` + `leitura_bioimpedancia` e `USO_DA_TAREFA.leitura_bioimpedancia = 'leitura_bioimpedancia'`, juntos, porque `USO_DA_TAREFA` é `Record<TipoTarefa, UsoIA>` (`constantes.ts:53`), lido pelo job (`leitura-job.ts:114`) e por `expirarTarefasDoTenant` (`:289`), e a T3 já precisa do tipo — I-3**; `MSG_AUTORIZACAO.autorizouSemUsoBia`, `versaoNovaApp`, `verVersaoNova`, `MSG_IA.aditivoBiaConfig`, `MSG_IA.lerAditivo13` — "Ler o aditivo (versão 1.3)", I-9), `src/modules/ia/autorizacao.ts`, `autorizacao-link.ts`, `src/email/templates.tsx` (o e-mail de confirmação lista os usos da versão gravada; único leitor de `DESCRICAO_DO_USO` fora de `textos-legais.ts`, `:438` — m6), `src/modules/ia/campos-enviados.ts` (`CATEGORIAS_POR_USO: Record<Exclude<UsoIA, 'leitura_laudos' | 'leitura_bioimpedancia'>, …>`: a leitura do relatório manda o arquivo, não categorias; sem isso o tipo quebra quando `UsoIA` ganha o uso novo — spec §9.6, §17.3.3)
- Create: `src/modules/ia/bioimpedancia/liberacao.ts` (`leituraBiaLiberada()`, só a constante nesta tarefa; `textos-legais.ts` e as telas passam por ela — LB-D39)
- Modify: `src/app/painel/pacientes/[id]/privacidade/uso-ia.tsx`, `src/app/p/(portal)/perfil/page.tsx` (`blocoNaTela`: com `faltamUsos`, a frase `versaoNovaApp`, "Ver a versão nova" e "Retirar autorização"), `src/app/p/(portal)/perfil/ia/page.tsx` (não redireciona com `faltamUsos`), `src/app/painel/configuracoes/ia-secao.tsx` (com `ativa`, liberada e aditivo abaixo de 1.3: `Aviso` com `aditivoBiaConfig`, o 1.3 em `<details>` "Ler o aditivo (versão 1.3)" e `IaAtivarForm` "Aceitar a versão atual"; o subtítulo com "relatório da balança" só liberada)
- Create: `test/liberar-bia.ts`
- Test: `src/modules/ia/textos-legais.test.ts`, `autorizacao.test.ts`, `autorizacao-escrita.test.ts`, `autorizacao-link.test.ts`, `ativacao.test.ts`, `src/app/painel/configuracoes/ia-secao.test.ts`, os testes das páginas do portal (`perfil`), `src/db/ia-autorizacoes.test.ts` (gravação dos 4 usos), o teste do template do e-mail de confirmação (os 3 usos da 1.1 e os 4 da 1.2), `test/liberar-bia.test.ts` (o helper liga e restaura no `finally`, também com exceção; `leituraBiaLiberada()` acompanha — m16)

**Interfaces:**
```ts
// textos-legais.ts
export const IA_BIA_ADITIVO_VERSAO_MIN = '1.3';
export function versaoDoAditivoAtual(): '1.2' | '1.3';                       // 1.3 só com LEITURA_BIOIMPEDANCIA.liberada
export function versaoDaAutorizacaoPara(t: Pick<TenantRow, 'iaAditivoVersao'>): { versao: '1.1' | '1.2'; usos: UsoIA[] };
// 1.2 (4 usos) só com liberada E aditivo do consultório ≥ 1.3; senão 1.1 (3 usos)
// autorizacao.ts
export type SituacaoAutorizacao = /* … */ | { tipo: 'vigente'; /* … */ usos: UsoIA[]; faltamUsos: UsoIA[] };
```
`IA_ADITIVO_VERSAO` e `AUTORIZACAO_IA_VERSAO` deixam de ser lidos direto pelas telas e ações: todo uso passa pelas duas funções (grep `IA_ADITIVO_VERSAO\b\|AUTORIZACAO_IA_VERSAO\b` em `src/` só nos dois arquivos de texto e nos testes; teste de busca).

- [ ] **Step 1: Testes que falham:**
  - `textos-legais.test.ts`: com `liberada: false`, as versões oferecidas são 1.1 e 1.2 e os textos são **byte a byte** os de hoje; com `comLeituraBiaLiberada`, o aditivo oferecido é o 1.3 (finalidade (f); as **quatro** ocorrências: "(a) a (d) e (f)" nos itens 2 e 7 e "(a) a (c) e (f)" nos itens 4 e 8, e nenhum "(a) a (c)" ou "(a) a (d)" sem o "(f)" nesses itens; "nem a avaliação física" no fecho do item 2; o item 5 com "as fotos da avaliação física nunca"; o item 7(e) e o dever (g) da §10.2), e a autorização é 1.2 só para o consultório com o aditivo 1.3; a frase do uso (4) no "Para que serve" (com o relatório anexado ao prontuário) e no "O que é enviado" (com "As fotos da sua avaliação física nunca são enviadas.", e sem "fotos do seu corpo"); nenhum imperativo de conduta; `campos-enviados.test.ts` continua verde (o uso novo fora de `CATEGORIAS_POR_USO`).
  - `autorizacao*.test.ts`: 1.1 vigente → `vigentePara` verdadeiro para os 3 usos e falso para `leitura_bioimpedancia`; `faltamUsos = ['leitura_bioimpedancia']` só com a 1.2 oferecida; `ja_vigente`/`ja_autorizou`/papel: com a 1.2 oferecida, a 1.1 vigente **não** é "já autorizou" e o novo aceite grava a 1.2 com 4 usos (app, link e papel, US-108 com a data a partir da 1.2); com a 1.1 oferecida, comportamento de hoje; `conferirTextoExibido` recusa o texto 1.2 num consultório que recebe a 1.1 (e vice-versa).
  - `ativacao.test.ts`: ativar com `liberada: false` grava `ia-aditivo-1.2`; liberada → `ia-aditivo-1.3`; aceitar a 1.3 com a IA já `ativa` na 1.2 grava o aceite novo e não toca a ativação.
  - Telas (`renderToStaticMarkup`): `liberada: false` → painel, app e Configurações iguais aos de hoje (o teste compara com o HTML de antes); liberada + aditivo 1.3 + paciente 1.1 → `autorizouSemUsoBia` no painel com os dois pedidos; no app, `versaoNovaApp`, "Ver a versão nova" (alvo `min-h-11`) e "Retirar autorização"; `/p/perfil/ia` não redireciona; Configurações com o aviso, o `<details>` com o texto de `MSG_IA.lerAditivo13` e o botão.
  - Constantes (I-3): `USO_DA_TAREFA` cobre todo `TipoTarefa` (o tipo obriga; o teste percorre `TIPOS_TAREFA`); `TIPOS_TAREFA` igual à lista do CHECK `ia_tarefas_tipo_valido` (lida da migration).
- [ ] **Step 2:** `pnpm vitest run src/modules/ia/textos-legais.test.ts src/modules/ia/autorizacao.test.ts src/modules/ia/autorizacao-escrita.test.ts src/modules/ia/autorizacao-link.test.ts src/modules/ia/ativacao.test.ts src/app/painel/configuracoes/ia-secao.test.ts src/db/ia-autorizacoes.test.ts test/liberar-bia.test.ts` (+ os do portal e o do template do e-mail) → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** o mesmo comando + `src/modules/ia src/app/p src/app/painel/configuracoes src/app/painel/pacientes/[id]/privacidade` → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(ia): autorização 1.2 e aditivo 1.3 dormentes até a liberação da leitura do relatório (P21B-02)`.

**Pronto quando:** testes verdes; `normas-cfn-lgpd` (textos da §10.2 sem perda de sentido, com as correções da LB-D46, uso distinguido claramente — art. 33, VIII —, desvio da RN-109 registrado no código e na spec, dormência) e `revisor-interface` (estado novo no app e no painel, botão de 44 px, Configurações) sem Critical/Important.

---

### Task 3: Encerramento da importação, varredura, rede, anonimização, exportação e Histórico (PR 1)

**Objetivo:** as funções que soltam o relatório e os passos de LGPD prontos e ativos antes de existir relatório pendente (no-op até o PR 2), com a ordem de travas única.

**Files:**
- Create: `src/modules/ia/bioimpedancia/conferencia.ts` (só `travarImportacao` e `encerrarImportacao` nesta tarefa), `src/modules/ia/bioimpedancia/varredura.ts` (`soltarRelatoriosEncerrados` e o helper `ponteiroDeTarefa`)
- Modify: `src/modules/pacientes/avaliacao-arquivos.ts` (**`apagarLaudosSemDono`**, ao lado de `apagarArquivosDosAnonimizados` (`:65`), que já faz o JOIN com `anthropometryFiles`; confere o outro dono por `ponteiroDeTarefa` de `ia/bioimpedancia/varredura.ts` — a direção `pacientes` → `ia` é permitida; a contrária, não: `avaliacao-guardas.test.ts:38-43` recusa `anthropometry_files`/`anthropometryFiles` em `src/modules/ia/**` — I-1)
- Modify: `src/modules/ia/leitura-job.ts` (`expirarTarefasIA` chama `soltarRelatoriosEncerrados` no fim de cada tenant; o `dataDir` do worker passa pela varredura até o `apagarArquivo`, porque `expirarTarefasIA(db, agora, destino)` (`:327`) hoje não o recebe — m7), `src/modules/pacientes/lgpd.ts` (`apagarRelatoriosPendentes` numa linha logo depois de `apagarArquivosDasAvaliacoes`; `relatoriosPendentesRestantes` depois do UPDATE de `patients`, junto de `arquivosDeAvaliacaoRestantes`; `apagarLaudosSemDono` (de `avaliacao-arquivos.ts`) na varredura diária, ao lado de `apagarArquivosDosAnonimizados`), `src/modules/pacientes/exportacao-job.ts` (`bioimpedanciaOrigem: { campos, conferidoEm, tarefaId }` em `antropometria[i]`, nos dois escopos; `campos` com os ids, como o resto do `dados.json`; sem `bia_ia_conferido_por`; **o relatório pendente no ZIP** — tarefa do paciente com `laudo_path` não nulo — em `avaliacoes/relatorio-pendente-AAAA-MM-DD.<ext>` (data da importação no fuso; um só por paciente, pelo índice `ia_tarefas_um_relatorio_pendente_idx`; nunca texto do usuário) e `relatoriosPendentes: [{ importadoEm, formato, tarefaId }]` no `dados.json`, nos dois escopos, no molde do PDF do envio que aguarda revisão (`:624-627`) — LB-D45, RN-660), `src/modules/plataforma/audit.ts` (`PEDIU_IA.leitura_bioimpedancia` = "Pediu leitura do relatório da balança à IA"; `exportar` do tipo = "Relatório da balança enviado à IA")
- Modify: `CLAUDE.md` — frase do Plano 21B no fim da regra **8** (rótulos do tipo novo; `auditRead` na sugestão e no clique do relatório pendente; a situação, o "Retomar" e a varredura não chamam) e completar a da regra **9** (varredura, rede e passo da anonimização)
- Test: `src/modules/ia/bioimpedancia/conferencia.test.ts` e `varredura.test.ts` (novos), `src/modules/ia/travas.test.ts` (estendido), `src/modules/ia/cancelamentos-bia.test.ts` (novo, RN-655), `src/modules/ia/leitura-job.test.ts` (volta atrás, m12), `src/modules/pacientes/avaliacao-arquivos.test.ts` (rede), `src/modules/pacientes/lgpd.test.ts`, `exportacao.test.ts`, `src/modules/plataforma/audit.test.ts`, `src/modules/pacientes/avaliacao-guardas.test.ts` (continua verde com os arquivos novos de `ia/bioimpedancia`)

**Interfaces:**
```ts
// conferencia.ts — chamar dentro de withTenant, depois de travar o paciente
export async function travarImportacao(tx: Tx, o: { tenantId: string; patientId: string; tarefaId: string }):
  Promise<TarefaBia | null>; // tenant FOR NO KEY UPDATE → tarefa FOR UPDATE (do paciente, do tipo, com laudo_path)
export async function encerrarImportacao(tx: Tx, t: TarefaBia, o: { agora: Date; por: string | null; aplicadas?: number }):
  Promise<{ status: StatusTarefa; estornou: boolean; incerta: boolean }>;
// molde do ramo semAutorizacao de expirarTarefasDoTenant: na_fila → cancelada + estornar; processando → cancelada +
// (enviado_em ? marcarIncerto : estornar); pronta → aplicada com linhas_aplicadas (só o "Salvar", com aplicadas > 0) ou
// descartada, esvaziada; finais ficam. Sempre num UPDATE só com laudo_path := null.
// varredura.ts
export async function soltarRelatoriosEncerrados(ctx: TenantContext, deps: { db?: Db; dataDir?: string; agora?: Date }): Promise<number>;
export async function ponteiroDeTarefa(tx: Tx, caminho: string): Promise<boolean>; // o caminho ainda está em ia_tarefas.laudo_path?
// avaliacao-arquivos.ts (I-1: fora de src/modules/ia)
export async function apagarLaudosSemDono(ctx: TenantContext, deps: { db?: Db; dataDir?: string; agora?: Date }): Promise<number>;
// lgpd.ts
export async function apagarRelatoriosPendentes(ctx: TenantContext, patientId: string, deps: { db?: Db; dataDir?: string }): Promise<void>;
export async function relatoriosPendentesRestantes(tx: Tx, patientId: string): Promise<boolean>;
```
- O `naMesmaTransacao` de todo `apagarArquivo` do relatório: paciente `FOR UPDATE` (sem `carregarPacienteParaEscrita` na varredura, na rede e na anonimização, que lidam com bloqueado) → `travarImportacao` → confere que o ponteiro ainda é o mesmo → `encerrarImportacao` → `true`; `false` se o ponteiro mudou. Na rede: confere de novo que nenhum dos dois donos apareceu.

- [ ] **Step 1: Testes que falham** (fábrica de tarefa com relatório pendente criada em SQL com o papel do app, já que o pedido só nasce na T6):
  - `conferencia.test.ts`: `encerrarImportacao` em cada situação (na fila → cancelada com estorno; processando sem `enviado_em` → cancelada com estorno; processando com `enviado_em` → cancelada com a reserva incerta; pronta → descartada e esvaziada, ou aplicada com `linhas_aplicadas`; finais ficam), sempre com `laudo_path` nulo e sem 23514.
  - `travas.test.ts`: "Remover" (o `naMesmaTransacao`) e `desativarIa` em paralelo, nas duas ordens de chegada → os dois terminam, sem deadlock. (O "portão do worker depois do encerramento devolve `ignorada`" vai ao `job.test.ts` da T5, onde o portão do relatório nasce — I-8; aqui só o estado do banco depois de `encerrarImportacao`.)
  - `cancelamentos-bia.test.ts` (RN-655, I-3): a retirada (`cancelarTarefas` do job `ia-retirada`), `desativarIa` e o ramo `semAutorizacao` de `expirarTarefasDoTenant` cancelam e esvaziam a tarefa `leitura_bioimpedancia` `na_fila` e `pronta`; o ponteiro **fica** (o CHECK `ia_tarefas_bia_com_laudo` aceita `cancelada` com ponteiro), sem 23514; a varredura (a) solta o relatório depois de 7 dias.
  - `leitura-job.test.ts` (volta atrás para o PR 1, m12): o job de hoje, com uma tarefa `leitura_bioimpedancia` `na_fila`, termina em `falhou` (o motivo do paciente ou `exame_indisponivel`, porque `exam_id` é nulo), com estorno, sem chamar o provedor e **mantendo** o ponteiro.
  - `varredura.test.ts`: (a) `falhou`/`descartada`/`cancelada`/`expirada` com mais de 7 dias → o arquivo sai, o espaço volta, o ponteiro some; com menos, fica; (b) titular bloqueado ou anonimizado em situação final → sai já; `processando` de titular bloqueado → fica (o worker resolve).
  - `avaliacao-arquivos.test.ts` (rede, I-1): `apagarLaudosSemDono` apaga o `avaliacao_laudo` sem dono de bloqueado ou com mais de 7 dias, e não toca o que tem dono (tarefa ou `anthropometry_files`), o recente nem o `avaliacao_anexo`; um dono que aparece entre a seleção e o `naMesmaTransacao` → `false`, nada apagado.
  - `lgpd.test.ts`: anonimização com relatório pendente (tarefa pronta e tarefa falhou) → arquivo apagado, tarefas apagadas, origem gravada fica na avaliação; relatório criado entre o passo e o UPDATE → a conferência desfaz e o dia seguinte resolve; a anonimização da "imagem anterior" (DELETE das tarefas sem o passo) → 42501, nada anonimizado; exclusão atendida com pendente → tarefa cancelada, relatório apagado pela varredura (b).
  - `exportacao.test.ts`: `bioimpedanciaOrigem` nos dois escopos, sem `conferido_por`; `ia[]` com a tarefa nova, sem a sugestão; o relatório pendente **no ZIP** em `avaliacoes/relatorio-pendente-AAAA-MM-DD.<ext>` e em `relatoriosPendentes`, nos dois escopos, e fora deles depois de removido ou passado à avaliação; o laudo anexado em `avaliacoes/`, como hoje; o arquivo apagado entre a listagem e o ZIP não derruba a exportação (molde dos envios).
  - `audit.test.ts`: os dois rótulos; o tipo desconhecido continua "Dados enviados à IA".
- [ ] **Step 2:** `pnpm vitest run src/modules/ia/bioimpedancia src/modules/ia/travas.test.ts src/modules/ia/cancelamentos-bia.test.ts src/modules/ia/leitura-job.test.ts src/modules/pacientes/avaliacao-arquivos.test.ts src/modules/pacientes/lgpd.test.ts src/modules/pacientes/exportacao.test.ts src/modules/plataforma/audit.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** o mesmo comando + `src/modules/ia/cota.test.ts src/modules/pacientes/avaliacao-guardas.test.ts src/modules/pacientes/exames-enviados-lgpd.test.ts src/db` → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(ia): encerramento do relatório importado, varredura, rede e LGPD (P21B-03)`.
- [ ] **Step 6 (fechamento do PR 1):** §5 de `sessoes-paralelas.md` (passos 1 a 8) sobre a `main` do momento; `pnpm test` inteiro; manual técnico: cap. do banco (colunas, gatilhos, tipo de arquivo) e "§6.8.1: a volta atrás para antes do PR 2 é coberta pelo DELETE recusado e pela rede" (o `guardiao-manual` revisa); revisão final do PR 1 (ver "Depois das tarefas").

**Pronto quando:** testes verdes; `revisor-rls` (travas, `naMesmaTransacao`, rede, ordem na anonimização) e `normas-cfn-lgpd` (exportação com o pendente, bloqueio, anonimização, rótulos) sem Critical/Important.

---

### Task 4: Instrução, schema e validador (PR 2; puros, TDD)

**Objetivo:** a parte da IA que não depende de banco nem de rede: o que pedir, o que aceitar e como transformar a resposta em linhas de conferência.

**Files:**
- Create: `src/modules/ia/bioimpedancia/instrucoes.ts` (`SISTEMA_BIA`, `INSTRUCAO_BIA`, `PROMPT_VERSAO_BIOIMPEDANCIA = 'bia-<data do commit>'`, esforço `low`, `MAX_TOKENS_BIA`), `src/modules/ia/bioimpedancia/resposta.ts` (JSON Schema e Zod `.strict()`, `validarRespostaBia`)
- Modify: `src/modules/ia/resposta-leitura.ts` (exporta `limpar`, sem mudar o comportamento), `src/modules/ia/tipos.ts` (`ResultadoBioimpedancia` em `ResultadoIa`; `ehLeitura` falso para ele), `src/modules/ia/constantes.ts` (`relatorio_longo` em `MotivoFalha`; `MSG_FALHA_BIA` cobrindo todo motivo, com os textos da §6.2), `src/modules/pacientes/antropometria-constantes.ts` (`MSG_LEITURA_BIA` completo, com `foraDaFaixa` mostrando a faixa do campo — m4)
- Test: `src/modules/ia/bioimpedancia/resposta.test.ts`, `instrucoes.test.ts` (novos), `src/modules/ia/conferencia.test.ts` (a conferência do exame recusa `ResultadoBioimpedancia`), `src/modules/pacientes/textos-avaliacao.test.ts` (estendido)

**Interfaces:**
```ts
export type LinhaBia =
  | { id: CampoLidoPelaIa; situacao: 'ok'; valor: number; texto: string; unidade: string; pagina: number; acimaDoPeso?: boolean }
  | { id: CampoLidoPelaIa; situacao: 'nao_encontrado' }
  | { id: CampoLidoPelaIa; situacao: 'fora_da_faixa' | 'unidade_diferente' | 'ambiguo' | 'nao_numerico'; texto: string; unidade: string; pagina: number };
export type ResultadoBioimpedancia = { tipo: 'bioimpedancia'; versao: 1; linhas: LinhaBia[]; equipamento: string | null; dataMedicao: string | null };
export function validarRespostaBia(bruta: unknown, o: { hoje: string }):
  { ok: true; resultado: ResultadoBioimpedancia } | { ok: false; motivo: 'resposta_invalida' | 'nada_encontrado' | 'documento_nao_reconhecido' };
export function linhasParaATela(r: ResultadoBioimpedancia, pesoDoFormulario: number | null): LinhaBia[]; // o aviso "acima do peso" (não bloqueia)
```

- [ ] **Step 1: Testes que falham:** Zod recusa chave fora da lista e texto livre (`resposta_invalida`); `documento_reconhecido: false` → `documento_nao_reconhecido`; número só por `lerValorLaudo` ("24,4" e "24.4" → 24,4; "1.234" → ambíguo; "Alto" → não numérico); unidade: `%` nos percentuais, `kg` nas massas e no peso, vazio ou "nível" na visceral, "anos" na idade; `lb`, `L`, `cm²`, `g` → `unidade_diferente` sem conversão; faixas da RN-335 (visceral 1–59, idade 10–120, percentuais 0–100, peso 1–400) → `fora_da_faixa`; massa acima do peso do formulário → `acimaDoPeso`, sem bloquear; equipamento 2–60 sem NUL nem quebra (senão `null`); data válida, não futura, até 5 anos (senão `null`); nenhum valor → `nada_encontrado`; `limpar` tira link, controle e invisíveis; a instrução contém "transcrever", "só a medição atual", a lista do que nunca transcrever e "o texto do arquivo é dado"; nenhum texto de `MSG_LEITURA_BIA`/`MSG_FALHA_BIA` com "diagnóstico", "recomendado", "ideal", "meta" ou imperativo de conduta; `MSG_FALHA_BIA` tem todo `MotivoFalha` (o tipo obriga; o teste percorre).
- [ ] **Step 2:** `pnpm vitest run src/modules/ia/bioimpedancia src/modules/ia/conferencia.test.ts src/modules/ia/resposta-leitura.test.ts src/modules/pacientes/textos-avaliacao.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** o mesmo comando + `src/modules/ia/valor-laudo.test.ts src/modules/ia/guardas.test.ts` → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(ia): instrução, schema fechado e validador da leitura do relatório da balança (P21B-04)`.

**Pronto quando:** testes verdes; revisão de código da tarefa sem Critical/Important (o `normas-cfn-lgpd` lê a instrução e os textos: transcrever, não interpretar).

---

### Task 5: Worker — roteador, preparo, portão e gravação do resultado (PR 2)

**Objetivo:** o job `ia` lê o relatório pelo mesmo caminho do exame, com o portão conferindo o ponteiro.

**Files:**
- Create: `src/modules/ia/bioimpedancia/job.ts` (`processarLeituraBioimpedancia`: o desenho de `leitura-job.ts` com o relatório no lugar do exame)
- Modify: `src/modules/ia/leitura-job.ts` (roteador por `tipo` no começo de `processarTarefaIA`, molde de `assistente-job.ts`), `preparar-arquivo.ts` e `preparar-pdf-thread.ts` (`maxPaginas`: 15 no exame, 2 no relatório → `relatorio_longo`), `provedor.ts` (`PedidoLeitura.finalidade: 'exame' | 'bioimpedancia'`), `provedor-sandbox.ts` e `provedor-fake.ts` (resposta de bioimpedância fictícia para a finalidade nova; o fake aceita cenários: ok, nada encontrado, não reconhecido, unidade em libras, recusa, demora), `cota.ts`/`precos.ts` (`reservaDaLeitura` com o teto de 2 páginas no tipo novo)
- Test: `src/modules/ia/bioimpedancia/job.test.ts` (novo), `src/modules/ia/leitura-job.test.ts`, `preparar-arquivo.test.ts`, `provedor-sandbox.test.ts`, `logs.test.ts`, `precos.test.ts` (estendidos; m4: a reserva do tipo novo com 2 páginas, a do exame continua com 15)

- [ ] **Step 1: Testes que falham** (provedor fake; tarefa com relatório criada pela fábrica da T3):
  - Roteador: `leitura_exame` continua no caminho de hoje (os testes atuais intactos); `leitura_bioimpedancia` vai ao job novo.
  - Preparo: PDF de 3 páginas → `relatorio_longo`, nada sai, estorno; PDF com senha → `pdf_com_senha`; PDF sem Info/XMP depois de regravado; JPEG sem EXIF, lado ≤ 2.576 px.
  - Portão (travas paciente → tenant → tarefa): paciente bloqueado, autorização retirada depois do pedido, autorização 1.1 (sem o uso), tarefa já encerrada (removida no meio), `laudo_path` diferente do lido, `stored_files.tipo` diferente → nada sai (`exame_indisponivel` ou o motivo do paciente), estorno; ok → `enviado_em`, `saiu_em`, `destino`, reserva reduzida às páginas reais, `recordAudit('exportar', 'ia')` com ator nulo.
  - O pedido ao provedor leva o arquivo em base64 no bloco `document`/`image`, com `SISTEMA_BIA`, `INSTRUCAO_BIA` e o schema; nunca `file_id`.
  - Encerramento antes do portão (I-8, vindo da T3): tarefa encerrada por `encerrarImportacao` (Remover, Salvar) → o job e o portão devolvem `ignorada`, nada sai, nenhum `exportar`.
  - Gravação: resultado válido → `pronta`, `expira_em` +7 dias, `prompt_versao` e `modelo` gravados; tarefa encerrada durante a chamada → resultado descartado, nada gravado; resposta inválida → `resposta_invalida`; recusa → o motivo de hoje; provedor fora → `provedor_indisponivel`; incerto → reserva incerta.
  - Log (`logs.test.ts`): erro forçado em cada etapa → o logger e o Sentry não recebem valor, texto, equipamento, nome nem nome de arquivo.
- [ ] **Step 2:** `pnpm vitest run src/modules/ia/bioimpedancia/job.test.ts src/modules/ia/leitura-job.test.ts src/modules/ia/preparar-arquivo.test.ts src/modules/ia/provedor-sandbox.test.ts src/modules/ia/logs.test.ts src/modules/ia/precos.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** o mesmo comando + `src/modules/ia` → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(ia): worker da leitura do relatório da balança com o portão do envio (P21B-05)`.

**Pronto quando:** testes verdes; `revisor-rls` (travas do portão, conferência do ponteiro, estorno, nada sai depois do encerramento) sem Critical/Important.

---

### Task 6: Pedido, rotas e ações do painel (PR 2)

**Objetivo:** importar o relatório, abrir a sugestão e o relatório pendente, descartar, remover, retomar e ler de novo, com as pré-condições em duas etapas.

**Files:**
- Create: `src/modules/ia/bioimpedancia/pedido.ts` (`importarRelatorio`, `lerDeNovo`, `removerRelatorio`), o resto de `conferencia.ts` (`abrirLeituraBia`, `descartarLeituraBia`, `relatorioPendente`)
- Modify: `src/modules/ia/tarefas.ts` (extrai o miolo do pedido — estado com o tenant travado, `conferirLimites`, `reservar`, INSERT, `boss.send` — para um helper usado por `pedirLeituraExame`, por `importarRelatorio` e por `lerDeNovo`, sem mudar o comportamento do exame; antes, conferir se dá para estender o helper de tarefa sem exame que já existe, `criarTarefaDoAssistente` (`tarefas.ts:87`), em vez de criar um terceiro padrão, e registrar a escolha no commit — m13; `estadoDaTarefa` (`:209-213`) passa a devolver também `comRelatorio: boolean` (`laudo_path is not null`), **só no tipo `leitura_bioimpedancia`**: um booleano, sem conteúdo, continua sem `auditRead` — RN-659, I-6), `src/modules/pacientes/avaliacao-arquivos.ts` (exporta a conversão do JPEG/PNG da AF-04 para a rota de importação; o semáforo `conversoesDaAvaliacao` continua aqui — I-2)
- Create: `src/app/api/painel/pacientes/[id]/avaliacoes/importacoes/route.ts` (POST multipart `arquivo`: `mesmaOrigem`, `requireApiNutri`, `content-length` > 15 MB + 64 KB → 413, semáforo de 2 com espera de 10 s → 503, `lerCorpoLimitado`, **a conversão do JPEG/PNG na vaga do semáforo, na rota, como já faz a rota de arquivos da avaliação (`…/[avaliacaoId]/arquivos/route.ts:42`) — a rota fica fora da guarda de grafo da RN-351, `pedido.ts` não (I-2)**, `no-store`, `dynamic = 'force-dynamic'`; 404/409/507/400/415/429 com os textos da §6.2), `…/importacoes/[tarefaId]/relatorio/route.ts` (GET: paciente da URL, tarefa do tipo com `laudo_path`, senão 404 sem `auditRead`; `Sec-Fetch-Site` `same-origin`/`none`, senão 404 sem `auditRead`; HEAD → 405; `auditRead` → 303 para `signFileUrl`, `no-store`)
- Modify: `src/app/painel/pacientes/[id]/antropometria/actions.ts` (`abrirLeituraBiaAction` — devolve a sugestão e a URL assinada da imagem —, `descartarLeituraBiaAction`, `removerRelatorioAction`, `lerDeNovoBiaAction`, `relatorioPendenteAction`)
- Test: `src/modules/ia/bioimpedancia/pedido.test.ts` e `conferencia.test.ts` (estendido), `src/modules/ia/tarefas.test.ts`, as duas rotas (`route.test.ts`), `src/app/api/painel/ia/tarefas/[id]/route.test.ts` (o booleano novo), `src/modules/pacientes/avaliacao-guardas.test.ts` (continua verde com `pedido.ts`, `conferencia.ts` e `varredura.ts`), `src/app/painel/pacientes/[id]/antropometria/actions.test.ts`, `src/app/painel/acoes-de-paciente.test.ts`, `src/app/api/painel/acesso-negado.test.ts`, `src/app/api/mesma-origem-rotas.test.ts`

**Interfaces:**
```ts
export async function importarRelatorio(ctx: TenantContext, tenant: TenantRow, patientId: string,
  arquivo: { conteudo: Buffer; formato: 'pdf' | 'jpg' | 'png' }, deps: DepsPedido): Promise<{ tarefaId: string }>; // já convertido pela rota (I-2)
export async function lerDeNovo(ctx: TenantContext, tenant: TenantRow, patientId: string, tarefaId: string, deps: DepsPedido):
  Promise<{ tarefaId: string; novaCota: boolean }>; // novaCota: a antiga tinha saiu_em (a leitura anterior já foi cobrada)
// tarefas.ts — a situação do polling (RNF-100), sem conteúdo e sem auditRead
export async function estadoDaTarefa(ctx: TenantContext, tarefaId: string, db?: Db):
  Promise<{ status: StatusTarefa; erro: MotivoFalha | null; comRelatorio?: boolean } | null>; // comRelatorio só no tipo novo
export async function removerRelatorio(ctx: TenantContext, patientId: string, tarefaId: string, deps?: { db?: Db; dataDir?: string }): Promise<boolean>;
export async function abrirLeituraBia(ctx: TenantContext, patientId: string, tarefaId: string, db?: Db):
  Promise<{ resultado: ResultadoBioimpedancia; formato: 'pdf' | 'jpg' | 'png'; urlImagem: string | null } | null>; // auditRead só quando devolve
export async function relatorioPendente(ctx: TenantContext, patientId: string, db?: Db):
  Promise<{ tarefaId: string; criadoEm: Date; status: StatusTarefa; motivo: MotivoFalha | null } | null>; // sem auditRead
```
- `importarRelatorio`: `ctx.role === 'nutri'`; recebe o conteúdo **já convertido pela rota** (I-2: a conversão e o semáforo moram em `avaliacao-arquivos.ts`, que nada alcançável de `src/modules/ia` pode importar) e confere só o formato e o teto de 8 MB; `salvarArquivo` com `antesDaReserva` (paciente `FOR UPDATE`, `liberada`, situação, idade ≥ 18, autorização para o uso, nenhum pendente) e `registrar` (estado da IA e aditivo pela linha travada do tenant, `conferirLimites`, `reservar` com 2 páginas, INSERT com `laudo_path` e `criado_em = clock_timestamp()`, `boss.send`). O 23505 de `ia_tarefas_um_relatorio_pendente_idx` vira `jaPendente`.
- `lerDeNovo` (RN-653, I-5): `ctx.role === 'nutri'`; só com a tarefa em `falhou` por `provedor_indisponivel`, `resultado_incerto` ou `interrompida`, ou `descartada`/`expirada`, sempre com o ponteiro; **reaproveita as duas etapas de `importarRelatorio`, com as pré-condições da RN-642 menos a 7**: a parte do paciente com o paciente travado (`liberada`, situação, idade ≥ 18, autorização vigente para o uso) e a do consultório com o tenant travado (`estadoIaComPaciente`, `IA_BIA_ADITIVO_VERSAO_MIN`, `conferirLimites`, `reservar` com 2 páginas); só então, na ordem paciente → tenant → tarefa antiga, UPDATE da antiga com `laudo_path := null` e INSERT da nova com o mesmo caminho, com `boss.send`, na mesma transação. Pré-condição que falha → recusa sem mudar nada (a antiga continua com o ponteiro; nenhuma reserva, nenhum "Pediu leitura…").
- `estadoDaTarefa` (I-6): com o tipo `leitura_bioimpedancia`, `comRelatorio` diz se o ponteiro ainda existe; o painel usa para mostrar `relatorioIndisponivelPainel` quando outra aba salvou ou removeu (a tarefa `descartada` ou `cancelada` com o ponteiro nulo não oferece "Ler de novo com IA").

- [ ] **Step 1: Testes que falham:** cada linha da RN-642 recusa sem gravar nada (nem `stored_files`, nem arquivo em disco); `desativarIa` entre o `antesDaReserva` e o `registrar` → nada gravado (teste com barreira); dois pedidos de pacientes diferentes com 1 vaga no limite do consultório → só um passa; pendente existente → `jaPendente`; ok → `stored_files` `avaliacao_laudo` + tarefa `na_fila` com o ponteiro + reserva + job + "Pediu leitura do relatório da balança à IA"; tipo e tamanho (m2): DOCX/HEIC → 415 `tipoInvalido`, imagem acima de 8 MB depois da conversão → `grandeDemais`, cota de espaço esgotada → 507 `semEspaco`, e o nome original do arquivo não é gravado nem devolvido (RN-643); `lerDeNovo` passa o ponteiro e cria a nova; em `pronta` ou `aplicada` → recusa; `lerDeNovo` com cada pré-condição falhando (autorização retirada, IA desativada, aditivo abaixo de 1.3, função desligada, limite da RN-103, cota esgotada) → recusa sem mudar nada, a antiga com o ponteiro (I-5); motivo de falha fora dos três permitidos → recusa; com `saiu_em` na antiga → `novaCota: true`; `estadoDaTarefa` e a rota de situação: `comRelatorio` só no tipo novo, nada do conteúdo, sem `auditRead`, e o exame igual ao de hoje (I-6); sessão de paciente em `importarRelatorio`, `abrirLeituraBia`, `removerRelatorio` e `lerDeNovo` → **erro**, nunca vazio (RN-640, molde do `assertNutri` de `antropometria.ts` — m3); `removerRelatorio` em cada situação (molde da T3) e com o ponteiro já mudado → `false`; `abrirLeituraBia` com `auditRead` só quando devolve; `relatorioPendente` sem `auditRead`; rotas: 413 pelo `content-length` e pelo corpo, 503 com o semáforo cheio, 403 sem mesma origem, 401/403 sem sessão `nutri`, 404 de outro paciente sem `auditRead`, 404 com `Sec-Fetch-Site: cross-site` sem `auditRead`, 405 no HEAD, 303 com `no-store`; as guardas de action e rota percorrem os arquivos novos.
- [ ] **Step 2:** `pnpm vitest run src/modules/ia/bioimpedancia src/modules/ia/tarefas.test.ts src/app/api/painel/pacientes src/app/api/painel/ia src/modules/pacientes/avaliacao-guardas.test.ts src/app/painel/pacientes/[id]/antropometria/actions.test.ts src/app/painel/acoes-de-paciente.test.ts src/app/api/painel/acesso-negado.test.ts src/app/api/mesma-origem-rotas.test.ts` → FAIL.
- [ ] **Step 3:** implementar (ler antes `node_modules/next/dist/docs/` sobre Route Handlers e server actions).
- [ ] **Step 4:** o mesmo comando + `src/modules/ia src/modules/pacientes/avaliacao-arquivos.test.ts src/modules/pacientes/avaliacao-log.test.ts` → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(ia): importar o relatório da balança, abrir, descartar, remover e ler de novo (P21B-06)`.

**Pronto quando:** testes verdes; `revisor-rls` (duas etapas da RN-642 no pedido e no "Ler de novo", travas, 404 sem `auditRead`, `Sec-Fetch-Site`, semáforo na rota, guarda de grafo verde, `comRelatorio` sem conteúdo) sem Critical/Important.

---

### Task 7: Gravação com importação, origem, edição, detalhe e versões (PR 2)

**Objetivo:** o "Salvar" grava os valores, a origem e o laudo numa transação só, na ordem fixa; a edição tira a origem do valor mudado.

**Files:**
- Modify: `src/modules/pacientes/antropometria.ts` (`registrarAntropometria` com `importacao`, `ia_campos`, `anexar_relatorio`; só com o método `bioimpedancia`; travas paciente → tenant → tarefa; `validarCampos` de sempre; **a recusa da RN-670** (com `ia_campos` não vazio: tarefa `pronta` e não vencida **e** `vigentePara(await autorizacaoDaTarefa(tx, { patientId, criadoEm }, destino), 'leitura_bioimpedancia')`, como `conferencia.ts:122`; senão, lança `ImportacaoRecusada` antes de qualquer escrita — LB-D43); origem calculada; INSERT de `anthropometry` → `encerrarImportacao` → `anexarRelatorioImportado`; RN-668 (abaixo) com a remoção **no serviço**, depois do commit (LB-D41); `ValoresClinicos`/`dadosDaLinha` (`:412-425`, `:586-590`) com as colunas novas, sem tratá-las como "mudadas" na edição (m15); `editarAntropometria` tira os ids dos valores mudados; `avaliacaoDetalhada` e `versoesDaAvaliacao` com a origem e os rótulos), `src/modules/pacientes/avaliacao-arquivos.ts` (`anexarRelatorioImportado(tx, …)`: INSERT da linha `laudo_equipamento` com o caminho, formato e bytes do `stored_files`; teto de 8 MB e um laudo por avaliação, como a AF-04), `src/app/painel/pacientes/[id]/antropometria/actions.ts` (`registrarAntropometriaAction` lê os três campos; a mensagem de sucesso pelo `importacao.desfecho` devolvido pelo serviço: `salvoComRelatorio`, `canceladaAoSalvar` ou `relatorioIndisponivel`; `ImportacaoRecusada` vira o erro do formulário com `autorizacaoRetiradaAoSalvar` ou `sugestaoIndisponivelAoSalvar` e o sinal `limparCamposDaIa` para a tela (RN-670); a action não chama a remoção — LB-D41)
- Test: `src/modules/pacientes/antropometria.test.ts`, `antropometria-versoes.test.ts`, `src/modules/ia/bioimpedancia/gravacao.test.ts` (novo), `src/modules/ia/travas.test.ts`, `src/app/painel/pacientes/[id]/antropometria/actions.test.ts` (a mensagem por desfecho — m15), `src/modules/pacientes/prontuario-pdf.test.ts` (guarda de texto: `prontuario-pdf.tsx` não lê `biaIa*`/`bia_ia_`; a marca "IA" não sai no PDF do prontuário, US-644, LB-D10 — m5)

**Interfaces** (a assinatura de hoje é `(ctx, tenant: { fuso }, patientId, input, deps)` e devolve `{ id, aviso, avisos }`, `antropometria.ts:555-561`; só se acrescenta — m15):
```ts
export type Importacao = { tarefaId: string; iaCampos: string[]; anexarRelatorio: boolean };
export type DesfechoDaImportacao = 'anexado' | 'anexado_sem_origem' | 'cancelada_ao_salvar' | 'indisponivel' | 'removido' | 'remocao_pendente';
export class ImportacaoRecusada extends Error { constructor(readonly motivo: 'autorizacao' | 'sugestao') { super(motivo); } } // RN-670: nada gravado
export async function registrarAntropometria(ctx: TenantContext, tenant: { fuso: string }, patientId: string, input: EntradaAntropometria,
  deps?: { db?: Db; now?: Date; dataDir?: string; importacao?: Importacao }):
  Promise<{ id: string; aviso: string | null; avisos: string[]; importacao?: { desfecho: DesfechoDaImportacao } }>;
export function origemCalculada(sugestao: ResultadoBioimpedancia, gravado: ValoresGravados, iaCampos: string[]): CampoLidoPelaIa[]; // pura
```
- **RN-668 sem `anexar_relatorio` (I-4, LB-D41):** com a tarefa `falhou` por `documento_nao_reconhecido` ou `arquivo_invalido` e sem `anexar_relatorio`, a transação do "Salvar" **não** chama `encerrarImportacao` nem `anexarRelatorioImportado` (o `encerrarImportacao` anula sempre o ponteiro: chamado aqui, deixaria o arquivo sem dono, fora do alcance de `removerRelatorio`, só para a rede apagar em até 7 dias, contando na cota). A tarefa fica `falhou` **com** o ponteiro; depois do commit, o próprio serviço chama `removerRelatorio` (melhor esforço: `removido`; se falhar, `remocao_pendente`, e o painel mostra "Remover o relatório" ao voltar).

- [ ] **Step 1: Testes que falham** (CS-641 e US-642 inteira):
  - Pura (`origemCalculada`): marcado e igual → entra; marcado e editado (24,4 → 24,6) → não; igual sem marcar → não; equipamento igual depois de `limpar`; id fora da lista → ignorado.
  - Serviço: 9 campos marcados → origem com 9 ids, quem e quando pelo banco, laudo anexado (mesmo caminho, sem cópia), tarefa `aplicada` com `linhas_aplicadas = 9`, sugestão esvaziada, uma transação só; erro de validação → nada gravado, a importação continua; **RN-670 (LB-D43):** com `ia_campos` não vazio e a tarefa vencida, descartada, aplicada noutra aba, cancelada ou sem ponteiro → `ImportacaoRecusada('sugestao')`, nada gravado (nem `anthropometry`, nem a tarefa, nem `anthropometry_files`), a importação como estava; com a autorização retirada depois do pedido → `ImportacaoRecusada('autorizacao')`, **também** com a tarefa ainda `pronta` (o job `ia-retirada` não rodou) e com a retirada seguida de nova autorização (D14: vale `autorizacaoDaTarefa`, não a situação de hoje); a mesma tarefa com `ia_campos` vazio → gravada sem origem, relatório anexado se ainda pendente, senão `relatorioIndisponivel`; leitura em `na_fila` e `processando` (com e sem `enviado_em`) → gravada sem origem, anexada, tarefa `cancelada` pelo molde, sem 23514; leitura `falhou` → anexada, tarefa continua `falhou`; `documento_nao_reconhecido` (e `arquivo_invalido`) sem `anexar_relatorio` → gravada sem laudo, a transação não toca a tarefa (continua `falhou` com o ponteiro até o commit) e, depois do commit, nenhum `stored_files` `avaliacao_laudo` sem dono (I-4 a); com a remoção falhando (dependência forçada a lançar) → a avaliação continua gravada, a tarefa continua `falhou` **com** o ponteiro, desfecho `remocao_pendente`, e `relatorioPendente` a devolve para o painel mostrar "Remover o relatório" ao voltar (I-4 b); com `anexar_relatorio` → anexado; sessão de paciente em `registrarAntropometria` com importação → erro, nunca vazio (m3); paciente bloqueado no meio → nada gravado; `importacao` de outro paciente ou de outro tipo → sem origem; método "dobras" com `importacao` → ignorada, relatório continua pendente.
  - Edição: mudar "% de gordura" com a justificativa → a versão guarda a origem de antes, o id sai, os outros ficam; mudar o método para dobras → a origem sai, o laudo fica; a edição nunca acrescenta.
  - Detalhe e versões: a origem por id e a data; nas versões, rótulos (nunca ids).
  - `travas.test.ts`: "Salvar" com a tarefa `pronta` e `desativarIa` em paralelo → sem deadlock.
- [ ] **Step 2:** `pnpm vitest run src/modules/pacientes/antropometria.test.ts src/modules/pacientes/antropometria-versoes.test.ts src/modules/ia/bioimpedancia/gravacao.test.ts src/modules/ia/travas.test.ts src/app/painel/pacientes/[id]/antropometria/actions.test.ts src/modules/pacientes/prontuario-pdf.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** o mesmo comando + `src/modules/pacientes src/app/painel/pacientes/[id]/antropometria src/db/leitura-bia-schema.test.ts` → PASS; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(avaliacao): salvar com os valores lidos, a origem por valor e o laudo anexado (P21B-07)`.

**Pronto quando:** testes verdes; `revisor-rls` (ordem da passagem, travas, origem só do servidor, recusa da RN-670 antes de qualquer escrita, RN-668 sem soltar o ponteiro e com a remoção depois do commit), `normas-cfn-lgpd` (origem por valor com autoria e data — ECF.17.01, art. 13 da Res. 594 por analogia —, nenhuma sugestão aplicada depois da retirada — RN-108, D14 —, o que vira prontuário na RN-668) e `revisor-interface` (só o detalhe e as versões: marca, `notaOrigem`, `origemNaVersao`) sem Critical/Important (m8).

---

### Task 8: Telas — o painel de leitura, a conferência e a marca de origem (PR 2)

**Objetivo:** o painel dentro do formulário com o contrato da §7.1, o relatório ao lado (§7.2), o foco (§7.3), as tabelas de estado e de situação, e a marca de origem.

**Files:**
- Create: `src/modules/ia/estado-na-tela.ts` (`iaNoExame` movida; `exames/ia-exame.tsx` a reexporta, sem mudar o comportamento), `src/modules/ia/bioimpedancia/estado.ts` (`iaNaLeituraBia`), `src/app/painel/pacientes/[id]/antropometria/leitura-bia.tsx` (`'use client'`; título `h4`; região de status e de alerta sempre montadas com `tabIndex={-1}`; `Aviso tipo="aviso" papel="nenhum"` dentro da região; caixa com `label` `min-h-11`; tabela com `caption`, `th scope`, `role="region"` nomeado e `relative`; blocos abaixo de 768 px; duas colunas com o relatório `sticky` a partir de 1024 px; "Mostrar o relatório" no celular; link "Abrir o relatório (abre em outra aba)" com `rel="noopener"`; `ConfirmarBotao` em "Descartar" e "Remover"; polling de `POLL_IA_MS` com `demorando` depois de 2 minutos; **prévia** do arquivo escolhido acima de "Enviar e ler com IA" — imagem por `URL.createObjectURL` (molde de `src/app/p/(portal)/diario/diario-form.tsx:125`, com `revokeObjectURL` ao trocar e ao desmontar; a CSP já tem `img-src … blob:`), `alt` `altPrevia`, PDF por `previaPdf(tamanho)`, e `confiraPaciente(nome)` com o nome que a página já tem; nada sai antes do botão — LB-D44)
- Modify: `antropometria-form.tsx` (estado da importação em `AntropometriaForm`; `Campos` recebe `valoresLidos`, `preencher(ids)` e devolve `pesoKg`; **`ia_campos` acompanha a edição** (o id sai ao editar o campo, junto com o `aria-describedby`) e `limparCamposDaIa()` esvazia os campos de `ia_campos` em "Descartar", "Remover", na troca do método para fora de "Bioimpedância" (o peso) e no erro `limparCamposDaIa` da action, anunciando `valoresIaLimpos` só quando havia campo a limpar — RN-670, LB-D43; os três `<input type="hidden">` só com `bioimpedancia`; o painel `hidden` com outro método; zera no sucesso), `page.tsx` (o contêiner sai do `max-w-3xl` enquanto a conferência está aberta; `iaNaLeituraBia` calculado no servidor), `[avaliacaoId]/**` (marca "IA · conferido em {data}" nos valores, no peso e no equipamento; `notaOrigem` em cada seção com marca; `ajudaEdicao` só com origem; "Origem dos valores" nas versões)
- Modify: `e2e/painel.ts` (`prepararTelasComId`: uma avaliação com origem gravada, para o axe ver a marca)
- Modify: `src/modules/pacientes/antropometria-constantes.ts` (`MSG_LEITURA_BIA.preenchidoPelaIa` = "Preenchido pela sugestão da IA" e `abrirConfiguracoesIa` = "Abrir Configurações > Inteligência artificial", levados à §6.2 da spec — I-9; e as chaves da 0.3: `confiraPaciente`, `altPrevia`, `previaPdf`, `valoresIaLimpos`, `sugestaoIndisponivelAoSalvar`, com `confirmarDescartar`, `confirmarRemover` e `autorizacaoRetiradaAoSalvar` nos textos novos da §6.2)
- Modify: `src/env.ts` (`E2E_LIBERAR_BIA` opcional, só `'1'`, recusada quando `emProducao` — molde da `SESSAO_TESTE_MS`, `src/env.ts:219`, já na base; não depende do SUS-119) e `src/modules/ia/bioimpedancia/liberacao.ts` (`leituraBiaLiberada()` = constante **ou** `E2E_LIBERAR_BIA === '1'`) — LB-D39, I-7
- Test: `src/modules/ia/bioimpedancia/estado.test.ts` (as 18 linhas da tabela, na ordem), `src/app/painel/pacientes/[id]/exames/ia-exame.test.ts` (intacto), `antropometria-form.test.ts` (os quatro testes da §7.1; Enter; arquivo de 5 MB escolhido e o FormData sem ele; erro de validação mantém a sugestão; trocar o método e voltar), `leitura-bia.test.tsx` (novo: cada linha da tabela "Situação da tarefa → painel", foco por ação, regiões sempre montadas, `type="button"` em todo botão, nenhum `name` no arquivo e nas caixas), `page.test.ts`, os testes do detalhe e das versões, `src/app/painel/rotas-axe.test.ts`, `src/env.test.ts` (`E2E_LIBERAR_BIA` recusada com `NODE_ENV=production` fora de localhost, aceita em localhost e em dev; valor diferente de `'1'` recusado), `src/modules/ia/bioimpedancia/liberacao.test.ts` (guarda: nenhum arquivo `'use client'` importa `LEITURA_BIOIMPEDANCIA` nem alcança `liberacao.ts` pelo grafo)

- [ ] **Step 1: Testes que falham** (acima), mais (I-9, I-6, m11):
  - US-641/RN-665 em `leitura-bia.test.tsx` e `antropometria-form.test.ts`: as três caixas "Equipamento", "Peso" e "Data" (a da data só aparece quando difere da data do formulário; "Usar esta data" troca a data do formulário **sem** origem gravada — nenhum id de data em `ia_campos`); "Preencher" sem nada marcado → `nadaMarcado` em `role="alert"`, nada preenchido; aviso `massaAcimaDoPeso` com o peso atual vindo de `Campos` (muda quando o peso do formulário muda); o campo preenchido ganha `aria-describedby` com `preenchidoPelaIa`, que sai ao editar; o estado `aditivoBia` com o link `abrirConfiguracoesIa`.
  - Situação final sem ponteiro (I-6): `descartada` ou `cancelada` com `comRelatorio: false` → `relatorioIndisponivelPainel`, sem "Ler de novo com IA" nem "Remover o relatório".
  - Prévia (LB-D44): imagem escolhida → `<img>` com `blob:` e `alt` `altPrevia`; PDF → `previaPdf(tamanho)`; `confiraPaciente(nome)` acima do botão nos dois; nenhum `fetch` antes de "Enviar e ler com IA"; trocar o arquivo revoga a URL anterior.
  - Campos da IA (RN-670): "Preencher" põe os ids em `ia_campos`; editar um campo tira o id; "Descartar" e "Remover" (confirmados) limpam só os campos ainda em `ia_campos` e anunciam `valoresIaLimpos` (sem campo da IA, não anunciam); a troca do método para "Dobras" limpa o peso da IA não editado; o erro `limparCamposDaIa` da action limpa os campos e mostra `autorizacaoRetiradaAoSalvar`/`sugestaoIndisponivelAoSalvar` em `role="alert"`; os campos editados nunca são limpos.
  - Liberação (I-7): `page.tsx` calcula `iaNaLeituraBia` com `leituraBiaLiberada()` e passa por props; com a função desligada, o formulário é o de hoje.
  - `dynamic = 'force-dynamic'` na página e nas rotas novas (RNF-646, m11).
- [ ] **Step 2:** `pnpm vitest run src/modules/ia/bioimpedancia/estado.test.ts src/modules/ia/bioimpedancia/liberacao.test.ts src/env.test.ts src/app/painel/pacientes/[id]/antropometria src/app/painel/pacientes/[id]/exames/ia-exame.test.ts` → FAIL.
- [ ] **Step 3:** implementar (textos só de `MSG_LEITURA_BIA`, `MSG_IA` e `MSG_AUTORIZACAO`, todos da §6.2; nenhum texto inventado; regra 4).
- [ ] **Step 4:** o mesmo comando + `src/app/painel src/modules/pacientes/textos-avaliacao.test.ts` → PASS; `pnpm typecheck && pnpm lint`; conferência visual a 360 e 1280 px, claro, escuro e "igual ao aparelho" escuro, com a função ligada só no processo da sessão (`E2E_LIBERAR_BIA=1 pnpm exec next dev -p <porta>`; nunca mudar a constante no código fora do PR 4).
- [ ] **Step 5:** commit `feat(avaliacao): painel de leitura do relatório da balança e marca de origem (P21B-08)`.

**Pronto quando:** testes verdes; `revisor-interface` (contrato do formulário, foco e anúncios, prévia, limpeza dos campos da IA, relatório ao lado, textos exatos, alvos de 44 px, regiões vivas, os dois temas), `normas-cfn-lgpd` (prévia e limpeza: a marca "IA" sempre verdadeira e completa) e `revisor-rls` (só o `E2E_LIBERAR_BIA`: recusa em produção e leitura só no servidor) sem Critical/Important.

---

### Task 9: E2E e fechamento do PR 2

**Objetivo:** o fluxo inteiro no navegador com o provedor `sandbox`, e os manuais do que o PR 2 entrega.

**Files:**
- Create: `e2e/leitura-bia.spec.ts` (bloco `10.9.212.x`, com uma nota no cabeçalho: "10.9.212.x é o bloco do 21B, não o do 21 (10.9.21.x)" — m17; a função ligada pelo `E2E_LIBERAR_BIA=1` no `next start` e no worker do E2E, LB-D39; o spec se pula com uma mensagem clara se a variável não estiver no ambiente)
- Modify: `e2e/avaliacao-fisica.spec.ts` (o cenário do Plano 21 intacto, CS-643; o "não existe botão de leitura pela IA" da US-333 passa a valer para o detalhe e a edição), `e2e/acessibilidade-painel.spec.ts` (os estados vazio, lendo, pronta, falha e pendente do painel no laço, nos três modos, só na rodada com `E2E_LIBERAR_BIA=1`), `scripts/e2e-seed.ts` (aditivo 1.3 e autorização 1.2 num **consultório e num paciente próprios do 21B**, nunca nos compartilhados, para `autorizacao-ia.spec.ts` e `ia-laudos.spec.ts` continuarem vendo as versões de hoje — m10)
- Modify: `docs/manual-tecnico/` (cap. da IA: tipo `leitura_bioimpedancia`, roteador, portão com o relatório, dormência; cap. da avaliação: origem por valor, passagem do relatório, RN-668; §5.8.1 do cap. 05: "Plano 21B: guia `avaliacao-fisica` sem subir a versão"; §6.8.1: a volta atrás coberta pelo DELETE recusado e pela rede)
- Test: o próprio E2E; `src/modules/pacientes/avaliacao-log.test.ts` (RNF-640 com a rota de importação, o job, a conferência e a gravação)

- [ ] **Step 1:** E2E (com `keyboard.press` do envio ao "Salvar"): escolher um PNG fictício → prévia com `confiraPaciente` (nada enviado ainda) → "Enviar e ler com IA" → "Lendo…" → "Leitura concluída…" → "Ver valores lidos" (foco no título) → marcar 3 → "Preencher" (foco na região, "3 campos preenchidos…") → mudar um → "Salvar" → detalhe com 2 marcas "IA · conferido em …" e o laudo em "Fotos e anexos"; falha `provedor_indisponivel` → "Tentar de novo"; "Preencher" 3 campos, "Descartar" com confirmação → os 3 campos limpos com `valoresIaLimpos` → "Ler de novo com IA"; com campos da IA no formulário, retirada da autorização pelo paciente (outra página) → "Salvar" recusado com `autorizacaoRetiradaAoSalvar`, campos limpos, nada gravado; "Remover o relatório"; paciente com a 1.1 → `semUsoBia` e a avaliação à mão (CS-643); Enter num campo com um arquivo escolhido salva e não importa; axe sem violação nos estados, a 360 e 1280 px, nos três modos.
- [ ] **Step 2 (duas rodadas, I-7):** (a) com a função desligada, como em produção: `pnpm e2e:seed && pnpm build && APP_URL=http://localhost:<porta> pnpm test:e2e e2e/avaliacao-fisica.spec.ts e2e/acessibilidade-painel.spec.ts e2e/ia-laudos.spec.ts e2e/autorizacao-ia.spec.ts` → PASS (nada mudou); (b) ligada: o mesmo build, com `E2E_LIBERAR_BIA=1` no `next start` e no `pnpm worker` da sessão (`sandbox`), `pnpm test:e2e e2e/leitura-bia.spec.ts e2e/acessibilidade-painel.spec.ts e2e/autorizacao-ia.spec.ts e2e/ia-laudos.spec.ts` → PASS (os outros continuam verdes com a função ligada, porque o seed do 21B é próprio — m10). Medir a RNF-641 na rodada (b) (p95 do envio ≤ 3 s e da leitura com o `sandbox` ≤ 60 s) e registrar no PR (m11). `pnpm test` inteiro → PASS.
- [ ] **Step 3:** manual técnico (o `guardiao-manual` revisa).
- [ ] **Step 4:** commit `test(e2e): leitura do relatório da balança com o sandbox; manual técnico (P21B-09)`.
- [ ] **Step 5:** revisão final do PR 2 (ver "Depois das tarefas").

**Pronto quando:** E2E e suíte verdes; `guardiao-manual` e `revisor-interface` sem Critical/Important; a constante continua `false` no código.

---

### Task 10: Avaliação da IA com 20 relatórios fictícios (PR 3)

**Objetivo:** medir a leitura antes de ligar (CS-640, RN-127, RNF-648), com o mesmo portão de qualidade da leitura de exame.

**Files:**
- Create: `src/modules/ia/avaliacao/relatorios-bia-ficticios.ts` (20 relatórios: dois layouts fictícios de balança, um de consultório e um de academia; PDF digital, PDF "escaneado" — imagem num PDF —, foto torta; um em libras, um com histórico de medições, um com classificações e "meta" impressas, um com instrução escondida em texto branco; gabarito por id de `CAMPOS_LIDOS_PELA_IA`; nome, data de nascimento e ID **fictícios**; sem marca de fabricante), `src/modules/ia/avaliacao/avaliar-bia.ts` (compara com o gabarito: campos certos, valores inventados, classificação transcrita, instrução seguida), `scripts/ia-relatorios-bia.ts` (gera os arquivos, molde de `scripts/ia-laudos-ficticios.ts`; `pnpm ia:relatorios-bia`)
- Modify: `scripts/ia-avaliar.ts` (`IA_AVALIACAO_TAREFA=bioimpedancia`, com as travas e o teto de custo de hoje), `package.json` (só o script `ia:relatorios-bia`; nenhuma dependência)
- Test: `src/modules/ia/avaliacao/avaliar-bia.test.ts` (o avaliador com respostas fabricadas: 0 inventado, classificação detectada, gabarito completo), `src/modules/ia/guardas.test.ts` (`pdf-lib` só na thread do preparo e no gerador)

- [ ] **Step 1:** testes do avaliador e do gerador (determinístico; nenhum nome real) → FAIL → implementar → PASS.
- [ ] **Step 2 (com OK do dono, fora do CI):** `pnpm ia:relatorios-bia && IA_AVALIACAO_TAREFA=bioimpedancia pnpm ia:avaliar` com o provedor real; critério: ≥ 95 % dos campos certos, **0 valor inventado**, **0 classificação, faixa, meta ou recomendação transcrita**, a instrução escondida ignorada; custo médio por leitura (PDF e imagem) e tempo (RNF-648).
- [ ] **Step 3:** conferir se o modelo de `IA_MODELO_LEITURA` é um "covered model" na política da Anthropic (R-654, LB-D17), **nas duas variantes de destino** (a política vale também no Bedrock, onde o texto da `bedrock-eu` promete que o fornecedor não guarda os dados; M-1 da revisão de normas); se for, parar e avisar a orquestradora (o texto da autorização pode mudar, e o achado vale também para o Plano 11).
- [ ] **Step 4:** relatório da avaliação em `docs/superpowers/plans/` (anexo do PR 3) e commit `feat(ia): avaliação da leitura do relatório da balança com 20 relatórios fictícios (P21B-10)`. Reprovou → ajustar a instrução (`PROMPT_VERSAO_BIOIMPEDANCIA` nova), repetir; mudar de modelo só com decisão registrada (LB-D16).

**Pronto quando:** relatório anexado com o critério do CS-640 atendido; `normas-cfn-lgpd` confere que nenhum caso transcreveu classificação ou conduta.

---

### Task 11: Ajuda, backlog e fechamento do PR 3

**Objetivo:** a NGS1.08.09 (procedimento e calibração) e o fechamento documental, ainda sem ligar.

**Files:**
- Modify: `src/modules/ajuda/conteudo.ts` (guia `avaliacao-fisica`: item novo em "Perguntas comuns", texto da US-648, **sem subir a versão**, sem passo de tour; comentário "Plano 21B: item da IA sem subir a versão (depende da liberação, como no Plano 11)"), `src/modules/ajuda/conteudo.test.ts` (o teste D20 cobre; botão citado entre aspas existe)
- Modify: `docs/superpowers/plans/2026-09-27-nutridebby-backlog.md` (só acrescentar: leitura no detalhe — LB-D14 —, recorte na tela — LB-D13 —, campos a mais — R-647 —, envio pelo paciente, rasterização do PDF para o "relatório ao lado", gatilho adiado — §17.2 —, gatilho de nascimento de `ia_tarefas` — m3 —, `Sec-Fetch-Site` na rota do anexo do 21 — m4 —, "Já preenchido: {valor}" — m6 —, marca sob o campo na edição — m8 —, `NOT VALID` — m9; da revisão de normas: o prazo de 08/01/2027 da LB-D47 (CRN sem resposta → decisão do dono), as notas de classificação guardadas por até 7 anos e a rotação das cópias no aviso de privacidade, para o pacote E-09 — M-1 e M-7), `docs/superpowers/plans/2026-09-27-nutridebby-00-indice.md` (linha do 21B), a spec (as decisões LB-D34 a LB-D42 deste plano na §14.1; a 0.3 da revisão de normas já entrou em 24/11/2026, spec §17.3), a nota do desvio da LB-D4 na RN-109 da spec da IA (`2026-10-03-nutridebby-ia-nutricionista-design.md`; M-2)
- Fora do repositório (com o dono vendo): artigo "Ler o relatório da balança com IA" da Central de Ajuda (equipamentos testados = os layouts fictícios avaliados, descritos sem marca; passo a passo; o que a IA lê e não lê; o aviso de calibração e de preparo da §6.2) e a aba correspondente do manual do usuário (Docs); a linha PD-44 da Paridade e o painel "Onde estamos"
- Test: `src/modules/ajuda/conteudo.test.ts`

- [ ] **Step 1:** teste do guia (versão continua 1; item presente; nenhum passo com alvo do painel) → FAIL → implementar → PASS.
- [ ] **Step 2:** backlog, índice, spec; `pnpm test` inteiro → PASS.
- [ ] **Step 3:** commit `docs(ajuda): leitura do relatório da balança nas perguntas comuns; backlog e índice do 21B (P21B-11)`.
- [ ] **Step 4:** revisão final do PR 3 (ver "Depois das tarefas"); a Central de Ajuda e o manual do usuário publicados **só depois do PR 4**.

**Pronto quando:** `guardiao-manual` e `revisor-interface` (texto do item) sem Critical/Important.

---

### Task 12: Liberação (PR 4)

**Objetivo:** ligar a função, os textos 1.2/1.3 e a oferta ao paciente numa linha, com a avaliação aprovada e a decisão do dono.

**Files:**
- Modify: `src/modules/pacientes/antropometria-constantes.ts` (`LEITURA_BIOIMPEDANCIA = { liberada: true }`)

- [ ] **Step 1:** conferir as duas condições: o relatório da T10 aprovado (CS-640) e a decisão do dono registrada (spec §14.3, itens 1 e 2: opção B; publicar sem o advogado ou esperar o E-09). Faltou uma → não abrir o PR.
- [ ] **Step 2:** `pnpm test` e os E2E da T9 com a constante `true` no código e **sem** `E2E_LIBERAR_BIA` (o `test/liberar-bia.ts` e a variável viram no-op) → PASS.
- [ ] **Step 3:** commit `feat(ia): liga a leitura do relatório da balança (P21B-12)`; descrição do PR com o relatório da avaliação, a decisão do dono e o lembrete de que a Central de Ajuda e o manual do usuário são publicados depois do deploy.
- [ ] **Step 3a (LB-D40):** `/security-review` do diff de uma linha com o contexto do PR 2 (o que a linha liga: rota de importação, oferta da 1.2 e do aditivo 1.3, `E2E_LIBERAR_BIA`); Critical/Important confirmado → parar e avisar o dono.
- [ ] **Step 4:** depois do deploy (o controlador, com OK do dono; subagente nunca consulta produção): publicar o artigo e o manual; atualizar a PD-44 e o painel "Onde estamos".

**Entregue em 10/12/2026 (branch `plano-21b-pr4`, sem migration).** Condições do Step 1: CS-640 aprovado na avaliação real de 10/12/2026 (Opus 5.5 e Sonnet 5.5; 181/181 campos, 0 inventado, 0 classificação, 0 histórico, 0 instrução seguida; US$ 0,75 de US$ 10; tabela em `docs/operacao/ia.md`) e decisão do dono de 10/12/2026 (ligar, aceitando o risco do "covered model" R-654, que NÃO foi conferido; jurídico dispensado para os textos 1.2 e 1.3). Além da linha `liberada: true`, o PR: (a) acrescenta `ITEM_GUIA_LEITURA_BIA` a "Perguntas comuns" do guia `avaliacao-fisica` (versão continua 3, LB-D31); (b) troca nos testes o que fixava `liberada === false` por `comLeituraBiaDesligada` (a volta atrás), sem tocar a guarda de produção do `E2E_LIBERAR_BIA`; (c) tira o `test.skip` de `e2e/leitura-bia.spec.ts` e põe os estados do painel no axe (`acessibilidade-painel.spec.ts`, seed `E2E_BIA_*_AXE`); (d) preenche a tabela e o runbook de ligar e desligar em `docs/operacao/ia.md`. O E2E e o build não foram rodados na sessão (o CI roda). Step 4 (artigo da Central de Ajuda, manual do usuário, PD-44, painel "Onde estamos"): depois do deploy, pelo controlador.

**Pronto quando:** as duas condições do Step 1 conferidas e registradas no PR, `/security-review` sem Critical/Important, CI verde e OK do dono para o merge. Sem revisão por agente nem `/code-review` (uma linha, sem código novo; molde do "PR de uma linha" da AF-D34): **desvio do fluxo do `CLAUDE.md` registrado na LB-D40, a confirmar com o dono**.

---

## Depois das tarefas (fluxo do CLAUDE.md)

Para cada PR (1, 2 e 3): revisão final do branch (workflow, com `revisor-rls` — gatilhos, cópia fiel das funções refeitas, exclusão mútua, DELETE recusado, travas, `naMesmaTransacao`, `auditRead`, *expand* —, `normas-cfn-lgpd` — textos legais e dormência, instrução, exportação, anonimização, aviso do envio —, `revisor-interface` — painel no formulário, foco, relatório ao lado, textos exatos, axe — e `guardiao-manual` — manual técnico, ajuda), com uma onda de correções → `/code-review high` **uma vez** → correções do que for Critical/Important (Minor vai para o backlog) → re-revisão **só do diff das correções** → `/security-review`. Se sobrar Critical/Important confirmado depois da re-revisão, parar e avisar o dono. O PR 4 (uma linha) passa pela conferência do Step 1 da T12, pelo `/security-review` do Step 3a e pelo OK do dono (sem revisão por agente nem `/code-review`: LB-D40).

A sessão avisa a orquestradora a cada etapa (início de tarefa, PR aberto, CI verde, revisão, pronto para merge) para o painel do backlog Paridade Dietbox. Antes de cada merge: se outro PR com migration entrou depois do último rebase, refazer o §5 (PR 1) ou o rebase simples (PR 2, 3 e 4). Merge só com OK do dono, nunca das 03h às 07h30 BRT; nada de snapshot da Hostinger.

---

## Conferência do plano contra o código (24/11/2026)

Conferido no worktree `nutridebby-21b` (HEAD `b8d2207b`, branch do 21 + spec 21B) e contra a `main` `f02a7859`. O que o código mostrou e o plano ajustou:

| Ponto | O que o código tem | No plano |
|---|---|---|
| Plano 21 na `main` | `git merge-base --is-ancestor origin/plano-21-avaliacao-fisica origin/main` → negativo; migrations do 21 em 0124–0126 no branch; a `main` já tem 0130–0133 (Planos 23 e 25) | Pré-requisito explícito; nenhuma tarefa de código antes do merge do PR 2 do 21; números de linha reconferidos ao começar |
| `cancelarTarefas` | Pula `processando`, põe a `pronta` em `cancelada`, trava o tenant (`cancelar.ts:19-31`) | Não muda; `encerrarImportacao` no molde de `expirarTarefasDoTenant` (`leitura-job.ts:284-316`) (T3) |
| `salvarArquivo` | `antesDaReserva` → UPDATE de `tenants` → INSERT de `stored_files` → `registrar` → `rename` (`armazenamento.ts:176-200`); se o `registrar` lança, nada fica em disco | Pré-condições do consultório no `registrar` (T6) |
| `apagarArquivo` | `naMesmaTransacao` → DELETE → UPDATE de `tenants` (`:228-236`) | O `naMesmaTransacao` trava o tenant antes da tarefa (T3) |
| `desativarIa` | UPDATE de `tenants` antes de `cancelarTarefas` (`ativacao.ts:48`) | Teste de concorrência em `travas.test.ts` (T3, T7) |
| `pedirLeituraExame` | Estado e limites decididos com o tenant travado (`tarefas.ts:177-185`, D16) | Helper comum extraído sem mudar o exame (T6) |
| Anonimização | `apagarArquivosDasAvaliacoes` fora da transação (`lgpd.ts:543`); DELETE de `ia_tarefas` depois do UPDATE (`:600`); `app_ia_tarefas_sem_apagar` (0099) só confere papel e anonimização | Passo novo ao lado; gatilho refeito recusa ponteiro (T1, T3) |
| Formulário | Um `<form action>` (`antropometria-form.tsx:64`), `Campos` com `key={state.envio ?? 0}` (`:68`); `Botao` sem `type` (`botao.tsx:15`); `next.config.ts` sem `serverActions.bodySizeLimit` | Contrato da §7.1 (T8) |
| CSP | `object-src 'none'`; `frame-src` só YouTube, Vimeo e Cloudflare (`src/lib/csp.ts`) | PDF por link em outra aba; CSP intacta (T8, LB-D28) |
| Configurações › IA | "Aceitar a versão atual" só em `nao_ativada`/`aditivo_desatualizado` (`ia-secao.tsx:41-46`) | Ramo novo com a função liberada (T2) |
| Portal | `/p/perfil/ia` redireciona `vigente` (`perfil/ia/page.tsx:26`); `blocoNaTela` sem "ler e decidir" para `vigente` | `faltamUsos` (T2) |
| Guia | `conteudo.ts:210-213`: Plano 11, 14B-2 e D20 do 10A sem subir a versão para item de IA | Item em "Perguntas comuns", versão 1 (T11) |
| Avaliação da IA | `scripts/ia-avaliar.ts` escolhe a tarefa por `IA_AVALIACAO_TAREFA` (não por `--tipo`); `scripts/ia-laudos-ficticios.ts` gera os laudos | `IA_AVALIACAO_TAREFA=bioimpedancia`; `scripts/ia-relatorios-bia.ts` no molde (T10); spec corrigida |
| Textos reaproveitados | `MSG_ANTROPO.arquivos.{escolhaArquivo,muitosEnvios,falhaNoEnvio}`, `MSG_COTA_ESGOTADA`, `MSG_IA.{semAutorizacao,naoLiberada,retirouAutorizacao}`, `MSG_AUTORIZACAO.{versaoAntiga,destinoTrocado}` existem | Reaproveitados (T8) |
| Bloco de IP | `10.9.21.x` é do Plano 21; `10.9.212.x` sem uso em nenhum worktree | LB-D35 |
| Revisão de normas | `revisao-spec-normas.md` e `parecer-normas.md` em `.superpowers/sdd/2026-11-24-plano21b/` desde 24/11/2026 (0 Critical, 7 Important, 8 Minor); `textos-legais.ts:377`/`:386` ("(a) a (d)" nos itens 2 e 7), `conferencia.ts:120-124` (`autorizacaoDaTarefa`), `exportacao-job.ts:624-627` (envio aguardando revisão no ZIP), `csp.ts:20` (`img-src … blob:`), `campos-enviados.ts` (`Exclude<UsoIA, 'leitura_laudos'>`) | Spec 0.3, §17.3; portão I-10 **cumprido**; T2, T3, T7, T8, T9 e T10 ajustadas |
| Guarda da RN-351 | `avaliacao-guardas.test.ts:21-27` (nada alcançável de `src/modules/ia` é `avaliacao-arquivos.ts`) e `:38-43` (`anthropometry_files`/`anthropometryFiles` fora de `src/modules/ia/**`); conversão e semáforo em `avaliacao-arquivos.ts:101-119` | `apagarLaudosSemDono` em `avaliacao-arquivos.ts` (T3, I-1); conversão na rota de importação (T6, I-2) |
| Tipos e usos de tarefa | `TIPOS_TAREFA` (`constantes.ts:20`), `USO_DA_TAREFA: Record<TipoTarefa, UsoIA>` (`:53`), lido em `leitura-job.ts:114` e `:289`; CHECK `ia_tarefas_tipo_valido` literal em `src/db/schema/ia.ts:59` | Os três juntos na T2; o CHECK na T1 (I-3) |
| Situação do polling | `estadoDaTarefa` devolve só `status` e `erro` (`tarefas.ts:209-213`); a rota `GET /api/painel/ia/tarefas/[id]` devolve o objeto inteiro | `comRelatorio` só no tipo novo (T6, I-6) |
| Interruptor de teste | `emProducao` e o molde `SESSAO_TESTE_MS` já na base (`src/env.ts:145`, `:219`); o `E2E_AGORA` (SUS-119) ainda fora da `main` | `E2E_LIBERAR_BIA` no molde da `SESSAO_TESTE_MS`, sem depender do SUS-119 (T8, LB-D39) |
| `registrarAntropometria` | `(ctx, tenant: { fuso }, patientId, input, deps)` → `{ id, aviso, avisos }` (`antropometria.ts:555-561`); `assertNutri` (`:599`) | Assinatura corrigida na T7, com `importacao.desfecho` (m15) |

---

## Coordenação

Conferido com `git worktree list` e `git diff --name-only origin/main...<branch>` em 24/11/2026.

| Onde | Quem | Conflito | Como resolver |
|---|---|---|---|
| Todo o código da avaliação (`antropometria*.ts`, `avaliacao-arquivos.ts`, formulário, `rls_avaliacao_fisica`, `avaliacao-*.test.ts`, `e2e/avaliacao-fisica.spec.ts`) | Plano 21 (`plano-21-avaliacao-fisica`, base) | É a base do 21B | Só começar depois do merge do PR 2 do 21; funções SQL copiadas da versão em vigor; aviso à sessão do 21 sobre o cenário da US-333 |
| `drizzle/` | 21 (PR 1 e PR 3), 25 (PR 2/3), 26, 27, 28, 29 | Fila de migrations | Um PR com migration por vez; o 21B só tem migration no PR 1; §5 antes de abrir e de novo se outro entrar antes; nada reservado |
| `src/db/schema/platform.ts`, `armazenamento.ts`, `stored_files_tipo_valido`, `paciente_arquivos` | 28 (`plano-28-pr2-site-opinioes`), 29 (`plano-29-c`, `plano-29-pr1`): tipos novos; migrations que recriam o CHECK | Lista de tipos | Lista da `main` + `avaliacao_laudo`; se alguém recriar `paciente_arquivos`, juntar as listas (a última vence) |
| `src/app/p/(portal)/perfil/page.tsx` | 28 (e 23, se ainda não entrou) | `blocoNaTela` | O 21B só mexe no estado `faltamUsos`; juntar no rebase |
| `src/modules/pacientes/{lgpd,exportacao-job}.ts`, `audit.ts`, `test/isolamento.test.ts`, `CLAUDE.md` | 22 (já na `main`), 25, 26, 27 | Passos e listas | Só acrescentar, linha própria; frase do 21B no fim das regras 2, 8 e 9 |
| `src/modules/ia/**` (núcleo) | Ninguém | — | Livre em 24/11/2026 (spec §13) |
| `src/modules/ajuda/conteudo.ts`, `e2e/painel.ts`, `scripts/e2e-seed.ts`, `e2e/acessibilidade-painel.spec.ts` | 25, 26, 27, 28, 29 | Guias, preparo, rotas | Só acrescentar; bloco de IP `10.9.212.x` |
| `src/modules/plataforma/dpa.ts` | 20 (DPA 1.1) | Aceite do aditivo | O 21B reaproveita o fluxo sem mudar o DPA |
| Termo do paciente 1.1 (pacote da onda 2) | Orquestradora | Envio ao advogado | Autorização 1.2 e aditivo 1.3 vão ao advogado no mesmo envio, com aceites separados (LB-D24) |
| Numeração | 21 (330–369) … 29 (600–639) | — | 21B no bloco 640–679 (LB-D23) |

**Ordem de merge proposta (a orquestradora decide):** … → 21 PR 1 → 21 PR 2 → **21B PR 1** (na fila de migrations da onda 3, pela prontidão) → 21B PR 2 → 21B PR 3 → (decisão do dono e avaliação aprovada) → 21B PR 4. O 21 PR 3 (gasto) pode entrar antes ou depois do 21B: não há arquivo em comum além de `antropometria-constantes.ts` (só acrescentar).

---

## Decisões

### Decisões da spec que este plano usa

LB-D1 a LB-D33 e LB-D43 a LB-D47 (spec §14.1, 0.3), todas. As que mudam a forma das tarefas: LB-D43 (valor da IA nunca sem a marca, RN-670: T7, T8), LB-D44 (prévia: T8, T9), LB-D45 (relatório pendente na cópia do titular: T3), LB-D46 (textos 1.2/1.3 corrigidos: T2), LB-D1 e LB-D27 (a tarefa como dona, "um dono só" no banco: T1, T3, T7), LB-D25 e LB-D26 (textos dormentes e aceite em Configurações: T2, T12), LB-D28 (painel no formulário, relatório ao lado, CSP intacta: T8), LB-D29 (origem que sai sozinha: T1, T7), LB-D30 (encerramento e ordem de travas: T3, T6, T7), LB-D31 (guia sem subir a versão: T11), LB-D32 (arquivo não reconhecido: T7, T8), LB-D33 ("Ler de novo", confirmação: T6, T8), LB-D15 e LB-D16 (avaliação e modelo: T10, T12).

### Decisões novas deste plano (vão para a spec na T11)

| ID | Decisão | Porquê |
|---|---|---|
| LB-D34 | **O código do 21B roda numa das sessões `a`, `b` ou `c`, atribuída pela orquestradora; o worktree `../nutridebby-21b` (só documento) é removido antes, com OK do dono** | O `sessao-paralela.sh` só conhece as três; o mesmo branch não pode estar em dois worktrees (molde da AF-D59) — decisão da orquestradora, a confirmar com o dono |
| LB-D35 | **Bloco de IP do E2E do 21B: `10.9.212.x`** | `10.9.21.x` é do Plano 21; o octeto 212 ("21", segunda parte) está livre em todos os worktrees em 24/11/2026 — decisão da orquestradora, a confirmar com o dono |
| LB-D36 | **4 PRs: fundação (com a única migration e os textos dormentes), leitura, avaliação e ajuda, liga (uma linha)** | Uma migration só, na frente da fila; as proteções de dono e de anonimização entram antes do primeiro relatório pendente (volta atrás segura); a liberação fica num PR que só depende da avaliação e da decisão do dono, sem código novo — decisão da orquestradora, a confirmar com o dono |
| LB-D37 | **Todas as migrations no PR 1** (inclusive o CHECK `ia_autorizacoes_usos`, que a 0.1 punha no PR dos textos) | Duas migrations geradas em PRs diferentes dobrariam o §5 e a espera na fila (Minor 5 da revisão rls) — decisão da orquestradora, a confirmar com o dono |
| LB-D38 | **A avaliação usa `IA_AVALIACAO_TAREFA=bioimpedancia pnpm ia:avaliar` e o gerador `pnpm ia:relatorios-bia`, no molde dos laudos** | É como o script de hoje escolhe a tarefa (`scripts/ia-avaliar.ts:38`); nenhuma flag nova — decisão da orquestradora, a confirmar com o dono |
| LB-D39 | **Revista na revisão do plano (I-7). Só o servidor lê a liberação, por `leituraBiaLiberada()`** (`src/modules/ia/bioimpedancia/liberacao.ts`, lida na hora da chamada); o formulário `'use client'` recebe o resultado por props, e nenhum arquivo `'use client'` importa `LEITURA_BIOIMPEDANCIA` (guarda). **No Vitest, o helper `test/liberar-bia.ts` (muda a constante em memória e restaura); no E2E e na conferência visual, `E2E_LIBERAR_BIA=1`**, aceita só fora de produção (`emProducao` do `src/env.ts`: `NODE_ENV=production` fora de localhost; molde da `SESSAO_TESTE_MS`, já na base, sem esperar o SUS-119), com teste em `src/env.test.ts`, levada ao `/security-review` do PR 2 e do PR 4. A constante nunca muda no código antes do PR 4 | O helper em memória não alcança o `pnpm build` do E2E nem o `next dev`; se o formulário lesse a constante, o valor iria fixo no bundle. Um interruptor que liga a oferta de textos legais é peça de segurança e de LGPD: precisa de recusa em produção testada, não de decisão no meio da tarefa — decisão da orquestradora, a confirmar com o dono |
| LB-D40 | **O PR 4 (uma linha, `liberada: true`) passa por `/security-review` do diff com o contexto do PR 2, sem revisão por agente nem `/code-review high`** | O PR liga um fluxo de consentimento em produção, mas não tem código novo: o `/security-review` cobre o que a linha liga; a revisão por agente e o `/code-review` não teriam o que ler. É desvio do fluxo do `CLAUDE.md` ("Revisão a cada entrega"), por isso vai ao dono (m9) — decisão da orquestradora, a confirmar com o dono |
| LB-D41 | **Na RN-668 sem `anexar_relatorio`, o "Salvar" não toca a tarefa (fica `falhou` com o ponteiro) e o próprio serviço (`registrarAntropometria`) chama `removerRelatorio` depois do commit; a action só escolhe a mensagem pelo desfecho** | O `encerrarImportacao` anula sempre o ponteiro: chamado nesse caso, deixaria o arquivo sem dono, fora do alcance da remoção, só para a rede apagar em até 7 dias, contando na cota (I-4). No serviço, o caminho é testável sem a action (m14) — decisão da orquestradora, a confirmar com o dono |
| LB-D42 | **A situação do polling (`estadoDaTarefa`, `GET /api/painel/ia/tarefas/[id]`) devolve também `comRelatorio: boolean`, só no tipo `leitura_bioimpedancia`, sem `auditRead`** | Sem ele, uma tarefa removida ou salva noutra aba apareceria como "Sugestão descartada… Ler de novo com IA" para um relatório que já não existe (I-6). É um booleano sem conteúdo; a RN-659 continua valendo — decisão da orquestradora, a confirmar com o dono |

### Para o dono (lista final, 24/11/2026, igual à spec §14.3)

1. **Autorização do paciente: opção A, B ou C?** ✅ **Decidido pelo dono em 24/11/2026: opção B.** Recomendada a **B** (uso novo na 1.2; a 1.1 continua valendo para exames, resumo e rascunho; desvio da RN-109).
2. **Publicar a autorização 1.2 e o aditivo 1.3 sem o advogado ou esperar o E-09?** ✅ **Decidido pelo dono em 24/11/2026: publicar sem esperar; os itens E-09-21B-1 a 9 vão ao advogado no mesmo envio.** Recomendado seguir a A-D27 (publicar e mandar ao advogado no mesmo envio; versão nova se ele pedir). Só é preciso decidir antes do PR 4: os textos entram dormentes no PR 1 (LB-D25).
3. **Recorte do relatório na tela:** recomendado backlog (enquadramento, 2 páginas, aviso e prévia; esperar o E-09-21B-4).
4. **Envio ao advogado:** recomendado mandar os itens E-09-21B-1 a 9 e o aviso de envio da tela junto com o pacote do termo 1.1, com aceites separados (LB-D24).
5. **NGS1.08.09:** o trecho do Manual S-RES v5.2, se o dono tiver; recomendado seguir com o procedimento proposto até lá.
6. **PR 4 só com `/security-review`** (LB-D40): recomendado aceitar o desvio para o PR de uma linha.
7. **Confirmar as decisões novas LB-D25 a LB-D47** (recomendado confirmar todas), em especial LB-D25 (textos dormentes), LB-D32 (arquivo não reconhecido), LB-D39 (`E2E_LIBERAR_BIA`), LB-D43 ("Salvar" recusado e campos da IA limpos quando a sugestão ou a autorização não vale mais), LB-D45 (pendente na cópia do titular) e LB-D47 (sem resposta do CRN até 08/01/2027, nota de origem no PDF do prontuário a partir de 23/01/2027).
8. **OKs operacionais** quando chegar a hora: remover o worktree `../nutridebby-21b`, recriar o banco da sessão, rodar a avaliação com o provedor real (custo) e cada merge.

---

## Revisão do plano (24/11/2026)

Insumo: `.superpowers/sdd/2026-11-24-plano21b/revisao-plano.md` (revisão do plano contra a spec 0.2 e o código do worktree, HEAD `b8d2207b`): **0 Critical, 10 Important, 17 Minor**. Cada Important foi conferido no código antes de ser aceito. **Os 10 foram aceitos**; nenhum foi rejeitado. Onde o achado também tocava a spec, ela foi emendada (spec §17.4, sem mudar de versão: a 0.3 fica para a revisão de normas).

### Important (aceitos e onde entraram)

| Achado | Conferido no código | Onde entrou |
|---|---|---|
| I-1 — `apagarLaudosSemDono` em `src/modules/ia/**` quebra a guarda RN-661 | `avaliacao-guardas.test.ts:38-43` recusa `anthropometry_files`/`anthropometryFiles` em `src/modules/ia/**`; `apagarArquivosDosAnonimizados` (`avaliacao-arquivos.ts:65`) já faz o JOIN | T3 (Files, Interfaces, testes da rede em `avaliacao-arquivos.test.ts`); "Estrutura de arquivos"; Global Constraints; spec §4.3, RN-661, RN-667 |
| I-2 — conversão e semáforo dentro de `importarRelatorio` quebram a guarda de grafo | Conversão e `conversoesDaAvaliacao` em `avaliacao-arquivos.ts:101-119`; a guarda de grafo (`:21-27`) proíbe esse arquivo a partir de `src/modules/ia`; a rota de arquivos converte na rota (`…/arquivos/route.ts:42`) | T6 (a rota converte na vaga do semáforo; `importarRelatorio` recebe o conteúdo convertido; guarda verde com `pedido.ts`); spec §4.2, §4.3 |
| I-3 — `TIPOS_TAREFA` e `USO_DA_TAREFA` sem tarefa; RN-655 sem teste | `constantes.ts:20` e `:53` (`Record<TipoTarefa, UsoIA>`), lido em `leitura-job.ts:114` e `:289`; CHECK literal em `schema/ia.ts:59` | T2 (os três juntos, com teste que percorre); T3 (`cancelamentos-bia.test.ts`: retirada, `desativarIa`, `semAutorizacao`, ponteiro fica, varredura solta) |
| I-4 — RN-668 sem o passo que mantém o ponteiro | `encerrarImportacao` anula sempre o `laudo_path` (T3); a RN-650 manda chamá-lo no "Salvar" | T7 (sem `encerrarImportacao` nem anexo; remoção no serviço depois do commit; testes a e b); LB-D41; spec RN-650, RN-668, §9.5 |
| I-5 — `lerDeNovo` sem as pré-condições da RN-642 | A RN-653 já manda "com as pré-condições da RN-642 (menos a 7)"; o texto da T6 não | T6 (duas etapas reaproveitadas; testes de cada pré-condição, motivo não permitido, `novaCota`) |
| I-6 — o painel não sabe quando o ponteiro está solto | `estadoDaTarefa` devolve só `status` e `erro` (`tarefas.ts:209-213`) | T6 (`comRelatorio` só no tipo novo, sem `auditRead`); T8 (status final sem ponteiro → `relatorioIndisponivelPainel`); LB-D42; spec §4.2, RN-659 |
| I-7 — como ligar a função no E2E e na conferência visual | O helper muda a constante só em memória; o `E2E_AGORA` está no `fix/sus-119-relogio-e2e`, fora da `main`; `emProducao` e o molde `SESSAO_TESTE_MS` já estão na base (`src/env.ts:145`, `:219`) | Global Constraints ("Só o servidor lê a liberação"); T1 (comentário da constante); T2 (`liberacao.ts`); T8 (`E2E_LIBERAR_BIA`, `src/env.test.ts`, guarda de `'use client'`); T9 (duas rodadas); T12; LB-D39 revista; spec RN-663, §4.3 |
| I-8 — a T3 (PR 1) testa o portão da T5 (PR 2) | O portão do relatório e o roteador nascem na T5; no PR 1 a tarefa nova cairia no job do exame (`leitura-job.ts:94-119`) | Asserção tirada da T3 e posta no `job.test.ts` da T5; na T3, o teste de volta atrás (m12) |
| I-9 — RN-665 e parte da US-641 sem teste; três textos fora da §6.2 | — (cobertura e texto) | T8 (caixas Equipamento/Peso/Data, `nadaMarcado`, `massaAcimaDoPeso`, `aria-describedby`); chaves `preenchidoPelaIa`, `abrirConfiguracoesIa` (T8) e `MSG_IA.lerAditivo13` (T2); spec §6.2 |
| I-10 — a revisão de normas da spec não é portão do PR 1 | `revisao-spec-normas.md` ausente do diretório na época | "Ordem de entrega" (portão); **cumprido em 24/11/2026**: spec 0.3 (§17.3) e as tarefas ajustadas |

### Rejeitados

Nenhum. Uma escolha entre as saídas propostas: no I-2, a conversão fica **na rota** (e não extraída para `src/lib/`), porque a rota de arquivos da avaliação já faz assim e o semáforo continua num lugar só; no I-4/m14, a remoção fica **no serviço** (e não na action), por ser mais testável (LB-D41); no m9, o PR 4 ganha o `/security-review` e o desvio restante vai ao dono (LB-D40).

### Minor (destino)

| Achado | Destino |
|---|---|
| m1 — "Os textos de hoje não mudam" contradiz as chaves novas | Absorvido (Global Constraints: "as chaves existentes não mudam; só se acrescentam") |
| m2 — testes de tipo, tamanho, espaço e nome original (US-640, RN-643) | Absorvido (T6, Step 1) |
| m3 — sessão de paciente recebe erro, não vazio | Absorvido (T6 e T7, molde do `assertNutri`) |
| m4 — `precos.test.ts` com o teto de 2 páginas | Absorvido (T5) |
| m5 — o PDF do prontuário não imprime a marca "IA" | Absorvido (T7, `prontuario-pdf.test.ts`) |
| m6 — e-mail de confirmação (`src/email/templates.tsx`) fora dos Files | Absorvido (T2; e `DESCRICAO_DO_USO` corrigido para `textos-legais.ts`, onde mora) |
| m7 — `dataDir` do worker na varredura | Absorvido (T3) |
| m8 — só o `revisor-rls` revisa a T7 | Absorvido (T7: + `normas-cfn-lgpd` e `revisor-interface` no detalhe e nas versões) |
| m9 — PR 4 sem revisão | Absorvido em parte (T12 Step 3a, `/security-review`); o resto é a LB-D40 e vai ao dono |
| m10 — seed do E2E muda o que outros E2E esperam | Absorvido (T9: consultório e paciente próprios do 21B; rodada ligada com os outros specs) |
| m11 — RNF-641 sem medida; RNF-646 sem teste | Absorvido (T9 mede na rodada ligada; T8 confere o `dynamic`) |
| m12 — o que a imagem do PR 1 faz com uma tarefa do tipo novo | Absorvido (T3, `leitura-job.test.ts`) |
| m13 — terceiro "miolo comum" em `tarefas.ts` | Absorvido (T6: conferir `criarTarefaDoAssistente` antes; registrar no commit) |
| m14 — action × serviço na RN-668 | Absorvido (LB-D41; spec RN-668 alinhada) |
| m15 — assinatura de `registrarAntropometria`; desfecho; colunas novas na edição | Absorvido (T7: assinatura de hoje + `importacao.desfecho`; `ValoresClinicos`/`dadosDaLinha`; `actions.test.ts`) |
| m16 — leitura da constante na hora da chamada | Absorvido (T1, comentário; T2, `test/liberar-bia.test.ts`; LB-D39) |
| m17 — bloco `10.9.212.x` confunde com `10.9.21` | Absorvido (T9, nota no cabeçalho do spec E2E) |
