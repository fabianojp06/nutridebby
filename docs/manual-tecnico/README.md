# Manual técnico do NutriDeby

Especificação técnica do produto como ele está no código. Explica o que existe, por que foi feito assim, como
funciona e como operar e estender sem quebrar o isolamento, a LGPD ou a produção.

| Item | Valor |
|---|---|
| Produto | SaaS multi-tenant de gestão de consultório de nutrição, com portal do paciente (PWA) e dado de saúde (LGPD) |
| Produção | `https://nutri.wsscloud.tech` (Easypanel, projeto `nutri`: `nutri_app`, `nutri_worker`, `nutri_db`) |
| Conferido contra | `main` em `62615b9` (PR #15, fechamento do Plano 08), em 05/10/2026; o cap. 8 contra `bbf2adf` (PR #18), na mesma data; o cap. 9 e as atualizações do Plano 10A contra `3991c7d` (PR #19), em 06/10/2026; o cap. 10 e as atualizações do Plano 11 contra `2efa27b` (PR #23, merge na `main`), em 07/10/2026; o cap. 11 e as atualizações do Plano 12 contra o branch `plano-12-exames-paciente` (Tarefas 1–14 integradas, antes do merge), em 07/10/2026; a §9.11 (parecer e retificação) e as atualizações do Plano 13 (inclusive a P09-07 no §4.1.1) contra o branch `plano-13-parecer` em `2d4b84c` (Tarefas 1–11 integradas, antes do merge), em 08/10/2026; as atualizações do Plano 16 (portal no layout G, §5.5.2 e §5.5.11–§5.5.14, §5.7.6, §5.8.4, a seção "Onde fica no portal" do cap. 11 e o `/admin` em abas da T17 nos caps. 1, 4, 6 e 8) contra o branch `plano-16-app-paciente` em `7b9f54e` (Tarefas 1–15 e 17 integradas, antes do merge; mergeado no PR #28, `3fe7452`, em 08/10/2026), em 08/10/2026; as atualizações do Plano 14A (autorização do paciente para IA e provedor na UE: §10.10–§10.11 e os caps. 1, 2 e 6) contra o branch `plano-14-ia-nutricionista` em `fa7f712` (Tarefas 1–11 integradas, antes do merge), em 09/10/2026; as atualizações do Plano 14B-1 (modelos sugeridos pela IA por área: §10.12 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-ia-nutri` (Tarefas 1–5 e o fechamento 5F, antes do merge; mergeado no PR #34, `95b2728`, em 13/10/2026), em 10/10/2026; as atualizações do Plano 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado: §10.13, as marcas "Plano 14B-2" do cap. 10 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-2-resumo-rascunho` em `1a92740` (Tarefas 6–12 integradas, antes do merge), em 14/10/2026; o CI no runner próprio da VPS (§7.7, §1.8, §1.9, §1.10 e os caps. 2, 6 e 8) contra o branch `runner-proprio` em `bbd7728` (antes do merge; mergeado no PR #33, `8a8d202`, em 13/10/2026), em 12/10/2026; as atualizações do Plano 15 (IA Nutri do paciente: §10.14, as marcas "Plano 15" do cap. 10 e os caps. 1, 2, 4, 5 e 6) contra o branch `plano-15-ia-nutri-paciente` em `4f8fade` (Tarefas 1–13 integradas, antes do merge; mergeado no PR #37, `528ae7b`, em 15/10/2026), em 15/10/2026; as atualizações do Plano 17 (lembretes de rotina por push: §5.3.9, §2.5.11 e os caps. 1, 2, 5, 6 e 7, com as linhas de `src/worker/index.ts`, `src/db/rls-guard.ts` e `test/isolamento.test.ts` refeitas) contra o branch `plano-17-lembretes-rotina` em `df641d3` (Tarefas 1–7 e o E2E integrados, antes do merge; base `5482450`; mergeado no PR #51, `667c952`, em 16/11/2026), em 17/11/2026; as atualizações do Plano 18, PR 1 (ficha do paciente: abas Início e Perfil, cabeçalho com a última avaliação e registro de seções — §4.2.10, §2.8.3, §5.8.1 e os caps. 1, 3, 5, 7, 9 e 10) contra o branch `plano-18-ficha-cadastro` em `d9066f9` (Tarefas 1–4, antes do merge; base `667c952`; mergeado no PR #52, `9eeacaf`), em 17/11/2026; as do Plano 18, PR 2 (cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD, nome social na IA, E2E e carga — §4.2.11, §2.5, §2.6, §2.8.3, §3.8, §5.8.1, §6.6, §6.8.1, §10.13.1, §10.14.3 e os caps. 1 e 7) contra o branch local `plano-18-pr2` em `3799409` (Tarefas 5–12b; base `6c3ee8f`, merge do PR #53), em 17/11/2026, com as citações `arquivo:linha` que o PR 2 e o PR 1 do Plano 20 deslocaram reconferidas sobre `e4dc52b` na revisão da P18-12c; as atualizações do Plano 19, PR do código (plano alimentar 2: §4.3.5–§4.3.8, §4.4.6–§4.4.10, §2.5.12, §5.5.15, §5.6.5, §5.8.1, §5.8.4, §6.8.1, §10.14.3, §10.14.13 e os caps. 1, 2, 5, 6, 7 e 10, com as linhas de `src/db/rls-guard.ts`, `src/worker/index.ts` e dos lembretes refeitas) contra o branch `plano-19-plano-alimentar-2` em `a7978a6` (Tarefas 1–10d e a parte de código da 11, antes do merge; base `6c3ee8f`, com o Plano 20, PR 1, e o Plano 18, PR 1, na `main`), em 17/11/2026, e integradas na `main` de 06/12/2026 com as migrations renumeradas de `0124`–`0133` para `0147`–`0156`; o cap. 12 e as atualizações do Plano 20 (Financeiro do consultório: §2.5.12, §2.6.8, §2.7, §2.8, §3.7, §3.12, §4.2.6, §4.2.8, §4.2.9, §5.1.8, §5.7.4, §5.8.1, §6.8.1, §7.4, §7.5, §10.8 e os caps. 1 e 7, com as linhas de `src/db/rls-guard.ts`, `test/isolamento.test.ts`, `src/modules/pacientes/lgpd.ts` e `src/modules/plataforma/dpa.ts` refeitas) contra o branch `plano-20-financeiro` em `7a0e919` (Tarefas 2–11 do PR 2 e a onda de correção da revisão final, antes do merge; rebaseado na `main` `6c3ee8f`, onde já está o PR 1, #53), em 17/11/2026, e rebaseado de novo na `main` `07756c4` (PR 2 do Plano 18, #56) na mesma data, com as citações `arquivo:linha` dos trechos em conflito reconferidas; as do Plano 27, PR 1 (só banco: §2.5.13 nova, §2.5, §2.6, §2.7, §2.8.2, §2.10, §2.11 e os caps. 1, 4 e 7, com as linhas de `src/db/rls-guard.ts`, `test/isolamento.test.ts` e `src/modules/plataforma/audit.ts` refeitas) contra o branch `plano-27-fundacao` em `965effb` (P27-01a a P27-01d e os endurecimentos da revisão final; base `8e91ecb`, sobre a `main` `b899399`), antes do merge, em 23/11/2026 |
| Escopo | Planos 01–08, 09 (itens P09-01 a P09-05 e, pelo Plano 13, a P09-07), 10A, 11, 12 (parte F3-04 e a sessão da equipe) 13 (parecer nutricional e retificação, F3-05), 16 (app do paciente no layout G, G-01 e G-02, com a T17 do `/admin`) 14A (autorização do paciente para IA e provedor AWS na UE), 14B-1 (modelos de plano e de anamnese sugeridos pela IA por área, sem dado de paciente) 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado, e textos de IA 1.1) 15 (IA Nutri do paciente, F3-02: conversa sobre o próprio plano com resposta montada pelo sistema, consentimento próprio 1.0 e aditivo 1.2) 17 (lembretes de rotina por push, configurados pela nutricionista por paciente) e 18 (PR 1 e PR 2: ficha do paciente — abas Início e Perfil, cabeçalho e registro de seções — e o cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD e nome social na IA) e 19, só o PR do código (plano alimentar 2; o seed da USDA é do PR seguinte) e 20 (Financeiro do consultório: PR 1 de fundação e PR 2; a seção da ficha, PR 3, ainda não existe) e 27 (PR 1, fundação: só banco — questionário pré-consulta, recordatório 24 h e metas), spec do MVP v1.13, spec de documentos assinados v0.6, spec da IA v0.4 (§5.10 com a nota do Plano 13) spec C v0.3 (parte F3-04) e spec G v0.1 (app do paciente) e spec da IA v0.5.1 (parte do 14A) e v0.6 (parte da 14B-1) e v0.7 (parte da 14B-2) e a spec dos lembretes de rotina (13/11/2026) e a da ficha e cadastro (v0.3, 17/11/2026) e a do plano alimentar 2 (v0.3, 17/11/2026) e a do Financeiro v0.2 (16/11/2026, com a §18) e a do questionário, recordatório e metas v0.3 (17/11/2026), migrations `0000`–`0128` (129 arquivos em `drizzle/`; as `0127`–`0128` são do Plano 27, §2.5.13, números de hoje que mudam quando o PR for regenerado sobre a `main`; a `0126` é do SUS-102, §2.6.8; as `0147`–`0156` são do Plano 19, §2.5.12 (no branch do PR eram as `0124`–`0133`); as `0124`–`0125` são do Plano 18, §2.5.4; as `0122`–`0123` são do Plano 20, §2.5.12 e [cap. 12](12-financeiro.md); as `0118`–`0121` são do Plano 17, §2.5.11; a `0106` é do Plano 16, §5.5.12 e §5.5.14; a `0110` é a migration de dados do prazo de guarda, JUR-01; o cap. 10 cobre `0098`–`0100`, do Plano 14A, `0107`–`0109`, do Plano 14B-1, `0111`–`0112`, do Plano 14B-2, `0113`–`0114` e, do Plano 15, `0115`–`0117`; o cap. 11, `0101`–`0102`, e o cap. 9, `0089`–`0093` e `0104`–`0105`; a `0103` é da sessão da equipe, Tarefa 14 do Plano 12) |
| Conferido contra | `main` em `62615b9` (PR #15, fechamento do Plano 08), em 05/10/2026; o cap. 8 contra `bbf2adf` (PR #18), na mesma data; o cap. 9 e as atualizações do Plano 10A contra `3991c7d` (PR #19), em 06/10/2026; o cap. 10 e as atualizações do Plano 11 contra `2efa27b` (PR #23, merge na `main`), em 07/10/2026; o cap. 11 e as atualizações do Plano 12 contra o branch `plano-12-exames-paciente` (Tarefas 1–14 integradas, antes do merge), em 07/10/2026; a §9.11 (parecer e retificação) e as atualizações do Plano 13 (inclusive a P09-07 no §4.1.1) contra o branch `plano-13-parecer` em `2d4b84c` (Tarefas 1–11 integradas, antes do merge), em 08/10/2026; as atualizações do Plano 16 (portal no layout G, §5.5.2 e §5.5.11–§5.5.14, §5.7.6, §5.8.4, a seção "Onde fica no portal" do cap. 11 e o `/admin` em abas da T17 nos caps. 1, 4, 6 e 8) contra o branch `plano-16-app-paciente` em `7b9f54e` (Tarefas 1–15 e 17 integradas, antes do merge; mergeado no PR #28, `3fe7452`, em 08/10/2026), em 08/10/2026; as atualizações do Plano 14A (autorização do paciente para IA e provedor na UE: §10.10–§10.11 e os caps. 1, 2 e 6) contra o branch `plano-14-ia-nutricionista` em `fa7f712` (Tarefas 1–11 integradas, antes do merge), em 09/10/2026; as atualizações do Plano 14B-1 (modelos sugeridos pela IA por área: §10.12 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-ia-nutri` (Tarefas 1–5 e o fechamento 5F, antes do merge; mergeado no PR #34, `95b2728`, em 13/10/2026), em 10/10/2026; as atualizações do Plano 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado: §10.13, as marcas "Plano 14B-2" do cap. 10 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-2-resumo-rascunho` em `1a92740` (Tarefas 6–12 integradas, antes do merge), em 14/10/2026; o CI no runner próprio da VPS (§7.7, §1.8, §1.9, §1.10 e os caps. 2, 6 e 8) contra o branch `runner-proprio` em `bbd7728` (antes do merge; mergeado no PR #33, `8a8d202`, em 13/10/2026), em 12/10/2026; as atualizações do Plano 15 (IA Nutri do paciente: §10.14, as marcas "Plano 15" do cap. 10 e os caps. 1, 2, 4, 5 e 6) contra o branch `plano-15-ia-nutri-paciente` em `4f8fade` (Tarefas 1–13 integradas, antes do merge; mergeado no PR #37, `528ae7b`, em 15/10/2026), em 15/10/2026; as atualizações do Plano 17 (lembretes de rotina por push: §5.3.9, §2.5.11 e os caps. 1, 2, 5, 6 e 7, com as linhas de `src/worker/index.ts`, `src/db/rls-guard.ts` e `test/isolamento.test.ts` refeitas) contra o branch `plano-17-lembretes-rotina` em `df641d3` (Tarefas 1–7 e o E2E integrados, antes do merge; base `5482450`; mergeado no PR #51, `667c952`, em 16/11/2026), em 17/11/2026; as atualizações do Plano 18, PR 1 (ficha do paciente: abas Início e Perfil, cabeçalho com a última avaliação e registro de seções — §4.2.10, §2.8.3, §5.8.1 e os caps. 1, 3, 5, 7, 9 e 10) contra o branch `plano-18-ficha-cadastro` em `d9066f9` (Tarefas 1–4, antes do merge; base `667c952`; mergeado no PR #52, `9eeacaf`), em 17/11/2026; as do Plano 18, PR 2 (cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD, nome social na IA, E2E e carga — §4.2.11, §2.5, §2.6, §2.8.3, §3.8, §5.8.1, §6.6, §6.8.1, §10.13.1, §10.14.3 e os caps. 1 e 7) contra o branch local `plano-18-pr2` em `3799409` (Tarefas 5–12b; base `6c3ee8f`, merge do PR #53), em 17/11/2026, com as citações `arquivo:linha` que o PR 2 e o PR 1 do Plano 20 deslocaram reconferidas sobre `e4dc52b` na revisão da P18-12c; o cap. 12 e as atualizações do Plano 20 (Financeiro do consultório: §2.5.12, §2.6.8, §2.7, §2.8, §3.7, §3.12, §4.2.6, §4.2.8, §4.2.9, §5.1.8, §5.7.4, §5.8.1, §6.8.1, §7.4, §7.5, §10.8 e os caps. 1 e 7, com as linhas de `src/db/rls-guard.ts`, `test/isolamento.test.ts`, `src/modules/pacientes/lgpd.ts` e `src/modules/plataforma/dpa.ts` refeitas) contra o branch `plano-20-financeiro` em `7a0e919` (Tarefas 2–11 do PR 2 e a onda de correção da revisão final, antes do merge; rebaseado na `main` `6c3ee8f`, onde já está o PR 1, #53), em 17/11/2026, e rebaseado de novo na `main` `07756c4` (PR 2 do Plano 18, #56) na mesma data, com as citações `arquivo:linha` dos trechos em conflito reconferidas |
| Escopo | Planos 01–08, 09 (itens P09-01 a P09-05 e, pelo Plano 13, a P09-07), 10A, 11, 12 (parte F3-04 e a sessão da equipe) 13 (parecer nutricional e retificação, F3-05), 16 (app do paciente no layout G, G-01 e G-02, com a T17 do `/admin`) 14A (autorização do paciente para IA e provedor AWS na UE), 14B-1 (modelos de plano e de anamnese sugeridos pela IA por área, sem dado de paciente) 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado, e textos de IA 1.1) 15 (IA Nutri do paciente, F3-02: conversa sobre o próprio plano com resposta montada pelo sistema, consentimento próprio 1.0 e aditivo 1.2) 17 (lembretes de rotina por push, configurados pela nutricionista por paciente) e 18 (PR 1 e PR 2: ficha do paciente — abas Início e Perfil, cabeçalho e registro de seções — e o cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD e nome social na IA) e 20 (Financeiro do consultório: PR 1 de fundação, PR 2 e, no branch `plano-20-ficha`, o PR 3 com a seção da ficha), spec do MVP v1.13, spec de documentos assinados v0.6, spec da IA v0.4 (§5.10 com a nota do Plano 13) spec C v0.3 (parte F3-04) e spec G v0.1 (app do paciente) e spec da IA v0.5.1 (parte do 14A) e v0.6 (parte da 14B-1) e v0.7 (parte da 14B-2) e a spec dos lembretes de rotina (13/11/2026) e a da ficha e cadastro (v0.3, 17/11/2026) e a do Financeiro v0.2 (16/11/2026, com a §18), migrations `0000`–`0133` (134 arquivos em `drizzle/` em 24/11/2026; as `0132`–`0133` são do Plano 25, §2.5.14, na `main` desde o #70; as `0130`–`0131`, do Plano 23 (agenda); a `0129`, do Plano 17 (TRI-17-20); as `0127`–`0128`, do Plano 22, §2.5.13; a `0126`, da SUS-102; as `0124`–`0125` são do Plano 18, §2.5.4; as `0122`–`0123` são do Plano 20, §2.5.12 e [cap. 12](12-financeiro.md); as `0118`–`0121` são do Plano 17, §2.5.11; a `0106` é do Plano 16, §5.5.12 e §5.5.14; a `0110` é a migration de dados do prazo de guarda, JUR-01; o cap. 10 cobre `0098`–`0100`, do Plano 14A, `0107`–`0109`, do Plano 14B-1, `0111`–`0112`, do Plano 14B-2, `0113`–`0114` e, do Plano 15, `0115`–`0117`; o cap. 11, `0101`–`0102`, e o cap. 9, `0089`–`0093` e `0104`–`0105`; a `0103` é da sessão da equipe, Tarefa 14 do Plano 12). Depois: Plano 22, PRs 1 e 2 (exames do consultório, `0127`–`0128`, linha seguinte), e Plano 23, PRs 1 a 4 (Agenda 2, `0130`–`0131`; spec da Agenda 2 v0.4, de 24/11/2026, com as decisões AG-D46 a AG-D82 na §14.3; 132 arquivos em `drizzle/`, `0000`–`0131`) |
| Conferido contra (Plano 22) | Os PRs 1 e 2 do Plano 22 (exames do consultório: as quatro tabelas, a coluna e a política de `exams`, o catálogo, os modelos de solicitação, a edição com versão, o detalhe com classificação, a nota de interpretação, o comparativo e a exportação — §2.5.13, §4.2.12, §10.15 e os caps. 1, 2, 4, 5 e 7) contra o branch `plano-22-exames-prescricao` em `829b0a7` (Tarefas 1 a 5b; base `07756c4`, merge do PR #56; o PR 1, #58, ainda fora da `main`), em 23/11/2026, com as migrations `0127`–`0128` (128 arquivos), que mudam no rebase. Os PRs 3 ("Mostrar no app", §4.2.13 e §5.5.15) e 4 (documentos, §2.5.14 e §9.12, com as migrations `0134`–`0135`, geradas de novo sobre a `main` `c5a4050`, que mudam se outra migration entrar antes) foram conferidos no mesmo branch no fechamento da T12 (`4a19293`, 23/11/2026), antes do merge; as citações `arquivo:linha` de `src/worker/index.ts`, `src/db/rls-guard.ts` e `test/isolamento.test.ts` refeitas nesse head |
| Conferido contra (Plano 23) | Os PRs 1 a 4 do Plano 23 (Agenda 2: §2.12, §5.11, §5.12, §5.13, §6.12, §6.13, §12.14 e os caps. 1, 4 e 7) contra o branch `plano-23-agenda-2`: PR 2 em `02fb478` (23/11/2026), PR 3 em `f0122aa` e o PR 4 com o fechamento (T11, T12, AG-D79 a AG-D82) em `0ba8869e` (24/11/2026), depois do rebase sobre a `main` `96d6f94` (Plano 22, PR 2, #69, e SUS-108, #71); o PR 1 (fundação no banco) mesclado no #59 (`16f944a`). No fechamento, as citações `arquivo:linha` que o plano e o rebase deslocaram foram refeitas em todos os capítulos (as listas de `src/db/rls-guard.ts` e `test/isolamento.test.ts` pelo símbolo) e as divergências do Plano 23 renumeradas depois das do Plano 22 (#161 em diante) |
| Conferido contra | `main` em `62615b9` (PR #15, fechamento do Plano 08), em 05/10/2026; o cap. 8 contra `bbf2adf` (PR #18), na mesma data; o cap. 9 e as atualizações do Plano 10A contra `3991c7d` (PR #19), em 06/10/2026; o cap. 10 e as atualizações do Plano 11 contra `2efa27b` (PR #23, merge na `main`), em 07/10/2026; o cap. 11 e as atualizações do Plano 12 contra o branch `plano-12-exames-paciente` (Tarefas 1–14 integradas, antes do merge), em 07/10/2026; a §9.11 (parecer e retificação) e as atualizações do Plano 13 (inclusive a P09-07 no §4.1.1) contra o branch `plano-13-parecer` em `2d4b84c` (Tarefas 1–11 integradas, antes do merge), em 08/10/2026; as atualizações do Plano 16 (portal no layout G, §5.5.2 e §5.5.11–§5.5.14, §5.7.6, §5.8.4, a seção "Onde fica no portal" do cap. 11 e o `/admin` em abas da T17 nos caps. 1, 4, 6 e 8) contra o branch `plano-16-app-paciente` em `7b9f54e` (Tarefas 1–15 e 17 integradas, antes do merge; mergeado no PR #28, `3fe7452`, em 08/10/2026), em 08/10/2026; as atualizações do Plano 14A (autorização do paciente para IA e provedor na UE: §10.10–§10.11 e os caps. 1, 2 e 6) contra o branch `plano-14-ia-nutricionista` em `fa7f712` (Tarefas 1–11 integradas, antes do merge), em 09/10/2026; as atualizações do Plano 14B-1 (modelos sugeridos pela IA por área: §10.12 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-ia-nutri` (Tarefas 1–5 e o fechamento 5F, antes do merge; mergeado no PR #34, `95b2728`, em 13/10/2026), em 10/10/2026; as atualizações do Plano 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado: §10.13, as marcas "Plano 14B-2" do cap. 10 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-2-resumo-rascunho` em `1a92740` (Tarefas 6–12 integradas, antes do merge), em 14/10/2026; o CI no runner próprio da VPS (§7.7, §1.8, §1.9, §1.10 e os caps. 2, 6 e 8) contra o branch `runner-proprio` em `bbd7728` (antes do merge; mergeado no PR #33, `8a8d202`, em 13/10/2026), em 12/10/2026; as atualizações do Plano 15 (IA Nutri do paciente: §10.14, as marcas "Plano 15" do cap. 10 e os caps. 1, 2, 4, 5 e 6) contra o branch `plano-15-ia-nutri-paciente` em `4f8fade` (Tarefas 1–13 integradas, antes do merge; mergeado no PR #37, `528ae7b`, em 15/10/2026), em 15/10/2026; as atualizações do Plano 17 (lembretes de rotina por push: §5.3.9, §2.5.11 e os caps. 1, 2, 5, 6 e 7, com as linhas de `src/worker/index.ts`, `src/db/rls-guard.ts` e `test/isolamento.test.ts` refeitas) contra o branch `plano-17-lembretes-rotina` em `df641d3` (Tarefas 1–7 e o E2E integrados, antes do merge; base `5482450`; mergeado no PR #51, `667c952`, em 16/11/2026), em 17/11/2026; as atualizações do Plano 18, PR 1 (ficha do paciente: abas Início e Perfil, cabeçalho com a última avaliação e registro de seções — §4.2.10, §2.8.3, §5.8.1 e os caps. 1, 3, 5, 7, 9 e 10) contra o branch `plano-18-ficha-cadastro` em `d9066f9` (Tarefas 1–4, antes do merge; base `667c952`; mergeado no PR #52, `9eeacaf`), em 17/11/2026; as do Plano 18, PR 2 (cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD, nome social na IA, E2E e carga — §4.2.11, §2.5, §2.6, §2.8.3, §3.8, §5.8.1, §6.6, §6.8.1, §10.13.1, §10.14.3 e os caps. 1 e 7) contra o branch local `plano-18-pr2` em `3799409` (Tarefas 5–12b; base `6c3ee8f`, merge do PR #53), em 17/11/2026, com as citações `arquivo:linha` que o PR 2 e o PR 1 do Plano 20 deslocaram reconferidas sobre `e4dc52b` na revisão da P18-12c; o cap. 12 e as atualizações do Plano 20 (Financeiro do consultório: §2.5.12, §2.6.8, §2.7, §2.8, §3.7, §3.12, §4.2.6, §4.2.8, §4.2.9, §5.1.8, §5.7.4, §5.8.1, §6.8.1, §7.4, §7.5, §10.8 e os caps. 1 e 7, com as linhas de `src/db/rls-guard.ts`, `test/isolamento.test.ts`, `src/modules/pacientes/lgpd.ts` e `src/modules/plataforma/dpa.ts` refeitas) contra o branch `plano-20-financeiro` em `7a0e919` (Tarefas 2–11 do PR 2 e a onda de correção da revisão final, antes do merge; rebaseado na `main` `6c3ee8f`, onde já está o PR 1, #53), em 17/11/2026, e rebaseado de novo na `main` `07756c4` (PR 2 do Plano 18, #56) na mesma data, com as citações `arquivo:linha` dos trechos em conflito reconferidas; as do Plano 27, PR 1 (só banco: §2.5.14 nova, §2.5, §2.6, §2.7, §2.8.2, §2.10, §2.11 e os caps. 1, 4 e 7, com as linhas de `src/db/rls-guard.ts`, `test/isolamento.test.ts` e `src/modules/plataforma/audit.ts` refeitas) contra o branch `plano-27-fundacao` em `965effb` (P27-01a a P27-01d e os endurecimentos da revisão final; base `8e91ecb`, sobre a `main` `b899399`), antes do merge, em 23/11/2026; as do Plano 27, PR 2 (questionário pré-consulta: §4.2.14 nova, §5.5.16 nova, §4.2.3, §4.2.8, §4.2.9, §2.5.14, §2.6, §2.8.2, §5.4.1, §5.4.3, §5.5.2, §5.5.13, §5.8.1, §6.2.3, §6.3.1, §6.3.4, §6.8.1, §7.2, §7.4.3, §7.5 e o cap. 1, com as citações `arquivo:linha` que o PR 2 deslocou refeitas) contra o branch `plano-27-questionario` em `8ebf7ba` (P27-02 a P27-06b, sobre o `plano-27-fundacao` em `6d5c8d0`), antes da revisão final e do merge, em 24/11/2026 |
| Escopo | Planos 01–08, 09 (itens P09-01 a P09-05 e, pelo Plano 13, a P09-07), 10A, 11, 12 (parte F3-04 e a sessão da equipe) 13 (parecer nutricional e retificação, F3-05), 16 (app do paciente no layout G, G-01 e G-02, com a T17 do `/admin`) 14A (autorização do paciente para IA e provedor AWS na UE), 14B-1 (modelos de plano e de anamnese sugeridos pela IA por área, sem dado de paciente) 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado, e textos de IA 1.1) 15 (IA Nutri do paciente, F3-02: conversa sobre o próprio plano com resposta montada pelo sistema, consentimento próprio 1.0 e aditivo 1.2) 17 (lembretes de rotina por push, configurados pela nutricionista por paciente) e 18 (PR 1 e PR 2: ficha do paciente — abas Início e Perfil, cabeçalho e registro de seções — e o cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD e nome social na IA) e 20 (Financeiro do consultório: PR 1 de fundação e PR 2; a seção da ficha, PR 3, ainda não existe) e 27 (PR 1, fundação: só banco — questionário pré-consulta, recordatório 24 h e metas; PR 2: o questionário pré-consulta — modelos e envio automático, envio pela ficha e pela consulta, link sem login, resposta no app, cópia para a anamnese com a nota SIC, LGPD; metas e recordatório nos PRs 3 e 4), spec do MVP v1.13, spec de documentos assinados v0.6, spec da IA v0.4 (§5.10 com a nota do Plano 13) spec C v0.3 (parte F3-04) e spec G v0.1 (app do paciente) e spec da IA v0.5.1 (parte do 14A) e v0.6 (parte da 14B-1) e v0.7 (parte da 14B-2) e a spec dos lembretes de rotina (13/11/2026) e a da ficha e cadastro (v0.3, 17/11/2026) e a do Financeiro v0.2 (16/11/2026, com a §18) e a do questionário, recordatório e metas v0.3 (17/11/2026), migrations `0000`–`0135` (136 arquivos em `drizzle/`; as `0134`–`0135` são do Plano 27, §2.5.14, regeneradas pelo §5 sobre a `main` `c5a4050` em 24/11/2026, e mudam de novo se outra migration entrar antes; a `0126` é do SUS-102, §2.6.8; as `0124`–`0125` são do Plano 18, §2.5.4; as `0122`–`0123` são do Plano 20, §2.5.12 e [cap. 12](12-financeiro.md); as `0118`–`0121` são do Plano 17, §2.5.11; a `0106` é do Plano 16, §5.5.12 e §5.5.14; a `0110` é a migration de dados do prazo de guarda, JUR-01; o cap. 10 cobre `0098`–`0100`, do Plano 14A, `0107`–`0109`, do Plano 14B-1, `0111`–`0112`, do Plano 14B-2, `0113`–`0114` e, do Plano 15, `0115`–`0117`; o cap. 11, `0101`–`0102`, e o cap. 9, `0089`–`0093` e `0104`–`0105`; a `0103` é da sessão da equipe, Tarefa 14 do Plano 12) |
| Conferido contra | `main` em `62615b9` (PR #15, fechamento do Plano 08), em 05/10/2026; o cap. 8 contra `bbf2adf` (PR #18), na mesma data; o cap. 9 e as atualizações do Plano 10A contra `3991c7d` (PR #19), em 06/10/2026; o cap. 10 e as atualizações do Plano 11 contra `2efa27b` (PR #23, merge na `main`), em 07/10/2026; o cap. 11 e as atualizações do Plano 12 contra o branch `plano-12-exames-paciente` (Tarefas 1–14 integradas, antes do merge), em 07/10/2026; a §9.11 (parecer e retificação) e as atualizações do Plano 13 (inclusive a P09-07 no §4.1.1) contra o branch `plano-13-parecer` em `2d4b84c` (Tarefas 1–11 integradas, antes do merge), em 08/10/2026; as atualizações do Plano 16 (portal no layout G, §5.5.2 e §5.5.11–§5.5.14, §5.7.6, §5.8.4, a seção "Onde fica no portal" do cap. 11 e o `/admin` em abas da T17 nos caps. 1, 4, 6 e 8) contra o branch `plano-16-app-paciente` em `7b9f54e` (Tarefas 1–15 e 17 integradas, antes do merge; mergeado no PR #28, `3fe7452`, em 08/10/2026), em 08/10/2026; as atualizações do Plano 14A (autorização do paciente para IA e provedor na UE: §10.10–§10.11 e os caps. 1, 2 e 6) contra o branch `plano-14-ia-nutricionista` em `fa7f712` (Tarefas 1–11 integradas, antes do merge), em 09/10/2026; as atualizações do Plano 14B-1 (modelos sugeridos pela IA por área: §10.12 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-ia-nutri` (Tarefas 1–5 e o fechamento 5F, antes do merge; mergeado no PR #34, `95b2728`, em 13/10/2026), em 10/10/2026; as atualizações do Plano 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado: §10.13, as marcas "Plano 14B-2" do cap. 10 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-2-resumo-rascunho` em `1a92740` (Tarefas 6–12 integradas, antes do merge), em 14/10/2026; o CI no runner próprio da VPS (§7.7, §1.8, §1.9, §1.10 e os caps. 2, 6 e 8) contra o branch `runner-proprio` em `bbd7728` (antes do merge; mergeado no PR #33, `8a8d202`, em 13/10/2026), em 12/10/2026; as atualizações do Plano 15 (IA Nutri do paciente: §10.14, as marcas "Plano 15" do cap. 10 e os caps. 1, 2, 4, 5 e 6) contra o branch `plano-15-ia-nutri-paciente` em `4f8fade` (Tarefas 1–13 integradas, antes do merge; mergeado no PR #37, `528ae7b`, em 15/10/2026), em 15/10/2026; as atualizações do Plano 17 (lembretes de rotina por push: §5.3.9, §2.5.11 e os caps. 1, 2, 5, 6 e 7, com as linhas de `src/worker/index.ts`, `src/db/rls-guard.ts` e `test/isolamento.test.ts` refeitas) contra o branch `plano-17-lembretes-rotina` em `df641d3` (Tarefas 1–7 e o E2E integrados, antes do merge; base `5482450`; mergeado no PR #51, `667c952`, em 16/11/2026), em 17/11/2026; as atualizações do Plano 18, PR 1 (ficha do paciente: abas Início e Perfil, cabeçalho com a última avaliação e registro de seções — §4.2.10, §2.8.3, §5.8.1 e os caps. 1, 3, 5, 7, 9 e 10) contra o branch `plano-18-ficha-cadastro` em `d9066f9` (Tarefas 1–4, antes do merge; base `667c952`; mergeado no PR #52, `9eeacaf`), em 17/11/2026; as do Plano 18, PR 2 (cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD, nome social na IA, E2E e carga — §4.2.11, §2.5, §2.6, §2.8.3, §3.8, §5.8.1, §6.6, §6.8.1, §10.13.1, §10.14.3 e os caps. 1 e 7) contra o branch local `plano-18-pr2` em `3799409` (Tarefas 5–12b; base `6c3ee8f`, merge do PR #53), em 17/11/2026, com as citações `arquivo:linha` que o PR 2 e o PR 1 do Plano 20 deslocaram reconferidas sobre `e4dc52b` na revisão da P18-12c; o cap. 12 e as atualizações do Plano 20 (Financeiro do consultório: §2.5.12, §2.6.8, §2.7, §2.8, §3.7, §3.12, §4.2.6, §4.2.8, §4.2.9, §5.1.8, §5.7.4, §5.8.1, §6.8.1, §7.4, §7.5, §10.8 e os caps. 1 e 7, com as linhas de `src/db/rls-guard.ts`, `test/isolamento.test.ts`, `src/modules/pacientes/lgpd.ts` e `src/modules/plataforma/dpa.ts` refeitas) contra o branch `plano-20-financeiro` em `7a0e919` (Tarefas 2–11 do PR 2 e a onda de correção da revisão final, antes do merge; rebaseado na `main` `6c3ee8f`, onde já está o PR 1, #53), em 17/11/2026, e rebaseado de novo na `main` `07756c4` (PR 2 do Plano 18, #56) na mesma data, com as citações `arquivo:linha` dos trechos em conflito reconferidas; as do Plano 27, PR 1 (só banco: §2.5.14 nova, §2.5, §2.6, §2.7, §2.8.2, §2.10, §2.11 e os caps. 1, 4 e 7, com as linhas de `src/db/rls-guard.ts`, `test/isolamento.test.ts` e `src/modules/plataforma/audit.ts` refeitas) contra o branch `plano-27-fundacao` em `965effb` (P27-01a a P27-01d e os endurecimentos da revisão final; base `8e91ecb`, sobre a `main` `b899399`), antes do merge, em 23/11/2026; as do Plano 27, PR 2 (questionário pré-consulta: §4.2.14 nova, §5.5.16 nova, §4.2.3, §4.2.8, §4.2.9, §2.5.14, §2.6, §2.8.2, §5.4.1, §5.4.3, §5.5.2, §5.5.13, §5.8.1, §6.2.3, §6.3.1, §6.3.4, §6.8.1, §7.2, §7.4.3, §7.5 e o cap. 1, com as citações `arquivo:linha` que o PR 2 deslocou refeitas) contra o branch `plano-27-questionario` em `8ebf7ba` (P27-02 a P27-06b, sobre o `plano-27-fundacao` em `6d5c8d0`), antes da revisão final e do merge, em 24/11/2026; as do Plano 27, PR 3 (metas: §4.2.15 nova, §5.5.17 nova, §4.2.8, §4.2.9, §2.5.14, §2.8.3, §5.5.2, §5.5.11, §5.8.1, §6.6, §6.8.1, §7.2, §7.4.3, §7.5 e o cap. 1, com as citações `arquivo:linha` que o PR 3 deslocou refeitas — `lgpd.ts`, `exportacao-job.ts`, `conteudo.ts` e os E2E) contra o branch `plano-27-metas` em `82254eb` (P27-07a a P27-08 e as correções do E2E, sobre o `plano-27-questionario` em `3e1f6eb`), antes da revisão final e do merge, em 24/11/2026 |
| Escopo | Planos 01–08, 09 (itens P09-01 a P09-05 e, pelo Plano 13, a P09-07), 10A, 11, 12 (parte F3-04 e a sessão da equipe) 13 (parecer nutricional e retificação, F3-05), 16 (app do paciente no layout G, G-01 e G-02, com a T17 do `/admin`) 14A (autorização do paciente para IA e provedor AWS na UE), 14B-1 (modelos de plano e de anamnese sugeridos pela IA por área, sem dado de paciente) 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado, e textos de IA 1.1) 15 (IA Nutri do paciente, F3-02: conversa sobre o próprio plano com resposta montada pelo sistema, consentimento próprio 1.0 e aditivo 1.2) 17 (lembretes de rotina por push, configurados pela nutricionista por paciente) e 18 (PR 1 e PR 2: ficha do paciente — abas Início e Perfil, cabeçalho e registro de seções — e o cadastro complementar `patient_cadastro`, CPF, formulário em seções, lista nova, "No app do paciente", LGPD e nome social na IA) e 20 (Financeiro do consultório: PR 1 de fundação e PR 2; a seção da ficha, PR 3, ainda não existe) e 27 (PR 1, fundação: só banco — questionário pré-consulta, recordatório 24 h e metas; PR 2: o questionário pré-consulta — modelos e envio automático, envio pela ficha e pela consulta, link sem login, resposta no app, cópia para a anamnese com a nota SIC, LGPD; PR 3: as metas — biblioteca de modelos e sugestões, metas na ficha, registro do dia no app, seção do Início, LGPD; o recordatório no PR 4), spec do MVP v1.13, spec de documentos assinados v0.6, spec da IA v0.4 (§5.10 com a nota do Plano 13) spec C v0.3 (parte F3-04) e spec G v0.1 (app do paciente) e spec da IA v0.5.1 (parte do 14A) e v0.6 (parte da 14B-1) e v0.7 (parte da 14B-2) e a spec dos lembretes de rotina (13/11/2026) e a da ficha e cadastro (v0.3, 17/11/2026) e a do Financeiro v0.2 (16/11/2026, com a §18) e a do questionário, recordatório e metas v0.5 (24/11/2026), migrations `0000`–`0135` (136 arquivos em `drizzle/`; as `0134`–`0135` são do Plano 27, §2.5.14, regeneradas pelo §5 sobre a `main` `c5a4050` em 24/11/2026, e mudam de novo se outra migration entrar antes; a `0126` é do SUS-102, §2.6.8; as `0124`–`0125` são do Plano 18, §2.5.4; as `0122`–`0123` são do Plano 20, §2.5.12 e [cap. 12](12-financeiro.md); as `0118`–`0121` são do Plano 17, §2.5.11; a `0106` é do Plano 16, §5.5.12 e §5.5.14; a `0110` é a migration de dados do prazo de guarda, JUR-01; o cap. 10 cobre `0098`–`0100`, do Plano 14A, `0107`–`0109`, do Plano 14B-1, `0111`–`0112`, do Plano 14B-2, `0113`–`0114` e, do Plano 15, `0115`–`0117`; o cap. 11, `0101`–`0102`, e o cap. 9, `0089`–`0093` e `0104`–`0105`; a `0103` é da sessão da equipe, Tarefa 14 do Plano 12) |
| Conferido contra (Plano 22) | Os PRs 1 e 2 do Plano 22 (exames do consultório: as quatro tabelas, a coluna e a política de `exams`, o catálogo, os modelos de solicitação, a edição com versão, o detalhe com classificação, a nota de interpretação, o comparativo e a exportação — §2.5.13, §4.2.12, §10.15 e os caps. 1, 2, 4, 5 e 7) contra o branch `plano-22-exames-prescricao` em `829b0a7` (Tarefas 1 a 5b; base `07756c4`, merge do PR #56; o PR 1, #58, ainda fora da `main`), em 23/11/2026, com as migrations `0127`–`0128` (128 arquivos), que mudam no rebase. Os PRs 3 (app do paciente) e 4 (documentos) ainda não existem no código |
| Conferido contra | `main` em `62615b9` (PR #15, fechamento do Plano 08), em 05/10/2026; o cap. 8 contra `bbf2adf` (PR #18), na mesma data; o cap. 9 e as atualizações do Plano 10A contra `3991c7d` (PR #19), em 06/10/2026; o cap. 10 e as atualizações do Plano 11 contra `2efa27b` (PR #23, merge na `main`), em 07/10/2026; o cap. 11 e as atualizações do Plano 12 contra o branch `plano-12-exames-paciente` (Tarefas 1–14 integradas, antes do merge), em 07/10/2026; a §9.11 (parecer e retificação) e as atualizações do Plano 13 (inclusive a P09-07 no §4.1.1) contra o branch `plano-13-parecer` em `2d4b84c` (Tarefas 1–11 integradas, antes do merge), em 08/10/2026; as atualizações do Plano 16 (portal no layout G, §5.5.2 e §5.5.11–§5.5.14, §5.7.6, §5.8.4, a seção "Onde fica no portal" do cap. 11 e o `/admin` em abas da T17 nos caps. 1, 4, 6 e 8) contra o branch `plano-16-app-paciente` em `7b9f54e` (Tarefas 1–15 e 17 integradas, antes do merge; mergeado no PR #28, `3fe7452`, em 08/10/2026), em 08/10/2026; as atualizações do Plano 14A (autorização do paciente para IA e provedor na UE: §10.10–§10.11 e os caps. 1, 2 e 6) contra o branch `plano-14-ia-nutricionista` em `fa7f712` (Tarefas 1–11 integradas, antes do merge), em 09/10/2026; as atualizações do Plano 14B-1 (modelos sugeridos pela IA por área: §10.12 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-ia-nutri` (Tarefas 1–5 e o fechamento 5F, antes do merge; mergeado no PR #34, `95b2728`, em 13/10/2026), em 10/10/2026; as atualizações do Plano 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado: §10.13, as marcas "Plano 14B-2" do cap. 10 e os caps. 1, 2, 4 e 6) contra o branch `plano-14b-2-resumo-rascunho` em `1a92740` (Tarefas 6–12 integradas, antes do merge), em 14/10/2026; o CI no runner próprio da VPS (§7.7, §1.8, §1.9, §1.10 e os caps. 2, 6 e 8) contra o branch `runner-proprio` em `bbd7728` (antes do merge; mergeado no PR #33, `8a8d202`, em 13/10/2026), em 12/10/2026; as atualizações do Plano 15 (IA Nutri do paciente: §10.14, as marcas "Plano 15" do cap. 10 e os caps. 1, 2, 4, 5 e 6) contra o branch `plano-15-ia-nutri-paciente` em `4f8fade` (Tarefas 1–13 integradas, antes do merge; mergeado no PR #37, `528ae7b`, em 15/10/2026), em 15/10/2026; as atualizações do Plano 17 (lembretes de rotina por push: §5.3.9, §2.5.11 e os caps. 1, 2, 5, 6 e 7, com as linhas de `src/worker/index.ts`, `src/db/rls-guard.ts` e `test/isolamento.test.ts` refeitas) contra o branch `plano-17-lembretes-rotina` em `df641d3` (Tarefas 1–7 e o E2E integrados, antes do merge; base `5482450`; mergeado no PR #51, `667c952`, em 16/11/2026), em 17/11/2026; as atualizações do Plano 18, PR 1 (ficha do paciente: abas Início e Perfil, cabeçalho com a última avaliação e registro de seções — §4.2.10, §2.8.3, §5.8.1 e os caps. 1, 3, 5, 7, 9 e 10) contra o branch `plano-18-ficha-cadastro` em `d9066f9` (Tarefas 1–4, antes do merge; base `667c952`), em 17/11/2026; as atualizações do Plano 21, PRs 1 e 2 (avaliação física: §4.7, §2.5.12, §6.12, a volta atrás na §6.8.1 e os caps. 2, 4 e 6) contra o branch `plano-21-avaliacao-fisica` em `8622137` (Tarefas 1a–8, fase A, antes do PR; base `6c3ee8f`), em 17/11/2026 |
| Escopo | Planos 01–08, 09 (itens P09-01 a P09-05 e, pelo Plano 13, a P09-07), 10A, 11, 12 (parte F3-04 e a sessão da equipe) 13 (parecer nutricional e retificação, F3-05), 16 (app do paciente no layout G, G-01 e G-02, com a T17 do `/admin`) 14A (autorização do paciente para IA e provedor AWS na UE), 14B-1 (modelos de plano e de anamnese sugeridos pela IA por área, sem dado de paciente) 14B-2 (resumo do histórico e rascunho de plano pela IA, com dado de paciente pseudonimizado, e textos de IA 1.1) 15 (IA Nutri do paciente, F3-02: conversa sobre o próprio plano com resposta montada pelo sistema, consentimento próprio 1.0 e aditivo 1.2) 17 (lembretes de rotina por push, configurados pela nutricionista por paciente) e 18, só o PR 1 (ficha do paciente: abas Início e Perfil, cabeçalho e registro de seções, sem migration), 21, PRs 1 e 2 (avaliação física: método, fase, protocolos com portão, versões, fotos e anexos; migrations `0124`–`0125`, números provisórios até o rebase), spec do MVP v1.13, spec de documentos assinados v0.6, spec da IA v0.4 (§5.10 com a nota do Plano 13) spec C v0.3 (parte F3-04) e spec G v0.1 (app do paciente) e spec da IA v0.5.1 (parte do 14A) e v0.6 (parte da 14B-1) e v0.7 (parte da 14B-2) e a spec dos lembretes de rotina (13/11/2026) e a da ficha e cadastro (16/11/2026, só a parte do PR 1), migrations `0000`–`0121` (122 arquivos em `drizzle/`; as `0118`–`0121` são do Plano 17, §2.5.11; a `0106` é do Plano 16, §5.5.12 e §5.5.14; a `0110` é a migration de dados do prazo de guarda, JUR-01; o cap. 10 cobre `0098`–`0100`, do Plano 14A, `0107`–`0109`, do Plano 14B-1, `0111`–`0112`, do Plano 14B-2, `0113`–`0114` e, do Plano 15, `0115`–`0117`; o cap. 11, `0101`–`0102`, e o cap. 9, `0089`–`0093` e `0104`–`0105`; a `0103` é da sessão da equipe, Tarefa 14 do Plano 12) |
| Planos e Cobrança, Entrega 1 | Colunas `plano`, `assinatura_estado`, `assinatura_estado_em` e gatilhos da `0170` ([§2.aa](02-banco-de-dados.md)); módulo `src/modules/planos`, pontos de entrada, tela "Plano e cobrança" e ação da admin ([§4.x](04-modulos-clinicos.md)); recepção fora do plano ([§3.20](03-autenticacao-e-acesso.md)); conferido no branch `planos-entrega-1` (30/12/2026) |
| Planos e Cobrança, Entrega 2 | Tabelas `assinatura_avisos`, `assinatura_historico`, `assinatura_resumos`, `cobranca_config` e `exportacoes_consultorio` (migrations `0171`/`0172`); máquina de estados, motor diário só avisando, resumo aos admins, pausa e retomada, exportação completa e conta encerrada sem eliminação ([§4.y](04-modulos-clinicos.md)) |
| Planos e Cobrança, Entrega 3 | Tabelas `cobrancas` e `asaas_eventos`, colunas do Asaas em `tenants` e `nf_*`/`consultorios_de_teste` em `cobranca_config` (migrations `0173`/`0174`); cobrança pelo Asaas: estados × pagamento, webhook, renovação, conciliação, proporcional da troca, dias úteis, `agendada`, nota fiscal e liberação do sandbox ([§4.z](04-modulos-clinicos.md)); roteiro do dono em `docs/operacao/cobranca-asaas.md`; conferido no branch `planos-entrega-3` (30/12/2026) |
| Biblioteca NutriDeby | Tabelas `biblioteca_*`, colunas `meal_plans.biblioteca_plano_id`/`biblioteca_versao`/`com_apoio_ia` e `refeicoes_modelo.com_apoio_ia` (migrations `0175` a `0177`); busca, prévia, alergias, uso no paciente, cópia para modelos, totais no admin ([§4.8](04-modulos-clinicos.md#48-biblioteca-nutrideby-planos-alimentares-prontos), §2.bb, §7.17). Branch `biblioteca-de-planos`, 31/12/2026; o conteúdo entra pela carga, depois da aprovação da nutricionista |
| Segredos | Só **nomes** de variáveis. Nenhum valor de `.env`, senha, token ou chave aparece no manual |
| Plano 25, PR 2 | Mensagens e recados (conversa de texto: liberação com TCLE, pausa, horário, avisos, caixa, ficha, app do paciente, exportação e anonimização) conferido no branch `plano-25-chat-recados` em `fdeefa0` (Tarefas 2 a 7, com a fundação do PR 1 no mesmo branch; base `main` `5cebcd0`), em 23/11/2026, contra a spec v0.4 e o plano do Plano 25: §5.14 (dono), §2.5.14, §4.2.13 e os caps. 1, 2, 3, 4, 7 e 10. Migrations do PR 1: `0132_mensagens` / `0133_rls_mensagens`; o PR 2 não tem migration. A `0126` (`tenants_gatilho_update`, SUS-102) já está na `main` e só aparece no §2.6.8 |
| Plano 25, PR 3 | Anexos (imagem e PDF da nutricionista, foto do paciente; filas `chat-anexo` e `expirar-chat-anexo`; ZIP), "Responder na conversa" (CH-D82) e recados conferidos no branch `plano-25-pr3` em `c6cd334e` (24/11/2026), contra a spec v0.4 (emendada nas rodadas das T9 e T10) e as CH-D78 a CH-D83: §5.14.12 a §5.14.17 (dono) e os caps. 1, 2, 3, 4, 6, 7 e 10. Sem migration; o PR 1 está na `main` (#70) com as migrations `0132_mensagens`/`0133_rls_mensagens`. Levado para a `main` `476dc2e9` em 02/12/2026: as seções passam a §5.14.12 a §5.14.17, as divergências do cap. 5 a 77–84 (antes 37–44), as do README a 234–242 (antes 170–178), o cap. 2 a 23. |

---

## Para quem é

- **Desenvolvedor que vai manter o sistema** sem ter participado do projeto. Comece pelo
  [cap. 1](01-visao-geral-e-arquitetura.md) e pelo [Guia do primeiro dia](07-testes-qualidade-e-processo.md#712-guia-do-primeiro-dia).
- **Revisor** de um PR: as regras e o que as guardas conferem estão no [cap. 2](02-banco-de-dados.md) e no
  [cap. 7](07-testes-qualidade-e-processo.md).
- **Quem opera** o servidor (dono): [cap. 6](06-worker-seguranca-operacao.md), em especial
  [O que só o dono faz](06-worker-seguranca-operacao.md#610-o-que-só-o-dono-faz) e a
  [Rotina de incidentes](06-worker-seguranca-operacao.md#69-rotina-de-incidentes); e o [cap. 8](08-sustentacao.md)
  para a rotina periódica, os serviços externos e o registro (checklist em
  [`docs/operacao/sustentacao.md`](../operacao/sustentacao.md)).

Não é manual de uso. O manual da nutricionista é o "manual guiado" dentro do painel
([§5.8](05-agenda-portal-conteudo.md#58-manual-guiado-p08-10-p08-d26-d27)).

## Ordem de autoridade

1. **Código** (`src/`, `drizzle/`, `scripts/`, `test/`, `e2e/`, `Dockerfile`, `next.config.ts`, `package.json`,
   `.github/workflows/`).
2. Spec do MVP: `docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md` e `…-mvp-historias.md`.
3. Planos, índice e backlog: `docs/superpowers/plans/`.
4. Runbooks: `docs/operacao/` (`go-live.md`, `restauracao.md`, `carga.md`, `sustentacao.md`, `ia.md`, `exames-enviados.md`, `app-paciente.md`, `financeiro.md`).
5. `CLAUDE.md` do projeto.

Quando a spec e o código divergem, o manual descreve o código e registra a divergência no fim do capítulo. A lista
consolidada está em [Divergências spec × código](#divergências-spec--código-consolidadas).

Convenções de citação: `arquivo:N` aponta a linha no commit acima; quando a linha muda com facilidade, o manual cita o
nome da função. "Plano NN, Dx" é a decisão `Dx` do plano NN (o cap. 5 abrevia como "P05 D9"). "§x" é a seção da spec
de design. "Regra n" é a regra obrigatória n do `CLAUDE.md` do projeto.

---

## Índice

```mermaid
flowchart LR
  C1["1 Visão geral<br/>e arquitetura"] --> C2["2 Banco de dados<br/>RLS e auditoria"]
  C2 --> C3["3 Autenticação<br/>e acesso"]
  C3 --> C4["4 Módulos clínicos<br/>e de plataforma"]
  C3 --> C5["5 Agenda, portal,<br/>conteúdo e interface"]
  C4 --> C6["6 Worker, segurança<br/>e operação"]
  C5 --> C6
  C2 --> C7["7 Testes, qualidade<br/>e processo"]
  C6 --> C7
  C6 --> C8["8 Sustentação<br/>rotina e serviços externos"]
  C4 --> C9["9 Documentos assinados<br/>e receita (Plano 10A)"]
  C5 --> C9
  C4 --> C10["10 Inteligência artificial<br/>laudos, autorização, modelos, resumo, rascunho e IA Nutri do paciente (Planos 11, 14A, 14B e 15)"]
  C6 --> C10
  C5 --> C11["11 Exames enviados<br/>pelo paciente (Plano 12)"]
  C6 --> C11
  C4 --> C12["12 Financeiro<br/>do consultório (Plano 20)"]
  C5 --> C12
```

| Cap. | Arquivo | Assunto | Dono de |
|---|---|---|---|
| 1 | [01-visao-geral-e-arquitetura.md](01-visao-geral-e-arquitetura.md) | Produto, perfis, stack, monólito modular + worker, mapa do código, rotas, infraestrutura, variáveis, cronologia dos planos | Variáveis de ambiente (tabela única), infraestrutura, cronologia |
| 2 | [02-banco-de-dados.md](02-banco-de-dados.md) | Roles, migrations, catálogo de tabelas, RLS, contextos, funções SQL, guardas, auditoria | RLS, listas de `src/db/rls-guard.ts`, passo a passo de tabela nova |
| 3 | [03-autenticacao-e-acesso.md](03-autenticacao-e-acesso.md) | Better Auth, senha, 2FA, sessão, guardas por papel, vínculos do paciente, convites, aceites, proxy, suspensão, sair | Sessão e autorização, limites de login, proxy |
| 4 | [04-modulos-clinicos.md](04-modulos-clinicos.md) | Plataforma (contas, marca, armazenamento, monitoramento, métricas), prontuário, LGPD, exportação, alimentos, plano alimentar | Armazenamento e URL assinada, monitoramento de backup/disco, LGPD |
| 5 | [05-agenda-portal-conteudo.md](05-agenda-portal-conteudo.md) | Agenda, página pública, motor de notificações, canais (e-mail, WhatsApp, push), portal PWA, conteúdos, interface V2, manual guiado; Agenda 2 (locais de atendimento, visões, impressão, solicitações, previsão de retorno, aniversariantes, filtro de local em Pacientes e no Financeiro; Plano 23) | Notificações, contexto `publico`, portal, audiência do conteúdo, locais de atendimento, pedidos de consulta |
| 6 | [06-worker-seguranca-operacao.md](06-worker-seguranca-operacao.md) | pg-boss, filas, payload cifrado, cabeçalhos e CSP, limites, Turnstile, logs, Sentry, health, backup, carga, go-live, incidentes | Tabela única das 33 filas, segurança HTTP, backup e restauração |
| 5 | [05-agenda-portal-conteudo.md](05-agenda-portal-conteudo.md) | Agenda, página pública, motor de notificações, canais (e-mail, WhatsApp, push), portal PWA, conteúdos, interface V2, manual guiado | Notificações, contexto `publico`, portal, audiência do conteúdo |
| 6 | [06-worker-seguranca-operacao.md](06-worker-seguranca-operacao.md) | pg-boss, filas, payload cifrado, cabeçalhos e CSP, limites, Turnstile, logs, Sentry, health, backup, carga, go-live, incidentes | Tabela única das 34 filas, segurança HTTP, backup e restauração |
| 7 | [07-testes-qualidade-e-processo.md](07-testes-qualidade-e-processo.md) | Vitest + Testcontainers, guardas, matriz de isolamento, E2E, CI/CD, ambiente de dev, regras do `CLAUDE.md`, revisão, plano novo, primeiro dia | Pipeline de CI e deploy, matriz de isolamento, processo |
| 8 | [08-sustentacao.md](08-sustentacao.md) | Rotina diária a anual (o que verificar, como, sinal e ação), alertas existentes, catálogo de serviços externos, responsáveis, registro na issue mensal, lacunas | Rotina de sustentação, catálogo de serviços externos e calendário de vencimentos |
| 9 | [09-documentos-assinados.md](09-documentos-assinados.md) | Módulo `documentos` (Planos 10A e 13): receita e parecer nutricional, retificação por versão nova, estados, imutabilidade no banco, PDF preparado e digitalizada no worker, 2FA ao assinar, entrega e recebimento, link de uso único, verificação pública, cancelamento, LGPD, interruptor do admin | Tabelas e gatilhos dos documentos, link `/documento/<token>`, verificação `/v` |
| 10 | [10-ia.md](10-ia.md) | Módulo `ia` (Plano 11): leitura de laudos com IA, provedor e sandbox, preparo do laudo no worker, portão do envio, cota e custo, erros e novas tentativas, privacidade (o que sai, ZDR, nada em log), como estender, divergências conhecidas; Plano 14A: autorização do paciente (banco só de inclusão, vigência e destino, retirada, canais app, link e papel, e-mails, exportação e anonimização), provedor `bedrock-eu`, `IA_RETENCAO_ZERO`, desvios conscientes; Plano 14B-1: modelos sugeridos por área (`gerar` com ferramentas, laço só de inclusão, validação, origem e aprovação dos modelos, avaliação dos pacotes); Plano 14B-2: resumo do histórico e rascunho de plano (o contrato do que sai, pseudonimização, portão do paciente, fontes conferidas, "Usar como rascunho", selo, rótulos do histórico, textos 1.1, avaliação com prontuários fictícios); Plano 15: IA Nutri do paciente (fluxo do app ao worker, resposta montada e textos fixos, filtro de risco, cota por escopo, pausa de emergência, consentimento e revogação, retenção, fila "Dúvidas dos pacientes", avaliação da conversa); Plano 27: o que do questionário pré-consulta vai à IA (só a anamnese copiada, com a autorização; QP-D24) | Tabelas `ia_tarefas`/`ia_uso`/`ia_gasto_plataforma`/`ia_autorizacoes`/`ia_geracoes_modelos` e as da IA Nutri (`ia_nutri_participacoes`/`ia_nutri_mensagens`/`ia_nutri_consentimentos`/`ia_nutri_pausa`), filas `ia`, `ia-retirada`, `ia-assistente` e as cinco da IA Nutri, cota de IA; runbook em [`docs/operacao/ia.md`](../operacao/ia.md) |
| 11 | [11-exames-enviados.md](11-exames-enviados.md) | Envio de exames pelo paciente (Plano 12, F3-04): fluxo do portal ao worker, rasterização do PDF num processo filho (PDFium em WASM), PDF limpo só com imagens, fila "Exames recebidos", aceite e recusa, transições conferidas no banco, cota, varredura, privacidade e LGPD, como estender, divergências | Tabelas `exam_submissions`/`exam_submission_files`, filas `exame-envio`, `exame-envio-limpar` e `expirar-exame-envio`, orçamento de memória da rasterização (RNF-162); runbook em [`docs/operacao/exames-enviados.md`](../operacao/exames-enviados.md) |
| 12 | [12-financeiro.md](12-financeiro.md) | Financeiro do consultório (Plano 20, PD-30 a PD-33): configurações e categorias, lançamentos com situação calculada, centavos e datas no fuso, travas e gatilho de regras (autoria pelo banco, colunas fixas, paciente bloqueado, sem DELETE), anonimização por função, cobrança da consulta pelos dois caminhos para "Realizada", Resumo, fluxo de caixa, 12 meses e pagamentos pendentes, CSV para o contador, auditoria, Financeiro fora da IA, LGPD (exportação, textos da exclusão, DPA 1.1), testes e E2E, divergências | Tabelas `fin_configuracoes`/`fin_categorias`/`fin_lancamentos`, gatilhos `fin_lancamentos_regras` e `fin_categorias_fixas`, `app_anonimizar_financeiro`, rotas CSV; runbook em [`docs/operacao/financeiro.md`](../operacao/financeiro.md) |

### Seções principais

**1. Visão geral e arquitetura** — [1.1 O produto](01-visao-geral-e-arquitetura.md#11-o-produto) ·
[1.2 Perfis de acesso](01-visao-geral-e-arquitetura.md#12-perfis-de-acesso) ·
[1.3 Stack](01-visao-geral-e-arquitetura.md#13-stack) ·
[1.4 Arquitetura](01-visao-geral-e-arquitetura.md#14-arquitetura-monólito-modular--worker) ·
[1.5 Mapa de `src/`](01-visao-geral-e-arquitetura.md#15-mapa-de-src-e-da-raiz-do-repositório) ·
[1.6 Módulos de domínio](01-visao-geral-e-arquitetura.md#16-módulos-de-domínio-srcmodules) ·
[1.7 Rotas](01-visao-geral-e-arquitetura.md#17-rotas-principais) ·
[1.8 Infraestrutura](01-visao-geral-e-arquitetura.md#18-infraestrutura) ·
[1.9 Variáveis de ambiente](01-visao-geral-e-arquitetura.md#19-variáveis-de-ambiente) ·
[1.10 Cronologia dos planos](01-visao-geral-e-arquitetura.md#110-cronologia-dos-planos) ·
[1.11 Como estender](01-visao-geral-e-arquitetura.md#111-como-estender-com-segurança-resumo)

**2. Banco de dados** — [2.2 Roles](02-banco-de-dados.md#22-roles-e-credenciais) ·
[2.3 Rodar](02-banco-de-dados.md#23-rodar-as-migrations) e [2.4 criar migrations](02-banco-de-dados.md#24-criar-migrations) ·
[2.5 Catálogo de tabelas](02-banco-de-dados.md#25-catálogo-de-tabelas) ·
[2.6 RLS em detalhe](02-banco-de-dados.md#26-rls-em-detalhe) ·
[2.7 Guardas no CI](02-banco-de-dados.md#27-guardas-no-ci) ·
[2.8 Auditoria](02-banco-de-dados.md#28-auditoria) ·
[2.9 Tabelas fora da RLS](02-banco-de-dados.md#29-tabelas-fora-da-rls-e-quem-as-acessa) ·
[2.10 Seeds](02-banco-de-dados.md#210-seeds) ·
[2.11 Tabela nova com `tenant_id`](02-banco-de-dados.md#211-passo-a-passo-tabela-nova-com-tenant_id)
· [2.5.13 Exames do consultório e filhas do exame (Plano 22)](02-banco-de-dados.md#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22) ·
[2.12 Agenda 2 no banco (0130, 0131)](02-banco-de-dados.md#212-agenda-2-plano-23-migrations-0130-e-0131)
· [2.5.13 Exames do consultório e filhas do exame (Plano 22)](02-banco-de-dados.md#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22)
· [2.5.14 Questionário, recordatório e metas (Plano 27)](02-banco-de-dados.md#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1)

**3. Autenticação e acesso** — [3.2 Papéis](03-autenticacao-e-acesso.md#32-papéis) ·
[3.3 Better Auth](03-autenticacao-e-acesso.md#33-configuração-do-better-auth-srclibauthts) ·
[3.5 2FA](03-autenticacao-e-acesso.md#35-verificação-em-duas-etapas-2fa) ·
[3.6 Sessão](03-autenticacao-e-acesso.md#36-sessão-inatividade-e-renovação) ·
[3.7 Guardas por papel](03-autenticacao-e-acesso.md#37-guardas-por-papel) ·
[3.8 Vínculos e `nd_vinculo`](03-autenticacao-e-acesso.md#38-sessão-do-paciente-vínculos-nd_vinculo-e-contexto-conta) ·
[3.10 Convites](03-autenticacao-e-acesso.md#310-convites) ·
[3.12 Aceites](03-autenticacao-e-acesso.md#312-aceites-dpa-e-termo-do-paciente-consents) ·
[3.13 Proxy](03-autenticacao-e-acesso.md#313-proxy-e-redirecionamento-seguro) ·
[3.14 Suspensão](03-autenticacao-e-acesso.md#314-suspensão-de-conta-rn-15-us-004) ·
[3.16 Fluxo de login](03-autenticacao-e-acesso.md#316-fluxo-de-login-completo)

**4. Módulos clínicos e de plataforma** — [4.0 Convenções](04-modulos-clinicos.md#40-convenções-que-todos-os-módulos-seguem) ·
[4.1 Plataforma](04-modulos-clinicos.md#41-plataforma) ·
[4.2 Pacientes e prontuário](04-modulos-clinicos.md#42-pacientes-e-prontuário) ·
[4.2.10 Ficha: Início, Perfil e registro de seções](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1) ·
[4.2.11 Cadastro complementar, lista e "No app"](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2) ·
[4.2.12 Exames do consultório: catálogo, versão, nota e comparativo (Plano 22)](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2) ·
[4.3 Alimentos](04-modulos-clinicos.md#43-alimentos) ([4.3.5 fontes](04-modulos-clinicos.md#435-fontes-de-alimento-plano-19-rn-230-a-rn-233-d1-d7-d29), [4.3.6 micronutrientes](04-modulos-clinicos.md#436-catálogo-de-micronutrientes-plano-19-rn-235-us-231-d9), [4.3.7 perfis de referência](04-modulos-clinicos.md#437-perfis-de-referência-plano-19-rn-238-us-232-d11-d30), [4.3.8 busca por nutriente e equivalentes](04-modulos-clinicos.md#438-busca-por-nutriente-e-equivalentes-plano-19-rn-241-rn-242-us-234-d13-d14)) ·
[4.4 Plano alimentar](04-modulos-clinicos.md#44-plano-alimentar) ([4.4.6 texto livre, dias e busca](04-modulos-clinicos.md#446-editor-texto-livre-dias-da-semana-e-o-diálogo-de-busca-plano-19-rn-243-a-rn-247-us-234-a-us-236), [4.4.8 congelados](04-modulos-clinicos.md#448-congelados-no-formato-novo-e-lercongelados-plano-19-rn-237-d10), [4.4.9 biblioteca](04-modulos-clinicos.md#449-biblioteca-minhas-refeições-e-listas-de-substituição-plano-19-rn-250-rn-251-us-237-us-238-d21-d22), [4.4.10 ligado ao plano](04-modulos-clinicos.md#4410-ligado-ao-plano-listas-receitas-e-materiais-plano-19-rn-252-rn-253-rn-256-us-239-d23-d24)) ·
[4.6 Como estender](04-modulos-clinicos.md#46-como-estender-com-segurança) ·
[4.7 Avaliação física](04-modulos-clinicos.md#47-avaliação-física-plano-21-prs-1-e-2)

**5. Agenda, portal, conteúdo e interface** — [5.1 Agenda](05-agenda-portal-conteudo.md#51-agenda) ·
[5.2 Página pública](05-agenda-portal-conteudo.md#52-página-pública-nslug-rn-16-p05-d11d13) ·
[5.3 Motor de notificações](05-agenda-portal-conteudo.md#53-motor-de-notificações-rn-05-p05-d6-d7) e
[5.3.9 lembretes de rotina](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17) ·
[5.4 Canais](05-agenda-portal-conteudo.md#54-canais) ·
[5.5 Portal do paciente](05-agenda-portal-conteudo.md#55-portal-do-paciente-p-plano-06-layout-g-no-plano-16) ([5.5.2 seções](05-agenda-portal-conteudo.md#552-rotas-e-seções), [5.5.11 mural de Hoje](05-agenda-portal-conteudo.md#5511-hoje-o-mural-plano-16-us-191-43), [5.5.12 respostas](05-agenda-portal-conteudo.md#5512-respostas-no-diário-plano-16-us-192-rn-197-rn-198), [5.5.13 Jornada](05-agenda-portal-conteudo.md#5513-jornada-plano-16-us-194-45), [5.5.14 peso oculto](05-agenda-portal-conteudo.md#5514-não-mostrar-peso-no-app-plano-16-us-195-rn-203-a-rn-206), [5.5.15 plano por dia e "Ligado ao seu plano"](05-agenda-portal-conteudo.md#5515-plano-por-dia-e-ligado-ao-seu-plano-plano-19)) ·
[5.6 Conteúdos](05-agenda-portal-conteudo.md#56-conteúdos-plano-07) ·
[5.7 Interface do painel](05-agenda-portal-conteudo.md#57-interface-do-painel-plano-08) ·
[5.8 Manual guiado](05-agenda-portal-conteudo.md#58-manual-guiado-p08-10-p08-d26-d27) ·
[5.9 Como estender](05-agenda-portal-conteudo.md#59-como-estender-com-segurança) ·
[5.11 Relatórios (Plano 26)](05-agenda-portal-conteudo.md#511-relatórios-plano-26) ·
[5.11 Agenda 2: locais, local fora do painel, visões e impressão](05-agenda-portal-conteudo.md#511-agenda-2-locais-de-atendimento-local-fora-do-painel-e-visões-plano-23-pr-2) ·
[5.12 Agenda 2: solicitações, previsão de retorno e aniversariantes](05-agenda-portal-conteudo.md#512-agenda-2-solicitações-previsão-de-retorno-e-aniversariantes-plano-23-pr-3) ·
[5.13 Agenda 2: filtro de local fora da agenda e decisões do fechamento](05-agenda-portal-conteudo.md#513-agenda-2-filtro-de-local-fora-da-agenda-e-decisões-do-fechamento-plano-23-pr-4)

**Mensagens e recados (Plano 25, PR 2)** — [5.14 Mensagens e recados](05-agenda-portal-conteudo.md#514-mensagens-e-recados-plano-25-pr-2) ·
[2.5.13 Tabelas](02-banco-de-dados.md#2514-mensagens-e-recados-mensagensts-plano-25) ·
[4.2.12 Ficha e titular](04-modulos-clinicos.md#4213-mensagens-na-ficha-e-no-titular-plano-25-pr-2) ·
[3.7 Papel antes da transação e no banco](03-autenticacao-e-acesso.md#mensagens-papel-antes-da-transação-e-no-banco-plano-25-pr-2)
· PR 3: [5.14.12 Anexos](05-agenda-portal-conteudo.md#51412-anexos-da-nutricionista-e-foto-do-paciente-plano-25-pr-3-us-441-us-443-rn-447-rn-454-rn-455-ch-d60-ch-d78-ch-d80) · [5.14.13 Varredura](05-agenda-portal-conteudo.md#51413-varredura-dos-anexos-plano-25-pr-3-rn-474-ch-d59-ch-d81) · [5.14.14 "Responder na conversa"](05-agenda-portal-conteudo.md#51414-responder-na-conversa-plano-25-pr-3-us-447-rn-460-rn-461-ch-d13-ch-d82) ·
[5.14.15 Recados](05-agenda-portal-conteudo.md#51415-recados-plano-25-pr-3-us-448-rn-462-rn-463-rn-456-rn-453-ch-d16-a-ch-d18-ch-d42-ch-d83) · [5.14.16 Texto digitado](05-agenda-portal-conteudo.md#51416-texto-digitado-textodoformulario-e-seminvalidosnobanco-sus-109-rodadas-das-t9-e-t10)

**6. Worker, segurança e operação** — [6.2 Worker pg-boss](06-worker-seguranca-operacao.md#62-worker-pg-boss) ·
[6.3 Segurança](06-worker-seguranca-operacao.md#63-segurança) ·
[6.4 Observabilidade](06-worker-seguranca-operacao.md#64-observabilidade) ·
[6.5 Backup e restauração](06-worker-seguranca-operacao.md#65-backup-e-restauração-rnf-05-regra-10) ·
[6.6 Carga (k6)](06-worker-seguranca-operacao.md#66-teste-de-carga-k6) ·
[6.7 Go-live](06-worker-seguranca-operacao.md#67-checklist-do-go-live) ·
[6.8 Deploy e volta](06-worker-seguranca-operacao.md#68-deploy-e-volta-atrás) ·
[6.9 Incidentes](06-worker-seguranca-operacao.md#69-rotina-de-incidentes) ·
[6.10 O que só o dono faz](06-worker-seguranca-operacao.md#610-o-que-só-o-dono-faz) ·
[6.11 Decisões](06-worker-seguranca-operacao.md#611-decisões-de-projeto-deste-capítulo) ·
[6.12 Agenda 2: vencimento, links com token e saída de um clique](06-worker-seguranca-operacao.md#612-agenda-2-vencimento-links-com-token-e-saída-de-um-clique-plano-23-pr-3) ·
[6.13 Agenda 2: fechamento (PR 4 e AG-D81)](06-worker-seguranca-operacao.md#613-agenda-2-fechamento-do-plano-pr-4-e-ag-d81)
[6.12 Arquivos e anonimização da avaliação física](06-worker-seguranca-operacao.md#612-arquivos-e-anonimização-da-avaliação-física-plano-21)

**7. Testes, qualidade e processo** — [7.3 Vitest + Testcontainers](07-testes-qualidade-e-processo.md#73-vitest--testcontainers) ·
[7.4 Guardas do CI](07-testes-qualidade-e-processo.md#74-guardas-do-ci) ·
[7.5 E2E](07-testes-qualidade-e-processo.md#75-e2e-com-playwright) ·
[7.7 CI e deploy](07-testes-qualidade-e-processo.md#77-pipeline-do-ci-e-deploy) ·
[7.8 Ambiente de dev](07-testes-qualidade-e-processo.md#78-ambiente-de-desenvolvimento) ·
[7.9 Regras do `CLAUDE.md`](07-testes-qualidade-e-processo.md#79-as-10-regras-do-claudemd-com-o-porquê) ·
[7.10 Revisão](07-testes-qualidade-e-processo.md#710-fluxo-de-revisão-a-cada-entrega) ·
[7.11 Plano novo](07-testes-qualidade-e-processo.md#711-como-abrir-um-plano-novo) ·
[7.12 Primeiro dia](07-testes-qualidade-e-processo.md#712-guia-do-primeiro-dia)

**8. Sustentação** — [8.1 Visão geral e estado atual](08-sustentacao.md#81-visão-geral) ·
[8.2 O que roda sozinho](08-sustentacao.md#82-o-que-roda-sozinho-e-onde-ver-que-rodou) ·
[8.3 Rotina periódica](08-sustentacao.md#83-rotina-periódica) ·
[8.4 Serviços externos](08-sustentacao.md#84-catálogo-de-serviços-externos) ·
[8.5 Responsáveis e registro](08-sustentacao.md#85-responsáveis-e-registro) ·
[8.6 Lacunas](08-sustentacao.md#86-lacunas-o-que-hoje-não-é-vigiado)

**9. Documentos assinados e receita** — [9.1 Visão geral e interruptor](09-documentos-assinados.md#91-visão-geral) ·
[9.2 Arquivos do módulo](09-documentos-assinados.md#92-arquivos-do-módulo) ·
[9.3 Banco](09-documentos-assinados.md#93-banco) ·
[9.4 Ciclo do documento](09-documentos-assinados.md#94-ciclo-do-documento) ·
[9.5 Link e verificação](09-documentos-assinados.md#95-link-de-uso-único-e-verificação-pública) ·
[9.6 2FA ao assinar](09-documentos-assinados.md#96-código-do-2fa-no-momento-de-assinar-rn-145-d13) ·
[9.7 Rotas](09-documentos-assinados.md#97-rotas) ·
[9.8 Filas](09-documentos-assinados.md#98-filas-e-varreduras) ·
[9.10 Operação](09-documentos-assinados.md#910-operação) ·
[9.11 Parecer e retificação](09-documentos-assinados.md#911-parecer-nutricional-e-retificação-plano-13)

**10. Inteligência artificial** — [10.1 Visão](10-ia.md#101-visão) ·
[10.2 Peças](10-ia.md#102-peças) ·
[10.3 Fluxo](10-ia.md#103-fluxo) ·
[10.4 Banco](10-ia.md#104-banco) ·
[10.5 Cota e custo](10-ia.md#105-cota-e-custo) ·
[10.6 Erros](10-ia.md#106-erros-e-novas-tentativas-d4-rn-105) ·
[10.7 Privacidade](10-ia.md#107-privacidade) ·
[10.8 Como estender](10-ia.md#108-como-estender) ·
[10.9 Divergências](10-ia.md#109-divergências-conhecidas) ·
[10.10 Autorização do paciente e provedor na UE](10-ia.md#1010-autorização-do-paciente-e-provedor-na-ue-plano-14a) ·
[10.11 Desvios do Plano 14A](10-ia.md#1011-divergências-do-plano-14a-desvios-conscientes) ·
[10.12 Modelos sugeridos pela IA (Plano 14B-1)](10-ia.md#1012-modelos-sugeridos-pela-ia-plano-14b-1) ·
[10.13 IA Nutri — resumo e rascunho (Plano 14B-2)](10-ia.md#1013-ia-nutri--resumo-e-rascunho-plano-14b-2) ·
[10.14 IA Nutri do paciente (Plano 15)](10-ia.md#1014-ia-nutri-do-paciente-plano-15)
· [10.15 Exames do consultório fora da IA (Plano 22)](10-ia.md#1015-exames-do-consultório-fora-da-ia-plano-22-rn-399)

**11. Exames enviados pelo paciente** — [11.1 Visão](11-exames-enviados.md#111-visão) ·
[11.2 Peças](11-exames-enviados.md#112-peças) ·
[11.3 Banco](11-exames-enviados.md#113-banco) ·
[11.4 Arquivos e cota](11-exames-enviados.md#114-arquivos-e-cota) ·
[11.5 Rasterização](11-exames-enviados.md#115-rasterização) ·
[11.6 Privacidade](11-exames-enviados.md#116-privacidade) ·
[11.7 Como estender](11-exames-enviados.md#117-como-estender) ·
[11.8 Divergências](11-exames-enviados.md#118-divergências-conhecidas)

**12. Financeiro do consultório** — [12.1 Visão](12-financeiro.md#121-visão) ·
[12.2 Peças](12-financeiro.md#122-peças) ·
[12.3 Banco](12-financeiro.md#123-banco) ·
[12.4 Configurações, lançamentos e agregados](12-financeiro.md#124-configurações-lançamentos-e-agregados) ·
[12.5 Cobrança da consulta](12-financeiro.md#125-cobrança-da-consulta-us-303-rn-310-a-rn-314) ·
[12.6 Telas](12-financeiro.md#126-telas-navegação-e-manual-guiado) ·
[12.7 CSV](12-financeiro.md#127-csv-para-o-contador-us-306-rn-321) ·
[12.8 Auditoria e privacidade](12-financeiro.md#128-auditoria-e-privacidade) ·
[12.9 LGPD](12-financeiro.md#129-lgpd-us-307-us-309-f-d16-f-d17-f-d22-f-d23) ·
[12.10 Testes e E2E](12-financeiro.md#1210-testes-e-e2e) ·
[12.13 Divergências](12-financeiro.md#1213-divergências-conhecidas) ·
[12.14 Filtro de local (Plano 23)](12-financeiro.md#1214-filtro-de-local-plano-23-pr-4)

### Onde cada assunto mora

Cada assunto tem um capítulo dono, com o detalhe. Os outros capítulos trazem um resumo de uma ou duas frases e um link.

| Assunto | Capítulo dono | Citado também em |
|---|---|---|
| Cobrança pelo Asaas (estados × pagamento, webhook, renovação, conciliação, proporcional, dias úteis, nota fiscal) | [§4.z](04-modulos-clinicos.md) | §2.aa, `docs/operacao/cobranca-asaas.md` |
| Biblioteca NutriDeby (planos alimentares prontos: conteúdo e carga, busca, uso no paciente, selo de IA, totais) | [§4.8](04-modulos-clinicos.md#48-biblioteca-nutrideby-planos-alimentares-prontos) | §2.bb, §7.17, §10.13.4 |
| Variáveis de ambiente (todas) | [§1.9](01-visao-geral-e-arquitetura.md#19-variáveis-de-ambiente) | §3.18, §5.10, §6.2.1, §6.5.3 (só as do assunto) |
| Listas e guardas de RLS/auditoria | [§2.7](02-banco-de-dados.md#27-guardas-no-ci) | §7.4.1 (o porquê) |
| Tabela nova com `tenant_id` | [§2.11](02-banco-de-dados.md#211-passo-a-passo-tabela-nova-com-tenant_id) | §1.11, §7.4.4 |
| Limites de login | [§3.3](03-autenticacao-e-acesso.md#limite-de-tentativas) | §6.3.4 (todos os limites) |
| Proxy e rotas protegidas | [§3.13](03-autenticacao-e-acesso.md#313-proxy-e-redirecionamento-seguro) | §6.3.3 |
| Suspensão do tenant | [§3.14](03-autenticacao-e-acesso.md#314-suspensão-de-conta-rn-15-us-004) | §5.3.8 (lembretes) |
| Armazenamento, cota e URL assinada | [§4.1.3](04-modulos-clinicos.md#413-armazenamento-com-cota-e-url-assinada-rn-18-regra-9-do-claudemd) | §6.3.6, §6.3.7 |
| Monitor de backup e disco | [§4.1.4](04-modulos-clinicos.md#414-monitoramento-de-backup-e-disco-rnf-05-rnf-13) | §6.5.6 |
| Filas do worker (34) | [§6.2.3](06-worker-seguranca-operacao.md#623-filas) | §4.5, §5.10, §9.8 |
| Lembretes de rotina por push (configuração, plano do dia, envio, "a nutricionista não religa", LGPD) | [§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17) | §1.6, §1.10, §2.5.11, §2.7, §2.8, §6.2.3 |
| Ficha do paciente (abas Início e Perfil, cabeçalho com a última avaliação, registro de seções do Início, Adicionar) | [§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1) | §1.6, §1.7, §1.10, §1.11, §2.8.3, §5.8.1, §7.4.3, §7.4.5, §9.1, §10.13 |
| Cadastro complementar e CPF, nome social, lista de pacientes (abas, ordem, menu "Ações"), "Cadastro incompleto", "No app do paciente" (Plano 18, PR 2) | [§4.2.11](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2) | §2.5.1 e §2.5.4 (`patient_cadastro`), §2.6.2 e §3.8 (contexto do paciente aberto pela nutricionista), §4.2.8 e §4.2.9 (LGPD), §6.8.1 (volta atrás), §10.13.1 (nome social na máscara), §6.6 (carga, CS-263) |
| Exames do consultório: catálogo, faixas e modelos de nota, modelos de solicitação, lançar do catálogo, editar com versão, classificação e "Ver referência", nota de interpretação, comparativo (Plano 22, PR 2) | [§4.2.12](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2) | §2.5.13 (banco), §2.8 (entidades `exames_nota` e `exames_versoes`), §4.2.5, §4.2.9 (exportação), §5.8.1 (guias), §10.15 (fora da IA) |
| Avaliação física (método, fase, protocolos com portão, versões, fotos e anexos, Evolução 2, o que o app e a IA recebem, exportação e PDF) | [§4.7](04-modulos-clinicos.md#47-avaliação-física-plano-21-prs-1-e-2) | §2.5.12, §2.6.8, §2.7, §2.8, §6.8.1, §6.12 |
| Plano alimentar 2 (fontes TACO/USDA/TBCA, micronutrientes, perfis de referência, busca por nutriente e equivalentes, texto livre, dias da semana, minhas refeições, listas de substituição, ligado ao plano, congelados) | [§4.3](04-modulos-clinicos.md#43-alimentos), [§4.4](04-modulos-clinicos.md#44-plano-alimentar) | §2.5.12 (banco), §5.5.15 (app), §5.6.5 (RN-12 ampliada), §6.2.3 (`plano-pdf-2`), §6.8.1 (volta atrás), §10.14.3 (IA Nutri) |
| Documentos assinados (receita, parecer, retificação, link, verificação) | [cap. 9](09-documentos-assinados.md) | §1.6, §1.7, §2.5, §2.7, §2.9, §6.2.3, §6.3, §7.4 |
| Backup e restauração | [§6.5](06-worker-seguranca-operacao.md#65-backup-e-restauração-rnf-05-regra-10) | §1.8 |
| CI, imagem e deploy | [§7.7](07-testes-qualidade-e-processo.md#77-pipeline-do-ci-e-deploy) | §1.8 (diagrama), §6.8; runner próprio: `docs/operacao/runner-proprio.md` e `infra/runner/` |
| Matriz de isolamento | [§7.4.2](07-testes-qualidade-e-processo.md#742-a-matriz-de-isolamento-testisolamentotestts) | §2.7 |
| Tela nova (painel e portal) | [§7.4.5](07-testes-qualidade-e-processo.md#745-checklist-tela-nova) | §1 (rotas), §3.17, §5.9 |
| Volta atrás de um deploy | [§6.8.1](06-worker-seguranca-operacao.md#681-roteiro-de-volta-atrás) | §1.8, §7.7 |
| Segredo vazado (troca de variável) | [§6.9.1](06-worker-seguranca-operacao.md#691-segredo-vazado) | §6.10 |
| Rotina periódica, registro e responsáveis | [§8.3](08-sustentacao.md#83-rotina-periódica), [§8.5](08-sustentacao.md#85-responsáveis-e-registro) | §6.10; `docs/operacao/sustentacao.md` |
| Serviços externos, cotas e vencimentos | [§8.4](08-sustentacao.md#84-catálogo-de-serviços-externos) | §1.8, §6.4, §6.5 |
| IA de laudos (provedor, cota, privacidade, liberação), autorização do paciente (Plano 14A), modelos sugeridos por área (Plano 14B-1), resumo do histórico e rascunho de plano (Plano 14B-2), IA Nutri do paciente (Plano 15) | [cap. 10](10-ia.md) | §1.9, §2.5.10, §2.6.8, §6.2.3, §6.3.8, §6.10, §7.4, §8.4; `docs/operacao/ia.md` (runbook), `docs/operacao/go-live.md` |
| Portal do paciente no layout G (seções, mural de Hoje, respostas, Jornada, peso oculto, guia do portal) | [§5.5](05-agenda-portal-conteudo.md#55-portal-do-paciente-p-plano-06-layout-g-no-plano-16), [§5.7.6](05-agenda-portal-conteudo.md#576-portal-tokens-faixa-e-fontes-p08-d18-layout-g-no-plano-16), [§5.8.4](05-agenda-portal-conteudo.md#584-manual-guiado-do-portal-plano-16-t14-us-199-rn-212-pm-g10) | §1.7, §1.10, §4 (exportação), §6.8.1 (voltar atrás), §7.4.5, cap. 11; `docs/operacao/app-paciente.md` (runbook) |
| Questionário pré-consulta, recordatório 24 h e metas (Plano 27): o banco (PR 1) | [§2.5.14](02-banco-de-dados.md#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1) | §1.10, §2.5.1, §2.6, §2.7, §2.8.2, §2.10, §4.2.3 (anamnese), §7.4.2, §7.5; `docs/operacao/questionario-metas.md` (runbook) |
| Questionário pré-consulta (Plano 27, PR 2: modelos, envio automático, envio, link sem login, resposta, worker, cópia para a anamnese, auditoria, LGPD, IA) | [§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2) | §1.6, §1.7, §1.10, §2.6, §4.2.3, §4.2.8, §4.2.9, §5.4.1, §5.4.3, §5.5.16 (no app), §5.8.1, §6.2.3, §6.3.1, §6.3.4, §6.8.1, §7.4.3, §7.5; `docs/operacao/questionario-metas.md` §2 |
| Metas do paciente (Plano 27, PR 3: biblioteca e sugestões, metas na ficha, registro do dia, Início e "No app", auditoria, LGPD) | [§4.2.15](04-modulos-clinicos.md#4215-metas-do-paciente-plano-27-pr-3) | §1.6, §1.7, §1.10, §2.5.14, §2.8.3, §4.2.8, §4.2.9, §5.5.2, §5.5.11, §5.5.17 (no app), §5.8.1, §6.6, §6.8.1, §7.4.3, §7.5; `docs/operacao/questionario-metas.md` §3 |
| Financeiro do consultório (lançamentos, cobrança da consulta, pagamentos pendentes, relatórios, CSV, LGPD do Financeiro, DPA 1.1) | [cap. 12](12-financeiro.md) | §1.6, §1.7, §1.10, §2.5.12, §2.6.8, §2.7, §2.8, §3.7, §3.12, §4.2.6, §4.2.8, §4.2.9, §5.1.8, §5.7.4, §5.8.1, §6.8.1, §7.4, §7.5, §10.8; `docs/operacao/financeiro.md` (runbook) |
| Agenda 2 (locais de atendimento, `garantirLocaisIniciais`, horários por local, local na página pública, no portal, no link e nas mensagens, visões Dia/Semana/Mês/Lista, filtros, impressão; Plano 23, PR 2) | [§5.11](05-agenda-portal-conteudo.md#511-agenda-2-locais-de-atendimento-local-fora-do-painel-e-visões-plano-23-pr-2) | §1.6, §1.7, §1.10, §4.1.2 (Perfil sem o link padrão), §7.4.3 (guarda do `publico`), §7.5 (`agenda-2.spec.ts`) |
| Agenda 2, PR 3: status `solicitada` e a chave "Confirmar os pedidos antes de marcar", pedido do paciente e da pessoa nova, fila "Solicitações", vencimento, previsão de retorno, seção "Consultas" da ficha, aniversariantes (autorização, envio, saída de um clique) | [§5.12](05-agenda-portal-conteudo.md#512-agenda-2-solicitações-previsão-de-retorno-e-aniversariantes-plano-23-pr-3) | §1.6, §1.7, §1.10, [§2.12](02-banco-de-dados.md#212-agenda-2-plano-23-migrations-0130-e-0131) (tabelas, gatilhos, funções, `STATUS_OCUPA`), [§6.12](06-worker-seguranca-operacao.md#612-agenda-2-vencimento-links-com-token-e-saída-de-um-clique-plano-23-pr-3) (vencimento no job `notificacoes`, rotas com token, limites, DKIM); `docs/operacao/agenda-2.md` (runbook) |
| Agenda 2, PR 4 e fechamento: filtro "Local" na lista de pacientes e no Financeiro (Lançamentos, 12 meses, CSV com "Sem local"), arquivados com histórico nos filtros (AG-D79), retirar a autorização de aniversário sem confirmação (AG-D80), sem "não confirmado" de horário passado (AG-D81), "Link da chamada" só leitura na consulta do paciente com sala (AG-D82), SUS-108 nos rádios do local | [§5.13](05-agenda-portal-conteudo.md#513-agenda-2-filtro-de-local-fora-da-agenda-e-decisões-do-fechamento-plano-23-pr-4) | §1.6, §1.10, §4.2 (`listarPacientes`, `filtroDaUrl`), [§6.13](06-worker-seguranca-operacao.md#613-agenda-2-fechamento-do-plano-pr-4-e-ag-d81) (AG-D81 no vencimento), [§12.14](12-financeiro.md#1214-filtro-de-local-plano-23-pr-4); `docs/operacao/agenda-2.md` (volta atrás do PR 4) |
| Exames enviados pelo paciente (envio, rasterização, revisão, memória) | [cap. 11](11-exames-enviados.md) | §6.4 (#3, limites do worker), §7.7 (orçamento da imagem e filtro de documentação); `docs/operacao/exames-enviados.md` (runbook) |
| Mensagens e recados (liberação com TCLE, pausa, envio, "Lida", caixa e contador, horário, avisos, telas do painel e do app, guias; no PR 3, anexos e foto, varredura, "Responder na conversa" e recados; Plano 25) | [§5.14](05-agenda-portal-conteudo.md#514-mensagens-e-recados-plano-25-pr-2) | §1.5, §1.6, §1.7, §1.10, §2.5.1, §2.5.14, §2.6.8, §2.7, §2.8, §3.7, §4.2.13 (ficha, exportação, anonimização), §5.7.4, §7.3, §7.4, §7.5, §10.14.10 (fila "Dúvidas da IA Nutri"); `docs/operacao/mensagens.md` (runbook) |
| Site profissional e opiniões dos pacientes (Plano 28: o banco, o site público, a foto, a autorização, a moderação, a LGPD) | [§2.13](02-banco-de-dados.md#213-site-profissional-e-opiniões-no-banco-plano-28-pr-2) e [§5.15](05-agenda-portal-conteudo.md#515-site-profissional-e-opiniões-dos-pacientes-plano-28-pr-2) | §3.7, §4.2.8, §6.8.1, §7.16 |
| Início em registro de cartões e busca do painel (Plano 28, PR 1, Fase B) | [§4.4b](04-modulos-clinicos.md#44b-início-em-registro-de-cartões-e-busca-do-painel-plano-28) | §3.7, §5.15.1, §7.16 |

---

## Como manter este manual

**Quando.** No **fechamento de cada plano**, no mesmo PR curto de docs que sobe a spec para a versão seguinte e
atualiza o backlog (ex.: PR #15, `plano-08-fechamento`; passo 9 de
[§7.11](07-testes-qualidade-e-processo.md#711-como-abrir-um-plano-novo)). Correção pontual (bug, débito) que muda o que
um capítulo afirma também atualiza o capítulo no próprio PR.

**Fonte de verdade = código.** Toda afirmação técnica cita o arquivo e a linha ou a função. Ao atualizar, confira no
código, não na memória nem só na spec.

Roteiro do fechamento:

1. Atualize "Conferido contra" (commit e data) aqui e no [cap. 1](01-visao-geral-e-arquitetura.md), e a faixa de
   migrations (`ls drizzle/*.sql`).
2. Para cada tabela nova: linha no catálogo ([§2.5](02-banco-de-dados.md#25-catálogo-de-tabelas)) e na matriz de
   proteção; listas novas ou alteradas de `src/db/rls-guard.ts` e `src/db/audit-guard.ts` em [§2.7](02-banco-de-dados.md#27-guardas-no-ci).
3. Fila nova em `QUEUES` (`src/jobs/queues.ts`): linha em [§6.2.3](06-worker-seguranca-operacao.md#623-filas).
4. Variável nova em `src/env.ts`: linha em [§1.9](01-visao-geral-e-arquitetura.md#19-variáveis-de-ambiente).
5. Módulo, rota ou tela nova: [§1.6](01-visao-geral-e-arquitetura.md#16-módulos-de-domínio-srcmodules),
   [§1.7](01-visao-geral-e-arquitetura.md#17-rotas-principais) e o capítulo do domínio.
6. Decisões do plano (Dx) que mudam arquitetura: no capítulo do assunto, com o número da decisão; linha nova na
   [cronologia](01-visao-geral-e-arquitetura.md#110-cronologia-dos-planos).
7. Confira as divergências: remova as resolvidas (spec corrigida ou código alterado), registre as novas no capítulo e
   na [lista consolidada](#divergências-spec--código-consolidadas).
8. Linhas citadas (`arquivo:N`) envelhecem rápido. Prefira citar a função quando o arquivo mudou muito.
9. Confira os links internos (cada link `capítulo.md#âncora` aponta para um título que existe; a âncora é o título em
   minúsculas, sem pontuação, com hífens no lugar dos espaços) e não duplique detalhe:
   escreva no capítulo dono e ponha um link nos outros ([Onde cada assunto mora](#onde-cada-assunto-mora)).

Nunca copie valor de segredo, nem os valores fictícios do CI, do `Dockerfile` ou do seed do E2E. Nunca consulte o banco
de produção para escrever o manual (regra 5 do `CLAUDE.md`).

---

## Glossário

### Domínio

| Termo | Significado | Fonte |
|---|---|---|
| Tenant | A conta de uma nutricionista (consultório). Isola todos os dados dela. Linha em `tenants` | Spec, Apêndice B; [§2.5](02-banco-de-dados.md#25-catálogo-de-tabelas) |
| Plano efetivo | O plano que vale hoje para o consultório, derivado de `assinatura_estado` e `plano` (`isenta` e `teste` valem `completo`; `so_exportar` e `encerrada`, nenhum). SQL `app_plano_efetivo`, TypeScript `planoEfetivo` | [§2.aa](02-banco-de-dados.md), `src/modules/planos/recursos.ts` |
| Recurso pago | Recurso com plano mínimo em `RECURSO_PLANO_MINIMO`; só se confere por `podeUsar`/`exigirRecurso` | [§4.x](04-modulos-clinicos.md), `src/modules/planos/catalogo.ts` |
| Cobrança | Um pedido de pagamento do consultório ao Asaas (linha em `cobrancas`). Tem tipo (`periodo` ou `diferenca`), forma (cartão, PIX ou boleto) e status (`criando`, `agendada`, `pendente`, `vencida`, `paga`, `cancelada`, `estornada`, `falhou`). A verdade dela é a cobrança relida no Asaas, nunca o corpo do webhook | [§4.z](04-modulos-clinicos.md), `src/modules/cobranca/` |
| Diferença | A cobrança avulsa da troca para um plano maior: o proporcional dos dias que restam do período (`tipo = 'diferenca'`). O plano novo vale quando ela é paga | [§4.z](04-modulos-clinicos.md), `regras/periodo.ts` |
| Agendada | Status da cobrança da assinatura do cartão que ainda não é devida (vencimento depois do período pago ou a mais de 10 dias). Não conta como cobrança aberta; vira `pendente` pela conciliação | [§4.z](04-modulos-clinicos.md), `regras/status.ts` |
| Conciliação | O job de hora em hora (aos :30) que relê no Asaas o que o webhook pode ter perdido: cobranças abertas, `criando` sem resposta, assinaturas sobrando, notas paradas e eventos parados | [§4.z](04-modulos-clinicos.md), `src/modules/cobranca/conciliacao.ts` |
| Biblioteca NutriDeby | Os planos alimentares prontos da plataforma (`biblioteca_*`), iguais para todos os consultórios. Diferente da "biblioteca do consultório" (minhas refeições e listas de substituição) | [§4.8](04-modulos-clinicos.md#48-biblioteca-nutrideby-planos-alimentares-prontos) |
| `ENTRADAS` | Lista, por área, dos arquivos que conferem um recurso pago ou o limite de pacientes; vigiada por `pontos-de-entrada.test.ts` | `src/modules/planos/entradas/` |
| Debby | A primeira cliente (piloto) do produto | Spec §1 |
| Dono | Dono do servidor e do produto. Aprova merge, reinício, mudança no Easypanel e no banco de produção | `CLAUDE.md`, regra 6; [§6.10](06-worker-seguranca-operacao.md#610-o-que-só-o-dono-faz) |
| Admin | Usuário da plataforma que cria e suspende contas. Não tem contexto de tenant e nunca lê tabela 🔒 | Spec §3; `src/db/tenant.ts:61` |
| Admin | Usuário da plataforma que cria e suspende contas. Não tem contexto de tenant e nunca lê tabela 🔒 | Spec §3; `src/db/tenant.ts:57` |
| Admin | Usuário da plataforma que cria e suspende contas. Não tem contexto de tenant e nunca lê tabela 🔒 | Spec §3; `src/db/tenant.ts:58` |
| Paciente / titular | A pessoa atendida. "Titular" é o termo da LGPD para o dono dos dados (pedidos de exportação e exclusão) | Spec, US-018 e US-046 |
| Vínculo | Relação (consultório, prontuário) de uma conta de paciente. Uma conta pode ter vínculos em vários consultórios; o escolhido fica no cookie `nd_vinculo` | Spec, Apêndice B; `src/lib/paciente-session.ts` (`COOKIE_VINCULO`) |
| DPA | Contrato de tratamento de dados entre a nutricionista (controladora) e a plataforma (operadora); aceite em `consents` | Spec, Apêndice B; [§3.12](03-autenticacao-e-acesso.md#312-aceites-dpa-e-termo-do-paciente-consents) |
| Termo | Termo de consentimento do paciente, versionado; aceite em `consents` | [§3.12](03-autenticacao-e-acesso.md#312-aceites-dpa-e-termo-do-paciente-consents) |
| Prazo de guarda / anonimização | Tempo que o prontuário bloqueado é guardado antes de o job `retencao-lgpd` anonimizar o titular | [§4.2.8](04-modulos-clinicos.md#428-lgpd-arquivar-pedido-de-exclusão-e-anonimização-us-018-rnf-08) |
| Plano publicado | Versão imutável do plano alimentar; no máximo 1 por paciente (RN-01) | [§4.4.3](04-modulos-clinicos.md#443-publicação-com-versão-rn-01-us-025-plano-04-d10) |
| TACO | Tabela Brasileira de Composição de Alimentos, 4ª ed. (INT-04), carregada por migration | [§4.3.1](04-modulos-clinicos.md#431-taco-4ª-ed-e-seed-int-04-us-020) |
| Fonte do alimento | De onde vem o alimento: `foods.fonte` = `taco`, `usda`, `tbca` ou `propria` ("Meu alimento"), com o selo "TACO", "USDA (EUA)", "TBCA" ou "Meu alimento". Tabela pública (`tenant_id` nulo) é só leitura; o rótulo sai sempre de `fonte`, nunca de `tenant_id` (Plano 19, RN-230) | [§4.3.5](04-modulos-clinicos.md#435-fontes-de-alimento-plano-19-rn-230-a-rn-233-d1-d7-d29) |
| USDA / TBCA | USDA FoodData Central (Foundation 2026-04-30 e SR Legacy 2018-04, EUA, CC0): 6622 alimentos com o nome traduzido e o original em inglês, carregados pelo PR do seed, seguinte ao do código (D29, Tarefa 12, [§4.3.9](04-modulos-clinicos.md#439-seed-da-usda-plano-19-tarefa-12-rn-231-rnf-231)). TBCA (USP): lugar pronto, carga desligada (`TBCA_AUTORIZADA = false`) até a autorização dos coordenadores (D7) | [§4.3.5](04-modulos-clinicos.md#435-fontes-de-alimento-plano-19-rn-230-a-rn-233-d1-d7-d29) |
| Catálogo de nutrientes | As 31 chaves de micronutrientes aceitas em `foods.micros`, nos congelados e nos perfis (`NUTRIENTES`, `src/modules/alimentos/nutrientes.ts`; RN-235). Micronutrientes nunca vão às telas do app do paciente (RN-240) | [§4.3.6](04-modulos-clinicos.md#436-catálogo-de-micronutrientes-plano-19-rn-235-us-231-d9) |
| Perfil de referência | Metas e máximos de nutrientes que a nutricionista cadastra, com a fonte obrigatória (`referencias_nutrientes`, `staff_only`); a plataforma não traz nenhum pronto. A publicação congela o perfil no plano (`referencia_congelada`) e zera `referencia_id` (RN-238, D30) | [§4.3.7](04-modulos-clinicos.md#437-perfis-de-referência-plano-19-rn-238-us-232-d11-d30) |
| Equivalentes | Alimentos do mesmo grupo com a quantidade que dá a mesma energia (ou o mesmo nutriente, com a energia a ±10%), com o critério escrito na tela e "Sugestão: confira antes de usar." (RN-242) | [§4.3.8](04-modulos-clinicos.md#438-busca-por-nutriente-e-equivalentes-plano-19-rn-241-rn-242-us-234-d13-d14) |
| Texto livre (modo do plano) | `meal_plans.modo = 'livre'`: cada refeição tem um texto ("O que comer", `meals.descricao_livre`) no lugar dos alimentos; VET e distribuição opcionais, com aviso na publicação (RN-243, RN-244) | [§4.4.6](04-modulos-clinicos.md#446-editor-texto-livre-dias-da-semana-e-o-diálogo-de-busca-plano-19-rn-243-a-rn-247-us-234-a-us-236) |
| Perfil de dia | Os dias da semana com exatamente o mesmo conjunto de refeições ("Segunda a sexta", "Sábado e domingo"); o total do dia é sempre o do perfil, nunca a soma de todas as refeições (`perfisDeDia`, `dias.ts`; RN-246, RN-247). Não confundir com o perfil de referência | [§4.4.6](04-modulos-clinicos.md#446-editor-texto-livre-dias-da-semana-e-o-diálogo-de-busca-plano-19-rn-243-a-rn-247-us-234-a-us-236) |
| Congelado (`lerCongelados`) | A cópia dos valores de cada item gravada na publicação (`meal_items.nutrientes`), desde o Plano 19 com fonte, versão da tabela, fonte de origem e micros; `lerCongelados` é o único leitor e aceita o formato antigo (RN-237) | [§4.4.8](04-modulos-clinicos.md#448-congelados-no-formato-novo-e-lercongelados-plano-19-rn-237-d10) |
| Minhas refeições / lista de substituição | A biblioteca do consultório para os planos (`staff_only`, sem paciente): refeições prontas para carregar e listas de grupos de alimentos que se trocam entre si (RN-250, RN-251) | [§4.4.9](04-modulos-clinicos.md#449-biblioteca-minhas-refeições-e-listas-de-substituição-plano-19-rn-250-rn-251-us-237-us-238-d21-d22) |
| Ligado ao plano | Listas de substituição (cópia congelada em `plano_listas_substituicao`) e receitas, orientações e vídeos (`plano_conteudos`) ligados a um plano; o paciente vê só os do plano **publicado**, em "Ligado ao seu plano", e o conteúdo fora da audiência abre pela exceção ampliada da RN-12 (RN-252, RN-253) | [§4.4.10](04-modulos-clinicos.md#4410-ligado-ao-plano-listas-receitas-e-materiais-plano-19-rn-252-rn-253-rn-256-us-239-d23-d24), [§5.5.15](05-agenda-portal-conteudo.md#5515-plano-por-dia-e-ligado-ao-seu-plano-plano-19) |
| Avisos da publicação | O que não barra a publicação mas a nutricionista precisa ver (plano em texto livre sem VET, dia sem refeição): a action devolve os avisos e a tela mostra "Publicar mesmo assim" (D31) | [§4.4.3](04-modulos-clinicos.md#443-publicação-com-versão-rn-01-us-025-plano-04-d10) |
| TMB / GET / VET | Taxa metabólica basal / gasto energético total / valor energético total do plano | Spec, Apêndice A e B |
| Audiência | Quem vê um conteúdo da biblioteca (todos, etiqueta ou pacientes escolhidos), aplicada no banco (RN-12) | [§5.6.5](05-agenda-portal-conteudo.md#565-audiência-no-banco-rn-12-p07-d2) |
| Link da consulta | `/consulta/<token>`, assinado por HMAC e amarrado ao e-mail do paciente; ação sem login | Spec, Apêndice B; [§5.1.7](05-agenda-portal-conteudo.md#517-link-assinado-da-consulta-p05-d20) |
| Página pública | `/n/<slug>`: agendamento sem login, com Turnstile e código por e-mail (RN-16) | [§5.2](05-agenda-portal-conteudo.md#52-página-pública-nslug-rn-16-p05-d11d13) |
| Evolution API | Serviço autohospedado que conecta o WhatsApp de cada consultório (INT-01, Plano 05) | [§5.4.2](05-agenda-portal-conteudo.md#542-whatsapp-pela-evolution-api-int-01-p05-d1d5) |
| Manual guiado | Ajuda dentro do painel para a nutricionista (`src/modules/ajuda`, Plano 08) | [§5.8](05-agenda-portal-conteudo.md#58-manual-guiado-p08-10-p08-d26-d27) |
| Documento assinado / receita | Documento com validade profissional emitido no prontuário (receita de suplementos e fitoterápicos, Plano 10A; parecer nutricional, Plano 13), imutável depois do preparo e verificável por código | [cap. 9](09-documentos-assinados.md) |
| Parecer nutricional | Documento assinado sobre os exames lançados: cópia congelada dos exames escolhidos (nunca o laudo), avaliação, conduta e encaminhamentos, sem diagnóstico de doença (Plano 13, US-141) | [§9.11.2](09-documentos-assinados.md#9112-parecer-do-rascunho-à-assinatura) |
| Retificação / versão | Correção de um documento assinado por uma versão nova (`versao + 1`, `retifica_id`) com motivo obrigatório; assinada, leva a anterior a "substituido" (Plano 13, US-148, RN-146) | [§9.11.3](09-documentos-assinados.md#9113-retificação-us-148-rn-146-rn-147) |
| Código de verificação | 12 caracteres Crockford (`XXXX-XXXX-XXXX`) impressos com o QR no PDF; a verificação pública em `/v/<código>` não mostra nada do paciente | [§9.5](09-documentos-assinados.md#95-link-de-uso-único-e-verificação-pública) |
| Digitalizada | Assinatura à mão: a nutricionista envia fotos das páginas assinadas com o código do 2FA e o worker monta um PDF novo (opção E da D1 da spec de documentos) | [§9.4.2](09-documentos-assinados.md#942-assinatura-digitalizada-rn-157-d4-d24) |
| Link do documento | `/documento/<token>`: entrega a quem não tem o app, com código de 6 dígitos por e-mail e sessão de 15 min | [§9.5](09-documentos-assinados.md#95-link-de-uso-único-e-verificação-pública) |
| Interruptor "Documentos" | `tenants.documentos_liberados`, ligado pelo admin só depois da liberação para uso real (Plano 10A, D20). Desde a `0100`, só muda fora de `withTenant` | [§9.1](09-documentos-assinados.md#91-visão-geral) |
| Leitura de laudo com IA | A IA lê o laudo anexado ao exame e devolve os valores como **sugestão**; nada entra no prontuário sem a nutricionista marcar e salvar (F3-01, Plano 11) | [cap. 10](10-ia.md) |
| Tarefa de IA / sugestão | Uma linha de `ia_tarefas` por pedido; a sugestão (`resultado`) fica guardada até ser aplicada, descartada, cancelada ou vencer (7 dias) e depois é esvaziada | [§10.4](10-ia.md#104-banco) |
| Interruptor "IA" | `tenants.ia_liberada`, ligado pela admin na coluna "IA" só depois da liberação para uso real (A-06); em produção, recusado com textos provisórios (D22) | [§10.1](10-ia.md#101-visão) |
| Aditivo de IA | Complemento do DPA aceito pela nutricionista ao ativar a IA; linha `ia-aditivo-<versão>` em `consents` (A-D20) | [§10.2](10-ia.md#102-peças) |
| Aviso de IA / ciência do paciente | **Legado do Plano 11** (substituído pela autorização no Plano 14A, RN-128): aviso de privacidade sobre IA entregue a cada paciente (por e-mail ou em mãos). As colunas ficam em `patients`, congeladas desde a `0109`; a exportação as mostra só se preenchidas | [§10.7](10-ia.md#107-privacidade) |
| "Não usar IA" | **Legado do Plano 11**: recusa do paciente marcada pela nutricionista (`patients.ia_recusada_em`, US-103), congelada desde a `0109`; no lugar dela, a retirada da autorização | [§10.7](10-ia.md#107-privacidade) |
| Autorização de IA | Consentimento específico do paciente para o uso de IA com os dados dele (Plano 14A, A-D23 a A-D25): um evento por linha em `ia_autorizacoes` (`autorizou`, `retirou`, `pedido_email`), só de inclusão; vale para a versão, os usos e o **destino** em que foi dada. Canais: app, link do e-mail (sem login) e termo em papel | [§10.10](10-ia.md#1010-autorização-do-paciente-e-provedor-na-ue-plano-14a) |
| Destino (IA) | Para onde o dado vai: `anthropic-us`, `bedrock-eu` ou `teste` (`DESTINO_DO_PROVEDOR`); gravado na autorização e, no portão do envio, em `ia_tarefas.destino` (RN-109, D6) | [§10.10.3](10-ia.md#10103-destino-rn-109-d6) |
| Retenção zero (`IA_RETENCAO_ZERO`) | Interruptor que o dono liga quando a retenção zero do provedor está confirmada; sem ele, nenhum uso com dado de paciente (D9, `estadoIaComPaciente`) | [§10.7](10-ia.md#107-privacidade) |
| Código de referência (termo) | 12 caracteres Crockford (`XXXX-XXXX-XXXX`) de tenant, paciente, versão e destino, impressos em cada página do termo em papel da autorização de IA; a nutricionista digita o código lido no papel ao salvar e o sistema recusa o de outro texto | [§10.10.5](10-ia.md#10105-os-canais-app-link-e-papel) |
| Cota de IA / teto da plataforma | Limite mensal em US$ por consultório (`ia_cota_mensal_usd`, padrão 15) e teto mensal da plataforma inteira (`IA_TETO_GLOBAL_MENSAL_USD`); o custo é reservado antes do envio e acertado depois | [§10.5](10-ia.md#105-cota-e-custo) |
| ZDR | *Zero data retention*: o provedor não guarda o laudo depois da resposta; pré-condição para dado real (A-D4) | [§10.7](10-ia.md#107-privacidade) |
| Sandbox / fake (IA) | Provedores sem rede: `sandbox` (resposta fixa, dev e E2E) e `fake` (programável, testes). Os dois são recusados em produção | [§10.2](10-ia.md#102-peças) |
| Resumo do histórico / rascunho de plano (IA) | Os dois usos da IA Nutri com dado de paciente pseudonimizado (Plano 14B-2): o resumo do prontuário antes da consulta, com cada frase ligada ao registro de onde veio, e o primeiro rascunho do plano a partir das metas da nutricionista, com as contas do sistema. Tipos `resumo_historico` e `rascunho_plano` de `ia_tarefas` | [§10.13](10-ia.md#1013-ia-nutri--resumo-e-rascunho-plano-14b-2) |
| Pseudonimização / contrato do que sai | Só as categorias de `CATEGORIAS_POR_USO` (`campos-enviados.ts`) saem, com a idade no lugar do nascimento, índices locais `#n` e o texto livre pela máscara (`pseudonimizar.ts`: nome, e-mail, telefone e CPF do paciente); um teste compara o contrato com o texto da autorização 1.1 | [§10.13.1](10-ia.md#10131-o-que-sai-e-a-pseudonimização-d8d11-rn-115-rn-120) |
| Selo de IA | "Elaborado com apoio de IA e revisado pela nutricionista" no PDF e no app do plano publicado com apoio de IA: nasceu de "Usar como rascunho", da Biblioteca NutriDeby ou de modelo sugerido pela IA, ou recebeu conteúdo marcado de modelo ou refeição salva (`meal_plans.ia_origem_em`, `com_apoio_ia`, RN-117, art. 37 da Res. CFN nº 856/2026); no editor, "Criado com apoio de IA" | [§10.13.4](10-ia.md#10134-selo-rn-117-a-d13-d16) |
| IA Nutri do paciente | A conversa do paciente com a IA sobre o **próprio plano publicado** e as orientações publicadas, dentro de Plano no app (`/p/plano/ia`, F3-02, Plano 15): liberada pela nutricionista paciente por paciente e com consentimento próprio (`ia_nutri_consentimentos`, 1.0); o modelo só classifica e aponta trechos. O nome visto pelo paciente é `NOME_IA_NUTRI`; não confundir com o lado da nutricionista da §10.13 | [§10.14](10-ia.md#1014-ia-nutri-do-paciente-plano-15) |
| Resposta montada | O texto que o paciente lê quando a pergunta é sobre o plano: frase fixa do tipo + os trechos citados, **relidos do banco** na sessão de paciente, com a fonte + frase final (`montarResposta`, RN-172, D21); nenhuma palavra do modelo | [§10.14.1](10-ia.md#10141-o-fluxo-42-com-os-nomes-reais) |
| Texto fixo | Resposta pronta de `TEXTOS_FIXOS` (`textos.ts`) para risco, sintoma, suplemento ou remédio, mudança de plano, peso, fora do escopo, "Não encontrei…", falha e indisponível; o banco guarda só o código (`ia_nutri_mensagens.texto_fixo`, DP-4) e a tela traduz | [§10.14.10](10-ia.md#101410-telas-textos-fixos-e-manual-guiado) |
| Pausa da plataforma (IA Nutri) | Desligamento de **emergência** da IA Nutri em todos os consultórios (RN-185): a linha única de `ia_nutri_pausa`, que nasce não pausada (★ DO-1 = não, D37), com "Pausar"/"Retomar" em Admin › Servidor; `IA_NUTRI_DESLIGADA=1` é a segunda barreira | [§10.14.5](10-ia.md#10145-a-pausa-de-emergência-e-as-duas-barreiras-rn-185-dp-1-do-1-do-5) |
| Fila "Dúvidas dos pacientes" | As perguntas que o paciente enviou à nutricionista pela IA Nutri e as mensagens com sinal de risco (no topo); ela abre e **marca como vista** — sem resposta escrita pela plataforma (D24 = b) | [§10.14.10](10-ia.md#101410-telas-textos-fixos-e-manual-guiado) |
| Seção (portal) | Uma das cinco partes do app do paciente na faixa do topo — Hoje, Jornada, Plano, Exames (condicional), Eu; toda tela do portal marca uma (Plano 16) | [§5.5.2](05-agenda-portal-conteudo.md#552-rotas-e-seções) |
| Mural (Hoje) | A lista de Hoje no app do paciente: refeição perto do horário, registros, comentários da nutricionista e avisos do consultório, composta na leitura (sem tabela, não é chat) | [§5.5.11](05-agenda-portal-conteudo.md#5511-hoje-o-mural-plano-16-us-191-43) |
| Resposta à refeição | "Comi assim" / "Comi outra coisa": registro do diário com `resposta` e a cópia `refeicao_do_plano` ("{nome} · {HH:MM}") | [§5.5.12](05-agenda-portal-conteudo.md#5512-respostas-no-diário-plano-16-us-192-rn-197-rn-198) |
| Jornada | Seção do app com a linha do tempo dos atendimentos, as medidas, as orientações e a próxima consulta; a mini-jornada é o resumo na faixa de Hoje | [§5.5.13](05-agenda-portal-conteudo.md#5513-jornada-plano-16-us-194-45) |
| "Não mostrar peso no app" | Opção por paciente, ligada só pela equipe (`patients.peso_oculto_no_app_em`): peso e IMC não chegam ao aparelho; o prontuário e as exportações não mudam | [§5.5.14](05-agenda-portal-conteudo.md#5514-não-mostrar-peso-no-app-plano-16-us-195-rn-203-a-rn-206) |
| Lembrete de rotina | Aviso por push configurado pela nutricionista por paciente — água, refeições do plano (com o pedido opcional de registro no diário), suplemento ou lembrete livre —, enviado pelo job `lembretes-rotina` entre 06:00 e 22:00 no fuso do consultório, no máximo 24 por dia; nunca por WhatsApp, e-mail ou `notifications` (Plano 17). O paciente desliga cada um ou pausa todos; a nutricionista não religa | [§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17); `src/modules/lembretes/` |
| Slot (lembrete de rotina) | Um instante de envio do plano do dia (`Slot`, `src/modules/lembretes/slots.ts:19`): o minuto local, o tipo que define o texto e os ids dos lembretes fundidos naquele minuto. Sai no máximo uma vez, até 10 min depois do horário | [§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17) |
| Marca de envio | `lembretes_rotina_envios.ultimo_slot_em`: o último slot enviado de cada lembrete, gravado pelo worker com upsert condicional **antes** do envio (o que garante o "no máximo uma vez"); `staff_only` e fora da auditoria | [§2.5.11](02-banco-de-dados.md#2511-lembretes-de-rotina-lembretests-plano-17) |
| Ficha do paciente (Início, Perfil) | O prontuário no painel (`/painel/pacientes/{id}`), em abas. **Início** reúne o que já foi feito (cartão Resumo, botão Adicionar, bloco da IA e as seções); **Perfil** guarda o cadastro, o "Acesso ao app" e as etiquetas (Plano 18, D12) | [§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1) |
| Seção do Início / registro de seções | Cada bloco do Início ("Plano alimentar (2)"…): contador e os 3 últimos com rótulo genérico, data e situação, sem conteúdo clínico nem `auditRead`. Uma `SecaoDaFicha` por arquivo em `src/modules/ficha/secoes/`, na lista `SECOES_DA_FICHA`, onde os outros planos penduram as suas (Plano 18, D14) | [§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1) |
| Financeiro | O caixa do consultório no painel (`/painel/financeiro`, Plano 20): só da nutricionista, nada vai ao paciente. Não é a cobrança da plataforma (que não existe) | [cap. 12](12-financeiro.md) |
| Lançamento | Uma entrada ou saída do Financeiro (`fin_lancamentos`): valor em centavos, categoria do mesmo tipo, vencimento, data do recebimento ou do pagamento (vazia = em aberto), forma, descrição curta e, só na entrada, o paciente. Não se apaga: cancela-se com motivo | [§12.4.2](12-financeiro.md#1242-lançamentos-us-301-us-302-rn-304-rn-306-rn-308-rn-309-rn-315) |
| Situação do lançamento / data de referência | Calculada, sem coluna: Cancelado > Recebido/Pago > Em atraso (vencimento antes de hoje no fuso) > Previsto. O recebido/pago conta no mês do pagamento; o em aberto, no do vencimento | [§12.1](12-financeiro.md#121-visão) |
| Cobrança da consulta | A entrada criada sozinha quando a consulta passa a "Realizada" (pela presença ou pelo atendimento ligado), com o valor da consulta configurado, na categoria "Consultas"; uma ativa por consulta. A correção para "Faltou" só avisa | [§12.5](12-financeiro.md#125-cobrança-da-consulta-us-303-rn-310-a-rn-314) |
| Pagamentos pendentes | Entradas **com paciente**, não canceladas e sem recebimento, previstas ou em atraso, agrupadas por paciente; nunca só "Pendências" (a agenda tem as pendências de presença). Nada é enviado ao paciente | [§12.4.3](12-financeiro.md#1243-resumo-fluxo-12-meses-e-pendências-us-304-a-us-306-rn-307-rn-311) |
| Saldo do caixa / saldo atual | O saldo informado nas Configurações numa data (o do início desse dia); o saldo atual soma a ele os recebidos e subtrai os pagos, não cancelados, com pagamento nessa data ou depois | [§12.4.3](12-financeiro.md#1243-resumo-fluxo-12-meses-e-pendências-us-304-a-us-306-rn-307-rn-311) |
| Adicionar (ficha) | Botão único do Início que abre o diálogo "Adicionar ao prontuário" (grupos Avaliações, Prescrições e, quando usado, Outros): link para a aba com o foco no formulário, ou a Server Action da aba Documentos (Plano 18, D15, D25) | [§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1) |
| Contrato do registro (`SecaoDaFicha`) | O que uma seção do Início declara: `id`, `titulo`, `aba` ou `verTodos` (caminho absoluto em `/painel/`, para "Ver todos" fora da ficha), `disponivel` (monótona no total), `resumo`, `leitura?: { entidade }` (só a seção que devolve dado auditado: `inicio.ts` grava **um** `auditRead` dela quando há itens), `adicionar?` (grupos Avaliações, Prescrições e Outros; destino `href` ou ação) e `noApp?` (contagem no contexto do paciente) | `src/modules/ficha/tipos.ts:38`; [§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1) |
| Cadastro complementar | Os campos da Res. CFN 594/2017 que não estão em `patients` (CPF, nome social, identidade de gênero, estado civil, escolaridade, ocupação, nacionalidade, naturalidade, telefone fixo, endereço, observação), na tabela filha `patient_cadastro`, uma linha por paciente; os valores só na aba Perfil (Plano 18, D1, D20) | [§4.2.11](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2); [§2.5.4](02-banco-de-dados.md#254-prontuário-pacientests) |
| Nome social | Nome pelo qual o paciente pede para ser chamado (preenchido só a pedido dele): primeiro na tela da ficha e o único na lista; na impressão e no `prontuario.pdf`, o nome civil vem primeiro e "Nome social: …" logo depois; na IA, só na máscara (Plano 18, D7, RN-266, RN-282) | [§4.2.11](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2) |
| "Cadastro incompleto" | Nota do cartão Resumo do Início com os dados da lista fechada que faltam ("faltam {itens}." ou "faltam {n} dados."), calculada só pela presença dos campos, sem `auditRead` (Plano 18, RN-269) | `src/modules/ficha/incompleto.ts` |
| "No app do paciente" | O que o paciente vê hoje no app, pela nutricionista: o cartão do Início, o selo "No app" nos itens das seções e a página `/painel/pacientes/{id}/app`; contado com a RLS do paciente (contexto sem login aberto por `no-app.ts`), só números, datas e ids (Plano 18, D16, D24, RN-279, RN-281) | `src/modules/ficha/no-app.ts:84`; [§4.2.11](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2) |
| `TxDePaciente` | Tipo marcado da transação no contexto do paciente: só `no-app.ts` o cria (depois de conferir no banco o papel e o paciente) e só os `noApp.contar`/`noApp.visiveis` das seções o recebem; impede contar o "No app" numa transação `nutri` por engano | `src/modules/ficha/tipos.ts:22`; [§3.8](03-autenticacao-e-acesso.md#38-sessão-do-paciente-vínculos-nd_vinculo-e-contexto-conta) |
| Selo "No app" | Marca nos itens das seções do Início que o paciente vê no app, decidida pelos ids que `noAppDoPaciente` acha no contexto do paciente (nunca reproduzida na sessão `nutri`) | `src/app/painel/pacientes/[id]/page.tsx:27` |
| Catálogo de exames | A lista de exames do **consultório** (`exames_catalogo`, só a equipe): nome, unidade, outros nomes, componentes (o painel, como "Hemograma completo"), faixas do consultório e modelos de nota. Nasce vazio; "Nomes de exames para começar" traz só nomes. Exames, modelos e documentos guardam **cópia** do nome, sem FK (Plano 22, RN-370 a RN-375) | [§4.2.12](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2) |
| Faixa do laudo | A faixa de referência impressa no laudo, copiada pela nutricionista para a linha do exame (`refMin`/`refMax` em `exams.valores`, opcionais, limites inclusivos); base da classificação neutra (Plano 22, RN-376) | `src/modules/pacientes/exames.ts` (`lerLinhasComErros`) |
| Faixa do consultório | Faixa que a nutricionista define no catálogo, sempre com a fonte (sexo do cadastro, idade em anos completos, "A partir de" inclusivo, "Abaixo de" exclusivo, categoria de uma lista fechada sem nome de doença); mostra a categoria "(faixa do consultório)" ao lado do resultado, só no painel, calculada na leitura (Plano 22, RN-374, RN-380, RN-381, EP-D11) | `src/modules/exames/classificacao.ts` |
| Classificação neutra | "Abaixo da referência", "Dentro da referência" ou "Acima da referência", pela faixa do laudo, calculada na leitura e nunca gravada (`classificarNeutra`), sempre com o aviso "Classificação automática pela faixa de referência informada. Não é diagnóstico." (Plano 22, RN-379, RN-381) | `src/modules/exames/classificacao.ts:24` |
| Nota de interpretação | Texto da nutricionista sobre um exame (`exam_interpretacoes`, só de inclusão: cada "Salvar nota" é uma versão nova, "Apagar nota" grava texto nulo); não vai ao app, ao PDF, à IA nem ao comparativo; sai no `dados.json` nos dois escopos (Plano 22, RN-383, EP-D19, EP-D61) | [§4.2.12](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2) |
| Solicitação de exames | Tipo de documento assinado `solicitacao_exames` (Plano 22, PR 4): título fixo "Solicitação de exames laboratoriais", 1 a 40 exames (cópia do nome; um painel sai como um item), indicação clínica e orientações opcionais, **sem** laboratório; mesma base da receita (preparo, digitalizada, verificação, portal sem o conteúdo na tela). "Lançar resultados" abre o "Novo exame" com uma linha por exame | [§9.12.3](09-documentos-assinados.md#9123-solicitação-de-exames-laboratoriais-t8-us-376-us-377-rn-388-a-rn-391-ep-d1-a-ep-d7) |
| Fórmula magistral fitoterápica | Item `formula_fitoterapica` da receita (Plano 22): 2 a 10 compostos vegetais com nomenclatura botânica conferida (binômio, sem termo não vegetal), forma farmacêutica, via e posologia; exige a habilitação em Fitoterapia (salvar, preparar e assinar) e muda a declaração do preparo | [§9.12.4](09-documentos-assinados.md#9124-fórmula-magistral-fitoterápica-e-marcação-mínima-t9-us-378-rn-392-rn-395-ep-d26-a-ep-d28-ep-d31) |
| Item salvo | Um item da receita guardado com nome na biblioteca do consultório (`prescricao_itens_salvos`, só a equipe), validado pelo mesmo Zod; "Adicionar item salvo" **copia** para a receita (sem FK) | [§9.12.5](09-documentos-assinados.md#9125-itens-salvos-e-modelos-de-prescrição-t10a-t10b-us-379-rn-393-rn-394-ep-d29-ep-d30) |
| Modelo de prescrição | Itens (1 a 20) e orientações guardados com nome (`prescricao_modelos`), sem justificativa de uso nem dado do paciente; "Carregar modelo" grava a receita pelo caminho do "Salvar rascunho" (tudo ou nada) | [§9.12.5](09-documentos-assinados.md#9125-itens-salvos-e-modelos-de-prescrição-t10a-t10b-us-379-rn-393-rn-394-ep-d29-ep-d30) |
| Marcação mínima | O formato das orientações novas (`orientacoesFormato: 'marcacao'`): parágrafo, lista com "- " e `**negrito**`, lido por `lerMarcacao` em blocos e desenhado como componentes — nunca HTML | [§9.12.4](09-documentos-assinados.md#9124-fórmula-magistral-fitoterápica-e-marcação-mínima-t9-us-378-rn-392-rn-395-ep-d26-a-ep-d28-ep-d31) |
| Mensagens / conversa | A conversa por texto entre a nutricionista e o paciente, no painel (`/painel/mensagens`) e no app (`/p/mensagens`); uma por paciente e consultório (`chat_conversas`), guardada como prontuário até a anonimização; sem tempo real (Plano 25) | [§5.14](05-agenda-portal-conteudo.md#514-mensagens-e-recados-plano-25-pr-2) |
| Liberar a conversa (TCLE de telenutrição) | O ato da nutricionista que abre a conversa individual, com a forma do aceite — termo assinado ou aceite por escrito, nunca verbal (CH-D3) — e a confirmação de que o paciente (ou o responsável legal) concordou e recebeu o comprovante; o banco guarda quando, quem e o nome e o CRN do momento (CH-D74) | [§5.14.2](05-agenda-portal-conteudo.md#5142-liberação-tcle-pausa-e-retomada-us-440-us-450-rn-441-rn-442-rn-475-ch-d3-ch-d39-ch-d74-ch-d75) |
| Pausar a conversa | O paciente continua vendo as mensagens, mas nenhum dos lados envia mensagem individual; a retomada não pede novo TCLE | [§5.14.2](05-agenda-portal-conteudo.md#5142-liberação-tcle-pausa-e-retomada-us-440-us-450-rn-441-rn-442-rn-475-ch-d3-ch-d39-ch-d74-ch-d75) |
| Carimbo profissional | Nome profissional e CRN do consultório (`tenants.nome_profissional`, `tenants.crn`, com o prefixo: "CRN-4 12345") copiados pelo gatilho para cada mensagem e recado da nutricionista e para a liberação e a pausa; sem ele, liberar, pausar e enviar são recusados (RN-475) | [§2.5.14](02-banco-de-dados.md#2514-mensagens-e-recados-mensagensts-plano-25) |
| Marcador de leitura / "Lida" | `chat_leituras.lida_ate` de cada lado (`consultorio`, `paciente`): a `criada_em` da última mensagem do outro lado que a tela carregou, resolvida no SQL pelo id; só avança. "Lida" é a última mensagem própria que o outro lado já passou (CH-D40, CH-D72) | [§5.14.4](05-agenda-portal-conteudo.md#5144-leitura-lida-e-cursores-rn-446-rn-448-rn-452-rn-453-ch-d40-ch-d72) |
| Horário de atendimento por mensagens | Faixas por dia da semana que o app mostra ao paciente; só informa (nunca impede o envio) e decide quando sai o e-mail à nutricionista (RN-451, RN-458) | [§5.14.6](05-agenda-portal-conteudo.md#5146-horário-de-atendimento-por-mensagens-us-446-rn-451-rn-472-ch-d70-ch-d73-ch-d76) |
| Recado | Aviso do consultório a vários pacientes com app, copiado para a conversa de cada um (`recados` + uma cópia em `chat_mensagens` com `recado_id`), com push e sem e-mail; até 10 por dia e 500 destinatários, imutável, revisado antes de enviar; "Lido por" conta as cópias que o paciente já passou (Plano 25, PR 3) | [§5.14.15](05-agenda-portal-conteudo.md#51415-recados-plano-25-pr-3-us-448-rn-462-rn-463-rn-456-rn-453-ch-d16-a-ch-d18-ch-d42-ch-d83) |
| Fila "Dúvidas da IA Nutri" | O nome, desde o Plano 25, da fila "Dúvidas dos pacientes" do Plano 15: aba de Mensagens em `/painel/duvidas`, com o mesmo comportamento (CH-D45) | [§10.14.10](10-ia.md#101410-telas-textos-fixos-e-manual-guiado) |
| Local de atendimento | Consultório, clínica ou sala de videoconferência do consultório (`locais_atendimento`, só a equipe): presencial ou online, um **principal**, arquivável; cada regra de horário e cada consulta nova tem um local, e a modalidade é o tipo dele (Plano 23) | [§5.11.1](05-agenda-portal-conteudo.md#5111-locais-de-atendimento-us-400-rn-400-a-rn-405); [§2.12](02-banco-de-dados.md#212-agenda-2-plano-23-migrations-0130-e-0131) |
| Sala fixa | O `link_sala` de um local online: nunca chega ao paciente nem ao público; na consulta marcada pelo paciente nesse local, o banco a copia para o link da consulta (`appointments_link_da_sala`), e o "Alterar" mostra "Sala fixa do local" só leitura (AG-D82) | [§5.13.4](05-agenda-portal-conteudo.md#5134-decisões-ag-d79-a-ag-d82) |
| Pedido de consulta (`solicitada`) | Com a chave "Confirmar os pedidos antes de marcar" ligada, o que o paciente marca pelo app nasce `solicitada` (o banco decide) e segura o horário até a nutricionista aceitar ou recusar em "Solicitações", ou vencer em `inicio − antecedência` (`prazoDoPedido`, `src/modules/agenda/status.ts:105`) | [§5.12.1](05-agenda-portal-conteudo.md#5121-o-status-solicitada-e-a-chave-us-407-rn-420-a-rn-423) |
| Pessoa nova (pedido aguardando) | Pedido da página pública de quem ainda não é paciente: fica em `public_booking_requests` aguardando, sem cadastro, até o aceite (que cria o paciente e a consulta) | [§5.12.3](05-agenda-portal-conteudo.md#5123-pessoa-nova-pela-página-pública-rn-424-rn-424a-rn-425-rn-426-rn-429) |
| Previsão de retorno | Data opcional registrada no atendimento (`consultations.retorno_previsto_em`, "Retorno previsto"), mostrada na agenda ("Previsões de retorno") e na seção "Consultas" do Início da ficha | [§5.12.6](05-agenda-portal-conteudo.md#5126-previsão-de-retorno-us-410-rn-430-ag-d73-ag-d76) |
| Autorização de aniversário | Prova só de inclusão (`aniversario_autorizacoes`) de que o paciente autorizou ou retirou a mensagem de aniversário (pela nutricionista, no app ou pelo link do e-mail); vale a última (`autorizacaoQueConta`, `src/modules/agenda/aniversarios.ts:82`) | [§5.12.8](05-agenda-portal-conteudo.md#5128-aniversariantes-lista-e-autorização-us-412-a-us-414-rn-431-rn-433-rn-435) |
| Filtro de local (histórico) / "Sem local" | O seletor "Local" da lista de pacientes e do Financeiro: os locais ativos e, à parte ("Arquivados"), os arquivados com histórico (AG-D79); no Financeiro, "Sem local" (`sem_local`) = lançamento sem consulta ou de consulta sem local | [§5.13](05-agenda-portal-conteudo.md#513-agenda-2-filtro-de-local-fora-da-agenda-e-decisões-do-fechamento-plano-23-pr-4) |
| Anexo do chat | Imagem (JPG, PNG, HEIC) ou PDF da nutricionista, ou foto do paciente, até 10 MB, na conversa; a imagem vira JPEG sem metadados no worker (`chat_anexo_original` → `chat_anexo`), e só o `chat_anexo` pronto é servido, com `auditRead` (Plano 25, PR 3) | [§5.14.12](05-agenda-portal-conteudo.md#51412-anexos-da-nutricionista-e-foto-do-paciente-plano-25-pr-3-us-441-us-443-rn-447-rn-454-rn-455-ch-d60-ch-d78-ch-d80) |
| "Responder na conversa" | A nutricionista responde pela conversa a dúvida que a IA Nutri encaminhou; a dúvida vira `respondida` e sai da fila, salvo com sinal de risco, que continua até "Marcar como vista" (CH-D82) | [§5.14.14](05-agenda-portal-conteudo.md#51414-responder-na-conversa-plano-25-pr-3-us-447-rn-460-rn-461-ch-d13-ch-d82) |
| Avaliação (física) | Uma linha de `anthropometry`: as medidas de um dia (peso, altura, circunferências, diâmetros, joelho), a fase da vida, a composição corporal por **um** método, a observação e, desde o Plano 21, fotos, anexos e versões. Linha legada = gravada antes do Plano 21, com método e fase nulos | [§4.7](04-modulos-clinicos.md#47-avaliação-física-plano-21-prs-1-e-2); [§2.5.12](02-banco-de-dados.md#2512-avaliação-física-avaliacao-fisicats-plano-21) |
| Fase da vida | `anthropometry.fase`: `adulto`, `idoso` ou `gestante` (com idade gestacional e peso antes da gestação). Decide o que a composição aceita (a gestante só `nenhum` ou `bioimpedancia`), agrupa a Evolução e o PDF e impede comparar pontos de fases diferentes. Nula na linha legada: lida por `faseDaAvaliacao` (60 anos ou mais na data = idoso) | [§4.7.1](04-modulos-clinicos.md#471-método-fase-e-a-linha-legada-rn-333-rn-338-rn-341) |
| Método de composição | `anthropometry.metodo_composicao`: `nenhum`, `dobras` (protocolo de dobras e Siri), `bioimpedancia` (valores digitados do equipamento) ou `weltman` (dois abdomes). Um por avaliação: os resultados de métodos diferentes não se comparam, e o app e a IA só recebem o %G de dobras. Nulo na linha legada: lido por `metodoDaAvaliacao` | [§4.7.1](04-modulos-clinicos.md#471-método-fase-e-a-linha-legada-rn-333-rn-338-rn-341) |
| Versão da avaliação | Uma linha de `anthropometry_versoes`: a avaliação **como era antes** de uma edição (o OLD das 20 colunas clínicas), com a justificativa, quem alterou e quando. Só de inclusão e exigida pelo banco na mesma transação do UPDATE; só a equipe vê ("Versões anteriores"), e o titular recebe os valores pela exportação | [§2.5.12](02-banco-de-dados.md#2512-avaliação-física-avaliacao-fisicats-plano-21); [§4.7.3](04-modulos-clinicos.md#473-serviço-registrar-editar-com-versão-excluir-detalhe-e-versões-rn-342-rn-343-rn-350-rn-368) |
| MLG / EER | Massa livre de gordura (calculada pelo servidor da avaliação do próprio paciente, só para Katch-McArdle e Tinsley) / *Estimated Energy Requirement* (IOM 2005, NASEM 2023): dá o GET direto, sem TMB e sem fator | [§4.7.10](04-modulos-clinicos.md#4710-gasto-energético-2-plano-21-pr-3-rn-356-a-rn-366) |
| Portão por fórmula (`validada`) | Cada protocolo, ferramenta e fórmula do Plano 21 tem `validada`; só os do Apêndice A do MVP (JP 3, JP 7 e Siri) nasceram `true`; em 13/12/2026 a P-08 ligou as fórmulas de gasto (menos Schofield com peso e altura), as 13 atividades e o teto. Item `false` não aparece na tela e o servidor o recusa ("Protocolo indisponível."). Ligar = PR de uma linha **mais** o exemplo do artigo em `formulas-portao.test.ts` (P-08 da Debby) | [§4.7.2](04-modulos-clinicos.md#472-fórmulas-ferramentas-e-o-portão-af-d34-c-332-rn-339-rn-340-rn-356) |
| Recepção (papel `recepcao`) | Quarto valor de `user.app_role`, depois de `admin`, `nutri` e `paciente` (Plano 26): a pessoa que cuida da agenda e do cadastro dos pacientes sob termo de confidencialidade e 2FA obrigatório. A sessão dela nasce com negação por padrão (`recepcao_negada` em toda tabela com `tenant_id`) e só toca o que `RECEPCAO_LIBERADO` libera; até 3 ativas por consultório. [§2.6.9](02-banco-de-dados.md#269-sessão-da-recepção-plano-26-pr-2) |
| `equipe_membros` | Tabela do Plano 26: uma linha por conta da recepção do consultório (`papel`, `financeiro`, `convidada_por`, `desativada_em` e `desativada_por`); o aceite do termo fica em `consents`. O último acesso vem de `user.ultimo_acesso_em` |
| `EQUIPE_LIGADA` | Constante de `src/modules/plataforma/equipe-textos.ts` (não é variável do Easypanel): `true` desde 07/12/2026 (PR 4). Desligada, `/painel/configuracoes/equipe` responde 404, o cartão "Equipe" some e toda action da Equipe recusa. Voltar atrás = reverter o commit que a ligou |
| Termo de confidencialidade da equipe | Texto `sigilo-equipe` (versão em vigor em `SIGILO_EQUIPE_VERSAO`), aceito no convite e gravado em `consents`; versão nova pede novo aceite em `/conta/acesso-desativado` (`docs/operacao/recepcao.md`) |
| Site profissional | A página de apresentação do consultório em `/n/<slug>` (foto, chamada, apresentação, áreas, formação, contatos, redes, "Onde atendo" e opiniões), em três estilos (Claro, Verde, Areia). Linha de `site_profissional`; só aparece com a linha publicada e o CRN e o nome profissional no Perfil | [§5.15](05-agenda-portal-conteudo.md#515-site-profissional-e-opiniões-dos-pacientes-plano-28-pr-2) |
| Opinião | A nota (1 a 5) e o comentário que um paciente com conta dá sobre o atendimento, uma por paciente (`opinioes`). Nasce anônima ("Paciente"); aparecer no site exige a **autorização** dele (caixa à parte, com o texto versionado `opiniao-publicar-n.n`) **e** a publicação da nutricionista | [§2.13](02-banco-de-dados.md#213-site-profissional-e-opiniões-no-banco-plano-28-pr-2) |
| Moderação | O ato da nutricionista de "Publicar" ou "Não publicar" uma opinião `nova`; só com autorização de pé. Mudança do paciente (nota, comentário, nome) volta a opinião a `nova` | [§5.15](05-agenda-portal-conteudo.md#515-site-profissional-e-opiniões-dos-pacientes-plano-28-pr-2) |
| Titular com acesso (ao portal) | Paciente `ativo`, não anonimizado e com conta: só a opinião dele vai ao site e à média pública (SP-D40); ele consegue retirar a autorização no app | [§2.13.4](02-banco-de-dados.md#2134-as-funções) |
| Registro de cartões | `CARTOES_DO_INICIO`: a lista de cartões do Início (`id`, `aparece`, `ler`); plano novo pendura o cartão com uma linha e um componente | [§4.4b](04-modulos-clinicos.md#44b-início-em-registro-de-cartões-e-busca-do-painel-plano-28) |
| Catálogo de telas / `FORA_DA_BUSCA` | A lista de telas que a busca do cabeçalho acha (`TELAS_DO_PAINEL`) e a lista, com motivo, das telas que de propósito não entram; a guarda inversa quebra o CI com tela nova que não está em nenhuma | [§7.16](07-testes-qualidade-e-processo.md#716-testes-do-plano-28-site-opiniões-início-e-busca) |

### Isolamento e banco

| Termo | Significado | Fonte |
|---|---|---|
| RLS | Row-Level Security: o Postgres filtra as linhas pelo contexto da transação. Habilitada **e forçada** em toda tabela com `tenant_id` | `drizzle/0000_base_roles_e_rls.sql:30`; [§2.6](02-banco-de-dados.md#26-rls-em-detalhe) |
| 🔒 | Na spec §7 e no manual: tabela com `tenant_id` sob RLS | Spec §7 |
| GUC (`app.*`) | Variáveis de sessão do Postgres que a RLS lê: `app.tenant_id`, `app.role`, `app.patient_id`, `app.user_id`, `app.ip` | `src/db/tenant.ts:101-106`; [§2.6.1](02-banco-de-dados.md#261-os-gucs-do-contexto) |
| `withTenant(ctx, fn)` | Abre a transação com o contexto aplicado (`set_config(…, true)`). Toda consulta a tabela com `tenant_id` passa por ele (regra 1) | `src/db/tenant.ts:93` |
| `withConta(userId, fn)` | Contexto `conta`: a conta de paciente, sem tenant, procurando os próprios vínculos. Só `src/modules/portal/vinculos.ts` usa | `src/db/tenant.ts:121`; Plano 06, D2 |
| Contexto (papel) | Valor de `app.role`: `nutri`, `paciente`, `worker`, `publico` ou, desde o Plano 26, `recepcao` (`TenantRole`), mais `conta` via `withConta`. O admin não tem contexto | `src/db/tenant.ts:19`; [§2.6.3](02-banco-de-dados.md#263-contextos) |
| GUC (`app.*`) | Variáveis de sessão do Postgres que a RLS lê: `app.tenant_id`, `app.role`, `app.patient_id`, `app.user_id`, `app.ip` | `src/db/tenant.ts:95-100`; [§2.6.1](02-banco-de-dados.md#261-os-gucs-do-contexto) |
| `withTenant(ctx, fn)` | Abre a transação com o contexto aplicado (`set_config(…, true)`). Toda consulta a tabela com `tenant_id` passa por ele (regra 1) | `src/db/tenant.ts:87` |
| `withConta(userId, fn)` | Contexto `conta`: a conta de paciente, sem tenant, procurando os próprios vínculos. Só `src/modules/portal/vinculos.ts` usa | `src/db/tenant.ts:115`; Plano 06, D2 |
| GUC (`app.*`) | Variáveis de sessão do Postgres que a RLS lê: `app.tenant_id`, `app.role`, `app.patient_id`, `app.user_id`, `app.ip` | `src/db/tenant.ts:96-101`; [§2.6.1](02-banco-de-dados.md#261-os-gucs-do-contexto) |
| `withTenant(ctx, fn)` | Abre a transação com o contexto aplicado (`set_config(…, true)`). Toda consulta a tabela com `tenant_id` passa por ele (regra 1) | `src/db/tenant.ts:88` |
| `withConta(userId, fn)` | Contexto `conta`: a conta de paciente, sem tenant, procurando os próprios vínculos. Só `src/modules/portal/vinculos.ts` usa | `src/db/tenant.ts:116`; Plano 06, D2 |
| Contexto (papel) | Valor de `app.role`: `nutri`, `paciente`, `worker` ou `publico` (`TenantRole`), mais `conta` via `withConta`. O admin não tem contexto | `src/db/tenant.ts:14`; [§2.6.3](02-banco-de-dados.md#263-contextos) |
| Contexto `publico` | Páginas sem login (página pública, link da consulta, horários livres). Negado em toda tabela por `publico_negado`, salvo o que `PUBLICO_LIBERADO` lista | `src/db/tenant.ts:8-13`; Plano 05, D11 |
| `semConta` | Paciente agindo sem sessão de login (link da consulta, WhatsApp, convite, link do documento, link da autorização de IA; desde o Plano 15, o contexto da IA Nutri lido pelo worker; desde o Plano 18, a contagem do "No app do paciente" pela nutricionista, em `no-app.ts`). Lista fechada em `SEM_CONTA_PERMITIDOS`; não lê `patient_cadastro` | `src/db/tenant.ts:44` |
| `tenant_isolation` / `patient_isolation` | Políticas base: linha do tenant do contexto; na sessão de paciente, só as linhas do próprio `patient_id` | `drizzle/0000_base_roles_e_rls.sql:30-50` |
| `STAFF_ONLY` | Lista de tabelas que o paciente nunca vê, nem as próprias linhas (notas privadas, etiquetas, regras da agenda…). Política RESTRICTIVE `staff_only` por `app_enable_staff_only` | `src/db/rls-guard.ts:105`; `drizzle/0020_rls_etiquetas.sql:3` |
| `PUBLICO_LIBERADO` | Tabelas e comandos que o contexto `publico` pode usar, cada um com o motivo. `app_allow_publico` no SQL | `src/db/rls-guard.ts:147`; `drizzle/0051_rls_consultas.sql:19` |
| `PACIENTE_ESCREVE` | Tabelas e comandos que a sessão de paciente pode gravar. O resto nega por `paciente_sem_<cmd>`. `app_allow_paciente_escrita` no SQL | `src/db/rls-guard.ts:194`; `drizzle/0070_paciente_sem_escrita.sql:25` |
| `CONTEUDO_POR_AUDIENCIA` | Tabelas de conteúdo sem `patient_id` que o paciente lê pela audiência (política `paciente_conteudo_visivel`) | `src/db/rls-guard.ts:252`; `drizzle/0083_audiencia_conteudos.sql:42` |
| `PUBLICO_LIBERADO` | Tabelas e comandos que o contexto `publico` pode usar, cada um com o motivo. `app_allow_publico` no SQL | `src/db/rls-guard.ts:143`; `drizzle/0051_rls_consultas.sql:19` |
| `PACIENTE_ESCREVE` | Tabelas e comandos que a sessão de paciente pode gravar. O resto nega por `paciente_sem_<cmd>`. `app_allow_paciente_escrita` no SQL | `src/db/rls-guard.ts:190`; `drizzle/0070_paciente_sem_escrita.sql:25` |
| `CONTEUDO_POR_AUDIENCIA` | Tabelas de conteúdo sem `patient_id` que o paciente lê pela audiência (política `paciente_conteudo_visivel`) | `src/db/rls-guard.ts:249`; `drizzle/0083_audiencia_conteudos.sql:42` |
| `PUBLICO_LIBERADO` | Tabelas e comandos que o contexto `publico` pode usar, cada um com o motivo. `app_allow_publico` no SQL | `src/db/rls-guard.ts:146`; `drizzle/0051_rls_consultas.sql:19` |
| `PACIENTE_ESCREVE` | Tabelas e comandos que a sessão de paciente pode gravar. O resto nega por `paciente_sem_<cmd>`. `app_allow_paciente_escrita` no SQL | `src/db/rls-guard.ts:193`; `drizzle/0070_paciente_sem_escrita.sql:25` |
| `CONTEUDO_POR_AUDIENCIA` | Tabelas de conteúdo sem `patient_id` que o paciente lê pela audiência (política `paciente_conteudo_visivel`) | `src/db/rls-guard.ts:251`; `drizzle/0083_audiencia_conteudos.sql:42` |
| `RLS_EXCEPTIONS` | Tabelas com `tenant_id` fora da RLS: `user`, `consents`, `invites`, `document_verifications`, cada uma com quem pode acessá-la | `src/db/rls-guard.ts:9`; [§2.9](02-banco-de-dados.md#29-tabelas-fora-da-rls-e-quem-as-acessa) |
| `AUDIT_EXCEPTIONS` | Tabelas com `patient_id` sem gatilho de auditoria, com justificativa | `src/db/audit-guard.ts:4` |
| `RECEPCAO_LIBERADO` / `RECEPCAO_CONDICOES` / `FUNCOES_COM_PAPEL` (Plano 26) | O que a sessão `recepcao` pode tocar (tabela → comandos; o resto tem `recepcao_negada`), as condições `recepcao_cond_*` com a expressão inteira, e a decisão para a recepção de cada função que olha o papel | `src/db/rls-guard.ts:310`, `:369`, `:494`; [§2.6.9](02-banco-de-dados.md#269-sessão-da-recepção-plano-26-pr-2) |
| `liberarReceitasDoPlano` | Exceção da RN-12: libera, na transação, as receitas sugeridas no plano publicado do próprio paciente | `src/modules/conteudo/audiencia.ts:45` |
| Guarda | Teste que confere uma regra do projeto (não uma função) e quebra o CI se alguém a esquecer | [§7.4](07-testes-qualidade-e-processo.md#74-guardas-do-ci) |
| `FABRICAS` / `ULTIMAS` | Fábricas de linha por tabela na matriz de isolamento; `ULTIMAS` = tabelas-mãe apagadas por último | `test/isolamento.test.ts:24`, `:300` |
| `FABRICAS` / `ULTIMAS` / `PAPEL_DA_FABRICA` | Fábricas de linha por tabela na matriz de isolamento; `ULTIMAS` = tabelas-mãe apagadas por último; `PAPEL_DA_FABRICA` = papel que semeia a tabela quando a equipe não pode (`worker`, ou `'dono'`: o `owner.pool`, no contexto vazio, desde o Plano 27) | `test/isolamento.test.ts:24`, `:307`, `:215` |
| `FABRICAS` / `ULTIMAS` | Fábricas de linha por tabela na matriz de isolamento; `ULTIMAS` = tabelas-mãe apagadas por último | `test/isolamento.test.ts:24`, `:288` |
| Gatilho `audit_row_change` | Grava `audit_log` em toda escrita de tabela de dado de saúde (`app_enable_audit`) | `drizzle/0007_auditoria_funcoes.sql:36`; [§2.8](02-banco-de-dados.md#28-auditoria) |
| `auditRead` | Registra a leitura de dado de saúde, na mesma transação (regra 8) | `src/modules/plataforma/audit.ts:28` |
| Migrator / `nutri_app_role` | Migrator = role dono do schema (`DATABASE_URL_MIGRATOR`), só nas migrations. `nutri_app_role` = grupo sem login que recebe os privilégios; o role de `DATABASE_URL` é membro dele, sem `BYPASSRLS` | `drizzle/0000_base_roles_e_rls.sql:10-19`; [§2.2](02-banco-de-dados.md#22-roles-e-credenciais) |
| Expand/contract | Migration em duas fases (acrescenta, depois remove), porque app novo e antigo convivem no deploy `start-first` | Spec §9.7 |
| `SECURITY DEFINER` | Função SQL que roda com o dono e devolve só o mínimo (métricas do admin, anonimização de aceites…). A anonimização dos documentos (`app_anonimizar_documentos`) é `SECURITY INVOKER` | [§2.6.8](02-banco-de-dados.md#268-funções-security-definer) |
| `paciente_com_conta` | Política RESTRICTIVE `FOR ALL` que nega a sessão de paciente **sem login** (`semConta`) numa tabela, nem as próprias linhas: `patient_cadastro` (Plano 18) e as cinco `chat_*` que o paciente vê (Plano 25, CH-D47) | `0133_rls_mensagens.sql:81-99`; [§2.5.14](02-banco-de-dados.md#2514-mensagens-e-recados-mensagensts-plano-25) |

### Aplicação e operação

| Termo | Significado | Fonte |
|---|---|---|
| `requireNutri` / `requirePaciente` | Guardas de página que devolvem o contexto para o `withTenant`; `requireApi*` nas rotas de API | `src/lib/tenant-session.ts:28`; `src/lib/paciente-session.ts` (`requirePaciente`); [§3.7](03-autenticacao-e-acesso.md#37-guardas-por-papel) |
| `requireEquipe` / `ROTAS_DA_RECEPCAO` (Plano 26) | Guarda das telas que a nutricionista **e** a recepção abrem; só as rotas da lista fechada `ROTAS_DA_RECEPCAO` a chamam (o resto chama `requireNutri`, que não mudou) | `src/lib/tenant-session.ts:104`; `src/app/painel/rotas-da-recepcao.ts:15`; [§3.7](03-autenticacao-e-acesso.md#37-guardas-por-papel) |
| Proxy | `src/proxy.ts`, o interceptador do Next 16 (antes `middleware.ts`). Não cobre `/api/*` | [§3.13](03-autenticacao-e-acesso.md#313-proxy-e-redirecionamento-seguro) |
| `salvarArquivo` / `apagarArquivo` / `signFileUrl` | Únicas portas de gravação, remoção e entrega de arquivo (regra 9) | `src/modules/plataforma/armazenamento.ts:65`, `:160`; `src/lib/signed-url.ts:16` |
| Worker | Processo pg-boss (mesma imagem, `APP_ROLE=worker`) que executa e-mail, lembretes, PDF, ZIP, fotos e varreduras | [§6.2](06-worker-seguranca-operacao.md#62-worker-pg-boss) |
| Payload selado | Payload de job cifrado com AES-256-GCM (`ENCRYPTION_KEY`) para não guardar dado sensível na fila | [§6.2.5](06-worker-seguranca-operacao.md#625-payload-cifrado-aes-256-gcm) |
| `workSemDetalhe` | Registro de job que limpa o erro antes de o pg-boss gravá-lo (regra 3) | `src/worker/sem-detalhe.ts:38` |
| Portão do envio | Transação do worker logo antes de chamar a IA: trava paciente, exame e tenant, reconfere a RN-100 e marca `enviado_em`/`saiu_em`; só depois do commit o laudo sai, uma vez | [§10.3](10-ia.md#103-fluxo) |
| Heartbeat | Batida do worker em `system_heartbeat`, lida pelo `/api/health` | [§6.2.6](06-worker-seguranca-operacao.md#626-heartbeat), [§6.4.3](06-worker-seguranca-operacao.md#643-apihealth) |
| Easypanel | Painel sobre Docker Swarm que roda os serviços. Configuração muda só por ele (regra 6) | [§1.8](01-visao-geral-e-arquitetura.md#18-infraestrutura) |
| GHCR | GitHub Container Registry, onde o deploy publica a imagem | [§7.7](07-testes-qualidade-e-processo.md#77-pipeline-do-ci-e-deploy) |
| Runner próprio | Runner do GitHub Actions instalado na VPS (desde 12/10/2026, rótulo `nutri-ci`), isolado da produção: usuário `gh-runner`, Docker rootless, `user-1500.slice`, disco de 100 GB e filtro de saída. Roda os jobs do `ci.yml`; o `decidir` e o `publish` do deploy ficam no GitHub | [§7.7](07-testes-qualidade-e-processo.md#77-pipeline-do-ci-e-deploy); `docs/operacao/runner-proprio.md` |
| Publicação de emergência | Disparo manual do `deploy.yml` na `main` com `PUBLICAR-SEM-CI`: publica sem CI quando o runner próprio está fora do ar, só com validação local e OK do dono | [§7.7](07-testes-qualidade-e-processo.md#77-pipeline-do-ci-e-deploy) |

### Identificadores da spec, dos planos e do backlog

| Prefixo | O que é | Onde está |
|---|---|---|
| M1–M6 | Módulos do MVP (plataforma, prontuário, plano alimentar, agenda, portal, conteúdo) | Spec §2.1 |
| US-xxx | Histórias de usuário (46). A dezena indica o módulo: US-00x M1, US-01x M2, US-02x M3, US-03x M4, US-04x M5, US-05x M6 | `…-mvp-historias.md` |
| US-14x, RN-14x/15x, RNF-14x, P-Bx | Histórias, regras, requisitos e pendências da spec de documentos assinados (faixa 140–159; subprojeto B) | `2026-10-03-nutridebby-documentos-assinados-design.md` |
| US-10x a US-12x, RN-1xx, RNF-100–110, INT-07, R-1xx, CS-10x, PM-n | Histórias, regras, requisitos, integração, riscos, critérios e pontos menores da spec da IA (faixa 100–129; subprojeto A) | `2026-10-03-nutridebby-ia-nutricionista-design.md` |
| A-Dn | Decisões da spec da IA (A-D1 a A-D22; o prefixo "A-" evita colisão com o Dx dos planos) | Spec da IA §16 |
| RN-xx | Regras de negócio (RN-01 a RN-18) | Spec §8 |
| RNF-xx | Requisitos não funcionais (RNF-01 a RNF-13) | Spec §5 |
| INT-xx | Integrações (INT-01 WhatsApp a INT-06 Turnstile) | Spec §6 |
| CS-xx | Critérios de sucesso do MVP (CS-01 a CS-03) | Spec §1.1 |
| D-xx (com hífen) | Premissas e decisões **da spec** (D-01 a D-11) | Spec §1.2 |
| Dx (sem hífen) | Decisão **de um plano**, na tabela "Decisões de desenho" (Planos 04–08). ★ = decidida pelo dono. Os Planos 01–03 registram decisões em tabelas sem número ("Decisões de desenho", "Desvios conscientes da spec") e são citados pelo nome da linha | `docs/superpowers/plans/` |
| P-xx | Riscos e pendências da spec (P-01 a P-18) | Spec §11 |
| Pnn-mm | Item do backlog do Plano nn (ex.: P02-11 = instalação do backup no host; P08-10 = manual guiado) | `2026-09-27-nutridebby-backlog.md` |
| E-xx | Trilha externa (fora do código): contas, domínio, Evolution, Sentry, textos do advogado | Backlog, "Trilha externa" |
| F3-xx, F4-01 | Itens pós-MVP (Fase 3 e Fase 4) | Backlog, "Pós-MVP" |
| Tarefa N | Tarefa numerada dentro de um plano | Cada plano, seção "Tasks" |
| S-, B-, W-, F-, L-, T-, X- | Códigos dos débitos do Plano 06, dados na triagem da preparação do Plano 07 (ex.: B-5) | Backlog, "P06-12" |
| R1–R11 | Decisões da varredura prévia do Plano 07 contra a `main`. No Plano 11, R1–R10 são as decisões do pre-flight (resumo na spec da IA §17.3) | Índice dos planos, "Registro do processo — Plano 07"; spec da IA §17.3 |
| N7, M8, G7, PF-F3, T8-R2a… | Rótulos de achados das revisões, citados em comentários do código. Procure o rótulo no plano ou no backlog do período | Planos e backlog |
| NORMAS-DECISAO-n, NORMAS-0n | Decisões e achados da lente de normas (CFN, LGPD) na revisão de um plano; no Plano 17: NORMAS-DECISAO-1 (nome da refeição no push só da lista fechada), NORMAS-DECISAO-2 (suplemento sem vínculo com a receita) e NORMAS-03 (configuração dos lembretes = ajuste do app) | Plano 17, "Revisão do plano (16/11/2026)" |
| US-52x/53x, RN-52x–55x, RNF-52x, CS-52x, C-52x, R-52x/53x, DEP-Qn, PM-Qn, QP-Dn | Histórias (US-520 a US-531), regras (RN-520 a RN-559), requisitos (RNF-520 a RNF-525), critérios (CS-520 a CS-524), premissas e restrições (C-520 a C-527), riscos (R-520 a R-534), dependências (DEP-Q1 a DEP-Q10), pontos para o plano (PM-Q1 a PM-Q12) e decisões (QP-D1 a QP-D64; o prefixo "QP-" evita colisão com o Dx dos planos) da spec do questionário pré-consulta, recordatório e metas (bloco 520–559) | `2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md` (§1.1 a §1.2, §14); [§2.5.14](02-banco-de-dados.md#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1) |
| US-30x, RN-3xx, RNF-30x, CS-30x, R-3xx, F-Dn, F-Pn | Histórias, regras, requisitos, critérios, riscos, decisões (F-D1 a F-D30) e pendências externas (F-P1 a F-P5) da spec do Financeiro (faixa 300; o prefixo "F-" evita colisão com o Dx dos planos) | `2026-11-16-nutridebby-20-financeiro-design.md`; [cap. 12](12-financeiro.md) |
| US-40x, RN-4xx, RNF-40x, CS-40x, R-40x, C-40x, AG-Dn, AG-Pn, I-n, P23-… | Histórias, regras, requisitos, critérios, riscos, restrições, decisões e pendências da spec da Agenda 2 (faixa 400; AG-D1 a AG-D82; as AG-D79 a AG-D82 são do fechamento, em [§5.13.4](05-agenda-portal-conteudo.md#5134-decisões-ag-d79-a-ag-d82); I-n e P23-… são achados das revisões da spec e do plano) | `2026-11-17-nutridebby-23-agenda-2-design.md`; detalhe no código em [§5.11](05-agenda-portal-conteudo.md#511-agenda-2-locais-de-atendimento-local-fora-do-painel-e-visões-plano-23-pr-2) |
| Regra n | Regra obrigatória n do `CLAUDE.md` do projeto (1 a 10) | [§7.9](07-testes-qualidade-e-processo.md#79-as-10-regras-do-claudemd-com-o-porquê) |
| EP-Dn, US-37x/38x, RN-37x a 39x, R-37x/38x, PM-En | Decisões (EP-D1 a EP-D44 da spec, EP-D45 a EP-D64 do plano), histórias, regras, riscos e pontos menores do Plano 22 (exames e prescrição; bloco 370) | Spec e plano do Plano 22 |
| US-560 a US-574, RN-560 a RN-599, RNF-560 a RNF-567, CS-560 a CS-566, C-560 a C-570, R-560 a R-571, DEP-Sn, PM-Sn, SP-D1 a SP-D77 | Histórias, regras, requisitos, critérios, riscos, dependências, pontos menores e decisões do Plano 28 (site profissional, opiniões, Início em registro e busca); SP-D1 a SP-D52 na spec, SP-D53 a SP-D77 vieram do plano e foram para a §14 da spec no fechamento (T11) | `2026-11-17-nutridebby-28-site-opinioes-painel-design.md` |
| P-S1 a P-S4 | Pendências externas do Plano 28: P-S1 perguntas ao CRN-3 (`pendencias-consulta-crn3.md`), P-S2 pacote do advogado (E-09: texto da autorização, aviso do site, base legal da opinião não publicada, retenção), P-S3 conferir o DOU em dezembro, P-S4 a Debby confere textos, guias, estilos e a tabela de casos do detector | Plano 28, "Task 11"; runbook `docs/operacao/site-opinioes.md` |

---

## Divergências spec × código (consolidadas)

Lista única, sem repetição, das divergências registradas no fim de cada capítulo (conferência de 05/10/2026; IA e exames enviados em 07/10/2026; parecer e app do paciente G em 08/10/2026; autorização de IA do Plano 14A em 09/10/2026; modelos sugeridos do Plano 14B-1 em 10/10/2026; IA Nutri do paciente do Plano 15 em 15/10/2026; CI no runner próprio em 12/10/2026; resumo e rascunho do Plano 14B-2 em 14/10/2026; lembretes de rotina do Plano 17 em 17/11/2026; ficha do Plano 18, PR 1, em 17/11/2026; plano alimentar 2 do Plano 19, PR do código, em 17/11/2026; Financeiro do Plano 20 em 17/11/2026; questionário, recordatório e metas do Plano 27, PR 1, em 23/11/2026). O
Lista única, sem repetição, das divergências registradas no fim de cada capítulo (conferência de 05/10/2026; IA e exames enviados em 07/10/2026; parecer e app do paciente G em 08/10/2026; autorização de IA do Plano 14A em 09/10/2026; modelos sugeridos do Plano 14B-1 em 10/10/2026; IA Nutri do paciente do Plano 15 em 15/10/2026; CI no runner próprio em 12/10/2026; resumo e rascunho do Plano 14B-2 em 14/10/2026; lembretes de rotina do Plano 17 em 17/11/2026; ficha do Plano 18, PR 1, em 17/11/2026; Financeiro do Plano 20 em 17/11/2026; Agenda 2 do Plano 23, PR 2, em 23/11/2026, PR 3 e PR 4 com o fechamento em 24/11/2026). O
Lista única, sem repetição, das divergências registradas no fim de cada capítulo (conferência de 05/10/2026; IA e exames enviados em 07/10/2026; parecer e app do paciente G em 08/10/2026; autorização de IA do Plano 14A em 09/10/2026; modelos sugeridos do Plano 14B-1 em 10/10/2026; IA Nutri do paciente do Plano 15 em 15/10/2026; CI no runner próprio em 12/10/2026; resumo e rascunho do Plano 14B-2 em 14/10/2026; lembretes de rotina do Plano 17 em 17/11/2026; ficha do Plano 18, PR 1, em 17/11/2026; Financeiro do Plano 20 em 17/11/2026; questionário, recordatório e metas do Plano 27, PR 1, em 23/11/2026, e PR 2, em 24/11/2026). O
Lista única, sem repetição, das divergências registradas no fim de cada capítulo (conferência de 05/10/2026; IA e exames enviados em 07/10/2026; parecer e app do paciente G em 08/10/2026; autorização de IA do Plano 14A em 09/10/2026; modelos sugeridos do Plano 14B-1 em 10/10/2026; IA Nutri do paciente do Plano 15 em 15/10/2026; CI no runner próprio em 12/10/2026; resumo e rascunho do Plano 14B-2 em 14/10/2026; lembretes de rotina do Plano 17 em 17/11/2026; ficha do Plano 18, PR 1, em 17/11/2026; Financeiro do Plano 20 em 17/11/2026; questionário, recordatório e metas do Plano 27, PR 1, em 23/11/2026, e PRs 2 e 3, em 24/11/2026). O
Lista única, sem repetição, das divergências registradas no fim de cada capítulo (conferência de 05/10/2026; IA e exames enviados em 07/10/2026; parecer e app do paciente G em 08/10/2026; autorização de IA do Plano 14A em 09/10/2026; modelos sugeridos do Plano 14B-1 em 10/10/2026; IA Nutri do paciente do Plano 15 em 15/10/2026; CI no runner próprio em 12/10/2026; resumo e rascunho do Plano 14B-2 em 14/10/2026; lembretes de rotina do Plano 17 em 17/11/2026; ficha do Plano 18, PR 1, em 17/11/2026; avaliação física do Plano 21, PRs 1 e 2, em 17/11/2026). O
código é a referência. "Cap." aponta onde está o detalhe.

**Tipo:** **Doc** = só o documento está desatualizado · **Comp.** = o comportamento difere do texto e alguém deve
decidir (corrigir a spec ou o código) · **Pend.** = pendência conhecida, não erro · **Reg.** = desvio consciente já
registrado na spec v1.11.

Seções de origem: [cap. 1](01-visao-geral-e-arquitetura.md#divergências-encontradas) ·
[cap. 2](02-banco-de-dados.md#divergências-encontradas) ·
[cap. 3](03-autenticacao-e-acesso.md#divergências-encontradas) ·
[cap. 4](04-modulos-clinicos.md#divergências-encontradas) ·
[cap. 5](05-agenda-portal-conteudo.md#divergências-encontradas) ·
[cap. 6](06-worker-seguranca-operacao.md#divergências-encontradas) ·
[cap. 7](07-testes-qualidade-e-processo.md#713-divergências-encontradas) ·
[cap. 8](08-sustentacao.md#divergências-encontradas) ·
[cap. 9](09-documentos-assinados.md#divergências-encontradas) ·
[cap. 10](10-ia.md#109-divergências-conhecidas) ·
[cap. 11](11-exames-enviados.md#118-divergências-conhecidas) ·
[cap. 12](12-financeiro.md#1213-divergências-conhecidas)

### Arquitetura, stack, infraestrutura e CI

| # | Fonte | Diz | Código / produção | Tipo | Cap. |
|---|---|---|---|---|---|
| 1 | Spec §9.1 | UI com shadcn/ui, react-hook-form, Recharts, lucide-react | Nenhum no `package.json`; gráficos em SVG no servidor, componentes próprios em `src/components/ui/` | Doc | 1 #1, 4 #3 |
| 2 | Spec §9.2 | `@sentry/cli` em dev; `web-push` como dependência de dev | `@sentry/cli` não existe (sem source maps); `web-push` está em `dependencies` | Doc | 1 #2, 7 #5 |
| 3 | Spec §9.7 | "o worker espera a versão do schema" | **Resolvida no Plano 09 (P09-02 a):** `esperarVersaoDoSchema` (`src/worker/versao-schema.ts`, função `app_versao_do_schema()`, 0094) antes de registrar os consumidores ([§6.2.1](06-worker-seguranca-operacao.md#621-processo-e-ciclo-de-vida)) | — | 1 #3, 7 #1 |
| 4 | Spec §9.7 | Imagem com tag = SHA; etapas do PR em sequência | Tags `:<sha>` e `:latest` (serviços usam `:latest`), poda para 2 versões; jobs separados — em paralelo até 11/10/2026, um por vez no runner próprio desde 12/10/2026 (desde o Plano 12, `test`, `e2e` e `image` pulados em mudança só de documentação, R-D1), com orçamento de imagem de 265 MB (260 até o Plano 11) | Doc | 1 #4, 7 #2, 7 #3 |
| 5 | Spec §9.6 | Lista de variáveis | Faltam `TRUSTED_PROXIES` (obrigatória em produção, `src/env.ts:174-181`), `LOG_LEVEL`, `NODE_ENV`, `APP_ROLE`, `PORT` | Doc | 1 #5 |
| 6 | `.env.example` | `R2_*` e `BACKUP_PASSPHRASE` | Nenhum código lê; no host viram `RCLONE_CONFIG_*` do `backup.env` | Doc | 1 #6 |
| 7 | Spec §4.2 | `app.<dominio>`, domínio a definir | `https://nutri.wsscloud.tech` | Doc | 1 #7 |
| 8 | Spec RNF-03 | `nutri_worker` com 512 MB | Observado 1 vCPU / 1 GiB; `docs/operacao/carga.md` usa esse valor. **Plano 12 (R-D5):** 1 GiB conferido em 07/10/2026 e registrado na RNF-03 (spec do MVP) e na spec C (C-04, PM-6); a revisão geral dos limites depois do k6 continua pendente | Pend. | 1 #8, 6 #3 |
| 9 | Spec §4.1 | Rotas e UI nunca chamam o banco direto | `src/app/sair/route.ts:49` (`session`) e `/api/health` (`system_heartbeat`), ambas fora da RLS | Doc | 1 #9 |
| 10 | Mensagem de `src/env.ts:194` e `.env.example` | Exemplo `http://nutridebby_app:3000/…` | O serviço na rede interna é `nutri_app` | Comp. | 1 #10 |
| 11 | Spec §4 | `nutri_evolution` na VPS | Não implantado em 05/10/2026; go-live pode sair sem WhatsApp (Plano 08, D16) | Pend. | 1 #11 |

### Banco de dados e RLS

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 12 | Spec §7 | Política `tenant_id = current_setting('app.tenant_id')::uuid` | `app_current_tenant()` com `nullif(…, '')`: fora de contexto dá 0 linhas, não erro | Doc | 2 #1 |
| 13 | Spec §7 | `consultations.notas_privadas` | Tabela `consultation_notes` com `staff_only`; a spec não a cita | Doc | 2 #2, 4 #2 |
| 14 | Spec §7 | `invites.tipo` só `nutri`, sem tenant | `tipo` em (`nutri`, `paciente`), `tenant_id`, `patient_id`, CHECK `invites_alvo` | Doc | 2 #3 |
| 15 | Spec §4.1 | `users`, `consents`, `invites` sem `tenant_id` | As três têm `tenant_id` e estão em `RLS_EXCEPTIONS` | Doc | 2 #4 |
| 16 | Spec §7 e §4.1 | Não citam `system_heartbeat` | Tabela existe (`drizzle/0001_plataforma.sql:13-16`), fora da RLS | Doc | 2 #5 |
| 17 | Spec §4.1 | `withTenant` aplica 3 variáveis | Aplica 5: também `app.user_id` e `app.ip` | Doc | 2 #6 |
| 18 | `CLAUDE.md`, regra 2 | Guarda quebra o CI se esquecer a lista | A guarda de `STAFF_ONLY` só confere lista → banco: `staff_only` sem entrada na lista passa | Comp. | 2 #7 |
| 19 | Spec §7 e US-012 | `anamnesis_templates` com `nome` e `schema`; modelo padrão ao criar a conta | Também `padrao` e `arquivado_em`; o padrão nasce na primeira listagem (`garantirModeloPadrao`) | Doc | 4 #4 |
| 20 | Spec §7 | `exams.arquivo_path` livre | FK para `stored_files.caminho`, `ON DELETE SET NULL`, CHECK `exams_arquivo_do_tenant` | Doc | 4 #5 |
| 21 | Spec §7 | Não cita limite de duração da consulta | CHECK `appointments_periodo_valido` (8 h; migration `0050`); a aplicação limita a 240 min | Doc | 5 #4 |

### Autenticação e acesso

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 22 | US-001 | Primeiro admin recebe e-mail | `pnpm admin:criar` imprime o link no terminal (a spec §9.7 já diz isso) | Doc | 3 #1 |
| 23 | US-003 | `users.totp_secret_enc` em AES-256-GCM | Tabela `two_factor` do Better Auth, XChaCha20-Poly1305 com chave de `AUTH_SECRET` | Reg. | 3 #2 |
| 24 | US-002 | Bloqueio por e-mail + IP | Limite por IP + rota (`auth.ts:156`), 5 / 15 min | Reg. | 3 #3, 6 #8 |
| 25 | RNF-06 | "2FA TOTP para a nutricionista" | 2FA obrigatório só para o admin; opcional para a nutricionista (como a US-003) | Doc | 3 #4 |
| 26 | US-011; Plano 08, D14 | Termo e DPA na versão `1.0` | **Resolvida (P08-06, 15/10/2026):** `1.0` (`termo-paciente.ts:7`, `dpa.ts:16`; o DPA está na 1.1 desde o Plano 20), publicada pelo dono sem o advogado; a 0.1 provisória fica no mapa por versão | — | 3 #5, 4 #10 |
| 27 | US-002 | Paciente vai para `/p` | Vai para `/p/inicio` (`/p` redireciona) | Doc | 3 #6 |
| 28 | US-003 | 10 códigos de recuperação | Padrão do Better Auth 1.7.6, não fixado no código | Comp. | 3 #7 |

### Módulos clínicos

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 29 | Apêndice A e US-014 | Harris-Benedict do exemplo = 1371 | `formulas.ts:90` dá 1370,47 → **1370** (RN-14); desvio registrado no Plano 03, spec não atualizada | Doc | 4 #1 |
| 30 | US-021 | "…está em um plano e não pode ser excluído." | "…está em um plano ou receita…" (`MSG_ALIMENTO.emUso`; Plano 07, D12); desde o Plano 19 (RN-258), "Este alimento está em uso (plano, receita, minha refeição ou lista de substituição) e não pode ser excluído."; desde o Plano 27, também "ou recordatório" | Doc | 4 #6 |
| 31 | US-018 | `dados.json` com todas as tabelas do paciente | Exclui tabelas `staff_only` e o motivo de cancelamento escrito pela nutricionista (decisão do Plano 03; US-046) | Doc | 4 #7 |
| 32 | US-018 | Prazo conta da última consulta | **Resolvida (JUR-01, 09/10/2026):** conta da data do bloqueio, o último registro do prontuário (`lgpd.ts:135-137`, migration `0110`); a US-018 foi corrigida | Comp. | 4 #8 |
| 33 | Plano 03 | Teto de laudos na exportação: 200 MB | `LIMITE_LAUDOS_BYTES = 100 MB` (Plano 06, D16, inclui fotos do diário) | Doc | 4 #9 |

### Agenda, portal e conteúdo

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 34 | Plano 07, D7; RNF-06 | Títulos `##`/`###` no markdown | Aceita `#` a `######` (`#`/`##` → `h2`, resto → `h3`), listas com `*` e `1)` | Doc | 5 #1 |
| 35 | INT-01 | JWT do webhook com `exp` de 10 min | Aceita `exp − iat` até 900 s + 60 s de folga (`VALIDADE_MAX_S`) | Comp. | 5 #2 |
| 36 | Spec §7 | `comentario_nutri` com 1–1000 caracteres | `comentarRegistro` conta unidades UTF-16; emojis são recusados antes de 1000 caracteres reais | Comp. | 5 #3 |
| 37 | Plano 05, D4 (b) | Repetição do webhook → 401 | 200 sem efeito (como a INT-01 v1.8) | Doc | 5 #5 |
| 38 | Plano 05, D20 | Token: versão + tenant + consulta + validade + HMAC | O MAC também amarra o SHA-256 do e-mail atual do paciente | Doc | 5 #6 |

### Worker, segurança e observabilidade

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 39 | Spec §4.1 | Todo job carrega `tenant_id` e roda em `withTenant` | Filas de cron com payload `{}` varrendo os tenants; `whatsapp-evento` leva só o selo; `email` aceita `tenantId: null`; monitores leem `user` e `backup_runs` fora de `withTenant` | Comp. | 6 #1 |
| 40 | RNF-04 | 503 se nenhum job for processado em 10 min | Mede só a fila `heartbeat`; outra fila travada não derruba o health | Comp. | 6 #2 |
| 41 | RNF-11 | `request_id` e `tenant_id` nos logs | `request_id` só na linha de erro e no Sentry; `tenant_id` nunca preenchido na tag (backlog) | Reg. | 6 #4 |
| 42 | RNF-04, RNF-06, Plano 02 | Monitor a cada 1 min; CSP "próprio + Sentry"; HSTS com subdomínios; backup no worker; `@sentry/nextjs` | Monitor a cada 5 min (D3); CSP com `'self'` e `'unsafe-inline'` em estilos (D1, D7); HSTS sem subdomínios (D8); backup no host (Plano 02; D6); `@sentry/node` (D1) | Reg. | 6 #5–#7, #9, #10 |

### Processo e documentos do repositório

| # | Fonte | Diz | Realidade | Tipo | Cap. |
|---|---|---|---|---|---|
| 43 | Spec RNF-10 | Axe em 42 rotas de `ROTAS_DO_PAINEL` | 43 entradas (uma por `page.tsx` de `src/app/painel`) + `/conta/seguranca` = 44 telas | Doc | 7 #4 |
| 44 | Índice dos planos, "Convenções" | Teste de isolamento na Tarefa 5 do Plano 01 | A Tarefa 5 criou o `rls-guard`; `test/isolamento.test.ts` nasceu no Plano 02, Tarefa 8 | Doc | 7 #6 |
| 45 | Índice dos planos | Spec "v1.2"; E-04 = Meta Business | Spec v1.11; WhatsApp pela Evolution desde a v1.8 | Doc | 7 #7 |
| 46 | Plano 01 | `/code-review high` 2× até sair limpo | Uma vez + re-revisão do diff (revisto em 02/10/2026) | Doc | 7 #8 |
| 47 | `README.md` da raiz | Texto do `create-next-app` (porta 3000, Vercel) | Porta 3100, `src/app`, deploy GHCR → Easypanel | Doc | 7 #9 |
| 48 | `.prettierrc` | `printWidth: 100` | O CI não roda o Prettier; muitos arquivos passam de 100 colunas | Doc | 7 #10 |

### Operação e sustentação

| # | Fonte | Diz | Produção / código | Tipo | Cap. |
|---|---|---|---|---|---|
| 49 | §6.4.1; `src/app/api/csp-relatorio/route.ts:14-15` | O log do Swarm não tem rotação | Rotação `json-file` 10 MB × 3 e só as 5 últimas tarefas do serviço: o log some depressa | Doc | 8 #1 |
| 50 | `docs/operacao/restauracao.md`, "Instalação no host" | `postgres:16-alpine` é a mesma imagem do `nutri_db` | O `nutri_db` roda `postgres:16` (Debian); mesma versão principal | Doc | 8 #2 |
| 51 | Spec INT-02; `docs/operacao/go-live.md` | DMARC `p=quarantine` | DNS publica `p=none` | Pend. | 8 #3 |
| 52 | — | (nada sobre receber e-mail no domínio) | MX de `wsscloud.tech` aponta para a VPS, que não recebe e-mail; alertas e respostas para `@wsscloud.tech` se perdem | Pend. | 8 #4 |

### Documentos assinados (Plano 10A)

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 53 | Spec de documentos §10 (`tenants`) | Declaração e retirada da Fitoterapia como `alterar` com o id do tenant | `criar` com `fitoterapia:<versão>` e `excluir` com `fitoterapia` (registrado na spec v0.4) | Reg. | 9 #1 |
| 54 | Spec de documentos US-147 | SHA-256 com os 64 caracteres seguidos | Em grupos de 4 (`textoSha256`), como a RN-143 | Doc | 9 #2 |
| 55 | Portal e painel (fuso do consultório) | — | `/documento/[token]` formata as datas em `America/Sao_Paulo` | Comp. | 9 #3 |
| 56 | D20 do Plano 10A | Liberação dos documentos pelo admin | Sem registro durável (só log) | Pend. | 9 #4 |

### IA de laudos (Plano 11)

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 57 | Spec da IA US-103/US-104 | Com a IA bloqueada, nada a fazer com o aviso | ~~"Enviar aviso por e-mail" e "Registrar entrega em mãos" continuam na Privacidade (P11-20 a)~~ — superada pelo Plano 14A (os botões saíram) | Doc | 10 |
| 58 | Spec da IA RN-111 | Só "ponto/vírgula + 3 dígitos" é ambíguo | "0,125" e "0.125" também caem em "Confira o valor" (P11-20 b) | Comp. | 10 |
| 59 | Spec da IA US-104 ("O e-mail do aviso não sai") | Toda desistência do job desfaz o "aguardando" | ~~Job que expira por tempo no pg-boss não passa pelo `aoDesistir`~~ (superada pelo Plano 14A: o aviso saiu); falha ao decifrar em consultório suspenso repete em vez de desistir (P11-20 e) | Comp. | 10 |
| 60 | Spec da IA US-101 | "Aditivo desatualizado" com o link do aceite | O aviso aparece sem o link (P11-21) | Pend. | 10 |
| 61 | Spec da IA §5.11 (NGS1.07) | Trilha da ativação e da desativação | Só o log (D21); tabela de eventos do consultório na fase F3 da SBIS (P11-21) | Reg. | 10 |
| 62 | `cota.ts`, comentário do topo | Acerto e estorno "só descem" | `acertar` pode subir (custo real acima do teto estimado) | Doc | 10 |
| 63 | Spec da IA §5.4 | PDF sem metadados nem anotações | JPEG 2000, imagem inline e bytes depois do 1º EOI do JPEG embutido passam sem limpeza; Widget sem `/AP` sai inteiro (P11-21) | Pend. | 10 |

### Exames enviados pelo paciente (Plano 12)

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 64 | Spec C §13.2 | `paciente_arquivos` esconde do paciente `exame_original` e `exame_pagina` | Esconde só `exame_pagina`: a política de INSERT da linha do original precisa enxergá-lo (Desvio 1) | Reg. | 11 |
| 65 | Spec C §13.2 | Métricas novas em `admin_tenant_metrics()` | Função própria `admin_metricas_exames_enviados()` (Desvio 2) | Reg. | 11 |
| 66 | Spec C RNF-162 | Pico do job com 5 fotos HEIC dentro do orçamento | HEIC decodificado no processo do worker; sem HEIC real no CI; acima de ~15 MP não garantido (Desvio 8; runbook, passo 3) | Pend. | 11 |
| 67 | Spec C R-170 | Tempo limitado por página | Prazo de 120 s do PDF inteiro, uma página por vez (Desvio 9) | Reg. | 11 |
| 68 | Spec C US-161 | Aceito = "Recebido no seu prontuário" | Exame excluído depois do aceite: o paciente continua vendo "Recebido no seu prontuário" (P12-16 c) | Comp. | 11 |

### Parecer nutricional e retificação (Plano 13)

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 69 | Plano 13, "Pontos menores" | O tipo do documento numa fonte só | `conteudo->>'tipo'` (jsonb) decide a habilitação e o PDF base; a coluna `tipo`, o título da digitalizada; sem CHECK que os amarre (P13-14) | Pend. | 9 #5 |
| 70 | Plano 13, "Pontos menores" | O tipo da verificação é o do documento | A FK da verificação é `(tenant_id, documento_id, codigo)`, sem `tipo` (P13-14) | Pend. | 9 #6 |
| 71 | Spec B RN-146 | Uma versão em vigor | A substituição da anterior na assinatura da versão nova depende de `registrarAssinatura`; o banco não a exige no fim da transação (P13-15) | Pend. | 9 #7 |
| 72 | Spec B US-150 / Q13-1 | Motivo da retificação fora da exportação do titular | Aplicado; depende da resposta do advogado (E-09) | Pend. | 9 #8 |
| 73 | Spec da IA §5.10 (art. 37) | A leitura de laudo não gera material entregue ao paciente | Desde o Plano 13, os valores lidos e conferidos chegam ao paciente no PDF do parecer, sem indicação de IA (Q13-2 (a)); consulta ao CRN-3 (P-B1) antes de 23/01/2027 | Pend. | 9 #9 |
| 74 | Spec B US-149 | Cancelar com retificação em andamento é recusado | Recusado, mas a tela ainda oferece "Cancelar documento" e só recusa depois da confirmação (P13-15) | Comp. | 9 #10 |

### App do paciente no layout G (Plano 16)

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 75 | Spec G RN-197 | Resposta repetida devolve o registro existente | Só o "Comi assim" sem texto nem foto; com conteúdo, vira registro comum (Desvio 1) | Reg. | 5 #7 |
| 76 | Spec G §4.7 | Tokens `--nd-p-fundo`, `--nd-p-texto`… próprios do portal | Reaproveita `TOKENS` (claros iguais; escuros atuais) + `TOKENS_PORTAL` com `p-marco-texto` (Desvio 2) | Reg. | 5 #8 |
| 77 | Spec G RN-06 / §4.3 | Sigla do fuso em toda hora | Hora da refeição do plano sem sigla (é hora de parede); itens, consulta e mini-jornada com (Desvio 3) | Reg. | 5 #9 |
| 78 | Spec G RN-200 | `auditRead` do mural em três entidades | Mini-jornada em outra transação, com o próprio `auditRead` de `antropometria` (Desvio 4) | Reg. | 5 #10 |
| 79 | Spec G §4.2 | "Foto da refeição" abre a câmera | Leva ao campo com `capture="environment"`; a câmera abre no toque (Desvio 6) | Reg. | 5 #11 |
| 80 | Spec G RN-196 / §4.3 | Resumo da refeição legível | Nomes da TACO com vírgulas, até 4 (Desvio 8, R6) | Pend. | 5 #13 |
| 81 | Spec G (textos) | Textos da spec | Textos novos fora da spec em constantes, em rascunho até a Debby (Desvio 10, G-D10) | Pend. | 5 #15 |
| 82 | Spec G §4.5 | Gráfico com tracejado até a próxima consulta | `GraficoLinha` sem o traço (Desvio 11) | Pend. | 5 #16 |
| 83 | Spec G RN-207 | Anel branco de 2 px em volta do foco | `:focus-visible` global (foco branco só sobre a cor do cartão de Hoje; os cabeçalhos do portal são claros desde o Plano 26) (Desvio 15) | Pend. | 5 #18 |
| 84 | Plano 16, Desvio 16 | Receita no `summary` da refeição | Receita dentro da refeição, como a spec G (3 toques fora da próxima, G-D14 = a) | Doc | 5 #19 |

### Autorização de IA e provedor na UE (Plano 14A)

Desvios conscientes do plano, conferidos no branch `plano-14-ia-nutricionista` em `fa7f712`; detalhe na
[§10.11](10-ia.md#1011-divergências-do-plano-14a-desvios-conscientes).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 85 | Spec da IA §11 | Fábrica do isolamento de canal `app` + `COM_MAE` | Fábrica `retirou`/`nutricionista`, fora de `COM_MAE`; o canal `app` coberto em `ia-autorizacoes.test.ts` (desvio 1) | Reg. | 10 |
| 86 | Spec da IA §4 | Link sem login por Server Action em `<form>` | Rotas de API com `fetch`, Turnstile e `mesmaOrigem`, como o link de documentos (desvio 2) | Reg. | 10 |
| 87 | Spec da IA RN-107 | `em = registrado_em` no app e no link | Em todo canal menos o papel (desvio 3); a equipe só grava `papel`, `nutricionista` e `pedido_email` em nome próprio (desvio 4) | Reg. | 10 |
| 88 | Spec da IA RN-107 | HMAC do e-mail em todo evento pelo link | Obrigatório só em `autorizou` e `pedido_email`; a retirada grava o do e-mail atual quando há (desvio 5) | Reg. | 10 |
| 89 | Parecer JUR-2026-013 (itens 4.1 e 4.2) | Redação do parecer | Adaptações (a)–(e) da §18.5 e as variantes do destino `teste` (desvio 6); textos provisórios até o advogado (runbook, passo 6) | Pend. | 10 |
| 90 | Spec da IA US-105/US-106 | Pedido e "Ler e decidir" com a IA ativa | Também exigem o perfil profissional completo (desvio 7); o bloco do app aparece com a IA ativa ou com registro (desvio 8) | Reg. | 10 |
| 91 | Spec da IA (textos) | Textos da spec | Textos novos (e-mails, F4, termo, arquivo, Turnstile, perfil, destino de teste) à espera da Debby, da revisão de interface e do advogado (desvio 9) | Pend. | 10 |
| 92 | Spec da IA US-113 | Campos legados sempre na exportação | `avisoIa`, `avisoIaEnviadoEm` e `recusouIaEm` só quando preenchidos (desvio 10) | Reg. | 10 |
| 93 | Plano 14A (manual guiado) | Texto novo do guia sobe a `versao` | Item do guia do portal sem subir a versão (desvio 11) | Reg. | 10 |
| 94 | Spec da IA US-108 | — (não previsto) | Termo em papel recusado com retirada no dia da assinatura ou depois (desvio 12); o advogado (E-09) decide se algum termo anterior pode valer | Pend. | 10 |
| 95 | Spec da IA US-108/RN-107 | A nutricionista confere na foto o código mostrado na tela; código de tenant, paciente e versão | O código inclui o destino; a nutricionista digita o código lido no papel e o servidor recusa o de outro texto; a confirmação cita o destino (desvio 13); textos novos à espera da Debby e do advogado | Pend. | 10 |

### Modelos sugeridos pela IA (Plano 14B-1)

Desvios conscientes do plano que valem na 14B-1, conferidos no branch `plano-14b-ia-nutri` em 10/10/2026; detalhe na
[§10.12.8](10-ia.md#10128-divergências-da-14b-1-desvios-conscientes).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 96 | Spec da IA §5.6 | 300 s por chamada, com streaming | Sem streaming; `timeout` de 120 s por volta e prazo total de 12 min no laço (desvio 1) | Reg. | 10 |
| 97 | Spec da IA §5.6 | Fila `ia` | Fila nova `ia-assistente` (900 s; desvio 2) | Reg. | 10 |
| 98 | Spec da IA RN-124 | Até 12 voltas por modelo de plano | Um laço por pacote, até 24 voltas e o teto de US$ 1,00 do pacote inteiro (desvio 3) | Reg. | 10 |
| 99 | Spec da IA US-123 | O modelo de anamnese não aprovado não vira o padrão | Não há ação "tornar padrão"; fica o CHECK `anamnesis_templates_padrao_aprovado` (desvio 9) | Reg. | 10 |
| 100 | Spec da IA US-123 (c) | Aditivo `0.2-provisorio` | A 1.0 (A-D27) já cobre os modelos; a 14B-2 sobe para 1.1 (desvio 11) | Reg. | 10 |
| 101 | Spec da IA US-123 | "{n} itens…" por modelo | Contagem do pacote, mostrada em cada modelo enquanto for sugestão (desvio 12) | Reg. | 10 |

### Resumo e rascunho pela IA (Plano 14B-2)

Desvios conscientes do plano que valem na 14B-2, conferidos no branch `plano-14b-2-resumo-rascunho` em `1a92740`
(14/10/2026); detalhe na [§10.13.12](10-ia.md#101312-divergências-da-14b-2-desvios-conscientes). Os desvios 1 e 2 (sem
streaming, fila `ia-assistente`) valem também para o rascunho e o resumo (#96, #97).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 103 | Spec da IA RN-120 | "Reaproveitar" pelo maior `updated_at` | Carimbo por SHA-256 da lista de registros usados (percebe registro apagado), regravado pelo worker no portão (desvio 4) | Reg. | 10 |
| 104 | Spec da IA §5.4 | Texto livre sem limite | Cortado em 2.000 pontos de código com "[…]" (desvio 5) | Reg. | 10 |
| 105 | Spec da IA RN-120 | As séries de marcadores dos exames | Os 10 exames mais recentes com valores (desvio 6) | Reg. | 10 |
| 106 | Spec da IA §5.5 | Teto de entrada fixo do pedido do resumo | Reserva pelo pedido montado × 1,5; o portão remonta e recusa sem enviar se passar (desvio 7) | Reg. | 10 |
| 107 | Spec da IA A-D17 | Instrução e avaliação contra a interpretação de exame | Também um filtro de código na seção de exames (desvio 8) | Reg. | 10 |
| 108 | Parecer JUR-2026-013 (itens 4.1 e 4.2, trechos `[14B]`) | Redação do parecer | Adaptações (a)–(e) com a revisão da T6 (lista exata do que sai, "documentos do cadastro", limite da máscara); publicadas como 1.1 sem advogado (A-D27), na lista do P14A-16 (desvio 10) | Pend. | 10 |
| 109 | Spec da IA US-123 (c) | Aditivo `0.2-provisorio` para os modelos | Com o aditivo 1.1, os modelos sugeridos também pedem o novo aceite (desvio 11) | Reg. | 10 |
| 110 | Spec da IA US-120 a US-122 (textos) | Textos da spec | Textos novos de tela à espera da Debby e da revisão de interface (desvio 13) | Pend. | 10 |
| 111 | Spec da IA US-121 | Meta do plano | A meta gravada é a da nutricionista; o `meta_kcal` do modelo é ignorado (RN-02, RN-116) | Reg. | 10 |

### IA Nutri do paciente (Plano 15)

Desvios conscientes do plano (seção "Desvios conscientes", 1–9), conferidos no branch `plano-15-ia-nutri-paciente` em
`4f8fade` (15/10/2026); detalhe na [§10.14.16](10-ia.md#101416-divergências-do-plano-15-desvios-conscientes). Registrados
também na spec C v0.5 (§18).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 112 | Spec C §7.4, §13.1 | Mensagem `sistema` com o código do texto fixo; `texto` nulo depois da retenção | O código em coluna própria (`texto_fixo`, lista fechada), traduzido pela tela; a resposta montada fica inteira em `texto` (desvio 1, DP-4) | Reg. | 10 |
| 113 | Spec C RN-179 | Códigos `ok`/`limite_dia`/`limite_mes`/`em_andamento`/`indisponivel` | Também `sem_plano` (desvio 2, DP-5) | Reg. | 10 |
| 114 | Spec C D10 | Aviso de risco na transação do paciente | Job `ia-nutri-risco`, 1 a cada 15 min com o tenant travado, adiado e nunca descartado (desvio 3, DP-6) | Reg. | 10 |
| 115 | Spec C RNF-168 | Sandbox por hash da pergunta | Por marcadores na pergunta (desvio 4, DP-12) | Reg. | 10 |
| 116 | Spec C (textos) | Textos da spec | Textos novos marcados `// novo` (`MSG_IA_NUTRI`), o limite da máscara, as frases do aditivo 1.2, `AVISO_PORTAL.atualizado` e os rótulos de categoria, à espera da Debby e da revisão de interface (desvio 5) | Pend. | 10 |
| 117 | Spec C §13.2 | Rótulos do Histórico com o nome visto pelo paciente | Nome de trabalho ("IA Nutri (conversa com o paciente)", "IA Nutri — liberação"); "Enviou dúvida à nutricionista" é rótulo novo (desvio 6) | Reg. | 10 |
| 118 | Spec C §13.2 | Métricas da IA Nutri no admin, sem dizer onde | `admin_metricas_ia_nutri()` com os dois escopos num `SELECT`; o TS deixa de ler a 0099 (desvio 7, DP-11) | Reg. | 10 |
| 119 | Spec C §7.5 | "Enviar à nutricionista" no menu da conversa | Botão "Enviar direto para minha nutricionista" no formulário (desvio 8, DP-16) | Reg. | 10 |
| 120 | Spec C RN-171 | Consentimento e revogação só no app | Revogação também pela nutricionista, a pedido do paciente (canal `nutricionista`); o consultório suspenso fica fora (desvio 9, DP-17; P15-B10) | Reg. | 10 |

### Lembretes de rotina (Plano 17)

Conferido no branch `plano-17-lembretes-rotina` em `df641d3` (Tarefas 1–7 e o E2E, antes do merge; 17/11/2026), contra a
spec `docs/superpowers/specs/2026-11-13-nutridebby-lembretes-de-rotina-design.md` e o plano
`docs/superpowers/plans/2026-11-13-nutridebby-17-lembretes-rotina.md` (com a "Revisão do plano (16/11/2026)"); detalhe nas
divergências 20–27 do [cap. 5](05-agenda-portal-conteudo.md#divergências-encontradas) e 9–10 do
[cap. 2](02-banco-de-dados.md#divergências-encontradas).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 121 | Spec §5.1, §7 | Push "Está chegando a hora: {nome da refeição}" | Só o rótulo da lista fechada do diário (`refeicaoDoDiario`), "Hora de: {rótulo}" na hora e texto genérico fora da lista (NORMAS-DECISAO-1); spec emendada (§9, 17/11/2026) | Reg. | 5 |
| 122 | Spec §5.2 | Fusão: refeição > suplemento > livre > água | O pedido do diário entra entre o livre e a água (`PRIORIDADE`) | Doc | 5 |
| 123 | Spec §5.5 | As tabelas "saem na anonimização" | Também na exclusão atendida, e a equipe apaga de fato (NORMAS-03: ajuste do app, não prontuário), salvo o lembrete desligado pelo paciente | Reg. | 5 |
| 124 | Plano, "Estrutura de arquivos" | Migrations `0118` e `0119` | Também a `0120` (`lembretes_rotina_sem_apagar`, revisão da Tarefa 1) e a `0121` (`diary_entries.refeicao_slot`, code review do PR #51) | Doc | 5 |
| 125 | Plano, Tarefa 6 | Seção "Lembretes" de Eu só com `temLembretes` | `temLembretesNaTela` (ligado pela equipe, mesmo com tudo desligado ou pausado pelo paciente: o único caminho para religar; revisão T6-01); o cartão de Hoje segue com `temLembretes` | Reg. | 5 |
| 126 | Plano, Tarefa 6 | Interruptor com `bg-destaque` | `bg-marca`/`border-marca` (ligado) e `campo` (desligado), pelo contraste no modo escuro (revisões das Tarefas 5 e 6) | Reg. | 5 |
| 127 | Spec §5.2 | Só "…alguns lembretes de água não serão enviados." | Essa frase quando só a água é cortada; "…alguns lembretes não serão enviados." quando outro tipo também | Doc | 5 |
| 128 | Spec §5.5 | "Configuração" no `dados.json` | Chave nova `lembretesDeRotina` (a `lembretes` é das consultas, Plano 05) e `paciente.lembretesPausadosEm` | Doc | 5 |
| 129 | Spec §5.5 e comentário da `0119` | A configuração "é parte da conduta" | Auditada como escrita sobre o titular, mas, para a guarda, "ajuste do app, não prontuário" (`lgpd.ts`): as duas leituras valem juntas | Doc | 2, 5 |
| 130 | `CLAUDE.md`, regras 2 e 8 | Cada plano anota as tabelas novas, listas e gatilhos | **Resolvida (revisão final do Plano 17, 17/11/2026):** a anotação do Plano 17 entrou no fim das regras 2 e 8 | — | 2 |
| 131 | `playwright.config.ts` | O `webServer` do E2E define `IA_RETENCAO_ZERO`, não `IA_PROVEDOR` | Local, `e2e/acessibilidade.spec.ts` (que ganhou Eu › Lembretes) só passa com `IA_PROVEDOR=sandbox` no ambiente do `next start` e do worker (o trecho da IA Nutri), se o `.env.local` não a definir; o CI já define a variável no job `e2e` | Pend. | 7 |

### Ficha do paciente (Plano 18, PR 1)

Conferido no branch `plano-18-ficha-cadastro` em `d9066f9` (Tarefas 1–4, antes do merge; 17/11/2026; mergeado no PR #52, `9eeacaf`), contra a spec
`docs/superpowers/specs/2026-11-16-nutridebby-18-ficha-cadastro-design.md` e o plano
`docs/superpowers/plans/2026-11-16-nutridebby-18-ficha-cadastro.md`; detalhe nas divergências 11–16 do
[cap. 4](04-modulos-clinicos.md#divergências-encontradas).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 132 | RN-277; plano, Tarefa 1 | O item de "Exames enviados pelo paciente" abre em `/painel/exames-recebidos/{id}` | Só em recebido, aceito e recusado; em processando, expirado e falhou, a aba Exames (`ABRE_A_REVISAO`, revisão final do PR 1: a revisão diria "Este envio já foi revisado.") | Doc | 4 #11 |
| 133 | RN-275 | Última avaliação: `order by data desc, created_at desc` | Também `id desc` como desempate, igual na seção Antropometria | Doc | 4 #12 |
| 134 | RN-277 | `resumo(tx, patientId)` | `resumo(tx, patientId, fuso)`: o fuso do tenant para as datas de instante | Doc | 4 #13 |
| 135 | Spec §8.3, passo `secoes-inicio` | "… O selo No app marca o que o paciente vê no app." | **Resolvida no PR 2 (Tarefa 9):** o guia `inicio-paciente` na v2 traz a frase e o passo `no-app-cartao` | — | 4 #14, 5 |
| 136 | Spec §8.3 | Nota "Cadastro incompleto", cartão "No app do paciente" e "Peso e IMC ocultos no app." no Início | **Resolvida no PR 2 (Tarefas 7b e 9)** | — | 4 #15 |
| 137 | `CLAUDE.md`, regra 8 | Lista as leituras que não chamam `auditRead` | **Resolvida na Tarefa 12c (17/11/2026):** a regra 8 ganhou a frase do Plano 18 (seções, cartão Resumo, nota "Cadastro incompleto" e "No app" sem `auditRead`; cabeçalho e Perfil com) | — | 4 #16 |

### Cadastro, lista e "No app" (Plano 18, PR 2)

Conferido no branch local `plano-18-pr2` em `3799409` (Tarefas 5–12b e as correções das revisões, antes da revisão
final e do rebase; 17/11/2026), contra a spec v0.3 e o plano do Plano 18; detalhe nas divergências 17–19 do
[cap. 4](04-modulos-clinicos.md#divergências-encontradas) e 11 do [cap. 2](02-banco-de-dados.md#divergências-encontradas).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 138 | Spec §10 | "O LEIA-ME da exportação cita o bloco novo" (`paciente.cadastro`) | O ZIP não tem LEIA-ME; o bloco fica descrito só no tipo `CadastroExportado`. Mesma situação do Plano 20 com a seção `financeiro` (Normas M-4). Criar um LEIA-ME é decisão à parte, com texto ao titular revisto pelo `normas-cfn-lgpd` | Doc | 4 #17 |
| 139 | RN-283 | A rede idempotente roda "no fim" da varredura diária | No **início** de cada tenant, antes da listagem dos vencidos (`lgpd.ts:538`): no fim, o `continue` de uma listagem que falha pularia a rede. Mesmo efeito; a spec deve trocar o texto | Doc | 4 #18, 6 |
| 140 | Spec §9.1 | Dois gatilhos em `patient_cadastro` | Três: `_colunas_fixas` (também o `id`), `_sem_apagar` e `_titular_ativo` (nada grava o cadastro de titular anonimizado; revisão da T5) | Doc | 2 #11 |
| 141 | Plano, "Estrutura de arquivos" | Lista os arquivos do PR 2 | Mais `src/modules/pacientes/cadastro-textos.ts` e `src/app/painel/pacientes/textos.ts` (textos sem banco, importados pelo cliente) | Doc | 4 #19 |

### Financeiro do consultório (Plano 20)

Conferido no branch `plano-20-financeiro` em `7a0e919` (Tarefas 2–11 do PR 2 e a onda de correção da revisão final, antes do merge; o PR 1 já na `main`, #53,
`6c3ee8f`; 17/11/2026), contra a spec `docs/superpowers/specs/2026-11-16-nutridebby-20-financeiro-design.md` (v0.2, com a §18)
e o plano `docs/superpowers/plans/2026-11-16-nutridebby-20-financeiro.md` (com a "Revisão do plano" e as "Decisões da
orquestradora"); detalhe nas divergências 1–12 do [cap. 12](12-financeiro.md#1213-divergências-conhecidas).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 142 | RN-316; plano, Tarefa 9 | `anonimizarVencidos` chama `app_anonimizar_financeiro` | Só quando o paciente tem lançamento: a função confere o prazo pelo relógio do banco, e o `now` do job pode ser outro | Reg. | 12 #1, 2 #12 |
| 143 | Spec §6.2; plano, Tarefa 10 | `DPA_O_QUE_MUDOU` vem de `MSG_FINANCEIRO` | Literal em `dpa.ts`, com teste de igualdade: a IA alcança `dpa.ts` e não pode alcançar o Financeiro (guarda RN-323) | Reg. | 12 #2, 3 |
| 144 | Plano, Tarefa 5 | h1 e navegação interna no `layout.tsx` | `TopoDoFinanceiro` (`topo.tsx`) em cada página, com o h1, a navegação e a região de status | Reg. | 12 #3 |
| 145 | Spec §4.2 | Arquivos e funções do módulo (com `saldoAtual`) | Também `telas.ts` (uma transação por tela), `tipos.ts`, `meses.ts`, `erros.ts`, `exportacao.ts`; sem `saldoAtual`; funções a mais | Doc | 12 #4 |
| 146 | US-305 | "Últimos lançamentos" com os 10 mais recentes | Os 10 lançados por último (`created_at desc`), cancelados incluídos | Doc | 12 #5 |
| 147 | Plano, Tarefa 2 | `FiltrosLista.situacao?: Situacao` | `SituacaoDoFiltro` (recebido e pago juntos) e o filtro `forma` | Doc | 12 #6 |
| 148 | Plano, Tarefa 1 | `FORMAS_DE_PAGAMENTO` em `src/db/schema/financeiro.ts` | Em `src/db/schema/financeiro-formas.ts` (sem drizzle), reexportadas | Doc | 12 #7 |
| 149 | Spec §14.3 | F-P5 pendente | Fechada em 17/11/2026: fica a v0.2 (a correção para "Faltou" avisa e não cancela), como no código | Doc | 12 #8 |
| 150 | RN-318 | Lista das leituras auditadas | Também a mensagem do atendimento com a cobrança criada grava um `ler` | Doc | 12 #9 |
| 151 | Spec §6.2 | Lista fechada dos textos | Textos novos à espera de aprovação: resultado das ações nas categorias, "Selecione", "Nenhum", "CSV dos lançamentos", "Confirmar" | Pend. | 12 #10 |
| 152 | RN-329; RN-277 do Plano 18 | "Nova entrada" na ficha só com o Financeiro configurado; destino do Adicionar `{ href }` ou `{ acao }` | Sem configuração o "Nova entrada" aparece e leva às Configurações; destino novo `{ hrefDoPaciente }` para o formulário com o paciente escolhido (PR 3, T12) | Reg. | 12 #11, 4 |
| 153 | Spec R-314 | Na volta atrás da imagem, só a anonimização fica sem a função | Também o DPA: quem aceitou a 1.1 fica presa em `/painel/dpa` com a imagem anterior, porque o aceite da 1.0 já existe e o `registrarAceiteDpa` dela não regrava `tenants.dpa_versao`. Saída com o OK do dono: `UPDATE tenants SET dpa_versao = '1.0' WHERE dpa_versao = '1.1'` (runbook `financeiro.md` §6); no avanço seguinte, o reaceite já regrava o tenant (correção da revisão final do PR 2) | Comp. | 12 #12, 3, 6 |

### Questionário, recordatório e metas (Plano 27, PR 1)

Conferido no branch `plano-27-fundacao` em `965effb` (P27-01a a P27-01d, só banco; base `8e91ecb`; 23/11/2026), contra a
spec `docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md` (v0.3; a §9.6 corrigida
neste fechamento: duas tabelas com escrita do paciente, não três, e a FK da anamnese na custom) e o plano
`docs/superpowers/plans/2026-11-17-nutridebby-27-questionario-recordatorio-metas.md`; detalhe na
[§2.5.13](02-banco-de-dados.md#2513-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1) e nas
divergências 13–16 do [cap. 2](02-banco-de-dados.md#divergências-encontradas). Renumerar se outro plano fechar antes.

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 154 | RN-530, RN-544, RN-548; QP-D36 | Leituras auditadas das telas e `recordAudit` da resposta (`questionario_resposta`) | O PR 1 só tem as entidades, os gatilhos, os rótulos e o filtro do Histórico; telas e módulos nos PRs 2 a 4 | Pend. | 2 #13 |
| 155 | §9.3, QP-D38 | `recordatorio_itens.food_id` → `foods (id)` `ON DELETE RESTRICT` | FK simples, sem o tenant: o banco aceita um "Meu alimento" de outro consultório; a conferência fica no módulo (T9a, PR 4) | Pend. | 2 #14 |
| 156 | RN-529, RNF-522 | O servidor valida respostas e tamanho antes de gravar | Até o PR 2, só o banco: `respostas` que não é objeto ou passa de 2.000.000 bytes dá 23514 do CHECK, não o 42501 do gatilho | Pend. | 2 #15 |
| 157 | §9.6 | Quatro funções de gatilho em `FUNCOES_COM_PAPEL` (Plano 26) | Seis olham o papel (também as duas de `recordatorio_itens`); a lista ainda não existe na `main` | Pend. | 2 #16 |
### Exames do consultório (Plano 22, PR 2)

Conferido no branch `plano-22-exames-prescricao` em `829b0a7` (Tarefas 1 a 5b, antes do merge do PR 1 e da revisão final
do PR 2; 23/11/2026), contra a spec e o plano do Plano 22; detalhe nas divergências 13–14 do
[cap. 2](02-banco-de-dados.md#divergências-encontradas) e 20–25 do [cap. 4](04-modulos-clinicos.md#divergências-encontradas).
Os números abaixo foram renumerados no rebase sobre o Plano 20 (que ocupou 142–153).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 154 | Spec do Plano 22, §9.5a e RN-399 | `exam_versoes` e `exam_interpretacoes` "ficam como prontuário" na anonimização | Ficam, sem o texto livre: `app_anonimizar_exames_textos` (0128) anula a justificativa das versões e o texto das notas (`/code-review` do PR 1) | Doc | 2 #13 |
| 155 | Spec do Plano 22, §7, §9.8 e RN-399 | "Mostrar no app" no detalhe, `mostradoNoAppEm` na exportação e os rótulos `exame_no_app_liberado`/`_retirado` | Do PR 3 (Tarefa 6): a coluna, a política e os avisos de edição e exclusão já existem | Pend. | 2 #14, 4 #22 |
| 156 | Spec do Plano 22, §6.2 | Textos de interface | Textos novos marcados "Rascunho para a Debby" em `MSG_EXAMES` (retornos, vazios, a linha da IA fixa) | Doc | 4 #20 |
| 157 | RN-382 | "Ver referência" também no comparativo | O comparativo não tem a coluna (a célula traz valor, unidade e a neutra, como a RN-384) | Comp. | 4 #21 |
| 158 | EP-D61 (registro pedido pelo plano) | "Apagar nota" grava um `excluir` de `exames_nota` | Também fica o `criar` do gatilho da linha de texto nulo: duas linhas no Histórico para uma ação | Doc | 4 #23, 2 |
| 159 | Spec do Plano 22, §4.1 | "Título (h1)" do detalhe, da edição, das versões e do comparativo | h2: o h1 do prontuário é o nome do paciente | Doc | 4 #24 |
| 160 | RN-384 | Empate pela criação | Também pelo id; mais de 30 ids na URL nem vão ao banco | Doc | 4 #25 |

### Recepção — fundação (Plano 26, PR 2)

Conferido no branch `plano-26-relatorios-recepcionista` em 24/11/2026 (T4 a T8 prontas e as correções das revisões,
`02c82ea7..bfe38520`), contra a spec `docs/superpowers/specs/2026-11-17-nutridebby-26-relatorios-recepcionista-design.md` (v0.3)
e o plano do Plano 26; detalhe nas divergências 15–21 do [cap. 2](02-banco-de-dados.md#divergências-encontradas), 8–12 do
[cap. 3](03-autenticacao-e-acesso.md#divergências-encontradas) e 26–28 do [cap. 4](04-modulos-clinicos.md#divergências-encontradas).
Planos em paralelo numeram a partir do mesmo número: quem rebaseia renumera. Os números abaixo foram renumerados no rebase sobre o Plano 22, PR 2 (#69, que ocupou 154–160
no README, 13–14 no cap. 2 e 20–25 no cap. 4).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 161 | Spec §4.3 (`patient_cadastro`) | O `EXISTS` do paciente visível conta com a RLS de `patients` dentro da subconsulta | O `EXISTS` repete os filtros e não depende dela (em todas as filhas) | Doc | 2 #15 |
| 162 | RN-505 | `RECEPCAO_CONDICOES` com os trechos exigidos (molde `AUDIENCIA_EXIGE`) | A expressão inteira, comparada por igualdade (revisão da T4: trecho deixaria passar `… OR true`) | Doc | 2 #16 |
| 163 | §4.4, RN-511 | Três decisões; gatilho de tabela liberada "que lê `patients`" | Cinco decisões; também o gatilho que lê tabela negada à recepção (RE-D62) | Doc | 2 #17 |
| 164 | §9.3, RN-510 | Três peças `SECURITY DEFINER` | Quatro, com `app_cpf_em_uso` (RE-D71); RE-D70 e RE-D71 entraram na spec §14 no fechamento (08/12/2026) | Doc | 2 #18 |
| 165 | RN-509 | INSERT da recepção "agendada (ou o estado de pedido que o 23 decidir)" | Só `agendada`; consulta encerrada imutável, relógio do banco e `confirmada_via` só a nulo (revisão da T5b) | Doc | 2 #19 |
| 166 | RN-500, RN-503 | A recepção desativada recebe `forbidden` | Decisão própria `desativada`; também a conta ativa sem o termo aceito, com texto RASCUNHO | Doc | 3 #8 |
| 167 | §4.2 | `membroAtivo(tx, userId)` em `equipe.ts` | `lerMembroDaEquipe` em `membro-da-equipe.ts`, com `termoAceito` | Doc | 3 #9, 4 #31 |
| 168 | RN-500 | — ("Esqueci minha senha" não citado) | A recepção sem senha não recebe o link de redefinição (o termo só pelo convite) | Doc | 3 #10 |
| 169 | RE-D70 | Fora da spec §14 | **Resolvida (`bfe38520`):** "Continuar na sessão" no código e no comentário do `POST /api/sessao/ativa`; a §14 da spec recebeu a RE-D70 no fechamento (08/12/2026) | — | 3 #11 |
| 170 | RN-500 | Aceite do `sigilo-equipe-1.0` no primeiro acesso | **Resolvida (code review do PR 2):** a recepção ativa, com o 2FA, sem o aceite da versão em vigor, aceita em `/conta/acesso-desativado` (`aceitarTermoAction`) e volta ao painel; a desativada vê só o aviso | — | 3 #12 |
| 171 | RN-499 | Busca do e-mail sob a trava do consultório | Também a trava global do e-mail (sem `23505` com o e-mail no log) | Doc | 4 #32 |
| 172 | Spec §6.2 | Lista fechada dos textos | Textos RASCUNHO: o do termo pendente, o do aceite da versão em vigor do termo (`aceiteDoTermo`: título, texto e botão), o do convite vencido da recepção, o "E-mail da conta: {e-mail}.", `MSG_INICIO_RECEPCAO` e o guia `recepcao-seguranca` | Pend. | 4 #33 |
| 173 | Spec §14 | Decisões RE-D1 a RE-D48 e RE-D59 a RE-D69 | Também RE-D72 (o merge do PR 2 esperava o OK do dono ao texto do termo `sigilo-equipe-1.0`; resolvida em 24/11/2026, com a cl. 8 neutra e a cl. 7 com as cópias de segurança) e RE-D73 (`pedido_nao_confirmado` em `TIPOS_DA_AGENDA`, `aniversario` em `TIPOS_FORA_DA_RECEPCAO`), só no plano (`…/plans/2026-11-17-nutridebby-26-relatorios-recepcionista.md:557-558`); com RE-D70 e RE-D71 (#164, #169), entraram na §14 da spec no fechamento (08/12/2026) | Doc | — |
| 174 | Spec R-498 | `lock_timeout` "para a execução inteira"; o laço pega "~100 tabelas" | Por espera de trava (as esperas somam; a trava de `user` fica até o fim); o laço pega 66 tabelas (com as sete do Plano 25) e a 67ª nasce negada | Doc | 2 #20 |
| 175 | Spec §18.5, "Banco Minor 7" (linha 1302) | Na volta atrás, "a imagem antiga já recusa a recepção em `requireUser`/`requireNutri`" | Recusa sem mostrar dado, mas em **laço de redirecionamento**: o `forbidden` leva a `/conta/outro-papel`, que na imagem antiga também recusa `recepcao` (e o `/inicio`, destino do login, idem). Sem efeito no PR 2 (nenhuma conta `recepcao` em produção); depois do PR 3, a recepção fica fora até a imagem nova voltar | Comp. | 6 §6.8.1 |
| 176 | Spec RNF-486 | "O CHECK de `user` só ganha um valor" | A `0138` também cria `user_recepcao_com_tenant` e `user.ultimo_acesso_em` e troca os CHECKs de `invites`; tudo expansão | Doc | 2 #21 |

Pendências do Plano 26 para a T12: a §14 da spec com RE-D49 a RE-D58 e RE-D70 a RE-D73 e o glossário da numeração nova foram feitos no fechamento (08/12/2026, seção "Plano 26, fechamento" no fim deste README); o escopo do README (M9) segue pendente (`docs/operacao/pendencias-fechamento-21-26.md`).
### Agenda 2 (Plano 23, PR 2)

Conferido no branch `plano-23-agenda-2` em `02fb478` (Tarefas 2–5 e as ondas de correção das revisões por tarefa, antes da
revisão final; o PR 1, fundação no banco, ainda não mesclado; 23/11/2026), contra a spec
`docs/superpowers/specs/2026-11-17-nutridebby-23-agenda-2-design.md` e o plano `docs/superpowers/plans/2026-11-17-nutridebby-23-agenda-2.md`;
detalhe nas divergências 28–44 do [cap. 5](05-agenda-portal-conteudo.md#5118-divergências-do-plano-23-pr-2). Números 161–177
desde o rebase sobre a `main` `96d6f94` (eram 154–170).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 161 | Spec RN-410a | Regra sem local: primeiro local online ativo "por `created_at`" | O principal, se for do tipo, depois `created_at` (como a `0127`) | Doc | 5 #28 |
| 162 | Plano, Tarefa 4 | `local?.endereco ?? tenant.enderecoConsultorio` | Consulta com local leva só o endereço do local (pode ser nenhum); o do Perfil só na consulta sem local (RN-407) | Reg. | 5 #29 |
| 163 | Plano, Tarefa 4 (interface) | WhatsApp nunca leva link, nome nem endereço do local | Leva o endereço do local (como o do Perfil antes), nunca o nome nem link (Step 1 do plano, US-402) | Reg. | 5 #30 |
| 164 | Plano, Tarefa 2 | `localDaConsulta` → `Omit<LocalProjetado, 'id'>` | `LocalDaConsulta` = nome, tipo, cidade e endereço (o que a projeção tem) | Doc | 5 #31 |
| 165 | Spec §7 | Locais em tabela no desktop | Cartões em todas as larguras | Pend. | 5 #32 |
| 166 | Spec RN-402 | O principal não se arquiva | "Arquivar" aparece no principal com mais de um local e o servidor recusa com a mensagem; com um local só, some | Doc | 5 #33 |
| 167 | Plano, Tarefa 5 | Grade do Mês com 5 ou 6 semanas | 4 a 6 (fevereiro que começa na segunda cabe em 4); o período do Mês são só os dias do mês | Doc | 5 #34 |
| 168 | Spec §7 | Item que atravessa linhas aparece uma vez com "até hh:mm" | "08:40–09:30" até 1 h; "09:00 (até 10:30)" acima | Reg. | 5 #35 |
| 169 | Spec RN-411 | Lista com paciente de hoje a hoje + 12 meses | 12 meses a partir da data da URL (hoje ao abrir) | Doc | 5 #36 |
| 170 | Spec RN-418 | Rodapé fixo na impressão | Rodapé no `<tfoot>` de uma tabela só (repete em toda página; o `position: fixed` cobria uma linha por página); dia em `th scope="rowgroup"` | Reg. | 5 #37 |
| 171 | Plano, Tarefa 5 | `AgendaDoPeriodo` com itens, bloqueios, retornos, aniversários e regras | Também `periodo` e `opcoes`; `agendaDoPeriodoNaTransacao` exportada para a impressão | Doc | 5 #38 |
| 172 | Spec §6.2 | Lista fechada dos textos | Textos em `MSG_VISOES` e textos novos fora da §6.2 (cabeçalhos da grade e da impressão, singular, estados vazios, mensagens de locais e horários, " · {nome do local}") | Pend. | 5 #39 |
| 173 | Plano, Tarefa 5 | "Pedido a responder" na legenda | **Resolvida no PR 3 (T8):** `PEDIDOS_NA_AGENDA = true` | — | 5 #40 |
| 174 | Plano, Tarefa 4 | Guarda do `publico` só no mesmo arquivo | Segue também os imports de `./`, `../` e `@/modules/…` e acusa alias, namespace, `returning()`, SQL cru e contexto em constante | Doc | 5 #41 |
| 175 | Spec RN-406; tela da consulta | "Vazio = a sala fixa do local.": o link digitado vale | Consulta de origem `paciente` movida pela nutricionista para local online com sala: o gatilho `appointments_link_da_sala` troca o link digitado pela sala. **Resolvida pela AG-D82 (PR 4):** o banco decide; no "Alterar", o campo fica só leitura com "Sala fixa do local" | — | 5 #42 |
| 176 | Spec §6.2 | "Horário excluído." | Definido em `MSG_AGENDA` e sem uso (a exclusão de regra não devolve mensagem) | Doc | 5 #43 |
| 177 | Plano, Tarefa 12 | Guias `agenda` e `horarios` com locais, visões e impressão | `agenda` v3 (com o Mês) e `horarios` v2 ("local") desde a revisão final do PR 2; falta o texto da Nova consulta e os passos de Locais. **Resolvida no fechamento (T12):** os dois guias sobem de versão com os passos da Agenda 2 | — | 5 #44 |

### Agenda 2 (Plano 23, PR 3)

Conferido no branch `plano-23-agenda-2` em `f0122aa` (Tarefas 6–10 e as ondas de correção das revisões por tarefa, antes da
revisão final do PR 3; o PR 1 mesclado no #59, `16f944a`; 24/11/2026). Detalhe nas divergências 15–21 do
[cap. 2](02-banco-de-dados.md#2129-divergências-do-plano-23), 45–62 do
[cap. 5](05-agenda-portal-conteudo.md#51213-divergências-do-plano-23-pr-3) e 11–14 do
[cap. 6](06-worker-seguranca-operacao.md#6126-divergências-do-plano-23-pr-3). Renumeradas no rebase sobre a `main` `96d6f94`
(24/11/2026): o Plano 22 (PR 2) ocupou 154–160, e as do Plano 23 andaram 7 casas (161–177 do PR 2, estas 178–206).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 178 | Spec RN-425 | Aceite da pessoa nova: trava do tenant → linha do pedido | Também o paciente do e-mail (`FOR NO KEY UPDATE`) logo depois (AG-D65) | Doc | 2 #15 |
| 179 | Spec RN-427 | O pedido vence em `inicio − antecedência ≤ agora` | O módulo usa o `agora` do job; o gatilho, o `now()` do banco: relógio do app adiantado → 42501 e o pedido vence na volta seguinte | Doc | 2 #16 |
| 180 | Spec RN-432, §9.8 | Uma mensagem de aniversário por paciente por ano | Ano **UTC** no índice; o código grava sempre as 09:00 locais e a nova tentativa não cruza o ano | Reg. | 2 #17 |
| 181 | Spec RN-428, RN-432 | Aniversário e "não confirmado" nunca por WhatsApp | O CHECK de `notifications` aceita os dois tipos no canal `whatsapp`; só o código impede | Pend. | 2 #18 |
| 182 | Spec RN-425 | `app_pedido_aguardar` confere o pedido | Não confere a chave, a página pública nem o início futuro (quem confere é `gravarPedido`) | Doc | 2 #19 |
| 183 | Spec RN-422 | Sessão do paciente: só as transições listadas | O gatilho não fixa `cancelado_por`/`cancelada_em` sem mudança de status (o módulo nunca grava isso) | Pend. | 2 #20 |
| 184 | — | Motivo da exceção de `metricas-sucesso.ts` na guarda de status | Ainda cita "0127" (hoje `0131`). **Resolvida no fechamento (T12)** | — | 2 #21 |
| 185 | Spec RN-432 | Aniversariante de hoje depois das 9h: `agendada_para` = agora | Sempre as 09:00 locais (já vencida, sai na próxima varredura) | Doc | 5 #45 |
| 186 | Spec RN-431 | Ignorada com `sem_autorizacao` ou `paciente_inativo` | Também `prazo_passado`, `horario_silencioso` e `falhou`/`virada_do_ano` | Doc | 5 #46 |
| 187 | Spec RN-424 | Aceite do termo no cadastro novo | Também quando o e-mail já é de paciente ativo (`onConflictDoNothing`) | Doc | 5 #47 |
| 188 | Spec RN-429 | O aguardando não sai pela idade | Rede: o aguardando nunca resolvido cujo horário passou há mais de 24 h sai | Doc | 5 #48 |
| 189 | Spec RN-428 | Avisos da recusa e do vencimento, sem horário | AG-D75 (plano): no horário silencioso, às 08:00 no fuso | Doc | 5 #49 |
| 190 | Spec AG-D41 | Janela de 12 h para o pedido | Também na oferta da remarcação com a chave ligada (a remarcação nasce `agendada`) | Doc | 5 #50 |
| 191 | Spec AG-D48 | O GET do link de desistência não grava | Também um limite por IP próprio (`pedido-link-ip`, 30/h) | Doc | 5 #51 |
| 192 | Plano, Tarefa 8; spec §4.1 | Chave em `disponibilidade.ts`/`locais.ts`; `count` da aba na transação da tela | Em `solicitacoes.ts`; nas telas da agenda, transação curta própria | Doc | 5 #52 |
| 193 | Plano, Tarefa 6 | "acabou de ser ocupado" no portal | O aguardando dá "Esse horário não está mais disponível. Escolha outro." | Doc | 5 #53 |
| 194 | Spec RN-430 | "Em {n} semanas", convertida no fuso | Conta da data do atendimento; 1 a 104 | Doc | 5 #54 |
| 195 | Plano, Tarefa 10 | Nome social lido só no worker | Também na lista do painel, por projeção, só para o `wa.me` (AG-D77) | Reg. | 5 #55 |
| 196 | Spec RN-434 | Um clique: 200 sem corpo | Também 429, 400 e 303 (formulário da página) | Doc | 5 #56 |
| 197 | Plano, Tarefa 10 | Seção `aniversario` no fim do `dados.json` | Antes de `financeiro` (o teste do Plano 20 exige `financeiro` por último) | Doc | 5 #57 |
| 198 | Plano, Tarefa 10 ("para decidir") | — | "Retirar autorização" da nutricionista sem confirmação; a prévia mostra "{primeiro nome}". **Resolvida pela AG-D80:** retirar sem confirmação, no painel e no portal (a prévia fica como está) | — | 5 #58 |
| 199 | Spec RN-428 | "Não confirmado" ao paciente | Sai também para horário já passado depois de parada longa do worker (decisão do dono pendente). **Resolvida pela AG-D81 (PR 4):** só o estado, sem e-mail nem push; o envio ignora o que sobrar (`prazo_passado`) | — | 5 #59 |
| 200 | — | — | A retirada gravada entre `carregarContexto` e `transport.send` não impede o e-mail daquele ano | Doc | 5 #60 |
| 201 | Plano, Tarefa 12 | Volta atrás do aniversário no runbook | Falta (na imagem do PR 2, `falhou`/`sem_modelo` e a saída 404). **Resolvida no fechamento (T12):** seção "PR 3 (aniversariantes)" do runbook | — | 5 #61, 6 #12 |
| 202 | Spec §6.2; plano, Tarefa 12 | Lista fechada dos textos; guias com a Agenda 2 | Textos novos fora da §6.2, ajuda do portal provisória (AG-D78), e-mails sem o nome do consultório (E-09), guias sem os passos novos (estes, na T12; os textos listados para aprovação em `docs/superpowers/plans/2026-11-17-nutridebby-23-textos-para-aprovacao.md`) | Pend. | 5 #62 |
| 203 | Spec RN-434 | Um clique pelo `List-Unsubscribe` | DKIM dos dois cabeçalhos ainda não conferido em produção | Pend. | 6 #11 |
| 204 | Plano, Tarefa 12 | Runbook do PR 3 completo | Sem a parte do aniversário (ver #201). **Resolvida no fechamento (T12)** | — | 6 #12 |
| 205 | — | — | O POST "Desistir do pedido" conta no mesmo limite `ip` (10/h) do pedido de código | Doc | 6 #13 |
| 206 | — | — | `vencerSolicitacoes` usa `getEnv().APP_URL`, não o `appUrl` das dependências do worker | Doc | 6 #14 |

### Agenda 2 (Plano 23, PR 4 e fechamento)

Conferido no branch `plano-23-agenda-2` em `0ba8869e` (Tarefa 11 e as correções das decisões AG-D79 a AG-D82, depois do
rebase sobre a `main` `96d6f94`; 24/11/2026). Detalhe nas divergências 63–67 do
[cap. 5](05-agenda-portal-conteudo.md#5138-divergências-do-plano-23-pr-4).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 207 | AG-D79; RN-436 | Arquivados com histórico nos filtros; o filtro de Pacientes conta consultas fora de `cancelada` e `solicitada` | Na lista de pacientes, o arquivado entra em "Arquivados" com **qualquer** consulta; o que só teve consulta cancelada ou pedido aparece e filtra para a lista vazia | Doc | 5 #63 |
| 208 | AG-D81 | Sem "não confirmado" de horário passado | O comentário de `avisarPaciente` (`agendar.ts`) ainda diz que esse aviso sai "inclusive de horário que já passou" | Doc | 5 #64 |
| 209 | Spec §6.2 | Lista fechada dos textos | "Arquivados", "Local dos lançamentos", "Escolha um local da lista.", "Sala fixa do local" e o recorte "Local: …" em Relatórios e no Resumo, à espera da aprovação (lista do fechamento em `docs/superpowers/plans/2026-11-17-nutridebby-23-textos-para-aprovacao.md`) | Pend. | 5 #65 |
| 210 | Plano, Tarefa 11 ("Files") | E2E em `e2e/pacientes.spec.ts` | O caso de Pacientes ficou em `e2e/agenda-2.spec.ts` | Doc | 5 #66 |
| 211 | Spec RN-403 | O arquivado some dos seletores | Os filtros de histórico o mostram, à parte (AG-D79, registrada no plano e na spec) | Reg. | 5 #67 |

### Exames no app e documentos (Plano 22, PR 3 e PR 4)

Conferido no branch `plano-22-exames-prescricao` na T12 (Tarefas 6 a 12, antes do merge dos PRs 3 e 4; 23/11/2026),
contra a spec v0.3 e o plano do Plano 22 (decisões EP-D45 a EP-D64, que o plano registra como desvios da spec); detalhe
nas divergências 26–30 do [cap. 4](04-modulos-clinicos.md#divergências-encontradas) e 11–13 do
[cap. 9](09-documentos-assinados.md#divergências-encontradas). Renumeradas de novo no rebase de 02/12/2026 (eram 161–173; as da Agenda 2 e das Mensagens ocupam até a 220) e antes, sobre a `main` `123b78e` (eram 149–161 no branch; a `main` já tinha até a 160, do PR 2).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 221 | Spec §6.2 (PR 3) | Sem texto para a contagem dos exames liberados em `[id]/app` | "{n} exame(s) liberado(s)" (`MSG_NO_APP.examesLiberados`, rascunho para a Debby) | Doc | 4 #26 |
| 222 | Plano, T6 | Confirmação do excluir pelo `DialogoConfirmar` | Só o exame liberado ganhou o diálogo; os outros seguem com o `ConfirmarBotao` (E2E da conferência) | Doc | 4 #27 |
| 223 | RN-386 | A seção do portal "quando `temExameLiberado`" | A página chama `examesLiberadosDoPaciente` direto (o `auditRead` só com itens) | Doc | 4 #29 |
| 224 | Spec §9.8 (EP-D45) | "Liberou/Retirou exame no app" em `ENTIDADE_ROTULO` | Na coluna Ação (`rotuloDaAcao`), entidade "Exames" | Doc | 4 §4.2.13 |
| 225 | Spec §4.2 (EP-D46, EP-D62) | `idadeNaData`; funções da nota e das versões em `pacientes/exames.ts` | `idadeEm` (`datas.ts`); `exames/edicao.ts` e `exames/detalhe.ts` (fora do alcance da IA, RN-399) | Doc | 4 |
| 226 | Spec §9 (EP-D60, EP-D63) | Filhas "ao lado de `exams`"; migrations `exames`/`rls_exames` | `src/db/schema/exames-filhas.ts`; `exames_catalogo`/`rls_exames_catalogo` | Doc | 2 |
| 227 | Spec (EP-D48, EP-D49) | Fórmula e tipo novo no PR de fundação | O CHECK de tipo no PR 1; `formula_fitoterapica` em `TIPOS_ITEM`, rótulos e telas só no PR 4 (o worker antigo não desenha) | Doc | 9 §9.12.1 |
| 228 | Spec (EP-D50) | "Lançar resultados" como ação própria | Link para `/exames?solicitacao=<id>#novo-exame`, com a criação na rota POST de sempre; desde a T12, o `auditRead` depois da conferência do tipo | Doc | 9 #13 |
| 229 | Spec (EP-D52) | Um bump por guia | +1 sobre a `main` por PR que muda a tela (`documentos` v3, `configuracoes` v10, `portal-novidades` v5 no branch) | Doc | 5 §5.8.1 |
| 230 | Spec §6.2 e RN-391/RN-394 | "Substituir os {n} exames/itens…" | Com 1, "os 1 itens" (texto exato; plural no backlog do plano) | Comp. | 9 #12 |
| 231 | Plano (EP-D55) | O Plano 22 na Sessão B (`../nutridebby-b`, porta 3102, `nutri_dev_b`) | Executado no worktree `../nutridebby-22` (porta 3104, banco `nutri_dev_d2`, "Sessão D"; notas da sessão em `../.sessoes/sessao-d-notas-plano22.md`) | Doc | — |
| 232 | Runbook R-375 | "Desligar `documentos_liberados` antes" da volta atrás | Fecha painel, portal, link e PDFs, mas não a verificação pública nem os jobs já na fila | Doc | 9 #11 |
| 233 | Spec, RN-392, US-378 | O cenário cita o "Derivado ou extração" na conferência dos termos | Só a nomenclatura é conferida (spec corrigida na T12) | Doc | 9 §9.12.4 |
Conferido no branch `plano-27-fundacao` em `965effb` (P27-01a a P27-01d, só banco; base `8e91ecb`; 23/11/2026), contra a
spec `docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md` (v0.3; a §9.6 corrigida
neste fechamento: duas tabelas com escrita do paciente, não três, e a FK da anamnese na custom) e o plano
`docs/superpowers/plans/2026-11-17-nutridebby-27-questionario-recordatorio-metas.md`; detalhe na
[§2.5.14](02-banco-de-dados.md#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1) e nas
divergências 15–18 do [cap. 2](02-banco-de-dados.md#divergências-encontradas). Renumerar se outro plano fechar antes.

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 161 | RN-530, RN-544, RN-548; QP-D36 | Leituras auditadas das telas e `recordAudit` da resposta (`questionario_resposta`) | Questionário: resolvido no PR 2 (§4.2.14). Metas: resolvido no PR 3 (§4.2.15). Recordatório: **resolvido no PR 4** (§4.2.17: um `auditRead` de lista e um por abertura, com o id) | Pend. | 2 #15 |
| 162 | §9.3, QP-D38 | `recordatorio_itens.food_id` → `foods (id)` `ON DELETE RESTRICT` | FK simples, sem o tenant: o banco aceita um "Meu alimento" de outro consultório; a conferência fica no módulo. **Resolvida no PR 4:** `salvarRecordatorio` lê `foods` pela RLS antes de gravar e recusa o alimento invisível ("Escolha um alimento da lista") | Pend. | 2 #16 |
| 163 | RN-529, RNF-522 | O servidor valida respostas e tamanho antes de gravar | **Resolvida no PR 2:** `responderQuestionario` valida pelo snapshot e confere 1.900.000 bytes antes do `UPDATE` (a rota recusa o corpo grande com 413) | Pend. | 2 #17 |
| 164 | §9.6 | Quatro funções de gatilho em `FUNCOES_COM_PAPEL` (Plano 26) | Sete olham o papel (também as três de `recordatorio_itens`, a última da P27-01f); a lista ainda não existe na `main` | Pend. | 2 #18 |

### Questionário pré-consulta (Plano 27, PR 2)

Conferido no branch `plano-27-questionario` em `8ebf7ba` (P27-02 a P27-06b, sem migration, sobre o PR 1; 24/11/2026),
contra a mesma spec (com a RN-533 e a QP-D24/RN-552 ajustadas em 24/11/2026 e, neste fechamento, a C-526 e a tabela de
conformidade alinhadas à QP-D24); detalhe na [§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2)
e nas divergências 31–36 do [cap. 4](04-modulos-clinicos.md#divergências-encontradas).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 165 | RN-559 | Ordem de travas paciente → (tenant) → envio → consulta | A exclusão atendida trava paciente → consultas futuras → tenant → envios; a manutenção do worker pega envio → consulta com `SKIP LOCKED` e nunca espera | Doc | 4 #31 |
| 166 | §6.2 | Lista fechada dos textos | Textos novos à espera da Debby (T10): "Respostas grandes demais…", "O texto de abertura é só do questionário.", a confirmação do "Arquivar" comum e "Este questionário não está mais aberto." no cancelar/reenviar da nutricionista | Pend. | 4 #32 |
| 167 | §4, QP-D1 | Navegação "Anamneses · Questionários · Recordatórios" | Só "Anamneses · Questionários" até o PR 4 (sem link 404). **Resolvida no PR 4:** "Recordatórios" entrou em `nav-anamnese.tsx` | Pend. | 4 #33 |
| 168 | Spec, telas da aba Anamnese › Questionários | Botão "desabilitado com o motivo" para paciente não ativo | O formulário some e fica só o motivo em texto (também no bloco da consulta) | Comp. | 4 #34 |
| 169 | RNF-525, QP-D41 | Manual guiado das telas novas | `questionarios` v1 cobre Configurações; `prontuario` cobre a aba da ficha sem subir de versão; o guia do portal sem "Meus questionários" (T10) | Pend. | 4 #35 |
| 170 | RN-539, RN-554 (Plano 26) | `questionario_novo` fora da recepção | `TIPOS_FORA_DA_RECEPCAO` ainda não existe na `main`; quem entrar depois acrescenta | Pend. | 4 #36 |

### Metas (Plano 27, PR 3)

Conferido no branch `plano-27-metas` em `82254eb` (P27-07a a P27-08, sem migration, sobre o PR 2; 24/11/2026), contra a
mesma spec (v0.5 neste fechamento: o título do registro da meta em `h2`); detalhe na
[§4.2.15](04-modulos-clinicos.md#4215-metas-do-paciente-plano-27-pr-3) e nas divergências 37–45 do
[cap. 4](04-modulos-clinicos.md#divergências-encontradas).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 171 | §6.2 (detalhe da meta) | "h1 = título da meta (dentro da ficha)" | `h2` (o `h1` da ficha é o nome do paciente; ruling da T7b). **Resolvida na spec v0.5** | Doc | 4 #37 |
| 172 | US-528, cenário "Limite" | "Adicionar meta" indisponível com o texto do limite | **Resolvida na T8d** (decisão #165): "Adicionar meta" à vista com `aria-disabled` e o texto da spec ao lado, no lugar do formulário | Comp. | 4 #38 |
| 173 | §6.2 | Lista fechada dos textos | Textos derivados à espera da Debby (T10): vazio com tudo arquivado, títulos e botões do editor de modelo e da meta, "Últimos 7 dias", "Termina em {data}", "O início não muda depois do primeiro registro.", os do PDF, "Dias anteriores", "Esta meta não está mais ativa." no editar, no encerrar e no 404 e "O dia virou. Confira as metas de hoje." (T8d) | Pend. | 4 #39 |
| 174 | RN-555 | Questionários, Recordatórios e Metas no fim de `SECOES_DA_FICHA` | Metas logo depois de Questionários; o PR 4 insere Recordatórios **antes** de Metas. **Resolvida no PR 4** (`secaoRecordatorios` entre as duas) | Pend. | 4 #40 |
| 175 | RNF-525, QP-D41 | Manual guiado das telas novas | `metas-modelos` v1 cobre a biblioteca; `plano-alimentar` cobre a seção e o registro sem passo nem versão nova; o guia do portal sem o card e "Minhas metas" (T10) | Pend. | 4 #41 |
| 176 | RNF-521, CS-523 | p95 de Hoje com os cards dentro da meta | Cenário e semente de carga escritos; a medição fica para antes do merge, com OK do dono | Pend. | 4 #42 |
| 177 | RN-546 | "Até 8 metas `ativa`"; estender o `fim` reativa a terminada | Conta as vigentes (QP-D55) e recusa a reativação acima de 8 | Doc | 4 #43 |
| 178 | RN-550 | No bloqueio, as metas ativas viram `encerrada` | Bloqueio feito com a imagem anterior ao PR 3 deixa as metas `ativa`, sem caminho pela tela para encerrá-las depois (a ficha do bloqueado é só consulta); inofensivo para o registro, visível na ficha e na exportação | Comp. | 4 #44, 6 |
| 179 | §7, "Componentes" | Nada de `bg-destaque text-white` à mão | Os botões marcados do registro do dia usam a classe à mão (`registro-do-dia.tsx`); Minor no backlog | Pend. | 4 #45 |

### Recordatório 24 h (Plano 27, PR 4)

Conferido no branch `plano-27-recordatorio` (P27-09a e P27-09b, sem migration, sobre a `main` com o Plano 19; 06/12/2026), contra a
mesma spec (v0.5); detalhe na [§4.2.17](04-modulos-clinicos.md#4217-recordatório-alimentar-de-24-h-plano-27-pr-4) e nas
divergências 46–51 do [cap. 4](04-modulos-clinicos.md#divergências-encontradas). Números provisórios: renumerar se outro plano fechar antes.

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 253 | RN-541 | Nutrientes congelados "calculados para a quantidade do item" | Congelados por 100 g no formato de `meal_items` (`lerCongelados`), a quantidade em `quantidade_g`; a conta é a mesma do plano (CS-522) | Comp. | 4 #46 |
| 254 | RN-543, §6.2 | "Meta do plano: 1.800 kcal …" | `kcalTexto` do plano não agrupa milhar de 4 dígitos no pt-BR do Node: "1800 kcal" | Doc | 4 #47 |
| 255 | RN-555 | Recordatórios entre Questionários e Metas | **Resolvida:** `secaoRecordatorios` entre as duas; os testes de posição das outras seções subiram um | Doc | 4 #48 |
| 256 | §6.2 | Lista fechada dos textos | Textos novos à espera da Debby (T10): "Inclua pelo menos um alimento." e as outras mensagens do editor listadas na divergência 49 | Pend. | 4 #49 |
| 257 | US-526 | Busca "do plano" com o diálogo do Plano 19 quando estiver na `main` | O editor usa o `BuscaAlimento` (combobox); o diálogo de busca avançada fica no backlog; a medida caseira só na sessão de edição do alimento | Comp. | 4 #50 |
| 258 | RNF-525, QP-D41 | Manual guiado das telas novas | `recordatorio` v1 cobre as rotas; `prontuario` sem versão nova (T10) | Pend. | 4 #51 |

### Avaliação física (Plano 21, PRs 1 e 2)

Conferido no branch `plano-21-avaliacao-fisica` em `8622137` (Tarefas 1a–8, fase A, com as correções das revisões; antes
do PR e do rebase; 17/11/2026), contra a spec `docs/superpowers/specs/2026-11-17-nutridebby-21-avaliacao-fisica-design.md`
e o plano `docs/superpowers/plans/2026-11-17-nutridebby-21-avaliacao-fisica.md`; detalhe nas divergências 20–29 do
[cap. 4](04-modulos-clinicos.md#divergências-encontradas), 12–14 do [cap. 2](02-banco-de-dados.md#divergências-encontradas)
e 11 do [cap. 6](06-worker-seguranca-operacao.md#divergências-encontradas). A numeração continua depois da #141 (Plano 18,
PR 2, já na `main`).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 142 | US-335, §6.2 (`avisoChumlea`) | "Estimativa de Chumlea (1985), criada com pessoas de 60 a 90 anos. Use só quando não for possível medir." | "Estimativa de Chumlea ({ano}), criada com {população}, para quando não for possível medir.": factual (RN-339 e o teste de textos recusam "use só") e com a população de cada estimativa (altura 1985, 60 a 90 anos; peso 1988, 65 a 104 anos; N-02) | Doc | 4 #20 |
| 143 | AF-06, AF-D13, US-336, §6.2 (`faixaDeGanho`), AF-P1; plano, Tarefa 3 | Faixa de ganho "segundo Kac et al. (2021)"; id `kac_ganho` | "segundo Surita et al. (2023)", referência Surita 2023 / MS 2022 sobre as curvas de Kac 2021 (que não são recomendação de ganho; N-01); id `ganho_gestacional` | Doc | 4 #21 |
| 144 | US-336, cenário "Gestante" | "IMC antes da gestação: 24,1" | 24,0 com as medidas do teste (60 kg, 1,58 m; ganho 6,2 kg), arredondado a 1 casa como a tela mostra (N-05) | Doc | 4 #22 |
| 145 | RN-353; US-342 | `versoesDaAvaliacao` e `arquivosDaAvaliacao` no `dados.json` | `versoes` e `arquivos`, aninhadas em cada item de `antropometria` (`AvaliacaoExportada`), com o mesmo conteúdo (T8-M2) | Doc | 4 #23 |
| 146 | RN-353 | "As colunas novas da §9.1" no `dados.json` | Os jsonb saem com os ids gravados como chave (`braco_relaxado_d`, `perc_massa_magra`…), sem rótulo; só o protocolo tem `protocoloRotulo` (T8-M1: documentar na RN-353 ou mapear id → rótulo) | Comp. | 4 #24 |
| 147 | RN-340, RN-346 | O app e a IA não recebem peso, altura nem IMC "quando estimados" | Os três nulos (no app, peso e IMC) quando a avaliação tem peso **ou** altura estimados, por minimização (NORMAS-T1b-01); a RN-345 já diz isso para o app | Doc | 4 #25 |
| 148 | RN-350 | O `naMesmaTransacao` devolve `false` com o paciente bloqueado | Só o paciente ausente ou a avaliação que já saiu viram `false`; o bloqueio sobe como `PacienteBloqueadoError` e vira `role="alert"` (revisão da T6, I1 e T6-01) | Doc | 4 #26 |
| 149 | RN-345, RN-367 | `avaliacoesParaOPortal` | `avaliacoesParaOPortalNaTransacao(tx, patientId, { semPeso, auditar })` | Doc | 4 #27 |
| 150 | RN-340 | "(estimado)" em toda saída do painel, inclusive o PDF | O PDF do prontuário marca peso e altura, não o IMC calculado com eles (N1, backlog) | Pend. | 4 #28 |
| 151 | RN-340 | A IA não recebe o peso estimado | `dados.gasto` ainda manda TMB/GET de cálculos que podem ter usado peso e altura estimados; decidir na Tarefa 10 (PR 3) | Pend. | 4 #29 |
| 152 | Plano 21, "Global Constraints" | Migrations com o número que o `db:generate` der | `0124`/`0125` neste branch; a `main` já os usa (Plano 18, PR #56): o §5 de `sessoes-paralelas.md` renumera, refazendo à mão o UNIQUE antes das FKs e a política `paciente_arquivos` | Pend. | 2 #12 |
| 153 | AF-D57, RN-342 | Versão exigida "na mesma transação" | O gatilho aceita a versão máxima com `alterado_em >= transaction_timestamp()`: a de outra transação confirmada depois do início desta também passa; a trava e o `updatedAt` do módulo seguram a concorrência (T1a-01, backlog) | Pend. | 2 #13 |
| 154 | RN-342; revisão da T1a | O banco confere o titular bloqueado ou anonimizado | Na versão, na edição e nos arquivos, sim; o INSERT de uma avaliação nova só no módulo (`carregarPacienteParaEscrita`) | Pend. | 2 #14 |
| 155 | Plano 21, "Global Constraints" (PM-AF13) | Volta atrás para antes do PR 1: só as fotos de anonimizado ficam no disco até a rede | Com avaliações do PR 2 gravadas, a imagem anterior ao PR 1 também volta às listas abertas do app (%G de qualquer método, estimados, IMC da gestante) e do resumo da IA (`jsonb` inteiro de circunferências); registrado na §6.8.1 | Comp. | 6 #11 |

### Plano alimentar 2 (Plano 19, PR do código)

Conferido no branch `plano-19-plano-alimentar-2` em `a7978a6` (Tarefas 1–10d e a parte de código da 11, antes do merge;
17/11/2026), contra a spec `docs/superpowers/specs/2026-11-16-nutridebby-19-plano-alimentar-2-design.md` (v0.3), o plano
`docs/superpowers/plans/2026-11-16-nutridebby-19-plano-alimentar-2.md` e o ledger da execução (rulings das Tarefas 2,
10b, 10c e 11); detalhe nas divergências 17–24 do [cap. 4](04-modulos-clinicos.md#divergências-encontradas) e 28–30 do
[cap. 5](05-agenda-portal-conteudo.md#divergências-encontradas). As decisões são da spec (D1–D31) e do plano.

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 138 | RN-245, US-235 | O item vira "{nome} — {quantidade}" (exemplo "4 colheres de sopa (100 g)") | **Resolvida — decidido (orquestradora, 17/11/2026, Res. CFN 594/2017, art. 4º, § 1º, VIII: volume e gramatura):** com medida caseira, a medida **com os gramas** ("4 colheres de sopa (100 g)", `quantidadeDoItem`), como o resto do sistema; sem medida, "100 g". Spec (US-235 e RN-245) atualizada no code review do PR #57 (P19-16) | — | 4 #17 |
| 139 | R-239 (spec §12) | Se 50 refeições passarem do orçamento da IA Nutri, "o limite volta a ser discutido" | Os limites ficaram (D18) e o contexto cabe por prioridade: refeições de hoje inteiras, os outros dias e as listas enquanto couberem, o resto com o marcador "(resumido: detalhes não incluídos)" e a instrução de não supor o que não vê; 15/200 entra inteiro (teste). Ruling da Tarefa 10c, aceito pela orquestradora; marcador revisado pelo `normas-cfn-lgpd` | Doc | 4 #18, 10 |
| 140 | RN-238 (só fala do perfil) | Nada sobre excluir conteúdo ligado | O `SET NULL` de `plano_conteudos.content_id` grava "alterar Plano alimentar" no Histórico de cada paciente com o conteúdo ligado, inclusive em plano publicado. Aceito, como a RN-238 registrou para o perfil | Doc | 2, 4 #19 |
| 141 | RN-244, US-235 | Só o aviso sem VET | O PDF do plano em texto livre mostra "Meta: {VET} kcal" e a distribuição prescrita quando preenchidas (ruling da Tarefa 10b, Res. CFN 594, art. 4º, § 1º, VIII) | Doc | 4 #20 |
| 142 | RN-259, §6.1 | Os textos de interface do plano | Textos novos fora da spec (lista na divergência 21 do cap. 4), agora na tabela de textos das histórias do MVP (v1.15), à espera da revisão da Debby | Doc | 4 #21 |
| 143 | Spec §4.6 | Cartão "Alimentos": "TACO, USDA e os seus alimentos." | **Resolvida na Tarefa 12 (PR do seed):** o cartão com a USDA e os guias `alimentos` 3 e `configuracoes` 17. Antes, "Tabela TACO e os seus alimentos." e o resumo do guia `alimentos` sem a USDA | — | 4 #22 |
| 144 | RN-231, RN-233 | Citação e versão da USDA com o ano | **Resolvida na Tarefa 12 (PR do seed):** "FoodData Central, 2026", versão "FoodData Central 2026 (Foundation 2026-04-30; SR Legacy 2018-04)" e o sha256 dos dois zips. Antes, o marcador `{ano}` | — | 4 #23 |
| 145 | Spec §13 | "No app do paciente" (Plano 18) conta `plano_conteudos` e a lista ligada | Com a sessão do Plano 18 (o 19 entra antes do 18 PR 2), pela projeção de `planoDoPaciente` | Pend. | 4 #24 |
| 146 | RN-247 (f) | Lembretes respeitam o dia | Slots, "já registrou?", previsto e teto, sim; os avisos de horário da tela da equipe olham o plano inteiro | Doc | 5 #28 |
| 147 | RN-248 | Dois textos para o texto livre na lista de compras | Mais um: "Nenhuma refeição com alimentos do seu plano cai nesses dias. Aumente o número de dias." | Doc | 5 #29 |
| 148 | RN-257 | A exportação leva as listas ligadas | `lerCopiaDaLista` (zod estrito) na exportação: uma cópia fora do formato derruba o ZIP inteiro (Minor prioritário da Tarefa 10d; backlog P19-B1) | Pend. | 5 #30 |
| 149 | Spec §1.3 (DEP-PA1) e §4.6 | O guia do portal e o `plano-alimentar` sobem uma versão | Subiram sobre a `main` com o Plano 17: `plano-alimentar` 2 → 3 e `portal-novidades` 3 → 4, em deploys próximos (cada subida mostra "O manual foi atualizado" de novo) | Doc | 5 |
| 150 | RN-231 | Exclui categorias de marca/restaurante e nomes com palavra em caixa alta | Também a lista `MARCAS` (marcas em caixa mista, 85 exclusões "marca (<termo>)"), que cobre a D2 além do texto da RN-231 (PR do seed) | Doc | 4 #25 |
| 151 | RN-231 | Versão fixa da Foundation | A 2026-10-29 veio sem `food.csv` e `food_nutrient.csv`: o seed usa a 2026-04-30 | Doc | 4 #26 |
| 152 | RN-231 | Caixa alta = marca | A regra também tira siglas ("USDA Commodity", "DHA"), como a spec manda; ficam no relatório de exclusões | Doc | 4 #27 |
| 153 | Brief da Tarefa 12 | `pnpm db:migrate` no `nutri_dev_b` | O banco da sessão é o `nutri_dev_b3`, migrado antes dos últimos ajustes da tradução (nomes defasados do CSV); a migration é gerada de novo sobre a `main` | Doc | 4 #28 |
| 154 | Brief da Tarefa 12 | Zips baixados uma vez, fora do repositório | `USDA_FONTE.pasta` aponta para uma pasta de sessão em `.superpowers/sdd/…/usda-fonte`, não permanente; em outra máquina, `USDA_FONTE_DIR` | Pend. | 4 #29 |

### CI no runner próprio (12/10/2026)

Conferido no branch `runner-proprio` em `bbd7728` (antes do merge; mergeado no PR #33 em 13/10/2026); detalhe na
[§7.7](07-testes-qualidade-e-processo.md#77-pipeline-do-ci-e-deploy).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 102 | Spec §9.7 ("Merge na `main`") e RNF-03 | Build da imagem no GitHub Actions, não na VPS, para não consumir CPU e memória do CRM | O CI roda na VPS, no runner próprio, inclusive o build de prova do job `image` (sem push), dentro da `user-1500.slice` (4 de 8 vCPU, 12 GB, sem swap); a imagem publicada segue montada no `publish` hospedado | Doc | 1 #13, 7 #11 |

**Para decidir com o dono** (tipo Comp.): #10, #18, #28, #32, #35, #36, #39, #40, #55, #58, #59, #68, #74, #153 e #175. As de tipo Doc entram na
**Para decidir com o dono** (tipo Comp.): #10, #18, #28, #32, #35, #36, #39, #40, #55, #58, #59, #68, #74, #153 e #168. As de tipo Doc entram na
**Para decidir com o dono** (tipo Comp.): #10, #18, #28, #32, #35, #36, #39, #40, #55, #58, #59, #68, #74, #153, #168, #172 e #178. As de tipo Doc entram na
próxima versão da spec ou do documento citado.
Plano 22, PR 2: #145 (Comp.).

---

## Plano 29, PR 1: tarefas, notas e o banco do plano

| Item | Valor |
|---|---|
| Conferido contra | Branch `plano-29-c` em `b9d8caf` (T1 a T5b do PR 1 e os Minors da revisão da T5b; base `main` `96d6f94`, merge do #71, mais a spec e o plano em `07012d3`), em 24/11/2026, antes do E2E, da revisão final, do §5 e do merge |
| Spec e plano | `docs/superpowers/specs/2026-11-17-nutridebby-29-google-tarefas-formularios-design.md` v0.3 e `docs/superpowers/plans/2026-11-17-nutridebby-29-google-tarefas-formularios.md` (Tasks 1 a 5) |
| Escopo do PR 1 | Todo o banco do plano (TN-D1) e as telas de Tarefas e Notas. Formulários para imprimir (PR 2), Google Agenda (PR 3) e o questionário pré-consulta (PR 4, com portão no Plano 27) ainda não têm código |
| Migrations | `0140_tarefas_google_formularios` (gerada, com os CHECKs de `stored_files` em `NOT VALID` editados à mão) e `0141_rls_tarefas_google_formularios` (custom); 134 arquivos em `drizzle/` no branch |
| Runbook | `docs/operacao/google-agenda.md` (aberto no PR 1, com a seção "PR 1 — Volta atrás"; os PRs 2 e 3 completam) |

**Números provisórios das migrations.** A `main` já tem uma 0132 e uma 0133 (PR #70, Plano 25, `c5a4050`): na vez do trem, o
§5 de `docs/operacao/sessoes-paralelas.md` gera as duas do Plano 29 de novo, com outros números, e reaplica o `NOT VALID`.
O manual escreve as duas sempre com o nome inteiro (`0140_tarefas_google_formularios`, `0141_rls_tarefas_google_formularios`,
também nas citações `….sql:N`), e nunca "0132" ou "0133" sozinhos para o Plano 29: depois do §5, basta trocar esses dois
nomes em `docs/manual-tecnico/` (`grep -rn "0132_tarefas\|0133_rls_tarefas" docs/manual-tecnico`) e as linhas da gerada, se
os CHECKs de `stored_files` da `main` tiverem mudado (a custom é colada inteira, as linhas dela não andam).

**O que o PR 1 entrega.**

- Banco ([§2.12](02-banco-de-dados.md#212-tarefas-notas-formulários-e-google-agenda-no-banco-plano-29-pr-1)): `tarefas`
  (com `patient_id` anulável, auditada, entidade "Tarefas"), `notas`, `formularios_impressao`, `google_agenda_conexoes` e
  `google_agenda_eventos`, as cinco `staff_only`, com gatilhos de colunas por papel na ordem tenant → papel → regras
  (TN-D39), sem `SECURITY DEFINER` (TN-D41); `formulario_pdf` nos CHECKs de `stored_files` (`NOT VALID`, SUS-116).
- Módulo `tarefas` e telas ([§5.11](05-agenda-portal-conteudo.md#511-tarefas-e-notas-no-painel-plano-29-pr-1)):
  `/painel/tarefas` (filtros, 50 por página, nova, tela da tarefa com `auditRead` só com paciente) e `/painel/tarefas/notas`
  (até 10 fixadas); item "Tarefas (n)" no menu, por âncora de `href` (TN-D55); `MensagemComFoco`.
- Ficha: seção "Tarefas" no fim do registro do Plano 18 e "Tarefa" no Adicionar, grupo "Outros" (`hrefDoPaciente`, TN-D74).
- LGPD: `tarefas` no `dados.json` (escopos titular e equipe); guardadas e escondidas no pedido de exclusão, apagadas na
  anonimização, com a rede diária `apagarTarefasDosAnonimizados` em `pacientes/lgpd.ts`; textos provisórios do E-09 (itens
  24 a 26) na aba Privacidade e nos dois e-mails de exclusão.
- Manual guiado: guia `tarefas` (v1), `boas-vindas` v5 e `inicio-paciente` v3 ([§5.11.7](05-agenda-portal-conteudo.md#5117-manual-guiado)).
- Testes, E2E (`e2e/tarefas.spec.ts`, axe dos estados novos) e carga (2.000 tarefas por consultório, a medir)
  ([§7.14](07-testes-qualidade-e-processo.md#714-testes-do-plano-29-pr-1)). Nenhuma fila nem variável de ambiente nova.

**Onde mora.**

| Assunto | Capítulo dono | Citado também em |
|---|---|---|
| Tarefas e Notas (módulo, telas, menu e contador, seção da ficha, LGPD, guias) | [§5.11](05-agenda-portal-conteudo.md#511-tarefas-e-notas-no-painel-plano-29-pr-1) | §1.6, §1.10, §2.12, §7.14 |
| Banco do Plano 29 (as cinco tabelas, gatilhos, `stored_files`, listas das guardas) | [§2.12](02-banco-de-dados.md#212-tarefas-notas-formulários-e-google-agenda-no-banco-plano-29-pr-1) | §5.11, §7.14; `docs/operacao/google-agenda.md` |

**Identificadores do Plano 29.**

| Prefixo | O que é | Onde está |
|---|---|---|
| US-600 a US-614, RN-600 a RN-639, RNF-60x, CS-60x, R-6xx, C-6xx, PM-Tn, P-Tn | Histórias, regras, requisitos, critérios, riscos, conflitos com sessões paralelas, pontos para o plano e pendências externas da spec do Plano 29 (faixa 600) | Spec do Plano 29 |
| TN-Dn | Decisões do Plano 29 (TN-D1 a TN-D85; o prefixo "TN-" evita colisão com o Dx dos planos) | Spec do Plano 29, §14; plano, "Decisões" |

### Divergências do Plano 29, PR 1

Conferido em `b9d8caf` (24/11/2026); detalhe nas divergências 15–19 do [cap. 2](02-banco-de-dados.md#divergências-do-plano-29-pr-1-no-banco),
28–39 do [cap. 5](05-agenda-portal-conteudo.md#divergências-do-plano-29-pr-1-nas-telas) e 12–13 do
[cap. 7](07-testes-qualidade-e-processo.md#divergências-do-plano-29-pr-1-nos-testes). **Os números a partir de 161 colidem
com os dos outros planos em execução ao mesmo tempo** (22 PR 4, 23, 25, 26, 27, todos a partir de 161): quem entrar depois
na `main` renumera as suas no rebase, como no Plano 20.

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 161 | Spec do Plano 29, §9 | "A gerada não tem edição à mão" | CHECKs de `stored_files` em `NOT VALID`, editados à mão (a refazer no §5); o `VALIDATE` num deploy seguinte (SUS-116) | Pend. | 2 #15 |
| 162 | Spec §4.2 | `apagarTarefasDosAnonimizados(db)` em `tarefas/titular.ts` | `(tx)` em `pacientes/lgpd.ts`, com o envoltório `redeDasTarefas` (guarda da RN-611); nota da T5a na spec | Doc | 2 #16 |
| 163 | Spec §9.1, §9.2 | Fábricas sem a coluna de autoria | `coalesce(app_current_user(), gen_random_uuid())` | Doc | 2 #17 |
| 164 | Spec §9.3, §9.4 | O que cada papel faz | Decisões da T1b onde a spec não fixava (autor forçado, `worker` sem INSERT, `motivo` anulado na desconexão, `id`/`created_at` fixos) | Doc | 2 #18 |
| 165 | Spec §9.7 | Com o Plano 26: `recepcao_negada`, `FUNCOES_COM_PAPEL` | Pendência do rebase sobre o Plano 26 | Pend. | 2 #19 |
| 166 | Spec §4.1, RN-606 | Prop `tarefas: number`; `count` na transação do layout | `ItemComContador`; `count` em transação própria, no `Promise.all` das dúvidas | Doc | 5 #28 |
| 167 | RN-601 | Prazo de hoje − 5 anos a hoje + 5 anos | Ano civil: 01/01 de `ano − 5` a 31/12 de `ano + 5` | Doc | 5 #29 |
| 168 | Spec §6.2 | Lista fechada dos textos | Textos novos fora dela (ajuda do título com o paciente, "Nota não encontrada.", "Voltar para Notas", `erroFixar`, "Nenhum", rótulos acessíveis, itens dos guias) | Pend. | 5 #30 |
| 169 | E-09, itens 24 a 26 | Redação do aviso sobre as tarefas na exclusão | Textos provisórios na aba Privacidade e nos dois e-mails, à espera do advogado e do CRN (P-T6) | Pend. | 5 #31 |
| 170 | Spec §4.1 | `?ok=…&erro=fixadas` nas Notas | Também `&nota=`, `?erro=falha` e `&envio=` | Doc | 5 #32 |
| 171 | RN-610 | Ordem por `updated_at` | Fixar não muda `updated_at`, mas troca `atualizada_por` | Doc | 5 #33 |
| 172 | RN-611 | Guarda em `ia` e `portal` | Também `src/app/p`, `lembretes` e `notificacoes` | Doc | 5 #34 |
| 173 | Spec (silente) | Qual nome do paciente as tarefas mostram | Nome de registro; o nome social pede decisão do dono | Comp. | 5 #35 |
| 174 | Spec §6.2 | Ação "Editar" | Sem botão: o título é o link para a edição | Doc | 5 #36 |
| 175 | Spec §7 | — | Sem JavaScript não há exclusão; "Salvar tarefa" volta à lista sem o `?paciente=` | Doc | 5 #37 |
| 176 | Spec §4.1, US-613, RN-609 | Recepção sem acesso; cartão do painel inicial e busca do Plano 28 | Pendência do rebase sobre os Planos 26 e 28 (`tarefasDoInicio` sem chamador) | Pend. | 5 #38 |
| 177 | R-310 do Plano 20 | Menu com até 9 itens | Até 10, com `px-3` (decisão da orquestradora, 24/11/2026); reorganização depois dos Planos 25 a 28 | Pend. | 5 #39 |
| 178 | Plano, Task 5 | `exportacao-job.test.ts` | Casos em `exportacao.test.ts` | Doc | 7 #12 |
| 179 | Plano, Task 5 | E2E verde e carga medida | Escritos e não rodados em `b9d8caf` | Pend. | 7 #13 |

Plano 29, PR 1: para decidir com o dono, #173 (Comp.).
### Mensagens e recados (Plano 25, PR 2)

Conferido no branch `plano-25-chat-recados` em `fdeefa0` (Tarefas 2 a 7, antes do merge do PR 1 e do rebase; 23/11/2026),
contra a spec `docs/superpowers/specs/2026-11-17-nutridebby-25-chat-recados-design.md` (v0.4, CH-D70 a CH-D77) e o plano
`docs/superpowers/plans/2026-11-17-nutridebby-25-chat-recados.md`; detalhe nas divergências 68–76 do
[cap. 5](05-agenda-portal-conteudo.md#divergências-encontradas), 22 do [cap. 2](02-banco-de-dados.md#divergências-encontradas)
e 14 do [cap. 1](01-visao-geral-e-arquitetura.md#divergências-encontradas). Números provisórios: outro plano que fechar antes
na `main` pode tomar a faixa, e o rebase renumera (como no Plano 20). Renumerados no merge da `main` `123b78e` (o Plano 22 ocupou 154–160) e de novo no de 02/12/2026 (o Plano 23 ocupou até a 211; as do cap. 5 e do cap. 2 também mudaram de número).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 212 | RN-458, RN-472 | `aviso_email` e `aviso_nutri_em` em `chat_configuracoes` | Em `chat_avisos_nutri` (`staff_only`, CH-D70, já na §9.4 da spec); `chat_configuracoes` só tem `horario_ativo` | Doc | 5 #68, 2 #22 |
| 213 | Plano, "Architecture" e "Estrutura de arquivos" | Seis tabelas; lista de arquivos | Sete tabelas; também `sessao.ts`, `src/components/mensagens/`, `contador-de-mensagens.tsx`, `formulario.ts` e os componentes das telas | Doc | 5 #69, 1 #14 |
| 214 | §6.2 "Menu e abas" | Aba "Recados" | Só "Conversas" e "Dúvidas da IA Nutri" no PR 2; "Recados" na T10 (PR 3). **Resolvida no PR 3** | Pend. | 5 #70 |
| 215 | RN-472 | Horário no app sempre que `horario_ativo` | Só com o envio aberto (liberada, não pausada, titular ativo; rodada da T7) | Doc | 5 #71 |
| 216 | RN-473 | "Sem conexão…" no componente da conversa | Também a página mínima do service worker na navegação sem rede (503, aviso de urgência, "Voltar para Hoje"), texto fora da §6.2 | Doc | 5 #72 |
| 217 | §6.2 "Portal: conversa" | O texto de "só recados" no caso de só recados | Também sem nenhum recado (só pela URL: a faixa esconde o link). **Resolvida no /code-review do PR 2**: sem recado, redireciona para `/p/inicio` | Doc | 5 #73 |
| 218 | §6.2 "`ENTIDADE_ROTULO` e Histórico" | Rótulos dos atos em `acaoDoItem` | Em `rotuloDaAcao` (`audit.ts:137-140`) | Doc | 5 #74 |
| 219 | `CLAUDE.md`, regra 9 (frase do Plano 25) | Conversão do anexo na fila `chat-anexo` e `app_chat_soltar_anexo` no `naMesmaTransacao` | A fila e o upload só no PR 3; hoje só a anonimização solta ponteiros. **Resolvida no PR 3** | Pend. | 5 #75 |
| 220 | CH-D45 | Um nome só para a fila ("Dúvidas da IA Nutri") | O e-mail `risco_ia_nutri` ainda diz "Abra as dúvidas dos pacientes no NutriDeby." e "Abrir as dúvidas dos pacientes". **Resolvida na T9 (PR 3)** | Pend. | 5 #76 |
| 234 | §6.2 "Conversa: `?erro=` do upload sem JS" | Códigos fechados sem `vazio` e `longo` | `ERROS_DO_UPLOAD_PAINEL`/`_PORTAL` com `vazio` e `longo` (sem JS, o formulário inteiro vai à rota do arquivo; CH-D78, CH-D80) | Doc | 5 #77 |
| 235 | Plano, Task 9 (interface) | `responderDuvidaPelaConversa(ctx, id, { texto })` → `{ id } \| ja_tratada \| nao_liberada \| erro` | Exige `patientId`; também `indisponivel` e `{ id, risco }`; `abrirDuvida` com `conversaLiberada` injetada; `duvidaParaResponder` | Doc | 5 #78 |
| 236 | Plano, Task 9 ("Ordem") | A resposta sempre resolve a dúvida | Com o selo `risco`, a dúvida fica na fila até "Marcar como vista" (CH-D82; spec v0.4 emendada) | Comp. | 5 #79 |
| 237 | RN-467; plano, T8b | `anexo: { nome, tipo, arquivo }`; ZIP `mensagens/<data>-<id curto>.<ext>` | Também `situacao`; o id completo da mensagem no nome | Doc | 5 #80 |
| 238 | RN-474 | Presa em `processando` há mais de 1 h → `falhou` | Só sem job vivo de `chat-anexo`; o `created` velho só conta como morto com o worker de pé há mais de 1 h (CH-D81) | Doc | 5 #81 |
| 239 | CH-D77 | Socorro da recusa em qualquer recusa | Sem JS, a recusa da foto volta por 303 só com o aviso fixo (RN-450) | Pend. | 5 #82 |
| 240 | CH-D82, CH-D83 | — | Cinco textos provisórios no código e na spec, a confirmar com a Debby | Pend. | 5 #83 |
| 241 | Revisão RLS da T10 (R-M4) | Idempotência do recado pela `marca` | Sem dedupe no servidor (precisa de migration); guarda de cliente e backlog | Pend. | 5 #84 |
| 242 | `paciente_com_conta` (CH-D47) | Nada do chat para a sessão de paciente sem conta | `paciente_arquivos` mostra os metadados técnicos de `chat_anexo*` a ela (CH-D79; esconder exige migration) | Pend. | 2 #23 |

**Para decidir com o dono** (tipo Comp.): #10, #18, #28, #32, #35, #36, #39, #40, #55, #58, #59, #68, #74, #153 e, do
Plano 22 (PR 2), #157. As de tipo Doc entram na próxima versão da spec ou do documento citado. Decididas no fechamento do
Plano 23 (24/11/2026): #175 (AG-D82), #198 (AG-D80) e #199 (AG-D81) — eram #168, #191 e #192 antes da renumeração.
Plano 22 (PR 4): #230 (Comp.).
Plano 25 (PR 3): #236 (Comp.).


### Site, opiniões, Início e busca (Plano 28, fechamento)

Conferido na `main` depois dos PRs #98, #99 e #103 (05/12/2026), contra a spec `docs/superpowers/specs/2026-11-17-nutridebby-28-site-opinioes-painel-design.md` (v0.3 e a §14 com SP-D53 a SP-D77) e o plano `docs/superpowers/plans/2026-11-17-nutridebby-28-site-opinioes-painel.md`. Números provisórios, como nas outras seções: o rebase de outro plano pode renumerar. Detalhe nos capítulos: [§2.13.6](02-banco-de-dados.md#2136-divergências-do-plano-28-no-banco), [§5.15.2](05-agenda-portal-conteudo.md#5152-divergências-do-plano-28-site-opiniões-início-e-busca-no-código) e [§7.16](07-testes-qualidade-e-processo.md#716-testes-do-plano-28-site-opiniões-início-e-busca).

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 243 | Manual §5.15 (PR 2) | `app_opiniao_apagar_a_pedido` é `SECURITY DEFINER` | `SECURITY INVOKER` desde a T4c; continua em `FUNCOES_COM_PAPEL` porque cita o papel. **Corrigida no fechamento** | Doc | 5 #1, 2 #1 |
| 244 | Spec §9.6 | "não se aplica" para as funções dos gatilhos no `FUNCOES_COM_PAPEL` | `recusa` (a decisão do Plano 26 para função com ramo que recusa com 42501) | Doc | 2 #2 |
| 245 | Plano 28, SP-D54 | IP do E2E da busca em `10.9.28.100`–`.104` | `e2e/busca.spec.ts` usa `10.9.28.60`, fora do bloco | Doc | 5 #2, 7 #2 |
| 246 | Plano 28, SP-D61 e T11 | Lista `SEMEADA_PELO_DONO` em `test/isolamento.test.ts` | `opinioes: 'dono'` dentro de `PAPEL_DA_FABRICA`; nenhuma lista nova | Doc | 5 #3, 7 #1 |
| 247 | Plano 28, T11 (CS-564) | Início com todos os cartões ligados na carga | A semente alimenta documentos, tarefas, aniversariantes, opiniões novas, agenda e métricas; solicitações, mensagens e pedidos do titular voltam `null` | Pend. | 5 #4 |
| 248 | Spec (silente) e decisão da orquestradora de 24/11/2026 | Idade mínima e data de nascimento nas projeções do site | Filtro provisório de 18 anos e data não nula nas duas funções de projeção, até o advogado (E-09, item 23; LGPD, art. 14) | Pend. | 2 #4 |
| 249 | E-09 (P-S2) | Redação final da autorização de publicar a opinião, do aviso do site, da base legal da opinião não publicada e da retenção | Textos provisórios na versão `opiniao-publicar-1.0` (nunca foi à produção); a redação do advogado vira a 1.1 | Pend. | 5, 6 |
| 250 | Plano 28, T9b | E2E de site e opiniões e carga rodados antes do merge | Escritos sem rodar (runner único; host compartilhado); a primeira rodada completa é do dono | Pend. | 6 §6.6, 7 #3 |
| 251 | Manual §1.5 a §1.7 (Planos 22, 23, 25) | Uma linha por módulo, por rota e por arquivo | Linhas duplicadas por merge (`src/lib/` na §1.5; `agenda` e `exames` ×3 na §1.6; `Painel` e `Portal do paciente` na §1.7); não são do Plano 28 e **ficaram como estão** | Doc | 1 |
| 252 | Manual §1.5 | "134 migrations (`0000` a `0133`, em 24/11/2026)" | A `main` tem 147 (`0000` a `0146`); **corrigida no fechamento** | Doc | 1 |
| 259 | Plano da Entrega 1 (E1-01), nome da migration | `0170_planos_gatilhos` | Nome definitivo; a numeração (0169 e 0170) segue a `main` em 29/12/2026 | Comp. | 2 §2.aa |
| 260 | Spec Planos §4, "limite de 30 pacientes ativos" | O gatilho `patients_limite_do_plano` usa o 30 escrito no corpo da função; `LIMITE_PACIENTES_ESSENCIAL` (`catalogo.ts`) é a cópia da aplicação | Duas cópias, uma regra: mudou num, muda no outro (o mesmo vale para `app_plano_efetivo` e `planoEfetivo`) | Doc | 2 §2.aa, 4 §4.x |
| 261 | Spec Planos §4, estados da assinatura | A admin só grava `isenta`, `ativa` e `pausada` (`ESTADOS_DA_ADMIN`); `teste`, `em_atraso`, `so_exportar` e `encerrada` existem no CHECK e em `planoEfetivo`, mas só entram na Entrega 2 | Entrega em etapas, como a spec §11 prevê | Comp. | 4 §4.x |
| 262 | Spec Planos, "guarda dos pontos de entrada" | `pontos-de-entrada.test.ts` confere só os arquivos listados em `ENTRADAS`: ponto de entrada esquecido não aparece | Limite conhecido e documentado no teste; a defesa é o teste de módulo de cada trilha | Doc | 4 §4.x |

Para decidir com o dono: nenhuma (tipo Comp.). Pendências externas: #248 e #249 com o advogado (pacote E-09, `../.sessoes/pacote-advogado-e09.md`); perguntas ao CRN-3 em `.claude/agent-memory/normas-cfn-lgpd/pendencias-consulta-crn3.md` (P-S1).

---

## Plano 29, PR 2: formulários para imprimir

| Item | Valor |
|---|---|
| Conferido contra | Branch `plano-29-c` em `8d370e9b` (T6, T7, os textos do PDF da revisão de normas da T6 em `73f74ef3` e os Minors da revisão de interface da T7; diff `3cf0f9c3..8d370e9b`), em 24/11/2026, antes da revisão final do PR 2, do rebase e do merge |
| Spec e plano | Os mesmos do PR 1 (Tasks 6 e 7); a spec ganhou os textos provisórios da RN-625, da RN-628, da §6.2 e da US-603 |
| Escopo do PR 2 | "Formulários para imprimir" (anamnese de cada modelo usável e a folha de avaliação física, em branco, em PDF gerado no worker), as rotas de situação e de download, o "Imprimir em branco" no editor do modelo e o guia `formularios`. O questionário pré-consulta (US-605) é do PR 4, com portão no Plano 27 |
| Migrations | Nenhuma (usa `formularios_impressao` e `formulario_pdf` do PR 1) |
| Filas novas | `formulario-pdf` e `expirar-formulario-pdf` (35 filas ao todo) |
| Variáveis de ambiente novas | Nenhuma |

**O que o PR 2 entrega.**

- Módulo `formularios` ([§5.16](05-agenda-portal-conteudo.md#516-formulários-para-imprimir-plano-29-pr-2)): pedido com a
  **chave** (sha256 de `LAYOUT_VERSAO` = 2, `updated_at` do modelo e dos cinco campos da marca; TN-D48, TN-D77), só modelos
  usáveis (TN-D49), reaproveitamento do PDF pronto da mesma chave, job na transação do pedido; folha de avaliação física a
  partir das constantes (RN-628); PDF sem nenhum dado de paciente (CS-604) com a identificação e o bloco de assinatura da
  RN-625 e os textos provisórios da revisão de normas da T6.
- Worker ([§6.14](06-worker-seguranca-operacao.md#614-formulários-para-imprimir-no-worker-plano-29-pr-2)): a troca do PDF
  da TN-D40 (`salvarArquivo` com `substitui`, ponteiro no `registrar`, o anterior apagado **depois** do commit com a
  conferência, nunca dentro do `registrar`), `sem_cota`, a rede dos pendentes (30 min) e dos órfãos (1 h; modelo arquivado há
  30 dias); o renderizador e o job só no worker (RN-639); 794 ms para 100 perguntas (RNF-602).
- Tela `/painel/configuracoes/formularios`, cartão no fim do hub, `GET /api/painel/formularios/[id]` (só `{ status }`) e
  `GET /api/painel/formularios/[id]/pdf` (302 para a URL assinada de 5 min, só `pronto` com a chave atual), "Imprimir em
  branco" no editor do modelo, `AtualizarFormulario` (3 s × 20, a demora com "Atualizar").
- Manual guiado: `formularios` v1, `modelos` v3, `configuracoes` v10 (23 guias).
- Testes, E2E (`e2e/formularios.spec.ts`) e axe dos estados ([§7.15](07-testes-qualidade-e-processo.md#715-testes-do-plano-29-pr-2)).

**Onde mora.**

| Assunto | Capítulo dono | Citado também em |
|---|---|---|
| Formulários para imprimir (módulo, chave, PDF, tela, rotas, guias) | [§5.16](05-agenda-portal-conteudo.md#516-formulários-para-imprimir-plano-29-pr-2) | §1.6, §1.10, §2.12, §6.12, §7.15 |
| Filas `formulario-pdf` e `expirar-formulario-pdf`, troca do PDF, limpeza, volta atrás | [§6.14](06-worker-seguranca-operacao.md#614-formulários-para-imprimir-no-worker-plano-29-pr-2) | §5.12 |

**Só acréscimos; o que fica para o fechamento do plano (T12).** O PR 2 inseriu uma linha no topo de `src/worker/index.ts`
(o import, `:60`) e 15 no fim (`:330-343`), duas em `src/modules/plataforma/armazenamento.ts` (o tipo, `:19-20`) e 6 + 35 linhas
no meio de `src/modules/ajuda/conteudo.ts` (guias `modelos` e `formularios`). As citações `index.ts:N` (N ≥ 60: +1; N ≥ 330:
+15), `armazenamento.ts:N` (N ≥ 19: +2) e `conteudo.ts:N` (N ≥ 361) dos caps. 1, 4, 6, 7, 8, 9 e 10 e deste README ficaram
deslocadas; e "33 filas" no §6.2.3 e nas linhas "Tabela única das 33 filas" e "Filas do worker (33)" deste README. Não foram
refeitas aqui porque o texto comum é disputado pelos planos paralelos: refazer pelo símbolo no fechamento, depois do rebase.

### Divergências do Plano 29, PR 2

Conferido em `8d370e9b` (24/11/2026); detalhe nas divergências 40–48 do
[cap. 5](05-agenda-portal-conteudo.md#divergências-do-plano-29-pr-2-nas-telas), 11–13 do
[cap. 6](06-worker-seguranca-operacao.md#divergências-do-plano-29-pr-2-no-worker) e 14 do
[cap. 7](07-testes-qualidade-e-processo.md#divergências-do-plano-29-pr-2-nos-testes). Os números colidem com os dos planos
paralelos, como os do PR 1.

| # | Fonte | Diz | Código | Tipo | Cap. |
|---|---|---|---|---|---|
| 180 | Plano, Task 6 | `LAYOUT_VERSAO = 1` | 2 (revisão de normas da T6) | Doc | 5 #40 |
| 181 | RN-625, RN-628, §6.2; guia | Textos do PDF e a guarda do papel | Provisórios, à espera da Debby, do advogado (E-09 item 28) e do CRN-4 | Pend. | 5 #41 |
| 182 | US-613, TN-D75, TN-D83, US-605 | Recepção negada, busca do 28, folha do 21, questionário do 27 | Pendências do rebase (o 26 já está na `main`, #73) e do PR 4 | Pend. | 5 #42 |
| 183 | Spec §7 | `?modelo=` e a âncora | Também `?envio=` e o marcador fixo `indisponivel` | Doc | 5 #43 |
| 184 | RN-622 | Pendente < 2 min não reenfileira | Só o da mesma chave | Doc | 5 #44 |
| 185 | RN-626 | Download da linha `pronto` | Também a chave atual e o modelo usável (404 se velha) | Doc | 5 #45 |
| 186 | Spec §7 | `aria-live="polite"` por linha | `role="status"` | Doc | 5 #46 |
| 187 | Spec §3, plano | Formas de `TIPOS_DE_FORMULARIO`, do retorno do job, de `EntradaDoPdf` e da folha | Ver cap. 5 | Doc | 5 #47 |
| 188 | RN-637 | Guarda: a IA não importa `@/modules/formularios` | Ainda não existe (Task 9, PR 3) | Pend. | 5 #48 |
| 189 | §6.2.3, README | 33 filas | 35 (só no §6.12, até a T12) | Pend. | 6 #11 |
| 190 | Spec (silente) | Tenant suspenso no job do formulário | `falhou`, sem gerar | Doc | 6 #12 |
| 191 | RNF-602 | p95 ≤ 30 s | Uma medida (794 ms), sem carga | Pend. | 6 #13 |
| 192 | Plano, Task 7 | Teste da recepção com o 26 | Ausente (o 26 não estava na base) | Pend. | 7 #14 |

Plano 29, PR 2: nada para decidir com o dono (as pendências são de rebase, de texto e de medida).

## Plano 29, PR 3: Google Agenda

Sem migration. Conteúdo: [§5.17](05-agenda-portal-conteudo.md#517-google-agenda-conexão-tela-e-varredura-plano-29-pr-3-t8-a-t10-pd-75) (módulo, rotas, tela, varredura, desconexão), [§6.15](06-worker-seguranca-operacao.md#615-google-agenda-no-worker-plano-29-pr-3) (filas, worker, variáveis),
[§3.19](03-autenticacao-e-acesso.md#319-oauth-do-google-agenda-e-o-refresh-token-plano-29-pr-3) (OAuth e token), [§7.16](07-testes-qualidade-e-processo.md#716-testes-do-plano-29-pr-3-google-agenda) (testes e E2E) e [§8.7](08-sustentacao.md#87-google-agenda-o-que-olhar-quando-algo-não-chega-plano-29-pr-3) (sustentação).
Divergências spec × código: lista numerada em [§5.17](05-agenda-portal-conteudo.md#divergências-do-plano-29-pr-3-nas-telas-e-no-worker) (404 depois da sessão, `api.ts` e `evento.ts` na T8a, `credenciais` no desconectar, `compartilhamentos.ts`, apagar primeiro, `agendaExiste` com 403, regras duplicadas no `CLAUDE.md`).
Decisões TN-D3, TN-D44, TN-D54, TN-D69, TN-D70, TN-D71, TN-D73, TN-D79, TN-D80, TN-D82 e TN-D85 estão aplicadas como na spec; "documento.pdf" (TN-D78) é do PR 2.
Runbook do dono: `docs/operacao/google-agenda.md` (P-T1, "Indisponível", volta atrás).

---

## Plano 21, PR 3: gasto energético 2

| Item | Valor |
|---|---|
| Conferido contra | Branch `plano-21-gasto` (a partir da `main` `7c737e1`, 06/12/2026), contra a spec `docs/superpowers/specs/2026-11-17-nutridebby-21-avaliacao-fisica-design.md` e o plano `docs/superpowers/plans/2026-11-17-nutridebby-21-avaliacao-fisica.md` (T9 a T11 e parte da T12) |
| Escopo | Fórmulas (`formulas-gasto.ts`), `energy_calcs` ampliada e imutável, serviço, tela com filtro Adulto/Atleta, "Usar como meta" e a marca "(estimado)" no editor do plano |
| Migration | `0157_gasto_energetico_2` (gerada, com o gatilho `energy_calcs_imutavel` como SQL extra); sem custom. O número muda se outra migration entrar antes (§5 de `docs/operacao/sessoes-paralelas.md`) |
| Detalhe | [§4.7.10 do cap. 4](04-modulos-clinicos.md#4710-gasto-energético-2-plano-21-pr-3-rn-356-a-rn-366) e §2.5.15 do [cap. 2](02-banco-de-dados.md) |
| Fora do PR | **Entregue no fechamento (T12, 08/12/2026):** backlog (seção "Plano 21"), spec v0.3 (AF-D59 a AF-D77 na §14.2.2 e o registro na §21), guia `avaliacao-fisica` v3, proposta do manual do usuário e runbook `docs/operacao/avaliacao-fisica.md`; os pacotes do advogado e do CRN-3 seguem com a orquestradora. Antes, ficavam para a T12: os textos da tela que a §6.2 não traz estão em `MSG_GASTO_TELA` como rascunho |

---

## Plano 26, fechamento (T12)

| Item | Valor |
|---|---|
| Conferido contra | `main` `4b9aa0f5` (08/12/2026): PR 1 (Relatórios), PR 2 (#84), PR 3 (#100) e PR 4 (#112, Equipe ligada em 07/12/2026) |
| Entregue neste fechamento | Spec: RE-D49 a RE-D58 e RE-D70 a RE-D73 na §14, R-500 na §12 e a §19; backlog (seção "Plano 26"); guias `configuracoes` v18 e `financeiro` v3; proposta do manual do usuário (`docs/manual-usuario/2026-12-08-proposta-plano-26.md`); runbook de conferência e risco aceito em `docs/operacao/recepcao.md`; glossário (recepção, `equipe_membros`, `EQUIPE_LIGADA`, termo) |
| Guia que **não** sobe | `seguranca` (nutricionista): v1 por decisão (RE-D20, RE-D42); a recepção tem `recepcao-seguranca` |
| Risco aceito | Lembretes de 24 h e 2 h de consulta online criada pela recepção levam o link da sala ao e-mail digitado (R-500); correção exige marcador de quem criou a consulta, com migration |
| Pendências | `docs/operacao/pendencias-fechamento-21-26.md` |

## Plano 21, fechamento (T12)

Ver [§4.7.11 do cap. 4](04-modulos-clinicos.md#4711-fechamento-do-plano-21-t12-entregue-dormente-e-pendente), a §21 da spec e `docs/operacao/avaliacao-fisica.md`.
