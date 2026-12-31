import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, esvaziarBiblioteca, planoFicticioA, planoFicticioB } from '../../../../../../../test/biblioteca';
import { bancoProprioParaDdl } from '../../../../../../../test/ddl';
import { recepcaoComLogin } from '../../../../../../../test/equipe';
import { nutriComDpa } from '../../../../../../../test/nutri';
import { ctxPaciente, novoPaciente } from '../../../../../../../test/pacientes';
import { textoDoPdf } from '../../../../../../../test/pdf';
import { closeDb, getDb } from '@/db/client';
import { anamneses, auditLog, mealPlans, patients, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { copiarParaModelos } from '@/modules/biblioteca/usar';
import { MSG_BLOQUEADO } from '@/modules/pacientes/base';
import { salvarCalculo } from '@/modules/pacientes/gasto-energetico';
import { carregarPlano } from '@/modules/plano-alimentar/carregar';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { renderizarPlano } from '@/modules/plano-alimentar/plano-pdf';
import { publicarPlano } from '@/modules/plano-alimentar/publicacao';
import { criarRascunho, salvarRascunho } from '@/modules/plano-alimentar/rascunho';
import { planoDoPaciente } from '@/modules/portal/plano';

// As telas e a action pelo caminho real (requireNutri → Postgres), num banco próprio: a biblioteca é da plataforma inteira.
const req = vi.hoisted(() => ({ headers: new Headers() }));
const falha = vi.hoisted(() => ({ alergias: false }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => req.headers }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('@/modules/biblioteca/alergias', async (original) => {
  const real = await original<typeof import('@/modules/biblioteca/alergias')>();
  return {
    alergiasRegistradas: (...a: Parameters<typeof real.alergiasRegistradas>) => (falha.alergias ? Promise.reject(new Error('leitura falhou')) : real.alergiasRegistradas(...a)),
  };
});
// o editor e as seções de metas e lembretes têm testes próprios
vi.mock('@/app/painel/planos/editor/editor-plano', () => ({ EditorPlano: (p: { origem?: unknown }) => p.origem ?? null }));
vi.mock('../aviso-whatsapp', () => ({ SecaoAvisoWhatsapp: () => null }));
vi.mock('../metas/secao', () => ({ SecaoMetas: () => null }));
vi.mock('../lembretes/secao', () => ({ SecaoLembretes: () => null }));

const owner = bancoProprioParaDdl();
beforeAll(() => esvaziarBiblioteca(owner.pool));
beforeAll(() => {
  process.env.DATABASE_URL = owner.appUrl; // antes do primeiro getDb()
});
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

const { default: Lista } = await import('./page');
const { default: Previa } = await import('./[bibliotecaId]/page');
const { default: Aba } = await import('../page');
const { default: Editor } = await import('../[planId]/page');
const { usarNoPacienteAction } = await import('./actions');

const html = async (el: Promise<React.ReactNode>) => renderToStaticMarkup(await el);
const lista = (id: string) => html(Lista({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never));
const previaNaRota = (id: string, bibliotecaId: string) => html(Previa({ params: Promise.resolve({ id, bibliotecaId }), searchParams: Promise.resolve({}) } as never));
// os testes falam em código; a rota do paciente leva o id do plano da biblioteca
const idDe = async (codigo: string) => {
  const r = (await owner.pool.query('select id from biblioteca_planos where codigo = $1', [codigo])).rows[0];
  return (r?.id ?? randomUUID()) as string;
};
const previa = async (id: string, codigo: string) => previaNaRota(id, await idDe(codigo));
const aba = (id: string) => html(Aba({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never));
const editor = (id: string, planId: string) => html(Editor({ params: Promise.resolve({ id, planId }), searchParams: Promise.resolve({}) } as never));
const texto = (h: string) => h.replace(/<[^>]*>/g, ' ').replaceAll('&quot;', '"').replace(/\s+/g, ' ');
const idsDaLista = (h: string) => [...h.matchAll(/<a [^>]*>Ver prévia<\/a>/g)].map((m) => /href="\/painel\/pacientes\/[0-9a-f-]+\/plano-alimentar\/biblioteca\/([0-9a-f-]{36})"/.exec(m[0])![1]);
const codigos = async (h: string) => {
  const r = (await owner.pool.query('select id, codigo from biblioteca_planos')).rows as { id: string; codigo: string }[];
  return idsDaLista(h).map((id) => r.find((p) => p.id === id)!.codigo);
};
const baseDe = (id: string) => `/painel/pacientes/${id}/plano-alimentar/biblioteca`;
const AVISO = 'Confira a ficha: o sistema não compara alergias automaticamente.';
const SEM_ALERGIA = 'Nenhuma informação de alergia encontrada na anamnese nem nos questionários. Confirme com o paciente.';
const ADAPTAR = 'Este plano é um ponto de partida: adapte ao paciente antes de publicar.';
const BOTAO = 'Usar plano da biblioteca';
const USAR = '>Usar neste paciente</button>';

let N: Awaited<ReturnType<typeof nutriComDpa>>;
beforeAll(async () => {
  N = await nutriComDpa(getDb(), getAuth());
});
beforeEach(() => {
  req.headers = new Headers({ cookie: N.cookie });
  falha.alergias = false;
});

const paciente = () => novoPaciente(getDb(), N.ctx);
const bloquear = (id: string) => withTenant(N.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado' }).where(eq(patients.id, id)), getDb());
const leituras = (id: string) => withTenant(N.ctx, (tx) => tx.select().from(auditLog).where(eq(auditLog.patientId, id)), getDb());
const planosDe = (id: string) => withTenant(N.ctx, (tx) => tx.select().from(mealPlans).where(eq(mealPlans.patientId, id)), getDb());
const usar = async (id: string, codigo: string) => {
  const bibliotecaId = await idDe(codigo);
  try {
    return await usarNoPacienteAction(id, bibliotecaId);
  } catch (e) {
    const m = new RegExp(`^redirect /painel/pacientes/${id}/plano-alimentar/([0-9a-f-]{36})$`).exec((e as Error).message);
    if (!m) throw e;
    return { planId: m[1] };
  }
};

describe('biblioteca fechada (nenhum plano no ar)', () => {
  it('sem botão na aba e as URLs diretas não existem', async () => {
    const p = await paciente();
    expect(await aba(p.id)).not.toContain(BOTAO);
    await expect(lista(p.id)).rejects.toThrow('notFound');
    await expect(previa(p.id, 'has-1800')).rejects.toThrow('notFound');
  });

  it('nem chega a ler (e a auditar) o cálculo do paciente', async () => {
    const p = await paciente();
    await salvarCalculo(N.ctx, (await getDb().select().from(tenants).where(eq(tenants.id, N.tenantId)))[0], p.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,55' }, { db: getDb() });
    const doCalculo = async () => (await leituras(p.id)).filter((l) => l.entidade === 'gasto_energetico').length; // a gravação também audita
    const antes = await doCalculo();
    await expect(lista(p.id)).rejects.toThrow('notFound');
    expect(await doCalculo()).toBe(antes);
  });
});

describe('com a biblioteca aberta', () => {
  beforeAll(async () => {
    await carregarBiblioteca(owner.pool, [
      aprovadoComCodigo({ ...planoFicticioA(), titulo: 'Hipertensão 1800', condicao: 'hipertensao', energiaKcal: 1800 }, 'has-1800'),
      aprovadoComCodigo({ ...planoFicticioB(), titulo: 'Vegano 1400', energiaKcal: 1400 }, 'veg-1400'),
      aprovadoComCodigo({ ...planoFicticioA(), titulo: 'Outro 2600', energiaKcal: 2600 }, 'out-2600'),
      aprovadoComCodigo(planoFicticioA(), 'sai'),
    ]);
  });

  it('a aba tem o botão, mesmo com rascunho; paciente bloqueado não tem', async () => {
    const p = await paciente();
    expect(await aba(p.id)).toMatch(new RegExp(`<a [^>]*href="${baseDe(p.id)}"[^>]*>${BOTAO}</a>`));
    await criarRascunho(N.ctx, p.id, { db: getDb() });
    expect(await aba(p.id)).toContain(BOTAO);
    await bloquear(p.id);
    expect(await aba(p.id)).not.toContain(BOTAO);
  });

  it('sem cálculo: ordem por uso, sem linha de meta; título de nível 2', async () => {
    const p = await paciente();
    await copiarParaModelos(N.ctx, 'veg-1400', { db: getDb() });
    const h = await lista(p.id);
    expect(h).toContain('>Biblioteca NutriDeby para o paciente</h2>');
    expect(h).not.toContain('<h1');
    expect((await codigos(h))[0]).toBe('veg-1400');
    expect(idsDaLista(h)).toHaveLength(4);
    for (const c of ['has-1800', 'veg-1400', 'out-2600']) expect(h).not.toContain(c); // o código diz a condição
    expect(h).not.toContain('Meta do último cálculo');
    expect(h).not.toContain('Ordenado pela energia');
    expect(h).not.toContain('<form');
  });

  it('com cálculo: a meta que o rascunho vai receber e a ordem pela energia mais próxima', async () => {
    const p = await paciente();
    await salvarCalculo(N.ctx, (await getDb().select().from(tenants).where(eq(tenants.id, N.tenantId)))[0], p.id, { formula: 'mifflin', pesoKg: '60', alturaCm: '165', fator: '1,55' }, { db: getDb() });
    const h = await lista(p.id);
    const r = await usar(p.id, 'veg-1400');
    const meta = (await carregarPlano(N.ctx, (r as { planId: string }).planId, getDb()))!.metaKcal!;
    expect(meta).toBeGreaterThan(1900);
    expect(meta).toBeLessThan(2100);
    expect(texto(h)).toContain(`Meta do último cálculo: ${meta} kcal`); // sem separador de milhar (AF-D72)
    expect(h).toContain('Ordenado pela energia mais próxima');
    // nem crescente nem decrescente por energia: 1800, 2600, 1400, 1320
    expect(await codigos(h)).toEqual(['has-1800', 'out-2600', 'veg-1400', 'sai']);
  });

  it('prévia sem nada registrado: "Contém", o texto de lista vazia, o aviso fixo e "Usar neste paciente"', async () => {
    const p = await paciente();
    const h = await previa(p.id, 'has-1800');
    expect(h).toContain('>Hipertensão 1800</h2>');
    expect(h).not.toContain('<h1');
    expect(h).toContain('Contém: Leite, Glúten, Ovo, Peixe');
    expect(h).toContain(SEM_ALERGIA);
    expect(h).toContain(AVISO);
    expect(h).toContain(USAR);
    expect(h).not.toMatch(/sem alergias/i);
    expect(h).toContain(`href="${baseDe(p.id)}"`);
    expect(await planosDe(p.id)).toEqual([]);
  });

  it('prévia com respostas de alergia: origem e data, o aviso continua; a leitura da anamnese é auditada', async () => {
    const p = await paciente();
    const q = randomUUID();
    await withTenant(
      N.ctx,
      (tx) =>
        tx.insert(anamneses).values({
          tenantId: N.tenantId,
          patientId: p.id,
          templateSnapshot: { nome: 'Anamnese', perguntas: [{ id: q, tipo: 'texto_longo', rotulo: 'Alergias/intolerâncias', obrigatoria: false }] },
          respostas: { [q]: 'castanha de caju' },
          data: '2026-12-12',
        }),
      getDb(),
    );
    const h = await previa(p.id, 'has-1800');
    expect(texto(h)).toContain('Alergias/intolerâncias (anamnese de 12/12/2026): "castanha de caju"');
    expect(h).not.toContain(SEM_ALERGIA);
    expect(h).toContain(AVISO);
    // 'ler', não qualquer linha: o insert acima já grava 'criar' pelo gatilho
    expect(await leituras(p.id)).toContainEqual(expect.objectContaining({ entidade: 'anamnese', acao: 'ler' }));
  });

  it('se a leitura das alergias falha, a prévia não aparece como se nada tivesse sido achado', async () => {
    const p = await paciente();
    falha.alergias = true;
    await expect(previa(p.id, 'has-1800')).rejects.toThrow('leitura falhou');
  });

  it('com rascunho: sem "Usar neste paciente", com a explicação e "Continuar o rascunho"', async () => {
    const p = await paciente();
    const { id } = await criarRascunho(N.ctx, p.id, { db: getDb() });
    const h = await previa(p.id, 'has-1800');
    expect(h).not.toContain(USAR);
    expect(h).toContain(MSG_PLANO.rascunhoExiste);
    expect(h).toMatch(new RegExp(`<a [^>]*href="/painel/pacientes/${p.id}/plano-alimentar/${id}"[^>]*>Continuar o rascunho \\(versão 1\\)</a>`));
    expect(h).toContain(AVISO);
    // outra aba aberta antes do rascunho: o servidor recusa e a mensagem volta
    expect(await usar(p.id, 'has-1800')).toEqual({ erro: MSG_PLANO.rascunhoExiste, continuar: { href: `/painel/pacientes/${p.id}/plano-alimentar/${id}`, rotulo: 'Continuar o rascunho (versão 1)' } });
    expect(await planosDe(p.id)).toHaveLength(1);
  });

  it('paciente bloqueado: consulta, sem botão, e o servidor recusa', async () => {
    const p = await paciente();
    await bloquear(p.id);
    expect(await lista(p.id)).toContain(MSG_BLOQUEADO);
    const h = await previa(p.id, 'has-1800');
    expect(h).toContain(MSG_BLOQUEADO);
    expect(h).not.toContain(USAR);
    expect(h).toContain(AVISO);
    expect(await usar(p.id, 'has-1800')).toEqual({ erro: MSG_BLOQUEADO });
    expect(await planosDe(p.id)).toEqual([]);
  });

  it('paciente de outro consultório, id inválido ou código inexistente: não encontrado', async () => {
    const outro = await nutriComDpa(getDb(), getAuth());
    const alheio = await novoPaciente(getDb(), outro.ctx);
    for (const id of [alheio.id, 'x', randomUUID()]) {
      await expect(lista(id)).rejects.toThrow('notFound');
      await expect(previa(id, 'has-1800')).rejects.toThrow('notFound');
    }
    await expect(usarNoPacienteAction(alheio.id, await idDe('has-1800'))).rejects.toThrow('notFound');
    const p = await paciente();
    await expect(previa(p.id, 'nao-existe')).rejects.toThrow('notFound');
  });

  it('código descritivo ou id que não é uuid: não encontrado, sem erro de banco, e nada é criado', async () => {
    const p = await paciente();
    for (const x of ['has-1800', 'x', '00000000-0000-0000-0000-00000000000', "'; drop", `${await idDe('has-1800')}x`]) {
      await expect(previaNaRota(p.id, x), x).rejects.toThrow('notFound');
      expect(await usarNoPacienteAction(p.id, x), x).toEqual({ erro: 'Este plano saiu da biblioteca. Escolha outro.' });
    }
    expect(await planosDe(p.id)).toEqual([]);
  });

  it('plano retirado entre a prévia e o clique: a mensagem volta para a tela e nada é criado', async () => {
    const p = await paciente();
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = 'sai'`);
    await expect(previa(p.id, 'sai')).rejects.toThrow('notFound'); // a prévia aberta pelo id do plano retirado
    expect(await usar(p.id, 'sai')).toEqual({ erro: 'Este plano saiu da biblioteca. Escolha outro.' });
    expect(await planosDe(p.id)).toEqual([]);
  });

  it('recepção e sem sessão não veem as telas nem usam', async () => {
    const p = await paciente();
    const recepcao = await recepcaoComLogin(getDb(), getAuth(), N.tenantId);
    for (const [cookie, destino] of [[recepcao.cookie, /redirect \/painel\/sem-permissao/], ['', /redirect \/entrar/]] as const) {
      req.headers = new Headers(cookie ? { cookie } : {});
      await expect(lista(p.id)).rejects.toThrow(destino);
      await expect(previa(p.id, 'has-1800')).rejects.toThrow(destino);
      await expect(usarNoPacienteAction(p.id, await idDe('has-1800'))).rejects.toThrow(destino);
    }
    expect(await planosDe(p.id)).toEqual([]);
  });

  it('usar abre o editor com a origem e a marca da IA; o app e o PDF do paciente têm o selo e não a origem', async () => {
    const p = await paciente();
    const { planId } = (await usar(p.id, 'has-1800')) as { planId: string };
    const h = await editor(p.id, planId);
    expect(h).toContain('Criado a partir da Biblioteca NutriDeby (versão 1)');
    expect((await carregarPlano(N.ctx, planId, getDb()))!.iaOrigemEm).not.toBeNull(); // o editor (aqui, simulado) mostra a marca com ela
    expect(texto(h)).toContain(`Criado a partir da Biblioteca NutriDeby (versão 1) · ${ADAPTAR}`); // enquanto é rascunho

    // a nutricionista dá o título dela: o que sobrar de "Biblioteca" no app ou no PDF seria a origem
    const rascunho = (await carregarPlano(N.ctx, planId, getDb()))!;
    await salvarRascunho(
      N.ctx,
      planId,
      {
        revisao: rascunho.revisao,
        envio: randomUUID(),
        titulo: 'Meu plano',
        metaKcal: '',
        mostrarCalorias: true,
        orientacoes: rascunho.orientacoes,
        refeicoes: rascunho.refeicoes.map((r) => ({
          id: r.id, nome: r.nome, horario: r.horario, observacao: r.observacao,
          itens: r.itens.map((i) => ({ id: i.id, foodId: i.foodId, quantidadeG: String(i.quantidadeG), medida: null, substituiItemId: i.substituiItemId })),
        })),
      },
      { db: getDb() },
    );
    await publicarPlano(N.ctx, p.id, planId, { db: getDb() });
    const app = await planoDoPaciente(ctxPaciente(N.tenantId, p.id), 'America/Sao_Paulo', { db: getDb() });
    expect(await editor(p.id, planId)).not.toContain(ADAPTAR); // publicado, a frase sai da linha de origem
    expect(JSON.stringify(app)).not.toContain(ADAPTAR);
    expect(app!.seloIa).toBe(true);
    expect(JSON.stringify(app)).not.toMatch(/biblioteca|has-1800|Hipertensão 1800/i);
    const publicado = (await carregarPlano(N.ctx, planId, getDb()))!;
    expect(publicado.biblioteca).toMatchObject({ codigo: 'has-1800' });
    const pdf = textoDoPdf(await renderizarPlano({ plano: publicado, nutricionista: { nome: 'Debby Silva', crn: null }, paciente: p.nome, data: '01/10/2026', cor: '#047857', logo: null }));
    expect(pdf).toContain('apoio de IA');
    expect(pdf).not.toContain('ponto de partida');
    expect(pdf).not.toMatch(/Biblioteca|has-1800|Hipertensão 1800/i);
  });
});
