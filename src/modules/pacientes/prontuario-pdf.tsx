import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { casasDecimais, formatarDecimal } from '@/lib/numero';
import { metaTerminada, MSG_METAS, ROTULO_CATEGORIA, ROTULO_DIA } from '@/modules/metas/constantes';
import { MSG_ENVIO } from '@/modules/questionarios/constantes';
import { totalDoRecordatorio } from '@/modules/recordatorio/calculo';
import { MSG_RECORDATORIO } from '@/modules/recordatorio/constantes';
import { gTexto, kcalTexto } from '@/modules/plano-alimentar/calculo';
import { CAMPOS_BIA, CIRCUNFERENCIAS_LEGADAS, FASES, IDS_DE_CIRCUNFERENCIA, MSG_ANTROPO, rotuloDaCircunferencia } from './antropometria-constantes';
import { formatarData } from './datas';
import type { AvaliacaoExportada, DadosExportacao } from './exportacao-job';
import { DOBRAS } from './formulas';

// Helvetica padrão do PDF (WinAnsi): cobre os acentos do português; o resto passa por paraWinAnsi (abaixo)
const s = StyleSheet.create({
  // paddingBottom 48: o corpo termina em 841,89 − 48 = 793,89 pt, 14 pt acima do rodapé (que começa em 807,89)
  pagina: { padding: 36, paddingBottom: 48, fontSize: 10, fontFamily: 'Helvetica', lineHeight: 1.4 },
  titulo: { fontSize: 16, fontFamily: 'Helvetica-Bold', marginBottom: 4 },
  secao: { fontSize: 12, fontFamily: 'Helvetica-Bold', marginTop: 14, marginBottom: 4 },
  subsecao: { fontFamily: 'Helvetica-Bold', marginTop: 6, marginBottom: 2 },
  avaliacao: { marginBottom: 4 },
  linha: { flexDirection: 'row', gap: 8 },
  rotulo: { fontFamily: 'Helvetica-Bold' },
  // SUS-99: o rodapé vai por `top`, não por `bottom`. Com o número da página (`render`) dentro de um nó absoluto por
  // `bottom`, o @react-pdf 4.9 desenhava o rodapé fora da página (y de milhares de pt) e, acima de ~10 páginas, quebrava
  // ("unsupported number"). Premissa: `size="A4"` (841,89 pt de altura) — mudou o tamanho da página, refaça a conta.
  // A linha do rodapé tem 14 pt (o `lineHeight: 1.4` da página vale sobre os 10 pt dela e é herdado assim pelo texto de
  // 8 pt): o `bottom: 20` de antes punha a linha em 841,89 − 20 − 14 = 807,89 pt.
  rodape: {
    position: 'absolute',
    top: 807.89,
    left: 36,
    right: 36,
    fontSize: 8,
    color: '#555555',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});

const SEXO: Record<string, string> = { F: 'Feminino', M: 'Masculino' };
// Mesma formatação da tela (RNF-12): casas fixas onde a tela fixa; senão, as casas digitadas
const br = formatarData;
const num = (v: number | null, casas?: number) =>
  v === null ? '-' : formatarDecimal(v, casas ?? casasDecimais(v));
const PEDIDO: Record<string, string> = { exportacao: 'Exportação', exclusao: 'Exclusão' };
const SITUACAO: Record<string, string> = { aberto: 'aberto', concluido: 'concluído' };

// ---------------------------------------------------------------------------------------------------------------------
// Plano 21 (US-342, RN-354, C-333): a avaliação física — agrupada por fase (Adulto, Idoso, Gestante; a fase e o método já
// chegam pelos helpers da exportação), na ordem da data dentro do grupo, só o medido ou digitado (com "(estimado)"), o
// método e o protocolo pelo rótulo da exportação (`rotuloDoProtocolo`) e a contagem de fotos e anexos — nunca a imagem,
// a classificação, a faixa de peso, o fracionamento, a superfície corporal ou a energia para o objetivo.

const M = MSG_ANTROPO;
/** Circunferências na ordem dos grupos (`GRUPOS_DE_CIRCUNFERENCIA`, de onde vêm os 20 ids) e as medidas antigas no fim. */
const ORDEM_DAS_CIRCUNFERENCIAS: readonly string[] = [...IDS_DE_CIRCUNFERENCIA, ...CIRCUNFERENCIAS_LEGADAS.map((l) => l.id)];
const estimado = (sim: boolean) => (sim ? ` ${M.estimado}` : '');
const numero = (x: unknown): x is number => typeof x === 'number';

/**
 * Na ordem da tela (o jsonb não guarda a ordem das chaves). Chave fora da lista (o serviço não grava) fica só no
 * dados.json: o PDF nunca mostra o id cru.
 */
const circunferencias = (m: Record<string, number>) =>
  ORDEM_DAS_CIRCUNFERENCIAS.filter((id) => numero(m[id]))
    .map((id) => `${rotuloDaCircunferencia(id)} ${num(m[id])} cm`)
    .join(' · ');
const dobras = (m: Record<string, number>) =>
  DOBRAS.filter((d) => numero(m[d.id]))
    .map((d) => `${d.rotulo} ${num(m[d.id])} mm`)
    .join(' · ');

/** Os dados do equipamento como foram digitados, sem cor nem classificação (AF-D50); o % de gordura vai na composição. */
function bioimpedancia(b: AvaliacaoExportada['bioimpedancia']): string {
  const itens = CAMPOS_BIA.filter((c) => c.id !== 'perc_gordura' && c.id !== 'equipamento' && b[c.id] !== undefined).flatMap((c) => {
    const x = b[c.id];
    if (c.id === 'jejum') return typeof x === 'boolean' ? [`${c.rotulo} ${x ? M.jejum.sim : M.jejum.nao}`] : [];
    return numero(x) ? [`${c.rotulo} ${formatarDecimal(x, c.unidade === 'nivel' ? 0 : c.unidade === 'anos' ? casasDecimais(x) : 2)}`] : [];
  });
  if (typeof b.equipamento === 'string') itens.push(`${CAMPOS_BIA.find((c) => c.id === 'equipamento')!.rotulo}: ${b.equipamento}`);
  return itens.join(' · ');
}

function Avaliacao({ a }: { a: AvaliacaoExportada }) {
  // já derivado pela exportação (metodoDaAvaliacao, RN-338): nunca o valor cru da coluna
  const metodo = a.metodoComposicao;
  const composicao =
    metodo !== 'nenhum' || a.percGordura !== null
      ? [
          M.metodos[metodo],
          metodo === 'dobras' ? a.protocoloRotulo : null,
          a.densidade !== null ? `densidade ${num(a.densidade, 5)}` : null,
          a.percGordura !== null ? `% de gordura ${num(a.percGordura, 2)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null;
  const bia = bioimpedancia(a.bioimpedancia);
  const weltman = [numero(a.weltmanCm.abdome_1) && `${M.weltmanAbdome1} ${num(a.weltmanCm.abdome_1)} cm`, numero(a.weltmanCm.abdome_2) && `${M.weltmanAbdome2} ${num(a.weltmanCm.abdome_2)} cm`].filter(Boolean).join(' · ');
  const ossos = [
    numero(a.diametrosCm.punho) && `${M.diametroPunho} ${num(a.diametrosCm.punho)} cm`,
    numero(a.diametrosCm.femur) && `${M.diametroFemur} ${num(a.diametrosCm.femur)} cm`,
    a.alturaJoelhoCm !== null && `${M.alturaJoelho} ${num(a.alturaJoelhoCm)} cm`,
  ]
    .filter(Boolean)
    .join(' · ');
  const fotos = a.arquivos.filter((f) => f.tipo === 'foto').length;
  const anexos = a.arquivos.length - fotos;
  // a contagem da coluna "Fotos" da lista (singular e plural), sem a imagem (RN-349)
  const arquivos = a.arquivos.length ? M.arquivos.contagem(fotos, anexos) : null;
  const circ = circunferencias(a.circunferencias);
  const dob = dobras(a.dobrasMm);
  return (
    <View style={s.avaliacao}>
      <Text minPresenceAhead={28}>{`${br(a.data)}: peso ${num(a.pesoKg, 2)} kg${estimado(a.pesoEstimado)} · altura ${num(a.alturaCm, 1)} cm${estimado(a.alturaEstimada)} · IMC ${num(a.imc, 2)}`}</Text>
      {a.fase === 'gestante' && a.idadeGestacionalDias !== null && (
        <Text>{`${M.idadeGestacional}: ${M.tela.idadeGestacionalValor(Math.floor(a.idadeGestacionalDias / 7), a.idadeGestacionalDias % 7)}${a.pesoPreGestacionalKg !== null ? ` · peso antes da gestação ${num(a.pesoPreGestacionalKg, 2)} kg` : ''}`}</Text>
      )}
      {composicao && <Text>{`${M.secoes.composicao}: ${composicao}`}</Text>}
      {bia && <Text>{`${M.metodos.bioimpedancia}: ${bia}`}</Text>}
      {weltman && <Text>{`${M.metodos.weltman}: ${weltman}`}</Text>}
      {circ && <Text>{`${M.secoes.circunferencias}: ${circ}`}</Text>}
      {dob && <Text>{`Dobras: ${dob}`}</Text>}
      {ossos && <Text>{ossos}</Text>}
      {a.observacao && <Text wrap>{`${M.tituloObservacao}: ${a.observacao}`}</Text>}
      {arquivos && <Text>{`${M.tituloFotosEAnexos}: ${arquivos}`}</Text>}
    </View>
  );
}

/** As avaliações por fase, na ordem Adulto, Idoso, Gestante; dentro do grupo, pela data (a exportação já vem em ordem). */
function Antropometria({ avaliacoes }: { avaliacoes: AvaliacaoExportada[] }) {
  if (avaliacoes.length === 0) return <Text>Nenhuma.</Text>;
  return FASES.map((fase) => {
    const doGrupo = avaliacoes.filter((a) => a.fase === fase).toSorted((x, y) => (x.data < y.data ? -1 : x.data > y.data ? 1 : 0));
    if (doGrupo.length === 0) return null;
    return (
      <View key={fase}>
        <Text style={s.subsecao} minPresenceAhead={28}>
          {M.fases[fase]}
        </Text>
        {doGrupo.map((a, i) => (
          <Avaliacao key={i} a={a} />
        ))}
      </View>
    );
  });
}

const ou = (v: string | null | undefined) => v || '-';
/** "Rua, número, complemento · bairro · cidade (UF) · CEP 00000-000", só com o que foi preenchido; nada → "-". */
function endereco(e: NonNullable<DadosExportacao['paciente']['cadastro']>['endereco'] | undefined): string {
  if (!e) return '-';
  const cidade = e.cidade && e.uf ? `${e.cidade} (${e.uf})` : e.cidade || e.uf;
  const partes = [[e.rua, e.numero, e.complemento].filter(Boolean).join(', '), e.bairro, cidade, e.cep ? `CEP ${e.cep}` : null].filter(Boolean);
  return partes.length ? partes.join(' · ') : '-';
}

/**
 * Plano 18 (§10, D7, RN-262, RN-266; Res. CFN 594/2017, art. 4º, § 1º, I): a identificação que a 594 pede, com o nome
 * civil primeiro e "Nome social: …" logo depois (como a impressão). Sem o CPF (só no dados.json, RN-262) e sem a
 * observação do cadastro (fica no dados.json).
 */
function Identificacao({ p }: { p: DadosExportacao['paciente'] }) {
  const c = p.cadastro;
  return (
    <View>
      <Text>{`Nome: ${p.nome}`}</Text>
      {c?.nomeSocial && <Text>{`Nome social: ${c.nomeSocial}`}</Text>}
      <Text>{`Nascimento: ${p.dataNascimento ? br(p.dataNascimento) : '-'} · Sexo: ${SEXO[p.sexo ?? ''] ?? '-'} · Identidade de gênero: ${ou(c?.identidadeDeGenero)}`}</Text>
      <Text>{`Estado civil: ${ou(c?.estadoCivil)} · Nacionalidade: ${ou(c?.nacionalidade)} · Naturalidade: ${ou(c?.naturalidade)}`}</Text>
      <Text>{`Escolaridade: ${ou(c?.escolaridade)} · Ocupação: ${ou(c?.ocupacao)}`}</Text>
      <Text>{`Endereço: ${endereco(c?.endereco)}`}</Text>
      <Text>{`E-mail: ${p.email} · Celular: ${ou(p.telefone)} · Telefone fixo: ${ou(c?.telefoneFixo)}`}</Text>
    </View>
  );
}

const MP = MSG_METAS.painel;
const MPDF = MSG_METAS.pdf;

/**
 * Plano 27 (RN-553; Res. CFN 594/2017, art. 5º — evolução e conduta): a situação da meta como no painel ("Ativa · desde",
 * "Terminou em", "Alcançada em", "Encerrada em"; a terminada é derivada na emissão, QP-D55).
 */
function situacaoDaMeta(m: DadosExportacao['metas'][number], emissao: string): string {
  if (m.situacao === 'alcancada' || m.situacao === 'encerrada') {
    const dia = m.diaDoEncerramento ? br(m.diaDoEncerramento) : '-';
    return m.situacao === 'alcancada' ? MP.alcancadaEm(dia) : MP.encerradaEm(dia);
  }
  if (metaTerminada(m, emissao)) return MP.terminouEm(br(m.fim!));
  return `${MP.ativaDesde(br(m.inicio))}${m.fim ? ` · ${MP.termina(br(m.fim))}` : ''}`;
}

/** Plano 27 (RN-553): as metas com a adesão (todos os dias registrados) e os registros por dia. */
function Metas({ metas, emissao }: { metas: DadosExportacao['metas']; emissao: string }) {
  return (
    <>
      <Text style={s.secao}>{MPDF.secao}</Text>
      {metas.length === 0 && <Text>{MPDF.nenhuma}</Text>}
      {metas.map((m, i) => {
        const cumpriu = m.registros.filter((r) => r.cumprida).length;
        return (
          <View key={i}>
            <Text style={s.rotulo} minPresenceAhead={28}>{`${m.titulo} · ${ROTULO_CATEGORIA[m.categoria] ?? m.categoria}`}</Text>
            <Text>{situacaoDaMeta(m, emissao)}</Text>
            {m.comoFazer && <Text>{`${MSG_METAS.modelos.comoFazer}: ${m.comoFazer}`}</Text>}
            <Text>{m.registros.length ? MPDF.adesao(cumpriu, m.registros.length) : MPDF.semRegistro}</Text>
            {m.registros.length > 0 && (
              <Text>{`${MPDF.registros}: ${m.registros.map((r) => `${br(r.dia)} ${ROTULO_DIA[r.cumprida ? 'cumpriu' : 'nao_cumpriu']}`).join(' · ')}`}</Text>
            )}
          </View>
        );
      })}
    </>
  );
}

/**
 * Plano 27 (RN-553; Res. CFN 594/2017, art. 4º, § 1º, IV): os recordatórios 24 h com os itens e os totais — a mesma conta do
 * plano (`totalDoRecordatorio` sobre os valores congelados ao salvar); o item sem cadastro aparece como "Sem cálculo".
 */
function Recordatorios({ lista }: { lista: DadosExportacao['recordatorios'] }) {
  return (
    <>
      <Text style={s.secao}>{MSG_RECORDATORIO.pdf.titulo}</Text>
      {lista.length === 0 && <Text>Nenhum.</Text>}
      {lista.map((r, i) => {
        const itens = r.refeicoes.flatMap((x) => x.itens);
        const t = totalDoRecordatorio(
          itens.map((x, k) => ({
            id: String(k),
            quantidadeG: x.quantidadeG,
            porCem: x.nutrientes ? { kcal: x.nutrientes.kcal, proteinaG: x.nutrientes.proteinaG, carboidratoG: x.nutrientes.carboidratoG, lipidioG: x.nutrientes.lipidioG, fibraG: x.nutrientes.fibraG } : null,
            micros: x.nutrientes?.micros ?? null,
          })),
        );
        return (
          <View key={i}>
            <Text style={s.rotulo} minPresenceAhead={28}>{`${br(r.diaRelatado)}${r.diaAtipico ? ` · ${MSG_RECORDATORIO.diaForaDoComum}` : ''}`}</Text>
            {r.refeicoes.map((x, j) => (
              <View key={j}>
                <Text style={s.subsecao} minPresenceAhead={28}>{[x.refeicao === 'Outro' && x.nome ? x.nome : x.refeicao, x.horario, x.local].filter(Boolean).join(' · ')}</Text>
                {x.itens.map((it, k) => (
                  <Text key={k}>
                    {it.alimento
                      ? `${it.alimento}${it.medida ? ` (${it.medida})` : ''} - ${it.quantidadeG !== null ? `${gTexto(it.quantidadeG)} g` : ''}${it.descricao ? ` · ${it.descricao}` : ''}`
                      : `${it.descricao ?? ''} - ${MSG_RECORDATORIO.semCalculo}`}
                  </Text>
                ))}
              </View>
            ))}
            <Text>{`${MSG_RECORDATORIO.totalDoDia}: ${kcalTexto(t.total.kcal)} kcal · proteína ${gTexto(t.total.proteinaG)} g · carboidrato ${gTexto(t.total.carboidratoG)} g · lipídio ${gTexto(t.total.lipidioG)} g · fibra ${gTexto(t.total.fibraG)} g${t.semCalculo ? ` · ${MSG_RECORDATORIO.itensSemCalculo(t.semCalculo)}` : ''}`}</Text>
            {r.observacao && <Text>{`${MSG_RECORDATORIO.observacao}: ${r.observacao}`}</Text>}
          </View>
        );
      })}
    </>
  );
}

function Prontuario({ d, nutri }: { d: DadosExportacao; nutri: string }) {
  const respondidos = d.questionarios.flatMap((q) =>
    q.situacao === 'respondido' && q.diaDaResposta && q.respondidoVia ? [{ ...q, diaDaResposta: q.diaDaResposta, respondidoVia: q.respondidoVia }] : [],
  );
  return (
    <Document title="Prontuário" author={nutri} creator="NutriDebby" producer="NutriDebby">
      <Page size="A4" style={s.pagina}>
        <Text style={s.titulo}>Prontuário nutricional</Text>
        <Text>{`${d.paciente.nome} · emitido em ${br(d.dataEmissao)} · ${nutri}`}</Text>

        <Text style={s.secao}>Identificação</Text>
        <Identificacao p={d.paciente} />

        <Text style={s.secao}>Anamneses</Text>
        {d.anamneses.length === 0 && <Text>Nenhuma.</Text>}
        {d.anamneses.map((a, i) => (
          <View key={i}>
            <Text style={s.rotulo} minPresenceAhead={28}>{`${br(a.data)} · ${a.modelo}`}</Text>
            {/* Plano 27 (RN-531; Res. CFN 594/2017, art. 3º, III): o relato copiado do questionário fica marcado SIC */}
            {a.origemQuestionario && <Text>{MSG_ENVIO.copia.notaSic(br(a.origemQuestionario.diaDaResposta))}</Text>}
            {a.respostas.map((r, j) => (
              <Text key={j}>{`${r.pergunta}: ${r.resposta}`}</Text>
            ))}
          </View>
        ))}

        {/* Plano 27 (RN-553): só os respondidos — o que o paciente informou, como enviou (cada pergunta, "Sem resposta" no branco) */}
        <Text style={s.secao}>{MSG_ENVIO.pdf.secao}</Text>
        {respondidos.length === 0 && <Text>{MSG_ENVIO.pdf.nenhum}</Text>}
        {respondidos.map((q, i) => (
          <View key={i}>
            <Text style={s.rotulo} minPresenceAhead={28}>{`${br(q.diaDaResposta)} · ${q.modelo} · ${MSG_ENVIO.pdf.via[q.respondidoVia]}`}</Text>
            {q.perguntas.map((r, j) => (
              <Text key={j}>{`${r.pergunta}: ${r.resposta ?? MSG_ENVIO.respostas.semResposta}`}</Text>
            ))}
          </View>
        ))}

        <Text style={s.secao}>Antropometria</Text>
        <Antropometria avaliacoes={d.antropometria} />

        <Text style={s.secao}>Gasto energético</Text>
        {d.gastoEnergetico.length === 0 && <Text>Nenhum.</Text>}
        {/* Plano 21 (RN-354): nome com o ano; o EER sai sem fator e sem TMB; atividades, injúria e objetivo nunca são impressos */}
        {d.gastoEnergetico.map((g, i) => (
          <Text key={i}>
            {[
              `${br(g.data)}: ${g.formula}`,
              g.fatorAtividade === null ? null : `fator ${num(g.fatorAtividade, 2)}`,
              g.tmbKcal === null ? null : `TMB ${g.tmbKcal} kcal`,
              `GET ${g.getKcal} kcal`,
            ]
              .filter((x) => x !== null)
              .join(' · ')}
          </Text>
        ))}

        <Text style={s.secao}>Exames</Text>
        {d.exames.length === 0 && <Text>Nenhum.</Text>}
        {d.exames.map((e, i) => (
          <View key={i}>
            <Text
              style={s.rotulo}
              minPresenceAhead={28}
            >{`${br(e.data)} · ${e.titulo}${e.laudo ? ` (laudo: ${e.laudo})` : e.temLaudo ? ' (laudo guardado no sistema, fora desta exportação)' : ''}`}</Text>
            {e.valores.map((v, j) => (
              <Text
                key={j}
              >{`${v.nome}: ${num(v.valor)}${v.unidade ? ` ${v.unidade}` : ''}${v.referencia ? ` (referência ${v.referencia})` : ''}`}</Text>
            ))}
          </View>
        ))}

        <Text style={s.secao}>Orientações dos atendimentos</Text>
        {d.atendimentos.length === 0 && <Text>Nenhuma.</Text>}
        {d.atendimentos.map((a, i) => (
          <Text key={i}>{`${br(a.data)}: ${a.orientacoes ?? '-'}`}</Text>
        ))}

        <Recordatorios lista={d.recordatorios} />

        <Metas metas={d.metas} emissao={d.dataEmissao} />

        <Text style={s.secao}>Pedidos do titular (LGPD)</Text>
        {d.pedidosLgpd.length === 0 && <Text>Nenhum.</Text>}
        {d.pedidosLgpd.map((r, i) => (
          <Text
            key={i}
          >{`${PEDIDO[r.tipo] ?? r.tipo} · ${SITUACAO[r.status] ?? r.status} · prazo ${br(r.prazo)}`}</Text>
        ))}

        <View style={s.rodape} fixed>
          <Text>Dados exportados do NutriDebby (LGPD, art. 18)</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber}/${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

/**
 * A Helvetica padrão só tem o conjunto WinAnsi: "≥ 40" (referência de exame), "−", emoji e afins sairiam
 * como outro caractere, sem erro. Troca os comuns por equivalentes e o resto por "?".
 */
const EQUIVALENTES: Record<string, string> = { '≥': '>=', '≤': '<=', '−': '-', '→': '->' };
const FORA_DO_WINANSI = /[^\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu;
export function paraWinAnsi(t: string): string {
  return t.replace(/[≥≤−→]/g, (c) => EQUIVALENTES[c] ?? c).replace(FORA_DO_WINANSI, '?');
}

export async function renderizarProntuario(dados: DadosExportacao, nutri: string): Promise<Buffer> {
  const limpo = JSON.parse(JSON.stringify(dados), (_k, v: unknown) =>
    typeof v === 'string' ? paraWinAnsi(v) : v,
  ) as DadosExportacao;
  return renderToBuffer(<Prontuario d={limpo} nutri={paraWinAnsi(nutri)} />);
}
