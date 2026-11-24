# NutriDebby — Google Agenda, tarefas e notas, formulários para imprimir e DB360 (Plano 29) — Design

| Item | Valor |
|---|---|
| Versão | 0.3 (17/11/2026: revisão do plano aplicada — `revisor-rls` 0 Critical, 3 Important e 11 Minor; crítica de completude 0 Critical, 11 Important e 18 Minor; regras mudadas e decisões TN-D69 (revista) e TN-D71 a TN-D85 na §14.1b; resumo na §17.4 e tabela achado → mudança, com os descartes, no plano) · 0.2 (17/11/2026: painel de revisão aplicado — `revisor-rls` 5 Important e 13 Minor, `normas-cfn-lgpd` 3 Important e 8 Minor, `revisor-interface` 17 Important e 12 Minor; o que entrou, o que entrou em parte e o que foi descartado, com o porquê, está na §17; decisões novas TN-D39 a TN-D58) · 0.1 (17/11/2026: proposta inicial) |
| Data | 2026-11-17 |
| Situação | **Rascunho, com decisões delegadas pelo dono (onda 4).** O dono autorizou seguir as recomendações sem parar para perguntar (`.sessoes/onda4-briefing.md`): cada decisão de produto está na §14 como "TN-Dn — decisão — porquê". Conferida contra a `main` 07756c4 (Planos 01–18 e 20 PR 1) e contra os branches abertos da §13 |
| Itens do backlog | Paridade Dietbox, onda 4: **PD-75** (sincronizar com o Google Agenda), **PD-124** (tarefas e notas da nutricionista), **PD-125** (formulários para imprimir) e **PD-126** (avaliação DB360: decisão registrada, não entra, TN-D32) |
| Quando | **Plano 29**, em paralelo com os Planos 27 (`nutridebby-27`) e 28 (`nutridebby-28`) da onda 4, e depois dos Planos 19, 20 PR 2, 21, 22, 23, 25 e 26, ainda abertos. Regras de convivência em `docs/operacao/sessoes-paralelas.md` |
| Insumos | Briefing da onda 4 (seção do Plano 29); levantamento do código (§1.3); specs dos Planos 18, 21, 23, 25 e 26; pesquisa pública curta sobre o DB360 e sobre os escopos da API do Google Agenda (§16). Referência funcional: o Google Agenda, as tarefas e os formulários do Dietbox. **Copiamos a função, nunca a marca, os textos ou o layout.** As sessões não navegam no Dietbox |
| Documentos de base | [`2026-09-27-nutridebby-mvp-design.md`](2026-09-27-nutridebby-mvp-design.md) (RN-06 fuso, RNF-08 LGPD, RNF-11 log), [`2026-11-16-nutridebby-18-ficha-cadastro-design.md`](2026-11-16-nutridebby-18-ficha-cadastro-design.md) (D3 Observação na cópia, D7 nome de registro, D14 registro de seções, D15 Adicionar), spec do Plano 23 (`nutridebby-23`, `2026-11-17-nutridebby-23-agenda-2-design.md`: C-400, AG-D4, RN-406, RN-414, RN-419, status `solicitada`, `locais_atendimento`), spec do Plano 26 (`nutridebby-26`: RN-505, RN-511, `RECEPCAO_LIBERADO`, `FUNCOES_COM_PAPEL`), spec do Plano 21 (`nutridebby-21`: §9.7 constantes da avaliação física) e o manual técnico, caps. [02](../../manual-tecnico/02-banco-de-dados.md), [05](../../manual-tecnico/05-agenda-portal-conteudo.md) e [06](../../manual-tecnico/06-worker-seguranca-operacao.md) |
| Numeração nova | US-600 a US-614 · RN-600 a RN-639 · RNF-600 a RNF-607 · CS-600 a CS-605 · C-600 a C-611 · R-600 a R-614 · DEP-T1 a DEP-T9 · PM-T1 a PM-T14 · P-T1 a P-T6 · **TN-D1 a TN-D85** (decisões deste documento; TN-D59 a TN-D68 e TN-D70 são do plano e entram aqui no fechamento, T12; fora dele, cite "Plano 29, TN-Dn"). O **bloco 600–639** é do Plano 29 pelo briefing da onda 4 (o 23 vai até 439, o 25 usa 440–479, o 26 usa 480–519, o 27 usa 520–559 e o 28 usa 560–599) |

---

## 1. Visão

Hoje a nutricionista vê a agenda só no NutriDebby (`appointments`, `src/db/schema/agenda.ts:52`), não tem onde anotar o
que precisa fazer (a única anotação é a nota privada **do atendimento**, `consultation_notes`, uma por atendimento,
`staff_only`, `src/db/schema/pacientes.ts:154`) e, quando quer uma ficha em papel (paciente que prefere escrever, visita
sem computador), não tem como imprimir a anamnese ou a folha de medidas em branco.

O Plano 29 entrega, em três PRs (TN-D1):

1. **Tarefas e notas (PD-124).** Item **"Tarefas"** no menu do painel, com duas abas: **Tarefas** (com prazo opcional,
   ligadas ou não a um paciente, concluir e reabrir) e **Notas** (anotações gerais do consultório, **sem** paciente). A
   anotação sobre um paciente continua nas notas privadas do atendimento: nada é duplicado (TN-D18). A ficha ganha a
   seção "Tarefas" no Início.
2. **Formulários para imprimir (PD-125).** Em "Configurações > Formulários para imprimir": **Anamnese** (cada modelo),
   **Avaliação física** (folha fixa) e, quando o Plano 27 estiver na `main`, **Questionário pré-consulta** (cada
   modelo), em PDF **gerado no worker**, com a marca do consultório e **sem nenhum dado de paciente**.
3. **Google Agenda (PD-75).** A nutricionista conecta a conta Google dela; o NutriDebby cria uma agenda própria,
   **"NutriDebby — Consultas"**, e mantém nela os horários das consultas e dos bloqueios, **em mão única**. Por padrão o
   evento diz só "Consulta" (e o local, com o Plano 23): **o nome do paciente não sai** (TN-D5). Ela pode ligar "Mostrar
   o primeiro nome do paciente no Google Agenda", com aviso e confirmação. Exige credenciais OAuth num projeto do Google
   Cloud: **passo do dono** (P-T1); sem elas, a tela diz "Indisponível".
4. **DB360 (PD-126).** Pela informação pública, o DB360 é uma avaliação corporal **estimada por imagens** (fotos do
   corpo analisadas por IA). **Não entra** (TN-D32): o plano só registra a decisão.

O que **não** muda: a agenda e as regras dela (o Google só recebe cópia), o portal do paciente, os textos legais
existentes, o que a recepção do Plano 26 vê (nada deste plano é liberado a ela), a IA.

### 1.1 Critérios de sucesso

| ID | Critério | Como medir |
|---|---|---|
| CS-600 | Com "Mostrar o primeiro nome" **desligado**, **nenhum** dado do paciente (nome, e-mail, telefone, link da sala, observação, situação financeira) sai para o Google; só "Consulta" ou "Pedido de consulta", o horário, o nome do local e o endereço do local presencial | Teste de unidade de `montarEvento` (chaves fechadas, sem nome) + teste de integração da varredura com `fetch` falso, conferindo o corpo de cada chamada |
| CS-601 | Uma consulta marcada, remarcada ou cancelada **por qualquer caminho** (painel, recepção do 26, portal, página pública, link da consulta, resposta do WhatsApp, exclusão LGPD, pedido do 23) aparece, muda ou some no Google em até 3 min (p95), sem tocar nesses caminhos | A varredura lê só o estado de `appointments` e `availability_blocks`, nunca quem gravou (TN-D9). Teste de integração com cenários representativos (painel, portal, pedido do 23, bloqueio, exclusão LGPD) e mais um que grava `appointments` por SQL direto, fora de qualquer módulo, e confere o evento na rodada seguinte: prova que o caminho não importa |
| CS-602 | O refresh token **nunca** aparece em claro no banco, no log, no Sentry, no `audit_log` nem na resposta de uma rota; o access token só existe em memória no worker | Teste do selo (`sealSecret` com a finalidade do tenant); guarda de grep (só `src/modules/google-agenda/token.ts` lê a coluna selada); teste de log da varredura |
| CS-603 | `tarefas`, `notas`, `formularios_impressao`, `google_agenda_conexoes` e `google_agenda_eventos` **nunca** são lidas pelo paciente, pelo público nem pela recepção | `test/isolamento.test.ts` (`FABRICAS`), `findStaffOnlyViolations` e, com o 26 na `main`, `findRecepcaoViolations` |
| CS-604 | O PDF de formulário **não contém** dado de paciente; o renderizador recebe só a marca do consultório e o modelo | Teste das chaves da entrada do renderizador + teste do texto extraído do PDF gerado |
| CS-605 | A Debby usa Tarefas e o Google Agenda por 2 semanas sem voltar ao papel para lembrar o que fazer | Conferência com a Debby, registrada no runbook do fechamento |

### 1.2 Premissas e restrições

| # | Premissa / restrição | Origem |
|---|---|---|
| C-600 | **Sem custo novo.** A API do Google Agenda é gratuita; nada de serviço pago, nem de biblioteca pesada: chamadas por `fetch` (sem o pacote `googleapis`) | Memória "No extra costs"; briefing |
| C-601 | **Credenciais do Google são passo do dono** (projeto no Google Cloud, tela de consentimento, escopos, cliente OAuth, variáveis no Easypanel). Até lá, a integração aparece como "Indisponível" e todo o resto do plano funciona | Briefing; regra 1 do servidor (config pelo Easypanel) |
| C-602 | **Mão única.** O NutriDebby escreve no Google; nunca lê eventos da nutricionista | TN-D2 |
| C-603 | **Não tocar nos caminhos que gravam a agenda** (`consultas.ts`, `agendamento-*.ts`, `cancelamento.ts`, `presenca.ts`, `acoes-link.ts`, `webhook.ts` e os do 23 e do 26): a varredura compara e envia a diferença | TN-D9; arquivos disputados com os Planos 23 e 26 |
| C-604 | **PDF e arquivos pela regra 9.** O formulário é gerado só no worker (`@react-pdf/renderer` fora do grafo do Next, guarda em `exportacao.test.ts`), gravado por `salvarArquivo`, servido por `signFileUrl` | Regra 9 do `CLAUDE.md` |
| C-605 | **Nenhuma coluna nova em `patients`** (`PUBLICO_LIBERADO`; gatilho `paciente_colunas`) nem em `appointments` | Precedentes dos Planos 18, 23 e 26 |
| C-606 | **Migrations sem número reservado**, geradas de novo sobre a `main` antes do PR (`sessoes-paralelas.md` §5). Todo o banco no PR 1: uma gerada e uma custom `rls_tarefas_google_formularios` | TN-D1 |
| C-607 | **Texto legal existente não muda** (termo do paciente 1.0, DPA). O que a integração com o Google pede na política de privacidade vai à orquestradora, um texto legal por vez | C-410 do Plano 23; C-486 do Plano 26 |
| C-608 | **Só a sessão `nutri`** usa as telas deste plano. A recepção do Plano 26 nasce negada nas tabelas novas (`recepcao_negada` vem de `app_enable_tenant_rls`, RN-505 do 26) e as rotas novas ficam fora de `ROTAS_DA_RECEPCAO` | TN-D17, TN-D25, TN-D31 |
| C-609 | **Nada deste plano vai à IA** (tarefas, notas, formulários, eventos) | TN-D34 |
| C-610 | **Datas no fuso do consultório** (`tenants.fuso`, `hojeNoFuso`); `src/modules/agenda/fuso.ts` não muda | MVP RN-06; Global Constraints dos Planos 19, 20 e 23 |
| C-611 | **CSP `form-action 'self'`** (`src/lib/csp.ts:29`): o "Conectar com o Google" é **link** (GET) para a rota que redireciona; um formulário POST com redirecionamento para `accounts.google.com` seria barrado pelo navegador. O link é um `<a href="/api/painel/google-agenda/conectar" className={classeDoBotao()}>` (`src/components/ui/botao.tsx`), **nunca** `Link` nem `BotaoLink` (`next/link`): a navegação pelo cliente e o prefetch quebrariam o redirecionamento externo e poderiam gravar o cookie do estado sem clique (TN-D38). Vale também para "Conectar de novo". As duas rotas são GET e ficam fora da guarda de origem (`src/app/api/mesma-origem-rotas.test.ts` só varre POST/PUT/PATCH/DELETE): o retorno é protegido pelo `state` selado e pelo PKCE (RN-621) | Levantamento; revisão de interface I11 |

### 1.3 Dependências (conferidas no código em 17/11/2026, `main` 07756c4)

| ID | Depende de | O que esta spec usa | Situação e arquivo |
|---|---|---|---|
| DEP-T1 | **Agenda (Plano 05)** | Consultas e bloqueios para o Google | ✅ `appointments` (`agenda.ts:52-97`: `inicio`, `fim`, `modalidade`, `status` ∈ agendada, confirmada, cancelada, realizada, faltou, `updated_at`); `availability_blocks` (`agenda.ts:30-45`: `inicio`, `fim`, `motivo`, **sem** `updated_at`, só insert e delete) |
| DEP-T2 | **Selo de segredos** | Refresh token guardado | ✅ `sealSecret`/`openSecret` (AES-256-GCM, finalidade como AAD, `src/lib/crypto.ts:35-58`), chave `ENCRYPTION_KEY` no app e no worker (`src/env.ts:173,293`) |
| DEP-T3 | **Worker e filas** | Fila `google-agenda`, `google-agenda-desconectar`, `formulario-pdf`, `expirar-formulario-pdf` | ✅ `QUEUES` (`src/jobs/queues.ts`), `boss.schedule` + `work` (`src/worker/index.ts`), `listarTenantsParaVarredura` e `tenantIsActive` (`src/modules/plataforma/tenant-status.ts`). Molde do PDF: `plano-pdf-job.ts` (`pdf_status` pendente/pronto/falhou, `salvarArquivo` com `registrar`, `expirar-plano-pdf`) |
| DEP-T4 | **Arquivos** | `formulario_pdf` | ✅ `stored_files` (`platform.ts:115-147`: CHECK `stored_files_tipo_valido` e `stored_files_dono`), `salvarArquivo`/`apagarArquivo` (`armazenamento.ts:68,217`), `signFileUrl` (`src/lib/signed-url.ts:16`) |
| DEP-T5 | **Modelos de anamnese** | Formulário de anamnese em branco | ✅ `anamnesis_templates` (`pacientes.ts:246-277`: `schema.perguntas` com 7 tipos, `arquivado_em`, "Excluir" = arquivar), `ModeloSchema`/`TIPOS_PERGUNTA` (`anamnese-tipos.ts:6-19`), telas `/painel/anamnese/modelos` |
| DEP-T6 | **Avaliação física** | Folha de medidas em branco | ✅ `CIRCUNFERENCIAS` (`antropometria-constantes.ts:6-13`) e `DOBRAS` (`formulas.ts`). ⬜ Plano 21 (`nutridebby-21`) troca por `GRUPOS_DE_CIRCUNFERENCIA` e amplia `DOBRAS` (spec 21, §9.7): a folha lê as constantes, não uma cópia (TN-D27) |
| DEP-T7 | **Registro de seções da ficha (Plano 18)** | Seção "Tarefas" e "Adicionar > Tarefa" | ✅ `SECOES_DA_FICHA` (`src/modules/ficha/secoes/index.ts`), `GrupoDoAdicionar` com `'outros'` (`ficha/tipos.ts:31`) |
| DEP-T8 | **Locais e pedidos (Plano 23)** | Nome e endereço do local no evento; pedido `solicitada` como provisório | ⬜ só no branch `plano-23-agenda-2` (`nutridebby-c`, em execução): `locais_atendimento` (`staff_only`, com `link_sala`), `appointments.local_id`, status `solicitada`. Sem o 23, o evento leva a modalidade ("Presencial" ou "Online") e o endereço do Perfil |
| DEP-T9 | **Questionário pré-consulta (Plano 27)** | Formulário do questionário em branco | ⬜ spec no `nutridebby-27` (540b395): o questionário **reaproveita `anamnesis_templates`** com a coluna `finalidade` (`anamnese` \| `questionario`, RN-520 do 27) e todas as funções de anamnese passam a filtrar `finalidade = 'anamnese'`. Por isso o tipo `questionario` entra no CHECK de `formularios_impressao` **já no PR 1**, com a mesma FK para `anamnesis_templates`; a Fase B é só código (TN-D27, TN-D49, PM-T9) |

---

## 2. Escopo

### 2.1 Dentro

| ID | Bloco | Conteúdo | PD |
|---|---|---|---|
| TN-01 | **Tarefas** (`/painel/tarefas`) | Criar, editar, concluir, reabrir e excluir; título, detalhes, prazo (data) e paciente opcionais; filtros "Abertas", "Para hoje", "Atrasadas", "Concluídas" e por paciente; contador no menu | PD-124 |
| TN-02 | **Notas** (`/painel/tarefas/notas`) | Notas gerais do consultório, sem paciente; criar, editar, fixar e excluir; aviso para usar as notas privadas do atendimento quando for sobre um paciente | PD-124 |
| TN-03 | **Tarefas na ficha** | Seção "Tarefas" no Início da ficha (abertas do paciente); "Adicionar > Tarefa"; função `tarefasDoInicio` para o cartão do painel inicial do Plano 28 | PD-124 |
| TN-04 | **Formulários para imprimir** (`/painel/configuracoes/formularios`) | Anamnese (cada modelo usável: ativo e, se sugerido pela IA, já aprovado — RN-125, TN-D49), Avaliação física, Questionário pré-consulta (Fase B, com o 27); "Gerar PDF" → "Baixar PDF"; botão "Imprimir em branco" no editor do modelo de anamnese | PD-125 |
| TN-05 | **Google Agenda: conexão** (`/painel/configuracoes/google-agenda`) | Conectar (OAuth), estado, "Enviar agora", "Mostrar o primeiro nome do paciente no Google Agenda" (com confirmação), "Desconectar" | PD-75 |
| TN-06 | **Google Agenda: envio** | Varredura por diferença no worker: consultas e bloqueios da janela vão, mudam ou saem da agenda "NutriDebby — Consultas"; aviso por e-mail e na tela quando o Google recusa | PD-75 |
| TN-07 | **LGPD, manuais e ajuda** | Tarefas do paciente no `dados.json`, guardadas no bloqueio e apagadas na anonimização (TN-D41); seção "compartilhamentos" do `dados.json` quando o nome foi ao Google; guias novos; manual técnico (caps. 02, 03, 05, 06, 07 e 08 e o README, com as divergências spec × código); tabela "Textos de interface" das histórias; propostas do manual do usuário e da Central de Ajuda (`.sessoes/plano29-propostas-manual-usuario-e-ajuda.md`) | — |
| TN-08 | **DB360** | Decisão registrada (TN-D32); nada de código | PD-126 |

### 2.2 Fora

| Item | Por quê |
|---|---|
| **DB360** (avaliação corporal por imagens com IA) | Suboperador novo de IA recebendo fotos do corpo (dado de saúde), custo, método sem validação para a população brasileira; o Plano 21 já tem fotos e comparação sem IA (TN-D32) |
| Ler eventos do Google (ocupado/livre) para bloquear horários no NutriDebby | Pede escopo de leitura de toda a agenda (sensível, verificação do Google) e muda as regras da agenda; backlog (TN-D2) |
| Sincronizar em duas mãos (editar no Google e voltar) | Conflitos com as regras da agenda (EXCLUDE, lembretes, pedidos); o Google recebe cópia (TN-D16) |
| Outlook, iCloud, assinatura ICS | Fora do PD-75; backlog |
| Filtro e legenda "Google Agenda" na agenda do NutriDebby (função do Dietbox que a spec do Plano 23, §2.2, mandou ao Plano 29) | Mostrar os eventos do Google na agenda pede lê-los (escopo amplo, verificação do Google), o que a TN-D2 deixou fora; backlog junto com "ocupado/livre" (TN-D76) |
| Uma agenda Google por nutricionista do consultório | Uma agenda por consultório (C-400 do Plano 23); TN-D4 |
| Link da sala de videoconferência no evento | Credencial da consulta do paciente (RN-406 do 23, AG-D4); TN-D6 |
| Tarefa atribuída à recepção | A recepção do 26 nunca vê dado de saúde, e uma tarefa ligada a paciente pode ter; lista fechada pede decisão própria; backlog (TN-D25) |
| Lembrete de tarefa por push ou e-mail | A nutricionista não tem push (`push_subscriptions` é só de paciente); o contador do menu e o cartão do painel inicial (Plano 28) cumprem; backlog (TN-D21) |
| Nota ligada a paciente | Já existe: notas privadas do atendimento (`consultation_notes`, `staff_only`); não duplicar (briefing; TN-D18) |
| Tarefas recorrentes, subtarefas, etiquetas, prioridade; tarefa atribuída a outra pessoa da equipe; lembrete (o que a função de tarefas do Dietbox possa ter: as sessões não navegam no Dietbox e não há documentação pública conferida) | YAGNI; atribuição e lembrete já decididos na TN-D25 e na TN-D21; backlog |
| Formulário com o nome do paciente já impresso | Viraria arquivo com dono (regra 9, `TIPOS_DO_PACIENTE`), exportação e anonimização; a linha "Nome" em branco basta (TN-D28) |
| Formulário de plano alimentar, recordatório (27) ou metas (27) em branco | Fora do PD-125; o recordatório em branco pode entrar depois, com o mesmo motor (backlog) |
| PDF pela impressão do navegador | O briefing pede PDF gerado no worker (marca, quebra de página e campos de preencher iguais em todo navegador); TN-D26 |
| Formulários pela recepção | Matriz fechada do Plano 26 (RE-D15); backlog com decisão própria (TN-D31) |

---

## 3. Perfis de acesso

| Perfil | Pode | Não pode |
|---|---|---|
| **Nutricionista** (sessão `nutri`) | Tudo deste plano: tarefas (do consultório, com ou sem paciente), notas, formulários, conectar, configurar e desconectar o Google Agenda, "Enviar agora" | Ligar uma tarefa a paciente bloqueado ou anonimizado; ver o refresh token; mandar ao Google o nome completo, contato, link da sala ou dado clínico; ligar o nome sem a confirmação |
| **Recepcionista** (Plano 26, sessão `recepcao`) | Nada deste plano | Ler ou gravar as tabelas novas (`recepcao_negada`); abrir as rotas novas (fora de `ROTAS_DA_RECEPCAO`); ver o item "Tarefas" no menu |
| **Paciente** (com ou sem conta) | Nada novo; recebe as tarefas ligadas a ele na cópia dos dados (`dados.json`, TN-D19) | Ver tarefas, notas, formulários ou a conexão do Google (`staff_only`) |
| **Público** | — | Tudo (`publico_negado`) |
| **Worker** | Gerar o PDF do formulário; varrer e enviar ao Google; marcar a conexão como "reconectar"; desconectar (apagar a agenda no Google e a linha); apagar as tarefas do titular na anonimização e na rede diária (TN-D41) | Criar tarefa ou nota; ligar o nome; levar a conexão de `reconectar` a `ativa` (só a reconexão da nutricionista faz isso) |
| **Admin** | Nada (nenhuma métrica nova) | Consultar as tabelas novas (regra 1) |

---

## 4. Arquitetura

### 4.1 Rotas e navegação

| Tela | Rota | Título (h1) | Nova? |
|---|---|---|---|
| Tarefas | `/painel/tarefas?filtro=abertas\|hoje\|atrasadas\|concluidas&paciente=<id>` (`?ok=criada\|salva\|concluida\|reaberta\|excluida`) | "Tarefas" | Nova |
| Nova tarefa | `/painel/tarefas/nova?paciente=<id>` | "Nova tarefa" | Nova |
| Tarefa | `/painel/tarefas/[id]` (editar, concluir, reabrir, excluir) | "Tarefa" | Nova |
| Notas | `/painel/tarefas/notas` (`?ok=criada\|salva\|excluida\|fixada\|desafixada&erro=fixadas`) | "Notas" | Nova |
| Nova nota, nota | `/painel/tarefas/notas/nova`, `/painel/tarefas/notas/[id]` | "Nova nota", "Nota" | Nova |
| Formulários | `/painel/configuracoes/formularios` | "Formulários para imprimir" | Nova |
| Situação do PDF | `GET /api/painel/formularios/[id]` (JSON `{ status }`, para a tela se atualizar) | — | Nova |
| Baixar PDF | `GET /api/painel/formularios/[id]/pdf` (302 para `signFileUrl`, 5 min; o arquivo baixa como "documento.pdf", nome da rota compartilhada, TN-D78) | — | Nova |
| Google Agenda | `/painel/configuracoes/google-agenda` (`?ok=conectado\|desconectando\|nome-ligado\|nome-desligado\|enviando&erro=recusado\|estado\|conta\|ocupado\|falha`; cada código de erro tem o seu texto em `MSG_GOOGLE.erros`) | "Google Agenda" | Nova |
| Situação da conexão | `GET /api/painel/google-agenda/situacao` (JSON `{ estado, ultimoEnvioEm }`, sem e-mail nem token; para a tela se atualizar em `desconectando` e depois do "Enviar agora") | — | Nova |
| Conectar | `GET /api/painel/google-agenda/conectar` (`<a>`, C-611: grava o cookie do estado e redireciona ao Google) | — | Nova |
| Retorno do Google | `GET /api/painel/google-agenda/retorno?code=…&state=…` (`requireApiNutri`; troca o código, grava a conexão, cria a agenda, enfileira a primeira varredura; redireciona à tela com `?ok=` ou `?erro=`) | — | Nova |
| Hub de configurações | `/painel/configuracoes` (cartões "Formulários para imprimir" e "Google Agenda" no **fim** de `CARTOES`, depois de "Segurança": só acrescentar) | como hoje | Muda (só acrescentar) |
| Modelo de anamnese | `/painel/anamnese/modelos/[modeloId]` (botão "Imprimir em branco", que leva a `/painel/configuracoes/formularios?modelo={id}#modelo-{id}`; **some** no modelo sugerido pela IA ainda não aprovado, RN-125, e no arquivado) | como hoje | Muda |
| Ficha: Início | `/painel/pacientes/[id]` (seção "Tarefas"; "Adicionar > Tarefa") | como hoje | Muda (registro do 18) |

- **Menu do painel** (`navegacao.ts`): item **"Tarefas"** (`/painel/tarefas`) logo **depois de "Agenda"**, com o
  contador `rotuloDoItem('Tarefas', n)`, em que `n` = tarefas abertas com prazo até hoje (atrasadas + para hoje,
  RN-606). `itemAtual` marca "Tarefas" também em `/painel/tarefas/notas`. A recepção (Plano 26) não recebe o item
  (`itensDoMenu` com o papel; TN-D22).
  - **Posição por `href`, nunca por índice (TN-D55).** Hoje `itensDoMenu` faz `ITENS_DO_MENU.slice(0, 4)` para pôr
    "Exames recebidos" depois de "Diários"; com "Tarefas" no índice 3, os exames iriam para antes de "Diários". O
    item novo fica fora de `ITENS_DO_MENU` (`ITEM_TAREFAS`, como `ITEM_EXAMES` e `ITEM_DUVIDAS`), e `itensDoMenu`
    passa a localizar as âncoras por `href`: "Tarefas" logo depois de `/painel/agenda`; "Exames recebidos" logo
    depois de `/painel/diarios`; "Dúvidas" (ou "Mensagens", Plano 25) antes de `/painel/conteudos`. Funciona igual
    com "Financeiro" (Plano 20) e "Relatórios" (Plano 26) no meio da lista. Testes em `navegacao.test.ts`: os de
    "seis itens" e os três de ordem são atualizados (sete itens; Tarefas depois de Agenda; Exames depois de
    Diários com e sem Tarefas; Dúvidas antes de Conteúdos), mais `itemAtual('/painel/tarefas/notas/{id}')`.
  - **O contador** chega como prop nova `tarefas: number` em `layout.tsx` → `CabecalhoPainel` → `MenuPainel` (o
    `Record` de contadores por `href` de hoje só cobre exames e dúvidas). O layout só consulta com o DPA aceito
    (`completo`, como `contarEnviosRecebidos`) **e** na sessão `nutri` (na `recepcao` do Plano 26 a função recusaria e
    quebraria o layout).
  - **Contador fresco (RN-606):** o layout não refaz na navegação pelo cliente; toda Server Action que muda tarefa
    (criar, salvar, concluir, reabrir, excluir) chama `revalidatePath('/painel', 'layout')`. A virada da meia-noite no
    fuso sem nenhuma ação deixa o número velho até a próxima navegação completa: aceito e dito no manual técnico.
- **Abas de Tarefas** (links com `aria-current="page"`, `nav aria-label="Seções de Tarefas"`, como a navegação do
  Financeiro): "Tarefas · Notas". Componente `AbasDeTarefas` usado só nas duas listas (não nas telas de edição).
- **Filtros de Tarefas**: pílulas-link com `aria-current` ("Abertas", "Para hoje", "Atrasadas", "Concluídas"); o filtro
  por paciente chega pela URL (vindo da ficha) e aparece como "Paciente: {nome} · Limpar". Um `?paciente=` que não
  é paciente visível (outro tenant, bloqueado, anonimizado, id inválido) é ignorado: lista sem filtro e sem o texto.
  Em "Abertas", uma linha fixa sob os filtros diz "As atrasadas e as de hoje aparecem primeiro." (o número do menu
  abre essa aba).
- **Paginação** (50 por página): `nav aria-label="Páginas de tarefas"` com "Anterior" e "Próxima" (links, ausentes na
  primeira e na última) e "Página {n} de {total}"; o número da página atual com `aria-current="page"`.

### 4.2 Módulos

Todas as funções com `withTenant(ctx, …)` e `ctx` com `actorUserId` e `ip`. As funções do painel conferem
`ctx.role === 'nutri'` antes de abrir a transação (RN-600).

| Arquivo | Papel |
|---|---|
| `src/modules/tarefas/constantes.ts` (novo, puro) | `MSG_TAREFAS`, `MSG_NOTAS` (§6.2), limites (`TITULO_MAX` 200, `DETALHES_MAX` 2000, `NOTA_TITULO_MAX` 120, `NOTA_TEXTO_MAX` 10000, `POR_PAGINA` 50, `NOTAS_FIXADAS_MAX` 10) |
| `src/modules/tarefas/tarefas.ts` (novo) | `listarTarefas(ctx, { filtro, pacienteId, pagina })`, `contarTarefasDoDia(ctx)` (contador do menu), `tarefasDoInicio(ctx)` e `tarefasDoInicioNaTransacao(tx, fuso, agora)` (Plano 28, RN-585 do 28; TN-D75), `criarTarefa`, `atualizarTarefa`, `concluirTarefa`, `reabrirTarefa`, `excluirTarefa`; `tarefasDoPaciente(tx, patientId)` para a seção da ficha. As escritas leem a linha `FOR UPDATE` com a visibilidade da RN-604 e, se ela não aparece, lançam "não encontrada" (TN-D72) |
| `src/modules/tarefas/notas.ts` (novo) | `listarNotas`, `criarNota`, `atualizarNota`, `fixarNota`, `excluirNota` |
| `src/modules/tarefas/titular.ts` (novo) | `tarefasParaExportacao(tx, patientId)` (seção `tarefas` do `dados.json`); `apagarTarefasDosAnonimizados(db)` (rede diária, contexto `worker`, TN-D41). **Nota da T5a (24/11/2026):** a rede ficou em `src/modules/pacientes/lgpd.ts` (exportada, testada em `lgpd.test.ts`), não aqui: `lgpd.ts` é alcançável pelo portal (`portal/meus-dados.ts`) e a guarda da RN-611 (`tarefas/guardas.test.ts`) recusa o caminho portal → `lgpd.ts` → `tarefas/titular.ts`; `titular.ts` só tem a cópia do titular |
| `src/modules/ficha/secoes/tarefas.ts` (novo) | Seção "Tarefas" do Início (abertas do paciente, rótulo genérico "Tarefa", TN-D43; sem `auditRead` no arquivo da seção, RN-608); **uma linha no fim** de `SECOES_DA_FICHA`; entrada "Tarefa" no grupo `outros` do Adicionar |
| `src/modules/formularios/constantes.ts` (novo, puro) | `MSG_FORMULARIOS`, `TIPOS_DE_FORMULARIO`, `LAYOUT_VERSAO` (número que entra na chave de reaproveitamento, RN-622) |
| `src/modules/formularios/formularios.ts` (novo) | `listarFormularios(ctx)` (modelos usáveis — `listarModelosUsaveis`, sem sugestão da IA não aprovada — × situação do PDF), `pedirFormulario(ctx, { tipo, modeloId })` (reaproveita ou cria o pedido e enfileira, RN-622), `situacaoDoFormulario`, `caminhoDoFormulario` (para o `signFileUrl`) |
| `src/modules/formularios/folha-avaliacao.ts` (novo, puro) | Monta as seções da folha de avaliação física **a partir das constantes** de `antropometria-constantes.ts` e `formulas.ts` (TN-D27) |
| `src/modules/formularios/formulario-pdf.tsx` (novo, só worker) | Renderizador `@react-pdf/renderer`: cabeçalho com a marca, campos em branco por tipo de pergunta (RN-624), rodapé (RN-625) |
| `src/modules/formularios/formulario-pdf-job.ts` (novo, só worker) | `gerarFormularioPdf({ tenantId, formularioId })` (molde `plano-pdf-job.ts`, com a troca do PDF da RN-623), `expirarFormulariosPendentes` e `limparFormulariosOrfaos` |
| `src/modules/google-agenda/constantes.ts` (novo, puro) | `MSG_GOOGLE`, `ESCOPOS` (TN-D3), `JANELA_PASSADO_DIAS` 30, `JANELA_FUTURO_DIAS` 365, `MAX_CHAMADAS_POR_RODADA` 300, `PRAZO_DA_RODADA_MS` 120 000 (TN-D56), `NOME_DA_AGENDA`, `AVISO_NOME_VERSAO` (`'aviso-1'`, TN-D47) |
| `src/modules/google-agenda/oauth.ts` (novo) | URL de autorização com `state` e PKCE (S256), cookie selado do estado (10 min), troca do código, revogação; recebe `fetch` e a base dos endereços por injeção (testes com servidor falso; E2E com `GOOGLE_BASE_TESTE`, TN-D54) |
| `src/modules/google-agenda/token.ts` (novo) | **Único** arquivo que lê ou grava `refresh_token_selado` (`sealSecret`/`openSecret` com a finalidade `google-agenda-refresh:{tenantId}`): `gravarConexaoComToken(tx, dados)` (INSERT da conexão e a reconexão, chamada pela rota de retorno) e `accessToken(db, tenantId, deps)` (lê o selado num `withTenant` curto e só depois renova no Google, **fora** de transação — TN-D85; o access token só em memória). Guarda de grep, CS-602 |
| `src/modules/google-agenda/conexao.ts` (novo) | `lerConexao(ctx)` (projeção **sem** o token, com o nome de quem conectou lido de `user.name` — regra 1, TN-D45), `ligarNome`, `desligarNome`, `pedirEnvio`, `pedirDesconexao`, `situacaoDaConexao` (rota de situação) |
| `src/modules/google-agenda/evento.ts` (novo, puro) | `montarEvento(origem, { comNome })` → corpo do evento por **lista fechada de chaves** (RN-614) e `hashDoEvento`; `idDoEvento(origem)` determinístico (RN-617) |
| `src/modules/google-agenda/api.ts` (novo) | Chamadas à API (calendars.insert/delete, events.insert/patch/delete) com `fetch`, tempo-limite de 15 s, tradução dos erros para códigos (`token_revogado`, `agenda_apagada`, `limite`, `erro_google`) |
| `src/modules/google-agenda/sincronizar.ts` (novo, só worker) | `sincronizarTenant(db, tenantId, agora, deps)` — varredura por diferença (RN-616) — e `sincronizarTodos` (job agendado `google-agenda-varredura`: percorre os tenants com um `withTenant` `worker` por tenant e enfileira `google-agenda` de cada um com conexão `ativa`; TN-D79) |
| `src/modules/google-agenda/desconectar-job.ts` (novo, só worker) | Apaga a agenda no Google, revoga o token e apaga a conexão e os eventos, com o estado conferido sob trava (RN-620) |
| Componentes novos | `src/app/painel/tarefas/abas.tsx` (`AbasDeTarefas`), `src/app/painel/tarefas/paginacao.tsx`, `src/app/painel/configuracoes/formularios/atualizar-formulario.tsx` e `src/app/painel/configuracoes/google-agenda/atualizar-conexao.tsx` (molde `AtualizarEnquanto` de `plano-alimentar/[planId]/atualizar-enquanto.tsx`: 3 s, teto de 60 s, depois o texto de demora numa região `role="status"`), `src/app/painel/configuracoes/google-agenda/nome-form.tsx` (caixa, aviso e confirmação) |
| Mudam | `src/app/painel/navegacao.ts` (+ `ITEM_TAREFAS`; âncoras por `href`, TN-D55) e `navegacao.test.ts`, `src/app/painel/layout.tsx`, `cabecalho.tsx` e `menu-painel.tsx` (prop `tarefas`), `src/app/painel/configuracoes/page.tsx` (`CARTOES` + 2 no fim), `src/app/painel/anamnese/modelos/[modeloId]/page.tsx` (botão), `src/modules/ficha/secoes/index.ts` (1 linha), `src/modules/ficha/tipos.ts` e o componente do Adicionar (`hrefDoPaciente` do Plano 20, só se ainda não estiver na `main`, TN-D74), `src/modules/busca/telas.ts` (com o Plano 28 na `main`: Tarefas, Notas, Formulários para imprimir e Google Agenda, papel `nutri`, TN-D75), `src/modules/plataforma/armazenamento.ts` (`TipoDeArquivo` + `formulario_pdf`), `src/modules/plataforma/audit.ts` (`ENTIDADE_ROTULO`: `tarefas`, `google_agenda`; `acaoDoItem` do `exportar` de `google_agenda`), `src/modules/pacientes/exportacao-job.ts` (seções `tarefas` e `compartilhamentos`), `src/modules/pacientes/lgpd.ts` (DELETE das tarefas em `anonimizarVencidos`; rede `apagarTarefasDosAnonimizados` no job de retenção), `src/modules/agenda/aviso-nutri.ts` (só a docstring de `emailsDaNutri`: aviso do Google, regra 1), `src/email/types.ts` e `templates.tsx` (`google_agenda_reconectar`), `src/env.ts` (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, opcionais e juntas; `GOOGLE_BASE_TESTE`, recusada em produção por `emProducao`), `.env.example` (as três, vazias, no molde das `EVOLUTION_*`), `src/jobs/queues.ts` e `src/worker/index.ts` (filas novas, **linhas no fim**), `src/modules/ajuda/conteudo.ts` e `conteudo.test.ts` (guias novos antes de `configuracoes`; `boas-vindas`, `inicio-paciente`, `modelos` e `configuracoes` + 1; `TSX_FORA` + `src/modules/tarefas`, `src/modules/formularios`, `src/modules/google-agenda`), `src/app/painel/rotas-axe.test.ts` e `e2e/painel-rotas.ts` (8 telas; `IdsDoPainel` + `tarefa` e `nota`), `scripts/e2e-seed.ts` (apaga conexão e eventos do consultório E2E como `worker`), `playwright.config.ts` (servidor falso do Google, `e2e/google-falso.ts`) |

### 4.3 Fluxo do Google Agenda

```
Conectar (link)                      Google                         Retorno
GET /api/painel/google-agenda/conectar ─► consentimento ─► GET /api/painel/google-agenda/retorno
  requireApiNutri                       (escopos TN-D3)      requireApiNutri; state = cookie selado?
  cookie selado {tenant, user,                                troca o código (PKCE) → refresh token
  nonce, verificador, exp 10 min}                             selado; estado ativa/desconectando? → recusa sem
                                                              criar agenda e sem revoke (TN-D69);
                                                              calendars.insert "NutriDebby — Consultas"
                                                              grava google_agenda_conexoes (estado 'ativa';
                                                              reconexão só de 'reconectar'; recusa 'desconectando')
                                                              enfileira google-agenda {tenantId}

Worker: google-agenda-varredura a cada 2 min enfileira google-agenda {tenantId} (o "Enviar agora" também);
prazo de 120 s por rodada
  por tenant ativo com conexão 'ativa':
    origens desejadas = consultas + bloqueios da janela (RN-613) → montarEvento → hash
    origens enviadas  = google_agenda_eventos do tenant (linha de outro calendario_id = ausente: sai da tabela)
    antes de cada insert/patch, transação curta (conexão FOR SHARE, 'ativa', mesmo calendario_id): grava a
    intenção em google_agenda_eventos (conteudo_hash nulo = "pode existir no Google") e, com nome, o exportar
    (TN-D71)
    nova → events.insert (id determinístico; 409 = já existe → patch)
    hash diferente ou nulo → events.patch (404/410 → insert)
    some ou saiu da janela → events.delete (404/410 = já saiu)
    depois de cada chamada, transação curta com a mesma trava e conferência: grava o hash (ou apaga a linha)
    (ordem de travas: conexão → eventos; nenhuma transação aberta durante a chamada HTTP)
  invalid_grant / agenda apagada → UPDATE … WHERE estado = 'ativa' → 'reconectar' + aviso (RN-619)

Desconectar: nutri leva a 'desconectando' → job lê calendario_id e o token (transação curta), chama o Google
  (calendars.delete, revoke) sem transação aberta, e numa transação final trava a conexão FOR UPDATE e apaga
  (DELETE … WHERE estado = 'desconectando' AND calendario_id = <lido>) antes dos eventos
```

---

## 5. Histórias de usuário

### E29 — Tarefas e notas, formulários e Google Agenda

#### US-600 — Criar e acompanhar tarefas · **M** (PD-124)

**Como** nutricionista, **quero** anotar o que preciso fazer, com prazo, **para** não esquecer retornos, ligações e
pendências do consultório.

```gherkin
Cenário: Nova tarefa sem paciente
  Quando abro "Tarefas" e toco em "Nova tarefa"
  E informo "Renovar o alvará" com o prazo 30/11/2026
  E toco em "Salvar tarefa"
  Então volto à lista com "Tarefa criada." (role="status")
  E a tarefa aparece em "Abertas" com "Prazo: 30/11/2026"

Cenário: Avisos no título e nos detalhes
  Quando abro "Nova tarefa"
  Então o campo "O que precisa ser feito" mostra a ajuda "Evite dados de saúde no título: ele aparece nas listas e no menu. Até 200 caracteres."
  E o campo "Detalhes (opcional)" mostra a ajuda "Não escreva dados de saúde aqui. Para anotações clínicas, use o prontuário. Até 2000 caracteres."
  E as duas ajudas estão ligadas aos campos por aria-describedby

Cenário: Tarefa sem título
  Quando toco em "Salvar tarefa" sem título
  Então vejo "Informe o que precisa ser feito." junto do campo, com o foco nele

Cenário: Para hoje e atrasadas
  Dado uma tarefa aberta com prazo de ontem e outra com prazo de hoje
  Então o menu mostra "Tarefas (2)"
  E em "Atrasadas" a de ontem aparece com o selo "Atrasada" (texto, não só cor)
  E em "Para hoje" aparece a de hoje

Cenário: Concluir e reabrir
  Quando toco em "Concluir" numa tarefa (nome acessível "Concluir: Renovar o alvará")
  Então vejo "Tarefa concluída." e ela sai de "Abertas" e vai para "Concluídas" com "Concluída em {data}"
  E o foco está na mensagem (região role="status" com tabIndex=-1), não no título da página
  E o menu já mostra o número novo (revalidatePath do layout)
  Quando toco em "Reabrir" em "Concluídas"
  Então vejo "Tarefa reaberta."

Cenário: Prazo fora do limite
  Quando informo o prazo 01/01/2040
  Então vejo "Informe uma data entre 2021 e 2031." junto do campo (os anos são hoje − 5 e hoje + 5, no fuso)

Cenário: Excluir
  Quando toco em "Excluir tarefa" e confirmo "Excluir esta tarefa? Não dá para desfazer."
  Então vejo "Tarefa excluída."

Cenário: Paciente não vê
  Dado uma tarefa ligada à Carla
  Quando a Carla abre o app ou pede os horários pela página pública
  Então nenhuma rota devolve a tarefa (staff_only)
```

#### US-601 — Tarefa de um paciente · **M** (PD-124)

```gherkin
Cenário: Pela ficha
  Dado a ficha da Carla
  Quando toco em "Adicionar" e escolho "Tarefa"
  Então abro "Nova tarefa" com "Paciente: Carla Souza" já escolhido
  E o campo do paciente mostra a ajuda "O paciente pode receber uma cópia desta tarefa se pedir os dados dele (LGPD)."

Cenário: Seção no Início da ficha
  Dado duas tarefas abertas da Carla
  Então o Início da ficha mostra a seção "Tarefas (2)" com dois itens "Tarefa", cada um com o prazo (ou a data de criação) e a situação ("Atrasada", "Para hoje" ou "Aberta"), a de prazo mais próximo primeiro
  E o título livre da tarefa não aparece na seção (D14 do Plano 18; TN-D43)
  E o link "Ver todos" (nome acessível "Ver todos: Tarefas") leva a "/painel/tarefas?paciente={id}"
  E sem tarefa aberta a seção mostra "Nenhum registro ainda."

Cenário: Abrir a tarefa de um paciente
  Quando abro uma tarefa ligada à Carla
  Então o Histórico de acessos da Carla registra a leitura (entidade "Tarefas"), como qualquer dado do titular aberto (TN-D42)
  E a lista de tarefas, o contador e a seção da ficha não registram leitura

Cenário: Escolher o paciente na tarefa
  Quando escolho o paciente no campo "Paciente (opcional)"
  Então aparecem todos os pacientes ativos e arquivados (sem bloqueados e anonimizados), como em "Nova consulta"

Cenário: Trocar o paciente da tarefa
  Dado uma tarefa da Carla
  Quando troco o paciente para o João (ou tiro o paciente)
  Então o Histórico da Carla registra a alteração (recordAudit com o titular antigo) e o do João, a gravação

Cenário: Titular bloqueado
  Dado a Carla bloqueada pelo pedido de exclusão (US-018)
  Então as tarefas dela somem das listas e do contador, guardadas e sem uso, como o prontuário (TN-D41)
  E a tela da tarefa mostra "Tarefa não encontrada." com o link "Voltar para Tarefas"
  E concluir, reabrir, editar ou excluir a tarefa pela URL é recusado ("Tarefa não encontrada."), no módulo e no banco (TN-D72)

Cenário: Anonimização
  Quando o worker anonimiza a Carla
  Então as tarefas dela são apagadas na mesma transação (contexto worker)
  E a rede diária apaga as tarefas de quem já estava anonimizado (inclusive pela imagem anterior ao Plano 29)
```

#### US-602 — Notas do consultório · **S** (PD-124)

```gherkin
Cenário: Nova nota
  Quando abro "Notas" e toco em "Nova nota"
  Então vejo, no topo do formulário, o aviso "As notas são do consultório e não ficam ligadas a paciente. Para anotar algo sobre um paciente, use as notas privadas do atendimento."
  Quando informo "Fornecedores" e o texto e toco em "Salvar nota"
  Então volto à lista com "Nota criada."
  Quando edito a nota e salvo
  Então vejo "Nota salva."

Cenário: Fixar (na lista)
  Quando toco em "Fixar no topo" no cartão da nota (nome acessível "Fixar no topo: Fornecedores")
  Então vejo "Nota fixada." e a nota aparece primeiro, com o selo "Fixada"
  Quando toco em "Desafixar"
  Então vejo "Nota desafixada."
  E com 10 fixadas, tocar em "Fixar no topo" devolve a lista com o texto visível "Desafixe outra nota antes (máximo de 10)." junto do cartão, ligado ao botão por aria-describedby

Cenário: Excluir
  Quando toco em "Excluir nota" e confirmo "Excluir esta nota? Não dá para desfazer."
  Então vejo "Nota excluída."

Cenário: Lista vazia
  Dado nenhuma nota
  Então vejo "Nenhuma nota ainda." e o botão "Nova nota"
```

#### US-603 — Imprimir a anamnese em branco · **M** (PD-125)

```gherkin
Cenário: Gerar o PDF
  Dado o modelo "Primeira consulta" ativo
  Quando abro "Formulários para imprimir" e toco em "Gerar PDF" na linha "Anamnese — Primeira consulta"
  Então a linha mostra "Gerando o PDF…" (role="status")
  E, em até 30 segundos, "Baixar PDF"
  Quando toco em "Baixar PDF"
  Então recebo o PDF com o logo, o nome do consultório, "Nutricionista: {nome}" e o CRN como está no Perfil (ou "CRN: ________" sem CRN), as linhas "Nome completo:", "Nome social (se houver):", "Data de nascimento:" e "Data: ___/___/______  Horário: ___:___" em branco, "Paciente: ______" no topo de toda página (sem nome profissional no Perfil: "Nutricionista: ________"; provisório — aprovação da Debby), cada pergunta com o espaço de resposta do tipo dela (caixas desenhadas, não "( )" de texto)
  E no fim da última página o bloco "Nutricionista responsável: ______ · CRN (nº e região): ______ · Assinatura e carimbo: ______ · Data: ___/___/______  Horário: ___:___" (provisório — aprovação da Debby)

Cenário: Reaproveitar
  Dado que o PDF do modelo já foi gerado e nem o modelo nem a marca (nome, nome profissional, CRN, logo e cor) mudaram
  Então a linha mostra "Baixar PDF" direto, sem gerar de novo
  E mudar outra coisa do consultório (agenda, cota de IA, link online) não invalida o PDF

Cenário: Modelo alterado
  Quando edito o modelo e volto à tela
  Então a linha mostra "Gerar PDF" de novo (o anterior não vale mais)

Cenário: Pelo editor do modelo
  Quando toco em "Imprimir em branco" no editor do modelo
  Então abro "Formulários para imprimir" com o foco na linha desse modelo
  E num modelo sugerido pela IA ainda não aprovado o botão não aparece

Cenário: Modelo que não pode ser impresso
  Quando abro "Formulários para imprimir?modelo={id}" de um modelo arquivado ou de sugestão da IA não aprovada
  Então vejo "Este modelo não está disponível para impressão (arquivado ou sugestão da IA ainda não aprovada)."

Cenário: Demora
  Dado que o PDF continua "Gerando o PDF…" depois de 60 segundos
  Então a linha passa a "Está demorando mais que o normal. Atualize a página em alguns minutos." com o botão "Atualizar"

Cenário: Falhou
  Dado que o worker não conseguiu gerar
  Então a linha mostra "Não foi possível gerar o PDF." e "Tentar de novo"

Cenário: Sem espaço
  Dado que o armazenamento do consultório está esgotado
  Então a linha mostra "Espaço de armazenamento esgotado. Fale com o suporte." e "Tentar de novo"

Cenário: Sem modelo
  Dado nenhum modelo de anamnese ativo
  Então a seção "Anamnese" mostra "Nenhum modelo de anamnese ativo." e o link "Criar modelo"
```

#### US-604 — Imprimir a folha de avaliação física em branco · **S** (PD-125)

```gherkin
Cenário: Folha fixa
  Quando toco em "Gerar PDF" em "Avaliação física"
  Então recebo a folha com peso, altura, as circunferências, as dobras e "Observações", cada uma com a unidade
  E, com o Plano 21 na main, as circunferências por grupo e com lado (D/E), sem mudar este plano
```

#### US-605 — Imprimir o questionário pré-consulta em branco · **S** (PD-125, Fase B)

```gherkin
Cenário: Com o Plano 27 na main
  Dado o modelo de questionário "Antes da primeira consulta" ativo
  Então a seção "Questionário pré-consulta" lista o modelo com "Gerar PDF", como a anamnese

Cenário: Sem o Plano 27
  Então a seção "Questionário pré-consulta" não aparece
```

#### US-606 — Conectar o Google Agenda · **M** (PD-75)

```gherkin
Cenário: Indisponível
  Dado que o consultório não tem as credenciais do Google configuradas
  Então a tela "Google Agenda" mostra "A integração com o Google Agenda ainda não está disponível. Fale com o suporte."
  E não há botão para conectar

Cenário: Antes de conectar
  Quando abro "Google Agenda"
  Então vejo o texto do que acontece (§6.2, "comoFunciona", "semNome" e "local")
  E o link "Conectar com o Google" (um <a> com o visual de botão, sem prefetch)

Cenário: Conectar
  Quando toco em "Conectar com o Google" e autorizo no Google
  Então volto à tela com "Google Agenda conectado." (role="status", com o foco)
  E vejo "Conectado como {e-mail Google} desde {data}", "Conectado por {nome}" e "Agenda no Google: NutriDebby — Consultas"
  E as consultas da janela aparecem no Google em até 3 minutos

Cenário: Recusa no Google
  Quando toco em "Cancelar" na tela do Google
  Então volto com "A conexão não foi feita. Nada foi enviado ao Google. Toque em Conectar com o Google para tentar de novo."

Cenário: Estado inválido
  Quando o retorno chega sem o cookie do estado, com o estado diferente ou vencido
  Então volto com "A conexão expirou. Tente conectar de novo." e nada é gravado

Cenário: Google fora do ar no retorno
  Quando a troca do código ou a criação da agenda falha
  Então volto com "O Google não respondeu. Tente de novo em alguns minutos." e nada é gravado

Cenário: Desconexão em andamento
  Dado a conexão em "desconectando"
  Quando o retorno de uma nova conexão chega
  Então volto com "O Google Agenda ainda está sendo desconectado. Tente conectar de novo em alguns minutos." e nada é gravado

Cenário: Retorno recusado com o consultório já conectado
  Dado o consultório conectado com a conta Google G
  Quando chega o retorno de outra tentativa (outra aba, outra nutricionista, a mesma conta G ou outra)
  Então volto com "Este consultório já tem um Google Agenda conectado."
  E nenhuma agenda nova fica no Google e a conexão ativa continua enviando (sem revoke, TN-D69)

Cenário: Já conectado por outra nutricionista do consultório
  Dado a conexão feita pela Ana
  Quando a Bia abre a tela
  Então vê "Conectado por Ana" e pode "Desconectar"; "Conectar com o Google" não aparece

Cenário: Reconectar por outra nutricionista
  Dado a conexão feita pela Ana em "Precisa reconectar"
  Quando a Bia abre a tela
  Então vê também "A agenda antiga continua na conta Google de Ana. Apague-a por lá se não for mais usar."
```

#### US-607 — O que vai para o Google · **M** (PD-75)

```gherkin
Cenário: Padrão sem nome
  Dado uma consulta da Carla às 14h no local "Clínica Centro"
  Então o evento no Google tem o título "Consulta · Clínica Centro", das 14h às 15h, com o endereço do local
  E a descrição "Abra no NutriDebby: {APP_URL}/painel/agenda/consultas/{id}"
  E nada do nome, contato ou link da sala

Cenário: Consulta online
  Dado uma consulta online
  Então o título é "Consulta online" (ou "Consulta · {local}" com o Plano 23) e não há link da sala

Cenário: Pedido aguardando (Plano 23)
  Dado um pedido de consulta "solicitada"
  Então o evento tem o título "Pedido de consulta (a confirmar)" e aparece como provisório
  E nunca leva o nome do paciente, nem com "Mostrar o primeiro nome" ligado (TN-D47)

Cenário: Bloqueio
  Dado um bloqueio "Médico" das 9h às 11h
  Então o evento tem o título "Horário bloqueado", sem o motivo

Cenário: Cancelada
  Quando a consulta é cancelada por qualquer caminho
  Então o evento some do Google em até 3 minutos

Cenário: Remarcada
  Quando o paciente remarca pelo portal
  Então o evento antigo some e o novo aparece

Cenário: Fora da janela
  Dado uma consulta de 40 dias atrás
  Então ela não está (ou deixa de estar) no Google

Cenário: Mudança feita no Google
  Quando a nutricionista arrasta o evento no Google
  Então nada muda no NutriDebby
  E, na próxima mudança da consulta no NutriDebby, o evento volta a ser o do NutriDebby
```

#### US-608 — Mostrar o primeiro nome do paciente · **M** (PD-75)

```gherkin
Cenário: Ligar com confirmação
  Dado o nome desligado
  Quando marco "Mostrar o primeiro nome do paciente no Google Agenda"
  Então vejo o aviso (§6.2, "avisoNome", três parágrafos, ligado à caixa por aria-describedby) e a caixa "Entendi e quero mostrar o primeiro nome"
  E "Salvar" só grava com a caixa marcada; sem ela, o erro "Marque a confirmação para mostrar o nome." aparece junto da caixa, com o foco nela
  Então vejo "O primeiro nome vai aparecer nos eventos em até 3 minutos."
  E o título passa a "Consulta · Carla S. · Clínica Centro"
  E o registro guarda a versão do aviso aceito ("enviar_nome:ligado:aviso-1")

Cenário: Salvar com o nome já ligado
  Dado o nome ligado
  Então o aviso fica sempre visível enquanto a opção estiver ligada
  E "Salvar" sem mudança não pede a confirmação de novo nem grava nada

Cenário: Desligar
  Quando desmarco e salvo
  Então vejo "Os nomes saem dos eventos em até 3 minutos." e os títulos voltam a "Consulta · Clínica Centro"

Cenário: Paciente bloqueado ou anonimizado
  Dado a Carla bloqueada
  Então o nome dela não vai mais ao Google (e as consultas futuras canceladas saem)

Cenário: Registro
  Então o Histórico de acessos da Carla mostra "Horário enviado ao Google Agenda (com o primeiro nome)" em cada envio do evento com o nome
```

#### US-609 — Quando o Google recusa · **S** (PD-75)

```gherkin
Cenário: Acesso retirado no Google
  Dado que a nutricionista retirou o acesso do NutriDebby na conta Google
  Então a conexão passa a "Precisa reconectar"
  E a tela mostra "O Google recusou o acesso. Conecte de novo para voltar a enviar os horários." e "Conectar de novo"
  E as nutricionistas recebem o e-mail "Reconecte o Google Agenda" (no máximo um a cada 24 h), com o botão "Abrir as configurações do Google Agenda"

Cenário: Agenda apagada no Google
  Dado que a agenda "NutriDebby — Consultas" foi apagada no Google
  Então a conexão passa a "Precisa reconectar" com "A agenda NutriDebby foi apagada no Google. Conecte de novo para criar outra."

Cenário: Instabilidade
  Dado erros temporários do Google (429, 5xx)
  Então a varredura tenta de novo na próxima rodada, sem aviso
  E, depois de 6 h de falhas seguidas (uma rodada concluída sem falha temporária zera a contagem, TN-D80), a tela mostra "Não conseguimos enviar ao Google desde {data e hora}."
```

#### US-610 — Desconectar · **S** (PD-75)

```gherkin
Cenário: Desconectar
  Quando toco em "Desconectar" e confirmo "Desconectar o Google Agenda? A agenda NutriDebby — Consultas será apagada do seu Google. Se ela ainda aparecer lá depois de alguns minutos, apague-a pelo Google."
  Então vejo "Desconectando… A agenda some do Google em alguns minutos. Se ela continuar lá, apague-a pelo Google." (role="status")
  E a tela consulta a situação a cada 3 s por até 60 s e, quando a conexão some, mostra o estado "não conectado" com "Google Agenda desconectado."
  E o worker apaga a agenda no Google, retira o acesso e apaga a conexão e o registro dos eventos

Cenário: Google fora do ar ao desconectar
  Dado que o Google não responde
  Então a conexão é apagada assim mesmo depois de 3 tentativas
  E o aviso de apagar pelo Google já foi dado na confirmação e no estado "desconectando" (nenhum estado final é guardado: TN-D53)
```

#### US-611 — Enviar agora · **S** (PD-75)

```gherkin
Cenário: Forçar a rodada
  Quando toco em "Enviar agora"
  Então vejo "Enviando os horários ao Google." e uma rodada do tenant entra na fila (uma por vez)
  E a tela consulta a situação a cada 3 s por até 60 s e atualiza "Último envio: {hora}" quando ela termina
  E depois de 60 s sem mudança mostra "O envio está demorando. Atualize a página em alguns minutos."
```

#### US-612 — Cópia dos dados do titular · **S** (LGPD)

```gherkin
Cenário: Tarefas na cópia
  Dado tarefas ligadas à Carla
  Quando a Carla pede a cópia dos dados
  Então o dados.json traz a seção "tarefas" (título, detalhes, prazo, criada em, concluída em)

Cenário: Compartilhamento com o Google
  Dado que algum evento com o nome da Carla foi ao Google
  Então o dados.json traz em "compartilhamentos": destino "Google (agenda da conta Google da nutricionista)" e dados "dia, hora, local, primeiro nome e inicial do sobrenome das consultas"
```

#### US-613 — Recepção sem acesso · **S** (Plano 26)

```gherkin
Cenário: Banco e rotas
  Dado uma recepcionista (Plano 26)
  Então o menu dela não tem "Tarefas"
  E select, insert, update e delete nas tabelas novas são recusados (recepcao_negada)
  E as rotas novas redirecionam para "Sem permissão"
```

#### US-614 — DB360 · **—** (PD-126)

Sem história: decisão registrada na TN-D32.

---

## 6. Regras de negócio

### 6.1 Regras

| ID | Regra |
|---|---|
| RN-600 | **Acesso.** Só a sessão `nutri` lê e grava tarefas, notas, formulários e a conexão do Google; as funções conferem `ctx.role === 'nutri'` antes de abrir a transação. A recepção (Plano 26) é negada no banco e nas rotas; o admin nunca consulta. O layout do painel só chama `contarTarefasDoDia` na sessão `nutri` e com o DPA aceito (na `recepcao`, a função recusaria e quebraria o layout) |
| RN-601 | **Tarefa.** Título de 1 a 200 caracteres (espaços normalizados); detalhes até 2000; prazo opcional (data de calendário, de hoje − 5 anos a hoje + 5 anos, no fuso; erro "Informe uma data entre {ano − 5} e {ano + 5}."); paciente opcional. Os limites aparecem na ajuda dos campos (o `maxLength` corta a digitação, e a ajuda evita o corte sem aviso). `criada_por` = a usuária da sessão (gatilho); a tarefa é do consultório: qualquer nutricionista do consultório vê e muda |
| RN-602 | **Concluir e reabrir.** Concluir grava `concluida_em := clock_timestamp()` e `concluida_por := app_current_user()` **pelo gatilho**, na passagem de nulo a não nulo (o valor que o módulo mandar é ignorado; nas outras passagens o gatilho mantém `OLD.concluida_em`/`OLD.concluida_por`); reabrir anula os dois. Os dois juntos ou nulos (CHECK). Autoria e data pelo banco, como em `fin_lancamentos` |
| RN-603 | **Excluir.** A nutricionista exclui a tarefa (DELETE, auditado pelo gatilho quando há paciente). Sem lixeira. Se o CRN-3 disser que a tarefa ligada a paciente integra o prontuário (P-T6), a exclusão livre é revista |
| RN-604 | **Paciente da tarefa.** Só paciente com `status <> 'bloqueado'` e `anonimizado_em is null` (gatilho `tarefas_regras`, 42501 traduzido para "Escolha um paciente ativo."); o paciente da tarefa pode mudar ou sair. Tarefa de titular bloqueado ou anonimizado fica fora das listas, do contador e da seção da ficha, e a tela dela mostra "Tarefa não encontrada." com o link "Voltar para Tarefas". Quando o `patient_id` muda (de A para B ou de A para nenhum), o módulo grava, na mesma transação, `recordAudit({ acao: 'alterar', entidade: 'tarefas', entidadeId: id, patientId: <o antigo> })`: o `audit_row_change` só grava `NEW.patient_id`, e o Histórico de A ficaria sem nada. **Escritas sob bloqueio** (TN-D72): concluir, reabrir, editar e excluir tarefa de titular bloqueado ou anonimizado são recusados — o módulo lê a linha `FOR UPDATE` com a mesma visibilidade e lança "não encontrada"; no banco, o ramo `nutri` de `tarefas_regras` recusa (42501) o UPDATE e o DELETE quando `OLD.patient_id` é de titular bloqueado ou anonimizado |
| RN-605 | **Filtros.** "Abertas" (padrão): não concluídas, prazo ascendente com as sem prazo no fim (as contadas no menu ficam no topo; a tela diz isso); "Para hoje": prazo = hoje; "Atrasadas": prazo < hoje; "Concluídas": `concluida_em` descendente. Paginação de 50 (§4.1). Hoje = `hojeNoFuso(tenants.fuso)` |
| RN-606 | **Contador do menu** = abertas com prazo ≤ hoje, de titular visível (RN-604) ou sem paciente; um `count` na transação do layout; "Tarefas" sem número quando zero. Toda Server Action que muda tarefa chama `revalidatePath('/painel', 'layout')` (o layout não refaz na navegação pelo cliente); a virada do dia sem ação deixa o número velho até a próxima navegação completa (aceito) |
| RN-607 | **Leitura.** Listas, contador e seção da ficha **não** chamam `auditRead` (registro da rotina, como a agenda, P05 D10, e a lista de pacientes; só título, prazo e situação). **Abrir a tela de uma tarefa com paciente** chama `auditRead(tx, { entidade: 'tarefas', entidadeId: id, patientId })` na mesma transação (TN-D42): o campo "Detalhes" é texto livre e pode ter saúde (R-607). As **escritas** em tarefa com paciente são auditadas pelo gatilho (entidade `tarefas`, "Tarefas") |
| RN-608 | **Seção "Tarefas" da ficha** (registro do 18, contrato de `src/modules/ficha/tipos.ts`): `titulo` "Tarefas" (o componente desenha "Tarefas ({n})", "Nenhum registro ainda." e "Ver todos", com nome acessível "Ver todos: Tarefas", textos de `MSG_FICHA`); `verTodos: (id) => '/painel/tarefas?paciente=' + id`; `resumo()` devolve `total` = abertas do paciente e `ultimos` = até 3 (`Omit<ItemDaSecao, 'noApp'>`), prazo ascendente, **rótulo genérico "Tarefa"** (D14 do 18: a seção só devolve rótulos genéricos; o título livre fica na lista e na tela — TN-D43), `data` = prazo ou criação, `situacao` = "Atrasada" / "Para hoje" / "Aberta", `href` = `/painel/tarefas/{id}`. Sem `leitura` e sem `noApp`. O arquivo da seção não chama `auditRead`. A seção não tem botão próprio de "Nova tarefa": a entrada fica no Adicionar, grupo `outros`, "Tarefa", `{ hrefDoPaciente: (id) => '/painel/tarefas/nova?paciente=' + id }` (extensão de `DestinoDoAdicionar` do Plano 20, TN-D74: na `main` 07756c4 o destino é `{ href }`, sem interpolação, `ficha/tipos.ts:28`) (o diálogo continua "Adicionar ao prontuário", do Plano 18, como a entrada do Financeiro no mesmo grupo) |
| RN-609 | **`tarefasDoInicio(ctx)`** (para o cartão do painel inicial do Plano 28): `{ atrasadas: n, hoje: n, itens: até 5 { id, titulo, prazo, situacao, paciente?: nome } }`, mesma regra de visibilidade, sem `auditRead`. Variante `tarefasDoInicioNaTransacao(tx, fuso, agora)` sobre o `tx` do `lerInicio` do 28 (RN-585 do 28); a versão `(ctx)` abre o `withTenant` e chama a variante (TN-D75) |
| RN-610 | **Nota.** Título de 1 a 120, texto de 1 a 10000; sem paciente (sem coluna); `criada_por` e `atualizada_por` pelo gatilho; até 10 fixadas por consultório (conferido sob a trava consultiva do tenant); ordem: fixadas, depois `updated_at` descendente. "Fixar no topo"/"Desafixar" ficam **só no cartão da lista** (um formulário por cartão; a página da nota tem só "Salvar nota" e "Excluir nota", para fixar não descartar uma edição — TN-D58). Sem auditoria (sem `patient_id`) |
| RN-611 | **Tarefas e notas fora da IA, do portal e do push.** Guarda de importação em `src/modules/ia/**` e `src/modules/portal/**` (não importam `@/modules/tarefas`) |
| RN-612 | **Titular.** O `dados.json` (escopos titular e equipe) leva a seção `tarefas` (título, detalhes, prazo, criada em, concluída em; sem o nome de quem criou). **Pedido de exclusão (bloqueio):** as tarefas ficam guardadas e escondidas (RN-604), sob o mesmo regime do prontuário, até a resposta do CRN-3 (P-T6; Res. CFN 594/2017, art. 4º: "informações clínicas e administrativas relacionadas à assistência nutricional" vão ao prontuário). **Anonimização:** `anonimizarVencidos` apaga as tarefas do titular na mesma transação, no contexto `worker` (`tx.delete(tarefas)`, como `iaTarefas` e `lembretesRotina`; a RLS deixa o `worker` apagar e o ramo `worker` de `tarefas_regras` deixa o DELETE passar; o `audit_row_change` grava o `excluir` com ator nulo). **Rede diária** `apagarTarefasDosAnonimizados` (job de retenção, contexto `worker`; em `src/modules/pacientes/lgpd.ts`, por causa da guarda da RN-611 — nota da T5a na §4): apaga as tarefas de titular com `anonimizado_em` não nulo — cobre o titular anonimizado pela imagem anterior ao Plano 29 e uma falha no meio da anonimização. Sem função `SECURITY DEFINER` (TN-D41) |
| RN-613 | **Janela e origens do Google.** Origens = consultas com `status` ∈ (`agendada`, `confirmada`, `realizada`, `faltou` e, com o 23, `solicitada`) e bloqueios, com `fim` ≥ hoje − 30 dias e `inicio` < hoje + 365 dias (no fuso); cancelada, fora da janela ou apagada = sai do Google. Com o Plano 23 na `main`, a lista vem de `src/modules/agenda/status.ts` (`STATUS_OCUPA` + `realizada` e `faltou`), e `sincronizar.ts` e `evento.ts` entram na tabela fechada da §4.3 da spec 23 (guarda R-400); sem o 23, a lista explícita de hoje. `solicitada` entra por decisão no rebase sobre o 23, nunca por detecção do CHECK em tempo de execução (TN-D73) |
| RN-614 | **Conteúdo do evento** (`montarEvento`, lista fechada de chaves, teste das chaves): `id`, `summary`, `description`, `location`, `start` e `end` (`dateTime` com deslocamento e `timeZone = tenants.fuso`), `status` (`confirmed`; `tentative` no pedido), `transparency` (`opaque`), `extendedProperties.private.nd` (`c:{id}` ou `b:{id}`, sem dado pessoal), `source` não. Títulos: "Consulta", "Consulta online", "Pedido de consulta (a confirmar)", "Horário bloqueado"; com o 23, " · {nome do local}" depois do tipo. `location` = endereço do local presencial (23) ou `tenants.endereco_consultorio` (sem o 23), nunca no online; o nome e o endereço do local vão sempre, então a tela avisa para não usar nome de paciente neles (`MSG_GOOGLE.local`). `description` = "Abra no NutriDebby: {APP_URL}/painel/agenda/consultas/{id}" (consulta) ou vazia (bloqueio). **Nunca**: nome completo, e-mail, telefone, link da sala, `link_online`, observação, motivo de bloqueio ou de cancelamento, valor, situação financeira, selo de primeira consulta, dado clínico |
| RN-615 | **Nome no evento.** Só com `google_agenda_conexoes.enviar_nome` e paciente `status in ('ativo','arquivado')` e `anonimizado_em is null`: "{primeiro nome} {inicial do último sobrenome}." do **nome de registro** (D7 do Plano 18; C-408 do 23), no título depois do tipo ("Consulta · Carla S. · Clínica Centro"). Nunca no bloqueio e **nunca no pedido `solicitada`** ("Pedido de consulta (a confirmar)": quem só pediu horário ainda não é paciente acompanhado; LGPD, art. 6º, III; TN-D47). A confirmação vale só na **transição desligado → ligado** (`confirmar = 'sim'` no formulário, conferido no servidor sob a trava da linha); salvar com o nome já ligado e sem mudança não pede nada nem grava nada (TN-D52). Ligar grava `recordAudit({ acao: 'alterar', entidade: 'google_agenda', entidadeId: 'enviar_nome:ligado:' + AVISO_NOME_VERSAO, patientId: null })` (prova da instrução da controladora, LGPD, art. 39; DPA, cl. 2); desligar grava `'enviar_nome:desligado'`. Reconexão com **outra** conta Google (`google_email` diferente) desliga o nome (`enviar_nome = false`, `recordAudit` `'enviar_nome:desligado:outra-conta'`): a confirmação vale para a conta em que foi dada (TN-D82) |
| RN-616 | **Varredura por diferença** (`sincronizarTenant`). Por tenant ativo com conexão `ativa`: lê a conexão (estado e `calendario_id`), as origens da janela (uma consulta para consultas, com o nome do paciente só quando RN-615 vale, e uma para bloqueios), monta o evento e o hash; lê `google_agenda_eventos` do tenant — a linha com `calendario_id` diferente do da conexão conta como **ausente** e é apagada da tabela (sem chamar o Google: a agenda antiga sumiu ou ficou em outra conta); envia insert, patch ou delete só do que difere, até `MAX_CHAMADAS_POR_RODADA` (300) **e** `PRAZO_DA_RODADA_MS` (120 s, conferido antes de cada chamada; o resto na próxima rodada, mais próximas de hoje primeiro; TN-D56). **Antes** de cada insert ou patch, uma transação curta trava a conexão `FOR SHARE`, confere `estado = 'ativa'` e o mesmo `calendario_id` lido no começo da rodada e grava a **intenção** em `google_agenda_eventos` (`conteudo_hash` nulo = "pode existir no Google", `com_nome` do corpo) e, se o corpo leva nome, o `exportar` da RN-632 (TN-D71). Depois de cada chamada, outra transação curta (nunca uma transação aberta durante a chamada HTTP, nem durante a renovação do token, TN-D85) trava a conexão do mesmo jeito e grava o hash (ou apaga a linha, no delete); se o estado ou a agenda mudaram, a rodada para sem gravar e a linha de intenção fica para a rodada seguinte. Na diferença, a linha com hash nulo conta como diferente (patch; 404/410 → insert) e, sem origem, vira delete: uma queda entre a chamada e a gravação nunca deixa evento órfão no Google. Ordem de travas: conexão → eventos, a mesma da desconexão. Job agendado **`google-agenda-varredura`** a cada 2 min (`*/2 * * * *`, `tz: 'America/Sao_Paulo'`, como os outros jobs do worker), que percorre os tenants e enfileira **`google-agenda`** `{ tenantId }` (um job por tenant, `singletonKey = tenantId`); `expireInSeconds` 300 cobre o prazo de 120 s mais a última chamada de 15 s (TN-D79). **Saúde da conexão** (TN-D80): a falha temporária (RN-619) grava `ultima_falha_em = agora` e `falhando_desde = coalesce(falhando_desde, agora)`; toda rodada que termina sem falha temporária (com ou sem chamadas, inclusive a parada por teto ou prazo) grava `ultimo_envio_em = agora` e `falhando_desde = null`; a tela mostra o aviso quando `falhando_desde ≤ agora − 6 h` |
| RN-617 | **Id determinístico.** `idDoEvento` = `nd` + `c` ou `b` + o uuid da origem sem hífens (base32hex minúsculo, aceito pela API); insert que volta 409 vira patch; patch que volta 404/410 vira insert; delete que volta 404/410 conta como feito. Garante que uma queda do worker entre a chamada e a gravação não duplica evento |
| RN-618 | **Mudança feita no Google** não volta: o NutriDebby não lê eventos. O evento é reescrito inteiro (patch com todas as chaves da RN-614) na próxima mudança da origem; o texto da tela diz isso |
| RN-619 | **Recusas do Google.** `invalid_grant` na renovação do token, 401 depois da renovação ou 404 na agenda → `UPDATE … SET estado = 'reconectar', motivo = … WHERE estado = 'ativa' AND calendario_id = <lido>` (sem linha afetada — a conexão foi desconectada ou reconectada no meio — nada muda e nenhum e-mail sai), com `motivo` (`token_revogado`, `agenda_apagada`), varredura parada. O worker **nunca** leva `reconectar` → `ativa` (só a reconexão da nutricionista); e-mail `google_agenda_reconectar` a cada nutricionista (`emailsDaNutri`), no máximo um a cada 24 h (`aviso_reconectar_em`). 429, 403 `rateLimitExceeded`/`userRateLimitExceeded` e 5xx: a rodada para e tenta na próxima, com `ultima_falha_em` e `falhando_desde` (regra da RN-616; a tela avisa depois de 6 h seguidas de falha, TN-D80). Erro gravado só como código; nunca o corpo da resposta |
| RN-620 | **Desconectar.** A sessão `nutri` muda `estado` para `desconectando` (só a partir de `ativa` ou `reconectar`) e enfileira `google-agenda-desconectar`. O worker (TN-D44): (1) transação curta lê `calendario_id` e o token; (2) sem transação aberta, apaga a agenda (`calendars.delete`) e revoga o token (`oauth2.googleapis.com/revoke`); (3) numa transação, trava a conexão `FOR UPDATE` e faz `DELETE FROM google_agenda_conexoes WHERE estado = 'desconectando' AND calendario_id = <lido>` **antes** de apagar os eventos do tenant (mesma ordem de travas da varredura: conexão → eventos); sem linha apagada, não apaga eventos. Com o Google fora do ar, depois de 3 tentativas faz o passo 3 assim mesmo. O texto "se a agenda continuar lá, apague-a pelo Google" aparece na confirmação e no estado `desconectando` (nenhum estado final é guardado: TN-D53). "Conectar de novo" (só a partir de `reconectar`) troca o token, renova `conectado_em` e reaproveita a agenda se ela ainda existir na conta conectada, senão cria outra (TN-D70); com outra conta Google, desliga o nome (TN-D82) e a tela diz que a agenda antiga, com o que ela tinha, continua na conta anterior; os eventos registrados da agenda antiga saem da tabela na rodada seguinte, pela regra do `calendario_id` diferente (RN-616). Se a mesma conta Google estiver conectada em outro consultório, o `revoke` derruba a conexão de lá também (vai a `reconectar`): a tela diz isso antes de desconectar |
| RN-621 | **Escopos e conexão.** Escopos `openid`, `email` e `https://www.googleapis.com/auth/calendar.app.created` (TN-D3); `access_type=offline`, `prompt=consent`, PKCE S256, `state` = nonce de 32 bytes; o cookie do estado (`__Host-nd-google`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 10 min) leva `{tenantId, userId, nonce, verificador, exp}` selado com a finalidade `google-oauth-estado`. O retorno confere tenant, usuária, nonce e validade, e apaga o cookie. Uma conexão por consultório (`unique(tenant_id)`). No retorno, sob a trava da linha (`FOR UPDATE`, ou o INSERT com `ON CONFLICT (tenant_id) DO NOTHING` quando não há linha): sem conexão → INSERT `ativa`; `reconectar` → reconexão; `ativa` → recusa ("Este consultório já tem um Google Agenda conectado.", `?erro=conta`); `desconectando` → recusa ("O Google Agenda ainda está sendo desconectado. Tente conectar de novo em alguns minutos.", `?erro=ocupado`). Depois da troca do código e **antes** de criar a agenda, o retorno lê o estado da conexão: `ativa` ou `desconectando` → recusa sem criar agenda. Se a corrida acontecer mesmo assim (a gravação devolve `conta` ou `ocupado`), o retorno apaga só a agenda criada naquela requisição. **Nenhum `revoke` no retorno recusado:** o `revoke` do Google retira o acesso inteiro da conta, e a mesma conta pode estar na conexão ativa deste ou de outro consultório (TN-D69, revista). Falha do Google na troca do código ou na criação da agenda → `?erro=falha`, nada gravado. Recusa no Google (`error=access_denied`) → `?erro=recusado` |
| RN-622 | **Pedido de formulário.** Uma linha por (consultório, tipo, modelo). `chave` = sha256 de `LAYOUT_VERSAO`, `modelo.updated_at` (anamnese e questionário) e dos campos da marca que o PDF usa: `nome_exibicao`, `nome_profissional`, `crn`, `logo_path` e `cor_primaria` (TN-D48, TN-D77; **não** `tenants.updated_at`, que muda com cota de IA, avisos, DPA e agenda). "Gerar PDF": se a linha está `pronto` com a mesma chave, só devolve; senão grava `pendente` com a chave nova (`pedido_em` pelo gatilho, `clock_timestamp()`) e enfileira `formulario-pdf` na mesma transação. Pendente há menos de 2 min não enfileira de novo. O modelo é conferido como usável (`buscarModeloUsavel`) na mesma transação: id de modelo arquivado, de sugestão da IA não aprovada ou de outra finalidade é recusado sem gravar linha. `modelo.updated_at` entra na chave como `toISOString()` de um `Date` lido pelo Drizzle, no pedido (app) e no job (worker), nunca o texto do SQL (TN-D77) |
| RN-623 | **Geração** (`gerarFormularioPdf`, molde `plano-pdf-job.ts`, TN-D40): só age com `pendente`; lê o modelo (usável) e a marca; renderiza; `salvarArquivo` com `tipo: 'formulario_pdf'`, sem dono, `permitidos: ['pdf']` e **`substitui: <pdf_path anterior>`** (a cota confere pela diferença); o `registrar`, sob a trava da linha, confere que a chave ainda é a do pedido, guarda o `pdf_path` que leu sob a trava (o anterior verdadeiro) e grava **só** o ponteiro novo (`pdf_path`, `status = 'pronto'`, `gerado_em`). **Depois do commit**, o PDF anterior (o lido sob a trava) sai por `apagarArquivo(ctx, { caminho: anterior }, { naMesmaTransacao: (tx) => nenhuma linha de formularios_impressao aponta para ele })`. Nunca `apagarArquivo` dentro do `registrar`: ele abre o próprio `withTenant` numa segunda conexão, que esperaria a trava da primeira (FK `NO ACTION` e a linha do tenant da cota) enquanto a primeira espera a segunda no JS — um impasse que o PostgreSQL não detecta e que prenderia o job até o `expireInSeconds`. Cota esgotada → `status = 'sem_cota'` (TN-D50); última tentativa com erro → `falhou`. `expirar-formulario-pdf` (a cada 15 min): pendente há mais de 30 min → `falhou`; e `limparFormulariosOrfaos` (RN-627) |
| RN-624 | **Campos em branco por tipo de pergunta**: texto curto → uma linha; texto longo → 4 linhas; número → caixa com a unidade; sim/não → "( ) Sim ( ) Não"; escolha única → "( )" por opção com "Marque uma opção."; múltipla escolha → "[ ]" por opção com "Marque quantas quiser."; data → "____/____/______". Obrigatória → " *" e a legenda "* Resposta obrigatória". Sem quebra de pergunta entre páginas (`wrap={false}` por pergunta) |
| RN-625 | **Cabeçalho, identificação e rodapé do formulário** (TN-D46). Cabeçalho: logo (se houver), `nome_exibicao`, "Nutricionista: {nome_profissional}" (sem o nome profissional, "Nutricionista: ________": nunca o nome do consultório nesse rótulo, Res. CFN 594/2017, art. 8º, I, e 599/2018, art. 21 (provisório — aprovação da Debby)) e, na linha de baixo, o CRN **como está no Perfil** (`{crn}` sozinho, como `plano-pdf.tsx:45`: o campo é texto livre, ex. "CRN-3 12345") ou "CRN: ________" quando não houver; título do formulário; "Nome completo:", "Nome social (se houver):" (Res. CFN 594/2017, art. 4º, § 1º, I (provisório — aprovação da Debby)), "Data de nascimento:" e "Data: ___/___/______  Horário: ___:___" (data e horário do atendimento, art. 5º, I — não a data de geração do PDF, que serve a muitas consultas (provisório — aprovação da Debby)) em branco (Res. CFN 594/2017, art. 4º, § 1º, I). Em toda página, no topo, "Paciente: ______________________" (provisório — aprovação da Debby). Fim da última página: o bloco "Nutricionista responsável: ______ · CRN (nº e região): ______ · Assinatura e carimbo: ______ · Data: ___/___/______  Horário: ___:___" (provisório — aprovação da Debby) (Res. CFN 594/2017, art. 8º, I; Res. CFN 599/2018, art. 21). Rodapé de toda página: "Depois de preenchido, este formulário faz parte do prontuário e é sigiloso. · Página {n} de {total}". Nenhum dado de paciente (CS-604) |
| RN-626 | **Formulário servido** só por `GET /api/painel/formularios/[id]/pdf` (`requireApiNutri`, a linha do tenant e `pronto`) → 302 para `signFileUrl(pdf_path)` (5 min). O arquivo baixa como "documento.pdf", o nome que `/api/arquivos` dá a todo PDF (`src/app/api/arquivos/route.ts:44`, testado em `route.test.ts:53`); um nome por formulário pediria mudar `signFileUrl` e a rota compartilhada (regra 9) e fica no backlog (TN-D78). Sem auditoria (sem paciente) |
| RN-627 | **Modelos que entram** (TN-D49): `listarFormularios` usa `listarModelosUsaveis` (ativo e, se sugerido pela IA, já aprovado — RN-125: imprimir uma sugestão não aprovada é usá-la); com o Plano 27, filtra `finalidade` (`anamnese` na seção Anamnese, `questionario` na seção do questionário). O editor esconde "Imprimir em branco" quando `sugestaoIa` é verdadeiro ou o modelo está arquivado; `?modelo={id}` de um modelo fora da lista mostra "Este modelo não está disponível para impressão (arquivado ou sugestão da IA ainda não aprovada)." (nunca uma âncora para linha inexistente). **Modelo arquivado** some da lista; a linha e o PDF ficam até a limpeza: `limparFormulariosOrfaos` (no job `expirar-formulario-pdf`) apaga a linha de modelo arquivado há mais de 30 dias — primeiro apaga a linha (o ponteiro sai com ela; anular `pdf_path` numa linha `pronto` violaria `formularios_impressao_pdf`) e depois `apagarArquivo` do PDF com o `naMesmaTransacao` que confere que ninguém aponta para ele — e, como rede, todo `formulario_pdf` do tenant que nenhuma linha referencia há mais de 1 hora (sobra de uma troca interrompida, RN-623) |
| RN-628 | **Folha de avaliação física** a partir das constantes (`folha-avaliacao.ts`): "Dados" (peso em kg, altura em cm), "Circunferências (cm)" (a lista de `antropometria-constantes.ts`; com o 21, os grupos e os lados de `GRUPOS_DE_CIRCUNFERENCIA`, sem as legadas), com o 21 também "Diâmetros (cm)" (punho e fêmur) e "Altura do joelho (cm)" (a bioimpedância fica fora: é leitura do aparelho, TN-D83), "Dobras cutâneas (mm)" (`DOBRAS`, do arquivo em que a `main` do momento a exporta — `formulas.ts` hoje, `formulas-composicao.ts` com o 21 —, três colunas "1ª", "2ª", "3ª" para as medidas repetidas) e "Observações" (6 linhas). A identificação do topo traz "Data: ___/___/______  Horário: ___:___" do atendimento (Res. CFN 594/2017, art. 5º, I (provisório — aprovação da Debby)). Teste: toda constante entra na folha |
| RN-629 | **Sem credenciais** (`GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` ausentes; as duas juntas ou nenhuma, conferido em `env.ts` como as do WhatsApp): a tela mostra "Indisponível", as rotas de conectar e retorno respondem 404 e o job não roda: o worker faz `boss.unschedule('google-agenda-varredura')` ao subir sem as duas variáveis (um `schedule` gravado antes continua no pg-boss), e os handlers de `google-agenda-varredura` e `google-agenda` conferem as credenciais e saem sem chamar o Google (TN-D79). Conexão que existia continua guardada, sem envio. **`GOOGLE_BASE_TESTE`** (opcional, só app e worker do E2E e dos testes): troca a base de `accounts.google.com`, `oauth2.googleapis.com` e `www.googleapis.com` pelo servidor falso; recusada em produção por `emProducao` (`src/env.ts:145`), como `SESSAO_TESTE_MS` (TN-D54) |
| RN-630 | **Tenant suspenso** (`tenantIsActive` falso): a varredura pula o tenant; a desconexão roda assim mesmo |
| RN-631 | **Exportação do titular: compartilhamentos.** Se `google_agenda_eventos` tem `com_nome = true` para alguma consulta do titular (ou o `audit_log` tem `exportar` de `google_agenda` dele), o `dados.json` ganha `compartilhamentos: [{ destino: 'Google (agenda da conta Google da nutricionista)', dados: 'dia, hora, local, primeiro nome e inicial do sobrenome das consultas' }]` (LGPD, art. 18, VII: nomeia a empresa e descreve tudo o que foi) |
| RN-632 | **Registro do envio com nome.** Cada insert ou patch de evento **com nome** grava, na transação de intenção, **antes** da chamada (TN-D71: "pode ter saído" — uma queda ou a conexão mudando depois do envio não apagam o registro de uma transferência que aconteceu), `recordAudit({ acao: 'exportar', entidade: 'google_agenda', entidadeId: appointmentId, patientId })` com ator nulo (worker); o Histórico de acessos mostra "Horário enviado ao Google Agenda (com o primeiro nome)". Sem nome, nenhum registro por evento (não há dado pessoal) |
| RN-633 | **Logs.** Nada de título, nome, e-mail Google, token, código de autorização, corpo de evento ou corpo de resposta do Google em log, Sentry ou mensagem de erro (regra 3); o log da varredura leva só `tenantId`, contagens (inseridos, alterados, apagados, falhas) e códigos de erro |
| RN-634 | **E-mail Google** da conexão (`google_email`, do `id_token`) aparece só na tela da conexão, para a nutricionista saber qual conta; é dado da nutricionista, apagado na desconexão |
| RN-635 | **Paciente arquivado**: as consultas dele continuam no Google (são consultas); o nome segue a RN-615 |
| RN-636 | **Exclusão LGPD.** `cancelarFuturasPelaExclusao` cancela as futuras do titular bloqueado → saem do Google na rodada seguinte; o nome das passadas some na mesma rodada (RN-615 recusa bloqueado). Nada a mudar no fluxo de exclusão |
| RN-637 | **Formulários e Google fora da IA** (guarda de importação de `@/modules/formularios` e `@/modules/google-agenda` em `src/modules/ia/**`) |
| RN-638 | **Guarda do token** (teste de fonte): a coluna `refresh_token_selado` só aparece em `src/modules/google-agenda/token.ts` e no schema; `lerConexao` devolve uma projeção sem ela (teste das chaves) |
| RN-639 | **Guarda de grafo**: `formulario-pdf.tsx`, `formulario-pdf-job.ts`, `sincronizar.ts` e `desconectar-job.ts` só são importados por `src/worker/**` (molde do teste de `exportacao.test.ts`) |

### 6.2 Textos de interface

Textos próprios, não do Dietbox. Constantes nos módulos (`MSG_TAREFAS`, `MSG_NOTAS`, `MSG_FORMULARIOS`, `MSG_GOOGLE`);
entram na tabela "Textos de interface" das histórias no fechamento.

| Chave | Texto |
|---|---|
| `MSG_TAREFAS.titulo` | "Tarefas" |
| `MSG_TAREFAS.nova` | "Nova tarefa" |
| `MSG_TAREFAS.campoTitulo` | "O que precisa ser feito" |
| `MSG_TAREFAS.ajudaTitulo` | "Evite dados de saúde no título: ele aparece nas listas e no menu. Até 200 caracteres." |
| `MSG_TAREFAS.campoDetalhes` | "Detalhes (opcional)" |
| `MSG_TAREFAS.ajudaDetalhes` | "Não escreva dados de saúde aqui. Para anotações clínicas, use o prontuário. Até 2000 caracteres." |
| `MSG_TAREFAS.campoPrazo` | "Prazo (opcional)" |
| `MSG_TAREFAS.campoPaciente` | "Paciente (opcional)" |
| `MSG_TAREFAS.ajudaPaciente` | "O paciente pode receber uma cópia desta tarefa se pedir os dados dele (LGPD)." |
| `MSG_TAREFAS.salvar` | "Salvar tarefa" |
| `MSG_TAREFAS.semTitulo` | "Informe o que precisa ser feito." |
| `MSG_TAREFAS.tituloLongo` | "Use no máximo 200 caracteres." |
| `MSG_TAREFAS.detalhesLongos` | "Use no máximo 2000 caracteres nos detalhes." |
| `MSG_TAREFAS.prazoInvalido` | "Informe uma data entre {ano − 5} e {ano + 5}." (anos de hoje, no fuso) |
| `MSG_TAREFAS.pacienteInvalido` | "Escolha um paciente ativo." |
| `MSG_TAREFAS.filtros` | "Abertas" · "Para hoje" · "Atrasadas" · "Concluídas" |
| `MSG_TAREFAS.selos` | "Atrasada" · "Para hoje" · "Aberta" · "Concluída em {dd/mm/aaaa}" |
| `MSG_TAREFAS.prazo` | "Prazo: {dd/mm/aaaa}" · "Sem prazo" |
| `MSG_TAREFAS.filtroPaciente` | "Paciente: {nome} · Limpar" |
| `MSG_TAREFAS.ordemAbertas` | "As atrasadas e as de hoje aparecem primeiro." |
| `MSG_TAREFAS.acoes` | "Concluir" · "Reabrir" · "Editar" · "Excluir tarefa"; nome acessível de cada botão repetido na lista: "{ação}: {título}" (ex. "Concluir: Renovar o alvará"), começando pelo texto visível |
| `MSG_TAREFAS.confirmarExcluir` | "Excluir esta tarefa? Não dá para desfazer." |
| `MSG_TAREFAS.ok` | "Tarefa criada." · "Tarefa salva." · "Tarefa concluída." · "Tarefa reaberta." · "Tarefa excluída." |
| `MSG_TAREFAS.vazias` | Abertas: "Nenhuma tarefa aberta." · Para hoje: "Nada para hoje." · Atrasadas: "Nenhuma tarefa atrasada." · Concluídas: "Nenhuma tarefa concluída." |
| `MSG_TAREFAS.naoEncontrada` | "Tarefa não encontrada." · link "Voltar para Tarefas" |
| `MSG_TAREFAS.paginacao` | "Anterior" · "Próxima" · "Página {n} de {total}" · `aria-label` "Páginas de tarefas" |
| `MSG_TAREFAS.rotuloSecao` | "Tarefa" (rótulo genérico dos itens da seção da ficha; o resto da seção usa `MSG_FICHA`, TN-D43) |
| `MSG_TAREFAS.adicionar` | "Tarefa" |
| `MSG_TAREFAS.criadaEm` | "Criada em {dd/mm/aaaa}" (tela da tarefa) |
| `MSG_TAREFAS.abas` | "Tarefas" · "Notas"; `aria-label` "Seções de Tarefas" |
| `MSG_TAREFAS.erroGeral` | "Não foi possível salvar a tarefa. Tente de novo." |
| `MSG_NOTAS.titulo` | "Notas" |
| `MSG_NOTAS.aviso` | "As notas são do consultório e não ficam ligadas a paciente. Para anotar algo sobre um paciente, use as notas privadas do atendimento." (no topo da lista **e** do formulário da nota; caixa neutra, TN-D57) |
| `MSG_NOTAS.campos` | "Título" (ajuda "Até 120 caracteres.") · "Texto" (ajuda "Até 10000 caracteres.") |
| `MSG_NOTAS.salvar` | "Salvar nota" |
| `MSG_NOTAS.erros` | "Informe o título." · "Escreva o texto da nota." · "Use no máximo 120 caracteres no título." · "Use no máximo 10000 caracteres." |
| `MSG_NOTAS.fixar` | "Fixar no topo" · "Desafixar" · selo "Fixada" · "Desafixe outra nota antes (máximo de 10)." (texto visível junto do cartão, `aria-describedby` do botão); nome acessível "{ação}: {título da nota}" |
| `MSG_NOTAS.confirmarExcluir` | "Excluir esta nota? Não dá para desfazer." |
| `MSG_NOTAS.ok` | "Nota criada." · "Nota salva." · "Nota excluída." · "Nota fixada." · "Nota desafixada." |
| `MSG_NOTAS.vazia` | "Nenhuma nota ainda." |
| `MSG_NOTAS.atualizada` | "Atualizada em {dd/mm/aaaa} às {HH:mm}" |
| `MSG_NOTAS.nova` | "Nova nota" (botão e h1) · h1 da nota: "Nota" |
| `MSG_NOTAS.erroGeral` | "Não foi possível salvar a nota. Tente de novo." |
| `MSG_FORMULARIOS.titulo` | "Formulários para imprimir" |
| `MSG_FORMULARIOS.intro` | "Fichas em branco com a sua marca, para preencher à mão na consulta. Elas não levam nenhum dado de paciente." (provisório — aprovação da Debby) |
| `MSG_FORMULARIOS.secoes` | "Anamnese" · "Avaliação física" · "Questionário pré-consulta" |
| `MSG_FORMULARIOS.linha` | "Anamnese — {nome do modelo}" · "Folha de avaliação física" · "Questionário — {nome do modelo}" |
| `MSG_FORMULARIOS.acoes` | "Gerar PDF" · "Baixar PDF" · "Tentar de novo" · "Atualizar" · "Imprimir em branco"; nome acessível "{ação}: {linha}" (ex. "Gerar PDF: Anamnese — Primeira consulta") |
| `MSG_FORMULARIOS.estados` | "Gerando o PDF…" · "PDF pronto." · "Não foi possível gerar o PDF." · demora (depois de 60 s): "Está demorando mais que o normal. Atualize a página em alguns minutos." · sem JS: "Gerando o PDF… Atualize a página em alguns segundos." |
| `MSG_FORMULARIOS.semModelo` | "Nenhum modelo de anamnese ativo." · "Criar modelo" |
| `MSG_FORMULARIOS.indisponivel` | "Este modelo não está disponível para impressão (arquivado ou sugestão da IA ainda não aprovada)." |
| `MSG_FORMULARIOS.cota` | "Espaço de armazenamento esgotado. Fale com o suporte." (o `MSG_COTA_ESGOTADA` existente; status `sem_cota`, TN-D50) |
| `MSG_FORMULARIOS.cabecalho` | "Nutricionista: {nome profissional}", ou "Nutricionista: ________" sem o nome profissional (nunca o nome do consultório nesse rótulo) (provisório — aprovação da Debby) · `{crn}` como está no Perfil, ou "CRN: ________" · em toda página, no topo: "Paciente: ______________________" (provisório — aprovação da Debby) |
| `MSG_FORMULARIOS.pdfNome` | "Nome completo:" · "Nome social (se houver):" (provisório — aprovação da Debby) · "Data de nascimento:" · "Data: ___/___/______  Horário: ___:___" (provisório — aprovação da Debby) · "* Resposta obrigatória" · "Marque uma opção." · "Marque quantas quiser." · "Observações" |
| `MSG_FORMULARIOS.assinatura` | "Nutricionista responsável: ______ · CRN (nº e região): ______ · Assinatura e carimbo: ______ · Data: ___/___/______  Horário: ___:___" (provisório — aprovação da Debby) |
| `MSG_FORMULARIOS.rodape` | "Depois de preenchido, este formulário faz parte do prontuário e é sigiloso. · Página {n} de {total}" |
| `MSG_GOOGLE.titulo` | "Google Agenda" |
| `MSG_GOOGLE.indisponivel` | "A integração com o Google Agenda ainda não está disponível. Fale com o suporte." |
| `MSG_GOOGLE.comoFunciona` | "Ao conectar, o NutriDebby cria na sua conta Google uma agenda chamada \"NutriDebby — Consultas\" e mantém nela os horários das consultas e dos bloqueios, dos últimos 30 dias até um ano à frente. O NutriDebby não vê os outros eventos do seu Google. Mudanças feitas no Google não voltam para o NutriDebby: para marcar, remarcar ou cancelar, use o NutriDebby." |
| `MSG_GOOGLE.semNome` | "Por padrão, os eventos não levam o nome do paciente: aparecem como \"Consulta\", com o horário e o local." |
| `MSG_GOOGLE.local` | "O nome e o endereço do local vão ao Google; não use nome de paciente neles." |
| `MSG_GOOGLE.conectar` | "Conectar com o Google" · "Conectar de novo" |
| `MSG_GOOGLE.conectado` | "Conectado como {e-mail} desde {dd/mm/aaaa}" · "Conectado por {nome}" · "Agenda no Google: NutriDebby — Consultas" · "Último envio: {dd/mm/aaaa} às {HH:mm}" · sem envio ainda: "Último envio: ainda não houve" |
| `MSG_GOOGLE.ok` | "Google Agenda conectado." · "Enviando os horários ao Google." · "O primeiro nome vai aparecer nos eventos em até 3 minutos." · "Os nomes saem dos eventos em até 3 minutos." · "Desconectando… A agenda some do Google em alguns minutos. Se ela continuar lá, apague-a pelo Google." · "Google Agenda desconectado." |
| `MSG_GOOGLE.erros` | `recusado`: "A conexão não foi feita. Nada foi enviado ao Google. Toque em Conectar com o Google para tentar de novo." · `estado`: "A conexão expirou. Tente conectar de novo." · `conta`: "Este consultório já tem um Google Agenda conectado." · `ocupado`: "O Google Agenda ainda está sendo desconectado. Tente conectar de novo em alguns minutos." · `falha`: "O Google não respondeu. Tente de novo em alguns minutos." |
| `MSG_GOOGLE.demora` | "O envio está demorando. Atualize a página em alguns minutos." |
| `MSG_GOOGLE.nome` | "Mostrar o primeiro nome do paciente no Google Agenda" |
| `MSG_GOOGLE.avisoNome` | Três parágrafos (TN-D47): (1) "Com esta opção, o primeiro nome e a inicial do sobrenome de cada paciente vão para a sua conta Google, que fica fora do NutriDebby e guarda dados fora do Brasil. Quem tiver acesso à sua agenda do Google (pessoas com quem você a compartilha, outros aparelhos e aplicativos conectados) verá esses nomes. O sigilo profissional continua sendo seu: só ligue se a sua agenda do Google for só sua." (2) "Antes de ligar, avise seus pacientes de que o primeiro nome e o horário das consultas vão para a sua agenda do Google. O termo do paciente ainda não fala disso." (3) "Ao desligar, os nomes saem dos eventos, mas o Google pode manter cópias por um tempo (lixeira, aparelhos sincronizados). Prefira uma conta Google só do consultório." |
| `MSG_GOOGLE.confirmarNome` | "Entendi e quero mostrar o primeiro nome" · erro: "Marque a confirmação para mostrar o nome." |
| `MSG_GOOGLE.reconectar` | "O Google recusou o acesso. Conecte de novo para voltar a enviar os horários." · "A agenda NutriDebby foi apagada no Google. Conecte de novo para criar outra." · "Não conseguimos enviar ao Google desde {dd/mm/aaaa} às {HH:mm}." · selo "Precisa reconectar" · com `conectado_por` diferente da usuária da sessão: "A agenda antiga continua na conta Google de {nome}. Apague-a por lá se não for mais usar." |
| `MSG_GOOGLE.enviarAgora` | "Enviar agora" |
| `MSG_GOOGLE.desconectar` | "Desconectar" · confirmação: "Desconectar o Google Agenda? A agenda NutriDebby — Consultas será apagada do seu Google. Se ela ainda aparecer lá depois de alguns minutos, apague-a pelo Google." · antes do botão: "Se a mesma conta Google estiver conectada em outro consultório, desconectar aqui também desliga a conexão de lá." |
| `MSG_GOOGLE.secoes` | "Como funciona" · "Nome do paciente" · botão "Salvar" |
| `MSG_GOOGLE.outraConta` | "Conectado com outra conta Google: o primeiro nome foi desligado. A agenda antiga continua na conta anterior; apague-a por lá se não for mais usar." (TN-D82) |
| `MSG_GOOGLE.evento` | "Consulta" · "Consulta online" · "Pedido de consulta (a confirmar)" · "Horário bloqueado" · descrição "Abra no NutriDebby: {url}" |
| E-mail `google_agenda_reconectar` | Assunto "Reconecte o Google Agenda". Corpo: "O Google recusou o acesso do NutriDebby à sua agenda, e os horários pararam de ser enviados. Para voltar a enviar, abra Configurações > Google Agenda e toque em \"Conectar de novo\". Suas consultas continuam normais no NutriDebby." + botão "Abrir as configurações do Google Agenda" (`{APP_URL}/painel/configuracoes/google-agenda`) |
| Histórico de acessos | `exportar` de `google_agenda`: "Horário enviado ao Google Agenda (com o primeiro nome)"; entidade `tarefas`: "Tarefas"; entidade `google_agenda`: "Google Agenda" |
| Cartões do hub | "Formulários para imprimir" — "Anamnese e avaliação física em branco, em PDF." · "Google Agenda" — "Enviar os horários para a sua agenda do Google." |

---

## 7. Telas

**Mensagem depois do redirect (todas as telas novas).** A região `role="status"` do `?ok=`/`?erro=` tem `tabIndex={-1}`
e recebe o foco ao montar quando há mensagem (padrão do repo: `gerando-modelos.tsx`, `fitoterapia-form.tsx`; com âncora,
`FocoNaAncora`). Sem mensagem, o foco segue o padrão da página. Assim quem usa leitor de tela ouve "Tarefa concluída." e
não só "Tarefas, título".

**Tarefas (`/painel/tarefas`, 1280 px).** Abas "Tarefas · Notas"; h1 "Tarefas" com o botão "Nova tarefa" à direita;
pílulas de filtro; em "Abertas", a linha "As atrasadas e as de hoje aparecem primeiro."; região `role="status"` fixa
acima da lista para o `?ok=`. Lista (`<ul>`, não tabela): cada item com o título (link para a tarefa, `break-words`), o
selo de situação, "Prazo: …", o nome do paciente (link para a ficha) e o botão "Concluir"/"Reabrir" (formulário POST com
Server Action; `aria-label` "Concluir: {título}"). Paginação da §4.1. No celular, um item por linha, botões com
`min-h-11`.

**Tarefa e Nova tarefa.** Formulário em página (D8 do 18): título (`maxLength` 200, ajuda `ajudaTitulo`), detalhes
(`textarea`, `maxLength` 2000, ajuda `ajudaDetalhes`), prazo (`input type="date"`), paciente (`<select>` com **todos**
os pacientes ativos e arquivados, sem teto, como o seletor de "Nova consulta"; `?paciente=` que não vale fica sem
seleção); "Salvar tarefa"; na edição, "Concluir"/"Reabrir" e "Excluir tarefa" (`ConfirmarBotao`). Ajudas e erros junto
do campo, com `aria-describedby` e foco no primeiro erro. Tarefa invisível (RN-604): o texto "Tarefa não encontrada." com
o link "Voltar para Tarefas", na própria página (não a página padrão do `notFound()`).

**Notas.** Lista de cartões: título, as 3 primeiras linhas do texto (`line-clamp-3 break-words`), "Atualizada em …",
selo "Fixada" e, no cartão, "Fixar no topo"/"Desafixar" (formulário POST próprio, `aria-label` "Fixar no topo: {título}";
com 10 fixadas, o texto `MSG_NOTAS.fixar` visível junto do cartão e ligado ao botão por `aria-describedby`). Aviso fixo
no topo da lista e do formulário da nota, numa **caixa neutra** com os tokens que já existem
(`<p className="rounded-2xl border border-borda bg-linha p-3 text-texto">`): o `Aviso` só tem `erro`, `aviso` e `ok`, e
pintar de âmbar um texto permanente o faria parecer alerta (TN-D57). Nota em página com "Salvar nota" e "Excluir nota";
o texto completo com `whitespace-pre-wrap break-words`.

**Formulários para imprimir.** h1, `MSG_FORMULARIOS.intro`, três seções (h2) com uma linha por formulário: nome,
situação (região `aria-live="polite"` por linha) e a ação. Cada linha tem `id="modelo-{id}"` (ou `id="avaliacao-fisica"`)
e `tabIndex={-1}`, para a âncora levar o foco. "Gerar PDF" é formulário POST (Server Action, `aria-label`
"Gerar PDF: {linha}") que redireciona à própria tela com `#modelo-{id}`; enquanto `pendente`, o componente
`AtualizarFormulario` consulta `GET /api/painel/formularios/[id]` a cada 3 s por até 60 s; passado o teto, a linha troca
para "Está demorando mais que o normal. Atualize a página em alguns minutos." com o botão "Atualizar" (sem JS: o texto
"Gerando o PDF… Atualize a página em alguns segundos."). `sem_cota` mostra `MSG_FORMULARIOS.cota` e "Tentar de novo".
No PDF, as marcas de escolha são caixas desenhadas (quadrado e círculo de 4 mm), não "( )" e "[ ]" de texto; a
conferência com a Debby fica na P-T4.

**Google Agenda.** h1; bloco "Como funciona" (`comoFunciona`, `semNome` e `local`); região `role="status"` para `?ok=`,
`?erro=` e o progresso; estado:
- **não conectado**: `<a>` com `classeDoBotao()` "Conectar com o Google" (C-611);
- **ativa**: "Conectado como …", "Conectado por …", "Agenda no Google: …", "Último envio: …", "Enviar agora"
  (POST; depois dele, `AtualizarConexao` consulta `GET /api/painel/google-agenda/situacao` a cada 3 s por até 60 s e
  troca para `MSG_GOOGLE.demora` no teto), seção "Nome do paciente" (`nome-form.tsx`) com a caixa `MSG_GOOGLE.nome`, o
  aviso (sempre visível com o nome ligado; ligado à caixa por `aria-describedby`) e a confirmação, que só aparece na
  transição desligado → ligado (sem JS, as duas caixas ficam visíveis e o servidor confere; erro junto da caixa, com o
  foco nela) e "Salvar"; o aviso de outro consultório e "Desconectar" (`ConfirmarBotao`);
- **reconectar**: `Aviso` tipo "erro" com o motivo, o texto da agenda antiga quando `conectado_por` é outra usuária, o
  `<a>` "Conectar de novo" e "Desconectar";
- **desconectando**: o texto de progresso (com o "apague pelo Google"), sem botões; `AtualizarConexao` consulta a
  situação e, quando a conexão some, recarrega a tela no estado "não conectado" com "Google Agenda desconectado.".

**Ficha: seção "Tarefas"** no fim do Início, pelo componente da seção do 18 (`inicio/secao.tsx`): "Tarefas ({n})", até
3 itens "Tarefa" com prazo e situação, "Nenhum registro ainda." e "Ver todos" (RN-608). A nova tarefa sai do "Adicionar".

---

## 8. Requisitos não funcionais

| ID | Requisito |
|---|---|
| RNF-600 | Mudança na agenda visível no Google em até 3 min (p95) com a conexão ativa (rodada de 2 min + propagação do Google) |
| RNF-601 | A varredura de um tenant com 2.000 origens na janela e nada a mudar termina em ≤ 2 s e não chama a API; no máximo 300 chamadas **e 120 s** por rodada (conferido antes de cada chamada); tempo-limite de 15 s por chamada; `expireInSeconds` da fila de 300 s (cobre 120 s + a última chamada) |
| RNF-602 | PDF de formulário em ≤ 30 s (p95) com um modelo de 100 perguntas |
| RNF-603 | Lista de tarefas e contador do menu com p95 ≤ 800 ms (RNF-01) com 2.000 tarefas por consultório; índices da §9 |
| RNF-604 | Sem dependência nova de terceiros (a API do Google por `fetch`; o PDF pelo `@react-pdf/renderer` que já existe) |
| RNF-605 | Acessibilidade WCAG 2.1 AA, como o resto do painel: abas e filtros com `aria-current`, situação em texto, regiões `role="status"`, axe sem violação nas telas novas (`rotas-axe.test.ts` com uma entrada por `page.tsx` e `IdsDoPainel` + `tarefa` e `nota`), nos dois temas e nos estados que mudam a tela: Google `ativa` (com a caixa do nome marcada e a confirmação visível), `reconectar` e `desconectando` (pelo servidor falso, TN-D54), formulário com erro, PDF `pendente` e `falhou`, nota com 10 fixadas |
| RNF-606 | Nada de saúde, nome, título de tarefa, texto de nota, token ou corpo de evento em log, Sentry ou mensagem (regra 3; RN-633) |
| RNF-607 | Funciona sem JS (formulários POST e GET; a atualização automática do PDF é melhoria progressiva) |

---

## 9. Modelo de dados

Todas as mudanças de banco vão no **PR 1**: uma migration **gerada** (`pnpm db:generate`) e uma **custom**
`rls_tarefas_google_formularios` (`pnpm drizzle-kit generate --custom --name rls_tarefas_google_formularios`), com
`DATABASE_URL_MIGRATOR` (regra 7). Números: os que o `db:generate` der em cima da `main` do momento, nenhum reservado;
quem mergeia depois gera de novo (`sessoes-paralelas.md` §5). A gerada não tem edição à mão.

### 9.1 `tarefas` (nova, com `patient_id` anulável)

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid pk | |
| `tenant_id` | uuid FK `tenants` | |
| `patient_id` | uuid null | FK `(tenant_id, patient_id)` → `patients` (`NO ACTION`; a anonimização apaga as tarefas antes, RN-612; a anonimização não apaga a linha de `patients`) |
| `titulo` | text | CHECK 1–200 |
| `detalhes` | text null | CHECK ≤ 2000 |
| `prazo` | date null | |
| `concluida_em` | timestamptz null | CHECK `(concluida_em is null) = (concluida_por is null)` |
| `concluida_por` | uuid null | gravado pelo gatilho |
| `criada_por` | uuid | gravado pelo gatilho; fixo |
| `created_at`, `updated_at` | timestamptz | |

- Índices: `(tenant_id, prazo) where concluida_em is null` (lista e contador); `(tenant_id, concluida_em desc) where
  concluida_em is not null`; `(tenant_id, patient_id) where patient_id is not null`.
- **RLS:** `app_enable_tenant_rls('tarefas')` + `app_enable_patient_rls('tarefas')` (a linha sem paciente não casa com
  `app_current_patient()`: invisível a toda sessão de paciente; PM-T3 confere a função com `patient_id` nulo) +
  `app_enable_staff_only('tarefas')` + entrada em `STAFF_ONLY` ("Plano 29 (TN-D18): tarefas da equipe — o paciente
  nunca vê, nem as próprias; recebe as dele pela exportação"). Sem `app_allow_publico` nem `app_allow_paciente_escrita`.
- **Auditoria (regra 8):** `app_enable_audit('tarefas', 'tarefas')` (escritas com paciente viram `audit_log`; a linha sem
  paciente grava `patient_id` nulo, fora do Histórico de um paciente). Leitura: `auditRead` só ao abrir a tela de uma
  tarefa com paciente; listas, contador e seção sem (RN-607, TN-D42), com a frase na regra 8 do `CLAUDE.md`. A troca de
  `patient_id` grava também o `alterar` no titular antigo pelo módulo (RN-604).
- **Ordem obrigatória de todo gatilho novo deste plano** (TN-D39; o BEFORE roda antes do `WITH CHECK` da RLS, e um
  42501 próprio do gatilho quebra `violaRlsDe` em `test/isolamento.test.ts` — o "conserto" de tirar o `NOT FOUND`
  viraria fail-open, ainda mais com a recepção do Plano 26 escondendo pacientes):
  1. `IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN NEW` (no DELETE, `OLD.tenant_id`): a linha
     de outro consultório é recusada pela RLS, com a mensagem dela;
  2. `RETURN NEW` (ou `OLD`) para `paciente`, `publico`, `conta` e `recepcao` (e qualquer papel que não seja `nutri`
     nem `worker`): a RLS (`staff_only`, `publico_negado`, `tenant_isolation`, `recepcao_negada`) recusa;
  3. só então o ramo `nutri` e o ramo `worker`, com as regras da tabela;
  4. comparações com `IS DISTINCT FROM`, e o UPDATE sem mudança (`set tenant_id = tenant_id`, que o teste de
     isolamento faz em toda tabela) passa em qualquer papel, como na 0123.
- **Gatilho `tarefas_regras`** (BEFORE INSERT OR UPDATE OR DELETE), depois dos passos 1–2: na sessão `nutri`,
  `criada_por := app_current_user()` no INSERT e fixo no UPDATE; na passagem de `concluida_em` de nulo a não nulo,
  `concluida_em := clock_timestamp()` e `concluida_por := app_current_user()`; de não nulo a nulo, os dois nulos; nas
  outras, `OLD.concluida_em`/`OLD.concluida_por` (RN-602); com `patient_id` novo ou mudado, lê o paciente do próprio
  tenant `FOR KEY SHARE` e recusa com 42501 quando `NOT FOUND`, `status = 'bloqueado'` ou `anonimizado_em is not null`.
  No UPDATE e no DELETE da sessão `nutri`, lê o titular de `OLD.patient_id` (`FOR KEY SHARE`) e recusa com 42501 quando
  ele está bloqueado ou anonimizado (TN-D72). O `worker` não insere nem altera (42501) e apaga livremente (anonimização
  e rede).
- **Sem função `SECURITY DEFINER`** (TN-D41): o contexto `worker` apaga pela RLS (`tx.delete(tarefas)` em
  `anonimizarVencidos` e na rede `apagarTarefasDosAnonimizados`); o `audit_row_change` grava o `excluir` com ator nulo.
- **Isolamento:** `FABRICAS` (com paciente: `insert into tarefas (tenant_id, patient_id, titulo) values (${t}, ${p},
  'Tarefa ' || ${p})`). Sem filtro em `SO_APAGA.patients`: a sessão `nutri` apaga as tarefas, e `naOrdemDeExclusao` as apaga antes de
  `patients` (revisão do plano). Fora de `IMUTAVEIS`: pelo passo 1, mover
  `tenant_id` é recusado pela RLS.

### 9.2 `notas` (nova, sem `patient_id`)

| Coluna | Tipo | Regra |
|---|---|---|
| `id`, `tenant_id` | uuid | FK `tenants` |
| `titulo` | text | CHECK 1–120 |
| `texto` | text | CHECK 1–10000 |
| `fixada` | boolean default false | |
| `criada_por`, `atualizada_por` | uuid | gatilho |
| `created_at`, `updated_at` | timestamptz | |

- Índice `(tenant_id, fixada desc, updated_at desc)`.
- **RLS:** `app_enable_tenant_rls('notas')` + `app_enable_staff_only('notas')` + `STAFF_ONLY` ("Plano 29 (TN-D20):
  notas gerais do consultório — só a equipe"). Sem auditoria (sem `patient_id`; não precisa de `AUDIT_EXCEPTIONS`).
- **Gatilho `notas_regras`** (ordem da §9.1, TN-D39): autoria pela sessão (`criada_por` no INSERT, fixo depois;
  `atualizada_por` em todo UPDATE que muda alguma coluna); o `worker` não grava.
- **Isolamento:** `FABRICAS` (`insert into notas (tenant_id, titulo, texto) values (${t}, 'Nota', 'Texto')`: sem
  unique, a fábrica roda duas vezes por tenant sem colisão).

### 9.3 `formularios_impressao` (nova, sem `patient_id`)

| Coluna | Tipo | Regra |
|---|---|---|
| `id`, `tenant_id` | uuid | |
| `tipo` | text | `anamnese` \| `avaliacao_fisica` \| `questionario` (já no PR 1: o Plano 27 guarda o questionário em `anamnesis_templates` com `finalidade`, DEP-T9; TN-D49) |
| `modelo_id` | uuid null | CHECK `(tipo = 'avaliacao_fisica') = (modelo_id is null)`; FK `(tenant_id, modelo_id)` → `anamnesis_templates (tenant_id, id)` (`NO ACTION`; modelo só se arquiva) — a mesma para anamnese e questionário; a coerência `tipo` × `finalidade` é do módulo (a coluna só existe com o 27) |
| `chave` | text | RN-622 |
| `status` | text | `pendente` \| `pronto` \| `falhou` \| `sem_cota` (TN-D50) |
| `pdf_path` | text null | FK `stored_files(caminho)` **`NO ACTION`** (o ponteiro sai no `naMesmaTransacao` do `apagarArquivo`, regra 9); CHECK `pdf_path like tenant_id::text \|\| '/formulario_pdf/%'`; CHECK `status = 'pronto'` ⇒ `pdf_path is not null` |
| `pedido_em`, `gerado_em` | timestamptz | |
| `pedido_por` | uuid null | a usuária do último pedido |
| `created_at`, `updated_at` | timestamptz | |

- Índice único `(tenant_id, tipo, modelo_id) NULLS NOT DISTINCT` (PostgreSQL 16).
- **RLS:** `app_enable_tenant_rls` + `app_enable_staff_only` + `STAFF_ONLY` ("Plano 29: pedidos de PDF de formulários em
  branco — só a equipe"). Sem auditoria (sem `patient_id`).
- **Gatilho `formularios_impressao_regras`** (ordem da §9.1, TN-D39): a sessão `nutri` só grava `status = 'pendente'`,
  `chave`, `pedido_por` (= a própria usuária), `pedido_em` (o gatilho força `clock_timestamp()`: conta para os 2 min e
  os 30 min da RN-622), e no INSERT `tipo`/`modelo_id`; `pdf_path`, `gerado_em`,
  `pronto`, `falhou` e `sem_cota` só pelo `worker` (a limpeza apaga a linha, sem anular o ponteiro, RN-627); `tenant_id`,
  `tipo` e `modelo_id` fixos no UPDATE (`IS DISTINCT FROM`; o UPDATE sem mudança passa).
- **`stored_files`:** tipo `formulario_pdf` no CHECK `stored_files_tipo_valido` e na lista **sem dono** de
  `stored_files_dono` (DROP/ADD dos dois CHECKs na gerada, partindo do CHECK da `main` na regeneração: os Planos 21, 22 e
  25 também acrescentam tipos). `TipoDeArquivo` + `formulario_pdf`, fora de `TIPOS_DO_PACIENTE`. O `rclone sync` do
  backup não precisa de exclusão (é arquivo do consultório, pequeno).
- **Isolamento:** `FABRICAS` **fora de `COM_MAE`** (a FK para o modelo é anulável: pela regra 9, a mãe fica de fora
  para a recusa vir da política da própria tabela): `insert into formularios_impressao (tenant_id, tipo, chave, status,
  pedido_em, pedido_por) values (${t}, 'avaliacao_fisica', 'x', 'pendente', now(), coalesce(app_current_user(),
  gen_random_uuid())) on conflict do nothing` (o índice `NULLS NOT DISTINCT` deixa uma linha por tenant; a fábrica roda
  duas vezes). `anamnesis_templates` já está em `ULTIMAS` (`test/isolamento.test.ts:263`): nada a acrescentar (PM-T4).

### 9.4 `google_agenda_conexoes` (nova, sem `patient_id`)

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid pk | |
| `tenant_id` | uuid FK `tenants` | **unique** (uma por consultório, TN-D4) |
| `conectado_por` | uuid | a usuária `nutri` do retorno do OAuth |
| `conectado_em` | timestamptz | |
| `google_email` | text | ≤ 320 (RN-634) |
| `refresh_token_selado` | text | `v1.…` (`sealSecret`, finalidade `google-agenda-refresh:{tenantId}`); CHECK `~ '^v1\.'` |
| `calendario_id` | text | id da agenda criada (≤ 300) |
| `enviar_nome` | boolean default false | RN-615 |
| `enviar_nome_alterado_em`, `enviar_nome_alterado_por` | null | quem ligou ou desligou por último |
| `estado` | text | `ativa` \| `reconectar` \| `desconectando` |
| `motivo` | text null | `token_revogado` \| `agenda_apagada`; CHECK só com `reconectar` |
| `ultimo_envio_em`, `ultima_falha_em`, `falhando_desde`, `aviso_reconectar_em` | timestamptz null | |
| `created_at`, `updated_at` | timestamptz | |

- **RLS:** `app_enable_tenant_rls` + `app_enable_staff_only` + `STAFF_ONLY` ("Plano 29 (TN-D11): conexão do Google
  Agenda, com o token selado — só a equipe e o worker"). Sem auditoria por linha (sem `patient_id`); as mudanças de
  `enviar_nome` têm o `recordAudit` da RN-615.
- **Gatilho `google_agenda_conexoes_regras`** (BEFORE INSERT OR UPDATE OR DELETE; ordem da §9.1, TN-D39, por lista
  branca de colunas e transições, TN-D44):
  - sessão `nutri`: INSERT só com `estado = 'ativa'`, `conectado_por` = a própria usuária e `enviar_nome = false`
    (forçado: ligar o nome passa pela confirmação e pelo `recordAudit` da RN-615); UPDATE só de `enviar_nome`
    (com `enviar_nome_alterado_*` = a própria usuária e `clock_timestamp()`), de `estado` para `desconectando` (só a
    partir de `ativa` ou `reconectar`), e a reconexão — token, `calendario_id`, `google_email`, `estado = 'ativa'`,
    `motivo` e `falhando_desde` nulos, `conectado_por` = a própria usuária, `conectado_em := clock_timestamp()` e, com
    `google_email` diferente, `enviar_nome = false` (TN-D82) — **só com `OLD.estado = 'reconectar'`** (`desconectando` e
    `ativa` recusam); DELETE recusado (42501);
  - `worker`: `estado` só `ativa` → `reconectar` (nunca a volta), `motivo`, `ultimo_*`, `falhando_desde`,
    `aviso_reconectar_em`, e o DELETE só com `OLD.estado = 'desconectando'`;
  - `tenant_id` e `id` fixos; `conectado_em` só muda na reconexão; o UPDATE sem mudança passa. `REVOKE TRUNCATE`.
- **Isolamento:** `FABRICAS` (`insert … values (${t}, …, 'ativa', 'v1.teste', …) on conflict (tenant_id) do nothing`:
  uma por tenant, a fábrica roda duas vezes; `conectado_por = coalesce(app_current_user(), gen_random_uuid())`) e
  `SEM_DELETE` (a sessão `nutri` não apaga). Fora de `IMUTAVEIS`: pelo passo 1 da §9.1, mover `tenant_id` é recusado
  pela RLS (TN-D39).

### 9.5 `google_agenda_eventos` (nova, sem `patient_id`; registro técnico do envio)

| Coluna | Tipo | Regra |
|---|---|---|
| `id`, `tenant_id` | uuid | |
| `origem` | text | `consulta` \| `bloqueio` |
| `origem_id` | uuid | id da consulta ou do bloqueio; **sem FK** (a varredura apaga no Google o evento cuja origem sumiu ou saiu da janela; o bloqueio é apagado de verdade e a consulta não pode ficar presa por FK) |
| `calendario_id` | text | a agenda em que foi gravado (RN-620) |
| `google_event_id` | text | RN-617 |
| `conteudo_hash` | text null | sha256 do corpo enviado; **nulo** = intenção gravada antes da chamada, "pode existir no Google" (TN-D71) |
| `com_nome` | boolean | o corpo levou (ou, na intenção, pode ter levado) nome (RN-631) |
| `enviado_em` | timestamptz | |

- `unique (tenant_id, origem, origem_id)`; índice `(tenant_id, calendario_id)`.
- **RLS:** `app_enable_tenant_rls` + `app_enable_staff_only` + `STAFF_ONLY` ("Plano 29: registro técnico do que foi
  enviado ao Google — escrito só pelo worker").
- **Gatilho `google_agenda_eventos_do_worker`** (BEFORE INSERT OR UPDATE OR DELETE; molde
  `lembretes_rotina_envios_do_worker`, 0119, **com a ordem da §9.1**, TN-D39): linha de outro tenant e papéis fora da
  equipe passam para a RLS; INSERT, UPDATE com mudança e DELETE só no papel `worker`; na sessão `nutri`, o UPDATE sem
  mudança (`to_jsonb(NEW) = to_jsonb(OLD)`) passa e o resto recusa (42501). A sessão `nutri` só lê (contagens e
  `com_nome` para a exportação). O molde 0119 só passa no isolamento porque `lembretes_rotina_envios` está em `COM_MAE`;
  esta tabela não tem mãe.
- Sem `patient_id` e sem auditoria: o vínculo com o titular é a consulta (`origem_id`), lido pela exportação no contexto
  `worker` (RN-631). O revisor-rls confere se precisa de `AUDIT_EXCEPTIONS` (não: a guarda só olha tabelas com
  `patient_id`).
- **Isolamento:** `FABRICAS` com `PAPEL_DA_FABRICA` = `'worker'` (a fábrica grava como worker, como
  `lembretes_rotina_envios`), `SEM_DELETE` (a sessão `nutri` não apaga). Fora de `IMUTAVEIS` e de `COM_MAE`: pelo passo
  1, os negativos de B recebem a recusa da RLS da própria tabela.

### 9.6 Ordem das migrations (PR 1)

1. **Gerada** (`tarefas_google_formularios`): as cinco tabelas, FKs (a de `formularios_impressao.modelo_id` e a de
   `tarefas.patient_id` compostas), CHECKs, índices (o `NULLS NOT DISTINCT`, se o drizzle-kit não gerar, vai para a custom),
   DROP/ADD de `stored_files_tipo_valido` e `stored_files_dono`.
2. **Custom** `rls_tarefas_google_formularios`: `app_enable_tenant_rls` das cinco; `app_enable_patient_rls('tarefas')`;
   `app_enable_staff_only` das cinco; `app_enable_audit('tarefas', 'tarefas')`; gatilhos (`tarefas_regras`,
   `notas_regras`, `formularios_impressao_regras`, `google_agenda_conexoes_regras`,
   `google_agenda_eventos_do_worker`), todos na ordem da §9.1 (TN-D39), com `SET search_path = public, pg_temp` e nomes
   qualificados; `REVOKE TRUNCATE` das cinco de `nutri_app_role`. Sem função `SECURITY DEFINER` (TN-D41).

### 9.7 Guardas e listas (só acrescentar, §6 de `sessoes-paralelas.md`)

- `rls-guard.ts`: `STAFF_ONLY` + as cinco tabelas, com o motivo. Com o Plano 26 na `main`: nada em `RECEPCAO_LIBERADO`
  (nascem com `recepcao_negada`) e os gatilhos novos em `FUNCOES_COM_PAPEL` com "não se aplica" (tabela negada; o passo
  2 da §9.1 já devolve `NEW` à `recepcao`).
- `audit-guard.ts`: nada (só `tarefas` tem `patient_id`, e tem o gatilho; a guarda não olha tabelas sem `patient_id`).
- `test/isolamento.test.ts`: `FABRICAS` (as cinco), `PAPEL_DA_FABRICA` (`google_agenda_eventos: 'worker'`),
  `SEM_DELETE` (`google_agenda_conexoes`, `google_agenda_eventos`); nada em `SO_APAGA`. Nenhuma
  em `COM_MAE` nem em `IMUTAVEIS` (TN-D39).
- `exportacao.test.ts` (grafo): `formulario-pdf.tsx`, `formulario-pdf-job.ts`, `sincronizar.ts`, `desconectar-job.ts`
  só no worker (RN-639).
- `scripts/e2e-seed.ts`: a cada execução, apaga `google_agenda_eventos` e `google_agenda_conexoes` do consultório E2E
  **no contexto `worker`** (a sessão `nutri` não apaga; o `user` do E2E é recriado com outro id, e sem isso a segunda
  execução cairia em "Este consultório já tem um Google Agenda conectado.") — antes, a semente leva a conexão a
  `desconectando` numa sessão `nutri` (transição permitida), para o gatilho aceitar o DELETE do `worker`.
- `CLAUDE.md`: regra 1 — frase "Plano 29": `src/modules/google-agenda/conexao.ts` lê só `user.name`, filtrando
  `user.tenant_id = ctx.tenantId and app_role = 'nutri'` pelo `conectado_por` ("Conectado por {nome}", TN-D45);
  `emailsDaNutri` também para o aviso do Google; regra 2 — tabelas novas em `STAFF_ONLY`, `tarefas` com `patient_id`
  anulável, gatilhos de colunas por papel na ordem tenant → papel → regras (TN-D39), `google_agenda_eventos` só do
  worker; regra 8 — "`tarefas` auditada (entidade `tarefas`); a lista, o contador e a seção da ficha sem `auditRead`,
  a tela de uma tarefa com paciente com `auditRead`; trocar o paciente grava o `alterar` também no titular antigo;
  envio ao Google com nome = `exportar` de `google_agenda` pelo worker, gravado antes da chamada (TN-D71)"; regra 9 — "`formulario_pdf` (sem dono): só
  `gerarFormularioPdf`, com `salvarArquivo({ …, substitui })`, ponteiro em `formularios_impressao.pdf_path` (`NO
  ACTION`) gravado no `registrar`; o PDF anterior sai **depois do commit**, por `apagarArquivo` com o
  `naMesmaTransacao` que confere que nenhuma linha aponta para ele (nunca `apagarArquivo` dentro do `registrar`: outra
  conexão, impasse sem detecção); rede `limparFormulariosOrfaos`".

### 9.8 O que não muda

`appointments`, `availability_blocks`, `patients`, `patient_cadastro`, `consultation_notes`, `anamnesis_templates`,
`notifications` (o aviso do Google é e-mail direto, pelo `enqueueEmail`, como `aviso_agenda`), `tenants`, `fuso.ts`,
`CONTA_COTA`, `push_subscriptions`.

---

## 10. LGPD e normas profissionais

Nada aqui é parecer jurídico; os pareceres pendentes estão na §14.2.

| Tema | Tratamento |
|---|---|
| Google Agenda sem nome (padrão) | Sai só horário, tipo e local; o id da consulta na descrição é pseudônimo e só abre com login. Para o Google, que não tem a chave, o risco de identificar o paciente é baixo (arts. 5º, I e III, e 12; art. 13, § 4º); a confirmação de que isso não é transferência de dado pessoal fica na P-T2. A tela pede que o nome e o endereço do local não levem nome de paciente (`MSG_GOOGLE.local`) |
| Google Agenda com o primeiro nome | Nome + "Consulta" com nutricionista revela que a pessoa faz acompanhamento de saúde: tratar como dado pessoal sensível (art. 5º, II). A decisão é da controladora (a nutricionista), na conta Google **dela**; o NutriDebby executa por instrução dela (art. 39). Minimização: primeiro nome e inicial (art. 6º, III); nunca contato, link ou dado clínico. Transferência internacional (o Google guarda fora do Brasil; art. 33; Res. ANPD 19/2024, cláusulas-padrão) — ao advogado (P-T2). O aviso deixa claro o risco e o sigilo (Res. CFN 599/2018, art. 20, caput e I, até 22/01/2027; a partir de 23/01/2027, Res. CFN 856/2026, com os artigos de sigilo a conferir no texto oficial). **Dever de informar o titular** (art. 9º, V; DPA 1.0, cl. 4: a controladora "informa os pacientes"): o termo do paciente 1.0 não cita o Google Agenda e diz "O servidor fica no Brasil" (`termo-paciente-textos.ts`, parágrafos 18 e 19), então o aviso manda a nutricionista avisar os pacientes antes de ligar (TN-D47). Nunca no pedido `solicitada` (minimização, art. 6º, III). Versão do aviso aceito guardada no registro de ligar (art. 39). Registro de cada envio com nome no Histórico (art. 37) e na cópia do titular, seção "compartilhamentos", com o nome da empresa e tudo o que foi (art. 18, VII) |
| Exclusão e bloqueio | O nome para de ir ao Google no bloqueio (art. 5º, XIII); as futuras canceladas saem; as passadas perdem o nome na rodada seguinte (RN-636). Na desconexão, a agenda inteira é apagada no Google |
| Política de privacidade e Google | O Google exige, para o app em produção, política de privacidade publicada que diga o uso dos dados do Google e cumpra a "Limited Use" (Google API Services User Data Policy): usar só para gravar a agenda criada, nunca vender nem usar para publicidade. Texto vai à orquestradora (C-607, P-T3) |
| Tarefas com paciente | Dado pessoal do titular, possivelmente sensível se a nutricionista escrever saúde (os avisos do título e dos detalhes pedem que não). Auditadas na escrita (regra 8) e na abertura da tela da tarefa (TN-D42); na cópia do titular (art. 18, II; mesmo critério da Observação, D3 do 18); escondidas e guardadas no bloqueio e apagadas na anonimização, que só ocorre ao fim do bloqueio de 20 anos (mesmo prazo do prontuário). A tarefa é tratada como registro administrativo da rotina (TN-D19); se uma tarefa ligada a paciente integra o prontuário (Res. CFN 594/2017, arts. 1º e 4º: "informações clínicas e administrativas relacionadas à assistência nutricional") fica para a consulta ao CRN-3 (P-T6). Até a resposta, a guarda segue a do prontuário (TN-D41). O aviso do campo manda o registro clínico para o prontuário |
| Notas sem paciente | Sem titular, fora da exportação e da anonimização; o aviso fixo pede que não se escreva dado de paciente; a anotação sobre paciente tem lugar próprio (notas privadas, `staff_only`, US-016) |
| Formulários | Em branco, sem dado de paciente (arquivo do consultório). Identificação da nutricionista com nome, CRN e região, assinatura e carimbo no bloco do fim (Res. CFN 594/2017, art. 8º, caput e I; Res. CFN 599/2018, art. 21) e identificação do paciente com nome completo e data de nascimento (art. 4º, § 1º, I; boa prática). O rodapé lembra que, preenchido, o papel é prontuário e sigiloso (Res. CFN 594/2017; Res. 599/2018, art. 20). A guarda do papel preenchido é da nutricionista em consultório próprio, por no mínimo 20 anos após o último registro, se não for digitalizado (Res. CFN 594/2017, art. 3º, V e VI, "a"; também no guia de ajuda). Se a anamnese preenchida pelo próprio paciente vale como registro (o art. 2º diz que o registro "será feito pelo nutricionista") fica para o CRN-3 (P-T6); o bloco de assinatura cobre a conferência pela nutricionista |
| DB360 | Não entra (TN-D32): fotos do corpo são dado de saúde (e podem servir de dado biométrico), análise por IA de terceiro seria suboperador novo (DPA, cl. 10: aviso de 15 dias), com custo, e a estimativa por imagens não tem validação publicada para a população brasileira |
| Recepção (Plano 26) | Nada deste plano é liberado (art. 6º, III); tabelas negadas no banco |
| Termo do paciente | Não muda agora (C-607). Enquanto o termo do paciente não citar a agenda Google (versão 1.1), quem liga o nome informa os pacientes (DPA 1.0, cl. 4; LGPD, art. 9º, V). P-T2 pergunta se o nome deve esperar o termo 1.1 ou pedir autorização do paciente, como o WhatsApp |

---

## 11. Boas práticas SBIS NGS1

1. **Trilha** (NGS1.07): escritas de `tarefas` com paciente pelo `audit_row_change`; envio de nome ao Google como
   `exportar` por evento; mudança de `enviar_nome` com `recordAudit`.
2. **Integridade:** o Google é cópia de mão única; id determinístico evita duplicata; `google_agenda_eventos` só pelo
   worker; conexão e eventos com o estado conferido sob trava (ordem conexão → eventos); formulários reaproveitados por
   chave, o anterior apagado depois do commit do novo, com a conferência de que ninguém aponta para ele e a rede de
   órfãos.
3. **Controle de acesso** (NGS1.03): cinco tabelas `staff_only`; colunas por papel nos gatilhos; token selado com
   finalidade por tenant; recepção negada.
4. **Segredos:** refresh token cifrado (AES-256-GCM) e lido num arquivo só; access token só em memória; PKCE e `state`
   no OAuth.
5. **Autoria** (ECF.17.01): `criada_por`, `concluida_por`, `atualizada_por`, `conectado_por`, `enviar_nome_alterado_por`
   pelo gatilho, nunca pelo formulário.

---

## 12. Riscos

| ID | Risco | Mitigação |
|---|---|---|
| R-600 | O escopo `calendar.app.created` ser classificado como **sensível** e exigir verificação do Google | P-T1: o dono confere no console ao adicionar o escopo; se for sensível, pede a verificação (gratuita, alguns dias úteis); até lá, só contas de teste |
| R-601 | App em "Teste" no Google: refresh token **vence em 7 dias** | P-T1 pede o status "Em produção"; RN-619 trata o `invalid_grant` com aviso e "Conectar de novo" |
| R-602 | Nome ligado e agenda Google compartilhada com terceiros | Padrão desligado; aviso explícito; confirmação; primeiro nome e inicial; registro no Histórico |
| R-603 | Varredura lenta com muitos consultórios | Comparação por hash no banco, sem chamada quando nada mudou; 300 chamadas por rodada; `singletonKey` por tenant |
| R-604 | Duplicata de evento por queda entre a chamada e a gravação | Id determinístico (RN-617) |
| R-605 | Cota da API do Google | Uso muito abaixo da cota gratuita (1 chamada por mudança); 429 tratado como falha temporária |
| R-606 | Nutricionista acha que editar no Google muda o NutriDebby | Texto "Mudanças feitas no Google não voltam"; descrição do evento com o link do NutriDebby |
| R-607 | Tarefa com dado de saúde escrito à mão | Aviso fixo no campo; escrita auditada; cópia do titular; anonimização |
| R-608 | Plano 21 muda as constantes da antropometria | A folha lê as constantes (TN-D27); teste "toda constante entra na folha" |
| R-609 | Plano 27 não reaproveitar `anamnesis_templates` | Fase B com FK decidida na entrada (PM-T9); o tipo `questionario` só entra no CHECK com a FK |
| R-610 | Contador no layout soma consulta a cada página | Um `count` por índice parcial; mede na pilha de carga (RNF-603) |
| R-611 | Navegação disputada (20, 25, 26, 28) | Só acrescentar um item; conflito resolvido no rebase (§13) |
| R-612 | Cookie do estado do OAuth roubado | `HttpOnly`, `Secure`, `__Host-`, 10 min, selado e amarrado à usuária e ao tenant; PKCE |
| R-613 | Agenda apagada no Google recriada sozinha contra a vontade da nutricionista | Não recria: `reconectar` (TN-D13) |
| R-614 | Formulário com logo grande estoura o tempo | Logo já reduzida no upload (`logo.ts`); RNF-602 medido |

---

## 13. Conflitos com sessões paralelas

| Plano | Onde | Conflito | Tratamento |
|---|---|---|---|
| 19 (`nutridebby-b`) | `src/jobs/queues.ts`, `src/worker/index.ts` | Fila `plano-pdf-2` | Linhas no **fim**, sem reordenar; rebase junta |
| 20 PR 2 (branch `plano-20-financeiro`) | `navegacao.ts` ("Financeiro" em `ITENS_DO_MENU`, entre "Conteúdos" e "Configurações") e `navegacao.test.ts`, `configuracoes/page.tsx` (`CARTOES`) | Itens novos; o teste de "seis itens" | `ITEM_TAREFAS` fora de `ITENS_DO_MENU` e âncoras por `href` (TN-D55): a ordem fica certa com ou sem "Financeiro"; no rebase, os testes de ordem ficam com os dois itens |
| 20 (branch `plano-20-ficha`) | `src/modules/ficha/tipos.ts` (`DestinoDoAdicionar` + `{ hrefDoPaciente }`) e o componente do Adicionar | O destino "Tarefa" precisa do id do paciente | TN-D74: com o 20 "ficha" na `main`, usar o dele; sem ele, a T5a traz a mesma extensão, com o mesmo texto, e o rebase fica com uma cópia |
| 22 (`nutridebby-22`) | `navegacao.ts` (`DO_HUB` + `/painel/exames`), `configuracoes/page.tsx`, `conteudo.ts` | Hub e guia | O 29 não mexe em `DO_HUB` (`/painel/configuracoes/*` já casa); cartões no fim; guia `configuracoes` + 1 sobre a `main` no rebase |
| 21 (`nutridebby-21`) | `antropometria-constantes.ts`, `formulas.ts`, `stored_files` (tipos novos) | A folha lê as constantes; CHECK de `stored_files` | A folha muda com o 21 (TN-D27; TN-D83: diâmetros e altura do joelho entram, bioimpedância não; a importação de `DOBRAS` segue o arquivo da `main`); o CHECK é regenerado da `main` do momento (§9.3) |
| 22 (`nutridebby-22`) | `stored_files` (tipos), `rls-guard.ts` | Listas | Só acrescentar; CHECK regenerado |
| 23 (`nutridebby-c`, em execução) | `appointments.local_id`, `solicitada`, `locais_atendimento` (`staff_only`) | O evento usa o local e o pedido | Sem o 23, `montarEvento` usa modalidade e o endereço do Perfil; com o 23, a leitura do local roda no contexto `worker` (lê `locais_atendimento`), **nunca** o `link_sala`. Teste das chaves nos dois casos. O 23 deixou o PD-75 para o Plano 29 (cabeçalho e §2.2 da spec 23); o filtro e a legenda "Google Agenda" da agenda, também mandados ao 29, não entram (TN-D76). Bloqueio não tem local (`availability_blocks` não muda no 23). **Status:** `sincronizar.ts` e `evento.ts` usam `src/modules/agenda/status.ts` e entram na tabela fechada da §4.3 do 23 (guarda R-400); quem entrar depois acerta a tabela (TN-D73) |
| 25 (`nutridebby-25`) | `navegacao.ts` (`itensDoMenu` muda de assinatura; "Mensagens" no lugar de "Dúvidas"), `layout.tsx` (props de contador), `stored_files`, `ENTIDADE_ROTULO`, `queues.ts`/`worker/index.ts` | Contadores e itens | O contador de Tarefas entra no mesmo objeto de contadores do layout; rebase manual com cuidado em `itensDoMenu` |
| 26 (`nutridebby-26`) | `app_enable_tenant_rls` (ganha `recepcao_negada`), `FUNCOES_COM_PAPEL`, `ROTAS_DA_RECEPCAO`, `itensDoMenu` com papel, `layout.tsx` | Tabelas, gatilhos, rotas e menu novos | Se o 26 PR 2 entrar antes: as cinco tabelas nascem negadas à recepção; os gatilhos novos entram em `FUNCOES_COM_PAPEL` ("não se aplica": o passo 2 da §9.1 devolve `NEW` à `recepcao` e a RLS recusa); rotas fora de `ROTAS_DA_RECEPCAO`; "Tarefas" fora do menu dela e o contador fora do layout dela (RN-600). Sem função `SECURITY DEFINER` neste plano (TN-D41). Se o 29 entrar antes: o 26 lista as funções do 29 pela `pg_proc` (PM-R1 dele) |
| 27 (`nutridebby-27`, spec 540b395) | `anamnesis_templates.finalidade`; `listarModelosUsaveis` passa a filtrar `anamnese` | Formulário do questionário | O questionário mora em `anamnesis_templates` (RN-520 do 27): o tipo `questionario` e a FK já estão no PR 1 do 29 (TN-D49); a Fase B (US-605) é só código — `listarFormularios` com a função de modelos usáveis de questionário do 27 — quando o 27 estiver na `main` |
| 28 (`nutridebby-28`, em escrita) | Painel inicial (cartão "Tarefas"), busca geral | O 28 lê as tarefas | Contrato: `tarefasDoInicio(ctx)` e `tarefasDoInicioNaTransacao(tx, fuso, agora)` (RN-609; RN-585 do 28) em `src/modules/tarefas/tarefas.ts`; o cartão só aparece com o 29 na `main`. Catálogo da busca (`TELAS_DO_PAINEL`, RN-590 do 28): Tarefas, Notas, Formulários para imprimir e Google Agenda, só papel `nutri`, acrescentadas por quem entrar depois (TN-D75). Busca geral: recomenda-se **não** buscar notas nem detalhes de tarefa na v1 (texto livre); se buscar títulos de tarefa, sem `auditRead`, como a lista |

Ordem de merge recomendada: PR 1 (banco + tarefas e notas) quando a fila de migrations permitir; PR 2 (formulários) e PR
3 (Google) sem migration, em qualquer ordem depois.

---

## 14. Decisões

### 14.1 Decisões delegadas pelo dono (onda 4: "seguir as recomendações sem parar para perguntar")

| ID | Decisão | Porquê | Onde |
|---|---|---|---|
| **TN-D1** | **Três PRs**: (1) todo o banco + Tarefas e Notas; (2) Formulários; (3) Google Agenda. Só o PR 1 tem migration | Um PR com migration na fila por vez (`sessoes-paralelas.md` §5); o Google depende das credenciais do dono e não pode travar o resto | C-606 |
| **TN-D2** | Google em **mão única** (NutriDebby → Google); ler ocupado/livre do Google fica no backlog | Ler a agenda pede escopo amplo (sensível, verificação) e mexeria nas regras da agenda (EXCLUDE, pedidos, horários livres) | C-602 |
| **TN-D3** | Escopos **`calendar.app.created`** + `openid email`: o app cria a própria agenda e só mexe nela | É o menor escopo que cumpre a função; o NutriDebby nunca vê os outros eventos; facilita a revisão do Google (escolher o escopo mais estreito é exigência da verificação) | RN-621 |
| **TN-D4** | **Uma conexão por consultório**, feita por uma nutricionista; qualquer nutricionista do consultório vê e desconecta | Uma agenda por consultório (C-400 do 23); duas agendas Google com as mesmas consultas confundiriam | §9.4 |
| **TN-D5** | **Sem o nome do paciente por padrão**; título "Consulta" (+ local) | Recomendação do briefing; sem dado pessoal, não há transferência; sigilo profissional | RN-614 |
| **TN-D6** | **Nunca** vão ao Google: nome completo, contato, link da sala, observação, motivos, valores, situação financeira, selo de primeira consulta, dado clínico | Minimização; o link da sala é credencial da consulta do paciente (RN-406 do 23) | RN-614 |
| **TN-D7** | Vão: consultas não canceladas, pedido do 23 como "provisório" e bloqueios como "Horário bloqueado" sem motivo | O valor do Google para a nutricionista é ver os horários ocupados junto da vida pessoal; o motivo do bloqueio pode ser pessoal | RN-613 |
| **TN-D8** | Janela de **30 dias para trás e 365 para frente**; fora dela, o evento sai do Google | Minimização e tabela técnica limitada; o histórico está no NutriDebby | RN-613 |
| **TN-D9** | **Varredura por diferença a cada 2 min**, com hash, em vez de enfileirar em cada caminho que grava a agenda | Pega todos os caminhos (painel, portal, público, link, WhatsApp, exclusão, 23, 26) sem tocar em arquivos disputados; idempotente | RN-616 |
| **TN-D10** | **Id do evento determinístico** (`nd` + origem + uuid) | Evita duplicata numa queda entre a chamada e a gravação | RN-617 |
| **TN-D11** | Guardar **só o refresh token**, selado (AES-256-GCM, finalidade por tenant); access token só em memória; lido num arquivo só | Segredo de longo prazo; a finalidade impede reaproveitar o selo em outro tenant ou uso | RN-638 |
| **TN-D12** | **Desconectar apaga a agenda NutriDebby do Google** e revoga o acesso | Uma agenda que deixa de ser atualizada engana (cancelamentos ficariam); minimização | RN-620 |
| **TN-D13** | Google recusou (token ou agenda apagada) → **"Precisa reconectar"**, e-mail (1 a cada 24 h) e aviso na tela; **não recria** a agenda sozinho | Apagar a agenda no Google pode ser a vontade da nutricionista; recriar seria brigar com ela | RN-619 |
| **TN-D14** | Com o nome ligado, **cada envio com nome é um `exportar`** no Histórico do paciente; ligar e desligar também ficam registrados | LGPD, art. 37 (registro das operações) e art. 18, VII (com quem foi compartilhado); precedente do "Laudo enviado à IA" (Plano 11) | RN-615, RN-632 |
| **TN-D15** | Sem credenciais, a integração aparece **"Indisponível"** e o resto do plano funciona | Molde do WhatsApp sem a Evolution; as credenciais são passo do dono (P-T1) | RN-629 |
| **TN-D16** | Mudanças feitas no Google **não voltam** e são sobrescritas na próxima mudança da origem | Mão única (TN-D2); o texto da tela avisa | RN-618 |
| **TN-D17** | **Recepção sem Google Agenda** (nem ver nem conectar) | A conexão e a escolha do nome são decisões da controladora; matriz fechada do 26 | C-608 |
| **TN-D18** | **Notas sem paciente**; a anotação sobre paciente continua nas notas privadas do atendimento | O briefing manda não duplicar; uma "nota de paciente" nova competiria com a nota privada (`staff_only`, US-016) e com a Observação do cadastro (D3 do 18) | §9.2 |
| **TN-D19** | **Tarefa com paciente** = dado do titular: escrita auditada, listas sem `auditRead` (a tela da tarefa com, TN-D42), cópia do titular, guardada e escondida no bloqueio, apagada na anonimização | Registro administrativo da rotina, como a agenda (P05 D10); aviso para não escrever saúde; o direito de acesso vale para tudo que é do titular (D3 do 18). Se integra o prontuário fica para o CRN-3 (P-T6); a guarda segue a do prontuário até lá (TN-D41) | RN-604, RN-607, RN-612 |
| **TN-D20** | Notas **fora da exportação e da anonimização** (não têm titular), com aviso fixo | Sem `patient_id`, não há a quem entregar nem o que anonimizar; o aviso evita dado de paciente ali | §9.2 |
| **TN-D21** | **Sem lembrete de tarefa** por push ou e-mail na v1 | A nutricionista não tem push; o contador do menu e o cartão do painel inicial (28) bastam; backlog | §2.2 |
| **TN-D22** | Item **"Tarefas" no menu, depois de "Agenda"** (posição por `href`, TN-D55), com contador de atrasadas + hoje; abas "Tarefas · Notas" | O briefing pede menu; tarefas do dia ficam perto da agenda; um item só para as duas coisas não alonga mais o menu (o 26 já o quebra em duas linhas) | §4.1 |
| **TN-D23** | Tarefa com **título, detalhes, prazo (data) e paciente**; sem hora, prioridade, etiqueta ou recorrência | Função mínima do PD-124; YAGNI | RN-601 |
| **TN-D24** | **Seção "Tarefas" no Início da ficha** e "Adicionar > Tarefa" (grupo `outros`) | Registro de seções do 18 feito para isso; uma linha no fim da lista | RN-608 |
| **TN-D25** | **Tarefa para a recepção fica fora** | A recepção nunca vê dado de saúde, e uma tarefa com paciente pode ter; pede lista fechada e decisão própria; backlog | §2.2 |
| **TN-D26** | Formulário em **PDF gerado no worker**, guardado como arquivo do consultório (`formulario_pdf`, sem dono) e **reaproveitado** enquanto o modelo e a marca não mudam (uma linha por formulário) | Briefing; regra 9; reaproveitar evita gerar o mesmo PDF a cada impressão e limita o espaço a um arquivo por modelo | RN-622, RN-623 |
| **TN-D27** | **Três tipos**: Anamnese (cada modelo ativo), Avaliação física (folha fixa gerada das constantes) e Questionário pré-consulta (cada modelo do 27, Fase B) | Briefing; ler as constantes faz a folha acompanhar o Plano 21 sem retrabalho | RN-628, DEP-T9 |
| **TN-D28** | Sempre **em branco**: nada de nome do paciente impresso | Sem dono, o arquivo não entra na exportação nem na anonimização; a linha "Nome:" resolve | RN-625 |
| **TN-D29** | **Rodapé de sigilo** em toda página ("faz parte do prontuário e é sigiloso") | O papel preenchido é prontuário (Res. CFN 594/2017) e sigiloso (Res. 599/2018, art. 20) | RN-625 |
| **TN-D30** | Onde: cartão **"Formulários para imprimir"** no hub de Configurações + botão "Imprimir em branco" no editor do modelo | Os modelos já moram no hub; o botão no modelo é o caminho natural | §4.1 |
| **TN-D31** | **Formulários pela recepção ficam fora** na v1 | Matriz fechada do 26 (RE-D15); modelos de anamnese estão na lista do que a recepção nunca vê (RN-517 do 26); backlog com decisão própria | §2.2 |
| **TN-D32** | **DB360 não entra.** Pela Central de Ajuda pública do Dietbox, o DB360 é "Avaliação corporal por imagens" (fotos do corpo analisadas por IA, ao que tudo indica de um parceiro); não há documentação pública do método | (1) Fotos do corpo são dado de saúde e mandá-las a uma IA de terceiro é suboperador novo (DPA, cl. 10), com custo — contra "sem custo extra"; (2) estimativa de composição corporal por imagem ainda sem validação publicada para a população brasileira, e o nutricionista responde pelo método que usa (Res. CFN 599/2018, art. 39: dever de "analisar criticamente questões técnico-científicas e metodológicas"; para a IA, Res. CFN 856/2026, arts. 34 a 37, a conferir no texto oficial); (3) o Plano 21 já entrega fotos e comparação (US-338, US-339) e bioimpedância digitada, sem IA. Backlog "Avaliação por imagens" só com evidência, provedor sem custo e parecer do advogado e do CRN-3 | §2.2, §10 |
| **TN-D33** | **Texto legal não muda** agora; a política de privacidade com o trecho do Google (exigência do Google para produção) vai à orquestradora | Um texto legal por vez (C-410 do 23) | C-607, P-T3 |
| **TN-D34** | **Nada deste plano vai à IA** | RN-109 (mudar o que sai pede versão nova da autorização); guarda de importação | RN-611, RN-637 |
| **TN-D35** | **API do Google por `fetch`**, sem o pacote `googleapis` | Sem dependência pesada; testes com servidor falso por injeção | RNF-604 |
| **TN-D36** | **Primeiro nome + inicial do sobrenome, do nome de registro**, quando o nome está ligado | Minimização; a agenda usa o nome de registro (D7 do 18, C-408 do 23); nome social fora do painel continua no backlog do 18 | RN-615 |
| **TN-D37** | Consultas de **paciente arquivado** continuam indo ao Google | São consultas marcadas; arquivar não suspende tratamento | RN-635 |
| **TN-D38** | **"Conectar" é link (GET)**, não formulário, e um `<a>` com `classeDoBotao()`, nunca `Link`/`BotaoLink` | CSP `form-action 'self'` barra o redirecionamento de um POST para o Google; `next/link` faria navegação pelo cliente e prefetch, quebrando o redirecionamento externo e gravando o cookie do estado sem clique | C-611 |

### 14.1a Decisões da revisão da spec (17/11/2026; mesmas regras da onda 4)

| ID | Decisão | Porquê | Onde |
|---|---|---|---|
| **TN-D39** | **Todo gatilho novo começa por `NEW.tenant_id IS DISTINCT FROM app_current_tenant()` → `RETURN NEW`, depois `RETURN NEW` para os papéis fora da equipe, e só então os ramos `nutri` e `worker`**; o `NOT FOUND` do paciente continua recusando no ramo `nutri` do próprio tenant; o UPDATE sem mudança passa | O 42501 do gatilho chegaria antes do `WITH CHECK` e quebraria `violaRlsDe` do isolamento; o "conserto" de tirar o `NOT FOUND` viraria fail-open. Com o retorno por tenant primeiro, mover `tenant_id` é recusado pela RLS, então nenhuma tabela nova precisa de `IMUTAVEIS` (que trocaria a prova por qualquer 42501) | §9.1–§9.5 |
| **TN-D40** | **Troca do PDF do formulário:** `salvarArquivo({ …, substitui })`, `registrar` grava só o ponteiro novo, o anterior sai **depois do commit** por `apagarArquivo` com conferência; rede `limparFormulariosOrfaos` | `apagarArquivo` abre o próprio `withTenant`: chamado dentro do `registrar`, a segunda conexão esperaria a primeira (FK `NO ACTION` e cota) e a primeira a segunda no JS — impasse sem detecção, job preso a cada geração | RN-623, RN-627 |
| **TN-D41** | **Tarefas do titular bloqueado: guardadas e escondidas** (como o prontuário) até o CRN-3 responder; **apagadas na anonimização** pelo contexto `worker` (sem função `SECURITY DEFINER`) e por uma **rede diária** para quem já está anonimizado | A Res. CFN 594/2017, art. 4º, manda ao prontuário "informações clínicas e administrativas relacionadas à assistência nutricional": apagar no pedido de exclusão algo que pode ser prontuário é irreversível; guardar sob bloqueio é reversível. A rede fecha a brecha do titular anonimizado pela imagem anterior | RN-612 |
| **TN-D42** | **Abrir a tela de uma tarefa com paciente grava `auditRead`** (entidade `tarefas`); listas, contador e seção da ficha não | "Detalhes" é texto livre e pode ter saúde (R-607); a lista mostra só título, prazo e situação, como a agenda | RN-607 |
| **TN-D43** | **Seção "Tarefas" da ficha com rótulo genérico "Tarefa"**, prazo e situação; o título livre fica na lista e na tela | D14 do 18: a seção devolve só rótulos genéricos; o título de 60 caracteres é texto livre, mostrado sem `auditRead` no Início | RN-608 |
| **TN-D44** | **Conexão e desconexão com estado conferido sob trava:** reconexão só de `reconectar`; o retorno recusa `desconectando`; a desconexão apaga com `WHERE estado = 'desconectando' AND calendario_id = <lido>` sob `FOR UPDATE` antes dos eventos; cada gravação da varredura trava a conexão `FOR SHARE` e confere estado e agenda; `reconectar` só a partir de `ativa`; evento de outra agenda = ausente | Sem isso, uma reconexão no meio da desconexão deixava uma agenda nova no Google sem ninguém atualizar nem revogar, e a varredura em paralelo gravava eventos órfãos ou levava `desconectando` a `reconectar` | RN-616, RN-619, RN-620, RN-621, §9.4 |
| **TN-D45** | **"Conectado por {nome}" lê `user.name` em `conexao.ts`**, filtrando tenant e `app_role = 'nutri'`, e o arquivo entra na lista da regra 1 | Nenhuma guarda de CI pega um leitor novo de `user`; a lista fechada da regra 1 é a proteção | §4.2, §9.7 |
| **TN-D46** | **Formulário com a identificação e a assinatura da nutricionista** (bloco no fim; "CRN: ________" sem CRN; o CRN como está no Perfil) e **"Nome completo"/"Data de nascimento"** do paciente | Res. CFN 594/2017, art. 8º, I (registro em papel: nome, CRN e região, assinatura e carimbo) e art. 4º, § 1º, I; Res. CFN 599/2018, art. 21; com várias nutricionistas (TN-D4), quem atende pode não ser quem está no cabeçalho | RN-625 |
| **TN-D47** | **Aviso do nome em três partes** (risco e sigilo; avisar os pacientes, porque o termo 1.0 não cita o Google; cópias que ficam no Google), **versão do aviso no registro**, e **nunca o nome no pedido `solicitada`** | LGPD, art. 9º, V, e DPA 1.0, cl. 4 (a controladora informa); art. 39 (prova da instrução); art. 6º, III (quem só pediu horário não é paciente acompanhado); precedente do WhatsApp ("prefira um número só do consultório") | RN-615, §6.2 |
| **TN-D48** | **Chave do formulário pelos campos da marca** (`nome_exibicao`, `nome_profissional`, `crn`, `logo_path`), não `tenants.updated_at` | `updated_at` muda com cota de IA, avisos, DPA e agenda: o "Baixar PDF" viraria "Gerar PDF" sem motivo | RN-622 |
| **TN-D49** | **Só modelos usáveis viram formulário** (sem sugestão da IA não aprovada); **`questionario` no CHECK e na FK desde o PR 1** | RN-125: imprimir a sugestão é usá-la; o Plano 27 guarda o questionário em `anamnesis_templates` com `finalidade`, então a Fase B não precisa de migration | RN-627, §9.3 |
| **TN-D50** | **Status `sem_cota`** em `formularios_impressao` | Sem ele, quem falhou por cota via "Não foi possível gerar o PDF." para sempre; precedente `pdfStatus = 'sem_cota'` dos documentos | §9.3, §6.2 |
| **TN-D51** | **Mensagem depois do redirect com o foco na região `role="status"`** (`tabIndex={-1}`), não no h1; botões repetidos com nome acessível "{ação}: {título}" | Leitor de tela e comando por voz; padrão do repo (`gerando-modelos.tsx`, `ConfirmarBotao` com `rotulo`) | §7 |
| **TN-D52** | **A confirmação do nome vale só na transição desligado → ligado** | Com o nome já ligado, salvar sem mudança pedia uma confirmação invisível e dava erro sem sentido | RN-615 |
| **TN-D53** | **Sem estado final guardado na desconexão:** o "apague pelo Google" vai na confirmação e no estado `desconectando`; a tela consulta a situação e mostra "Google Agenda desconectado." quando a linha some | A linha é apagada pelo worker; guardar o aviso pediria uma coluna e uma linha mantida só para isso | RN-620, US-610 |
| **TN-D54** | **E2E e axe do Google por servidor falso** (`e2e/google-falso.ts`, terceiro `webServer` do Playwright) com `GOOGLE_BASE_TESTE`, recusada em produção por `emProducao` | Sem trocar os endereços, o E2E iria ao Google de verdade e o axe só veria "Indisponível"; o CSP não interfere (navegação de topo e chamadas do servidor) | RN-629, PM-T11 |
| **TN-D55** | **`itensDoMenu` acha as âncoras por `href`**; "Tarefas" é `ITEM_TAREFAS`, fora de `ITENS_DO_MENU` | O `slice(0, 4)` de hoje poria "Exames recebidos" antes de "Diários"; por `href`, a ordem vale com "Financeiro" (20) e "Relatórios" (26) | §4.1 |
| **TN-D56** | **Prazo de 120 s por rodada da varredura**, além do teto de 300 chamadas | 300 × 15 s passaria dos 300 s do `expireInSeconds`, com um job por vez por fila | RN-616, RNF-601 |
| **TN-D57** | **Aviso fixo das Notas numa caixa neutra** com os tokens existentes | `Aviso` não tem tipo "info"; o âmbar faria um texto permanente parecer alerta; um token novo pediria os três blocos de tema e o reset de impressão | §7 |
| **TN-D58** | **"Fixar no topo" só no cartão da lista** | Na página da nota, fixar num formulário separado descartaria a edição em silêncio | RN-610 |

### 14.1b Decisões da revisão do plano (17/11/2026; mesmas regras da onda 4)

| ID | Decisão | Porquê | Onde |
|---|---|---|---|
| **TN-D69** (revista) | **Retorno recusado sem `revoke` e sem criar agenda:** o estado da conexão é lido depois da troca do código e antes do `calendars.insert`; na corrida, só a agenda criada naquela requisição é apagada | O `revoke` do Google retira o acesso inteiro da conta: revogar o token recusado derrubaria a conexão ativa da mesma conta (duas abas, conta compartilhada do consultório, outro consultório) | RN-621 |
| **TN-D71** | **Intenção antes do envio:** antes de cada insert ou patch, uma transação curta grava a linha de `google_agenda_eventos` com `conteudo_hash` nulo e, com nome, o `exportar`; o hash vem depois da chamada | Uma queda ou a conexão mudando entre a chamada e a gravação deixava evento órfão no Google (com nome, fora do alcance da RN-636) e uma transferência sem registro (LGPD, arts. 18, VII, e 37); molde do registro de saída do Plano 15 | RN-616, RN-617, RN-632, §9.5 |
| **TN-D72** | **Tarefa de titular bloqueado ou anonimizado não muda nem sai pela sessão `nutri`:** o módulo lê a linha `FOR UPDATE` com a visibilidade; o gatilho recusa o UPDATE e o DELETE pelo `OLD.patient_id`; o `worker` apaga | A TN-D41 guarda sob bloqueio; esconder só na leitura deixava excluir pela URL, ou tirar o paciente e devolver o título à lista sem paciente | RN-604, RN-612, §9.1 |
| **TN-D73** | **Status das consultas pelo módulo do Plano 23** (`STATUS_OCUPA` + `realizada` e `faltou`), com `sincronizar.ts` e `evento.ts` na tabela fechada da R-400; `solicitada` por decisão de rebase | A guarda de grep do 23 quebraria o CI; detectar o CHECK em tempo de execução é frágil | RN-613, §13 |
| **TN-D74** | **Destino "Tarefa" do Adicionar por `{ hrefDoPaciente }`** do Plano 20; sem o 20 "ficha" na `main`, o 29 traz a mesma extensão, idêntica | `{ href }` não interpola o id (`ficha/tipos.ts:28`) | RN-608 |
| **TN-D75** | **Contratos com o Plano 28:** `tarefasDoInicioNaTransacao(tx, fuso, agora)` e as quatro telas novas em `TELAS_DO_PAINEL`, só `nutri` | RN-585 (cartões sobre o `tx` de `lerInicio`) e RN-590 da spec 28; a recepção nunca vê | RN-609, §13 |
| **TN-D76** | **Filtro e legenda "Google Agenda" na agenda não entram** (herdados do 23); backlog com ocupado/livre | Mostrar eventos do Google pede lê-los (TN-D2) | §2.2 |
| **TN-D77** | **Chave do formulário com `cor_primaria`**; `modelo.updated_at` como `toISOString()` de um `Date` do Drizzle no app e no worker | O PDF usa a cor (molde `plano-pdf-job.ts:66`); serializações diferentes fariam a chave nunca bater e o PDF nunca ficar `pronto` | RN-622 |
| **TN-D78** | **O formulário baixa como "documento.pdf"** | `signFileUrl` não recebe nome e `/api/arquivos` fixa o nome de todo PDF (testado); mudar a rota compartilhada (regra 9) por um nome de arquivo não compensa agora; backlog | RN-626 |
| **TN-D79** | **Filas `google-agenda-varredura` (agendada), `google-agenda` (por tenant) e `google-agenda-desconectar`**, declaradas juntas; sem credenciais, `unschedule` e handlers que conferem | Todo nome agendado precisa estar em `QUEUES` (molde `expirar-plano-pdf`); um `schedule` antigo sobrevive à saída das variáveis | RN-616, RN-629 |
| **TN-D80** | **`falhando_desde`** liga na primeira falha temporária e volta a nulo em toda rodada concluída sem falha temporária; o aviso aparece com 6 h | A RN-619 não dizia quando o relógio recomeça | RN-616, RN-619, US-609 |
| **TN-D81** | **T5, T8 e T10 do plano em duas subtarefas cada** | Tamanho de revisão (molde TN-D62) | plano |
| **TN-D82** | **Reconexão com outra conta Google desliga o nome** (`recordAudit` `enviar_nome:desligado:outra-conta`), renova `conectado_em` e a tela avisa que a agenda antiga ficou na conta anterior | A confirmação do nome (art. 39; aviso da TN-D47) foi dada para a outra conta; texto ao `normas-cfn-lgpd` na T8b | RN-615, RN-620, §9.4 |
| **TN-D83** | **Folha de avaliação com o Plano 21:** circunferências por grupo e lado, as 9 dobras, diâmetros do punho e do fêmur e altura do joelho; sem bioimpedância | São medidas manuais da mesma consulta; a bioimpedância é leitura do aparelho, digitada do laudo (P-T4 confere com a Debby) | RN-628 |
| **TN-D84** | **Suspensão do consultório e saída da nutricionista que conectou: sem desconexão automática**; runbook e guia orientam desconectar (qualquer nutricionista do consultório pode, TN-D4); P-T2 (d) | Apagar a agenda no Google é irreversível e a suspensão pode ser revertida; a suspensão já para o envio (RN-630) | RN-630, §14.2 |
| **TN-D85** | **Access token renovado fora de transação:** `accessToken(db, tenantId, …)` lê o selado num `withTenant` curto e chama o Google depois | RN-616: nenhuma transação aberta durante uma chamada HTTP | §4.2 |

### 14.2 Pendências externas ★ (não travam a v1)

| ID | Pendência | Com quem | O que destrava |
|---|---|---|---|
| **P-T1** | **Projeto no Google Cloud** (gratuito): (a) criar o projeto e ativar a "Google Calendar API"; (b) tela de consentimento OAuth, tipo **Externo**, nome "NutriDebby", e-mail de suporte, domínio do app autorizado, link da política de privacidade e dos termos; (c) escopos `openid`, `email`, `…/auth/calendar.app.created` — **conferir no console se o escopo aparece como sensível**; se sim, pedir a verificação (gratuita); (d) publicar o app ("Em produção"): em "Teste" o refresh token vence em 7 dias; (e) criar o cliente OAuth "Aplicativo da Web" com o URI de redirecionamento `https://{domínio do app}/api/painel/google-agenda/retorno` (e o de homologação, se houver); (f) pôr `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET` no Easypanel, no app **e** no worker (regra 1 do servidor), sem colar os valores em chat | **Dono** | PR 3 em produção (o PR 3 entra com "Indisponível" sem isso) |
| **P-T2** | Com o nome ligado: (a) qual a base legal para mandar o nome ao Google — o art. 11, II, "f" (tutela da saúde por profissional) cobre agenda pessoal?; (b) o Google é fornecedor da própria controladora, numa conta pessoal ou Workspace — com qual inciso do art. 33 (cláusulas-padrão da ANPD, Res. 19/2024)?; (c) a opção espera o termo do paciente 1.1 ou pede consentimento do paciente, como o WhatsApp?; (d) se o NutriDebby, ao enviar ao Google da controladora, precisa citar o Google no DPA, e se a suspensão ou o fim do contrato devem desconectar a agenda Google (TN-D84); (e) sem o nome, confirmar que o id pseudônimo da consulta não é transferência de dado pessoal | Advogado (E-09) | Manter ou mudar o aviso do nome |
| **P-T3** | Trecho da política de privacidade sobre o Google (uso limitado, sem venda, sem publicidade, só a agenda criada) e menção no termo do paciente 1.1 | Orquestradora + advogado | Exigência do Google para produção |
| **P-T4** | Conferir a folha de avaliação física (ordem e campos) | Debby | Ajuste de layout, sem mudar o banco |
| **P-T5** | Se o DB360 voltar a ser pedido: evidência do método, provedor e custo | Dono | Reabrir a TN-D32 |
| **P-T6** | Consulta ao CRN-3: (a) a tarefa ligada a paciente integra o prontuário (Res. CFN 594/2017, arts. 1º e 4º)? (b) a anamnese em papel preenchida pelo próprio paciente vale como registro (art. 2º: "feito pelo nutricionista") ou precisa da conferência e da assinatura da nutricionista? (c) o primeiro nome na agenda Google pessoal fere o sigilo (Res. CFN 599/2018, art. 20, I: "impedir o manuseio… por pessoas não obrigadas ao mesmo compromisso")? | Orquestradora → CRN-3 | (a) "não": apagar as tarefas já no pedido de exclusão (`atenderPedidoExclusao`, **antes** do UPDATE para `bloqueado`: depois dele, o gatilho recusa o DELETE da sessão `nutri`, TN-D72); "sim": rever a exclusão livre (RN-603). (c) rever o aviso ou a opção |

---

## 15. Pontos para o plano (PM)

| ID | Ponto |
|---|---|
| PM-T1 | T1: reconferir os branches da §13 e a `main`; listar `stored_files_tipo_valido` da `main` do momento |
| PM-T2 | Ordem de tarefas sugerida: T1 banco (gerada + custom + guardas + isolamento, revisor-rls); T2 módulo de tarefas; T3 telas de Tarefas e menu; T4 Notas; T5 seção da ficha, exportação e anonimização; T6 formulários (módulo, renderizador, job, guarda de grafo); T7 tela de formulários e botão no modelo; T8 Google: OAuth, token, conexão e tela; T9 Google: evento, API e varredura; T10 Google: recusas, desconexão, e-mail; T11 ajuda, manuais e fechamento. 8–12 tarefas |
| PM-T3 | Conferir `app_enable_patient_rls` com `patient_id` nulo (a linha sem paciente fica invisível a toda sessão de paciente, e o `WITH CHECK` não aceita o paciente gravando) |
| PM-T4 | ✅ Resolvido na revisão: `formularios_impressao` fora de `COM_MAE` (fábrica `avaliacao_fisica` sem mãe, `on conflict do nothing`); `anamnesis_templates` já está em `ULTIMAS` (§9.3) |
| PM-T5 | Servidor falso do Google nos testes (rotas `token`, `revoke`, `calendars`, `events`) com `fetch` injetado; nenhum teste fala com o Google de verdade |
| PM-T6 | Testes da varredura: inserir, mudar, cancelar, remarcar (portal), pedido do 23, bloqueio criado e apagado, janela, nome ligado e desligado, paciente bloqueado e anonimizado, 409, 404/410, 429, `invalid_grant`, agenda apagada, teto de 300 chamadas, tenant suspenso |
| PM-T7 | Teste das chaves de `montarEvento` com e sem o 23 (sem `link_sala`, sem `link_online`) e do corpo enviado (CS-600) |
| PM-T8 | `env.ts`: as duas variáveis juntas ou nenhuma; mensagem do Zod sem o valor |
| PM-T9 | Fase B do questionário: só com o 27 na `main`; o CHECK e a FK já estão no PR 1 (TN-D49); falta `listarFormularios` com a função de modelos de questionário do 27 e o teste |
| PM-T10 | Guia do manual guiado: `tarefas` (lista, nova tarefa, notas), `formularios`, `google-agenda`; `SEM_AJUDA` e `padrao` na tarefa que cria cada página (`conteudo.test.ts`) |
| PM-T11 | E2E: tarefa da ficha até a lista e conclusão; nota; formulário gerado e baixado (com o worker do E2E); Google com o servidor falso (`GOOGLE_BASE_TESTE`, TN-D54: conectar, envio, nome, reconectar, desconectar) e o axe nos estados da RNF-605 |
| PM-T12 | Revisores por tarefa: `revisor-rls` (T1, T5, T9), `normas-cfn-lgpd` (T5, T8, T10, textos do aviso do nome), `revisor-interface` (T3, T4, T7, T8), `guardiao-manual` (T11) |
| PM-T13 | Manual técnico: cap. 02 (cinco tabelas, gatilhos na ordem tenant → papel → regras, tarefas apagadas na anonimização e na rede diária), cap. 05 (tarefas, Google, formulários), cap. 06 (filas novas, segredos do Google, variáveis); cap. 03 (OAuth, cookie `__Host-nd-google`, leitor novo de `user`), cap. 07 (guardas novas, servidor falso do Google, bloco de IP `10.9.29.100`–`.149`), cap. 08 (falha do Google, reconexão, suspensão); README (glossário: "agenda NutriDebby no Google"; divergências spec × código, como "documento.pdf") |
| PM-T14 | Avisar as sessões do 26 (funções e rotas), do 27 (FK do questionário) e do 28 (contrato `tarefasDoInicio`) pela orquestradora |

---

## 16. Referências

- Briefing: `/home/deploy/servidor/projetos/.sessoes/onda4-briefing.md` (Plano 29).
- Código (`main` 07756c4): `src/db/schema/agenda.ts`, `pacientes.ts`, `platform.ts`, `auth.ts`; `src/db/tenant.ts`;
  `src/db/rls-guard.ts`; `src/lib/crypto.ts`; `src/lib/csp.ts`; `src/env.ts`; `src/jobs/queues.ts`; `src/worker/index.ts`;
  `src/modules/plano-alimentar/plano-pdf-job.ts`; `src/modules/plataforma/armazenamento.ts`, `audit.ts`;
  `src/modules/pacientes/anamnese-tipos.ts`, `antropometria-constantes.ts`, `lgpd.ts`, `exportacao-job.ts`;
  `src/modules/ficha/secoes/index.ts`, `tipos.ts`; `src/modules/agenda/aviso-nutri.ts`; `src/app/painel/navegacao.ts`;
  `src/app/painel/configuracoes/page.tsx`.
- Specs: Plano 18 (`main`), 21 (`nutridebby-21`), 23 (`nutridebby-23`), 25 (`nutridebby-25`), 26 (`nutridebby-26`).
- Google: escopos da API do Google Agenda (https://developers.google.com/workspace/calendar/api/auth); verificação de
  escopos sensíveis (https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).
- DB360 (pesquisa pública de 17/11/2026): Central de Ajuda do Dietbox, índice com "FAQ DB 360 - Avaliação corporal por
  imagens" e "Como utilizar o DB 360?" (https://dietbox.productfruits.help/pt/article/video-google-agenda-no-dietbox-premium);
  app "Captura de Fotos - IA" (Shaped 3D LTDA), "captura de fotos para avaliação de composição corporal por IA"
  (https://apps.apple.com/app/id1661193928) — ligação com o DB360 **não confirmada**; dissertação da UFMS sobre
  escaneamento 3D × bioimpedância, que aponta a falta de estudos com a população brasileira.

---

## 17. Revisão da spec (17/11/2026)

Painel de revisão sobre a v0.1: `revisor-rls` (0 Critical, 5 Important, 13 Minor), `normas-cfn-lgpd` (0 Critical, 3
Important, 8 Minor) e `revisor-interface` (0 Critical, 17 Important, 12 Minor). Cada achado foi conferido no código do
worktree `nutridebby-29` (`main` 07756c4). Uma linha por achado; "Entrou" diz onde.

### 17.1 `revisor-rls`

| Achado | Conferido no código | Situação |
|---|---|---|
| I1 — `apagarArquivo` dentro do `registrar` trava o worker | `armazenamento.ts:217-247`: `apagarArquivo` abre o próprio `withTenant(ctx, …, db)`; `salvarArquivo` já aceita `substitui` (`:83`) | **Entrou**: RN-623, RN-627, regra 9 da §9.7 (TN-D40) |
| I2 — tarefa "não é prontuário" mas só escondida no bloqueio; brecha do anonimizado pela imagem antiga | `lgpd.ts:113-226` apaga lembretes, push e acessos no pedido; `anonimizarVencidos` apaga `iaTarefas`/`lembretesRotina` pelo `worker` (`:596-609`) | **Entrou em parte** (TN-D41): rede diária `apagarTarefasDosAnonimizados`, DELETE pelo `worker` em `anonimizarVencidos`, sem `SECURITY DEFINER`. **Descartado:** apagar já no pedido de exclusão — a revisão normativa (I-3) mostrou que a Res. CFN 594/2017, art. 4º, pode pôr a tarefa no prontuário; apagar é irreversível, guardar sob bloqueio não. Fica condicionado à resposta do CRN-3 (P-T6 a) |
| I3 — 42501 do gatilho antes do `WITH CHECK` quebra `violaRlsDe` | `test/isolamento.test.ts:379-383` (`violaRlsDe`), `:187` (`PAPEL_DA_FABRICA`), `:358-376` (`COM_MAE` com `lembretes_rotina_envios`), 0123 `:46-55` (ordem dos ramos e `IS DISTINCT FROM`) | **Entrou** (TN-D39): ordem tenant → papel → regras em todos os gatilhos, `PAPEL_DA_FABRICA` de `google_agenda_eventos`, UPDATE sem mudança passa. **Em parte:** `google_agenda_conexoes` e `formularios_impressao` **não** vão para `IMUTAVEIS` — com o retorno por tenant primeiro, mover `tenant_id` cai na RLS, e `IMUTAVEIS` trocaria `violaRls` por qualquer 42501 (prova mais fraca; mesma escolha do Plano 23, RLS-09) |
| I4 — `user.name` em `conexao.ts` fora da regra 1 | `grep from(user)`: 16 leitores, nenhum em módulo do Google; `audit.ts:195` lê nomes de atores | **Entrou** (TN-D45): frase da regra 1 na §9.7 |
| I5 — conexão e desconexão sem estado sob trava | — (desenho) | **Entrou** (TN-D44): RN-616, RN-619, RN-620, RN-621, §9.4, §4.3 |
| Minor 1 — `concluida_em` pelo banco | 0123 grava `criado_por`/`cancelado_em` pelo gatilho | **Entrou**: RN-602, §9.1 |
| Minor 2 — troca de paciente sem registro no titular antigo | `audit_row_change` grava `NEW.patient_id` | **Entrou**: RN-604, regra 8 |
| Minor 3 — `auditRead` na tela da tarefa | — | **Entrou** (TN-D42): RN-607 |
| Minor 4 — `formularios_impressao` fora de `COM_MAE` | `ULTIMAS` já tem `anamnesis_templates` (`:263`) | **Entrou**: §9.3, PM-T4 |
| Minor 5 — chave com `tenants.updated_at` | — | **Entrou** (TN-D48) |
| Minor 6 — modelos da IA não aprovados | `anamnese.ts:24,47` (`usavel`, `listarModelosUsaveis`) | **Entrou** (TN-D49) |
| Minor 7 — worker não leva `reconectar` → `ativa`; `patientId` no título das notas | — | **Entrou**: §3, RN-619, §9.4, §9.2 |
| Minor 8 — semente do E2E apaga conexão e eventos | `scripts/e2e-seed.ts` recria o `user` | **Entrou**: §9.7 |
| Minor 9 — `gravarConexao` fora de `token.ts` | — | **Entrou**: `gravarConexaoComToken` em `token.ts` (§4.2) |
| Minor 10 — 300 × 15 s passa dos 300 s | — | **Entrou** (TN-D56) |
| Minor 11 — `GRANT` de `app_anonimizar_tarefas` | — | **Sem objeto**: a função saiu (TN-D41) |
| Minor 12 — mesma conta Google em dois consultórios | — | **Entrou**: RN-620, `MSG_GOOGLE.desconectar` |
| Minor 13 — `contarTarefasDoDia` na sessão `recepcao` | `layout.tsx:27-36` | **Entrou**: RN-600, §4.1 |

### 17.2 `normas-cfn-lgpd`

| Achado | Conferido | Situação |
|---|---|---|
| I-1 — o paciente não sabe que o nome vai ao Google | `termo-paciente-textos.ts:18-19` (lista de empresas; "O servidor fica no Brasil"); `dpa.ts:34` (cl. 4) | **Entrou** (TN-D47): `avisoNome` (2º parágrafo), §10 "Termo do paciente", P-T2 (a)–(c) |
| I-2 — formulário sem identificação e assinatura da nutricionista | — | **Entrou** (TN-D46): RN-625, US-603, `MSG_FORMULARIOS.cabecalho`/`assinatura`/`pdfNome`; P-T6 (b) |
| I-3 — a citação de "tarefa não é prontuário" não sustenta | Res. CFN 594/2017, arts. 1º, 3º e 4º | **Entrou**: texto da §10, TN-D19, P-T6 (a); e mudou o tratamento do bloqueio (TN-D41) |
| M-1 — "não há transferência" como certeza | — | **Entrou**: §10, P-T2 (e) |
| M-2 — nomear a empresa nos compartilhamentos | — | **Entrou**: RN-631, US-612 |
| M-3 — nome no pedido `solicitada` | — | **Entrou**: RN-615, US-607 |
| M-4 — cópias no Google | — | **Entrou**: `avisoNome` (3º parágrafo) |
| M-5 — versão do aviso | — | **Entrou**: `AVISO_NOME_VERSAO`, RN-615 |
| M-6 — CRN duplicado | `plano-pdf.tsx:45` imprime `{crn}` sozinho | **Entrou**: RN-625 |
| M-7 — vigência do Código de Ética | — | **Entrou**: §10 |
| M-8 — fontes da TN-D32 e da guarda do papel | — | **Entrou**: TN-D32, §10 "Formulários" |

### 17.3 `revisor-interface`

| Achado | Conferido no código | Situação |
|---|---|---|
| I1 — `Aviso` "info" não existe | `src/components/ui/aviso.tsx:13` (`erro`, `aviso`, `ok`) | **Entrou** (TN-D57), opção (a) |
| I2 — "Tarefas" no índice 3 quebra "Exames recebidos" | `navegacao.ts:20` (`slice(0, 4)`) | **Entrou** (TN-D55), §4.1 |
| I3 — contador velho | `layout.tsx:28-32` | **Entrou**: RN-606, §4.1 |
| I4 — manual guiado incompleto | `conteudo.ts`: `configuracoes` v8 com `padrao` `^/painel/configuracoes(/.*)?$` (`:346-348`), `boas-vindas` v3, `inicio-paciente` v2, `modelos` v2; `GUIAS.find` pega o primeiro; `TSX_FORA` sem os módulos novos (`conteudo.test.ts:13`) | **Entrou**: §4.2 (guias antes de `configuracoes`; versões; `TSX_FORA`); detalhado no plano |
| I5 — axe das telas novas | `e2e/painel-rotas.ts:2-5` (`IdsDoPainel`), `rotas-axe.test.ts` | **Entrou**: RNF-605, §4.2 |
| I6 — seção da ficha diferente do componente | `ficha/textos.ts:41-47` ("{título} ({n})", "Nenhum registro ainda.", "Ver todos"); `ficha/tipos.ts` (D14, `resumo` sem `noApp`) | **Entrou** (TN-D43): RN-608, US-601, §7. **Descartado:** trocar o título do diálogo "Adicionar ao prontuário" — é do Plano 18 e já abriga o Financeiro (grupo `outros`, precedente em `tipos.ts:30`) |
| I7 — modelo da IA não aprovado | `anamnese.ts:47` | **Entrou** (TN-D49) |
| I8 — chave com `updated_at` | — | **Entrou** (TN-D48) |
| I9 — polling para antes do pior caso | `atualizar-enquanto.tsx` (3 s, 20 ciclos) | **Entrou**: §7, US-603 |
| I10 — cota sem dado | `documentos/[docId]/page.tsx:166` (`sem_cota`) | **Entrou** (TN-D50) |
| I11 — `Link`/`BotaoLink` no "Conectar" | `botao.tsx:1,21` (`next/link`) | **Entrou**: C-611, TN-D38 |
| I12 — "Salvar" com o nome já ligado | — | **Entrou** (TN-D52) |
| I13 — mensagem final e progresso da desconexão; 4º erro | — | **Entrou**: (a) TN-D53 (sem coluna); (b) `AtualizarConexao` e rota de situação; (c) códigos `falha` e `ocupado` |
| I14 — foco no h1 depois do redirect | — | **Entrou** (TN-D51), §7 |
| I15 — botões repetidos sem nome acessível | `confirmar-botao.tsx:6` (`rotulo`) | **Entrou** (TN-D51), §6.2 |
| I16 — aviso de saúde só nos detalhes | — | **Entrou**: `ajudaTitulo`; aviso das notas no formulário |
| I17 — E2E do Google inviável como descrito | `playwright.config.ts:21-36` (app + worker), `env.ts:145` (`emProducao`) | **Entrou** (TN-D54) |
| Minor 1 — "Nota criada." e fixar | — | **Entrou** |
| Minor 2 — fixar descarta a edição | — | **Entrou** (TN-D58) |
| Minor 3 — limite das fixadas visível | — | **Entrou** |
| Minor 4 — `line-clamp-3 break-words` | — | **Entrou** |
| Minor 5 — limites e corte do `maxLength` | — | **Entrou em parte**: o erro do prazo diz os anos e as ajudas dizem os limites; **sem** contador de caracteres ao vivo (componente cliente novo em quatro campos para um limite que a ajuda já diz) |
| Minor 6 — `<select>` até 300 | `agenda/nova/page.tsx` lista todos | **Entrou**: sem teto; `?paciente=` inválido sem seleção |
| Minor 7 — paginação | — | **Entrou**: §4.1, `MSG_TAREFAS.paginacao` |
| Minor 8 — "Tarefa não encontrada." | — | **Entrou** |
| Minor 9 — número do menu × aba "Abertas" | — | **Entrou em parte**: o menu continua abrindo "Abertas" (as contadas ficam no topo pela ordem de prazo) e a tela diz isso (`ordemAbertas`); **descartado** abrir num filtro só de atrasadas + hoje, que seria um quinto filtro |
| Minor 10 — erro "recusado" sem saída | — | **Entrou** |
| Minor 11 — botão do e-mail; agenda antiga de outra nutricionista | — | **Entrou** |
| Minor 12 — nome do local com nome de paciente; cartão do hub | — | **Entrou** o texto `MSG_GOOGLE.local`. **Descartado:** mudar o cartão do hub quando "Indisponível" — o cartão descreve a função e a tela explica a indisponibilidade |
| Observação — caixas reais no PDF | — | **Entrou**: §7 (P-T4 confere) |

### 17.4 Revisão do plano (17/11/2026)

Painel sobre o plano: `revisor-rls` (0 Critical, 3 Important, 11 Minor) e crítica de completude (0 Critical, 11 Important,
18 Minor). Cada achado foi conferido no código do worktree `nutridebby-29` (`main` 07756c4) e nos worktrees e branches
dos Planos 20, 21, 23 e 28. A tabela achado → mudança, com os descartes e o porquê, está no plano ("Revisão do plano").
O que mudou nesta spec: CS-601; §2.1 (TN-07); §2.2 (filtro do Google, tarefas do Dietbox); §4.1–§4.3; US-601, US-603,
US-606, US-609; RN-604, RN-608, RN-609, RN-612, RN-613, RN-615, RN-616, RN-619 a RN-623, RN-626 a RN-629, RN-632;
§6.2 (textos que faltavam); §9.1, §9.3, §9.4, §9.5, §9.7; §13; §14.1b (TN-D69 revista, TN-D71 a TN-D85); §14.2
(P-T2 d, P-T6 a); §15 (PM-T13). Descartado em parte: revogar o token no retorno recusado quando o e-mail difere
(I3 do `revisor-rls`) — a mesma conta pode estar conectada em outro consultório, então nenhum retorno recusado revoga
(TN-D69).
