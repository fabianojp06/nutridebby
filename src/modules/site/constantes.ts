/**
 * Plano 28 (spec §4.2, §6.2): constantes e textos do site profissional. Puro e sem import de servidor (o editor é cliente).
 * `ESTILOS_DO_SITE` repete a lista do schema (`src/db/schema/site.ts`), que o cliente não importa; `site.test.ts` confere
 * que as duas são iguais.
 */
export const ESTILOS_DO_SITE = ['claro', 'verde', 'areia'] as const;
export type EstiloDoSite = (typeof ESTILOS_DO_SITE)[number];
export const ROTULO_DO_ESTILO: Readonly<Record<EstiloDoSite, string>> = { claro: 'Claro', verde: 'Verde', areia: 'Areia' };

/** RN-562, RN-563, RN-564, RN-568. Os tamanhos contam por code point, como o `char_length` do banco. */
export const LIMITES_DO_SITE = {
  chamada: 80,
  apresentacao: 1500,
  itens: 8,
  area: { min: 2, max: 60 },
  formacao: { min: 2, max: 120 },
  link: 200,
} as const;
export const FOTO_MAX_BYTES = 10 * 1024 * 1024;
export const FOTO_LADO_MAX = 800;

/** Versão do texto da autorização de publicar a opinião (SP-D67; usada pelas tarefas das opiniões). */
export const AUTORIZACAO_OPINIAO_VERSAO = 'opiniao-publicar-1.0';

/** Marca do nome profissional nos textos versionados da autorização (trocada na tela por `textoDaAutorizacao`). */
const NOME = '{nome profissional}';

/**
 * Plano 28 (RN-576, SP-D67; normas, I2): o texto de cada versão da autorização de publicar a opinião, no molde de
 * `TERMO_PACIENTE_TEXTOS` (`src/modules/pacientes/termo-paciente-textos.ts`): a linha de `opinioes` guarda só a versão, e
 * o mapa prova o que quem autorizou leu. **Uma versão nunca sai do mapa nem muda de texto**: texto novo = versão nova
 * (e `AUTORIZACAO_OPINIAO_VERSAO` passa a ela). A tela mostra o texto da versão vigente e o envio grava essa versão.
 *
 * 1.0 (I3 da revisão de normas, 24/11/2026): o texto da spec §6.2 sem a promessa "ninguém vê seus dados de saúde" — o
 * comentário aparece como foi escrito, e quem conhece a pessoa pode reconhecê-la. Revisão de normas da T7 (I-1 e M-1,
 * 24/11/2026, ainda dentro da 1.0, que nunca foi à produção): o 1º parágrafo não contradiz mais a média (RN-582: a nota
 * entra nela com ou sem autorização), o 4º diz o que retirar e apagar fazem, e a resposta não presume o gênero.
 * **Textos provisórios; redação final do advogado pendente (pacote E-09)**: a mudança dele vira a versão 1.1
 * (`docs/operacao/site-opinioes.md`).
 */
export const AUTORIZACAO_OPINIAO_TEXTOS: Readonly<Record<string, { data: string; paragrafos: readonly string[] }>> = {
  'opiniao-publicar-1.0': {
    data: '2026-11-24',
    paragrafos: [
      'Esta é uma autorização à parte do termo do app: sem ela, sua nota e seu comentário não aparecem no site; a nota só pode entrar na média, sem seu nome.',
      `Sua nota e seu comentário podem aparecer no site profissional de ${NOME}, que é público e pode aparecer em buscadores como o Google, com o nome que você escolher abaixo, o mês da opinião e a resposta de ${NOME}, se houver, só se ${NOME} decidir publicar.`,
      'O site mostra o nome que você escolher, nunca o nome completo nem o seu contato. O que você escrever aparece como está: não escreva informações de saúde. Quem conhece você pode reconhecer a sua opinião.',
      'Você pode retirar a autorização ou apagar a opinião quando quiser, aqui no app; o que alguém já tiver copiado do site fica fora do nosso alcance. Retirar a autorização tira a opinião do site, mas a nota continua na média; apagar a opinião tira as duas.',
    ],
  },
};

/** "1.0" de `opiniao-publicar-1.0` (o rótulo "Versão 1.0 · {data}", normas M-2). */
export const numeroDaVersao = (versao: string): string => versao.replace(/^opiniao-publicar-/, '');

/** "Versão 1.0 · 24/11/2026" (normas M-2): a versão e a data do texto, junto dele; `null` para versão fora do mapa. */
export function rotuloDaVersao(versao: string): string | null {
  const t = AUTORIZACAO_OPINIAO_TEXTOS[versao];
  if (!t) return null;
  const [a, m, d] = t.data.split('-');
  return MSG_OPINIAO_PACIENTE.versaoDoTexto(numeroDaVersao(versao), `${d}/${m}/${a}`);
}

/** Os parágrafos da autorização de uma versão, com o nome profissional; `null` para versão fora do mapa. */
export function textoDaAutorizacao(versao: string, nomeProfissional: string): string[] | null {
  const t = AUTORIZACAO_OPINIAO_TEXTOS[versao];
  return t ? t.paragrafos.map((p) => p.replaceAll(NOME, nomeProfissional)) : null;
}

/** RN-575: os limites da opinião, contados por code point (como o `char_length` do banco). */
export const COMENTARIO_OPINIAO_MAX = 600;
export const NOTAS_DA_OPINIAO = [1, 2, 3, 4, 5] as const;
export const ROTULO_DA_NOTA: Readonly<Record<(typeof NOTAS_DA_OPINIAO)[number], string>> = { 1: 'Muito ruim', 2: 'Ruim', 3: 'Regular', 4: 'Bom', 5: 'Muito bom' };
/** RN-578: o convite no mural vale nos 14 dias depois do último atendimento (fora da `JANELA_MURAL_DIAS`). */
export const JANELA_CONVITE_OPINIAO_DIAS = 14;

/**
 * Os textos exatos da spec §6.2 ("Portal: opinião", "Portal: mural e Eu"). `{nome profissional}` = `nome_profissional`,
 * ou `nome_exibicao` quando faltar.
 */
export const MSG_OPINIAO_PACIENTE = {
  titulo: 'Sua opinião sobre o atendimento',
  suaNota: 'Sua nota',
  nota: (n: number, rotulo: string) => `${n} de 5 — ${rotulo}`,
  fraseDaMedia: (nome: string) => `Sua nota pode entrar na média de notas mostrada no site de ${nome}, sem seu nome, se houver 5 notas ou mais.`,
  comentario: 'Comentário (opcional)',
  comentarioAjuda: 'Se quiser que vá para o site, não escreva informações de saúde nem resultados, como peso ou exames.',
  contador: (n: number) => `${n} de ${COMENTARIO_OPINIAO_MAX}`,
  avisoDeResultado:
    'Para ir ao site, a opinião não pode falar de resultados, exames, medidas, composição corporal ou diagnósticos (regra do Código de Ética do nutricionista). Você pode enviar assim mesmo: ela fica só para a sua nutricionista.',
  autorizo: (nome: string) => `Autorizo publicar minha opinião no site de ${nome}`,
  mostrarComo: 'Mostrar como',
  anonimo: 'Paciente (sem nome)',
  enviar: 'Enviar opinião',
  salvarAlteracoes: 'Salvar alterações',
  retirar: 'Retirar autorização de publicar',
  confirmarRetirar: 'Retirar a autorização? Sua opinião sai do site, mas a nota continua na média, sem seu nome.',
  apagar: 'Apagar minha opinião',
  confirmarApagar: 'Apagar sua opinião? A nota e o comentário saem do site e da média.',
  enviada: 'Obrigado. Sua opinião foi enviada para a sua nutricionista.',
  alteradaNoSite: 'Opinião alterada. Ela sai do site até a nutricionista ler de novo.',
  alterada: 'Opinião alterada.',
  retirada: 'Pronto. Sua opinião não aparece mais no site.',
  apagada: 'Opinião apagada.',
  respostaDe: (nome: string) => `Resposta de ${nome}`,
  // erros
  escolhaNota: 'Escolha uma nota de 1 a 5.',
  maximo: `Use no máximo ${COMENTARIO_OPINIAO_MAX} caracteres.`,
  falhou: 'Não foi possível enviar sua opinião. Tente de novo.',
  textoMudou: 'O texto da autorização mudou. Leia de novo antes de enviar.',
  // elegibilidade
  semAtendimento: 'Você poderá dar sua opinião depois do seu primeiro atendimento.',
  idade: 'A opinião é só para pacientes maiores de 18 anos com a data de nascimento no cadastro.',
  naoAbertas: 'As opiniões não estão abertas neste consultório.',
  // situação
  enviadaEm: (data: string) => `Enviada em ${data}`,
  noSite: 'No site',
  aindaNaoNoSite: 'Ainda não está no site. Sua nutricionista decide se publica.',
  // mural e Eu
  convite: 'Você pode contar como foi seu atendimento.',
  darOpiniao: 'Dar minha opinião',
  agoraNao: 'Agora não',
  linkEu: 'Sua opinião sobre o atendimento',
  // fora da §6.2 (para a Debby): a segunda opinião enviada por outra aba (uma por paciente e consultório, RN-574)
  jaTemOpiniao: 'Você já deu sua opinião. Abra esta página de novo para ver ou alterar.',
  // provisórios, para a Debby (revisões da T7, 24/11/2026; §6.2)
  /** Normas M-2: junto do texto da autorização. */
  versaoDoTexto: (versao: string, data: string) => `Versão ${versao} · ${data}`,
  /** Normas I-3 / interface M2: a autorização de pé é de uma versão anterior do texto (a caixa nasce desmarcada e ela continua valendo). */
  autorizacaoAnterior: (rotulo: string) => `Você autorizou com o texto anterior (${rotulo}), e essa autorização continua valendo. Se quiser autorizar com o texto acima, marque a caixa.`,
  /** Normas M-3: antes do envio, para todos. */
  vistaPelaNutri: (nome: string) => `${nome} vê sua nota e seu comentário junto com o seu nome.`,
  /** Interface M4: o botão durante o envio. */
  enviando: 'Enviando…',
  /** Interface I5: a falha de cada ação, no lugar da mensagem do envio. */
  falhouRetirar: 'Não foi possível retirar a autorização. Tente de novo.',
  falhouApagar: 'Não foi possível apagar sua opinião. Tente de novo.',
  /** Normas I-2 (LGPD, art. 8º, § 5º): com o termo do app pendente, a tela do termo leva à opinião (retirar e apagar). */
  linkNoTermo: 'Sua opinião',
  termoPendente: 'Para enviar ou alterar sua opinião, aceite antes o termo do app. Retirar a autorização e apagar a opinião você pode agora.',
  voltarAoTermo: 'Voltar ao termo',
} as const;

/** A tela da opinião no portal e a visão mínima com o termo do app pendente (normas I-2 da T7: só a opinião, "Retirar" e "Apagar"). */
export const TELA_DA_OPINIAO = '/p/opiniao';
export const TELA_TERMO_PENDENTE = '/p/termo/opiniao';

/** O retorno das ações do portal (`?ok=`), lista fechada (a página descarta qualquer outro valor). */
export const RETORNOS_DA_OPINIAO = ['enviada', 'alterada', 'alterada-no-site', 'retirada', 'apagada'] as const;
export type RetornoDaOpiniao = (typeof RETORNOS_DA_OPINIAO)[number];
export const MSG_DO_RETORNO: Readonly<Record<RetornoDaOpiniao, string>> = {
  enviada: MSG_OPINIAO_PACIENTE.enviada,
  alterada: MSG_OPINIAO_PACIENTE.alterada,
  'alterada-no-site': MSG_OPINIAO_PACIENTE.alteradaNoSite,
  retirada: MSG_OPINIAO_PACIENTE.retirada,
  apagada: MSG_OPINIAO_PACIENTE.apagada,
};

export type CampoDeRede = 'linkInstagram' | 'linkFacebook' | 'linkTiktok' | 'linkYoutube' | 'linkLinkedin' | 'linkSite';
export type Rede = { campo: CampoDeRede; rotulo: string; exemplo: string; hosts: readonly string[] | null };

/** RN-564: a rede e os hosts aceitos (`null` = "Outro site": qualquer host, menos o do NutriDebby). Na ordem da tela. */
export const REDES: readonly Rede[] = [
  { campo: 'linkInstagram', rotulo: 'Instagram', exemplo: 'https://www.instagram.com/…', hosts: ['instagram.com', 'www.instagram.com'] },
  { campo: 'linkFacebook', rotulo: 'Facebook', exemplo: 'https://www.facebook.com/…', hosts: ['facebook.com', 'www.facebook.com'] },
  { campo: 'linkTiktok', rotulo: 'TikTok', exemplo: 'https://www.tiktok.com/@…', hosts: ['tiktok.com', 'www.tiktok.com'] },
  { campo: 'linkYoutube', rotulo: 'YouTube', exemplo: 'https://www.youtube.com/…', hosts: ['youtube.com', 'www.youtube.com', 'youtu.be'] },
  { campo: 'linkLinkedin', rotulo: 'LinkedIn', exemplo: 'https://www.linkedin.com/in/…', hosts: ['linkedin.com', 'www.linkedin.com'] },
  { campo: 'linkSite', rotulo: 'Outro site', exemplo: 'https://…', hosts: null },
];

/** Os textos exatos da spec §6.2 ("Site: tela", "Site: seções do editor", "Site: mensagens", "Hub", "Abas"). */
export const MSG_SITE = {
  cartaoHub: { titulo: 'Site profissional', texto: 'Sua página com apresentação, foto e opiniões de pacientes.' },
  abas: { site: 'Site profissional', opinioes: 'Opiniões', opinioesComNovas: (n: number) => `Opiniões (${n})`, rotulo: 'Seções do site profissional' },
  titulo: 'Site profissional',
  publicadoEm: (data: string) => `Publicado em ${data}`,
  naoPublicado: 'Não publicado',
  naoPublicadoComAgendamento: (slug: string) => `Seu site ainda não está publicado. O endereço /n/${slug} mostra só a página de agendamento.`,
  naoPublicadoSemAgendamento: (slug: string) => `Seu site ainda não está publicado. O endereço /n/${slug} mostra que o agendamento pela internet está desligado.`,
  endereco: 'Endereço:',
  copiarEndereco: 'Copiar endereço',
  enderecoCopiado: 'Endereço copiado.',
  copiaFalhou: 'Não foi possível copiar. Selecione o endereço acima.',
  verPrevia: 'Ver prévia',
  verPreviaNovaAba: 'Ver prévia (abre em nova aba)',
  previaMostraSalvo: 'A prévia mostra o que está salvo.',
  publicar: 'Publicar site',
  tirarDoAr: 'Tirar do ar',
  salvar: 'Salvar',
  // seções do editor
  secaoApresentacao: 'Apresentação',
  chamada: 'Chamada',
  chamadaAjuda: 'Uma frase curta, como “Nutricionista clínica e esportiva”. Use “especialista” só com o título registrado no CRN.',
  apresentacao: 'Apresentação',
  // provisório, para a Debby (pedido da orquestradora em 24/11/2026; Res. CFN 599, art. 57, e 856, art. 68, III): preço,
  // promoção e sorteio juntos com a promessa de resultado
  apresentacaoAjuda: 'Conte quem você é e como atende. Não prometa resultado nem divulgue preço, promoção ou sorteio.',
  secaoAreas: 'Áreas de atuação',
  areasAjuda:
    'Escreva as áreas em que você atende. Para se apresentar como “especialista”, é preciso ter o título de especialista registrado no CRN. Pós-graduação vai em “Formação”.',
  acrescentarArea: 'Acrescentar área',
  secaoFormacao: 'Formação',
  formacaoAjuda: 'Escreva como está no certificado, por exemplo “Pós-graduação em Nutrição Esportiva”.',
  acrescentarFormacao: 'Acrescentar formação',
  subir: (item: string) => `Subir: ${item}`,
  descer: (item: string) => `Descer: ${item}`,
  remover: (item: string) => `Remover: ${item}`,
  movido: (n: number, total: number) => `Movido para a posição ${n} de ${total}.`,
  secaoContatos: 'Contatos e redes',
  mostrarEmail: 'Mostrar o e-mail',
  mostrarTelefone: 'Mostrar o telefone',
  mostrarWhatsapp: 'Mostrar o botão do WhatsApp',
  contatosDoPerfil: 'O e-mail e o telefone vêm de Perfil e marca.',
  // RN-572 (Fase B): a seção "Onde atendo" do editor e a chave dela
  secaoOnde: 'Onde atendo',
  mostrarLocais: 'Mostrar onde atendo',
  ondeAjuda: 'Mostra os locais que aceitam agendamento pelo paciente. O endereço só aparece nos locais em que você marcou “Mostrar o endereço”.',
  secaoAparencia: 'Aparência',
  estilo: 'Estilo do site',
  foto: 'Foto',
  enviarFoto: 'Enviar foto',
  trocarFoto: 'Trocar foto',
  removerFoto: 'Remover foto',
  enviando: 'Enviando…',
  fotoAjuda: 'Use uma foto sua. Não use foto de paciente nem imagem de antes e depois.',
  fotoAlt: (nome: string) => `Foto de ${nome}`,
  secaoPublicacao: 'Publicação',
  // §6.2 ("Site: tela"): o nome da região do topo (situação, endereço e botões), distinto do h2 "Publicação" do editor;
  // é também o título do passo `site-situacao` do guia
  secaoSituacao: 'Situação do site',
  indexavel: 'Deixar o Google encontrar este site',
  // mensagens
  salvo: 'Site salvo.',
  salvoNoAr: 'Site salvo. As mudanças já aparecem no site.',
  publicado: 'Site publicado.',
  retirado: 'Site tirado do ar.',
  fotoAtualizada: 'Foto atualizada.',
  fotoRemovida: 'Foto removida.',
  confirmarTirarDoAr: 'Tirar o site do ar? O endereço volta a mostrar só a página de agendamento.',
  confirmarRemoverFoto: 'Remover a foto do site?',
  publicarSemPerfil: 'Para publicar, informe o CRN e o nome profissional em Perfil e marca.',
  perfilIncompleto: 'Seu site saiu do ar porque o CRN ou o nome profissional foi apagado do Perfil.',
  maximoCaracteres: (n: number) => `Use no máximo ${n} caracteres.`,
  entreCaracteres: (n: number) => `Escreva de 2 a ${n} caracteres.`,
  maximoItens: 'No máximo 8 itens.',
  itemRepetido: 'Este item já está na lista.',
  linkDaRede: (rede: string, exemplo: string) => `Informe um endereço do ${rede} (${exemplo}).`,
  linkHttps: 'Informe um link que comece com https://',
  fotoTipo: 'Envie uma foto em JPG ou PNG. No iPhone, em Ajustes › Câmera › Formatos, escolha “Mais compatível”.',
  fotoGrande: 'A foto pode ter até 10 MB.',
  fotoRede: 'Não foi possível enviar a foto. Tente de novo.',
  fotoRemoverFalhou: 'Não foi possível remover a foto. Tente de novo.',
  fotoEscolha: 'Escolha uma foto para enviar.',
  informeTelefone: 'Informe o telefone em Perfil e marca.',
  resultado: (trechos: readonly string[]) =>
    `O Código de Ética do nutricionista não permite prometer ou garantir resultado nem divulgar resultado de pacientes. Revise: ${trechos.map((t) => `“${t}”`).join(', ')}.`,
  // "Outro site" com o endereço do próprio NutriDebby (RN-564)
  linkDoNutriDebby: 'Esse é o endereço do NutriDebby. Informe o endereço de outro site.',
  // §6.2 ("Site: tela"): o resumo de erros no topo do formulário (§7.1), cada link com o campo na frente; e o link para o Perfil
  revise: 'Revise os campos abaixo:',
  /** Cada link do resumo começa pelo campo ("Chamada: …", "Áreas de atuação, item 2: …"): mensagens iguais não se confundem. */
  erroNoResumo: (campo: string, msg: string) => `${campo}: ${msg}`,
  itemDaLista: (lista: string, n: number) => `${lista}, item ${n}`,
  perfilEMarca: 'Perfil e marca',
  // fora da §6.2: o rótulo de cada campo das listas ("Área 2", "Formação 1") e a dica da caixa sem JS (RN-563)
  itemArea: 'Área',
  itemFormacao: 'Formação',
  umPorLinha: 'Um item por linha.',
} as const;

/** O retorno das ações (`?ok=`), lista fechada (a página descarta qualquer outro valor). */
export const RETORNOS_DO_SITE = ['salvo', 'publicado', 'retirado'] as const;
export type RetornoDoSite = (typeof RETORNOS_DO_SITE)[number];

/** Os textos exatos da spec §6.2 ("Site público" e "Prévia") e da RN-571 (título da página). */
export const MSG_SITE_PUBLICO = {
  titulo: (nome: string) => `${nome} · Nutricionista`,
  nutricionista: 'Nutricionista',
  nutricionistaCrn: (crn: string) => `Nutricionista · ${crn}`,
  escolherHorario: 'Escolher um horário',
  entrar: 'Entrar (já sou paciente)',
  sobre: 'Sobre',
  areas: 'Áreas de atuação',
  formacao: 'Formação',
  ondeAtendo: 'Onde atendo',
  /** SP-D74: o local online, sem cidade nem endereço. */
  localOnline: (nome: string) => `${nome} · Online`,
  agendar: 'Agendar consulta',
  contato: 'Contato',
  whatsapp: 'Conversar no WhatsApp',
  /** Provisório, para a Debby (pedido da orquestradora em 24/11/2026): junto do link, ligado a ele por `aria-describedby`. */
  whatsappAviso: 'Não envie informações de saúde por aqui.',
  /** Nome acessível dos links das redes ("Instagram de {nome profissional} (abre em nova aba)"). */
  rede: (rede: string, nome: string) => `${rede} de ${nome} (abre em nova aba)`,
  rodape: (nome: string, crn: string) => `${nome} · Nutricionista · ${crn}`,
  criadoCom: 'Página criada com o NutriDebby.',
  // opiniões (US-569, §6.2 "Site público"; o aviso vai ao pacote do advogado, E-09)
  opinioes: 'Opiniões de pacientes',
  opinioesResumo: (media: string, n: number) => `${media} de 5 · ${n === 1 ? '1 opinião' : `${n} opiniões`}`,
  opiniaoNota: (n: number) => `${n} de 5`,
  respostaDe: (nome: string) => `Resposta de ${nome}`,
  opinioesAviso:
    'Opiniões de pacientes, publicadas com a autorização de cada um. A média considera todas as notas dos últimos 24 meses, publicadas ou não. Não são promessa de resultado: cada pessoa responde de um jeito ao acompanhamento.',
  // prévia (US-562)
  previaFaixa: 'Prévia: só você vê esta página.',
  voltarAoEditor: 'Voltar ao editor',
  previaFormulario: 'Aqui aparece o formulário de agendamento. Na prévia ele não funciona.',
} as const;

/** O filtro da lista das opiniões no painel (`?situacao=`), lista fechada; `nova` é o padrão (US-567). */
export const FILTROS_DAS_OPINIOES = ['nova', 'publicada', 'nao_publicada', 'todas'] as const;
export type FiltroDasOpinioes = (typeof FILTROS_DAS_OPINIOES)[number];
export const OPINIOES_POR_PAGINA = 50;
/** RN-582: a janela da média do painel, em meses. */
export const MESES_DA_MEDIA = 24;

/** O retorno das ações da tela das opiniões (`?ok=`), lista fechada. */
export const RETORNOS_DAS_OPINIOES = ['config', 'publicada', 'nao-publicada', 'resposta', 'resposta-apagada', 'apagada-a-pedido'] as const;
export type RetornoDasOpinioes = (typeof RETORNOS_DAS_OPINIOES)[number];

/** Os textos exatos da spec §6.2 ("Opiniões: tela" e "Opiniões: chaves"). */
export const MSG_OPINIOES = {
  titulo: 'Opiniões dos pacientes',
  filtros: { nova: 'Novas', publicada: 'Publicadas', nao_publicada: 'Não publicadas', todas: 'Todas' } as Readonly<Record<FiltroDasOpinioes, string>>,
  rotuloFiltros: 'Filtrar as opiniões',
  media: (m: string, n: number) => `Média: ${m} de 5 · ${n === 1 ? '1 opinião' : `${n} opiniões`} nos últimos 24 meses`,
  semMedia: 'Média: — · nenhuma opinião nos últimos 24 meses',
  total: (n: number) => `Total desde o início: ${n}`,
  distribuicao: (k: number, n: number) => `${k} de 5: ${n === 1 ? '1 opinião' : `${n} opiniões`}`,
  noSite: 'No site: a média aparece com 5 opiniões ou mais e conta todas as notas, publicadas ou não.',
  vazioDesligado: 'O pedido de opinião está desligado. Ligue acima para seus pacientes poderem opinar.',
  vazio: 'Nenhuma opinião por aqui.',
  vazioNovas: 'Nenhuma opinião nova.',
  nota: (n: number) => `${n} de 5`,
  apareceComo: (nome: string) => `Aparece como: ${nome}`,
  autorizou: 'Autorizou publicar',
  naoAutorizou: 'Não autorizou publicar',
  selos: { nova: 'Nova', publicada: 'No site', nao_publicada: 'Não publicada' } as Readonly<Record<'nova' | 'publicada' | 'nao_publicada', string>>,
  foraDoSiteMenor: 'Fora do site: paciente com menos de 18 anos',
  foraDoSiteSemData: 'Fora do site: falta a data de nascimento',
  sinalDeResultado: 'Fala de resultado, exame, medida, composição corporal ou diagnóstico. Não pode ir para o site.',
  semAutorizacao: 'O paciente não autorizou publicar.',
  publicar: 'Publicar no site',
  naoPublicar: 'Não publicar',
  responder: 'Responder',
  editarResposta: 'Editar resposta',
  apagarResposta: 'Apagar resposta',
  confirmarApagarResposta: 'Apagar a resposta? Ela sai do site e do app do paciente.',
  salvarResposta: 'Salvar resposta',
  respostaDeNutri: 'Sua resposta',
  rotuloDaResposta: 'Resposta',
  ajudaDaResposta: 'A resposta aparece no site junto da opinião publicada e no app do paciente. Não fale de saúde, de resultado nem do tratamento dele.',
  avisoTermoDeSaude: 'Sua resposta cita um termo de saúde: confira se não expõe o paciente.',
  respostaComSinal: 'O Código de Ética do nutricionista não permite prometer ou garantir resultado nem divulgar resultado de pacientes. Revise: ',
  respostaComNome: (nomeNoSite: string) => `Sua resposta cita o nome do paciente. No site, a opinião aparece como “${nomeNoSite}”: tire o nome para não identificar a pessoa.`,
  respostaComNomeAnonimo: 'Sua resposta cita o nome do paciente, que pediu para aparecer sem nome. Tire o nome para responder.',
  respostaMuitoLonga: 'Use no máximo 600 caracteres.',
  abrirFicha: 'Abrir ficha',
  publicada: 'Opinião publicada.',
  publicadaForaDoSite: 'Ela só aparece no site com o site publicado e “Mostrar opiniões no site” ligada.',
  naoPublicada: 'Opinião marcada como não publicada.',
  respostaSalva: 'Resposta salva.',
  respostaApagada: 'Resposta apagada.',
  mudou: 'Esta opinião mudou.',
  atualizarLista: 'Atualizar a lista',
  falhou: 'Não foi possível concluir. Tente de novo.',
  mostrarMais: 'Mostrar mais',
  // chaves (no topo da tela)
  config: {
    titulo: 'Configurações',
    pedir: 'Pedir a opinião dos pacientes no app',
    explicacao: 'Seus pacientes atendidos, maiores de idade e com o app, podem dar uma nota de 1 a 5 e um comentário. Só vai para o site o que o paciente autorizar e você aprovar.',
    noSite: 'Mostrar opiniões no site',
    aviso:
      'Antes de ligar: o Código de Ética proíbe divulgar resultado de paciente (peso, medidas, exames, composição corporal, fotos), mesmo com autorização, e prometer ou garantir resultado. Ele não fala de forma expressa de opinião ou depoimento de paciente; essa dúvida foi levada ao Conselho Regional de Nutricionistas (CRN). O NutriDebby bloqueia o texto com sinal de resultado, mas a decisão de publicar cada opinião e a responsabilidade pelo que vai ao site são suas.',
    liAviso: 'Li o aviso',
    salvar: 'Salvar configuração',
    salva: 'Configuração salva.',
    marqueLiAviso: 'Marque “Li o aviso” para mostrar as opiniões no site.',
  },
  // apagar a pedido do titular sem acesso ao portal (RN-580, T9a)
  apagarAPedido: {
    botao: 'Apagar a pedido do paciente',
    pergunta: 'Apagar a opinião a pedido do paciente?',
    canal: 'Como o paciente pediu?',
    canais: { whatsapp: 'WhatsApp', email: 'E-mail', telefone: 'Telefone', presencial: 'Presencialmente', outro: 'Outro canal' } as Readonly<Record<string, string>>,
    confirmar: 'Apagar a opinião',
    apagada: 'Opinião apagada a pedido do paciente.',
    explicacao: 'O paciente não entra mais no app, então ele não pode apagar sozinho. A opinião e a nota saem do painel e da média.',
  },
  inicio: {
    titulo: 'Opiniões novas',
    contagem: (n: number) => (n === 1 ? '1 opinião para ler' : `${n} opiniões para ler`),
    ver: 'Ver opiniões',
  },
} as const;

/** Os canais do pedido do titular (RN-580): a lista fechada da função `app_opiniao_apagar_a_pedido` (nunca texto livre, regra 3). */
export const CANAIS_DO_PEDIDO = ['whatsapp', 'email', 'telefone', 'presencial', 'outro'] as const;
export type CanalDoPedido = (typeof CANAIS_DO_PEDIDO)[number];
