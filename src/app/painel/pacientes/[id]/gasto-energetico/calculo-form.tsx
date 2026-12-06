'use client';

import { useActionState, useEffect, useId, useRef, useState } from 'react';
import { semResetAutomatico } from '@/lib/form-sem-reset';
import { arredondar, formatarDecimal, lerDecimal } from '@/lib/numero';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import type { Fase } from '@/modules/pacientes/antropometria-constantes';
import {
  ACRESCIMO_GESTACAO_EER_2005,
  ATIVIDADES,
  avisosDaFormula,
  calcularGasto,
  energiaParaObjetivo,
  FATOR_MAX,
  FATOR_MIN,
  FATORES_INJURIA,
  FORMULAS,
  kcal,
  motivoNaoSeAplica,
  NIVEIS_ATIVIDADE,
  parcelaAtividades,
  REGRA_DE_BOLSO,
  regraDeBolso,
  TETO_FATOR_COM_ATIVIDADES,
  type DadosGasto,
  type DefFormula,
  type NivelAtividade,
} from '@/modules/pacientes/formulas-gasto';
import { imc as calcularImc } from '@/modules/pacientes/formulas';
import type { Sexo } from '@/modules/pacientes/formulas-composicao';
import { MSG_GASTO, MSG_GASTO_TELA } from '@/modules/pacientes/gasto-constantes';
import type { CalculoState } from './actions';

export type MedidasDoForm = {
  id: string | null;
  /** dd/mm/aaaa, já formatada no servidor */
  dataTexto: string | null;
  pesoKg: number | null;
  alturaCm: number | null;
  pesoEstimado: boolean;
  alturaEstimada: boolean;
  fase: Fase | null;
  idadeGestacionalDias: number | null;
};
export type MlgDoForm = { id: string; mlgKg: number; texto: string } | null;
type Aba = 'adulto' | 'atleta';

type Props = {
  acao: (prev: CalculoState, formData: FormData) => Promise<CalculoState>;
  sexo: Sexo;
  idade: number;
  medidas: MedidasDoForm;
  mlg: MlgDoForm;
  /** `?aba=` da URL (só lembra o filtro, AF-D53) */
  abaInicial: Aba;
  /** O link "Registrar avaliação", só no estado vazio */
  linkAvaliacao: string;
};

const valido = (n: number | null, min: number, max: number): n is number => typeof n === 'number' && !Number.isNaN(n) && n >= min && n <= max;
const f2 = (v: number) => formatarDecimal(v, 2);
const MAX_ATIVIDADES = 10;
const CAMPO = 'w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

type LinhaAtividade = { chave: number; id: string; minutos: string; dias: string };

/** Tenta a conta pura; entrada fora do domínio (NaN) vira `null` em vez de derrubar a tela. */
function tentar<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

/**
 * US-014 e US-343 a US-345 (Plano 21, T11): comparação das fórmulas validadas lado a lado enquanto digita, com as mesmas
 * funções puras do servidor (RNF-334). Todos os campos são controlados e o reset automático do React 19 fica cancelado
 * (SUS-108): depois de um erro, a tela continua mostrando o que foi digitado. O filtro Adulto/Atleta só esconde linhas no
 * cliente (nada recarrega) e grava `?aba=` por `history.replaceState`. A conta do servidor é a que vale: peso, altura, MET,
 * faixas, MLG e fase são conferidos lá de novo.
 */
export function CalculoForm({ acao, sexo, idade, medidas, mlg, abaInicial, linkAvaliacao }: Props) {
  const [state, action, pendente] = useActionState<CalculoState, FormData>(acao, {});
  const idBase = useId();
  const [aba, setAba] = useState<Aba>(abaInicial);
  const [peso, setPeso] = useState(medidas.pesoKg === null ? '' : formatarDecimal(medidas.pesoKg, 2)); // numeric(5,2): 60,25 não vira 60,3
  const [altura, setAltura] = useState(medidas.alturaCm === null ? '' : formatarDecimal(medidas.alturaCm, 1));
  const [pesoOriginal] = useState(peso);
  const [alturaOriginal] = useState(altura);
  const [fator, setFator] = useState('1,20');
  const [nivel, setNivel] = useState<NivelAtividade | ''>('');
  const [formula, setFormula] = useState<string>('mifflin');
  const [escondida, setEscondida] = useState('');
  const [atividades, setAtividades] = useState<LinhaAtividade[]>([]);
  const proximaChave = useRef(1);
  const [injuriaLigada, setInjuriaLigada] = useState(false);
  const [injuriaMotivo, setInjuriaMotivo] = useState('');
  const [injuriaFator, setInjuriaFator] = useState('');
  const [pesoDesejado, setPesoDesejado] = useState('');
  const [prazo, setPrazo] = useState('');
  // foco depois de incluir/remover atividade (RN do spec): o efeito roda depois da renderização com a linha nova
  const foco = useRef<'linha' | 'incluir' | null>(null);
  const botaoIncluir = useRef<HTMLButtonElement>(null);
  const primeiroCampoDaUltima = useRef<HTMLSelectElement>(null);

  // roda depois de cada mudança da lista: leva o foco à linha nova ou de volta a "Incluir atividade"
  useEffect(() => {
    if (!foco.current) return;
    (foco.current === 'linha' ? primeiroCampoDaUltima.current : botaoIncluir.current)?.focus();
    foco.current = null;
  }, [atividades]);

  // as listas validadas da P-08: seção sem item validado não aparece (a conta e o servidor também recusam)
  const atividadesValidas = ATIVIDADES.filter((a) => a.validada);
  const comAtividades = TETO_FATOR_COM_ATIVIDADES.validada && atividadesValidas.length > 0;
  const motivosValidos = FATORES_INJURIA.filter((m) => m.validada);
  const formulasValidas = FORMULAS.filter((fo) => fo.validada);
  const algumaComMlg = formulasValidas.some((fo) => fo.entradas.includes('mlg'));
  const algumEer = formulasValidas.some((fo) => fo.daGetDireto);

  const visiveis = formulasValidas.filter((fo) => fo.aba === 'ambas' || fo.aba === aba);
  const marcada = formulasValidas.find((fo) => fo.id === formula);
  const eer = !!marcada?.daGetDireto;

  const p = lerDecimal(peso);
  const a = lerDecimal(altura);
  const fatorNum = lerDecimal(fator);
  const pesoOk = valido(p, 1, 400);
  const alturaOk = valido(a, 30, 250);
  // mesmos arredondamentos que o servidor grava (peso 2 casas, altura 1)
  const pesoR = pesoOk ? arredondar(p, 2) : null;
  const alturaR = alturaOk ? arredondar(a, 1) : null;
  const fatorOk = valido(fatorNum, FATOR_MIN, FATOR_MAX);
  const imc = pesoR !== null && alturaR !== null ? tentar(() => calcularImc(pesoR, alturaR)) : null;
  const fase: Fase = medidas.fase ?? (idade >= 60 ? 'idoso' : 'adulto');
  const nivelAtual: NivelAtividade | null = NIVEIS_ATIVIDADE.find((n) => n === nivel) ?? null;

  const dados: DadosGasto | null =
    pesoR !== null && alturaR !== null
      ? { sexo, pesoKg: pesoR, alturaCm: alturaR, idade, mlgKg: mlg?.mlgKg ?? null, nivel: nivelAtual, fase, idadeGestacionalDias: fase === 'gestante' ? medidas.idadeGestacionalDias : null, imc }
      : null;

  // atividades: só as linhas completas e válidas entram na prévia
  const linhasValidas = atividades.flatMap((l) => {
    const def = atividadesValidas.find((x) => x.id === l.id);
    const m = lerDecimal(l.minutos);
    const d = lerDecimal(l.dias);
    return def && valido(m, 5, 600) && Number.isInteger(m) && valido(d, 1, 7) && Number.isInteger(d) ? [{ met: def.met, minutosDia: m, diasSemana: d }] : [];
  });
  const atividadesKcal = pesoR !== null && linhasValidas.length > 0 && !eer ? (tentar(() => parcelaAtividades(pesoR, linhasValidas)) ?? 0) : 0;
  const fatorAcima = comAtividades && !eer && atividades.length > 0 && fatorOk && fatorNum > TETO_FATOR_COM_ATIVIDADES.valor;
  const motivoDef = motivosValidos.find((m) => m.codigo === injuriaMotivo);
  const injuriaNum = lerDecimal(injuriaFator);
  const injuriaConta = injuriaLigada && !eer && motivoDef && valido(injuriaNum, motivoDef.min, motivoDef.max) ? arredondar(injuriaNum, 2) : null;

  type Linha = { fo: DefFormula; motivo: string | null; tmb: number | null; get: number | null; acrescimo: number | null; avisos: string[] };
  const linhas: Linha[] = visiveis.map((fo) => {
    const avisos = avisosDaFormula(fo, { idade, imc });
    if (!dados) return { fo, motivo: null, tmb: null, get: null, acrescimo: null, avisos };
    const motivo = motivoNaoSeAplica(fo, dados, aba);
    if (motivo) return { fo, motivo, tmb: null, get: null, acrescimo: null, avisos: [] };
    if (fo.daGetDireto) {
      const r = tentar(() => calcularGasto(fo.id, dados, { fator: null, atividadesKcal: 0, injuria: null }));
      if (!r) return { fo, motivo: null, tmb: null, get: null, acrescimo: null, avisos };
      return r.ok ? { fo, motivo: null, tmb: null, get: r.get, acrescimo: r.acrescimoGestacao, avisos } : { fo, motivo: r.motivo, tmb: null, get: null, acrescimo: null, avisos: [] };
    }
    // a TMB não depende do fator (1 só para a conta); o GET só com o fator válido
    const base = tentar(() => calcularGasto(fo.id, dados, { fator: 1, atividadesKcal: 0, injuria: null }));
    if (!base || !base.ok) return { fo, motivo: base && !base.ok ? base.motivo : null, tmb: null, get: null, acrescimo: null, avisos };
    const total = fatorOk && !fatorAcima ? tentar(() => calcularGasto(fo.id, dados, { fator: arredondar(fatorNum, 2), atividadesKcal, injuria: injuriaConta })) : null;
    return { fo, motivo: null, tmb: base.tmb, get: total && total.ok ? total.get : null, acrescimo: null, avisos };
  });
  const linhaMarcada = linhas.find((l) => l.fo.id === formula);
  const tmbMarcada = linhaMarcada?.tmb ?? null;

  // energia para o objetivo: sobre o GET da fórmula marcada, só fora do EER (o spec omite a seção no EER)
  const pesoDes = lerDecimal(pesoDesejado);
  const prazoNum = lerDecimal(prazo);
  const objetivoKcal =
    !eer && linhaMarcada?.get != null && pesoR !== null && valido(pesoDes, 30, 300) && valido(prazoNum, 7, 730) && Number.isInteger(prazoNum)
      ? tentar(() => energiaParaObjetivo({ getKcal: linhaMarcada.get as number, pesoAtualKg: pesoR, pesoDesejadoKg: arredondar(pesoDes, 2), prazoDias: prazoNum }))
      : null;
  const regra = pesoR !== null ? tentar(() => regraDeBolso(pesoR)) : null;

  const e = state.erros ?? {};
  const erroDe = (k: string) => (e[k] ? { 'aria-invalid': true as const, 'aria-describedby': `${idBase}-${k}-erro` } : {});
  const msgErro = (k: string) =>
    e[k] ? (
      <p id={`${idBase}-${k}-erro`} role="alert" className="text-sm text-erro">
        {e[k]}
      </p>
    ) : null;

  function escolherAba(nova: Aba) {
    setAba(nova);
    // AF-D53: só lembra o filtro na URL, sem navegar nem recarregar
    const url = new URL(window.location.href);
    url.searchParams.set('aba', nova);
    window.history.replaceState(window.history.state, '', url);
    const fica = formulasValidas.find((fo) => fo.id === formula && (fo.aba === 'ambas' || fo.aba === nova));
    if (formula && !fica) {
      setFormula('');
      setEscondida(MSG_GASTO.formulaEscondida);
    } else setEscondida('');
  }

  const descEer = `${idBase}-eer-total`;
  const desabilitadoPeloEer = eer ? { disabled: true, 'aria-describedby': descEer } : {};

  return (
    <form ref={semResetAutomatico} action={action} className="space-y-4">
      {medidas.id && <input type="hidden" name="anthropometryId" value={medidas.id} />}
      {mlg && <input type="hidden" name="mlgAnthropometryId" value={mlg.id} />}

      <fieldset role="radiogroup" data-guia="filtro-gasto" className="flex flex-wrap items-center gap-4">
        <legend className="font-medium">{MSG_GASTO.filtroLegenda}</legend>
        {(['adulto', 'atleta'] as const).map((x) => (
          <label key={x} className="inline-flex min-h-11 items-center gap-2">
            <input type="radio" name="aba" value={x} checked={aba === x} onChange={() => escolherAba(x)} />
            {MSG_GASTO.abas[x]}
          </label>
        ))}
      </fieldset>
      <p role="status" className="text-sm text-suave">
        {escondida}
      </p>

      {medidas.id === null && (
        <p className="text-sm">
          {MSG_GASTO_TELA.semAvaliacao}{' '}
          <a href={linkAvaliacao} className="underline">
            {MSG_GASTO.registrarAvaliacao}
          </a>
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor={`${idBase}-peso`} className="block font-medium">
            Peso (kg){medidas.pesoEstimado && peso === pesoOriginal && <> {MSG_ANTROPO.estimado}</>}
          </label>
          <input id={`${idBase}-peso`} name="pesoKg" inputMode="decimal" maxLength={8} value={peso} onChange={(ev) => setPeso(ev.target.value)} className={CAMPO} {...erroDe('pesoKg')} />
          {msgErro('pesoKg')}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${idBase}-altura`} className="block font-medium">
            Altura (cm){medidas.alturaEstimada && altura === alturaOriginal && <> {MSG_ANTROPO.estimado}</>}
          </label>
          <input id={`${idBase}-altura`} name="alturaCm" inputMode="decimal" maxLength={8} value={altura} onChange={(ev) => setAltura(ev.target.value)} className={CAMPO} {...erroDe('alturaCm')} />
          {msgErro('alturaCm')}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${idBase}-fator`} className="block font-medium">
            Fator de atividade
          </label>
          <input id={`${idBase}-fator`} name="fator" inputMode="decimal" maxLength={6} value={fator} onChange={(ev) => setFator(ev.target.value)} className={CAMPO} {...erroDe('fator')} {...desabilitadoPeloEer} />
          {fatorAcima && <p className="text-sm text-erro">{MSG_GASTO.fatorAcimaDoTeto(f2(TETO_FATOR_COM_ATIVIDADES.valor))}</p>}
          {msgErro('fator')}
        </div>
      </div>
      <p className="text-sm text-suave">
        {MSG_GASTO_TELA.idadeUsada(idade)} {MSG_GASTO_TELA.fatorFaixa(f2(FATOR_MIN), f2(FATOR_MAX))}
        {medidas.dataTexto && <> {MSG_GASTO_TELA.pesoDeAvaliacao(medidas.dataTexto)}</>}
      </p>

      {algumaComMlg && mlg && <p className="text-sm">{mlg.texto}</p>}
      {msgErro('mlg')}

      {algumEer && (
        <div className="max-w-xs space-y-1">
          <label htmlFor={`${idBase}-nivel`} className="block font-medium">
            {MSG_GASTO.nivelLegenda}
          </label>
          <select id={`${idBase}-nivel`} name="nivel" value={nivel} onChange={(ev) => setNivel(NIVEIS_ATIVIDADE.find((n) => n === ev.target.value) ?? '')} className={CAMPO} {...erroDe('nivel')}>
            <option value="">{MSG_GASTO_TELA.nivelVazio}</option>
            {NIVEIS_ATIVIDADE.map((n) => (
              <option key={n} value={n}>
                {MSG_GASTO.niveis[n]}
              </option>
            ))}
          </select>
          {msgErro('nivel')}
        </div>
      )}
      <p id={descEer} className={eer ? 'text-sm' : 'sr-only'} hidden={!eer}>
        {MSG_GASTO.eerTotal}
      </p>

      {comAtividades && (
        <details className="rounded-xl border border-linha p-3">
          <summary className="cursor-pointer font-medium">{MSG_GASTO.atividadesTitulo}</summary>
          <div className="mt-3 space-y-3">
            <p className="text-sm text-suave">{MSG_GASTO.semExercicioNoFator(f2(TETO_FATOR_COM_ATIVIDADES.valor))}</p>
            {atividades.map((l, i) => {
              const ultima = i === atividades.length - 1;
              return (
                <div key={l.chave} className="grid items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                  <div className="space-y-1">
                    <label htmlFor={`${idBase}-at-${l.chave}`} className="block text-sm">
                      {MSG_GASTO.atividade}
                    </label>
                    <select
                      id={`${idBase}-at-${l.chave}`}
                      name="atividadeId"
                      ref={ultima ? primeiroCampoDaUltima : undefined}
                      value={l.id}
                      disabled={eer}
                      aria-describedby={eer ? descEer : undefined}
                      onChange={(ev) => setAtividades((xs) => xs.map((x) => (x.chave === l.chave ? { ...x, id: ev.target.value } : x)))}
                      className={CAMPO}
                    >
                      <option value="">{MSG_GASTO_TELA.atividadeVazia}</option>
                      {atividadesValidas.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.rotulo}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`${idBase}-min-${l.chave}`} className="block text-sm">
                      {MSG_GASTO.minutosPorDia}
                    </label>
                    <input
                      id={`${idBase}-min-${l.chave}`}
                      name="atividadeMinutos"
                      inputMode="numeric"
                      maxLength={4}
                      value={l.minutos}
                      disabled={eer}
                      onChange={(ev) => setAtividades((xs) => xs.map((x) => (x.chave === l.chave ? { ...x, minutos: ev.target.value } : x)))}
                      className={CAMPO}
                      {...(e[`atividades.${i}.minutosDia`] ? { 'aria-invalid': true as const, 'aria-describedby': `${idBase}-min-${l.chave}-erro` } : {})}
                    />
                    {e[`atividades.${i}.minutosDia`] && (
                      <p id={`${idBase}-min-${l.chave}-erro`} role="alert" className="text-sm text-erro">
                        {e[`atividades.${i}.minutosDia`]}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`${idBase}-dia-${l.chave}`} className="block text-sm">
                      {MSG_GASTO.diasPorSemana}
                    </label>
                    <input
                      id={`${idBase}-dia-${l.chave}`}
                      name="atividadeDias"
                      inputMode="numeric"
                      maxLength={2}
                      value={l.dias}
                      disabled={eer}
                      onChange={(ev) => setAtividades((xs) => xs.map((x) => (x.chave === l.chave ? { ...x, dias: ev.target.value } : x)))}
                      className={CAMPO}
                      {...(e[`atividades.${i}.diasSemana`] ? { 'aria-invalid': true as const, 'aria-describedby': `${idBase}-dia-${l.chave}-erro` } : {})}
                    />
                    {e[`atividades.${i}.diasSemana`] && (
                      <p id={`${idBase}-dia-${l.chave}-erro`} role="alert" className="text-sm text-erro">
                        {e[`atividades.${i}.diasSemana`]}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="min-h-11 rounded-full border border-campo px-4"
                    onClick={() => {
                      setAtividades((xs) => xs.filter((x) => x.chave !== l.chave));
                      foco.current = 'incluir';
                    }}
                  >
                    {MSG_GASTO.remover}
                  </button>
                </div>
              );
            })}
            {msgErro('atividades')}
            <button
              type="button"
              ref={botaoIncluir}
              disabled={eer || atividades.length >= MAX_ATIVIDADES}
              aria-describedby={eer ? descEer : undefined}
              className="min-h-11 rounded-full border border-campo px-4 disabled:opacity-60"
              onClick={() => {
                setAtividades((xs) => [...xs, { chave: proximaChave.current++, id: '', minutos: '', dias: '' }]);
                foco.current = 'linha';
              }}
            >
              {MSG_GASTO.incluirAtividade}
            </button>
            {atividades.length >= MAX_ATIVIDADES && <p className="text-sm text-suave">{MSG_GASTO.ateDezAtividades}</p>}
            {atividadesKcal > 0 && <p className="text-sm">{MSG_GASTO.parcelaAtividades(kcal(atividadesKcal))}</p>}
          </div>
        </details>
      )}

      {motivosValidos.length > 0 && (
        <details className="rounded-xl border border-linha p-3">
          <summary className="cursor-pointer font-medium">Fator de injúria</summary>
          <div className="mt-3 space-y-3">
            <label className="inline-flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                name="injuriaLigada"
                checked={injuriaLigada && !eer}
                disabled={eer}
                aria-describedby={eer ? descEer : undefined}
                onChange={(ev) => setInjuriaLigada(ev.target.checked)}
              />
              {MSG_GASTO.incluirInjuria}
            </label>
            {injuriaLigada && !eer && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor={`${idBase}-im`} className="block">
                    {MSG_GASTO.motivo}
                  </label>
                  <select id={`${idBase}-im`} name="injuriaMotivo" value={injuriaMotivo} onChange={(ev) => setInjuriaMotivo(ev.target.value)} className={CAMPO} {...erroDe('injuria')}>
                    <option value="">{MSG_GASTO_TELA.injuriaMotivoVazio}</option>
                    {motivosValidos.map((m) => (
                      <option key={m.codigo} value={m.codigo}>
                        {m.rotulo}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${idBase}-if`} className="block">
                    {MSG_GASTO.fatorInjuria}
                  </label>
                  <input id={`${idBase}-if`} name="injuriaFator" inputMode="decimal" maxLength={6} value={injuriaFator} onChange={(ev) => setInjuriaFator(ev.target.value)} className={CAMPO} aria-describedby={`${idBase}-if-ajuda`} />
                </div>
                <p id={`${idBase}-if-ajuda`} className="text-sm text-suave sm:col-span-2">
                  {MSG_GASTO.injuriaAjuda(motivoDef?.fonte ?? motivosValidos[0].fonte)}
                </p>
              </div>
            )}
            {msgErro('injuria')}
          </div>
        </details>
      )}

      {!eer && (
        <details className="rounded-xl border border-linha p-3">
          <summary className="cursor-pointer font-medium">{MSG_GASTO.objetivoTitulo}</summary>
          <div className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idBase}-pd`} className="block">
                  {MSG_GASTO.pesoDesejado}
                </label>
                <input id={`${idBase}-pd`} name="pesoDesejadoKg" inputMode="decimal" maxLength={8} value={pesoDesejado} onChange={(ev) => setPesoDesejado(ev.target.value)} className={CAMPO} {...erroDe('pesoDesejadoKg')} />
                {msgErro('pesoDesejadoKg')}
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idBase}-pz`} className="block">
                  {MSG_GASTO.prazo}
                </label>
                <input id={`${idBase}-pz`} name="prazoDias" inputMode="numeric" maxLength={4} value={prazo} onChange={(ev) => setPrazo(ev.target.value)} className={CAMPO} {...erroDe('prazoDias')} />
                {msgErro('prazoDias')}
              </div>
            </div>
            {msgErro('objetivo')}
            {objetivoKcal !== null && (
              <div className="space-y-1">
                <p>{MSG_GASTO.objetivo(f2(arredondar(pesoDes ?? 0, 2)), prazoNum ?? 0, kcal(objetivoKcal))}</p>
                <p className="text-sm text-suave">{MSG_GASTO.premissa}</p>
                {tmbMarcada !== null && objetivoKcal < tmbMarcada && <p className="text-sm">{MSG_GASTO.abaixoDaTmb(kcal(tmbMarcada))}</p>}
              </div>
            )}
          </div>
        </details>
      )}

      {regra && (
        <details className="rounded-xl border border-linha p-3">
          <summary className="cursor-pointer font-medium">{MSG_GASTO.regraTitulo}</summary>
          <ul className="mt-3 space-y-1 text-sm">
            {regra.map((r) => (
              <li key={r.rotulo}>{r.texto}</li>
            ))}
            <li className="text-suave">{MSG_GASTO.fonte(REGRA_DE_BOLSO.fonte)}</li>
          </ul>
        </details>
      )}

      <fieldset>
        <legend className="font-medium">Fórmula</legend>
        <p id={`${idBase}-cap`} className="sr-only">
          {MSG_GASTO.tabelaCaption}
        </p>
        <div role="region" data-guia="comparacao-formulas" aria-labelledby={`${idBase}-cap`} tabIndex={0} className="overflow-x-auto focus-visible:outline-offset-[-3px]">
          <table className="w-full min-w-[40rem] text-left">
            <caption className="sr-only">{MSG_GASTO.tabelaCaption}</caption>
            <thead className="text-sm text-suave">
              <tr>
                <th scope="col">{MSG_GASTO.colunas.formula}</th>
                <th scope="col">{MSG_GASTO.colunas.tmb} (kcal)</th>
                <th scope="col">{MSG_GASTO.colunas.get} (kcal)</th>
                <th scope="col">{MSG_GASTO.colunas.referencia}</th>
                <th scope="col">{MSG_GASTO.colunas.usar}</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const aplica = l.motivo === null;
                return (
                  <tr key={l.fo.id} className="border-t border-linha align-top">
                    <th scope="row" className="py-2 pr-2 font-normal">
                      {l.fo.nome}
                    </th>
                    <td>{l.tmb === null ? '—' : String(kcal(l.tmb))}</td>
                    <td>{l.get === null ? '—' : String(kcal(l.get))}</td>
                    <td className="py-2 pr-2 text-sm">
                      {aplica ? l.fo.referencia : l.motivo}
                      {aplica && l.fo.daGetDireto && <span className="block text-suave">{MSG_GASTO.eerTotal}</span>}
                      {aplica && l.acrescimo !== null && l.fo.id === 'eer_2005' && fase === 'gestante' && (
                        <span className="block">{MSG_GASTO.acrescimoGestacao(trimestreDe(l.acrescimo), l.acrescimo)}</span>
                      )}
                      {aplica && l.avisos.map((av) => (
                        <span key={av} className="block text-suave">
                          {av}
                        </span>
                      ))}
                    </td>
                    <td>
                      {/* SUS-108: `checked` do estado, com o reset cancelado na ref do <form> */}
                      <input
                        name="formula"
                        type="radio"
                        value={l.fo.id}
                        checked={formula === l.fo.id}
                        disabled={!aplica && l.motivo !== MSG_GASTO.fator}
                        aria-label={`${MSG_GASTO.colunas.usar}: ${l.fo.nome}`}
                        onChange={() => {
                          setFormula(l.fo.id);
                          setEscondida('');
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {msgErro('formula')}
      </fieldset>
      {msgErro('geral')}
      <p role="status">
        {state.ok ? (state.ok.tmb === null ? `Cálculo salvo: GET ${state.ok.get} kcal.` : `Cálculo salvo: TMB ${state.ok.tmb} kcal, GET ${state.ok.get} kcal.`) : ''}
      </p>
      <button disabled={pendente} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95">
        {MSG_GASTO.salvarCalculo}
      </button>
    </form>
  );
}

/** O trimestre cujo acréscimo é este valor (`ACRESCIMO_GESTACAO_EER_2005`: 0, 340 e 452 são distintos). */
function trimestreDe(acrescimo: number): string {
  const par = Object.entries(ACRESCIMO_GESTACAO_EER_2005).find(([, v]) => v === acrescimo);
  return par ? par[0] : '';
}
