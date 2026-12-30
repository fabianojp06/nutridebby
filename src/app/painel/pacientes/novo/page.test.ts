import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ASSINATURA_ISENTA } from '../../../../../test/planos';

// Plano 18 (§8.4): "Novo paciente" usa o mesmo formulário em seções do Perfil, sem Acesso ao app (o convite sai ao
// salvar) e sem Etiquetas. Sessão e WhatsApp simulados; o formulário de verdade (estrutura, sem DOM).
vi.mock('server-only', () => ({}));
// Plano 26 (RN-513): a página chama requireEquipe; o papel da sessão simulada muda por teste
const sessao = { papel: 'nutri' as 'nutri' | 'recepcao', tenant: { ...ASSINATURA_ISENTA } as Record<string, unknown>, ativos: 0 };
vi.mock('@/lib/tenant-session', () => ({ requireEquipe: async () => ({ ctx: { tenantId: 't' }, tenant: sessao.tenant, papel: sessao.papel }) }));
const conexaoLida: number[] = [];
vi.mock('@/modules/notificacoes/whatsapp/conexao', () => ({ provedorDoApp: () => null, situacaoDoWhatsapp: async () => (conexaoLida.push(1), { ligado: false, estado: 'desconectada' }) }));
vi.mock('@/db/tenant', () => ({ withTenant: async (_c: unknown, fn: (tx: unknown) => unknown) => fn({}) }));
vi.mock('@/modules/planos/limite', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/modules/planos/limite')>()), pacientesAtivos: async () => sessao.ativos }));
vi.mock('../actions', () => ({ criarPacienteAction: vi.fn() }));
const { default: NovoPacientePage } = await import('./page');

describe('Novo paciente (Plano 18, §8.4)', () => {
  it('as três seções do cadastro, vazias, sem "Acesso ao app" nem "Etiquetas"; o convite por WhatsApp com o aviso', async () => {
    const html = renderToStaticMarkup((await NovoPacientePage()) as ReactElement);
    expect([...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1])).toEqual(['Dados gerais', 'Contato e endereço', 'Observação']);
    expect(html).not.toContain('Acesso ao app');
    expect(html).not.toContain('Etiquetas');
    expect(html).toContain('Enviar convite por WhatsApp');
    expect(html).toContain('O WhatsApp ainda não está disponível na plataforma; o convite vai só por e-mail.');
    expect(html).toContain('Cadastrar paciente');
    expect(html).toMatch(/<form[^>]*data-guia="cadastro-paciente"/);
    expect(html).toContain('0 de 1.000 caracteres');
    for (const id of ['nome', 'cpf', 'cep', 'nomeSocial']) expect(html).toMatch(new RegExp(`<input id="${id}"[^>]*value=""`));
    // RNF-261: a caixa do convite com alvo de 44 px, como os rádios do sexo
    expect(html).toMatch(/<div class="flex min-h-11 items-center gap-2"><input id="enviarConviteWhatsapp"/);
  });

  // Plano 26 (T9, RN-508, RN-515): a variante da recepção — sem identidade de gênero, observação, WhatsApp nem convite por WhatsApp
  it('na sessão da recepção: só Dados gerais e Contato e endereço, sem WhatsApp, sem observação e sem ler a conexão do WhatsApp', async () => {
    sessao.papel = 'recepcao';
    conexaoLida.length = 0;
    const html = renderToStaticMarkup((await NovoPacientePage()) as ReactElement);
    sessao.papel = 'nutri';
    expect([...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1])).toEqual(['Dados gerais', 'Contato e endereço']);
    for (const proibido of ['whatsappAutorizado', 'Paciente autorizou', 'Enviar convite por WhatsApp', 'enviarConviteWhatsapp', 'Observação', 'observacao', 'Identidade de gênero', 'identidadeGenero', 'Acesso ao app']) expect(html, proibido).not.toContain(proibido);
    expect(html).toContain('Cadastrar paciente');
    expect(html).toMatch(/<input id="email"[^>]*type="email"/);
    expect(html).not.toMatch(/<input id="email"[^>]*readOnly/i);
    expect(conexaoLida).toEqual([]);
  });

  // Planos e Cobrança (E1-04): Essencial no limite — o aviso no lugar do formulário
  it('Essencial com 30 ativos: o aviso do limite no lugar do formulário; com 29, o formulário; conta isenta com 31, o formulário', async () => {
    sessao.tenant = { plano: 'essencial', assinaturaEstado: 'ativa' };
    sessao.ativos = 30;
    const html = renderToStaticMarkup((await NovoPacientePage()) as ReactElement);
    expect(html).toContain('Seu plano Essencial permite até 30 pacientes ativos.');
    expect(html).toMatch(/<a[^>]*href="\/painel\/configuracoes\/plano"[^>]*>Ver o plano do consultório<\/a>/);
    expect(html).not.toContain('Cadastrar paciente');
    sessao.papel = 'recepcao'; // a recepção não abre Plano e cobrança: o aviso dela manda falar com a nutricionista
    const daRecepcao = renderToStaticMarkup((await NovoPacientePage()) as ReactElement);
    expect(daRecepcao).toContain('Fale com a nutricionista responsável');
    expect(daRecepcao).not.toContain('Plano e cobrança');
    expect(daRecepcao).not.toContain('/painel/configuracoes/plano');
    sessao.papel = 'nutri';
    sessao.ativos = 29;
    expect(renderToStaticMarkup((await NovoPacientePage()) as ReactElement)).toContain('Cadastrar paciente');
    sessao.tenant = { ...ASSINATURA_ISENTA };
    sessao.ativos = 31;
    expect(renderToStaticMarkup((await NovoPacientePage()) as ReactElement)).toContain('Cadastrar paciente');
  });
});
