import { afterAll, describe, expect, it } from 'vitest';
import { lerMigrations, lerPlanos } from '../../scripts/biblioteca/arquivos';
import { bancoProprioParaDdl } from '../../test/ddl';
import { makeDb } from '../../test/db';
import { aprovacaoValida, CABECALHO_DA_CARGA } from '@/modules/biblioteca/conferencia';
import { bibliotecaAberta, buscarNaBiblioteca } from '@/modules/biblioteca/consulta';

// BB-14: o que as migrations de carga deixam no banco é o que a nutricionista aprovou em conteudo/biblioteca/planos.
const owner = bancoProprioParaDdl();
const aprovados = lerPlanos().flatMap(({ conteudo: p }) => (p && aprovacaoValida(p) ? [p] : []));

const linhas = async () => ({
  planos: (await owner.pool.query('select * from biblioteca_planos order by codigo')).rows,
  refeicoes: (await owner.pool.query('select * from biblioteca_refeicoes order by id')).rows,
  itens: (await owner.pool.query('select * from biblioteca_itens order by id')).rows,
});

describe('carga da Biblioteca NutriDeby (BB-14)', () => {
  let app: ReturnType<typeof makeDb> | undefined;
  afterAll(async () => { await app?.pool.end(); });

  it('todo plano aprovado está no banco, com o hash, a versão e todas as refeições e itens aprovados', async () => {
    expect(aprovados.length).toBeGreaterThanOrEqual(20);
    const { rows } = await owner.pool.query(
      `select p.codigo, p.hash, p.versao, p.energia_kcal, p.contem, p.orientacoes, p.retirado_em, count(distinct r.id)::int refeicoes, count(i.id)::int itens
         from biblioteca_planos p join biblioteca_refeicoes r on r.plano_id = p.id join biblioteca_itens i on i.refeicao_id = r.id
        group by p.id order by p.codigo`,
    );
    expect(rows).toEqual(
      aprovados
        .map((p) => ({
          codigo: p.codigo, hash: p.aprovacao!.hash, versao: p.versao, energia_kcal: p.energiaKcal, contem: p.contem, orientacoes: p.orientacoes, retirado_em: null,
          refeicoes: p.refeicoes.length, itens: p.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes])).length,
        }))
        .sort((a, b) => (a.codigo < b.codigo ? -1 : 1)),
    );
  });

  it('a biblioteca abre para a nutricionista com todos eles', async () => {
    app = makeDb(owner.appUrl);
    expect(await bibliotecaAberta(app.db)).toBe(true);
    expect((await buscarNaBiblioteca({}, {}, app.db)).length).toBe(aprovados.length);
  });

  it('as cargas repetidas, na ordem das migrations, deixam as mesmas linhas', async () => {
    const cargas = lerMigrations().filter((m) => m.conteudo.startsWith(CABECALHO_DA_CARGA)).sort((a, b) => (a.arquivo < b.arquivo ? -1 : 1));
    expect(cargas.map((c) => c.arquivo)).toContain('drizzle/0181_seed_biblioteca.sql');
    const antes = await linhas();
    for (const c of cargas) for (const s of c.conteudo.split('--> statement-breakpoint')) await owner.pool.query(s);
    expect(await linhas()).toEqual(antes);
  });
});
