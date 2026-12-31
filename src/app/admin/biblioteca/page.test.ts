import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, esvaziarBiblioteca, planoFicticioA } from '../../../../test/biblioteca';
import { bancoProprioParaDdl } from '../../../../test/ddl';
import { nutriComDpa } from '../../../../test/nutri';
import { criarEEntrar } from '../../../../test/sessao';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';

// A página pelo caminho real (requireUser → Postgres), num banco próprio: a biblioteca é da plataforma inteira.
const req = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => req.headers }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));

const owner = bancoProprioParaDdl();
beforeAll(() => esvaziarBiblioteca(owner.pool));
beforeAll(() => {
  process.env.DATABASE_URL = owner.appUrl; // antes do primeiro getDb()
});
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

const { default: BibliotecaDoAdmin } = await import('./page');
const pagina = async () => renderToStaticMarkup(await BibliotecaDoAdmin());
let admin = '';
beforeAll(async () => {
  admin = (await criarEEntrar(getDb(), getAuth(), { appRole: 'admin', twoFactorEnabled: true })).cookie;
});
const como = (cookie: string) => {
  req.headers = new Headers(cookie ? { cookie } : {});
};

describe('/admin/biblioteca', () => {
  it('exige admin: sem sessão vai para a entrada; a nutricionista não vê', async () => {
    como('');
    await expect(pagina()).rejects.toThrow('redirect /entrar');
    como((await nutriComDpa(getDb(), getAuth())).cookie);
    await expect(pagina()).rejects.toThrow('redirect ');
  });

  it('biblioteca vazia', async () => {
    como(admin);
    const h = await pagina();
    expect(h).toContain('>Biblioteca NutriDeby</h1>');
    expect(h).toContain('Nenhum plano na biblioteca.');
  });

  it('um item por plano, com os usos por ação e o retirado marcado', async () => {
    await carregarBiblioteca(owner.pool, [
      aprovadoComCodigo({ ...planoFicticioA(), titulo: 'Plano no ar', energiaKcal: 1800 }, 'no-ar'),
      aprovadoComCodigo({ ...planoFicticioA(), titulo: 'Plano antigo', energiaKcal: 1600 }, 'antigo'),
    ]);
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = 'antigo'`);
    // valores diferentes por plano e por ação: cada um tem de cair no seu lugar
    for (const [codigo, acao, total] of [['no-ar', 'paciente', 7], ['no-ar', 'modelo', 3], ['antigo', 'paciente', 2], ['antigo', 'modelo', 5]] as const) {
      await owner.pool.query(
        // o gatilho do contador só aceita a sessão nutri: o dono liga o papel na própria instrução
        `with papel as (select set_config('app.role', 'nutri', true)) insert into biblioteca_usos (plano_id, dia, acao, total)
         select p.id, '2000-01-01', $2, $3 from biblioteca_planos p, papel where p.codigo = $1`,
        [codigo, acao, total],
      );
    }
    como(admin);
    const itens = [...(await pagina()).matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    expect(itens).toEqual([
      'Plano no ar 1800 kcal · no-ar Em pacientes 7 Em modelos 3',
      'Plano antigo 1600 kcal · antigo · Retirado Em pacientes 2 Em modelos 5',
    ]);
  });
});
