# Agenda nova: painel e app do paciente (31/12/2026)

**Pedido do dono (31/12/2026):** a agenda do painel e a do app na mesma linha da opção A da tela do plano, de forma autônoma, com as minhas recomendações, parando só no merge.

**Objetivo:** ver o dia de relance e chegar à consulta em um toque. Nada muda em regra, dado, permissão ou endereço.

## Caminhos considerados

1. **Só alinhar** o que existe: barato, mas continua com duas faixas de filtros antes da agenda e linhas da grade que esticam.
2. **Calendário de verdade, no servidor (escolhido):** uma barra só, grade proporcional ao horário, filtros recolhidos. Sem biblioteca nova e com a mesma `table` acessível.
3. **Calendário com arrastar e soltar:** exigiria biblioteca e regras novas (remarcar avisa o paciente). Fica fora.

## Painel

- **Barra única:** setas, "Hoje", o período em destaque com o resumo ("7 consultas · 2 com presença a registrar · 1 pedido a responder") e Dia, Semana, Mês e Lista num seletor.
- **Filtros recolhidos** em "Filtros e data", que diz o que está ligado ("Filtros e data: Clínica Centro · Ana Souza"). "Limpar filtros" só com filtro, sempre à vista. Continuam formulários GET, sem JavaScript.
- **Dia e Semana:** cada consulta começa no seu minuto e tem a altura da duração (6 rem por hora, 15 min = 24 px). O que se encontra fica lado a lado (`posicoes.ts`). Linha de "agora" em hoje. O dia do cabeçalho abre a visão Dia.
- **O que pede ação** ("Pedido", "Presença", "Remarcar") vem em texto no começo do bloco; nos blocos curtos e na grade do Mês, em sinal desenhado (interrogação, exclamação e seta em volta), explicado na legenda.
- **Mês:** até 3 consultas por dia com hora e nome, e cada uma abre a consulta. "Hoje" em círculo e em texto para o leitor de tela.
- **Celular e tablet:** tira dos sete dias com a contagem, que leva ao dia; consultas em cartões; dia vazio em uma linha. A grade da Semana aparece a partir de 1024 px, a do Dia a partir de 768.
- **Legenda** no fim, em uma linha que quebra.

## App do paciente

- **Minhas consultas:** cartão com o dia em destaque, data e hora, modalidade e situação; a próxima vem com a cor do consultório.
- **Sua consulta:** o mesmo dia em destaque, com local, endereço e situação.
- **Agendar e remarcar:** a semana entre duas setas; os horários de cada dia num cartão, em colunas; o escolhido fica marcado. O seletor é o mesmo da página pública e do link da consulta, que ganham a mesma aparência.

## Critérios de aceite

1. Textos, endereços e nomes lidos pelo leitor de tela continuam os de antes.
2. Alvo de 24 px no painel e de 44 px no app; sem rolagem lateral a 360 px; axe limpo nos três temas.
3. A situação nunca depende só da cor.
