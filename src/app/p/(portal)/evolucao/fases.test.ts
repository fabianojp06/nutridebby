import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ctxPaciente, novoPaciente, novoTenant } from '../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { anthropometry } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_POUCOS_DADOS } from '@/modules/pacientes/evolucao-regras';

// Plano 21 (T7, revisão): a diferença do app só compara a mesma fase (RN-345) — e, sem diferença, as medidas não somem.
// Aqui a página usa o evolucaoParaPaciente de verdade (banco do Testcontainers); só a sessão é simulada.
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date('2026-10-08T12:00:00Z'));
const sessao = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock('@/lib/paciente-session', () => ({ requirePaciente: async () => ({ ctx: sessao.ctx, tenant: { mostrarPercGorduraPaciente: false, fuso: 'America/Sao_Paulo' } }) }));
const { default: TodasAsMedidas } = await import('./page');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-10-08T12:00:00Z');

async function pagina(ctx: TenantContext) {
  sessao.ctx = ctx;
  return renderToStaticMarkup(await TodasAsMedidas());
}
const linha = (h: string, rotulo: string) => new RegExp(`<th scope="row">${rotulo}</th>(.*?)</tr>`).exec(h)?.[1] ?? null;

describe('/p/evolucao com a primeira e a última avaliação em fases diferentes', () => {
  it('gestante → adulto (gravadas pelo serviço): tabela e gráficos ficam; a linha sem diferença mostra "—"; nada revela a fase', async () => {
    const T = await novoTenant(db);
    const p = await novoPaciente(db, T.ctx);
    const reg = (v: Record<string, string>) => registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ alturaCm: '165', metodo: 'nenhum', ...v }), { db, now });
    const gestante = { fase: 'gestante', igSemanas: '20', igDias: '0', pesoPreGestacionalKg: '60' };
    await reg({ data: '2026-03-02', pesoKg: '66', circ_cintura: '90', ...gestante });
    await reg({ data: '2026-06-01', pesoKg: '70', circ_cintura: '92', ...gestante });
    await reg({ data: '2026-09-01', pesoKg: '62', circ_cintura: '80', fase: 'adulto' });
    const h = await pagina(ctxPaciente(T.tenantId, p.id));
    expect(h).not.toContain(MSG_POUCOS_DADOS);
    expect(h).toContain('<table');
    expect(linha(h, 'Peso \\(kg\\)')).toBe('<td>66,0</td><td>70,0</td><td>62,0</td><td>—</td>');
    expect(linha(h, 'Cintura \\(cm\\)')).toBe('<td>90,0</td><td>92,0</td><td>80,0</td><td>—</td>');
    expect(h).toContain('id="serie-peso-titulo"');
    expect(h).not.toMatch(/Gestante|gestante|Fases diferentes|Adulto/);
  });

  it('adulto → idoso pelo nascimento (linhas legadas, sem fase gravada): tabela e gráfico ficam, sem "Registre…"', async () => {
    const T = await novoTenant(db);
    const p = await novoPaciente(db, T.ctx, { dataNascimento: '1966-06-15' });
    const base = { tenantId: T.tenantId, patientId: p.id, alturaCm: 170 };
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(anthropometry).values([
          { ...base, data: '2026-01-10', pesoKg: 80 },
          { ...base, data: '2026-09-10', pesoKg: 78 },
        ]),
      db,
    );
    const h = await pagina(ctxPaciente(T.tenantId, p.id));
    expect(h).not.toContain(MSG_POUCOS_DADOS);
    expect(linha(h, 'Peso \\(kg\\)')).toBe('<td>80,0</td><td>78,0</td><td>—</td>');
    expect(h).toContain('id="serie-peso-titulo"');
    expect(h).not.toMatch(/Idoso|idoso|Adulto|Fases diferentes/);
  });
});
