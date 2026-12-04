---
name: menu-do-painel-largura
description: Medida do cabeçalho do painel por número de itens (Plano 29 T3) — com 8 itens padrão a 1280 px o cabeçalho passa de 1 para 2 linhas; px-3 em classeDoItem devolve a altura anterior
metadata:
  type: feedback
---
Cabeçalho do painel (`cabecalho.tsx`, `flex-wrap`, container 1360): medido em Chromium com a Figtree real (src/fontes) e marca de ~20 caracteres.
Altura do cabeçalho (px) por largura da janela; linha = 56 px.
- 7 itens (antes do Plano 29): 1280 → 68; 1024 → 124.
- 8 itens (+Tarefas, configuração padrão): 1280 → 124; 1024 → 180 (o grupo tema/conta cai para a 3ª linha). 1366+ continua 68.
- 10 itens (+Exames +Dúvidas): 1280 → 228; 1366+ → 180.
- Trocar `px-4` por `px-3` em `classeDoItem` (navegacao.ts) devolve 8 itens a 68 (1280) e 124 (1024) — a medida que o R-310 do Plano 20 pediu ao revisor-interface.

**Why:** R-310 aceitou quebra de linha até 9 itens ("nada é cortado, só a altura aumenta"); cada item novo pesa ~110 px.
**How to apply:** ao entrar item novo no menu, remedir (script em Playwright com @font-face local, ver método na revisão da T3 do Plano 29) e reportar como Minor/decisão do dono, não bloqueio. Ver [[filtro-da-lista-e-perfil-grid]].

Outros achados da T3 do Plano 29 (24/11/2026, commit 7765592f): sem Critical/Important. Padrões a reconferir em T4/T5: `Notas` na aba aponta para rota que só existe na T4; `e2e/painel.ts` com dois JSDoc seguidos (o de `idPeloNome` ficou órfão); teste de guia com `versao` fixa (`toBe(5)`) quebra no rebase; axe do plano só a 1280 px (sem 360 px, sem diálogo aberto, sem erro de formulário) até a T5b.

T4 do Plano 29 (24/11/2026, commit 9e062b23, px-3 aplicado): remedido com Tailwind real + Figtree/Bricolage em Chromium (réplica estática do cabeçalho; método: compilar com @tailwindcss/postcss via postcss do .pnpm, symlink node_modules no scratch, @playwright/test).
- 8 itens ("Tarefas (2)"): px-3 → 1280: 69, 1024: 125, 1366+: 69 (px-4: 125 / 181 / 69). Confirmado: volta a 1 linha a 1280.
- 10 itens (+Exames (3) +Dúvidas (2), Tarefas (12)): px-3 → 1280: 181, 1366+: 181, 1024: 229 (px-4: 229 / 181 / 229). Ganho só a 1280 (1 linha a menos); o resto do R-310 segue.
- 360/400 px: 277 com 8 itens, igual px-3/px-4.

Achados da T4 (sem Critical/Important): fixar não muda updated_at, então a nota recém-fixada pode cair abaixo de fixadas editadas depois ("aparece primeiro" da US-602 só vale com uma fixada); `?erro=falha` usa "Não foi possível salvar a nota" para falha de fixar; data-guia no <nav> inteiro das abas (holofote cobre as duas abas); lista de notas sem teto; textos "Nota não encontrada."/"Voltar para Notas" fora da §6.2 (a spec só os define para Tarefas). Axe de estados (10 fixadas, erro de form, 360 px) fica para T5a/T5b.
