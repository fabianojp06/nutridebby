import path from 'node:path';
import { gerarRelatoriosBia } from '@/modules/ia/avaliacao/relatorios-bia-ficticios';

/**
 * `pnpm ia:relatorios-bia [pasta]` — Plano 21B (T10, CS-640): gera os 20 relatórios fictícios da balança e os gabaritos
 * (padrão: `<IA_AVALIACAO_DIR ou ../nutridebby-avaliacao-ia>/bia`, fora do repositório). Sem rede, sem custo.
 */
const dir = path.resolve(process.argv[2] ?? path.join(process.env.IA_AVALIACAO_DIR ?? '../nutridebby-avaliacao-ia', 'bia'));
const raiz = path.resolve('.');
if (dir === raiz || dir.startsWith(raiz + path.sep)) {
  console.error('Escolha uma pasta FORA do repositório (os relatórios não entram no git).');
  process.exit(1);
}
const arquivos = await gerarRelatoriosBia(dir);
console.info(`${arquivos.length} relatórios fictícios gravados em ${dir}`);
