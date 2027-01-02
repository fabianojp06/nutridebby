# 5. Agenda, notificações, portal do paciente, conteúdos e interface

Este capítulo cobre o que o paciente vê e o que chega até ele: a agenda, a página pública de agendamento, o motor de
notificações e os três canais, o portal do paciente (PWA), a biblioteca de conteúdos, a interface do painel e o manual
guiado. A base (RLS, `withTenant`, auditoria, arquivos) está nos capítulos anteriores ([cap. 2](02-banco-de-dados.md),
[§4.1.3](04-modulos-clinicos.md#413-armazenamento-com-cota-e-url-assinada-rn-18-regra-9-do-claudemd)). Aqui ela é citada só onde muda o
comportamento.

Convenções do capítulo:

- **Px Dy** = decisão `Dy` do Plano `x` (`docs/superpowers/plans/`). Exemplo: P05 D9 é a D9 do Plano 05.
- **RN-xx, RNF-xx, INT-xx, US-xxx** = itens da spec (`docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md` e
  `…-mvp-historias.md`).
- Caminhos são relativos à raiz do repositório. Quando a afirmação vem de uma função, ela é citada pelo nome.
- Variáveis de ambiente aparecem só pelo nome. Nenhum valor de segredo está neste documento.

---

## 5.0 Mapa dos módulos

| Módulo | Pasta | Responsabilidade | Plano |
|---|---|---|---|
| Agenda | `src/modules/agenda/` | Fuso, regras e bloqueios, horários livres, consultas, cancelamento, link assinado, página pública, limites por IP, presença, Início do painel; locais de atendimento, visões, filtros e impressão (§5.11) | P05 (e P08 para o Início; P23 para os locais e as visões) |
| Notificações | `src/modules/notificacoes/` | Planejamento e envio (e-mail, WhatsApp, push), textos, cota, webhook do WhatsApp | P05 (P06 e P07 acrescentam tipos) |
| Portal | `src/modules/portal/` + `src/lib/paciente-session.ts` | Vínculos da conta, acesso diário, plano, diário (e as respostas à refeição do plano), evolução, lista de compras, pedidos do titular, inscrição de push, conteúdos do paciente, mural e faixa de Hoje (`hoje.ts`, `faixaDeHoje`), Jornada | P06 (P07 para conteúdos; P16 para o mural, as respostas e a Jornada; P08-13 para a faixa de Hoje) |
| Lembretes de rotina | `src/modules/lembretes/` + `src/modules/notificacoes/push-dispositivos.ts` | Configuração por paciente (equipe e paciente), plano do dia (slots, fusão, teto), envio por push no job `lembretes-rotina` (§5.3.9) | P17 |
| Conteúdo | `src/modules/conteudo/` | Vídeo, oEmbed, capa, markdown, receitas, audiência, aviso, métricas, LGPD do titular | P07 |
| Ajuda | `src/modules/ajuda/conteudo.ts`, `src/modules/ajuda/portal.ts`, `src/modules/ajuda/precisa-do-guia.ts` (P08-13) | Texto dos tours e do manual do painel (`GUIAS`) e o guia do portal (`GUIA_PORTAL`, `AVISO_PORTAL`) | P08 (P16 para o portal) |
| Tema | `src/lib/tema/`, `src/app/globals.css`, `src/components/ui/` | Tokens de cor, contraste, cor da marca no escuro, cor da faixa do portal, componentes base | P08 (P16 para o portal) |
| Relatórios | `src/modules/relatorios/` + `src/app/painel/relatorios/`, `src/app/api/painel/relatorios/csv/` | Seis seções agregadas no SQL (pacientes, atendimentos, planos, agenda, financeiro, ranking), período, quem vê cada seção, CSV, impressão e o `exportar` na transação da leitura (§5.11) | P26 (PR 1) |

A spec registra a divisão em dois módulos (`agenda` e `notificacoes`) porque o motor de envio também serve o convite do
paciente (US-010) — desvio do §4.1 listado no Plano 05 ("Desvios conscientes da spec").

```mermaid
flowchart LR
  subgraph Navegador
    P["Paciente (PWA /p)"]
    V["Visitante (/n/slug, /consulta/token)"]
    N["Nutricionista (/painel)"]
  end
  subgraph nutri_app["nutri_app (Next.js)"]
    PG["Páginas e Server Actions"]
    API["Route Handlers /api/*"]
    WH["/api/webhooks/whatsapp"]
  end
  subgraph nutri_worker["nutri_worker (pg-boss)"]
    NT["fila notificacoes (cron 1 min)"]
    LR["fila lembretes-rotina (cron 1 min)"]
    WE["fila whatsapp-evento"]
    DF["fila diario-foto"]
  end
  DB[("nutri_db: PostgreSQL 16 + RLS + fila pg-boss")]
  EVO["nutri_evolution (Evolution API)"]
  RS["Resend / Mailpit"]
  PS["Serviços de push (FCM, Mozilla, Apple, Windows)"]
  P --> PG & API
  V --> PG & API
  N --> PG & API
  PG & API --> DB
  NT --> RS & EVO & PS
  LR --> PS
  EVO -- "JWT por instância" --> WH --> DB
  DB --> NT & WE & DF & LR
```

---

## 5.1 Agenda

### 5.1.1 Fuso horário (RN-06, P05 D8)

Tudo é gravado em UTC (`timestamptz`). Calendário, horário silencioso, virada do mês da cota e textos usam
`tenants.fuso` (padrão `America/Sao_Paulo`). As funções ficam em `src/modules/agenda/fuso.ts`, só com `Intl`, sem
biblioteca (P05, "Global Constraints").

| Função | O que faz |
|---|---|
| `partesNoFuso(instante, fuso)` | Data, hora, dia da semana e minutos desde 00:00 no fuso |
| `paraInstante(data, hora, fuso)` | Data + hora locais → instante. Hora inexistente (início do horário de verão) → `null`; hora repetida → a primeira ocorrência (D8) |
| `inicioDoDia`, `inicioDoMes`, `inicioDoMesSeguinte` | Limites de dia e de mês civil no fuso (usados na cota, RN-09, e na taxa de faltas) |
| `formatarQuando`, `quandoComFuso`, `rotuloDoFuso` | "sex., 16/10/2026 às 14:00 (horário de Brasília)". Mensagens ao paciente sempre levam a sigla |
| `dataDaAgendaValida(data, hoje)` | Data existe e fica entre 1900 e hoje + 5 anos (`ANOS_FUTUROS_AGENDA`). Sem o teto, `9999-12-31` virava 500 |

Regra para quem estende: nunca use `new Date().getHours()` ou `getDate()` no servidor (UTC). Use `partesNoFuso`.

### 5.1.2 Horários de atendimento e bloqueios (US-030)

Tabelas `availability_rules` e `availability_blocks` (migrations `drizzle/0048_agenda_disponibilidade.sql` e
`0049_rls_agenda_disponibilidade.sql`). Ambas são `staff_only`: a sessão de paciente não lê nem as próprias linhas
(`STAFF_ONLY` em `src/db/rls-guard.ts`; o motivo do bloqueio pode ser pessoal). O contexto `publico` lê as duas
(`PUBLICO_LIBERADO`, comando `select`).

Regras de validação (`src/modules/agenda/disponibilidade.ts`, `validarRegra`, `criarRegra`, `criarBloqueio`;
constantes em `src/modules/agenda/constantes.ts`):

| Item | Limite | Mensagem |
|---|---|---|
| Duração da regra | 15 a 240 min (`DURACAO_MIN`, `DURACAO_MAX`) | "A duração deve ser de 15 a 240 minutos" |
| Regras por tenant | 60 (`MAX_REGRAS`, Plano 23; cada metade do par presencial + videoconferência conta) | "Você chegou ao limite de 60 horários. Apague um antes de criar outro." |
| Sobreposição no mesmo dia | proibida **no mesmo local** desde o Plano 23 (§5.11.2), conferida sob `pg_advisory_xact_lock('agenda-regras', tenant)` | "Este horário se sobrepõe a outro do mesmo dia." |
| Bloqueio | até 366 dias; motivo até 120 caracteres | "O bloqueio pode ter no máximo 366 dias" |
| Bloqueio sem hora | dias inteiros no fuso (00:00 do primeiro até 00:00 do dia seguinte ao último) | — |

### 5.1.3 Horários livres (RN-03, P05 D11)

RN-03: horários livres = regras − bloqueios − consultas não canceladas.

- `gerarHorarios` (`src/modules/agenda/horarios.ts`) é pura. Para cada dia da janela e cada regra do dia da semana,
  gera horários de `duracaoMin` a partir do início, enquanto couberem até o fim. Pula a hora local inexistente. Usa
  intervalos semiabertos `[início, fim)` (`sobrepoe`), como o `EXCLUDE` do banco.
- Plano 23: cada regra vale num local (`regraNoLocal`, RN-410a) e cada horário leva o `localId`; o `link_online_padrao` e o
  `modalidadesDa` saíram (§5.11.2).
- `horariosLivres` (`src/modules/agenda/consultas.ts`) roda no contexto **`publico`** do `withTenant`: lê regras,
  bloqueios e só `id`/`inicio`/`fim` das consultas não canceladas. Devolve só intervalos. Usa uma margem de 8 h depois
  do fim da janela para pegar bloqueio ou consulta que cruza o último horário.
- `horariosParaPaciente` (`src/modules/agenda/agendamento-paciente.ts`) aplica a janela do paciente: de agora +
  `tenants.antecedencia_min_h` (padrão 12 h) até agora + 60 dias (`JANELA_PACIENTE_DIAS`).
- `escolherHorario` confere que o horário pedido é **exatamente** um horário livre oferecido agora (início e
  local, desde o Plano 23; antes, a modalidade). Qualquer outra coisa vira "Esse horário não está mais disponível. Escolha outro.".

**Por que o contexto `publico`.** O paciente não pode ler regras, bloqueios nem consultas de outros. Os horários livres
precisam de tudo isso. A solução foi um papel sem ator, com leitura negada por padrão no banco e liberada tabela a
tabela (P05 D11; detalhes em 5.2.1). Assim, mesmo um erro no código não devolve dado de outro paciente.

**Regra de conexão (P05, "Global Constraints").** `horariosLivres` e `escolherHorario` abrem a própria transação.
Chame-as **antes** de abrir a transação da gravação, nunca dentro. O pool tem `max: 10`; dez pedidos com duas conexões
cada travam o app. Dentro da transação, quem revalida o horário é o `EXCLUDE`.

### 5.1.4 Tabela `appointments` e o `EXCLUDE` (P05 D9)

Migrations `drizzle/0050_consultas.sql` (tabela) e `0051_rls_consultas.sql` (RLS e restrição).

| Coluna | Observação |
|---|---|
| `inicio`, `fim` | `timestamptz`. A spec previa `periodo tstzrange`; o Drizzle não tem o tipo, então a faixa é expressão da restrição (desvio registrado no P05) |
| `modalidade` | `presencial`/`online`. CHECK `appointments_link_online`: online exige `https://…` até 500 caracteres; presencial sem link |
| `status` | `agendada`, `confirmada`, `cancelada`, `realizada`, `faltou` |
| `origem` | `nutri`/`paciente` (a página pública grava `paciente`) |
| `confirmada_via` | `whatsapp`/`link` (o portal também grava `link`, P06 D19) |
| `cancelado_por` | `nutri`/`paciente`/`sistema` (`sistema` desde a migration `0067`: pedido de exclusão atendido) |
| `motivo_cancelamento` | até 300 caracteres; só a nutricionista lê o que ela escreveu (`motivoDoCancelamentoDaNutri`) |
| `pedido_remarcacao_em`, `remarcada_de`, `cancelada_em`, `presenca_em` | estado do fluxo |

CHECKs relevantes de `0050`: `appointments_periodo_valido` (`fim > inicio` e no máximo 8 horas),
`appointments_cancelamento_completo` (cancelada ⇔ `cancelado_por` e `cancelada_em` preenchidos).

A restrição que impede sobreposição:

```sql
ALTER TABLE appointments ADD CONSTRAINT appointments_sem_sobreposicao
  EXCLUDE USING gist (tenant_id WITH =, tstzrange(inicio, fim, '[)') WITH &&) WHERE (status <> 'cancelada');
```

- `'[)'`: terminar às 10:00 e começar às 10:00 não é sobreposição.
- `realizada` e `faltou` continuam ocupando o horário.
- O `=` do uuid no GiST vem da extensão `btree_gist` (migration `0000`).
- A restrição vale **acima da RLS**. Dois pacientes que não se veem disputam o mesmo horário; o banco decide.

Tratamento de erro (`src/modules/agenda/consultas.ts`):

| Situação | Tratamento |
|---|---|
| 23P01 (violação do `EXCLUDE`) | `ehSobreposicao(e)`. Paciente: "Esse horário acabou de ser ocupado. Escolha outro.". Nutricionista: `comoConflito` relê numa transação nova e devolve "Conflito com a consulta de {nome} às HH:MM" |
| 40P01 (deadlock) | `repetirSeDeadlock` repete a operação inteira **uma vez**. O Postgres insere no índice GiST antes de procurar conflitos; duas gravações simultâneas podem esperar uma pela outra. Um segundo 40P01 sobe como erro |

RLS: `app_enable_tenant_rls`, `app_enable_patient_rls` (paciente vê só as próprias) e `app_enable_audit('appointments',
'agenda')` (escritas no "Histórico de acessos"). Leitura da agenda **não** chama `auditRead` (P05 D10: nome, hora e
situação, como a lista de pacientes).

### 5.1.5 Marcar uma consulta

Três caminhos gravam consulta. Todos, na mesma transação: lembretes (`agendarLembretes`), aviso "Consulta marcada" ao
paciente (`avisarPaciente`) e o pedido de envio imediato (`dispararEnvio`).

| Caminho | Função | Regras |
|---|---|---|
| Nutricionista (US-031) | `agendarPelaNutri` (`consultas.ts`) | Qualquer data (até o passado, para encaixe) e qualquer horário. Fora das regras ou em bloqueio, grava e devolve avisos (`fora_do_horario`, `dentro_de_bloqueio`). Paciente arquivado: "Paciente arquivado: desarquive para agendar." (P05 D22) |
| Paciente no portal (US-032) | `agendarComoPaciente` (`agendamento-paciente.ts`) | Tenant ativo (RN-15), paciente ativo (RN-08), horário livre (`escolherHorario`), no máximo 3 consultas futuras ativas (`MAX_CONSULTAS_FUTURAS_PUBLICO`, contadas sob a trava do paciente). Avisa a nutricionista (`avisarNutriDaConsulta`) |
| Página pública (US-032) | `confirmarCodigo` → `gravarPedido` (`agendamento-publico.ts`) | Ver 5.2 |

O teto de 3 consultas também no portal veio da revisão da Tarefa 12 do Plano 06 (comentário de
`agendarComoPaciente`; RN-16 v1.9): sem ele, "Entrar (já sou paciente)" levava de um caminho com teto para um sem teto.

Consulta marcada no passado não gera aviso nem lembrete: `avisarPaciente` sai cedo se a consulta já começou, e
`planejarLembretes` marca `prazo_passado` (P05 D22).

```mermaid
sequenceDiagram
  participant Pac as Paciente (portal)
  participant App as nutri_app
  participant DB as Postgres
  Pac->>App: agendar (inicio, localId)
  App->>DB: escolherHorario (contexto publico, conexão própria)
  DB-->>App: horário livre confere
  App->>DB: BEGIN (contexto paciente)
  App->>DB: carregarPacienteParaEscrita (FOR UPDATE)
  App->>DB: conta consultas futuras ativas (teto 3)
  App->>DB: INSERT appointments
  Note over DB: EXCLUDE decide a corrida (23P01)
  App->>DB: agendarLembretes + avisarPaciente + avisarNutriDaConsulta
  App->>DB: dispararEnvio (pg-boss send na mesma transação)
  App->>DB: COMMIT
  App-->>Pac: Consulta marcada
```

### 5.1.6 Cancelar, remarcar e confirmar (RN-04, P05 D17)

Arquivo `src/modules/agenda/cancelamento.ts`.

| Ação | Quem | Regra |
|---|---|---|
| `cancelarConsulta` | Nutricionista a qualquer momento; paciente até `cancelamento_min_h` antes (padrão 24 h; `podeAlterarPeloPaciente`, no limite exato ainda pode) | Paciente fora do prazo: "Para alterar, fale com sua nutricionista." Lembretes pendentes viram `ignorada`/`consulta_cancelada` (`cancelarLembretes`). Aviso "Consulta cancelada" ao paciente; se foi ele, e-mail à nutricionista |
| `remarcarComoPaciente` | Paciente, dentro do prazo | Cancela a antiga (`cancelado_por = 'paciente'`) e cria a nova com `remarcada_de`, numa transação |
| `moverConsulta` ("Alterar data e hora") | Nutricionista | A mesma consulta. Se o início muda: volta a `agendada`, perde confirmação e pedido de remarcação, lembretes do horário antigo pendentes viram `consulta_remarcada`, horário novo ganha linhas novas. Mudar só duração, local (que dá a modalidade, Plano 23) ou link mantém tudo |
| `confirmarPresenca` | Paciente (link, portal, "1" no WhatsApp) | Idempotente; só antes do início e com paciente ativo. Desfaz um pedido de remarcação em aberto |
| `pedirRemarcacao` | Paciente fora do prazo ("Avisar que preciso remarcar") | Marca o pedido e avisa a nutricionista uma vez por pedido |
| `cancelarFuturasPelaExclusao` | Sistema, ao atender pedido de exclusão (US-018) | Cancela consultas futuras com `cancelado_por = 'sistema'`, **sem** aviso ao paciente; a nutricionista recebe um e-mail só com o primeiro nome e a quantidade |

**Ordem das travas: paciente → consulta → notificações.** Está em todos os caminhos (`moverConsulta`,
`cancelarConsulta`, `remarcarComoPaciente`, `travarPacienteDaConsulta`). A ordem inversa causou deadlock na revisão da
Tarefa 7: o `INSERT` em `notifications` pede `FOR KEY SHARE` no paciente pela FK. Quem acrescentar uma escrita na agenda
deve respeitar essa ordem.

### 5.1.7 Link assinado da consulta (P05 D20)

O paciente age sem login pela página `/consulta/<token>` (`src/app/consulta/[token]/`). O link vai em todo e-mail de
lembrete e de "Consulta marcada". **Nunca** vai por WhatsApp (decisão do dono de 02/10/2026, INT-01).

Plano 26 (R-500): consulta com `appointments.criado_por_recepcao = true` (marcada na sessão `recepcao`, gatilho
`appointments_marcador_criador`, migration 0164) não leva a sala da chamada: `salaLiberada` (`notificacoes/mensagens.ts`) tira o link
do e-mail e do texto do WhatsApp, `abrirLinkConsulta` devolve `linkChamada` nulo e o portal (`paraPaciente`) devolve `linkOnline`
nulo. O "Consulta marcada" da recepção em consulta online já era desligado (`avisaMarcada`). Sem backfill e sem limpeza pela tela.

Formato do token (`src/modules/agenda/link-consulta.ts`, `assinarLinkConsulta`):

| Bytes | Conteúdo |
|---|---|
| 0 | Versão (`1`) |
| 1–16 | `tenant_id` (uuid) |
| 17–32 | `appointment_id` (uuid) |
| 33–36 | Início da consulta em segundos (também a validade) |
| 37–52 | HMAC-SHA256 truncado em 128 bits |

São 53 bytes em base64url, 71 caracteres. A chave é derivada por HKDF de `ENCRYPTION_KEY` com o rótulo
`nutridebby:link-consulta:v1` (`chaveDosLinks`); nenhuma variável nova. O MAC cobre o corpo **e o SHA-256 do e-mail
atual do paciente** (normalizado): corrigido o e-mail, todo link antigo deixa de conferir, sem estado novo no banco
(decisão do dono no fechamento do Plano 05; ver "Divergências").

Como o link é lido (`src/modules/agenda/acoes-link.ts`, `resolver`):

1. Formato canônico (`/^[A-Za-z0-9_-]{71}$/` e reescrita igual). Um token, uma grafia.
2. Lê o tenant e a consulta no contexto `publico` (só `patient_id`, e-mail, início e situação do paciente).
3. Confere o MAC em tempo constante. Até aqui, toda falha é "Link inválido." (não revela se tenant ou consulta existem).
4. Consulta já começou, ou mudou de início depois do link (`noInicioDoLink`) → "Este link expirou.".
5. Tenant suspenso, paciente arquivado, bloqueado ou anonimizado → "Conta temporariamente indisponível".

Regras de segurança:

- `abrirLinkConsulta` (o `GET` da página) **nunca muda estado**: a pré-visualização de link do WhatsApp abre a URL.
- As ações (`confirmarPeloLink`, `cancelarPeloLink`, `remarcarPeloLink`, `avisarRemarcacaoPeloLink`) rodam com o
  contexto `paciente` do dono da consulta, `semConta: true` e o IP de quem clicou (`comoPaciente`). A RLS por paciente
  continua valendo. O `audit_log` fica sem ator ("Sistema").
- O início do token e o e-mail conferido são reconferidos **sob as travas** (`conferirInicioDoLink`,
  `conferirEmailDoLink` em `cancelamento.ts`): a nutricionista pode mudar algo entre abrir o link e clicar.
- `next.config.ts` manda `Referrer-Policy: no-referrer` em `/consulta/:token*`.
- `acoes-link.ts` está na lista fechada `SEM_CONTA_PERMITIDOS` (`src/db/tenant.ts`), conferida por
  `sem-conta-guarda.test.ts`.

### 5.1.8 Presença, pendências e taxa de faltas (US-037, P05 D21, CS-03)

Arquivo `src/modules/agenda/presenca.ts`.

- `registrarPresenca`: depois do início, `realizada` ou `faltou` (pode corrigir). Cancelada não. "Faltou" com
  atendimento ligado não. Vale também para paciente bloqueado ou anonimizado (é histórico da agenda).
- Plano 20 (RN-310, RN-312): a passagem a `realizada` lê `tenants.fuso` e chama `cobrarConsultaRealizada` na mesma
  transação (a cobrança no Financeiro, com o valor da consulta configurado); a correção de `realizada` para `faltou` só lê a
  cobrança (`aoCorrigirParaFaltou`: não cancela nem altera, F-P5 = v0.2). `registrarPresenca` devolve `{ cobranca }` (nulo
  quando a situação não mudou); `presencaAction` leva só o tipo à URL (`?ok=presenca&cobranca=…`, nunca o valor), e a tela da
  consulta mostra a mensagem e a seção "Cobrança" abaixo de "Registrar presença"
  ([§12.5](12-financeiro.md#125-cobrança-da-consulta-us-303-rn-310-a-rn-314)). A pendência de presença
  (`/painel/agenda/pendencias`) não muda e não se confunde com "Pagamentos pendentes" do Financeiro.
- Pendência ("sem registro de presença"): não cancelada, terminou há mais de 24 h e continua `agendada`/`confirmada`
  (`semRegistro`). A tela `/painel/agenda/pendencias` lista as 100 mais antigas.
- `indicadoresDaAgendaNaTransacao`: mês civil no fuso do tenant. Taxa = faltas ÷ consultas do mês já iniciadas e não
  canceladas. Consulta futura não entra no denominador. Texto: "12,5% (2 de 16)" (`textoTaxa`).
- "Iniciar atendimento" (`motivoParaNaoIniciarAtendimento`, `consultaParaIniciarAtendimento`) liga um atendimento do
  prontuário à consulta (`consultations.appointment_id`, migrations `0063`/`0064`).

A agenda do painel tem visões dia, semana (padrão, começa na segunda), mês (Plano 23) e lista de 30 dias
(`periodoDaVisao`, em `src/modules/agenda/calendario.ts` desde o Plano 23, reexportada por `src/app/painel/agenda/periodo.ts`;
§5.11.5). A situação aparece em texto, nunca só em cor (`selosDaConsulta`, hoje em `src/modules/agenda/status.ts`).

### 5.1.9 Início do painel (P08 D21, D22)

`lerInicio` (`src/modules/agenda/inicio.ts`) lê tudo numa **transação só**. Leituras em paralelo abriam uma transação
cada e ocupavam o pool (achado 3 do `/code-review` do PR #12).

O cartão "Próxima consulta" não mostra peso (P08 D22): exigiria `auditRead` a cada abertura. Mostra contagens:
"Diário: N registros em 7 dias" e "Portal: N de 7 dias". A contagem do diário é dado de saúde de um paciente nomeado,
então é auditada (entidade `diario`) **no máximo uma vez por paciente por dia, por ator**, no fuso do tenant
(`auditarDiarioUmaVezNoDia`, trava `pg_advisory_xact_lock('inicio-diario', paciente)`; decisão do dono de 04/10/2026).

**Plano 26 (T8, RN-514, RE-D63): o Início da recepção.** `/painel` na sessão `recepcao` desenha `InicioDaRecepcao`
(`src/app/painel/inicio-recepcao.tsx`), que lê `inicioDaRecepcao` (`src/modules/agenda/inicio-recepcao.ts`; só a sessão
`recepcao`, uma transação): "Agenda de hoje (n)" (`listarAgendaNaTransacao` do dia no fuso, sem canceladas nem
`solicitada`), "Presença a registrar (n)" (`contarPendenciasDePresencaNaTransacao` e as `PRESENCA_NO_INICIO` = 5 mais
antigas, `pendenciasDePresencaNaTransacao`; para ela, só "Faltou", com o texto `MSG_RECEPCAO.presenca`), "Solicitações (n)"
(consultas `solicitada` do Plano 23 com `inicio − antecedência > agora`: pedidos de paciente cadastrado; os de pessoa nova
moram em `public_booking_requests`, negada a ela, e ficam com a nutricionista — RE-D59, `MSG_RECEPCAO.pedidosPessoaNova`) e
"O que os pacientes fizeram na agenda" (`novidadesDaAgendaNaTransacao`; os títulos das três listas vêm de
`TITULOS_DAS_NOVIDADES`, `src/modules/agenda/inicio.ts:29`, usados pelos dois Inícios). Os textos do Início dela sem
fonte na spec ficam em `MSG_INICIO_RECEPCAO` (`inicio.ts:39`, RASCUNHO, vão à tabela de textos na T12); os links "Ver a
agenda" e "Responder" têm o `aria-label` "Ver a agenda de hoje" e "Responder solicitações", com o texto visível dentro
(WCAG 2.5.3). Nada do `lerInicio`: sem "Próxima consulta" (lê
diário e acesso ao app, com `auditRead`), indicadores do mês (ficam em Relatórios › Agenda), armazenamento, WhatsApp, IA,
exames, dúvidas, documentos ou pedidos do titular; nenhuma leitura auditada (D10). A RLS dela esconde o paciente bloqueado e
o anonimizado (RE-D40). Os links levam às telas da agenda, que no PR 2 ainda dão "Sem permissão" (T10, PR 3; a Equipe nasce
desligada, RE-D52). Testes: `inicio-recepcao.test.ts` (chaves, contagens e RLS no banco) e `src/app/painel/page.test.ts`
(com o espião de leituras negadas, [§7.4.3](07-testes-qualidade-e-processo.md#743-guardas-de-código-leitura-do-fonte)).

---

## 5.2 Página pública `/n/<slug>` (RN-16, P05 D11–D13)

A página nasce **desligada** (`tenants.agendamento_publico_ativo` padrão `false`, migration `0067`). A nutricionista
liga em Configurações.

### 5.2.1 Contexto `publico` negado por padrão

A migration `drizzle/0051_rls_consultas.sql` criou duas funções e mudou `app_enable_tenant_rls`:

- `app_deny_publico(tabela)` cria a política `RESTRICTIVE` `publico_negado`
  (`USING app_current_role() IS DISTINCT FROM 'publico'`).
- `app_enable_tenant_rls` chama `app_deny_publico` no fim. Toda tabela nova com `tenant_id` nasce fechada ao
  `publico`. A migration aplicou a negação também em todas as tabelas existentes.
- `app_allow_publico(tabela, comandos…)` troca a negação por uma `RESTRICTIVE` por comando que continua negado.

A lista explícita é `PUBLICO_LIBERADO` (`src/db/rls-guard.ts`). A guarda `findPublicoViolations` (CI) confere nome,
comando e `RESTRICTIVE` contra `pg_policies`.

| Tabela | Comandos | Motivo (do código) |
|---|---|---|
| `availability_rules`, `availability_blocks` | `select` | horários livres |
| `appointments` | `select`, `insert` | início/fim nos horários livres, dono do link, consulta da página pública |
| `patients` | `select`, `insert` | situação do dono do link; paciente da página pública |
| `audit_log` | `insert` | o gatilho de auditoria roda com o papel de quem grava |
| `notifications` | `select`, `insert` | lembretes da consulta pública (`INSERT … ON CONFLICT` lê a linha nova) |
| `public_booking_requests` | `select`, `insert`, `update` | pedido: cria, confere o código (`FOR UPDATE`) e conclui |

Consequência prática: sem a política de `UPDATE`, o `publico` não altera paciente e não consegue travar linha de
`patients` com `SELECT … FOR SHARE` (a linha some do resultado). Por isso `gravarPedido` usa uma trava por e-mail e a
reconferência descrita abaixo.

### 5.2.2 Fluxo em dois passos

```mermaid
sequenceDiagram
  participant Vis as Visitante
  participant App as nutri_app
  participant CF as Cloudflare Turnstile
  participant DB as Postgres
  participant W as Worker (fila email)
  Vis->>App: POST /api/n/slug/codigo (nome, e-mail, horário, termo, 18+, token Turnstile)
  App->>DB: consumirLimite(ip, 10/h)
  App->>CF: siteverify (antes de qualquer escrita de negócio)
  App->>DB: escolherHorario (publico)
  App->>DB: BEGIN; trava do e-mail; 1 código/60 s; 5 códigos/h
  App->>DB: INSERT public_booking_requests (hash do token, HMAC do código)
  App->>DB: enfileira e-mail codigo_agendamento; COMMIT
  App-->>Vis: { pedido }
  W-->>Vis: e-mail com o código de 6 dígitos (10 min)
  Vis->>App: POST /api/n/slug/confirmar (pedido, código)
  App->>DB: confere código (5 erros invalidam)
  App->>DB: gravarPedido: paciente (novo ou ativo), teto 3, consulta, aceite do termo, pedido concluído
  App-->>Vis: "Consulta marcada para …"
```

Pontos de projeto (`src/modules/agenda/agendamento-publico.ts`):

- **Resposta igual para e-mail cadastrado ou não** até o código ser confirmado (P05 D12). `solicitarCodigo` não olha
  `patients`. O teto de 3 consultas é conferido **depois** do código, em `gravarPedido`.
- **Turnstile** (`src/lib/turnstile.ts`, `verifyTurnstile`): valida no servidor com `TURNSTILE_SECRET_KEY`, prazo de
  5 s, confere o `hostname` do app. Fora do ar = `'indisponivel'` → 503 "Tente novamente em alguns minutos"; nunca segue
  sem verificação (INT-06). `src/env.ts` recusa chaves de teste em produção.
- **Código**: 6 dígitos de `randomInt`. O banco guarda só `hashDoCodigo` = HMAC (chave HKDF de `ENCRYPTION_KEY`,
  rótulo `nutridebby:codigo-agendamento:v1`) de `"<id do pedido>:<código>"`. O código de um pedido não confere em outro.
  Validade 10 min (`CODIGO_VALIDADE_MS`); 5 erros (`MAX_ERROS_CODIGO`) → 410 "Muitas tentativas com código errado.".
  Depois do código certo, o pedido pode escolher outro horário por 30 min sem novo código (`VERIFICADO_VALIDADE_MS`).
- **Paciente**: e-mail de paciente ativo → a consulta vai para ele (ele provou o e-mail). Arquivado, bloqueado ou
  anonimizado → 409 "Não foi possível agendar por aqui. Fale com sua nutricionista.". Paciente novo nasce com
  `origem = 'agendamento_publico'` e opt-in de WhatsApp com origem `paciente` se marcou e deu telefone. Opt-in marcado
  por paciente que já existe é descartado (o `publico` não altera pacientes).
- **Corrida com o pedido de exclusão**: o `INSERT` da consulta segura o paciente pela FK (`FOR KEY SHARE`), e
  `reconferirPaciente` relê o status logo depois (comentário de `gravarPedido`).
- **Aceite do termo**: grava em `consents` com `patient_id` e `tenant_id` (P05 D13: `user_id` nulo; `UNIQUE NULLS NOT
  DISTINCT`).
- **Limpeza**: pedidos com mais de 24 h somem (`limparPedidosPublicos`, job `agenda-limpeza`, 04:30 de Brasília).

As rotas (`src/app/api/n/[slug]/codigo`, `confirmar`, `horario`) usam `responder` (`src/app/api/n/[slug]/resposta.ts`):
JSON de até 8 KB, `cache-control: no-store`, `PublicoError` → status e `{ erro }` ou `{ erros }`.

### 5.2.3 Limites com HMAC (`src/modules/agenda/limite-ip.ts`)

A tabela `public_rate_limits` não tem `tenant_id` nem RLS. **Só este arquivo** a acessa (regra 1 do `CLAUDE.md`).

- `chaveDoLimite(tipo, valor)` grava `tipo:HMAC(valor)`, com chave HKDF de `ENCRYPTION_KEY` (rótulo
  `nutridebby:limite-publico:v1`). O banco nunca tem o IP nem o e-mail.
- `consumirLimite` é um `INSERT … ON CONFLICT DO UPDATE` atômico que zera a contagem quando a janela vira. Aceita uma
  transação (o webhook do WhatsApp grava a marca junto com o evento).
- `limparLimites` apaga contadores de mais de 1 dia (job `agenda-limpeza`).

| Limite | Chave | Valor |
|---|---|---|
| Tentativas por IP | `ip:` + IP do balde | 10 por hora, em qualquer das três ações, até para slug inexistente |
| Códigos por e-mail | `email-hora:` + `tenant:email` | 5 por hora, contado só quando o código sai |
| Intervalo entre códigos | `max(created_at)` do e-mail em `public_booking_requests` | 60 s ("Aguarde 1 minuto para pedir outro código.") |
| Marca anti-repetição do webhook | `webhook:` + JWT + SHA-256 do corpo | 1 durante a validade do JWT (5.4.2) |

O IP vem de `clientIp` (auditoria, Turnstile) e `clientIpDoLimite` (balde) em `src/lib/ip.ts`, com `TRUSTED_PROXIES`
(os saltos do Traefik não contam; `X-Forwarded-For` forjado à esquerda não vence). No IPv6, o balde é o /64.

---

## 5.3 Motor de notificações (RN-05, P05 D6, D7)

### 5.3.1 Ideia central: estado no banco, varrido pelo worker

O motor **não** agenda um job por lembrete. O pg-boss apaga job criado depois de 14 dias, e uma consulta pode ser
marcada com 60 dias de antecedência (P05, "Global Constraints"). O estado fica em `notifications` (`status`,
`agendada_para`), e o worker varre a tabela:

- Cron `notificacoes` a cada minuto (`src/worker/index.ts`, `boss.schedule('notificacoes', '* * * * *', …,
  { tz: 'America/Sao_Paulo' })`).
- Ações que precisam de envio já chamam `dispararEnvio(tx, tenantId)` (`src/modules/notificacoes/agendar.ts`): enfileira
  a mesma varredura só daquele tenant, **na mesma transação** (`send` com `fromDrizzle(tx, sql)`).
- A fila tem `retryLimit: 0` (`src/jobs/queues.ts`): o que falha volta como `pendente` com nova data.
- Um job de `notificacoes` por vez no worker (`localConcurrency` padrão 1; comentário em `src/worker/index.ts`).

### 5.3.2 Uma linha por consulta × tipo × canal

Tabela `notifications` (migrations `0052`, `0053`, `0054`, `0062`, `0068`, `0069`, `0084`). Tipos em
`src/modules/notificacoes/tipos.ts`:

| Tipo | Canais | Origem | Conta na cota do WhatsApp |
|---|---|---|---|
| `lembrete_24h`, `lembrete_2h` | e-mail, WhatsApp, push | `agendarLembretes` | sim |
| `consulta_marcada`, `consulta_cancelada` | e-mail, push | `avisarPaciente` | — |
| `convite_paciente` | WhatsApp | `agendarConviteWhatsapp` (US-010) | sim |
| `resposta_confirmacao`, `resposta_remarcar` | WhatsApp (e e-mail no "2") | webhook (5.4.2) | não |
| `push_teste` | push | `inscreverAparelho` (P06 D7) | — |
| `comentario_diario` | push | `avisarComentario` (P06 D13) | — |
| `plano_novo` | push (+ e-mail pela fila `email`) | `avisarPlanoNovo` (P06 D24), automático na publicação | — |
| `plano_novo` | WhatsApp | `avisarPlanoPorWhatsapp` (PD-134, manual, botão "Avisar por WhatsApp"; 5.3.10) | sim |
| `conteudo_novo` | push | `avisarConteudoNovo` (P07 D5) | — |

Chave única: índice parcial `notifications_versao_unique` em (`appointment_id`, `canal`, `tipo`, `inicio_consulta`)
**só para `lembrete_24h` e `lembrete_2h`** (`TIPOS_UM_POR_HORARIO`, `src/db/schema/agenda.ts`; migration `0068`, que
tirou as respostas da chave). Consequências (P05 D6):

- Marcar de novo no mesmo horário reescreve só a linha que **não saiu** (`pendente`, `ignorada`, `falhou`;
  `gravar` com `ON CONFLICT … DO UPDATE … WHERE`).
- Mudar o horário cria linhas novas. A pendente do horário antigo vira `ignorada`/`consulta_remarcada`
  (`descartarHorarioAntigo`).
- **Linha enviada é imutável.** Ela conta na cota e nas métricas.
- Avisos de evento (`avisarPaciente`) ficam fora da chave: cada evento ganha linhas próprias, com idempotência por
  (tipo, início) entre as pendentes ou saindo.

`conteudo_selado` (texto cifrado até o envio) só pode existir em `pendente`/`enviando`
(CHECK `notifications_conteudo_so_antes_do_envio`, migration `0062`). Hoje nenhum fluxo grava (comentário em
`src/modules/notificacoes/mensagens.ts`), mas toda saída final o limpa.

### 5.3.3 Estados

```mermaid
stateDiagram-v2
  [*] --> pendente: planejado / evento
  [*] --> ignorada: prazo_passado ou horario_silencioso (planejamento)
  pendente --> enviando: reserva (FOR UPDATE SKIP LOCKED, tentativas+1)
  pendente --> ignorada: cancelada, remarcada, tenant_suspenso, cota_esgotada, silêncio na reserva
  enviando --> enviada: provedor aceitou
  enviando --> pendente: falha passageira (nova tentativa)
  enviando --> falhou: falha definitiva, incerta ou fim das tentativas
  enviando --> ignorada: condição do canal no envio (sem_optin, sem_inscricao...)
  enviada --> entregue: webhook do WhatsApp
  entregue --> lida: webhook do WhatsApp
  enviada --> falhou: ERROR no webhook
  falhou --> pendente: fallback por e-mail (só o e-mail do lembrete)
```

### 5.3.4 Planejamento dos lembretes

`planejarLembretes(inicio, fuso, agora)` (`agendar.ts`): 24 h e 2 h antes (`ANTECEDENCIA_MS`).

- Horário já passou → `ignorada`/`prazo_passado`.
- Horário em `[21:00, 08:00)` no fuso do tenant (`emHorarioSilencioso`; 08:00 em ponto vale) →
  `ignorada`/`horario_silencioso`. No planejamento, **não** adia.
- Senão, `pendente`. As linhas nascem para os **três canais**. As condições de cada canal são conferidas só no envio.

### 5.3.5 A varredura (`src/modules/notificacoes/enviar.ts`)

```mermaid
flowchart TD
  A["processarNotificacoes"] --> B["Lista tenants (listarTenantsParaVarredura), ordena por id e gira (ordemDaRodada)"]
  B --> C["Parte de cada tenant = max(5, 40 / nº de tenants)"]
  C --> D["processarTenant"]
  D --> E{"tenant ativo?"}
  E -- não --> F["ignorarPendentesDoTenant (tenant_suspenso)"]
  E -- sim --> G["destravar: enviando há mais de 15 min"]
  G --> H["reservar (transação curta)"]
  H --> H1["relê status do tenant sob trava"]
  H1 --> H2["segurarAtrasados (silêncio na reserva)"]
  H2 --> H3["e-mail e push primeiro"]
  H3 --> H4["WhatsApp com o que sobrar: vagas do minuto e saldo da cota"]
  H4 --> I["UPDATE para enviando, tentativas + 1"]
  I --> J["enviarUma, uma por vez, fora da transação"]
  J --> K["registrarResultado"]
  C --> L["Sobra do lote de 40 vai para quem encheu a parte"]
```

| Constante | Valor | Onde |
|---|---|---|
| `LOTE_POR_EXECUCAO` | 40 por execução | `enviar.ts` |
| `LOTE_MIN_POR_TENANT` | 5 | `enviar.ts` |
| `TRAVADA_MS` | 15 min em `enviando` = worker caiu | `enviar.ts` |
| `ESPERAS_S` | e-mail 60/120/240 s; WhatsApp e push 60/300/1500 s | `enviar.ts` |
| `WHATSAPP_POR_MINUTO` | 8 por tenant | `enviar.ts` |

**No máximo uma vez para WhatsApp e push.** `destravar` devolve o e-mail preso em `enviando` para `pendente` (o Resend
tem chave de idempotência), mas marca WhatsApp e push presos como `falhou`/`interrompido`. Timeout ou exceção do
provedor depois de o pedido sair também é definitivo (`sem_resposta`): na dúvida, não reenvia (INT-01, P05 D6).

**Condições comuns** (`motivoParaIgnorar`), na hora do envio: paciente ativo e não anonimizado (RN-08); convite já
aceito; para lembretes, "Consulta marcada" e respostas: consulta não cancelada, não encerrada, ainda no início para o
qual a linha foi planejada e ainda não começada.

**Condições por canal:**

| Canal | Motivos de `ignorada` |
|---|---|
| E-mail | — (falha de transporte = `repetir`) |
| WhatsApp | `whatsapp_desligado` (sem provedor), `whatsapp_desconectado`, `sem_optin` (opt-in vazio ou opt-out preenchido), `sem_telefone`, `cota_esgotada` |
| Push | `push_desligado` (sem VAPID), `sem_inscricao` (nenhuma inscrição ou todas mortas) |

### 5.3.6 Horário silencioso na reserva (P05 D7)

O planejamento já ignora o que cairia no silêncio. Mas um lembrete pode vencer durante o silêncio por atraso (worker
parado, conta reativada à noite). `segurarAtrasados`, na 1ª tentativa:

- No silêncio: adia para as próximas 08:00 (`fimDoSilencio`) se ainda fizer sentido (`lembreteFazSentido`); senão
  `ignorada`/`horario_silencioso`.
- Fora do silêncio: o de 24 h atrasado que perdeu o sentido (a consulta começa em até 2 h) vira `prazo_passado`.
- "Faz sentido": o de 24 h só até o horário do de 2 h (ou até 30 min antes do início, se o de 2 h caiu no silêncio); o
  de 2 h até 30 min antes do início.
- O de 24 h que sai no dia da consulta diz "hoje" (`ehHoje` em `mensagens.ts`).
- Vale para os três canais. Só lembretes: avisos de evento, convite e respostas saem na hora. Novas tentativas não
  esperam o fim do silêncio.

### 5.3.7 Cota de WhatsApp (RN-09, P05 D15) e ritmo (P05 D16)

Arquivo `src/modules/notificacoes/whatsapp/cota.ts`.

- É **limite de uso** (protege o número contra bloqueio), não de custo. Padrão `tenants.wa_cota_mensal = 500`.
- Conta `CONTA_COTA` = `lembrete_24h`, `lembrete_2h`, `convite_paciente` e (PD-134, migration `0166`) `plano_novo` —
  só no canal `whatsapp` — aceitos pela Evolution (`enviada_em`) no mês civil do fuso do tenant (`usoDoMes`). A métrica
  `mensagens_whatsapp_mes` do admin (`admin_tenant_metrics()`, refeita na `0166`) conta a mesma lista
  (`src/modules/plataforma/metricas.test.ts`). As respostas "1"/"2" (`FORA_DA_COTA`) seguem o ritmo, mas não a cota.
- Na reserva (`escolherWhatsapp`), o uso conta também as `enviando`. Com saldo, a volta reserva no máximo o saldo; o
  resto fica `pendente` e é recontado na volta seguinte. Só vira `cota_esgotada` quando o uso já chegou a 100%.
- 80% → `avisarSeChegou80`: um e-mail "Você usou 80% dos WhatsApps do mês" por mês (`whatsapp_conexoes.aviso_cota_mes`),
  num savepoint (a falha do aviso não desfaz o registro do envio).
- O admin pode ampliar a cota; vale na hora (o tenant é relido a cada volta).
- Ritmo: `vagasDoMinuto` conta as `enviando` e as enviadas no último minuto, sob
  `pg_advisory_xact_lock('whatsapp-envio', tenant)`. A Evolution recebe `delay: 1200` ("digitando…") e
  `linkPreview: false` (`src/modules/notificacoes/whatsapp/evolution.ts`).

### 5.3.8 Suspensão e reativação do tenant (US-004, RN-15)

O admin nunca toca tabela com `tenant_id`. Ele só enfileira o job `agenda-tenant` (a suspensão em si — sessões, login, convites — está em [§3.14](03-autenticacao-e-acesso.md#314-suspensão-de-conta-rn-15-us-004)). O worker faz a troca
(`src/worker/index.ts`):

- `ignorarPendentesDoTenant`: pendentes → `ignorada`/`tenant_suspenso`, com o status relido sob `FOR SHARE` em
  `tenants`.
- `reagendarTenantReativado`: replaneja os lembretes ignorados por suspensão das consultas futuras ativas. O que já
  passou fica `prazo_passado` (decisão do dono de 02/10/2026). O convite por WhatsApp não volta.

### 5.3.9 Lembretes de rotina por push (Plano 17)

Spec `docs/superpowers/specs/2026-11-13-nutridebby-lembretes-de-rotina-design.md`; plano
`docs/superpowers/plans/2026-11-13-nutridebby-17-lembretes-rotina.md` (decisões da revisão de 16/11/2026: NORMAS-DECISAO-1,
NORMAS-DECISAO-2 e NORMAS-03). A nutricionista configura, por paciente, avisos de água, das refeições do plano (com o
pedido opcional de registro no diário), de suplemento e um lembrete livre; o worker os envia **só por push**. É um motor
à parte do de 5.3.1–5.3.8: nada vai para `notifications`, nada sai por WhatsApp ou e-mail, e o lote de 40 das consultas
não é disputado (spec §4, abordagem 2).

**Peças.**

| Peça | Arquivo | Papel |
|---|---|---|
| Limites, prioridades e textos | `src/modules/lembretes/constantes.ts` | Janela `06:00`–`22:00` (`JANELA_INICIO`/`JANELA_FIM`, `:16-17`), `TETO_POR_DIA = 24` (`:21`), `PRIORIDADE` (`:32`), `TEXTOS_PUSH` e `TITULO_PUSH` (`:32-42`), mensagens de validação e formatadores dos resumos. Sem banco: o painel e o portal (cliente) também importam |
| Configuração | `src/modules/lembretes/config.ts` | Tipos por `tipo`, `validarLembrete` (`:121`, formulário da equipe), `validarConfig` (`:132`, o worker revalida o `config` de cada linha **sem** o texto) e `sugestaoInicial` (`:134`) |
| Plano do dia | `src/modules/lembretes/slots.ts` | `planoDoDia` (`:126`) e `maiorDiaDaSemana` (`:138`), puros, sobre `calcular` (`:37`); desde o Plano 19, `RefeicaoDoPlano` (`:17`) traz os `dias` e a refeição de outro dia não gera slot |
| Equipe | `src/modules/lembretes/equipe.ts` | `lembretesDoPaciente` (`:93`), `salvarLembrete` (`:145`), `ligarLembrete` (`:214`), `apagarLembrete` (`:230`) |
| Paciente | `src/modules/lembretes/paciente.ts` | `meusLembretes` (`:57`), `desligarMeuLembrete` (`:89`), `pausarMeusLembretes` (`:110`), `temLembretes` (`:127`), `temLembretesNaTela` (`:147`) |
| Envio | `src/modules/lembretes/envio.ts` | `processarLembretes` (`:284`), só no worker |
| Dispositivos | `src/modules/notificacoes/push-dispositivos.ts` | `inscricoesDosPacientes` (`:23`) e `enviarAosDispositivos` (`:44`): o laço por dispositivo e a limpeza das inscrições mortas, extraídos de `enviarPush` (`enviar.ts`), que passou a usá-los. Só no worker (guarda de grafo em `push.test.ts`) |

**Tipos e texto da tela de bloqueio** (título `NutriDeby`, `TEXTOS_PUSH`; o toque abre a tela com `?v=<tenantId>`,
`telaDoPortal`, para o vínculo certo com 2+ consultórios):

| Tipo | Configuração | Push | Toque abre |
|---|---|---|---|
| `agua` (um por paciente) | início e fim (na janela, fim > início), intervalo de 60, 90, 120, 180 ou 240 min, dias da semana | "Hora de beber água 💧" | `/p/inicio` |
| `refeicoes` (um por paciente) | antecedência 0, 15 ou 30 min; diário 30 ou 60 min depois, ou não pedir | "Está chegando a hora: {rótulo}" (antecedência > 0) / "Hora de: {rótulo}" (na hora); fora da lista fechada, "Está chegando a hora da sua refeição" / "Hora da sua refeição"; diário: "Registre sua refeição no diário" | `/p/plano`; diário: `/p/diario` |
| `suplemento` (até 5) | nome (1–60, aparado), 1 a 4 horários, dias | "Hora do seu suplemento" | `/p/perfil/lembretes` |
| `livre` (até 5) | texto (1–120, aparado), 1 a 4 horários, dias | "Você tem um lembrete do seu plano" | `/p/perfil/lembretes` |

- **Nome da refeição no push (NORMAS-DECISAO-1).** O `{rótulo}` é `refeicaoDoDiario(nome)` — um item da lista fechada do
  diário (`src/modules/portal/diario-constantes.ts`) —, nunca o nome que a nutricionista digitou nem `rotuloDaRefeicao` (que
  leva o horário). A comparação ignora acento, maiúscula e espaços nas pontas (`semAcento`); quando o nome não casa com a
  lista (`'Outro'`), sai o texto genérico (`payloadDoSlot`, `envio.ts:42`).
- **Suplemento e texto livre nunca vão ao push nem ao log** (regra 3). O worker nem lê `lembretes_rotina.texto`: a leitura
  em lote (`ler`, `envio.ts:136`) seleciona `id`, `patient_id`, `tipo`, `config` e `updated_at` (minimização, LGPD art. 6º,
  III). Os dois textos aparecem só dentro do app, como "Sua nutricionista: {texto}" em Eu › Lembretes (voz da
  nutricionista, C-197). O suplemento tem nome livre, sem vínculo com a receita (NORMAS-DECISAO-2); o formulário mostra a
  ajuda fixa "O lembrete não substitui a prescrição: composição, via e posologia vão na receita e no prontuário." e o
  lembrete livre, "O lembrete não substitui a prescrição nem as orientações registradas no prontuário." (TRI-17-20 #62,
  texto provisório), as duas no `aria-describedby` do campo de texto (`form-lembrete.tsx`).
- **Refeições não copiam horário**: no envio, valem as refeições do plano **publicado** de maior versão
  (`refeicoesDosPlanos`, `envio.ts:84`); republicar muda os avisos sozinho. Refeição sem horário não gera aviso; sem plano
  publicado, nada sai.

**O plano do dia** (`calcular`, `slots.ts:33`; tudo na hora local de `tenants.fuso`):

1. Cada lembrete ativo gera os seus avisos do dia (`dias` conferidos pelo dia da semana local). O pedido do diário de uma
   refeição **já registrada hoje** sai aqui, antes da janela, da fusão e do teto (`slots.ts:69`): não derruba a água do
   mesmo minuto. "Já registrada" = um registro do dia local com a refeição do plano escolhida (`refeicao_slot`, 0121, gravada com ou sem
   resposta), com a cópia da resposta (`refeicao_do_plano`) ou, só no registro sem nenhuma das duas e quando o nome está na lista fechada, com a mesma refeição (`registradasNoDiario`, `envio.ts:113`; conferência de estado do
   worker, sem `auditRead`). A comparação é pelo rótulo `nome · HH:MM` (`rotuloDaRefeicao`), não pelo nome: duas refeições de mesmo nome
   ("Lanche" às 10:00 e às 16:00) não se confundem (TRI-17-20 #14).
2. Fora da janela 06:00–22:00 (as 22:00 valem) não há aviso; hora que não existe no fuso (horário de verão) também não.
   Slot anterior ao `updated_at` do lembrete não sai (`validoDesde`, `slots.ts:78`): lembrete salvo às 10:03 não envia a
   água das 10:00; ligar, religar e editar renovam o `updated_at`.
3. **Fusão por minuto** (`slots.ts:84`): avisos do mesmo minuto viram **um** slot, com o tipo (e o texto) do mais
   prioritário — `refeicao` (5) > `suplemento` (4) > `livre` (3) > `diario` (2) > `agua` (1); entre duas refeições, a que
   vem antes no plano. O slot guarda os ids de todos os lembretes fundidos.
4. **Teto de 24 por dia** (`slots.ts:96`): acima disso saem os slots de menor prioridade e, no mesmo tipo, os mais tarde
   do dia (corte determinístico). O teto vale para o plano do dia em vigor em cada execução: mudar a configuração ou o plano
   no meio do dia pode somar avisos já enviados (limite aceito no plano, sem contador diário).

**Teto ao salvar.** `salvarLembrete` recusa ("Com este lembrete, o paciente receberia mais de 24 avisos em um dia.
Diminua os horários ou aumente o intervalo da água.") quando `maiorDiaDaSemana` passa de 24: o maior total antes do
corte numa semana de referência sem horário de verão (seg 08/06/2026 a dom 14/06/2026), contando **todos** os lembretes
do paciente como ativos (também os desligados pela equipe ou pelo paciente, com o editado no lugar do antigo) e as
refeições do plano publicado. Por isso ligar e religar não conferem o teto. A publicação do plano **não** é barrada: se o
plano novo passar do teto, o worker corta, e a seção do painel avisa.

**O job `lembretes-rotina`** (cron `* * * * *` em `src/worker/index.ts:116`; fila em `src/jobs/queues.ts:41`:
`retryLimit: 0`, expira em 120 s; um job por vez):

```mermaid
flowchart TD
  A["processarLembretes (sem VAPID: nada sai, nenhuma marca)"] --> B["por tenant ativo (listarTenantsParaVarredura), contexto worker"]
  B --> C["ler: 1 transação — lembretes ligados pelas duas partes de pacientes ativos, não anonimizados, com conta, sem pausa e com inscrição de push; config revalidada; plano publicado; marcas; diário do dia"]
  C --> D["escolher: por paciente, o slot MAIS ANTIGO com agora − 10 min < em ≤ agora e em depois da marca de todos os seus lembretes"]
  D --> E["marcar: 1 transação — pg_advisory_xact_lock(lembretes-rotina, tenant), status do tenant relido FOR SHARE, upsert condicional da marca, inscrições de quem sai"]
  E --> F["depois do commit: envio a todos os dispositivos (até 10 em paralelo), TTL 1800 s"]
```

- **Quem recebe** (`ler`): lembrete `ligado` e sem `desligado_pelo_paciente_em`; paciente `ativo`, não anonimizado (RN-08),
  com `user_id` (convite aceito), sem `lembretes_pausados_em` e com alguma inscrição de push **no vínculo** (cada consultório
  só vê as suas inscrições pela RLS). Linha com `config` inválida é pulada e contada (`pulados`), com o aviso de log
  "lembretes de rotina com configuração inválida" (só tenant e contagem).
- **Tolerância de 10 min** (`TOLERANCIA_MS`, `envio.ts:33`): slot com mais de 10 min de atraso é pulado, nunca enviado
  atrasado (worker parado e de volta não manda "hora do almoço" à tarde). **O slot devido mais antigo** é o escolhido (um
  atraso de 1 min não perde a refeição); um push por paciente por execução, o seguinte no minuto seguinte se ainda estiver
  na janela de 10 min.
- **No máximo uma vez por slot** (como o D6 do Plano 05): `marcar` (`envio.ts:205`) trava o tenant
  (`pg_advisory_xact_lock(hashtext('lembretes-rotina'), hashtext(tenant))`, `:206`), relê o status sob trava
  (`getTenantStatus(…, { aguardarSuspensao: true })`, `:207`, RN-15) e grava a marca de cada lembrete do slot com
  `INSERT … ON CONFLICT (lembrete_id) DO UPDATE … WHERE lembretes_rotina_envios.ultimo_slot_em < excluded.ultimo_slot_em
  RETURNING lembrete_id` (`:215-220`). Só sai o slot cujos ids voltaram **todos** no `RETURNING` (`:222`): a escrita
  condicional é o que garante o "uma vez" (duas execuções juntas, ou o job expirado relançado pelo pg-boss 12 com o antigo
  ainda rodando); a trava só serializa. A marca é gravada **antes** do envio: falha ou resultado incerto não repete.
- **TTL 1800 s** (`TTL_PUSH_S`, `envio.ts:35`): depois de 30 min o serviço de push descarta o aviso não entregue.
- **Resumo no log** ("lembretes de rotina processados"): `tenantId`, `enviados` (algum aparelho recebeu), `pulados`
  (configuração inválida ou nenhum aparelho válido na hora do envio) e `falhas` (nenhum aparelho recebeu, sem nova
  tentativa). Nada de endpoint, payload, texto ou nome de refeição (RNF-11).

**Quem pode o quê.**

| Quem | Pode | Onde |
|---|---|---|
| Equipe (sessão `nutri`) | Criar, editar (sem trocar o tipo), ligar/desligar (`ligado`) e apagar; ver a marca do paciente e a pausa geral (com a data), os aparelhos com notificação e o previsto para hoje | `equipe.ts`; sempre trava o paciente (`carregarPacienteParaEscrita`: recusa bloqueado e anonimizado) |
| Paciente (sessão de paciente **com conta**; sem conta — link, WhatsApp — nada) | Desligar e religar cada lembrete (`desligado_pelo_paciente_em`) e "Pausar todos os lembretes" / "Retomar os lembretes" (`patients.lembretes_pausados_em`); não cria, não edita, não apaga | `paciente.ts`; só `new Date()` ou nulo, só quando o estado muda (UPDATE condicional) |
| Worker | Gravar e apagar a marca de envio (a equipe não apaga a marca: ela só sai junto com o lembrete, pela cascata); apagar e limpar na anonimização | `envio.ts`, `lgpd.ts` |

**"A nutricionista não religa" vale no banco** (autonomia do titular; decisão da revisão do plano), não só na tela:

- Gatilho `lembretes_rotina_regras` (`app_lembretes_rotina_regras`, criada na `0119` e refeita inteira na
  `drizzle/0129_lembretes_rotina_regras_2.sql`, TRI-17-20 #6/#7): `id`, tenant, paciente, `tipo`, `criado_por` e
  `created_at` fixos para todos; a sessão de paciente sem conta (`app_current_user()` nulo: link de documento, WhatsApp)
  não grava nada, nem o UPDATE sem mudança (`42501`); a sessão de paciente com conta só muda `desligado_pelo_paciente_em`,
  com o relógio do banco (`clock_timestamp()`) ao desligar, e o `updated_at` dela é sempre o `now()` da transação (o valor
  enviado é ignorado); a sessão `nutri` muda a configuração mas **nunca** essa marca (nem para religar, nem para desligar
  em nome do paciente, nem ao criar) e só cria lembrete com `criado_por = app_current_user()` (outro valor, `42501`);
  público e conta não escrevem; worker e contexto vazio mudam a marca.
- Gatilho `lembretes_rotina_envios_sem_apagar` (BEFORE DELETE em `lembretes_rotina_envios`, `0129`, TRI-17-20 #5): só o
  worker, o contexto vazio e a cascata do apagamento do lembrete (`pg_trigger_depth() > 1`) apagam a marca de envio; a
  equipe que a apagasse reabriria o slot e o push sairia de novo. Testes em `src/modules/lembretes/banco.test.ts`.
- Gatilho `lembretes_rotina_sem_apagar` (`drizzle/0120_lembretes_rotina_sem_apagar.sql`): a equipe não apaga o lembrete
  que o paciente desligou (senão apagaria e criaria outro igual, ligado); passam o worker, o contexto vazio e o paciente já
  `bloqueado` (a exclusão atendida). `apagarLembrete` recusa antes, com "O paciente desligou este lembrete. Você pode
  desligá-lo do seu lado, mas não apagá-lo.", e o painel esconde o "Apagar".
- Gatilho `patients_lembretes_do_paciente` (`0119:84-114`): a pausa geral só pela sessão de paciente (relógio do banco ao
  pausar) ou pelo worker/contexto vazio; a única exceção da sessão `nutri` é a limpeza no mesmo UPDATE que leva o paciente
  a `bloqueado` (`atenderPedidoExclusao`). O `paciente_colunas` de `patients` ganhou `lembretes_pausados_em` em `livres`
  (`0119:117-147`).
- Regra de precisão (comentários em `src/db/schema/lembretes.ts` e `pacientes.ts`): a equipe nunca põe essas colunas num
  `set()`; reenviar o valor lido perde os microssegundos do `clock_timestamp()` e o gatilho recusa com `42501`.

**Painel** — seção "Lembretes no app" (`data-guia="lembretes-app"`) no fim da aba Plano alimentar
(`src/app/painel/pacientes/[id]/plano-alimentar/lembretes/`: `secao.tsx`, `lista.tsx`, `form-lembrete.tsx`, `actions.ts`);
não há aba nova (com 12 abas, uma 13ª não caberia a 1280 px; desde o Plano 18 a ficha tem 13 — Início e Perfil no lugar do
Resumo, "Histórico" encurtado — e uma 15ª não cabe a 1280 px, R-266 (14 abas com `px-1` desde a Composição); [§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1)).

- Primeira visão (nenhum lembrete): "Sugestão — confira e salve", com água 08:00–20:00 a cada 2 h, todos os dias, e
  refeições na hora, sem diário; só vale depois de "Salvar". A sugestão fica guardada no cliente (`ListaDeLembretes`):
  cada cartão sai quando é salvo e o outro fica na tela com o que foi editado nele (o servidor manda `sugestao: null`
  assim que existe um lembrete); a sugestão some quando os dois estão salvos. Depois: "Adicionar água", "Adicionar
  refeições" (abrem com o item da sugestão; cada um só aparece sem o lembrete salvo e sem o cartão do mesmo tipo na
  sugestão), "Adicionar suplemento" e "Adicionar lembrete livre" (no limite, "Limite de 5 suplementos." / "Limite de 5
  lembretes livres.").
- Cada linha: nome do tipo, resumo, interruptor da equipe (`role="switch"`, "Ligado"/"Desligado"; ligar o que o paciente
  desligou responde "Lembrete ligado pela equipe. O paciente desligou este lembrete no app; ele só volta a receber quando
  religar em Eu › Lembretes.", com `ligarLembrete` devolvendo a marca lida na própria transação — TRI-17-20 #38, texto
  provisório; a action que lança, por rede ou erro 500, vira o alerta "Não foi possível salvar. Verifique a conexão e tente
  de novo." (`MSG_LEMBRETES.falhou`, por `chamarAcao`, também no "Apagar"; o redirect e o `notFound()` da action seguem o caminho do Next por `unstable_rethrow`, como no interruptor do portal), e o interruptor volta ao estado salvo —
  TRI-17-20 #60), "Editar" e "Apagar"
  (confirmação "Apagar este lembrete? O paciente deixa de recebê-lo."); "Desligado pelo paciente em {data}" e, no de
  refeições, os avisos "{refeição} sem horário — não gera lembrete", "{refeição} fora do horário dos lembretes (6h às 22h)" e
  "O paciente ainda não tem plano publicado: os avisos das refeições começam quando você publicar."
- Rodapé: "Previsto para hoje: {n} lembretes" (ou "1 lembrete", "Nenhum lembrete previsto para hoje."), contando só o que
  sairia (ligado pelas duas partes, sem pausa geral; não sabe dos aparelhos); "Este paciente ainda não ativou as
  notificações no app. Os lembretes começam quando ele ativar." sem aparelho; o corte de hoje: "Acima do limite de 24 por
  dia: alguns lembretes de água não serão enviados." (só água cortada) ou "…alguns lembretes não serão enviados.".
  Cabeçalho: "Notificações: ativas em {n} aparelho(s)". Avisos de topo: "O paciente pausou todos os lembretes em {data}." e,
  arquivado, "Paciente arquivado: os lembretes não são enviados." (continua editável). Bloqueado: só leitura.

**Portal** — Eu › Lembretes (`/p/perfil/lembretes`, tela de detalhe de Eu com `CabecalhoDetalhe`, destino do push de
suplemento e livre; §5.5.2):

- Lista só os lembretes **ligados pela equipe** (o desligado por ela não aparece; o desligado pelo paciente aparece
  "Desligado"), com o resumo ("Água: das 08:00 às 20:00, a cada 2 h · todos os dias", "Refeições: aviso na hora, nas
  refeições do seu plano" — com o pedido do diário ligado, "Refeições: aviso 15 min antes e pedido de registro no diário
  30 min depois, nas refeições do seu plano" (`rotuloDoDiarioNoPortal`) —, "Suplemento: 08:00 e 20:00 · seg a sex",
  "Lembrete: 08:00 · todos os dias"), "Sua
  nutricionista: {texto}" no suplemento e no livre, o interruptor e "Pausar todos os lembretes"/"Retomar os lembretes"
  (o mesmo botão, o foco fica). Com a pausa: "Lembretes pausados. Você não vai receber avisos até retomar." no topo, e os
  interruptores continuam usáveis. Sem nenhum: "Sua nutricionista ainda não configurou lembretes para você." (sem
  redirecionar: o push antigo abre uma frase com sentido).
- Pedido de notificações (`ativar-aviso.tsx`): "Ative as notificações para receber os lembretes da sua nutricionista."
  quando dá para ativar; no iPhone fora da tela inicial, "Para receber os lembretes no iPhone, instale o app na tela
  inicial." com os passos do `Instalar`. Com as notificações já bloqueadas no aparelho ao abrir a tela
  (`Notification.permission === 'denied'`, detectado só por `estadoDoAparelho`, `src/app/p/notificacoes.tsx`), o aviso
  "As notificações estão bloqueadas neste aparelho, por isso os lembretes não chegam. Para receber, libere as
  notificações deste app nas configurações do navegador ou do celular." (prop `negado` de `AtivarNotificacoes`, sem região
  viva; TRI-17-20 #47, texto provisório).
- Eu mostra a seção "Lembretes" com "Ver meus lembretes" enquanto houver lembrete ligado pela equipe
  (`temLembretesNaTela`), mesmo que o paciente tenha desligado todos ou pausado — é o único caminho para religar. O
  cartão de notificações de Hoje usa `temLembretes` (ligado pelas duas partes; a pausa não conta) e troca o texto para o
  dos lembretes (`textoDoCartao`, `cartoes-do-aparelho.tsx`; a chave de dispensa continua `notificacoes`).

**Auditoria.**

- Escritas em `lembretes_rotina` (equipe e paciente) pelo gatilho `audit_row_change`, entidade `lembretes`, rótulo
  "Lembretes no app" (`ENTIDADE_ROTULO`, `src/modules/plataforma/audit.ts:78`).
- `lembretesDoPaciente` (painel, `equipe.ts:99`) e `meusLembretes` (portal, `paciente.ts:77`) chamam `auditRead` (entidade
  `lembretes`, sem `entidadeId`) só quando devolvem algum lembrete. `temLembretes`, `temLembretesNaTela` e a leitura do
  worker não chamam (só sim/não, ou conferência de estado sem devolver nada a uma usuária).
- `lembretes_rotina_envios` fica **sem** gatilho, em `AUDIT_EXCEPTIONS`: com a marca na tabela auditada, cada push viraria
  uma linha de `audit_log` (spec §5.5).

**Classificação para a guarda (LGPD, Tarefa 7, NORMAS-03).** Como diz o comentário em `atenderPedidoExclusao`
(`src/modules/pacientes/lgpd.ts:222-230`): "a configuração dos lembretes é ajuste do app, não prontuário. A conduta
(plano alimentar, receita do suplemento) fica nos registros próprios (Res. CFN 594/2017; Res. CFN 656/2020, art. 3º, XI e
XII). Por isso a equipe apaga de fato, e a exclusão atendida apaga na hora, como as notificações no aparelho e as
conversas da IA Nutri […]; o `audit_log` guarda quem criou, alterou e excluiu, sem o conteúdo." O comentário da `0119`
(`:6`) e o de `lembretesDoPaciente` dizem que a configuração "é parte da conduta" para justificar a **auditoria**. As duas
leituras se somam: o nome do suplemento e o texto livre são escritos pela nutricionista sobre o paciente, então as escritas
e as leituras são auditadas como qualquer escrita sobre o titular (regra 8); mas, para fins de **guarda**, a configuração
não é prontuário — o registro clínico da conduta é o plano e a receita —, então não segue o prazo de guarda do
prontuário e sai na hora.

- **Exclusão atendida** (`atenderPedidoExclusao`): `lembretes_pausados_em` vai a nulo no mesmo UPDATE que leva o paciente a
  `bloqueado` (`lgpd.ts:177`) e os lembretes são apagados (`:231`; as marcas em cascata) **depois** desse UPDATE (o
  `lembretes_rotina_sem_apagar` só deixa a sessão `nutri` apagar o desligado pelo paciente com o titular `bloqueado`) e
  **depois** da trava do tenant de `cancelarTarefas` (ordem paciente → tenant → linhas, porque o `marcar` do worker segura o
  tenant `FOR SHARE` antes de gravar a marca; apagar antes faria um ciclo).
- **Anonimização** (`anonimizarVencidos`, contexto `worker`): limpa a pausa (`lgpd.ts:580`) e apaga os lembretes gravados
  depois do bloqueio (`:585`).
- **Exportação** (`montarDados`, `src/modules/pacientes/exportacao-job.ts`): `paciente.lembretesPausadosEm` (`:200`) e a
  chave nova `lembretesDeRotina` (`:308`: `tipo`, `config`, `texto`, `ligado`, `desligadoPeloPacienteEm`, `criadoEm`), nos
- **Anonimização** (`anonimizarVencidos`, contexto `worker`): limpa a pausa (`lgpd.ts:592`) e apaga os lembretes gravados
- **Anonimização** (`anonimizarVencidos`, contexto `worker`): limpa a pausa (`lgpd.ts:604`) e apaga os lembretes gravados
  depois do bloqueio (`:583`).
- **Exportação** (`montarDados`, `src/modules/pacientes/exportacao-job.ts`): `paciente.lembretesPausadosEm` (`:118`) e a
  chave nova `lembretesDeRotina` (`:181`: `tipo`, `config`, `texto`, `ligado`, `desligadoPeloPacienteEm`, `criadoEm`), nos
  dois escopos (equipe e titular), sem a marca de envio nem quem criou. A chave `lembretes` continua sendo a das mensagens
  das consultas (Plano 05).

**Lembretes por dia (Plano 19, RN-247 f, CS-233, D28).** `DiaDaSemana` e `rotuloDosDias` passaram a morar em
`src/modules/plano-alimentar/dias.ts` (reexportados por `lembretes/config.ts` e `lembretes/constantes.ts` para quem já
importava). A leitura do worker traz `dias_semana` de cada refeição do plano publicado, e `planoDoDia` pula a refeição
que não vale no dia (numa terça, sai o "Almoço" de seg–sex às 12:00 e não o de sáb–dom às 13:00); o "já registrou?" do
pedido de registro no diário olha só as refeições de hoje (`registradasNoDiario`, `envio.ts:118`: o rótulo da
"Colação" de sábado não cala a de terça); na tela da equipe, o previsto de hoje e o teto de 24 por dia contam as
refeições de cada dia (seg–sex e sáb–dom não se somam). Os **avisos de horário** da equipe (refeição fora da janela das
06:00 às 22:00, `refeicoesForaDaJanela`) continuam olhando o plano inteiro: a "Ceia" só de sábado às 22:30 aparece no
aviso numa segunda (divergência #28).

---

### 5.3.10 Aviso do plano alimentar por WhatsApp (PD-134, proposta 1, Opção A)

Decisão do dono de 15/12/2026 (backlog PD-134): a nutricionista pode avisar o paciente, por WhatsApp, de que o plano
publicado mudou. **Só o aviso com o link do app** — a Opção B (o PDF anexado, canal não oficial Evolution/Baileys) não entrou.

- **Tipo reaproveitado.** `plano_novo` já existia (push + e-mail automáticos na publicação, `avisarPlanoNovo`,
  `src/modules/portal/avisos.ts`). O aviso por WhatsApp é a mesma `plano_novo` no canal `whatsapp`, **manual**: sem tipo
  novo no CHECK `notifications_tipo_valido` e sem mudança na política da recepção (`plano_novo` já está em
  `TIPOS_FORA_DA_RECEPCAO`: a recepção não lê nem grava o aviso, e a tela do plano é `requireNutri`).
- **Fluxo.** Botão "Avisar por WhatsApp" na tela do plano publicado (`SecaoAvisoWhatsapp`,
  `src/app/painel/pacientes/[id]/plano-alimentar/aviso-whatsapp.tsx`; só com `plano.status = 'publicado'` e o paciente não
  bloqueado) → `avisarPorWhatsappAction` (`actions.ts`, `requireNutri`) → `avisarPlanoPorWhatsapp`
  (`src/modules/plano-alimentar/aviso-whatsapp.ts`, só a sessão `nutri`): trava o paciente (`carregarPacienteParaEscrita`),
  confere o plano publicado do paciente da URL (só colunas de controle, sem `auditRead`), os motivos e o limite, grava a
  linha (`agendada_para` = agora, ou as 08:00 no horário silencioso — não é resposta a uma ação do paciente) e o
  `recordAudit` (`criar`, entidade `plano_aviso_whatsapp`, `entidade_id` = o plano; "Avisou o plano por WhatsApp" no
  Histórico) e chama `dispararEnvio`. O envio é do motor (5.3.5): conexão, opt-in, telefone, cota e ritmo conferidos de novo
  na hora; nada fora do módulo de notificações chama a Evolution.
- **Texto** (`MSG_AVISO_PLANO_WHATSAPP.texto`, `src/modules/notificacoes/aviso-plano.ts`, arquivo puro): "{nome de exibição}:
  olá, {primeiro nome}! Seu plano alimentar foi atualizado. Abra no app: {APP_URL}/p/plano?v={tenant}". Montado no envio
  (`textoWhatsapp(c, deps)`, sem `conteudo_selado`) e igual à prévia da tela. Nenhum dado de saúde (alimento, quantidade,
  peso, meta). É a exceção, decidida pelo dono, ao "nada de endereço de acesso no WhatsApp" (convite e lembretes): o link
  só abre o portal, que pede login — não é credencial, não leva token.
- **Motivos** (`motivoParaNaoAvisar`, na ordem do motor): `whatsapp_desligado`, `whatsapp_desconectado`, `paciente_inativo`,
  `sem_acesso_app` (novo, paciente sem conta: o link não serve; também no motor, `motivoParaIgnorar`, para a conta perdida
  depois do clique), `sem_optin`, `sem_telefone`, `cota_esgotada` (uso do mês com as `enviando`). A tela desabilita o botão
  com o texto (`aria-describedby`); a ação recusa com o mesmo texto e não grava nada.
- **Limite.** No máximo 1 aviso por plano a cada 6 h (`JANELA_AVISO_PLANO_WHATSAPP_MS`): conta o último `plano_novo`/`whatsapp`
  do paciente criado depois do `publicado_em` da versão e que não ficou `ignorada`. Versão nova publicada pode ser avisada já.
- **Testes.** `src/modules/notificacoes/aviso-plano.test.ts` (texto, motivos, limite, cota), `src/modules/plano-alimentar/aviso-whatsapp.test.ts`
  (banco: linha, registro, limite por plano, motivos, cota, silêncio, papéis, RLS da recepção, envio pelo provedor falso),
  `src/app/painel/pacientes/[id]/plano-alimentar/aviso-whatsapp-action.test.ts` (sessão, recepção, outro paciente/consultório)
  e `aviso-whatsapp.test.ts` (a seção, renderToStaticMarkup). Sem E2E: o envio imediato depende da hora (silêncio 21h–8h).

## 5.4 Canais

### 5.4.1 E-mail (INT-02)

- Transporte em `src/email/transport.ts`: `resendTransport` (API do Resend) ou `mailpitTransport` (dev e CI).
  `transportFromEnv` escolhe por `EMAIL_TRANSPORT` (padrão `resend` em produção, `mailpit` fora; `src/env.ts`).
  `RESEND_API_KEY` é obrigatória com `resend`; `MAILPIT_URL` com `mailpit`.
- Modelos: componentes React em `src/email/templates.tsx`, renderizados por `renderEmail`.
- Lembretes e avisos do motor: chave de idempotência `notificacao:<id>:<início da consulta>` (`enviarEmail`). A
  repetição não duplica no Resend.
- E-mails fora do motor (código da página pública, avisos à nutricionista, plano novo, exportação) vão pela fila `email`
  (3 novas tentativas a partir de 60 s, `src/jobs/queues.ts`). Plano 10A: `documento_novo`, `documento_link` (paciente
  sem conta, link de uso único), `codigo_documento` (código de 6 dígitos do link) e `documento_atualizado` (cancelamento),
  todos neutros, sem o tipo do documento nem itens ([cap. 9](09-documentos-assinados.md#943-entrega-recebimento-e-cancelamento)).
  Plano 27: `questionario_link` ("Questionário antes da sua consulta"; primeiro nome, consultório, data e hora da
  consulta ou "antes do seu próximo atendimento", validade e o botão "Responder questionário" para `/questionario/<token>`),
  neutro: nem o nome do modelo nem as perguntas ([§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2)).
- E-mail da nutricionista vem de `user` (`src/modules/agenda/aviso-nutri.ts`, na lista de exceções da regra 1). O nome do
  paciente vai só no corpo, nunca no assunto (INT-02).

### 5.4.2 WhatsApp pela Evolution API (INT-01, P05 D1–D5)

**Provedor.** Interface `ProvedorWhatsapp` (`src/modules/notificacoes/whatsapp/provedor.ts`): `enviarTexto`, `conectar`,
`estado`, `desconectar`. Três implementações:

| Modo | Arquivo | Quando |
|---|---|---|
| `evolution` | `whatsapp/evolution.ts` | `EVOLUTION_API_URL` e `EVOLUTION_API_KEY` presentes |
| `sandbox` | `whatsapp/sandbox.ts` | `WHATSAPP_SANDBOX=1` (dev, CI, E2E): a mensagem vira e-mail no Mailpit para `<número>@whatsapp.sandbox`. Recusado em produção por `src/env.ts` |
| `fake` | testes | Vitest |

`modoWhatsapp`/`provedorDoAmbiente` (`whatsapp/ambiente.ts`) decidem. Sem provedor, as linhas viram
`whatsapp_desligado` e os lembretes seguem por e-mail e push.

**Instância por tenant (P05 D2).** `nd-<tenantId>` (`instanciaDoTenant`, `whatsapp/conexao.ts`). A nutricionista
conecta pelo QR em `/painel/whatsapp`. Um bloqueio do número atinge só aquele consultório. Estado em
`whatsapp_conexoes` (migrations `0057`/`0058`, `staff_only`, uma linha por tenant).

**Envio.** `POST /message/sendText/{instância}` com texto simples, timeout de 10 s. Nenhuma mensagem leva link; o texto
cita o e-mail mascarado (`emailMascarado`: `a***@dominio`). Lembretes terminam com "Responda 1 para confirmar ou 2 se
precisar remarcar." (`textoWhatsapp`).

**Webhook autenticado por JWT da instância (P05 D4).**

```mermaid
sequenceDiagram
  participant EVO as Evolution
  participant R as /api/webhooks/whatsapp
  participant DB as Postgres
  participant W as Worker
  Note over EVO: jwt_key da instância = HKDF(EVOLUTION_WEBHOOK_SECRET, "nd-tenant")
  EVO->>R: POST Authorization: Bearer JWT HS256 + corpo
  R->>R: corpo até 256 KB; instance → tenant
  R->>R: verificarJwtWebhook(chave da instância do corpo)
  alt inválido
    R-->>EVO: 401 (a Evolution não repete)
  end
  R->>R: classificarEvento (reduz ao mínimo)
  R->>DB: BEGIN; consumirLimite(marca do pedido, 1)
  R->>DB: send whatsapp-evento (evento cifrado); COMMIT
  R-->>EVO: 200
  W->>DB: processarEventoWhatsapp
```

- `chaveDoWebhook(segredo, instância)` (`whatsapp/jwt.ts`) deriva a chave por HKDF com o rótulo
  `nutridebby:webhook-jwt:<instância>`. O segredo-mestre nunca sai do app. Um JWT de um consultório não vale para outro.
  `conectar` reconfigura o webhook a cada conexão, com o cabeçalho `jwt_key` (`evolution.ts`). Trocar o segredo exige
  "Conectar WhatsApp" de novo em cada consultório.
- `verificarJwtWebhook`: só `alg = HS256`, HMAC em tempo constante, grafia canônica da assinatura, `exp` com folga de
  60 s, `iat` aceito até 60 s no futuro (`FOLGA_S`; `src/modules/notificacoes/whatsapp/jwt.ts:51`), validade máxima de 900 s, `app = 'evolution'`, `action = 'webhook'`.
- **Anti-repetição**: o JWT da Evolution não tem `jti`. A marca é `HMAC(JWT + SHA-256 do corpo)` (`marcaDoPedido`),
  gravada em `public_rate_limits` na **mesma transação** do evento na fila, pelo tempo em que o JWT pode ser aceito
  (`aceitoPorS`). Pedido repetido → **200 sem efeito**. Se enfileirar falhar, não fica marca e a repetição da Evolution
  passa.
- **Endereço interno**: em produção, `src/env.ts` exige `EVOLUTION_WEBHOOK_URL` com host interno (nome de serviço ou IP
  privado). URL pública só com `EVOLUTION_WEBHOOK_URL_PUBLICA=1`.
- Sem `EVOLUTION_WEBHOOK_SECRET`, a rota responde 404 (WhatsApp desligado).
- Nada do corpo vai para log (traz número, texto e `apikey`).

**Eventos tratados** (`classificarEvento`, `processarEventoWhatsapp` em `whatsapp/webhook.ts`):

| Evento | Tratamento |
|---|---|
| `messages.upsert` | Texto reduzido na rota a `confirmar`/`remarcar` (`interpretarResposta`, `whatsapp/respostas.ts`: "1", "sim", "confirmo"… / "2", "remarcar", "não posso"…, sem acento, até 60 caracteres). O texto nunca é gravado, enfileirado nem logado. Grupos, mídia, `@lid` e outros textos → 200 e descartados |
| `messages.update` | Status só avança (`enviada` → `entregue` → `lida`). ERROR de enviada → `falhou` e `fallbackPorEmail` |
| `connection.update` | Estado e número da própria instância. Queda → no máximo um e-mail "Seu WhatsApp foi desconectado do NutriDeby" a cada 6 h (`INTERVALO_AVISO_DESCONEXAO_MS`, `atualizarEstadoConexao`) |

**Resposta "1"/"2" (US-035).** Vale para o lembrete de WhatsApp enviado àquele número (o `provider_jid` gravado no
envio) nas últimas 26 h (`JANELA_RESPOSTA_MS`), de consulta futura e ativa. A ação roda como o próprio paciente
(`semConta: true`) e reconfere o início sob trava. As mensagens de volta têm teto (`respostasDevidas`): no máximo uma
resposta de WhatsApp de cada tipo por horário da consulta; no "2", um e-mail "Remarcar sua consulta" com o link atual,
de novo só se o "2" abrir um pedido novo e o último e-mail tiver 60 min ou mais (`INTERVALO_EMAIL_REMARCAR_MS`).

**Fallback por e-mail.** WhatsApp de lembrete que falhou de vez (no envio, preso em `enviando` ou ERROR no webhook) faz
o e-mail do mesmo lembrete voltar a `pendente`, se ele tinha falhado (`fallbackPorEmail` em `agendar.ts`, que mora lá
para a rota do webhook não importar o motor).

### 5.4.3 Push web com VAPID (INT-03, P05 D19, P06 D7, D26)

**Envio só no worker.** `src/modules/notificacoes/push.ts` importa `web-push`; nenhuma rota importa esse arquivo (guarda
em `push.test.ts`). `pushDoAmbiente` exige `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` juntas;
`src/env.ts` confere formato e se as duas chaves são do mesmo par. O app lê só `VAPID_PUBLIC_KEY`, para entregar ao
navegador; tem de ser a mesma do worker.

**Endpoint aceito** (`endpointDePush`, `src/modules/notificacoes/push-endpoint.ts`): só `https`, porta padrão, sem
usuário/senha, forma canônica, host só com rótulos LDH e o mesmo host para o `new URL` e o `url.parse` legado (o que o
`web-push` usa). Só os serviços de `SERVICOS_DE_PUSH`: `fcm.googleapis.com`, `updates.push.services.mozilla.com`,
`*.push.apple.com`, `*.notify.windows.com`. Isso impede o worker de fazer POST para a rede interna.

**Resultado por dispositivo** (`webPushProvedor`): 404/410 → inscrição apagada; outro 4xx → definitivo; 429 e 5xx →
nova tentativa; sem resposta HTTP → repete só se o pedido nem saiu (`pedidoNaoSaiu`), senão incerto. `enviarPush` envia
a todos os dispositivos do vínculo: algum recebeu → `enviada`; algum incerto → `falhou` sem repetir. TTL até o início
da consulta, no máximo 24 h e no mínimo 60 s. Desde o Plano 17, o laço por dispositivo e a limpeza das inscrições
mortas ficam em `enviarAosDispositivos` (`src/modules/notificacoes/push-dispositivos.ts:44`), que `enviarPush` e os lembretes
de rotina (§5.3.9, TTL fixo de 1800 s) usam; o resultado `passageira` vira `repetir` só no motor das notificações.

**Texto neutro.** Nada de nome da nutricionista, do paciente, modalidade ou local (decisão do dono de 02/10/2026: a
tela de bloqueio revelaria com quem a pessoa se consulta). Textos em `pushDaNotificacao` (`mensagens.ts`): lembretes
"Você tem uma consulta amanhã às HH:MM." / "hoje"; avisos do portal com título "NutriDeby" e corpo fixo por tipo
(`AVISOS_DO_PORTAL`), abrindo `/p/inicio`, `/p/diario`, `/p/plano` ou `/p/conteudos` com `?v=<tenantId>`. Plano 27:
`questionario_novo` ("Sua nutricionista enviou um questionário para você responder.", abre `/p/inicio`; rótulo
"Questionário" em `ROTULO_TIPO`), sem e-mail nem WhatsApp pela linha de `notifications` (o e-mail do questionário vai
pela fila `email`, com o link assinado, §4.2.14).

**Recepção no aparelho** (`src/app/sw.ts`): o evento `push` mostra `{ titulo, corpo }`; `notificationclick` abre só
endereço da própria origem (`urlDaNotificacao`; senão `/p/inicio`).

**Inscrição pelo portal** (`src/modules/portal/push-inscricao.ts`, rota `POST`/`DELETE /api/p/push`):

- `inscreverAparelho` grava uma linha por vínculo ativo da conta (`push_subscriptions` tem `tenant_id` e `patient_id`,
  P05 D14, migrations `0060`/`0061`).
- Antes, `app_soltar_endpoint_push` (migration `0075`, `SECURITY DEFINER`, só na sessão de paciente) apaga o endpoint de
  toda **outra** conta em qualquer tenant (P06 D26: aparelho compartilhado).
- Na abertura do portal (`sincronizar`), se o endpoint não era desta conta, nada é gravado (409) e o navegador descarta
  a inscrição.
- `push_teste`: um pendente por vez por paciente e 1 min entre pedidos (`testeRecente`, trava
  `pg_advisory_xact_lock('push-teste', paciente)`).
- A rota limita 20 pedidos a cada 10 min por conta, em memória (`criarLimite` em `src/app/api/p/push/route.ts`; P08 D10,
  uma réplica).
- O "Sair" do portal cancela a inscrição no servidor e chama `unsubscribe()` no navegador (`src/app/p/sair-portal.tsx`;
  o Safari < 17 ignora o `Clear-Site-Data`).

---

## 5.5 Portal do paciente (`/p`, Plano 06; layout G no Plano 16)

### 5.5.1 Sessão, vínculos e termo

A conta de paciente não tem tenant. Ela pode ser paciente de vários consultórios.

```mermaid
flowchart TD
  A["requirePaciente(path)"] --> B["requireUserComTenant(['paciente'])"]
  B --> C["vinculosComConsultorio (withConta: role conta, só SELECT em patients; a linha de tenants no join)"]
  C --> D{"escolherVinculo: ?v= válido, cookie nd_vinculo, 1 vínculo"}
  D -- "0 vínculos ativos" --> E["/p/sem-acesso"]
  D -- "2+ e sem escolha" --> F["/p/escolher"]
  D -- "?v= diferente do cookie" --> G["/api/p/vinculo grava o cookie e volta"]
  D -- ok --> H{"tenant suspenso?"}
  H -- sim --> I["/indisponivel"]
  H -- não --> J{"termo atual aceito neste consultório?"}
  J -- não --> K["/p/termo?volta=…"]
  J -- sim --> L["ctx: role paciente, tenantId, patientId, actorUserId, ip"]
```

- `src/lib/paciente-session.ts`: `requirePaciente` (páginas e Server Actions) e `requireApiPaciente` (rotas
  `/api/p/…`, com 403 e motivo). A regra é a mesma (`acessoDaConta`). Desde o P08-13 (S-7) o consultório vem no join
  dos vínculos (`vinculosComConsultorio`, sem reler `tenants`) e, nas páginas, a regra roda **uma vez por requisição**:
  `acessoDaRequisicao`, um `cache()` do React com a chave conta + `exigirTermo`, divide a leitura entre o layout e a
  página; o redirect fica com cada chamador; numa Server Action cada chamada relê; a API não usa o cache (§3.8 do
  capítulo 03; teste em `src/lib/paciente-session.cache.test.ts`).
- Contexto `conta` (P06 D2): `withConta(userId, fn)` sem `app.tenant_id`; a única política que libera linhas é
  `paciente_por_conta` em `patients` (só `SELECT`). Só `src/modules/portal/vinculos.ts` usa.
- Cookie `nd_vinculo` (P06 D3): só o `tenantId`, `httpOnly`, `SameSite=Lax`, 30 dias, reconferido a cada requisição.
  O `?v=` dos links de e-mail e push é só uma preferência.
- Termo (P06 D25): `termoAceito` em `consents` (`src/modules/portal/termo.ts`); versão atual em `TERMO_PACIENTE`.
- Escrita da sessão de paciente negada por padrão no banco (P06 D1; detalhes no capítulo de RLS).

### 5.5.2 Rotas e seções

Plano 16 (layout G, spec `docs/superpowers/specs/2026-10-08-nutridebby-app-paciente-g-design.md` §4.1): sai a barra de
7 abas no rodapé (P06 D23) e entram **cinco seções**, nesta ordem: Hoje, Jornada, Plano, Exames, Eu (na faixa do topo até a
Proposta B; desde o PR 3 da Proposta B, 13/12/2026, numa barra fixa embaixo, spec §18, RN-225 a RN-227).
Nenhuma URL mudou (C-195): as telas que não são seção marcam a seção pelo `tambem`.

| Seção | Rota | Também marca (`tambem`) | Título (h1) |
|---|---|---|---|
| Hoje | `/p/inicio` | `/p/diario` | "Olá, {primeiro nome}" (`MSG_G.titulos.hoje`) |
| Jornada | `/p/jornada` (nova) | `/p/evolucao`, `/p/agenda`, `/p/questionarios` (Plano 27) | "Sua jornada" (ou "Sua jornada desde {mês}") |
| Plano | `/p/plano` | `/p/compras`, `/p/conteudos` (G-D8 = a), `/p/metas` (Plano 27, PR 3) | "Plano de hoje" |
| Exames | `/p/exames` | — | "Meus exames" |
| Eu | `/p/perfil` | `/p/documentos`, `/p/meus-dados`, `/p/ajuda` (as subpáginas de `/p/perfil`, como `/p/perfil/ia` e `/p/perfil/lembretes` do Plano 17, marcam Eu pelo prefixo, `secaoDe`) | "Eu" |

- Fonte única: `SECOES_DO_PORTAL` (`src/app/p/navegacao.ts`). `secoesDoPortal({ exames })` tira "Exames" quando o
  consultório não recebe exames pelo app **e** o paciente não tem envio não cancelado (RN-192, G-D9 = a;
  `temEnvioVisivel`, só a existência, sem `auditRead`); a rota continua abrindo pelo endereço. `secaoDe(pathname)` e
  `itemAtual(pathname)` dizem a seção de uma rota (também nas subpáginas e nas telas do `tambem`).
- **Regra: toda página de `src/app/p/(portal)` marca exatamente uma seção.** O teste `src/app/p/navegacao.test.ts`
  ("RN-191: toda página de /p/(portal) marca exatamente uma seção") lista os `page.tsx` e quebra quando uma rota nova
  fica sem seção.
- Moldura de **servidor** (D10; Proposta B, PR 3): cada uma das cinco páginas de seção renderiza o seu cabeçalho claro
  (`CabecalhoSecao`, `src/components/portal/cabecalho-secao.tsx`, nas cinco (em Hoje com a data):
  `<header>` (`data-guia="faixa"` só em Hoje) com o h1 da seção, "Acompanhamento com {consultório}" e o logo, e o `AtalhoDaConversa`
  com o contador de novas) e, depois do `main`, a `NavInferior` (`src/components/portal/nav-inferior.tsx`: `<nav
  aria-label="Seções" data-nav-inferior>` `sticky bottom-0`, 5 ou 4 colunas iguais, ícone + rótulo, `aria-current="page"`,
  pílula e negrito na atual). A **regra de quais telas têm a barra** (RN-225): só as cinco telas de seção (as raízes
  `/p/inicio`, `/p/jornada`, `/p/plano`, `/p/exames`, `/p/perfil`); toda tela do `tambem` (diário, conversa, medidas, consultas,
  questionários, lista de compras, conteúdos, metas, documentos, meus dados, ajuda, opinião, lembretes, IA) e toda subpágina
  é de detalhe: `CabecalhoDetalhe`/`CabecalhoDaConversa` com "Voltar", **sem** a barra (a seção continua marcada pelo
  `secaoDe`, só para o "Voltar" e a guarda `navegacao.test.ts`). As telas de detalhe seguem com o cabeçalho colorido
  (`bg-faixa`); só as cinco seções deixaram a faixa. Por que não no `layout.tsx`: o layout não roda de novo na navegação
  entre telas (a lista de seções, com ou sem "Exames", e o número de mensagens saem da transação de cada visita, e a
  moldura de Hoje vem da transação da faixa) e a barra teria de adivinhar a tela por `usePathname` (JavaScript no cliente
  para o que hoje é servidor puro, e a navegação sem JavaScript é requisito); por isso cada página põe o mesmo par
  cabeçalho + barra, e o `h1` e o `header` não são `sticky` (o Next pula elementos fixos ao rolar a navegação: o primeiro
  elemento da página não pode ser fixo). A `NavInferior` recebe `atual` da página (sem `usePathname`), e o `globals.css`
  dá `scroll-padding-bottom` ao `html` quando há `[data-nav-inferior]` (WCAG 2.4.11: o campo ou o link que recebe o foco
  rola para acima da barra). O Faixa e a `NavSecoes` (faixa colorida com pílula branca) foram apagados. Padronização do corpo (lote B): o `<main>` dos detalhes de Eu e do Diário segue o de Hoje (`CORPO`); os fluxos fora do portal (`/p/escolher`, `/p/sem-acesso`, `/p/termo`, `/p/termo/opiniao`) repetem `mx-auto w-full max-w-md flex-1 space-y-4 px-4 pb-4 pt-2` (não usam `CORPO`). Cartões: `CARTAO`/`CARTAO_COMPACTO` numa definição só (`src/components/portal/estilos.ts`) e botões pelo `Botao`; só apresentação, sem mudar URL, texto nem nome acessível.
  `molduraDaSecao` (`src/app/p/moldura.ts`) devolve a marca e as seções (Jornada, Plano, Exames e Eu); com o
  recebimento desligado, decide o "Exames" numa transação própria (`temEnvioVisivel`). Hoje usa `molduraComExames(tenant, exames)` (mesmo arquivo) com o
  `exames` que `faixaDeHoje` (`src/modules/portal/hoje.ts`) já decidiu na transação da faixa (P08-13; §5.5.13). A regra
  RN-192 (`Boolean(tenant.examesPacienteAtivadoEm) || envio não cancelado`; desde o Plano 22, PR 3, `|| exame liberado`,
  §5.5.15) fica num lugar só, `examesVisiveis` (`src/modules/portal/exames-enviados.ts`), chamada nos dois lugares,
  `molduraDaSecao` e `faixaDeHoje`, cada um com as consultas do seu contexto: termo novo entra nos dois (o teste `src/app/p/(portal)/inicio/page.test.ts`, "P08-13:
  a seção "Exames" da moldura é a que a faixa decidiu", confere o repasse). A cor da faixa é `--nd-faixa`, posta pelo
  `src/app/p/(portal)/layout.tsx` com `corDaFaixa` (§5.7.6).
- **"Voltar" é um link fixo** para o destino (Desvio 13), com o nome "Voltar para {destino}" (`MSG_G.voltarPara`): a seção
  ("Hoje", "Jornada", "Plano", "Eu") ou a lista de que o detalhe faz parte ("Minhas consultas", "Conteúdos"). Nas telas de
  detalhe nenhuma seção fica marcada na tela; a seção é dita pelo "Voltar para {seção}" (Desvio 14, G-D13 = a).
- Barra **"Ações"** (`BarraDeAcoes`, `src/components/portal/barra-de-acoes.tsx`, `<nav aria-label="Ações"
  data-guia="acoes">`), só em Hoje, fixa embaixo: "Foto da refeição" (`/p/diario?foto=1#registrar`; o campo já vem com
  `capture="environment"`, mas a câmera só abre com o toque, Desvio 6), "Enviar exame" (`/p/exames#enviar`, só com o
  recebimento ligado, RN-215) e "Agendar" (`/p/agenda/nova`, ou `/p/agenda` no teto de consultas futuras).
- "Sair" (RN-211, D12) fica no fim de Eu; continua no topo de `/p/escolher`, `/p/sem-acesso` e `/p/termo`
  (`CabecalhoSair`).
- "Nada some" (CS-190, §4.10 da spec): toda função do portal de antes do layout G é alcançável a partir de Hoje em até 2
  toques (3 em três linhas, Desvio 16, G-D14 = a). O dado do teste é a tabela `CAMINHOS` de `e2e/nada-some.spec.ts`.

| Rota | Função de domínio | Auditoria |
|---|---|---|
| `/p/inicio` (Hoje) | `muralDoPaciente` (`portal/mural.ts`) + `faixaDeHoje` (`portal/hoje.ts`: a mini-jornada, o `jaUsava` e o "Exames" numa transação, P08-13; desde o Plano 27, também os questionários abertos e as metas de hoje, §5.5.16 e §5.5.17) | `auditRead` por entidade (§5.5.11); agenda, conteúdos e documentos sem; o card de questionário sem; o de metas com (`metas`), só com metas |
| `/p/jornada` (nova) | `jornadaDoPaciente` (`portal/jornada.ts`) | `auditRead` de `atendimentos` e `antropometria` (§5.5.13) |
| `/p/plano` | `planoDoPaciente` (`portal/plano.ts`) | `auditRead` (P06 D22) |
| `/p/plano/refeicao/<id>` (nova) | `planoDoPaciente` + `respostasDeHoje` (`portal/diario.ts`); 404 fora do plano publicado | `auditRead` (o plano e, com resposta, o diário) |
| `/p/compras` | `listaDoPlano` (`portal/lista-compras.ts`) | `auditRead` |
| `/p/diario` | `diarioDoPaciente`, `registrarNoDiario` (`portal/diario.ts`); aceita `?refeicao=<uuid>&resposta=outra_coisa&foto=1` | `auditRead`; escrita pelo gatilho |
| `/p/evolucao` ("Todas as medidas") | `evolucaoParaPaciente` (`portal/evolucao.ts`) | `auditRead` |
| `/p/agenda`, `/p/agenda/nova`, `/p/agenda/<id>` | `consultasDoPaciente`, `agendarComoPaciente`, ações de 5.1.6 | sem `auditRead` (P05 D10) |
| `/p/conteudos`, `/p/conteudos/<id>` | `feedDeConteudos`, `conteudoDoPaciente` (`portal/conteudos.ts`) | sem `auditRead` (P07 D6) |
| `/p/exames` | envio e lista dos exames enviados ([cap. 11](11-exames-enviados.md)) | `auditRead` (cap. 11) |
| `/p/perfil` (Eu) | conta ("Conectado como"), consultório, documentos, lembretes (Plano 17, só com lembrete ligado pela equipe, `temLembretesNaTela`), notificações, instalar, privacidade, "Como usar o app", trocar de nutricionista, "Sair" | — |
| `/p/perfil/lembretes` (Plano 17; detalhe de Eu, destino do push de suplemento e de lembrete livre) | `meusLembretes`, `desligarMeuLembrete`, `pausarMeusLembretes` (`src/modules/lembretes/paciente.ts`; §5.3.9) | `auditRead` (entidade `lembretes`) só quando há lembrete; escritas pelo gatilho |
| `/p/ajuda` (nova) | `GUIA_PORTAL` (`src/modules/ajuda/portal.ts`), "Ver o tour de novo" | — |
| `/p/meus-dados/exportacoes/<id>` | destino do e-mail da exportação | — |
| `/p/documentos` (Plano 10A; marca "Eu", com o item "Você tem {n} documentos novos" no mural e "Ver meus documentos" em Eu) | `documentosDoPaciente`, `confirmarRecebimentoNoPortal` (`documentos/portal.ts`) | lista sem `auditRead` (Plano 10A, D17); o PDF com `auditRead` |
| `/p/metas` (Plano 27, PR 3; marca Plano) | `minhasMetas` (`src/modules/metas/paciente.ts`; [§5.5.17](#5517-metas-no-app-plano-27-pr-3)) | `auditRead` (entidade `metas`) só com metas |
| `/p/questionarios`, `/p/questionarios/<id>` (Plano 27; marcam Jornada) | `meusQuestionarios`; `abrirParaResponder`, `suasRespostas` (`src/modules/questionarios/paciente.ts`; [§5.5.16](#5516-questionários-no-app-plano-27-pr-2)) | lista sem `auditRead`; o formulário e "Suas respostas" com (entidade `questionario`) |
| `/p/escolher`, `/p/sem-acesso`, `/p/termo` | fora do layout do portal | — |

APIs: `POST /api/p/acesso`, `POST /api/p/diario` (multipart; desde o Plano 16, também `refeicaoId` e `resposta`,
§5.5.12), `POST`/`DELETE /api/p/push`, `GET /api/p/plano/pdf`, `GET /api/p/conteudos/<id>/pdf`,
`GET /api/p/documentos/<id>/pdf` (Plano 10A: `auditRead` + recibo "aberto"), `GET /api/p/vinculo`, `GET /api/p/ping`
(204, sem sessão), `POST /api/p/questionarios/<id>` (Plano 27, a resposta no app, §5.5.16), `POST /api/p/metas/<id>` (Plano 27, PR 3, o registro do dia, §5.5.17). O Plano 16 não criou rota de API, nem o Plano 17 (as escritas de Eu › Lembretes são Server Actions,
`src/app/p/(portal)/perfil/lembretes/actions.ts`). Os documentos não ficam na cópia offline (o service worker só guarda
`/p/plano`; teste em `src/app/sw-regras.test.ts`, sem mudança no Plano 16).

A leitura de dado de saúde pelo **próprio paciente** gera "Visualizou" com o ator = a conta do paciente (P06 D22).

### 5.5.3 PWA com Serwist

- Manifest (`src/app/manifest.ts`): `scope: '/p/'`, `start_url: '/p/inicio'`, `display: standalone`, sem
  `orientation` (WCAG 1.3.4), ícones gerados por `scripts/gerar-icones.ts` (P06 D21).
- Integração: `@serwist/turbopack` (`next.config.ts` com `withSerwist`; rota `src/app/serwist/[path]/route.ts`
  compila `src/app/sw.ts`). O registro é feito por `SerwistProvider` em `src/app/p/sw-provider.tsx`, com
  `swUrl="/serwist/sw.js"` e `scope: '/p/'`.
- O service worker usa `skipWaiting`, `clientsClaim` e o precache dos estáticos do build.

### 5.5.4 "Meu plano" offline (US-040, P06 D6)

Só "Meu plano" fica no aparelho. Regras em `src/app/sw-regras.ts`, usadas pelo service worker e pelo cliente.

| Item | Valor |
|---|---|
| Cache | `nd-plano-v1` (`CACHE_PLANO`), uma entrada: `/p/plano` |
| Quem grava | `guardarPlano`, a pedido da própria página (mensagem `{ tipo: 'plano', dono, versao }` de `GuardarPlano` em `src/app/p/plano-guardado.tsx`). A navegação pelo menu é `fetch` do roteador, não `navigate` |
| O que grava | Só resposta 200, `basic`, não redirecionada, `text/html`, de `/p/plano` (`podeGuardarPlano`) |
| Cabeçalhos da cópia | `x-nd-dono` (conta + vínculo), `x-nd-versao`, `x-nd-guardado-em`, `x-nd-build` |
| Validade | 30 dias (`VALIDADE_PLANO_MS`); renova se tiver mais de 1 dia (`RENOVAR_PLANO_MS`) |
| Rota "Meu plano" | `NetworkFirst`, 4 s de espera, não grava (`cacheWillUpdate: null`) |
| Outras navegações em `/p/` sem rede | `NetworkOnly` com `handlerDidError` → a cópia guardada |
| Selo | "Offline — exibindo última versão" quando `navigator.onLine` é falso ou o `GET /api/p/ping` falha em 5 s (`src/app/p/selo-offline.tsx`) |
| Marca da cópia (SUS-112) | A busca de `guardarPlano` leva `x-nd-copia: 1` (`CABECALHO_PEDIDO_DA_COPIA`); só então `/p/plano` desenha `<span hidden data-nd-copia-offline>` (`MARCA_DA_COPIA`). A navegação do paciente nunca leva o cabeçalho |
| Quando a rede volta (SUS-112) | `reloadOnOnline={false}` no `SerwistProvider`; `RecarregarAoVoltar` (`src/app/p/sw-provider.tsx`, refeito a cada endereço) chama `recarregarCopiaAoVoltar` (`sw-regras.ts`): na página viva não instala nenhum ouvinte (lista de permissão: diário, envio de exame, Hoje… nunca recarregam, e o que o paciente digita fica); na cópia (`ehCopiaOffline`), o `online` e o `nd:rede-voltou` (`EVENTO_REDE_VOLTOU`) passam por um caminho só, que recarrega no máximo uma vez com `navigator.onLine` e a página ficando (`deveRecarregarAoVoltar`). `vigiarSaida`: `beforeunload` marca a saída por 5 s, `pagehide` sem prazo; qualquer `pageshow` e o `visibilitychange` para `visible` desmarcam. Reload pulado porque a página saía fica pendente e é tentado de novo quando a saída desmarca |
| Ping do selo (SUS-112) | `vigiarRede` (`src/app/p/selo-offline.tsx`): fora com `navigator.onLine` verdadeiro (a cópia do NetworkFirst), o ping se repete a cada 15 s (`REPETIR_PING_MS`); de fora para dentro, dispara `nd:rede-voltou` na `window` |
| Conversa da IA Nutri (SUS-112) | O aviso "Sem conexão…" de uma pergunta que falhou sem rede sai quando `useOnline()` volta a verdadeiro (`avisoAoVoltarARede`), sem o reload que antes o limpava |

A cópia **sai**:

- no "Sair" (`/sair` responde `Clear-Site-Data: "cache", "storage"`, `src/app/sair/route.ts`) e pela chamada
  `esquecerPlanoGuardado`;
- na tela de login;
- quando o portal abre com outro dono (mensagem `{ tipo: 'dono' }` → `conferirDono`);
- quando a busca termina em `/entrar`, `/p/sem-acesso` ou `/indisponivel`, ou é redirecionada para fora do plano
  (`saiuDoPlano`, `PAGINAS_SEM_PLANO`);
- em `/p/escolher`, se o dono não for um vínculo que a conta ainda pode escolher (`esquecerPlanoGuardadoForaDe`);
- depois de 30 dias.

**Deploy novo.** O Serwist apaga do precache os estáticos do build anterior. Na ativação do service worker novo,
`renovarCopia` busca a cópia de novo (prazo de 10 s). Sem isso, o HTML guardado abriria offline sem estilo.

Nada de `/api`, foto ou PDF fica no aparelho. Nada da biblioteca de conteúdos fica offline (P07 D16).

**Refeição aberta offline (Plano 16, US-193, RN-208).** O service worker não mudou: sem rede, toda navegação em `/p/`
cai na cópia de `/p/plano`. Cada refeição da sanfona de `/p/plano` é um `<details id="ref-<id>">` (aberto quando é a
próxima). Aberta pelo endereço de uma refeição (`/p/plano/refeicao/<id>`, o "Ver a refeição" do mural), a cópia monta o
`AbrirRefeicaoDaUrl` (`src/app/p/(portal)/plano/abrir-refeicao-da-url.tsx`), que lê o caminho, abre essa refeição e rola
até ela. Os botões que gravam ("Comi assim" e os `LinkDeResposta` de "Comi outra coisa" e "Mandar foto do prato") ficam
desabilitados sem rede (`useOnline`, `src/components/portal/online.ts`) com o aviso "Sem conexão. Registre quando
voltar.". `/p/plano` **não** chama `respostasDeHoje`: a cópia guardada não leva o diário (a marca "No diário" fica no
mural e na refeição aberta). E2E: `e2e/app-paciente.spec.ts` ("offline…").

### 5.5.5 Acesso diário (CS-02, P06 D9, P08 D13)

`POST /api/p/acesso`, chamado uma vez quando o portal abre, faz duas coisas:

- `registrarAcesso` (`src/modules/portal/acesso.ts`): uma linha por paciente por **dia no fuso do tenant** em
  `access_events` (`ON CONFLICT DO NOTHING`).
- Reescreve o cookie de sessão com `Max-Age` de 30 dias (desliza junto com o banco; fecha o P06-11) e o `nd_vinculo`.

Retenção de 400 dias (`RETENCAO_ACESSOS_DIAS`), apagada tenant a tenant pelo job `agenda-limpeza`
(`limparAcessosAntigos`). Pedido de exclusão atendido e anonimização apagam na hora (`apagarAcessosDoTitular`).

### 5.5.6 Diário com foto (US-042, RN-07, P06 D10–D12)

```mermaid
sequenceDiagram
  participant Pac as Paciente
  participant API as POST /api/p/diario
  participant DB as Postgres
  participant FS as /data
  participant W as Worker (diario-foto)
  Pac->>API: refeição, texto, foto (até 10 MB)
  API->>DB: salvarArquivo(diario_foto_original): antesDaReserva = conferirLimite (trava do paciente, 10/dia)
  API->>FS: grava o original (tipo pelo conteúdo: jpg, png, heic)
  API->>DB: registrar: INSERT diary_entries (foto_status processando) + send diario-foto
  W->>FS: lê o original
  W->>W: HEIC: heic-decode (WASM), recusa acima de 40 MP pelo cabeçalho
  W->>W: sharp: rotate, JPEG até 1600 px, qualidade 80, sem EXIF/GPS
  W->>DB: salvarArquivo(JPEG) e aponta foto_path; apagarArquivo(original)
```

- Validação em `registrarNoDiario` (`src/modules/portal/diario.ts`): refeição da lista `REFEICOES_DO_DIARIO`; texto até
  2000 caracteres (`TEXTO_DIARIO_MAX`; as constantes `REFEICOES_DO_DIARIO`, `FOTO_DIARIO_MAX_BYTES` de 10 MB, `LIMITE_DIARIO_POR_DIA`, `TEXTO_DIARIO_MAX`, `COMENTARIO_MAX` e `MSG_DIARIO` ficam em `src/modules/portal/diario-constantes.ts:2-9`, sem banco, porque o formulário do cliente também as usa) contados em code points; texto ou foto obrigatório; sem `\0`.
- Limite de 10 registros por dia no fuso do tenant (`LIMITE_DIARIO_POR_DIA`), decidido com a linha do paciente travada
  (`conferirLimite`, P06 D12).
- Cota esgotada com texto → salva sem a foto ("Registro salvo sem a foto."); só a foto → erro da cota.
- Conversão em `src/modules/portal/diario-foto-job.ts` (`converterFotoDoDiario`), só no worker. O `sharp`
  pré-compilado lê HEIF só com AV1, então o HEIC do iPhone passa por `heic-decode` (P06 D10). `MAX_PIXELS` =
  40 milhões: o modo HEIF Max de 48 MP do iPhone vira "falhou", de propósito (memória do worker; comentário no arquivo).
  O pipeline JPEG é `paraJpegSemMetadados` (`src/lib/jpeg.ts`).
- Paciente bloqueado ou anonimizado durante a conversão → foto "removida", sem JPEG.
- Rede de segurança: `expirar-diario-foto` a cada 15 min (`expirarFotosPendentes`). Registro em "processando" há mais
  de 30 min sem job vivo vira "falhou" e o original (com EXIF/GPS) sai do disco e da cota. Não reconverte (uma foto que
  derrubou o worker o derrubaria de novo).
- O paciente só cria; não edita nem apaga (P06 D11). O banco também confere o que ele grava
  (`paciente_diario_insert`, migration `0080`).
- O original (`foto_original_path`) nunca é assinado para o portal (`paraRegistro`).

### 5.5.7 Comentários da nutricionista (US-043, P06 D13)

`src/modules/portal/diario-nutri.ts`:

- `feedDeDiarios`: registros recentes de todos os pacientes, não vistos primeiro; leitura auditada por paciente.
- `abrirRegistro`: preenche `visto_pela_nutri_em` só na primeira vez.
- `comentarRegistro`: um comentário por registro, até 1000 caracteres, corrigível. O push "Sua nutricionista comentou
  seu diário" sai **só no primeiro** (`avisarComentario`). Paciente bloqueado ou anonimizado recusa.

### 5.5.8 Evolução, lista de compras, plano

- "Todas as medidas" (`/p/evolucao`, P06 D14; título e tabela do Plano 16): peso, IMC e circunferências; "% de
  gordura" só com `tenants.mostrar_perc_gordura_paciente`; dobras, densidade e exames nunca (`evolucaoParaPaciente`). Uma
  tabela "Medidas por avaliação" (`TabelaMedidas`) e os gráficos com título visível. As "Orientações recebidas" saíram
  daqui (Desvio 12): moram na Jornada (§5.5.13), que as lê e audita. Com "Não mostrar peso no app", peso e IMC saem no
  módulo (§5.5.14). Sem nenhuma série que o paciente possa ver (ex.: peso oculto e avaliações só de peso e altura), a
  tela mostra o texto neutro "Nenhuma medida para mostrar." (`MSG_JORNADA.semMedidas`), não o "Registre mais uma
  avaliação para ver a evolução" — que diria que houve medição (RN-214; revisão final do Plano 16). Com série mas nada a
  comparar, continua o `MSG_POUCOS_DADOS`.
- Lista de compras (RN-13, P06 D15): itens principais do plano publicado × dias (1 a 14, padrão 7), agrupados pelo
  grupo do alimento (`listaDeCompras`). Desde o Plano 19 (RN-248), cada item conta só nos dias da janela em que a
  refeição vale, a partir de hoje, e o texto livre fica fora (§5.5.15). Arredonda a 1 casa antes de escolher g ou kg (`quantidadeTexto`: 999,99 g →
  "1,0 kg"). A marcação "comprado" fica no `localStorage` com a chave `nd-compras:<id do plano>`
  (`src/app/p/(portal)/compras/marcacao.ts`) e é apagada no "Sair", no login e na troca de dono.
- "Meu plano" (`planoDoPaciente`): a RLS só entrega plano não rascunho (`paciente_sem_rascunho`); liga
  `liberarReceitasDoPlano` para o cartão "Sugestão de receita" (5.6.4). `versaoDaCopiaOffline` define a versão da cópia
  offline. Plano 16 (US-193): a página vira uma sanfona de refeições (`RefeicaoDetalhe`; o `summary` sem `flex`, para não
  perder o marcador), com "Cerca de {n} kcal" só com `mostrarCalorias`; refeições sem horário no fim (`proximaRefeicao`
  ignora refeição sem horário). A sugestão de receita fica dentro da refeição: 2 toques para a próxima (que já vem aberta)
  e pelo "Ver a refeição" do mural, 3 para as outras (Desvio 16, G-D14 = a). Plano 19: a página abre no dia de hoje,
  com os outros dias em "Ver outros dias", o texto livre e "Ligado ao seu plano" (§5.5.15).

### 5.5.9 Pedidos do titular (US-046, P06 D16, D17)

`src/modules/portal/meus-dados.ts`:

- `pedirMeusDados`: o mesmo job de exportação da US-018 com `data_exports.escopo = 'titular'` (sem notas privadas,
  etiquetas nem planos em rascunho; com o diário e as fotos). No máximo 1 a cada 24 h; até 3 tentativas em 24 h
  contando as falhas (`TENTATIVAS_TITULAR_24H`).
- `pedirExclusao`: `privacy_requests` `exclusao`/`aberto`, prazo de 15 dias no fuso do tenant, um aberto por vez
  (índice único parcial, migration `0078`). E-mail "Seu pedido foi registrado"; aparece no quadro "Pedidos do titular"
  do painel.

### 5.5.10 Agenda e perfil no portal

- Agenda (P06 D19): as mesmas funções do Plano 05; "Minhas consultas" mostra as próximas e as 10 últimas. A sigla do fuso
  aparece quando o fuso do aparelho difere do do tenant (`src/app/p/quando-local.tsx`, RN-06).
- Agenda, tela nova (31/12/2026): o dia em destaque (`data-da-consulta.tsx`, `aria-hidden`: a data inteira está no texto) e a
  situação com cor de reforço em "Minhas consultas" e "Sua consulta"; `agendar-form.tsx` com a semana entre setas; os horários
  em colunas num cartão por dia (`src/components/seletor-horarios.tsx`, o mesmo da página pública e do link da consulta).
- Eu (antes "Perfil"; seções por assunto no Plano 16: Conta com "Conectado como {e-mail}", Consultório com o logo
  sobre fundo branco, Documentos, Notificações, Instalar o app, Privacidade, "Como usar o app" e "Sair"; "Trocar de
  nutricionista" com 2+ vínculos; desde o Plano 17, "Lembretes" com "Ver meus lembretes" entre Documentos e Notificações,
  só com lembrete ligado pela equipe, §5.3.9). Privacidade abre com o texto da RN-214 ("Algumas informações do acompanhamento podem não
  aparecer no app, a critério da sua nutricionista. Suas medidas, registros e documentos estão na cópia dos seus dados
  (Baixar meus dados)."), o mesmo para todo paciente. Desde o Plano 15, o bloco "IA Nutri" fica ao lado do de "Uso de inteligência
  artificial (IA)" da 14A, com a situação ("Você autorizou em …", "Você desativou em …"), "Desativar a IA Nutri e apagar
  as conversas" (só com o aceite vigente) e "Ler as conversas"; aparece com qualquer evento de consentimento ou conversa
  guardada, também com o paciente bloqueado, o consultório desligado, a pausa ou sem `IA_PROVEDOR` (`blocoIaNutriDoApp`,
  [§10.14.6](10-ia.md#10146-consentimento-revogação-e-o-esqueleto-rn-171-rn-182-d22-d26-d32-dp-17)). Notificações (P06 D20): "Receber lembretes por WhatsApp"
  (`preferenciaWhatsapp`, `src/modules/portal/perfil.ts`). Desmarcar grava `whatsapp_optout_em`; marcar exige telefone
  e grava opt-in com origem `paciente`. O gatilho `paciente_colunas` (migration `0085`) só deixa a sessão de paciente
  mudar essas colunas, `user_id` (aceite do convite) e `updated_at`.

### 5.5.11 Hoje: o mural (Plano 16, US-191, §4.3)

Hoje é **leitura**: nenhuma tabela nova, nada gravado para o mural existir (spec §4.3, C-191). O mural não é chat
(RN-193): não tem campo de texto (o E2E confere que o `main` de Hoje não tem `textarea` nem `input` de texto) e o rodapé
fixo (`MSG_MURAL.rodape`) diz que os registros do diário ficam visíveis para a nutricionista, que o mural não é uma
conversa com a nutricionista nem tem prazo de resposta, que a IA Nutri, quando liberada, é um programa e responde só
sobre o plano (Plano 15, D34: a frase antiga "Este app não é um canal de conversa" deixou de ser verdade; emenda à spec
G, C-191/RN-193), e manda ligar 192 em emergência. A IA Nutri é tela própria dentro de Plano (`/p/plano/ia`), nunca
conversa no mural ([§10.14.10](10-ia.md#101410-telas-textos-fixos-e-manual-guiado)); o único item dela em Hoje é o
convite único "A IA Nutri está disponível para você." ("Aviso do app", com "Agora não" por 30 dias).

```mermaid
flowchart LR
  H["Hoje (inicio/page.tsx)"] --> M["muralDoPaciente (mural.ts): 1 withTenant"]
  H --> FH["faixaDeHoje (hoje.ts): 1 withTenant"]
  FH --> MJ["miniJornadaNaTransacao + jaUsavaOAppNaTransacao + temEnvioVisivelNaTransacao"]
  M --> F["FontesDoMural"] --> C["comporMural (mural-regras.ts, puro)"] --> L["MuralLista"]
```

- **Duas camadas.** `muralDoPaciente(ctx, tenant, agora)` (`src/modules/portal/mural.ts`) só busca as fontes, numa
  transação com o contexto do paciente (a RLS entrega só as linhas dele): o plano publicado por `lerPlanoNaTransacao`
  (`comMedidas: false`, sem liberar receitas), o diário da janela (com `paraRegistro`), os envios de exame não cancelados
  (com `situacaoParaPaciente`), a próxima consulta dos próximos 7 dias (`listarConsultasNaTransacao`), os conteúdos novos
  (`conteudosNovosNaTransacao`, `portal/conteudos.ts`) e a contagem de documentos novos (`novosNoPortalNaTransacao`,
  `documentos/portal.ts`, que é também o corpo de `novosNoPortal`). `comporMural(fontes, agora, fuso)`
  (`src/modules/portal/mural-regras.ts`, puro) decide os itens, a ordem, os textos e a autoria.
- **Janela e limites** (RN-195, RN-196, RN-199): 7 dias (`JANELA_MURAL_DIAS`), até 40 itens (`MAX_ITENS_MURAL`, os mais
  recentes), refeição do plano a partir de 90 min antes do horário (`ANTECEDENCIA_REFEICAO_MIN`; só refeições com
  horário; a primeira do dia leva a saudação "Bom dia/Boa tarde/Boa noite, {nome}."), até 3 conteúdos
  (`MAX_CONTEUDOS_NO_MURAL`), leitura do diário com teto de 100 linhas (`LIMITE_DIARIO_NO_MURAL`). Hoje em ordem
  crescente; os dias anteriores num `<details>` "Dias anteriores", um `h3` por dia. A consulta e os documentos novos
  entram em Hoje na hora da leitura, sem hora própria (D13); plano novo e conteúdo novo, na data da publicação. O resumo
  da refeição usa os nomes do plano, até 4, com a primeira letra minúscula (Desvio 8, risco R6).
- **Autoria visível** (RN-194, C-197, §11.1): todo item diz o autor **no texto**, não só pelo lado ou pela cor do balão —
  "Você" (registro do paciente), "Aviso do app" (tudo o que o sistema compõe, em 3ª pessoa ou impessoal, sem elogio,
  conselho ou ordem) ou "Sua nutricionista comentou seu registro ({refeição}, {dia} às {hora})" (o comentário dela,
  verbatim, com borda de destaque). Nenhum texto do sistema fala pela nutricionista.
- **Vazio:** sem plano publicado, "Nada por aqui ainda. Quando sua nutricionista publicar seu plano, suas refeições
  aparecem aqui." (`MSG_MURAL.vazio`); com plano e nada para hoje, "Nada para agora. Suas refeições aparecem aqui perto do
  horário de cada uma." (`MSG_MURAL.nadaAgora`). A decisão é pelo dia, não pelo mural todo.
- **Auditoria** (RN-200, regra 8): `auditRead` **uma vez por entidade** lida com dado de saúde — `plano_alimentar`
  (dentro de `lerPlanoNaTransacao`, com o id do plano), `diario` e `exames_enviados` (só quando há linhas). Agenda,
  conteúdos e a contagem de documentos não (P05 D10, P07 D6, 10A D17). A mini-jornada audita `antropometria` na transação
  da faixa (`faixaDeHoje`, P08-13), só quando lê o peso (Desvio 4). Uma abertura de Hoje gera até quatro "Visualizou" (cinco com o card de metas do Plano 27; risco R5; medido na
  carga e no runbook, PM-G11).
- **Por que não há tabela de mensagens.** A spec escolheu um mural composto na hora (spec C, D24 = b): nada a moderar,
  reter, exportar ou anonimizar além do que já existe, e nenhuma promessa de resposta. Item novo no mural = uma fonte nova
  em `FontesDoMural` + um `case` em `comporMural` e em `MuralLista`, com o `auditRead` da entidade se for dado de saúde.
- **Componentes:** `MuralLista` (`src/app/p/(portal)/inicio/mural-lista.tsx`, `<ol aria-label="Hoje">`; o primeiro item
  de refeição leva `data-guia="respostas"`), `ConfirmarNoMural` (confirmar presença na consulta; `role="status"` sempre
  montado), `CartoesDoAparelho` (ativar notificações e instalar, dispensáveis por 30 dias com a chave
  `nd-cartao:<conta>:<cartão>`, apagadas no "Sair" e no `/entrar`, Desvio 9; desde o Plano 17, com lembrete ligado pelas
  duas partes — `temLembretes` —, o cartão de notificações diz "Ative as notificações para receber os lembretes da sua
  nutricionista.", com a mesma chave de dispensa), `AtualizarAoVoltar` (`router.refresh()`
  quando a aba volta a ficar visível), `GuiaDoPortal` (§5.8.4) e a faixa com a `MiniJornada`. Plano 27: o card
  "Questionário para responder" no topo do `main` (§5.5.16) e, depois de `CartoesDoAparelho`, o card "Metas de hoje"
  (`CardMetas`, §5.5.17), que soma um "Visualizou" de `metas` à abertura de Hoje quando há metas.
- **Nada em log** (regra 3, RNF-196): nem texto do diário, nem nome de refeição, nem medida; nenhum push novo (RN-209). O
  Plano 17 reabriu de propósito o push por horário de refeição (spec dos lembretes §1), num motor à parte, fora do mural
  (§5.3.9).

### 5.5.12 Respostas no diário (Plano 16, US-192, RN-197, RN-198)

A resposta "Comi assim" / "Comi outra coisa" é um **registro do diário** com duas colunas novas em `diary_entries`
(migration `drizzle/0106_app_paciente_g.sql`, só aditiva, sem dado nem `DISABLE TRIGGER`):

| Coluna / CHECK | Regra |
|---|---|
| `resposta text` | `null` (registro comum) ou `'como_no_plano'`/`'outra_coisa'` (`diary_entries_resposta_valida`) |
| `refeicao_do_plano text` | presente se e só se `resposta` presente, 1 a 80 caracteres (`diary_entries_refeicao_do_plano`) |
| `refeicao_slot text` (Plano 17, `drizzle/0121_diario_refeicao_slot.sql`, só `ADD COLUMN`) | anulável, sem CHECK: o mesmo rótulo `"{nome} · {HH:MM}"`, gravado por `registrarNoDiario` sempre que o registro vem de uma refeição do plano (`refeicaoId`), com ou sem resposta; só o worker dos lembretes a lê (`registradasNoDiario`, `src/modules/lembretes/envio.ts:118`); nunca exibida nem exportada (marcador técnico, fora do `dados.json`) |
| `diary_entries_outra_coisa_tem_conteudo` | "Comi outra coisa" exige texto ou foto |
| `diary_entries_tem_conteudo` (recriado) | texto, foto ou `resposta is not distinct from 'como_no_plano'` |

O `diary_entries_tem_conteudo` usa `is not distinct from`, não `=` (desvio da T1 em relação à §9 da spec, que escrevia
`=`; a spec foi acertada no fechamento): com `resposta` nula, `resposta = 'como_no_plano'` dá `null`, um CHECK com `null`
**passa**, e o banco aceitaria um registro sem texto, sem foto e sem resposta.

- **Cópia, não referência.** `refeicao_do_plano` guarda o rótulo `"{nome} · {HH:MM}"` (`rotuloDaRefeicao`,
  `src/modules/portal/diario-constantes.ts`), não o id da refeição: o registro não muda quando o plano é republicado
  (§11). A coluna `refeicao` recebe o nome mapeado para a lista do diário (`refeicaoDoDiario`, senão "Outro").
- **Gravação.** `POST /api/p/diario` com `refeicaoId` + `resposta` → `registrarNoDiario` (`src/modules/portal/diario.ts`).
  Com o paciente travado (`travarPaciente`, a mesma trava do limite de 10 por dia), a refeição é lida do **plano publicado
  do próprio paciente** pela RLS (`refeicaoDoPlanoPublicado`): id inválido ou fora dele → 404 "Refeição não encontrada no
  seu plano.". A hora do registro é a do servidor. A escrita passa pela política `paciente_diario_insert` (0080, sem
  mudança) e vira `audit_log` pelo gatilho (entidade `diario`).
- **Idempotência (D3, Desvio 1).** Com o paciente travado: se já há resposta para o mesmo rótulo no dia (fuso do tenant),
  "Comi assim" sem texto nem foto **devolve o registro existente** (`jaRegistrado: true`, mesmo no limite de 10) — toque
  duplo, outra aba. Com texto ou foto depois de uma resposta, o registro entra como **registro comum** (`resposta` e
  `refeicao_do_plano` nulos): o que o paciente escreveu nunca se perde e continua valendo "uma resposta por refeição do
  plano por dia". `respostasDeHoje(ctx, fuso)` devolve os rótulos já respondidos (auditado, `diario`, quando há linhas);
  o mural esconde o "Comi assim" de quem já respondeu.
- **"Desfazer" só no aparelho (D4, G-D5 = c).** `ComiAssim` (`src/components/portal/comi-assim.tsx`) mostra "Registrado
  no diário." com "Desfazer" por 10 s (`PRAZO_DESFAZER_MS`, `comi-assim-estado.ts`). O prazo pausa com foco ou ponteiro
  no aviso (WCAG 2.2.1); pelo teclado o foco vai ao "Desfazer" e, ao desfazer, volta ao botão (no toque o foco não muda).
  Ao fim do prazo, ao sair da tela (`pagehide`, ou `visibilitychange` para `hidden`) ou ao desmontar, envia por
  `fetch(…, { keepalive: true })` (RN-198: o paciente já disse que comeu). "Desfazer" cancela **antes** de enviar: não há
  DELETE no banco (P06 D11; o paciente não edita nem apaga). Trocar para "envia no toque" é `PRAZO_DESFAZER_MS = 0`. A
  guarda `src/lib/consulta-automatica.test.ts` tem o arquivo em `USO_DA_PESSOA` (o envio vem do toque da pessoa).
- **"Comi outra coisa" e "Mandar foto do prato"** levam ao formulário do diário com a refeição do plano
  (`/p/diario?refeicao=<uuid>&resposta=outra_coisa`, `&foto=1`).
- **Painel** (§4.9): o feed `/painel/diarios` e o registro aberto mostram "Comeu como no plano" / "Comeu outra coisa"
  (`ROTULO_RESPOSTA_NUTRI`) e "Refeição do plano: {rótulo}".
- **Exportação** (T15): `diario[]` ganha `resposta`, `respostaRotulo` ("Comi assim"/"Comi outra coisa") e
  `refeicaoDoPlano`, nos dois escopos.
- Risco aceito (R9): fechar o app pelo gerenciador de tarefas dentro dos 10 s pode perder o envio (o `pagehide` nem sempre
  dispara no iOS); o paciente vê o registro faltando no mural e toca de novo.

### 5.5.13 Jornada (Plano 16, US-194, §4.5)

- **Módulo:** `jornadaDoPaciente(ctx, tenant, agora)` (`src/modules/portal/jornada.ts`) lê numa transação, com o contexto
  do paciente, os atendimentos (data e `orientacoes_paciente` — nunca a nota privada, `staff_only`), as avaliações (sem
  dobras nem densidade, P06 D14) e as consultas futuras (`futuras`, filtrada também por `patient_id` desde o P08-13: a
  RLS já restringe ao paciente, e o filtro deixa a consulta usar o índice do paciente, `appointments_paciente_idx`, em vez
  do do tenant; vale para a Jornada e a mini-jornada); `auditRead` de `atendimentos` e de `antropometria` (só quando há
  linhas); a agenda sem. `montarJornada` (`src/modules/portal/jornada-regras.ts`, puro mas **só servidor** — importa
  `pacientes/evolucao`; os componentes de cliente recebem as strings prontas) monta o título ("Sua jornada desde {mês}",
  com o ano quando a primeira consulta é de outro ano, Desvio 7), os marcos (a próxima consulta primeiro, depois os
  passados por data decrescente) e o gráfico.
- **Marcos:** cada atendimento mostra as medidas da avaliação **mais recente** ligada a ele e o quadro "Orientação da sua
  nutricionista"; avaliação sem atendimento (ou não a mais recente do atendimento) vira o marco "Medidas de {data}" —
  nenhuma avaliação some (revisão da T9) — **só se tiver medida para mostrar**: com o peso oculto, uma avaliação só de
  peso e altura daria um marco vazio, e o paciente perceberia o valor sumido (RN-214; revisão final do Plano 16). O
  marco do atendimento fica mesmo sem medida (data e orientação próprias). A linha do tempo é `<ol aria-label="Linha do tempo">`
  (`src/app/p/(portal)/jornada/linha-do-tempo.tsx`); a próxima consulta tem "Ver a consulta".
- **Gráfico:** "Peso nas consultas" com 2+ pesos; com o peso visível e menos de 2 pesos, "Cintura nas consultas" com 2+
  cinturas; senão nenhum. **Com o peso oculto, nenhum gráfico de medida corporal em destaque** (G-D16 = a: a condição
  `!e.pesoOculto && cinturas.length >= 2`). O `GraficoLinha` não tem o tracejado até a próxima consulta (Desvio 11).
- **Mini-jornada** (RN-202): `miniJornadaNaTransacao` + `miniJornada` (`jornada.ts`). Desde o P08-13, Hoje a lê dentro de
  `faixaDeHoje` (`src/modules/portal/hoje.ts`), a segunda transação curta de Hoje (D2, ao lado da do mural): na mesma
  transação, com o contexto do paciente, a mini-jornada (com o `auditRead` de `antropometria`, só quando lê o peso), o
  `jaUsava` do aviso (`jaUsavaOAppNaTransacao`, §5.8.4) e, com o recebimento de exames desligado, se há envio visível
  (`temEnvioVisivelNaTransacao`: a seção "Exames", RN-192, §5.5.2). Antes eram três transações além da do mural (a da
  moldura, a da mini-jornada e a do `jaUsavaOApp`). `miniJornadaDoPaciente` (transação própria) continua no módulo, agora só usada pelos testes. Teste:
  `src/modules/portal/hoje.test.ts` (o mesmo resultado das três leituras separadas, a antropometria auditada uma vez, peso
  oculto sem leitura nem auditoria, só em sessão de paciente). Com 2+ pesos:
  "{diferença} desde {mês}" (ou "Sem mudança de peso desde {mês}") e, só para o leitor de tela, "{peso} kg na última
  consulta" dentro do texto do link (sem `aria-label`, WCAG 2.5.3); senão "{n} consultas desde {mês}" ou "Sua jornada
  começa na primeira consulta."; a segunda linha é o próximo marco. RN-206: número com sinal, sem cor, elogio ou meta. O
  componente (`src/components/portal/mini-jornada.tsx`, cliente) usa `MSG_G.titulos.jornada`, não `MSG_JORNADA` (que
  arrastaria o `pg` para o navegador).
- Links: "Todas as medidas" (`/p/evolucao`), "Minhas consultas" (`/p/agenda`) e "Agendar consulta" (só com `podeAgendar`,
  o mesmo teto de consultas futuras da agenda pública). Plano 27: "Meus questionários" (`/p/questionarios`), só com algum
  questionário aberto ou respondido (`contarQuestionariosDoPaciente`, sem `auditRead`; §5.5.16).

### 5.5.14 "Não mostrar peso no app" (Plano 16, US-195, RN-203 a RN-206)

- **Coluna:** `patients.peso_oculto_no_app_em timestamptz` (0106). Só a equipe liga, na aba Evolução do prontuário
  (`PesoOcultoNoApp`, `src/app/painel/pacientes/[id]/evolucao/peso-oculto.tsx`; ação `pesoOcultoAction`; funciona sem
  JavaScript; "Peso oculto no app desde dd/mm/aaaa"). A sessão de paciente leva 42501: o gatilho `paciente_colunas`
  (0085) **não mudou** e a coluna fica fora das `livres`.
- **Escrita:** `definirPesoOculto` (`src/modules/pacientes/peso-oculto.ts`), só `role: 'nutri'`; paciente bloqueado ou
  anonimizado recusa (`carregarPacienteParaEscrita`). Ligar de novo mantém a data da primeira vez. Trilha (Desvio 5): o
  gatilho de `patients` grava "alterar" sem dizer a coluna, por isso a decisão ganha linha própria por `recordAudit`
  (entidade `peso_no_app`, `criar` = "Ligou", `excluir` = "Desligou" no "Histórico de acessos", com o rótulo "Peso oculto
  no app").
- **Filtro no módulo, nunca no componente** (CS-194): `evolucaoParaPaciente` lê pela leitura auditada de sempre e tira
  peso e IMC com `semPeso` (`SERIES_DO_PESO = ['peso', 'imc']`, G-D6 = a) antes de devolver; `jornadaDoPaciente` e
  `miniJornadaNaTransacao` (a de Hoje, e a de `miniJornadaDoPaciente`) nem leem `peso_kg`/`imc` (`pesoOcultoNaTransacao`). Nenhum componente do portal lê a coluna. O
  `% de gordura` e as circunferências continuam. O app não diz ao paciente que o peso está oculto. Testes:
  `src/modules/portal/peso-oculto-portal.test.ts` (nenhuma resposta do portal traz peso ou IMC; tela nova que mostre
  medida corporal entra no objeto `respostas` desse teste) e `e2e/app-paciente.spec.ts` (nenhum documento nem RSC de `/p/`
  traz o número; desligar devolve).
- **O que não muda** (RN-204, spec §10): é apresentação, não restrição de acesso — o prontuário, os documentos assinados,
  os textos livres da nutricionista (orientações e comentários aparecem como estão) e as exportações.
- **Exportação (D6, T15):** `pesoOcultoNoAppEm` vai no `dados.json` **dos dois escopos** (equipe e titular), descrito como
  "preferência de exibição no app definida pela nutricionista"; as avaliações com o peso continuam nas duas. Tirar da cópia
  do titular só com o parecer do advogado (E-09) e a decisão do dono.
- **Voltar atrás:** a imagem anterior ao Plano 16 não lê a coluna e volta a mostrar peso e IMC a quem tem a opção ligada
  ([§6.8.1](06-worker-seguranca-operacao.md#681-roteiro-de-volta-atrás); runbook `docs/operacao/app-paciente.md`, passo 7).

### 5.5.15 "Resultados liberados" (Plano 22, PR 3; US-375, RN-385 a RN-387, EP-D22, EP-D23)

A nutricionista marca um exame "Mostrar no app do paciente" no detalhe do exame (§4.2.13 do
[cap. 4](04-modulos-clinicos.md#4213-mostrar-no-app-plano-22-pr-3)); o paciente passa a vê-lo em `/p/exames`.

- **Quais exames: a RLS.** A política RESTRICTIVE `paciente_exame_liberado` (FOR SELECT em `exams`, migration `0128`)
  só deixa a sessão de paciente ler o exame com `mostrar_no_app_em`. Nenhum código do portal filtra essa coluna em
  TypeScript.
- **Quais campos: a projeção.** `examesLiberadosDoPaciente(ctx)` (`src/modules/portal/exames-liberados.ts`) só aceita
  sessão de paciente (`pacienteDaSessao`) e devolve `id`, `data`, `titulo` e, por linha, `nome`, `valor`, `unidade`,
  `referencia` e `fora` (`foraParaOApp`: `true` abaixo ou acima da faixa do laudo, `false` dentro, `null` sem faixa ou
  com a faixa diferente do texto da referência). Nunca `iaTarefaId`, laudo, faixas, nota de interpretação ou categoria do
  consultório (teste das chaves em `exames-liberados.test.ts`). Um `auditRead` (`exames`, `entidadeId: null`) por
  abertura com itens. No portal, só este arquivo consulta `exams`; a IA Nutri não o importa
  (`src/modules/exames/guardas.test.ts`).
- **O laudo fica fora do app** (EP-D22, DEP-E3). A política `paciente_arquivos` de `stored_files` (0102) ainda deixa a
  sessão do paciente ler a **linha** do laudo (tipo `exame`, só metadados) mesmo de exame não liberado; a garantia é que
  nada do portal lista essa linha nem assina a URL dela (`signFileUrl`): nenhuma rota de `/api/p` serve o laudo, e a guarda
  de fonte "o laudo fica fora do portal" em `exames-liberados.test.ts` quebra se uma fonte de `src/modules/portal`,
  `src/app/p` ou `src/app/api/p` passar a ler `exams.arquivoPath` ou procurar `stored_files` tipo `exame`. Decisão da T6:
  sem download do laudo pelo portal e sem migration no PR 3; tirar `exame` da lista de tipos do paciente na
  `paciente_arquivos` fica como proposta para um PR com migration (backlog).
- **Menu.** `temExameLiberado(ctx)` e `temExameLiberadoNaTransacao(tx, patientId)` respondem só existe/não existe, sem
  `auditRead`. `examesVisiveis(tenant, temEnvio, temLiberado)` avalia o liberado por último (não consulta quando o
  recebimento ou o envio já deram verdadeiro); `molduraDaSecao` passa `temExameLiberado`, `faixaDeHoje` passa
  `temExameLiberadoNaTransacao` na transação da faixa. A barra de ações continua levando a `#enviar` só com o envio ligado.
- **Tela** (`src/app/p/(portal)/exames/page.tsx`): seção "Resultados liberados" acima de "Enviar exame", com "Resultados
  que sua nutricionista liberou para você." e o aviso "Não é diagnóstico. Converse com sua nutricionista." no topo; um
  cartão por exame (título com `wrap-break-word` e a data) e um `<dl>` por marcador (nome no `<dt>`, "Resultado: {valor}
  {unidade}" com o `Selo` "Fora da referência" ao lado, "Referência: {texto}"), sem tabela, para não haver rolagem lateral
  a 360 px. "Meus exames enviados" some com o recebimento desligado e sem envio. Fora da cópia offline (o service worker
  não cita `/p/exames`, RNF-377).
- Guia do app (`src/modules/ajuda/portal.ts`) na versão 4: "Exames: enviar um exame (quando o consultório recebe exames
  pelo app), acompanhar os que você enviou e ver os resultados que a sua nutricionista liberar."

**Testes:** `src/modules/portal/{exames-liberados,exames-enviados,hoje}.test.ts`, `src/app/p/(portal)/exames/page.test.ts`,
`src/modules/ficha/no-app.test.ts` (paridade) e o caso novo de `e2e/app-paciente.spec.ts`.

### 5.5.16 Questionários no app (Plano 27, PR 2)

O paciente com conta responde no app o questionário pré-consulta que a nutricionista enviou; sem conta, pelo link do
e-mail (página `/questionario/<token>`, sem login). O módulo, o link e a resposta estão em
[§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2); aqui, as telas do portal.

- **Hoje: card "Questionário para responder"** (`src/app/p/(portal)/inicio/card-questionario.tsx`), no topo do `main`,
  com a borda da marca: um envio aberto → "Para a consulta de {dd/mm} às {hora}" (ou "Responda até {dd/mm}" sem consulta)
  e "Responder agora"; dois ou mais → "Você tem {n} questionários para responder." e "Ver questionários" (QP-D41: um card
  só). Os abertos vêm de `questionariosAbertosNaTransacao` no fim da transação de `faixaDeHoje`
  (`src/modules/portal/hoje.ts`), sem transação nova e **sem** `auditRead` (só id, data da consulta e prazo; RN-530).
- **"Meus questionários"** (`/p/questionarios`, marca Jornada; o botão da Jornada só aparece com algum envio visível):
  `meusQuestionarios` devolve os abertos (`ENVIO_VISIVEL`, o que vence primeiro antes) e depois os respondidos; vencidos e
  cancelados não aparecem (RN-538). Só id, datas e situação, sem o nome do modelo e sem `auditRead`.
- **O formulário** (`/p/questionarios/<id>`): `abrirParaResponder` grava `auditRead` (entidade `questionario`) só com o
  envio aberto; o h1 é o nome do snapshot (só para o titular; o `<title>` é fixo, "Questionário pré-consulta", RN-551);
  abertura, o aviso fixo, "Quem cuida dos seus dados é {consultório}." e o termo num `details`, e o formulário comum
  (`src/components/questionario/formulario-questionario.tsx`). Respondido → "Suas respostas" em leitura (`suasRespostas`,
  com `auditRead`); fechado → "Este questionário não está mais aberto."; de outro paciente → 404. A resposta é
  `POST /api/p/questionarios/<id>` (`mesmaOrigem` antes de `requireApiPaciente`; 200 · 400 · 404 · 409 · 413, e as
  recusas da sessão tratadas por `recusaDoPortal`).
- **Push** `questionario_novo` (§5.3, `AVISOS_DO_PORTAL`): texto fixo e neutro, sem consulta, que abre `/p/inicio`.
- Os links para `/p/questionarios/…` têm `prefetch={false}` (o destino grava `auditRead`; guarda nos testes de página).
- **Fora da cópia offline:** `/p/questionarios`, `/p/questionarios/<id>`, `/api/p/questionarios/<id>`,
  `/questionario/<token>` e `/api/questionario/<token>` são só rede (`src/app/sw-regras.test.ts`); sem rede, a navegação
  do portal cai no plano guardado e o formulário perde a página, nunca recebe outra cópia (o digitado fica enquanto a
  página está aberta).

### 5.5.17 Metas no app (Plano 27, PR 3)

O paciente com conta marca, no app, se cumpriu cada meta que a nutricionista deu. O módulo, a ficha, a auditoria e a LGPD
estão em [§4.2.15](04-modulos-clinicos.md#4215-metas-do-paciente-plano-27-pr-3); aqui, as telas do portal. Só aparecem
as metas que `META_VISIVEL` deixa (`situacao = 'ativa'` e `inicio <= hoje <= coalesce(fim, hoje)`, com o "hoje" do banco,
`app_hoje_do_tenant()`); a ordem é a de criação (a mais antiga primeiro: uma meta nova entra no fim).

- **Hoje: card "Metas de hoje"** (`src/app/p/(portal)/inicio/card-metas.tsx`), depois dos cartões do aparelho, só com
  alguma meta: por meta, um `role="group"` com o nome dado pelo título (`aria-labelledby`) e os botões "Cumpri" e "Não
  cumpri" de hoje (`aria-pressed`; o ✓ do marcado é SVG `aria-hidden`, `IconeDoDia`), o erro (`role="alert"`) no item da
  meta, logo depois dos botões, "Ver minhas metas" (`prefetch={false}`: o destino grava `auditRead`) e **uma** região
  `role="status"` fixa no fim do card (§6.2). As metas vêm de `metasDeHojeNaTransacao` no fim da transação de
  `faixaDeHoje` (`src/modules/portal/hoje.ts`): Hoje continua com duas transações (P08-13), com **um** `auditRead` de
  `metas` só quando há metas (RN-548). O card tem `key` = o dia e os registros lidos (`chaveDoRegistro`,
  `src/modules/metas/constantes.ts`; T8d): o `router.refresh` da volta ao app (`AtualizarAoVoltar`) remonta com o banco
  quando os registros **ou o dia** mudam — também com os mesmos valores num dia novo, senão "Hoje" já marcado na véspera
  não enviaria nada —; o toque, não (o foco fica no botão). O dia do card é o da página (`hojeNoFuso` do consultório).
- **"Minhas metas"** (`/p/metas`, marca Plano pelo `tambem`; `<title>` fixo "Minhas metas"; `CabecalhoDetalhe` com
  "Voltar para Hoje"): `minhasMetas` lê o dia do banco (`select app_hoje_do_tenant()`) e devolve, por meta, título (h2),
  "Como fazer", hoje e ontem graváveis (um `role="group"` por dia, nomeado pela meta e pelo dia: "Hoje", "Ontem") e os 5
  dias anteriores em leitura (`ol` "Dias anteriores", com "Cumpriu", "Não cumpriu", "Sem registro" ou "Antes do início").
  Ontem antes do início: "Ontem: Antes do início", sem botões. Dica "Você pode marcar hoje e ontem."; sem meta, "Nenhuma
  meta ativa no momento.". As regiões de erro e de status ficam no item de cada meta (a 360 px, um aviso no fim da tela
  ficaria abaixo da dobra; correção da revisão da T8). **Um** `auditRead` de `metas` só com metas. Como Hoje (T8d, revisão
  final do PR 3): `AtualizarAoVoltar` relê a tela na volta ao app, e a lista tem `key` = `chaveDoRegistro(hoje, metas)`, que
  a remonta quando o servidor lê outro dia ou outros registros.
- **O toque** (`src/app/p/(portal)/metas/registro-do-dia.tsx`, `useRegistroDoDia`): estado local e otimista, sem
  `router.refresh` e sem desabilitar nada; um pedido por meta e dia de cada vez; tocar no botão já marcado não faz nada
  (não há "desmarcar": o registro não se apaga, RN-547). `enviarRegistro` manda `{ quando, cumprida, hoje }` — nunca o dia
  a gravar; `hoje` é o dia que a tela leu, só a guarda da virada (T8d) — a `POST /api/p/metas/<id>` e traduz a resposta:
  200 → "Registrado: cumpriu hoje." (e "não cumpriu", "ontem"); 401/403 da sessão → a mensagem de `recusaDoPortal`, com o
  link de entrar ou de escolher o consultório; 409 com `motivo: 'dia_virou'` → "O dia virou. Confira as metas de hoje."
  (provisório); outro 404/409 → "Esta meta não está mais ativa."; sem rede, 5xx ou o resto → "Não foi possível registrar. Confira a internet e tente de novo.", e o botão
  volta ao estado anterior. Um toque novo limpa os avisos (um por vez na tela).
- **A rota** (`src/app/api/p/metas/[metaId]/route.ts`): `mesmaOrigem` **antes** de `requireApiPaciente` (403 `{ erros: {
  geral } }`, como a resposta do questionário, para a tela mostrar a falha e não "Acesso negado"); corpo JSON de até 1 KB,
  lido em até 10 s (`lerCorpoLimitado`); `registrarMeta` e então 200 `{ ok: true }` · 400 `{ erro }` (pedido inválido) ·
  404 `{ erro }` (meta de outro paciente, com o mesmo texto de 409) · 409 `{ erro }` (meta não está mais ativa) · 409
  `{ erro, motivo: 'dia_virou' }` (o `hoje` do corpo não é mais o dia do banco: nada gravado, T8d); sempre `no-store`. A
  resposta nunca traz o título nem o dia (RNF-524).
- **Sem push e sem lembrete próprio** (QP-D21): o atalho "Criar lembrete de …" fica só no painel e leva aos lembretes do
  Plano 17 ([§5.3.9](#539-lembretes-de-rotina-por-push-plano-17)).
- **Fora da cópia offline:** `/p/metas` e `/api/p/metas/<id>` são só rede (`src/app/sw-regras.test.ts`, caso "Plano 27
  (T8, §4.7)"); sem rede, a navegação do portal cai no plano guardado e o `fetch` do botão mostra a falha.
### 5.5.15 Plano por dia e "Ligado ao seu plano" (Plano 19)
O plano publicado pode ter refeições diferentes por dia da semana (`meals.dias_semana`,
[§4.4.6](04-modulos-clinicos.md#446-editor-texto-livre-dias-da-semana-e-o-diálogo-de-busca-plano-19-rn-243-a-rn-247-us-234-a-us-236)),
texto livre por refeição e listas, receitas e materiais ligados
([§4.4.10](04-modulos-clinicos.md#4410-ligado-ao-plano-listas-receitas-e-materiais-plano-19-rn-252-rn-253-rn-256-us-239-d23-d24)).
O dia é sempre o do **fuso do consultório** (`tenants.fuso`), pelas regras puras de `src/modules/portal/plano-regras.ts`
(sem banco nem React; usadas pelo servidor e pelo componente cliente) e de `src/modules/plano-alimentar/dias.ts`.
**Projeção fechada (RN-240, CS-232).** `planoDoPaciente(ctx, fuso, { agora })` (`src/modules/portal/plano.ts:92`) devolve
só as chaves de `PlanoDoPaciente` (`plano.ts:50`): as refeições (com `dias` e `descricaoLivre`), os perfis de dia
(`{ dias, titulo, totalKcal, refeicaoIds }`), `hoje`, `proxima`, o PDF, o selo de IA, as listas ligadas (nome,
orientação, grupos e itens com quantidade e, só com "mostrar calorias", kcal) e os conteúdos ligados **publicados**
(`{ id, titulo, tipo }`). Nunca micros, perfil de referência, nutrientes exibidos, ids de alimento nem `listaOrigemId`:
a RLS deixa o paciente ler `plano_conteudos.titulo` qualquer que seja a situação do conteúdo, e quem esconde o
despublicado e o excluído é a projeção. No modo livre, `mostrarCalorias` é falso (não há cálculo, RN-243). Teste das
chaves e busca dos valores de micros na resposta em `src/modules/portal/plano.test.ts`. A leitura continua auditada
como antes (`lerPlanoNaTransacao`; listas e conteúdos na mesma transação e no mesmo registro).
| Onde | O que muda | Onde no código |
| Página Plano | O servidor entrega os 7 dias; o componente cliente `DiaDeHoje` (`src/app/p/(portal)/plano/dia-de-hoje.tsx:41`) decide o "hoje" pelo **relógio do aparelho** com o fuso do consultório recebido por prop, para a cópia offline (renovada a cada 24 h, válida por 30 dias) não congelar o dia do servidor. "Hoje ({dia abreviado})" abre o dia certo; os outros ficam em "Ver outros dias" (`min-h-11`). O total do dia é o do perfil, nunca a soma de todas as refeições. Dia sem refeição: "Seu plano não tem refeições para hoje.". Com um perfil só (tudo nos 7 dias), nada muda na tela (`umPerfilSo`) | `plano-regras.ts:10,59,64` |
| Próxima refeição | A primeira de hoje a partir de agora; depois da última, a primeira do próximo dia com refeição: "Próxima, {daqui a…}" (menos de 24 h), "Próxima: amanhã às {hh:mm}" ou "Próxima: {dia} às {hh:mm}" | `proximaRefeicao`, `plano-regras.ts:46` |
| Texto livre | A refeição mostra o texto com a voz da nutricionista, "Sua nutricionista:" (RN-254), sem kcal | `refeicao-detalhe.tsx` |
| Refeição de outro dia | `/p/plano/refeicao/[id]` (link de lembrete ou da IA Nutri `?sobre=`) abre só para leitura: `valeHoje` falso esconde as três ações e mostra "Você responde a esta refeição no dia dela." | `src/app/p/(portal)/plano/refeicao/[id]/page.tsx:31` |
| "Comi assim" | `refeicaoDoPlanoPublicado` só aceita a refeição que vale hoje; a de outro dia → "Esta refeição não é de hoje." (`MSG_DIARIO.refeicaoDeOutroDia`) e nada é gravado | `src/modules/portal/diario.ts:74-81` |
| Hoje (mural) | Só as refeições de hoje (`refeicoesDoDia` com `diaDaSemanaNoFuso`); num dia sem refeição do plano, "Seu plano não tem refeições para hoje." no lugar do `nadaAgora` (`Mural.semRefeicaoHoje`) | `src/modules/portal/mural.ts:70`; `mural-regras.ts:211` |
| Lista de compras (RN-248, RN-13 versão nova, D19) | Para N dias a partir de **hoje**, cada item principal entra uma vez por dia da janela em que a refeição vale (`vezesNaJanela`); refeição em texto livre não entra (o aviso "As refeições em texto livre não entram na lista." da RN-248 não existe no código: o modo é do plano inteiro, RN-243, e o caso "só algumas" não acontece — code review do PR #57; plano sem nenhum alimento: "Este plano não tem alimentos com quantidade, então não há lista de compras."; janela sem refeição com alimento: "Nenhuma refeição com alimentos do seu plano cai nesses dias. Aumente o número de dias.", texto fora da spec) | `src/modules/portal/lista-compras.ts:52,62,93` |
| "Ligado ao seu plano" | Seção da página Plano (só se há algo ligado): "Lista de substituição" inline (legível na cópia offline; a orientação com "Sua nutricionista:") e "Receitas e materiais do seu plano", com a dica fixa "Abrir precisa de internet." e links para `/p/conteudos/[id]?de=plano` | `src/app/p/(portal)/plano/page.tsx:88-95` |
| Cópia offline | `versaoDaCopiaOffline` resume também os conteúdos ligados (id e título) e as listas: despublicar, excluir ou trocar muda a versão | `plano.ts:171` |
**Conteúdo fora da audiência pelo plano.** A página do conteúdo aberta com `?de=plano` chama
`conteudoDoPaciente(…, { doPlano: true })`, e a rota do PDF (`GET /api/p/conteudos/[id]/pdf?de=plano`,
`src/app/api/p/conteudos/[id]/pdf/route.ts`) chama `caminhoDoPdfDoConteudo(…, { doPlano: true })`
(`src/modules/portal/conteudos.ts:187`): as duas ligam `liberarReceitasDoPlano` e passam pela política ampliada
(§5.6.5). Abrir pelo plano **não conta** em "Quem viu" (o registro de visualização nunca roda com a liberação). Sem
`?de=plano`, o conteúdo fora da audiência dá 404, como antes.
O guia do portal subiu para a **v4** (§5.8.4).

---

## 5.6 Conteúdos (Plano 07)

### 5.6.1 Modelo de dados

Migrations `0081_conteudos.sql`, `0082_rls_conteudos.sql`, `0083_audiencia_conteudos.sql`, `0084_conteudo_novo.sql`.

| Tabela | Papel | RLS e auditoria |
|---|---|---|
| `contents` | `tipo` (`video`/`receita`/`orientacao`), título (1–120), resumo (≤ 300), `corpo_md` (≤ 20000), vídeo, `capa_path`, `pdf_path`, `etiquetas text[]` (rótulos do feed, até 10 de 1–30), `visibilidade`, `status`, `publicado_em` | tenant + `paciente_conteudo_visivel` |
| `recipes` | 1:1 com o conteúdo: rendimento (> 0, ≤ 20000 g), porção, modo de preparo (≤ 10000), tempo (1–1440 min) | herda por `EXISTS` |
| `recipe_ingredients` | `food_id` (FK `RESTRICT`), quantidade 0,1–5000 g, medida caseira em texto (≤ 60), até 50 | herda por `EXISTS` |
| `content_audience` | alvo: `patient_id` **ou** `tag_id` (etiqueta de paciente) | por paciente; gatilho de auditoria (entidade `conteudos`, P07 D6) |
| `content_views` | uma por paciente (`UNIQUE`) | por paciente; fora da auditoria |
| `content_favorites` | favorito | por paciente; fora da auditoria |

Dois tipos de "etiqueta" (P07 D1, aprovada pelo dono em 04/10/2026): a audiência por etiqueta usa as **etiquetas de
paciente** (`patient_tags`, que o paciente nunca vê); o filtro do feed usa os **rótulos do conteúdo**
(`contents.etiquetas`, visíveis). Juntar os dois mostraria ao paciente nomes como "gestante".

### 5.6.2 Vídeo (RN-10, INT-05, P07 D9, D10, P08 D12)

- `lerLinkDeVideo` (`src/modules/conteudo/video.ts`): YouTube (`youtube.com`, `www.`, `m.`, com `/watch?v=`,
  `/shorts/`, `/embed/`, `/live/`; e `youtu.be`) e Vimeo (`vimeo.com`, `/channels/…`, não listado com hash,
  `player.vimeo.com/video/`). Sem usuário, senha ou porta; até 500 caracteres. O id passa por regex no código **e** por
  CHECK no banco.
- `urlDoPlayer`: `https://www.youtube-nocookie.com/embed/<id>` ou `https://player.vimeo.com/video/<id>?dnt=1` (com
  `h=` no não listado). O `src` sai só do id validado.
- oEmbed (`src/modules/conteudo/oembed.ts`, `miniaturaDoVideo`): depois da transação, prazo **total** de 5 s, sem seguir
  redirecionamento, JSON ≤ 64 KB, miniatura só de `i.ytimg.com`/`i.vimeocdn.com` em `https` e ≤ 2 MB. O link digitado
  nunca é buscado (sem SSRF). Qualquer falha → capa padrão; o cadastro segue.
- A capa do oEmbed só vale se o conteúdo ainda aponta para o mesmo vídeo, conferido com a linha travada
  (`VideoTrocadoError`, `src/modules/conteudo/arquivos.ts`).
- Player sob demanda (P08 D12): `PlayerSobDemanda` (`src/components/player-sob-demanda.tsx`) mostra "Carregar o vídeo" e
  "O vídeo é exibido pelo YouTube." (ou Vimeo). O `iframe` só entra depois do clique, com `title="Vídeo: {título}"`,
  `referrerPolicy="strict-origin-when-cross-origin"` (o YouTube recusa embed sem referrer) e
  `allow="encrypted-media; picture-in-picture; fullscreen"`, e recebe o foco. Abrir um conteúdo não manda o IP do
  paciente ao provedor.
- O `nutri_app` precisa sair para esses quatro hosts em HTTPS; sem isso, todo vídeo fica com a capa padrão (INT-05).

### 5.6.3 Receitas (RN-11, P07 D11, D12)

`nutrientesPorPorcao` (`src/modules/conteudo/receita-calculo.ts`): Σ(nutriente de cada ingrediente) × porção ÷
rendimento. Cada ingrediente pela RN-02. Alimento sem valor na tabela conta 0 e entra em `semValor` ("Sem valor na TACO"; desde o Plano 19, "Sem valor na {sigla}" pela fonte do ingrediente, que sai de `foods.fonte` e nunca de `tenant_id`, RN-230; a receita aceita alimento da USDA, `src/modules/conteudo/receitas.ts`).

Decisão importante (P07 D11): os valores são **calculados na hora** a partir dos alimentos atuais, sem cópia congelada.
Corrigir um "Meu alimento" muda a receita publicada. É o oposto do plano alimentar, que congela na publicação (RN-01).

`validarReceita` (`receitas.ts`) arredonda rendimento e porção a 1 casa **antes** de conferir: "0,04" vira erro do campo,
não 500 do CHECK.

### 5.6.4 Orientações: markdown seguro e PDF (US-052, P07 D7, D8, D20)

`src/modules/conteudo/markdown.tsx`: subconjunto próprio, sem dependência, renderizado como elementos React. **Nunca**
`dangerouslySetInnerHTML`; HTML digitado aparece como texto.

| Recurso | Suporte |
|---|---|
| Parágrafos e quebras | linha em branco separa; quebra simples vira `<br>` |
| Ênfase | `**negrito**`, `*itálico*`, aninhamento até 3 níveis |
| Títulos | `#` a `######`; `#`/`##` viram `h2`, o resto `h3` (o `h1` é o título do conteúdo) |
| Listas | `-`, `*`, `1.` ou `1)` |
| Links | `[texto](url)`; `hrefSeguro` aceita só `http`/`https` absoluto sem usuário/senha; abrem em nova aba com `rel="noopener noreferrer nofollow"` |
| Proteção | quantificadores limitados (sem retrocesso catastrófico) |

Capa (P07 D8): `processarCapa` (`src/modules/conteudo/capa.ts`) aceita JPEG/PNG do upload (WebP só do oEmbed), tipo
pelo conteúdo, até 40 MP, converte para JPEG ≤ 1280 px, qualidade 80, sem EXIF, transparência sobre branco. Capa até
5 MB, PDF até 10 MB (`CAPA_MAX_BYTES`, `PDF_MAX_BYTES` em `constantes.ts`).

Arte feita no Canva (PD-137, opção B, sem integração): a nutricionista baixa do Canva e anexa como arquivo comum, PDF
na orientação e PNG/JPG na capa (o PNG já entrava pelo pipeline da capa). A tela diz isso em `MSG_CONTEUDO.ajudaCanva`
e o guia de Conteúdos (versão 2) tem o item "Arte feita no Canva". PNG/JPG como orientação (imagem → PDF de uma página)
ficou de fora: exigiria `pdf-lib` no grafo do Next, que a guarda de `src/modules/ia/guardas.test.ts` proíbe (RNF-103/105).

Arquivos só por `trocarCapa`, `trocarPdf`, `removerCapa`, `removerPdf` (`arquivos.ts`) e `excluirConteudo`, que gravam e
limpam o ponteiro em `contents` na transação do arquivo (regra 9 do `CLAUDE.md`). O PDF de uma orientação publicada sem
texto não sai (ela ficaria publicada vazia, P07 D17).

O portal baixa o PDF por `GET /api/p/conteudos/<id>/pdf`: lê o `pdf_path` de `contents` (já filtrado pela audiência) e
responde 303 para a URL assinada de 5 min gerada no clique. Fora da audiência, 404. O portal nunca lê `stored_files`
(P07 D20).

### 5.6.5 Audiência no banco (RN-12, P07 D2)

A sessão de paciente só vê conteúdo **publicado e da audiência dela**. Quem decide é a política `RESTRICTIVE`
`paciente_conteudo_visivel`, criada na `drizzle/0083_audiencia_conteudos.sql` e refeita no Plano 19
(`drizzle/0156_plano19_fks_dias_conteudos.sql`, `DROP`/`CREATE`, RN-253, D24):

```sql
CREATE POLICY paciente_conteudo_visivel ON contents AS RESTRICTIVE FOR SELECT
  USING (
    app_current_role() IS DISTINCT FROM 'paciente'
    OR (status = 'publicado' AND (
      visibilidade = 'todos'
      OR (visibilidade = 'pacientes' AND EXISTS (
        SELECT 1 FROM content_audience a
         WHERE a.tenant_id = contents.tenant_id AND a.content_id = contents.id AND a.patient_id = app_current_patient()))
      OR (visibilidade = 'etiquetas' AND app_conteudo_por_etiqueta(contents.id))
      OR (current_setting('app.receitas_do_plano', true) = 'on' AND (
        (tipo = 'receita' AND EXISTS (
          SELECT 1 FROM meals m JOIN meal_plans pl ON pl.tenant_id = m.tenant_id AND pl.id = m.plan_id
           WHERE m.tenant_id = contents.tenant_id AND m.recipe_content_id = contents.id AND pl.status = 'publicado'))
        OR EXISTS (
          SELECT 1 FROM plano_conteudos pc JOIN meal_plans pl ON pl.tenant_id = pc.tenant_id AND pl.id = pc.plan_id
           WHERE pc.tenant_id = contents.tenant_id AND pc.content_id = contents.id AND pl.status = 'publicado')
      ))
    ))
  );
```

- `app_conteudo_por_etiqueta` é `SECURITY DEFINER` e responde só sim/não (paciente ativo e não anonimizado com uma das
  etiquetas). `patient_tag_links` continua `staff_only`.
- As subconsultas em `meals`/`meal_plans` e em `plano_conteudos`/`meal_plans` rodam com a RLS do paciente: só enxergam
  as linhas dele, de plano não rascunho (`paciente_sem_rascunho` também em `plano_conteudos`), e o `pl.status =
  'publicado'` tira o arquivado. Conteúdo em rascunho ligado ao publicado, ou publicado ligado só a um plano arquivado,
  não aparece nem com a liberação (testes em `src/db/plano19-banco.test.ts`).
- **Exceção da RN-12** (receita sugerida no plano publicado do próprio paciente, US-054; desde o Plano 19, também
  **qualquer conteúdo publicado ligado** por `plano_conteudos` ao plano publicado dele, RN-253): só com
  `app.receitas_do_plano = 'on'`, ligado por `liberarReceitasDoPlano(tx)` (`src/modules/conteudo/audiencia.ts:47`,
  `set_config` local à transação; o marcador e a função mantêm o nome, D24). Só três chamadores: `planoDoPaciente`,
  `conteudoDoPaciente(…, { doPlano: true })` e, desde o Plano 19, `caminhoDoPdfDoConteudo(…, { doPlano: true })` (o PDF
  da orientação aberta com `?de=plano`). Nunca o feed, a busca, os favoritos, o mural (`conteudosNovosNaTransacao`) ou o
  registro de visualização (guarda em `src/modules/portal/conteudos.test.ts`, que exige as duas chamadas de
  `conteudos.ts`, cada uma dentro da função certa). A regra 2 do `CLAUDE.md` cita os três chamadores.
- Escrita: `paciente_conteudo_visto` (`content_views`) e `paciente_conteudo_favorito` (`content_favorites`) só aceitam
  conteúdo visível pela audiência e **com a liberação do plano desligada**.
- As listas `CONTEUDO_POR_AUDIENCIA` e `ESCRITA_POR_AUDIENCIA` (`src/db/rls-guard.ts`) têm de bater com o banco
  (guarda `findConteudoAudienciaViolations` no CI). Plano 19: `AUDIENCIA_EXIGE.contents` ganhou os trechos normalizados
  `fromplano_conteudos` e `pl.status='publicado'::text` (edição no lugar, avisada à orquestradora).
- Fora da sessão de paciente (aviso, métricas), a audiência é a condição SQL `naAudiencia`/`naAudienciaDaLinha`
  (`audiencia.ts`) sobre `patients` ativos e não anonimizados.

Por que no banco e não no código: um filtro esquecido no portal exporia conteúdo dirigido por etiqueta (por exemplo, a
uma condição de saúde) a quem não deveria ver. Com a política, a linha nem existe para o paciente: a URL dá 404, também
no PDF.

`gravarAudiencia` grava só a diferença (o gatilho registra o que mudou) e só tira paciente que o formulário **mostrou**
(campo `exibidos`, até 500 pacientes, `PACIENTES_NA_LISTA`) e a nutricionista desmarcou (P07 D15).

### 5.6.6 Ciclo de vida (P07 D17)

`src/modules/conteudo/conteudos.ts`:

| Ação | Função | Efeito |
|---|---|---|
| Criar, salvar | `criarConteudo`, `salvarConteudo` | `validarConteudo` antes do banco; oEmbed depois do commit (`capaDoVideo`) |
| Publicar | `publicarConteudo` | `rascunho` → `publicado`; publicar de novo renova `publicado_em` (volta ao topo; "Novo" para quem não abriu). Exige receita com ingrediente, orientação com texto ou PDF e, em `etiquetas`/`pacientes`, um alvo válido. Com "Avisar pacientes", chama `avisarConteudoNovo` na mesma transação |
| Despublicar | `despublicarConteudo` | Volta a `rascunho`; some do feed e do cartão do plano na hora |
| Excluir | `excluirConteudo` | Apaga capa, PDF e o conteúdo; o `DELETE` vai no `naMesmaTransacao` do último arquivo, com ponteiros conferidos. A sugestão na refeição vira nula (`ON DELETE SET NULL`) |

Receita na refeição (P07 D13): só no rascunho do plano, só receita publicada; não entra no total nem no PDF do plano.

### 5.6.7 Portal: feed, busca, visualização e favorito (US-055, P07 D18, D19)

`src/modules/portal/conteudos.ts`:

- `feedDeConteudos`: a RLS já filtra; o código só aplica tipo, busca, rótulo e favoritos. No máximo 100 itens
  (`FEED_LIMITE`), do mais recente. Busca full-text `portuguese` sobre `app_unaccent(titulo || ' ' || resumo)` com
  `websearch_to_tsquery`, a partir de 2 caracteres. Palavra inteira: "ave" não acha "aveia" (P07 D19).
- "Novo" = sem visualização do próprio paciente.
- `registrarVisualizacao`: chamada pelo navegador ao abrir o detalhe (Server Action), não no render do servidor; a
  pré-busca do `next/link` não conta (P07 D18). Uma por paciente (`ON CONFLICT DO NOTHING`).
- `marcarFavorito`: formulário "Favoritar"/"Remover dos favoritos".

### 5.6.8 Métricas (US-056, P07 D14)

`metricasDosConteudos` (`src/modules/conteudo/metricas.ts`): uma consulta agrupada para a lista inteira. Denominador =
pacientes ativos na audiência **atual** (com ou sem conta no portal). Numerador = quantos deles abriram. Quem abriu só
pelo cartão do plano, fora da audiência, não conta. Texto "18 de 40 pacientes (45%)" (`textoDaMetrica`). "Quem viu"
(`quemViu`) lista nome e data, sem `auditRead` (P07 D6).

### 5.6.9 Aviso de conteúdo novo (US-053, P07 D4, D5)

`avisarConteudoNovo` (`src/modules/conteudo/aviso.ts`), na transação da publicação:

- Um único `INSERT … SELECT` em `notifications`, serializado por `pg_advisory_xact_lock('conteudo_novo', tenant)`: duas
  publicações simultâneas não avisam a mesma pessoa duas vezes.
- Alvo: paciente com conta no portal (`user_id` não nulo), com alguma inscrição em `push_subscriptions` no consultório
  (decisão do dono de 04/10/2026), na audiência **agora** (`naAudiencia`), sem outro `conteudo_novo` criado nas 24 h
  anteriores (`JANELA_AVISO_MS`; índice parcial da migration `0084`).
- Texto neutro "Sua nutricionista publicou um novo conteúdo" (P07 D4): um título como "Cardápio para gestantes" diria
  uma condição de saúde na tela de bloqueio.
- No horário silencioso, `agendada_para` = próximas 08:00; fora dele, `dispararEnvio` já. Sem e-mail.
- Devolve quantos serão avisados ("Aviso enviado para {n} pacientes.").

### 5.6.10 LGPD do titular (P07 D15)

`apagarUsoDeConteudo` (`src/modules/conteudo/titular.ts`) apaga `content_audience`, `content_views` e
`content_favorites` do titular no pedido de exclusão atendido e na anonimização. Arquivar não apaga. A exportação leva
vistos e favoritos (`conteudosDoTitular`), com o título só de conteúdo publicado; o despublicado vai como "Conteúdo
indisponível".

### 5.6.11 Lâminas educativas com a marca (PD-136, fase 1)

Material educativo de **uma folha A4** com a marca do consultório, montado a partir de 7 modelos prontos e entregue
como o PDF de uma **orientação em rascunho** da biblioteca (o paciente recebe pelo fluxo de Conteúdos de sempre). Sem
tabela nova e **sem migration**: a lâmina não fica guardada estruturada (editar depois = gerar de novo a partir do
modelo); a biblioteca guarda o PDF. Fase 2 (editor livre de arrastar e soltar) fora.

- **Modelos** (`src/modules/conteudo/lamina-modelos.ts`, puro, sem imports): `orientacao-geral`, `trocas`,
  `exame-de-sangue`, `hidratacao`, `suplementos`, `depois-da-consulta`, `rotina-da-semana`. Cada um é uma lista FIXA de
  blocos tipados (`titulo`, `subtitulo`, `paragrafo`, `lista`, `destaque`, `tabela` de 2 ou 3 colunas, `grade` de dias ×
  refeições, `quadro` e `anotacoes` em branco, `rodape`); a nutricionista edita os textos e os itens/linhas (adicionar,
  remover, Subir/Descer — sem arrastar), nunca a estrutura. Revisão independente: o que é individual não se digita no
  sistema — o quadro dos suplementos (nome, quando, observação; Res. CFN 599/2018: prescrição é individual) e as anotações e
  a data do retorno de "Depois da consulta" (que substituiu o "Resumo pós-consulta", que convidava a escrever condutas e
  metas de um titular numa biblioteca "para todos") saem EM BRANCO, para preencher à mão depois de imprimir; o número de
  linhas em branco é do modelo (o formulário edita só os títulos). O jejum do exame leva `[confirme com o laboratório]`. Textos padrão conservadores (sem número de saúde, dose, unidade, promessa nem nome de produto — teste em
  `lamina-modelos.test.ts`); o que depende da pessoa leva o marcador `[defina com sua nutricionista]` (a tela conta os que
  sobraram; não impede). A ressalva fixa `RESSALVA_LAMINA` sai em toda folha.
- **Limites** (`LIMITES_LAMINA`): título 80, subtítulo 120, parágrafo 600 (6 linhas), item 160, até 8 itens (menos em
  alguns blocos, `maxItens`), caixa 80/400, cabeçalho de coluna 30, célula 100, até 8 linhas de tabela (`maxLinhas`), grade
  até 6 linhas com células de 40, rodapé 200. Calibrados para o pior caso de cada modelo caber na folha (teste
  `lamina-pdf.test.ts`).
- **Validação** (`lamina-validacao.ts`, puro; o servidor decide, o cliente só mostra a dica): `limparTexto` tira o NUL, o
  surrogate sem par (regra 3) e os controles; troca `≥ ≤ − →` pelos equivalentes; recusa caractere fora do WinAnsi da
  Helvetica (emoji, ▲▼…) e palavra sem espaço acima de 40 letras (14 na célula da grade; não quebraria na folha). Erro por campo, com a chave do
  formulário (`<bloco>`, `<bloco>.itens.<i>`, `<bloco>.linhas.<i>.<j>`…). Título obrigatório e mais um bloco de conteúdo.
- **Pedido** (`lamina-pedido.ts`, app; só a sessão `nutri`): valida, cria a orientação em **rascunho** (`criarConteudo`:
  título da lâmina, resumo = subtítulo, visibilidade `todos` até a nutricionista escolher) e enfileira `lamina-pdf`
  (`FILA_DA_LAMINA`) com `{ tenantId, contentId, lamina }`. O payload leva o texto da lâmina (material genérico, sem dado de
  paciente); nada dele vai a log. Fila caiu → o rascunho recém-criado sai. "Gerar de novo" depois de "não coube" reaproveita
  o rascunho (`reaproveitar`: só orientação em rascunho sem PDF, do consultório da sessão). Sem `singletonSeconds` (o slot
  barraria o novo pedido logo depois de um job concluído); o job vivo do rascunho reaproveitado é conferido antes.
- **Estado** (`lerLamina`/`estadoDaLamina`): o do job no pg-boss, achado pelo payload, e o modelo (do payload). Com o PDF
  no conteúdo, `pronto` antes de olhar o desfecho do job (o 2º envio do mesmo rascunho termina `ignorado`); sem ele, o
  desfecho (`nao_coube`, `cota`, `falhou`).
  Polling pela rota leve `GET /api/painel/conteudos/[id]/lamina` (`requireApiNutri` com `renovar: false`, P12-14) a cada 3 s
  por até 2 min (`AtualizarLamina`).
- **Job** (`lamina-job.ts`, só o worker; `lamina-pdf.tsx` desenha): valida o payload de novo; consultório suspenso,
  conteúdo apagado/de outro tipo ou que já ganhou um PDF da nutricionista → `ignorado`; desenha e grava pelo `trocarPdf`
  (regra 9, tipo `orientacao_pdf`, ≤ 10 MB) com a opção nova `soSemArquivo` — com a linha de `contents` travada, desiste
  (`ArquivoJaPresenteError`) se o PDF dela chegou no meio; cota → `cota`; erro na última tentativa → `falhou` (log só com
  ids e o código).
- **Uma folha garantida** (`renderizarLamina`): desenha com a letra cheia e, se passar de uma página, de novo com a letra
  menor (`ESCALAS` 1 → 0,74; corpo de 10,5 → 7,8 pt), com o piso `LETRA_MINIMA` de 7 pt em todo texto (tabela e grade
  inclusive); nem assim → `null` e o job devolve `nao_coube` (a tela pede para encurtar). Nunca sai a 2ª folha. O rodapé é
  absoluto e o `paddingBottom` da página reserva a altura dele, estimada pela largura das letras.
- **Visual**: faixa do cabeçalho na cor do consultório com o logo (fundo branco) ou a sigla, nome, nutricionista e CRN e o
  ícone do modelo (`<Svg>`, o mesmo desenho da galeria); título grande com filete; caixa de destaque com o fundo na cor
  clareada; tabela com cabeçalho na cor; rodapé com o texto editável, consultório · nutricionista · CRN e a ressalva.
  Helvetica do PDF do plano (`paraWinAnsi`); marcador de lista em `<Svg>` (nada fora do WinAnsi). `coresDaLamina`: texto
  sobre a faixa (nome, nutricionista e CRN, ícone) branco ou escuro pela luminância (contraste WCAG cheio, sem tom suave), título escurecido até 4,5:1 sobre o branco quando a cor é
  clara, detalhes (marcador, filete, borda) ≥ 3:1. Sem cor de classificação.
- **Telas**: botão "Criar lâmina com a marca" na lista de Conteúdos → `/painel/conteudos/laminas` (galeria) →
  `/painel/conteudos/laminas/[modelo]` (formulário `'use client'` com estado controlado; o JSON vai no campo oculto
  `lamina`, ≤ 64 KB; action `gerarLaminaAction` com o modelo do `bind`). Pronto → `/painel/conteudos/<id>?lamina=pronta`
  ("Lâmina gerada. Confira o PDF, escolha quem vê e publique."); a página do conteúdo mostra (`AvisoDaLamina`,
  `lerEstadoDaLamina`, 1,5 s no máximo) "Gerando…" com o job vivo e, no rascunho sem PDF recusado (não coube, cota,
  falhou), a mensagem e "Gerar de novo a partir do modelo". A galeria está na busca do painel (`TELAS_DO_PAINEL`, só a
  nutricionista). O nome longo do consultório quebra a linha na coluna dele (nunca por baixo do ícone); a sigla sem logo
  ignora a pontuação da frente. Recepção negada (`requireNutri`/`requireApiNutri`), como nos Conteúdos.
- **Guardas**: `lamina-pdf.tsx` e `lamina-job.ts` na lista de proibidos do grafo do Next e no teste "só a partir de
  `src/worker/**`" (`exportacao.test.ts`); as rotas novas em `e2e/painel-rotas.ts` (axe).

---

## 5.7 Interface do painel (Plano 08)

### 5.7.1 Tokens de cor e `data-tema` (P08 D24)

- Fonte única dos valores: `TOKENS` em `src/lib/tema/tokens.ts`, cada token com `[claro, escuro]`. Exemplos: `fundo`,
  `cartao`, `texto`, `suave`, `borda`, `campo`, `link`, `erro`, `aviso`, `ok` e os fundos correspondentes.
- `PARES` lista os pares usados na interface com o contraste mínimo: texto 4,5:1; borda de campo 3:1. O teste
  `src/lib/tema/tema.test.ts` confere o contraste e que o `globals.css` repete os valores.
- `src/app/globals.css`: variáveis `--nd-*`; claros em `:root` e `[data-tema='claro']`; escuros em
  `[data-tema='escuro']` e em `@media (prefers-color-scheme: dark)` para `[data-tema='sistema']`; `@theme inline`
  expõe ao Tailwind (`bg-fundo`, `bg-cartao`, `text-suave`, `border-campo`…). A variante `dark:` segue o `data-tema`
  (`@custom-variant dark`). `@media print` volta aos claros. `:focus-visible` global.
- **Sem `light-dark()`**: o Safari só o tem a partir da 17.5 e a RNF-09 exige iOS 16.4+.
- O `data-tema` fica no contêiner do layout, não no `<html>`.
- Fontes Figtree (texto) e Bricolage Grotesque (títulos) por `next/font/local` desde o SUS-106 (antes `next/font/google`,
  que buscava as fontes no build e derrubava o CI): os `woff2` do subconjunto latin ficam versionados em `src/fontes/`
  (`LEIAME.md`: origem, licença OFL 1.1, subconjunto), servidas pelo próprio app (`src/app/layout.tsx`, o layout raiz), com `preload: false` desde o P08-13: no layout raiz o preload vale para **todas**
  as rotas, e o portal do paciente (`/p`, que tem fontes próprias, §5.7.6) baixava ~60 KB destas duas no celular antes do
  primeiro quadro sem usá-las. Fora do `/p` elas baixam quando a página as usa (`display: 'swap'`, com a fonte de reserva
  ajustada pelo `next/font`).

### 5.7.2 Cor do consultório (P08 D19, D23)

- O cabeçalho é neutro. A cor do tenant vai para o item ativo do menu, o cartão de destaque, os botões primários e o
  foco (`--nd-marca-base`, `--nd-marca-clara` em `src/app/painel/layout.tsx`).
- No escuro, `corNoEscuro` (`src/lib/tema/marca-tema.ts`) clareia a cor com branco em passos de 2% até passar 4,5:1 sobre
  o cartão e o fundo escuros. Calculado no servidor.
- `COR_PADRAO = '#1d6b5a'` (`src/modules/plataforma/marca-constantes.ts`), só para quem nunca gravou `cor_primaria`.
- Item ativo do menu: pílula na cor **e** sublinhado em negrito (`classeDoItem`, `src/app/painel/navegacao.ts`). A
  forma do texto é o sinal que não depende de cor (WCAG 1.4.1).

### 5.7.3 Componentes base (`src/components/ui/`)

| Componente | Uso |
|---|---|
| `Cartao` | Cartão do bento (raio 24). `destaque` usa a cor do consultório com texto branco e `data-sobre-marca` (foco branco) |
| `Botao`, `BotaoLink` | Alvo de 44 px (`min-h-11`). Variantes `primario` (cor da marca), `secundario`, `escuro` |
| `Aviso` | `erro` com `role="alert"`; `aviso`/`ok` com `role="status"` |
| `Selo` | Etiqueta curta de situação |

Guardas: `src/app/painel/cores.test.ts` (sem cor fixa, sem `dark:` espalhado, borda com token, ativo que não é só cor);
`src/app/painel/rotas-axe.test.ts` (a lista de rotas do axe bate com os `page.tsx`; RNF-10, P08 D25).

### 5.7.4 Layout e menu (P08 D20, D21)

- `src/app/painel/layout.tsx` monta o cabeçalho de todas as telas. **Não é barreira de segurança**: cada página chama
  `requireNutri` (guarda em `cabecalho.test.ts`). Com o DPA pendente, o cabeçalho mostra só marca, tema e "Sair".
  Desde o Plano 26 (T6, T8), o layout chama `requireEquipe('/painel', { permitirDpaPendente: true })` (as telas de aviso
  da recepção ficam dentro do painel; com `requireNutri` ela voltaria a "Sem permissão" sem fim) e passa o `papel` e o
  `financeiro` ao `CabecalhoPainel`. Os contadores clínicos (`contarEnviosRecebidos`, `contadorDeDuvidas`) só são lidos no
  ramo da nutricionista com o DPA em dia (`const nutri = completo && papel === 'nutri'`, `layout.tsx:36`); na recepção nem
  rodam (espião de leituras negadas em `layout.test.ts`, [§7.4.3](07-testes-qualidade-e-processo.md#743-guardas-de-código-leitura-do-fonte)).
- Menu de 8 itens fixos (`ITENS_DO_MENU`): Início, Pacientes, Agenda, Diários, Conteúdos, Financeiro (Plano 20, RN-327:
  para toda nutricionista, sem contador), Relatórios (Plano 26, §4.1: entre "Financeiro" e "Configurações"; marca também
  a impressão, `/painel/relatorios/imprimir`) e Configurações; "Exames recebidos" (Plano 12) e "Dúvidas dos pacientes"
  (Plano 15) entram quando ligados, e o menu chega a 10 itens (o cabeçalho quebra a linha, R-310 do Plano 20; aceito na
  spec do Plano 26, §4.1). "Configurações" é um
  hub de cartões e fica marcado também em WhatsApp, Alimentos e modelos (`DO_HUB`).
- **Menu da recepção** (Plano 26, RN-514): `itensDoMenu({ exames, duvidas, papel, financeiro })`
  (`src/app/painel/navegacao.ts:35`) com `papel: 'recepcao'` devolve só os itens de `ITENS_DA_RECEPCAO` (`:29`) — Início,
  Pacientes, Agenda, Financeiro (só com a permissão) e Relatórios, na ordem do menu da nutricionista; nunca Diários, Exames
  recebidos, Dúvidas dos pacientes, Conteúdos e Configurações, e item novo de outro plano fica fora dela por padrão.
  `itemAtual` marca "Pacientes" também em `/painel/cadastro/{id}` (`:52`), o cadastro do paciente pela recepção (PR 3).
- Menu da conta no avatar (`<details>`, `src/app/painel/menu-conta.tsx`): "Perfil e marca", "Segurança", "Manual",
  "Rever o tour de boas-vindas", "Sair". O da recepção (Plano 26) abre com "{nome} · Recepção" (`MSG_RECEPCAO.menuDaConta`)
  e "E-mail da conta: {e-mail}." (`MSG_RECEPCAO.emailDaConta`, neutro em gênero, RASCUNHO; o "Conectado como {e-mail}." é
  da nutricionista), não tem "Perfil e marca" (Configurações é da nutricionista) e o item do tour é "Rever o tour", que
  leva ao dela (`/painel?tour=recepcao-inicio`, `ID_TOUR_DO_INICIO`).
- Sem sino de avisos na v1 (P08 D21): os alertas ficam no Início, como `Aviso`.
- Plano 25 (PR 2): "Dúvidas dos pacientes" sai do menu; no lugar e na posição dele entra **"Mensagens"**, sempre na
  sessão `nutri` (`ITEM_MENSAGENS`), com o número das conversas não lidas somado ao das dúvidas abertas da IA Nutri e a
  consulta de 60 s; a fila virou a aba "Dúvidas da IA Nutri" de Mensagens e `/painel/duvidas` marca "Mensagens"
  ([§5.14.8](#5148-telas-do-painel)). Com "Exames recebidos" e "Relatórios" (Plano 26), o menu tem 10 itens.

### 5.7.5 Tema da conta (P08 D17)

- Colunas `user.tema` (`sistema`/`claro`/`escuro`, padrão `sistema`) e `user.guia` (`jsonb`), migration
  `drizzle/0088_preferencias_usuaria.sql`.
- Só `src/modules/plataforma/preferencias.ts` lê e grava, sempre com o `userId` da sessão (`gravarTema`, `lerGuia`,
  `marcarGuia`; exceção da regra 1). O `tema` chega à sessão pelo `additionalFields` do Better Auth com `input: false`.
- O servidor desenha o tema certo: sem piscada e sem script inline. A escolha vale em qualquer aparelho e sobrevive ao
  "Sair" (`Clear-Site-Data` não a apaga). Alternativas descartadas: cookie (deixaria o layout raiz dinâmico) e
  `localStorage` (apagado a cada saída).
- Botão `AlternarTema` (`src/app/painel/alternar-tema.tsx`): rótulo fixo "Modo escuro" com `aria-pressed`; em
  "sistema" vira o oposto do modo atual do aparelho (`proximoTema`). Funciona sem JavaScript (o formulário posta).

### 5.7.6 Portal: tokens, faixa e fontes (P08 D18; layout G no Plano 16)

O portal segue o modo do aparelho, **sem botão**: `data-tema="sistema"` fixo (`src/app/p/layout.tsx`,
`src/app/p/(portal)/layout.tsx`) e `themeColor` claro `#1d6b5a` e escuro `#0f1613`. O painel não mudou com o Plano 16
(G-D3, C-193): tudo o que é do portal fica escopado em `[data-app='paciente']`.

- **Tokens (D8, Desvio 2).** Fundo, texto, suave, cartão e borda do portal são os de `TOKENS` (os valores claros da spec
  §4.7 são os mesmos; os escuros ficam os atuais, aprovados pelo `contraste()`). Só os que faltavam são novos:
  `TOKENS_PORTAL` (`src/lib/tema/tokens.ts`) — `p-clara` (`#e2efe9` / `#1f3a31`, balão do paciente e quadro da
  orientação), `p-marco` (`#f0b867` nos dois modos, chip e marco âmbar) e `p-marco-texto` (`#14211d` nos dois modos: no
  escuro o `texto` é claro e reprovaria sobre o âmbar) —, com os pares de contraste em `PARES_PORTAL` (conferidos por
  `src/lib/tema/tema.test.ts`). Classes: `bg-p-clara`, `bg-p-marco`, `text-p-marco-texto`, `bg-faixa`, `text-faixa`,
  `bg-faixa-cartao`, `font-portal`, `font-portal-titulo`. A guarda `src/app/painel/cores.test.ts` varre `src/app/p` e
  `src/components`: nada de cor da paleta do Tailwind (exceção com motivo em `EXCECOES`, como o `bg-white` do logo em Eu).
- **Cor da faixa (RN-207, G-D7 = a).** `corDaFaixa(cor)` (`src/lib/tema/marca-tema.ts`) mistura a cor do consultório com
  preto em passos de 2% (`misturar(cor, '#000000', i / 50)`, `i` de 0 a 50) até o branco dar **≥ 4,5:1 sobre a faixa e
  sobre o cartão translúcido** da mini-jornada (a faixa misturada a 16% com o verde claro `#e2efe9`,
  `OPACIDADE_CARTAO_FAIXA`, `VERDE_CLARO_PORTAL`); a cor padrão `#1d6b5a` já passa e não muda. Por quê: a cor aceita pelo
  `perfilSchema` tem ≥ 4,5:1 com o branco, mas o cartão translúcido clareia o fundo (com `#767676`, 3,52:1). Calculada no
  servidor e posta em `--nd-faixa` pelo `src/app/p/(portal)/layout.tsx`; vale só no cartão de progresso de Hoje (a partir do Plano 26 nenhum cabeçalho do portal tem a faixa colorida: os de seção e de detalhe são claros, `bg-fundo`; a cor do consultório fica em Hoje) —
  botões e links continuam com `--nd-marca`. Sobre a cor (`[data-sobre-marca]`, o cartão de Hoje) o foco é branco (`--nd-foco: #ffffff`); no cabeçalho de detalhe o foco usa o token do tema,
  conferido no E2E (contorno ≥ 3:1 contra o `bg-fundo` do cabeçalho, claro e escuro). O cabeçalho de detalhe é `sticky` (`data-cabecalho-fixo`, `scroll-padding-top` no `globals.css`). O anel duplo de 2 px da RN-207 não foi feito
  (Desvio 15, backlog).
- **Fontes (D9, RNF-193).** `src/app/p/fontes.ts`: Red Hat Display (títulos e números, pesos 700/800/900,
  `--font-redhat`) e Atkinson Hyperlegible Next (texto, 400/700, `--font-atkinson`) por `next/font/local` (SUS-106: woff2
  versionados em `src/fontes/`), subconjunto `latin`, `display: 'swap'`, aplicadas só em `src/app/p/layout.tsx`. São servidas pelo próprio app
  (CSP `font-src 'self'`; o navegador não fala com o Google — LGPD). Os dois arquivos são variáveis (um `woff2` por família
  para todos os pesos, os mesmos que o Google entregava): a Red Hat é declarada na faixa `700 900` (abaixo de 700 cai no
  700, como as faces 700/800/900 de antes) e a Atkinson em **duas faces fixas, 400 e 700**, do mesmo arquivo (baixado uma
  vez), para o `font-medium` cair no 400 e o `font-semibold` no 700 como no `next/font/google` — uma faixa `400 700` daria
  500 e 600 de verdade e mudaria o peso de botões e rótulos (revisão do SUS-106). Só o subconjunto latin, que tem os acentos
  do português: um caractere de latin-ext ou vietnamese (ex.: "ł", "ş" num nome) sai na fonte de reserva, só ele
  (`src/fontes/LEIAME.md`). Orçamento: **160 KB** de `woff2` no primeiro carregamento de
  `/p`. Medido na T2: 126 112 bytes (≈ 123,2 KB) no primeiro carregamento; as fontes novas somam ≈ 95,6 KB em
  `.next/static/media` (menos de 0,1 MB na imagem comprimida). O `e2e/fontes-portal.spec.ts` (IP `10.9.19.6`, conta MULTI
  em `/p/escolher`; o plano dizia `10.9.26.1`, a dispatch da T2 deu este) mede de novo a cada execução e imprime o total
  (no fechamento, 08/10/2026: 123,2 KB em 4 arquivos — as duas do portal e as duas do painel, pré-carregadas pelo layout
  raiz). Desde o P08-13 (`preload: false` em Figtree e Bricolage, §5.7.1) o primeiro carregamento do `/p` baixa **só as
  duas fontes do portal**: ≈ 63 KB em 2 arquivos (os dois `woff2` marcados para preload no build, 34 024 + 30 668 bytes
  em `.next/static/media`). O E2E agora também limita a **2 arquivos** (`expect(fontes.length, 'só as fontes do
  portal').toBeLessThanOrEqual(2)`), além dos 160 KB. Para o portal não puxar a Bricolage pelo tour, o `Tour` recebe a
  fonte do título por prop (`classeTitulo`, §5.8.4).
- **Disposição (§4.2).** Cabeçalho claro, `main` e, nas cinco seções, a barra "Seções" fixa embaixo (em Hoje também a "Ações" no `main`); marcos de região
  `header`, `main`, `nav "Seções"` (e `nav "Ações"` em Hoje). Alvos de toque ≥ 44 px (`min-h-11`); WCAG 2.1 AA a 360 e 320 px,
  claro e escuro, sem rolagem horizontal com o texto em 200% (E2E `acessibilidade.spec.ts`); `prefers-reduced-motion`
  sem animação; linguagem neutra sobre o corpo (RN-206).

---

## 5.8 Manual guiado (P08-10, P08 D26, D27)

### 5.8.1 Conteúdo

`src/modules/ajuda/conteudo.ts` exporta `GUIAS`: 23 guias tipados (`boas-vindas`, `pacientes`, `plano-alimentar`,
`documentos`, `ia-nutri`, `inicio-paciente`, `perfil-paciente`, `questionarios`, `metas-modelos`, `prontuario`, `agenda`, `horarios`, `exames-recebidos`, `duvidas`, `diarios`, `conteudos`, `alimentos`,
`modelos`, `configuracoes`, `whatsapp`, `seguranca`, `biblioteca-do-plano` e `financeiro`; `exames-recebidos` do Plano 12, `ia-nutri` e `duvidas` do Plano 15, `inicio-paciente` e `perfil-paciente` do Plano 18, `biblioteca-do-plano` do Plano 19, `financeiro` do Plano 20, `questionarios` e `metas-modelos` do Plano 27). Plano 10A (D18): `documentos` (v1) antes do `prontuario`; `configuracoes` na v2 (seção "Dados para
documentos"); `seguranca` (v1) para `/conta/seguranca`, mostrado na própria tela num bloco "Como funciona"
(`ajuda-seguranca.tsx`), porque a tela fica fora do layout do painel; o teste do manual passou a cobrir `src/app/conta`. Plano 11:
`configuracoes` na v3 (seção de ajuda "Inteligência artificial (IA)", quatro itens; os passos do tour não mudaram — a
seção da tela tem `data-guia="ia-secao"`, mas nenhum passo aponta para ela, porque ela só aparece com a IA configurada); no `prontuario`, a pergunta comum
sobre "Ler valores com IA" entrou **sem** subir a versão (o recurso depende da liberação pela admin e os passos do tour não
mudaram; comentário no arquivo). Nenhuma tela nova do painel: a IA mora em telas que já tinham guia. Plano 15 (★ DO-6):
os guias novos `ia-nutri` (aba "IA Nutri" da ficha, antes do `prontuario`, cujo padrão casa qualquer aba) e `duvidas`
(fila "Dúvidas dos pacientes"), na versão 1; `boas-vindas` na **v3** (o passo do menu cita "Dúvidas dos pacientes") e
`configuracoes` na **v8** (o aditivo 1.2 e o passo `ia-nutri-secao`) — [§10.14.10](10-ia.md#101410-telas-textos-fixos-e-manual-guiado).
Plano 17: guia `plano-alimentar` na **v2** (comentário `// Plano 17: a seção Lembretes no app`): o passo novo "Lembretes no
app" (alvo `lembretes-app`, o `data-guia` do cartão da seção, depois de "Publicar") e a pergunta comum do limite ("Lembretes no
app: cada paciente recebe no máximo 24 lembretes por dia, sempre entre 6h e 22h no fuso do consultório. …"); o item da IA do
Plano 14B-2 continua sem ter subido a versão. Guia do portal `portal-novidades` na **v3** (Lembretes em Eu, §5.8.4). A seção
mora numa aba que já tinha guia: nenhuma tela nova do painel, nada em `SEM_AJUDA` (`src/modules/ajuda/conteudo.test.ts`, caso
"Plano 17: a seção \"Lembretes no app\" no guia do plano alimentar…").

Plano 18, PR 1 (abas Início e Perfil, [§4.2.10](04-modulos-clinicos.md#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1)):

- **Guia novo `inicio-paciente`**, na versão 1 (`conteudo.ts:161`), com título "Início do paciente". O título "Início" é
- **Guia novo `inicio-paciente`**, na versão 1 (`conteudo.ts:154`), com título "Início do paciente". O título "Início" é
  do guia de boas-vindas, e o teste "nenhum título de guia repetido" impede o mesmo h2 duas vezes no manual completo.
  - `padrao` `^/painel/pacientes/ID$`: só a aba Início da ficha.
  - Fica **antes** do `prontuario`, porque `guiaDaRota` pega o primeiro que casa, e o `prontuario` casa todas as abas.
  - Os quatro passos têm os alvos `cabecalho-paciente` (`layout.tsx:32`), `abas-prontuario` (`abas.tsx:37`),
    `adicionar-prontuario` (o botão Adicionar, `inicio/adicionar.tsx:28`) e `secoes-inicio` (`page.tsx:97`).
  - Os dois primeiros repetem os textos do `prontuario`. "Adicionar" diz "Um botão só para registrar anamnese, medidas,
    exames, atendimentos e prescrições."; "Seções", "Cada seção mostra quantos registros há e os três mais recentes."
  - A frase do selo "No app" da spec §8.3 fica para a Tarefa 9, com a v2. O teste garante que a v1 não fala do selo.
- **`prontuario` na v3** (`conteudo.ts:222`, comentário "3 = Plano 18: abas Início e Perfil"):
- **`prontuario` na v3** (`conteudo.ts:246`, comentário "3 = Plano 18: abas Início e Perfil"):
- **`prontuario` na v3** (`conteudo.ts:281`, comentário "3 = Plano 18: abas Início e Perfil"):
  - Passo `cabecalho-paciente`: "Nome, idade, situação e as medidas da última avaliação, com a data. O selo mostra se o
    paciente está arquivado ou bloqueado.".
  - Passo `abas-prontuario`: "Início reúne o que já foi feito; Perfil guarda o cadastro. Cada parte do acompanhamento
    tem a sua aba.".
  - O resumo e o primeiro item do "Passo a passo" passam a citar o Início e o Perfil.
  - Quem já viu a v2 recebe de novo o aviso "Primeira vez aqui?".
- **`pacientes` continuou na v1 no PR 1.** Só o item da gaveta mudou ("Reenviar convite" em "Acesso ao app", na aba
  Perfil); o tour não mudou. No PR 2 foi à v2 (abaixo).
- **Tela nova `/painel/pacientes/[id]/perfil`.** No PR 1 o `prontuario` cobria a tela (o padrão casa qualquer aba); no
  PR 2 ela ganhou o guia próprio `perfil-paciente` (abaixo). Nada em `SEM_AJUDA`.
- **Teste do manual.** O teste dos nomes citados entre aspas passou a ler também `src/modules/ficha` (`TSX_FORA`), onde
  ficam os textos do Início (`MSG_FICHA`).

Plano 18, PR 2 (cadastro em seções, lista e "No app", [§4.2.11](04-modulos-clinicos.md#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)):

- **`pacientes` na v2** (`conteudo.ts:51`, comentário "Plano 18: abas da lista, Ações e o cadastro em seções"; spec
  §8.1 e §8.4). Passos `novo-paciente` (sem mudança), `busca-pacientes` ("Ache um paciente pelo nome ou pelo e-mail. As
  abas separam ativos e arquivados; os bloqueados ficam em Ver bloqueados."), o novo `acoes-paciente` ("Em Ações você
  abre a ficha, edita o cadastro, arquiva ou reativa o paciente sem sair da lista."; alvo no cabeçalho da coluna
  "Ações", `src/app/painel/pacientes/page.tsx:122`) e o novo `cadastro-paciente` ("O cadastro fica em seções. Só nome,
  nascimento, sexo e e-mail são obrigatórios; o resto completa o registro da primeira consulta."; alvo no `<form>` de
  `paciente-form.tsx:107`, que só existe em "Novo paciente": na lista o passo aparece centralizado). A gaveta trocou "no
  filtro de situação" por "os arquivados ficam na aba Inativos" e "prontuário" por "ficha".
- **`inicio-paciente` na v2** (`conteudo.ts:161`): o passo `secoes-inicio` ganhou a frase da spec §8.3 ("… O selo No
  app marca o que o paciente vê no app.") e entrou o passo `no-app-cartao` ("O que o paciente enxerga no app, contado
  com as mesmas regras do app."; alvo no cartão, `inicio/cartao-no-app.tsx:48`). A gaveta explica o cartão e a página
  "No app do paciente" (a página `/app` cai no guia `prontuario`, que casa qualquer aba).
- **Guia novo `perfil-paciente`** (v1, `conteudo.ts:190`, título "Perfil do paciente"; padrão `^/painel/pacientes/ID/perfil$`,
- **`inicio-paciente` na v2** (`conteudo.ts:155`): o passo `secoes-inicio` ganhou a frase da spec §8.3 ("… O selo No
  app marca o que o paciente vê no app.") e entrou o passo `no-app-cartao` ("O que o paciente enxerga no app, contado
  com as mesmas regras do app."; alvo no cartão, `inicio/cartao-no-app.tsx:48`). A gaveta explica o cartão e a página
  "No app do paciente" (a página `/app` cai no guia `prontuario`, que casa qualquer aba).
- **Guia novo `perfil-paciente`** (v1, `conteudo.ts:184`, título "Perfil do paciente"; padrão `^/painel/pacientes/ID/perfil$`,
  antes do `prontuario`): o mesmo passo `cadastro-paciente` do guia `pacientes` e a gaveta com o nome social "só a
  pedido do paciente", o CPF fora da lista e do app (e o link "Abrir o cadastro existente (abre em nova aba)"), a
  observação na cópia dos dados do titular e o paciente bloqueado só para consulta.
- **`prontuario` continua na v3** (a do PR 1).
- Teste: `conteudo.test.ts`, casos "Plano 18 (§8.1)…", "Plano 18 (§8.3)…" e "Plano 18 (§8.4)…".

Plano 20 (Financeiro, [§12.6](12-financeiro.md#126-telas-navegação-e-manual-guiado)):

- **Guia novo `financeiro`**, versão 1, o **último** de `GUIAS` (`conteudo.ts:593`; o Plano 18 insere guias antes do
- **Guia novo `financeiro`**, versão 1, o **último** de `GUIAS` (`conteudo.ts:539`; o Plano 18 insere guias antes do
- **Guia novo `financeiro`**, versão 1, o **último** de `GUIAS` (`conteudo.ts:476`; o Plano 18 insere guias antes do
- **Guia novo `financeiro`**, versão 1, o **último** de `GUIAS` (`conteudo.ts:511`; o Plano 18 insere guias antes do
  `prontuario`), título "Financeiro", `padrao` `^/painel/financeiro(/.*)?$`: cobre as oito telas novas (nada em
  `SEM_AJUDA`). Ajuda com "Para começar" e "Perguntas comuns"; 12 passos com os alvos `financeiro-secoes`,
  `financeiro-cartoes`, `financeiro-saldo`, `financeiro-valor-consulta`, `financeiro-categorias`, `financeiro-filtros`,
  `financeiro-novo`, `financeiro-receber`, `financeiro-cancelar`, `financeiro-pendentes`, `financeiro-relatorios` e
  `financeiro-csv` (os passos de uma tela abrem no centro quando o alvo não está nela). Texto em rascunho até a aprovação
  do dono e da Debby (F-P4).
- **`boas-vindas` na v4** (comentário "4 = Plano 20"): o passo do menu passa a "Pacientes, Agenda, Diários, Conteúdos,
  Financeiro e Configurações ficam no topo. …", mantendo as frases de "Exames recebidos" e "Dúvidas dos pacientes" (limite
  de 300 caracteres do teste). Quem já viu a v3 vê o tour de novo.
- **`agenda` na v2** (comentário "Plano 20: Realizada gera a cobrança"): item novo no "Passo a passo" — "Ao marcar
  "Realizada" (ou registrar o atendimento da consulta), a cobrança é criada no Financeiro com o valor da consulta; a seção
  "Cobrança" da consulta mostra o valor e o recebimento."; os passos do tour não mudaram.
- **`inicio-paciente` continua na v2** (PR 3): item novo nas "Perguntas comuns" sobre a seção "Financeiro" do Início
  ([§12.4.4](12-financeiro.md#1244-seção-financeiro-no-início-da-ficha-us-308-rn-329)); como os passos do tour não mudaram e
  a mudança é só da gaveta, a versão não sobe (mesmo critério do item dos documentos; code review do #78).
- **Teste do manual.** `src/modules/financeiro` entrou em `TSX_FORA` (os rótulos citados entre aspas moram em
  `MSG_FINANCEIRO`); o caso do Plano 15 passou a `versao ≥ 3` e casos novos fixam `boas-vindas` 4, `agenda` 2 e o guia
  `financeiro` (versão, posição, rotas e alvos).

Plano 22 (exames e prescrição; cada PR que muda a tela sobe +1 sobre a versão da `main`, EP-D52; o PR 2 em detalhe logo abaixo):

- Plano 22: guia `exames-do-consultorio` na v1 (PR 2, `/painel/exames/*`: catálogo e modelos de solicitação).
- Plano 22: guia `configuracoes` na v9 (PR 2, o cartão "Exames").
- Plano 22: guia `prontuario` na v4 (PR 2, "Adicionar do catálogo", "Editar" e "Comparar" na aba Exames).
- Plano 22: guia `portal-novidades` na v4 (PR 3, "Exames" com os resultados liberados, §5.5.15).
- Plano 22: guia `documentos` na v3 (PR 4, a solicitação de exames, a fórmula, a marcação e as bibliotecas da receita;
  título "Documentos: receita, parecer e solicitação de exames"; os passos `nova-solicitacao` e `editor-solicitacao` antes
  de `preparar-documento`, T12).
- Plano 22: guia `configuracoes` na v10 (PR 4, o cartão "Prescrição", só com os documentos liberados).
- Plano 22: guia `prescricao` na v1 (PR 4, `/painel/prescricao/*`: itens salvos e modelos de prescrição), logo depois de
  `exames-do-consultorio` e antes do `financeiro`, que continua o último de `GUIAS` (Plano 20).
- Plano 22: guia `portal-novidades` na v5 (PR 4, "Compartilhar" em Eu › Meus documentos, [cap. 9, §9.12.6](09-documentos-assinados.md#9126-compartilhar-o-pdf-assinado-t11-us-380-rn-396-ep-d24-ep-d25-ep-d43)).

Plano 26 (Relatórios, PR 1, [§5.11](#511-relatórios-plano-26)):

- **Guia novo `relatorios`**, versão 1, logo **antes** do `financeiro` (que continua o último; as rotas não se cruzam),
  título "Relatórios", `padrao` `^/painel/relatorios(/(atendimentos|planos|agenda|financeiro|ranking))?$`: as seis
  seções. Passos da spec §6.2 com os alvos `abas-relatorios`, `filtro-periodo` ("Escolha até 12 meses.", sem o local — a
  frase do local entra na v2, com o Plano 23) e `exportar`. A impressão fica em `SEM_AJUDA` ("página de impressão, sem
  menu"). Texto da ajuda em rascunho até a aprovação do dono e da Debby.
- **`boas-vindas` na v5** (comentário "5 = Plano 26"): o passo do menu passa a "Pacientes, Agenda, Diários, Conteúdos,
  Financeiro, Relatórios e Configurações ficam no topo. …"; para caber nos 300 caracteres, a frase da IA Nutri ficou "Com a
  IA Nutri ativada, "Dúvidas dos pacientes" aparece também, com o número das abertas.".
- **Teste do manual.** `src/modules/relatorios` entrou em `TSX_FORA` (os rótulos citados moram em `MSG_RELATORIOS`); o
  caso do Plano 20 passou a `versao ≥ 4` e casos novos fixam `boas-vindas` 5 e o guia `relatorios` (versão, rotas, passos).
Plano 27, PR 2 (questionário pré-consulta, [§4.2.14](04-modulos-clinicos.md#4214-questionário-pré-consulta-plano-27-pr-2)):

- **Guia novo `questionarios`**, versão 1, logo **antes** de `prontuario` (`conteudo.ts:213`; a ordem decide o
  `guiaDaRota`), título "Questionários pré-consulta", `padrao` `^/painel/questionarios(/.+)?$`: cobre a lista, `novo` e
  a edição. Ajuda com "Passo a passo" e "Perguntas comuns"; dois passos, com os alvos `questionarios-novo` e
  `questionarios-automatico` (o cartão "Envio automático").
- **Anamnese › Questionários e a tela do envio** (`/painel/pacientes/[id]/anamnese/questionarios` e `…/[envioId]`) caem no
  `prontuario` pelo padrão de sempre; o guia **não** subiu de versão (comentário no arquivo: os passos e a versão + 1 ficam
  para a T10). Nada em `SEM_AJUDA`.
- **Teste do manual.** `src/modules/questionarios`, `recordatorio` e `metas` entraram em `TSX_FORA`; casos novos fixam o
  guia `questionarios` (versão, posição antes de `prontuario`, as três rotas, os alvos) e as duas rotas da ficha no
  `prontuario`.

Plano 27, PR 3 (metas, [§4.2.15](04-modulos-clinicos.md#4215-metas-do-paciente-plano-27-pr-3)):

- **Guia novo `metas-modelos`**, versão 1, logo depois de `questionarios` e **antes** de `prontuario` (`conteudo.ts:245`),
  título "Modelos de metas", `padrao` `^/painel/metas(/.+)?$`: cobre a lista, `novo` e a edição. Ajuda com "Passo a passo"
  (inclui a dica fixa "ajuste cada meta ao paciente antes de atribuir") e "Perguntas comuns" (o atalho dos lembretes só
  "quando o paciente ainda não tem um lembrete ligado desse tipo", RN-549); dois passos, com os alvos `metas-novo` e
  `metas-incluir-sugestoes`.
- **A seção Metas e o registro da meta** (`/painel/pacientes/[id]/plano-alimentar` e `…/plano-alimentar/metas/[metaId]`)
  caem no guia `plano-alimentar`, que **não** subiu de versão (continua na v2; comentário no arquivo: o passo da seção e a
  versão + 1 ficam para a T10). O cartão já tem `data-guia="metas"`, sem passo que aponte para ele. Nada em `SEM_AJUDA`.
- O guia do portal (`portal-novidades`) não fala do card "Metas de hoje" nem de "Minhas metas" (T10).
- **Teste do manual.** Casos novos fixam o guia `metas-modelos` (versão, título, as três rotas, posição antes de
  `prontuario`, os alvos e a dica fixa), a frase única do atalho dos lembretes com a condição e as duas rotas da ficha no
  `plano-alimentar`.
Plano 21, PR 2 (avaliação física, [§4.7.5](04-modulos-clinicos.md#475-telas-e-guia)): **guia novo `avaliacao-fisica`**, na
versão 1 (`conteudo.ts:176`; 19 guias neste branch), **antes** do `prontuario` (que continua na v3), com o padrão
`^/painel/pacientes/ID/(antropometria|gasto-energetico|evolucao)(/.*)?$`: cobre a lista e o formulário, o detalhe, a edição,
"Versões anteriores", "Ver fotos", a Evolução e "Comparar fotos" — nada em `SEM_AJUDA` (AF-D54). Passos com os alvos
`secoes-avaliacao` (`antropometria-form.tsx:636`), `metodo-avaliacao` (`:478`), `editar-avaliacao` e `versoes-avaliacao`
(os botões do detalhe, `[avaliacaoId]/page.tsx:127`, `:131`); a parte do gasto energético entra na Tarefa 11 (v2). Texto
marcado como rascunho para o `revisor-interface` e a Debby (AF-P5). Teste "Plano 21 (AF-D54)" em `conteudo.test.ts`.
Plano 19 (Plano alimentar 2; versões conferidas no código em `a7978a6`, 17/11/2026). Quem já viu a versão anterior de
cada guia recebe de novo o aviso "Primeira vez aqui?" no painel e "O manual do app foi atualizado. Quer ver o que há de
novo?" no app:
| Guia | Versão | O que mudou | Onde |
| `plano-alimentar` | 2 → **3** | Passos "Como montar o plano" (alvo `modo-plano`) e "Dias da semana" (alvo `dias-refeicao`) entre "Refeições e alimentos" e "Publicar" (edição no lugar num arquivo disputado, avisada à orquestradora); a gaveta não cita texto livre, dias, "Ligado ao plano" nem os avisos da publicação (Minors das Tarefas 4, 7 e 9) | `src/modules/ajuda/conteudo.ts:57` |
| `alimentos` | 1 → 2 → **3** | 2 (Tarefa 3): resumo "As tabelas públicas de composição (TACO) e os alimentos que você cadastrar ("Meu alimento"), com as medidas caseiras." 3 (Tarefa 12, PR do seed): resumo "As tabelas públicas de composição (TACO e USDA, com o nome traduzido do inglês) e os alimentos que você cadastrar ("Meu alimento"), com as medidas caseiras." e o passo "Busca": "Procure pelo nome, em português ou em inglês; entre os que começam com o termo, os seus alimentos e os da TACO aparecem antes dos da USDA. No plano alimentar, a busca de alimentos tem o filtro "Fonte"." (a condição da RN-230; o filtro fica no diálogo "Buscar alimento" do editor, não em `/painel/alimentos`) | `conteudo.ts:291` |
| `configuracoes` | 8 → 9 → … → 16 → **17** | 9: resumo com "a biblioteca do plano (minhas refeições, listas de substituição e perfis de referência)"; 17 (Tarefa 12, PR do seed; as versões 10 a 16 são de outros planos): "alimentos (TACO, USDA e os seus)" no resumo, como o cartão "Alimentos" ("TACO, USDA e os seus alimentos.", `src/app/painel/configuracoes/page.tsx:15`) | `conteudo.ts:316` |
| `biblioteca-do-plano` | **1** (novo, o 19º guia) | `padrao` `^/painel/planos/(refeicoes\|listas\|referencias)(/.*)?$`; seções "Perfis de referência", "Minhas refeições" e "Listas de substituição" e três passos sem alvo (como os de `modelos`). Cobre as seis telas novas da biblioteca, então nada entrou em `SEM_AJUDA` | `conteudo.ts:396` |
| `portal-novidades` (portal) | 3 → **4** | §5.8.4 | `src/modules/ajuda/portal.ts:19` |

| Campo | Papel |
|---|---|
| `id` | Chave do progresso (regex `ID_GUIA`) |
| `versao` | Sobe quando o texto muda de verdade: o aviso "Primeira vez aqui?" volta (D27) |
| `padrao` | `RegExp` da rota; `guiaDaRota` pega o primeiro que casar |
| `ajuda` | Resumo e seções da gaveta e da página do manual |
| `passos` | `{ alvo?, titulo, texto }`; `alvo` casa com `data-guia` na tela |

O texto é **rascunho** até o dono e a Debby aprovarem (P08-08), sem dado de saúde nos exemplos (comentário no arquivo).

Plano 22, PR 2 (exames do consultório, [§4.2.12](04-modulos-clinicos.md#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2)):

- **Guia novo `exames-do-consultorio`** (o 20º de `GUIAS`; desde o rebase sobre o Plano 20, logo antes do `financeiro`), na versão 1 (`conteudo.ts:500`), título "Exames do consultório", `padrao`
  `^/painel/exames(/.*)?$`: as seis telas do hub (catálogo, exame do catálogo, modelos de solicitação). O
  `/painel/exames-recebidos` continua no guia `exames-recebidos` (o padrão exige `/` ou o fim depois de `exames`). Cinco
  passos, com os alvos `secoes-exames` (`src/app/painel/exames/secoes.tsx`), `nomes-para-comecar`
  (`catalogo/nomes-para-comecar.tsx`), `novo-exame-catalogo` (`catalogo/page.tsx`), `faixas-consultorio` e `modelos-nota`
  (`catalogo/exame-catalogo-form.tsx`; os dois últimos só no formulário do exame). Resumo: "O catálogo com os exames que
  você pede e lê, com as suas faixas e os modelos de nota, e os modelos de solicitação. Nada daqui aparece para o
  paciente." Rascunho para o `revisor-interface` e a Debby (PM-E12).
- **`configuracoes` na v9** (`conteudo.ts:407`, +1 sobre a `main`, EP-D52): o resumo cita "exames do consultório", e o
  passo `cartoes-configuracoes` termina com "Em "Exames" ficam o catálogo de exames, as suas faixas e os modelos de
  solicitação.".
- **`prontuario` na v4** (`conteudo.ts:215`): o quarto item do "Passo a passo", "Na aba Exames, "Adicionar do catálogo"
  monta as linhas com os exames do seu catálogo; copie a faixa impressa no laudo para ver a classificação. "Editar"
  corrige um exame já lançado e guarda a versão anterior, com a justificativa. Para ver a evolução entre datas, marque
  "Comparar" em 2 a 6 exames." A Tarefa 5b acrescentou o "Comparar" no mesmo item sem subir de novo (um +1 por PR que
  muda a tela). As telas novas da ficha (detalhe, editar, versões e comparativo) ficam no `prontuario`, cujo padrão casa
  qualquer aba; nada em `SEM_AJUDA`.
- **Teste do manual** (`conteudo.test.ts`): `TSX_FORA` passou a ler `src/modules/exames` (os textos de `MSG_EXAMES`); os
  pins antigos de `prontuario` e `configuracoes` viraram `toBeGreaterThanOrEqual`, e os casos novos do Plano 22 fixam
  `exames-do-consultorio` na v1, `configuracoes` na v9 e `prontuario` na v4.

### 5.8.2 Componentes

| Peça | Arquivo | Comportamento |
|---|---|---|
| Tour | `src/components/guia/tour.tsx` (desde o Plano 16, T14; antes em `src/app/painel/guia/`) | `<dialog>` modal nativo (`showModal`: foco preso, `Esc`, fundo inerte). "{i} de {n}", "Voltar", "Próximo", "Concluir", "Pular o tour". Passo sem alvo aparece centralizado. Respeita `prefers-reduced-motion`. Não executa ações |
| Orquestração | `src/app/painel/guia/guia-do-painel.tsx` | Só o tour de boas-vindas abre sozinho, uma vez, no `/painel`, com o DPA aceito. Tours por tela não abrem sozinhos: aviso "Primeira vez aqui?" com "Ver como funciona" e "Dispensar". `?tour=boas-vindas` reabre |
| Gaveta | `src/app/painel/guia/gaveta-ajuda.tsx` | "Ajuda: {tela}" num `<dialog>` à direita, com o resumo, "Ver o tour desta tela" e "Abrir o manual completo" |
| Central | `src/app/painel/ajuda/page.tsx` | "Manual do NutriDeby" com índice "Nesta página". Funciona sem JavaScript e imprime. Chama `requireNutri` |

### 5.8.3 Progresso

- `user.guia` guarda só `{ id: { v, estado } }`, com `estado` em `concluido`, `dispensado`, `visto` (`ESTADOS_GUIA`).
  Sem data por passo, sem cliques, sem envio a terceiros (D27).
- `marcarGuia` grava com `jsonb_set` numa instrução (duas abas não se apagam). Recusa calada fora das regras: id fora do
  formato, versão fora de 1 a 1000, estado fora da lista.
- `precisaDoGuia(progresso, guia, estados)`: verdadeiro se não há registro, se a versão gravada é menor ou se o estado
  não está na lista pedida. Fica em `src/modules/ajuda/precisa-do-guia.ts` desde o P08-13 (reexportada por `conteudo.ts`,
  então os imports do painel não mudam; o tipo do guia é só `{ id, versao }`): o portal (`GuiaDoPortal`) importa dali,
  para não levar ao navegador os textos dos guias do painel (`GUIAS`).
- O seed do E2E marca todos os guias como concluídos nas contas do E2E; a conta do `manual.spec` começa zerada
  (spec §4.3).

### 5.8.4 Manual guiado do portal (Plano 16, T14, US-199, RN-212, PM-G10)

- **Conteúdo:** `GUIA_PORTAL` (`src/modules/ajuda/portal.ts`), fora de `GUIAS` (que é do painel e casa por rota do
  painel): id `portal-novidades`, versão **2** desde o Plano 15 (★ DO-6: a IA Nutri vai ao ar ligada pela nutricionista e as
  frases do mural, de Plano — "…e, quando liberada, a IA Nutri" — e dos dois pedidos de IA, um para os exames em Eu ›
  Privacidade e outro para a IA Nutri em Plano, mudaram para todos; a regra de privacidade é a mesma redação do rodapé do
  mural, `MSG_MURAL.rodape`) e **3** desde o Plano 17 (Tarefa 6: em "Perguntas comuns", "Se a sua nutricionista configurou
  lembretes, eles ficam em Eu › Lembretes, e você pode desligar qualquer um." — com a ressalva, porque o guia é o mesmo para
  todos os pacientes; o tour não mudou, os 5 alvos são os mesmos) e **4** desde o Plano 19 (Tarefa 10d: o item de Plano em
"Onde fica cada coisa" passou a "Plano: as refeições de hoje (as dos outros dias em "Ver outros dias"), o PDF, a lista de
compras, os conteúdos e, quando liberada, a {NOME_IA_NUTRI}." — edição no lugar — e, em "Perguntas comuns", "Quando a sua
nutricionista ligar listas de substituição, receitas ou materiais ao seu plano, eles ficam em Plano, em "Ligado ao seu
plano"."; o tour não mudou; a 4 chega pouco depois da 3, em deploys próximos). **A subida para a v3 mostra "O manual do app foi
  atualizado. Quer ver o que há de novo?" uma vez a todo paciente que já viu a v2** (`avisoDoGuia`, teste em
  `src/modules/ajuda/portal.test.ts`), em qualquer consultório, tenha ou não lembretes (alternativa registrada no plano e não
  escolhida: acrescentar o item sem subir a versão). Título "Como usar o app", a ajuda da página `/p/ajuda` e 5 passos com os alvos
  `faixa`, `mural`, `respostas`, `acoes` e `secao-eu` (`data-guia` no cabeçalho (`CabecalhoSecao` de Hoje), no `main` de Hoje, no primeiro item de
  refeição do mural, na `BarraDeAcoes` e no link de Eu da `NavInferior`). O passo "Responder à refeição" tem texto que
  independe do item (fora da janela de 90 min não há alvo). Ajuda, passos e aviso não falam de peso nem de IMC (teste em
  Versões 10 e 11 (Proposta B, spec §17 e §18): a v10 reescreveu o passo "Seu acompanhamento" para o cabeçalho e a barra de Hoje; a v11 (PR 3,
  +1 sobre a 10 da main) estende a barra e o cabeçalho às outras quatro seções e põe o ícone de mensagens "no canto do cabeçalho de cada parte".
  `src/modules/ajuda/portal.test.ts`). Textos em rascunho até a Debby (G-D10).
- **Aviso** (`AVISO_PORTAL`): só ele abre sozinho, uma vez por conta, em Hoje (`GuiaDoPortal`,
  `src/app/p/(portal)/inicio/guia-do-portal.tsx`), e grava "visto" ao aparecer — "O app mudou. Quer ver onde ficou cada
  coisa?" para quem já usava o app e "Boas-vindas ao app do seu acompanhamento. Quer ver como funciona?" para quem entra
  pela primeira vez (G-D17 = a: `jaUsavaOAppNaTransacao(tx, patientId, hoje)`, `src/modules/portal/acesso.ts`, chamada
  por `faixaDeHoje` na transação da faixa desde o P08-13, §5.5.13; `jaUsavaOApp(ctx, hoje)`, com transação própria,
  continua no módulo. Olha se há `access_events` do paciente antes de hoje, pela RLS do paciente e sem `auditRead`). "Ver como funciona" abre o tour; "Agora não" grava
  "dispensado". Desde o Plano 15, quem já viu uma versão **anterior** do guia (`ProgressoGuia.v` < `GUIA_PORTAL.versao`)
  recebe "O manual do app foi atualizado. Quer ver o que há de novo?" (`AVISO_PORTAL.atualizado`, `avisoDoGuia`), nunca
  "O app mudou" de novo (spec C §7.8); o aviso vale para todo paciente que viu a versão 1, em qualquer consultório.
- **Tour:** o mesmo `Tour` do painel, agora em `src/components/guia/tour.tsx`, com as props `focoAoFechar`
  (padrão o botão "Ajuda" do painel; no portal, o link de Eu), `folhaEvitaAlvo` (padrão `false`; no portal, a folha sobe
  para o topo quando o alvo encosta no rodapé, para não cobrir a barra de ações — conferido no E2E) e, desde o P08-13,
  `classeTitulo` (a classe do título do passo; padrão `font-titulo text-xl font-semibold`, a Bricolage do painel; o
  portal passa `font-portal-titulo text-xl font-bold`, a Red Hat Display, e não baixa a Bricolage, §5.7.6). Reabre por
  `/p/inicio?tour=portal-novidades` ("Ver o tour de novo" em `/p/ajuda`, que Eu liga por "Como usar o app").
- **Progresso e regra 1:** o mesmo `user.guia` da conta (vale em todos os aparelhos e consultórios, RN-210), gravado por
  `marcarGuiaPortalAction` (`src/app/p/(portal)/ajuda/actions.ts`, `requirePaciente` na primeira linha) e lido por
  `lerGuia`. `src/modules/plataforma/preferencias.ts` passou a ser chamado também pela **sessão de paciente**, sempre com
  o `userId` de `requirePaciente`, nunca do formulário — a exceção da tabela `user` na regra 1 do `CLAUDE.md` diz isso.

---

## 5.9 Como estender com segurança

### Novo tipo de notificação

1. Acrescente o tipo em `TipoNotificacao` e os rótulos em `src/modules/notificacoes/tipos.ts`.
2. Migration que amplia o CHECK de `notifications.tipo` (exemplo: `0084_conteudo_novo.sql`). Rode com
   `DATABASE_URL_MIGRATOR`.
3. Texto em `mensagens.ts` (`emailDaNotificacao`, `textoWhatsapp` ou `AVISOS_DO_PORTAL`). Push com texto neutro.
4. Se tiver consulta e precisar de "uma por horário", avalie `TIPOS_UM_POR_HORARIO` e o índice parcial.
5. Se for WhatsApp, decida se entra em `CONTA_COTA` ou `FORA_DA_COTA`.
6. Grave a linha na transação da ação e chame `dispararEnvio(tx, tenantId)` se precisar sair já. Respeite o horário
   silencioso se não for resposta a uma ação de agora.

### Nova escrita na agenda

- Trave paciente → consulta → notificações, nessa ordem.
- Calcule horários livres **antes** da transação; deixe o `EXCLUDE` decidir a corrida; envolva em `repetirSeDeadlock`.
- Escritas em `appointments` já são auditadas pelo gatilho; não chame `recordAudit`.

### Nova tabela que o fluxo público ou o portal precisa

- O `publico` e a escrita do paciente nascem negados. Libere por comando (`app_allow_publico`,
  `app_allow_paciente_escrita`) e acrescente a entrada com o motivo em `PUBLICO_LIBERADO` ou `PACIENTE_ESCREVE`. A
  guarda do CI quebra se esquecer (regra 2 do `CLAUDE.md`).

### Nova tela do portal

O checklist de tela nova (painel e portal) está no [§7.4.5](07-testes-qualidade-e-processo.md#745-checklist-tela-nova).

- Comece com `requirePaciente(path)`; use o `ctx` devolvido em `withTenant`. Rota em `/api/p/*`: `requireApiPaciente`
  e, em POST, `mesmaOrigem` antes da sessão. A origem tem guarda (`src/app/api/mesma-origem-rotas.test.ts`, P09-01);
  a sessão, **nenhuma no portal**: uma página ou rota sem `requirePaciente`/`requireApiPaciente` passa no CI.
- Dado de saúde devolvido → `auditRead` na mesma transação (P06 D22).
- Nada novo no cache offline: só "Meu plano" (P06 D6). Se precisar mudar isso, revise `sw-regras.ts` e as regras de
  limpeza.
- Seções (Plano 16): toda página nova de `src/app/p/(portal)` marca uma seção — ponha a rota no `tambem` da seção certa em
  `SECOES_DO_PORTAL` (o teste `src/app/p/navegacao.test.ts` quebra se esquecer). Seção nova (sexta coluna) exige decisão
  do dono. Tela de seção usa o `CabecalhoSecao` e a `NavInferior`; tela de detalhe, o `CabecalhoDetalhe` com "Voltar para {destino}". Medida
  corporal nova no portal entra no objeto `respostas` de `src/modules/portal/peso-oculto-portal.test.ts` (§5.5.14).

### Novo conteúdo visível ao paciente

- Tabela sem `patient_id` que o paciente lê pela audiência → política `paciente_conteudo_visivel` e entrada em
  `CONTEUDO_POR_AUDIENCIA` (regra 2 do `CLAUDE.md`). Nunca filtre a audiência à mão no portal.

### Novo guia do manual

- Acrescente em `GUIAS` com `id`, `versao: 1`, `padrao` e `passos`; marque os alvos com `data-guia`. Subir `versao` faz o
  aviso voltar para todos.

---

## 5.10 Operação

### Variáveis de ambiente (só nomes)

| Variável | App | Worker | Efeito |
|---|---|---|---|
| `ENCRYPTION_KEY` | sim | sim | Base das chaves HKDF do link da consulta, do código da página pública e dos limites |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | sim | — | Página pública; chaves de teste recusadas em produção |
| `TRUSTED_PROXIES` | sim | — | IP real para limites, auditoria e Turnstile |
| `EMAIL_TRANSPORT`, `EMAIL_FROM`, `RESEND_API_KEY`, `MAILPIT_URL` | sim | sim | Transporte de e-mail |
| `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` | sim | sim | Liga o WhatsApp (juntas ou nenhuma) |
| `EVOLUTION_WEBHOOK_SECRET` | sim | — | Segredo-mestre do JWT do webhook (≥ 32 caracteres; o de exemplo é recusado em produção) |
| `EVOLUTION_WEBHOOK_URL`, `EVOLUTION_WEBHOOK_URL_PUBLICA` | sim | — | Endereço que a Evolution chama; interno em produção |
| `WHATSAPP_SANDBOX` | sim | sim | Só fora de produção |
| `VAPID_PUBLIC_KEY` | sim | sim | No app, só para o navegador; tem de ser a do worker |
| `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | — | sim | Envio de push |

Configuração de serviço muda pelo Easypanel, nunca por `docker service update` (regra 6 do `CLAUDE.md` do projeto).
A tabela completa de variáveis (todos os processos, validação e onde cada uma é lida) está em [§1.9](01-visao-geral-e-arquitetura.md#19-variáveis-de-ambiente).

### Jobs do worker (`src/worker/index.ts`, `src/jobs/queues.ts`)

Filas deste capítulo: `notificacoes` (a cada minuto + envio imediato), `lembretes-rotina` (a cada minuto, Plano 17), `whatsapp-evento`, `agenda-tenant`,
`agenda-limpeza` (04:30), `diario-foto`, `expirar-diario-foto` (a cada 15 min) e `email`. Gatilho, função, novas
tentativas e payload de cada uma: [§6.2.3 Filas](06-worker-seguranca-operacao.md#623-filas).

### Sinais úteis

- Na partida, o worker loga o modo do WhatsApp (`evolution`, `sandbox` ou `desligado`) e se o push está ligado, sem URL
  nem chaves.
- Cada notificação processada loga `tenantId`, id, canal, tipo, resultado, motivo e código de erro. Nunca texto,
  e-mail, número, endpoint ou link (RNF-11).
- Lembretes de rotina (Plano 17): um log por tenant e execução, "lembretes de rotina processados", com `enviados`, `pulados` e
  `falhas`; "lembretes de rotina com configuração inválida" com a contagem. Nunca o nome do suplemento, o texto livre ou o
  nome da refeição.
- Na tela da consulta do painel, `listarNotificacoesDaConsulta` mostra cada lembrete com a situação em texto
  (`situacaoDaNotificacao`: "Agendado para…", "Não enviado: {motivo}").

---

## 5.11 Relatórios (Plano 26)

PR 1 (US-480 a US-487, PD-100): a área **Relatórios** da nutricionista. Spec
`docs/superpowers/specs/2026-11-17-nutridebby-26-relatorios-recepcionista-design.md` (RN-480 a RN-497); plano
`docs/superpowers/plans/2026-11-17-nutridebby-26-relatorios-recepcionista.md` (T1 a T3). Sem migration: só leitura das
tabelas que já existem e o `exportar` no `audit_log`.

### 5.11.1 Módulo (`src/modules/relatorios/`)

| Arquivo | Papel |
|---|---|
| `constantes.ts` | `SECOES` (a ordem das abas), `RANKING_LIMITE = 20`, `MESES_MAX = 12`, `FAIXAS_ETARIAS`, `MSG_RELATORIOS` (os textos da §6.2) |
| `periodo.ts` | `periodoDaUrl` (meses inteiros 'AAAA-MM' no fuso, no máximo 12, "De" ≤ "Até", sem mês futuro; erro → os números do padrão), `opcoesDeMes` (RE-D48: do mais antigo entre o primeiro cadastro e o mês atual − 11), `limitesDoMes` (só **importa** de `agenda/fuso.ts`, C-483) |
| `acesso.ts` | `secoesPermitidas`/`podeVerSecao` (RN-480: um lugar só para abas, página, CSV e impressão; a recepção já está na tabela, para a T11b) e `exigirSecao`, chamada por cada leitura **antes** de abrir a transação |
| `pacientes.ts`, `atendimentos.ts`, `planos.ts`, `agenda.ts`, `financeiro.ts`, `ranking.ts` | Uma função por seção, **uma transação**, agregação no SQL (`count(*) filter`, mês no fuso). Nenhuma coluna de conteúdo; Financeiro e Ranking por receita só pelas funções de `src/modules/financeiro/resumo.ts` (RN-491); Ranking com `limit 20` e empate por `app_unaccent(lower(nome exibido))` (RE-D68) |
| `leitura.ts` | `lerSecao(secao, …)`: a tela, a impressão e o CSV leem por aqui |
| `comum.ts` | `prepararSecao` (seção, local e período antes da transação) e `fecharLeitura` (chama o `naMesmaTransacao` dentro da transação, com os dados que vão sair) |
| `csv.ts` | `linhasCsv`, `montarCsv`, `nomeDoArquivo` (RN-494: `;`, BOM, CRLF, meses mm/aaaa, vírgula decimal, escape de fórmula do Financeiro) |
| `registro.ts` | `registrarExportacao` e `exportacaoNaLeitura` (RN-493) |

O filtro de **local** (RN-482) é da Fase B, com o Plano 23 na `main` (T11a): até lá `prepararSecao` recusa `localId`
preenchido e a tela não mostra o campo.

### 5.11.2 Telas (`src/app/painel/relatorios/`)

| Rota | Arquivo | O que faz |
|---|---|---|
| `/painel/relatorios` (Pacientes), `/atendimentos`, `/planos`, `/agenda`, `/financeiro`, `/ranking[?por=receita]` | `page.tsx` de cada seção → `telaDosRelatorios` (`tela.tsx`) | h1 "Relatórios", abas (`abas.tsx`: `nav` "Seções dos relatórios", links com `aria-current`, levando `de`/`ate`), período (`filtros.tsx`, formulário GET), h2 da seção com "Baixar CSV" e "Ver versão para imprimir" (`prefetch={false}`), conteúdo (`secoes.tsx`) |
| `/painel/relatorios/imprimir?secao=…&de=…&ate=…[&por=…]` | `imprimir/page.tsx` | Cabeçalho (consultório, "Relatório de {seção}", período, "Local: Todos", "Gerado em"), as mesmas tabelas sem barras, rodapé da §6.2, "Imprimir ou salvar em PDF" (`window.print`) e "Voltar aos relatórios" (`print:hidden`); `<title>` "Relatório de {seção} — {consultório}" (`generateMetadata`) |
| `GET /api/painel/relatorios/csv?secao=…&de=…&ate=…[&por=…]` | `src/app/api/painel/relatorios/csv/route.ts` | O arquivo `relatorio-{secao}-{de}-a-{ate}.csv` (`relatorio-ranking-consultas-…`/`-receita-…`); `HEAD` → 405 |

- **Sessão (RE-D51):** no PR 1 todas as páginas e a rota chamam `requireNutri`/`requireApiNutri`, com o acesso
  `ACESSO_DA_NUTRI` (`url.ts`: todas as seções). A T11b troca por `requireEquipe` e entra em `ROTAS_DA_RECEPCAO`.
- **Período (RN-481):** `filtroDaUrl` (`url.ts`) lê `de`/`ate`; com erro, os números são os do padrão, os `<select>` ficam
  com o que veio (quando o mês está nas opções), o erro fica junto do campo com `aria-invalid` + `aria-describedby` (o
  aviso e "Mostrando {mês de ano} a {mês de ano}."), sem `role="alert"`, e o foco vai ao aviso na montagem
  (`foco.tsx`, `FocoNoAviso`). `?erro=periodo` (a volta do CSV) vale como "Período inválido. Mostrando os últimos 12
  meses.". As abas e o critério do Ranking levam o período só quando ele veio na URL e é válido.
- **Tabelas (RNF-481):** `tabela.tsx` — `caption` (sr-only; o título visível é o h3 do bloco) e `th scope`; a tabela por
  mês fica num `role="region"` focável com `focus-visible:outline-offset-[-3px]`. Barras (`barras.tsx`, Agenda e
  Financeiro): `aria-hidden`, cor por classe de token (`fill-ok`, `fill-erro`), legenda em texto, `print:hidden`.
- **Estados:** "Ainda não há dados neste período." quando a seção não tem nada a contar (`semDados`; o Ranking diz isso
  dentro do próprio bloco); Financeiro não configurado → "O Financeiro ainda não foi configurado." + "Configurar o
  Financeiro". Ranking: o aviso da §6.2, "Mais consultas"/"Maior receita" como links com `aria-current`, o **nome
  exibido** com link para a ficha (`prefetch={false}`); na impressão e no CSV, o **nome de registro** (coluna "Paciente
  (nome de registro)").
- **Seção não permitida:** na página, `notFound()`; na rota, 403 — inalcançáveis para a nutricionista; a T6 troca pela
  página "Sem permissão" (303 no CSV).

### 5.11.3 Auditoria e origem do pedido (RN-493)

- A tela **não** grava nada no `audit_log`: agregado sem `auditRead`; o Ranking é lista nominal como a lista de pacientes
  (P05 D10), também sem `auditRead`.
- O CSV e a impressão gravam `exportar` (entidade `relatorios`, "Relatórios" em `ENTIDADE_ROTULO`; `entidade_id`
  `{secao}|{de}..{ate}|{local ou todos}`) **na transação da leitura**, pelo `naMesmaTransacao` = `exportacaoNaLeitura`:
  agregado, uma linha sem paciente; Ranking, uma por paciente da lista devolvida ("Exportou — Relatórios" no Histórico de
  acessos). No CSV, a montagem do arquivo também fica dentro da transação: se ela falhar, o registro volta junto.
- **Origem do pedido** (molde do `recusaDeOrigem` do Plano 20, RN-321): o `exportar` sai em nome da nutricionista, e o
  cookie (SameSite=Lax) vai junto numa navegação vinda de outro site. `navegacaoDaPropriaOrigem` (`url.ts`) só aceita
  `Sec-Fetch-Site` `same-origin` ou `none` e, sem o cabeçalho, `Origin` (ou `Referer`) da origem do `APP_URL`; fora
  disso a rota e a impressão voltam para a seção (303/redirect) sem ler nem gravar.
- **Navegação, nunca JSON (RN-494):** sem sessão → `/entrar?volta=<seção>`; DPA pendente → `/painel/dpa`; período
  inválido → a seção com `?erro=periodo`; seção desconhecida → `/painel/relatorios`; papel errado (paciente, admin) → o
  403 JSON de sempre (`acesso-negado.test.ts`).
- **Log (RN-497, RNF-482):** a falha do CSV loga só `{ codigo: 'relatorios_csv_falhou', secao, motivo }` (o nome do erro)
  e responde 500 sem corpo; nenhum número, nome, valor, categoria ou local.
- **Cache:** `Cache-Control: no-store` para `/painel/relatorios/imprimir` e `/api/painel/relatorios/csv` em
  `next.config.ts` (a rota também manda o cabeçalho).

### 5.11.4 Testes

`src/modules/relatorios/*.test.ts` (núcleo, seções no SQL com cenário fixo, CS-482: mês atual = Início e Resumo do
Financeiro), `src/app/painel/relatorios/page.test.ts` (abas, filtros, erro do período, estados, Ranking, nenhuma linha no
`audit_log` com controle positivo), `src/app/painel/relatorios/imprimir/page.test.ts` (o `exportar` do render, título,
origem), `src/app/api/painel/relatorios/csv/route.test.ts` (cabeçalhos, BOM, exportações, redirects, origem, log da
falha), `e2e/relatorios.spec.ts` (IPs `10.9.36.1`–`.9`) e o laço do `e2e/acessibilidade-painel.spec.ts` (as sete rotas em
`ROTAS_DO_PAINEL`, a 1280 e a 360 px, claro e escuro).

---

## 5.15 Site profissional e opiniões dos pacientes (Plano 28, PR 2)

Spec: `docs/superpowers/specs/2026-11-17-nutridebby-28-site-opinioes-painel-design.md`. Migrations `0143_site_opinioes` (tabelas) e `0144_rls_site_opinioes` (RLS, funções, gatilhos).

**Tabelas.**
- `site_profissional` (um por consultório, criada no primeiro "Salvar" ou na primeira foto): `publicado_em` (nulo = não publicado), `indexavel`, chamada (até 80 caracteres), apresentação (até 1.500), áreas e formações (até 8 itens), seis links (`https://` e até 200), estilo (`claro`, `verde`, `areia`), foto, as chaves de contato (`mostrar_email`, `mostrar_telefone`, `mostrar_whatsapp`, padrão desligadas; o dado vem do Perfil, o site não guarda contato), `mostrar_locais` e as chaves "Pedir a opinião dos pacientes no app" (`opinioes_ativas`) e "Mostrar opiniões no site" (`opinioes_no_site`, só com `opinioes_aviso_lido_em`). O paciente não lê esta tabela (`staff_only`); o `publico` lê só a linha publicada. Detalhe no banco: [§2.13](02-banco-de-dados.md#213-site-profissional-e-opiniões-no-banco-plano-28-pr-2).
- `opinioes`, com `UNIQUE(tenant_id, patient_id)` (uma por paciente). Colunas principais: nota (1 a 5), comentário (até 600 caracteres), `autorizou_publicar_em` e `autorizacao_versao` (sempre os dois ou nenhum), `mostrar_como` (`iniciais` ou `anonimo`), `nome_no_site`, `situacao` (`nova`, `publicada`, `nao_publicada`), moderação, resposta (até 600 caracteres, completa ou ausente) e `versao` (controle otimista).
- Os CHECKs do banco repetem as regras: `publicada` exige autorização; `nova` é a única situação sem `moderada_em`.
- `stored_files` ganha o tipo `site_foto` (CHECKs `stored_files_tipo_valido` e `stored_files_dono` regerados).

**RLS e funções (`0144`).**
- A RLS de `opinioes` segue o padrão do repositório (`app_enable_tenant_rls`). A recepção é recusada no gatilho (`RECUSA_DA_RECEPCAO_NO_GATILHO`).
- Funções, todas em `FUNCOES_COM_PAPEL` (`src/db/rls-guard.ts`; a guarda pede decisão a toda função que cita o papel). As três primeiras são `SECURITY DEFINER`; a quarta **não é**:
  - `app_opinioes_config()`: o paciente lê só `(ativas, no_site)` do próprio consultório.
  - `app_opinioes_publicadas(p_limite)`: o site público lê as opiniões só por aqui — `publicada` e autorizada, de titular com acesso ao portal (`ativo`, não anonimizado, com conta) e **18 anos ou mais**, com site publicado e "Mostrar opiniões no site" ligada, consultório ativo; `p_limite` cortado a 1..20 (o site pede 6).
  - `app_opinioes_resumo()`: média (uma casa) e total das opiniões dos **últimos 24 meses**, publicadas ou não, dos mesmos titulares; só com **5 notas ou mais** (abaixo disso `(null, null)`, RN-582).
  - `app_opiniao_apagar_a_pedido(...)`: **`SECURITY INVOKER`** (a nutricionista apaga, a pedido de titular sem acesso ao portal, por canal de lista fechada).
- Gatilhos: `opinioes_regras` (regras de negócio no banco), `opinioes_eventos` e `opinioes_sem_apagar` (apagar só pelos caminhos previstos); na tabela do site, `site_profissional_sem_apagar_com_foto`.

**Módulo `src/modules/site/opinioes.ts`.**
- Portal do paciente: `situacaoDoPortal`, `minhaOpiniao`, `enviarOpiniao`, `alterarOpiniao`, `retirarAutorizacao`, `apagarOpiniao`. Só sessão de paciente com conta; o convite do mural aparece com o pedido ligado, maior de idade, ao menos um atendimento (consulta realizada ou atendimento registrado) e sem opinião, dentro da janela de 14 dias do mural (`conviteDaOpiniao`; RN-578). Menor de idade ou sem data de nascimento nunca aparece no site (`maiorDeIdade`).
- Nutricionista: `listarOpinioes`, `estatisticasDasOpinioes`, `carregarTelaDasOpinioes`, `publicarOpiniao`, `naoPublicarOpiniao`, `responderOpiniao`, `apagarResposta`, `salvarConfigDasOpinioes`, `apagarOpiniaoAPedido`. Cada alteração usa `FOR UPDATE` e confere a `versao`; perdeu a corrida, a ação devolve `conflito`. A nutricionista não edita nem apaga a opinião, só publica, despublica e responde.
- Sem `auditRead`: ler opinião não entra no Histórico de acessos (RN-598). Erro de banco nunca leva texto de comentário a log ou mensagem (regra 3).
- `contarOpinioesNovasNaTransacao` alimenta o cartão "Opiniões novas" do Início; `opinioesParaPrevia` alimenta a prévia do site. Prévia e site público projetam do mesmo conjunto (teste em `publico.test.ts`).

**Telas e rotas.** Painel: `/painel/site` (editor, foto por `/api/painel/site/foto`, publicar e "Tirar do ar"), `/painel/site/previa` (a prévia, sempre `noindex`) e `/painel/site/opinioes` (lista, filtros por situação, estatísticas, responder). Portal: `/p/opiniao` (e a visão mínima `/p/termo/opiniao` com o termo do app pendente). Site público: seção "Opiniões de pacientes" na página do consultório (`/n/<slug>`), com aviso de que opiniões não são promessa de resultado.

**O site público (US-563, RN-565 a RN-573).** `/n/<slug>` mostra o site (`SiteProfissional`, `src/components/site/`) quando há linha publicada **e** CRN e nome profissional no Perfil; sem isso, a página de agendamento de sempre. `carregarSitePublico(slug)` faz uma transação no contexto `publico` (RNF-560) que lê a linha do site e, só com ele publicado, as opiniões (`opinioesPublicadas`, pelas duas funções de projeção) e os locais; o `cache()` do React guarda o resultado só durante a requisição, então "Tirar do ar" e a retirada de uma autorização valem na próxima. O objeto tem chaves fechadas (`SitePublico`): nada de `patient_id`, datas exatas ou quem moderou. Os três estilos (`estilos.ts`) trazem tokens claro e escuro; `corDoLinkNoSite` só usa a cor do consultório nos links quando ela passa no contraste contra o fundo do estilo (teste em `estilos.test.ts`). `metadadosDoSite`: título "{nome profissional} · Nutricionista", descrição = a chamada ou os primeiros 155 caracteres da apresentação, `noindex` com "Deixar o Google encontrar este site" desmarcado e sempre na prévia, sem Open Graph com imagem. Foto: JPG ou PNG (HEIC e WebP fora) até 10 MB → JPEG de até 800 px, sem EXIF, transparência sobre branco; `trocarFotoDoSite` cria a linha antes do primeiro "Salvar" se preciso e a trava (`for update`, SP-D65); ordem de travas **linha do site → tenant** (a inversa dava 40P01 entre "Publicar" e a troca da foto). Links externos validados por host no `siteSchema`; texto do usuário nunca vira HTML. Os textos do nutricionista (site e resposta) passam por `sinaisDeResultado` (número com unidade, "antes e depois", verbos de resultado, garantia, "cura", IMC/glicemia/colesterol com número; a gravação é recusada com a mensagem citando o trecho — Res. CFN 599 e 856); a opinião do paciente passa por `sinaisNaOpiniao` (a lista anterior mais termos de exame e diagnóstico): a opinião com sinal aparece marcada na lista e `publicarOpiniao` devolve `erro: 'sinal'` (não vai ao site; o paciente não é impedido de escrevê-la). A resposta da nutricionista passa por `sinaisDeResultado` (recusa com `erro: 'resultado'` e os trechos), por `nomeNaResposta` (recusa com `nome_anonimo` se a opinião é anônima e a resposta cita o titular; com iniciais, só avisa) e por `termosDeSaudeNaResposta` (só avisa). O nome na opinião vem de `nomeNaOpiniao` ("Ana S." ou "Paciente"). Nada de opinião, site ou busca entra na IA (RN-597).

**LGPD.**
- A exclusão atendida e a anonimização apagam a opinião; a rede de segurança roda em `anonimizarVencidos`.
- O `dados.json` da exportação ganhou a seção `opinioes`.
- Guarda da IA: `src/modules/ia/guardas-site.test.ts` impede que o conteúdo das opiniões chegue à IA.

**Testes.** `opinioes.test.ts`, `opinioes-corrida.test.ts` (duas conexões), `lgpd.test.ts`, `banco.test.ts`; E2E em `e2e/site-opinioes.spec.ts` (consultório `e2e-site`, IPs `10.9.28.111` a `.114`), `e2e/site-opinioes-portal.spec.ts` (consultório `e2e-site-portal`, `.118` e `.119`) e o axe do site em `e2e/acessibilidade.spec.ts` (`.110`; bloco `.110`–`.129` do Plano 28, SP-D54); lista completa em [§7.16](07-testes-qualidade-e-processo.md#716-testes-do-plano-28-site-opiniões-início-e-busca). Runbook: `docs/operacao/site-opinioes.md`.

**"Onde atendo" (Plano 28, T10a, RN-572, SP-D74).** A coluna `site_profissional.mostrar_locais` (padrão ligada) vira a chave "Mostrar onde atendo" do editor. `carregarSitePublico` lê os locais na mesma transação do contexto `publico`, só por `app_locais_para_agendamento()` (`locaisParaAgendamento`), e `locaisDoSite` (`src/modules/site/publico.ts`) filtra os que aceitam agendamento pelo paciente (`locaisVisiveis`), na ordem da projeção, com as chaves fechadas `{ nome, cidade, endereco }`: o presencial leva cidade e o endereço que a projeção liberou (só com `mostrar_endereco`); o online vira "{nome} · Online", sem cidade nem endereço. Nunca `link_sala` nem local arquivado. A prévia (sessão `nutri`, para a qual a projeção não responde) monta os mesmos campos dos `locaisAtivos` e passa pela mesma `locaisDoSite`. Chave desligada ou site não publicado: `locais` vazio e a seção não aparece. Sem migration nem função nova. Testes: `publico.test.ts` ("Onde atendo") e `page.test.ts` do editor.

### 5.15.1 Busca da recepção (Plano 28, T10b)

O campo "Buscar" do cabeçalho (`BuscaCabecalho`, `src/app/painel/busca-cabecalho.tsx`) e a página `/painel/busca` atendem também a recepção. Ela recebe só os grupos "Pacientes" (nome, nome social ou e-mail; projeção sem e-mail nem telefone; link do cadastro) e "Telas" (as de `TELAS_DA_RECEPCAO`, o Financeiro só com a permissão); "Conteúdos" e "Modelos" vêm vazios e nem são lidos. O resumo por papel está em [§3.7](03-autenticacao-e-acesso.md#37-guardas-por-papel). O guia `recepcao-inicio` foi para a versão 2, com o passo "Buscar" (alvo `busca` do cabeçalho). Sem migration. E2E: `e2e/recepcao.spec.ts` ("Buscar na recepção").

### 5.15.2 Divergências do Plano 28 (site, opiniões, Início e busca) no código

| # | Fonte | O que diz | O que o código faz |
|---|---|---|---|
| 1 | Manual §5.15 como o PR 2 o deixou | `app_opiniao_apagar_a_pedido` é `SECURITY DEFINER` | `SECURITY INVOKER` desde a T4c; corrigido neste capítulo e em [§2.13.4](02-banco-de-dados.md#2134-as-funções) |
| 2 | Plano 28, SP-D54 | Bloco de IP do E2E `10.9.28.100`–`.139`, com `.100`–`.104` para a busca | `e2e/busca.spec.ts` usa `10.9.28.60` (fora do bloco); os de site e opiniões seguem o bloco (`.110`–`.119`); `e2e/inicio.spec.ts` é do Plano 08 (`10.9.13.71` e `.72`) e não ganhou IP novo |
| 3 | Plano 28, SP-D61 e T11 | Lista `SEMEADA_PELO_DONO` em `test/isolamento.test.ts`, logo depois de `PAPEL_DA_FABRICA` | Não existe lista nova: `opinioes` entrou como `'dono'` dentro do próprio `PAPEL_DA_FABRICA` (o laço já tinha o valor `'dono'` do Plano 27) |
| 4 | Plano 28, T11 (Início "com todos os cartões ligados") | Todos os cartões com dado na pilha de carga | A semente alimenta documentos, tarefas, aniversariantes, opiniões novas, agenda e métricas; `solicitacoes`, `mensagens` e `pedidos-titular` voltam `null` (só a leitura é medida); registrado na seção "Plano 28" de `docs/operacao/carga.md` |

## Divergências encontradas

Spec × código (o código é a referência):

1. **Títulos no markdown das orientações.** O P07 D7 (e a nota da spec RNF-06 v1.10) fala em títulos `##`/`###`.
   O código aceita `#` a `######` e mapeia `#`/`##` para `h2` e o resto para `h3`
   (`src/modules/conteudo/markdown.tsx`, linha 85). Também aceita listas com `*` e `1)`. Extensão inofensiva, não
   documentada.
2. **Validade do JWT do webhook.** INT-01 descreve "`exp` (10 min, folga de 60 s)". O código aceita qualquer JWT com
   `exp − iat` de até 900 s (15 min), mais 60 s de folga (`VALIDADE_MAX_S`, `src/modules/notificacoes/whatsapp/jwt.ts`).
   A Evolution emite 10 min; o código é mais tolerante que o texto da spec.
3. **Tamanho do comentário da nutricionista.** A spec (§7, `diary_entries`) fixa `comentario_nutri` em 1–1000
   caracteres (CHECK por `char_length`). `comentarRegistro` (`src/modules/portal/diario-nutri.ts`) confere
   `comentario.length` (unidades UTF-16): um texto com emojis é recusado pelo app antes de 1000 caracteres reais. O
   texto do diário do paciente conta code points (`[...texto].length` em `diario.ts`), como o banco.
4. **Restrição de duração da consulta não descrita.** `appointments_periodo_valido` (migration `0050`) limita a consulta
   a 8 horas. O §7 da spec não cita esse CHECK (a aplicação limita a 240 min).

Plano × código:

5. **Repetição do webhook.** O P05 D4 (b) diz "o mesmo pedido de novo → 401". O código responde **200 sem efeito**
   (`receberWebhook`, `src/modules/notificacoes/whatsapp/webhook.ts`), como a spec INT-01 v1.8 e o comentário da rota
   (`src/app/api/webhooks/whatsapp/route.ts`). O plano ficou desatualizado.
6. **Token do link da consulta.** O P05 D20 descreve versão + tenant + consulta + validade + HMAC. O código também
   amarra o MAC ao SHA-256 do e-mail atual do paciente (`mac` em `src/modules/agenda/link-consulta.ts`; decisão do dono no
   fechamento do Plano 05). A spec de design não descreve o formato do token; só as histórias citam o link "caído com a
   correção do e-mail" (US-035).

Plano 16 (app do paciente no layout G; spec G v0.1, `docs/superpowers/specs/2026-10-08-nutridebby-app-paciente-g-design.md`)
× código — os "Desvios conscientes" do plano (`docs/superpowers/plans/2026-10-08-nutridebby-16-app-paciente.md`). A spec
G foi acertada nos Desvios 5, 13, 14 e 16 e no CHECK de `diary_entries_tem_conteudo` (§9); os outros ficam registrados aqui:

7. **Resposta com conteúdo depois de outra resposta** (RN-197 diz "devolve esse registro"): só o "Comi assim" sem texto
   nem foto é idempotente; com texto ou foto, o registro entra como registro comum (Desvio 1, D3; §5.5.12).
8. **Tokens do portal** reaproveitam `TOKENS` em vez de redefinir `--nd-p-fundo`… com os mesmos valores claros; os escuros
   ficam os atuais; acrescentado `p-marco-texto` (Desvio 2, D8; §5.7.6).
9. **Horários das refeições sem a sigla do fuso**: "Próxima refeição às 12:30" é a hora do plano, não um instante; a sigla
   (RN-06) vale para a hora dos itens, a consulta e a mini-jornada (Desvio 3).
10. **Mini-jornada fora do mural**: a RN-200 põe o `auditRead` do mural em três entidades; a mini-jornada audita
    `antropometria` na própria transação, e nem lê o peso quando ele está oculto (Desvio 4, D2).
11. **"Foto da refeição" não abre a câmera sozinha**: o navegador exige o gesto; a barra leva ao campo com
    `capture="environment"` (Desvio 6).
12. **"Desde março" ganha o ano** quando a primeira consulta é de outro ano (Desvio 7).
13. **Resumo da refeição com os nomes do plano** (nomes da TACO com vírgulas), só a primeira letra minúscula (Desvio 8,
    risco R6; a Debby confere, G-D10).
14. **Cartões dispensados apagados no "Sair" e no `/entrar`** (a RN-201 cita também a "troca de dono"; a chave já leva a
    conta) (Desvio 9).
15. **Textos novos fora da spec** (Desvio 10): todos em constantes (`MSG_MURAL`, `MSG_JORNADA`, `MSG_G`, `MSG_PESO_OCULTO`,
    `MSG_COMI_ASSIM`, `AVISO_PORTAL`, guia `portal-novidades`), em rascunho até a Debby revisar (G-D10), e na tabela
    "Textos de interface" do E5 da spec do MVP.
16. **Gráfico da Jornada sem o tracejado até a próxima consulta** (Desvio 11): o `GraficoLinha` não tem esse traço.
17. **"Orientações recebidas" saiu de `/p/evolucao`** (Desvio 12): mora na Jornada, que as lê e audita.
18. **Foco sem o anel branco de 2 px da RN-207** (Desvio 15): o portal usa o `:focus-visible` global e, sobre a faixa, o
    foco branco; o anel duplo ficou no backlog.
19. **Sugestão de receita dentro da refeição** (Desvio 16, como a spec G diz; o texto do plano dizia "no `summary`"): 2
    toques para a próxima refeição (aberta) e pelo "Ver a refeição" do mural, 3 para as outras (G-D14 = a).

Plano 17 (lembretes de rotina; spec `docs/superpowers/specs/2026-11-13-nutridebby-lembretes-de-rotina-design.md`, plano
`docs/superpowers/plans/2026-11-13-nutridebby-17-lembretes-rotina.md`) × código, conferido em 17/11/2026 no branch
`plano-17-lembretes-rotina` (§5.3.9):

20. **Nome da refeição no push.** A spec (§5.1, §7) põe "{nome da refeição}" no push. O código usa só o rótulo da lista
    fechada do diário (`refeicaoDoDiario`) e, fora dela, o texto genérico; na hora (antecedência 0) o texto é "Hora de:
    {rótulo}" (NORMAS-DECISAO-1 da revisão do plano; `payloadDoSlot`, `src/modules/lembretes/envio.ts:42`). Spec emendada (§9,
    17/11/2026).
21. **Prioridade da fusão.** A spec (§5.2) lista "refeição > suplemento > livre > água" na fusão do mesmo minuto; o código
    (e o plano) põe o pedido do diário entre o livre e a água (`PRIORIDADE`, `src/modules/lembretes/constantes.ts:32`).
22. **Apagamento.** A spec (§5.5) diz que as duas tabelas "saem na anonimização". O código também as apaga na exclusão
    atendida, e a equipe apaga de fato (NORMAS-03: ajuste do app, não prontuário; `src/modules/pacientes/lgpd.ts:222-231`),
    salvo o lembrete que o paciente desligou (`0120`).
23. **"A nutricionista não religa" no banco.** A spec (§5.3) e o plano (Tarefa 1) previam a regra no módulo e no gatilho de
    colunas; a revisão da Tarefa 1 acrescentou a migration `0120` (`lembretes_rotina_sem_apagar`: a equipe não apaga o
    lembrete desligado pelo paciente), que o plano não lista em "Estrutura de arquivos".
24. **Seção "Lembretes" de Eu.** O plano (Tarefa 6) mostra a seção "só quando `temLembretes`". O código usa
    `temLembretesNaTela` (lembrete ligado pela equipe, mesmo que o paciente tenha desligado todos ou pausado), para não
    sumir o único caminho de religar (revisão T6-01, `src/modules/lembretes/paciente.ts:147`). O cartão de Hoje continua com
    `temLembretes`.
25. **Cor do interruptor.** O plano (Tarefa 6) cita `bg-destaque`; o código usa `bg-marca`/`border-marca` no ligado e
    `campo` no desligado, nos dois interruptores (painel e portal), pelo contraste ≥ 3:1 no modo escuro (revisões das
    Tarefas 5 e 6).
26. **Aviso do corte.** A spec (§5.2) tem só "Acima do limite de 24 por dia: alguns lembretes de água não serão enviados.";
    o código mostra essa frase quando só a água foi cortada e "Acima do limite de 24 por dia: alguns lembretes não serão
    enviados." quando outro tipo também foi (`secao.tsx`).
27. **Exportação.** A spec (§5.5) fala em "configuração" no `dados.json`; o código usa a chave nova `lembretesDeRotina` (a
    `lembretes` já era das mensagens das consultas, Plano 05) e põe `lembretesPausadosEm` dentro de `paciente`.

---

## 5.11 Tarefas e Notas no painel (Plano 29, PR 1)

Conferido no branch `plano-29-c` em `b9d8caf` (T2 a T5b e os Minors da revisão da T5b; 24/11/2026), contra a spec
`docs/superpowers/specs/2026-11-17-nutridebby-29-google-tarefas-formularios-design.md` (v0.3: US-600 a US-602, RN-600 a
RN-612, §4.1, §6.2, §7) e o plano `docs/superpowers/plans/2026-11-17-nutridebby-29-google-tarefas-formularios.md` (Tasks 2 a
5). O banco (tabelas, gatilhos, RLS, auditoria) está em [§2.12](02-banco-de-dados.md#212-tarefas-notas-formulários-e-google-agenda-no-banco-plano-29-pr-1);
os testes em [§7.14](07-testes-qualidade-e-processo.md#714-testes-do-plano-29-pr-1). Formulários para imprimir (PR 2) estão no
[§5.16](#516-formulários-para-imprimir-plano-29-pr-2); Google Agenda (PR 3) ainda não tem código.

A tarefa é do **consultório**: qualquer nutricionista dele vê e muda todas (RN-601). Pode ficar ligada a um paciente ou não.
A nota é só do consultório, nunca de paciente (sem coluna). O paciente não vê nenhuma das duas (RN-611).

### 5.11.1 Módulo `src/modules/tarefas/`

| Arquivo | O que faz |
|---|---|
| `constantes.ts` | Puro (os componentes cliente importam): limites (`TITULO_MAX` 200, `DETALHES_MAX` 2000, `NOTA_TITULO_MAX` 120, `NOTA_TEXTO_MAX` 10000, `POR_PAGINA` 50, `NOTAS_FIXADAS_MAX` 10, `NOTA_PREVIA_MAX` 500), `FILTROS_DE_TAREFAS` e os textos `MSG_TAREFAS` e `MSG_NOTAS` (`src/modules/tarefas/constantes.ts:5-12`, `:18`, `:96`) |
| `tarefas.ts` | Tarefas: escritas, listas, contador, Início, tela, seletor de paciente e seção da ficha |
| `notas.ts` | Notas: lista, tela, escritas e "Fixar no topo" |
| `titular.ts` | Só `tarefasParaExportacao` (a seção `tarefas` do `dados.json`; contexto `worker`) |

**Regras comuns.** Toda função com `ctx` confere `ctx.role === 'nutri'` **antes** de abrir a transação e lança
`Error('tarefas: só a sessão nutri')` ou `Error('notas: só a sessão nutri')` (RN-600; `exigirNutri`, `tarefas.ts:55` e
`notas.ts:41`): numa sessão de paciente o `staff_only` devolveria vazio em silêncio, e a recepção do Plano 26 não chega ao
banco por aqui. Toda consulta por `withTenant`. Título, detalhes e texto nunca vão para log nem para mensagem de erro (regra
3, RNF-606): os erros (`TarefaError`, `NotaError`) levam só os textos das constantes, por campo, todos de uma vez.

**Visibilidade (RN-604).** Um fragmento só, `tarefaVisivel` (`tarefas.ts:65-68`): sem paciente, ou de paciente do próprio
consultório com `status <> 'bloqueado'` e `anonimizado_em is null`. Vale nas listas, no contador, no Início, na tela, na
seção da ficha **e nas escritas** (TN-D72): `atualizarTarefa`, `concluirTarefa`, `reabrirTarefa` e `excluirTarefa` passam
por `travarTarefa` (`:177`), que trava o titular `FOR KEY SHARE` **antes** da tarefa `FOR UPDATE` (ordem paciente → tarefa,
[§2.12.3](02-banco-de-dados.md#2123-os-cinco-gatilhos-ordem-tn-d39)) e lança "Tarefa não encontrada." se a linha não
aparece. O gatilho é a segunda barreira.

**Validação (RN-601; Zod, `esquema`, `tarefas.ts:93`).** Título com os espaços normalizados (`\s+` → um espaço, aparado), 1 a
200 caracteres contados por caractere (como o `char_length`); detalhes com CRLF/CR → LF antes do limite e aparados (vazio →
nulo); prazo `AAAA-MM-DD` válido entre 01/01 de `ano − 5` e 31/12 de `ano + 5` do ano de `hojeNoFuso` (mensagem "Informe uma
data entre {ano − 5} e {ano + 5}."); paciente uuid. Erro do banco que escapar (`traduzir`, `:139`): 42501 do gatilho vira
"Escolha um paciente ativo." quando a escrita mexia no paciente, senão "Tarefa não encontrada."; 23514 vira a mensagem do
campo.

| Função | Linha | O que faz |
|---|---|---|
| `criarTarefa` | `tarefas.ts:211` | Valida, trava e confere o paciente (se houver) antes do INSERT; `criada_por` e a conclusão vêm do gatilho |
| `atualizarTarefa` | `:248` | Título, detalhes, prazo e paciente. Se o paciente muda e o antigo não é nulo, grava na mesma transação `recordAudit({ acao: 'alterar', entidade: 'tarefas', patientId: <antigo> })` (RN-604: o `audit_row_change` só leva o `patient_id` novo) |
| `concluirTarefa`, `reabrirTarefa` | `:275`, `:285` | Sem UPDATE quando já está no estado pedido (concluir duas vezes não muda a data nem gera `alterar`); data e autoria pelo gatilho (RN-602) |
| `excluirTarefa` | `:295` | DELETE, sem lixeira (RN-603); o `excluir` (com o paciente, quando há) vem do gatilho de auditoria |
| `listarTarefas` | `:354` | Filtros (RN-605): "Abertas" (padrão; prazo ascendente com as sem prazo no fim), "Para hoje" (prazo = hoje), "Atrasadas" (prazo < hoje), "Concluídas" (`concluida_em` descendente); 50 por página, página fora da faixa vai para a mais próxima; `?paciente=` só de paciente visível do consultório (senão ignorado: lista sem filtro e `paciente: null`) |
| `contarTarefasDoDia` | `:391` | Abertas com prazo ≤ hoje e visíveis (`doDia`, `:388`): o número do menu (RN-606) |
| `tarefasDoInicio`, `tarefasDoInicioNaTransacao` | `:441`, `:409` | Contrato do cartão do painel inicial do Plano 28 (RN-609, TN-D75): contagens de atrasadas e de hoje e até 5 abertas. **Sem chamador na conferência** (o Plano 28 não estava na `main`) |
| `abrirTarefa` | `:452` | A tela de uma tarefa. Com paciente, `auditRead(tx, { entidade: 'tarefas', entidadeId, patientId })` na mesma transação (RN-607, TN-D42: "Detalhes" é texto livre). Invisível, de outro tenant, inexistente ou id inválido → `null` |
| `pacientesParaTarefa` | `:480` | O seletor "Paciente (opcional)": **todos** os ativos e arquivados, sem teto (a lista de pacientes tem o `LIMITE_LISTA`), sem bloqueados nem anonimizados, sem `auditRead` (só id e nome) |
| `tarefasDoPaciente` | `:505` | A seção da ficha (RN-608): total de abertas visíveis e até 3, sem o título (§5.11.5) |

Hoje = `hojeNoFuso(tenants.fuso)` (`src/modules/pacientes/datas.ts`); o `fuso.ts` da agenda não muda (C-610). O nome do
paciente nas listas, no filtro e no seletor é o **nome de registro** (`patients.nome`, como a agenda; a D7 do Plano 18 limita o
nome social ao cabeçalho da ficha, à lista de pacientes e à busca). Listas, contador, Início e seção da ficha não chamam
`auditRead` (RN-607: registro da rotina, como a agenda e a lista de pacientes).

**Notas (`notas.ts`, RN-610, TN-D20, TN-D58).** `listarNotas` (`:118`): fixadas primeiro, depois `updated_at` descendente
(e o id), sem teto nem paginação, com a prévia `left(texto, 500)` (a tela corta em 3 linhas). `abrirNota` (`:134`): o texto
inteiro; sem auditoria (sem paciente). `criarNota`/`atualizarNota` (`:149`, `:163`): título com os espaços normalizados (1 a
120) e texto com CRLF → LF e aparado (1 a 10000). `fixarNota(ctx, id, fixar)` (`:180`): ao fixar, trava
`pg_advisory_xact_lock(hashtext('notas-fixadas'), hashtext(tenantId))` **antes** de contar (duas fixações ao mesmo tempo com
9 fixadas terminam com 10 e uma recusa) e recusa a 11ª com `NotaError({ fixar })`; pedir o estado em que a nota já está não
muda nada; **fixar não muda `updated_at`** ("Atualizada em" e a ordem ficam sendo a última edição do título ou do texto), mas
o gatilho troca `atualizada_por`. `excluirNota` (`:197`): sem lixeira.

### 5.11.2 Telas e rotas

| Rota | Título (h1) | O que tem | Arquivo |
|---|---|---|---|
| `/painel/tarefas` | "Tarefas" | Abas "Tarefas · Notas"; "Nova tarefa" (com o `?paciente=` do filtro, quando há); filtros em pílulas-link com `aria-current` (`nav` "Filtros de tarefas"); em "Abertas", a linha "As atrasadas e as de hoje aparecem primeiro."; "Paciente: {nome} · Limpar" com o filtro; região da mensagem; a lista (`<ul>`: título-link, selo em texto, "Prazo: dd/mm/aaaa" ou "Sem prazo", o nome do paciente como link para a ficha, "Concluir"/"Reabrir" com o nome acessível "{ação}: {título}"); paginação "Anterior"/"Próxima"/"Página n de total" (`nav` "Páginas de tarefas") | `src/app/painel/tarefas/page.tsx` |
| `/painel/tarefas/nova` | "Nova tarefa" | O formulário; `?paciente=` vem escolhido só se estiver no seletor (ativo ou arquivado do consultório) | `nova/page.tsx` |
| `/painel/tarefas/[id]` | "Tarefa" | Selo e "Criada em dd/mm/aaaa"; o formulário; "Concluir"/"Reabrir"; "Excluir tarefa" no `DialogoConfirmar` com `perigo` ("Excluir esta tarefa? Não dá para desfazer."). Invisível: "Tarefa não encontrada." e "Voltar para Tarefas" na própria página (sem `notFound()`) | `[id]/page.tsx` |
| `/painel/tarefas/notas` | "Notas" | Abas; "Nova nota"; o aviso fixo numa caixa neutra (`AvisoDasNotas`, TN-D57: não é o `Aviso`, que só tem erro, aviso e ok); região da mensagem; cartões em grade (título-link, selo "Fixada", prévia `line-clamp-3`, "Atualizada em dd/mm/aaaa às HH:mm" no fuso, "Fixar no topo"/"Desafixar" num formulário POST por cartão) | `notas/page.tsx` |
| `/painel/tarefas/notas/nova`, `/painel/tarefas/notas/[id]` | "Nova nota", "Nota" | O aviso no topo do formulário, "Título" e "Texto" com as ajudas dos limites, "Salvar nota"; na nota, "Atualizada em …" e "Excluir nota" (diálogo). **Sem "Fixar"** fora do cartão (TN-D58: fixar não descarta uma edição). Inexistente: "Nota não encontrada." e "Voltar para Notas" | `notas/nova/page.tsx`, `notas/[id]/page.tsx` |

`src/app/painel/tarefas/layout.tsx` só dá o contêiner (`max-w-[1360px]`); não é barreira: cada página chama `requireNutri`.
As abas (`AbasDeTarefas`, `abas.tsx`; `nav` "Seções de Tarefas") aparecem só nas duas listas.

**Formulários.** `TarefaForm` e `NotaForm` com `noValidate` (as mensagens são as do módulo, junto do campo, com
`aria-describedby`), `maxLength` com o limite e a ajuda que o diz (RN-601: o corte não fica sem aviso), foco no primeiro erro
e campos não controlados com `defaultValue` remontados por `key={state.envio}` (SUS-108). O título da tarefa tem duas ajudas
ligadas por `aria-describedby`: "Evite dados de saúde no título: ele aparece nas listas e no menu. Até 200 caracteres." e "Se a
tarefa é sobre um paciente, escolha o paciente em vez de escrever o nome." (texto novo da T5b, fora da §6.2). A opção vazia do
seletor de paciente é "Nenhum".

**Server Actions** (`src/app/painel/tarefas/actions.ts`, `notas/actions.ts`). Todas com `requireNutri`. As de tarefa chamam
`revalidatePath('/painel', 'layout')` (o contador do menu mora no layout do painel, RN-606); as de nota, só
`revalidatePath('/painel/tarefas', 'layout')` (as notas não mexem no contador). Erro inesperado: "Não foi possível salvar a
tarefa. Tente de novo." (ou o da nota) e um log só com `{ tenantId, acao, codigo }` (SQLSTATE). Destinos:

- "Salvar tarefa" (nova ou edição) → a lista com `?ok=criada|salva`; "Concluir"/"Reabrir" → de volta para onde estavam, pelo
  `volta` do formulário, conferido por `destinoDaAcao` (`url.ts:57`: só a lista, com filtro, página e paciente validados, ou
  `/painel/tarefas/{uuid}`; qualquer outra coisa vira a lista); recusa ("Tarefa não encontrada.") → o texto junto do botão
  (`role="alert"`, ligado por `aria-describedby`). "Excluir tarefa" → `?ok=excluida`.
- Notas: `?ok=criada|salva|excluida|fixada|desafixada`; com 10 fixadas, `?erro=fixadas&nota={id}` e o texto "Desafixe outra
  nota antes (máximo de 10)." aparece **junto do cartão**, ligado ao botão por `aria-describedby`, com o foco; erro
  inesperado ao fixar, `?erro=falha` ("Não foi possível fixar a nota. Tente de novo."); nota que sumiu, a lista sem mensagem.
  O "Fixar no topo" funciona sem JavaScript (formulário POST, `fixarNotaAction`).
- Toda URL de volta leva `&envio=<n>` (`proximoEnvio`): a mesma ação repetida muda a URL, e a mensagem recebe o foco de novo.
- "Excluir tarefa" e "Excluir nota" recebem o id direto (chamada do diálogo, como `excluirModeloSolicitacaoAction`): sem
  JavaScript não há exclusão.

**`MensagemComFoco`** (`src/components/mensagem-com-foco.tsx:20`, novo; RNF-605, TN-D51): a região `role="status"`
`tabIndex={-1}`, sempre montada no mesmo lugar, que recebe o foco ao montar com texto e a cada `marcador` novo (o `?envio=`).
O texto vem só das listas fechadas (`textoDoOk`, `textoDoOkDaNota`, `erroDaLista`): nada da URL vai para a tela como veio.

### 5.11.3 Menu e contador (RN-606, TN-D55)

- `ITEM_TAREFAS` (`src/app/painel/navegacao.ts:22`), fora de `ITENS_DO_MENU`, como `ITEM_EXAMES` e `ITEM_DUVIDAS`.
  `itensDoMenu(o, fixos = ITENS_DO_MENU)` (`:33`) põe os itens opcionais **por âncora de `href`**, nunca por índice (com
  "Tarefas" no índice 3, o `slice(0, 4)` antigo poria "Exames recebidos" antes de "Diários"): "Tarefas" logo depois de
  `/painel/agenda`, "Exames recebidos" logo depois de `/painel/diarios`, "Dúvidas dos pacientes" logo antes de
  `/painel/conteudos`; sem a âncora, no fim. O segundo parâmetro existe para o teste com outra lista fixa (sem "Financeiro",
  com "Relatórios" do Plano 26 no meio). `itemAtual` (`:53`) marca "Tarefas" também em `/painel/tarefas/notas/**`.
- O menu básico passa a 8 itens (Início, Pacientes, Agenda, Tarefas, Diários, Conteúdos, Financeiro, Configurações) e chega a
  **10** com "Exames recebidos" e "Dúvidas dos pacientes" (o R-310 do Plano 20 falava em até 9). `classeDoItem` (`:64`) passou
  de `px-4` a `px-3`: com 8 itens o menu volta a caber numa linha a 1280 px. A orquestradora decidiu em 24/11/2026 seguir assim
  e deixar a reorganização do menu (ex.: "Mais") para depois dos Planos 25 a 28, com o `revisor-interface` e a Debby.
- O contador: `src/app/painel/layout.tsx:37-45` chama `contarTarefasDoDia` no mesmo `Promise.all` de `contadorDeDuvidas`,
  **só** com o DPA aceito (`completo`) e na sessão `nutri` (na recepção do Plano 26 a função recusaria e quebraria o layout);
  passa `tarefas = { mostrar: true, pendentes }` a `CabecalhoPainel` → `MenuPainel` (prop `tarefas`, tipo `ItemComContador`),
  que mostra "Tarefas (n)" por `rotuloDoItem` e só "Tarefas" com zero. A consulta é um `count` numa transação própria, pelo
  índice parcial `tarefas_abertas_idx`, em **toda** página do painel (R-610; medida de carga em `docs/operacao/carga.md`,
  seção "Plano 29", a medir).
- **Contador fresco, com um limite aceito.** O layout não refaz na navegação pelo cliente; por isso toda Server Action que
  muda tarefa chama `revalidatePath('/painel', 'layout')`. A virada da meia-noite no fuso do consultório **sem** nenhuma ação
  deixa o número velho até a próxima navegação completa (recarregar ou entrar de novo): aceito na RN-606, que pede o registro
  aqui.

### 5.11.4 Fora da IA, do portal e do push (RN-611)

Guarda por grafo e por texto em `src/modules/tarefas/guardas.test.ts`: nenhum arquivo alcançável a partir de
`src/modules/ia`, `src/modules/portal`, `src/app/p`, `src/modules/lembretes` e `src/modules/notificacoes` é do módulo de
tarefas, e nenhum arquivo dessas pastas importa o módulo ou o schema de tarefas nem cita as tabelas `tarefas` e `notas` em SQL
cru (o schema só chega pelo barril). A spec pedia só IA e portal; a revisão da T2 acrescentou as telas do portal e os jobs de
push, lembretes e notificações (o `worker` vê todas as tarefas do tenant: um import ali levaria o título ao push). É por essa
guarda que a rede da anonimização mora em `pacientes/lgpd.ts` ([§2.12.5](02-banco-de-dados.md#2125-lgpd-das-tarefas-no-banco-rn-612-tn-d41-tn-d64)).

### 5.11.5 Seção "Tarefas" da ficha e o Adicionar (RN-608, TN-D43, TN-D74)

- `secaoTarefas` (`src/modules/ficha/secoes/tarefas.ts`), **uma linha no fim** de `SECOES_DA_FICHA`
  (`src/modules/ficha/secoes/index.ts`), depois das 8 do Plano 18: título "Tarefas", `aba: ''`, sempre
  disponível, `verTodos` = `/painel/tarefas?paciente={id}`, sem `leitura` e sem `noApp`. O `resumo` usa `tarefasDoPaciente`:
  total = abertas visíveis do paciente; até 3 itens na ordem de "Abertas", cada um com o rótulo genérico **"Tarefa"** (nunca o
  título: D14 do Plano 18), `data` = prazo ou, sem prazo, o dia da criação no fuso, `situacao` "Atrasada", "Para hoje" ou
  "Aberta" e `href` = `/painel/tarefas/{id}`. O arquivo da seção não chama `auditRead` nem `recordAudit` (teste de fonte).
  Titular bloqueado: "Tarefas (0)" e as tarefas continuam no banco.
- **Adicionar**: "Tarefa" no grupo `outros` ("Outros"), com o destino `{ hrefDoPaciente: (id) => '/painel/tarefas/nova?paciente='
  + id }`. O tipo `DestinoDoAdicionar` ganhou o ramo `hrefDoPaciente` (`src/modules/ficha/tipos.ts:31`) e `montarAdicionar` o
  resolve (`src/modules/ficha/adicionar.ts:49`), com o texto **idêntico** ao do branch `plano-20-ficha` (TN-D74: quem fizer o
  rebase depois fica com uma cópia só). Com isso o diálogo "Adicionar ao prontuário" passou a ter o grupo "Outros" (os testes
  do Plano 18 e o `e2e/ficha.spec.ts` foram ajustados).
- `src/modules/ficha/registro.test.ts`: `@/modules/tarefas/constantes` e `@/modules/tarefas/tarefas` no fim de
  `IMPORTS_PERMITIDOS`, e `NOMES_PERMITIDOS['@/modules/tarefas/tarefas'] = ['tarefasDoPaciente']` (a única função do módulo
  que a seção pode importar: ela não grava trilha).

### 5.11.6 LGPD e privacidade

- **Exportação do titular** (RN-612): `dados.json` ganha `tarefas` (a última chave), nos escopos titular **e** equipe, com
  `{ titulo, detalhes, prazo, criadaEm, concluidaEm }` (ISO 8601; nunca quem criou nem quem concluiu), da mais antiga à mais
  nova, também as guardadas do titular bloqueado (`tarefasParaExportacao`, `src/modules/tarefas/titular.ts:16`; chamada em
  `montarDados`, `src/modules/pacientes/exportacao-job.ts:583`, tipo em `:380`). O `prontuario.pdf` e os arquivos do ZIP não
  mudam. Titular sem tarefa → `tarefas: []`.
- **Pedido de exclusão, anonimização e rede**: no banco, [§2.12.5](02-banco-de-dados.md#2125-lgpd-das-tarefas-no-banco-rn-612-tn-d41-tn-d64).
  A tarefa ligada a paciente é tratada, **provisoriamente**, como prontuário (guardada no bloqueio, apagada na anonimização)
  até o E-09 (itens 24 a 26) e o CRN responderem (P-T6).
- **Textos provisórios** (comentário `// texto provisório (Plano 29, E-09 itens 24–26)` no código):
  - aba Privacidade do paciente, logo depois da frase do Financeiro e só antes do pedido atendido: "As tarefas ligadas ao
    paciente também ficam guardadas e escondidas pelo mesmo prazo." (`MSG_TAREFAS.lgpd.privacidadePainel`;
    `src/app/painel/pacientes/[id]/privacidade/page.tsx:133`);
  - e-mail do pedido de exclusão registrado (`MSG_FINANCEIRO.lgpd.emailPedidoExclusao`, `src/modules/financeiro/constantes.ts:336`):
    "Por obrigação legal, o prontuário clínico e as anotações administrativas do acompanhamento são guardados de forma
    bloqueada pelo prazo exigido, …";
  - e-mail da exclusão atendida (`renderEmail`, caso `exclusao_atendida`, `src/email/templates.tsx`): "Por obrigação legal
    (LGPD, art. 16, I), o prontuário clínico e as anotações administrativas do acompanhamento ficam guardados de forma
    bloqueada até {data}. Depois dessa data, seus dados de identificação são anonimizados." A frase perdeu o "só para
    consulta da nutricionista" da versão anterior (revisão da T5b): a tarefa de titular bloqueado fica escondida até da
    nutricionista (RN-604); `src/email/render.test.ts` confere que o trecho saiu.
  O "Pedir a exclusão?" do portal (`confirmarExclusaoPortal`) e o termo do paciente não mudaram.
- **Histórico de acessos**: as escritas em tarefa com paciente e a abertura da tela aparecem com a entidade "Tarefas"
  (`ENTIDADE_ROTULO.tarefas`); trocar o paciente de A para B (ou tirar) deixa o `alterar` também no Histórico de A.

### 5.11.7 Manual guiado

| Guia | Versão | O que mudou | Fonte |
|---|---|---|---|
| `tarefas` (novo) | 1 | `padrao: /^\/painel\/tarefas(\/.*)?$/` (as seis telas, inclusive as Notas), **antes** de `configuracoes` em `GUIAS`; passos com os alvos `tarefas-filtros`, `tarefas-nova`, `tarefas-lista` e `tarefas-notas` (este só no link "Notas" das abas); gaveta com o passo a passo e as perguntas comuns (dados de saúde fora do título, cópia ao titular, Histórico de acessos, pedido de exclusão, notas sem paciente) | `src/modules/ajuda/conteudo.ts:377` |
| `boas-vindas` | 5 | O passo do menu cita "Tarefas" ("Pacientes, Agenda, Tarefas, Diários, Conteúdos, Financeiro e Configurações ficam no topo. …"), sem passo novo (`e2e/manual.spec.ts` conta 6 cliques em "Próximo") | `:20` |
| `inicio-paciente` | 3 | O passo do Adicionar termina em "…atendimentos, prescrições e tarefas."; duas perguntas comuns novas sobre a seção Tarefas e o "Tarefa" do Adicionar (a segunda: "Na seção Tarefas ficam as três de prazo mais antigo (as atrasadas primeiro; as sem prazo, por último); a data é o prazo ou, sem prazo, o dia da criação."); o passo das seções, o resumo e o passo a passo trocaram "os três mais recentes" por "os três primeiros" (a seção Tarefas ordena pelo prazo, não pela data) | `:154` |

Nenhuma tela nova em `SEM_AJUDA`: o `padrao` do guia `tarefas` cobre as seis (teste "%s tem guia ou está em SEM_AJUDA" e o caso
"Plano 29 (T3)" de `src/modules/ajuda/conteudo.test.ts`, que também confere `guiaDaRota('/painel/tarefasx')` nulo).
`src/modules/tarefas` entrou em `TSX_FORA` (rótulos citados pelo guia que moram no módulo). Total: 22 guias em `GUIAS`.

### Divergências do Plano 29 (PR 1) nas telas

Continuação da lista de [Divergências encontradas](#divergências-encontradas). Spec e plano do Plano 29 × código, conferido em
`b9d8caf` (24/11/2026):

28. **Prop do contador.** A spec (§4.1) fala em prop nova `tarefas: number` e (RN-606) num `count` "na transação do layout".
    O código passa `tarefas: ItemComContador` (`{ mostrar: true, pendentes }`, o mesmo tipo de exames e dúvidas) e o `count`
    abre a própria transação (`contarTarefasDoDia`, no `Promise.all` com as dúvidas; `src/app/painel/layout.tsx:40-45`).
29. **Faixa do prazo.** A RN-601 diz "de hoje − 5 anos a hoje + 5 anos"; o código usa o ano civil, de 01/01 de `ano − 5` a
    31/12 de `ano + 5` (coerente com a mensagem, que só cita os anos). A T12 alinha o texto da RN-601.
30. **Textos fora da §6.2** (vão para a tabela "Textos de interface" na T12): "Se a tarefa é sobre um paciente, escolha o
    paciente em vez de escrever o nome." (`ajudaTituloPaciente`), "Nota não encontrada.", "Voltar para Notas", "Não foi
    possível fixar a nota. Tente de novo." (`erroFixar`, `?erro=falha`), "Nenhum" (opção vazia do seletor), "Filtros de
    tarefas" (`aria-label`), " o filtro do paciente" (só para leitor de tela, depois de "Limpar") e os itens novos dos guias.
31. **Textos provisórios do E-09, itens 24 a 26** (aba Privacidade e os dois e-mails de exclusão, §5.11.6): à espera da
    redação do advogado e do CRN; a frase antiga continua na tabela de textos do MVP e na spec do Plano 20.
32. **URLs das Notas.** A §4.1 lista `?ok=…&erro=fixadas`; o código também tem `&nota={id}` (o cartão do limite),
    `?erro=falha` e, nas duas listas, `&envio={n}` (o marcador do foco).
33. **Fixar e "Atualizada em".** A RN-610 ordena por `updated_at`; fixar não muda `updated_at` (decisão da T4: "Atualizada
    em" e a ordem ficam sendo a última edição), mas o gatilho troca `atualizada_por` mesmo assim.
34. **Guarda da RN-611 mais larga.** A spec pede `src/modules/ia/**` e `src/modules/portal/**`; o código também cobre
    `src/app/p`, `src/modules/lembretes` e `src/modules/notificacoes` (revisão da T2).
35. **Nome do paciente.** A spec não diz qual nome as listas de tarefas mostram; o código usa o nome de registro (decisão da
    T2, como a agenda). Para o nome social, trocar `colunasDaLista` e `pacienteDoFiltro` por uma projeção de
    `patient_cadastro.nome_social` (molde `financeiro/nome.ts`): decisão do dono.
36. **"Editar" sem botão.** `MSG_TAREFAS.acoes.editar` ("Editar", §6.2) existe mas nenhuma tela o usa: o título da tarefa é o
    link para a tela de edição.
37. **Sem JavaScript**: "Excluir tarefa" e "Excluir nota" só pelo diálogo; "Salvar tarefa" volta à lista sem o `?paciente=`
    de onde se veio (registrado pela revisão de interface da T5a).
38. **Pendências do rebase**: Plano 26 (as rotas fora de `ROTAS_DA_RECEPCAO`, `ITEM_TAREFAS` fora do menu da recepção, o
    teste "a recepção em `/painel/tarefas` cai em Sem permissão", US-613) e Plano 28 (Tarefas e Notas em `TELAS_DO_PAINEL`
    da busca; o chamador de `tarefasDoInicioNaTransacao`). Nenhum dos dois estava na `main` da conferência.
39. **Menu com até 10 itens** (R-310 do Plano 20: até 9). Seguido com `px-3` por decisão da orquestradora (24/11/2026); a
    reorganização fica para depois dos Planos 25 a 28.
Plano 23, PR 2 (Agenda 2): divergências 28 a 44 na [§5.11.8](#5118-divergências-do-plano-23-pr-2).

Plano 25, PR 2 (mensagens e recados; spec `docs/superpowers/specs/2026-11-17-nutridebby-25-chat-recados-design.md` v0.4,
plano `docs/superpowers/plans/2026-11-17-nutridebby-25-chat-recados.md`) × código, conferido em 23/11/2026 no branch
`plano-25-chat-recados` em `fdeefa0` (§5.14; divergências 68 a 76, renumeradas no rebase sobre a Agenda 2):

68. **Onde fica o aviso à nutricionista.** RN-458 e RN-472 da spec v0.4 ainda põem `aviso_email` e `aviso_nutri_em` em
    `chat_configuracoes`. O código os tem em `chat_avisos_nutri` (`staff_only`; CH-D70, que a §9.4 da própria spec já
    registra): `chat_configuracoes` só guarda `horario_ativo`. O texto das duas RNs fica para a T12.
69. **Seis ou sete tabelas.** O plano ("Architecture" e "Estrutura de arquivos") fala em seis tabelas; são sete, com
    `chat_avisos_nutri` (CH-D70). A "Estrutura de arquivos" também não lista `src/modules/mensagens/sessao.ts`,
    `src/components/mensagens/` (`situacao.ts`, `leitura.tsx`, `rede.ts`, `rolagem.ts`), `src/app/painel/contador-de-mensagens.tsx`,
    `src/app/painel/configuracoes/mensagens/formulario.ts` nem os componentes das telas (`lista.tsx`, `campo.tsx`,
    `liberar-dialogo.tsx`, `pausar-dialogo.tsx`, `link-do-perfil.tsx`, `situacao.tsx`, `conversa-portal.tsx`, `socorro.tsx`).
70. **Aba "Recados".** A §6.2 ("Menu e abas") lista a aba "Recados"; no PR 2 as abas são só "Conversas" e "Dúvidas da IA
    Nutri" (`abas.tsx`). A aba, as telas e o envio do recado entram na T10 (PR 3). **Resolvida no PR 3** (§5.14.15).
71. **Horário no app.** A RN-472 mostra o horário ao paciente sempre que `horario_ativo` está ligado. O código o mostra só
    com o envio aberto (`podeEnviar`: liberada, não pausada, titular ativo): na conversa pausada ou só de recados, "fica
    guardada e será lida…" enganaria (rodada da T7).
72. **Página sem conexão.** A RN-473 descreve o aviso "Sem conexão. Escreva quando voltar." no componente da conversa. O
    código também responde à **navegação** sem rede com uma página mínima do service worker (`paginaSemConexao`, 503):
    h1 "Mensagens", o aviso, o aviso de urgência com o 192 discável e "Voltar para Hoje" — texto que a §6.2 não lista.
73. **"Só recados" sem recado.** Sem a conversa liberada, `/p/mensagens` mostra "Por enquanto, sua nutricionista só envia
    recados por aqui. …" mesmo sem nenhum recado; a faixa não mostra o link nesse caso, então só se chega pela URL
    (o axe do portal, `e2e/acessibilidade.spec.ts`, passa por esse estado). **Resolvida no /code-review do PR 2**
    (`04afaeaf`, conferido no PR 3): sem a conversa liberada e sem recado, `/p/mensagens` redireciona para `/p/inicio`
    (`src/app/p/(portal)/mensagens/page.tsx:40`).
74. **Rótulo dos atos no Histórico.** A §6.2 ("`ENTIDADE_ROTULO` e Histórico") põe os rótulos de liberar, pausar e retomar
    em `acaoDoItem`; o código os tem em `rotuloDaAcao` (`src/modules/plataforma/audit.ts:137-140`), e as três entidades
    (`chat_liberacao`, `chat_pausa`, `chat_retomada`) têm o rótulo de entidade "Mensagens (conversa com o paciente)".
75. **Regra 9 do `CLAUDE.md` adiantada.** A frase do Plano 25 na regra 9 fala da conversão "só no worker (fila
    `chat-anexo`)" e de `app_chat_soltar_anexo` no `naMesmaTransacao`; a fila e o upload só entram no PR 3 (hoje só a
    anonimização usa a função, em `apagarConversaDoTitular`). Vale como regra para o PR 3. **Resolvida no PR 3**
    (§5.14.12: a fila `chat-anexo` e o `soltarOriginal` do job e da varredura).
76. **O e-mail de risco da IA Nutri ainda usa o nome antigo da fila.** A CH-D45 dá um nome só à fila ("Dúvidas da IA
    Nutri") no h1, na aba e no "Voltar para…"; o e-mail `risco_ia_nutri` (`src/email/templates.tsx`, `renderEmail`) segue
    com o corpo "Abra as dúvidas dos pacientes no NutriDeby." e o botão "Abrir as dúvidas dos pacientes" (o link leva à
    fila, `/painel/duvidas`). Fora da lista da CH-D45; decidir se entra na T9 ou na T12. **Resolvida na T9 (PR 3)**:
    "Abra as Dúvidas da IA Nutri, em Mensagens, no NutriDeby." e "Abrir as Dúvidas da IA Nutri" (§5.14.17).

Plano 25, PR 3 (anexos, "Responder na conversa" e recados) × spec v0.4 e plano, conferido em 24/11/2026 no branch
`plano-25-pr3` em `c6cd334e` e levado à `main` em 02/12/2026 (§5.14.12 a §5.14.17):

77. **Códigos do `?erro=` sem JS.** A §6.2 ("Conversa: `?erro=` do upload sem JS", v0.3) fecha a lista em `formato`,
    `tamanho`, `cota`, `limite`, `conversa`, `carimbo` e `falha`. O código também tem `vazio` e `longo`, no painel e no
    app (`ERROS_DO_UPLOAD_PAINEL`/`_PORTAL`), porque sem JS o "Enviar" do painel e o "Enviar foto" do app mandam o
    formulário inteiro à rota do arquivo (CH-D78, CH-D80; no painel, só com anexo desde o /code-review do PR 3, CR-3; a
    rota ainda aceita o só de texto). Vai para a spec na T12.
78. **Interface de `responderDuvidaPelaConversa`.** O plano (Task 9) tem `i: { texto }` e o retorno `{ id } | 'ja_tratada'
    | 'nao_liberada' | ErroDeEnvio`. O código exige `patientId` (o paciente da tela; revisor-rls M1), devolve também
    `'indisponivel'` (dúvida apagada, de quem desativou, de outro paciente ou consultório — texto próprio da §6.2) e
    `{ id, risco }`; `abrirDuvida` recebe a função `conversaLiberada` injetada pela tela (RN-469), e a faixa usa a função
    nova `duvidaParaResponder`, sem `auditRead`.
79. **A dúvida com sinal de risco não sai da fila (CH-D82).** O plano (Task 9, "Ordem") resolve a dúvida em toda resposta.
    Com o selo `risco`, o código grava e avisa a mensagem e não toca na dúvida (nem `aberta_pela_nutri_em`); a spec v0.4
    já foi emendada na rodada da T9 (US-447, RN-460, §6.2). Decisão da orquestradora, **a confirmar com o dono**; os textos
    da faixa e do `?ok=respondida_risco` são provisórios.
80. **Anexo na exportação.** A RN-467 dá `anexo?: { nome, tipo, arquivo }` e o plano (T8b) o nome no ZIP
    `mensagens/<data>-<id curto>.<ext>`. O código acrescenta `situacao` (`pronto`, `processando`, `falhou`, `removido`;
    `arquivo` nulo fora do ZIP) e usa o id **completo** da mensagem (revisor-rls da T8b, V6: os 8 primeiros podiam colidir
    e sobrescrever). Doc, T12.
81. **Varredura e job vivo (CH-D81).** A RN-474 diz "presa em `processando` há mais de 1 h → `falhou`". O código só leva a
    `falhou` sem job vivo da fila `chat-anexo` e conta o `created` velho como morto só com o worker de pé há mais de 1 h.
    Vai para a §14.1 na T12.
82. **Socorro na recusa sem JS (CH-D80 × CH-D77) — resolvida pela CH-D84** (/code-review do PR 3, CR-1). A rota da foto
    grava o cookie flash `nd-socorro` com o código de risco do texto recusado (nunca na URL); o proxy o repassa à página e
    o apaga na primeira leitura. O texto digitado continua se perdendo sem JS (CH-D80). Registrada na §14.1 da spec.
83. **Textos provisórios do PR 3.** "Sinal de risco: siga o protocolo. A resposta por mensagem não substitui o contato.",
    o `?ok=respondida_risco` (CH-D82), "Não foi possível confirmar o envio. Confira em Recados se o recado saiu antes de
    tentar de novo.", "nem orientação de alimentação" e "Recado do consultório · {nome} · Nutricionista · {CRN}" (CH-D83)
    estão no código e na spec v0.4 como provisórios, a confirmar com a Debby.
84. **Sem idempotência do recado no servidor.** O revisor-rls (R-M4) pediu dedupe pela `marca` do formulário; exigiria
    coluna nova em `recados` (migration), e o PR 3 é sem migration: fica a guarda de cliente (o segundo toque durante o
    envio é ignorado) e o item no backlog. Com a rede caída no "Enviar recado", a tela manda conferir em Recados.

---

## 5.11 Agenda 2: locais de atendimento, local fora do painel e visões (Plano 23, PR 2)

Spec `docs/superpowers/specs/2026-11-17-nutridebby-23-agenda-2-design.md` (decisões AG-Dn, regras RN-4xx, critérios
CS-4xx, achados I-n e P23-…); plano `docs/superpowers/plans/2026-11-17-nutridebby-23-agenda-2.md`, Tarefas 2 a 5
(P23-02 a P23-05). Conferido no branch `plano-23-agenda-2` em `02fb478` (23/11/2026), antes da revisão final; as citações
de linha revistas em `f0122aa` (24/11/2026), no fechamento do PR 3. O PR 2 não tem migration: usa o que o PR 1 (fundação,
P23-01, migrations `0130`/`0131` — `0126`/`0127` antes do §5 de `docs/operacao/sessoes-paralelas.md` —, mesclado no PR #59,
`16f944a`, em produção desde 23/11/2026) pôs no banco. As tabelas, gatilhos e funções do PR 1 estão na
[§2.12](02-banco-de-dados.md#212-agenda-2-plano-23-migrations-0130-e-0131); o PR 3 (pedidos, retorno e aniversariantes), na §5.12.

Base no banco que o PR 2 usa (do PR 1):

| Peça | Onde | O que importa para o código |
|---|---|---|
| `locais_atendimento` | `drizzle/0130_agenda_2.sql:17-39` | `tipo` `presencial`/`online`; nome de 2 a 60; endereço (até 300) só no presencial; `link_sala` (`https://`, até 500) só no online; `agendamento_online` só em local ativo e presencial ou com sala (CHECK `locais_atendimento_agendamento`); principal único e ativo (índice `locais_atendimento_principal_unique` e CHECK); nome único entre os ativos por `lower(nome)` (`locais_atendimento_nome_unique`). `staff_only` (AG-D4) |
| FK composta `(tenant_id, local_id, modalidade)` → `(tenant_id, id, tipo)` | `0130:59-61` | Em `appointments`, `availability_rules` e `public_booking_requests`: a modalidade é sempre o tipo do local; `NO ACTION` (local usado não se exclui) |
| `availability_rules_local_sem_ambas` | `0130:69` | Regra com local nunca é `ambas` |
| `app_locais_para_agendamento()` | `drizzle/0131_rls_agenda_2.sql:50` | Só `publico` e `paciente`: todos os locais ativos, sem a sala; `nome`/`cidade` só dos que aceitam agendamento, `endereco` só com `mostrar_endereco` e agendamento; ordem principal → `created_at` → `id` (AG-D62) |
| `app_local_da_consulta(id)` | `0131:87` | Só `paciente`: nome, tipo, cidade e endereço do local de uma consulta **dele**; nunca a sala |
| `app_pedidos_aguardando(de, ate)` | `0131:119` | Só `publico` e `paciente`: os intervalos dos pedidos da pessoa nova aguardando, sem dado pessoal (RN-409) |
| Gatilho `appointments_link_da_sala` | `0131:426-466` | `BEFORE INSERT OR UPDATE OF local_id`. Consulta de origem `paciente` num local online com sala: `link_online := link_sala` (o que o código mandou é ignorado). Nas sessões `paciente` e `publico`, local arquivado ou sem agendamento → 42501 com a mensagem fixa "o local não aceita agendamento pelo paciente" |

```mermaid
flowchart LR
  subgraph Painel["Sessão nutri"]
    L["locais.ts<br/>CRUD e garantirLocaisIniciais"]
    D["disponibilidade.ts<br/>regras por local"]
    C["consultas.ts<br/>comLocal FOR SHARE"]
    V["visoes.ts / impressao.ts"]
  end
  subgraph Fora["publico e paciente"]
    H["horariosLivres<br/>(publico)"]
    P["agendamento-paciente / -publico<br/>acoes-link / portal/agenda"]
  end
  T[("locais_atendimento<br/>staff_only + publico_negado")]
  F["app_locais_para_agendamento<br/>app_local_da_consulta"]
  L & D & C & V --> T
  H & P --> F --> T
  W["worker: carregarContexto<br/>e montarDados"] --> T
```

### 5.11.1 Locais de atendimento (US-400, RN-400 a RN-405)

Módulo `src/modules/agenda/locais.ts`. Toda função que recebe `ctx` confere `ctx.role === 'nutri'` **antes** de abrir a
transação (`exigirNutri`, `:41`, mensagem "locais de atendimento: só a sessão da nutricionista"; RN-400). Toda escrita
pega `pg_advisory_xact_lock(hashtext('agenda-locais'), hashtext(tenant))` (`travarLocais`, `:46`): serializa o principal
único, o nome único e a criação do primeiro local. Nenhum texto do local vai a mensagem de erro ou log: os erros levam
só as mensagens fixas de `MSG_LOCAIS` (`src/modules/agenda/constantes.ts:118`).

| Função | Regra |
|---|---|
| `garantirLocaisIniciais(tx, tenant)` (`:97`, AG-D45, RN-407, RN-410a) | Primeiro lê, sem trava, se o consultório não tem local ou tem regra sem local; sem trabalho, sai (roda a cada abertura do Início). Com trabalho, trava `agenda-locais`, confere de novo e: cria o "Consultório" (principal, presencial, `agendamento_online = true`, endereço do Perfil aparado a 300); depois, com a trava `agenda-regras`, aplica às regras sem local o backfill da `0131` (bloco P23-BACKFILL): `ambas` ganha a cópia online (se houver local presencial **e** online ativos) e vira presencial; presencial e online vão para o primeiro local ativo do tipo (principal, depois `created_at`, depois `id`). Idempotente |
| `listarLocais(ctx, { arquivados })` (`:134`) | Garante os locais iniciais e lista os ativos ou os arquivados com `emUso` (consulta, regra **ou** pedido no local, `EM_USO`, `:54`: o subselect cita `locais_atendimento.id` pelo nome; sem isso o Drizzle escreveria `"id"` solto e o `emUso` dava sempre falso, bug achado na T2). `avisoLinkDivergente`: `tenants.link_online_padrao` não nulo e diferente da sala do local online ativo chamado "Videoconferência" (P23-I1) |
| `salvarLocal(ctx, id, input)` (`:199`) | Valida (`validar`, `:171`) RN-401/RN-405: nome de 2 a 60 pontos de código; no presencial, endereço até 300 e cidade até 80, sala ignorada; no online, endereço e cidade ignorados, sala `https://` sem espaço até 500 (`URL.canParse`), "Aceita agendamento pelo paciente" exige sala. Na edição sem o campo `tipo`, vale o gravado; o tipo não muda com o local em uso. Nome repetido comparado no JS (`toLocaleLowerCase('pt-BR')`, não depende do `lc_ctype`), com o 23505 do índice como última defesa. O primeiro local de um consultório sem principal vira o principal. 23503 de corrida → "Este local já tem consultas ou horários: o tipo não muda." |
| `definirPrincipal` (`:237`) | Tira o antigo e põe o novo na mesma transação (RN-402); arquivado não vira principal |
| `arquivarLocal` (`:256`) | Recusa o principal ("Defina outro local como principal antes de arquivar este.") e desliga `agendamento_online` na mesma gravação (o CHECK exige) |
| `reativarLocal` (`:274`) | Devolve o local **sem** o agendamento pelo paciente; nome em uso por outro ativo → "Já existe um local com este nome." |
| `excluirLocal` (`:297`) | Só sem uso e nunca o principal; o uso que nasce numa corrida cai na FK (23503) e vira "Este local tem consultas ou horários. Arquive em vez de excluir." |
| `locaisDoPainel(ctx)` / `locaisDoSeletor(tx)` / `locaisAtivos(tx)` (`:326`, `:340`, `:386`) | Seletores do painel (Nova consulta, Alterar, Horários): ativos, principal primeiro, com a sala. Só a sessão `nutri` |
| `locaisParaAgendamento(tx)` (`:394`) | Sessões `publico` e `paciente`: só `app_locais_para_agendamento()`; outro papel recebe vazio |
| `locaisVisiveis(ls)` (`:406`) | O que a escolha do portal, da página pública e do link mostra: só os com agendamento e nome, com a lista fechada `id`, `nome`, `tipo`, `cidade`, `endereco` (`LocalVisivel`, `src/modules/agenda/horarios.ts:107`) |
| `localDaConsulta(tx, id)` (`:420`) e `localParaOPaciente(l, c, enderecoDoPerfil)` (`:414`) | O local da própria consulta pela projeção; a consulta antiga (sem local) presencial mostra o endereço do Perfil; nunca a sala |
| `linkSugerido(local)` (`:428`) | A sala fixa do local online, se houver |

**Tela `/painel/agenda/locais`** (`src/app/painel/agenda/locais/`): `page.tsx` com h1 "Locais de atendimento"
(`id="titulo-locais"`, `tabIndex={-1}`), as abas, "Novo local" e "Ver arquivados"/"Ver ativos"; lista em cartões em
todas as larguras (um DOM só); ações "Editar", "Definir como principal", "Arquivar", "Excluir" (com `ConfirmarBotao`,
"Excluir este local?") ou "Em uso: arquive", e "Reativar" nos arquivados, todas com `aria-label` com o nome do local.
"Arquivar" some do principal quando o consultório tem um local só (`page.tsx:59`). O aviso do link divergente aparece só
no cartão do local online chamado "Videoconferência". `local-form.tsx` (cliente, `useActionState`): os rádios "Tipo"
trocam os campos; local em uso mostra o tipo em texto; no online, o aviso de telenutrição (RN-404, sem o número da
resolução até o DOU, PM-A2) e, com sala, o da sala de espera; "Aceita agendamento pelo paciente" nasce desmarcado.
`actions.ts`: o erro do formulário volta sem redirecionar; o sucesso e as outras ações redirecionam com `?ok=`/`?erro=`
de uma lista fechada (`retornos.ts`, `Object.hasOwn`) e `&r=<8 hex>` (`randomUUID`), que faz o mesmo aviso ser anunciado
de novo; `foco.tsx` monta a região `role="status"` sempre e foca o h1 depois da ação (RNF-401).

**Outras telas.** `AbasDaAgenda` (`src/app/painel/agenda/abas.tsx:14-19`): links com `aria-current="page"` (não
`tablist`), só "Agenda · Pendências · Horários · Locais" no PR 2 (AG-D72: nenhum link para página que ainda não existe);
desde o PR 3, "Solicitações ({n})" e "Aniversariantes" depois de "Agenda" (§5.12.4, §5.12.8), em Agenda, Pendências, Horários e
Locais, nunca num `layout.tsx`. Configurações ganha o cartão "Locais de atendimento" no fim de `CARTOES`
(`src/app/painel/configuracoes/page.tsx:21`). No Perfil (`perfil-form.tsx:20-28`), o endereço vira "Endereço profissional
(documentos)", o campo do link padrão dá lugar ao link "O link da videoconferência agora fica em Locais de atendimento."
e, sem CRN, a dica do CRN diz "Informe o CRN: ele aparece na página de agendamento."; `linkOnlinePadrao` saiu do
`perfilSchema` (`src/modules/plataforma/marca.ts:38-39`) e a coluna `tenants.link_online_padrao` fica (AG-D7).

Quem chama `garantirLocaisIniciais`: `lerInicio` (`src/modules/agenda/inicio.ts:121`), `listarHorarios` e `criarRegra`
(`disponibilidade.ts`, por `garantirNoTenant`), `listarLocais`, `locaisDoPainel` (Nova consulta e Alterar) e
`agendaDoPeriodoNaTransacao` (Agenda e impressão). Sempre na sessão `nutri` (o admin não grava em tabela com `tenant_id`,
regra 1).

### 5.11.2 Local na consulta e nos horários (US-401, RN-407 a RN-410a)

**Regras de atendimento** (`src/modules/agenda/disponibilidade.ts`):

- `validarRegra(input, local)` (`:83`): sem local ativo → "Escolha o local." (`MSG_AGENDA.escolhaOLocal`); a modalidade é
  o tipo do local (o `modalidade` do formulário antigo é ignorado).
- `criarRegra` (`:117`) devolve os ids criados. Ordem: `exigirNutri`, `garantirNoTenant` (trava `agenda-locais`),
  **depois** a trava `agenda-regras` (`:123-126`; invertida, dá deadlock com `garantirLocaisIniciais`); o local escolhido
  `FOR SHARE` (`localAtivo`, `:103`: não é arquivado no meio). "Também atender por videoconferência nestes horários"
  (`tambemOnline`) numa regra presencial cria a regra-par no primeiro online ativo (o principal, se for online, senão o
  mais antigo; `:129`) na mesma transação; sem local online ativo, ou numa regra online, a marca é ignorada. Teto de
  `MAX_REGRAS = 60` linhas (cada metade do par conta; legado acima do teto continua; `:132`, AG-D9). A sobreposição é
  conferida **por local**, com as regras antigas no local da RN-410a (`:133-137`); se a regra-par chocar, nenhuma das
  duas entra.
- `listarHorarios(ctx)` (`:57`) devolve regras e locais; `juntarPares` saiu: as metades do par desdobrado são duas regras,
  cada uma no seu local, e `excluirRegra` (`:150`) apaga só a pedida.
- Tela `/painel/agenda/horarios`: um grupo (h3 "{nome} ({tipo})") por local ativo, "Nenhum horário neste local." no
  vazio, e o grupo "Sem local ativo" ("Estes horários não aparecem para os pacientes.") para a regra cujo local foi
  arquivado poder ser excluída; o formulário troca "Modalidade" por "Local" (principal marcado) e só mostra "Também
  atender…" com um local online ativo e um presencial escolhido; sucesso "Horário criado.".

**Geração dos horários** (`src/modules/agenda/horarios.ts`):

- `regraNoLocal(r, locais)` (`:39`, RN-410a): com `localId`, o próprio local se estiver entre os ativos (modalidade = tipo
  do local); sem local, o local ativo do tipo da modalidade — o principal, se for desse tipo, senão o primeiro da lista
  (ordem `created_at`); `ambas` sem local vale no presencial e no online assim escolhidos; sem local que sirva, nenhum.
- `gerarHorarios` (`:61`) atribui cada regra com **todos** os locais ativos e só depois, com `soAgendamentoOnline`, descarta
  os locais sem "Aceita agendamento pelo paciente" (AG-D62: uma regra atribuída ao principal sem agendamento não gera
  horário fora do painel, mesmo havendo outro presencial com agendamento). Cada `Horario` leva `localId`; a junção da
  AG-D47 vale só no mesmo local (chave `local|início|fim`, `:79`): o mesmo instante em dois locais são dois horários, na
  ordem dos locais (AG-D60). O parâmetro do link padrão do Perfil saiu.
- `horariosLivres` (`src/modules/agenda/consultas.ts:363`) continua no contexto `publico`: regras, locais por
  `locaisParaAgendamento`, bloqueios, consultas não canceladas (só `id`, `inicio`, `fim`) **e** os intervalos de
  `app_pedidos_aguardando` (`:375`); `soAgendamentoOnline: true`; `localId` opcional recorta um local. Devolve só
  `inicio`, `fim`, `modalidades` e `localId` (CS-401, teste das chaves). O recorte da janela de resposta dos pedidos
  (`JANELA_RESPOSTA_PEDIDO_H`) não está aqui: é do PR 3 (`janelaDoPaciente`, §5.12.2).

**Consultas da nutricionista** (`src/modules/agenda/consultas.ts`):

- `EntradaConsulta` (`:52`) exige `localId`; `modalidade`, se vier (formulário de antes do PR 2 em cache), tem de ser o
  tipo do local. `validarData` (`:97`) junta o erro do `localId` aos de data, hora e duração.
- `comLocal(tx, input, d)` (`:120`): lê o local ativo `FOR SHARE`. Sem local, ou com `modalidade` diferente do tipo →
  `ConsultaError({ localId: 'Escolha o local.' })` — a troca presencial ↔ online sem trocar o local nunca chega ao 23503 da
  FK composta. No online, o link é o informado ou `linkSugerido(local)`; sem nenhum, `MSG_AGENDA.linkObrigatorio`. No
  presencial, o link informado é ignorado.
- `agendarPelaNutri` (`:161`) e `moverConsulta` (`:213`) conferem `ctx.role === 'nutri'` antes da transação (`:69`, "agenda:
  só a sessão nutri") e gravam `localId`; o `moverConsulta` dá local à consulta antiga.
- `avisosDoHorario` (`:142`): "fora do horário" pelas regras do local da consulta.
- `Consulta.local` (`{ nome, tipo }`) só nas leituras da equipe: `listarAgenda*` e `buscarConsulta`/`listarConsultas` com
  `ctx.role === 'nutri'` (`comLocal` em `listarConsultasNaTransacao`, `:314`); na sessão de paciente vem nulo, sem join em
  `locais_atendimento` (RN-406).
- Telas: `consulta-form.tsx` troca o rádio de modalidade pelo select "Local" (opção vazia "Escolha o local"; na Nova
  consulta, o principal), "Link da chamada" só num local de videoconferência, com a sala no `placeholder` e a dica "Vazio
  = a sala fixa do local." (`:82`); o link gravado só volta ao campo com o mesmo local (`key` pelo local). AG-D82 (PR 4):
  na consulta de origem `paciente` num local online com sala, o campo fica só leitura com "Sala fixa do local", sem
  `name` (`:77-79`; §5.13.4). Nova consulta
  sem local ativo mostra o estado vazio "Cadastre um local de atendimento para marcar consultas e definir horários.". O
  detalhe da consulta mostra "… · {modalidade} · {nome do local}" e, sem local, "Consultório (endereço do perfil)"
  (`consultas/[id]/page.tsx:94`); consulta num local arquivado abre o "Alterar" sem local marcado, com "O local desta
  consulta foi arquivado." ligado ao select por `aria-describedby` (`:150`; o servidor responde "Escolha o local." e nada
  muda).

**Ordem das travas** na gravação: paciente (`carregarPacienteParaEscrita`) → local (`FOR SHARE`) → consulta → notificações.
Locais e regras: `agenda-locais` → `agenda-regras`. A corrida pelo mesmo horário em dois locais é decidida pelo `EXCLUDE`
por tenant (RN-408, CS-400): uma agenda por consultório.

### 5.11.3 Local fora do painel (US-402, US-403, RN-405, RN-406)

O paciente e o visitante nunca leem `locais_atendimento` pela tabela: a lista vem de `app_locais_para_agendamento` e o
local da própria consulta de `app_local_da_consulta` (AG-D4). A sala só chega a eles como `appointments.link_online` da
própria consulta online ativa (copiada pelo gatilho).

- `escolherHorario(tenant, inicio, localId, agora)` (`src/modules/agenda/agendamento-paciente.ts:77`): `localId` tem de ser
  uuid; procura o par início-local (`:83`), nunca o primeiro horário do instante; a modalidade é o tipo do local.
  Continua abrindo a própria conexão: chame antes da transação da gravação.
- `locaisDoAgendamento(tenant)` (`:93`): a projeção no contexto `publico`, recortada por `locaisVisiveis`. Não olha
  `agendamento_publico_ativo`: o portal oferece com a página pública desligada (AG-D40).
- `gravarConsultaDoPaciente` (`:122`) grava `local_id` e `link_online` nulo (`:140`); o gatilho copia a sala.
- `localRecusado(e)` (`:102`): verdadeiro só com SQLSTATE 42501 **e** a mensagem fixa do gatilho na cadeia de `cause` (uma
  recusa da RLS continua sendo erro). Traduz para "Esse horário não está mais disponível. Escolha outro." em
  `agendarComoPaciente` (`:203`), `remarcarComoPaciente` (`src/modules/agenda/cancelamento.ts:189`, portal e link) e, na
  página pública, em `concluir` (`src/modules/agenda/agendamento-publico.ts:395`: volta `horario_ocupado` com outros
  horários e `indisponivel: true`, sem paciente nem aceite órfão).
- Página pública (`agendamento-publico.ts`): `PaginaPublica` ativa (`:56`) troca `temOnline` por `cabecalho` (`:55`,
  `cabecalhoPublico`, `:129`: o nome profissional, senão o de exibição, e o CRN como gravado), `locais` (`LocalVisivel[]`) e
  `localInicial` (`?local=` só como valor inicial, I-13; `localInicial`, `horarios.ts:121`: o pedido se for um dos locais,
  senão o primeiro com horário na semana, senão o primeiro). O pedido grava `local_id` (`agendamento-publico.ts:245`); `confirmarCodigo` conclui
  com ele; o pedido gravado antes do PR 2 (sem local) cai em "outros horários". As rotas `src/app/api/n/[slug]/*` não
  mudaram (passam o corpo inteiro). A tela mostra "{nome} · Nutricionista · {CRN}" (ou sem o CRN) abaixo do h1
  (`src/app/n/[slug]/page.tsx:50`).
- Link da consulta (`src/modules/agenda/acoes-link.ts`): `EstadoLink` (`:23`) sem `temOnline`, com `local` (`{ nome,
  endereco }`, `:141`), `linkChamada` só na consulta online **ativa** (`:142`; antes saía também na cancelada), `localId` e
  `locais` só quando pode remarcar (`:145`); `remarcarPeloLink(token, { inicio, localId })` (`:177`).
- Portal (`src/modules/portal/agenda.ts`): `ConsultaDoPaciente` (`:15`) ganha `localId` e, só em "Sua consulta"
  (`consultaDoPaciente`, `:73`), `local` pela projeção; `horariosDaSemana` (`:85`) devolve também `locais`.
- `SeletorHorarios` (`src/components/seletor-horarios.tsx`): com mais de um local, `fieldset` "Onde você quer ser
  atendido?" (`:29-40`) com rádios `name="localId"` em `<label>` de bloco `min-h-11`, "Nome · Cidade" e o endereço só
  quando a projeção o traz; com um, `input hidden` (`:42`); os horários são filtrados no cliente pelo local. Saíram
  "Escolha a modalidade" e os rádios "Presencial"/"Online" do portal, da página pública e do link. A remarcação abre com
  o local da consulta e deixa trocar.
- `TenantAgenda` (`src/modules/agenda/consultas.ts:18`) não tem mais `linkOnlinePadrao` (e ganhou `agendaConfirmarPedidos` no PR 3).

**Guarda** `src/modules/agenda/publico-guarda.test.ts` (RN-406, CS-401, R-401): por AST, nas funções do contexto
`publico` de `src/modules/agenda/**` e no que elas chamam pelo nome (mesmo arquivo e imports de `./`, `../` e
`@/modules/…`), recusa `.select()` sem colunas de `appointments`, `.returning()` sem colunas numa escrita de
`appointments`, `locaisAtendimento` (também por alias ou namespace do schema), `linkOnline`/`linkSala` e SQL com
`link_online`, `link_sala` ou `locais_atendimento`. Controle positivo sintético para cada forma; os limites estão no
comentário do arquivo (`:6-29`). Detalhe na [§7.4.3](07-testes-qualidade-e-processo.md#743-guardas-de-código-leitura-do-fonte).

### 5.11.4 Mensagens e exportação (US-402, RN-407, RN-438)

- O worker lê o local junto com a consulta: `carregarContexto` (`src/modules/notificacoes/enviar.ts:324`, leitura em
  `:330`) põe em `ContextoEnvio.local` (`:29`, opcional) o `LocalDoEnvio` (`:23`: nome, tipo e endereço; nunca a sala).
- `dadosDaConsulta` (`src/modules/notificacoes/mensagens.ts:26`): consulta com local → endereço do **local** (pode ser
  nenhum, `:28`); consulta sem local → endereço do Perfil; online → o `link_online` da própria consulta, como antes.
- E-mail (`emailDaNotificacao`, `:49`) e WhatsApp (`textoWhatsapp`, `:115`) levam o endereço do local; o WhatsApp nunca
  leva o nome do local nem link (`:120`); o push (`pushDaNotificacao`, `:162`) continua só com o horário.
- Exportação do titular (`montarDados`, `src/modules/pacientes/exportacao-job.ts`): cada item de `consultas` ganha `local`
  com o **nome** do local (`:299`; nulo na consulta anterior ao Plano 23), lido numa consulta só pelos ids (`:633`), nos
  dois escopos; nunca o endereço nem a sala.

### 5.11.5 Visões, filtros e legenda (US-404, US-405, RN-411 a RN-417)

| Arquivo | Papel |
|---|---|
| `src/modules/agenda/calendario.ts` | Puro (datas `AAAA-MM-DD` já no fuso, aritmética em UTC; AG-D14). `lerVisao` (`:13`: `dia`, `semana`, `mes`, `lista`; outro valor, inclusive `string[]`, vira `semana`), `semanaDe` (`:24`), `gradeDoMes` (`:48`: semanas inteiras de segunda a domingo, 4 a 6), `periodoDaVisao(v, data, { comPaciente, hoje })` (`:62`: Dia, Semana de segunda a domingo, Mês só com os dias do mês, Lista de 30 dias ou, com paciente, 12 meses a partir da data; "Próximo" nunca passa de hoje + 5 anos), `faixaDaGrade` (`:85`, RN-412: horas cheias das regras dos dias mostrados, 8h–18h sem regra, ampliada por item fora da faixa, 0h–24h com "Mostrar 24 horas"), `diaDoAniversario` (`:106`: 29/02 → 28/02 em ano não bissexto) |
| `src/modules/agenda/status.ts` | Puro (AG-D57): `STATUS_OCUPA` (`:16`, `agendada`/`confirmada` e, desde o PR 3, `solicitada`), `ROTULO_STATUS` (`:19`), `ROTULO_TIPO_CONSULTA`, `SELO_PRESENCA_A_REGISTRAR`, `selosDaConsulta` (`:53`; antes em `periodo.ts`), `sqlEhRetorno(a, c)` (`status.ts:73`, RN-416 num lugar só: só o fragmento SQL, com as colunas de fora pelo nome da tabela). `src/app/painel/agenda/periodo.ts` só reexporta (nada de dois `lerVisao`) |
| `src/modules/agenda/visoes.ts` | `lerFiltros` (`:44`: `string \| string[]`, data por `dataDaAgendaOuHoje`, local e paciente só se forem uuid), `hrefDaAgenda` (`:62`, I-05: a única função que monta os links da agenda e da impressão, sempre na mesma ordem de parâmetros), `tiposDasConsultas` (`:94`, usada pela fila do PR 3), `agendaDoPeriodo` (`:211`) e `agendaDoPeriodoNaTransacao` (`:176`) |

`agendaDoPeriodoNaTransacao`, numa transação só (RNF-400): `garantirLocaisIniciais`; consultas do período com o local
(`listarConsultasNaTransacao` com `comLocal`, teto `LIMITE_DE_CONSULTAS = 5000`, `:33`), filtradas por local e paciente;
canceladas só na Lista (`naGrade`, `:170`, RN-413); bloqueios; regras (com filtro de local, as do local e as sem local);
"Primeira consulta" × "Retorno" numa consulta agregada por paciente da tela (`primeirosPorPaciente`, `:108`: `min(inicio)`
das realizadas e `min(data)` dos atendimentos; RN-416, teste de contagem de consultas sem N+1); "Presença a registrar"
(`:173`, a regra de `pendenciasDePresenca`, RN-417); "Aniversário" só fora da Lista e com a marca ligada
(`aniversariosDoPeriodo`, `:126`: `status = 'ativo'`, `anonimizado_em is null`, data de nascimento, `to_char(…, 'MM-DD')`,
29/02 no 28/02 de ano não bissexto; só id, nome e dia; respeita o filtro de paciente, não o de local); opções dos
filtros (`opcoesDosFiltros`, `:154`: locais ativos e o filtrado, mesmo arquivado; pacientes ativos não anonimizados e o
filtrado). No PR 2, `retornos` era sempre `[]` (`MARCADOR_RETORNO_LIGADO = false`, AG-D73) e "Pedido a responder" ficava fora da
legenda (`PEDIDOS_NA_AGENDA = false`, AG-D72); no PR 3 as duas constantes viraram `true` (`:27`, `:30`; §5.12.4 e §5.12.6). **Sem `auditRead`**, inclusive com o filtro de
paciente (RN-414, AG-D30; teste de que o `audit_log` não muda). Sessão de paciente → erro antes da transação (`:212`).

Telas (`src/app/painel/agenda/`): `page.tsx` com h1, "Nova consulta", `AbasDaAgenda`, a navegação "Dia · Semana · Mês ·
Lista · Anterior · Hoje · Próximo" (complemento só para leitor de tela, como "(próxima semana)", depois do texto visível),
o rótulo do período e "Imprimir ou salvar em PDF" (`prefetch={false}`); `filtros.tsx`, dois `<form method="get">` sem
JavaScript ("Filtros da agenda": "Local" com "Todos os locais", "Paciente" com "Todos", "Previsões de retorno" só com o
marcador ligado, "Aniversários" fora da Lista, "Mostrar 24 horas" só em Dia e Semana, "Filtrar", "Limpar filtros"; "Ir
para data" com `label` e "Ir para a data"; os outros parâmetros em `hidden`), registrado em `GET_PERMITIDOS`
(`src/app/formularios-post.test.ts:27`, AG-D52); `grade-semana.tsx` (Dia e Semana: `table` com `caption`, `th
scope="col"` nos dias e `scope="row"` nas horas, item na linha da hora em que começa com "08:40–09:30" ou, acima de 60
min, "09:00 (até 10:30)", bloqueio "Bloqueado: {motivo}", link nomeado pelo conteúdo visível; abaixo de 768 px, lista por
dia com `h2`); `grade-mes.tsx` (`caption` "{mês} de {ano}", "{n} consultas", até 3 nomes e "mais {n}", o dia abre a
visão Dia, "(hoje)" em texto; lista por dia no celular); `legenda.tsx` ("Legenda": Primeira consulta, Retorno, Presença
a registrar, Bloqueio, Aniversário; a cor e a borda só reforçam, RN-415); `item-consulta.tsx` com o local antes da
modalidade (também nas Pendências). Textos em `MSG_VISOES` (`src/modules/agenda/constantes.ts:153`).

**Tela nova (31/12/2026, `docs/superpowers/specs/2026-12-31-nutrideby-agenda-nova-design.md`)**, que vale sobre o parágrafo
acima onde diferem: uma barra com setas (o texto "Anterior"/"Próximo" só para o leitor de tela), "Hoje", o período, o resumo
("{n} consultas · {n} com presença a registrar · {n} pedidos a responder"; a cancelada e o pedido não contam como consulta) e o
seletor de visões; os dois formulários dentro de `<details data-guia="filtros-agenda">`, com os filtros ligados no texto do
`summary` e "Limpar filtros" só com filtro. Em `grade-semana.tsx`, a consulta continua na linha da hora em que começa e é
posicionada por minuto dentro dela, com a altura da duração (`REM_POR_HORA = 6`, mínimo de `MINUTOS_MINIMOS = 15`); o que se
encontra divide a largura (`posicoes.ts`, puro); o bloqueio fora da faixa fica na borda; a linha de "agora" sai de `agoraMin`.
A grade da Semana aparece a partir de 1024 px (Dia, 768); abaixo, a lista por dia com a tira dos dias (`MSG_VISOES.diasDaSemana`).
No Mês, cada consulta mostrada abre a própria página.

Carga (CS-402, RNF-400): cenário "Mês com marcadores" (`test/carga/seed.ts:362`, 2.000 consultas por consultório,
nascimentos e previsões; `test/carga/cenario.js:30`, `p(95)<800`), a rodar com a pilha de carga quando o dono liberar a
CPU.

### 5.11.6 Impressão (US-406, RN-418, RN-419, AG-D15, AG-D71)

- `agendaParaImprimir(ctx, tenant, f)` (`src/modules/agenda/impressao.ts:35`): sessão `nutri` (erro antes da transação);
  lê a visão com os marcadores desligados e, na **mesma transação**, grava um `recordAudit` `exportar` da entidade
  `agenda`, `patientId` nulo, `entidadeId` = `{de}..{ate}|{localId ou 'todos'}` (`:75`, RN-419): o período e o local,
  sem nome nem endereço; fica fora do Histórico de acessos de qualquer paciente.
- Lista fechada de campos `CAMPOS_DA_IMPRESSAO` (`:17`): hora, paciente (nome de registro), tipo, local, modalidade,
  situação (RN-418; teste das chaves e de que o HTML não tem e-mail, telefone, `https://`, motivo nem "R$"). Bloqueio
  sai como "Bloqueado" com o horário recortado ao dia, sem motivo; dia sem linha fica fora.
- Página `src/app/painel/agenda/imprimir/page.tsx`: `dynamic = 'force-dynamic'` (`:19`), sem abas; "Imprimir ou salvar em
  PDF" (`window.print()`, `botao-imprimir.tsx`) e "Voltar à agenda" com `print:hidden`; h1 "Agenda de {período}",
  "Local: {nome ou Todos os locais}"; **uma tabela** (`:45-76`) com um `<thead>`, um `<tbody>` por dia (a primeira linha
  é `th scope="rowgroup"`) e o rodapé "Contém dados pessoais de pacientes. Uso restrito do consultório." no `<tfoot>`: o
  navegador repete cabeçalho e rodapé em toda página impressa (um rodapé `position: fixed` cobria a última linha de cada
  página; revisão da T5).
- `next.config.ts:30`: `Cache-Control: no-store` em `/painel/agenda/imprimir` (um `page.tsx` não define cabeçalho;
  AG-D71; teste em `imprimir/page.test.ts`). Nenhum PDF no servidor nem arquivo novo (regra 9, C-404).
- Manual guiado: `/painel/agenda/imprimir` está em `SEM_AJUDA` (`src/modules/ajuda/conteudo.test.ts:25`); `/painel/agenda/locais`
  entra no `padrao` do guia `agenda` (`conteudo.ts:237`); no PR 2, ainda na versão 2 e sem texto sobre locais, visões ou
  impressão (os passos entram na T12, §5.13 e #44). Ambas em `ROTAS_DO_PAINEL` (`e2e/painel-rotas.ts:99-100`).

### 5.11.7 Volta atrás e como estender

- Volta atrás do PR 2 (`docs/operacao/agenda-2.md`, seção "PR 2 (locais e visões) — Volta atrás"): o `moverConsulta` da
  imagem anterior cai em 23503 (tela com erro 500) ao trocar a modalidade de consulta que já tem local — o contorno é
  cancelar e marcar de novo; o Perfil antigo volta a editar `link_online_padrao`, já desatualizado; pedido público sem
  `local_id` cai em "horário ocupado" com outros horários.
- Tela nova do painel que precisa de local: chame `garantirLocaisIniciais` na transação, na sessão `nutri`, **antes** de
  qualquer trava `agenda-regras`.
- Código novo no contexto `publico` ou `paciente` que precise do local: só pelas projeções; nunca `select()` sem colunas
  de `appointments` (a guarda acusa). Texto novo para o paciente com o local: nome e endereço, nunca a sala; WhatsApp e
  push sem nome do local nem link.
- Link novo da agenda: monte por `hrefDaAgenda`; página nova que grava auditoria no render: `prefetch={false}` no link e
  `no-store` no `next.config.ts`.

### 5.11.8 Divergências do Plano 23 (PR 2)

Spec e plano × código, conferido em `02fb478`:

28. **RN-410a e ordem do online.** A spec escolhe o "primeiro local online ativo (por `created_at`)"; o código (e a
    migration `0131`) escolhe o principal, se for do tipo, e depois `created_at` (`regraNoLocal`, `criarRegra`,
    `garantirLocaisIniciais`). Registrado como Minor do PR 1.
29. **Endereço do local sem fallback.** O plano (T4) escreve `local?.endereco ?? tenant.enderecoConsultorio`; o código não
    usa o endereço do Perfil numa consulta com local sem endereço (só na consulta sem local), como a RN-407 (decisão
    confirmada pela orquestradora).
30. **WhatsApp com o endereço do local.** A interface da T4 diz que `textoWhatsapp` nunca leva "link, nome nem endereço do
    local"; o código leva o endereço (como levava o do Perfil), nunca o nome nem link, como o Step 1 do plano e a US-402
    (confirmado pela orquestradora).
31. **`localDaConsulta`** devolve `{ nome, tipo, cidade, endereco }` (`LocalDaConsulta`), não `Omit<LocalProjetado, 'id'>`
    do plano: a projeção não tem `principal`, `agendamentoOnline` nem `criadoEm`.
32. **Lista de locais em cartões** em todas as larguras; o esboço da §7 tem tabela no desktop (revisor-interface; volta à
    spec na Tarefa 12).
33. **"Arquivar" no principal** aparece quando há mais de um local, e o servidor recusa com a mensagem da spec; com um
    local só, some.
34. **Mês com 4 a 6 semanas.** O plano fala em "5 ou 6"; `gradeDoMes` dá 4 em fevereiro que começa na segunda (2027), e
    `periodoDaVisao('mes')` devolve só os dias do mês.
35. **"até hh:mm" só acima de 60 min.** A §7 diz que o item que atravessa linhas aparece uma vez com "até hh:mm"; o código
    mostra "08:40–09:30" até 1 h e "09:00 (até 10:30)" acima.
36. **Lista com paciente** cobre 12 meses a partir da data da URL (hoje ao abrir); a RN-411 diz "de hoje a hoje + 12 meses".
37. **Rodapé da impressão.** A RN-418 diz "rodapé fixo"; o código põe o rodapé no `<tfoot>` (repete em toda página dentro
    do fluxo), porque o `position: fixed` cobria uma linha por página (revisão da T5, I-1); o dia é `th
    scope="rowgroup"`.
38. **`AgendaDoPeriodo` maior** que no plano: também `periodo` e `opcoes` (uma transação por tela), e
    `agendaDoPeriodoNaTransacao` exportada para a impressão gravar o `exportar` na mesma transação. Recebe `Pick<'id' |
    'fuso' | 'enderecoConsultorio'>`.
39. **Textos em `MSG_VISOES`** (não em `MSG_AGENDA`) e textos novos fora da §6.2 da spec (cabeçalhos "Hora", "Marcadores",
    "Tipo", "Situação", "{n} consulta", "Nenhuma consulta.", "Filtros da agenda", "(hoje)", os complementos de
    "Anterior"/"Próximo", "Local excluído.", "Use no máximo 500/300/80 caracteres.", "Escolha o tipo do local.", "Este
    local já tem consultas ou horários: o tipo não muda.", "Local não encontrado.", "Nenhum horário neste local.", "Sem
    local ativo", "Estes horários não aparecem para os pacientes.", "O local desta consulta foi arquivado.", " · {nome do
    local}", "Endereço: …" no portal). Pend.: tabela de textos na Tarefa 12.
40. **"Pedido a responder" fora da legenda** no PR 2 (`PEDIDOS_NA_AGENDA = false`); o plano (T5) o lista na legenda.
    **Resolvida no PR 3 (T8):** `PEDIDOS_NA_AGENDA = true` (`src/modules/agenda/visoes.ts:30`).
41. **Guarda do `publico` mais larga que o plano:** segue também os imports de `./`, `../` e `@/modules/…` (o plano pedia
    só o mesmo arquivo) e acusa alias, namespace, `returning()`, SQL cru e contexto em constante (revisão da T4).
42. **Gatilho da sala × link digitado.** Numa consulta de origem `paciente` movida pela nutricionista para um local online
    com sala, `appointments_link_da_sala` sobrescreve o link que ela digitou; a dica "Vazio = a sala fixa do local." dá a
    entender que o digitado vale. Comp. (Minor M2 da T3; decidir no gatilho do PR 1 ou documentar). **Resolvida pela
    AG-D82 (PR 4):** o banco continua decidindo, e o "Alterar" dessa consulta mostra o "Link da chamada" só leitura com
    "Sala fixa do local" (§5.13.4).
43. **`horarioExcluido`** ("Horário excluído.", §6.2) está em `MSG_AGENDA` sem uso: a exclusão de regra não devolve
    mensagem.
44. **Manual guiado sem a Agenda 2.** O guia `agenda` (v3 desde a revisão final do PR 2: "Dia, semana, mês ou lista") cobre
    `/painel/agenda/locais` pelo `padrao`, mas ainda fala em "consulta presencial ou online"; o `horarios` (v2) já fala em
    "local". Pend.: Tarefa 12 (passos de Locais e o texto da Nova consulta, com nova versão). O PR 3 só acrescentou `solicitacoes` e `aniversariantes` ao `padrao` do guia `agenda`, sem passos (#62).
    **Resolvida no fechamento (T12):** os guias `agenda` e `horarios` sobem de versão com locais, visões, filtros,
    legenda, impressão, Solicitações e Aniversariantes, e `/painel/agenda/imprimir` entra em `SEM_AJUDA`
    (`src/modules/ajuda/conteudo.ts`, `conteudo.test.ts`).

## 5.12 Agenda 2: solicitações, previsão de retorno e aniversariantes (Plano 23, PR 3)

Plano `docs/superpowers/plans/2026-11-17-nutridebby-23-agenda-2.md`, Tarefas 6 a 10 (P23-06a a P23-10); spec
`docs/superpowers/specs/2026-11-17-nutridebby-23-agenda-2-design.md` (§4.3, §4.4, §6.2, §9; US-407 a US-414, RN-420 a
RN-439). Decisões novas na execução: AG-D75 (aviso "não confirmado" fora do horário silencioso), AG-D76 (a previsão é a do
atendimento mais novo), AG-D77 (saudação do aniversário com o nome social) e AG-D78 (ajuda do portal cita WhatsApp e
telefone; texto provisório). Conferido no branch `plano-23-agenda-2` em `f0122aa` (24/11/2026), antes da revisão final do
PR 3. **Sem migration** e sem fila nova: o banco é o do PR 1 ([§2.12](02-banco-de-dados.md#212-agenda-2-plano-23-migrations-0130-e-0131));
o vencimento roda dentro do job `notificacoes` ([§6.12](06-worker-seguranca-operacao.md#612-agenda-2-vencimento-links-com-token-e-saída-de-um-clique-plano-23-pr-3)).
Estado no fechamento: E2E da T8 verde; os blocos da T9 e da T10 (envio e saída só entre 9h e 21h de São Paulo) e os axe do
formulário do atendimento e da recusa da pessoa nova a 360 px ainda por rodar.

```mermaid
stateDiagram-v2
  [*] --> solicitada: portal ou página pública com a chave ligada (gatilho)
  [*] --> aguardando: pessoa nova (app_pedido_aguardar, sem cadastro)
  solicitada --> agendada: Aceitar (nutri)
  solicitada --> cancelada: Recusar (pedido_recusado) · Desistir (pedido_desistido) · vencimento (pedido_vencido) · exclusão LGPD (sistema)
  aguardando --> aceito: Aceitar → cadastro + aceite do termo + consulta agendada
  aguardando --> resolvido: recusado · vencido · desistido (link do e-mail)
  aceito --> [*]: limpeza 24 h depois
  resolvido --> [*]: limpeza 24 h depois
```

### 5.12.1 O status `solicitada` e a chave (US-407, RN-420 a RN-423)

- O pedido do paciente com cadastro é uma **consulta** `solicitada` (AG-D17): segura o horário pelo `EXCLUDE`, aparece na
  agenda com o selo "Pedido a responder" (`ROTULO_STATUS`, `src/modules/agenda/status.ts:19-26`) e na legenda
  (`PEDIDOS_NA_AGENDA = true`, `src/modules/agenda/visoes.ts:30`). Quem decide o status é o gatilho
  `appointments_regras_pedido` (§2.12.4), pela chave lida no banco; o código lê o status do `RETURNING` (AG-D53).
- A chave "Confirmar os pedidos antes de marcar" (`tenants.agenda_confirmar_pedidos`) só muda pela sessão `nutri`
  (`salvarConfirmacaoDosPedidos`, `src/modules/agenda/solicitacoes.ts:145`), que toma `travarPedidosDoTenant` **antes** do
  UPDATE: `gravarPedido` e `agendarComoPaciente` leem a chave sob a mesma trava, e um pedido em gravação termina com a chave
  de antes (teste de corrida com `pg_blocking_pids`). Desligar não mexe nos pendentes (US-407).
- Selos da cancelada pelo motivo (AG-D44, `status.ts:32-38`): "Pedido retirado pelo paciente", "Pedido não aceito", "Pedido
  vencido". No portal (`SITUACAO_NO_PORTAL`, `situacaoNoPortal`, `status.ts:87-116`): "Aguardando confirmação da
  nutricionista", "Não confirmado" (recusado ou vencido, inclusive o vencido ainda não processado — leitura preguiçosa,
  RN-427) e "Pedido cancelado" (retirado por ele). `prazoDoPedido` = `inicio − antecedencia_min_h` (`:105`).
- Onde o pedido conta (`STATUS_OCUPA`) e onde não conta (`STATUS_ATIVOS`), e a guarda `status-guarda.test.ts`:
  [§2.12.7](02-banco-de-dados.md#2127-o-status-solicitada-no-código).

### 5.12.2 Pedido do paciente com conta (US-408, RN-421, RN-425, RN-427a)

- `janelaDoPaciente` (`src/modules/agenda/agendamento-paciente.ts:24`): com a chave ligada, a oferta começa em
  `antecedencia_min_h + JANELA_RESPOSTA_PEDIDO_H` (12 h, `src/modules/agenda/constantes.ts:238`; AG-D41): todo pedido dá ao
  menos 12 h para a resposta. Vale também na remarcação, que nasce `agendada` (AG-D24, o marcador do gatilho).
- `agendarComoPaciente` (`:175`) e `remarcarComoPaciente` (`src/modules/agenda/cancelamento.ts`): `travarPedidosDoTenant`
  (`agendamento-paciente.ts:34`, `pg_advisory_xact_lock(hashtext('agenda-pedidos-tenant'), hashtext(tenant))`, a mesma
  classe de `app_pedido_aguardar`) **no começo** da transação, antes da trava do paciente — ordem global e-mail → tenant →
  paciente → consulta/pedido → notificações (AG-D65); o teto de 3 futuras conta o pedido; `conferirAguardando` (`:44`) recusa
  o horário que cruza um pedido de pessoa nova aguardando ("Esse horário não está mais disponível. Escolha outro.").
- `gravarConsultaDoPaciente` (`:122`) devolve `{ id, status }`: `solicitada` não agenda lembrete nem "consulta marcada", só
  o aviso "Novo pedido de consulta" à nutricionista, com o link da fila (`avisarNutriDaConsulta`, evento `pedido`,
  `src/modules/agenda/aviso-nutri.ts:39`).
- Portal: `agendarAction` mostra "Pedido enviado. Sua nutricionista vai confirmar o horário e você recebe um e-mail."; o
  pedido entra em "Próximas" com "Aguardando confirmação da nutricionista"; `ConsultaDoPaciente.podeDesistir` (`solicitada`
  no prazo, `src/modules/portal/agenda.ts`) mostra "Desistir do pedido", que abre "Desistir deste pedido?" com o foco
  inicial em "Voltar" (`DesistirDoPedido`, `src/app/p/(portal)/agenda/acoes-consulta.tsx`). `desistirDoPedido`
  (`solicitacoes.ts:292`, sessão do paciente, trava paciente → consulta, `pedido_desistido`, aviso "Pedido de consulta
  retirado" com o primeiro nome) e `desistirAction` (`src/app/p/(portal)/agenda/actions.ts:104`) voltam a "Minhas
  consultas" com `?ok=pedido-cancelado` ("Pedido cancelado.") ou, se o pedido mudou no meio, `?ok=pedido-mudou` ("Este
  pedido já foi respondido ou venceu."), numa região `role="status"` fixa que recebe o foco (`aviso-da-lista.tsx`, lista
  fechada; revisão da T8).

### 5.12.3 Pessoa nova pela página pública (RN-424, RN-424a, RN-425, RN-426, RN-429)

- Com a chave ligada, a página mostra antes de "Enviar código" e na etapa do código (`EtapaDoCodigo`,
  `src/app/n/[slug]/agendar-form.tsx`; `solicitarCodigo` devolve `confirmarPedidos`) a frase do ponto de coleta
  (`MSG_PUBLICO.pontoDeColeta`, `constantes.ts:102-103`: "Até a resposta, guardamos seu nome, e-mail, telefone e o número de
  rede (IP) do seu aparelho só para este pedido. Se ele não for aceito ou o horário passar, apagamos esses dados depois de
  24 horas, na limpeza diária.").
- `gravarPedido` (`src/modules/agenda/agendamento-publico.ts:295`): travas e-mail (`agenda-publico`) → tenant → pedido
  `FOR UPDATE` → consulta e paciente (FK), com a chave **relida na transação**. Pedido já aguardando ou concluído → 410
  (RN-424a; também em `confirmarCodigo` e `escolherOutroHorario`). E-mail sem paciente com a chave ligada → `aguardar`
  (`:340`): `app_pedido_aguardar` grava o aguardando **sem cadastro**; os motivos viram `email` → 409 "Você já tem um pedido
  aguardando resposta. Espere a resposta antes de pedir outro horário.", `teto_tenant` → 409 `MSG_AGENDA.naoAgendavel`,
  `ocupado` e `invalido` → outros horários. A nutricionista recebe "Novo pedido de consulta" com "Nova pessoa: {nome}" e a
  pessoa, "Recebemos seu pedido de consulta" com o botão "Desistir do pedido" (`/n/<slug>/pedido/<token>`, o token do próprio
  pedido, só o hash no banco). E-mail de paciente: a consulta pelo caminho de sempre; `solicitada` → a mesma tela e o mesmo
  e-mail, sem o link (RN-426: resposta igual). Tela depois do código: "Pedido enviado. {nome} vai confirmar o horário e
  você recebe um e-mail." (`MSG_PUBLICO.pedidoEnviado`, com o nome de exibição do consultório).
- Aceite (`aceitarPedidoPublico`, `:494`, chamado por `aceitarSolicitacao` na sessão `nutri`): confere no banco o papel
  `nutri` e o tenant da sessão; trava tenant → pedido → paciente do e-mail (`FOR NO KEY UPDATE`); pedido fora do prazo ou
  resolvido → `PedidoMudouError`; e-mail de paciente arquivado, bloqueado ou anonimizado → "Este e-mail é de um paciente
  arquivado ou bloqueado. Recuse o pedido ou fale com a pessoa."; senão cria o paciente (`agendamento_publico`, opt-in do
  WhatsApp com a data da verificação), grava o aceite do termo em `consents` (`aceito_em` = `verificado_em`, `ip` e
  `termo_versao` do pedido; também quando o e-mail já é de paciente ativo, `onConflictDoNothing`) e a consulta `agendada`
  (origem `paciente`; num local online, o gatilho copia a sala), com lembretes, "consulta marcada" e o envio. 23P01 →
  "Esse horário já está ocupado. Recuse o pedido ou combine outro horário com a pessoa."; o 23505 de
  `patients_tenant_email_unique` (a nutricionista cadastrou o mesmo e-mail ao mesmo tempo) repete uma vez
  (`solicitacoes.ts:216-230`).
- Desistência pelo link (`desistirDoPedidoPublico`, `:555`; página `src/app/n/[slug]/pedido/[token]/page.tsx`, h1 "Seu
  pedido de consulta", "Desistir do pedido de {quando}?"; rota `POST /api/n/[slug]/pedido/[token]`): o GET só mostra
  (`app_pedido_publico_desistir(…, false)`), com limite próprio por IP (`pedido-link-ip`, 30/h, `LIMITE_LINK_PEDIDO_HORA`,
  `:106`) para leitores de link não gastarem o do botão; o POST grava, conta no limite `ip` da página pública (10/h) e avisa
  a nutricionista ("Nova pessoa: {primeiro nome}", evento `pedido_desistido`, link `/painel/agenda`) só quando a função diz
  que gravou agora. Respostas: "Pedido cancelado." (`role="status"`), "Este link não é válido." (`role="alert"`) e, acima do
  limite, "Muitas tentativas. Tente novamente mais tarde.", sem formulário.
- Limpeza (`limparPedidosPublicos`, `:456`, job `agenda-limpeza` 04h30): sem aguardar, 24 h depois da criação; resolvido,
  24 h depois de `resolvido_em`; o aguardando **nunca** pela idade da criação; rede (revisão da T7): o aguardando nunca
  resolvido cujo horário passou há mais de 24 h, para a frase do ponto de coleta valer mesmo se o vencimento falhar sempre.

### 5.12.4 Fila "Solicitações", chave e Início (US-407, US-409)

| Peça | Onde | Regra |
|---|---|---|
| `listarSolicitacoes` | `solicitacoes.ts:68` | Só `nutri`. Pedidos `solicitada` no prazo e pessoas novas aguardando no prazo, do que vence primeiro ao último; da pessoa nova, só nome, horário, local e datas (nunca e-mail, telefone nem IP). `primeiraOnline` pela RN-416 (`tiposDasConsultas`) no pedido online de paciente; na pessoa nova, todo pedido online. Sem `auditRead` (RN-414) |
| `contarSolicitacoesNaTransacao` / `abaDeSolicitacoes` | `:120`, `:132` | O número das abas e do cartão do Início; a aba "Solicitações ({n})" só com a chave ligada ou com pedido pendente (`null` tira a aba; AG-D72). As telas da agenda contam numa transação curta própria |
| `aceitarSolicitacao` | `:216` | Trava paciente → consulta (`FOR NO KEY UPDATE`, `FOR UPDATE`; RN-427a); ainda `solicitada` e no prazo, senão `PedidoMudouError` ("Este pedido já foi respondido ou venceu."); paciente arquivado → "Paciente arquivado: desarquive para agendar."; `agendada` + lembretes + "consulta marcada" + envio na mesma transação |
| `recusarSolicitacao` | `:251` | Paciente: `cancelada`/`pedido_recusado` com o motivo (até 300; só a nutricionista vê, AG-D23), lembretes cancelados e `pedido_nao_confirmado` ao paciente (e-mail e push). Pessoa nova: sem motivo (o recebido é ignorado), `resolucao = 'recusado'` e o e-mail "Seu pedido de consulta não foi confirmado" |
| Tela `/painel/agenda/solicitacoes` | `src/app/painel/agenda/solicitacoes/` | h1 "Solicitações" com foco depois das ações; cartões com `h2` (paciente ou "Nova pessoa: {nome}"), horário, "{local} · {App ou Página de agendamento}", "Pedido em", "Responda até {data} às {hora}", aviso "Primeira consulta online: confira o TCLE de telenutrição antes de atender."; "Aceitar" num `<form>` (funciona sem JS) e "Recusar" no `Dialogo` compartilhado ("Recusar o pedido de {nome}?" / "A pessoa recebe um e-mail avisando.", "Motivo (só você vê)" só no paciente, "Cancelar"/"Confirmar recusa"). Voltas por URL de lista fechada (`retornos.ts`: `?ok=aceito|recusado|mudou`, `?erro=inativo|ocupado|arquivado`) e o marcador `envio`. Vazio: "Nenhum pedido aguardando resposta." |
| Chave em Horários | `src/app/painel/agenda/horarios/chave-form.tsx`, `actions.ts:61` | Seção "Pedidos de consulta", caixa "Confirmar os pedidos antes de marcar" com a ajuda "Os pedidos feitos pelo app e pela página de agendamento esperam a sua resposta em Solicitações.", botão "Salvar configuração" e "Configuração salva." numa região sempre montada |
| Tela da consulta | `src/app/painel/agenda/consultas/[id]/page.tsx:83-123` | O pedido no prazo (achado pela fila) mostra "Responda até", o aviso do TCLE e "Aceitar"/"Recusar"; sem "Registrar presença", "Alterar" nem "Cancelar"; o motivo do recusado com "Motivo (só você vê):" |
| Início | `src/modules/agenda/inicio.ts:134`; `src/app/painel/page.tsx:158-163` | Cartão "Solicitações ({n})" só com `n > 0`, link "Responder em Solicitações" |

### 5.12.5 Vencimento e avisos (RN-427, RN-428, AG-D19, AG-D67, AG-D75)

- `vencerSolicitacoes(db, agora, { tenantId?, appUrl? })` (`solicitacoes.ts:316`) roda no começo de
  `processarNotificacoes`, por tenant da volta (`vencerComSeguranca`, §6.12.1). Seleciona sem trava; depois **uma
  transação por pedido**, papel `worker`, `lock_timeout` de 2 s (não espera trava alheia: 55P03 cai no log e o pedido volta
  na volta seguinte), trava paciente → consulta, reconfere `solicitada` e o prazo, grava `pedido_vencido`, cancela os
  lembretes e avisa o paciente **só se ele está `ativo`** (arquivado ou bloqueado vence sem aviso) e **o horário ainda não
  passou** (AG-D81, §5.13.4). Pessoa nova: trava do tenant → linha do pedido, `resolucao = 'vencido'` e o e-mail, também
  só com o horário por vir. Log só com `tenantId`, id, nome do erro e SQLSTATE.
  Idempotente; o `PedidoMudouError` no meio só pula.
- AG-D75: o "não confirmado" (recusa e vencimento) que cairia entre 21h e 8h no fuso sai às 08:00 (`quandoAvisar`,
  `:60`): para o paciente, `notifications.agendada_para` (`avisarPaciente(…, quando)`, `src/modules/notificacoes/agendar.ts:122-128`);
  para a pessoa nova, o `startAfter` do próprio pg-boss em `enqueueEmail` (`src/email/queue.ts:17-22`). A recusa só chama
  `dispararEnvio` quando o aviso sai na hora.
- Textos (`src/email/templates.tsx:357-361`, `:472-484`): "Novo pedido de consulta" ("{paciente} pediu {quando}.", botão
  "Responda em Solicitações"), "Pedido de consulta retirado" ("{nome} retirou o pedido de {quando}.", "Ver na agenda"),
  "Recebemos seu pedido de consulta" ("Seu pedido para {quando} foi enviado. Você recebe outro e-mail quando a nutricionista
  responder.") e "Seu pedido de consulta não foi confirmado" ("O horário de {quando} não foi confirmado.", botão "Escolha
  outro horário" só com link — `linkDeOutroHorario`, `src/modules/agenda/link-outro-horario.ts:11`: `/p/agenda/nova` do
  portal; `/n/<slug>` da pessoa nova só com a página pública ligada). Push: "Seu pedido de consulta não foi confirmado."
  (`src/modules/notificacoes/mensagens.ts:170`). Nada por WhatsApp; o motivo da recusa nunca sai.
- No envio (`motivoParaIgnorar`, `src/modules/notificacoes/enviar.ts:72`): de consulta ainda `solicitada` nada sai
  (`consulta_nao_aceita`, "pedido de consulta ainda não aceito"); o `pedido_nao_confirmado` só com a consulta cancelada e
  antes do horário pedido (`:79-82`; AG-D81: depois, `prazo_passado`). `avisarPaciente` ainda cria a linha desse tipo
  mesmo com o horário passado (`agendar.ts:131`); quem corta é o vencimento e o envio.

### 5.12.6 Previsão de retorno (US-410, RN-430, AG-D73, AG-D76)

- Atendimento (`src/modules/pacientes/atendimentos.ts:39-79`, `:159-171`): fieldset "Retorno previsto (opcional)" com
  "Data" ou "Em [n] semanas" (1 a 104; as semanas valem sobre a data e contam da data do atendimento, `retornoEmSemanas`,
  `src/modules/agenda/retorno.ts:20`); fora da faixa (`previsaoNaFaixa`, `:25`: da data a + 730 dias, como o CHECK) → "A
  previsão de retorno deve ficar entre a data do atendimento e 2 anos depois.". A edição sem os campos mantém a previsão e,
  com a data nova, a reconfere sob `FOR NO KEY UPDATE` antes do UPDATE (nunca chega ao 23514, cujo `DETAIL` levaria a linha
  ao log do banco). `registrarAtendimento` continua devolvendo `{ id, cobranca }`.
- Marcador "Retorno previsto: {nome}" na Semana e no Mês (`MARCADOR_RETORNO_LIGADO = true`, `visoes.ts:27`; filtro
  "Previsões de retorno", fora da Lista), por `previsoesDeRetorno(tx, de, ate, filtro, agora)` (`retorno.ts:35`): numa
  consulta, `DISTINCT ON (patient_id)` do atendimento **mais novo** (data, `created_at`, id) — sem previsão nele, sem marcador
  (AG-D76: um atendimento novo sem previsão apaga a anterior) —, paciente `ativo` e não anonimizado, **sem** consulta futura
  em `STATUS_OCUPA` com `fim > agora` (o pedido conta); só id, nome de registro e data; sem `auditRead`. O marcador é um
  link para "Nova consulta" com o paciente (`/painel/agenda/nova?paciente=<id>`, `hrefDoRetorno`,
  `src/app/painel/agenda/grade-semana.tsx`).
- Fica fora do portal e da IA (RN-439): a guarda `src/modules/ia/guardas-agenda.test.ts` exige que o grafo a partir de
  `src/modules/ia/**` não alcance `agenda/{locais,aniversarios,retorno,solicitacoes}.ts` e que nenhum arquivo da IA contenha o
  nome da coluna; monta também o pedido do resumo com uma previsão e confere que a data não sai.

### 5.12.7 Seção "Consultas" no Início da ficha (US-411)

`secaoConsultas` (`src/modules/ficha/secoes/consultas.ts:27`, a última de `SECOES_DA_FICHA`; só importa `status.ts` da
agenda, AG-D74): título "Consultas", "Ver todos" = Lista da agenda filtrada pelo paciente; sem `adicionar` e sem `leitura`
(só agenda, nenhum `auditRead`). `total` = futuras em `STATUS_OCUPA` (`fim > agora`) até hoje + 1 ano no fuso (o fim da Lista,
RN-411); itens: as 3 próximas em ordem **crescente**, com "Primeira consulta"/"Retorno" (`sqlEhRetorno`) e a situação
("Agendada", "Confirmada", "Pedido a responder"). Sem futura nenhuma (nem depois do corte), o item "Retorno previsto" com a
previsão do atendimento mais novo (AG-D76), que abre "Nova consulta". `noApp`: as "Próximas" do portal (teto 20).

### 5.12.8 Aniversariantes: lista e autorização (US-412 a US-414, RN-431, RN-433, RN-435)

Módulo `src/modules/agenda/aniversarios.ts` (em `SEM_CONTA_PERMITIDOS`, `src/db/tenant.ts:47`). Nunca importa
`notificacoes/enviar.ts`, `push.ts` nem `mensagens.ts` (teste de grafo); nome, e-mail, token e texto nunca em log.

| Função | Linha | Regra |
|---|---|---|
| `elegivel` (puro) | `:92` | Ordem fixa: menor de 18 no dia (o dia em que faz 18 por `diaDoAniversario`; 29/02 → 28/02) → `menor`; dia antes de hoje → `ja_passou`; hoje a partir das 21h → `passou_do_horario`; sem a autorização que conta → `sem_autorizacao`; senão `pode_receber`. "Já enviada este ano" vem da tabela de mensagens e vence as outras |
| `autorizacaoQueConta` | `:82` | O último evento é `autorizou` **e** foi registrado (dia no fuso) depois de o titular fazer 18 (CS-404) |
| `aniversariantesDoMes` | `:138` | Só `nutri`. Ativos, não anonimizados, com nascimento no mês (`?mes=AAAA-MM`; outro valor = o corrente): nome de registro, dia, "Faz", situação, se pode retirar e o WhatsApp (telefone e o nome **social**, por projeção, só para a saudação; AG-D77). Uma consulta por tipo; sem `auditRead` (RN-414) |
| `contarAniversariantesDeHojeNaTransacao` | `:186` | O cartão "Aniversariantes de hoje ({n})" do Início (`inicio.ts:135`) |
| `registrarAutorizacao` / `autorizarPeloApp` | `:255`, `:262` | Origem `nutri` com a forma (`escrito`, `mensagem`, `verbal`) ou `app` (o próprio paciente com conta). Trava o paciente (`FOR NO KEY UPDATE`, RN-433); titular fora de `ativo` → "Só paciente ativo pode autorizar mensagens de aniversário."; menor hoje → "Menor de idade"; repetir quem já tem a autorização que conta não grava |
| `retirarAutorizacao` | `:289` | A nutricionista (origem `nutri`, sem forma, AG-D61) ou o paciente no app (só a própria); sem autorização vigente, nada |
| `aniversarioNoApp` | `:310` | O bloco do portal: nulo sem data de nascimento; `menor`, `autorizado` (com a data) ou `nao_autorizado` |

Telas: `/painel/agenda/aniversariantes` (`src/app/painel/agenda/aniversariantes/`): h1 "Aniversariantes de {mês}", "Mês
anterior"/"Próximo mês", tabela "Paciente · Dia · Faz · Situação" com caixa por linha (só "Pode receber" no mês corrente),
"Selecionar todos"/"Limpar seleção", "{n} marcados", "Enviar mensagem" (prévia no `Dialogo`: "Texto padrão do NutriDeby,
enviado em seu nome", o texto com "{primeiro nome}", "Vai para {n} pacientes por e-mail, às 9h do dia do aniversário." e
"{n} de hoje saem agora."), "Registrar autorização" (diálogo "Como o paciente autorizou?" — "Por escrito", "Por mensagem",
"Verbalmente", nenhum marcado — e a confirmação obrigatória "O paciente autorizou receber mensagens de aniversário. Guarde o
comprovante."), "Retirar autorização" (formulário direto, sem confirmação: retirar tem de ser fácil) e "Abrir no WhatsApp"
(só com a autorização que conta e telefone: link `wa.me` montado por `urlWhatsappAniversario`, `whatsapp.ts:8`, com o texto
fixo, sem rodapé nem link; nada é gravado nem enviado, RN-435). Avisos: "O envio abre no dia 1º de {mês}." e "Pacientes sem
data de nascimento não aparecem nesta lista.". Ações (`actions.ts`) voltam com `?ok=agendadas&n=`, `ok=autorizada` ou
`ok=retirada` e o marcador `envio`. Aba "Aniversariantes" depois de "Solicitações" (`abas.tsx`); cartão no Início com
"Abrir Aniversariantes".

Portal (Eu, `src/app/p/(portal)/perfil/aniversario.tsx`, depois de Privacidade, só com data de nascimento): "Receber
mensagem de aniversário da sua nutricionista", a ajuda (AG-D78, provisória: "Uma mensagem por ano, por e-mail (e, se a sua
nutricionista quiser, pelo WhatsApp dela), no dia do seu aniversário. Usamos seu nome, sua data de nascimento, seu e-mail e
seu telefone. Você pode desligar quando quiser, aqui ou pelo link no próprio e-mail."), "Autorizar" / "Retirar autorização",
"Autorizado em {data}" ou "Não autorizado", "Menor de idade" com o botão desabilitado; erro "Não foi possível salvar. Tente
de novo." (`autorizarAniversarioAction`, `retirarAniversarioAction`, `src/app/p/(portal)/perfil/actions.ts:108`, `:120`: o
paciente vem da sessão).

### 5.12.9 Envio, uma por ano e nova tentativa (RN-431, RN-432)

- `enviarMensagensDeAniversario` (`aniversarios.ts:204`): só `nutri`, até 1000 ids; reconfere a RN-431 na transação; outro
  mês só consulta; grava uma linha de `notifications` (`aniversario`, canal `email`, sem consulta) com `agendada_para`
  **sempre às 09:00 do dia no fuso** (`paraInstante`; revisão da T10: a do aniversariante de hoje marcada depois das 9h já
  venceu e sai na próxima varredura do cron de 1 min, sem `dispararEnvio`). `INSERT … ON CONFLICT` em SQL cru com a mesma
  expressão e o mesmo `WHERE` do índice `notifications_aniversario_unique` (`ALVO_UM_POR_ANO`, `ONDE_UM_POR_ANO`, `:71-72`):
  a linha ignorada também ocupa o ano; retirar e reautorizar no mesmo ano não reenvia. Devolve `{ agendadas, agora }`
  ("Mensagens agendadas: {n}.").
- No envio, `motivoDoAniversario` (`src/modules/notificacoes/enviar.ts:102`) reconfere com o último evento da autorização e o
  nome social lidos por `carregarContexto` (`:343-357`, só no tipo `aniversario`, por projeção): sem nascimento →
  `paciente_inativo`; menor ou sem a autorização que conta (retirada depois do agendamento) → `sem_autorizacao`; dia passado
  (worker parado) → `prazo_passado`; a partir das 21h → `horario_silencioso`.
- **Janela entre a leitura e o envio:** a retirada gravada entre `carregarContexto` e `transport.send` (milissegundos) não
  impede o e-mail daquele ano; o envio não trava o paciente (só a `KEY SHARE` da FK) e a reconferência cobre todo o resto.
- E-mail (`templates.tsx:485-505`): assunto "Uma mensagem da sua nutricionista"; corpo "Feliz aniversário, {primeiro nome}!
  {nutricionista} deseja a você um novo ano com muita saúde." (o primeiro nome social, senão o de registro; AG-D35, AG-D77);
  rodapé "Mensagem enviada pelo NutriDeby a pedido de {nutricionista}."; link "Não quero mais receber mensagens de
  aniversário"; cabeçalhos `List-Unsubscribe: <…/api/aniversario/sair/<token>>` e `List-Unsubscribe-Post:
  List-Unsubscribe=One-Click` (RFC 8058), pelo campo novo `headers?` de `OutgoingEmail` (`src/email/transport.ts:13`,
  repassado ao Resend e ao Mailpit só quando existe). `{nutricionista}` = `nomeDaNutricionista` (o nome profissional, ou o
  de exibição; nunca a tabela `user`). Nada por WhatsApp (`textoWhatsapp` devolve `null`).
- **Nova tentativa** (`novaTentativa`, `enviar.ts:385`): só no tipo `aniversario`, a falha passageira que levaria a linha a
  outro ano **UTC** fica no último segundo do ano atual; se esse instante já passou, `falhou` com `erro = 'virada_do_ano'`
  (sem dado pessoal). Sem isso, a linha mudaria de balde no índice e bloquearia a mensagem do ano seguinte (decisão da
  orquestradora, P23-10).

### 5.12.10 Saída de um clique (RN-434, AG-D50, AG-D51)

- Token (`src/modules/agenda/aniversario-link.ts`): versão + tenant + paciente (33 bytes) e MAC HMAC-SHA256 de 128 bits com
  chave HKDF própria e a finalidade `aniversario_sair`; 66 caracteres base64url; sem validade e sem o e-mail. Os tokens da
  consulta e da IA não abrem aqui.
- Página `/aniversario/sair/[token]` (`src/app/aniversario/sair/[token]/page.tsx`): o GET só mostra
  (`estadoDoLinkDeSaida`, `aniversarios.ts:334`, no contexto de paciente **sem conta** — `semConta` também para ler):
  "Mensagens de aniversário", "Você não quer mais receber mensagens de aniversário de {nutricionista}?" e "Confirmar" (form
  POST sem JS); "Pronto. Você não vai mais receber mensagens de aniversário." só com a retirada gravada; token que não
  confere ou titular anonimizado → "Este link não é válido.".
- Rota `POST /api/aniversario/sair/[token]` (`src/app/api/aniversario/sair/[token]/route.ts`): é a URL do
  `List-Unsubscribe`. Corpo `List-Unsubscribe=One-Click` → 200 sem corpo (também com o token que não confere: nada é
  revelado), 429 acima do limite; `origem=pagina` → 303 para a página com `?ok=1` ou `?erro=limite`; outro corpo → 400.
  `retirarPeloLink` (`aniversarios.ts:355`): limite **por token** (`aniversario-sair`, 10/h, só o HMAC no banco), consumido
  depois de o MAC conferir; trava o paciente e grava `retirou` de origem `link`; idempotente (`ja_retirada`). A pasta
  `src/app/api/aniversario` fica fora da guarda de mesma origem (`EXCLUIDAS`, `src/app/api/mesma-origem-rotas.test.ts:29`): o
  POST vem do provedor de e-mail, sem cookie.

### 5.12.11 LGPD, exportação e IA (RN-438, RN-439)

- Exportação (`montarDados`, `src/modules/pacientes/exportacao-job.ts`): `atendimentos[].retornoPrevistoEm` (`:526`); a
  seção nova `aniversario` com `{ evento, origem, forma, data }` (`:392`, `:594-599`, `:783`; nunca `registrado_por`), logo antes de
  `financeiro`; nos dois escopos. Consultas recusadas saem com `motivoCancelamento: null` (o motivo só vai na cancelada pelo
  paciente, `:723`). `aniversario` e `pedido_nao_confirmado` já iam em `lembretes`.
- Exclusão atendida: `cancelarFuturasPelaExclusao` cancela também os pedidos (§2.12.7). Anonimização: `anonimizarVencidos`
  chama `app_anonimizar_autorizacoes_aniversario` (`src/modules/pacientes/lgpd.ts:571`).
- IA: nada de locais, pedidos, retorno ou aniversário (guarda da §5.12.6).

### 5.12.12 Manual guiado, volta atrás e como estender

- Manual guiado: `/painel/agenda/solicitacoes` e `/painel/agenda/aniversariantes` entram no `padrao` do guia `agenda`
  (`src/modules/ajuda/conteudo.ts:237`); no PR 3, ainda na versão 2, sem passos sobre a fila, a chave, a lista ou a
  autorização, e o guia do atendimento sem "Retorno previsto (opcional)". Versões e passos entraram na T12 (#44, #62). As páginas novas fora do
  `/painel` (`/n/[slug]/pedido/[token]`, `/aniversario/sair/[token]`) não têm guia; o bloco do portal fica em Eu, já coberto.
  Rotas novas em `ROTAS_DO_PAINEL` (`e2e/painel-rotas.ts:101-102`).
- Volta atrás (`docs/operacao/agenda-2.md`, seções "PR 3 (pedidos)" e "PR 3 (previsão de retorno)"): com a chave ligada,
  desligar a chave e responder ou deixar vencer os pendentes antes de trocar a imagem (a do PR 2 agendaria lembretes e
  "consulta marcada" para o pedido, ninguém o venceria e o link de desistência da pessoa nova daria 404); conferir no banco
  (só leitura, com o OK do dono) `solicitada` e aguardando = 0. Com a imagem do PR 2, editar a data de um atendimento com
  previsão para depois dela dá 23514, e o `DETAIL` leva a linha (com `orientacoes_paciente`) ao log do banco. O runbook ainda
  não tem seção do aniversário (T10): na imagem do PR 2, as linhas `aniversario` e `pedido_nao_confirmado` pendentes viram
  `falhou`/`sem_modelo` (a de aniversário segue ocupando o ano do índice) e a página e a rota de saída dão 404 (#61).
- Como estender: escrita nova em `appointments` na sessão do paciente ou do público passa pelo gatilho do pedido (o status é
  do banco; leia-o do `RETURNING`); comparação nova de status de consulta exige decidir pela §4.3 e atualizar
  `status-guarda.test.ts`; trava nova na agenda respeita e-mail → tenant → paciente → consulta/pedido → notificações; o
  Plano 26 (recepção) refaz `app_appointments_regras_pedido` com o papel `recepcao` (manter esse ramo se o 23 mexer nela de
  novo) e pede `TIPOS_DA_AGENDA`/`FUNCOES_COM_PAPEL` para tipos e funções novos.

### 5.12.13 Divergências do Plano 23 (PR 3)

Spec e plano × código, conferido em `f0122aa`:

45. **Aniversariante de hoje depois das 9h.** A RN-432 diz `agendada_para` = agora; o código grava sempre as 09:00 do dia no
    fuso (já vencida, sai na próxima varredura): mesmo efeito para quem usa, sem cair no balde do ano seguinte do índice
    UTC (revisão da T10, M1).
46. **Motivos do aniversário ignorado.** A RN-431 cita `sem_autorizacao` e `paciente_inativo`; o código também usa
    `prazo_passado` (o dia passou com o worker parado) e `horario_silencioso` (a partir das 21h), e a nova tentativa que
    cruzaria o ano termina `falhou`/`virada_do_ano`.
47. **Aceite do termo no e-mail de paciente ativo.** A RN-424 descreve o aceite do termo só no cadastro novo; o código grava
    também quando o e-mail da pessoa nova já é de paciente ativo (`onConflictDoNothing`; revisão de normas da T7, M1).
48. **Rede da limpeza.** A RN-429 diz que o aguardando não é apagado pela idade; a rede apaga o aguardando nunca resolvido
    cujo horário passou há mais de 24 h (revisão da T7), para a frase do ponto de coleta valer se o vencimento falhar.
49. **Horário silencioso no "não confirmado".** A AG-D75 (no plano) adia para as 08:00 o aviso que cairia entre 21h e 8h; a
    RN-428 da spec não fala de horário.
50. **Janela de 12 h na remarcação.** Com a chave ligada, a oferta da remarcação pelo portal e pelo link também começa em
    antecedência + 12 h, embora a remarcação nasça `agendada` (leitura literal da AG-D41, nota da T6).
51. **Limite do GET do link de desistência.** A spec só diz que o GET não grava; o código tem um limite por IP próprio
    (`pedido-link-ip`, 30/h) para o GET, separado do POST (`ip`, 10/h) (revisão da T7, M3).
52. **Onde mora a chave e o número da aba.** O plano (T8) punha `salvarConfirmacaoDosPedidos` em `disponibilidade.ts` ou
    `locais.ts`; ficou em `solicitacoes.ts` (ciclo de imports). A spec pede o `count` "na transação da tela"; nas telas da
    agenda é uma transação curta própria (`abaDeSolicitacoes`); a fila usa o tamanho da lista.
53. **Pedido aguardando no portal.** O horário que cruza um aguardando dá "Esse horário não está mais disponível. Escolha
    outro." também em `agendarComoPaciente` (antes "acabou de ser ocupado"): o aguardando não é consulta (revisão da T6).
54. **"Em {n} semanas … convertida no fuso" (RN-430).** Conta da data do atendimento (já no fuso), sem relógio; aceita 1 a
    104 (o `min`/`max` do campo); 0 é recusado com a mensagem da RN-430.
55. **Nome social na saudação do WhatsApp.** O plano dizia "lido só no worker"; a lista do painel também o lê, por projeção,
    só para o `wa.me` (AG-D77, registrada).
56. **Respostas da rota de um clique.** A RN-434 fala em "200 sem corpo"; o código também responde 429 acima do limite, 400
    com outro corpo e 303 para o formulário da página.
57. **Ordem da seção `aniversario` no `dados.json`.** Fica antes de `financeiro` (o teste do Plano 20 exige `financeiro` por
    último); no tipo, no fim.
58. **Retirada pela nutricionista sem confirmação e prévia com "{primeiro nome}".** Escolhas da T10 para decidir: retirar é
    um botão direto (art. 8º, § 5º: retirar tem de ser fácil); a prévia não mostra o nome de cada paciente. Comp.
    **Resolvida pela AG-D80 (24/11/2026):** retirar continua sem confirmação, no painel e no portal (só a mensagem de que
    foi feito). A prévia com "{primeiro nome}" fica como está (fora da decisão).
59. **"Não confirmado" de horário passado.** Depois de uma parada longa do worker, o vencimento ainda manda o
    `pedido_nao_confirmado` de um horário que já passou (`avisarPaciente` não corta esse tipo). Decisão do dono pendente
    (revisão rls da T6). Comp. **Resolvida pela AG-D81 (PR 4):** o vencimento de horário passado só marca o estado, sem
    e-mail nem push, para o paciente e para a pessoa nova; o envio ignora o que sobrar (`prazo_passado`) (§5.13.4).
60. **Janela entre `carregarContexto` e `transport.send`.** A retirada gravada nesses milissegundos não impede o e-mail de
    aniversário daquele ano (§5.12.9). Registro.
61. **Runbook sem a volta atrás do aniversário.** `docs/operacao/agenda-2.md` cobre os pedidos e a previsão, não as linhas
    `aniversario` e `pedido_nao_confirmado` pendentes (na imagem do PR 2, `falhou`/`sem_modelo`) nem a página e a rota de
    saída (404). Pend. (Tarefa 12; [§6.12.6](06-worker-seguranca-operacao.md#6126-divergências-do-plano-23-pr-3), #12).
    **Resolvida no fechamento (T12):** seção "PR 3 (aniversariantes) — Volta atrás para a imagem do PR 2 (T10)" do runbook.
62. **Textos e manual guiado.** Textos novos fora da §6.2 à espera da tabela da T12 ("Responda em Solicitações", "Ver na
    agenda", "Desistir do pedido" no e-mail, "Responder em Solicitações", "Salvar configuração", "Cancelar", "Voltar",
    "Motivo (só você vê):", "ou", "Em quantas semanas", "Se preencher as semanas, elas valem no lugar da data.", "Abrir
    Aniversariantes", "Escolha como o paciente autorizou.", "Confirme que o paciente autorizou.", "Só paciente ativo pode
    autorizar mensagens de aniversário.", "Autorização registrada.", "Autorização retirada.", os nomes acessíveis e os
    singulares "1 paciente"/"1 marcado"); a ajuda do portal é provisória (AG-D78); os e-mails à pessoa nova e o "não
    confirmado" não citam o consultório (revisão de normas, T6 M4 e T7 M4, E-09); guias `agenda`, `horarios` e o do
    atendimento sem os passos novos. Pend. No fechamento (T12) os guias ganharam os passos (ver #44) e os textos foram
    listados para aprovação em `docs/superpowers/plans/2026-11-17-nutridebby-23-textos-para-aprovacao.md`, com as perguntas ao advogado (E-09); seguem pendentes a aprovação e o E-09.

## 5.13 Agenda 2: filtro de local fora da agenda e decisões do fechamento (Plano 23, PR 4)

Plano `docs/superpowers/plans/2026-11-17-nutridebby-23-agenda-2.md`, Tarefa 11 (P23-11, "Fase B"); spec
`docs/superpowers/specs/2026-11-17-nutridebby-23-agenda-2-design.md` (US-415, US-416, RN-436, RN-437, AG-D11, AG-D12) e as
decisões tomadas no fechamento, AG-D79 a AG-D82 (24/11/2026). Conferido no branch `plano-23-agenda-2` em `0ba8869e`, depois
do rebase sobre a `main` `96d6f94` (Plano 22, PR 2, e SUS-108). **Sem migration**, sem coluna nova em `patients`,
`patient_cadastro` ou `fin_lancamentos` (o local vem das consultas), sem rota nova e sem tela nova no `/painel`: só campos
em telas que já têm guia (`pacientes`, `financeiro`; as versões sobem na T12). Banco em
[§2.12](02-banco-de-dados.md#212-agenda-2-plano-23-migrations-0130-e-0131); worker em
[§6.13](06-worker-seguranca-operacao.md#613-agenda-2-fechamento-do-plano-pr-4-e-ag-d81).

### 5.13.1 As opções do filtro "Local" (AG-D79)

| Peça | Onde | Regra |
|---|---|---|
| `LocalDoFiltro`, `OpcoesDeLocal`, `UsoDoFiltro` | `src/modules/agenda/locais.ts:345-349` | Só `id` e `nome` (nunca a sala nem o endereço); `{ ativos, arquivados }`; o uso é `pacientes` ou `financeiro` |
| `locaisParaFiltro(ctx, uso)` / `locaisDoFiltro(tx, uso)` | `:359`, `:365` | Só a sessão `nutri` (`exigirNutri`); a segunda roda na transação de quem chama (as telas do Financeiro, RNF-301). Os ativos e, à parte, os arquivados **com histórico**: no uso `pacientes`, alguma consulta no local (qualquer situação); no `financeiro`, algum lançamento ligado a consulta do local. A ordem da agenda (`ORDEM`). Só lê: não cria os locais iniciais |
| `localDasOpcoes(opcoes, id)` | `:381` | O local pedido, se for um dos ativos ou dos arquivados da lista; senão `null` (o filtro é descartado) |
| `OpcoesDoFiltroDeLocal` | `src/components/opcoes-de-local.tsx:9` | As `<option>`: "Todos os locais" (valor vazio), os ativos, "Sem local" (só no Financeiro, valor `sem_local`) e o grupo `<optgroup label="Arquivados">`. Sem estado: serve à página do servidor e ao formulário cliente do CSV |
| Textos | `MSG_FILTRO_LOCAL`, `src/modules/agenda/constantes.ts:219` | "Local" e "Todos os locais" (os da agenda, `MSG_VISOES`), "Sem local", "Arquivados", "Local dos lançamentos", o recorte "Local: {nome}" (a forma da impressão) e "Escolha um local da lista." |

A RN-403 ("o arquivado some dos seletores") vale para os seletores de **marcação** (Nova consulta, Horários, portal,
página pública); os filtros de histórico trazem também os arquivados com histórico (AG-D79), senão quem deixou de atender
numa clínica perde o recorte do histórico dela, e "soma dos locais + Sem local = total" (RN-437) não fecha na tela.

### 5.13.2 Lista de pacientes (US-415, RN-436, AG-D11)

- `FiltroDaLista.localId` (`src/modules/pacientes/pacientes.ts:255`), no ponto de extensão do Plano 18 (D11).
  `filtroDaUrl` (`:276`) lê `?local=` só no formato de id (`idValido`, `:291`); vazio, fora do formato ou repetido fica de
  fora.
- `listarPacientes` (`:303`): id fora do formato → lista vazia (`:305`, como a etiqueta); com o local, um `exists` em
  `appointments` do mesmo tenant e paciente, no local, com `status not in ('cancelada', 'solicitada')` (`:310-316`: a
  consulta cancelada e o pedido ainda não aceito não ligam o paciente ao local), pelo índice `appointments_local_idx`. Sem
  `auditRead`: nome e local, como a agenda (RN-414).
- Tela `/painel/pacientes` (`src/app/painel/pacientes/page.tsx:34-36`): lê as opções (`locaisParaFiltro(ctx,
  'pacientes')`) e descarta o local pedido que não é uma delas (lista sem filtro). Select "Local" (`id="local"`, `:98`),
  sem "Sem local", com o grupo "Arquivados"; combina com a aba, a busca, a etiqueta e a ordem. O local vai nas abas
  (`urlDaLista`, `src/app/painel/pacientes/valores.ts:147`) e nos campos ocultos do menu da linha (`CamposDaLista.local`,
  `textos.ts`; `arquivarDaListaAction`/`reativarDaListaAction` passam `local` a `filtroDaUrl`,
  `src/app/painel/pacientes/actions.ts:93`). Com o local, o vazio é o genérico (`MSG_LISTA.vazio`), não o de Inativos.
  O select encolhe a 360 px (`w-full sm:w-auto sm:max-w-xs`): o nome do local tem até 60 caracteres.

### 5.13.3 Financeiro: Lançamentos, Relatórios e CSV (US-416, RN-437, AG-D12)

- `SEM_LOCAL = 'sem_local'` (`src/modules/financeiro/tipos.ts:52`) e `FiltrosLista.localId` (`:63`).
- `filtroDeLocal(localId)` (`src/modules/financeiro/lancamentos.ts:401`): um local → os lançamentos cuja consulta
  (`appointment_id → appointments.local_id`, no tenant do lançamento) é do local; `SEM_LOCAL` → o resto (sem consulta, ou
  de consulta sem local, anterior aos locais); outro valor → sem filtro. A situação da consulta não entra (o lançamento é da
  consulta, seja qual for a situação dela). Usado só na lista (`listaNaTransacao`, `:450`), nos 12 meses
  (`dozeMesesNaTransacao`, `src/modules/financeiro/resumo.ts:221`; `entradasESaidas12Meses`, `:214`, com `filtro.localId`)
  e no CSV; nunca no Resumo, no saldo nem no fluxo de caixa.
- `localEscolhido(opcoes, localId)` (`src/modules/financeiro/telas.ts:55`): `sem_local` → `{ id: 'sem_local', nome: "Sem
  local" }`; senão `localDasOpcoes`. `telaDeLancamentos` (`:66`) e `telaDeRelatorios` (`:209`, agora com `pedido: { ano,
  localId }`) leem as opções na mesma transação (`locaisDoFiltro(tx, 'financeiro')`, `:75`, `:230`), descartam o pedido fora
  delas e devolvem `locais` e `local` (o aplicado).
- **Lançamentos:** `?local=` (`src/app/painel/financeiro/lancamentos/url.ts`: só `sem_local` ou um id no formato); select
  "Local" com "Sem local" (`filtros.tsx:105`); os links e o select usam o local aplicado (`page.tsx:63-64`).
- **Relatórios:** select "Local" (`src/app/painel/financeiro/relatorios/page.tsx:82`) que recorta só "Entradas e saídas nos
  últimos 12 meses", com a linha "Local: {nome ou Todos os locais}" (`:125`); o "Fluxo de caixa do ano" diz "Local: Todos
  os locais" (`:116`), como o Resumo (`src/app/painel/financeiro/page.tsx:69`).
- **CSV dos lançamentos:** seletor próprio "Local dos lançamentos" (`id="csv-local"`,
  `src/app/painel/financeiro/relatorios/baixar-csv.tsx:87-91`; o da página continua "Local", para não haver dois "Local"
  na mesma tela), que começa no local escolhido em Relatórios. A rota
  (`src/app/api/painel/financeiro/lancamentos.csv/route.ts:26-37`) aceita `local` = id no formato ou `sem_local`; o resto
  volta com 303 para Relatórios `?erro=local`. `exportarLancamentosCsv` (`src/modules/financeiro/exportacao.ts:39`) recusa,
  **antes de ler**, o local que não é "Sem local" nem uma das opções (`LocalDoFiltroInvalidoError`,
  `src/modules/financeiro/erros.ts:42`; `exportacao.ts:54`: outro consultório, arquivado sem lançamento, desconhecido) e
  devolve `{ csv, local }`; o `exportar` da RN-321 não muda. Em Relatórios, `?erro=local` mostra "Escolha um local da
  lista." com `role="alert"`, ligado ao seletor por `aria-describedby`, `aria-invalid` e o foco nele (`baixar-csv.tsx:61`).
- **Nome do arquivo** (`sufixoDoLocal`, `src/app/api/painel/financeiro/navegacao.ts:82`): `lancamentos-<de>-a-<ate>.csv`
  ganha `-sem-local` ou `-local-<nome>` (ASCII minúsculo, só letras, dígitos e hífens, até 24 caracteres; nome sem nenhum
  desses → os 8 primeiros caracteres do id). Nunca texto do usuário cru no `content-disposition`.
- Auditoria: nada novo. O filtro por local não é a lista de um paciente identificado (RN-318): sem `auditRead`.

### 5.13.4 Decisões AG-D79 a AG-D82

| Decisão | O que vale | Onde no código |
|---|---|---|
| AG-D79 (Sessão C, revisão da T11) | Os filtros de histórico listam também os arquivados com histórico, à parte (§5.13.1) | `locaisDoFiltro`, `OpcoesDoFiltroDeLocal`; Pacientes, Lançamentos, Relatórios e o CSV |
| AG-D80 (orquestradora, com a autonomia do dono) | "Retirar autorização" do aniversário age na hora, sem diálogo de confirmação, no painel e no portal (LGPD art. 8º, § 5º: revogar tão fácil quanto autorizar). Sem mudança de código: já era assim. Resolve a #58 | Painel: `retirarAction` (`src/app/painel/agenda/aniversariantes/actions.ts:59`, volta com "Autorização retirada."); portal: `retirarAniversarioAction` (`src/app/p/(portal)/perfil/actions.ts:120`); ambos chamam `retirarAutorizacao` (`src/modules/agenda/aniversarios.ts:289`) |
| AG-D81 (orquestradora) | Sem aviso "não confirmado" para horário que já passou: depois de uma parada longa do worker, o vencimento só marca o estado (`cancelada`/`pedido_vencido`, ou `resolvido_em`/`vencido` da pessoa nova), sem e-mail nem push; vale também quando a saída adiada às 08:00 (AG-D75) cairia depois do horário pedido. O envio ignora o que sobrar (`prazo_passado`). Resolve a #59 | `vencerSolicitacoes` (`src/modules/agenda/solicitacoes.ts:358-362`), `resolverPedidoPublico` (`:190`, `:192-193`, `:197-198`), `motivoParaIgnorar` (`src/modules/notificacoes/enviar.ts:79-82`); §6.13 |
| AG-D82 (orquestradora) | O gatilho `appointments_link_da_sala` continua copiando a sala do local na consulta de origem `paciente` (impede link vindo do paciente); no "Alterar" dessa consulta num local online com sala, o "Link da chamada" fica **só leitura** com "Sala fixa do local", sem `name` (nada a enviar), em vez de aceitar um link que o banco troca. Trocar para outro local volta ao campo normal. Sem migration. Resolve a #42 | `ConsultaForm` com `doPaciente` (`src/app/painel/agenda/consulta-form.tsx:24`, `:77-79`), passado por `consultas/[id]/page.tsx:150` (`c.origem === 'paciente'`); `MSG_LOCAIS.salaFixaDoLocal` (`src/modules/agenda/constantes.ts:123`) |

### 5.13.5 SUS-108 nos formulários do Plano 23

A `main` (PR #71) trouxe `semResetAutomatico` (`src/lib/form-sem-reset.ts`) e a guarda `src/app/formularios-reset.test.ts`:
o React 19 chama `form.reset()` depois de toda action de `<form action>`, e o `<select value>` e o rádio ou a caixa
`checked` controlados voltam ao valor da montagem. No rebase (`0ba8869e`), os rádios do Plano 23 que vivem em formulário
com action passaram a `defaultChecked` (o estado continua no `onChange`): o local em `SeletorHorarios`
(`src/components/seletor-horarios.tsx:33`, portal, página pública e link) e o "Tipo" de `local-form.tsx` (`:35`), os dois em
`CORRIGIDOS` da guarda (`formularios-reset.test.ts:120-121`, no lugar de `acoes.tsx` e do `agendar-form` do portal, cujo
rádio de modalidade saiu na T4). As caixas de `aniversariantes/selecao.tsx` ficam em `EXCECOES` (`:36`): estão fora de
qualquer `<form action>` e o estado é a fonte ("Selecionar todos", "Limpar seleção").

### 5.13.6 Testes e E2E

- Pacientes: `src/modules/pacientes/pacientes.test.ts:343` (só consultas fora de `cancelada`/`solicitada`; com aba, busca
  e etiqueta; outro consultório ou id inválido → vazio, sem leitura auditada; `filtroDaUrl`),
  `src/app/painel/pacientes/page.test.ts:154` (o select com o grupo "Arquivados"), `actions.test.ts:150` (o `local` do
  campo oculto volta).
- Financeiro: `src/modules/financeiro/lancamentos.test.ts:526` (lista e CSV por local e "Sem local"; AG-D79: as opções e a
  recusa do CSV, `:599`, `:610`); `resumo-propriedade.test.ts:262` (propriedade RN-437: soma dos locais + "Sem local" =
  total sem filtro, em Lançamentos, no CSV e nos 12 meses); `src/app/painel/financeiro/relatorios/page.test.ts` (os dois
  seletores, o recorte e o alerta de `?erro=local`); `src/app/api/painel/financeiro/csv.test.ts` (o nome do arquivo e o 303).
- AG-D81: `src/modules/agenda/solicitacoes.test.ts:310`, `:323` e `src/modules/agenda/pedido-publico.test.ts:249`, `:260`.
  AG-D82: `src/app/painel/agenda/consulta-form.test.ts:29` (teste de componente).
- E2E: `e2e/agenda-2.spec.ts:240` ("Local" na lista de pacientes, com a busca e a aba) e `e2e/financeiro.spec.ts:173`
  (Lançamentos e Relatórios, com a cobrança da consulta no local e o fluxo em "Todos os locais").

### 5.13.7 Volta atrás e como estender

- **Manual guiado (T12, `34a2b871`; `src/modules/ajuda/conteudo.ts`, `portal.ts`):** cada guia sobe uma vez no plano,
  sobre a versão da `main` (`58904ef`; `agenda` e `horarios` sobre as do PR 2): `pacientes` v3 (o filtro "Local"),
  `prontuario` v5 ("Retorno previsto (opcional)" e a seção "Consultas"), `agenda` v4 (`:237`: Dia, Semana, Mês ou Lista, local na Nova consulta, filtros, legenda, abas, Solicitações
  e Aniversariantes, as duas com a ressalva "se você ligar 'Confirmar os pedidos antes de marcar' em Horários"),
  `horarios` v3 (o local de cada regra e a chave), `configuracoes` v10 (AG-D55) e `financeiro` v2 (o filtro de local); o
  guia do portal v5 (o local na marcação, só com mais de um local, o pedido que espera a confirmação e a mensagem de
  aniversário em Eu). `boas-vindas` (v5) e `relatorios` (v1), do Plano 26, não mudam (o teste das versões os fixa).
  `/painel/agenda/imprimir` em `SEM_AJUDA` (`src/modules/ajuda/conteudo.test.ts:25`); `locais`, `solicitacoes` e
  `aniversariantes` no `padrao` do guia `agenda`. Toda tela nova do `/painel` do Plano 23 tem guia ou está em `SEM_AJUDA`.
- `docs/operacao/agenda-2.md`, "PR 4 (filtro de local em Pacientes e no Financeiro) — Volta atrás (T11)": o PR 4 só lê;
  voltar é trocar a imagem pela do PR 3 (somem os seletores; o `?local=` salvo é ignorado).
- Filtro de local numa tela nova de histórico: `locaisParaFiltro`/`locaisDoFiltro` com um `UsoDoFiltro` novo (o histórico
  que faz o arquivado aparecer), `OpcoesDoFiltroDeLocal` e o descarte do pedido fora das opções na tela. Nunca ler
  `locais_atendimento` fora da sessão `nutri` (a sala é `staff_only`; o paciente e o público só pelas projeções).

### 5.13.8 Divergências do Plano 23 (PR 4)

Spec e plano × código, conferido em `0ba8869e`:

63. **Arquivado só com consulta cancelada.** No uso `pacientes`, o arquivado entra em "Arquivados" com **qualquer**
    consulta no local (`locaisDoFiltro`), mas o filtro só conta consultas fora de `cancelada` e `solicitada`: o local
    arquivado que só teve consulta cancelada ou pedido aparece na lista e dá a lista vazia. Doc.
64. **Comentário de `avisarPaciente`.** Ainda diz que o `pedido_nao_confirmado` sai "inclusive de horário que já passou"
    (`src/modules/notificacoes/agendar.ts:118-119`, `:130`); desde a AG-D81 o vencimento não cria a linha nesse caso e o
    envio a ignora. Doc (comentário).
65. **Textos fora da §6.2.** "Arquivados", "Local dos lançamentos", "Escolha um local da lista.", "Sala fixa do local" e o
    recorte "Local: …" em Relatórios e no Resumo (a forma da impressão). Pend.: listados para aprovação do dono e da Debby
    em `docs/superpowers/plans/2026-11-17-nutridebby-23-textos-para-aprovacao.md` (T12), com os textos fora da §6.2 dos PRs 2 e 3 (#39, #62).
66. **E2E de Pacientes.** O plano (T11) pedia `e2e/pacientes.spec.ts`; o caso ficou em `e2e/agenda-2.spec.ts:240`. Doc.
67. **RN-403 × AG-D79.** A RN-403 diz que o local arquivado some dos seletores; os filtros de histórico o mostram, à parte
    (decisão registrada no plano e na spec). Reg.

---

## 5.14 Mensagens e recados (Plano 25, PR 2)

Conversa por mensagens entre a nutricionista e o paciente, no painel (`/painel/mensagens`) e no app (`/p/mensagens`),
depois que a nutricionista libera a conversa com o registro do TCLE de telenutrição (PD-90, sem anexos). Conferido no
branch `plano-25-chat-recados` em `fdeefa0` (Tarefas 2 a 7 do PR 2, com a fundação do PR 1 ainda no mesmo branch; base
`main` `5cebcd0`), em 23/11/2026, contra a spec `docs/superpowers/specs/2026-11-17-nutridebby-25-chat-recados-design.md`
**v0.4** (decisões CH-D1 a CH-D48 e CH-D70 a CH-D77) e o plano `docs/superpowers/plans/2026-11-17-nutridebby-25-chat-recados.md`
(CH-D49 a CH-D69). Runbook do dono e volta atrás: [`docs/operacao/mensagens.md`](../operacao/mensagens.md) (§2, "PR 2").

O PR 2 **não tem migration**: usa as sete tabelas, os gatilhos e as funções do PR 1, nas migrations
`0132_mensagens` / `0133_rls_mensagens` (em produção desde 24/11/2026, #70, `c5a4050`), descritas em [§2.5.14](02-banco-de-dados.md#2514-mensagens-e-recados-mensagensts-plano-25). O PR 3
(anexos, foto do paciente, fila `chat-anexo`, varredura e ZIP; "Responder na conversa"; recados) está em §5.14.12 a
§5.14.17; para o PR 4, o recado por local de atendimento (só com o Plano 23 PR 2 na `main`).

Plano 25, PR 3 (Tarefas 8a, 8b, 9 e 10; conferido no branch `plano-25-pr3` em `c6cd334e`, 24/11/2026, sobre o PR 2 em
`714014c`; PR 1 já na `main`, #70, com as migrations `0132_mensagens` e `0133_rls_mensagens` com esses números): **sem
migration** (§9.9 da spec); usa os tipos de arquivo `chat_anexo`/`chat_anexo_original`, a resolução `respondida` e as
políticas que o PR 1 já criou. Decisões novas CH-D78 a CH-D83. Runbook e volta atrás: §3 de
[`docs/operacao/mensagens.md`](../operacao/mensagens.md) (3.1 anexos, 3.2 fotos e varredura, 3.3 dúvida, 3.4 recados, cada
uma com "Volta atrás").

**Sem tempo real.** O conteúdo vem sempre do render do servidor, com `auditRead`; o navegador só pergunta "há novas?"
(contagem) a cada 15 s na conversa aberta e o número do menu a cada 60 s. Marcador de leitura e cursores pelo **id** da
mensagem, resolvidos no SQL (CH-D40, CH-D72).

### 5.14.1 Peças

| Arquivo | O que faz |
|---|---|
| `src/modules/mensagens/constantes.ts` | Puro (sem banco; o cliente importa): `MSG_MENSAGENS`, `MSG_RECADOS`, `MSG_PORTAL_MENSAGENS` (textos da §6.2), limites (`TEXTO_MAX` 2.000, `LIMITE_MENSAGENS_HORA` 30, `LIMITE_MENSAGENS_DIA` 200, `MENSAGENS_POR_PAGINA` 50, `MAX_FAIXAS_POR_DIA` 3, `JANELA_AVISO_NUTRI_MS` 2 h, `ATRASO_EMAIL_PACIENTE_MS` 30 min, `SITUACAO_INTERVALO_MS` 15 s, `SITUACAO_INTERVALO_OCIOSO_MS` 60 s depois de `SITUACAO_OCIOSO_APOS_MS` 5 min, `CONTADOR_INTERVALO_MS` 60 s), `RISCO_DO_TEXTO_FIXO`, `SOCORRO_DO_RISCO`, `SOCORRO_NA_RECUSA` (CH-D77), `OPCOES_FORMA_TCLE`, `ROTULO_FORMA_TCLE`, `TEXTOS_AVISO`, `ERROS_DO_UPLOAD_PAINEL`/`_PORTAL` com `erroDoUpload` (códigos fechados do `?erro=`) e `rotuloDoQuando` ("agora", "há {n} min", "há {n} h", "ontem", "{dd/mm}", "{dd/mm/aaaa}", no fuso do consultório) |
| `sessao.ts` | `exigirNutri` e `exigirPacienteComConta`: conferem o papel **antes** de abrir a transação (RN-440) |
| `conversa.ts` | `liberarConversa`, `pausarConversa`, `retomarConversa`, `conversaNoPainel`, `minhaConversa`, `marcarLida`, `situacao` e `mensagensNaFaixa`; no PR 3, `conversaLiberadaNaTransacao` (`:101`, injetada pela tela da dúvida em `abrirDuvida`) |
| `envio.ts` | `enviarComoNutri`, `enviarComoPaciente` e `avisoNoHorario` (puro); no PR 3, `textoDoEnvio` exportada, `conferirEnvioDaNutri` (`:77`), `responderDuvidaPelaConversa` (`:144`) e o envio do paciente em duas fases, `conferirDoPaciente` (`:220`) e `gravarDoPaciente` (`:266`) |
| `caixa.ts` | `caixaDeMensagens`, `contadorDeMensagens` e `pacientesParaNovaConversa` (CH-D66) |
| `avisos.ts` | `quandoAvisar` (puro), `avisarPaciente` e `avisarNutriDeMensagem`; no PR 3, `avisarPacientesDoRecado` (`:62`, em lote) |
| `anexos.ts` (PR 3) | `nomeDoAnexo` (puro), `salvarAnexoDaNutri`, `salvarFotoDoPaciente`, `caminhoDoAnexo` e `anexosEmProcessamento` (§5.14.12) |
| `anexo-job.ts` (PR 3, só worker) | `converterAnexo`: o job `chat-anexo` (§5.14.12) |
| `varredura.ts` (PR 3, só worker) | `varrerAnexosDoChat`: a fila `expirar-chat-anexo` (§5.14.13) |
| `recados.ts` (PR 3) | `validarRecado` (puro), `alcanceDoRecado`, `enviarRecado` e `listarRecados` (§5.14.15) |
| `texto.ts` (PR 3) | `textoDoFormulario` (puro; §5.14.16) |
| `src/components/mensagens/` (PR 3) | `envio-de-arquivo.ts` (`enviarArquivo`, `arquivoDoFormulario`: o `fetch` do anexo e da foto com `?js=1`), `processamento.ts` (`acompanharProcessamento`) e `atualizar-ao-processar.tsx` (`AtualizarAoProcessar`) |
| `horario.ts` | `validarFaixas`, `dentroDoHorario` e `resumoDoHorario` (puros), `lerConfiguracao`, `salvarConfiguracao` e `horarioParaPaciente` |
| `lgpd.ts` | `mensagensParaExportacao`, `apagarConversaDoTitular`, `anexosDeChatRestantes` e `apagarConversasDosAnonimizados` ([§4.2.13](04-modulos-clinicos.md#4213-mensagens-na-ficha-e-no-titular-plano-25-pr-2)) |
| `src/components/mensagens/` | Peças de cliente dos dois lados: `situacao.ts` (`acompanharSituacao`, `primeiraNovaDepois`, `lidaMaisAdiante`), `leitura.tsx` (`ProvedorDaLeitura`, `EstadoDaMinha`: "Enviada"/"Lida"), `rede.ts` (`seguraFalhaDeRede`: a Server Action que falha por rede vira estado do formulário, com o texto de volta) e `rolagem.ts` |
| `src/modules/ficha/secoes/mensagens.ts` | Seção "Mensagens" do Início da ficha ([§4.2.13](04-modulos-clinicos.md#4213-mensagens-na-ficha-e-no-titular-plano-25-pr-2)) |

O módulo de Mensagens importa de `src/modules/ia` só `nutri-paciente/sinais-risco.ts` e, desde o PR 3, `nutri-paciente/duvidas.ts` (`pacienteDaDuvida`, `travarDuvidaParaResponder`, `marcarRespondida`, para "Responder na conversa"), e
nada alcançável a partir de `src/modules/ia/**` importa o módulo nem cita `chat_mensagens`/`recados` (RN-469; guarda em
`src/modules/mensagens/guardas.test.ts`, [§7.4.3](07-testes-qualidade-e-processo.md#743-guardas-de-código-leitura-do-fonte)).

### 5.14.2 Liberação (TCLE), pausa e retomada (US-440, US-450; RN-441, RN-442, RN-475; CH-D3, CH-D39, CH-D74, CH-D75)

- **Liberar** (`liberarConversa`, `src/modules/mensagens/conversa.ts:113`): só a sessão `nutri`; a forma do TCLE tem de
  ser `termo_assinado` ou `aceite_escrito` (sem a forma verbal, que não deixa o comprovante, CH-D3) e a confirmação
  `true` — senão `Error` (o formulário não produz outra coisa). Na transação: o titular `FOR SHARE`; devolve
  `titular_inativo` (arquivado, bloqueado ou anonimizado), `ja_liberada` ou `sem_carimbo` (consultório sem
  `tenants.nome_profissional` ou sem `tenants.crn`, RN-475) sem gravar nada. Grava por `INSERT … ON CONFLICT (tenant_id,
  patient_id) DO UPDATE … WHERE chat_conversas.liberada_em IS NULL` (a conversa pode já existir, nascida de um recado;
  duas liberações ao mesmo tempo: a segunda volta `ja_liberada`). O gatilho `chat_conversas_regras` grava `liberada_em`
  com `clock_timestamp()` e copia `liberada_nome`/`liberada_crn` de `tenants` (CH-D74); o ato vai ao Histórico por
  `recordAudit` (`chat_liberacao`, "Liberou a conversa por mensagens").
- **Pausar** (`pausarConversa`, `:163`): o titular `FOR UPDATE` e depois a conversa `FOR NO KEY UPDATE` (ordem da RN-447);
  `nao_liberada`, `ja_pausada`, `titular_inativo` ou `sem_carimbo` (CH-D74/CH-D75: a pausa também guarda nome e CRN). O
  gatilho grava `pausada_em`, `pausada_nome` e `pausada_crn`; `recordAudit` de `chat_pausa`. Pausada, nem paciente nem
  nutricionista enviam mensagem individual; a liberação não se desfaz.
- **Retomar** (`retomarConversa`, `:188`): sem novo TCLE; o gatilho anula o carimbo da pausa; `recordAudit` de
  `chat_retomada`.
- **Telas** (`src/app/painel/mensagens/[patientId]/actions.ts`): `liberarAction`, `pausarAction` e `retomarAction`, com
  `requireNutri` e `revalidatePath('/painel', 'layout')`; o retorno é `?ok=liberada|pausada|retomada` ou `?erro=retomar`
  (códigos fechados, com o marcador `r` para a região viva reanunciar). Os diálogos de liberar e de pausar usam o
  `Dialogo` compartilhado (`src/components/dialogo.tsx`, interface do Plano 22), nunca `window.confirm`. Textos exatos em
  `MSG_MENSAGENS.liberacao` e `MSG_MENSAGENS.pausa`: o diálogo de liberação mostra o texto da RN-441, o aviso do
  e-Nutricionista, "Como o paciente (ou o responsável legal) concordou?" e a confirmação; sem carimbo, "Para liberar a
  conversa, preencha seu nome e seu CRN em Configurações." / "Para pausar a conversa, preencha seu nome e seu CRN em
  Configurações." com o link ao Perfil; erro inesperado de cada ato com texto próprio (CH-D75).

### 5.14.3 Envio, limites e sinal de risco (US-441, US-443; RN-443, RN-444, RN-447, RN-449; CH-D72, CH-D77)

- **Texto** (`textoDoEnvio`, `envio.ts:54`): sem o caractere NUL (desde o PR 3, também sem surrogate sem par e com o `\r\n` como `\n`: `textoDoFormulario`, §5.14.16), sem espaços nas pontas, de 1 a 2.000 caracteres
  contados como o Postgres conta (pontos de código, como o CHECK `chat_mensagens_texto_tamanho`). Vazio ou longo volta
  como erro antes da transação.
- **Nutricionista** (`enviarComoNutri`, `envio.ts:98`; as conferências em `conferirEnvioDaNutri`, `:77`): titular `FOR SHARE`, conversa `FOR NO KEY UPDATE` (serializa com
  a pausa e com outra nutricionista sem segurar o `FOR KEY SHARE` que o INSERT do paciente e o marcador tomam pela FK);
  erro `conversa` (titular inativo, conversa não liberada ou pausada) ou `carimbo`. O gatilho grava `autor_nome`,
  `autor_crn` (de `tenants`) e `criada_em` (`clock_timestamp()`); `avisarPaciente` roda na mesma transação (§5.14.7).
- **Paciente** (`enviarComoPaciente`, `:291` → `conferirDoPaciente`, `:220`, e `gravarDoPaciente`, `:266` — as duas fases separadas no PR 3 para a foto, §5.14.12): paciente `FOR UPDATE`; conversa liberada e
  não pausada; os limites de 30 mensagens na última hora e 200 no dia (no fuso do consultório) contados **no banco**
  (CTE `materialized` com o limite inferior pronto, para o índice da conversa ler só a janela); `detectarRisco` grava o
  risco pelo texto fixo (`RISCO_DO_TEXTO_FIXO`: `emergencia`, `sintoma_agudo`, `transtorno_alimentar`); depois
  `app_chat_aviso_nutri_devido` **antes do INSERT e em todo envio gravado** (CH-D72: o `FOR UPDATE` dela, com a trava do
  paciente, serializa os envios, e a ordem de `criada_em` segue a ordem de commit), o INSERT e o e-mail à nutricionista.
  A resposta tem sempre as mesmas chaves (nunca diz se o e-mail saiu, CH-D70). Recusado por "muitas" com sinal de risco
  no texto, devolve o `textoFixo` mesmo sem gravar.
- **Socorro** (`src/app/p/(portal)/mensagens/socorro.tsx`): com a mensagem gravada, `SOCORRO_DO_RISCO` logo abaixo dela
  (recebe o foco); em **qualquer** recusa (muitas, pausada no meio, texto longo, erro inesperado, rede caída), o socorro
  aparece junto ao campo, calculado no aparelho pelo texto recusado (`detectarRisco` é puro), com `SOCORRO_NA_RECUSA` —
  que nunca diz "enviada" (CH-D77). Os números viram links `tel:` (`ComTelefones`, o mesmo da IA Nutri).
- **Server Actions** (`enviarAction` no painel, `enviarMensagemAction` no portal): erro do módulo com o texto da §6.2 e o
  texto escrito de volta; erro inesperado → "Não foi possível enviar. Tente de novo." e log só com nome, SQLSTATE e ids
  (RN-470). Sem JS (o campo não manda `js=1`), o sucesso volta pelo redirect POST → GET. O campo é `textarea`: Enter
  quebra a linha, nada é enviado sozinho.

### 5.14.4 Leitura, "Lida" e cursores (RN-446, RN-448, RN-452, RN-453; CH-D40, CH-D72)

- **Abrir lê e audita.** `conversaNoPainel` (`conversa.ts:341`) e `minhaConversa` (`:367`) devolvem o estado, as últimas
  50 mensagens (ou as 50 antes de `?antes=`) e o "Lida", e gravam **um** `auditRead` (entidade `chat`, o `patient_id`
  da linha lida, nunca o da URL) por render; depois, `marcarLida` (`:240`) avança o marcador do lado que leu até a
  `criada_em` da **última mensagem do outro lado** que a tela carregou — lida no SQL pelo id, com o tenant, o paciente da
  conversa aberta e o autor do outro lado (a própria mensagem nunca move o marcador; id de outra conversa não grava nada).
  O upsert usa `greatest`; o gatilho `chat_leituras_regras` corta no relógio do banco e nunca recua. Nenhum `Date` do JS
  vira filtro de `criada_em`.
- **Cursores.** `?antes=` e `depois` são ids resolvidos como `(criada_em, id)` no SQL com `tenant_id` e `patient_id`;
  id que não é uuid ou de outra conversa → lista vazia ou contagem 0. "Ver mensagens anteriores" é um link sem prefetch.
- **"Lida"** (pela ordem, /code-review do PR 2): cada mensagem da tela leva `lida` — própria (no painel, da usuária da
  sessão; a de outra nutricionista não conta) e com `criada_em` até o `lida_ate` do outro lado, comparado no SQL. O render
  manda a última própria lida **da tela** (`ultimaLidaNaTela`, `:322`), o que vale também na página `?antes=` quando a
  última lida é mais nova que tudo nela; a consulta de situação manda a última própria lida até `depois` (`ultimaLidaAte`,
  `:402`). A tela mostra "Lida" nessa e "Enviada" nas próprias depois dela (`EstadoDaMinha`); o valor da consulta só avança
  o do render (`lidaMaisAdiante`).
- **"Há novas?"** (`situacao`, `:422`): só `{ novas, ultimaLida }`, sem `auditRead`, sem texto, sem mexer no marcador;
  no portal o paciente vem da sessão e o `patientId` recebido é ignorado. Rotas `GET /api/painel/mensagens/situacao`
  (`requireApiNutri(req, { renovar: false })`) e `GET /api/p/mensagens/situacao` (`requireApiPaciente`), com
  `Cache-Control: no-store`. No navegador, `acompanharSituacao` (`src/components/mensagens/situacao.ts`) consulta a cada
  15 s com a aba visível, a cada 60 s depois de 5 min sem interação, e nada com a aba escondida ou sem rede; com novas,
  a região viva diz "Nova mensagem de {primeiro nome}." (painel) ou "Nova mensagem da sua nutricionista." (portal) e
  "Mostrar novas mensagens" refaz a página (o conteúdo só vem do render), com o foco na primeira nova.
- **Risco residual aceito (CH-D72):** a cópia de recado (PR 3) contra uma mensagem individual da nutricionista
  commitada antes, e duas nutricionistas escrevendo ao mesmo paciente quase ao mesmo tempo — o "Lida" pode sair errado
  numa janela curta, mas nada vaza.

### 5.14.5 Caixa, contador do menu e "Nova conversa" (US-442; RN-453, RN-459, RN-463; CH-D42, CH-D43, CH-D66)

- **Caixa** (`caixaDeMensagens`, `caixa.ts:48`): uma consulta; só as conversas **liberadas ou com mensagem individual**
  (a que só tem recados se acompanha em "Recados", CH-D42), com o nome de registro, o quando e o tipo da última mensagem
  ("Mensagem do paciente", "Você enviou", "Imagem", "Arquivo PDF", "Recado"), as não lidas (mensagens do paciente
  depois do marcador `consultorio`) e o selo "Sinal de risco" se alguma não lida tem risco. Ordem: risco não lido,
  depois a mais recente; 50 por página ("Mostrar mais", `?pagina=`); filtro `todas`/`nao-lidas`; busca com o critério de
  `listarPacientes` (sem acento, nome, nome social ou e-mail; `%`, `_` e `\` literais). O marcador entra numa subconsulta
  cercada por `offset 0` (`MARCADOR_DO_CONSULTORIO`): achatada, a RLS de `chat_mensagens` não deixaria a comparação usar
  o índice `(tenant_id, patient_id, criada_em, id)`.
- **Contador** (`contadorDeMensagens`, `:106`): conversas com mensagem do paciente não lida. O item "Mensagens" do menu
  mostra **esse número + `contadorDeDuvidas`** (dúvidas abertas da IA Nutri): no `layout.tsx` do painel (`:38`, a cada
  render) e pela consulta de 60 s (`useContadorDeMensagens`, `src/app/painel/contador-de-mensagens.tsx:97`, a
  `GET /api/painel/mensagens/contador`, só `{ n }`), porque o layout não refaz na navegação pelo cliente (CH-D43). Com
  número, o link ganha o `aria-label` "Mensagens, {n} não lidas" / "Mensagens, 1 não lida".
- **"Nova conversa"** (`pacientesParaNovaConversa`, `:128`): titulares `ativo` não anonimizados, com ou sem conversa, em
  ordem alfabética do nome de registro, com a mesma busca, 50 por página; só id, nome e se tem conta ("Sem acesso ao
  app").
- Nenhuma dessas leituras chama `auditRead` nem devolve texto de mensagem (teste das chaves em `caixa.test.ts`): abrir a
  conversa é que lê.

### 5.14.6 Horário de atendimento por mensagens (US-446; RN-451, RN-472; CH-D70, CH-D73, CH-D76)

- `chat_configuracoes.horario_ativo` e as faixas de `chat_horarios` (minutos do dia no fuso do consultório, de 15 em 15,
  fim `1440` = "24:00", até 3 por dia, sem sobrepor — `validarFaixas`, `horario.ts:36`, e o `EXCLUDE`
  `chat_horarios_sem_sobreposicao` como rede). A preferência do e-mail à nutricionista (`aviso_email`) fica em
  `chat_avisos_nutri`, só da equipe (CH-D70). Sem linha, os padrões: horário desligado, aviso ligado, sem faixas.
- `salvarConfiguracao` (`:141`): faixas validadas antes da transação; cria e trava a linha da configuração (`FOR
  UPDATE`), apaga e regrava as faixas e faz o upsert do aviso sem tocar em `aviso_nutri_em`. Entrada que o `<select>` não
  produz é adulteração (`Error`).
- **Só informa.** O horário nunca impede o envio. No app, aparece só com o envio aberto (`podeEnviar`) e o horário ligado:
  "Horário de atendimento por mensagens: {resumo}." (`resumoDoHorario`, `:96`: "segunda a sexta, 9h às 12h e 14h às
  18h"), "Sua nutricionista ainda não definiu o horário de atendimento por mensagens." sem faixas e, fora das faixas,
  "Agora é fora do horário de atendimento por mensagens. Sua mensagem fica guardada e será lida quando sua nutricionista
  voltar ao atendimento por mensagens." — sem prometer prazo de leitura (CH-D73). `horarioParaPaciente` (`:169`) devolve
  só `horarioAtivo` e as faixas (teste das chaves).
- Tela `/painel/configuracoes/mensagens` (cartão "Atendimento por mensagens" no hub, `src/app/painel/configuracoes/page.tsx:20`):
  `salvarHorarioAction` com `requireNutri`; erro de faixa junto à faixa ("O fim tem de ser depois do início.", "As faixas
  do mesmo dia não podem se sobrepor.", "No máximo 3 faixas por dia."); erro inesperado ou rede caída → "Não foi possível
  salvar. Tente de novo." com a configuração enviada de volta (CH-D76); gravou → `?ok=salva&r=…` e "Configuração salva."
  na região `role="status"`.

### 5.14.7 Avisos (US-445; RN-456 a RN-458; CS-440; CH-D61, CH-D62, CH-D70)

- **Ao paciente** (`avisarPaciente`, `avisos.ts:37`), na transação do envio da nutricionista: só com conta; se já há
  `notifications` `pendente` do **mesmo tipo** do paciente (travada `FOR UPDATE`, para não correr com a reserva do motor),
  nada nasce (agrupado, CH-D61); senão push agora (ou às 8h seguintes, entre 21h e 8h no fuso) e, só em `chat_mensagem`,
  e-mail 30 min depois do push, também empurrado para as 8h se cair no silêncio (`quandoAvisar`, `:25`). Sem helper novo
  de horário: `emHorarioSilencioso`/`fimDoSilencio` de `notificacoes/agendar.ts`.
- **No motor** (`src/modules/notificacoes/enviar.ts`): `carregarContexto` (`:274`) carrega `chatNaoLido` só para os tipos
  do chat (há mensagem da equipe depois do `lida_ate` do paciente; só sim/não), e `motivoParaIgnorar` (`:52`, puro)
  ignora com o motivo `mensagem_lida` ("mensagem já lida") quando não há — compara com as não lidas, não com a data do
  aviso (CH-D62). `ehAvisoDoChat`/`TIPOS_DO_CHAT` em `notificacoes/tipos.ts:91`; `ROTULO_TIPO` "Mensagem no app" e
  "Recado".
- **Corpos fixos** (`TEXTOS_AVISO`): push título "NutriDeby", "Você tem uma nova mensagem." ou "Você tem um novo
  recado.", tela `/p/mensagens` com o `?v=` do consultório (`AVISOS_DO_PORTAL`, `notificacoes/mensagens.ts:130`); e-mail
  `chat_mensagem` (`:43`) com o primeiro nome, o nome profissional (ou o de exibição) e o link — nunca o texto, o anexo ou
  o recado. WhatsApp: `textoWhatsapp` devolve `null` para os dois tipos (`:89`); nenhum entra em `CONTA_COTA`.
- **À nutricionista** (`avisarNutriDeMensagem`, `avisos.ts:87`): o e-mail `aviso_mensagens_nutri` ("Mensagens novas de
  pacientes", link `/painel/mensagens?filtro=nao-lidas`, sem nome de paciente nem texto) pelo `avisarNutri` de
  `agenda/aviso-nutri.ts`, só quando `app_chat_aviso_nutri_devido` devolveu `true`: aviso ligado, no horário
  (`avisoNoHorario`, `envio.ts:206`: dentro das faixas com o horário ligado e alguma faixa; senão fora do silêncio das
  21h às 8h) e sem outro e-mail nas últimas 2 h. O horário é lido **sem trava e antes** da função (`noHorarioDoAviso`),
  porque `salvarConfiguracao` trava `chat_configuracoes` e depois `chat_avisos_nutri` — a ordem inversa daria impasse.
- E-mails no `renderEmail` (`src/email/templates.tsx`) por `comLinkNoFim`: o corpo da spec, de um parágrafo, termina no
  link, que no HTML vira clicável; o texto puro é o corpo.

### 5.14.8 Telas do painel

- **Menu** (`ITEM_MENSAGENS`, `src/app/painel/navegacao.ts:23`): "Mensagens" sempre, na sessão `nutri`, no lugar e na
  posição de "Dúvidas dos pacientes" (antes de "Conteúdos", CH-D14); `/painel/duvidas` marca "Mensagens" (`:43`). O
  `CabecalhoPainel` recebe `mensagens` no lugar de `duvidas`.
- **`/painel/mensagens`** (caixa): h1 "Mensagens" (o título da aba do navegador é sempre "Mensagens", nunca o nome do
  paciente); as abas (`AbasDeMensagens`, `src/app/painel/mensagens/abas.tsx`, `<nav aria-label="Seções de Mensagens">`):
  "Conversas ({n})" e "Dúvidas da IA Nutri ({n})" — esta só com a IA Nutri ativada ou com dúvida aberta (e sempre na
  própria fila) e, desde a T10 (PR 3), "Recados", sempre (§5.14.15); filtro "Todas"/"Não lidas" (links-pílula com `aria-current`), busca
  por formulário GET (sem JS), "Nova conversa" e "Mostrar mais".
- **`/painel/mensagens/nova`**: a lista de "Nova conversa" (§5.14.5).
- **`/painel/mensagens/[patientId]`** (conversa): id inexistente ou de outro consultório → `notFound()`. Cabeçalho com o
  nome de registro, "Abrir ficha", "Liberada em {dd/mm/aaaa} ({forma})", o selo "Conversa pausada" e "Pausar conversa" ou
  "Retomar conversa"; estados "A conversa com {nome} ainda não foi liberada." (com "Liberar conversa" ou o texto do
  carimbo), "{nome} ainda não tem acesso ao app. …", "Paciente arquivado: a conversa fica só para consulta.", "Pedido de
  exclusão atendido: a conversa fica só para consulta." e, depois da anonimização, só "Paciente anonimizado: a conversa
  foi apagada junto com os dados do paciente.". A lista (`lista-de-mensagens.tsx`, `<ul aria-label="Mensagens">`): o
  separador "Hoje"/"Ontem"/"{dd/mm/aaaa}" no fuso, as do paciente à esquerda e as da equipe à direita, o autor no começo
  do bloco ("Você", o nome gravado na linha ou o primeiro nome do paciente), a hora em `<time datetime>`, o carimbo
  "{autor_nome} · Nutricionista · {autor_crn}" sob cada bloco da equipe (o CRN já vem com o prefixo, "CRN-4 12345": o
  modelo nunca escreve "CRN" antes), "Sinal de risco" no selo de alerta (`Selo variante="alerta"`, com ícone; não só cor),
  a cópia de recado com borda e o rótulo "Recado", "Resposta à dúvida de {dd/mm/aaaa}, encaminhada pela IA Nutri" (texto
  aprovado na revisão CFN da T9, `MSG_MENSAGENS.conversa.respostaADuvida`; sem link nem o texto da dúvida) e
  "Enviada"/"Lida"; desde o PR 3, o anexo pronto com "Abrir" (§5.14.12). Rodapé `sticky` com a região viva sempre montada (`role="status"`) e o campo "Mensagem" com
  "Enviar"/"Enviando…". A margem de rolagem de cada mensagem (e do socorro, no app) é `scroll-mb-(--rodape)`: a altura
  real do rodapé, medida por `MedidaDoRodape` (`src/components/mensagens/medida-do-rodape.tsx`, `ResizeObserver` que grava
  `--rodape` no `<main>`), e sem JS a reserva `[--rodape:24rem]` (onda final do PR 3; WCAG 2.4.11). Texto como texto: nenhum HTML, nenhum link automático (RNF-444, CH-D34).
- **`/painel/duvidas`**: h1 "Dúvidas da IA Nutri" e as abas de Mensagens; o detalhe volta por "Voltar para Dúvidas da IA
  Nutri" (CH-D45). Nada mais muda na fila neste PR ("Marcar como vista" segue; "Responder na conversa" é do PR 3).
- **`/painel/configuracoes/mensagens`**: §5.14.6.
  Nutri" (CH-D45). No PR 2 nada mais mudou na fila; "Responder na conversa" entrou no PR 3 (§5.14.14).
- **Ficha**: seção "Mensagens" do Início e "Enviar mensagem" no Adicionar
  ([§4.2.13](04-modulos-clinicos.md#4213-mensagens-na-ficha-e-no-titular-plano-25-pr-2)).
- **Prefetch** (RN-473, CH-D46): todo link que abre a conversa (a caixa, a "Nova conversa", a ficha, "Ver mensagens
  anteriores", a faixa do portal) tem `prefetch={false}` — o prefetch do Next 16 renderizaria a conversa, gravaria o
  `auditRead` e avançaria o "lido" sem ninguém ver.

### 5.14.9 No app do paciente (US-443; RN-449 a RN-452, RN-463, RN-471 a RN-473; CH-D15, CH-D46, CH-D48)

- **Entrada** (`AtalhoDaConversa`, `src/components/portal/atalho-da-conversa.tsx`, desde a Proposta B; antes, o link
  "Mensagens ({n})" da `Faixa`): o ícone de conversa de 48 px no canto do cabeçalho de cada seção, com o contador escrito no
  selo e o `aria-label` "Mensagens" / "Mensagens, {n} não lidas" / "Mensagens, 1 não lida", sem
  prefetch. Aparece só com a conversa liberada ou com recado (`mensagensNaFaixa`, `conversa.ts:447`: `null` = sem link;
  só contagem, sem `auditRead`, sem mexer no marcador). `mensagensDaFaixa` (`src/app/p/moldura.ts:33`) zera o número
  quando a busca é a da cópia offline de `/p/plano` (cabeçalho `x-nd-copia`, `CABECALHO_PEDIDO_DA_COPIA`): a cópia fica
  dias no aparelho.
- **`/p/mensagens`** (`src/app/p/(portal)/mensagens/page.tsx`): tela de detalhe de Hoje (`tambem` de Hoje em
  `src/app/p/navegacao.ts:10`; `CabecalhoDetalhe` com "Voltar" e sem o selo offline). No topo, "Conversa com {nome
  profissional}, nutricionista, {crn}" (só com os dois preenchidos) e os contatos do perfil (`contato_email`,
  `contato_telefone_e164`); o aviso de urgência **sempre**, como texto ("Este canal não é para urgências. Em caso de
  urgência, ligue para o SAMU no 192 ou vá ao pronto-socorro mais próximo.", RN-450; descreve o campo); o horário
  (§5.14.6). A lista mostra "Você" nas próprias, "{autor_nome} · Nutricionista · {autor_crn}" nas da nutricionista e
  "Recado do consultório · {autor_nome} · Nutricionista · {autor_crn}" nas cópias de recado (`carimboRecado`; a profissão
  rodapé, a região viva e o campo "Escreva sua mensagem"; sem a conversa liberada (e com algum recado: sem nenhum, a página
  entrou na rodada da T10, CH-D83, provisório para a Debby), com o socorro sob a mensagem de risco. No
  redireciona para `/p/inicio`, `page.tsx:40`), "Por enquanto, sua nutricionista só
  envia recados por aqui. Para falar com o consultório, use os canais de sempre."; pausada, "A conversa por mensagens está
  pausada pelo consultório. Para falar com sua nutricionista, use os canais de sempre.". Abrir pelo push leva o `?v=` do
  consultório (o `requirePaciente` escolhe o vínculo).
- **Sem internet, sem cache** (RN-473): a navegação para `/p/mensagens` é só rede (`NetworkOnly`, `src/app/sw.ts:171`,
  antes da regra geral do portal, que também a exclui: `ehNavegacaoDoPortal`, `src/app/sw-regras.ts:25`); sem rede, o
  service worker devolve `paginaSemConexao()` (`:47`, 503, `no-store`): h1 "Mensagens", "Sem conexão. Escreva quando
  voltar." em `role="status"`, o aviso de urgência com o 192 discável e "Voltar para Hoje" — nunca o plano guardado no
  lugar da conversa e nenhum dado do paciente. Com a tela aberta e a rede caindo, o campo mostra o mesmo "Sem conexão.
  Escreva quando voltar." e preserva o texto.
- **Manual do portal** (hoje na **v11**; as versões 10 e 11 são da Proposta B, §5.8.4): `GUIA_PORTAL` na **v6** (`src/modules/ajuda/portal.ts:25`). Na v5 (PR 2, T7), o passo da faixa
  cita o link "Mensagens" ("Quando o consultório liberar…") e "Perguntas comuns" ganha "Posso usar as Mensagens numa
  urgência?" com a resposta da §6.2 (sem prazo de leitura, CH-D73); na v6 (PR 3; CH-D55: a do PR 2 + 1), "Enviar foto" e
  os recados do consultório em "Perguntas comuns". O tour não muda. Quem já viu uma versão anterior recebe "O manual do
  app foi atualizado. Quer ver o que há de novo?" uma vez (§5.8.4); se o PR 2 e o PR 3 forem a produção no mesmo dia, as
  duas subidas viram uma só.

### 5.14.10 Auditoria, privacidade e LGPD

- **Auditoria** ([§2.8](02-banco-de-dados.md#28-auditoria)): escritas de `chat_mensagens` pelo gatilho (entidade `chat`,
  "Mensagens (conversa com o paciente)"); o gatilho de `chat_conversas` grava a entidade neutra `chat_conversa`, fora da
  tela (`visivelNoHistorico`, `src/modules/plataforma/audit.ts`), porque não distingue liberar, pausar e retomar de uma
  conversa nascida de recado; os atos aparecem pelo `recordAudit` do módulo, com os rótulos de `rotuloDaAcao`
  (`audit.ts:137-140`). `auditRead` só ao abrir a conversa (painel e portal); a caixa, o contador, a situação, a faixa,
  a "Nova conversa" e a seção da ficha não chamam (RN-453).
- **PR 3:** "Abrir" o anexo chama `auditRead` (entidade `chat`, `entidadeId` = a mensagem, o paciente da linha) na mesma
  transação da leitura do caminho (`caminhoDoAnexo`); não chamam `anexosEmProcessamento` (as rotas `processando`, só a
  contagem), `duvidaParaResponder` (só id, data e risco), `alcanceDoRecado` e `listarRecados` (contagens e o começo do
  texto do recado, que não é prontuário; cada cópia em `chat_mensagens` é auditada pelo gatilho, entidade `chat`). A
  resposta à dúvida grava `chat_mensagens` e o UPDATE de `ia_nutri_mensagens` pelos gatilhos de sempre (entidades `chat`
  e `ia_nutri`).
- **Nada em log** (RN-470, regra 3): texto, nome de anexo, recado, caminho, nome e e-mail do paciente nunca vão a log,
  Sentry ou mensagem de erro; as actions logam só `nomeDoErro`, `sqlstateDoErro`, a ação e ids. Guarda de grep em
  `src/modules/mensagens/guardas.test.ts`.
- **Titular** (exportação nos dois escopos, conversa mantida no pedido de exclusão, anonimização com rede de limpeza):
  [§4.2.13](04-modulos-clinicos.md#4213-mensagens-na-ficha-e-no-titular-plano-25-pr-2).

### 5.14.11 Manual guiado do painel

`src/modules/ajuda/conteudo.ts`: guia novo **`mensagens`** v1 (`padrao` `/^\/painel\/mensagens(\/.*)?$/`: a caixa, a nova
conversa e a conversa; passos `mensagens-abas`, `mensagens-filtro`, `mensagens-caixa`, `nova-conversa`, `liberar-conversa`,
`conversa-mensagens`, `conversa-campo`, `pausar-conversa` e, por último, `busca-nova-conversa`, que diz a tela); guia
novo **`configuracoes-mensagens`** v1 (antes do genérico `configuracoes`; passos `mensagens-horario`,
`mensagens-aviso-email`, `mensagens-faixas`); `configuracoes` **9** (o cartão "Atendimento por mensagens" e a fila "Dúvidas
da IA Nutri"); `boas-vindas` **5** (o passo do menu cita "Mensagens" no lugar de "Dúvidas dos pacientes"); `duvidas`
com o título "Dúvidas da IA Nutri" **sem** subir a versão (sobe na T9, CH-D55). `src/modules/mensagens` entrou em
`TSX_FORA` de `src/modules/ajuda/conteudo.test.ts` (os rótulos citados pelos guias moram em `MSG_*`). As quatro telas
novas do painel têm guia (nenhuma em `SEM_AJUDA`). Textos em rascunho até o `revisor-interface` e a Debby.

Plano 25, PR 3: `duvidas` vai à **v2** ("Responder na conversa" e "Marcar como vista"; com sinal de risco, a resposta não
tira a dúvida da fila; a dica "entre aspas"; saiu "A resposta você dá na consulta ou pelo canal que já usa") e `mensagens`
à **v2** (passos `conversa-duvida`, antes de `conversa-campo`, `recados-lista`, `novo-recado`, `recado-para-quem` e
`recado-revisar`; "Recados" no passo das abas; quatro itens novos nas perguntas comuns). Uma subida por PR sobre a `main`
(CH-D55): a `main` tem `duvidas` v1 e não tem o guia `mensagens`, então a rodada da T10 não subiu de novo e o `c6cd334e`
devolveu `duvidas` da v3 para a v2. As duas telas novas (`/painel/mensagens/recados` e `/novo`) casam com o `padrao` do
guia `mensagens` (nenhuma em `SEM_AJUDA`; teste em `conteudo.test.ts`). O `GUIA_PORTAL` sobe para a **v6** no PR 3
(Minors finais, CH-D55: a v5 do PR 2 + 1; `src/modules/ajuda/portal.ts:25`): "Perguntas comuns" ganha um item com "Enviar
foto" e os recados ("Recado do consultório"), texto PROVISÓRIO, antes da pergunta da urgência; o tour não muda. Se o PR 2
e o PR 3 forem a produção no mesmo dia, as duas subidas se juntam numa versão só (a orquestradora confere no merge). Ver
§5.14.17.

### 5.14.12 Anexos da nutricionista e foto do paciente (Plano 25, PR 3; US-441, US-443; RN-447, RN-454, RN-455; CH-D60, CH-D78, CH-D80)

**Regra 9.** O arquivo entra só por `salvarArquivo` (tipo pelo conteúdo, cota reservada na transação) e a mensagem que
aponta para ele é gravada no `registrar`; o original sai por `apagarArquivo`, com o ponteiro solto por
`app_chat_soltar_anexo` no `naMesmaTransacao`. Os dois tipos novos de `TipoDeArquivo` estão em `TIPOS_DO_PACIENTE`
(`src/modules/plataforma/armazenamento.ts:16-25`): `chat_anexo` (o que é servido: o PDF da nutricionista ou o JPEG
convertido) e `chat_anexo_original` (a imagem original, da nutricionista ou do paciente, só enquanto processa). Servir só
`anexo_path` com `anexo_status = 'pronto'` — nunca o original (EXIF, GPS).

- **Nutricionista** (`salvarAnexoDaNutri`, `src/modules/mensagens/anexos.ts:100`): JPG, PNG, HEIC/HEIF ou PDF **pelo
  conteúdo** (`detectarTipo`; SVG com nome `.pdf` é `formato`), até 10 MB (`ANEXO_MAX_BYTES`), texto opcional. PDF →
  `chat_anexo` e mensagem `pronto` na hora; imagem → `chat_anexo_original`, mensagem `processando` e o job `chat-anexo`
  enviado no `registrar` (`boss.send` com `fromDrizzle(tx, sql)`: sem a fila, nada é gravado). `antesDaReserva`, nesta
  ordem: `pg_advisory_xact_lock(hashtext('chat-anexos-tenant'), hashtext(tenantId))` como **primeiro** comando (dentro da
  transação do `salvarArquivo`; fora dela, duas nutricionistas passariam de 100) → os 100 anexos do dia do consultório
  (`LIMITE_ANEXOS_NUTRI_DIA`, contados no banco no fuso) → `conferirEnvioDaNutri` (paciente `FOR SHARE` → conversa `FOR NO
  KEY UPDATE` → carimbo); a reserva da cota trava o tenant depois. `registrar` = INSERT + `avisarPaciente('chat_mensagem')`.
  Erros com o texto da §6.2: `vazio`, `longo`, `formato`, `tamanho`, `limite`, `conversa`, `carimbo`, `cota`.
  `anexo_nome` = `nomeDoAnexo` (`:85`): só o último segmento (as duas barras: `C:\fotos\a.pdf` → `a.pdf`), sem NUL nem
  surrogate sem par, até 120 pontos de código; nunca entra em caminho. `anexo_bytes` da imagem guarda o tamanho do
  **original** (o GRANT de UPDATE não inclui a coluna; a tela não mostra tamanho de imagem).
- **Paciente** (`salvarFotoDoPaciente`, `:200`): só JPG, PNG e HEIC/HEIF pelo conteúdo (PDF com nome `.jpg` → `formato`),
  até 10 MB, texto opcional, só a sessão de paciente com conta. `salvarArquivo` do `chat_anexo_original` (o único tipo que
  a sessão de paciente grava, política `paciente_arquivo_insert`) com `antesDaReserva` = `conferirDoPaciente` (paciente
  `FOR UPDATE` → titular → conversa → limites de 30/h, 200/dia e **20 fotos/dia**, `LIMITE_FOTOS_DIA`, contados sob a
  trava → risco do texto; paciente → tenant) e `registrar` = `gravarDoPaciente` (`app_chat_aviso_nutri_devido` → INSERT
  `processando` com o original e `anexo_nome` nulo → e-mail à nutricionista) + o job `chat-anexo`. Recusada por `muitas`
  com sinal de risco no texto, devolve o `textoFixo` do socorro (CH-D77).
- **Rotas de envio** (fora do `src/proxy.ts`): `POST /api/painel/mensagens/[patientId]/anexo` (`mesmaOrigem` antes de
  `requireApiNutri`) e `POST /api/p/mensagens/foto` (`mesmaOrigem` antes de `requireApiPaciente`). Corpo até 10 MB + 64 KB
  (`Content-Length` e de novo na leitura, `lerCorpoLimitado` com prazo de 60 s), no máximo 2 envios por processo e, na da
  foto, 1 por conta. Com JS (`?js=1` ou o campo `js`): JSON `{ ok, id }` / `{ erro }` (o da foto também com `textoFixo`)
  e o status HTTP do código (`formato` 415, `tamanho` 413, `cota` 507, `limite`/`muitas` 429, `conversa`/`carimbo` 409).
  Sem JS: sempre 303 para a conversa, com `?erro=<código>` dos códigos fechados de `ERROS_DO_UPLOAD_PAINEL`/`_PORTAL`, que
  ganharam `vazio` e `longo` (CH-D78, CH-D80); as duas rotas também devolvem 303 sem sessão sem `?js=1` (a página leva ao
  login; só a origem estranha recebe 403; a do anexo desde o /code-review do PR 3, CR-2). Sem arquivo, as rotas mandam o
  texto por `enviarComoNutri`/`enviarComoPaciente`; na do anexo, o corpo pequeno declarado (até 64 KB, sem arquivo) não
  ocupa uma das 2 vagas (CR-3). Na recusa sem JS com sinal de risco no texto, a rota da foto grava o cookie flash
  `nd-socorro` (CH-D84, abaixo). Erro inesperado → "Não foi possível enviar. Tente de novo.", log só com nome, SQLSTATE e
  ação.
- **Formulário do painel** (`campo.tsx`): "Anexar arquivo" (`accept` `image/jpeg,image/png,image/heic,image/heif,.heic,.heif,application/pdf`),
  a ajuda "Imagem (JPG, PNG ou HEIC) ou PDF, até 10 MB. Receita, parecer e plano alimentar vão por Documentos, assinados,
  não por aqui.", a prévia (`role="group"`, miniatura local de JPG/PNG, nome e tamanho) e "Remover anexo" (o foco volta
  ao seletor). Com JS, o texto sozinho continua pela Server Action e o envio com anexo vai à rota por `fetch`
  (`enviarArquivo`, `src/components/mensagens/envio-de-arquivo.ts`: acima de 10 MB recusa sem subir; 413 sem JSON → o
  texto de tamanho; erro fora da lista → o genérico); depois, o campo aguarda `revalidarConversaAction` por
  `revalidarSemDerrubar` (a falha dela não vira falha do envio, que já foi gravado). Sem JS (CH-D78, só com
  anexo desde o /code-review do PR 3, CR-3), o seletor é `required` e o CSS `group-has-[#arquivo-mensagem:valid]` troca o
  "Enviar" da Server Action (`formNoValidate`; o texto sozinho, devolvido no erro) por outro "Enviar", com `formAction` para
  a rota do anexo (texto e arquivo juntos; dentro de um `span` `hidden … :contents`): na volta com erro, o texto se perde.
  `serverActions.bodySizeLimit` não sobe.
- **Formulário do app** (`conversa-portal.tsx`): "Enviar foto" é o seletor com JS (`accept` sem PDF), a ajuda "Foto (JPG,
  PNG ou HEIC), até 10 MB. Para enviar um exame em PDF, use Exames." (ou "…, fale com o consultório." sem a entrada
  Exames, pelo `examesPacienteAtivadoEm`), a prévia e "Remover foto"; "Enviando foto…" na região de status. Sem JS
  (CH-D80), o seletor "Foto" é `required` e o CSS `group-has-[#foto-mensagem:valid]` troca o "Enviar" (com
  `formNoValidate`, para o texto sozinho pela Server Action, com o socorro da recusa) pelo "Enviar foto", que leva texto e
  foto à rota — a Server Action nunca recebe arquivo. Na recusa sem JS com risco no texto (CH-D84, /code-review do PR 3,
  CR-1), o código de risco nunca vai na URL: a rota grava o cookie flash `nd-socorro` (só o código da lista fechada,
  `HttpOnly`, `SameSite=Strict`, `Path=/p/mensagens`, 60 s, `Secure` com https; `src/modules/mensagens/socorro-flash.ts`);
  o `src/proxy.ts`, na navegação para `/p/mensagens`, repassa o código à página no cabeçalho interno `x-nd-socorro` (o do
  cliente é sempre apagado) e apaga o cookie na resposta (primeira leitura); a página confere de novo a lista e mostra o
  socorro da recusa dentro do alerta do `?erro=` (ou, sem o campo, no rodapé).
- **Conversão** (`converterAnexo`, `src/modules/mensagens/anexo-job.ts:41`; fila `chat-anexo`, só o worker importa):
  idempotente. Lê a mensagem `processando` com original; `fotoParaJpeg` (do `diario-foto-job`) com lado maior até
  1.600 px, 40 MP no máximo e sem metadados; `salvarArquivo` do `chat_anexo` com `substitui: original` (a cota pela
  diferença) e, no `antesDaReserva`, o paciente `FOR SHARE` e a mensagem `FOR UPDATE` — o job **desiste** se ela já não
  está em `processando` com aquele original (a anonimização chegou antes); `registrar` = UPDATE para `pronto` com o
  `anexo_path` (sem filtro de situação: se mudou, o gatilho recusa com 42501, tudo desfaz e o JPEG sai). Depois,
  `soltarOriginal`. Imagem que não decodifica, acima de 40 MP ou sem cota → `falhou` e o original sai na mesma transação;
  erro de infraestrutura → nova tentativa, `falhou` na última. Mensagem `pronto`/`falhou` que ainda aponta para o original
  (o worker caiu entre as transações, CH-D59): só solta o original (`original`).
- **Abrir** (`caminhoDoAnexo`, `anexos.ts:264`): `GET /api/painel/mensagens/[patientId]/anexos/[mensagemId]`
  (`requireApiNutri`; a mensagem pelo id **e** pelo paciente da URL) e `GET /api/p/mensagens/anexos/[mensagemId]`
  (`requireApiPaciente`; o paciente da sessão). Só `anexo_path` `pronto`; outra conversa, em processamento, com falha ou id
  inválido → 404 sem `audit_log`; achou → `auditRead` (entidade `chat`, `entidadeId` = mensagem, o `patient_id` da linha)
  e 303 para `signFileUrl` (5 min), `no-store`. Na lista, "Abrir" é um `<a target="_blank" rel="noopener noreferrer">` com
  "(abre em nova aba)" em `sr-only`, no parágrafo de "Arquivo PDF · {nome} · {tamanho}" / "Imagem" / "Foto" — nunca a
  URL assinada no HTML, nunca prefetch. Estados: "Imagem em processamento…", "Não foi possível processar a imagem.", e no
  app, na própria foto, "Enviando foto…", "Não foi possível processar a foto. Tente outra." e "Foto".
- **Foto no balão** (CH-D85, spec 25 v0.5; `fotoDoAnexo`, `anexos.ts`): a imagem `pronto` (da nutricionista e do paciente)
  aparece dentro do balão, sem "Abrir", pelo componente cliente `FotoNoBalao` (`src/components/mensagens/`): um
  `<button aria-haspopup="dialog">` de caixa fixa (210 × 150 px, `object-cover`, a carga não desloca a rolagem) com o `<img
  loading="lazy">` cujo `src` é a rota `GET /api/p/mensagens/anexos/[mensagemId]/foto` (app) ou `GET
  /api/painel/mensagens/[patientId]/anexos/[mensagemId]/foto` (painel). A rota confere a sessão, só serve imagem `pronto`,
  grava `auditReadNaJanela` (uma linha por pessoa, foto e janela de 30 min) e responde 303 para `signFileUrl` com `no-store`;
  PDF e os outros estados → 404. A URL assinada nunca está no HTML. Tocar abre o `VisualizadorDeFoto` (`<dialog>` nativo em
  tela cheia, zoom de 1x a 4x por botões, `+`/`-`/`0`, pinça, clique duplo e Ctrl com a roda; foco inicial em "Fechar", Esc
  fecha e o foco volta; sem baixar, compartilhar nem link). `lista.tsx` (app) e `lista-de-mensagens.tsx` (painel) continuam
  componentes de servidor; o PDF segue como cartão com "Abrir". Textos em `MSG_MENSAGENS.foto`; sem `next/image` (guarda nos
  testes). E2E: `e2e/mensagens.spec.ts`, bloco "CH-D85".
- **Fim do processamento na tela** (revisão da T8b, I9): com anexo em `processando` na página, `AtualizarAoProcessar`
  consulta `GET /api/painel/mensagens/[patientId]/processando?ids=` (`requireApiNutri(req, { renovar: false })`) ou
  `GET /api/p/mensagens/processando?ids=` (`requireApiPaciente`) — `anexosEmProcessamento` (`anexos.ts:302`): só
  `{ processando: n }` dos ids da tela (até 50, inválidos ignorados), sem `auditRead`, `no-store`. A cada 5 s, teto de
  2 min de aba visível (a vez com a aba escondida não conta); quando a contagem cai, `router.refresh()` uma vez e para
  (`acompanharProcessamento`, `src/components/mensagens/processamento.ts`).

### 5.14.13 Varredura dos anexos (Plano 25, PR 3; RN-474; CH-D59, CH-D81)

Fila `expirar-chat-anexo`, cron `*/15 * * * *` (`src/worker/index.ts:336`), `varrerAnexosDoChat`
(`src/modules/mensagens/varredura.ts:52`; só o worker importa), por tenant de `listarTenantsParaVarredura`, uma
transação por item (um erro não para os outros; log só com contagens, ids, nome e SQLSTATE):

1. Mensagem `processando` há mais de 1 h (`ANEXO_PARADO_MAX_MS`) **sem job vivo** da fila `chat-anexo` para ela
   (`findJobs` por `mensagemId`) → `converterAnexo` com `descartar`: `falhou` e o original sai na transação do
   `apagarArquivo`, sem converter de novo (se a queda foi falta de memória com a imagem, cada varredura derrubaria o worker).
   **CH-D81:** `retry`, `active` e `created` recente contam como conversão em andamento; o `created` há mais de 1 h conta
   como morto (sem consumidor, como na volta atrás com o worker antigo) **só com o worker de pé há mais de 1 h**
   (`process.uptime()`, parâmetro `uptimeMs` nos testes): depois de uma queda longa, a fila acumulada ainda vai ser consumida.
2. Original que sobrou em mensagem `pronto` ou `falhou` → só o original sai (`converterAnexo` devolve `original`). O
   `anexo_path` nunca sai aqui: só na anonimização (RN-466).
3. Arquivo `chat_anexo`/`chat_anexo_original` sem mensagem que aponte para ele, com mais de 1 h → `apagarArquivo`, com o
   "sem dono" reconferido no `naMesmaTransacao` (colunas de `stored_files` qualificadas à mão).

Ordem de travas: mensagem → tenant (o `naMesmaTransacao` do `apagarArquivo`); o paciente só é travado no `antesDaReserva`
da conversão do job. Testes em `src/modules/mensagens/varredura.test.ts`.

### 5.14.14 "Responder na conversa" (Plano 25, PR 3; US-447; RN-460, RN-461; CH-D13, CH-D82)

- **Módulo** (`responderDuvidaPelaConversa(ctx, duvidaId, { texto, patientId }, db, o)`, `envio.ts:144`): só a sessão
  `nutri`, só texto (o campo esconde "Anexar arquivo"). Devolve `{ id, risco }`, `'ja_tratada'`, `'nao_liberada'`,
  `'indisponivel'` ou o erro de texto/carimbo. Numa transação, na ordem global (RN-447 v0.3): o paciente da dúvida, sem
  trava (`pacienteDaDuvida`), que tem de ser o `patientId` da tela (obrigatório; outro → `indisponivel`) →
  `conferirEnvioDaNutri` (paciente `FOR SHARE` → conversa `FOR NO KEY UPDATE`; `conversa` → `nao_liberada`) → a dúvida
  `FOR UPDATE` (`travarDuvidaParaResponder`, `src/modules/ia/nutri-paciente/duvidas.ts`: resolvida → `ja_tratada`; apagada
  ou com `revogada_em` → `indisponivel`; quem perde a corrida com "Marcar como vista" espera e lê a linha já resolvida,
  sem 40P01) → INSERT da mensagem com `duvida_em` = `created_at` da dúvida copiado **no banco** por subconsulta (com os
  microssegundos; o texto da dúvida **nunca** vai para a mensagem, CH-D13) → `marcarRespondida` (`resolucao =
  'respondida'`, `resolvida_em`, `resolvida_por` = a usuária, `aberta_pela_nutri_em = coalesce(…, now())`; o gatilho
  `ia_nutri_mensagens_regras` não mudou) → `avisarPaciente('chat_mensagem')`. Sem `duvida_vista`.
- **CH-D82 — dúvida com o selo `risco`** (decisão da orquestradora sobre a revisão CFN da T9, a confirmar com o dono):
  a mensagem é gravada e avisada, mas a dúvida **não é tocada** — nem `resolucao`, nem `aberta_pela_nutri_em` (o alerta
  do `risco-job`, o alerta ao admin da `retencao` e a guarda D22 leem esse marcador; abrir a dúvida pela tela já o grava).
  Ela continua na fila, no contador, "Aguardando a nutricionista" na exportação e aberta no app até "Marcar como vista".
  Retorno `{ risco: true }` → `?ok=respondida_risco`.
- **Tela da dúvida** (`/painel/duvidas/[id]`): `abrirDuvida` recebe a função `conversaLiberadaNaTransacao` injetada pela
  página (a IA nunca importa o chat, RN-469) e devolve `podeResponderNaConversa` (aberta, sem `revogada_em`, titular
  ativo) e `conversaLiberada`. Com os dois, "Responder na conversa" (`BotaoLink`, `prefetch={false}`, para
  `/painel/mensagens/{p}?duvida={id}`): sem risco, primário e antes de "Marcar como vista"; com o selo `risco`, secundário
  e **depois** de "Marcar como vista". Sem a conversa liberada (ou pausada), o link "Para responder por mensagem, libere a
  conversa com {nome}." para a conversa.
- **Conversa com `?duvida=`** (só com o campo na tela): `duvidaParaResponder` (só id, data e risco; sem `auditRead`, sem
  abrir a dúvida) → a faixa (`data-guia="conversa-duvida"`) acima do campo: "Respondendo à dúvida de {dd/mm/aaaa}"; com
  risco, "Sinal de risco: siga o protocolo. A resposta por mensagem não substitui o contato." (provisório, para a Debby);
  a dica "Para o prontuário, retome na resposta, entre aspas, o que o paciente perguntou."; "Ver a pergunta" (`<a
  target="_blank">` com "(abre em nova aba)" visível: a leitura da pergunta é a da tela da dúvida, com o `auditRead` dela)
  e "Cancelar resposta" (o campo não remonta: o rascunho fica). A dica e o risco descrevem o campo (`aria-describedby`).
  Resolvida → "Esta dúvida já foi tratada."; outro caso → "Esta dúvida não está mais disponível." (na região viva, uma vez).
- **Envio** (`enviarAction` com o campo `duvida`): gravou → `?ok=respondida` ("Resposta enviada. A dúvida saiu da fila.")
  ou `?ok=respondida_risco` ("Resposta enviada. Com o sinal de risco, a dúvida continua na fila até você tocar em
  "Marcar como vista"." — provisório), com a rolagem até o fim e o foco na região viva; com JS, sem `revalidatePath` (a
  página `?duvida=` refeita piscaria "já foi tratada"): `irPara` → `router.replace` + `router.refresh`. Erros com o texto
  de volta: `ja_tratada`, `indisponivel`, `nao_liberada` (o erro de conversa fechada).
- **Onde aparece "respondida"**: aba IA Nutri da ficha "Respondida em Mensagens"; app (`/p/plano/ia`) "Sua nutricionista
  respondeu em Mensagens." com "Abrir Mensagens" (`/p/mensagens`, `prefetch={false}`); exportação `situacaoDaDuvida`
  "Respondida em Mensagens" ([§10.14](10-ia.md#101410-telas-textos-fixos-e-manual-guiado)). Na conversa, a mensagem leva
  "Resposta à dúvida de {data}, encaminhada pela IA Nutri" (§5.14.8). Testes em `envio.test.ts`, `duvidas.test.ts` (IA e
  `src/app/painel/duvidas`) e `page.test.ts` da conversa.

### 5.14.15 Recados (Plano 25, PR 3; US-448; RN-462, RN-463, RN-456, RN-453; CH-D16 a CH-D18, CH-D42, CH-D83)

- **`validarRecado`** (`src/modules/mensagens/recados.ts:57`, puro): texto por `textoDoFormulario`, de 1 a 1.000 pontos de
  código (`RECADO_MAX`); filtro `todos` ou `etiquetas` com 1 a 10 ids válidos, sem repetidos (`RECADO_MAX_ETIQUETAS`);
  qualquer outro filtro (inclusive `local`, até a Fase B) → "Escolha pelo menos uma etiqueta.".
- **`alcanceDoRecado`** (`:88`): `{ comApp, semApp }` dos pacientes `ativo` não anonimizados (com etiquetas, quem tem
  **qualquer** uma; a RLS de `patient_tag_links` esconde as de outro consultório); só contagem, sem `auditRead`.
- **`enviarRecado`** (`:126`), numa transação: `pg_advisory_xact_lock(hashtext('recados-tenant'), hashtext(tenantId))`
  como primeiro comando → carimbo (`carimbo`) → teto de **10 por dia** no fuso, contado com `clock_timestamp()`
  (`limite_diario`) → só as etiquetas que existem no consultório (nenhuma → `sem_etiqueta`) → destinatários recalculados
  (com conta), `FOR SHARE` em ordem de id, `limit 501` (nenhum → `ninguem`; mais de 500 → `destinatarios_demais`) →
  INSERT em `recados` com o `filtro_rotulo` gravado agora ("Etiquetas: A, B", até 300 caracteres; o histórico não muda
  com etiqueta renomeada; para "todos", nulo, e a lista mostra "Todos os pacientes com app") → as conversas que faltam por `INSERT … SELECT … FROM
  unnest($ids::uuid[]) ON CONFLICT DO NOTHING` (sem liberação, CH-D17) → as conversas `FOR NO KEY UPDATE` em ordem de
  paciente (rodada da T10, R-I1: a mensagem individual em andamento termina antes e a `criada_em` da cópia acompanha o
  commit — sem isso a cópia podia nascer "lida", CH-D72) → as cópias num único `INSERT … SELECT … unnest` (o texto num
  parâmetro só) → `avisarPacientesDoRecado` (só push `recado`, nunca e-mail, CH-D16; quem já tem um `recado` pendente não
  ganha outro, as pendentes `FOR UPDATE` em ordem de id; um INSERT por `unnest` e um `dispararEnvio`). Nada é gravado em
  nenhum erro. 500 destinatários em < 5 s (RNF-442; `recados.tempo.test.ts`, 872 ms no relatório da T10). Sem
  idempotência no servidor (a `marca`, R-M4, exigiria coluna nova; backlog): a guarda é do cliente.
- **`listarRecados`** (`:193`): 20 por página (`RECADOS_POR_PAGINA`, "Mostrar mais" `?pagina=`), os mais recentes
  primeiro; cada item com a data, os 120 primeiros pontos de código, o rótulo do filtro e **"Lido por {l} de {n}"** — `l`
  = cópias cujo paciente tem `chat_leituras.lida_ate` (lado `paciente`) ≥ a `criada_em` da cópia, numa subconsulta
  agregada. Sem `auditRead` (RN-453); nunca quem leu.
- **Telas**: `/painel/mensagens/recados` (h1 "Recados", "Novo recado" sem prefetch, as abas com "Recados" marcada, a
  região viva `RetornoDeRecados` com o foco no `?ok=enviado&n=` — "Recado enviado para {n} pacientes." / "…para 1
  paciente." —, tabela com `<caption>` "Recados enviados" e colunas "Data", "Recado", "Para", "Lido por"; no celular,
  cartões; vazio "Nenhum recado enviado."). `/painel/mensagens/recados/novo` (sem as abas; sem carimbo, "Para enviar,
  preencha seu nome e seu CRN em Configurações." com o link ao Perfil): `RecadoForm` em dois passos numa Server Action só
  (`recadoAction`, o botão em `intent`; funciona sem JS). Edição: "Para quem" ("Todos os pacientes com app"; "Pacientes
  com as etiquetas" só com etiquetas no consultório, e o grupo "Etiquetas" escondido por CSS com "todos" marcado),
  "Recado" com a ajuda "Use para avisos do consultório (horários, feriados, mudanças). O mesmo texto vai para todos, no
  app. Não escreva dado de saúde, nome de paciente nem orientação de alimentação, e nada de preço, desconto, promoção,
  sorteio ou marca de produto." ("orientação de alimentação": CH-D83, provisório) e o contador "{n}/1.000"; "Revisar".
  Revisão (a confirmação): "Vai para {n} pacientes no app." / "Vai para 1 paciente no app.", "{m} pacientes sem acesso ao
  app não recebem." / "1 paciente sem acesso ao app não recebe.", o texto como o paciente vê, sob "Recado do consultório ·
  {nome} · Nutricionista · {CRN}" (o CRN já com o prefixo), "Depois de enviado, o recado não pode ser apagado.", "Enviar
  recado" (só com alguém a receber e até 500) e "Voltar e editar" (texto e etiquetas de volta). Cada resposta remonta o
  passo (`key={estado.marca}`, `defaultValue`/`defaultChecked`, SUS-108). O segundo toque durante o envio é ignorado
  (`tocar`, `aria-disabled`) e "Enviando…" fica numa região de status sempre montada. Rede caída
  (`seguraFalhaDeRede`): no "Revisar" ou no "Voltar e editar", a edição com o texto e "Não foi possível enviar. Tente de
  novo."; no "Enviar recado" (a rede caída ou, desde a onda final do PR 3, a falha do servidor), a revisão **sem** "Enviar
  recado" e "Não foi possível confirmar o envio. Confira em Recados se o recado saiu antes de tentar de novo."
  (`MSG_RECADOS.erros.conferirEnvio`, CH-D83, provisório). O aviso da revisão fica no `div` que recebe o foco, sem
  `role="alert"` (não é lido duas vezes).
- **No app**: a cópia aparece na conversa como bloco próprio com o rótulo do recado (§5.14.9); a conversa nascida de
  recado fica fora da caixa do painel (CH-D42) e, no app, só leitura ("Por enquanto, sua nutricionista só envia recados
  por aqui. …").

### 5.14.16 Texto digitado: `textoDoFormulario` e `semInvalidosNoBanco` (SUS-109; rodadas das T9 e T10)

`semInvalidosNoBanco` (`src/lib/texto-seguro.ts:12`, SUS-109, PR #74 na `main`): tira o NUL (`\u0000`) e o surrogate
UTF-16 sem par; os pares válidos (emoji) ficam. O Postgres recusa esses caracteres (22021 em `text`, 22P05/22P02 em
`jsonb`; em `text` o driver troca o surrogate por U+FFFD), e a mensagem do erro levaria um trecho do conteúdo ao log
(regra 3). No PR 3: `textoDoFormulario` (`src/modules/mensagens/texto.ts:9`) = `semInvalidosNoBanco` → `\r\n` (ou `\r`)
como `\n` → `trim()`, usado por `textoDoEnvio`, `validarRecado` e o contador do recado no cliente (o `maxLength` do campo
conta a quebra como 1: o texto que coube não volta como `longo`); `nomeDoAnexo` também passa por `semInvalidosNoBanco`; e
a busca da caixa (`buscaDaUrl`, `src/app/painel/mensagens/lista.tsx`) corta em 100 pontos de código **antes** de sanear
(nunca meio emoji). Fora das Mensagens, o SUS-109 aplicou a mesma função nos textos de `src/modules/documentos/` e
`src/modules/exames/` e em `src/modules/pacientes/exames.ts` (testes `texto-invalido.test.ts` de cada módulo).

### 5.14.17 Telas, rotas e o que o PR 3 mudou no PR 2

- Rotas novas de página: `/painel/mensagens/recados` e `/painel/mensagens/recados/novo` (`requireNutri`; em
  `ROTAS_DO_PAINEL`, `e2e/painel-rotas.ts`). Route handlers novos: os dois de envio, os dois de "Abrir" e os dois de
  `processando` (§5.14.12; tabela no [§1.7](01-visao-geral-e-arquitetura.md#17-rotas-principais)).
- O `?erro=` do envio sem JS volta junto ao campo (`erroInicial`) ou, sem o campo (a conversa foi pausada no meio), na
  região viva — painel e app.
- O primeiro nome na conversa do painel usa `primeiroNome` de `notificacoes/mensagens.ts` (guarda R11).
- E-mail `risco_ia_nutri` (pendência do PR 2): "Abra as Dúvidas da IA Nutri, em Mensagens, no NutriDeby." e o botão
  "Abrir as Dúvidas da IA Nutri" (`src/email/templates.tsx`; teste em `render.test.ts`).
- `PACIENTE_ESCREVE.stored_files` (`src/db/rls-guard.ts`): o motivo cita a foto do paciente na conversa
  (`chat_anexo_original`, 0133); a política já existia desde o PR 1.
- Guardas de grafo: `anexo-job.ts` e `varredura.ts` só no worker (`src/modules/pacientes/exportacao.test.ts`,
  `src/modules/notificacoes/push.test.ts`).
- `CLAUDE.md` regras 1, 8 e 9: a frase do Plano 25 completada com o upload, a fila `chat-anexo`, a varredura, a ordem de
  travas da resposta à dúvida e `duvidaParaResponder` sem `auditRead`.

## 5.15 Agenda e Relatórios pela recepção (Plano 26, PR 3, T10 e T11a; RN-509, RN-510, RN-482, RN-490, RE-D44, RE-D59, RE-D62)

**Papel** (`src/modules/agenda/papel.ts`, RE-D58): `exigirEquipe(ctx)` troca o `ctx.role === 'nutri'` só nas funções de
`FUNCOES_DA_RECEPCAO` (a lista fechada: marcar, mover, cancelar, presença, `agendaDoPeriodo`, `agendaParaImprimir`, Solicitações,
`locaisDoPainel`, `locaisParaFiltro`, `consultasDoPaciente`, `haBloqueioNoHorario`); o teste de fonte
(`src/modules/agenda/recepcao.test.ts`) exige que quem chama `exigirEquipe` esteja na lista e vice-versa. As outras (horários,
locais, aniversariantes, `motivoDoCancelamentoDaNutri`, `consultaParaIniciarAtendimento`) continuam só `nutri`.

**O que muda por papel** (um ramo por papel, nunca um `if` espalhado):
- *Marcar/mover* (`consultas.ts`): paciente travado por colunas (`carregarPacienteDaRecepcaoParaEscrita`); local lido sem `FOR SHARE`
  (a política de UPDATE do local não é dela e a linha não voltaria: `comLocal(…, papel)`); `lerConsultaParaEscrita` nunca carrega
  `motivo_cancelamento` (`ConsultaTravada`, `COLUNAS_SEM_MOTIVO`); as leituras de `appointments` são por colunas
  (`COLUNAS_DA_CONSULTA`).
- *Cancelar* (`cancelamento.ts`): `cancelado_por = 'nutri'` sem `motivo_cancelamento` (o gatilho dela o fixa).
- *Presença* (`presenca.ts`): a recepção só registra "Faltou" (recusa "Realizada" antes da transação e a correção de "Realizada"); o
  atendimento ligado vem de `app_consulta_tem_atendimento` (RE-D62), nulo = "não encontrada".
- *Visões* (`visoes.ts`, `agendaDoPeriodoNaTransacao(…, papel)`): sem `garantirLocaisIniciais`, bloqueios sem motivo
  (`lerBloqueiosSemMotivo`, `BloqueioSemMotivo`), "Primeira consulta"/"Retorno" por `app_retorno_das_consultas`
  (`retornosDaRecepcao`; janela com um dia a mais de cada lado), previsão por `app_previsoes_de_retorno`
  (`previsoesDeRetornoDaRecepcao`, `retorno.ts`), sem o marcador de aniversário. A impressão usa a mesma leitura e grava o
  `exportar` com o ator dela.
- *Solicitações* (`solicitacoes.ts`): só os pedidos de paciente cadastrado (`public_booking_requests` é negada a ela); sem rótulo de
  origem (`origem: null`); aceitar e recusar com `exigirEquipe`; a pessoa nova → `PedidoMudouError` ("já respondido"); a recusa dela
  não grava motivo.
- *Locais* (`locais.ts`): `locaisDoPainel` devolve `linkSala: null` e `comSala` (a sala nunca sai do módulo; quem marca online sem
  link herda a sala no servidor).

**Telas** (`ROTAS_DA_RECEPCAO`): `/painel/agenda`, `/nova`, `/consultas/[id]`, `/pendencias`, `/solicitacoes`, `/imprimir` e as actions
`agendarAction`, `moverAction`, `cancelarAction`, `presencaAction`, `aceitarAction`, `recusarAction`. Em `consultas/[id]/page.tsx` a
recepção vê "Abrir cadastro" (não o prontuário), só "Faltou", sem Cobrança (RE-D61: `cobranca-actions.ts` continua `requireNutri`),
sem "Iniciar atendimento", sem o motivo do cancelamento e sem o bloco do questionário. `AbasDaAgenda` mostra Agenda, Solicitações e
Pendências. Teste das páginas com o espião de leituras negadas: `src/app/painel/agenda/recepcao.test.ts`.

**Relatórios, Fase B (T11a)**: o filtro "Local" (`?local=`, só com mais de um local contando os arquivados; "(arquivado)" na opção;
desligado nos Planos, com a nota) chega a `prepararSecao` como `localId` e recorta Pacientes (consulta não cancelada nem pedido no
local no período), Atendimentos (só consultas realizadas no local; novo × retorno olha a vida toda), Agenda (consultas do local),
Financeiro (`filtroDeLocal`, a regra da US-416; "Pago" e o resultado "—") e Ranking. A Agenda ganha "Retornos previstos" e
"Previstos com consulta marcada" (previsão do último atendimento com previsão de cada paciente; com o filtro, "—": a previsão não tem
local); "Canceladas pelo paciente" inclui `pedido_desistido`. O `local` vai ao `entidade_id` da exportação e às URLs (abas, CSV,
impressão). Testes: `src/modules/relatorios/fase-b.test.ts`.

**Divergência conhecida**: o marcador "Retorno previsto" da agenda da nutricionista usa a previsão do atendimento **mais novo** (sem
previsão nele, sem marcador); o da recepção, e o relatório de Agenda das duas sessões, usam a do último atendimento **com**
previsão (a função `app_previsoes_de_retorno`, RN-510).


## 5.16 Formulários para imprimir (Plano 29, PR 2)

Conferido no branch `plano-29-c` em `8d370e9b` (T6, T7, o commit de textos do PDF da revisão de normas da T6, `73f74ef3`, e
os Minors da revisão de interface da T7; 24/11/2026), contra a spec
`docs/superpowers/specs/2026-11-17-nutridebby-29-google-tarefas-formularios-design.md` (US-603 a US-605, RN-622 a RN-628,
RN-639, §4.1, §6.2 e §7) e o plano (Tasks 6 e 7). O PR 2 não tem migration: usa `formularios_impressao` e o tipo
`formulario_pdf` como o PR 1 os deixou ([§2.12](02-banco-de-dados.md#212-tarefas-notas-formulários-e-google-agenda-no-banco-plano-29-pr-1)).
As filas, a troca do PDF e a limpeza estão em [§6.14](06-worker-seguranca-operacao.md#614-formulários-para-imprimir-no-worker-plano-29-pr-2);
os testes em [§7.15](07-testes-qualidade-e-processo.md#715-testes-do-plano-29-pr-2).

O formulário é uma ficha **em branco** com a marca do consultório (anamnese de cada modelo usável e a folha de avaliação
física), para preencher à mão na consulta. O PDF não leva nenhum dado de paciente (CS-604, TN-D28): é arquivo do
consultório (`formulario_pdf`, sem dono, fora de `TIPOS_DO_PACIENTE`), fora da exportação e da anonimização, e o acesso não
grava auditoria (sem paciente). Só a sessão `nutri` pede, vê e baixa (RN-600); o paciente, o público e a conta não leem a
tabela (`staff_only`).

### 5.16.1 Módulo `src/modules/formularios/`

| Arquivo | O que faz | Quem importa |
|---|---|---|
| `constantes.ts` | Puro: `LAYOUT_VERSAO` (**2**, `:7`), `PEDIDO_RECENTE_MS` (2 min), `PENDENTE_MAX_MS` (30 min), `ARQUIVADO_MAX_MS` (30 dias), `ORFAO_MAX_MS` (1 h) e os textos `MSG_FORMULARIOS` (`:18`) | Tela, módulo, renderizador |
| `formularios.ts` | Pedidos, lista, situação e caminho do PDF; a chave | App (tela, action, rotas), o job e a semente do E2E |
| `folha-avaliacao.ts` | Puro: a folha de avaliação física a partir das constantes da antropometria (RN-628) | O job |
| `formulario-pdf.tsx` | O renderizador `@react-pdf/renderer` (RN-624, RN-625) | **Só o worker** (pelo job) |
| `formulario-pdf-job.ts` | Geração, expiração e limpeza ([§6.14](06-worker-seguranca-operacao.md#614-formulários-para-imprimir-no-worker-plano-29-pr-2)) | **Só o worker** (`src/worker/index.ts:60`) |

**Regras comuns** (`formularios.ts`). Toda função com `ctx` confere `ctx.role === 'nutri'` **antes** de abrir a transação
(`exigirNutri`, `:41`: `Error('formularios: só a sessão nutri')`); toda consulta por `withTenant`. Os tipos disponíveis
são `anamnese` e `avaliacao_fisica` (`TIPOS_DISPONIVEIS`, `:30`): o `questionario` (US-605) espera o Plano 27 (a função de
modelos de questionário e o filtro de `finalidade`). Modelo arquivado, sugestão da IA não aprovada, de outro consultório,
id inválido ou tipo indisponível viram `FormularioIndisponivelError` (`:33`, mensagem = `MSG_FORMULARIOS.indisponivel`).

**A chave** (RN-622, TN-D48, TN-D77). `chaveDoFormulario` (`:50`) é o sha256, em hexadecimal, do JSON
`[layout, modeloAtualizadoEm, nome_exibicao, nome_profissional, crn, logo_path, cor_primaria]` (em JSON, campos vizinhos não
se confundem: nome profissional vazio × CRN). `modeloAtualizadoEm` é o `toISOString()` do `Date` que o Drizzle lê de
`anamnesis_templates.updated_at`, igual no pedido (app) e no job (worker), e `null` na folha de avaliação física.
`chaveAtual(modelo, marca)` (`:80`) monta a chave com `LAYOUT_VERSAO`; `marcaNaTransacao(tx, tenantId)` (`:58`) lê **só**
os cinco campos da marca (nunca `tenants.updated_at`, que muda com a cota de IA, os avisos, o DPA e a agenda). Mudou o
modelo, o nome do consultório, o nome profissional, o CRN, o logo ou a cor → a chave muda e o PDF pronto deixa de valer.
Mudou o desenho do PDF → `LAYOUT_VERSAO` sobe e todo PDF pronto volta a "Gerar PDF" (foi o que a revisão de normas da T6
fez, de 1 para 2: o comentário em `constantes.ts:7` registra o porquê).

**O modelo usável** (TN-D49, RN-125). `modeloDoFormulario(tx, tipo, modeloId)` (`:71`): a avaliação física só sem modelo
(`{ modelo: null }`); a anamnese só com `buscarModeloUsavelNaTransacao` (`src/modules/pacientes/anamnese.ts:245`, nova no
PR 2: a mesma regra de `buscarModeloUsavel` — ativo e, se sugerido pela IA, já aprovado —, na transação de quem chama).

| Função | Linha | O que faz |
|---|---|---|
| `listarFormularios(ctx)` | `formularios.ts:96` | As linhas da tela: um item por modelo de `listarModelosUsaveis` (`anamnese.ts:47`, numa transação própria), a folha de avaliação física sempre, `questionario: null` (sem o Plano 27). Para cada linha, o pedido de `formularios_impressao` com o mesmo tipo e modelo; `pronto` ou `pendente` com a chave velha voltam a `nunca` ("Gerar PDF", US-603 "Modelo alterado"); `falhou` e `sem_cota` ficam ("Tentar de novo") |
| `pedirFormulario(ctx, { tipo, modeloId }, { boss })` | `:139` | "Gerar PDF" e "Tentar de novo". Na mesma transação: confere o modelo (recusa sem gravar linha); calcula a chave; `INSERT … ON CONFLICT DO NOTHING` (a UNIQUE `NULLS NOT DISTINCT` do PR 1) e, se nasceu, enfileira; se já havia, relê a linha `FOR UPDATE`: `pronto` da mesma chave → só devolve; `pendente` da mesma chave com `pedido_em` há menos de 2 min (relógio do banco: `clock_timestamp()`) → devolve sem enfileirar; senão regrava `chave` e `status = 'pendente'` (o gatilho regrava `pedido_por` e `pedido_em`) e enfileira. Um `pendente` recente de **outra** chave também é regravado: o job dele vê a chave nova e sai sem gerar |
| `situacaoDoFormulario(ctx, id)` | `:189` | Só o `status` (a rota de consulta da tela). Id inválido ou de outro consultório → `null` |
| `caminhoDoFormulario(ctx, id)` | `:202` | O caminho do PDF e o rótulo, **só** com a linha `pronto` **e** a chave atual (o modelo ainda usável e a marca de agora; revisão da T6). Chave velha, modelo arquivado ou sugestão que deixou de ser usável → `null` (404 na rota), coerente com a lista, que mostra "Gerar PDF" |
| `nomeDoFormulario(tipo, nome)` | `:84` | O rótulo da linha e o título do PDF: "Anamnese — {modelo}", "Folha de avaliação física", "Questionário — {modelo}" |

O job vai à fila **na transação do pedido** (`boss.send` com `db: fromDrizzle(tx, sql)`): sem commit, sem job. O
`singletonKey = formularioId` é só rótulo (numa fila standard do pg-boss 12 não deduplica, comentário em `:154-155`); a
unicidade vem da trava da linha, da regra dos 2 min e da conferência de status e chave no `registrar` do job. A fila que
recusa o envio (`send` devolve `null`) desfaz o pedido com erro.

### 5.16.2 O PDF (RN-624, RN-625, RN-628, CS-604)

`renderizarFormulario(e: EntradaDoPdf)` (`formulario-pdf.tsx:203`). A entrada tem só três chaves (`:12`): `marca` (`nome`,
`nutricionista` — o nome profissional do Perfil ou `null` —, `crn`, `logo`, `cor`), `titulo` e `conteudo` (as perguntas do
modelo ou a folha). Nenhum dado de paciente chega ao renderizador; o teste das chaves e o do texto extraído (com um paciente
plantado no tenant) provam o CS-604. Todo texto do consultório e do modelo passa por `paraWinAnsi`
(`src/modules/pacientes/prontuario-pdf`): Helvetica padrão. A4, margens de 36 pt.

- **Topo de toda página**: "Paciente: ______________________" (`fixed`, a 22 pt da borda, à direita, fora da faixa que
  muitas impressoras não imprimem; Minors da revisão de interface da T7).
- **Cabeçalho**: o nome do consultório (`nome_exibicao`), "Nutricionista: {nome profissional}" ou, sem o nome profissional,
  "Nutricionista: ________" (**nunca** o nome do consultório nesse rótulo: o job passa `nomeProfissional || null`,
  `formulario-pdf-job.ts:102`), o CRN como está no Perfil (`{crn}` sozinho, sem prefixo) ou "CRN: ________", e o logo
  (imagem PNG lida do disco pelo job; sem logo ou sem arquivo, sem imagem). A borda de baixo do cabeçalho leva a cor do
  consultório (`cor_primaria` ou `COR_PADRAO`).
- **Título** (o rótulo da linha) e a **identificação** em branco: "Nome completo:", "Nome social (se houver):", "Data de
  nascimento:" e "Data: ___/___/______  Horário: ___:___" (data e horário do **atendimento**, não da geração do PDF, que
  serve a muitas consultas).
- **Perguntas** (RN-624), cada uma `wrap={false}` (nunca quebra entre páginas): texto curto → 1 linha; texto longo → 4;
  número → caixa com a unidade; sim/não → dois círculos "Sim"/"Não"; escolha única → "Marque uma opção." e um círculo por
  opção; múltipla escolha → "Marque quantas quiser." e um quadrado por opção; data → "____/____/______". As marcas de
  escolha são **desenhadas** (círculo e quadrado de 4 mm), não "( )" e "[ ]" de texto (spec §7). Obrigatória → " *" no
  rótulo e a legenda "* Resposta obrigatória" (só quando há alguma obrigatória).
- **Folha de avaliação física** (`folhaDeAvaliacao`, `folha-avaliacao.ts`): "Dados" (Peso kg, Altura cm), "Circunferências
  (cm)" (uma linha por item de `CIRCUNFERENCIAS`, `antropometria-constantes.ts`), "Dobras cutâneas (mm)" (uma linha por item
  de `DOBRAS`, `formulas.ts`, com três caixas sob "1ª", "2ª", "3ª") e "Observações" (6 linhas). Cada seção `wrap={false}`.
  A bioimpedância fica fora (TN-D83). Medida nova nas constantes entra na folha sem mexer no arquivo.
- **Fim da última página** (`wrap={false}`): o bloco de assinatura, uma linha por parte: "Nutricionista responsável:
  ______", "CRN (nº e região): ______", "Assinatura e carimbo: ______", "Data: ___/___/______  Horário: ___:___".
- **Rodapé de toda página** (`fixed`, por `top: 807.89`, molde SUS-99 do `plano-pdf.tsx`): "Depois de preenchido, este
  formulário faz parte do prontuário e é sigiloso. · Página {n} de {total}".
- Metadados do PDF: `title` = o rótulo, `author` = o nome do consultório, `creator`/`producer` = "NutriDeby".

**Textos provisórios** (revisão de normas da T6, `73f74ef3`; comentário `PROVISÓRIO (aprovação da Debby)` em
`constantes.ts` e "(provisório — aprovação da Debby)" na spec, §6.2, RN-625 e RN-628): "Nome social (se houver):", "Data:
___/___/______  Horário: ___:___" (na identificação e no bloco do fim), "Nutricionista: ________" sem o nome profissional,
"Paciente: ______________________" em toda página e a introdução da tela ("…para preencher à mão na consulta…"). Base
citada: Res. CFN 594/2017, art. 4º, § 1º, I (nome social), art. 5º, I (data e horário do atendimento), art. 8º, I, e Res.
CFN 599/2018, art. 21 (identificação de quem assina). Perguntas ao conselho vão ao **CRN-4** (a Debby é CRN-4/RJ).

### 5.16.3 Tela e rotas

| Rota | O que tem | Arquivo |
|---|---|---|
| `/painel/configuracoes/formularios` | h1 "Formulários para imprimir"; a introdução "Fichas em branco com a sua marca, para preencher à mão na consulta. Elas não levam nenhum dado de paciente."; a região `MensagemComFoco` do topo (`tipo="erro"`) com o texto "indisponível"; as seções (h2) "Anamnese" (`data-guia="formularios-anamnese"`; sem modelo, "Nenhum modelo de anamnese ativo." e o link "Criar modelo" para `/painel/anamnese/modelos/novo`) e "Avaliação física" (`data-guia="formularios-avaliacao"`); "Questionário pré-consulta" só com `questionario` não nulo (Plano 27) | `src/app/painel/configuracoes/formularios/page.tsx` |
| `GET /api/painel/formularios/[id]` | `requireApiNutri(req, { renovar: false })` (polling não é uso da sessão, P12-14); `{ status }` e mais nada, `cache-control: no-store`; outro consultório ou id inválido → 404. Sem auditoria | `src/app/api/painel/formularios/[id]/route.ts` |
| `GET /api/painel/formularios/[id]/pdf` | `requireApiNutri(req)`; `caminhoDoFormulario` → **302** para `signFileUrl(caminho)` (5 min, gerada no clique); o resto (pendente, chave velha, outro consultório, id inválido) → 404, `no-store`. O arquivo baixa como "documento.pdf", o nome que `/api/arquivos` dá a todo PDF (TN-D78). Sem auditoria | `src/app/api/painel/formularios/[id]/pdf/route.ts` |

**A linha** (`Linha`, `page.tsx`). `<li id="modelo-{id}">` (ou `id="avaliacao-fisica"`) com `tabIndex={-1}` (`ancoraDaLinha`,
`url.ts`): o nome, a situação numa região `role="status"` própria e a ação do estado:

| Situação | Texto na região | Ação |
|---|---|---|
| `nunca` (sem pedido, ou `pronto`/`pendente` de chave velha) | — | "Gerar PDF" (formulário POST) |
| `pendente` | `AtualizarFormulario` (abaixo) | — |
| `pronto` | "PDF pronto." | "Baixar PDF": `<a href="/api/painel/formularios/{id}/pdf">` com a classe do botão (não `<Link>`: a rota responde com o 302) |
| `falhou` | "Não foi possível gerar o PDF." (em `text-erro`) | "Tentar de novo" (formulário POST) |
| `sem_cota` | "Espaço de armazenamento esgotado. Fale com o suporte." (`MSG_FORMULARIOS.cota`, o mesmo texto de `MSG_COTA_ESGOTADA`, teste em `formularios.test.ts`; em `text-erro`) | "Tentar de novo" |

Todo botão e link repetido tem o nome acessível "{ação}: {linha}" (`MSG_FORMULARIOS.nomeAcessivel`, ex. "Gerar PDF: Anamnese —
Primeira consulta"; TN-D51).

**`AtualizarFormulario`** (`atualizar-formulario.tsx`, cliente; molde `AtualizarEnquanto` do PDF do plano). O HTML do servidor
é o de quem está sem JavaScript: "Gerando o PDF… Atualize a página em alguns segundos." (RNF-607). Depois de hidratar,
"Gerando o PDF…" e uma consulta a `GET /api/painel/formularios/[id]` a cada 3 s (`CONSULTA_AUTOMATICA`) por até 20 ciclos
(60 s). Quando a situação sai de `pendente`, um `router.refresh()` só (as consultas sobrepostas não recarregam duas vezes).
No teto: "Está demorando mais que o normal. Atualize a página em alguns minutos." e o botão "Atualizar" (nome acessível
"Atualizar: {linha}"), que recarrega, move o foco para a linha (o botão some; Minors da revisão de interface da T7) e
consulta por mais 60 s. Sem rede, tenta de novo no ciclo seguinte.

**`pedirFormularioAction`** (`actions.ts`, Server Action, `requireNutri('/painel/configuracoes/formularios')`). Um
formulário POST por linha (`tipo` e, na anamnese, `modelo` em campos ocultos; funciona sem JavaScript). O `tipo` é
conferido contra `TIPOS_DE_FORMULARIO` (`@/db/schema`); chama `pedirFormulario` com `getBoss()` e
`revalidatePath('/painel/configuracoes/formularios')`. Volta para `?envio=<Date.now()>#{âncora da linha}`: o
`FocoNaAncora key={marcador}` da página (`src/components/foco-na-ancora.tsx`, do Plano 18) remonta a cada `?envio=` e leva o
foco à linha. `FormularioIndisponivelError` ou tipo desconhecido → `?modelo={id}&envio=<n>` (id que não é UUID vira o
marcador fixo `indisponivel`): nada da URL vai para a tela como veio. Outro erro sobe (a página de erro do Next; não há texto
de erro próprio da tela).

**`?modelo=`** (`page.tsx`). Qualquer valor que não seja o `modeloId` de uma linha listada (arquivado, sugestão da IA não
aprovada, outro consultório, lixo) mostra "Este modelo não está disponível para impressão (arquivado ou sugestão da IA ainda
não aprovada)." na região do topo, que recebe o foco (o `marcador` junta o `?modelo=` e o `?envio=`). Do modelo listado,
nada: a âncora leva o foco à linha.

**Entradas da tela.**

- **Hub de Configurações**: o cartão "Formulários para imprimir" — "Anamnese e avaliação física em branco, em PDF." no
  **fim** de `CARTOES` (`src/app/painel/configuracoes/page.tsx:22`).
- **Editor do modelo de anamnese** (`src/app/painel/anamnese/modelos/[modeloId]/page.tsx:36-40`): `<BotaoLink>` "Imprimir em
  branco" (`variante="secundario"`, `data-guia="imprimir-em-branco"`) para `imprimirEmBranco(id)` =
  `/painel/configuracoes/formularios?modelo={id}#modelo-{id}` (`url.ts`), só com `!sugestao && !modelo.arquivadoEm`: some na
  sugestão da IA ainda não aprovada (RN-125) e reaparece depois de "Aprovar modelo"; o editor do modelo arquivado já responde
  404 (teste em `page.test.ts`).

Sem paciente, nada aqui chama `auditRead` nem grava `recordAudit`, e `formularios_impressao` não tem o gatilho de auditoria
(§2.12.2). A recepção (Plano 26) não estava na base do branch: a negação da tela e das rotas a ela entra no rebase (#42).

### 5.16.4 Manual guiado

| Guia | Versão | O que mudou | Fonte |
|---|---|---|---|
| `formularios` (novo) | 1 | `padrao: /^\/painel\/configuracoes\/formularios$/`, **antes** de `configuracoes` em `GUIAS` (o padrão de `configuracoes` engole `/painel/configuracoes/*`; vale o primeiro que casa). Passos com os alvos `formularios-anamnese` e `formularios-avaliacao` e um terceiro sem alvo, "Depois de preenchida": "Guarde a ficha preenchida junto do prontuário: ela faz parte dele. Escanear não dispensa o papel." (**provisório**, pendente do advogado, E-09 item 28, e do CRN-4). Gaveta: o resumo ("…Elas não levam nenhum dado de paciente."), "Passo a passo" (gerar e baixar; a chave — "Mudou o modelo, o nome, o nome profissional, o CRN, o logo ou a cor? A linha volta a "Gerar PDF": o PDF anterior não vale mais."; o "Imprimir em branco") e "Perguntas comuns" (a guarda do papel, sugestões da IA e arquivados, "Tentar de novo" e o suporte) | `src/modules/ajuda/conteudo.ts:415` |
| `modelos` | 3 | Seção de ajuda "Ficha em branco" e o passo com o alvo `imprimir-em-branco` (só existe no editor do modelo de anamnese; nas outras telas do guia o passo abre no centro, sem destaque) | `:355` |
| `configuracoes` | 10 | O resumo cita "formulários para imprimir"; o passo `cartoes-configuracoes` ganhou "Em "Formulários para imprimir", as fichas em branco em PDF." | `:449` |

`/painel/configuracoes/formularios` tem guia próprio (nada em `SEM_AJUDA`); o caso "Plano 29 (T7)" de
`src/modules/ajuda/conteudo.test.ts` confere a ordem, o padrão (`/painel/configuracoes/perfil` continua em
`configuracoes`), os alvos, a frase da guarda do papel e as versões. `src/modules/formularios` entrou em `TSX_FORA` (rótulos
citados pelos guias que moram no módulo). Total: **23** guias em `GUIAS`.

### Divergências do Plano 29 (PR 2) nas telas

Continuação da lista de [Divergências encontradas](#divergências-encontradas). Spec e plano do Plano 29 × código, conferido em
`8d370e9b` (24/11/2026):

40. **`LAYOUT_VERSAO` = 2.** O plano (Task 6, "Interfaces") diz `LAYOUT_VERSAO = 1`; o código nasce em 2 (revisão de normas
    da T6, `73f74ef3`: identificação e textos novos). Sem PDF em produção, o efeito é só o número.
41. **Textos provisórios do PDF e do guia** (§5.16.2, §5.16.4): à espera da aprovação da Debby e, a guarda do papel, do
    advogado (E-09 item 28) e do CRN-4. A spec já os marca "(provisório — aprovação da Debby)".
42. **Pendências do rebase.** Plano 26 (recepção: `/painel/configuracoes/formularios` e as duas rotas fora de
    `ROTAS_DA_RECEPCAO`, o teste "a recepção cai em Sem permissão", US-613; o Plano 26 entrou na `main` no #73), Plano 28 (a
    tela em `TELAS_DO_PAINEL` da busca, TN-D75), Plano 21 (a folha com `GRUPOS_DE_CIRCUNFERENCIA`, as 9 dobras de
    `formulas-composicao.ts`, os diâmetros e a altura do joelho, TN-D83) e Plano 27 (a seção "Questionário pré-consulta",
    US-605, PR 4 com portão). Nenhum estava na base da conferência.
43. **`?modelo=` também no caminho feliz.** A spec manda o editor para `?modelo={id}#modelo-{id}`; a tela só mostra o texto
    "indisponível" quando o id não está na lista. A action, na recusa, volta com `?modelo=` (o marcador fixo `indisponivel`
    quando o valor não é UUID) e o `?envio=` que a spec não cita (o marcador do foco, como nas Tarefas, #32).
44. **Pendente recente de outra chave.** A RN-622 diz "Pendente há menos de 2 min não enfileira de novo"; o código só poupa o
    pendente recente **da mesma chave** (o de outra chave é regravado e reenfileirado, e o job velho sai sem gerar ao ver a
    chave nova).
45. **Download só com a chave atual.** A RN-626 pede a linha do tenant e `pronto`; o código também exige a chave atual e o
    modelo usável (revisão da T6): o PDF de chave velha dá 404, coerente com a lista ("Gerar PDF").
46. **Região da situação.** A spec §7 fala em região `aria-live="polite"` por linha; o código usa `role="status"` (polite
    implícito), como a US-603 ("Gerando o PDF…" com `role="status"`).
47. **Formas do código** (sem efeito na tela): `TIPOS_DE_FORMULARIO` mora em `@/db/schema`, não em `constantes.ts` (spec,
    tabela de arquivos); `gerarFormularioPdf` devolve `'pronto' | 'ignorado' | 'falhou' | 'sem_cota'` (plano: `void`);
    `EntradaDoPdf.marca.nutricionista` é `string | null` (o "Nutricionista: ________"); `folhaDeAvaliacao()` devolve também
    `colunasDasMedidas` e `observacoes` fora de `secoes`.
48. **Guarda da RN-637 ainda não existe.** "`src/modules/ia/**` não importa `@/modules/formularios`" está no plano para o
    `guardas.test.ts` do Google Agenda (Task 9, PR 3). No PR 2 só a guarda de grafo da RN-639 (o renderizador e o job fora do
    Next) existe.
Plano 19 (Plano alimentar 2, PR do código; conferido em `a7978a6`, 17/11/2026, antes do merge):
28. **RN-247 (f): "os lembretes respeitam o dia".** Respeitam nos slots, no "já registrou?", no previsto de hoje e no teto
    ao salvar; os avisos de horário da tela da equipe (`refeicoesForaDaJanela`) continuam olhando o plano inteiro, então a
    refeição fora da janela de um só dia aparece no aviso todo dia (registrado no fechamento da Tarefa 10d; a spec não
    trata os avisos).
29. **RN-248: a janela da lista de compras sem nenhuma refeição com alimento.** A spec tem os dois textos do texto livre;
    o código acrescenta "Nenhuma refeição com alimentos do seu plano cai nesses dias. Aumente o número de dias."
    (`MSG_COMPRAS.semRefeicaoNosDias`, revisão da Tarefa 10a, "texto fora da spec, para aprovação"), em vez de uma lista
    vazia sem texto.
30. **RN-253 e a exportação: cópia de lista fora do formato.** `lerCopiaDaLista` (zod estrito) é usado também na
    exportação do titular: uma cópia de `plano_listas_substituicao.conteudo` fora do formato derruba o ZIP inteiro
    (Minor prioritário da Tarefa 10d, apontado por dois revisores; a exportação é obrigação legal). Hoje só o módulo
    grava a cópia, no formato que o leitor confere. Vai ao backlog (P19-B).


## 5.17 Google Agenda: conexão, tela e varredura (Plano 29, PR 3, T8 a T10; PD-75)

Sem migration: as duas tabelas (`google_agenda_conexoes`, `google_agenda_eventos`) vieram no PR 1 ([§2.12](02-banco-de-dados.md#212-tarefas-notas-formulários-e-google-agenda-no-banco-plano-29-pr-1)). O PR 3 sobe para
produção **sem credenciais**: a tela mostra "Indisponível" até o dono fazer a P-T1 (`docs/operacao/google-agenda.md`).

**Módulo** `src/modules/google-agenda/`: `constantes.ts` (escopos, janela, limites, `MSG_GOOGLE`), `ambiente.ts` (`credenciaisDoGoogle`:
as duas variáveis juntas ou `null`), `oauth.ts` (PKCE S256, `state` de 32 bytes, cookie `__Host-nd-google` selado com a finalidade
`google-oauth-estado`, 10 min, amarrado a consultório e usuária), `token.ts` (**único** arquivo que lê ou grava `refresh_token_selado`,
finalidade `google-agenda-refresh:{tenantId}`; `accessToken` lê o selado numa transação `worker` curta, fecha e só então renova,
TN-D85), `conexao.ts` (`lerConexao` sem token, `salvarNome`, `pedirEnvio`, `pedirDesconexao`, `estadoAntesDeConectar`,
`situacaoDaConexao`; todas conferem `ctx.role === 'nutri'` antes da transação), `evento.ts` (puro: corpo por lista fechada de
chaves, `idDoEvento` = `nd` + `c`/`b` + uuid sem hífens, `hashDoEvento`, `primeiroNomeEInicial`), `api.ts` (Calendar API por
`fetch`, 15 s, códigos de erro; o corpo da resposta nunca sai), `sincronizar.ts` e `desconectar-job.ts` (só worker, RN-639),
`compartilhamentos.ts` (a seção do `dados.json`, RN-631).

**Rotas** (`src/app/api/painel/google-agenda/`, todas GET, `requireApiNutri` primeiro): `conectar` (grava o cookie e vai ao Google;
conexão `ativa`/`desconectando` volta à tela com `?erro=conta|ocupado` sem ir ao Google), `retorno` (confere estado → troca o código →
**lê o estado da conexão antes de criar a agenda** → `calendars.insert` ou reaproveita a agenda da reconexão → `gravarConexaoComToken`
sob `FOR UPDATE`; corrida = apaga só a agenda desta requisição; **nunca `revoke` no retorno recusado**, TN-D69) e `situacao`
(`{ estado, ultimoEnvioEm }`, sem renovar a sessão). Sem credenciais, `conectar` e `retorno` respondem 404 **depois** da sessão (a
guarda `acesso-negado.test.ts` exige 403 para quem não é da equipe).

**Tela** `/painel/configuracoes/google-agenda` (cartão no fim de `CARTOES`; guia `google-agenda` antes de `configuracoes`, que sobe
para a versão 14): "Como funciona", os quatro estados (não conectada, `ativa`, `reconectar`, `desconectando`), "Indisponível" sem
credenciais, nome do paciente (`nome-form.tsx`: sem JavaScript as duas caixas ficam visíveis e o servidor confere a confirmação
sob a trava; com JavaScript a confirmação aparece só na transição desligado → ligado), `AtualizarConexao` (3 s, teto de 60 s, depois
`MSG_GOOGLE.demora`) e `?ok=`/`?erro=` só de listas fechadas, na região `role="status"` com o foco. "Conectar" é um `<a>` (C-611).

**Varredura** (`sincronizarTenant`, RN-613 a RN-619, job `google-agenda`; `google-agenda-varredura` agenda de 2 em 2 min só com
credenciais): lê a conexão, as origens (consultas com `STATUS_OCUPA` + `realizada` + `faltou`, bloqueios; janela de −30 a +365
dias no fuso) e os eventos já enviados; linha de outra agenda sai da tabela sem chamar o Google; **apagar primeiro**, depois enviar
por proximidade de hoje, no máximo 300 chamadas e 120 s por rodada. Antes de cada insert/patch, transação curta com a conexão
`FOR SHARE` (`ativa` e mesma agenda) grava a **intenção** (`conteudo_hash` nulo) e, se o corpo leva nome, o `exportar`
(`entidade_id` = a consulta, ator nulo); a chamada vai **sem transação aberta**; outra transação curta com a mesma trava grava o
hash. Recusas: `invalid_grant` ou 401 → `token_revogado`, 404 ao criar evento → `agenda_apagada`, `UPDATE … WHERE estado = 'ativa'
AND calendario_id = <lido>` e um e-mail `google_agenda_reconectar` por nutricionista, no máximo a cada 24 h; 429/403 de limite/5xx
param a rodada e marcam `ultima_falha_em`/`falhando_desde` (a tela avisa depois de 6 h).

**Desconexão** (`desconectarTenant`, fila `google-agenda-desconectar`, 3 tentativas): lê `calendario_id` e o token → apaga a agenda
e revoga o token sem transação → trava `FOR UPDATE` e `DELETE … WHERE estado = 'desconectando' AND calendario_id = <lido>`; só
com linha apagada, apaga os eventos. A última tentativa apaga assim mesmo; roda com o consultório suspenso (RN-630).

### Divergências do Plano 29 (PR 3) nas telas e no worker

| # | Spec ou plano | Código | Decisão |
|---|---|---|---|
| 1 | Plano, T8: `conectar`/`retorno` "sem credenciais → 404; `requireApiNutri`" (404 primeiro) | A sessão vem **antes**: sem credenciais, quem não é da equipe vê 403 e a nutricionista, 404 | A guarda `acesso-negado.test.ts` exige 403 em toda rota de `/api/painel` para paciente e admin |
| 2 | Plano, T9: `api.ts` e `evento.ts` na T9 | Entram com a T8a (as rotas usam `criarApi`/`agendaExiste`/`apagarAgenda`); os testes ficam na T9 | Ordem dos commits, sem efeito no comportamento |
| 3 | Plano, T10a: `desconectarTenant(d, { db, fetch, enderecos, ultimaTentativa })` | Ganha `credenciais` (ID e segredo ou `null`): sem credenciais no ambiente não há como renovar o token, e a desconexão só apaga o que é do banco | Evita conexão presa em `desconectando` se as variáveis saírem do Easypanel |
| 4 | Spec, RN-612/RN-631: `compartilhamentos` em `exportacao-job.ts` | A consulta mora em `src/modules/google-agenda/compartilhamentos.ts` (`compartilhamentosDoTitular`), chamada por `montarDados`; a chave sai do JSON quando não houve envio | Mantém `exportacao-job.ts` fino; o grafo da guarda (portal e IA não importam o módulo) segue verde |
| 5 | Spec, RN-616: "diferenças ordenadas pela proximidade de hoje" | Os **apagamentos** vêm primeiro (a origem sumiu, não há data para ordenar) e saem do Google antes de qualquer envio | O que deixa de existir (cancelada, titular bloqueado) sai primeiro |
| 6 | Plano, T8a: `agendaExiste` devolve `boolean \| { erro }` | 403 que não é de limite também é `false` (a agenda não é da conta conectada); só o 403 de limite vira erro | Reconexão com **outra** conta Google cria uma agenda nova (TN-D70, TN-D82) em vez de falhar |
| 7 | `CLAUDE.md`, regra 1 | A `main` tem as regras 1 e 2 repetidas no arquivo; a frase do Plano 29 entra na última linha da regra 1 | Não consertei a duplicação (fora do escopo do PR 3) |

## 5.18 Pesquisa de satisfação (NPS) (PD-135)

Spec: `docs/superpowers/specs/2026-12-15-nutridebby-nps-design.md` (RN-NPS-01 a RN-NPS-14). Banco em
[§2.z](02-banco-de-dados.md#2z-pesquisa-de-satisfação-nps-pd-135-migrations-0167-e-0168).

**Módulo** `src/modules/nps/`: `constantes.ts` (limites e `MSG_NPS`; puro, sem banco: o formulário cliente, o e-mail e o push
leem daqui), `regras.ts` (puras: `categoria`, `contar`, `calcularNps`, `validarResposta`, `dentroDos90Dias`, `consultaNaJanela`,
`noHorarioDoEnvio`), `envio-job.ts` (`processarPesquisasNps`), `paciente.ts` (`pesquisaAberta`, `pesquisaParaResponder`,
`responderPesquisa`, `dispensarPesquisa`; só `sessaoDePacienteComConta`), `configuracao.ts` (`definirPesquisaNps`, só `nutri`),
`relatorio.ts` (`relatorioNps`, a seção `nps` dos Relatórios) e `titular.ts` (exportação e anonimização; o único arquivo do
módulo que a LGPD importa).

**Worker**: fila `nps-pesquisas` (`src/jobs/queues.ts`: `retryLimit` 1, 300 s), agendada às `7 * * * *` (de hora em hora, fuso de
São Paulo) em `src/worker/index.ts`. Por consultório, duas transações: **criar** (só `ativa`, com `nps_ativado_em`, das 9h às 20h no
fuso dele; consultas `realizada` com fim entre 24 h e 72 h atrás e depois de `nps_ativado_em`; titular `ativo`, não anonimizado e
com `user_id`; sem pesquisa da consulta nem nos 90 dias; uma por paciente, a consulta mais recente; lote de 200; cada uma num
SAVEPOINT com a trava consultiva do titular, o titular `FOR KEY SHARE SKIP LOCKED`, os 90 dias relidos depois da trava e o INSERT
`ON CONFLICT DO NOTHING`; com a linha devolvida, `notifications` `push` e, com e-mail, `email`, tipo `nps_pesquisa`, e
`dispararEnvio`; a comparação `eq(appointments.status, 'realizada')` está em `EXCECOES` de `status-guarda.test.ts`) e **manter** (a `enviada` vencida ou de titular que saiu vai a `expirada`, com a pesquisa `FOR UPDATE SKIP LOCKED`
e o titular `FOR KEY SHARE SKIP LOCKED`). Nunca trava `tenants`; nunca espera linha alheia. Log só com contagens, ids, etapa e
SQLSTATE.

**Avisos** (`src/modules/notificacoes/`): `nps_pesquisa` em `TipoNotificacao`, `ROTULO_TIPO` ("Pesquisa de satisfação") e
`TIPOS_FORA_DA_RECEPCAO`; `emailDaNotificacao` monta o e-mail `nps_pesquisa` (`src/email/templates.tsx`: "Como foi o seu
atendimento?", botão "Responder no app" para `/p/pesquisa?v={tenant}`); `pushDaNotificacao` usa `AVISOS_DO_PORTAL.nps_pesquisa`
(texto neutro, abre `/p/pesquisa`); `motivoParaIgnorar` ignora o aviso do titular sem conta (`paciente_inativo`); nada por WhatsApp.

**Portal**: `/p/pesquisa` (`src/app/p/(portal)/pesquisa/`: `page.tsx`, `pesquisa-form.tsx` cliente, `actions.ts`), tela de detalhe
de Hoje (`SECOES_DO_PORTAL`: `tambem` de Hoje). O formulário: `fieldset` com a pergunta na `legend`, 11 rádios (`sr-only`) dentro de
rótulos de 44 px com o número à vista e `aria-label` "Nota n de 10", a escala em `aria-describedby`, textarea com o contador "{n}
de 500" (sem `maxLength`), o aviso de identificação, "Enviar" e, noutro formulário, "Agora não" (os dois com
`semResetAutomatico`). A nota escolhida: borda dupla `border-marca`, negrito sublinhado e "✓" (nunca só cor); grade de 6 colunas
`minmax(2.75rem,1fr)` com vão de 6 px a 360 px. Busca do painel: a tela no catálogo (`src/modules/busca/telas.ts`), só da
nutricionista. O retorno vem de `?ok=respondida|dispensada` (lista fechada). Cartão `CardPesquisa` em Hoje
(`inicio/card-pesquisa.tsx`), logo depois do questionário, lido por `pesquisaAberta` (só id e prazo; sem `auditRead`).

**Painel**: Relatórios › "Satisfação (NPS)" — seção `nps` em `SECOES` (última; `SECOES_SEM_LOCAL` com `planos`, `secaoTemLocal`),
página `src/app/painel/relatorios/nps/page.tsx` com **`requireNutri`** (fora de `ROTAS_DA_RECEPCAO`), conteúdo em
`secao-nps.tsx` (bloco da nota com as contagens e os percentuais, NPS por mês com `BarrasPorMes` — promotores `fill-ok`, neutros
`fill-aviso`, detratores `fill-erro` — e a tabela; a lista com o nome exibido e link para a ficha na tela e o nome de registro na
impressão; o anonimizado sem nome nem motivo), CSV em `relatorios/csv.ts` (`nps`), exportação por paciente em
`relatorios/registro.ts` (`SECOES_NOMINAIS`). `relatorioNps` grava **um** `auditRead` por visualização da lista (entidade `nps`,
`entidade_id` = `lista|{de}..{ate}`, sem paciente; só com resposta). Com 1 a 4 respostas, a nota vem com a ressalva "Poucas
respostas" (tela e CSV); o NPS arredonda o meio para longe do zero nos dois lados.
Configurações: `configuracoes/nps-secao.tsx` + `definirNpsAction` (`?nps=salva#nps-titulo`).

**LGPD**: `atenderPedidoExclusao` chama `apagarMotivosDoTitular` (sessão `nutri`) depois do UPDATE que leva a `bloqueado` — o
motivo sai na hora, como a opinião —; `anonimizarVencidos` chama de novo depois do UPDATE que grava `anonimizado_em`, e a rede
`redeDasPesquisasNps` (`apagarMotivosDosBloqueadosEAnonimizados`) roda no início de cada consultório; o `dados.json` ganhou `pesquisasDeSatisfacao` (depois de `opinioes`).
Auditoria: entidade `nps` em `ENTIDADE_ROTULO` ("Pesquisa de satisfação (NPS)"); o `criar` do gatilho aparece como "Enviou
pesquisa de satisfação".

**Guias**: Relatórios v3 (a aba e o registro da lista), Configurações v19 (item e passo `nps-config`), portal v12 (item em "Perguntas
comuns").

**Guardas e testes**: `src/modules/nps/{regras,banco,envio-job,relatorio,titular,configuracao,fora-da-ia}.test.ts`, as telas
(`p/(portal)/pesquisa/*.test.ts`, `inicio/page.test.ts`, `painel/relatorios/page.test.ts`, `configuracoes/nps-secao.test.ts`), o
isolamento, `tipos.test.ts`, `colunas-decididas.test.ts`, `rls-guard.test.ts` e `audit-guard.test.ts`.

