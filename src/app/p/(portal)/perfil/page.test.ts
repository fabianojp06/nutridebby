import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MSG_FINANCEIRO } from '@/modules/financeiro/constantes';

const estado = vi.hoisted(() => ({ vinculos: 2, documentos: true, lembretes: true }));
const blocoIa = vi.hoisted(() => ({ valor: null as null | { situacao: { tipo: string; em?: Date; versao?: string; faltamUsos?: string[] }; podeDecidir: boolean } }));
const blocoNutri = vi.hoisted(() => ({ valor: null as null | { situacao: string; podeDecidir: boolean; podeDesativar: boolean; temConversa: boolean }, retorno: {} as { ok?: string } }));
// o retorno da desativação (useActionState) simulado: no servidor o estado é o inicial
vi.mock('react', async (orig) => {
  const r = await orig<typeof import('react')>();
  const acoes = await import('./actions');
  return { ...r, useActionState: (acao: unknown, inicial: unknown) => [acao === acoes.desativarIaNutriAction ? blocoNutri.retorno : inicial, () => {}, false] };
});
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/env', () => ({ getEnv: () => ({ VAPID_PUBLIC_KEY: undefined }) }));
vi.mock('@/lib/paciente-session', () => ({
  requirePaciente: async () => ({
    ctx: {},
    data: { user: { email: 'marina@ex.com' } },
    vinculo: { patientId: 'p1' },
    vinculos: Array.from({ length: estado.vinculos }, (_, i) => ({ tenantId: `t${i}` })),
    tenant: { documentosLiberados: estado.documentos, fuso: 'America/Sao_Paulo' },
  }),
}));
vi.mock('@/app/p/moldura', () => ({ molduraDaSecao: async () => ({ marca: { nome: 'Consultório Debby', cor: '#1d6b5a', corNoEscuro: '#6fcfb2', logoUrl: null }, secoes: [{ href: '/p/inicio', rotulo: 'Hoje', tambem: [] }, { href: '/p/jornada', rotulo: 'Jornada', tambem: [] }, { href: '/p/plano', rotulo: 'Plano', tambem: [] }, { href: '/p/exames', rotulo: 'Exames', tambem: [] }, { href: '/p/perfil', rotulo: 'Eu', tambem: [] }], mensagens: 3 }) }));
vi.mock('@/modules/portal/perfil', () => ({ situacaoDoWhatsapp: async () => ({ ativo: false }) }));
vi.mock('@/modules/ia/autorizacao', () => ({ blocoIaDoApp: async () => blocoIa.valor }));
vi.mock('@/modules/ia/nutri-paciente/estado', () => ({ blocoIaNutriDoApp: async () => blocoNutri.valor }));
// Plano 17 (Tarefa 6, revisão T6-01): a seção Lembretes com algum lembrete ligado pela equipe (temLembretesNaTela) — também
// quando o paciente desligou todos; temLembretes (ligado pelas duas partes) é do cartão de Hoje e não decide nada aqui
vi.mock('@/modules/lembretes/paciente', () => ({ temLembretesNaTela: async () => estado.lembretes, temLembretes: async () => false }));
vi.mock('./actions', () => ({ meusDadosAction: async () => ({}), exclusaoAction: async () => ({}), whatsappAction: async () => ({}), retirarIaAction: async () => ({}), desativarIaNutriAction: async () => ({}), autorizarAniversarioAction: async () => ({}), retirarAniversarioAction: async () => ({}) }));
// Plano 23 (T10, US-414): o bloco do aniversário — nulo por padrão (sem data de nascimento: sem bloco), para os testes de antes não mudarem
const aniv = vi.hoisted(() => ({ valor: null as null | { situacao: 'autorizado' | 'nao_autorizado' | 'menor'; autorizadoEm: Date | null } }));
vi.mock('@/modules/agenda/aniversarios', () => ({ aniversarioNoApp: async () => aniv.valor }));
// Plano 28 (SP-D41): o link da opinião em "Eu" pela situação sem auditRead (situacaoDoPortal); a regra do link é a do módulo
const opiniao = vi.hoisted(() => ({ temOpiniao: false, motivo: 'desligado' as string | null, falhar: false }));
vi.mock('@/modules/site/opinioes', async (orig) => ({
  ...(await orig<typeof import('@/modules/site/opinioes')>()),
  situacaoDoPortal: async () => {
    if (opiniao.falhar) throw new Error('banco fora');
    return { ativas: opiniao.motivo !== 'desligado', noSite: false, motivo: opiniao.motivo, temOpiniao: opiniao.temOpiniao, ultimoAtendimentoEm: null };
  },
}));
// no servidor o Instalar não renderiza nada (o estado vem do navegador): o marcador deixa a posição da seção conferida
vi.mock('./instalar-no-eu', () => ({ InstalarNoEu: () => 'Instalar o app' }));
const { default: Eu } = await import('./page');
const { MSG_AUTORIZACAO } = await import('@/modules/ia/constantes');
const eu = (busca: Record<string, string> = {}) => Eu({ searchParams: Promise.resolve(busca) } as never);

describe('/p/perfil — Eu (US-197, molde D-Assuntos)', () => {
  it('na ordem da spec: conta, consultório e "Trocar de nutricionista", meus documentos, lembretes, notificações, instalar, privacidade com a RN-214, "Como usar o app" e o Sair no fim', async () => {
    blocoIa.valor = null;
    const html = renderToStaticMarkup(await eu());
    // Proposta B (PR 3): cabeçalho claro com o atalho da conversa (as 3 não lidas) e a barra de seções, com a atual marcada
    expect(html).toContain('aria-label="Mensagens, 3 não lidas"');
    expect(html).toMatch(/<nav aria-label="Seções" data-nav-inferior=""/);
    expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*href="\/p\/perfil"|<a [^>]*href="\/p\/perfil"[^>]*aria-current="page"/);
    expect(html).not.toContain('bg-faixa');
    const ordem = ['Conectado como marina@ex.com.', 'Consultório Debby', 'Trocar de nutricionista', 'Meus documentos', '>Lembretes<', 'Ver meus lembretes', 'Notificações', 'Instalar o app', 'Privacidade', 'Como usar o app', '>Sair<'];
    const corpo = html.slice(html.indexOf('<main')); // a faixa também diz o nome do consultório
    const posicoes = ordem.map((t) => corpo.indexOf(t));
    expect(posicoes.every((p) => p >= 0), String(posicoes)).toBe(true);
    expect([...posicoes].sort((a, b) => a - b)).toEqual(posicoes);
    expect(html).toContain('Algumas informações do acompanhamento podem não aparecer no app, a critério da sua nutricionista. Suas medidas, registros e documentos estão na cópia dos seus dados (Baixar meus dados).');
    expect(html).toMatch(/<a[^>]*href="\/p\/ajuda"[^>]*>Como usar o app<\/a>/);
    expect(html).not.toMatch(/peso/i); // RN-214: nenhuma tela diz que o peso está oculto
  });
  it('Plano 17 (T6-01): a seção Lembretes (h2 e o link para /p/perfil/lembretes) com temLembretesNaTela — inclusive com o único lembrete desligado pelo paciente (temLembretes falso)', async () => {
    blocoIa.valor = null;
    let html = renderToStaticMarkup(await eu());
    expect(html).toMatch(/<section aria-labelledby="eu-lembretes" class="[^"]*"><h2 id="eu-lembretes"[^>]*>Lembretes<\/h2><a[^>]*href="\/p\/perfil\/lembretes"[^>]*>Ver meus lembretes<\/a><\/section>/);
    estado.lembretes = false;
    try {
      html = renderToStaticMarkup(await eu());
      expect(html).not.toContain('eu-lembretes');
      expect(html).not.toContain('Ver meus lembretes');
    } finally {
      estado.lembretes = true;
    }
  });

  it('um vínculo só: sem "Trocar de nutricionista"; documentos não liberados: sem "Meus documentos"', async () => {
    estado.vinculos = 1;
    estado.documentos = false;
    blocoIa.valor = null;
    const html = renderToStaticMarkup(await eu());
    expect(html).not.toContain('Trocar de nutricionista');
    expect(html).not.toContain('Meus documentos');
  });

  // "Baixar meus dados" também aparece no texto da RN-214 ("…(Baixar meus dados)."): a posição conferida é a do botão
  it('US-106: o bloco "Uso de inteligência artificial (IA)" fica depois do texto da RN-214 e antes de "Baixar meus dados"; sem bloco, nada', async () => {
    blocoIa.valor = { situacao: { tipo: 'nunca' }, podeDecidir: true };
    const html = renderToStaticMarkup(await eu());
    const ordem = ['a critério da sua nutricionista', 'Uso de inteligência artificial (IA)', 'Você ainda não autorizou.', 'Ler e decidir', '>Baixar meus dados</button>'];
    const posicoes = ordem.map((t) => html.indexOf(t));
    expect(posicoes.every((p) => p >= 0), String(posicoes)).toBe(true);
    expect([...posicoes].sort((a, b) => a - b)).toEqual(posicoes);
    expect(html).toMatch(/<a[^>]*href="\/p\/perfil\/ia"[^>]*>Ler e decidir<\/a>/);
    expect(html).not.toContain('Retirar autorização'); // nunca autorizou: nada a retirar
    blocoIa.valor = null;
    expect(renderToStaticMarkup(await eu())).not.toContain('Uso de inteligência artificial');
  });

  it('US-106/US-109: autorizado → "Você autorizou em … (versão …)." e "Retirar autorização"; retirada → "Você retirou…" e "Ler e decidir"; texto novo; retorno do ?ia=', async () => {
    const em = new Date('2026-10-09T15:00:00Z');
    blocoIa.valor = { situacao: { tipo: 'vigente', em, versao: '0.1-provisorio', faltamUsos: [] }, podeDecidir: true };
    let html = renderToStaticMarkup(await eu({ ia: 'autorizou' }));
    expect(html).toContain('Você autorizou em 09/10/2026 (versão 0.1-provisorio).');
    expect(html).toContain('Retirar autorização');
    expect(html).not.toContain('Ler e decidir');
    expect(html).toMatch(/role="status"[^>]*>Autorização registrada\. Você pode retirar quando quiser\.</);
    // a âncora do retorno (#eu-ia, actions.ts e ia/page.tsx) e a região focável (o foco vai para ela ao voltar: anunciada e na vista)
    expect(html).toMatch(/<h3 id="eu-ia"[^>]*>Uso de inteligência artificial \(IA\)<\/h3>/);
    expect(html).toMatch(/<p tabindex="-1" role="status">Autorização registrada\./);
    blocoIa.valor = { situacao: { tipo: 'retirada', em }, podeDecidir: false };
    html = renderToStaticMarkup(await eu());
    expect(html).toContain('Você retirou a autorização em 09/10/2026.');
    expect(html).not.toContain('Ler e decidir'); // a IA não está ativa no consultório: nada a decidir agora
    expect(html).not.toContain('Retirar autorização');
    blocoIa.valor = { situacao: { tipo: 'retirada', em }, podeDecidir: true };
    html = renderToStaticMarkup(await eu());
    expect(html).toMatch(/<a[^>]*href="\/p\/perfil\/ia"[^>]*>Ler e decidir<\/a>/);
    blocoIa.valor = { situacao: { tipo: 'versao_antiga', em, versao: '0.0.9' }, podeDecidir: true };
    html = renderToStaticMarkup(await eu({ ia: 'agora-nao' }));
    expect(html).toContain('O texto da autorização mudou. Leia e decida de novo.');
    expect(html).toContain('Ler e decidir');
    expect(html).toContain('Retirar autorização'); // US-106: retirar sempre possível enquanto houver uma autorização dada
    expect(html).toContain('Tudo bem. Nada muda no seu atendimento.');
    // um ?ia= qualquer não vira texto na tela
    html = renderToStaticMarkup(await eu({ ia: '<b>x</b>' }));
    expect(html).not.toContain('&lt;b&gt;');
    expect(html).not.toContain('Tudo bem.');
  });

  describe('Plano 15 (§7.8, US-177, RN-182): o bloco "IA Nutri" em Eu › Privacidade', () => {
    const vigente = { situacao: 'Você autorizou em 14/10/2026.', podeDecidir: false, podeDesativar: true, temConversa: true };
    it('ao lado do bloco "Uso de inteligência artificial (IA)" e antes de "Baixar meus dados"; sem nada → sem bloco', async () => {
      blocoIa.valor = { situacao: { tipo: 'nunca' }, podeDecidir: true };
      blocoNutri.valor = vigente;
      const html = renderToStaticMarkup(await eu());
      const ordem = ['Uso de inteligência artificial (IA)', '<h3 id="eu-ia-nutri"', 'Você autorizou em 14/10/2026.', '>Baixar meus dados</button>'];
      const posicoes = ordem.map((t) => html.indexOf(t));
      expect(posicoes.every((p) => p >= 0), String(posicoes)).toBe(true);
      expect([...posicoes].sort((a, b) => a - b)).toEqual(posicoes);
      expect(html).toMatch(/<section aria-labelledby="eu-ia-nutri"[^>]*><h3 id="eu-ia-nutri"[^>]*>IA Nutri<\/h3>/);
      blocoNutri.valor = null;
      const sem = renderToStaticMarkup(await eu());
      expect(sem).not.toContain('eu-ia-nutri"');
      expect(sem).not.toContain('Desativar a IA Nutri');
    });

    it('Review Focus 5: com o paciente bloqueado (ou consultório desligado, pausa) e o consentimento vigente → "Desativar a IA Nutri e apagar as conversas" e "Ler as conversas"', async () => {
      blocoIa.valor = null;
      blocoNutri.valor = vigente;
      const html = renderToStaticMarkup(await eu());
      expect(html).toMatch(/<button[^>]*>Desativar a IA Nutri e apagar as conversas<\/button>/);
      // `?ler=1`: com o texto mudado (ou depois de desativar com a mensagem de risco guardada), a conversa abre só para ler (revisão da T12, I5)
      expect(html).toMatch(/<a[^>]*href="\/p\/plano\/ia\?ler=1"[^>]*>Ler as conversas<\/a>/);
      expect(html).not.toContain('href="/p/plano/ia/autorizar');
    });

    it('a decidir → "Ler e decidir" para a tela do consentimento, com a origem em Eu', async () => {
      blocoIa.valor = null;
      blocoNutri.valor = { situacao: 'Você ainda não autorizou a IA Nutri.', podeDecidir: true, podeDesativar: false, temConversa: false };
      const html = renderToStaticMarkup(await eu());
      expect(html).toMatch(/<a[^>]*href="\/p\/plano\/ia\/autorizar\?de=eu"[^>]*>Ler e decidir<\/a>/);
      expect(html).not.toContain('Desativar a IA Nutri');
      expect(html).not.toContain('Ler as conversas');
    });

    it('depois de desativar, com o paciente bloqueado: o bloco continua com "Você desativou em …" e a região de status (fora do bloco) com "IA Nutri desativada."', async () => {
      blocoIa.valor = null;
      blocoNutri.valor = { situacao: 'Você desativou em 15/10/2026.', podeDecidir: false, podeDesativar: false, temConversa: false };
      blocoNutri.retorno = { ok: 'IA Nutri desativada.' };
      try {
        const html = renderToStaticMarkup(await eu());
        expect(html).toContain('Você desativou em 15/10/2026.');
        expect(html).toMatch(/<\/section><p tabindex="-1" role="status">IA Nutri desativada\.<\/p>/);
        // mesmo sem o bloco, a confirmação continua na tela (a região é sempre montada)
        blocoNutri.valor = null;
        expect(renderToStaticMarkup(await eu())).toMatch(/<p tabindex="-1" role="status">IA Nutri desativada\.<\/p>/);
      } finally {
        blocoNutri.retorno = {};
      }
    });

    it('os dois botões (retirar a autorização dos exames e desativar a IA Nutri) são diferentes e os dois têm min-h-11 e borda', async () => {
      blocoIa.valor = { situacao: { tipo: 'vigente', em: new Date('2026-10-09T15:00:00Z'), versao: '1.1', faltamUsos: [] }, podeDecidir: true };
      blocoNutri.valor = vigente;
      const html = renderToStaticMarkup(await eu());
      const retirar = /<button([^>]*)>Retirar autorização<\/button>/.exec(html)?.[1];
      const desativar = /<button([^>]*)>Desativar a IA Nutri e apagar as conversas<\/button>/.exec(html)?.[1];
      for (const b of [retirar, desativar]) {
        expect(b).toMatch(/\bmin-h-11\b/);
        expect(b).toMatch(/\bborder\b/);
      }
    });
  });

  it('Plano 20 (US-307, spec §6.2): a confirmação de "Pedir a exclusão" cita os registros de pagamento das consultas', async () => {
    const { CONFIRMAR_EXCLUSAO } = await import('./privacidade');
    expect(CONFIRMAR_EXCLUSAO).toBe(
      'Pedir a exclusão? Sua nutricionista tem até 15 dias para responder. O prontuário clínico e os registros de pagamento das consultas são guardados pelo prazo legal.',
    );
    expect(CONFIRMAR_EXCLUSAO).toBe(MSG_FINANCEIRO.lgpd.confirmarExclusaoPortal);
  });

  describe('Plano 23 (T10, US-414, §6.2): "Receber mensagem de aniversário da sua nutricionista"', () => {
    const AJUDA = 'Uma mensagem por ano, por e-mail (e, se a sua nutricionista quiser, pelo WhatsApp dela), no dia do seu aniversário. Usamos seu nome, sua data de nascimento, seu e-mail e seu telefone. Você pode desligar quando quiser, aqui ou pelo link no próprio e-mail.';
    it('não autorizado: o h2, a ajuda fixa, "Não autorizado" e o botão explícito "Autorizar" (nada marcado por padrão); depois de Privacidade e antes de "Como usar o app"', async () => {
      blocoIa.valor = null;
      aniv.valor = { situacao: 'nao_autorizado', autorizadoEm: null };
      try {
        const html = renderToStaticMarkup(await eu());
        expect(html).toMatch(/<section aria-labelledby="eu-aniversario"[^>]*><h2 id="eu-aniversario"[^>]*>Receber mensagem de aniversário da sua nutricionista<\/h2>/);
        expect(html).toContain(AJUDA);
        expect(html).toContain('Não autorizado');
        // revisão final do PR 3 (I-3): a situação é região de status montada sempre (a troca de texto depois do envio é anunciada)
        expect(html).toMatch(/<p id="eu-aniversario-situacao" role="status"[^>]*>Não autorizado<\/p>/);
        expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Autorizar<\/button>/);
        expect(html).not.toMatch(/<button[^>]*(aria-)?disabled=[^>]*>Autorizar<\/button>/); // fora do envio, nada
        expect(html).not.toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
        const ordem = ['>Privacidade<', 'Receber mensagem de aniversário da sua nutricionista', 'Como usar o app'];
        const pos = ordem.map((t) => html.indexOf(t));
        expect([...pos].sort((a, b) => a - b)).toEqual(pos);
      } finally {
        aniv.valor = null;
      }
    });

    it('autorizado: "Autorizado em {dd/mm/aaaa}" no fuso do consultório e "Retirar autorização"', async () => {
      blocoIa.valor = null;
      aniv.valor = { situacao: 'autorizado', autorizadoEm: new Date('2026-11-21T01:30:00Z') }; // 20/11 às 22h30 em São Paulo
      try {
        const html = renderToStaticMarkup(await eu());
        expect(html).toContain('Autorizado em 20/11/2026');
        expect(html).toMatch(/<button[^>]*>Retirar autorização<\/button>/);
        expect(html).not.toMatch(/<button[^>]*>Autorizar<\/button>/);
      } finally {
        aniv.valor = null;
      }
    });

    it('menor de 18: "Autorizar" desabilitado, com "Menor de idade"; sem data de nascimento: sem bloco', async () => {
      blocoIa.valor = null;
      aniv.valor = { situacao: 'menor', autorizadoEm: null };
      try {
        const html = renderToStaticMarkup(await eu());
        // revisão final do PR 3 (I-3): aria-disabled (o foco fica no botão e lê "Menor de idade" pelo aria-describedby), nunca `disabled`
        expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Autorizar<\/button>/);
        expect(html).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>Autorizar<\/button>/);
        expect(html).toContain('Menor de idade');
        aniv.valor = null;
        expect(renderToStaticMarkup(await eu())).not.toContain('eu-aniversario');
      } finally {
        aniv.valor = null;
      }
    });
  });
});

describe('/p/perfil — o link da opinião (Plano 28, SP-D41, RN-578)', () => {
  const link = /<a[^>]*href="\/p\/opiniao"[^>]*>Sua opinião sobre o atendimento<\/a>/;
  it('com opinião, sempre — também com o pedido desligado ou fora da elegibilidade (o caminho para alterar, retirar e apagar)', async () => {
    blocoIa.valor = null;
    for (const motivo of [null, 'desligado', 'idade', 'sem_atendimento']) {
      Object.assign(opiniao, { temOpiniao: true, motivo });
      expect(renderToStaticMarkup(await eu()), String(motivo)).toMatch(link);
    }
  });
  it('sem opinião, só elegível com o pedido ligado; dentro do cartão do consultório, antes de "Meus documentos"', async () => {
    blocoIa.valor = null;
    estado.documentos = true;
    Object.assign(opiniao, { temOpiniao: false, motivo: null });
    const html = renderToStaticMarkup(await eu());
    expect(html).toMatch(link);
    const corpo = html.slice(html.indexOf('<main'));
    expect(corpo.indexOf('Consultório Debby')).toBeLessThan(corpo.indexOf('Sua opinião sobre o atendimento'));
    expect(corpo.indexOf('Sua opinião sobre o atendimento')).toBeLessThan(corpo.indexOf('Meus documentos'));
    for (const motivo of ['desligado', 'idade', 'sem_atendimento']) {
      Object.assign(opiniao, { temOpiniao: false, motivo });
      expect(renderToStaticMarkup(await eu()), motivo).not.toContain('/p/opiniao');
    }
    Object.assign(opiniao, { temOpiniao: false, motivo: 'desligado' });
  });
  it('interface M8 / banco M2: a falha da situação da opinião só esconde o link — "Eu" não cai', async () => {
    blocoIa.valor = null;
    Object.assign(opiniao, { temOpiniao: true, motivo: null, falhar: true });
    const html = renderToStaticMarkup(await eu());
    expect(html).not.toContain('/p/opiniao');
    expect(html).toContain('Consultório Debby');
    Object.assign(opiniao, { temOpiniao: false, motivo: 'desligado', falhar: false });
  });
});

describe('/p/perfil — Plano 21B (US-645, RN-656): a versão nova da autorização de IA', () => {
  const vigente = (faltamUsos: string[]) => ({ situacao: { tipo: 'vigente', em: new Date('2026-10-09T15:00:00Z'), versao: '1.1', faltamUsos }, podeDecidir: true });

  it('sem uso a mais (hoje, a liberada false): nenhuma frase de "versão nova" nem de "relatório da balança" e nenhum "Ver a versão nova"', async () => {
    blocoIa.valor = vigente([]);
    const h = renderToStaticMarkup(await eu());
    expect(h).toContain('Você autorizou em');
    expect(h).not.toContain(MSG_AUTORIZACAO.versaoNovaApp);
    expect(h).not.toContain(MSG_AUTORIZACAO.verVersaoNova);
    expect(h).not.toContain('relatório da balança');
    expect(h).toContain('Retirar autorização');
    blocoIa.valor = null;
  });

  it('com faltamUsos: o que já autorizou, a frase da versão nova, "Ver a versão nova" e "Retirar autorização"', async () => {
    blocoIa.valor = vigente(['leitura_bioimpedancia']);
    const h = renderToStaticMarkup(await eu());
    expect(h).toContain('Você autorizou em');
    expect(h).toContain(MSG_AUTORIZACAO.versaoNovaApp);
    expect(h).toContain(`>${MSG_AUTORIZACAO.verVersaoNova}</a>`);
    expect(h).toContain('href="/p/perfil/ia"');
    expect(h).toContain('Retirar autorização');
    blocoIa.valor = null;
  });
});
