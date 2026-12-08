# Aviso da falha do WebKit noturno (SUS-117)

O CI roda o portal do paciente no WebKit (job `e2e-webkit` do `ci.yml`) toda noite na `main`, às 09h UTC (06h de Brasília), e à mão. O job é informativo: não bloqueia merge nem deploy. Para a falha não passar despercebida, o workflow `.github/workflows/webkit-aviso.yml` abre uma issue.

## Como funciona

- Gatilho: `workflow_run` do workflow `ci`, `types: [completed]`. Só age se a execução original foi `schedule`, na branch `main`, com resultado `failure`, **e** o job `e2e-webkit` dela falhou (consultado pela API).
- Então abre a issue **"WebKit noturno falhou (AAAA-MM-DD)"** com o rótulo `webkit-noturno` (o rótulo é criado se não existir), o link da execução, o passo que falhou e, quando o log permite, a lista dos testes `[webkit]` que falharam. Se já houver uma issue **aberta** com o rótulo, comenta nela em vez de abrir outra. Feche a issue quando corrigir.
- Permissões, só neste arquivo: `contents: read`, `actions: read`, `issues: write`. Sem segredos, sem checkout, sem código de PR.
- Roda em `ubuntu-latest` (o repositório é público, sem custo de minutos; o `deploy.yml` já usa o runner hospedado). O runner da VPS nunca roda `workflow_run` (ver `runner-proprio.md`).
- **Por que um arquivo à parte:** o `deploy.yml` chama o `ci.yml` como workflow reutilizável só com leitura. Um job com `issues: write` dentro do `ci.yml` fez o deploy cair com `startup_failure` (correção no PR #94). Nunca recolocar o aviso no `ci.yml` e nunca chamar o `webkit-aviso.yml` do deploy. O teste `test/webkit-aviso.test.ts` guarda isso.

## Como testar

`gh workflow run` não dispara `workflow_run`; ele só dispara depois que o `ci` termina.

1. O `workflow_run` só vale com o arquivo na branch padrão (`main`): teste depois do merge.
2. Forçar uma falha real do WebKit sem estragar a `main` não é viável. O caminho possível: `gh workflow run ci.yml --ref main` (o `ci.yml` tem `workflow_dispatch`) roda o `e2e-webkit`, mas o evento é `workflow_dispatch`, não `schedule`, então o aviso **de propósito não age** (confirma o filtro: o job `avisar` aparece como "skipped" na execução do `webkit-aviso`).
3. Para exercitar o caminho de falha, abra um PR de teste que muda a condição do `if:` de `avisar` para aceitar `workflow_dispatch` — mas como `workflow_run` usa o arquivo da `main`, isso só funciona depois de mergeado; use só se for preciso e reverta em seguida.
4. Sem isso, a confirmação é a próxima falha noturna real: a execução `webkit-aviso` aparece na aba Actions logo depois do `ci` das 09h UTC. Execuções noturnas verdes aparecem como `avisar` "skipped" (condição `conclusion == 'failure'`); isso também prova que o gatilho está ligado.

Para checar o rótulo e as issues: `gh issue list --label webkit-noturno --state all`.
