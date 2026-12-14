import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MinhaOpiniao } from '@/modules/site/opinioes';

/**
 * Plano 28 (US-565, US-566, RN-574 a RN-581, §7.4): /p/opiniao — os estados desenhados (formulário, enviada com e sem
 * resposta, não elegível pelos três motivos, opiniões não abertas), com os textos da spec §6.2.
 */
const estado = vi.hoisted(() => ({ caminho: '', dados: null as unknown }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/paciente-session', () => ({
  requirePaciente: async (caminho: string) => {
    estado.caminho = caminho;
    return { ctx: {}, vinculo: { patientId: 'p1' }, tenant: { fuso: 'America/Sao_Paulo' }, data: { user: { id: 'u1' } } };
  },
}));
vi.mock('@/modules/site/opinioes', async (orig) => ({ ...(await orig<typeof import('@/modules/site/opinioes')>()), minhaOpiniao: async () => estado.dados }));
vi.mock('./actions', () => ({ enviarOpiniaoAction: async () => ({}), alterarOpiniaoAction: async () => ({}), retirarAutorizacaoAction: async () => ({}), apagarOpiniaoAction: async () => ({}) }));
// o retorno só aparece no cliente, depois de uma ação desta página (interface I1/M6): aqui, as props que a página passa
vi.mock('./opiniao-form', async (orig) => ({
  ...(await orig<typeof import('./opiniao-form')>()),
  RetornoNaTela: ({ texto, marca }: { texto: string; marca: string }) => createElement('p', { 'data-retorno': texto, 'data-marca': marca }),
}));
const { default: OpiniaoPage } = await import('./page');
const { RetornoNaTela } = await vi.importActual<typeof import('./opiniao-form')>('./opiniao-form');
const { AUTORIZACAO_OPINIAO_TEXTOS, MSG_OPINIAO_PACIENTE: MSG } = await import('@/modules/site/constantes');

const BASE: MinhaOpiniao = { ativas: true, noSite: true, motivo: null, temOpiniao: false, ultimoAtendimentoEm: null, nomeProfissional: 'Debby Silva', nomeComIniciais: 'Ana S.', opiniao: null };
const ENVIADA: NonNullable<MinhaOpiniao['opiniao']> = {
  nota: 4,
  comentario: 'Atendimento atencioso.',
  autorizacaoVersao: 'opiniao-publicar-1.0',
  mostrarComo: 'iniciais',
  nomeNoSite: 'Ana S.',
  situacao: 'nova',
  enviadaEm: new Date('2026-11-20T15:00:00Z'),
  resposta: null,
};
const pagina = async (dados: MinhaOpiniao, ok?: string, t?: string) => {
  estado.dados = dados;
  return renderToStaticMarkup(await OpiniaoPage({ searchParams: Promise.resolve({ ...(ok ? { ok } : {}), ...(t ? { t } : {}) }) } as never));
};
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('/p/opiniao (US-565, §7.4)', () => {
  beforeEach(() => {
    estado.dados = null;
  });

  it('tela de detalhe de "Eu": requirePaciente da rota, o h1 da spec e "Voltar para Eu"', async () => {
    const h = await pagina(BASE);
    expect(estado.caminho).toBe('/p/opiniao');
    expect(h).toMatch(/<h1[^>]*>Sua opinião sobre o atendimento<\/h1>/);
    expect(h).toContain('Voltar para Eu');
  });

  it('formulário com o site mostrando opiniões: nota em cinco rádios (44 px), a frase da média logo abaixo, o comentário com o contador, a autorização ANTES da caixa e "Mostrar como" controlado pela caixa', async () => {
    const h = await pagina(BASE);
    expect(h).toMatch(/<legend[^>]*>Sua nota<\/legend>/);
    for (const r of ['1 de 5 — Muito ruim', '2 de 5 — Ruim', '3 de 5 — Regular', '4 de 5 — Bom', '5 de 5 — Muito bom']) expect(h).toContain(r);
    const radios = h.match(/<input[^>]*name="nota"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(5);
    for (const r of radios) expect(r).toContain('type="radio"');
    const rotulos = h.match(/<label class="[^"]*"><input[^>]*name="nota"/g) ?? [];
    expect(rotulos).toHaveLength(5);
    for (const l of rotulos) expect(l).toMatch(/\bmin-h-11\b/);
    const frase = 'Sua nota pode entrar na média de notas mostrada no site de Debby Silva, sem seu nome, se houver 5 notas ou mais.';
    expect(texto(h)).toContain(frase);
    expect(h.indexOf('</fieldset>')).toBeLessThan(h.indexOf(frase)); // logo abaixo da nota
    expect(h).toMatch(/<label for="comentario"[^>]*>Comentário \(opcional\)<\/label>/);
    expect(h).toContain('Se quiser que vá para o site, não escreva informações de saúde nem resultados, como peso ou exames.');
    expect(h).toContain('0 de 600');
    const area = /<textarea[^>]*>/.exec(h)?.[0] ?? '';
    expect(area).not.toMatch(/maxlength/i); // nada é cortado em silêncio
    expect(area).toContain('aria-describedby="comentario-ajuda comentario-contador"');
    // o aviso de resultado: role="status" sempre montado, vazio sem sinal
    expect(h).toMatch(/<p role="status" class="text-sm"><\/p>/);
    // a autorização: texto da versão vigente antes da caixa, ligado por aria-describedby
    const caixa = /<input[^>]*name="autorizar"[^>]*>/.exec(h)?.[0] ?? '';
    expect(caixa).toContain('type="checkbox"');
    expect(caixa).toContain('aria-describedby="autorizacao-texto"');
    expect(caixa).toContain('aria-expanded="false"');
    expect(caixa).toContain('aria-controls="mostrar-como"');
    expect(caixa).not.toContain('checked'); // desmarcada por padrão
    expect(h.indexOf('id="autorizacao-texto"')).toBeLessThan(h.indexOf(caixa));
    expect(texto(h)).toContain('Esta é uma autorização à parte do termo do app: sem ela, sua nota e seu comentário não aparecem no site');
    // normas M-2: a versão e a data junto do texto, dentro da descrição da caixa
    expect(h).toMatch(/id="autorizacao-texto"[\s\S]*Versão 1\.0 · 24\/11\/2026[\s\S]*name="autorizar"/);
    // normas M-3: antes do envio, quem vê a nota e o comentário com o nome
    expect(texto(h)).toContain('Debby Silva vê sua nota e seu comentário junto com o seu nome.');
    expect(h.indexOf('vê sua nota e seu comentário')).toBeLessThan(h.indexOf('>Enviar opinião<'));
    // no envio não há `manter` (não há autorização a manter)
    expect(h).not.toContain('name="manter"');
    expect(texto(h)).toContain('O site mostra o nome que você escolher, nunca o nome completo nem o seu contato.');
    expect(texto(h)).toContain('Autorizo publicar minha opinião no site de Debby Silva');
    expect(h).toContain('<input type="hidden" name="versao" value="opiniao-publicar-1.0"/>');
    // "Mostrar como": região escondida até marcar a caixa; "Paciente (sem nome)" marcado (D2) e "Ana S."
    expect(h).toMatch(/<fieldset id="mostrar-como" hidden=""/);
    const anonimo = /<input[^>]*value="anonimo"[^>]*>/.exec(h)?.[0] ?? '';
    expect(anonimo).toContain('checked');
    expect(texto(h)).toContain('Paciente (sem nome)');
    expect(texto(h)).toContain('Ana S.');
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>Enviar opinião<\/button>/);
  });

  it('site sem opiniões: sem a caixa, sem "Mostrar como", sem a frase da média e sem a versão; a opinião vai só para a nutricionista', async () => {
    const h = await pagina({ ...BASE, noSite: false });
    expect(h).not.toContain('name="autorizar"');
    expect(h).not.toContain('mostrar-como');
    expect(h).not.toContain('name="versao"');
    expect(texto(h)).not.toContain('Sua nota pode entrar na média');
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>Enviar opinião<\/button>/);
  });

  it('não elegível (três motivos) e opiniões não abertas: só a frase, sem formulário', async () => {
    for (const [motivo, frase] of [
      ['sem_atendimento', 'Você poderá dar sua opinião depois do seu primeiro atendimento.'],
      ['idade', 'A opinião é só para pacientes maiores de 18 anos com a data de nascimento no cadastro.'],
      ['desligado', 'As opiniões não estão abertas neste consultório.'],
    ] as const) {
      const h = await pagina({ ...BASE, motivo, ativas: motivo !== 'desligado' });
      expect(texto(h), motivo).toContain(frase);
      expect(h, motivo).not.toContain('<form');
    }
  });

  it('enviada e autorizada, ainda não publicada: data, nota, comentário, "Ainda não está no site…", "Salvar alterações", "Retirar…" e "Apagar…"', async () => {
    const h = await pagina({ ...BASE, temOpiniao: true, opiniao: ENVIADA });
    expect(texto(h)).toContain('Enviada em 20/11/2026');
    expect(texto(h)).toContain('4 de 5 — Bom');
    expect(texto(h)).toContain('Atendimento atencioso.');
    expect(texto(h)).toContain('Ainda não está no site. Sua nutricionista decide se publica.');
    expect(texto(h)).not.toMatch(/\bNo site\b/);
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>Salvar alterações<\/button>/);
    expect(h).toMatch(/<button[^>]*>Retirar autorização de publicar<\/button>/);
    expect(h).toMatch(/<button[^>]*>Apagar minha opinião<\/button>/);
    // o formulário vem com o que está gravado: nota 4, o comentário, a caixa marcada, iniciais
    expect(/<input[^>]*value="4"[^>]*>/.exec(h)?.[0]).toContain('checked');
    expect(h).toContain('>Atendimento atencioso.</textarea>');
    expect(/<input[^>]*name="autorizar"[^>]*>/.exec(h)?.[0]).toMatch(/checked/);
    expect(h).not.toMatch(/<fieldset id="mostrar-como" hidden/);
    // normas I-3: a caixa como nasceu manda `manter`; sem a nota da versão anterior
    expect(h).toContain('<input type="hidden" name="manter" value="1"/>');
    expect(texto(h)).not.toContain('texto anterior');
    // interface M5: o destrutivo sem `border-borda`; I5: cada ação com a mensagem de falha dela (só aparece na falha)
    const apagar = /<button[^>]*>Apagar minha opinião<\/button>/.exec(h)?.[0] ?? '';
    expect(apagar).toContain('border-erro');
    expect(apagar).not.toContain('border-borda');
    // sem resposta, nada de "Resposta de"
    expect(texto(h)).not.toContain('Resposta de');
  });

  it('publicada com o site no ar: "No site"; sem autorização: sem "Retirar…" e sem "Ainda não…"', async () => {
    expect(texto(await pagina({ ...BASE, temOpiniao: true, opiniao: { ...ENVIADA, situacao: 'publicada' } }))).toContain('No site');
    const h = await pagina({ ...BASE, temOpiniao: true, opiniao: { ...ENVIADA, autorizacaoVersao: null, situacao: 'nao_publicada' } });
    expect(h).not.toContain('Retirar autorização de publicar');
    expect(texto(h)).not.toContain('Ainda não está no site');
    expect(h).toContain('Apagar minha opinião');
  });

  it('RN-581: com resposta, "Resposta de {nome profissional}" com o texto e a data — também com a opinião fora do site', async () => {
    for (const noSite of [true, false]) {
      const h = await pagina({ ...BASE, noSite, temOpiniao: true, opiniao: { ...ENVIADA, resposta: { texto: 'Obrigada pela confiança.', em: new Date('2026-11-22T13:00:00Z') } } });
      expect(h).toMatch(/<h2 id="opiniao-resposta"[^>]*>Resposta de Debby Silva<\/h2>/);
      expect(texto(h)).toContain('Obrigada pela confiança.');
      expect(texto(h)).toContain('22/11/2026');
    }
  });

  it('normas I-3 / interface M2 (duas versões no mapa, injetadas): com a autorização de um texto anterior, a caixa nasce desmarcada, com `manter` e a nota de que ela continua valendo', async () => {
    const mapa = AUTORIZACAO_OPINIAO_TEXTOS as Record<string, { data: string; paragrafos: readonly string[] }>;
    mapa['opiniao-publicar-0.9'] = { data: '2026-01-05', paragrafos: ['Texto anterior da autorização.'] };
    try {
      const h = await pagina({ ...BASE, temOpiniao: true, opiniao: { ...ENVIADA, autorizacaoVersao: 'opiniao-publicar-0.9' } });
      expect(/<input[^>]*name="autorizar"[^>]*>/.exec(h)?.[0]).not.toContain('checked');
      expect(h).toContain('<input type="hidden" name="manter" value="1"/>');
      expect(h).toContain('<input type="hidden" name="versao" value="opiniao-publicar-1.0"/>');
      expect(texto(h)).toContain('Você autorizou com o texto anterior (Versão 0.9 · 05/01/2026), e essa autorização continua valendo. Se quiser autorizar com o texto acima, marque a caixa.');
      // o texto mostrado é o vigente; a autorização de pé ainda permite "Retirar…" e diz "Ainda não está no site…"
      expect(texto(h)).toContain('Versão 1.0 · 24/11/2026');
      expect(h).toMatch(/<button[^>]*>Retirar autorização de publicar<\/button>/);
    } finally {
      delete mapa['opiniao-publicar-0.9'];
    }
  });

  it('o retorno das ações só da lista fechada do ?ok=, com a marca da ação (&t=); a região role="status" nasce vazia e sem ocupar espaço', async () => {
    for (const [ok, frase] of [
      ['enviada', MSG.enviada],
      ['alterada', MSG.alterada],
      ['alterada-no-site', MSG.alteradaNoSite],
      ['retirada', MSG.retirada],
      ['apagada', MSG.apagada],
    ]) expect(await pagina(BASE, ok, 'abc1')).toContain(`<p data-retorno="${frase}" data-marca="abc1"></p>`);
    expect(await pagina(BASE, '<script>', '<b>')).toContain('<p data-retorno="" data-marca=""></p>');
    // interface M6: no servidor (e ao recarregar com ?ok=&t=), nada é lido nem focado; vazia, `empty:sr-only`
    expect(renderToStaticMarkup(createElement(RetornoNaTela, { texto: MSG.alterada, marca: 'abc1' }))).toBe('<p tabindex="-1" role="status" class="font-semibold empty:sr-only"></p>');
    expect(MSG.enviada).toBe('Obrigado. Sua opinião foi enviada para a sua nutricionista.');
    expect(MSG.alteradaNoSite).toBe('Opinião alterada. Ela sai do site até a nutricionista ler de novo.');
  });

  it('320 px: o texto livre (comentário e resposta) quebra dentro do cartão', async () => {
    const h = await pagina({ ...BASE, temOpiniao: true, opiniao: { ...ENVIADA, resposta: { texto: 'x', em: new Date() } } });
    for (const c of h.match(/<(div|section) class="space-y-2 rounded-2xl[^"]*"/g) ?? []) expect(c).toContain('wrap-anywhere');
    expect(/<textarea[^>]*>/.exec(h)?.[0]).toContain('wrap-anywhere');
  });
});
