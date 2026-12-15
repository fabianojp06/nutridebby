import { Circle, Document, Image, Page, Path, StyleSheet, Svg, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { contraste, misturar } from '@/lib/tema/contraste';
import { paraWinAnsi as w } from '@/modules/pacientes/prontuario-pdf';
import { modeloPorId, RESSALVA_LAMINA, type BlocoPreenchido, type Icone, type LaminaValidada } from './lamina-modelos';

/**
 * Lâminas com a marca (PD-136, fase 1): o PDF de UMA folha A4. Só o worker importa este arquivo (@react-pdf/renderer
 * fora do grafo do Next; guardas em exportacao.test.ts: lista de proibidos e "só a partir de src/worker/**"). Helvetica padrão, a do PDF do plano (todo
 * texto passa por `paraWinAnsi`); ícones e marcadores de lista em <Svg> (nada de caractere fora do WinAnsi).
 *
 * Uma folha garantida: o documento é desenhado com a letra cheia e, se passar de uma folha, de novo com a letra menor, até o
 * mínimo (`ESCALAS`); se nem assim couber, `renderizarLamina` devolve `null` e o job recusa ("não coube"). Nunca sai a 2ª folha.
 * A cor do consultório vai na faixa do cabeçalho, nos títulos e nos detalhes; o texto sobre a faixa é branco ou escuro pela
 * luminância (contraste WCAG) e o título sobre o branco escurece a cor até 4,5:1 se ela for clara. Sem cor de classificação.
 */
export type MarcaDaLamina = { nome: string; nutricionista: string | null; crn: string | null; cor: string; logo: Buffer | null };
export type DadosDaLamina = { lamina: LaminaValidada; marca: MarcaDaLamina };

const TEXTO = '#1b2420';
const SUAVE = '#4f5d57';
const BORDA = '#d5ddd9';
const FUNDO = '#f3f6f4';
const BRANCO = '#ffffff';
const LARGURA = 595.28;
const MARGEM = 40;
const UTIL = LARGURA - 2 * MARGEM;
const RODAPE_BOTTOM = 24;
/** Da letra cheia ao mínimo (corpo de 10,5 pt × 0,74 ≈ 7,8 pt). */
export const ESCALAS = [1, 0.93, 0.86, 0.8, 0.74] as const;
/** Piso de legibilidade: nenhum texto da folha abaixo disto, em escala nenhuma (tabela e grade inclusive). */
export const LETRA_MINIMA = 7;

export type Cores = { cor: string; sobreFaixa: string; titulo: string; detalhe: string; fundoDestaque: string };

/** As cores da folha a partir da cor do consultório (qualquer #rrggbb; a inválida cai no verde do produto). */
export function coresDaLamina(corBruta: string): Cores {
  const cor = /^#[0-9a-fA-F]{6}$/.test(corBruta) ? corBruta.toLowerCase() : '#1d6b5a';
  const branco = contraste(cor, BRANCO) >= contraste(cor, TEXTO);
  let titulo = cor;
  for (let p = 0.1; contraste(titulo, BRANCO) < 4.5 && p <= 1; p += 0.1) titulo = misturar(cor, '#000000', p);
  // marcador de lista, filete e borda da caixa: a cor do consultório, ou a do título quando ela some no branco (< 3:1)
  const detalhe = contraste(cor, BRANCO) >= 3 ? cor : titulo;
  // todo texto sobre a faixa (nome, nutricionista e CRN, ícone) na cor de contraste cheio: um tom "suave" ficava entre 3,6 e
  // 4,3:1 em cores de marca válidas (#1976d2, #d32f2f)
  return { cor, sobreFaixa: branco ? BRANCO : TEXTO, titulo, detalhe, fundoDestaque: misturar(cor, BRANCO, 0.9) };
}

const s = StyleSheet.create({
  pagina: { fontFamily: 'Helvetica', fontSize: 10.5, color: TEXTO, lineHeight: 1.35 },
  faixa: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: MARGEM, paddingVertical: 14 },
  // a coluna da marca encolhe e quebra a linha: o nome longo (até 80 caracteres) nunca passa por baixo do ícone do modelo
  marca: { flexDirection: 'row', alignItems: 'center', flexGrow: 1, flexShrink: 1, flexBasis: 0, marginRight: 14 },
  caixaLogo: { width: 50, height: 50, borderRadius: 8, backgroundColor: BRANCO, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  logo: { width: 42, height: 42, objectFit: 'contain' },
  rodape: { position: 'absolute', left: MARGEM, right: MARGEM, bottom: RODAPE_BOTTOM, borderTopWidth: 0.75, paddingTop: 6 },
});

/** A largura aproximada de um texto em Helvetica (em pt), por cima: as letras largas (W, M, maiúsculas) contam mais. */
function largura(t: string, tamanho: number, negrito = false): number {
  let em = 0;
  for (const ch of t) em += /[WMmw@]/.test(ch) ? 0.95 : /[A-ZÀ-Ý0-9]/.test(ch) ? 0.72 : /[iljtfrI.,;:!|' ]/.test(ch) ? 0.3 : 0.56;
  return em * tamanho * (negrito ? 1.08 : 1);
}

/** A altura que o rodapé ocupa: as linhas do texto editável, da marca e da ressalva, estimadas pela largura das letras. */
function alturaDoRodape(rodape: string, marca: string): number {
  const linhas = (t: string, tamanho: number, negrito = false) => (t ? Math.ceil((largura(t, tamanho, negrito) * 1.05) / UTIL) : 0);
  return 6 + (rodape ? 3 + linhas(rodape, 9, true) * 11.7 : 0) + linhas(marca, 8) * 10.4 + 10.4;
}

function IconeSvg({ icone, cor, tamanho }: { icone: Icone; cor: string; tamanho: number }) {
  return (
    <Svg viewBox="0 0 24 24" style={{ width: tamanho, height: tamanho }}>
      {icone.map((d) => (
        <Path key={d} d={d} fill="none" stroke={cor} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </Svg>
  );
}

/** A sigla do consultório sem logo: a 1ª letra (ou algarismo) das duas primeiras palavras, sem a pontuação da frente ("“Clínica" → C). */
export const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .map((p) => p.replace(/^[^\p{L}\p{N}]+/u, ''))
    .filter((p) => p.length > 2 || /^[\p{Lu}\p{N}]/u.test(p))
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('') || 'N';

function Faixa({ d, c }: { d: DadosDaLamina; c: Cores }) {
  const icone = modeloPorId(d.lamina.modelo)?.icone ?? [];
  const profissional = [d.marca.nutricionista, d.marca.crn].filter(Boolean).join(' · ');
  return (
    <View style={[s.faixa, { backgroundColor: c.cor }]}>
      <View style={s.marca}>
        <View style={s.caixaLogo}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- o Image do @react-pdf não é <img> e não tem alt */}
          {d.marca.logo ? <Image src={d.marca.logo} style={s.logo} /> : <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 17, color: c.titulo }}>{w(iniciais(d.marca.nome))}</Text>}
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
          <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: d.marca.nome.length > 45 ? 12 : 14, lineHeight: 1.2, color: c.sobreFaixa }}>{w(d.marca.nome)}</Text>
          {profissional ? <Text style={{ fontSize: 9, lineHeight: 1.25, marginTop: 2, color: c.sobreFaixa }}>{w(profissional)}</Text> : null}
        </View>
      </View>
      {icone.length ? (
        <View style={{ flexShrink: 0 }}>
          <IconeSvg icone={icone} cor={c.sobreFaixa} tamanho={34} />
        </View>
      ) : null}
    </View>
  );
}

function Bloco({ b, c, e, primeiro }: { b: BlocoPreenchido; c: Cores; e: number; primeiro: boolean }) {
  const f = (n: number) => Math.max(LETRA_MINIMA, n * e); // tamanho de letra na escala, nunca abaixo do piso
  const corpo = { fontSize: f(10.5), lineHeight: 1.42 };
  const h2 = { fontFamily: 'Helvetica-Bold', fontSize: f(13), color: c.titulo, marginBottom: 5 * e };
  const espaco = primeiro ? 0 : 13 * e;
  switch (b.tipo) {
    case 'titulo':
      return (
        <View>
          <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: f(24), lineHeight: 1.15, color: c.titulo }}>{w(b.valor.texto)}</Text>
          <View style={{ width: 54, height: 3, backgroundColor: c.detalhe, marginTop: 7 * e, borderRadius: 2 }} />
        </View>
      );
    case 'subtitulo':
      return <Text style={{ fontSize: f(12.5), color: SUAVE, marginTop: 8 * e }}>{w(b.valor.texto)}</Text>;
    case 'paragrafo':
      return <Text style={[corpo, { marginTop: espaco }]}>{w(b.valor.texto)}</Text>;
    case 'rodape':
      return null; // vai no rodapé da folha
    case 'lista':
      return (
        <View style={{ marginTop: espaco }}>
          {b.valor.titulo ? <Text style={h2}>{w(b.valor.titulo)}</Text> : null}
          {b.valor.itens.map((item, i) => (
            <View key={i} style={{ flexDirection: 'row', marginBottom: 3.5 * e }}>
              <Svg viewBox="0 0 10 10" style={{ width: 10 * e, height: 10 * e, marginTop: 2.6 * e, marginRight: 6 * e }}>
                <Circle cx={5} cy={5} r={2.6} fill={c.detalhe} />
              </Svg>
              <Text style={[corpo, { flex: 1 }]}>{w(item)}</Text>
            </View>
          ))}
        </View>
      );
    case 'destaque':
      return (
        <View style={{ marginTop: espaco, backgroundColor: c.fundoDestaque, borderLeftWidth: 4, borderLeftColor: c.detalhe, borderRadius: 6, paddingVertical: 10 * e, paddingHorizontal: 12 * e }}>
          {b.valor.titulo ? <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: f(11.5), color: c.titulo, marginBottom: 3 * e }}>{w(b.valor.titulo)}</Text> : null}
          <Text style={corpo}>{w(b.valor.texto)}</Text>
        </View>
      );
    case 'tabela': {
      const n = b.valor.cabecalho.length;
      const larguras = n === 3 ? [0.28, 0.4, 0.32] : [0.32, 0.68];
      const cel = (i: number) => ({ width: `${larguras[i] * 100}%`, paddingVertical: 5 * e, paddingHorizontal: 7 * e });
      return (
        <View style={{ marginTop: espaco, borderRadius: 6, borderWidth: 0.75, borderColor: BORDA, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', backgroundColor: c.cor }}>
            {b.valor.cabecalho.map((t, i) => (
              <Text key={i} style={[cel(i), { fontFamily: 'Helvetica-Bold', fontSize: f(9.5), lineHeight: 1.25, color: c.sobreFaixa }]}>{w(t)}</Text>
            ))}
          </View>
          {b.valor.linhas.map((l, k) => (
            <View key={k} style={{ flexDirection: 'row', backgroundColor: k % 2 ? FUNDO : BRANCO, borderTopWidth: k ? 0.5 : 0, borderTopColor: BORDA }}>
              {l.map((t, i) => (
                <Text key={i} style={[cel(i), { fontSize: f(9.5), lineHeight: 1.3, fontFamily: i === 0 ? 'Helvetica-Bold' : 'Helvetica' }]}>{w(t)}</Text>
              ))}
            </View>
          ))}
        </View>
      );
    }
    case 'grade': {
      const rot = 82;
      const dia = (UTIL - rot) / b.valor.colunas.length;
      return (
        <View style={{ marginTop: espaco }}>
          <View style={{ flexDirection: 'row' }}>
            <View style={{ width: rot }} />
            {b.valor.colunas.map((t, i) => (
              <Text key={i} style={{ width: dia, textAlign: 'center', fontFamily: 'Helvetica-Bold', fontSize: f(9), color: c.sobreFaixa, backgroundColor: c.cor, paddingVertical: 4 * e, borderRightWidth: 1, borderRightColor: BRANCO }}>
                {w(t)}
              </Text>
            ))}
          </View>
          {b.valor.linhas.map((l, k) => (
            <View key={k} style={{ flexDirection: 'row', borderBottomWidth: 0.75, borderBottomColor: BORDA }}>
              <View style={{ width: rot, paddingVertical: 4 * e, paddingRight: 4, justifyContent: 'center', backgroundColor: FUNDO, paddingLeft: 5 }}>
                <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: f(8.5), lineHeight: 1.2, color: c.titulo }}>{w(l.rotulo)}</Text>
              </View>
              {l.celulas.map((t, i) => (
                <View key={i} style={{ width: dia, minHeight: 46 * e, borderLeftWidth: 0.75, borderLeftColor: BORDA, padding: 3 * e, overflow: 'hidden' }}>
                  <Text style={{ fontSize: f(8), lineHeight: 1.2 }}>{w(t)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      );
    }
    case 'quadro': {
      // em branco, para preencher à mão depois de imprimir: o cabeçalho na cor e as linhas vazias com altura de escrita
      const n = b.valor.cabecalho.length;
      const larguras = n === 3 ? [0.34, 0.3, 0.36] : [0.4, 0.6];
      const cel = (i: number) => ({ width: `${larguras[i] * 100}%`, paddingVertical: 5 * e, paddingHorizontal: 7 * e, borderLeftWidth: i ? 0.75 : 0, borderLeftColor: BORDA });
      return (
        <View style={{ marginTop: espaco, borderRadius: 6, borderWidth: 0.75, borderColor: BORDA, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', backgroundColor: c.cor }}>
            {b.valor.cabecalho.map((t, i) => (
              <Text key={i} style={[cel(i), { fontFamily: 'Helvetica-Bold', fontSize: f(9.5), lineHeight: 1.25, color: c.sobreFaixa, borderLeftColor: c.cor }]}>{w(t)}</Text>
            ))}
          </View>
          {Array.from({ length: b.valor.linhas }, (_, k) => (
            <View key={k} style={{ flexDirection: 'row', height: Math.max(22, 26 * e), borderTopWidth: k ? 0.75 : 0, borderTopColor: BORDA }}>
              {b.valor.cabecalho.map((_, i) => (
                <View key={i} style={cel(i)} />
              ))}
            </View>
          ))}
        </View>
      );
    }
    case 'anotacoes':
      return (
        <View style={{ marginTop: espaco }}>
          {b.valor.titulo ? <Text style={h2}>{w(b.valor.titulo)}</Text> : null}
          {Array.from({ length: b.valor.linhas }, (_, k) => (
            <View key={k} style={{ height: Math.max(20, 24 * e), borderBottomWidth: 0.75, borderBottomColor: BORDA }} />
          ))}
        </View>
      );
  }
}

function Folha({ d, e }: { d: DadosDaLamina; e: number }) {
  const c = coresDaLamina(d.marca.cor);
  const rodape = d.lamina.blocos.find((b) => b.tipo === 'rodape');
  const textoRodape = rodape && rodape.tipo === 'rodape' ? rodape.valor.texto : '';
  const marca = [d.marca.nome, d.marca.nutricionista, d.marca.crn].filter(Boolean).join(' · ');
  const corpo = d.lamina.blocos.filter((b) => b.tipo !== 'rodape');
  return (
    <Page size="A4" style={[s.pagina, { paddingBottom: RODAPE_BOTTOM + alturaDoRodape(textoRodape, marca) + 14 }]}>
      <Faixa d={d} c={c} />
      <View style={{ paddingHorizontal: MARGEM, paddingTop: 22 * e }}>
        {corpo.map((b, i) => (
          <Bloco key={b.id} b={b} c={c} e={e} primeiro={i === 0} />
        ))}
      </View>
      <View style={[s.rodape, { borderTopColor: c.detalhe }]} fixed>
        {textoRodape ? <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 9, lineHeight: 1.3, color: c.titulo, marginBottom: 3 }}>{w(textoRodape)}</Text> : null}
        <Text style={{ fontSize: 8, lineHeight: 1.3, color: SUAVE }}>{w(marca)}</Text>
        <Text style={{ fontSize: 8, lineHeight: 1.3, color: SUAVE, fontFamily: 'Helvetica-Oblique' }}>{w(RESSALVA_LAMINA)}</Text>
      </View>
    </Page>
  );
}

/** Páginas do PDF gerado (os objetos `/Type /Page`). */
export const paginasDoPdfGerado = (pdf: Buffer): number => pdf.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;

/** Desenha a lâmina com uma escala de letra (sem a conferência de 1 folha: para os testes e a revisão visual). */
export async function desenharLamina(d: DadosDaLamina, escala: number): Promise<Buffer> {
  return renderToBuffer(
    <Document title={w(d.lamina.titulo)} author={w(d.marca.nome)} creator="NutriDebby" producer="NutriDebby">
      <Folha d={d} e={escala} />
    </Document>,
  );
}

/** A lâmina em UMA folha: a maior escala que cabe; nenhuma cabe → `null` (o job recusa com "não coube"). */
export async function renderizarLamina(d: DadosDaLamina): Promise<{ pdf: Buffer; escala: number } | null> {
  for (const escala of ESCALAS) {
    const pdf = await desenharLamina(d, escala);
    if (paginasDoPdfGerado(pdf) === 1) return { pdf, escala };
  }
  return null;
}
