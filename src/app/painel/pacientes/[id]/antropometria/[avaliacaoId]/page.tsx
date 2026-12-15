import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { classeDoBotao, BotaoLink } from '@/components/ui/botao';
import { casasDecimais, formatarDecimal } from '@/lib/numero';
import { avaliacaoDetalhada } from '@/modules/pacientes/antropometria';
import { CAMPOS_BIA, CIRCUNFERENCIAS_LEGADAS, GRUPOS_DE_CIRCUNFERENCIA, MSG_ANTROPO, MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { MSG_BLOQUEADO, MSG_CADASTRO_INCOMPLETO } from '@/modules/pacientes/base';
import { formatarData, formatarDataNoFuso } from '@/modules/pacientes/datas';
import { classificarImc, faixaDePesoPeloImc, gestacao, rcq, superficieCorporal } from '@/modules/pacientes/ferramentas-avaliacao';
import { avisosDePopulacao, DOBRAS, fracionamento, PROTOCOLOS, rotuloDoProtocolo, WELTMAN } from '@/modules/pacientes/formulas-composicao';
import { carregarProntuario } from '../../prontuario';
import { excluirAntropometriaAction } from '../actions';
import { alturaNaTela, decimalOuTraco, mbNaTela, metodoNaTela, pesoNaTela } from '../apresentacao';
import { FocoNoTitulo } from '../foco-no-titulo';
import { ArquivosDaAvaliacao, type LinhaDeArquivo } from './arquivos';
import { excluirArquivoAction } from './actions';
import { BlocoDoRelatorio, lerEstadoDoRelatorio } from './relatorio-composicao';

export const dynamic = 'force-dynamic';

const M = MSG_ANTROPO;
const T = MSG_ANTROPO.tela;

function Item({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="font-medium">{rotulo}:</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Plano 21B (US-644, RN-651): "IA · conferido em {data}" em TEXTO (nunca só cor), só no valor que veio da IA. */
function MarcaIa({ texto }: { texto: string }) {
  return <span className="ml-2 rounded-full border border-borda px-2 py-0.5 text-sm">{texto}</span>;
}

/**
 * Plano 21 (US-330 a US-337, spec §7): o detalhe da avaliação, lido por `avaliacaoDetalhada` (auditado, RN-367; outro
 * paciente ou id inexistente → 404). Medidas com "(estimado)"; classificação, RCQ, faixa de peso, superfície corporal e
 * fracionamento só das referências validadas, "segundo {referência}", calculados na leitura (estimativa não é conduta,
 * RN-339); os dados do equipamento sem cor nem classificação. `?ok=alterada` no `role="status"` sempre montado, com o foco
 * no h2. "Editar" e "Excluir avaliação" somem com o paciente bloqueado.
 */
export default async function AvaliacaoPage({ params, searchParams }: PageProps<'/painel/pacientes/[id]/antropometria/[avaliacaoId]'>) {
  const { id, avaliacaoId } = await params;
  const { ok, recalculado, cadastro, erro } = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const r = await avaliacaoDetalhada(ctx, paciente.id, avaliacaoId);
  if (!r) notFound();
  const { avaliacao: a, metodo, fase, sexo, idade } = r;
  const bloqueado = paciente.status === 'bloqueado';
  const base = `/painel/pacientes/${paciente.id}/antropometria`;
  const data = formatarData(a.data);
  const versao = typeof recalculado === 'string' && /^\d{1,4}$/.test(recalculado) ? recalculado : null;
  // T5-01: a edição de paciente sem sexo ou nascimento salva sem calcular o %G e avisa
  const status = ok === 'alterada' ? [M.alterada, versao && M.recalculado(versao), cadastro === 'incompleto' && MSG_CADASTRO_INCOMPLETO].filter(Boolean).join(' ') : null;
  // RN-350 (revisão da T6): o bloqueio no meio da exclusão volta com `?erro=bloqueado`, no `role="alert"` sempre montado
  const recusa = erro === 'bloqueado' ? MSG_BLOQUEADO : null;

  // Plano 21B (US-644): a marca de origem por valor — o id do campo → "IA · conferido em {data}" (a data no fuso do consultório)
  const marcaDe = (id: string): ReactNode => (r.origem?.campos.includes(id as never) ? <MarcaIa texto={MSG_LEITURA_BIA.marcaOrigem(formatarDataNoFuso(r.origem.conferidoEm, tenant.fuso))} /> : null);

  const circ = a.circunferencias;
  const valor = (k: string) => (typeof circ[k] === 'number' ? formatarDecimal(circ[k], 1) : '—');
  const grupos = GRUPOS_DE_CIRCUNFERENCIA.map((g) => ({
    ...g,
    medidas: g.medidas.filter((m) => (m.comLado ? Object.hasOwn(circ, `${m.prefixo}_d`) || Object.hasOwn(circ, `${m.prefixo}_e`) : Object.hasOwn(circ, m.prefixo))),
  })).filter((g) => g.medidas.length > 0);
  const legados = CIRCUNFERENCIAS_LEGADAS.filter((l) => Object.hasOwn(circ, l.id));

  // composição
  const def = metodo === 'dobras' ? PROTOCOLOS.find((x) => x.id === a.protocolo) : undefined;
  const imcDaLinha = a.imc;
  const populacao =
    sexo && idade !== null && def ? avisosDePopulacao(def.populacao[sexo], { idade, imc: imcDaLinha }) : metodo === 'weltman' && idade !== null ? avisosDePopulacao(WELTMAN.populacao, { idade, imc: imcDaLinha }) : [];
  const bia = a.bioimpedancia;
  const equipamento = typeof bia.equipamento === 'string' ? bia.equipamento : null;
  const gorda = bia.massa_gorda_kg;
  const magra = bia.massa_magra_kg;
  const somaDasMassas =
    typeof gorda === 'number' && typeof magra === 'number' && Math.abs(gorda + magra - a.pesoKg) > 1 ? M.somaDasMassas(formatarDecimal(gorda + magra, 1), formatarDecimal(a.pesoKg, 1)) : null;

  // ferramentas: só as validadas (as funções devolvem null sem a referência ligada)
  const classificacao = fase === 'gestante' || imcDaLinha === null ? null : classificarImc(imcDaLinha, fase);
  const gest =
    fase === 'gestante' && a.idadeGestacionalDias !== null && a.pesoPreGestacionalKg !== null
      ? gestacao({ idadeGestacionalDias: a.idadeGestacionalDias, pesoPreKg: a.pesoPreGestacionalKg, pesoAtualKg: a.pesoKg, alturaCm: a.alturaCm })
      : null;
  const r2 = rcq(circ.cintura ?? null, circ.quadril ?? null, sexo, { fase, idade });
  const faixa = faixaDePesoPeloImc(a.alturaCm, fase);
  const superficie = superficieCorporal(a.pesoKg, a.alturaCm);
  const frac =
    a.percGordura !== null && sexo
      ? fracionamento({ pesoKg: a.pesoKg, alturaCm: a.alturaCm, percGordura: a.percGordura, sexo, punhoCm: a.diametrosCm.punho ?? null, femurCm: a.diametrosCm.femur ?? null })
      : null;
  const ferramentas = [r2 && ('texto' in r2 ? r2.texto : r2.faltando), faixa?.texto, superficie?.texto].filter((x): x is string => !!x);

  // fotos e anexos (RN-349): da leitura auditada do detalhe, sem URL; "Abrir" passa pela rota que audita e redireciona
  const FORMATO = { pdf: 'PDF', jpg: 'JPEG', png: 'PNG' } as const;
  let n = 0;
  const linhas: LinhaDeArquivo[] = r.arquivos.map((f) => {
    const tamanho = `${mbNaTela(f.bytes)} MB`;
    const quando = formatarDataNoFuso(f.criadoEm, tenant.fuso);
    const abrir = `/api/painel/pacientes/${paciente.id}/avaliacoes/${a.id}/arquivos/${f.id}`;
    if (f.tipo === 'foto' && f.posicao) {
      return { id: f.id, foto: true, texto: M.linhaFoto(M.posicoes[f.posicao], tamanho, quando), abrir: null, excluir: { rotulo: M.arquivos.excluirFoto(M.posicoes[f.posicao].toLowerCase()), confirmar: M.confirmarExcluirFoto } };
    }
    if (f.tipo === 'laudo_equipamento') {
      return { id: f.id, foto: false, texto: M.linhaLaudo(FORMATO[f.formato], tamanho, quando), abrir: { href: abrir, rotulo: M.arquivos.abrirLaudo }, excluir: { rotulo: M.arquivos.excluirLaudo, confirmar: M.confirmarExcluirAnexo } };
    }
    n++;
    return { id: f.id, foto: false, texto: M.linhaAnexo(FORMATO[f.formato], tamanho, quando), abrir: { href: abrir, rotulo: M.arquivos.abrirAnexo(n) }, excluir: { rotulo: M.arquivos.excluirAnexo(n), confirmar: M.confirmarExcluirAnexo } };
  });
  const fotos = r.arquivos.filter((f) => f.tipo === 'foto');
  const estadoDoRelatorio = await lerEstadoDoRelatorio(ctx, paciente.id, a.id);

  return (
    <section aria-labelledby="avaliacao-titulo" className="max-w-3xl space-y-6">
      <FocoNoTitulo alvo="avaliacao-titulo" chave={status ?? recusa} />
      <div className="space-y-2">
        <h2 id="avaliacao-titulo" tabIndex={-1} className="text-lg font-semibold">
          {T.tituloDetalhe(data)}
        </h2>
        <p>
          <Link href={base} className="inline-flex min-h-11 items-center text-link underline">
            {M.voltar}
          </Link>
        </p>
        <p role="status">{status ?? ''}</p>
        <p role="alert" className="text-erro">
          {recusa ?? ''}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {!bloqueado && (
            <BotaoLink href={`${base}/${a.id}/editar`} variante="secundario" prefetch={false} data-guia="editar-avaliacao">
              {M.editar}
            </BotaoLink>
          )}
          <BotaoLink href={`${base}/${a.id}/versoes`} variante="secundario" prefetch={false} data-guia="versoes-avaliacao">
            {M.versoesAnteriores}
          </BotaoLink>
          {!bloqueado && (
            <form action={excluirAntropometriaAction.bind(null, paciente.id, a.id, 'detalhe')}>
              <ConfirmarBotao mensagem={M.confirmarExcluirAvaliacao} className={classeDoBotao('secundario')}>
                {M.excluirAvaliacao}
              </ConfirmarBotao>
            </form>
          )}
        </div>
      </div>

      <section aria-labelledby="avaliacao-medidas" className="space-y-2">
        <h3 id="avaliacao-medidas" className="font-semibold">
          {M.tituloMedidas}
        </h3>
        <dl className="space-y-1">
          <Item rotulo={M.colunas.peso}>
            {pesoNaTela(a)}
            {marcaDe('peso_kg')}
          </Item>
          <Item rotulo={M.colunas.altura}>{alturaNaTela(a)}</Item>
          <Item rotulo={M.colunas.imc}>{decimalOuTraco(imcDaLinha, 2)}</Item>
          <Item rotulo={M.colunas.fase}>{M.fases[fase]}</Item>
          {fase === 'gestante' && a.idadeGestacionalDias !== null && (
            <Item rotulo={M.idadeGestacional}>{T.idadeGestacionalValor(Math.floor(a.idadeGestacionalDias / 7), a.idadeGestacionalDias % 7)}</Item>
          )}
          {fase === 'gestante' && a.pesoPreGestacionalKg !== null && <Item rotulo={M.pesoPreGestacional}>{formatarDecimal(a.pesoPreGestacionalKg, 2)}</Item>}
          {a.alturaJoelhoCm !== null && <Item rotulo={M.alturaJoelho}>{`${formatarDecimal(a.alturaJoelhoCm, 1)} cm`}</Item>}
          {typeof a.diametrosCm.punho === 'number' && <Item rotulo={M.diametroPunho}>{`${formatarDecimal(a.diametrosCm.punho, 1)} cm`}</Item>}
          {typeof a.diametrosCm.femur === 'number' && <Item rotulo={M.diametroFemur}>{`${formatarDecimal(a.diametrosCm.femur, 1)} cm`}</Item>}
        </dl>
        {classificacao && <p>{classificacao.texto}</p>}
        {fase === 'gestante' && <p>{M.imcGestante}</p>}
        {gest && (
          <>
            <p>{gest.textoImcPre}</p>
            <p>{gest.textoGanho}</p>
            {gest.faixaTotal && <p>{gest.faixaTotal.texto}</p>}
          </>
        )}
        <h4 className="pt-2 font-semibold">{M.secoes.circunferencias}</h4>
        {grupos.length === 0 && legados.length === 0 ? (
          <p className="text-sm text-suave">{T.semCircunferencias}</p>
        ) : (
          <div role="region" aria-labelledby="avaliacao-circunferencias" tabIndex={0} className="overflow-x-auto focus-visible:outline-offset-[-3px]">
            <table className="w-full text-left">
              <caption id="avaliacao-circunferencias" className="sr-only">
                {`${M.secoes.circunferencias} (cm)`}
              </caption>
              <thead className="text-sm text-suave">
                <tr>
                  <th scope="col" className="px-2 py-1">{T.medida}</th>
                  <th scope="col" className="px-2 py-1">{M.lados.d}</th>
                  <th scope="col" className="px-2 py-1">{M.lados.e}</th>
                </tr>
              </thead>
              {grupos.map((g) => (
                <tbody key={g.grupo}>
                  <tr className="border-t border-linha">
                    <th scope="colgroup" colSpan={3} className="px-2 py-1 font-semibold">
                      {g.rotulo}
                    </th>
                  </tr>
                  {g.medidas.map((m) => (
                    <tr key={m.prefixo} className="border-t border-linha">
                      <th scope="row" className="px-2 py-1 font-normal">
                        {m.rotulo}
                      </th>
                      {m.comLado ? (
                        <>
                          <td className="px-2 py-1">{valor(`${m.prefixo}_d`)}</td>
                          <td className="px-2 py-1">{valor(`${m.prefixo}_e`)}</td>
                        </>
                      ) : (
                        <td colSpan={2} className="px-2 py-1">
                          {valor(m.prefixo)}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              ))}
              {legados.length > 0 && (
                <tbody>
                  {legados.map((l) => (
                    <tr key={l.id} className="border-t border-linha">
                      <th scope="row" className="px-2 py-1 font-normal">
                        {M.legadoSemLado(l.rotulo)}
                      </th>
                      <td colSpan={2} className="px-2 py-1">
                        {valor(l.id)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="avaliacao-composicao" className="space-y-2">
        <h3 id="avaliacao-composicao" className="font-semibold">
          {M.tituloComposicao}
        </h3>
        <dl className="space-y-1">
          <Item rotulo={M.metodoLegenda}>{metodoNaTela(metodo)}</Item>
          {metodo === 'dobras' && <Item rotulo={T.protocolo}>{rotuloDoProtocolo(a.protocolo, sexo)}</Item>}
          {metodo === 'dobras' &&
            DOBRAS.filter((d) => typeof a.dobrasMm[d.id] === 'number').map((d) => (
              <Item key={d.id} rotulo={d.rotulo}>{`${formatarDecimal(a.dobrasMm[d.id], 1)} mm`}</Item>
            ))}
          {metodo === 'weltman' && typeof a.weltmanCm.abdome_1 === 'number' && <Item rotulo={M.weltmanAbdome1}>{`${formatarDecimal(a.weltmanCm.abdome_1, 1)} cm`}</Item>}
          {metodo === 'weltman' && typeof a.weltmanCm.abdome_2 === 'number' && <Item rotulo={M.weltmanAbdome2}>{`${formatarDecimal(a.weltmanCm.abdome_2, 1)} cm`}</Item>}
          {metodo === 'bioimpedancia' &&
            CAMPOS_BIA.filter((c) => c.id !== 'equipamento' && c.id !== 'perc_gordura' && bia[c.id] !== undefined).map((c) => {
              const x = bia[c.id];
              const texto = c.id === 'jejum' ? (x === true ? M.jejum.sim : M.jejum.nao) : typeof x === 'number' ? formatarDecimal(x, c.unidade === 'nivel' ? 0 : c.unidade === 'anos' ? casasDecimais(x) : 2) : '—';
              // AF-D50: idade metabólica e gordura visceral são do equipamento, sem cor nem classificação do sistema
              const doEquipamento = (c.id === 'idade_metabolica' || c.id === 'gordura_visceral_nivel') && equipamento ? ` · ${M.doEquipamento(equipamento)}` : '';
              return (
                <Item key={c.id} rotulo={c.rotulo}>
                  {`${texto}${doEquipamento}`}
                  {marcaDe(c.id)}
                </Item>
              );
            })}
          {metodo === 'bioimpedancia' && equipamento && (
            <Item rotulo={CAMPOS_BIA.find((c) => c.id === 'equipamento')!.rotulo}>
              {equipamento}
              {marcaDe('equipamento')}
            </Item>
          )}
          {a.densidade !== null && <Item rotulo={M.camposDaVersao.densidade}>{formatarDecimal(a.densidade, 5)}</Item>}
          {a.percGordura !== null && (
            <Item rotulo={M.colunas.percGordura}>
              {formatarDecimal(a.percGordura, 2)}
              {metodo === 'bioimpedancia' && marcaDe('perc_gordura')}
            </Item>
          )}
        </dl>
        {a.densidade !== null && <p className="text-sm text-suave">{M.conversao}</p>}
        {r.origem && <p className="text-sm text-suave">{MSG_LEITURA_BIA.notaOrigem}</p>}
        {populacao.map((t) => (
          <p key={t} className="text-sm">
            {t}
          </p>
        ))}
        {somaDasMassas && <p className="text-sm">{somaDasMassas}</p>}
      </section>

      <section aria-labelledby="avaliacao-ferramentas" className="space-y-2">
        <h3 id="avaliacao-ferramentas" className="font-semibold">
          {M.tituloFerramentas}
        </h3>
        {ferramentas.length === 0 && !frac ? (
          <p className="text-sm text-suave">{T.semFerramentas}</p>
        ) : (
          <>
            {ferramentas.map((t) => (
              <p key={t}>{t}</p>
            ))}
            {frac && (
              <dl className="space-y-1">
                <Item rotulo={M.massaGorda}>{`${formatarDecimal(frac.massaGorda, 1)} kg`}</Item>
                {frac.massaOssea !== null && <Item rotulo={M.massaOssea}>{`${formatarDecimal(frac.massaOssea, 1)} kg (${M.fonteMassaOssea})`}</Item>}
                {frac.massaResidual !== null && <Item rotulo={M.massaResidual}>{`${formatarDecimal(frac.massaResidual, 1)} kg (${M.fonteMassaResidual})`}</Item>}
                {frac.massaMuscular !== null && <Item rotulo={M.massaMuscular}>{`${formatarDecimal(frac.massaMuscular, 1)} kg`}</Item>}
              </dl>
            )}
            {frac && frac.massaOssea === null && <p className="text-sm">{M.faltamDiametros}</p>}
          </>
        )}
      </section>

      <ArquivosDaAvaliacao
        patientId={paciente.id}
        avaliacaoId={a.id}
        excluirAction={excluirArquivoAction.bind(null, paciente.id, a.id)}
        linhas={linhas}
        total={M.totalArquivos(mbNaTela(r.arquivos.reduce((s, f) => s + f.bytes, 0)))}
        bloqueado={bloqueado}
        ocupadas={fotos.map((f) => f.posicao).filter((x): x is NonNullable<typeof x> => x !== null)}
        anexos={r.arquivos.length - fotos.length}
        temLaudo={r.arquivos.some((f) => f.tipo === 'laudo_equipamento')}
        verFotos={fotos.length ? `${base}/${a.id}/fotos` : null}
      />

      <BlocoDoRelatorio patientId={paciente.id} avaliacaoId={a.id} estado={estadoDoRelatorio} opcaoDeGordura={tenant.mostrarPercGorduraPaciente} bloqueado={bloqueado} />

      {a.observacao && (
        <section aria-labelledby="avaliacao-observacao" className="space-y-2">
          <h3 id="avaliacao-observacao" className="font-semibold">
            {M.tituloObservacao}
          </h3>
          <p className="whitespace-pre-line [overflow-wrap:anywhere]">{a.observacao}</p>
        </section>
      )}
    </section>
  );
}
