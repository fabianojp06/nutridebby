# Avaliação física e gasto energético (Plano 21) — operação

Runbook do que os PRs 1, 2 e 3 do Plano 21 deixaram em produção e do que fica dormente de propósito. Spec:
`docs/superpowers/specs/2026-11-17-nutridebby-21-avaliacao-fisica-design.md` (§21 é o fechamento); plano:
`docs/superpowers/plans/2026-11-17-nutridebby-21-avaliacao-fisica.md`; código e testes: manual técnico, cap. 4,
§4.7 (avaliação) e §4.7.10 (gasto); banco: cap. 2, §2.5.15.

## O que está no ar

| PR | Migration | Volta atrás |
|---|---|---|
| PR 1 (#101): banco, listas fechadas do app e da IA, anonimização das fotos | `0145` (gerada) e `0146` (custom, RLS) | Aditiva (só *expand*): a imagem anterior roda sobre o banco novo. Fotos de titular anonimizado enquanto a imagem antiga estiver no ar ficam no disco até a imagem nova voltar: a varredura diária apaga o resíduo (R-346) |
| PR 2 (#102): telas da avaliação, fotos e anexos, Evolução 2, exportação, PDF | nenhuma | Imagem anterior |
| PR 3 (#107): gasto energético 2 | `0157` (gerada, com o gatilho `energy_calcs_imutavel`) | Aditiva: `tmb` e `fator_atividade` passam a aceitar nulo; uma imagem anterior ao PR 3 só quebra se existir cálculo EER salvo, e o EER está dormente (abaixo). Não desfazer a migration |

Merge = deploy, só com o OK do dono, fora das 03h às 07h30 BRT e **sem snapshot da Hostinger** (congela a VPS, regra 5 do
`CLAUDE.md` do servidor): as três migrations são aditivas e o backup diário cobre a volta.

## O que está dormente (portão por fórmula, AF-D34)

Cada item com `validada: false` não aparece na tela e o servidor o recusa. Quem confere é a Debby, na P-08, com a fonte e o
exemplo do artigo.

| Grupo | Ligado hoje | Dormente |
|---|---|---|
| Fórmulas de gasto (`formulas-gasto.ts`) | Harris e Benedict (1919), Mifflin-St Jeor (1990), FAO/OMS (1985); desde 13/12/2026: FAO/OMS/UNU (2001), Katch-McArdle (1996), Tinsley (MLG e peso) | Schofield com peso e altura (só 2 dos 6 conjuntos de coeficientes confirmados em fonte); Henry e Rees (1991), que aguarda conferência da fonte |
| EER | EER/IOM (2005) e EER/NASEM (2023), desde 13/12/2026 (PR 3 em produção desde 06/12/2026). Na gestação, só o EER/IOM (2005) | EER/NASEM (2023) na gestação e equações próprias do IMC de 25 ou mais (backlog) |
| Composição (`formulas-composicao.ts`) | JP 3, JP 7 (com Siri) | Guedes, Durnin e Womersley, Faulkner, Petroski, Weltman, fracionamento em quatro massas |
| Atividades com MET, teto do fator | 13 atividades (MET conferidos no Compêndio de 2011) e o teto 1,40 (decisão clínica), desde 13/12/2026: a seção "Atividades físicas" aparece | Regra de bolso (sem referência verificável) |
| Fator de injúria | nenhum | 4 motivos (Long et al., 1979): faixas não confirmadas no artigo; a seção só aparece com motivo validado |
| Modo Atleta | filtro Adulto/Atleta; Katch-McArdle e Tinsley desde 13/12/2026 | Nada |

"Energia para o objetivo" não depende dessas listas: aparece nas fórmulas que a aceitam (não no EER). O pedido de
fechamento a tratava como dormente; ver spec §21.2, divergência a confirmar.

## Ligar um item (PR de uma linha, depois da P-08)

1. A Debby entrega o apêndice do item: fonte, população e um exemplo numérico do artigo.
2. O PR muda `validada: false` para `true` na lista, **no mesmo PR** acrescenta o exemplo em
   `src/modules/pacientes/formulas-portao.test.ts` (a guarda falha sem ele) e roda `normas-cfn-lgpd` no diff.
3. EER: só com o PR 3 estável. Acrescentar o caso ao E2E no mesmo PR (AF-D67).
4. Depois do deploy, abrir o Gasto energético de um paciente de teste e conferir que a fórmula aparece em "Comparação das
   fórmulas" com a referência e que o valor bate com o exemplo.

## Conferência depois de qualquer deploy deste plano (pela tela, sem consultar o banco de produção)

1. Abrir uma avaliação de teste: "Salvar avaliação" grava; "Editar" pede a justificativa e "Versões anteriores" mostra a
   anterior.
2. Em "Fotos e anexos" de um paciente de teste, a foto só entra com a concordância marcada, e "Comparar fotos" não oferece
   baixar nem imprimir.
3. Gasto energético: a tabela mostra só as três fórmulas ligadas; "Salvar cálculo" grava e "Cálculos salvos" mostra o nome
   com o ano.
4. No editor do plano alimentar do mesmo paciente, "Usar como meta" oferece o valor salvo.

## Pendências com gente (nenhuma trava o que está no ar)

- **Debby (P-08, AF-P1):** conferir as fórmulas, atividades, fatores e ferramentas dormentes (portão AF-D34).
- **Advogado (E-09, itens 2 a 6 da spec §10):** termo do paciente e fotos do corpo, direito de imagem, bloqueio das fotos
  no pedido de exclusão, justificativa da edição fora da cópia do titular, texto livre desidentificado. Pacote entregue à
  orquestradora; a resposta pode pedir o termo 1.1 antes de "Incluir foto" (R-342, meia tarefa).
- **CRN-3 (CRN-P21-1 a 3):** foto do corpo como prontuário; relatório com valores lidos pela IA (21B); referência de ganho
  de peso da gestante.
- **Dono e Debby (AF-P5):** textos da Central de Ajuda e do manual guiado (guia `avaliacao-fisica` v3) e de `MSG_GASTO_TELA`
  são rascunho. Manual do usuário: `docs/manual-usuario/2026-12-08-proposta-plano-21.md`.
- **21B (laudo da balança lido pela IA):** ligado em 10/12/2026 (PR 4, `liberada: true`); a leitura só vale com o aditivo de IA 1.3 aceito pelo consultório e a autorização 1.2 do paciente. Runbook em `docs/operacao/ia.md`. A resposta do E-09, item 1, segue pendente.
