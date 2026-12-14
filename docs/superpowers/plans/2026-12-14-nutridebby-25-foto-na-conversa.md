# Plano 25 — Foto no balão da conversa, com visualizador e zoom — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** na conversa do portal (`/p/mensagens`) e do painel (`/painel/mensagens/[patientId]`), a imagem pronta (foto do paciente e imagem da nutricionista) aparece dentro do balão e, ao toque, abre um visualizador em tela cheia com zoom de 1x a 4x, sem baixar nem compartilhar. O PDF continua como cartão com "Abrir". A leitura da foto é auditada uma vez por pessoa, por foto e por janela de 30 min, para a conversa não inundar o `audit_log`.

**Architecture:** nenhum arquivo novo no armazenamento, nenhuma tabela, coluna, índice ou gatilho novo. O balão usa o `chat_anexo` que já existe (JPEG de 1.600 px sem EXIF/GPS) por uma rota estável só de foto (`…/anexos/[mensagemId]/foto`, portal e painel), que confere a sessão, chama `fotoDoAnexo` (a busca de `caminhoDoAnexo` + `anexo_tipo = 'imagem'` + auditoria por janela) e responde 303 para `signFileUrl` com `no-store`. A auditoria por janela fica numa função `SECURITY DEFINER` nova, `app_audit_ler_na_janela` (molde 0083), porque a sessão de paciente não lê `audit_log`. Os componentes cliente (`foto-no-balao.tsx`, `visualizador-de-foto.tsx`, `zoom-estado.ts`) são os mesmos nos dois lados; as listas continuam componentes de servidor.

**Tech Stack:** Node 24 · Next.js 16 (App Router; ler `node_modules/next/dist/docs/` antes de Route Handlers, conforme o `AGENTS.md`) · Drizzle · PostgreSQL 16 (RLS) · Vitest + Testcontainers · Playwright. Sem dependência nova.

**Spec:** `docs/superpowers/specs/2026-11-17-nutridebby-25-chat-recados-design.md` **v0.5**: CH-D85, RN-453, RN-454, R-444, §6.2 "Foto no balão e visualizador", §17.6. Plano final da sessão: `../.sessoes/layout-paciente/plano-foto-na-conversa.md` (§3 a §9). Pedido do dono de 13/12/2026 (foto visível no balão, depois das atividades em andamento).

> **Portão: o dono aprova a spec v0.5 (PR 0) antes do PR 1**, inclusive a janela de 30 min e o comportamento sem JavaScript. Revisão do PR 0: `normas-cfn-lgpd` e `/code-review medium`.

## Ambiente da sessão

| Item | Valor |
|---|---|
| Worktree | Um por PR, criado de `origin/main` atualizada. O PR 0 foi escrito em `../nutridebby-foto-spec` (só documento). No máximo 2 sessões de código ao mesmo tempo (`CLAUDE.md`, "Sessões, modelo e esforço") |
| Branch | `foto-conversa-spec` (PR 0), `foto-conversa-backend` (PR 1), `foto-conversa-componentes` (PR 2), `foto-conversa-portal` (PR 3), `foto-conversa-painel` (PR 4) |
| Porta e banco | Os da sessão (`docs/operacao/sessoes-paralelas.md` §3); nunca `pnpm dev` (fixa a 3100 do principal) |
| Variáveis | Nenhuma `DATABASE_URL`, `DATABASE_URL_MIGRATOR`, `APP_URL` ou `DATA_DIR` exportada no shell; conferir só os nomes |
| E2E | `pnpm e2e:seed && pnpm build && pnpm test:e2e e2e/mensagens.spec.ts`, com o `pnpm worker` parado (o Playwright sobe o dele); um E2E de cada vez entre as sessões. Bloco de IP sugerido: `10.9.25.80`–`.89` (livre na `main` em 14/12/2026; conferir nos worktrees abertos) |
| Modelo | Opus no PR 0 e na migration/função `SECURITY DEFINER` do PR 1; Sonnet médio nos PRs 2 a 4. Se zoom ou foco não fecharem em duas tentativas, passar para Opus (o dono troca com `/model`) |

Proibido: tocar produção (nem leitura), `docker service update`, push na `main`, merge sem o OK do dono, editar outros worktrees, ler ou mostrar `.env`.

## Global Constraints

- **Regra 9 sem exceção:** a foto sai só por `signFileUrl` (5 min, `/api/arquivos`). A rota `/foto` nunca entrega o arquivo; a URL assinada nunca entra no HTML, no payload RSC nem no cache do service worker. Sem `next/image`.
- **Regra 8:** a única leitura auditada por janela é a da rota `/foto` (`auditReadNaJanela`). A abertura da conversa (`conversa.ts:330`) e o "Abrir" do PDF continuam com `auditRead` a cada leitura.
- **Regra 2 e `FUNCOES_COM_PAPEL`:** a função nova entra em `FUNCOES_COM_PAPEL` com "recusa" para a recepção e é provada em `src/db/migrate-owner.test.ts` (dono `NOBYPASSRLS`). A recepção continua negada nas sete tabelas do chat.
- **Regra 4:** textos **exatos** da spec §6.2 "Foto no balão e visualizador", em `MSG_MENSAGENS.foto` (`src/modules/mensagens/constantes.ts`); nenhuma chave existente muda.
- **CH-D46:** nada da conversa no aparelho; a rota `/foto` não entra no cache do SW (teste em `src/app/sw-regras.test.ts`).
- **Migration só no PR 1**, aditiva, custom (`pnpm drizzle-kit generate --custom --name audit_ler_na_janela`), com `DATABASE_URL_MIGRATOR` (regra 7). O número é o que o `drizzle-kit` der sobre a `main` do momento (hoje seria 0165); se outra sessão o usar antes, refazer o §5 de `sessoes-paralelas.md`. Merge = deploy = migration no boot: **OK do dono**, e, se ele quiser snapshot no hPanel, o aviso de 06/11/2026 (o snapshot hoje congela o servidor e exige reboot manual).
- **Arquivos disputados** (`sessoes-paralelas.md` §6): `CLAUDE.md`, `src/db/rls-guard.ts`, `src/modules/mensagens/constantes.ts`, `e2e/mensagens.spec.ts`. Só acrescentar. O PR 1 não mexe em textos de interface (o PR 2 mexe em `constantes.ts` ao mesmo tempo).
- **`MensagemNaTela` e `AnexoNaTela` não mudam:** id, tipo, status, autor e `criadaEm` já bastam.
- **Merge** só com CI verde, `main` atualizada no branch antes do CI (`git merge origin/main`) e OK do dono; nunca das 03h às 07h30 BRT.

## Review Focus

1. A URL assinada nunca no HTML nem no RSC; 303 com `no-store`; 404 sem `audit_log` para PDF, `processando`, `falhou`, `removido`, outra conversa e id inválido (PR 1, PR 3, PR 4).
2. `app_audit_ler_na_janela`: papéis aceitos, `p_patient_id = app_current_patient()` na sessão de paciente, só `chat`, trava, contexto devolvido, `search_path` fixo, `PUBLIC` sem `EXECUTE` (PR 1).
3. A conversa não salta ao carregar a foto (caixa fixa; `rolarAteOFim` e o foco em "Mostrar novas mensagens" preservados) e o `router.refresh` não refaz a busca (PR 3, PR 4).
4. Acessibilidade do visualizador: foco preso e devolvido, região viva, alvos de 44 px, `prefers-reduced-motion`, teclado (WCAG 2.1.1, 2.5.1, 2.5.7) (PR 2).

## Ordem de entrega

| PR | O quê | Quando | Revisão |
|---|---|---|---|
| **PR 0 — spec e plano** | CH-D85, emendas em RN-453, RN-454, R-444 e §17.5, textos da §6.2, §17.6, este plano, `CLAUDE.md` (regras 2 e 8) | Agora | `normas-cfn-lgpd`, `/code-review medium`; **OK do dono** |
| **PR 1 — backend e migration** | T1 | Depois do OK do dono ao PR 0 (sessão A) | `revisor-rls`, `/code-review high`, `/security-review` |
| **PR 2 — componentes compartilhados** | T2 | Em paralelo ao PR 1 (sessão B); depende só do formato da URL, fixado no PR 0 | `revisor-interface`, `/code-review medium` |
| **PR 3 — portal** | T3 | Depois do merge dos PRs 1 e 2 | `revisor-interface`, `/code-review medium` |
| **PR 4 — painel** | T4 | Depois dos PRs 1 e 2; pode andar em paralelo ao PR 3, em outro worktree | `revisor-interface`, `/code-review medium` |
| — | T5 | Depois do PR 4 | Fechamento |

O PR 2 não tem efeito em produção (nada usa os componentes ainda). O PR 1 não muda nenhuma tela: as rotas `/foto` existem, mas nenhum HTML as cita até o PR 3.

## Estrutura de arquivos

| Arquivo | PR | O quê |
|---|---|---|
| `drizzle/<NNNN>_audit_ler_na_janela.sql` + journal | 1 | A função `app_audit_ler_na_janela` |
| `src/modules/plataforma/audit.ts` | 1 | `auditReadNaJanela` |
| `src/modules/mensagens/anexos.ts` | 1 | `fotoDoAnexo` |
| `src/modules/mensagens/anexos.ts` | 1 | `JANELA_AUDITORIA_FOTO_S` (fica ao lado de `fotoDoAnexo`, para não colidir com os textos do PR 2) |
| `src/modules/mensagens/constantes.ts` | 2 | `MSG_MENSAGENS.foto` |
| `src/app/api/p/mensagens/anexos/[mensagemId]/foto/route.ts` | 1 | GET do portal |
| `src/app/api/painel/mensagens/[patientId]/anexos/[mensagemId]/foto/route.ts` | 1 | GET do painel |
| `src/db/rls-guard.ts`, `src/db/migrate-owner.test.ts` | 1 | `FUNCOES_COM_PAPEL`; prova com dono `NOBYPASSRLS` |
| `src/components/mensagens/{zoom-estado.ts,zoom-estado.test.ts,visualizador-de-foto.tsx,foto-no-balao.tsx}` | 2 | Componentes compartilhados |
| `src/app/p/(portal)/mensagens/lista.tsx` (+ `page.test.ts`) | 3 | Portal: `Anexo` com imagem pronta usa `FotoNoBalao`; comentário das linhas 24-29 reescrito |
| `src/app/painel/mensagens/[patientId]/lista-de-mensagens.tsx` (+ `page.test.ts`) | 4 | Painel: a mesma troca, com as classes do painel por prop |
| `e2e/mensagens.spec.ts` | 3 e 4 | Reescrever o bloco da imagem (linhas 987-1013 em 14/12/2026) e acrescentar os casos novos |
| `src/app/sw-regras.test.ts` | 3 | `/foto` fora do cache |

---

### Task 1: Backend — função de auditoria por janela, `fotoDoAnexo` e as rotas `/foto` (PR 1)

**Interfaces:**
```ts
// src/modules/plataforma/audit.ts
export async function auditReadNaJanela(tx: Tx, e: Omit<AuditEntry, 'acao'>, janelaS: number): Promise<void>; // chama app_audit_ler_na_janela
// src/modules/mensagens/anexos.ts
export async function fotoDoAnexo(ctx: TenantContext, o: { patientId?: string; mensagemId: string }, db?: Db): Promise<string | null>; // só imagem 'pronto'; auditoria por janela
// src/modules/mensagens/constantes.ts
export const JANELA_AUDITORIA_FOTO_S = 30 * 60; // confirmada pelo dono no PR 0
```

**Files:**
- Create: `drizzle/<NNNN>_audit_ler_na_janela.sql` (custom), `src/app/api/p/mensagens/anexos/[mensagemId]/foto/route.ts`, `src/app/api/painel/mensagens/[patientId]/anexos/[mensagemId]/foto/route.ts` e os `route.test.ts` das duas
- Modify: `drizzle/meta/_journal.json`, `src/modules/plataforma/audit.ts`, `src/modules/mensagens/anexos.ts`, `src/modules/mensagens/constantes.ts` (só a constante da janela, no fim), `src/db/rls-guard.ts` (`FUNCOES_COM_PAPEL`, no fim), `src/db/migrate-owner.test.ts`
- Test: `src/modules/mensagens/anexos.test.ts`, `src/modules/plataforma/audit.test.ts` (ou o teste de auditoria do módulo), `src/db/rls-guard.test.ts`, `src/db/migrate-owner.test.ts`

**A função** `app_audit_ler_na_janela(p_entidade text, p_entidade_id text, p_patient_id uuid, p_janela_s int) returns void`:
- `SECURITY DEFINER`, `SET search_path = pg_catalog, public`; `REVOKE ALL … FROM PUBLIC` e `GRANT EXECUTE … TO nutri_app_role`.
- Confere: papel `nutri`, ou `paciente` com conta (`app_current_user()` não nulo) e `p_patient_id = app_current_patient()`; os demais (inclusive `recepcao`, `worker`, `publico`, `conta` e o contexto vazio) → 42501. Entidade só `'chat'`; `p_janela_s` entre 1 e 86.400.
- Faz: `pg_advisory_xact_lock` por tenant, ator e `p_entidade_id`; troca `app.role` para ler o `audit_log` (molde 0083) e devolve o papel original (também no erro); procura uma linha `acao = 'ler'` do mesmo tenant, ator, entidade e id com `criado_em > clock_timestamp() - make_interval(secs => p_janela_s)` (pelo `audit_log_busca_idx`); se não houver, insere com `app_current_tenant()`, `app_current_user()`, `app_current_ip()` e `clock_timestamp()`, como `recordAudit`.
- Não cria tabela, coluna, índice nem gatilho.

**`fotoDoAnexo`:** o mesmo corpo de `caminhoDoAnexo` (painel pelo `patientId` da URL; portal pelo paciente da sessão, ignorando o recebido; outra sessão → erro), mais `eq(chatMensagens.anexoTipo, 'imagem')`, e `auditReadNaJanela(tx, { entidade: 'chat', entidadeId: m.id, patientId: m.patientId }, JANELA_AUDITORIA_FOTO_S)` no lugar do `auditRead`. `caminhoDoAnexo` não muda (fica para o "Abrir" do PDF).

**As rotas:** molde das rotas `/anexos/[mensagemId]` de hoje: sessão (`requireApiPaciente` / `requireApiNutri`), `fotoDoAnexo`, 303 para `signFileUrl` com `Cache-Control: no-store`; `null` → 404 com `no-store`.

- [ ] **Step 1: Testes que falham.**
  - `fotoDoAnexo`: só imagem `pronto`; PDF, `processando`, `falhou` e `removido` → `null` e nenhum `audit_log`; nunca o `anexo_original_path`; outro paciente ou outro tenant → `null`; no portal, o `patientId` recebido é ignorado; recepção → erro.
  - Auditoria por janela: 1ª leitura grava 1 linha; a 2ª, dentro da janela, grava 0; outro ator grava a sua; depois da janela (janela curta no teste), grava 1; duas chamadas em paralelo gravam 1; a sessão de paciente passa pela função sem ler `audit_log`.
  - `migrate-owner.test.ts`: dono `NOBYPASSRLS`, contexto devolvido (também depois do 42501), `PUBLIC` sem `EXECUTE`, 42501 para `recepcao`, `worker`, `publico`, `conta`, contexto vazio, paciente sem conta e paciente com `p_patient_id` de outro; entidade diferente de `chat` → 42501.
  - `rls-guard.test.ts`: a entrada nova em `FUNCOES_COM_PAPEL` (a guarda `findPapelEmFuncoesViolations` quebra sem ela).
  - `route.test.ts` (as duas): 303 com `Location` começando em `/api/arquivos?` e `no-store`; 404 com `no-store` para PDF, outra conversa e `patientId` trocado; 401/403 sem sessão.
- [ ] **Step 2: Confirmar que falham** (`pnpm vitest run src/modules/mensagens/anexos.test.ts src/db/migrate-owner.test.ts src/db/rls-guard.test.ts src/app/api`).
- [ ] **Step 3: Implementar** a migration (`pnpm drizzle-kit generate --custom --name audit_ler_na_janela`; `pnpm db:migrate` no banco da sessão), `auditReadNaJanela`, `fotoDoAnexo`, as rotas e a entrada em `FUNCOES_COM_PAPEL`.
- [ ] **Step 4: PASS** nos mesmos testes, mais `pnpm vitest run src/db test/isolamento.test.ts`; `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(mensagens): rota da foto com auditoria por janela (foto na conversa, PR 1)`.

**Pronto quando:** testes verdes; `revisor-rls`, `/code-review high` e `/security-review` sem Critical/Important; descrição do PR com "Volta atrás" (a função fica sem uso se a imagem voltar; nada a desfazer em dados) e o lembrete do snapshot com o aviso do congelamento.

---

### Task 2: Componentes compartilhados — zoom, visualizador e foto no balão (PR 2)

**Interfaces:**
```ts
// src/components/mensagens/zoom-estado.ts (funções puras)
export type EstadoZoom = { escala: number; x: number; y: number };
export const ZOOM_MIN = 1, ZOOM_MAX = 4, ZOOM_DUPLO = 2.5;
export function ampliarEm(e: EstadoZoom, fator: number, foco: { x: number; y: number }, caixa: Caixa): EstadoZoom; // pinça, roda, botões
export function alternarDuplo(e: EstadoZoom, foco: { x: number; y: number }, caixa: Caixa): EstadoZoom; // 1x ↔ 2,5x
export function mover(e: EstadoZoom, dx: number, dy: number, caixa: Caixa): EstadoZoom; // limitado às bordas
export function porTecla(e: EstadoZoom, tecla: string, caixa: Caixa): EstadoZoom | null; // + = - 0 e setas
// foto-no-balao.tsx ('use client')
export function FotoNoBalao(p: { src: string; nome: string; titulo: string; classe?: string; minha: boolean }): JSX.Element;
```

**Files:**
- Create: `src/components/mensagens/{zoom-estado.ts,zoom-estado.test.ts,visualizador-de-foto.tsx,foto-no-balao.tsx}`
- Modify: `src/modules/mensagens/constantes.ts` (bloco `MSG_MENSAGENS.foto`, com os textos exatos da spec §6.2, no fim do objeto)

**Comportamento (spec CH-D85, §6.2):**
- `foto-no-balao.tsx`: `<button type="button" aria-haspopup="dialog">` com o `<img>` dentro (caixa fixa de cerca de 200–220 × 130–165 px, `object-cover`, padding de 6 px e raio de 15 px no balão; `loading="lazy"`, `decoding="async"`, `referrerPolicy="no-referrer"`, `draggable={false}`); o `alt` é o nome do botão; alvo de pelo menos 44 px e foco visível (`data-sobre-marca` no balão próprio); `onError` → cartão "Foto indisponível.".
- `visualizador-de-foto.tsx`: `<dialog>` nativo com `showModal()`, tela cheia, fundo 95% preto, `object-contain`, `overscroll-behavior: contain`; reaproveita `aoFecharPeloNavegador`, `devolveFocoAoDesmontar` e `alvoDoFocoAoFechar` (`src/components/dialogo-fechar.ts`); foco inicial em "Fechar"; ao fechar, foco de volta à foto ou, se ela saiu do DOM, ao `li[data-mensagem]`; botões "Reduzir", "Ampliar", "Ajustar à tela" e "Fechar" (≥ 44 px, brancos); `role="status"` sempre montado com "Zoom {n}%"; dica por `aria-describedby`; título por `aria-labelledby`; Pointer Events com `touch-action: none` só no palco, `transform: translate3d() scale()`, `preventDefault` em `gesturestart`/`gesturechange` (iOS); rolagem do fundo travada; fecha por Esc (`cancel`), "Fechar" ou toque no fundo com zoom em 1x; sem transição com `prefers-reduced-motion`; `onContextMenu` com `preventDefault`, `-webkit-touch-callout: none`, `user-select: none`. O "voltar" do Android com `pushState` fica fora (opcional, só com teste; pode brigar com o router do Next 16).
- Desvio do `<Dialogo>` compartilhado (EP-D42) justificado na descrição do PR.

- [ ] **Step 1: Testes que falham** (`zoom-estado.test.ts`): limites de 1x a 4x; o ponto focal se mantém ao ampliar; o deslocamento fica dentro das bordas (e volta a 0 em 1x); o duplo alterna entre 1x e 2,5x; passos de `+`, `=`, `-`, `0` e setas; tecla desconhecida → `null`.
- [ ] **Step 2–4:** FAIL → implementar → PASS (`pnpm vitest run src/components/mensagens`); `pnpm typecheck && pnpm lint`.
- [ ] **Step 5:** commit `feat(mensagens): visualizador de foto com zoom (foto na conversa, PR 2)`.

**Pronto quando:** testes verdes; `revisor-interface` e `/code-review medium` sem Critical/Important.

---

### Task 3: Portal — a foto no balão em `/p/mensagens` (PR 3)

**Files:**
- Modify: `src/app/p/(portal)/mensagens/lista.tsx` (`Anexo`: imagem `pronto`, nas mensagens dos dois lados, vira `FotoNoBalao` com `src="/api/p/mensagens/anexos/{id}/foto"`; PDF continua com "Abrir"; o comentário das linhas 24-29 é reescrito com a CH-D85), `src/app/p/(portal)/mensagens/page.test.ts`, `src/app/sw-regras.test.ts`, `e2e/mensagens.spec.ts`

- [ ] **Step 1: Testes que falham.**
  - `page.test.ts` (`renderToStaticMarkup`): imagem pronta vira um botão com `<img src="/api/p/mensagens/anexos/…/foto" loading="lazy">` e o nome acessível da §6.2; o HTML não tem `/api/arquivos`, `s=` nem `e=`; nenhum "Abrir" em imagem; PDF continua com "Abrir"; nenhum `<img>` em `processando` ou `falhou`; guarda de texto: nenhum `next/image` nos arquivos do chat.
  - `sw-regras.test.ts`: a rota `/foto` não entra em cache.
  - E2E (reescrever o bloco da imagem, hoje nas linhas 987-1013, e acrescentar a asserção `not.toContain('/api/arquivos?')`): foto da paciente e imagem da nutricionista aparecem no app (`naturalWidth > 0`); a resposta é 303 e depois 200 `image/jpeg`; o visualizador abre com mouse e com Enter; foco em "Fechar"; Tab preso; `+`, `-` e `0` mudam o `transform`; a região viva anuncia; clique duplo amplia; Esc fecha e o foco volta; a última mensagem continua acima do rodapé depois da carga; abrir a conversa duas vezes e abrir o visualizador gravam **1** linha da foto; pinça via CDP (`Input.dispatchTouchEvent`), só no Chromium; axe com o visualizador aberto, temas claro e escuro, 360 px e 1280 px; `emulateMedia({ reducedMotion: 'reduce' })` → `transition-duration` 0s.
- [ ] **Step 2–4:** FAIL → implementar → PASS (`pnpm vitest run "src/app/p/(portal)/mensagens" src/app/sw-regras.test.ts src/modules/mensagens`); `pnpm typecheck && pnpm lint`; E2E da conversa.
- [ ] **Step 5:** verificação manual num iPhone real (pinça, `gesturestart`, `<dialog>` no iOS 15.4+): o WebKit do CI é instável.
- [ ] **Step 6:** commit `feat(portal): foto no balão da conversa (foto na conversa, PR 3)`.

**Pronto quando:** testes e E2E verdes; `revisor-interface` e `/code-review medium` sem Critical/Important.

---

### Task 4: Painel — a foto no balão em `/painel/mensagens/[patientId]` (PR 4)

**Files:**
- Modify: `src/app/painel/mensagens/[patientId]/lista-de-mensagens.tsx` (a mesma troca, com `src="/api/painel/mensagens/{patientId}/anexos/{id}/foto"` e as classes do painel por prop), `src/app/painel/mensagens/[patientId]/page.test.ts`, `e2e/mensagens.spec.ts`

- [ ] **Step 1: Testes que falham:** os mesmos de página da T3, no painel; E2E do painel e o caso cruzado (foto da paciente vista pela nutricionista e imagem da nutricionista vista pela paciente), com `content()` sem `/api/arquivos?` nos dois lados.
- [ ] **Step 2–4:** FAIL → implementar → PASS (`pnpm vitest run "src/app/painel/mensagens" src/modules/mensagens`); `pnpm typecheck && pnpm lint`; E2E da conversa.
- [ ] **Step 5:** commit `feat(painel): foto no balão da conversa (foto na conversa, PR 4)`.

**Pronto quando:** testes e E2E verdes; `revisor-interface` e `/code-review medium` sem Critical/Important.

---

### Task 5: Fechamento

- [ ] `guardiao-manual`: manual técnico (`docs/manual-tecnico`, caps. 02 e 05: a função `app_audit_ler_na_janela`, as rotas `/foto`, a auditoria por janela) e o manual do usuário ("toque na foto para ampliar").
- [ ] Backlog e painel de status atualizados; aviso ao dono e e-mail de atividade finalizada (só em produção).
- [ ] Medir por alguns dias as linhas `chat` por abertura da conversa e o peso das imagens. A miniatura física (plano B, spec §17.6) ou colunas de dimensão só entram se a medição justificar.

## Riscos

1. **A janela de 30 min reduz a granularidade** do "toda leitura auditada": rever a mesma foto dentro da janela não gera linha nova. Precisa do aceite explícito do dono e do `normas-cfn-lgpd` (PR 0).
2. **A função `SECURITY DEFINER` amplia a área de ataque.** Mitigação: só `chat`, só `nutri` e paciente com conta do próprio paciente, papel devolvido, `search_path` fixo, `migrate-owner` e `rls-guard`.
3. **Peso:** algumas centenas de KB por foto. Mitigação: `lazy`, no máximo 50 mensagens por página e a medição da T5.
4. **"Sem baixar nem compartilhar" é só dissuasão** (captura de tela, ferramentas do navegador, cache HTTP de até 5 min).
5. **Gestos no iOS Safari** exigem teste manual; o "voltar" do Android fica fora.
6. **Desvio do `<Dialogo>` (EP-D42)**: justificar no PR 2, senão o `revisor-interface` pode pedir uma variante que mexe em todos os diálogos.
7. **Salto de rolagem** se a caixa não for fixa; **imagem quebrada** se faltar o `onError`.
8. **Sem JavaScript a foto não amplia** (regressão pequena diante do "Abrir" de hoje; registrada na CH-D85).
9. **Migration no boot do deploy** (PR 1): OK do dono, lembrete do snapshot e o aviso do congelamento.
10. **Duas sessões no mesmo `constantes.ts`** (PR 1 e PR 2): o PR 1 só acrescenta a constante da janela, fora dos textos.
