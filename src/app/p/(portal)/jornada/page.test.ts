import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Jornada } from '@/modules/portal/jornada-regras';

const estado = vi.hoisted(() => ({ jornada: null as unknown as Jornada, questionarios: 0 }));
vi.mock('@/lib/paciente-session', () => ({ requirePaciente: async () => ({ ctx: {}, tenant: { fuso: 'America/Sao_Paulo', mostrarPercGorduraPaciente: false } }) }));
vi.mock('@/app/p/moldura', () => ({ molduraDaSecao: async () => ({ marca: { nome: 'Consultório', cor: '#1d6b5a', corNoEscuro: '#6fcfb2', logoUrl: null }, secoes: [{ href: '/p/inicio', rotulo: 'Hoje', tambem: [] }, { href: '/p/jornada', rotulo: 'Jornada', tambem: [] }, { href: '/p/plano', rotulo: 'Plano', tambem: [] }, { href: '/p/exames', rotulo: 'Exames', tambem: [] }, { href: '/p/perfil', rotulo: 'Eu', tambem: [] }], mensagens: 3 }) }));
vi.mock('@/modules/portal/jornada', () => ({ jornadaDoPaciente: async () => estado.jornada }));
// Plano 27 (QP-D41): a contagem do botão "Meus questionários" (sem auditRead; o teste do módulo confere)
vi.mock('@/modules/questionarios/paciente', () => ({ contarQuestionariosDoPaciente: async () => estado.questionarios }));
const { default: Jornada } = await import('./page');

describe('/p/jornada (US-194)', () => {
  it('título na faixa, gráfico com a alternativa em tabela, linha do tempo da próxima consulta à primeira, orientação com a voz dela', async () => {
    estado.jornada = {
      titulo: 'Sua jornada desde março',
      podeAgendar: true,
      vazia: false,
      grafico: { id: 'peso', rotulo: 'Peso nas consultas', unidade: 'kg', casas: 1, pontos: [{ data: '2026-03-18', valor: 82.8 }, { data: '2026-09-22', valor: 78.6 }] },
      marcos: [
        { tipo: 'proxima', consultaId: 'c9', quando: { semFuso: 'amanhã, 14:00', comFuso: 'amanhã, 14:00 (horário de Brasília)' }, modalidade: 'Online.' },
        { tipo: 'atendimento', data: '2026-09-22', titulo: '22 de setembro', primeira: false, medidas: [{ id: 'peso', texto: '78,6 kg' }, { id: 'circ_cintura', texto: 'cintura 86 cm' }], orientacao: 'Manter as frutas.' },
        { tipo: 'atendimento', data: '2026-03-18', titulo: '18 de março', primeira: true, medidas: [], orientacao: null },
      ],
    };
    const html = renderToStaticMarkup(await Jornada());
    // Proposta B (PR 3): cabeçalho claro com o atalho da conversa (as 3 não lidas) e a barra de seções, com a atual marcada
    expect(html).toContain('aria-label="Mensagens, 3 não lidas"');
    expect(html).toMatch(/<nav aria-label="Seções" data-nav-inferior=""/);
    expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*href="\/p\/jornada"|<a [^>]*href="\/p\/jornada"[^>]*aria-current="page"/);
    expect(html).not.toContain('bg-faixa');
    expect(html).toMatch(/<h1[^>]*>Sua jornada desde março<\/h1>/);
    // título visível do gráfico (§4.5, GV-Jornada): não só o <title> do SVG
    expect(html).toMatch(/<h2[^>]*>Peso nas consultas<\/h2>/);
    expect(html).toContain('Ver os dados em tabela');
    // sem JavaScript, com a sigla (QuandoLocal); no marco, com a primeira letra maiúscula (§4.5, US-194)
    expect(html).toMatch(/<h2[^>]*>Amanhã, 14:00 \(horário de Brasília\)(<!-- -->)? · próxima consulta<\/h2>/);
    expect(html).not.toContain('amanhã, 14:00');
    expect(html).toContain('href="/p/agenda/c9"');
    expect(html).toContain('78,6 kg · cintura 86 cm');
    expect(html).toContain('Orientação da sua nutricionista');
    // texto livre da nutricionista (link longo): quebra dentro do balão, a página não rola na horizontal
    expect(html).toMatch(/<p class="[^"]*\bbreak-words\b[^"]*">Manter as frutas\.<\/p>/);
    expect(html).toMatch(/<p class="[^"]*\bbreak-words\b[^"]*">78,6 kg · cintura 86 cm<\/p>/);
    expect(html).toContain('18 de março · primeira consulta');
    expect(html.indexOf('22 de setembro')).toBeLessThan(html.indexOf('18 de março'));
    for (const href of ['/p/evolucao', '/p/agenda', '/p/agenda/nova']) expect(html).toContain(`href="${href}"`);
    expect(html).not.toMatch(/Leve suas dúvidas/); // texto do sistema com voz de orientação: não entra (§4.5)
  });

  it('ainda sem consulta: "Sua jornada começa na primeira consulta." e, sem poder agendar, sem o botão', async () => {
    estado.jornada = { titulo: 'Sua jornada', podeAgendar: false, vazia: true, grafico: null, marcos: [] };
    const html = renderToStaticMarkup(await Jornada());
    expect(html).toContain('Sua jornada começa na primeira consulta.');
    expect(html).not.toContain('href="/p/agenda/nova"');
  });

  it('Plano 27 (QP-D41): "Meus questionários" no grupo de botões só com algum envio visível', async () => {
    estado.jornada = { titulo: 'Sua jornada', podeAgendar: true, vazia: true, grafico: null, marcos: [] };
    estado.questionarios = 0;
    expect(renderToStaticMarkup(await Jornada())).not.toContain('Meus questionários');
    estado.questionarios = 2;
    const html = renderToStaticMarkup(await Jornada());
    expect(html).toMatch(/<a[^>]*href="\/p\/questionarios"[^>]*>Meus questionários<\/a>/);
    // no grupo de botões, depois de "Agendar consulta"
    expect(html.indexOf('href="/p/questionarios"')).toBeGreaterThan(html.indexOf('href="/p/agenda/nova"'));
  });
});
