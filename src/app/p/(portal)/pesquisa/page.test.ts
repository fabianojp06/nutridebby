import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG_NPS } from '@/modules/nps/constantes';

/**
 * PD-135 (RN-NPS-05 a RN-NPS-08, §7.1 da spec): /p/pesquisa — tela de detalhe de Hoje com a pergunta, as notas de 0 a 10
 * (rádios com nome acessível "Nota n de 10" e alvo de 44 px), o motivo com o contador, o aviso de que a resposta é identificada,
 * "Enviar" e "Agora não"; o retorno da lista fechada (`?ok=`); sem pesquisa aberta, o aviso.
 */
const estado = vi.hoisted(() => ({ caminho: '', aberta: null as { id: string; expiraEm: Date } | null }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/paciente-session', () => ({
  requirePaciente: async (caminho: string) => {
    estado.caminho = caminho;
    return { ctx: {}, vinculo: { patientId: 'p1' }, tenant: { fuso: 'America/Sao_Paulo', nomeExibicao: 'Consultório Debby', nomeProfissional: 'Débora Silva' }, data: { user: { id: 'u1' } } };
  },
}));
vi.mock('@/modules/nps/paciente', () => ({ pesquisaParaResponder: async () => estado.aberta }));
vi.mock('./actions', () => ({ responderPesquisaAction: async () => ({}), dispensarPesquisaAction: async () => ({}) }));
const { default: Pagina, metadata } = await import('./page');

const M = MSG_NPS.paciente;
const pagina = async (busca: Record<string, string> = {}) => renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve(busca) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('/p/pesquisa (PD-135)', () => {
  beforeEach(() => {
    estado.aberta = { id: '0b6f3c1e-8a7d-4c2b-9f10-1a2b3c4d5e6f', expiraEm: new Date('2026-12-29T15:00:00Z') };
  });

  it('tela de detalhe de Hoje: requirePaciente da rota, o h1, "Voltar para Hoje" e o <title> fixo', async () => {
    const h = await pagina();
    expect(estado.caminho).toBe('/p/pesquisa');
    expect(h).toMatch(/<h1[^>]*>Pesquisa de satisfação<\/h1>/);
    expect(h).toContain('Voltar para Hoje');
    expect(metadata.title).toBe('Pesquisa de satisfação');
  });

  it('a pergunta com o nome profissional na legenda do grupo; 11 rádios "Nota n de 10" com alvo de 44 px; a escala ligada ao grupo', async () => {
    const h = await pagina();
    expect(h).toMatch(/<fieldset[^>]*aria-describedby="nps-escala"[^>]*><legend[^>]*>De 0 a 10, quanto você recomendaria o atendimento de Débora Silva a um amigo\?<\/legend>/);
    const radios = [...h.matchAll(/<input type="radio" aria-label="([^"]+)"[^>]*name="nota" value="(\d+)"/g)].map((m) => [m[2], m[1]]);
    expect(radios).toEqual(Array.from({ length: 11 }, (_, n) => [String(n), `Nota ${n} de 10`]));
    expect(h.match(/<label class="[^"]*min-h-11[^"]*"/g)).toHaveLength(11);
    // revisão: a escolhida não é marcada só pela cor — borda dupla na marca do modo (nunca a original), negrito sublinhado e o ✓
    const rotulo = h.match(/<label class="([^"]*)"/)![1];
    for (const c of ['has-[:checked]:border-2', 'has-[:checked]:border-marca', 'has-[:checked]:underline', 'has-[:focus-visible]:outline']) expect(rotulo).toContain(c);
    expect(rotulo).not.toMatch(/destaque/);
    expect(h.match(/<span aria-hidden="true" class="hidden group-has-\[:checked\]:inline">✓<\/span>/g)).toHaveLength(11);
    // a 360 px: colunas de no mínimo 44 px (2,75rem) com vão de 6 px, sem rolagem lateral
    expect(h).toContain('grid-cols-[repeat(6,minmax(2.75rem,1fr))] gap-1.5');
    expect(texto(h)).toContain('0 = nada provável 10 = com certeza');
  });

  it('o motivo opcional com o contador "0 de 500" (sem maxLength), o aviso de identificação, "Enviar" e "Agora não"; o id da pesquisa vai oculto', async () => {
    const h = await pagina();
    expect(h).toMatch(/<label for="nps-motivo"[^>]*>Quer contar o motivo da sua nota\? \(opcional\)<\/label>/);
    expect(h).toMatch(/<textarea[^>]*id="nps-motivo"[^>]*aria-describedby="nps-contador"/);
    expect(h).not.toContain('maxLength');
    expect(h).not.toContain('maxlength');
    expect(h).toContain('>0 de 500<');
    expect(h).toContain(M.identificada);
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>Enviar<\/button>/);
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>Agora não<\/button>/);
    expect(h.match(/<input type="hidden" name="envioId" value="0b6f3c1e-8a7d-4c2b-9f10-1a2b3c4d5e6f"/g)).toHaveLength(2);
  });

  it('depois de enviar ou dispensar: o retorno da lista fechada e "Hoje"; texto fora da lista não aparece', async () => {
    expect(await pagina({ ok: 'respondida' })).toContain(M.obrigado);
    expect(await pagina({ ok: 'dispensada' })).toContain(M.dispensada);
    const outro = await pagina({ ok: '<b>injetado</b>' });
    expect(outro).not.toContain('injetado');
    expect(outro).not.toContain(M.obrigado);
    expect(outro).toContain('<fieldset');
  });

  it('sem pesquisa aberta (respondida, dispensada ou vencida): o aviso, sem formulário', async () => {
    estado.aberta = null;
    const h = await pagina();
    expect(h).toContain(M.nenhuma);
    expect(h).not.toContain('<form');
  });
});
