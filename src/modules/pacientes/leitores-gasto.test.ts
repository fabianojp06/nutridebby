import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Plano 21 (T10, R-338, DEP-AF4, RN-358): `energy_calcs.tmb` e `fator_atividade` passam a aceitar nulo (EER, que dá o GET
 * direto). O tipo `number | null` obriga o compilador nos leitores tipados; esta busca pega o resto: toda leitura de `.tmb`
 * ou `.fatorAtividade` em `src/` (fora dos testes) está num arquivo conhecido que trata o nulo, e toda conta ou formatação
 * desses campos (`kcal(c.tmb)`, `Math.round(c.tmb)`, `formatarDecimal(c.fatorAtividade, 2)`…) tem a guarda `=== null` na
 * mesma linha. Arquivo novo com leitura → falha com o nome: confira o nulo e acrescente aqui.
 */
const LEITORES_CONHECIDOS: Record<string, string> = {
  'src/app/painel/pacientes/[id]/gasto-energetico/actions.ts': 'repassa o retorno de salvarCalculo (number | null)',
  'src/app/painel/pacientes/[id]/gasto-energetico/page.tsx': '"—" no EER',
  'src/app/painel/pacientes/[id]/gasto-energetico/calculo-form.tsx': 'mensagem de sucesso sem TMB no EER',
  'src/modules/ia/resumo-dados.ts': 'tmb_kcal e fator_atividade nulos no EER (RN-346)',
  'src/db/schema/pacientes.ts': 'CHECKs da §9.4',
  'src/modules/pacientes/prontuario-pdf.tsx': 'o EER sai sem fator e sem TMB (RN-354)',
  'src/modules/pacientes/exportacao-job.ts': 'tmbKcal e fatorAtividade number | null',
  'src/modules/pacientes/gasto-energetico.ts': 'a TMB do EER é nula (calcularGasto)',
};

const raiz = path.resolve(__dirname, '../../..');
const arquivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const f = path.join(dir, n);
    if (statSync(f).isDirectory()) return arquivos(f);
    return /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [f] : [];
  });

const LEITURA = /\.(tmb|fatorAtividade)\b/;
/** Uma chamada que recebe o campo direto: `kcal(c.tmb)`, `Math.round(c.tmb)`, `formatarDecimal(c.fatorAtividade, 2)`. */
const CONTA = /\w+\(\s*[\w.!?]*\.(tmb|fatorAtividade)\b/;

describe('Plano 21 (R-338): leitores de energy_calcs.tmb e fatorAtividade tratam o nulo do EER', () => {
  const ocorrencias = arquivos(path.join(raiz, 'src')).flatMap((f) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .map((linha, i) => ({ arquivo: path.relative(raiz, f), linha: i + 1, texto: linha }))
      .filter((o) => LEITURA.test(o.texto)),
  );

  it('toda leitura está num arquivo conhecido (arquivo novo → confira o nulo e acrescente em LEITORES_CONHECIDOS)', () => {
    expect(ocorrencias.length, 'a busca acha os leitores de hoje (controle positivo)').toBeGreaterThan(8);
    const novos = [...new Set(ocorrencias.map((o) => o.arquivo))].filter((a) => !(a in LEITORES_CONHECIDOS));
    expect(novos).toEqual([]);
    // a lista não guarda arquivo que deixou de ler (senão ela vira uma permissão em branco)
    const semLeitura = Object.keys(LEITORES_CONHECIDOS).filter((a) => !ocorrencias.some((o) => o.arquivo === a));
    expect(semLeitura).toEqual([]);
  });

  it('toda conta ou formatação de .tmb/.fatorAtividade tem a guarda do nulo na mesma linha', () => {
    const contas = ocorrencias.filter((o) => CONTA.test(o.texto) && !o.arquivo.startsWith('src/db/schema/'));
    expect(contas.length, 'há contas a conferir (controle positivo)').toBeGreaterThan(3);
    expect(contas.filter((o) => !/=== null/.test(o.texto)).map((o) => `${o.arquivo}:${o.linha}`)).toEqual([]);
  });
});
