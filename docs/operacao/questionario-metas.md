# Runbook do dono — Questionário pré-consulta, recordatório 24 h e metas (Plano 27)

Origem: spec [`2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md`](../superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md)
e plano [`2026-11-17-nutridebby-27-questionario-recordatorio-metas.md`](../superpowers/plans/2026-11-17-nutridebby-27-questionario-recordatorio-metas.md)
(QP-D51). Entrega em quatro PRs: **PR 1** (fundação: tabelas, RLS, gatilhos, guardas e semente), **PR 2** (questionário
pré-consulta), **PR 3** (metas e o registro diário no app) e **PR 4** (recordatório 24 h). Este runbook nasce no PR 1 e
cresce a cada PR (uma seção por PR, com a "Volta atrás").

Regras fixas, para todos os PRs:

- **Merge = deploy**, sempre com o OK do dono, nunca das 03h às 07h30 BRT (backup das 03h e a janela do worker).
- **Sem snapshot da Hostinger** com a produção no ar: até a Hostinger resolver (aviso de 06/11/2026), o snapshot congela
  a VPS e exige reboot manual. A proteção é a migration só aditiva e o backup restic diário (conferir em
  `/var/log/backup.log` que o da madrugada do dia do merge terminou bem).
- **Antes de voltar para uma imagem anterior ao PR 2**: desligar o envio automático e cancelar os envios abertos (R-535;
  detalhes na seção 2, "Volta atrás").

---

## 1. PR 1 — fundação (só banco, nenhuma tela)

### O que muda

Duas migrations, que rodam sozinhas no boot do `nutri_app` (com o `DATABASE_URL_MIGRATOR`, regra 7):

- a **gerada** `0134_questionario_recordatorio_metas`: as seis tabelas novas (`questionario_envios`, `recordatorios`,
  `recordatorio_itens`, `metas_modelos`, `metas_paciente`, `metas_registros`), as colunas novas de `anamnesis_templates`
  (`finalidade` com default permanente `'anamnese'`, `envio_auto`, `envio_auto_dias`), o índice do modelo padrão refeito
  por finalidade, o UNIQUE novo em `anamneses` e o tipo `questionario_novo` no CHECK de `notifications`;
- a **custom** `0135_rls_questionario_recordatorio_metas`: a FK `questionario_envios_anamnese_fk` (de `questionario_envios`
  para `anamneses`; fica aqui porque, na gerada, o drizzle-kit cria o UNIQUE novo de `anamneses` depois das FKs e a
  migration falharia com 42830 — ao regenerar o PR sobre a `main`, ela continua na custom), RLS, `staff_only` (agora
  também em `anamnesis_templates`), auditoria, `REVOKE DELETE`, as políticas `paciente_meta_registro_com_conta` e
  `paciente_recordatorio_com_conta`, os gatilhos e as funções de fuso.

É **expansão, nunca contração**: nenhuma coluna existente muda, as colunas novas têm default ou são anuláveis, e as linhas
atuais de `anamnesis_templates` ficam todas `anamnese` (nada colide no índice refeito).

### Antes do merge

1. Conferir que o PR foi regenerado sobre a `main` do momento (`docs/operacao/sessoes-paralelas.md` §5): número das duas
   migrations, `drizzle/meta/_journal.json` e CI verde.
2. Conferir o backup da madrugada (`/var/log/backup.log`).
3. OK explícito do dono no PR.

### Depois do deploy

- O app sobe normalmente (a migration roda no boot). Nada aparece para a Debby nem para os pacientes: não há tela nova
  até o PR 2.
- Conferência rápida (só pelo painel do Easypanel, logs do `nutri_app`): a linha de migrations aplicadas, sem erro.

### Volta atrás

- **A imagem anterior sobre o banco novo funciona.** Ela não conhece as tabelas novas (não as lê nem grava), grava
  `anamnesis_templates` sem a coluna `finalidade` (o default `'anamnese'` vale para sempre), cria o modelo padrão com
  `onConflictDoNothing()` sem alvo (continua valendo com o índice por finalidade) e nunca lê modelos em contexto de
  paciente (o `staff_only` novo não a afeta). Voltar de imagem pelo Easypanel é seguro.
- **Nunca desfazer a migration** (o drizzle não tem "down"): depois que houver qualquer envio, recordatório ou meta, voltar
  o banco para antes do PR 1 apagaria prontuário. Se um problema exigir isso, parar e decidir com o dono; o único caminho
  seria restaurar o backup (`docs/operacao/restauracao.md`), perdendo tudo o que foi gravado depois dele.

---

## 2. PR 2 — questionário pré-consulta (telas, link, worker)

### O que muda

**Sem migration** (o banco é o do PR 1). Entram as telas e o worker do questionário:

- **Painel**: Configurações › Questionários pré-consulta (modelos, o padrão criado na primeira leitura e o cartão "Envio
  automático", que nasce desligado); na ficha, Anamnese › Questionários (enviar, cancelar, reenviar, ler as respostas e
  "Copiar para uma anamnese", que grava a anamnese com a nota "SIC" na leitura e no `prontuario.pdf`); o bloco
  "Questionário pré-consulta" na página da consulta (só a nutricionista).
- **Paciente**: o card "Questionário para responder" em Hoje, "Meus questionários" na Jornada e o formulário no app; a
  página do link sem login (`/questionario/<token>`, que nunca mostra respostas nem o nome do modelo).
- **Worker**: o e-mail `questionario_link` e o push `questionario_novo` (neutros: sem o nome do modelo nem as perguntas) e
  o job `questionarios-automaticos` a cada 30 min (cria os envios do automático, quando ligado; expira e cancela os
  abertos; leva o envio para a consulta remarcada).
- **LGPD**: o pedido de exclusão atendido cancela os envios ainda abertos (motivo `paciente_bloqueado`); os respondidos
  ficam (prontuário), e a anonimização não toca em nenhum envio. O `dados.json` ganha `questionarios` (os dois escopos) e
  o `prontuario.pdf`, a seção "Questionários pré-consulta — informações dadas pelo paciente (SIC)" (só os respondidos).

### Antes do merge

1. CI verde e o E2E do PR (`questionario.spec.ts` e os dois de acessibilidade) rodado pela orquestradora.
2. Conferir o backup da madrugada (`/var/log/backup.log`).
3. OK explícito do dono no PR, fora das 03h às 07h30 BRT.

### Janela do deploy (R-535)

O Easypanel troca o `nutri_app` e o `nutri_worker` em momentos diferentes. Se a imagem nova do app já estiver no ar e o
**worker ainda for o antigo**, um envio feito nesses minutos sai assim:

- o worker antigo recebe o job `questionario_link` na fila de e-mail, não conhece o modelo e lança no `renderEmail`
  (`Tipo de e-mail desconhecido`); a fila tenta de novo (`retryLimit` 3, cerca de 7 min ao todo) e desiste: **o e-mail se
  perde** e o envio fica "Aguardando resposta" (o paciente com o app ainda vê o card em Hoje);
- o push `questionario_novo` do mesmo envio fica `falhou` (`sem_modelo`) ou `ignorada` (sem aparelho), sem efeito.

O que fazer: não enviar questionários enquanto o deploy não terminar (o envio automático nasce desligado, então só há envio
manual nessa janela). Se algum saiu, conferir os envios criados na janela — na ficha de cada paciente atendido no período
(Anamnese › Questionários) — e, em cada um, **"Cancelar envio" + "Reenviar"** (o envio novo sai com o worker novo e um link
novo). Consulta ao banco de produção só pelo dono, com a confirmação de sempre (regra 3 do servidor); nenhuma sessão nem
subagente consulta a produção.

### Depois do deploy

- Logs do `nutri_worker` (Easypanel): a linha `worker iniciado`.
- **E-mail perdido na janela: o log não mostra.** O erro do `renderEmail` sobe do `processEmailJob` sem linha de log (ele
  só registra `e-mail enviado`, `e-mail ignorado: conta suspensa (RN-15)` e `e-mail de tipo legado descartado (RN-128)`,
  `src/email/job.ts`); o `semDetalhe` (`src/worker/sem-detalhe.ts:23-31`, igual na imagem do PR 1) manda o original ao
  Sentry, com a mensagem filtrada e as tags `fila`/`motivo`, e relança `falha no job email (Error)`, que só vai ao
  `output` do job no pg-boss. Nenhuma linha do log tem `Tipo de e-mail desconhecido`. Para achar o e-mail perdido:
  1. **Pela tela** — o caminho que vale sempre que houve envio manual na janela (do início da troca do `nutri_app` até a
     linha `worker iniciado` do worker novo): na ficha de cada paciente que recebeu envio no período (Anamnese ›
     Questionários), os envios "Aguardando resposta" criados na janela; em cada um, "Cancelar envio" + "Reenviar".
  2. **Sentry**, se estiver ligado (hoje desligado, E-07): issue com a tag `fila=email` entre o início e o fim do deploy.
  3. **No banco, só pelo dono**, com a confirmação de sempre (regra 3 do servidor; só leitura; nenhuma sessão nem
     subagente roda): `docker exec -i $(docker ps -q -f name=nutri_db | head -n1) psql -U postgres -d nutri -c "select id,
     created_on, completed_on, retry_count, output from pgboss.job where name = 'email' and state = 'failed' and
     created_on >= '<início da janela, em UTC>'"`. O `data` do job é selado e o `output` só traz `falha no job email
     (Error)`: a consulta diz quantos e-mails falharam e quando, nunca para quem — o paciente sai do passo 1. A fila
     `email` apaga os jobs terminados depois de 1 dia (`deleteAfterSeconds: 86_400`, `src/jobs/queues.ts:12`): rodar no
     mesmo dia.
- Abrir Configurações › Questionários pré-consulta uma vez (cria o "Questionário pré-consulta" padrão) e conferir que o
  "Envio automático" está desligado até a Debby decidir ligar.
- **Antes de a Debby ligar o envio automático**, lembrá-la das pendências legais abertas da spec (§15; não travam a v1,
  mas ela decide sabendo): **P-Q1** (o questionário e o registro diário de metas são telemonitoramento da Res. CFN
  760/2023 e pedem o TCLE antes do primeiro envio? — CRN-3), **P-Q2** (link sem código de 6 dígitos — CRN-3/advogado),
  **P-Q5** (login com 2FA como os "dois níveis" da Res. CFN 594/2017, art. 8º, II, e a meta de atividade física —
  CRN-3), **P-Q6** (aviso do formulário no link sem conta, termo do paciente que não cita os questionários, texto livre
  depois da anonimização — advogado) e **P-Q7** (conferir no DOU a Res. CFN 760/2023 e a norma que prorrogou o novo
  Código — `normas-cfn-lgpd`). Com o automático ligado, o envio sai sem a nutricionista pedir caso a caso; se o CRN-3
  responder "sim" à P-Q1, o envio passa a exigir o TCLE antes de sair (RN-523, RN-533; backlog).

### Volta atrás (imagem anterior ao PR 2, a do PR 1)

**Antes de voltar**:

1. Desligar o envio automático (Configurações › Questionários pré-consulta › "Envio automático", desmarcar "Enviar
   sozinho" e salvar). Na imagem antiga, "Arquivar" do modelo automático (que ela mostra em Modelos de anamnese) daria
   erro 23514 (o CHECK `anamnesis_templates_envio_auto_coerente` — modelo automático só de questionário e não arquivado — é
   do PR 1, e o código que desliga o automático no mesmo `UPDATE` do arquivamento é do PR 2).
2. Cancelar os envios abertos pela tela (Anamnese › Questionários › o envio › "Cancelar envio"): a imagem antiga não tem a
   página do link nem a fila do automático, e o link do e-mail daria 404.

**Enquanto a imagem antiga estiver no ar**:

- Os modelos de questionário aparecem no seletor "Modelo" da anamnese (a imagem antiga não filtra a finalidade): não
  usá-los para preencher anamnese.
- **Não editar modelo de questionário** (a imagem antiga os mostra em Modelos de anamnese): o "Salvar" dela
  (`salvarModelo` da imagem do PR 1, `src/modules/pacientes/anamnese.ts`) grava o `schema` só com as perguntas e **apaga
  o "Texto de abertura"** (`schema.introducao`). A volta à imagem nova não o recupera: redigitar em Configurações ›
  Questionários pré-consulta. Os envios já feitos não mudam (levam a cópia do modelo).
- **A anamnese copiada de um questionário aparece sem a nota SIC** ("Contém respostas do questionário respondido pelo
  paciente em {data} (SIC — segundo informações coletadas).") na leitura e no `prontuario.pdf`: a nota vem do vínculo
  `questionario_envios.anamnese_id`, que só a imagem nova lê. O vínculo fica no banco e a nota volta com a imagem nova.
- **A exportação sai sem os questionários**: o `dados.json` sem `questionarios` e o `prontuario.pdf` sem a seção
  "Questionários pré-consulta — informações dadas pelo paciente (SIC)" e sem a nota SIC das anamneses copiadas. **A
  cópia ao titular (LGPD, art. 18, II; RN-553) pedida nesse período sai incompleta**: anotar os pedidos atendidos com a
  imagem antiga e, de volta à imagem nova, gerar a exportação de novo para esses titulares.
- **Os bloqueios feitos nesse período não cancelam os envios abertos** (o cancelamento no bloqueio é do PR 2), e a volta à
  imagem nova **não refaz** o cancelamento. É inofensivo — o gatilho `questionario_envios_regras` barra a resposta de quem
  não está `ativo` e o link mostra "Este questionário não está mais aberto." —, mas o envio fica registrado como
  "Aguardando resposta" até o worker novo expirá-lo no prazo (ou a consulta passar).
- A agenda de `questionarios-automaticos` continua no banco do pg-boss: os jobs podem continuar nascendo a cada 30 min,
  sem consumidor, até a manutenção do pg-boss apagá-los. Inofensivo — com o automático desligado (passo 1), uma rodada que
  o worker novo pegue depois da volta só expira e cancela o que já deveria, e cada rodada recalcula tudo (índice único e
  `ON CONFLICT DO NOTHING`: rodadas repetidas não duplicam envio).

**Nunca** voltar para uma imagem anterior ao PR 1 (ver a seção 1).

---

## 3. PR 3 — metas (biblioteca, ficha e o registro diário no app)

### O que muda

**Sem migration** (as tabelas `metas_modelos`, `metas_paciente` e `metas_registros` e os gatilhos são do PR 1). Entram:

- **Painel**: Configurações › Modelos de metas (biblioteca do consultório, "Incluir sugestões" enquanto o consultório nunca
  teve modelo); na ficha, a seção **"Metas"** da aba Plano alimentar (atribuir a partir de um modelo ou à mão, até 8
  vigentes; os 7 últimos dias e a adesão de 30; "Editar", "Encerrar" e o atalho "Criar lembrete de …" do Plano 17), o
  registro da meta (30 dias) e a seção "Metas" do Início da ficha (com o "No app do paciente").
- **Paciente**: o card **"Metas de hoje"** em Hoje (depois dos cartões do aparelho) com "Cumpri"/"Não cumpri" de hoje, e
  a página **"Minhas metas"** (`/p/metas`, pelo link "Ver minhas metas"), com hoje e ontem graváveis e os 5 dias anteriores
  em leitura. O dia gravado vem sempre do banco, no fuso do consultório (a tela só diz "hoje" ou "ontem").
- **LGPD**: o pedido de exclusão atendido encerra as metas ativas (os registros ficam, são prontuário); a anonimização não
  toca nas metas. O `dados.json` ganha `metas` e o `prontuario.pdf`, a seção "Metas" (adesão e registros).
- O título da meta nunca vai a push, e-mail, log, URL nem ao título da aba (`<title>`): as telas do registro e de "Minhas
  metas" têm título fixo ("Registro da meta", "Minhas metas").

### Antes do merge

1. CI verde e o E2E do PR (`metas.spec.ts`, os dois de acessibilidade e `ficha.spec.ts`) rodado pela orquestradora.
2. Carga (RNF-521): o p95 de Hoje (`/p/inicio`, agora com os dois cards na transação da faixa), de "Minhas metas"
   (`/p/metas`) e do Início da ficha dentro de 800 ms e o do registro do dia (`POST /api/p/metas/:id`) dentro de 300 ms
   (thresholds de `test/carga/cenario.js`), com a semente de carga que dá 3 metas e 1 questionário aberto aos pacientes de
   sessão (`docs/operacao/carga.md`, com OK do dono e na madrugada; anotar no PR).
3. Conferir o backup da madrugada (`/var/log/backup.log`).
4. OK explícito do dono no PR, fora das 03h às 07h30 BRT.

### Depois do deploy

- **Antes de a Debby usar "Incluir sugestões"** (e de dar a primeira meta), lembrá-la das duas pendências legais da spec
  (§15) que são justamente sobre as metas — não travam a v1, mas ela decide sabendo: **P-Q1** (o registro diário de metas,
  como o questionário, é telemonitoramento da Res. CFN 760/2023 e pede o TCLE antes? — CRN-3) e **P-Q5** (a meta de
  atividade física cabe como orientação geral da nutricionista, Res. CFN 599/2018, art. 40, e 856/2026, art. 54? — CRN-3;
  uma das 6 sugestões é de atividade física, e ela pode deixá-la de fora ou arquivá-la).
- Abrir Configurações › Modelos de metas uma vez e, se a Debby quiser, "Incluir sugestões" (as 6 sugestões gerais; ela
  ajusta cada meta ao paciente antes de atribuir).
- Conferir num paciente de teste (ou com a Debby): atribuir uma meta, abrir o app desse paciente e tocar "Cumpri" em Hoje
  — o botão fica marcado e aparece "Registrado: cumpriu hoje."; na seção "Metas" da ficha, o dia de hoje aparece como
  "Cumpriu" na faixa dos 7 dias.
- Nada no worker: as metas não têm job nem aviso (o atalho dos lembretes usa os lembretes do Plano 17, que já existem).

### Volta atrás (imagem anterior ao PR 3, a do PR 2)

**Nada a fazer antes de voltar.** A imagem anterior não conhece as metas: os cards somem (o "Metas de hoje" do app, a
seção "Metas" da ficha e do Início, "Modelos de metas" em Configurações) e `/p/metas` dá 404. **Os registros ficam** no
banco, intactos (sem DELETE; ninguém os grava enquanto a imagem antiga estiver no ar), e voltam a aparecer com a imagem
nova.

**Enquanto a imagem antiga estiver no ar**:

- **Os bloqueios feitos nesse período não encerram as metas** (o encerramento no bloqueio é do PR 3), e a volta à imagem
  nova **não refaz** o encerramento. É inofensivo: o gatilho `metas_registros_regras` exige o titular `ativo` (o paciente
  bloqueado não registra), e a equipe não edita a meta de paciente bloqueado (o gatilho `metas_paciente_regras` só deixa
  "encerrar"). A meta fica "Ativa" na ficha (seção Metas e Início) e na exportação, e **não dá para encerrá-la pela tela** depois
  da volta: a ficha do paciente bloqueado é só consulta (a seção não mostra "Encerrar" e o servidor recusa a escrita).
  Anote os pacientes bloqueados nesse período; acertar essas metas é mudança no banco de produção, só com o OK do dono
  (manual técnico, cap. 4, divergência 44).
  **De volta à imagem nova, para achá-los** (decisão #171: só anotar, sem caminho novo no app): no banco, **só pelo
  dono**, com a confirmação de sempre (regra 3 do servidor; **só leitura**; nenhuma sessão nem subagente roda). Com a
  imagem do PR 3 no ar, o bloqueio encerra as metas na mesma transação: todo paciente bloqueado com meta "Ativa" foi
  bloqueado com a imagem antiga. A consulta devolve só ids, a data do bloqueio e a contagem — nunca o título da meta
  (RN-551) nem o nome do paciente:
  `docker exec -i $(docker ps -q -f name=nutri_db | head -n1) psql -U postgres -d nutri -c "select m.tenant_id,
  m.patient_id, p.bloqueado_em, p.anonimizado_em is not null as anonimizado, count(*) as metas_ativas from metas_paciente
  m join patients p on p.tenant_id = m.tenant_id and p.id = m.patient_id where p.status = 'bloqueado' and m.situacao =
  'ativa' group by m.tenant_id, m.patient_id, p.bloqueado_em, p.anonimizado_em order by p.bloqueado_em"`.
  Nenhuma linha: nada a acertar.
- **A exportação sai sem as metas**: o `dados.json` sem `metas` e o `prontuario.pdf` sem a seção "Metas". **A cópia ao
  titular (LGPD, art. 18, II; RN-553) pedida nesse período sai incompleta**: anotar os pedidos atendidos com a imagem
  antiga e, de volta à imagem nova, gerar a exportação de novo para esses titulares.

**Nunca** voltar para uma imagem anterior ao PR 1 (ver a seção 1); voltar para a do PR 1 segue também a seção 2.

## 4. PR 4 — recordatório 24 h (aba Anamnese, ficha e prontuário)

### O que muda

**Sem migration** (as tabelas `recordatorios` e `recordatorio_itens`, os gatilhos e a RLS são do PR 1). Depende do Plano 19 já na
`main` (o cálculo, os micronutrientes e o formato dos valores congelados). Entram:

- **Painel**: na aba Anamnese da ficha, "Recordatórios" ao lado de "Anamneses" e "Questionários": a lista (dia relatado, itens,
  energia), "Novo recordatório" e o editor (refeições com horário e local, alimentos da TACO, USDA ou "Meu alimento" com gramas ou
  medida caseira, "Item sem cadastro" sem cálculo, observação, "Dia fora do comum"), com o "Total do dia", a comparação com a meta
  do plano publicado e com o último gasto energético, e "Ver todos os nutrientes". Salvar é por botão; os valores dos alimentos
  ficam **congelados** ao salvar (editar o "Meu alimento" depois não muda o recordatório já salvo).
- A seção **"Recordatórios 24 h"** do Início da ficha (rótulo genérico "Recordatório" e o dia relatado) e o "Adicionar →
  Recordatório 24 h" em Avaliações. O guia novo `recordatorio`.
- **Prontuário e LGPD**: o `dados.json` ganha `recordatorios` (itens, quantidades, medida e valores congelados com a fonte) e o
  `prontuario.pdf`, a seção "Recordatórios 24 h" com os itens e o total do dia. O bloqueio não muda nada nos recordatórios (são
  prontuário, de guarda permanente; o paciente bloqueado fica em leitura).
- O paciente **não vê** o recordatório no app; a IA nunca o lê (guarda RN-552); a recepção não acessa. O alimento, o preparo e a
  observação nunca vão a log, e-mail, push, URL nem ao `audit_log` (que guarda só ids).
- "Este alimento está em uso …" (excluir um "Meu alimento") passa a citar o recordatório.

### Antes do merge

1. CI verde e o E2E do PR (`recordatorio.spec.ts`, os dois de acessibilidade e `ficha.spec.ts`) rodado pela orquestradora: o PR
   foi preparado **sem rodar E2E, build nem a suíte inteira**.
2. Conferir o backup da madrugada (`/var/log/backup.log`). Sem snapshot da Hostinger com a produção no ar (congela a VPS).
3. OK explícito do dono no PR, fora das 03h às 07h30 BRT.

### Depois do deploy

- Abrir um paciente de teste (ou com a Debby): Anamnese › Recordatórios › "Novo recordatório" com dois alimentos e um "Item sem
  cadastro"; "Salvar recordatório" mostra "Recordatório salvo." e o total; a seção "Recordatórios 24 h" aparece no Início.
- **Antes de a Debby usar**, lembrá-la da pendência P-Q4 da spec (a comparação do recordatório com valores de referência de
  micronutrientes fica para depois; hoje compara só com a meta do plano e com o último GET).

### Volta atrás (imagem anterior ao PR 4, a do PR 3)

**Nada a fazer antes de voltar.** A imagem anterior não conhece o recordatório: a aba "Recordatórios", a seção do Início e o item do
Adicionar somem e as páginas dão 404; `dados.json` e `prontuario.pdf` saem sem os recordatórios. **Os recordatórios ficam** no banco,
intactos (sem DELETE), e voltam a aparecer com a imagem nova. Enquanto a imagem antiga estiver no ar, **ninguém grava recordatório**;
a exclusão de um "Meu alimento" usado continua barrada pela FK (`ON DELETE RESTRICT`), só com o texto antigo.
