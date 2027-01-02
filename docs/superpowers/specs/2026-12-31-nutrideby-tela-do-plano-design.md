# Tela nova do editor do plano alimentar

**Situação:** aprovado pelo dono em 31/12/2026 ("pode implementar a opção A"), a partir de um protótipo com três opções.

## Por que

A tela era uma lista única, com todos os campos de todas as refeições abertos ao mesmo tempo: 12.858 px de altura a 1440 px de
largura e 25.563 px no celular, num plano de 6 refeições. Nada alinhava, e os totais saíam da vista ao editar.

**Objetivo:** ver o plano inteiro de relance, editar uma refeição sem perder o total do dia e deixar à vista só o que se usa sempre.
**Fora do escopo:** regras de cálculo, salvamento, publicação e banco (nada muda); o cabeçalho do paciente, as abas da ficha e o
menu do topo (são de todas as telas). **Não pode acontecer:** uma função de antes sumir, ou um erro ficar escondido.

## Opções consideradas

| Opção | Ganha | Perde |
|---|---|---|
| **A. Refeições que abrem e fecham, resumo ao lado** (escolhida) | O dia inteiro numa tela; o total sempre à vista; mesma ordem de antes | Um clique para abrir cada refeição |
| B. Refeições numa coluna lateral, uma por vez no centro | Mais espaço por refeição | Não deixa comparar refeições; ruim no celular |
| C. Tabela única do dia | Muito compacta | Difícil no toque; observação e receita sem lugar |

## O que foi decidido

- **Alto do plano:** título, etiquetas (situação, "Criado com apoio de IA"), estado do salvamento e a origem na Biblioteca. À
  direita, "Configurar", "Ver como paciente", "Publicar" e "⋯" ("Salvar como modelo" e "Descartar rascunho").
- **"Configurar":** modo, título, meta, macronutrientes e "Mostrar calorias ao paciente", num cartão da própria página. Abre
  sozinho no plano sem refeições e quando um desses campos tem erro.
- **Refeição:** uma linha com horário, nome e energia. A primeira abre sozinha; no computador ficam abertas quantas se quiser
  ("Abrir todas" / "Fechar todas"); abaixo de 1024 px, uma por vez. Sem horário, a linha diz "sem horário".
- **Alimentos em colunas:** alimento, medida, quantidade, peso, energia e "⋯" (substituição, equivalentes, subir, descer,
  cadastrar medida, remover). As substituições ficam recolhidas em "Ver N substituições".
- **Rodapé da refeição:** a busca de alimento e os painéis "Nome, horário e dias", "Receita" e "Observação".
- **Resumo:** total, meta, macronutrientes e nutrientes, fixo ao lado no computador; no celular, uma barra embaixo com o total e
  "Ver resumo".
- **"Ver como paciente":** o plano como está na tela, com os textos e as regras do app. Não grava nada.
- **Erro nunca fica escondido:** o que tem erro abre sozinho, e o link do erro da publicação abre a parte fechada e leva o foco.
- Orientações gerais e "Ligado ao plano" ficam abertos, depois das refeições (no protótipo estavam recolhidos): são textos que
  vão ao paciente e precisam ser vistos antes de publicar.

O que está fechado continua na página (`hidden`): o que está sendo digitado não se perde ao abrir e fechar.
