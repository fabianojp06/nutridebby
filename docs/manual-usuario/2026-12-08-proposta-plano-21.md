# Manual do usuário e Central de Ajuda — Plano 21 (avaliação física e gasto energético)

Texto pronto para quem orquestra aplicar no documento "NutriDebby — Manual do sistema" (Claude Docs, aba da nutricionista,
capítulo do prontuário) e na Central de Ajuda (artefato HTML). O guardião não edita o documento nem publica a Central; **nada
foi publicado**. Conferido contra a `main` `4b9aa0f5` (PRs #101, #102 e #107), em 08/12/2026. Os textos entre aspas são os da
tela. A linha "Fonte" de cada bloco serve para conferir e **não vai para o manual**.

**Antes de publicar:**

- O guia da tela `avaliacao-fisica` está na versão 3 (era 2): quem já viu o tour vê de novo o aviso "Primeira vez aqui?" nas
  telas de Antropometria, Gasto energético e Evolução. Os textos são **rascunho** para a Debby (AF-P5).
- **O manual só descreve o que aparece na tela.** Fórmulas, protocolos, atividades e fatores ainda não conferidos pela Debby
  (P-08) ficam escondidos e o servidor os recusa; não os cite nem mostre captura deles. A lista do que está dormente está em
  `docs/operacao/avaliacao-fisica.md`. Quando um item for ligado, o manual ganha uma linha.
- Capturas: paciente de teste no banco de dev, nunca produção; foto de teste sem pessoa real.
- Os textos de fotos e de gestação dependem do advogado (E-09, itens 2 a 6) e do CRN-3 (CRN-P21-1 a 3).
- O manual não promete diagnóstico: o sistema calcula e classifica com a fonte; avaliar, decidir a meta e escolher a fórmula
  são atos da nutricionista.

---

## Parte 1 — Avaliação física (aba Antropometria)

> Fonte: `src/modules/pacientes/antropometria-constantes.ts`, guia `avaliacao-fisica` em `src/modules/ajuda/conteudo.ts`.

Na aba **Antropometria** ficam as avaliações do paciente: as medidas, a fase da vida, as circunferências, os diâmetros e a
composição corporal, com **um método por avaliação** (resultados de métodos diferentes não se comparam).

### 1.1 Registrar

1. Clique em "Nova avaliação". Preencha "Medidas básicas" (peso, altura, data) e abra só as seções que for usar; a fase da vida
   (adulto, idoso ou gestante) vem logo depois, porque decide o que a composição corporal aceita.
2. Circunferências (13 medidas, com lado direito e esquerdo onde couber), diâmetros e altura do joelho têm seção própria.
3. Em "Composição corporal", escolha um método: "Nenhum", dobras (protocolos liberados), bioimpedância (valores do equipamento,
   digitados) ou o protocolo liberado de Weltman. O % de gordura aparece enquanto você digita, calculado do mesmo jeito que ao
   salvar. Na bioimpedância, "Anexar laudo do equipamento" aceita PDF, JPEG ou PNG: envie só o relatório, sem foto do paciente.
4. Na **gestação**, informe a idade gestacional e o peso antes da gestação; o sistema mostra o IMC antes da gestação e a faixa de
   ganho total segundo Surita et al. (2023), e **não** classifica o IMC atual nem calcula o % de gordura por dobras.
5. Clique em "Salvar avaliação". Sem o sexo ou a data de nascimento no cadastro, o % de gordura não é calculado: complete o
   Perfil do paciente.

### 1.2 Ferramentas

Classificação do IMC por fase (adulto pela OMS, idoso por Lipschitz), relação cintura/quadril com o ponto de corte da OMS, faixa de
peso pelo IMC, superfície corporal (Mosteller) e estimativas de peso e altura (Chumlea) quando não dá para medir. Toda estimativa
é marcada "(estimado)" e é uma ajuda de cálculo, não um resultado de avaliação.

### 1.3 Editar e versões

Para corrigir, abra a avaliação e use "Editar". O sistema pede a **justificativa** e guarda a versão anterior em "Versões
anteriores" (quem alterou, quando, a justificativa e o que mudou), que só a equipe vê. A justificativa não vai na cópia que o
paciente baixa.

### 1.4 Fotos e anexos

Em "Fotos e anexos", até **5 fotos** (frente, direita, esquerda, costas e uma livre; uma por posição) e até **5 anexos** (PDF,
JPEG ou PNG) por avaliação. Antes de incluir foto, marque que o paciente concordou ("O paciente concordou com as fotos desta
avaliação."). As fotos ficam só no painel: nem o app do paciente nem a IA as recebem, e o sistema as guarda sem os dados do
aparelho e do lugar. "Comparar fotos" mostra duas avaliações lado a lado, **só na tela**, sem baixar, imprimir nem compartilhar.
Excluir uma foto não tem volta.

### 1.5 Evolução

A aba Evolução ganhou um seletor de séries (peso, medidas, circunferências, % de gordura) com uma série de % de gordura **por
método**. A diferença entre duas avaliações só aparece quando as duas são da mesma fase; adulto e gestante não se comparam. O app
do paciente mostra só o que a lista fechada permite (peso, IMC fora da gestação e o % de gordura de dobras), e nunca as estimativas.

### 1.6 Dúvidas comuns

- "Por que não vejo outra fórmula ou protocolo?" Só aparecem os que a nutricionista responsável conferiu. Os outros serão ligados
  um a um.
- "Posso mandar as fotos para o paciente?" Não pelo sistema: elas ficam no prontuário; o paciente as recebe na cópia de
  "Baixar meus dados".
- "A avaliação do paciente que pediu exclusão?" Segue a regra do prontuário: fica bloqueada pelo prazo de guarda e depois é
  anonimizada.

## Parte 2 — Gasto energético

> Fonte: `src/modules/pacientes/gasto-constantes.ts`, `formulas-gasto.ts`, guia `avaliacao-fisica` (passos `filtro-gasto` e
> `comparacao-formulas`).

1. Em Gasto energético, o peso e a altura vêm da avaliação mais recente e podem ser editados; "(estimado)" some quando o valor
   muda. A massa livre de gordura (MLG) vem sempre de uma avaliação do próprio paciente com composição corporal.
2. Em "Mostrar fórmulas para", escolha Adulto ou Atleta. A tabela "Comparação das fórmulas" muda na hora, sem perder o que você
   digitou; a fórmula marcada que sair da lista é desmarcada e isso é avisado na tela.
3. A tabela mostra as fórmulas liberadas lado a lado, com a TMB, o GET e a referência de cada uma (hoje: Harris e Benedict (1919),
   Mifflin-St Jeor (1990) e FAO/OMS (1985)). A fórmula que não se aplica ao paciente mostra o motivo no lugar dos números.
4. Marque "Usar" na fórmula que quer guardar e toque em "Salvar cálculo". O que você digita só vale depois de salvar: o servidor
   refaz a conta. O cálculo salvo é um retrato (não se edita) e aparece em "Cálculos salvos" com o nome e o ano da fórmula.
5. **Energia para o objetivo:** informe o "Peso desejado (kg)" (30 a 300) e o "Prazo (dias)" (7 a 730), sempre os dois. O sistema
   mostra "Energia para chegar a X kg em N dias: K kcal/dia (estimativa)", com a premissa de 7.700 kcal por kg e o aviso quando o
   valor fica abaixo da TMB estimada. É uma estimativa: a meta é decisão sua.
6. No editor do plano alimentar, a opção "Usar como meta" oferece o GET salvo e a "Energia para o objetivo (estimativa)"; quem
   escolhe é a nutricionista.
7. O que ainda não aparece (liberado só depois da conferência): as fórmulas além das três acima, o EER, as atividades físicas com
   MET, o fator de injúria e a regra de bolso. As seções "Atividades físicas" e "Fator de injúria" só surgem quando houver item
   liberado.
8. A IA nunca recebe MLG, injúria, atividades, nível nem objetivo, e o PDF do prontuário não os imprime.

## Parte 3 — Central de Ajuda: o que muda

| Artigo | Guia no código | Versão | Observação |
|---|---|---|---|
| Avaliação física (Antropometria, Gasto energético e Evolução) | `avaliacao-fisica` | 3 (era 2) | três itens novos em "Perguntas comuns": fotos e anexos, energia para o objetivo, o que ainda não foi liberado; sem passo novo |
| Prontuário | `prontuario` | 5 | não muda |

Republicar a Central no mesmo `url` (`VCtjNoh3xPxTBsE9Y16Ld6`) depois de `Artifact read`, e o manual do usuário no Docs
`XgD7ujxhUajihUXa4Qf7yc`. Pacotes que dependem de terceiros: advogado (E-09, itens 2 a 6) e CRN-3 (CRN-P21-1 a 3), com a orquestradora.
