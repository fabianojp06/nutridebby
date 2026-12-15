import { Circle, Document, Ellipse, G, Image, Line, Page, Path, Polyline, Rect, StyleSheet, Svg, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { casasDecimais, formatarDecimal } from '@/lib/numero';
import { MSG_RELATORIO, type RelatorioMontado } from './relatorio-composicao-regras';
import { paraWinAnsi as w } from './prontuario-pdf';

/**
 * Entrega 2 da proposta "Relatório de composição corporal": o PDF só da nutricionista, 3 folhas A4 (modelo aprovado em
 * 14/12/2026). Só o worker importa este arquivo (@react-pdf/renderer fica fora do grafo do Next; guarda em exportacao.test.ts).
 * Helvetica padrão (a do PDF do plano; todo texto passa por `paraWinAnsi`). Gráficos e silhueta em <Svg> vetorial, com a
 * geometria do modelo. As cores são do DOCUMENTO (as do modelo), não do tema do app; nenhuma cor muda com o valor
 * (AF-D50, C-333: sem classificação nem faixa ideal).
 */
export type DadosDoPdfRelatorio = {
  relatorio: RelatorioMontado;
  marca: { nome: string; nutricionista: string | null; crn: string | null; logo: Buffer | null };
  paciente: string;
  /** dd/mm/aaaa no fuso do consultório. */
  geradoEm: string;
  orientacao: string | null;
};

const VERDE = '#14584a';
const VERDE_FAIXA = '#0f4a3e';
const LINHA = '#1d6b5a';
const MAGRA = '#3f7f6f';
const GORDA = '#d9a441';
const TEXTO = '#14211d';
const SUAVE = '#4b5c55';
const BORDA = '#d3ddd7';
const FUNDO = '#eef3f0';
const CORPO = '#e6efe9';
const CONTORNO = '#9db3aa';
const LARGURA = 595.28;
const MARGEM = 30;
const UTIL = LARGURA - 2 * MARGEM;

const s = StyleSheet.create({
  pagina: { fontFamily: 'Helvetica', fontSize: 9, color: TEXTO, lineHeight: 1.3, paddingBottom: 40 },
  hero: { backgroundColor: VERDE, color: '#ffffff', paddingHorizontal: MARGEM, paddingTop: 20, paddingBottom: 14, flexDirection: 'row', justifyContent: 'space-between' },
  heroCompacto: { backgroundColor: VERDE, color: '#ffffff', paddingHorizontal: MARGEM, paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  marca: { flexDirection: 'row', alignItems: 'center' },
  logo: { width: 34, height: 34, objectFit: 'contain', marginRight: 8, backgroundColor: '#ffffff' },
  nomeConsultorio: { fontFamily: 'Helvetica-Bold', fontSize: 12, lineHeight: 1.2, marginBottom: 2, color: '#ffffff' },
  pequeno: { fontSize: 8, color: '#d6e6df' },
  titulo: { fontFamily: 'Helvetica-Bold', fontSize: 20, color: '#ffffff', marginTop: 10 },
  direita: { alignItems: 'flex-end', maxWidth: 200 },
  faixa: { backgroundColor: VERDE_FAIXA, color: '#ffffff', paddingHorizontal: MARGEM, paddingVertical: 6, flexDirection: 'row', justifyContent: 'space-between', fontSize: 8.5 },
  corpo: { paddingHorizontal: MARGEM, paddingTop: 14 },
  h3: { fontFamily: 'Helvetica-Bold', fontSize: 12, marginTop: 12, marginBottom: 3 },
  sub: { fontSize: 8.5, color: SUAVE, marginBottom: 6 },
  cartoes: { flexDirection: 'row', marginTop: 4 },
  cartao: { flexGrow: 1, flexBasis: 0, borderWidth: 0.75, borderColor: BORDA, borderRadius: 6, padding: 7, marginRight: 6 },
  cartaoRotulo: { fontSize: 8, color: SUAVE },
  cartaoValor: { fontFamily: 'Helvetica-Bold', fontSize: 17, lineHeight: 1.15, marginTop: 2, marginBottom: 2 },
  cartaoUn: { fontSize: 9, color: SUAVE },
  cartaoDif: { fontSize: 7.5, lineHeight: 1.25, color: SUAVE, marginTop: 2 },
  barra: { flexDirection: 'row', height: 20, borderRadius: 5, overflow: 'hidden', marginTop: 4 },
  legenda: { flexDirection: 'row', marginTop: 4, fontSize: 8.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  chip: { backgroundColor: FUNDO, borderRadius: 6, padding: 7, marginRight: 6, marginBottom: 6, minWidth: 110 },
  chipRotulo: { fontSize: 7.5, color: SUAVE, fontFamily: 'Helvetica-Bold' },
  chipValor: { fontFamily: 'Helvetica-Bold', fontSize: 12, marginTop: 2 },
  tabela: { marginTop: 4 },
  tr: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: BORDA, paddingVertical: 3 },
  trCab: { flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: CONTORNO, paddingVertical: 3 },
  th: { fontFamily: 'Helvetica-Bold', fontSize: 7.5, color: SUAVE },
  trMedida: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: BORDA, paddingVertical: 1, fontSize: 7 },
  orientacao: { borderWidth: 0.75, borderColor: CONTORNO, borderStyle: 'dashed', borderRadius: 6, padding: 8, marginTop: 4, fontSize: 9, lineHeight: 1.25 },
  rodape: { position: 'absolute', top: 807.89, left: 0, right: 0, paddingHorizontal: MARGEM, flexDirection: 'row', justifyContent: 'space-between', fontSize: 8, color: SUAVE, borderTopWidth: 0.5, borderTopColor: BORDA, paddingTop: 5 },
});

const num = (v: number, casas: number) => formatarDecimal(v, casas);

function Topo({ d, completo }: { d: DadosDoPdfRelatorio; completo: boolean }) {
  const r = d.relatorio;
  const dir = (
    <View style={s.direita}>
      <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 10 }}>{w(d.paciente)}</Text>
      <Text style={s.pequeno}>{w(completo ? `${r.faseRotulo} · avaliação de ${r.dataAtual}` : `Avaliação de ${r.dataAtual}`)}</Text>
    </View>
  );
  const marca = (
    <View style={s.marca}>
      {/* eslint-disable-next-line jsx-a11y/alt-text -- o Image do @react-pdf não é <img> e não tem alt */}
      {d.marca.logo ? <Image src={d.marca.logo} style={s.logo} /> : null}
      <View>
        <Text style={s.nomeConsultorio}>{w(d.marca.nome)}</Text>
        {completo ? <Text style={s.pequeno}>{w([d.marca.nutricionista, d.marca.crn].filter(Boolean).join(' · '))}</Text> : null}
      </View>
    </View>
  );
  if (!completo)
    return (
      <View style={s.heroCompacto}>
        {marca}
        {dir}
      </View>
    );
  return (
    <>
      <View style={s.hero}>
        <View>
          {marca}
          <Text style={s.titulo}>{MSG_RELATORIO.titulo}</Text>
        </View>
        {dir}
      </View>
      <View style={s.faixa}>
        <Text>{w([r.metodo === 'nenhum' ? null : r.metodoRotulo, r.equipamento].filter(Boolean).join(' · '))}</Text>
        <Text>{w(`${r.avaliacoes} ${r.avaliacoes === 1 ? 'avaliação' : 'avaliações'} · ${r.primeiraData} a ${r.dataAtual}`)}</Text>
      </View>
    </>
  );
}

const Rodape = ({ n, esquerda, direita }: { n: number; esquerda?: string; direita: string }) => (
  <View style={s.rodape} fixed>
    <Text>{w(`Folha ${n} de 3${esquerda ? ` · ${esquerda}` : ''}`)}</Text>
    <Text>{w(direita)}</Text>
  </View>
);

/** A linha pequena do cartão: os pontos da série, do primeiro ao atual (vetorial). */
function Spark({ valores, largura = 96, altura = 26 }: { valores: number[]; largura?: number; altura?: number }) {
  if (valores.length < 2) return null;
  const lo = Math.min(...valores);
  const hi = Math.max(...valores);
  const r = hi - lo || 1;
  const pts = valores.map((v, i) => [4 + (i * (largura - 8)) / (valores.length - 1), altura - 4 - ((v - lo) / r) * (altura - 8)]);
  const ultimo = pts[pts.length - 1];
  return (
    <Svg viewBox={`0 0 ${largura} ${altura}`} style={{ width: largura, height: altura, marginTop: 3 }}>
      <Polyline points={pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} fill="none" stroke={LINHA} strokeWidth={1.6} />
      <Circle cx={ultimo[0]} cy={ultimo[1]} r={2.6} fill={LINHA} />
    </Svg>
  );
}

/** A silhueta do modelo aprovado (geometria exata de gen.py). */
function Silhueta() {
  const braco = 'M268,118 C248,122 236,138 232,160 C226,204 220,252 212,300 C208,322 206,338 218,342 C230,344 236,330 240,314 C250,270 258,228 266,192 Z';
  const perna = 'M266,380 L319,380 C319,432 316,470 312,502 C310,526 310,542 306,558 L278,558 C276,530 276,500 276,466 C274,430 269,404 266,380 Z';
  return (
    <G>
      <Ellipse cx={320} cy={48} rx={25} ry={31} fill={CORPO} stroke={CONTORNO} strokeWidth={1.5} />
      <Path d="M307,76 C307,90 305,96 300,102 L340,102 C335,96 333,90 333,76 Z" fill={CORPO} stroke={CONTORNO} strokeWidth={1.5} />
      <Path
        d="M268,116 C284,104 300,100 320,100 C340,100 356,104 372,116 C378,150 376,190 368,230 C364,262 360,290 366,320 C372,346 378,362 376,382 L264,382 C262,362 268,346 274,320 C280,290 276,262 272,230 C264,190 262,150 268,116 Z"
        fill={CORPO}
        stroke={CONTORNO}
        strokeWidth={1.5}
      />
      <Path d={braco} fill={CORPO} stroke={CONTORNO} strokeWidth={1.5} />
      <G transform="translate(640,0) scale(-1,1)">
        <Path d={braco} fill={CORPO} stroke={CONTORNO} strokeWidth={1.5} />
      </G>
      <Path d={perna} fill={CORPO} stroke={CONTORNO} strokeWidth={1.5} />
      <G transform="translate(640,0) scale(-1,1)">
        <Path d={perna} fill={CORPO} stroke={CONTORNO} strokeWidth={1.5} />
      </G>
    </G>
  );
}

/** id → [lado, y do rótulo, ponto no corpo], os de gen.py. */
const PONTOS: Record<string, { lado: 'L' | 'R'; y: number; marcador: [number, number] }> = {
  pescoco: { lado: 'L', y: 62, marcador: [320, 94] },
  peitoral: { lado: 'L', y: 135, marcador: [300, 165] },
  braco_relaxado_d: { lado: 'L', y: 208, marcador: [232, 182] },
  cintura: { lado: 'L', y: 281, marcador: [300, 252] },
  coxa_d: { lado: 'L', y: 430, marcador: [292, 422] },
  panturrilha_d: { lado: 'L', y: 505, marcador: [290, 500] },
  ombro: { lado: 'R', y: 100, marcador: [388, 122] },
  braco_relaxado_e: { lado: 'R', y: 178, marcador: [408, 182] },
  abdome: { lado: 'R', y: 258, marcador: [342, 290] },
  quadril: { lado: 'R', y: 338, marcador: [364, 352] },
  coxa_e: { lado: 'R', y: 430, marcador: [348, 422] },
  panturrilha_e: { lado: 'R', y: 505, marcador: [350, 500] },
};

function Mapa({ r }: { r: RelatorioMontado }) {
  const largura = UTIL - 15;
  return (
    <Svg viewBox="0 0 640 585" style={{ width: largura, height: (largura * 585) / 640, alignSelf: 'center' }}>
      <Silhueta />
      {r.mapa.map((p) => {
        const g = PONTOS[p.id];
        if (!g) return null;
        const [mx, my] = g.marcador;
        const esq = g.lado === 'L';
        const x = esq ? 204 : 436;
        const linha = esq ? `${x + 4},${g.y - 5} ${x + 16},${g.y - 5} ${mx},${my}` : `${x - 4},${g.y - 5} ${x - 16},${g.y - 5} ${mx},${my}`;
        return (
          <G key={p.id}>
            <Polyline points={linha} fill="none" stroke={LINHA} strokeWidth={1} />
            <Circle cx={mx} cy={my} r={4.5} fill={LINHA} stroke="#ffffff" strokeWidth={1.5} />
            <Text x={x} y={g.y - 9} textAnchor={esq ? 'end' : 'start'} style={{ fontSize: 12, fontFamily: 'Helvetica-Bold' }} fill={TEXTO}>
              {w(p.rotulo)}
            </Text>
            <Text x={x} y={g.y + 6} textAnchor={esq ? 'end' : 'start'} style={{ fontSize: 12, fontFamily: 'Helvetica' }} fill={TEXTO}>
              {w(p.atual)}
            </Text>
            {p.variacao ? (
              <Text x={x} y={g.y + 19} textAnchor={esq ? 'end' : 'start'} style={{ fontSize: 10.5, fontFamily: 'Helvetica' }} fill={SUAVE}>
                {w(p.variacao)}
              </Text>
            ) : null}
          </G>
        );
      })}
    </Svg>
  );
}

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function GraficoMassas({ e, compacto }: { e: NonNullable<RelatorioMontado['evolucaoMassas']>; compacto: boolean }) {
  const W = 640;
  const H = compacto ? 135 : 175;
  const ml = 46;
  const mr = 16;
  const mt = 12;
  const mb = 30;
  const pw = W - ml - mr;
  const ph = H - mt - mb;
  const maior = Math.max(...e.magra.map((m, i) => m + e.gorda[i]));
  const topo = Math.max(10, Math.ceil(maior / 10) * 10);
  const y = (v: number) => mt + ph - (v / topo) * ph;
  const n = e.datas.length;
  const bw = Math.min(70, (pw / n) * 0.5);
  const passo = topo > 100 ? 50 : topo > 50 ? 20 : 10;
  const marcas: number[] = [];
  for (let v = 0; v <= topo; v += passo) marcas.push(v);
  return (
    <Svg viewBox={`0 0 ${W} ${H}`} style={{ width: UTIL, height: (UTIL * H) / W }}>
      {marcas.map((v) => (
        <G key={v}>
          <Line x1={ml} x2={W - mr} y1={y(v)} y2={y(v)} stroke={BORDA} strokeWidth={1} />
          <Text x={ml - 6} y={y(v) + 4} textAnchor="end" style={{ fontSize: 11, fontFamily: 'Helvetica' }} fill={SUAVE}>
            {String(v)}
          </Text>
        </G>
      ))}
      {e.datas.map((d, i) => {
        const cx = ml + (pw / n) * (i + 0.5);
        const x = cx - bw / 2;
        const m = e.magra[i];
        const g = e.gorda[i];
        return (
          <G key={`${d}-${i}`}>
            <Rect x={x} y={y(m)} width={bw} height={(m / topo) * ph} fill={MAGRA} />
            <Rect x={x} y={y(m + g)} width={bw} height={(g / topo) * ph} fill={GORDA} />
            <Text x={cx} y={y(m) + 14} textAnchor="middle" style={{ fontSize: 11, fontFamily: 'Helvetica' }} fill="#ffffff">
              {num(m, 1)}
            </Text>
            <Text x={cx} y={y(m + g) + 13} textAnchor="middle" style={{ fontSize: 11, fontFamily: 'Helvetica' }} fill="#2b1d00">
              {num(g, 1)}
            </Text>
            <Text x={cx} y={H - mb + 16} textAnchor="middle" style={{ fontSize: 11, fontFamily: 'Helvetica' }} fill={TEXTO}>
              {dm(d)}
            </Text>
          </G>
        );
      })}
    </Svg>
  );
}

function GraficoGordura({ e, compacto }: { e: NonNullable<RelatorioMontado['evolucaoGordura']>; compacto: boolean }) {
  const W = 640;
  const H = compacto ? 92 : 115;
  const ml = 46;
  const mr = 16;
  const mt = 16;
  const mb = 26;
  const pw = W - ml - mr;
  const ph = H - mt - mb;
  const lo = Math.floor(Math.min(...e.valores) / 5) * 5 - 5;
  const hi = Math.ceil(Math.max(...e.valores) / 5) * 5 + 5;
  const y = (v: number) => mt + ph - ((v - lo) / (hi - lo)) * ph;
  const n = e.valores.length;
  const px = (i: number) => ml + (pw / n) * (i + 0.5);
  const marcas: number[] = [];
  for (let v = lo; v <= hi; v += 5) marcas.push(v);
  return (
    <Svg viewBox={`0 0 ${W} ${H}`} style={{ width: UTIL, height: (UTIL * H) / W }}>
      {marcas.map((v) => (
        <G key={v}>
          <Line x1={ml} x2={W - mr} y1={y(v)} y2={y(v)} stroke={BORDA} strokeWidth={1} />
          <Text x={ml - 6} y={y(v) + 4} textAnchor="end" style={{ fontSize: 11, fontFamily: 'Helvetica' }} fill={SUAVE}>
            {String(v)}
          </Text>
        </G>
      ))}
      {n > 1 ? <Polyline points={e.valores.map((v, i) => `${px(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} fill="none" stroke={LINHA} strokeWidth={2} /> : null}
      {e.valores.map((v, i) => (
        <G key={`${e.datas[i]}-${i}`}>
          <Circle cx={px(i)} cy={y(v)} r={3.5} fill={LINHA} />
          <Text x={px(i)} y={y(v) - 8} textAnchor="middle" style={{ fontSize: 11, fontFamily: 'Helvetica' }} fill={TEXTO}>
            {`${num(v, casasDecimais(v))}%`}
          </Text>
          <Text x={px(i)} y={H - mb + 16} textAnchor="middle" style={{ fontSize: 11, fontFamily: 'Helvetica' }} fill={TEXTO}>
            {dm(e.datas[i])}
          </Text>
        </G>
      ))}
    </Svg>
  );
}

function Folha1({ d }: { d: DadosDoPdfRelatorio }) {
  const r = d.relatorio;
  const cw = [150, 62, 62, 62, 84, 84];
  const cab = ['MEDIDA', 'PRIMEIRA', 'ANTERIOR', 'ATUAL', 'DIF. PRIMEIRA', 'DIF. ANTERIOR'];
  return (
    <Page size="A4" style={s.pagina}>
      <Topo d={d} completo />
      <View style={s.corpo}>
        <Text style={[s.h3, { marginTop: 0 }]}>Resumo da avaliação atual</Text>
        <Text style={s.sub}>{MSG_RELATORIO.somenteMesmoMetodo}</Text>
        <View style={s.cartoes}>
          {r.cartoes.map((c) => (
            <View key={c.id} style={s.cartao} wrap={false}>
              <Text style={s.cartaoRotulo}>{w(c.rotulo)}</Text>
              <Text style={s.cartaoValor}>
                {w(c.valor)} <Text style={s.cartaoUn}>{w(c.unidade)}</Text>
              </Text>
              {c.variacao ? <Text style={s.cartaoDif}>{w(c.variacao)}</Text> : null}
              <Spark valores={c.serie} />
            </View>
          ))}
        </View>

        {r.composicao ? (
          <View wrap={false}>
            <Text style={s.h3}>Composição do peso</Text>
            <View style={s.barra}>
              <View style={{ width: `${(r.composicao.fracaoGorda * 100).toFixed(2)}%`, backgroundColor: GORDA, justifyContent: 'center', paddingLeft: 6 }}>
                <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 8, color: '#2b1d00' }}>{w(r.composicao.gorda)}</Text>
              </View>
              <View style={{ flexGrow: 1, backgroundColor: MAGRA, justifyContent: 'center', paddingLeft: 6 }}>
                <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 8, color: '#ffffff' }}>{w(`Massa magra · ${r.composicao.magra}`)}</Text>
              </View>
            </View>
            <View style={s.legenda}>
              <Svg viewBox="0 0 8 8" style={{ width: 8, height: 8, marginRight: 4, marginTop: 2 }}><Rect x={0} y={0} width={8} height={8} fill={GORDA} /></Svg>
              <Text style={{ marginRight: 12 }}>Massa gorda</Text>
              <Svg viewBox="0 0 8 8" style={{ width: 8, height: 8, marginRight: 4, marginTop: 2 }}><Rect x={0} y={0} width={8} height={8} fill={MAGRA} /></Svg>
              <Text>Massa magra</Text>
            </View>
          </View>
        ) : null}

        {r.outros.length ? (
          <View wrap={false}>
            <Text style={s.h3}>Outros dados do equipamento</Text>
            <View style={s.chips}>
              {r.outros.map((o) => (
                <View key={o.rotulo} style={s.chip}>
                  <Text style={s.chipRotulo}>{w(o.rotulo.toUpperCase())}</Text>
                  <Text style={s.chipValor}>{w(o.valor)}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View wrap={false}>
          <Text style={s.h3}>Diferença entre avaliações</Text>
          <Text style={s.sub}>{MSG_RELATORIO.somenteMesmoMetodo}</Text>
          {r.diferencas.length === 0 ? (
            <Text>{MSG_RELATORIO.semComparacao}</Text>
          ) : (
            <View style={s.tabela}>
              <View style={s.trCab}>
                {cab.map((c, i) => (
                  <Text key={c} style={[s.th, { width: cw[i] }]}>{c}</Text>
                ))}
              </View>
              {r.diferencas.map((l) => (
                <View key={l.rotulo} style={s.tr}>
                  {[l.rotulo, l.primeira, l.anterior, l.atual, l.difPrimeira, l.difAnterior].map((t, i) => (
                    <Text key={i} style={{ width: cw[i] }}>{w(t)}</Text>
                  ))}
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
      <Rodape n={1} direita={MSG_RELATORIO.rodape1} />
    </Page>
  );
}

function Folha2({ d }: { d: DadosDoPdfRelatorio }) {
  const r = d.relatorio;
  const cw = [92, 36, 36, 91];
  return (
    <Page size="A4" style={s.pagina}>
      <Topo d={d} completo={false} />
      <View style={s.corpo}>
        <Text style={[s.h3, { marginTop: 0 }]}>Mapa de medidas corporais</Text>
        {r.medidas.length === 0 ? (
          <Text style={s.sub}>Esta avaliação não tem circunferências.</Text>
        ) : (
          <>
            <Text style={s.sub}>
              {w(`Medidas em cm, avaliação de ${r.dataAtual}. A variação (- menor, + maior) é desde a primeira avaliação do mesmo método e da mesma fase, em cm e em %. Sem classificação.`)}
            </Text>
            <Mapa r={r} />
            <Text style={s.h3}>Todas as medidas</Text>
            <View style={{ flexDirection: 'row' }}>
              {[r.medidas.slice(0, Math.ceil(r.medidas.length / 2)), r.medidas.slice(Math.ceil(r.medidas.length / 2))].map((metade, k) => (
                <View key={k} style={[s.tabela, { width: (UTIL - 12) / 2, marginRight: k === 0 ? 12 : 0 }]}>
                  <View style={s.trCab}>
                    {['MEDIDA', 'PRIM.', 'ATUAL', 'VARIAÇÃO'].map((c, i) => (
                      <Text key={c} style={[s.th, { width: cw[i], fontSize: 6.5 }]}>{w(c)}</Text>
                    ))}
                  </View>
                  {metade.map((m) => (
                    <View key={m.id} style={s.trMedida} wrap={false}>
                      {[m.rotulo, m.primeira, m.atual, m.variacao].map((x, i) => (
                        <Text key={i} style={{ width: cw[i] }}>{w(x)}</Text>
                      ))}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </>
        )}
      </View>
      <Rodape n={2} direita={MSG_RELATORIO.rodape2} />
    </Page>
  );
}

function Folha3({ d }: { d: DadosDoPdfRelatorio }) {
  const r = d.relatorio;
  // orientação longa: gráficos mais baixos e letra menor, para o texto do limite (1500 caracteres, 20 linhas, mesmo com letras largas) caber na folha 3
  const compacto = (d.orientacao?.length ?? 0) > 600;
  const legenda = (cor: string, t: string, ultimo = false) => (
    <>
      <Svg viewBox="0 0 8 8" style={{ width: 8, height: 8, marginRight: 4, marginTop: 2 }}><Rect x={0} y={0} width={8} height={8} fill={cor} /></Svg>
      <Text style={{ marginRight: ultimo ? 0 : 12 }}>{t}</Text>
    </>
  );
  return (
    <Page size="A4" style={s.pagina}>
      <Topo d={d} completo={false} />
      <View style={s.corpo}>
        {r.evolucaoMassas ? (
          <View wrap={false}>
            <Text style={[s.h3, { marginTop: 0 }]}>Evolução: massa magra e massa gorda (kg)</Text>
            {r.ultimas ? <Text style={s.sub}>{`Últimas ${r.ultimas} avaliações do mesmo método e da mesma fase (de ${r.avaliacoes}).`}</Text> : null}
            <GraficoMassas e={r.evolucaoMassas} compacto={compacto} />
            <View style={s.legenda}>
              {legenda(MAGRA, 'Massa magra')}
              {legenda(GORDA, 'Massa gorda', true)}
            </View>
          </View>
        ) : null}
        {r.evolucaoGordura ? (
          <View wrap={false}>
            <Text style={[s.h3, r.evolucaoMassas ? {} : { marginTop: 0 }]}>Evolução: % de gordura (bioimpedância)</Text>
            {r.ultimas && !r.evolucaoMassas ? <Text style={s.sub}>{`Últimas ${r.ultimas} avaliações do mesmo método e da mesma fase (de ${r.avaliacoes}).`}</Text> : null}
            <GraficoGordura e={r.evolucaoGordura} compacto={compacto} />
          </View>
        ) : null}
        {!r.evolucaoMassas && !r.evolucaoGordura ? <Text style={s.sub}>Esta avaliação não tem massa magra e massa gorda para o gráfico.</Text> : null}
        {d.orientacao ? (
          <View wrap={false}>
            <Text style={s.h3}>Orientação da nutricionista</Text>
            <Text style={compacto ? [s.orientacao, { fontSize: 8, lineHeight: 1.2 }] : s.orientacao}>{w(d.orientacao)}</Text>
          </View>
        ) : null}
      </View>
      <Rodape n={3} esquerda={`Gerado em ${d.geradoEm}`} direita={MSG_RELATORIO.rodape3} />
    </Page>
  );
}

export async function renderizarRelatorioComposicao(d: DadosDoPdfRelatorio): Promise<Buffer> {
  return renderToBuffer(
    <Document title={w(MSG_RELATORIO.titulo)} author={w(d.marca.nome)}>
      <Folha1 d={d} />
      <Folha2 d={d} />
      <Folha3 d={d} />
    </Document>,
  );
}
