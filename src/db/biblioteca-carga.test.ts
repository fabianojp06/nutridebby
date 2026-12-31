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

  it('todo plano aprovado está no banco como a nutricionista aprovou: textos, refeições, alimentos, gramas, medidas e trocas', async () => {
    expect(aprovados.length).toBeGreaterThanOrEqual(20);
    // `retirado_em` fica fora: retirar um plano (migration própria) não muda o que foi aprovado
    const planos = (
      await owner.pool.query(
        `select id, codigo, tipo, titulo, descricao, objetivo, condicao, padrao, publico, energia_kcal, contem, orientacoes, fontes, versao, hash, revisado_por, crn, revisado_em::text
           from biblioteca_planos order by codigo collate "C"`,
      )
    ).rows;
    const itens = (
      await owner.pool.query(
        `select r.plano_id, r.ordem as refeicao, r.nome, to_char(r.horario, 'HH24:MI') as horario, r.observacao, f.fonte, f.fonte_ref, i.quantidade_g::float8 as gramas, i.medida, pr.ordem as troca_de, i.ordem
           from biblioteca_refeicoes r join biblioteca_itens i on i.refeicao_id = r.id join foods f on f.id = i.food_id left join biblioteca_itens pr on pr.id = i.substitui_item_id
          order by r.plano_id, r.ordem, i.ordem`,
      )
    ).rows;
    const noBanco = planos.map(({ id, ...p }) => ({ ...p, itens: itens.filter((i) => i.plano_id === id).map(({ plano_id, ...i }) => (void plano_id, i)) }));

    const esperado = [...aprovados]
      .sort((a, b) => (a.codigo < b.codigo ? -1 : 1))
      .map((p) => ({
        codigo: p.codigo, tipo: p.tipo, titulo: p.titulo, descricao: p.descricao, objetivo: p.objetivo, condicao: p.condicao, padrao: p.padrao, publico: p.publico,
        energia_kcal: p.energiaKcal, contem: p.contem, orientacoes: p.orientacoes, fontes: p.fontes, versao: p.versao,
        hash: p.aprovacao!.hash, revisado_por: p.aprovacao!.por, crn: p.aprovacao!.crn, revisado_em: p.aprovacao!.em,
        itens: p.refeicoes.flatMap((r, refeicao) => {
          let ordem = 0;
          return r.itens.flatMap((principal) => {
            const daTroca = ordem;
            return [principal, ...principal.substituicoes].map((i, k) => ({
              refeicao, nome: r.nome, horario: r.horario, observacao: r.observacao, fonte: i.alimento.fonte, fonte_ref: String(i.alimento.ref),
              gramas: i.gramas, medida: i.medida, troca_de: k === 0 ? null : daTroca, ordem: ordem++,
            }));
          });
        }),
      }));
    expect(noBanco).toEqual(esperado);
  });

  it('a biblioteca abre para a nutricionista com todos os que não foram retirados', async () => {
    app = makeDb(owner.appUrl);
    const noAr = (await owner.pool.query('select codigo from biblioteca_planos where retirado_em is null')).rows.map((r) => r.codigo as string);
    expect(noAr.length).toBeGreaterThan(0);
    expect(await bibliotecaAberta(app.db)).toBe(true);
    expect((await buscarNaBiblioteca({}, {}, app.db)).map((p) => p.codigo).sort()).toEqual(noAr.sort());
  });

  it('as cargas repetidas, na ordem das migrations, deixam as mesmas linhas', async () => {
    const cargas = lerMigrations().filter((m) => m.conteudo.startsWith(CABECALHO_DA_CARGA)).sort((a, b) => (a.arquivo < b.arquivo ? -1 : 1));
    expect(cargas.map((c) => c.arquivo)).toContain('drizzle/0181_seed_biblioteca.sql');
    const antes = await linhas();
    for (const c of cargas) for (const s of c.conteudo.split('--> statement-breakpoint')) await owner.pool.query(s);
    expect(await linhas()).toEqual(antes);
  });
});
