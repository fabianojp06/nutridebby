import { ESCOPOS } from '@/modules/google-agenda/constantes';
import { formatarData } from '@/modules/pacientes/datas';
import { EMAIL_PRIVACIDADE } from './privacidade';

/**
 * As duas páginas públicas, sem login: `/privacidade` (Política de Privacidade) e `/termos` (Termos de Uso). São a vitrine
 * dos textos que o sistema já tem (Termo de Uso e Privacidade do paciente 1.0, DPA 1.1, Termo de sigilo da equipe 1.0) e
 * não criam nenhuma regra nova: cada fato daqui existe em `termo-paciente-textos.ts`, em `dpa.ts` ou no código da
 * integração (`google-agenda`). Quem muda um destes textos confere se estes ainda dizem o mesmo (`textos-publicos.test.ts`
 * trava os dados que podem ficar para trás: a operadora, o e-mail, o escopo do Google e a lista de empresas).
 *
 * O Google exige, para publicar o app OAuth "Em produção", uma política de privacidade pública que diga que dados do Google
 * o app acessa, para que, como guarda e com quem divide, mais a frase do Uso Limitado (seção do Google Agenda). Texto 1.0,
 * sem a revisão do advogado (decisão do dono de 07/12/2026), como o DPA 1.0 e o termo do paciente 1.0; mudar o texto sobe a
 * versão e a data.
 */
export type SecaoLegal = { titulo: string; paragrafos: readonly string[] };
export type PaginaLegal = { titulo: string; versao: string; data: string; introducao: readonly string[]; secoes: readonly SecaoLegal[] };

export const OPERADORA_NOME = 'WEB SMART SISTEMAS+13 LTDA';
export const OPERADORA_CNPJ = '66.657.250/0001-07';
export const TEXTOS_PUBLICOS_VERSAO = '1.0';
export const TEXTOS_PUBLICOS_DATA = '2026-12-15';

/** A frase de Uso Limitado que a Política de Dados do Usuário dos Serviços de API do Google pede, em português. */
export const FRASE_USO_LIMITADO =
  'O uso e a transferência, a qualquer outro aplicativo, das informações recebidas das APIs do Google pelo NutriDebby seguem a Política de Dados do Usuário dos Serviços de API do Google (Google API Services User Data Policy), inclusive os requisitos de Uso Limitado (Limited Use): https://developers.google.com/terms/api-services-user-data-policy.';

const ROTULO_DA_VERSAO = `Versão ${TEXTOS_PUBLICOS_VERSAO}, de ${formatarData(TEXTOS_PUBLICOS_DATA)}.`;

export const POLITICA_DE_PRIVACIDADE: PaginaLegal = {
  titulo: 'Política de Privacidade do NutriDebby',
  versao: TEXTOS_PUBLICOS_VERSAO,
  data: TEXTOS_PUBLICOS_DATA,
  introducao: [
    'Esta política explica como o NutriDebby, plataforma de gestão de consultórios de nutrição, trata dados pessoais. Ela vale para nutricionistas, equipes de recepção, pacientes e pessoas que pedem uma consulta pela página pública de um consultório.',
    'Ela complementa dois textos que cada pessoa aceita dentro do sistema: o Termo de Uso e Privacidade do paciente (no app) e o contrato de tratamento de dados (DPA) da nutricionista (no painel).',
  ],
  secoes: [
    {
      titulo: '1. Quem é quem',
      paragrafos: [
        'A responsável pelos dados do atendimento é a nutricionista que atende você (a controladora: quem decide como os dados são usados). O NutriDebby é a plataforma que ela usa, mantida por ' +
          `${OPERADORA_NOME}, CNPJ ${OPERADORA_CNPJ} (a operadora). A operadora trata os dados do atendimento só em nome da nutricionista e segundo as instruções dela.`,
        'A conta de acesso à plataforma (e-mail, senha e registros de uso do app e do painel) é da operadora, que responde por ela.',
        `Para falar com a operadora sobre privacidade, escreva para ${EMAIL_PRIVACIDADE}.`,
      ],
    },
    {
      titulo: '2. Quais dados são tratados',
      paragrafos: [
        'Nutricionistas e equipe: nome, e-mail, número do CRN, dados do consultório, dados da verificação em duas etapas, e o IP e o navegador de cada sessão e de cada aceite.',
        'Pacientes: cadastro, anamnese (as perguntas da primeira consulta), medidas, exames, plano alimentar, orientações, diário com fotos e comentários, mensagens, documentos como receitas e pareceres nutricionais, agenda e registros de pagamento feitos pela nutricionista. Dados de saúde são dados pessoais sensíveis, e recebem proteção reforçada.',
        'Quem pede uma consulta pela página pública: nome, e-mail, telefone (opcional) e o IP do aparelho.',
        'O app registra os dias em que foi aberto e guarda esse registro por 400 dias. O NutriDebby é só para maiores de 18 anos.',
      ],
    },
    {
      titulo: '3. Para que os dados são usados',
      paragrafos: [
        'Os dados são usados para o acompanhamento nutricional e para o funcionamento da plataforma: prontuário, agenda, lembretes, app do paciente, página de agendamento, documentos assinados, conteúdos e as funções que a nutricionista ativar.',
        'Os dados não são vendidos, não são usados para publicidade nem para oferecer ou divulgar produtos, e não são usados para treinar inteligência artificial. A inteligência artificial só funciona com as autorizações próprias, pedidas em outras telas.',
        'O prontuário existe porque a nutricionista precisa registrar e guardar o atendimento, para cuidar da saúde do paciente e cumprir as normas da profissão (LGPD, art. 11, II, "a" e "f"). Os recursos opcionais, como notificações no aparelho, lembretes por WhatsApp e inteligência artificial, dependem de autorização, que pode ser retirada quando quiser, sem custo.',
      ],
    },
    {
      titulo: '4. Com quem os dados passam',
      paragrafos: [
        'Para funcionar, a plataforma usa outras empresas: Hostinger (servidor, banco de dados e arquivos, no Brasil), Resend (envio de e-mails), Cloudflare (verificação anti-robô), Backblaze (cópia de segurança, criptografada antes de sair do servidor, sem que a Backblaze tenha a chave para abri-la) e os serviços de notificação dos navegadores (Google, Apple, Mozilla e Microsoft), que só entregam o aviso protegido ao aparelho.',
        'Quando a nutricionista ativa o recurso, mais duas: o WhatsApp (Meta), para as mensagens que saem do número do consultório e só vão a pacientes que autorizaram; e o Google Agenda, descrito na seção 6.',
        'Resend, Cloudflare, Backblaze e os serviços de notificação têm sede nos Estados Unidos, e a cópia de segurança fica fora do Brasil. Por isso alguns dados podem ser enviados para fora do Brasil, com as garantias que a LGPD exige (art. 33 e Res. CD/ANPD 19/2024).',
        'Fora dessas empresas, os dados só saem da plataforma por ordem de autoridade, quando a lei obriga, ou por pedido do próprio titular (por exemplo, a cópia dos dados).',
      ],
    },
    {
      titulo: '5. Segurança',
      paragrafos: [
        'Os dados ficam separados por consultório, com senhas guardadas com hash forte, verificação em duas etapas (obrigatória para o administrador da plataforma e pedida à nutricionista ao assinar documentos), sessões com tempo limite, conexão segura (HTTPS) e cópia de segurança diária do banco, criptografada e guardada fora do servidor.',
        'Toda abertura ou alteração de dado de saúde fica registrada, com data, hora e IP. Nenhum sistema é livre de falhas. Se houver um incidente de segurança que possa trazer risco ou dano relevante, a operadora avisa a nutricionista em até 24 horas depois de saber, e a comunicação à ANPD e aos titulares segue a lei.',
      ],
    },
    {
      titulo: '6. Integração com o Google Agenda (dados do Google)',
      paragrafos: [
        'Esta integração é opcional. Só funciona depois que a nutricionista clica em "Conectar com o Google", em Configurações > Google Agenda, e autoriza o acesso na tela do Google.',
        `O que o NutriDebby acessa: o e-mail e o identificador da conta Google que conectou (permissões "${ESCOPOS[0]}" e "${ESCOPOS[1]}") e a permissão de criar e manter uma agenda própria do NutriDebby na conta dela ("${ESCOPOS[2]}"). Com essa permissão, o NutriDebby só enxerga a agenda "NutriDebby — Consultas", que ele mesmo criou. Ele não lê, não altera e não apaga as outras agendas nem os outros eventos da conta Google.`,
        'O que o NutriDebby envia ao Google: os horários das consultas e dos bloqueios (dos últimos 30 dias até um ano à frente), com o tipo da consulta, o nome e o endereço do local e um link para a consulta no NutriDebby. O nome do paciente (só o primeiro nome e a inicial do sobrenome) só vai se a nutricionista ligar essa opção; por padrão, não vai. Nenhum dado de saúde é enviado: anamnese, medidas, exames, plano alimentar, diário e documentos ficam só no NutriDebby.',
        'Para que usamos: só para mostrar, na agenda Google da nutricionista, as consultas marcadas no NutriDebby. O envio é em um sentido: o que for mudado no Google não volta para o NutriDebby.',
        'O que guardamos e como: o e-mail da conta Google conectada, o identificador da agenda e a lista dos eventos enviados. A chave que renova o acesso (refresh token) fica guardada criptografada, e o acesso de curta duração fica só na memória do servidor. Nenhum dos dois vai para logs nem para mensagens de erro.',
        'Com quem dividimos: com ninguém. Os dados recebidos do Google não são vendidos, não são repassados a terceiros, não são usados para publicidade e não são usados para treinar inteligência artificial. A equipe técnica da operadora só os acessa para manutenção, suporte e segurança, ou por obrigação legal.',
        FRASE_USO_LIMITADO,
        'Como encerrar: em Configurações > Google Agenda, o botão "Desconectar" apaga a agenda "NutriDebby — Consultas" do Google, revoga a permissão e apaga do NutriDebby a chave guardada e a lista de eventos enviados. Também é possível retirar o acesso a qualquer momento em https://myaccount.google.com/permissions; nesse caso o NutriDebby deixa de enviar horários, e a nutricionista pode desconectar pela tela para apagar o que ficou guardado.',
      ],
    },
    {
      titulo: '7. Por quanto tempo os dados ficam',
      paragrafos: [
        'O prontuário fica guardado pelo prazo das normas do CFN. Quando um pedido de exclusão é atendido, ele fica bloqueado (guardado, sem uso) por 20 anos, contados do bloqueio; depois, os anexos são apagados e o cadastro, os aceites, os documentos e os registros de pagamento são anonimizados.',
        'Algumas coisas saem logo no pedido de exclusão: as fotos do diário, os exames enviados pelo app que ainda não foram aceitos, a autorização do WhatsApp, as notificações no aparelho, as marcas de acesso ao app e as conversas com a IA Nutri. O pedido de consulta pela página pública que não for confirmado com o código enviado por e-mail é apagado depois de 24 horas.',
        'Ao fim do contrato, a nutricionista tem 30 dias para baixar os dados. Depois, a operadora elimina os dados do servidor, e as cópias de segurança saem no ciclo de substituição, em até 6 meses. Fica só o que a lei obriga a guardar, como a prova dos aceites.',
      ],
    },
    {
      titulo: '8. Seus direitos',
      paragrafos: [
        'Você pode, sem custo: saber se seus dados são tratados; receber uma cópia; corrigir dados; pedir anonimização, bloqueio ou exclusão; saber com quem os dados são compartilhados; se opor a um uso que descumpra a lei; e retirar as autorizações que deu.',
        `O paciente faz o pedido no app, em Eu > Privacidade, ou falando com a nutricionista, que responde em até 15 dias. Quem preferir pode escrever para ${EMAIL_PRIVACIDADE}: a operadora repassa o pedido à nutricionista sem demora e apoia a resposta.`,
      ],
    },
    {
      titulo: '9. Cookies',
      paragrafos: [
        'O NutriDebby usa só os cookies necessários (pequenos arquivos que o navegador guarda): o do login, o do consultório escolhido e o do link de documento. Não há propaganda nem ferramentas de outras empresas para medir o uso.',
        'Para abrir sem internet, o app guarda no aparelho uma cópia do plano alimentar, que sai quando o paciente toca em Sair. Em aparelho de outra pessoa, saia sempre.',
      ],
    },
    {
      titulo: '10. Mudanças nesta política',
      paragrafos: [
        'Quando esta política mudar, a versão e a data abaixo mudam também. Mudanças nos textos que exigem aceite (o termo do paciente e o DPA) pedem novo aceite dentro do sistema.',
        ROTULO_DA_VERSAO,
      ],
    },
  ],
};

export const TERMOS_DE_USO: PaginaLegal = {
  titulo: 'Termos de Uso do NutriDebby',
  versao: TEXTOS_PUBLICOS_VERSAO,
  data: TEXTOS_PUBLICOS_DATA,
  introducao: [
    `O NutriDebby é uma plataforma de gestão de consultórios de nutrição, mantida por ${OPERADORA_NOME}, CNPJ ${OPERADORA_CNPJ} (a operadora). Estes termos valem para quem usa o site e o app: nutricionistas, equipes de recepção e pacientes.`,
    'Cada pessoa também aceita, dentro do sistema, o texto do seu papel: o contrato de tratamento de dados (DPA), a nutricionista; o termo de confidencialidade da equipe, a recepção; e o Termo de Uso e Privacidade, o paciente.',
  ],
  secoes: [
    {
      titulo: '1. O que o NutriDebby é e o que não é',
      paragrafos: [
        'O NutriDebby oferece ferramentas ao consultório: prontuário, agenda, plano alimentar, app do paciente, conteúdos, documentos, financeiro do consultório e as funções que a nutricionista ativar.',
        'O NutriDebby não presta atendimento nutricional nem substitui o julgamento profissional. O atendimento, o plano alimentar, as orientações e qualquer conteúdo clínico são da nutricionista, que responde por eles perante o paciente e o conselho profissional.',
      ],
    },
    {
      titulo: '2. Quem pode usar',
      paragrafos: [
        'Nutricionistas, com conta própria; pessoas da equipe de recepção convidadas pela nutricionista; e pacientes convidados pela nutricionista ou que pedem uma consulta pela página pública do consultório. O uso do app é só para maiores de 18 anos.',
      ],
    },
    {
      titulo: '3. Conta e acesso',
      paragrafos: [
        'Informe dados verdadeiros e mantenha-os atualizados. A senha é pessoal e não deve ser dividida. Onde a verificação em duas etapas for exigida, ela precisa ficar ativa.',
        'Avise a nutricionista, ou a operadora, assim que suspeitar de senha descoberta, aparelho perdido ou acesso de outra pessoa à conta.',
      ],
    },
    {
      titulo: '4. Os dados e quem responde por eles',
      paragrafos: [
        'A nutricionista é a controladora dos dados do atendimento, e a operadora trata esses dados só em nome dela e segundo as instruções dela, nos termos do DPA e da LGPD. Como os dados são tratados está na Política de Privacidade.',
        'A operadora não vende os dados, não os usa para publicidade e não os usa para treinar inteligência artificial. A nutricionista também não pode usar dados de pacientes tratados na plataforma, inclusive exportações, para divulgar ou vender produtos.',
      ],
    },
    {
      titulo: '5. Uso permitido e proibido',
      paragrafos: [
        'Use o NutriDebby só para a finalidade dele: gerir o consultório e acompanhar pacientes. É proibido acessar dados de outro consultório, tentar burlar a segurança, sobrecarregar o serviço de propósito, enviar conteúdo ilegal ou que prejudique outras pessoas, copiar ou repassar dados de pacientes fora do que a tarefa exige, e usar a conta de outra pessoa.',
      ],
    },
    {
      titulo: '6. Inteligência artificial e integrações',
      paragrafos: [
        'Os recursos de inteligência artificial são opcionais, têm autorização própria e servem de apoio: a decisão é sempre da nutricionista. As integrações com outros serviços, como o WhatsApp e o Google Agenda, também são opcionais e dependem de a nutricionista ativá-las. Cada serviço de terceiros tem as próprias regras, e o que o NutriDebby faz com esses dados está na Política de Privacidade.',
      ],
    },
    {
      titulo: '7. Disponibilidade e mudanças no serviço',
      paragrafos: [
        'O serviço pode ficar indisponível por manutenção ou por falhas, e a operadora avisa quando for possível. Os recursos podem mudar com o tempo. Mudança relevante nestes termos gera versão nova, e o sistema pede novo aceite quando a lei ou o texto exigirem.',
      ],
    },
    {
      titulo: '8. Propriedade',
      paragrafos: [
        'A plataforma, o nome e a marca NutriDebby são da operadora. O prontuário, os planos, os conteúdos e a marca do consultório (como o logotipo) continuam sendo da nutricionista e, nos dados pessoais, dos pacientes, como a lei determina.',
      ],
    },
    {
      titulo: '9. Encerramento',
      paragrafos: [
        'A nutricionista pode encerrar a conta. Ao fim do contrato, ela tem 30 dias para baixar os dados do consultório, e depois a operadora elimina os dados do servidor, como descreve a Política de Privacidade. A guarda do prontuário pelo prazo das normas do CFN continua sendo dever da nutricionista.',
        'A operadora pode suspender um acesso que descumpra estes termos ou a lei, ou que ponha a segurança em risco.',
      ],
    },
    {
      titulo: '10. Responsabilidade e lei aplicável',
      paragrafos: [
        'Cada parte responde pelos danos que causar, nos termos da LGPD e das demais leis. Nada nestes termos limita os direitos dos titulares de dados. Estes termos seguem as leis do Brasil.',
      ],
    },
    {
      titulo: '11. Contato e versão',
      paragrafos: [
        `Dúvidas sobre estes termos ou sobre privacidade: ${EMAIL_PRIVACIDADE}.`,
        ROTULO_DA_VERSAO,
      ],
    },
  ],
};
