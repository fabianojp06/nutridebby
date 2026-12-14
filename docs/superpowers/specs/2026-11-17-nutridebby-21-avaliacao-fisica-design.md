# NutriDebby — Avaliação física e gasto energético (Plano 21) — Design

| Item | Valor |
|---|---|
| Versão | 0.3 (08/12/2026: fechamento da T12, §21; 0.2 = 17/11/2026, revisão das lentes rls, normas, interface e completude, §18) |
| Data | 2026-11-17 |
| Status | **Rascunho, revisado pelas lentes; decisões delegadas pelo dono (onda 2).** O dono autorizou seguir as recomendações sem perguntar (briefing da onda 2). Por isso cada decisão de produto aparece como "AF-Dn: decisão, porquê" (§14). A proposta 0.1 passou por levantamento do código, revisão de normas (CFN/LGPD) e crítica de completude, e a crítica foi aplicada. O que dela foi rejeitado está registrado, uma linha por item, na §17. Conferida contra a `main` 6c3ee8f, que já tem os Planos 01–17, o 18 PR 1 e o 20 PR 1. Os pareceres externos pendentes (Debby/P-08, advogado/E-09, CRN-3) estão na §14.3. Nenhum trava o PR 1, e a P-08 trava só as fórmulas que ainda não foram validadas (AF-D34). A versão 0.2 aplica o painel de revisão da spec (rls, normas, interface e completude): as mudanças estão na §18, e os menores que ficaram para depois, na §19 |
| Itens do backlog | Backlog "Paridade Dietbox", onda 2: **PD-40** (circunferências D/E), **PD-41** (diâmetros e fracionamento), **PD-42** (protocolos de dobras), **PD-43** (bioimpedância digitada e Weltman), **PD-45** (ferramentas), **PD-46** (fotos e anexos), **PD-47** (fase da vida), **PD-48** (11 fórmulas de gasto), **PD-49** (Atleta, atividades e fator de injúria), **PD-50** (energia para o objetivo e regra de bolso). A **PD-44** (leitura do laudo pela IA) sai deste plano para o plano 21B, na onda 3 (AF-D33). Aqui fica só "Anexar laudo do equipamento", sem IA |
| Insumos | `.sessoes/onda2-briefing.md` (§Plano 21); levantamento do código, revisão de normas, proposta 0.1 e crítica de completude (17/11/2026). Referência funcional: a avaliação física e o gasto energético do Dietbox. **Copiamos a função, nunca a marca, os textos ou o layout** |
| Documentos de base | [`2026-09-27-nutridebby-mvp-design.md`](2026-09-27-nutridebby-mvp-design.md) (M2; RN-14, kcal inteiros; RN-17, só adultos; RN-18, cota; P-08, fórmulas validadas pela Debby; Apêndice A), [`2026-10-08-nutridebby-app-paciente-g-design.md`](2026-10-08-nutridebby-app-paciente-g-design.md) (C-197/RN-194, voz; RN-203, peso oculto; RN-204 a RN-206), [`2026-10-03-nutridebby-ia-nutricionista-design.md`](2026-10-03-nutridebby-ia-nutricionista-design.md) (RN-109, o que sai para a IA), [`2026-11-16-nutridebby-18-ficha-cadastro-design.md`](2026-11-16-nutridebby-18-ficha-cadastro-design.md) (registro de seções, R-266, sexo biológico), [`2026-11-16-nutridebby-20-financeiro-design.md`](2026-11-16-nutridebby-20-financeiro-design.md) (formato desta spec) e o manual técnico, caps. [02](../../manual-tecnico/02-banco-de-dados.md) (RLS, auditoria, guardas) e [03](../../manual-tecnico/) (arquivos) |
| Numeração nova | US-330 a US-345 · RN-330 a RN-369 · RNF-330 a RNF-338 · CS-330 a CS-335 · C-330 a C-339 · R-330 a R-346 · DEP-AF1 a DEP-AF12 · PM-AF1 a PM-AF16 · **AF-D1 a AF-D77** (decisões deste documento; AF-D59 a AF-D77 na §14.2.2). O prefixo "AF-" (avaliação física) evita colisão com as D dos planos e das outras specs ("F-D" do Plano 20, "AG-D" do Plano 23). O **bloco 330–369** é do Plano 21. O 19 usa 230–259, o 18 usa 260–284, o 20 usa 300–329, o 22 passa a usar 370–399 (crítica do 22) e o 23 usa 400–439. Conferido nas propostas e nos worktrees em 17/11/2026; a orquestradora confirma (AF-D36) |

---

## 1. Visão

Hoje a avaliação física do NutriDebby é uma linha de `anthropometry` com:
- peso, altura e IMC calculado pelo banco;
- 6 circunferências sem lado;
- 7 dobras;
- % de gordura só por Jackson-Pollock 3 ou 7 (Siri).

Não há edição, fotos, anexos, diâmetros, bioimpedância, fase da vida nem ferramentas. O gasto energético (`energy_calcs`)
compara 3 fórmulas (Harris-Benedict, Mifflin e um "FAO/OMS" que, nos coeficientes, é o de 1985) com um fator de
atividade (conferido em 17/11/2026, §1.3).

O Plano 21 faz a nutricionista registrar a avaliação física completa, como no consultório, **dentro das abas que já
existem** (Antropometria, Gasto energético e Evolução; nenhuma aba nova, AF-D1):

1. **Medidas (PD-40, PD-41).** 13 circunferências (20 ids) em três grupos (membros superiores com lado direito e esquerdo,
   tronco, membros inferiores com lado), diâmetros do punho e do fêmur e altura do joelho. O fracionamento da massa
   corporal (gordura, osso, resíduo, músculo) é calculado na leitura.
2. **Composição corporal, um método por avaliação (PD-42, PD-43).** Seis protocolos de dobras, bioimpedância digitada
   (com o laudo do equipamento anexado) e o protocolo de Weltman. Os métodos não se misturam.
3. **Ferramentas (PD-45).** Classificação do IMC por fase, relação cintura/quadril com o ponto de corte, faixa de peso
   pelo IMC, superfície corporal e a estimativa de altura e peso (Chumlea) quando não dá para medir.
4. **Fase da vida (PD-47).** Adulto, idoso e gestante. A gestante tem idade gestacional, peso pré-gestacional e faixa de
   ganho total. Criança fica fora (RN-17).
5. **Fotos e anexos (PD-46).** Até 5 fotos (uma por posição) e até 5 anexos por avaliação, só no painel, com a concordância
   do paciente registrada, a comparação lado a lado só na tela e tudo na cópia dos dados do titular.
6. **Avaliação editável com versão (AF-D31).** "Editar" guarda a versão anterior com justificativa. "Versões
   anteriores" mostra o histórico, como pede a NGS1.12.01.
7. **Gasto energético 2 (PD-48 a PD-50).** 11 fórmulas lado a lado, com nome, ano e população; aba Atleta; atividades
   físicas com MET; fator de injúria opcional; "Energia para o objetivo" (peso desejado e prazo); regra de bolso só com
   a tabela validada.

O sistema **estima e classifica, nunca diagnostica nem prescreve** (Lei 8.234/1991, art. 3º; Res. CFN 600/2018,
D.1.1/D.1.2). Toda estimativa diz a fonte, nada novo vai ao app do paciente (RN-206) nem à IA (RN-109), e nenhum texto
fala com a voz da nutricionista (RN-194). Este plano também **fecha duas aberturas antigas**:
- o portal mostra toda circunferência pelo prefixo `circ_`;
- o resumo da IA manda o `jsonb` de circunferências inteiro.

Os dois passam a usar listas fechadas.

O que **não** muda:
- as abas da ficha e as seções do Início (Plano 18);
- as âncoras `#nova-avaliacao` e `#novo-calculo`;
- o contrato do editor do plano com o cálculo (`{ id, kcal, rotulo }`, Plano 19);
- a autorização de IA 1.1;
- o termo do paciente;
- o DPA.

### 1.1 Critérios de sucesso

| ID | Critério | Como medir |
|---|---|---|
| CS-330 | Uma avaliação completa com dobras (Medidas básicas, circunferências dos três grupos e 7 dobras) é preenchida **só com o teclado** (Tab entre os campos e Enter no `<summary>` de cada seção fechada), do campo "Peso" ao "Salvar", sem armadilha de foco, a 360 px e a 1280 px | E2E com `keyboard.press('Tab')` e `keyboard.press('Enter')` nos `<summary>` e axe sem violação nos dois temas (RNF-332) |
| CS-331 | Cada protocolo, fórmula e ferramenta **habilitada** tem um teste com o exemplo do artigo original e a fonte no comentário. A que ainda não foi validada pela Debby não aparece na tela e é recusada pelo servidor (AF-D34) | `formulas-*.test.ts`; teste "fórmula não validada → recusada"; `validada: true` só com o teste do exemplo — um exemplo publicado **por equação** (sexo × faixa etária × nível de atividade, mais o acréscimo da gestação no EER/IOM 2005), não só por sexo (emenda E-8) |
| CS-332 | **Zero chave nova** no portal e no resumo da IA além da lista fechada: uma avaliação "cheia" (todos os campos novos, bioimpedância, estimados, gestante) não acrescenta série, chave ou ponto que não esteja na lista | Testes em `portal/evolucao.test.ts`, `jornada.test.ts`, `peso-oculto-portal.test.ts`, `ia/campos-enviados.test.ts` e `ia/resumo.test.ts` |
| CS-333 | Fotos e anexos só no painel, só por `signFileUrl`, com `auditRead` a cada abertura. Vão no ZIP do titular, ficam no bloqueio e saem na anonimização sem sobrar linha nem arquivo | Testes de `avaliacao-arquivos`, `exportacao.test.ts`, `lgpd.test.ts` e o teste negativo de download (US-339) |
| CS-334 | O editor do plano (Plano 19) continua recebendo `{ id, kcal, rotulo }`, nenhum `energy_calcs` é apagado e "Usar como meta" nunca quebra o salvamento automático (meta de 500 a 10.000 kcal) | `meta.test.ts` (objetivo de 400 kcal → oferece o GET); teste do editor no rebase |
| CS-335 | Deploy sem janela de erro: as migrations só ampliam (*expand*), e a imagem anterior continua gravando contra o schema novo | Revisão do `revisor-rls`; nenhuma coluna nova `NOT NULL` sem default constante; nenhum CHECK que recuse um valor gravado pela imagem anterior |

### 1.2 Premissas e restrições

| # | Premissa / restrição | Origem |
|---|---|---|
| C-330 | **Só adultos** (RN-17/D-11): o cadastro exige 18 anos ou mais, e o CHECK `energy_calcs_idade_adulto` fica. Sem fase "criança" | MVP RN-17; P-4 do Plano 18; AF-D2 |
| C-331 | **Sexo das fórmulas** = `patients.sexo`, o "sexo biológico (usado nas fórmulas)" da spec 18. Nunca a identidade de gênero (`patient_cadastro`, Plano 18 PR 2) | Spec 18; AF-D13 |
| C-332 | **Nenhuma fórmula nova vai à tela sem validação**. O apêndice da P-08 é conferido pela Debby **fórmula a fórmula**, e cada uma liga com um PR de uma linha e o teste do exemplo do artigo (AF-D34). Ficam validadas desde já as do Apêndice A do MVP (Harris-Benedict, Mifflin, FAO/OMS 1985, JP 3 e 7, Siri) | P-08; Res. CFN 599, art. 39. **Atualização de 13/12/2026 (P-08, AF-P1):** a clínica da Debby deu o aval clínico; os coeficientes foram conferidos contra a referência e foram ligados `guedes3`, `durnin4`, `faulkner4`, `WELTMAN`, `imc_oms`, `imc_lipschitz`, `rcq_oms`, `faixa_peso` e `mosteller`. Seguem desligados (com a evidência no manual técnico, §4.7.2): `petroski4` (equação da mulher diverge), `FRACIONAMENTO`, `chumlea_altura`, `chumlea_peso` (lado medido) e `ganho_gestacional`. |
| C-333 | **Estimativa não é conduta.** Classificação, faixa de peso, fracionamento, energia para o objetivo e regra de bolso: só no painel, com "segundo {referência}", nunca "diagnóstico", nunca no app, nunca na voz da nutricionista, nunca como meta sem a ação dela | Lei 8.234, art. 3º; Res. 600, D.1.1/D.1.2; RN-194; RN-206 |
| C-334 | **Arquivos pela regra 9.** `salvarArquivo`/`apagarArquivo`/`signFileUrl`; tipo pelo conteúdo; `'zip'` só na exportação, logo sem DOCX; HEIC só no worker, logo foto só em JPEG ou PNG | CLAUDE.md, regra 9; AF-D15 |
| C-335 | **VPS dividida.** Upload com no máximo 2 conversões de imagem ao mesmo tempo, `limitInputPixels`, 15 MB de entrada por arquivo e 8 MB por avaliação depois da conversão. O ZIP do titular tem o teto de memória atual | RNF-141; `exportacao-job.ts:626` |
| C-336 | **Sem dependência nova.** O `sharp` já existe (`src/lib/jpeg.ts`), as fórmulas são TypeScript puro e os gráficos são o `GraficoLinha` atual, que ganha só a marca opcional por ponto (RN-355) | `package.json` |
| C-337 | **Sessões paralelas.** Número de migration não se reserva: quem mergeia depois gera de novo sobre a `main` (`docs/operacao/sessoes-paralelas.md`, §5, passos 1 a 8). Nos arquivos disputados, só acrescentar (§6) | `sessoes-paralelas.md` |
| C-338 | **Dado real nunca entra em dev.** Os exemplos de laudo, foto e avaliação dos testes e do E2E são sintéticos | CLAUDE.md, regra 5; normas §P-4 |
| C-339 | **A IA não muda neste plano.** Nenhum uso novo, nenhuma versão da autorização, nada de foto, anexo, fase ou bioimpedância no resumo. A leitura do laudo pela IA (PD-44) fica no plano 21B | RN-109; AF-D5; AF-D33 |

### 1.3 Dependências (conferidas no código em 17/11/2026, `main` 6c3ee8f)

| ID | Depende de | O que esta spec usa | Situação e arquivo |
|---|---|---|---|
| DEP-AF1 | **Antropometria (US-013)** | Tabela, serviço, tela | ✅ `anthropometry` (`src/db/schema/pacientes.ts:178-210`): `peso_kg numeric(5,2)` NOT NULL, `altura_cm numeric(5,1)` NOT NULL, `imc` GENERATED (`:189`), `circunferencias`/`dobras_mm` `jsonb` sem CHECK de conteúdo, `protocolo in ('jp3','jp7','nenhum')` (`:201`), `densidade`, `perc_gordura`, `consultation_id` (FK composta para o atendimento), `updated_at` (existe e nunca é usado, porque não há edição). RLS e auditoria em `drizzle/0022_rls_antropometria.sql` (entidade `antropometria`). Serviço `src/modules/pacientes/antropometria.ts`: `registrarAntropometria`, `listarAntropometrias` (`select()` inteiro, auditado, **usado também pelo portal**), `excluirAntropometria` (DELETE simples). **Não há função de edição** |
| DEP-AF2 | **Fórmulas** | Funções puras, prévia no navegador | ✅ `src/modules/pacientes/formulas.ts` (115 linhas, sem import; 9 importadores fora dos testes): `DOBRAS` (7), `Protocolo = 'jp3' \| 'jp7'`, `densidadeJP`, `siri`, `calcularGordura`, `FormulaTmb` (3), `tmb()`, `FATOR_MIN/MAX` 1–2,5, `gastoTotal`, `kcal` (RN-14). `antropometria-constantes.ts` (sem import, para o formulário `'use client'`): `CIRCUNFERENCIAS` (6 ids: `braco`, `cintura`, `abdome`, `quadril`, `coxa`, `panturrilha`) e `MSG_ANTROPO` |
| DEP-AF3 | **Gasto energético (US-014)** | Tabela, serviço, tela | ✅ `energy_calcs` (`pacientes.ts:215-243`): `formula in ('harris_benedict','mifflin','fao_oms')`, `fator_atividade` 1,00–2,50 NOT NULL, `tmb`/`get numeric(12,6)` NOT NULL, `idade >= 18`, sem `updated_at` (o cálculo não se edita). RLS e auditoria em `drizzle/0024_rls_gasto_energetico.sql`. Os coeficientes de `fao_oms` são os do **Apêndice A, "FAO/OMS (1985)"** (MVP, `:464-501`). `medidasRecentes` (`gasto-energetico.ts:91-108`) lê o peso e a altura da última avaliação |
| DEP-AF4 | **Leitores de `energy_calcs.tmb` e `fator_atividade`; mapas de rótulo por id** | `tmb` e `fator_atividade` passam a aceitar nulo (EER); fórmulas e protocolos novos | ✅ Leitores de `tmb`: `src/modules/ia/resumo-dados.ts:103` (`Math.round(c.tmb)`), `src/modules/pacientes/exportacao-job.ts:508`, `src/modules/pacientes/prontuario-pdf.tsx:94`, `src/app/painel/pacientes/[id]/gasto-energetico/page.tsx` e `calculo-form.tsx`. Leitores de `fatorAtividade`: `gasto-energetico/page.tsx:67` (`formatarDecimal(c.fatorAtividade, 2)`), `prontuario-pdf.tsx:94` ("fator …"), `exportacao-job.ts:136` e `:514` (tipo `number`), `ia/resumo-dados.ts:102` (`fator_atividade`) e a semente `ia/avaliacao/prontuarios-ficticios.ts`. **Mapas de rótulo por id que o typecheck não pega:** `gasto-energetico/page.tsx:14` (`NOME`, só com as 3 fórmulas de `FORMULAS_TMB`), `antropometria/page.tsx:13` e `prontuario-pdf.tsx:32-36` (`PROTOCOLO`, só com `jp3`/`jp7`), `medidas()` do PDF (chave fora da lista sai pelo id cru) e `src/modules/plano-alimentar/meta.ts:9` (`NOME_FORMULA`). Sem ajuste, as fórmulas e os protocolos novos saem "undefined" (UI-06) |
| DEP-AF5 | **Portal e Jornada** | Lista fechada | ✅ `src/modules/portal/evolucao.ts:9`: `permitida` = `peso`, `imc`, `id.startsWith('circ_')` e `perc_gordura` (opção do consultório `tenants.mostrar_perc_gordura_paciente`). **Toda série `circ_*` nova iria ao app sozinha.** `src/modules/portal/jornada-regras.ts:68`: laço em **todas** as `CIRCUNFERENCIAS`; `:112` gráfico da cintura. A Evolução do portal lê `listarAntropometrias` (painel, com `auditRead` de `antropometria`, D22, `portal/evolucao.ts:21-23`) e usa as mesmas `seriesDasAvaliacoes` e `diferencas` do painel (`pacientes/evolucao.ts`); a Jornada (`portal/jornada.ts:41-47` e `:77-83`) lê data e peso numa consulta própria, também com `auditRead` |
| DEP-AF6 | **Resumo da IA (Plano 14B)** | Lista fechada | ✅ `src/modules/ia/resumo-dados.ts:82-105`: últimas 10 avaliações com `gordura_pct` (`:90`) e **`circunferencias_cm: a.circunferencias`**, o `jsonb` inteiro (`:91`); últimos 3 cálculos com `tmb_kcal` (`:103`); linha "Gordura corporal" da tabela de dados usados (`:184-185`). Categorias `medidas` e `gasto` em `campos-enviados.ts:11-15` |
| DEP-AF7 | **Arquivos (regra 9)** | Tipos novos, gravação, URL | ✅ `TipoDeArquivo` e `TIPOS_DO_PACIENTE` (`src/modules/plataforma/armazenamento.ts:16-23`); CHECK `stored_files_tipo_valido` (`src/db/schema/platform.ts:133-134`, 14 valores); `salvarArquivo` (`antesDaReserva`, `registrar`) e `apagarArquivo` (`naMesmaTransacao`); tipo pelo conteúdo (`src/lib/file-type.ts`); JPEG sem EXIF/GPS (`src/lib/jpeg.ts`, `paraJpegSemMetadados`, `limitInputPixels`); upload por rota no molde de `src/app/api/painel/pacientes/[id]/exames/route.ts` e de `autorizacao-ia/termo/route.ts` (`LIMITE_CORPO`) |
| DEP-AF8 | **LGPD (US-018, US-046)** | Exportação, bloqueio, anonimização | ✅ `montarDados` (`exportacao-job.ts`): `antropometria` (`:120-129`, montada em `:498`), `gastoEnergetico` (`:130`, `:508`); anexos no ZIP com teto, "na ordem dos exames" (`:626`), aviso de fora do ZIP (`:252`). `anonimizarVencidos` (`src/modules/pacientes/lgpd.ts:495`): passos próprios para arquivo com FK `NO ACTION` (`apagarTermosDeAutorizacao`, `:315`, "Fora de anexosDoPaciente por causa da FK", `:313`), o laço de `anexosDoPaciente` com `apagarArquivo` **sem `naMesmaTransacao`** (`:538-543`) e as conferências depois do UPDATE do paciente (`:573-578`). A anonimização **mantém** `anthropometry` e `energy_calcs` (prontuário desidentificado) |
| DEP-AF9 | **RLS e guardas** | Tabelas novas | ✅ `app_enable_tenant_rls`, `app_enable_patient_rls`, `app_enable_staff_only` (0020), `app_enable_audit` (0007: "Nada do conteúdo da linha é copiado"). Guardas `src/db/rls-guard.ts` (`STAFF_ONLY`, `:105`), `src/db/audit-guard.ts`, `test/isolamento.test.ts` (`FABRICAS` com `anthropometry` e `energy_calcs`, `:36-38`; `COM_MAE`, `SEM_DELETE`, `DELETE_REVOGADO`, `IMUTAVEIS`, `SO_APAGA`, `ULTIMAS`). Rótulos em `src/modules/plataforma/audit.ts:52-53` |
| DEP-AF10 | **Ficha (Plano 18)** | Abas, seções, cabeçalho | ✅ `abas.tsx:38-43`: 13 abas, "uma 14ª aba não cabe (R-266)"; subrotas ativam a aba pelo `startsWith` (`:47`). `src/modules/ficha/secoes/antropometria.ts` e `gasto-energetico.ts` levam a `#nova-avaliacao`/`#novo-calculo`. `src/modules/ficha/cabecalho.ts:29-35`: última avaliação (altura, peso, IMC, `percGordura`) e um `auditRead`. O PR 2 do 18 (`nutridebby-18`, 2061d0c) mexe nas seções (`noApp`, cartão "No app" com `MSG_NO_APP.evolucao`), em `ficha/textos.ts` e no bloco `Identificacao` de `prontuario-pdf.tsx`, não no cabeçalho. O texto da linha do cabeçalho vem de `MSG_FICHA.cabecalho` (`ficha/textos.ts`), pinado em `cabecalho.test.ts:46` e `impressao.test.ts:67` |
| DEP-AF11 | **Editor do plano (Plano 19)** | Meta de energia | ⬜ `nutridebby-b` (3fc8b51): `meal_plans.energy_calc_id` e `meta_kcal` com CHECK `meta_kcal between 500 and 10000` (`src/db/schema/plano-alimentar.ts:92`); `rascunho.ts` confere se o cálculo é do paciente. **O 19 não toca `meta.ts`**, que é o lugar da mudança (AF-D29). O editor usa o `pesoKg` de `contextoDoPaciente` (`meta.ts`) para os g/kg (D15; AF-D52) |
| DEP-AF12 | **Meta SBIS** | Edição com versão | ✅ Análise de lacunas (`nutridebby/.superpowers/sdd/2026-10-06-sbis/auditoria-pep.md`): NGS1.12.01 (correção gera versão, com justificativa, a anterior fica acessível) e NGS1.12.03 (inativar em vez de apagar) estão como NÃO ATENDE, e ECF.07.08 (superfície corporal, observação) como P. O precedente de edição no lugar (`anamnese.ts:193`) é a lacuna, não um molde. **Processo:** `docs/operacao/sessoes-paralelas.md` está na `main` (§5 migrations, §6 arquivos disputados, §7 a onda) |

---

## 2. Escopo

### 2.1 Dentro

| ID | Bloco | Conteúdo | Backlog |
|---|---|---|---|
| AF-01 | **Circunferências com lado** | 13 medidas (20 ids) em 3 grupos: membros superiores (braço relaxado, braço contraído, antebraço e punho, cada um com D e E), tronco (pescoço, ombro, peitoral, cintura, abdome, quadril) e membros inferiores (panturrilha, coxa, coxa proximal, cada um com D e E). Os ids antigos `braco`, `coxa` e `panturrilha` ficam como legado só de leitura; na edição, a nutricionista pode dizer o lado (AF-D3) | PD-40 |
| AF-02 | **Diâmetros, altura do joelho e fracionamento** | Diâmetros do punho e do fêmur; altura do joelho; pesos gordo, ósseo, residual e muscular calculados na leitura (dobras e Weltman) ou digitados (bioimpedância) | PD-41 |
| AF-03 | **Composição corporal, um método por avaliação** | Seletor Nenhum · Dobras · Bioimpedância · Weltman com o aviso; 6 protocolos de dobras (JP 3, JP 7, Guedes 3, Durnin & Womersley 4, Faulkner 4, Petroski 4) com as 9 dobras; Weltman com os dois sítios abdominais; CHECKs de exclusividade no banco | PD-42, PD-43 |
| AF-04 | **Bioimpedância digitada e laudo do equipamento** | 11 valores, equipamento e jejum; "informado pelo equipamento"; "Anexar laudo do equipamento" (PDF, JPEG ou PNG), sem IA | PD-43 (e a parte sem IA da PD-44) |
| AF-05 | **Ferramentas** | Classificação do IMC (adulto pela OMS, idoso por Lipschitz), RCQ com o ponto de corte, faixa de peso pelo IMC, superfície corporal (Mosteller), estimativa de altura e de peso (Chumlea) com a marca "estimado" | PD-45 |
| AF-06 | **Fase da vida** | Adulto, idoso, gestante (idade gestacional, peso pré-gestacional, IMC pré-gestacional, ganho e faixa de ganho total segundo Surita et al. (2023) / Ministério da Saúde (2022), ferramenta `ganho_gestacional`; Kac et al. (2021) são só as curvas; a adoção pelo Ministério da Saúde só aparece no texto com o documento validado na P-08; emenda E-2); Evolução e PDF do prontuário agrupados por fase (AF-D37) | PD-47 |
| AF-07 | **Fotos e anexos** | Até 5 fotos (frente, direita, esquerda, costas, livre; uma por posição) e até 5 anexos (o laudo do equipamento conta) em até 8 MB por avaliação; concordância registrada na foto; "Ver fotos"; "Comparar fotos" na Evolução | PD-46 |
| AF-08 | **Editar com versão; observação** | "Editar" com justificativa obrigatória e a versão anterior guardada (`anthropometry_versoes`); "Versões anteriores"; campo "Observação" | AF-D31, AF-D44 (SBIS) |
| AF-09 | **Evolução 2** | Seletor de séries por grupo; coluna e filtro de fase; diferença só dentro da mesma fase; séries de %G por método; "Comparar fotos" | PD-40, PD-47 |
| AF-10 | **Listas fechadas do app e da IA** | Portal, Jornada e resumo da IA com lista fechada de circunferências; %G só de dobras; estimados fora; IMC da gestante fora do app | AF-D4, AF-D5, AF-D6 |
| AF-11 | **LGPD e papel** | `dados.json` com os campos novos e as versões; ZIP com a pasta `avaliacoes/`; bloqueio mantém fotos; anonimização apaga fotos e anexos por passo próprio; PDF do prontuário com as medidas novas e a contagem de fotos | AF-D19, AF-D32, AF-D43 |
| AF-12 | **11 fórmulas de gasto** | Harris & Benedict (1919), Mifflin-St Jeor (1990), FAO/OMS (1985), FAO/OMS/UNU (2001), Schofield (1985) com peso e altura, Henry & Rees (1991), Katch-McArdle (1996), Tinsley com MLG (2019), Tinsley com peso (2019), EER/IOM (2005) e EER/NASEM (2023), com nome, ano, população e o motivo quando não se aplica | PD-48 |
| AF-13 | **Atleta, atividades e fator de injúria** | Filtro "Adulto · Atleta" (apresentação, no cliente, AF-D53); até 10 atividades de uma lista fechada com MET; fator de injúria opcional com motivo | PD-49 |
| AF-14 | **Energia para o objetivo e regra de bolso** | Peso desejado e prazo gravados no cálculo; premissa de 7.700 kcal/kg e o limite dela; "Usar como meta" oferece o valor do objetivo como estimativa; regra de bolso só com a tabela validada | PD-50 |

### 2.2 Fora

| Item | Por quê |
|---|---|
| Fase "criança" e curvas da OMS | RN-17/D-11 (só adultos), repetida nas specs 16, 18 e da IA e no termo. Reabrir pede LGPD, art. 14, responsável legal e curvas OMS 2006/2007 (normas §4.1) |
| **Leitura do laudo do equipamento pela IA (PD-44)** | Vai para o plano **21B, na onda 3** (AF-D33). Pré-requisito: o E-09, item 1 (o laudo de bioimpedância cabe em "laudos dos seus exames"?). O escopo inclui a NGS1.08.09 (importação de dispositivo externo). Até lá, o laudo é anexado e os valores são digitados (AF-04) |
| Upload de fotos pelo paciente | AF-D16: evita política nova em `PACIENTE_ESCREVE` e foto íntima fora da consulta |
| Fotos, medidas novas, composição, diâmetros, fase ou classificação no app do paciente | AF-D4, AF-D17: RN-203 (massas em kg revelam o peso), RN-206 e Res. CFN 599, art. 58. Medidas novas no app pedem decisão própria (backlog) |
| Fotos, anexos, bioimpedância, fase, gestação, observação, diâmetros ou estimativas no resumo da IA | AF-D5; RN-109. Fotos do corpo seriam uso novo |
| IA que estima composição por foto | Uso novo (RN-109; autorização 1.1, que diz "Nada além do que está descrito aqui é enviado") e imagem do corpo, que é dado sensível (LGPD, art. 5º, II; art. 6º, III) |
| "Compartilhar", "Baixar todas", montagem "antes e depois" exportável | Decisão do dono (AF-D17), classe (c): sem baixar nem montar, para evitar a divulgação vedada pela Res. CFN 599/2018, art. 58 (mesmo com autorização escrita), e pela Res. CFN 856/2026, art. 69, § 2º (a conferir). A norma veda divulgar; não veda o acesso da nutricionista ao prontuário |
| DOCX e HEIC nos anexos e fotos | AF-D15: `'zip'` só na exportação (regra 9); a conversão de HEIC existe só no worker |
| PDF ou relatório da avaliação para o paciente | CRN-P21-2 ao CRN-3 (Res. 856, art. 37) e RN-194. O titular tem a exportação; o PDF do prontuário já existe |
| Curva de ganho da gestante semana a semana | YAGNI: entram o IMC pré-gestacional, o ganho até agora e a faixa total (AF-D13). A curva vai para o backlog |
| EER 2023 na gestação | Só depois da P-08 (a equação de gestação do NASEM usa a idade gestacional e ainda não foi conferida). Até lá, a gestante só tem o EER 2005 (AF-D13, AF-D23) |
| Equação de adolescente (14–18 anos) do EER | YAGNI: com 18 anos, o EER mostra "—" e o motivo (AF-D23) |
| Equações brasileiras de estimativa de altura e peso | YAGNI: fica Chumlea, com o aviso de população; as brasileiras vão para o backlog |
| Cadastro livre de atividades físicas | AF-D26: lista fechada validada pela Debby |
| Regra de bolso sem fonte validada | AF-D30 |
| Circunferência cefálica | Pediátrica (RN-17) |
| Backfill de `metodo_composicao`/`fase` nas linhas antigas | AF-D7: nulo = legado derivado; um *contract* futuro, se for preciso |
| Inativar a avaliação no lugar de apagar (NGS1.12.03) | Fica no plano SBIS, por decisão do dono de 06/10. Aqui a exclusão continua física, e o desvio fica registrado (§11) |
| Aba "Avaliação física" (renomear "Antropometria") | AF-D1: mudar o rótulo quebra E2E, guia e ajuda sem ganho |

---

## 3. Perfis de acesso

| Perfil | Pode | Não pode |
|---|---|---|
| **Nutricionista** (sessão `nutri`, DPA em vigor) | Criar, editar (com justificativa) e excluir avaliações; ver as versões anteriores; incluir, ver, comparar e excluir fotos e anexos; salvar cálculos de gasto com atividades, injúria e objetivo; "Usar como meta" no editor do plano | Gravar avaliação ou arquivo de paciente bloqueado ou anonimizado (`carregarPacienteParaEscrita`); apagar `energy_calcs` ou uma versão; mudar uma foto (só excluir e incluir de novo); baixar ou "compartilhar" uma montagem de fotos; usar uma fórmula ainda não validada |
| **Paciente** (sessão `paciente`) | Ver no app peso, IMC (fora da gestação), % de gordura **das avaliações por dobras** (com a opção do consultório) e a lista fechada de circunferências; receber fotos, anexos, versões e todos os campos pela cópia "Baixar meus dados" | Ler `anthropometry_files` e `anthropometry_versoes` (`staff_only`) e as linhas de `stored_files` dos tipos `avaliacao_foto`/`avaliacao_anexo` (AF-D58); gravar avaliação (sem entrada em `PACIENTE_ESCREVE`); ver estimativas, classificações, diâmetros, bioimpedância, fase, objetivo ou faixa de peso |
| **Público / conta** | — | Tudo (`publico_negado`, sem `PUBLICO_LIBERADO`) |
| **Worker** | Ler para a exportação e para o PDF do prontuário (o PDF só conta as fotos); apagar fotos e anexos na anonimização (passo próprio) | Ler fotos ou anexos para a IA (guarda de importação) |
| **Admin** | — | Ver qualquer dado da avaliação (nada novo) |

---

## 4. Arquitetura

### 4.1 Rotas e navegação

| Tela | Rota | Título (h2 da seção; o único h1 do prontuário é o nome do paciente, no layout) |
|---|---|---|
| Lista e nova avaliação | `/painel/pacientes/[id]/antropometria` (`?atendimento=` liga ao atendimento, como hoje); formulário na âncora `#nova-avaliacao` | A aba "Antropometria" (como hoje); h2 "Nova avaliação" (`#nova-avaliacao`) e "Avaliações" |
| Detalhe da avaliação | `/painel/pacientes/[id]/antropometria/[avaliacaoId]` | "Avaliação de {dd/mm/aaaa}" |
| Editar | `/painel/pacientes/[id]/antropometria/[avaliacaoId]/editar` | "Editar a avaliação de {dd/mm/aaaa}" |
| Versões anteriores | `/painel/pacientes/[id]/antropometria/[avaliacaoId]/versoes` | "Versões anteriores da avaliação de {dd/mm/aaaa}" |
| Fotos da avaliação | `/painel/pacientes/[id]/antropometria/[avaliacaoId]/fotos` | "Fotos da avaliação de {dd/mm/aaaa}" |
| Upload | `POST /api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos` (multipart: `arquivo`, `tipo`, `posicao`, `concordou`) | — |
| Abrir anexo | `GET /api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos/[arquivoId]` → confere `patient_id`, `anthropometry_id` e `id` (RN-349; senão, 404 sem `auditRead`) → `auditRead` + 303 para a URL de `signFileUrl` | — |
| Gasto energético | `/painel/pacientes/[id]/gasto-energetico` (`?aba=atleta` só lembra o filtro, gravado por `history.replaceState`, AF-D53); formulário na âncora `#novo-calculo` | A aba "Gasto energético" (como hoje); h2 "Calcular gasto energético" (`#novo-calculo`) e "Cálculos salvos" |
| Evolução | `/painel/pacientes/[id]/evolucao` | A aba "Evolução" (como hoje); h2 "Medidas" e "Exames" |
| Comparar fotos | `/painel/pacientes/[id]/evolucao/fotos?a=<avaliacaoId>&b=<avaliacaoId>&posicao=` | "Comparar fotos" |

- **Navegação:** `navegacao.ts` e `abas.tsx` **não mudam** (AF-D1). As subrotas novas ficam dentro da aba Antropometria
  ou Evolução pelo `startsWith` (`abas.tsx:47`). Cada página nova tem o link "Voltar para Antropometria" (ou "Voltar
  para Evolução") abaixo do h2. Cada subrota tem o próprio h2, com `id` e `tabIndex={-1}` (molde de
  `anamnese/[anamneseId]/page.tsx`); nenhuma página da ficha cria um segundo h1.
- **Ficha (Plano 18):** `src/modules/ficha/secoes/antropometria.ts` e `gasto-energetico.ts` **não mudam** (AF-D35). O
  `noApp` do 18 PR 2 conta linhas de `anthropometry` (RN-279), e `evolucaoParaPaciente().avaliacoes` continua sendo a
  contagem de linhas: a avaliação conta como "no app" mesmo quando nenhum ponto dela aparece (peso estimado, gestante,
  circunferências fora da lista), porque o selo diz que o registro existe para o app, não que cada valor aparece. O
  cartão "No app" (`MSG_NO_APP.evolucao`, 18 PR 2) passa a ressalvar isso: depois do merge do 18 PR 2, o 21 **só
  acrescenta** em `ficha/textos.ts` as frases "só das avaliações por dobras" (no %G) e "menos as avaliações com peso
  estimado ou de gestação" (no peso e IMC), com o caso (peso estimado e gestante) no teste de paridade de
  `no-app.test.ts` e aviso à sessão do 18 no rebase.
- **Cabeçalho da ficha** (`cabecalho.ts`): passa a ler também `altura_estimada`, `peso_estimado` e
  `metodo_composicao`, e mostra "(estimado)" e o método do %G (RN-340). É só acrescentar ao `select`; o 18 PR 2 não
  toca esse arquivo. Os textos novos ("(estimado)", o método junto do %G) ficam em `MSG_ANTROPO`, não em
  `MSG_FICHA.cabecalho` (que o 18 PR 2 toca); a T5 atualiza os pinos de `cabecalho.test.ts:46` e `impressao.test.ts:67`.
- **Atendimento:** os links "Antropometria" e "Gasto energético" da página do atendimento continuam iguais.

### 4.2 Módulos

| Arquivo | Papel |
|---|---|
| `src/modules/pacientes/antropometria-constantes.ts` (sem import; usado pelo formulário `'use client'`) | `GRUPOS_DE_CIRCUNFERENCIA` (grupo, id, rótulo, lado), `CIRCUNFERENCIAS_LEGADAS` (`braco`, `coxa`, `panturrilha`) e `SUCESSORA_DA_LEGADA` (o **prefixo** da sucessora: `braco` → `braco_relaxado`, `coxa` → `coxa`, `panturrilha` → `panturrilha`; o id gravado é o prefixo + `_d`/`_e`, RN-331), **`CIRCUNFERENCIAS_DO_APP`** e **`CIRCUNFERENCIAS_DA_IA`** (§9.7, AF-D4/AF-D5), `DOBRAS` (9), `CAMPOS_BIA` (id, rótulo, unidade, faixa), `POSICOES_DE_FOTO`, `FASES`, `METODOS`, `MSG_ANTROPO` ampliada (§6.2) |
| `src/modules/pacientes/formulas.ts` | Passa a **reexportar** `formulas-composicao.ts` e `formulas-gasto.ts`; os 9 importadores continuam iguais |
| `src/modules/pacientes/formulas-composicao.ts` (novo, puro) | `PROTOCOLOS` (id, nome por sexo, ano, referência curta, população, dobras por sexo, `validada`), `dobrasDoProtocolo(p, sexo)`, Guedes, Durnin & Womersley (faixas etárias), Faulkner (sem densidade), Petroski (mulher com peso e altura), Weltman (média dos dois sítios), Siri, `calcularComposicao()`, `fracionamento()` (Von Döbeln/Rocha, Würch), `mlg()` = P × (1 − %G/100), `avisosDePopulacao()`, `rotuloDoProtocolo(id, sexo)` (fonte única do rótulo: tela, PDF e exportação) |
| `src/modules/pacientes/ferramentas-avaliacao.ts` (novo, puro) | `classificarImc(imc, fase)`, `rcq(cintura, quadril, sexo)` com o ponto de corte, `faixaDePesoPeloImc(altura, fase)`, `superficieCorporal(p, a)` (Mosteller), `estimarAlturaChumlea(joelho, idade, sexo)`, `estimarPesoChumlea(…)` com o lado definido, `gestacao(ig, pesoPre, pesoAtual, altura)` (IMC pré, ganho, faixa total), `metodoDaAvaliacao(row)`, `faseDaAvaliacao(row, nascimento)`; cada uma com a `REFERENCIA` e o `validada` |
| `src/modules/pacientes/formulas-gasto.ts` (novo, puro) | `FORMULAS` (id, nome com ano, referência, população, aba, entradas, `versao`, `validada`), `calcularGasto()`, `ATIVIDADES` (id, rótulo, MET, `validada`), `parcelaAtividades()` = Σ (MET − 1) × kg × h/dia, `FATORES_INJURIA` (código, rótulo, faixa, fonte), `energiaParaObjetivo()`, `regraDeBolso()` (AF-D30), `motivoNaoSeAplica()`, `nomeDaFormula(id)` (fonte única do nome com ano: `gasto-energetico/page.tsx`, PDF, exportação, `meta.ts` e resumo da IA) |
| `src/modules/pacientes/antropometria.ts` | `registrarAntropometria`, **`editarAntropometria`** (com a versão, AF-D31), `excluirAntropometria` (agora apaga os arquivos antes; RN-350), `listarAntropometrias` (painel), `avaliacaoDetalhada` (auditada), `versoesDaAvaliacao` (auditada) |
| `src/modules/pacientes/avaliacao-arquivos.ts` (novo) | `incluirArquivoDaAvaliacao` (teto travado no `antesDaReserva`), `arquivosDaAvaliacao` (metadados, sem URL), `fotosDaAvaliacao` (`auditRead` + `signFileUrl`), `compararFotos`, `urlDoAnexo`, `excluirArquivoDaAvaliacao`, `apagarArquivosDasAvaliacoes` (anonimização), `arquivosDeAvaliacaoRestantes` e `apagarArquivosDosAnonimizados` (rede de segurança da varredura diária). Os três da anonimização entram **no PR 1** (RN-352). Toda leitura filtra pelo paciente e pela avaliação da URL (RN-349) |
| `src/modules/pacientes/gasto-energetico.ts` | `salvarCalculo` com a fórmula, a versão, a MLG **calculada pelo servidor** a partir da avaliação conferida (AF-D49), as atividades, a injúria, a fase e o objetivo; leitores com `tmb` e `fator_atividade` nulos; `medidasRecentes` passa a devolver id, data, fase, idade gestacional, marcas de estimado, método e %G; `ultimaComComposicao` (a mais recente com %G) |
| `src/modules/pacientes/evolucao.ts` | Séries novas (circunferências por id, %G por método: `perc_gordura` continua sendo a de dobras, RN-355), `fase` e `marca` opcionais em cada `Ponto`, `seriesDisponiveis()`, `diferencas()` só dentro da mesma fase (painel e portal) |
| `src/modules/portal/avaliacoes.ts` (novo) | `avaliacoesParaOPortal(tx, patientId)`: leitura com **colunas explícitas** (data, peso, altura, IMC, %G, método, fase, marcas de estimado e as circunferências da lista), no lugar do `select()` do painel (AF-D41). Chama `auditRead(tx, { entidade: 'antropometria', entidadeId: null, patientId })` na mesma transação quando devolve linha, como `listarAntropometrias` hoje (regra 8; D22) |
| `src/modules/portal/evolucao.ts`, `portal/jornada-regras.ts`, `portal/jornada.ts` | `permitida()` libera `peso`, `imc`, `perc_gordura` (só dobras) e `circ_<id>` de `CIRCUNFERENCIAS_DO_APP`, por id exato, nunca por prefixo; as medidas da Jornada usam a mesma lista; pontos estimados e IMC da gestante fora; a diferença do portal só compara pontos da mesma fase (RN-345) |
| `src/modules/ia/resumo-dados.ts` | `circunferencias_cm` por `CIRCUNFERENCIAS_DA_IA`; `gordura_pct` só de dobras; peso, altura e IMC nulos quando estimados; `tmb_kcal` nulo no EER (PR 3) |
| `src/modules/plano-alimentar/meta.ts` | Nome com ano pelo `FORMULAS` (sai a cópia `NOME_FORMULA`); o objetivo é oferecido quando existe e está entre 500 e 10.000 kcal (AF-D29); `contextoDoPaciente` passa a devolver `pesoEstimado` (AF-D52) |
| `src/modules/pacientes/prontuario-pdf.tsx`, `exportacao-job.ts`, `lgpd.ts` | Medidas novas no PDF (agrupadas por fase, RN-354) e na exportação; pasta `avaliacoes/` no ZIP; rótulos pela fonte única; passo próprio da anonimização (AF-D19, já no PR 1) |
| `src/modules/ficha/cabecalho.ts` | "(estimado)" e o método do %G (só acrescentar ao `select`; textos em `MSG_ANTROPO`) |
| `src/modules/pacientes/ui/grafico-linha.tsx` | `marca?: string` opcional por ponto (RN-355); sem `marca`, a saída é a de hoje |
| `src/modules/ajuda/conteudo.ts` | Guia novo `avaliacao-fisica` (versão 1) antes de `prontuario` (AF-D54) |

---

## 5. Histórias de usuário

### E21 — Avaliação física e gasto energético

Os textos entre aspas são os da §6.2 (constantes `MSG_ANTROPO` e `MSG_GASTO`). Os valores numéricos dos exemplos são
ilustrativos: os testes usam o exemplo do artigo de cada fórmula (CS-331).

#### US-330 — Circunferências com lado · **M** (PD-40)

**Como** nutricionista, **quero** medir os dois lados do corpo, **para** acompanhar assimetrias e ter as medidas que já
uso no consultório.

```gherkin
Cenário: Três grupos no formulário
  Quando abro "Nova avaliação"
  Então a seção "Circunferências" mostra os grupos "Membros superiores", "Tronco" e "Membros inferiores", nessa ordem
  E cada medida com lado é um fieldset com a legenda da medida (ex.: "Braço relaxado") e os campos "Direito" e "Esquerdo" lado a lado
  E o tronco tem "Pescoço", "Ombro", "Peitoral", "Cintura", "Abdome" e "Quadril", sem lado

Cenário: Só com o teclado (CS-330)
  Dado a tela a 360 px
  Quando vou do campo "Peso" ao último campo de "Membros inferiores" com Tab, e Enter no <summary> de cada seção fechada
  Então passo por todos os campos na ordem visual, sem armadilha de foco
  E o atalho "Ir para Membros inferiores", no topo do conteúdo da seção (fora do <summary>), abre a seção se preciso e leva o foco ao grupo, logo antes do primeiro campo

Cenário: Faixa e casas
  Quando informo "Cintura" 4,5
  Então vejo "Circunferência deve estar entre 5 e 300 cm" junto do campo
  E os valores aceitos têm 1 casa decimal (82,35 é gravado 82,4)

Cenário: Ids que não mudam
  Então "cintura", "abdome" e "quadril" continuam com os mesmos ids no banco (as séries antigas continuam)

Cenário: Avaliação antiga com medida sem lado
  Dado uma avaliação de 2026 com "braco" = 31,0
  Quando abro o detalhe
  Então vejo "Braço (medida antiga, sem lado): 31,0 cm"
  Quando toco em "Editar"
  Então vejo "Medida antiga sem lado: Braço. Ela passa a Braço relaxado. Lado:" com "Direito", "Esquerdo" e "Não sei (manter como medida antiga)"
  Quando escolho "Direito", informo a justificativa e salvo
  Então o valor passa para "Braço relaxado — Direito" e a versão anterior guarda o "braco" de antes (RN-331)
  E a série "Braço relaxado (direito)" da Evolução ganha o ponto antigo

Cenário: O formulário novo não oferece os ids antigos
  Então nenhum campo novo grava "braco", "coxa" ou "panturrilha"
```

#### US-331 — Diâmetros, altura do joelho e fracionamento · **M** (PD-41)

```gherkin
Cenário: Diâmetros
  Quando informo "Diâmetro do punho" 5,6 e "Diâmetro do fêmur" 9,4 na seção "Diâmetros ósseos"
  Então são gravados em diametros_cm (3 a 20 cm, 1 casa)
  Quando informo 2,5
  Então vejo "Diâmetro deve estar entre 3 e 20 cm"

Cenário: Fracionamento calculado (dobras ou Weltman)
  Dado uma avaliação com % de gordura por dobras, altura e os dois diâmetros
  Quando abro o detalhe
  Então vejo "Massa gorda", "Massa óssea", "Massa residual" e "Massa muscular" em kg
  E a fonte de cada uma ("Von Döbeln, modificada por Rocha (1975)", "Würch (1974)")
  E nada disso é gravado (RN-339)

Cenário: Fracionamento na bioimpedância
  Dado uma avaliação por bioimpedância com "Peso ósseo" e "Peso muscular" digitados
  Então o detalhe mostra os valores digitados com "Informado pelo equipamento {equipamento}" e não calcula os dois

Cenário: Sem diâmetro
  Dado uma avaliação sem o diâmetro do fêmur
  Então o detalhe mostra só a massa gorda e "Para calcular as massas óssea, residual e muscular, informe os diâmetros do punho e do fêmur."

Cenário: Fora do app
  Então nenhuma massa em kg vai ao app do paciente nem à IA (RN-345, RN-346)
```

#### US-332 — Um método de composição por avaliação; seis protocolos de dobras · **M** (PD-42)

**Como** nutricionista, **quero** escolher o método e o protocolo, **para** usar o que é adequado ao paciente sem misturar
resultados.

```gherkin
Cenário: Seletor de método
  Quando abro a seção "Composição corporal"
  Então vejo o grupo de opções "Método" com "Nenhum", "Dobras cutâneas", "Bioimpedância" e "Weltman (circunferências)"
  E o aviso "Use um método por avaliação. Os resultados de métodos diferentes não se comparam."

Cenário: Protocolos de dobras
  Quando escolho "Dobras cutâneas"
  Então o seletor "Protocolo" lista, para o sexo do paciente, os protocolos validados (AF-D34), com nome, ano e população
  E para uma paciente F aparece "Jackson, Pollock e Ward, 7 dobras (1980)", e para um paciente M "Jackson e Pollock, 7 dobras (1978)"

Cenário: As 9 dobras sempre visíveis
  Quando escolho "Guedes, 3 dobras (1985)" para um paciente M
  Então as 9 dobras continuam na tela
  E "Tríceps", "Supra-ilíaca" e "Abdominal" mostram "usada neste protocolo"
  E o % de gordura da prévia só aparece com as 3 preenchidas ("Preencha as 3 dobras para calcular o % de gordura")

Cenário: Trocar o protocolo não apaga
  Dado que preenchi 7 dobras com "Jackson e Pollock, 7 dobras"
  Quando troco para "Durnin e Womersley, 4 dobras (1974)"
  Então as 7 dobras continuam preenchidas e a dobra "Bíceps" passa a ser exigida

Cenário: Trocar o método avisa
  Dado que preenchi as dobras
  Quando troco o método para "Bioimpedância"
  Então vejo "Ao salvar, os dados de Dobras cutâneas desta avaliação serão descartados."
  E ao salvar, dobras_mm, protocolo e densidade ficam vazios (RN-333)

Cenário: Faulkner não tem densidade
  Quando salvo com "Faulkner, 4 dobras (1968)"
  Então perc_gordura é gravado e densidade fica nula

Cenário: Fora da população
  Dado um paciente de 72 anos
  Quando escolho um protocolo criado com pessoas de 18 a 61 anos
  Então vejo "Fora da população em que a fórmula foi criada (18 a 61 anos)." sem bloquear

Cenário: Prévia igual ao servidor
  Então a prévia usa as mesmas funções puras do servidor e nunca mostra um % que o servidor recusaria

Cenário: Fórmula não validada
  Dado "petroski4" com validada = false
  Então ele não aparece no seletor
  E um POST com protocolo = "petroski4" é recusado com "Protocolo indisponível."

Cenário: E2E de hoje
  Então `e2e/pacientes.spec.ts:109`, o helper `avaliar` de `e2e/portal.ts:85-96` e `e2e/ia-nutri.spec.ts:24-32` usam o formulário novo (abrem a seção, escolhem "Dobras cutâneas", rótulo novo do protocolo, dobra "Coxa" pelo fieldset de dobras)
  E o primeiro continua esperando 24,44 % (JP 3, mulher)
  E o status de sucesso continua com o texto exato "Avaliação salva.", sem outro role="status" que o localizador pegue no modo estrito
```

#### US-333 — Bioimpedância digitada e laudo do equipamento · **M** (PD-43)

```gherkin
Cenário: Valores do equipamento
  Quando escolho "Bioimpedância"
  Então vejo "Equipamento" (obrigatório), "Em jejum?" (Sim / Não / Não informado) e os campos da §6.2: % de gordura, massa gorda, % de massa magra, massa magra, % de água, água corporal, peso ósseo, peso residual, peso muscular, gordura visceral (nível do equipamento), idade metabólica e % de músculo esquelético
  E "% de gordura" é obrigatório e vai para perc_gordura (RN-337)

Cenário: Faixas
  Quando informo massa gorda maior que o peso
  Então vejo "A massa não pode passar do peso da avaliação."
  Quando informo um % acima de 100
  Então vejo "Percentual deve estar entre 0 e 100"

Cenário: Soma das massas
  Dado peso 80 kg, massa gorda 25 kg e massa magra 52 kg
  Então vejo, sem bloquear, "A soma da massa gorda e da massa magra (77,0 kg) difere do peso (80,0 kg) em mais de 1 kg. Confira os valores."

Cenário: Sem classificação do sistema sobre o equipamento
  Então "Idade metabólica" e "Gordura visceral" aparecem com "Informado pelo equipamento {equipamento}"
  E nenhuma classificação, cor ou faixa do sistema aparece junto deles (teste de texto)

Cenário: Anexar o laudo
  Quando toco em "Anexar laudo do equipamento" e envio um PDF
  Então o laudo aparece em "Fotos e anexos" como "Laudo do equipamento" e conta nos 5 anexos
  E a ajuda diz "PDF, JPEG ou PNG. Envie só o relatório do equipamento, sem fotos do paciente."
  Quando tento anexar um segundo laudo
  Então vejo "Esta avaliação já tem um laudo do equipamento. Exclua o laudo antes de anexar outro."
  E não existe botão de leitura pela IA (AF-D33)
```

#### US-334 — Protocolo Weltman · **S** (PD-43)

```gherkin
Cenário: Dois sítios abdominais
  Quando escolho "Weltman (circunferências)"
  Então vejo "Abdome 1 (entre o apêndice xifoide e a cicatriz umbilical)" e "Abdome 2 (na altura da cicatriz umbilical)", de 30 a 250 cm
  E a ajuda "O protocolo usa a média das duas medidas. Ele foi criado com adultos com obesidade."
  E o % de gordura usa a média (não a circunferência "Abdome" do tronco) (AF-D40)

Cenário: Fora da população
  Dado um IMC abaixo de 30
  Então vejo "Fora da população em que a fórmula foi criada (adultos com obesidade)." sem bloquear

Cenário: Gestante
  Dado a fase Gestante
  Então a opção "Weltman" fica desabilitada com "Na gestação, o sistema não calcula o % de gordura por dobras nem pelo Weltman: os protocolos não foram criados com gestantes."
```

#### US-335 — Ferramentas da avaliação · **M** (PD-45)

```gherkin
Cenário: Classificação do IMC do adulto
  Dado um adulto com IMC 27,3
  Então o detalhe e a prévia mostram "Classificação segundo a OMS (2000): Sobrepeso"
  E a palavra "diagnóstico" não aparece em nenhuma tela da avaliação (teste de texto)

Cenário: Classificação do idoso
  Dado a fase Idoso e IMC 23,0
  Então vejo "Classificação segundo Lipschitz (1994), usada para pessoas com 60 anos ou mais: Eutrofia"

Cenário: Relação cintura/quadril
  Dado uma mulher com cintura 88 e quadril 100
  Então vejo "Relação cintura/quadril: 0,88. Ponto de corte da OMS (2008) para mulheres: 0,85. O valor está acima do ponto de corte."
  E nunca "Risco aumentado" sozinho

Cenário: Faixa de peso pelo IMC
  Dado um adulto com 1,70 m
  Então vejo "Faixa de peso pelo IMC: de 53,5 a 72,0 kg (IMC de 18,5 a 24,9, OMS)"
  E nenhuma tela usa "peso ideal" (AF-D11)

Cenário: Superfície corporal
  Então vejo "Superfície corporal: {x} m² (Mosteller, 1987)" calculada na leitura (AF-D44)

Cenário: Estimar a altura
  Dado que não é possível medir a altura
  Quando toco em "Estimar altura" e informo "Altura do joelho" 52,0
  Então vejo o aviso "Estimativa de Chumlea (1985), criada com pessoas de 60 a 90 anos, para quando não for possível medir." (no "Estimar peso": "Estimativa de Chumlea (1988), criada com pessoas de 65 a 104 anos, para quando não for possível medir."; emenda E-1)
  Quando toco em "Usar valor estimado"
  Então o valor entra no campo "Altura" de "Medidas básicas", o foco vai para esse campo e o rótulo ganha o texto visível "(estimado)", ligado por aria-describedby
  E ao salvar, altura_estimada = true
  Quando altero o valor do campo à mão
  Então a marca "(estimado)" sai e altura_estimada volta a false

Cenário: Estimar o peso com o lado certo
  Quando toco em "Estimar peso"
  Então a ferramenta usa a "Altura do joelho" da avaliação e tem campos próprios (names estimativa_*, que não são gravados) para o braço relaxado, a panturrilha e a dobra subescapular do lado que a referência usa (indicado no rótulo), independentes do método de composição escolhido
  E só calcula com os quatro preenchidos; se faltar a medida desse lado, mostra "Informe {medida} do lado {lado}." sem usar o outro lado

Cenário: A marca em toda saída do painel
  Dado uma avaliação com peso estimado
  Então o detalhe, a lista, o cabeçalho da ficha, a Evolução, o PDF do prontuário, a exportação e o gasto energético mostram "(estimado)"
  E o app do paciente e o resumo da IA não recebem o peso dessa avaliação (RN-340)

Cenário: Ferramenta não validada
  Dado "chumlea_peso" com validada = false
  Então o botão "Estimar peso" não aparece
```

#### US-336 — Fase da vida · **S** (PD-47)

```gherkin
Cenário: Padrão pela idade
  Dado um paciente com 64 anos na data da avaliação
  Então o campo "Fase da vida" vem com "Idoso"; a nutricionista pode trocar

Cenário: Gestante só com sexo F
  Dado um paciente com sexo M
  Então "Gestante" não aparece
  Dado um paciente sem sexo no cadastro
  Então "Gestante" aparece desabilitada com "Para escolher Gestante, preencha o sexo no cadastro do paciente."

Cenário: Gestante
  Quando escolho "Gestante"
  Então "Idade gestacional" (semanas e dias) e "Peso antes da gestação" ficam obrigatórios
  E o link "Calcular pela data da última menstruação" abre um campo de data que só preenche as semanas e os dias (a data não é gravada)
  E o detalhe mostra "IMC antes da gestação: 24,0. Classificação segundo a OMS (2000): Eutrofia" (60 kg e 1,58 m: 24,03; emenda E-3), "Ganho até agora: 6,2 kg" e "Faixa de ganho total na gestação segundo Surita et al. (2023): de 8 a 12 kg" (emenda E-2) (o "adotada pelo Ministério da Saúde" só entra com o documento do MS validado na P-08)
  E o IMC atual aparece com "O IMC atual não é classificado na gestação."
  E nunca "recomendado", "ideal" ou "meta"

Cenário: Gestante sem dobras nem Weltman (AF-D47)
  Então "Dobras cutâneas" e "Weltman" ficam desabilitados com "Na gestação, o sistema não calcula o % de gordura por dobras nem pelo Weltman: os protocolos não foram criados com gestantes."
  E o servidor recusa o método com o mesmo texto (nenhum imperativo sobre conduta, como "use só", em MSG_ANTROPO: teste de texto)
  Quando escolho "Bioimpedância" na gestante
  Então vejo "Confira no manual do equipamento se ele pode ser usado na gestação."
  E a bioimpedância da gestante não tem classificação

Cenário: Marcar Gestante depois de escolher o método
  Dado o método "Dobras cutâneas" com dobras digitadas
  Quando marco "Gestante"
  Então o método volta para "Nenhum", vejo o texto de gestanteSemDobras em role="status" e as dobras digitadas continuam nos campos (descartadas só ao salvar, RN-333)

Cenário: Sem sexo ou data de nascimento
  Dado um paciente sem sexo ou sem data de nascimento no cadastro
  Então vejo, acima do seletor de método, "Para calcular, preencha o sexo e a data de nascimento no cadastro do paciente." com o link para o Perfil
  E os protocolos aparecem sem o rótulo por sexo e desabilitados, e a fase vem como Adulto

Cenário: Criança não existe
  Então "Fase da vida" não tem "Criança" (RN-17)
```

#### US-337 — Editar a avaliação com versão · **M** (AF-D31)

**Como** nutricionista, **quero** corrigir um número sem refazer a avaliação, **para** não perder fotos e anexos, e
**quero** que a versão anterior fique guardada, **para** o prontuário mostrar o que mudou.

```gherkin
Cenário: Editar
  Quando toco em "Editar" no detalhe
  Então vejo o mesmo formulário preenchido e o campo obrigatório "Justificativa da alteração", com a ajuda "Fica nas versões anteriores. Só a equipe vê."
  Quando mudo a cintura de 82,0 para 84,0, informo "Valor digitado errado" e toco em "Salvar alterações"
  Então volto ao detalhe (`?ok=alterada`), com "Avaliação alterada. A versão anterior foi guardada." num role="status" sempre montado e o foco no h2 do detalhe
  E anthropometry_versoes ganha a versão 1 com os valores de antes, a justificativa, quem e quando (pelo banco)
  E o id da avaliação não muda (as fotos, os anexos e os cálculos de gasto continuam ligados)

Cenário: Sem justificativa
  Quando salvo sem justificativa
  Então vejo "Informe por que a avaliação foi alterada (de 5 a 500 caracteres)." e o que digitei continua lá

Cenário: Fórmulas de versão nova
  Dado uma avaliação por dobras com "Jackson e Pollock, 7 dobras" gravada com versao_formulas 1 e esse protocolo agora na versão 2
  Quando salvo a edição
  Então o % de gordura é recalculado com a versão 2 e vejo "O % de gordura foi recalculado com a versão 2 das fórmulas."

Cenário: Versões anteriores
  Quando toco em "Versões anteriores"
  Então vejo, da mais recente para a mais antiga, data e hora, quem alterou, a justificativa e os campos que mudaram (antes → depois)
  E a abertura grava auditRead (entidade antropometria_versoes, "Versões da avaliação física")

Cenário: Paciente bloqueado ou anonimizado
  Então "Editar" não aparece e a action recusa com a mensagem de hoje de carregarPacienteParaEscrita

Cenário: Edição concorrente
  Dado duas abas editando a mesma avaliação
  Quando a segunda salva com o updated_at antigo
  Então vejo "Esta avaliação foi alterada por outra pessoa ou em outra aba. Abra de novo para ver a versão atual." e nada é gravado

Cenário: Campos fixos
  Então a edição não muda paciente, atendimento ligado (consultation_id) nem data de criação

Cenário: Observação (AF-D44)
  Quando informo uma observação com 2.001 caracteres
  Então vejo "A observação tem no máximo 2.000 caracteres." e o que digitei continua lá
  Quando informo uma observação com o caractere NUL
  Então o servidor recusa
  Quando salvo uma observação válida
  Então ela aparece no detalhe e no PDF do prontuário, com as quebras de linha
  E não chega ao portal nem ao resumo da IA (teste de chaves)
```

#### US-338 — Fotos e anexos · **M** (PD-46)

```gherkin
Cenário: Incluir foto
  Quando toco em "Incluir foto" no detalhe
  Então escolho a "Posição" (Frente, Lado direito, Lado esquerdo, Costas, Livre), com as já ocupadas desabilitadas
  E a caixa "O paciente concordou com as fotos desta avaliação." é obrigatória e vem desmarcada a cada envio (nunca pré-marcada)
  Quando envio um PNG de 3 MB com a caixa marcada
  Então a foto é gravada como JPEG sem metadados (sem EXIF nem GPS), com no máximo 2000 px no lado maior
  E vejo "Foto incluída."
  E a linha da foto guarda quem confirmou a concordância e quando (pelo banco)

Cenário: Sem a concordância
  Quando envio sem marcar a caixa
  Então vejo "Confirme que o paciente concordou com as fotos." e nada é gravado

Cenário: Tipos
  Quando envio um HEIC ou um WEBP como foto
  Então vejo "Envie uma foto em JPEG ou PNG."
  Quando envio um DOCX como anexo
  Então vejo "Envie o anexo em PDF, JPEG ou PNG."

Cenário: Tetos
  Dado 5 anexos na avaliação
  Então "Incluir anexo" fica desabilitado com "Esta avaliação já tem 5 anexos."
  Dado 7,5 MB na avaliação
  Quando envio uma foto que fica com 0,8 MB depois da conversão
  Então vejo "Os arquivos desta avaliação passariam de 8 MB. Exclua um arquivo ou envie um menor."
  Quando envio um arquivo de 16 MB
  Então a rota recusa antes de ler o corpo todo com "O arquivo passa de 15 MB."

Cenário: Concorrência
  Dado duas transações incluindo a última foto possível ao mesmo tempo
  Então só uma grava; a outra recebe a mensagem do teto (teste com duas transações)

Cenário: Cota do consultório
  Então o arquivo conta na cota (RN-18) com o tamanho depois da conversão

Cenário: Lista sem imagem
  Então o detalhe lista "Fotos e anexos" sem miniatura: "Foto — Frente · 1,2 MB · incluída em 17/11/2026", "Anexo · PDF · 0,4 MB · incluído em 17/11/2026", "Laudo do equipamento · PDF · …"
  E nenhum nome original de arquivo é mostrado nem gravado

Cenário: Ver fotos
  Quando toco em "Ver fotos"
  Então a página mostra as fotos por posição, com URLs de signFileUrl (5 minutos)
  E grava um auditRead (entidade antropometria_arquivos)
  E o Histórico de acessos mostra "Fotos e anexos da avaliação"

Cenário: Abrir anexo
  Quando toco em "Abrir" num anexo
  Então a rota grava auditRead e redireciona para a URL assinada

Cenário: Excluir
  Quando toco em "Excluir" numa foto e confirmo "Excluir esta foto? Não é possível desfazer."
  Então vejo "Foto excluída." no role="status" fixo da seção "Fotos e anexos" (o refresh não o desmonta) e o arquivo sai junto com a linha (RN-350)
  E com o paciente bloqueado no meio, a exclusão é recusada com a mensagem de carregarPacienteParaEscrita em role="alert", sem engolir o erro

Cenário: Excluir a avaliação com fotos
  Dado uma avaliação com 2 fotos e 1 anexo
  Quando excluo a avaliação
  Então vejo a confirmação "Excluir esta avaliação? As fotos e os anexos dela também serão excluídos. Não é possível desfazer."
  E os 3 arquivos saem antes, e a avaliação sai na transação do último
  E volto à lista (`?ok=excluida`) com "Avaliação excluída." no role="status" sempre montado

Cenário: Sem compartilhar
  Então nenhuma tela tem "Compartilhar", "Baixar todas" ou "Antes e depois"

Cenário: Paciente bloqueado
  Então "Incluir foto" e "Incluir anexo" não aparecem e a rota recusa (carregarPacienteParaEscrita); "Ver fotos" continua para a nutricionista

Cenário: Arquivo de outro paciente (RN-349)
  Dado o id de um arquivo ou de uma avaliação de outro paciente do mesmo consultório
  Quando abro a rota do anexo, "Ver fotos" ou "Comparar fotos" com o id do paciente da URL
  Então recebo 404 e nenhum auditRead é gravado
```

#### US-339 — Comparar fotos · **S** (PD-46)

```gherkin
Cenário: Duas avaliações lado a lado
  Quando toco em "Comparar fotos" na Evolução
  Então escolho "Primeira avaliação", "Segunda avaliação" (opções "dd/mm/aaaa · Fase · método") e "Posição" (padrão: a primeira e a última avaliação com foto em "Frente")
  E com a mesma avaliação nos dois, vejo "Escolha duas avaliações diferentes." em role="alert" junto do select
  E vejo as duas fotos lado a lado, cada uma com a data e a fase
  E a abertura grava auditRead (entidade antropometria_arquivos)

Cenário: Só na tela (critério negativo)
  Então a página não tem link de download, atributo download, botão de impressão nem montagem gerada
  E o contêiner das imagens tem print:hidden, e só na impressão aparece "As fotos não são impressas por esta tela." (teste em renderToStaticMarkup da página, sem tocar o impressao.test.ts do layout)
  E as imagens têm a URL assinada de 5 minutos, com o rodapé "As imagens expiram depois de 5 minutos. Recarregue a página para vê-las de novo."
  E o texto "As fotos aparecem só nesta tela. O sistema não oferece download, impressão nem compartilhamento da comparação." aparece acima delas

Cenário: Sem fotos
  Dado nenhuma avaliação com foto na posição
  Então vejo "Nenhuma avaliação com fotos nesta posição."
```

#### US-340 — Evolução 2 · **M** (PD-40, PD-47)

```gherkin
Cenário: Seletor de séries
  Quando abro "Evolução"
  Então vejo o grupo "Séries" com um fieldset por grupo (Medidas básicas, Circunferências, Composição corporal) e uma caixa por série
  E vêm marcadas por padrão: peso, IMC, "% de gordura — dobras" (id perc_gordura), cintura, abdome e quadril
  E a escolha fica no localStorage do navegador (com try/catch; sem ele, volta ao padrão)
  E uma série marcada com um só registro mostra "Esta série tem só um registro." no lugar do gráfico

Cenário: % de gordura por método
  Dado avaliações por dobras e por bioimpedância
  Então a Evolução mostra "% de gordura — dobras" e "% de gordura — bioimpedância" como séries separadas (AF-D6)

Cenário: Fase
  Então a tabela "Primeira e última" ganha a coluna "Fase" e o filtro "Fase"
  E os pontos de gestação e os estimados ficam marcados no gráfico pela marca do ponto (formato distinto, no <title> e na coluna "Observação" da tabela "Ver os dados em tabela"; "Gestante" e "estimado" em texto, além da cor)
  E com um filtro de fase sem avaliação, vejo "Nenhuma avaliação desta fase."

Cenário: Diferença só na mesma fase
  Dado a primeira avaliação como Gestante e a última como Adulto
  Então a coluna "Diferença" mostra "Fases diferentes" no lugar do número
  E com o filtro "Fase: Adulto" a diferença é calculada entre a primeira e a última avaliação de adulto

Cenário: Comparar fotos
  Então o link "Comparar fotos" aparece só se houver avaliação com foto
```

#### US-341 — App do paciente e resumo da IA com listas fechadas · **M** (AF-D4, AF-D5)

**Como** dona do produto, **quero** que nada novo da avaliação física apareça no app ou saia para a IA sem decisão,
**para** manter o peso oculto, a linguagem neutra e o que a autorização de IA descreve.

```gherkin
Cenário: Lista fechada no app
  Dado uma avaliação "cheia" (20 circunferências, diâmetros, bioimpedância, fase, observação, estimados)
  Então o app recebe só peso, IMC, % de gordura (com a opção do consultório) e as circunferências de CIRCUNFERENCIAS_DO_APP
  E nenhuma outra chave chega à resposta do portal (teste de chaves em portal/evolucao.test.ts e jornada.test.ts)

Cenário: Sem regressão no app
  Dado uma avaliação nova com "Braço relaxado — Direito"
  Então o app mostra a série "Braço relaxado (direito)" (sucessora do "Braço" de hoje)
  E a série antiga "Braço" continua separada, com os pontos antigos; um ponto só passa para a sucessora quando a nutricionista diz o lado na edição (AF-D51)

Cenário: % de gordura só de dobras
  Dado uma avaliação por bioimpedância com 24 %
  Então o app não recebe esse ponto de % de gordura, e a série do app não mistura métodos
  E a resposta do portal não tem nenhuma série perc_gordura_* (só perc_gordura, de dobras)

Cenário: Estimados fora
  Dado uma avaliação com peso ou altura estimados
  Então o app não recebe o peso nem o IMC dessa avaliação (emenda E-6)

Cenário: Gestante
  Dado uma avaliação com fase Gestante
  Então o app não recebe o IMC dessa avaliação; o peso segue a regra de hoje (RN-203)
  E a diferença do app só compara pontos da mesma fase; sem diferença, a linha mostra "—"
  E a faixa do Hoje não compara pesos de fases diferentes (emenda E-7)

Cenário: Leitura própria do portal
  Então o portal lê as avaliações por avaliacoesParaOPortal (colunas explícitas), nunca por listarAntropometrias
  E abrir "Todas as medidas" grava um auditRead de antropometria com o paciente (teste em portal/evolucao.test.ts)

Cenário: Resumo da IA
  Então o resumo envia circunferencias_cm só com CIRCUNFERENCIAS_DA_IA, gordura_pct só de dobras, peso, altura e IMC nulos quando estimados e IMC nulo na avaliação de gestante
  E nunca diâmetros, bioimpedância, fase, gestação, observação, fotos ou anexos (teste em campos-enviados.test.ts)
  E a autorização de IA continua na versão 1.1
```

#### US-342 — Avaliação na cópia dos dados, no bloqueio, na anonimização e no prontuário · **M** (LGPD)

```gherkin
Cenário: Cópia dos dados
  Quando o titular pede "Baixar meus dados"
  Então o dados.json traz, em antropometria, método, protocolo, fase, gestação, diâmetros, bioimpedância, Weltman, altura do joelho, as marcas de estimado, a observação e a versão das fórmulas
  E, dentro de cada item de "antropometria", "versoes" com data, versão e os valores anteriores; a justificativa só na cópia da equipe (escopo equipe), nunca na do titular
  E, dentro de cada item, "arquivos" com data, tipo, posição e o caminho no ZIP (emenda E-5)
  E o ZIP traz a pasta avaliacoes/AAAA-MM-DD_<n>/ com as fotos e os anexos, também com o peso oculto (RN-204)

Cenário: Ordem no teto do ZIP
  Dado o teto do ZIP baixo no teste
  Então os laudos, os PDFs assinados e os termos entram antes das fotos e dos anexos da avaliação
  E o que ficou de fora aparece na lista "não foram no ZIP"

Cenário: Bloqueio
  Dado o pedido de exclusão atendido
  Então fotos e anexos da avaliação ficam (são prontuário) e o texto da aba Privacidade não muda

Cenário: Anonimização
  Dado um paciente bloqueado com 2 fotos, 1 anexo e o prazo vencido
  Quando a anonimização roda
  Então apagarArquivosDasAvaliacoes apaga cada arquivo com a linha no naMesmaTransacao, antes do laço de anexosDoPaciente
  E não sobra linha em anthropometry_files nem arquivo em /data
  E uma foto incluída no meio desfaz a transação ("arquivo de avaliação novo durante a anonimização")
  E a avaliação, as versões e os cálculos ficam (prontuário desidentificado), com a justificativa trocada por "Texto removido na anonimização." e a observação anulada, na avaliação e nas versões (AF-D48)
  E um paciente já anonimizado que ainda tenha linha em anthropometry_files (volta atrás de imagem) perde o arquivo e a linha na varredura do dia seguinte (rede de segurança)

Cenário: PDF do prontuário
  Então o PDF lista as avaliações agrupadas por fase (Adulto, Idoso, Gestante), na ordem da data dentro de cada grupo, com as medidas medidas ou digitadas, o método e "(estimado)" onde houver
  E mostra "3 fotos, 1 anexo" sem imprimir imagem
  E não imprime classificação, faixa de peso, fracionamento nem energia para o objetivo

Cenário: Guarda das colunas decididas
  Então avaliacao-colunas-decididas.test.ts fica verde: cada coluna nova e cada chave de jsonb tem destino decidido em exportação, anonimização, IA e portal
```

#### US-343 — 11 fórmulas de gasto energético · **M** (PD-48)

```gherkin
Cenário: Tabela lado a lado
  Quando abro "Gasto energético", aba "Adulto"
  Então a tabela "Comparação das fórmulas" tem uma linha por fórmula validada da aba, com "Fórmula" (nome e ano), "TMB", "GET", "Referência" e "Usar"
  E a referência curta das quase duplicadas explica a diferença ("Equações de Schofield, só peso, coeficientes arredondados" na FAO/OMS (1985))

Cenário: Fórmula que não se aplica
  Dado um paciente sem avaliação com composição corporal
  Então a linha "Katch-McArdle (1996)" mostra "—" e "Precisa de uma avaliação com composição corporal."
  Dado um paciente de 18 anos
  Então as linhas do EER mostram "—" e "Precisa de 19 anos ou mais."
  Dado um paciente de 64 anos
  Então a linha "Henry e Rees (1991)" mostra "—" e "Sem equação para esta faixa etária." (o código não calcula a partir de 60 anos; as faixas de 18 a 30 e de 30 a 60 anos aguardam conferência da fonte; a fórmula segue desligada)

Cenário: EER
  Quando escolho "EER/IOM (2005)"
  Então "Nível de atividade" (Sedentário, Pouco ativo, Ativo, Muito ativo) fica obrigatório
  E o resultado mostra só o GET, com "O EER já é o gasto total: o fator de atividade, as atividades e o fator de injúria não se aplicam."
  E fator, atividades e injúria ficam desabilitados com esse motivo

Cenário: MLG da avaliação
  Dado a última avaliação, de 17/11/2026, sem composição, e a última com %G, de 10/11/2026 (dobras, Jackson e Pollock 7 dobras)
  Então o peso e a altura vêm da avaliação de 17/11/2026, e Katch-McArdle mostra "Massa livre de gordura: 58,4 kg, da avaliação de 10/11/2026 (dobras — Jackson e Pollock, 7 dobras)", numa linha sempre visível (AF-D49)
  E o servidor confere que a avaliação da MLG é do próprio paciente e tem %G, e calcula a MLG; um mlg vindo do formulário é ignorado
  E grava anthropometry_id = a de 17/11/2026 e mlg_anthropometry_id = a de 10/11/2026

Cenário: Peso estimado
  Dado a última avaliação com peso estimado
  Então o campo "Peso" vem com 71,0 e "(estimado)" visível, e o cálculo grava peso_estimado = true
  Quando troco o peso à mão
  Então a marca sai e o servidor grava peso_estimado = false (a marca só vale com o valor igual ao da avaliação)

Cenário: Sem avaliação
  Dado um paciente sem avaliação
  Então peso e altura ficam vazios e editáveis, e o cálculo funciona como hoje
  E o estado vazio tem o texto e o link "Registrar avaliação", e Katch-McArdle e Tinsley com MLG mostram "Precisa de uma avaliação com composição corporal."

Cenário: Aviso de população
  Dado um paciente de 80 anos
  Então "Mifflin-St Jeor (1990)" mostra "Fora da população em que a fórmula foi criada (19 a 78 anos)." sem bloquear
  Dado IMC 31 no EER/IOM (2005)
  Então vejo o aviso de população "IMC de 25 ou mais: o app calcula o EER com a mesma equação das demais faixas." (aviso neutro, que não afirma nada sobre o relatório; AF-D23)

Cenário: Salvar
  Quando toco em "Salvar cálculo"
  Então o servidor grava a fórmula, versao_formula, os insumos e o resultado com 6 casas
  E "Cálculos salvos" mostra kcal inteiros (RN-14) e o nome com ano

Cenário: Gestante
  Dado a última avaliação como Gestante com 20 semanas
  Então só "EER/IOM (2005)" tem resultado, com "Acréscimo do 2º trimestre: 340 kcal (IOM, 2005)" (valor conferido em 13/12/2026: IOM 2005 e relatório do IOM de 2009)
  E as outras linhas mostram "Na gestação, o sistema não calcula esta fórmula." (emenda E-4)
```

#### US-344 — Aba Atleta, atividades e fator de injúria · **S** (PD-49)

```gherkin
Cenário: Filtro Atleta (AF-D53)
  Quando escolho "Atleta" no grupo de opções "Mostrar fórmulas para" (Adulto, Atleta)
  Então a tabela mostra Katch-McArdle (1996), Tinsley com MLG (2019) e Tinsley com peso (2019), sem recarregar a página nem perder o que digitei
  E se a fórmula marcada em "Usar" ficou escondida, ela é desmarcada e vejo isso em role="status"
  E as duas de Tinsley só aparecem nessa aba, com "Criada com atletas de físico (27 pessoas)."

Cenário: Atividades
  Quando toco em "Incluir atividade" e escolho "Musculação" (MET da lista validada), 60 minutos por dia, 3 dias por semana
  Então vejo a parcela diária em kcal, somada ao GET
  E o foco vai para o primeiro campo da linha nova; ao remover uma linha, o foco volta para "Incluir atividade"
  E o aviso "Ao somar atividades, o fator de atividade vai até {teto} e não inclui o exercício." (emenda E-4)
  Quando o fator de atividade passa do teto com uma atividade
  Então vejo "Com atividades somadas, o fator de atividade vai até {teto}." e não salva
  E o teto e a fonte vêm da mesma linha validada da P-08; sem eles, a seção "Atividades físicas" não aparece e o servidor recusa com "Atividade indisponível." (RN-360)

Cenário: Até 10 atividades
  Dado 10 atividades
  Então "Incluir atividade" fica desabilitado

Cenário: Fator de injúria
  Então "Incluir fator de injúria" vem desligado
  Quando ligo, escolho "Cirurgia eletiva" e informo 1,15
  Então GET = TMB × fator de atividade × 1,15 + atividades
  Quando informo um valor fora da faixa do motivo
  Então vejo "O fator para Cirurgia eletiva vai de {a} a {b}."
  E a ajuda diz "Uso clínico. Escolha o valor dentro da faixa da referência (Long et al., 1979)."

Cenário: Gravado
  Então atividades e injúria aparecem em "Cálculos salvos" e na exportação
```

#### US-345 — Energia para o objetivo e regra de bolso · **M** (PD-50)

```gherkin
Cenário: Energia para o objetivo
  Quando informo "Peso desejado" 70 kg e "Prazo" 90 dias com o GET de 2.300 kcal e o peso atual de 76 kg
  Então vejo "Energia para chegar a 70 kg em 90 dias: 1787 kcal/dia (estimativa)"
  E a premissa "Conta com 7.700 kcal por kg de peso (Wishnofsky, 1958). Essa conta superestima a perda ao longo do tempo (Hall, 2008 e 2011)."

Cenário: Abaixo da TMB
  Dado que o resultado ficou abaixo da TMB de 1650 kcal
  Então vejo "O valor ficou abaixo da TMB estimada (1650 kcal)." sem bloquear nem julgar
  E no EER, sem TMB, esse aviso não aparece

Cenário: Gravado no cálculo
  Quando salvo o cálculo
  Então peso_desejado_kg, prazo_dias e energia_objetivo são gravados; o get continua sendo o GET

Cenário: Usar como meta
  Dado um cálculo com objetivo de 1787 kcal
  Quando abro "Usar como meta" no editor do plano
  Então a opção é "Energia para o objetivo (estimativa) · Mifflin-St Jeor (1990) · 17/11/2026 · 1787 kcal"
  Dado um cálculo com objetivo de 400 kcal
  Então a opção oferece o GET, e o objetivo aparece só como informação (meta de 500 a 10.000)
  E a meta só muda quando a nutricionista escolhe; ela continua editável

Cenário: Regra de bolso
  Dado a tabela da regra de bolso validada pela Debby
  Então vejo as faixas em kcal por kg de peso atual, com a fonte, e nada é gravado
  Dado a tabela não validada
  Então a seção não aparece

Cenário: Fora do app
  Então peso desejado, prazo, energia para o objetivo e regra de bolso não aparecem no app (teste)
```

---

## 6. Regras de negócio

### 6.1 Regras

| ID | Regra |
|---|---|
| RN-330 | **Acesso.** Só a sessão `nutri` grava avaliação, versão, arquivo e cálculo. `anthropometry_files` e `anthropometry_versoes` são `staff_only`. Nada entra em `PUBLICO_LIBERADO` nem em `PACIENTE_ESCREVE`, e o admin nunca consulta. A sessão de paciente lê `anthropometry` só por `avaliacoesParaOPortal` (colunas explícitas, AF-D41). As funções do módulo de arquivos e de versões conferem `ctx.role === 'nutri'` antes da transação (numa sessão de paciente, `staff_only` devolveria vazio em silêncio). As exceções são as do `worker`: exportação, PDF e anonimização |
| RN-331 | **Circunferências.** Os ids são os de `GRUPOS_DE_CIRCUNFERENCIA` (§9.7), de 5 a 300 cm, com 1 casa. Os ids `cintura`, `abdome` e `quadril` não mudam. Os ids legados `braco`, `coxa` e `panturrilha` são só de leitura: o serviço recusa gravá-los numa avaliação nova. Na edição de uma avaliação com id legado, "Lado" = Direito ou Esquerdo leva o valor para a sucessora com aquele lado (`braco` → `braco_relaxado_d/e`, `coxa` → `coxa_d/e`, `panturrilha` → `panturrilha_d/e`), se o campo de destino estiver vazio; senão, recusa com "O lado {lado} já tem {medida}. Apague um dos valores.". "Não sei" mantém o legado. O legend avisa que a medida antiga passa a "relaxado" ("Medida antiga sem lado: Braço. Ela passa a Braço relaxado. Lado:"); `SUCESSORA_DA_LEGADA` dá o prefixo, e o serviço anexa `_d`/`_e`. A versão anterior guarda o valor de antes (RN-342) |
| RN-332 | **Diâmetros e altura do joelho.** `diametros_cm` aceita só `punho` e `femur`, de 3 a 20 cm, com 1 casa. `altura_joelho_cm` vai de 30 a 70 cm, com 1 casa. Chave desconhecida é recusada |
| RN-333 | **Um método de composição por avaliação** (AF-D8, AF-D42). `metodo_composicao` vale `nenhum`, `dobras`, `bioimpedancia` ou `weltman`. O serviço grava só os dados do método escolhido e esvazia os outros (`dobras_mm`, `protocolo`, `densidade`, `bioimpedancia`, `weltman_cm`). O banco garante o mesmo nas linhas com método (CHECKs da §9.1). **Gestante** (AF-D47): só `nenhum` ou `bioimpedancia`; o serviço e um CHECK recusam `dobras` e `weltman` com `fase = 'gestante'`, com o texto factual de `gestanteSemDobras` (sem imperativo). A bioimpedância da gestante mostra o aviso `biaGestante`. `fase` e `metodo_composicao` são gravados juntos (CHECK: a linha nova tem os dois) |
| RN-334 | **Dobras.** São 9 (`DOBRAS`: bíceps, tríceps, subescapular, axilar média, peitoral, abdominal, supra-ilíaca, coxa, panturrilha medial), de 1 a 100 mm, com 1 casa. "Peitoral" é o "tórax" dos protocolos (o id fica). Cada protocolo exige as dobras dele, por sexo, para calcular. Sem elas, a avaliação é gravada sem %G e com o aviso de hoje. Trocar o protocolo não apaga dobras. Densidade com 5 casas e %G com 2 (como hoje). Faulkner dá o %G direto, com `densidade` nula. Durnin & Womersley escolhe os coeficientes pela faixa etária na data. Petroski da mulher usa peso e altura. A conversão de densidade em %G é a de Siri, e o detalhe diz isso |
| RN-335 | **Bioimpedância** (`CAMPOS_BIA`, §9.7). `equipamento` obrigatório, de 2 a 60 caracteres, sem NUL nem quebra de linha. `jejum` vale `sim`, `nao` ou nulo. O % de gordura é obrigatório e vai para `perc_gordura`. Os percentuais vão de 0 a 100. Massas (gorda, magra, água, óssea, residual, muscular) de 0 até o peso da avaliação. `gordura_visceral_nivel` é inteiro de 1 a 59 (nível do equipamento, não %, AF-D50; rótulo e faixa a conferir na P-08). `idade_metabolica` vai de 10 a 120 anos. Se massa gorda + massa magra diferir do peso em mais de 1 kg, aparece um aviso que não bloqueia. Nenhum valor do equipamento recebe classificação do sistema |
| RN-336 | **Weltman** (AF-D40). `weltman_cm` aceita só `abdome_1` (entre o xifoide e a cicatriz umbilical) e `abdome_2` (na cicatriz umbilical), de 30 a 250 cm, os dois obrigatórios. A conta usa a média. Os coeficientes por sexo foram conferidos nos abstracts originais (P-08, 13/12/2026: Weltman, Seip e Tran 1987; Weltman et al. 1988); os abstracts só dizem "abdome 1 e abdome 2", e o sítio exato de cada um segue como a spec o descreve, a conferir no texto completo. Com IMC abaixo de 30, aparece o aviso de população |
| RN-337 | **% de gordura** (AF-D6). No painel, `perc_gordura` vale para os três métodos e aparece sempre com o método (cabeçalho, lista, detalhe, Evolução, PDF). `densidade` só existe em dobras com densidade. No app e na IA, só vale o %G de avaliação com método `dobras` ou de linha legada com protocolo `jp3`/`jp7` (RN-345, RN-346) |
| RN-338 | **Linha legada** (AF-D7). `metodo_composicao` nulo é derivado do protocolo por `metodoDaAvaliacao(row)`: `jp3`/`jp7` → `dobras`; `nenhum` com %G → impossível hoje, e o teste confere; senão, `nenhum`. `fase` nula é derivada por `faseDaAvaliacao(row, nascimento)`: 60 anos ou mais na data → `idoso`; senão, `adulto`. **Todo leitor** decide pelos dois helpers: `ficha/cabecalho.ts`, `ia/resumo-dados.ts`, `pacientes/evolucao.ts`, `gasto-energetico.ts`, `exportacao-job.ts`, `prontuario-pdf.tsx`, `portal/jornada.ts` (e `portal/avaliacoes.ts`). Selecionar a coluna é livre. O teste de busca falha se um arquivo de `src/` (fora de `ferramentas-avaliacao.ts` e do serviço de gravação) **comparar ou usar direto** o valor cru: `metodoComposicao\s*(===\|!==\|==\|\?\?)`, `eq(anthropometry.metodoComposicao`, `eq(anthropometry.fase` e `\.fase\s*(===\|!==)` em linhas de `anthropometry` (o `energy_calcs.fase` do PR 3 fica fora da busca) |
| RN-339 | **Ferramentas calculadas na leitura** (AF-D10). Classificação do IMC (adulto: OMS; idoso: Lipschitz; gestante: só o IMC pré-gestacional pela OMS), relação cintura/quadril com o ponto de corte por sexo, faixa de peso pelo IMC, superfície corporal (Mosteller) e fracionamento: só no painel, nunca gravados. O texto diz "segundo {referência}". Nunca "diagnóstico", nunca "risco aumentado" sozinho, nunca "peso ideal", "recomendado" ou "meta", nem imperativo sobre conduta ("use só", AF-D47) (teste de texto em `MSG_ANTROPO`). Ferramenta com `validada: false` não aparece |
| RN-340 | **Medida estimada** (AF-D12). Altura e peso estimados por Chumlea entram nos campos da avaliação com `altura_estimada`/`peso_estimado = true` e aparecem com "(estimado)" em toda saída do painel: lista, detalhe, cabeçalho da ficha, Evolução (ponto marcado), PDF do prontuário, exportação e tela do gasto. O cálculo de gasto grava a marca (só quando o valor enviado é o da avaliação, AF-D49). No formulário, "Usar valor estimado" leva o foco ao campo e escreve "(estimado)" no rótulo (`aria-describedby`); editar o valor à mão limpa a marca. O editor do plano recebe `pesoEstimado` de `contextoDoPaciente` (AF-D52). O app e a IA não recebem o peso, a altura nem o IMC dessa avaliação. Chumlea usa o lado que a referência define (conferido na P-08) e não cai no outro lado em silêncio |
| RN-341 | **Fase da vida** (AF-D2, AF-D13). Vale `adulto`, `idoso` ou `gestante`; o padrão vem da idade na data (60 anos ou mais → idoso) e é editável. `gestante` só com `patients.sexo = 'F'`; com sexo nulo, a opção aparece desabilitada com o motivo. Na gestante, `idade_gestacional_dias` (7 a 300) e `peso_pre_gestacional_kg` (30 a 300) são obrigatórios, e fora dela são nulos (CHECK). "Calcular pela DUM" só preenche semanas e dias; a DUM não é gravada |
| RN-342 | **Editar com versão** (AF-D31). `editarAntropometria` trava o paciente (`carregarPacienteParaEscrita`, que recusa bloqueado e anonimizado) e a avaliação (`FOR UPDATE`). Confere o `updated_at` enviado pelo formulário (concorrência otimista). Usa o mesmo validador do registro e exige a justificativa (5 a 500 caracteres, sem NUL). Na **mesma transação**, grava em `anthropometry_versoes` a linha de antes (colunas clínicas da §9.3) com `versao` = maior + 1 e faz o UPDATE com `versao_formulas` atual e o %G recalculado. Ficam fixos `id`, `tenant_id`, `patient_id`, `consultation_id` e `created_at` (gatilho, 42501). O banco exige a versão (AF-D57): o gatilho de UPDATE recusa com 42501 a mudança de coluna clínica sem uma linha de `anthropometry_versoes` desta avaliação, com a `versao` máxima, gravada nesta transação (`alterado_em >= transaction_timestamp()`), salvo dentro de `app_anonimizar_avaliacoes` (AF-D48), e grava `updated_at := clock_timestamp()`. Edição sem mudança nenhuma é recusada com "Nada foi alterado." |
| RN-343 | **Versões.** `anthropometry_versoes` é só de inclusão (`REVOKE UPDATE, DELETE, TRUNCATE`; `SO_INSERE` no isolamento); sai só junto com a avaliação, pela FK em cascata, que roda como dono da tabela, sem a RLS forçada nem o REVOKE (AF-D55; R-334 fechado). Só `app_anonimizar_avaliacoes` (SECURITY DEFINER, contexto `worker`) altera a justificativa e a observação dela (AF-D48). `alterado_por` e `alterado_em` são gravados pelo gatilho (`app_current_user()`, `clock_timestamp()`). "Versões anteriores" chama `auditRead` (entidade `antropometria_versoes`) |
| RN-344 | **Observação** (AF-D44). Texto livre opcional, de 1 a 2.000 caracteres, sem NUL. Fica só no painel e no PDF do prontuário. Vai na exportação e **nunca** vai à IA nem ao app. Na anonimização, é anulada (AF-D48). A ajuda é "Não escreva aqui o que já está nos campos. Até 2.000 caracteres." |
| RN-345 | **App do paciente** (AF-D4, AF-D6, AF-D41, AF-D51). Séries e medidas permitidas, por id exato (nunca por prefixo): `peso`, `imc`, `circ_<id>` só para os ids de `CIRCUNFERENCIAS_DO_APP` e `perc_gordura` (com a opção do consultório), que é a série de dobras (RN-355). As séries `perc_gordura_bioimpedancia` e `perc_gordura_weltman` nunca vão ao app. Pontos de avaliação com peso ou altura estimados ficam fora das séries de peso e de IMC. O IMC de avaliação com `fase = 'gestante'` fica fora. `diferencas()` no portal só compara pontos da mesma fase; a linha sem diferença mostra "—" (o "Fases diferentes" do painel não vai ao app, que não revela a fase), e o estado vazio só aparece quando nenhuma série tem 2 pontos; a variação de peso da mini-jornada do Hoje só compara o primeiro e o último peso da mesma fase, senão mostra o texto das consultas (emenda E-7). Nenhuma série fora de `CIRCUNFERENCIAS_DO_APP` (que inclui as 6 sucessoras com lado), massa em kg, diâmetro, fase, classificação, objetivo, foto ou anexo. A série legada e a sucessora não se juntam no app (AF-D51). `avaliacoesParaOPortal` chama `auditRead` (entidade `antropometria`) na mesma transação quando devolve linha, como hoje. O "Não mostrar peso no app" (RN-203) continua valendo por cima. O cartão "No app" da ficha (18 PR 2) ganha a ressalva das avaliações que não mandam ponto (§4.1) |
| RN-346 | **Resumo da IA** (AF-D5). `circunferencias_cm` leva só os ids de `CIRCUNFERENCIAS_DA_IA` presentes. `gordura_pct` só de dobras (senão, nulo). Peso, altura e IMC daquela avaliação nulos quando o peso **ou** a altura for estimado (os três juntos, como no app: a RN-340 prevalece sobre a leitura campo a campo; emenda E-6). O IMC de avaliação com `fase = 'gestante'` sai nulo, como no app (RN-345); a fase não vai (mandá-la fica para o E-09, se o dono quiser). A linha "Gordura corporal" da tabela de dados usados só compara pontos de dobras. Nunca diâmetros, bioimpedância, Weltman, fase, gestação, observação, versões, fotos ou anexos. Com o EER, `tmb_kcal` e `fator_atividade` saem nulos (PR 3); nas fórmulas que usam a MLG, `tmb_kcal` e `get_kcal` nulos; com injúria ou atividades, `tmb_kcal` e `fator_atividade` nulos (emenda E-10); o nível de atividade, as atividades, a injúria, a MLG e o objetivo nunca vão à IA (teste de chaves). Nada muda na autorização (versão 1.1) |
| RN-347 | **Fotos e anexos: tipos e tetos** (AF-D15). Foto: JPEG ou PNG (pelo conteúdo), convertida em JPEG sem metadados, lado maior de no máximo 2.000 px, qualidade 80, `limitInputPixels`. Anexo e laudo do equipamento: PDF, JPEG ou PNG; JPEG e PNG também saem sem metadados. Entrada: no máximo 15 MB por arquivo, conferidos pelo `content-length` e pela leitura limitada do corpo antes de converter. Por avaliação: 5 fotos (uma por posição), 5 anexos (o laudo conta; no máximo 1 laudo) e **8 MB somados depois da conversão**. Cota do consultório (RN-18) com os bytes gravados. Teto conferido com a avaliação travada (RN-368) |
| RN-348 | **Concordância com as fotos** (AF-D18). Cada envio de foto exige a caixa "O paciente concordou com as fotos desta avaliação.". A caixa vem desmarcada a cada envio (nunca pré-marcada), e cada foto grava a própria concordância. O gatilho grava `concordancia_por` e `concordancia_em` com a sessão e o relógio do banco, e o CHECK exige os dois na foto e nulos no anexo. Não é consentimento LGPD (a base é o art. 11, II, "f"). É o registro de que o paciente foi informado (Res. CFN 599/2018, art. 19, até 22/01/2027; Res. CFN 856/2026, art. 22, a partir de 23/01/2027, a conferir no texto oficial) |
| RN-349 | **Ver, abrir, comparar.** Toda leitura de `anthropometry_files` filtra `patient_id` = o paciente da URL e `anthropometry_id` = a avaliação da URL (e `id` = o arquivo, na rota do anexo); sem casar, 404 sem `auditRead` (a RLS não separa pacientes dentro do consultório). Só por `signFileUrl` (5 minutos). `fotosDaAvaliacao`, `compararFotos` e a rota do anexo chamam `auditRead` (entidade `antropometria_arquivos`) a cada abertura. A lista de fotos e anexos do detalhe (posição, tipo, tamanho, data; sem miniatura nem URL) sai dentro da leitura auditada do detalhe e não chama `auditRead` próprio. Nenhuma tela monta, baixa ou imprime comparação. Não se grava nem se mostra o nome original do arquivo |
| RN-350 | **Excluir arquivo e avaliação.** O `naMesmaTransacao` de cada arquivo (exclusão unitária e da avaliação) começa com `carregarPacienteParaEscrita(tx, patientId)` e `select … from anthropometry where id = … and patient_id = … for no key update`, e devolve `false` (nada apagado) se o paciente estiver bloqueado ou a avaliação não existir; a action devolve o erro em `role="alert"`, sem engolir. Excluir um arquivo: `apagarArquivo`, com a linha de `anthropometry_files` removida no `naMesmaTransacao`. Excluir a avaliação (`excluirAntropometria`): trava paciente → avaliação. Cada arquivo sai no seu `apagarArquivo`, e a avaliação sai no `naMesmaTransacao` do último (linha travada; o teste confere que não sobrou ponteiro), como no `excluirConteudo`. Sem arquivo, o DELETE é direto. As versões saem pela cascata da FK. A exclusão continua física (desvio NGS1.12.03 registrado, §11) |
| RN-351 | **Fotos e anexos fora da IA e do app.** No banco, a política `paciente_arquivos` de `stored_files` também esconde os tipos `avaliacao_foto` e `avaliacao_anexo` da sessão de paciente (AF-D58). No código, nenhum arquivo de `src/modules/ia/**`, `src/modules/portal/**` nem `src/app/p/**` importa `avaliacao-arquivos` ou lê `anthropometry_files`, e nenhum contém o texto `avaliacao_foto`, `avaliacao_anexo` ou `anthropometry_files` (guarda de importação e de texto). O titular os recebe pela exportação |
| RN-352 | **Bloqueio e anonimização** (AF-D19). No pedido de exclusão (bloqueio), fotos e anexos **ficam**, como prontuário (Res. CFN 594, art. 1º, "imagens"). Na anonimização (`anonimizarVencidos`), um passo próprio, `apagarArquivosDasAvaliacoes(ctx, id, deps)`, **ligado já no PR 1** (no-op até o PR 2 gravar arquivos; protege a volta atrás do PR 2 para o PR 1), roda depois de `apagarTermosDeAutorizacao` e **antes** do laço de `anexosDoPaciente`. Cada arquivo sai no seu `apagarArquivo`, com a linha no `naMesmaTransacao` (FK `NO ACTION`). Depois do UPDATE do paciente, `arquivosDeAvaliacaoRestantes(tx, id)` desfaz tudo se algo sobrou. `anexosDoPaciente` **não** recebe os tipos novos. Na transação do UPDATE do paciente, `app_anonimizar_avaliacoes(patient_id)` (SECURITY DEFINER, contexto `worker`, titular bloqueado, molde da `app_anonimizar_documentos`; no PR 1) troca a justificativa de cada versão por "Texto removido na anonimização." (dentro dos 5 a 500 caracteres do CHECK), tira a chave `observacao` de `anthropometry_versoes.dados` e anula `anthropometry.observacao` (AF-D48). A avaliação, as versões (com os valores clínicos, NGS1.12.01) e os cálculos ficam, como o resto do prontuário desidentificado. **Rede de segurança:** a varredura diária, no molde de `apagarFotosDosBloqueados`, apaga por `apagarArquivo` com `naMesmaTransacao` as linhas de `anthropometry_files` (e os arquivos) de paciente com `anonimizado_em` preenchido, resíduo de uma volta atrás para imagem anterior ao PR 1 (R-346) |
| RN-353 | **Exportação** (AF-D43). O `dados.json` traz, em `antropometria`, as colunas novas da §9.1 (`protocolo` com o id e `protocoloRotulo` com o rótulo; nos `jsonb` de circunferências, dobras e bioimpedância, os ids gravados como chave, sem tradução; emenda E-5), e também, dentro de cada item (`antropometria[i]`), `versoes` (data, versão e valores anteriores nos dois escopos; a **justificativa** só no escopo `equipe`, nunca no `titular`: texto da equipe, com os precedentes do motivo de cancelamento da nutricionista, comentário de `consultas` em `exportacao-job.ts`, e do `motivo_retificacao` do Plano 13, que não vai na cópia do titular; se o E-09 mandar incluir, entra em `versoes` sem migration, só no `montarDados`) e `arquivos` (data, tipo, posição, caminho no ZIP ou "fora do ZIP"; os dois escopos). As duas tabelas são `staff_only` e entram no `dados.json`: a T8 ajusta o comentário "menos as staff_only" (`exportacao-job.ts:326`) para citar a exceção, junto com o do Plano 22 no rebase. Em `gastoEnergetico`, as colunas da §9.4 (PR 3). O ZIP tem a pasta `avaliacoes/AAAA-MM-DD_<n>/`, com nomes gerados (`frente.jpg`, `anexo-1.pdf`, `laudo-equipamento.pdf`). As fotos e os anexos entram no teto **depois** dos laudos, dos PDFs assinados e dos termos em papel. Tudo vale também com o peso oculto (RN-204) |
| RN-354 | **PDF do prontuário** (AF-D32, AF-D37). As avaliações saem agrupadas por fase (Adulto, Idoso, Gestante; a fase nula pelo `faseDaAvaliacao`), na ordem da data dentro de cada grupo. Imprime só o medido ou o digitado: medidas novas, método e protocolo (nome com ano, pela fonte única), fase, gestação, "(estimado)" onde houver, observação (com `wrap`, quebras de linha mantidas) e a contagem "N fotos, N anexos". Nunca imprime imagem, classificação, faixa de peso, fracionamento, superfície corporal nem energia para o objetivo. No gasto, a fórmula sai com o nome e o ano, e o EER sai sem TMB |
| RN-355 | **Evolução** (AF-D37). Séries por grupo (Medidas básicas, Circunferências, Composição corporal). O %G vira uma série por método: o id `perc_gordura` continua sendo a série de dobras (método `dobras` e linhas legadas `jp3`/`jp7`, pelo `metodoDaAvaliacao`), rotulada "% de gordura — dobras", e entram `perc_gordura_bioimpedancia` e `perc_gordura_weltman`. Seleção padrão: peso, IMC, `perc_gordura`, cintura, abdome e quadril. Os legados ficam em séries próprias ("Braço (medida antiga)"). Cada ponto traz a fase. A tabela "Primeira e última" calcula a diferença só entre pontos da mesma fase ("Fases diferentes" no lugar do número) e ganha o filtro de fase. Os pontos de gestação e os estimados ficam marcados: `Ponto` ganha `marca?: string`, e `GraficoLinha` a mostra com formato distinto (não só cor), no `<title>` e na coluna "Observação" da tabela de dados; sem `marca`, a saída é idêntica à de hoje (teste), e as chamadas do portal e da Jornada não mudam |
| RN-356 | **Fórmulas e versões** (AF-D34). Cada protocolo, ferramenta e fórmula de gasto tem `id`, nome com ano, referência curta, população, `versao` e `validada`. A que tem `validada: false` não aparece no seletor nem na tabela, e o servidor a recusa ("Protocolo indisponível." / "Fórmula indisponível."). A avaliação grava `versao_formulas` = a `versao` do protocolo (ou do Weltman) usado no %G, e 1 quando o método não calcula; mudar o coeficiente de um protocolo sobe só a versão dele. O cálculo grava `versao_formula` (a da fórmula). O aviso de população nunca bloqueia ("Fora da população em que a fórmula foi criada ({população})."). Mudar coeficiente = versão nova + teste do exemplo do artigo; a guarda do portão exige um exemplo por equação (sexo × faixa etária de `FAIXAS_DA_FORMULA` × nível de `NIVEIS_ATIVIDADE`, mais `:gestacao` no EER/IOM 2005; emenda E-8); as linhas antigas continuam reproduzíveis pela versão gravada |
| RN-357 | **Fórmula que não se aplica.** Mostra "—" e o motivo, na ordem: aba ("Só na aba Atleta."), gestação ("Na gestação, o sistema não calcula esta fórmula.", `gestacaoNaoCalcula`; emenda E-4), idade ("Precisa de 19 anos ou mais." no EER; "Sem equação para esta faixa etária." quando a referência não cobre a idade), MLG ("Precisa de uma avaliação com composição corporal."), dados do cadastro (mensagem de hoje). O servidor aplica as mesmas regras |
| RN-358 | **EER** (AF-D23). `eer_2005` e `eer_2023` dão o GET direto: `tmb` e `fator_atividade` nulos, `nivel_atividade` obrigatório, sem atividades nem injúria (CHECKs da §9.4). Exigem 19 anos ou mais (CHECK). Com IMC de 25 ou mais, aviso de população até a P-08 escolher a equação. O `eer_2023` não aceita gestante até a P-08 (RN-362) |
| RN-359 | **MLG** (AF-D24, AF-D49). Katch-McArdle e Tinsley com MLG usam a avaliação mais recente com %G, mostrada com a data (`origemMlg`, sempre visível); o formulário manda o id dela num campo oculto. O servidor carrega a avaliação **do próprio paciente** (`withTenant`, `where patient_id = <paciente> and id = <avaliação>`), exige %G e calcula MLG = P × (1 − %G/100) com o peso dessa avaliação, para todos os métodos (na bioimpedância também, não a `massa_magra_kg`). Grava `mlg_kg`, `mlg_metodo` e `mlg_anthropometry_id`. Um valor de MLG vindo do formulário é ignorado. Avaliação de outro paciente ou sem %G → "Escolha uma avaliação deste paciente com composição corporal." |
| RN-360 | **Atividades** (AF-D26). Até 10, da lista fechada `ATIVIDADES` (só as validadas), com minutos por dia (5 a 600) e dias por semana (1 a 7). Parcela diária = Σ (MET − 1) × peso (kg) × (minutos/60) × dias/7, a parcela líquida, sem contar o repouso duas vezes. Com uma atividade ou mais, o fator de atividade vai de 1,00 até o teto validado (1,40 proposto). O teto e a fonte vêm da mesma linha validada da P-08: `ATIVIDADES` só fica `validada` com eles; sem isso, a seção "Atividades físicas" não aparece e o servidor recusa ("Atividade indisponível."). O servidor recusa acima do teto. Não existe no EER. Gravadas em `atividades` como `[{ id, met, minutosDia, diasSemana }]`, com o MET do momento |
| RN-361 | **Fator de injúria** (AF-D27). Vem desligado. Ligado, pede o motivo (código de `FATORES_INJURIA`, só os validados) e o valor dentro da faixa daquele motivo. O teto vem da lista validada, e o CHECK do banco é largo (1,00 a 2,50). GET = TMB × fator de atividade × fator de injúria + atividades. Os dois campos vão juntos (CHECK). Não existe no EER |
| RN-362 | **Gestante no gasto** (AF-D13). Com a avaliação mais recente (a das medidas, AF-D49) em `fase = 'gestante'`, só o `eer_2005` se aplica, com o acréscimo do trimestre derivado de `idade_gestacional_dias` (até 13 semanas e 6 dias: 1º; até 27 semanas e 6 dias: 2º; depois: 3º; acréscimos +0, +340 e +452 kcal, a conferir na P-08). O cálculo grava `fase` e `idade_gestacional_dias`. O `eer_2023` na gestação fica bloqueado até a P-08 trazer a equação do NASEM |
| RN-363 | **Energia para o objetivo** (AF-D28). Peso desejado de 30 a 300 kg e prazo de 7 a 730 dias. Resultado = GET − (P atual − P desejado) × 7.700 ÷ dias (déficit ou superávit). Grava `peso_desejado_kg`, `prazo_dias` e `energia_objetivo` (6 casas), os três juntos ou nenhum (CHECK). Abaixo da TMB, aviso factual sem bloqueio (omitido no EER). A tela mostra a premissa e o limite (§6.2). Sem pisos de 1.200/1.500 kcal (não há fonte) |
| RN-364 | **Usar como meta** (AF-D29). Só no editor do plano (Plano 19), por ação da nutricionista. `meta.ts` oferece `energia_objetivo` quando existe e está entre 500 e 10.000 kcal, rotulado "Energia para o objetivo (estimativa) · {fórmula} · {data} · {n} kcal". Senão, oferece o GET ("{fórmula} · {data} · {n} kcal", como hoje, com o nome e o ano). O contrato `{ id, kcal, rotulo }` não muda |
| RN-365 | **Regra de bolso** (AF-D30). Faixas em kcal por kg de peso atual, para perda, manutenção e ganho, só se a tabela e a fonte forem validadas (`REGRA_DE_BOLSO.validada`). Calculada na tela, nunca gravada, só no painel |
| RN-366 | **`energy_calcs` não se edita nem se apaga** (AF-D38, AF-D56). Sem UPDATE e sem DELETE no código (como hoje); no banco, o gatilho `energy_calcs_imutavel` (PR 3) recusa o UPDATE que mude algo (`NEW IS DISTINCT FROM OLD`, 42501). O DELETE continua só com a RLS (o teste de isolamento apaga). `get` é sempre o GET. O objetivo fica em coluna própria. O peso e a altura do cálculo são o retrato do momento, com as marcas de estimado |
| RN-367 | **Auditoria** (regra 8). Escritas: o gatilho de `anthropometry` (entidade `antropometria`, "Antropometria"), `anthropometry_files` (entidade nova `antropometria_arquivos`, "Fotos e anexos da avaliação"), `anthropometry_versoes` (entidade nova `antropometria_versoes`, "Versões da avaliação física") e `energy_calcs` (`gasto_energetico`). Leituras com `auditRead`: `avaliacaoDetalhada` e `editar` (`antropometria`), `versoesDaAvaliacao` (`antropometria_versoes`), fotos, comparação e anexo (`antropometria_arquivos`). `avaliacoesParaOPortal` (Evolução e Jornada do portal) chama `auditRead` (`antropometria`), como `listarAntropometrias` hoje; se a Evolução e a Jornada a chamarem na mesma requisição, a auditoria fica num ponto só. A lista de avaliações e `medidasRecentes` continuam auditadas como hoje |
| RN-368 | **Ordem de travas.** Paciente (`carregarPacienteParaEscrita`, `FOR UPDATE`) → avaliação (`FOR UPDATE`) → arquivos/versões → tenant (cota, dentro de `salvarArquivo`). Na inclusão de arquivo, o `antesDaReserva` trava paciente e avaliação nessa ordem e confere, sob a trava: paciente ativo, avaliação existente, posição livre, número de anexos e de laudos, soma de bytes já gravados + bytes convertidos ≤ 8 MB. A linha nasce no `registrar` |
| RN-369 | **Textos e log.** Textos em pt-BR nas constantes `MSG_ANTROPO` e `MSG_GASTO` (§6.2). Medidas, valores do equipamento, observação, justificativa, nome do paciente e nome de arquivo nunca vão para log, Sentry ou mensagem de erro (regra 3). O erro loga só o código e o motivo técnico |

### 6.2 Textos de interface (`MSG_ANTROPO`, `MSG_GASTO`)

Os textos de hoje de `MSG_ANTROPO` (`antropometria-constantes.ts:15-24`, sem ponto final) ficam como estão. Os novos
seguem o padrão do Plano 20, com ponto final. Rótulos de fórmula e de protocolo levam nome e ano, e são nossos, não os
do Dietbox.

| Chave | Texto |
|---|---|
| Seções do formulário (`<details>`, a primeira aberta) | "Medidas básicas" · "Fase da vida" · "Circunferências" · "Diâmetros ósseos" · "Composição corporal" · "Ferramentas" · "Observação" (a fase vem logo depois das medidas básicas porque decide o que a composição aceita) |
| Grupos de circunferências | "Membros superiores" · "Tronco" · "Membros inferiores" · atalhos "Ir para Membros superiores" · "Ir para Tronco" · "Ir para Membros inferiores" |
| Circunferências | "Braço relaxado" · "Braço contraído" · "Antebraço" · "Punho" · "Pescoço" · "Ombro" · "Peitoral" · "Cintura" · "Abdome" · "Quadril" · "Panturrilha" · "Coxa" · "Coxa proximal" · lados "Direito" / "Esquerdo" · séries "{medida} (direito)" / "{medida} (esquerdo)" |
| Legado | "{rótulo} (medida antiga, sem lado)" · "Medida antiga sem lado: {rótulo}. Ela passa a {sucessora}. Lado:" · "Direito" · "Esquerdo" · "Não sei (manter como medida antiga)" · erro "O lado {lado} já tem {medida}. Apague um dos valores." · série "{rótulo} (medida antiga)" |
| Diâmetros e joelho | "Diâmetro do punho" · "Diâmetro do fêmur" · "Altura do joelho" · erro "Diâmetro deve estar entre 3 e 20 cm" · "Altura do joelho deve estar entre 30 e 70 cm" |
| Método | legenda "Método" · "Nenhum" · "Dobras cutâneas" · "Bioimpedância" · "Weltman (circunferências)" · aviso `metodoUnico` "Use um método por avaliação. Os resultados de métodos diferentes não se comparam." · `trocaDeMetodo` "Ao salvar, os dados de {método} desta avaliação serão descartados." |
| Protocolos (rótulo por sexo, AF-D22) | "Jackson e Pollock, 3 dobras (1978)" (M) / "Jackson, Pollock e Ward, 3 dobras (1980)" (F) · "Jackson e Pollock, 7 dobras (1978)" (M) / "Jackson, Pollock e Ward, 7 dobras (1980)" (F) · "Guedes, 3 dobras (1985)" · "Durnin e Womersley, 4 dobras (1974)" · "Faulkner, 4 dobras (1968)" · "Petroski, 4 dobras (1995)" · `usadaNoProtocolo` "usada neste protocolo" · `conversao` "Densidade convertida em % de gordura pela equação de Siri (1961)." |
| Dobras | "Bíceps" · "Tríceps" · "Subescapular" · "Axilar média" · "Peitoral" · "Abdominal" · "Supra-ilíaca" · "Coxa" · "Panturrilha medial" |
| População | `foraDaPopulacao` "Fora da população em que a fórmula foi criada ({população})." · `fonteNaoRevisada` "Fonte: {tese ou dissertação}, sem revisão por pares." |
| Indisponível | "Protocolo indisponível." · "Fórmula indisponível." · `motivoIndisponivel` (motivo de injúria fora da lista validada) "Motivo indisponível." (emenda E-9) |
| Gestante | `gestanteSemDobras` (também o erro do servidor) "Na gestação, o sistema não calcula o % de gordura por dobras nem pelo Weltman: os protocolos não foram criados com gestantes." · `biaGestante` "Confira no manual do equipamento se ele pode ser usado na gestação." |
| Bioimpedância | "Equipamento" · "Em jejum?" ("Sim", "Não", "Não informado") · "% de gordura" · "Massa gorda (kg)" · "% de massa magra" · "Massa magra (kg)" · "% de água" · "Água corporal (kg)" · "Peso ósseo (kg)" · "Peso residual (kg)" · "Peso muscular (kg)" · "Gordura visceral (nível do equipamento)" · "Idade metabólica (anos)" · "% de músculo esquelético" · `doEquipamento` "Informado pelo equipamento {equipamento}" · erros "Informe o equipamento." · "Percentual deve estar entre 0 e 100" · "A massa não pode passar do peso da avaliação." · "Nível deve estar entre 1 e 59" · "Idade metabólica deve estar entre 10 e 120 anos" · aviso `somaDasMassas` "A soma da massa gorda e da massa magra ({x} kg) difere do peso ({p} kg) em mais de 1 kg. Confira os valores." |
| Laudo do equipamento | "Anexar laudo do equipamento" · ajuda "PDF, JPEG ou PNG. Envie só o relatório do equipamento, sem fotos do paciente." · "Laudo do equipamento" · erro "Esta avaliação já tem um laudo do equipamento. Exclua o laudo antes de anexar outro." |
| Weltman | "Abdome 1 (entre o apêndice xifoide e a cicatriz umbilical)" · "Abdome 2 (na altura da cicatriz umbilical)" · ajuda "O protocolo usa a média das duas medidas. Ele foi criado com adultos com obesidade." · erro "Circunferência deve estar entre 30 e 250 cm" |
| Fracionamento | "Massa gorda" · "Massa óssea" · "Massa residual" · "Massa muscular" · fontes "Von Döbeln, modificada por Rocha (1975)" · "Würch (1974)" · `faltamDiametros` "Para calcular as massas óssea, residual e muscular, informe os diâmetros do punho e do fêmur." |
| Classificação do IMC | `imcAdulto` "Classificação segundo a OMS (2000): {faixa}" · `imcIdoso` "Classificação segundo Lipschitz (1994), usada para pessoas com 60 anos ou mais: {faixa}" · faixas do adulto "Baixo peso" · "Eutrofia" · "Sobrepeso" · "Obesidade grau I" · "Obesidade grau II" · "Obesidade grau III"; do idoso "Baixo peso" · "Eutrofia" · "Sobrepeso" (cortes conferidos na P-08, 13/12/2026) |
| RCQ | `rcq` "Relação cintura/quadril: {x}. Ponto de corte da OMS (2008) para {mulheres\|homens}: {0,85\|0,90}. O valor está {acima do\|abaixo do\|no} ponto de corte." · sem cintura ou quadril: "Para a relação cintura/quadril, informe a cintura e o quadril." |
| Faixa de peso | `faixaDePeso` "Faixa de peso pelo IMC: de {x} a {y} kg (IMC de {a} a {b}, {referência})" |
| Superfície corporal | "Superfície corporal: {x} m² (Mosteller, 1987)" |
| Estimativas | "Estimar altura" · "Estimar peso" · `avisoChumlea` "Estimativa de Chumlea ({ano}), criada com {população}, para quando não for possível medir." (população por estimativa, `POPULACAO_CHUMLEA`: altura (1985) "pessoas de 60 a 90 anos"; peso (1988) "pessoas de 65 a 104 anos"; emenda E-1) · "Usar valor estimado" · marca "(estimado)" (texto visível no rótulo; sai quando o valor é editado) · erro "Informe {medida} do lado {lado}." |
| Fase | legenda "Fase da vida" · "Adulto" · "Idoso" · "Gestante" · `gestanteSemSexo` "Para escolher Gestante, preencha o sexo no cadastro do paciente." · `semCadastro` "Para calcular, preencha o sexo e a data de nascimento no cadastro do paciente." (acima do seletor de método, com o link para o Perfil) · "Idade gestacional" ("semanas", "dias") · "Calcular pela data da última menstruação" · "Data da última menstruação (não é gravada)" · "Peso antes da gestação (kg)" · erros "Informe a idade gestacional." · "Idade gestacional deve estar entre 1 semana e 42 semanas e 6 dias" · "Informe o peso antes da gestação." · "Peso deve estar entre 30 e 300 kg" |
| Gestação (detalhe) | "IMC antes da gestação: {x}. Classificação segundo a OMS (2000): {faixa}" · "Ganho até agora: {g} kg" · `faixaDeGanho` "Faixa de ganho total na gestação segundo Surita et al. (2023): de {a} a {b} kg" (emenda E-2) (o "adotada pelo Ministério da Saúde" só com o documento do MS validado na P-08) · `imcGestante` "O IMC atual não é classificado na gestação." |
| Observação | "Observação (opcional)" · ajuda "Não escreva aqui o que já está nos campos. Até 2.000 caracteres." · erro "A observação tem no máximo 2.000 caracteres." |
| Lista | colunas "Data" · "Fase" · "Peso" · "Altura" · "IMC" · "% de gordura" · "Método" · "Fotos" · "Ações" · ações "Abrir" · "Excluir" (nome acessível com a data: "Abrir a avaliação de {dd/mm/aaaa}", "Excluir a avaliação de {dd/mm/aaaa}"; nas fotos e anexos, com a posição ou o número) |
| Detalhe | "Editar" · "Versões anteriores" · "Excluir avaliação" · "Voltar para Antropometria" · h2 "Medidas" · "Composição corporal" · "Ferramentas" · "Fotos e anexos" · "Observação" |
| Edição | "Justificativa da alteração" · ajuda "Fica nas versões anteriores. Só a equipe vê." · "Salvar alterações" · sucesso "Avaliação alterada. A versão anterior foi guardada." · `recalculado` "O % de gordura foi recalculado com a versão {n} das fórmulas." · erros "Informe por que a avaliação foi alterada (de 5 a 500 caracteres)." · "Nada foi alterado." · "Esta avaliação foi alterada por outra pessoa ou em outra aba. Abra de novo para ver a versão atual." |
| Versões anteriores | "Versão {n} · {dd/mm/aaaa hh:mm} · {quem}" · "Justificativa: {texto}" · "{campo}: {antes} → {depois}" · vazio "Esta avaliação ainda não foi alterada." |
| Fotos e anexos | "Incluir foto" · "Incluir anexo" · "Posição" ("Frente", "Lado direito", "Lado esquerdo", "Costas", "Livre") · `concordancia` "O paciente concordou com as fotos desta avaliação." (desmarcada a cada envio) · ajuda da foto `enquadre` "Enquadre só o corpo. Evite o rosto, salvo se for necessário para a avaliação." · linhas "Foto — {posição} · {tamanho} · incluída em {dd/mm/aaaa}" / "Anexo · {PDF\|JPEG\|PNG} · {tamanho} · incluído em {dd/mm/aaaa}" / "Laudo do equipamento · {tipo} · {tamanho} · incluído em {dd/mm/aaaa}" · "Ver fotos" · "Abrir" · "Excluir" · "Total: {x} de 8 MB" · vazio "Nenhuma foto ou anexo." |
| Fotos e anexos: sucesso (`role="status"`) | "Foto incluída." · "Anexo incluído." · "Laudo anexado." · "Foto excluída." · "Anexo excluído." · "Avaliação excluída." |
| Fotos e anexos: erros (`role="alert"`) | "Confirme que o paciente concordou com as fotos." · "Escolha a posição da foto." · "Esta avaliação já tem uma foto nesta posição. Exclua a foto antes de incluir outra." · "Envie uma foto em JPEG ou PNG." · "Envie o anexo em PDF, JPEG ou PNG." · "Esta avaliação já tem 5 anexos." · "Os arquivos desta avaliação passariam de 8 MB. Exclua um arquivo ou envie um menor." · "O arquivo passa de 15 MB." · "Não foi possível ler a imagem. Envie outra foto." · cota: a mensagem de hoje de `salvarArquivo` |
| Confirmações | "Excluir esta foto? Não é possível desfazer." · "Excluir este anexo? Não é possível desfazer." · "Excluir esta avaliação? As fotos e os anexos dela também serão excluídos. Não é possível desfazer." |
| Comparar fotos | "Comparar fotos" · "Primeira avaliação" · "Segunda avaliação" · "Posição" · "Comparar" · `soNaTela` "As fotos aparecem só nesta tela. O sistema não oferece download, impressão nem compartilhamento da comparação." · só na impressão `naoImprime` "As fotos não são impressas por esta tela." · rodapé `expira` "As imagens expiram depois de 5 minutos. Recarregue a página para vê-las de novo." · opção "{dd/mm/aaaa} · {fase} · {método}" · erro "Escolha duas avaliações diferentes." · vazio "Nenhuma avaliação com fotos nesta posição." |
| Evolução | legenda "Séries" · grupos "Medidas básicas" · "Circunferências" · "Composição corporal" · "% de gordura — dobras" · "% de gordura — bioimpedância" · "% de gordura — Weltman" · coluna e filtro "Fase" ("Todas") · `fasesDiferentes` "Fases diferentes" · marcas "Gestante" e "estimado" · coluna "Observação" da tabela do gráfico · vazio do filtro "Nenhuma avaliação desta fase." · "Esta série tem só um registro." · link "Comparar fotos" · a tabela "Diferença entre o primeiro e o último registro" mantém a caption de hoje |
| Gasto: filtro e tabela | legenda "Mostrar fórmulas para" · "Adulto" · "Atleta" · `formulaEscondida` "A fórmula marcada não é desta lista e foi desmarcada." · caption "Comparação das fórmulas" · colunas "Fórmula" · "TMB" · "GET" · "Referência" · "Usar" · "Salvar cálculo" · "Cálculos salvos" |
| Gasto: fórmulas (AF-D22) | "Harris e Benedict (1919)" · "Mifflin-St Jeor (1990)" · "FAO/OMS (1985)" · "FAO/OMS/UNU (2001)" · "Schofield, peso e altura (1985)" · "Henry e Rees (1991)" · "Katch-McArdle (1996)" · "Tinsley, com massa livre de gordura (2019)" · "Tinsley, com peso (2019)" · "EER/IOM (2005)" · "EER/NASEM (2023)" · referências curtas: FAO/OMS (1985) "Equações de Schofield, só peso, coeficientes arredondados"; FAO/OMS/UNU (2001) "Equações de Schofield, só peso, coeficientes do relatório de 2004"; Schofield "Equações com peso e altura"; Henry e Rees "Populações de regiões tropicais"; Tinsley "Criada com atletas de físico (27 pessoas)." |
| Gasto: não se aplica | "Precisa de uma avaliação com composição corporal." · "Só na aba Atleta." · `gestacaoNaoCalcula` "Na gestação, o sistema não calcula esta fórmula." (emenda E-4) · "Precisa de 19 anos ou mais." · "Sem equação para esta faixa etária." |
| EER | "Nível de atividade" ("Sedentário", "Pouco ativo", "Ativo", "Muito ativo") · `eerTotal` "O EER já é o gasto total: o fator de atividade, as atividades e o fator de injúria não se aplicam." · aviso "IMC de 25 ou mais: o app calcula o EER com a mesma equação das demais faixas." · erro "Escolha o nível de atividade." · gestante "Acréscimo do {n}º trimestre: {x} kcal (IOM, 2005)" |
| MLG | `origemMlg` "Massa livre de gordura: {x} kg, da avaliação de {dd/mm/aaaa} ({método} — {protocolo})" · erro "Escolha uma avaliação deste paciente com composição corporal." (quando o id oculto não confere) · estado vazio com o link "Registrar avaliação" |
| Estimados no gasto | "Peso: {x} kg (estimado)" · "Altura: {x} cm (estimado)" |
| Atividades | "Atividades físicas" · "Incluir atividade" · "Atividade" · "Minutos por dia" · "Dias por semana" · "Remover" · "Parcela das atividades: {n} kcal por dia" · aviso `semExercicioNoFator` "Ao somar atividades, o fator de atividade vai até {teto} e não inclui o exercício." (emenda E-4) · erros "Com atividades somadas, o fator de atividade vai até {teto}." · "Atividade indisponível." · "Minutos por dia deve estar entre 5 e 600" · "Dias por semana deve estar entre 1 e 7" · "Até 10 atividades." |
| Injúria | "Incluir fator de injúria" · "Motivo" · "Fator" · ajuda "Uso clínico. Escolha o valor dentro da faixa da referência ({fonte})." · erro "O fator para {motivo} vai de {a} a {b}." |
| Objetivo | h3 "Energia para o objetivo" · "Peso desejado (kg)" · "Prazo (dias)" · resultado "Energia para chegar a {p} kg em {n} dias: {kcal} kcal/dia (estimativa)" · `premissa` "Conta com 7.700 kcal por kg de peso (Wishnofsky, 1958). Essa conta superestima a perda ao longo do tempo (Hall, 2008 e 2011)." · `abaixoDaTmb` "O valor ficou abaixo da TMB estimada ({n} kcal)." · erros "Peso desejado deve estar entre 30 e 300 kg" · "Prazo deve estar entre 7 e 730 dias" · "Informe o peso desejado e o prazo juntos." |
| Regra de bolso | h3 "Regra de bolso" · "{faixa}: de {a} a {b} kcal por kg ({x} a {y} kcal/dia)" · "Fonte: {referência}" |
| Meta do plano (`meta.ts`) | "Energia para o objetivo (estimativa) · {fórmula} · {dd/mm/aaaa} · {n} kcal" · "{fórmula} · {dd/mm/aaaa} · {n} kcal" |

Os textos da Central de Ajuda, do manual guiado (guia `avaliacao-fisica`, AF-D54) e da ajuda de cada fórmula (fonte
completa) ficam em rascunho até a revisão do `revisor-interface` e da Debby (AF-P5). O status de sucesso do registro
continua exatamente "Avaliação salva." (os E2E esperam esse texto). Os valores entre chaves que dependem da P-08 (cortes, faixas,
acréscimos, MET, fatores) aparecem na tela só com o item validado.

---

## 7. Telas

A tela usa o visual V2 do painel (tokens de `src/app/globals.css`, componentes de `src/components/ui`), em uma coluna
abaixo de 768 px. Os esboços abaixo mostram a estrutura. O desenho exato fica com quem constrói e com o
`revisor-interface`. Não copiamos o layout do Dietbox: lá as circunferências ficam em abas, e aqui ficam em seções
recolhíveis com atalhos (AF-D45).

**Antropometria: lista e nova avaliação** (`/painel/pacientes/[id]/antropometria`)

```
Antropometria
 Avaliações
 Data        Fase     Peso            Altura   IMC    % de gordura          Fotos  Ações
 17/11/2026  Adulto   76,0 kg         172 cm   25,69  24,4 (dobras)          2     Abrir · Excluir
 10/08/2026  Adulto   78,5 kg (estimado) 172 cm   26,53  —                      —     Abrir · Excluir

 Nova avaliação                                                            (#nova-avaliacao)
 ▾ Medidas básicas     Data [17/11/2026]  Peso [76,0] kg  Altura [172,0] cm  IMC 25,69
 ▸ Fase da vida        (•) Adulto ( ) Idoso ( ) Gestante
 ▸ Circunferências
     (no conteúdo da seção) Ir para: Membros superiores · Tronco · Membros inferiores
 ▸ Diâmetros ósseos
 ▸ Composição corporal Método (•) Nenhum ( ) Dobras cutâneas ( ) Bioimpedância ( ) Weltman
 ▸ Ferramentas         IMC · Relação cintura/quadril · Faixa de peso · Superfície corporal · Estimar altura/peso
 ▸ Observação
                                                                         [Salvar avaliação]
```

- Seções com `<details>`/`<summary>`, e "Medidas básicas" aberta (na edição, também as seções que têm valor). O
  `<summary>` segue o padrão de `Secao` (`inicio/secao.tsx`): `block` (sem flex), seta em SVG com
  `group-open:rotate-90`, o `h3` dentro, `min-h-11`; nada interativo dentro dele. Um erro em seção fechada abre a seção
  e leva o foco ao primeiro campo com erro.
- Os atalhos "Ir para …" ficam **no topo do conteúdo** da seção "Circunferências" (links `href="#grupo-…"`), nunca no
  `<summary>`: o handler abre a seção, se preciso, e põe o foco no `legend` do grupo (com `id` e `tabIndex={-1}`), logo
  antes do primeiro campo.
- "Fase da vida" vem logo depois de "Medidas básicas": a fase decide o que a composição aceita. Marcar Gestante com
  Dobras ou Weltman escolhido volta o método para "Nenhum", com o aviso em `role="status"`, sem apagar as dobras.
- Sem sexo ou data de nascimento no cadastro, o texto `semCadastro` aparece acima do seletor de método, com o link para
  o Perfil; os protocolos aparecem sem o rótulo por sexo e desabilitados; a fase padrão é Adulto.
- "Estimar altura"/"Estimar peso" ficam em "Ferramentas", com campos próprios (`estimativa_*`, não gravados).
  "Usar valor estimado" escreve no campo de "Medidas básicas", leva o foco a ele e escreve "(estimado)" visível no
  rótulo (`aria-describedby`); editar o valor limpa a marca.
- Cada medida com lado é um `<fieldset>` com `<legend>` e os campos "Direito" e "Esquerdo" (`inputmode="decimal"`)
  lado a lado. A 360 px eles continuam lado a lado: são campos curtos.
- Prévia ao vivo em regiões `aria-live="polite"` pequenas, uma por resultado (IMC, %G, classificação, RCQ…),
  atualizadas no `blur` do campo ou depois de uma pausa, e só a que mudou; sem mover o foco. Campo desabilitado diz o
  motivo por `aria-describedby`.
- O seletor de método é um `radiogroup`. Os campos do método escolhido aparecem logo abaixo. A troca de método mostra o
  aviso de descarte em `role="status"`.
- Ao salvar, o mesmo padrão do Plano 20: `valores` devolvidos pela action, `defaultValue` com `key` (um erro não apaga o
  que foi digitado), `role="alert"` junto do campo, sucesso em `role="status"` sempre montado acima da lista, com o texto exato "Avaliação salva.", e foco no h2
  "Nova avaliação" (`#nova-avaliacao`, `tabIndex={-1}`). Editar e excluir a avaliação redirecionam com
  `?ok=alterada` / `?ok=excluida`, e a página de destino tem um `role="status"` sempre montado com a mensagem e o foco
  no h2. Excluir foto ou anexo é um client component com `useActionState` e um `role="status"` fixo na seção "Fotos e
  anexos", que o `router.refresh()` não desmonta; o erro (paciente bloqueado) vai em `role="alert"`.
- Observação e justificativa aparecem com `whitespace-pre-line [overflow-wrap:anywhere]` no detalhe e nas versões; nas
  versões, "antes" e "depois" de um texto ficam em dois blocos, um abaixo do outro.
- A lista de avaliações e "Cálculos salvos" ficam num contêiner rolável focável (`role="region"`, `aria-labelledby`,
  `tabIndex={0}`), como a tabela do gasto.

**Detalhe da avaliação** (`/painel/pacientes/[id]/antropometria/[avaliacaoId]`)

```
Avaliação de 17/11/2026                              [Editar] [Versões anteriores] [Excluir avaliação]
Voltar para Antropometria
Medidas: peso 76,0 kg · altura 172,0 cm · IMC 25,69 · Classificação segundo a OMS (2000): Sobrepeso
Circunferências: tabela Medida | Direito | Esquerdo (grupos como linhas de cabeçalho)
Composição corporal: Dobras cutâneas — Jackson e Pollock, 7 dobras (1978) · densidade 1,05832 · 24,4 %
  Densidade convertida em % de gordura pela equação de Siri (1961).
Ferramentas: Relação cintura/quadril … · Faixa de peso pelo IMC … · Superfície corporal …
  Massa gorda 18,5 kg · Massa óssea … · Massa residual … · Massa muscular …
Fotos e anexos                                       [Incluir foto] [Incluir anexo] [Ver fotos]
  Foto — Frente · 1,2 MB · incluída em 17/11/2026                    Excluir
  Laudo do equipamento · PDF · 0,4 MB · incluído em 17/11/2026        Abrir · Excluir
  Total: 1,6 de 8 MB
Observação: …
```

**Incluir foto:** formulário na própria página. Ele tem o seletor "Posição" (as posições ocupadas ficam desabilitadas
e dizem "já tem foto"), o `<input type="file" accept="image/jpeg,image/png">`, a caixa de concordância e "Enviar". O
envio é um `fetch` para a rota, com o estado "Enviando…" em `role="status"`. Ao terminar, `router.refresh()` e a
mensagem no `role="status"` fixo da seção "Fotos e anexos". A caixa de concordância volta desmarcada a cada envio, e a
ajuda do campo de foto é `enquadre`.

**Ver fotos** e **Comparar fotos:** imagens com `alt` descritivo ("Foto de frente, avaliação de 17/11/2026"), sem
`download`, sem `<a href>` para a imagem, sem botão de imprimir; `Cache-Control: no-store` na página. Na própria
página (não no layout), o contêiner das imagens tem `print:hidden` e um texto só para impressão (`naoImprime`); o
rodapé `expira` avisa que as imagens expiram em 5 minutos. Na comparação, as
duas imagens ficam lado a lado a partir de 768 px e uma sobre a outra abaixo disso.

**Gasto energético** (`/painel/pacientes/[id]/gasto-energetico`)

```
Gasto energético
Mostrar fórmulas para: (•) Adulto ( ) Atleta      (radiogroup; ?aba= por replaceState)
Peso [76,0] kg  Altura [172,0] cm  (da avaliação de 17/11/2026; editáveis) · Idade 41 · Sexo F
Massa livre de gordura: 58,4 kg, da avaliação de 10/11/2026 (dobras — Jackson e Pollock, 7 dobras)
Fator de atividade [1,20]   Nível de atividade (EER) [Pouco ativo ▾]
▸ Atividades físicas   ▸ Fator de injúria   ▸ Energia para o objetivo   ▸ Regra de bolso
Comparação das fórmulas
 Fórmula                      TMB     GET     Referência                                   Usar
 Harris e Benedict (1919)     1.452   1.742   Harris JA, Benedict FG, 1919                 ( )
 FAO/OMS (1985)               1.398   1.678   Equações de Schofield, só peso, arredondadas  ( )
 Katch-McArdle (1996)         —       —       Precisa de uma avaliação com composição corporal.
 EER/IOM (2005)               —       2.105   O EER já é o gasto total…                     ( )
                                                                      [Salvar cálculo]
Cálculos salvos
```

A tabela tem `caption` e `th scope`, e fica dentro de um contêiner rolável focável (padrão do Plano 20: `role="region"`,
`aria-labelledby`, `tabIndex={0}`, contorno para dentro, exigido por `src/app/painel/cores.test.ts`). O filtro
"Mostrar fórmulas para" (Adulto, Atleta) é um `radiogroup` que **filtra linhas no cliente**, sem recarregar nem perder
o que foi digitado, e grava `?aba=` por `history.replaceState` (AF-D53; o repo não tem `tablist`, e as abas do
prontuário são `nav` com `aria-current`). A troca desmarca a fórmula que ficou escondida e anuncia isso em
`role="status"`. Peso e altura continuam editáveis, preenchidos pela avaliação mais recente, com "(estimado)" só
enquanto o valor não for alterado; sem avaliação, o estado vazio tem o link "Registrar avaliação" e o cálculo funciona
como hoje. "Incluir atividade" leva o foco ao primeiro campo da linha nova; "Remover" devolve o foco a "Incluir
atividade".

**Evolução** (`/painel/pacientes/[id]/evolucao`): grupo "Séries" com um `fieldset` por grupo e uma caixa por série, filtro
"Fase", tabela "Primeira e última" com a coluna "Fase", um `GraficoLinha` por série marcada (com a `marca` dos pontos
de gestação e estimados), link "Comparar fotos". O vazio do filtro e a série de um registro têm texto próprio (§6.2).

---

## 8. Requisitos não funcionais

| ID | Categoria | Requisito |
|---|---|---|
| RNF-330 | Privacidade em log | RN-369; teste que força erros no serviço, nas actions e na rota de upload e confere que o logger e o `beforeSend` do Sentry não recebem medida, valor do equipamento, observação, justificativa, nome nem nome de arquivo. O formulário fica fora dos breadcrumbs de entrada do Sentry (conferir `src/lib/sentry-filtro.ts`) |
| RNF-331 | Desempenho | Detalhe, lista, Evolução e Gasto: p95 ≤ 800 ms (RNF-01) com 200 avaliações por paciente; cada tela numa transação; sem N+1 (as fotos e os anexos de todas as avaliações da lista saem numa consulta só, para a coluna "Fotos") |
| RNF-332 | Acessibilidade | WCAG 2.1 AA (axe sem violação, claro e escuro, 1280 e 360 px) nas rotas novas: `fieldset`/`legend` em cada medida com lado e em cada grupo; `<details>` com `summary` focável; prévia em `aria-live="polite"`; erros em `role="alert"` junto do campo, sucesso em `role="status"` sempre montado; foco no h2 depois de salvar (nunca um segundo h1); filtro Adulto/Atleta como `radiogroup`; tabelas com `caption` e `th scope`; contêiner rolável focável; alvos de 44 px ou mais; "(estimado)", fase e método em texto (não só cor); imagens com `alt`. CS-330 com o E2E do teclado. Rotas novas em `e2e/painel-rotas.ts` (só acrescentar) |
| RNF-333 | Testes | (a) unidade: cada protocolo, ferramenta e fórmula com o exemplo do artigo e a fonte no comentário (só as validadas; as outras com o teste "indisponível"), avisos de população, `metodoDaAvaliacao`/`faseDaAvaliacao`, parcelas de atividade, objetivo; (b) integração (Testcontainers): CHECKs da §9, RLS e `staff_only` das tabelas novas, paciente sem acesso (inclusive a P2 lendo 0 linhas de `stored_files` com `avaliacao_foto`/`avaliacao_anexo`, com as dela existindo, AF-D58), INSERT de B em `anthropometry_files`/`anthropometry_versoes` com o `tenant_id` de A, apontando para uma avaliação de A, recusado pela política da própria tabela (`row-level security … for table "anthropometry_files"`; a RLS vem antes da FK) e INSERT da P2 recusado pela `staff_only`, DELETE direto de versão com 42501 e a cascata provada com o papel do app (`app.db`, não o owner), ponteiro de `anthropometry_files` para o arquivo de outro paciente recusado, versão exigida pelo banco (AF-D57), `energy_calcs_imutavel` (PR 3), desidentificação dos textos livres (AF-D48), `auditRead` da Evolução do portal, FK `NO ACTION`, gatilhos (colunas fixas, autoria pelo banco, versões só pela cascata), edição com versão e concorrência otimista, teto concorrente das fotos (duas transações), exclusão da avaliação com arquivos, anonimização com fotos (e foto no meio), exportação com a pasta e o teto, bloqueio mantendo fotos, MLG de outro paciente recusada; (c) guardas: listas fechadas do portal e da IA (CS-332), RN-351 (importação e texto, também em `src/app/p/**`), `avaliacao-colunas-decididas.test.ts`, busca dos helpers da RN-338 (comparação do valor cru), busca de `\.tmb\b` e de `\.fatorAtividade\b`; rótulos: um teste percorre todos os ids dos CHECKs (protocolo, fórmula) e de `GRUPOS_DE_CIRCUNFERENCIA` e exige rótulo não vazio, sem "undefined" e sem id cru, na tela, no PDF e na exportação; (d) E2E: avaliação com dobras só no teclado (CS-330), bioimpedância com laudo, foto com concordância, edição com versão, gasto com o EER e o objetivo; `e2e/portal.ts` (`avaliar`) e `e2e/ia-nutri.spec.ts` no formulário novo; `avaliacao` em `IdsDoPainel`/`prepararTelasComId` (pelo caminho real da UI, com uma foto sintética para o axe ver as imagens e o `alt`) e as 5 rotas novas em `ROTAS_DO_PAINEL` |
| RNF-334 | Exatidão | Fórmulas em `number` com o arredondamento só na saída (densidade 5 casas, %G 2, kcal inteiros, RN-14); resultados gravados com 6 casas; prévia e servidor com as mesmas funções; `gastoTotal` com a limpeza de ponto flutuante de hoje |
| RNF-335 | Memória (upload) | Rota de upload com no máximo 2 conversões ao mesmo tempo (semáforo no processo, molde RNF-141). As outras esperam até 10 s e depois recebem 503 com "Muitos envios ao mesmo tempo. Tente de novo em instantes.". `limitInputPixels` de 40 MP; leitura do corpo limitada a 15 MB + 64 KB; nada de cópia extra do buffer |
| RNF-336 | Segurança de arquivo | Tipo pelo conteúdo (`src/lib/file-type.ts`), nunca pela extensão ou pelo `Content-Type`; JPEG regravado sem EXIF/GPS/ICC além do sRGB; PDF guardado como veio (não é executado nem convertido); caminho gerado pelo `salvarArquivo` (nunca com texto do usuário); URL só por `signFileUrl` |
| RNF-337 | Cache | Páginas das avaliações, das fotos e do gasto com `dynamic = 'force-dynamic'`; rota do anexo e páginas de fotos com `Cache-Control: no-store`; nada disso no service worker do portal |
| RNF-338 | Dependências | Nenhuma dependência nova (C-336) |

---

## 9. Modelo de dados

São duas migrations em PRs diferentes (AF-D39), cada uma com a migration gerada (`pnpm db:generate`) e a custom
(`pnpm drizzle-kit generate --custom --name …`), sempre com `DATABASE_URL_MIGRATOR` (regra 7):

- **PR 1 (fundação):** `anthropometry` (colunas novas), `anthropometry_files`, `anthropometry_versoes` e os tipos de
  arquivo. Custom `rls_avaliacao_fisica` (com a política nova de `stored_files` para o paciente, os gatilhos e
  `app_anonimizar_avaliacoes`).
- **PR 3 (gasto):** `energy_calcs` (colunas novas). Não tem custom, porque não há tabela nova; o gatilho
  `energy_calcs_imutavel` (AF-D56) vai na mesma migration gerada como SQL extra, nunca numa custom intercalada.

O número de cada uma é **o que o `pnpm db:generate` der sobre a `main` do momento**. Nenhum número é reservado; quem
mergeia depois gera de novo (`sessoes-paralelas.md`, §5, passos 1 a 8; `src/db/migrate.test.ts` confere `when` crescente
e `idx` sem buraco). Tudo é *expand* (CS-335):
- os CHECKs novos ou ampliados aceitam todas as linhas antigas, porque cada condição nova começa com
  `metodo_composicao is null or …` ou vale para os defaults;
- `NOT NULL` só cai (`energy_calcs.tmb`, `fator_atividade`);
- os defaults são constantes;
- não há UPDATE em tabela auditada (não precisa de `DISABLE TRIGGER`).

### 9.1 `anthropometry` (colunas novas; PR 1)

| Coluna | Tipo / CHECK | Nota |
|---|---|---|
| `metodo_composicao` | `text` nulo; `in ('nenhum','dobras','bioimpedancia','weltman')` | Nulo = linha anterior ao Plano 21 (RN-338). O serviço novo sempre grava |
| `protocolo` | CHECK ampliado: `in ('jp3','jp7','guedes3','durnin4','faulkner4','petroski4','nenhum')` | *Expand* |
| `fase` | `text` nulo; `in ('adulto','idoso','gestante')` | Nulo = legado (RN-338) |
| `idade_gestacional_dias` | `integer` nulo, 7–300 | — |
| `peso_pre_gestacional_kg` | `numeric(5,2)` nulo, 30–300 | — |
| `diametros_cm` | `jsonb` NOT NULL default `'{}'` | Chaves `punho`, `femur` (RN-332) |
| `bioimpedancia` | `jsonb` NOT NULL default `'{}'` | Chaves de `CAMPOS_BIA` (§9.7) |
| `weltman_cm` | `jsonb` NOT NULL default `'{}'` | Chaves `abdome_1`, `abdome_2` (RN-336) |
| `altura_joelho_cm` | `numeric(4,1)` nulo, 30–70 | Para Chumlea |
| `altura_estimada`, `peso_estimado` | `boolean` NOT NULL default `false` | RN-340 |
| `observacao` | `text` nulo; `char_length between 1 and 2000` | RN-344 |
| `versao_formulas` | `smallint` NOT NULL default `1`, `>= 1` | A `versao` do protocolo (ou do Weltman) usado no %G; 1 quando o método não calcula (RN-356). O default constante preenche as linhas antigas sem UPDATE |
| unique `anthropometry_tenant_paciente_id_unique` | `(tenant_id, patient_id, id)` | Alvo das FKs compostas das duas tabelas novas |

**CHECKs novos** (todos aceitam as linhas antigas; AF-D42):

```sql
-- objetos jsonb
check (jsonb_typeof(diametros_cm) = 'object' and jsonb_typeof(bioimpedancia) = 'object' and jsonb_typeof(weltman_cm) = 'object')
-- método × protocolo
check (metodo_composicao is null or ((metodo_composicao = 'dobras') = (protocolo <> 'nenhum')))
-- só os dados do método
check (metodo_composicao is null or metodo_composicao = 'dobras' or (dobras_mm = '{}'::jsonb and densidade is null))
check (metodo_composicao is null or metodo_composicao = 'bioimpedancia' or bioimpedancia = '{}'::jsonb)
check (metodo_composicao is null or metodo_composicao = 'weltman' or weltman_cm = '{}'::jsonb)
check (metodo_composicao is null or metodo_composicao <> 'nenhum' or perc_gordura is null)
check (metodo_composicao is null or metodo_composicao <> 'bioimpedancia' or perc_gordura is not null)
check (protocolo <> 'faulkner4' or densidade is null)
-- fase e método juntos (as linhas antigas têm os dois nulos; o serviço novo grava os dois)
check ((fase is null) = (metodo_composicao is null))
-- gestação
check ((fase is not distinct from 'gestante') = (idade_gestacional_dias is not null))
check ((idade_gestacional_dias is null) = (peso_pre_gestacional_kg is null))
-- sem NULL no OR: um método nulo não escapa do CHECK (AF-D47)
check (fase is distinct from 'gestante' or metodo_composicao is not distinct from 'nenhum' or metodo_composicao is not distinct from 'bioimpedancia')
```

O nome de cada CHECK segue o padrão `anthropometry_<regra>` e é escolhido no plano. A validação de cada chave e faixa
dos `jsonb` fica no serviço (RN-331 a RN-336), como hoje com `circunferencias` e `dobras_mm`.

**Gatilho `anthropometry_colunas_fixas`** (BEFORE UPDATE): recusa com 42501 a mudança de `id`, `tenant_id`, `patient_id`,
`consultation_id` e `created_at`. **Versão exigida pelo banco** (AF-D57): se qualquer outra coluna mudou — detectado
por diferença, `(to_jsonb(NEW) - 'updated_at' - 'imc') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at' - 'imc')`, para
uma coluna clínica criada depois não mudar sem versão (revisão do plano, 17/11) —, o gatilho exige em
`anthropometry_versoes` uma linha desta avaliação com a `versao` máxima e `alterado_em >= transaction_timestamp()`
(gravada nesta transação); sem ela, 42501. A exceção é a anonimização, e só quando valem juntas: contexto `worker`, o
marcador local `app.avaliacao_anonimizando` ligado (por `app_anonimizar_avaliacoes`), o titular bloqueado, ainda não
anonimizado e com o prazo vencido no fuso do tenant, e `observacao` indo a nula como única mudança. O marcador sozinho
não basta (qualquer sessão liga um GUC local; molde da 0123). O gatilho também grava `NEW.updated_at := clock_timestamp()` (concorrência otimista, RN-342). O
UPDATE sem efeito do teste de isolamento (`set tenant_id = tenant_id`) passa. Hoje não há UPDATE, e a edição nasce com
ele (RN-342).

**Composição por método** (o serviço grava só o método escolhido):
- **dobras:** `dobras_mm` + `protocolo` + `densidade` (nula em Faulkner) + `perc_gordura`;
- **bioimpedancia:** `bioimpedancia` + `perc_gordura` digitado;
- **weltman:** `weltman_cm` + `perc_gordura`;
- **nenhum:** campos de composição vazios.

### 9.2 `anthropometry_files` (nova; PR 1)

| Coluna | Tipo |
|---|---|
| `id` | `uuid` PK, `defaultRandom()` |
| `tenant_id`, `patient_id` | `uuid` NOT NULL; FK composta para `patients` |
| `anthropometry_id` | `uuid` NOT NULL; FK composta `(tenant_id, patient_id, anthropometry_id)` → `anthropometry (tenant_id, patient_id, id)`, **NO ACTION** |
| `tipo` | `text` NOT NULL, `in ('foto','anexo','laudo_equipamento')` |
| `posicao` | `text` nulo, `in ('frente','direita','esquerda','costas','livre')`; CHECK `(tipo = 'foto') = (posicao is not null)` |
| `arquivo_path` | `text` NOT NULL, unique, FK **NO ACTION** para `stored_files (caminho)` |
| `formato` | `text` NOT NULL, `in ('jpg','png','pdf')` (o formato gravado, para o rótulo e o nome no ZIP; a foto é sempre `jpg`) |
| `bytes` | `integer` NOT NULL, `> 0` |
| `concordancia_em` | `timestamptz` nulo |
| `concordancia_por` | `uuid` nulo (sem FK para `user`, molde `enviado_por`) |
| `criado_por` | `uuid` NOT NULL (sem FK) |
| `created_at` | `timestamptz` NOT NULL default `now()` |
| CHECK | `(tipo = 'foto') = (concordancia_em is not null)`; `(concordancia_em is null) = (concordancia_por is null)` (revisão do plano, 17/11: o CHECK único deixava passar anexo com meia concordância); `tipo <> 'foto' or formato = 'jpg'` |
| índice único parcial | `(anthropometry_id, posicao) where tipo = 'foto'` (uma por posição: no máximo 5) |
| índice único parcial | `(anthropometry_id) where tipo = 'laudo_equipamento'` (no máximo 1 laudo) |
| índice | `(tenant_id, patient_id, anthropometry_id)` |

**Gatilho `anthropometry_files_regras`** (BEFORE INSERT), na ordem da 0123 (revisão do plano, 17/11): contexto vazio
ou `worker` → 42501; papel diferente de `nutri`, ou `NEW.tenant_id` diferente do tenant da sessão → devolve a linha sem
ler nada, e a recusa vem da RLS (`staff_only`, `publico_negado`, `tenant_isolation`, com a mensagem da política;
lendo antes, a RLS esconderia o `stored_files` e a recusa seria a do gatilho). Só então: `criado_por :=
app_current_user()` e `created_at := clock_timestamp()`. Quando o módulo mandou `concordancia_em` preenchido, também
`concordancia_por := app_current_user()` e `concordancia_em := clock_timestamp()` (autoria pelo banco, ECF.17.01; em
anexo, o CHECK recusa). Sem `concordancia_em`, a foto não passa no CHECK. O titular bloqueado ou anonimizado → 42501
(`FOR KEY SHARE`). O mesmo gatilho confere que o arquivo apontado é do mesmo tenant, do mesmo paciente e do
tipo certo (`EXISTS (select 1 from stored_files s where s.caminho = NEW.arquivo_path and s.tenant_id = NEW.tenant_id
and s.patient_id = NEW.patient_id and s.tipo = case when NEW.tipo = 'foto' then 'avaliacao_foto' else 'avaliacao_anexo'
end)`); senão, 42501 (um ponteiro errado faria a anonimização de um titular apagar o arquivo de outro, ou travar em
23503). **Sem UPDATE**, pelo gatilho `anthropometry_files_imutavel` (BEFORE UPDATE): 42501 quando
`NEW IS DISTINCT FROM OLD`, e o UPDATE sem efeito passa (AF-D55; não `REVOKE UPDATE`, que quebraria os UPDATEs sem
efeito do teste de isolamento). Uma posição se troca excluindo e incluindo de novo.

### 9.3 `anthropometry_versoes` (nova; PR 1)

| Coluna | Tipo |
|---|---|
| `id` | `uuid` PK |
| `tenant_id`, `patient_id` | `uuid` NOT NULL; FK composta para `patients` |
| `anthropometry_id` | `uuid` NOT NULL; FK composta → `anthropometry (tenant_id, patient_id, id)` **ON DELETE CASCADE** |
| `versao` | `smallint` NOT NULL, `>= 1`; unique `(anthropometry_id, versao)` |
| `dados` | `jsonb` NOT NULL, `jsonb_typeof = 'object'`: o `OLD` das colunas clínicas (`data`, `peso_kg`, `altura_cm`, `circunferencias`, `dobras_mm`, `protocolo`, `densidade`, `perc_gordura`, `metodo_composicao`, `fase`, `idade_gestacional_dias`, `peso_pre_gestacional_kg`, `diametros_cm`, `bioimpedancia`, `weltman_cm`, `altura_joelho_cm`, `altura_estimada`, `peso_estimado`, `observacao`, `versao_formulas`), montado pelo serviço numa lista fechada (`COLUNAS_DA_VERSAO`) |
| `justificativa` | `text` NOT NULL, `char_length between 5 and 500` |
| `alterado_por` | `uuid` NOT NULL (gatilho, sem FK) |
| `alterado_em` | `timestamptz` NOT NULL (gatilho, `clock_timestamp()`) |
| índice | `(tenant_id, patient_id, anthropometry_id, versao)` |

**Gatilho `anthropometry_versoes_regras`** (BEFORE INSERT): grava `alterado_por` e `alterado_em`. `REVOKE UPDATE,
DELETE, TRUNCATE ON anthropometry_versoes FROM nutri_app_role` (**decidido**, AF-D55; R-334 fechado). A exclusão da
avaliação leva as versões pela cascata: as ações referenciais rodam como dono da tabela que referencia, com
`SECURITY_NOFORCE_RLS`, e o REVOKE e a RLS forçada não as afetam (precedentes: `exam_submission_files` e
`lembretes_rotina_envios`, com gatilho de auditoria). Sem gatilho de profundidade (`pg_trigger_depth() > 1` deixaria
qualquer gatilho de outra tabela apagar versões). O teste prova as duas coisas com o papel do app (`app.db`; o CI migra
como superusuário): o DELETE direto dá 42501 e a exclusão da avaliação não deixa versão. Os únicos UPDATEs são os de
`app_anonimizar_avaliacoes` (SECURITY DEFINER, contexto `worker`, titular bloqueado: justificativa → "Texto removido na
anonimização.", sem a chave `observacao` em `dados`; AF-D48).

### 9.4 `energy_calcs` (colunas novas; PR 3, AF-D39)

| Mudança | Detalhe |
|---|---|
| CHECK `energy_calcs_formula_valida` ampliado | `harris_benedict, mifflin, fao_oms` (rótulo "FAO/OMS (1985)"), `fao_oms_2001, schofield, henry_rees, katch_mcardle, tinsley_mlg, tinsley_peso, eer_2005, eer_2023` (AF-D22) |
| `tmb` e `fator_atividade` passam a aceitar nulo | CHECK `(formula in ('eer_2005','eer_2023')) = (tmb is null)` e `(formula in ('eer_2005','eer_2023')) = (fator_atividade is null)`. O CHECK de faixa do fator continua (`is null or between 1.00 and 2.50`) |
| `nivel_atividade` | `text` nulo, `in ('sedentario','pouco_ativo','ativo','muito_ativo')`; CHECK `(formula in ('eer_2005','eer_2023')) = (nivel_atividade is not null)` |
| CHECK de idade do EER | `formula not in ('eer_2005','eer_2023') or idade >= 19`. O `idade >= 18` (RN-17) fica |
| `mlg_kg` | `numeric(5,2)` nulo, 10–200 |
| `mlg_metodo` | `text` nulo, `in ('dobras','bioimpedancia','weltman')`; CHECK `(formula in ('katch_mcardle','tinsley_mlg')) = (mlg_kg is not null and mlg_metodo is not null)` |
| `anthropometry_id` | `uuid` nulo, **sem FK** (ligação informativa, molde `meal_plans.energy_calc_id`; o cálculo é um retrato): a avaliação de onde vieram as medidas pré-preenchidas (a mais recente); nulo sem avaliação (AF-D49) |
| `mlg_anthropometry_id` | `uuid` nulo, sem FK: a avaliação da MLG (a mais recente com %G); CHECK `(formula in ('katch_mcardle','tinsley_mlg')) = (mlg_anthropometry_id is not null)` (AF-D49) |
| `peso_estimado`, `altura_estimada` | `boolean` NOT NULL default `false` |
| `atividades` | `jsonb` NOT NULL default `'[]'`, `jsonb_typeof = 'array'`, `jsonb_array_length <= 10`; `'[]'` no EER |
| `fator_injuria` | `numeric(3,2)` nulo, 1,00–2,50 |
| `injuria_motivo` | `text` nulo; CHECK `(fator_injuria is null) = (injuria_motivo is null)`; os dois nulos no EER. A lista de códigos é validada no serviço (ela muda com a P-08) |
| `fase` | `text` nulo, `in ('adulto','idoso','gestante')` |
| `idade_gestacional_dias` | `integer` nulo, 7–300; CHECK `(fase is not distinct from 'gestante') = (idade_gestacional_dias is not null)`; CHECK `fase is distinct from 'gestante' or formula = 'eer_2005'` (até a P-08 liberar o `eer_2023`, que solta o CHECK numa migration *expand*) |
| `peso_desejado_kg` | `numeric(5,2)` nulo, 30–300 |
| `prazo_dias` | `integer` nulo, 7–730 |
| `energia_objetivo` | `numeric(12,6)` nulo; CHECK: os três juntos ou nenhum |
| `versao_formula` | `smallint` NOT NULL default `1`, `>= 1` |
| Gatilho `energy_calcs_imutavel` | BEFORE UPDATE, SQL extra na migration gerada: 42501 quando `NEW IS DISTINCT FROM OLD`; o UPDATE sem efeito passa; `energy_calcs` entra em `IMUTAVEIS` (AF-D56) |
| Fica | `idade >= 18`, sem `updated_at`, sem UPDATE e sem DELETE no código (RN-366); o DELETE continua só com a RLS |

### 9.5 Migration custom `rls_avaliacao_fisica` (PR 1)

```sql
SELECT app_enable_tenant_rls('anthropometry_files');
SELECT app_enable_patient_rls('anthropometry_files');
SELECT app_enable_staff_only('anthropometry_files');
SELECT app_enable_audit('anthropometry_files', 'antropometria_arquivos');
REVOKE TRUNCATE ON anthropometry_files FROM nutri_app_role;
-- sem REVOKE UPDATE: o gatilho anthropometry_files_imutavel recusa a mudança e deixa o UPDATE sem efeito (AF-D55)

SELECT app_enable_tenant_rls('anthropometry_versoes');
SELECT app_enable_patient_rls('anthropometry_versoes');
SELECT app_enable_staff_only('anthropometry_versoes');
SELECT app_enable_audit('anthropometry_versoes', 'antropometria_versoes');
REVOKE UPDATE, DELETE, TRUNCATE ON anthropometry_versoes FROM nutri_app_role;

-- stored_files: a sessão de paciente também não vê as fotos e os anexos da avaliação (AF-D58; recria a da 0102)
DROP POLICY paciente_arquivos ON stored_files;
CREATE POLICY paciente_arquivos ON stored_files AS RESTRICTIVE FOR ALL
  USING (
    app_current_role() IS DISTINCT FROM 'paciente'
    OR (patient_id = app_current_patient() AND tipo NOT IN ('documento_base', 'documento_digitalizado', 'exame_pagina', 'avaliacao_foto', 'avaliacao_anexo'))
    OR tipo = 'logo'
    OR (tipo = 'capa' AND EXISTS (SELECT 1 FROM contents c WHERE c.tenant_id = stored_files.tenant_id AND c.capa_path = stored_files.caminho))
  )
  WITH CHECK (app_current_role() IS DISTINCT FROM 'paciente' OR patient_id = app_current_patient());
-- paciente_arquivo_insert não muda

-- gatilhos: anthropometry_colunas_fixas (com a versão exigida, AF-D57), anthropometry_files_regras (com a conferência
-- do arquivo), anthropometry_files_imutavel, anthropometry_versoes_regras (§9.1–9.3)
-- função app_anonimizar_avaliacoes(patient_id) (SECURITY DEFINER, contexto worker, titular bloqueado; AF-D48)
```

Nada em `app_allow_publico` nem em `app_allow_paciente_escrita`: as duas tabelas são negadas ao público, ao paciente e à
conta pelas funções de sempre. A política de `stored_files` é recriada inteira, como a 0102 fez: no rebase, conferir se
outro plano da onda também a recriou (a última migration vence) e juntar as listas de tipos.

### 9.6 Arquivos (regra 9)

- **Tipos novos:** `avaliacao_foto` e `avaliacao_anexo` (o laudo do equipamento é um `avaliacao_anexo`; o `tipo` da
  linha de `anthropometry_files` diz qual). Entram em `TipoDeArquivo`, em `TIPOS_DO_PACIENTE` e no CHECK
  `stored_files_tipo_valido` (*expand*; o Plano 22 não cria tipo novo, então no rebase só pode haver conflito de
  número de migration). A sessão de paciente não vê as linhas desses tipos (política `paciente_arquivos` recriada na
  §9.5, AF-D58).
- **Gravação:** `salvarArquivo` com `permitidos: ['jpg','png']` na foto (convertida antes) e `['pdf','jpg','png']` no
  anexo. O `antesDaReserva` trava o paciente e a avaliação e confere as regras da RN-368. A linha de
  `anthropometry_files` nasce no `registrar`.
- **Exclusão de um arquivo:** `apagarArquivo`, com o DELETE da linha no `naMesmaTransacao`.
- **Exclusão da avaliação:** RN-350.
- **Anonimização:** RN-352 (passo próprio, fora de `anexosDoPaciente`, já no PR 1; rede de segurança na varredura
  diária).
- **Servir:** só `signFileUrl` (5 minutos), pela página de fotos, pela comparação e pela rota do anexo.
- **Backup:** as fotos entram no backup criptografado como os outros arquivos. O `rclone sync` não muda (regra 10).

### 9.7 Constantes e listas (`antropometria-constantes.ts`)

| Constante | Conteúdo |
|---|---|
| `GRUPOS_DE_CIRCUNFERENCIA` | **Membros superiores:** `braco_relaxado_d/_e`, `braco_contraido_d/_e`, `antebraco_d/_e`, `punho_d/_e`. **Tronco:** `pescoco`, `ombro`, `peitoral`, `cintura`, `abdome`, `quadril`. **Membros inferiores:** `panturrilha_d/_e`, `coxa_d/_e`, `coxa_proximal_d/_e`. São 13 medidas e 20 ids (8 dos membros superiores com lado, 6 do tronco e 6 dos membros inferiores com lado), mais os 3 legados só de leitura |
| `CIRCUNFERENCIAS_LEGADAS` | `braco`, `coxa`, `panturrilha` (só leitura; rótulos "Braço", "Coxa", "Panturrilha") |
| `CIRCUNFERENCIAS_DO_APP` (AF-D4) | As 6 de hoje (`braco`, `cintura`, `abdome`, `quadril`, `coxa`, `panturrilha`) e as sucessoras com lado: `braco_relaxado_d`, `braco_relaxado_e`, `coxa_d`, `coxa_e`, `panturrilha_d`, `panturrilha_e` |
| `CIRCUNFERENCIAS_DA_IA` (AF-D5) | A mesma lista do app, numa constante própria (as duas podem divergir por decisão futura; o teste confere cada uma) |
| `DOBRAS` | `biceps`, `triceps`, `subescapular`, `axilar_media`, `peitoral`, `abdominal`, `suprailiaca`, `coxa`, `panturrilha_medial` (os ids de hoje ficam; entram `biceps` e `panturrilha_medial`) |
| `CAMPOS_BIA` | `perc_gordura` (vai para a coluna), `massa_gorda_kg`, `perc_massa_magra`, `massa_magra_kg`, `perc_agua`, `agua_kg`, `peso_osseo_kg`, `peso_residual_kg`, `peso_muscular_kg`, `gordura_visceral_nivel`, `idade_metabolica`, `perc_musculo_esqueletico`, `equipamento`, `jejum` |
| `POSICOES_DE_FOTO` | `frente`, `direita`, `esquerda`, `costas`, `livre` |
| `FASES`, `METODOS` | §9.1 |

### 9.8 Guardas e listas

| Lista | Entrada |
|---|---|
| `STAFF_ONLY` (`src/db/rls-guard.ts`) | `anthropometry_files`: "Plano 21 (AF-D14): fotos e anexos da avaliação física — só a equipe; o titular recebe pela exportação". `anthropometry_versoes`: "Plano 21 (AF-D31): versões anteriores da avaliação, com a justificativa da equipe; o titular recebe os valores pela exportação" |
| `AUDIT_EXCEPTIONS` | nenhuma (as duas têm o gatilho) |
| `ENTIDADE_ROTULO` (`audit.ts`) | `antropometria_arquivos: 'Fotos e anexos da avaliação'`, `antropometria_versoes: 'Versões da avaliação física'` |
| `FABRICAS` (`test/isolamento.test.ts`) | as duas; cada uma cria a avaliação-mãe no mesmo comando (`anthropometry_files` também o `stored_files`) |
| `COM_MAE` | `anthropometry_files`, `anthropometry_versoes` (FK NOT NULL para a avaliação). Como a recusa dos negativos vem da RLS da mãe, a política das tabelas novas tem prova à parte (RNF-333 b; precedente do Plano 20 em `financeiro/banco.test.ts`). A fábrica de `anthropometry` continua sem `consultation_id` |
| `ULTIMAS` | `'anthropometry'` **imediatamente antes de `'patients'`**. A lista das tabelas é alfabética: `anthropometry` viria antes de `anthropometry_files` (FK `NO ACTION`, 23503) e a cascata zeraria as versões de B antes de contá-las; `anthropometry_paciente_fk` é `NO ACTION`, por isso antes de `patients`. Exceção ao "só acrescentar no fim" (§6 de `sessoes-paralelas.md`), registrada no plano; no rebase com o Plano 19, que acrescenta itens depois de `'patients'`, a posição se mantém |
| `SO_INSERE` | `anthropometry_versoes` (UPDATE e DELETE revogados; as linhas de B saem pela cascata quando `anthropometry` sai em `ULTIMAS`). Fora de `IMUTAVEIS`, `SEM_DELETE` e `DELETE_REVOGADO`: os testes dessas listas rodam UPDATE sem efeito e dariam 42501 de permissão. O 42501 do DELETE direto tem teste próprio em `src/db` (RNF-333 b) |
| `IMUTAVEIS` | `anthropometry_files` (gatilho `anthropometry_files_imutavel`); `anthropometry` (colunas fixas pelo gatilho); `energy_calcs` (gatilho `energy_calcs_imutavel`, PR 3) |
| `SO_APAGA` | nada novo: com o gatilho de imutabilidade (e não `SO_INSERE`), as linhas de `anthropometry_files` de B saem antes de `patients` |
| Guarda nova `src/modules/pacientes/avaliacao-colunas-decididas.test.ts` | Arquivo próprio, no molde de `colunas-decididas.test.ts` do Plano 18, para não conflitar. Cada coluna de `anthropometry`, `anthropometry_files`, `anthropometry_versoes` e `energy_calcs`, e cada chave de `CAMPOS_BIA`, `diametros_cm`, `weltman_cm` e `GRUPOS_DE_CIRCUNFERENCIA`, tem destino decidido em quatro frentes: **exportação** por escopo (`equipe` / `titular`: sai / sai sem / não sai, com motivo; a `justificativa` sai só na `equipe`), **anonimização** (fica / sai / desidentifica: `justificativa` e `observacao`, também a chave `observacao` de `versoes.dados`, AF-D48), **IA** (`nunca` para tudo que é novo, salvo as listas fechadas) e **portal** (`nunca`, salvo a lista fechada). Coluna nova sem decisão quebra o CI. `criado_por`, `concordancia_por` e `alterado_por` ficam na anonimização (são da equipe) e não saem na exportação |
| Guarda de importação e texto (RN-351) | Em `src/modules/ia/`, `src/modules/portal/` e `src/app/p/`: nenhum `import` de `avaliacao-arquivos`, nenhum texto `anthropometry_files`, `anthropometry_versoes`, `avaliacao_foto` ou `avaliacao_anexo` |
| Guarda dos helpers (RN-338) | Busca da **comparação ou uso direto** do valor cru de `metodoComposicao`/`fase` de `anthropometry` fora de `ferramentas-avaliacao.ts` e do serviço de gravação; selecionar a coluna é livre |

### 9.9 O que não muda

`patients`, `patient_cadastro`, `tenants` (a opção `mostrar_perc_gordura_paciente` continua), `consultations`,
`meal_plans`, `ia_tarefas`, `ia_autorizacoes` e o portal: nenhuma coluna nova. Nenhuma política de escrita do paciente.
Nenhum texto legal (termo, DPA, autorização de IA) muda neste plano (AF-D20, AF-D21).

---

## 10. LGPD e normas do CFN

Vigência do CFN: até 22/01/2027 vale o Código de Ética Res. CFN 599/2018. A Res. CFN 856/2026 vigora a partir de
23/01/2027 (prorrogação pela Res. CFN 858/2026, conferida no DOU pelo parecer JUR-2026-013). O texto da 856 usado aqui
vem de uma compilação não oficial (LegisWeb): todo artigo dela fica "a conferir no texto oficial".

| Tema | Tratamento |
|---|---|
| Natureza do dado | Medidas, composição corporal, fase da vida, gestação e **fotos do corpo** são dado referente à saúde (LGPD, art. 5º, II): sensíveis. A foto da avaliação é prontuário (Res. CFN 594/2017, art. 1º: "documentos, informações, sinais **e imagens**") |
| Base legal | Tutela da saúde em procedimento de profissional de saúde (LGPD, art. 11, II, "f"), a mesma do prontuário no termo 1.0. O registro **não depende de consentimento**. A concordância por foto (RN-348) é boa prática (Res. CFN 599/2018, art. 19, até 22/01/2027; Res. CFN 856/2026, art. 22, a partir de 23/01/2027, a conferir no texto oficial; respeito ao pudor e à intimidade, por analogia ao art. 54), não base legal |
| Minimização (art. 6º, III) | Foto sem EXIF/GPS (o lugar e o aparelho são excesso); sem o nome original do arquivo; nenhum campo novo no app nem na IA além das listas fechadas (AF-D4, AF-D5); DUM não gravada (só a idade gestacional); observação e justificativa com ajuda que pede para não repetir o que já está nos campos; ajuda da foto que pede para evitar o rosto (`enquadre`; boa prática (b), texto sem regra no servidor; art. 6º, III, e art. 46) |
| Segurança (art. 46) | `staff_only`, RLS, `signFileUrl` de 5 minutos, `auditRead` em cada abertura, cota e tipo pelo conteúdo (regra 9), backup criptografado |
| Divulgação de imagem | Nenhum "compartilhar", "antes e depois" ou montagem exportável; comparação só na tela (Res. CFN 599/2018, art. 58, que veda divulgar imagem corporal mesmo com autorização escrita; Res. CFN 856/2026, art. 69, § 2º, a conferir). DPA 1.0, cláusula 3 (a controladora não usa dados de pacientes para divulgar produtos) |
| Acesso pelo titular (art. 18, II e V; art. 19) | `dados.json` com as colunas novas, as versões (sem a justificativa) e a lista de arquivos; ZIP com a pasta `avaliacoes/`; também com o peso oculto (RN-204). A justificativa da edição é texto da equipe, com a mesma base do prontuário (art. 11, II, "a" e "f"): segue os precedentes do motivo de cancelamento da nutricionista (comentário de `consultas` em `exportacao-job.ts`, "anotação dela") e do `motivo_retificacao` do Plano 13, que não vai na cópia do titular. Na cópia da equipe (escopo `equipe`), a justificativa sai. A tela avisa isso no campo. **A conferir pelo advogado** no pacote do E-09 |
| Pedido de exclusão (bloqueio) | Fotos e anexos da avaliação **ficam bloqueados** com o prontuário (AF-D19; Res. CFN 594, art. 3º, VI, "b": guarda de 20 anos). As fotos do diário, feitas pelo paciente, continuam saindo na hora. Os textos da exclusão (Privacidade, portal e e-mails) **não mudam**: eles já dizem que o prontuário fica guardado. **E-09, item 4** |
| Anonimização | Fotos e anexos saem por passo próprio (RN-352), ligado já no PR 1, com a rede de segurança na varredura diária. Avaliação, versões e cálculos ficam desidentificados com o titular, como o resto do prontuário. Os textos livres da equipe (justificativa e observação) são desidentificados por `app_anonimizar_avaliacoes` (AF-D48), como o `motivo_retificacao` e o conteúdo dos documentos (0105): texto livre pode trazer nome ou outro identificador, e o dado só é anonimizado sem identificação possível (LGPD, art. 5º, III e XI; termo 1.0: "deixa de identificar você") |
| IA | Nada novo sai (C-339). Fotos e anexos nunca (RN-351). A leitura do laudo pela IA vai para o plano 21B, que depende do E-09, item 1 (a bioimpedância cabe em "ler os laudos dos seus exames", uso `leitura_laudos`, autorização 1.1?) |
| Termo do paciente (art. 9º, I) | O termo 1.0 fala de "medidas" e do "diário com fotos", não de fotos do corpo. **Não sobe neste plano** (AF-D20). A frase proposta vai para o **pacote único do termo 1.1 da onda 2**, que a orquestradora junta com a F-D17 do Plano 20 e os pedidos do Plano 22: "medidas e **fotos da avaliação física** feitas na consulta. As fotos ficam guardadas no prontuário, não aparecem nas telas do app e não são enviadas à inteligência artificial. Você recebe uma cópia delas em 'Baixar meus dados'." (art. 9º, I e II; art. 18, II: o titular tem acesso às fotos pela cópia). **E-09, item 2** |
| DPA | A 1.1 do Plano 20 já está fechada (`nutridebby-c`, P20-11). "Medidas" e "dados de saúde" cobrem a avaliação física. A citação "medidas e fotos da avaliação física" entra na próxima versão do DPA, junto com o termo 1.1, **sem carona** (AF-D21) |
| Atribuição da nutricionista | Avaliação, diagnóstico e prescrição são dela (Lei 8.234/1991, art. 3º, VII e VIII; Res. CFN 600/2018, Anexo II, D.1.1 e D.1.2). O sistema estima e classifica com a fonte e nunca diz "diagnóstico" (C-333). A ferramenta não substitui a análise técnica, e as predições são avaliadas criticamente (Res. 856, arts. 34 e 35, a conferir). A meta e a escolha da fórmula são ações da nutricionista (Lei 8.234/1991, art. 3º, VIII; Res. 600, D.1.2). Nenhuma estimativa vira decisão sozinha: é boa prática (b) alinhada à LGPD, art. 20, que dá ao titular o direito de pedir revisão de decisão tomada só por tratamento automatizado (o artigo não a proíbe) |
| Antropometria obrigatória | Peso, estatura e IMC são obrigatórios na avaliação do estado nutricional (Res. CFN 594/2017, art. 4º, § 1º, V; caput a conferir). Circunferências, dobras e composição são complementares. Na gestante, guardar o peso pré-gestacional e mostrar o IMC pré-gestacional é boa prática (b), não exigência da 594 |
| Fórmulas com fonte | Res. CFN 599, art. 39 (analisar criticamente protocolos) e Res. 856, arts. 32, 53 e 69, caput (evidência e rigor; a conferir). Nenhuma norma manda o sistema mostrar a fonte: é boa prática (AF-D34) |
| Registro das operações (art. 37) | Escritas pelos gatilhos; `auditRead` nas leituras (RN-367); a concordância com as fotos na própria linha |
| Portal e página pública | Nada novo além da lista fechada (RN-345). A página pública não muda |

**Para o advogado (E-09; acrescentar ao pacote):**
1. (Vai para o 21B.) O laudo de bioimpedância cabe em "ler os laudos dos seus exames" (autorização 1.1) e em "laudo de exame" (aditivo 1.2, item 2(a))?
2. O termo 1.0 ("medidas") informa o bastante sobre as fotos do corpo até o termo 1.1 da onda 2?
3. A foto clínica do corpo, com base no art. 11, II, "f", pede algo além da concordância registrada por foto, pelo direito de imagem (CF, art. 5º, X; Código Civil, art. 20, a conferir)?
4. As fotos da avaliação podem ficar bloqueadas até a anonimização quando o paciente pede a exclusão (como prontuário), em vez de sair na hora como as do diário?
5. A justificativa da edição (texto da equipe) pode ficar fora da cópia do titular, como o motivo de cancelamento da agenda?
6. Texto livre da equipe no prontuário desidentificado: trocar a justificativa por um marcador e anular a observação (AF-D48) basta, ou o advogado prefere outro tratamento?

**Para o CRN-3 (acrescentar à consulta).** Numeração própria, porque o rascunho da consulta (no Gmail do dono desde
10/10/2026) já tem os itens 1 a 7; a orquestradora junta tudo num só rascunho:
- CRN-P21-1 (complementa o item 4, prazo de guarda): a foto do corpo tirada na avaliação é prontuário (Res. 594/2017, art. 1º, "imagens")?
- CRN-P21-2 (extensão do item 6 ao laudo de bioimpedância, 21B): o relatório ou PDF da avaliação entregue ao paciente com valores lidos pela IA é "material produzido com suporte de IA" (856, art. 37)?
- CRN-P21-3: há resolução do CFN para a avaliação de gestantes em consultório (referência de ganho de peso)?

---

## 11. Boas práticas SBIS NGS1

A meta do dono é a certificação SBIS S-RES (memória `meta-certificacao-sbis`). Este plano mexe em dois requisitos que a
análise de lacunas marca como NÃO ATENDE, e deixa os dois registrados:

1. **NGS1.12.01, correção com versão: passa a atender na avaliação física.** A edição gera uma versão, com
   justificativa obrigatória, feita por quem tem acesso de escrita. A versão anterior fica inativa e acessível em
   "Versões anteriores" (AF-D31). O banco exige a versão na mesma transação da edição (AF-D57), e não só o módulo. **Desvio:** a norma pede que só o autor corrija, e aqui qualquer nutricionista do
   consultório corrige, porque hoje há uma por consultório. O desvio fica registrado nos Global Constraints do plano.
2. **NGS1.12.03, inativar em vez de apagar: desvio conhecido.** A exclusão da avaliação continua física, agora com fotos,
   anexos e versões. Inativar fica no plano SBIS separado (decisão do dono de 06/10). O plano registra o desvio nos
   Global Constraints, e o item vai para o backlog SBIS com a referência às tabelas deste plano.
3. **ECF.07.08 (dados antropométricos):** a superfície corporal entra calculada e a observação entra como campo (AF-D44).
   A circunferência cefálica não entra (é pediátrica, RN-17).
4. **ECF.17.12 (domínios no código):** as listas fechadas (circunferências, dobras, campos do equipamento, atividades,
   motivos de injúria) ficam no código, versionadas. É um desvio conhecido (não são terminologias externas).
5. **Trilha (NGS1.07):** gatilhos nas três tabelas com `patient_id`; `auditRead` nas leituras; nenhuma migration que
   desligue a auditoria.
6. **Autoria e datas (ECF.17.01, ECF.17.05):** `criado_por`, `concordancia_por`, `alterado_por` e os horários são
   gravados pelo gatilho a partir da sessão e do relógio do banco, nunca pelo que o módulo manda.
7. **Integridade:** `versao_formulas`/`versao_formula` permitem reproduzir cada número (RN-356); versões sem UPDATE (REVOKE) e
   arquivos sem UPDATE (gatilho); `energy_calcs` sem UPDATE no banco (gatilho `energy_calcs_imutavel`, AF-D56) e sem
   DELETE no código.
8. **NGS1.08.09 (importação de dispositivo externo):** não se aplica a este plano (o laudo é só anexado). Passa a se
   aplicar no 21B (AF-D33).

---

## 12. Riscos

| ID | Risco | Mitigação |
|---|---|---|
| R-330 | Coeficiente errado vai para a prescrição | Portão por fórmula (AF-D34): só entra a validada pela Debby, com o teste do exemplo do artigo; `versao_formula(s)` gravada para reproduzir e corrigir; aviso de população |
| R-331 | A P-08 demora e o plano entra quase sem fórmulas novas | Aceito: fotos, circunferências, bioimpedância, edição e listas fechadas não dependem de fórmula. Cada fórmula liga depois com um PR de uma linha. Fontes difíceis (Guedes 1985, Petroski 1995, Faulkner 1968) podem ficar desligadas sem travar nada |
| R-332 | Massa em kg revela o peso oculto, ou uma série nova vaza no app | Listas fechadas (T1), leitura própria do portal (`avaliacoesParaOPortal`) e teste de chaves com uma avaliação "cheia" (CS-332) |
| R-333 | Anonimização aborta todo dia por causa da FK `NO ACTION` das fotos | Passo próprio fora de `anexosDoPaciente` (RN-352) e teste com fotos e com uma foto no meio |
| R-334 | Cascata das versões e `ULTIMAS` não se comportam como o previsto com a RLS forçada | **Fechado na revisão da spec** (AF-D55): a cascata roda como dono, sem a RLS forçada nem o REVOKE; `anthropometry` entra em `ULTIMAS` antes de `patients`; versões em `SO_INSERE`; o teste prova com o papel do app |
| R-335 | Upload e conversão estouram a memória da VPS | 2 conversões ao mesmo tempo, `limitInputPixels`, 15 MB de entrada, lado de 2.000 px, 8 MB por avaliação (RNF-335) |
| R-336 | O ZIP do titular passa do teto com muitas fotos | Fotos entram depois dos documentos (RN-353); lista do que ficou de fora; medir na T8; leitura em fluxo fica no backlog se o teto for atingido |
| R-337 | Formulário de cerca de 70 campos fica ruim no celular e no teclado | Seções recolhíveis, atalhos entre grupos, `fieldset`/`legend`, CS-330 com E2E de teclado, `revisor-interface` na T5 |
| R-338 | `tmb` ou `fator_atividade` nulo quebra um leitor esquecido; fórmula ou protocolo novo sai "undefined" num mapa de rótulo | Busca por `\.tmb\b` e `\.fatorAtividade\b` (leitores da DEP-AF4), o tipo `number \| null`, que obriga o compilador, e a fonte única de rótulos com o teste que percorre os ids (T10). Voltar para antes do PR 3 com cálculos EER gravados mostra TMB 0 nos leitores antigos (`Math.round(null)`), inclusive no worker antigo durante a janela do deploy: o EER só liga na tela (`validada: true`) depois do PR 3 estável em produção (PM-AF13) |
| R-339 | %G de métodos diferentes misturados na leitura da nutricionista | Uma série por método na Evolução, o método ao lado do %G em toda tela do painel, e só o %G de dobras no app e na IA |
| R-340 | Um leitor esquece `metodoDaAvaliacao`/`faseDaAvaliacao` e trata o legado como "sem método" | Guarda de busca (RN-338) |
| R-341 | Conflito de migration com os Planos 18 PR 2, 19, 20 PR 2, 22 e 23 | PR 1 pequeno e cedo; §5 de `sessoes-paralelas.md` a cada rebase; migration do gasto só no PR 3 (AF-D39) |
| R-342 | O E-09 diz que as fotos pedem o termo 1.1 antes | Baixa probabilidade (a base é o art. 11, II, "f"). Se acontecer, "Incluir foto" fica atrás do termo 1.1 da onda 2 (meia tarefa) |
| R-343 | Edição concorrente sobrescreve a outra aba | Concorrência otimista pelo `updated_at` (RN-342) e mensagem própria |
| R-344 | A nutricionista toma as três linhas de Schofield (FAO/OMS 1985, FAO/OMS/UNU 2001, Schofield) por três métodos | Referência curta que diz o que cada uma é (AF-D22) |
| R-345 | 12 tarefas cheias para uma sessão | Três PRs separados; a PD-44 já saiu para o 21B; a T11 (tela do gasto) pode ir para a onda 3 sem perder o resto |
| R-346 | Volta atrás para imagem anterior ao PR 1 deixa fotos de titular anonimizado no disco | O passo da anonimização entra no PR 1 (RN-352); a rede de segurança da varredura diária apaga o resíduo quando a imagem nova volta; registrado nos Global Constraints (PM-AF13) |

Também: o CI fica em fila no runner único (cerca de 30 min por PR), com três sessões disputando CPU com a produção, por
isso a revisão pesada é escalonada. E **não exigir snapshot** antes da migration em produção (o snapshot da Hostinger
congela a VPS, CLAUDE.md do servidor): a migration é só aditiva e o backup restic é diário.

---

## 13. Conflitos com as sessões paralelas

**Onda 1** (conferido em 17/11/2026: `nutridebby-18` 2061d0c, `nutridebby-b` 3fc8b51, `nutridebby-c` c9ade41)

| Sessão | Arquivos em comum com o Plano 21 | Como evitar |
|---|---|---|
| Plano 18 PR 2 (`plano-18-pr2`) | `src/db/schema/pacientes.ts` (`patientCadastro` × colunas de `anthropometry`/`energy_calcs`); `drizzle/` (0124/0125 no branch); `src/modules/pacientes/lgpd.ts` e `exportacao-job.ts`; `test/isolamento.test.ts`; `src/modules/ia/resumo-dados.ts` (nome social no cabeçalho do pedido, `comNomeSocial`, × o bloco das avaliações, `:82-105`); `src/modules/ficha/secoes/*` e `textos.ts`; `src/modules/pacientes/prontuario-pdf.tsx` (bloco `Identificacao`, +31 linhas, × antropometria e gasto do 21); `no-app.test.ts` (paridade com `evolucaoParaPaciente().avaliacoes`) | Blocos diferentes; no rebase, juntar (§5, passo 2). O 21 **não toca** `ficha/secoes/*`; em `textos.ts`, só acrescenta, depois do merge do 18 PR 2, as ressalvas de `MSG_NO_APP.evolucao` (§4.1, AF-D35) e o caso de paridade em `no-app.test.ts`, com aviso à sessão do 18. As fórmulas usam `patients.sexo`, nunca a identidade de gênero. O 21 rebaseia `resumo-dados.ts` depois do merge do 18 PR 2 |
| Plano 19 (`plano-19-plano-alimentar-2`) | `src/db/rls-guard.ts`, `test/isolamento.test.ts`, `drizzle/`, `src/modules/ia/resumo-dados.ts` (bloco do plano publicado, `:128-180`, × o bloco das avaliações), `src/modules/ajuda/conteudo.ts`, `e2e/painel-rotas.ts`; `test/isolamento.test.ts` (`ULTIMAS`: o 19 acrescenta itens depois de `'patients'`, o 21 põe `'anthropometry'` antes dele); o editor do plano (`rascunho.ts`, `energyCalcId`, `meta_kcal` 500–10.000) | Hunks diferentes em `resumo-dados.ts`; listas só acrescentadas; o 21 **não toca** `rascunho.ts` nem o editor; o contrato `{ id, kcal, rotulo }` e o significado de `get` ficam (CS-334); só `meta.ts` muda, e o 19 não toca nele; a marca "(estimado)" do peso dos g/kg no editor (AF-D52) é uma linha acrescentada à tela do 19 depois do merge dele |
| Plano 20 PR 2 (`plano-20-financeiro`) | `src/modules/pacientes/antropometria.test.ts` (`registrarAtendimento` passa a devolver `{ id, cobranca }`); `exportacao-job.ts` e `lgpd.ts` (seção `financeiro`, `app_anonimizar_financeiro`); `src/modules/plataforma/dpa.ts` (1.1); `ajuda/conteudo.ts`; `CLAUDE.md` | Usar a forma nova do atendimento nos testes depois do rebase; só acrescentar em `exportacao-job.ts`/`lgpd.ts` (o passo `apagarArquivosDasAvaliacoes` numa linha própria, perto de `apagarTermosDeAutorizacao`); o 21 **não toca** `dpa.ts` (AF-D21) |

**Onda 2** (propostas de 17/11/2026)

| Plano | Ponto | Como evitar |
|---|---|---|
| Plano 22 (exames e prescrição) | Numeração (o 22 vai para 370–399); `drizzle/`; o 22 **não** cria tipo de arquivo novo nem toca a IA; `exportacao-job.ts` (comentário "menos as staff_only" de `:326` e as chaves de `exames`) | Faixas separadas (AF-D36); só o número de migration pode conflitar; a PD-44 não depende do 22 (AF-D33); o comentário de `:326` passa a citar as duas exceções no rebase |
| Plano 23 (agenda 2) | `consultations` ("Retorno previsto"); `anthropometry` tem FK composta para `consultations`; `portal/jornada.ts` (`avaliacoesNaTransacao` e a série de peso), `exportacao-job.ts`, `lgpd.ts`, `SO_APAGA.patients` e `ULTIMAS` (`locais_atendimento` depois de `'appointments'`) | Nenhum efeito de schema; no rebase, conferir que a T4 usa a forma nova do atendimento e o campo novo do 23; nos arquivos comuns, só acrescentar linhas |
| Termo do paciente 1.1 | O 22 propõe o termo 1.1 único da onda 2 | A frase das fotos (§10) vai para esse pacote; a orquestradora junta (AF-D20) |

**Arquivos disputados de todos** (só acrescentar, `sessoes-paralelas.md` §6): `src/db/rls-guard.ts`,
`test/isolamento.test.ts`, `src/modules/plataforma/audit.ts` (`ENTIDADE_ROTULO`), `src/modules/plataforma/armazenamento.ts`
e `src/db/schema/platform.ts` (tipos de arquivo), `e2e/painel-rotas.ts`, `scripts/e2e-seed.ts`,
`src/modules/ajuda/conteudo.ts`, `e2e/portal.ts`, `e2e/ia-nutri.spec.ts`, `docs/manual-tecnico/`, o índice dos planos e o `CLAUDE.md`. No `CLAUDE.md`, a frase do
Plano 21 vai só no fim das regras **2** (`STAFF_ONLY`, versões só pela cascata), **8** (entidades novas, versões,
`auditRead` das fotos) e **9** (tipos `avaliacao_foto`/`avaliacao_anexo`, passo próprio da anonimização, exclusão da
avaliação). A regra 1 não muda, porque o 21 não cria exceção de RLS. Conferir com `grep -c "Plano 1[789]\|Plano 2[0-3]"`
antes e depois do rebase.

---

## 14. Decisões

O dono delegou as decisões de produto da onda 2 ("seguir as recomendações sem parar para perguntar"). Cada decisão
abaixo é a recomendação adotada, com o porquê. As marcadas "*Acertada pela crítica*" mudaram depois da crítica de
completude, conferidas no código. O dono pode corrigir qualquer uma.

### 14.1 Decisões da proposta (recomendações adotadas)

| ID | Decisão | Porquê | Onde |
|---|---|---|---|
| AF-D1 | **Sem aba nova.** Tudo fica nas abas Antropometria, Gasto energético e Evolução, com subpáginas, e o rótulo "Antropometria" continua | Uma 14ª aba não cabe a 1280 px (R-266, `abas.tsx:38-43`); mudar o rótulo quebra E2E, guia e ajuda sem ganho | §4.1 |
| AF-D2 | **Fases adulto, idoso e gestante; criança fora** | RN-17/D-11 (só adultos), repetida em várias specs e no termo; reabrir pede LGPD, art. 14, e responsável legal | RN-341, §2.2 |
| AF-D3 | **Circunferências com ids novos no mesmo `jsonb`.** `braco`, `coxa` e `panturrilha` ficam como legado só de leitura, sem migração de dados. *Acertada pela crítica:* na edição, a nutricionista pode dizer o lado da medida antiga, e o valor passa para a sucessora (com versão) | Não dá para adivinhar o lado; com a resposta dela, a série continua sem migração em massa | RN-331, US-330 |
| AF-D4 | **O app recebe só a lista fechada** `CIRCUNFERENCIAS_DO_APP`, e a Jornada também. *Acertada pela crítica:* a lista inclui as sucessoras com lado do braço, da coxa e da panturrilha, para o app não perder essas medidas nas avaliações novas | RN-203 (massa em kg revela o peso) não vale para circunferência em cm, que o app já mostra; RN-206; fecha o prefixo `circ_` | RN-345, §9.7 |
| AF-D5 | **O resumo da IA manda só a lista fechada** `CIRCUNFERENCIAS_DA_IA` (igual à do app), %G só de dobras, peso e altura estimados nulos, IMC da gestante nulo e `tmb` e `fator_atividade` nulos no EER. Fotos, anexos, fase, gestação, bioimpedância, diâmetros e observação nunca vão | RN-109; tudo cabe em "medidas" e "cálculos de gasto energético" da autorização 1.1, sem versão nova; fecha o `jsonb` inteiro | RN-346 |
| AF-D6 | **`perc_gordura` vale para os três métodos no painel, sempre com o método.** *Acertada pela crítica:* o app e a IA recebem só o %G de dobras, e a Evolução tem uma série por método | O cabeçalho e a Evolução leem um campo só; misturar bioimpedância e dobras na série do app criaria uma "queda" que é só troca de método (RN-206) | RN-337, RN-345, RN-355 |
| AF-D7 | **`metodo_composicao` e `fase` aceitam nulo (nulo = legado derivado), sem backfill** | Sem UPDATE em tabela auditada e sem janela de erro no deploy; os helpers são obrigatórios (guarda) | RN-338, §9.1 |
| AF-D8 | **As 9 dobras sempre visíveis**, com as do protocolo marcadas; trocar o protocolo não apaga; trocar o método descarta ao salvar, com aviso | É a função do Dietbox ("os métodos não se misturam") sem perder o que foi digitado | RN-333, RN-334 |
| AF-D9 | **Fracionamento calculado na leitura** (dobras e Weltman); na bioimpedância, vale o digitado | O equipamento mede; a fórmula pode mudar com a P-08 e não deve ficar congelada numa coluna | RN-339, US-331 |
| AF-D10 | **Classificação do IMC, RCQ, faixa de peso e superfície corporal calculados na leitura, só no painel, "segundo {referência}".** *Acertada pela crítica:* o RCQ diz "acima/abaixo do ponto de corte", nunca "risco aumentado" sozinho | Res. 600, D.1.1 (o diagnóstico é dela) e RN-206 | RN-339 |
| AF-D11 | **"Faixa de peso pelo IMC" no lugar de "peso ideal"** | Normas D-g; estigma; RN-206 | US-335 |
| AF-D12 | **Altura e peso estimados gravados na avaliação, com a marca, e a altura do joelho como campo novo.** *Acertada pela crítica:* a marca aparece em toda saída do painel e no gasto, que a grava; o app e a IA não recebem o valor estimado; Chumlea usa o lado da referência | O IMC é GENERATED e precisa da altura; estimativa não pode passar por medida fora do painel | RN-340 |
| AF-D13 | **Gestante:** idade gestacional em dias, peso pré-gestacional, IMC pré (OMS), ganho até agora, faixa de ganho total "segundo Surita et al. (2023)" (faixas de Surita et al. 2023 / MS 2022, sobre as curvas de Kac et al. 2021, que não são recomendação de ganho; a adoção pelo MS no texto só com o documento validado; emenda E-2); sem dobras nem Weltman; bioimpedância sem classificação; curva semanal fora. *Acertada pela crítica:* no gasto, só o EER 2005, com o trimestre **derivado da idade gestacional**; o EER 2023 da gestação espera a P-08; o app não recebe o IMC da gestante | Normas D-i e §4.3; o NASEM 2023 tem equação própria com a idade gestacional; o IMC não se interpreta na gestação | RN-341, RN-362, RN-345 |
| AF-D14 | **`anthropometry_files`** com tenant, paciente, `STAFF_ONLY`, auditoria (`antropometria_arquivos`) e FK `NO ACTION`. *Acertada pela crítica e pela revisão:* sem UPDATE pelo gatilho `anthropometry_files_imutavel` (AF-D55), `REVOKE TRUNCATE`, `IMUTAVEIS` | Regra 9; o app nunca lê; mesmo molde de `exam_submission_files` | §9.2, §9.5 |
| AF-D15 | **Foto em JPEG/PNG gravada como JPEG sem metadados; anexo em PDF/JPEG/PNG; sem DOCX nem HEIC; 5 fotos (uma por posição), 5 anexos e 8 MB por avaliação, com trava.** *Acertada pela crítica:* 15 MB de entrada por arquivo; o laudo do equipamento é um tipo da linha (no máximo 1) | Regra 9 (`zip` só na exportação); GPS e EXIF; memória da VPS | RN-347 |
| AF-D16 | **Só a equipe inclui fotos** | Normas D-b: sem política nova de escrita do paciente; foto íntima só na consulta | §3 |
| AF-D17 | **Fotos nunca no app nem na IA; sem compartilhar nem montagem exportável; comparação só na tela** | Decisão do dono, classe (c), por prudência: a Res. CFN 599, art. 58 (e a 856, art. 69, § 2º, a conferir) veda divulgar imagem corporal, não o acesso da nutricionista ao prontuário; normas D-c | RN-349, RN-351, US-339 |
| AF-D18 | **Concordância do paciente com as fotos registrada.** *Acertada pela crítica:* na **própria linha da foto** (quem e quando, pelo banco), não em `anthropometry` | Gravar na avaliação faria um UPDATE clínico (e uma versão) só por causa da foto; não é consentimento LGPD | RN-348, §9.2 |
| AF-D19 | **Fotos e anexos são prontuário:** ficam no bloqueio, saem na anonimização e vão no ZIP. *Acertada pela crítica:* a anonimização usa um **passo próprio** (`apagarArquivosDasAvaliacoes`) fora de `anexosDoPaciente`, porque o laço de lá não usa `naMesmaTransacao` e a FK `NO ACTION` faria a anonimização falhar todo dia | Res. CFN 594, art. 1º ("imagens"); molde de `apagarTermosDeAutorizacao` (`lgpd.ts:313`) | RN-352 |
| AF-D20 | **O termo do paciente não sobe no Plano 21.** *Acertada pela crítica:* a frase das fotos vai para o pacote único do termo 1.1 da onda 2 (com a F-D17 do 20 e os pedidos do 22) | Normas D-d; um aceite novo de todos só uma vez na onda | §10 |
| AF-D21 | **DPA sem carona.** *Acertada pela crítica:* a 1.1 do Plano 20 já está fechada; a citação das fotos entra na próxima versão, sem 1.2 só por isso | "Medidas" e "dados de saúde" já cobrem; reabrir um PR pronto custa mais | §10 |
| AF-D22 | **`fao_oms` vira "FAO/OMS (1985)"**; entram `fao_oms_2001` (Schofield só peso, relatório de 2004) e `schofield` (peso e altura). Toda fórmula e todo protocolo têm nome com ano. *Acertada pela crítica:* a referência curta explica as quase duplicadas; o rótulo do JP 3/7 muda com o sexo (Jackson e Pollock 1978 / Jackson, Pollock e Ward 1980); o EER 2023 é "NASEM", não "IOM" | O id gravado não muda; a nutricionista não confunde três linhas de Schofield com três métodos; referência certa | §6.2, RN-356 |
| AF-D23 | **EER (2005 e 2023) dá o GET direto:** `tmb` e fator nulos, nível obrigatório, sem atividades nem injúria. *Acertada pela crítica:* exige 19 anos ou mais (com 18, "—" e o motivo); com IMC de 25 ou mais, aviso de população até a P-08 escolher a equação | Normas §3.2 (não multiplicar de novo); as equações de adulto valem a partir de 19 anos | RN-358 |
| AF-D24 | **MLG só de uma avaliação com composição**, gravada no cálculo com o método; `anthropometry_id` sem FK. *Acertada pela crítica:* o servidor **calcula** a MLG da avaliação do próprio paciente com uma fórmula só (P × (1 − %G/100)), e nunca aceita a MLG do formulário | Sem a regra, um id de outro paciente do mesmo tenant passaria (sem FK); a massa magra do equipamento muda de definição conforme o aparelho | RN-359 |
| AF-D25 | **"Atleta" é um filtro de apresentação** (Katch-McArdle e as duas Tinsley; Tinsley só lá), sem coluna | A fórmula gravada já basta | US-344 |
| AF-D26 | **Atividades de uma lista fechada no código** (MET do Compêndio, validada), com parcela líquida (MET − 1). *Acertada pela crítica e pela revisão de normas:* com atividade, o fator de atividade vai até o teto da linha validada da P-08 (1,40 proposto), e o servidor recusa acima; sem o teto validado, a seção não aparece | Sem tabela nem RLS; o aviso sozinho não evita contar o exercício duas vezes; um teto sem fonte bloquearia uma escolha técnica dela (C-332; Res. 599, art. 39) | RN-360 |
| AF-D27 | **Fator de injúria desligado por padrão**, lista com fonte, valor escolhido por ela dentro da faixa do motivo. *Acertada pela crítica:* o teto vem da lista validada; o CHECK do banco é largo (1,00 a 2,50) | Normas §3.2; a tabela de Long chega perto de 2,1 em queimadura extensa (a conferir) | RN-361 |
| AF-D28 | **"Energia para o objetivo"** (a função VENTA do Dietbox, sem a sigla) é gravada no cálculo; a premissa de 7.700 kcal/kg e o limite aparecem; abaixo da TMB, só um aviso factual; sem pisos de 1.200/1.500 kcal | Normas §5; não há fonte para os pisos; a sigla não tem fonte achada | RN-363 |
| AF-D29 | **"Usar como meta do plano" continua sendo uma ação no editor;** o cálculo com objetivo oferece o valor do objetivo, rotulado "estimativa"; só `meta.ts` muda. *Acertada pela crítica:* o objetivo só é oferecido se estiver entre 500 e 10.000 kcal (CHECK `meta_kcal` do Plano 19); fora disso, oferece o GET | Res. 600, D.1.2; um objetivo de 400 kcal quebraria o salvamento automático do editor | RN-364, CS-334 |
| AF-D30 | **Regra de bolso só com a tabela e a fonte validadas pela Debby;** sem isso, vai para o backlog. Não grava | Normas D-j: não há referência única para as faixas | RN-365 |
| AF-D31 | **Avaliação editável com versão.** *Acertada pela crítica:* `anthropometry_versoes` (só inclusão, `staff_only`, auditada), justificativa obrigatória, o id da avaliação não muda, "Versões anteriores" com `auditRead`; a versão fica na anonimização (é prontuário), com os textos livres desidentificados (AF-D48), e sai na exportação com a justificativa só no escopo da equipe; concorrência otimista. A exclusão continua física, com o desvio registrado | Com cerca de 70 campos e fotos, refazer é inviável; o `audit_log` não guarda o conteúdo (`0007`), e editar no lugar criaria a dívida NGS1.12.01 agora | RN-342, RN-343, §9.3, §11 |
| AF-D32 | **O PDF do prontuário lista o medido ou digitado e conta as fotos, sem imprimir imagem.** *Acertada pela crítica:* também sem classificação, faixa de peso, fracionamento, superfície corporal ou energia para o objetivo | Memória do worker; minimização; estimativa não é conduta (RN-194, C-197) | RN-354 |
| AF-D33 | **A leitura do laudo pela IA (PD-44) sai para o plano 21B, na onda 3.** *Acertada pela crítica:* a premissa "depois do Plano 22" era falsa (o 22 não toca a IA); o bloqueio real é o E-09, item 1; o 21B inclui a NGS1.08.09 (procedimento e aviso de calibração no manual). Aqui fica "Anexar laudo do equipamento" | Separa o risco de IA (tipo de tarefa, prompt, avaliação T16, portão) do resto; a função de anexar existe sem IA | §2.2, US-333 |
| AF-D34 | **Id e versão da fórmula gravados; seletor com referência e população; aviso sem bloqueio; apêndice validado e teste pelo exemplo do artigo.** *Acertada pela crítica:* **portão por fórmula**, com `validada` em cada protocolo, ferramenta e fórmula; a não validada não aparece e é recusada; habilitar = PR de uma linha com o teste. O merge do PR 2 e do PR 3 **não** espera a P-08 inteira | Uma fonte difícil (Guedes, Petroski, Faulkner) seguraria fotos e edição, que não têm risco de fórmula | RN-356, CS-331 |
| AF-D35 | **As âncoras `#nova-avaliacao` e `#novo-calculo` e os arquivos de seção da ficha não mudam.** *Acertada pela revisão:* em `ficha/textos.ts`, só o acréscimo das ressalvas de `MSG_NO_APP.evolucao`, depois do merge do 18 PR 2; os textos novos do cabeçalho moram em `MSG_ANTROPO` | São do Plano 18 PR 2; o cartão "No app" não pode afirmar o que deixou de valer (peso estimado, gestante, %G de outro método) | §4.1 |
| AF-D36 | **Numeração US-330..349 / RN-330..369 (e RNF, CS, C, R no bloco 330)** | Convenção de bloco por plano dos Planos 18 a 20; a crítica do 22 já o leva para 370 a partir desta faixa, e o 23 usa 400. A crítica do 21 pedia 370, o que colidiria de novo (§17) | Cabeçalho |
| AF-D37 | **"Relatório por fase" = Evolução e PDF do prontuário agrupados por fase;** sem PDF da avaliação para o paciente. *Acertada pela crítica:* a diferença "primeira e última" só é calculada dentro da mesma fase. *Acertada pela revisão:* no PDF, as avaliações saem agrupadas por fase, na ordem da data dentro do grupo | CRN-P21-2; RN-194; um IMC de gestante contra um de adulto não tem leitura | RN-354, RN-355 |
| AF-D38 | **`energy_calcs` nunca se edita nem se apaga e `get` é sempre o GET;** o objetivo fica numa coluna própria | Editor do Plano 19 (`energyCalcId`) | RN-366 |

### 14.2 Decisões da crítica de completude

| ID | Decisão | Porquê | Onde |
|---|---|---|---|
| AF-D39 | **As colunas de `energy_calcs` vão numa migration própria no início do PR 3**, não no PR 1 | O formato depende da P-08 (EER da gestante pela idade gestacional, equações para IMC ≥ 25); nenhum outro plano da onda toca `energy_calcs`; a migration é gerada de novo sobre a `main` de qualquer jeito | §9, PM-AF1 |
| AF-D40 | **Weltman com dois sítios abdominais** (`abdome_1`, `abdome_2`), média na conta, num `jsonb` próprio | Os artigos de 1987/1988 usam a média de dois sítios; usar a circunferência "Abdome" do tronco daria um %G sistematicamente diferente | RN-336 |
| AF-D41 | **O portal lê as avaliações por `avaliacoesParaOPortal`** (colunas explícitas), não pelo `select()` do painel | Bioimpedância, gestação e observação não devem nem chegar à memória do processo na sessão do paciente; o teste de chaves fica mais forte | RN-345, §4.2 |
| AF-D42 | **CHECKs de exclusividade do método no banco** (§9.1) | Protege contra um caminho de escrita esquecido; custo baixo; aceitam as linhas antigas | RN-333 |
| AF-D43 | **No ZIP, fotos e anexos da avaliação entram depois dos laudos, dos PDFs assinados e dos termos** | O teto de memória não pode deixar um documento assinado de fora por causa de fotos | RN-353 |
| AF-D44 | **Observação livre (até 2.000) e superfície corporal (Mosteller, calculada na leitura)** | Lacuna ECF.07.08 da SBIS, de custo baixo; a observação nunca vai à IA nem ao app | RN-344, RN-339 |
| AF-D45 | **Circunferências em seções recolhíveis com atalhos entre os grupos**, não em abas como no Dietbox | Copiamos a função, não o layout; seções funcionam melhor com o teclado e a 360 px (CS-330) | §7 |
| AF-D46 | **Entrega em 3 PRs e 12 tarefas:** PR 1, fundação; PR 2, avaliação física (T2–T8); PR 3, gasto energético (T9–T12). O merge de cada PR depende só das fórmulas que ele **liga** (AF-D34) | Um PR de fundação pequeno fixa a migration antes das do 22 e do 23 e fecha as duas aberturas cedo; o gasto precisa da MLG da avaliação | §15 |

### 14.2.1 Decisões da revisão da spec (17/11/2026)

| ID | Decisão | Porquê | Onde |
|---|---|---|---|
| AF-D47 | **Gestante: o CHECK continua recusando dobras e Weltman como método**, com texto factual ("o sistema não calcula … os protocolos não foram criados com gestantes"), sem imperativo; a bioimpedância da gestante tem o aviso do manual do equipamento | O método "dobras" existe para calcular o %G; registrar dobras sem cálculo abriria uma combinação nova (dobras sem %G) que os CHECKs de exclusividade, `metodoDaAvaliacao` e as séries teriam de tratar, e o briefing não pede dobras cruas da gestante. Se a Debby pedir na P-08, soltar o CHECK é *expand* (`fase is distinct from 'gestante' or perc_gordura is null or metodo_composicao = 'bioimpedancia'`), no backlog (§19). A conduta continua dela (Lei 8.234, art. 3º; Res. 600, D.1.1): o sistema diz o que não calcula e não manda usar outro método | RN-333, US-336, §9.1 |
| AF-D48 | **Na anonimização, a justificativa de cada versão vira "Texto removido na anonimização." e a observação é anulada** (na avaliação e na chave `observacao` de `versoes.dados`), por `app_anonimizar_avaliacoes` (SECURITY DEFINER, contexto `worker`, no PR 1). Os valores clínicos ficam | Precedente mais próximo: o Plano 13 limpa `motivo_retificacao` e o conteúdo dos documentos (0105). Texto livre pode trazer nome ("a Maria pediu…"), e o termo 1.0 promete que o cadastro "deixa de identificar você" (LGPD, art. 5º, III e XI). A §17 rejeitou apagar as versões inteiras (NGS1.12.01), não desidentificar o texto. A observação sai em vez de ficar (como as respostas da anamnese) porque é texto livre sem estrutura, como o conteúdo dos documentos. E-09, item 6 | RN-352, §9.3, §10 |
| AF-D49 | **Insumos do gasto:** peso, altura, fase e idade gestacional vêm da avaliação mais recente (`medidasRecentes`), com peso e altura editáveis e "(estimado)" só enquanto o valor é o da avaliação; a MLG vem da avaliação mais recente **com %G**, mostrada com a data (`origemMlg`, sempre visível); o formulário manda o id dela num campo oculto e o servidor confere paciente e %G (RN-359). Sem seletor de avaliação neste plano. `anthropometry_id` = a avaliação das medidas; `mlg_anthropometry_id` = a da MLG | Hoje o cálculo funciona sem avaliação e com peso digitado (`calculo-form.tsx`): tirar isso seria regressão. A avaliação mais recente pode não ter composição, e ligar a MLG a ela travaria Katch-McArdle. Duas colunas deixam claro o que cada id quer dizer. O seletor vai para o backlog (§19) | RN-359, RN-362, US-343, §7, §9.4 |
| AF-D50 | **Gordura visceral como nível do equipamento** (inteiro, 1–59), não % | O briefing fala em "% de gordura visceral", mas os equipamentos não informam %, e a escala depende do aparelho (nível 1–59, 1–20 ou área em cm²); por isso o rótulo diz "nível do equipamento" e o sistema não classifica (a P-08 confere rótulo e faixa) | RN-335, §9.7 |
| AF-D51 | **No app, a série legada ("Braço") e a sucessora com lado ("Braço relaxado (direito)") não se juntam sozinhas**; o ponto antigo passa para a sucessora só quando a nutricionista diz o lado na edição (RN-331) | Juntar exigiria adivinhar o lado; a edição com versão é o caminho que já existe | RN-345, US-341 |
| AF-D52 | **`contextoDoPaciente` (`meta.ts`) devolve `pesoEstimado`** (PR 3); o editor do plano mostra "(estimado)" junto do peso dos g/kg numa linha acrescentada à tela do 19, depois do merge dele | O editor usa o peso da última avaliação (D15) e não pode fazer conta com peso estimado sem a marca (RN-340); a tela é do 19, por isso só depois do merge | RN-340, §13 |
| AF-D53 | **O filtro "Adulto · Atleta" do gasto é um `radiogroup` "Mostrar fórmulas para"**, que filtra linhas no cliente e grava `?aba=` por `history.replaceState`; a troca desmarca a fórmula escondida e anuncia em `role="status"` | O repo não tem `tablist` (as abas do prontuário são `nav` + `aria-current`); um tablist sem `tabpanel`, `aria-controls` e roving tabindex fica incompleto, e a navegação pelo servidor descartaria o que foi digitado | §7, US-344, RNF-332 |
| AF-D54 | **Guia próprio do manual guiado, `avaliacao-fisica` (versão 1)**, antes de `prontuario` em `GUIAS`, com o padrão `^/painel/pacientes/${ID}/(antropometria\|gasto-energetico\|evolucao)(/.*)?$` (precedente: `plano-alimentar`); entra na T5 (formulário, edição, fotos) e é estendido na T11 (gasto); o `prontuario` fica na versão 3 | O passo do `prontuario` ("Registre as medidas em Antropometria") fica velho, e mexer nele sobe a versão e quebra os pinos de `conteudo.test.ts`; o PR 2 sai sozinho e não pode ficar sem ajuda | §6.2, PM-AF5, PM-AF8 |
| AF-D55 | **`anthropometry_files` sem UPDATE pelo gatilho `anthropometry_files_imutavel`** (não `REVOKE UPDATE`), em `IMUTAVEIS`; **`anthropometry_versoes` com `REVOKE UPDATE, DELETE, TRUNCATE`, em `SO_INSERE`**, saindo só pela cascata; `anthropometry` em `ULTIMAS`, antes de `patients`. R-334 fechado | O teste de isolamento roda UPDATEs sem efeito em toda tabela fora de `SO_INSERE`, e o REVOKE daria 42501 de permissão; todo precedente com `REVOKE UPDATE` está em `SO_INSERE`; a cascata roda como dono, sem a RLS forçada nem o REVOKE | §9.2, §9.3, §9.5, §9.8 |
| AF-D56 | **`energy_calcs_imutavel`** (BEFORE UPDATE, 42501 com `NEW IS DISTINCT FROM OLD`) no PR 3, como SQL extra da migration gerada; `energy_calcs` em `IMUTAVEIS`; o DELETE continua só com a RLS | O `get` e o `energia_objetivo` alimentam a meta do plano (Plano 19, `energy_calc_id`); "sem UPDATE" não pode valer só no código (§11, item 7) | RN-366, §9.4 |
| AF-D57 | **O banco exige a versão:** o gatilho de UPDATE de `anthropometry` recusa mudança clínica sem a linha de versão desta transação e grava `updated_at` | Sem isso, a NGS1.12.01 mora só no módulo; o `updated_at` da concorrência otimista também passa a ser do banco | RN-342, §9.1, §11 |
| AF-D58 | **A política `paciente_arquivos` de `stored_files` esconde `avaliacao_foto` e `avaliacao_anexo` da sessão de paciente** (recriada na custom, como a 0090 fez com `documento_base`) | Sem isso, a sessão de paciente veria quantas fotos do corpo existem, quando foram incluídas e o caminho; a garantia tem de estar no banco, não só no código | RN-351, §9.5 |

### 14.2.2 Decisões do plano (AF-D59 a AF-D77, entram na T12)

Decisões tomadas ao escrever e executar o plano (`docs/superpowers/plans/2026-11-17-nutridebby-21-avaliacao-fisica.md`, seção "Decisões"). Valem como as demais; as que mudam a forma das tarefas estão no próprio plano.

| ID | Decisão | Porquê |
|---|---|---|
| AF-D59 | **O código do Plano 21 roda na Sessão A em `../nutridebby-a`** (porta 3101, banco `nutri_dev_a`), depois de fechada a sessão do Plano 17 (já na `main`) e decidido o destino das memórias de agente pendentes nesse worktree; o worktree `../nutridebby-21` (só documento) é removido antes, com OK do dono | O `sessao-paralela.sh` só conhece `a`, `b` e `c`; a porta e o banco do §3 são da Sessão A; o git não deixa o mesmo branch em dois worktrees; mesmo arranjo do Plano 23 (AG-D46) |
| AF-D60 | **Bloco de IP do E2E `10.9.21.x`** (`.1`–`.9` avaliação no teclado, `.10`–`.19` bioimpedância, fotos e edição, `.20`–`.29` gasto) | Regra da orquestradora (sufixo = número do plano); livre em todos os worktrees em 17/11/2026 |
| AF-D61 | **`DOBRAS` (9) com fonte única em `formulas-composicao.ts`**, reexportado por `formulas.ts`; `antropometria-constantes.ts` não tem uma segunda lista | Hoje `DOBRAS` mora em `formulas.ts` e tem importadores no formulário e no serviço; duas listas iam divergir. `formulas-composicao.ts` também é sem import de servidor, então o formulário continua podendo importá-lo |
| AF-D62 | **Nomes dos CHECKs** (`anthropometry_jsonb_objetos`, `anthropometry_metodo_valido`, `anthropometry_metodo_protocolo`, `anthropometry_so_dobras`, `anthropometry_so_bioimpedancia`, `anthropometry_so_weltman`, `anthropometry_nenhum_sem_gordura`, `anthropometry_bia_com_gordura`, `anthropometry_faulkner_sem_densidade`, `anthropometry_fase_valida`, `anthropometry_fase_e_metodo`, `anthropometry_gestacao_ig`, `anthropometry_gestacao_peso_pre`, `anthropometry_gestante_metodo`, `anthropometry_ig_faixa`, `anthropometry_peso_pre_faixa`, `anthropometry_joelho_faixa`, `anthropometry_observacao_tamanho`, `anthropometry_versao_formulas_valida`; em `energy_calcs`: `energy_calcs_eer_sem_tmb`, `energy_calcs_eer_sem_fator`, `energy_calcs_eer_nivel`, `energy_calcs_eer_idade`, `energy_calcs_mlg`, `energy_calcs_mlg_avaliacao`, `energy_calcs_atividades`, `energy_calcs_injuria`, `energy_calcs_injuria_faixa`, `energy_calcs_fase_valida`, `energy_calcs_gestacao_ig`, `energy_calcs_gestante_eer_2005`, `energy_calcs_objetivo`, `energy_calcs_versao_formula_valida`) **e o gatilho `anthropometry_files_sem_apagar` já no PR 1** (DELETE só pela `nutri` com o paciente ativo ou arquivado, e pelo `worker` com o titular bloqueado e `anonimizar_apos` vencido no fuso, ou anonimizado) | A spec deixou os nomes para o plano (§9.1) e o gatilho para a T6 (§19). Como o PR 2 não tem migration, o gatilho só pode nascer no PR 1; ele põe no banco a mesma garantia que a RN-350 põe no serviço (princípio da AF-D57/AF-D58) e não muda o teste de isolamento (o DELETE de B roda como `nutri` com paciente ativo) |
| AF-D63 | **"Quem alterou" vem de `nomesDosAtores(db, ids): Map<id, { nome, papel }>`, a mesma função do Plano 22 (EP-D53)**, acrescentada no fim de `audit.ts` por quem entrar primeiro na `main` (o outro só a reusa), sem tocar em `listAccessHistory`; uma frase só na regra 1 do `CLAUDE.md`, com o uso de cada plano (revisada em 17/11: antes era `nomesDeUsuarios` extraída de `listAccessHistory`) | A regra 1 limita quem lê a tabela `user`; `audit.ts` já lê os nomes para o Histórico. Extrair de dentro de `listAccessHistory` mexeria no trecho que o 18 PR 2 altera (o `map` com `patientId`), e dois nomes para a mesma consulta (21 e 22) dariam conflito no rebase e dois acessores da `user` |
| AF-D64 | **`seriesDasAvaliacoes` recebe um tipo estrutural (`AvaliacaoParaSeries`)**, não `AnthropometryRow`; na T7, `metodo` e `fase` passam a ser **obrigatórios** e o painel (`evolucaoDoPaciente`) mapeia cada linha por `metodoDaAvaliacao`/`faseDaAvaliacao` (revisada em 17/11: antes "o painel continua passando a linha inteira") | O portal lê colunas explícitas (AF-D41) e já filtradas; a linha crua tem `metodoComposicao`/`fase` nulos no legado e não tem `metodo`, e com campos opcionais o %G de bioimpedância e de Weltman cairia em `perc_gordura` sem erro de tipo |
| AF-D65 | **Semáforo do upload em `src/lib/semaforo.ts`**, com espera de até 10 s e 503 | A spec pede espera e 503 (RNF-335); a rota de exames recusa na hora com 429 e guarda o contador no módulo da rota, sem teste. Um helper puro dá o teste da espera sem mudar a rota de exames |
| AF-D66 | **PNG de anexo regravado como PNG sem metadados; foto sempre JPEG** | A spec manda tirar metadados também de JPEG e PNG anexados (RN-347); converter o anexo PNG em JPEG mudaria o formato que a nutricionista enviou (um print de laudo perde nitidez) |
| AF-D67 | **E2E só com fórmulas e ferramentas validadas**; quem liga um item depois acrescenta o caso ao E2E no mesmo PR de uma linha | Um E2E que liga `validada` só no ambiente de teste testaria uma tela que a produção não mostra |
| AF-D68 | **`MSG_GASTO` vai para `gasto-constantes.ts` (sem import)**, reexportado por `gasto-energetico.ts` | Hoje o objeto mora num arquivo de servidor; o formulário `'use client'` do gasto precisa dos textos novos (motivos, EER, atividades) sem puxar `pg` |
| AF-D69 | **`metodoDaAvaliacao` e `faseDaAvaliacao` nascem na T1** (a spec os punha na T3) | As listas fechadas do PR 1 (portal e IA) precisam deles para mandar só o %G de dobras e tirar o IMC da gestante; a T3 só acrescenta as ferramentas |
| AF-D70 | **O resumo da IA continua mandando o id da fórmula** (`formula: c.formula`), não o nome com ano | Mudar o valor de um campo que a IA já recebe não é chave nova, mas muda o texto do pedido e a avaliação T16 da IA; o nome com ano é para pessoas (tela, PDF, exportação, meta) |
| AF-D71 | **Os E2E que usam o formulário de hoje mudam na T5**, não na T8 | O formulário muda na T5; deixar para a T8 deixaria `pacientes.spec`, `portal.ts` e `ia-nutri.spec` quebrados por três tarefas |
| AF-D72 | **Kcal nos rótulos sem separador de milhar** ("1787 kcal", "2008 kcal"), por `kcal()`/`formatarDecimal`, no rótulo do objetivo e no do GET; os exemplos da spec com "1.787" e "1.650" passam a "1787" e "1650" | É a convenção do projeto (`numero.ts:20`, "como a spec escreve") e o pino de hoje em `meta.test.ts`; dois formatos no mesmo `select` do editor confundiriam. O "7.700 kcal" da premissa é texto fixo, não número formatado, e fica |
| AF-D73 | **`rotuloDoProtocolo('nenhum', …)` devolve `'—'` (`SEM_PROTOCOLO`)**, como o `PROTOCOLO` local de hoje; só lança para id fora do CHECK `anthropometry_protocolo_valido` | `nenhum` é o default e está em quase toda linha (sem dobras, bioimpedância, Weltman); o método aparece em coluna própria, então o protocolo ausente é só um traço |
| AF-D74 | **Uma leitura só do portal e da Jornada: `avaliacoesParaOPortalNaTransacao(tx, patientId, { semPeso, auditar })`**, usada por `evolucaoParaPaciente`, `jornadaDoPaciente` e `miniJornadaNaTransacao`; guarda de texto (`anthropometry` só em `portal/avaliacoes.ts`) e de import (`listarAntropometrias` fora do portal) | Com a Jornada mantendo consulta própria, os filtros de segurança (%G só de dobras, estimados e IMC da gestante fora, circunferências por id exato) ficariam em dois lugares, e um terceiro leitor reabriria o vazamento sem que nada quebrasse |
| AF-D75 | **RNF-331 no Vitest pela contagem de consultas** (com 2 e com 200 avaliações, o mesmo número por tela, molde D04-1 de `exportacao.test.ts`); o p95 ≤ 800 ms fica para a pilha de carga (`test/carga`), item no backlog | O Vitest com Testcontainers não mede p95 de forma estável numa VPS com três sessões; o N+1 é o que faz a latência crescer com o número de avaliações, e a contagem o pega de forma determinística |
| AF-D76 | **`evolucao-regras.ts` puro** com `seriesDasAvaliacoes`, `diferencas`, `formatarDiferenca`, `MSG_POUCOS_DADOS` e os tipos; `pacientes/evolucao.ts` reexporta e fica só com `evolucaoDoPaciente`; o portal importa só de `evolucao-regras.ts`, com a guarda de grafo (o portal não alcança `antropometria.ts`) já na T1b | Hoje o portal alcança `antropometria.ts` por `evolucao.ts`; quando a T6 fizesse `antropometria.ts` importar `avaliacao-arquivos.ts`, a guarda RN-351 quebraria, e a saída natural (abrir exceção) tiraria a garantia |
| AF-D77 | **A T1 vira três tarefas no mesmo PR 1** (1a banco, 1b listas fechadas, 1c anonimização), cada uma com revisor e commit; §5 uma vez, no fim da 1c | A T1 juntava schema, cinco gatilhos, função `SECURITY DEFINER`, política, guardas, leitura do portal, IA e LGPD em cerca de 13 testes: um revisor só não cruza o SQL com o isolamento genérico e com o grafo de imports, que é onde os furos da revisão de 17/11 estavam |

### 14.3 Pendências externas ★ (nenhuma trava o PR 1)

| ID | Para quem | Pergunta | Efeito se a resposta for outra |
|---|---|---|---|
| AF-P1 ★ | Debby (P-08) | Apêndice com fonte e caso de teste, item a item: **composição** (Guedes, Durnin & Womersley, Faulkner, Petroski, Weltman e o sítio dos dois abdomes, Von Döbeln/Rocha, Würch); **ferramentas e gestação** (cortes da OMS e de Lipschitz, RCQ, Mosteller, Chumlea com o lado, faixa de ganho por IMC pré de Surita et al. 2023 / MS 2022 (ferramenta `ganho_gestacional`; emenda E-2), acréscimos do trimestre); **gasto** (FAO/OMS/UNU 2001, Schofield com peso e altura, Henry & Rees e a faixa etária, Katch-McArdle, Tinsley, EER 2005 e 2023 com a escolha para IMC ≥ 25 e a gestação do NASEM); **listas** (MET, motivos e faixas de injúria, teto do fator de atividade com atividades, rótulo e faixa da gordura visceral, regra de bolso); **da revisão de normas:** bioimpedância na gestação (validade e contraindicação do fabricante), documento do Ministério da Saúde (2022) com as faixas de ganho de Surita et al. 2023 (título, edição e ano), Tinsley et al. 2019 (on-line em 2018) no rótulo, fonte do teto do fator de atividade com atividades e se a gestante precisa guardar dobras cruas (AF-D47) | Cada item liga quando chega (AF-D34). Sem resposta, a função fica desligada, sem travar o merge |
| AF-P2 ★ | Advogado (E-09) | Itens 2 a 6 da §10 (o item 1 é do 21B) | Termo 1.1 antes das fotos (R-342); fotos saem no bloqueio (mudança pequena em `lgpd.ts` e nos textos); justificativa na exportação |
| AF-P3 ★ | CRN-3 | CRN-P21-1 a CRN-P21-3 da §10; a orquestradora junta tudo no rascunho único da consulta | Fotos fora do prontuário; referência da gestante |
| AF-P4 ★ | Orquestradora | Faixas de numeração (AF-D36); pacote único do termo 1.1 (AF-D20); DPA sem carona (AF-D21); PD-44 no plano 21B da onda 3 (AF-D33); ordem do PR 1 na fila de migrations da onda 2 | Renumeração (só texto) |
| AF-P5 ★ | Dono + Debby | Textos da Central de Ajuda, do manual guiado e da ajuda das fórmulas | Só texto |

---

## 15. Pontos para o plano (PM)

| ID | Ponto |
|---|---|
| PM-AF1 | **T1, fundação (PR 1, mergeado antes):** schema da §9.1–9.3; migration gerada e custom `rls_avaliacao_fisica` (número do `db:generate` sobre a `main`, nada reservado); gatilhos; tipos de arquivo; listas das guardas (§9.8); `ENTIDADE_ROTULO`; **listas fechadas** do portal, da Jornada e do resumo da IA (RN-345, RN-346, sem o `tmb`, que é do PR 3); `avaliacoesParaOPortal` (com `auditRead`); `apagarArquivosDasAvaliacoes`, `arquivosDeAvaliacaoRestantes` e `app_anonimizar_avaliacoes` ligados em `anonimizarVencidos`, e a rede de segurança dos anonimizados (RN-352; no-op até o PR 2); política `paciente_arquivos` recriada (AF-D58); `ULTIMAS` com `'anthropometry'` antes de `'patients'` (exceção ao "só acrescentar", registrada); `avaliacao-colunas-decididas.test.ts`; guarda RN-351; frases do Plano 21 nas regras 2 e 8 do `CLAUDE.md`; testes de banco (CHECKs, `staff_only`, paciente sem acesso, FK `NO ACTION`, cascata das versões, auditoria). Revisor: `revisor-rls` (R-334 já fechado, AF-D55) |
| PM-AF2 | **T2, fórmulas de composição** (puras, TDD): `formulas-composicao.ts`, `PROTOCOLOS` com `validada`, Siri, fracionamento, `mlg()`, avisos de população; `formulas.ts` reexporta; JP 3/7 com o rótulo por sexo; um teste por fórmula com o exemplo do artigo (só as que a P-08 já trouxe); teste "indisponível" para as outras |
| PM-AF3 | **T3, ferramentas e fases** (puras, TDD): `ferramentas-avaliacao.ts` (classificações, RCQ, faixa de peso, Mosteller, Chumlea com o lado, gestação), `metodoDaAvaliacao`/`faseDaAvaliacao` e a guarda da RN-338 |
| PM-AF4 | **T4, serviço da avaliação:** `registrar` e `editar` (com versão, justificativa e concorrência otimista), `excluir` (ainda sem arquivos), `avaliacaoDetalhada`, `versoesDaAvaliacao`; validação de bioimpedância, Weltman, diâmetros, gestação, observação e legado; recusa por fase; descarte dos dados de outro método; testes com o atendimento na forma nova (`{ id, cobranca }`, Plano 20 PR 2). Revisor: `revisor-rls` |
| PM-AF5 | **T5, telas da avaliação:** formulário em seções (fase logo depois de Medidas básicas) com atalhos no conteúdo e `summary` no padrão de `Secao`, detalhe, edição, versões anteriores, prévia igual ao servidor, h2 por subrota (nunca h1), mensagens de sucesso e de erro como na §7; cabeçalho da ficha com "(estimado)" e o método (textos em `MSG_ANTROPO`; pinos de `cabecalho.test.ts` e `impressao.test.ts`); guia `avaliacao-fisica` v1 (AF-D54), com alvos `data-guia` que existam nos TSX, textos de até 300 caracteres e só botões que existam; axe e teclado (CS-330) a 360 e 1280 px; rotas em `e2e/painel-rotas.ts`. Revisor: `revisor-interface` |
| PM-AF6 | **T6, fotos e anexos:** `avaliacao-arquivos.ts` (toda leitura filtrada pelo paciente e pela avaliação da URL, RN-349; `naMesmaTransacao` que retrava paciente e avaliação, RN-350); rota de upload (15 MB, conversão, semáforo de 2); rota do anexo; página de fotos; "Comparar fotos"; exclusão de arquivo e da avaliação pelo `naMesmaTransacao`; testes de teto concorrente, concordância, auditoria e ausência de download. Revisores: `revisor-rls`, `revisor-interface` |
| PM-AF7 | **T7, Evolução 2 e portal:** seletor de séries, %G por método (`perc_gordura` = dobras), fase e diferença na mesma fase (também no portal); `GraficoLinha` com `marca?` por ponto e `Ponto` com o campo opcional (teste: sem `marca`, saída idêntica); testes de chaves do portal, da Jornada e do peso oculto com a avaliação "cheia" (CS-332) |
| PM-AF8 | **T8, LGPD, papel e fechamento do PR 2:** exportação (campos, versões, lista de arquivos, pasta, ordem no teto), `apagarArquivosDasAvaliacoes` e `arquivosDeAvaliacaoRestantes` na anonimização, teste do bloqueio, PDF do prontuário (RN-354); frase da regra 9 no `CLAUDE.md`; E2E (dobras no teclado, bioimpedância com laudo, foto, edição; `pacientes.spec.ts:109`, `e2e/portal.ts` (`avaliar`) e `e2e/ia-nutri.spec.ts` no formulário novo; `avaliacao` em `IdsDoPainel`); manual técnico da avaliação; Central de Ajuda, manual do usuário (Docs) e guia da avaliação física (a parte do PR 2); comentário de `exportacao-job.ts:326`. Rebaseia depois do 18 PR 2 e do 20 PR 2 se eles entrarem antes. Revisores: `normas-cfn-lgpd`, `revisor-rls`, `guardiao-manual` |
| PM-AF9 | **T9, fórmulas de gasto** (puras, TDD): `formulas-gasto.ts` com as 8 novas, `FORMULAS` com metadados e `validada`, `ATIVIDADES`, `FATORES_INJURIA`, `parcelaAtividades`, `energiaParaObjetivo`, `regraDeBolso` (só se a P-08 trouxer a tabela), `motivoNaoSeAplica` |
| PM-AF10 | **T10, migration e serviço do gasto:** migration de `energy_calcs` (§9.4) gerada sobre a `main`; `salvarCalculo` com MLG pelo servidor (RN-359), atividades, injúria, fase, objetivo e marcas de estimado; **os leitores de `tmb` e de `fatorAtividade`** e os mapas de rótulo (DEP-AF4; fonte única `nomeDaFormula`/`rotuloDoProtocolo`) e `tmb_kcal`/`fator_atividade` nulos no resumo da IA; `mlg_anthropometry_id` e `energy_calcs_imutavel`; `meta.ts` (nome com ano, objetivo de 500 a 10.000, `pesoEstimado`); exportação e PDF com os campos novos; teste do editor do Plano 19 (CS-334). Revisor: `revisor-rls` |
| PM-AF11 | **T11, tela do gasto:** filtro Adulto/Atleta em `radiogroup` (AF-D53), peso e altura editáveis com a marca, `origemMlg` sempre visível, estado vazio com "Registrar avaliação", 11 linhas com o motivo, nível do EER, atividades, injúria, objetivo e regra de bolso, "(estimado)"; guia `avaliacao-fisica` estendido ao gasto; axe e teclado. Revisor: `revisor-interface` |
| PM-AF12 | **T12, fechamento do PR 3:** E2E do gasto (EER, Katch-McArdle com MLG, objetivo, "Usar como meta"); manual técnico; Central de Ajuda (o HTML externo) e manual guiado (`ajuda/conteudo.ts`, guia `avaliacao-fisica`, só acrescentar), na parte do gasto; manual do usuário (Docs); linha "Plano 21: guia avaliacao-fisica v1" na §5.8.1 do cap. 05 do manual técnico; backlog (21B, regra de bolso, curva da gestante, equações brasileiras, inativar a avaliação, medidas novas no app) e índice dos planos. Revisor: `guardiao-manual` |
| PM-AF13 | **Global Constraints do plano:** regras 1, 2, 3, 7, 8 e 9 do `CLAUDE.md`; medida, valor e nome nunca em log; fórmulas em arquivos sem import (navegador); arquivos disputados só com acréscimo; textos exatos da §6.2; sem dependência nova; **SBIS:** NGS1.12.01 atendida com o desvio "qualquer nutricionista do consultório corrige"; NGS1.12.03 desvio conhecido (exclusão física); ECF.07.08 parcial (superfície e observação); ECF.17.12 desvio conhecido (domínios no código); **volta atrás:** voltar para antes do PR 1 deixa fotos de titular anonimizado até a rede de segurança rodar (R-346); voltar para antes do PR 3 com cálculos EER gravados mostra TMB 0 nos leitores antigos, por isso o EER só liga (`validada: true`) com o PR 3 estável em produção (R-338) |
| PM-AF14 | **Review Focus:** fórmulas contra a fonte e o portão `validada`; nenhuma chave nova no portal e na IA (inclusive o %G de outro método e os estimados); teto concorrente e `naMesmaTransacao` dos arquivos; anonimização com FK `NO ACTION` por passo próprio; `auditRead` em toda exibição de foto e de versão; versão na mesma transação da edição; migration só *expand*; `tmb` nulo em todos os leitores; MLG só da avaliação do próprio paciente; acessibilidade do formulário grande |
| PM-AF15 | **Coordenação:** PR 1 o mais cedo possível na fila de migrations da onda 2; `resumo-dados.ts` e `antropometria.test.ts` rebaseados depois do 18 PR 2 e do 20 PR 2; mensagem à orquestradora com a numeração, o termo, o DPA e o 21B (AF-P4) |
| PM-AF16 | Agentes nas revisões: `revisor-rls` (T1, T4, T6, T8, T10), `normas-cfn-lgpd` (T8, textos da §6.2 sobre gestação, injúria e objetivo), `revisor-interface` (T5–T7, T11), `guardiao-manual` (T8, T12) |

---

## 16. Referências

- Insumos da onda 2 (17/11/2026): `.sessoes/onda2-briefing.md`; levantamento, normas, proposta 0.1 e crítica de
  completude do Plano 21 (rascunhos da orquestração); respostas à crítica (§17).
- Código (`main` 6c3ee8f): `src/db/schema/pacientes.ts`, `src/db/schema/platform.ts`,
  `src/modules/pacientes/{formulas,antropometria,antropometria-constantes,gasto-energetico,evolucao,prontuario-pdf,exportacao-job,lgpd}.ts(x)`,
  `src/modules/portal/{evolucao,jornada,jornada-regras}.ts`, `src/modules/ia/{resumo-dados,campos-enviados}.ts`,
  `src/modules/plano-alimentar/meta.ts`, `src/modules/ficha/cabecalho.ts`, `src/modules/plataforma/{armazenamento,audit}.ts`,
  `src/lib/{jpeg,file-type}.ts`, `src/db/{rls-guard,audit-guard}.ts`, `test/isolamento.test.ts`,
  `src/app/painel/pacientes/[id]/abas.tsx`, `drizzle/0007`, `0020`, `0022`, `0024`.
- Worktrees da onda 1: `nutridebby-18` (2061d0c), `nutridebby-b` (3fc8b51), `nutridebby-c` (c9ade41).
- LGPD (Lei 13.709/2018), arts. 5º, II; 6º, III; 9º; 11, II, "f"; 14; 16; 18; 19; 20; 37 e 46 (Planalto, conferida
  em 17/11/2026). Lei 8.234/1991, art. 3º, VII e VIII.
- Res. CFN 594/2017 (arts. 1º, 3º, IV e VI, 4º, § 1º, V), 599/2018 (arts. 19, 20, 39, 52, 54, 58), 600/2018 (Anexo II,
  D.1.1 e D.1.2), conferidas no site do CFN em 17/11/2026; Res. CFN 856/2026 (arts. 32 a 38, 53, 69; compilação não
  oficial, a conferir).
- Referências científicas (todas "a conferir no artigo original" na P-08): Jackson & Pollock 1978 (*Br J Nutr*
  40:497–504); Jackson, Pollock & Ward 1980 (*Med Sci Sports Exerc* 12:175–181); Durnin & Womersley 1974 (*Br J Nutr*
  32:77–97); Guedes 1985 (dissertação); Faulkner 1968 (capítulo de livro); Petroski 1995 (tese); Weltman et al. 1987
  (*Hum Biol* 59(3)) e 1988 (*Am J Clin Nutr* 48:1179–1183); Siri 1961; Kyle et al. 2004 (*Clin Nutr* 23); Harris &
  Benedict 1919; Mifflin et al. 1990 (*Am J Clin Nutr* 51:241–247); FAO/WHO/UNU 1985 (TRS 724) e 2004 (FNTRS 1);
  Schofield 1985 (*Hum Nutr Clin Nutr* 39 Suppl 1); Henry & Rees 1991 (*Eur J Clin Nutr* 45:177–185); Tinsley et al.
  2019 (*Appl Physiol Nutr Metab* 44:397–406); IOM 2002/2005 (DRI de energia); NASEM 2023 (DRI de energia); Ainsworth
  et al. 2011 (Compêndio de Atividades Físicas); Long et al. 1979 (*JPEN* 3:452–456); WHO TRS 894 (2000); Lipschitz
  1994 (*Prim Care* 21:55–67); WHO 2008/2011 (cintura e RCQ); Chumlea et al. 1985 (*J Am Geriatr Soc* 33:116–120) e 1988
  (*J Am Diet Assoc* 88:564–568); Mosteller 1987 (*N Engl J Med* 317:1098); Kac et al. 2021 (*Am J Clin Nutr*
  113:1351–1360; só as curvas de ganho, não a faixa recomendada); Surita et al. 2023 (*Rev Bras Ginecol Obstet*
  45:104–108; faixas de ganho por IMC pré-gestacional); Ministério da Saúde 2022 (faixas de ganho na gestação; título e
  edição a conferir na P-08); Wishnofsky 1958 (*Am J Clin Nutr* 6:542–546); Hall 2008 (*Int J Obes* 32:573–576) e 2011 (*Lancet*
  378:826–837).
- SBIS: Manual de Certificação para S-RES, NGS1 (NGS1.07, NGS1.08.09, NGS1.12.01, NGS1.12.03, ECF.07.08, ECF.17.01,
  ECF.17.05, ECF.17.12); análise de lacunas de 06/10/2026.

---

## 17. Registro da revisão (crítica de completude, 17/11/2026)

A crítica foi aplicada quase toda, e cada ajuste está marcado "*Acertada pela crítica*" na §14.1 ou na §14.2.
**Rejeitados ou ajustados** (uma linha cada):

- **Numeração no bloco 370 (crítica §1.1): rejeitada.** A crítica do 22 já o leva para 370 a partir da faixa 330 do 21;
  mudar o 21 para 370 colidiria de novo (AF-D36).
- **Versões saindo na anonimização (crítica §1.2): rejeitada.** A versão é prontuário, como a própria avaliação, que a
  anonimização mantém. Apagá-la quebraria a NGS1.12.01 (AF-D31).
- **Superfície corporal como coluna GENERATED (crítica §1.2): ajustada.** Ela é calculada na leitura, como o RCQ, sem
  reescrever a tabela e sem fixar uma fórmula que ainda passa pela P-08 (AF-D44).
- **Versão própria para a resposta "não sei" do lado (crítica §1.5.3): ajustada.** Escolher o lado só acontece dentro
  de "Editar", então já gera a versão da edição.
- **Entidade de auditoria das versões (crítica §4.6): aceita com nome próprio**, `antropometria_versoes`, separada da
  dos arquivos.
- **Teto do fator de atividade com atividades e do fator de injúria (crítica §2.11 e §2.12): aceitos com ajuste.** O
  1,40 valia até a P-08 confirmar (confirmado em 13/12/2026 como decisão clínica, sem referência publicada), e o CHECK do banco da injúria é largo (o teto vem da lista validada).
- **"Anexar laudo do equipamento" (crítica §6.1): aceito como tipo da linha** (`laudo_equipamento`, no máximo 1, conta
  nos 5 anexos); o tipo de `stored_files` continua `avaliacao_anexo`.

---

## 18. Revisão da spec (17/11/2026)

Painel de quatro lentes (rls, normas, interface, completude), conferido no código da `main` 6c3ee8f e nos worktrees da
onda 1. Nenhum achado foi rejeitado; cinco procederam em parte (P21-RLS-03, P21-RLS-09, UI-07, UI-11, UI-21), e o que sobrou deles
está na §19. Uma linha por mudança relevante:

- **Isolamento (P21-RLS-01, P21-RLS-05):** `anthropometry_files` sem UPDATE por gatilho, em `IMUTAVEIS`; versões em
  `SO_INSERE`, fora de `IMUTAVEIS`/`SEM_DELETE`/`DELETE_REVOGADO`; `anthropometry` em `ULTIMAS` antes de `patients`;
  R-334 fechado (AF-D55, §9.2, §9.3, §9.8).
- **`stored_files` (P21-RLS-02):** a política `paciente_arquivos` passa a esconder `avaliacao_foto`/`avaliacao_anexo` da
  sessão de paciente; guarda de texto também em `src/app/p/**` (AF-D58, §9.5, RN-351).
- **Auditoria do portal (P21-RLS-03, AF-R2):** `avaliacoesParaOPortal` chama `auditRead` (RN-345, RN-367, §4.2, US-341).
- **Anonimização em expand/contract (P21-RLS-04):** passos e conferência no PR 1; rede de segurança diária; R-346 e
  Global Constraints (RN-352, PM-AF1, PM-AF13).
- **Integridade no banco (P21-RLS-06 a 08, P21-RLS-12):** conferência do arquivo apontado; CHECK de fase e método juntos
  e CHECK da gestante sem NULL no OR; versão exigida pelo gatilho e `updated_at` pelo banco; `energy_calcs_imutavel`
  (AF-D56, AF-D57, §9.1, §9.2, §9.4).
- **Exclusão e leitura por paciente (P21-RLS-09, P21-RLS-10, P21-RLS-11):** `naMesmaTransacao` que retrava e devolve
  `false`; filtro pelo paciente e pela avaliação da URL com 404 sem `auditRead`; prova própria da política das tabelas
  novas fora de `COM_MAE` (RN-349, RN-350, RNF-333).
- **Volta atrás do PR 3 (P21-RLS-13):** TMB 0 nos leitores antigos registrado; EER só liga com o PR 3 estável (R-338,
  PM-AF13).
- **Gestante (N21-01):** textos factuais sem imperativo; aviso do manual do equipamento na bioimpedância; P-08 ganha a
  bioimpedância na gestação; CHECK mantido com o porquê (AF-D47).
- **Textos livres na anonimização (N21-02):** justificativa vira marcador e observação é anulada por
  `app_anonimizar_avaliacoes`; E-09, item 6 (AF-D48).
- **Citações e classes (N21-03 a N21-06, N21-08, N21-15):** LGPD art. 20 como direito de revisão (b); art. 38 da 856
  trocado por RN-109 e dado sensível; AF-D17 como decisão do dono (c); precedentes certos da justificativa fora da cópia
  do titular; 599 art. 19 e 856 art. 22; 594 art. 4º sem "IMC pré-gestacional" como exigência.
- **CRN-3 (N21-07):** perguntas renumeradas CRN-P21-1 a 3, sem colidir com os itens 1 a 7 do rascunho.
- **Termo 1.1 (N21-09):** frase proposta diz que o titular recebe as fotos em "Baixar meus dados".
- **Fontes na tela (N21-10, N21-11, N21-12):** Tinsley (2019); "adotada pelo MS" só com o documento validado; teto do
  fator com atividades no mesmo portão `validada` (RN-360, AF-D26).
- **Minimização e IA (N21-13, N21-14):** ajuda "Evite o rosto"; IMC da gestante nulo no resumo da IA (RN-346).
- **Títulos e foco (UI-01):** h2 por subrota, foco pós-salvar no h2; o único h1 é o nome do paciente (§4.1, §7, RNF-332).
- **Manual guiado (UI-02, AF-R16):** guia `avaliacao-fisica` v1 no PR 2, estendido no PR 3; `prontuario` intacto
  (AF-D54, PM-AF5, PM-AF8, PM-AF12).
- **Formulário (UI-03, UI-04, UI-05, UI-17, UI-20):** fase logo depois das medidas básicas; atalhos fora do `summary`,
  no padrão de `Secao`; estimativa com foco, marca e campos próprios; prévia em regiões pequenas; texto para cadastro
  sem sexo ou nascimento (§6.2, §7, US-330, US-335, US-336).
- **Rótulos por id (UI-06, AF-R8):** fonte única de nomes de fórmula e protocolo, teste que percorre os ids, leitores de
  `fatorAtividade` (DEP-AF4, RNF-333, R-338, PM-AF10).
- **Gasto (UI-07, AF-R4, UI-08, AF-R9):** peso e altura editáveis, MLG da mais recente com %G, `mlg_anthropometry_id`;
  filtro Adulto/Atleta em `radiogroup`; `pesoEstimado` no editor do plano (AF-D49, AF-D52, AF-D53, §9.4).
- **Fotos na tela (UI-09, UI-19, UI-22):** `print:hidden`, texto honesto sobre download, aviso de expiração; concordância
  sempre desmarcada; selects com fase e método e erro de avaliação repetida (US-338, US-339, RN-348).
- **Mensagens (UI-10, UI-16, UI-18):** `?ok=` com `role="status"` sempre montado, exclusão de arquivo com
  `useActionState`, erro de bloqueio em `role="alert"`; nomes acessíveis com a data; texto livre com quebra de linha (§7).
- **Legado (UI-11, AF-R14):** legend avisa "Ela passa a Braço relaxado"; `SUCESSORA_DA_LEGADA` é prefixo; série legada
  e sucessora não se juntam no app (AF-D51, RN-331, RN-345).
- **Evolução (UI-12, UI-13, AF-R1):** `perc_gordura` continua sendo a série de dobras (o app não perde o %G);
  `GraficoLinha` com `marca?`; uma caixa por série e padrão enxuto; vazios (RN-355, US-340).
- **Ficha (UI-14, UI-21, AF-R5):** textos do cabeçalho em `MSG_ANTROPO`; cartão "No app" com ressalvas acrescentadas
  depois do merge do 18 PR 2 (AF-D35, §4.1, §13).
- **E2E (UI-15, AF-R10):** `e2e/portal.ts` e `e2e/ia-nutri.spec.ts`, `avaliacao` em `IdsDoPainel`, "Avaliação salva."
  mantido (US-332, RNF-333, PM-AF8).
- **Completude (AF-R3, AF-R6, AF-R7, AF-R11 a AF-R15, AF-R17):** guarda dos helpers sobre a comparação do valor cru;
  13 medidas e 20 ids; gordura visceral como nível (AF-D50); mapa de conflitos e hashes; justificativa por escopo na
  exportação e comentário de `:326`; PDF agrupado por fase; `versao_formulas` = versão do protocolo; cenários da
  observação.

### 18.1 Mudanças vindas da revisão do plano (17/11/2026)

A revisão do plano (achados P21-PLANO-RLS-01 a 13 e R01 a R27, conferidos no código) mudou a spec só nestes pontos; o
resto ficou no plano (seção "Revisão do plano (17/11/2026)"), e as decisões AF-D72 a AF-D77 entram na §14 na T12:

- **§9.1, gatilho `anthropometry_colunas_fixas`:** mudança detectada por diferença (não pela lista fixa) e a exceção da
  anonimização só no contexto `worker`, com o titular bloqueado e vencido e só `observacao` indo a nula (P21-PLANO-RLS-01,
  P21-PLANO-RLS-10, R02).
- **§9.2, `anthropometry_files`:** CHECK da concordância em dois (`concordancia_so_foto`, `concordancia_par`); o gatilho
  `anthropometry_files_regras` na ordem da 0123 (outros papéis e outro tenant ficam para a RLS) e conferindo o titular
  (P21-PLANO-RLS-02, P21-PLANO-RLS-06, P21-PLANO-RLS-11, R01).
- **§5 (US do gasto), exemplos de kcal** sem separador de milhar ("1787 kcal", "1650 kcal"), como o "2008 kcal" de hoje
  (AF-D72, R22).

## 19. Pendências menores (backlog)

- **Gatilho `anthropometry_files_sem_apagar`** (P21-RLS-09): só o `worker` com o titular bloqueado e `anonimizar_apos`
  vencido, e a sessão `nutri` com o paciente ativo (molde da 0102). O plano decide na T6; a RN-350 já protege pelo
  serviço.
- **Seletor da avaliação da MLG** no gasto (UI-07, item 3): fora deste plano; a AF-D49 usa a mais recente com %G.
- **`noApp` contando só avaliações com ponto visível** (UI-21, alternativa): fica a ressalva no cartão; mudar a contagem
  só se o dono pedir.
- **Dobras cruas da gestante** (N21-01, caminho alternativo): soltar o CHECK por *expand* se a Debby pedir na P-08
  (AF-D47).
- **Conferir no rascunho do Gmail** a numeração dos itens 1 a 7 da consulta ao CRN-3 (N21-07), quando a orquestradora
  juntar o rascunho único.

## 20. Emendas pós-revisão (17/11/2026)

As revisões das tarefas mudaram o código em pontos que a spec dizia de outro jeito. Vale o código; o corpo da spec foi
ajustado nos pontos marcados "emenda E-n". Uma linha por emenda: decisão, porquê.

- **E-1, aviso de Chumlea (§6.2, US-335):** "Estimativa de Chumlea ({ano}), criada com {população}, para quando não for
  possível medir.", com a população por estimativa (`POPULACAO_CHUMLEA`: altura 1985, pessoas de 60 a 90 anos; peso
  1988, pessoas de 65 a 104 anos). Porquê: texto do sistema não dá instrução de conduta (RN-339, AF-D47; o "Use só…"
  saiu) e as duas estimativas foram criadas com amostras diferentes (revisão de normas, N-02).
- **E-2, faixa de ganho na gestação (AF-06, AF-D13, US-336, §6.2, AF-P1, §16):** a faixa é de Surita et al. (2023) /
  Ministério da Saúde (2022); Kac et al. (2021) são só as curvas; o id da ferramenta é `ganho_gestacional` (no lugar de
  `kac_ganho`, também no plano). Porquê: Kac 2021 traz curvas, não recomendação de ganho (revisão de normas, N-01).
- **E-3, exemplo da US-336:** IMC antes da gestação 24,0 (60 kg e 1,58 m: 60/1,58² = 24,03), não 24,1. Porquê: conta
  errada no exemplo (N-05).
- **E-4, textos do gasto (§6.2, RN-357, US do gasto e US-344):** `gestacaoNaoCalcula` "Na gestação, o sistema não calcula
  esta fórmula." no lugar de "Na gestação, use o EER/IOM (2005)."; `semExercicioNoFator` "Ao somar atividades, o fator
  de atividade vai até {teto} e não inclui o exercício." no lugar do imperativo. Porquê: o sistema diz o que calcula e
  não manda a nutricionista usar um método (AF-D47; Lei 8.234, art. 3º, VIII); a guarda de texto recusa `\buse\b`.
- **E-5, exportação (RN-353, cenário da exportação):** as versões e os arquivos vão aninhados em cada avaliação
  (`antropometria[i].versoes` e `antropometria[i].arquivos`), não em `versoesDaAvaliacao`/`arquivosDaAvaliacao`; o
  `protocolo` vai com o id e `protocoloRotulo` com o rótulo; nos `jsonb` de circunferências, dobras e bioimpedância, os
  ids gravados são a chave, sem tradução. Porquê: o plano (RLS-07) e o código já usam assim; os ids são estáveis e os
  rótulos ficam nas listas de constantes.
- **E-6, IA e portal com estimativa (RN-346, cenário "Estimados fora"):** com peso **ou** altura estimados, peso, altura e
  IMC daquela avaliação vão nulos à IA (como no portal); o IMC da gestante vai nulo. Porquê: minimização — a RN-340
  ("o app e a IA não recebem o peso, a altura nem o IMC dessa avaliação") prevalece sobre a redação campo a campo da
  RN-346 (NORMAS-T1b-01).
- **E-7, portal e Jornada (RN-345, cenário "Gestante" do app):** diferenças só dentro da mesma fase; a linha sem
  diferença mostra "—" (o "Fases diferentes" do painel não vai ao app, que não revela a fase); o estado vazio só quando
  nenhuma série tem 2 pontos; a variação de peso da mini-jornada do Hoje não compara pesos de fases diferentes (cai no
  texto das consultas). Porquê: adulto × gestante não se compara, e a resposta do portal não pode revelar a fase
  (revisão da T7, achados A e B).
- **E-8, portão por fórmula (CS-331, RN-356):** um exemplo publicado por equação — sexo × faixa etária
  (`FAIXAS_DA_FORMULA`) × nível de atividade (`NIVEIS_ATIVIDADE`), mais o acréscimo da gestação do EER/IOM (2005) —,
  não um por sexo. Porquê: os coeficientes mudam por faixa (FAO/OMS/UNU 2001, Schofield, Henry & Rees, FAO/OMS 1985) e
  por nível (EER); um exemplo por sexo deixaria equações ligadas sem prova (revisão da T9, T9-1).
- **E-9, motivo de injúria indisponível (§6.2, RN-356):** o servidor recusa o motivo de injúria fora da lista validada
  com "Motivo indisponível." no campo `injuria`, e não com "Fórmula indisponível.". Porquê: o que está indisponível é o
  motivo, não a fórmula (revisão da T10, T10-M2/N3).
- **E-10, gasto no resumo da IA (RN-346, RN-340):** as 6 chaves do bloco `gasto` não mudam; nas fórmulas que usam a
  entrada `mlg` (Katch-McArdle, Tinsley MLG), `tmb_kcal` e `get_kcal` vão nulos; com injúria ou atividades, `tmb_kcal` e
  `fator_atividade` vão nulos e o `get_kcal` vai; a MLG tirada de avaliação com peso estimado grava `peso_estimado` no
  cálculo (e a tela mostra "(estimado)"). Porquê: a TMB dessas fórmulas é função só da MLG, que com o peso de `medidas`
  daria o %G de bioimpedância ou Weltman; e GET = TMB × fator × injúria + atividades deixaria recuperar a injúria ou as
  atividades, que nunca vão (revisão da T10, T10-N1 e M2).

## 21. Fechamento (T12, 08/12/2026)

Registro do que a execução entregou, do que ficou dormente de propósito e do que ainda depende de gente. Os PRs entraram
na `main` e estão em produção; o código vale sobre este texto quando os dois divergem (como nas emendas da §20).

### 21.1 Entregue em produção

| PR | O que entrou | Migration |
|---|---|---|
| PR 1 (#101), fundação | Colunas novas de `anthropometry` (método, fase, gestação, diâmetros, bioimpedância, Weltman, altura do joelho, marcas de estimado, observação, versão das fórmulas), `anthropometry_files` e `anthropometry_versoes`, gatilhos, RLS, listas fechadas do app e da IA, anonimização das fotos | `0145` (gerada) e `0146` (custom `rls_avaliacao_fisica`) |
| PR 2 (#102), avaliação física | Formulário em seções, 13 circunferências com lado, diâmetros, composição por um método (dobras, bioimpedância digitada, Weltman), ferramentas (classificação do IMC, RCQ, faixa de peso, Mosteller, Chumlea, gestação), edição com versão e justificativa, fotos e anexos com concordância, "Comparar fotos", Evolução 2, exportação e PDF do prontuário, guia `avaliacao-fisica` | nenhuma |
| PR 3 (#107), gasto energético 2 | `energy_calcs` ampliada e imutável, 11 fórmulas lado a lado, filtro Adulto/Atleta, MLG pelo servidor, atividades, fator de injúria, energia para o objetivo, regra de bolso, "Usar como meta" e a marca "(estimado)" no editor do plano | `0157` (gerada, com o gatilho `energy_calcs_imutavel`) |

Decisões AF-D59 a AF-D77: §14.2.2. O laudo da balança lido pela IA (PD-44) saiu para o plano 21B (AF-D33) e tem spec e
plano próprios (`2026-11-24-nutridebby-21b-laudo-balanca`); entrou na `main` dormente (#109, #111).

### 21.2 Dormente por desenho (portão por fórmula, AF-D34)

Cada item abaixo tem `validada: false` no código: não aparece na tela, o servidor o recusa e ligar é um PR de uma linha
com o exemplo do artigo em `formulas-portao.test.ts`. O que liga depende da P-08 (a Debby confere a fonte item a item). A
tabela abaixo foi atualizada em 13/12/2026, depois que a clínica da Debby deu a conferência clínica (AF-P1) e cada
coeficiente, MET e acréscimo foi conferido contra a referência; o que a conferência não sustentou ficou desligado.

| Grupo | Validado e ligado | Dormente |
|---|---|---|
| Fórmulas de gasto | Harris e Benedict (1919), Mifflin-St Jeor (1990), FAO/OMS (1985); **ligadas em 13/12/2026 (P-08, ligação de gasto):** FAO/OMS/UNU (2001), Katch-McArdle (1996), Tinsley (MLG e peso, 2019) | Schofield com peso e altura (só 2 dos 6 conjuntos de coeficientes foram confirmados em fonte); Henry e Rees (1991): aguarda conferência da fonte (coeficientes F 30-59 e faixas etárias não confirmados) |
| EER/IOM (2005) e EER/NASEM (2023) | **Ligados em 13/12/2026** (PR 3 em produção desde 06/12/2026 sem incidente; coeficientes conferidos); na gestação, só o EER/IOM (2005) (RN-362) | EER/NASEM (2023) na gestação e as equações próprias do IMC de 25 ou mais (§21.3) |
| Composição | JP 3 e JP 7 (com Siri) | Guedes, Durnin e Womersley, Faulkner, Petroski, Weltman e o fracionamento em quatro massas |
| Modo Atleta | O filtro Adulto/Atleta; Katch-McArdle e as duas de Tinsley ligados em 13/12/2026 | Nada |
| Atividades com MET, teto do fator, regra de bolso, fator de injúria | **Ligados em 13/12/2026:** as 13 atividades (MET e código conferidos na tabela do Compêndio de 2011) e o teto 1,40 (decisão clínica do plano, sem referência publicada, aceita pela clínica) | Os 4 motivos de injúria (as faixas de Long et al., 1979 divergem entre as reproduções; o resumo do artigo não traz números) e a regra de bolso (sem referência verificável, AF-D30) |

Divergência a confirmar com o dono: o pedido de fechamento tratava "VENTA" (energia para o objetivo, AF-D28) como
dormente. No código, só as atividades, o fator de injúria e a regra de bolso dependem de lista validada; a energia para o
objetivo aparece (menos no EER) e a guia `avaliacao-fisica` v3 a descreve como estimativa.

### 21.3 Fora do plano (backlog)

PD-44 (21B, dormente); seletor da avaliação da MLG no gasto (§19); EER/NASEM 2023 na gestação (espera a P-08, RN-362);
equações próprias para IMC de 25 ou mais (AF-D23); dobras cruas da gestante (AF-D47); p95 de 800 ms na pilha de carga
(AF-D75). Itens no backlog dos planos, seção "Plano 21".

### 21.4 Pendências com gente (nenhuma trava o que está no ar)

| ID | Com quem | O quê | Enquanto isso |
|---|---|---|---|
| AF-P1 | Debby (P-08) | Apêndice com fonte e exemplo, item a item (as listas da §21.2): é o portão AF-D34 de cada fórmula | Gasto ligado em 13/12/2026, salvo Schofield com peso e altura, injúria e regra de bolso; composição e ferramentas seguem dormentes; ligar = PR de uma linha |
| AF-P2 | Advogado (E-09, itens 2 a 6 da §10) | Termo do paciente e fotos, direito de imagem, bloqueio das fotos, justificativa fora da cópia do titular, texto livre desidentificado | Termo 1.0 sem mudança; R-342 se a resposta pedir o termo 1.1 antes das fotos |
| AF-P3 | CRN-3 (CRN-P21-1 a 3) | Foto do corpo como prontuário; relatório com valores lidos pela IA; referência da gestante | A faixa de ganho é a de Surita et al. (2023) |
| AF-P5 | Dono e Debby | Textos da Central de Ajuda e do manual guiado: rascunhos (`MSG_GASTO_TELA`, guia `avaliacao-fisica`) | Guia v3 publicado como rascunho |

### 21.5 Riscos que seguem abertos

R-330 (coeficiente errado): fechado enquanto o portão valer; reabre a cada fórmula ligada. R-338: o EER só ligava com o PR 3
estável; ligou em 13/12/2026, com o PR 3 em produção desde 06/12/2026. R-346: a volta atrás para antes do PR 1 deixa fotos de titular anonimizado no disco até a imagem nova voltar (a
varredura diária limpa). Runbook: `docs/operacao/avaliacao-fisica.md`.
