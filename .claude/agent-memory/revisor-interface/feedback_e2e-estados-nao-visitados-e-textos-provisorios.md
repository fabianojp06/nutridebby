---
name: e2e-estados-nao-visitados-e-textos-provisorios
description: T5b do Plano 29 (24/11/2026, a4329290) - preparo do axe cria dado que nenhum estado visita; guia "prazo mais próximo" ambíguo; texto de LGPD ao paciente diverge entre portal, e-mail e comportamento
metadata:
  type: feedback
---

T5b do Plano 29: sem Critical/Important. Padrões a reconferir em E2E/axe e textos de retenção novos:

- O preparo do axe criou a tarefa de uma paciente que depois foi bloqueada (RN-604), mas nenhum estado visita a tela dessa tarefa ("Tarefa não encontrada." + "Voltar para Tarefas") nem a lista vazia ("Nenhuma tarefa atrasada.") nem "Nova nota" com erro. Estados de erro/vazio feitos pelo código ficam sem axe. Paginação (>50) também sem axe/E2E.
- Guia "as três de prazo mais próximo": a ordem real é prazo asc nulls last, então atrasada (prazo antigo) vem primeiro; "mais próximo" lê-se como o mais perto de hoje. Pedir "prazo mais antigo (atrasadas primeiro), sem prazo por último".
- Texto de retenção ao paciente: o e-mail exclusao_atendida diz "só para consulta da nutricionista" para as anotações administrativas, mas tarefa de titular bloqueado fica escondida até da nutricionista (RN-604); o confirmarExclusaoPortal (portal) e o termo 1.1 não citam as anotações, o e-mail sim. Frase incondicional (todo paciente, tenha ou não tarefa), diferente da do Financeiro ("Se você tem registros...").
- Um teste axe único com 78 visitas (3 modos x (10+16) telas) e timeout de 480 s: sem margem se o runner estiver lento; precedente do arquivo é 240 s por teste com poucas telas.

**Why:** o que o axe não visita só aparece em produção; texto legal ao titular que diz mais ou menos que o comportamento é risco.
**How to apply:** ao revisar E2E de plano novo, listar os estados que o preparo cria e conferir se algum é visitado; em texto de retenção, comparar a promessa com o que a nutricionista realmente consegue ver.
