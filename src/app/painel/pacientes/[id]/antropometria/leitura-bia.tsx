'use client';

/* eslint-disable react-hooks/refs -- falso positivo do React Compiler: o objeto do hook leva só callbacks de ref (`marcarStatus`, `marcarTitulo`), que ele confunde com a leitura de `ref.current` na renderização; nenhuma ref é lida fora de efeito ou evento */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from 'react';
import { Aviso } from '@/components/ui/aviso';
import { Botao } from '@/components/ui/botao';
import { Carregando } from '@/components/ui/carregando';
import { CAMPOS_BIA, CAMPOS_LIDOS_PELA_IA, MSG_LEITURA_BIA, type CampoLidoPelaIa } from '@/modules/pacientes/antropometria-constantes';
import { POLL_IA_MS, MSG_FALHA_BIA, type MotivoFalha, type StatusTarefa } from '@/modules/ia/constantes';
import { faixaDoCampo, linhasParaATela } from '@/modules/ia/bioimpedancia/resposta';
import type { IaNaLeituraBia, PendenteDoPaciente } from '@/modules/ia/bioimpedancia/estado';
import type { LeituraBiaAberta } from '@/modules/ia/bioimpedancia/conferencia';
import type { LinhaBia } from '@/modules/ia/tipos';
import { CONSULTA_AUTOMATICA } from '@/lib/consulta-automatica';
import { formatarDecimal } from '@/lib/numero';
import { abrirLeituraBiaAction, descartarLeituraBiaAction, lerDeNovoBiaAction, relatorioPendenteAction, removerRelatorioAction } from './actions';
import { idDoNome, nomeNoFormulario, rotuloDoId, textoDoValor } from './leitura-bia-campos';

/**
 * Plano 21B (T8, US-640 a US-643, RN-669, RN-670, §7.1 a §7.3): o painel de leitura do relatório da balança dentro do
 * formulário da avaliação. O ESTADO mora em `AntropometriaForm` (`useLeituraBia`), que não remonta; `Campos` (remontado a cada
 * resposta da action) só recebe `valoresLidos` e devolve o peso. Contrato do formulário (RN-669): todo botão é `type="button"`;
 * o arquivo e as caixas "Usar" NÃO têm `name` (nada disto entra no FormData do "Salvar"); o arquivo vai por `fetch` à rota; as
 * ações são server actions chamadas do `onClick`. Só `importacao`, `ia_campos` e `anexar_relatorio` entram, como ocultos
 * (em `AntropometriaForm`). Este arquivo não lê a liberação da função (LB-D39): quem manda é o
 * `estado`, calculado no servidor.
 */
const CAMPO = 'min-h-11';
const TRAVADAS = ['falhou', 'descartada', 'expirada', 'cancelada'] as const;
const REPETIVEIS: readonly MotivoFalha[] = ['provedor_indisponivel', 'resultado_incerto', 'interrompida'];
const SEM_RELATORIO_NO_PAINEL: readonly MotivoFalha[] = ['documento_nao_reconhecido', 'arquivo_invalido'];
const DEMORA_MS = 2 * 60_000;
const NUMERICOS: readonly CampoLidoPelaIa[] = CAMPOS_LIDOS_PELA_IA.filter((c) => c !== 'equipamento' && c !== 'peso_kg');

type Tarefa = { id: string; status: StatusTarefa; erro: MotivoFalha | null; comRelatorio: boolean };

export type PedidoDePreenchimento = { n: number; preencher: Record<string, string>; limpar: string[] };

/** Ações do painel que rodam em transição: o botão que a disparou mostra o texto de espera. */
export type AcaoBia = 'retomar' | 'verValores' | 'lerDeNovo' | 'descartar' | 'remover';
export const MSG_ESPERA_BIA: Record<AcaoBia, string> = {
  retomar: 'Retomando…',
  verValores: 'Abrindo…',
  lerDeNovo: 'Lendo de novo…',
  descartar: 'Descartando…',
  remover: 'Removendo…',
};

/** Rótulo do botão: com a ação em curso, o arco e o texto de espera; senão o rótulo de sempre. */
function RotuloBia({ b, acao, rotulo }: { b: LeituraBiaHook; acao: AcaoBia; rotulo: string }) {
  return b.ocupado && b.acaoEmCurso === acao ? (
    <>
      <Carregando />
      {MSG_ESPERA_BIA[acao]}
    </>
  ) : (
    <>{rotulo}</>
  );
}

export type LeituraBiaHook = ReturnType<typeof useLeituraBia>;

/** O estado do painel e as ações dele; mora no `AntropometriaForm` para sobreviver à remontagem de `Campos`. */
export function useLeituraBia(o: { patientId: string; nomePaciente: string; estado: IaNaLeituraBia; pesoAtual: number | null }) {
  const [pendente, comecarPorPendente] = useState<PendenteDoPaciente | null>(o.estado.tipo === 'pendente' ? o.estado.pendente : null);
  const [tarefa, setTarefa] = useState<Tarefa | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [status, setStatus] = useState('');
  const [alerta, setAlerta] = useState('');
  const [erroDoArquivo, setErroDoArquivo] = useState('');
  const [demorando, setDemorando] = useState(false);
  const [leitura, setLeitura] = useState<LeituraBiaAberta | null>(null);
  const [marcadas, setMarcadas] = useState<Record<string, boolean>>({});
  const [iaCampos, setIaCampos] = useState<string[]>([]);
  const [anexarMesmoAssim, setAnexarMesmoAssim] = useState(false);
  const [mostrarRelatorio, setMostrarRelatorio] = useState(true);
  const [comando, setComando] = useState<PedidoDePreenchimento>({ n: 0, preencher: {}, limpar: [] });
  const [ocupado, iniciar] = useTransition();
  const [acaoEmCurso, setAcaoEmCurso] = useState<AcaoBia | ''>('');
  const iniciarAcao = (nome: AcaoBia, f: () => Promise<void>) => {
    setAcaoEmCurso(nome);
    iniciar(f);
  };
  const regiaoStatus = useRef<HTMLParagraphElement | null>(null);
  // refs de callback: o objeto devolvido só tem funções (nenhuma ref lida durante a renderização)
  const marcarStatus = useCallback((el: HTMLParagraphElement | null) => {
    regiaoStatus.current = el;
  }, []);
  // "Ver valores lidos" (§7.3): o foco vai ao título quando ele MONTA. O `setLeitura` roda dentro da transição (`iniciar`), que o
  // React confirma depois de um `setTimeout(…, 0)`: focar por timeout achava o h5 ainda fora da página (E2E do PR 4)
  const focarTituloAoMontar = useRef(false);
  const marcarTitulo = useCallback((el: HTMLHeadingElement | null) => {
    if (el && focarTituloAoMontar.current) {
      focarTituloAoMontar.current = false;
      el.focus();
    }
  }, []);
  const iaCamposRef = useRef<string[]>([]);
  useEffect(() => {
    iaCamposRef.current = iaCampos;
  }, [iaCampos]);
  const desdeEnvio = useRef<number>(0);

  // a prévia do arquivo escolhido (LB-D44): imagem pela URL blob local; revoga ao trocar e ao desmontar; nada sai antes do botão
  const previaUrl = useMemo(() => (arquivo && arquivo.type.startsWith('image/') ? URL.createObjectURL(arquivo) : null), [arquivo]);
  useEffect(() => {
    return () => {
      if (previaUrl) URL.revokeObjectURL(previaUrl);
    };
  }, [previaUrl]);

  const focarStatus = useCallback(() => setTimeout(() => regiaoStatus.current?.focus(), 0), []);

  // polling (RNF-100): a situação a cada POLL_IA_MS enquanto a tarefa está em andamento
  const idAcompanhado = tarefa && (tarefa.status === 'na_fila' || tarefa.status === 'processando') ? tarefa.id : null;
  useEffect(() => {
    if (!idAcompanhado) return;
    desdeEnvio.current = Date.now();
    const t = setInterval(async () => {
      if (Date.now() - desdeEnvio.current > DEMORA_MS) setDemorando(true);
      try {
        const r = await fetch(`/api/painel/ia/tarefas/${idAcompanhado}`, CONSULTA_AUTOMATICA);
        if (!r.ok) return;
        const j = (await r.json()) as { status: StatusTarefa; erro: MotivoFalha | null; comRelatorio?: boolean };
        setTarefa((a) => (a && a.id === idAcompanhado ? { ...a, status: j.status, erro: j.erro, comRelatorio: j.comRelatorio ?? a.comRelatorio } : a));
        if (j.status === 'pronta') {
          setStatus(MSG_LEITURA_BIA.prontaAnuncio); // o foco não muda: a pessoa pode estar digitando
          setDemorando(false);
        } else if (j.status === 'falhou') {
          setAlerta(MSG_FALHA_BIA[j.erro ?? 'resposta_invalida']);
          setStatus('');
          setDemorando(false);
        } else if (j.status !== 'na_fila' && j.status !== 'processando') {
          setStatus('');
          setDemorando(false);
        }
      } catch {
        /* a próxima rodada tenta de novo */
      }
    }, POLL_IA_MS);
    return () => clearInterval(t);
  }, [idAcompanhado]);

  const limparCampos = useCallback((anunciar: boolean) => {
    const ids = iaCamposRef.current;
    if (ids.length) setComando((c) => ({ n: c.n + 1, preencher: {}, limpar: ids.map(nomeNoFormulario) }));
    setIaCampos([]);
    return anunciar && ids.length > 0;
  }, []);

  const zerarSugestao = () => {
    setLeitura(null);
    setMarcadas({});
  };

  const escolherArquivo = (f: File | null) => {
    setArquivo(f);
    setErroDoArquivo('');
  };

  const enviar = async () => {
    if (!arquivo) {
      setErroDoArquivo(MSG_LEITURA_BIA.semArquivo);
      return;
    }
    setEnviando(true);
    setErroDoArquivo('');
    setAlerta('');
    setStatus(MSG_LEITURA_BIA.enviando);
    focarStatus();
    try {
      const f = new FormData();
      f.set('arquivo', arquivo);
      const r = await fetch(`/api/painel/pacientes/${o.patientId}/avaliacoes/importacoes`, { method: 'POST', body: f });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; tarefaId?: string; erros?: { geral?: string } };
      if (r.ok && j.tarefaId) {
        setTarefa({ id: j.tarefaId, status: 'na_fila', erro: null, comRelatorio: true });
        comecarPorPendente(null);
        setArquivo(null);
        setStatus(MSG_LEITURA_BIA.lendo);
      } else {
        setStatus('');
        setAlerta(j.erros?.geral ?? MSG_LEITURA_BIA.falhaNoEnvio);
      }
    } catch {
      setStatus('');
      setAlerta(MSG_LEITURA_BIA.falhaNoEnvio);
    } finally {
      setEnviando(false);
    }
  };

  const retomar = () =>
    iniciarAcao('retomar', async () => {
      const p = (await relatorioPendenteAction(o.patientId)) ?? (o.estado.tipo === 'pendente' ? o.estado.pendente : null);
      if (!p) {
        comecarPorPendente(null);
        setAlerta(MSG_LEITURA_BIA.relatorioIndisponivelPainel);
        return;
      }
      setTarefa({ id: p.tarefaId, status: p.status, erro: p.motivo, comRelatorio: true });
      comecarPorPendente(null);
      setAlerta(p.status === 'falhou' ? MSG_FALHA_BIA[p.motivo ?? 'resposta_invalida'] : '');
      setStatus(p.status === 'na_fila' || p.status === 'processando' ? MSG_LEITURA_BIA.lendo : p.status === 'pronta' ? MSG_LEITURA_BIA.prontaAnuncio : '');
      focarStatus();
    });

  const verValores = () =>
    iniciarAcao('verValores', async () => {
      if (!tarefa) return;
      const r = await abrirLeituraBiaAction(o.patientId, tarefa.id);
      if (!r.ok) {
        setAlerta(r.erro);
        return;
      }
      focarTituloAoMontar.current = true;
      setLeitura(r.leitura);
      setMarcadas({});
      setMostrarRelatorio(true);
    });

  const alternarMarca = (id: string, v: boolean) => setMarcadas((m) => ({ ...m, [id]: v }));

  const preencher = () => {
    if (!leitura) return;
    const ids = [...NUMERICOS, 'equipamento', 'peso_kg'].filter((id) => marcadas[id]);
    const quer = marcadas.data === true;
    if (!ids.length && !quer) {
      setAlerta(MSG_LEITURA_BIA.nadaMarcado);
      focarStatus();
      return;
    }
    setAlerta('');
    const valores: Record<string, string> = {};
    for (const id of ids) {
      if (id === 'equipamento') {
        if (leitura.resultado.equipamento) valores[nomeNoFormulario(id)] = leitura.resultado.equipamento;
        continue;
      }
      const l = leitura.resultado.linhas.find((x) => x.id === id);
      if (l?.situacao === 'ok') valores[nomeNoFormulario(id)] = textoDoValor(id, l.valor);
    }
    if (quer && leitura.resultado.dataMedicao) valores.data = leitura.resultado.dataMedicao; // sem origem gravada: a data é da avaliação
    const preenchidos = Object.keys(valores).filter((nome) => nome !== 'data');
    setComando((c) => ({ n: c.n + 1, preencher: valores, limpar: [] }));
    setIaCampos((a) => [...new Set([...a, ...preenchidos.map((nome) => idDoNome(nome) ?? (nome === 'bia_equipamento' ? 'equipamento' : '')).filter(Boolean)])]);
    setStatus(MSG_LEITURA_BIA.preenchidos(preenchidos.length));
    focarStatus();
  };

  const descartar = () =>
    iniciarAcao('descartar', async () => {
      if (!tarefa) return;
      const r = await descartarLeituraBiaAction(o.patientId, tarefa.id);
      if (!r.ok) {
        setAlerta(r.erro);
        return;
      }
      const limpou = limparCampos(true);
      zerarSugestao();
      setTarefa({ ...tarefa, status: 'descartada' });
      setAlerta('');
      setStatus(limpou ? `${r.mensagem} ${MSG_LEITURA_BIA.valoresIaLimpos}` : r.mensagem);
      focarStatus();
    });

  const remover = () =>
    iniciarAcao('remover', async () => {
      const id = tarefa?.id ?? pendente?.tarefaId;
      if (!id) return;
      const r = await removerRelatorioAction(o.patientId, id);
      if (!r.ok) {
        setAlerta(r.erro);
        return;
      }
      const limpou = limparCampos(true);
      zerarSugestao();
      setTarefa(null);
      comecarPorPendente(null);
      setAnexarMesmoAssim(false);
      setAlerta('');
      setStatus(limpou ? `${r.mensagem} ${MSG_LEITURA_BIA.valoresIaLimpos}` : r.mensagem);
      focarStatus();
    });

  const lerDeNovo = () =>
    iniciarAcao('lerDeNovo', async () => {
      const id = tarefa?.id;
      if (!id) return;
      const r = await lerDeNovoBiaAction(o.patientId, id);
      if (!r.ok) {
        setAlerta(r.erro);
        return;
      }
      zerarSugestao();
      setAlerta('');
      setTarefa({ id: r.tarefaId, status: 'na_fila', erro: null, comRelatorio: true });
      setStatus(r.novaCota ? `${MSG_LEITURA_BIA.lendo} ${MSG_LEITURA_BIA.novaCota}` : MSG_LEITURA_BIA.lendo);
      focarStatus();
    });

  /** O campo `nome` foi editado: o id sai de `ia_campos` (junto com o texto "Preenchido pela sugestão da IA", RN-670). */
  const editado = useCallback((nome: string) => {
    const id = nome === 'bia_equipamento' ? 'equipamento' : idDoNome(nome);
    if (id) setIaCampos((a) => (a.includes(id) ? a.filter((x) => x !== id) : a));
  }, []);

  /** Sucesso do "Salvar": o painel zera junto com o formulário. */
  const zerarTudo = useCallback(() => {
    setTarefa(null);
    comecarPorPendente(null);
    setArquivo(null);
    setLeitura(null);
    setMarcadas({});
    setIaCampos([]);
    setAnexarMesmoAssim(false);
    setStatus('');
    setAlerta('');
  }, []);

  /** A recusa do "Salvar" pela RN-670: os campos já voltaram vazios do servidor; o painel perde a sugestão. */
  const aposRecusaDoSalvar = useCallback((texto: string) => {
    setIaCampos([]);
    setLeitura(null);
    setMarcadas({});
    setAlerta(texto);
    setTimeout(() => regiaoStatus.current?.focus(), 0);
  }, []);

  /** A troca do método para fora de "Bioimpedância" limpa o peso da IA que não foi editado (RN-670). */
  const aoSairDaBioimpedancia = useCallback(() => {
    const ids = iaCamposRef.current;
    if (!ids.length) return;
    setComando((c) => ({ n: c.n + 1, preencher: {}, limpar: ids.map(nomeNoFormulario) }));
    setIaCampos([]);
    setStatus(MSG_LEITURA_BIA.valoresIaLimpos);
  }, []);

  const importacaoId = tarefa && tarefa.comRelatorio ? tarefa.id : null;
  return {
    ...o, ocupado, acaoEmCurso, pendente, tarefa, arquivo, previaUrl, enviando, status, alerta, erroDoArquivo, demorando, leitura, marcadas, iaCampos, anexarMesmoAssim, mostrarRelatorio, comando,
    marcarStatus, marcarTitulo, importacaoId,
    escolherArquivo, enviar, retomar, verValores, alternarMarca, preencher, descartar, remover, lerDeNovo, editado, zerarTudo, aposRecusaDoSalvar, aoSairDaBioimpedancia,
    setAnexarMesmoAssim, setMostrarRelatorio,
  };
}

const tamanho = (bytes: number) => `${formatarDecimal(bytes / (1024 * 1024), 1)} MB`;
const rotuloDaSituacaoDoPendente = (p: PendenteDoPaciente): string => {
  const s = MSG_LEITURA_BIA.situacaoPendente;
  return p.status === 'na_fila' || p.status === 'processando' ? s.andamento : p.status === 'pronta' ? s.pronta : p.status === 'falhou' ? s.falhou : p.status === 'descartada' ? s.descartada : p.status === 'expirada' ? s.expirada : s.cancelada;
};

/** O painel. `visivel`: o método é "Bioimpedância" (com outro método fica montado e escondido; a leitura segue acompanhada). */
export function LeituraBia({ b, visivel }: { b: LeituraBiaHook; visivel: boolean }) {
  const e = b.estado;
  if (e.tipo === 'nada') return null;
  return (
    <section aria-labelledby="leitura-bia-titulo" hidden={!visivel} className="min-w-0 space-y-3 rounded-2xl border border-borda bg-cartao p-4">
      <h4 id="leitura-bia-titulo" className="font-semibold">
        {MSG_LEITURA_BIA.titulo}
      </h4>
      {e.tipo === 'aviso' ? (
        <p className="text-sm">
          {e.texto}
          {e.linkConfiguracoes && (
            <>
              {' '}
              <Link href="/painel/configuracoes#ia" className="text-link underline">
                {MSG_LEITURA_BIA.abrirConfiguracoesIa}
              </Link>
            </>
          )}
        </p>
      ) : (
        <Corpo b={b} avisoDaCota={e.tipo === 'envio' ? e.avisoDaCota : null} />
      )}
    </section>
  );
}

function Corpo({ b, avisoDaCota }: { b: LeituraBiaHook; avisoDaCota: string | null }) {
  const t = b.tarefa;
  const emAndamento = t?.status === 'na_fila' || t?.status === 'processando';
  const final = t && (TRAVADAS as readonly string[]).includes(t.status);
  const semRelatorio = t && !emAndamento && t.status !== 'pronta' && !t.comRelatorio;
  const aberta = b.leitura !== null;
  return (
    <div className="space-y-3">
      {/* regiões sempre montadas: só o texto muda (foco por ação, §7.3) */}
      <p role="status" ref={b.marcarStatus} tabIndex={-1} className="min-h-6 text-sm">
        {b.status}
        {b.demorando && emAndamento ? ` ${MSG_LEITURA_BIA.demorando}` : ''}
      </p>
      <div role="alert" className="text-erro">
        {b.alerta && <p>{b.alerta}</p>}
      </div>

      {!t && b.pendente && (
        <div className="space-y-2">
          <p>{MSG_LEITURA_BIA.pendente(b.pendente.criadoEm, rotuloDaSituacaoDoPendente(b.pendente))}</p>
          <div className="flex flex-wrap gap-3">
            <Botao type="button" variante="secundario" onClick={b.retomar} disabled={b.ocupado} aria-busy={(b.ocupado && b.acaoEmCurso === 'retomar') || undefined} className="gap-2">
              <RotuloBia b={b} acao="retomar" rotulo={MSG_LEITURA_BIA.retomar} />
            </Botao>
            <BotaoRemover b={b} />
          </div>
        </div>
      )}

      {!t && !b.pendente && <Envio b={b} avisoDaCota={avisoDaCota} />}

      {t && (
        <div className="space-y-2">
          {emAndamento && (
            <p className="flex items-center gap-2 text-sm">
              <Carregando />
              {MSG_LEITURA_BIA.lendo}
            </p>
          )}
          {t.status === 'pronta' && !aberta && (
            <div className="flex flex-wrap gap-3">
              <Botao type="button" onClick={b.verValores} disabled={b.ocupado} aria-busy={(b.ocupado && b.acaoEmCurso === 'verValores') || undefined} className="gap-2">
                <RotuloBia b={b} acao="verValores" rotulo={MSG_LEITURA_BIA.verValores} />
              </Botao>
              <BotaoRemover b={b} />
            </div>
          )}
          {t.status === 'falhou' && t.comRelatorio && <FalhaComRelatorio b={b} t={t} />}
          {(t.status === 'descartada' || t.status === 'expirada') && t.comRelatorio && (
            <div className="space-y-2">
              <p className="text-sm">{t.status === 'expirada' ? MSG_LEITURA_BIA.expirada : MSG_LEITURA_BIA.situacaoPendente.descartada}</p>
              <p className="text-sm">{MSG_LEITURA_BIA.anexoAoSalvar}</p>
              <div className="flex flex-wrap gap-3">
                <Botao type="button" variante="secundario" onClick={b.lerDeNovo} disabled={b.ocupado} aria-busy={(b.ocupado && b.acaoEmCurso === 'lerDeNovo') || undefined} className="gap-2">
                  <RotuloBia b={b} acao="lerDeNovo" rotulo={MSG_LEITURA_BIA.lerDeNovo} />
                </Botao>
                <BotaoRemover b={b} />
              </div>
            </div>
          )}
          {t.status === 'cancelada' && t.comRelatorio && (
            <div className="space-y-2">
              <p className="text-sm">{MSG_LEITURA_BIA.cancelada}</p>
              <div className="flex flex-wrap gap-3">
                <BotaoRemover b={b} />
              </div>
            </div>
          )}
          {semRelatorio && final && <p className="text-sm">{MSG_LEITURA_BIA.relatorioIndisponivelPainel}</p>}
          {emAndamento && <BotaoRemover b={b} />}
        </div>
      )}

      {aberta && b.leitura && <Conferencia b={b} leitura={b.leitura} />}
    </div>
  );
}

function BotaoRemover({ b }: { b: LeituraBiaHook }) {
  return (
    <Botao
      type="button"
      variante="secundario"
      disabled={b.ocupado}
      aria-busy={(b.ocupado && b.acaoEmCurso === 'remover') || undefined}
      className="gap-2"
      onClick={() => {
        if (window.confirm(MSG_LEITURA_BIA.confirmarRemover)) b.remover();
      }}
    >
      <RotuloBia b={b} acao="remover" rotulo={MSG_LEITURA_BIA.remover} />
    </Botao>
  );
}

function FalhaComRelatorio({ b, t }: { b: LeituraBiaHook; t: Tarefa }) {
  const naoERelatorio = t.erro !== null && SEM_RELATORIO_NO_PAINEL.includes(t.erro);
  const repetivel = t.erro !== null && REPETIVEIS.includes(t.erro);
  return (
    <div className="space-y-2">
      {naoERelatorio ? (
        <label className="inline-flex min-h-11 items-center gap-2">
          {/* sem name: a caixa não entra no FormData; o `anexar_relatorio` é o oculto do formulário (RN-668) */}
          <input type="checkbox" className="size-5" checked={b.anexarMesmoAssim} onChange={(e) => b.setAnexarMesmoAssim(e.target.checked)} />
          {MSG_LEITURA_BIA.anexarMesmoAssim}
        </label>
      ) : (
        <p className="text-sm">{MSG_LEITURA_BIA.anexoAoSalvar}</p>
      )}
      <div className="flex flex-wrap gap-3">
        {repetivel && (
          <Botao type="button" variante="secundario" onClick={b.lerDeNovo} disabled={b.ocupado} aria-busy={(b.ocupado && b.acaoEmCurso === 'lerDeNovo') || undefined} className="gap-2">
            <RotuloBia b={b} acao="lerDeNovo" rotulo={MSG_LEITURA_BIA.tentarDeNovo} />
          </Botao>
        )}
        <BotaoRemover b={b} />
      </div>
    </div>
  );
}

function Envio({ b, avisoDaCota }: { b: LeituraBiaHook; avisoDaCota: string | null }) {
  const a = b.arquivo;
  return (
    <div className="space-y-2">
      <p className="text-sm">{MSG_LEITURA_BIA.explicacao}</p>
      <div className="space-y-1">
        <label htmlFor="relatorio-bia" className="block font-medium">
          {MSG_LEITURA_BIA.campoArquivo}
        </label>
        {/* sem name (RN-669): o arquivo vai por fetch à rota, nunca no FormData do "Salvar" */}
        <input
          id="relatorio-bia"
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          onChange={(e) => b.escolherArquivo(e.target.files?.[0] ?? null)}
          aria-describedby={['ajuda-relatorio-bia', b.erroDoArquivo && 'erro-relatorio-bia'].filter(Boolean).join(' ')}
          aria-invalid={b.erroDoArquivo ? true : undefined}
          className={`${CAMPO} w-full`}
        />
        <p id="ajuda-relatorio-bia" className="text-sm text-suave">
          {MSG_LEITURA_BIA.ajudaArquivo}
        </p>
        <p id="erro-relatorio-bia" role="alert" className="text-sm text-erro">
          {b.erroDoArquivo}
        </p>
      </div>
      {a && (
        <div className="space-y-1">
          {b.previaUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a prévia é uma URL blob: local, sem otimização
            <img src={b.previaUrl} alt={MSG_LEITURA_BIA.altPrevia} className="max-h-64 max-w-full rounded-xl border border-borda" />
          ) : (
            <p>{MSG_LEITURA_BIA.previaPdf(tamanho(a.size))}</p>
          )}
          <p className="font-medium">{MSG_LEITURA_BIA.confiraPaciente(b.nomePaciente)}</p>
        </div>
      )}
      <p className="text-sm">{MSG_LEITURA_BIA.avisoEnvio}</p>
      {avisoDaCota && <Aviso tipo="aviso" papel="nenhum">{avisoDaCota}</Aviso>}
      <Botao type="button" onClick={b.enviar} disabled={b.enviando} aria-busy={b.enviando || undefined} className="gap-2">
        {b.enviando ? (
          <>
            <Carregando />
            {MSG_LEITURA_BIA.enviando}
          </>
        ) : (
          MSG_LEITURA_BIA.enviar
        )}
      </Botao>
    </div>
  );
}

function textoDaLinha(l: LinhaBia): ReactNode {
  if (l.situacao === 'nao_encontrado') return MSG_LEITURA_BIA.naoEncontrado;
  if (l.situacao === 'ok') return null;
  const un = CAMPOS_BIA.find((c) => c.id === l.id)?.unidade;
  const u = un === '%' ? '%' : un === 'kg' ? 'kg' : un === 'anos' ? 'anos' : 'nível';
  return l.situacao === 'unidade_diferente' ? MSG_LEITURA_BIA.unidadeDiferente(u) : l.situacao === 'fora_da_faixa' ? MSG_LEITURA_BIA.foraDaFaixa(faixaDoCampo(l.id as never)) : l.situacao === 'ambiguo' ? MSG_LEITURA_BIA.ambiguo : MSG_LEITURA_BIA.naoNumerico;
}

function Conferencia({ b, leitura }: { b: LeituraBiaHook; leitura: LeituraBiaAberta }) {
  const r = leitura.resultado;
  const linhas = linhasParaATela(r, b.pesoAtual);
  const pesoLido = linhas.find((l) => l.id === 'peso_kg');
  const relatorio = `/api/painel/pacientes/${b.patientId}/avaliacoes/importacoes/${leitura.tarefaId}/relatorio`;
  const caixa = (id: string, rotulo: string) => (
    <label className="inline-flex min-h-11 items-center gap-2">
      {/* sem name (RN-669) */}
      <input type="checkbox" className="size-5" checked={b.marcadas[id] === true} onChange={(e) => b.alternarMarca(id, e.target.checked)} />
      {rotulo}
    </label>
  );
  const tabela = linhas.filter((l) => l.id !== 'peso_kg');
  return (
    <div className="space-y-3 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-4 lg:space-y-0">
      <div className="space-y-2 lg:sticky lg:top-4 lg:self-start">
        <button type="button" className="min-h-11 text-link underline lg:hidden" aria-expanded={b.mostrarRelatorio} onClick={() => b.setMostrarRelatorio(!b.mostrarRelatorio)}>
          {MSG_LEITURA_BIA.mostrarRelatorio}
        </button>
        <div className={`${b.mostrarRelatorio ? '' : 'hidden lg:block'}`}>
          {leitura.urlImagem && (
            // eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 minutos do relatório importado
            <img src={leitura.urlImagem} alt={MSG_LEITURA_BIA.altRelatorio} className="max-h-[70vh] max-w-full rounded-xl border border-borda" />
          )}
          <p>
            <a href={relatorio} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center text-link underline">
              {MSG_LEITURA_BIA.abrirRelatorioOutraAba}
            </a>
          </p>
        </div>
      </div>
      <div className="min-w-0 space-y-3">
        <h5 ref={b.marcarTitulo} tabIndex={-1} className="font-semibold">
          {MSG_LEITURA_BIA.legendaTabela}
        </h5>
        <Aviso tipo="aviso" papel="nenhum">
          {MSG_LEITURA_BIA.faixa}
        </Aviso>
        {r.equipamento && (
          <p className="flex flex-wrap items-center gap-x-3">
            <span>{MSG_LEITURA_BIA.equipamentoLido(r.equipamento)}</span>
            {caixa('equipamento', MSG_LEITURA_BIA.usarEquipamento)}
          </p>
        )}
        {pesoLido?.situacao === 'ok' && (
          <p className="flex flex-wrap items-center gap-x-3">
            <span>{MSG_LEITURA_BIA.pesoLido(textoDoValor('peso_kg', pesoLido.valor))}</span>
            {caixa('peso_kg', MSG_LEITURA_BIA.usarPeso)}
          </p>
        )}
        {r.dataMedicao && (
          <p className="flex flex-wrap items-center gap-x-3">
            <span>{MSG_LEITURA_BIA.dataLida(r.dataMedicao.split('-').reverse().join('/'))}</span>
            {caixa('data', MSG_LEITURA_BIA.usarData)}
          </p>
        )}
        <div role="region" aria-labelledby="leitura-bia-titulo" tabIndex={0} className="relative max-w-full focus-visible:outline-offset-[-3px] md:overflow-x-auto">
          <table className="w-full text-left max-md:block">
            <caption className="sr-only">{MSG_LEITURA_BIA.legendaTabela}</caption>
            <thead className="text-sm text-suave max-md:sr-only">
              <tr>
                {MSG_LEITURA_BIA.colunas.map((c) => (
                  <th key={c} scope="col" className="px-2 py-1">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-md:block">
              {tabela.map((l) => {
                const bloqueada = l.situacao !== 'ok';
                const motivo = textoDaLinha(l);
                return (
                  <tr key={l.id} className="border-t border-linha max-md:block max-md:py-2">
                    <td className="px-2 py-1 max-md:block">{bloqueada ? <span aria-hidden="true">—</span> : caixa(l.id, `${MSG_LEITURA_BIA.colunas[0]} ${rotuloDoId(l.id)}`)}</td>
                    <th scope="row" className="px-2 py-1 font-normal max-md:block">
                      {rotuloDoId(l.id)}
                    </th>
                    {l.situacao === 'nao_encontrado' ? (
                      <td colSpan={3} className="px-2 py-1 max-md:block">
                        {motivo}
                      </td>
                    ) : (
                      <>
                        <td className="px-2 py-1 max-md:block">
                          {bloqueada ? motivo : textoDoValor(l.id, l.valor)}
                          {!bloqueada && l.acimaDoPeso && <span className="block text-sm text-aviso">{MSG_LEITURA_BIA.massaAcimaDoPeso}</span>}
                        </td>
                        <td className="px-2 py-1 max-md:block">{`${l.texto} ${l.unidade}`.trim()}</td>
                        <td className="px-2 py-1 max-md:block">{l.pagina}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-suave">{MSG_LEITURA_BIA.naoLido}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Botao type="button" onClick={b.preencher}>
            {MSG_LEITURA_BIA.preencher}
          </Botao>
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-2 text-link underline disabled:opacity-60"
            disabled={b.ocupado}
            aria-busy={(b.ocupado && b.acaoEmCurso === 'descartar') || undefined}
            onClick={() => {
              if (window.confirm(MSG_LEITURA_BIA.confirmarDescartar)) b.descartar();
            }}
          >
            <RotuloBia b={b} acao="descartar" rotulo={MSG_LEITURA_BIA.descartar} />
          </button>
          <BotaoRemover b={b} />
        </div>
        <p className="text-sm">{MSG_LEITURA_BIA.anexoAoSalvar}</p>
      </div>
    </div>
  );
}

