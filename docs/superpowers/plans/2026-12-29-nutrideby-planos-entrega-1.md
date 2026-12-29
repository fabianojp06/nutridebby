# Planos e Cobrança — Entrega 1 (planos e limites, sem cobrança) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cada consultório passa a ter plano e estado de assinatura; o sistema libera ou limita os 7 recursos pagos por um ponto único e impede o 31º paciente ativo do Essencial — sem mudar nada para as contas atuais, que nascem `isenta`.

**Architecture:** a assinatura mora em três colunas novas de `tenants` (fora da RLS, como as outras chaves da admin), protegidas por gatilho; a regra "estado + plano → plano efetivo" existe uma vez em SQL (`app_plano_efetivo`, usada pelo gatilho do limite de pacientes) e uma vez em TS (`planoEfetivo`), com teste que compara as duas. O catálogo dos planos e o mapa recurso → plano mínimo ficam em código (`src/modules/planos/catalogo.ts`), para o dono revisar no PR. Cada ponto de entrada dos recursos pagos (action, módulo sob a trava do tenant, job que cria trabalho novo, página) chama `podeUsar`/`exigirRecurso`; uma guarda estática lista esses pontos.

**Tech Stack:** Node 24 · Next.js 16 (App Router) · PostgreSQL 16 · Drizzle · pg-boss · Vitest + Testcontainers.

**Spec:** `docs/superpowers/specs/2026-12-29-nutrideby-planos-e-cobranca-design.md` (aprovado pelo dono em 29/12/2026, 20:08). Cronograma vivo: https://claude.ai/artifact/BXP1ETtv6BycHSr76mu5n3 (etapas E1-01 a E1-08).

## Global Constraints

- Planos: `essencial`, `consultorio`, `completo`. Nomes na tela: "Essencial", "Consultório", "Consultório Completo".
- Preços (centavos): Essencial 4990 mensal / 49900 anual; Consultório 8990 / 89900; Completo 13990 / 139900. Na tela: "R$ 49,90 por mês" e "R$ 499 por ano" (anual sem centavos quando inteiro).
- Estados (`tenants.assinatura_estado`): `teste`, `ativa`, `em_atraso`, `so_exportar`, `encerrada`, `isenta`, `pausada`. Padrão `isenta`. Na Entrega 1 a admin só grava `isenta`, `ativa` e `pausada`.
- Plano efetivo: `isenta` e `teste` → `completo`; `ativa` e `em_atraso` → o `plano` (obrigatório nesses dois); `pausada` → `coalesce(plano, 'completo')`; `so_exportar` e `encerrada` → nenhum (nada liberado; o acesso a esses estados é da Entrega 2).
- Limite do Essencial: **30** pacientes com `patients.status = 'ativo'` (arquivado e bloqueado não contam). Constante `LIMITE_PACIENTES_ESSENCIAL = 30`, repetida no gatilho; o teste confere as duas.
- Recursos pagos e plano mínimo (spec §2): `ia_rascunho_plano`, `ia_resumo_historico`, `questionarios_pre_consulta`, `site_profissional` → `consultorio`; `recepcao`, `ia_leitura_laudos`, `ia_nutri_paciente` → `completo`. Tudo o que não está nesse mapa fica liberado em todos os planos (spec §12.7): agenda e página pública de agendamento, plano alimentar, exames, financeiro, app do paciente, documentos, modelos sugeridos pela IA.
- As liberações jurídicas (`iaLiberada`, `iaAtivadaEm`/aditivo por `estadoIaDoTenant`, `documentosLiberados` por `acessoComDocumentos`) **ficam onde estão** e continuam valendo por cima do plano (decisão do dono em 29/12: só a conferência do plano entra no ponto único).
- Trabalho já aceito antes de uma troca de plano termina: os jobs de IA não reconferem o plano; quem cria trabalho novo (pedido, envio automático) confere.
- Textos de interface em pt-BR. Nenhuma tela mostra preço a conta `isenta`.
- Regras do `CLAUDE.md` do repositório valem integralmente (withTenant, RLS, `FUNCOES_COM_PAPEL`, migrations com `DATABASE_URL_MIGRATOR` só no dev, nada de dado de saúde em log).
- Horário de Brasília em tudo que for data na tela.

## Review Focus

1. **Corrida no 30º paciente** (inclusive pelo agendamento público, sessão `publico`): dois cadastros ao mesmo tempo com 29 ativos — só um passa (trava por tenant no gatilho). Teste em Task 1.
2. **Desarquivar no limite:** o paciente arquivado que volta a `ativo` conta como cadastro novo e é recusado com 30 ativos, com a mesma mensagem. Teste em Task 4.
3. **Pedido público de pessoa nova no limite** (confirmação de pedidos desligada): a pessoa vê uma mensagem neutra ("Não foi possível concluir o agendamento online. Entre em contato com o consultório."), nada é gravado e nenhum dado do limite aparece para o público. Teste em Task 4.
4. **Recepção de um consultório que sai do Completo:** a sessão dela é recusada como desativada (falha fechada) e a página do aviso explica que o plano não inclui a recepção; a nutricionista continua entrando. Teste em Task 3E.
5. **Site publicado de um consultório que cai para o Essencial:** `/n/[slug]` deixa de mostrar o site e mostra só o agendamento (se ligado); a página não quebra. Teste em Task 3D.

---

## Mapa de arquivos

- `drizzle/0169_*.sql` (gerada) — colunas de `tenants`, CHECKs, `admin_actions` com a ação nova.
- `drizzle/0170_planos_gatilhos.sql` (custom) — `app_plano_efetivo`, gatilho `tenants_assinatura_da_admin`, gatilho `patients_limite_do_plano`.
- `src/db/schema/platform.ts` — colunas e CHECKs.
- `src/db/rls-guard.ts` — duas entradas em `FUNCOES_COM_PAPEL`.
- `src/db/planos-banco.test.ts` — testes de banco da Task 1.
- `src/modules/planos/catalogo.ts` — planos, preços, textos, mapa de recursos, limite.
- `src/modules/planos/recursos.ts` — ponto único (`planoEfetivo`, `podeUsar`, `exigirRecurso`, …).
- `src/modules/planos/limite.ts` — reconhecer o erro do limite, contar ativos.
- `src/modules/planos/entradas/{ia-nutri,ia-paciente,questionarios,site,recepcao,limite}.ts` — listas de pontos de entrada, uma por trilha.
- `src/modules/planos/pontos-de-entrada.test.ts` — guarda estática.
- `src/components/recurso-bloqueado.tsx` — o bloqueio com convite.
- `src/app/painel/configuracoes/plano/page.tsx` — tela "Plano e cobrança".
- `src/modules/plataforma/assinatura.ts` + `src/app/admin/contas/[id]/assinatura-form.tsx` — admin.

---

### Task 1 (E1-01): Esquema de planos e assinatura no banco

**Files:**
- Modify: `src/db/schema/platform.ts` (tabela `tenants`, linhas 4–90; `adminActions`, linhas 183–209)
- Create: `drizzle/0169_<nome gerado>.sql` (por `pnpm db:generate`), `drizzle/0170_planos_gatilhos.sql` (por `pnpm drizzle-kit generate --custom --name planos_gatilhos`)
- Modify: `src/db/rls-guard.ts` (`FUNCOES_COM_PAPEL`, ~linha 521)
- Test: `src/db/planos-banco.test.ts`

**Interfaces:**
- Produces: colunas `tenants.plano` (text, nulo), `tenants.assinatura_estado` (text, not null, default `'isenta'`), `tenants.assinatura_estado_em` (timestamptz, not null, default `now()`); no Drizzle `plano`, `assinaturaEstado`, `assinaturaEstadoEm`. Função SQL `app_plano_efetivo(estado text, plano text) RETURNS text` (IMMUTABLE). Erro do limite: SQLSTATE `P0001`, mensagem exata `limite de pacientes ativos do plano`. Erro da trava: `42501`, mensagem `só a admin muda o plano e a assinatura do consultório`. Ação `admin_actions.acao = 'definir_assinatura'` com `alvo_tenant_id` obrigatório.

- [ ] **Step 1: Escrever os testes de banco que falham** em `src/db/planos-banco.test.ts` (molde: `src/db/tenants-gatilho.test.ts`, com `makeDb(inject('appDatabaseUrl'))`, `novoTenant`, `novoPaciente`):
  - `consultório novo nasce isenta e sem plano` — `select plano, assinatura_estado from tenants` → `{ plano: null, assinatura_estado: 'isenta' }`.
  - `CHECKs` — `update tenants set assinatura_estado = 'ativa', plano = null` (contexto vazio) dá `23514` (`tenants_assinatura_plano_coerente`); `plano = 'ouro'` dá `23514` (`tenants_plano_valido`); `assinatura_estado = 'vencida'` dá `23514` (`tenants_assinatura_estado_valido`).
  - `app_plano_efetivo` — tabela dos 7 estados × (`null`, `essencial`, `consultorio`, `completo`) contra a regra das Global Constraints (`ativa`/`em_atraso` com `null` ficam fora: o CHECK impede).
  - `a nutricionista não muda plano nem assinatura` — em `withTenant(A.ctx)`, `update tenants set plano = 'completo'` dá `42501` com a mensagem da trava; o mesmo com `assinatura_estado` e `assinatura_estado_em`; mudar `antecedencia_min_h` continua passando.
  - `worker e contexto vazio mudam a assinatura` — passam.
  - `limite do Essencial` — tenant `ativa`/`essencial` com 30 pacientes `ativo`: o 31º `insert` (sessão `nutri`) dá `P0001` `limite de pacientes ativos do plano`; com 29 ativos + 5 arquivados passa; `update patients set status = 'ativo'` de um arquivado com 30 ativos dá `P0001`; tenant `isenta` com 31 passa; `update` de outra coluna de paciente ativo com 30 ativos passa; o 31º inserido na sessão `publico` (`withTenant({ tenantId, role: 'publico' })`) também dá `P0001`; o mesmo na sessão `recepcao`.
  - `corrida no 30º` — 29 ativos; dois `withTenant` concorrentes inserindo (`Promise.allSettled`): exatamente um `fulfilled` e um `rejected` com `P0001`.
  - `admin_actions aceita definir_assinatura só com alvo_tenant_id` — sem alvo dá `23514`.

- [ ] **Step 2: Rodar e ver falhar**
  Run: `pnpm vitest run src/db/planos-banco.test.ts`
  Expected: FAIL (colunas e funções não existem).

- [ ] **Step 3: Esquema Drizzle e migration gerada.** Em `tenants`: `plano: text('plano')`, `assinaturaEstado: text('assinatura_estado').notNull().default('isenta')`, `assinaturaEstadoEm: timestamp('assinatura_estado_em', { withTimezone: true }).notNull().defaultNow()`, com comentário curto citando a spec §6; CHECKs `tenants_plano_valido` (`plano is null or plano in ('essencial','consultorio','completo')`), `tenants_assinatura_estado_valido` (os 7 estados), `tenants_assinatura_plano_coerente` (`assinatura_estado not in ('ativa','em_atraso') or plano is not null`). Em `admin_actions`: `'definir_assinatura'` no `admin_actions_acao_valida` e nas duas listas de `admin_actions_alvo_coerente` que exigem `alvo_tenant_id` e proíbem `alvo_user_id`. Rodar `pnpm db:generate` (gera a 0169: só `ADD COLUMN` com default e troca de CHECK — padrão "expandir", nenhuma linha muda de comportamento).

- [ ] **Step 4: Migration custom 0170** (`pnpm drizzle-kit generate --custom --name planos_gatilhos`), com cabeçalho explicando o porquê, como a 0126:
  - `app_plano_efetivo(estado text, plano text)`: `LANGUAGE sql IMMUTABLE`, `SET search_path = pg_catalog, public, pg_temp`, `CASE` da regra.
  - `app_tenants_assinatura_da_admin()`, `BEFORE UPDATE ON tenants` (`CREATE TRIGGER tenants_assinatura_da_admin`): se `coalesce(app_current_role(), '') NOT IN ('', 'worker')` e `(NEW.plano, NEW.assinatura_estado, NEW.assinatura_estado_em) IS DISTINCT FROM (OLD...)`, `RAISE ... USING ERRCODE = '42501'`. Não reescreve `NEW`.
  - `app_patients_limite_do_plano()`, `BEFORE INSERT OR UPDATE OF status ON patients` (`CREATE TRIGGER patients_limite_do_plano`), `SECURITY INVOKER`, `SET search_path = pg_catalog, public, pg_temp`: só age quando `NEW.status = 'ativo'` e (`TG_OP = 'INSERT'` ou `OLD.status IS DISTINCT FROM 'ativo'`); lê `app_plano_efetivo(assinatura_estado, plano)` de `tenants` pelo `NEW.tenant_id`; se for `essencial`, `pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext(NEW.tenant_id::text))`, conta `patients` do tenant com `status = 'ativo' and id <> NEW.id` e, se `>= 30` (comentário: `LIMITE_PACIENTES_ESSENCIAL`, `src/modules/planos/catalogo.ts`), `RAISE EXCEPTION 'limite de pacientes ativos do plano' USING ERRCODE = 'P0001'`. Comentário: a contagem roda com a RLS da sessão — `nutri`, `recepcao` (paciente ativo é visível a ela), `worker` e `publico` (`gravarPedido` insere a pessoa nova na sessão `publico`, `comoPublico`, agendamento-publico.ts:312/377; ela tem `select` em `patients` só com a `tenant_isolation`, 0051:67) veem todos os ativos do tenant; as sessões de paciente e de conta não inserem nem reativam paciente.

- [ ] **Step 5: `FUNCOES_COM_PAPEL`** em `src/db/rls-guard.ts`: `app_tenants_assinatura_da_admin: { decisao: 'recusa', motivo: 'plano e assinatura só pela admin e pelo worker (Planos, Entrega 1)' }` e `app_patients_limite_do_plano: { decisao: 'sem mudança', motivo: 'o limite do plano vale igual para a nutricionista e a recepção' }`.

- [ ] **Step 6: Aplicar no dev e rodar**
  Run: `pnpm db:migrate && pnpm vitest run src/db/planos-banco.test.ts src/db/rls-guard.test.ts src/db/tenants-gatilho.test.ts src/db/migrate.test.ts`
  Expected: PASS.

- [ ] **Step 7: Commit** — `feat(planos): plano e assinatura em tenants, limite do Essencial no banco (E1-01)`

---

### Task 2 (E1-02): Ponto único de recursos por plano

**Files:**
- Create: `src/modules/planos/catalogo.ts`, `src/modules/planos/recursos.ts`, `src/modules/planos/limite.ts`, `src/modules/planos/entradas/{ia-assistente,ia-nutri,questionarios,site,recepcao,limite}.ts`, `src/modules/planos/pontos-de-entrada.test.ts`, `src/components/recurso-bloqueado.tsx`, `test/planos.ts`
- Test: `src/modules/planos/recursos.test.ts`, `src/modules/planos/limite.test.ts`, `src/components/recurso-bloqueado.test.tsx`

**Interfaces:**
- Consumes: colunas da Task 1.
- Produces:
  - `catalogo.ts`: `PLANOS = ['essencial','consultorio','completo'] as const`, `type Plano`; `ESTADOS_ASSINATURA` (os 7) e `type EstadoAssinatura`; `LIMITE_PACIENTES_ESSENCIAL = 30`; `CATALOGO: Record<Plano, { nome: string; paraQuem: string; mensalCentavos: number; anualCentavos: number; limitePacientesAtivos: number | null; inclui: readonly string[] }>` com os textos da spec §2 ("Está começando a atender", "Tem agenda cheia e quer ganhar tempo", "Tem recepção"; "inclui" em itens: Essencial = agenda, plano alimentar, exames, financeiro, app do paciente; Consultório = "Tudo do Essencial" + rascunho de plano com IA, resumo do histórico com IA, questionários antes da consulta, site profissional; Completo = "Tudo do Consultório" + acesso da recepção, leitura de laudos com IA, IA Nutri para o paciente); `RECURSO_PLANO_MINIMO = { ia_rascunho_plano: 'consultorio', ia_resumo_historico: 'consultorio', questionarios_pre_consulta: 'consultorio', site_profissional: 'consultorio', recepcao: 'completo', ia_leitura_laudos: 'completo', ia_nutri_paciente: 'completo' } as const`, `type Recurso = keyof typeof RECURSO_PLANO_MINIMO`; `NOME_DO_RECURSO: Record<Recurso, string>` ("Rascunho de plano com IA", "Resumo do histórico com IA", "Questionários antes da consulta", "Site profissional", "Acesso da recepção", "Leitura de laudos com IA", "IA Nutri para o paciente"); `formatarPreco(centavos: number): string`.
  - `recursos.ts`: `type AssinaturaDoTenant = Pick<TenantRow, 'plano' | 'assinaturaEstado'>`; `planoEfetivo(t): Plano | null`; `podeUsar(t, r: Recurso): boolean`; `recursosDoConsultorio(t): Record<Recurso, boolean>`; `limiteDePacientes(t): number | null`; `class RecursoForaDoPlano extends Error { readonly recurso: Recurso }`; `exigirRecurso(t, r): void` (lança `RecursoForaDoPlano`); `COLUNAS_DA_ASSINATURA = { plano: tenants.plano, assinaturaEstado: tenants.assinaturaEstado }` (para os `select` que já leem `tenants`).
  - `limite.ts`: `MENSAGEM_LIMITE_PACIENTES = 'Seu plano Essencial permite até 30 pacientes ativos. Arquive um paciente para liberar uma vaga ou veja os planos em Configurações › Plano e cobrança.'`; `ehLimiteDePacientes(err: unknown): boolean` (SQLSTATE `P0001` e a mensagem da Task 1, pela cadeia de `cause` como `src/db/errors.ts`; o `P0001` está em `MENSAGEM_SEGURA`, errors.ts:33); `class LimiteDePacientesError extends Error` (mensagem `MENSAGEM_LIMITE_PACIENTES`); `pacientesAtivos(tx: Tx, tenantId: string): Promise<number>`.
  - `entradas/*.ts`: cada um exporta `ENTRADAS: readonly { arquivo: string; recurso: Recurso | 'limite' }[]`, vazio nesta tarefa (as trilhas da Task 3 preenchem — um arquivo por trilha, para não haver conflito).
  - Textos fixos (todos em `catalogo.ts`, nenhuma trilha acrescenta outro): `TEXTO_FORA_DO_PLANO_API = 'Este recurso não faz parte do plano do consultório.'` (403 das rotas); `TEXTO_IA_NUTRI_INDISPONIVEL = 'A IA Nutri não está disponível no momento.'` (portal); `TEXTO_RECEPCAO_FORA_DO_PLANO = 'O plano do consultório não inclui o acesso da recepção. Fale com a nutricionista responsável.'`; `TEXTO_AGENDAMENTO_ONLINE_INDISPONIVEL = 'Não foi possível concluir o agendamento online. Entre em contato com o consultório.'`.
  - `test/planos.ts`: `definirAssinaturaDeTeste(db: Db, tenantId: string, estado: EstadoAssinatura, plano: Plano | null): Promise<void>` (UPDATE no contexto vazio) e `ASSINATURA_ISENTA = { plano: null, assinaturaEstado: 'isenta', assinaturaEstadoEm: new Date(0) } as const` para espalhar nas fixtures parciais `as TenantRow` dos testes (há 63; sem os campos, `planoEfetivo` dá `null` e o recurso aparece bloqueado). Cada trilha acrescenta `...ASSINATURA_ISENTA` nas fixtures dos testes que ela toca e roda os testes da área.
  - `recurso-bloqueado.tsx`: `<RecursoBloqueado recurso={r} planoAtual={Plano | null} />` (server component): título "{NOME_DO_RECURSO[r]}", texto "Este recurso faz parte do plano {CATALOGO[min].nome}. O plano do seu consultório é o {CATALOGO[atual].nome}." e o link "Ver o plano do consultório" para `/painel/configuracoes/plano`. Nada de erro, nada some.

- [ ] **Step 1: Testes que falham**
  - `recursos.test.ts`: `planoEfetivo` nos 7 estados × planos (mesma tabela da Task 1); `podeUsar({ assinaturaEstado: 'ativa', plano: 'essencial' }, 'site_profissional') === false`; `podeUsar(ativa/consultorio, 'site_profissional') === true`; `podeUsar(ativa/consultorio, 'recepcao') === false`; `podeUsar(isenta/null, r) === true` para todo `r`; `podeUsar(so_exportar/completo, r) === false`; `exigirRecurso` lança `RecursoForaDoPlano` com `.recurso`; `limiteDePacientes(ativa/essencial) === 30` e `null` nos outros planos efetivos; **paridade com o SQL**: em teste de banco (no mesmo arquivo, com `makeDb`), para cada combinação válida, `select app_plano_efetivo($1,$2)` igual a `planoEfetivo`; e o gatilho da Task 1 recusa no `LIMITE_PACIENTES_ESSENCIAL + 1`-ésimo (já coberto: aqui só `expect(LIMITE_PACIENTES_ESSENCIAL).toBe(30)` e a leitura do texto da 0170 contendo `>= 30`).
  - `limite.test.ts`: `ehLimiteDePacientes` verdadeiro para o erro real do banco (inserir o 31º) embrulhado como o Drizzle embrulha; falso para outro `P0001`; `pacientesAtivos` conta só `ativo`.
  - `recurso-bloqueado.test.tsx`: renderiza o nome, os dois planos e o link (molde dos testes de componente do repositório).
  - `pontos-de-entrada.test.ts`: para cada item de todas as `ENTRADAS`, o arquivo existe e o texto contém `podeUsar(` ou `exigirRecurso(` com `'<recurso>'` (ou `ehLimiteDePacientes(`/`LimiteDePacientesError` quando `recurso === 'limite'`); e nenhum arquivo aparece duas vezes. Limite conhecido, escrito no comentário do teste: a guarda só confere os arquivos listados — um ponto de entrada esquecido não aparece; a defesa contra isso é o teste de módulo de cada trilha.
- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run src/modules/planos src/components/recurso-bloqueado.test.tsx` → FAIL.
- [ ] **Step 3: Implementar** os quatro arquivos de `src/modules/planos/` e o componente, com as assinaturas acima (`planoEfetivo` é um `switch` sobre o estado; ordem dos planos `essencial < consultorio < completo` para o `podeUsar`).
- [ ] **Step 4: Rodar** — mesmo comando → PASS; `pnpm typecheck && pnpm lint` → sem erro.
- [ ] **Step 5: Commit** — `feat(planos): ponto único de recursos por plano e bloqueio com convite (E1-02)`

---

### Task 3 (E1-03): Conferência do plano em cada ponto de entrada

Cinco trilhas independentes (arquivos que não se cruzam), cada uma com o seu `src/modules/planos/entradas/<trilha>.ts`. Padrão das três camadas:
- **Página**: `if (!podeUsar(tenant, r)) return <RecursoBloqueado recurso={r} planoAtual={planoEfetivo(tenant)} />` antes de qualquer leitura de dado.
- **Action / rota**: `exigirRecurso(acesso.tenant, r)` logo depois do `require*`.
- **Módulo** (a defesa que vale): no `select` de `tenants` que já existe sob a trava (`for update`/`for share`), acrescentar `...COLUNAS_DA_ASSINATURA` e `exigirRecurso(t, r)`; onde o módulo não lê `tenants`, ler com `COLUNAS_DA_ASSINATURA` na mesma transação.
Cada trilha: escreve o teste que falha com um tenant `ativa`/`essencial` (ou `ativa`/`consultorio` para os do Completo), vê falhar, implementa, roda os testes da área, preenche o seu `ENTRADAS`, roda `pnpm vitest run src/modules/planos/pontos-de-entrada.test.ts`, commita `feat(planos): <área> conferida pelo plano (E1-03)`. Teste extra em toda trilha: o mesmo fluxo com tenant `isenta` continua passando (nada muda para as contas atuais).

#### Task 3A — IA da nutricionista: `ia_rascunho_plano`, `ia_resumo_historico`, `ia_leitura_laudos` (entradas: `entradas/ia-assistente.ts`)
**Files (Modify):** `src/modules/ia/tarefas.ts` (`criarTarefaDoAssistente` ~:95 — recurso pelo tipo, num `switch` exaustivo sobre o tipo (sem `default`, para o tipo novo quebrar a compilação): `rascunho_plano` → `ia_rascunho_plano`, `resumo_historico` → `ia_resumo_historico`, `leitura_bioimpedancia` (chamado por bioimpedancia/pedido.ts:112 e :169) → `ia_leitura_laudos`; `pedirLeituraExame` ~:147 → `ia_leitura_laudos`), `src/modules/ia/bioimpedancia/pedido.ts` (`importarRelatorio` :76, `lerDeNovo` :144 → `ia_leitura_laudos`), `src/app/painel/pacientes/[id]/plano-alimentar/rascunho-ia/{actions.ts,page.tsx}`, `src/app/painel/pacientes/[id]/resumo-ia/{actions.ts,page.tsx}`, `src/app/painel/pacientes/[id]/exames/actions.ts` (`pedirLeituraAction`), `src/app/painel/exames-recebidos/[id]/actions.ts` (`aceitarEnvioAction`: sem o recurso, aceita o envio **sem** pedir a leitura), `src/app/api/painel/pacientes/[id]/avaliacoes/importacoes/route.ts` (403 com `{ erro: TEXTO_FORA_DO_PLANO_API }`), `src/app/painel/pacientes/[id]/antropometria/actions.ts` (`lerDeNovoBiaAction`), `src/app/painel/pacientes/[id]/ia-assistente.ts` e `antropometria/leitura-bia.tsx` (botões viram `RecursoBloqueado` ou somem para o convite da página).
**Tests:** em `src/modules/ia/tarefas.test.ts`, `rascunho-ia.test.ts`, `resumo.test.ts`, `src/modules/ia/bioimpedancia/*.test.ts`: `ativa/essencial` → `RecursoForaDoPlano` e nenhuma linha em `ia_tarefas`; `ativa/consultorio` pede rascunho e resumo mas não a leitura; `isenta` pede tudo. Jobs (`rascunho-job.ts`, `resumo-job.ts`, `leitura-job.ts`, `bioimpedancia/job.ts`) **não** mudam.
**Não muda:** `modelos-sugeridos.ts` e `ativacao.ts` (fora do mapa).

#### Task 3B — IA Nutri do paciente: `ia_nutri_paciente` (entradas: `entradas/ia-nutri.ts`)
**Files (Modify):** `src/modules/ia/nutri-paciente/estado.ts` (`estadoIaNutriDoTenant` :20: o `Pick` do parâmetro ganha `plano` e `assinaturaEstado`; estado novo `fora_do_plano` no tipo `EstadoIaNutriTenant`, conferido depois de `if (base !== 'ativa') return 'sem_ia'` e antes do ramo `pausada` (`ia.nutriDesligada || pausa.pausadaEm || !ia.destino`); os chamadores — conversa.ts:54/107/170, job.ts:94, participacao.ts:37 — já leem o tenant com `select()` completo; ele já é o ponto de decisão do portal, das actions e do job), `src/modules/ia/nutri-paciente/participacao.ts` (`ativarIaNutri` :33, `liberarPaciente` :63: `exigirRecurso`), `src/app/painel/configuracoes/ia-nutri-secao.tsx` (com `fora_do_plano`, `RecursoBloqueado`), `src/app/painel/configuracoes/actions.ts` (`ativarIaNutriAction` :83), `src/app/painel/pacientes/[id]/ia-nutri/actions.ts`, e o texto do estado novo onde o portal mapeia os estados (`src/app/p/(portal)/plano/ia/page.tsx`): `TEXTO_IA_NUTRI_INDISPONIVEL` (o paciente não vê nada de plano), e `src/app/painel/pacientes/[id]/ia-nutri/page.tsx` mostra `RecursoBloqueado`.
**Tests:** `nutri-paciente/estado.test.ts` (o estado novo na ordem certa), `participacao.test.ts` (`ativa/consultorio` não ativa nem libera), e o job `processarPerguntaIaNutri` já recusa pelo portão quando o estado não é ativo — teste: pergunta pendente de tenant que caiu para o Consultório não sai para o provedor.

#### Task 3C — Questionários antes da consulta: `questionarios_pre_consulta` (entradas: `entradas/questionarios.ts`)
**Files (Modify):** `src/modules/questionarios/envios.ts` (`enviarQuestionario` :183, `reenviar` :229), `src/modules/questionarios/modelos.ts` (`configurarEnvioAutomatico` :202), `src/modules/questionarios/automatico-job.ts` (pular **só** o `criar(...)` do tenant sem o recurso, usando a leitura do tenant que já existe em :183; a manutenção do mesmo laço — expirar, cancelar, realinhar — continua rodando para os envios já feitos), `src/app/painel/pacientes/[id]/anamnese/questionarios/{actions.ts,page.tsx}`, `src/app/painel/questionarios/{actions.ts,page.tsx,novo/page.tsx,[modeloId]/page.tsx}`, `src/app/painel/agenda/consultas/[id]/questionario-da-consulta.tsx` (sem o recurso, o bloco mostra `RecursoBloqueado`).
**Não muda:** a resposta do paciente (`link.ts`, `src/app/api/questionario/[token]/route.ts`, `src/app/api/p/questionarios/[envioId]/route.ts`, `paciente.ts`): o envio já feito continua respondível; `cancelarEnvioAction` continua liberada (só encerra).
**Tests:** `envios.test.ts` (`ativa/essencial` não envia nem reenvia; nada gravado), `modelos.test.ts`, `automatico-job.test.ts` (tenant `ativa/essencial` com consulta elegível não recebe envio novo, **e o envio que ele já tinha expira no prazo**; tenant `isenta` recebe).

#### Task 3D — Site profissional: `site_profissional` (entradas: `entradas/site.ts`)
**Files (Modify):** `src/modules/site/site.ts` (`salvarSite` :230, `publicarSite` :246; `tirarDoAr` :262 continua liberado), `src/modules/site/publico.ts` (`carregarSitePublico` :110 devolve `null` quando o tenant não tem o recurso — o mesmo caminho do site não publicado), `src/app/painel/site/{actions.ts,page.tsx,previa/page.tsx,opinioes/page.tsx,opinioes/actions.ts}`, `src/app/api/painel/site/foto/route.ts` (POST; DELETE liberado), `src/app/p/(portal)/opiniao/actions.ts` (`enviarOpiniao`, `src/modules/site/opinioes.ts:295`: sem o recurso, recusa com a mensagem genérica que o portal já usa para envio indisponível), `src/modules/site/opinioes.ts` (`conviteDaOpiniao` :182 devolve nulo sem o recurso — o portal deixa de convidar; `alterarOpiniao` :367 com `exigirRecurso`).
**Não muda:** o agendamento público (`agendamentoPublicoAtivo`, `agendamento-publico.ts`, `/api/n/[slug]/*`) — fora do mapa.
**Tests:** `site.test.ts` (`ativa/essencial` não salva nem publica; tira do ar), `publico.test.ts` (site publicado de tenant `ativa/essencial` → `carregarSitePublico` nulo; com agendamento ligado, `/n/[slug]` mostra só o agendamento — Review Focus 5), `opinioes.test.ts`.

#### Task 3E — Recepção: `recepcao` (entradas: `entradas/recepcao.ts`)
**Files (Modify):** `src/lib/session-rules.ts` (`evaluateSession`: entrada nova `recepcaoNoPlano?: boolean`; `desativada` passa a ser verdadeira também com `role === 'recepcao' && input.recepcaoNoPlano === false`), `src/lib/session.ts` e `src/lib/api-auth.ts` (passar `recepcaoNoPlano: tenant ? podeUsar(tenant, 'recepcao') : undefined`), a página de `ACESSO_DESATIVADO_PATH` (`src/app/conta/acesso-desativado/page.tsx`: com o plano sem a recepção, `TEXTO_RECEPCAO_FORA_DO_PLANO`; sem o aceite do termo, nada muda), `src/modules/plataforma/equipe.ts` (`convidarRecepcao` :112, `reenviarConviteRecepcao` :172, `reativarRecepcao` :237 e a função de módulo que muda a permissão, chamada por `permissaoAction`: `exigirRecurso`; desativar continua liberado), `src/app/painel/configuracoes/equipe/{page.tsx,actions.ts}` (página: `RecursoBloqueado` com `EQUIPE_LIGADA`; actions `convidarAction`, `reenviarAction`, `permissaoAction`, `reativarAction`), `src/modules/plataforma/convites.ts` (`aceitarConvite`, convite tipo `recepcao`: recusa com a mensagem de convite inválido que já existe).
**Tests:** `session-rules.test.ts` (recepção ativa, termo aceito, `recepcaoNoPlano: false` → `desativada`, e na página do aviso `ok`; nutricionista do mesmo tenant `ok` — Review Focus 4), `equipe.test.ts` (`ativa/consultorio` não convida nem reativa), `convites.test.ts`.

#### Task 3F — Limite de 30 pacientes nos caminhos de cadastro (E1-04; entradas: `entradas/limite.ts`)
Ver Task 4.

---

### Task 4 (E1-04): Limite de 30 pacientes ativos — mensagens nos caminhos de cadastro

**Files (Modify):** `src/modules/pacientes/pacientes.ts` (`criarPaciente` :165, ramos :177 e :204), `src/app/painel/pacientes/actions.ts` (`criarPacienteAction` :32, `reativarDaListaAction` :121), `src/modules/pacientes/lgpd.ts` (`desarquivarPaciente` :90), `src/app/painel/pacientes/[id]/privacidade/actions.ts` (`desarquivarAction` :39), `src/modules/agenda/agendamento-publico.ts` (`gravarPedido` :295, `aceitarPedidoPublico` :525), `src/modules/agenda/solicitacoes.ts` (`aceitarSolicitacao` :233), `src/app/painel/agenda/solicitacoes/actions.ts`, `src/app/painel/pacientes/novo/page.tsx`, `src/app/painel/pacientes/page.tsx`, `src/app/painel/pacientes/paciente-form.tsx` e o componente da aba Privacidade que chama `desarquivarAction`.
**Interfaces:** Consumes `ehLimiteDePacientes`, `MENSAGEM_LIMITE_PACIENTES`, `limiteDePacientes`, `pacientesAtivos` (Task 2).

- [ ] **Step 1: Testes que falham** (tenant `ativa`/`essencial` com 30 ativos):
  - `criarPaciente` **lança** `PacienteError({ geral: MENSAGEM_LIMITE_PACIENTES })` (o erro que ela já lança, pacientes.ts:104-110; se `PacienteError` não tiver o campo `geral`, acrescentá-lo e mostrá-lo no topo do `paciente-form.tsx`), para a nutricionista e para a recepção; nada gravado.
  - `desarquivarPaciente` (lgpd.ts:90, hoje `void`) **lança** `LimiteDePacientesError`; `desarquivarAction` (privacidade/actions.ts:39) o converte em aviso na aba Privacidade (estado da action com a mensagem, mostrado pelo componente da aba); `reativarDaListaAction` (pacientes/actions.ts:121, que redireciona por `urlDaLista`) leva o aviso por um parâmetro novo de `urlDaLista` (`aviso=limite`), que a lista mostra como `MENSAGEM_LIMITE_PACIENTES` — Review Focus 2.
  - `aceitarPedidoPublico` (pessoa nova): a mesma mensagem para a nutricionista; o pedido continua aguardando.
  - `gravarPedido` (pessoa nova, confirmação desligada, sessão `publico`): devolve ao público `TEXTO_AGENDAMENTO_ONLINE_INDISPONIVEL` no formato de estado que `concluir` já devolve, sem gravar consulta nem paciente — Review Focus 3. Pessoa já cadastrada agenda normalmente.
  - Tenant `isenta` com 31 ativos: tudo passa.
- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run src/modules/pacientes src/modules/agenda/agendamento-publico.test.ts src/modules/agenda/solicitacoes.test.ts src/app/painel/pacientes` → FAIL.
- [ ] **Step 3: Implementar** — em cada caminho, `catch` do erro com `ehLimiteDePacientes(err)` → o erro ou o aviso descrito no Step 1; o gatilho é a defesa (nada de contar antes de inserir, salvo para a tela). Em `pacientes/page.tsx`, com `limiteDePacientes(tenant) !== null`, o contador "{n} de 30 pacientes ativos" ao lado de "Novo paciente"; em `novo/page.tsx`, com o limite atingido, o aviso `MENSAGEM_LIMITE_PACIENTES` no lugar do formulário.
- [ ] **Step 4: Rodar** — mesmo comando → PASS. Preencher `entradas/limite.ts` (os módulos com `ehLimiteDePacientes`) e rodar a guarda.
- [ ] **Step 5: Commit** — `feat(planos): limite de 30 pacientes ativos do Essencial nos cadastros (E1-04)`

---

### Task 5 (E1-05): Recurso fora do plano bloqueado com convite — conferência visual

Coberto pelas páginas da Task 3 (o componente é da Task 2). Esta tarefa só fecha a lista: cada `page.tsx` citado nas trilhas 3A–3E (incluindo `pacientes/[id]/ia-nutri/page.tsx`, `questionarios/novo` e `questionarios/[modeloId]`) mostra `RecursoBloqueado` para `ativa/essencial`.
- [ ] **Step 1:** teste de página por área (molde `src/app/painel/pacientes/page.test.ts`): renderizar a página com tenant `ativa/essencial` e conferir o texto "Este recurso faz parte do plano Consultório" (ou "Consultório Completo").
- [ ] **Step 2:** `pnpm vitest run src/app/painel` → PASS.
- [ ] **Step 3: Commit** — `test(planos): páginas dos recursos pagos com o convite (E1-05)`

---

### Task 6 (E1-06): Tela "Plano e cobrança" (somente leitura)

**Files:** Create `src/app/painel/configuracoes/plano/page.tsx`, `src/app/painel/configuracoes/plano/page.test.ts`; Modify `e2e/painel-rotas.ts` (rota nova, exigida por `src/app/painel/rotas-axe.test.ts`), `src/modules/busca/telas.ts` (o href novo no catálogo da busca, exigido por `src/modules/busca/telas.test.ts:104`), `src/app/painel/configuracoes/page.tsx` (entrada nova em `CARTOES`, linhas 17–47: título "Plano e cobrança", descrição "O plano do consultório e o que ele inclui.", href `/painel/configuracoes/plano`).
**Interfaces:** Consumes `requireNutri`, `planoEfetivo`, `limiteDePacientes`, `pacientesAtivos`, `CATALOGO`, `formatarPreco`.

- [ ] **Step 1: Testes que falham** (`page.test.ts`):
  - `isenta`: mostra "Isento de cobrança", "Seu consultório não paga pelo NutriDeby." e a lista do Consultório Completo; **nenhum** "R$" na página; uso "{n} pacientes ativos".
  - `ativa/essencial` com 22 ativos: "Essencial", "22 de 30 pacientes ativos", a lista do Essencial e "R$ 49,90 por mês ou R$ 499 por ano".
  - `pausada` sem plano: "Pausado" e a lista do Completo, sem preço.
  - Recepção não abre (`requireNutri` redireciona).
- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run src/app/painel/configuracoes/plano` → FAIL.
- [ ] **Step 3: Implementar** a página (server component, sem formulário; título "Plano e cobrança"; nesta entrega não há botão de pagar).
- [ ] **Step 4: Rodar** — `pnpm vitest run src/app/painel/configuracoes/plano src/app/painel/rotas-axe.test.ts src/modules/busca/telas.test.ts` → PASS.
- [ ] **Step 5: Commit** — `feat(planos): tela Plano e cobrança, somente leitura (E1-06)`

---

### Task 7 (E1-07): Admin — estado da assinatura, isenta e pausada

**Files:** Create `src/modules/plataforma/assinatura.ts`, `src/modules/plataforma/assinatura.test.ts`, `src/app/admin/contas/[id]/assinatura-form.tsx`; Modify `src/modules/plataforma/contas.ts` (SQL `LINHA_DA_CONTA`, tipo `ContaResumo` :145, usados por `listarContas` :221 e `contaPorId` :259: acrescentar `plano`, `assinatura_estado`, `assinatura_estado_em`) e `src/modules/plataforma/contas.test.ts`, `src/app/admin/actions.ts` (action nova ao lado de `definirIaAction` :106), `src/app/admin/contas/[id]/page.tsx` (seção "Plano e assinatura" junto às de documentos e IA, linhas ~121–150), a lista de contas do admin (`src/app/admin/page.tsx`, que exibe `listarContas`: coluna "Assinatura" com "Isenta", "Ativa · Essencial" etc.).
**Interfaces:**
- Produces: `definirAssinatura(db: Db, input: { adminUserId: string; tenantId: string; estado: 'isenta' | 'ativa' | 'pausada'; plano: Plano | null }): Promise<{ ok: true } | { erro: string }>` — numa transação no contexto vazio (molde `definirIaLiberada`, `contas.ts:303`): valida (`ativa` sem plano → `{ erro: 'Escolha o plano da conta ativa.' }`; `isenta` grava `plano = null`, para a tela não mostrar um plano que não vale), `update tenants set plano, assinatura_estado, assinatura_estado_em = now()` (a data só muda se o estado mudar), `insert admin_actions (acao 'definir_assinatura', alvo_tenant_id, origem 'admin', admin_user_id)`.
- Consumes: `CATALOGO`, `ESTADOS_ASSINATURA`.

- [ ] **Step 1: Testes que falham** (`assinatura.test.ts`): marca `ativa/essencial` e grava a ação; `ativa` sem plano devolve o erro e não grava; `pausada` sem plano aceita; trocar só o plano mantém `assinatura_estado_em`; `isenta` com plano escolhido grava `plano` nulo; o limite passa a valer na hora para o tenant marcado (31º recusado).
- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run src/modules/plataforma/assinatura.test.ts` → FAIL.
- [ ] **Step 3: Implementar** módulo, action (com a mesma conferência de admin que `definirIaAction` usa) e formulário (dois `select`: "Situação" — Isenta, Ativa, Pausada; "Plano" — Nenhum, Essencial, Consultório, Consultório Completo; botão "Salvar plano e assinatura"); a página mostra também "Desde {data no fuso de Brasília}". Action: `definirAssinaturaAction(tenantId: string, form: FormData): Promise<void>` com `requireUser(['admin'], '/admin')`, como `definirIaAction` (`src/app/admin/actions.ts:106`).
- [ ] **Step 4: Rodar** → PASS; `pnpm vitest run src/app/admin src/app/painel/acoes-de-paciente.test.ts src/app/formularios-post.test.ts src/app/formularios-reset.test.ts src/modules/plataforma/contas.test.ts` → PASS (a action chama `requireUser` antes de tudo; o formulário usa `<select defaultValue>`, nunca `value` controlado).
- [ ] **Step 5: Commit** — `feat(planos): admin marca plano e assinatura da conta (E1-07)`

---

### Task 8 (E1-08): Revisão, suíte inteira, documentação e PR-1

- [ ] **Step 1:** `pnpm lint && pnpm typecheck && pnpm test` — tudo verde (a suíte inteira, com a base sem o paralelo; anotar a duração).
- [ ] **Step 2:** `git merge origin/main` no branch antes do CI (regra do deploy reaproveitar o CI), resolver conflitos e repetir o Step 1 se houver mudança.
- [ ] **Step 3: Documentação** — `docs/manual-tecnico/` (seção nova "Planos e assinatura": colunas, gatilhos, ponto único, como incluir um recurso no mapa e um ponto de entrada em `entradas/`), pelo agente `guardiao-manual`; no `CLAUDE.md` do repositório, uma linha na regra 1 sobre as colunas `plano`/`assinatura_*` de `tenants` (só admin e worker; gatilho `tenants_assinatura_da_admin`) e uma regra curta: "recurso pago só por `podeUsar`/`exigirRecurso` (`src/modules/planos/recursos.ts`); ponto de entrada novo entra em `src/modules/planos/entradas/`". Spec §11-B: início real 29/12 20:10 e a E1-00.
- [ ] **Step 4: Revisão do PR, uma vez** (CLAUDE.md "Revisão a cada entrega"): `revisor-rls` (diff em `drizzle/` e `src/db/`), `revisor-interface` (telas e textos), `/code-review high` (há migration), `/security-review` (migration e sessão). Corrigir Critical/Important; re-revisão só do diff das correções.
- [ ] **Step 5:** abrir o PR-1 ("Planos e Cobrança — Entrega 1: planos e limites, sem cobrança"), com o corpo: o que muda (nada para as contas atuais: todas `isenta`), a tabela recurso → plano para o dono revisar, as migrations 0169/0170 (padrão expandir; rodam no deploy com a confirmação do dono) e o roteiro de conferência (marcar uma conta de teste como Ativa · Essencial no admin; cadastrar o 31º; abrir Site e Questionários e ver o convite).
- [ ] **Step 6:** acompanhar o CI; com tudo verde, **parar e pedir o OK do dono** para o merge (marco M2: PR-1 no ar em 31/12, 15:00).

---

## Ordem e paralelismo (para o cronograma)

| Etapa | Tarefas | Quem | Depende de |
|---|---|---|---|
| E1-01 | Task 1 | em sequência | — |
| E1-02 | Task 2 | em sequência | Task 1 |
| E1-03 a E1-07 | Tasks 3A, 3B, 3C, 3D, 3E, 4, 6, 7 (+5 ao fim) | workflow, com OK do dono: uma trilha por tarefa, cópia própria do código, arquivos que não se cruzam (cada trilha só escreve no seu `entradas/*.ts`; `configuracoes/actions.ts` só na 3B; `configuracoes/page.tsx` só na 6) | Task 2 |
| E1-08 | Task 8 | em sequência | todas |

Sem workflow, as Tasks 3–7 rodam em sequência na mesma ordem (cerca de 2× o tempo).
