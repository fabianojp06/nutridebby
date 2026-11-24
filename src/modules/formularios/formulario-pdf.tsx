import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import type { Pergunta } from '@/modules/pacientes/anamnese-tipos';
import { paraWinAnsi as w } from '@/modules/pacientes/prontuario-pdf';
import { MSG_FORMULARIOS as M } from './constantes';
import type { FolhaDeAvaliacao } from './folha-avaliacao';

/**
 * Plano 29 (RN-624, RN-625, RN-628, CS-604): o PDF do formulário em branco. Só o worker importa este arquivo (guarda de grafo
 * em exportacao.test.ts, RN-639). A entrada tem só a marca do consultório, o título e o conteúdo (perguntas do modelo ou a
 * folha): nenhum dado de paciente chega aqui.
 */
export type EntradaDoPdf = {
  /** `nutricionista`: o nome profissional do Perfil, ou `null` ("Nutricionista: ________"; nunca o nome do consultório). */
  marca: { nome: string; nutricionista: string | null; crn: string | null; logo: Buffer | null; cor: string };
  titulo: string;
  conteudo: { tipo: 'perguntas'; perguntas: Pergunta[] } | { tipo: 'folha'; folha: FolhaDeAvaliacao };
};

const MARCA = 11.34; // 4 mm: as caixas de escolha (quadrado e círculo) são desenhadas, não "( )" de texto (spec §7)
const CINZA = '#555555';
const s = StyleSheet.create({
  pagina: { padding: 36, paddingBottom: 48, fontSize: 10, fontFamily: 'Helvetica', lineHeight: 1.4 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, paddingBottom: 8, borderBottomWidth: 2 },
  logo: { width: 64, height: 64, objectFit: 'contain' },
  titulo: { fontSize: 16, fontFamily: 'Helvetica-Bold', marginBottom: 8 },
  linhaCampo: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 6 },
  traco: { flexGrow: 1, borderBottomWidth: 0.75, borderBottomColor: '#333333', height: 14, marginLeft: 4 },
  linhaEmBranco: { borderBottomWidth: 0.75, borderBottomColor: '#333333', height: 20 },
  pergunta: { marginTop: 12 },
  rotulo: { fontFamily: 'Helvetica-Bold' },
  dica: { fontSize: 8, color: CINZA },
  legenda: { fontSize: 8, color: CINZA, marginTop: 8 },
  opcoes: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
  opcao: { flexDirection: 'row', alignItems: 'center', marginRight: 16, marginBottom: 4 },
  quadrado: { width: MARCA, height: MARCA, borderWidth: 0.75, borderColor: '#333333', marginRight: 4 },
  circulo: { width: MARCA, height: MARCA, borderWidth: 0.75, borderColor: '#333333', borderRadius: MARCA / 2, marginRight: 4 },
  caixaNumero: { width: 80, height: 20, borderWidth: 0.75, borderColor: '#333333', marginRight: 4 },
  caixaMedida: { width: 64, height: 20, borderWidth: 0.75, borderColor: '#333333', marginRight: 6 },
  secao: { marginTop: 14, marginBottom: 2, fontSize: 12, fontFamily: 'Helvetica-Bold' },
  medida: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  rotuloMedida: { width: 150 },
  assinatura: { marginTop: 28, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#999999' },
  // SUS-99 (molde plano-pdf.tsx): o rodapé vai por `top` (com `bottom`, o `render` do número da página saía da página).
  // A4 = 841,89 pt de altura; a linha tem 14 pt: 841,89 − 20 − 14 = 807,89; o corpo termina em 841,89 − 48
  rodape: { position: 'absolute', top: 807.89, left: 36, right: 36, fontSize: 8, color: '#666666', textAlign: 'center' },
  // o "Paciente: ____" de toda página, dentro da margem de cima (o corpo começa em 36 pt), a 22 pt da borda: fora da
  // faixa que muitas impressoras não imprimem (~5 mm), como o rodapé na de baixo
  paciente: { position: 'absolute', top: 22, left: 36, right: 36, fontSize: 8, color: '#333333', textAlign: 'right' },
});

const Linhas = ({ n }: { n: number }) => (
  <View>
    {Array.from({ length: n }, (_, i) => (
      <View key={i} style={s.linhaEmBranco} />
    ))}
  </View>
);

function Escolhas({ opcoes, forma }: { opcoes: string[]; forma: 'circulo' | 'quadrado' }) {
  return (
    <View style={s.opcoes}>
      {opcoes.map((o, i) => (
        <View key={i} style={s.opcao}>
          <View style={forma === 'circulo' ? s.circulo : s.quadrado} />
          <Text>{w(o)}</Text>
        </View>
      ))}
    </View>
  );
}

/** RN-624: o espaço de resposta de cada tipo de pergunta. */
function Resposta({ p }: { p: Pergunta }) {
  switch (p.tipo) {
    case 'texto_curto':
      return <Linhas n={1} />;
    case 'texto_longo':
      return <Linhas n={4} />;
    case 'numero':
      return (
        <View style={s.medida}>
          <View style={s.caixaNumero} />
          {p.unidade ? <Text>{w(p.unidade)}</Text> : null}
        </View>
      );
    case 'sim_nao':
      return <Escolhas opcoes={['Sim', 'Não']} forma="circulo" />;
    case 'escolha_unica':
      return (
        <View>
          <Text style={s.dica}>{M.pdfNome.umaOpcao}</Text>
          <Escolhas opcoes={p.opcoes ?? []} forma="circulo" />
        </View>
      );
    case 'multipla_escolha':
      return (
        <View>
          <Text style={s.dica}>{M.pdfNome.varias}</Text>
          <Escolhas opcoes={p.opcoes ?? []} forma="quadrado" />
        </View>
      );
    case 'data':
      return <Text style={{ marginTop: 6 }}>____/____/______</Text>;
  }
}

function Perguntas({ perguntas }: { perguntas: Pergunta[] }) {
  return (
    <>
      {perguntas.some((p) => p.obrigatoria) ? <Text style={s.legenda}>{M.pdfNome.legenda}</Text> : null}
      {perguntas.map((p) => (
        // RN-624: a pergunta nunca quebra entre páginas
        <View key={p.id} style={s.pergunta} wrap={false}>
          <Text style={s.rotulo}>{w(p.obrigatoria ? `${p.rotulo} *` : p.rotulo)}</Text>
          <Resposta p={p} />
        </View>
      ))}
    </>
  );
}

/** RN-628: a folha de avaliação física — rótulo, caixa e unidade; as dobras com três caixas (1ª, 2ª, 3ª medida). */
function Folha({ folha }: { folha: FolhaDeAvaliacao }) {
  return (
    <>
      {folha.secoes.map((sec) => (
        <View key={sec.titulo} wrap={false}>
          <Text style={s.secao}>{w(sec.titulo)}</Text>
          {sec.campos.some((c) => c.colunas === 3) ? (
            <View style={s.medida}>
              <Text style={s.rotuloMedida}> </Text>
              {folha.colunasDasMedidas.map((c) => (
                <Text key={c} style={{ width: 64, marginRight: 6, textAlign: 'center' }}>{w(c)}</Text>
              ))}
            </View>
          ) : null}
          {sec.campos.map((c) => (
            <View key={c.rotulo} style={s.medida}>
              <Text style={s.rotuloMedida}>{w(c.rotulo)}</Text>
              {Array.from({ length: c.colunas ?? 1 }, (_, i) => (
                <View key={i} style={s.caixaMedida} />
              ))}
              <Text>{w(c.unidade)}</Text>
            </View>
          ))}
        </View>
      ))}
      <View wrap={false}>
        <Text style={s.secao}>{w(folha.observacoes.titulo)}</Text>
        <Linhas n={folha.observacoes.linhas} />
      </View>
    </>
  );
}

function Campo({ rotulo }: { rotulo: string }) {
  return (
    <View style={[s.linhaCampo, { flexGrow: 1 }]}>
      <Text>{rotulo}</Text>
      <View style={s.traco} />
    </View>
  );
}

function Formulario({ e }: { e: EntradaDoPdf }) {
  const { marca } = e;
  return (
    <Document title={e.titulo} author={marca.nome} creator="NutriDebby" producer="NutriDebby">
      <Page size="A4" style={s.pagina}>
        {/* PROVISÓRIO (revisão de normas da T6): toda página leva o "Paciente:" em branco, para a folha solta não perder o dono */}
        <Text style={s.paciente} fixed>{M.cabecalho.paciente}</Text>
        {/* RN-625: cabeçalho — logo, nome do consultório, "Nutricionista: {nome}" e o CRN como está no Perfil */}
        <View style={[s.topo, { borderBottomColor: marca.cor }]}>
          <View>
            <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 12 }}>{marca.nome}</Text>
            <Text>{marca.nutricionista ? M.cabecalho.nutricionista(marca.nutricionista) : M.cabecalho.semNome}</Text>
            <Text>{marca.crn ?? M.cabecalho.semCrn}</Text>
          </View>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- o Image do @react-pdf não é <img> e não tem alt */}
          {marca.logo && <Image style={s.logo} src={{ data: marca.logo, format: 'png' }} />}
        </View>
        <Text style={s.titulo}>{e.titulo}</Text>
        {/* RN-625 (Res. CFN 594/2017, art. 4º, § 1º, I): a identificação do paciente, em branco */}
        <Campo rotulo={M.pdfNome.nome} />
        <Campo rotulo={M.pdfNome.nomeSocial} />
        <Campo rotulo={M.pdfNome.nascimento} />
        {/* data e horário do atendimento (Res. CFN 594/2017, art. 5º, I), com os traços no próprio texto */}
        <Text style={{ marginTop: 6 }}>{M.pdfNome.data}</Text>
        {e.conteudo.tipo === 'perguntas' ? <Perguntas perguntas={e.conteudo.perguntas} /> : <Folha folha={e.conteudo.folha} />}
        {/* RN-625 (Res. CFN 594/2017, art. 8º, I; Res. CFN 599/2018, art. 21): o bloco de assinatura no fim da última página */}
        <View style={s.assinatura} wrap={false}>
          {M.assinatura.split(' · ').map((parte) => (
            <Text key={parte} style={{ marginTop: 6 }}>{parte}</Text>
          ))}
        </View>
        <Text style={s.rodape} fixed render={({ pageNumber, totalPages }) => M.rodape(pageNumber, totalPages)} />
      </Page>
    </Document>
  );
}

/** Helvetica padrão (WinAnsi): todo texto que vem do consultório ou do modelo passa por `paraWinAnsi`. */
export async function renderizarFormulario(e: EntradaDoPdf): Promise<Buffer> {
  const limpa: EntradaDoPdf = {
    marca: { ...e.marca, nome: w(e.marca.nome), nutricionista: e.marca.nutricionista && w(e.marca.nutricionista), crn: e.marca.crn && w(e.marca.crn) },
    titulo: w(e.titulo),
    conteudo: e.conteudo,
  };
  return renderToBuffer(<Formulario e={limpa} />);
}
