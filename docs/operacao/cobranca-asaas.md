# Cobrança pelo Asaas: roteiro do dono para ligar em produção

Este roteiro é seu (do dono). O código da Entrega 3 não faz nenhum destes passos. Siga na ordem. Cada passo diz quem faz, onde e como conferir.

Regras que valem em todos os passos:
- **Nenhum valor secreto vai para chat, e-mail, repositório ou log.** Este documento cita só os **nomes** das variáveis.
- **A configuração muda pelo Easypanel**, nunca por `docker service update`: o Easypanel sobrescreve no próximo deploy.
- **Antes de implantar, lembre do snapshot, e do risco dele.** Hoje o snapshot da Hostinger **congela o servidor** e exige **reboot manual**. Com a produção no ar, pese isso antes de pedir um snapshot.
- Deploy e merge fora de 03h–07h30 (horário de Brasília).
- O sistema não cobra ninguém até você ligar a cobrança (passo 6). Até lá, a conta de ninguém muda.

Detalhes técnicos de como a cobrança funciona: `docs/manual-tecnico/04-modulos-clinicos.md`, seção 4.z.

## Passo 0. Responder as decisões em aberto

No plano da Entrega 3 (`docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-3.md`), seção "Decisões para o dono confirmar", há 6 perguntas. Em 30/12/2026, 11:09 (Brasília), você aprovou as 6 recomendações como estão. Se quiser mudar alguma, avise antes do passo 3. Resumo do que vale:

1. Descer de plano sem caber: avisa no dia em que a renovação nasce, reconfere todo dia e cobra o plano menor assim que couber. Sem caber no vencimento, vale o plano atual.
2. Essencial pago que deixou de caber fica no Consultório pelo preço do Essencial, sem bloquear.
3. Anual no cartão: a cliente paga uma fatura nova a cada ano (não é debitado sozinho).
4. Estorno do período atual: a conta vai a "só exportar" no dia seguinte, pelo motor, respeitando o modo "só avisa".
5. Ao pagar durante o teste, o plano começa hoje; os dias que sobravam do teste se perdem. A tela avisa.
6. Subir de plano espera o pagamento da renovação, nos 10 dias antes dela.

## Passo 1. Termos de Uso e DPA (pendência sua, não é código)

Sem isto, a cobrança real **não liga**.
- Termos de Uso com cobrança, renovação automática, cancelamento e reembolso (integral nos 7 primeiros dias depois do primeiro pagamento).
- Decidir sobre a nova versão do DPA (cláusula 13, exportação pelo painel).
- Texto novo aceito exige **novo aceite** das nutricionistas.

## Passo 2. Contador

Pedir ao contador:
- Confirmar que o Asaas atende a prefeitura da empresa para nota fiscal de serviço.
- O **código do serviço municipal** e a **alíquota do ISS**.

Você vai digitar esses dados no passo 5 (seção "Nota fiscal" do admin). São cinco campos.

## Passo 3. Sandbox no servidor (teste sem dinheiro de verdade)

1. Peça a chave do **sandbox** no painel do Asaas (ambiente de testes). Ela começa com `$aact_hmlg_`. Confira que o `$` do começo não foi removido na hora de copiar. Se faltar, o app recusa subir e avisa o **nome** da variável, nunca o valor.
2. No **Easypanel**, projeto `nutri`:
   - Serviços `app` **e** `worker`: criar `ASAAS_AMBIENTE` com o texto `sandbox` e `ASAAS_API_KEY` com a chave do sandbox.
   - Só no serviço `app`: criar `ASAAS_WEBHOOK_TOKEN`, um texto aleatório de **pelo menos 32 caracteres**, gerado com `openssl rand -base64 48`. Nunca use a chave da API como token.
   - As três variáveis andam juntas: com uma sem as outras, o app não sobe.
3. Lembre do snapshot e do risco dele (aviso acima), e então **implante** os dois serviços.
4. No admin do NutriDeby, seção **Cobrança**, em "Consultórios de teste do sandbox", marque **só a conta de teste**. As contas reais continuam vendo "O pagamento pelo NutriDeby está indisponível no momento.", e nenhum CPF ou CNPJ de cliente real vai ao sandbox.

Conferir: a conta de teste abre `/conta/pagamento`; qualquer outra não.

## Passo 4. Webhook no painel do Asaas (sandbox)

No painel do Asaas (sandbox), configure o webhook:
- **URL:** `https://<domínio do app>/api/webhooks/asaas`
- **Token de autenticação:** o mesmo valor de `ASAAS_WEBHOOK_TOKEN`.
- **Envio não sequencial** (não marque a fila sequencial).
- **Eventos:** os de cobrança (`PAYMENT_*`) e os de nota fiscal (`INVOICE_*`).

Teste:
1. Marque a conta de teste como `ativa`, pela admin.
2. Com essa conta, pague um **PIX de teste**. Confira "Paga" no histórico de `/conta/pagamento`.
3. No painel do Asaas, **reenvie o mesmo evento**. Confira que **nada muda** (o período não é estendido de novo).

Se o webhook não chega, a conciliação (de hora em hora, aos :30) acha o pagamento mesmo assim. Um 401 no painel do Asaas quer dizer token diferente; um 404 quer dizer que o `app` está sem `ASAAS_WEBHOOK_TOKEN`.

O plano tem uma lista "a confirmar no sandbox" (por exemplo, se as mensalidades seguintes do cartão são debitadas sozinhas). Ela vai nos dados do PR-3.

## Passo 5. Produção

Só depois do passo 1 e do contador (passo 2).
1. No Easypanel, nos serviços `app` e `worker`: trocar `ASAAS_AMBIENTE` para `producao` e `ASAAS_API_KEY` para a chave de **produção** (começa com `$aact_prod_`). No `app`, trocar `ASAAS_WEBHOOK_TOKEN` por um token **novo**. Snapshot e risco como acima; depois implantar.
2. Configurar o webhook de produção no painel do Asaas, do mesmo jeito do passo 4, com o token novo.
3. No admin, seção Cobrança, preencher a seção **Nota fiscal** com os dados do contador.
4. **Esvaziar** a lista "Consultórios de teste do sandbox" (em produção ela é ignorada, mas deixe vazia).

Sem a nota fiscal preenchida e sem a chave de produção, o botão de ligar a cobrança não aparece.

## Passo 6. Ligar a cobrança (meta: 06/01, 11h)

1. Marque como **Isenta** a Debby e quem mais ficar de fora.
2. Confira a **prévia**: quantas contas entram e quantas ficam de fora.
3. Clique em **"Ligar a cobrança"** e confirme.

A partir daí, o sistema começa a cobrar e avisar, **sem bloquear ninguém**. Leia o **resumo diário** todos os dias durante a primeira semana: ele lista quem pagou ontem, as falhas da cobrança e os casos para você conferir (pagamento em duplicidade, estorno, pagamento depois da eliminação dos dados).

## Passo 7. Ligar o bloqueio (meta: a partir de 13/01, 11h)

Só depois da semana só avisando. Na seção Cobrança, o botão **"Ligar o bloqueio automático"** aparece a partir do 7º dia. O registro fica em `admin_actions`. **"Desligar o bloqueio automático"** volta ao modo só avisa na hora, se algo parecer errado.

## Passo 8. Reembolso

A pedido da nutricionista e dentro do prazo mostrado na página da conta (7 dias depois do primeiro pagamento), estorne **no painel do Asaas**. O sistema registra o estorno sozinho; você não precisa mexer em mais nada.

Pagamentos que o resumo diário marcar como "conferir e reembolsar" (duplicidade, assinatura antiga, pagamento depois da eliminação) também são reembolsados por você no painel do Asaas.

## Se algo der errado

- **Desligar o bloqueio** (passo 7) resolve qualquer susto de conta bloqueada. A conta que pagou nunca fica bloqueada: o pagamento confirmado volta a conta a `ativa` na hora.
- Chave ou ambiente errado: o `app` não sobe e a mensagem cita só o nome da variável.
- Para parar de cobrar de vez, remova as três variáveis do Easypanel; a tela de pagamento some para todos e as contas não mudam.
