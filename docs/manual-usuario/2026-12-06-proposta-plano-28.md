# Manual do usuário e Central de Ajuda — Plano 28 (site profissional, opiniões, Início em cartões e busca)

Texto pronto para quem orquestra aplicar no documento "NutriDebby — Manual do sistema" (Claude Docs) e na Central de
Ajuda (artefato HTML). O guardião não edita o documento nem publica a Central; **nada foi publicado**. Conferido contra
a `main` depois dos PRs #98 (Início em registro e busca), #99 (site e opiniões) e #103 (Fase B: recepção na busca,
"Onde atendo", cartões de Tarefas e Mensagens, telas e modelos novos na busca), em 06/12/2026. Os textos entre aspas são
os da tela, copiados do código. A linha "Fonte" de cada bloco serve para conferir e **não vai para o manual**.

**Antes de publicar:**

- Os textos da autorização de publicar a opinião, o aviso do site ("Antes de ligar: …") e os guias "Site profissional" e
  "Opiniões dos pacientes" são **provisórios**: dependem da Debby (P-S4) e do advogado (pacote E-09, P-S2) e das cinco
  perguntas ao CRN-3 (P-S1). Não copie o texto da autorização para o manual; diga só o que ela faz.
- Prints novos (os antigos do Início e do menu ficaram velhos): Início com o cartão "Opiniões novas", o campo "Buscar",
  o editor do Site profissional, a prévia, a lista de opiniões e a tela "Sua opinião" do app, nos dois temas.
- **Manual guiado:** quem já viu o tour "Boas-vindas" (versão 8, passo novo "Buscar") e o da recepção ("Início da
  recepção", versão 2) vê de novo o aviso "Primeira vez aqui?". Os guias "Site profissional" e "Opiniões dos pacientes"
  são novos (versão 1) e "Configurações" ganhou o cartão "Site profissional".
- **Os itens do site e das opiniões começam desligados:** o site nasce não publicado e as opiniões, desligadas (pedido
  e site). Nada muda para quem não ligar.

---

## Parte 1 — Início e Busca (PR 1 e Fase B)

### 1.1 Busca

> Onde entra: aba da nutricionista, capítulo "Começando" (depois do menu do painel) e aba da recepção. Artigo novo
> "Busca" na Central de Ajuda.
> Fonte: `src/app/painel/busca-cabecalho.tsx`, `src/app/painel/busca/page.tsx`, `src/modules/busca/textos.ts`,
> `src/modules/ajuda/conteudo.ts` (passo `busca`).

No alto de qualquer tela do painel há o campo **Buscar** ("Pacientes, telas, conteúdos e modelos"). Digite pelo menos 2
letras: depois de uma pequena pausa, aparece uma lista com até 5 resultados em cada grupo:

- **Pacientes:** pelo nome, pelo nome social ou pelo e-mail. Pacientes arquivados aparecem com "Inativo"; pacientes
  bloqueados ou anonimizados não aparecem. O resultado mostra só o nome (nunca e-mail, telefone ou idade).
- **Telas:** as telas do painel pelo nome ou por um jeito comum de chamar ("horário" acha "Horários de atendimento";
  "logo" acha "Perfil e marca"), com o caminho ao lado ("Configurações › Horários de atendimento").
- **Conteúdos:** vídeos, receitas e orientações pelo título ("Rascunho" quando ainda não publicado).
- **Modelos:** modelos de plano, de anamnese, de questionário, de metas, de solicitação de exames e de prescrição, e
  itens salvos de prescrição. O modelo sugerido pela IA e ainda não aprovado aparece com "Sugestão da IA — revise".

Como usar:

1. Digite o que procura. Com o teclado, **Ctrl+K** (ou **Cmd+K** no Mac) leva direto ao campo; nenhuma tecla sozinha
   funciona como atalho, para não atrapalhar quem está digitando.
2. Use as setas para cima e para baixo para escolher e **Enter** para abrir; **Esc** fecha a lista.
3. "Ver todos os resultados" abre a página **Resultados para "…"** com até 20 por grupo; "Ver todos na lista de
   pacientes" leva à lista de Pacientes.
4. No celular, o link **Buscar** abre o campo em largura total.

Mensagens: "Digite pelo menos 2 letras.", "Buscando…", "1 resultado" / "{n} resultados", "Nada encontrado para “{termo}”.",
"Não foi possível buscar. Tente de novo."

**Privacidade (para o manual, em uma frase):** a busca não grava nada no Histórico de acessos do paciente e o que você
digita não fica em registro nenhum do sistema.

### 1.2 Busca na recepção (aba Recepção)

> Onde entra: aba da recepção, depois do menu. Fonte: `src/modules/busca/textos.ts` (`placeholderDaRecepcao`),
> `src/modules/busca/telas.ts` (`TELAS_DA_RECEPCAO`), guia `recepcao-inicio` v2.

Na recepção o campo **Buscar** diz "Pacientes e telas" e acha:

- **Pacientes:** pelo nome, nome social ou e-mail; o resultado leva ao **cadastro** do paciente (nunca ao prontuário).
- **Telas:** só as do menu da recepção, o cadastro, a agenda e o manual; "Financeiro" e as telas dele só aparecem se a
  conta tiver a permissão do Financeiro.

A recepção não vê conteúdos nem modelos. O atalho é o mesmo (Ctrl+K ou Cmd+K). No passeio da recepção há o passo
**Buscar**: "Ache pacientes e telas pelo nome. Com o teclado, Ctrl+K (ou Cmd+K no Mac) leva direto ao campo."

### 1.3 O Início em cartões (atualização do capítulo do Início)

> Onde entra: aba da nutricionista, capítulo "Início". Fonte: `src/modules/inicio/cartoes.ts`,
> `src/app/painel/inicio/*.tsx`, `src/modules/inicio/textos.ts`, `src/modules/site/constantes.ts` (`MSG_OPINIOES.inicio`).

O Início continua com os mesmos cartões de antes (Próxima consulta, Hoje, Diários para ver, Agenda do dia, Pacientes no
app esta semana, Agenda, Critérios de sucesso, Pedidos do titular, Documentos aguardando assinatura e Atalhos). Cartões
novos, que só aparecem quando há o que mostrar:

- **Tarefas de hoje:** quantas tarefas para hoje e atrasadas (por exemplo "2 para hoje · 1 atrasada"), com o link
  "Ver tarefas". Só os números; o título e o paciente não aparecem no Início.
- **Mensagens:** quantas conversas têm mensagem do paciente ainda não lida ("1 conversa com mensagem não lida" / "{n}
  conversas com mensagem não lida"), com o link "Abrir Mensagens". Com conversa liberada e nada não lido, aparece
  "Nenhuma conversa com mensagem não lida".
- **Opiniões novas:** "1 opinião para ler" / "{n} opiniões para ler", com o link **Ver opiniões** (leva à tela de
  Opiniões dos pacientes). Aparece sempre que há opinião nova, com o pedido de opinião ligado ou não.

---

## Parte 2 — Site profissional e opiniões (PR 2)

### 2.1 Site profissional

> Onde entra: aba da nutricionista, novo capítulo "Site profissional" (depois de "Configurações"). Artigo novo "Site
> profissional" na Central de Ajuda. Fonte: `src/app/painel/site/*`, `src/modules/site/constantes.ts` (`MSG_SITE`,
> `MSG_SITE_PUBLICO`), guia `site` v1.

**O que é.** Uma página de apresentação sua, no mesmo endereço da sua página de agendamento (`/n/{seu endereço}`):
foto, apresentação, áreas de atuação, formação, contatos, redes, onde você atende e, se você quiser, as opiniões dos
pacientes. O agendamento continua na mesma página, na seção "Agendar consulta". Enquanto o site não estiver publicado,
o endereço mostra só a página de agendamento de sempre.

**Onde fica.** **Configurações › Site profissional** (cartão "Sua página com apresentação, foto e opiniões de
pacientes."). A tela tem duas abas: **Site profissional** e **Opiniões** (com o número de novas, "Opiniões (2)").

**Para publicar você precisa de:** o **CRN** e o **nome profissional** preenchidos em **Perfil e marca**. Sem eles:
"Para publicar, informe o CRN e o nome profissional em Perfil e marca." Se o CRN ou o nome for apagado depois, o site sai
do ar sozinho e a tela avisa: "Seu site saiu do ar porque o CRN ou o nome profissional foi apagado do Perfil."

**Passo a passo.**

1. Em **Situação do site** você vê "Não publicado" (ou "Publicado em {data}"), o endereço, o botão **Copiar endereço**,
   **Ver prévia** e **Publicar site**.
2. **Apresentação:** a *Chamada* (uma frase curta, até 80 caracteres, como "Nutricionista clínica e esportiva") e a
   *Apresentação* (até 1.500 caracteres; "Conte quem você é e como atende. Não prometa resultado nem divulgue preço,
   promoção ou sorteio.").
3. **Áreas de atuação** e **Formação:** até 8 itens cada, que você pode reordenar ("Subir" e "Descer"). Use
   "especialista" só com o título registrado no CRN; pós-graduação vai em "Formação", escrita como no certificado.
4. **Contatos e redes:** as chaves **Mostrar o e-mail**, **Mostrar o telefone** e **Mostrar o botão do WhatsApp**
   (desligadas por padrão; o e-mail e o telefone vêm de Perfil e marca) e os endereços do Instagram, Facebook, TikTok,
   YouTube, LinkedIn e "Outro site" (precisam começar com https:// e ser da rede certa).
5. **Onde atendo:** a chave **Mostrar onde atendo** mostra os locais que aceitam agendamento pelo paciente. O endereço só
   aparece nos locais em que você marcou "Mostrar o endereço"; o local online aparece como "{nome} · Online".
6. **Aparência:** o **Estilo do site** (Claro, Verde ou Areia) e a **Foto** (JPG ou PNG de até 10 MB; "Use uma foto sua.
   Não use foto de paciente nem imagem de antes e depois."). No iPhone, em Ajustes › Câmera › Formatos, escolha "Mais
   compatível".
7. **Publicação:** "Deixar o Google encontrar este site" (ligado por padrão). **Salvar** guarda sem publicar; **Ver
   prévia** mostra o que está salvo ("Prévia: só você vê esta página."); **Publicar site** salva e publica na mesma hora;
   **Tirar do ar** volta o endereço para a página de agendamento.

Mensagens: "Site salvo.", "Site salvo. As mudanças já aparecem no site." (com o site no ar), "Site publicado.", "Site
tirado do ar.", "Foto atualizada.", "Foto removida."

**O que o sistema recusa (Código de Ética).** Não é permitido prometer ou garantir resultado nem divulgar resultado de
pacientes. O sistema recusa, no site, textos como "10 kg", "5%", "antes e depois", "emagreci", "garantido" ou "cura",
com a mensagem "O Código de Ética do nutricionista não permite prometer ou garantir resultado nem divulgar resultado de
pacientes. Revise: “…”". Divulgar técnicas e métodos ("atendo com bioimpedância") pode.

**Perguntas comuns (Central de Ajuda).**

- *O site aparece no Google?* Só se "Deixar o Google encontrar este site" estiver marcado; a prévia nunca aparece.
- *Posso usar a foto de um paciente?* Não.
- *O agendamento continua funcionando?* Sim, na seção "Agendar consulta" do próprio site, quando o agendamento pela
  internet está ligado.
- *O site mostra dados de paciente?* Nunca, a não ser a opinião que o paciente autorizou, com o nome que ele escolheu.

### 2.2 Opiniões dos pacientes (tela da nutricionista)

> Onde entra: aba da nutricionista, dentro do capítulo "Site profissional" (aba **Opiniões**). Artigo novo "Opiniões
> dos pacientes" na Central de Ajuda. Fonte: `src/app/painel/site/opinioes/*`, `src/modules/site/constantes.ts`
> (`MSG_OPINIOES`), guia `opinioes` v1.

**Como funciona, em três passos.** (1) Você liga o pedido e os pacientes atendidos dão uma nota de 1 a 5 e, se quiserem,
um comentário, no app. (2) Para a opinião ir ao site, o paciente precisa **autorizar** (uma caixa à parte, no app). (3) Você lê
e escolhe **Publicar no site** ou **Não publicar**: sem a sua publicação, nada vai ao site.

**Configurações (no topo da tela).** Tudo começa **desligado**.

- **Pedir a opinião dos pacientes no app:** "Seus pacientes atendidos, maiores de idade e com o app, podem dar uma nota de
  1 a 5 e um comentário. Só vai para o site o que o paciente autorizar e você aprovar."
- **Mostrar opiniões no site:** só liga com **Li o aviso** marcado ("Marque “Li o aviso” para mostrar as opiniões no
  site."). O aviso lembra que o Código de Ética proíbe divulgar resultado de paciente (peso, medidas, exames,
  composição corporal, fotos), mesmo com autorização, e prometer resultado, e que a dúvida sobre opinião de paciente foi
  levada ao CRN. O texto final do aviso é do advogado: **provisório**.
- **Salvar configuração** → "Configuração salva."

**A lista.** Filtros **Novas** (o padrão), **Publicadas**, **Não publicadas** e **Todas**. No alto: "Média: {m} de 5 ·
{n} opiniões nos últimos 24 meses" e quantas opiniões há em cada nota. A média **conta todas as notas, publicadas ou
não** e só aparece no site com 5 opiniões ou mais. Em cada opinião: a nota ("4 de 5"), o comentário, "Aparece como:
Ana S." (ou "Paciente"), "Autorizou publicar" / "Não autorizou publicar" e o selo "Nova", "No site" ou "Não publicada".

**O que você faz com cada opinião.**

- **Publicar no site:** só com a autorização do paciente. A opinião aparece no site com a nota, o comentário, o nome
  que ele escolheu e o mês, só se o site estiver publicado e "Mostrar opiniões no site" ligada ("Opinião publicada.").
- **Não publicar:** a opinião fica só com você ("Opinião marcada como não publicada."). A nota continua na média.
- **Responder / Editar resposta / Apagar resposta:** a resposta (até 600 caracteres) aparece no site, junto da opinião
  publicada, e no app do paciente. Não fale de saúde, de resultado nem do tratamento dele, e **não cite o nome do
  paciente** (se ele pediu para aparecer sem nome, o sistema recusa).
- Você **não edita nem apaga** a opinião: quem muda ou apaga é o paciente. Se ele mudar a nota ou o comentário, a opinião
  volta para **Novas** e sai do site até você ler de novo.

**Quando a opinião não pode ir ao site.** "Fala de resultado, exame, medida, composição corporal ou diagnóstico. Não pode
ir para o site." (a opinião fica só para você), "O paciente não autorizou publicar.", "Fora do site: paciente com menos
de 18 anos" e "Fora do site: falta a data de nascimento". Só pacientes **maiores de 18 anos** podem dar opinião.

**Paciente que saiu do app.** Se o paciente foi arquivado ou não entra mais no app, ele não consegue apagar a própria
opinião: **Apagar a pedido do paciente** pergunta "Como o paciente pediu?" (WhatsApp, E-mail, Telefone, Presencialmente
ou Outro canal) e apaga ("Opinião apagada a pedido do paciente."). Quando o paciente pede a exclusão dos dados, as
opiniões dele são apagadas junto, na hora.

**Perguntas comuns (Central de Ajuda).**

- *Posso apagar uma opinião ruim?* Não. Você pode escolher "Não publicar" e responder; só o paciente (ou o pedido dele)
  apaga.
- *Por que a média conta as notas que não publiquei?* Porque a média não pode mostrar só as boas.
- *Desliguei o pedido e chegou uma opinião nova?* O cartão "Opiniões novas" do Início continua mostrando.
- *Posso responder com o nome do paciente?* Não.

### 2.3 Sua opinião (aba do paciente)

> Onde entra: aba do paciente, capítulo do app (depois de "Hoje"/"Eu"). Artigo novo "Sua opinião" na Central de Ajuda
> do paciente. Fonte: `src/app/p/(portal)/opiniao/*`, `src/modules/site/constantes.ts` (`MSG_OPINIAO_PACIENTE`).
> **Os textos da autorização são provisórios (advogado, E-09): não copiar.**

**Quando aparece.** Se a nutricionista ligou o pedido, o paciente **maior de 18 anos** que já foi atendido vê em Hoje o
convite "Você pode contar como foi seu atendimento." (nos 14 dias seguintes ao atendimento), com **Dar minha opinião** e
**Agora não**, e, em **Eu**, o link **Sua opinião sobre o atendimento**. Antes do primeiro atendimento: "Você poderá dar
sua opinião depois do seu primeiro atendimento."

**Na tela "Sua opinião sobre o atendimento".**

1. **Sua nota:** de "1 de 5 — Muito ruim" a "5 de 5 — Muito bom". "Sua nota pode entrar na média de notas mostrada no
   site de {nome}, sem seu nome, se houver 5 notas ou mais."
2. **Comentário (opcional):** até 600 caracteres. "Se quiser que vá para o site, não escreva informações de saúde nem
   resultados, como peso ou exames." Se o texto falar disso, o app avisa que ele **não poderá ir ao site**, mas pode ser
   enviado assim mesmo: fica só para a nutricionista.
3. **Autorizo publicar minha opinião no site de {nome}:** uma caixa **desmarcada** e separada, com o texto da autorização
   (versionado) sempre visível antes dela. Sem marcar, nada vai ao site.
4. **Mostrar como:** por padrão **Paciente (sem nome)**; ou as iniciais (por exemplo "Ana S."). O nome completo e o
   contato nunca aparecem.
5. **Enviar opinião** → "Obrigado. Sua opinião foi enviada para a sua nutricionista."

**Depois de enviar.** Aparece "Enviada em {data}" e "Ainda não está no site. Sua nutricionista decide se publica." (ou
"No site"). O paciente pode:

- **Salvar alterações:** se a opinião estava no site, ela sai até a nutricionista ler de novo ("Opinião alterada. Ela sai
  do site até a nutricionista ler de novo.").
- **Retirar autorização de publicar:** "Pronto. Sua opinião não aparece mais no site." A nota continua na média, sem o
  nome.
- **Apagar minha opinião:** "Apagar sua opinião? A nota e o comentário saem do site e da média." → "Opinião apagada."

Se houver termo do app novo para aceitar, enviar e alterar esperam o aceite; **retirar a autorização e apagar** podem ser
feitos na hora.
