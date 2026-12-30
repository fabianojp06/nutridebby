import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { closeDb, getDb } from '@/db/client';
import { tenants } from '@/db/schema';
import { getAuth } from '@/lib/auth';
import { criarEEntrar } from '../../../test/sessao';

// P16-17: as ações por conta voltam para a página da conta; conta que não existe (ou id que não é uuid) volta para a lista
// com o aviso. Caminho real (requireUser → Postgres via Testcontainers); só o runtime do Next é simulado.
const req = vi.hoisted(() => ({ headers: new Headers() }));
const ambiente = vi.hoisted(() => ({ producao: null as boolean | null }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => req.headers }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock('@/env', async (orig) => {
  const real = await orig<typeof import('@/env')>();
  return { ...real, emProducao: (e: Parameters<typeof real.emProducao>[0]) => ambiente.producao ?? real.emProducao(e) };
});

// Plano 15: a pausa é UMA linha para o banco inteiro, e os arquivos de teste rodam em paralelo — aqui o módulo é simulado
// (o "Pausar"/"Retomar" de verdade é testado no cluster próprio de ia-nutri-pausa.test.ts, T5)
const pausa = vi.hoisted(() => ({ pausar: vi.fn(), retomar: vi.fn() }));
// E3-03: o PAGAMENTO_DISPONIVEL virou verdadeiro; aqui a ligação de verdade poria em teste as contas do banco compartilhado,
// então a action chama a ligação real com o pagamento indisponível (o mapa da recusa para o aviso é o que se prova)
vi.mock('@/modules/plataforma/cobranca', async (orig) => {
  const real = await orig<typeof import('@/modules/plataforma/cobranca')>();
  return { ...real, ligarCobranca: (db: Parameters<typeof real.ligarCobranca>[0], c: Parameters<typeof real.ligarCobranca>[1]) => real.ligarCobranca(db, c, { pagamentoDisponivel: false }) };
});
vi.mock('@/modules/plataforma/ia-nutri-pausa', async (orig) => ({ ...(await orig<typeof import('@/modules/plataforma/ia-nutri-pausa')>()), pausarIaNutri: pausa.pausar, retomarIaNutri: pausa.retomar }));

const { ajustarCotaAction, ajustarCotaIaNutriAction, definirAssinaturaAction, definirDocumentosAction, definirIaAction, pausarIaNutriAction, reativarAction, reenviarConviteAction, retomarIaNutriAction, suspenderAction } = await import('./actions');
const { definirBloqueioAction, definirConsultoriosDeTesteAction, definirNotaFiscalAction, ligarCobrancaAction, retomarCicloAction } = await import('./actions');
const { CONFIRMAR_PAUSAR_IA_NUTRI, CONFIRMAR_RETOMAR_IA_NUTRI } = await import('./textos');

const db = getDb();
afterAll(() => closeDb());
beforeAll(async () => {
  const a = await criarEEntrar(db, getAuth(), { appRole: 'admin', twoFactorEnabled: true });
  req.headers = new Headers({ cookie: a.cookie });
});
beforeEach(() => vi.mocked(revalidatePath).mockClear());

async function consultorio() {
  const [t] = await db.insert(tenants).values({ slug: `adm-${randomUUID().slice(0, 8)}`, nomeExibicao: 'Admin teste' }).returning({ id: tenants.id });
  return t.id;
}
const destino = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e.message);

describe('P16-17: destino das ações do admin', () => {
  it('suspender e reativar voltam para a página da conta com o aviso', async () => {
    const id = await consultorio();
    expect(await destino(suspenderAction(id))).toBe(`redirect /admin/contas/${id}?aviso=suspensa`);
    expect(await destino(reativarAction(id))).toBe(`redirect /admin/contas/${id}?aviso=reativada`);
    expect(revalidatePath).toHaveBeenCalledWith('/admin', 'layout');
  });

  it('reenviar convite volta para a página da conta com o aviso do resultado', async () => {
    const id = await consultorio(); // sem nutricionista
    expect(await destino(reenviarConviteAction(id))).toBe(`redirect /admin/contas/${id}?aviso=sem_nutri`);
  });

  it('id que não é uuid ou conta que não existe → lista com "nao_encontrada"', async () => {
    for (const id of ['x', randomUUID()]) {
      expect(await destino(suspenderAction(id))).toBe('redirect /admin?aviso=nao_encontrada');
      expect(await destino(reativarAction(id))).toBe('redirect /admin?aviso=nao_encontrada');
      expect(await destino(definirDocumentosAction(id, true))).toBe('redirect /admin?aviso=nao_encontrada');
      expect(await destino(definirIaAction(id, false))).toBe('redirect /admin?aviso=nao_encontrada');
    }
    expect(await destino(reenviarConviteAction('x'))).toBe('redirect /admin?aviso=nao_encontrada');
  });

  it('documentos e IA ficam na página (sem redirect) e revalidam o layout do /admin (lista e página da conta)', async () => {
    const id = await consultorio();
    expect(await destino(definirDocumentosAction(id, true))).toBeNull();
    expect(await destino(definirIaAction(id, true))).toBeNull();
    const [t] = await db.select({ d: tenants.documentosLiberados, ia: tenants.iaLiberada }).from(tenants).where(eq(tenants.id, id));
    expect(t).toEqual({ d: true, ia: true });
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/admin', 'layout'], ['/admin', 'layout']]);
    const fd = new FormData();
    fd.set('cota', '300');
    expect(await ajustarCotaAction(id, {}, fd)).toEqual({ ok: true });
    expect(revalidatePath).toHaveBeenLastCalledWith('/admin', 'layout');
  });

  it('A-D27: com os textos 1.0, a IA é liberada em produção (sem o aviso "ia_provisoria")', async () => {
    const id = await consultorio();
    ambiente.producao = true;
    try {
      expect(await destino(definirIaAction(id, true))).toBeNull();
      const [t] = await db.select({ ia: tenants.iaLiberada }).from(tenants).where(eq(tenants.id, id));
      expect(t.ia).toBe(true);
    } finally {
      ambiente.producao = null;
    }
  });
});

describe('Plano 15: a IA Nutri no admin (RN-185, DP-1, D3, ★ DO-1 = não, ★ DO-5)', () => {
  it('"Pausar" é o desligamento de emergência; "Retomar" fala do motivo da pausa e não lista condição do runbook', () => {
    expect(CONFIRMAR_PAUSAR_IA_NUTRI).toContain('emergência');
    expect(CONFIRMAR_RETOMAR_IA_NUTRI).toContain('motivo da pausa');
    for (const c of ['CRN-3', 'advogado', 'RIPD', '12/11/2026', 'provisorio', 'provisório', 'avaliação', 'runbook'])
      expect(CONFIRMAR_RETOMAR_IA_NUTRI.toLowerCase(), c).not.toContain(c.toLowerCase());
  });

  it('pausar e retomar gravam em nome da admin da sessão e revalidam o layout do /admin', async () => {
    expect(await destino(pausarIaNutriAction())).toBeNull();
    expect(await destino(retomarIaNutriAction())).toBeNull();
    const [admin] = pausa.pausar.mock.calls[0] as [string];
    expect(admin).toMatch(/^[0-9a-f-]{36}$/);
    expect(pausa.retomar).toHaveBeenCalledWith(admin);
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([['/admin', 'layout'], ['/admin', 'layout']]);
  });

  it('"Limite da IA Nutri (US$/mês)": grava a cota própria; valor inválido, conta inválida ou inexistente → erro na tela', async () => {
    const id = await consultorio();
    const fd = (v: string) => {
      const f = new FormData();
      f.set('cotaIaNutri', v);
      return f;
    };
    expect(await ajustarCotaIaNutriAction(id, {}, fd('9,50'))).toEqual({ ok: true });
    const [t] = await db.select({ c: tenants.iaNutriCotaMensalUsd, nutri: tenants.iaCotaMensalUsd }).from(tenants).where(eq(tenants.id, id));
    expect(t).toEqual({ c: 9.5, nutri: 15 });
    expect((await ajustarCotaIaNutriAction(id, {}, fd('abc'))).erro).toBeTruthy();
    expect(await ajustarCotaIaNutriAction('x', {}, fd('1'))).toEqual({ erro: 'Conta inválida' });
    expect((await ajustarCotaIaNutriAction(randomUUID(), {}, fd('1'))).erro).toBeTruthy();
  });
});

describe('E1-07: definirAssinaturaAction', () => {
  const form = (estado: string, plano = '') => {
    const f = new FormData();
    f.set('estado', estado);
    f.set('plano', plano);
    return f;
  };
  const lido = async (id: string) => (await db.select({ e: tenants.assinaturaEstado, p: tenants.plano }).from(tenants).where(eq(tenants.id, id)))[0];

  it('grava ativa/consultório, revalida e volta sem redirecionar', async () => {
    const id = await consultorio();
    expect(await destino(definirAssinaturaAction(id, form('ativa', 'consultorio')))).toBeNull();
    expect(await lido(id)).toEqual({ e: 'ativa', p: 'consultorio' });
    expect(revalidatePath).toHaveBeenCalledWith('/admin', 'layout');
  });

  it('ativa sem plano volta para a página da conta com o aviso e não grava', async () => {
    const id = await consultorio();
    expect(await destino(definirAssinaturaAction(id, form('ativa')))).toBe(`redirect /admin/contas/${id}?aviso=assinatura_sem_plano`);
    expect(await lido(id)).toEqual({ e: 'isenta', p: null });
  });

  it('(E2-09) "manter" numa conta em teste grava só o plano', async () => {
    const id = await consultorio();
    await db.update(tenants).set({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() }).where(eq(tenants.id, id));
    expect(await destino(definirAssinaturaAction(id, form('manter', 'consultorio')))).toBeNull();
    expect(await lido(id)).toEqual({ e: 'teste', p: 'consultorio' });
  });

  it('estado fora dos três e conta inexistente não gravam', async () => {
    const id = await consultorio();
    expect(await destino(definirAssinaturaAction(id, form('encerrada')))).toBe(`redirect /admin/contas/${id}?aviso=assinatura_invalida`);
    expect(await lido(id)).toEqual({ e: 'isenta', p: null });
    expect(await destino(definirAssinaturaAction(randomUUID(), form('isenta')))).toBe('redirect /admin?aviso=nao_encontrada');
    expect(await destino(definirAssinaturaAction('nao-e-uuid', form('isenta')))).toBe('redirect /admin?aviso=nao_encontrada');
  });
});

describe('E2-08: ligarCobrancaAction e retomarCicloAction', () => {
  it('ligar a cobrança sem o pagamento disponível volta para a lista com o aviso e não liga nada', async () => {
    expect(await destino(ligarCobrancaAction())).toBe('redirect /admin?aviso=cobranca_sem_pagamento');
    const [c] = await db.execute<{ ligada_em: Date | null }>(sql`select ligada_em from cobranca_config`).then((r) => r.rows);
    expect(c.ligada_em).toBeNull();
  });

  it('retomar: id que não é uuid → lista; conta sem pausa → aviso; pausada vinda do teste → volta ao teste', async () => {
    expect(await destino(retomarCicloAction('nao-e-uuid'))).toBe('redirect /admin?aviso=nao_encontrada');
    const id = await consultorio();
    expect(await destino(retomarCicloAction(id))).toBe(`redirect /admin/contas/${id}?aviso=retomar_sem_pausa`);
    await db.execute(sql`update tenants set assinatura_estado = 'pausada', assinatura_pausa_de = 'teste', assinatura_pausa_dias = 4 where id = ${id}`);
    expect(await destino(retomarCicloAction(id))).toBe(`redirect /admin/contas/${id}?aviso=ciclo_retomado`);
    const [t] = await db.select({ e: tenants.assinaturaEstado, de: tenants.assinaturaPausaDe }).from(tenants).where(eq(tenants.id, id));
    expect(t).toEqual({ e: 'teste', de: null });
    expect(revalidatePath).toHaveBeenCalledWith('/admin', 'layout');
  });
});

// E3-09a (Ruling 11 da Task 5): o banco é compartilhado, então nenhum teste daqui liga a cobrança nem grava a nota ou a lista de
// teste de verdade; as gravações valem no módulo (cobranca.test.ts, banco próprio). Aqui: o destino de cada recusa.
describe('E3-09a: bloqueio, nota fiscal e consultórios de teste', () => {
  const form = (campos: Record<string, string | string[]>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(campos)) for (const x of [v].flat()) f.append(k, x);
    return f;
  };
  const nota = { servicoId: 'svc_1', servicoCodigo: '', servicoNome: 'Licença de software', aliquotaIss: '2,5', descricao: 'Assinatura' };

  it('ligar o bloqueio com a cobrança desligada volta à lista com o aviso e não liga nada', async () => {
    expect(await destino(definirBloqueioAction(true))).toBe('redirect /admin?aviso=bloqueio_sem_cobranca');
    const [c] = await db.execute<{ bloqueio_ligado: boolean }>(sql`select bloqueio_ligado from cobranca_config`).then((r) => r.rows);
    expect(c.bloqueio_ligado).toBe(false);
    expect(revalidatePath).toHaveBeenCalledWith('/admin', 'layout');
  });

  it('nota fiscal: alíquota fora de 0 a 5, nome e descrição vazios e a falta dos códigos viram o aviso de cada um', async () => {
    expect(await destino(definirNotaFiscalAction(form({ ...nota, aliquotaIss: '6' })))).toBe('redirect /admin?aviso=nota_aliquota');
    expect(await destino(definirNotaFiscalAction(form({ ...nota, aliquotaIss: '' })))).toBe('redirect /admin?aviso=nota_aliquota');
    expect(await destino(definirNotaFiscalAction(form({ ...nota, servicoNome: ' ' })))).toBe('redirect /admin?aviso=nota_nome');
    expect(await destino(definirNotaFiscalAction(form({ ...nota, descricao: '' })))).toBe('redirect /admin?aviso=nota_descricao');
    expect(await destino(definirNotaFiscalAction(form({ ...nota, servicoId: '' })))).toBe('redirect /admin?aviso=nota_servico');
  });

  it('consultórios de teste com um id inexistente: aviso e nada grava', async () => {
    expect(await destino(definirConsultoriosDeTesteAction(form({ consultorio: [randomUUID()] })))).toBe('redirect /admin?aviso=teste_inexistente');
    const [c] = await db.execute<{ n: number }>(sql`select cardinality(consultorios_de_teste) as n from cobranca_config`).then((r) => r.rows);
    expect(c.n).toBe(0);
  });
});
