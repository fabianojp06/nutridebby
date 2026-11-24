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
