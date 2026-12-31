# Selo de IA: conferência depois do deploy (BB-17)

Entre a migration que marca o que já existia e a troca do app, o app antigo ainda pode criar cópia sem marca (modelo ou
plano de paciente vindo de plano com selo ou de modelo da IA). A consulta abaixo conta os pendentes por consultório, com a
mesma regra da migration (`drizzle/*_selo_modelos_antigos.sql`). É **só leitura** e não traz dado de paciente.

Rodar como superusuário do banco (o dono e o app estão presos à RLS e veriam zero linha). Sem resultado = nada pendente.

```sql
WITH RECURSIVE alcancados AS (
  SELECT id, tenant_id FROM meal_plans WHERE ia_origem_em IS NOT NULL OR ia_geracao_id IS NOT NULL
  UNION
  SELECT filho.id, filho.tenant_id
    FROM meal_plans filho
    JOIN alcancados pai ON pai.tenant_id = filho.tenant_id AND pai.id = filho.origem_plan_id
)
SELECT m.tenant_id,
       (count(*) FILTER (WHERE m.is_template))::int AS modelos,
       (count(*) FILTER (WHERE NOT m.is_template))::int AS planos
  FROM meal_plans m
  JOIN alcancados a ON a.tenant_id = m.tenant_id AND a.id = m.id
 WHERE (m.is_template AND NOT m.com_apoio_ia AND m.ia_geracao_id IS NULL) OR (NOT m.is_template AND m.ia_origem_em IS NULL)
 GROUP BY m.tenant_id
 ORDER BY m.tenant_id;
```

Se houver pendentes, não corrija à mão: corrigir é rodar de novo a regra da migration, o que pede uma migration nova.

## PDFs antigos

Depois do deploy, o worker refaz os PDFs marcados (fila `refazer-plano-pdf`, até 20 a cada 5 min). Quantos faltam e quantos
desistiram, só leitura, como superusuário:

```sql
SELECT tenant_id,
       count(*) FILTER (WHERE pdf_refazer > 0)::int AS faltam,
       count(*) FILTER (WHERE pdf_refazer = 0)::int AS desistiram
  FROM meal_plans
 WHERE pdf_refazer IS NOT NULL
 GROUP BY tenant_id
 ORDER BY tenant_id;
```

"Desistiram" = 3 tentativas sem sucesso (o log diz "tentativas esgotadas"); o PDF antigo, sem o selo, continua no ar. O plano
em `falhou` com `faltam` se resolve em "Gerar o PDF de novo".

O motivo de cada falha sai no log do worker ("PDF do plano não refeito"), com `motivo` e `codigo`. "Gerar o PDF de novo" não
age nos que desistiram, porque o PDF deles está `pronto`: depois de resolver a causa (cota cheia, disco), tentar de novo pede
uma migration nova que volte `pdf_refazer` a 3, com o OK do dono.
