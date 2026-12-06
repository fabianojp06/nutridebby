# Seed da USDA (Plano 19, Tarefa 12, D29)

Carga dos alimentos da USDA FoodData Central (Foundation 2026-04-30 e SR Legacy 2018-04, CC0) na tabela pública `foods`
(`fonte = 'usda'`). Spec: RN-230 a RN-233, RNF-231, PD-21. Manual técnico: [§4.3.9](../manual-tecnico/04-modulos-clinicos.md#439-seed-da-usda-plano-19-tarefa-12-rn-231-rnf-231).

## Como funciona

- **O dado já está no repositório.** `seeds/usda-alimentos.csv` (6622 alimentos, nome traduzido e original em inglês),
  `seeds/usda-nomes-pt.csv` (tradução, revisada), `seeds/usda-nutrientes.csv` e `seeds/usda-grupos.csv` (mapas),
  `seeds/usda-exclusoes.csv` (o que ficou de fora e por quê). Os zips originais (centenas de MB) **não** vão ao repositório;
  só o sha256 deles (`FONTES.usda.sha256`, `seeds/fontes/LEIA-ME.md`). Nada de rede nem de API da USDA em produção (C-231).
- **A carga é a migration `drizzle/0160_seed_usda.sql`** (5,1 MB, gerada por `pnpm seed:usda` a partir do CSV; não editar).
  Roda uma vez, no boot do deploy, como a `0039_seed_taco`: `ALTER TABLE "foods" NO FORCE ROW LEVEL SECURITY` → 14 INSERTs de 500
  → índice de trigramas de `nome_original` → `FORCE`. É idempotente pelo controle do Drizzle (não roda duas vezes) e pelo
  UNIQUE `(fonte, fonte_ref)`: ids determinísticos `00000000-0000-4000-9000-<fdc_id>`, `fonte_ref` = `fdc_id`.
- **Sozinho no trem de merge** (D29): o código que conhece `foods.fonte` (#57) já está em produção; este PR não leva outro PR junto,
  porque a migration é longa no boot. Entra depois do #109 (Plano 21B PR 1: migrations `0158`–`0159`); o journal exige `idx`
  sem buraco, então o teste `migrate.test.ts` só fica verde com a `0159` na `main` (renumere pelo §5 de `sessoes-paralelas.md`
  se a ordem mudar).
- **TBCA continua desligada** (`TBCA_AUTORIZADA = false`, RN-232): nenhuma linha `tbca` neste seed; teste guarda.
- A IA da nutricionista nunca recebe USDA (ferramentas filtram as fontes `taco` e `propria`).

## Antes do deploy (dono)

1. Autorizar o merge (PR sozinho no trem, com a produção sem outro deploy em curso).
2. Snapshot no hPanel só se for aceitável o risco (hoje o snapshot congela o servidor e exige reboot manual): a migration só
   **acrescenta** linhas públicas (`tenant_id` nulo) e é desfeita por `DELETE FROM foods WHERE fonte = 'usda'` (peça confirmação antes).
3. Depois do deploy, a volta atrás nunca vai abaixo do PR do código (#57): a imagem antiga rotularia a USDA como TACO (§6.8.1 do manual).

## Conferência depois do deploy (somente leitura)

No banco do `nutri_db` (consulta de contagem, sem dados de paciente):

```sql
select fonte, count(*) from foods where tenant_id is null group by fonte;   -- taco 597, usda 6622, nenhuma tbca
select relforcerowsecurity from pg_class where relname = 'foods';           -- true
select indexname from pg_indexes where indexname = 'foods_busca_original_idx';
```

Na tela: Alimentos → buscar "quinoa cozida" ou "cooked quinoa" → selo "USDA (EUA)", nome original em texto menor, aviso de tradução;
os alimentos da TACO e os próprios aparecem antes dos da USDA. Rodapé do PDF do plano com a citação
"U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2026. fdc.nal.usda.gov".

## Refazer os CSVs (só se a fonte mudar; exige internet e os zips)

1. Baixe os dois zips de `https://fdc.nal.usda.gov/fdc-datasets/` (nomes e sha256 em `seeds/fontes/LEIA-ME.md`) para uma pasta fora
   do repositório e aponte `USDA_FONTE_DIR` para ela.
2. `pnpm usda:preparar` (confere o sha256, filtra, converte; para se houver nome novo sem tradução em `seeds/usda-nomes-pt.csv`).
3. Nova migration: `pnpm drizzle-kit generate --custom --name seed_usda` e `pnpm seed:usda drizzle/<NNNN>_seed_usda.sql`
   (se a fonte mudar depois de o seed estar em produção, a migration nova precisa de `ON CONFLICT (fonte, fonte_ref) DO UPDATE`;
   o gerador atual só insere).
4. `pnpm vitest run src/modules/alimentos/usda-fonte.test.ts` (com os zips na máquina o teste refaz os CSVs e compara).
