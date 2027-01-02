# 4. Módulos clínicos e de plataforma

Este capítulo descreve os três blocos de domínio que sustentam o consultório:

- **Plataforma** (`src/modules/plataforma/`): contas, convites, perfil e marca, armazenamento, monitoramento, métricas e preferências.
- **Pacientes e prontuário** (`src/modules/pacientes/`): cadastro, etiquetas, anamnese, antropometria, gasto energético, exames, atendimentos, evolução e LGPD.
- **Alimentos e plano alimentar** (`src/modules/alimentos/`, `src/modules/plano-alimentar/`).
- **Ficha do paciente** (`src/modules/ficha/`, Plano 18): abas Início e Perfil, cabeçalho com a última avaliação e o registro de seções do Início ([§4.2.10](#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1)); no PR 2, a nota "Cadastro incompleto" e o "No app do paciente" ([§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)), ao lado do cadastro complementar (`patient_cadastro`, CPF) e da lista nova de `src/modules/pacientes/`.
- **Exames do consultório** (`src/modules/exames/`, Plano 22, PR 2): catálogo de exames com faixas e modelos de nota, modelos de solicitação, lançar do catálogo, editar com versão, detalhe com classificação e "Ver referência", nota de interpretação e comparativo ([§4.2.12](#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2)).
- **Questionário pré-consulta** (`src/modules/questionarios/`, Plano 27, PR 2): modelos e envio automático, envio ao paciente, link sem login, resposta no app, cópia para a anamnese e LGPD ([§4.2.14](#4214-questionário-pré-consulta-plano-27-pr-2)).
- **Metas do paciente** (`src/modules/metas/`, Plano 27, PR 3): biblioteca de modelos e sugestões, metas na ficha, registro do dia no app, seção do Início e LGPD ([§4.2.15](#4215-metas-do-paciente-plano-27-pr-3)).

Fonte de verdade: o código. Cada afirmação cita arquivo e linha (ou função). Decisões citadas como "Plano NN, Dx" vêm de `docs/superpowers/plans/`. Regras "RN-xx", "RNF-xx", "US-xxx" e "CS-xx" vêm da spec (`docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md` e `…-historias.md`). "Regra n do CLAUDE.md" é a regra obrigatória n de `CLAUDE.md` do projeto.

## 4.0 Convenções que todos os módulos seguem

| Convenção | Como aparece no código | Onde |
|---|---|---|
| Tabela com `tenant_id` só dentro de `withTenant(ctx, fn)` | Todo serviço recebe `ctx: TenantContext` e abre a transação com `withTenant` | `src/db/tenant.ts`; regra 1 do CLAUDE.md |
| Id da URL validado antes do banco | `idValido(id)` (`z.guid()`); id inválido vira "não encontrado", nunca erro 500 | `src/modules/pacientes/base.ts:40` |
| Escrita no prontuário trava o paciente | `carregarPacienteParaEscrita(tx, id)`: `SELECT … FOR UPDATE`; bloqueado ou anonimizado lança `PacienteBloqueadoError`; arquivado continua editável | `src/modules/pacientes/base.ts:47` |
| Leitura de dado de saúde é auditada | `auditRead(tx, {entidade, entidadeId, patientId})` na mesma transação; escritas viram `audit_log` pelo gatilho `audit_row_change` | `src/modules/plataforma/audit.ts:28`; regra 8 do CLAUDE.md |
| Erros por campo | Cada módulo tem uma classe `XxxError` com `erros: Record<campo, mensagem>` e textos em pt-BR da spec | ex.: `PacienteError` (`pacientes/base.ts:18`), `PlanoError` (`plano-alimentar/erros.ts:28`) |
| Datas "do dia" no fuso do tenant | `hojeNoFuso(fuso, agora)`, `idadeEm(nascimento, data)` | `src/modules/pacientes/datas.ts:16,23`; RN-06 |
| Arredondamento | `arredondar(v, casas)` por notação exponencial (meio para cima, sem erro de ponto flutuante); `formatarDecimal` com vírgula e sem separador de milhar | `src/lib/numero.ts:33,39`; RNF-12 |
| Ordem de travas | paciente → tenant (cota) → registro do arquivo/plano. Toda função que mexe em arquivo de paciente ou em plano respeita essa ordem para evitar deadlock | comentários em `armazenamento.ts:62`, `rascunho.ts:168`, `plano-pdf-job.ts:30` |

Entidades de auditoria das tabelas deste capítulo (gatilho instalado por `app_enable_audit` nas migrations):

| Tabela | Entidade no `audit_log` | Migration |
|---|---|---|
| `patients` | `patients` (coluna de id `id`) | `drizzle/0017_rls_pacientes.sql` |
| `patient_tag_links` | `etiquetas` | `drizzle/0020_rls_etiquetas.sql` |
| `anthropometry` | `antropometria` | `drizzle/0022_rls_antropometria.sql` |
| `energy_calcs` | `gasto_energetico` | `drizzle/0024_rls_gasto_energetico.sql` |
| `anamneses` | `anamnese` | `drizzle/0026_rls_anamnese.sql` |
| `consultations` / `consultation_notes` | `atendimentos` / `notas_privadas` | `drizzle/0028_rls_atendimentos.sql` |
| `exams` | `exames` | `drizzle/0030_rls_exames.sql` |
| `privacy_requests` | `pedidos_titular` | `drizzle/0033_rls_privacidade.sql` |
| `data_exports` | `exportacoes` | `drizzle/0035_rls_exportacoes.sql` |
| `meal_plans`, `meals`, `meal_items` | `plano_alimentar` | `drizzle/0045_rls_planos_alimentares.sql` |
| `exam_interpretacoes` | `exames_nota` (Plano 22, EP-D61) | `drizzle/0128_rls_exames_catalogo.sql` |
| `exam_versoes` | `exames_versoes` (Plano 22) | `drizzle/0128_rls_exames_catalogo.sql` |

Tabelas sem `patient_id` (`anamnesis_templates`, `patient_tags`, `foods`, `food_measures` e, do Plano 27, `metas_modelos`) não têm gatilho.
Tabelas sem `patient_id` (`anamnesis_templates`, `patient_tags`, `foods`, `food_measures`) não têm gatilho.
Plano 22: `exames_catalogo` e `exames_modelos_solicitacao` também não (bibliotecas do consultório, sem paciente).

---

## 4.1 Plataforma

### 4.1.1 Contas de nutricionista e convites (US-001, US-002, US-004)

**Arquivos:** `src/modules/plataforma/contas.ts`, `convites.ts`, `dpa.ts`, `suspensao.ts`, `tenant-status.ts`, `admin-bootstrap.ts`; desde o Plano 26 (PR 2), `equipe.ts`, `equipe-textos.ts`, `membro-da-equipe.ts` e o termo em `textos-versionados.ts`.

**Tabelas:** `tenants` (sem RLS, sem `tenant_id`), `user`/`account`/`session` (Better Auth, exceção de RLS), `invites` e `consents` (com `tenant_id`, mas em `RLS_EXCEPTIONS`); desde o Plano 26, `equipe_membros` (RLS, `staff_only`; [§2.5.14](02-banco-de-dados.md#2514-equipe-do-consultório-equipets-plano-26)).

| Função | O que faz | Onde |
|---|---|---|
| `criarContaNutri(input)` | Valida (`novaContaSchema`), cria `tenants` + `user` (`appRole = 'nutri'`, sem senha) + convite de 72 h + e-mail, **na mesma transação**. Pré-checa slug e e-mail para mensagem amigável; em corrida, decide a `UNIQUE` (`tenants_slug_unique`, `user_email_unique`) | `contas.ts:59` |
| `reenviarConvite(tenantId)` | Trava a nutricionista (`FOR UPDATE`), recusa se a conta está suspensa (`conta_suspensa`) ou se ela já tem senha (`ja_tem_senha`), gera convite novo | `contas.ts:89` |
| `listarContas(db?, now?, { busca, depois, antes, limite })` | Lista do admin: só `tenants`, `user`, `account`, `invites`. Calcula o estado do convite (`aceito`/`pendente`/`expirado`/`sem_convite`). **P09-07 (Plano 13, T11):** devolve `PaginaDeContas` (`contas`, `anterior`, `proxima`, `busca`), 50 por página (`CONTAS_POR_PAGINA`); cursor = id de um consultório (`?depois=`/`?antes=`, validado como uuid; inválido ou sem linhas = primeira página, mantendo a busca), comparação `(created_at, id)` com a linha do cursor **no banco** (sem perder os microssegundos), ordem `created_at desc, id desc`; busca (`trim`, até 100, `BUSCA_CONTAS_MAX`) por `position(lower(busca) in lower(nome · slug))` ou `exists` de **qualquer** nutricionista do consultório com o e-mail — `%` e `_` literais, parâmetro ligado; **uma linha por consultório** (`left join lateral … limit 1`: o e-mail mostrado é o da primeira nutricionista). As quatro métricas `admin_metricas_*` continuam calculadas para todos os consultórios (D-P5); a página `/admin` só desenha as linhas da página, com o formulário GET `role="search"` ("Buscar por nome, endereço ou e-mail", "Buscar", "Limpar busca", em `GET_PERMITIDOS`), "Nenhuma conta encontrada." e a navegação "Anterior"/"Próxima". Depois de uma ação, o redirecionamento volta à primeira página sem a busca (desvio 8 do Plano 13). **Plano 16 (T17):** a lista ficou enxuta — conta, situação, convite, pacientes ativos, "Consultas no mês" e "Abrir" (o armazenamento fica só na página da conta) (tabela a partir de 640 px; cartões no celular); cotas, liberações, métricas e ações de cada conta foram para a página da conta (`/admin/contas/<id>`), e as ações dela voltam a essa página | `contas.ts:164` |
| `contaPorId(tenantId, db?, now?)` (Plano 16, T17) | A mesma consulta da lista (`LINHA_DA_CONTA`, só `tenants`/`user`/`account`/`invites`), por id, para a página da conta; id que não é uuid ou não existe → `null` (a página responde 404) | `contas.ts:230` |
| `resumoDasContas(db?, now?)` (Plano 16, T17) | `{ ativas, suspensas, convitesPendentes }` de **todas** as contas (não só da página ou da busca), com a mesma regra de convite pendente da lista; a linha de resumo do topo de `/admin` | `contas.ts:244` |
| `criarConvite(q, userId, now, alvo)` | Apaga convites pendentes do usuário e grava um novo; guarda só o SHA-256 do token; devolve o token em claro só para o e-mail. Desde o Plano 26, o alvo é obrigatório: `{ tipo: 'nutri' }` ou `{ tipo: 'recepcao', tenantId }` (72 h nos dois) | `convites.ts:37` |
| `inspecionarConvite(q, token)` | Estado do token (`valido`/`expirado`/`invalido`); token fora do formato (`/^[A-Za-z0-9_-]{43}$/`) nem chega ao banco. Desde o Plano 26, aceita os tipos `nutri` e `recepcao`, devolve o `tipo` e o nome do consultório e só vale para a conta do papel do convite (a da recepção, do mesmo consultório) | `convites.ts:55` |
| `aceitarConvite(input)` | Primeiro acesso: token conferido sem trava **antes** de tudo (desde o Plano 26: o tipo do convite decide o aceite), aceite obrigatório (o DPA ou, no convite da recepção, o termo de confidencialidade), política de senha, só então o argon2 (T6-R2a); depois a transação: trava o usuário (e confere que ainda é do papel do convite), consome o convite com `UPDATE … WHERE usado_em IS NULL`, grava a senha, marca e-mail verificado e registra o DPA — ou, na recepção, o `sigilo-equipe-<versão>` com o consultório e o IP, sem DPA | `convites.ts:98` |
| `criarContaNutri(input)` | Valida (`novaContaSchema`), cria `tenants` + `user` (`appRole = 'nutri'`, sem senha) + convite de 72 h + e-mail, **na mesma transação**. Pré-checa slug e e-mail para mensagem amigável; em corrida, decide a `UNIQUE` (`tenants_slug_unique`, `user_email_unique`) | `contas.ts:87` |
| `reenviarConvite(tenantId)` | Trava a nutricionista (`FOR UPDATE`), recusa se a conta está suspensa (`conta_suspensa`) ou se ela já tem senha (`ja_tem_senha`), gera convite novo | `contas.ts:117` |
| `listarContas(db?, now?, { busca, depois, antes, limite })` | Lista do admin: só `tenants`, `user`, `account`, `invites`. Calcula o estado do convite (`aceito`/`pendente`/`expirado`/`sem_convite`). **P09-07 (Plano 13, T11):** devolve `PaginaDeContas` (`contas`, `anterior`, `proxima`, `busca`), 50 por página (`CONTAS_POR_PAGINA`); cursor = id de um consultório (`?depois=`/`?antes=`, validado como uuid; inválido ou sem linhas = primeira página, mantendo a busca), comparação `(created_at, id)` com a linha do cursor **no banco** (sem perder os microssegundos), ordem `created_at desc, id desc`; busca (`trim`, até 100, `BUSCA_CONTAS_MAX`) por `position(lower(busca) in lower(nome · slug))` ou `exists` de **qualquer** nutricionista do consultório com o e-mail — `%` e `_` literais, parâmetro ligado; **uma linha por consultório** (`left join lateral … limit 1`: o e-mail mostrado é o da primeira nutricionista). As quatro métricas `admin_metricas_*` continuam calculadas para todos os consultórios (D-P5); a página `/admin` só desenha as linhas da página, com o formulário GET `role="search"` ("Buscar por nome, endereço ou e-mail", "Buscar", "Limpar busca", em `GET_PERMITIDOS`), "Nenhuma conta encontrada." e a navegação "Anterior"/"Próxima". Depois de uma ação, o redirecionamento volta à primeira página sem a busca (desvio 8 do Plano 13). **Plano 16 (T17):** a lista ficou enxuta — conta, situação, convite, pacientes ativos, "Consultas no mês" e "Abrir" (o armazenamento fica só na página da conta) (tabela a partir de 640 px; cartões no celular); cotas, liberações, métricas e ações de cada conta foram para a página da conta (`/admin/contas/<id>`), e as ações dela voltam a essa página | `contas.ts:219` |
| `contaPorId(tenantId, db?, now?)` (Plano 16, T17) | A mesma consulta da lista (`LINHA_DA_CONTA`, só `tenants`/`user`/`account`/`invites`), por id, para a página da conta; id que não é uuid ou não existe → `null` (a página responde 404) | `contas.ts:256` |
| `resumoDasContas(db?, now?)` (Plano 16, T17) | `{ ativas, suspensas, convitesPendentes }` de **todas** as contas (não só da página ou da busca), com a mesma regra de convite pendente da lista; a linha de resumo do topo de `/admin` | `contas.ts:270` |
| `criarConvite(q, userId)` | Apaga convites pendentes do usuário e grava um novo; guarda só o SHA-256 do token; devolve o token em claro só para o e-mail | `convites.ts:23` |
| `inspecionarConvite(q, token)` | Estado do token (`valido`/`expirado`/`invalido`); token fora do formato (`/^[A-Za-z0-9_-]{43}$/`) nem chega ao banco | `convites.ts:35` |
| `aceitarConvite(input)` | Primeiro acesso: aceite do DPA obrigatório, política de senha, checagem barata do token **antes** do argon2 (T6-R2a), depois transação: trava o usuário, consome o convite com `UPDATE … WHERE usado_em IS NULL`, grava a senha, marca e-mail verificado, registra o DPA | `convites.ts:66` |
| `registrarAceiteDpa(q, …)` | `INSERT … ON CONFLICT DO NOTHING` em `consents`; só adianta `tenants.dpa_aceito_em` se a linha foi inserida (prova e marca nunca divergem); com a linha da versão já existente e o tenant noutra versão (volta atrás e novo avanço, #153), regrava `dpa_versao` com o `aceito_em` da prova | `dpa.ts:111` |
| `definirIaLiberada(db, tenantId, liberar, adminId, { producao? })` (Plano 11) | Interruptor "IA" da admin (`tenants.ia_liberada`) com `liberar_ia`/`bloquear_ia` em `admin_actions`; em produção (`o.producao ?? emProducao(getEnv())`) recusa liberar (`IaProvisoriaError`) enquanto o aviso ou o aditivo forem `-provisorio` (D22). Só fora de `withTenant` (gatilho `tenants_interruptores_da_admin`) | `contas.ts:300` |
| `registrarAceiteAditivoIa(…)` (Plano 11) | Aceite do aditivo de IA em `consents` (`ia-aditivo-<versão>`, com o `tenant_id`) e `tenants.ia_ativada_em` (a data da ativação em vigor: o `coalesce` só a mantém com a IA ativa — aceite de versão nova, clique repetido, `dpa.ts:150-155`; `desativarIa` a zera, `ativacao.ts:48`, e a reativação grava data nova; o primeiro aceite de cada versão fica em `consents.aceito_em`) e `ia_aditivo_versao`; devolve se a linha é nova. Chamada por `ativarIa` ([§10.2](10-ia.md#102-peças)) | `dpa.ts:144` |
| `suspenderConta` / `reativarConta` | `tenants.status`, revoga as sessões das usuárias do tenant e envia `agenda-tenant` ao worker na mesma transação (o admin nunca toca tabela 🔒) | `suspensao.ts:19,33` |
| `getTenantStatus`, `tenantIsActive`, `buscarTenant`, `buscarTenantPorSlug`, `listarTenantsParaVarredura` | Leituras de `tenants`. `aguardarSuspensao` usa `FOR SHARE` para esperar uma suspensão em curso | `tenant-status.ts:26,49,33,42,54` |

Regras e constantes:

- Convite da nutricionista vale 72 h (`CONVITE_NUTRI_VALIDADE_MS`, `convites.ts:13`). Um convite pendente por usuário (índice único parcial em `invites`; spec §7).
- CRN: `/^CRN-?\d{1,2}\s?\d{3,6}$/i`, gravado em maiúsculas (`contas.ts:14,29`).
- Slug: `^[a-z0-9-]{3,40}$` (`contas.ts:35`).
- Ordem de travas usuário → convite em `aceitarConvite` e `reenviarConvite` (T6-R1) para evitar deadlock 40P01 (`convites.ts:94-97`).
- Convite da nutricionista vale 72 h (`CONVITE_NUTRI_VALIDADE_MS`, `convites.ts:11`). Um convite pendente por usuário (índice único parcial em `invites`; spec §7).
- CRN (SUS-118; Res. CFN 786/2024, arts. 23 e 24; CRN-1 a CRN-11): uma regra só, `normalizarCrn` (`contas.ts:27`), usada pelo `crnSchema` (`contas.ts:52`) na criação da conta pelo admin (`novaContaSchema`) e no perfil (`perfilSchema`, `marca.ts`). Aceita "CRN", "CRN-" ou "CRN " antes da região (1 a 11, sem diferenciar maiúsculas), um separador obrigatório (espaço, "/" ou "nº"/"n°"), o número de 1 a 7 dígitos e o sufixo opcional P (inscrição provisória) ou S (secundária) com hífen, espaço, "/" ou colado; grava sempre o canônico "CRN-3 12345" ou "CRN-3 12345-P". Sem separador ("CRN312345", "CRN-312345") é recusado, por ambíguo. Erro: "Informe o CRN no formato CRN-3 12345 (região de 1 a 11; inscrição provisória ou secundária: CRN-3 12345-P ou -S).". O valor já salvo não é revalidado nem reformatado na leitura: `atualizarPerfil` (`marca.ts:64`) só valida o CRN quando o campo chega diferente do gravado (o formulário manda sempre o campo). Receita, parecer, verificação pública (`emissor_crn`), PDF do plano e textos da IA mostram o valor gravado como está. Pendente: o formato exato do P/S e se há dígito verificador, a perguntar ao CRN-4 (backlog, "Antes do go-live").
- Slug: `^[a-z0-9-]{3,40}$` (`contas.ts:63`).
- Ordem de travas usuário → convite em `aceitarConvite` e `reenviarConvite` (T6-R1) para evitar deadlock 40P01 (`convites.ts:62-65`).
- DPA: `DPA_VERSAO = '1.1'` (`dpa.ts:16`, Plano 20, US-309: as cláusulas 2 e 5 citam o Financeiro; a 1.0, de 15/10/2026, e a 0.1 provisória ficam em `DPA_TEXTOS`). Mudar a versão obriga novo aceite (`requireNutri`); detalhe em [§3.12](03-autenticacao-e-acesso.md#312-aceites-dpa-e-termo-do-paciente-consents) e [§12.9](12-financeiro.md#129-lgpd-us-307-us-309-f-d16-f-d17-f-d22-f-d23).
- RN-15 (tenant suspenso): sessões revogadas na hora; o worker consulta `tenantIsActive` antes de gerar exportação e PDF (`exportacao-job.ts`, `plano-pdf-job.ts:38`).

Decisão (Plano 02, "Suspensão"): status + revogação das sessões + bloqueio no login + checagem por requisição, em vez de só um status lido no login.

#### Equipe do consultório (Plano 26, RN-499 a RN-503) — ligada no PR 4 (RE-D52: `EQUIPE_LIGADA = true`, 07/12/2026)

A nutricionista convida até 3 pessoas para a recepção (PD-101). **A Equipe nasceu desligada no PR 2 e ficou assim no PR 3 (telas da recepção em produção, sem ninguém convidado); o PR 4 a ligou (`EQUIPE_LIGADA = true`, decisão do dono, commit separado das correções da revisão RLS/segurança).** Desligada (`EQUIPE_LIGADA = false`,
`src/modules/plataforma/equipe-textos.ts:50`; RE-D52): `/painel/configuracoes/equipe` responde `notFound()` depois da
sessão, o cartão "Equipe" não entra em `CARTOES` do hub de Configurações e toda action da Equipe recusa **antes** de ler a
sessão (`sessaoDaEquipe`, `src/app/painel/configuracoes/equipe/actions.ts`: um POST direto não grava nada). O módulo não olha
a constante (os testes o exercitam desligado). Ligada, o cartão "Equipe" volta ao hub, a tela e as actions funcionam e o catálogo da busca
tem a tela "Equipe" (só da nutricionista). Os testes que fixavam `false` injetam o valor (mock da constante), então não dependem do real.
A tela não depende do nome profissional nem do CRN-4 do Perfil (o convite usa o nome de exibição do consultório e o nome da conta); esses dois
dados só valem para o carimbo das mensagens e recados (CH-D56), que a recepção não usa.

**Módulo** `src/modules/plataforma/equipe.ts`: só a sessão `nutri` (`exigirNutri`, antes da transação; o gatilho
`equipe_membros_regras` recusa as outras), tudo num `withTenant` da nutricionista com ator e IP. Acessa `equipe_membros` pela
RLS e `user`, `account`, `session` e `invites` (exceções de RLS, CLAUDE.md regra 1) sempre pelo consultório da sessão. Cada
ação grava `recordAudit` da entidade `equipe` ("Equipe" em `ENTIDADE_ROTULO`), **sem paciente**: fica fora do Histórico do
paciente (registro das operações, DPA cl. 12). O log leva só ids, nunca nome nem e-mail (regra 3, RNF-482).

| Função | O que faz | Onde |
|---|---|---|
| `convidarRecepcao(ctx, { nome, email, financeiro })` | Valida (nome de 3 a 80: "Informe o nome (3 a 80 caracteres)"; e-mail normalizado); na transação, trava o consultório (`pg_advisory_xact_lock(hashtext('equipe-tenant'), hashtext(tenantId))`), lê o consultório `FOR SHARE` (suspenso → "Conta suspensa: não é possível convidar agora."), conta as ativas (3 → "O consultório pode ter até 3 pessoas ativas na recepção."), toma a trava global do e-mail (`hashtext('user-email')`) e procura o e-mail em **todas** as contas (achou → "Este e-mail já tem uma conta no NutriDeby. Use outro e-mail para a recepção.", sem dizer de quem, RE-D34); cria a conta `recepcao` sem senha, a linha de `equipe_membros`, o convite de 72 h e o e-mail `convite_recepcao`, e grava `criar`. O `23505` de `user_email_unique` vira a mesma mensagem | `equipe.ts:112` |
| `reenviarConviteRecepcao(ctx, membroId)` | Trava a linha e a conta (nesta ordem, como `reenviarConvite`, T6-R1); desativada → não encontrada; consultório suspenso → recusa; já tem senha → "A senha já foi criada. Se a pessoa esqueceu, use \"Esqueci minha senha\"."; convite novo (o anterior deixa de valer) e o e-mail; grava `alterar` | `equipe.ts:172` |
| `definirPermissaoFinanceiro(ctx, membroId, financeiro)` | Grava `equipe_membros.financeiro` e `alterar`; vale na próxima requisição da pessoa (a sessão relê a linha, RN-502) | `equipe.ts:198` |
| `desativarRecepcao(ctx, membroId)` | Na mesma transação: `desativada_em`/`desativada_por` (o gatilho usa o relógio do banco e a usuária da sessão), apaga as linhas de `session` da conta e o convite pendente; a linha e a conta nunca são apagadas (RE-D28); já desativada, nada muda; grava `alterar` | `equipe.ts:216` |
| `reativarRecepcao(ctx, membroId)` | Sob a mesma trava do consultório, respeitando o limite de 3; a senha e o 2FA continuam; já ativa, nada muda; grava `alterar` | `equipe.ts:237` |
| `listarEquipe(ctx)` | A tela Equipe: cada pessoa na ordem do convite, com a situação — "Acesso desativado em {data}", "Ativo" (senha criada), "Convite enviado (vale até {dd/mm/aaaa} às {hh:mm})" ou "Convite vencido" —, a permissão e o "Último acesso: {data} às {hora}" (`user.ultimo_acesso_em`, gravado no login da recepção) ou "Ainda não entrou"; `limiteAtingido` esconde "Convidar recepcionista". Sem `auditRead` (não é dado de paciente) | `equipe.ts:274` |

`lerMembroDaEquipe(db, tenantId, userId)` (`src/modules/plataforma/membro-da-equipe.ts:22`) é a leitura que a sessão faz da
própria linha, na sessão `recepcao` (a RLS só mostra a dela): ativa, `financeiro` (falso se desativada) e `termoAceito`
(o `sigilo-equipe-<versão>` em vigor em `consents`, para esta conta e este consultório); sem linha → `null`, que a
sessão trata como desativada ([§3.6](03-autenticacao-e-acesso.md#evaluatesession-linha-158)).

**Tela** (`src/app/painel/configuracoes/equipe/{page.tsx,actions.ts,convidar-form.tsx,linha.tsx}`, `requireNutri`, nunca
`requireEquipe`; textos de `MSG_EQUIPE`, `equipe-textos.ts:56-117`, neutros em gênero): título "Equipe", a explicação do
que a recepção vê, o formulário "Convidar recepcionista" (Nome, E-mail, "Permitir acesso ao Controle Financeiro", "Enviar
convite") ou, no limite, o aviso; a tabela (Nome, E-mail, Situação, Financeiro, Último acesso, Ações) numa região focável,
com "Reenviar convite", "Salvar permissão", "Desativar" e "Reativar" (`aria-label` "{ação} {nome}") e as confirmações
"Desativar {nome}? …"/"Reativar {nome}? …". Resultado por `?ok=` (`convidada`, `reenviado`, `permissao`, `desativada`,
`reativada`) com o marcador `r` numa região `role="status"` e o foco na linha, no aviso do limite, no erro (`?erro=`) ou no
título. Guia `equipe` v1 em `src/modules/ajuda/conteudo.ts` (antes do `configuracoes`, cuja regex engoliria a rota), com os
passos `convidar` e `permissao-financeiro`. A rota está em `ROTAS_DO_PAINEL` (`e2e/painel-rotas.ts`): no PR 2 o axe vê o
404; o axe de verdade é o da T11b. Convite e primeiro acesso da recepção: [§3.10](03-autenticacao-e-acesso.md#convite-da-recepção-plano-26-rn-499-rn-500);
o termo: [§3.12](03-autenticacao-e-acesso.md#312-aceites-dpa-e-termo-do-paciente-consents). Testes:
`src/modules/plataforma/equipe.test.ts` (convite, limite e corrida de dois convites, e-mail em uso, suspensão, reenvio,
permissão, desativar e reativar, nada de nome ou e-mail no log), `src/app/painel/configuracoes/equipe/actions.test.ts`
(com `EQUIPE_LIGADA` injetada como `false`, cada action recusa e nada é gravado) e `page.test.ts`.

### 4.1.2 Perfil e marca (US-005)

**Arquivos:** `marca.ts`, `marca-constantes.ts`, `logo.ts`, `src/lib/tema/contraste.ts`, `src/lib/tema/marca-tema.ts`.

| Função | O que faz | Onde |
|---|---|---|
| `atualizarPerfil(tenantId, input)` | Valida `perfilSchema` e grava em `tenants`. O `tenantId` vem sempre da sessão (`requireNutri`), nunca do formulário (`tenants` não tem RLS) | `marca.ts:63` |
| `getTenantBrand(tenant)` | `{nome, cor, corNoEscuro, logoUrl}`; logo servido por `signFileUrl`. `server-only` | `marca.ts:76` |
| `processarLogo(conteudo)` | Tipo pelo conteúdo; PNG/JPEG redimensionados com `sharp` para ≤ 512 px, sem EXIF; SVG rasterizado num **processo filho** (`scripts/svg-raster.mjs`) morto por `SIGKILL` em 5 s ou com saída > 2 MB | `logo.ts:230`, `rasterizarSvg` |
| `contemFiltroSvg(buf)` | Recusa SVG com `filter`/primitivas `<fe…>`, inclusive escondidos por referência numérica, escape CSS, comentário ou CDATA; recusa DOCTYPE fora da forma comum | `logo.ts:127` |
| `trocarLogo(ctx, conteudo)` | `processarLogo` → `salvarArquivo(tipo 'logo', ['png'])` → `apontarLogo` (troca atômica de `tenants.logo_path` com `FOR UPDATE`) → apaga o logo antigo. Se o ponteiro falha, apaga o arquivo novo | `logo.ts:274`, `apontarLogo` `logo.ts:266` |

Validações de `perfilSchema` (`marca.ts:30`):

| Campo | Regra |
|---|---|
| `corPrimaria` | `#RRGGBB` e contraste ≥ 4,5:1 com branco (`contrasteComBranco`) |
| `antecedenciaMinH`, `cancelamentoMinH` | inteiro 0–72 |
| `linkOnlinePadrao` | Fora do `perfilSchema` desde o Plano 23 (AG-D7; o zod descarta a chave): o Perfil não lê nem grava `tenants.link_online_padrao`, que fica para a imagem anterior e para o aviso de link divergente em Locais; a sala de cada local de videoconferência fica em Locais de atendimento ([§5.11.1](05-agenda-portal-conteudo.md#5111-locais-de-atendimento-us-400-rn-400-a-rn-405)) |
| `enderecoConsultorio` | até 200 caracteres. Desde o Plano 23, rótulo "Endereço profissional (documentos)": vai no cabeçalho dos documentos assinados, é o endereço do "Consultório" criado por `garantirLocaisIniciais` e o das mensagens da consulta sem local (RN-407) |
| `fuso` | só os 15 fusos de `FUSOS_BRASIL` (`marca-constantes.ts:15`) |

Constantes: `COR_PADRAO = '#1d6b5a'` (Plano 08, D23; `marca-constantes.ts:8`), `LOGO_MAX_BYTES = 2 MB`, `LOGO_LADO_MAX = 512` (`marca-constantes.ts:10-11`).

Proteções do processamento de SVG (risco residual aceito na US-005): um logo por vez no processo (`processando`, `logo.ts:214`), resfriamento de 10 min por tenant depois de um SVG pesado (`RESFRIAMENTO_MS`, `logo.ts:148`), `<!ENTITY>` recusado já em `detectarTipo` (`src/lib/file-type.ts:64`). SVG nunca é guardado (RNF-06).

Decisão (Plano 08, D19): a cor do tenant vai para destaque, botões e foco; no modo escuro, a variante clara `corNoEscuro` é calculada no servidor.

Plano 10A: a mesma página (`/painel/configuracoes/perfil`) ganhou a seção "Dados para documentos" (`#documentos`: nome
completo, e-mail e telefone do carimbo das receitas, e a autodeclaração da habilitação em Fitoterapia), gravada por
`src/modules/documentos/perfil-profissional.ts` com auditoria explícita (`recordAudit`, entidade `perfil_profissional`,
sem paciente; `tenants` não tem gatilho). O CRN e o endereço continuam no formulário de marca. Detalhe no
[cap. 9](09-documentos-assinados.md#92-arquivos-do-módulo).

### 4.1.3 Armazenamento com cota e URL assinada (RN-18, regra 9 do CLAUDE.md)

**Arquivos:** `src/modules/plataforma/armazenamento.ts`, `src/lib/signed-url.ts`, `src/lib/file-type.ts`, `src/app/api/arquivos/route.ts`.

**Tabelas:** `stored_files` 🔒 (registro de cada arquivo) e `tenants.armazenamento_bytes` (contador da cota).

Layout no disco: `DATA_DIR/<tenantId>/<tipo>/<uuid>.<ext>` (`armazenamento.ts:97`). O nome nunca vem do usuário. `resolverCaminho` recusa qualquer caminho que escape de `DATA_DIR` (`armazenamento.ts:50`).

| Função | O que faz | Onde |
|---|---|---|
| `salvarArquivo(ctx, input)` | Única porta de gravação. Ver fluxo abaixo | `armazenamento.ts:65` |
| `apagarArquivo(ctx, filtro, deps)` | Única porta de remoção: apaga `stored_files`, devolve os bytes à cota e remove do disco depois do commit (ou antes, com `removerAntesDoCommit`) | `armazenamento.ts:161` |
| `nivelDeUso(bytes)` | `ok` / `aviso` (≥ 80%) / `esgotado` (≥ 100%) | `armazenamento.ts:39` |
| `limparTmpOrfaos(dataDir, agora)` | Apaga `*.<pid>.tmp` com mais de 24 h; fila diária `limpar-tmp` às 04h | `armazenamento.ts:210`; `src/worker/index.ts:330` |
| `salvarArquivo(ctx, input)` | Única porta de gravação. Ver fluxo abaixo | `armazenamento.ts:64` |
| `apagarArquivo(ctx, filtro, deps)` | Única porta de remoção: apaga `stored_files`, devolve os bytes à cota e remove do disco depois do commit (ou antes, com `removerAntesDoCommit`) | `armazenamento.ts:160` |
| `nivelDeUso(bytes)` | `ok` / `aviso` (≥ 80%) / `esgotado` (≥ 100%) | `armazenamento.ts:38` |
| `limparTmpOrfaos(dataDir, agora)` | Apaga `*.<pid>.tmp` com mais de 24 h; fila diária `limpar-tmp` às 04h | `armazenamento.ts:210`; `src/worker/index.ts:325` |
| `signFileUrl(caminho)` | URL `/api/arquivos?c=…&e=…&s=…`, HMAC-SHA256 com `FILE_URL_SECRET`, validade 300 s | `src/lib/signed-url.ts:16` |
| `verifyFileUrl(params)` | Confere formato do caminho, assinatura (comparação em tempo constante) e validade | `src/lib/signed-url.ts:27` |

Parâmetros de `salvarArquivo`:

| Parâmetro | Uso |
|---|---|
| `tipo` | `logo`, `capa`, `exame`, `plano_pdf`, `diario_foto`, `diario_foto_original`, `orientacao_pdf`, `exportacao` (`armazenamento.ts:16`) |
| `permitidos` | Extensões aceitas para aquele uso; o tipo real vem dos *magic bytes* (`detectarTipo`); SVG nunca passa (`armazenamento.ts:93-95`) |
| `patientId` | Obrigatório para `TIPOS_DO_PACIENTE` (`exame`, `plano_pdf`, `diario_foto`, `diario_foto_original`, `exportacao`) e proibido para os demais (Plano 06, D4; `armazenamento.ts:21,89`). O banco repete a regra no CHECK `stored_files_dono` |
| `antesDaReserva(tx)` | Roda antes da reserva da cota: é onde se trava o dono do arquivo (paciente) |
| `registrar(tx, arquivo)` | Grava o registro que aponta para o arquivo (exame, exportação, PDF) na mesma transação |
| `naoBarrarPelaCota` | Só a exportação LGPD: conta na cota, mas não é recusada por ela |
| `substitui` | Caminho do arquivo que este substitui (foto do diário): a cota é conferida pela diferença |

```mermaid
sequenceDiagram
    participant S as Serviço (ex.: criarExame)
    participant A as salvarArquivo
    participant D as Disco (DATA_DIR)
    participant B as Postgres (withTenant)
    S->>A: tipo, conteúdo, permitidos, patientId, antesDaReserva, registrar
    A->>A: detectarTipo (magic bytes) e checagem de dono
    A->>D: grava <destino>.<pid>.tmp (fora da transação)
    A->>B: BEGIN
    A->>B: antesDaReserva (trava o paciente)
    A->>B: UPDATE tenants SET armazenamento_bytes += n WHERE soma <= 5 GB
    alt nenhuma linha
        A-->>S: CotaEsgotadaError
    end
    A->>B: INSERT stored_files
    A->>B: registrar (INSERT exams / UPDATE data_exports / UPDATE meal_plans)
    A->>D: rename .tmp → destino
    A->>B: COMMIT
    Note over A,D: erro em qualquer passo: apaga o .tmp e, se já renomeou, o destino
```

Regras:

- Cota de 5 GB por tenant (`COTA_BYTES`, `armazenamento.ts:12`), aviso em 80% (`COTA_AVISO`). Mensagem: "Espaço de armazenamento esgotado. Fale com o suporte." (RN-18).
- A reserva é um `UPDATE` condicional na linha de `tenants`: uploads simultâneos serializam nessa linha e nunca passam do limite (`armazenamento.ts:116-128`).
- O arquivo vai para o disco **antes** da transação; dentro dela só acontece o `rename`. Assim a linha do tenant fica travada pelo tempo do `rename`, não da escrita (`armazenamento.ts:103-106`).
- Falha no `rm` depois do commit só gera aviso de arquivo órfão; o log leva o código do erro (`motivoDoErro`), nunca o caminho (RNF-11; `armazenamento.ts:194-204`).

Servir arquivos (`src/app/api/arquivos/route.ts:21`):

- Não há sessão na rota: a URL assinada é a credencial. Quem emite a assinatura é quem já checou o acesso (página do painel ou do portal).
- Respostas: 403 (assinatura ou caminho), 410 (expirada), 404 (arquivo ausente).
- Cabeçalhos do 200: `content-security-policy: default-src 'none'; sandbox`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, `cache-control: private, max-age=<segundos até expirar>` (T8-R2a) (`route.ts:36-47`; a CSP está em `:42`).
- As respostas de erro (403, 410, 404; `erro()`, `route.ts:18`) não levam essa CSP: só `cache-control: no-store` mais os cabeçalhos globais de `next.config.ts` (§6.3.1).
- PDF e ZIP saem como `attachment`; imagens como `inline` (o visualizador de PDF do Chrome não abre sob CSP `sandbox` — desvio registrado no Plano 03).
- O caminho aceito é só `<uuid>/<tipo>/<uuid>.(png|jpg|webp|heic|pdf|zip)` (`CAMINHO_ARQUIVO`, `signed-url.ts:8`).

Como estender com segurança:

1. Tipo novo de arquivo: acrescentar em `TipoDeArquivo`, no CHECK `stored_files_tipo_valido` (migration), em `TIPOS_DO_PACIENTE` se tiver dono, e no `MIME`/`CAMINHO_ARQUIVO` se a extensão for nova. Se o tipo tiver dono (paciente), confira também: o CHECK `stored_files_dono` (`drizzle/0071_stored_files_paciente.sql:7`, validado em `0072`), que exige `patient_id` exatamente para os tipos de paciente; a política `paciente_arquivos` (`0072`, refeita em `0085`), que decide o que o paciente enxerga; `anexosDoPaciente` (`src/modules/pacientes/lgpd.ts:471`), que apaga os arquivos na exclusão e na anonimização (LGPD), e a exportação (`exportacao-job.ts`), se o arquivo faz parte dos dados do titular. Se o arquivo for temporário (como `exportacao`), acrescente o `--exclude` do `rclone sync` de `data/` em `scripts/backup/nutri-backup.sh:118` (hoje só `/*/exportacao/**`), para não ir ao R2.
2. Registro que aponta para o arquivo: gravar no `registrar` de `salvarArquivo` e apagar no `naMesmaTransacao` de `apagarArquivo`. Nunca em transação separada (regra 9 do CLAUDE.md; Plano 03, decisão "Arquivo e registro juntos").
3. Respeitar a ordem de travas: dono em `antesDaReserva`/`naMesmaTransacao`, depois cota. Os documentos (Plano 10A) travam o paciente e o documento antes da cota em todo `salvarArquivo` que grava nele (`travarDocumentoAntesDaCota`, `src/modules/documentos/arquivos-do-preparo.ts`; ordem paciente → original → versão nova → tenant, cap. 09 §9.11.5).

Tipos do Plano 10A: `documento_base` (PDF preparado), `documento_assinado` (PDF final) e `documento_digitalizado` (fotos da
digitalizada), os três com dono. São os primeiros apontados por FK **`NO ACTION`** (`signed_documents.base_pdf_path` e
`pdf_path`), não `SET NULL`: um `apagarArquivo` avulso de um PDF de documento é recusado. A política `paciente_arquivos`
(refeita na 0090) esconde do paciente o base e as fotos; `anexosDoPaciente` nunca lista esses caminhos (a anonimização
passa por `anonimizarDocumentosDoPaciente`, [§9.4.4](09-documentos-assinados.md#944-lgpd-us-150-base-plano-10a-d1)).

### 4.1.4 Monitoramento de backup e disco (RNF-05, RNF-13)

**Arquivo:** `src/modules/plataforma/monitoramento.ts`. Jobs em `src/worker/index.ts:149-170`.
**Arquivo:** `src/modules/plataforma/monitoramento.ts`. Jobs em `src/worker/index.ts:143-169`.

O backup roda no host (systemd às 03h, `scripts/backup/nutri-backup.sh`), não no worker (Plano 02, decisão "Onde roda o backup"; regra 10 do CLAUDE.md). O script grava `backup_runs`; o app só lê.

| Função | O que faz | Onde |
|---|---|---|
| `ultimosBackups(db, now)` | Última execução de cada tipo (`banco`, `arquivos`) por `DISTINCT ON` | `monitoramento.ts:47` |
| `backupsFaltando(db, now)` | Tipos sem execução nas últimas 26 h ou cuja última execução falhou | `monitoramento.ts:59` |
| `verificarBackups` | Avisa os admins; o e-mail cita só os tipos, nunca `backup_runs.detalhe` | `monitoramento.ts:96` |
| `percentualDisco(statfs)` | Mesma conta do `df` (blocos reservados ao root não contam como livres), arredondada para cima | `monitoramento.ts:18` |
| `statfsDoDiretorio(dir)` | Mede o ancestral existente mais próximo se `DATA_DIR` ainda não existe | `monitoramento.ts:28` |
| `verificarDisco` | Alerta com ≥ 70%, no máximo 1 e-mail a cada 24 h (marca `alerta_disco` em `system_heartbeat`) | `monitoramento.ts:103` |
| `avisarAdmins(db, montar, …)` | Um e-mail por admin, todos na mesma transação; a marca do alerta só confirma junto dos e-mails e só se houve destinatário (F5, F6, G4) | `monitoramento.ts:79` |

| Job | Agenda (America/Sao_Paulo) | Constante |
|---|---|---|
| `monitor-backup` | `0 7 * * *` | `BACKUP_JANELA_MS = 26 h` (`monitoramento.ts:10`) |
| `monitor-disco` | `0 * * * *` | `DISCO_LIMITE = 70` (`monitoramento.ts:11`) |

### 4.1.5 Métricas do admin e critérios de sucesso CS-01..03

**Arquivos:** `src/modules/plataforma/metricas.ts` (admin), `metricas-sucesso.ts` (nutricionista). Migrations `0086_metricas_sucesso.sql` (colunas) e `0087_metricas_sucesso_admin.sql` (função).

O admin nunca consulta tabela 🔒 (regra 1). Ele lê só contagens por funções `SECURITY DEFINER` que entram tenant a tenant e recusam rodar dentro de `withTenant` (`drizzle/0087_metricas_sucesso_admin.sql:14-16`).

| Função | O que devolve | Onde |
|---|---|---|
| `metricasPorTenant()` | `admin_tenant_metrics()`: arquivos, bytes, pacientes ativos, consultas e mensagens de WhatsApp do mês | `metricas.ts:21` |
| `metricasDeSucessoPorTenant()` | `admin_metricas_sucesso()`: pacientes com conta, que abriram o app em 7 dias, faltas e consultas iniciadas no mês | `metricas.ts:44` |
| `ajustarCotaWhatsapp(tenantId, valor)` | `tenants.wa_cota_mensal`, inteiro 0–100000 (RN-09) | `metricas.ts:61` |
| `metricasDeIaPorTenant()` (Plano 11) | `admin_metricas_ia()`: tarefas de IA e custo do mês (micro-dólares) por tenant; desde o Plano 16 (T17) aparece no bloco "Uso no mês" da página da conta (antes, coluna "IA" da lista) | `metricas.ts:176` |
| `ajustarCotaIa(tenantId, valor, adminId)` (Plano 11) | `tenants.ia_cota_mensal_usd`, 0–1000 ("Informe um valor entre 0 e 1000"); grava `ajustar_cota_ia` em `admin_actions` e o valor só no log (`limite de IA ajustado`) | `metricas.ts:119` |
| `salvarMetricasBase(tenantId, {taxaBase, goLiveEm})` | `tenants.taxa_faltas_base` (0–100, até 2 casas, vírgula ou ponto) e `tenants.go_live_em` (dd/mm/aaaa) | `metricas.ts:92` |
| `metricasDeSucesso(ctx, tenant, agora)` | CS-01, CS-02 e CS-03 do tenant, numa transação, sem `auditRead` (só contagens) | `metricas-sucesso.ts:23,32` |

Definições (Plano 08, D15; spec §1.1):

| Critério | Cálculo no código |
|---|---|
| CS-01 | Consultas `realizada` com atendimento (`LEFT JOIN consultations` por `appointment_id`) ÷ consultas `realizada` desde `go_live_em` até agora; "dias desde o início" = dias entre `go_live_em` e hoje + 1 (`DIAS_CS01 = 30`) |
| CS-02 | Pacientes `ativo`, com `user_id` e não anonimizados que têm `access_events` nos últimos 7 dias ÷ a mesma população; barras por dia (`META_CS02 = 0.6`) |
| CS-03 | Taxa de faltas do mês (Início) contra `taxa_faltas_base` informada pelo admin |

Decisão (Plano 08, D15): denominador do CS-02 = ativos **com conta**, não todos os ativos; base do CS-03 gravada pelo admin, não pela nutricionista.

### 4.1.6 Preferências de tema e manual guiado (Plano 08, D17, D26, D27)

**Arquivos:** `src/modules/plataforma/preferencias.ts`, `preferencias-tipos.ts`. Migration `0088_preferencias_usuaria.sql`.

| Função | O que faz | Onde |
|---|---|---|
| `gravarTema(userId, tema)` | `user.tema` ∈ `sistema`/`claro`/`escuro` | `preferencias.ts:17` |
| `lerGuia(userId)` | `user.guia` (`{id: {v, estado}}`) | `preferencias.ts:23` |
| `marcarGuia(userId, id, versao, estado)` | Um `UPDATE` com `jsonb_set` atômico: duas abas não se apagam; versão menor nunca sobrescreve; "visto" não rebaixa um tour concluído ou dispensado da mesma versão | `preferencias.ts:33` |
| `proximoTema(atual, aparelhoEscuro)` | O botão alterna o que a usuária vê | `preferencias-tipos.ts:7` |

Decisão D17: colunas na `user` (não cookie, não `localStorage`, não tabela nova). O tema chega à sessão pelo `additionalFields` do Better Auth; o servidor desenha o tema sem piscar. O `userId` vem sempre da sessão: `requireNutri` nas Configurações e, desde o Plano 26, `requireEquipe` nas duas actions do cabeçalho (a nutricionista ou a recepção).

**Plano 26 (T8, RE-D42): manual guiado por papel.** `Guia.papeis` (`src/modules/ajuda/conteudo.ts`) diz quem vê o guia — no tour, na gaveta e no manual completo; sem o campo, só a nutricionista (`PAPEIS_PADRAO = ['nutri']`, `papeisDoGuia`), e por isso guia novo de outro plano continua dela sem ninguém lembrar. `guiaDaRota(caminho, papel)` devolve o primeiro guia da lista que casa com o caminho **entre os do papel**; o padrão `'nutri'` do segundo parâmetro é só para os testes antigos — todo chamador fora dos testes passa o papel da sessão (guarda de fonte em `conteudo.test.ts`). `guiasDoPapel(papel)` é o manual completo de `/painel/ajuda` (`src/app/painel/ajuda/page.tsx`, com o papel de `requireEquipe`), sem o guia de tela desligada: o `equipe` fica fora do índice e das seções enquanto `EQUIPE_LIGADA` for falso (code review do PR 2; continua em `GUIAS` e em `guiaDaRota`). `ID_TOUR_DO_INICIO` decide o tour que abre sozinho no Início e o `?tour=` do "Rever o tour": `boas-vindas` para a nutricionista, `recepcao-inicio` para a recepção — o `GuiaDoPainel` (`src/app/painel/guia/guia-do-painel.tsx`) recebe o `papel` do layout pelo `CabecalhoPainel`, e o `MenuConta` da recepção leva a `/painel?tour=recepcao-inicio`. Os guias da recepção são próprios (`recepcao-*`, `papeis: ['recepcao']`), não variantes dos da nutricionista: progresso e versão separados, e nenhum cita Configurações, Realizada, Iniciar atendimento, Ver bloqueados, etiqueta nem arquivar (guarda em `conteudo.test.ts`). No PR 2 há o `recepcao-inicio` (v1, `padrao` `/^\/painel$/`, alvos `menu`, `agenda-hoje`, `presenca`, `tema`, `ajuda`, `conta`) e o `recepcao-seguranca` (abaixo), antes do `financeiro`, que continua o último da lista; os de pacientes, cadastro, agenda e financeiro chegam com as telas dela no PR 3. A Segurança tem dois guias com o mesmo `padrao` (`/^\/conta\/seguranca$/`): `seguranca` (v1, só da nutricionista, com o texto de produção; o admin vê este, como antes) e `recepcao-seguranca` (v1, `papeis: ['recepcao']`: o 2FA obrigatório, o código a cada login e os códigos de recuperação, sem a assinatura de documentos; sem o celular e sem códigos de recuperação, "fale com a nutricionista para pedir ao suporte que reinicie a verificação" — quem reinicia o 2FA é o admin, P09-02; texto RASCUNHO, vai à tabela de textos na T12); `AjudaSeguranca` (`src/app/conta/seguranca/ajuda-seguranca.tsx`) pede o guia do papel da sessão a `guiaDaRota`. `marcarGuiaAction` e `alternarTemaAction` usam `requireEquipe` (o `userId` é o da sessão, da nutricionista ou da recepção); `escolherTemaAction` (hub de Configurações) continua `requireNutri`.

---

## 4.2 Pacientes e prontuário

### 4.2.1 Cadastro de paciente (US-010, RN-17)

**Arquivos:** `src/modules/pacientes/pacientes.ts`, `base.ts`, `datas.ts`, `telefone.ts`, `convite-paciente.ts`; desde o Plano 18 (PR 2), `cadastro.ts`, `cadastro-textos.ts` e `cpf.ts`.

**Tabelas:** `patients` 🔒 e, desde o Plano 18, `patient_cadastro` 🔒 (o cadastro complementar, [§2.5.4](02-banco-de-dados.md#254-prontuário-pacientests); detalhe na [§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)). Restrições relevantes (`src/db/schema/pacientes.ts`): `UNIQUE (tenant_id, email)` em `citext`; status `ativo`/`arquivado`/`bloqueado`; telefone E.164; CHECK `patients_nascimento_e_sexo` (nascimento e sexo obrigatórios, salvo origem `agendamento_publico` ou anonimizado).

| Função | O que faz | Onde |
|---|---|---|
| `pacienteSchema(hoje)` | Nome 2–120; nascimento válido, idade 18–120 no dia do tenant (RN-17); sexo `F`/`M`; e-mail; telefone normalizado para E.164; WhatsApp autorizado exige telefone; convite por WhatsApp exige autorização. Plano 18: mais os 17 campos opcionais do cadastro complementar (`formaDoCadastro`, as regras de `validarCadastro`, uma fonte só com os CHECKs) | `pacientes.ts:40` |
| `criarPaciente(ctx, tenant, input)` | Insere com `origem = 'nutri'`, autorização de WhatsApp de origem `nutri`, convite por e-mail de 7 dias na mesma transação e, se pedido, o aviso por WhatsApp (sem link). E-mail repetido decidido pela `UNIQUE`. Plano 18: o cadastro complementar na mesma transação (`gravarCadastro`, só os campos enviados) | `pacientes.ts:127` |
| `atualizarPaciente(...)` | Trava o paciente; e-mail bloqueado depois que ele ativou o acesso; e-mail corrigido antes do aceite reenvia o convite. Plano 18: `gravarCadastro` depois da trava, na mesma transação; chave ausente mantém o gravado | `pacientes.ts:165` |
| `buscarPaciente(ctx, id)` | Abre o prontuário e audita a leitura (`patients`). Plano 18 (D7, D20): devolve `PacienteDaFicha` (a linha de `patients` + `nomeSocial`, por projeção num `left join`; nada mais do cadastro complementar) | `pacientes.ts:217` |
| `listarPacientes(ctx, filtro)` | Busca sem acento por nome, **nome social** ou e-mail (`unaccent … ilike`, curingas escapados), filtro por aba (`ativos`, `inativos`, `todos`, `bloqueados`) e etiqueta, até 500 linhas; ordem `nome`/`nome_desc` pelo nome exibido (`coalesce(nome_social, nome)` sem acento e sem maiúsculas), `recentes`/`antigos` por `created_at`, empate pelo id (Plano 18, RN-270–RN-272). Filtrar por etiqueta audita uma leitura de "etiquetas" por paciente devolvido. Plano 23 (US-415): `localId` — quem tem consulta no local fora de `cancelada` e `solicitada`, sem `auditRead` ([§5.13.2](05-agenda-portal-conteudo.md#5132-lista-de-pacientes-us-415-rn-436-ag-d11)) | `pacientes.ts:303` |
| `filtroDaUrl(searchParams)` | Plano 18: o filtro da lista a partir da URL; `?aba=` só aceita as três abas, `?situacao=bloqueados` (o "Ver bloqueados"), os links antigos `?status=arquivado` (→ `inativos`) e `?status=bloqueado`; valor desconhecido cai no padrão (`ativos`, `nome`). Plano 23: `?local=` só no formato de id | `pacientes.ts:276` |
| `situacoesDoAcesso(ctx, pacientes)` | Plano 18 (§8.1): a coluna "Acesso ao app" da lista numa consulta só (convite mais recente de cada paciente sem conta, as regras de `situacaoDoAcesso`); só lê `invites`, filtrando pelo tenant | `convite-paciente.ts:105` |
| `gravarCadastro(tx, …)` / `cadastroDoPaciente(ctx, id)` | Plano 18: grava o cadastro complementar (pré-checagem do CPF sob trava) / devolve os valores à aba Perfil com `auditRead` (entidade `patients`) — [§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2) | `cadastro.ts:305`, `:339` |

Autorização de WhatsApp (`autorizacaoWhatsapp`, `pacientes.ts:113`): o formulário da nutricionista nunca desfaz uma escolha do paciente. Marcar só grava se não há opt-in nem opt-out; desmarcar só apaga opt-in de origem `nutri`.

A lista não audita (nome e contato), como a agenda (Plano 05, D10). Abrir o prontuário audita. Plano 18: a lista nova
(abas, ordem, "Desde", nome social e o menu "Ações" por linha) está na [§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2);
a agenda continua pedindo a ordem pelo nome de registro (`ordem: 'registro'`, que `filtroDaUrl` nunca devolve).

Plano 14B-2: a página do paciente — desde o Plano 18, a aba Início da ficha (`src/app/painel/pacientes/[id]/page.tsx:87`) —
ganha a seção "Inteligência artificial"
com o link "Resumo do histórico (IA)" quando a IA permite o resumo (`iaDoAssistente`, `[id]/ia-assistente.ts:19`) ou o
motivo quando não permite; nada aparece com a IA ausente, o consultório suspenso, o paciente não ativo ou a IA ainda não
ativada. A tela `/painel/pacientes/[id]/resumo-ia` está na [§10.13.6](10-ia.md#10136-telas-e-manual-guiado).

Plano 18 (D12): o formulário do cadastro, o "Acesso ao app" (antes "Acesso ao portal") e as "Etiquetas" saíram dessa
página e foram para a aba Perfil (`src/app/painel/pacientes/[id]/perfil/page.tsx:18`), sem mudar as funções acima; as
três Server Actions (`atualizarPacienteAction`, `reenviarConviteAction`, `salvarEtiquetasAction`) mandam o login de volta
ao Perfil (`requireNutri` com `/painel/pacientes/{id}/perfil`, `src/app/painel/pacientes/actions.ts:41,57,70`).
Detalhe da ficha na [§4.2.10](#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1).

### 4.2.2 Etiquetas (US-019)

**Arquivo:** `src/modules/pacientes/etiquetas.ts`. **Tabelas:** `patient_tags` e `patient_tag_links`, ambas `staff_only` (`drizzle/0020_rls_etiquetas.sql`; `STAFF_ONLY` em `src/db/rls-guard.ts:105`).

| Função | O que faz | Onde |
|---|---|---|
| `listarEtiquetas(ctx)` | Etiquetas com a contagem de pacientes **ativos** (o número do seletor bate com a lista padrão) | `etiquetas.ts:17` |
| `etiquetasDoPaciente(ctx, id)` | Leitura auditada (etiqueta é dado de saúde: "diabetes", "gestante") | `etiquetas.ts:34` |
| `salvarEtiquetasDoPaciente(ctx, id, {etiquetas, nova})` | Deixa o paciente com exatamente o conjunto pedido; cria a `nova` (até 40 caracteres) se não existir; id de outro tenant é ignorado (só vale o que a RLS mostra) | `etiquetas.ts:56` |

Decisão (Plano 03, "Notas privadas e etiquetas"): tabelas próprias com a política RESTRICTIVE `staff_only` (`app.role <> 'paciente'`). Uma coluna em tabela visível ao paciente não poderia ser escondida: o role do banco é o mesmo e GRANT por coluna não distingue `app.role`. A guarda `findStaffOnlyViolations` quebra o CI se faltar a política.

### 4.2.3 Anamnese com modelo e snapshot (US-012)

**Arquivos:** `anamnese.ts`, `anamnese-tipos.ts` (puro, usado também no navegador), `anamnese-padrao.ts`.

**Tabelas:** `anamnesis_templates` 🔒 (`nome`, `schema jsonb`, `padrao`, `arquivado_em`; Plano 14B-1: `ia_geracao_id`, `aprovado_em`, `aprovado_por`; **`staff_only` desde o Plano 27**, QP-D25, e as colunas `finalidade` — `anamnese`/`questionario`, default permanente `'anamnese'` —, `envio_auto` e `envio_auto_dias`; índice único parcial de um padrão por tenant **e finalidade**, [§2.5.4](02-banco-de-dados.md#254-prontuário-pacientests)) e `anamneses` 🔒 (`template_snapshot`, `respostas`, `data`; desde o Plano 27, UNIQUE (`tenant_id`, `patient_id`, `id`), alvo da FK da cópia das respostas do questionário). Desde o PR 2 do Plano 27, toda leitura e escrita de modelo daqui filtra `finalidade = 'anamnese'` (`DA_ANAMNESE`, `anamnese.ts:31`; RN-520): o modelo de questionário, na mesma tabela, nunca aparece no seletor, no editor nem no preenchimento da anamnese ([§4.2.14](#4214-questionário-pré-consulta-plano-27-pr-2)). O módulo nunca lê modelos em contexto de paciente, então o `staff_only` não o afeta.

| Função | O que faz | Onde |
|---|---|---|
| `garantirModeloPadrao(tx, tenantId)` | Cria "Anamnese geral" se o tenant nunca teve padrão; corrida decidida pelo índice único (`ON CONFLICT DO NOTHING` sem alvo, que continua valendo com o índice por finalidade do Plano 27) | `anamnese.ts:46` |
| `listarModelos(ctx)` | Garante o padrão e lista os não arquivados, com `sugestaoIa` e `aprovadoEm` (Plano 14B-1) | `anamnese.ts:52` |
| `listarModelosUsaveis(ctx)`, `buscarModeloUsavel(ctx, id)` | Plano 14B-1 (RN-125): só os próprios e os sugeridos pela IA **aprovados** — as escolhas do paciente (lista, página "nova" e a action) | `anamnese.ts:57,84` |
| `aprovarModeloAnamnese(ctx, id)` | Plano 14B-1: "Aprovar modelo" com o modelo travado; grava `aprovado_por` (= `actorUserId`) e `aprovado_em`; sem origem IA → "modelo não encontrado" | `anamnese.ts:102` |
| `itensDescartadosDoModelo(ctx, m)` | Plano 14B-1 (desvio 12): os itens descartados do pacote de onde veio o modelo | `anamnese.ts:94` |
| `salvarModelo(ctx, id, input)` | Cria ou altera; valida com `validarModelo(input, 'anamnese')` (até 100 perguntas; escolha precisa de ≥ 2 opções; até 30 opções de até 100 caracteres; texto de abertura recusado, Plano 27) | `anamnese.ts:123`; `anamnese-tipos.ts:52` |
| `arquivarModelo(ctx, id)` | "Excluir" = arquivar | `anamnese.ts:155` |
| `preencherAnamnese(ctx, tenant, patientId, templateId, respostas)` | Valida contra o modelo atual e grava **cópia do modelo** em `template_snapshot`; modelo sugerido pela IA sem aprovação → "Aprove o modelo antes de usá-lo com pacientes." (Plano 14B-1) | `anamnese.ts:161` |
| `atualizarAnamnese(...)` | Valida contra o **snapshot**, nunca contra o modelo atual | `anamnese.ts:201` |
| `listarAnamneses`, `buscarAnamnese` | Leituras auditadas (`anamnese`); desde o Plano 27, com `origemQuestionario` (a data da resposta do questionário de onde a anamnese foi copiada, pelo vínculo do envio) para a nota SIC | `anamnese.ts:222,258` |
| `perguntasDaAnamnese(...)` | Só as perguntas do snapshot, sem auditar (não devolve resposta) | `anamnese.ts:248` |
| `copiarDoQuestionario`, `perguntasDoQuestionario`, `preencherAnamneseDoQuestionario` | Plano 27 (RN-531): a cópia de um questionário respondido para uma anamnese nova, só pela sessão `nutri` ([§4.2.14](#4214-questionário-pré-consulta-plano-27-pr-2)) | `anamnese.ts:331,352,377` |

Tipos de pergunta (`TIPOS_PERGUNTA`, `anamnese-tipos.ts:8`): `texto_curto` (≤ 200), `texto_longo` (≤ 5000), `numero` (com unidade), `sim_nao`, `escolha_unica`, `multipla_escolha`, `data`. Obrigatória vazia: "Responda: {rótulo}"; valor inválido: "Resposta inválida: {rótulo}". Qualquer erro = nada salvo (`validarRespostas`, `anamnese-tipos.ts:95`).

Modelo padrão (`modeloPadrao`, `anamnese-padrao.ts:6`): dez perguntas não obrigatórias com os nomes exatos da US-012.

Decisão (Plano 03, "Modelo padrão de anamnese"): criado na primeira listagem, não na criação da conta, porque a conta é criada pelo admin, que nunca toca tabela 🔒.

**A anamnese e a IA (Plano 14B-2).** A anamnese mais recente vai ao resumo do histórico e, só com "Considerar a anamnese"
marcada, ao rascunho de plano, sempre por `respostasMascaradas` (`src/modules/ia/pseudonimizar.ts:141`: pergunta e
resposta, na ordem do `template_snapshot`, mascaradas e cortadas em 2.000 caracteres; sem ids), nunca o modelo nem os ids
das perguntas ([§10.13.1](10-ia.md#10131-o-que-sai-e-a-pseudonimização-d8d11-rn-115-rn-120)). O módulo de anamnese não
mudou. Plano 27 (QP-D24, ajuste de 24/11/2026): a anamnese copiada de um questionário entra como qualquer anamnese, só
com a autorização vigente; as respostas brutas do questionário nunca.

**Modelos sugeridos pela IA (Plano 14B-1, US-123).** O pacote de uma área traz 1 modelo de anamnese, gravado pelo worker com `ia_geracao_id` e o nome prefixado pela área ("Diabetes: …"). Na lista (`/painel/anamnese/modelos`) aparece a marca "Sugestão da IA — revise" ou "Aprovado em {data}"; na página do modelo, a faixa, os itens descartados do pacote e "Aprovar modelo". O gatilho `app_modelo_ia_origem` segura a origem e a aprovação (só pelo `worker`, aprovação uma vez e pela usuária da sessão) e o CHECK `anamnesis_templates_padrao_aprovado` impede que um sugerido sem aprovação seja o padrão (não há ação "tornar padrão", desvio 9). Desenho completo no [§10.12](10-ia.md#1012-modelos-sugeridos-pela-ia-plano-14b-1).

### 4.2.4 Antropometria (US-013) e gasto energético (US-014)

**Arquivos:** `formulas.ts` (puro, usado no servidor e na prévia do navegador; desde o Plano 21 só guarda `imc` e o gasto e reexporta `formulas-composicao.ts`), `antropometria.ts`, `antropometria-constantes.ts`, `gasto-energetico.ts`. A avaliação física do Plano 21 (método, fase, protocolos novos, versões, fotos e anexos) está na [§4.7](#47-avaliação-física-plano-21-prs-1-e-2); esta seção descreve o que vem do MVP.

**Tabelas:** `anthropometry` 🔒 (`imc` gerado pelo banco; `densidade numeric(6,5)`; `perc_gordura numeric(5,2)`) e `energy_calcs` 🔒 (entradas e resultado com 6 casas; CHECK idade ≥ 18 e fator 1,00–2,50).

#### Fórmulas implementadas (Apêndice A)

Unidades: peso P em kg, altura A em cm, idade I em anos completos, soma de dobras S em mm.

| Fórmula | Implementação | Onde |
|---|---|---|
| IMC = P / (A/100)² | `imc()` no navegador; no banco, coluna gerada `round(peso_kg / ((altura_cm/100)^2), 2)` | `formulas.ts:14`; `src/db/schema/pacientes.ts` (`anthropometry.imc`) |
| Harris-Benedict, homem: 66,47 + 13,75·P + 5,003·A − 6,755·I | `tmb('harris_benedict')` | `formulas.ts:33` |
| Harris-Benedict, mulher: 655,1 + 9,563·P + 1,85·A − 4,676·I | idem | `formulas.ts:33` |
| Mifflin-St Jeor: 10·P + 6,25·A − 5·I + 5 (H) / − 161 (M) | `tmb('mifflin')` | `formulas.ts:35` |
| FAO/OMS 18–29: 15,3·P + 679 (H) / 14,7·P + 496 (M) | `tmb('fao_oms')`; menor de 18 lança erro (RN-17) | `formulas.ts:37-38` |
| FAO/OMS 30–59: 11,6·P + 879 (H) / 8,7·P + 829 (M) | idem | `formulas.ts:39` |
| FAO/OMS ≥ 60: 13,5·P + 487 (H) / 10,5·P + 596 (M) | idem | `formulas.ts:40` |
| GET = TMB × fator (1,00–2,50) | `gastoTotal()`: TMB sem arredondar, resultado limpo em 6 casas (1302,5 × 1,40 daria 1823,4999… em JS) | `formulas.ts:51` |
| Jackson & Pollock: D = a − b·S + c·S² − d·I | `densidadeJP()` com `COEF_JP` | `formulas-composicao.ts:188-196` |
| JP3 homem (peitoral, abdominal, coxa): 1,10938 / 0,0008267 / 0,0000016 / 0,0002574 | `COEF_JP.jp3.M`; as dobras em `PROTOCOLOS` (`jp3`) | `formulas-composicao.ts:60-68,189` |
| JP3 mulher (tríceps, supra-ilíaca, coxa): 1,0994921 / 0,0009929 / 0,0000023 / 0,0001392 | `COEF_JP.jp3.F`; idem | `formulas-composicao.ts:60-68,189` |
| JP7 homem (7 dobras): 1,112 / 0,00043499 / 0,00000055 / 0,00028826 | `COEF_JP.jp7.M` | `formulas-composicao.ts:190` |
| JP7 mulher: 1,097 / 0,00046971 / 0,00000056 / 0,00012828 | `COEF_JP.jp7.F` | `formulas-composicao.ts:190` |
| Siri: %G = 495 / D − 450 | `siri()` | `formulas-composicao.ts:247` |

Detalhes que mudam o resultado:

- `calcularGordura` grava a densidade com 5 casas e o %G com 2, mas calcula o %G a partir da densidade **sem arredondar** (arredondar antes muda a 2ª casa) (`formulas-composicao.ts:270-279`; o mesmo vale em `calcularComposicao`, o caminho com o portão do Plano 21).
- Dobras fora de [1, 100] mm ficam ausentes; as presentes são arredondadas a 1 casa antes da conta (`dobrasNormalizadas`, `formulas-composicao.ts:253`).
- Exibição de TMB e GET: `kcal(v)` = inteiro, meio para cima, depois de limpar o resíduo de ponto flutuante (RN-14; `formulas.ts:54`).
- `compararTmb` devolve as três fórmulas lado a lado (`formulas.ts:56`).

#### Serviços

| Função | O que faz | Onde |
|---|---|---|
| `registrarAntropometria(ctx, tenant, patientId, input)` | Valida tudo antes (data não futura nem anterior ao nascimento; peso 1–400; altura 30–250; circunferências 5–300; dobras 1–100). Com protocolo `jp3`/`jp7` e dobras completas, grava densidade e %G com a idade **na data da avaliação**. Faltando dobra ou cadastro, salva as medidas e devolve aviso ("Preencha as N dobras…"). Plano 21: método, fase, protocolos com portão, bioimpedância, Weltman e o resto da [§4.7](#47-avaliação-física-plano-21-prs-1-e-2) | `antropometria.ts:555` |
| `listarAntropometrias`, `excluirAntropometria` | Leitura auditada; exclusão trava o paciente e, desde o Plano 21, apaga antes as fotos e os anexos ([§4.7](#47-avaliação-física-plano-21-prs-1-e-2)) | `antropometria.ts:695,722` |
| `salvarCalculo(ctx, tenant, patientId, input)` | Idade no dia do cálculo no fuso do tenant; sexo e nascimento do cadastro; recusa menor de 18; grava TMB e GET com 6 casas e devolve os inteiros do mesmo valor gravado (sem arredondamento duplo) | `gasto-energetico.ts:33` |
| `listarCalculos`, `medidasRecentes` | Leituras auditadas; `medidasRecentes` alimenta o cálculo e o g/kg do plano | `gasto-energetico.ts:78,92` |

### 4.2.5 Exames (US-015)

**Arquivos:** `exames.ts`, `exames-constantes.ts`. **Tabela:** `exams` 🔒 (`valores jsonb`; `arquivo_path` com FK para `stored_files.caminho ON DELETE SET NULL` e CHECK do prefixo do tenant).

| Função | O que faz | Onde |
|---|---|---|
| `lerValores(bruto)` | Até 50 linhas; nome ≤ 80, unidade ≤ 20, referência ≤ 80; valor numérico finito < 10¹⁵. Passou do limite → recusa (não corta dado de saúde em silêncio). Desde o Plano 22 é o envoltório de `lerLinhasComErros` (`:56`), que dá o erro por campo e lê a faixa do laudo ([§4.2.12](#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2)); erro → `null`, como antes, para `ia/conferencia.ts` | `exames.ts:109` |
| `criarExame(ctx, tenant, patientId, input)` | Valida; confere o paciente (barato) antes de tocar arquivo; com laudo, chama `salvarArquivo(tipo 'exame', ['pdf','jpg','png'])` com `antesDaReserva` = trava do paciente e `registrar` = `INSERT exams`. Desde o Plano 22, os erros das linhas saem por campo (`lerValoresComErros`, `:99`) | `exames.ts:121` |
| `excluirExame(ctx, patientId, id)` | Exame e laudo saem na mesma transação (`apagarArquivo` com `naMesmaTransacao`). Desde o Plano 11 (D20), antes do `DELETE` chama `cancelarTarefas(tx, { tenantId, patientId, examId })`: leitura da IA na fila é cancelada com estorno e a sugestão pronta é esvaziada; a tarefa fica, com `exam_id` nulo (`ON DELETE SET NULL`). Desde o Plano 22, a nota e as versões do exame saem pela FK em cascata, com um `excluir` por linha no `audit_log` | `exames.ts:173` |
| `listarExames` | Leitura auditada (`exames`, um `ler` por abertura, `entidade_id` nulo) | `exames.ts:204` |
| `agruparMarcadores(lista)` | Uma série por nome + unidade (sem diferenciar maiúsculas e espaços), pontos em ordem cronológica: mg/dL e mmol/L são séries diferentes. A chave (`chaveDoMarcador`, `:217`) é a mesma do comparativo do Plano 22 | `exames.ts:227` |

Limite: 20 MB por laudo (`EXAME_MAX_BYTES`, `exames-constantes.ts:2`), mensagem "Envie PDF, JPEG ou PNG de até 20 MB".

Plano 11: o exame com laudo ganha "Ler valores com IA" (quando a IA está ativa e o paciente foi informado); as linhas
salvas de uma sugestão levam `iaTarefaId` e aparecem com "IA · conferido em {data}". `lerValores` continua montando
objetos novos, então a digitação manual nunca grava `iaTarefaId`. Detalhe no [cap. 10](10-ia.md).

Plano 22 (PR 2): a aba ganha "Adicionar do catálogo", "Carregar modelo de solicitação", "Remover todos", a faixa do laudo
por linha (`refMin`/`refMax`), a classificação, "Ver referência", "Abrir", "Editar" e "Comparar". Tudo o que lê ou grava a
nota e as versões do exame fica **fora** deste arquivo (que `ia/conferencia.ts` importa), em `src/modules/exames/`
(EP-D62, RN-399): [§4.2.12](#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2).

### 4.2.6 Atendimentos e notas privadas (US-016)

**Arquivo:** `atendimentos.ts`. **Tabelas:** `consultations` 🔒 (`data`, `orientacoes_paciente` ≤ 5000, `appointment_id` único quando não nulo) e `consultation_notes` 🔒 `staff_only` (`texto` 1–20000; FK tripla `(tenant_id, patient_id, consultation_id)`).

| Função | O que faz | Onde |
|---|---|---|
| `registrarAtendimento(ctx, tenant, patientId, input)` | Data não futura; textos normalizados (CRLF → LF). Com `appointmentId` (Plano 05, "Iniciar atendimento"): trava a consulta, aplica `motivoParaNaoIniciarAtendimento` e marca a consulta `realizada`. Grava a nota em `consultation_notes` (vazia = sem linha) | `atendimentos.ts:101` |
| `atualizarAtendimento(...)` | Altera data e orientações; regrava ou apaga a nota | `atendimentos.ts:145` |
| `listarAtendimentos` | Data e orientações, **sem** a nota; audita `atendimentos` | `atendimentos.ts:220` |
| `buscarAtendimento` | Abre um atendimento com a nota (`LEFT JOIN`); audita `atendimentos` e, se houver nota, `notas_privadas` | `atendimentos.ts:225` |
| `orientacoesDoPaciente(ctx)` | Para o portal: só orientações, só em sessão de paciente (recusa o contexto da nutricionista) | `atendimentos.ts:235` |

Garantias de privacidade da nota: a política `staff_only` (`drizzle/0028_rls_atendimentos.sql`) esconde a tabela de qualquer sessão de paciente, mesmo por SQL direto; a exportação nunca inclui notas (ver 4.2.9). Plano 14B-2: as notas dos 10 últimos atendimentos só vão ao resumo do histórico pela IA quando a nutricionista marca "Incluir notas privadas" (desmarcada por padrão), mascaradas; as orientações desses atendimentos vão sempre ([§10.13.1](10-ia.md#10131-o-que-sai-e-a-pseudonimização-d8d11-rn-115-rn-120)).

Corrida "duas abas iniciando o mesmo atendimento": decidida pelo índice `consultations_consulta_idx`; o erro vira "Esta consulta já tem um atendimento registrado." (`atendimentos.ts:140`).

Plano 20 (F-D13, RN-310): quando o atendimento leva a consulta ligada de outra situação a `realizada`, `registrarAtendimento`
chama `cobrarConsultaRealizada` na mesma transação, depois das travas (paciente `FOR UPDATE` → consulta `FOR UPDATE`), e
passa a devolver `{ id, cobranca }` (`cobranca` nulo sem consulta ou com ela já `realizada`: sem retroativo). A action leva
só o tipo do resultado na URL (`?ok=atendimento&cobranca=…`); a página do atendimento mostra "Atendimento registrado.
Cobrança de {valor} criada no Financeiro." ou o aviso de sem valor ([§12.5](12-financeiro.md#125-cobrança-da-consulta-us-303-rn-310-a-rn-314)).

### 4.2.7 Evolução em SVG no servidor (US-017)

**Arquivos:** `evolucao-regras.ts` (puro, desde o Plano 21: o portal e a Jornada importam só dele, AF-D76), `evolucao.ts` (reexporta e fica com a leitura do painel), `ui/grafico-linha.tsx`. Páginas: `src/app/painel/pacientes/[id]/evolucao/page.tsx` e `src/app/p/(portal)/evolucao/page.tsx`. As séries por grupo, o %G por método, as marcas e o filtro de fase do Plano 21 estão na [§4.7.6](#476-evolução-2-e-o-que-o-app-e-a-ia-recebem-rn-345-rn-346-rn-355).

| Função | O que faz | Onde |
|---|---|---|
| `seriesDasAvaliacoes(avaliacoes)` | Uma série por medida, só com as datas em que foi medida; série vazia some (Plano 21: por grupo, 20 circunferências e as 3 legadas, uma série de %G por método) | `evolucao-regras.ts:86` |
| `diferencas(series)` | Primeiro × último de cada série com ≥ 2 pontos (Plano 21: "Fases diferentes" quando a primeira e a última são de fases diferentes) | `evolucao-regras.ts:144` |
| `formatarDiferenca(v, casas, unidade)` | "−3,2 kg" com sinal de menos tipográfico; arredonda o módulo e aplica o sinal depois | `evolucao-regras.ts:133` |
| `casasDoMarcador(pontos)` | Casas de exibição do marcador de exame (máximo digitado, teto 3) | `evolucao.ts:29` |
| `evolucaoDoPaciente(ctx, patientId)` | Junta antropometria e marcadores numa transação (Plano 21, RNF-331: `lerAvaliacoes`, `arquivosPorAvaliacao`, `lerExames`); as leituras são auditadas pelos serviços de origem | `evolucao.ts:56` |
| `GraficoLinha` | Componente de servidor: SVG 640×220, eixo com mínimo/meio/máximo, `<title>` por ponto, tabela de dados para leitor de tela e impressão; zero JS; Plano 21: `marca` por ponto (formato distinto, no `<title>` e na coluna "Observação"; sem marca, a saída de antes) | `ui/grafico-linha.tsx:21` |

Texto com poucos dados: "Registre mais uma avaliação para ver a evolução" (`MSG_POUCOS_DADOS`, `evolucao-regras.ts:16`).

Decisão (Plano 03, "Gráficos"): SVG próprio em vez do Recharts previsto na §9.1 — nenhum JS de gráfico no navegador e acessível por tabela.

### 4.2.8 LGPD: arquivar, pedido de exclusão e anonimização (US-018, RNF-08)

**Arquivos:** `lgpd.ts`, `conta-titular.ts`. **Tabelas:** `patients`, `privacy_requests` 🔒 (um pedido aberto por paciente e tipo, índice `privacy_requests_aberto_unique`), mais as tabelas que cada etapa limpa.

```mermaid
stateDiagram-v2
    [*] --> ativo: criarPaciente
    ativo --> arquivado: arquivarPaciente
    arquivado --> ativo: desarquivarPaciente
    ativo --> bloqueado: atenderPedidoExclusao
    arquivado --> bloqueado: atenderPedidoExclusao
    bloqueado --> anonimizado: anonimizarVencidos (job retencao-lgpd, anonimizar_apos < hoje)
    note right of bloqueado
      prontuário só leitura
      carregarPacienteParaEscrita recusa
    end note
    note right of anonimizado
      status continua 'bloqueado'
      anonimizado_em preenchido
    end note
```

| Função | O que faz | Onde |
|---|---|---|
| `arquivarPaciente(ctx, id)` | `ativo` → `arquivado`; apaga convites pendentes. Prontuário mantido (RN-08) | `lgpd.ts:60` |
| `desarquivarPaciente(ctx, id)` | `arquivado` → `ativo`; bloqueado lança erro | `lgpd.ts:80` |
| `atenderPedidoExclusao(ctx, tenant, id, nomeDigitado)` | Confere o nome digitado; calcula `anonimizar_apos`; conclui (ou cria concluído) o `privacy_requests`; bloqueia; ver lista abaixo; enfileira `exclusao-atendida` na mesma transação | `lgpd.ts:114` |
| `apagarFotosDoDiario(ctx, id)` | Remove fotos do diário (original e JPEG) com `removerAntesDoCommit`; o registro fica com `foto_status = 'removida'` | `lgpd.ts:236` |
| `concluirExclusaoAtendida(data, deps)` | Job: apaga as fotos e **só depois** envia o e-mail "pedido atendido" (F-13). Na última tentativa o e-mail sai mesmo com erro de disco. Plano 15: antes do e-mail, as conversas da IA Nutri e a participação (`apagarIaNutriDoTitular`), menos a pergunta com risco não aberta, que fica até 30 dias (D22); o e-mail cita "as conversas com a IA Nutri" e essa guarda ([§10.14.7](10-ia.md#10147-retenção-exclusão-anonimização-e-exportação-rn-181-d8--180-dias-d22-76-133)) | `lgpd.ts:370` |
| `pedidosDoTitularAbertos(ctx)` | Quadro "Pedidos do titular" do Início, prazo mais curto primeiro | `lgpd.ts:425` |
| `anexosDoPaciente(tx, id)` | Laudos, exportações, PDFs de plano (inclusive os substituídos, BB-17) e fotos do diário do paciente | `lgpd.ts:445` |
| `anonimizarVencidos(db, now)` | Job diário: por tenant (inclusive suspensos), rede de segurança das fotos, depois anonimiza cada bloqueado vencido. Plano 15: `app_anonimizar_consentimentos_ia_nutri` (tira IP, user-agent e conta do consentimento da IA Nutri) e `limparIaNutriNaAnonimizacao` (o que restou da conversa e a participação). Plano 18 (RN-283): apaga a linha de `patient_cadastro` e, no início de cada tenant, roda a rede `apagarCadastrosDosAnonimizados`. Plano 20: `app_anonimizar_financeiro`, só se o paciente tem lançamento (`:565`). Plano 22 (PR 1, RN-399): depois do `UPDATE` que grava `anonimizado_em`, `app_anonimizar_exames_textos(tenant, paciente)` (0128, `SECURITY DEFINER`, contexto `worker`) anula a `justificativa` de `exam_versoes` e o `texto` de `exam_interpretacoes` — os exames, as versões e as notas ficam como prontuário; cada linha anulada aparece no Histórico como "Sistema · Alterou" ([cap. 2, §2.5.13](02-banco-de-dados.md#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22)). A solicitação de exames sai com os outros documentos (`app_anonimizar_documentos`, [cap. 9, §9.12.3](09-documentos-assinados.md#9123-solicitação-de-exames-laboratoriais-t8-us-376-us-377-rn-388-a-rn-391-ep-d1-a-ep-d7)) | `lgpd.ts:502` |
| `arquivarPaciente(ctx, id)` | `ativo` → `arquivado`; apaga convites pendentes. Prontuário mantido (RN-08) | `lgpd.ts:61` |
| `desarquivarPaciente(ctx, id)` | `arquivado` → `ativo`; bloqueado lança erro | `lgpd.ts:81` |
| `atenderPedidoExclusao(ctx, tenant, id, nomeDigitado)` | Confere o nome digitado; calcula `anonimizar_apos`; conclui (ou cria concluído) o `privacy_requests`; bloqueia; ver lista abaixo; enfileira `exclusao-atendida` na mesma transação | `lgpd.ts:115` |
| `apagarFotosDoDiario(ctx, id)` | Remove fotos do diário (original e JPEG) com `removerAntesDoCommit`; o registro fica com `foto_status = 'removida'` | `lgpd.ts:250` |
| `concluirExclusaoAtendida(data, deps)` | Job: apaga as fotos e **só depois** envia o e-mail "pedido atendido" (F-13). Na última tentativa o e-mail sai mesmo com erro de disco. Plano 15: antes do e-mail, as conversas da IA Nutri e a participação (`apagarIaNutriDoTitular`), menos a pergunta com risco não aberta, que fica até 30 dias (D22); o e-mail cita "as conversas com a IA Nutri" e essa guarda ([§10.14.7](10-ia.md#10147-retenção-exclusão-anonimização-e-exportação-rn-181-d8--180-dias-d22-76-133)) | `lgpd.ts:384` |
| `pedidosDoTitularAbertos(ctx)` | Quadro "Pedidos do titular" do Início, prazo mais curto primeiro | `lgpd.ts:439` |
| `anexosDoPaciente(tx, id)` | Laudos, exportações, PDFs de plano (inclusive os substituídos, BB-17) e fotos do diário do paciente | `lgpd.ts:459` |
| `anonimizarVencidos(db, now)` | Job diário: por tenant (inclusive suspensos), rede de segurança das fotos, depois anonimiza cada bloqueado vencido. Plano 15: `app_anonimizar_consentimentos_ia_nutri` (tira IP, user-agent e conta do consentimento da IA Nutri) e `limparIaNutriNaAnonimizacao` (o que restou da conversa e a participação). Plano 18 (RN-283): apaga a linha de `patient_cadastro` e, no início de cada tenant, roda a rede `apagarCadastrosDosAnonimizados`. Plano 20: `app_anonimizar_financeiro`, só se o paciente tem lançamento (`:565`) | `lgpd.ts:516` |
| `arquivarPaciente(ctx, id)` | `ativo` → `arquivado`; apaga convites pendentes. Prontuário mantido (RN-08) | `lgpd.ts:62` |
| `desarquivarPaciente(ctx, id)` | `arquivado` → `ativo`; bloqueado lança erro | `lgpd.ts:82` |
| `atenderPedidoExclusao(ctx, tenant, id, nomeDigitado)` | Confere o nome digitado; calcula `anonimizar_apos`; conclui (ou cria concluído) o `privacy_requests`; bloqueia; ver lista abaixo; enfileira `exclusao-atendida` na mesma transação | `lgpd.ts:116` |
| `apagarFotosDoDiario(ctx, id)` | Remove fotos do diário (original e JPEG) com `removerAntesDoCommit`; o registro fica com `foto_status = 'removida'` | `lgpd.ts:262` |
| `concluirExclusaoAtendida(data, deps)` | Job: apaga as fotos e **só depois** envia o e-mail "pedido atendido" (F-13). Na última tentativa o e-mail sai mesmo com erro de disco. Plano 15: antes do e-mail, as conversas da IA Nutri e a participação (`apagarIaNutriDoTitular`), menos a pergunta com risco não aberta, que fica até 30 dias (D22); o e-mail cita "as conversas com a IA Nutri" e essa guarda ([§10.14.7](10-ia.md#10147-retenção-exclusão-anonimização-e-exportação-rn-181-d8--180-dias-d22-76-133)) | `lgpd.ts:396` |
| `pedidosDoTitularAbertos(ctx)` | Quadro "Pedidos do titular" do Início, prazo mais curto primeiro | `lgpd.ts:451` |
| `anexosDoPaciente(tx, id)` | Laudos, exportações, PDFs de plano (inclusive os substituídos, BB-17) e fotos do diário do paciente | `lgpd.ts:471` |
| `anonimizarVencidos(db, now)` | Job diário: por tenant (inclusive suspensos), rede de segurança das fotos, depois anonimiza cada bloqueado vencido. Plano 15: `app_anonimizar_consentimentos_ia_nutri` (tira IP, user-agent e conta do consentimento da IA Nutri) e `limparIaNutriNaAnonimizacao` (o que restou da conversa e a participação). Plano 18 (RN-283): apaga a linha de `patient_cadastro` e, no início de cada tenant, roda a rede `apagarCadastrosDosAnonimizados`. Plano 20: `app_anonimizar_financeiro`, só se o paciente tem lançamento (`:591`) | `lgpd.ts:528` |
| `contaSemOutroVinculo(tx, userId)` / `anonimizarContaSemVinculo(tx, userId, now)` | P06-08: a conta de login sem outro vínculo é anonimizada; sessões, senha, 2FA e `verification` ligados a ela saem; só conta `paciente` | `conta-titular.ts:10,29` |

O que `atenderPedidoExclusao` faz na transação (`lgpd.ts:116-245`):

1. `status = 'bloqueado'`, `bloqueado_em`, `anonimizar_apos`; desde o Plano 17, `lembretes_pausados_em` nulo no mesmo UPDATE
   (a única limpeza que o gatilho `patients_lembretes_do_paciente` deixa à sessão `nutri`).
2. Opt-in de WhatsApp apagado e opt-out gravado.
3. Convites pendentes apagados.
4. Consultas futuras canceladas pelo "sistema", sem aviso ao paciente (`cancelarFuturasPelaExclusao`; decisão do dono no fechamento do Plano 05).
5. Notificações pendentes viram `ignorada` sem conteúdo selado.
6. `push_subscriptions` do vínculo apagadas (Plano 05, D14).
7. Uso de conteúdo apagado (`apagarUsoDeConteudo`; Plano 07, D15).
8. `access_events` apagados (`apagarAcessosDoTitular`; Plano 08, D13).
9. Plano 27 (RN-536): os questionários pré-consulta ainda `enviado` viram `cancelado`, motivo `paciente_bloqueado`, num
   UPDATE próprio (`lgpd.ts:207`), depois do item 1 e da trava do tenant de `cancelarTarefas`; os respondidos ficam. A ordem
   real é paciente → consultas futuras (item 4, `FOR UPDATE`) → tenant → envios; o job `questionarios-automaticos` pega
   envio e consulta com `SKIP LOCKED` e nunca fecha ciclo com ela ([§4.2.14](#4214-questionário-pré-consulta-plano-27-pr-2)).
10. Plano 27, PR 3 (RN-550): as metas `ativa` (também as terminadas) viram `encerrada` num UPDATE próprio, só da coluna
   `situacao` (`lgpd.ts:218-221`; `encerrada_em` pelo gatilho), logo depois do item 9 e sem trava de linha nas metas:
   paciente → consultas futuras → tenant → envios → metas. Os registros e as metas já fechadas ficam
   ([§4.2.15](#4215-metas-do-paciente-plano-27-pr-3)).
11. Plano 17: lembretes de rotina apagados (`lgpd.ts:231`; as marcas de envio em cascata), depois do UPDATE do item 1 e da
   trava do tenant de `cancelarTarefas` — a configuração é ajuste do app, não prontuário
   ([§5.3.9](05-agenda-portal-conteudo.md#539-lembretes-de-rotina-por-push-plano-17)).
12. Plano 28 (RN-580, SP-D39, US-574): as opiniões do titular (`opinioes`) são **apagadas na hora**, depois do UPDATE do item 1 (o gatilho `opinioes_sem_apagar` só deixa a sessão `nutri` apagar com o titular já `bloqueado`) — a opinião não é prontuário e não tem a guarda da Res. CFN 594/2017 (LGPD, arts. 16 e 18, VI). O `excluir` do gatilho de auditoria fica no Histórico, com o `patient_id`; a opinião sai do site e da média pública na mesma transação (as projeções só contam titular `ativo`). A nutricionista nunca apaga uma opinião fora deste caminho e de `app_opiniao_apagar_a_pedido` ([§2.13.3](02-banco-de-dados.md#2133-os-gatilhos)).
13. `recordAudit('bloquear')` e job `exclusao-atendida`.

Prazo de guarda: `PRAZO_GUARDA_ANOS = 20` (`lgpd.ts:47`), contado do **último registro do prontuário**, que no pedido de exclusão é o próprio bloqueio: `anonimizar_apos` = hoje no fuso do consultório + 20 anos (`lgpd.ts:135-137`), mesmo para quem tem atendimento antigo (JUR-01, decisão do dono em 09/10/2026; Res. CFN 594/2017, art. 3º, VI, "b"). Até 09/10/2026 contava do último `consultations.data`; a migration de dados `0110_prazo_guarda_bloqueio` recalculou quem já estava bloqueado e não anonimizado — data do bloqueio (`bloqueado_em` no fuso do tenant; sem ela, o `concluido_em` do pedido de exclusão atendido) + 20 anos, só para mais (`GREATEST`), com o gatilho de auditoria ligado (`set_config` por tenant; um "alterar" de ator nulo por paciente que mudou). O 20 está repetido na migration. P-01 (o número) segue pendente com CRN/advogado.

A anonimização de cada paciente (`lgpd.ts:502-645`):
A anonimização de cada paciente (`lgpd.ts:516-657`):
A anonimização de cada paciente (`lgpd.ts:528-669`):

1. Apaga cada anexo com `removerAntesDoCommit` (se o `rm` falhar, o registro fica e o dia seguinte tenta de novo).
2. Trava o paciente; `app_anonimizar_aceites(id)` tira IP e conta dos aceites (migration 0065). Plano 20: se o paciente tem
   lançamento, `app_anonimizar_financeiro(id)` tira a descrição e o motivo dos lançamentos, cancela os em aberto (sem autora)
   e marca `anonimizado_em`; valor, datas, categoria e forma ficam ([§12.3.3](12-financeiro.md#1233-função-app_anonimizar_financeirouuid-rn-316-f-d23)).
3. `nome = 'Paciente anonimizado'`, e-mail `anonimo-<id>@anonimizado.invalid`, telefone, nascimento e `user_id` nulos.
4. Se surgiu anexo novo nesse meio tempo, desfaz tudo (fica para o dia seguinte).
5. Plano 18 (D18, RN-283): apaga a linha de `patient_cadastro` (CPF, endereço, observação…) inteira, **depois** do UPDATE do
   item 3, que grava `anonimizado_em` — o gatilho `patient_cadastro_sem_apagar` só deixa o `worker` apagar com o titular já
   anonimizado, e o `patient_cadastro_titular_ativo` recusa gravar de novo (`lgpd.ts:598`). O gatilho de auditoria grava o
   "Excluiu" de ator nulo. Apaga push, lembretes de rotina (Plano 17, com a pausa limpa no UPDATE do item 3), uso de conteúdo e acessos gravados depois do bloqueio; limpa textos livres e destinos da agenda (`anonimizarAgenda`, `lgpd.ts:478`; Plano 05, D10).
   anonimizado, e o `patient_cadastro_titular_ativo` recusa gravar de novo (`lgpd.ts:610`). O gatilho de auditoria grava o
   "Excluiu" de ator nulo. Apaga push, lembretes de rotina (Plano 17, com a pausa limpa no UPDATE do item 3), uso de conteúdo e acessos gravados depois do bloqueio; limpa textos livres e destinos da agenda (`anonimizarAgenda`, `lgpd.ts:492`; Plano 05, D10).
   anonimizado, e o `patient_cadastro_titular_ativo` recusa gravar de novo (`lgpd.ts:622`). O gatilho de auditoria grava o
   "Excluiu" de ator nulo. Apaga push, lembretes de rotina (Plano 17, com a pausa limpa no UPDATE do item 3), uso de conteúdo e acessos gravados depois do bloqueio; limpa textos livres e destinos da agenda (`anonimizarAgenda`, `lgpd.ts:504`; Plano 05, D10).
   Plano 28 (RN-580): o que sobrar de opinião do titular também sai aqui (`tx.delete(opinioes)`, depois do UPDATE que grava `anonimizado_em`; o gatilho `opinioes_sem_apagar` deixa o `worker` apagar com o titular anonimizado).
6. Anonimiza a conta de login sem outro vínculo (Plano 06, D18).
7. `recordAudit('anonimizar')`.

Um tenant com erro não para os outros; o log leva só o tenant e o código do erro (RNF-11).

**Rede do cadastro complementar (Plano 18, RN-283).** `apagarCadastrosDosAnonimizados` (`lgpd.ts:654`) roda no **início**
de cada tenant da varredura (`lgpd.ts:512`), num `withTenant` worker próprio, antes da rede das fotos e da listagem dos
**Rede do cadastro complementar (Plano 18, RN-283).** `apagarCadastrosDosAnonimizados` (`lgpd.ts:666`) roda no **início**
de cada tenant da varredura (`lgpd.ts:526`), num `withTenant` worker próprio, antes da rede das fotos e da listagem dos
**Rede do cadastro complementar (Plano 18, RN-283).** `apagarCadastrosDosAnonimizados` (`lgpd.ts:678`) roda no **início**
de cada tenant da varredura (`lgpd.ts:538`), num `withTenant` worker próprio, antes da rede das fotos e da listagem dos
vencidos: `delete from patient_cadastro c using patients p where … p.anonimizado_em is not null`. Serve à janela do
deploy e a uma volta atrás para a imagem anterior ao Plano 18, cuja anonimização marca `anonimizado_em` sem apagar a
linha; num dia normal não acha nada. Fica antes da listagem porque a listagem que falha faz `continue` e pularia o
tenant (o teste `rede` de `lgpd.test.ts` cobre a listagem que falha). Erro só no log, com o tenant e o motivo, sem dado.
A spec (RN-283) diz "no fim" da varredura: divergência registrada (#18 abaixo).

**Rede das opiniões (Plano 28, RN-580).** `apagarOpinioesDosBloqueadosEAnonimizados` (`lgpd.ts`, chamada por `redeDasOpinioes` no contexto `worker`, logo depois de `redeDasTarefas`) apaga a opinião de todo titular `bloqueado` ou anonimizado do consultório: serve à janela do deploy, a um INSERT concorrente com o bloqueio e a uma volta atrás para a imagem anterior ao PR 2, cuja exclusão e anonimização não conhecem a tabela. Sem fila nova (C-562); erro só no log, com o motivo e o consultório, nunca dado (regra 3); num dia normal não acha nada. O `dados.json` da exportação (§4.2.9) leva a chave `opinioes` do titular, por inclusão explícita, sem quem moderou nem quem respondeu ([§2.13.5](02-banco-de-dados.md#2135-lgpd-no-banco)).

O pedido de exclusão atendido (`bloqueado`) **não** muda o cadastro complementar: ele fica guardado até a anonimização,
como o resto do prontuário (teste em `lgpd.test.ts`).

Jobs: `retencao-lgpd` às 04h (`src/worker/index.ts:172`), que também chama `expirarExportacoesVencidas`; `exclusao-atendida` com 5 novas tentativas (`src/jobs/queues.ts:20`).

Plano 10A: na anonimização, os documentos assinados saem **antes** do laço de anexos, por
`anonimizarDocumentosDoPaciente` (`src/modules/documentos/lgpd-documentos.ts`; função `app_anonimizar_documentos` no
`naMesmaTransacao` do apagar do PDF), e a conferência final recusa se sobrar PDF de documento
(`pdfsDeDocumentosRestantes`). No bloqueio, os documentos ficam guardados e só leitura; o portal e o link deixam de
mostrá-los; a verificação pública continua. Detalhe em [§9.4.4](09-documentos-assinados.md#944-lgpd-us-150-base-plano-10a-d1).

Plano 11: o pedido de exclusão atendido chama `cancelarTarefas` (fila cancelada com estorno, sugestões prontas
esvaziadas; `lgpd.ts`, ordem paciente → tenant → tarefas); a anonimização, no contexto `worker` e depois de gravar
`anonimizado_em`, apaga as linhas de `ia_tarefas` do paciente — a única exclusão que o gatilho `ia_tarefas_sem_apagar`
aceita — e o registro técnico fica em `ia_uso`, sem titular ([§10.7](10-ia.md#107-privacidade)).

Plano 20 (Financeiro, [§12.9](12-financeiro.md#129-lgpd-us-307-us-309-f-d16-f-d17-f-d22-f-d23)): o pedido de exclusão
atendido **não** mexe nos lançamentos (obrigação fiscal e cobrança da pendência; F-D16, F-D20). Depois do bloqueio, o
módulo e o gatilho `fin_lancamentos_regras` só deixam receber, desfazer o recebimento, reduzir o valor e cancelar; nenhum
lançamento novo. A aba Privacidade ganha um parágrafo próprio depois do texto do bloqueio ("Os registros de pagamento do
Financeiro ficam guardados pelo mesmo prazo do prontuário, e as cobranças em aberto continuam valendo."); a confirmação do
portal (`CONFIRMAR_EXCLUSAO`) e os e-mails `pedido_exclusao_registrado` e `exclusao_atendida` citam os registros de
pagamento das consultas (textos em `MSG_FINANCEIRO.lgpd`).

### 4.2.9 Exportação ZIP (US-018, US-046)

**Arquivos:** `exportacao.ts` (rotas e painel), `exportacao-job.ts` e `prontuario-pdf.tsx` (só no worker). **Tabela:** `data_exports` 🔒 (`status` `pendente`/`pronta`/`falhou`/`expirada`, `escopo` `equipe`/`titular`, `expira_em`).

Regra 9 do CLAUDE.md: PDF e ZIP (`@react-pdf/renderer`, `fflate`) só no worker. `exportacao.ts` importa de `exportacao-job.ts` só o tipo (`exportacao.ts:11-12`); a guarda está em `exportacao.test.ts`.

```mermaid
sequenceDiagram
    participant N as Painel / Portal
    participant E as solicitarExportacao
    participant W as Worker (exportacao-paciente)
    participant F as salvarArquivo
    N->>E: Exportar dados (escopo)
    E->>E: trava paciente; recusa anonimizado
    E->>E: reaproveita pendente < 30 min do mesmo escopo
    E->>E: INSERT data_exports + recordAudit('exportar') + job (mesma transação)
    W->>W: tenant ativo? pedido pendente? titular ainda ativo?
    W->>W: montarDados (sem staff_only) + lerAnexos (teto 100 MB)
    W->>W: renderizarProntuario (PDF) + zipSync
    W->>F: tipo 'exportacao', naoBarrarPelaCota
    F->>F: antesDaReserva: trava paciente, desiste se anonimizado
    F->>F: registrar: status 'pronta', e-mail com link, job expirar-exportacao (+24 h)
    W->>W: expirarAnteriores (mesmo paciente e escopo)
```

| Função | O que faz | Onde |
|---|---|---|
| `solicitarExportacao(ctx, patientId, {escopo})` | Ver diagrama. Pendente há mais de 30 min (`PENDENTE_MAX_MS`) vira `falhou` e nasce outro | `exportacao.ts:57` |
| `estadoDaExportacao(...)` | Estado para a página do link; entregar o link pronto audita `exportacoes` | `exportacao.ts:129` |
| `exportacoesRecentes(...)` | Últimos 5 pedidos, auditados | `exportacao.ts:171` |
| `linkDaExportacao(appUrl, pedido)` | Titular: `/p/meus-dados/exportacoes/<id>` (com o consultório); equipe: `/painel/pacientes/<id>/exportacoes/<id>` | `exportacao.ts:37` |
| `montarDados(tx, patientId, now, fuso, escopo)` | `dados.json` com paciente, anamneses, antropometria, gasto energético, exames, atendimentos (só orientações), planos (rascunho só no escopo `equipe`), pedidos LGPD, consultas, lembretes (mensagens das consultas), aceites, dispositivos push (sem endpoint), lembretes de rotina (`lembretesDeRotina`, Plano 17: configuração, texto, `ligado` e a escolha do titular, sem a marca de envio; e `paciente.lembretesPausadosEm`, nos dois escopos), diário e conteúdos; desde o Plano 18, `paciente.cadastro` (abaixo) | `exportacao-job.ts:472` |
| `gerarExportacao(data, deps)` | Job idempotente: só age sobre `pendente`; cota esgotada, anonimização no meio ou última tentativa → `falhou` | `exportacao-job.ts:874` |
| `expirarExportacao` / `expirarExportacoesVencidas` | Apaga o ZIP e marca `expirada` na transação do arquivo; a varredura diária pega o que o job de +24 h não conseguiu | `exportacao-job.ts:1115,1026` |

Conteúdo do ZIP: `dados.json`, `prontuario.pdf`, `laudos/<data>-<nn>.<ext>` e `diario/<data>-<n>.jpg` (nomes sem texto do usuário; `exportacao-job.ts:615,623,932-933`). Laudos e fotos guardados sem recompressão. Acima de `LIMITE_LAUDOS_BYTES = 100 MB` (`exportacao-job.ts:404`) o que não cabe fica fora com `laudosForaDoZip = true`.
| `montarDados(tx, patientId, now, fuso, escopo)` | `dados.json` com paciente, anamneses, antropometria, gasto energético, exames, atendimentos (só orientações), planos (rascunho só no escopo `equipe`), pedidos LGPD, consultas, lembretes (mensagens das consultas), aceites, dispositivos push (sem endpoint), lembretes de rotina (`lembretesDeRotina`, Plano 17: configuração, texto, `ligado` e a escolha do titular, sem a marca de envio; e `paciente.lembretesPausadosEm`, nos dois escopos), diário e conteúdos; desde o Plano 18, `paciente.cadastro` (abaixo) | `exportacao-job.ts:493` |
| `gerarExportacao(data, deps)` | Job idempotente: só age sobre `pendente`; cota esgotada, anonimização no meio ou última tentativa → `falhou` | `exportacao-job.ts:865` |
| `expirarExportacao` / `expirarExportacoesVencidas` | Apaga o ZIP e marca `expirada` na transação do arquivo; a varredura diária pega o que o job de +24 h não conseguiu | `exportacao-job.ts:1106,1017` |
| `montarDados(tx, patientId, now, fuso, escopo)` | `dados.json` com paciente, anamneses, antropometria, gasto energético, exames, atendimentos (só orientações), planos (rascunho só no escopo `equipe`), pedidos LGPD, consultas, lembretes (mensagens das consultas), aceites, dispositivos push (sem endpoint), lembretes de rotina (`lembretesDeRotina`, Plano 17: configuração, texto, `ligado` e a escolha do titular, sem a marca de envio; e `paciente.lembretesPausadosEm`, nos dois escopos), diário e conteúdos; desde o Plano 18, `paciente.cadastro` (abaixo) | `exportacao-job.ts:548` |
| `gerarExportacao(data, deps)` | Job idempotente: só age sobre `pendente`; cota esgotada, anonimização no meio ou última tentativa → `falhou` | `exportacao-job.ts:922` |
| `expirarExportacao` / `expirarExportacoesVencidas` | Apaga o ZIP e marca `expirada` na transação do arquivo; a varredura diária pega o que o job de +24 h não conseguiu | `exportacao-job.ts:1163,1074` |

Conteúdo do ZIP: `dados.json`, `prontuario.pdf`, `laudos/<data>-<nn>.<ext>` e `diario/<data>-<n>.jpg` (nomes sem texto do usuário; `exportacao-job.ts:672,680,980-981`). Laudos e fotos guardados sem recompressão. Acima de `LIMITE_LAUDOS_BYTES = 100 MB` (`exportacao-job.ts:423`) o que não cabe fica fora com `laudosForaDoZip = true`.

Nunca exportados: `consultation_notes`, `patient_tags`/`patient_tag_links` (Plano 03, "Conteúdo da exportação"), motivo de cancelamento escrito pela nutricionista, texto e destino das mensagens.

Plano 10A: o ZIP traz os PDFs assinados das receitas em `documentos/` e a chave `documentos` no `dados.json`
(`documentosParaExportacao`): equipe = todos, com a justificativa de uso; titular = só os emitidos, com a justificativa
e o recebimento; nunca o PDF preparado nem o motivo de cancelamento.

Plano 11: o `dados.json` ganha a seção `ia` (id, tipo, situação, `criadoEm`, `encerradoEm`, `enviadoEm` = `saiu_em` e o
provedor quando o laudo saiu; nunca a sugestão — `ia_tarefas` é `staff_only` e entra só por inclusão explícita) e, em
`paciente`, `avisoIa` (versão, data, canal), `avisoIaEnviadoEm` e `recusouIaEm`, nos dois escopos
(`exportacao-job.ts`).

Plano 15: o `dados.json` ganha a chave `iaNutri` (`iaNutriParaExportacao`, `src/modules/ia/nutri-paciente/lgpd.ts`), nos
dois escopos: os consentimentos da IA Nutri com IP e user-agent ("Autorizou", "Desativou", "Desativou (pedido registrado
pela nutricionista)") e as mensagens com rótulos legíveis (autor, texto ou o texto fixo traduzido, categoria, risco,
avaliação, `enviadaEm`/`destino` só da pergunta que saiu, data e situação da dúvida enviada à nutricionista), datas ISO
8601 (LGPD art. 19, § 3º); nunca fontes, motivo técnico, modelo, versão das instruções ou custo; o esqueleto da
revogação fica de fora. No escopo da equipe, a pergunta com risco de quem desativou a IA Nutri vai sem o texto (D22: lida
uma vez, pela fila "Dúvidas dos pacientes"; [§10.14.7](10-ia.md#10147-retenção-exclusão-anonimização-e-exportação-rn-181-d8--180-dias-d22-76-133)).

Plano 18 (§10, D18, RN-262): o `dados.json` ganha `paciente.cadastro` nos **dois** escopos (`cadastroParaExportacao`,
`exportacao-job.ts:105`, por inclusão explícita de cada coluna): `cpf` e `telefoneFixo` formatados como a tela,
`exportacao-job.ts:104`, por inclusão explícita de cada coluna): `cpf` e `telefoneFixo` formatados como a tela,
`exportacao-job.ts:109`, por inclusão explícita de cada coluna): `cpf` e `telefoneFixo` formatados como a tela,
`identidadeDeGenero`, `estadoCivil` e `escolaridade` pelo **rótulo** que a tela mostra (LGPD, art. 18, II e V; art. 19,
§ 3º), `nomeSocial`, `ocupacao`, `nacionalidade`, `naturalidade`, `endereco` (`cep` com hífen, `rua`, `numero`,
`complemento`, `bairro`, `cidade`, `uf`) e `observacao`; sem linha, `cadastro: null`. É o único lugar fora do
formulário com o CPF. O `prontuario.pdf` (`Identificacao`, `prontuario-pdf.tsx:70`) passa a trazer a identificação da Res.
CFN 594/2017: "Nome: {nome civil}", logo depois "Nome social: …" (quando há; D7), nascimento, sexo, identidade de gênero,
estado civil, nacionalidade, naturalidade, escolaridade, ocupação, endereço numa linha e os dois telefones; **sem** o
CPF (RN-262) e **sem** a observação (fica no `dados.json`). Campo vazio sai "-". O ZIP não tem LEIA-ME: o que a spec
§10 diz do "LEIA-ME da exportação" não tem onde entrar (divergência #17 abaixo). A guarda
`colunas-decididas.test.ts` quebra quando aparece coluna nova em `patients` ou `patient_cadastro` sem a decisão de
exportação, anonimização e IA (§2.11, passo 8).

Plano 20: o `dados.json` ganha a chave `financeiro` (a última; `financeiroParaExportacao`, `src/modules/financeiro/titular.ts`,
chamada em `exportacao-job.ts:593`), nos **dois escopos**, por inclusão explícita (`fin_lancamentos` é `staff_only`, como
chamada em `exportacao-job.ts:600`), nos **dois escopos**, por inclusão explícita (`fin_lancamentos` é `staff_only`, como
chamada em `exportacao-job.ts:656`), nos **dois escopos**, por inclusão explícita (`fin_lancamentos` é `staff_only`, como
`ia_tarefas`; o comentário de `montarDados` cita as duas): vencimento, pagamento, valor (centavos e "R$ …"), forma, situação
no dia da exportação (no fuso), categoria, descrição, início da consulta ligada, data e motivo do cancelamento; nunca quem
lançou nem quem cancelou (F-D22: cópia integral do que é do titular, LGPD art. 19, § 3º). O `prontuario.pdf` não muda e
nenhum arquivo novo entra no ZIP ([§12.9](12-financeiro.md#129-lgpd-us-307-us-309-f-d16-f-d17-f-d22-f-d23)).

Plano 22 (PR 2; RN-376, RN-378, RN-383, RN-399, EP-D19, EP-D41): em `exames[]`, as linhas de `valores` levam
`refMin`/`refMax` quando informados, e cada exame ganha `versoesAnteriores` (de `exam_versoes`, `staff_only`, por inclusão
explícita, da mais antiga para a mais nova: `versao`, `titulo`, `data`, `valores` e `alteradoEm`; **sem** a justificativa e
sem o autor) e `notaDeInterpretacao` (a em vigor, de `exam_interpretacoes`, `null` sem nota ou com a nota apagada; nos
**dois** escopos — é a interpretação clínica do exame do titular, não nota privada, e a tela avisa: "Não aparece no app;
entra na cópia dos dados que o paciente pedir."). Só no escopo da equipe, `notasAnteriores` (`versao`, `texto` — nulo =
"Apagar nota" — e `criadoEm`, sem o autor). São duas consultas a mais, depois da de `exams` (`montarDados`,
`exportacao-job.ts:494`, `:506`; montagem em `:694-696`; tipo em `:241-262`). A nota não vai ao `prontuario.pdf`. Depois da
anonimização, a nota e a justificativa saem nulas ([§2.5.13](02-banco-de-dados.md#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22)). Plano 22, PR 3
(RN-385, RN-399): cada exame leva também `mostradoNoAppEm` — o instante da liberação no app em ISO, `null` quando o exame
não aparece (nunca liberado ou retirado); quem ligou e quem retirou ficam no `audit_log` ([§4.2.13](#4213-mostrar-no-app-plano-22-pr-3)).

Plano 27 (RN-553): o `dados.json` ganha `questionarios` **depois** de `financeiro` (`questionariosParaExportacao`,
`exportacao-job.ts:435`), nos dois escopos e em todas as situações, com `enviadoPor`/`canceladoPor` só no escopo da equipe;
`anamneses[]` ganha `origemQuestionario` (`{ respondidoEm, diaDaResposta }` ou nulo). O `prontuario.pdf` leva a nota SIC na
anamnese copiada e a seção "Questionários pré-consulta — informações dadas pelo paciente (SIC)" depois de Anamneses, só
com os respondidos ([§4.2.14](#4214-questionário-pré-consulta-plano-27-pr-2)). O teste do Plano 20 que exigia `financeiro`
como a última chave aceita depois dela só as seções do Plano 27. No PR 3, `metas` entra depois de `questionarios`
(`metasParaExportacao`, `exportacao-job.ts:470`; a última chave hoje), nos dois escopos, com `criadoPor` só no da equipe,
e o `prontuario.pdf` ganha a seção "Metas" (adesão e registros) antes de "Pedidos do titular (LGPD)"
([§4.2.15](#4215-metas-do-paciente-plano-27-pr-3)).
Plano 19 (RN-257, `planosParaExportacao`): cada plano leva também `modo`, `macrosPrescritos`, `referencia` (a cópia
congelada do perfil, só de publicado e arquivado), `nutrientesExibidos`, em cada refeição `diasSemana` (rótulo por
extenso e números) e `descricaoLivre`, em cada item `fonte` e `micros` congelados (lidos por `lerCongelados`; congelado
fora do formato → os dados atuais, `congeladoDe`), `listasSubstituicao` (as cópias, por `lerCopiaDaLista`) e
`conteudosLigados` (tipo e título; no escopo `titular`, só o conteúdo que ainda existe e está publicado; na `equipe`,
todos, o excluído como "{título} (excluído)"). A biblioteca do consultório não entra. Uma cópia de lista fora do formato
derruba o ZIP inteiro (Minor da Tarefa 10d, backlog P19-B1). Os micros vão ao titular (LGPD art. 18, II), ao contrário
do app (RN-240).

Validade do link: 24 h (`EXPORTACAO_VALIDADE_MS`, `exportacao.ts:14`). O ZIP não vai para o backup de `/data` (Plano 03, decisão do dono).

### 4.2.10 Ficha do paciente: Início, Perfil, cabeçalho e registro de seções (Plano 18, PR 1)

O Plano 18 (spec `docs/superpowers/specs/2026-11-16-nutridebby-18-ficha-cadastro-design.md`, plano
`docs/superpowers/plans/2026-11-16-nutridebby-18-ficha-cadastro.md`) sai em dois PRs (D21). Esta seção descreve o
**PR 1** (Tarefas 1–4, fundação **sem migration**, em produção pelo PR #52). O PR 2 (Tarefas 5–12c: cadastro complementar
`patient_cadastro`, lista com abas, "No app do paciente", LGPD, nome social na IA, E2E e carga) está na
[§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2); aqui ficam só as notas do que ele mudou
nas peças do PR 1.

**Arquivos.** Módulo `src/modules/ficha/`: `tipos.ts` (contrato), `secoes/` (um arquivo por seção, mais `comum.ts` e
`index.ts`), `inicio.ts`, `resumo.ts`, `adicionar.ts`, `cabecalho.ts` e `textos.ts`. Os textos ficam em `MSG_FICHA`
(`textos.ts:7`), sem import de servidor, porque o diálogo cliente lê dali. Telas em `src/app/painel/pacientes/[id]/`:
`abas.tsx`, `layout.tsx`, `prontuario.ts`, `page.tsx` (Início), `perfil/page.tsx`, `inicio/adicionar.tsx`,
`inicio/secao.tsx` e `inicio/acoes.ts`; e `src/components/foco-na-ancora.tsx`. Sem tabela nova, sem fila nova e nada
no worker. O módulo usa `pacientes` (6 imports), `documentos` (2) e `plataforma` (2). Só as telas da ficha o importam.

#### Abas (D12, RN-274)

`ABAS` (`abas.tsx:10`) tem 13 abas, nesta ordem:

- **Início** (`''`, o antigo "Resumo") e **Perfil** (`perfil`).
- Antropometria, Gasto energético, Anamnese, Atendimentos, Exames, Evolução, Privacidade e Plano alimentar.
- **Documentos**, só com `documentos_liberados` (D20 do 10A), e **IA Nutri**, com a IA Nutri ativada ou com
  participação (Plano 15).
- **Histórico**: rótulo visível "Histórico" e nome acessível "Histórico de acessos" (`nome` → `aria-label`,
  `abas.tsx:23`). O nome começa pelo texto visível (WCAG 2.5.3), e o título da página continua "Histórico de acessos".

O Início também fica ativo em `/app` e `/resumo-ia`, páginas que saem dele sem aba própria (`DO_INICIO`,
`abas.tsx:27,47`; a `/app` é a página "No app do paciente" do PR 2). Com 13 abas, a faixa cabe a 1280 px sem rolar: o comentário de `abas.tsx`
estima cerca de 1170 de 1232 px, e o E2E confere (`acessibilidade-painel.spec.ts`, caso "Plano 18: a faixa de abas…",
`scrollWidth <= clientWidth` e axe sem "incomplete"). Desde a aba Composição são 14 abas, que cabem a 1280 px com `px-1`; uma 15ª não cabe (R-266).

**Perfil** (`perfil/page.tsx:18`) recebeu, como estavam no Resumo:

- "Cadastro" (`PacienteForm`, "Salvar cadastro");
- "Acesso ao app" (título que era "Acesso ao portal"), com `textoDoAcesso`, a linha do convite por WhatsApp e
  "Reenviar convite";
- "Etiquetas".

Paciente bloqueado vê tudo só para leitura, com o aviso "Paciente bloqueado por pedido de exclusão: o prontuário é só
para consulta.". As Server Actions continuam em `src/app/painel/pacientes/actions.ts`, com a volta do login no Perfil
(`:41,57,70`). `atualizarPacienteAction` revalida o layout inteiro (`revalidatePath(…, 'layout')`, `:51`), e o
cabeçalho é lido de novo. `reenviarConviteAction` e `salvarEtiquetasAction` revalidam só o Perfil (`:64,81`). No PR 2 o
Perfil passou a ler os valores do cadastro complementar (`cadastroDoPaciente`, com `auditRead`) e o formulário ficou em
seções ([§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)).

#### Cabeçalho com a última avaliação (D13, RN-275)

`lerCabecalho(ctx, patientId)` (`cabecalho.ts:22`):

- Aceita só `ctx.role === 'nutri'`; id malformado devolve `null` sem consultar.
- Lê a última linha de `anthropometry`, ordenada por `data desc, created_at desc, id desc` (`:32`; o id só desempata).
  A seção Antropometria usa a mesma ordem.
- Seleciona só o id, a data e as medidas.
- Com avaliação, grava **um** `auditRead` (entidade `antropometria`, `entidadeId` da avaliação) na mesma transação
  (`:35`). Sem avaliação, não grava nada.

`linhaDoCabecalho` (`:49`) devolve "Última avaliação em {dd/mm/aaaa}: altura 1,65 m · peso 72,4 kg · IMC 26,6 · gordura
28,1%". A altura sai em metros com duas casas; peso, IMC e gordura, com uma; a gordura some quando é nula. Sem avaliação,
"Sem avaliação antropométrica.".

A ficha só lê o cabeçalho por `carregarCabecalho` (`src/app/painel/pacientes/[id]/prontuario.ts:25`):

- É um `cache()` do React com chave texto (`patientId`), como `carregarProntuario` (`:13`), de onde vem o `ctx`.
- Mora em `src/app` porque `src/modules` não importa de `@/app`.
- O layout chama uma vez (`layout.tsx:19`) e põe a linha com `print:hidden` (`:55`): a folha impressa pode ir para a mão
  do paciente com o peso oculto (RN-203).
- Com `peso_oculto_no_app_em`, aparece o selo "Peso oculto no app" (`:33`). O painel continua mostrando o peso (RN-204).

O layout não roda de novo entre abas irmãs. Roda no carregamento completo e a cada `revalidatePath(…, 'layout')`, e cada
execução grava uma linha "Visualizou" de antropometria (custo aceito na D13). A guarda `cabecalho-fonte.test.ts` impede
outra chamada direta, que gravaria mais uma linha:

- `carregarCabecalho` é `cache(async (patientId: string)`;
- em `src/app`, só `prontuario.ts` cita `lerCabecalho`;
- o layout lê só por `carregarCabecalho`.

#### Página Início (US-262, US-263)

`InicioPage` (`src/app/painel/pacientes/[id]/page.tsx:49`) carrega três coisas em paralelo (`:55`), cada uma na sua
transação: `iaDoAssistente`, `secoesDoInicio` e `cartaoResumo`. A tela mostra, nesta ordem:

1. O botão **Adicionar** (`:34`). Fica fora para paciente bloqueado ou anonimizado; o arquivado registra, como em cada
   aba (`:29`).
2. O cartão **Resumo** (`:36`).
3. O bloco "Inteligência artificial" da US-120, como estava (`:43`).
4. As seções, numa `<section data-guia="secoes-inicio">` com o `<h2>` "Registros do prontuário" só para leitor de tela
   (`:53`).

A página abre só com a leitura auditada do paciente, de `carregarProntuario`, e a da última antropometria, do layout.
O cartão e as 8 seções do Plano 18 não gravam trilha (§2.8.3); a seção "Financeiro" (Plano 20) declara `leitura`, e
`secoesDoInicio` grava por ela um "Visualizou — Financeiro" por abertura, só quando há lançamento.

- **Cartão Resumo** (RN-276), `cartaoResumo(ctx, fuso, paciente)` (`resumo.ts:25`), só da sessão `nutri`:
  - "Aniversário: {dia} de {mês}", sem o ano;
  - "Paciente desde {dd/mm/aaaa}", do `created_at` no fuso;
  - "Plano alimentar publicado em {data}" ou "Nenhum plano publicado".

  O plano sai de uma consulta a `meal_plans` com `status = 'publicado'` (RN-01: no máximo um). Sem `auditRead`: as datas
  vêm do paciente que `carregarProntuario` já leu e auditou, e a do plano é só uma data. `linhasDoResumo` (`:53`) monta as
  linhas. No PR 2, a nota "Cadastro incompleto" (RN-269) fica dentro do cartão e o cartão "No app do paciente" ao lado
  dele ([§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)).
- **Seção** (`inicio/secao.tsx:15`, RN-278):
  - `<details>` aberto quando `total > 0`;
  - `<summary>` em `block min-h-11 py-2`, sem `flex`, com o `<h3>` "{Título} ({n})" e a seta em SVG `aria-hidden`;
  - no corpo, até 3 links "{rótulo} · {dd/mm/aaaa} · {situação}" e "Ver todos", com o nome acessível
    "Ver todos: {Título}";
  - seção vazia: "Nenhum registro ainda.".

  Os links das seções e do diálogo usam `prefetch={false}`, porque as páginas de destino gravam `auditRead`. Guardas de
  fonte em `secao.test.ts` e `adicionar.test.ts`.
- **Adicionar** (D15, D25, RN-280), `Adicionar` (`inicio/adicionar.tsx:17`):
  - Botão "Adicionar" com o nome acessível "Adicionar ao prontuário", `aria-haspopup="dialog"` e
    `data-guia="adicionar-prontuario"`.
  - Abre um `<dialog>` nativo por `showModal()`, com o foco no título "Adicionar ao prontuário" (`tabIndex={-1}`). Esc e
    "Fechar" fecham e devolvem o foco ao botão (`onClose`). O diálogo traz a dica "Antes do plano alimentar, registre a
    anamnese, a antropometria e o gasto energético.".
  - `montarAdicionar` (`adicionar.ts:27`) monta os grupos a partir das seções que `secoesDoInicio` devolveu (as
    indisponíveis já saíram) e que têm `podeAdicionar`.
  - Ordem dos itens: dentro de "Avaliações", o roteiro da consulta (`ORDEM_NO_ADICIONAR`, `:16`: Anamnese,
    Antropometria, Gasto energético, Exame, Atendimento); seção de outro plano vem depois, na ordem do registro.
  - Ordem dos grupos: "Avaliações", "Prescrições" e "Outros", cada um só quando tem item.
  - Item `href` relativo vira `/painel/pacientes/{id}/…`; absoluto em `/painel/` fica como está (`caminhoNaFicha`,
    `:19`). Item `hrefDoPaciente` (Plano 20) é chamado com o id do paciente e passa pelo mesmo `caminhoNaFicha`.
  - Item `acao` vira `<form action>` com a mesma Server Action dos botões da aba Documentos (`criarReceitaAction`,
    `criarParecerAction`). `acoesDoAdicionar` (`inicio/acoes.ts:11`) faz o `bind` ao paciente só das chaves presentes.
- **Foco no destino.** `FocoNaAncora` (`src/components/foco-na-ancora.tsx:10`, cliente) põe o foco no elemento da
  âncora ao montar e a cada `hashchange`. Âncora malformada ou inexistente não faz nada. Está nas abas Antropometria,
  Gasto energético, Exames e Atendimentos, nos `<h2>` `nova-avaliacao`, `novo-calculo`, `novo-exame` e
  `novo-atendimento`, que ganharam `tabIndex={-1}`. Na Anamnese, a âncora `#modelo` é o `<select id="modelo">` que já
  existia: "Adicionar → Anamnese" nunca abre `anamnese/nova` sem modelo, que dá `notFound()`.

#### Registro de seções (D14, RN-277, spec §11)

`SECOES_DA_FICHA` (`secoes/index.ts:17`) é a lista ordenada das seções do Início. Cada seção é uma `SecaoDaFicha`
(`tipos.ts:38`):

| Campo | Contrato |
|---|---|
| `id`, `titulo` | Únicos (guarda `registro.test.ts`); títulos das 8 do Plano 18 em `MSG_FICHA.titulos` (o do Financeiro, em `MSG_FINANCEIRO.menu`) |
| `aba` | Segmento da aba do "Ver todos" (`''` = Início), quando não há `verTodos` |
| `verTodos?(patientId)` | "Ver todos" fora da ficha: caminho absoluto em `/painel/` (ex.: o Financeiro do Plano 20). Resolvido por `verTodosDa` (`inicio.ts:22`) |
| `disponivel(tenant, paciente, total)` | Se a seção aparece. **Monótona no total**: com o total maior, nunca passa de `true` a `false` (`tipos.ts:48-53`). `secoesDoInicio` chama primeiro com `Number.POSITIVE_INFINITY` e pula sem consultar a seção que não apareceria com total nenhum (`inicio.ts:50`); depois confere com o total real (`:52`). O `total` só serve à RN-192 (envios) |
| `resumo(tx, patientId, fuso)` | Contador e os 3 últimos numa consulta (`count(*) over ()` + `limit 3`: `totalJunto` e `LIMITE_DA_SECAO`, `secoes/comum.ts:8,11`); o fuso converte instantes no dia do tenant (`diaNoFuso`, `:14`). Pode devolver `podeAdicionar: false` para esconder o `adicionar` da seção (padrão `true`) |
| `leitura?: { entidade }` | Seção que devolve dado auditado (o Financeiro do Plano 20). `inicio.ts` grava **um** `auditRead` dessa entidade, com `entidadeId: null`, na mesma transação e só quando a seção devolve itens (`inicio.ts:53`). O arquivo da seção nunca chama `auditRead`. Nenhuma das 8 seções do Plano 18 declara `leitura`; só o Financeiro (`{ entidade: 'financeiro' }`) |
| `adicionar?` | Lista de `{ grupo, rotulo, destino }`: grupo `'avaliacoes' \| 'prescricoes' \| 'outros'` (`tipos.ts:34`; "Outros" só aparece quando alguma seção o usa); destino `{ href }` (relativo à ficha, sem `/` inicial, ou absoluto em `/painel/`), `{ hrefDoPaciente(patientId) }` (absoluto em `/painel/` com o paciente, Plano 20: a `{ href }` absoluta é fixa e não leva o paciente) ou `{ acao: ChaveDeAcao }` (`'criar-receita' \| 'criar-parecer'`, `tipos.ts:25,31`) |
| `noApp?` | `contar` e `visiveis` sobre `TxDePaciente` (`tipos.ts:22`, tipo marcado que só `no-app.ts` cria). Implementam (PR 2): `plano-alimentar`, `antropometria`, `atendimentos`, `exames-enviados` e `documentos` |

`secoesDoInicio(ctx, tenant, paciente)` (`inicio.ts:35`):

- Aceita só a sessão `nutri` (`:41`); id malformado devolve `[]` (`:42`).
- Roda **todas** as seções numa transação (`withTenant`), uma consulta por seção.
- Devolve cada seção só com `id`, `titulo`, `aba`, `verTodos` (já resolvido), `resumo` e `podeAdicionar`
  (`SecaoNoInicio`, `:9`).
- Refaz cada item só com as chaves do contrato (`comoItem`, `:12-19`), e uma seção não passa adiante coluna a mais.
  `ItemDaSecao` tem exatamente `id`, `rotulo`, `data` (AAAA-MM-DD no fuso), `situacao?`, `noApp` e `href`
  (`tipos.ts:12`). `secoesDoInicio` devolve `noApp: false`; a página do Início liga o selo nos ids que `noAppDoPaciente`
  achou no contexto do paciente (`secoesComSelo`, `src/app/painel/pacientes/[id]/page.tsx:27`; PR 2).

Sem conteúdo clínico: rótulo genérico, data e situação, nunca o nome do modelo da anamnese nem o do exame, que são dado
de saúde ("Anamnese gestante", "Glicemia"; D14). É o precedente da agenda, da lista de pacientes e das listas de
documentos (P05 D10, 10A D17).

As 8 seções do Plano 18, na ordem do registro:

| `id` (arquivo em `secoes/`) | Título | Item: rótulo · data · situação | Item abre | "Ver todos" | Aparece | Adicionar |
|---|---|---|---|---|---|---|
| `plano-alimentar` | "Plano alimentar" | "Plano alimentar" · publicação ou criação (`coalesce`), no fuso · Rascunho/Publicado/Arquivado; versão mais nova primeiro | `plano-alimentar/{id}` | aba Plano alimentar | sempre | Prescrições: "Plano alimentar" → `plano-alimentar` |
| `antropometria` | "Antropometria" | "Avaliação" · `data` (sem as medidas) | `antropometria` | aba Antropometria | sempre | Avaliações: "Antropometria" → `antropometria#nova-avaliacao` |
| `gasto-energetico` | "Gasto energético" | "Cálculo" · dia do cálculo no fuso | `gasto-energetico` | aba Gasto energético | sempre | Avaliações: "Gasto energético" → `gasto-energetico#novo-calculo` |
| `anamneses` | "Anamneses" | "Anamnese" · `data` (nunca o modelo) | `anamnese/{id}` | aba Anamnese | sempre | Avaliações: "Anamnese" → `anamnese#modelo` |
| `atendimentos` | "Atendimentos" | "Atendimento" · `data` (sem orientações nem notas) | `atendimentos/{id}` | aba Atendimentos | sempre | Avaliações: "Atendimento" → `atendimentos#novo-atendimento` |
| `exames` | "Exames" | "Exame" · `data` (nunca o título) | `exames` | aba Exames | sempre | Avaliações: "Exame" → `exames#novo-exame` |
| `exames-enviados` | "Exames enviados pelo paciente" | "Envio do paciente" · dia do envio no fuso · Processando/Aguardando revisão/Aceito/Recusado/Expirado/Falhou; fora o cancelado e nada do titular bloqueado ou anonimizado | `/painel/exames-recebidos/{id}` em recebido, aceito e recusado; a aba Exames nas outras (`ABRE_A_REVISAO`, `exames-enviados.ts:14`) | aba Exames | titular nem bloqueado nem anonimizado (como a fila de exames recebidos) e recebimento ligado (`examesPacienteAtivadoEm`) ou algum envio (RN-192) | — |
| `documentos` | "Documentos" | `TIPO_DOCUMENTO_ROTULO` ("Receita"/"Parecer nutricional") · dia da criação no fuso · `ROTULO_STATUS` | `documentos/{id}` | aba Documentos | só com `documentosLiberados` (D20 do 10A) | Prescrições: "Receita" (`criar-receita`) e "Parecer nutricional" (`criar-parecer`) |

Depois delas, no fim do registro, a do **Plano 20**:

| `id` (arquivo em `secoes/`) | Título | Item: rótulo · data · situação | Item abre | "Ver todos" | Aparece | Adicionar |
|---|---|---|---|---|---|---|
| `financeiro` | "Financeiro" | "Entrada — {categoria}" · data de referência (pagamento ou vencimento) · Previsto/Em atraso/Recebido/Cancelado; nunca valor nem descrição. Lida por `resumoFinanceiroDoPaciente` (módulo do Financeiro), com `leitura: { entidade: 'financeiro' }` | `/painel/financeiro/lancamentos/{id}` | `/painel/financeiro/lancamentos?paciente={id}` (`verTodos`) | sempre (sem configuração, "Financeiro (0)") | Outros: "Nova entrada" → `/painel/financeiro/lancamentos/novo?tipo=entrada&paciente={id}` (`hrefDoPaciente`); fora com o paciente bloqueado ou anonimizado (`podeAdicionar: false`) |

Detalhe no [§12.4.4](12-financeiro.md#1244-seção-financeiro-no-início-da-ficha-us-308-rn-329).

**Pendurar uma seção nova** (spec §11; o Financeiro do Plano 20 foi o primeiro uso):

1. Crie `src/modules/ficha/secoes/<id>.ts` exportando uma `SecaoDaFicha`, com rótulos genéricos e sem conteúdo clínico.
   O arquivo só importa o que está em `IMPORTS_PERMITIDOS` (`registro.test.ts`). Import novo entra na lista de propósito,
   com a revisão vendo, e nunca é helper que audite por padrão.
2. Acrescente **uma linha** no fim de `SECOES_DA_FICHA`, sem reordenar as outras. Os testes do Plano 18 filtram as 8
   dele por `test/ficha.ts` (`DO_PLANO_18`, `SECOES_DO_PLANO_18`), e a seção nova não os quebra.
3. Dado auditado: declare `leitura: { entidade }` (a entidade também em `ENTIDADE_ROTULO`). Nunca chame `auditRead` no
   arquivo.
4. Se a seção cria registro, preencha `adicionar`. Ação nova (não link) pede uma chave nova em `ChaveDeAcao` e a entrada
   em `ACOES` de `inicio/acoes.ts`.
5. Se o paciente vê aquilo no app, implemente `noApp`, contado no contexto de paciente (o `TxDePaciente` que
   `noAppDoPaciente` passa), e o caso de paridade em `src/modules/ficha/no-app.test.ts`. A seção não abre o contexto
   sozinha nem escreve a palavra do contexto sem login (a guarda `sem-conta-guarda.test.ts` lê os comentários também).

Fora disso, é mudança de contrato, decidida com a orquestradora e o `revisor-rls`.

Testes: `src/modules/ficha/secoes.test.ts` (Testcontainers) cobre:

- chaves exatas;
- contador e 3 últimos, com os desempates;
- conteúdo clínico ausente;
- nenhum `audit_log` gravado pelas 8 seções do Plano 18;
- a `leitura` de uma seção de teste;
- Documentos desligados;
- a RN-192;
- outro tenant e papel.

A seção do Financeiro tem os próprios testes em `secoes/financeiro.test.ts` (§12.4.4). `cabecalho.test.ts` e
`resumo.test.ts` cobrem o cabeçalho e o cartão. A guarda de fonte `registro.test.ts` cobre a
ordem, os ids, um arquivo por seção, nenhum `auditRead`, a lista fechada de imports e os destinos (§7.4.3).

### 4.2.11 Cadastro complementar, lista e "No app do paciente" (Plano 18, PR 2)

PR 2 do Plano 18 (Tarefas 5–12c; spec v0.3, US-260, US-261, US-264, RN-260 a RN-284), conferido no branch local
`plano-18-pr2` em `3799409` (17/11/2026), antes da revisão final e do rebase. Migrations `0124_patient_cadastro` (gerada)
e `0125_rls_patient_cadastro` (custom), geradas de novo sobre a `main` (procedimento da seção "Migration" do plano):
se outra migration entrar antes do merge, os números mudam.

#### Cadastro complementar (`patient_cadastro`, D1, RN-260 a RN-265)

Os campos de identificação da Res. CFN 594/2017 (art. 4º, § 1º, I) que não estavam em `patients` (nome social, a pedido;
identidade de gênero, estado civil, escolaridade, ocupação, nacionalidade, naturalidade, telefone fixo e endereço) e
mais o CPF e a observação, que a resolução não lista (decisão do produto: identificar sem engano e anotar o que o paciente
pode receber na cópia dos dados), ficam numa tabela filha, uma linha por paciente ([§2.5.4](02-banco-de-dados.md#254-prontuário-pacientests); proteção na matriz da §2.5.1).

| Peça | O que faz | Onde |
|---|---|---|
| `CAMPOS_DO_CADASTRO`, `CadastroComplementar` | Os 17 campos, na ordem do formulário (`telefoneFixo` ↔ `telefone_fixo_e164`) | `cadastro.ts:43`, `:68` |
| `validarCadastro` / `formaDoCadastro` | As regras dos CHECKs da tabela, numa fonte só: o `pacienteSchema` usa `formaDoCadastro` (zod) e `gravarCadastro` passa os valores de novo por `validarCadastro` antes de gravar — o 23514 levaria a linha inteira ao log do Postgres. Listas fechadas e rótulos em `cadastro-textos.ts` (sem banco: o formulário cliente importa de lá) | `cadastro.ts:185`, `:214`; `cadastro-textos.ts:19` |
| `normalizarCpf`, `cpfValido`, `formatarCpf` | Só os 11 dígitos; dígitos verificadores (rejeita os 11 iguais); "000.000.000-00" | `cpf.ts:8`, `:21`, `:27` |
| `gravarCadastro(tx, …)` | Na transação de `criarPaciente`/`atualizarPaciente` (o paciente já travado ou recém-criado). Só os campos **enviados** mudam: chave ausente mantém o gravado; `''`/`null` esvazia. A linha só nasce com algum campo preenchido (*upsert* em `(tenant_id, patient_id)`); depois, esvaziar tudo grava nulo | `cadastro.ts:305` |
| `conferirCpf` (D23, RN-261) | Antes do INSERT, `pg_advisory_xact_lock(hashtext('patient_cadastro_cpf'), hashtext(tenant_id || ':' || cpf))` e a busca do outro paciente do consultório com o mesmo CPF: dois cadastros iguais ao mesmo tempo se enfileiram e o segundo acha o primeiro. Repetido → `CpfRepetidoError` com `outroId` (nulo quando o outro está bloqueado ou anonimizado: sem link). Plano 26 (RE-D71): na sessão da recepção, que não vê o cadastro do paciente bloqueado nem do anonimizado (RLS), sob a mesma trava ela também pergunta a `app_cpf_em_uso` (`SECURITY DEFINER`, só sim/não, qualquer paciente do consultório; o papel vem de `app_current_role()` da própria transação): sim **ou nulo** (falha fechada) vira `CpfRepetidoError(null)`, sem o link. O índice único `patient_cadastro_cpf_unico` é só a última defesa (o 23505 levaria o CPF ao log) | `cadastro.ts:268-297`, `:218` |
| `cadastroDoPaciente(ctx, id)` | **O único lugar que lê os valores** (D20): a aba Perfil. Grava `auditRead` (entidade `patients`, `entidade_id` = id da linha de `patient_cadastro`, "Cadastro do paciente"); sem linha, `null` sem auditar | `cadastro.ts:339` |

Regras de exibição (D4, RN-262): o CPF só aparece no campo do Perfil/Novo paciente e no `dados.json`. Nunca na lista, no
cabeçalho, no Início, no "No app", no `prontuario.pdf`, em URL, em log (da aplicação e do Postgres), no Sentry, em
mensagem, e-mail, push ou WhatsApp; nenhuma mensagem de erro repete o valor digitado (`MSG_CADASTRO`). Teste "nada do
cadastro em log nem no Sentry (RNF-262)" em `cadastro.test.ts:419` (logger espiado; `filtrarEvento` e
`filtrarBreadcrumb` de `src/lib/sentry-filtro.ts`, sem mudança no filtro).

Trilha (regra 8): o gatilho grava as escritas como entidade `patients`. Como o `entidade_id` é o id da linha do
cadastro (≠ titular), o `criar` dela aparece no Histórico de acessos como "Alterou" (`rotuloDaAcao`,
`src/modules/plataforma/audit.ts`): criar o paciente com cadastro não mostra dois "Criou", e o primeiro preenchimento de
um paciente antigo não parece um cadastro novo. O "Excluiu" de ator nulo da anonimização continua "Excluiu".

**Formulário em seções** (`src/app/painel/pacientes/paciente-form.tsx`, US-260, spec §8.4): o mesmo formulário em
"Novo paciente" e no Perfil, com `fieldset`/`legend` e o `<h2>` de cada seção — "Dados gerais", "Contato e endereço" (o
endereço num `fieldset` "Endereço (opcional)") e "Observação"; no Perfil vêm depois "Acesso ao app" e "Etiquetas". Os
rótulos mudaram: "Nome completo", "Celular / WhatsApp (opcional)", "Nome social (opcional)" etc. (`MSG_CADASTRO.rotulos`).
Erros por campo com `aria-describedby` e, com o formulário longo, "Revise os campos marcados." junto do botão e o foco
no primeiro campo com erro. CPF repetido: "Já existe um paciente com este CPF neste consultório." e o link "Abrir o
cadastro existente (abre em nova aba)" (só com `outroId`); o digitado continua no campo. A Observação traz o aviso de
que vai na cópia dos dados do titular (D3) e o contador "{n} de 1.000 caracteres". O agendamento público continua sem
os campos novos.

**Nome social** (D7, RN-266):

- Tela da ficha: o `<h1>` mostra o nome social e, abaixo, "Nome de registro: {nome}" (`layout.tsx:36-50`).
- Impressão: o nome civil no `<h1>` e "Nome social: {nome social}" logo depois (classes `print:`; Res. CFN 594/2017,
  art. 4º, § 1º, I). O mesmo vale para o `prontuario.pdf` (§4.2.9). Teste em `impressao.test.ts`.
- Lista: só o nome exibido (o social, quando há); a busca procura nos dois; a ordem é pelo nome exibido.
- Privacidade: com nome social, a confirmação do pedido de exclusão pede o **nome de registro** e o mostra
  (`MSG_LGPD.confirmarNomeDeRegistro`, `lgpd.ts:53`; `privacidade/page.tsx:132`), porque a conferência é com
  `patients.nome`.
- IA: entra só na máscara ([§10.13.1](10-ia.md#10131-o-que-sai-e-a-pseudonimização-d8d11-rn-115-rn-120)).

#### Lista de pacientes (US-261, RN-270 a RN-273)

`src/app/painel/pacientes/page.tsx` (textos em `textos.ts`, `MSG_LISTA`):

- Abas "Ativos", "Inativos" (os arquivados, com a dica "Pacientes arquivados: sem acesso ao app e sem notificações. O
  prontuário continua guardado.") e "Todos"; o link "Ver bloqueados" (`?situacao=bloqueados`) abre os bloqueados por
  pedido de exclusão, só para consulta. Os links antigos `?status=arquivado` e `?status=bloqueado` continuam valendo
  (`filtroDaUrl`).
- "Ordenar por": "Nome (A–Z)", "Nome (Z–A)", "Mais recentes", "Mais antigos" — trocar a ordem mantém a busca, a aba e a
  etiqueta.
- Colunas "Nome", "Idade", "E-mail", "Acesso ao app" (`situacoesDoAcesso`, uma consulta só), "Desde" (a data do
  cadastro) e "Ações". Nada do cadastro complementar além do nome social.
- Menu "Ações de {nome}" por linha (`menu-da-linha.tsx:26`, disclosure com `aria-expanded`/`aria-controls`): "Abrir
  ficha", "Editar cadastro", "Arquivar" ou "Reativar" e "Pedir exclusão (LGPD)" (só leva à aba Privacidade). Esc e o
  clique fora fecham; o foco que sai do menu também fecha, sem voltar ao botão.
- Arquivar e reativar pela lista (`arquivarDaListaAction`/`reativarDaListaAction`, `actions.ts:107,111`; D26): as mesmas
  funções da aba Privacidade (arquivar apaga os convites pendentes), com a confirmação do navegador; a volta é para a
  mesma lista, montada no servidor, com `ok` e um marcador `r` novo a cada ação, e a região `role="status"` (sempre
  montada acima da tabela) anuncia "Paciente arquivado." ou "Paciente reativado." com o foco no título. Paciente
  bloqueado: nada muda.

#### Início: nota "Cadastro incompleto", cartão e selo "No app" (RN-269, RN-276, RN-279)

`InicioPage` (`src/app/painel/pacientes/[id]/page.tsx:49`) passou a carregar, junto com as seções, o cartão Resumo e a
IA, a nota "Cadastro incompleto" e o "No app do paciente":

- **Nota "Cadastro incompleto"** (`src/modules/ficha/incompleto.ts`): `presencaDoCadastro` (`:19`) lê só expressões
  `campo is not null` (nunca o valor; D20) da lista fechada — data de nascimento, sexo, identidade de gênero, estado
  civil, nacionalidade, naturalidade, escolaridade, ocupação, endereço (CEP, rua, número, bairro, cidade e UF; o
  complemento não conta) e telefone (celular ou fixo). Nome social, CPF e observação ficam fora. `textoDoIncompleto`
  (`:44`): até 3 itens, "Cadastro incompleto: faltam {itens}." (vírgula e "e"); 4 ou mais, "Cadastro incompleto: faltam
  {n} dados.". Sem `auditRead`. A nota fica dentro do cartão Resumo, com o link "Completar no Perfil"
  (`prefetch={false}`: o Perfil audita), e não aparece para bloqueado nem anonimizado (`page.tsx:54`).
- **Cartão "No app do paciente"** (`inicio/cartao-no-app.tsx:43`): o acesso ("Acesso: ativo · último acesso em
  {data}" ou o convite), o plano publicado, os documentos (só com `documentosLiberados`) e os conteúdos, com "Ver
  detalhes" para a página `/app`.
- **Selo "No app"** nos itens das seções que o paciente vê (`secoesComSelo`, `page.tsx:27`): os ids que
  `noAppDoPaciente` achou no contexto do paciente; nunca reproduzido na sessão `nutri`. Com "Não mostrar peso no app", a
  seção Antropometria diz "Peso e IMC ocultos no app." (`page.tsx:100`).
- Se o "No app" falhar, o Início abre sem o cartão e sem o selo; o log leva só o nome do erro (`page.tsx:30-36`).

#### "No app do paciente" (US-264, D16, D24, RN-279, RN-281)

`noAppDoPaciente(ctx, patientId, itens?)` (`src/modules/ficha/no-app.ts:84`) diz o que o paciente vê hoje no app,
contado com as regras do próprio app. Só a sessão `nutri` chama (`:90`). Três passos:

1. **Sessão `nutri`, uma transação** (`:95`): confere que o paciente é do consultório. Arquivado, bloqueado ou
   anonimizado param aqui: só a linha do acesso, nada mais é lido (`semAcesso`, `:58`; minimização, LGPD art. 6º, III).
   Com o paciente ativo: as marcas de peso oculto, WhatsApp e pausa dos lembretes; o % de gordura e a IA Nutri do
   consultório; o último dia de acesso (`access_events`); os aparelhos com push; a participação na IA Nutri; o plano
   publicado com a data, a lista de compras (a regra de `listaDoPlano`) e as **receitas sugeridas** (D24: contadas aqui,
   porque a liberação das receitas do plano é só do "Meu plano" do portal); os lembretes do Plano 17 (só as marcas
   ligado/desligado pelo paciente, nunca o texto).
2. **Situação do acesso** (`situacaoDoAcesso`): ativo, convite pendente (com "Vale até …"), expirado ou sem convite.
3. **Contexto do paciente sem login** (`comoPaciente`, `:41`, só com o paciente ativo e com conta): para cada seção com
   `noApp`, `contar` e, para os ids pedidos, `visiveis`; os conteúdos publicados que a audiência deixa ver (a política
   `paciente_conteudo_visivel` e a etiqueta decidem); o diário dos últimos 30 dias. O contexto e as travas estão na
   [§3.8](03-autenticacao-e-acesso.md#38-sessão-do-paciente-vínculos-nd_vinculo-e-contexto-conta).

Devolve só números, datas, ids e marcas (`NoApp`, `:14`); nenhuma leitura é registrada no `audit_log` (o que sai não é
dado de saúde). As seções com `noApp`: `plano-alimentar` (publicado), `antropometria`, `atendimentos`,
`exames-enviados` (não cancelado) e `documentos` (a RLS `paciente_so_emitidos`), todas por `noAppPor`
(`secoes/comum.ts:26`).

A página `/painel/pacientes/[id]/app` (`app/page.tsx:56`, textos exatos da spec §8.5 em `MSG_NO_APP`,
`src/modules/ficha/textos.ts:115`) mostra uma linha por assunto: Acesso, Notificações, Plano, Lembretes, Evolução,
Jornada, Documentos (com a liberação), Conteúdos, Exames (com o recebimento ligado), Diário e IA Nutri. Sem acesso, só a
linha do acesso; sem conta ainda, o que a nutricionista configurou, sem as contagens. Está na aba Início (`DO_INICIO`)
e o guia é o do `prontuario`.

**Testes.** `src/db/patient-cadastro.test.ts` (público, paciente com login, contexto sem login, gatilhos, auditoria,
CPF e CHECKs), `src/modules/pacientes/cpf.test.ts`, `cadastro.test.ts` (corrida de duas conexões sem 23505, log e Sentry
sem o valor, `outroId`, as leituras: `buscarPaciente` só com `nomeSocial`), `pacientes.test.ts` (abas, ordens, busca
pelo nome social, chaves do item da lista, `filtroDaUrl`),
`src/modules/ficha/incompleto.test.ts`, `no-app.test.ts` (paridade com o portal num cenário só: conteúdo por etiqueta,
receita fora da audiência, plano arquivado, documento cancelado e de anonimizado, envio cancelado, peso oculto, diário
dentro e fora dos 30 dias, paciente arquivado; CS-261), `no-app-fonte.test.ts` (guardas de fonte), os testes de página
(`page.test.ts`, `perfil/page.test.ts`, `app/page.test.ts`, `privacidade/page.test.ts`, `impressao.test.ts`,
`menu-da-linha.test.ts`, `actions.test.ts`, `valores.test.ts`) e o E2E `e2e/cadastro.spec.ts`
([§7](07-testes-qualidade-e-processo.md)).

### 4.2.12 Exames do consultório: catálogo, edição com versão, nota e comparativo (Plano 22, PR 2)

Conferido no branch `plano-22-exames-prescricao` em `829b0a7` (Tarefas 3 a 5b, 23/11/2026), com o PR 1 (#58: banco,
regras puras e `Dialogo`) ainda fora da `main`. Spec: `docs/superpowers/specs/2026-11-17-nutridebby-22-exames-prescricao-design.md`;
decisões EP-Dxx na §14.1 da spec e na tabela "Decisões" do plano `docs/superpowers/plans/2026-11-17-nutridebby-22-exames-prescricao.md`.
O banco está na [§2.5.13](02-banco-de-dados.md#2513-exames-do-consultório-e-filhas-do-exame-exames-catalogots-exames-filhasts-plano-22).

**Módulo `src/modules/exames/`.** As regras puras (`catalogo-regras.ts`, `classificacao.ts`, `constantes.ts`) vieram no PR 1;
o PR 2 acrescenta `catalogo.ts`, `modelos-solicitacao.ts`, `edicao.ts`, `detalhe.ts`, `interpretacao.ts` e `comparativo.ts`.
Regras comuns:

- Só a sessão `nutri`: toda função começa por `exigirNutri(ctx)` (`catalogo.ts:29`), **antes** da transação. As quatro
  tabelas são `staff_only`, e numa sessão de paciente a leitura voltaria vazia em silêncio (RN-370).
- Nada depende de `documentos_liberados` (EP-D35): catálogo, faixas, modelos, classificação, nota, edição e comparativo
  valem para todo consultório.
- O que lê ou grava a nota e as versões (`detalhe.ts`, `edicao.ts`, `interpretacao.ts`) fica **fora** de
  `src/modules/pacientes/exames.ts`, que `ia/conferencia.ts` importa (EP-D62, RN-399; guarda na
  [§10.15](10-ia.md#1015-exames-do-consultório-fora-da-ia-plano-22-rn-399)).
- Toda leitura de um exame é pelos **dois** ids (exame e paciente): sem linha → `null`, nenhum `auditRead` e 404 na tela
  (a trilha nunca atribui a leitura ao titular errado).
- Nomes, valores, faixas, notas e justificativas nunca vão a log, Sentry ou mensagem técnica de erro (RNF-370; guarda em
  `src/modules/exames/log.test.ts`: força erros em `editarExame`, `salvarNota`, `salvarExameDoCatalogo` e
  `salvarModeloSolicitacao` e confere o logger e o `beforeSend` de `src/lib/sentry-filtro.ts`).
- Textos em `MSG_EXAMES` (`constantes.ts:120`); os marcados "Texto novo … Rascunho para a Debby" não estão na §6.2 da spec
  (divergência #20).

#### Telas e rotas

| Tela | Rota | Lê por | Guia |
|---|---|---|---|
| Catálogo de exames | `/painel/exames/catalogo` (h1 "Catálogo de exames"; colunas "Exame · Unidade · Faixas · Ação"; "Novo exame" e o diálogo "Nomes de exames para começar (você escolhe o que usar)") | `listarCatalogo`, `nomesParaComecarFaltando` | `exames-do-consultorio` |
| Exame do catálogo | `/painel/exames/catalogo/novo` (h1 "Novo exame do catálogo"), `/painel/exames/catalogo/[id]` (h1 = nome) | `abrirExameDoCatalogo` | `exames-do-consultorio` |
| Modelos de solicitação | `/painel/exames/modelos`, `/novo` (h1 "Novo modelo de solicitação"), `/[id]` | `listarModelosSolicitacao`, `abrirModeloSolicitacao` | `exames-do-consultorio` |
| Aba Exames (já existia) | `/painel/pacientes/[id]/exames` | `listarExames` e `bibliotecasParaExames` (catálogo e modelos numa transação, lidos uma vez; também com o paciente bloqueado, só para classificar) | `prontuario` (v4) |
| Detalhe do exame | `/painel/pacientes/[id]/exames/[exameId]` (h2 "{título} — {dd/mm/aaaa}") | `abrirExame` | `prontuario` |
| Editar exame | `…/[exameId]/editar` (h2 "Editar exame") | `exameParaEditar` | `prontuario` |
| Versões anteriores | `…/[exameId]/versoes` (h2 "Versões anteriores") | `versoesDoExame` e `notasAnteriores` | `prontuario` |
| Comparativo | `…/exames/comparativo?ids=…` (h2 "Comparativo de exames") | `comparativo` | `prontuario` |

As telas da ficha usam h2 porque o h1 do prontuário é o nome do paciente (divergência #24). O hub `/painel/exames` tem um
layout próprio (`src/app/painel/exames/layout.tsx`) com o link "Configurações" e a navegação "Seções de exames"
("Catálogo · Modelos de solicitação", `aria-current="page"`, `secoes.tsx`). Entrada pelo cartão "Exames" ("Catálogo de
exames, faixas do consultório e modelos de solicitação."), no fim de `CARTOES` (`src/app/painel/configuracoes/page.tsx:20`);
`/painel/exames` no fim de `DO_HUB` (`src/app/painel/navegacao.ts:29`, EP-D51), que marca "Configurações" no menu (o
`/painel/exames-recebidos` não casa: `dentro()` exige a `/`). Nenhum item de menu nem aba nova (EP-D33). As oito rotas estão
em `ROTAS_DO_PAINEL` (`e2e/painel-rotas.ts`), com os ids `exameCatalogo`, `modeloSolicitacao`, `exame` e `exameComparar`
criados pela UI em `e2e/painel.ts`.

#### Catálogo de exames (US-370, RN-370 a RN-375)

| Função | O que faz | Onde |
|---|---|---|
| `listarCatalogo`, `abrirExameDoCatalogo` | Ordem `lower(nome)`; id inválido → `null` | `catalogo.ts:38`, `:43` |
| `catalogoParaLancamentoNaTransacao(tx)`, `catalogoParaDetalheNaTransacao(tx)` | O catálogo na transação de quem chama, uma leitura por tela (RNF-371); o do detalhe também com os modelos de nota | `:51`, `:68` |
| `salvarExameDoCatalogo(ctx, tenant, id, input)` | Cria (`id` nulo) ou altera, sob a trava `pg_advisory_xact_lock(hashtextextended('exames_catalogo:<tenant>', 0))` (`travarCatalogo`, `:34`), a mesma de `adicionarNomesParaComecar`. Valida por `validarExameDoCatalogo` (`catalogo-regras.ts:152`) e recusa: o 501º exame ("O catálogo chegou ao limite de 500 exames."); o nome ou outro nome que já é nome ou outro nome de outro exame, normalizado por `normalizarNome` ("Já existe um exame com este nome ou com um destes outros nomes: {nome}."); a troca da unidade com faixas gravadas, também ao apagá-la ("Remova as faixas antes de trocar a unidade.", RN-374). `atualizadaEm` = hoje no fuso do consultório só na faixa nova ou mudada. O 23505 do índice do nome vira a mesma mensagem. A mensagem técnica do nome repetido é fixa (`CatalogoError(erros, tecnica)`): o nome fica só no campo da tela, nunca na mensagem nem na pilha | `:112` |
| `excluirExameDoCatalogo` | `DELETE` simples: exames, modelos e documentos guardam cópia do nome, sem FK, e não mudam (RN-371) | `:179` |
| `nomesParaComecarFaltando`, `adicionarNomesParaComecar(ctx, nomes)` | RN-372: só os nomes de `NOMES_PARA_COMECAR` e `PAINEIS_PARA_COMECAR` (`constantes.ts`), sem unidade, faixa nem nota; texto que não é da lista é ignorado; nome já presente é pulado, e o outro nome em uso sai do exame novo; passando de 500, nada é gravado. Retorno "1 exame adicionado ao catálogo." / "{n} exames adicionados ao catálogo." | `:194`, `:207` |

O formulário do exame do catálogo (`src/app/painel/exames/catalogo/exame-catalogo-form.tsx`) tem "Nome", "Unidade
(opcional)", "Outros nomes (opcional)", "Exames que compõem este (opcional)", as "Faixas do consultório" ("Sexo do
cadastro", "Idade de … até … anos", "A partir de", "Abaixo de", "Categoria", "Fonte", "Acrescentar faixa", "Remover faixa")
e os "Modelos de nota de interpretação" ("Quando o resultado está abaixo da referência" / "acima"), com a linha fixa
"Escreva fatores a investigar e encaminhamentos; não afirme doença." e o aviso "Retire dados do paciente antes de salvar.".
A plataforma não traz faixa pronta: o catálogo nasce vazio ("Seu catálogo ainda está vazio.").

#### Modelos de solicitação (US-376, RN-391)

| Função | O que faz | Onde |
|---|---|---|
| `salvarModeloSolicitacao(ctx, id, input)` | Nome em uma linha, 1–80; exames por `validarListaDeExames(…, { max: 40, para: 'modelo' })` (`src/modules/documentos/solicitacao.ts`, PR 1); orientações ≤ 1000 por `textoLivre`. Qualquer outra chave (a indicação clínica) é ignorada; o 23505 do índice vira "Já existe um modelo com este nome." | `modelos-solicitacao.ts:92` |
| `bibliotecasParaExames(ctx)` | Catálogo e modelos numa transação (aba Exames; editor da solicitação no PR 4) | `:70` |
| `exameDosModelos(ctx, modeloId)` | Os exames como estão (o painel conta como um, para a solicitação) e as `linhas` para a análise por `expandirParaAnalise` (`catalogo-regras.ts:192`: o painel vira uma linha por componente, com a unidade do exame do catálogo que casar; um nível só, RN-373) | `:131` |
| `listarModelosSolicitacao`, `abrirModeloSolicitacao`, `excluirModeloSolicitacao` | Ordem `lower(nome)`; excluir não muda solicitação já feita ("Excluir o modelo {nome}? As solicitações já feitas não mudam.") | `:56`, `:83`, `:119` |

#### Lançar do catálogo (US-371, RN-376, RN-377)

`lerLinhasComErros(bruto)` (`src/modules/pacientes/exames.ts:60`) é a leitura das linhas no lançamento e na edição:

- erro por campo (`valores.{i}.nome`, `.valor`, `.unidade`, `.referencia`, `.refMin`, `.refMax`; `valores` para a lista
  inteira); a linha só é ignorada sem nome, valor, "de" e "até" (uma linha só com faixa vira erro, nunca some);
- limites por `lerDecimal` (finitos, |x| < 10¹⁵: "Faixa inválida. Use só números, como 70 ou 4,5."; `refMin ≤ refMax`: "O
  início da faixa deve ser menor ou igual ao fim.");
- sem referência e com faixa, grava `referencia = referenciaDaFaixa(refMin, refMax)` (`classificacao.ts:155`: "70 a 99",
  "até 200", "a partir de 30"), para os leitores que só leem `referencia` (parecer, exportação);
- `iaTarefaId` do formulário sempre ignorado.

`lerValoresComErros` (`:99`) e `lerValores` (`:105`) são os envoltórios; `criarExame` (`:117`) devolve os erros por campo.
No "Novo exame" (`exame-form.tsx` e `linhas-do-exame.tsx`): "Adicionar do catálogo" (`src/app/painel/exames/escolher-do-catalogo.tsx`:
"Buscar no catálogo", "Selecionar todos", "Adicionar {n} exames"; o painel entra expandido), "Carregar modelo de
solicitação", "Remover todos" (com a confirmação "Remover todas as linhas deste exame? Nada muda até você salvar."), a faixa
por linha ("Faixa do laudo: de {n}" e "até {n}", com a ajuda "Copie a faixa impressa no laudo."), o botão "Usar {a} a {b}"
quando `sugerirFaixa` (`classificacao.ts:137`) acha um único padrão no texto da referência (só por botão, RN-377), o aviso
"A faixa numérica não bate com o texto da referência. Confira no laudo." (`faixaDiverge`, `:168`) e a classificação neutra
já antes de salvar. O catálogo e os modelos chegam ao formulário só com nome, unidade, outros nomes, componentes e faixas.

#### Editar com versão (US-371, RN-378, EP-D21, EP-D41, EP-D44)

| Função | O que faz | Onde |
|---|---|---|
| `exameParaEditar(ctx, patientId, exameId)` | O exame pelos dois ids e o catálogo numa transação, com `auditRead` (`exames`) | `edicao.ts:45` |
| `editarExame(ctx, tenant, patientId, exameId, input)` | Valida antes da transação: título, data (não futura), linhas (`lerLinhasComErros`) e justificativa (5–500 *code points*, como o `char_length` do CHECK, sem NUL). Travas na ordem da conferência da IA e de `excluirExame`: paciente (`carregarPacienteParaEscrita`) → exame `FOR NO KEY UPDATE` pelos dois ids. Concorrência otimista: `lidoEm` (o `updated_at` lido, em `toISOString()`) comparado em TypeScript, porque o banco guarda microssegundos ("O exame mudou desde que você abriu. Recarregue a página."); sem mudança, "Nada foi alterado."; sem justificativa, "Informe a justificativa da alteração (de 5 a 500 caracteres).", salvo quando a edição só acrescenta linhas. **Origem da IA:** o formulário manda só `origem` (o índice da linha gravada); sob a trava, o módulo copia `iaTarefaId` de `e.valores[origem]` e mantém nome, valor e unidade da original (só faixa e referência mudam; a tela diz "Marcador, valor e unidade vieram do laudo e não mudam. Para corrigir, remova a linha e lance outra." e mantém "IA · conferido em {data}"). Na mesma transação: `INSERT` em `exam_versoes` com o estado de antes (`versao` = maior + 1; autor e hora pelo gatilho) e `UPDATE` de `exams` com `updated_at` estritamente depois do lido (`:162`). O laudo não muda (EP-D44) | `:88` |
| `versoesDoExame(ctx, patientId, exameId)` | O exame e as versões pelos dois ids, da mais nova para a mais antiga; `auditRead` (`exames_versoes`, `entidade_id` = id do exame) sempre que o exame é achado (o título e a data saem mesmo sem versão; code review do PR 2); o nome do autor por `nomesDosAtores` (`src/modules/plataforma/audit.ts:228`), **fora** da transação, como o Histórico de acessos ("Usuário removido" sem conta) | `:176` |

A Server Action `editarExameAction` (`src/app/painel/pacientes/[id]/exames/actions.ts`) volta à aba com
`?editado={id}#exame-salvo`: "Exame salvo." aparece no próprio exame e recebe o foco. "Versões anteriores" mostra "Versão
{n} — {data}, por {nome}", "Justificativa: {texto}" ou "Só acrescentou linhas (sem justificativa).", e "Este exame ainda
não foi editado." sem versão. Com `mostrar_no_app_em` preenchido, a edição avisa "Este exame está no app do paciente. O que
você salvar aparece lá na hora." e o "Excluir" do detalhe, "Este exame está no app do paciente. Ao excluir, ele some de
lá." (a marca só passa a ser gravada no PR 3). No Histórico, cada edição deixa "Alterou · Exames" e "Criou · Versões do
exame".

#### Detalhe, classificação e "Ver referência" (US-372, RN-379 a RN-382, EP-D11 a EP-D17)

- `abrirExame(ctx, patientId, exameId)` (`detalhe.ts:53`): numa transação, o exame pelos dois ids, o sexo, o nascimento e
  a conta do paciente (de `patients`, nunca a identidade de gênero de `patient_cadastro`, EP-D13), a nota em vigor (a de
  maior versão), o catálogo (uma leitura) e um `auditRead` (`exames`). A classificação é calculada depois, em memória.
- `classificarLinha(linha, indice, paciente, data)` (`classificacao.ts:109`), um casamento por linha com o índice montado
  uma vez (`indiceDoCatalogo`, `:37`): a neutra (`classificarNeutra`, `:24`: abaixo de `refMin`, acima de `refMax`, senão
  "Dentro da referência" com ao menos um limite; limites do laudo inclusivos; sem limite, nada), a categoria do consultório
  (só com casamento único pelo nome ou outro nome normalizado, `casarComCatalogo`, `:54`; a mesma unidade por
  `normUnidade`; sexo e nascimento no cadastro; idade ≥ 1 na data do exame; faixa que contém o valor) e o exame do
  catálogo que casou. Nada é gravado (EP-D11): mudar a faixa do consultório muda a categoria mostrada nos exames antigos,
  com a data da faixa (`exames-detalhe.test.ts:126`).
- Tabela (`TabelaClassificada`, `src/app/painel/pacientes/[id]/exames/tabela-classificada.tsx:59`), na lista e no
  detalhe: "Marcador · Valor · Referência do laudo · Classificação · Ver referência"; a categoria ao lado da neutra, com
  "(faixa do consultório)"; antes da tabela e ligados por `aria-describedby`, "Classificação automática pela faixa de
  referência informada. Não é diagnóstico." e, com categoria, "As faixas do consultório não consideram gestação." (na
  lista, uma vez para todos os exames); `caption`, `th scope` e a região rolável focável com o contorno para dentro
  (`src/app/painel/cores.test.ts`).
- "Ver referência" (`ver-referencia.tsx`, RN-382; nome acessível "Referência de {marcador}"): "Referência do laudo: …",
  "Faixa do laudo: …" e, com casamento, as "Faixas do consultório" (`textoDaFaixaDoConsultorio`, `classificacao.ts:190`:
  "{público}, {idade}: {limites} — {categoria}" e "Fonte: {fonte} · atualizada em {dd/mm/aaaa}"); "Sem referência." sem
  nada. Na lista, no detalhe e nas linhas do lançamento e da edição — não no comparativo (divergência #21).
- Detalhe (`[exameId]/page.tsx`): "Voltar aos exames", "Editar", "Versões anteriores", "Baixar laudo" (URL assinada) e
  "Excluir" (`DialogoConfirmar`; `excluirExameDoDetalheAction` volta à aba); exame sem linhas, "Nenhum valor lançado neste
  exame."; paciente bloqueado, só leitura.
- RNF-371: com 500 exames no catálogo e 50 exames × 50 linhas, a aba lê o catálogo uma vez e `abrirExame` responde em
  menos de 800 ms no Testcontainers (`src/modules/exames/exames-detalhe.test.ts:172`, contando as consultas a
  `exames_catalogo` num `db` instrumentado).

#### Nota de interpretação (US-373, RN-383, EP-D18, EP-D19, EP-D61)

| Função | O que faz | Onde |
|---|---|---|
| `salvarNota(ctx, patientId, exameId, texto)` | Texto sem NUL, de 1 a 2000 *code points* ("Escreva a nota antes de salvar.", "A nota tem no máximo 2000 caracteres."). Travas: paciente (`carregarPacienteParaEscrita`, recusa bloqueado e anonimizado) → exame `FOR NO KEY UPDATE` pelos dois ids (sem linha, "Exame não encontrado.", em vez do 23503 cru com um `excluirExame` concorrente) → `INSERT` com `versao` = maior + 1. Nunca `UPDATE` | `interpretacao.ts:76` |
| `apagarNota(ctx, patientId, exameId)` | As mesmas travas; com nota em vigor, uma versão nova com `texto` nulo **e** `recordAudit({ acao: 'excluir', entidade: 'exames_nota', entidadeId: exameId })` na mesma transação; sem nota em vigor, nada é gravado | `:94` |
| `notasAnteriores(ctx, patientId, exameId)` | As versões antes da em vigor, da mais nova para a mais antiga (`texto` nulo = um "Apagar nota", "A nota foi apagada nesta versão."), com o autor por `nomesDosAtores`; `auditRead` (`exames_nota`) só quando há | `:117` |

Tela (seção "Nota de interpretação" do detalhe, `nota-form.tsx`): a linha fixa "Escreva fatores a investigar e
encaminhamentos; não afirme doença.", a ajuda "Não aparece no app; entra na cópia dos dados que o paciente pedir.",
"Inserir modelo" (os modelos de nota dos exames com neutra "Abaixo"/"Acima" que casam com o catálogo, rótulo "{exame} —
abaixo|acima", RN-375; sem nenhum, "Nenhum modelo para os exames fora da referência."), "Salvar nota" e "Apagar nota". O
retorno "Nota salva."/"Nota apagada." é anunciado e leva o foco ao título (`RetornoDaTela`). A nota nunca vai ao app, ao
PDF, à IA nem ao comparativo; sai só no `dados.json` ([§4.2.9](#429-exportação-zip-us-018-us-046)). No Histórico,
"Apagar nota" deixa "Criou" **e** "Excluiu" (divergência #23).

#### Comparativo (US-374, RN-384, EP-D20)

- `comparativo(ctx, patientId, ids)` (`comparativo.ts:32`): só ids válidos e únicos; mais de 30 na URL nem vão ao banco
  (`IDS_MAX_NA_URL`, `:30`); a consulta filtra por `patient_id`, então id de outro paciente é ignorado e não conta para o
  mínimo; fora de 2 a 6 → `{ erro: 'quantidade' }`, sem `ler`. Ordem por data, criação e id (a mais antiga à esquerda);
  linhas por `agruparMarcadores` (`pacientes/exames.ts:227`, chave `chaveDoMarcador`, `:217`: nome normalizado + unidade,
  então mg/dL e mmol/L ficam em linhas separadas e `unidadesSeparadas` liga a nota); célula = valor, unidade e neutra da
  linha daquele exame; **sem** categoria e **sem** nota. Um `auditRead` (`exames`) por exame mostrado, na mesma transação.
- Aba Exames, a partir de 2 exames: a caixa "Comparar" (nome acessível "Comparar {título} de {data}") em cada exame e o botão
  "Comparar {n} exames" com o apoio "Escolha de 2 a 6 exames para comparar." (`comparar-exames.tsx`; fora de 2 a 6 o botão
  fica com `aria-disabled`, no Tab, e o envio é barrado). A página (`comparativo/page.tsx`, `TabelaComparativa` em
  `tabela-classificada.tsx:114`): caption "Resultados por data", "Marcador", "—" sem o marcador, "Marcadores com unidades
  diferentes aparecem em linhas separadas." e "Voltar aos exames"; fora dos limites, só a frase de apoio. `idsDaBusca`
  (`comparativo.ts:89`) aceita `?ids=a&ids=b` e `?ids=a,b`.

**Testes:** `src/modules/exames/{catalogo,modelos-solicitacao,exames-edicao,exames-detalhe,interpretacao,comparativo,guardas,log}.test.ts`,
`src/modules/pacientes/exames.test.ts` e `exames-leitores.test.ts`, `src/app/painel/exames/{catalogo,modelos}/actions.test.ts`,
`src/app/painel/pacientes/[id]/exames/{linhas-do-exame,tabela-classificada}.test.ts` e os E2E `e2e/exames.spec.ts` e
`e2e/acessibilidade-exames.spec.ts` ([§7.5](07-testes-qualidade-e-processo.md#75-e2e-com-playwright)).

### 4.2.13 Mensagens na ficha e no titular (Plano 25, PR 2)

A conversa por mensagens ([§5.14](05-agenda-portal-conteudo.md#514-mensagens-e-recados-plano-25-pr-2)) é prontuário
(CH-D2): entra na ficha como seção do Início, vai na exportação nos dois escopos, fica no pedido de exclusão e só sai na
anonimização.

**Seção "Mensagens" do Início** (`secaoMensagens`, `src/modules/ficha/secoes/mensagens.ts`; a nona de
`SECOES_DA_FICHA`, no fim da lista, `src/modules/ficha/secoes/index.ts:25`; US-451, RN-468): uma consulta (o titular, a
contagem e os 3 últimos, `LATERAL` pelo índice da conversa). O total são as mensagens do paciente **não lidas** pelo
consultório (depois do marcador `consultorio`), e o título mostra "Mensagens (2 não lidas)" / "Mensagens (1 não lida)"
pelo campo novo do contrato, `rotuloDoTotal?: (total) => string` (`src/modules/ficha/tipos.ts:67`; resolvido em
`inicio.ts:70`); sem ele, as outras seções seguem com "{Título} ({n})". Como o total já não é o número de registros, a
seção abre quando há itens (`temItens`, `src/app/painel/pacientes/[id]/inicio/secao.tsx:18`), também com 0 não lidas.
Cada item tem só o rótulo genérico ("Mensagem do paciente", "Mensagem enviada" ou "Recado"), a data no fuso e a situação
"Sinal de risco" — nunca o texto nem o nome do anexo, e **sem `auditRead`** (abrir a conversa é que lê). "Ver todos" e
cada item levam a `/painel/mensagens/{id}`; o Adicionar ganha "Enviar mensagem" no grupo Outros, só com o titular ativo e
não anonimizado (`podeAdicionar`). Sempre disponível.

**`caminhoNaFicha` com `{id}`** (`src/modules/ficha/adicionar.ts:22`, CH-D44): no `href` absoluto em `/painel/`, `{id}`
vira o id do paciente (`/painel/mensagens/{id}` → `/painel/mensagens/<paciente>`); o relativo continua dentro da ficha.
Teste em `src/modules/ficha/adicionar.test.ts`.

**Exportação** (`montarDados`, `src/modules/pacientes/exportacao-job.ts:586`, `:766-767`; RN-467, CH-D74): o `dados.json`
ganha, nos escopos `titular` e `equipe`, as chaves `conversa` e `mensagens`, montadas por `mensagensParaExportacao`
(`src/modules/mensagens/lgpd.ts`; leitura incluída explicitamente, sem `auditRead` — o registro é o "exportar" da própria
exportação). `conversa`: `liberadaEm`, `formaDoTcle` (o rótulo de `OPCOES_FORMA_TCLE`), `liberadaPor` e `pausadaPor` como
`{ nome, crn, profissao: 'Nutricionista' }` (o carimbo gravado na linha, Res. CFN 594/2017, art. 8º, II) e `pausadaEm`;
`null` sem conversa, e campos da liberação nulos na conversa que só recebeu recados. `mensagens`, em ordem: `criadaEm`,
`autor` (`paciente`/`nutricionista`), `autorNome`/`autorCrn` só nas da nutricionista, `texto`, `recado`,
`respostaADuvidaDe` (só na resposta a dúvida da IA Nutri) e `risco` pelo rótulo de `ROTULO_RISCO_EXPORTACAO` ("Sinal de
risco detectado automaticamente pelo app (emergência | sintoma agudo | alimentação)").
Desde o PR 3 (T8b), cada mensagem com anexo leva `anexo: { nome, tipo, arquivo }` (`nome` só o da nutricionista; o da
foto do paciente é nulo; `tipo` pelo rótulo da tela, "Imagem" ou "Arquivo PDF", e sem `situacao`, que não tem rótulo
para `pronto` nem `removido` — /code-review do PR 3, nit 3, como a RN-467) e os anexos **`pronto`** — nunca o original — vão ao ZIP em
`mensagens/<data no fuso>-<id da mensagem>.<ext>` (nome gerado, nunca o `anexo_nome`; o id completo, para dois anexos
do mesmo dia não colidirem), com o caminho marcado em `anexo.arquivo` por `lerAnexos` (o tipo `mensagem` de
`AnexoParaZip`, no mesmo teto dos laudos; nulo fora do ZIP). `mensagensParaExportacao` recebe o `fuso` do consultório
e devolve `anexos`; o tamanho é o do arquivo em disco, não o `anexo_bytes`. A dúvida respondida pela conversa aparece
na seção da IA Nutri com `situacaoDaDuvida` "Respondida em Mensagens" e a resposta, com `respostaADuvidaDe`, em
`mensagens` ([§5.14.14](05-agenda-portal-conteudo.md#51414-responder-na-conversa-plano-25-pr-3-us-447-rn-460-rn-461-ch-d13-ch-d82)).
Teste do ZIP em `src/modules/pacientes/exportacao.test.ts` ("Plano 25, T8b (RN-467)").

**Pedido de exclusão atendido** (CH-D25): a conversa **fica**, só para consulta ("Pedido de exclusão atendido: a
conversa fica só para consulta."); os avisos pendentes do chat saem como `ignorada` pelo caminho de sempre do motor
(titular inativo).

**Anonimização** (`anonimizarVencidos`, `src/modules/pacientes/lgpd.ts`; RN-466, CH-D41, CH-D59):

1. **Rede de limpeza** no início de cada tenant (`apagarConversasDosAnonimizados`, `lgpd.ts:515`, molde
   `apagarCadastrosDosAnonimizados`): apaga a conversa de quem já tem `anonimizado_em` — o que a imagem anterior ao PR 2
   deixaria numa volta atrás (spec §9.9). Erro só no log, com nome e SQLSTATE.
2. **Por titular vencido** (`apagarConversaDoTitular`, `lgpd.ts:551`; só contexto `worker`): (1) numa transação, o
   paciente `FOR UPDATE`, a conferência de que ele está na anonimização (bloqueado com `anonimizar_apos` antes de hoje no
   fuso do consultório, ou já anonimizado — o papel `worker` também roda no processo web, e `bloqueado` dura todo o prazo
   de guarda) e o anexo em `processando` levado a `falhou`; (2) em duas voltas, primeiro cada original e depois cada
   anexo convertido, cada um no seu `apagarArquivo` (com o `rm` antes do commit), soltando o ponteiro por
   `app_chat_soltar_anexo` no `naMesmaTransacao` depois de reler o caminho com a mensagem travada (mudou → desiste sem
   erro); (3) `app_chat_apagar_do_titular`: marcadores, mensagens (as cópias de recado inclusive; a linha de `recados`
   fica) e a conversa. Idempotente.
3. **Reconferência** na transação final, com o paciente travado (`anexosDeChatRestantes`, `lgpd.ts:598`): sobrou
   mensagem com anexo apontado ou em processamento → nada é anonimizado e o dia seguinte tenta de novo.

Testes em `src/modules/mensagens/lgpd.test.ts`, `src/modules/pacientes/lgpd.test.ts` e
`src/modules/pacientes/exportacao.test.ts`.

---

### 4.2.13 "Mostrar no app" (Plano 22, PR 3)

US-375, RN-385 a RN-387, EP-D22, EP-D45; o lado do portal está no [§5.5.15](05-agenda-portal-conteudo.md#5515-resultados-liberados-plano-22-pr-3-us-375-rn-385-a-rn-387-ep-d22-ep-d23).

| Função | O que faz | Onde |
|---|---|---|
| `mostrarNoApp(ctx, patientId, exameId)` | `exigirNutri` antes da transação; `carregarPacienteParaEscrita` (`FOR UPDATE`, recusa bloqueado e anonimizado) → exame `FOR NO KEY UPDATE` pelos dois ids (sem linha → "Exame não encontrado.") → `UPDATE` **só** de `mostrar_no_app_em = now()` (nunca `updated_at`: o resumo da IA não fica "desatualizado" e uma edição aberta com `lidoEm` não é recusada, R-383) → `recordAudit({ acao: 'alterar', entidade: 'exame_no_app_liberado', entidadeId: exameId, patientId })`. Já liberado: nada muda e nada é gravado (a data da primeira liberação fica). Devolve `pacienteUsaApp` (`patients.user_id` preenchido, o estado de `situacaoDoAcesso`) | `src/modules/exames/edicao.ts` (`mudarNoApp`) |
| `retirarDoApp(ctx, patientId, exameId)` | As mesmas travas; `mostrar_no_app_em = null` e `recordAudit` de `exame_no_app_retirado`. Não liberado: nada | idem |

- **Histórico de acessos (M5, aceito):** cada liberação ou retirada deixa **duas** linhas — "Alterou · Exames" (gatilho
  `audit_row_change` de `exams`) e "Liberou exame no app · Exames"/"Retirou exame do app · Exames" (`rotuloDaAcao`, com
  `ENTIDADE_ROTULO` "Exames" para as duas entidades novas, `src/modules/plataforma/audit.ts`). Sem filtro novo em
  `visivelNoHistorico`.
- **Actions** (`[exameId]/actions.ts`): `mostrarNoAppAction`/`retirarDoAppAction(patientId, exameId, _prev, f)` com
  `requireNutri`, devolvendo `{ ok?: true; pacienteUsaApp?: boolean; erro?: string }`; bloqueado → `MSG_BLOQUEADO`; exame que
  sumiu → "Não foi possível mudar o app do paciente. Tente de novo."; paciente de outro consultório → 404. Revalidam a
  ficha e não redirecionam.
- **Tela:** `NoAppDoExame` (`[exameId]/no-app.tsx`), logo abaixo do título do detalhe: "Mostrar no app do paciente"
  (botão, não `role=switch`) com a confirmação no `DialogoConfirmar`; liberado, o selo "No app" e "Retirar do app"
  (imediato). A região `<p role="status">` fica sempre montada, fora do bloco trocado ("O exame aparece no app do
  paciente.", mais "Este paciente ainda não usa o app. O exame aparece quando ele entrar." sem conta; "O exame saiu do app
  do paciente."); o erro em `role="alert"` ligado ao botão. O botão é o mesmo elemento nos dois estados (o foco fica nele).
  Paciente bloqueado: só o selo. Na lista da aba, o selo "No app" ao lado do título e, no exame liberado, "Excluir" pelo
  `DialogoConfirmar` com "Este exame está no app do paciente. Ao excluir, ele some de lá." (os outros exames continuam com
  a confirmação de antes, que os E2E da conferência usam).
- **"No app" da ficha** (RN-387, RN-279 v2): `secaoExames.noApp = noAppPor(exams, exams.id, …)` (`src/modules/ficha/secoes/exames.ts`),
  contado no contexto do paciente que `no-app.ts` abre — a política faz o filtro. A página `[id]/app` mostra na linha
  "Exames" "{n} exame(s) liberado(s)" (`MSG_NO_APP.examesLiberados`), com a mesma regra do menu do app (recebimento ligado,
  envio ou exame liberado). Paridade com `examesLiberadosDoPaciente` em `src/modules/ficha/no-app.test.ts`.
- **Exportação:** `mostradoNoAppEm` (ISO ou `null`) em `exames[]` do `dados.json`, nos dois escopos ([§4.2.9](#429-exportação-zip-us-018-us-046)).

**Testes:** `src/modules/exames/exames-no-app.test.ts`, `src/app/painel/pacientes/[id]/exames/[exameId]/actions.test.ts`,
`src/modules/plataforma/audit.test.ts`, `src/app/painel/pacientes/[id]/app/page.test.ts` e
`src/modules/pacientes/exportacao.test.ts`.

### 4.2.14 Questionário pré-consulta (Plano 27, PR 2)

O paciente responde, antes da consulta, um questionário que a nutricionista monta e envia (pela ficha, pela consulta ou
sozinho, pelo worker). As respostas ficam no prontuário como relato do paciente e podem virar uma anamnese revisada.
Spec `docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md` (US-520 a US-525,
US-530, US-531, RN-520 a RN-539, RN-551 a RN-559, decisões QP-Dn); tarefas P27-02 a P27-06b no branch
`plano-27-questionario`. **Sem migration**: o banco é o do PR 1 (tabela `questionario_envios`, gatilho
`questionario_envios_regras`, colunas novas de `anamnesis_templates`; [§2.5.14](02-banco-de-dados.md#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1)).
Runbook: `docs/operacao/questionario-metas.md`, seção 2.

#### Peças

| Arquivo | O que faz |
|---|---|
| `src/modules/questionarios/constantes.ts` | Textos da §6.2 (`MSG_QUESTIONARIO`, `MSG_ENVIO`, `MSG_RESPOSTA`), limites (`INTRODUCAO_MAX` 600, `DIAS_ENVIO_AUTO` 1–7, `DIAS_SEM_CONSULTA` 14, `LIMITE_BYTES_RESPOSTAS` 1.900.000), `impedimentoDoPaciente` (`:163`) e `ENVIO_VISIVEL` (`:177`). Sem import de servidor: o editor e o formulário (componentes cliente) importam |
| `questionario-padrao.ts` | O "Questionário pré-consulta" da §6.3: abertura e 12 perguntas, só a primeira obrigatória |
| `modelos.ts` | Modelos de questionário e envio automático (só a sessão `nutri`) |
| `envios.ts` | Envio, cancelamento, reenvio, lista e abertura no painel, bloco da consulta e os avisos (`avisarEnvio`) |
| `link-token.ts` | Token do link do e-mail, sem estado (puro, sem banco) |
| `link.ts` | Abertura e resposta pelo link, **sem login** (contexto `semConta`; o único arquivo do Plano 27 em `SEM_CONTA_PERMITIDOS`, `src/db/tenant.ts:48`) |
| `paciente.ts` | O que o paciente vê e responde (app e, por `link.ts`, o link) |
| `automatico-job.ts`* | Job `questionarios-automaticos`: cria os envios do automático e mantém os abertos |
| `src/modules/pacientes/anamnese.ts` | Filtro de finalidade nos modelos de anamnese e a cópia do questionário para uma anamnese (RN-531) |
| `src/modules/ficha/secoes/questionarios.ts` | Seção "Questionários" do Início da ficha e a contagem do "No app" |
| `src/components/questionario/` | `formulario-questionario.tsx` (o mesmo formulário no app e no link), `aviso-do-questionario.tsx` (aviso, "Quem cuida…" e o termo num `details`), `texto-da-resposta.tsx` (respostas em leitura, também no painel) |
| `src/app/api/questionario/[token]/route.ts`, `src/app/api/p/questionarios/[envioId]/route.ts` | POST da resposta (link e app), com o ajudante comum `src/app/api/questionario/resposta.ts` |

\* Só roda no worker.

Todas as funções da equipe conferem `ctx.role === 'nutri'` **antes** de abrir a transação
(`Error('questionarios: só a sessão nutri')`; na cópia, `'anamnese: só a sessão nutri'`); as do paciente, `role
'paciente'` com o `patientId` da sessão (`doPaciente`, `paciente.ts:23`). Nenhum texto que sai do app (e-mail, push,
`<title>`, URL, log, `audit_log`) leva o nome do modelo, as perguntas ou as respostas (CS-521, RN-551; caso por caso em
`src/modules/questionarios/logs.test.ts`).

#### Modelos e envio automático (US-520, US-522, RN-520 a RN-522, RN-532)

Os modelos de questionário moram em `anamnesis_templates`, com `finalidade = 'questionario'` (o resto da tabela, e a
anamnese, ficam `'anamnese'`). **Separação pelo filtro (RN-520):** `modelos.ts` só lê e grava com `DO_QUESTIONARIO`
(`:25`); `anamnese.ts` só com `DA_ANAMNESE` (`anamnese.ts:31`), em `listarModelos`, `listarModelosUsaveis`,
`buscarModelo`, `buscarModeloUsavel`, `aprovarModeloAnamnese`, `salvarModelo` e `arquivarModelo` e em `preencherAnamnese`
(modelo de questionário → "Modelo de anamnese não encontrado."). A guarda de fonte em `src/modules/questionarios/modelos.test.ts`
exige o filtro em todo `.from`/`.update`/`.insert` da tabela fora de `ia/modelos-job.ts` e do schema, recusa SQL cru sobre
ela e fixa os arquivos que a usam em `anamnese.ts` e `modelos.ts` (um terceiro quebra o teste). O job dos modelos
sugeridos pela IA (Plano 14B-1) continua gravando só anamnese (`finalidade` pelo default; `validarModelo(…, 'anamnese')`).

`validarModelo(input, finalidade)` (`anamnese-tipos.ts:52`) ganhou a finalidade obrigatória: escolhe a mensagem do nome
("Informe o nome do questionário") e decide o **texto de abertura** (RN-521) — só no questionário, de 1 a 600 caracteres
depois de normalizar CRLF e cortar as pontas (vazio = sem abertura; acima → "Use no máximo 600 caracteres"); na anamnese,
"O texto de abertura é só do questionário." (só um corpo adulterado chega lá). A abertura vai em `schema.introducao` e no
snapshot do envio.

| Função (`modelos.ts`) | O que faz |
|---|---|
| `garantirQuestionarioPadrao(tx, tenantId)` (`:38`) | Cria o padrão (§6.3) só se o consultório **nunca** teve modelo de questionário, ativo ou arquivado (arquivar não o recria); corrida decidida pelo índice de um padrão por tenant e finalidade (`onConflictDoNothing`). Chamada por `listarQuestionarios`, por `salvarQuestionario` ao criar (quem chega a `/novo` por link direto também ganha o padrão; decisão da T2) e por `opcoesDeEnvio` (o primeiro envio não depende de abrir Configurações) |
| `listarQuestionarios`, `buscarQuestionario` (`:69`, `:87`) | Ativos, o padrão primeiro; arquivado, de anamnese ou de outro consultório → null (404) |
| `salvarQuestionario(ctx, id, input)` (`:99`) | Cria ou altera; os envios feitos não mudam (snapshot) |
| `arquivarQuestionario(ctx, id)` (`:138`) | Arquiva e, se era o automático, desliga no **mesmo** `UPDATE` (`envio_auto` e `envio_auto_dias` nulos): o CHECK `anamnesis_templates_envio_auto_coerente` nunca vê o arquivado ligado |
| `configurarEnvioAutomatico(ctx, entrada)` (`:202`) | Valida antes de gravar (modelo, `primeira`/`todas`, 1 a 7 dias; nenhum CHECK chega ao Postgres); `pg_advisory_xact_lock(hashtext('questionario-envio-auto'), hashtext(tenant))`, o modelo escolhido `FOR UPDATE` e conferido ativo, desliga os outros e só então liga o escolhido — sem a trava, duas configurações ao mesmo tempo davam 23505 no índice único parcial de um automático por consultório |
| `envioAutomaticoAtual`, `modeloAutomaticoNaTransacao` (`:154`, `:172`) | A configuração ligada, para o cartão e (com as perguntas, sem trava) para o job |

Telas: `/painel/questionarios` (lista com o selo "Padrão" e "{n} perguntas", "Novo questionário", "Arquivar" com a
confirmação da RN-532 no automático e o cartão "Envio automático", que nasce desligado; o formulário do cartão é
controlado e remonta pela `key` com o que está gravado, para não mostrar "Ligado" depois de um "Arquivar"),
`/painel/questionarios/novo` e `/painel/questionarios/[modeloId]` (o editor de anamnese com a prop `finalidade`, com
"Texto de abertura"). Entram em Configurações (cartão "Questionários pré-consulta", fim de `CARTOES`) e marcam o item
Configurações do menu (`DO_HUB`, `src/app/painel/navegacao.ts`). Guia `questionarios` v1, antes de `prontuario`
([§5.8.1](05-agenda-portal-conteudo.md#581-conteúdo)).

#### Envio pela nutricionista (US-521, RN-523 a RN-526, RN-539)

`enviarQuestionario(ctx, patientId, { modeloId, appointmentId? })` (`envios.ts:183`), numa transação:

1. Trava o paciente (`carregarPacienteParaEscrita`, `FOR UPDATE`) e confere `impedimentoDoPaciente` (`constantes.ts:163`,
   a mesma regra da ficha, do bloco da consulta e do `podeAdicionar`): bloqueado ou anonimizado → "Paciente bloqueado: só
   consulta."; não ativo → "Paciente arquivado: …"; sem e-mail → "Cadastre o e-mail do paciente para enviar questionários.".
2. O modelo ativo de questionário (`questionarioAtivoNaTransacao`); a consulta, se pedida, por `consultaQueServe`
   (`:77`): deste paciente, `agendada`/`confirmada` (lista fechada: a `solicitada` do Plano 23 fica fora), futura, `FOR
   KEY SHARE`, sem envio `enviado` ou `respondido` ("Esta consulta já tem questionário.").
3. INSERT com o snapshot (`snapshotDoModelo`, `:131`: nome, abertura e perguntas), `origem 'nutri'`, `enviado_por` = a
   usuária e `expira_em` = início da consulta ou agora + 14 dias (RN-524); `enviado_em` vem do relógio do banco (gatilho).
   O 23505 do índice `questionario_envios_um_por_consulta` (corrida com o automático) vira "Esta consulta já tem
   questionário.".
4. `avisarEnvio` (`:109`) na **mesma transação**: o e-mail `questionario_link` pela fila `email` (payload cifrado com
   `para`, primeiro nome, consultório, data e hora da consulta ou nulo, validade e o link; nunca o nome do modelo nem as
   perguntas) e, só com conta no app, uma linha `notifications` de push `questionario_novo` (sem consulta) e
   `dispararEnvio`. O push segue as regras do motor (inscrição, horário silencioso) e abre `/p/inicio`; o texto é fixo
   ("Sua nutricionista enviou um questionário para você responder.", `AVISOS_DO_PORTAL`, `src/modules/notificacoes/mensagens.ts`).
   O link é assinado com o e-mail **atual** (abaixo).

`cancelarEnvio` (`:205`) trava o paciente e depois o envio (`FOR UPDATE`): só `enviado` ("Este envio já foi respondido."
para o respondido, RN-559; "Este questionário não está mais aberto." para os outros), com `cancelado_motivo 'nutri'` e a
autora. `reenviar` (`:229`) só de `cancelado`/`expirado`: envio **novo** pelo mesmo caminho, com o mesmo modelo e a mesma
consulta se ela ainda serve (senão, sem consulta); nunca reabre o antigo.

Telas: a aba Anamnese ganha a navegação "Anamneses · Questionários" (`nav-anamnese.tsx`, `nav aria-label="Seções da
anamnese"`, `aria-current`; "Recordatórios" entra com o PR 4, para o PR 2 não ir à produção com um link 404);
`/painel/pacientes/[id]/anamnese/questionarios` (formulário "Enviar questionário" com `#enviar`, a lista em tabela e
cartões) e `…/questionarios/[envioId]` (respostas em `dl`, aviso de imutabilidade, "Cancelar envio", "Reenviar", "Copiar
para uma anamnese" e a dica do e-mail corrigido). Os resultados voltam pela URL só como códigos curtos (`?ok=`, `?erro=`;
na consulta, `?questionario=`), mapeados em `avisos.ts`: nenhum texto nem nome de modelo na URL. Os links para a tela do
envio e o "Ver respostas" do bloco têm `prefetch={false}` (o destino grava `auditRead`).

**Bloco da consulta (RN-539).** `questionarioDaConsulta(ctx, appointmentId)` (`:420`) alimenta o bloco "Questionário
pré-consulta" da página da consulta (`src/app/painel/agenda/consultas/[id]/questionario-da-consulta.tsx`): só situação e
datas, **sem** `auditRead`; o envio aberto ou respondido antes dos outros; na consulta nova de uma remarcação, o
respondido da antiga ("Respondido para a consulta de {data}", RN-535). `podeEnviar` e `podeReenviar` exigem a consulta
`agendada`/`confirmada` e futura (`consultaAberta`); na passada ou cancelada, sem "Reenviar" e com o link "Enviar
questionário" para a ficha (correção da revisão da T3). Titular bloqueado ou anonimizado: só leitura, sem "Cancelar envio".

#### O envio aberto: `ENVIO_VISIVEL` (RN-524, QP-D53)

Uma expressão só (`constantes.ts:177`), usada no card de Hoje, na Jornada, em "Meus questionários", no "No app" da ficha,
na abertura e na resposta (app e link) e na regra do automático: `situacao = 'enviado'`, `expira_em` no futuro e, com
consulta, a consulta não `cancelada` e ainda não começada. Fecha a janela de até 30 min entre o cancelamento ou a troca de
horário da consulta e a rodada do worker. Escrita sobre o nome da tabela, sem importar o schema (o arquivo vai ao
cliente); o `exists` em `appointments` roda com a RLS de quem lê.

#### O link do e-mail (RN-527, RN-528, QP-D6)

**Token sem estado** (`link-token.ts`, molde de `ia/autorizacao-token.ts`): corpo de 53 bytes (versão 1, tenant,
paciente, envio, emissão em segundos) + MAC de 16 bytes (HMAC-SHA256 truncado) = 69 bytes, 92 caracteres base64url sem
preenchimento. A chave é derivada por HKDF de `ENCRYPTION_KEY` com o rótulo `nutridebby:link-questionario:v1`; o MAC cobre
o corpo e o SHA-256 do **e-mail atual** normalizado (`normalizarEmailDoLink`): corrigido o e-mail, o link morre (a dica da
tela do envio manda cancelar e reenviar). `lerLink` (`:49`) só aceita a forma canônica (o mesmo texto ao recodificar) e a
versão 1, e devolve ids **ainda não autenticados**; `macDoLinkConfere` (`:63`) compara em tempo constante
(`timingSafeEqual`); e-mail vazio nunca confere. Sem código de 6 dígitos (QP-D6). O uso único é a situação do envio.

**Página e rota sem login** (`link.ts`): `abrirPeloLink` (`:38`) e `responderPeloLink` (`:62`), no contexto de paciente
sem conta (`semConta: true`, ator nulo, IP da requisição):

1. Limite de 30 aberturas ou respostas por IP em 10 minutos (`LIMITE_LINK`, `consumirLimite` com a chave `questionario`
   de `src/modules/agenda/limite-ip.ts`, HMAC do IP, /64 no IPv6), contado **antes** de abrir o token; estourado →
   "Muitas tentativas. Tente de novo em alguns minutos." (429 na rota).
2. `lerLink`; forma errada → "Este link não é mais válido. Peça um novo à sua nutricionista.".
3. `envioDoTitularNaTransacao` (`paciente.ts:117`): trava o titular `FOR KEY SHARE` e confere o MAC com o e-mail lido ali,
   **antes** de qualquer outra leitura (anonimizado com o e-mail limpo → "link inválido"); depois o envio (respondido →
   "Este questionário já foi respondido."), o consultório `ativa`, o titular `ativo` e não anonimizado e `ENVIO_VISIVEL`
   (senão "Este questionário não está mais aberto."). Nunca 500 nem 42501.
4. A abertura grava `auditRead` (entidade `questionario`, id do envio, ator nulo e IP). A página recebe só o nome e o fuso
   do consultório, a data da consulta, a abertura e as perguntas — nunca o nome do paciente, o nome do modelo nem
   resposta (teste das chaves em `link.test.ts`).

A página `/questionario/[token]` fica fora do `/p` (como `/documento/[token]` e `/autorizacao-ia/[token]`): `<title>`
fixo "Questionário pré-consulta", `robots` sem índice, `referrer: 'no-referrer'`, sempre no claro (`<main>` sem
`data-tema`), h1 "Questionário de {consultório}" e, com consulta, "Para a sua consulta de {data} às {hora}". O
`next.config.ts` (`:31-32`) manda `Referrer-Policy: no-referrer` e `Cache-Control: no-store` em `/questionario/*` e
`/api/questionario/*` ([§6.3.1](06-worker-seguranca-operacao.md#631-cabeçalhos-globais)); o service worker trata as duas
como só rede (`src/app/sw-regras.test.ts`).

**Rotas da resposta.** `POST /api/questionario/[token]` (link) e `POST /api/p/questionarios/[envioId]` (app, depois de
`requireApiPaciente`; o envio de outro paciente → 404), as duas com `mesmaOrigem` primeiro. O ajudante comum
(`src/app/api/questionario/resposta.ts`) lê o corpo JSON `{ respostas }` com teto de `LIMITE_BYTES_RESPOSTAS` + 256 KiB
(413) e prazo de 30 s (408), e traduz o resultado: 200 · 400 `{ erros }` · 409 fechado ou respondido · 410 link inválido
· 429 limite; tudo com `Cache-Control: no-store`.

#### A resposta (RN-529, RN-559, QP-D33, QP-D54, QP-D58)

`responderQuestionario(ctx, envioId, bruto)` (`paciente.ts:230`), o mesmo para o app e o link (o canal sai do contexto:
com `actorUserId`, `app`; sem, `link`):

1. Limpa U+0000 e metades soltas de par substituto das strings: o Postgres recusaria o `jsonb` (22P05/22P02) com um trecho
   da resposta no `CONTEXT` do log (regra 3).
2. Trava o titular `FOR KEY SHARE` **antes** de tocar no envio (sem isso, resposta × bloqueio dava 40P01, QP-D33) e relê
   tudo por `envioDoTitularNaTransacao` (no link, com o MAC).
3. `validarRespostas` pelo snapshot (obrigatória vazia → "Responda: …") e o tamanho: acima de 1.900.000 bytes de
   `JSON.stringify` → "Respostas grandes demais para enviar. …". O CHECK do banco mede 2.000.000 de `respostas::text`, que
   põe um espaço depois de cada `:` e `,`; a margem impede o 23514, que levaria a linha ao log (QP-D58; comentário dos dois
   lados).
4. Num SAVEPOINT, `UPDATE … SET situacao = 'respondido', respostas, respondido_via WHERE situacao = 'enviado'`; o gatilho
   grava `respondido_em`. 0 linhas, ou o 42501 do gatilho (o prazo passou entre a leitura e o UPDATE, pelo relógio do
   banco), viram "fechado". Duas respostas ao mesmo tempo, ou resposta × cancelamento: quem trava primeiro ganha.
5. `recordAudit` `criar` de `questionario_resposta` ("Respondeu questionário") na mesma transação; no link, ator nulo e IP.

O formulário (`formulario-questionario.tsx`) é controlado (o digitado fica em erro de campo, falha de rede, sessão
vencida ou servidor fora), envia por `fetch` com o botão desabilitado até a hidratação, põe o foco no resumo de erros e
pede confirmação própria ("Sair sem enviar? …") nos links internos com resposta digitada, além do `beforeunload`; sem
rascunho no aparelho (QP-D42). `estadoFinalDaResposta` (`:34`) fecha o formulário de vez no 409, no 410 e no 404 do app
(o texto vem do estado, nunca do corpo da rota); o resto continua tentável.

#### Envio automático pelo worker (RN-533 a RN-535, QP-D52, RN-559)

`processarQuestionariosAutomaticos(db, agora, { appUrl })` (`automatico-job.ts:86`), fila `questionarios-automaticos` a
cada 30 min ([§6.2.3](06-worker-seguranca-operacao.md#623-filas)). Para cada tenant de `listarTenantsParaVarredura`
(também os suspensos), no contexto `worker`, **duas transações, nesta ordem**; um tenant com erro não para os outros, um
envio com erro não para o resto do tenant.

1. **Criar** (`criar`, `:114`), só com o consultório `ativa` (lido sem trava) e um modelo automático. Candidatas: consultas
   `agendada`/`confirmada` com `agora < inicio ≤ agora + dias`, de paciente `ativo`, não anonimizado e com e-mail, **sem**
   envio da consulta em qualquer situação (um cancelado pela nutricionista não volta sozinho) e pela regra do modo:
   `primeira` → sem atendimento em `consultations`, sem respondido deste modelo e sem envio dele aberto (`ENVIO_VISIVEL`;
   ajuste de 24/11/2026: com duas consultas na janela, o segundo não sai enquanto o primeiro está aberto); `todas` → sem
   respondido deste modelo nos 7 dias anteriores nem aberto. Fica de fora o paciente com envio aberto de consulta cancelada
   que a manutenção desta rodada vai levar para a consulta remarcada (RN-535 (1), QP-D10: sem isso, um segundo e-mail
   mataria o link do primeiro). Um envio por paciente (a consulta mais próxima, `DISTINCT ON`), lote de 200 por tenant
   (`LOTE_POR_TENANT`). Cada um no seu SAVEPOINT: `INSERT … ON CONFLICT DO NOTHING` no índice por consulta (duas rodadas
   não duplicam), `expira_em` lido do banco (o gatilho compara `expira_em = inicio` exato), `origem 'automatico'` e
   `enviado_por` nulo; só com a linha devolvida, relê titular e consulta e chama `avisarEnvio`. Recusa do gatilho (titular
   bloqueado no meio da rodada: 42501) → ROLLBACK TO SAVEPOINT e `logger.warn` só com tenant, etapa, id e SQLSTATE.
2. **Manter** (`manter`, `:265`), depois do COMMIT da primeira, em todo tenant: (d) remarcação — o envio `enviado` de
   consulta `cancelada` vai para a consulta nova (`remarcada_de`), se ela serve; se a nova já tem envio, ou o UPDATE dá
   23505 por um envio manual no meio da rodada, o antigo é cancelado (`consulta_cancelada`); (e) consulta movida — o
   `expira_em` acompanha o início novo, se futuro; (b) expirar — `expira_em` passou ou a consulta começou; (c) cancelar —
   consulta cancelada sem remarcação que sirva. O respondido fica com a consulta antiga.

**Travas (RN-559, correções das revisões da T5 e da T6).** O job **nunca** trava `tenants` (o bloqueio trava paciente e
depois tenant, e uma trava do job fecharia o ciclo) e nunca espera trava de linha alheia na manutenção: cada mudança, no
seu SAVEPOINT, pega antes o envio (`FOR UPDATE SKIP LOCKED`) e depois a consulta que o UPDATE vai ler (`FOR KEY SHARE SKIP
LOCKED`; o gatilho e a FK pedem a mesma trava e a encontram) — `pegarEnvio` (`:226`); sem uma das duas, o SAVEPOINT
volta, solta o envio e a mudança fica para a próxima rodada (ou o bloqueio a faz). Motivo: a exclusão atendida trava
paciente → consultas futuras (`cancelarFuturasPelaExclusao`, `FOR UPDATE`) → tenant → envios (UPDATE único), e pode estar
com uma consulta e esperar um envio que a rodada segura. A guarda de fonte de `automatico-job.test.ts` aceita exatamente
essas duas travas, nenhuma em `tenants` e sem junção. O log da rodada leva só as contagens (`criados`, `remarcados`,
`realinhados`, `expirados`, `cancelados`, `falhas`).

#### Copiar para uma anamnese (US-525, RN-531)

"Copiar para uma anamnese" aparece na tela do envio só com o envio `respondido`, sem cópia e o titular não bloqueado nem
anonimizado, e abre `anamnese/nova?questionario={envioId}`:

- `copiarDoQuestionario(ctx, patientId, envioId)` (`anamnese.ts:331`) devolve o nome do snapshot, as perguntas e as
  respostas como valores do formulário (`respostaParaCampo`), com **um** `auditRead` (entidade `questionario`, id do
  envio); já copiado → `{ estado: 'copiado', anamneseId, anamneseData }`, sem respostas e sem trilha (a tela mostra o link
  "Copiado para a anamnese de {data}"); não respondido, de outro paciente ou inexistente → 404. A tela mostra o h2 com o
  nome + " (questionário)" e a faixa "Veio do questionário de {data}. Confira e complete antes de salvar.".
- `preencherAnamneseDoQuestionario` (`:377`) trava o paciente (`FOR UPDATE`) e só então relê o envio `FOR UPDATE`
  (respondido; já copiado → "Copiado para a anamnese de {data}"), valida as respostas do formulário pelo snapshot, grava a
  anamnese com `template_id` nulo, o snapshot do envio (nome com " (questionário)", a abertura se houver) e as respostas
  revisadas, e, **na mesma transação**, `questionario_envios.anamnese_id` por um `UPDATE … WHERE id` **sem** o filtro
  `anamnese_id IS NULL`: se algo passasse pela releitura, o gatilho recusaria a segunda cópia com 42501 e desfaria a
  anamnese; com o filtro, ficaria uma anamnese sem vínculo e sem a nota SIC. As respostas do envio ficam como o paciente
  mandou (só a anamnese é editável).
- **Nota SIC.** `listarAnamneses` e `buscarAnamnese` (`:222`, `:258`) devolvem `origemQuestionario: { respondidoEm }`
  pelo vínculo do envio (LEFT JOIN em `questionario_envios.anamnese_id`, nunca por coluna da anamnese): a leitura mostra
  "Contém respostas do questionário respondido pelo paciente em {data} (SIC — segundo informações coletadas)." mesmo
  depois de editar (Res. CFN 594/2017, art. 3º, III; QP-D43). A nota cobre a anamnese inteira, também o que a
  nutricionista completou.

#### Seção do Início e "No app" (RN-555, RN-556)

`secaoQuestionarios` (`src/modules/ficha/secoes/questionarios.ts`), no fim de `SECOES_DA_FICHA`: rótulo genérico
"Questionário" (nunca o nome do modelo: "Questionário gestante" diria uma condição), o dia do envio e a situação, sem
`auditRead`; o item abre a tela do envio. `podeAdicionar` segue `impedimentoDoPaciente`; o Adicionar leva a
`anamnese/questionarios#enviar` (grupo Avaliações). O `noApp` conta os envios com `ENVIO_VISIVEL`, a mesma lista do card
de Hoje (paridade em `src/modules/ficha/no-app.test.ts`, com aberto, avulso, cancelado, respondido e o de consulta
cancelada antes da rodada).

#### Auditoria (RN-530, QP-D36)

As escritas viram `audit_log` pelo gatilho de `questionario_envios` (entidade `questionario`; o `criar` aparece como
"Enviou questionário", com ator nulo no automático); a anamnese copiada pelo gatilho de `anamneses`. As leituras:

| Leitura | Função | `auditRead` |
|---|---|---|
| Lista da aba Anamnese › Questionários | `listarEnvios` (`envios.ts:258`) | **Um**, de lista (`entidadeId` nulo), só quando há envios |
| Tela do envio (respostas) | `abrirEnvio` (`:304`) | Um, com o id do envio |
| Cópia para a anamnese | `copiarDoQuestionario` | Um, com o id do envio (só no estado `aberto`) |
| Abertura do formulário no app; "Suas respostas" | `abrirParaResponder`, `suasRespostas` (`paciente.ts:157`, `:176`) | Um, com o id do envio |
| Abertura pelo link | `abrirPeloLink` | Um, com o id do envio, ator nulo e IP |
| Seletor do envio, bloco da consulta, seção do Início, "No app", card de Hoje, botão da Jornada, "Meus questionários", leitura das perguntas na cópia | `opcoesDeEnvio`, `questionarioDaConsulta`, `secaoQuestionarios`, `faixaDeHoje`, `contarQuestionariosDoPaciente`, `meusQuestionarios`, `perguntasDoQuestionario` | Nenhum: só situação, datas, ids ou perguntas |

A resposta grava `recordAudit` `criar` de `questionario_resposta` ("Respondeu questionário"), nos dois canais.

#### LGPD (RN-536, RN-553)

- **Pedido de exclusão atendido:** um `UPDATE` próprio em `atenderPedidoExclusao` (`lgpd.ts:207`) leva os envios
  `enviado` a `cancelado`, motivo `paciente_bloqueado`, com a nutricionista como autora — **depois** do UPDATE que leva o
  titular a `bloqueado` (o gatilho só aceita esse motivo com o titular já bloqueado) e de `cancelarTarefas`, que trava o
  tenant ([§4.2.8](#428-lgpd-arquivar-pedido-de-exclusão-e-anonimização-us-018-rnf-08)). Os respondidos ficam (prontuário).
- **Anonimização:** nada muda nos envios, como em `anamneses` (registro clínico; teste em `lgpd.test.ts`).
- **Exportação:** `questionarios` no fim do `dados.json`, nos dois escopos, todas as situações
  (`questionariosParaExportacao`, `exportacao-job.ts:435`): modelo do snapshot, origem, situação, início da consulta,
  datas (ISO, e `diaDaResposta` no fuso para o PDF), canal, cancelamento (data e motivo, como código) e cada pergunta com a
  resposta em texto (`null` sem resposta); `enviadoPor`/`canceladoPor` **só** no escopo da equipe. `anamneses[]` ganha
  `origemQuestionario`. O `prontuario.pdf` leva a nota SIC na anamnese copiada e a seção "Questionários pré-consulta —
  informações dadas pelo paciente (SIC)" logo depois de Anamneses, só com os respondidos ("{data} · {nome} · pelo app" ou
  "· pelo link do e-mail"; "Sem resposta" no branco; "Nenhum." sem respondido) ([§4.2.9](#429-exportação-zip-us-018-us-046)).

#### IA (RN-552, QP-D24 ajustada em 24/11/2026)

As respostas brutas (`questionario_envios.respostas`, `modelo_snapshot` e o resto da tabela) **nunca** vão à IA. A
anamnese copiada é ato da nutricionista (revisada, marcada SIC) e segue a regra das anamneses: vai ao resumo do histórico e
ao rascunho de plano só com a autorização do paciente (RN-107) vigente, conferida no pedido e de novo no portão do worker
([§10.13](10-ia.md#1013-ia-nutri--resumo-e-rascunho-plano-14b-2)). O resumo não mostra a origem (SIC) de nenhuma
anamnese. Guardas: `src/modules/ia/campos-enviados.test.ts` (nenhum arquivo de `src/modules/ia/**`, testes incluídos,
importa os módulos do Plano 27 nem cita as tabelas novas; pelo grafo, a IA só alcança `questionarios/constantes.ts`, por
`anamnese-tipos.ts`, e nenhum arquivo alcançado lê as tabelas) e `src/modules/questionarios/fora-da-ia.test.ts` (a
resposta bruta fora do montado e do enviado no resumo e no rascunho; a anamnese copiada recusada sem a RN-107, no pedido
e no portão, e aceita com ela). Nenhum módulo da IA mudou, salvo o argumento `'anamnese'` de `validarModelo` em
`modelos-job.ts` e `avaliacao/avaliar-assistente.ts`.

**Testes.** `src/modules/questionarios/`: `modelos.test.ts`, `envios.test.ts`, `secao-consulta.test.ts`,
`link-token.test.ts`, `link.test.ts` (matriz de estados no link e no app, limite, chaves, link × bloqueio em duas
conexões), `paciente.test.ts` (1.899.999 bytes gravam sem 23514; corridas), `automatico-job.test.ts` (janela e fuso,
modos, lote, remarcação, consulta movida, concorrência com o bloqueio nas duas ordens, guarda de travas),
`logs.test.ts`, `fora-da-ia.test.ts`; `src/modules/pacientes/anamnese.test.ts`, `lgpd.test.ts`, `exportacao.test.ts`,
`prontuario-pdf.test.ts`; os testes de página e de rota; E2E `e2e/questionario.spec.ts` e os dois de acessibilidade
([§7.5](07-testes-qualidade-e-processo.md#75-e2e-com-playwright)).

### 4.2.15 Metas do paciente (Plano 27, PR 3)

A nutricionista dá metas ao paciente (a partir de uma biblioteca do consultório ou à mão), acompanha os 7 últimos dias e a
adesão de 30 e encerra; o paciente marca "Cumpri"/"Não cumpri" de hoje e de ontem no app ([§5.5.17](05-agenda-portal-conteudo.md#5517-metas-no-app-plano-27-pr-3)).
Spec `docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md` (US-527 a US-531,
RN-545 a RN-551, RN-553, RN-555 a RN-557; QP-D20, QP-D21, QP-D33, QP-D34, QP-D55 a QP-D57, QP-D63); tarefas P27-07a,
P27-07b e P27-08 no branch `plano-27-metas`. **Sem migration** e sem fila nova: o banco é o do PR 1 (`metas_modelos`,
`metas_paciente`, `metas_registros`, gatilhos `metas_paciente_regras` e `metas_registros_regras`, política
`paciente_meta_registro_com_conta`; [§2.5.14](02-banco-de-dados.md#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1)).
Runbook: `docs/operacao/questionario-metas.md`, seção 3.

#### Peças

| Arquivo | O que faz |
|---|---|
| `src/modules/metas/constantes.ts` | Textos da §6.2 (`MSG_METAS`, `:45`), rótulos e listas na ordem dos CHECKs (`ROTULO_CATEGORIA`, `ROTULO_LEMBRETE`, com `satisfies`), limites (`TITULO_META` 3–80, `COMO_FAZER_MAX` 300, `LIMITE_METAS_ATIVAS` 8, `DIAS_INICIO_MAX` 30, `DIAS_FIM_MAX` 365), `ROTULO_DIA`, `diasDaMeta` (`:166`, pura), `metaTerminada` (`:179`, QP-D55) e `META_VISIVEL` (`:187`). Sem import de servidor (o formulário e o card do portal são componentes cliente) |
| `sugestoes.ts` | As 6 sugestões da §6.3 (`SUGESTOES_DE_METAS`): título, categoria e lembrete sugerido, sem "Como fazer" |
| `modelos.ts` | A biblioteca (`metas_modelos`): `validarModeloMeta`, `listarModelosMeta`, `buscarModeloMeta`, `incluirSugestoes`, `salvarModeloMeta`, `arquivarModeloMeta` |
| `equipe.ts` | As metas do paciente pela equipe: `atribuirMeta` (`:136`), `editarMeta` (`:202`), `encerrarMeta` (`:241`), `metasDoPaciente` (`:311`) e `detalheDaMeta` (`:332`) |
| `paciente.ts` | O app: `metasDeHojeNaTransacao` (`:67`) e `metasDeHoje` (`:82`), `minhasMetas` (`:91`) e `registrarMeta` (`:160`) |
| `src/modules/ficha/secoes/metas.ts` | Seção "Metas" do Início da ficha e a contagem do "No app" |
| `src/app/painel/metas/` | Biblioteca: lista, `novo`, `[modeloId]`, `actions.ts`, `modelo-form.tsx` |
| `src/app/painel/pacientes/[id]/plano-alimentar/metas/` | `secao.tsx` (`SecaoMetas`, na aba Plano alimentar antes de "Lembretes no app", `plano-alimentar/page.tsx:69`), `nova-meta.tsx` (o formulário de "Nova meta" e do "Editar"), `actions.ts`, `aviso-da-meta.tsx` e `avisos.ts` (os avisos por `?meta=`), `abrir-pelo-hash.tsx` e o registro da meta `[metaId]/page.tsx` |
| `src/components/metas/icone-do-dia.tsx` | O ícone do dia (✓, ✗, ○, —) em SVG `aria-hidden`, no painel e no portal: o texto vai junto; em caractere, o axe deixava os símbolos em "incomplete" no contraste (E2E do PR 3) |

Todas as funções da equipe conferem `ctx.role === 'nutri'` **antes** de abrir a transação (`Error('metas: só a sessão
nutri')`); as do paciente, `sessaoDePacienteComConta` (`Error('metas: só a sessão do paciente com conta')`). Nenhum texto
que sai do app (push, e-mail, `<title>`, URL, log, Sentry, `audit_log`) leva o título da meta (RN-551): os erros levam
só os textos da spec, as actions só códigos (`?meta=adicionada`, `?erro=nao_ativa`) e as páginas do registro e de "Minhas
metas" têm `<title>` fixo ("Registro da meta", "Minhas metas"); caso por caso em `src/modules/metas/logs.test.ts`.

#### Biblioteca de modelos (US-527, RN-545, QP-D63)

`/painel/metas` (cartão "Modelos de metas" · "Metas prontas para dar aos pacientes." no fim dos `CARTOES` de
Configurações; a tela marca Configurações pelo `DO_HUB`, `src/app/painel/navegacao.ts`): a dica fixa "Sugestões gerais:
ajuste cada meta ao paciente antes de atribuir.", "Incluir sugestões" (só com `podeIncluirSugestoes`), "Novo modelo", as
linhas em ordem alfabética sem diferença de maiúsculas (`lower(titulo)`, desempate pelo id) com a categoria em texto,
"Editar" e "Arquivar" (confirmação "Arquivar este modelo? As metas já dadas aos pacientes não mudam."). Sucessos "Modelo
salvo." e "Modelo arquivado." no topo (`?ok=`), o segundo só quando `arquivarModeloMeta` devolve que arquivou.

- **"Incluir sugestões" uma vez:** só se o consultório nunca teve modelo (ativo **ou** arquivado, `teveModelo`); sob
  `pg_advisory_xact_lock(hashtext('metas_modelos'), hashtext(tenant_id))` (`travarBiblioteca`, `modelos.ts:46`), três
  cliques ao mesmo tempo gravam as 6 uma vez. Vazio sem modelo: o texto da spec ("… ou em Incluir sugestões."); com tudo
  arquivado, `vazioSemSugestoes` ("Nenhum modelo de meta. Toque em Novo modelo.", texto derivado).
- **Título repetido** entre os não arquivados (`lower(titulo)`, o índice `metas_modelos_titulo_unico`) é conferido sob a
  mesma trava, antes do INSERT/UPDATE: "Já existe um modelo com este título." — nenhum 23505 chega ao Postgres (a
  mensagem levaria o título ao log). A edição trava a linha `FOR UPDATE` (um "Arquivar" simultâneo espera).
- **Validação antes de gravar** (`validarModeloMeta`), com os textos da US-527: tamanho em code points (como o
  `char_length` do CHECK), `\r\n` → `\n`, NUL recusado como texto fora da regra (22021), "Como fazer" vazio e lembrete
  "Nenhum" viram nulo. Arquivar é `arquivado_em` (sem DELETE). Sem paciente e sem auditoria (RN-545).
- Guia `metas-modelos` (v1, antes do `prontuario` em `GUIAS`; [§5.8.1](05-agenda-portal-conteudo.md#581-conteúdo)).

#### Metas na ficha (US-528, RN-546, RN-548, RN-549)

A seção **"Metas"** (`#metas-titulo`, focável) fica na aba Plano alimentar. "Nova meta" (`details` com `summary
id="nova-meta"`, aberto pelo hash `#nova-meta` — o Adicionar do Início — por `AbrirPeloHash`) traz "A partir de um
modelo" (os modelos ativos; escolher preenche o formulário, que a nutricionista ajusta), "Meta", "Como fazer",
"Categoria", "Começa em" e "Termina em", e "Adicionar meta". Com 8 vigentes, o formulário dá lugar ao texto do limite.
O componente é remontado a cada meta nova (`key` = número de metas), para voltar fechado e vazio.

- **Atribuir** (`atribuirMeta`): datas e textos conferidos **antes** da transação ("Começa em" de hoje a hoje + 30 no fuso
  do consultório; "Termina em" vazio ou do início ao início + 365); na transação, o paciente travado `FOR UPDATE`
  (`carregarPacienteParaEscrita`), o arquivado recusado ("Paciente arquivado: reative o cadastro para dar metas."), as
  **vigentes** contadas sob a trava (`situacao = 'ativa' and (fim is null or fim >= hoje)`, QP-D55; 8 → "Limite de 8 metas
  ativas. Encerre uma para incluir outra."). Com `modeloId`, o modelo tem de estar ativo e os campos que não vieram são os
  dele; o `lembrete_sugerido` vem **sempre** do modelo (sem modelo, nulo). `criado_por` sai do gatilho
  (`app_current_user()`). Quatro "Adicionar" simultâneos com 6 vigentes → só 2 entram (`equipe.test.ts`).
- **Editar** (`editarMeta`, no registro da meta, `#editar-meta`): título, "Como fazer", categoria e `fim`; o `inicio` só
  sem registro ("O início não muda depois do primeiro registro.", recusado antes do UPDATE; o gatilho é a última defesa).
  Estender o `fim` de uma meta terminada a reativa e **conta no limite** (ruling da T7b). Paciente arquivado pode editar e
  encerrar; bloqueado ou anonimizado, não (`PacienteBloqueadoError`; a tela fica só para consulta).
- **Encerrar** (`encerrarMeta`): `details` "Encerrar" com "Alcançada" e "Encerrada sem alcançar", cada uma com a
  confirmação "Encerrar esta meta? Ela sai do app do paciente e não pode ser reaberta."; `encerrada_em` vem do relógio do
  banco (gatilho). Meta que não está `ativa` → "Esta meta não está mais ativa.".
- **Leitura** (`metasDoPaciente`): todas as metas (início mais novo primeiro); por meta, os 7 últimos dias
  (`diasDaMeta`: "Cumpriu", "Não cumpriu", "Sem registro" ou, antes do início, "Antes do início", com o ícone escondido do
  leitor de tela; só nas `ativa`, numa `ol` com o nome acessível "Últimos 7 dias"), a adesão de 30 dias ("Últimos 30 dias:
  cumpriu em {a} de {b} dias registrados" / "Nenhum registro nos últimos 30 dias.") e a situação ("Ativa · desde {data}" e
  "Termina em {data}", "Terminou em {data}", "Alcançada em {data}", "Encerrada em {data}"). Encerradas e alcançadas ficam
  em "Mostrar metas encerradas". Avisos: arquivado (sem "Nova meta"), bloqueado ou anonimizado ("Paciente bloqueado: só
  consulta.", sem botões) e paciente sem conta ("Este paciente não usa o app: ele não vê as metas nem pode registrar o
  dia.").
- **Atalho dos lembretes (RN-549, QP-D21):** com `lembrete_sugerido` e sem `lembretes_rotina` **ligado** desse tipo, a
  meta ativa mostra "Criar lembrete de água" (refeições, suplemento; o livre, só "Criar lembrete"), link para
  `#lembretes-app-titulo`. Nada é gravado em `lembretes_rotina` e as metas não têm push próprio.
- **Registro da meta** (`plano-alimentar/metas/[metaId]`, `detalheDaMeta`): `<title>` "Registro da meta", "Voltar para
  Plano alimentar", o título em **h2** (o h1 da ficha é o nome do paciente; ruling da T7b), "Últimos 30 dias" em `ol`, a
  adesão, "Encerrar" e o cartão "Editar meta" na meta ativa. Meta de outro paciente → 404.

#### Registro do dia pelo paciente (RN-547, QP-D33, QP-D34, QP-D56)

`registrarMeta(ctx, metaId, quando, cumprida, { hojeDaTela })`: `quando` fora de `hoje`/`ontem`, `cumprida` não booleano
ou `hojeDaTela` presente e fora de `AAAA-MM-DD` → `pedido`, id inválido → `nao_encontrada`, todos **antes** do banco. Na transação: o titular `FOR KEY SHARE` (serializa com o "Editar" e
o "Encerrar" da equipe, que travam o paciente `FOR UPDATE`), a meta lida **sem trava** (a sessão de paciente não tem
`update` em `metas_paciente`, QP-D34) e conferida (`META_VISIVEL` e `inicio <= app_hoje_do_tenant() - {0|1}`), o titular
`ativo` e não anonimizado; então `INSERT … dia = app_hoje_do_tenant() - {0|1} … ON CONFLICT (tenant_id, meta_id, dia) DO
UPDATE SET cumprida = excluded.cumprida`, num SAVEPOINT. O `{0|1}` sai de um mapa fixo (`DIAS_ANTES`, `sql.raw`), nunca da
requisição; o dia gravado é o do banco, com o mesmo `now()` do gatilho. O 42501 do gatilho (meta encerrada entre a leitura
e o INSERT, ou dia que virou) vira `nao_ativa`. Meta terminada, futura, encerrada ou alcançada, ontem antes do início e
titular não ativo → `nao_ativa`; meta de outro paciente → `nao_encontrada`. **Guarda da virada do dia** (T8d, revisão
final do PR 3): `hojeDaTela` é o dia que a tela leu (o `hoje` de `minhasMetas` ou o do card de Hoje); na mesma consulta da
meta, `app_hoje_do_tenant()::text = hojeDaTela` (o mesmo `now()` do INSERT) e, se o dia virou com a tela aberta, `dia_virou`
sem gravar — senão "Ontem" gravaria no dia que a tela mostrava como "Hoje". O dia gravado continua vindo do banco (QP-D56);
ausente (o cenário de carga), sem a guarda. A rota e as telas estão em
[§5.5.17](05-agenda-portal-conteudo.md#5517-metas-no-app-plano-27-pr-3).

#### Seção do Início e "No app" (RN-555, RN-556)

`secaoMetas` (`src/modules/ficha/secoes/metas.ts`), hoje logo depois de Questionários, no fim de `SECOES_DA_FICHA`: rótulo
genérico "Meta" (nunca o título: "Perder 5 kg" diz uma condição), a data do início e a situação ("Ativa", "Terminou",
"Alcançada", "Encerrada"), sem `auditRead`; o item abre o registro da meta (que audita); "Ver todos" vai a
`plano-alimentar#metas-titulo`. O Adicionar ganha "Meta" em Prescrições (`plano-alimentar#nova-meta`); `podeAdicionar`
só com o paciente `ativo` e não anonimizado. O `noApp` conta as metas com `META_VISIVEL`, o mesmo filtro do card de Hoje
e de `/p/metas` (paridade em `src/modules/ficha/no-app.test.ts` com `metasDeHoje`: a vigente e a sem fim contam; a futura,
a terminada e a encerrada, não).

#### Auditoria (RN-548, QP-D57)

As escritas viram `audit_log` pelos gatilhos: `metas_paciente` (entidade `metas`, "Metas") e `metas_registros` (entidade
`metas_registro`; o `criar` e o `alterar` aparecem como "Registrou meta", com o paciente como ator). A biblioteca não tem
auditoria. As leituras:

| Leitura | Função | `auditRead` |
|---|---|---|
| Seção Metas da aba Plano alimentar | `metasDoPaciente` (`equipe.ts:311`) | **Um**, de lista (`entidadeId` nulo), só quando devolve alguma meta (mesmo sem registro) |
| Registro da meta | `detalheDaMeta` (`equipe.ts:332`) | Um, com o id da meta |
| Card "Metas de hoje" | `metasDeHojeNaTransacao` (`paciente.ts:64`, na transação de `faixaDeHoje`) | Um, de lista, só com metas |
| "Minhas metas" | `minhasMetas` (`paciente.ts:88`) | Um, de lista, só com metas |
| Seção do Início, "No app", biblioteca | `secaoMetas`, `noAppDoPaciente`, `listarModelosMeta` | Nenhum (rótulo genérico, contagem; a biblioteca não tem paciente) |

O upsert do registro não tem `setWhere`: repetir o mesmo valor pela API grava um `alterar` sem mudança no `audit_log` (a
tela não manda o toque no botão já marcado; Minor no backlog).

#### LGPD (RN-550, RN-553)

- **Pedido de exclusão atendido:** um `UPDATE` próprio em `atenderPedidoExclusao` (`lgpd.ts:218-221`) leva as metas
  `ativa` (também as terminadas) a `encerrada`, com o SET **só** de `situacao` (o gatilho grava `encerrada_em` e, com o
  titular já `bloqueado`, só aceita `ativa` → `encerrada` sem outra coluna), logo depois do UPDATE dos envios de
  questionário: ordem paciente → consultas futuras → tenant → envios → metas, sem trava de linha nas metas (o registro do
  paciente espera a trava do titular). A escrita é auditada com a nutricionista como autora. Os registros e as metas já
  fechadas ficam (conduta e acompanhamento, prontuário); [§4.2.8](#428-lgpd-arquivar-pedido-de-exclusão-e-anonimização-us-018-rnf-08).
- **Anonimização:** não toca metas nem registros (teste em `lgpd.test.ts`).
- **Exportação:** `metas` no fim do `dados.json`, nos dois escopos, todas as situações (`metasParaExportacao`,
  `exportacao-job.ts:470`): título, "Como fazer", categoria e lembrete sugerido (os códigos do banco), início, fim,
  situação, `encerradaEm` (ISO) e `diaDoEncerramento` (no fuso), e os registros `{ dia, cumprida }`; `criadoPor` **só** no
  escopo da equipe. O `prontuario.pdf` ganha a seção "Metas" antes de "Pedidos do titular (LGPD)": "{título} · {categoria}",
  a situação como no painel (a terminada derivada na data de emissão), "Como fazer: …", "Adesão: cumpriu em {a} de {b} dias
  registrados" sobre **todos** os registros (não só 30 dias) ou "Nenhum registro.", e "Registros: {dd/mm/aaaa} Cumpriu ·
  …"; sem metas, "Nenhuma." ([§4.2.9](#429-exportação-zip-us-018-us-046)).

#### IA (RN-552)

As metas **nunca** vão à IA: `src/modules/ia/campos-enviados.test.ts` ganhou os casos de `equipe.ts` e das leituras de
`metas_paciente`/`metas_registros` (nenhum arquivo de `src/modules/ia/**` importa `src/modules/metas` nem lê as tabelas).
As "metas" do rascunho de plano pela IA (kcal e percentuais, [§10.13](10-ia.md#1013-ia-nutri--resumo-e-rascunho-plano-14b-2))
são outra coisa, sem relação com estas tabelas.

**Testes.** `src/modules/metas/`: `constantes.test.ts` (ordem das listas igual à do schema, `diasDaMeta`, `META_VISIVEL`
com o banco), `modelos.test.ts` (sugestões uma vez com cliques simultâneos, título repetido com 3 "Salvar" ao mesmo
tempo, guarda de fonte sem `23505`/`23514`/`onConflict`), `equipe.test.ts` (limite sob corrida, reativação, início fixo,
bloqueado, virada do dia, atalho dos lembretes, `auditRead`), `paciente.test.ts` (hoje e ontem pelo dia do banco num fuso
distante, troca do valor, recusas antes do banco, meta encerrada pela nutricionista com a tela antiga, `auditRead` só com
metas), `logs.test.ts`; `src/modules/ficha/secoes/metas.test.ts`, `no-app.test.ts`; `src/modules/pacientes/lgpd.test.ts`,
`exportacao.test.ts`, `prontuario-pdf.test.ts`; `src/modules/portal/hoje.test.ts` (a faixa de Hoje continua numa
transação); os testes de página, de action e de rota (`src/app/api/p/metas/[metaId]/route.test.ts`); E2E
`e2e/metas.spec.ts`, o caso de metas de `ficha.spec.ts` e os dois de acessibilidade
([§7.5](07-testes-qualidade-e-processo.md#75-e2e-com-playwright)).

### 4.2.16 Pacientes e cadastro pela recepção (Plano 26, PR 3, T9; RN-508, RN-515, RE-D37, RE-D38, RE-D40, RE-D60, RE-D65)

A recepção cadastra e corrige o paciente, sem nunca ler a observação, a identidade de gênero, o prontuário nem o paciente que
a RLS dela esconde (`recepcao_cond_paciente_visivel`). O banco já nasceu assim no PR 2 (gatilhos `patients_da_recepcao` e
`patient_cadastro_da_recepcao`, lista branca); o PR 3 só abre as telas e o módulo.

- **Rotas** (`ROTAS_DA_RECEPCAO`): `/painel/pacientes`, `/painel/pacientes/novo`, `/painel/cadastro/[id]` e
  `/painel/cadastro/[id]/consultas`; as actions `criarPacienteAction` e `atualizarPacienteAction`
  (`src/app/painel/pacientes/actions.ts`) chamam `requireEquipe` e voltam ao cadastro dela (a nutricionista, ao prontuário).
  `/painel/cadastro/[id]` chama `carregarCadastro` (`cadastro/[id]/carregar.ts`, `cache` do React): a nutricionista é
  redirecionada ao Perfil; paciente escondido, de outro consultório ou id malformado dá 404 (nunca "bloqueado", RE-D40). O
  cabeçalho mora em `cabecalho-do-cadastro.tsx` (não `cabecalho.tsx`: `cabecalho.test.ts` proíbe o nome nas páginas).
- **`criarPaciente` / `atualizarPaciente`** (`src/modules/pacientes/pacientes.ts`) têm sobrecargas por papel: na sessão `recepcao`,
  sem convite (nem e-mail nem WhatsApp, RE-D37) e sem opt-in de WhatsApp; `observacao` e `identidadeGenero` de um POST à mão são
  descartadas antes do banco (`semOQueNaoELaDaRecepcao`; o gatilho recusaria com 42501); o UPDATE grava só nome, nascimento,
  sexo, telefone e `updated_at` (e-mail diferente → `MSG_RECEPCAO.emailSoNutri`, nada gravado); o paciente é travado por colunas
  (`carregarPacienteDaRecepcaoParaEscrita`, `base.ts`: "não encontrado" quando a RLS o esconde). O retorno é `PacienteDaRecepcao`
  (`COLUNAS_DA_RECEPCAO`: sem `ia_*`, `peso_oculto_no_app_em`, WhatsApp nem lembretes).
- **Leituras**: `listarPacientes` na sessão dela ignora `etiquetaId` e a aba `bloqueados` (cai nos ativos); `buscarPacienteDaRecepcao`
  (cabeçalho: colunas e nome social, sem `auditRead`); `cadastroDoPaciente` devolve `CadastroDaRecepcao` (sem `observacao` nem
  `identidadeGenero`) e grava o `auditRead` "Cadastro do paciente" (a única leitura auditada dela fora do Financeiro); a aba
  "Consultas" usa `consultasDoPaciente` (agenda, sem auditoria, RN-414).
- **CPF** (RE-D65, RE-D71): `conferirCpf` (`cadastro.ts`) usa `app_cpf_em_uso` na sessão dela e **nunca** devolve o id do outro
  cadastro (`CpfRepetidoError(null)`), visível ou escondido: a mensagem é a mesma e não há link.
- **Formulário** (`paciente-form.tsx`): a variante `recepcao` não desenha identidade de gênero, autorização do WhatsApp, "Convite
  também por WhatsApp" nem a Observação; o e-mail fica só leitura no cadastro (com a dica) e livre no "Novo". O menu da linha
  (`menu-da-linha.tsx`, `recepcao`) tem "Abrir cadastro" e "Marcar consulta" (`/painel/agenda/nova?paciente=`).
- **Confirmação do e-mail antes de cada envio de link da nutricionista** (RE-D37, RE-D60; `src/modules/pacientes/envio-de-link.ts`):
  "Enviar/Reenviar convite" (Perfil), "Reenviar link por e-mail" (Entrega do documento), "Enviar pedido de autorização por e-mail"
  (IA, `pedido-ia-form.tsx`) e o envio da assinatura digitalizada quando a entrega vai por link (`enviar-digitalizada.tsx`).
  Só as telas mudam (`window.confirm` / texto na tela); os módulos de documentos e de IA não mudam.
- **Guias**: `recepcao-pacientes` e `recepcao-cadastro` (`papeis: ['recepcao']`); `pacientes` sobe para a versão 4.
- **Testes**: `src/modules/pacientes/recepcao.test.ts` (banco: sem convite, trilha com o ator dela, chaves das projeções, CPF, bloqueado
  = "não encontrado", guarda de fonte "sem `select()`/`.returning()` sem colunas" com a marca `// nutri`), os `page.test.ts` da lista,
  do Novo e do Perfil, e a guarda de rotas (`carregarCadastro` conta como `requireEquipe`).


### 4.2.17 Recordatório alimentar de 24 h (Plano 27, PR 4)

A nutricionista registra o que o paciente comeu em um dia (recordatório de 24 h), com a mesma conta do plano alimentar e os
valores dos alimentos **congelados** ao salvar; o paciente não vê (QP-D16: instrumento de avaliação aplicado na consulta),
mas o recordatório entra na cópia dos dados e no `prontuario.pdf`. Spec `docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md`
(US-526, US-530, US-531, RN-540 a RN-544, RN-553, RN-555; QP-D13, QP-D14, QP-D16, QP-D17, QP-D31, QP-D32, QP-D37, QP-D38);
tarefas P27-09a e P27-09b no branch `plano-27-recordatorio` (depois do Plano 19, #57). **Sem migration** e sem fila nova: o banco é
o do PR 1 (`recordatorios`, `recordatorio_itens`, gatilhos `recordatorios_regras`, `recordatorio_itens_colunas_fixas`,
`recordatorio_itens_sem_worker`, `recordatorio_itens_titular_ativo`, política `paciente_recordatorio_com_conta`;
[§2.5.14](02-banco-de-dados.md#2514-questionário-recordatório-e-metas-questionarios-metasts-plano-27-pr-1)). Runbook:
`docs/operacao/questionario-metas.md`, seção 4.

#### Peças

| Arquivo | O que faz |
|---|---|
| `src/modules/recordatorio/constantes.ts` | Textos da §6.2 (`MSG_RECORDATORIO`) e limites (12 refeições, 80 itens, 30 dias para trás, observação 2.000, preparo 200); sem import de servidor |
| `calculo.ts` | **Puro.** `totalDoRecordatorio` (chama `totalDosItens` do plano: o mesmo `Nutrientes`, CS-522; conta os itens "sem cálculo" e o `semValor` por nutriente), `porRefeicao`, `microsDoRecordatorio` (`totalMicros` do plano, catálogo do Plano 19) e `comparacaoDoRecordatorio` (RN-543: `indicadorMeta` e a diferença para o GET) |
| `itens.ts` | A linha do banco como a tela, a exportação e o PDF a leem (`agruparRefeicoes`, `comoItem`, `itensParaCalculo`): o congelado sai por `lerCongelados` (RN-237) |
| `recordatorios.ts` | `salvarRecordatorio` (RN-540, RN-541), `listarRecordatorios` e `abrirRecordatorio` (RN-544), `referenciasDoPaciente` (RN-543) |
| `src/modules/ficha/secoes/recordatorios.ts` | Seção "Recordatórios 24 h" do Início, sem `auditRead` e sem "No app" |
| `src/app/painel/pacientes/[id]/anamnese/recordatorios/` | Lista (`page.tsx`), `novo/page.tsx`, `[recordatorioId]/page.tsx`, `actions.ts`, `editor-recordatorio.tsx` (cliente, controlado) e `estado.ts` (puro: estado, `paraEnvio`, `paraCalculo`) |

Todas as funções conferem `ctx.role === 'nutri'` **antes** de abrir a transação (`Error('recordatorio: só a sessão nutri')`) e
estão em `LEITURAS_NEGADAS` (`src/app/painel/leituras-negadas.ts`): a recepção nunca lê recordatório. Nenhum texto que sai do app
(log, Sentry, `audit_log`, mensagem de erro, `<title>`, URL) leva alimento, preparo ou observação (RN-551): os erros levam só os
textos da spec (`logs.test.ts`).

#### Gravação (RN-540, RN-541, QP-D37)

- `salvarRecordatorio(ctx, patientId, id | null, entrada, tenant, deps)` valida **tudo antes de abrir a transação** (dia relatado
  de hoje a 30 dias atrás pelo `hojeNoFuso` do consultório, refeição na lista de `REFEICOES_DO_DIARIO`, "Outro" com nome de 2 a 40,
  horário `HH:MM`, local 2–60, quantidade 0,1–5.000 g pela mesma leitura do plano — `lerQuantidade` e `medidaSchema` —, item sem
  cadastro 2–120, preparo até 200, observação até 2.000, no máximo 12 refeições e 80 itens): nenhum CHECK chega ao Postgres. Os
  erros saem por campo (`diaRelatado`, `observacao`, `refeicao:{n}:…`, `item:{id}:…`, `geral`).
- Sob `carregarPacienteParaEscrita` (`FOR UPDATE`; `ativo` ou `arquivado` grava, bloqueado ou anonimizado é só leitura): o `foods`
  é lido pela RLS (TACO/USDA públicas ou "Meu alimento" do consultório); o alimento que a RLS esconde (ex.: um "Meu alimento" de
  outro consultório) vira "Escolha um alimento da lista" e nada é gravado. O nome copiado (`alimento_nome`) vem desse mesmo `SELECT`.
- Itens **por diferença** (molde de `salvarRascunho`): o mapa dos itens deste recordatório; o id fora do mapa vira `INSERT` (um id
  de outro recordatório cai na PK `recordatorio_itens_pkey` e vira `RecordatorioError({ geral })`, com a transação desfeita);
  `UPDATE` só do que mudou; `DELETE` só dos que saíram; nunca `ON CONFLICT DO UPDATE`.
- **Congelar:** `UPDATE recordatorio_itens … FROM foods` só dos itens novos ou com alimento ou quantidade alterados, com o formato
  de `publicarPlano` (nome, `origem`, `fonte`, `fonteVersao`, `fonteOrigem`, macros e `micros`, **por 100 g**, `lerCongelados` os
  lê); a contagem de linhas atualizadas tem de bater com a dos itens a congelar. Editar o "Meu alimento" depois não muda o salvo.
  A divergência com a spec (RN-541 diz "calculado para a quantidade do item") está na lista abaixo.
- `recordatorios.updated_at` é gravado a cada salvamento: o Histórico mostra um "Alterou — Recordatório alimentar" por salvamento;
  os itens (`recordatorio_item`) ficam fora dele e nunca há "Excluiu" por item removido (QP-D36).
- `excluirAlimento` de um "Meu alimento" usado cai na FK `RESTRICT` (`recordatorio_itens.food_id`, QP-D38) e responde
  `MSG_ALIMENTO.emUso`, que passou a citar o recordatório.

#### Leitura e comparação (RN-543, RN-544)

- `listarRecordatorios`: dia relatado, nº de itens e kcal do total (nulo sem nenhum item calculável); **um** `auditRead` de lista
  (entidade `recordatorio`) quando há linhas. `abrirRecordatorio`: `auditRead` com o id; devolve também o peso, a meta do plano
  **publicado** (`meal_plans.meta_kcal`) e o último GET, lidos por `referenciasDoPaciente` (`contextoDoPaciente` do plano, que já
  audita as duas leituras). "Meta do plano: {kcal} kcal · {rótulo} ({desvio})" e "Último gasto energético: {kcal} kcal ({diferença} kcal)"
  são calculados na leitura e na tela; nada é gravado e a linha some sem plano publicado ou sem GET. `kcalTexto` não agrupa milhar em
  4 dígitos (o `Intl` pt-BR só agrupa a partir de 5): "1800 kcal", não "1.800 kcal".

#### Telas (US-526, §7)

- **Lista** (`anamnese/recordatorios`): tabela com `caption` e `th scope` a 1280 px e cartões a 360 px; "Fora do comum" em texto;
  "Novo recordatório" some com o paciente bloqueado ou anonimizado ("Paciente bloqueado: só consulta."). A navegação da aba Anamnese
  ganhou "Recordatórios" (`nav-anamnese.tsx`).
- **Editor** (`editor-recordatorio.tsx`, cliente): estado **controlado** (`estado.ts`); um `fieldset` por refeição, cartões por item,
  busca pelo `BuscaAlimento` do Plano 19 (não o diálogo avançado) e "Item sem cadastro"; o "Total do dia" é recalculado no cliente
  pela mesma função de `calculo.ts`, **sem** `aria-live` (a região viva é só a mensagem de salvo, montada antes do texto); erro do
  servidor junto do campo (`role="alert"`) e resumo no topo com links e foco; depois de "Remover" o foco vai ao item seguinte (ou à
  busca da refeição); com mudança não salva, `beforeunload` e a confirmação própria ao clicar num link interno (`ehNavegacaoInterna`).
  Salvar é por botão, nunca por autosave (QP-D32). Quem salva um recordatório novo vai para `…/{id}?ok=salvo`.
- **Seção do Início** (`secaoRecordatorios`, entre Questionários e Metas, na ordem da spec): rótulo genérico "Recordatório" e o dia
  relatado, `podeAdicionar: false` só com bloqueado ou anonimizado (o arquivado grava), sem `noApp`; Adicionar "Recordatório 24 h"
  em Avaliações → `anamnese/recordatorios/novo`.
- **Exportação e PDF** (`exportacao-job.ts`, `prontuario-pdf.tsx`): `dados.json` ganhou `recordatorios` (nos dois escopos; `criadoPor` só
  na equipe) e o PDF a seção "Recordatórios 24 h" com os itens, "Sem cálculo" no item sem cadastro e o total do dia (mesma conta).
- **Guia** `recordatorio` v1 (`/painel/pacientes/{id}/anamnese/recordatorios…`), antes de `prontuario`; alvos `recordatorio-incluir-refeicao`
  e `recordatorio-total`. `prontuario` não sobe de versão neste PR (T10).

#### Testes

`recordatorio/{calculo,recordatorios,logs}.test.ts` (o banco de verdade: CS-522, congelado, PK de outro recordatório, `foods` de outro
consultório, auditoria, janela do dia às 22h BRT, limites, papéis), `anamnese/recordatorios/{estado,page}.test.ts`,
`ficha/secoes/recordatorios.test.ts`, os blocos novos de `pacientes/exportacao.test.ts`, os guias em `ajuda/conteudo.test.ts` e
`e2e/recordatorio.spec.ts` (IP `10.9.127.50`–`.51`; não rodado no PR, runner de CI único). `recordatorio/banco.test.ts` (PR 1) segue
valendo para o banco. A guarda RN-552 (`ia/campos-enviados.test.ts`) já cobria `src/modules/recordatorio`.

## 4.3 Alimentos

Desde o Plano 19 (Plano alimentar 2, RN-230 a RN-242), `foods` guarda a **fonte** de cada alimento (`taco`, `usda`,
`tbca` ou `propria`), o catálogo de micronutrientes é único e a busca ganha filtros, a busca por nutriente e os
equivalentes. A USDA foi carregada pelo PR do seed, seguinte ao do código (Tarefa 12, spec D29, [§4.3.9](#439-seed-da-usda-plano-19-tarefa-12-rn-231-rnf-231)): 6622 alimentos. A TBCA tem o lugar pronto e a carga
desligada até a autorização dos coordenadores (RN-232, D7).

### 4.3.1 TACO 4ª ed. e seed (INT-04, US-020)

**Arquivos:** `src/modules/alimentos/taco.ts`, `grupos.ts`, `fontes.ts`, `seeds/taco-4ed.csv`, `drizzle/0039_seed_taco.sql`.

**Tabela:** `foods` (`tenant_id` nulo = tabela pública, só leitura; preenchido = "Meu alimento"). Valores por 100 g em `numeric(7,2)`; `micros jsonb`; `medidas_caseiras jsonb`; `taco_id smallint UNIQUE`. Plano 19: `fonte` (`DEFAULT 'propria'` permanente, spec I-2: a imagem antiga grava sem `fonte`), `fonte_ref` (o código na tabela de origem: número da TACO, `fdc_id` da USDA; nulo no "Meu alimento"; único por fonte) e `nome_original` (o nome em inglês da USDA). As linhas da TACO ganharam `fonte = 'taco'` e `fonte_ref = taco_id` na própria migration (§4.3.5).

| Item | Detalhe | Onde |
|---|---|---|
| Fonte | Planilha original `seeds/fontes/Taco_4a_edicao_2011.xls`, aba "CMVCol taco3", sha256 fixado; o teste `taco-fonte.test.ts` refaz CSV e migration e compara | `TACO_FONTE`, `taco.ts:5` |
| Quantidade | 597 alimentos (`seeds/taco-4ed.csv`: 598 linhas com cabeçalho) | `seeds/taco-4ed.csv` |
| Ids | Determinísticos: `00000000-0000-4000-8000-<taco_id com 12 dígitos>` | `idTaco`, `taco.ts`; Plano 04, D2 |
| Valores especiais | `Tr` → 0; `NA`, `*` e vazio → `NULL`; erro de digitação do alimento 373 corrigido | `valor`, `CORRECOES`, `taco.ts`; Plano 04, D4 |
| Grupos | Os 15 grupos da TACO, também CHECK `foods_grupo_valido` (a USDA será mapeada para eles, D4) | `GRUPOS_TACO`, `grupos.ts:2` |
| Citação | "TACO 4ª ed. — NEPA/UNICAMP" na tela e no rodapé do PDF. Desde o Plano 19 mora em `FONTES.taco.citacao`; `FONTE_TACO_TEXTO` é só a reexportação, para quem já importava | `fontes.ts:34`; `taco.ts:14` |
| Imutabilidade | RLS `tenant_isolation` (escrita só das próprias linhas) + `taco_leitura` (`FOR SELECT USING (tenant_id IS NULL)`), que já cobre USDA e TBCA. **Nenhuma política de escrita em `tenant_id` nulo**: a correção de dados públicos é sempre o molde NO FORCE/FORCE da `0042` | `drizzle/0040_rls_alimentos.sql`; Plano 04, D1; spec 19 §9.1 |

### 4.3.2 Medidas caseiras (US-020, Plano 04, D5)

**Arquivos:** `medidas.ts`, `medidas-constantes.ts`, `seeds/medidas-ibge.csv`, `drizzle/0042_seed_medidas_ibge.sql`. **Tabela:** `food_measures` 🔒 (`UNIQUE (tenant_id, food_id, nome)`, gramas 0,1–5000).

- Seed IBGE (POF 2008–2009): 139 medidas de 80 alimentos em `foods.medidas_caseiras`, sendo 44 de 28 alimentos da `0042` e o resto da `0178` (alimentos da Biblioteca NutriDeby, BB-04; `MEDIDAS_FONTE`, `medidas.ts`). O CSV aceita `usda_id` no lugar de `taco_id` (um só por linha; 2 alimentos, os leites líquidos). As migrations desligam `FORCE ROW LEVEL SECURITY` só durante o `UPDATE` (`sqlSeedMedidas`); a `0178` acha o alimento por `fonte` + `fonte_ref` e não mexe em quem já tem medida.
- `medidasDeVarios(tx, ids)`: IBGE primeiro, depois as do tenant (`medidas.ts:63`).
- `cadastrarMedida(ctx, foodId, input)`: nome e plural 2–60; recusa nome igual ao de uma medida IBGE do mesmo alimento (o seletor mostraria dois rótulos iguais) (`medidas.ts:85`).
- `excluirMedida` (`medidas.ts:121`).
- Texto do item: `textoMedida(qtd, m)` — singular abaixo de 2 ("1,5 colher de sopa cheia"), plural a partir de 2 (`medidas-constantes.ts:16`). Gramas: `gramasDaMedida(qtd, gramas)` com 2 casas (`medidas-constantes.ts:22`). Até 100 medidas por item (`QTD_MEDIDA_MAX`).
- A USDA não traz medidas caseiras (spec 19, D5): ficam os gramas e as medidas do consultório.

### 4.3.3 Busca por nome (US-020, Plano 04, D6; RN-230)

`buscarAlimentos(ctx, termo, db?, { fontes?, grupo? })` (`busca.ts:89`):

- Até 6 palavras de até 60 caracteres (`palavrasDaBusca`, `busca.ts:36`); menos de 2 caracteres úteis → lista vazia.
- Cada palavra vira `app_unaccent(lower(nome)) LIKE '%palavra%'`, com `%`, `_` e `\` escapados. Plano 19: o alimento também é achado quando **todas** as palavras estão no `nome_original` (o nome em inglês da USDA; nas outras fontes a coluna é nula e o `or` fica só com o nome).
- Ordem: começa com a 1ª palavra (no nome ou no original) → fonte brasileira ou própria antes da USDA (`fonte = 'usda'` por último) → `similarity` (pg_trgm, a maior entre nome e original) → nome mais curto → nome.
- Filtros (Plano 19, diálogo "Buscar alimento"): `fontes` e `grupo`. `fontesPermitidas` (`busca.ts:50`) tira a TBCA de toda busca enquanto `TBCA_AUTORIZADA` for `false`, mesmo pedida no filtro.
- Até 20 resultados (`BUSCA_LIMITE`), com `fonte`, o selo (`seloDaFonte`: "TACO", "USDA (EUA)", "TBCA", "Meu alimento"), `nomeOriginal`, valores por 100 g, micros do catálogo e medidas (`comoEncontrado`, `busca.ts:69`).
- Índices: GIN `gin_trgm_ops` em `app_unaccent(lower(nome))` (`app_unaccent` é um wrapper `IMMUTABLE`, porque `unaccent` é `STABLE` e não entra em índice, `drizzle/0040_rls_alimentos.sql:1-5`) e `foods_grupo_idx (grupo)` (Plano 19). O índice de trigramas de `nome_original` entra com o seed da USDA, depois do INSERT (Tarefa 12, RNF-230).
- Rota `GET /api/painel/alimentos` (`src/app/api/painel/alimentos/route.ts`): `q`, `fonte` (pode repetir) e `grupo`; com `nutriente` e `direcao` vira a busca por nutriente (§4.3.8). Parâmetro inválido → 400 "Pedido inválido." (texto fora da spec).
- A IA da nutricionista chama a mesma busca com `fontes: FONTES_DA_IA` = `['taco', 'propria']` (`src/modules/ia/ferramentas-alimentos.ts:23`; RN-234, D8): as ferramentas nunca devolvem USDA nem TBCA (RN-116 e RN-126 continuam).

Meta da spec: "feijao carioca" entre os 5 primeiros em ≤ 300 ms; com a USDA, p95 ≤ 300 ms por nome e ≤ 500 ms por nutriente e equivalentes (CS-231, `busca.tempo.test.ts`; medido sem o seed em 17/11/2026, a medição com o seed é da Tarefa 12).

### 4.3.4 Alimentos próprios (US-021, US-231)

**Arquivo:** `alimentos.ts`.

| Função | O que faz | Onde |
|---|---|---|
| `carregarAlimento` | Detalhe com `fonte`, selo, `nomeOriginal`, `fonteOrigem` (a tabela pública de onde o "Meu alimento" foi duplicado) e o aviso de valores incompletos ("A {sigla} não tem todos os valores deste alimento: confira os campos com 0.", `MSG_ALIMENTO.incompleto`) | `alimentos.ts:94` |
| `fontesCarregadas` | As tabelas públicas com linha no banco (`SELECT DISTINCT fonte`), passadas por `fontesVisiveis` (sem TBCA não autorizada): a lista de citações da tela de alimentos e o filtro do diálogo | `alimentos.ts:122` |
| `criarAlimento` / `editarAlimento` | Nome 2–120, grupo da TACO, os 5 valores obrigatórios (energia 0–**1000**, demais 0–100 g; `KCAL_MAX`, spec 19 D6). Plano 19 (US-231): `micros`, cada chave do catálogo com 0 a 100000 por 100 g (`validarMicros`; erro "Use um número de 0 a 100000." ao lado do campo, `micros.<chave>`); chave fora do catálogo → "Formulário inválido." (`MSG_NUTRIENTES.desconhecido`, texto fora da spec: o formulário nunca manda, só uma entrada adulterada); na edição, `micros` ausente mantém o que está gravado. Tabela pública não é editável: "Alimentos de tabelas públicas (TACO, USDA) não podem ser alterados. Use "Duplicar como meu alimento"." (`MSG_ALIMENTO.taco`, `exigirProprio`) | `alimentos.ts:127,140` |
| `excluirAlimento` | Só do próprio tenant; as FKs `RESTRICT` de `meal_items`, `recipe_ingredients` e, desde o Plano 19, `refeicoes_modelo_itens` e `listas_substituicao_itens` e, desde o Plano 27, `recordatorio_itens` viram "Este alimento está em uso (plano, receita, minha refeição, lista de substituição ou recordatório) e não pode ser excluído." (`MSG_ALIMENTO.emUso`, RN-258) | `alimentos.ts:154` |
| `duplicarComoMeu` | Copia nome, grupo, valores (sem valor → 0), micros e medidas do seed; grava `origem_food_id` (de onde sai o `fonteOrigem` do congelado e do rodapé do PDF, RN-233); devolve `incompleto` | `alimentos.ts:172` |

Telas (`src/app/painel/alimentos/`): o selo da fonte em cada resultado e na página do alimento; "Nome traduzido automaticamente do inglês." e o nome original quando a fonte é USDA (`MSG_FONTES.traduzido`); "Sem valor na {sigla}" (`semValorNa`: "Sem valor na TACO", "Sem valor na USDA"; no "Meu alimento", "Sem valor") no lugar do "Sem valor na TACO" fixo; a página `[id]/editar` dá 404 para alimento de tabela pública (decisão por `fonte !== 'propria'`); a seção "Micronutrientes (opcional)" do formulário com um campo por chave do catálogo (`campos-micros.ts`).

CHECKs no banco (`src/db/schema/alimentos.ts`): `foods_origem_valida` refeito no Plano 19 (`(tenant_id is null) = (fonte <> 'propria') and (fonte = 'propria') = (fonte_ref is null) and (taco_id is not null) = (fonte = 'taco')`), `foods_fonte_valida`, `foods_fonte_ref_tamanho` (1–40), `foods_nome_original_valido` (só `usda`, 2–200), `foods_proprio_completo` (alimento próprio sem nulo), `foods_valores_faixa` (kcal 0–1000), `foods_nome_tamanho`; UNIQUE `foods_fonte_ref_unique (fonte, fonte_ref)`.

### 4.3.5 Fontes de alimento (Plano 19, RN-230 a RN-233, D1, D7, D29)

**Arquivo:** `src/modules/alimentos/fontes.ts` (sem imports `@/`: o schema importa daqui com caminho relativo para o CHECK).

| Peça | O que é | Onde |
|---|---|---|
| `FONTES_DE_ALIMENTO` | `['taco', 'usda', 'tbca', 'propria']`; `Fonte`, `FontePublica` | `fontes.ts:6` |
| `TBCA_AUTORIZADA` | `false`. Enquanto for, nenhuma linha `tbca` entra (guarda em `fontes.test.ts` sobre `drizzle/*.sql` e `seeds/`, só para INSERT — Minor da Tarefa 2) e o filtro e o selo não mostram a TBCA | `fontes.ts:16` |
| `FONTES` | Selo, sigla, citação e versão de cada tabela pública. TACO "TACO 4ª ed. — NEPA/UNICAMP", versão "4ª ed., 2011"; USDA com o marcador `{ano}` no lugar do ano (preenchido na Tarefa 12, com o sha256 dos arquivos de origem); TBCA com a citação publicada em tbca.net.br e `{data}` | `fontes.ts:33` |
| `seloDaFonte`, `semValorNa`, `textoDaCitacao`, `fontesVisiveis` | Selo ("TACO", "USDA (EUA)", "TBCA", "Meu alimento"); "Sem valor na {sigla}"; "Fonte: {citação}." sem ponto repetido; fontes carregadas na ordem do catálogo, sem TBCA não autorizada | `fontes.ts:57,76,70,81` |
| `MSG_FONTES` | "Nome traduzido automaticamente do inglês." e, no rodapé do PDF, "Nomes de alimentos da USDA traduzidos do inglês." | `fontes.ts:62` |

**Migration só de expansão.** A `0147` (gerada e editada à mão, comentário `-- Plano 19 (editado à mão)`) acrescenta as colunas, faz o preenchimento entre `ALTER TABLE "foods" NO FORCE ROW LEVEL SECURITY` e `FORCE` (`UPDATE "foods" SET "fonte" = 'taco', "fonte_ref" = "taco_id"::text WHERE "tenant_id" IS NULL`, `drizzle/0147_plano19_plano_alimentar_2.sql:124-126`) e só depois cria os CHECKs novos. Sem o NO FORCE, o migrator `NOBYPASSRLS` não veria linha nenhuma. `src/db/migrate-owner.test.ts` confere, com o migrator sem superusuário, que a contagem por `fonte` dá só `taco` (a mesma de `taco_id is not null`), nenhuma `usda`/`tbca` e `relforcerowsecurity` ainda `true`.

**Por que o seed da USDA vai num PR seguinte (D29).** Na janela do deploy e na volta atrás, a imagem antiga decide a origem por `tenant_id`: rotularia a USDA como "TACO" no plano publicado (imutável) e a entregaria às ferramentas da IA sem filtro. (Histórico: o seed já entrou, na `0160`.) O PR do código traz o lugar, os textos e os testes; o seed (Tarefa 12: `scripts/usda/preparar-seed.ts`, `seeds/usda-*.csv`, migration custom `seed_usda` com NO FORCE/FORCE e o índice de trigramas de `nome_original` depois do INSERT) só depois do código no ar. Depois do seed, a volta atrás nunca vai abaixo do PR do código ([§6.8.1](06-worker-seguranca-operacao.md#681-roteiro-de-volta-atrás)).

### 4.3.6 Catálogo de micronutrientes (Plano 19, RN-235, US-231, D9)

**Arquivo:** `src/modules/alimentos/nutrientes.ts` (sem imports `@/`).

- `NUTRIENTES` (`nutrientes.ts:20`): 31 chaves, cada uma com nome, unidade (`g`, `mg`, `mcg`, `%`), casas e as fontes que trazem o valor. As 20 da TACO vêm primeiro, na ordem de `CAMPOS_MICRO` (`taco.ts`, colunas da planilha, que não mudaram: o hash da INT-04 depende delas); depois as 11 que só a USDA traz (`vitamina_d_mcg`, `vitamina_b12_mcg`, `folato_dfe_mcg`, `vitamina_e_mg`, `vitamina_k_mcg`, `selenio_mcg`, `acucares_g`, `gordura_saturada_g`, `gordura_mono_g`, `gordura_poli_g`, `gordura_trans_g`). Chave nova = mudança de código com teste.
- `formatarNutriente` ("120,0 mg", "2 µg", "68,2%": g e mg com 1 casa, mcg sem casa e símbolo "µg", vírgula decimal) e `formatarReferencia` (meta e máximo do perfil como digitados, sem zeros à direita) (`nutrientes.ts:67,76`).
- `microsDoCatalogo` (leitura tolerante: só chaves do catálogo, número ou `null`) e `microsValidos` (gravação: 0 a `MICRO_MAX` = 100000 por 100 g, devolve a primeira chave errada) (`nutrientes.ts:111,126`).
- `MSG_NUTRIENTES` (`nutrientes.ts:82`): "Micronutrientes (opcional)", "Nutrientes do paciente", "Perfil de referência", "Sem perfil", "Ver todos os nutrientes", "Mostrar no PDF os nutrientes escolhidos", "Ligue antes "Mostrar calorias ao paciente".", "Escolha até 12 nutrientes.", "Acima do máximo ({valor})", "Micronutrientes não registrados nesta versão do plano." e "{n} itens sem valor de {nutriente}".

Micronutrientes **nunca** chegam às telas do app do paciente, ao payload RSC nem à cópia offline (RN-240, CS-232); o PDF marcado e a exportação do titular os mantêm (§4.4.6, §4.4.8).

### 4.3.7 Perfis de referência (Plano 19, RN-238, US-232, D11, D30)

**Arquivos:** `src/modules/alimentos/referencias.ts`, `referencias-constantes.ts`; telas `src/app/painel/planos/referencias/` (lista, `[id]` com `novo` para o formulário vazio). **Tabela:** `referencias_nutrientes` 🔒 (`staff_only`, sem paciente, sem gatilho de auditoria).

| Função | O que faz | Onde |
|---|---|---|
| `listarReferencias` / `referenciasParaPlano` / `carregarReferencia` | Lista ("{n} nutrientes"), os perfis para o editor do plano, um perfil | `referencias.ts:76,82,88` |
| `salvarReferencia(ctx, id \| null, entrada)` | Nome 1–80 único no consultório ("Já existe um perfil com este nome.", texto fora da spec), fonte 2–300 **obrigatória**, por chave do catálogo `meta` e/ou `maximo` (0 a 100000; "A meta não pode passar do máximo.", texto fora da spec), ao menos um nutriente | `referencias.ts:98` |
| `excluirReferencia` | Apaga o perfil; a FK `meal_plans_referencia_fk` (`ON DELETE SET NULL (referencia_id)`, `0133`) solta só rascunhos e modelos. Confirmação: "Excluir este perfil? Os rascunhos e modelos que o usam ficam sem perfil; os planos publicados mantêm a cópia." | `referencias.ts:126` |

A plataforma não traz perfil pronto: a lista vazia diz "Nenhum perfil cadastrado. A plataforma não traz valores de referência prontos: cadastre os que você usa, com a fonte." (DRI com copyright, D11; os VDR da ANVISA ficam como pendência ★ P19-★1). **A publicação zera `referencia_id`** e guarda o perfil em `meal_plans.referencia_congelada` (`{ id, nome, fonte, valores }`; CHECKs `meal_plans_referencia_so_rascunho` e `meal_plans_referencia_congelada_publicada`), então excluir um perfil nunca reescreve plano publicado nem gera "alterar" no Histórico de quem só tem plano publicado (D30; teste com contagem dentro do `withTenant` e controle positivo em `plano19-banco.test.ts` e `referencias.test.ts`). "Editar" um publicado volta a apontar para `referencia_congelada.id` se o perfil ainda existir (`cabecalhoDaCopia`, `src/modules/plano-alimentar/rascunho.ts:420`).

### 4.3.8 Busca por nutriente e equivalentes (Plano 19, RN-241, RN-242, US-234, D13, D14)

**Arquivos:** `src/modules/alimentos/busca-avancada.ts`, `busca-avancada-constantes.ts`; rotas `GET /api/painel/alimentos?nutriente=…&direcao=…` e `GET /api/painel/alimentos/equivalentes` (`foodId`, `quantidadeG`, `igualarPor`, `fonte`; alimento que o consultório não vê = 404 "Alimento não encontrado."); tela: o diálogo "Buscar alimento" do editor (§4.4.6).

- **`buscarPorNutriente(ctx, { chave, direcao, grupo?, fontes? })`** (`busca-avancada.ts:41`): critério = chave do catálogo ou macro (`kcal`, `proteinaG`, `carboidratoG`, `lipidioG`, `fibraG`); `rico` = maior primeiro, `pobre` = menor primeiro; só quem tem o valor; até 20, desempate por nome. Critério na tela "Ordenado por {nutriente} em 100 g (maior primeiro)." / "(menor primeiro)." (`criterioDoNutriente`). A IA não usa esta busca.
- **`equivalentes(ctx, { foodId, quantidadeG, igualarPor, fontes? })`** (`busca-avancada.ts:75`): candidatos do **mesmo grupo**, outro alimento, com o valor do critério > 0; quantidade = `quantidade_ref × valor_ref ÷ valor_cand`, arredondada a 1 g, só entre 0,1 e 5000 g (`nullif` protege a divisão). Por energia (padrão): ordem pela soma das diferenças absolutas de proteína, carboidrato e lipídio na quantidade sugerida. Por um nutriente: só quem fica com a energia a ±10% da referência (`TOLERANCIA_ENERGIA`), ordem pela menor diferença de energia. Até 20. `null` = a referência não existe ou o tenant não a vê (RLS).
- Toda resposta traz o critério escrito e o aviso "Sugestão: confira antes de usar." — o diálogo só mostra o aviso quando há resultado. Textos em `MSG_BUSCA` (`busca-avancada-constantes.ts:92`).


### 4.3.9 Seed da USDA (Plano 19, Tarefa 12, RN-231, RNF-231)

**Arquivos:** `src/modules/alimentos/usda.ts` (funções puras, no molde de `taco.ts`), `scripts/usda/fdc.ts` (lê os zips com `fflate` e confere o sha256), `scripts/usda/preparar-seed.ts` (`pnpm usda:preparar`, script novo, fora do brief da tarefa), `scripts/seeds/gerar-usda.ts` (`pnpm seed:usda <migration…>`, molde de `gerar-medidas.ts`), `seeds/usda-{alimentos,nomes-pt,nutrientes,grupos,exclusoes}.csv`, `drizzle/0160_seed_usda.sql` e `seeds/fontes/LEIA-ME.md`. Conferido no branch `plano-19-seed-usda`, refeito sobre a `main` `a4e03a99` (06/12/2026), depois do #57 em produção (D29). A migration é a `0160` porque a `0158`–`0159` são do Plano 21B PR 1 (#109): este PR entra depois dele e, se a ordem mudar, a migration é renumerada (§5 de `docs/operacao/sessoes-paralelas.md`); o roteiro de carga e conferência está em `docs/operacao/seed-usda.md`.

Fluxo: os zips do FoodData Central (CC0, **fora do repositório**) ficam em `USDA_FONTE.pasta` ou na pasta da variável de script `USDA_FONTE_DIR` → `pnpm usda:preparar` (confere o sha256 de `FONTES.usda.sha256`, filtra, converte e grava os CSVs; para se faltar tradução) → `pnpm drizzle-kit generate --custom --name seed_usda` → `pnpm seed:usda <migration>` (gera o SQL a partir do CSV versionado).

| Item | Detalhe | Onde |
|---|---|---|
| Conjuntos | Foundation 2026-04-30 e SR Legacy 2018-04 (a última; não é mais atualizada). A Foundation 2026-10-29 saiu sem `food.csv` e `food_nutrient.csv` | `USDA_FONTE.conjuntos`, `usda.ts:11` |
| Quantidade | **6622 alimentos** (6171 SR Legacy + 451 Foundation); **1640 exclusões** em `seeds/usda-exclusoes.csv`, com o motivo: 1047 "categoria de marca ou restaurante" (as 5 de `CATEGORIAS_EXCLUIDAS`), 498 "palavra em caixa alta", 85 "marca (<termo>)" (lista `MARCAS`) e 10 "fora da faixa do CHECK" (carboidrato por diferença negativo na Foundation; exclui, não corrige) | `CATEGORIAS_EXCLUIDAS`, `MARCAS`, `temCaixaAlta`, `marcaNoNome`, `usda.ts:35-143` |
| Ids | Determinísticos `00000000-0000-4000-9000-<fdc_id com 12 dígitos>` (a TACO é `…-8000-…`, sem colisão); `fonte_ref` = `fdc_id`; `nome_original` = a descrição em inglês | `idUsda`, `usda.ts:131` |
| Energia | `nutrient_id` 1008 ("Energy", kcal) → 2048 (Atwater específica) → 2047 (Atwater geral) → nulo (91 sem energia, os "0% moisture" da Foundation). Os outros macros e os 30 micros do catálogo com `usda` pelo mapa `seeds/usda-nutrientes.csv` (unidade e fator conferidos por `CONVERSOES`); `null` = sem valor, como a TACO | `converterUsda`, `usda.ts:172` |
| Grupos | Mapa à mão `seeds/usda-grupos.csv` (categoria, `prefixo` opcional, grupo, justificativa): sempre um dos 15 grupos da TACO. Exemplos: "Egg," em "Dairy and Egg Products" → Ovos e derivados; especiarias → Miscelâneas; sopas e molhos → Alimentos preparados; snacks → Outros alimentos industrializados; American Indian/Alaska Native → Miscelâneas. Toda linha aproximada traz a justificativa (teste) | `grupoDe`, `usda.ts:159` |
| Tradução (PM-PA4) | `seeds/usda-nomes-pt.csv` (fdc_id, original, tradução; 2 a 120 caracteres), feita por segmentos com glossário e regras de composição; o paciente vê só o nome em português. A revisão da Tarefa 12 (rodada 1) corrigiu erros de sentido: "roast" é o corte ("peça para assar", nunca "assado" num item cru), "Shortening" é gordura ("Gordura vegetal para panificação"; com banha ou sebo, "Gordura composta"). Guardas em `usda-fonte.test.ts`: nenhum nome com "assado/assada" junto de "cru/crua", nenhum nome de "Gorduras e óleos" começando com "Pão", nenhuma "Gordura vegetal" com banha ou sebo no original | `seeds/usda-nomes-pt.csv` |
| Migration | Partes abaixo de `LIMITE_DA_PARTE` (10 MB), cada uma `ALTER TABLE "foods" NO FORCE ROW LEVEL SECURITY` → INSERTs de 500 → (só na última) `INDICE_NOME_ORIGINAL` → `FORCE`. Nenhuma política nova em `foods` (teste). Hoje **uma parte, 5,1 MB** | `sqlSeedUsda`, `LIMITE_DA_PARTE`, `INDICE_NOME_ORIGINAL`, `usda.ts:287-298` |
| Testes | `usda-fonte.test.ts` (CSVs, mapas, faixas, grupos, tradução, nenhuma `tbca`, a migration igual ao que `pnpm seed:usda` gera; com os zips na máquina, o sha256 e a refação dos CSVs — pulado no CI, com o caminho no título), `migrate-owner.test.ts`, `foods-rls.test.ts` (TACO continua 597; `tenant_id is null` = 597 + as linhas do CSV), `plano19-banco.test.ts`, `busca.test.ts` (ordem da RN-230 com a USDA) e `busca.tempo.test.ts` (pendente, §4.3.3) | `src/modules/alimentos/`, `src/db/` |

**Medição (RNF-231).** Medida de 17/11/2026 sobre a base antiga: INSERTs ≈ 1,1 s + índice de `nome_original` ≈ 0,3 s numa transação desfeita; `pnpm db:migrate` ≈ +4 s. A migration roda no boot do deploy (como a `0039_seed_taco`), por isso o PR do seed entra sozinho no trem.

---

## 4.4 Plano alimentar

**Arquivos:** `src/modules/plano-alimentar/` (`calculo.ts`, `meta.ts`, `rascunho.ts`, `publicacao.ts`, `modelos.ts`, `carregar.ts`, `plano-pdf-job.ts`, `plano-pdf.tsx`, `constantes.ts`, `erros.ts`, `tipos.ts`; Plano 19: `dias.ts`, `congelados.ts`, `tipos-de-refeicao.ts`, `item-entrada.ts`, `biblioteca.ts`, `biblioteca-constantes.ts`, `refeicoes-modelo.ts`, `listas.ts`, `ligados.ts`). API: `src/app/api/painel/planos/[id]/route.ts` (GET/PUT), `…/[id]/pdf/route.ts`, `…/[id]/revisao/route.ts`. Editor: `src/app/painel/planos/editor/` (Plano 19: `dialogo-busca.tsx`, `filtro-dias.tsx`, `nutrientes-do-paciente.tsx`, `minhas-refeicoes.tsx`, `ligado-ao-plano.tsx`, `ligados-actions.ts`), usado em `[planId]/page.tsx` e em `planos/modelos/[id]/page.tsx`. Biblioteca: `src/app/painel/planos/{refeicoes,listas,referencias}/`.

**Tabelas:**

| Tabela | Pontos-chave |
|---|---|
| `meal_plans` 🔒 | `patient_id` nulo = modelo (`is_template`); `status` `rascunho`/`publicado`/`arquivado`; `versao`; `revisao` e `ultimo_envio` (D7); `meta_kcal` 500–10000; `energy_calc_id` sem FK; `pdf_path`, `pdf_status`, `pdf_pedido_em`; índices únicos parciais "1 publicado" e "1 rascunho" por paciente (RN-01, D11); Plano 14B-2: `ia_origem_em` (o plano nasceu de "Usar como rascunho"; só em plano de paciente, CHECK `meal_plans_ia_origem_so_paciente`); Plano 19: `modo` (`calculado`/`livre`), `referencia_id` (só no rascunho, FK `SET NULL (referencia_id)`), `nutrientes_exibidos` (até 12), `referencia_congelada` (só fora do rascunho), `macros_prescritos` (só no modo livre), `mostrar_micros_pdf` |
| `meals` 🔒 | `tenant_id`, `patient_id`, `plan_id`; nome 1–60; `horario time`; `ordem`; `recipe_content_id` (US-054); Plano 19: `dias_semana smallint[]` (padrão os 7 dias, CHECK `meals_dias_validos` com `app_dias_semana_validos`) e `descricao_livre` (até 2000) |
| `meal_items` 🔒 | `food_id` FK `RESTRICT`; `quantidade_g numeric(7,2)` 0,1–5000; `medida jsonb` (cópia); `medida_caseira_txt`; `substitui_item_id` (FK para o principal da mesma refeição, cascade); `nutrientes jsonb` (cópia congelada na publicação; formato novo do Plano 19 na §4.4.8) |
| `plano_listas_substituicao` 🔒 (Plano 19) | Cópia congelada da lista de substituição ligada ao plano: `nome`, `orientacao`, `conteudo jsonb` (grupos e itens, até 512 KB, CHECK `plano_listas_substituicao_conteudo_valido`), `lista_origem_id` sem FK, `copiada_em`, `ordem`; FKs compostas para `meal_plans` em cascata; auditada (`plano_alimentar`) |
| `plano_conteudos` 🔒 (Plano 19) | Receita, orientação ou vídeo ligado ao plano: `content_id` (FK composta `ON DELETE SET NULL (content_id)`), `titulo` copiado (1–120), `ordem`; UNIQUE `(plan_id, content_id)`; auditada (`plano_alimentar`) |

Política `paciente_sem_rascunho` (RESTRICTIVE) nas três tabelas: sessão de paciente nunca vê nem grava rascunho (`drizzle/0045_rls_planos_alimentares.sql`; Plano 04, D12). O Plano 19 pôs a mesma política nas duas ligações (`drizzle/0154_rls_plano_listas_substituicao.sql`, `0155_rls_plano_conteudos.sql`): a lista e o conteúdo ligados a um rascunho nunca chegam ao paciente.

### 4.4.1 Cálculo RN-02 compartilhado

`calculo.ts` não importa banco nem React: o editor (navegador), o servidor e o PDF usam a mesma conta. Desde o Plano 19, `calculo-grafo.test.ts` garante pelo grafo de imports que `calculo.ts`, `dias.ts`, `congelados.ts`, `nutrientes.ts` e `fontes.ts` não alcançam `src/db/` nem `drizzle-orm`, `pg`, `react`, `react-dom` ou `next` (`import type` não conta; RNF-235).

| Função | Regra | Onde |
|---|---|---|
| `lerQuantidade(v)` | Gramas em [0,1; 5000]; senão `null` | `calculo.ts:16` |
| `nutrientesDoItem(porCem, g)` | `valor_por_100g × g / 100`, 6 casas; valor nulo na tabela conta 0 e entra em `semValor` (sem `NaN`) | `calculo.ts:23` |
| `totalDosItens(itens)` | Soma só itens principais (`substituiItemId` nulo) com quantidade válida | `calculo.ts:44` |
| `totalDoDia(refeicoes)` | Soma das refeições recebidas | `calculo.ts:55` |
| `totaisDoDia(refeicoes, dia)` | Plano 19 (RN-247): o total do **dia** = `totalDoDia` só das refeições que valem nele (`refeicoesDoDia`); nunca a soma de dois "Almoço" de perfis diferentes | `calculo.ts:58` |
| `microsDoItem(i)`, `totalMicros(refeicoes, chaves)` | Plano 19 (RN-236): micro do item = `valor_por_100g × g / 100`; total só de itens principais; item sem o valor conta 0 e entra em `semValor` ("{n} itens sem valor de {nutriente}") | `calculo.ts:65,78` |
| `indicadorMeta(kcal, meta)` | \|desvio\| ≤ 5% verde "Dentro da meta"; ≤ 10% amarelo "Atenção"; > 10% vermelho "Fora da meta"; texto com sinal e até 1 casa ("+7,5%") | `calculo.ts:100` |
| `distribuicaoMacros(total, pesoKg)` | g, g/kg (peso da última antropometria; sem peso, `null`) e % do VET com 4/4/9 kcal/g | `calculo.ts:112` |
| `kcalTexto`, `gTexto` | kcal inteiro; gramas com 1 casa | `calculo.ts:122-123` |
| `diferencaKcalDoItem(sub, principal)` | Diferença da substituição só se os **dois** lados têm kcal na tabela | `calculo.ts:137` |
| `quantidadeDoItem(i)` | "4 colheres de sopa cheias (100 g)" ou só "12,5 g" | `calculo.ts:141` |
| `itensComoTexto(itens)` | Plano 19 (RN-245): os itens em texto para a troca para texto livre e para a minha refeição carregada num plano livre: `"{nome} — {quantidade}"` dos principais unidos por "; ", cada substituição como `" (ou {nome} — {quantidade})"`, cortado em 2000 caracteres sem meio caractere UTF-16. A quantidade é a de `quantidadeDoItem`: a medida caseira **com os gramas** quando há ("4 colheres de sopa (100 g)"), senão os gramas — decidido em 17/11/2026, ver a divergência #17 | `calculo.ts:152` |

`contextoDoPaciente(ctx, patientId, fuso)` (`meta.ts:12`) junta o peso para g/kg (Plano 04, D15) e os cálculos de GET para "Usar como meta do plano". As duas leituras já são auditadas.

Limites (`constantes.ts:9-16`): desde o Plano 19 (RN-249, D18), até **50 refeições e 400 itens** por plano no editor e no salvamento (`MAX_REFEICOES`, `MAX_ITENS`; "O plano pode ter até 50 refeições e 400 itens."); todo o caminho da IA fica em **15 e 200** (`MAX_REFEICOES_RASCUNHO_IA`, `MAX_ITENS_RASCUNHO_IA`; "O rascunho da IA pode ter até 15 refeições e 200 itens.", usados em `rascunho-dados.ts`, `plano-ia.ts`, `ferramentas-alimentos.ts` e `metas-form.tsx`); textos até 2000; até 20 envios incertos. O recálculo por tecla do editor com 50 refeições e 400 itens ficou em p95 3,06 ms (`estado.tempo.test.ts`, meta < 16 ms, PM-PA9).

### 4.4.2 Rascunho, salvamento por diferença e trava de revisão (Plano 04, D7, D8, D11)

```mermaid
sequenceDiagram
    participant Ed as Editor (use-salvamento.ts)
    participant API as PUT /api/painel/planos/[id]
    participant S as salvarRascunho
    Ed->>Ed: edição → espera 800 ms
    Ed->>API: rascunho inteiro + revisao + envio (uuid) + enviosIncertos
    API->>API: corpo ≤ 512 KB (413 acima)
    API->>S: validar (tudo antes do banco)
    S->>S: trava paciente → plano FOR UPDATE
    alt status ≠ rascunho
        S-->>API: PlanoNaoEditavelError (409 nao_editavel)
    else revisão diferente e não é repetição
        S-->>API: ConflitoRevisaoError (409 conflito)
    end
    S->>S: confere cálculo de GET, alimentos visíveis, receitas novas publicadas (FOR SHARE)
    S->>S: 1. remove itens e refeições que saíram
    S->>S: 2. insere/atualiza refeições que mudaram
    S->>S: 3. insere principais, depois substituições; UPDATE só do que mudou
    S->>S: revisao + 1, ultimo_envio = envio
    S-->>Ed: {revisao}
```

| Função | O que faz | Onde |
|---|---|---|
| `criarRascunho(ctx, patientId)` | Um rascunho por paciente: devolve o existente ou cria com `proximaVersao` (desde o Plano 14B-2, por `criarRascunhoTx`) | `rascunho.ts:32` |
| `criarRascunhoTx(tx, tenantId, patientId, { titulo?, metaKcal?, orientacoes?, iaOrigemEm? })` | Plano 14B-2 (RN-122): o rascunho novo dentro da transação de quem chama (que já travou o paciente e conferiu que não há rascunho, D11), com a versão seguinte; `iaOrigemEm` = a marca do "Usar como rascunho" (§10.13.3). Plano 19: sempre `modo = 'calculado'` e os 7 dias (RN-234) | `rascunho.ts:53` |
| `proximaVersao(tx, patientId)` | `max(versao) + 1` contando publicadas, arquivadas e rascunho | `rascunho.ts:26` |
| `validar(entrada)` (privada) | Ids gerados no cliente, únicos no corpo (D8); medida `{nome, plural, gramas, qtd}`; quantidade arredondada a 2 casas; substituição só para principal da mesma refeição; meta 500–10000; horário `HH:MM`. Erros por chave `item:<id>:campo` e `refeicao:<id>:campo`; nada é gravado com erro. Plano 19: `modo`, `macrosPrescritos` (inteiros de 0 a 100 que somam 100: "A soma de proteína, carboidrato e lipídio precisa dar 100%."), `referenciaId`, `nutrientesExibidos` (até 12, chaves do catálogo), `mostrarMicrosPdf` e, por refeição, `diasSemana` ("Escolha ao menos um dia da semana.", `refeicao:<id>:dias`) e `descricaoLivre`; campo novo ausente no corpo fica como está no banco | `rascunho.ts:129` |
| `salvarRascunho(ctx, planId, entrada)` | Ver diagrama. Plano 19: o perfil só se visível na sessão (`FOR KEY SHARE`); modo livre com itens no corpo é recusado; na troca calculado → livre, os itens gravados viram o texto de cada refeição (`itensComoTexto`) e saem; no calculado, `descricao_livre` e `macros_prescritos` ficam nulos (RN-243) | `rascunho.ts:241` |
| `gravarConteudoRascunhoTx(tx, tenantId, patientId, planId, refeicoes)` | Plano 14B-1: grava as refeições e os itens sugeridos pela IA num plano vazio (modelos, com `patientId` nulo, e, desde o Plano 14B-2, o rascunho do paciente); alimento que sumiu do catálogo sai e é contado (`foraDoCatalogo`); devolve `{ itens, foraDoCatalogo }` | `rascunho.ts:505` |
| `copiarConteudo(tx, origem, destino)` | Copia refeições e itens com ids novos; origem travada `FOR SHARE`; `nutrientes = null` (a cópia volta aos valores atuais). Plano 19 (RN-256): também `dias_semana` e `descricao_livre` de cada refeição, as cópias de `plano_listas_substituicao` (o mesmo `conteudo`, sem reler a biblioteca) e as linhas de `plano_conteudos` | `rascunho.ts:438` |
| `cabecalhoDaCopia(tx, plano)` | Plano 19 (RN-256): o cabeçalho que "Editar", `salvarComoModelo` e `criarDeModelo` copiam — `modo`, `nutrientes_exibidos`, `macros_prescritos`, `mostrar_micros_pdf` e o perfil (`referencia_id`, ou o `referencia_congelada.id` se o perfil ainda existir); `referencia_congelada` nunca é copiada | `rascunho.ts:420` |
| `descartarRascunho(ctx, patientId, planId)` | Só o rascunho do paciente da URL; paciente bloqueado não descarta | `rascunho.ts:542` |

Por que a gravação é por diferença: o gatilho de auditoria grava uma linha por linha alterada. Regravar tudo a cada salvamento poria dezenas de linhas no "Histórico de acessos" a cada 2 s (D7). `canonico`/`iguais` comparam ignorando a ordem das chaves do `jsonb` (`rascunho.ts:230-232`).

Repetição segura (`rascunho.ts:267`): um envio cuja resposta se perdeu chega com revisão antiga. Ele é aceito se `ultimo_envio` estiver em `enviosIncertos` da mesma tela. Como o corpo é o rascunho inteiro e a gravação é por diferença, reaplicar não desfaz nada.

Erros mapeados pela rota (`src/app/api/painel/planos/[id]/route.ts`): 422 `PlanoError`; 409 `conflito`/`bloqueado`/`nao_editavel`; 404 não encontrado. Deadlock vira `PlanoError` "Não foi possível salvar estes dados. Recarregue a página." (`rascunho.ts:390`).

### 4.4.3 Publicação com versão (RN-01, US-025, Plano 04, D10)

```mermaid
stateDiagram-v2
    [*] --> rascunho: criarRascunho / criarDeModelo / editarPublicado (cópia, versao+1)
    rascunho --> publicado: publicarPlano
    publicado --> arquivado: publicarPlano de outra versão
    rascunho --> [*]: descartarRascunho
    note right of publicado
      imutável (RN-01)
      itens com nutrientes congelados (D10)
    end note
```

`publicarPlano(ctx, patientId, planId, deps?, { confirmarAvisos? })` (`publicacao.ts:72`), numa transação, travas paciente → plano:

1. Exige o publicável (`exigirPublicavel`, `publicacao.ts:22`). Calculado: ao menos uma refeição com alimento, horário em todas e item principal em cada refeição. Livre (Plano 19, RN-244): ao menos uma refeição ("Inclua pelo menos uma refeição para publicar.", texto fora da spec), horário em todas e texto em todas ("A refeição "{nome}" está sem texto.", com a chave `refeicao:<id>:descricaoLivre`, que o botão mostra como link para a caixa "O que comer"). O dia de cada refeição o CHECK `meals_dias_validos` já garante.
2. **Avisos em dois passos (D31, Plano 19).** `avisosDaPublicacao` (`publicacao.ts:39`): no modo livre sem `meta_kcal`, "Registre o VET, a distribuição de macro e micronutrientes e as quantidades da prescrição no plano ou no atendimento." (RN-244); dia sem refeição, "{Dia} não tem refeições." / "Sábado e domingo não têm refeições." (RN-246, `diasSemRefeicao`). Com algum aviso fora de `confirmarAvisos`, **nada é publicado** e a função devolve `{ avisos }`; o `BotaoPublicar` (`src/app/painel/pacientes/[id]/plano-alimentar/botao-publicar.tsx:20`, componente próprio, sem mudar `BotaoAcao`) mostra-os em `role="alert"` com "Publicar mesmo assim", que manda os avisos que mostrou — um aviso novo, de uma edição feita depois, volta a aparecer. O `confirm` de sempre continua no primeiro toque.
3. Lê o perfil de referência (sem trava: a exclusão do perfil trava na ordem contrária) e arquiva o publicado anterior.
4. Congela `nutrientes` de cada item com um `UPDATE … FROM foods` (desde o Plano 19, no formato novo da §4.4.8: nome, `origem` (o selo, para leitores antigos), `fonte` de `foods.fonte` — nunca de `tenant_id` —, `fonteVersao`, `fonteOrigem` do "Meu alimento" duplicado, os 5 valores e `micros`). Se o número de linhas congeladas difere do número de itens, aborta.
5. `status = 'publicado'`, `publicado_em`, `pdf_status = 'pendente'`, `pdf_pedido_em`, **`referencia_id = null`** e `referencia_congelada` (RN-238, D30).
6. Enfileira o PDF em **`plano-pdf-2`** (`FILA_DO_PDF_DO_PLANO`, `src/jobs/queues.ts:106`; R-244, §4.4.5) e grava o aviso ao paciente (`avisarPlanoNovo`, Plano 06) na mesma transação.

| Função | O que faz | Onde |
|---|---|---|
| `editarPublicado(ctx, patientId, planId)` | Só a versão **publicada** gera rascunho (`versao + 1`, `origem_plan_id`); se já há rascunho, devolve o existente; versão arquivada → "Esta versão não está mais publicada. Recarregue a página."; desde o Plano 14B-2 copia `ia_origem_em` (a versão nova de um plano feito com apoio da IA continua com o selo, RN-117); desde o Plano 19, o cabeçalho de `cabecalhoDaCopia` e o conteúdo de `copiarConteudo` (RN-256: um plano em texto livre vira rascunho em texto livre, com as listas e conteúdos ligados) | `publicacao.ts:144` |
| `pedirNovoPdf(...)` | Só de `falhou` volta a `pendente` com job; `pendente` → `PdfEmPreparoError`; `pronto` → nada; paciente bloqueado não ganha PDF novo; desde o Plano 19, enfileira em `plano-pdf-2` | `publicacao.ts:187` |
| `lerPlanoNaTransacao(tx, planId, opts)` | Rascunho/modelo: valores atuais dos alimentos (e medidas, se for o editor). Publicado/arquivado: a cópia congelada, lida só por `lerCongelados` (`congeladoDoItem`, `carregar.ts:22`). Desde o Plano 19 traz também `modo`, `macrosPrescritos`, `nutrientesExibidos`, `referenciaCongelada`, os dias e o texto livre de cada refeição, os micros de cada item e as listas e conteúdos ligados (`ligadosNaTransacao`, na mesma transação e no mesmo registro de auditoria). Audita `plano_alimentar` quando há paciente | `carregar.ts:36` |
| `paraCliente(p)` | Remove o caminho interno do PDF antes de mandar ao navegador | `carregar.ts:137` |
| `statusDoPdf`, `revisaoDoPlano`, `listarPlanosDoPaciente` | Estado do PDF (para o painel atualizar sem recarregar e auditar de novo), revisão atual, versões | `carregar.ts:154,165,173` |

Consequência de D10: corrigir um "Meu alimento" não muda plano publicado; "Editar" cria o rascunho com os valores atuais.

**Rascunho com IA e selo (Plano 14B-2, US-121, RN-117, RN-122; detalhe na [§10.13](10-ia.md#1013-ia-nutri--resumo-e-rascunho-plano-14b-2)).**
Na página do plano do paciente (`src/app/painel/pacientes/[id]/plano-alimentar/page.tsx:29`), "Gerar rascunho com IA"
aparece ao lado de "Criar plano" e "Criar a partir de modelo" quando a IA permite (`iaDoAssistente` com o uso
`rascunho_plano`); sem permitir, o motivo aparece abaixo dos botões. A tela `/painel/pacientes/[id]/plano-alimentar/rascunho-ia`
recebe as metas, acompanha a tarefa e mostra a prévia com os totais do mesmo `PainelTotais` do editor (`calculo.ts`;
nenhum número do modelo). "Usar como rascunho" (`usarComoRascunho`, `src/modules/ia/rascunho-ia.ts:178`) cria o
rascunho por `criarRascunhoTx` + `gravarConteudoRascunhoTx` na mesma transação que marca a tarefa aplicada (com
"Substituir" quando já há rascunho) e abre o editor com "Rascunho criado. Revise antes de publicar.". O editor do
paciente mostra "Criado com apoio de IA" (`MSG_PLANO.marcaIa`, `[planId]/page.tsx:38`) quando há `iaOrigemEm`
(`PlanoCompleto.iaOrigemEm`, `carregar.ts`); publicado, o PDF (`plano-pdf.tsx`) e o app (`/p/plano`,
`PlanoDoPaciente.seloIa`) mostram "Elaborado com apoio de IA e revisado pela nutricionista" (`MSG_PLANO.seloIa`).
A marca segue o conteúdo por modelos e refeições salvas (`meal_plans.com_apoio_ia`, `temApoioIa`; BB-17, [§10.13.4](10-ia.md#10134-selo-rn-117-a-d13-d16) e §4.8); testes em `publicacao.test.ts` e `refeicoes-modelo.test.ts`.

### 4.4.4 Modelos (US-024)

`modelos.ts`. Modelo = `meal_plans` com `is_template = true`, sem paciente, sempre `rascunho` (CHECKs `meal_plans_modelo_sem_paciente`, `meal_plans_modelo_rascunho`).

| Função | O que faz | Onde |
|---|---|---|
| `criarModelo(ctx, titulo)` | Modelo vazio | `modelos.ts:23` |
| `listarModelos(ctx)` | Com contagem de refeições; Plano 14B-1: `sugestaoIa` (origem IA sem aprovação) e `aprovadoEm` | `modelos.ts:30` |
| `listarModelosUsaveis(ctx)` | Plano 14B-1 (RN-125): só os próprios e os sugeridos **aprovados** — "Criar a partir de modelo" na página do plano do paciente | `modelos.ts:53` |
| `aprovarModeloPlano(ctx, id)` | Plano 14B-1: "Aprovar modelo" com o modelo travado; grava `aprovado_por` (= `actorUserId`) e `aprovado_em`; sem origem IA → `PlanoNaoEncontradoError` | `modelos.ts:74` |
| `salvarComoModelo(ctx, planId, titulo)` | Copia refeições e itens; audita a leitura do plano do paciente; paciente bloqueado não gera modelo. Plano 19 (RN-256): leva o cabeçalho (`cabecalhoDaCopia`), os dias, o texto livre e as ligações; a tela mostra "Observações e textos das refeições vão para o modelo. Retire dados do paciente antes de salvar." (`MSG_PLANO.modeloComTextos`, `salvar-como-modelo.tsx`) | `modelos.ts:101` |
| `criarDeModelo(ctx, modeloId, patientId)` | Rascunho novo do paciente; recusa se já houver rascunho ("Já existe um rascunho para este paciente.") e, desde o Plano 14B-1, o sugerido pela IA sem aprovação ("Aprove o modelo antes de usá-lo com pacientes."); o plano criado leva o selo de IA se o modelo tem apoio de IA (`temApoioIa`, BB-17; inclui o sugerido pela IA aprovado, decisão do dono de 31/12/2026); desde o Plano 19, copia cabeçalho, dias, texto livre e ligações (RN-256) | `modelos.ts:127` |
| `excluirModelo(ctx, id)` | Apaga o modelo | `modelos.ts:153` |

Modelo não se publica: `publicarPlano` filtra por `patient_id` e devolve "não encontrado" (`doPaciente`, `publicacao.ts:58`). Modelos não mostram g/kg (D15).

**Modelos sugeridos pela IA (Plano 14B-1, US-123).** O pacote de uma área traz 2 modelos de plano, gravados pelo worker na mesma transação (`ia_geracao_id`, título prefixado pela área, conteúdo por `gravarConteudoRascunhoTx` em `rascunho.ts`, com `patientId` nulo). `carregarPlano` devolve `origemIa` (`{ sugestao, aprovadoEm, descartados }`, `carregar.ts`; `PlanoCompleto.origemIa` em `tipos.ts`). Na lista (`/painel/planos/modelos`), a marca "Sugestão da IA — revise" (texto, não só cor) ou "Aprovado em {data}"; na página do modelo, a faixa ("Modelo sugerido por inteligência artificial. Revise alimentos, quantidades e textos antes de aprovar. Depois de aprovado, o modelo é seu."), "{n} itens sugeridos foram descartados por serem inválidos." e "Aprovar modelo" (com confirmação; `AprovarModelo`, `aprovarModeloPlanoAction`). O modelo continua editável no editor antes e depois da aprovação. Textos em `MSG_MODELO_IA` (`constantes.ts`). Gatilho `app_modelo_ia_origem` e CHECKs no [§10.12.3](10-ia.md#10123-banco-d18-migrations-0111-e-0112).

### 4.4.5 PDF do plano no worker (US-026, Plano 04, D13, D14)

`gerarPdfDoPlano(data, deps)` (`plano-pdf-job.ts:32`):

1. Tenant suspenso → `falhou` (RN-15).
2. Só age com `pdf_status = 'pendente'` em plano publicado ou arquivado (idempotente).
3. Lê o plano congelado sem auditar (o worker não é usuário), por `lerPlanoNaTransacao` (e, nele, `lerCongelados`).
4. Renderiza com `renderizarPlano` (`plano-pdf.tsx:219`): Helvetica/WinAnsi, cor `tenant.corPrimaria ?? COR_PADRAO` e logo lido do disco (D14: `getTenantBrand` é `server-only`), CRN, data de publicação no fuso, kcal só com `mostrar_calorias`. Plano 19: **um bloco por perfil de dia** (título por extenso, "{n} refeições por dia", as refeições e o total do dia com `mostrar_calorias`; RN-247 g); no modo livre, o texto de cada refeição e, quando preenchidas, "Meta: {VET} kcal" e "Distribuição prescrita: Proteína {p}% · Carboidrato {c}% · Lipídio {l}%" (`plano-pdf.tsx:160-162`, ruling da Tarefa 10b, Res. CFN 594, art. 4º, § 1º, VIII); os nutrientes escolhidos e "Referência: {nome} — {fonte}" só com `mostrar_micros_pdf` **e** `mostrar_calorias` (`comMicros`, `plano-pdf.tsx:133`), ou "Micronutrientes não registrados nesta versão do plano." no plano publicado antes do deploy; a seção "Lista de substituição" (orientação, grupos e itens com gramas e medida; energia só com `mostrar_calorias`) e, no fim, os conteúdos ligados **publicados** (tipo e título); o rodapé "Fontes:" com só as tabelas usadas (itens congelados, `fonteOrigem` e itens das listas), uma por linha, e "Nomes de alimentos da USDA traduzidos do inglês." quando há USDA (RN-233). O número da página fica em `top: 810` (o `bottom` quebrava acima de ~10 páginas no `@react-pdf`, Tarefa 10b; o mesmo padrão no `prontuario-pdf.tsx` virou o SUS-99).
5. Grava com `salvarArquivo(tipo 'plano_pdf', ['pdf'])`: `antesDaReserva` trava o paciente e desiste se ele foi bloqueado ou anonimizado; `registrar` grava `pdf_path` e `pronto`.
6. Cota esgotada ou última tentativa → `falhou`; outros erros → nova tentativa do pg-boss.

Rede de segurança: `expirarPdfsPendentes` a cada 15 min marca `falhou` o pendente há mais de 1 h, medido por `pdf_pedido_em` (`plano-pdf-job.ts:114,125`; `src/worker/index.ts:226`). Fila `plano-pdf`: 2 novas tentativas, 30 s com backoff, 120 s cada (`src/jobs/queues.ts:25`).
**Duas filas, um handler (Plano 19, R-244).** `publicarPlano` e `pedirNovoPdf` enfileiram só em `plano-pdf-2` (`FILA_DO_PDF_DO_PLANO`, `src/jobs/queues.ts:106`), que só o worker novo registra; o worker novo consome `plano-pdf` e `plano-pdf-2` com o mesmo handler (`FILAS_DO_PDF_DO_PLANO`, `queues.ts:108`; `src/worker/index.ts:207-215`; teste `src/worker/filas-plano-pdf.test.ts`). Motivo: o worker antigo, de pé durante o boot do app novo e na volta atrás, geraria para um plano publicado no app novo um PDF sem dias nem texto livre, marcado `pronto` até a próxima publicação. As duas filas: 2 novas tentativas, 30 s com backoff, 120 s cada (`queues.ts:25,31`). Medição PM-PA9: 50 refeições e 400 itens em 0,66–0,81 s (12 páginas); 5 listas 20 × 30 e 10 conteúdos em 1,7–1,9 s (64 páginas).

Download: o painel chama `signFileUrl(pdf_path)` (`src/app/painel/pacientes/[id]/plano-alimentar/[planId]/pdf-do-plano.tsx`); o portal, `src/app/api/p/plano/pdf/route.ts`.

### 4.4.6 Editor: texto livre, dias da semana e o diálogo de busca (Plano 19, RN-243 a RN-247, US-234 a US-236)

**Modo do plano (RN-243 a RN-245, D15, D16).** `meal_plans.modo` = `calculado` (alimentos e quantidades) ou `livre`
(um texto por refeição, `meals.descricao_livre`, 1 a 2000 caracteres para publicar). No editor, "Como montar o plano"
com "Com alimentos e quantidades" e "Texto livre por refeição"; no livre, a caixa "O que comer" de cada refeição, a
"Distribuição prescrita (opcional)" (proteína, carboidrato e lipídio em %, que somam 100) e somem as caixas "Mostrar
calorias ao paciente" e "Mostrar no PDF os nutrientes escolhidos" e a seção "Nutrientes do paciente". A troca é só no
rascunho, com `confirm` quando há o que perder ("Os alimentos de cada refeição viram texto e saem do plano.
Continuar?" / "O texto das refeições será apagado. Continuar?", `MSG_TEXTO_LIVRE`, `constantes.ts:53`); calculado →
livre usa `itensComoTexto` (§4.4.1), livre → calculado apaga o texto e a distribuição. Rascunho em texto livre aceita
caixa vazia; a publicação, não (§4.4.3). Abaixo do rótulo da observação, do texto livre e da orientação da lista
ligada, "Aparece para o paciente no app." (RN-254, `aria-describedby`).

**Dias da semana (RN-246, D17, D28).** `meals.dias_semana` (0 = domingo … 6 = sábado, ordem crescente, 1 a 7 dias,
padrão os 7). Tudo o que é dia mora em `src/modules/plano-alimentar/dias.ts`, o único lugar de `DiaDaSemana`
(`dias.ts:7`; os lembretes do Plano 17 passaram a importar daqui, §5.3.9):

| Função | O que faz | Onde |
|---|---|---|
| `ORDEM_DIAS`, `DIA_CURTO`, `DIA_EXTENSO`, `TODOS_OS_DIAS` | seg…dom (`[1,2,3,4,5,6,0]`); "seg"…"dom"; "Segunda"…"Domingo" | `dias.ts:10-15` |
| `rotuloDosDias(d)` | Abreviado: "todos os dias", "seg a sex", "sáb e dom" ou a lista "seg, qua e sex" (cartões e legenda do editor; mesma saída do rótulo do Plano 17) | `dias.ts:24` |
| `rotuloDosDiasPorExtenso(d)` | "Todos os dias", "Segunda a sexta", "Sábado e domingo", "Segunda, quarta e sexta" (títulos dos perfis no PDF, no portal e na exportação) | `dias.ts:32` |
| `diaDaSemanaNoFuso(agora, fuso)` | O dia no fuso do consultório (`partesNoFuso`/`diaDaSemana` de `agenda/fuso.ts`, que o plano não edita) | `dias.ts:40` |
| `valeNoDia`, `refeicoesDoDia` | A refeição vale no dia? As refeições do dia | `dias.ts:44,49` |
| `perfisDeDia(refeicoes)` | Os dias com exatamente o mesmo conjunto de refeições, juntos ("Segunda a sexta" + "Sábado e domingo"); plano com tudo nos 7 dias = um perfil só, e as telas ficam como antes | `dias.ts:60` |
| `diasSemRefeicao(refeicoes)` | Os dias sem refeição, para o aviso da publicação | `dias.ts:74` |

No editor (`filtro-dias.tsx:13`): o filtro "Dias" com "Todos" e os 7 dias (botões de alternância com `aria-pressed`) e a
legenda com o total de energia de cada perfil ("{dias}: sem refeições" no dia vazio). Com um dia escolhido, os totais,
o indicador da meta e os nutrientes do paciente são **daquele dia** (`totaisDoDia`); em "Todos" com perfis diferentes,
o painel mostra a tabela dos perfis e "Escolha um dia para ver os detalhes.". A refeição que perde o dia do filtro
fica na tela até o filtro mudar, com "Não vale em {dia}. Sai desta lista quando você trocar o filtro." (texto fora da
spec, `MSG_DIAS.foraDoFiltro`; revisão da Tarefa 7). Os nomes acessíveis levam os dias quando o nome da refeição se
repete ("Horário de Almoço (seg a sex)", "Dias de {refeição}", RNF-232). O guia `plano-alimentar` (v3) ganhou os
passos "Como montar o plano" (`modo-plano`) e "Dias da semana" (`dias-refeicao`).

**Diálogo "Buscar alimento" (D13, US-234; `dialogo-busca.tsx:64`).** O combobox inline continua; dentro de cada
refeição, "Mais opções de busca" abre o `<dialog>` nativo com aquela refeição como destino e três abas (padrão ARIA,
setas do teclado): **Lista** (nome, com filtros "Fonte" — Todas, TACO, USDA (EUA), Meus alimentos — e "Grupo"),
**Nutrientes** (`buscarPorNutriente`: "Nutriente", "Ordem" com "Rico em"/"Pobre em") e **Equivalentes**
(`equivalentes`, "Igualar por"; aberta pelo botão geral fica `aria-disabled` com "Para ver equivalentes, toque em
"Equivalentes" num item do plano."). Cada resultado tem "Ver nutrientes" ("Valores em 100 g", o catálogo inteiro) e
"Adicionar" (o diálogo continua aberto e anuncia "Adicionado a {refeição}."); "Equivalentes de {item}" abre o diálogo
na aba Equivalentes e o escolhido entra como **substituição** do item ("Adicionar como substituição"). Rodapé: "Não
encontrou? Cadastrar meu alimento" em outra aba "(abre em outra aba)". A contagem de resultados é anunciada em
`role="status"`. Textos fora da spec: os rótulos "Nome do alimento", "Nutriente", "Ordem", "Referência: " e "Valores
em 100 g" e a contagem de resultados.

### 4.4.7 Nutrientes do paciente (Plano 19, RN-239, US-233)

Seção "Nutrientes do paciente" do editor (`nutrientes-do-paciente.tsx:33`), só no modo calculado: "Perfil de
referência" (os perfis do consultório, §4.3.7, ou "Sem perfil"), "Escolher nutrientes ({n} de 12)" (até 12 chaves,
`meal_plans.nutrientes_exibidos`; "Escolha até 12 nutrientes.") e a tabela "Nutriente" × total do dia (do dia do
filtro), com perfil "meta {x} ({%})" e "Acima do máximo ({y})" em texto (WCAG 1.4.1); "Ver todos os nutrientes" mostra
o catálogo inteiro. "Mostrar no PDF os nutrientes escolhidos" (`mostrar_micros_pdf`) só tem efeito com "Mostrar
calorias ao paciente" ("Ligue antes "Mostrar calorias ao paciente"."). No publicado, a tabela usa a cópia congelada
(`referencia_congelada` e os micros de cada item); publicado antes do Plano 19 mostra "Micronutrientes não registrados
nesta versão do plano.". Nada disso vai ao app do paciente (RN-240).

### 4.4.8 Congelados no formato novo e `lerCongelados` (Plano 19, RN-237, D10)

Cada `meal_items.nutrientes` publicado depois do deploy tem `{ nome, origem, fonte, fonteVersao, fonteOrigem, kcal,
proteinaG, carboidratoG, lipidioG, fibraG, micros }` (`NutrientesCongelados`, `src/db/schema/plano-alimentar.ts`;
`origem` = o selo, mantido para os leitores antigos). Nenhum plano publicado é reescrito pela migration.

`lerCongelados(n)` (`src/modules/plano-alimentar/congelados.ts:42`) é o **único leitor** de `meal_items.nutrientes`:
aceita o formato antigo (sem `fonte`, a fonte sai de `origem`: `'TACO'` → `taco`, `'Meu alimento'` → `propria`, correto
só porque nenhuma linha `usda` existia enquanto a imagem antiga podia publicar, D29; com o seed da `0160` no ar, a volta atrás nunca vai abaixo do PR do código) e o novo; chave de micro fora do
catálogo e valor que não é número saem; `micros` nulo = plano publicado antes do Plano 19. A mensagem de erro nunca
leva o conteúdo (regra 3). Leitores: `carregar.ts` (editor, PDF, portal e IA Nutri pelo `lerPlanoNaTransacao`),
`portal/lista-compras.ts`, `pacientes/exportacao-job.ts` e `ia/resumo-dados.ts`. A guarda "lerCongelados é o único
leitor de meal_items.nutrientes" (`congelados.test.ts`, Tarefa 10d) quebra se outro arquivo ler `.nutrientes` de
`meal_items` sem passar por ela.

### 4.4.9 Biblioteca: minhas refeições e listas de substituição (Plano 19, RN-250, RN-251, US-237, US-238, D21, D22)

Seis tabelas do consultório, todas `staff_only` e sem gatilho de auditoria (não são dado de paciente):
`referencias_nutrientes` (§4.3.7), `refeicoes_modelo` + `refeicoes_modelo_itens` e `listas_substituicao` +
`listas_substituicao_grupos` + `listas_substituicao_itens` (`src/db/schema/biblioteca-plano.ts`). Telas sem item no
menu (D27): três cartões novos em Configurações ("Perfis de referência", "Minhas refeições", "Listas de substituição",
`src/app/painel/configuracoes/page.tsx:20-22`) e o guia novo `biblioteca-do-plano` (v1, `conteudo.ts:396`).

| Peça | O que faz | Onde |
|---|---|---|
| `salvarComoMinhaRefeicao` | "Salvar como minha refeição" no editor (diálogo "Salvar refeição"): nome 1–60, tipo de `TIPOS_DE_REFEICAO` (`tipos-de-refeicao.ts:5`: "Café da manhã" … "Outra"), horário opcional, itens (até 40) ou texto; a observação **só** com "Incluir a observação" (LGPD art. 6º, III); aviso "Confira o nome e os itens: retire dados do paciente antes de salvar."; até 200 por consultório | `refeicoes-modelo.ts:129` |
| `alterarMinhaRefeicao`, `excluirMinhaRefeicao`, `listarMinhasRefeicoes`, `carregarMinhaRefeicao` | Página `/painel/planos/refeicoes` (filtro por tipo, "Cerca de {kcal} kcal" com os valores atuais) e `/painel/planos/refeicoes/[id]`; excluir não muda planos | `refeicoes-modelo.ts:155,180,222,231` |
| `refeicaoParaPlano(ctx, id, modo, planId, tela)` | "Carregar minha refeição": ids novos, os 7 dias, horário e observação salvos, valores atuais; num plano livre os itens viram texto (`itensComoTexto`); refeição em texto livre num plano calculado → "Esta refeição é em texto livre: carregue-a num plano em texto livre." O editor grava pelo salvamento de sempre. BB-17: trava o plano de destino, recusa o que não cabe (`tela`) e, se a refeição salva tem `com_apoio_ia`, marca o plano na mesma transação (`marcaIa`: o editor mostra "Criado com apoio de IA" na hora) | `refeicoes-modelo.ts` |
| `salvarLista`, `excluirLista`, `listarListas`, `carregarLista` | `/painel/planos/listas` e `/painel/planos/listas/[id]` (`novo` = "Nova lista"): nome 1–80 único ("Já existe uma lista com este nome."), orientação até 1000, até 20 grupos (nome 1–60) × 30 itens (quantidade 0,1–5000 g, medida caseira opcional), até 100 listas; "Sugerir equivalentes" usa o primeiro item do grupo (RN-242) | `listas.ts:99,132,139,154` |
| `alimentosInvisiveis`, `travarConsultorio` | RN-258: a FK `food_id` (RESTRICT) não passa pela RLS, então cada alimento é conferido **visível** antes de gravar; os limites por consultório contam com o tenant travado `FOR NO KEY UPDATE` (nunca `FOR UPDATE`: o KEY SHARE das FKs) | `biblioteca.ts:26,38` |

### 4.4.10 Ligado ao plano: listas, receitas e materiais (Plano 19, RN-252, RN-253, RN-256, US-239, D23, D24)

Seção "Ligado ao plano" do editor (`ligado-ao-plano.tsx:36`, actions em `ligados-actions.ts`), só no rascunho (de
paciente ou modelo), com o plano travado (os limites de 5 listas e 10 conteúdos sem TOCTOU; a publicação nunca vê a
ligação pela metade):

| Função | O que faz | Onde |
|---|---|---|
| `ligarLista` | "Ligar lista de substituição": grava em `plano_listas_substituicao` uma **cópia** (grupos e itens com nome, gramas, medida, fonte, `fonteVersao`, `fonteOrigem` e valores por 100 g); a mesma lista de novo devolve a cópia que já está; a 6ª → "O plano pode ter até 5 listas e 10 receitas ou materiais." | `ligados.ts:159` |
| `atualizarDaBiblioteca` | Troca a cópia pela lista de hoje; some se a lista de origem foi excluída ("A lista de origem foi excluída.") | `ligados.ts:185` |
| `ligarConteudo` / `desligarConteudo` | Receita, orientação ou vídeo em qualquer situação, com o título copiado; o editor mostra "Publicado", "Não publicado — o paciente não vê" ou "{título} (excluído)" | `ligados.ts:221,252` |
| `lerCopiaDaLista` | O formato de `conteudo` conferido na leitura (zod; chave de fora não sai) | `ligados.ts:57` |
| `ligadosNaTransacao` | Listas e conteúdos do plano, lidos na transação de `lerPlanoNaTransacao` | `ligados.ts:82` |

Cada lista mostra "Cópia de {data}. Mudanças na biblioteca não alteram este plano." Sucessos anunciados em
`role="status"` ("Lista ligada.", "Lista atualizada da biblioteca.", "Receita ou material ligado.", textos fora da
spec). As escritas são auditadas pelo gatilho (entidade `plano_alimentar`). O paciente vê o que está ligado ao plano
**publicado** ([§5.5.15](05-agenda-portal-conteudo.md#5515-plano-por-dia-e-ligado-ao-seu-plano-plano-19)); o conteúdo
fora da audiência abre pela exceção ampliada da RN-12
([§5.6.5](05-agenda-portal-conteudo.md#565-audiência-no-banco-rn-12-p07-d2)). Excluir um conteúdo ligado anula
`content_id` pela FK `SET NULL`, e o gatilho grava "alterar Plano alimentar" no Histórico de acessos de cada paciente
com o conteúdo ligado, inclusive em plano publicado (aceito, como a RN-238 registrou para o perfil; divergência #19).

---

### 4.4.11 A tela do editor (31/12/2026, opção A)

Desenho: `docs/superpowers/specs/2026-12-31-nutrideby-tela-do-plano-design.md`. Só apresentação: cálculo, salvamento, publicação e
banco não mudaram. Vale para o plano do paciente e para o modelo (`/painel/planos/modelos/[id]`, sem "Ver como paciente").

| Peça (`src/app/painel/planos/editor/`) | O que faz |
|---|---|
| `editor-plano.tsx` | O alto do plano (`cabecalho`, `origem`, `acoes`, `maisAcoes`), "Configurar", as refeições, o resumo ao lado (`aside` "Resumo do dia") e a barra do total abaixo de 1024 px (`data-barra-do-total`) |
| `refeicao.tsx` | O cartão da refeição (o `h2` é o botão que abre), a linha do alimento em colunas e os painéis "Nome, horário e dias", "Receita" e "Observação" |
| `aberturas.ts` | As regras de abrir, sem React: uma refeição por vez abaixo de 1024 px, onde fica cada campo (`ondeFicaOCampo`) e o que tem erro e por isso fica aberto (`refeicaoComErro`, `itemComErro`) |
| `menu-suspenso.tsx` | O "⋯": botão com `aria-expanded` e painel (não é `role="menu"`, pode ter campo); Esc devolve o foco |
| `previa-do-paciente.tsx` | "Ver como paciente": o estado da tela com a ordem, os textos e a regra das calorias do app; não chama o servidor |

- O que está fechado continua montado (`hidden`), salvo o painel do "⋯" e as substituições recolhidas ("Ver N substituições").
- O link do erro da publicação (`botao-publicar.tsx`) dispara `EVENTO_MOSTRAR_CAMPO` com o id do campo; a âncora `#<id>` faz o
  mesmo. O editor abre a configuração, ou a refeição e o painel, volta o filtro de dias para "Todos" se preciso e leva o foco.
- Campo novo da refeição com erro do servidor entra em `PAINEL_DO_CAMPO` (`aberturas.ts`) e em `campo-do-erro.ts`.
- Mudou o que o paciente vê na refeição (`refeicao-detalhe.tsx`)? A prévia tem o próprio desenho: mude `previa-do-paciente.tsx`.
- E2E: os caminhos (abrir configuração, refeição, painel e menus) estão em `e2e/editor-plano.ts`.

## 4.4b Início em registro de cartões e busca do painel (Plano 28)

- **Registro de cartões do Início (RN-583, RN-584).** `src/modules/inicio/cartoes.ts` lista `CARTOES_DO_INICIO`; cada item tem `id`, `papeis`, `aparece` e `ler`. `lerInicio` (`src/modules/agenda/inicio.ts`) abre uma transação só, garante os locais iniciais (Plano 23), lê os avisos (WhatsApp, cota) e percorre o registro em sequência; devolve `{ whatsapp, cota, cartoes: { id, dados }[] }`. Um `ler` que lança derruba o Início (RN-586). O componente de cada cartão está em `src/app/painel/inicio/<id>.tsx` e o `MAPA_DE_CARTOES` (`mapa.tsx`) liga `id` a componente; `cartoes.test.ts` confere que os dois têm os mesmos ids e que cada `guia` aparece no `.tsx`. Cartão novo = uma linha no registro, um componente e uma linha no mapa.
- **Cartões "Tarefas de hoje" e "Mensagens" (T10c, RN-585).** Entram no registro depois dos cartões do Plano 23 e antes de `opinioes-novas`, com os componentes `tarefas.tsx` e `mensagens.tsx`. O `ler` de cada um usa a variante `(tx)` do plano dono, para o `lerInicio` continuar com uma transação só: `tarefasDoInicioNaTransacao(tx, fuso, agora)` (Plano 29, já existia; o `ler` descarta o `itens` e devolve só `{ atrasadas, hoje }`, e `null` com os dois em zero) e `contadorDeMensagensNaTransacao(tx)` (Plano 25, criada na T10c em `src/modules/mensagens/caixa.ts`; `contadorDeMensagens(ctx)` passou a chamá-la; mais `haConversaLiberadaNaTransacao(tx)`, um booleano). "Mensagens" aparece com mensagem não lida ou com conversa liberada para algum paciente (neste caso mostra "Nenhuma conversa com mensagem não lida"). Textos em `MSG_INICIO_OUTROS` (`src/modules/inicio/textos.ts`). Nenhum nome, texto de mensagem nem título de tarefa chega ao cartão; sem `auditRead`. Testes em `cartoes.test.ts`.
- **Cartão "Opiniões novas" (T8, RN-584, SP-D77).** `contarOpinioesNovasNaTransacao(tx)` (`src/modules/site/opinioes.ts`) devolve a contagem das opiniões `nova` e `null` com zero (o cartão nem monta); o cartão aparece **com o pedido de opinião ligado ou não** (a opinião pode ter chegado antes de a chave ser desligada), por isso o `ler` não lê `site_profissional` e `RecursosLigados` continua só com `documentos`. Componente `opinioes-novas.tsx`, link "Ver opiniões" para `/painel/site/opinioes`, com "1 opinião para ler" ou "{n} opiniões para ler". Sem `auditRead`.
- **Auditoria do Início (SP-D62, RN-586).** O `lerInicio` mantém o `auditarDiarioUmaVezNoDia` da "Próxima consulta" (`src/modules/agenda/inicio-dia.ts`: a contagem do diário de um paciente nomeado é leitura de saúde, regra 8; decisão do dono de 04/10/2026, uma vez por paciente por dia). Os cartões novos (Tarefas, Mensagens, Opiniões novas) não gravam `audit_log`: o teste confere a linha `diario` de hoje e mais nenhuma. Quem escrever um cartão que lê dado de paciente nomeado grava o `auditRead` dentro do `ler`.
- **Custo (CS-564, R-568).** Um `ler` por cartão, contagens simples, em sequência na transação única; o cenário de carga "Início com todos os cartões ligados" mede o `/painel` com p95 ≤ 800 ms ([§6.6](06-worker-seguranca-operacao.md#66-teste-de-carga-k6)). A busca (CS-565) tem o cenário "busca com 3.000 pacientes" com p95 ≤ 300 ms; se passar, o índice trigram sobre a expressão de `pacientesDaBusca` vira migration de um plano seguinte (SP-D33), registrado no backlog.
- **Busca do cabeçalho (RN-588 a RN-595).** `src/modules/busca/` (`busca.ts`, `telas.ts`, `textos.ts`) lê pacientes, telas, conteúdos e modelos numa transação só, sem gravar leitura no Histórico de acessos. A rota `GET /api/painel/busca?q=` (limite 5 por grupo) e a página `/painel/busca?q=` (limite 20) usam `textoDaBusca`; o `<title>` é fixo, sem o termo. O campo (`busca-cabecalho.tsx`, lógica pura em `busca-logica.ts`) é um combobox da ARIA 1.2 com espera de 250 ms, `AbortController`, região viva sempre montada e atalho só Ctrl+K / Cmd+K (SP-D52). Aparece com o DPA em dia na sessão `nutri` e, desde a T10b, na `recepcao` (só pacientes e as telas dela; [§3.7](03-autenticacao-e-acesso.md#37-guardas-por-papel) e [§5.15.1](05-agenda-portal-conteudo.md)). Guia `boas-vindas` na versão 8, com o passo `busca`; `/painel/busca` está em `SEM_AJUDA`.

- **Telas e modelos novos na busca (T10d).** O catálogo (`telas.ts`) ganhou "Imprimir agenda", "Nova conversa", "Prévia do site" e as abas dos Relatórios (atendimentos, planos alimentares, agenda, receitas, ranking; a recepção acha só a da agenda e, com o Financeiro, a de receitas, como `secoesPermitidas`). `FONTES_DE_MODELOS` ganhou cinco fontes, todas só com `nome`/`titulo` e link, sem linha de paciente e sem `auditRead`: modelo de solicitação de exames, modelo de prescrição, item salvo de prescrição, questionário (`anamnesis_templates` com `finalidade = 'questionario'`, sem arquivado, link `/painel/questionarios/{id}`; o de anamnese continua só com `finalidade = 'anamnese'`) e modelo de metas (sem arquivado). A guarda de página de `telas.test.ts` (`paginasDoPainel`) exige que toda `page.tsx` estática de `src/app/painel` esteja no catálogo ou em `FORA_DA_BUSCA`, salvo as de criação (`/novo`, `/nova`): tela ou aba nova que ninguém decidiu quebra o teste. Ainda não estão na `main` e ficam para o rebase dos planos donos: as telas e fontes do 19 (refeições, listas, referências), do 21 (avaliação física) e os "Formulários" do 29.

## 4.5 Jobs do worker deste capítulo

Filas usadas pelos módulos deste capítulo: `monitor-backup`, `monitor-disco`, `retencao-lgpd`, `exclusao-atendida`,
`exportacao-paciente`, `expirar-exportacao`, `plano-pdf`, `plano-pdf-2` (Plano 19, §4.4.5), `expirar-plano-pdf`, `refazer-plano-pdf` (BB-17, §10.13.4), `limpar-tmp` e, desde o Plano 27,
`questionarios-automaticos` (`src/jobs/queues.ts`, `src/worker/index.ts`). Gatilho, função, novas tentativas, expiração e payload de cada uma
estão na tabela única de [§6.2.3 Filas](06-worker-seguranca-operacao.md#623-filas). Todas as agendas em `America/Sao_Paulo`.

---

## 4.6 Como estender com segurança

| Tarefa | Passos obrigatórios |
|---|---|
| Nova tabela clínica com `patient_id` | `pnpm db:generate`; migration custom com `app_enable_tenant_rls`, `app_enable_patient_rls` e `app_enable_audit('<tabela>', '<entidade>')`; FK composta `(tenant_id, patient_id) → patients`; entrada em `FABRICAS` de `test/isolamento.test.ts`; `auditRead` em toda leitura que devolve o dado; incluir em `montarDados` (exportação) e, se tiver arquivo, em `anexosDoPaciente` (anonimização). Regras 2, 8 e 9 do CLAUDE.md |
| Tabela que o paciente nunca vê | Também `app_enable_staff_only` e `STAFF_ONLY` em `src/db/rls-guard.ts`; nunca incluir na exportação |
| Escrita no prontuário | Começar por `carregarPacienteParaEscrita` (bloqueado vira só leitura) |
| Nova fórmula | Função pura em `formulas.ts`, sem arredondar; arredondar só na exibição com `kcal`; acrescentar o caso de teste do Apêndice A em `formulas.test.ts` |
| Mudar o cálculo do plano | Só em `calculo.ts` (editor, servidor e PDF compartilham; `calculo-grafo.test.ts` barra banco e React); o plano publicado lê `nutrientes` congelados, só por `lerCongelados` (§4.4.8) |
| Novo campo do plano | Validar em `validar` de `rascunho.ts`, comparar em `iguais`, copiar em `copiarConteudo` (refeição/itens/ligações) ou `cabecalhoDaCopia` (cabeçalho: "Editar", `salvarComoModelo`, `criarDeModelo`) e exportar em `planosParaExportacao`; se o portal mostra, acrescentar à projeção fechada de `planoDoPaciente` e ao teste das chaves (RN-240) |
| Novo leitor do dia da semana | Usar `dias.ts` (`valeNoDia`, `refeicoesDoDia`, `perfisDeDia`, `totaisDoDia`) com o dia no fuso do consultório (`diaDaSemanaNoFuso`); total do dia sempre por perfil, nunca a soma de todas as refeições (RN-247, R-236) |
| Nova fonte de alimento ou carga de tabela pública | Valor em `FONTES_DE_ALIMENTO` e `FONTES` (`fontes.ts`); dados só por migration com o molde NO FORCE/FORCE da `0042`, **nunca** política de escrita em `foods` com `tenant_id` nulo; contagem por `fonte` em `migrate-owner.test.ts`; conferir `FONTES_DA_IA` (RN-116/RN-234) e o rótulo dos leitores antigos (§6.8.1) |
| Nova chave de micronutriente | Entrada em `NUTRIENTES` (`nutrientes.ts`) com teste; `CAMPOS_MICRO` da TACO não muda (hash da INT-04) |
| Nova tabela da biblioteca do consultório | `app_enable_tenant_rls` + `app_enable_staff_only` e `STAFF_ONLY`; `food_id` conferido visível (`alimentosInvisiveis`); limite por consultório com `travarConsultorio` (`FOR NO KEY UPDATE`) |
| Ampliar medidas IBGE (E-08) | Editar `seeds/medidas-ibge.csv` e gerar migration nova com `pnpm seed:medidas` |
| Seção nova no Início da ficha (Plano 18, D14) | Um arquivo em `src/modules/ficha/secoes/` e **uma** linha no fim de `SECOES_DA_FICHA`; rótulos genéricos, sem conteúdo clínico; nunca `auditRead` no arquivo (dado auditado: `leitura: { entidade }`, gravado por `inicio.ts`); `disponivel` monótona no total; imports só da lista fechada de `registro.test.ts`. Passo a passo na [§4.2.10](#4210-ficha-do-paciente-início-perfil-cabeçalho-e-registro-de-seções-plano-18-pr-1) |
| Campo novo no cadastro do paciente (Plano 18) | Dado do titular que não precisa ir ao público nem aos fluxos sem login vai em `patient_cadastro` (nunca em `patients`, que o contexto `publico` e o paciente sem login leem); a regra entra em `validarCadastro` **e** no CHECK (uma fonte: `cadastro-textos.ts`), o rótulo em `MSG_CADASTRO`, e a decisão de exportação, anonimização e IA no mapa de `colunas-decididas.test.ts`. Ler o valor só no Perfil (`cadastroDoPaciente`, com `auditRead`); a lista e o Início, só presença ou o nome social por projeção ([§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)) |
| Leitura ou escrita nova da nota ou das versões do exame (Plano 22) | Só em `src/modules/exames/` (`detalhe.ts`, `edicao.ts`, `interpretacao.ts`) ou na exportação, nunca em `src/modules/pacientes/exames.ts` nem em arquivo que `src/modules/ia/**` alcance (guarda de grafo e de texto `src/modules/exames/guardas.test.ts`, RN-399, [§10.15](10-ia.md#1015-exames-do-consultório-fora-da-ia-plano-22-rn-399)); `exigirNutri(ctx)` antes da transação (as tabelas são `staff_only`); leitura pelos **dois** ids (exame e paciente) e `auditRead` só quando devolve linha; escrita com `carregarPacienteParaEscrita` → exame `FOR NO KEY UPDATE` → INSERT (nunca UPDATE: só de inclusão) |

---

## 4.7 Avaliação física (Plano 21, PRs 1 e 2)

O Plano 21 transforma a aba Antropometria numa avaliação física completa: fase da vida, 20 circunferências com lado,
diâmetros ósseos, altura do joelho, composição corporal por **um método por avaliação** (dobras com 6 protocolos,
bioimpedância digitada ou Weltman), medidas estimadas, observação, edição com versão e justificativa, fotos e anexos, e a
Evolução por grupo e por fase. Entra em três PRs: o **PR 1** (fundação: banco, listas fechadas do app e da IA, passo da
anonimização; Tarefas 1a–1c), o **PR 2** (fórmulas, serviço, telas, arquivos, Evolução, exportação e PDF; Tarefas 2–8,
sem migration) e o PR 3 (gasto energético, Tarefas 9–12, ainda não feito). Spec:
`docs/superpowers/specs/2026-11-17-nutridebby-21-avaliacao-fisica-design.md`; plano:
`docs/superpowers/plans/2026-11-17-nutridebby-21-avaliacao-fisica.md`; as decisões são as **AF-Dxx** da spec. Banco,
gatilhos e migrations na [§2.5.15](02-banco-de-dados.md#2515-avaliação-física-avaliacao-fisicats-plano-21); a volta atrás
na [§6.8.1](06-worker-seguranca-operacao.md#681-roteiro-de-volta-atrás); arquivos e anonimização na
[§6.12](06-worker-seguranca-operacao.md#612-arquivos-e-anonimização-da-avaliação-física-plano-21).

| Arquivo (`src/modules/pacientes/`) | Papel |
|---|---|
| `antropometria-constantes.ts` | Sem import. Fonte única dos ids e rótulos: `GRUPOS_DE_CIRCUNFERENCIA` e `rotuloDaCircunferencia` (os 20 ids, `braco_relaxado_d`…), `CIRCUNFERENCIAS_LEGADAS` (`braco`, `coxa`, `panturrilha`, só de leitura) e `SUCESSORA_DA_LEGADA`, `CIRCUNFERENCIAS_DO_APP` e `CIRCUNFERENCIAS_DA_IA` (`:87`, `:90`), `CHAVES_DE_DIAMETRO`, `CHAVES_WELTMAN`, `CAMPOS_BIA`, `POSICOES_DE_FOTO`, `FASES`, `METODOS`, `COLUNAS_DA_VERSAO` (`:443`) e os textos `MSG_ANTROPO` |
| `formulas-composicao.ts` | Puro. `DOBRAS` (9), `PROTOCOLOS` (`:58`), `WELTMAN` (`:133`), `FRACIONAMENTO` (`:142`), `calcularComposicao` (`:298`, com o portão), `avisosDePopulacao`, `rotuloDoProtocolo`, `mlg`, `fracionamento`; `siri`, `densidadeJP` e `calcularGordura` vieram de `formulas.ts`, que os reexporta |
| `ferramentas-avaliacao.ts` | Puro. `metodoDaAvaliacao`, `faseDaAvaliacao`, `fasePadrao` (`:35-57`); `REFERENCIAS` (`:68`) e as ferramentas: `classificarImc`, `rcq`, `faixaDePesoPeloImc`, `superficieCorporal`, `estimarAlturaChumlea`, `estimarPesoChumlea`, `gestacao` |
| `antropometria.ts` | Serviço: `entradaDoFormulario`, `registrarAntropometria`, `editarAntropometria`, `lerAvaliacoes`, `listarAntropometrias`, `avaliacoesComArquivos`, `excluirAntropometria`, `avaliacaoDetalhada`, `versoesDaAvaliacao` |
| `avaliacao-arquivos.ts` | Fotos e anexos: inclusão, leitura, comparação, abertura, exclusão e os passos da anonimização |
| `evolucao-regras.ts`, `evolucao.ts` | Séries puras (portal e Jornada) e a leitura do painel (§4.2.7) |
| `src/modules/portal/avaliacoes.ts` | `avaliacoesParaOPortalNaTransacao`: a única leitura de `anthropometry` do portal e da Jornada |
| `src/lib/semaforo.ts` | `criarSemaforo`: no máximo N ao mesmo tempo por processo, espera limitada (AF-D65) |

Os arquivos puros só importam `@/lib/numero`, `./datas` e os outros puros (nunca `./formulas`, que só reexporta, nem
módulo de servidor): o formulário `'use client'` calcula a prévia com as mesmas funções do servidor (RNF-334).

### 4.7.1 Método, fase e a linha legada (RN-333, RN-338, RN-341)

- `metodo_composicao` (`nenhum`, `dobras`, `bioimpedancia`, `weltman`) e `fase` (`adulto`, `idoso`, `gestante`) são
  gravados juntos pelo serviço novo; nulos = linha anterior ao Plano 21 (sem *backfill*). **Todo leitor** decide por
  `metodoDaAvaliacao(row)` (o gravado vence; nulo → `dobras` com `jp3`/`jp7`, senão `nenhum`) e
  `faseDaAvaliacao(row, nascimento)` (a gravada vence; nula → `idoso` com 60 anos ou mais na data, senão `adulto`)
  (`ferramentas-avaliacao.ts:35`, `:45`). Comparar o valor cru só em `ferramentas-avaliacao.ts` e na gravação
  (`antropometria.ts`): a guarda "RN-338" de `avaliacao-guardas.test.ts` quebra o CI.
- Um método por avaliação: só os dados do método escolhido são gravados, os outros vão vazios (`montarValores`,
  `antropometria.ts`; os CHECKs `anthropometry_so_*` repetem no banco). A gestante aceita só `nenhum` ou
  `bioimpedancia` (`anthropometry_gestante_metodo`, AF-D47) e exige sexo `F` no cadastro, idade gestacional (7 a 300 dias;
  na tela, semanas e dias) e peso antes da gestação (30 a 300 kg).
- Fase vazia no formulário = `fasePadrao(nascimento, data)`. Sexo das fórmulas = `patients.sexo` (C-331), nunca a
  identidade de gênero.
- Formato antigo do formulário (sem `metodo`): `entradaDoFormulario` deriva `dobras` de `jp3`/`jp7` e `nenhum` do resto.
- Circunferências legadas (RN-331): só existem na linha antiga; numa avaliação nova são recusadas; na edição, o lado
  escolhido move o valor para a sucessora (`braco` → `braco_relaxado_<lado>`) ou "Não sei" o mantém como medida antiga.
  Lado já ocupado → "O lado {lado} já tem {medida}. Apague um dos valores." (`MSG_ANTROPO.legadoLadoOcupado`).

### 4.7.2 Fórmulas, ferramentas e o portão (AF-D34, C-332, RN-339, RN-340, RN-356)

**Portão por fórmula.** Cada protocolo, o Weltman, o fracionamento e cada ferramenta têm `id`, `versao` e `validada`.
Nasceram `validada: true` só os do Apêndice A do MVP: **Jackson e Pollock 3 e 7 dobras** (com Siri). Em **13/12/2026** o dono
informou que a clínica da Debby está de acordo com as fórmulas (a conferência clínica P-08, AF-P1, foi dada) e, depois de
conferir os coeficientes contra a referência (o aval clínico não substitui o coeficiente digitado errado), foram ligados:
**Guedes 3, Durnin e Womersley 4, Faulkner 4, Weltman** e as ferramentas **imc_oms, imc_lipschitz, rcq_oms, faixa_peso e
mosteller**, cada um com o exemplo em `formulas-portao.test.ts` (nenhum artigo traz exemplo resolvido: os casos são derivados
da equação publicada, calculados à mão, e o comentário diz isso). Seguem `validada: false`, com a evidência abaixo:
**Petroski 4** (a equação da mulher do código, com peso e altura, diverge das reproduções publicadas, que trazem
`D = 1,19547130 − 0,07513507·log10(Σ) − 0,00041072·idade` para axilar média, supra-ilíaca, coxa e panturrilha medial; a do
homem confere); o **fracionamento** (Von Döbeln/Rocha e Würch sem fonte aberta conferida); **chumlea_altura** e **chumlea_peso**
(coeficientes do peso e do homem na altura conferem em reproduções, mas a equação da mulher da altura não foi achada e o lado
medido diverge: o código usa o esquerdo e uma reprodução diz direito); e **ganho_gestacional** (só a faixa de baixo peso, 9,7 a
12,2 kg, foi confirmada). Na conferência do Durnin e Womersley achou-se a faixa "< 17 anos" da tabela, que faltava: foi
acrescentada (até 16 anos, `c` e `m` próprios). Item desligado não aparece na tela e o servidor o recusa
(`calcularComposicao` → "Protocolo indisponível."). Hoje, portanto, a tela oferece os métodos Nenhum, Dobras (JP 3, JP 7,
Guedes, Durnin e Faulkner), Weltman e Bioimpedância, e o detalhe mostra classificação do IMC, RCQ, faixa de peso e superfície
corporal; não mostra fracionamento, estimativas de Chumlea nem a faixa de ganho da gestação (o bloco da gestação sem a faixa
total aparece, porque `imc_oms` está ligada).

Ligar um item = PR de uma linha (`validada: true`) **mais** o exemplo do artigo, com a fonte no comentário, em
`formulas-portao.test.ts` (chave `<lista>/<id>`; a guarda "portão por fórmula (CS-331)" falha com o id se faltar).
Mudar um coeficiente = `versao` nova: a avaliação grava `versao_formulas` (a do protocolo ou do Weltman usado; 1 quando o
método não calcula) e `editarAntropometria` devolve `recalculadoComVersao` quando o %G recalculado sai de outra versão.
O aviso de população ("Fora da população em que a fórmula foi criada ({população}).", `avisosDePopulacao`) nunca bloqueia.

**Precisão do IMC (RN-339).** A classificação usa o IMC com a mesma precisão que a tela mostra: 2 casas no formulário e no detalhe (a coluna `imc` também tem 2), então 27,04 é "Sobrepeso" no Lipschitz e 24,96 segue "Eutrofia" na OMS; o IMC pré-gestacional aparece e classifica com 1 casa (`imcDaTela`, `ferramentas-avaliacao.ts`). A spec (US-335) não fixa a precisão.
**RCQ só para adultos.** Os cortes da OMS (2008) valem para adultos: `rcq(cintura, quadril, sexo, { fase, idade })` devolve `null` (indisponível, como o IMC e a faixa de peso da gestante) para gestante ou idade menor que 18 anos.

| Protocolo (`PROTOCOLOS`) | Dobras (homem / mulher) | Densidade | `validada` |
|---|---|---|---|
| `jp3` | peitoral, abdominal, coxa / tríceps, supra-ilíaca, coxa | sim | `true` |
| `jp7` | as 7 (peitoral, axilar média, tríceps, subescapular, abdominal, supra-ilíaca, coxa) | sim | `true` |
| `guedes3` | tríceps, abdominal, supra-ilíaca / subescapular, supra-ilíaca, coxa | sim (log10) | `true` (P-08, 13/12/2026) |
| `durnin4` | bíceps, tríceps, subescapular, supra-ilíaca (os dois) | sim (por faixa de idade) | `true` (P-08, 13/12/2026) |
| `faulkner4` | tríceps, subescapular, abdominal, supra-ilíaca (os dois) | **não** (CHECK `anthropometry_faulkner_sem_densidade`) | `true` (P-08, 13/12/2026) |
| `petroski4` | tríceps, subescapular, supra-ilíaca, panturrilha medial / axilar média, supra-ilíaca, coxa, panturrilha medial (revisão da T2, F1: dobras e coeficientes da mesma variante) | sim (com peso e altura) | `false` |

Weltman (US-334; ligado na P-08, 13/12/2026): média de dois sítios abdominais (`abdome_1`, `abdome_2`, 30 a 250 cm, os dois obrigatórios), sem
densidade; precisa só do sexo. Bioimpedância (US-333): os valores do equipamento, digitados (`CAMPOS_BIA`: percentuais
0–100, massas de 0 até o peso, gordura visceral 1–59 como nível do equipamento, idade metabólica 10–120, equipamento 2–60
caracteres, jejum); o `perc_gordura` do equipamento também vai para a coluna `perc_gordura` (`anthropometry_bia_com_gordura`);
soma das massas com diferença acima de 1 kg dá aviso, sem bloquear (RN-335). Sem sexo ou nascimento no cadastro, as
medidas são salvas sem %G, com o aviso `MSG_CADASTRO_INCOMPLETO`; na avaliação nova, Dobras e Weltman ficam desabilitados
com o motivo (revisão da T5, T5-01); na edição de uma linha antiga com protocolo, o protocolo gravado vai num campo oculto e
o %G e a densidade ficam nulos (decisão registrada: o número antigo segue em "Versões anteriores").

**Estimativa não é conduta (C-333, RN-339).** Classificação, RCQ, faixa de peso, superfície corporal, fracionamento e a
faixa de ganho da gestação são calculados **na leitura**, só no painel, "segundo {referência}", nunca gravados, nunca no
PDF do prontuário, no app ou na IA. `textos-avaliacao.test.ts` recusa em `MSG_ANTROPO` "diagnóstico", "peso ideal",
"recomendado", "meta", "risco aumentado" sozinho e imperativo de conduta ("use só"). Por isso o aviso de Chumlea é
factual e por estimativa: "Estimativa de Chumlea ({ano}), criada com {população}, para quando não for possível medir."
(`MSG_ANTROPO.avisoChumlea`, `antropometria-constantes.ts:228`; altura 1985, pessoas de 60 a 90 anos; peso 1988, pessoas de
65 a 104 anos, `POPULACAO_CHUMLEA`, `ferramentas-avaliacao.ts:206`). A faixa de ganho total na gestação cita
"Surita et al. (2023)" (`MSG_ANTROPO.faixaDeGanho`; id `ganho_gestacional`, `REFERENCIAS`), não Kac et al. (2021), cujas curvas
não são recomendação de ganho (revisão de normas da T3, N-01).

**Medida estimada (RN-340).** Altura e peso estimados entram nos campos da avaliação com `altura_estimada`/`peso_estimado`
e aparecem com "(estimado)" no painel: lista, detalhe, cabeçalho da ficha (`linhaDoCabecalho`,
`src/modules/ficha/cabecalho.ts:81`, que também diz o método do %G: "gordura 28,1% (dobras)"), Evolução (ponto marcado),
PDF do prontuário (peso e altura) e exportação. O app e a IA nunca recebem peso, altura nem IMC dessa avaliação (§4.7.6).

### 4.7.3 Serviço: registrar, editar com versão, excluir, detalhe e versões (RN-342, RN-343, RN-350, RN-368)

| Função | O que faz | Onde |
|---|---|---|
| `registrarAntropometria(ctx, tenant, patientId, input)` | Valida tudo antes (nenhum erro = nada salvo); trava o paciente (`carregarPacienteParaEscrita`); confere o atendimento; `montarValores` aplica nascimento, sexo, fase, legados e o %G pelo método; grava. Devolve `aviso` (cadastro incompleto, dobras faltando) e `avisos` (população, soma das massas) | `antropometria.ts:555` |
| `editarAntropometria(ctx, tenant, patientId, id, input & { justificativa, updatedAt })` | Só sessão `nutri` com usuária. Justificativa de 5 a 500 caracteres, sem NUL. Travas da RN-368: paciente → avaliação (`FOR UPDATE`, filtrada pelo paciente) → versão. O `updatedAt` do formulário é conferido em TS contra a linha travada ("Esta avaliação foi alterada por outra pessoa ou em outra aba…"). "Nada foi alterado." compara a linha gravada (método e fase pelos helpers) com a nova. Grava a versão `max + 1` com o OLD de `COLUNAS_DA_VERSAO` e só então o UPDATE (o gatilho exige a versão, §2.5.12); `consultation_id` e `created_at` não mudam | `antropometria.ts:612` |
| `lerAvaliacoes(tx, patientId)` / `listarAntropometrias` | Da mais recente para a mais antiga; `auditRead` (`antropometria`) quando há linha. Só o serviço, a Evolução do painel e as telas do painel as importam (guarda RN-345 / AF-D74) | `antropometria.ts:684`, `:695` |
| `avaliacoesComArquivos(ctx, patientId)` | A lista da aba numa transação: as avaliações (auditadas) e as contagens de fotos e anexos de todas (`arquivosPorAvaliacao`, uma consulta) | `antropometria.ts:704` |
| `excluirAntropometria(ctx, patientId, id)` | Trava paciente → avaliação. Sem arquivo, DELETE direto (as versões saem pela cascata). Com arquivos, cada um sai no seu `apagarArquivo` (FK `NO ACTION`), com a linha no `naMesmaTransacao` depois de retravar paciente e avaliação (`travarParaExcluir`), e a avaliação sai no `naMesmaTransacao` do último, conferido que não sobrou ponteiro (molde do `excluirConteudo`). Um arquivo incluído no meio faz mais uma volta (até 3). O bloqueio no meio sobe como `PacienteBloqueadoError`: a action volta com `?erro=bloqueado` e a mensagem no `role="alert"` (revisão da T6, T6-01) | `antropometria.ts:722` |
| `avaliacaoDetalhada(ctx, patientId, id)` | Detalhe e edição: só a avaliação do paciente da URL (outro paciente → `null`, 404 sem `auditRead`); método e fase pelos helpers, sexo do cadastro, idade na data, número de versões e a lista "Fotos e anexos" (sem URL); `auditRead` (`antropometria`, com o id) | `antropometria.ts:784` |
| `versoesDaAvaliacao(ctx, patientId, id)` | "Versões anteriores": a data da avaliação e as versões, da mais recente para a mais antiga, com quem alterou (`nomesDosAtores`, `src/modules/plataforma/audit.ts:217`, fora da transação; "Usuário removido" sem conta), a justificativa e os campos que mudaram da versão N para a N+1 (ou a linha atual), com método e fase normalizados pelos helpers dos dois lados (revisão da T4, T4-01). `auditRead` (`antropometria_versoes`) mesmo sem versões | `antropometria.ts:909` |

As funções de versões, de arquivos e da lista conferem `ctx.role === 'nutri'` antes de abrir a transação: numa sessão de
paciente o `staff_only` devolveria vazio em silêncio (`assertNutri`). Erros por campo só com os textos de `MSG_ANTROPO`,
nunca o valor digitado (regra 3, RN-369; `avaliacao-log.test.ts`).

### 4.7.4 Fotos e anexos (RN-347 a RN-350, AF-D18, AF-D65, AF-D66)

| Peça | O que faz | Onde |
|---|---|---|
| `POST /api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos` | Multipart (`arquivo`, `tipo` = `foto`/`anexo`/`laudo_equipamento`, `posicao`, `concordou`). Mesma origem antes da sessão; ids fora do formato → 404 sem banco; `content-length` acima de 15 MB + 64 KB → 413 antes de ler; vaga no semáforo de 2 conversões por processo (espera até 10 s, senão 503 "Muitos envios ao mesmo tempo. Tente de novo em instantes."); leitura limitada (`lerCorpoLimitado`, 60 s → 408). Respostas: 200 · 400 · 401 · 403 · 404 · 408 · 409 (bloqueado) · 413 · 415 · 503 · 507 (cota), sempre `no-store`. O nome do arquivo enviado não é lido | `src/app/api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos/route.ts:34` |
| `incluirArquivoDaAvaliacao` | Converte **fora** da transação: o tipo pelo conteúdo; foto JPEG ou PNG → JPEG sem metadados (EXIF, GPS, ICC; `rotate()` antes), lado maior 2.000 px, qualidade 80, 40 MP no máximo; anexo e laudo: PDF como veio, JPEG regravado sem metadados (2.000 px, 85), PNG regravado como PNG. Depois `salvarArquivo` (`avaliacao_foto` ou `avaliacao_anexo`): no `antesDaReserva`, paciente → avaliação (`FOR UPDATE`) e os tetos sob a trava (posição livre, 5 anexos com o laudo, 1 laudo, 8 MB somados com os bytes convertidos); a cota do consultório depois; a linha de `anthropometry_files` no `registrar`, com a concordância da foto gravada pelo gatilho | `avaliacao-arquivos.ts:181` |
| `fotosDaAvaliacao` | "Ver fotos": fotos na ordem das posições, cada uma com a URL de `signFileUrl` (5 min); `auditRead` (`antropometria_arquivos`) a cada abertura, só com foto | `avaliacao-arquivos.ts:300` |
| `compararFotos` | "Comparar fotos" (Evolução): opções = avaliações com foto ("{dd/mm/aaaa} · {fase} · {método}"); posição padrão Frente, a primeira e a última com foto nela; a mesma avaliação nos dois → erro sem foto; um `ler` por avaliação mostrada | `avaliacao-arquivos.ts:352` |
| `GET …/arquivos/[arquivoId]` e `urlDoAnexo` | "Abrir" anexo ou laudo: confere paciente, avaliação e arquivo da URL (foto não), `auditRead` e 303 para a URL assinada; sem casar → 404 sem `auditRead` | `…/arquivos/[arquivoId]/route.ts:12`; `avaliacao-arquivos.ts:421` |
| `excluirArquivoDaAvaliacao` | `apagarArquivo` com a linha no `naMesmaTransacao`, depois de `travarParaExcluir` (retrava paciente e avaliação `FOR NO KEY UPDATE`; só o paciente ausente vira `false`, o resto sobe — revisão da T6, I1) | `avaliacao-arquivos.ts:473`, `:453` |

Telas só de visualização (RN-349): nenhuma tela monta, baixa ou imprime comparação; sem `<a href>` para a imagem, sem
`download`; o contêiner das imagens tem `print:hidden` e a impressão mostra só "As fotos não são impressas por esta tela.".
A concordância ("O paciente concordou com as fotos desta avaliação.") vem desmarcada a cada envio e cada foto grava a
própria; é registro de que o paciente foi informado, não consentimento LGPD (RN-348). No pedido de exclusão (bloqueio), as
fotos e os anexos ficam (prontuário); saem na anonimização (§6.12).

### 4.7.5 Telas e guia

| Rota (`/painel/pacientes/[id]/…`) | Tela | Leitura |
|---|---|---|
| `antropometria` | Formulário em seções ("Medidas básicas" aberta; "Fase da vida", "Circunferências", "Diâmetros ósseos", "Composição corporal", "Ferramentas", "Observação"), prévia do %G pelas mesmas funções do servidor, e a lista (coluna "Fotos" com a contagem) | `avaliacoesComArquivos` |
| `antropometria/[avaliacaoId]` | Detalhe: medidas com "(estimado)", método, fase, dados do equipamento sem cor nem classificação, ferramentas validadas, "Fotos e anexos"; "Editar" e "Excluir avaliação" somem com o paciente bloqueado; `?ok=alterada` no `role="status"` sempre montado, foco no h2 | `avaliacaoDetalhada` |
| `antropometria/[avaliacaoId]/editar` | Edição com "Justificativa da alteração" e o `updatedAt` oculto; paciente bloqueado = só leitura | `avaliacaoDetalhada` |
| `antropometria/[avaliacaoId]/versoes` | "Versões anteriores": "Versão {n} · {data e hora} · {quem}", a justificativa e o que mudou | `versoesDaAvaliacao` |
| `antropometria/[avaliacaoId]/fotos` | "Ver fotos" | `fotosDaAvaliacao` |
| `evolucao` | Evolução 2 (§4.7.6), com o link "Comparar fotos" só quando há foto | `evolucaoDoPaciente` |
| `evolucao/fotos` | "Comparar fotos" (formulário GET; lado a lado a partir de 768 px) | `compararFotos` |

As actions: `registrarAntropometriaAction`, `editarAntropometriaAction` (sucesso → detalhe com `?ok=alterada`) e
`excluirAntropometriaAction` (`antropometria/actions.ts`); `excluirArquivoAction` (`[avaliacaoId]/actions.ts`, "Foto
excluída." / "Anexo excluído."). Guia do manual guiado: `avaliacao-fisica` **v1** (`src/modules/ajuda/conteudo.ts`, antes de
`prontuario`, que fica na v3; AF-D54), com padrão `^/painel/pacientes/{id}/(antropometria|gasto-energetico|evolucao)(/.*)?$`:
cobre as telas novas e as subrotas, sem entrada em `SEM_AJUDA`; passos `secoes-avaliacao`, `metodo-avaliacao`,
`editar-avaliacao` e `versoes-avaliacao` (teste "Plano 21 (AF-D54)" em `conteudo.test.ts`). Os textos novos de
`MSG_ANTROPO` marcados "rascunho AF-P5" esperam a revisão da Debby.

### 4.7.6 Evolução 2 e o que o app e a IA recebem (RN-345, RN-346, RN-355)

**Painel.** `seriesDasAvaliacoes` monta as séries por grupo — Medidas básicas (peso, IMC), Circunferências (os 20 ids na
ordem dos grupos e as 3 legadas em séries próprias "{rótulo} (medida antiga)", nunca somadas à sucessora, AF-D51) e
Composição corporal (uma série de %G por método: `perc_gordura` continua sendo a de dobras, "% de gordura — dobras", mais
`perc_gordura_bioimpedancia` e `perc_gordura_weltman`). Cada ponto traz a fase; os de gestação e os estimados (o peso com
peso estimado; o IMC com peso ou altura estimados) trazem a `marca`, que o `GraficoLinha` desenha como losango vazado.
`diferencas` só compara pontos da mesma fase ("Fases diferentes" no lugar do número). Filtro "Fase" (`?fase=`,
`faseDoFiltro`) e seletor "Séries"; com o filtro sem nenhuma série de 2 pontos, a tabela dá lugar a "Nenhuma medida tem
dois registros para comparar." (revisão da T7, C).

**App do paciente e Jornada (RN-345, AF-D41, AF-D74).** A única leitura é `avaliacoesParaOPortalNaTransacao`
(`src/modules/portal/avaliacoes.ts:43`): colunas explícitas, com peso oculto (RN-203) nem lê peso e IMC; `pesoKg` e `imc`
nulos quando a avaliação tem peso **ou** altura estimados; `imc` nulo na gestante; `percGordura` só de dobras (a opção
"Mostrar % de gordura ao paciente" continua no chamador); só as circunferências de `CIRCUNFERENCIAS_DO_APP`, por id exato;
a fase só para a regra. Um `auditRead` de `antropometria` por requisição. As séries do app são `SERIES_DO_APP` (peso, IMC,
"% de gordura", as 12 circunferências) com os rótulos de antes ("Braço", "% de gordura"); a diferença só sai quando a
primeira e a última são da mesma fase (`src/modules/portal/evolucao.ts:61`; sem linha de diferença entre fases, para não
revelar a fase), e o ponto sai só com `{ data, valor }` (`PontoDoApp`). "Todas as medidas" só mostra
`MSG_POUCOS_DADOS` quando nenhuma série tem 2 pontos (revisão da T7, A). A mini-jornada só calcula "−X kg desde" com a
primeira e a última pesagem na mesma fase (`miniJornada`, `src/modules/portal/jornada-regras.ts:147`; revisão da T7, B).

**Resumo da IA (RN-346, AF-D5).** `montarPedidoDoResumo` (`src/modules/ia/resumo-dados.ts:85-101`) manda as mesmas chaves
de antes: `circunferencias_cm` só com os ids de `CIRCUNFERENCIAS_DA_IA` presentes, `gordura_pct` só de dobras, `peso_kg`,
`altura_cm` e `imc` nulos com peso **ou** altura estimados (revisão da T1b, NORMAS-T1b-01) e `imc` nulo na gestante; nunca
diâmetros, bioimpedância, Weltman, fase, gestação, observação, versões, fotos ou anexos. A tabela "Dados usados" sai dos
mesmos valores enviados (`tabelaDadosUsados`, `:201`; revisão da T1b). Nada muda na autorização (1.1).

### 4.7.6.1 Aba Composição (relatório de composição corporal, entrega 1, 14/12/2026)

Aba "Composição" da ficha da nutricionista (`src/app/painel/pacientes/[id]/composicao/page.tsx`), ao lado de "Evolução" (`abas.tsx`).
**Só lê**: sem action, sem gravação e sem migration; nada vai ao app do paciente nem à IA (RN-345, RN-346; o portal continua
com `SerieDoApp`, sem `fase` nem `marca`).

| Peça | O que faz |
|---|---|
| `composicaoDoPaciente(ctx, patientId)` (`evolucao.ts`) | Uma transação: `lerAvaliacoes` (com o `auditRead` de `antropometria`, como a Evolução) e o nascimento para a fase das linhas legadas. Cada linha vira `AvaliacaoParaSeries` por `paraSeries` (`metodoDaAvaliacao`, `faseDaAvaliacao`: a mesma conversão da Evolução, sem regra paralela) mais `id` e `bioimpedancia` |
| `composicaoDasAvaliacoes(avaliacoes)` (pura) | A última avaliação de método `bioimpedancia` vira os cartões; a diferença para a anterior e para a primeira só entre as de bioimpedância da MESMA fase da última (RN-354, RN-338); `outrasFases` avisa que as de outra fase ficam fora |
| `seriesDeComposicao(avaliacoes)` (pura) | Série nova: `massa_gorda_kg` e `massa_magra_kg` por avaliação de bioimpedância, em ordem cronológica, com `fase` por ponto (o filtro é `seriesDaFase`); valor ausente não gera ponto |
| `composicao-corporal.ts` | Os cartões (`CARTOES_DA_COMPOSICAO`, ids de `CAMPOS_BIA`) e os textos novos (`MSG_COMPOSICAO`) |
| `ui/grafico-empilhado.tsx` | Barras empilhadas no servidor (massa magra preenchida, massa gorda só contorno; tokens `fill-marca`, `fill-cartao`, `stroke-marca`), título e descrição, dica por barra e tabela "Ver os dados em tabela" |

Regras da tela (AF-D50): os valores saem como digitados, sem cor, sem classificação e sem faixa ideal; o campo ausente não aparece
(nem 0 nem traço); na diferença, o campo que a outra avaliação não tem mostra "Não registrado nessa avaliação.". O gráfico de %
de gordura por método é o de `seriesDasAvaliacoes` (grupo `composicao`), da fase da última. Estado vazio: "Nenhuma avaliação com
bioimpedância ainda." com o link para a aba Antropometria. A faixa de abas passou a ter 14 abas (com Documentos e IA Nutri): com `px-1`
cabem a 1280 px (o e2e das abas mede a 1280 px). Guia `avaliacao-fisica` na versão 5. Testes: `composicao-corporal.test.ts`,
`ui/grafico-empilhado.test.ts`, `composicao/page.test.ts`, `abas.test.ts` e `conteudo.test.ts`.

### 4.7.7 LGPD: exportação e PDF do prontuário (RN-352 a RN-354)

**Exportação (US-342, RN-353).** `avaliacoesParaExportacao` (`exportacao-job.ts:389`) lê, com consultas próprias na
transação do worker (sem `auditRead`: o registro é o `exportar` do pedido), as versões e os arquivos — as duas tabelas são
`staff_only`, e a exportação as inclui de propósito (LGPD art. 18, II). Cada item de `antropometria` no `dados.json`
(`AvaliacaoExportada`, `:101`) traz as colunas novas, `fase` e `metodoComposicao` pelos helpers, `protocolo` (o id) e
`protocoloRotulo`, os jsonb com os ids gravados como chave e, **aninhados**, `versoes` (`data`, `versao`, `valores` — o
`dados` da versão — e a `justificativa` só no escopo `equipe`; nunca quem alterou) e `arquivos` (`data`, `tipo`, `posicao`,
`formato`, `concordanciaEm` e `caminho` no ZIP ou "fora do ZIP"; nunca o caminho do disco, o tamanho nem quem incluiu). No ZIP,
`avaliacoes/<AAAA-MM-DD>_<n>/` (`n` = ordem da avaliação no dia) com nomes gerados (`frente.jpg`, `anexo-1.pdf`,
`laudo-equipamento.pdf`), sem texto do usuário; os arquivos entram no teto de memória **depois** de laudos, fotos do diário,
envios, PDFs de documentos e termos (`:749`). Vale também com o peso oculto (RN-204). Guardas:
`avaliacao-colunas-decididas.test.ts` (toda coluna e chave com destino decidido; a exportação de verdade segue o mapa) e
`rotulos-por-id.test.ts`.

**PDF do prontuário (RN-354).** `prontuario-pdf.tsx` (`Antropometria`, `:121`; `Avaliacao`, `:73`) agrupa por fase
(Adulto, Idoso, Gestante) e ordena pela data; imprime só o medido ou digitado — peso e altura com "(estimado)", gestação,
composição (método, protocolo pelo rótulo, densidade, %G), bioimpedância, Weltman, circunferências na ordem dos grupos
(nunca o id cru), dobras, diâmetros e joelho, a observação (com quebra de linha) e a contagem "N fotos, N anexos". Nunca a
imagem, a classificação, a faixa de peso, o fracionamento ou a superfície corporal.

Bloqueio e anonimização: §6.12.

### 4.7.8 Guardas e testes

| Teste | O que prende |
|---|---|
| `avaliacao-guardas.test.ts` | RN-351: nada da IA, do portal e de `src/app/p` alcança `avaliacao-arquivos.ts`, `antropometria.ts` nem `evolucao.ts` (grafo) nem cita `anthropometry_files`, `anthropometry_versoes`, `avaliacao_foto`, `avaliacao_anexo`; RN-345: "anthropometry" no portal só em `portal/avaliacoes.ts` e `listarAntropometrias`/`lerAvaliacoes` só nos permitidos; RN-338: comparação crua de método e fase só nos dois arquivos |
| `formulas-portao.test.ts` | Todo item `validada: true` tem o exemplo do artigo com a fonte |
| `textos-avaliacao.test.ts` | Palavras e imperativos proibidos em `MSG_ANTROPO` |
| `avaliacao-colunas-decididas.test.ts`, `rotulos-por-id.test.ts` | Destino de cada coluna e chave (exportação, anonimização, IA, portal); rótulo por id, sem mapa local |
| `avaliacao-log.test.ts` | Nada digitado (nem o nome do arquivo) em log, Sentry ou mensagem de erro (RNF-330, regra 3) |
| `avaliacao-desempenho.test.ts` | Lista, detalhe, Evolução e `medidasRecentes` com o mesmo número de consultas com 2 e 200 avaliações (RNF-331) |
| `avaliacao-arquivos.test.ts` e os testes das rotas | Tetos sob a trava, a última vaga disputada, a exclusão, 404 sem `auditRead`, URL assinada, EXIF/GPS fora |
| `antropometria.test.ts`, `antropometria-versoes.test.ts`, `formulas-composicao.test.ts`, `ferramentas-avaliacao.test.ts` | Serviço, versões e fórmulas |
| `portal/evolucao.test.ts`, `portal/jornada*.test.ts`, `peso-oculto-portal.test.ts`, `ia/campos-enviados.test.ts`, `ia/resumo.test.ts` | Nenhuma chave nova no app e na IA, com a avaliação "cheia" de `test/avaliacao-cheia.ts` |
| `src/db/avaliacao-fisica-schema.test.ts`, `test/isolamento.test.ts`, `lgpd.test.ts`, `exportacao.test.ts`, `prontuario-pdf.test.ts` | Banco (§2.5.12), isolamento, anonimização, exportação e PDF |
| `e2e/avaliacao-fisica.spec.ts` | Ponta a ponta no painel (bloco de IP `10.9.21.x`): dobras só com o teclado a 1280 e 360 px, bioimpedância com laudo PDF e foto PNG sintéticos e concordância, "Ver fotos", edição com "Versões anteriores" e exclusão com os arquivos. Escrito na Tarefa 8 (fase A); a primeira rodada espera a vez de E2E da sessão |

### 4.7.9 Como estender

| Tarefa | Passos |
|---|---|
| Ligar um protocolo, o Weltman, o fracionamento ou uma ferramenta (P-08) | Conferir os coeficientes contra a referência; `validada: true` na linha do item **e** o exemplo do artigo original (ou um caso derivado da equação publicada, dito no comentário), com a fonte, em `formulas-portao.test.ts`; nada mais muda (a tela e o servidor leem a lista). Ligar também obriga a ajustar testes que esperavam o item desligado (use o `comItem` com `validada: false`). Pendentes: Petroski, fracionamento, Chumlea (altura e peso) e ganho gestacional |
| Mudar um coeficiente | `versao` nova do item e o teste do exemplo; as linhas antigas continuam reproduzíveis pela versão gravada |
| Coluna clínica nova em `anthropometry` | Entrar em `COLUNAS_DA_VERSAO` (o gatilho já exige versão por diferença), no mapa de `avaliacao-colunas-decididas.test.ts` (exportação, anonimização, IA, portal) e no `camposDaVersao` de `antropometria.ts`; CHECK *expand* |
| Circunferência nova no app ou na IA | Só por id em `CIRCUNFERENCIAS_DO_APP`/`CIRCUNFERENCIAS_DA_IA` (decisão de produto; para a IA, conferir o texto da autorização) |
| Leitor novo de método ou fase | `metodoDaAvaliacao`/`faseDaAvaliacao`, nunca o valor cru |

---

### 4.7.10 Gasto energético 2 (Plano 21, PR 3: RN-356 a RN-366)

**Arquivos.** `formulas-gasto.ts` e `gasto-constantes.ts` (puros; `MSG_GASTO` com as chaves da §6.2 e, fora dela, o
rascunho `MSG_GASTO_TELA`, que entra na spec no fechamento), `gasto-energetico.ts` (serviço), a tela em
`src/app/painel/pacientes/[id]/gasto-energetico/` (`page.tsx`, `calculo-form.tsx`, `actions.ts`) e `meta.ts` (opção "Usar
como meta" do editor do plano).

**Banco.** Migration gerada `0157_gasto_energetico_2` (sem custom: `energy_calcs` já tem RLS desde a `0024`): `tmb` e
`fator_atividade` passam a aceitar nulo (EER), 17 colunas novas (nível, MLG e método, ids das avaliações sem FK, marcas de
estimado, `atividades` jsonb ≤ 10, injúria, fase, idade gestacional, objetivo, `versao_formula`), CHECKs com os nomes da
AF-D62 e, como SQL extra no fim do mesmo arquivo, o gatilho `energy_calcs_imutavel` (`app_energy_calcs_imutavel`, BEFORE
UPDATE, `NEW IS DISTINCT FROM OLD` → 42501): o cálculo é um retrato e não se edita. Número gerado sobre a `main` de
06/12/2026 (a anterior era a `0156`); muda quando outra migration entrar antes (§5 de `docs/operacao/sessoes-paralelas.md`).

**Serviço.** `salvarCalculo` confere tudo de novo no servidor: fórmula `validada: false` → "Fórmula indisponível."; EER
com nível e sem fator, atividades ou injúria; MLG só da avaliação do próprio paciente com %G, calculada lá (valor do
formulário ignorado); fase, idade gestacional e marcas de estimado pela avaliação mais recente; gestante só no `eer_2005`.
`medidasRecentes` e `ultimaComComposicao` alimentam a tela.

**Tela (T11).** Formulário todo controlado, com `ref={semResetAutomatico}` (SUS-108). O filtro "Mostrar fórmulas para"
(Adulto/Atleta) é um `radiogroup` que só esconde linhas no cliente e grava `?aba=` por `history.replaceState` (AF-D53); a
fórmula marcada que sai da lista é desmarcada e anunciada em `role="status"`, sempre montado. A tabela "Comparação das
fórmulas" mostra só as fórmulas `validada: true`, calculadas pelas mesmas funções puras do servidor, com o motivo no lugar
dos números quando não se aplica (RN-357). "Atividades físicas" (com o teto), "Fator de injúria" e "Regra de bolso" só
aparecem com a lista validada (hoje só as atividades); "Energia para o objetivo" some no EER. Peso e altura vêm da avaliação, com "(estimado)" até o
valor ser editado (rótulo com o texto visível no nome acessível, WCAG 2.5.3). Na tela do plano (AF-D52), `PainelTotais`
recebe `pesoEstimado` de `ContextoPaciente` e marca o peso dos g/kg. "Cálculos salvos" mostra o nome com ano, kcal inteiros,
atividades, injúria e objetivo num contêiner rolável focável.

**O que não sai do painel.** A IA nunca recebe MLG, injúria, atividades, nível nem objetivo (`resumo-dados.ts`,
`campos-enviados.test.ts`); o PDF do prontuário não imprime atividades, injúria nem objetivo (RN-354); o app não os lê.

**Estado das fórmulas (13/12/2026).** Estão `validada: true` `harris_benedict`, `mifflin`, `fao_oms` (Apêndice A) e, desde a
ligação da P-08, `fao_oms_2001`, `katch_mcardle`, `tinsley_mlg`, `tinsley_peso`, `eer_2005` e `eer_2023` (o
EER ligou com o PR 3 em produção desde 06/12/2026, R-338), as 13 `ATIVIDADES` e o `TETO_FATOR_COM_ATIVIDADES` (1,40:
decisão clínica do plano, sem referência publicada). Seguem `false`: `schofield` (peso e altura; só 2 dos 6 conjuntos de
coeficientes foram achados em fonte), `henry_rees` (coeficientes F 30-59 e faixas etárias não confirmados em fonte; aguarda
conferência da fonte), os 4 `FATORES_INJURIA` (as faixas de Long et al., 1979 divergem entre as
reproduções) e `REGRA_DE_BOLSO` (sem referência verificável). Cada item ligado tem o exemplo em `formulas-portao.test.ts`
(derivado da equação publicada, dito na fonte, onde o artigo não traz número). Referências conferidas: FAO/WHO/UNU (2004),
tabela 5.2; Katch-McArdle, via artigo que a
reproduz (o livro não estava acessível); Tinsley et al. (2019), no resumo; IOM (2005) e NASEM (2023), em artigos revisados
que reproduzem as equações; Compêndio de Ainsworth et al. (2011), na tabela do material suplementar (o código 01030 do
comentário de `ciclismo_lazer` era 01020). O domínio segue recusado fora dele: menores de 18 (RN-17), EER
abaixo de 19, gestante em tudo menos o `eer_2005`.

**Testes.** `src/db/gasto-energetico-schema.test.ts`, `gasto-energetico.test.ts`, `formulas-gasto.test.ts`,
`formulas-portao.test.ts`, `textos-gasto.test.ts`, `leitores-gasto.test.ts`, `rotulos-por-id.test.ts`, `meta.test.ts`,
`calculo-form.test.ts`, `painel-totais.test.ts` e o bloco do gasto em `e2e/avaliacao-fisica.spec.ts` (IPs 10.9.21.20 a .29).

### 4.7.11 Fechamento do Plano 21 (T12): entregue, dormente e pendente

Spec §21 e runbook `docs/operacao/avaliacao-fisica.md` têm o registro completo; aqui, o que o código mostra.

**Entregue em produção.** PR 1 (#101, migrations `0145` e `0146`), PR 2 (#102, sem migration) e PR 3 (#107, `0157`).

**Dormente por desenho (`validada: false`, portão AF-D34).** Em `formulas-gasto.ts`, no fechamento: as oito fórmulas além de
`harris_benedict`, `mifflin` e `fao_oms` (entre elas as duas do EER, que só ligam com o PR 3 estável, R-338), as 13
`ATIVIDADES`, o `TETO_FATOR_COM_ATIVIDADES` e os 4 `FATORES_INJURIA`; **em 13/12/2026 a P-08 ligou tudo isso, menos o
`schofield`, o `henry_rees` (aguarda conferência da fonte), os 4 `FATORES_INJURIA` e a `REGRA_DE_BOLSO` (ver "Estado das fórmulas", §4.7.10).** Em `formulas-composicao.ts`: os protocolos além de JP 3 e
JP 7, o `WELTMAN` e o `FRACIONAMENTO`. A tela do gasto esconde a seção sem item validado e o servidor recusa o item
("Fórmula indisponível." ou "Motivo indisponível.", emenda E-9 da spec); "Energia para o objetivo" não depende dessas listas
e some só no EER. Ligar = trocar `validada` por `true` e acrescentar o exemplo do artigo em `formulas-portao.test.ts`.

**Guia da Central de Ajuda.** `avaliacao-fisica` v3 (fotos e anexos, "Comparar fotos", "Energia para o objetivo", aviso do que
ainda não foi liberado); só acrescenta itens, sem passo novo. **Versão 4 (13/12/2026, ligação do gasto):** o item "Algumas
fórmulas…" virou dois, com o que a tabela traz e o que segue fora. Texto de usuário: `docs/manual-usuario/2026-12-08-proposta-plano-21.md`.

**Divergência a confirmar (spec §21.2).** O pedido de fechamento tratava a energia para o objetivo como dormente; no código ela
aparece. Fora da spec: o seletor da avaliação da MLG e o p95 do RNF-331 (backlog, "Plano 21").

## Divergências encontradas

Spec × código (o código foi descrito acima; a spec deve ser corrigida ou a decisão confirmada):

1. **Harris-Benedict, exemplo do Apêndice A e da US-014.** A spec diz mulher 60 kg/165 cm/35 anos = "1370,5 kcal (exibido como 1371)" e "Harris-Benedict 1371". A fórmula implementada (`formulas.ts:90`) dá 1370,47 → **1370** (RN-14, meio para cima). Desvio já registrado no Plano 03 ("Desvios conscientes", P-08 com a nutricionista), mas o Apêndice A e a US-014 (v1.11) não foram atualizados.
2. **§7 `consultations.notas_privadas`.** A spec ainda lista a coluna. O código usa a tabela `consultation_notes` com `staff_only` (`src/db/schema/pacientes.ts`, `consultationNotes`; Plano 03, "Notas privadas e etiquetas"). A spec não cita `consultation_notes` em lugar nenhum.
3. **§9.1 "UI … Recharts".** Não há Recharts no `package.json`; os gráficos são SVG de servidor (`ui/grafico-linha.tsx`; Plano 03, "Gráficos").
4. **§7 `anamnesis_templates`.** A spec lista só `nome` e `schema`; o código tem também `padrao` (índice único parcial) e `arquivado_em`. A US-012 diz que o modelo padrão existe "ao criar a conta"; o código o cria na primeira listagem (`garantirModeloPadrao`, `anamnese.ts:46`) — efeito igual para a usuária, momento diferente.
5. **§7 `exams.arquivo_path`.** A spec trata como campo livre; o código tem FK para `stored_files.caminho` com `ON DELETE SET NULL` e CHECK `exams_arquivo_do_tenant` (desvio do Plano 03 não refletido na §7).
6. **US-021, cenário "Alimento em uso".** O cenário diz "Este alimento está em um plano e não pode ser excluído."; o código diz "Este alimento está em um plano ou receita e não pode ser excluído." (`alimentos-constantes.ts`, `MSG_ALIMENTO.emUso`; Plano 07, D12). A nota do Plano 07 (`…-historias.md:1367`) já traz o texto novo; o cenário original não foi corrigido. **Plano 19 (RN-258):** o texto mudou de novo, para "Este alimento está em uso (plano, receita, minha refeição ou lista de substituição) e não pode ser excluído.", porque somaram-se as FKs `RESTRICT` de `refeicoes_modelo_itens` e `listas_substituicao_itens`; está na tabela de textos do Plano 19 das histórias (v1.15), mas o cenário da US-021 continua com o texto original.
7. **US-018, cenário "Exportar": "dados.json (todas as tabelas de P)".** O código exclui as tabelas `staff_only` (notas privadas, etiquetas) e o motivo de cancelamento escrito pela nutricionista (comentários de `montarDados` e do tipo `DadosExportacao`, `exportacao-job.ts`). É decisão do Plano 03 ("Conteúdo da exportação") e está na US-046, mas o texto da US-018 não diz.
8. **US-018 "anonimizar_apos = última consulta + prazo".** **Resolvida (JUR-01, 09/10/2026):** o prazo passou a contar da data do bloqueio, o último registro do prontuário (`lgpd.ts:135-137`; migration `0110`), e a US-018 foi corrigida. Antes, o código contava da última data de atendimento registrado (`max(consultations.data)`).

Plano × código:

9. **Teto de laudos na exportação.** Decisão do dono no Plano 03: 200 MB. Código: `LIMITE_LAUDOS_BYTES = 100 MB` (`exportacao-job.ts:404`), valor do Plano 06, D16 (que passou a incluir as fotos do diário no mesmo teto). A tabela de decisões do Plano 03 ficou desatualizada.
9. **Teto de laudos na exportação.** Decisão do dono no Plano 03: 200 MB. Código: `LIMITE_LAUDOS_BYTES = 100 MB` (`exportacao-job.ts:395`), valor do Plano 06, D16 (que passou a incluir as fotos do diário no mesmo teto). A tabela de decisões do Plano 03 ficou desatualizada.
9. **Teto de laudos na exportação.** Decisão do dono no Plano 03: 200 MB. Código: `LIMITE_LAUDOS_BYTES = 100 MB` (`exportacao-job.ts:423`), valor do Plano 06, D16 (que passou a incluir as fotos do diário no mesmo teto). A tabela de decisões do Plano 03 ficou desatualizada.
10. **DPA e termo do paciente.** **Resolvida (P08-06, 15/10/2026):** `DPA_VERSAO` e `TERMO_PACIENTE_VERSAO = '1.0'` (`dpa.ts:16`, `termo-paciente.ts:7`; o DPA está na 1.1 desde o Plano 20), como previa o Plano 08, D14, mas com o texto publicado pelo dono sem o advogado (na linha da A-D27). Antes, `'0.1-provisorio'` (Tarefa 8 bloqueada no E-09).

Plano 18, PR 1 (ficha: Início, Perfil, cabeçalho e registro de seções; conferido no branch `plano-18-ficha-cadastro` em
`d9066f9`, 17/11/2026, antes do merge):

11. **RN-277 e Tarefa 1 do plano: o item de "Exames enviados pelo paciente" abre em `/painel/exames-recebidos/{id}`.**
    O código só leva à revisão nas situações recebido, aceito e recusado. Em processando, expirado e falhou, o item leva
    à aba Exames do paciente (`ABRE_A_REVISAO`, `src/modules/ficha/secoes/exames-enviados.ts:14,43`). O motivo é a
    revisão final do PR 1: nessas situações, a página da revisão diria "Este envio já foi revisado." sem ninguém ter
    revisado. Spec e plano não foram atualizados.
12. **RN-275: a última avaliação é `order by data desc, created_at desc limit 1`.** O código também desempata por
    `id desc` (`cabecalho.ts:32`), e a seção Antropometria usa a mesma ordem (`secoes/antropometria.ts:18`): o cabeçalho
    e o primeiro item da seção mostram sempre a mesma avaliação.
13. **RN-277: `resumo(tx, patientId)`.** O código usa `resumo(tx, patientId, fuso)` (`src/modules/ficha/tipos.ts:55`):
    o fuso do tenant converte os instantes no dia (`diaNoFuso`, `secoes/comum.ts:14`, RN-06).
14. **Resolvida no PR 2 (Tarefa 9): o guia `inicio-paciente` foi à v2 com a frase do selo e o passo `no-app-cartao`.**
    Registro original — **Spec §8.3: o passo `secoes-inicio` do guia `inicio-paciente` termina com "O selo No app marca o que o paciente vê
    no app."** A v1 sai sem essa frase (o passo hoje em `src/modules/ajuda/conteudo.ts:183`), porque o selo só existe a partir da
    no app."** A v1 sai sem essa frase (`src/modules/ajuda/conteudo.ts:172`), porque o selo só existe a partir da
    Tarefa 9 (PR 2), que leva o guia à v2. O teste "Plano 18 (§8.3)…" de `conteudo.test.ts` garante que nenhum texto do
    guia cite "No app". Pendência do PR 2, não erro.
15. **Resolvida no PR 2 (Tarefas 7b e 9; [§4.2.11](#4211-cadastro-complementar-lista-e-no-app-do-paciente-plano-18-pr-2)).**
    Registro original — **Spec §8.3: no Início, a nota "Cadastro incompleto" (RN-269), o cartão "No app do paciente" e "Peso e IMC ocultos no
    app." na seção Antropometria.** Nada disso está no PR 1: entram nas Tarefas 7b e 9 (PR 2).
16. **Resolvida na Tarefa 12c (17/11/2026): a regra 8 ganhou a frase do Plano 18.** Registro original —
    **`CLAUDE.md`, regra 8: a lista das leituras que não chamam `auditRead`.** A regra ainda não cita as seções e o
    cartão Resumo do Início (sem trilha), nem a leitura auditada da última antropometria no cabeçalho
    (`carregarCabecalho`). A anotação entra no fechamento do plano (Tarefa 12c).

Plano 18, PR 2 (cadastro complementar, lista, "No app", LGPD e IA; conferido no branch local `plano-18-pr2` em `3799409`,
17/11/2026, antes da revisão final e do rebase):

17. **Spec §10: "O LEIA-ME da exportação cita o bloco novo."** O ZIP não tem LEIA-ME (`dados.json`, `prontuario.pdf`,
    `laudos/`, `diario/`, `documentos/`, `autorizacao-ia/`; §4.2.9); o bloco `paciente.cadastro` fica descrito só no
    tipo `CadastroExportado` (`exportacao-job.ts:75`) e no comentário de `DadosExportacao.paciente.cadastro`. Mesma
    situação que o Plano 20 registrou para a seção `financeiro` (revisão de normas, M-4). Criar o LEIA-ME é decisão à
    parte (texto ao titular: passa pelo `normas-cfn-lgpd`), não deste PR.
18. **RN-283: a rede idempotente roda "no fim" da varredura diária.** O código a roda no **início** de cada tenant, antes
    da listagem dos vencidos (`lgpd.ts:508`, `apagarCadastrosDosAnonimizados` em `:646`): no fim, um tenant cuja
    tipo `CadastroExportado` (`exportacao-job.ts:72`) e no comentário de `DadosExportacao.paciente.cadastro`. Mesma
    tipo `CadastroExportado` (`exportacao-job.ts:77`) e no comentário de `DadosExportacao.paciente.cadastro`. Mesma
    situação que o Plano 20 registrou para a seção `financeiro` (revisão de normas, M-4). Criar o LEIA-ME é decisão à
    parte (texto ao titular: passa pelo `normas-cfn-lgpd`), não deste PR.
18. **RN-283: a rede idempotente roda "no fim" da varredura diária.** O código a roda no **início** de cada tenant, antes
    da listagem dos vencidos (`lgpd.ts:538`, `apagarCadastrosDosAnonimizados` em `:678`): no fim, um tenant cuja
    listagem falha (`continue`) ficaria sem a rede. O efeito pedido (a linha de titular anonimizado some na varredura
    seguinte) é o mesmo; a spec deve trocar "no fim" por "no início de cada tenant".
19. **Plano, "Estrutura de arquivos".** Há dois arquivos de textos que a tabela não lista: `src/modules/pacientes/cadastro-textos.ts`
    (`MSG_CADASTRO`, listas fechadas e a contagem de caracteres, sem banco, porque o formulário cliente importa) e
    `src/app/painel/pacientes/textos.ts` (`MSG_LISTA`, pelo mesmo motivo, para o menu da linha). `cadastro.ts` reexporta
    o primeiro.

Plano 22, PR 2 (catálogo, edição com versão, detalhe, nota, comparativo e exportação; conferido no branch
`plano-22-exames-prescricao` em `829b0a7`, 23/11/2026, antes do merge do PR 1 e da revisão final do PR 2;
[§4.2.12](#4212-exames-do-consultório-catálogo-edição-com-versão-nota-e-comparativo-plano-22-pr-2)):

20. **Spec do Plano 22, §6.2 (textos de interface).** O código tem textos que a §6.2 não traz, marcados em `MSG_EXAMES`
    (`src/modules/exames/constantes.ts`) como "Texto novo … Rascunho para a Debby": "1 exame adicionado ao catálogo." /
    "{n} exames adicionados ao catálogo.", "Marque ao menos um nome.", "Novo exame do catálogo", "Exame não encontrado."
    (no catálogo), "Modelo não encontrado.", "Este exame ainda não foi editado.", "Só acrescentou linhas (sem
    justificativa).", "Nenhum valor lançado neste exame.", "Escreva a nota antes de salvar.", "A nota foi apagada nesta
    versão." e "Marcador, valor e unidade vieram do laudo e não mudam. Para corrigir, remova a linha e lance outra.", além
    dos rótulos acessíveis e das partes de "{público}, {idade}: {limites}" ("qualquer idade", "a partir de {n} anos"…). A
    spec deve trazê-los depois do aceite da Debby.
21. **RN-382: "Ver referência" também no comparativo.** O comparativo não tem a coluna (`TabelaComparativa`,
    `tabela-classificada.tsx:114`): a célula traz valor, unidade e a neutra, como diz a RN-384 e a Tarefa 5b do plano.
    Decidir se a RN-382 perde "e no comparativo" ou se o comparativo ganha o botão por célula.
22. **Pendências do PR 3 (Tarefa 6, "Mostrar no app").** A spec já descreve, e o código ainda não tem: o botão "Mostrar no
    app do paciente" no detalhe, o `mostradoNoAppEm` em `exames[]` do `dados.json` (RN-399) e os rótulos
    `exame_no_app_liberado`/`exame_no_app_retirado` (cap. 2, #14). A coluna, a política e os avisos de edição e exclusão
    já existem. Pendência, não erro. *(Resolvida no PR 3, [§4.2.13](#4213-mostrar-no-app-plano-22-pr-3).)*
23. **EP-D61: "Apagar nota" no Histórico de acessos.** Uma ação deixa duas linhas: "Criou · Nota de interpretação do
    exame" (o gatilho, pela linha de texto nulo, `entidade_id` = id da linha) e "Excluiu · Nota de interpretação do exame"
    (`recordAudit` de `apagarNota`, `interpretacao.ts:95`, `entidade_id` = id do exame). O `criar` fica porque é a
    inclusão que aconteceu; nenhum filtro novo em `visivelNoHistorico`. Registro pedido pelo plano (Tarefa 5a), não erro.
24. **Spec do Plano 22, §4.1: "Título (h1)" do detalhe, da edição, das versões e do comparativo.** As quatro telas usam
    h2 (`[exameId]/page.tsx:56`, `editar/page.tsx:35`, `versoes/page.tsx:34`, `comparativo/page.tsx:28`): o h1 do prontuário
    é o nome do paciente. As telas do hub (`/painel/exames/*`) têm h1.
25. **RN-384: "empate pela criação".** O código desempata também pelo id (`comparativo.ts:43`) e recusa mais de 30 ids na
    URL antes do banco (`IDS_MAX_NA_URL`, `:30`), com o mesmo `{ erro: 'quantidade' }`.

Plano 22, PR 3 ("Mostrar no app", Tarefa 6; [§4.2.13](#4213-mostrar-no-app-plano-22-pr-3)):

26. **Texto novo na página `[id]/app`.** A spec não traz o texto da contagem dos exames liberados; o código usa
    "{n} exame liberado"/"{n} exames liberados" (`MSG_NO_APP.examesLiberados`, rascunho para a Debby), na linha "Exames"
    junto de "{n} envio(s) de exame".
27. **Excluir na lista da aba.** O plano pede a confirmação do exame no app pelo `DialogoConfirmar`; só o exame liberado
    ganhou o diálogo (o mesmo componente do detalhe, `ExcluirExame`). Os outros seguem com o `ConfirmarBotao` de antes,
    de que os E2E da conferência dependem.
28. **Paciente bloqueado nas actions.** O plano dá um texto só de erro ("Não foi possível mudar o app do paciente. Tente
    de novo."); com o paciente bloqueado, a action devolve a recusa de hoje (`MSG_BLOQUEADO`), como a nota.
29. **`temExameLiberado` em `/p/exames`.** A RN-386 diz que a página mostra a seção "quando `temExameLiberado`"; a página
    chama direto `examesLiberadosDoPaciente`, que já só grava o `auditRead` com itens (uma consulta a menos, mesmo
    efeito). `temExameLiberado` fica com a moldura.
30. **EP-D59.** A solicitação de exames (Tarefa 8) ainda não está na `main`: o cenário dela em `no-app.test.ts` entra na T8.

Plano 26, PR 2 (Equipe; conferido no branch `plano-26-relatorios-recepcionista` em 24/11/2026, T4 a T8 prontas, `02c82ea7..bfe38520`):

31. **Spec do Plano 26, §4.2: `membroAtivo(tx, userId)` em `equipe.ts`.** O código usa `lerMembroDaEquipe(db, tenantId,
    userId)` em `src/modules/plataforma/membro-da-equipe.ts` (a sessão importa sem o módulo da Equipe), que também devolve
    `termoAceito`.
32. **Spec do Plano 26, RN-499: a busca do e-mail sob a trava do consultório.** O código toma também uma trava global do
    e-mail (`hashtext('user-email')`, `equipe.ts:137`), depois da do consultório: dois consultórios convidando o mesmo
    e-mail ao mesmo tempo não chegam ao `23505`, cujo texto levaria o e-mail ao log (revisão da P26-07).
33. **Spec do Plano 26, §6.2: lista fechada dos textos.** Textos novos sem fonte na spec, marcados RASCUNHO no código:
    `MSG_RECEPCAO.acessoDesativado.termoPendente` e `MSG_EQUIPE.convite.expirado` (`equipe-textos.ts:21-25`, `:114-115`),
    `MSG_RECEPCAO.emailDaConta` ("E-mail da conta: {e-mail}.", `:36-37`), `MSG_INICIO_RECEPCAO`
    (`src/modules/agenda/inicio.ts:39`) e o guia `recepcao-seguranca` (`src/modules/ajuda/conteudo.ts:559`); entram na
    tabela de textos do plano na T12.
Plano 27, PR 2 (questionário pré-consulta; conferido no branch `plano-27-questionario` em `8ebf7ba`, 24/11/2026, antes da
revisão final; spec `docs/superpowers/specs/2026-11-17-nutridebby-27-questionario-recordatorio-metas-design.md`):

31. **RN-559: "ordem de travas: paciente → (tenant) → envio ou meta → consulta".** Não é a ordem real da exclusão
    atendida, que trava paciente → consultas futuras (`cancelarFuturasPelaExclusao`, `FOR UPDATE`, Plano 05) → tenant
    (`cancelarTarefas`) → envios (UPDATE único, `lgpd.ts:207`). A correção não depende da ordem: a manutenção do worker
    pega envio → consulta com `SKIP LOCKED` (`pegarEnvio`, `automatico-job.ts:226`) e nunca espera linha alheia
    ([§4.2.14](#4214-questionário-pré-consulta-plano-27-pr-2)). A spec deve descrever as duas ordens.
32. **§6.2, lista fechada dos textos.** Textos novos à espera da aprovação da Debby (T10): "Respostas grandes demais para
    enviar. Encurte algum texto e tente de novo." (só um corpo montado à mão chega lá), "O texto de abertura é só do
    questionário." (idem), a confirmação "Arquivar este questionário? Os envios já feitos continuam com as perguntas de
    quando foram enviados." do modelo não automático (e a mesma frase como nota do editor) e "Este questionário não está
    mais aberto." no cancelar e no reenviar da nutricionista (corrida rara; o texto é o da RN-527).
33. **§4 e QP-D1: a navegação "Anamneses · Questionários · Recordatórios".** O PR 2 mostra só "Anamneses ·
    Questionários" (`nav-anamnese.tsx`): "Recordatórios" entra com o recordatório 24 h (T9a, PR 4), para a produção não
    ganhar um link 404.
34. **Spec, telas (Anamnese › Questionários): o botão "desabilitado com o motivo para paciente não ativo".** Com o
    paciente arquivado, bloqueado, anonimizado ou sem e-mail, o formulário não aparece e a tela mostra só o motivo em
    texto (`impedimentoDoPaciente`); o mesmo no bloco da consulta. Decidir se a spec fica com o texto do código.
35. **RNF-525 / QP-D41: manual guiado.** O guia `questionarios` (v1) cobre Configurações; a aba Anamnese › Questionários e a
    tela do envio caem no guia `prontuario`, que **não** subiu de versão nem ganhou passo (fica para a T10), e o guia do
    portal não cita "Meus questionários" ainda. Nenhuma tela nova sem guia: `conteudo.test.ts` confere as cinco rotas.
36. **Plano 26 (RN-539, RN-554): o tipo `questionario_novo` na lista da recepção.** `TIPOS_DA_AGENDA` e
    `TIPOS_FORA_DA_RECEPCAO` (`src/modules/notificacoes/tipos.ts`) ainda não existem na `main`; quem entrar depois põe o
    tipo em `TIPOS_FORA_DA_RECEPCAO` (o bloco da consulta não aparece à recepção) e confere as funções que olham o papel
    ([cap. 2, #18](02-banco-de-dados.md#divergências-encontradas)).

Plano 27, PR 3 (metas; conferido no branch `plano-27-metas` em `82254eb`, 24/11/2026, antes da revisão final; mesma spec):

37. **§6.2, detalhe da meta: "h1 = título da meta (dentro da ficha)".** O título é `h2` (o `h1` da ficha, no layout, é o
    nome do paciente; ruling da T7b, como a tela do envio de questionário). **Resolvida na spec neste fechamento** (v0.5).
38. **US-528, cenário "Limite": "'Adicionar meta' fica indisponível com" o texto do limite.** **Resolvida na T8d**
    (decisão #165 da orquestradora, com a autonomia do dono): com 8 vigentes, "Nova meta" aberto mostra "Adicionar meta" à
    vista e indisponível (`aria-disabled`, não `disabled`, para o foco ficar nele; `type="button"`, nada é enviado) com o
    texto da spec ao lado e no `aria-describedby` ("Limite de 8 metas ativas. Encerre uma para incluir outra.",
    `nova-meta.tsx`), no lugar do formulário. O questionário (#23) continua com o formulário trocado pelo texto.
39. **§6.2, lista fechada dos textos.** Textos derivados à espera da aprovação da Debby (T10): na biblioteca, "Nenhum
    modelo de meta. Toque em Novo modelo." (tudo arquivado), os títulos "Novo modelo"/"Editar modelo", "Salvar modelo",
    "Modelo não encontrado.", "Escolha a categoria" (opção vazia), a confirmação "Arquivar este modelo? As metas já dadas aos
    pacientes não mudam." (e a frase como nota do editor) e "1 dia registrado"; na ficha, "Editar meta", "Salvar meta",
    "Últimos 7 dias" (nome da lista), "Termina em {data}", "O início não muda depois do primeiro registro.", "Escolha uma
    opção da lista" (encerrar sem opção) e "Esta meta não está mais ativa." no editar e no encerrar; no PDF, "Adesão: cumpriu
    em…", "Nenhum registro.", "Registros" e "Nenhuma."; no app, "Dias anteriores" e o mesmo "Esta meta não está mais
    ativa." para a meta de outro paciente (404); e, provisório da T8d, "O dia virou. Confira as metas de hoje." (409
    `dia_virou`, a tela aberta na virada do dia).
40. **RN-555: Questionários, Recordatórios e Metas no fim de `SECOES_DA_FICHA`, nessa ordem.** Hoje Metas vem logo
    depois de Questionários; o recordatório (T9, PR 4) terá de entrar **antes** de Metas, não no fim (ruling da T7b).
41. **RNF-525 / QP-D41: manual guiado.** O guia `metas-modelos` (v1) cobre a biblioteca; a seção Metas e o registro da
    meta caem no guia `plano-alimentar`, que **não** subiu de versão nem ganhou passo (o cartão já tem `data-guia="metas"`;
    comentário no arquivo: passo e versão na T10), e o guia do portal não cita o card "Metas de hoje" nem "Minhas metas".
    Nenhuma tela nova sem guia: `conteudo.test.ts` confere as quatro rotas.
42. **RNF-521 / CS-523: carga com as metas.** O cenário (`/p/metas` e `POST /api/p/metas/:id` em `ROTAS`; `/p/inicio` e
    `/p/metas` p95 < 800 ms, a API < 300 ms) e a semente (3 metas, registros de hoje e de ontem e 1 questionário aberto nos
    6 pacientes de sessão de cada consultório) estão escritos; a medição exige o OK do dono a cada passo, de madrugada, com a
    imagem da `main` (`docs/operacao/carga.md`) e ficou para antes do merge (runbook, seção 3).
43. **RN-546: "até 8 metas `ativa`" e "estender o `fim` a reativa".** O código conta as **vigentes** (`ativa` e não
    terminadas, como a QP-D55 manda) e também recusa com o texto do limite a reativação de uma terminada quando o paciente
    já tem 8 vigentes (senão a edição furaria o limite; ruling da T7b). A spec deve dizer as duas coisas.
44. **RN-550 × volta atrás da imagem.** Bloqueio feito com a imagem anterior ao PR 3 deixa as metas `ativa`, e não há
    caminho pela tela para encerrá-las depois: paciente bloqueado é só consulta (a seção não mostra "Encerrar" e
    `encerrarMeta` recusa em `carregarPacienteParaEscrita`), embora o gatilho aceite o `ativa` → `encerrada` da sessão
    `nutri`. Efeito: a meta segue "Ativa" na ficha (seção Metas e Início) e na exportação (o "No app" do bloqueado não
    conta nada); o paciente bloqueado não registra (o
    gatilho exige titular `ativo`). O runbook dizia que a Debby podia encerrar pela ficha (corrigido neste fechamento).
    Decidir com o dono se basta anotar os pacientes bloqueados no período ou se vale um caminho de correção.
45. **Spec §7, "Componentes": "nada de `bg-destaque text-white` à mão".** Os botões "Cumpri"/"Não cumpri" marcados usam
    a classe à mão (`MARCADO`, `src/app/p/(portal)/metas/registro-do-dia.tsx:92`), fora de `Botao`; o `cores.test.ts` passa.
    Minor da revisão da T8, no backlog.
Plano 27, PR 4 (recordatório 24 h; branch `plano-27-recordatorio`, sobre a `main` com o Plano 19; 06/12/2026; sem migration; mesma spec). Os números 46 a 50 são provisórios: renumerar se outro plano fechar antes.

46. **RN-541: "nutrientes … calculado para a quantidade do item".** O código congela os valores **por 100 g** do alimento (o formato
    de `meal_items.nutrientes`, que `lerCongelados` lê), e a quantidade vem de `quantidade_g`: assim `totalDosItens` do plano e
    `totalDoRecordatorio` fazem a mesma conta, com o mesmo arredondamento (CS-522). O congelado continua imune a mudança posterior
    do alimento.
47. **RN-543 e §6.2: "Meta do plano: 1.800 kcal …".** `kcalTexto` (a do plano) não agrupa milhar de 4 dígitos no `Intl` pt-BR do Node:
    sai "1800 kcal" e "2050 kcal". O texto da spec é ilustrativo; o recordatório usa a mesma função do plano.
48. **RN-555 e #40: "Recordatórios no fim de `SECOES_DA_FICHA`".** **Resolvida (ruling da T7b):** entrou **antes** de Metas (ordem da
    spec: Questionários, Recordatórios, Metas); os testes de posição dos outros planos (`at(-n)`) subiram um e a ordem de
    `registro.test.ts` ganhou `recordatorios`.
49. **§6.2, lista fechada dos textos.** Textos novos fora da spec, à espera da Debby (T10): "Inclua pelo menos um alimento.", "Inclua
    pelo menos um alimento nesta refeição.", "O recordatório pode ter até 12 refeições e 80 itens.", "Este recordatório foi alterado
    em outra aba…" (sem uso hoje), "Não foi possível salvar estes dados. Recarregue a página.", "Continuar editando" e "Sair" no
    diálogo, "Remover refeição", "Descrição do item", "Como foi preparado", e os rótulos do editor ("Refeição", "Nome da refeição",
    "Horário", "Local").
50. **US-526: o editor usa o `BuscaAlimento` (combobox) e não o diálogo de busca avançada do Plano 19.** O diálogo
    (`DialogoBuscaAlimento`, abas Nutrientes e Equivalentes, equivalentes de um item do plano) depende do destino "refeição do plano"
    e fica para o backlog; a busca por nome já cobre TACO, USDA e "Meu alimento". As medidas caseiras só aparecem para o alimento
    escolhido na sessão de edição: o item reaberto mostra a medida gravada (e os gramas), sem a lista das outras.
51. **RNF-525 / QP-D41: manual guiado.** O guia `recordatorio` (v1) cobre as três rotas; `prontuario` não subiu de versão (T10) e o guia
    do portal não muda (o paciente não vê o recordatório).

Plano 21, PRs 1 e 2 (avaliação física, [§4.7](#47-avaliação-física-plano-21-prs-1-e-2); conferido no branch
`plano-21-avaliacao-fisica` em `8622137`, 17/11/2026, antes do PR, contra a spec
`docs/superpowers/specs/2026-11-17-nutridebby-21-avaliacao-fisica-design.md` e o plano
`docs/superpowers/plans/2026-11-17-nutridebby-21-avaliacao-fisica.md`). A numeração continua depois da #19, do Plano 18
(PR 2), que já está na `main`. As #20 a #23 estão na lista "PARA O FECHAMENTO (T12)" do ledger da sessão
(`.superpowers/sdd/2026-11-17-nutridebby-21-avaliacao-fisica/progress.md`): emendar a spec e o plano.

20. **US-335, §6.2 (`avisoChumlea`) e a linha 434 da spec: "Estimativa de Chumlea (1985), criada com pessoas de 60 a 90
    anos. Use só quando não for possível medir."** O código diz "Estimativa de Chumlea ({ano}), criada com {população},
    para quando não for possível medir." (`antropometria-constantes.ts:228`): **factual**, sem o imperativo, porque a
    RN-339 proíbe instrução de conduta nos textos do sistema e o teste de textos recusa "use só" (decisão da T3); e a
    população **por estimativa** (`POPULACAO_CHUMLEA`, `ferramentas-avaliacao.ts:206`): a altura (1985) com pessoas de 60 a
    90 anos e o peso (1988) com pessoas de 65 a 104 anos (revisão de normas da T3, N-02). Em 13/12/2026 as duas
    estimativas seguem `validada: false` (P-08: lado medido e equação da mulher da altura sem confirmação) e o aviso não aparece.
21. **AF-06, AF-D13, US-336, §6.2 (`faixaDeGanho`), AF-P1 e as referências da spec: a faixa de ganho total na gestação
    "segundo Kac et al. (2021)".** O código cita "Surita et al. (2023)" no texto (`MSG_ANTROPO.faixaDeGanho`) e, em
    `REFERENCIAS`, "Surita et al. (2023), Rev Bras Ginecol Obstet 45:104–108 (com base em Carrilho et al. e nas curvas de
    Kac et al., 2021); Ministério da Saúde (2022)": as curvas de Kac 2021 não são recomendação de ganho (revisão de normas
    da T3, N-01). O id da ferramenta é `ganho_gestacional` (`ferramentas-avaliacao.ts:61`), não o `kac_ganho` do plano
    (Tarefa 3) e da spec. Segue desligada (`validada: false`) na P-08 de 13/12/2026: só a faixa de baixo peso foi confirmada.
22. **US-336, cenário "Gestante": "IMC antes da gestação: 24,1" (com "Ganho até agora: 6,2 kg").** A spec não dá as
    medidas; o teste do código usa 60 kg antes, 1,58 m e 66,2 kg agora (ganho 6,2 kg), e 60 ÷ 1,58² = 24,03 sai **24,0**
    (`ferramentas-avaliacao.test.ts:287`; a classificação usa o valor de 1 casa que a tela mostra). A revisão de normas
    da T3 (N-05) registrou o exemplo como erro de conta: emendar para 24,0 ou trazer as medidas que dão 24,1.
23. **RN-353 e o cenário de exportação da US-342: `versoesDaAvaliacao` e `arquivosDaAvaliacao` no `dados.json`.** As
    chaves são `versoes` e `arquivos`, **aninhadas em cada item** de `antropometria` (`AvaliacaoExportada`,
    `exportacao-job.ts:101`), com o mesmo conteúdo (justificativa só no escopo `equipe`; caminho no ZIP ou "fora do
    ZIP"). Os nomes da spec coincidem com as funções do serviço, que a exportação não usa (elas exigem a sessão
    `nutri` e auditam). Decisão da Tarefa 8 (fica a do brief; T8-M2).
24. **RN-353: o `dados.json` traz "as colunas novas da §9.1".** Os jsonb (`circunferencias`, `dobrasMm`, `diametrosCm`,
    `bioimpedancia`, `weltmanCm`) saem com os **ids gravados como chave** (`braco_relaxado_d`, `perc_massa_magra`…), sem
    rótulo; só o protocolo tem o par `protocolo` + `protocoloRotulo`. O PDF do prontuário usa os rótulos. A spec não diz
    se o titular deve receber o rótulo: aceitar e documentar na RN-353 ou criar um mapa id → rótulo (T8-M1, para decidir).
25. **RN-340 ("o app e a IA não recebem o peso, a altura nem o IMC dessa avaliação") e RN-346 ("peso, altura e IMC nulos
    quando estimados").** Lidas campo a campo, só o valor estimado sairia nulo. O código anula **os três** quando a
    avaliação tem peso **ou** altura estimados, no resumo da IA (`resumo-dados.ts:85-101`) e no portal
    (`avaliacoes.ts:68-75`, peso e IMC; o app não tem série de altura), por minimização (revisão da T1b,
    NORMAS-T1b-01). A RN-345 já diz isso para o app; a RN-340 e a RN-346 devem dizer o mesmo.
26. **RN-350: o `naMesmaTransacao` "devolve `false` (nada apagado) se o paciente estiver bloqueado".** `travarParaExcluir`
    (`avaliacao-arquivos.ts:453`) só devolve `false` para o paciente ausente ou a avaliação que já saiu; o bloqueio sobe
    como `PacienteBloqueadoError` (e o erro de banco também), e a action mostra a mensagem no `role="alert"` (revisão da
    T6, I1 e T6-01). Efeito igual para quem usa (nada apagado nesse arquivo, erro visível); a exclusão da avaliação com
    vários arquivos pode ficar parcial, com o aviso.
27. **RN-345, RN-367 e §5 da spec: `avaliacoesParaOPortal`.** O nome é `avaliacoesParaOPortalNaTransacao(tx, patientId,
    { semPeso, auditar })` (`src/modules/portal/avaliacoes.ts:43`): roda na transação de quem chama.
28. **RN-340: "(estimado)" em toda saída do painel, inclusive o PDF do prontuário.** O PDF marca o peso e a altura, mas
    não o IMC calculado com eles (`prontuario-pdf.tsx`, `Avaliacao`); o painel marca o IMC na Evolução. Menor do PR 2
    (N1), no backlog.
29. **RN-340 × o resumo da IA no PR 3 (pendência).** `dados.gasto` manda `tmb_kcal`/`get_kcal` de cálculos de gasto, que
    podem ter usado peso e altura estimados; com eles a IA poderia inferir o peso estimado. A decisão (anular o gasto de
    cálculo com estimado) fica para a Tarefa 10, com a marca de estimado em `energy_calcs`.
Plano 19 (Plano alimentar 2, PR do código; conferido no branch `plano-19-plano-alimentar-2` em `a7978a6`, 17/11/2026,
antes do merge; o seed da USDA é do PR seguinte):
17. **RN-245 e US-235: o texto de um item com medida caseira — decidido.** O exemplo da spec era "Arroz — 4 colheres
    de sopa", sem os gramas. Decisão da orquestradora (17/11/2026, Res. CFN 594/2017, art. 4º, § 1º, VIII: doses "em
    volume e gramatura"): `itensComoTexto` (`calculo.ts:152`) usa `quantidadeDoItem`, como o resto do sistema — com
    medida caseira, "4 colheres de sopa (100 g)"; sem medida, os gramas ("90,5 g"). Spec (US-235 e RN-245) atualizada
    no code review do PR #57 (P19-16).
18. **R-239: "se passar do orçamento, o limite volta a ser discutido".** A medição da Tarefa 10c passou do orçamento
    da IA Nutri (50/400 com 5 listas cheias: até 442 mil tokens contra a reserva de 40 mil). Em vez de rediscutir os
    limites (D18) ou subir o teto, o contexto passou a caber **por prioridade** com um marcador explícito
    ([§10.14.3](10-ia.md#10143-o-que-vai-e-o-que-não-vai-ao-provedor-73-d9--a-pm-3)); ruling da Tarefa 10c, aceito pela
    orquestradora com duas condições (15/200 entra inteiro, por teste; o texto do marcador revisado pelo
    `normas-cfn-lgpd`, sem Critical/Important). A spec ainda diz que o limite seria rediscutido.
19. **Excluir um conteúdo ligado grava "alterar" no Histórico.** A FK `plano_conteudos_conteudo_fk` (`ON DELETE SET
    NULL (content_id)`, `0133`) muda a linha da ligação, e o gatilho de auditoria grava "alterar Plano alimentar" no
    Histórico de acessos de cada paciente com o conteúdo ligado, **inclusive em plano publicado**. Aceito, como a
    RN-238 registrou para o perfil (que, ao contrário, nunca toca publicado: a publicação zera `referencia_id`). A spec
    não diz.
20. **RN-244 e US-235: o PDF do plano em texto livre.** A spec fala do aviso sem VET; o PDF mostra também "Meta: {VET}
    kcal" e "Distribuição prescrita: Proteína {p}% · Carboidrato {c}% · Lipídio {l}%" quando preenchidas
    (`plano-pdf.tsx:160-162`; ruling da Tarefa 10b, Res. CFN 594, art. 4º, § 1º, VIII). A RN-244 não cita o PDF.
21. **RN-259: textos novos fora da spec.** No código e ainda fora da §6.1 da spec 19: "Inclua pelo menos uma refeição
    para publicar." (`MSG_TEXTO_LIVRE.publicarVazio`); "Já existe um perfil com este nome.", "A meta não pode passar do
    máximo.", "Perfil salvo.", "Perfil não encontrado.", "Escolher nutrientes ({n} de 12)", "Salvar perfil" e "Voltar
    aos perfis"; no diálogo de busca, "Nome do alimento", "Nutriente", "Escolha um nutriente…", "Ordem",
    "Referência: ", "Valores em 100 g", "{n} alimentos encontrados." / "1 alimento encontrado." e, na rota, "Pedido
    inválido."; "Formulário inválido." (micro fora do catálogo, `MSG_NUTRIENTES.desconhecido`); "Não vale em {dia}. Sai
    desta lista quando você trocar o filtro." (`MSG_DIAS.foraDoFiltro`); os erros e confirmações de `MSG_MINHAS_REFEICOES`
    e `MSG_LISTAS` marcados "Sem texto na spec" e os sucessos "Lista ligada.", "Lista atualizada da biblioteca.",
    "Receita ou material ligado."; no app, "Nenhuma refeição com alimentos do seu plano cai nesses dias. Aumente o número
    de dias." (`MSG_COMPRAS.semRefeicaoNosDias`). Todos entraram na tabela de textos das histórias do MVP (v1.15) e
    esperam a revisão da Debby.
22. **Spec §4.6: o cartão "Alimentos" diz "TACO, USDA e os seus alimentos."** Ainda "Tabela TACO e os seus alimentos."
    (`src/app/painel/configuracoes/page.tsx:15`), e o resumo do guia `alimentos` (v2) não cita a USDA. **Resolvida no PR do
    seed (Tarefa 12):** o cartão com a USDA, `alimentos` v3 e `configuracoes` v17.
23. **`FONTES.usda` com o marcador `{ano}`.** A citação e a versão da USDA (`fontes.ts:19`) ganharam o ano e o
    sha256 na Tarefa 12 (PR do seed), com a guarda de que o marcador saiu (`usda-fonte.test.ts`). Resolvida.
24. **Spec §13: a contagem "No app do paciente" do Plano 18 inclui `plano_conteudos` e a lista ligada.** Como o PR do
    código do 19 entra antes do 18 PR 2, a contagem ficou com a sessão do Plano 18 (decisão da orquestradora,
    16/11/2026), usando a mesma projeção de `planoDoPaciente` (o paciente lê o `titulo` de `plano_conteudos` mesmo com
    o conteúdo despublicado, RN-240, então a contagem nunca usa a RLS do paciente sozinha). Pendência do 18.

### 4.7.x Gravação com a importação do relatório da balança e a origem por valor (Plano 21B, PR 2; ligada no PR 4)

`registrarAntropometria` aceita `importacao` (`{ tarefaId, iaCampos, anexarRelatorio }`) só com o método `bioimpedancia` e devolve
`importacao.desfecho`. Na MESMA transação, nesta ordem: paciente (`carregarPacienteParaEscrita`) → tenant → tarefa (`travarTarefaBia`) → recusa da RN-670
(com `ia_campos` não vazio: autorização vigente para a tarefa e tarefa `pronta` e não vencida; senão `ImportacaoRecusada`, antes de qualquer escrita) →
INSERT de `anthropometry` (origem só dos ids cujo valor gravado é IGUAL ao da sugestão, `origemCalculada`) → `encerrarImportacao` → INSERT do laudo
(`anexarRelatorioImportado`, o MESMO arquivo). RN-668: arquivo que não é relatório (`documento_nao_reconhecido`, `arquivo_invalido`) sem
`anexar_relatorio` não toca a tarefa e o serviço chama `removerRelatorio` depois do commit (`removido` ou `remocao_pendente`). A action só escolhe o
texto pelo desfecho e, na recusa, esvazia os campos que ainda tinham o valor da IA (`limparCamposDaIa`). A edição só encolhe a origem
(`origemAposEdicao`; o gatilho faz o mesmo como rede); o detalhe mostra "IA · conferido em {data}" por valor e as versões listam a origem pelos
rótulos. A origem não vai ao PDF do prontuário (guarda de texto em `prontuario-pdf.test.ts`).

### 4.7.y Relatório de composição corporal em PDF (Entrega 2, 14/12/2026)

PDF só da nutricionista (3 folhas A4: resumo e diferenças, mapa de medidas, evolução e orientação), gerado no worker. Nada vai ao app do paciente, à IA nem à exportação. Sem migration.

- **Regras puras** (`src/modules/pacientes/relatorio-composicao-regras.ts`): `montarRelatorio` usa `metodoDaAvaliacao`/`faseDaAvaliacao` (RN-338) e `formatarDiferenca` de `evolucao-regras.ts` (só importa; não há regra paralela). Compara só avaliações do mesmo método e da mesma fase, da primeira até a do relatório. Cada número só entra se existe (sem 0 nem traço inventado); sem bioimpedância e sem circunferência, recusa com `MSG_RELATORIO.semDados`. O % de gordura só entra (cartão, tabela e gráfico) com "Incluir % de gordura" marcado E `tenants.mostrar_perc_gordura_paciente` ligada — conferido no pedido e de novo no job — e só no método bioimpedância. Valores como digitados, sem cor, classificação nem faixa (AF-D50, C-333). `normalizarOrientacao`: texto-seguro (`semInvalidosNoBanco`), controles fora, até 1500 caracteres.
- **Pedido** (`relatorio-composicao-pedido.ts`, só app): `pedirRelatorioDeComposicao` confere sessão `nutri`, paciente não bloqueado, avaliação do paciente da URL, orientação e dados; grava `auditRead` (`antropometria`, id da avaliação) e enfileira `relatorio-composicao-pdf` com `singletonKey` (tenant + avaliação) e `singletonSeconds: 30` (pedidos simultâneos criam um job só). O payload leva SÓ ids (`{ tenantId, patientId, avaliacaoId, incluirGordura, orientacaoArquivoId }`): a orientação (texto de saúde) NÃO fica no pg-boss, que não tem RLS, auditoria nem anonimização. Ela vai para um `stored_files` do paciente (`relatorio-composicao-orientacao.ts`: tipo `avaliacao_laudo` e cabeçalho `%PDF-` + marca + texto, o único formato aceito sem migration; nunca servido), que o job apaga ao terminar (sucesso, `ignorado` ou última tentativa; erro que o pg-boss repete não apaga). Já há job vivo da avaliação: não enfileira outro.
- **Estado sem tabela**: o estado é o do job no pg-boss (`findJobs` pelo payload); o `output` do job (`{ estado: 'pronto', arquivoId }`) leva o id do `stored_files`. `estadoDoRelatorioDeComposicao` confere que o arquivo ainda existe. Os jobs concluídos ficam 3 dias (`deleteAfterSeconds`) e o PDF vive até 7 dias (rede `apagarLaudosSemDono`): passados os 3 dias a tela não acha mais o job e pede nova geração, enquanto o arquivo ainda existe até a rede. A ponte arquivo↔`output` do job NÃO é transacional (regra 9): o `salvarArquivo` grava o PDF e só depois o pg-boss registra o `output`; uma queda no meio deixa um PDF sem job, que a rede apaga em 7 dias.
- **Worker** (`relatorio-composicao-job.ts` e `relatorio-composicao-pdf.tsx`, fora do grafo do Next; guarda em `exportacao.test.ts`): lê no contexto `worker` (sem `auditRead`: o pedido e o download já auditam), desiste com o titular bloqueado ou anonimizado (trava o paciente em `antesDaReserva`), gera com Helvetica (`paraWinAnsi`), `<Svg>` vetorial (silhueta, gráfico empilhado, linha do %G) e grava por `salvarArquivo`.
- **Tipo do arquivo**: `avaliacao_laudo` (sem migration; tipo novo exigiria mudar o CHECK `stored_files_tipo_valido`). Já é do paciente, escondido da sessão de paciente (`paciente_arquivos`) e, sem linha em `anthropometry_files`, é apagado pela rede diária `apagarLaudosSemDono` com mais de 7 dias ou com o titular bloqueado/anonimizado, e, na anonimização, na mesma etapa dos outros arquivos da avaliação por `apagarRelatoriosDeComposicao` (`relatorio-composicao-limpeza.ts`, chamada em `anonimizarVencidos` depois de `apagarRelatoriosPendentes`; confere "sem dono" de novo no `naMesmaTransacao`, com o paciente travado), PDFs e orientações guardadas. Pendência para o dono decidir: um tipo próprio (`avaliacao_relatorio`) numa migration futura.
- **Entrega**: `GET /api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/relatorio-composicao` (303 para `signFileUrl` de 5 min, com `auditRead`; `?estado=1` devolve só o estado, sem auditoria nem renovar a sessão). Gráficos e sparklines mostram as últimas 12 avaliações do grupo (a "primeira" das diferenças e das variações continua a real). A seção "Relatório de composição corporal" fica na página da avaliação (`relatorio-composicao.tsx`, `formulario-relatorio.tsx`, `atualizar-relatorio.tsx`).

## 4.x Planos e Cobrança, Entrega 1: o módulo `planos`, os pontos de entrada e as telas

Spec `docs/superpowers/specs/2026-12-29-nutrideby-planos-e-cobranca-design.md`; plano `docs/superpowers/plans/2026-12-29-nutrideby-planos-entrega-1.md`. O banco está em [§2.aa do cap. 2](02-banco-de-dados.md); a recepção, em [§3.20 do cap. 3](03-autenticacao-e-acesso.md). A Entrega 1 **não cobra nem bloqueia por pagamento**: todo consultório existente é `isenta` (plano efetivo `completo`).

**`src/modules/planos/`** (a única fonte de nomes de plano, preços e textos de bloqueio):
- `catalogo.ts`: `PLANOS` (`essencial`, `consultorio`, `completo`), `ESTADOS_ASSINATURA`, `LIMITE_PACIENTES_ESSENCIAL` (30), `CATALOGO` (nome, "para quem", preço mensal e anual em centavos, limite, lista "inclui"), `RECURSO_PLANO_MINIMO` (a tabela recurso → plano mínimo), `NOME_DO_RECURSO`, `formatarPreco` e os textos fixos `TEXTO_FORA_DO_PLANO_API`, `TEXTO_IA_NUTRI_INDISPONIVEL`, `TEXTO_RECEPCAO_FORA_DO_PLANO`, `TEXTO_AGENDAMENTO_ONLINE_INDISPONIVEL`.
- `recursos.ts`: `planoEfetivo(t)` (cópia da `app_plano_efetivo` do banco; estado desconhecido não libera nada), `podeUsar(t, recurso)`, `recursosDoConsultorio`, `limiteDePacientes`, `exigirRecurso` (lança `RecursoForaDoPlano`) e `COLUNAS_DA_ASSINATURA` (as duas colunas que todo `select` de `tenants` que decide plano acrescenta). **Todo recurso pago se confere só por aqui.**
- `limite.ts`: `MENSAGEM_LIMITE_PACIENTES`, `LimiteDePacientesError`, `ehLimiteDePacientes(err)` (reconhece o P0001 do gatilho em qualquer nível da cadeia `cause`) e `pacientesAtivos(tx, tenantId)`.
- `entradas/*.ts` e `pontos-de-entrada.test.ts`: a lista `ENTRADAS` por área (`ia-assistente`, `ia-nutri`, `questionarios`, `site`, `recepcao`, `limite`) e a guarda: cada arquivo listado existe e contém `podeUsar(`/`exigirRecurso(` e o nome do recurso (ou, para `limite`, `ehLimiteDePacientes(`/`LimiteDePacientesError`), sem arquivo repetido. **Limite conhecido:** ela só confere o que está listado; ponto de entrada novo de recurso pago entra na `ENTRADAS` da área.

**Onde cada recurso pago é conferido** (plano mínimo entre parênteses):
- `ia_rascunho_plano` (Consultório): `rascunho-ia/actions.ts` e `page.tsx` do plano alimentar. `ia_resumo_historico` (Consultório): `resumo-ia/actions.ts`, `page.tsx` e `ia-assistente.ts`.
- `questionarios_pre_consulta` (Consultório): `src/modules/questionarios/envios.ts`, `modelos.ts`, `automatico-job.ts` (o job do worker confere por consultório) e as telas de questionários e da consulta.
- `site_profissional` (Consultório): `src/modules/site/site.ts`, `publico.ts` (o site público do consultório fora do plano some), `opinioes.ts`, as telas e a rota `api/painel/site/foto`.
- `ia_leitura_laudos` (Completo): `src/modules/ia/tarefas.ts`, `ia/bioimpedancia/pedido.ts`, exames, exames recebidos, antropometria e a rota de importações de avaliações.
- `ia_nutri_paciente` (Completo): `ia/nutri-paciente/estado.ts` e `participacao.ts`, as configurações e a tela da IA Nutri do paciente.
- `recepcao` (Completo): ver §3.20.
- Limite de pacientes: `pacientes.ts`, `lgpd.ts` (reativação), `agenda/agendamento-publico.ts` (a pessoa nova do agendamento online recebe `TEXTO_AGENDAMENTO_ONLINE_INDISPONIVEL`), `pacientes/actions.ts` e `privacidade/actions.ts` (desarquivar, com `desarquivar-form.tsx` mostrando o aviso). Em `/painel/pacientes/novo` o Essencial com 30 ativos vê o aviso no lugar do formulário; o gatilho é a defesa.
- Tela fora do plano: `src/components/recurso-bloqueado.tsx` (`RecursoBloqueado`: nome do recurso, em que plano está, o plano atual e o link "Ver o plano do consultório"). APIs recusam com `TEXTO_FORA_DO_PLANO_API`.

**Tela "Plano e cobrança"** (`/painel/configuracoes/plano`, `requireNutri`, só leitura; cartão no hub de Configurações e entrada na busca): mostra a situação (`ROTULO_DO_ESTADO`: Em teste, Ativo, Em atraso, Somente exportar, Encerrado, Isento de cobrança, Pausado), o plano **efetivo**, os pacientes ativos ("N de 30 pacientes ativos" no Essencial) e "O que o plano inclui". O preço (mensal e anual) só aparece em `ativa` e `em_atraso`: conta isenta, em teste ou pausada nunca vê preço. Sem botão de pagar nesta entrega.

**Ação da admin** (`definirAssinaturaAction`, `src/app/admin/actions.ts`; função `definirAssinatura`, `src/modules/plataforma/assinatura.ts`): cartão "Plano e assinatura" em `/admin/contas/[id]` (`assinatura-form.tsx`: Situação isenta, ativa ou pausada; Plano Nenhum ou um dos três). `isenta` grava plano nulo; `ativa` exige plano (aviso "Escolha o plano da conta ativa."); `pausada` aceita com ou sem; `assinatura_estado_em` só muda quando o estado muda; grava `admin_actions` com `definir_assinatura`, na transação, no contexto vazio. Os demais estados (`teste`, `em_atraso`, `so_exportar`, `encerrada`) são da Entrega 2 e a admin não os grava. A lista `/admin` e a conta mostram a coluna "Assinatura" (`rotuloDaAssinatura`, ex.: "Ativa · Essencial").

## 4.y Planos e assinatura, Entrega 2: máquina de estados, motor diário e exportação completa

Spec `docs/superpowers/specs/2026-12-29-nutrideby-planos-e-cobranca-design.md`; plano `docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-2.md`. Banco: migrations `0171` (tabelas e colunas do ciclo) e `0172` (RLS, REVOKEs e gatilhos), só "expandir". **A entrega nasce adormecida e só avisa:** sem a cobrança ligada (`cobranca_config.ligada_em` nulo) o motor não faz nada, e, ligada, a chave `bloqueio_ligado` só liga na Entrega 3, então nenhuma conta passa a "só exportar" pelo motor enquanto ela estiver desligada.

**Máquina de estados** (`src/modules/assinatura/maquina.ts`, funções puras; o dia 0 é o dia de Brasília do início do estado, e o atraso conta do vencimento, `assinatura_periodo_fim`):

| Estado | Avisos (dia do estado) | Vai para | Quando |
|---|---|---|---|
| `teste` | `teste_20`, `teste_27`, `teste_30` | `so_exportar` | dia 31 |
| `ativa` | nenhum | `em_atraso` | passou de `periodo_fim` |
| `em_atraso` | `atraso_1`, `atraso_3`, `atraso_6` | `so_exportar` | dia 8 depois do vencimento |
| `so_exportar` | `exportar_0` (entrada), `exportar_23`, `exportar_29` | `encerrada` | dia 30 |
| `encerrada` | `encerrada_0` (entrada) e o pedido de eliminação aos admins | nenhum | a eliminação é de uma entrega própria |
| `isenta`, `pausada` | o motor não olha (a conta suspensa também não) | | |

Regras: um estado por dia (nunca dois saltos no mesmo dia); cada aviso sai uma vez (chave única `(tenant_id, tipo, referencia)` em `assinatura_avisos`, com `referencia` = `assinatura_ciclo_ref`); se o motor ficou parado, ao voltar sai só o aviso mais recente devido e os anteriores ficam `pulado`; na transição, o aviso ainda devido no estado velho é registrado `pulado`. As transições para `so_exportar` e `encerrada` são "bloqueantes" e dependem de `bloqueioLiberado` (chave ligada e 7 dias depois da ligação); fora disso a conta fica "segurada" (`assinatura_historico`, tipo `segurada`) e entra no resumo.

**Motor** (`src/modules/assinatura/motor.ts`, `rodarMotor(db, agora, deps?)`): job `assinaturas-motor` às 08:00 de Brasília (`src/worker/assinatura.ts`). Uma transação `worker` por conta, com `FOR NO KEY UPDATE` no tenant e o marcador `app.assinatura_motor` (o gatilho `tenants_assinatura_da_admin` só aceita o `worker` com ele); a falha de uma conta vira `falhou` no histórico e tenta de novo no dia seguinte. Os e-mails (`assinatura_aviso`, um por e-mail da nutricionista) saem na mesma transação, e o "último dia" do aviso é `ate` (teste dia 30, atraso vencimento + 7, só exportar dia 29).

**Resumo aos admins** (`resumo.ts`, job `assinaturas-resumo` às 08:30): montado do que o motor gravou em `assinatura_historico`; idempotente por `assinatura_resumos (dia)`, marcado na mesma transação dos e-mails; sem a cobrança ligada não envia. Só nomes de consultório e estados, nunca dado de paciente.

**Como o bloqueio liga na Entrega 3:** a chave `cobranca_config.bloqueio_ligado` (só a admin, no contexto vazio) e `PAGAMENTO_DISPONIVEL` (`cobranca.ts`), que era `false` na Entrega 2 e passou a `true` na Entrega 3 ([§4.z](04-modulos-clinicos.md)); a ligação em lote (`ligarCobranca`) recusa enquanto o pagamento não existir e, na Entrega 3, também com o Asaas em `sandbox` ou sem a chave de produção. Na Entrega 3 o dono liga a chave depois da semana só avisando; o motor passa a modo `bloqueio` e as transições bloqueantes deixam de ser seguradas. O acesso do consultório vem de `getAcessoDoConsultorio`/`acessoDoConsultorio` (`acesso.ts`), e em `so_exportar` a sessão só alcança `/conta/exportacao-completa` e as rotas de `ROTAS_DO_SO_EXPORTAR` (guarda `acesso-guarda.test.ts` classifica cada arquivo que lê o status do tenant).

**Pausa e retomada** (`src/modules/plataforma/assinatura.ts`): pausar guarda `assinatura_pausa_de` e `assinatura_pausa_dias` (o dia do ciclo) e mantém o plano; `retomarCiclo` devolve o estado com `assinatura_estado_em = agora − pausa_dias` (no atraso, também `periodo_fim`), sem mexer em `assinatura_ciclo_ref`, por isso um aviso já enviado não sai de novo. Simulação automatizada de todo o ciclo (contas A, B, C, C2, D e o bloqueio desligado): `src/modules/assinatura/simulacao.test.ts`; no dev, `pnpm assinatura:simular <slug> <AAAA-MM-DD> [--ligar]` (recusa banco fora de 127.0.0.1/localhost; os e-mails vão ao Mailpit pelo worker do dev).

**Exportação completa do consultório** (`exportacao-completa.ts` e `exportacao-completa-job.ts`; página `/conta/exportacao-completa`, rota `api/painel/exportacao-completa`): a nutricionista pede (linha em `exportacoes_consultorio`) e o job `exportacao-consultorio` gera, por paciente, o ZIP da exportação do titular mais os CSVs do consultório (agenda, financeiro por `lancamentosDoConsultorio`) numa pasta `exportacoes-consultorio/<tenant>/<id>` do `DATA_DIR`; retomada por manifesto oculto `.progresso.json`; pronta vale 7 dias; pendente com mais de 2 h vira `falhou`. Cada arquivo baixado grava uma linha de auditoria. Funciona em `so_exportar` e com a conta aberta; conta fechada recusa. A pasta `exportacoes-consultorio/` fica fora do backup remoto (`--exclude '/exportacoes-consultorio/**'` no `rclone sync` de `scripts/backup/nutri-backup.sh`, como a exportação do titular): os arquivos são refeitos a partir do banco e não sobrevivem 30 dias no histórico (E2-09, revisão). Mudou o script, o dono reinstala no host (regra 10 do CLAUDE.md). Paciente do consultório anonimizado depois de `pronta_em` invalida a exportação inteira (os CSVs e os ZIPs têm os dados de antes): o download recusa todo arquivo dela com 404, sem auditoria (`anonimizadoDepoisDaExportacao`, sessão `nutri`), e a varredura diária `expirarExportacoesCompletas` (contexto `worker`) a marca `expirada` e apaga a pasta, mesmo dentro dos 7 dias (E2-09, revisão).

**Conta encerrada, sem eliminação:** ao entrar em `encerrada`, o motor grava o inventário (só contagens: pacientes, consultas, arquivos, bytes e lançamentos, `inventario.ts`) em `tenants.eliminacao_inventario`, marca `eliminacao_avisada_em` e manda o `eliminacao_pendente` a cada admin. **Nada é apagado** (guarda de teste até o dia 150 na simulação); a execução da eliminação (exclusão física, token do Google Agenda, funções do banco que exigem o prazo de guarda) está na lista "Pendências para a entrega da eliminação" do plano e precisa de entrega própria antes da primeira conta encerrada de verdade.

## 4.z Cobrança pelo Asaas (Planos e Cobrança, Entrega 3)

Spec `docs/superpowers/specs/2026-12-29-nutrideby-planos-e-cobranca-design.md`; plano `docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-3.md` (as "Decisões" citadas abaixo são as desse plano). Banco: migrations `0173` (tabelas e colunas) e `0174` (RLS, REVOKEs e gatilhos), só "expandir". Roteiro para o dono ligar em produção: `docs/operacao/cobranca-asaas.md`.

**Em uma frase:** o Asaas cobra e avisa; o NutriDeby nunca confia no aviso. Toda decisão sobre pagamento sai da **cobrança relida no Asaas**, não do corpo do webhook (regra 11 do `CLAUDE.md`).

**Peças (`src/modules/cobranca/`)**

| Arquivo | O que faz |
|---|---|
| `asaas/cliente.ts`, `config.ts`, `valores.ts` | Único ponto que fala com o Asaas. `config.ts` lê `ASAAS_AMBIENTE`, `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` (só os nomes; os valores ficam no Easypanel). Teste usa só `test/asaas-simulador.ts`: o CI não tem internet nem chave |
| `webhook.ts` e `src/app/api/webhooks/asaas/route.ts` | Recebe o aviso do Asaas |
| `eventos-job.ts` | Job `asaas-evento`: relê a cobrança e aplica |
| `aplicar.ts` | Aplica a situação da cobrança relida (a única que muda a assinatura, com o marcador do motor) |
| `renovacao.ts`, `conciliacao.ts`, `compensacao.ts` | Jobs das 07:00 e dos :30; espera do boleto |
| `pagamento.ts`, `troca.ts`, `cabe.ts`, `historico.ts` | Tela `/conta/pagamento`: pagar, trocar de plano, o que cabe, histórico |
| `nota-fiscal.ts` | Nota fiscal de serviço de cada pagamento |
| `regras/` | Regras puras, sem banco nem relógio: `periodo.ts`, `dias-uteis.ts`, `status.ts` |
| `textos.ts` | Textos de tela e e-mail (pt-BR) |

Fora dali: `src/modules/plataforma/{assinatura-asaas,renovacao,cancelamento,cobranca}.ts` (id do cliente e da assinatura no Asaas, troca agendada, cancelar a renovação, ligar a cobrança e o bloqueio) e `src/worker/cobranca.ts` (as filas e os horários).

### Estados da conta × pagamento

A conta tem um estado (§4.y). Quando um pagamento é confirmado (`aplicar.ts`), acontece isto:

| Estado antes do pagamento | O que o pagamento faz |
|---|---|
| `teste` | Vira `ativa`. O período começa **no dia do pagamento**; os dias que sobravam do teste não viram bônus (a tela avisa: "Ao pagar agora, o plano começa hoje.", Decisão 4) |
| `ativa` | Renovação: soma um ciclo ao fim do período (`adicionarCiclo(periodoFim)`), mantendo a data. Se esse novo fim já passou, o período começa hoje |
| `em_atraso` | Volta a `ativa`; mantém a data do ciclo, salvo o atraso longo (período começa hoje) |
| `so_exportar` | Volta a `ativa` na hora, com período a partir de hoje. Quem pagou nunca fica bloqueado |
| `encerrada` | Reabre o uso e volta a `ativa`, **se os dados ainda existem**. Com `dados_eliminados_em` gravado, não reabre e vai ao resumo: "pagou depois da eliminação: reembolsar" |
| `pausada` | Estende o período e **continua pausada** (a retomada volta a `ativa` com o período pago) |
| `isenta` | Só registra e avisa. Nada muda |

Um pagamento que não pode comprar período (conta `isenta`, pagamento de cobrança já cancelada com a conta em dia, assinatura antiga do Asaas) fica marcado `duplicidade` e vai ao resumo diário: "conferir e reembolsar". O reembolso é feito pelo dono, no painel do Asaas. Estorno do período atual cancela a renovação e põe o fim do período no dia do estorno; o motor leva a conta a `so_exportar` no dia seguinte (Decisão 16). Chargeback só registra (Decisão 23).

**Status da cobrança** (`regras/status.ts`; o CHECK `cobrancas_status_valido` tem os mesmos 8): `criando`, `agendada`, `pendente`, `vencida`, `paga`, `cancelada`, `estornada`, `falhou`. O status **só avança** (`podeIrPara`): `criando < agendada < pendente < vencida < paga < estornada`. `cancelada` sai de qualquer cobrança aberta; `falhou` só sai de `criando`; as duas só saem para `paga` (alguém pagou um boleto cancelado). Tradução do Asaas (`statusDoAsaas`): `CONFIRMED`, `RECEIVED` e `RECEIVED_IN_CASH` viram `paga`; `OVERDUE`, `vencida`; `REFUNDED`, `estornada`; `PENDING` e `AWAITING_RISK_ANALYSIS`, `pendente`; cobrança apagada no Asaas, `cancelada` (salvo se já estava paga ou estornada). O resto (`CHARGEBACK_*` etc.) não muda nada. Quem chama usa sempre `statusLocal`, nunca o status do Asaas direto.

**Uma cobrança aberta** (`criando`, `pendente` ou `vencida`) **por tipo e por consultório** (índice único parcial `cobrancas_uma_aberta`). Pedir outra forma de pagamento cancela a anterior no Asaas antes de criar a nova (Decisão 10). Os tipos são `periodo` (a mensalidade ou anuidade) e `diferenca` (a troca de plano).

### O fluxo do webhook

1. O Asaas chama `POST /api/webhooks/asaas` com o cabeçalho `asaas-access-token`. Sem `ASAAS_WEBHOOK_TOKEN` configurado, a rota responde 404; cabeçalho ausente ou diferente, 401 (a comparação é em tempo constante, também no tamanho); corpo maior que 64 KB, 413; JSON sem `id` ou `event`, 400.
2. **Grava só o id** do evento e o tipo (tabela `asaas_eventos`, sem `tenant_id`, fora da RLS), nunca o corpo. `on conflict do nothing`: o mesmo evento de novo responde 200 e não faz nada.
3. **Enfileira** o job `asaas-evento` na **mesma transação** que gravou o id (ou os dois existem, ou nenhum).
4. O job (`eventos-job.ts`) **relê a cobrança no Asaas** (`GET /v3/payments/{id}`), fora de transação. Acha o consultório pelo id do cliente do Asaas e aplica em `withTenant` com o papel `worker`. Só depois do commit marca o evento como processado. Se o worker cair no meio, a nova tentativa reaplica, e a aplicação é idempotente.
5. A aplicação trava a conta (`FOR NO KEY UPDATE`) antes de ler a cobrança, e o status só avança. Por isso `CONFIRMED` seguido de `RECEIVED`, o evento repetido e o `OVERDUE` que chega depois do pagamento estendem o período **uma vez só** e nunca desfazem um pagamento.
6. Eventos `INVOICE_*` (nota fiscal) seguem o mesmo caminho: o job relê a nota.

Nada vai ao log além da operação, do status HTTP e dos códigos de erro. Nenhum CPF/CNPJ, e-mail, nome nem corpo do Asaas.

### Renovação (todo dia, 07:00 de Brasília)

`renovacao.ts`, job agendado em `src/worker/cobranca.ts` (`0 7 * * *`, fuso `America/Sao_Paulo`). A cobrança do período seguinte nasce **10 dias antes** do fim do período (`ANTECEDENCIA_DA_RENOVACAO_DIAS`), para PIX, boleto e anual no cartão, e a nutricionista recebe o e-mail `cobranca_gerada`. Regras:
- Só cria se não houver cobrança `periodo` aberta (nunca cobrar duas vezes o mesmo período).
- Conta `ativa` sem ciclo (marcada pela admin) nunca é cobrada (Decisão 21).
- Troca agendada (descer de plano, mudar ciclo ou forma) é aplicada aqui. Descer que não cabe (por exemplo, mais de 30 pacientes ativos no Essencial) gera o aviso `troca_nao_aplicada`; a cobrança sai pelo plano atual e a renovação reconfere todo dia até o vencimento (Decisão 14).
- O anual no cartão é uma cobrança parcelada em até 3x, sem acréscimo, criada a cada ano (Decisão 3).
- A criação que estoura o prazo fica `criando`; a conciliação a acha pela referência (`cobrancas.id`).

### Conciliação (de hora em hora, aos :30)

`conciliacao.ts`, job `30 * * * *`. Roda também às 07:30, **antes do motor das 08:00**. Nada depende só do webhook. Por consultório:
1. `criando` com mais de 10 minutos é procurada no Asaas pela referência; sem nada e com mais de 30 minutos, vira `falhou`.
2. As cobranças da assinatura do cartão são aplicadas uma a uma; a `agendada` vira `pendente` na data.
3. A assinatura do Asaas de quem cancelou a renovação, ou está fora de `ativa` e `em_atraso`, é apagada (uma assinatura viva por consultório, Decisão 27).
4. Cada cobrança `agendada`, `pendente` ou `vencida` é relida e aplicada.
5. A `diferenca` aberta é cancelada depois do vencimento mais 3 dias úteis.
6. A nota fiscal que ficou parada há mais de 1 hora volta à fila.

Fora dos consultórios: os eventos do webhook parados há mais de 1 hora voltam à fila `asaas-evento`, e os com mais de 90 dias são apagados (Decisão 25).

### Proporcional da troca de plano

Subir de plano vale quando a **diferença** é paga: uma cobrança avulsa do tipo `diferenca`, à vista no PIX e no boleto, até 3x no cartão, vencendo em hoje + 3 dias. Fórmula (`diferencaProporcional`, em dias corridos, centavos, arredondada **para baixo**):

`(preço do plano novo − preço do atual) × dias que restam ÷ dias do período`

Os dias do período vão do **início gravado** (`assinatura_periodo_inicio`) ao fim, e não do "fim menos um ciclo", que erraria quando o fim cai no último dia do mês. Resultado 0 quando o plano novo não é maior ou quando não sobra dia. Diferença abaixo de R$ 5,00 (`VALOR_MINIMO_COBRANCA_CENTAVOS = 500`; a confirmar no sandbox) sobe na hora, sem cobrança. Valores que os testes fixam (`regras/periodo.test.ts`):

| Troca | Ciclo | Período (início → fim) | Hoje | Dias que restam / do período | Diferença |
|---|---|---|---|---|---|
| Essencial → Consultório | mensal | 31/01/2027 → 28/02/2027 | 14/02/2027 | 14 / 28 | R$ 20,00 |
| Essencial → Consultório | mensal | 28/01/2027 → 28/02/2027 | 14/02/2027 | 14 / 31 | R$ 18,06 |
| Consultório → Completo | mensal | 10/02/2028 → 10/03/2028 (ano bissexto) | 25/02/2028 | 14 / 29 | R$ 24,13 |
| Essencial → Consultório | anual | 01/03/2027 → 01/03/2028 (366 dias) | 01/09/2027 | 182 / 366 | R$ 198,90 |
| Essencial → Consultório | mensal | 15/12/2026 → 15/01/2027 | 31/12/2026 | 15 / 31 | R$ 19,35 |
| Completo → Essencial | qualquer | qualquer | qualquer | | R$ 0 (descer só na renovação) |
| qualquer subida | qualquer | no último dia (hoje = fim) | | 0 | R$ 0 |

Não há troca com qualquer cobrança aberta (Decisão 11); a `agendada` da assinatura do cartão não conta. Descer, mudar o ciclo e mudar a forma de pagamento valem **só na renovação**; descer só se couber (Essencial com até 30 pacientes ativos; sair do Completo exige recepção desativada).

### Dias úteis e compensação do boleto

`regras/dias-uteis.ts`. Dia útil é segunda a sexta fora dos feriados bancários nacionais: 01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12 e 31/12, mais Carnaval (segunda e terça), Sexta-feira Santa e Corpus Christi, calculados pela Páscoa do ano (`pascoa`, algoritmo de Meeus/Jones/Butcher). Feriado municipal não entra (a compensação conta um dia a menos nesse caso).

Com um boleto emitido e ainda no prazo, o bloqueio espera o **vencimento mais 3 dias úteis** (`DIAS_UTEIS_DE_COMPENSACAO`). `compensacao.ts` pega o maior vencimento entre os boletos `pendente` ou `vencida` do consultório; o motor da E2 passa o resultado como `compensacaoAte` à máquina de estados, e a transição bloqueante simplesmente não acontece até lá (não conta como "segurada pelo modo só avisa"). Exemplo: boleto vencendo na sexta 05/02/2027, véspera do Carnaval, só permite bloquear depois de 12/02/2027. A tolerância de 7 dias do atraso conta a partir do vencimento (E2).

### A cobrança `agendada` da assinatura do cartão

O mensal no cartão é uma **assinatura do Asaas**, que debita sozinha. O Asaas cria cada cobrança da assinatura 40 dias antes do vencimento, então há sempre duas abertas ao mesmo tempo. A que ainda não é devida fica `agendada` (Decisão 26): o vencimento é depois do fim do período pago **ou** a mais de 10 dias de hoje. Ela fica fora do índice `cobrancas_uma_aberta` e fora da regra "nenhuma troca com cobrança aberta", e a conciliação a promove a `pendente` quando entra nos 10 dias. `agendada` só existe com `asaas_assinatura_id` (CHECK `cobrancas_agendada_da_assinatura`). O cartão em si é digitado **na fatura do Asaas** (`invoiceUrl`): o NutriDeby nunca vê número de cartão (Decisão 1). Cobrança de uma assinatura antiga do mesmo cliente é registrada como `duplicidade`.

### Nota fiscal

A cada pagamento, o worker agenda a nota de serviço no Asaas (`POST /v3/invoices` com `payment`, job `asaas-nota`), com os dados fiscais da seção "Nota fiscal" do admin (`cobranca_config`, colunas `nf_*`). Sem eles preenchidos, a cobrança real não liga (spec §12.12). O webhook `INVOICE_*` só avisa; `nota-fiscal.ts` relê a nota e grava `nota_status` (`agendada`, `autorizada`, `erro`, `cancelada`), `nota_asaas_id` e `nota_url` na cobrança. A nutricionista vê o link no histórico de `/conta/pagamento`. Não usamos a configuração automática do painel do Asaas, que não cobre cobrança avulsa (Decisão 20).

### Liberação: sandbox só para consultórios de teste

`ASAAS_AMBIENTE` é `sandbox` ou `producao`, e a chave precisa do prefixo do ambiente (`$aact_hmlg_` ou `$aact_prod_`); chave errada derruba o boot com o **nome** da variável, nunca o valor. `ASAAS_BASE_TESTE` (o simulador do E2E) é recusada em produção. Cada cliente e cada cobrança guardam o ambiente, e nada de um ambiente é lido no outro (Decisão 19).

O sandbox pode rodar no servidor de produção, para testar a entrega dos webhooks no domínio real. Nesse caso (Decisão 28), `pagamentoLiberado` só abre `/conta/pagamento`, e os jobs só agem, para os consultórios da lista `cobranca_config.consultorios_de_teste`, que a admin define na seção Cobrança. Os outros veem "O pagamento pelo NutriDeby está indisponível no momento." e o link "Pagar ou trocar de plano" some. Assim nenhum CPF/CNPJ de cliente real vai ao sandbox. Na troca para `producao`, a lista é ignorada e a admin a esvazia. `ligarCobranca` recusa o sandbox.

**O que o CI não prova** (a confirmar no sandbox, Task 11 do plano): se as mensalidades seguintes do cartão são debitadas sozinhas, se o e-mail da nota continua saindo com as notificações do Asaas desligadas, o valor mínimo de cobrança, o comportamento do boleto cancelado e os nomes de alguns status. Eles estão marcados no plano.

**Glossário e índice:** termos novos (cobrança, diferença, agendada, conciliação) no [README](README.md).

## 4.8 Biblioteca NutriDeby (planos alimentares prontos)

Spec: `docs/superpowers/specs/2026-12-30-nutrideby-biblioteca-de-planos-design.md`; plano:
`docs/superpowers/plans/2026-12-30-nutrideby-biblioteca-de-planos.md`. Planos prontos da plataforma, iguais para todos os
consultórios, revisados por nutricionista. **Sem IA em execução** (`src/modules/biblioteca/sem-ia.test.ts`: pelo grafo de
imports, nada alcança a fila nem o cliente da IA). Só a nutricionista; a recepção e o paciente não acessam. Não confundir com
a "biblioteca do consultório" (§4.4.9).

**Sem nenhum plano no ar a biblioteca não aparece:** sem abas, sem botão, sem item em "Plano e cobrança", rotas do painel
"não encontrado" (`bibliotecaAberta`).

### Conteúdo e carga

| Peça | O que é |
|---|---|
| `conteudo/biblioteca/criterios/*.json` | Ficha de critérios por tipo (faixas de nutrientes, diferença máxima da substituição, fontes, aprovação) |
| `conteudo/biblioteca/planos/*.json` | Um plano por arquivo (nome = `codigo`), 5 ou 6 refeições, só TACO e os leites da USDA |
| `conteudo/biblioteca/alergenicos.json` | Alérgenos por alimento; o "Contém" do plano é conferido contra ele |
| `pnpm biblioteca:conferir` | Formato, critérios, energia (±5%), "Contém", padrão alimentar e substituições |
| `pnpm biblioteca:folha` | Folha HTML de cada ficha e plano para a revisão da nutricionista |
| `pnpm seed:biblioteca <migration>` | Gera a migration de dados (custom) só com planos e fichas **aprovados** (hash do conteúdo); a primeira carga exige 10 |

A carga é idempotente por `codigo`. `retirado_em` fica fora do upsert: uma nova carga não traz de volta um plano retirado.
Tirar um plano do ar é `retirado_em` numa migration; a app não grava nessas tabelas. O nome e o CRN de quem revisou ficam no
banco e não saem em tela nenhuma.

### Peças e telas

| Peça | O que faz |
|---|---|
| `consulta.ts` | `buscarNaBiblioteca` (texto sem acento, filtros; ordem: mais usados, título, energia; no paciente, antes disso a energia mais próxima da meta), `previaDaBiblioteca`, `bibliotecaAberta` |
| `alergias.ts` | `alergiasRegistradas`: respostas não vazias de anamneses e questionários que falem de alergia ou intolerância, com origem e data; leitura auditada. O sistema não compara alergias; sem resposta, a tela nunca diz "sem alergias" |
| `usar.ts` | `usarNoPaciente` (rascunho; meta = a do último cálculo ou vazia, nunca a do plano; um rascunho por paciente; paciente bloqueado não) e `copiarParaModelos` (modelo sem meta); o uso é contado na mesma transação |
| `totais.ts` | Somas por plano para o admin |
| `/painel/planos/biblioteca[/codigo]` | Abas "Biblioteca NutriDeby" e "Meus modelos"; busca por GET (só termos e opções); Objetivo, Condição, Padrão e Energia só oferecem o que algum plano no ar tem; a quantidade de resultados fica numa região de status fixa; prévia com o aviso de adaptar; "Copiar para meus modelos" |
| `/painel/pacientes/[id]/plano-alimentar/biblioteca[/bibliotecaId]` | "Usar plano da biblioteca"; o filtro é **no navegador**, sem URL (ao lado do id do paciente, a condição seria dado de saúde no log de acesso); a prévia leva o **id** (uuid) do plano da biblioteca, nunca o código, que diz a condição (`lerDaBiblioteca` com `{ id }`; código ou id inválido → não encontrado); aviso de adaptar; respostas de alergia; "Usar neste paciente" ou "Continuar o rascunho" |
| `/admin/biblioteca` | "Em pacientes" e "Em modelos" por plano, sem consultório, usuária ou paciente |

O aviso "Este plano é um ponto de partida: adapte ao paciente antes de publicar." (`MSG_BIBLIOTECA.adaptar`, spec §3) é
texto fixo da interface: aparece nas duas prévias, junto das ações, e na linha de origem do editor do plano do paciente
enquanto é rascunho. Não vai ao plano, ao app nem ao PDF. As `orientacoes` dos planos são copiadas e chegam ao paciente.

A cópia é independente (mudar ou retirar o plano não a altera), guarda `biblioteca_plano_id` e `biblioteca_versao`, que o
editor da nutricionista mostra ("Criado a partir da Biblioteca NutriDeby (versão N)") e o app e o PDF não. O plano de
paciente leva o selo de IA ([§10.13.4](10-ia.md#10134-selo-rn-117-a-d13-d16)). Banco: [cap. 2, §2.bb](02-banco-de-dados.md).
