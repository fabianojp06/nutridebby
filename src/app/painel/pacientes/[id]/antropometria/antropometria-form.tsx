'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { Botao } from '@/components/ui/botao';
import { semResetAutomatico } from '@/lib/form-sem-reset';
import { formatarDecimal, lerDecimal } from '@/lib/numero';
// nunca de antropometria.ts (servidor): constantes, ferramentas e fórmulas puras (as mesmas do servidor, RNF-334)
import { CAMPOS_BIA, GRUPOS_DE_CIRCUNFERENCIA, MSG_ANTROPO, MSG_LEITURA_BIA, type Fase, type Lado, type MetodoComposicao } from '@/modules/pacientes/antropometria-constantes';
import { dataValida, idadeEm } from '@/modules/pacientes/datas';
import {
  ANO_CHUMLEA,
  classificarImc,
  estimarAlturaChumlea,
  estimarPesoChumlea,
  faixaDePesoPeloImc,
  POPULACAO_CHUMLEA,
  rcq,
  REFERENCIAS,
  superficieCorporal,
} from '@/modules/pacientes/ferramentas-avaliacao';
import { avisosDePopulacao, calcularComposicao, DOBRAS, dobrasNormalizadas, PROTOCOLOS, rotuloDoProtocolo, WELTMAN, type DobraId, type Sexo } from '@/modules/pacientes/formulas-composicao';
import type { IaNaLeituraBia } from '@/modules/ia/bioimpedancia/estado';
import type { AntropometriaState } from './actions';
import { LeituraBia, useLeituraBia, type LeituraBiaHook } from './leitura-bia';
import { Previa } from './previa';
import { SecaoDoFormulario } from './secao-do-formulario';
import { diasEntre, idDaSecao, secoesAbertas, SECOES, valoresIniciais, type LegadoNoFormulario, type SecaoId } from './valores-do-formulario';

const M = MSG_ANTROPO;
const T = MSG_ANTROPO.tela;
const CAMPO = 'w-full min-h-11 rounded-xl border border-campo bg-cartao p-2 text-texto';
const OPCAO = 'inline-flex min-h-11 cursor-pointer items-center gap-2';

type Props = {
  acao: (prev: AntropometriaState, formData: FormData) => Promise<AntropometriaState>;
  /** `nova`: a lista (sucesso em `role="status"`, foco no h2 "Nova avaliação"); `edicao`: a action redireciona ao detalhe. */
  modo: 'nova' | 'edicao';
  hoje: string;
  sexo: Sexo | null;
  dataNascimento: string | null;
  /** O link do `semCadastro` (o Perfil do paciente). */
  perfilHref: string;
  somenteLeitura: boolean;
  consultationId?: string;
  /**
   * Plano 21B (T8): o painel de leitura do relatório da balança — só na nova avaliação. `estado` é calculado no servidor
   * (`iaNaLeituraBia`, com a função liberada lida lá, LB-D39): sem ele, ou com `nada`, o formulário é o de hoje.
   */
  leituraBia?: { patientId: string; nomePaciente: string; estado: IaNaLeituraBia };
  /** Edição: os valores da avaliação gravada (`valoresDaAvaliacao`) e os legados que ela tem (RN-331). */
  inicial?: Record<string, string>;
  legados?: readonly LegadoNoFormulario[];
};

/**
 * Plano 21 (US-330 a US-337, spec §7): o formulário da avaliação em seções (`<details>`), usado na nova avaliação e na
 * edição. Os campos são controlados dentro de `Campos`, remontado a cada resposta da action (`key`): um erro devolve os
 * `valores` digitados (nada se perde; o React 19 limparia campos não controlados) e o sucesso volta aos de uma avaliação nova.
 */
export function AntropometriaForm(props: Props) {
  const { modo, somenteLeitura, consultationId } = props;
  const [state, action, pendente] = useActionState<AntropometriaState, FormData>(props.acao, {});
  // Plano 21B (T8, §7.1): o estado da importação mora AQUI (este componente não remonta); `Campos` é remontado a cada resposta
  const [pesoAtual, setPesoAtual] = useState<number | null>(null);
  const [metodoAtual, setMetodoAtual] = useState<MetodoComposicao>('nenhum');
  const bia = useLeituraBia({ patientId: props.leituraBia?.patientId ?? '', nomePaciente: props.leituraBia?.nomePaciente ?? '', estado: props.leituraBia?.estado ?? { tipo: 'nada' }, pesoAtual });
  const { zerarTudo, aposRecusaDoSalvar } = bia;
  useEffect(() => {
    if (state.ok) zerarTudo();
    else if (state.limparCamposDaIa) aposRecusaDoSalvar(state.erros?.geral ?? '');
  }, [state.ok, state.limparCamposDaIa, state.envio, state.erros?.geral, zerarTudo, aposRecusaDoSalvar]);
  const novos = valoresIniciais(props.hoje, props.dataNascimento);
  const inicial = state.valores ?? (state.ok ? novos : (props.inicial ?? novos));
  // sucesso: foco no h2 "Nova avaliação" (o formulário voltou ao começo; a mensagem fica no role="status" abaixo dele)
  useEffect(() => {
    if (state.ok) document.getElementById('nova-avaliacao')?.focus();
  }, [state.ok, state.envio]);
  const sucesso = state.ok ? [T.salva, state.mensagemDaImportacao, state.aviso, ...(state.avisos ?? [])].filter(Boolean).join(' ') : '';
  // RN-669: só com o método bioimpedância, e só o que o servidor lê (`importacao`, `ia_campos`, `anexar_relatorio`)
  const comImportacao = bia.importacaoId !== null && metodoAtual === 'bioimpedancia';
  return (
    <form action={action} ref={semResetAutomatico} noValidate className="space-y-4">
      {consultationId && <input type="hidden" name="consultationId" value={consultationId} />}
      {consultationId && <p className="text-sm text-suave">{T.ligadaAoAtendimento}</p>}
      {comImportacao && <input type="hidden" name="importacao" value={bia.importacaoId ?? ''} />}
      {comImportacao && <input type="hidden" name="ia_campos" value={bia.iaCampos.join(',')} />}
      {comImportacao && bia.anexarMesmoAssim && <input type="hidden" name="anexar_relatorio" value="1" />}
      <fieldset disabled={somenteLeitura} className="min-w-0">
        <Campos key={state.envio ?? 0} {...props} inicial={inicial} erros={state.erros ?? SEM_ERROS} bia={bia} aoMudarPeso={setPesoAtual} aoMudarMetodo={setMetodoAtual} />
      </fieldset>
      {state.erros?.geral && (
        <p role="alert" className="text-erro">
          {state.erros.geral}
        </p>
      )}
      {/* sempre montada: só o texto muda (região criada já com o texto pode não ser anunciada) */}
      {modo === 'nova' && <p role="status">{sucesso}</p>}
      {!somenteLeitura && <Botao disabled={pendente}>{modo === 'nova' ? T.salvarAvaliacao : M.salvarAlteracoes}</Botao>}
    </form>
  );
}

const SEM_ERROS: Record<string, string> = {};
const descricao = (...ids: (string | false | null | undefined)[]): string | undefined => ids.filter(Boolean).join(' ') || undefined;

function Erro({ id, children }: { id: string; children?: string }) {
  return children ? (
    <p id={id} role="alert" className="text-sm text-erro">
      {children}
    </p>
  ) : null;
}

type Valores = Record<string, string>;
type OpcaoDeRadio = { valor: string; rotulo: string; desabilitada?: boolean; descricao?: string };

function Campos(props: Props & { inicial: Valores; erros: Record<string, string>; bia: LeituraBiaHook; aoMudarPeso: (p: number | null) => void; aoMudarMetodo: (m: MetodoComposicao) => void }) {
  const { erros, sexo, dataNascimento, hoje, modo } = props;
  const [v, setV] = useState<Valores>(props.inicial);
  // a prévia lê um retrato dos valores, tirado no blur do campo ou depois de 500 ms sem digitar (spec §7)
  const [p, setP] = useState<Valores>(props.inicial);
  const [avisoMetodo, setAvisoMetodo] = useState('');
  const [abertas] = useState(() => secoesAbertas(props.inicial, erros, modo === 'edicao'));
  const raiz = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setP(v), 500);
    return () => clearTimeout(t);
  }, [v]);

  // erro: a seção dele já montou aberta; o foco vai ao primeiro campo com erro, na ordem da página
  useEffect(() => {
    if (Object.keys(erros).some((k) => k !== 'geral')) raiz.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-erro="true"]:not(:disabled)')?.focus();
  }, [erros]);

  const mudar = (k: string, valor: string, extra: Valores = {}) => setV((a) => ({ ...a, [k]: valor, ...extra }));

  // Plano 21B (T8): o que o painel manda para os campos (só aplica o que chegar DEPOIS da montagem: `Campos` remonta a cada resposta)
  const { bia } = props;
  const comandoVisto = useRef(bia.comando.n);
  const preenchidoPelaIa = useRef<Record<string, string>>({});
  const iaNomes = new Set(bia.iaCampos.map((id) => (id === 'peso_kg' ? 'pesoKg' : `bia_${id}`)));
  useEffect(() => {
    if (bia.comando.n === comandoVisto.current) return;
    comandoVisto.current = bia.comando.n;
    for (const nome of bia.comando.limpar) delete preenchidoPelaIa.current[nome];
    for (const [nome, valor] of Object.entries(bia.comando.preencher)) if (nome !== 'data') preenchidoPelaIa.current[nome] = valor;
    setV((a) => ({
      ...a,
      ...Object.fromEntries(bia.comando.limpar.map((nome) => [nome, ''])),
      ...bia.comando.preencher,
      ...(bia.comando.preencher.pesoKg !== undefined ? { pesoEstimado: 'false' } : {}),
    }));
  }, [bia.comando]);
  // depois de uma remontagem (erro de validação), o que ainda tem o valor da IA é o que voltou nos campos
  useEffect(() => {
    for (const nome of iaNomes) if (!(nome in preenchidoPelaIa.current) && props.inicial[nome] !== undefined) preenchidoPelaIa.current[nome] = props.inicial[nome];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só na montagem
  }, []);
  // editar um campo preenchido pela IA tira o id de `ia_campos` (e o texto "Preenchido pela sugestão da IA", RN-670)
  const { editado, aoMudarPeso, aoMudarMetodo } = bia && { editado: bia.editado, aoMudarPeso: props.aoMudarPeso, aoMudarMetodo: props.aoMudarMetodo };
  useEffect(() => {
    for (const [nome, valor] of Object.entries(preenchidoPelaIa.current)) {
      if (v[nome] !== valor) {
        delete preenchidoPelaIa.current[nome];
        editado(nome);
      }
    }
  }, [v, editado]);
  useEffect(() => {
    const x = lerDecimal(v.pesoKg ?? '');
    aoMudarPeso(typeof x === 'number' && !Number.isNaN(x) ? x : null);
  }, [v.pesoKg, aoMudarPeso]);
  useEffect(() => aoMudarMetodo((v.metodo || 'nenhum') as MetodoComposicao), [v.metodo, aoMudarMetodo]);
  const num = (val: Valores, k: string): number | null => {
    const x = lerDecimal(val[k] ?? '');
    return typeof x === 'number' && !Number.isNaN(x) ? x : null;
  };
  const abrir = (s: SecaoId) => {
    const d = document.getElementById(idDaSecao(s));
    if (d instanceof HTMLDetailsElement) d.open = true;
  };

  const fase = (v.fase || 'adulto') as Fase;
  const gestante = fase === 'gestante';
  const metodo = (v.metodo || 'nenhum') as MetodoComposicao;
  const semCadastro = !sexo || !dataNascimento;

  const trocarFase = (nova: string) => {
    if (nova === 'gestante' && (metodo === 'dobras' || metodo === 'weltman')) {
      // spec §7: volta o método para "Nenhum", sem apagar as dobras (o servidor descarta o que não é do método, RN-333)
      mudar('fase', nova, { metodo: 'nenhum' });
      setAvisoMetodo(M.gestanteSemDobras);
    } else mudar('fase', nova);
  };
  const trocarMetodo = (novo: MetodoComposicao) => {
    if (metodo === 'bioimpedancia' && novo !== 'bioimpedancia') bia.aoSairDaBioimpedancia(); // RN-670: o peso da IA não editado sai
    setAvisoMetodo(metodo !== 'nenhum' && novo !== metodo ? M.trocaDeMetodo(M.metodos[metodo]) : '');
    mudar('metodo', novo);
  };
  const usarEstimado = (campo: 'pesoKg' | 'alturaCm', valor: string) => {
    mudar(campo, valor, { [campo === 'pesoKg' ? 'pesoEstimado' : 'alturaEstimada']: 'true' });
    abrir('medidas');
    document.getElementById(campo)?.focus();
  };

  const entrada = (
    nome: string,
    rotulo: string,
    o: { descricao?: (string | false)[]; tipo?: string; max?: string; marca?: ReactNode; aoMudar?: (x: string) => void; rotuloPequeno?: boolean } = {},
  ) => (
    <div className="min-w-0 space-y-1" key={nome}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <label htmlFor={nome} className={o.rotuloPequeno ? 'block text-sm' : 'block font-medium'}>
          {rotulo}
        </label>
        {o.marca}
      </div>
      <input
        id={nome}
        name={nome}
        type={o.tipo ?? 'text'}
        inputMode={o.tipo ? undefined : 'decimal'}
        max={o.max}
        value={v[nome] ?? ''}
        onChange={(e) => (o.aoMudar ?? ((x: string) => mudar(nome, x)))(e.target.value)}
        aria-invalid={erros[nome] ? true : undefined}
        aria-describedby={descricao(...(o.descricao ?? []), iaNomes.has(nome) && 'preenchido-pela-ia', erros[nome] && `${nome}-erro`)}
        className={CAMPO}
      />
      <Erro id={`${nome}-erro`}>{erros[nome]}</Erro>
    </div>
  );
  const radios = (nome: string, opcoes: OpcaoDeRadio[], atual: string, aoMudar: (x: string) => void) =>
    opcoes.map((o) => (
      <label key={o.valor} className={OPCAO}>
        <input
          type="radio"
          id={`${nome}-${o.valor}`}
          name={nome}
          value={o.valor}
          checked={atual === o.valor}
          disabled={o.desabilitada}
          onChange={() => aoMudar(o.valor)}
          // o radio não aceita aria-invalid: o erro chega pelo aria-describedby, e a marca serve ao foco do primeiro erro
          data-erro={erros[nome] ? true : undefined}
          aria-describedby={descricao(o.descricao, erros[nome] && `${nome}-erro`)}
          className="size-5"
        />
        {o.rotulo}
      </label>
    ));

  // ——— prévias: as mesmas funções do servidor; só a região cujo texto mudou é anunciada ———
  const peso = num(p, 'pesoKg');
  const altura = num(p, 'alturaCm');
  const medidasOk = peso !== null && altura !== null && peso >= 1 && peso <= 400 && altura >= 30 && altura <= 250;
  const imcPrevia = medidasOk ? peso / (altura / 100) ** 2 : null;
  const dataP = p.data ?? '';
  const dataOk = dataValida(dataP) && dataP <= hoje && (!dataNascimento || dataP >= dataNascimento);
  const idade = dataNascimento && dataOk ? idadeEm(dataNascimento, dataP) : null;
  const faseP = (p.fase || 'adulto') as Fase;
  const metodoP = p.metodo || 'nenhum';

  let previaGordura: string | null = null;
  let previaPopulacao: string | null = null;
  const def = PROTOCOLOS.find((x) => x.id === p.protocolo && x.validada);
  if (metodoP === 'dobras' && def && sexo && idade !== null) {
    if (!medidasOk) previaGordura = T.percGorduraSemMedidas;
    else {
      const dobras = dobrasNormalizadas(Object.fromEntries(DOBRAS.map((d) => [d.id, num(p, `dobra_${d.id}`)])) as Partial<Record<DobraId, number | null>>);
      const r = calcularComposicao({ metodo: 'dobras', protocolo: def.id, sexo, idade, pesoKg: peso, alturaCm: altura, dobras });
      previaGordura = r.ok ? T.percGordura(formatarDecimal(r.percGordura, 2)) : r.motivo === 'faltando' ? M.dobrasFaltando(def.dobras[sexo].length) : M.protocoloIndisponivel;
      previaPopulacao = avisosDePopulacao(def.populacao[sexo], { idade, imc: imcPrevia }).join(' ') || null;
    }
  }
  if (metodoP === 'weltman' && WELTMAN.validada && sexo && medidasOk) {
    const a1 = num(p, 'weltman_abdome_1');
    const a2 = num(p, 'weltman_abdome_2');
    if (a1 !== null && a2 !== null) {
      const r = calcularComposicao({ metodo: 'weltman', sexo, pesoKg: peso, alturaCm: altura, abdome1Cm: a1, abdome2Cm: a2 });
      if (r.ok) previaGordura = T.percGordura(formatarDecimal(r.percGordura, 2));
    }
  }

  // ——— ferramentas: só as de referência validada aparecem (AF-D34); estimativa não é conduta (RN-339) ———
  const ferramentas: ReactNode[] = [];
  if (faseP !== 'gestante' && (REFERENCIAS.imc_oms.validada || REFERENCIAS.imc_lipschitz.validada)) {
    ferramentas.push(<Previa key="classificacao" texto={imcPrevia === null ? '' : (classificarImc(imcPrevia, faseP)?.texto ?? '')} />);
  }
  if (REFERENCIAS.rcq_oms.validada) {
    const r = rcq(num(p, 'circ_cintura'), num(p, 'circ_quadril'), sexo, { fase: faseP, idade });
    ferramentas.push(<Previa key="rcq" texto={r === null ? '' : 'texto' in r ? r.texto : r.faltando} />);
  }
  if (REFERENCIAS.faixa_peso.validada) ferramentas.push(<Previa key="faixa" texto={medidasOk ? faixaDePesoPeloImc(altura, faseP)?.texto : ''} />);
  if (REFERENCIAS.mosteller.validada) ferramentas.push(<Previa key="superficie" texto={medidasOk ? superficieCorporal(peso, altura)?.texto : ''} />);
  if (REFERENCIAS.chumlea_altura.validada) {
    const joelho = num(p, 'alturaJoelhoCm');
    const estimada = sexo && idade !== null && joelho !== null ? estimarAlturaChumlea(joelho, idade, sexo) : null;
    const texto = estimada === null ? '' : formatarDecimal(estimada, 1);
    ferramentas.push(
      <fieldset key="estimar-altura" className="min-w-0 space-y-2">
        <legend className="font-medium">{M.estimarAltura}</legend>
        <p className="text-sm text-suave">{M.avisoChumlea(ANO_CHUMLEA.altura, POPULACAO_CHUMLEA.altura)}</p>
        {semCadastro && <p className="text-sm">{M.semCadastro}</p>}
        <Previa id="estimativa-altura" texto={joelho === null ? M.informeAlturaDoJoelho : texto && T.alturaEstimada(texto)} />
        <Botao type="button" variante="secundario" disabled={!texto} aria-describedby="estimativa-altura" onClick={() => usarEstimado('alturaCm', texto)}>
          {M.usarValorEstimado}
        </Botao>
      </fieldset>,
    );
  }
  if (REFERENCIAS.chumlea_peso.validada) {
    const r =
      sexo && idade !== null
        ? estimarPesoChumlea({
            joelhoCm: num(p, 'alturaJoelhoCm'),
            bracoRelaxadoCm: num(p, 'estimativa_braco_relaxado_e'),
            panturrilhaCm: num(p, 'estimativa_panturrilha_e'),
            subescapularMm: num(p, 'estimativa_subescapular'),
            idade,
            sexo,
          })
        : null;
    const texto = r && r.ok ? formatarDecimal(r.pesoKg, 1) : '';
    ferramentas.push(
      <fieldset key="estimar-peso" className="min-w-0 space-y-2">
        <legend className="font-medium">{M.estimarPeso}</legend>
        <p className="text-sm text-suave">{M.avisoChumlea(ANO_CHUMLEA.peso, POPULACAO_CHUMLEA.peso)}</p>
        {semCadastro && <p className="text-sm">{M.semCadastro}</p>}
        <p className="text-sm">{T.medidasDoPeso}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {entrada('estimativa_braco_relaxado_e', `${GRUPOS_DE_CIRCUNFERENCIA[0].medidas[0].rotulo} (cm)`)}
          {entrada('estimativa_panturrilha_e', `${GRUPOS_DE_CIRCUNFERENCIA[2].medidas[0].rotulo} (cm)`)}
          {entrada('estimativa_subescapular', `${DOBRAS.find((d) => d.id === 'subescapular')!.rotulo} (mm)`)}
        </div>
        <Previa id="estimativa-peso" texto={r === null ? '' : r.ok ? T.pesoEstimado(texto) : r.erro} />
        <Botao type="button" variante="secundario" disabled={!texto} aria-describedby="estimativa-peso" onClick={() => usarEstimado('pesoKg', texto)}>
          {M.usarValorEstimado}
        </Botao>
      </fieldset>,
    );
  }

  const legados = props.legados ?? [];
  const protocolos = PROTOCOLOS.filter((x) => x.validada);
  // T5-01: sem sexo ou nascimento, uma avaliação NOVA não oferece método que calcula (dobras, Weltman); na edição de uma de
  // dobras, o método gravado fica e o protocolo gravado vai oculto (os radios dele ficam desabilitados). Na edição de outro
  // método (sem protocolo gravado), Dobras e Weltman também ficam desabilitados: trocar para Dobras não teria protocolo a
  // enviar e ficaria preso em "Protocolo indisponível." (revisão da T5, adiado para a T8)
  const calculoSemCadastro = semCadastro && (modo === 'nova' || !v.protocolo);
  const motivoDoCalculo = descricao(gestante && 'metodo-gestante', calculoSemCadastro && 'sem-cadastro');
  const protocoloOculto = semCadastro && modo === 'edicao' && !!v.protocolo;
  const escolhido = PROTOCOLOS.find((x) => x.id === v.protocolo);
  const doProtocolo = new Set<string>(sexo && escolhido ? escolhido.dobras[sexo] : []);
  const marcaEstimado = (campo: 'pesoKg' | 'alturaCm', ligada: boolean) =>
    ligada && (
      <span id={`${campo}-estimado`} className="text-sm text-suave">
        {M.estimado}
      </span>
    );

  const conteudo: Record<SecaoId, ReactNode> = {
    medidas: (
      <>
        <input type="hidden" name="pesoEstimado" value={v.pesoEstimado === 'true' ? 'true' : 'false'} />
        <input type="hidden" name="alturaEstimada" value={v.alturaEstimada === 'true' ? 'true' : 'false'} />
        {modo === 'edicao' && <input type="hidden" name="updatedAt" value={v.updatedAt ?? ''} />}
        <div className="grid gap-3 sm:grid-cols-3">
          {entrada('data', T.dataDaAvaliacao, { tipo: 'date', max: hoje })}
          {entrada('pesoKg', T.pesoKg, {
            descricao: [v.pesoEstimado === 'true' && 'pesoKg-estimado'],
            marca: marcaEstimado('pesoKg', v.pesoEstimado === 'true'),
            // editar o valor à mão limpa a marca (RN-340)
            aoMudar: (x) => mudar('pesoKg', x, { pesoEstimado: 'false' }),
          })}
          {entrada('alturaCm', T.alturaCm, {
            descricao: [v.alturaEstimada === 'true' && 'alturaCm-estimado'],
            marca: marcaEstimado('alturaCm', v.alturaEstimada === 'true'),
            aoMudar: (x) => mudar('alturaCm', x, { alturaEstimada: 'false' }),
          })}
        </div>
        <Previa texto={imcPrevia === null ? T.imcFaltando : T.imc(formatarDecimal(imcPrevia, 2))} />
      </>
    ),
    fase: (
      <>
        <fieldset className="min-w-0 space-y-1">
          <legend className="font-medium">{M.faseLegenda}</legend>
          <div className="flex flex-wrap gap-x-4">
            {radios(
              'fase',
              [
                { valor: 'adulto', rotulo: M.fases.adulto },
                { valor: 'idoso', rotulo: M.fases.idoso },
                // C-331: o sexo do cadastro (patients.sexo); sem sexo, desabilitada com o motivo; com sexo M, não aparece
                ...(sexo === 'M' ? [] : [{ valor: 'gestante', rotulo: M.fases.gestante, desabilitada: !sexo, descricao: !sexo ? 'fase-gestante-motivo' : undefined }]),
              ],
              fase,
              trocarFase,
            )}
          </div>
          {!sexo && (
            <p id="fase-gestante-motivo" className="text-sm text-suave">
              {M.gestanteSemSexo}
            </p>
          )}
          <Erro id="fase-erro">{erros.fase}</Erro>
        </fieldset>
        {gestante && (
          <>
            <fieldset className="min-w-0 space-y-1">
              <legend className="font-medium">{M.idadeGestacional}</legend>
              <div className="grid max-w-sm grid-cols-2 gap-3">
                {entrada('igSemanas', M.semanas, { rotuloPequeno: true })}
                {entrada('igDias', M.dias, { rotuloPequeno: true })}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <label htmlFor="dum" className="block text-sm">
                  {M.dum}
                </label>
                {/* sem `name`: a data da última menstruação não é enviada nem gravada */}
                <input id="dum" type="date" max={hoje} value={v.dum ?? ''} onChange={(e) => mudar('dum', e.target.value)} className={CAMPO} />
              </div>
              <Botao
                type="button"
                variante="secundario"
                onClick={() => {
                  const d = diasEntre(v.dum ?? '', v.data ?? '');
                  if (d !== null && d >= 0) mudar('igSemanas', String(Math.floor(d / 7)), { igDias: String(d % 7) });
                }}
              >
                {M.calcularPelaDum}
              </Botao>
            </div>
            {entrada('pesoPreGestacionalKg', M.pesoPreGestacional)}
          </>
        )}
      </>
    ),
    circunferencias: (
      <>
        {/* os atalhos ficam no conteúdo, nunca no <summary>; abrem a seção (se preciso) e levam o foco ao legend do grupo */}
        <nav aria-label={T.atalhos}>
          <ul className="flex flex-wrap gap-x-4">
            {GRUPOS_DE_CIRCUNFERENCIA.map((g) => (
              <li key={g.grupo}>
                <a
                  href={`#grupo-${g.grupo}`}
                  className="inline-flex min-h-11 items-center text-link underline"
                  onClick={(e) => {
                    e.preventDefault();
                    abrir('circunferencias');
                    document.getElementById(`grupo-${g.grupo}`)?.focus();
                  }}
                >
                  {M.irPara(g.rotulo)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p id="circ-unidade" className="text-sm text-suave">
          {T.emCm}
        </p>
        {GRUPOS_DE_CIRCUNFERENCIA.map((g) => (
          <fieldset key={g.grupo} className="min-w-0 space-y-3">
            <legend id={`grupo-${g.grupo}`} tabIndex={-1} className="font-semibold">
              {g.rotulo}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {g.medidas.map((m) =>
                m.comLado ? (
                  // "Direito" e "Esquerdo" lado a lado também a 360 px (campos curtos)
                  <fieldset key={m.prefixo} className="min-w-0 space-y-1" aria-describedby="circ-unidade">
                    <legend className="font-medium">{m.rotulo}</legend>
                    <div className="grid grid-cols-2 gap-2">
                      {(['d', 'e'] as const satisfies readonly Lado[]).map((l) => entrada(`circ_${m.prefixo}_${l}`, M.lados[l], { rotuloPequeno: true }))}
                    </div>
                  </fieldset>
                ) : (
                  entrada(`circ_${m.prefixo}`, m.rotulo, { descricao: ['circ-unidade'] })
                ),
              )}
            </div>
            {legados
              .filter((l) => l.grupo === g.grupo)
              .map((l) => (
                <div key={l.id} className="space-y-2 rounded-2xl border border-borda p-3">
                  {entrada(`circ_${l.id}`, M.legadoSemLado(l.rotulo), { descricao: ['circ-unidade'] })}
                  <fieldset className="min-w-0 space-y-1">
                    <legend className="text-sm font-medium">{M.legadoLegenda(l.rotulo, l.sucessora)}</legend>
                    <div className="flex flex-wrap gap-x-4">
                      {radios(
                        `legado_${l.id}`,
                        [
                          { valor: 'd', rotulo: M.lados.d },
                          { valor: 'e', rotulo: M.lados.e },
                          { valor: 'nao_sei', rotulo: M.legadoNaoSei },
                        ],
                        v[`legado_${l.id}`] || 'nao_sei',
                        (x) => mudar(`legado_${l.id}`, x),
                      )}
                    </div>
                    <Erro id={`legado_${l.id}-erro`}>{erros[`legado_${l.id}`]}</Erro>
                  </fieldset>
                </div>
              ))}
          </fieldset>
        ))}
      </>
    ),
    diametros: (
      <>
        <p id="diam-unidade" className="text-sm text-suave">
          {T.emCm}
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {entrada('diam_punho', M.diametroPunho, { descricao: ['diam-unidade'] })}
          {entrada('diam_femur', M.diametroFemur, { descricao: ['diam-unidade'] })}
          {entrada('alturaJoelhoCm', M.alturaJoelho, { descricao: ['diam-unidade'] })}
        </div>
      </>
    ),
    composicao: (
      <>
        {semCadastro && (
          <p id="sem-cadastro">
            {M.semCadastro}{' '}
            <Link href={props.perfilHref} className="text-link underline">
              {T.abrirPerfil}
            </Link>
          </p>
        )}
        <p className="text-sm text-suave">{M.metodoUnico}</p>
        <fieldset role="radiogroup" data-guia="metodo-avaliacao" className="min-w-0 space-y-1">
          <legend className="font-medium">{M.metodoLegenda}</legend>
          <div className="flex flex-wrap gap-x-4">
            {radios(
              'metodo',
              [
                { valor: 'nenhum', rotulo: M.metodos.nenhum },
                { valor: 'dobras', rotulo: M.metodos.dobras, desabilitada: gestante || calculoSemCadastro, descricao: motivoDoCalculo },
                { valor: 'bioimpedancia', rotulo: M.metodos.bioimpedancia },
                // AF-D34: o Weltman só aparece validado
                ...(WELTMAN.validada ? [{ valor: 'weltman', rotulo: M.metodos.weltman, desabilitada: gestante || calculoSemCadastro, descricao: motivoDoCalculo }] : []),
              ],
              metodo,
              (x) => trocarMetodo(x as MetodoComposicao),
            )}
          </div>
          {gestante && (
            <p id="metodo-gestante" className="text-sm text-suave">
              {M.gestanteSemDobras}
            </p>
          )}
          <Erro id="metodo-erro">{erros.metodo}</Erro>
        </fieldset>
        {/* sempre montada: o aviso de descarte na troca de método e o da gestante */}
        <p role="status" className="text-sm">
          {avisoMetodo}
        </p>
        {/* Plano 21B (T8): o texto que os campos preenchidos pela IA apontam; o painel fica montado (escondido) com outro método */}
        <span id="preenchido-pela-ia" className="sr-only">
          {MSG_LEITURA_BIA.preenchidoPelaIa}
        </span>
        <LeituraBia b={bia} visivel={metodo === 'bioimpedancia'} />
        {metodo === 'dobras' && (
          <>
            <fieldset className="min-w-0 space-y-1">
              {/* o alvo do foco do erro: os radios podem estar desabilitados (sem cadastro) */}
              <legend id="protocolo-legenda" tabIndex={-1} data-erro={erros.protocolo ? true : undefined} className="font-medium">
                {T.protocolo}
              </legend>
              {/* edição sem sexo ou nascimento: os radios desabilitados não são enviados; o protocolo gravado vai oculto, e o
                  servidor salva as dobras com o aviso de cadastro incompleto (sem %G), sem "Protocolo indisponível." */}
              {protocoloOculto && <input type="hidden" name="protocolo" value={v.protocolo} />}
              <div className="flex flex-col">
                {radios(
                  'protocolo',
                  protocolos.map((x) => ({
                    valor: x.id,
                    // sem sexo ou nascimento: o rótulo neutro (sem o autor e o ano de um sexo só), desabilitado com o motivo
                    rotulo: rotuloDoProtocolo(x.id, semCadastro ? null : sexo),
                    desabilitada: semCadastro,
                    descricao: semCadastro ? 'sem-cadastro' : undefined,
                  })),
                  v.protocolo ?? '',
                  (x) => mudar('protocolo', x),
                )}
              </div>
              <Erro id="protocolo-erro">{erros.protocolo}</Erro>
            </fieldset>
            {/* as 9 dobras sempre visíveis; as do protocolo escolhido dizem "usada neste protocolo" */}
            <fieldset className="min-w-0 space-y-2">
              <legend className="font-medium">{T.dobras}</legend>
              <div className="grid gap-3 sm:grid-cols-3">
                {DOBRAS.map((d) =>
                  entrada(`dobra_${d.id}`, d.rotulo, {
                    descricao: [doProtocolo.has(d.id) && `dobra_${d.id}-usada`],
                    marca: doProtocolo.has(d.id) && (
                      <span id={`dobra_${d.id}-usada`} className="text-sm text-suave">
                        {M.usadaNoProtocolo}
                      </span>
                    ),
                  }),
                )}
              </div>
            </fieldset>
            <Previa texto={previaGordura} />
            <Previa texto={previaPopulacao} />
            {escolhido?.temDensidade && <p className="text-sm text-suave">{M.conversao}</p>}
          </>
        )}
        {metodo === 'bioimpedancia' && (
          <>
            {gestante && <p className="text-sm">{M.biaGestante}</p>}
            <div className="grid gap-3 sm:grid-cols-3">
              {CAMPOS_BIA.filter((c) => c.id !== 'jejum').map((c) =>
                c.id === 'equipamento' ? (
                  <div key={c.id} className="min-w-0 space-y-1 sm:col-span-3">
                    <label htmlFor="bia_equipamento" className="block font-medium">
                      {c.rotulo}
                    </label>
                    <input
                      id="bia_equipamento"
                      name="bia_equipamento"
                      value={v.bia_equipamento ?? ''}
                      onChange={(e) => mudar('bia_equipamento', e.target.value)}
                      aria-invalid={erros.bia_equipamento ? true : undefined}
                      aria-describedby={descricao(iaNomes.has('bia_equipamento') && 'preenchido-pela-ia', erros.bia_equipamento && 'bia_equipamento-erro')}
                      className={CAMPO}
                    />
                    <Erro id="bia_equipamento-erro">{erros.bia_equipamento}</Erro>
                  </div>
                ) : (
                  entrada(`bia_${c.id}`, c.rotulo)
                ),
              )}
            </div>
            <fieldset className="min-w-0 space-y-1">
              <legend className="font-medium">{CAMPOS_BIA.find((c) => c.id === 'jejum')!.rotulo}</legend>
              <div className="flex flex-wrap gap-x-4">
                {radios(
                  'bia_jejum',
                  [
                    { valor: 'sim', rotulo: M.jejum.sim },
                    { valor: 'nao', rotulo: M.jejum.nao },
                    { valor: 'nao_informado', rotulo: M.jejum.naoInformado },
                  ],
                  v.bia_jejum || 'nao_informado',
                  (x) => mudar('bia_jejum', x),
                )}
              </div>
              <Erro id="bia_jejum-erro">{erros.bia_jejum}</Erro>
            </fieldset>
          </>
        )}
        {metodo === 'weltman' && WELTMAN.validada && (
          <>
            <p id="weltman-ajuda" className="text-sm text-suave">
              {M.weltmanAjuda}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {entrada('weltman_abdome_1', M.weltmanAbdome1, { descricao: ['weltman-ajuda'] })}
              {entrada('weltman_abdome_2', M.weltmanAbdome2, { descricao: ['weltman-ajuda'] })}
            </div>
            <Previa texto={previaGordura} />
          </>
        )}
      </>
    ),
    ferramentas: ferramentas.length ? <>{ferramentas}</> : <p className="text-sm text-suave">{T.semFerramentas}</p>,
    observacao: (
      <div className="space-y-1">
        <label htmlFor="observacao" className="block font-medium">
          {M.observacaoRotulo}
        </label>
        <textarea
          id="observacao"
          name="observacao"
          rows={4}
          value={v.observacao ?? ''}
          onChange={(e) => mudar('observacao', e.target.value)}
          aria-invalid={erros.observacao ? true : undefined}
          aria-describedby={descricao('observacao-ajuda', erros.observacao && 'observacao-erro')}
          className={CAMPO}
        />
        <p id="observacao-ajuda" className="text-sm text-suave">
          {M.observacaoAjuda}
        </p>
        <Erro id="observacao-erro">{erros.observacao}</Erro>
      </div>
    ),
  };

  return (
    <div ref={raiz} className="space-y-4" onBlur={() => setP(v)}>
      <div data-guia="secoes-avaliacao">
        {SECOES.map((s) => (
          <SecaoDoFormulario key={s.id} id={s.id} titulo={s.titulo} aberta={abertas.has(s.id)}>
            {conteudo[s.id]}
          </SecaoDoFormulario>
        ))}
      </div>
      {modo === 'edicao' && (
        <div className="space-y-1">
          <label htmlFor="justificativa" className="block font-medium">
            {M.justificativaRotulo}
          </label>
          <textarea
            id="justificativa"
            name="justificativa"
            rows={3}
            value={v.justificativa ?? ''}
            onChange={(e) => mudar('justificativa', e.target.value)}
            aria-invalid={erros.justificativa ? true : undefined}
            aria-describedby={descricao('justificativa-ajuda', erros.justificativa && 'justificativa-erro')}
            className={CAMPO}
          />
          <p id="justificativa-ajuda" className="text-sm text-suave">
            {M.justificativaAjuda}
          </p>
          <Erro id="justificativa-erro">{erros.justificativa}</Erro>
        </div>
      )}
    </div>
  );
}
