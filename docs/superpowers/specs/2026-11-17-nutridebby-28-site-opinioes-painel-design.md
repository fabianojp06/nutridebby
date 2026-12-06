# NutriDebby — Site profissional, opiniões, painel inicial e busca (Plano 28) — Design

| Item | Valor |
|---|---|
| Versão | 0.4 (06/12/2026: fechamento do Plano 28 — SP-D53 a SP-D77 na §14.3, dois textos da §6.2 acertados ao código e os textos copiados para a tabela das histórias); 0.3 (17/11/2026: revisão do plano aplicada — revisor-rls e crítico de completude, §17.3; a v0.2 aplicou o painel de revisão da spec — revisor-rls, normas-cfn-lgpd e revisor-interface, §17.1 e §17.2) |
| Data | 2026-11-17 |
| Situação | **Revisada — decisões delegadas pelo dono (onda 4).** O dono autorizou seguir as recomendações sem parar para perguntar (briefing da onda 4): cada decisão de produto está na §14 como "SP-Dn — decisão — porquê". Painel de revisão aplicado (§17); plano em `docs/superpowers/plans/2026-11-17-nutridebby-28-site-opinioes-painel.md`. Conferida contra a `main` 07756c4 (Planos 01–17, 18 e 20 PR 1) e contra as specs em andamento dos Planos 19, 20 PR 2, 21, 22, 23, 25, 26, 27 e 29 |
| Itens do backlog | Paridade Dietbox, onda 4: **PD-120** (site profissional), **PD-121** (opiniões dos pacientes), **PD-122** (painel inicial), **PD-123** (busca geral) |
| Quando | **Plano 28**, em paralelo com os Planos 27 (`nutridebby-27`) e 29 (`nutridebby-29`) da onda 4, e depois dos planos ainda abertos das ondas 1 a 3 (19, 20 PR 2, 21, 22, 23, 25 e 26). Regras de convivência em `docs/operacao/sessoes-paralelas.md` |
| Insumos | `.sessoes/onda4-briefing.md` (seção do Plano 28); levantamento do código (§1.3); specs dos Planos 23 (`nutridebby-23`), 25 (`nutridebby-25`) e 26 (`nutridebby-26`); Res. CFN 599/2018, arts. 54 a 58, lida no site do CFN em 17/11/2026; Res. CFN 856/2026, arts. 68 e 69 (compilação não oficial, LegisWeb, 17/11/2026). Referência funcional: o site, as avaliações, o painel inicial e a busca do Dietbox. **Copiamos a função, nunca a marca, os textos, o layout ou o conteúdo** |
| Documentos de base | [`2026-09-27-nutridebby-mvp-historias.md`](2026-09-27-nutridebby-mvp-historias.md) (US-005, US-032, RN-16), plano do Plano 05 (página pública, D10 e D11), spec do app do paciente G (mural "Hoje", RN-194, C-197), [`2026-11-16-nutridebby-18-ficha-cadastro-design.md`](2026-11-16-nutridebby-18-ficha-cadastro-design.md) (nome social, D7, D11), spec do Plano 23 (AG-D4, AG-D37, §9.1), spec do Plano 25 (CH-D27, RN-459), spec do Plano 26 (RN-504, RN-505, RN-513, RN-514, RN-515) e o manual técnico, caps. [02](../../manual-tecnico/02-banco-de-dados.md) e [05](../../manual-tecnico/05-agenda-portal-conteudo.md) |
| Numeração nova | US-560 a US-574 · RN-560 a RN-599 · RNF-560 a RNF-567 · CS-560 a CS-566 · C-560 a C-570 · R-560 a R-571 · DEP-S1 a DEP-S9 · PM-S1 a PM-S11 · **SP-D1 a SP-D52** (decisões deste documento; fora dele, cite "Plano 28, SP-Dn"). O bloco **560–599** é do Plano 28 pelo briefing da onda 4 (o 23 vai até 439, o 25 usa 440–479, o 26 usa 480–519, o 27 usa 520–559 e o 29 usa 600–639) |

---

## 1. Visão

Hoje a página pública `/n/<slug>` (Plano 05) é só o formulário de agendamento: o nome do consultório, "Entrar (já sou
paciente)" e os horários da semana (`src/app/n/[slug]/page.tsx`). Não há foto, apresentação nem o que a nutricionista
faz. O paciente não tem como dizer o que achou do atendimento. O Início do painel (`src/app/painel/page.tsx`) é uma
grade fixa de cartões montada à mão, e cada plano novo que quer um cartão edita a mesma página. A única busca é a da
lista de pacientes (`listarPacientes`, `src/modules/pacientes/pacientes.ts:291`), e para achar uma tela, um conteúdo
ou um modelo a nutricionista navega pelo menu e pelo hub de Configurações.

O Plano 28 entrega:

1. **Site profissional (PD-120).** A nutricionista monta, na tela "Site profissional", uma página de apresentação no
   mesmo endereço `/n/<slug>`: foto, chamada, apresentação, áreas de atuação, formação, onde atende (os locais do
   Plano 23), contatos e redes sociais, num de três estilos. Publica e despublica quando quiser e vê a prévia antes. O
   agendamento de hoje continua na mesma página, como a seção "Agendar consulta". Sem promessa de resultado, sem
   antes e depois, sem preço nem promoção (Código de Ética do CFN, §10).
2. **Opiniões dos pacientes (PD-121).** Com a chave ligada, o paciente atendido, com acesso ao app (ativo e com conta)
   e maior de idade, dá uma nota de 1 a 5 e, se quiser, um comentário. Publicar no site exige a **autorização expressa**
   dele e a aprovação da nutricionista; texto que fala de resultado, de exame, de composição corporal ou de diagnóstico
   nunca vai ao site. O titular sempre pode retirar a autorização ou apagar, mesmo com o pedido desligado. A nutricionista
   responde e vê as estatísticas. No site, a média só aparece com 5 notas ou mais e conta **todas** as notas, não só
   as publicadas.
3. **Painel inicial (PD-122).** O Início vira um **registro de cartões**: cada cartão diz quando aparece (o recurso está
   ligado ou há algo a mostrar) e o que lê, na transação única de hoje. Entram os cartões das consultas do dia (os de
   hoje), dos aniversariantes (Plano 23), das tarefas (Plano 29), do diário (o de hoje), das mensagens não lidas
   (Plano 25), das solicitações (Plano 23) e das opiniões novas (este plano).
4. **Busca geral (PD-123).** Um campo "Buscar" no cabeçalho do painel acha pacientes, telas, conteúdos e modelos.
   Obedece à RLS (toda leitura por `withTenant`), não grava `auditRead` (como a lista de pacientes) e, para a
   recepcionista do Plano 26, só acha pacientes visíveis para ela e as telas que ela pode abrir.

O que **não** muda: o fluxo do agendamento público (código por e-mail, RN-16; pedidos do Plano 23), a chave
`tenants.agendamento_publico_ativo`, o portal do paciente fora da tela nova de opinião e do item do mural, a lista de
pacientes, o menu do painel (nenhum item novo) e o worker (nenhuma fila nem job novo).

### 1.1 Critérios de sucesso

| ID | Critério | Como medir |
|---|---|---|
| CS-560 | A Debby publica o site com foto, apresentação, áreas de atuação e onde atende em menos de 15 minutos, sem ajuda, e o site abre no celular sem rolagem horizontal | Conferência com a Debby, registrada no runbook do fechamento; E2E em 375 px |
| CS-561 | Nenhuma opinião aparece no site sem a autorização do paciente **e** a aprovação da nutricionista **da versão que está gravada** (coluna `versao`); nenhuma opinião com sinal de resultado aparece; a retirada da autorização tira a opinião do site na próxima requisição; a prova de cada autorização, retirada e decisão fica no `audit_log` (RN-576) | Testes do gatilho `opinioes_regras` e da função `app_opinioes_publicadas`; teste da corrida "Publicar × paciente alterando" (RN-579); E2E "retirar a autorização" |
| CS-562 | O contexto `publico` não lê nenhuma linha de `opinioes` e nunca recebe `patient_id`, nome de registro, e-mail ou data de nascimento; da `site_profissional`, só a linha publicada | Teste de banco (`publico_negado` em `opinioes`; RESTRICTIVE `site_so_publicado_ao_publico`); teste das chaves das duas funções de projeção |
| CS-563 | A média do site só aparece com 5 notas ou mais e é igual à média de todas as notas dos últimos 24 meses (publicadas ou não) | Teste de propriedade em `app_opinioes_resumo` |
| CS-564 | O Início abre com p95 ≤ 800 ms (RNF-01) com todos os cartões ligados, numa transação só | Pilha de carga (P08-03) |
| CS-565 | A busca do cabeçalho responde com p95 ≤ 300 ms com 3.000 pacientes, nunca grava `audit_log` e nunca devolve paciente bloqueado ou anonimizado, plano de paciente ou paciente de outro consultório | Pilha de carga; teste de integração com `audit_log` vazio; teste de isolamento da busca |
| CS-566 | A recepcionista (Plano 26) acha pelo campo de busca só os pacientes que a RLS dela mostra e só telas de `ROTAS_DA_RECEPCAO`; nenhum conteúdo nem modelo | Teste de integração com a sessão `recepcao` (só com o 26 na `main`) |

### 1.2 Premissas e restrições

| # | Premissa / restrição | Origem |
|---|---|---|
| C-560 | **Nenhuma coluna nova em `tenants`** nem em `patients`. O site mora numa tabela nova, uma linha por consultório (`site_profissional`) | Plano 23 C-401; disputas de `tenants` com 23 e 26; SP-D2 |
| C-561 | **O endereço continua `/n/<slug>`.** Nada de domínio próprio nem de subdomínio na v1 | SP-D1 |
| C-562 | **Sem fila nova no worker e sem mudar `src/worker/index.ts`** (disputado com 19, 23 e 25). Nenhum push nem e-mail novo | SP-D21 |
| C-563 | **Arquivos só por `salvarArquivo`/`apagarArquivo`** (regra 9): um tipo novo, `site_foto`, do consultório (sem dono), servido só por `signFileUrl` | Regra 9 |
| C-564 | **Migrations sem número reservado**, geradas de novo sobre a `main` antes do PR (`sessoes-paralelas.md` §5). Uma gerada + uma custom, só no PR 2 | §5 |
| C-565 | **Nome do paciente nas telas da equipe = como na lista de pacientes** (nome exibido, Plano 18 D7); no site, só a forma que o paciente escolheu ("Ana S." ou "Paciente") | Plano 18 D7; SP-D14 |
| C-566 | **Texto legal não muda** (termo do paciente 1.0, DPA). A autorização de publicar a opinião é colhida na própria tela, **à parte do termo do app** (o termo 1.0 diz que os dados não vão para publicidade: a autorização própria é o consentimento específico e destacado da LGPD, art. 11, I), com texto curto e versão (`opiniao-publicar-1.0`), e vai no pacote do advogado (E-09, P-S2) | Plano 23 C-410; SP-D16; SP-D44 |
| C-567 | **Menu do painel sem item novo** (`navegacao.ts` disputado com 20 PR 2, 25 e 26). O site e as opiniões entram pelo hub de Configurações e pelo Início; `DO_HUB` ganha só `/painel/site` | SP-D25 |
| C-568 | **Nada de preço, promoção, sorteio, resultado de paciente, imagem corporal ou "antes e depois"** no site, nem campo para isso | Res. CFN 599/2018, arts. 56 a 58; Res. CFN 856/2026, arts. 68 e 69; §10 |
| C-569 | **Busca sem `auditRead`** e sem dado de saúde no resultado: nome, situação e o tipo do recurso; nunca plano de paciente, anamnese, exame, nota ou documento | Briefing; Plano 05 D10; regra 8 |
| C-570 | **Papel `recepcao` (Plano 26):** as tabelas novas nascem negadas a ela; o site e as opiniões são só da nutricionista; a busca dela tem um ramo próprio (RN-596). Até o 26 entrar na `main`, o código só conhece `nutri` | Briefing; Plano 26 RN-505, RN-513 |

### 1.3 Dependências (conferidas no código em 17/11/2026, `main` 07756c4)

| ID | Depende de | O que esta spec usa | Situação e arquivo |
|---|---|---|---|
| DEP-S1 | **Página pública (Plano 05)** | Base do site | ✅ `carregarPaginaPublica(slug, …)` (`src/modules/agenda/agendamento-publico.ts:86`), estados `nao_encontrada`, `suspensa`, `desativada` e a página; `AgendarForm` (`src/app/n/[slug]/agendar-form.tsx`); contexto `publico` (`comoPublico`, :75). A página não declara `robots` (é indexável hoje) |
| DEP-S2 | **Marca e perfil (US-005, Plano 10A)** | Nome, CRN, cor, contatos | ✅ `tenants.nome_exibicao`, `crn`, `cor_primaria` (contraste ≥ 4,5 com branco, `marca.ts:39`), `nome_profissional`, `contato_email`, `contato_telefone_e164` (`src/db/schema/platform.ts:12-35`); `getTenantBrand` (`marca.ts:73`). O logo é do cabeçalho e dos PDFs; a foto do site é outro arquivo |
| DEP-S3 | **Arquivos (regra 9)** | Foto do site | ✅ `salvarArquivo`/`apagarArquivo` (`src/modules/plataforma/armazenamento.ts`), `TipoDeArquivo` (:16), CHECKs `stored_files_tipo_valido` e `stored_files_dono` (`platform.ts:133-141`); molde da capa: `processarCapa` (`src/modules/conteudo/capa.ts`) e `trocar`/`remover` (`src/modules/conteudo/arquivos.ts`, ponteiro na transação do arquivo, FK `ON DELETE SET NULL`, CHECK do prefixo do tenant, `conteudo.ts:25,52`); `/api/arquivos` com `signFileUrl` de 5 min |
| DEP-S4 | **Locais (Plano 23)** | "Onde atendo" | ⬜ só no branch `plano-23-agenda-2` (`nutridebby-c`, 430a84d em 17/11/2026): `app_locais_para_agendamento()` (projeção para `publico` e `paciente`: nome e cidade dos locais com agendamento, endereço só com `mostrar_endereco`; spec do 23, §9.1). Só a seção "Onde atendo" espera o merge (SP-D8) |
| DEP-S5 | **Início do painel** | Registro de cartões | ✅ `lerInicio` (`src/modules/agenda/inicio.ts:102`, transação única, "achado 3"), `PainelHome` (`src/app/painel/page.tsx`), `Cartao` (`src/components/ui/cartao.tsx`); `contarDiariosNaoVistosNaTransacao` (`src/modules/portal/diario-nutri.ts:70`) |
| DEP-S6 | **Cartões de outros planos** | Aniversariantes, solicitações, mensagens, tarefas | ⬜ 23: cartões "Solicitações ({n})" e "Aniversariantes de hoje ({n})" no Início (spec do 23, §4.1); 25: `contadorDeMensagens(ctx)` em `src/modules/mensagens/caixa.ts` e a decisão CH-D27 (sem cartão no Início: "o Início é disputado com o Plano 23"); 29: tarefas da nutricionista (spec ainda não escrita em 17/11/2026; contrato na RN-585) |
| DEP-S7 | **Lista de pacientes (Plano 18)** | Regra de busca | ✅ `listarPacientes` busca sem acento por nome, nome social e e-mail, escapa `%`, `_` e `\` (`pacientes.ts:297-302`), sem `auditRead` salvo a etiqueta; `app_unaccent` IMMUTABLE e extensão `pg_trgm` (`drizzle/0000`, `0040`); índice `contents_busca_idx` (`drizzle/0081_conteudos.sql:112`) |
| DEP-S8 | **Cabeçalho e hub** | Campo de busca, cartões do hub | ✅ `CabecalhoPainel` (`src/app/painel/cabecalho.tsx`), `itensDoMenu`, `DO_HUB`, `itemAtual` (`navegacao.ts`), `CARTOES` (`src/app/painel/configuracoes/page.tsx:12-18`); rotas de modelos `/painel/planos/modelos/[id]` e `/painel/anamnese/modelos/[modeloId]`; conteúdos `/painel/conteudos/[id]` |
| DEP-S9 | **Recepcionista (Plano 26)** | Busca da recepção | ⬜ só no branch `plano-26-relatorios-recepcionista` (3794be9): `requireEquipe`, `requireApiEquipe`, `ROTAS_DA_RECEPCAO` (`src/app/painel/rotas-da-recepcao.ts`), projeção da lista da recepção (RN-515), `recepcao_negada` por padrão (RN-505), Início próprio da recepção (RN-514). Só a US-573 espera o merge |

---

## 2. Escopo

### 2.1 Dentro

| ID | Bloco | Conteúdo | PD |
|---|---|---|---|
| SP-01 | **Editor do site** (`/painel/site`) | Chamada, apresentação, áreas de atuação, formação, contatos (do Perfil, com chave por item), redes sociais, estilo do site, foto; validação dos textos contra promessa de resultado (RN-566) | PD-120 |
| SP-02 | **Publicação** | "Publicar site", "Tirar do ar", "Ver prévia" (`/painel/site/previa`), "Deixar o Google encontrar este site"; publicar exige CRN e nome profissional | PD-120 |
| SP-03 | **Página pública** (`/n/<slug>`) | Site publicado = seções do site + "Agendar consulta" (o formulário de hoje, se a página de agendamento estiver ligada); site não publicado = a página de hoje | PD-120 |
| SP-04 | **Onde atendo** (Fase B, com o 23) | Locais pela projeção do Plano 23 | PD-120 |
| SP-05 | **Opinião no portal** (`/p/opiniao`) | Nota, comentário, autorização de publicar, "Mostrar como"; alterar, retirar a autorização, apagar; item do mural "Hoje" e link em "Eu" | PD-121 |
| SP-06 | **Opiniões no painel** (`/painel/site/opinioes`) | Lista com filtros, "Publicar no site", "Não publicar", "Responder", estatísticas; chaves "Pedir a opinião dos pacientes no app" e "Mostrar opiniões no site" | PD-121 |
| SP-07 | **Opiniões no site** | Média e total (com 5 notas ou mais), até 6 opiniões publicadas com a resposta, aviso fixo | PD-121 |
| SP-08 | **Registro de cartões do Início** | `CARTOES_DO_INICIO` com quando aparece e o que lê; cartões de hoje migrados sem mudança visual; cartões novos "Opiniões novas" (28), "Mensagens" (25), "Tarefas de hoje" (29), "Aniversariantes de hoje" e "Solicitações" (23) | PD-122 |
| SP-09 | **Busca no cabeçalho** | Campo "Buscar" (combobox), atalho Ctrl+K / Cmd+K (sem atalho de uma tecla, SP-D52), resultados agrupados (Pacientes, Telas, Conteúdos, Modelos), página `/painel/busca?q=` | PD-123 |
| SP-10 | **Busca da recepção** (Fase B, com o 26) | Só pacientes visíveis para ela e telas de `ROTAS_DA_RECEPCAO`, levando ao cadastro dela | PD-123 |
| SP-11 | **LGPD, manuais e ajuda** | Opiniões no `dados.json`, na anonimização e no bloqueio; guias novos `site`, `opinioes` e alvo `busca`; manual técnico (caps. 01, 02, 04, 05, 06 e 07, e o 03 com a busca da recepção; README); Central de Ajuda e manual do usuário a cada PR (a busca e o Início já no PR 1; artigo do paciente "Sua opinião") | — |

### 2.2 Fora

| Item | Por quê |
|---|---|
| Domínio próprio (`www.nomedanutri.com.br`) e subdomínio | DNS, certificado e Traefik por consultório no Easypanel; custo e operação. `/n/<slug>` basta (SP-D1). Backlog |
| Blog, artigos e páginas extras no site | Os conteúdos (Plano 07) são do paciente, com audiência; um blog público é outro produto (SP-D10). Backlog |
| Galeria de fotos, vídeos no site | Risco de imagem corporal e de paciente (Res. CFN 599, art. 58; 856, art. 69, §2º); só a foto da nutricionista (SP-D6) |
| Preço da consulta, pacotes, promoções | Res. CFN 599, art. 57 × 856, art. 68: vai ao CRN-3, como nos Planos 20 e 23 |
| Formulário de contato ("Fale comigo") no site | Entrada de dado pessoal sem fluxo de resposta nem retenção; os contatos e o agendamento bastam (SP-D9) |
| Contador de visitas, Google Analytics, pixel, cookies de terceiros | Rastreamento sem base nem aviso de cookies; custo zero exige não ter (SP-D11) |
| Imagem de compartilhamento (Open Graph) com a foto | A foto é servida por URL assinada de 5 min (regra 9); uma URL fixa pública é outro caminho de arquivo (SP-D12). Backlog |
| Opinião de quem não é paciente, de paciente sem conta (link) ou sem atendimento | Só quem foi atendido opina; a identidade é a conta do app (SP-D13) |
| Opinião e publicação de menor de 18 anos | LGPD, art. 14; a autorização de publicar não é dele (SP-D15) |
| Pedir opinião por e-mail, WhatsApp ou push | Mensagem de marketing sem base no termo 1.0 (INT-01: só transacional); o item do mural basta (SP-D21) |
| Opinião em Google, Doctoralia ou outro site | Integração de terceiro e transferência; fora do PD-121 |
| Nutricionista editar o texto do paciente | Depoimento alterado deixa de ser do paciente (CDC, art. 37); ela publica ou não (SP-D18) |
| Nutricionista apagar opinião | A média do site contaria só as boas; ela pode "Não publicar" (SP-D19) |
| Personalizar o Início (ocultar, reordenar cartões) | O briefing pede cartões conforme o que está ligado; preferência por usuária é coluna em `user` (Better Auth) e disputa com o 26 (`ultimo_acesso_em`). Backlog (SP-D27) |
| Cartões novos de "Exames recebidos" e "Dúvidas dos pacientes" | Já têm item com contador no menu (Planos 12 e 15); o briefing não pede (SP-D28) |
| Busca dentro do prontuário (atendimentos, planos de paciente, exames, documentos, notas) | Dado de saúde no resultado exigiria `auditRead` por linha e mostraria texto clínico numa lista; fora do PD-123 (SP-D31) |
| Busca de alimentos, consultas da agenda, lançamentos do financeiro | A tela de cada um já tem filtro próprio; backlog |
| Busca no portal do paciente | Fora do PD-123 |

---

## 3. Perfis de acesso

| Perfil | Pode | Não pode |
|---|---|---|
| **Nutricionista** (sessão `nutri`) | Montar, publicar e tirar do ar o site; trocar a foto e o estilo; ligar e desligar as opiniões; ler todas as opiniões do consultório (com o nome do paciente), publicar as autorizadas, não publicar, responder; ver as estatísticas; usar a busca (pacientes, telas, conteúdos, modelos); ver os cartões do Início | Editar o texto ou a nota do paciente; apagar opinião; publicar opinião sem autorização ou com sinal de resultado; criar opinião; pôr preço, promoção ou resultado no site |
| **Paciente com conta** (sessão `paciente`: o vínculo dá acesso ao portal, RN-08 — ativo, não anonimizado) | Dar a opinião (18 anos ou mais, já atendido, pedido ligado); **sempre**, com opinião já dada, alterar, retirar a autorização de publicar e apagar, mesmo com o pedido desligado (SP-D41); escolher como aparece; ver a resposta | Ver opinião de outro paciente no app; ver o rascunho do site; ver se a opinião foi lida |
| **Paciente sem conta** (link assinado, `semConta`) | — | Dar opinião (SP-D13) |
| **Público** (`/n/<slug>`) | Ver o site publicado; ver a média e as opiniões publicadas (com a resposta); agendar como hoje | Ler `opinioes` ou `site_profissional` não publicada; ver nome de registro, `patient_id`, opinião não publicada, nota individual não publicada |
| **Recepcionista** (sessão `recepcao`, Plano 26) | Busca: pacientes visíveis para ela (sem bloqueados e anonimizados, RN-508 do 26) e telas de `ROTAS_DA_RECEPCAO`; o Início dela continua o do 26 | Ler ou gravar `site_profissional` e `opinioes` (`recepcao_negada`); abrir `/painel/site`; conteúdos e modelos na busca |
| **Worker** | Apagar as opiniões do titular **bloqueado ou anonimizado** (rede de segurança em `anonimizarVencidos`, RN-580); exportar | Criar, alterar ou publicar opinião; apagar opinião de titular ativo; mudar o site |
| **Admin** | — | Consultar as tabelas novas (regra 1) |

---

## 4. Arquitetura

### 4.1 Rotas e navegação

| Tela | Rota | Título (h1) | Quem | Nova? |
|---|---|---|---|---|
| Site profissional | `/painel/site` (`?ok=salvo\|publicado\|retirado\|foto`) | "Site profissional" | nutri | Nova |
| Prévia | `/painel/site/previa` (faixa "Prévia: só você vê esta página." no topo; `robots: noindex`; link "Voltar ao editor") | o do site | nutri | Nova |
| Opiniões | `/painel/site/opinioes?filtro=novas\|publicadas\|nao-publicadas\|todas` | "Opiniões dos pacientes" | nutri | Nova |
| Foto do site | `POST`/`DELETE /api/painel/site/foto` (molde de `/api/painel/marca/logo`) | — | nutri | Nova |
| Busca | `/painel/busca?q=<texto>` (formulário GET do cabeçalho; funciona sem JS; `<title>` fixo "Buscar", sem o termo, que pode ser nome de paciente) | "Resultados para “{q}”" | nutri; recepção (Fase B) | Nova |
| Busca (API) | `GET /api/painel/busca?q=<texto>` (sugestões do combobox; `Cache-Control: no-store`) | — | nutri; recepção (Fase B) | Nova |
| Início | `/painel` (cartões pelo registro) | "Seu dia, {primeiro nome}" (como hoje) | nutri | Muda |
| Hub | `/painel/configuracoes` (cartão "Site profissional" no **fim** de `CARTOES`) | como hoje | nutri | Muda (só acrescentar) |
| Página pública | `/n/<slug>` (site publicado ou a página de hoje; âncora `#agendar`) | site: "{nome profissional}"; senão como hoje | público | Muda |
| Portal: opinião | `/p/opiniao` (`?ok=enviada\|alterada\|apagada\|retirada`; marca a seção "Eu": `/p/opiniao` entra no `tambem` de "Eu" em `src/app/p/navegacao.ts`, RN-191) | "Sua opinião sobre o atendimento" | paciente com conta | Nova |
| Portal: Eu | `/p/perfil` (link "Sua opinião sobre o atendimento" **sempre que o paciente tem opinião** — seja qual for o pedido ou a elegibilidade — ou quando é elegível com o pedido ligado; SP-D41) | como hoje | paciente | Muda |
| Portal: Hoje | `/p/inicio` (item do mural "Você pode contar como foi seu atendimento.", RN-578) | como hoje | paciente | Muda |

- **Abas do site** (links com `aria-current="page"`, como as do Financeiro): "Site profissional · Opiniões ({n})", em
  `/painel/site` e `/painel/site/opinioes`; `{n}` = opiniões novas; sem novas, só "Opiniões". A prévia não tem abas.
- **Menu do painel:** sem item novo (C-567). `DO_HUB` ganha `'/painel/site'` (só acrescentar), para o item
  "Configurações" ficar marcado nas três telas do site.
- **Campo de busca:** no `CabecalhoPainel`, entre o menu e os botões da direita, só com o DPA em dia (`completo`), como
  o menu; largura mínima de 12rem e máxima de 20rem, e com o menu em `flex-wrap` o campo quebra para a linha de baixo
  inteiro (nunca abaixo de 12rem). Em telas < 768 px, vira um **link** "Buscar" para `/painel/busca` (ícone com nome
  acessível), que com JS abre o campo em largura total; Esc fecha o campo aberto e devolve o foco ao botão. O
  `data-guia="busca"` fica no `<form>` do cabeçalho (≥ 768 px) e no link "Buscar" (< 768 px): o passo do guia acha um
  dos dois.

### 4.2 Módulos

Todas as funções do painel com `withTenant(ctx, …)` e `ctx` com `actorUserId` e `ip`; conferem `ctx.role === 'nutri'`
antes de abrir a transação (RN-560), salvo a busca, que tem um ramo por papel (RN-596).

| Arquivo | Papel |
|---|---|
| `src/modules/site/site.ts` (novo) | `carregarSite(ctx)` (editor), `salvarSite(ctx, input)`, `publicarSite`, `tirarDoAr`, `siteParaPrevia(ctx)`; `siteSchema` (zod) e `MSG_SITE` |
| `src/modules/site/textos.ts` (novo, puro) | `sinaisDeResultado(texto)` (lista fechada, RN-566: textos da nutricionista — site e resposta), `sinaisNaOpiniao(texto)` (a lista anterior mais exame, composição corporal e diagnóstico, RN-566: opinião do paciente), `termosDeSaudeNaResposta(texto)` (aviso, sem recusar, RN-581); `nomeNaOpiniao(nomeExibido, como)` ("Ana S." ou "Paciente") |
| `src/modules/site/publico.ts` (novo) | `carregarSitePublico(slug, deps)`: tenant pelo slug (como `abrir`), linha publicada de `site_profissional` no contexto `publico`, `app_opinioes_resumo()`, `app_opinioes_publicadas(6)` e, com o 23, `app_locais_para_agendamento()`; devolve um objeto de chaves fechadas (teste das chaves) |
| `src/modules/site/foto.ts` (novo) | `trocarFotoDoSite`, `removerFotoDoSite` (molde de `conteudo/arquivos.ts`: `salvarArquivo` com o ponteiro no `registrar`, `apagarArquivo` com o `naMesmaTransacao`); `processarFotoDoSite` = `processarCapa` com lado de 800 px |
| `src/modules/site/opinioes.ts` (novo) | Paciente: `minhaOpiniao`, `situacaoDoPortal` (config pela `app_opinioes_config()`, elegibilidade e se tem opinião), `enviarOpiniao`, `alterarOpiniao`, `retirarAutorizacao`, `apagarOpiniao`. Nutricionista: `listarOpinioes(ctx, filtro)`, `contarOpinioesNovas(tx)`, `publicarOpiniao(ctx, id, versao)`, `naoPublicarOpiniao(ctx, id, versao)`, `responderOpiniao(ctx, id, versao, texto)`, `estatisticasDasOpinioes(ctx)`, `salvarConfigDasOpinioes`, `opinioesParaPrevia(tx)` (os mesmos filtros das funções da §9.3, na sessão `nutri`) |
| `src/modules/site/constantes.ts` (novo, puro) | `ESTILOS_DO_SITE`, `REDES` (rede → hosts aceitos), limites, `AUTORIZACAO_OPINIAO_VERSAO = 'opiniao-publicar-1.0'`, textos |
| `src/modules/inicio/cartoes.ts` (novo) | `CartaoDoInicio`, `CARTOES_DO_INICIO` (lista ordenada) e `lerCartoesDoInicio(tx, contexto)` (RN-583 a RN-587) |
| `src/modules/agenda/inicio.ts` | `lerInicio` passa a chamar `lerCartoesDoInicio` dentro da mesma transação; os campos de hoje continuam (compatibilidade com o 26, que monta o Início da recepção à parte). Não lê `site_profissional`: o cartão "Opiniões novas" aparece com o pedido ligado ou não (RN-584), então nenhuma chave das opiniões entra em `RecursosLigados` (SP-D77) |
| `src/app/painel/inicio/` (novo) | Um componente por cartão e `MAPA_DE_CARTOES` (id → componente); `page.tsx` renderiza na ordem do registro; a exceção `bg-white` de `cores.test.ts` (`EXCECOES`) muda de chave para o arquivo do cartão que a usa |
| `src/modules/busca/busca.ts` (novo) | `buscar(ctx, q, { limite })` com o ramo por papel; `FONTES_DA_BUSCA` (pacientes, telas, conteúdos, modelos; ponto de extensão para os modelos dos Planos 22 e 27) |
| `src/modules/busca/telas.ts` (novo, puro) | `TELAS_DO_PAINEL`: rótulo, `href`, sinônimos, papéis e a condição (`exames`, `duvidas`, `financeiro`, …) |
| `src/app/painel/busca-cabecalho.tsx` (novo, cliente) | Combobox (ARIA 1.2), atalhos, `fetch` com `AbortController` e espera de 250 ms |
| `src/modules/portal/mural-regras.ts`, `mural.ts`, `mural-lista.tsx` | Tipo novo `opiniao` na união `ItemDoMural`, fonte nova `opiniao` em `FontesDoMural` (`{ convidar: boolean }`), caso novo na lista com "Dar minha opinião" e "Agora não" (RN-578); só acrescentar |
| `src/modules/pacientes/exportacao-job.ts`, `lgpd.ts` | Seção `opinioes` no `dados.json`; a exclusão atendida e a anonimização apagam as opiniões; rede de segurança em `anonimizarVencidos` (RN-580) |

### 4.3 Registro de cartões do Início

```ts
type ContextoDoInicio = { ctx: TenantContext; tenant: TenantDoInicio; agora: Date; ligados: RecursosLigados };
type CartaoDoInicio<T> = {
  id: string;                       // estável; vira o id do <section> (os de hoje: proxima, hoje, diarios, agenda-dia, …)
  guia?: string;                    // data-guia literal, escrito no .tsx do cartão (o teste do guia procura o texto literal)
  papeis: readonly ('nutri')[];      // o 26 acrescenta 'recepcao' quando decidir (RN-587)
  aparece: (c: ContextoDoInicio) => boolean;          // só a chave do recurso (lida no contexto), sem contagem
  ler: (tx: Tx, c: ContextoDoInicio) => Promise<T | null>; // null = não mostra (contagens decidem aqui)
};
```

- A lista `CARTOES_DO_INICIO` é a ordem da tela. Cada plano acrescenta **uma linha** na posição dele (só acrescentar,
  §6 de `sessoes-paralelas.md`) e um componente em `MAPA_DE_CARTOES`.
- `lerCartoesDoInicio` roda os `ler` **em sequência** na transação do `lerInicio` (uma conexão por abertura, "achado
  3"); `aparece` falso não lê nada. Todo `ler` recebe o `tx`: função de outro módulo que abre `withTenant` próprio (como
  `contadorDeMensagens(ctx)` do 25 e `tarefasDoInicio(ctx)` do 29) precisa de uma variante `(tx)` (RN-585).
- O `id` continua o de hoje em cada cartão migrado (`proxima`, `hoje`, `diarios`, `agenda-dia`, `app-semana`,
  `agenda-resumo`, `criterios`, `pedidos-titular`, `documentos-aguardando`, `atalhos`) e o `data-guia` continua literal
  no `.tsx` (`proxima-consulta`, `documentos-aguardando`, `atalhos`, `atalhos-topo`): o tour e `conteudo.test.ts` não mudam.
- Os avisos de topo (armazenamento, WhatsApp, cota) continuam fora do registro: são faixas, não cartões.

Ordem (v1) — **a de hoje preservada**, com os cartões novos inseridos: Próxima consulta · Hoje · Solicitações (23) ·
Aniversariantes de hoje (23) · Tarefas de hoje (29) · Mensagens (25) · Diários para ver · Opiniões novas (28) · Agenda do
dia · Pacientes no app esta semana · Agenda · Critérios de sucesso · Pedidos do titular · Documentos aguardando assinatura ·
Atalhos.

### 4.4 Fluxo da opinião

```
Paciente ativo, com conta, atendido, ≥ 18 anos, pedido ligado
  └─ mural "Hoje" (14 dias depois da última consulta realizada; "Agora não") ou "Eu" → /p/opiniao
       └─ nota (1–5) + comentário opcional + [ ] Autorizo publicar (texto visível antes) + Mostrar como
            └─ INSERT opinioes (situacao 'nova', versao 1)  ── gatilho confere elegibilidade e colunas; evento no audit_log
Nutricionista: Início "Opiniões novas (n)" → /painel/site/opinioes
  ├─ Publicar no site  (só com autorização, sem sinal e na versão lida: FOR UPDATE + versao) → 'publicada'
  ├─ Não publicar → 'nao_publicada'
  └─ Responder (pública só se a opinião estiver publicada)
Paciente altera o texto/nota → volta a 'nova', versao + 1 (nova leitura)
Paciente retira a autorização → 'nao_publicada' na hora; reautoriza → 'nova'; apaga → some (nota sai da média)
Pedido de exclusão atendido (bloqueio) → opiniões apagadas na hora; anonimização e rede de segurança idem
Site: app_opinioes_resumo() (todas as notas, 24 meses, ≥ 5, só titular com acesso ao app) + app_opinioes_publicadas(6)
```

### 4.5 Catálogo da busca

| Grupo | Fonte | Campo pesquisado | Mostra | Leva a | Limite (sugestões / página) |
|---|---|---|---|---|---|
| Pacientes | `patients` + `patient_cadastro` (nome social), `status in ('ativo','arquivado')`, `anonimizado_em is null` | nome, nome social, e-mail (como `listarPacientes`) | nome exibido; "Inativo" para arquivado | `/painel/pacientes/{id}` (recepção: `/painel/cadastro/{id}`) | 5 / 20 + "Ver todos na lista de pacientes" |
| Telas | `TELAS_DO_PAINEL` (código, sem banco) | rótulo e sinônimos | rótulo e o caminho ("Configurações › Perfil e marca") | o `href` | 5 / 20 |
| Conteúdos | `contents` (todos os tipos e situações) | título | título, tipo ("Vídeo", "Receita", "Orientação") e "Rascunho" quando for | `/painel/conteudos/{id}` | 5 / 20 |
| Modelos | `meal_plans` com `patient_id is null`; `anamnesis_templates` não arquivados e, com o Plano 27 na `main`, só `finalidade = 'anamnese'`; + fontes dos Planos 19, 22 e 27 quando entrarem (questionário do 27 em fonte própria, link `/painel/questionarios/{id}`) | título / nome | título e o tipo ("Modelo de plano", "Modelo de anamnese"); modelo sugerido pela IA ainda não aprovado com " · Sugestão da IA — revise" (SP-D69) | `/painel/planos/modelos/{id}`, `/painel/anamnese/modelos/{id}` | 5 / 20 |

---

## 5. Histórias de usuário

### E28a — Site profissional

#### US-560 — Montar o site profissional · **M** (PD-120)

**Como** nutricionista, **quero** montar uma página com a minha apresentação, **para** que quem me procura saiba o que
faço e marque uma consulta.

```gherkin
Cenário: Primeiro acesso
  Dado que nunca abri "Site profissional"
  Quando abro Configurações › "Site profissional"
  Então vejo o editor com a chamada, a apresentação e as listas vazias
  E vejo "Seu site ainda não está publicado. O endereço /n/{slug} mostra só a página de agendamento." (com a página de agendamento ligada)
  Ou vejo "Seu site ainda não está publicado. O endereço /n/{slug} mostra que o agendamento pela internet está desligado." (com ela desligada)
  E a linha de site_profissional é criada na primeira gravação, não na abertura

Cenário: Preencher e salvar
  Quando informo "Chamada" "Nutricionista clínica e esportiva"
  E escrevo a apresentação
  E acrescento as áreas de atuação "Nutrição esportiva" e "Saúde da mulher"
  E acrescento a formação "Graduação em Nutrição — Universidade X (2015)"
  E toco em "Salvar"
  Então vejo "Site salvo." (role="status")

Cenário: Texto com promessa de resultado
  Quando escrevo na apresentação "Emagreça 10 kg em 2 meses, resultado garantido"
  E toco em "Salvar"
  Então vejo junto do campo "O Código de Ética do nutricionista não permite prometer ou garantir resultado nem divulgar resultado de pacientes. Revise: “10 kg”, “garantido”."
  E nada é gravado

Cenário: Áreas de atuação
  Quando abro a ajuda do campo "Áreas de atuação"
  Então vejo "Escreva as áreas em que você atende. Para se apresentar como “especialista”, é preciso ter o título de especialista registrado no CRN. Pós-graduação vai em “Formação”."
  E posso ter no máximo 8 áreas, cada uma com 2 a 60 caracteres
  Quando toco em "Subir: Saúde da mulher"
  Então o leitor de tela anuncia "Movido para a posição 1 de 2." e o foco fica no mesmo botão
  Quando toco em "Remover: Saúde da mulher"
  Então o foco vai para o item seguinte (ou para "Acrescentar área", se era o último)

Cenário: Contatos do Perfil
  Dado que o Perfil tem e-mail e telefone de contato
  Então vejo "Mostrar o e-mail", "Mostrar o telefone" e "Mostrar o botão do WhatsApp", desmarcados
  E a ajuda "O e-mail e o telefone vêm de Perfil e marca." com o link
  Dado que o Perfil não tem telefone
  Então "Mostrar o telefone" e "Mostrar o botão do WhatsApp" ficam desabilitados com "Informe o telefone em Perfil e marca."

Cenário: Redes sociais
  Quando informo em "Instagram" "https://www.instagram.com/nutri.exemplo"
  Então é aceito
  Quando informo em "Instagram" "https://exemplo.com/perfil"
  Então vejo "Informe um endereço do Instagram (https://www.instagram.com/…)."
```

#### US-561 — Escolher o estilo e a foto · **S** (PD-120)

```gherkin
Cenário: Estilo do site
  Quando escolho o estilo "Verde" e toco em "Salvar"
  Então a prévia usa o estilo "Verde" com a cor do consultório nos botões e links

Cenário: Foto
  Quando envio uma foto JPG de 4 MB
  Então vejo "Enviando…" e depois ela aparece no editor, convertida para JPEG de até 800 px, sem dados de localização
  E vejo "Foto atualizada."
  Quando envio um arquivo PDF ou uma foto HEIC
  Então vejo "Envie uma foto em JPG ou PNG. No iPhone, em Ajustes › Câmera › Formatos, escolha “Mais compatível”."
  Quando a rede falha no envio
  Então vejo "Não foi possível enviar a foto. Tente de novo."
  Quando toco em "Remover foto" e confirmo
  Então o site mostra as iniciais no lugar da foto

Cenário: Ajuda da foto
  Então vejo "Use uma foto sua. Não use foto de paciente nem imagem de antes e depois."
```

#### US-562 — Publicar, tirar do ar e ver a prévia · **S** (PD-120)

```gherkin
Cenário: Prévia
  Dado que vejo "A prévia mostra o que está salvo." junto de "Ver prévia"
  Quando toco em "Ver prévia"
  Então /painel/site/previa abre em nova aba com a faixa "Prévia: só você vê esta página."
  E a página não é indexada
  E no lugar do formulário de agendamento vejo "Aqui aparece o formulário de agendamento. Na prévia ele não funciona."

Cenário: Publicar sem CRN
  Dado que o Perfil não tem CRN
  Quando toco em "Publicar site"
  Então vejo "Para publicar, informe o CRN e o nome profissional em Perfil e marca." com o link
  E o site não é publicado (o que digitei fica nos campos)

Cenário: Publicar salva junto
  Dado o CRN e o nome profissional preenchidos e alterações não salvas no editor
  Quando toco em "Publicar site"
  Então o que digitei é salvo e o site é publicado na mesma ação
  E vejo "Site publicado." e o endereço completo com "Copiar endereço"
  E /n/{slug} mostra o site
  Quando a cópia falha
  Então vejo "Não foi possível copiar. Selecione o endereço acima."

Cenário: Salvar com o site no ar
  Dado o site publicado
  Quando salvo
  Então vejo "Site salvo. As mudanças já aparecem no site."

Cenário: Tirar do ar
  Quando toco em "Tirar do ar" e confirmo "Tirar o site do ar? O endereço volta a mostrar só a página de agendamento."
  Então vejo "Site tirado do ar."
  E /n/{slug} volta a ser a página de hoje (a de agendamento, ou "indisponível" se ela estiver desligada)

Cenário: Buscadores
  Dado o site publicado com "Deixar o Google encontrar este site" marcado (padrão)
  Então a página não tem noindex
  Quando desmarco e salvo
  Então a página tem <meta name="robots" content="noindex">
```

#### US-563 — Visitante vê o site e agenda · **M** (PD-120)

```gherkin
Cenário: Site publicado
  Dado o site publicado
  Quando abro /n/{slug} no celular
  Então vejo a foto, "{nome profissional}", "Nutricionista · {CRN}", a chamada, a apresentação, "Áreas de atuação", "Formação", os contatos marcados e as redes
  E vejo o botão "Escolher um horário", que leva a #agendar (a seção recebe o foco)
  E "Próxima semana" e "Semana anterior" do formulário voltam para #agendar, não para o topo
  E não há rolagem horizontal em 320 px, nem com um endereço de rede ou e-mail longo

Cenário: Agendamento desligado
  Dado o site publicado e a página de agendamento desligada
  Então a seção "Agendar consulta" e o botão "Escolher um horário" não aparecem
  E no topo fica só "Entrar (já sou paciente)"

Cenário: Onde atendo (com o Plano 23)
  Dado dois locais com agendamento pelo paciente, um com "Mostrar o endereço" marcado
  Então a seção "Onde atendo" mostra os dois com nome e cidade e o endereço só do marcado
  E nunca o link da sala

Cenário: Site não publicado
  Dado o site não publicado
  Quando abro /n/{slug}
  Então vejo a página de agendamento de hoje, sem mudança

Cenário: Consultório suspenso
  Dado o consultório suspenso
  Então vejo "{MSG_AGENDA.contaIndisponivel}" como hoje, mesmo com o site publicado
```

### E28b — Opiniões dos pacientes

#### US-564 — Ligar as opiniões · **S** (PD-121)

```gherkin
Cenário: Ligar o pedido no app
  Quando abro "Opiniões" pela primeira vez
  Então vejo, no topo da tela, "Pedir a opinião dos pacientes no app" e "Mostrar opiniões no site", desligados, e o botão "Salvar configuração"
  E a explicação "Seus pacientes atendidos, maiores de idade e com o app, podem dar uma nota de 1 a 5 e um comentário. Só vai para o site o que o paciente autorizar e você aprovar."
  E a lista vazia diz "O pedido de opinião está desligado. Ligue acima para seus pacientes poderem opinar."
  Quando ligo "Pedir a opinião dos pacientes no app" e toco em "Salvar configuração"
  Então vejo "Configuração salva." (role="status")
  E, sem opinião ainda, a lista diz "Nenhuma opinião por aqui."

Cenário: Mostrar no site
  Dado "Mostrar opiniões no site" desligado
  Então vejo sempre (também sem JavaScript) o aviso "Antes de ligar: o Código de Ética proíbe divulgar resultado de paciente (peso, medidas, exames, composição corporal, fotos), mesmo com autorização, e prometer ou garantir resultado. Ele não fala de forma expressa de opinião ou depoimento de paciente; essa dúvida foi levada ao CRN-3. O NutriDebby bloqueia o texto com sinal de resultado, mas a decisão de publicar cada opinião e a responsabilidade pelo que vai ao site são suas."
  E a caixa "Li o aviso" precisa estar marcada para salvar com "Mostrar opiniões no site" ligada
```

#### US-565 — Dar a opinião e autorizar a publicação · **M** (PD-121)

**Como** paciente, **quero** dizer o que achei do atendimento, **para** ajudar a nutricionista e outras pessoas.

```gherkin
Cenário: Convite no mural
  Dado as opiniões ligadas, eu com 30 anos, com conta, uma consulta realizada há 3 dias e sem opinião
  Quando abro "Hoje"
  Então vejo o item "Você pode contar como foi seu atendimento." de "Aviso do app" com os botões "Dar minha opinião" e "Agora não"
  E o item some 14 dias depois da consulta, quando eu enviar a opinião, ou por 30 dias neste aparelho se eu tocar em "Agora não"

Cenário: Enviar só a nota
  Dado que vejo, logo abaixo da nota, "Sua nota pode entrar na média de notas mostrada no site de {nome profissional}, sem seu nome, se houver 5 notas ou mais." (com o site mostrando opiniões)
  Quando escolho "4 de 5 — Bom" e toco em "Enviar opinião"
  Então vejo "Obrigado. Sua opinião foi enviada para a sua nutricionista."

Cenário: Autorizar a publicação
  Dado o site publicado mostrando opiniões
  Então vejo o texto da autorização (§6.2) antes da caixa, ligado a ela por aria-describedby
  Quando escrevo o comentário e marco "Autorizo publicar minha opinião no site de {nome profissional}"
  Então aparece "Mostrar como" com "{Ana S.}" (marcado) e "Paciente (sem nome)"
  Quando toco em "Enviar opinião"
  Então a opinião é gravada com a data e a versão da autorização

Cenário: Site sem opiniões
  Dado o site não publicado, ou com "Mostrar opiniões no site" desligada
  Então não vejo a caixa de autorização, "Mostrar como" nem a frase da média; a opinião vai só para a nutricionista

Cenário: Erros
  Quando toco em "Enviar opinião" sem nota
  Então vejo "Escolha uma nota de 1 a 5." junto da nota, e o comentário e a caixa continuam como deixei
  Quando o comentário passa de 600 caracteres
  Então o contador mostra "{n} de 600" e "Use no máximo 600 caracteres." e nada é cortado em silêncio
  Quando a rede falha
  Então vejo "Não foi possível enviar sua opinião. Tente de novo." com o que escrevi preservado
  Quando a nutricionista desliga o pedido enquanto escrevo
  Então vejo "As opiniões não estão abertas neste consultório." e nada é gravado

Cenário: Comentário com resultado
  Quando escrevo "Perdi 8 kg em 3 meses" (ou "minha glicemia normalizou") e marco a autorização
  Então vejo, antes de enviar, "Para ir ao site, a opinião não pode falar de resultados, exames, medidas, composição corporal ou diagnósticos (regra do Código de Ética do nutricionista). Você pode enviar assim mesmo: ela fica só para a sua nutricionista." (role="status")
  E posso enviar; a opinião nunca vai ao site enquanto o texto tiver o sinal

Cenário: Sem atendimento, menor ou sem data de nascimento
  Dado que não tenho consulta realizada nem atendimento registrado
  Então não vejo o convite nem o link em "Eu"
  E /p/opiniao mostra "Você poderá dar sua opinião depois do seu primeiro atendimento."
  Dado que tenho 16 anos, ou não tenho data de nascimento no cadastro
  Então não vejo o convite nem o link, e /p/opiniao mostra "A opinião é só para pacientes maiores de 18 anos com a data de nascimento no cadastro."
```

#### US-566 — Alterar, retirar a autorização ou apagar · **S** (PD-121)

```gherkin
Cenário: Alterar
  Dado minha opinião publicada
  Quando mudo o comentário e toco em "Salvar alterações"
  Então vejo "Opinião alterada. Ela sai do site até a nutricionista ler de novo."
  E a opinião sai do site na hora
  Dado minha opinião fora do site
  Quando a altero
  Então vejo só "Opinião alterada."

Cenário: Retirar a autorização
  Quando toco em "Retirar autorização de publicar" e confirmo "Retirar a autorização? Sua opinião sai do site, mas a nota continua na média, sem seu nome."
  Então vejo "Pronto. Sua opinião não aparece mais no site."
  E a nota continua contando na média do site, sem nome

Cenário: Opiniões desligadas depois de opinar
  Dado minha opinião enviada e a nutricionista desligou "Pedir a opinião dos pacientes no app"
  Então o link "Sua opinião sobre o atendimento" continua em "Eu"
  E em /p/opiniao posso alterar, retirar a autorização e apagar

Cenário: Apagar
  Quando toco em "Apagar minha opinião" e confirmo "Apagar sua opinião? A nota e o comentário saem do site e da média."
  Então vejo "Opinião apagada."
  E posso dar outra opinião depois

Cenário: Resposta da nutricionista
  Dado que a nutricionista respondeu
  Então vejo "Resposta de {nome profissional}" com o texto e a data
```

#### US-567 — Ler, publicar e responder · **M** (PD-121)

```gherkin
Cenário: Lista
  Dado 3 opiniões novas
  Quando abro "Opiniões dos pacientes"
  Então vejo o filtro "Novas" marcado e, em cada uma: "{n} de 5", o nome do paciente, "Aparece como: {Ana S.}", a data, o comentário, "Autorizou publicar" ou "Não autorizou publicar" e o link "Abrir ficha"
  E nenhum registro de leitura é gravado no Histórico de acessos

Cenário: Publicar
  Dado uma opinião autorizada e sem sinal de resultado, com o selo "Nova"
  Quando toco em "Publicar no site"
  Então vejo "Opinião publicada." (role="status", abaixo do título) e o selo "No site"
  E, com o site não publicado ou "Mostrar opiniões no site" desligada, também "Ela só aparece no site com o site publicado e “Mostrar opiniões no site” ligada."
  E o foco vai para a próxima opinião da lista (ou para o título, se a lista esvaziou)

Cenário: O paciente mudou a opinião enquanto eu lia
  Dado que abri a lista e o paciente alterou o comentário depois
  Quando toco em "Publicar no site", "Não publicar" ou "Salvar resposta"
  Então vejo "Esta opinião mudou. Atualizar a lista" (com link) e nada é gravado

Cenário: Publicar bloqueado
  Dado uma opinião sem autorização
  Então "Publicar no site" não aparece e vejo "O paciente não autorizou publicar."
  Dado uma opinião autorizada com sinal de resultado
  Então vejo "Fala de resultado, exame, medida, composição corporal ou diagnóstico. Não pode ir para o site."
  E "Publicar no site" não aparece

Cenário: Não publicar
  Quando toco em "Não publicar"
  Então vejo "Opinião marcada como não publicada." e ela sai de "Novas"
  E, se "Novas" esvaziou, vejo "Nenhuma opinião nova."

Cenário: Responder
  Quando toco em "Responder", escrevo e toco em "Salvar resposta"
  Então vejo "Resposta salva."
  E a ajuda do campo diz "A resposta aparece no site junto da opinião publicada e no app do paciente. Não fale de saúde, de resultado nem do tratamento dele."
  E a resposta com sinal de resultado é recusada com a mensagem da RN-566
  E a resposta com termo de saúde (sem resultado) é aceita com o aviso "Sua resposta cita um termo de saúde: confira se não expõe o paciente."
  Quando toco em "Apagar resposta" e confirmo "Apagar a resposta? Ela sai do site e do app do paciente."
  Então vejo "Resposta apagada."

Cenário: Não posso apagar nem editar
  Então não há "Editar" nem "Apagar" nas opiniões
```

#### US-568 — Ver as estatísticas · **S** (PD-121)

```gherkin
Cenário: Estatísticas
  Dado 12 opiniões nos últimos 24 meses
  Quando abro "Opiniões dos pacientes"
  Então vejo "Média: 4,6 de 5 · 12 opiniões nos últimos 24 meses"
  E a distribuição em texto e em barras: "5 de 5: 8 opiniões", "4 de 5: 3 opiniões", "3 de 5: 1 opinião", "2 de 5: 0 opiniões", "1 de 5: 0 opiniões"
  E "No site: a média aparece com 5 opiniões ou mais e conta todas as notas, publicadas ou não."
  Dado nenhuma opinião
  Então vejo "Média: — · nenhuma opinião nos últimos 24 meses"
```

#### US-569 — Opiniões no site · **S** (PD-121)

```gherkin
Cenário: Com 5 notas ou mais
  Dado "Mostrar opiniões no site" ligado, 7 notas e 2 opiniões publicadas
  Quando abro /n/{slug}
  Então vejo a seção "Opiniões de pacientes" com "4,6 de 5 · 7 opiniões" e as 2 opiniões, cada uma com "{n} de 5", "{Ana S.}", "{mês/ano}", o comentário e a resposta
  E o aviso "Opiniões de pacientes, publicadas com a autorização de cada um. A média considera todas as notas dos últimos 24 meses, publicadas ou não. Não são promessa de resultado: cada pessoa responde de um jeito ao acompanhamento."

Cenário: Com menos de 5 notas
  Dado 3 notas e 1 opinião publicada
  Então vejo a opinião publicada, sem a média

Cenário: Paciente sem acesso ao app
  Dado que o paciente da opinião publicada foi arquivado, ou perdeu a conta
  Então a opinião sai do site e a nota sai da média (SP-D40)

Cenário: Pedido de exclusão
  Dado que o paciente da opinião publicada pediu a exclusão e ela foi atendida
  Então a opinião é apagada na mesma transação e sai do site e da média
```

#### US-574 — Opiniões do titular na exportação, no bloqueio e na anonimização · **S**

```gherkin
Cenário: Exportação
  Quando o titular pede os dados
  Então o dados.json tem a seção "opinioes" com nota, comentário, autorização (data e versão), "mostrar como", situação, resposta e datas

Cenário: Pedido de exclusão
  Quando a nutricionista atende o pedido de exclusão (o titular vai a "bloqueado")
  Então as opiniões dele são apagadas na mesma transação, depois do bloqueio, junto com o que "sai logo"

Cenário: Anonimização e rede de segurança
  Quando o worker anonimiza o titular
  Então as opiniões dele que ainda existirem são apagadas na mesma transação
  E a varredura de anonimizarVencidos apaga a opinião de titular bloqueado ou anonimizado que tenha sobrado (imagem antiga no deploy, INSERT concorrente)
```

### E28c — Painel inicial

#### US-570 — Início com cartões conforme o que está ligado · **M** (PD-122)

```gherkin
Cenário: Cartões de hoje sem mudança
  Dado o Plano 28 no ar e nenhum recurso novo ligado
  Quando abro o Início
  Então vejo os mesmos cartões, na mesma ordem e com os mesmos textos de antes

Cenário: Diário
  Dado que nenhum paciente tem conta no app e não há registro novo
  Então o cartão "Diários para ver" não aparece

Cenário: Opiniões novas
  Dado 2 opiniões novas (com o pedido ligado ou não: a alteração de um paciente volta a "nova" mesmo com o pedido desligado)
  Então vejo o cartão "Opiniões novas" com "2 opiniões para ler" e o link "Ver opiniões"
  E sem opinião nova o cartão não aparece

Cenário: Mensagens (com o Plano 25)
  Dado a conversa liberada para algum paciente e 3 conversas com mensagem não lida
  Então vejo o cartão "Mensagens" com "3 conversas com mensagem não lida" e o link "Abrir Mensagens"
  E o cartão não mostra nome nem texto de mensagem

Cenário: Tarefas (com o Plano 29)
  Dado 2 tarefas para hoje e 1 atrasada
  Então vejo o cartão "Tarefas de hoje" com "2 para hoje · 1 atrasada" e o link "Ver tarefas"
  Dado 1 para hoje e 3 atrasadas
  Então vejo "1 para hoje · 3 atrasadas"
  Dado 0 para hoje e 1 atrasada
  Então vejo "Nenhuma para hoje · 1 atrasada"

Cenário: Aniversariantes e solicitações (com o Plano 23)
  Então os cartões "Aniversariantes de hoje ({n})" e "Solicitações ({n})" do Plano 23 aparecem pelo registro, só quando há

Cenário: Uma transação
  Então o Início abre uma transação só, com todos os cartões ligados
```

### E28d — Busca geral

#### US-571 — Buscar pelo cabeçalho · **M** (PD-123)

```gherkin
Cenário: Sugestões
  Quando digito "ana" no campo "Buscar"
  Então vejo "Buscando…" e, depois de 250 ms sem digitar, os grupos "Pacientes", "Telas", "Conteúdos" e "Modelos" com até 5 itens cada
  E o leitor de tela anuncia "{n} resultados" (role="status"), também "Nada encontrado para “{q}”." e o erro
  E nenhum registro é gravado no Histórico de acessos

Cenário: Falha
  Quando a rede falha
  Então vejo "Não foi possível buscar. Tente de novo."
  Quando a sessão expirou (401)
  Então vou para o login

Cenário: Teclado
  Quando aperto Ctrl+K (ou Cmd+K no Mac)
  Então o foco vai para "Buscar" (não há atalho de uma tecla só: WCAG 2.1.4)
  Quando uso as setas e Enter
  Então abro o item escolhido
  Quando aperto Esc
  Então a lista fecha e o texto fica

Cenário: Menos de 2 letras
  Quando digito "a"
  Então nada é pesquisado

Cenário: Telas
  Quando digito "horário"
  Então vejo "Horários de atendimento" com "Configurações › Horários de atendimento"
  Quando digito "logo"
  Então vejo "Perfil e marca" (sinônimo)

Cenário: Paciente inativo, bloqueado ou de plano
  Dado "Ana Souza" arquivada, "Ana Lima" bloqueada e um plano alimentar da paciente "Ana" chamado "Plano da Ana"
  Quando busco "ana"
  Então vejo "Ana Souza" com "Inativo"
  E não vejo "Ana Lima" nem "Plano da Ana"

Cenário: Sem resultado
  Quando busco "xyz"
  Então vejo "Nada encontrado para “xyz”."
```

#### US-572 — Ver todos os resultados · **S** (PD-123)

```gherkin
Cenário: Enter sem escolher
  Quando digito "receita" e aperto Enter sem escolher item
  Então abro /painel/busca?q=receita com até 20 itens por grupo
  E, no grupo "Pacientes", o link "Ver todos na lista de pacientes" leva a /painel/pacientes?aba=todos&busca=receita

Cenário: Sem JavaScript
  Dado o JavaScript desligado
  Quando envio o formulário "Buscar"
  Então abro /painel/busca?q=… com os resultados
```

#### US-573 — Busca da recepção · **S** (PD-123, Fase B, com o Plano 26 na `main`)

```gherkin
Cenário: Recepção
  Dado uma sessão recepcao
  Quando busco "ana"
  Então vejo só os grupos "Pacientes" e "Telas"
  E os pacientes que a lista dela mostra (sem bloqueados e anonimizados), levando a /painel/cadastro/{id}
  E só telas de ROTAS_DA_RECEPCAO (sem "Site profissional", "Conteúdos", "Configurações")
```

---

## 6. Regras de negócio

### 6.1 Regras

| ID | Regra |
|---|---|
| RN-560 | **Acesso.** Só a sessão `nutri` lê e grava o site e lê, publica e responde opiniões; as funções conferem `ctx.role === 'nutri'` antes de abrir a transação e as páginas usam `requireNutri` (o 26 não muda: a recepção cai em `/painel/sem-permissao?motivo=nutri`). O admin nunca consulta |
| RN-561 | **Uma linha por consultório.** `site_profissional` tem `tenant_id` como chave; a linha nasce na primeira gravação — o primeiro "Salvar" (`insert … on conflict (tenant_id) do update`) ou o primeiro envio de foto (`insert … on conflict (tenant_id) do nothing` seguido de `select … for update` no `antesDaReserva` de `salvarArquivo`, para dois envios ao mesmo tempo não deixarem um `stored_files` órfão contado na cota; molde `conteudo/arquivos.ts:43-48`; SP-D65) —, nunca na abertura da tela. Sem linha, o editor mostra os valores padrão e a página pública é a de hoje |
| RN-562 | **Campos.** "Chamada" até 80 caracteres; "Apresentação" até 1.500 (parágrafos separados por linha em branco, texto puro, sem HTML nem Markdown, renderizado com `white-space: pre-line`); vazio = seção some do site. **Quebra de linha longa:** apresentação, comentário, resposta, e-mail de contato e endereços das redes com `break-words` (`overflow-wrap: anywhere`) no site, no painel e no portal (uma URL longa não cria rolagem a 320 px) |
| RN-563 | **Áreas de atuação e formação.** Até 8 itens cada; área de 2 a 60 caracteres, formação de 2 a 120; sem repetição (sem diferença de maiúsculas e acentos); a ordem é a da tela ("Subir", "Descer"). A lista é estado do cliente dentro do formulário do editor (os botões são `type="button"`, nunca `submit`; o envio leva a lista em campos ocultos `areas[]`/`formacao[]`); sem JS, a lista aparece como um campo de texto por linha (um item por linha). Nomes acessíveis com o item ("Subir: Nutrição esportiva"); `aria-live` "Movido para a posição {n} de {total}."; depois de "Remover", o foco vai para o item seguinte, ou para "Acrescentar …" se era o último; o erro por item ("Este item já está na lista.") fica junto do item (`aria-describedby`). A ajuda das áreas fala do título de especialista (§6.2; Res. CFN 689/2021, art. 6º, §3º; 856, art. 24, §2º); nenhuma validação da palavra "especialista" (o título não é conferível pelo sistema; a responsabilidade é dela, SP-D7) |
| RN-564 | **Redes sociais.** Instagram, Facebook, TikTok, YouTube, LinkedIn e "Outro site"; cada endereço `^https://\S+$`, até 200 caracteres, `URL.canParse`, e o host na lista da rede (`instagram.com`, `www.instagram.com`; `facebook.com`, `www.facebook.com`; `tiktok.com`, `www.tiktok.com`; `youtube.com`, `www.youtube.com`, `youtu.be`; `linkedin.com`, `www.linkedin.com`); "Outro site" aceita qualquer host, menos o do próprio NutriDebby. Os links abrem em nova aba com `rel="noopener noreferrer"` |
| RN-565 | **Contatos.** O site não guarda contato: usa `tenants.contato_email` e `contato_telefone_e164` (Perfil) com as chaves "Mostrar o e-mail", "Mostrar o telefone" e "Mostrar o botão do WhatsApp" (padrão desligadas). O botão do WhatsApp é um link `https://wa.me/{número}` sem texto pronto. Sem o dado no Perfil, a chave fica desabilitada e o site não mostra |
| RN-566 | **Sinais de resultado e promessa** — duas listas fechadas em `textos.ts` (puras, sem acento e sem diferença de maiúsculas; SP-D42). **`sinaisDeResultado`** (textos da nutricionista: site e resposta; recusa na gravação): número seguido de `kg`, `quilo(s)`, `g`, `cm`, `%`, `ponto(s)`, `mg/dl` ou `tamanho(s)` ("10 kg", "8 quilos", "5%"); "antes e depois"; "perdi", "perdeu", "emagreci", "emagreceu", "engordei", "ganhei massa"; "garantia", "garantido(a)", "garanto"; "cura", "curou", "curar"; "resultado(s) em"; "IMC", "glicemia", "colesterol" seguidos de número. **`sinaisNaOpiniao`** (opinião do paciente; só tira do site, nunca impede o envio, RN-575): a lista anterior **mais** termos de exame e de composição corporal sem número ("glicemia", "glicada", "colesterol", "triglicerídeos", "hemograma", "ferritina", "vitamina", "exame(s)", "percentual de gordura", "massa magra", "gordura corporal", "bioimpedância", "medidas", "cintura", "manequim", "perdi peso") e diagnósticos e condições ("diabetes", "pré-diabetes", "hipertensão", "gestação", "gestante", "SOP", "lipedema", "compulsão", "ansiedade") — a 856, art. 69, §2º, cita exames, composição corporal e gráficos sem exigir número, e opinião com diagnóstico expõe dado de saúde (599, art. 20; 856, art. 23). A lista de termos de saúde não vale para o site da nutricionista (ela pode divulgar técnicas e métodos: 599, art. 54; 856, art. 24, §1º — "Atendo com bioimpedância" passa). Os trechos achados são mostrados entre aspas. Teste com a tabela de casos das duas listas (positivos e falsos positivos aceitos, como "curso", "ganhei confiança", "Atendo com bioimpedância" no site) |
| RN-567 | **Estilo do site** (SP-D43; não é "tema", que no projeto é claro/escuro/sistema da usuária). `claro` (fundo branco), `verde` (fundo verde-claro) e `areia` (fundo bege), rótulos "Claro", "Verde" e "Areia" no grupo "Estilo do site". Tokens por atributo próprio (`data-estilo-site="claro\|verde\|areia"`) no `globals.css`, cada um com a variante escura. A página pública é embrulhada com `data-tema="sistema"` (segue o aparelho); a prévia segue o tema do painel da usuária (fica dentro do layout do painel). A cor do consultório (≥ 4,5:1 com branco, `marca.ts:39`) vai nos botões; nos links, o contraste é conferido contra o fundo de cada estilo nos dois modos e, se reprovar, usa `corNoEscuro` ou o token de link do estilo. Teste de contraste: marca × fundo de cada estilo, claro e escuro (texto ≥ 4,5:1, componentes ≥ 3:1). A pasta `src/app/n` e o componente do site entram em `PASTAS` de `cores.test.ts` |
| RN-568 | **Foto.** JPG ou PNG até 10 MB (HEIC fora: `processarCapa` aceita `jpg`, `png` e `webp`, `capa.ts:8`; a mensagem orienta o iPhone), tipo pelo conteúdo; envio por `fetch` num formulário próprio, **fora** do `<form>` do editor, com "Enviando…" e erro de rede; convertida para JPEG de até 800 × 800 px, sem EXIF (molde `processarCapa`); tipo `site_foto` em `stored_files` (do consultório, sem dono); `foto_path` gravado no `registrar` de `salvarArquivo` e limpo no `naMesmaTransacao` de `apagarArquivo`; a anterior apagada depois da troca (molde de `trocar` em `conteudo/arquivos.ts`); servida só por `signFileUrl` (5 min) no render; `alt` = "Foto de {nome profissional}". Sem foto, círculo com as iniciais (`iniciais`) |
| RN-569 | **Publicar.** "Publicar site" **salva e publica na mesma ação** (o envio leva os campos do editor; SP-D45). Exige `tenants.crn` e `tenants.nome_profissional` preenchidos (identificação do profissional em toda divulgação: Res. CFN 599/2018, art. 21 — profissão, nome e número do CRN; 856/2026, art. 24, caput, "em meios físicos ou virtuais", ao qual o art. 68, parágrafo único, remete; compilação não oficial) e a linha gravada; grava `publicado_em = now()`. "Tirar do ar" grava nulo. Apagar o CRN no Perfil com o site publicado não tira do ar, mas a página pública não mostra o site sem CRN (cai na de hoje) e o editor avisa "Seu site saiu do ar porque o CRN ou o nome profissional foi apagado do Perfil." |
| RN-570 | **Página pública.** Ordem dos estados: tenant inexistente → 404; suspenso → "conta indisponível" (hoje); site publicado com CRN e nome profissional → site, com a seção "Agendar consulta" (`id="agendar"`, `tabIndex={-1}`; o `AgendarForm` de hoje, com o que o Plano 23 mudar, migrado para tokens — `text-erro`, `Aviso`, botão de `components/ui`, `border-campo` —, com `semanaHref` terminando em `#agendar` e os `h2` internos como `h3` dentro do site) só com `agendamento_publico_ativo`; senão → a página de hoje (`desativada` ou agendamento). Na prévia, no lugar do formulário, o texto "Aqui aparece o formulário de agendamento. Na prévia ele não funciona." (nada de pedido nem e-mail com código vindo da prévia). Alvos ≥ 44 px (`min-h-11`) em botões, contatos e redes do site. A página continua `force-dynamic` (a retirada da autorização e o "Tirar do ar" valem na próxima requisição); nenhum cache compartilhado |
| RN-571 | **Metadados.** Site publicado: `<title>` "{nome profissional} · Nutricionista", `description` = chamada (ou os primeiros 155 caracteres da apresentação), `robots` `noindex` quando "Deixar o Google encontrar este site" está desmarcado; prévia sempre `noindex`. A página de hoje não muda de metadados. Sem Open Graph com imagem (SP-D12) |
| RN-572 | **Onde atendo** (Fase B): só pela projeção `app_locais_para_agendamento()` do Plano 23, que devolve **todos** os locais ativos (com `tipo`, `principal` e `agendamento_online`; spec do 23, §9.1, AG-D62); o módulo filtra `agendamento_online` (os locais com agendamento pelo paciente) e mostra, na ordem da projeção: local presencial com nome, cidade e o endereço só com `mostrar_endereco`; local online como "{nome} · Online", sem cidade nem endereço (SP-D74); chave "Mostrar onde atendo" (padrão ligada). Nunca o link da sala nem local arquivado. Antes do 23 na `main`, a seção e a chave não existem |
| RN-573 | **Sem dinheiro e sem resultado no site.** Nenhum campo de preço, desconto, pacote, sorteio, foto de paciente, gráfico ou "antes e depois"; o rodapé do site traz "{nome profissional} · Nutricionista · {CRN}" e "Página criada com o NutriDebby." |
| RN-574 | **Quem pode opinar** (opinião nova; conferido no módulo e no gatilho `opinioes_regras`): sessão `paciente` **com conta** (`actorUserId`; nunca `semConta`) — o vínculo dá acesso ao portal (RN-08, `vinculos.ts:10`: `ativo` e não anonimizado; arquivado não entra no portal, SP-D40); `data_nascimento` preenchida e 18 anos ou mais no dia (fuso do consultório); ao menos uma consulta `realizada` **ou** um atendimento (`consultations`) dele; `site_profissional.opinioes_ativas` (lida por `app_opinioes_config()`, §9.3). Uma opinião por paciente e consultório (`unique (tenant_id, patient_id)`). **Alterar, retirar a autorização e apagar** não dependem do pedido ligado nem da elegibilidade: valem sempre para quem tem opinião e entra no portal (SP-D41; LGPD, art. 8º, § 5º) |
| RN-575 | **Opinião.** Nota obrigatória de 1 a 5 (rótulos "Muito ruim", "Ruim", "Regular", "Bom", "Muito bom"); comentário opcional de até 600 caracteres, texto puro, com contador "{n} de 600" e mensagem acima do limite (nada é cortado em silêncio). Com sinal na opinião (`sinaisNaOpiniao`, RN-566), o aviso aparece antes do envio e a opinião nunca pode ser publicada enquanto o texto tiver o sinal (o módulo confere de novo em `publicarOpiniao`, sobre a linha travada, RN-579). Em erro, a ação devolve no estado os valores digitados (nota, comentário, caixa, "Mostrar como"): o formulário não volta ao padrão. O envio trava o paciente (`FOR NO KEY UPDATE`, molde das ações do portal) antes do INSERT, para não correr com o bloqueio do pedido de exclusão |
| RN-576 | **Autorização de publicar.** Só aparece com o site publicado **e** `opinioes_no_site` ligada (`app_opinioes_config()`, §9.3). Caixa desmarcada por padrão, separada da nota, com o texto da §6.2 **sempre visível antes da caixa** (`aria-describedby`); "Mostrar como" aparece com a caixa marcada (`aria-expanded`/`aria-controls` na caixa). Marcar grava `autorizou_publicar_em = clock_timestamp()` (pelo gatilho) e `autorizacao_versao` = a versão do texto **que a tela mostrou**: o formulário envia a versão exibida e o módulo a compara, na transação, com `AUTORIZACAO_OPINIAO_VERSAO`; diferente (deploy entre a abertura e o envio) → "O texto da autorização mudou. Leia de novo antes de enviar." e nada é gravado; o gatilho só aceita `autorizacao_versao` no formato `opiniao-publicar-{n}.{n}` (SP-D67, molde da 14A T6). Desmarcar ("Retirar autorização de publicar") grava os dois nulos e tira do site na hora. Sem a autorização, a opinião só serve à nutricionista e à média (RN-582). Sem IP nem user-agent (minimização). **Prova (SP-D46, SP-D63):** o gatilho `opinioes_eventos` (AFTER INSERT OR UPDATE) grava no `audit_log`, com o ator, `clock_timestamp()` e **`patient_id = NEW.patient_id`** (sem ele, a política `patient_isolation` do `audit_log` recusa o evento da sessão de paciente e derruba a escrita, e o evento da nutricionista some do Histórico do paciente, que filtra por `audit_log.patient_id`), um evento só de inclusão (acao `criar`) para cada autorização (entidade `opiniao_autorizou`, com `entidade_id = '{id}\|{versão}'`), retirada (`opiniao_retirou`), publicação (`opiniao_publicou`, com `'{id}\|v{versao}'`) e decisão de não publicar (`opiniao_nao_publicou`). O evento de não publicar sai só da decisão da nutricionista (`NEW.moderada_por IS NOT NULL` e a situação mudou para `nao_publicada`): a retirada, que também leva a `nao_publicada` (com `moderada_por` nulo), grava só `opiniao_retirou`. O apagamento já é o `excluir` do gatilho de auditoria de sempre; a linha da opinião guarda só o estado atual. O `audit_log` não copia conteúdo (`0007`), mas guarda quem, quando e qual versão |
| RN-577 | **Mostrar como.** `iniciais` (padrão): primeiro nome do nome exibido (nome social, se houver; Plano 18 D7) + inicial do último sobrenome que não seja partícula ("de", "da", "do", "das", "dos", "e") + ponto ("Ana S."); nome de uma palavra só = a palavra ("Ana"); emoji e símbolos fora; o módulo corta o primeiro nome para o resultado caber em 40 caracteres (um primeiro nome longo nunca dá 23514 no envio); `anonimo`: "Paciente". O texto é calculado pelo módulo e gravado em `nome_no_site` no envio e em cada alteração (`alterarOpiniao`; o que o paciente viu é o que vai ao site); mudar o nome no cadastro não muda a opinião já enviada até a próxima alteração. **Mudar `nome_no_site` sobe a `versao`** como nota, comentário e "mostrar como" (volta a `nova`, sem moderação): o "Aparece como" de uma opinião publicada nunca muda sem nova leitura da nutricionista (SP-D47, SP-D66). O gatilho força `nome_no_site := 'Paciente'` com `mostrar_como = 'anonimo'` e o CHECK limita a 40 caracteres; a nutricionista vê "Aparece como: …" antes de publicar |
| RN-578 | **Convite.** Item do mural "Hoje" (tipo novo `opiniao`, autor "Aviso do app", RN-194 do app G; texto impessoal, C-197: "Você pode contar como foi seu atendimento.") com "Dar minha opinião" e "Agora não" (dispensa por 30 dias no aparelho, molde `cartoes-dispensados` do convite da IA Nutri), só para o paciente elegível (RN-574) e sem opinião, nos 14 dias seguintes à última consulta `realizada` (ou atendimento). O item tem `quando = agora` (aparece em "Hoje" todos os dias da janela de 14 dias, que é regra própria do item, fora da `JANELA_MURAL_DIAS` de 7 dias) e some com a opinião enviada. Link em "Eu": com opinião, sempre; sem opinião, só elegível com o pedido ligado. Nenhum push, e-mail ou WhatsApp |
| RN-579 | **Situações** (`nova`, `publicada`, `nao_publicada`; gatilho `opinioes_regras`): nasce `nova` com `versao = 1`; a sessão `nutri` passa para `publicada` (só com `autorizou_publicar_em` não nulo — CHECK — e sem sinal na opinião — módulo) ou `nao_publicada`, gravando `moderada_por = app_current_user()` e `moderada_em = clock_timestamp()`; a alteração de nota, comentário, "mostrar como" ou `nome_no_site` pelo paciente faz `versao := versao + 1`, volta a `nova` e limpa a moderação; a retirada da autorização (sem mudar o texto) passa a `nao_publicada` com `moderada_em` e sem `moderada_por` (§9.2; quem decidiu antes fica no evento do `audit_log`, RN-576); a **reautorização** volta a `nova` e anula `moderada_em` e `moderada_por` (o CHECK exige moderação nula com `nova`): a nutricionista vê de novo em "Novas", também a opinião que ela tinha decidido não publicar antes da retirada — a autorização nova é um consentimento novo e pede nova decisão (SP-D68). **Corrida (SP-D47):** `publicarOpiniao`, `naoPublicarOpiniao` e `responderOpiniao` recebem a `versao` que a tela mostrou, fazem `SELECT … FOR UPDATE` da linha, conferem `versao` e, no publicar, rodam `sinaisNaOpiniao` sobre o texto travado; versão diferente → "Esta opinião mudou. Atualizar a lista" e nada é gravado (nunca `updated_at` vindo do JS: `Date` em ms × `timestamptz` em µs) |
| RN-580 | **Apagar e titular.** O próprio paciente apaga (DELETE da sessão `paciente` pela RLS, só a própria). Gatilho `opinioes_sem_apagar` (SP-D48, molde 0120 e 0125): passa a sessão `paciente`; a sessão `nutri` **só com o titular `bloqueado`** (a exclusão atendida); o `worker` só com o titular `bloqueado` ou anonimizado (o papel `worker` também roda no processo web); o contexto vazio (migrations, testes); o resto → 42501. **Exclusão atendida:** `atenderPedidoExclusao` apaga as opiniões do titular **depois** do UPDATE para `bloqueado`, junto com o que "sai logo" (push, lembretes, uso de conteúdo, acessos; `lgpd.ts:186-212`) — a opinião não é prontuário e não tem a guarda da Res. CFN 594/2017 (LGPD, arts. 16 e 18, VI). **Anonimização:** apaga o que restar, depois de `anonimizado_em`. **Rede de segurança:** `anonimizarVencidos` apaga a opinião de titular `bloqueado` ou anonimizado que tenha sobrado (imagem antiga no deploy, INSERT concorrente), no molde de `apagarCadastrosDosAnonimizados` (`lgpd.ts:647`), sem fila nova (C-562). As funções de projeção só contam o titular com acesso ao portal (§9.3). Exportação: seção `opinioes` do `dados.json` |
| RN-581 | **Resposta.** Só a sessão `nutri`, até 600 caracteres, texto puro, recusada com sinal de resultado (`sinaisDeResultado`, RN-566); termo de saúde (`termosDeSaudeNaResposta`) só avisa, sem recusar ("Sua resposta cita um termo de saúde: confira se não expõe o paciente."); grava `respondida_por = app_current_user()` e `respondida_em = clock_timestamp()` pelo gatilho; "Apagar resposta" (com confirmação) grava os três nulos. Aparece no app do paciente sempre e no site só com a opinião publicada. A alteração da opinião pelo paciente mantém a resposta (ela volta ao site se a nutricionista publicar de novo) |
| RN-582 | **Estatísticas.** Painel: média (uma casa, vírgula), total e a contagem por nota das opiniões **existentes** de titulares com acesso ao portal (`status = 'ativo'`, `anonimizado_em is null`, `user_id is not null`), nos últimos 24 meses (`created_at`), e o total geral. Site (`app_opinioes_resumo()`): a mesma conta, só com o site publicado, `opinioes_no_site` ligado e só com **5 ou mais** notas; publicadas ou não, autorizadas ou não (a nota individual nunca sai; o agregado de 5 ou mais não identifica ninguém). Cada paciente conta uma vez (uma opinião por paciente). O site diz que a média considera todas as notas (§6.2) |
| RN-583 | **Registro de cartões.** `CARTOES_DO_INICIO` (§4.3) é a única fonte da ordem e da presença dos cartões do Início da nutricionista. Teste: todo `id` do registro tem componente em `MAPA_DE_CARTOES` e vice-versa; ids únicos |
| RN-584 | **Quando aparecem os cartões de hoje.** "Próxima consulta", "Hoje", "Agenda do dia", "Pacientes no app esta semana", "Agenda", "Critérios de sucesso" e "Atalhos": sempre (como hoje). "Diários para ver": o `ler` conta e devolve `null` sem paciente ativo com conta (`user_id` não nulo) e sem registro não visto. "Pedidos do titular": com pedido aberto (hoje). "Documentos aguardando assinatura": com a liberação e algo a assinar (hoje). "Opiniões novas": com ao menos uma `nova`, **com o pedido ligado ou não** (a alteração de um paciente volta a `nova` mesmo depois de a nutricionista desligar): `aparece` sempre verdadeiro e `ler` conta, sem ler `site_profissional` (SP-D77). `aparece` só olha chave de recurso; toda contagem é do `ler` |
| RN-585 | **Cartões de outros planos** (contratos; cada plano escreve o `ler` dele, **sempre sobre o `tx` do `lerInicio`**): 23 — "Solicitações ({n})" (chave ligada ou pedido pendente; `contarSolicitacoes`) e "Aniversariantes de hoje ({n})" (há aniversariante; nomes de até 5, sem auditRead, como a agenda); 25 — "Mensagens" (com conversa liberada para algum paciente ou não lida; só o número, sem nome nem texto; o `contadorDeMensagens(ctx)` do 25 abre `withTenant` próprio, então o 25 exporta `contadorDeMensagensNaTransacao(tx)` e a versão `(ctx)` passa a chamá-la); 29 — "Tarefas de hoje" (com tarefa aberta para hoje ou atrasada; contrato RN-609 da spec do 29: `tarefasDoInicio` → `{ atrasadas, hoje, itens }`, também com a variante `tarefasDoInicioNaTransacao(tx)`; o cartão mostra só os números). Quem entra depois na `main` acrescenta a linha e o componente; o 28 deixa os quatro ids reservados na lista de ordem (comentário), sem código morto |
| RN-586 | **Leitura do Início.** Todos os `ler` na transação única de `lerInicio`, em sequência; os cartões novos (deste plano e dos outros) não chamam `auditRead` (contagens e nomes, como a agenda e a lista). **"Próxima consulta" continua com `auditarDiarioUmaVezNoDia`** (`src/modules/agenda/inicio.ts:60,73-80`; decisão do dono de 04/10/2026; regra 8): a contagem do diário de um paciente nomeado é leitura de dado de saúde e grava `auditRead({ entidade: 'diario' })` no máximo uma vez por paciente por dia. Mover o cartão para o registro não muda isso (SP-D62). Cartão cujo `ler` lança erro derruba a página (falha visível, como hoje), nunca é escondido em silêncio |
| RN-587 | **Recepção no Início.** O Início da recepção é o componente próprio do Plano 26 (RN-514 de lá) e não usa o registro na v1; o campo `papeis` (padrão `['nutri']`) existe para o 26 adotar o registro depois sem mudar os cartões da nutricionista |
| RN-588 | **Termo da busca.** `trim`, espaços repetidos viram um; de 2 a 60 caracteres (menos = nada pesquisado; mais = cortado em 60); `%`, `_` e `\` literais (o escape de `listarPacientes`); sem acento e sem diferença de maiúsculas pela **mesma expressão de `listarPacientes`** (`unaccent(coluna) ilike unaccent(termo)`, `pacientes.ts:299-301`), para os dois darem o mesmo resultado; o índice da SP-D33, se a carga pedir, é sobre essa expressão |
| RN-589 | **Pacientes na busca.** A regra de `listarPacientes` (nome, nome social, e-mail; aba "todos" = `ativo` e `arquivado`), sem bloqueados (que ficam em "Ver bloqueados" na lista) e sem anonimizados. Mostra o nome exibido (social, se houver) e "Inativo" para arquivado; **não** mostra e-mail, telefone nem idade (a sugestão aparece por cima da tela). Ordem: começa com o termo antes de contém, depois nome exibido, depois `id` |
| RN-590 | **Telas na busca.** `TELAS_DO_PAINEL` lista as telas de destino do menu, do hub e as abas principais, com sinônimos (p. ex. "Perfil e marca": "logo", "cor", "CRN", "fuso"; "Horários de atendimento": "bloqueio", "férias"); cada uma com `papeis` e uma condição (`exames` e `duvidas` como `itensDoMenu`; Financeiro e Relatórios só com o 20 e o 26). Teste: todo `href` existe como `page.tsx` em `src/app/painel` (ou fora dele, como `/conta/seguranca`) |
| RN-591 | **Conteúdos e modelos na busca.** Conteúdos: `contents.titulo` (rascunho e publicado; tipo e "Rascunho" no resultado). Modelos: `meal_plans.titulo` com `patient_id is null` (o filtro está no SQL e num teste com plano de paciente de mesmo nome) e `anamnesis_templates.nome` sem `arquivado_em` e, com a coluna `finalidade` do Plano 27 na `main`, só `finalidade = 'anamnese'` (sem o filtro, o questionário apareceria como "Modelo de anamnese" com um link que dá 404; teste negativo com um questionário de mesmo nome). Modelo sugerido pela IA ainda não aprovado (`ia_geracao_id` não nulo e `aprovado_em` nulo, Plano 14B, US-123) **aparece**, com " · Sugestão da IA — revise" no detalhe, como na lista de modelos, que o mostra com a mesma marca e abre o editor dele (`buscarModelo` não filtra `usavel`; SP-D69). Ponto de extensão `FONTES_DE_MODELOS` para os modelos de refeição e as listas de substituição (Plano 19), de solicitação de exames e de prescrição (Plano 22) e de questionário (fonte própria, link `/painel/questionarios/{id}`) e metas (Plano 27), cada um acrescentado pelo plano que entrar depois ou pela T10d |
| RN-592 | **Busca sem rastro.** Nenhuma fonte chama `auditRead` (C-569); o termo nunca vai a log da aplicação, Sentry, `audit_log` nem à URL de erro (regra 3: pode ser nome de paciente). Ele fica, sim, no `?q=` da URL (histórico do navegador e log de acesso do proxy), como o `?busca=` da lista de pacientes: aceito, porque a busca é por GET e funciona sem JS; o `<title>` da página não leva o termo; a API responde `Cache-Control: no-store` e só JSON de chaves fechadas (`{ pacientes, telas, conteudos, modelos }`, cada item `{ id?, rotulo, detalhe, href }`, teste das chaves) |
| RN-593 | **Custo.** Uma transação por pesquisa, as fontes em sequência, cada uma com `limit`; o cliente espera 250 ms sem digitar e cancela a pesquisa anterior (`AbortController`); sem índice novo na v1 (a medição da CS-565 decide; SP-D33) |
| RN-594 | **Acessibilidade da busca.** Padrão combobox da ARIA 1.2 (`role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`; `listbox` com grupos `role="group"` e `aria-labelledby`); rótulo "Buscar"; `role="status"` sempre montado anunciando "Buscando…", a contagem, "Nada encontrado para “{q}”." e o erro; alvo ≥ 44 px; atalho só **Ctrl+K / Cmd+K** (sem atalho de uma tecla só, WCAG 2.1.4; o `/` da v0.1 saiu) |
| RN-595 | **Erros da busca.** Sem sessão: 401 (o cliente manda para o login); papel sem acesso ao painel: 403 (a API usa `requireApiNutri` e, com o 26, `requireApiEquipe`); termo fora do limite: 200 com grupos vazios; falha de rede ou 5xx: "Não foi possível buscar. Tente de novo." |
| RN-596 | **Busca da recepção** (Fase B): na sessão `recepcao`, só `pacientes` (a projeção e a RLS dela: o `recepcao_cond_paciente_visivel` do 26 já tira bloqueado e anonimizado; o link vai a `/painel/cadastro/{id}`) e `telas` com `papeis` contendo `recepcao` e o `href` em `ROTAS_DA_RECEPCAO`; conteúdos e modelos nem são consultados (as tabelas negam e o ramo não chama). `/painel/busca` e `/api/painel/busca` entram em `ROTAS_DA_RECEPCAO`. **Até a Fase B, o campo do cabeçalho só aparece para `role === 'nutri'`** (o 26 troca o layout para `requireEquipe`; sem a condição, a recepção veria o campo e a API daria 403, SP-D70) |
| RN-597 | **Fora da IA.** Nada de opinião, site ou busca entra em contexto de IA: guarda de importação em `src/modules/ia/**` (não importa `src/modules/site/**` nem `src/modules/busca/**`); `campos-enviados.test.ts` continua verde |
| RN-598 | **Auditoria das opiniões.** `opinioes` tem o gatilho de auditoria (entidade `opinioes`, rótulo "Opiniões sobre o atendimento"): criar, alterar e apagar aparecem no Histórico de acessos do paciente, com os eventos da RN-576 (rótulos próprios em `ENTIDADE_ROTULO`). A lista, as estatísticas e a prévia do site (`opinioesParaPrevia`, que lê os comentários publicados na sessão `nutri`) do painel **não** chamam `auditRead` (avaliação do serviço; como "Quem viu" e a lista de pacientes, SP-D20) e devolvem só os campos da tela. No portal, só a página `/p/opiniao` (`minhaOpiniao`) chama `auditRead` (entidade `opinioes`), como as outras leituras do portal (plano, SP-D60); `situacaoDoPortal`, o item do mural e o link em "Eu" leem só se existe opinião e a configuração, sem `auditRead` (senão cada abertura de "Hoje" gravaria no Histórico). Como `opinioes` tem `patient_id` e o comentário pode trazer saúde, a exceção **vai escrita na regra 8 do `CLAUDE.md`** (frase "Plano 28": lista, estatísticas e prévia), ao lado das da agenda e das listas de documentos. **No Histórico de acessos** (SP-D63): os quatro eventos aparecem com a entidade "Opiniões sobre o atendimento" e a ação própria em `rotuloDaAcao` (`criar` de `opiniao_autorizou` = "Autorizou publicar"; `opiniao_retirou` = "Retirou a autorização"; `opiniao_publicou` = "Publicou no site"; `opiniao_nao_publicou` = "Não publicou"), no molde de `ia_nutri_revogacao` (`audit.ts:125`); o `alterar` de `opinioes` do mesmo UPDATE continua visível ao lado (sem filtro em `visivelNoHistorico`: o `audit_log` não tem id de transação para casar as duas linhas, e o projeto falha para o lado de mostrar) |
| RN-599 | **Site sem auditoria.** `site_profissional` não tem `patient_id` (fora da regra 8) e não guarda dado de paciente; as mudanças ficam só com `updated_at` |

### 6.2 Textos de interface

Textos próprios, não do Dietbox. Constantes nos módulos (`MSG_SITE`, `MSG_OPINIOES`, `MSG_OPINIAO_PACIENTE`,
`MSG_BUSCA`, `MSG_INICIO_CARTOES`); entram na tabela "Textos de interface" das histórias no fechamento.

| Chave | Texto |
|---|---|
| Hub | cartão "Site profissional" · "Sua página com apresentação, foto e opiniões de pacientes." |
| Abas | "Site profissional" · "Opiniões ({n})" (sem novas: "Opiniões") |
| Site: tela | h1 "Site profissional" · situação "Publicado em {dd/mm/aaaa}" ou "Não publicado" · "Seu site ainda não está publicado. O endereço /n/{slug} mostra só a página de agendamento." (agendamento ligado) · "Seu site ainda não está publicado. O endereço /n/{slug} mostra que o agendamento pela internet está desligado." (desligado) · "Endereço: {url}" (selecionável) · "Copiar endereço" · "Endereço copiado." · "Não foi possível copiar. Selecione o endereço acima." · "Ver prévia" (abre em nova aba; nome acessível "Ver prévia (abre em nova aba)") · "A prévia mostra o que está salvo." · "Publicar site" · "Tirar do ar" · "Salvar" |
| Site: seções do editor | h2 "Apresentação" · "Chamada" (ajuda "Uma frase curta, como “Nutricionista clínica e esportiva”.") · "Apresentação" (ajuda "Conte quem você é e como atende. Não prometa resultado nem divulgue preço, promoção ou sorteio.") · h2 "Áreas de atuação" (ajuda "Escreva as áreas em que você atende. Para se apresentar como “especialista”, é preciso ter o título de especialista registrado no CRN. Pós-graduação vai em “Formação”.") · "Acrescentar área" · h2 "Formação" ("Acrescentar formação") · "Subir: {item}" · "Descer: {item}" · "Remover: {item}" · "Movido para a posição {n} de {total}." · h2 "Contatos e redes" · "Mostrar o e-mail" · "Mostrar o telefone" · "Mostrar o botão do WhatsApp" · "O e-mail e o telefone vêm de Perfil e marca." · "Instagram" · "Facebook" · "TikTok" · "YouTube" · "LinkedIn" · "Outro site" · h2 "Onde atendo" (Fase B) · "Mostrar onde atendo" (ajuda "Mostra os locais que aceitam agendamento pelo paciente. O endereço só aparece nos locais em que você marcou “Mostrar o endereço”.") · h2 "Aparência" · "Estilo do site" ("Claro", "Verde", "Areia") · "Foto" · "Enviar foto" · "Trocar foto" · "Remover foto" · "Enviando…" (ajuda "Use uma foto sua. Não use foto de paciente nem imagem de antes e depois.") · h2 "Publicação" · "Deixar o Google encontrar este site" |
| Site: mensagens | "Site salvo." · "Site salvo. As mudanças já aparecem no site." (com o site no ar) · "Site publicado." · "Site tirado do ar." · "Foto atualizada." · "Foto removida." · "Tirar o site do ar? O endereço volta a mostrar só a página de agendamento." · "Remover a foto do site?" · "Para publicar, informe o CRN e o nome profissional em Perfil e marca." · "Seu site saiu do ar porque o CRN ou o nome profissional foi apagado do Perfil." · "Use no máximo {n} caracteres." · "Escreva de 2 a {n} caracteres." · "No máximo 8 itens." · "Este item já está na lista." · "Informe um endereço do {rede} ({exemplo da rede})." (um texto só, com o exemplo de cada rede: Instagram "https://www.instagram.com/…") · "Informe um link que comece com https://" · "Envie uma foto em JPG ou PNG. No iPhone, em Ajustes › Câmera › Formatos, escolha “Mais compatível”." · "A foto pode ter até 10 MB." · "Não foi possível enviar a foto. Tente de novo." · "Informe o telefone em Perfil e marca." · resultado: "O Código de Ética do nutricionista não permite prometer ou garantir resultado nem divulgar resultado de pacientes. Revise: {trechos}." |
| Prévia | faixa "Prévia: só você vê esta página." · "Voltar ao editor" · no lugar do formulário: "Aqui aparece o formulário de agendamento. Na prévia ele não funciona." |
| Site público | "Nutricionista · {CRN}" · botão do topo "Escolher um horário" (leva a `#agendar`) · "Entrar (já sou paciente)" · h2 "Sobre" · h2 "Áreas de atuação" · h2 "Formação" · h2 "Onde atendo" · h2 "Opiniões de pacientes" · "{média} de 5 · {n} opiniões" ("1 opinião") · "{n} de 5" · "Resposta de {nome profissional}" · aviso "Opiniões de pacientes, publicadas com a autorização de cada um. A média considera todas as notas dos últimos 24 meses, publicadas ou não. Não são promessa de resultado: cada pessoa responde de um jeito ao acompanhamento." · h2 "Agendar consulta" · h2 "Contato" · "Conversar no WhatsApp" · redes com nome acessível "Instagram de {nome profissional} (abre em nova aba)" · rodapé "{nome profissional} · Nutricionista · {CRN}" · "Página criada com o NutriDebby." |
| Opiniões: tela | h1 "Opiniões dos pacientes" · filtros "Novas" · "Publicadas" · "Não publicadas" · "Todas" · "Média: {m} de 5 · {n} opiniões nos últimos 24 meses" ("1 opinião"; sem nenhuma: "Média: — · nenhuma opinião nos últimos 24 meses") · "Total desde o início: {n}" · distribuição "{k} de 5: {n} opiniões" ("1 opinião") · "No site: a média aparece com 5 opiniões ou mais e conta todas as notas, publicadas ou não." · vazios: "O pedido de opinião está desligado. Ligue acima para seus pacientes poderem opinar." (pedido desligado e nenhuma opinião) · "Nenhuma opinião por aqui." (filtro sem itens) · "Nenhuma opinião nova." (Novas esvaziou) · "{n} de 5" · "Aparece como: {nome no site}" · "Autorizou publicar" · "Não autorizou publicar" · selos "Nova" · "No site" · "Não publicada" · "Fala de resultado, exame, medida, composição corporal ou diagnóstico. Não pode ir para o site." · "O paciente não autorizou publicar." · "Publicar no site" · "Não publicar" · "Responder" · "Editar resposta" · "Apagar resposta" · "Apagar a resposta? Ela sai do site e do app do paciente." · "Salvar resposta" · ajuda da resposta "A resposta aparece no site junto da opinião publicada e no app do paciente. Não fale de saúde, de resultado nem do tratamento dele." · aviso "Sua resposta cita um termo de saúde: confira se não expõe o paciente." · "Abrir ficha" · "Opinião publicada." · "Ela só aparece no site com o site publicado e “Mostrar opiniões no site” ligada." · "Opinião marcada como não publicada." · "Resposta salva." · "Resposta apagada." · "Esta opinião mudou." + link "Atualizar a lista" · "Mostrar mais" |
| Opiniões: chaves | (no topo da tela) h2 "Configurações" · "Pedir a opinião dos pacientes no app" · explicação "Seus pacientes atendidos, maiores de idade e com o app, podem dar uma nota de 1 a 5 e um comentário. Só vai para o site o que o paciente autorizar e você aprovar." · "Mostrar opiniões no site" · aviso (sempre visível com a chave desligada) "Antes de ligar: o Código de Ética proíbe divulgar resultado de paciente (peso, medidas, exames, composição corporal, fotos), mesmo com autorização, e prometer ou garantir resultado. Ele não fala de forma expressa de opinião ou depoimento de paciente; essa dúvida foi levada ao CRN-3. O NutriDebby bloqueia o texto com sinal de resultado, mas a decisão de publicar cada opinião e a responsabilidade pelo que vai ao site são suas." · "Li o aviso" · "Salvar configuração" · "Configuração salva." · "Marque “Li o aviso” para mostrar as opiniões no site." |
| Portal: opinião | h1 "Sua opinião sobre o atendimento" · "Sua nota" · "1 de 5 — Muito ruim" · "2 de 5 — Ruim" · "3 de 5 — Regular" · "4 de 5 — Bom" · "5 de 5 — Muito bom" · frase da média, logo abaixo da nota, para todos (com o site mostrando opiniões) "Sua nota pode entrar na média de notas mostrada no site de {nome profissional}, sem seu nome, se houver 5 notas ou mais." · "Comentário (opcional)" (ajuda "Se quiser que vá para o site, não escreva informações de saúde nem resultados, como peso ou exames.") · contador "{n} de 600" · aviso de resultado "Para ir ao site, a opinião não pode falar de resultados, exames, medidas, composição corporal ou diagnósticos (regra do Código de Ética do nutricionista). Você pode enviar assim mesmo: ela fica só para a sua nutricionista." · texto da autorização (antes da caixa, sempre visível): "Esta é uma autorização à parte do termo do app: sem ela, sua opinião não é usada na divulgação do consultório. Sua nota e seu comentário podem aparecer no site profissional de {nome profissional}, que é público e pode aparecer em buscadores como o Google, com o nome que você escolher abaixo, o mês da opinião e a resposta de {nome profissional}, se houver, depois que ela ler. Ninguém vê seu nome completo, seus dados de saúde ou seu contato. Você pode retirar a autorização ou apagar a opinião quando quiser, aqui no app; o que alguém já tiver copiado do site fica fora do nosso alcance." · caixa "Autorizo publicar minha opinião no site de {nome profissional}" · "Mostrar como" · "{Ana S.}" · "Paciente (sem nome)" · "Enviar opinião" · "Salvar alterações" · "Retirar autorização de publicar" · "Retirar a autorização? Sua opinião sai do site, mas a nota continua na média, sem seu nome." · "Apagar minha opinião" · "Apagar sua opinião? A nota e o comentário saem do site e da média." · "Obrigado. Sua opinião foi enviada para a sua nutricionista." · "Opinião alterada. Ela sai do site até a nutricionista ler de novo." (só se estava no site; senão "Opinião alterada.") · "Pronto. Sua opinião não aparece mais no site." · "Opinião apagada." · "Resposta de {nome profissional}" · erros: "Escolha uma nota de 1 a 5." · "Use no máximo 600 caracteres." · "Não foi possível enviar sua opinião. Tente de novo." · "O texto da autorização mudou. Leia de novo antes de enviar." (SP-D67) · elegibilidade: "Você poderá dar sua opinião depois do seu primeiro atendimento." · "A opinião é só para pacientes maiores de 18 anos com a data de nascimento no cadastro." · "As opiniões não estão abertas neste consultório." · situação "Enviada em {dd/mm/aaaa}" · "No site" (só com o site no ar e mostrando opiniões) · "Ainda não está no site. Sua nutricionista decide se publica." · `{nome profissional}` = `tenants.nome_profissional`, ou `nome_exibicao` quando faltar |
| Portal: mural e Eu | mural "Você pode contar como foi seu atendimento." (autor "Aviso do app") · botões "Dar minha opinião" e "Agora não" · link em "Eu" "Sua opinião sobre o atendimento" |
| Início | "Opiniões novas" · "1 opinião para ler" / "{n} opiniões para ler" · "Ver opiniões" · "Mensagens" (25) · "1 conversa com mensagem não lida" / "{n} conversas com mensagem não lida" · "Abrir Mensagens" · "Tarefas de hoje" (29) · "{n} para hoje" ("Nenhuma para hoje") · " · 1 atrasada" / " · {m} atrasadas" (sem atrasada, a parte some) · "Ver tarefas" |
| Busca | rótulo "Buscar" · placeholder "Pacientes, telas, conteúdos e modelos" · grupos "Pacientes" · "Telas" · "Conteúdos" · "Modelos" · "Inativo" · "Rascunho" · "Vídeo" · "Receita" · "Orientação" · "Modelo de plano" · "Modelo de anamnese" · " · Sugestão da IA — revise" (SP-D69) · "Buscando…" · "{n} resultados" · "1 resultado" · "Nada encontrado para “{q}”." · "Digite pelo menos 2 letras." · "Não foi possível buscar. Tente de novo." · "Ver todos os resultados" · "Ver todos na lista de pacientes" · h1 "Resultados para “{q}”" · `<title>` "Buscar" · link do celular "Buscar" · dica "Atalho: Ctrl+K" |
| `ENTIDADE_ROTULO` | `opinioes`, `opiniao_autorizou`, `opiniao_retirou`, `opiniao_publicou` e `opiniao_nao_publicou`: "Opiniões sobre o atendimento" (a ação diz o que houve, molde `ia_nutri_revogacao`; SP-D63) |
| `rotuloDaAcao` (`audit.ts`) | `criar` de `opiniao_autorizou`: "Autorizou publicar" · de `opiniao_retirou`: "Retirou a autorização" · de `opiniao_publicou`: "Publicou no site" · de `opiniao_nao_publicou`: "Não publicou" |
| Site: Onde atendo (Fase B) | local online: "{nome} · Online" (SP-D74) |

Os textos do manual guiado ficam em rascunho até o `revisor-interface` e a Debby. Os textos ao paciente (portal, mural,
autorização) e o aviso do site vão no pacote do advogado (E-09). **Manual guiado (`src/modules/ajuda/conteudo.ts`):**
- guia novo `opinioes` (padrão `/^\/painel\/site\/opinioes$/`) **antes** do guia novo `site`
  (`/^\/painel\/site(\/previa)?$/`) na lista, porque `guiaDaRota` (`conteudo.ts:428`) pega o primeiro que casa;
- `/painel/busca` em `SEM_AJUDA` ("resultado de busca, sem fluxo para ensinar"); o passo `busca` (alvo
  `data-guia="busca"`) entra no guia `boas-vindas`, que sobe de versão (3 → 4) porque o Início e o cabeçalho mudam;
- `configuracoes` sobe de versão (8 → 9) com o cartão "Site profissional" no hub e o `resumo` citando-o (a versão é
  sempre "+1 sobre a da `main` no rebase");
- `TSX_FORA` de `conteudo.test.ts` ganha `src/modules/site`, `src/modules/busca` e `src/modules/inicio` (cada rótulo
  citado entre aspas precisa existir num `.tsx` ou numa dessas pastas);
- o guia do portal (`portal-novidades`, `src/modules/ajuda/portal.ts`) **não muda**: o link em "Eu" depende de a
  nutricionista ligar a função, e o guia do portal é estático;
- `e2e/painel-rotas.ts` ganha exatamente um caminho por `page.tsx` novo (`/painel/site`, `/painel/site/previa`,
  `/painel/site/opinioes`, `/painel/busca`), como pede `rotas-axe.test.ts`.

**Textos dos guias (rascunho, v0.3; revisor-interface e Debby, P-S4).** Os alvos `data-guia` ficam literais no `.tsx` da
tela (o `conteudo.test.ts` confere que cada alvo existe e que cada rótulo entre aspas está num `.tsx` ou numa pasta de
`TSX_FORA`).

| Guia | Conteúdo |
|---|---|
| `boas-vindas` (4), passo novo depois de "Menu do painel" | alvo `busca` · título "Buscar" · texto "Ache pacientes, telas, conteúdos e modelos pelo nome. Com o teclado, Ctrl+K (ou Cmd+K no Mac) leva direto ao campo." |
| `configuracoes` (+1) | `resumo` passa a "Perfil e marca, dados para documentos, horários, WhatsApp, alimentos, modelos, site profissional, segurança e o tema do painel." |
| `site` (1), título "Site profissional", padrão `/^\/painel\/site(\/previa)?$/` | resumo "Monte a sua página de apresentação no seu endereço do NutriDebby: foto, apresentação, áreas de atuação, formação, contatos e redes. O agendamento continua na mesma página." · seção "O que dá para fazer aqui": "Salvar o que escreveu sem publicar." · "Ver a prévia antes de publicar: ela mostra o que está salvo." · "Publicar o site (o que está no editor é salvo junto) e tirar do ar quando quiser." · seção "Perguntas comuns": "Para publicar, o Perfil precisa ter o CRN e o nome profissional." · "O Código de Ética não permite prometer resultado nem divulgar resultado de pacientes: o NutriDebby recusa textos como “10 kg” ou “garantido”." · "Para se apresentar como “especialista”, é preciso ter o título registrado no CRN; pós-graduação vai em “Formação”." · passos: alvo `site-situacao` "Situação do site" — "Aqui você vê se o site está publicado e o endereço para divulgar."; alvo `site-foto` "Sua foto" — "Use uma foto sua. Não use foto de paciente nem imagem de antes e depois."; alvo `site-editor` "Apresentação e áreas" — "Escreva a chamada, a apresentação, as áreas de atuação e a formação. Toque em “Salvar” para guardar."; alvo `site-publicar` "Prévia e publicação" — "“Ver prévia” mostra o que está salvo. “Publicar site” salva e publica na mesma hora; “Tirar do ar” volta o endereço para a página de agendamento."; alvo `site-abas` "Opiniões" — "Na aba “Opiniões” você liga o pedido de opinião no app e decide o que vai para o site." |
| `opinioes` (1), título "Opiniões dos pacientes", padrão `/^\/painel\/site\/opinioes$/` (antes do `site`) | resumo "Os pacientes atendidos, maiores de idade e com o app, dão uma nota de 1 a 5 e, se quiserem, um comentário. Só vai para o site o que o paciente autorizar e você publicar." · seção "Perguntas comuns": "O pedido e as opiniões no site começam desligados: ligue em “Configurações”, no topo da tela." · "Você não edita nem apaga opinião: escolha “Publicar no site” ou “Não publicar”." · "Opinião que fala de resultado, exame, medida, composição corporal ou diagnóstico não pode ir para o site." · "A média do site aparece com 5 opiniões ou mais e conta todas as notas, publicadas ou não." · "Se o paciente mudar a opinião, ela volta para “Novas” e sai do site até você ler de novo." · passos: alvo `opinioes-config` "Configurações" — "Ligue o pedido de opinião no app e, se quiser, as opiniões no site. Leia o aviso antes de ligar o site."; alvo `opinioes-estatisticas` "Média e notas" — "A média e o total dos últimos 24 meses, com quantas opiniões há em cada nota."; alvo `opinioes-filtros` "Filtros" — "“Novas” mostra o que você ainda não leu."; alvo `opinioes-lista` "Publicar e responder" — "Em cada opinião: “Publicar no site”, “Não publicar” e “Responder”. A resposta aparece no site, junto da opinião publicada, e no app do paciente." |

---

## 7. Telas

### 7.1 Site profissional (`/painel/site`, 1280 px)

```
Configurações › Site profissional
[Site profissional] [Opiniões (2)]
Site profissional                         Não publicado · [Ver prévia ↗] [Publicar site]
(role=status: "Site salvo.")              A prévia mostra o que está salvo.
Endereço: https://…/n/debby-nutri  [Copiar endereço]

Foto (formulário próprio, fora do editor)  [foto 120px] [Trocar foto] [Remover foto]
┌ <form> do editor ───────────────────────────────────────────────────────────────┐
Apresentação                              Aparência
  Chamada [______________]                  Estilo do site (•) Claro ( ) Verde ( ) Areia
  Apresentação [ textarea 1500 ]          Publicação
Áreas de atuação                            [x] Deixar o Google encontrar este site
  Nutrição esportiva  [Subir: …][Descer: …][Remover: …]   (type="button")
  [Acrescentar área]
Formação  …
Contatos e redes
  [ ] Mostrar o e-mail  [ ] Mostrar o telefone  [ ] Mostrar o botão do WhatsApp
  Instagram [https://…]  Facebook […]  …
Onde atendo (Fase B)  [x] Mostrar onde atendo
                                                                   [Salvar]
└─────────────────────────────────────────────────────────────────────────────────┘
```

No celular, uma coluna: Foto, Apresentação, Áreas, Formação, Contatos e redes, Onde atendo, Aparência, Publicação;
"Salvar" fixo no rodapé da tela, com `scroll-padding-bottom` para não cobrir o campo em foco. Erros junto do campo
(`aria-describedby`) e resumo no topo com links para os campos. A mensagem de retorno (`?ok=`) fica num `role="status"`
sempre montado logo abaixo do h1 (molde `configuracoes/ia-nutri-secao.tsx:73`) e o `?ok=` sai da URL depois de
mostrado (`router.replace`), para não repetir ao recarregar. "Publicar site" é `formAction` do mesmo `<form>` do
editor: salva e publica.

### 7.2 Site público (`/n/<slug>`, 375 px)

```
[foto]  Débora Silva
        Nutricionista · CRN-3 12345
        Nutricionista clínica e esportiva
        [Escolher um horário]  [Entrar (já sou paciente)]
Sobre — parágrafos
Áreas de atuação — lista
Formação — lista
Onde atendo — Clínica Centro · São Paulo · Rua …
Opiniões de pacientes — 4,6 de 5 · 7 opiniões; até 6 opiniões; aviso
Agendar consulta (#agendar, tabIndex=-1) — o formulário de hoje (h3 "Escolha o horário", h3 "Seus dados")
Contato — e-mail, telefone, WhatsApp, redes
Rodapé — nome · Nutricionista · CRN; "Página criada com o NutriDebby."
```

Hierarquia: um `h1` (nome), `h2` por seção (os `h2` do `AgendarForm` viram `h3` dentro do site, por prop
`nivelTitulo`); `main` e `footer`; links das redes com nome acessível ("Instagram de {nome} (abre em nova aba)"); as
estrelas são texto ("4 de 5"), com ícones `aria-hidden`; alvos ≥ 44 px; textos livres com `break-words` (RN-562). O
wrapper da página leva `data-tema="sistema"` e `data-estilo-site` (RN-567).

### 7.3 Opiniões (`/painel/site/opinioes`)

```
Opiniões dos pacientes
(role=status: "Opinião publicada.")
Configurações: [ ] Pedir a opinião dos pacientes no app   [ ] Mostrar opiniões no site
               (aviso "Antes de ligar: …"  [ ] Li o aviso)          [Salvar configuração]
Média: 4,6 de 5 · 12 opiniões nos últimos 24 meses     5 de 5: 8 opiniões ████████
Total desde o início: 15                                4 de 5: 3 opiniões ███  …
No site: a média aparece com 5 opiniões ou mais …
[Novas] Publicadas  Não publicadas  Todas
┌ [Nova] 5 de 5 · Ana Souza · Aparece como: Ana S. · 12/11/2026 · Autorizou publicar
│ "Atendimento atencioso, explica tudo com calma."
│ [Publicar no site] [Não publicar] [Responder]  Abrir ficha
└
```

As chaves ficam no **topo** (SP-D49), salvas por "Salvar configuração" (nada muda ao só marcar: WCAG 3.2.2). A
distribuição em barras tem os números em texto ("5 de 5: 8 opiniões"; as barras são `aria-hidden`); 50 por página com
"Mostrar mais". Cada ação da lista é um formulário com o `id` e a `versao` da opinião (RN-579). Depois de "Publicar no
site" ou "Não publicar", a mensagem vai ao `role="status"` abaixo do h1 e o foco vai para a próxima opinião (ou para o
h1, se a lista esvaziou).

### 7.4 Portal: opinião (`/p/opiniao`, 375 px)

Nota como cinco rádios grandes (`fieldset` com `legend` "Sua nota", cada rótulo "{n} de 5 — {texto}", alvo ≥ 44 px);
logo abaixo, a frase da média (com o site mostrando opiniões); comentário com contador "{n} de 600"; o texto da
autorização visível **antes** da caixa (`aria-describedby`), e "Mostrar como" numa região que a caixa controla
(`aria-expanded`/`aria-controls`); o aviso de resultado é `role="status"` sempre montado. Erros junto do campo, com os
valores preservados (RN-575). Depois de enviada: a opinião, a situação ("No site" ou "Ainda não está no site. Sua
nutricionista decide se publica."), a resposta e os botões ("Retirar autorização de publicar" e "Apagar minha
opinião" pedem confirmação). Estados desenhados: formulário, enviada (com e sem resposta), não elegível (três
motivos), opiniões não abertas, aviso de resultado — todos no axe, claro e escuro, a 320 px (RNF-561).

### 7.5 Cabeçalho com busca

```
[logo] Consultório  Início Pacientes Agenda Diários Conteúdos Configurações  [🔍 Pacientes, telas, conteúdos e modelos] [?] [◐] [AS]
                                                                             ┌ Pacientes
                                                                             │  Ana Souza · Inativo
                                                                             │ Telas
                                                                             │  Agenda
                                                                             │ Ver todos os resultados
```

---

## 8. Requisitos não funcionais

| ID | Tema | Requisito |
|---|---|---|
| RNF-560 | Desempenho | Site público p95 ≤ 600 ms (uma transação no contexto `publico`, duas funções de projeção); Início p95 ≤ 800 ms com todos os cartões (CS-564); busca p95 ≤ 300 ms com 3.000 pacientes (CS-565) |
| RNF-561 | Acessibilidade | WCAG 2.1 AA nas telas novas e no site nos três estilos, claro e escuro (axe nas rotas novas em `e2e/acessibilidade-painel.spec.ts`; `/n/<slug>` com o site e `/p/opiniao` nos estados da §7.4 em `e2e/acessibilidade.spec.ts`, lista `ROTAS`); combobox ARIA 1.2 sem atalho de uma tecla (RN-594); alvos ≥ 44 px no portal e no site |
| RNF-562 | Responsivo | Site e portal a partir de 320 px sem rolagem horizontal; editor e opiniões a partir de 375 px |
| RNF-563 | Segurança | `site_profissional` e `opinioes` com RLS FORCE; funções `SECURITY DEFINER` no molde da 0083 (troca de papel, `search_path` fixo, `REVOKE ALL … FROM PUBLIC`, `GRANT EXECUTE … TO nutri_app_role`); links externos validados por host; texto do usuário nunca vira HTML |
| RNF-564 | Privacidade | Nenhum dado de paciente no site além do nome escolhido, da nota, do comentário publicado e do mês; nada de rastreamento de terceiros no site; termo da busca fora de log (regra 3) |
| RNF-565 | Testes | (a) unidade: `sinaisDeResultado` e `sinaisNaOpiniao` (tabela de casos das duas listas), `nomeNaOpiniao` (partículas, uma palavra, emoji), `siteSchema`, `TELAS_DO_PAINEL` (rotas existem), registro de cartões (ids × mapa, ids e `data-guia` de hoje), contraste dos estilos; (b) integração (Testcontainers): gatilhos `opinioes_regras`, `opinioes_eventos` e `opinioes_sem_apagar` por papel, CHECKs, `app_opinioes_publicadas`/`app_opinioes_resumo`/`app_opinioes_config` (chaves, filtros de acesso ao portal, limiar de 5), RESTRICTIVE `site_so_publicado_ao_publico` (o `publico` não lê a linha não publicada) e `findPublicoViolations` sem violação, corrida "Publicar × paciente alterando" (duas conexões), exclusão atendida e rede de segurança, busca (isolamento, sem `audit_log`, sem plano de paciente, sem bloqueado), exportação e anonimização; peças `SECURITY DEFINER` em `src/db/migrate-owner.test.ts` (dono `NOBYPASSRLS`); (c) E2E: publicar o site e abrir `/n/<slug>`, paciente dá a opinião e a nutricionista publica, retirar a autorização, busca pelo teclado |
| RNF-566 | Compatibilidade | A imagem anterior ao PR 2 continua de pé com o banco novo (tabelas novas, tipo novo em `stored_files` só acrescentado); a página pública da imagem anterior ignora `site_profissional` |
| RNF-567 | Observabilidade | Erros das ações do site e das opiniões com o nome do erro, sem texto do usuário; nenhuma métrica nova de admin |

---

## 9. Modelo de dados

Uma migration **gerada** (as duas tabelas e os CHECKs de `stored_files`) e uma **custom** `rls_site_opinioes`
(`pnpm drizzle-kit generate --custom --name rls_site_opinioes`), com `DATABASE_URL_MIGRATOR` (regra 7), só no PR 2,
regeneradas sobre a `main` antes do PR (§5 de `sessoes-paralelas.md`).

### 9.1 `site_profissional` (nova, sem `patient_id`)

| Coluna | Tipo | Regra |
|---|---|---|
| `tenant_id` | uuid pk FK `tenants` | uma linha por consultório (RN-561) |
| `publicado_em` | timestamptz null | nulo = não publicado |
| `indexavel` | boolean not null default true | "Deixar o Google encontrar este site" |
| `estilo` | text not null default `'claro'` | CHECK `in ('claro','verde','areia')` ("Estilo do site", RN-567) |
| `foto_path` | text null | FK `stored_files (caminho)` `ON DELETE SET NULL`; CHECK `like tenant_id::text \|\| '/site_foto/%'`; `UNIQUE` |
| `chamada` | text null | ≤ 80 |
| `apresentacao` | text null | ≤ 1500 |
| `areas_atuacao` | text[] not null default `'{}'` | CHECK `cardinality ≤ 8` (tamanho de cada item no módulo) |
| `formacao` | text[] not null default `'{}'` | CHECK `cardinality ≤ 8` |
| `link_instagram`, `link_facebook`, `link_tiktok`, `link_youtube`, `link_linkedin`, `link_site` | text null | CHECK `^https://\S+$` e ≤ 200 (host no módulo, RN-564) |
| `mostrar_email`, `mostrar_telefone`, `mostrar_whatsapp` | boolean not null default false | RN-565 |
| `mostrar_locais` | boolean not null default true | RN-572 (sem efeito antes do 23) |
| `opinioes_ativas` | boolean not null default false | "Pedir a opinião dos pacientes no app" |
| `opinioes_no_site` | boolean not null default false | "Mostrar opiniões no site" |
| `opinioes_aviso_lido_em` | timestamptz null | CHECK `not opinioes_no_site or opinioes_aviso_lido_em is not null` ("Li o aviso", US-564) |
| `created_at`, `updated_at` | timestamptz | |

- **RLS:** `app_enable_tenant_rls('site_profissional')` (nega `publico` por `publico_negado` e, depois do 26,
  `recepcao`) + `app_enable_staff_only('site_profissional')` (nega `paciente`: o rascunho não é dele) + entrada em
  `STAFF_ONLY`; `app_allow_publico('site_profissional', 'select')` + entrada em `PUBLICO_LIBERADO` + política
  **RESTRICTIVE** `site_so_publicado_ao_publico` `FOR SELECT USING (app_current_role() IS DISTINCT FROM 'publico' OR
  publicado_em IS NOT NULL)`. **O nome não começa com `publico`** (SP-D50, molde AG-D64 do Plano 23):
  `findPublicoViolations` (`src/db/rls-guard.ts:152-176`) lê toda política `like 'publico%'` e, em tabela de
  `PUBLICO_LIBERADO`, exige que todas sejam `publico_sem_<cmd>` — uma `publico_site_publicado` quebraria o CI. A guarda
  não muda (arquivo disputado); a RESTRICTIVE é provada por teste próprio (o `publico` não lê a linha com
  `publicado_em` nulo, nem por `SELECT … FOR UPDATE`) e pela checagem de que a política existe com `publicado_em` na
  expressão (`pg_policies.qual`).
- Sem auditoria (sem `patient_id`; RN-599). Entra em `FABRICAS` de `test/isolamento.test.ts` com
  `publicado_em = now()` (o teste do `publico` exige `vistas.length > 0` para a tabela liberada) e
  `on conflict (tenant_id) do nothing` (a fábrica roda duas vezes por tenant; PM-S4) e, por causa da FK para
  `stored_files`, a fábrica deixa `foto_path` nulo.
- **Recepção:** sem `app_allow_recepcao` (fica com `recepcao_negada`; C-570).

### 9.2 `opinioes` (nova, com `patient_id`)

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid pk | |
| `tenant_id` | uuid FK `tenants` | |
| `patient_id` | uuid | FK composta `(tenant_id, patient_id) → patients (tenant_id, id)` `NO ACTION`; `unique (tenant_id, patient_id)` |
| `nota` | smallint not null | CHECK `between 1 and 5` |
| `comentario` | text null | CHECK `char_length ≤ 600` |
| `autorizou_publicar_em` | timestamptz null | gravado pelo gatilho (`clock_timestamp()`) |
| `autorizacao_versao` | text null | CHECK `(autorizou_publicar_em is null) = (autorizacao_versao is null)`; CHECK `autorizacao_versao is null or autorizacao_versao ~ '^opiniao-publicar-[0-9]+\.[0-9]+$'` (a versão exibida é conferida pelo módulo, RN-576, SP-D67) |
| `mostrar_como` | text not null default `'iniciais'` | CHECK `in ('iniciais','anonimo')` |
| `nome_no_site` | text not null | ≤ 40; "Ana S." ou "Paciente" (RN-577) |
| `situacao` | text not null default `'nova'` | CHECK `in ('nova','publicada','nao_publicada')`; CHECK `situacao <> 'publicada' or autorizou_publicar_em is not null` |
| `moderada_por` | uuid null | quem publicou ou não publicou; nulo quando a saída do site foi a retirada da autorização pelo paciente. CHECK `moderada_por is null or moderada_em is not null` |
| `moderada_em` | timestamptz null | CHECK `(situacao = 'nova') = (moderada_em is null)` |
| `resposta` | text null | ≤ 600 |
| `respondida_por`, `respondida_em` | uuid null, timestamptz null | CHECK os três juntos ou nulos |
| `versao` | integer not null default 1 | `versao + 1` pelo gatilho a cada mudança de nota, comentário, "mostrar como" ou `nome_no_site` pelo paciente; as ações da nutricionista conferem a versão (RN-579) |
| `created_at`, `updated_at` | timestamptz | `created_at` fixo; na sessão de paciente, o gatilho força `created_at := clock_timestamp()` no INSERT e `updated_at := clock_timestamp()` em todo UPDATE (a janela de 24 meses e o `mes` público dependem deles) |

- Índices: `(tenant_id, situacao, created_at desc)` para a lista e o contador; `(tenant_id, created_at)` para as
  estatísticas.
- **RLS:** `app_enable_tenant_rls('opinioes')` + `app_enable_patient_rls('opinioes')` (o paciente só vê a própria) +
  `app_enable_audit('opinioes', 'opinioes')` (regra 8; RN-598) + `app_allow_paciente_escrita('opinioes', 'insert',
  'update', 'delete')` + entrada em `PACIENTE_ESCREVE` + política **RESTRICTIVE** `paciente_opiniao_com_conta`
  `FOR ALL USING (app_current_role() IS DISTINCT FROM 'paciente' OR app_current_user() IS NOT NULL) WITH CHECK (…)`
  (a sessão `semConta` não lê nem grava). Fora de `STAFF_ONLY` e de `PUBLICO_LIBERADO` (o `publico` só pelas funções
  da §9.3). Sem `app_allow_recepcao`.
- **Gatilho `opinioes_regras`** (`BEFORE INSERT OR UPDATE`, molde 0119/0116, tudo com `IS DISTINCT FROM`; o UPDATE sem
  mudança passa). **Primeiro decide o papel, antes de ler qualquer outra tabela** (SP-D51), para os testes genéricos
  do isolamento receberem a recusa da RLS ("row-level security", `violaRlsDe`) e para não haver leitura com `NOT FOUND`
  virando variável nula (fail-open):
  - **deixa a RLS recusar** (`RETURN NEW` sem mais nada) quando `NEW.tenant_id IS DISTINCT FROM app_current_tenant()`,
    quando o papel é `publico` ou `conta`, ou quando o papel é `paciente` com `NEW.patient_id IS DISTINCT FROM
    app_current_patient()`;
  - colunas fixas para todos no UPDATE: `id`, `tenant_id`, `patient_id`, `created_at` (42501 próprio);
  - **contexto vazio** (migrations, semente do teste pelo dono): passa sem conferir;
  - **INSERT** só na sessão `paciente` com conta; `nutri`, `worker` e `recepcao` → 42501 próprio. Na sessão
    `paciente`: confere `app_opinioes_config()` (`ativas`), lê o paciente pela RLS dele (`SELECT … INTO` com
    `IF NOT FOUND THEN RAISE 42501`), exige `status = 'ativo'`, `anonimizado_em IS NULL`, `data_nascimento` não nula e
    18 anos no dia (fuso do tenant), e o atendimento (`EXISTS` em `appointments` `realizada` ou em `consultations` do
    próprio paciente, visíveis pela RLS dele); força `situacao = 'nova'`, `versao = 1`, moderação e resposta nulas,
    `created_at` e `updated_at := clock_timestamp()`, `nome_no_site := 'Paciente'` com `mostrar_como = 'anonimo'`; com
    `autorizacao_versao` não nula, `autorizou_publicar_em := clock_timestamp()`;
  - **UPDATE na sessão `paciente`** (não consulta `app_opinioes_config()` nem a elegibilidade: retirar e apagar valem
    sempre, SP-D41): só `nota`, `comentario`, `mostrar_como`, `nome_no_site`, `autorizou_publicar_em`,
    `autorizacao_versao` e `updated_at` (o resto → 42501); `updated_at := clock_timestamp()`; mudança de nota,
    comentário, "mostrar como" ou `nome_no_site` → `versao := OLD.versao + 1`, `situacao := 'nova'` e moderação nula
    (SP-D66); autorização ligada → `autorizou_publicar_em := clock_timestamp()` e, se estava `nao_publicada`,
    `situacao := 'nova'`, `moderada_em := NULL` e `moderada_por := NULL` (reautorização, RN-579, SP-D68); autorização retirada sem mudar nota nem texto → `situacao := 'nao_publicada'`, `moderada_em :=
    clock_timestamp()`, `moderada_por := NULL` (a opinião sai do site e da fila "Novas"; a nutricionista a vê em "Não
    publicadas"); retirada junto com mudança de texto → `nova` (a regra anterior vale primeiro);
  - **UPDATE na sessão `nutri`:** só `situacao` (`nova`/`publicada`/`nao_publicada` → `publicada` ou `nao_publicada`),
    `resposta` e `updated_at`; grava `moderada_por := app_current_user()`, `moderada_em := clock_timestamp()` quando a
    situação muda, e `respondida_por`/`respondida_em` quando a resposta muda (nulos quando a resposta vai a nulo);
  - **UPDATE no `worker`:** 42501 (não há fluxo; a anonimização apaga) — e `recepcao` → 42501.
- **Gatilho `opinioes_eventos`** (`AFTER INSERT OR UPDATE`, `SECURITY INVOKER`, `search_path` fixo, `public.audit_log`
  qualificado): grava os eventos da RN-576 no `audit_log` com `app_current_user()`, `app_current_ip()`,
  `clock_timestamp()` e **`patient_id = NEW.patient_id`** nos quatro (SP-D63: a `patient_isolation` do `audit_log`,
  `0007`, recusa o evento da sessão de paciente com `patient_id` nulo, e o Histórico filtra por `audit_log.patient_id`,
  `audit.ts:150`); nada do conteúdo (só id, versão da autorização e versão da opinião). Condições: `opiniao_autorizou` =
  `autorizou_publicar_em` passou de nulo a não nulo (ou INSERT com ele); `opiniao_retirou` = passou de não nulo a nulo;
  `opiniao_publicou` = a situação mudou para `publicada`; `opiniao_nao_publicou` = a situação mudou para `nao_publicada`
  **e** `NEW.moderada_por IS NOT NULL` (a retirada leva a `nao_publicada` com `moderada_por` nulo e grava só
  `opiniao_retirou`). Não olha o papel. O `audit_log` já aceita INSERT das sessões `paciente` e `nutri`
  (`PACIENTE_ESCREVE.audit_log`).
- **Gatilho `opinioes_sem_apagar`** (`BEFORE DELETE`, SP-D48): aceita `paciente` (a RLS já limita à própria), `nutri`
  só com o titular `bloqueado`, `worker` só com o titular `bloqueado` ou anonimizado, e o contexto vazio; recusa o
  resto com 42501 (RN-580). `REVOKE TRUNCATE` de `nutri_app_role`.
- `test/isolamento.test.ts` (SP-D51): **fora de `COM_MAE`** (a fábrica usa os pacientes de `PAC`, sem CTE, para a recusa
  vir da política da própria tabela); a semente das linhas é feita **pelo dono** (contexto vazio), numa lista nova
  `SEMEADA_PELO_DONO = new Set(['opinioes'])` no laço do `beforeAll` (o `PAPEL_DA_FABRICA` só conhece papéis de equipe e
  a sessão de paciente exigiria site ligado, idade e atendimento de cada paciente de `PAC`); entra em
  `UPDATE_DO_PACIENTE` (`comentario = 'alterado'`), `SEM_DELETE` (para a equipe: o titular de B não está bloqueado),
  `IMUTAVEIS` (no harness, mover para outro tenant ou para outro paciente cai na RLS pelo `RETURN NEW` antecipado — os
  dois são 42501, então o teste passa igual; o 42501 **do gatilho** é o da `nutri` movendo `patient_id`, `id` ou
  `created_at` dentro do próprio tenant, o caso que a RLS não barra, provado em `banco.test.ts`) e no filtro de `SO_APAGA.patients`
  (`and not exists (select 1 from opinioes o where o.tenant_id = patients.tenant_id and o.patient_id = patients.id)`).

### 9.3 Funções (custom, `SECURITY DEFINER`, molde 0083)

Cada uma guarda `app.role` e `app.patient_id`, recusa (devolve vazio ou falso) fora do papel esperado ou com tenant
nulo, faz `set_config('app.role', 'worker', true)` e `set_config('app.patient_id', '', true)` antes da leitura, filtra
à mão por `tenant_id = app_current_tenant()` e restaura o contexto antes do `RETURN`. `SET search_path = public,
pg_temp`, nomes qualificados, `REVOKE ALL … FROM PUBLIC`, `GRANT EXECUTE … TO nutri_app_role`. As três também
conferem `tenants.status = 'ativa'` (vazio ou falso com o consultório suspenso), como defesa a mais: a página pública
já filtra antes (SP-D76). Na sessão `recepcao` (Plano 26), devolvem vazio ou falso como em todo papel fora da lista.

| Função | Papéis | Devolve |
|---|---|---|
| `app_opinioes_config()` → (`ativas` boolean, `no_site` boolean) | `paciente` (portal e gatilho) | `ativas` = `site_profissional.opinioes_ativas`; `no_site` = site publicado (com CRN e nome profissional em `tenants`) **e** `opinioes_no_site`; falso e falso sem linha. O portal só mostra a caixa de autorização, "Mostrar como", a frase da média e o selo "No site" com `no_site` (RN-576; SP-D3) |
| `app_opinioes_publicadas(p_limite int)` → setof (`nota`, `comentario`, `nome_no_site`, `mes` date, `resposta`) | `publico` | Só com o site publicado e `opinioes_no_site`; `situacao = 'publicada'`, `autorizou_publicar_em` não nulo, titular com acesso ao portal (`status = 'ativo'`, `anonimizado_em is null`, `user_id is not null`; SP-D40); ordem `moderada_em desc`; `p_limite` entre 1 e 20; `mes` = primeiro dia do mês de `created_at` no fuso do tenant. Nunca `id`, `patient_id`, datas exatas ou nomes de quem moderou |
| `app_opinioes_resumo()` → (`media` numeric(2,1), `total` int) | `publico` | Só com o site publicado e `opinioes_no_site`; todas as opiniões dos últimos 24 meses de titulares com acesso ao portal (os mesmos três filtros); `null, null` com menos de 5 (RN-582) |

A **prévia** (`/painel/site/previa`, sessão `nutri`) não usa as funções (que só aceitam o `publico`): lê as opiniões
direto, por `opinioesParaPrevia(tx)` em `opinioes.ts`, com os mesmos filtros (publicada, autorizada, titular com
acesso, 24 meses, limiar de 5 para a média), mostrando o que o site mostraria se estivesse publicado. Um teste compara
as duas leituras sobre a mesma semente.

### 9.4 `stored_files` e o tipo `site_foto`

- CHECK `stored_files_tipo_valido` refeito com `'site_foto'` acrescentado no fim (DROP/ADD na gerada, sem edição à mão,
  como nas outras migrations; o corpo é o da `main` do momento, que pode já ter os tipos dos Planos 25 e 29); o mesmo
  para `stored_files_dono`. Sem `NOT VALID` + `VALIDATE` (SP-D64): o migrador do Drizzle roda todas as migrations
  pendentes numa transação só (`drizzle-orm/pg-core/dialect.js`, `session.transaction`), e o `DROP CONSTRAINT` da
  gerada já pega ACCESS EXCLUSIVE em `stored_files` até o commit; separar a validação não alivia nada.
- CHECK `stored_files_dono`: `'site_foto'` acrescentado à lista dos sem dono (`logo`, `capa`, `orientacao_pdf`).
- `TipoDeArquivo` + `'site_foto'`; fora de `TIPOS_DO_PACIENTE`. A política `paciente_arquivo_insere` (0072) não muda (o
  paciente não envia `site_foto`). O backup (`nutri-backup.sh`) não muda: a foto entra no `rclone sync` como o logo.

### 9.5 Ordem das migrations

1. **Gerada:** `site_profissional`, `opinioes`, CHECKs de `stored_files`.
2. **Custom `rls_site_opinioes`:** `app_enable_tenant_rls` e
   `app_enable_staff_only` em `site_profissional`; `app_allow_publico` + `site_so_publicado_ao_publico`;
   `app_enable_tenant_rls`, `app_enable_patient_rls`, `app_enable_audit`, `app_allow_paciente_escrita` e
   `paciente_opiniao_com_conta` em `opinioes`; funções da §9.3; gatilhos `opinioes_regras`, `opinioes_eventos` e
   `opinioes_sem_apagar`; `REVOKE TRUNCATE`; comentário `-- Plano 28`.
3. Se o PR 2 do 26 já estiver na `main`, `app_enable_tenant_rls` já nega a recepção; se não, o laço da migration do 26
   nega as duas tabelas quando ela entrar (§13).

### 9.6 Guardas e listas (só acrescentar, §6 de `sessoes-paralelas.md`)

| Lista | Entrada |
|---|---|
| `STAFF_ONLY` (`src/db/rls-guard.ts`) | `site_profissional`: "Plano 28 (SP-D3): rascunho do site do consultório — o paciente não vê; o público lê só a linha publicada" |
| `PUBLICO_LIBERADO` | `site_profissional`: `select`, "Plano 28: o site publicado (RESTRICTIVE site_so_publicado_ao_publico — nome fora do prefixo publico%, molde AG-D64)" |
| `PACIENTE_ESCREVE` | `opinioes`: `insert`, `update`, `delete`, "Plano 28 (RN-574, RN-580): o paciente cria, altera e apaga a própria opinião (gatilho opinioes_regras)" |
| `ENTIDADE_ROTULO` (`audit.ts`) | `opinioes` e os quatro eventos da RN-576 (§6.2) |
| `test/isolamento.test.ts` | `FABRICAS` (as duas; `site_profissional` com `publicado_em = now()`), `SEMEADA_PELO_DONO` (nova: `opinioes`), `UPDATE_DO_PACIENTE`, `SEM_DELETE`, `IMUTAVEIS` e `SO_APAGA.patients` (`opinioes`); **não** em `COM_MAE` |
| `RECEPCAO_LIBERADO` (26) | nada (as duas ficam negadas) |
| `FUNCOES_COM_PAPEL` (26, RN-511; só se o 26 PR 2 estiver na `main` no rebase do PR 2 do 28) | uma entrada por função que cita `'nutri'`, `app_current_role` ou `current_setting('app.role'`, com a decisão para a `recepcao`: as funções dos gatilhos `opinioes_regras` e `opinioes_sem_apagar` — "não se aplica: `opinioes` é negada à recepção (`recepcao_negada`) e o gatilho a recusa com 42501"; `app_opinioes_config`, `app_opinioes_publicadas` e `app_opinioes_resumo` — "devolve vazio ou falso fora de `paciente`/`publico`". `opinioes_eventos` não olha o papel (fora da guarda). Se o 26 entrar depois, o Step 0 da T5b dele decide estas |
| `CLAUDE.md` | regra 2: frase "Plano 28" (site_profissional STAFF_ONLY + PUBLICO_LIBERADO com a RESTRICTIVE `site_so_publicado_ao_publico`; opinioes em PACIENTE_ESCREVE com gatilhos, SEM_DELETE e semeada pelo dono no isolamento); regra 8: `opinioes` com gatilho, eventos da autorização no `audit_log` (com `patient_id`) e **sem `auditRead` na lista, nas estatísticas e na prévia do site (`opinioesParaPrevia`) do painel**, nem em `situacaoDoPortal`, no mural e no link em "Eu"; `auditRead` só em `/p/opiniao` (RN-598); regra 9: `site_foto` só por `trocarFotoDoSite`/`removerFotoDoSite` |

### 9.7 O que não muda

`tenants` (nenhuma coluna; o site lê `crn`, `nome_profissional`, `cor_primaria` e os contatos), `patients`,
`patient_cadastro`, `appointments`, `public_booking_requests`, `notifications` (nenhum tipo novo), `consents` (a
autorização de publicar fica na própria `opinioes`, SP-D16), `user` (sem preferência do Início, SP-D27), `contents`,
`meal_plans`, `anamnesis_templates` (só leitura pela busca), `src/worker/index.ts`, `src/jobs/queues.ts`.

---

## 10. LGPD e normas profissionais

Fontes conferidas em 17/11/2026: Res. CFN 599/2018 no site do CFN (texto oficial, vigente até 22/01/2027); Res. CFN
856/2026 pela compilação **não oficial** da LegisWeb. A memória do projeto registra a vacância até 23/01/2027 pela Res.
CFN 858/2026 (DOU de 24/07/2026); a LegisWeb diz hoje que a 856 foi "revogada pela Resolução nº 156, de 20/07/2026",
que também prorroga a vacância para 23/01/2027. O número e o alcance ("revogada" ou "prorrogada") ficam a conferir no
DOU (P-S3). Res. CFN 689/2021 (título de especialista) no site do CFN. O que valer em 23/01/2027 é relido no
fechamento (P-S3).

| Tema | Norma | Como o plano atende |
|---|---|---|
| Divulgar a atuação | 599, art. 54 (direito de divulgar a qualificação, técnicas, métodos e benefícios da alimentação); 856, art. 69, caput e §1º (responsável pelo que divulga; pode divulgar a atuação para mostrar o impacto do cuidado nutricional) | O site é a divulgação da própria nutricionista, com CRN e nome profissional obrigatórios para publicar (RN-569; identificação: 599, art. 21 — profissão, nome e CRN; 856, art. 24, caput, "em meios físicos ou virtuais", ao qual o art. 68, parágrafo único, remete) |
| Título de especialista | Res. CFN 689/2021, art. 6º, §3º (vedado anunciar-se especialista sem título registrado no CRN; a FAQ do CFN: "a pós-graduação é diferente da especialidade"); 856, art. 24, §2º (vedado identificar-se com titulação que não possua ou fora do rol do CFN) | Rótulo "Áreas de atuação" e a ajuda do campo (RN-563, §6.2); sem validação da palavra (SP-D7); P-S5 fechada |
| Promessa e sensacionalismo | 599, art. 56 (vedado mensagem enganosa ou sensacionalista e alegar exclusividade ou garantia de resultados); 856, art. 69, §6º (vedado alegar garantia de resultados); 856, art. 38 (sem simular pessoas ou resultados) | `sinaisDeResultado` recusa promessa e resultado nos textos dela (RN-566); ajuda dos campos; nenhum campo de "resultados" |
| Imagem corporal e "antes e depois" | 599, art. 58 (vedado, mesmo com autorização escrita, divulgar imagem corporal atribuindo resultados); 856, art. 69, §2º ("na divulgação de técnicas, métodos e protocolos", vedada, mesmo com autorização, a apresentação de resultados de si ou de terceiros — imagens, composição corporal, dados laboratoriais, exames, gráficos, inclusive gerados por IA) e §4º (imagem gerada por IA que induza a erro) | Só a foto da nutricionista, com a ajuda "Não use foto de paciente nem imagem de antes e depois" (RN-568); nenhuma galeria; opinião com sinal de resultado, exame, composição corporal ou diagnóstico nunca vai ao site (`sinaisNaOpiniao`, RN-566, RN-575) |
| Preço, promoção, sorteio | 599, art. 57; 856, art. 68, III | Nenhum campo de dinheiro no site (RN-573); preço vai ao CRN-3, como nos Planos 20 e 23 |
| Depoimento de paciente | Nenhum dos dois códigos usa a palavra "depoimento" (busca no texto em 17/11/2026). A vedação é de **resultado** e de **imagem**. Apoio possível: 856, art. 69, §1º (pode divulgar a atuação "com a finalidade de demonstrar o impacto do cuidado nutricional na qualidade da saúde e de vida do paciente"); o alcance do §2º está escrito como "na divulgação de técnicas, métodos e protocolos". A presidente do CFN, em entrevista sobre o 856 (Agora RN, 16/06/2026), disse: "O nutricionista pode divulgar o depoimento do paciente" (declaração, não norma, sem tratar de depoimento que fala de resultado). Pela 599, art. 53, e pela 856, art. 69, caput, a nutricionista responde integralmente pelo que divulga | Depoimento **sem resultado**, só com autorização expressa do paciente e aprovação da nutricionista, desligado por padrão, com aviso ao ligar que **não** afirma permissão (SP-D17); perguntas fechadas ao CRN-3 (P-S1). Aviso fixo no site: não é promessa de resultado (CDC, art. 37; 599, art. 55, parágrafo único) |
| Sigilo | 599, art. 20; 856, arts. 22 e 23 | O site nunca mostra nome completo, contato, dado de saúde ou data exata do paciente; a nutricionista é orientada a não responder com dado de saúde (RN-581) |
| Publicidade enganosa (consumidor) | CDC, art. 37 | A média conta todas as notas, não só as publicadas (RN-582); a nutricionista não edita nem apaga opinião (SP-D18, SP-D19); o site diz que as opiniões publicadas foram autorizadas por cada um |
| Base legal da publicação | LGPD, art. 5º, II (ser paciente de nutricionista pode revelar dado de saúde), art. 11, I (consentimento específico e destacado, para finalidades específicas), art. 8º, §§ 2º (ônus da prova do controlador), 4º (finalidades determinadas) e 5º (revogação a qualquer tempo, por procedimento gratuito e facilitado), art. 9º (informação clara; consentimento nulo com conteúdo enganoso, §1º) | Autorização **à parte do termo 1.0** (que diz que os dados não vão para publicidade), dita assim na primeira frase (C-566); caixa própria, desmarcada, separada da nota, com o texto completo **antes** da caixa: site público, buscadores, nome escolhido, mês, resposta da nutricionista e cópia por terceiros (RN-576, §6.2); a frase da média para todos, não só para quem marca; prova por evento no `audit_log` (RN-576); retirada e apagamento no próprio app, sempre disponíveis, com efeito imediato (RN-570, RN-574, RN-580) |
| Agregado | LGPD, art. 12 (dado anonimizado) | A média só com 5 notas ou mais e sem nota individual (RN-582); a tela informa a todos que a nota pode entrar na média |
| Menores | LGPD, art. 14, caput (melhor interesse); termo 1.0 ("O app é só para maiores de 18 anos"); 599, art. 20, II | Só 18 anos ou mais, com data de nascimento (SP-D15). O art. 14, §1º, exige o consentimento dos pais só para criança; o corte de 18 anos se apoia no termo e no melhor interesse |
| Necessidade e minimização | LGPD, art. 6º, III | Sem IP, user-agent ou contato na opinião; nome reduzido; busca sem e-mail no resultado (RN-589) |
| Direitos do titular | LGPD, arts. 16 e 18, VI | Opiniões no `dados.json`; **apagadas na exclusão atendida** (a opinião não é prontuário, sem a guarda da Res. CFN 594/2017), na anonimização e pela rede de segurança (RN-580, SP-D39) |
| Retenção fora da exclusão | LGPD, art. 15 | A v1 guarda a opinião enquanto o titular tem acesso ao portal; arquivado ou sem conta sai do site e da média, mas a linha fica. Prazo de retenção depois do fim do acompanhamento: pergunta ao advogado (P-S2) |
| Rastreamento no site | LGPD, art. 7º; Marco Civil | Nenhum cookie, pixel ou analytics de terceiros (SP-D11) |
| Busca e auditoria | Res. CFN 594/2017 (prontuário); regra 8 do repo | A busca não abre prontuário nem devolve dado de saúde; abrir a ficha pelo resultado audita como hoje (C-569) |

## 11. Boas práticas SBIS NGS1

| Requisito | Como o plano atende |
|---|---|
| Controle de acesso por papel | RLS FORCE nas duas tabelas; ramos por papel na busca; `requireNutri` nas telas |
| Trilha de auditoria | Escritas de `opinioes` no `audit_log` com o ator (paciente ou nutricionista); a busca não grava (não lê prontuário) |
| Mínimo necessário | Projeções de chaves fechadas para o `publico`; sugestões sem contato |
| Integridade | Gatilhos de colunas por papel; a nutricionista não altera o texto do paciente nem apaga |
| Consentimento | Versão e data da autorização na linha; evento só de inclusão no `audit_log` por autorização, retirada e decisão (RN-576); retirada sem atrito, sempre disponível |

## 12. Riscos

| ID | Risco | Mitigação |
|---|---|---|
| R-560 | O CRN-3 (ou o 856 vigente) entender que depoimento é "resultado" | Publicação desligada por padrão (SP-D17); o paciente e a nota continuam no painel; desligar "Mostrar opiniões no site" tira tudo na hora; P-S1 |
| R-561 | O detector de resultado deixar passar um texto ("fiquei ótima depois de 2 meses") | É ajuda, não garantia: a nutricionista aprova cada opinião e assume a responsabilidade (aviso ao ligar); tabela de casos cresce com o que a Debby achar |
| R-562 | Falso positivo do detector no texto da nutricionista ("curso de 40 h") | Lista fechada e testada com os falsos positivos conhecidos; a mensagem mostra o trecho para ela reescrever |
| R-563 | A nutricionista publicar só as boas e enganar o visitante | Média de todas as notas; ela não apaga; aviso no site (SP-D19, SP-D23) |
| R-564 | Vazamento da opinião não publicada ao `publico` | Tabela sem `app_allow_publico`; só funções de projeção com teste de chaves e de filtros (CS-562) |
| R-565 | Foto pesada ou com EXIF (localização) | Conversão para JPEG de 800 px sem EXIF (molde `processarCapa`) |
| R-566 | Busca vazar paciente bloqueado ou plano de paciente | Filtros no SQL e testes negativos (CS-565) |
| R-567 | Termo da busca (nome de paciente) em log | Nenhum log do termo; teste que procura o termo nos logs capturados do handler (RN-592) |
| R-568 | Início lento com cartões novos de quatro planos | Um `ler` por cartão com contagem simples; carga com todos ligados (CS-564) |
| R-569 | Conflito no `page.tsx` do Início e na página pública com 23, 25, 26 e 29 | Ordem de PRs e contratos (§13); o registro reduz os conflitos seguintes a uma linha |
| R-570 | Site publicado com o CRN apagado depois | A página pública não mostra o site sem CRN e o editor avisa (RN-569) |
| R-571 | Paciente se arrepender depois que alguém copiou o texto | Fora do alcance técnico; o texto da autorização diz que o site é público, pode ir a buscadores e que a cópia por terceiros fica fora do alcance (§6.2) |
| R-572 | A nutricionista publicar uma versão que não leu (o paciente alterou no meio) | `versao` conferida sob `FOR UPDATE` e sinais recalculados sobre a linha travada (RN-579, SP-D47) |
| R-573 | Média × total menos a soma das publicadas revelar a nota de uma não publicada | A nota não publicada não tem nome no site; o agregado só aparece com 5 ou mais; aceito (§17, descarte do Minor 11) |

## 13. Conflitos com os planos em andamento

Conferido em 17/11/2026 nos worktrees `nutridebby-b` (19, 67b21d3), `nutridebby-c` (23 em execução, 430a84d),
`nutridebby-21` (0c7c2a1), `nutridebby-22` (1da766c), `nutridebby-25` (fb13aba), `nutridebby-26` (3794be9),
`nutridebby-27` e `nutridebby-29` (sem spec ainda). Os branches andam: reconferir na T1 e antes de cada PR.

| Onde | Quem | Conflito | Como resolver |
|---|---|---|---|
| `drizzle/` | 19, 21, 22, 23, 25, 26, 27, 29 | Números e journal | §5: gerar de novo sobre a `main`; só o PR 2 do 28 tem migration |
| `stored_files_tipo_valido`, `stored_files_dono`, `TipoDeArquivo` | 25 (`chat_anexo`, `chat_anexo_original`) | Mesmo CHECK | Só acrescentar `site_foto` no fim, com o corpo da `main` do momento |
| `src/app/n/[slug]/page.tsx`, `agendar-form.tsx`, `agendamento-publico.ts` | 23 (local, CRN no cabeçalho, pedidos, `/n/<slug>/pedido/[token]`; o 23 PR 2 e PR 3 mexem no `agendar-form.tsx`) | O 28 envolve a página com o site e migra o `AgendarForm` para tokens (`#agendar`, `h3` por prop) | PR 2 do 28 depois do PR 3 do 23 (o último que mexe na página pública); o site reaproveita o cabeçalho com CRN do 23 em vez de criar outro; `carregarPaginaPublica` não muda de assinatura (o site é carregado à parte, `carregarSitePublico`); a migração do formulário para tokens é feita sobre o arquivo da `main` do momento |
| `src/app/painel/cores.test.ts` (`PASTAS`, `EXCECOES`) | todos os que mexem em telas | `src/app/n` em `PASTAS`; a exceção `bg-white` muda de chave com o cartão do Início | Só acrescentar em `PASTAS`; a chave da exceção acompanha o arquivo |
| `src/app/p/navegacao.ts` (`tambem` de "Eu") | 25 (portal: conversa), 27 (questionário no portal) | `/p/opiniao` em "Eu" | Só acrescentar no fim do `tambem` |
| `app_locais_para_agendamento()` | 23 | "Onde atendo" | Fase B (RN-572): a seção entra só com o 23 na `main`; sem função nova |
| `src/app/painel/page.tsx`, `src/modules/agenda/inicio.ts` | 23 (cartões "Solicitações" e "Aniversariantes de hoje"), 25 (decidiu sem cartão, CH-D27), 26 (Início da recepção à parte), 29 (tarefas) | O 28 troca a grade fixa pelo registro | PR 1 do 28 depois do PR do 23 que mexe no Início; os cartões do 23 viram duas linhas do registro na T1. Se o 28 entrar antes, o 23 acrescenta as linhas. **Avisar o 25** (cartão "Mensagens" pelo registro, com a variante `contadorDeMensagensNaTransacao(tx)`) e o **29** (contrato RN-609 da spec do 29, `tarefasDoInicio`, com a variante `tarefasDoInicioNaTransacao(tx)`; RN-585) pela orquestradora |
| `src/app/painel/cabecalho.tsx` | 25 (item "Mensagens" com contador), 26 (`MenuConta` e menu por papel) | O 28 acrescenta o campo de busca | Só acrescentar um bloco entre o menu e a direita; nova prop `busca` opcional |
| `src/app/painel/layout.tsx`, `src/app/painel/page.tsx` | 26 (T8: `requireEquipe` no layout; ramo `InicioDaRecepcao` no Início) | O layout passa a prop `busca`; a T1 reescreve o `page.tsx` com o registro | A prop `busca` só com `role === 'nutri'` até a T10b (SP-D70, teste); a T1 preserva o ramo da recepção se o 26 já estiver na `main` (o registro vale só para a nutricionista, RN-587) |
| Funções que olham o papel (`FUNCOES_COM_PAPEL`, `findPapelEmFuncoesViolations`, `findRecepcaoViolations`) | 26 PR 2 | As funções novas do 28 citam `'nutri'`/`app_current_role` | Entradas da §9.6 no rebase do PR 2 do 28, se o 26 PR 2 já estiver na `main`; senão, o Step 0 da T5b do 26 decide |
| `anamnesis_templates.finalidade` | 27 PR 1 | O grupo "Modelos" da busca listaria questionários como anamnese (link 404) | Filtro `finalidade = 'anamnese'` na fonte de anamnese (na T2, se a coluna já existir; senão o 27 acrescenta no rebase dele — avisar pela orquestradora); fonte própria de questionário na T10d |
| Catálogo da busca × telas novas | 19 (`/painel/planos/{refeicoes,listas,referencias}`; modelos `refeicoes_modelo`, `listas_substituicao`), 22 (`/painel/exames/*`, `/painel/prescricao` e `/prescricao/itens`), 23 (`/painel/agenda/{locais,solicitacoes,aniversariantes,imprimir}`) | Telas fora da busca sem ninguém notar | Guarda inversa da T2 (todo `href` do menu, de `DO_HUB` e de `CARTOES` está no catálogo ou numa exclusão justificada) e T10d completada |
| `src/app/painel/navegacao.ts` | 20 PR 2, 25, 26 | `DO_HUB` + `'/painel/site'` | Só acrescentar no fim do array |
| `src/app/painel/configuracoes/page.tsx` (`CARTOES`) | 19, 23, 26 | Cartão "Site profissional" | Só acrescentar no fim |
| `ROTAS_DA_RECEPCAO` (26) | 26 | `/painel/busca` e a API | Se o 26 entrar antes, o 28 acrescenta; se depois, o 26 acrescenta (avisar) |
| `app_enable_tenant_rls`, `recepcao_negada` | 26 | Tabelas novas negadas à recepção | Antes do PR 2 do 26: o laço dele nega. Depois: `app_enable_tenant_rls` nega. Nenhuma ação do 28 |
| `src/modules/busca/telas.ts` | 20 (Financeiro), 21 (Avaliação física), 22 (Exames), 25 (Mensagens), 26 (Relatórios, Equipe), 27 e 29 (telas novas) | Telas novas no catálogo | O 28 cria o catálogo com as telas da `main`; quem entra depois acrescenta as suas (teste de RN-590 obriga a rota existir) |
| `FONTES_DE_MODELOS` | 22 (modelos de solicitação de exames), 27 (modelos de questionário e de metas), 19 (`meal_plans` modelo, se mudar o marcador) | Modelos novos na busca | Ponto de extensão; quem entra depois acrescenta. O 19 é reconferido no rebase (o filtro `patient_id is null` dos modelos) |
| `src/modules/portal/mural-regras.ts` | 17, 23, 25, 27 (metas no Hoje?) | Item novo do mural | Só acrescentar |
| `rls-guard.ts`, `audit-guard.ts`, `test/isolamento.test.ts`, `CLAUDE.md`, `audit.ts` (`ENTIDADE_ROTULO`) | todos | Entradas novas | Só acrescentar no fim de cada bloco; no `CLAUDE.md`, ficar com a linha da `main` e reacrescentar a frase "Plano 28" |
| `exportacao-job.ts`, `lgpd.ts` | 20 PR 2, 21, 22, 23, 25, 27, 29 (DELETE das tarefas e rede `apagarTarefasDosAnonimizados`) | Seções novas do `dados.json`, passos da exclusão atendida e da anonimização, redes de segurança | Só acrescentar; o DELETE das opiniões em `atenderPedidoExclusao` vai **depois** do UPDATE para `bloqueado` (gatilho `opinioes_sem_apagar`), ao lado do de `lembretes_rotina` |
| `src/modules/ajuda/conteudo.ts`, guias | 18–27 | Guias `site`, `opinioes`, alvo `busca` | Só acrescentar; `papeis` (26) padrão `['nutri']` |
| `e2e/painel-rotas.ts`, `e2e/acessibilidade-painel.spec.ts`, `e2e/acessibilidade.spec.ts`, `scripts/e2e-seed.ts` | todos | Rotas e semente | Rebase. A semente (banco de dev reaproveitado entre execuções) **apaga a linha de `site_profissional` do `e2e-consultorio`** junto com a agenda (`scripts/e2e-seed.ts:108-121`), para os E2E da agenda em `/n/e2e-consultorio` não verem um site publicado de outra execução — antes, se a linha tiver `foto_path`, a semente chama `removerFotoDoSite` (regra 9; senão a `site_foto` fica órfã em `stored_files`); o E2E da opinião cria **um paciente novo por execução** (maior, com conta e consulta realizada) e mira a opinião desse paciente, porque `unique (tenant_id, patient_id)` e o gatilho de apagar impedem reaproveitar o anterior e as opiniões de execuções anteriores continuam em "Novas". Para o axe, a semente mantém um consultório próprio `e2e-site` (SP-D72) |
| Tarefas (29) e notas na busca | 29 | O 29 recomenda não buscar notas nem detalhes de tarefa na v1 | A v1 do 28 não busca tarefas; o 29 pode acrescentar `FONTES_DA_BUSCA` de títulos de tarefa (sem `auditRead`) se decidir |
| Numeração | 27 (520–559), 29 (600–639) | — | O 28 fica no 560–599 |

**Ordem:** PR 1 (Início por registro + busca, **sem migration**) depois do PR do 23 que mexe no Início; PR 2 (site +
opiniões, **com migration**) depois do PR do 23 que mexe na página pública, sozinho na fila de migration. Fase B
("Onde atendo", busca da recepção, cartões de 25 e 29) em tarefas finais, cada uma quando o plano dono estiver na
`main`.

---

## 14. Decisões

### 14.1 Decisões delegadas pelo dono (onda 4: "seguir as recomendações sem parar para perguntar")

| ID | Decisão | Porquê |
|---|---|---|
| SP-D1 | **O site mora em `/n/<slug>`**, sem domínio próprio nem subdomínio na v1 | Domínio por consultório exige DNS, certificado e rota no Easypanel por cliente: operação e risco sem pedido. O slug já existe e já é divulgado |
| SP-D2 | **Tabela própria `site_profissional`**, uma linha por consultório, em vez de colunas em `tenants` | `tenants` não tem RLS e é disputada (23 e 26 mexem nela); a tabela nova ganha RLS, a liberação pública só da linha publicada e a negação da recepção de graça |
| SP-D3 | **`site_profissional` em `STAFF_ONLY` + `select` do `publico` com RESTRICTIVE "só publicada"**; o portal lê a configuração das opiniões por `app_opinioes_config()` | O rascunho do site é da nutricionista; o paciente só precisa saber se pode opinar |
| SP-D4 | **O site substitui a página de hoje só quando publicado**, com o agendamento como seção | Ninguém perde a página de agendamento no deploy; a nutricionista decide quando mostrar |
| SP-D5 | **Três estilos fixos** ("Claro", "Verde", "Areia") com a cor do consultório; sem editor livre de layout | Garante AA e celular sem trabalho dela; editor livre é outro produto. Recomendação do briefing ("temas"; o nome na tela é "Estilo do site", SP-D43) |
| SP-D6 | **Só uma foto, a da nutricionista**; sem galeria nem vídeo | Galeria abre a porta para imagem de paciente e "antes e depois" (599, art. 58; 856, art. 69, §2º) |
| SP-D7 | **"Áreas de atuação"** em vez de "Especializações", com a ajuda sobre o título de especialista registrado no CRN e "Pós-graduação vai em “Formação”" | O sistema não confere título; anunciar-se especialista sem título registrado é vedado (Res. CFN 689/2021, art. 6º, §3º; 856, art. 24, §2º). O rótulo neutro evita induzir o erro |
| SP-D8 | **"Onde atendo" pela projeção do Plano 23**, só os locais com agendamento, endereço só com "Mostrar o endereço" | Reaproveita a regra de privacidade do 23 (AG-D4) sem função nova; Fase B |
| SP-D9 | **Sem formulário de contato** | Dado pessoal novo sem fluxo de resposta nem retenção; e-mail, telefone, WhatsApp e agendamento bastam |
| SP-D10 | **Sem blog** | Conteúdos do Plano 07 têm audiência e são do paciente; blog público é outro produto |
| SP-D11 | **Sem rastreamento** (analytics, pixel, cookies de terceiros) | Sem base legal nem aviso de cookies; custo zero |
| SP-D12 | **Sem imagem de compartilhamento** (Open Graph) | Exigiria URL pública fixa da foto fora do `signFileUrl` (regra 9). Backlog |
| SP-D13 | **Só opina o paciente com conta e já atendido** | Identidade e veracidade: a opinião é de quem foi atendido; o link sem conta não prova quem escreve |
| SP-D14 | **No site, "Ana S." ou "Paciente"**, escolhido pelo paciente; nunca nome completo, foto ou data exata (só mês/ano) | Sigilo (599, art. 20) e minimização; o paciente decide o quanto aparece |
| SP-D15 | **Só 18 anos ou mais, com data de nascimento** | LGPD, art. 14: a autorização de menor não é dele; sem data não há como conferir |
| SP-D16 | **Autorização de publicar gravada na própria `opinioes`** (data e versão `opiniao-publicar-1.0`), não em `consents`; a prova de cada evento vai ao `audit_log` (SP-D46) | `consents` é exceção de RLS com lista fechada de módulos (regra 1); o estado fica junto da opinião e o histórico no `audit_log`. O texto vai ao advogado (E-09) sem travar |
| SP-D17 | **Depoimento sem resultado; mostrar no site desligado por padrão**, com aviso e "Li o aviso" para ligar. O aviso **não afirma** que o Código permite: diz o que é proibido, que a dúvida foi ao CRN-3 e que a decisão e a responsabilidade são dela | As normas vedam resultado e imagem, sem falar de depoimento; a declaração da presidente do CFN não é norma; a nutricionista responde integralmente pelo que divulga (599, art. 53; 856, art. 69, caput); o detector e a aprovação reduzem o risco; P-S1 ao CRN-3 |
| SP-D18 | **A nutricionista não edita o texto nem a nota** | Depoimento alterado deixa de ser do paciente e vira publicidade enganosa (CDC, art. 37) |
| SP-D19 | **A nutricionista não apaga opinião**; só "Não publicar" | Senão a média contaria só as boas; o paciente apaga a própria |
| SP-D20 | **Gatilho de auditoria nas escritas; a lista não chama `auditRead`** | A opinião é avaliação do serviço, não prontuário (como "Quem viu" e a lista de pacientes); o histórico mostra quem criou e quem publicou |
| SP-D21 | **Sem push, e-mail ou WhatsApp pedindo opinião**; convite no mural por 14 dias e link em "Eu" | Pedir avaliação é comunicação promocional, fora do termo 1.0 (INT-01: só transacional); o mural é leitura, sem mensagem |
| SP-D22 | **Uma opinião por paciente e consultório**, alterável | Evita pedir opinião a cada consulta e inflar a média com o mesmo paciente; a alteração volta para a leitura dela |
| SP-D23 | **Média no site só com 5 notas ou mais, dos últimos 24 meses, de todas as notas** | Agregado que não identifica ninguém; honesto (não só as publicadas); recente |
| SP-D24 | **Resposta pública só com a opinião publicada**; sempre visível ao paciente no app | Resposta sem opinião no site não tem contexto; o paciente tem direito a ver o que foi dito sobre ele |
| SP-D25 | **Sem item novo no menu**: hub de Configurações, abas do site e cartão no Início; `DO_HUB` + `/painel/site` | `navegacao.ts` disputado por 20, 25 e 26; o site é configuração, e as opiniões novas aparecem no Início |
| SP-D26 | **Início por registro de cartões**, todos na transação única | Cada plano acrescenta uma linha em vez de editar a página; mantém o "achado 3" |
| SP-D27 | **Sem personalização do Início na v1** | O briefing pede "conforme o que está ligado"; preferência por usuária é coluna em `user` (Better Auth), disputada com o 26. Backlog |
| SP-D28 | **Sem cartões novos de "Exames recebidos" e "Dúvidas"** | Já têm item com contador no menu; o briefing não pede |
| SP-D29 | **O Início da recepção continua o do Plano 26** | O 26 desenhou um Início próprio (RN-514); o campo `papeis` deixa a adoção do registro para depois |
| SP-D30 | **Campo no cabeçalho (combobox) + página `/painel/busca`** | Achar em qualquer tela; a página é o caminho sem JS e o "ver todos" |
| SP-D31 | **A busca não entra no prontuário** | Resultado com dado de saúde exigiria `auditRead` por linha e exporia texto clínico numa lista sobreposta |
| SP-D32 | **Bloqueados e anonimizados fora da busca; arquivados com "Inativo"** | O bloqueio LGPD restringe o tratamento; o arquivado ainda é consultado |
| SP-D33 | **Sem índice novo na v1** | `listarPacientes` já faz a mesma busca; com até 3.000 pacientes a varredura cabe no p95; a carga decide (índice trigram de `app_unaccent(lower(nome))` fica pronto no backlog) |
| SP-D34 | **Sugestão sem e-mail, telefone ou idade** | A lista aparece por cima da tela, inclusive diante do paciente no consultório |
| SP-D35 | **Telas por catálogo em código**, com teste de que a rota existe | Rótulos e sinônimos em pt-BR não saem da árvore de rotas; o teste impede link morto |
| SP-D36 | **Recepção: só pacientes e telas dela** | As tabelas de conteúdo e modelos são negadas a ela (26, RN-505); o destino é o cadastro dela |
| SP-D37 | **Dois PRs**: PR 1 Início + busca (sem migration), PR 2 site + opiniões (com migration) | Separa o que não espera fila de migration; reduz o tamanho de cada revisão |
| SP-D38 | **Retirar a autorização mantém a nota na média** (informado na tela e na confirmação); apagar tira | A média é anônima e honesta; quem quer sair de tudo apaga |
| SP-D39 | **A exclusão atendida apaga as opiniões na hora** (depois do bloqueio, na mesma transação); a anonimização e a rede de segurança apagam o que sobrar | A opinião não é prontuário e não tem a guarda da Res. CFN 594/2017; a LGPD manda eliminar (arts. 16 e 18, VI); a v0.1 deixava a opinião guardada 20 anos depois do pedido (revisões normas I4 e rls I6) |
| SP-D40 | **Só o titular com acesso ao portal aparece no site e na média** (`ativo`, não anonimizado, com conta); o arquivado e quem perdeu a conta saem do site e da média (a linha fica) | Pela RN-08 o arquivado não entra no portal: sem acesso, ele não retiraria a autorização nem apagaria, e a opinião ficaria publicada sem caminho de revogação (LGPD, art. 8º, § 5º). Substitui a v0.1 ("arquivado continua podendo opinar e aparecer") |
| SP-D41 | **Retirar a autorização, alterar e apagar valem sempre** para quem tem opinião e entra no portal, seja qual for o pedido ligado ou a elegibilidade; só a opinião nova depende deles | Revogação sem portão de configuração (LGPD, art. 8º, § 5º); a nutricionista desligar o pedido não pode prender a opinião publicada |
| SP-D42 | **Duas listas de sinais**: `sinaisDeResultado` (textos da nutricionista, recusa) e `sinaisNaOpiniao` (opinião do paciente: mais exames, composição corporal e diagnósticos sem número; só tira do site) | A 856, art. 69, §2º, cita exames e composição corporal sem exigir número, e opinião com diagnóstico expõe dado de saúde; uma lista larga no texto da nutricionista recusaria o que ela pode divulgar (técnicas e métodos: 599, art. 54) |
| SP-D43 | **"Estilo do site"** (atributo `data-estilo-site`), não "Tema"; a página pública segue o aparelho e a prévia segue o tema do painel | "Tema" já é claro/escuro/sistema da usuária (`TEMAS`, `data-tema`); dois "Tema" com "Claro" na mesma área confundem; o escuro do projeto vem de `data-tema`, não só do `prefers-color-scheme` |
| SP-D44 | **A autorização diz que é à parte do termo do app** e informa site público, buscadores, resposta da nutricionista e cópia por terceiros; a frase da média aparece para todos | O termo 1.0 promete que os dados não vão para publicidade: o consentimento próprio, específico e destacado (LGPD, art. 11, I) não pode parecer contradizê-lo; finalidades determinadas (art. 8º, §4º) e informação clara (art. 9º) |
| SP-D45 | **"Publicar site" salva e publica na mesma ação**; "Ver prévia" abre em nova aba e a tela diz que a prévia mostra o que está salvo | Quem edita e toca em "Publicar" perderia o que digitou; ameaçava o CS-560 |
| SP-D46 | **Prova do consentimento e da moderação no `audit_log`**, por gatilho (`opinioes_eventos`), com entidades próprias e a versão no `entidade_id` | A linha guarda só o estado atual (retirada zera, reautorização sobrescreve, apagar leva a linha); o ônus da prova é do controlador (LGPD, art. 8º, § 2º). No banco, nenhum caminho do código esquece o evento; uma tabela própria só de inclusão pediria mudanças no harness do isolamento sem ganho (descarte da opção 1, §17) |
| SP-D47 | **Ações da nutricionista conferem a `versao` da opinião sob `FOR UPDATE`** e recalculam os sinais sobre a linha travada | Sem isso, "Publicar" depois de o paciente trocar o texto publicaria uma versão nunca lida, talvez com resultado. `updated_at` do JS (ms) × `timestamptz` (µs) não serve de versão |
| SP-D48 | **`opinioes_sem_apagar` por estado do titular**: a `nutri` só com titular `bloqueado`, o `worker` só com `bloqueado` ou anonimizado | O papel `worker` também roda no processo web; molde 0120 (lembretes) e 0125 (cadastro) |
| SP-D49 | **Chaves das opiniões no topo da tela, com "Salvar configuração"**, e vazios diferentes para pedido desligado e lista vazia | Com tudo desligado por padrão, a nutricionista abria a tela e não achava como ligar; salvar ao marcar muda o contexto sem aviso (WCAG 3.2.2) |
| SP-D50 | **RESTRICTIVE `site_so_publicado_ao_publico`, fora do prefixo `publico%`**, sem mudar `findPublicoViolations` | A guarda recusaria `publico_site_publicado`; o 23 resolveu igual (AG-D64) e o `rls-guard.ts` é disputado; a política é provada por teste próprio |
| SP-D51 | **O gatilho decide o papel antes de ler outra tabela**, deixando a RLS recusar tenant, paciente e papéis alheios; no isolamento, `opinioes` é semeada pelo dono e fica fora de `COM_MAE` | Os testes genéricos do isolamento esperam a mensagem da RLS da própria tabela; a sessão de paciente exigiria site, idade e atendimento de cada paciente da semente; `COM_MAE` tornaria os negativos vácuos |
| SP-D52 | **Atalho da busca só Ctrl+K / Cmd+K** | Atalho de uma tecla (`/`) precisa poder ser desligado (WCAG 2.1.4) |

### 14.2 Pendências externas ★ (não travam a v1)

| ID | Pendência | Quem | Efeito |
|---|---|---|---|
| P-S1 | Consulta ao **CRN-3**, em cinco perguntas fechadas: (1) a opinião ou depoimento do paciente que fala de bem-estar, sem número nem exame ("tenho mais disposição"), é "impacto do cuidado nutricional" (856, art. 69, §1º) ou "resultado" (art. 69, §2º)? (2) O §2º vale fora da "divulgação de técnicas, métodos e protocolos", por exemplo no site de apresentação? (3) A média de notas de 1 a 5 no site é permitida? (4) A resposta pública da nutricionista à opinião é permitida? (5) Até 22/01/2027, sob a 599 (que veda só a imagem corporal, art. 58), o depoimento escrito é permitido? | Dono (junto das perguntas já abertas do 20 e do 23); entram em `pendencias-consulta-crn3.md` da memória do `normas-cfn-lgpd` | Se (1) ou (2) não couberem: "Mostrar opiniões no site" sai da tela; as opiniões ficam só no painel. Se (3) não couber: a média sai do site. Se (4) não couber: a resposta fica só no app |
| P-S2 | **Advogado (E-09)**: texto da autorização de publicar e aviso do site; a autorização à parte basta ou é preciso um termo 1.1 (o 1.0 diz que os dados não vão para publicidade)? Qual a base legal da opinião não publicada (fora das finalidades do termo, que fala do acompanhamento, da agenda e do app)? Prazo de retenção da opinião depois do fim do acompanhamento (LGPD, art. 15)? O próximo termo cita as opiniões em "Algumas coisas saem logo"? | Dono, pacote E-09 (registrar em `../.sessoes/pacote-advogado-e09.md`, fora do repositório; a `pendencias-consulta-crn3.md` fica só com a P-S1) | Versão `opiniao-publicar-1.1` se mudar; quem autorizou na 1.0 continua valendo; o termo 1.1 vai pela orquestradora, um texto legal por vez |
| P-S3 | Texto oficial da Res. CFN 856/2026 no DOU (arts. 24, 68 e 69), o número e o alcance da resolução que mexeu na vacância (858 ou "156", "revogada" ou "prorrogada") e o que vigorar em 23/01/2027 | `normas-cfn-lgpd` em dezembro (item no backlog, aberto na T11) | Ajuste de textos e das listas do detector |
| P-S4 | **Debby**: textos (inclusive os dos guias, §6.2), estilos e a tabela de casos das duas listas do detector | Dono (item no backlog, aberto na T11; a conferência do CS-560 no runbook) | Rascunho até a conferência |
| P-S5 | ~~Número da resolução do CFN sobre o título de especialista~~ **Fechada** na revisão: Res. CFN 689/2021, art. 6º, §3º, e 856, art. 24, §2º (§10). A ajuda não cita número | — | — |
| P-S6 | **Futuro** (loja F4-01, indicação de produto no site): a 856, art. 24, caput, exige declarar conflitos de interesse "em meios físicos ou virtuais" | Quem fizer a F4-01 | Nada a mudar na v1 |

### 14.3 Decisões do plano (SP-D53 a SP-D77)

Nasceram na escrita e na revisão do plano (`docs/superpowers/plans/2026-11-17-nutridebby-28-site-opinioes-painel.md`) e foram para esta spec no fechamento (T11, P28-11). Continuam a numeração da §14.1. Onde o código divergiu do plano, vale o código e a divergência está nos capítulos do manual técnico (README, "Site, opiniões, Início e busca").

| ID | Decisão | Porquê |
|---|---|---|
| SP-D53 | **O código do 28 roda na sessão (a, b ou c) que a orquestradora designar**; o worktree `../nutridebby-28` é só de documento e sai antes, com OK do dono | O git não deixa o mesmo branch em dois worktrees, e porta e banco são os da sessão (§3) |
| SP-D54 | **Bloco de IP do E2E `10.9.28.100`–`.139`** (`.100`–`.104` busca, `.110`–`.129` site e opiniões, `.130`–`.139` Fase B) | Regra da orquestradora (sufixo = número do plano); o `10.9.28.26` já é do Plano 14B-1 |
| SP-D55 | **PR 1 sem migration**, fora da fila de migrations; vai depois do 23 PR 3, ou antes se a orquestradora inverter (o 23 acrescenta duas linhas do registro) | O registro de cartões e a busca não dependem de banco novo; segurar o PR 1 atrás da fila não reduz risco |
| SP-D56 | **Fase B fatiada** (T10a–T10d), cada fatia um PR pequeno quando o dono estiver na `main` | Os donos (23, 25, 26, 29) entram em momentos diferentes; nenhuma fatia espera as outras |
| SP-D57 | **Peças `SECURITY DEFINER` provadas num `describe` novo no fim de `src/db/migrate-owner.test.ts`** | Único cluster com dono `NOBYPASSRLS`, como em produção; com o superusuário dos outros testes passariam sem provar nada (molde AG-D54) |
| SP-D58 | **T4 em três subtarefas (4a schema/RLS, 4b gatilhos, 4c funções), um PR só** | Revisão do `revisor-rls` por peça, sem PR de banco sem uso |
| SP-D59 | **Runbook `docs/operacao/site-opinioes.md` desde a T4**, com "Volta atrás" por PR | A imagem anterior ignora o site e não apaga opiniões; documentar que voltar é seguro e que a rede limpa depois |
| SP-D60 | **A leitura da própria opinião pelo paciente chama `auditRead`** (entidade `opinioes`); a lista e as estatísticas do painel não | O portal lê dado do titular como as outras telas do portal (regra 8); a exceção do painel (RN-598) é a da avaliação do serviço em lista, escrita na regra 8 |
| SP-D61 | **`SEMEADA_PELO_DONO` fica logo depois de `PAPEL_DA_FABRICA`** em `test/isolamento.test.ts` | Arquivo disputado: posição fixa facilita o rebase dos outros planos |
| SP-D62 | **O Início mantém o `auditarDiarioUmaVezNoDia` da "Próxima consulta"**; só os cartões novos ficam sem `auditRead`, e o teste confere a linha `diario` de hoje e mais nenhuma | A contagem do diário de um paciente nomeado é leitura de saúde (regra 8; decisão do dono de 04/10/2026); "nenhum `audit_log`" levaria a apagá-la (revisão rls I1) |
| SP-D63 | **Eventos das opiniões com `patient_id = NEW.patient_id`**; no Histórico, ação própria em `rotuloDaAcao` ("Autorizou publicar", "Retirou a autorização", "Publicou no site", "Não publicou") e entidade "Opiniões sobre o atendimento"; o `alterar` do mesmo UPDATE continua visível; a retirada grava só "retirou" | Sem `patient_id`, a `patient_isolation` recusa o evento do paciente e o da nutricionista some do Histórico; sem rótulo, aparece "Criou"; o `audit_log` não tem id de transação para esconder o `alterar` com segurança (revisão rls I2; completude 7) |
| SP-D64 | **CHECKs de `stored_files` por DROP/ADD na gerada, sem `NOT VALID`/`VALIDATE`** | O migrador roda tudo numa transação; o `DROP CONSTRAINT` já pega ACCESS EXCLUSIVE até o commit (revisão rls M1) |
| SP-D65 | **A foto pode chegar antes do primeiro "Salvar"**: o `antesDaReserva` cria a linha (`on conflict do nothing`) e a trava (`for update`) | Dois envios ao mesmo tempo sem linha deixariam um `stored_files` órfão contado na cota; exigir salvar antes é atrito sem ganho (revisão rls M2) |
| SP-D66 | **`nome_no_site` sobe a `versao`** como nota, comentário e "mostrar como" | Senão o "Aparece como" de uma opinião publicada mudaria sem nova leitura (SP-D47; revisão rls M3) |
| SP-D67 | **A versão da autorização vem do formulário e é comparada na transação**; o banco aceita só o formato `opiniao-publicar-{n}.{n}` | Um deploy entre a tela e o envio gravaria uma versão que o paciente não leu (molde 14A T6); fixar a versão no gatilho pediria migration a cada texto (revisão rls M4, em parte) |
| SP-D68 | **Reautorizar volta a "Novas" e anula a moderação**, mesmo depois de um "Não publicar" | O CHECK exige moderação nula com `nova`; a autorização nova é um consentimento novo e pede nova decisão (revisão rls M5) |
| SP-D69 | **Busca de modelos:** sugestão da IA não aprovada aparece com " · Sugestão da IA — revise"; anamnese só `finalidade = 'anamnese'` com o 27; questionário em fonte própria (T10d) | A lista de modelos mostra a sugestão com a mesma marca e abre o editor dela; sem o filtro, o questionário levaria a um 404 (completude 3 e 15) |
| SP-D70 | **Campo de busca só para a `nutri` até a T10b**, e a T1 preserva o Início da recepção do 26 | Com o layout do 26 (`requireEquipe`), a recepção veria um campo que dá 403 (completude 2) |
| SP-D71 | **Guarda inversa do catálogo** (menu, `DO_HUB`, `CARTOES` no catálogo ou em `FORA_DA_BUSCA` com motivo); as abas ficam à mão | O teste da RN-590 só pega link morto, não tela esquecida; as abas não têm fonte comum (completude 4, em parte) |
| SP-D72 | **Consultório E2E `e2e-site`** semeado pelas sessões de cada papel, com o site publicado e um paciente por estado do portal; o E2E das opiniões roda nele; o `e2e-consultorio` fica sem site, com a foto removida por `removerFotoDoSite` | O axe pede o site nos três estilos e os estados da §7.4, e o `agenda.spec.ts` da mesma rodada precisa da página de agendamento sem site; regra 9 na semente (completude 5; revisão rls M11) |
| SP-D73 | **T6 em T6a (formulário em tokens) e T6b (página, estilos, prévia); T9 em T9a (LGPD do titular) e T9b (site e fechamento do PR 2)** | O formulário mexe no fluxo do 23; a T9 juntava seis frentes com revisores diferentes (completude 17 e 18) |
| SP-D74 | **"Onde atendo" filtra `agendamento_online` no módulo**; local online como "{nome} · Online", sem cidade nem endereço | A projeção do 23 devolve todos os locais ativos (AG-D62); o local online não tem cidade (completude 21) |
| SP-D75 | **Cada PR e cada fatia fecham com a Central de Ajuda e o manual do usuário do que vai a produção** (proposta em `../.sessoes/`) | O PR 1 vai a produção bem antes da T11; a busca não pode ficar sem artigo (completude 24) |
| SP-D76 | **As funções de projeção conferem `tenants.status = 'ativa'`** | Defesa a mais: a página já filtra antes (revisão rls M9) |
| SP-D77 | **O cartão "Opiniões novas" não lê `site_profissional`** (`aparece` sempre verdadeiro; `RecursosLigados` sem chave das opiniões) | A RN-584 manda mostrar com o pedido ligado ou não; a leitura não teria uso (completude 27) |

**Notas do fechamento (T11).** SP-D54: o `e2e/busca.spec.ts` usa `10.9.28.60`, fora do bloco (os de site e opiniões seguem o bloco, `.110`–`.119`). SP-D61: não nasceu a lista `SEMEADA_PELO_DONO`; `opinioes` entrou como `'dono'` no próprio `PAPEL_DA_FABRICA` de `test/isolamento.test.ts`. SP-D53 e SP-D55: cumpridas (o código rodou em sessão de código, o PR 1 sem migration). SP-D75: a Central de Ajuda e o manual do usuário ficam fora do repositório; a proposta em texto claro está em `docs/manual-usuario/`.

## 15. Pontos para o plano (PM)

| ID | Tarefa | Conteúdo |
|---|---|---|
| PM-S1 | **T1 — Registro de cartões do Início (PR 1)** | `src/modules/inicio/cartoes.ts`, `MAPA_DE_CARTOES`, `lerInicio` com `lerCartoesDoInicio`; migração dos cartões de hoje sem mudança visual (teste de snapshot dos textos, ids e `data-guia` de hoje; ordem de hoje); condição do "Diários para ver" no `ler`; exceção do `cores.test.ts`; os cartões do 23 se ele já estiver na `main` |
| PM-S2 | **T2 — Busca: módulo e API (PR 1)** | `buscar` (pacientes, telas, conteúdos, modelos), `TELAS_DO_PAINEL` com teste de rotas, `FONTES_DE_MODELOS`, `GET /api/painel/busca` (no-store, chaves fechadas), testes de isolamento, de `audit_log` vazio e de log sem o termo |
| PM-S3 | **T3 — Busca: cabeçalho e página (PR 1)** | Combobox ARIA 1.2, atalhos, espera e cancelamento, versão do celular, `/painel/busca`; axe; E2E pelo teclado |
| PM-S4 | **T4 — Banco (PR 2)** | Gerada + custom `rls_site_opinioes` (§9); gatilhos e funções com testes por papel; listas da §9.6; fábricas (`site_profissional` com `on conflict`); `CLAUDE.md` regras 2, 8 e 9 |
| PM-S5 | **T5 — Editor do site (PR 2)** | `site.ts`, `textos.ts` (`sinaisDeResultado` com a tabela de casos), `/painel/site`, abas, cartão do hub, `DO_HUB`; foto (`foto.ts`, rota da API) |
| PM-S6 | **T6 — Página pública e prévia (PR 2)** | `carregarSitePublico` (chaves fechadas), componente do site com os três estilos, estados da RN-570, metadados, `/painel/site/previa`; axe nos três estilos, claro e escuro; 320 px |
| PM-S7 | **T7 — Opinião no portal (PR 2)** | `/p/opiniao`, elegibilidade, autorização, "Mostrar como", alterar, retirar, apagar; item do mural e link em "Eu" |
| PM-S8 | **T8 — Opiniões no painel (PR 2)** | Lista, filtros, publicar, não publicar, responder, estatísticas (texto + barras `aria-hidden`), chaves com "Li o aviso"; cartão "Opiniões novas" |
| PM-S9 | **T9 — Opiniões no site e titular (PR 2)** | Seção do site com `app_opinioes_resumo`/`app_opinioes_publicadas`; `dados.json`, anonimização, bloqueio; guarda da IA (RN-597) |
| PM-S10 | **T10 — Fase B** | "Onde atendo" (23), busca da recepção (26), cartões "Mensagens" (25) e "Tarefas de hoje" (29), telas novas no catálogo — cada item só com o plano dono na `main` |
| PM-S11 | **T11 — Fechamento** | E2E (CS-560, CS-561), carga (CS-564, CS-565), manual técnico (caps. 02 e 05), manual do usuário (Docs), Central de Ajuda, guias `site` e `opinioes`, alvo `busca`; pacote E-09 e P-S1 registrados; runbook com a conferência da Debby |

## 16. Referências

- Res. CFN 599/2018, arts. 20 e 53 a 58: https://cfn.org.br/wp-content/uploads/resolucoes/Res_599_2018.html (conferida em 17/11/2026; a palavra "depoimento" não aparece no texto).
- Res. CFN 856/2026, arts. 22, 23, 37, 38, 68 e 69 (compilação **não oficial**): https://www.legisweb.com.br/legislacao/?id=494878 (17/11/2026); vigência em 23/01/2027 pela Res. CFN 858/2026 (spec da IA, F9).
- Entrevista da presidente do CFN sobre o 856 (depoimento × "antes e depois"): https://agorarn.com.br/ultimas/conselho-federal-de-nutricao-amplia-restricoes-sobre-divulgacao-de-resultados/ (17/11/2026; declaração, não norma).
- LGPD (Lei 13.709/2018), arts. 5º, 6º, 7º, 8º, 11, 12, 14 e 18; CDC (Lei 8.078/1990), art. 37.
- WAI-ARIA Authoring Practices 1.2, padrão Combobox.
- Specs dos Planos 18, 23 (`nutridebby-23`), 25 (`nutridebby-25`) e 26 (`nutridebby-26`); `docs/operacao/sessoes-paralelas.md` §§5 e 6.

PM-S1 a PM-S11 viraram as tarefas T1 a T11 do plano (`docs/superpowers/plans/2026-11-17-nutridebby-28-site-opinioes-painel.md`); na revisão do plano, a T6 e a T9 foram divididas em a/b (SP-D73).

## 17. Registro da revisão por lentes (17/11/2026, v0.2)

Revisões do `revisor-rls`, do `normas-cfn-lgpd` e do `revisor-interface` sobre a v0.1, conferidas no código do
worktree `nutridebby-28` (`main` 07756c4) antes de aplicar. Nenhum Critical do `revisor-rls` nem do
`revisor-interface`; um Critical do `normas-cfn-lgpd` (C1). O crítico de completude fica para a revisão do plano.

### 17.1 Aplicados

| Lente | Achado | Conferido em | Onde entrou |
|---|---|---|---|
| normas | C1 — o aviso ao ligar "Mostrar opiniões no site" afirmava uma permissão que nenhuma norma dá | Textos da 599 e da 856 (§10) | US-564, §6.2, SP-D17 |
| rls | I1 — `publico_site_publicado` quebra `findPublicoViolations`; o teste do `publico` exige linha visível | `rls-guard.ts:152-176`; `isolamento.test.ts:474` | §9.1 (nome `site_so_publicado_ao_publico`, fábrica com `publicado_em`), SP-D50 |
| rls | I2 — gatilho × harness do isolamento (semeadura `nutri`, ordem alfabética, `violaRlsDe`, `COM_MAE` vácuo, "contexto vazio" × "só paciente") | `isolamento.test.ts:187,309-315,358-383` | §9.2 (papel antes de ler, `RETURN NEW`, `NOT FOUND` = recusa, `SEMEADA_PELO_DONO`), SP-D51 |
| rls | I3 — o arquivado não entra no portal (RN-08) e ficaria publicado sem caminho de retirada; link em "Eu" escondido por config | `vinculos.ts:10` | RN-574, RN-578, §4.1, §9.3, SP-D40 reescrita, SP-D41 |
| rls | I4 — a prova do consentimento some (o `audit_log` não copia conteúdo; retirada zera, reautorização sobrescreve) | `drizzle/0007_auditoria_funcoes.sql:7-8` | RN-576, gatilho `opinioes_eventos` (§9.2), SP-D46 (opção 2, por gatilho) |
| rls | I5 — corrida "Publicar" × paciente alterando | gatilho da v0.1 | coluna `versao`, RN-579, US-567, SP-D47 |
| rls | I6 — `worker` livre no gatilho; opinião guardada com o titular bloqueado; sem rede de segurança | `0125:35-47`, `0120`, `lgpd.ts:186-212,647` | RN-580, §9.2, US-569, US-574, SP-D39, SP-D48 |
| normas | I1 — o termo 1.0 promete que os dados não vão para publicidade | `termo-paciente-textos.ts` | C-566, §6.2 (primeira frase da autorização), P-S2, SP-D44 |
| normas | I2 — a autorização não informava resposta pública, buscadores, cópia; a frase da média só aparecia a quem marcava | §6.2 da v0.1 | §6.2, US-565, RN-576, SP-D44 |
| normas | I3 — detector aquém da 856, art. 69, §2º, e misturando usos | — | RN-566, RN-575, RN-581, SP-D42 |
| normas | I4 — opinião guardada 20 anos depois do pedido de exclusão | `lgpd.ts` (`atenderPedidoExclusao`, `anonimizarVencidos`) | = rls I6 |
| normas | I5 — P-S5 já tem resposta (689/2021; 856, art. 24, §2º) | FAQ e texto do CFN | RN-563, §6.2, §10, SP-D7, P-S5 fechada |
| normas | I6 — P-S1 larga demais | — | P-S1 com cinco perguntas; §10 (art. 69, §1º) |
| normas | M1, M2, M3, M4, M5, M6, M7 | — | §10 (cabeçalho e linhas), RN-569, US-569 e §6.2 (aviso do site), P-S2, P-S3, P-S6 |
| interface | I1 — "Tema" colide com o tema do painel; `/n` sem `data-tema`; `cores.test.ts` não varre `src/app/n` | `preferencias-tipos.ts`, `globals.css:10-13`, `cores.test.ts:7` | RN-567, §9.1 (`estilo`), §7.2, SP-D43 |
| interface | I2 — `AgendarForm` com cor fixa | `agendar-form.tsx:51,119,121,126,132` | RN-570, §13 |
| interface | I3 — "Próxima semana" volta ao topo; `h2` do formulário no mesmo nível | `agendar-form.tsx:149,164,173` | RN-570, US-563, §7.2 |
| interface | I4 — Salvar × Publicar × Prévia | — | US-562, RN-569, §7.1, SP-D45 |
| interface | I5 — listas sem acessibilidade; foto dentro do `<form>` | — | RN-563, RN-568, US-560, §7.1 |
| interface | I6 — `?ok=` sem região viva, foco e limpeza | `ia-nutri-secao.tsx:73` | §7.1, §7.3, US-567 |
| interface | I7 — chaves sem "Salvar" e no fim da tela; vazio igual | — | US-564, §6.2, §7.3, SP-D49 |
| interface | I8 — "No site" e a caixa de autorização podiam afirmar o falso | — | `app_opinioes_config()` (§9.3), RN-576, US-565, US-567, §6.2 |
| interface | I9 — texto da autorização só depois de marcar | — | §6.2, §7.4, RN-576 |
| interface | I10 — erros do portal, valores perdidos, `nome_profissional` nulo | — | US-565, RN-575, §6.2 |
| interface | I11 — `/p/opiniao` fora da navegação, do axe e do teste de seções | `src/app/p/navegacao.ts:8-14` | §4.1, RNF-561, §7.4 |
| interface | I12 — item do mural fora das regras (união fechada, janela de 7 dias, imperativo, sem "Agora não") | `mural-regras.ts:14,57,83-91` | RN-578, §4.2 |
| interface | I13 — registro de cartões × ids, `data-guia`, ordem e `cores.test.ts` | `src/app/painel/page.tsx:46-181` | §4.3, RN-584, US-570, PM-S1 |
| interface | I14 — manual guiado incompleto (`guiaDaRota`, versões, `TSX_FORA`, `painel-rotas`) | `conteudo.ts:20,347,428`; `conteudo.test.ts:13` | §6.2 (bloco do manual guiado), §4.1 |
| interface | I15 — busca sem carregando, erro e vazio anunciado; atalho `/` | — | US-571, RN-594, RN-595, §6.2, SP-D52 |
| interface | I16 — HEIC prometido sem decodificador | `capa.ts:8,15` | RN-568, US-561, §6.2 |
| interface | I17 — texto livre sem quebra | — | RN-562, US-563 |
| rls | Minors 1, 3, 4, 5, 6, 7, 8, 9, 10, 12 | `pacientes.ts:299-301`, `e2e-seed.ts:108-121` | §9.2 (datas), §9.3 (prévia), RN-598 (regra 8), RN-579 (reautorização volta a `nova`), RN-585 (variantes `tx`), §13 (semente), RN-588, RN-592, §9.4 (`NOT VALID`), RN-584 |
| interface | Minors (estados, plurais, selo "Nova", confirmações, título da busca, "abre em nova aba", `min-h-11`, "Atualizar a lista", cópia, `scroll-padding`, prévia sem formulário, "opiniões" × "avaliações", partículas no nome, distribuição falada) | — | US-560, US-562, US-566, US-567, US-568, US-569, RN-577, §6.2, §7 |

### 17.2 Descartados ou aplicados em parte

| Lente | Achado | Decisão | Por quê |
|---|---|---|---|
| rls | I1, parte "estender `findPublicoViolations` com `restricao` em `PUBLICO_LIBERADO`" | Descartada | O 23 já resolveu o mesmo caso só com o nome fora do prefixo (AG-D64) e deixou o `rls-guard.ts` (arquivo disputado por todos os planos) sem mudança; a RESTRICTIVE do 28 é provada por teste próprio, que confere a política em `pg_policies` e o efeito. Fica no backlog se um terceiro plano precisar do mesmo par |
| rls | I2, opção "estender `PAPEL_DA_FABRICA` para aceitar `paciente`" | Descartada em favor da outra opção do próprio achado (semear pelo dono) | A sessão de paciente exigiria, para cada paciente de `PAC`, site com o pedido ligado (a fábrica de `site_profissional` roda depois, em ordem alfabética), data de nascimento e consulta realizada; o dono (contexto vazio) passa pelo gatilho sem mudar a semente dos outros |
| rls | I4, opção 1 (tabela própria só de inclusão, molde `ia_nutri_consentimentos`) | Descartada em favor da opção 2, gravada por gatilho em vez do módulo | Uma tabela nova com tenant pede fábrica, `SO_INSERE`, `AUDIT_EXCEPTIONS` e RLS própria; o `audit_log` já é só de inclusão, guarda ator e `clock_timestamp()`, e o gatilho garante o evento em todo caminho, com a versão no `entidade_id` |
| rls | Minor 2 — gatilho calcular as iniciais de `patients`/`patient_cadastro` | Em parte | O gatilho força "Paciente" no `anonimo` e o CHECK limita o tamanho; as iniciais continuam calculadas pelo módulo (a nutricionista vê "Aparece como" antes de publicar e não publica texto estranho). Calcular no gatilho duplicaria a regra do nome exibido (Plano 18 D7) em SQL |
| rls | Minor 11 — média × total revela a nota não publicada | Descartado (aceito como risco, R-573) | A nota revelada não tem nome no site nem data; o agregado só aparece com 5 ou mais. O `normas-cfn-lgpd` não levantou o ponto |
| interface | I1, "prévia ignora o tema do painel" | Decidido o contrário | A prévia fica dentro do layout do painel e segue o tema da usuária; o site público segue o aparelho. Os tokens de cada estilo valem nos dois modos (SP-D43) |
| interface | I15, "`/` só com foco no cabeçalho" | Descartado | Mais simples e sem ambiguidade: só Ctrl+K / Cmd+K (SP-D52) |
| interface | I16, "acrescentar o decodificador HEIC" | Descartado | Dependência nova (libheif) no processo web, sem pedido; a mensagem orienta o iPhone a gravar em JPG |
| interface | Minor "guia `portal-novidades` muda?" | Decidido: não muda | Guia do portal estático; o link depende de a nutricionista ligar a função |

### 17.3 Revisão do plano (17/11/2026, v0.3)

Revisões do `revisor-rls` e do crítico de completude sobre o plano e a spec v0.2, conferidas no código do worktree
`nutridebby-28` (`main` 07756c4) e nos planos e specs dos Planos 19, 22, 23, 26, 27 e 29 antes de aplicar. Nenhum
Critical. As decisões novas (SP-D62 a SP-D77) estão no plano ("Decisões novas") e entraram na §14.3 no fechamento (T11).

**Aplicados**

| Lente | Achado | Conferido em | Onde entrou |
|---|---|---|---|
| rls | I1 — o teste "nenhum `audit_log` na abertura" do Início apagaria a leitura auditada do diário | `inicio.ts:60,73-80` | RN-586, SP-D62, plano T1 |
| rls | I2 — eventos sem `patient_id` (a `patient_isolation` do `audit_log` recusa o da sessão de paciente; o da nutricionista some do Histórico); "Criou" na tela; retirada gravando também "não publicou" | `0000:41-50`, `0007:52`, `audit.ts:112-150` | RN-576, RN-598, §6.2, §9.2, SP-D63, plano T4b |
| rls | M1 — `NOT VALID`/`VALIDATE` em migrations separadas não aliviam (migrador numa transação só) | `drizzle-orm/pg-core/dialect.js` (`session.transaction`) | §9.4, §9.5, SP-D64 |
| rls | M2 — foto antes do primeiro "Salvar" sem linha para travar | `conteudo/arquivos.ts:43-48` | RN-561, SP-D65, plano T5 |
| rls | M3 — `nome_no_site` mudando sem `versao + 1` | — | RN-577, RN-579, §9.2, SP-D66 |
| rls | M5 — reautorização sem anular a moderação (o CHECK recusaria) | CHECK `(situacao = 'nova') = (moderada_em is null)` | RN-579, §9.2, SP-D68 |
| rls | M6, M7 — leituras do portal e prévia sem `auditRead` escritas | — | RN-598, §9.6 |
| rls | M8 — `nutri` movendo `patient_id` no próprio tenant; comentário de `IMUTAVEIS` | `isolamento.test.ts:418,437` | §9.2, plano T4b |
| rls | M9 — funções de projeção sem `tenants.status` | — | §9.3, SP-D76 |
| rls | M10 — `nomeNaOpiniao` acima de 40 | — | RN-577 |
| rls | M11 — E2E sobre opiniões antigas; `site_foto` órfã na semente | `e2e-seed.ts:130` | §13, SP-D72, plano T4c e T9b |
| rls | M12 — ordem da busca × ordem da lista | — | plano T2 (compara conjuntos) |
| completude | 1 — `FUNCOES_COM_PAPEL` do 26 quebraria o CI | plano do 26, T5b | §9.6, §13, plano T4 |
| completude | 2 — recepção veria o campo de busca; T1 sem o ramo do 26 | plano do 26, T8 | RN-596, §13, SP-D70, plano T1 e T3 |
| completude | 3 — questionários do 27 como "Modelo de anamnese" | spec do 27, RN-520 | §4.5, RN-591, §13, SP-D69, plano T2 e T10d |
| completude | 4 — catálogo da busca sem guarda; T10d esquecendo telas do 19, 22 e 23 | planos do 19, 22 e 23 | §13, SP-D71, plano T2 e T10d |
| completude | 5 — sem dados para o E2E e o axe | `scripts/e2e-seed.ts` | SP-D72, plano T4c e T9b |
| completude | 6 — guias sem texto | `conteudo.ts` | §6.2 (textos dos guias) |
| completude | 7 — opiniões no Histórico | `historico-acessos.tsx:35-36` | RN-598, §6.2, SP-D63 |
| completude | 8 a 16 — regras sem teste (RN-573, RN-565, RN-581, RN-563, RN-560, regra 3, RNF-560, IA não aprovada, RN-578, RN-577, RN-582) | — | plano T5 a T9b, T11; SP-D69 |
| completude | 17, 18 — T9 e T6 grandes demais | — | plano T6a/T6b e T9a/T9b (SP-D73) |
| completude | 21, 22 — "Onde atendo" com local online; CS-560 sem a T10a | spec do 23, §9.1 e RN-410a | RN-572, SP-D74, plano T10a e T11 |
| completude | 23, 24, 25 — manuais (caps. 01, 03, 04, 06, 07), Central de Ajuda no PR 1, artigo do paciente, P-S2 no pacote E-09, P-S3/P-S4 no backlog, tabela "Textos de interface" | `docs/manual-tecnico/`, `../.sessoes/pacote-advogado-e09.md` | §2.1 SP-11, §14.2, SP-D75, plano T3, T9b, T10b, T11 |
| completude | 26, 27 — SP-09 com o atalho `/`; leitura de `opinioes_ativas` sem uso | — | §2.1, §4.2, RN-584, SP-D77 |

**Descartados ou aplicados em parte**

| Lente | Achado | Decisão | Por quê |
|---|---|---|---|
| rls | M4 — "o gatilho só aceita a versão vigente" | Em parte (SP-D67) | O módulo compara a versão exibida com a vigente na transação (é o que fecha o defeito); o banco aceita só o formato `opiniao-publicar-{n}.{n}`. Fixar a versão no gatilho obrigaria uma migration a cada texto novo (P-S2 pode trazer a 1.1) só para repetir a conferência do módulo |
| completude | 4 — guarda inversa "e das abas" | Em parte (SP-D71) | Menu, `DO_HUB` e `CARTOES` têm fonte única; as abas são arrays locais em cada tela, sem fonte comum para a guarda ler. Entram à mão no catálogo, e a T10d confere as de cada plano |
| completude | 7 — esconder o `alterar` de `opinioes` que acompanha o evento | Descartado (SP-D63) | O `audit_log` não guarda id de transação para casar as duas linhas; um critério por janela de tempo (molde P15-02a) é frágil, e o `alterar` também registra mudança de nota, comentário e resposta. O projeto falha para o lado de mostrar |
| completude | 20 — variantes `(tx)` do 25 e do 29 | Fica com a orquestradora | A spec e o plano do 28 já pedem (RN-585, T10c); o 28 não edita os planos dos outros. Até a confirmação, a T10c não abre (portão) |
| completude | 19 — T7 no limite | Mantida | Aceitável com a T9 dividida (o próprio achado) |

## 18. Pendências menores (backlog)

- Domínio próprio para o site (SP-D1).
- Imagem de compartilhamento (Open Graph) com URL pública própria (SP-D12).
- Personalizar o Início: ocultar e reordenar cartões (SP-D27).
- Índice trigram para a busca de pacientes, se a carga pedir (SP-D33).
- Busca de alimentos, consultas e lançamentos; busca no portal.
- Início da recepção pelo registro de cartões (RN-587).
- Contador de visitas do site sem rastreamento (agregado do servidor, sem cookie).
- QR code e "Compartilhar" do endereço do site (crítico de completude, v0.3).
