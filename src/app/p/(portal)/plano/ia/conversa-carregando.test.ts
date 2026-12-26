import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG_IA_NUTRI } from '@/modules/ia/nutri-paciente/constantes';
import type { MensagemDoPaciente } from '@/modules/ia/nutri-paciente/conversa';

// 26/12/2026: na conversa da IA Nutri os botões de ação mostram o arco enquanto a ação roda, em vez de só ficar apagados.
// Sem DOM: o estado "pendente" do useTransition vem de um mock.
const s = vi.hoisted(() => ({ pendente: false }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useTransition: () => [s.pendente, (f: () => void) => f()] }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ refresh: () => {} }) }));
vi.mock('@/components/portal/online', () => ({ useOnline: () => true }));
vi.mock('./actions', () => ({ perguntarAction: async () => ({}), enviarANutriAction: async () => ({}), avaliarAction: async () => ({}), encaminharAction: async () => ({}) }));
const { Conversa } = await import('./conversa');

const msg = (o: Partial<MensagemDoPaciente>): MensagemDoPaciente => ({
  id: 'x', criadaEm: new Date(), autor: 'paciente', texto: null, textoFixo: null, status: null, avaliacao: null, duvida: null,
  podeEncaminhar: false, rotuloCategoria: null, risco: false, ...o,
});
const tela = (mensagens: MensagemDoPaciente[]) =>
  renderToStaticMarkup(createElement(Conversa, { tenantId: 't1', mensagens, podePerguntar: true, sessaoNova: false, textoInicial: null }));
const conversa = [
  msg({ id: 'p1', texto: 'dúvida', status: 'respondida', podeEncaminhar: true }),
  msg({ id: 'r1', autor: 'ia', texto: 'resposta' }),
];
const botao = (h: string, rotulo: string) => new RegExp(`<button[^>]*>(?:<svg[\\s\\S]*?</svg>)?${rotulo}</button>`).exec(h)?.[0] ?? '';

describe('conversa da IA Nutri: o indicador de espera', () => {
  beforeEach(() => { s.pendente = false; });

  it('parado: nenhum arco nem aria-busy', () => {
    const h = tela(conversa);
    expect(h).not.toContain('<svg');
    expect(h).not.toContain('aria-busy');
  });

  it('pendente: "Ajudou", "Não ajudou" e "Enviar para minha nutricionista" ganham o arco e aria-busy (o clique ainda não houve: só o encaminhar, que não guarda qual)', () => {
    s.pendente = true;
    const h = tela(conversa);
    const enc = botao(h, MSG_IA_NUTRI.encaminhar);
    expect(enc).toContain('<svg aria-hidden="true"');
    expect(enc).toContain('aria-busy="true"');
    expect(enc).toContain('disabled=""');
  });

  it('a espera pela IA põe o arco na região de status que já existe, sem criar outra', () => {
    s.pendente = true;
    const h = tela(conversa);
    expect(h).toMatch(/<p[^>]*role="status"[^>]*><svg aria-hidden="true"[\s\S]*?<\/svg>/);
    expect(h.match(/role="(status|alert)"/g)).toHaveLength(1);
  });

  it('com a pergunta na fila (polling), o arco aparece mesmo sem envio local', () => {
    const h = tela([msg({ id: 'p2', texto: 'a', status: 'na_fila' })]);
    expect(h).toMatch(/<p[^>]*role="status"[^>]*><svg aria-hidden="true"/);
  });
});
