import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ID_GUIA } from '@/modules/plataforma/preferencias-tipos';
import { GUIAS } from './conteudo';
import { MSG_MURAL } from '@/modules/portal/mural-regras';
import { AVISO_PORTAL, avisoDoGuia, GUIA_PORTAL } from './portal';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';

const FONTES = ['src/app/p', 'src/components/portal']
  .flatMap((p) => readdirSync(path.resolve(p), { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith('.tsx')).map((d) => path.join(d.parentPath, d.name)))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

describe('manual guiado do portal (Plano 16, RN-212, US-199)', () => {
  it('id no formato do progresso e fora dos guias do painel; versão 11 (Proposta B, PR 3: a barra de seções em todas as seções; 10 = Proposta B: a tela Hoje nova; 9 = Plano 19: a página Plano com os dias e "Ligado ao seu plano"; 8 = Plano 25, PR 3: "Enviar foto"; 7 = Plano 22: o "Compartilhar" do PDF; 6 = Plano 25: as Mensagens; 5 = Plano 23: pedidos e aniversário; 4 = Plano 22: os resultados liberados em Exames); 5 passos com "1 de 5"', () => {
    expect(GUIA_PORTAL.id).toBe('portal-novidades');
    expect(GUIA_PORTAL.id).toMatch(ID_GUIA);
    expect(GUIAS.map((g) => g.id)).not.toContain(GUIA_PORTAL.id);
    expect(GUIA_PORTAL.versao).toBe(12); // 12 = PD-135 (a pesquisa de satisfação em "Perguntas comuns"); 11 = Proposta B, PR 3 (barra de seções em Jornada, Plano, Exames e Eu; +1 sobre a 10 da main); 10 = 10 = Proposta B (tela Hoje: cabeçalho, progresso, barra embaixo; +1 sobre a 9 da main); 9 = Plano 19 (Plano com os dias, +1 sobre a main, no rebase); 8 = Plano 25, PR 3: "Enviar foto" e os recados (CH-D55: a do PR 2 + 1); 7 = Plano 22 (Compartilhar); 6 = Plano 25 (Mensagens)
    expect(GUIA_PORTAL.passos).toHaveLength(5);
  });
  it('todo alvo do tour existe numa tela do portal (data-guia); a faixa, o mural, as respostas, as ações e a seção Eu', () => {
    expect(GUIA_PORTAL.passos.map((p) => p.alvo)).toEqual(['faixa', 'mural', 'respostas', 'acoes', 'secao-eu']);
    for (const p of GUIA_PORTAL.passos) expect(FONTES, p.alvo).toMatch(new RegExp(`['"]${p.alvo}['"]`));
  });
  it('textos do aviso (US-199; G-D17 = a: boas-vindas para quem entra pela primeira vez) e nenhum texto do tour fala pela nutricionista', () => {
    expect(AVISO_PORTAL).toMatchObject({
      pergunta: 'O app mudou. Quer ver onde ficou cada coisa?',
      boasVindas: 'Boas-vindas ao app do seu acompanhamento. Quer ver como funciona?',
      ver: 'Ver como funciona',
      agoraNao: 'Agora não',
    });
    for (const p of GUIA_PORTAL.passos) expect(p.texto).not.toMatch(/^Sua nutricionista/);
  });
  it('RN-203/RN-214: nem a ajuda nem o tour falam de peso ou IMC (o mesmo texto vai a quem tem o peso oculto)', () => {
    expect(JSON.stringify({ ajuda: GUIA_PORTAL.ajuda, passos: GUIA_PORTAL.passos, aviso: AVISO_PORTAL })).not.toMatch(/peso|IMC/i);
  });
  it('Plano 15 (D34, §7.8): a frase do mural igual ao rodapé, os dois pedidos separados de IA e a IA Nutri em Plano; nada de "canal de conversa" nem de peso', () => {
    const itens = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')?.itens ?? [];
    expect(itens).toContain(MSG_MURAL.rodape);
    expect(itens).toContain(
      'Se o seu consultório usar IA, você pode receber dois pedidos separados: um para os exames (em Eu › Privacidade) e outro para a IA Nutri (em Plano). Cada um é opcional. Recusar ou retirar não muda nada no seu atendimento.',
    );
    const onde = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Onde fica cada coisa')?.itens ?? [];
    expect(onde).toContain('Plano: as refeições de hoje (as dos outros dias em "Ver outros dias"), o PDF, a lista de compras, os conteúdos e, quando liberada, a IA Nutri.');
    // Plano 22 (T6, EP-D52): Exames também mostra os resultados que a nutricionista liberar (o menu aparece com eles)
    expect(onde).toContain('Exames: enviar um exame (quando o consultório recebe exames pelo app), acompanhar os que você enviou e ver os resultados que a sua nutricionista liberar.');
    const tudo = JSON.stringify(GUIA_PORTAL);
    expect(tudo).not.toContain('canal de conversa');
    expect(tudo).not.toContain('o pedido de autorização aparece em Eu');
    expect(itens.join('\n')).not.toMatch(/peso|IMC/i);
  });

  it('§7.8: o aviso de novidade — quem já viu uma versão anterior recebe "atualizado", nunca "O app mudou" de novo', () => {
    expect(AVISO_PORTAL.atualizado).toBe('O manual do app foi atualizado. Quer ver o que há de novo?');
    for (const estado of ['visto', 'dispensado', 'concluido'] as const) {
      expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 1, estado } }, true), estado).toBe(AVISO_PORTAL.atualizado);
      expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 1, estado } }, false), estado).toBe(AVISO_PORTAL.atualizado);
    }
    expect(avisoDoGuia({}, true)).toBe(AVISO_PORTAL.pergunta); // já usava o app e nunca viu o guia (Plano 16, G-D17)
    expect(avisoDoGuia({}, false)).toBe(AVISO_PORTAL.boasVindas);
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 2, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // Plano 17: a versão 2 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 3, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // Plano 22: a versão 3 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 4, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // a versão 4 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 7, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // Plano 25, PR 3: a versão 7 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 8, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // Plano 19: a versão 8 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 9, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // Proposta B: a versão 9 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 10, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // Proposta B, PR 3: a versão 10 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 11, estado: 'visto' } }, true)).toBe(AVISO_PORTAL.atualizado); // PD-135: a versão 11 já é anterior
    expect(avisoDoGuia({ [GUIA_PORTAL.id]: { v: 12, estado: 'visto' } }, true)).not.toBe(AVISO_PORTAL.atualizado);
    expect(avisoDoGuia({ outro: { v: 1, estado: 'visto' } }, false)).toBe(AVISO_PORTAL.boasVindas); // o progresso de outro guia não conta
  });

  it('PD-135 (versão 12): a pesquisa de satisfação em "Perguntas comuns", com a ressalva do consultório e a identificação; o tour não muda', () => {
    const itens = GUIA_PORTAL.ajuda.secoes.find((x) => x.titulo === 'Perguntas comuns')!.itens.join(' ');
    expect(itens).toContain('Se o seu consultório usa a pesquisa de satisfação');
    expect(itens).toContain('A resposta é vista pela sua nutricionista, com o seu nome, e não é publicada.');
    expect(GUIA_PORTAL.passos).toHaveLength(5);
  });

  it('Plano 17 (Tarefa 6): os lembretes em "Perguntas comuns", com a ressalva de que dependem da nutricionista; o tour não muda', () => {
    const itens = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')?.itens ?? [];
    expect(itens).toContain('Se a sua nutricionista configurou lembretes, eles ficam em Eu › Lembretes, e você pode desligar qualquer um.');
    expect(GUIA_PORTAL.passos.map((p) => p.alvo)).toEqual(['faixa', 'mural', 'respostas', 'acoes', 'secao-eu']);
  });

  it('Plano 19 (Tarefa 10d): a página Plano com os dias e "Ligado ao seu plano" com a ressalva de que depende da nutricionista; o tour não muda', () => {
    const onde = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Onde fica cada coisa')?.itens ?? [];
    expect(onde.find((i) => i.startsWith('Plano:'))).toContain('"Ver outros dias"');
    const itens = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')?.itens ?? [];
    expect(itens).toContain('Quando a sua nutricionista ligar listas de substituição, receitas ou materiais ao seu plano, eles ficam em Plano, em "Ligado ao seu plano".');
    expect(GUIA_PORTAL.passos.map((p) => p.alvo)).toEqual(['faixa', 'mural', 'respostas', 'acoes', 'secao-eu']);
  });

  it('Plano 22 (T11, US-380, EP-D52): "Compartilhar" o PDF assinado em "Perguntas comuns", com o aviso de dado de saúde; o tour não muda', () => {
    const itens = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')?.itens ?? [];
    expect(itens.at(-1)).toBe(
      'Quando a sua nutricionista emitir um documento assinado, ele fica em Eu › Meus documentos. Para mandá-lo à farmácia, ao laboratório ou a quem você escolher, toque em "Preparar para compartilhar" e depois em "Compartilhar". O PDF tem dados da sua saúde: envie só a quem você quiser que veja.',
    );
    // os rótulos citados existem na tela do portal
    expect(FONTES).toContain("preparar: 'Preparar para compartilhar'");
    expect(FONTES).toContain("compartilhar: 'Compartilhar'");
  });

  it('Plano 25 (T7, §6.2 "Portal: ajuda"): "Mensagens" na faixa quando o consultório liberar; a pergunta da urgência em "Perguntas comuns", com o texto exato', () => {
    const itens = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')?.itens ?? [];
    expect(itens).toContain(
      'Posso usar as Mensagens numa urgência? Não. Em caso de urgência, ligue para o SAMU no 192 ou vá ao pronto-socorro mais próximo. Sua nutricionista lê as mensagens no horário de atendimento por mensagens, não em tempo real, e a conversa fica guardada no seu prontuário.',
    );
    const faixa = GUIA_PORTAL.passos.find((p) => p.alvo === 'faixa')?.texto ?? '';
    // PR 3 (versão 11): o ícone não está mais só ao lado da saudação de Hoje, e sim no canto do cabeçalho de cada parte do app
    expect(faixa).toContain('Quando o consultório liberar, o ícone de mensagens, no canto do cabeçalho de cada parte do app, abre a conversa');
    // Proposta B: a tela Hoje não tem mais a faixa de seções no topo; o texto não promete o que não existe
    expect(faixa).not.toMatch(/No topo ficam o nome do consultório e as partes do app|o link "Mensagens" também fica aqui/);
    expect(GUIA_PORTAL.ajuda.resumo).not.toContain('no topo');
    // o rótulo citado existe numa tela do portal (a faixa)
    expect(FONTES).toMatch(/entrada\.rotulo|E\.rotulo/);
    // CH-D73: nenhuma promessa de prazo de leitura
    for (const t of [faixa, itens.at(-1) ?? '']) expect(t).not.toMatch(/em até \d|responde em|prazo|tempo real e/i);
  });

  it('Plano 23 (T12): o pedido que espera a confirmação (com a ressalva do consultório) e a mensagem de aniversário em Eu; o tour não muda', () => {
    const itens = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')?.itens ?? [];
    const pedido = itens.find((i) => i.includes('Aguardando confirmação da nutricionista'));
    expect(pedido).toContain('Se a sua nutricionista confirma os pedidos');
    expect(pedido).toContain('"Desistir do pedido"');
    expect(itens).toContain('Em Eu, você autoriza ou retira a mensagem de aniversário da sua nutricionista quando quiser.');
    const onde = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Onde fica cada coisa')?.itens ?? [];
    expect(onde.find((i) => i.startsWith('Eu:'))).toContain('a mensagem de aniversário');
    // os rótulos citados existem no portal (o texto vem das constantes da agenda, desenhadas nas telas do portal)
    for (const r of ['Aguardando confirmação da nutricionista', 'Desistir do pedido']) expect(readFileSync(path.resolve('src/modules/agenda/constantes.ts'), 'utf8')).toContain(r);
    expect(GUIA_PORTAL.passos.map((p) => p.alvo)).toEqual(['faixa', 'mural', 'respostas', 'acoes', 'secao-eu']);
  });

  it('Plano 25, PR 3 (versão 8, PROVISÓRIO): "Enviar foto" e os recados em "Perguntas comuns", com os rótulos da tela; a pergunta da urgência continua depois deles; o tour não muda', () => {
    const itens = GUIA_PORTAL.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')?.itens ?? [];
    const item = itens.find((t) => t.includes(`"${MSG_PORTAL_MENSAGENS.enviarFoto}"`)) ?? '';
    expect(item).toBe(
      'Quando a conversa estiver liberada, em Mensagens você pode tocar em "Enviar foto" para mandar uma foto à sua nutricionista. Os recados do consultório também chegam em Mensagens, marcados como "Recado do consultório".',
    );
    // o rótulo do recado é o começo do carimbo que a conversa mostra
    expect(MSG_PORTAL_MENSAGENS.carimboRecado('N', 'C')).toMatch(/^Recado do consultório · /);
    // a urgência vem logo antes do "Compartilhar" do Plano 22 (versão 7), que ficou por último; a ordem das duas não muda
    expect(itens.findIndex((t) => t.includes(MSG_PORTAL_MENSAGENS.ajuda.pergunta))).toBeGreaterThanOrEqual(itens.indexOf(item));
    expect(item).not.toMatch(/em até \d|responde em|prazo|tempo real/i);
    expect(GUIA_PORTAL.passos).toHaveLength(5);
  });
});
