# Manual do usuário e Central de Ajuda — Plano 26 (Relatórios e recepção)

Texto pronto para quem orquestra aplicar no documento "NutriDebby — Manual do sistema" (Claude Docs, manual interno por
público) e na Central de Ajuda (artefato HTML). O guardião não edita o documento nem publica a Central; **nada foi
publicado**. Conferido contra a `main` `4b9aa0f5` (PRs #84, #100 e #112), em 08/12/2026. Os textos entre aspas são os da
tela, copiados do código. A linha "Fonte" de cada bloco serve para conferir e **não vai para o manual**.

**Antes de publicar:**

- A Equipe está **ligada em produção desde 07/12/2026 às 15h05**. O manual deve ser publicado antes de a Debby convidar a
  primeira pessoa, ou junto.
- Capturas novas: conta da recepção **no banco de dev**, nunca produção. Telas: Equipe (com e sem convite), convite e criação
  de senha com o termo, Segurança da conta com o QR Code (sem código visível), Início da recepção, lista de pacientes, cadastro,
  agenda, "Sem permissão" e "Acesso desativado", nos dois temas.
- Os guias novos (`equipe`, `recepcao-*`) estão na versão 1; `configuracoes` subiu para a 18 e `financeiro` para a 3 (quem já
  viu o tour vê o aviso "Primeira vez aqui?" de novo nessas duas telas). O guia `seguranca` da nutricionista **não muda**.
- Os textos RASCUNHO (termo pendente, aceite da versão do termo, convite vencido, "E-mail da conta") dependem da Debby e do
  advogado (pacote E-09, P-R1 a P-R5).
- **Aviso à nutricionista (não é só texto):** a recepção cadastra o e-mail do paciente sem que você o tenha conferido.
  Os lembretes de 24 h e de 2 h de uma consulta **online** marcada pela recepção levam o link da sala a esse e-mail. Confira o
  e-mail de cada paciente novo cadastrado pela recepção antes da primeira consulta online dele. Risco aceito e correção
  prevista: `docs/operacao/recepcao.md`.

---

## Parte 1 — Aba da nutricionista: Equipe

> Onde entra: aba da nutricionista, capítulo "Configurações", depois de "Locais de atendimento". Artigo novo "Equipe" na
> Central de Ajuda. Fonte: `src/modules/plataforma/equipe-textos.ts` (`MSG_EQUIPE`), `src/modules/ajuda/conteudo.ts` (guia `equipe`).

**Equipe** (Configurações > Equipe) é onde você convida a pessoa da recepção, dá ou tira a permissão do Financeiro e desativa ou
reativa o acesso dela.

### 1.1 O que a recepção vê e não vê

A recepção cuida da agenda e do cadastro dos pacientes. Ela **não vê** anamnese, medidas, exames, planos, documentos, notas do
atendimento, a observação do cadastro nem nada da IA. Também não vê o Ranking de pacientes, o Histórico de acessos, as
conversas e os recados com pacientes, nem as Configurações do consultório. Tudo o que ela cadastra ou altera, e cada cadastro que
ela abre, fica no Histórico de acessos do paciente, com o nome dela.

| A recepção faz | A recepção não faz |
|---|---|
| Cadastrar paciente e corrigir telefone, documento e endereço | Corrigir o e-mail do paciente ou enviar o convite do app: só você |
| Marcar, remarcar e cancelar consultas; registrar "Faltou" | Marcar "Realizada" ou iniciar atendimento |
| Responder pedidos de consulta de pacientes já cadastrados | Responder pedidos de pessoa nova (ficam com você) |
| Ver Relatórios de Pacientes e Agenda | Ver Relatórios de Atendimentos, Planos e Ranking |
| Lançar e receber no Financeiro, **se você der a permissão** | Mexer nas configurações do Financeiro e ver a cobrança da consulta |

### 1.2 Convidar

1. Em Configurações > Equipe, clique em "Convidar recepcionista". Convide só quem trabalha para você no consultório: a pessoa vai
   aceitar um termo de confidencialidade.
2. Informe o "Nome" e o "E-mail". Use um e-mail que ainda não tenha conta no NutriDebby.
3. Marque "Permitir acesso ao Controle Financeiro" só se a pessoa também cuida do caixa. É opcional e dá para mudar depois.
4. Clique em "Enviar convite". Aparece "Convite enviado." e a linha mostra "Convite enviado (vale até …)".

O consultório pode ter até 3 pessoas ativas na recepção. O convite vale por 72 horas; se vencer ("Convite vencido"), use "Reenviar
convite".

### 1.3 Acompanhar, permissão, desativar e reativar

A tabela mostra Nome, E-mail, Situação, Financeiro, Último acesso e Ações. A situação é "Convite enviado", "Convite vencido",
"Ativo" ou "Acesso desativado em …"; o último acesso é o último login ("Ainda não entrou" até a primeira vez).

- **Financeiro:** marque ou desmarque e clique em "Salvar permissão". Vale a partir da próxima tela que a pessoa abrir; sem a
  permissão, as telas do Financeiro dizem "Sem permissão". As configurações do Financeiro continuam só suas.
- **Desativar:** a pessoa sai do NutriDebby na hora e não entra mais; o que foi feito com a conta continua no Histórico de
  acessos dos pacientes. "Reativar" devolve o acesso com a mesma senha e a mesma verificação em duas etapas.
- Pré-condição: o contrato do consultório (DPA) precisa estar aceito por você. Sem ele, a recepção vê "Contrato do consultório
  pendente".

> Dúvida comum: **"Esqueci minha senha"** da recepção funciona depois do primeiro acesso; antes dele, a pessoa usa o link do
> convite (ou você reenvia). Se ela perder o celular **e** os códigos de recuperação, você pede ao suporte para reiniciar a
> verificação em duas etapas.

> Dúvida comum: **nome completo e CRN-4** em Configurações > Perfil e marca valem só para o carimbo das mensagens com
> pacientes; a recepção não os usa e eles não são necessários para convidar.

## Parte 2 — Aba da nutricionista: Relatórios

> Fonte: `src/modules/ajuda/conteudo.ts` (guia `relatorios`, v2).

Relatórios mostra os números do consultório por período: pacientes, atendimentos, planos alimentares, agenda, financeiro e o
ranking de pacientes. Nenhum prontuário é aberto para montar os relatórios. Escolha os meses em "De" e "Até" (até 12 meses) e
clique em "Aplicar"; ao trocar de aba o período continua o mesmo. Com mais de um local, o filtro "Local" mostra só as consultas
daquele local. "Baixar CSV" abre os números numa planilha e "Ver versão para imprimir" imprime ou salva em PDF. O Ranking mostra
nomes: ao baixar ou imprimir, cada paciente da lista registra "Exportou — Relatórios" no Histórico de acessos.

---

## Parte 3 — Aba nova: Recepção

> Onde entra: aba nova "Recepção", com o índice das abas atualizado. Na Central de Ajuda, uma seção "Recepção" com um artigo
> por tela. Fonte: guias `recepcao-*` e `relatorios` em `src/modules/ajuda/conteudo.ts`.

### 3.1 Primeiro acesso

1. Abra o e-mail "Convite para a equipe de … no NutriDebby" e clique em "Criar minha senha" (vale 72 horas). Se vencer, peça à
   nutricionista para reenviar o convite.
2. Crie a senha e marque "Li e aceito o Termo de confidencialidade da equipe". Sem o aceite não dá para entrar.
3. O NutriDebby pede a **verificação em duas etapas**, obrigatória para a recepção: "A recepção precisa da verificação em duas
   etapas. Configure agora para continuar." Instale um aplicativo autenticador (Google Authenticator, Authy, 1Password), clique em
   "Ativar verificação em duas etapas", confirme a senha, leia o QR Code e digite o código de 6 dígitos.
4. **Guarde os códigos de recuperação** num lugar seguro: cada um funciona uma vez, se você perder o celular. Sem o celular e sem
   códigos, fale com a nutricionista para pedir ao suporte que reinicie a verificação.
5. Pronto: abre o Início da recepção. A cada entrada, depois da senha, o NutriDebby pede o código de 6 dígitos.

Depois de 5 códigos errados, espere 15 minutos. A sessão cai depois de 30 minutos sem uso (com aviso 2 minutos antes e o botão
"Continuar na sessão").

### 3.2 Início

O Início mostra o trabalho do dia: a agenda de hoje, as consultas que já passaram e continuam sem registro de presença e o que os
pacientes fizeram na agenda nos últimos 7 dias (pedidos de remarcação, consultas marcadas ou canceladas). Os números do mês, como
a taxa de faltas, ficam em Relatórios > Agenda. O menu tem Início, Pacientes, Agenda e Relatórios (e Financeiro, com a permissão).
O campo "Buscar" acha pacientes e telas pelo nome; Ctrl+K (Cmd+K no Mac) leva a ele.

### 3.3 Pacientes e cadastro

- "Novo paciente": nome, data de nascimento, sexo e e-mail são obrigatórios. O convite para o app é enviado pela nutricionista.
- A busca acha pelo nome, nome social ou e-mail; as abas separam ativos e inativos. Pacientes que pediram a exclusão dos dados não
  aparecem.
- No cadastro (abas Cadastro e Consultas) corrija nome, nascimento, sexo, telefone, documento e endereço e clique em "Salvar
  cadastro". O e-mail aparece só para leitura: "Para corrigir o e-mail, peça à nutricionista."
- Se o e-mail ou o CPF já existir, a mensagem é a mesma para qualquer paciente, sem dizer de quem é.

### 3.4 Agenda

- "Nova consulta": escolha o paciente, o local, o dia e a hora e confirme em "Marcar consulta". O paciente recebe o aviso.
- Abra uma consulta para remarcar em "Alterar data e hora" ou para cancelar (cancelar avisa o paciente). O motivo de um
  cancelamento não aparece na recepção.
- Depois do horário, use "Faltou" quando o paciente não veio. A recepção registra só a falta; o atendimento é registrado pela
  nutricionista. Com o atendimento já iniciado, "Faltou" é recusado.
- Em Solicitações, aceite ou recuse os pedidos de consulta de pacientes já cadastrados; pedidos de pessoas sem cadastro ficam com a
  nutricionista.
- "Ver versão para imprimir" imprime a agenda ou salva em PDF.
- Consultas **online**: o aviso "Consulta marcada" não sai quando a recepção marca; a sala continua fora da tela dela. Os
  lembretes de 24 h e 2 h saem para o e-mail do paciente: por isso a nutricionista confere o e-mail antes da primeira consulta
  online (ver o aviso no alto).

### 3.5 Financeiro (só com a permissão)

Sem a permissão, o Financeiro dá "Sem permissão" ("Você não tem permissão para o Financeiro. Peça à nutricionista."). Com ela: "Nova
entrada" e "Nova saída" (marque "Já foi recebido" ou "Já foi pago" se o dinheiro já entrou ou saiu), pagamentos pendentes (um por
paciente; "Ver" para receber) e o CSV em Relatórios. Não escreva informações de saúde na descrição. Lançamento não se apaga:
"Cancelar lançamento" o tira dos totais e ele continua na lista, como Cancelado. Se a permissão for tirada no meio do trabalho, a
ação seguinte avisa "Você não tem mais permissão para o Financeiro. Peça à nutricionista."

### 3.6 Relatórios da recepção

A recepção vê as abas Pacientes e Agenda e, com a permissão, Financeiro. Em Pacientes não há a linha de bloqueados (aparece uma
nota). O CSV e a impressão funcionam como na aba da nutricionista.

### 3.7 Se algo não abrir

- "Sem permissão": a página é só da nutricionista, ou falta a permissão do Financeiro. Volte ao início.
- "Acesso desativado": a nutricionista desativou a conta. Fale com ela.
- "Aceite o termo para continuar": o termo mudou de versão; leia, marque "Li e aceito o Termo de confidencialidade da equipe" e
  clique em "Aceitar e continuar".
- "Contrato do consultório pendente": a nutricionista precisa aceitar o contrato. Peça a ela para entrar no NutriDebby.

---

## Parte 4 — Central de Ajuda: o que muda

| Artigo | Guia no código | Versão | Observação |
|---|---|---|---|
| Equipe (nutricionista) | `equipe` | 1 | novo; aparece no manual desde a Equipe ligada |
| Configurações | `configuracoes` | 18 (era 17) | cartão "Equipe" no resumo e no passo dos cartões |
| Financeiro | `financeiro` | 3 (era 2) | a recepção só abre com a permissão; o resumo cita Equipe |
| Relatórios | `relatorios` | 2 | dos dois papéis; já publicado no PR 3 |
| Recepção: Início, Pacientes, Cadastro, Agenda, Financeiro, Segurança | `recepcao-inicio` (2), `recepcao-pacientes`, `recepcao-cadastro`, `recepcao-agenda`, `recepcao-financeiro`, `recepcao-seguranca` | 1 (Início 2) | só da recepção |
| Segurança da conta (nutricionista) | `seguranca` | 1 | **não muda** (RE-D20) |

`novoAte`: 30 dias a partir da publicação, nos artigos novos. Republicar no mesmo `url` do artefato (`VCtjNoh3xPxTBsE9Y16Ld6`)
depois de `Artifact read`, e o manual do usuário no Docs `XgD7ujxhUajihUXa4Qf7yc`, abas "Recepção" (nova) e "Nutricionista".
