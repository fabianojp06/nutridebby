# Manual do usuário e Central de Ajuda — aviso do plano alimentar por WhatsApp (PD-134, proposta 1, Opção A)

Texto pronto para quem orquestra aplicar no documento "NutriDebby — Manual do sistema" e na Central de Ajuda. **Nada foi
publicado.** Os textos entre aspas são os da tela (`MSG_AVISO_PLANO_WHATSAPP`, `src/modules/notificacoes/aviso-plano.ts`).
O guia "Plano alimentar" da nutricionista subiu para a versão 4 (item novo em "Perguntas comuns"). Decisão do dono de
15/12/2026: só o aviso com o link (Opção A); o PDF anexado ao WhatsApp (Opção B) não entrou.

## Aba da nutricionista: Plano alimentar

Depois de publicar (ou de publicar a versão nova), a tela do plano mostra a caixa **"Avisar o paciente por WhatsApp"**:

- A mensagem que o paciente vai receber aparece antes do envio, em "Mensagem que o paciente recebe:". Ela é sempre assim:
  "{nome do consultório}: olá, {primeiro nome}! Seu plano alimentar foi atualizado. Abra no app: {link}". O plano **não**
  vai na mensagem — nem alimentos, nem quantidades, nem peso. O link abre o plano no app, e o paciente entra com a senha dele.
- Clique em **"Avisar por WhatsApp"**. A resposta é "Aviso enviado para a fila do WhatsApp. A situação aparece aqui em
  alguns instantes." Das 21h às 8h o aviso espera: "Fora do horário de envio (21h às 8h): o aviso sai em {data} às 08:00."
- Embaixo aparece "Último aviso por WhatsApp deste plano: {situação}" (agendado, enviado, entregue, lido, falhou ou "Não
  enviado: {motivo}").
- **Uma vez a cada 6 horas por plano.** Antes disso o botão fica desabilitado com "Este plano já foi avisado por WhatsApp há
  menos de 6 horas. Você pode avisar de novo a partir de {data e hora}." Ao publicar uma versão nova, ela pode ser avisada
  na hora. Um aviso que não saiu ("Não enviado") não conta para as 6 horas.
- O aviso conta na cota de WhatsApp do mês, como os lembretes e o convite.
- Quem avisou e quando fica no "Histórico de acessos" do paciente: "Avisou o plano por WhatsApp", na linha "Plano alimentar".

Quando o botão fica desabilitado, o motivo aparece logo abaixo dele:

| Situação | Texto na tela |
|---|---|
| WhatsApp não liberado na plataforma | "O WhatsApp ainda não está disponível na plataforma." |
| WhatsApp do consultório desconectado | "O WhatsApp do consultório está desconectado. Conecte em "WhatsApp" no menu." |
| Paciente arquivado | "O paciente está arquivado ou bloqueado." |
| Paciente sem acesso ao app (convite não aceito) | "O paciente ainda não tem acesso ao app (o convite não foi aceito)." |
| Sem autorização de WhatsApp (ou retirada) | "O paciente não autorizou receber mensagens por WhatsApp." |
| Sem telefone no cadastro | "O paciente não tem telefone no cadastro." |
| Cota do mês esgotada | "A cota de WhatsApp do mês acabou." |

Com o paciente bloqueado por pedido de exclusão, a caixa não aparece. A recepção não vê a caixa (o plano é tela só da
nutricionista).

## Item novo do guia (Central de Ajuda, "Plano alimentar" › Perguntas comuns)

"Avisar por WhatsApp" (no plano publicado): o paciente recebe só um aviso com o link do app, sem o plano e sem nenhum dado de
saúde; ele entra com a senha para ver. Precisa de telefone, autorização de WhatsApp, acesso ao app e o WhatsApp do
consultório conectado; conta na cota do mês. Cada plano pode ser avisado no máximo uma vez a cada 6 horas, e das 21h às 8h o
aviso sai às 8h.

## App do paciente

Nada mudou no app. A mensagem do WhatsApp leva ao "Plano" do app (o mesmo endereço do aviso no celular e do e-mail "Seu novo
plano alimentar está disponível"), que pede login como sempre.
