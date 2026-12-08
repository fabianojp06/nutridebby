# Recepção (Plano 26) — operação

Runbook do papel `recepcao` (PD-101). Criado na T4 do Plano 26 (banco: papel, negação por padrão, `equipe_membros`);
completado na T11b (telas, `EQUIPE_LIGADA`, E2E). Spec: `docs/superpowers/specs/2026-11-17-nutridebby-26-relatorios-recepcionista-design.md`
§9 e §12 (R-498); plano: `docs/superpowers/plans/2026-11-17-nutridebby-26-relatorios-recepcionista.md`.

## O que o PR 2 muda no banco

Duas migrations (números dados pelo `pnpm db:generate` sobre a `main` do momento; nada reservado, `sessoes-paralelas.md` §5).
No rebase sobre a `main` `c5a4050` (Plano 25 PR 1, com a `0132_mensagens` e a `0133_rls_mensagens`, e Plano 22 PR 3) ficaram
`0134_recepcao` e `0135_rls_recepcao` (numeração provisória do branch; na `main` são `0138_recepcao` e `0139_rls_recepcao`) — numeração definitiva (refeita em 03/12/2026 sobre a main com o #68) (seção "Antes do merge", abaixo):

- **gerada `0134_recepcao`** — tabela `equipe_membros`; `user.ultimo_acesso_em` (anulável); CHECK `user_app_role_valido`
  com `recepcao` e o novo `user_recepcao_com_tenant`; `invites_tipo_valido` e `invites_alvo` com o convite `recepcao`.
  Só expansão (RNF-486): nenhum valor antigo deixa de valer, nenhuma coluna obrigatória nova.
- **custom `0135_rls_recepcao`** — `app_deny_recepcao`, `app_allow_recepcao`, `app_enable_tenant_rls` (corpo da 0070 +
  `recepcao_negada`), o laço que põe `recepcao_negada` em toda tabela do `public` com `tenant_isolation`, a RLS e o gatilho
  `equipe_membros_regras` de `equipe_membros`; depois (T5a/T5b) as liberações, as condições, os gatilhos de colunas
  (`patients_da_recepcao`, `patient_cadastro_da_recepcao`, `appointments_da_recepcao`, `tenants_so_nutri`), as funções
  refeitas (`fin_lancamentos_regras`, `app_appointments_regras_pedido`) e as quatro `SECURITY DEFINER`
  (`app_retorno_das_consultas`, `app_previsoes_de_retorno`, `app_consulta_tem_atendimento`, `app_cpf_em_uso`); no bloco 6
  (rebase sobre o Plano 25), o `CREATE OR REPLACE` dos quatro gatilhos do chat (`app_chat_conversas_regras`,
  `app_chat_mensagens_regras`, `app_chat_leituras_regras`, `app_recados_regras`, corpo da `0133_rls_mensagens`) com a
  `recepcao` na lista dos papéis que a RLS nega (CH-D71 da spec do 25): as sete tabelas do chat ficam negadas à recepção
  pelo laço (CH-D33). Detalhe no manual técnico, §2.6.9.

As políticas novas só pegam a sessão `recepcao` (RESTRICTIVE com `app_current_role() IS DISTINCT FROM 'recepcao'`): para
`nutri`, `paciente`, `worker`, `publico` e `conta` nada muda.

## Antes do merge

- **Numeração das migrations provisória.** A `0134_recepcao` e a `0135_rls_recepcao` foram geradas sobre a `0133` do Plano 25
  só para o branch ficar consistente. A numeração é refeita **uma vez só, na vez do merge**, pelo §5 de
  `docs/operacao/sessoes-paralelas.md` (gerada de novo com `pnpm drizzle-kit generate --name recepcao`, custom de novo com
  `--custom --name rls_recepcao` e o SQL de hoje, `prevId` encadeado, `drizzle-kit check`, referências renumeradas em docs,
  testes, `CLAUDE.md` e comentários). Ordem do trem definida pela orquestradora (24/11/2026): o #81 (Plano 22 PR 4) com
  `0134`/`0135`, depois o #68 com `0136`/`0137`, …, e **este PR por último**.
- No §5 da vez do merge, conferir de novo as tabelas e funções que entraram na `main` depois do Plano 25: tabela nova com
  `tenant_id` nasce negada (laço da custom e `app_enable_tenant_rls`); função nova que olha o papel entra em
  `FUNCOES_COM_PAPEL` com a decisão (`findPapelEmFuncoesViolations`); gatilho novo com lista fechada de papéis ganha a
  `recepcao` na lista dos que a RLS nega, como os do chat no bloco 6; tipo novo de notificação entra em `TIPOS_DA_AGENDA`
  ou em `TIPOS_FORA_DA_RECEPCAO`; rota nova do painel decidida nas guardas `ROTAS_DA_RECEPCAO`/`FORA_DO_PAINEL`.
- Recopiar o bloco 6 de cada gatilho do chat (`app_chat_conversas_regras`, `app_chat_mensagens_regras`,
  `app_chat_leituras_regras`, `app_recados_regras`) e o `app_appointments_regras_pedido` (bloco 4) a partir da definição
  mais recente na `main`, mudando só os pontos do papel `recepcao`; o teste `src/db/recepcao-gatilhos-copiados.test.ts`
  ("funções refeitas pela custom rls_recepcao: cópia da última definição anterior") quebra se esquecer — compara cada
  corpo da custom com o da última migration anterior a ela no `_journal.json` que define a função.
- Recriar o banco de dev da sessão, `pnpm db:migrate`, `pnpm e2e:seed` duas vezes e a suíte completa.

## Deploy

- Merge só com OK do dono (merge = deploy; a migration roda no boot do `nutri_app`), **fora das 03h–07h30 BRT** e fora do
  horário de uso.
- ~~**OK do dono ao texto do termo `sigilo-equipe-1.0`**~~ **feito em 24/11/2026** (cl. 8 neutra, cl. 7 com as cópias de segurança, versão de 24/11/2026). Era: antes do merge (RE-D72: texto legal novo, revisado pelo
  `normas-cfn-lgpd`, com as perguntas no pacote do advogado, E-09). Mudar o texto depois do merge sobe a versão: a recepção
  já ativa aceita a nova em `/conta/acesso-desativado` (seção "Versão nova do termo de confidencialidade", abaixo).
- **Sem snapshot da Hostinger** (congela a VPS, `CLAUDE.md` do servidor, regra 5): a migration é aditiva e o backup restic
  diário cobre a volta. Conferir antes, em `/var/log/backup.log`, que o último backup do `nutri_db` saiu bem.

### `lock_timeout` de 10 s (RE-D64, R-498)

O migrador do Drizzle aplica todas as migrations pendentes **numa transação só**. A conexão dele (`poolDoMigrador`,
`src/db/migrate.ts`) abre com `-c lock_timeout=10s`. O limite vale **para cada espera de trava**, em todos os comandos da
execução — a gerada (que trava `user`, lida em toda requisição) e o laço da custom (que trava, uma a uma, cada tabela com
`tenant_id`: as 66 que já existiam, com as sete do Plano 25; a 67ª, `equipe_membros`, nasce negada pelo `app_enable_tenant_rls`) —, **não para a
execução inteira**:

- as esperas **podem somar**: cada tabela pode esperar até 10 s sem estourar, e a migração inteira levar bem mais;
- a trava exclusiva de `user`, tomada pela gerada no começo, **fica presa até o fim da transação**, inclusive durante o laço;
  enquanto isso, toda requisição que lê `user` (login, sessão) espera atrás dela. Com a imagem anterior servindo, isso é
  lentidão (ou erro) no app durante a migração — mais um motivo para o horário calmo;
- uma transação do app que **já segura uma tabela** do laço e **depois lê `user`** pode fechar um ciclo com o migrador
  (ele segura `user` e espera a tabela; ela segura a tabela e espera `user`): o Postgres detecta o **deadlock** (`40P01`) e
  cancela um dos dois — a vítima pode ser a **requisição** (o usuário vê um erro e repete) ou o migrador (cai no caso abaixo).

Se alguma trava não sair em 10 s (a imagem anterior segurando uma transação longa), ou se o migrador for a vítima de um
deadlock:

1. o Postgres cancela o comando (`55P03 lock_not_available`, ou `40P01`) e a transação **volta inteira** — o banco fica como
   antes, nenhuma migration pela metade;
2. `scripts/migrate.ts` rejeita e o processo sai com erro; o `docker-entrypoint.sh` (`set -eu`) não chega ao `next start`;
3. o Swarm reinicia o container do `nutri_app`, que tenta as migrations de novo (a imagem anterior continua servindo até a
   nova ficar de pé).

No log do `nutri_app`, o estouro aparece como o erro do Postgres `canceling statement due to lock timeout` (SQLSTATE
`55P03`), seguido da saída do processo; o sucesso, como "Migrations aplicadas e role da aplicação conferido."
(`scripts/migrate.ts`). O teste `src/db/migrate.test.ts` (caso RE-D64) garante o `lock_timeout` de 10 s na conexão do
migrador; `src/db/recepcao-banco.test.ts` garante que a custom não tem `SET LOCAL lock_timeout`.

Se ficar em laço (o log do serviço repete o `lock_timeout`): ver no `nutri_db` quem segura a trava
(`select pid, state, query_start, left(query, 60) from pg_stat_activity where datname = current_database() and state <> 'idle'`),
**sem matar nada sem o OK do dono** (regra 3), e tentar de novo num horário calmo.

## Volta atrás

A imagem anterior ao PR 2 roda sobre o banco do PR 2 (expansão, RNF-486). Nela a recepção é recusada sem ver nenhum dado e
sem quebrar nada da nutricionista:

- **Entrada:** `evaluateSession` (`src/lib/session-rules.ts`) só aceita os papéis da lista de cada página
  (`allowed.includes(role)`); `recepcao` não está em nenhuma → `forbidden` em `requireUser`/`requireNutri` e 403 nas APIs.
  Nenhum dado aparece, mas a tela não é limpa: o `forbidden` leva ao aviso de outro papel
  (`/conta/outro-papel?esperado=nutri`), e essa página, na imagem anterior, também não aceita `recepcao` — ela redireciona
  para si mesma e o navegador mostra o erro de "muitos redirecionamentos" (o mesmo no `/inicio`, destino do login). É por
  isso que o PR 2 pôs a recepção nas listas de `/inicio`, `/conta/outro-papel` e da Segurança (RE-D67). **No PR 2 isso não
  acontece em produção:** com a Equipe desligada (abaixo), ninguém é convidado e não existe conta `recepcao`. Depois do PR 3
  (Equipe ligada), voltar à imagem anterior deixa a recepção nesse laço até a imagem nova voltar: avisar a nutricionista.
- **Banco:** as políticas `recepcao_*` não pegam os papéis que a imagem anterior usa (`nutri`, `paciente`, `worker`,
  `publico`, `conta`); `equipe_membros` fica sem uso.
- **Admin:** as listas filtram `app_role = 'nutri'` (`src/modules/plataforma/contas.ts`: `reenviarConvite`, `listarContas`,
  `contaPorId`, `resumoDasContas`); `metricas-sucesso.ts` não lê `user`; os e-mails de aviso filtram o papel
  (`monitoramento.ts` → `admin`, `agenda/aviso-nutri.ts` e `ia/nutri-paciente/contexto.ts` → `nutri`).
  **Conferido na T4** (23/11/2026, banco de dev da sessão, numa transação desfeita): com uma conta `recepcao` num consultório,
  `listarContas` e `resumoDasContas` contam o consultório uma vez, pela nutricionista, e a conta da recepção não aparece em
  nenhuma linha nem como e-mail da conta (`contaPorId`).
- **"Desativar pela Equipe"** só existe na imagem nova. Com a imagem anterior no ar, a recepção já não entra (item
  "Entrada"), então não há o que desativar; ao voltar para a imagem nova, as linhas de `equipe_membros` seguem como estavam.

Desfazer as migrations não é o caminho (nada nelas quebra a imagem anterior). Se for preciso, só com o dono, por migration
nova (nunca editando a aplicada).

## Equipe ligada na T11b (RE-D52) — o que valia no PR 2

No PR 2 a Equipe existia no código, mas ficava desligada: `EQUIPE_LIGADA = false` (`src/modules/plataforma/equipe-textos.ts`),
uma constante do código, não uma variável do Easypanel. Com ela desligada:

- `/painel/configuracoes/equipe` responde 404 (depois de conferir a sessão da nutricionista);
- o cartão "Equipe" não aparece no hub de Configurações;
- toda action da Equipe (convidar, reenviar, permissão, desativar, reativar) recusa **antes** de ler a sessão: um POST direto
  não grava nada (teste `src/app/painel/configuracoes/equipe/actions.test.ts`).

Motivo: no PR 2 os links do Início da recepção para a agenda ainda levariam a "Sem permissão" (as telas de trabalho são do
PR 3). Ninguém é convidado em produção antes da T11b, que liga a constante junto com as telas. O banco do PR 2 já vale
inteiro (negação por padrão, liberações, gatilhos), mesmo sem nenhuma conta `recepcao`.

## Depois do deploy do PR 2 (sem consultar o banco de produção)

Conferências pela tela e pelos logs do serviço (subagente não consulta o banco de produção, nem para ler):

1. Log do `nutri_app`: "Migrations aplicadas e role da aplicação conferido." no boot da imagem nova, sem `lock timeout`.
2. A nutricionista entra, abre o Início, a agenda, um prontuário e o Financeiro como antes (as políticas novas não a pegam).
3. `/painel/configuracoes/equipe` dá 404 e o hub de Configurações não tem o cartão "Equipe".
4. `/termos/sigilo-equipe` abre sem login (cópia pública do termo).
5. O aviso de inatividade da equipe mostra o botão "Continuar na sessão" (RE-D70: o rótulo mudou para toda a equipe).

## O que o PR 3 muda (sem migration, RE-D53)

O PR 3 traz as telas de trabalho da recepção (a Equipe só liga no PR 4, seção abaixo): pacientes e cadastro, agenda, Financeiro
(com a permissão) e Relatórios. **Sem migration**: nada muda no banco (o PR 2 já trouxe tudo); voltar atrás é a imagem anterior, que
continua rodando sobre o mesmo banco (nela a recepção já é recusada). Depois do deploy do PR 3, conferir pela tela e pelos logs
(sem consultar o banco de produção, nem por subagente):

1. A nutricionista abre `/painel/configuracoes/equipe` (o cartão "Equipe" volta ao hub) e convida a recepção de teste.
2. O convite chega, a pessoa cria a senha, aceita o termo de confidencialidade e ativa o 2FA; o primeiro acesso cai no Início dela.
3. A recepção cadastra um paciente (sem convite: o "Acesso ao app" diz "A nutricionista envia o convite do app."), marca, remarca,
   cancela e marca "Faltou"; a nutricionista vê no Histórico de acessos do paciente "(recepção)" como ator.
4. Sem a permissão do Financeiro, `/painel/financeiro` dá "Sem permissão"; com ela, a recepção lança e recebe.
5. Desativar a recepção pela Equipe derruba a sessão dela na próxima ação (`/conta/acesso-desativado`).

## Ligar a Equipe (PR 4, sem migration)

O PR 4 corrige o que as revisões do #100 e da Fase B do Plano 28 mandaram corrigir antes de ligar e, **em commit separado**, troca
`EQUIPE_LIGADA` para `true` (`src/modules/plataforma/equipe-textos.ts`). Voltar atrás = reverter esse commit (ou pôr `false`) e
fazer deploy; a recepção já convidada cai em "Sem permissão" ao tentar entrar, e nada no banco muda.

Antes do merge (merge = deploy, OK do dono, fora das 03h–07h30 BRT, sem snapshot da Hostinger: ver "Deploy" acima):

1. Conferir que o consultório da Debby tem o contrato (DPA) aceito: sem ele a recepção cai em `/painel/contrato-pendente`.
2. O "Perfil e marca" (nome completo e CRN-4) **não é pré-requisito da Equipe**: o convite e as telas da recepção não os usam.
   Eles valem só para liberar e enviar mensagens (CH-D56), que a recepção não acessa. A tela da Equipe não tem aviso sobre isso.
3. Depois do deploy, os cinco passos de "O que o PR 3 muda" acima (convite real, primeiro acesso, Financeiro com e sem permissão,
   desativar), pela tela, sem consultar o banco de produção.

Decisões desta revisão (registradas pela sessão, com a autorização do dono para a opção mais segura e mais simples):

- **Link da sala** (revisão RLS #1): nenhuma trava de escrita (`COLUNAS_SEM_MOTIVO`) lê `link_online`; `moverConsulta` da recepção
  só pergunta se há link e, no mesmo local com o campo vazio, não regrava o link. A sala continua fora da tela dela.
- **Auditoria do Financeiro** (#2): a leitura do financeiro de um paciente pela recepção segue auditada (`auditRead` de `financeiro`,
  RN-516); `AUDIT_READ_DA_RECEPCAO = ['patients', 'financeiro']`. Nenhuma auditoria foi tirada.
- **E-mail "Consulta marcada"** (#3, RE-D37): a recepção que marca ou remarca consulta **online** não gera esse aviso (e-mail e push):
  o e-mail do paciente que ela cadastrou não foi conferido pela nutricionista e o aviso levaria a sala. Presencial segue avisando.
  **Risco fechado (migrations 0163 e 0164):** a consulta marcada pela recepção (ONLINE ou não) ganha `appointments.criado_por_recepcao = true`,
  gravado pelo gatilho `appointments_marcador_criador` a partir do papel da sessão (não pelo código da aplicação). Os lembretes de 24 h e 2 h,
  o "Consulta marcada" (e-mail, push e WhatsApp), a página do link (`abrirLinkConsulta`) e o portal do paciente **não levam a sala** dessa
  consulta (`salaLiberada`, `src/modules/notificacoes/mensagens.ts`); o e-mail diz só o horário. A nutricionista envia o link por conta
  própria. Decisões: (1) **sem backfill**: as consultas anteriores à 0163 ficam sem marcador (não há dado que as identifique com certeza;
  o `audit_log` não distingue quem agendou de forma confiável), então o risco persiste só nelas, e só até elas passarem (consulta futura online
  marcada pela recepção antes do deploy: a nutricionista confere o e-mail do paciente ou remarca); (2) **sem limpeza pela tela**: nem a remarcação
  pela nutricionista nem a conferência do e-mail desmarcam; só um UPDATE da sessão `nutri` põe o marcador a nulo (o gatilho nunca o liga em
  UPDATE); (3) a coluna não vai ao `dados.json` (marca operacional, sem dado do titular) e a anonimização não a toca.
- **Busca da recepção** casa por nome, nome social e e-mail, como a lista de pacientes dela (RN-589): ela já vê o e-mail no cadastro.
  Mantido. Os sinônimos "prontuário", "ficha", "convidar paciente", "cobrança" e "ranking" não achariam nada dela (`telas.ts`).

## Risco aceito: link da sala nos lembretes da consulta online criada pela recepção

Registrado no fechamento do Plano 26 (08/12/2026), com a Equipe ligada desde 07/12/2026 (15h05).

- **O que acontece.** Quando a recepção marca uma consulta **online**, o e-mail "Consulta marcada" não sai (RE-D37), porque o
  e-mail do paciente que ela cadastrou não foi conferido pela nutricionista. Mas os **lembretes de 24 h e de 2 h** da mesma
  consulta levam o link da sala ao e-mail que a recepção digitou. Se o e-mail estiver errado ou for de outra pessoa, essa pessoa
  recebe o link da sala de atendimento.
- **Por que foi aceito.** Fechar isso exige saber quem criou a consulta, e o banco hoje não guarda isso (nenhuma coluna de
  `appointments` diz se a consulta veio da recepção). Sem o marcador, o lembrete não tem como distinguir a consulta criada pela
  recepção das demais. O dono autorizou a opção mais segura e mais simples da revisão do #100.
- **Mitigações em vigor.** A recepção não vê o link da sala (fica fora da tela dela); no mesmo local com o campo vazio, remarcar
  não regrava o link; o e-mail do paciente só a nutricionista corrige e o convite do app só ela envia.
- **Como reduzir o risco hoje, sem código.** A nutricionista confere o e-mail de cada paciente novo cadastrado pela recepção
  antes da primeira consulta online dele. Consultas presenciais não
  têm o problema.
- **Correção (próximo passo, com migration).** Um marcador de quem criou a consulta (coluna nova em `appointments`, *expand*),
  usado pelo lembrete para só levar o link depois que a nutricionista confirmou o e-mail do paciente; ou a conferência do e-mail
  pela nutricionista antes do primeiro envio. Exige migration, revisão do `revisor-rls` e OK do dono. Item P26-B1 do backlog.

## Conferência em produção da recepção (runbook para o dono)

Passo a passo para **você** executar pela tela, depois de qualquer deploy que mexa na recepção, ou a primeira vez agora que a
Equipe está ligada. Nada aqui é executado pelo Claude; não consulte o banco de produção (regra 3 do `CLAUDE.md` do servidor).
Sem snapshot da Hostinger.

**Antes.** (a) O consultório da Debby tem o contrato (DPA) aceito: sem ele a recepção cai em `/painel/contrato-pendente`.
(b) Tenha um e-mail de teste que só você lê (não use o de um paciente nem o de uma conta que já existe: "Este e-mail já tem uma
conta no NutriDebby"). (c) O "Perfil e marca" (nome completo e CRN-4) **não** é pré-requisito: valem só para o carimbo das
mensagens. A Debby os preenche em Configurações > Perfil e marca quando puder.

1. **Conta de teste.** Entre como a nutricionista, abra Configurações > Equipe e clique em "Convidar recepcionista". Informe o
   nome e o e-mail de teste. Deixe "Permitir acesso ao Controle Financeiro" desmarcado. Clique em "Enviar convite": aparece
   "Convite enviado." e a linha fica "Convite enviado (vale até ...)".
2. **Convite real.** No e-mail de teste, abra "Convite para a equipe de ... no NutriDebby" e clique em "Criar minha senha"
   (vale 72 horas; vencido, a nutricionista usa "Reenviar convite").
3. **Primeiro acesso.** Crie a senha, marque "Li e aceito o Termo de confidencialidade da equipe" e continue. O sistema leva
   à Segurança da conta e pede a verificação em duas etapas (obrigatória): instale o autenticador, leia o QR Code, digite o
   código de 6 dígitos e **guarde os códigos de recuperação**. Ao terminar, o Início da recepção abre.
4. **O que a recepção vê.** Confira: menu com Início, Pacientes, Agenda e Relatórios (sem Financeiro); cadastro de um paciente
   de teste sem anamnese, medidas, exames, planos, documentos, notas e observação; e o e-mail só para leitura ("Para corrigir o
   e-mail, peça à nutricionista."). Marque uma consulta **presencial** de teste, remarque e cancele. Em `/painel/financeiro`
   deve aparecer "Sem permissão".
5. **Financeiro opcional.** Na conta da nutricionista, em Equipe, marque "Permitir acesso ao Controle Financeiro" na linha da
   recepção e clique em "Salvar permissão". Na conta de teste, abra a próxima tela: o Financeiro aparece no menu, com
   lançamentos, pagamentos pendentes e relatórios, sem Configurações do Financeiro nem a cobrança da consulta. Desmarque e
   confirme que volta "Sem permissão".
6. **Histórico.** Em Histórico de acessos do paciente de teste, as ações da recepção aparecem com o nome dela e "(recepção)".
7. **Desativação.** Com a sessão da conta de teste aberta em outra janela, na Equipe clique em "Desativar" e confirme. Na
   janela da conta de teste, a próxima ação cai em "Acesso desativado". Opcional: "Reativar" devolve o acesso com a mesma senha.
8. **Limpeza.** Deixe a conta de teste desativada (a contagem de 3 pessoas ativas não a conta) e apague o paciente de teste pelo
   fluxo normal do prontuário, se quiser. Não apague nada pelo banco.
9. **Registre.** Anote a data e o resultado de cada passo aqui, em "Registro das conferências". Se algum passo falhar, não
   improvise: avise a sessão com o passo e o texto que apareceu (sem capturar senha nem códigos).

**Não faça** na conta de teste: consulta **online** com e-mail digitado por você sem conferir (risco aceito acima); cadastrar
paciente real sem o e-mail conferido.

### Registro das conferências

| Data | Quem | Passos 1 a 8 | Observações |
|---|---|---|---|
| (preencher) | | | |

### CS-484 com a Debby

Duas semanas com uma recepcionista real da Debby, que marca, remarca e cancela consultas e cadastra pacientes sem pedir acesso
a nada clínico. Combinar o início com a Debby; ao fim, anotar aqui: data de início e fim, quantas vezes pediu acesso ao que não
vê, e o que a nutricionista achou do aviso de "Sem permissão". **Pendente: ainda não combinado.**

## Pendências desta página

- Telas da Equipe: feitas no PR 3. `EQUIPE_LIGADA = true`: PR 4 (seção acima).
- O que conferir em produção depois do deploy do PR 3 (convite real, primeiro acesso, desativação), sem consultar o banco de
  produção por subagente.
- Versão nova do Termo de confidencialidade da equipe: resolvida no code review do PR 2 (seção abaixo; manual técnico,
  cap. 3, divergência #12).

## Versão nova do termo de confidencialidade

O texto mudou (advogado, norma nova, canal de privacidade): sobe a versão. Não precisa de migration.

1. Em `src/modules/plataforma/textos-versionados.ts`, **congele a versão em vigor**: a data e o rodapé dela viram literais
   e a chave do mapa uma constante própria (como `DPA_VERSAO_1_0` no Plano 20), para não mudar junto com a nova.
2. Acrescente a versão nova em `SIGILO_EQUIPE_TEXTOS`, sem apagar as anteriores (mostram o que cada pessoa leu), e troque
   `SIGILO_EQUIPE_VERSAO` e `SIGILO_EQUIPE_VERSAO_DATA`. `SIGILO_EQUIPE_TERMO` e `SIGILO_EQUIPE_TEXTO` seguem a versão em
   vigor sozinhos.
3. Texto legal novo: revisão do `normas-cfn-lgpd` e OK do dono antes do merge (como a RE-D72 da 1.0).
4. Merge = deploy (OK do dono, fora das 03h–07h30 BRT).

O que acontece depois do deploy, na próxima requisição de cada pessoa da recepção:

- A conta ativa, com o 2FA, vai a `/conta/acesso-desativado` e vê "Aceite o termo para continuar", o termo novo inteiro, a
  caixa "Li e aceito o Termo de confidencialidade da equipe" e o botão "Aceitar e continuar". Aceito, `consents` ganha a
  linha `sigilo-equipe-<versão nova>` (conta, consultório e IP) e ela volta ao painel. As linhas antigas ficam como prova.
- A página aberta antes do deploy recusa o aceite com "O texto mudou enquanto esta página estava aberta…": recarregar.
- A conta desativada continua só com o aviso de desativada.
- A conta ativa **sem o 2FA** (aceitou o convite e saiu antes de configurar a verificação) fica no aviso do termo pendente,
  sem formulário: o aceite pede a pessoa verificada, e a Segurança não abre antes do termo. Hoje não há caminho pela tela
  para ela (o reenvio do convite recusa quem já tem senha); conferir antes de subir a versão se existe conta assim e tratar
  caso a caso com o dono.
- A nutricionista e o paciente não mudam (o termo é só da recepção).

Conferir depois do deploy, sem consultar o banco de produção por subagente: uma conta da recepção (de teste) entra, vê o
formulário, aceita e chega ao Início.

## Fechamento do Plano 26 (T12, 08/12/2026)

Em produção: PR 1 (Relatórios), PR 2 (#84, banco, sessão, convite, termo), PR 3 (#100, telas de trabalho) e PR 4 (#112, Equipe
ligada em 07/12/2026, 15h05). Pendências do fechamento (o que não coube em documentação): `docs/operacao/pendencias-fechamento-21-26.md`.
Pré-condições e avisos para quem opera:

- **DPA aceito é pré-condição da recepção.** Sem o contrato do consultório aceito, a recepção cai em `/painel/contrato-pendente`.
- **Nome completo e CRN-4 da Debby** (Configurações > Perfil e marca) valem só para o carimbo das mensagens; não travam a recepção.
- **Risco aceito** dos lembretes de consulta online: seção acima.
