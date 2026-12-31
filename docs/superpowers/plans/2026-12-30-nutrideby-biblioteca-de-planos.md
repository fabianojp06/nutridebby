# Biblioteca NutriDeby de planos alimentares — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a nutricionista acha um plano alimentar pronto numa biblioteca da plataforma, vê a prévia e o usa como rascunho do paciente ou modelo próprio, sem nenhuma chamada de IA.

**Architecture:** o conteúdo nasce em arquivos JSON versionados, conferidos por um gerador que só produz a migration de carga de planos com aprovação válida. No banco, tabelas da plataforma sem `tenant_id` e só leitura para o role da aplicação; usar um plano copia o conteúdo para `meal_plans`/`meals`/`meal_items` do consultório. A origem viaja em `cabecalhoDaCopia`, e dela sai o selo de IA.

**Tech Stack:** Node 24 · Next.js 16 (App Router) · PostgreSQL 16 · Drizzle · Vitest + Testcontainers · Playwright.

**Spec:** `docs/superpowers/specs/2026-12-30-nutrideby-biblioteca-de-planos-design.md` (aprovado pelo dono em 30/12/2026). Código conferido em `origin/main` `344c783f`.

**Situação: aprovado e em construção desde 30/12/2026, com o OK do dono. Execução: spec §10.1 (um agente por etapa, com revisão; ultracode/workflow em BB-02, BB-03 e BB-13).**

## Global Constraints

- Nenhuma importação de `src/modules/ia/**` nem chamada de IA nos módulos e telas da biblioteca.
- Alimentos: `taco` (`idTaco(n)`) ou, só para leite, `usda` 171265 (integral) e 171269 (desnatado) (`idUsda(n)`). Nenhum outro.
- Energia calculada a até **5%** da energia de referência, só com itens principais (`totalDoDia`, `src/modules/plano-alimentar/calculo.ts`).
- Lote de carga inicial: no mínimo **10** planos aprovados. Alvo: 20 (10 tipos × 2 faixas da spec §5.1). Nenhum de 1.200 kcal.
- Plano sem aprovação válida (hash diferente do conteúdo) nunca entra em migration.
- A biblioteca só aparece nas telas com pelo menos um plano ativo no banco; o PR do sistema pode ir ao ar antes do conteúdo.
- A cópia é sempre rascunho; energia de referência da biblioteca **nunca** vira `meta_kcal`.
- Vale em Essencial, Consultório e Consultório Completo: não entra em `RECURSO_PLANO_MINIMO`.
- Texto fixo da prévia: "Preparado com apoio de IA e revisado por nutricionista em DD/MM/AAAA". Nome e CRN de quem aprovou não aparecem.
- Aviso fixo no paciente: "Confira a ficha: o sistema não compara alergias automaticamente."
- Regras do `CLAUDE.md`: `withTenant`, leitura de prontuário auditada, migration nova por `pnpm db:generate`/`--custom`, migrations só no dev, nada de dado de saúde em log. Numeração da migration: a próxima livre no momento (0171 e 0172 são da Entrega 2 de Planos e Cobrança).
- Interface em pt-BR; datas em horário de Brasília; alvos de 44 px; sem rolagem lateral em 360 px.

## Review Focus

1. **Alergia registrada só no questionário, ou só numa anamnese antiga:** a prévia mostra, com origem e data. Teste na Task 7.
2. **Pergunta "Tem alergia?" respondida com "não"/`false`:** aparece como resposta "Não" com a data; não vira "nenhuma informação" nem "sem alergias". Teste na Task 7.
3. **Plano retirado entre a prévia e o clique:** mensagem clara, nada criado nem contado. Teste na Task 6.
4. **Dois cliques ou duas abas em "Usar neste paciente":** um rascunho só, uma contagem só; o segundo recebe a mensagem de rascunho existente. Teste na Task 6.
5. **Plano da biblioteca que vira modelo, é usado, publicado, editado e salvo de novo como modelo:** o selo continua em toda a cadeia. Teste na Task 6.

---

## Mapa de arquivos

- `conteudo/biblioteca/criterios/<tipo>.json` (10) e `conteudo/biblioteca/planos/<codigo>.json` (20): conteúdo e aprovação.
- `conteudo/biblioteca/alergenicos.json`: alimento → alergênicos.
- `src/modules/biblioteca/ficha.ts`: listas fechadas, tipos e rótulos (sem banco; usado pelo cliente).
- `src/modules/biblioteca/conferencia.ts`: validação pura do conteúdo, hash e SQL de carga.
- `src/modules/biblioteca/consulta.ts`: busca, prévia, `bibliotecaAberta`.
- `src/modules/biblioteca/usar.ts`: usar no paciente, copiar para modelos, contagem.
- `src/modules/biblioteca/alergias.ts`: respostas de alergia do paciente.
- `src/modules/biblioteca/totais.ts`: totais de uso para o admin (sem `withTenant`).
- `scripts/biblioteca/{conferir,folha,gerar-seed}.ts`: comandos `biblioteca:conferir`, `biblioteca:folha`, `seed:biblioteca`.
- `src/db/schema/biblioteca-nutrideby.ts`: tabelas da plataforma (não confundir com `biblioteca-plano.ts`, que é do consultório).
- `src/app/painel/planos/biblioteca/`: lista e prévia; `src/app/painel/pacientes/[id]/plano-alimentar/biblioteca/`: as mesmas no paciente.
- `src/components/biblioteca/`: busca, cartão e prévia compartilhados pelas duas rotas.

---

## Entrega 1 — Conteúdo

### Task 1 (BB-01): Formato, conferência e gerador

**Files:** Create `src/modules/biblioteca/ficha.ts`, `src/modules/biblioteca/conferencia.ts`, `src/modules/biblioteca/conferencia.test.ts`, `scripts/biblioteca/{conferir,folha,gerar-seed}.ts`, `conteudo/biblioteca/alergenicos.json`, `test/biblioteca.ts` (dois planos fictícios válidos). Modify `package.json` (três comandos).

**Interfaces — Produces:**

```ts
// ficha.ts
export const OBJETIVOS = ['reeducacao', 'emagrecimento', 'ganho_de_massa', 'manutencao'] as const;
export const CONDICOES = ['diabetes_2', 'hipertensao', 'colesterol'] as const;
export const PADROES = ['onivoro', 'vegetariano', 'vegano', 'sem_lactose', 'sem_gluten'] as const;
export const ALERGENICOS = ['leite', 'gluten', 'ovo', 'amendoim', 'castanhas', 'soja', 'peixe', 'crustaceos'] as const;
export const ROTULOS: { objetivo; condicao; padrao; alergenico }; // Record<valor, texto em pt-BR>
export type Alimento = { fonte: 'taco' | 'usda'; ref: number };
export type ItemConteudo = { alimento: Alimento; gramas: number; medida: MedidaDoItem | null; substituicoes: Omit<ItemConteudo, 'substituicoes'>[] };
export type RefeicaoConteudo = { nome: string; horario: string; observacao: string; itens: ItemConteudo[] };
export type PlanoConteudo = {
  codigo: string; tipo: string; titulo: string; descricao: string; objetivo: Objetivo; condicao: Condicao | null; padrao: Padrao;
  publico: 'adulto'; energiaKcal: number; contem: Alergenico[]; orientacoes: string; fontes: string[]; versao: number;
  refeicoes: RefeicaoConteudo[]; aprovacao: { por: string; crn: string; em: string; hash: string } | null;
};
export type Criterio = { nutriente: 'proteina_pct' | 'carboidrato_pct' | 'lipidio_pct' | 'fibra_g' | 'sodio_mg' | 'gordura_saturada_pct'; min: number | null; max: number | null };
export type FichaDeCriterios = { tipo: string; criterios: Criterio[]; difMaxSubstituicaoPct: number; salDePreparo: string; naoCalculados: string[]; fontes: string[]; aprovacao: PlanoConteudo['aprovacao'] };
// conferencia.ts
export function hashDoConteudo(c: PlanoConteudo | FichaDeCriterios): string; // sha256 do JSON com chaves ordenadas, sem `aprovacao`
export function conferirPlano(p: PlanoConteudo, ficha: FichaDeCriterios, base: BaseDeAlimentos): { erros: string[]; avisos: string[] };
export function aprovacaoValida(c: PlanoConteudo | FichaDeCriterios): boolean;
export function sqlSeedBiblioteca(planos: PlanoConteudo[]): string; // lança se faltar aprovação válida ou se houver erro
```

`BaseDeAlimentos` é lida de `seeds/taco-4ed.csv`, `seeds/usda-alimentos.csv`, `seeds/medidas-ibge.csv` e `alergenicos.json`.

- [ ] **Step 1: testes que falham** em `conferencia.test.ts`, a partir de um plano fictício válido, um caso por regra:
  - plano válido → `erros` `[]`; energia a 5,0% passa, a 5,1% → erro com os dois valores;
  - TACO 458 (leite sem kcal) → erro; USDA 171265 passa; qualquer outra USDA → erro;
  - óleo (TACO 272) com proteína vazia passa como 0; macro vazio em outro alimento → erro;
  - `contem` sem um alergênico presente **numa substituição** → erro; `contem` com alergênico ausente → erro;
  - `sem_lactose` com leite, `sem_gluten` com glúten, `vegetariano` com carne ou peixe, `vegano` com ovo, leite ou mel → erro (regra por grupo da TACO mais `alergenicos.json`);
  - alimento usado e ausente de `alergenicos.json` → erro (nunca presumir que não contém);
  - 5 ou 6 refeições; ao menos uma substituição por refeição; substituição fora de `difMaxSubstituicaoPct` → erro;
  - nutriente do critério vazio na tabela → `avisos` com o nome do alimento, sem erro;
  - trocar uma grama depois de aprovar → `aprovacaoValida` `false` e `sqlSeedBiblioteca` lança citando o código; mudar só a ordem das chaves mantém `true`.
- [ ] **Step 2:** `pnpm vitest run src/modules/biblioteca/conferencia.test.ts` → FAIL.
- [ ] **Step 3:** implementar. O SQL faz upsert por `codigo` e troca refeições e itens do plano; ids determinísticos (UUID derivado do sha256 de `codigo` + posição), para a mesma entrada gerar o mesmo arquivo.
- [ ] **Step 4:** comandos: `conferir` lista erros e avisos e sai com 1 se houver erro; `folha` escreve um HTML por plano ou ficha (refeições, medidas, gramas, totais, critérios com situação, não calculados, "Contém", fontes, código, versão e hash); `gerar-seed <arquivo-da-migration>` recusa menos de 10 planos **só** quando a biblioteca ainda não tem carga (opção `--primeira`).
- [ ] **Step 5:** rodar de novo → PASS; commit `feat(biblioteca): formato, conferência e gerador do conteúdo (BB-01)`.

### Task 2 (BB-02): Fichas de critérios dos 10 tipos

**Files:** Create `conteudo/biblioteca/criterios/*.json` (reeducacao, emagrecimento, ganho-de-massa, diabetes-2, hipertensao, colesterol, vegetariano, vegano, sem-lactose, sem-gluten).

**Interfaces — Consumes:** `FichaDeCriterios`, `biblioteca:folha`.

- [ ] **Step 0: ultracode (spec §10.1).** Avisar o dono que chegou a etapa de workflow e pedir a palavra "ultracode", salvo se ele já autorizou as três no OK de início. Com ela, usar a composição da seção "Onde usar ultracode e workflow"; sem ela, seguir com um agente.
- [ ] **Step 1:** redigir as 10 fichas, cada valor com a diretriz de origem em `fontes`; abrir e ler a fonte antes de citar, sem número de memória.
- [ ] **Step 2:** gerar as folhas e entregar à Debby. **Parada: aprovação da Debby.** Correção pedida → ajustar e reenviar só a ficha mudada.
- [ ] **Step 3:** gravar `aprovacao` com o hash; teste `src/modules/biblioteca/conteudo.test.ts`: toda ficha no repositório usada por um plano aprovado tem `aprovacaoValida === true`.
- [ ] **Step 4:** commit `docs(biblioteca): critérios aprovados dos 10 tipos (BB-02)`.

### Task 3 (BB-03): Os 20 planos

**Files:** Create `conteudo/biblioteca/planos/<tipo>-<kcal>.json` (20, faixas da spec §5.1); Modify `alergenicos.json`, `conteudo.test.ts`.

**Interfaces — Consumes:** fichas aprovadas; `biblioteca:conferir`.

- [ ] **Step 0: ultracode (spec §10.1).** Avisar o dono que chegou a etapa de workflow e pedir a palavra "ultracode", salvo se ele já autorizou as três no OK de início. Com ela, usar a composição da seção "Onde usar ultracode e workflow"; sem ela, seguir com um agente.
- [ ] **Step 1:** conferir na página atual do NHLBI a regra de uso dos cardápios DASH e registrar a URL e a data em `fontes`; sem confirmação, não usar o cardápio, só a diretriz.
- [ ] **Step 2:** escrever os planos, começando por uma faixa de cada tipo (lote 1, 10 planos), depois a outra (lote 2). Nada copiado de site comercial nem do manual do Ministério da Saúde.
- [ ] **Step 3:** teste em `conteudo.test.ts`: `conferirPlano` sem erro para cada arquivo; códigos únicos; par tipo × faixa igual à lista da spec.
- [ ] **Step 4:** `pnpm biblioteca:conferir` → 0 erros; commit por lote.

### Task 4 (BB-04): Medidas caseiras que faltam

**Files:** Modify `seeds/medidas-ibge.csv`, `src/modules/alimentos/medidas.ts`, `medidas-fonte.test.ts`; Create migration custom `seed_medidas_biblioteca`.

- [ ] **Step 1:** listar os alimentos dos 20 planos sem medida (`biblioteca:conferir --sem-medida`).
- [ ] **Step 2:** acrescentar ao CSV as linhas com a descrição exata do IBGE; o teste existente confere cada uma contra a planilha. Sem correspondência no IBGE → fica em gramas.
- [ ] **Step 3:** os dois leites são USDA: `sqlSeedMedidas` passa a aceitar a coluna `usda_id` (alternativa a `taco_id`), com teste de que gera `WHERE "fonte" = 'usda' AND "fonte_ref" = '171265'`.
- [ ] **Step 4:** gerar a migration nova (não alterar a 0042); teste: medidas que já existiam continuam iguais; o alimento novo aparece com a medida no editor.
- [ ] **Step 5:** completar `medida` nos planos, rodar a conferência, commit `feat(alimentos): medidas do IBGE para os alimentos da biblioteca (BB-04)`.

### Task 5 (BB-05): Revisão e aprovação da Debby

- [ ] **Step 1:** entregar as folhas do lote 1. **Parada: aprovação plano a plano.**
- [ ] **Step 2:** aplicar correções, rodar a conferência, reenviar só o que mudou; gravar `aprovacao` só com o "aprovado" dela para aquele código e hash.
- [ ] **Step 3:** repetir com o lote 2. Plano não aprovado fica de fora da carga, sem travar os outros.

---

## Entrega 2 — Sistema (com planos fictícios nos testes)

### Task 6 (BB-06 a BB-08): Banco, consulta, uso, selo e contador

**Files:** Create `src/db/schema/biblioteca-nutrideby.ts`, `src/db/biblioteca-nutrideby.test.ts`, `src/modules/biblioteca/{consulta,usar}.ts` e testes, migrations gerada e custom. Modify `src/db/schema/index.ts`, `src/db/schema/plano-alimentar.ts`, `src/modules/plano-alimentar/{rascunho,modelos,carregar,tipos}.ts`, `publicacao.test.ts`.

**Banco (BB-06):**
- `biblioteca_planos`: `id`, `codigo` único, campos da ficha com CHECK das listas fechadas, `contem text[]`, `orientacoes` ≤ 2000, `fontes text[]`, `versao`, `revisado_em date`, `revisado_por`, `crn`, `hash`, `retirado_em`.
- `biblioteca_refeicoes` e `biblioteca_itens` (`food_id` → `foods` RESTRICT, `substitui_item_id`, `medida jsonb`, `quantidade_g` 0,1–5000), nos moldes de `meals`/`meal_items`.
- `biblioteca_usos`: PK `(plano_id, dia, acao)`, `acao in ('paciente','modelo')`, `total int`. Sem coluna de consultório, usuária ou paciente.
- `meal_plans`: `biblioteca_plano_id` (FK RESTRICT) e `biblioteca_versao`, os dois nulos ou os dois preenchidos.
- Migration custom: `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` das três tabelas de conteúdo e `REVOKE DELETE, TRUNCATE` de `biblioteca_usos` para `nutri_app_role` (o padrão da 0000 concede tudo).

**Interfaces — Produces:**

```ts
// consulta.ts
export type FiltroBiblioteca = { texto?: string; objetivo?: Objetivo; condicao?: Condicao; padrao?: Padrao; energiaKcal?: number };
export type PlanoNaLista = { codigo: string; titulo: string; objetivo; condicao; padrao; energiaKcal: number; refeicoes: number; contem: Alergenico[] };
export async function bibliotecaAberta(db?: Db): Promise<boolean>;
export async function buscarNaBiblioteca(f: FiltroBiblioteca, o?: { metaKcal?: number | null }, db?: Db): Promise<PlanoNaLista[]>;
export async function previaDaBiblioteca(codigo: string, db?: Db): Promise<PreviaBiblioteca | null>; // refeições, itens, substituições, totais por refeição e do dia
// usar.ts
export async function usarNoPaciente(ctx: TenantContext, codigo: string, patientId: string, fuso: string, deps?: Deps): Promise<{ id: string }>;
export async function copiarParaModelos(ctx: TenantContext, codigo: string, deps?: Deps): Promise<{ id: string }>;
```

- [ ] **Step 1: testes de banco:** com o role da aplicação, INSERT/UPDATE/DELETE em conteúdo → erro de permissão; SELECT passa; `biblioteca_usos` não tem colunas `tenant_id`, `patient_id` ou de usuária; `meal_plans` com só uma das duas colunas → CHECK.
- [ ] **Step 2: testes de consulta:** "hipertensao" acha "Hipertensão"; filtros combinam; "%" é texto literal; retirado some da lista e da prévia; ordem por usos desc, título, energia; com `metaKcal: 1850`, 1.800 vem antes de 2.000 e nenhum plano some; total da prévia igual a `totalDoDia` do rascunho criado.
- [ ] **Step 3: testes de uso:**
  - `usarNoPaciente` cria rascunho com refeições, itens, medidas, substituições religadas e orientações; `metaKcal`/`energyCalcId` do primeiro item de `contextoDoPaciente(...).calculos` (energia para o objetivo ou GET) ou nulos; `iaOrigemEm` preenchido; `biblioteca_versao` gravada;
  - com rascunho existente → `PlanoError({ geral: MSG_PLANO.rascunhoExiste })` e usos sem mudança; duas chamadas ao mesmo tempo → um rascunho e total 1;
  - paciente bloqueado → `PacienteBloqueadoError`; paciente de outro consultório → não encontrado; plano retirado → `PlanoError` "Este plano saiu da biblioteca. Escolha outro.", nada gravado;
  - `copiarParaModelos` → modelo com `metaKcal` nulo; mudar ou retirar o plano da biblioteca depois não altera as cópias;
  - cadeia do Review Focus 5: em `publicacao.test.ts`, `iaOrigemEm` nulo no modelo e preenchido em todo plano de paciente; `criarDeModelo` de modelo feito à mão continua com `iaOrigemEm` nulo (teste atual segue verde).
- [ ] **Step 4:** rodar → FAIL; implementar. `cabecalhoDaCopia` passa a devolver `bibliotecaPlanoId` e `bibliotecaVersao` (cobre salvar como modelo, criar de modelo e editar publicado); `criarDeModelo` grava `iaOrigemEm: m.bibliotecaPlanoId ? agora : null`. Contagem por `INSERT … ON CONFLICT DO UPDATE` na mesma transação da cópia, com `dia` em America/Sao_Paulo. Travas na ordem paciente → plano, como em `criarDeModelo`.
- [ ] **Step 5:** `pnpm vitest run src/modules/biblioteca src/modules/plano-alimentar src/db` → PASS; commits separados para banco, consulta e uso.

### Task 15 (BB-17): Selo de IA nas refeições salvas

Acrescentada em 31/12/2026, a pedido do dono (spec §7). Executada antes da Task 11.

**Files:** Modify `src/db/schema/{biblioteca-plano,plano-alimentar}.ts`, `src/modules/plano-alimentar/{refeicoes-modelo,modelos,rascunho,publicacao}.ts` e testes, `src/app/painel/planos/refeicoes/actions.ts`, `src/app/painel/planos/editor/minhas-refeicoes.tsx`; Create uma migration gerada.

**Banco:** `refeicoes_modelo.com_apoio_ia` e `meal_plans.com_apoio_ia`, `boolean NOT NULL DEFAULT false`. Em `meal_plans` a coluna existe para o modelo, que não pode ter `ia_origem_em`.

**Regra:** um plano tem apoio de IA se `ia_origem_em`, `biblioteca_plano_id` ou `com_apoio_ia` estiver preenchido. A origem é sempre lida do banco pelo id do plano; nunca vem do navegador.

- [ ] **Step 1: testes que falham:**
  - refeição salva de rascunho da biblioteca, de plano com `ia_origem_em` e de modelo com `com_apoio_ia` → `com_apoio_ia` `true`; de plano feito à mão → `false`; alterar a refeição mantém a marca;
  - carregar refeição marcada no rascunho de outro paciente → `ia_origem_em` preenchido (e mantido se já havia) e selo no portal e no PDF depois de publicar; refeição sem marca → nada muda;
  - carregar em modelo → `com_apoio_ia` `true`, `ia_origem_em` nulo; paciente criado desse modelo → `ia_origem_em` preenchido; plano marcado salvo como modelo e reaproveitado → a marca continua;
  - id de plano ausente, inválido ou de outro consultório → recusa, nada gravado; plano publicado ou arquivado nunca é alterado;
  - carregar e salvar em seguida pelo salvamento automático não gera conflito de versão.
- [ ] **Step 2:** rodar → FAIL; implementar; rodar → PASS; commit `feat(plano): selo de IA acompanha as refeições salvas (BB-17)`.

### Task 7 (BB-09): Alergias registradas do paciente

**Files:** Create `src/modules/biblioteca/alergias.ts` e teste.

**Interfaces — Produces:** `alergiasRegistradas(ctx: TenantContext, patientId: string, db?: Db): Promise<{ origem: 'anamnese' | 'questionario'; data: string; pergunta: string; resposta: string }[]>`

- [ ] **Step 1: testes que falham:** acha em `anamneses.respostas` pelo `template_snapshot` e em `questionario_envios` `respondido` pelo `modelo_snapshot`, com rótulo que, sem acento, contenha "alerg" ou "intoler"; anamnese antiga com a pergunta e nova sem ela → a antiga aparece; `false` → "Não"; múltipla escolha → itens separados por vírgula; texto vazio fora; mais nova primeiro; resposta copiada do questionário para a anamnese (`anamnese_id`) e igual aparece uma vez; paciente de outro consultório → `[]`; `audit_log` ganha leitura de `anamnese` e de `questionario` quando há linha lida.
- [ ] **Step 2:** rodar → FAIL; implementar com `semAcento` (`src/modules/busca/telas.ts`); rodar → PASS; commit `feat(biblioteca): alergias registradas na prévia (BB-09)`.

### Task 8 (BB-10): Biblioteca e prévia em "Modelos de plano"

**Files:** Create `src/app/painel/planos/biblioteca/{page.tsx,actions.ts}`, `src/app/painel/planos/biblioteca/[codigo]/page.tsx`, `src/components/biblioteca/{filtros,lista,previa}.tsx` e testes. Modify `src/app/painel/planos/modelos/page.tsx`, `src/app/painel/navegacao.ts`, `src/modules/busca/telas.ts`, `e2e/painel-rotas.ts`.

- [ ] **Step 1: testes que falham:** abas "Biblioteca NutriDeby" e "Meus modelos" só com `bibliotecaAberta()`; sem plano ativo, `/painel/planos/biblioteca` → `notFound()`; filtros por GET (URL compartilhável, valor inválido ignorado); vazio → "Nenhum plano encontrado com esses filtros." e "Limpar filtros"; prévia mostra totais, "Contém", fontes, citações TACO/USDA e o texto fixo da revisão, e não mostra `revisado_por` nem `crn`; "Copiar para meus modelos" → `/painel/planos/modelos/<id>`; as rotas usam `requireNutri`.
- [ ] **Step 2:** rodar → FAIL; implementar; PASS; commit `feat(biblioteca): busca e prévia em Modelos de plano (BB-10)`.

### Task 9 (BB-11): Usar plano da biblioteca no paciente

**Files:** Create `src/app/painel/pacientes/[id]/plano-alimentar/biblioteca/{page.tsx,actions.ts}` e `[codigo]/page.tsx` com testes. Modify `plano-alimentar/page.tsx`, `[planId]/page.tsx`, `e2e/painel-rotas.ts`.

- [ ] **Step 1: testes que falham:** botão "Usar plano da biblioteca" com biblioteca aberta e paciente não bloqueado; com cálculo → "Meta do último cálculo: 1.850 kcal" e ordem por proximidade; sem cálculo → ordem por uso e sem linha de meta; prévia com "Contém", respostas de alergia com origem e data ou "Nenhuma informação de alergia encontrada na anamnese nem nos questionários. Confirme com o paciente."; aviso fixo sempre presente; com rascunho → sem "Usar neste paciente", com explicação e "Continuar o rascunho"; sucesso → editor; editor mostra "Criado a partir da Biblioteca NutriDeby (versão N)" e "Criado com apoio de IA"; app e PDF do paciente mostram o selo e não a origem.
- [ ] **Step 2:** rodar → FAIL; implementar; PASS; commit `feat(biblioteca): usar plano da biblioteca no paciente (BB-11)`.

### Task 10 (BB-12): Totais no admin, catálogo e ajuda

**Files:** Create `src/modules/biblioteca/totais.ts` e teste, `src/app/admin/biblioteca/page.tsx`. Modify `src/app/admin/navegacao.ts` e teste, `src/app/admin/sem-tabelas-tenant.test.ts` (inclui `totais.ts` em `ARQUIVOS_DO_ADMIN`), `src/modules/planos/catalogo.ts`, `src/modules/ajuda/conteudo.ts`.

**Interfaces — Produces:** `totaisDaBiblioteca(db?: Db): Promise<{ codigo: string; titulo: string; energiaKcal: number; paciente: number; modelo: number; retirado: boolean }[]>`

- [ ] **Step 1: testes que falham:** totais por ação, com planos sem uso em zero; página exige admin; `CATALOGO.essencial.inclui` contém "Biblioteca de planos alimentares" e `RECURSO_PLANO_MINIMO` não muda; manual guiado cobre as rotas novas.
- [ ] **Step 2:** rodar → FAIL; implementar; PASS; commit `feat(biblioteca): totais de uso, catálogo e ajuda (BB-12)`.

### Task 11 (BB-13): Ponta a ponta, revisão e PR do sistema

**Files:** Create `e2e/biblioteca.spec.ts`, `src/modules/biblioteca/sem-ia.test.ts`. Modify `scripts/e2e-seed.ts` (planos fictícios só no banco de testes), `e2e/acessibilidade-painel.spec.ts`, `docs/manual-tecnico/{02,04,07}-*.md`, `CLAUDE.md`.

- [ ] **Step 1:** `sem-ia.test.ts`: o grafo de imports (`test/grafo-de-imports.ts`) de `src/modules/biblioteca/**` não alcança cliente nem fila de IA.
- [ ] **Step 2:** e2e: buscar → prévia → usar no paciente → adaptar → publicar → selo no portal; copiar para modelos; recepção sem acesso; 360 px sem rolagem lateral; acessibilidade nos dois temas.
- [ ] **Step 3: ultracode na revisão final (spec §10.1),** com o mesmo aviso ao dono da Task 2, Step 0. Lint, tipos, suíte inteira e testes de tempo verdes; revisão independente e `/security-review`; corrigir o importante.
- [ ] **Step 4:** proposta do manual de uso em `docs/manual-usuario/`; abrir o PR. **Parada: OK do dono para o merge**, com CI verde. Em produção a biblioteca continua invisível.

---

## Entrega 3 — Carga e lançamento

### Task 12 (BB-14): Carga do lote 1

- [ ] **Step 1:** `pnpm seed:biblioteca --primeira <migration>` com 10 ou mais planos aprovados; teste: migration em banco limpo e em banco com a carga repetida termina com as mesmas linhas.
- [ ] **Step 2:** PR só com conteúdo, medidas e migration. **Parada: OK do dono para o merge.** Voltar atrás = migration que preenche `retirado_em`; nada é apagado.

### Task 13 (BB-15): Conferência em produção

- [ ] **Step 1:** só leitura: contagem de planos igual à do lote, app e worker no ar, `/api/health` 200, nenhum erro novo.
- [ ] **Step 2:** a Debby abre a biblioteca e confere dois planos. **Sem criar rascunho em paciente real para teste.**
- [ ] **Step 3:** e-mail de atividade finalizada a Fabiano e Marcus; publicar o manual de uso.

### Task 14 (BB-16): Carga do lote 2

- [ ] **Step 1:** repetir a Task 12 sem `--primeira`, com os planos restantes aprovados; depois a conferência da Task 13, Step 1.

---

## Dependências e paralelo

- 1 → 2 → 3 → 4 → 5 → 12 → 13 → 14. As medidas (4) dependem da lista de alimentos dos planos (3).
- 6 depende só das listas de `ficha.ts` (1); 7 é independente; 8 e 9 dependem de 6 (e 9 de 7); 10 depende de 6; 11 fecha.
- 12 depende também do PR da Task 11 em produção.

## Onde usar ultracode e workflow

Base escolhida pelo dono em 30/12/2026: um agente por etapa, com revisão a cada uma. O workflow entra só em três pontos, e cada um
só roda com o pedido do dono naquele momento ("ultracode" ou "use um workflow" na mensagem). Recomendação: não deixar o ultracode
ligado para a sessão inteira.

| Momento | Desenho | Por que vale | Trava |
|---|---|---|---|
| BB-02, depois da BB-01 revisada | 5 agentes redigem 2 fichas cada; 2 agentes abrem as fontes e conferem cada valor | 10 fichas independentes; erro de fonte contamina os planos | Nada segue sem a aprovação da Debby |
| BB-03, com as fichas aprovadas | 5 agentes, 2 tipos cada, lote 1 e depois lote 2; 2 revisores contra a ficha, substituições e "Contém" | 20 arquivos independentes, com conferência automática | Agente só escreve os próprios planos; `alergenicos.json` é proposto por eles e gravado por quem integra |
| BB-13, antes do PR | 4 revisores: correção, isolamento e LGPD, interface e acessibilidade, regressão do plano alimentar; 1 verificador tenta derrubar os achados | Último ponto antes da produção | Revisor não edita; a correção é em sequência |

Sem workflow: BB-01, BB-06, BB-07 e BB-08 (contrato, banco e cópia: cada uma depende da anterior); BB-04 (um CSV e uma migration);
BB-05 (correções da Debby, plano a plano); BB-10 e BB-11 (a 11 usa os componentes da 10); BB-14 a BB-16 (produção). BB-09 pode andar
junto da BB-06, e BB-12 junto da BB-10, com um agente comum em cópia própria do código: não precisa de workflow.

Limites: menos de 10 agentes por workflow; modelo médio para redigir e o mais capaz para revisar; nenhum agente faz merge, deploy,
migration em produção ou aprovação clínica. Efeito esperado: a BB-03 cai de 2h para cerca de 1h (estimativa); o ganho principal é a
qualidade da revisão. A data de lançamento quase não muda, porque depende da Debby. O consumo do limite de uso sobe nesses momentos.

## Estimativa

| Etapa | Claude | Debby |
|---|---|---|
| BB-01 Formato e conferência | 30 min | |
| BB-02 Critérios dos 10 tipos | 30 min | 2h30 |
| BB-03 Os 20 planos | 2h | |
| BB-04 Medidas caseiras | 45 min | |
| BB-05 Revisão dos planos | 1h20 | 6h40 |
| BB-06 Banco | 20 min | |
| BB-07 Busca e prévia (módulo) | 25 min | |
| BB-08 Uso, selo e contador | 30 min | |
| BB-09 Alergias | 20 min | |
| BB-10 Telas da biblioteca | 30 min | |
| BB-11 Telas no paciente | 25 min | |
| BB-12 Admin, catálogo e ajuda | 20 min | |
| BB-13 Ponta a ponta e PR | 1h + CI | |
| BB-14 Carga do lote 1 | 30 min + CI | |
| BB-15 Conferência em produção | 20 min | |
| BB-16 Carga do lote 2 | 30 min + CI | |
| BB-17 Selo nas refeições salvas | 30 min | |
| **Total** | **10h45** | **9h10** |

Base: a Entrega 1 de Planos e Cobrança levou de 5 a 25 minutos por etapa de código. Cada CI conta 1h30 (três: 4h30). O tempo da Debby é
suposição, 15 minutos por ficha e 20 por plano, a confirmar com ela. O calendário depende dela e dos OKs de merge.
