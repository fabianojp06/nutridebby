# Runbook do dono — Mensagens e recados (Plano 25)

Origem: spec [`2026-11-17-nutridebby-25-chat-recados-design.md`](../superpowers/specs/2026-11-17-nutridebby-25-chat-recados-design.md)
(v0.3, §9.9) e plano [`2026-11-17-nutridebby-25-chat-recados.md`](../superpowers/plans/2026-11-17-nutridebby-25-chat-recados.md)
(Task 1). Entrega em quatro PRs: **PR 1** (fundação no banco: tabelas, RLS, gatilhos, funções e guardas — nada visível),
**PR 2** (conversa de texto), **PR 3** (anexos, dúvida da IA Nutri respondida pela conversa e recados) e **PR 4** (recado
por local de atendimento, só com o Plano 23 PR 2 na `main`).

Este runbook nasce no PR 1 e é completado nas tarefas T5 (titular: exportação e anonimização), T8 (anexos) e T10
(recados), cada uma com a própria seção "Volta atrás" (CH-D52).

---

## 1. PR 1 — fundação no banco

O PR 1 só **acrescenta** (spec §9.9, "expansão, nunca contração"):

- duas migrations — a gerada `mensagens` (as sete tabelas novas: `chat_conversas`, `chat_mensagens`, `chat_leituras`,
  `chat_configuracoes`, `chat_avisos_nutri`, `chat_horarios` e `recados`, e os CHECKs ampliados) e a custom `rls_mensagens` (RLS, políticas,
  auditoria, `REVOKE`/`GRANT`, o `EXCLUDE` do horário, os gatilhos e as funções). O número de cada uma é o que o
  `pnpm db:generate` der em cima da `main` do momento;
- três CHECKs **ampliados** (só valores novos; os antigos continuam aceitos): `notifications.tipo` (+ `chat_mensagem`,
  `recado`), `stored_files.tipo` (+ `chat_anexo`, `chat_anexo_original`) e `ia_nutri_mensagens.resolucao`
  (+ `respondida`);
- a política `paciente_arquivo_insert` de `stored_files` refeita com mais um tipo (`chat_anexo_original`): o paciente
  continua gravando a foto original do diário e o original do exame enviado.

Nenhuma coluna nova em tabela existente; nada é apagado nem renomeado. Nenhuma tela, rota, item de menu ou aviso muda:
o código que usa as tabelas chega no PR 2.

**Antes do merge** (merge = deploy; as migrations rodam sozinhas no boot):

1. OK explícito do dono no PR; nunca das 03h às 07h30 BRT.
2. **Sem snapshot da Hostinger** (o snapshot congela a VPS, aviso de 06/11/2026): a migration é só aditiva e o backup
   restic diário cobre o banco.
3. Depois do deploy, conferir no log do `nutri_app` a linha "Migrations aplicadas" e que o painel e o app do paciente
   abrem normalmente (nada muda para quem usa).

### Volta atrás (PR 1)

Voltar para a imagem anterior ao PR 1 **não exige desfazer nada no banco**. A imagem anterior não conhece as sete tabelas
novas e simplesmente as ignora; os CHECKs ampliados aceitam todos os valores que ela grava; a política
`paciente_arquivo_insert` refeita aceita os mesmos tipos de antes (mais um que ela nunca usa). Como nenhuma tela usa as
tabelas antes do PR 2, elas estão vazias.

- **Não** apagar as tabelas nem reverter as migrations à mão: a próxima imagem (com o PR 1) as encontra prontas, e o
  registro das migrations (`drizzle.__drizzle_migrations`) continua coerente.
- Se o problema for na própria migration (o boot falhou ao aplicá-la), a transação da migration é desfeita inteira: o
  banco fica como antes e a imagem anterior sobe sem nada a fazer. Abrir um incidente e não tentar de novo sem a correção.

Depois que a conversa estiver em uso (PR 2 em diante), voltar para uma imagem anterior ao PR 2 tem os efeitos da §9.9 da
spec (nada apaga nem expõe dado; a rede de limpeza recolhe ao voltar). Essa parte é escrita nas seções das T5, T8 e T10.

---

## 2. PR 2 — conversa de texto (titular: exportação e anonimização)

O PR 2 não tem migration: usa as tabelas, os gatilhos e as funções do PR 1. Para o titular, o que muda:

- **Exportação** (`dados.json`, nos dois escopos): as seções `conversa` (liberação com nome e CRN de quem liberou, forma
  do TCLE, pausa) e `mensagens` (autor, carimbo só nas da nutricionista, recado, resposta à dúvida e risco pelo rótulo).
  Os anexos no ZIP entram no PR 3.
- **Pedido de exclusão atendido:** a conversa fica, só para consulta (é prontuário, CH-D2/CH-D25); os avisos pendentes do
  chat viram "ignorada" pelo caminho de sempre.
- **Anonimização** (job diário `retencao-lgpd`): `apagarConversaDoTitular` marca como `falhou` o anexo ainda em
  processamento, apaga os originais, depois os anexos convertidos, e chama `app_chat_apagar_do_titular`. A transação
  final reconfere que não sobrou anexo de chat (se sobrou, nada é anonimizado e o dia seguinte tenta de novo). A **rede
  de limpeza** (`apagarConversasDosAnonimizados`) roda no início de cada tenant e apaga a conversa de quem já tem
  `anonimizado_em`.

### Volta atrás (PR 2)

Voltar para a imagem anterior ao PR 2 depois que a conversa estiver em uso (spec §9.9). Nada apaga nem expõe dado, mas:

1. **Anonimização sem o chat.** A imagem antiga anonimiza sem conhecer o chat: grava `anonimizado_em` e deixa a conversa,
   as mensagens e os anexos desses titulares. Quando a imagem nova voltar, a rede de limpeza
   (`apagarConversasDosAnonimizados`, no início de cada tenant do job diário) apaga tudo. Não apagar à mão.
2. **Avisos do chat no worker antigo.** Um worker com imagem anterior ao PR 2 não conhece os tipos `chat_mensagem` e
   `recado` de `notifications`: ao pegar uma linha dessas, grava `falhou` com o erro `sem_modelo`. Nada vaza (a linha
   não tem conteúdo), mas **o aviso se perde**: o paciente não recebe aquele push ou e-mail. Depois da volta, as
   mensagens continuam no app e aparecem como não lidas.
3. **Exportação sem a conversa.** O ZIP gerado pela imagem antiga sai sem as seções `conversa` e `mensagens`. Se um
   titular pediu a exportação nessa janela, gerar de novo depois que a imagem nova voltar.
4. **Anexos em processamento** (só a partir do PR 3) ficam parados até a varredura nova (RN-474).
5. **Aviso de mensagens à nutricionista com o app novo e o worker antigo.** O job de e-mail `aviso_mensagens_nutri`
   ("Mensagens novas de pacientes", RN-458), enfileirado pelo app novo, cai no `default` do renderizador do worker antigo
   ("Tipo de e-mail desconhecido") e se esgota nas 3 tentativas da fila `email`, em cerca de 7 min. Nada vaza (o corpo é
   fixo, sem conteúdo da conversa), mas **o aviso se perde**: a nutricionista vê as mensagens novas na caixa do painel.

Registrar no incidente a janela (início e fim) em que a imagem antiga ficou no ar.

---

## 3. PR 3 — anexos, dúvida da IA Nutri respondida pela conversa e recados

O PR 3 não tem migration: os tipos de arquivo (`chat_anexo`, `chat_anexo_original`), as colunas do anexo, o gatilho e
`app_chat_soltar_anexo` vieram no PR 1. Esta seção é completada por tarefa (T8a, T8b, T9, T10).

### 3.1 Anexos da nutricionista (T8a)

- **Envio:** "Anexar arquivo" na conversa do painel — JPG, PNG, HEIC/HEIF ou PDF, conferidos pelo conteúdo, até 10 MB.
  PDF fica pronto na hora (`chat_anexo`); imagem fica "Imagem em processamento…" (`chat_anexo_original`) até o job
  `chat-anexo` do **worker** convertê-la em JPEG sem metadados (lado maior 1.600 px; acima de 40 MP, "Não foi possível
  processar a imagem.") e apagar o original. Teto de 100 anexos por dia por consultório (no fuso), sob a trava
  `chat-anexos-tenant`; o texto continua sem teto.
- **Rota:** `POST /api/painel/mensagens/[patientId]/anexo` (multipart, até 10 MB + margem, no máximo 2 envios ao mesmo
  tempo por processo). Sem JS, o "Enviar" manda o formulário inteiro (texto e anexo) a essa rota, que volta à conversa
  com 303 (`?erro=<código>` no erro: `vazio`, `longo`, `formato`, `tamanho`, `cota`, `limite`, `conversa`, `carimbo`,
  `falha`; CH-D78).
- **"Abrir":** `GET /api/painel/mensagens/[patientId]/anexos/[mensagemId]` e `GET /api/p/mensagens/anexos/[mensagemId]`
  — só o anexo pronto (nunca o original, que pode ter EXIF/GPS), com leitura auditada (entidade `chat`, a mensagem e o
  paciente da linha) e 303 para a URL assinada de 5 min. Mensagem de outra conversa → 404, sem registro.
- **Fila:** `chat-anexo` (2 novas tentativas, 120 s cada, um por vez). Na última tentativa, a mensagem vira `falhou` e o
  original sai. Se a anonimização levar a mensagem a `falhou` no meio da conversão, o job desiste (sem JPEG no disco nem
  em `stored_files`); quem solta o original é a anonimização (CH-D59).
- **Conferir depois do deploy** (pelo painel, nunca pelo banco de produção): enviar um PDF e uma foto numa conversa de
  teste; a foto passa de "Imagem em processamento…" a "Imagem" com "Abrir" em poucos segundos com o worker no ar.

### Volta atrás (PR 3, anexos)

1. **Imagem sem conversão.** Com o worker anterior ao PR 3, a fila `chat-anexo` não tem consumidor: as imagens enviadas
   ficam "Imagem em processamento…" e o original (com EXIF/GPS) fica no disco, contado na cota — nunca servido. Quando a
   imagem nova voltar, o job converte as que ainda estiverem na fila; as que o pg-boss tiver expirado ficam para a
   varredura `expirar-chat-anexo` (T8b, RN-474), que as leva a `falhou` e apaga o original. Não apagar à mão.
2. **Rotas sem o app novo.** Com o app anterior, "Anexar arquivo" e "Abrir" somem; os anexos já enviados aparecem só com
   o rótulo (PDF com nome e tamanho, "Imagem"), sem link. Nada é apagado.

### 3.2 Fotos do paciente, varredura e ZIP (T8b)

- **Envio pelo app:** "Enviar foto" — JPG, PNG ou HEIC/HEIF, conferidos pelo conteúdo (PDF é recusado, mesmo com nome
  `.jpg`), até 10 MB, com texto opcional. Limites sob a trava do paciente: 30 mensagens por hora, 200 por dia e 20 fotos
  por dia. A foto fica "Enviando foto…" até o job `chat-anexo` convertê-la (sem EXIF/GPS); "Não foi possível processar a
  foto. Tente outra." se falhar.
- **Rota:** `POST /api/p/mensagens/foto` (multipart, até 10 MB + margem, no máximo 2 envios por processo e 1 por conta).
  Sem JS, o botão "Enviar foto" manda texto e foto à rota, que volta à conversa com 303 (`?erro=<código>`: `vazio`,
  `longo`, `formato`, `tamanho`, `cota`, `limite`, `muitas`, `conversa`, `falha`; CH-D80).
- **Varredura `expirar-chat-anexo`** (worker, de 15 em 15 min, RN-474): mensagem em processamento há mais de 1 h sem job
  vivo → `falhou` e o original sai; original que sobrou numa mensagem pronta ou com falha → apagado; arquivo `chat_*` sem
  mensagem há mais de 1 h → apagado. O anexo servido (`anexo_path`) nunca sai aqui — só na anonimização. O log leva só
  contagens, ids e códigos.
- **Exportação:** os anexos prontos vão no ZIP em `mensagens/<data>-<id da mensagem>.<ext>` (nunca o nome original; o id completo, V6); no
  `dados.json`, cada mensagem com anexo leva `anexo: { nome, tipo, situacao, arquivo }`.

### Volta atrás (PR 3, fotos e varredura)

1. **Sem a varredura.** Com o worker anterior, a fila `expirar-chat-anexo` não tem consumidor: mensagens presas e
   originais que sobraram ficam até a imagem nova voltar (a primeira rodada limpa). Nada é servido nesse meio-tempo.
2. **App anterior.** "Enviar foto" some; fotos já enviadas aparecem como "Foto" sem "Abrir". Um ZIP gerado pela imagem
   anterior sai sem a pasta `mensagens/` e sem o campo `anexo`: gerar de novo depois da volta, se o titular pediu.

### 3.3 Dúvida da IA Nutri respondida pela conversa (T9)

- Na dúvida aberta (sem o selo de quem desativou a IA Nutri), "Responder na conversa" leva à conversa com a faixa
  "Respondendo à dúvida de {data}". A mensagem enviada resolve a dúvida na mesma transação (`resolucao = 'respondida'`,
  em nome da usuária) e o paciente recebe o push de mensagem; no app, a dúvida mostra "Sua nutricionista respondeu em
  Mensagens." O texto da dúvida nunca vai para a mensagem (CH-D13).

### Volta atrás (PR 3, dúvida)

A imagem anterior não conhece `respondida`: a dúvida respondida aparece como "aberta" na ficha e para o paciente, e a
exportação sai sem a situação certa (spec §9.9 b). Ela **não volta à fila** (`resolvida_em` está gravado). Quando a imagem
nova voltar, tudo aparece certo; nada a fazer no banco.

### 3.4 Recados (T10)

- **Envio:** Mensagens › "Recados" › "Novo recado" — texto de até 1.000 caracteres para "Todos os pacientes com app" ou
  "Pacientes com as etiquetas" (de 1 a 10, qualquer uma delas). "Revisar" mostra para quantos vai e quantos ficam de fora
  (sem acesso ao app); "Enviar recado" grava. Tetos: **500 destinatários** por recado e **10 recados por dia** por
  consultório (no fuso), sob a trava `recados-tenant`. Sem nome profissional e CRN no Perfil, o recado não sai.
- **O que acontece:** uma linha em `recados` (imutável: sem UPDATE nem DELETE; o rótulo do filtro é gravado no envio) e,
  na mesma transação, uma cópia na conversa de cada destinatário — a conversa que não existia nasce **sem liberação**
  (o paciente só lê) e não aparece em "Conversas" da caixa (CH-D42). Cada paciente recebe um push "Você tem um novo
  recado." (nunca e-mail, CH-D16). O histórico mostra "Lido por {l} de {n}".
- **Desempenho:** 500 destinatários numa transação em menos de 5 s (RNF-442; `src/modules/mensagens/recados.tempo.test.ts`,
  em `pnpm test:tempo`).
- **Conferir depois do deploy** (pelo painel, nunca pelo banco de produção): mandar um recado a uma etiqueta de teste
  com um paciente de teste; ele aparece na conversa do paciente no app e, depois que ele abre, "Lido por 1 de 1".

### Volta atrás (PR 3, recados)

1. **App anterior.** A aba "Recados" e "Novo recado" somem. Os recados já enviados continuam nas conversas (as cópias
   são mensagens comuns, com o rótulo "Recado"), e as conversas nascidas de recado continuam sem liberação. Nada é
   apagado: `recados` não aceita DELETE.
2. **Worker anterior ao PR 2** já não é caso: o tipo `recado` de `notifications` entrou com o PR 2.
3. **Não** reenviar à mão um recado durante a janela: ele não pode ser apagado depois.
