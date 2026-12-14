import { arredondar, formatarDecimal } from '@/lib/numero';
import { formatarData } from '../datas';

type Ponto = { data: string; magra: number; gorda: number };
type Props = { id: string; titulo: string; unidade: string; casas: number; rotuloMagra: string; rotuloGorda: string; rotuloSoma: string; pontos: Ponto[] };

const L = 640;
const A = 240;
const M = { dir: 16, topo: 16, baixo: 32 };
/** Largura estimada de um dígito a 12 px, para dimensionar a margem esquerda pelo maior rótulo do eixo. */
const LARGURA_CARACTERE = 7.5;
/** Acima disto, só a primeira e a última data ficam escritas no eixo (as outras estão na dica e na tabela). */
const MAX_DATAS_NO_EIXO = 6;

/**
 * Barras empilhadas, uma por avaliação, em ordem cronológica: a massa magra embaixo (preenchida) e a massa gorda em cima
 * (só o contorno), de modo que a diferença não depende da cor. SVG renderizado no servidor, sem JS, no estilo do
 * `GraficoLinha`: só tokens de tema (`fill-marca`, `fill-cartao`, `stroke-marca`), dica nativa (<title>) com área de toque
 * de pelo menos 44 px de largura por barra quando cabe, e a tabela com os mesmos dados para leitor de tela e impressão.
 * O eixo começa em zero. Os valores são os digitados (sem classificação).
 */
export function GraficoEmpilhado({ id, titulo, unidade, casas, rotuloMagra, rotuloGorda, rotuloSoma, pontos }: Props) {
  if (pontos.length === 0) return null;
  const asc = [...pontos].sort((a, b) => a.data.localeCompare(b.data));
  const somas = asc.map((p) => p.magra + p.gorda);
  const topo = Math.max(...somas) * 1.1;
  const marcas = [...new Set([0, topo / 2, Math.max(...somas)].map((v) => arredondar(v, casas)))];
  const esq = Math.max(40, Math.ceil(Math.max(...marcas.map((v) => formatarDecimal(v, casas).length)) * LARGURA_CARACTERE) + 16);
  const passo = (L - esq - M.dir) / asc.length;
  const larg = Math.min(56, passo * 0.6);
  const y = (v: number) => M.topo + (1 - v / topo) * (A - M.topo - M.baixo);
  const fmt = (v: number) => `${formatarDecimal(v, casas)}${unidade ? ` ${unidade}` : ''}`;
  const nome = unidade ? `${titulo} (${unidade})` : titulo;
  const escreveData = (i: number) => asc.length <= MAX_DATAS_NO_EIXO || i === 0 || i === asc.length - 1;
  return (
    <figure className="space-y-2 text-suave">
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-labelledby={`${id}-titulo ${id}-desc`} className="h-auto w-full max-w-2xl">
        <title id={`${id}-titulo`}>{nome}</title>
        <desc id={`${id}-desc`}>{`${asc.length} avaliações, de ${formatarData(asc[0].data)} a ${formatarData(asc[asc.length - 1].data)}. Cada barra soma a ${rotuloMagra.toLowerCase()} e a ${rotuloGorda.toLowerCase()}.`}</desc>
        {marcas.map((v, i) => (
          <g key={i}>
            <line x1={esq} x2={L - M.dir} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.15} />
            <text x={esq - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="currentColor">{formatarDecimal(v, casas)}</text>
          </g>
        ))}
        {asc.map((p, i) => {
          const cx = esq + passo * (i + 0.5);
          const yMagra = y(p.magra);
          const yTopo = y(p.magra + p.gorda);
          return (
            <g key={p.data + i}>
              <rect x={cx - larg / 2} y={yMagra} width={larg} height={y(0) - yMagra} className="fill-marca" />
              <rect x={cx - larg / 2} y={yTopo} width={larg} height={yMagra - yTopo} strokeWidth={2} className="fill-cartao stroke-marca" />
              {escreveData(i) && <text x={cx} y={A - 8} textAnchor="middle" fontSize={12} fill="currentColor">{formatarData(p.data)}</text>}
              <rect x={cx - Math.max(larg, 22) / 2} y={M.topo} width={Math.max(larg, 22)} height={A - M.topo - M.baixo} fill="transparent">
                <title>{`${formatarData(p.data)}: ${rotuloMagra} ${fmt(p.magra)}; ${rotuloGorda} ${fmt(p.gorda)}`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="flex items-center gap-2">
          <svg width={16} height={16} aria-hidden="true"><rect x={1} y={1} width={14} height={14} className="fill-marca" /></svg>
          {rotuloMagra}
        </li>
        <li className="flex items-center gap-2">
          <svg width={16} height={16} aria-hidden="true"><rect x={2} y={2} width={12} height={12} strokeWidth={2} className="fill-cartao stroke-marca" /></svg>
          {rotuloGorda}
        </li>
      </ul>
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm">Ver os dados em tabela</summary>
        <table className="mt-2 text-left text-sm">
          <caption className="sr-only">{nome}</caption>
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">{rotuloMagra}</th>
              <th scope="col">{rotuloGorda}</th>
              <th scope="col">{rotuloSoma}</th>
            </tr>
          </thead>
          <tbody>
            {asc.map((p, i) => (
              <tr key={p.data + i}>
                <td>{formatarData(p.data)}</td>
                <td>{fmt(p.magra)}</td>
                <td>{fmt(p.gorda)}</td>
                <td>{fmt(arredondar(p.magra + p.gorda, casas))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
