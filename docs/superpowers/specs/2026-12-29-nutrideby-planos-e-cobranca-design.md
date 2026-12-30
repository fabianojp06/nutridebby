# NutriDeby — Planos, teste de 30 dias e cobrança — Design

Data: 29/12/2026 (horário de Brasília). Origem: conversa com o dono (WS Sistemas). Situação: **respostas do dono incorporadas; aguardando a aprovação final do documento; nada foi construído.**
Tabela de preços de partida: documento "Planos e preços — NutriDeby", de 23/12 (fora do repositório; os valores foram repetidos pelo dono na conversa).

## 1. Intenção e por quê
O NutriDeby hoje não tem plano, preço nem assinatura: o dono cria cada conta à mão e a nutricionista usa tudo. O dono quer **vender o produto em três planos** e **cobrar dentro do sistema**, com 30 dias de teste. A cobrança deve **conduzir sozinha** o ciclo de vida da conta (teste, pagamento, atraso, bloqueio), porque o dono não quer operar isso à mão e porque a conta precisa ser tratada do mesmo jeito sempre.
A spec do MVP (2026-09-27, "Fase 2 — Monetização") já previa: cobrança da assinatura pelo **Asaas** (PIX, boleto, cartão, webhooks) e teste de 30 dias. Este documento detalha a primeira parte dessa fase. O cadastro aberto ao público fica de fora.

## 2. Planos e preços
| | Essencial | Consultório | Consultório Completo |
|---|---|---|---|
| Para quem | Está começando a atender | Tem agenda cheia e quer ganhar tempo | Tem recepção |
| Mensal | R$ 49,90 | R$ 89,90 | R$ 139,90 |
| Anual (paga 10 meses) | R$ 499 | R$ 899 | R$ 1.399 |
| Pacientes ativos | até 30 | sem limite | sem limite |
| Inclui | agenda, plano alimentar, exames, financeiro, app do paciente | tudo do Essencial + rascunho de plano com IA, resumo do histórico com IA, questionários antes da consulta, site profissional | tudo do Consultório + acesso da recepção, leitura de laudos com IA, IA Nutri para o paciente |

**"Vários locais" saiu do Completo (decisão do dono, 29/12):** o recurso não existe no sistema e não será vendido antes de existir. O Fabiano recebeu por e-mail um rascunho para especificar o desenvolvimento. A página de planos **não cita** "vários locais" até ele ficar pronto.
Os valores anuais conferem com 10 mensalidades (49,90 × 10 = 499; 89,90 × 10 = 899; 139,90 × 10 = 1.399).

## 3. Objetivos, não-objetivos e anti-objetivos
**Objetivos**
1. Cada consultório tem um plano e um estado de assinatura, e o sistema libera ou limita recursos conforme o plano.
2. Teste de 30 dias com tudo do Completo; o plano é escolhido ao pagar.
3. Cobrança por cartão (recorrente), PIX e boleto, via Asaas, com nota fiscal emitida pelo Asaas.
4. Ciclo de vida automático, com avisos por e-mail e faixa no painel, e três travas de segurança (seção 7).
5. Estado **"só exportar"** que cumpre o DPA cláusula 13 (30 dias para baixar os dados).

**Não-objetivos (por ora)**
- Cadastro aberto ao público, página pública de preços (`/planos`), cupons, indicações, plano para mais de um consultório por conta.
- "Vários locais".
- Trocar o nome do produto nos textos legais (assunto separado: NutriDebby → NutriDeby).

**Anti-objetivos (seria fracasso mesmo funcionando)**
- Bloquear um consultório que está em dia (por erro de cobrança, webhook atrasado, fuso ou duplicidade).
- Eliminar dados de saúde sem o OK humano do dono.
- Cobrar da cliente algo que ela não contratou ou duas vezes pelo mesmo período.
- Mudar o comportamento das contas atuais antes de o dono ligar a cobrança.

## 4. Restrições
- Segredos (chaves do Asaas, token de webhook) **só no Easypanel**, nunca no código, no repositório nem no chat.
- Horário: deploy e merge fora de 03h–07h30 (Brasília). Todas as datas e prazos do ciclo contam em **America/Sao_Paulo**.
- Cada entrega é um PR com CI verde e **OK explícito do dono para o merge**. Migrations e mudanças no banco de produção pedem confirmação do dono antes de rodar.
- Isolamento por consultório (RLS) vale para as tabelas novas.
- Um único executor de CI: cada PR leva de 1h30 a 3h.
- O contrato (DPA, cláusula 13) manda: 30 dias para baixar os dados depois do fim; antes de eliminar, aviso por e-mail de que a guarda do prontuário continua sendo dever da nutricionista; depois, eliminação do servidor e confirmação por escrito; backups saem em até 6 meses.
- A liberação jurídica da IA (`iaLiberada`, `iaAtivadaEm`) **continua valendo por cima do plano**: estar num plano com IA não liga a IA sozinha.

## 5. Abordagens consideradas
- **1. Assinatura no nosso banco; o Asaas só cobra (ESCOLHIDA).** Estado e regras (teste, tolerância, "só exportar") ficam no sistema, com uma tarefa diária no pg-boss e webhooks do Asaas. Fonte da verdade nossa, testável, independente do provedor. Custo: mexe no login e na conferência de recursos.
- **2. Asaas como fonte da verdade; o sistema espelha.** Descartada: o teste de 30 dias, a tolerância de 7 dias e o "só exportar" são regras nossas e não cabem no Asaas; ficaria regra nos dois lados e o login dependeria de um serviço externo.
- **3. Só liberar recursos por chaves manuais (como hoje).** Descartada: contraria o pedido de automação.
**Entrega escolhida (opção 1 em três PRs):** (a) planos e limites com todas as contas isentas; (b) motor de estados só avisando; (c) Asaas e bloqueio real.

## 6. Estados da assinatura
```
teste ──paga──▶ ativa ──vence sem pagar──▶ em_atraso ──7 dias sem pagar──▶ so_exportar ──30 dias──▶ encerrada
  │                ▲                            │                               │
  └─dia 31 sem pagar────────────────────────────┼───────────────────────────────┘ (do teste vai direto a so_exportar)
                   └──────────── paga a qualquer momento (até encerrada) volta a ativa
isenta   = nunca bloqueia, sem cobrança (a Debby, parcerias, testes internos)
pausada  = o dono congela o ciclo; nada avança nem bloqueia
```
- **teste:** 30 dias corridos desde o início; tudo do Completo liberado. Para a conta nova, começa quando a nutricionista aceita o convite. Para as contas atuais, começa no dia em que o dono liga a cobrança (e nunca antes). **Como liga (decisão do dono, 29/12): em lote.** Antes, o dono marca como `isenta` a Debby e quem mais quiser deixar de fora; depois, **um único comando** de "ligar a cobrança" põe todas as outras em teste no mesmo dia.
- **ativa:** pagamento em dia, com o plano e o ciclo (mensal ou anual) escolhidos.
- **em_atraso:** vencimento sem pagamento. **7 dias de tolerância**: tudo funciona, com avisos (e-mail nos dias 1, 3 e 6; faixa no painel).
- **so_exportar:** o uso fecha para todos (nutricionista, recepção, app do paciente). Só a nutricionista entra, numa única tela de exportação dos dados de **todos** os pacientes, por **30 dias**. O bloqueio é automático, **sem OK humano**.
- **encerrada:** acabou o prazo de exportação. **A eliminação dos dados só acontece com o OK do dono** (seção 9).
- **Regra do "dia 31":** o teste dura 30 dias; a virada acontece às 00:00 de Brasília do dia seguinte ao 30º dia.
- Pagamento confirmado a qualquer momento (inclusive em `so_exportar`) volta a `ativa` e reabre o uso.
- A suspensão manual que já existe (`tenants.status = 'suspensa'`, feita pelo admin) **continua separada** e vence sobre a assinatura.

## 7. Automação e as três travas
A tarefa diária (pg-boss, horário de manhã, Brasília) avança os estados, manda os avisos e grava um resumo. Avisos do teste: dias 20, 27 e 30. Avisos em `so_exportar`: dias 23 e 29 dos 30.
**Travas (aprovadas pelo dono):**
1. **Isenta / pausada:** o dono marca uma conta e a automação nunca a bloqueia.
2. **Resumo diário** por e-mail ao dono: quem entrou em atraso, quem foi para "só exportar", quem pagou, o que falhou.
3. **Primeira semana só avisando:** nos 7 primeiros dias depois de ligar a cobrança, o motor **não bloqueia ninguém** (só avisa), para o dono conferir.
O bloqueio automático **não pede OK**. A eliminação definitiva **pede OK**.

## 8. Regras do plano
- **Limite do Essencial:** 30 pacientes **ativos** (`patients.status = 'ativo'`; arquivado e bloqueado não contam). O 31º cadastro é **impedido**, com aviso e o caminho para subir de plano. Quem já está cadastrado continua; arquivar libera vaga.
- **Trocar de plano:** **subir vale na hora**, com a **diferença proporcional** ao tempo que falta do período; **descer só na renovação** e só se a conta já couber (por exemplo: até 30 pacientes ativos para o Essencial; contas da recepção desativadas ao sair do Completo). O sistema mostra a lista do que precisa ser ajustado antes de confirmar. **No anual vale a mesma regra** (decisão do builder/assistente, não do dono; ver seção 12).
- **Cancelamento e reembolso (decisão do dono, 29/12):** a nutricionista **cancela a renovação** pela tela "Plano e cobrança"; o plano continua valendo até o fim do período já pago e depois a conta vai para `so_exportar`. **Reembolso integral nos 7 primeiros dias depois do primeiro pagamento** (arrependimento, CDC art. 49), feito pelo dono no painel do Asaas a pedido da nutricionista; depois desse prazo, sem reembolso do período já pago. O estado `ativa` ganha a marca "renovação cancelada" (não é um estado novo): ao fim do período pago a conta passa a `so_exportar`, e o Asaas não cobra de novo.
- **Pagamento:** cartão (recorrente), PIX e boleto. No **anual em cartão, até 3x sem acréscimo** para a cliente. Nota fiscal de serviço emitida pelo Asaas a cada pagamento.
- **Recursos por plano** conforme a tabela da seção 2, por um **ponto único** ("o que este consultório pode usar"), que substitui, aos poucos, as conferências espalhadas (cerca de 70 usos de chaves como `iaLiberada` e `documentosLiberados` hoje).

## 9. O estado "só exportar" e a eliminação
- Hoje a suspensão é total: ninguém abre sessão (`CONTA_SUSPENSA`, página `/indisponivel`) e a exportação exige consultório ativo (`tenantIsActive`). Então o estado novo precisa de um caminho próprio nas regras de sessão (`session-rules.ts`), permitindo **só** a nutricionista e **só** a tela de exportação.
- A exportação hoje é por paciente (ZIP, na tela de Privacidade). O estado novo exige uma **exportação completa do consultório** (todos os pacientes), que o DPA já cita como "pedido de exportação completa".
- Fim do prazo → estado `encerrada` → o dono recebe e-mail com a **lista do que seria eliminado** e confirma com um clique no painel. Só depois disso a eliminação é executada e a **confirmação por escrito** sai automaticamente (cláusula 13 do DPA). Cópias de segurança saem no ciclo normal (até 6 meses).

## 10. Tela "Plano e cobrança" (só dentro do sistema)
Em Configurações, para a nutricionista: plano atual e o que inclui; uso de pacientes ("22 de 30"); no teste, uma faixa "faltam X dias"; botão para pagar ou trocar de plano (cartão, PIX ou boleto; parcelas no anual); histórico de cobranças e notas. Não há página pública de preços nesta fase. O admin (dono) vê o estado de cada conta, marca isenta/pausada e confirma eliminações.

## 11. Entregas (cada uma é um PR com CI verde e OK do dono)
**Entrega 1 — Planos e limites, sem cobrança.** Tabelas de plano e assinatura (todas as contas atuais `isenta`), ponto único de recursos por plano, tela "Plano e cobrança" (somente leitura: plano, uso, o que inclui), limite de 30 do Essencial. **Aceite:** nada muda para as contas atuais; o limite funciona numa conta de teste marcada como Essencial.
**Entrega 2 — Motor de estados, só avisando.** Tarefa diária, estados, avisos por e-mail e faixa, resumo diário, estado "só exportar" e exportação completa, tudo **sem bloquear ninguém** (modo "só avisa"). **Aceite:** simulação de uma conta passando por todos os estados em teste automatizado e num consultório de teste; avisos saem nos dias certos.
**Entrega 3 — Asaas e bloqueio real.** Integração (primeiro **sandbox**, depois produção), webhooks, parcelas no anual, nota fiscal, troca de plano com proporcional, e então o bloqueio automático liga (depois da semana só avisando). **Aceite:** ciclo completo no sandbox (teste → pago → atraso → só exportar → pago de novo); webhook repetido não cobra nem libera duas vezes.

## 11-B. Cronograma (metas; horários de Brasília; contado a partir da aprovação deste documento)
Início em **29/12/2026, 20:00**. **Início real: 29/12, 20:10**, com a E1-00 (plano da Entrega 1, 20:10–20:18); a E1-01 rodou 20:42–20:49 e a E1-02 20:49–20:53. **Entrega 2 (30/12):** plano revisado 09:21; Task 1 (E2-01, banco) 09:29–09:45, Task 2 (máquina de estados) 09:46–09:49, Task 3 (motor, E2-02) 09:50–10:01; as trilhas A (avisos, faixa e resumo, 10:08–10:12), B (só exportar, 10:26), C (exportação completa, 10:49) e D (inventário, ligação em lote, pausa e retomada, 10:11–10:25) rodaram em paralelo de 10:02 a cerca de 10:45; merges 10:50–10:55; Task 10 (simulação, script do dev, documentação) a partir de 10:59. Cerca de **106 horas** de trabalho somadas, concentradas em 8 dias porque as trilhas rodam em paralelo (workflow). **Entrega 3 (30/12):** construção a partir das 14:12; o PR-3 ainda está por abrir (meta M4, 05/01, 14:00). Quadro vivo, por etapa, em: https://claude.ai/artifact/BXP1ETtv6BycHSr76mu5n3
| Marco | Meta | O que entrega |
|---|---|---|
| M1 | 29/12, 20:00 | Início |
| M2 | 31/12, 15:00 | PR-1 no ar: planos e limites (a migração roda no deploy, com a confirmação do dono) |
| M3 | 03/01, 12:00 | PR-2 no ar: motor de estados, só avisando |
| M4 | 05/01, 14:00 | PR-3 no ar: Asaas e pagamentos, ainda sem bloquear |
| M5 | 06/01, 11:00 | Cobrança ligada em lote; semana só avisando |
| M6 | 13/01, 11:00 | Bloqueio automático liga |
Folga provável: **+2 dias** por fila do CI, OKs e conta do Asaas. Riscos: Easypanel sem puxar a imagem (403 do ghcr.io, do dono); fila única do CI; conta Asaas em testes até 01/01 12:00; OK do dono nos marcos; contador e Termos até 05/01; conflitos e lint dos agentes.
**Acompanhamento:** o quadro é atualizado a cada marco (status e datas reais); a etapa que passa do prazo aparece como atrasada; o painel lateral e o e-mail ao Fabiano acompanham cada entrega em produção.

## 12. Decisões do assistente (o dono pode corrigir)
Decididas depois da revisão independente do documento; cada uma é uma proposta, não algo que o dono disse.
1. **Anual = mensal na troca de plano:** subir na hora com proporcional; descer só na renovação.
2. **Nomes dos estados:** `teste`, `ativa`, `em_atraso`, `so_exportar`, `encerrada`, `isenta`, `pausada`.
3. **Contagem de dias:** o dia do início é o dia 0; o teste termina às 00:00 (Brasília) do 31º dia depois do início (30 dias completos). Avisos do teste nos dias 20, 27 e 30; do atraso nos dias 1, 3 e 6; da exportação nos dias 23 e 29. Cada aviso sai **uma vez** (fica registrado). Se a tarefa diária ficar parada, ao voltar ela manda o aviso que faltou uma vez só e **nunca avança dois estados no mesmo dia**.
4. **Horário do motor:** 08:00 de Brasília, todos os dias.
5. **Cobrança:** cartão = assinatura recorrente do Asaas; PIX e boleto = cobrança gerada pelo sistema 10 dias antes do vencimento do período, com aviso por e-mail. A tolerância de 7 dias conta **a partir do vencimento**. Para não bloquear quem já pagou: o PIX confirma na hora; se há um **boleto emitido e ainda dentro do prazo**, o bloqueio espera o vencimento dele **mais 3 dias úteis** de compensação.
6. **Troca de plano e pagamento:** o upgrade passa a valer quando o pagamento da **diferença** é confirmado (cobrança avulsa; à vista no PIX e no boleto, até 3x no cartão). Enquanto houver cobrança de troca pendente, o sistema não aceita outra troca.
7. **Recursos e plano:** o que não estiver na tabela da seção 2 fica **liberado em todos os planos**. Recurso fora do plano aparece **bloqueado, com convite para subir de plano** (não some e não devolve erro). O mapeamento recurso → plano é feito na Entrega 1, numa tabela que o dono revisa no PR. A liberação jurídica da IA segue valendo por cima.
8. **Escolher o Essencial com mais de 30 pacientes ativos:** o sistema só confirma quando a conta couber (arquivando), mostrando a lista.
9. **Pausada e isenta:** `isenta` nunca bloqueia nem cobra. `pausada` **congela os prazos** (guarda os dias que restam) e **reabre o uso** se a conta estava em atraso ou em "só exportar". Quem marcou e quando fica registrado.
10. **Conta nova que nunca aceita o convite:** não entra em teste. O convite segue com a validade que já tem (72 h) e pode ser reenviado, sem consumir o teste.
11. **Exportação completa (versão 1):** o mesmo conteúdo da exportação por paciente, para **todos** os pacientes, em lote, mais a agenda e o financeiro do consultório em planilha. Cada download fica registrado em auditoria. Arquivo único fica para depois.
12. **Nota fiscal é requisito para ligar a cobrança real.** Se o Asaas não atender a prefeitura da empresa, o dono emite pelo contador e a cobrança real só liga depois de resolver.
13. **"Primeira semana só avisando" é uma janela global:** o motor só bloqueia a partir de (data em que o dono liga a cobrança + 7 dias); antes disso só avisa. Existe também uma chave global para o dono manter o bloqueio desligado por mais tempo.
14. **Resumo diário e pedido de OK da eliminação** vão para **todos os admins** da plataforma. Basta o OK de um admin, e a confirmação registra quem e quando.
15. **Reembolso nos 7 primeiros dias:** ao estornar no Asaas, o sistema registra o estorno, cancela a assinatura e a conta entra direto em `so_exportar`, sem esperar o fim do período (a confirmar pelo dono).

## 13. O que fica para quem constrói
Modelagem das tabelas e migrations (padrão "expandir" do projeto); inventário das conferências de recurso existentes e a ordem de migração para o ponto único; desenho dos webhooks do Asaas (autenticação, idempotência, ordem de eventos); cálculo do proporcional e das parcelas; configuração de nota fiscal no Asaas; textos dos e-mails e da faixa; testes (máquina de estados como função pura, com relógio simulado); exportação completa do consultório (tamanho, fila, expiração do arquivo).

## 14. Pendências do dono (fora do código)
1. **Criar a conta do Asaas da empresa** (começar pelo sandbox) e guardar as chaves só no Easypanel.
2. **Confirmar com o contador** que a prefeitura da empresa é atendida pela nota fiscal do Asaas.
3. **Textos legais:** os Termos de Uso precisarão tratar de cobrança, renovação automática, **cancelamento e a política de reembolso já decidida** (integral nos 7 primeiros dias depois do primeiro pagamento, sem reembolso do período pago depois disso). O DPA (cláusula 13) diz "pedido de exportação completa à operadora"; com a exportação pelo painel isso pode precisar de nova versão. Mudar texto de versão aceita exige versão nova e novo aceite.
4. Definir quando ligar a cobrança para as contas atuais (o teste de 30 dias delas começa nesse dia).
