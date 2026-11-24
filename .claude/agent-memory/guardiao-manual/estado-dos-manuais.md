---
name: estado-dos-manuais
description: Data e commit da última atualização de cada manual (técnico, usuário, guiado) e o que ficou pendente; último = Plano 29 PR 1 (tarefas e notas) em 24/11/2026
metadata:
  type: project
---

**Último: Plano 29, PR 1 (banco do plano + Tarefas e Notas), 24/11/2026.** Worktree `nutridebby-c`, branch `plano-29-c`,
conferido em `b9d8caf` (T1–T5b + Minors da revisão da T5b; base `main` `96d6f94` + spec/plano `07012d3`; diff do PR = `git diff 07012d3..<head>`). Commit
`docs(manual): Plano 29 PR 1 — tarefas, notas e banco (P29-05b)` (só `docs/manual-tecnico` + esta memória). Modo "só
acrescentar" (pedido da orquestradora: arquivos disputados): seções novas no FIM de cada capítulo — §2.12 (cap. 2, div.
#15–#19), §5.11 (cap. 5, div. #28–#39), §7.14 (cap. 7, div. #12–#13), seção final do README (div. #161–#179) — e só duas
linhas acrescentadas no cap. 1 (fim da tabela §1.6 e da cronologia §1.10). Nada editado no meio.

Pendências deixadas para o fechamento seguinte (PR 2 do Plano 29 ou o rebase do PR 1):
- Migrations com nome provisório `0132_tarefas_google_formularios` / `0133_rls_tarefas_google_formularios` (a `main` já
  usa 0132/0133 do #70): depois do §5, find/replace dos dois nomes em `docs/manual-tecnico/`.
- Divergências #161+ colidem com 22 PR 4, 23, 25, 26, 27 (todos começam em 161): renumerar quem entrar depois.
- 86 citações `arq:N` antigas envelhecidas (39 de `lgpd.ts`, 13 de `exportacao-job.ts`, 11 de `conteudo.ts`, 9 de
  `rls-guard.ts`, `ficha/tipos.ts`, `cabecalho.test.ts`, `audit.ts`, `navegacao.ts`): não corrigidas (só acrescentar);
  refazer depois do rebase, pelas funções.
- E2E e carga do PR 1 não rodados em `b9d8caf`. No meio da minha tarefa a orquestradora comitou `b9d8caf` (e-mail da
  exclusão atendida sem "só para consulta da nutricionista"; guia `inicio-paciente` com "três primeiros"); já refletido.
- `CLAUDE.md` regra 1 sem a frase das tarefas no contexto `worker` (titular.ts, lgpd.ts, e2e-seed, carga) — listado ao
  orquestrador.

Antes (resumo): Plano 22 PR 2 em 23/11 (`e15c4d6`, renumerado em `4b2d5c9`); Plano 20 PR 2 em 17/11 (`f6cd00a`); Plano 18
PR 1 e PR 2 em 17/11; Plano 17 em 17/11; Plano 15 em 15/10. Propostas do manual do usuário: Planos 11–20 em
`.superpowers/sdd/`; aplicação no Docs nunca confirmada. Plano 23 (Agenda 2) está na `main` sem seção no manual técnico.

Manual guiado (24/11, branch do 29): `tarefas` v1 (novo, antes de `configuracoes`), `boas-vindas` v5, `inicio-paciente`
v3; 22 guias. Antes: `financeiro` v1, `agenda` v2, `configuracoes` v9 (Plano 22), `prontuario` v3.

**Why:** o fechamento de cada plano parte do estado anterior; saber a base evita reconferir tudo.
**How to apply:** comece pelo diff desde o meu último commit e pelas pendências acima. Ver [[onde-os-manuais-envelhecem]].
