import { describe, expect, it } from 'vitest';
import { comItem } from '../../../test/formulas';
import { MSG_ANTROPO } from './antropometria-constantes';
import {
  ANO_CHUMLEA,
  classificarImc,
  estimarPesoChumlea,
  faixaDePesoPeloImc,
  gestacao,
  POPULACAO_CHUMLEA,
  rcq,
  REFERENCIAS,
  superficieCorporal,
  type IdFerramenta,
} from './ferramentas-avaliacao';

/**
 * Plano 21 (spec §6.2, RN-339, RN-369): os textos da avaliação em `MSG_ANTROPO`, chave a chave, iguais à tabela da spec.
 * As funções são chamadas com o próprio marcador da spec ("{x}", "{faixa}"…), para comparar com o modelo literal.
 * Os textos de antes do Plano 21 (sem ponto final) ficam como estão; os novos têm ponto final.
 *
 * Desvio consciente (controlador, 17/11/2026): `avisoChumlea` sai na forma factual ("…, para quando não for possível
 * medir.") e não com o "Use só quando não for possível medir." literal da US-335/§6.2 — vale a RN-339 (texto do sistema não
 * é instrução de conduta). A spec recebe a emenda no fechamento do plano.
 */
type Esperado = string | { args: readonly unknown[]; texto: string } | { [k: string]: Esperado };

const f = (args: readonly unknown[], texto: string) => ({ args, texto });

/** Os textos de antes do Plano 21 (`antropometria-constantes.ts`), sem ponto final. */
const DE_HOJE: Record<string, Esperado> = {
  data: 'Informe a data da avaliação',
  futuro: 'A data não pode ser no futuro',
  antesDoNascimento: 'A data não pode ser anterior à data de nascimento',
  peso: 'Peso deve estar entre 1 e 400 kg',
  altura: 'Altura deve estar entre 30 e 250 cm',
  circunferencia: 'Circunferência deve estar entre 5 e 300 cm',
  dobra: 'Dobra deve estar entre 1 e 100 mm',
  dobrasFaltando: f([3], 'Preencha as 3 dobras para calcular o % de gordura'),
};

/** §6.2, na ordem da tabela. */
const DA_SPEC: Record<string, Esperado> = {
  // Seções do formulário
  secoes: {
    medidasBasicas: 'Medidas básicas',
    fase: 'Fase da vida',
    circunferencias: 'Circunferências',
    diametros: 'Diâmetros ósseos',
    composicao: 'Composição corporal',
    ferramentas: 'Ferramentas',
    observacao: 'Observação',
  },
  // Grupos de circunferências (os rótulos dos grupos ficam em GRUPOS_DE_CIRCUNFERENCIA)
  irPara: f(['Membros superiores'], 'Ir para Membros superiores'),
  // Circunferências: lados
  lados: { d: 'Direito', e: 'Esquerdo' },
  // Legado
  legadoSemLado: f(['{rótulo}'], '{rótulo} (medida antiga, sem lado)'),
  legadoLegenda: f(['{rótulo}', '{sucessora}'], 'Medida antiga sem lado: {rótulo}. Ela passa a {sucessora}. Lado:'),
  legadoNaoSei: 'Não sei (manter como medida antiga)',
  legadoLadoOcupado: f(['{lado}', '{medida}'], 'O lado {lado} já tem {medida}. Apague um dos valores.'),
  // Diâmetros e joelho
  diametroPunho: 'Diâmetro do punho',
  diametroFemur: 'Diâmetro do fêmur',
  alturaJoelho: 'Altura do joelho',
  diametroFaixa: 'Diâmetro deve estar entre 3 e 20 cm',
  alturaJoelhoFaixa: 'Altura do joelho deve estar entre 30 e 70 cm',
  // Método
  metodoLegenda: 'Método',
  metodos: { nenhum: 'Nenhum', dobras: 'Dobras cutâneas', bioimpedancia: 'Bioimpedância', weltman: 'Weltman (circunferências)' },
  metodoUnico: 'Use um método por avaliação. Os resultados de métodos diferentes não se comparam.',
  trocaDeMetodo: f(['{método}'], 'Ao salvar, os dados de {método} desta avaliação serão descartados.'),
  // Protocolos (os nomes ficam em PROTOCOLOS)
  usadaNoProtocolo: 'usada neste protocolo',
  conversao: 'Densidade convertida em % de gordura pela equação de Siri (1961).',
  // População
  foraDaPopulacao: f(['{população}'], 'Fora da população em que a fórmula foi criada ({população}).'),
  fonteNaoRevisada: f(['{tese ou dissertação}'], 'Fonte: {tese ou dissertação}, sem revisão por pares.'),
  // Indisponível ("Fórmula indisponível." é do gasto, MSG_GASTO)
  protocoloIndisponivel: 'Protocolo indisponível.',
  // Gestante
  gestanteSemDobras: 'Na gestação, o sistema não calcula o % de gordura por dobras nem pelo Weltman: os protocolos não foram criados com gestantes.',
  biaGestante: 'Confira no manual do equipamento se ele pode ser usado na gestação.',
  // Bioimpedância (os rótulos dos campos ficam em CAMPOS_BIA)
  jejum: { sim: 'Sim', nao: 'Não', naoInformado: 'Não informado' },
  doEquipamento: f(['{equipamento}'], 'Informado pelo equipamento {equipamento}'),
  informeEquipamento: 'Informe o equipamento.',
  percentualFaixa: 'Percentual deve estar entre 0 e 100',
  massaAcimaDoPeso: 'A massa não pode passar do peso da avaliação.',
  nivelFaixa: 'Nível deve estar entre 1 e 59',
  idadeMetabolicaFaixa: 'Idade metabólica deve estar entre 10 e 120 anos',
  somaDasMassas: f(['{x}', '{p}'], 'A soma da massa gorda e da massa magra ({x} kg) difere do peso ({p} kg) em mais de 1 kg. Confira os valores.'),
  // Laudo do equipamento
  anexarLaudo: 'Anexar laudo do equipamento',
  laudoAjuda: 'PDF, JPEG ou PNG. Envie só o relatório do equipamento, sem fotos do paciente.',
  laudo: 'Laudo do equipamento',
  laudoDuplicado: 'Esta avaliação já tem um laudo do equipamento. Exclua o laudo antes de anexar outro.',
  // Weltman
  weltmanAbdome1: 'Abdome 1 (entre o apêndice xifoide e a cicatriz umbilical)',
  weltmanAbdome2: 'Abdome 2 (na altura da cicatriz umbilical)',
  weltmanAjuda: 'O protocolo usa a média das duas medidas. Ele foi criado com adultos com obesidade.',
  weltmanFaixa: 'Circunferência deve estar entre 30 e 250 cm',
  // Fracionamento
  massaGorda: 'Massa gorda',
  massaOssea: 'Massa óssea',
  massaResidual: 'Massa residual',
  massaMuscular: 'Massa muscular',
  fonteMassaOssea: 'Von Döbeln, modificada por Rocha (1975)',
  fonteMassaResidual: 'Würch (1974)',
  faltamDiametros: 'Para calcular as massas óssea, residual e muscular, informe os diâmetros do punho e do fêmur.',
  // Classificação do IMC
  imcAdulto: f(['{faixa}'], 'Classificação segundo a OMS (2000): {faixa}'),
  imcIdoso: f(['{faixa}'], 'Classificação segundo Lipschitz (1994), usada para pessoas com 60 anos ou mais: {faixa}'),
  faixasImc: {
    baixoPeso: 'Baixo peso',
    eutrofia: 'Eutrofia',
    sobrepeso: 'Sobrepeso',
    obesidade1: 'Obesidade grau I',
    obesidade2: 'Obesidade grau II',
    obesidade3: 'Obesidade grau III',
  },
  // RCQ
  rcq: f(['{x}', 'mulheres', '0,85', 'acima do'], 'Relação cintura/quadril: {x}. Ponto de corte da OMS (2008) para mulheres: 0,85. O valor está acima do ponto de corte.'),
  rcqFaltando: 'Para a relação cintura/quadril, informe a cintura e o quadril.',
  // Faixa de peso
  faixaDePeso: f(['{x}', '{y}', '{a}', '{b}', '{referência}'], 'Faixa de peso pelo IMC: de {x} a {y} kg (IMC de {a} a {b}, {referência})'),
  // Superfície corporal
  superficieCorporal: f(['{x}'], 'Superfície corporal: {x} m² (Mosteller, 1987)'),
  // Estimativas
  estimarAltura: 'Estimar altura',
  estimarPeso: 'Estimar peso',
  // N-02: a população é a de cada estimativa (POPULACAO_CHUMLEA)
  avisoChumlea: f(['{ano}', '{população}'], 'Estimativa de Chumlea ({ano}), criada com {população}, para quando não for possível medir.'),
  usarValorEstimado: 'Usar valor estimado',
  estimado: '(estimado)',
  informeMedidaDoLado: f(['{medida}', '{lado}'], 'Informe {medida} do lado {lado}.'),
  // T3-M3: o campo "Altura do joelho" da avaliação não tem lado
  informeAlturaDoJoelho: 'Informe a altura do joelho.',
  // Fase
  faseLegenda: 'Fase da vida',
  fases: { adulto: 'Adulto', idoso: 'Idoso', gestante: 'Gestante' },
  gestanteSemSexo: 'Para escolher Gestante, preencha o sexo no cadastro do paciente.',
  semCadastro: 'Para calcular, preencha o sexo e a data de nascimento no cadastro do paciente.',
  idadeGestacional: 'Idade gestacional',
  semanas: 'semanas',
  dias: 'dias',
  calcularPelaDum: 'Calcular pela data da última menstruação',
  dum: 'Data da última menstruação (não é gravada)',
  pesoPreGestacional: 'Peso antes da gestação (kg)',
  informeIdadeGestacional: 'Informe a idade gestacional.',
  idadeGestacionalFaixa: 'Idade gestacional deve estar entre 1 semana e 42 semanas e 6 dias',
  informePesoPreGestacional: 'Informe o peso antes da gestação.',
  pesoPreGestacionalFaixa: 'Peso deve estar entre 30 e 300 kg',
  // Gestação (detalhe)
  imcPreGestacional: f(['{x}', '{faixa}'], 'IMC antes da gestação: {x}. Classificação segundo a OMS (2000): {faixa}'),
  ganhoAteAgora: f(['{g}'], 'Ganho até agora: {g} kg'),
  // N-01: as faixas são de Surita et al. (2023); as curvas de Kac et al. (2021) não são recomendação de ganho (emenda da spec)
  faixaDeGanho: f(['{a}', '{b}'], 'Faixa de ganho total na gestação segundo Surita et al. (2023): de {a} a {b} kg'),
  imcGestante: 'O IMC atual não é classificado na gestação.',
  // Observação
  observacaoRotulo: 'Observação (opcional)',
  observacaoAjuda: 'Não escreva aqui o que já está nos campos. Até 2.000 caracteres.',
  observacaoFaixa: 'A observação tem no máximo 2.000 caracteres.',
  // Lista
  colunas: {
    data: 'Data',
    fase: 'Fase',
    peso: 'Peso',
    altura: 'Altura',
    imc: 'IMC',
    percGordura: '% de gordura',
    metodo: 'Método',
    fotos: 'Fotos',
    acoes: 'Ações',
  },
  abrir: 'Abrir',
  excluir: 'Excluir',
  abrirAvaliacao: f(['{dd/mm/aaaa}'], 'Abrir a avaliação de {dd/mm/aaaa}'),
  excluirAvaliacaoDe: f(['{dd/mm/aaaa}'], 'Excluir a avaliação de {dd/mm/aaaa}'),
  // Detalhe
  editar: 'Editar',
  versoesAnteriores: 'Versões anteriores',
  excluirAvaliacao: 'Excluir avaliação',
  voltar: 'Voltar para Antropometria',
  tituloMedidas: 'Medidas',
  tituloComposicao: 'Composição corporal',
  tituloFerramentas: 'Ferramentas',
  tituloFotosEAnexos: 'Fotos e anexos',
  tituloObservacao: 'Observação',
  // Edição
  justificativaRotulo: 'Justificativa da alteração',
  justificativaAjuda: 'Fica nas versões anteriores. Só a equipe vê.',
  salvarAlteracoes: 'Salvar alterações',
  alterada: 'Avaliação alterada. A versão anterior foi guardada.',
  recalculado: f(['{n}'], 'O % de gordura foi recalculado com a versão {n} das fórmulas.'),
  justificativaFaixa: 'Informe por que a avaliação foi alterada (de 5 a 500 caracteres).',
  nadaAlterado: 'Nada foi alterado.',
  alteradaPorOutro: 'Esta avaliação foi alterada por outra pessoa ou em outra aba. Abra de novo para ver a versão atual.',
  // Versões anteriores
  versaoLinha: f(['{n}', '{dd/mm/aaaa hh:mm}', '{quem}'], 'Versão {n} · {dd/mm/aaaa hh:mm} · {quem}'),
  justificativa: f(['{texto}'], 'Justificativa: {texto}'),
  mudanca: f(['{campo}', '{antes}', '{depois}'], '{campo}: {antes} → {depois}'),
  semVersoes: 'Esta avaliação ainda não foi alterada.',
  // Fotos e anexos
  incluirFoto: 'Incluir foto',
  incluirAnexo: 'Incluir anexo',
  posicaoLegenda: 'Posição',
  posicoes: { frente: 'Frente', direita: 'Lado direito', esquerda: 'Lado esquerdo', costas: 'Costas', livre: 'Livre' },
  concordancia: 'O paciente concordou com as fotos desta avaliação.',
  enquadre: 'Enquadre só o corpo. Evite o rosto, salvo se for necessário para a avaliação.',
  linhaFoto: f(['{posição}', '{tamanho}', '{dd/mm/aaaa}'], 'Foto — {posição} · {tamanho} · incluída em {dd/mm/aaaa}'),
  linhaAnexo: f(['PDF', '{tamanho}', '{dd/mm/aaaa}'], 'Anexo · PDF · {tamanho} · incluído em {dd/mm/aaaa}'),
  linhaLaudo: f(['{tipo}', '{tamanho}', '{dd/mm/aaaa}'], 'Laudo do equipamento · {tipo} · {tamanho} · incluído em {dd/mm/aaaa}'),
  verFotos: 'Ver fotos',
  totalArquivos: f(['{x}'], 'Total: {x} de 8 MB'),
  semArquivos: 'Nenhuma foto ou anexo.',
  // Fotos e anexos: sucesso
  fotoIncluida: 'Foto incluída.',
  anexoIncluido: 'Anexo incluído.',
  laudoAnexado: 'Laudo anexado.',
  fotoExcluida: 'Foto excluída.',
  anexoExcluido: 'Anexo excluído.',
  avaliacaoExcluida: 'Avaliação excluída.',
  // Fotos e anexos: erros (a da cota é a de salvarArquivo)
  confirmeConcordancia: 'Confirme que o paciente concordou com as fotos.',
  escolhaPosicao: 'Escolha a posição da foto.',
  posicaoOcupada: 'Esta avaliação já tem uma foto nesta posição. Exclua a foto antes de incluir outra.',
  fotoTipo: 'Envie uma foto em JPEG ou PNG.',
  anexoTipo: 'Envie o anexo em PDF, JPEG ou PNG.',
  anexosNoMaximo: 'Esta avaliação já tem 5 anexos.',
  passariaDe8Mb: 'Os arquivos desta avaliação passariam de 8 MB. Exclua um arquivo ou envie um menor.',
  passaDe15Mb: 'O arquivo passa de 15 MB.',
  imagemIlegivel: 'Não foi possível ler a imagem. Envie outra foto.',
  // Confirmações
  confirmarExcluirFoto: 'Excluir esta foto? Não é possível desfazer.',
  confirmarExcluirAnexo: 'Excluir este anexo? Não é possível desfazer.',
  confirmarExcluirAvaliacao: 'Excluir esta avaliação? As fotos e os anexos dela também serão excluídos. Não é possível desfazer.',
  // Comparar fotos
  compararFotos: 'Comparar fotos',
  primeiraAvaliacao: 'Primeira avaliação',
  segundaAvaliacao: 'Segunda avaliação',
  comparar: 'Comparar',
  soNaTela: 'As fotos aparecem só nesta tela. O sistema não oferece download, impressão nem compartilhamento da comparação.',
  naoImprime: 'As fotos não são impressas por esta tela.',
  expira: 'As imagens expiram depois de 5 minutos. Recarregue a página para vê-las de novo.',
  opcaoComparar: f(['{dd/mm/aaaa}', '{fase}', '{método}'], '{dd/mm/aaaa} · {fase} · {método}'),
  duasDiferentes: 'Escolha duas avaliações diferentes.',
  semFotosNaPosicao: 'Nenhuma avaliação com fotos nesta posição.',
  // Evolução (os grupos de séries são os de `secoes`)
  seriesLegenda: 'Séries',
  seriesDeGordura: { dobras: '% de gordura — dobras', bioimpedancia: '% de gordura — bioimpedância', weltman: '% de gordura — Weltman' },
  faseFiltro: 'Fase',
  todas: 'Todas',
  fasesDiferentes: 'Fases diferentes',
  marcas: { gestante: 'Gestante', estimado: 'estimado' },
  colunaObservacao: 'Observação',
  semAvaliacaoDaFase: 'Nenhuma avaliação desta fase.',
  serieComUmRegistro: 'Esta série tem só um registro.',
};

/** Plano 21 (T4): textos do serviço sem modelo na §6.2 (o erro de campo forjado e os nomes de campo das versões). */
const DO_SERVICO: Record<string, Esperado> = {
  formulario: 'Formulário inválido.',
  camposDaVersao: { protocolo: 'Protocolo', densidade: 'Densidade', pesoEstimado: 'Peso estimado', alturaEstimada: 'Altura estimada', versaoFormulas: 'Versão das fórmulas' },
  // Plano 21 (T5): os textos das telas sem modelo na §6.2 (rótulos de hoje do formulário, títulos das subrotas da §4.1)
  tela: {
    novaAvaliacao: 'Nova avaliação',
    avaliacoes: 'Avaliações',
    semAvaliacoes: 'Nenhuma avaliação registrada.',
    legendaDaLista: 'Avaliações antropométricas, da mais recente para a mais antiga',
    dataDaAvaliacao: 'Data da avaliação',
    pesoKg: 'Peso (kg)',
    alturaCm: 'Altura (cm)',
    emCm: 'Valores em centímetros.',
    emMm: 'Valores em milímetros.',
    imc: f(['{x}'], 'IMC: {x}'),
    imcFaltando: 'IMC: informe peso e altura',
    percGordura: f(['{x}'], '% de gordura: {x}'),
    percGorduraSemMedidas: '% de gordura: informe peso e altura',
    protocolo: 'Protocolo',
    dobras: 'Dobras cutâneas (mm)',
    atalhos: 'Atalhos das circunferências',
    abrirPerfil: 'Abrir o Perfil do paciente',
    ligadaAoAtendimento: 'Esta avaliação fica ligada ao atendimento.',
    salvarAvaliacao: 'Salvar avaliação',
    salva: 'Avaliação salva.',
    tituloDetalhe: f(['{dd/mm/aaaa}'], 'Avaliação de {dd/mm/aaaa}'),
    tituloEdicao: f(['{dd/mm/aaaa}'], 'Editar a avaliação de {dd/mm/aaaa}'),
    tituloVersoes: f(['{dd/mm/aaaa}'], 'Versões anteriores da avaliação de {dd/mm/aaaa}'),
    metodoCurto: { dobras: 'dobras', bioimpedancia: 'bioimpedância', weltman: 'Weltman' },
    comMetodo: f(['{x}', '{método}'], '{x} ({método})'),
    semFerramentas: 'Nenhuma ferramenta disponível.',
    alturaEstimada: f(['{x}'], 'Altura estimada: {x} cm'),
    pesoEstimado: f(['{x}'], 'Peso estimado: {x} kg'),
    medidasDoPeso: 'Medidas do lado esquerdo para estimar o peso',
    medida: 'Medida',
    semCircunferencias: 'Nenhuma circunferência registrada.',
    densidade: f(['{x}'], 'Densidade: {x}'),
    idadeGestacionalValor: f([20, 3], '20 semanas e 3 dias'),
    antes: 'Antes',
    depois: 'Depois',
  },
  // Plano 21 (T6): fotos e anexos — os textos sem modelo na §6.2
  arquivos: {
    tituloFotos: f(['{dd/mm/aaaa}'], 'Fotos da avaliação de {dd/mm/aaaa}'),
    altFoto: f(['frente', '{dd/mm/aaaa}'], 'Foto de frente, avaliação de {dd/mm/aaaa}'),
    legendaFoto: f(['{dd/mm/aaaa}', 'Adulto'], '{dd/mm/aaaa} · Adulto'),
    jaTemFoto: f(['Frente'], 'Frente (já tem foto)'),
    arquivoFoto: 'Foto (JPEG ou PNG)',
    arquivoAnexo: 'Arquivo (PDF, JPEG ou PNG)',
    enviar: 'Enviar',
    enviando: 'Enviando…',
    cancelar: 'Cancelar',
    muitosEnvios: 'Muitos envios ao mesmo tempo. Tente de novo em instantes.',
    falhaNoEnvio: 'Não foi possível enviar o arquivo. Tente de novo.',
    escolhaArquivo: 'Escolha o arquivo.',
    naoEncontrada: 'Avaliação não encontrada.',
    voltarParaAvaliacao: 'Voltar para a avaliação',
    voltarParaEvolucao: 'Voltar para a Evolução',
    semFotos: 'Nenhuma foto nesta avaliação.',
    semFotoNaPosicao: 'Sem foto nesta posição.',
    abrirAnexo: f([2], 'Abrir o anexo 2'),
    excluirAnexo: f([2], 'Excluir o anexo 2'),
    abrirLaudo: 'Abrir o laudo do equipamento',
    excluirLaudo: 'Excluir o laudo do equipamento',
    excluirFoto: f(['frente'], 'Excluir a foto de frente'),
    contagem: f([2, 1], '2 fotos, 1 anexo'),
  },
  // Plano 21 (T7): a Evolução — os textos sem modelo na §6.2
  evolucao: {
    fasesDaLinha: f(['Gestante', 'Adulto'], 'Gestante e Adulto'),
    filtrar: 'Filtrar',
    semDiferenca: 'Nenhuma medida tem dois registros para comparar.',
  },
};

/** Chama as funções com os argumentos de `e` e devolve a mesma forma, para comparar com `toEqual`. */
function materializar(valor: unknown, e: Esperado): unknown {
  if (typeof e === 'string') return valor;
  if ('args' in e && 'texto' in e && Array.isArray(e.args)) {
    expect(typeof valor).toBe('function');
    return (valor as (...a: unknown[]) => string)(...e.args);
  }
  const obj = valor as Record<string, unknown>;
  return Object.fromEntries(Object.keys(obj).map((k) => [k, materializar(obj[k], (e as Record<string, Esperado>)[k] ?? '')]));
}
function plano(e: Esperado): unknown {
  if (typeof e === 'string') return e;
  if ('args' in e && 'texto' in e && Array.isArray(e.args)) return e.texto;
  return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, plano(v as Esperado)]));
}

/** Todos os textos de MSG_ANTROPO, com as funções chamadas pelos argumentos de exemplo. */
function todosOsTextos(): string[] {
  const esperado = { ...DE_HOJE, ...DA_SPEC, ...DO_SERVICO };
  const saida: string[] = [];
  const percorrer = (v: unknown) => {
    if (typeof v === 'string') saida.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(percorrer);
  };
  for (const k of Object.keys(MSG_ANTROPO)) percorrer(materializar(MSG_ANTROPO[k as keyof typeof MSG_ANTROPO], esperado[k] ?? ''));
  return saida;
}

/** As saídas das ferramentas com parâmetros de exemplo (todas as referências ligadas). */
async function saidasDasFerramentas(): Promise<string[]> {
  const ids = Object.keys(REFERENCIAS) as IdFerramenta[];
  const lista = Object.values(REFERENCIAS);
  const saida: string[] = [];
  const rodar = () => {
    for (const imc of [16, 20, 23, 26, 28, 32, 37, 45]) for (const fase of ['adulto', 'idoso'] as const) saida.push(classificarImc(imc, fase)?.texto ?? '');
    for (const [c, q, s] of [
      [88, 100, 'F'],
      [80, 100, 'F'],
      [85, 100, 'F'],
      [95, 100, 'M'],
      [85, 100, 'M'],
      [90, 100, 'M'],
      [88, null, 'F'],
    ] as const) {
      const r = rcq(c, q, s);
      if (r) saida.push('texto' in r ? r.texto : r.faltando);
    }
    for (const fase of ['adulto', 'idoso'] as const) saida.push(faixaDePesoPeloImc(165, fase)?.texto ?? '');
    saida.push(superficieCorporal(70, 170)?.texto ?? '');
    const p = estimarPesoChumlea({ joelhoCm: 50, bracoRelaxadoCm: null, panturrilhaCm: 33, subescapularMm: 15, idade: 72, sexo: 'F' });
    if (p && !p.ok) saida.push(p.erro);
    const semJoelho = estimarPesoChumlea({ joelhoCm: null, bracoRelaxadoCm: 28, panturrilhaCm: 33, subescapularMm: 15, idade: 72, sexo: 'F' });
    if (semJoelho && !semJoelho.ok) saida.push(semJoelho.erro);
    for (const k of ['altura', 'peso'] as const) saida.push(MSG_ANTROPO.avisoChumlea(ANO_CHUMLEA[k], POPULACAO_CHUMLEA[k]));
    for (const pre of [45, 60, 70, 85]) {
      const g = gestacao({ idadeGestacionalDias: 150, pesoPreKg: pre, pesoAtualKg: pre + 5, alturaCm: 160 });
      saida.push(g?.textoImcPre ?? '', g?.textoGanho ?? '', g?.faixaTotal?.texto ?? '');
    }
  };
  const ligar = async (resto: IdFerramenta[]): Promise<void> => {
    const [id, ...outros] = resto;
    if (id === undefined) return rodar();
    await comItem(lista, id, { validada: true }, () => ligar(outros));
  };
  await ligar(ids);
  return saida.filter((t) => t !== '');
}

const PROIBIDOS: readonly RegExp[] = [/diagn[oó]stic/i, /peso ideal/i, /recomendad/i, /\bmeta\b/i, /use só/i];

function conferirProibidos(textos: readonly string[]) {
  for (const t of textos) {
    for (const re of PROIBIDOS) expect(t, `${re} em "${t}"`).not.toMatch(re);
    // "risco aumentado" só junto do ponto de corte, na mesma frase
    for (const frase of t.split(/(?<=\.)\s+/)) {
      if (/risco aumentado/i.test(frase)) expect(frase, frase).toMatch(/ponto de corte/i);
    }
  }
}

describe('MSG_ANTROPO (spec §6.2)', () => {
  it('as chaves são exatamente as de hoje mais as da §6.2 (e as do serviço, T4)', () => {
    expect(Object.keys(MSG_ANTROPO).sort()).toEqual(Object.keys({ ...DE_HOJE, ...DA_SPEC, ...DO_SERVICO }).sort());
  });

  it.each(Object.entries(DO_SERVICO))('texto do serviço (T4): %s', (k, e) => {
    expect(materializar(MSG_ANTROPO[k as keyof typeof MSG_ANTROPO], e)).toEqual(plano(e));
  });

  it.each(Object.entries(DE_HOJE))('texto de hoje, sem ponto final: %s', (k, e) => {
    const v = materializar(MSG_ANTROPO[k as keyof typeof MSG_ANTROPO], e);
    expect(v).toEqual(plano(e));
    expect(String(v)).not.toMatch(/\.$/);
  });

  it.each(Object.entries(DA_SPEC))('texto da §6.2: %s', (k, e) => {
    expect(materializar(MSG_ANTROPO[k as keyof typeof MSG_ANTROPO], e)).toEqual(plano(e));
  });

  it('a RCQ aceita os dois sexos e as três posições do modelo', () => {
    expect(MSG_ANTROPO.rcq('0,92', 'homens', '0,90', 'abaixo do')).toBe('Relação cintura/quadril: 0,92. Ponto de corte da OMS (2008) para homens: 0,90. O valor está abaixo do ponto de corte.');
    expect(MSG_ANTROPO.rcq('0,85', 'mulheres', '0,85', 'no')).toBe('Relação cintura/quadril: 0,85. Ponto de corte da OMS (2008) para mulheres: 0,85. O valor está no ponto de corte.');
  });
});

describe('estimativa não é conduta (C-333, RN-339)', () => {
  it('nenhum texto de MSG_ANTROPO tem diagnóstico, peso ideal, recomendado, meta, "use só" ou "risco aumentado" sozinho', () => {
    const textos = todosOsTextos();
    expect(textos.length).toBeGreaterThan(150);
    conferirProibidos(textos);
  });

  it('nem as saídas das ferramentas com parâmetros de exemplo', async () => {
    const saidas = await saidasDasFerramentas();
    expect(saidas.length).toBeGreaterThan(20);
    conferirProibidos(saidas);
  });

  it('a guarda pega o que proíbe', () => {
    expect(() => conferirProibidos(['Use só quando não for possível medir.'])).toThrow();
    expect(() => conferirProibidos(['Risco aumentado.'])).toThrow();
    expect(() => conferirProibidos(['Peso ideal: 60 kg'])).toThrow();
    expect(() => conferirProibidos(['Acima do ponto de corte: risco aumentado.'])).not.toThrow();
  });
});
