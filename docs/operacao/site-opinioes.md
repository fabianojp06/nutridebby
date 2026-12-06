# Runbook do dono — Site profissional e opiniões (Plano 28)

Origem: spec [`2026-11-17-nutridebby-28-site-opinioes-painel-design.md`](../superpowers/specs/2026-11-17-nutridebby-28-site-opinioes-painel-design.md)
(§9, RNF-566, RN-580) e plano [`2026-11-17-nutridebby-28-site-opinioes-painel.md`](../superpowers/plans/2026-11-17-nutridebby-28-site-opinioes-painel.md)
(SP-D58, SP-D59, SP-D64). O Plano 28 sai em três PRs; só o PR 2 tem migration. Este runbook nasce na T4 (banco do PR 2),
ganha a conferência em produção na T9b e fecha na T11.

As migrations do PR 2 só **expandem** o banco: duas tabelas novas (`site_profissional` e `opinioes`) e o tipo `site_foto`
acrescentado aos CHECKs de `stored_files`. Nenhuma coluna existente muda, nada é apagado, nenhum dado é reescrito.

---

## PR 2 (site e opiniões) — Volta atrás

**Voltar para a imagem anterior ao PR 2 é seguro.** O banco novo continua servindo a imagem anterior (RNF-566):

- **Página pública.** A imagem anterior não conhece `site_profissional`: `/n/<slug>` volta a ser a página de agendamento
  de hoje, mesmo nos consultórios com o site publicado. Nada some: quando a imagem do PR 2 (ou a correção) voltar, o site
  publicado reaparece como estava.
- **Opiniões.** A imagem anterior não mostra nem grava opiniões; as que já existem ficam no banco, intactas.
- **Exportação do titular.** O `dados.json` gerado pela imagem anterior **não leva as opiniões** (a seção `opinioes` nasce
  na T9a). Pedido de exportação atendido durante a volta atrás sai sem elas; se o titular tiver opinião, gerar de novo
  quando a imagem nova voltar.
- **LGPD.** A anonimização e a exclusão atendida da imagem anterior **não apagam** as opiniões do titular. A rede de
  segurança da T9a (`anonimizarVencidos`, RN-580) apaga, na primeira execução depois da volta da imagem nova, a opinião de
  titular `bloqueado` ou anonimizado que tenha sobrado. Se a volta atrás for demorar mais que um dia, avisar o dono: o
  pedido de exclusão atendido nesse intervalo deixa a opinião do titular no banco até a imagem nova voltar.
- **Foto do site.** As fotos (`site_foto`) ficam em `DATA_DIR` e em `stored_files`, contam na cota como o logo e entram
  no backup como hoje (`nutri-backup.sh` não muda). A imagem anterior não as serve nem as apaga.

Se o PR 2 der problema em produção:

1. Volte para a imagem anterior pelo **Easypanel** (`CLAUDE.md` do servidor, regra 1) — **não** apague tabela nem
   desfaça migration à mão. O migrador não volta migration; a imagem anterior roda sobre o banco novo.
2. Corrija para a frente (um PR de correção sobre o PR 2) e faça o deploy da correção.
3. Antes de mudança arriscada, lembrar do snapshot no hPanel **e** do risco atual: o snapshot congela a VPS e exige
   reboot manual (aviso de 06/11/2026). **Não** tirar snapshot com a produção no ar; o backup restic diário cobre o banco.

## PR 2 — Antes do merge (numeração das migrations)

- A migration gerada (`site_opinioes`) e a custom (`rls_site_opinioes`) têm número **provisório**: o PR 2 entra na fila de
  migrations depois dos PRs que já estão nela (o 22 PR 4, o 26 PR 2 e o #70 no momento da T4). Antes de abrir o PR, seguir
  `docs/operacao/sessoes-paralelas.md` §5 (guardar a custom; rebase; apagar as duas e voltar o journal ao da `main`;
  `pnpm db:generate --name site_opinioes` **sem edição à mão**, SP-D64; recriar a custom colando o SQL guardado; conferir
  `idx`, `prevId`, `pnpm drizzle-kit check` e as referências ao número antigo).
- **Recepção (Plano 26).** Na base da T4 o 26 PR 2 ainda não está na `main`: não existe `app_deny_recepcao` e a custom não
  cita a recepção. Quando o 28 rebasear sobre o 26 PR 2, o `app_enable_tenant_rls` novo já nega a recepção às duas tabelas
  (`recepcao_negada`), sem mudança na custom; nenhuma das duas entra em `RECEPCAO_LIBERADO`. No mesmo rebase, acrescentar
  as entradas de `FUNCOES_COM_PAPEL` (spec §9.6) das funções dos gatilhos `opinioes_regras` e `opinioes_sem_apagar` e das
  três funções de projeção, e rodar `findRecepcaoViolations` e `findPapelEmFuncoesViolations` no Step 4 da T4. Se o 26
  entrar depois do 28, o Step 0 da T5b dele decide essas entradas e o laço da migration dele nega as duas tabelas.
  **Gatilhos e a recepção (T4b).** Sem o papel `recepcao` nesta base, `opinioes_regras` e `opinioes_sem_apagar` foram
  escritos com os papéis que existem e terminam em 42501 para qualquer papel fora da lista — a sessão `recepcao` já cai
  nesse ramo (INSERT, UPDATE e DELETE). No rebase sobre o 26 PR 2: acrescentar em `src/modules/site/banco.test.ts` o
  teste "sessão `recepcao` → 42501 no INSERT, no UPDATE e no DELETE" (o plano o pede com o 26 na `main`) e as
  funções `app_opinioes_regras`, `app_opinioes_sem_apagar`, `app_opinioes_config` e `app_opiniao_apagar_a_pedido` em
  `FUNCOES_COM_PAPEL` com a decisão da spec §9.6 (a de apagar a pedido: "só a sessão `nutri` com usuária; a recepção
  recebe 42501"), mais o teste "sessão `recepcao` chamando `app_opiniao_apagar_a_pedido` → 42501". `app_opinioes_eventos` e `app_site_profissional_sem_apagar_com_foto` não olham o papel.
  **O que entra em `FUNCOES_COM_PAPEL` (conferido na T4c, 24/11/2026).** O critério da guarda do 26 é **citar o papel**, não
  ser `SECURITY DEFINER`: `findPapelEmFuncoesViolations` (`src/db/rls-guard.ts` do worktree do 26) lê toda função do schema
  `public` cujo `prosrc` cita `'nutri'`, `app_current_role` ou `current_setting('app.role'` (e os gatilhos das tabelas de
  `RECEPCAO_LIBERADO` que leem `patients`, que não é o caso de nenhuma tabela do 28). Por isso
  `app_opiniao_apagar_a_pedido` **continua** na lista depois de virar `SECURITY INVOKER` (cita `'nutri'` e
  `current_setting('app.role'`). Entradas, com a decisão do tipo `DecisaoDaRecepcao` do 26:
  - `app_opinioes_regras`, `app_opinioes_sem_apagar` e `app_opiniao_apagar_a_pedido`: `recusa` (molde de
    `app_ia_nutri_revogar`) — "`opinioes` é negada à recepção (`recepcao_negada`); o gatilho e a função a recusam com 42501";
  - `app_opinioes_config`, `app_opinioes_publicadas` e `app_opinioes_resumo`: `recusa` — "devolve vazio ou falso fora de
    `paciente`/`publico`";
  - fora da lista (não citam o papel): `app_opinioes_eventos` e `app_site_profissional_sem_apagar_com_foto`.
  A spec §9.6 escreve "não se aplica" para as três primeiras; no 26, "não se aplica" é a decisão de tabela negada à
  recepção **sem ramo próprio**, e estas têm o ramo que recusa com 42501, como `app_ia_nutri_revogar` (`recusa`). Quem fizer
  o rebase confere a lista do 26 na `main` do momento e fica com a decisão que a guarda dele aceitar.
  **Testes de `recepcao` no rebase:** em `src/db/migrate-owner.test.ts` (`describe('Plano 28: …')`), acrescentar a sessão
  `recepcao` aos laços "fora do papel" de `app_opinioes_config` (`(false, false)`), `app_opinioes_publicadas` (vazio) e
  `app_opinioes_resumo` (`null, null`), com o contexto de volta; em `src/modules/site/banco.test.ts`, os dois testes acima
  (gatilhos e `app_opiniao_apagar_a_pedido` → 42501) e a recepção sem leitura de `site_profissional` e `opinioes`
  (`recepcao_negada`); no Step 4 da T4, `findRecepcaoViolations()` e `findPapelEmFuncoesViolations()` vazios.

## PR 2 — Notas para as tarefas seguintes

- **Funções de projeção (T4c).** `app_opinioes_config()` (T4b; o gatilho `opinioes_regras` a confere no INSERT),
  `app_opinioes_publicadas(p_limite)` e `app_opinioes_resumo()` são as únicas `SECURITY DEFINER` da custom, provadas com o
  dono `NOBYPASSRLS` em `src/db/migrate-owner.test.ts` (`describe('Plano 28: peças SECURITY DEFINER com dono NOBYPASSRLS')`;
  um teste confere que nenhuma outra função da custom é `SECURITY DEFINER`). As três devolvem vazio ou falso com o
  consultório suspenso (SP-D76) e fora do papel delas; o `publico` só vê opinião `publicada`, autorizada, de titular com
  acesso ao portal (SP-D40), sem id, `patient_id`, datas exatas ou moderação; `app_opinioes_publicadas` corta `p_limite` a
  1..20 (nulo = 1); `app_opinioes_resumo()` devolve **sempre uma linha** — `(null, null)` abaixo de 5 notas e em toda
  recusa —, então o módulo (T6) lê `rows[0]` e trata `media` nula como "sem média". `media` vem como `numeric` (o `pg`
  entrega texto: converter no módulo).
- **Titular menor de 18 ou sem data de nascimento (P28-04, item 23; decisão provisória da orquestradora de 24/11/2026,
  até o advogado — E-09; LGPD, art. 14).** As duas projeções do site (`app_opinioes_publicadas` e
  `app_opinioes_resumo`) também exigem, junto dos filtros do titular, `p.data_nascimento IS NOT NULL` e
  `p.data_nascimento <= ((now() AT TIME ZONE t.fuso)::date - interval '18 years')::date` — a conta do gatilho
  `opinioes_regras` no INSERT, no fuso do consultório (trata o 29/02). A opinião não é apagada nem muda de situação: sai do
  site e da média pública na próxima requisição e volta quando a data volta a 18 anos ou mais. A média do painel (RN-582)
  não usa esse filtro; a lista da nutricionista (T8) mostra os selos "Fora do site: paciente com menos de 18 anos" e
  "Fora do site: falta a data de nascimento". Hoje nenhum caminho do app anula a data de quem tem conta (o CHECK
  `patients_nascimento_e_sexo` só aceita nulo em `origem = 'agendamento_publico'` ou anonimizado; o formulário do paciente
  exige a data e 18 anos), nem leva a data a menos de 18 pelo painel; o filtro é a defesa no banco. Testes em
  `src/db/migrate-owner.test.ts` ("item 23"). Se o advogado decidir outra coisa, a mudança é nas duas funções (migration
  nova depois do merge).
- **`app_opiniao_apagar_a_pedido` é `SECURITY INVOKER` (T4c; re-revisão da T4b, M1).** Lê, trava, grava o evento e apaga
  como a sessão da `nutri`, que já tem tudo isso: a RLS dela e o gatilho `opinioes_sem_apagar` valem (com o dono
  superusuário dos testes, a versão `SECURITY DEFINER` furava a RLS e o "nutri de outro consultório → false" não provava
  nada). Mantém `search_path` fixo, `REVOKE ALL … FROM PUBLIC` e `EXECUTE` só para `nutri_app_role`.
- **CHECKs e NOT NULL de `opinioes` no módulo (T7 e T8, M5 da revisão da T4a; R-M1 e R-M2 da revisão da T4b).** Toda
  regra dos CHECKs é conferida em `opinioes.ts` antes de gravar (nota 1 a 5, comentário e resposta até 600, `nome_no_site`
  até 40, formato da versão da autorização), e também os NOT NULL (`nota`, `mostrar_como`, `nome_no_site`; com
  `anonimo` o gatilho grava "Paciente"): o 23514 e o 23502 levariam a linha, com o comentário, ao log do Postgres
  ("Failing row contains"). O gatilho recusa antes com 42501 os nulos do paciente, a situação nula da nutricionista e
  **publicar sem autorização** (o paciente retirou e a `versao` não subiu: a tela da nutricionista, na mesma versão,
  publicaria) — mesmo assim, `publicarOpiniao` confere `autorizou_publicar_em` na linha travada e devolve a mensagem.
  Os tamanhos contam por **code point** (`[...texto].length`, como o `char_length` do banco), não por `String.length`
  (UTF-16: um emoji conta 2).
- **Autorização no módulo (T7, R-M3 e N-M1 da revisão da T4b).** O módulo **nunca manda `autorizou_publicar_em`** (o
  gatilho a define pelo relógio); só a `autorizacao_versao` decide: **versão nula = retirada**, versão nova = autorização,
  a mesma versão = mantém. Com `app_opinioes_config().no_site` falso, o módulo não manda a versão (o gatilho recusaria
  com 42501: a tela não mostrou o texto).
- **Privacidade por padrão (D2, decisão do dono de 24/11/2026; LGPD art. 46, § 2º).** `mostrar_como` nasce `'anonimo'`
  (DEFAULT da coluna) e "Paciente (sem nome)" vem marcado; as iniciais só se o paciente escolher.
- **Apagar a pedido do titular sem acesso ao portal (D1, decisão do dono de 24/11/2026; RN-580, SP-D19; LGPD art. 18,
  VI e § 3º).** O titular arquivado, anonimizado ou sem conta (critério da SP-D40) não entra no app para apagar; a
  nutricionista apaga a pedido dele **só** por `app_opiniao_apagar_a_pedido(id, canal)` (`SECURITY INVOKER`
  desde a T4c, molde `app_ia_nutri_revogar`): canal da lista fechada `whatsapp`, `email`, `telefone`, `presencial`, `outro`
  (nunca texto livre, regra 3); grava o evento `opiniao_apagada_a_pedido` (`'{id}|{canal}'`, a nutricionista como atora, o titular,
  `clock_timestamp()`; no Histórico, "Apagou a opinião a pedido do paciente (…)") e apaga com o marcador local
  `app.opiniao_a_pedido` ligado (o `excluir` do gatilho de auditoria fica ao lado). O DELETE direto da nutricionista,
  sem a função, continua 42501 (salvo o titular `bloqueado`, na exclusão atendida). A tela (T9a) pergunta **"Apagar a
  opinião a pedido do paciente?"** e **"Como o paciente pediu?"**; com o titular ativo e com conta, o botão não aparece.
- **Texto da autorização de publicar a opinião — pendência do advogado (T7; normas, I2 e I3).** O texto mostrado no portal é
  o da versão `opiniao-publicar-1.0`, guardado em `AUTORIZACAO_OPINIAO_TEXTOS` (`src/modules/site/constantes.ts`), no molde
  de `TERMO_PACIENTE_TEXTOS`: a linha de `opinioes` guarda só a versão, e o mapa prova o que cada um leu. A 1.0 é o texto da
  spec §6.2 **sem** a promessa "ninguém vê seus dados de saúde" (o comentário aparece como foi escrito; quem conhece a
  pessoa pode reconhecê-la). **A redação final é do advogado (pacote E-09).** Quando ela chegar: acrescentar a versão nova
  ao mapa (a 1.0 **nunca** sai nem muda de texto), passar `AUTORIZACAO_OPINIAO_VERSAO` a ela e atualizar a §6.2. As
  autorizações já dadas continuam na 1.0: a versão só muda por ato do paciente (normas I-3 da T7) — na alteração, a caixa
  de quem autorizou na 1.0 nasce desmarcada, com a nota "Você autorizou com o texto anterior (…), e essa autorização
  continua valendo…", e o formulário manda `manter` enquanto a caixa está como nasceu (o módulo mantém a versão e o
  gatilho, a data); só marcar diante do texto novo passa à 1.1, e só desmarcar retira. Quem abrir a tela com a versão
  antiga e **marcar** a caixa depois do deploy recebe "O texto da autorização mudou. Leia de novo antes de enviar."
  (SP-D67), a tela traz o texto novo e a caixa volta a como nasceu (com `manter` valendo: o próximo "Salvar alterações"
  não retira sem querer).
  **Procedimento da 1.1 — aviso a quem autorizou na 1.0 (LGPD, art. 8º, § 6º):** se o texto novo mexer na finalidade, na
  forma ou na duração da publicação, no controlador ou no compartilhamento (art. 9º, I, II, III e V), avisar **com
  destaque** os titulares com autorização de pé na 1.0 (as linhas de `opinioes` com `autorizacao_versao =
  'opiniao-publicar-1.0'`; o meio do aviso é decisão do dono com o advogado), dizendo o que mudou e que podem retirar a
  autorização ou apagar a opinião no app; se não mexer nesses pontos, basta a 1.1 para as autorizações novas.
- **Textos provisórios da 1.0 para o advogado (E-09; normas I-1 e M-1 da T7, 24/11/2026).** Dentro da 1.0, que nunca foi
  à produção: o 1º parágrafo passou a "Esta é uma autorização à parte do termo do app: sem ela, sua nota e seu comentário
  não aparecem no site; a nota só pode entrar na média, sem seu nome." (o texto antigo, "sem ela, sua opinião não é usada
  na divulgação do consultório", contradizia a RN-582: a nota entra na média com ou sem autorização); o 4º termina em
  "Retirar a autorização tira a opinião do site, mas a nota continua na média; apagar a opinião tira as duas."; e a
  resposta saiu de "depois que ela ler" para "só se {nome profissional} decidir publicar" (sem presumir o gênero). **Os
  dois textos (o 1º parágrafo e o fim do 4º) são provisórios, para o advogado (pacote E-09).**
- **Retirar e apagar com o termo do app pendente (normas I-2 da T7, opção (a); LGPD, art. 8º, § 5º).** Com um termo novo
  do app ainda não aceito, o portal leva ao termo; a tela do termo mostra o link "Sua opinião" (só com opinião; a falha
  da consulta só esconde o link) para a visão mínima `/p/termo/opiniao` (fora do layout do portal: só a opinião,
  "Retirar autorização de publicar" e "Apagar minha opinião"). `permitirTermoPendente` vale **só** para a tela do termo,
  essas duas ações e essa visão mínima — a guarda `src/app/p/termo-pendente.test.ts` lista os usos em `src/` e quebra com
  qualquer outro. Enviar e alterar continuam exigindo o termo aceito (levam ao termo, sem gravar).
- **Portal (T7).** `situacaoDoPortal` e o convite do mural (`conviteDaOpiniao`, na transação de `muralDoPaciente`) leem só
  a configuração, a elegibilidade e se há opinião, sem `auditRead` (abrir "Hoje" não grava no Histórico); `minhaOpiniao`
  (só `/p/opiniao`) grava o `ler` de `opinioes`. Toda escrita trava o paciente `FOR NO KEY UPDATE` antes da opinião (ordem
  paciente → opinião, a mesma de `atenderPedidoExclusao`; prova com duas conexões em `src/modules/site/opinioes.test.ts`).
  O nome exibido para as iniciais vem só da projeção de `patient_cadastro.nome_social` (Plano 18, D7), na sessão do
  próprio titular com login.
- **Semente do E2E (T4c, SP-D72).** No `e2e-consultorio`, a semente só apaga a linha de `site_profissional` (como
  `worker`, junto da agenda). No consultório `e2e-site` (nutricionista `E2E_SITE`), a linha do site volta ao estado de
  partida a cada execução, sem mexer em `foto_path`; os pacientes de `E2E_SITE_PACIENTES` (formulário, publicada,
  respondida, sem atendimento, 16 anos, sem data de nascimento) e os cinco de `E2E_SITE_MEDIA` (média) são achados pelo
  e-mail; a consulta `realizada` (sessão `nutri`) e a opinião (sessão de cada paciente) só entram se faltarem; a publicação
  e a resposta (sessão `nutri`) voltam ao estado de cada um. A versão da autorização na semente é a literal
  `opiniao-publicar-1.0`: a T7 troca pela constante do módulo.
- **Semente do E2E (T5).** A linha de `site_profissional` com foto não se apaga (gatilho
  `site_profissional_sem_apagar_com_foto`): a semente chama `removerFotoDoSite` antes de apagar a linha do
  `e2e-consultorio` (com um `actorUserId` avulso, sem FK: não depende da nutricionista da execução anterior) e, no
  `e2e-site`, antes de repor a linha (a foto que o E2E da T9b trocar não pode sobrar).
- **Ordem de travas do site (T5; revisão de banco, I1).** **Linha de `site_profissional` → tenant.** A foto trava a
  linha (`for update` no `antesDaReserva`) e depois o tenant (cota, em `salvarArquivo`/`apagarArquivo`); "Publicar
  site" grava a linha primeiro (o upsert a trava) e só então lê o tenant `FOR SHARE` para conferir o CRN e o nome
  profissional (a recusa desfaz o upsert no rollback). Na ordem inversa, "Publicar" e a troca da foto ao mesmo tempo
  davam 40P01 (prova com duas conexões em `src/modules/site/site.test.ts`, "ordem de travas"). Toda função nova que
  trave a linha do site e o tenant segue esta ordem.
- **Foto anterior que sobra (T5; revisão de banco, M1) — backlog.** A foto anterior é apagada depois do commit da
  troca; se essa limpeza falha, a troca continua valendo ("Foto atualizada."), o log leva "foto anterior do site não
  apagada" só com o nome do erro e o consultório, e o arquivo `site_foto` fica sem ponteiro, em `stored_files` e na
  cota. **Backlog:** varredura de `site_foto` órfã (arquivo cujo caminho não está em `site_profissional.foto_path` do
  consultório), no molde de `limparArquivosOrfaosDeDocumentos`.

## PR 2 — Reconciliação com a `main` (04/12/2026)

- **Numeração:** a `main` já estava na `0142`; a gerada ficou `0143_site_opinioes.sql` (o DROP/ADD dos CHECKs de `stored_files`
  partiu dos da `main`: `chat_anexo`, `chat_anexo_original`, `formulario_pdf` e `site_foto` no fim) e a custom
  `0144_rls_site_opinioes.sql` (o SQL guardado, sem edição). `pnpm drizzle-kit check` limpo. Nada reservado: se outro PR com migration
  entrar antes, refazer o §5 de `sessoes-paralelas.md` e `grep -rn "0143\|0144" src test docs CLAUDE.md`.
- **Plano 26 na `main`:** `FUNCOES_COM_PAPEL` ganhou as seis funções (`app_opinioes_regras`, `app_opinioes_sem_apagar`,
  `app_opiniao_apagar_a_pedido`: `recusa`, "a tabela é negada à recepção, o gatilho e a função recusam com 42501";
  `app_opinioes_config`, `app_opinioes_publicadas`, `app_opinioes_resumo`: `recusa`, "vazio ou falso fora de `paciente`/`publico`").
  Em `test/isolamento.test.ts`, `opinioes` entrou em `RECUSA_DA_RECEPCAO_NO_GATILHO` (o BEFORE INSERT do `opinioes_regras` recusa a
  `recepcao` com 42501 e a mensagem dele, antes da RLS) e na semeadura `'dono'` do `PAPEL_DA_FABRICA` (o laço da `main`).
- **T9a feita:** a exclusão atendida e a anonimização apagam a opinião; a rede (`apagarOpinioesDosBloqueadosEAnonimizados`, dentro
  de `anonimizarVencidos`) apaga a de titular bloqueado ou anonimizado; `dados.json` leva a seção `opinioes` (nos dois escopos).
- **Pendente de conferência (T9b):** `e2e/site-opinioes.spec.ts` foi escrito sem rodar (um E2E de cada vez no runner único) e as
  capturas e artigos do manual do usuário (SP-D75) ficam para o fechamento do plano (T11).

## Fechamento do Plano 28 (T11, 06/12/2026)

- **Volta atrás por parte.** PR 1 (Início em registro de cartões e busca) e Fase B (recepção na busca, "Onde atendo", cartões de
  Tarefas e Mensagens, telas e modelos novos na busca): sem migration e sem job; a imagem anterior volta ao Início e ao
  cabeçalho de antes, sem dado órfão. PR 2: seção "Volta atrás" acima (banco só expandido). Resumo no manual técnico, §6.8.1.
- **Retenção das opiniões.** Sem prazo próprio na v1: a opinião vive enquanto o titular tem acesso ao portal; arquivado ou sem
  conta, sai do site e da média pública e a linha fica; é apagada pelo paciente, a pedido dele (`app_opiniao_apagar_a_pedido`), na
  exclusão atendida (na hora), na anonimização e pela rede diária dentro do `retencao-lgpd` (04h BRT). O prazo depois do fim do
  acompanhamento é pergunta ao advogado (E-09, P-S2).
- **Conferência no manual técnico (T11).** `app_opiniao_apagar_a_pedido` é `SECURITY INVOKER` (o manual §5.15 a listava como
  `SECURITY DEFINER`: corrigido); o convite do mural vale 14 dias depois do atendimento; o IP do E2E da busca é `10.9.28.60`.
- **Carga (não medida).** Três cenários novos em `test/carga/cenario.js` e a semente sintética em `test/carga/seed.ts`
  (`docs/operacao/carga.md`, seção "Plano 28"): rodar só com o host livre e OK do dono.
- **Conferência da Debby (CS-560).** Antes de liberar o site: ela publica o site em menos de 15 minutos, sem ajuda, num consultório
  de teste (Perfil com CRN e nome profissional, foto, apresentação, publicar, prévia, ver `/n/<slug>` no celular nos três estilos),
  e confere os textos, os guias "Site profissional" e "Opiniões dos pacientes", os estilos e a tabela de casos das duas listas do
  detector (P-S4). Resultado e tempo registrados aqui; a conferência é refeita se os textos mudarem. **Pendente**: ainda não feita.
- **Pendências externas.** P-S1 (perguntas ao CRN-3, `.claude/agent-memory/normas-cfn-lgpd/pendencias-consulta-crn3.md`), P-S2
  (pacote do advogado E-09: texto da autorização, aviso do site, base legal da opinião não publicada, retenção), P-S3 (conferir o
  DOU em dezembro) e P-S4 (Debby). Antes de ligar para clientes: opiniões e site desligados por padrão (já são).
