/**
 * Lâminas educativas com a marca (PD-136, fase 1): os 7 modelos prontos, os tipos de bloco, os limites e os textos.
 * Módulo PURO, sem imports: o formulário `'use client'`, a página, o pedido (app) e o PDF (worker) importam daqui.
 *
 * Uma lâmina é uma folha A4 só, montada a partir de um modelo de estrutura FIXA (a ordem e o tipo dos blocos não mudam; a
 * nutricionista edita os textos e os itens das listas, das tabelas e da grade; o quadro e as anotações saem em branco, para
 * preencher à mão depois de imprimir). Os textos padrão são conservadores:
 * orientações gerais, sem promessa, sem número de saúde, sem dose e sem alegação clínica; onde um número depende da
 * pessoa, um marcador visível entre colchetes (`[defina com sua nutricionista]`).
 */

export type TipoDeBloco = 'titulo' | 'subtitulo' | 'paragrafo' | 'lista' | 'destaque' | 'tabela' | 'grade' | 'quadro' | 'anotacoes' | 'rodape';

/** O conteúdo de cada tipo de bloco (o que o formulário edita, o que o job leva e o que o PDF desenha). */
export type ValorDeTexto = { texto: string };
export type ValorDeLista = { titulo: string; itens: string[] };
export type ValorDeDestaque = { titulo: string; texto: string };
export type ValorDeTabela = { cabecalho: string[]; linhas: string[][] };
export type LinhaDaGrade = { rotulo: string; celulas: string[] };
export type ValorDeGrade = { colunas: string[]; linhas: LinhaDaGrade[] };
/**
 * Quadro EM BRANCO, para preencher à mão depois de imprimir (revisão independente): só os títulos das colunas são editáveis;
 * o número de linhas é do modelo. Nada do que é individual (nome de suplemento, horário) é digitado no sistema.
 */
export type ValorDeQuadro = { cabecalho: string[]; linhas: number };
/** Linhas em branco para anotar à mão, com um título editável; o número de linhas é do modelo. */
export type ValorDeAnotacoes = { titulo: string; linhas: number };

export type BlocoDoModelo =
  | { id: string; tipo: 'titulo' | 'subtitulo' | 'paragrafo' | 'rodape'; rotulo: string; padrao: ValorDeTexto }
  | { id: string; tipo: 'lista'; rotulo: string; padrao: ValorDeLista; maxItens?: number }
  | { id: string; tipo: 'destaque'; rotulo: string; padrao: ValorDeDestaque }
  | { id: string; tipo: 'tabela'; rotulo: string; padrao: ValorDeTabela; maxLinhas?: number }
  | { id: string; tipo: 'grade'; rotulo: string; padrao: ValorDeGrade; maxLinhas?: number }
  | { id: string; tipo: 'quadro'; rotulo: string; padrao: ValorDeQuadro }
  | { id: string; tipo: 'anotacoes'; rotulo: string; padrao: ValorDeAnotacoes };

export type BlocoPreenchido =
  | { id: string; tipo: 'titulo' | 'subtitulo' | 'paragrafo' | 'rodape'; valor: ValorDeTexto }
  | { id: string; tipo: 'lista'; valor: ValorDeLista }
  | { id: string; tipo: 'destaque'; valor: ValorDeDestaque }
  | { id: string; tipo: 'tabela'; valor: ValorDeTabela }
  | { id: string; tipo: 'grade'; valor: ValorDeGrade }
  | { id: string; tipo: 'quadro'; valor: ValorDeQuadro }
  | { id: string; tipo: 'anotacoes'; valor: ValorDeAnotacoes };

/** A lâmina validada: o que o job leva e o PDF desenha (blocos na ordem do modelo; os vazios já saíram). */
export type LaminaValidada = { modelo: IdDoModelo; titulo: string; blocos: BlocoPreenchido[] };

/** Ícone decorativo do modelo: traços num quadro de 24 × 24 (o mesmo desenho na galeria, em <svg>, e no PDF, em <Svg>). */
export type Icone = readonly string[];

export type ModeloDeLamina = { id: IdDoModelo; nome: string; descricao: string; icone: Icone; blocos: readonly BlocoDoModelo[] };

/** Limites em caracteres (contados como o Postgres conta, por code point) e em quantidade. */
export const LIMITES_LAMINA = {
  titulo: 80,
  subtitulo: 120,
  paragrafo: 600,
  paragrafoLinhas: 6,
  listaTitulo: 80,
  item: 160,
  itens: 8,
  destaqueTitulo: 80,
  destaqueTexto: 400,
  cabecalho: 30,
  celula: 100,
  linhasTabela: 8,
  colunaGrade: 12,
  rotuloGrade: 30,
  celulaGrade: 40,
  linhasGrade: 6,
  rodape: 200,
  /** Linhas em branco do quadro e das anotações (fixas no modelo). */
  linhasEmBranco: 10,
} as const;

/** O limite de caracteres de cada bloco de texto simples. */
export const LIMITE_DO_TEXTO = { titulo: LIMITES_LAMINA.titulo, subtitulo: LIMITES_LAMINA.subtitulo, paragrafo: LIMITES_LAMINA.paragrafo, rodape: LIMITES_LAMINA.rodape } as const;

/** O marcador do que depende da pessoa (o PDF o mostra como está; a tela avisa que ficou). */
export const MARCADOR = '[defina com sua nutricionista]';

/** A ressalva fixa de toda lâmina (não é editável). */
export const RESSALVA_LAMINA = 'Orientações gerais; não substituem a orientação individual da sua nutricionista.';

export const MSG_LAMINA = {
  criar: 'Criar lâmina com a marca',
  galeria: 'Lâminas com a marca',
  galeriaAjuda:
    'Escolha um modelo pronto, ajuste os textos e gere uma folha A4 em PDF com o logo, o nome, a cor do consultório e o seu CRN. A lâmina vira uma orientação em rascunho na sua biblioteca: depois, você escolhe quem vê e publica como qualquer conteúdo.',
  editarAjuda:
    'Edite os textos de cada bloco. Os trechos entre colchetes, como [defina com sua nutricionista], são para você completar; se ficarem, saem no PDF como estão. A lâmina vai para a biblioteca: não escreva o nome nem dados de um paciente. Para mudar depois, gere de novo a partir do modelo.',
  marcaAjuda: 'A marca vem de Configurações > Perfil e marca (logo, nome, cor e CRN).',
  usarModelo: (nome: string) => `Usar o modelo ${nome}`,
  gerar: 'Gerar lâmina em PDF',
  gerarDeNovo: 'Gerar de novo',
  restaurar: 'Voltar aos textos do modelo',
  gerando: 'Gerando a lâmina em PDF…',
  demorando: 'Está demorando; atualize a página em instantes.',
  pronta: 'Lâmina gerada. Confira o PDF, escolha quem vê e publique.',
  naoCoube: 'O conteúdo não coube em uma folha, mesmo com a letra menor. Encurte os textos ou tire itens e gere de novo.',
  cota: 'O espaço de armazenamento do consultório acabou. Libere espaço e gere de novo.',
  falhou: 'Não foi possível gerar a lâmina. Tente de novo.',
  formulario: 'Formulário inválido.',
  naoEncontrado: 'Modelo não encontrado.',
  revise: 'Revise os campos marcados.',
  tituloObrigatorio: `Informe o título da lâmina (até ${LIMITES_LAMINA.titulo} caracteres).`,
  vazia: 'Preencha pelo menos um bloco além do título.',
  tamanho: (n: number) => `Use no máximo ${n} caracteres.`,
  linhas: (n: number) => `Use no máximo ${n} linhas.`,
  itens: (n: number) => `Use no máximo ${n} itens.`,
  linhasDaTabela: (n: number) => `Use no máximo ${n} linhas.`,
  palavraLonga: (n: number) => `Há uma palavra com mais de ${n} letras sem espaço; separe-a para caber na folha.`,
  caracteres: 'Use só letras, números e sinais comuns: emoji e alguns símbolos não saem no PDF.',
  marcadores: (n: number) => (n === 1 ? 'Há 1 trecho entre colchetes para completar.' : `Há ${n} trechos entre colchetes para completar.`),
  emBranco: (n: number) => `Sai com ${n} linhas em branco, para preencher à mão depois de imprimir. Só os títulos se editam aqui.`,
  rascunhoSemPdf: 'Este rascunho ficou sem o PDF da lâmina.',
  voltarAoModelo: 'Gerar de novo a partir do modelo',
  adicionarItem: 'Adicionar item',
  adicionarLinha: 'Adicionar linha',
} as const;

const RODAPE_PADRAO: ValorDeTexto = { texto: 'Em caso de dúvida, fale com a sua nutricionista.' };

export const IDS_DOS_MODELOS = ['orientacao-geral', 'trocas', 'exame-de-sangue', 'hidratacao', 'suplementos', 'depois-da-consulta', 'rotina-da-semana'] as const;
export type IdDoModelo = (typeof IDS_DOS_MODELOS)[number];
export const ehIdDoModelo = (v: unknown): v is IdDoModelo => typeof v === 'string' && (IDS_DOS_MODELOS as readonly string[]).includes(v);

const DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const vazias = (n: number) => Array.from({ length: n }, () => '');

export const MODELOS_DE_LAMINA: readonly ModeloDeLamina[] = [
  {
    id: 'orientacao-geral',
    nome: 'Orientação alimentar geral',
    descricao: 'Princípios de uma alimentação equilibrada no dia a dia, em lista e com um destaque.',
    icone: ['M14 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14z', 'M14 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z', 'M3 4v5M5 4v16M7 4v5M3 9h4'],
    blocos: [
      { id: 'titulo', tipo: 'titulo', rotulo: 'Título', padrao: { texto: 'Alimentação equilibrada no dia a dia' } },
      { id: 'subtitulo', tipo: 'subtitulo', rotulo: 'Subtítulo', padrao: { texto: 'Pequenas escolhas, repetidas com constância, fazem diferença.' } },
      {
        id: 'introducao',
        tipo: 'paragrafo',
        rotulo: 'Introdução',
        padrao: {
          texto:
            'Comer bem não precisa ser complicado. A ideia é dar preferência a alimentos frescos e pouco processados, manter horários regulares e prestar atenção aos sinais de fome e de saciedade.',
        },
      },
      {
        id: 'dia-a-dia',
        tipo: 'lista',
        rotulo: 'Lista: no dia a dia',
        maxItens: 7,
        padrao: {
          titulo: 'No dia a dia',
          itens: [
            'Monte o prato com verduras e legumes, uma fonte de proteína e um alimento do grupo dos cereais, de preferência integral.',
            'Prefira alimentos in natura ou minimamente processados, como frutas, legumes, arroz, feijão, ovos e carnes.',
            'Procure comer em horários parecidos todos os dias e evite pular refeições.',
            'Coma com calma, mastigando bem e, se possível, longe das telas.',
            'Use óleo, sal e açúcar com moderação ao cozinhar.',
          ],
        },
      },
      {
        id: 'lembrar',
        tipo: 'destaque',
        rotulo: 'Caixa de destaque',
        padrao: { titulo: 'Para lembrar', texto: 'Não existe um jeito único de comer bem. Combine com a sua nutricionista o que faz sentido para a sua rotina e para os seus objetivos.' },
      },
      {
        id: 'compras',
        tipo: 'lista',
        rotulo: 'Lista: na hora das compras',
        maxItens: 6,
        padrao: {
          titulo: 'Na hora das compras',
          itens: ['Faça uma lista antes de ir ao mercado.', 'Leia os rótulos e compare a lista de ingredientes.', 'Dê preferência às frutas e aos legumes da estação.'],
        },
      },
      { id: 'rodape', tipo: 'rodape', rotulo: 'Rodapé', padrao: RODAPE_PADRAO },
    ],
  },
  {
    id: 'trocas',
    nome: 'Trocas e substituições alimentares',
    descricao: 'Tabela de trocas simples (em vez de / experimente) com observações.',
    icone: ['M4 8h14M14 4l4 4-4 4', 'M20 16H6M10 12l-4 4 4 4'],
    blocos: [
      { id: 'titulo', tipo: 'titulo', rotulo: 'Título', padrao: { texto: 'Trocas que ajudam no dia a dia' } },
      { id: 'subtitulo', tipo: 'subtitulo', rotulo: 'Subtítulo', padrao: { texto: 'Ideias de substituições simples para experimentar.' } },
      {
        id: 'introducao',
        tipo: 'paragrafo',
        rotulo: 'Introdução',
        padrao: { texto: `As trocas abaixo são sugestões gerais. As quantidades e a frequência variam de pessoa para pessoa: ${MARCADOR}.` },
      },
      {
        id: 'tabela',
        tipo: 'tabela',
        rotulo: 'Tabela de trocas',
        padrao: {
          cabecalho: ['Em vez de', 'Experimente', 'Observação'],
          linhas: [
            ['Refrigerante', 'Água com rodelas de fruta ou água com gás', 'Sem açúcar adicionado'],
            ['Biscoito recheado', 'Fruta com aveia ou iogurte natural', ''],
            ['Pão branco', 'Pão integral', 'Confira no rótulo se a farinha integral vem primeiro'],
            ['Salgadinho de pacote', 'Pipoca feita em casa com pouco óleo', ''],
            ['Suco de caixinha', 'Fruta inteira', 'Mais fibras e mais saciedade'],
            ['Tempero pronto', 'Ervas frescas, alho e cebola', 'Menos sódio'],
          ],
        },
      },
      { id: 'dica', tipo: 'destaque', rotulo: 'Caixa de destaque', padrao: { titulo: 'Dica', texto: 'Troque aos poucos: comece por uma substituição de cada vez e veja como se sente.' } },
      { id: 'rodape', tipo: 'rodape', rotulo: 'Rodapé', padrao: RODAPE_PADRAO },
    ],
  },
  {
    id: 'exame-de-sangue',
    nome: 'Preparo para exame de sangue',
    descricao: 'Jejum e cuidados gerais antes da coleta, sem orientação sobre remédios.',
    icone: ['M12 3C9 8 6 11 6 14.5a6 6 0 0 0 12 0C18 11 15 8 12 3z', 'M10 15h4M12 13v4'],
    blocos: [
      { id: 'titulo', tipo: 'titulo', rotulo: 'Título', padrao: { texto: 'Preparo para o exame de sangue' } },
      { id: 'subtitulo', tipo: 'subtitulo', rotulo: 'Subtítulo', padrao: { texto: 'Cuidados gerais antes da coleta.' } },
      {
        id: 'introducao',
        tipo: 'paragrafo',
        rotulo: 'Introdução',
        padrao: {
          texto:
            'Alguns exames pedem jejum e outros não. Siga sempre as orientações do laboratório e de quem pediu o exame: elas valem mais do que este material.',
        },
      },
      {
        id: 'jejum',
        tipo: 'destaque',
        rotulo: 'Caixa de destaque',
        padrao: { titulo: 'Jejum', texto: 'Tempo de jejum para o seu exame: [confirme com o laboratório]. Confirme também se, durante o jejum, a água é permitida.' },
      },
      {
        id: 'vespera',
        tipo: 'lista',
        rotulo: 'Lista: na véspera',
        maxItens: 6,
        padrao: {
          titulo: 'Na véspera',
          itens: [
            'Faça as refeições de costume, sem exageros.',
            'Evite bebidas alcoólicas, salvo outra orientação do laboratório.',
            'Evite atividade física intensa, salvo outra orientação.',
            'Anote o horário da última refeição.',
          ],
        },
      },
      {
        id: 'dia',
        tipo: 'lista',
        rotulo: 'Lista: no dia da coleta',
        maxItens: 6,
        padrao: {
          titulo: 'No dia da coleta',
          itens: [
            'Leve o pedido do exame e um documento com foto.',
            'Conte ao laboratório quais remédios e suplementos você usa.',
            'Não pare nem mude remédios por conta própria: pergunte a quem os receitou.',
            'Depois da coleta, faça um lanche.',
          ],
        },
      },
      { id: 'rodape', tipo: 'rodape', rotulo: 'Rodapé', padrao: RODAPE_PADRAO },
    ],
  },
  {
    id: 'hidratacao',
    nome: 'Hidratação ao longo do dia',
    descricao: 'Dicas para criar o hábito de beber água, com um roteiro por momento do dia.',
    icone: ['M6 4h12l-1.5 16h-9z', 'M7 10h10', 'M12 13c-1 1.5-2 2.5-2 3.5a2 2 0 0 0 4 0c0-1-1-2-2-3.5z'],
    blocos: [
      { id: 'titulo', tipo: 'titulo', rotulo: 'Título', padrao: { texto: 'Beba água ao longo do dia' } },
      { id: 'subtitulo', tipo: 'subtitulo', rotulo: 'Subtítulo', padrao: { texto: 'Como criar o hábito de se hidratar.' } },
      {
        id: 'introducao',
        tipo: 'paragrafo',
        rotulo: 'Introdução',
        padrao: { texto: `A quantidade de água de cada pessoa depende da rotina, da atividade física, do clima e da saúde. A sua meta diária: ${MARCADOR}. Se você tem orientação para limitar líquidos, siga-a.` },
      },
      {
        id: 'dicas',
        tipo: 'lista',
        rotulo: 'Lista de dicas',
        maxItens: 6,
        padrao: {
          titulo: 'Para lembrar de beber água',
          itens: [
            'Tenha sempre uma garrafa por perto.',
            'Use lembretes no celular, se ajudar.',
            'Inclua frutas e legumes nas refeições: eles também têm água.',
            'Redobre a atenção em dias quentes e quando fizer exercício.',
          ],
        },
      },
      {
        id: 'roteiro',
        tipo: 'tabela',
        rotulo: 'Roteiro do dia',
        maxLinhas: 5,
        padrao: {
          cabecalho: ['Momento do dia', 'Ideia'],
          linhas: [
            ['Ao acordar', 'Comece o dia com água.'],
            ['Manhã', 'Deixe a garrafa à vista enquanto trabalha ou estuda.'],
            ['Refeições', 'Prefira água a bebidas adoçadas.'],
            ['Tarde', 'Faça uma pausa para beber água.'],
            ['Noite', 'Beba água sem exagerar perto da hora de dormir.'],
          ],
        },
      },
      {
        id: 'atencao',
        tipo: 'destaque',
        rotulo: 'Caixa de destaque',
        padrao: { titulo: 'Fique de olho', texto: 'Urina mais escura do que o costume pode ser sinal de pouca água. Na dúvida, converse com a sua nutricionista.' },
      },
      { id: 'rodape', tipo: 'rodape', rotulo: 'Rodapé', padrao: RODAPE_PADRAO },
    ],
  },
  {
    id: 'suplementos',
    nome: 'Uso de suplementos',
    descricao: 'Como lembrar, organizar e guardar os suplementos combinados, sem doses nem marcas.',
    icone: ['M4.9 14.1l9.2-9.2a3.5 3.5 0 0 1 5 5l-9.2 9.2a3.5 3.5 0 0 1-5-5z', 'M9.5 9.5l5 5'],
    blocos: [
      { id: 'titulo', tipo: 'titulo', rotulo: 'Título', padrao: { texto: 'Organizando os seus suplementos' } },
      { id: 'subtitulo', tipo: 'subtitulo', rotulo: 'Subtítulo', padrao: { texto: 'Ideias para lembrar, organizar e guardar.' } },
      {
        id: 'introducao',
        tipo: 'paragrafo',
        rotulo: 'Introdução',
        padrao: {
          texto:
            'Use somente os suplementos combinados com a sua nutricionista ou com outro profissional de saúde, do jeito e no horário que eles indicaram. Este material não indica suplemento nem quantidade: preencha o quadro à mão com o que foi combinado na sua consulta.',
        },
      },
      // revisão independente (Res. CFN 599/2018: prescrição é individual): o quadro sai EM BRANCO, para preencher à mão depois de
      // imprimir — o sistema não convida a digitar nome de suplemento nem horário numa lâmina da biblioteca
      { id: 'quadro', tipo: 'quadro', rotulo: 'Quadro em branco (preenchido à mão)', padrao: { cabecalho: ['Suplemento', 'Quando', 'Observação'], linhas: 4 } },
      {
        id: 'lembrar',
        tipo: 'lista',
        rotulo: 'Lista: para não esquecer',
        maxItens: 5,
        padrao: {
          titulo: 'Para não esquecer',
          itens: [
            'Ligue o horário a um hábito fixo, como uma refeição.',
            'Use um porta-comprimidos semanal ou uma lista na geladeira.',
            'Programe um lembrete no celular.',
            'Anote quando usar, se isso ajudar a acompanhar.',
          ],
        },
      },
      {
        id: 'cuidados',
        tipo: 'lista',
        rotulo: 'Lista: cuidados',
        maxItens: 5,
        padrao: {
          titulo: 'Cuidados',
          itens: [
            'Guarde em lugar seco, longe do sol e fora do alcance de crianças.',
            'Confira a validade.',
            'Não mude a quantidade por conta própria.',
            'Conte a todos os profissionais que cuidam de você o que você usa.',
          ],
        },
      },
      { id: 'rodape', tipo: 'rodape', rotulo: 'Rodapé', padrao: RODAPE_PADRAO },
    ],
  },
  {
    // revisão independente: o antigo "Resumo pós-consulta" convidava a digitar dado de saúde de um titular (condutas, metas) numa
    // biblioteca que nasce "para todos"; virou um roteiro GERAL, com a data e as anotações em branco, preenchidas à mão
    id: 'depois-da-consulta',
    nome: 'Depois da consulta',
    descricao: 'Roteiro geral para as semanas depois da consulta, com a data do retorno e linhas em branco para anotar à mão.',
    icone: ['M9 3h6v3H9z', 'M7 4.5H5v16h14v-16h-2', 'M9 13l2 2 4-4'],
    blocos: [
      { id: 'titulo', tipo: 'titulo', rotulo: 'Título', padrao: { texto: 'Depois da consulta' } },
      { id: 'subtitulo', tipo: 'subtitulo', rotulo: 'Subtítulo', padrao: { texto: 'Um roteiro simples para as próximas semanas.' } },
      {
        id: 'roteiro',
        tipo: 'lista',
        rotulo: 'Lista: para fazer até o retorno',
        maxItens: 6,
        padrao: {
          titulo: 'Até o retorno',
          itens: [
            'Siga o que foi combinado com a sua nutricionista na consulta.',
            'Anote as dúvidas que surgirem, para levar no retorno.',
            'Registre as refeições no diário do app, se isso foi combinado.',
            'Traga o diário e as anotações na próxima consulta.',
            'Avise a sua nutricionista se houver mudança na rotina, na saúde ou nos remédios.',
          ],
        },
      },
      {
        id: 'retorno',
        tipo: 'destaque',
        rotulo: 'Caixa de destaque',
        padrao: { titulo: 'Próximo retorno', texto: 'Data do retorno: ____/____/______    Horário: ______' },
      },
      { id: 'anotacoes', tipo: 'anotacoes', rotulo: 'Linhas em branco (preenchidas à mão)', padrao: { titulo: 'Anotações', linhas: 7 } },
      { id: 'rodape', tipo: 'rodape', rotulo: 'Rodapé', padrao: RODAPE_PADRAO },
    ],
  },
  {
    id: 'rotina-da-semana',
    nome: 'Rotina de refeições da semana',
    descricao: 'Grade simples de refeições por dia da semana, para preencher ou deixar em branco.',
    icone: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v5M16 3v5', 'M8 14h2M14 14h2M8 17h2M14 17h2'],
    blocos: [
      { id: 'titulo', tipo: 'titulo', rotulo: 'Título', padrao: { texto: 'Minha rotina de refeições' } },
      { id: 'subtitulo', tipo: 'subtitulo', rotulo: 'Subtítulo', padrao: { texto: 'Planeje a semana com antecedência; os espaços em branco são para preencher.' } },
      {
        id: 'grade',
        tipo: 'grade',
        rotulo: 'Grade da semana',
        padrao: {
          colunas: DIAS,
          linhas: ['Café da manhã', 'Lanche da manhã', 'Almoço', 'Lanche da tarde', 'Jantar'].map((rotulo) => ({ rotulo, celulas: vazias(DIAS.length) })),
        },
      },
      {
        id: 'dicas',
        tipo: 'lista',
        rotulo: 'Lista de dicas',
        maxItens: 5,
        padrao: {
          titulo: 'Para planejar',
          itens: [
            'Escolha um dia da semana para planejar o cardápio e fazer as compras.',
            'Deixe alguns alimentos prontos com antecedência, como legumes cortados e feijão cozido.',
            'Guarde as sobras na geladeira, em potes fechados, e use nos dias seguintes.',
            'A grade organiza a rotina; o que entra em cada refeição é o que você combinou com a sua nutricionista.',
          ],
        },
      },
      { id: 'rodape', tipo: 'rodape', rotulo: 'Rodapé', padrao: RODAPE_PADRAO },
    ],
  },
];

export const modeloPorId = (id: unknown): ModeloDeLamina | null => (ehIdDoModelo(id) ? (MODELOS_DE_LAMINA.find((m) => m.id === id) ?? null) : null);

/** Quantos itens a lista aceita (o do bloco, nunca acima do geral). */
export const maxItensDe = (b: Extract<BlocoDoModelo, { tipo: 'lista' }>): number => Math.min(b.maxItens ?? LIMITES_LAMINA.itens, LIMITES_LAMINA.itens);
/** Quantas linhas a tabela ou a grade aceita. */
export const maxLinhasDe = (b: Extract<BlocoDoModelo, { tipo: 'tabela' | 'grade' }>): number =>
  b.tipo === 'grade' ? Math.min(b.maxLinhas ?? LIMITES_LAMINA.linhasGrade, LIMITES_LAMINA.linhasGrade) : Math.min(b.maxLinhas ?? LIMITES_LAMINA.linhasTabela, LIMITES_LAMINA.linhasTabela);

/** Os valores iniciais do formulário: os textos padrão do modelo (cópia, para editar à vontade). */
export function valoresPadrao(m: ModeloDeLamina): Record<string, unknown> {
  return Object.fromEntries(m.blocos.map((b) => [b.id, structuredClone(b.padrao)]));
}
