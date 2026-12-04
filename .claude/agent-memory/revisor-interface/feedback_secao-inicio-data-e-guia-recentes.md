---
name: secao-inicio-data-e-guia-recentes
description: Seção nova do Início da ficha (Plano 29 Tarefas): data do item ambígua (prazo x criação) e guia "três mais recentes" que não vale para seção ordenada por prazo
metadata:
  type: feedback
---

Seção do Início que não ordena por data de registro (Tarefas: prazo asc, atrasadas primeiro) herda do guia `inicio-paciente` a frase "os três mais recentes" e do `secao.tsx` o formato "{rótulo} · {data} · {situação}" sem dizer que data é essa (prazo ou, sem prazo, o dia da criação). T5a do Plano 29 passou assim (Minor, definido pela spec TN-D43).

**Why:** o usuário lê "Tarefa · 20/11/2026 · Aberta" e entende prazo; a gaveta só diz "tarefas abertas, sem o título".

**How to apply:** em seção nova do Início, conferir se a ordem e o sentido da data batem com o texto do guia; pedir uma frase na gaveta. Também: o fluxo Adicionar > Nova tarefa salva e redireciona para `/painel/tarefas?ok=` sem o `?paciente=` (volta à lista global, não à ficha); E2E que quiser ver "Tarefas (1)" na ficha tem de navegar de volta.
