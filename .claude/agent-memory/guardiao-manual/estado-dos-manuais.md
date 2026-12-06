---
name: estado-dos-manuais
description: Data e commit da última atualização de cada manual (técnico, usuário, guiado) e o que ficou pendente; último = Plano 29 PR 2 (formulários) em 24/11/2026, branch plano-29-c, commit 038560c2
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
**Último: fechamento do Plano 23 (T12), 24/11/2026.** Branch `plano-23-agenda-2` (worktree `nutridebby-c`), rebaseado sobre
a `main` `96d6f94`; código conferido em `0ba8869e` + guias da T12 (`34a2b871`) + docs da T12 (`abf0b558`, outro agente).
Commit do manual: `docs(manual): fechamento do Plano 23 — PR 4, decisões AG-D79 a AG-D82 e numeração (P23-12)`.
Seções novas **no fim**: §5.13 (5.13.1–5.13.8; cap. 5 #63–#67), §6.13, §12.14. README: divergências do Plano 23
renumeradas **#161–#206** (a `main` tem #154–#160 do Plano 22) + seção "PR 4 e fechamento" #207–#211; #175/#198/#199
resolvidas (AG-D82/D80/D81; eram #168/#191/#192); "Plano 22, PR 2: #145" da `main` corrigido para #157. Glossário com 7
termos da Agenda 2; linha "Conferido contra (Plano 23)". Cap. 2: §2.5 (75 tabelas, 59 sob RLS), §2.5.1 e §2.7 com
`locais_atendimento`/`aniversario_autorizacoes`. Cap. 1: cronologia (22 mesclado #58/#69; 23 PRs 2–4 no branch).
~190 citações `arquivo:linha` refeitas (remapeador por blame + símbolo; listas de `rls-guard.ts` e `isolamento.test.ts`
e cap. 12 pelo símbolo — estavam velhas já na `main`).

**Pendente para o merge:** o plano e a spec citam "manual técnico #191/#192/#168" nas AG-D80/81/82 (agora #198/#199/#175).
Se o PR for rebaseado de novo, conferir colisão de números no README (`git show origin/main:docs/manual-tecnico/README.md
| grep "^| [0-9]* |"`).

Manual do usuário: sem acesso ao Docs; propostas da T11 e AG-D79–D82 entregues no relatório. Manual guiado: T12 subiu
pacientes v3, prontuario v5, agenda v3, horarios v2, configuracoes v10, financeiro v2, portal v4; imprimir em SEM_AJUDA.

Histórico: 23 PR 3 em 24/11 (`d4d522c`→`5adb5579` no rebase); 23 PR 2 em 23/11 (`669f7490`→`a2c8bb26`); 20 PR 2 em 17/11
(`f6cd00a`); 18 PR 1 em 17/11 (`d2d69be`); 17 em 17/11 (`59cbf0c`); 15 em 15/10 (`4f8fade`).

**Revisão final do PR 1 do Plano 27 (23/11/2026, worktree `nutridebby-27`, base `8e91ecb`, HEAD `0c51a1e`):** o PR 1 (só banco)
não mexeu no manual; entreguei como achado Important a lista do que entra (cap. 02 §2.5.13 nova, matriz, §2.7, §2.8.2,
§2.10; cap. 04 anamnese `staff_only`/`finalidade`; cap. 07 §7.4.2 com linhas novas; cap. 01 cronologia; README com o prefixo
QP-Dn e divergências a partir de #154). Achei a cronologia do cap. 01 sem os merges #56 (Plano 18 PR 2, `07756c4`) e #55
(Plano 20 PR 2, `67dfad4`) e o cabeçalho do cap. 02 ainda em `0000`–`0125`: corrigir no próximo fechamento.

**Revisão final do PR 2 do Plano 27 (24/11/2026, worktree `nutridebby-27`, base `6d5c8d0`, HEAD `b69ce35`):** o manual
técnico do PR 2 (commit `b69ce35`, §4.2.12 e §5.5.15 novas, divergências README #158–#163, cap. 4 #20–#25) confere com o
código (~45 linhas checadas). Apontei: runbook §2 manda procurar `Tipo de e-mail desconhecido` no log, que nunca aparece
(`semDetalhe`); volta atrás sem "não editar modelo de questionário na imagem antiga" nem exportação sem questionários;
linhas de `worker/index.ts` (caps. 1, 4, 6, 7, 8, 9) só deslocadas, ainda erradas; cap. 12 "financeiro a última chave";
"Seis fluxos"/"sete arquivos" semConta (caps. 2 e 9). Manual do usuário do questionário ficou para a T10 (PR 4 depende do 19).
**Último: Plano 29, PR 2 (formulários para imprimir), 24/11/2026.** Branch `plano-29-c` (worktree temporário
`…/scratchpad/pr2-29`, HEAD destacado), código conferido em `8d370e9b`; commit do manual `038560c2`
(`docs(manual): Plano 29 PR 2 — formulários para imprimir (P29-07)`). Modo "só acrescentar": §5.12, §6.12, §7.15 no fim
dos capítulos; README "## Plano 29, PR 2" com divergências **#180–#192**; caps. 1 (linha `formularios` no §1.6, linha 29
do §1.10) e 2 (§2.12 intro, `stored_files`, §2.12.6) ajustados só nas frases do próprio Plano 29. PR 1 do mesmo plano em
`66be8ab` (§2.12, §5.11, §7.14, README #161–#179).

**Pendente para a T12 do Plano 29 (fechamento):** citações deslocadas no texto comum — `src/worker/index.ts:N` (N ≥ 60 da
base: +1; N ≥ 330: +15), `armazenamento.ts:N` (N ≥ 19: +2), `conteudo.ts:N` (N ≥ 361) nos caps. 1, 4, 6, 7, 8, 9, 10 e
README; "33 filas" (§6.2.3, README linhas "Tabela única das 33 filas" e "Filas do worker (33)") → 35 e as duas linhas na
tabela do §6.2.3; cap. 4 §4.1.3 diz que `substitui` é só da foto do diário. Numeração (§5.11/§5.12, §6.12, §7.14/§7.15,
#161+) colide com Planos 23 e 26 (já na `main` #73): renumerar no rebase.

Manual do usuário: proposta do PR 2 em `.superpowers/sdd/2026-11-24-nutridebby-29/manual-usuario-pr2.md` no worktree pr2-29
(a pasta **não** é ignorada pelo git ali: fica como `??`; nunca `git add -A`). Aplicar só depois do merge. Textos do PDF
e a guarda do papel provisórios (Debby; advogado E-09 item 28; CRN-4).
Manual guiado: PR 2 subiu `modelos` v3, `configuracoes` v10, guia novo `formularios` v1 (23 guias).

Histórico: 23 fechamento em 24/11 (branch `plano-23-agenda-2`; README #161–#211; pendência: plano/spec citam #191/#192/#168
nas AG-D80/81/82, agora #198/#199/#175); 23 PR 3 e PR 2; 20 PR 2 (`f6cd00a`); 18 PR 1 (`d2d69be`); 17 (`59cbf0c`);
15 (`4f8fade`).
**Último: Plano 19, PR do código (plano alimentar 2), 17/11/2026.** Branch `plano-19-plano-alimentar-2` (worktree
`nutridebby-b`), base `6c3ee8f` (main com 17, 18 PR 1 #52 e 20 PR 1 #53), conferido em `a7978a6`; meu commit `f7aeae8`
(`docs/manual-tecnico`, specs MVP v1.15 + nota IA RN-116/121/126, backlog P19-xx/PD-20..28, índice). §4.3.5–§4.3.8,
§4.4.6–§4.4.10, §2.5.12, §5.5.15, §6.8.1 "Voltar atrás depois do Plano 19", §10.14.3 (R-239, `conversa-2026-11-17`);
divergências README #138–#149, cap. 4 #17–#24, cap. 5 #28–#30. Propostas do manual do usuário + Central de Ajuda em
`.superpowers/sdd/2026-11-16-nutridebby-19-plano-alimentar-2/propostas-manual-usuario-e-ajuda.md` (publicar só depois do
merge; USDA só depois do PR do seed). Próximo fechamento (Tarefa 12, seed USDA): `git diff f7aeae8..<head>`; tirar #143,
#144 (cartão "Alimentos", `{ano}`), atualizar §4.3.3/§4.3.5/§2.10 com a contagem `usda` e o índice de `nome_original`.
- Plano 20 PR 1 (`fin_*`, migrations 0122–0123) sem descrição no manual (só contagem e STAFF_ONLY): é do fechamento do 20.
- §7.2 "Números atuais" (testes, arquivos) não atualizado: sem a suíte final do 19.
- `index.ts:N` sem prefixo nos caps. 1 e 6 já estavam velhos antes (memória do 17); refiz só os que o 19 tocou.
Fechamentos anteriores: Plano 18 PR 1 (17/11, `d9066f9`); Plano 17 (17/11, `59cbf0c`); Plano 15 (15/10, `4f8fade`);
Plano 11 (07/10, `e744a5e`). Propostas do manual do usuário dos Planos 11–16 entregues; aplicação nunca confirmada.
Manual guiado (17/11, código do 19): `plano-alimentar` v3, `alimentos` v2, `configuracoes` v9, `biblioteca-do-plano` v1
(19º guia), `portal-novidades` v4, `inicio-paciente` v1, `prontuario` v3. No PR do seed: `alimentos` e `configuracoes` +1.

**Why:** o fechamento de cada plano parte do estado anterior; saber a base evita reconferir tudo.
**How to apply:** comece pelo diff desde o meu último commit e pelas pendências acima. Ver [[onde-os-manuais-envelhecem]].

## Plano 27 (worktree nutridebby-27), 24/11/2026
- Último fechamento: PR 3 do Plano 27 (metas) em `0035a3a` (branch `plano-27-metas`, conferido em `82254eb`): §4.2.13 e
  §5.5.16 novas, README #164–#172, cap. 04 divergências #26–#34, spec v0.5 (h2 no registro da meta), CLAUDE.md regras 1/2/8
  com "Plano 27 (PR 3)". 38 specs E2E; 22 guias; 34 filas (PR 3 sem fila). Pendente: manual do usuário das metas (T10),
  guia `plano-alimentar` sem passo da seção Metas (T10), carga não medida.
- Revisão final do PR 3 (24/11/2026, só leitura): apontei colisão com a `origin/main` (Plano 22: §4.2.12/13, §5.5.15,
  README #154–#160, cap. 4 #20–#30) a renumerar no rebase, 5 citações velhas e contagens do cap. 7.
- Antes: PR 2 em `3e1f6eb` (sobre `b69ce35`); PR 1 em `4158195`.
- Lições: as citações de `src/worker/index.ts` precisam ser conferidas linha a linha (somar deslocamento deixa as já
  erradas erradas); checagem de runbook "procurar no log" só com prova de que a frase chega ao log (falha de job vai ao
  Sentry e ao `output` do pg-boss, não ao log — `src/worker/sem-detalhe.ts`).
