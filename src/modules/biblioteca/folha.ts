/** Folha de revisão (HTML) que a nutricionista lê antes de aprovar um plano ou uma ficha. Puro; todo texto é escapado. */
import { FONTES } from '@/modules/alimentos/fontes';
import { textoMedida } from '@/modules/alimentos/medidas-constantes';
import { gTexto, kcalTexto, quantidadeDoItem } from '@/modules/plano-alimentar/calculo';
import { chaveDoAlimento, type BaseDeAlimentos } from './base';
import { aprovacaoValida, avaliarCriterios, conferirPlano, faixaTexto, hashDoConteudo, NOME_DO_CRITERIO, totaisDoPlano } from './conferencia';
import { ROTULOS, type FichaDeCriterios, type ItemConteudo, type PlanoConteudo } from './ficha';

const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const lista = (itens: string[], vazio = 'Nada.') => (itens.length ? `<ul>${itens.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : `<p>${vazio}</p>`);
const secao = (titulo: string, corpo: string) => `<h2>${esc(titulo)}</h2>${corpo}`;
const tabela = (cab: string[], linhas: string[][]) =>
  `<table><tr>${cab.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${linhas.map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;
const pagina = (titulo: string, corpo: string) =>
  `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(titulo)}</title><style>body{font-family:sans-serif;max-width:60rem;margin:auto;padding:1rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px;text-align:left}</style></head><body><h1>${esc(titulo)}</h1>${corpo}</body></html>\n`;

const assinatura = (c: PlanoConteudo | FichaDeCriterios) =>
  `<p>Impressão digital (hash): <code>${hashDoConteudo(c)}</code><br>Aprovação: ${
    aprovacaoValida(c) ? esc(`${c.aprovacao!.por} (${c.aprovacao!.crn}) em ${c.aprovacao!.em}`) : 'pendente'
  }</p>`;

export function htmlDoPlano(p: PlanoConteudo, ficha: FichaDeCriterios, base: BaseDeAlimentos): string {
  const nome = (i: Omit<ItemConteudo, 'substituicoes'>) => base.get(chaveDoAlimento(i.alimento))?.nome ?? `alimento desconhecido (${chaveDoAlimento(i.alimento)})`;
  const linha = (i: Omit<ItemConteudo, 'substituicoes'>, rotulo: string) => [
    `${rotulo}${nome(i)}`,
    quantidadeDoItem({ quantidadeG: i.gramas, medidaCaseiraTxt: i.medida ? textoMedida(i.medida.qtd, i.medida) : null }),
  ];
  const { erros, avisos } = conferirPlano(p, ficha, base);
  const t = totaisDoPlano(p, base);
  const usaUsda = p.refeicoes.some((r) => r.itens.some((i) => [i, ...i.substituicoes].some((x) => x.alimento.fonte === 'usda')));
  const criterios = avaliarCriterios(p, ficha, base).map((c) => [
    NOME_DO_CRITERIO[c.nutriente],
    faixaTexto(c),
    c.valor !== null ? gTexto(c.valor) : c.parcial !== null ? `pelo menos ${gTexto(c.parcial)}` : '—',
    `${c.situacao === 'nao_calculado' ? 'não calculado' : c.situacao}${c.semValor.length ? ` (sem valor: ${c.semValor.join('; ')})` : ''}`,
  ]);
  // cada alimento uma vez, principal ou substituição, para a nutricionista conferir o mapa de alergênicos
  const chaves = new Set(p.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes].map((x) => chaveDoAlimento(x.alimento)))));
  const alergenicos = [...chaves].map((c) => {
    const a = base.get(c);
    const doMapa = a?.alergenicos;
    return [a?.nome ?? `alimento desconhecido (${c})`, !doMapa ? 'sem mapa' : doMapa.map((x) => ROTULOS.alergenico[x]).join(', ') || 'nenhum'];
  });
  return pagina(
    p.titulo,
    [
      `<p>${esc(p.descricao)}</p><p>Código ${esc(p.codigo)}, versão ${esc(p.versao)}. ${esc(ROTULOS.objetivo[p.objetivo])}${p.condicao ? `, ${esc(ROTULOS.condicao[p.condicao])}` : ''}, ${esc(ROTULOS.padrao[p.padrao])}, ${esc(p.publico)}. Referência: ${esc(p.energiaKcal)} kcal.</p>`,
      secao('Conferência', `<h3>Erros</h3>${lista(erros)}<h3>Avisos</h3>${lista(avisos)}`),
      ...p.refeicoes.map((r) =>
        secao(
          `${r.horario} ${r.nome}`,
          `${r.observacao ? `<p>${esc(r.observacao)}</p>` : ''}${tabela(
            ['Alimento', 'Quantidade'],
            r.itens.flatMap((i) => [linha(i, ''), ...i.substituicoes.map((s) => linha(s, 'ou: '))]),
          )}`,
        ),
      ),
      secao(
        'Totais (só itens principais)',
        tabela(['Energia', 'Proteína', 'Carboidrato', 'Gordura', 'Fibra*'], [[`${kcalTexto(t.kcal)} kcal`, `${gTexto(t.proteinaG)} g`, `${gTexto(t.carboidratoG)} g`, `${gTexto(t.lipidioG)} g`, `${gTexto(t.fibraG)} g`]]) +
          '<p>* Alimento sem valor de fibra na tabela fica fora da soma.</p>',
      ),
      secao(
        'Critérios',
        `${tabela(['Critério', 'Faixa', 'Calculado', 'Situação'], criterios)}<p>O sódio dos alimentos não inclui o sal de preparo. Sal de preparo: ${esc(ficha.salDePreparo)}</p>`,
      ),
      secao('Não calculados pelo sistema', lista(ficha.naoCalculados)),
      secao('Contém', lista(p.contem.map((x) => ROTULOS.alergenico[x] ?? x), 'Nenhum dos alergênicos da lista.')),
      secao('Alergênicos por alimento', tabela(['Alimento', 'Alergênicos mapeados'], alergenicos)),
      secao('Orientações', `<p style="white-space:pre-wrap">${esc(p.orientacoes)}</p>`),
      secao('Fontes', lista([...p.fontes, FONTES.taco.citacao, ...(usaUsda ? [FONTES.usda.citacao] : [])])),
      assinatura(p),
    ].join(''),
  );
}

export function htmlDaFicha(f: FichaDeCriterios): string {
  return pagina(
    `Ficha de critérios: ${f.tipo}`,
    [
      secao('Critérios', tabela(['Critério', 'Faixa'], f.criterios.map((c) => [NOME_DO_CRITERIO[c.nutriente], faixaTexto(c)]))),
      secao('Substituições', `<p>Diferença máxima de energia: ${esc(f.difMaxSubstituicaoPct)}%.</p>`),
      secao('Sal de preparo', `<p>${esc(f.salDePreparo)}</p>`),
      secao('Não calculados pelo sistema', lista(f.naoCalculados)),
      secao('Fontes', lista(f.fontes)),
      assinatura(f),
    ].join(''),
  );
}
