# NutriDebby — Pesquisa de satisfação (NPS) — design

PD-135, proposta 2 do backlog de paridade. Decisão do dono em 15/12/2026: aprovadas as recomendações, com commit, merge e
migrations aditivas autorizados. Spec curta; a fonte de verdade do comportamento é o código e o manual técnico (§5.18 de
`docs/manual-tecnico/05-agenda-portal-conteudo.md`).

## 1. Objetivo

A nutricionista mede a satisfação dos pacientes com a pergunta-padrão do NPS (Net Promoter Score), recebida pelo app depois
de uma consulta realizada, e acompanha a nota do período, a evolução por mês e cada resposta, identificada, numa aba nova
de Relatórios. É um recurso **opt-in** do consultório e **separado** das opiniões públicas do site (Plano 28): nada da
pesquisa é publicado.

## 2. Fora do escopo

- Publicar respostas, média ou depoimento no site (Plano 28 cuida disso, com autorização própria; nada é reaproveitado).
- Pesquisa anônima, perguntas extras, envio manual pela nutricionista, envio por WhatsApp e link sem login.
- Resposta da nutricionista ao paciente pela pesquisa (a conversa por mensagens existe para isso).
- Qualquer uso pela IA (resumo, rascunho, IA Nutri, leitura de exame ou da balança).

## 3. Regras de negócio

| RN | Regra |
|---|---|
| RN-NPS-01 | Configurações › "Enviar pesquisa de satisfação (NPS)": nasce **desligado**; só a nutricionista liga e desliga (`tenants.nps_ativado_em`, relógio do banco; desligar anula). Só consultas encerradas **depois** de ligar recebem pesquisa (nada retroativo). A recepção não muda (`tenants_so_nutri`). |
| RN-NPS-02 | O worker (fila `nps-pesquisas`, de hora em hora) cria a pesquisa ~24 h depois de uma consulta `realizada` (fim entre 24 h e 72 h atrás), só das 9h às 20h no fuso do consultório, só em consultório `ativa`, para titular `ativo`, não anonimizado e **com conta no app** (`patients.user_id`). Uma por paciente por rodada (a consulta mais recente); uma por consulta (índice `nps_envios_uma_por_consulta`). |
| RN-NPS-03 | No máximo **uma pesquisa por paciente a cada 90 dias**, em qualquer situação da anterior (respondida, dispensada ou vencida). Garantido no servidor sob a trava `pg_advisory_xact_lock(hashtext('nps_envios'), hashtext(tenant_id ‖ ':' ‖ patient_id))` — no módulo (antes do INSERT) e no gatilho `nps_envios_regras` (última defesa; a leitura depois da trava vê o que a outra transação gravou). |
| RN-NPS-04 | A pesquisa vale **14 dias** (`expira_em = enviado_em + 14 dias`, gravado pelo gatilho). Vencida — ou com o titular que saiu (bloqueado, arquivado, anonimizado ou sem conta) — vai a `expirada` pela manutenção do worker. |
| RN-NPS-05 | Só a sessão de paciente **com conta** lê e grava a própria pesquisa (política RESTRICTIVE `paciente_nps_com_conta`; o módulo confere `sessaoDePacienteComConta` antes do banco). O paciente só **atualiza** a própria linha `enviada`, antes de `expira_em`: nunca insere nem apaga. |
| RN-NPS-06 | Resposta: nota inteira de 0 a 10 (obrigatória) e motivo opcional (texto livre, até 500 caracteres, sem NUL nem surrogate sem par; vazio vira nulo; acima do limite é recusado, nunca cortado). `respondido_em` do relógio do banco. A resposta não muda depois. |
| RN-NPS-07 | O app mostra o cartão "Pesquisa de satisfação" em Hoje, com o prazo e "Responder", enquanto a pesquisa está aberta; a tela `/p/pesquisa` (detalhe de Hoje) traz a pergunta, as notas, o motivo, o aviso de identificação, "Enviar" e "Agora não". |
| RN-NPS-08 | "Agora não" dispensa a pesquisa (`dispensada`, `dispensado_em` do relógio do banco): ela some do app e a próxima só vem depois dos 90 dias. |
| RN-NPS-09 | Avisos pelo motor de notificações, tipo novo `nps_pesquisa`: e-mail (com endereço) e push, **neutros** — sem nota, consulta, data ou dado de saúde — que abrem `/p/pesquisa` do consultório. A resposta é **identificada** e a tela diz isso: "Sua resposta é vista pela sua nutricionista, com o seu nome. Ela não é publicada em lugar nenhum." |
| RN-NPS-10 | Relatórios › "Satisfação (NPS)": a nota NPS do período (= % de promotores, notas 9–10, − % de detratores, notas 0–6, arredondada ao inteiro com o meio para longe do zero nos dois lados: +12,5 → +13, −12,5 → −13; sem resposta, "sem respostas", nunca 0; com 1 a 4 respostas, a nota vem com a ressalva "Poucas respostas", também no CSV), as contagens (respostas, promotores, neutros, detratores, enviadas, dispensadas, vencidas), o NPS por mês (barras + tabela) e a lista de respostas (nome com link para a ficha, data, nota, motivo; até 500, as mais recentes). Filtro de período como os demais Relatórios; sem filtro de local. CSV e impressão no padrão dos Relatórios. |
| RN-NPS-11 | **A recepção não vê nada** da pesquisa (nem a nota): a página chama `requireNutri` (fora de `ROTAS_DA_RECEPCAO`), a seção fica fora de `secoesPermitidas` dela (CSV e impressão recusam), `nps_envios` é negada pela `recepcao_negada` e `nps_pesquisa` está em `TIPOS_FORA_DA_RECEPCAO`. **A IA não lê**: guarda de grafo e de texto e prova no banco (`src/modules/nps/fora-da-ia.test.ts`). |
| RN-NPS-12 | Auditoria: escritas pelo gatilho (entidade `nps`, "Pesquisa de satisfação (NPS)", só ids; o envio aparece como "Enviou pesquisa de satisfação"); a tela do relatório devolve o motivo e grava **um `auditRead` por visualização da lista** (entidade `nps`, `entidade_id` = `lista\|{de}..{ate}`, sem paciente; revisão: um por resposta, até 500 a cada filtro, pesaria no audit_log), só com resposta na lista; o CSV e a impressão gravam um `exportar` (Relatórios) por paciente da lista, na transação da leitura (este aparece no Histórico de acessos de cada um). |
| RN-NPS-13 | Nunca se apaga (`REVOKE DELETE, TRUNCATE`). O **motivo** (texto livre, não é prontuário; LGPD, art. 18, VI) **vai a nulo já na exclusão atendida** (sessão `nutri`, na transação do bloqueio, como a opinião do Plano 28), de novo na anonimização e pela rede de cada varredura (titular bloqueado ou anonimizado); a linha fica (a nota não identifica sem o titular). |
| RN-NPS-14 | Exportação do titular (`dados.json`, os dois escopos): `pesquisasDeSatisfacao` com situação, datas, nota e motivo — sem id interno nem a consulta. Fora do `prontuario.pdf` (não é prontuário). |

## 4. Decisões

- **NPS-D1 — Tabela própria `nps_envios`**, não reaproveita `opinioes` nem `questionario_envios`: ciclos, papéis e destinos
  diferentes (a opinião é pública e autorizada; o questionário é prontuário e aceita link sem login).
- **NPS-D2 — A chave do consultório é uma data (`tenants.nps_ativado_em`)**, não um booleano: a data impede pesquisa de
  consulta anterior ao opt-in, e desligar e religar recomeça dali.
- **NPS-D3 — Só o worker cria** (INSERT só nos papéis `worker` e contexto vazio); a nutricionista não envia à mão nem
  muda a pesquisa (o gatilho recusa a sessão `nutri` com 42501). Sem função `SECURITY DEFINER`.
- **NPS-D4 — Horário do envio**: das 9h às 20h no fuso do consultório; a consulta das 20h é avisada às 9h do dia seguinte.
  Janela de 24 h a 72 h para o worker parado não mandar pesquisa velha.
- **NPS-D5 — Avisos pelo motor de notificações** (linhas `email` e `push` de `notifications`, tipo `nps_pesquisa`), não pela
  fila `email` direta: o motor reconfere o titular na hora (sem conta, `paciente_inativo`) e a situação do consultório.
- **NPS-D6 — O motivo sai na exclusão atendida, a nota fica**: o gatilho deixa a sessão `nutri` anular só o motivo com o titular já `bloqueado` (molde `opinioes_sem_apagar`) e o `worker` com o titular bloqueado ou anonimizado; o NPS de um período passado não muda depois.
- **NPS-D7 — Seção nova `nps` no módulo dos Relatórios** (abas, CSV, impressão e registro), sem filtro de local
  (`SECOES_SEM_LOCAL`), com a lista nominal tratada como o Ranking (exportação por paciente) e, diferente dele, com
  `auditRead`, porque devolve o motivo (texto livre do paciente).
- **NPS-D8 — Migrations 0167 (gerada: tabela, coluna em `tenants`, CHECK `notifications_tipo_valido` com DROP/ADD aditivo, o ADD `NOT VALID` seguido de `VALIDATE CONSTRAINT`) e
  0168 (custom `rls_nps_envios`)**. Expand-only. A 0166 fica para o PR do WhatsApp em andamento; a orquestradora renumera
  no merge se preciso.

## 5. Banco (§9)

`nps_envios` (`id`, `tenant_id`, `patient_id`, `appointment_id` opcional, `status` `enviada|respondida|dispensada|expirada`,
`enviado_em`, `expira_em`, `nota` smallint 0–10, `motivo` text ≤ 500, `respondido_em`, `dispensado_em`, `created_at`,
`updated_at`). CHECKs de faixa, tamanho e coerência (resposta, dispensa, motivo só respondida). FKs compostas para
`patients` e `appointments`. Índices: uma por consulta, uma aberta por paciente, (tenant, paciente, enviado_em desc), abertas
por prazo e respondidas por data.

RLS: `app_enable_tenant_rls` + `app_enable_patient_rls` + `app_enable_audit('nps_envios', 'nps')` +
`app_allow_paciente_escrita('nps_envios', 'update')` + `paciente_nps_com_conta` (RESTRICTIVE, FOR ALL). Sem `staff_only`,
sem `publico`, sem recepção. Gatilho `nps_envios_regras` (BEFORE INSERT OR UPDATE): UPDATE sem mudança passa; tenant ou
titular de fora, `publico`, `conta`, `recepcao` e o INSERT do paciente → `RETURN NEW` (a RLS recusa); colunas fixas; as
transições de cada papel (§3), inclusive o motivo a nulo pela `nutri` com o titular bloqueado; 42501 antes de qualquer CHECK.

## 6. Textos

Em `MSG_NPS` (`src/modules/nps/constantes.ts`): a pergunta "De 0 a 10, quanto você recomendaria o atendimento de {nome
profissional ou do consultório} a um amigo?", a escala, "Nota n de 10" (nome acessível de cada botão), "Quer contar o
motivo da sua nota? (opcional)", "{n} de 500", o aviso de identificação, "Enviar", "Agora não", os retornos, o cartão de
Hoje, a seção de Configurações, a aba e os blocos do relatório, o e-mail e o push.

## 7. Telas

### 7.1 App do paciente

`/p/pesquisa` (detalhe de Hoje, "Voltar para Hoje"): grupo de 11 rádios (0 a 10) num `fieldset` com a pergunta na
`legend`, alvo ≥ 44 px, a escala em `aria-describedby`; textarea com contador (sem `maxLength`); erros junto do campo e foco
no primeiro com erro; "Enviar" e "Agora não". A nota escolhida não é marcada só pela cor: borda dupla `border-marca`, número em
negrito sublinhado e "✓"; a 360 px, 6 colunas de no mínimo 44 px sem rolagem lateral. Cartão em Hoje, logo depois do questionário.

### 7.2 Painel

Relatórios › "Satisfação (NPS)" (`/painel/relatorios/nps`, última aba, só da nutricionista) e a seção "Pesquisa de
satisfação (NPS)" em Configurações (caixa + explicação curta + "Salvar"). Guias: Relatórios v3, Configurações v19, portal
v12.

## 8. Testes

Regras puras (`regras.test.ts`), banco (`banco.test.ts`: RLS, transições, DELETE negado, 90 dias em concorrência), job
(`envio-job.test.ts`), relatório (`relatorio.test.ts`), LGPD (`titular.test.ts`, `colunas-decididas.test.ts`), fora da IA,
configuração, telas (`renderToStaticMarkup`), isolamento, `tipos.test.ts`, guardas de RLS e de auditoria.
