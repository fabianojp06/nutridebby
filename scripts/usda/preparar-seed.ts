import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { lerCsv } from '../../src/lib/csv';
import {
  converterUsda,
  paraCsvAlimentos,
  paraCsvExclusoes,
  paraCsvNomes,
  USDA_FONTE,
  type LinhaMapaGrupo,
  type LinhaMapaNutriente,
  type LinhaNome,
} from '../../src/modules/alimentos/usda';
import { lerConjuntosDaUsda, pastaDaUsda, zipsDaUsdaPresentes } from './fdc';

// Uso: pnpm usda:preparar (zips em USDA_FONTE_DIR ou na pasta padrão de USDA_FONTE). Refaz os CSVs de seeds/ (RN-231):
// usda-alimentos.csv e usda-exclusoes.csv (gerados) e usda-nomes-pt.csv (mantém a tradução já feita; linha nova sem
// tradução). Os mapas usda-nutrientes.csv e usda-grupos.csv são editados à mão (revisáveis por PR).
if (!zipsDaUsdaPresentes()) throw new Error(`Zips da USDA não encontrados em ${pastaDaUsda()} (baixe de ${USDA_FONTE.url})`);
const ler = <T>(arquivo: string) => lerCsv(readFileSync(arquivo, 'utf8')) as T[];
const nomes = existsSync(USDA_FONTE.nomes) ? ler<LinhaNome>(USDA_FONTE.nomes) : [];
const { alimentos, exclusoes } = converterUsda(lerConjuntosDaUsda(), ler<LinhaMapaNutriente>(USDA_FONTE.nutrientes), ler<LinhaMapaGrupo>(USDA_FONTE.grupos), nomes);
writeFileSync(USDA_FONTE.nomes, paraCsvNomes(alimentos));
writeFileSync(USDA_FONTE.exclusoes, paraCsvExclusoes(exclusoes));
const faltam = alimentos.filter((a) => !a.nome).length;
if (faltam) {
  console.error(`${faltam} de ${alimentos.length} nomes sem tradução em ${USDA_FONTE.nomes}: traduza e rode de novo`);
  process.exit(1);
}
writeFileSync(USDA_FONTE.alimentos, paraCsvAlimentos(alimentos));
console.log(`${alimentos.length} alimentos da USDA em ${USDA_FONTE.alimentos}; ${exclusoes.length} exclusões em ${USDA_FONTE.exclusoes}`);
