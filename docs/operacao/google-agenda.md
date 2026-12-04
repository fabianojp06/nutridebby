# Runbook do dono — Plano 29 (Tarefas e Notas, Formulários para imprimir, Google Agenda)

Origem: spec [`2026-11-17-nutridebby-29-google-tarefas-formularios-design.md`](../superpowers/specs/2026-11-17-nutridebby-29-google-tarefas-formularios-design.md)
e plano [`2026-11-17-nutridebby-29-google-tarefas-formularios.md`](../superpowers/plans/2026-11-17-nutridebby-29-google-tarefas-formularios.md)
("Ordem de entrega", TN-D67). O Plano 29 sai em quatro PRs; este runbook ganha uma seção por PR. A P-T1 (credenciais do
Google), o estado "Indisponível", a suspensão do consultório e a saída da nutricionista que conectou entram com o PR 3
(T8b e T10b). O PR 1 traz **todo** o banco do plano (TN-D1); os PRs 2, 3 e 4 não têm migration.

---

## PR 1 (banco, Tarefas e Notas) — Volta atrás

**O que muda no banco.** Duas migrations do PR 1 (os números saem do `db:generate` sobre a `main` na vez do trem, §5 de
`sessoes-paralelas.md`; refeitas em 03/12/2026 sobre a main: 0140 e 0141), só de **expansão**: cinco tabelas novas (`tarefas`, `notas`,
`formularios_impressao`, `google_agenda_conexoes`, `google_agenda_eventos`), as políticas, os gatilhos e a auditoria delas,
e os dois CHECKs de `stored_files` (`stored_files_tipo_valido` e `stored_files_dono`) refeitos com o tipo novo
`formulario_pdf` (C-605: nenhuma coluna nova em tabela existente). Nenhuma função `SECURITY DEFINER` (TN-D41).

**A imagem anterior roda sobre o banco do PR 1.** As tabelas novas ficam sem uso (a imagem antiga não as conhece: sem o
item "Tarefas" no menu e sem a seção "Tarefas" na ficha) e os CHECKs novos aceitam tudo o que ela grava (os tipos antigos
são um subconjunto). O migrador da imagem antiga não roda nada ao subir: as migrations dela já estão aplicadas.

Se o PR 1 der problema em produção:

1. **Preferir corrigir para a frente** (um PR de correção). Voltar a imagem só se a tela que quebrou for de uso diário
   (agenda, ficha, painel) e a correção não couber no mesmo dia.
2. Para voltar: trocar a imagem do serviço **pelo Easypanel** (`CLAUDE.md` do servidor, regra 1) para a do deploy
   anterior ao merge do PR 1, com o OK do dono (regra 3: é reiniciar serviço). **Sem snapshot da Hostinger**: o snapshot
   congela a VPS e exige reboot manual (aviso de 06/11/2026); a migration é só aditiva e o backup restic é diário.
   Merge e volta nunca das 03h às 07h30 (Brasília).
3. **Nunca apagar as tabelas novas nem as migrations** para "limpar" a volta: `tarefas` é auditada (o `excluir` vira
   linha de `audit_log`), as tarefas e notas gravadas se perderiam, e o journal do drizzle ficaria fora do banco. Elas
   ficam guardadas e voltam a aparecer quando a imagem do PR 1 (ou a da correção) subir de novo.
4. **Enquanto a imagem antiga estiver no ar** (o que fica de fora; registrar no incidente):
   - a cópia dos dados do titular (`dados.json`) sai **sem** a seção `tarefas` (RN-612): exportação pedida nesse
     intervalo é refeita depois da volta da imagem nova (LGPD, art. 18, II);
   - a anonimização da imagem antiga não apaga as tarefas do titular anonimizado; a rede `apagarTarefasDosAnonimizados`
     (em `src/modules/pacientes/lgpd.ts`, no começo da varredura de cada consultório) apaga essas tarefas na primeira
     varredura da imagem nova (RN-612);
   - o pedido de exclusão atendido pela imagem antiga já esconde as tarefas na imagem nova (a guarda é pelo estado do
     paciente, `bloqueado`), sem nada a refazer.
5. Depois da troca: `docker service ps nutri_app` e `docker service logs --since 10m nutri_app` sem erro, e o painel
   abrindo (Início, Agenda, ficha de um paciente).

**Aviso das migrations (CHECKs de `stored_files` com `NOT VALID`).** Na migration gerada do PR 1, os dois CHECKs de
`stored_files` foram recriados **à mão** com `NOT VALID` (pedido da orquestradora em 24/11/2026; comentário no próprio
SQL): o migrador roda todas as migrations numa transação só, e um CHECK validado varreria a tabela `stored_files`
inteira segurando o `ACCESS EXCLUSIVE` do `DROP`/`ADD CONSTRAINT` até o commit — o app ficaria sem ler nem gravar
arquivos durante o boot (como na 0107). Com `NOT VALID`, as linhas novas já são conferidas e as antigas, que cumprem a
regra (o tipo novo só acrescenta), não são varridas.
- **Edição à mão a reaplicar no §5**: ao regenerar as migrations sobre a `main` do momento (`sessoes-paralelas.md` §5),
  partir dos CHECKs da `main` (21, 22 e 25 também acrescentam tipos), acrescentar `formulario_pdf` no fim e **pôr de
  novo o `NOT VALID`** nos dois `ADD CONSTRAINT` — o `db:generate` não gera `NOT VALID`. Conferir com
  `grep -c "NOT VALID" drizzle/<número>_tarefas_google_formularios.sql` (tem de dar 2) e manter o comentário.
- **`VALIDATE CONSTRAINT` fica para um deploy seguinte** (SUS-116): uma migration própria, fora do trem do Plano 29, com
  `ALTER TABLE stored_files VALIDATE CONSTRAINT …` (trava `SHARE UPDATE EXCLUSIVE`: leituras e gravações seguem).
- A volta da imagem **não** precisa desfazer nada disso: a imagem antiga nunca grava `formulario_pdf`, e o CHECK
  `NOT VALID` vale do mesmo jeito para as gravações dela.

---

## PR 2 (Formulários para imprimir) — Volta atrás

A preencher na T7 (o plano já diz: os PDFs gerados ficam em `/data` até a limpeza).

## PR 3 (Google Agenda) — P-T1, "Indisponível" e Volta atrás

A preencher na T8b e na T10b (P-T1 em passos, URL de retorno, escopos, "Em produção", "Indisponível", suspensão do
consultório e saída da nutricionista que conectou; antes de voltar a imagem, desconectar pela tela).
