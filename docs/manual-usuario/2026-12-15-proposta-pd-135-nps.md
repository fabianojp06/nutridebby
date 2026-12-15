# Manual do usuário e Central de Ajuda — PD-135 (pesquisa de satisfação, NPS)

Texto pronto para quem orquestra aplicar no documento "NutriDebby — Manual do sistema" e na Central de Ajuda. **Nada foi
publicado.** Os textos entre aspas são os da tela (`MSG_NPS`, `src/modules/nps/constantes.ts`). Guias que subiram: Relatórios
(versão 3), Configurações (versão 19) e o do app do paciente (versão 12).

## Aba da nutricionista: Configurações › "Pesquisa de satisfação (NPS)"

A pesquisa vem **desligada**. Para ligar, marque "Enviar pesquisa de satisfação (NPS)" e toque em "Salvar".

- Ligada, um dia depois de cada consulta marcada como realizada, o paciente **que tem conta no app** recebe uma pergunta:
  "De 0 a 10, quanto você recomendaria o atendimento de {seu nome profissional} a um amigo?", com um motivo opcional.
- O aviso chega por e-mail e por notificação no app (se ele ativou), entre 9h e 20h, e a pesquisa fica aberta por 14 dias.
- Cada paciente recebe **no máximo uma pesquisa a cada 90 dias**, mesmo com várias consultas.
- Só as consultas realizadas **depois** de ligar a pesquisa contam. Desligar para os envios novos; as respostas continuam no
  relatório.
- A resposta é **identificada**: você vê o nome de quem respondeu. Ela **não é publicada** no site nem entra nas opiniões; a
  recepção não vê; a inteligência artificial não lê.

## Aba da nutricionista: Relatórios › "Satisfação (NPS)"

- **Nota NPS do período**: promotores (notas 9 e 10) menos detratores (0 a 6), em porcentagem das respostas — vai de −100 a +100.
  Sem respostas, aparece "NPS: sem respostas no período"; com menos de 5 respostas, a nota vem com o aviso "Poucas respostas".
- As contagens: respostas, promotores, neutros (7 e 8), detratores, pesquisas enviadas, dispensadas ("Agora não") e vencidas sem
  resposta.
- **NPS por mês**: o gráfico de barras e a tabela.
- **Respostas**: o nome do paciente (toque para abrir a ficha), a data, a nota e o motivo, das mais recentes para as mais antigas.
- Escolha os meses em "De" e "Até" e toque em "Aplicar". "Baixar CSV" e "Ver versão para imprimir" funcionam como nos outros
  relatórios.
- Cada abertura da lista fica registrada no consultório; baixar o CSV ou imprimir registra "Exportou — Relatórios" no
  "Histórico de acessos" de cada paciente da lista.
- A recepção não vê esta aba.

## App do paciente: Hoje › "Pesquisa de satisfação"

Quando a sua nutricionista usa a pesquisa, um dia depois da consulta aparece em Hoje o cartão "Pesquisa de satisfação". Toque em
"Responder":

1. Escolha uma nota de 0 a 10 ("0 = nada provável", "10 = com certeza").
2. Se quiser, conte o motivo (até 500 caracteres).
3. Toque em "Enviar". Aparece "Obrigado! Sua resposta foi enviada à sua nutricionista."

"Sua resposta é vista pela sua nutricionista, com o seu nome. Ela não é publicada em lugar nenhum." Se preferir não responder,
toque em "Agora não": a pesquisa some e só volta depois de 90 dias.

## Perguntas comuns (Central de Ajuda)

- **A resposta é anônima?** Não. A nutricionista vê o nome de quem respondeu.
- **A resposta aparece no site?** Não. A pesquisa é separada das opiniões do site.
- **Posso mudar a nota depois?** Não: a resposta enviada não muda.
- **O que acontece com a resposta se eu pedir a exclusão dos meus dados?** O motivo que você escreveu é apagado quando o pedido é
  atendido; a nota fica e, depois do prazo legal, sem o seu nome. A cópia dos seus dados ("Meus dados") traz as suas respostas.
