# Biblioteca NutriDeby de planos alimentares — design

Data: 30/12/2026. Dono: Fabiano. Situação: **aprovado pelo dono em 30/12/2026; construção iniciada em 30/12/2026**.
Origem: `docs/ideias/2026-12-30-biblioteca-de-planos-alimentares.md`. Código conferido em `origin/main` `344c783f`.

Marcação: **[dono]** = decidido por Fabiano em 30/12/2026. **[proposta]** = escolha de quem escreveu, sujeita a correção.

## 1. O que é e por quê

Hoje um plano pronto só vem da IA Nutri ou dos modelos que o próprio consultório montou, e todo consultório começa com
zero modelos. A Biblioteca NutriDeby é um catálogo de planos prontos, igual para todos os consultórios, guardado no banco do
sistema. A nutricionista acha um plano, vê a prévia e o usa como rascunho do paciente, sem gastar IA.

O motivo [dono]: ter uma segunda opção além da IA, rápida e sem custo de IA por uso, para o caso comum.

## 2. Objetivos e limites

**Objetivos**
- Achar e usar um plano adequado em poucos passos, a partir da ficha do paciente.
- Todo consultório começa com conteúdo útil, em qualquer plano de assinatura [dono].
- Nenhuma chamada de IA ao navegar, ver a prévia, copiar ou usar um plano.

**Fora da primeira versão [proposta]**
- Ajuste automático das porções à meta de calorias.
- Tela de upload ou de edição da biblioteca no admin.
- Alerta automático de alergia (ver 6.3).
- TBCA nos planos da biblioteca, e USDA fora da exceção do leite (seção 3).
- Gestação, lactação, doença renal, adolescentes e crianças: exigem parâmetros próprios e ficam para um segundo lote.
- Acesso do paciente à biblioteca e uso dela pela IA Nutri.

**O que seria fracasso, mesmo funcionando**
- Plano na biblioteca sem a aprovação da Debby.
- Conteúdo copiado de fonte que não permite uso comercial.
- Plano chegar ao app do paciente sem a nutricionista publicar.
- A tela dar a entender que o sistema conferiu alergias quando não conferiu.

## 3. Restrições

- **Direitos.** O NutriDeby é pago. Site comercial de dieta não é fonte (o Strongr Fastr, conferido em 30/12, proíbe cópia,
  modificação e uso comercial). Material CC "não comercial", como o Manual de Alimentação Cardioprotetora (Ministério da
  Saúde/HCor, 2018), só orienta critérios: nem texto nem cardápio dele são copiados. Os cardápios DASH do NHLBI (EUA) podem ser
  adaptados com citação, sem logotipo nem sugestão de endosso; o site informa domínio público salvo aviso em contrário, e a
  página atual de uso deve ser conferida antes da carga.
- **CFN.** O guia de fiscalização do CFN (2026) critica "dietas de gaveta" sem adaptação ao indivíduo. A biblioteca cria
  sempre rascunho, e a tela diz que ele precisa ser adaptado ao paciente.
- **Alimentos [dono].** A TACO que já está no sistema (597 alimentos). Exceção única: o **leite de vaca líquido** usa os itens da
  USDA que já estão no sistema (integral 171265, desnatado 171269), porque na TACO o integral (458) e o desnatado UHT (457) não têm
  kcal nem macros. A citação da USDA aparece onde ela for usada.
- **Medidas caseiras [dono].** Só 28 dos 597 alimentos têm medida hoje. Completam-se, a partir da tabela do IBGE, os alimentos
  usados nos 20 planos; a medida passa a valer no sistema todo. Alimento sem medida no IBGE fica em gramas.
- **Isolamento.** `meal_plans.tenant_id` é obrigatório; não se cria consultório fictício nem linha com `tenant_id` nulo ali.
- **Regras do repositório.** Valem o `CLAUDE.md` do projeto, `withTenant`, auditoria de leitura de prontuário, testes, manual
  técnico e manuais de uso.

## 4. Caminhos considerados

**Origem do conteúdo**
1. **Planos próprios, montados a partir de fontes abertas, com alimentos da TACO, e aprovados pela Debby. ESCOLHIDO [dono].**
   Dá trabalho de montagem e depende da revisão, mas o conteúdo é nosso e calcula certo.
2. Comprar ou licenciar um pacote. Exige contrato de uso em software, e ainda conversão e revisão.
3. Baixar planos de sites e carregar. Era a ideia inicial; descartada porque os termos conferidos não permitem.

**Onde guardar [proposta]**
1. **Tabelas próprias da plataforma, sem `tenant_id`, só leitura para a aplicação. ESCOLHIDO.** Mesmo princípio dos dados
   públicos da TACO: uma cópia só, corrigida em um lugar.
2. Copiar os modelos para cada consultório. Reaproveita mais código, mas espalha cópias e dificulta corrigir um erro clínico.
3. Só arquivos no código. Mais simples, mas foge do pedido de ter no banco e perde a checagem dos alimentos por chave estrangeira.

**Como carregar [proposta]:** arquivos no repositório, um por plano, que um gerador confere e transforma em migration, como a
TACO e a USDA. A tela de upload fica para quando a Debby for ampliar o catálogo com frequência.

## 5. Conteúdo

### 5.1 Primeiro lote [proposta; a Debby confirma a lista e as faixas]

Vinte planos: 10 tipos, 2 faixas cada, para adultos.

| Tipo | Faixas (kcal) |
|---|---|
| Reeducação alimentar | 1.800 e 2.000 |
| Emagrecimento | 1.500 e 1.800 |
| Ganho de massa | 2.500 e 2.800 |
| Diabetes tipo 2 | 1.500 e 1.800 |
| Hipertensão | 1.800 e 2.000 |
| Colesterol alto | 1.800 e 2.000 |
| Vegetariano | 1.800 e 2.000 |
| Vegano | 1.800 e 2.000 |
| Sem lactose | 1.800 e 2.000 |
| Sem glúten | 1.800 e 2.000 |

Não há 1.200 kcal no primeiro lote: é uma restrição maior, que pede avaliação individual.
Os 4 modelos que a IA gerou no consultório não são migrados; a Debby pode usá-los como referência. Gestação abre o segundo lote.

### 5.2 O que cada plano tem

- Código fixo, título, descrição curta, objetivo, condição, padrão alimentar, público, energia de referência.
- De 5 a 6 refeições com horário sugerido, itens principais e ao menos uma substituição nos itens principais de cada refeição.
- Cada item: alimento da TACO (ou o leite da USDA), gramas e medida caseira quando houver.
- Um cardápio só, válido para todos os dias da semana.
- Orientações gerais, sem nome de paciente e sem suplemento ou medicamento.
- "Contém": leite, glúten, ovo, amendoim, castanhas, soja, peixe, crustáceos. Vale para itens e substituições.
- Fontes, versão, data e autoria da revisão.

As calorias e macros **não são digitadas**: o sistema calcula com os valores da tabela, usando só os itens principais.

### 5.3 Preparação e aprovação

0. **Critérios antes da redação [proposta].** Para cada tipo há uma ficha de critérios: faixa de carboidrato, proteína e
   gordura, fibra, sódio, gordura saturada e açúcar quando se aplicam, diferença máxima de energia entre item e substituição, e
   como contar o sal de preparo, com a diretriz de origem. A Debby aprova as 10 fichas antes de os planos serem escritos. O
   gerador confere os critérios que têm dado na tabela; a folha de revisão mostra todos e aponta o que não pôde ser calculado.
1. O rascunho de cada plano é preparado com apoio de IA, uma única vez, a partir das fontes permitidas.
2. O gerador confere: alimento existe na TACO (ou é um dos leites da exceção) e tem kcal (macro vazio em óleo e azeite conta como zero; outro vazio é recusado); energia calculada a até 5% da faixa; "Contém" coerente com um
   mapa de alergênicos por alimento, também aprovado pela Debby; plano "sem lactose", "sem glúten", vegetariano ou vegano sem
   alimento incompatível. No "sem glúten", a orientação alerta para contaminação cruzada (aveia, por exemplo).
3. A Debby recebe uma folha por plano (refeições, medidas, totais, "Contém", fontes) e responde aprovado ou com correções.
4. A aprovação fica no arquivo do plano: quem, quando e a impressão digital do conteúdo aprovado. **Mudou o conteúdo, a aprovação
   cai.** O gerador recusa plano sem aprovação válida.

Lote parcial pode ir ao ar: a biblioteca abre com os planos aprovados, a partir de 10.
Correção depois do lançamento é uma versão nova, com nova aprovação e nova migration. Plano com problema pode ser retirado: some
da busca, sem afetar cópias já feitas.

## 6. Telas

### 6.1 Biblioteca (Configurações > Modelos de plano)

    Modelos de plano
    [ Biblioteca NutriDeby ]  [ Meus modelos ]

    Buscar [ hipertensão            ]
    Objetivo [Todos v]  Condição [Todas v]  Padrão [Todos v]  Energia [Todas v]

    Hipertensão, 1.800 kcal                       Ver prévia
    Hipertensão · 6 refeições · Contém: leite, castanhas
    Hipertensão, 2.000 kcal                       Ver prévia
    ...

- Busca sem diferenciar acento ou maiúscula; filtros combinam entre si; há "Limpar filtros" e mensagem de lista vazia.
- Ordem: mais usados primeiro; empate, por título e energia.
- "Meus modelos" é a tela de hoje, sem mudança de regra.

### 6.2 Prévia

Mostra refeições, itens com medida, substituições, kcal e macros por refeição e no dia, "Contém", orientações, fontes e
"Preparado com apoio de IA e revisado por nutricionista em DD/MM/AAAA" [proposta]. O nome e o CRN da Debby ficam no registro
interno e não aparecem [proposta]. Abrir a prévia não grava plano nenhum. Ação aqui: **Copiar para meus modelos**, que cria um
modelo do consultório, editável e independente, com a meta de kcal vazia (senão ela passaria ao paciente).

### 6.3 Dentro do paciente

Na aba Plano alimentar, um botão **Usar plano da biblioteca** abre a mesma busca no contexto do paciente:

    Biblioteca NutriDeby para o paciente
    Meta do último cálculo: 1.850 kcal        Ordenado pela energia mais próxima

    Prévia: Hipertensão, 1.800 kcal
    Contém: leite, castanhas
    Alergias/intolerâncias (anamnese de 12/12/2026): "castanha de caju"
    Confira a ficha: o sistema não compara alergias automaticamente.
    [ Usar neste paciente ]

- Com cálculo de gasto energético, usa o mais recente e ordena pela energia mais próxima. Sem cálculo, mostra os mais usados.
  A energia ordena, não esconde planos; não há filtro clínico automático.
- **Alergias.** São texto livre em perguntas que cada consultório pode mudar. A prévia mostra
  todas as respostas não vazias a perguntas que falem de alergia ou intolerância, em qualquer anamnese ou questionário respondido
  do paciente, com a origem e a data, da mais nova para a mais antiga. Sem resposta, diz "Nenhuma informação de alergia encontrada
  na anamnese nem nos questionários. Confirme com o paciente.", nunca "sem alergias". O aviso fixo aparece sempre.
- **Usar neste paciente** cria um rascunho com refeições, itens, substituições e orientações, e abre o editor. A meta de kcal do
  rascunho é a do cálculo mais recente do paciente (energia para o objetivo, se houver; senão, o gasto total) ou fica vazia; nunca é a energia de referência da biblioteca.
- Valem as regras de hoje: um rascunho por paciente (se já houver, a tela explica e oferece "Continuar o rascunho"), paciente
  bloqueado só consulta, e nada vai ao app sem publicar.
- O "Criar a partir de modelo" continua para os modelos do consultório.

A recepção e o paciente não acessam nenhuma dessas telas.

## 7. Dados e medida de uso

- Tabelas da plataforma para o plano, as refeições e os itens (alimento por chave estrangeira para `foods`). A aplicação só lê.
- A cópia, para paciente ou modelo, guarda de qual plano e versão da biblioteca veio e mostra isso no editor à nutricionista,
  não ao paciente. Mudar ou retirar o plano da biblioteca não altera cópias.
- **Selo de IA [dono].** O plano de paciente que veio da biblioteca leva o selo que já existe, "Elaborado com apoio de IA e revisado
  pela nutricionista", no PDF e no app (RN-117; art. 37 da Res. CFN 856/2026), inclusive quando passou por "Meus modelos" ou foi
  salvo de novo como modelo. Hoje a marca não existe em modelo nem é repassada por ele: a construção precisa tratar isso.
- **Selo nos modelos sugeridos pela IA [dono, 31/12/2026].** O modelo sugerido pela IA tem apoio de IA mesmo depois de
  aprovado pela nutricionista: o plano de paciente criado dele leva o selo, e a cópia para "Meus modelos" e a refeição salva a
  partir dele ficam marcadas. **Esta decisão prevalece** sobre o que diz a spec da IA
  (`2026-10-03-nutridebby-ia-nutricionista-design.md`): RN-117 ("`salvarComoModelo` e `criarDeModelo` não copiam"), US-123 (f) e
  RN-126 ("plano de paciente criado de modelo aprovado não leva selo"). RN-125 (só usar depois de aprovado) não muda.
- **O que já existia [dono, 31/12/2026]** (migration `0180`, só dados, sempre dentro do mesmo consultório). Parte das raízes
  (plano com a marca de IA ou modelo sugerido pela IA) e segue a origem das cópias, passando por modelos e planos de paciente:
  o modelo descendente fica marcado, e o plano de paciente descendente (rascunho, publicado ou arquivado) sem marca passa a
  tê-la, com a data de criação do próprio plano. Ficam de fora as refeições salvas (não guardam a origem) e o que veio de um
  plano ou modelo já excluído no meio do caminho (não há como ligar). 
- **PDFs antigos [dono, 31/12/2026].** O plano publicado ou arquivado marcado por essa migration e que já tinha PDF ganha um
  PDF novo, com o selo, sozinho, depois do deploy (coluna `meal_plans.pdf_refazer`, migration `0179`; fila do worker
  `refazer-plano-pdf`, até 20 por rodada, a cada 5 min, 3 tentativas por plano). O download serve o antigo até o novo estar
  pronto, e continua com o antigo se a geração falhar. Ninguém é avisado. O arquivo antigo fica guardado e conta na cota
  (apagar pede OK do dono); a anonimização o apaga. O PDF novo usa o nome, CRN, cor, logo e layout atuais.
- **Selo nas refeições salvas [dono, 31/12/2026].** A refeição salva em "Minhas refeições" a partir de um plano com origem na biblioteca
  ou com a marca de IA guarda essa origem. O plano de paciente que a carregar recebe o selo; o modelo que a carregar repassa a
  marca aos planos de paciente criados dele. Editar a refeição salva não tira a marca. Refeições salvas antes desta regra ficam sem marca.
- Contador por plano, dia e ação (usado em paciente, copiado para modelos), **sem consultório, usuária ou paciente**. É gravado
  junto com a cópia: se ela falha, não conta. A ordem "mais usados" soma as duas ações.
- O admin mostra só esses totais por plano.

## 8. Assinatura

Liberada em Essencial, Consultório e Consultório Completo [dono]. "Biblioteca de planos alimentares" entra na lista do que o
Essencial inclui [proposta]. Não cria recurso pago nem bloqueio novo; valem as regras gerais da situação da assinatura.

## 9. Como saber que ficou pronto

- Encontrar, ver e usar um plano funciona do paciente ao editor, no computador e no celular, com acessibilidade.
- Total da prévia igual ao total do rascunho criado.
- Testes provam: nenhuma chamada de IA; nenhuma escrita da aplicação no conteúdo da biblioteca; isolamento entre consultórios;
  regra do rascunho único; paciente bloqueado; plano retirado não pode ser usado; aprovação vencida barra a carga.
- O selo de IA aparece no PDF e no app pelos dois caminhos (direto e por "Meus modelos").
- Leitura da anamnese e dos questionários pela prévia fica registrada no histórico de acessos.
- Manual técnico e manuais de uso atualizados.
- Sucesso após 60 dias [proposta]: ver, pelos totais, quais planos são usados e decidir o segundo lote.

## 10. Entregas e ordem

1. **Conteúdo:** fichas de critérios, formato do arquivo, conferência, medidas do IBGE, folha de revisão, os 20 planos e a aprovação da Debby.
2. **Sistema:** tabelas, busca, prévia, copiar, usar no paciente e contador, testado com planos fictícios.
3. **Carga e lançamento:** planos aprovados, conferência em produção e manuais.

A 1 e a 2 podem andar em paralelo; a 3 depende das duas. Nada disso muda a cobrança. A construção só começa com pedido do dono,
e o merge e as migrations em produção seguem o processo atual. As migrations usam a numeração livre no momento (a Entrega 2 de
Planos e Cobrança já ocupa 0171 e 0172).

### 10.1 Forma de execução [dono, 30/12/2026]

**Regra geral:** um agente por etapa, com revisão independente antes da etapa seguinte. As etapas (BB-01 a BB-16) estão em
`docs/superpowers/plans/2026-12-30-nutrideby-biblioteca-de-planos.md`.

**Ultracode/workflow (vários agentes em paralelo) se aplica em três etapas:**

| Etapa | Quando | Composição |
|---|---|---|
| BB-02 Critérios clínicos | Depois da BB-01 revisada | 5 agentes redigem 2 fichas cada; 2 abrem as fontes e conferem cada valor |
| BB-03 Os 20 planos | Com as fichas aprovadas pela Debby | 5 agentes, 2 tipos cada, lote 1 e depois lote 2; 2 revisores |
| BB-13 Revisão final do sistema | Antes do PR | 4 revisores (correção; isolamento e LGPD; interface e acessibilidade; regressão do plano alimentar) e 1 que contesta os achados |

- **Como acionar:** ao chegar a cada uma, quem conduz avisa o dono e pede a palavra "ultracode". Se ele preferir não usar, a etapa segue
  pela regra geral. O dono pode autorizar as três de uma vez no OK de início. O ultracode não fica ligado na sessão inteira.
- **Não se aplica** às demais etapas. BB-09 pode andar junto da BB-06, e BB-12 junto da BB-10, com um agente comum em cópia própria
  do código.
- **Limites:** menos de 10 agentes por workflow; cada um só escreve os próprios arquivos; nenhum faz merge, deploy, migration em
  produção ou aprovação clínica.

**Condições para começar:** terminarem as atividades da sessão de Planos e Cobrança (`19d90269-527b-481d-907a-5b80193be0d4`) e o dono
dar o OK explícito. O fim daquela sessão, sozinho, não autoriza o início.

## 11. Fica com quem constrói

Nomes de tabelas, colunas e rotas; formato do arquivo; desenho interno do cálculo compartilhado entre prévia e editor; paginação;
detalhes visuais dentro do padrão das telas atuais.

## 12. Decisões do dono em 30/12/2026

TACO como base; biblioteca em todos os planos de assinatura; planos próprios a partir de fontes abertas; a Debby aprova cada plano;
exceção do leite da USDA; medidas do IBGE completadas para os alimentos usados; selo de IA para o paciente. Nesta etapa só se
escreve o escopo e o plano: a construção espera um pedido dele.
