import Link from 'next/link';
import { Carregando } from '@/components/ui/carregando';
import { EstadoTarefa } from '@/app/painel/ia/estado-tarefa';
import type { TenantContext } from '@/db/tenant';
import { AREA_ROTULO, AREAS_MODELOS_IA, MSG_MODELOS_IA, type AreaModelosIA } from '@/modules/ia/constantes';
import { situacaoDasAreas, type SituacaoDaArea } from '@/modules/ia/modelos-sugeridos';
import { formatarDataHora, formatarDataNoFuso } from '@/modules/pacientes/datas';
import { GerandoModelos } from './gerando-modelos';
import { GerarAreaForm } from './modelos-ia-form';

const LINK = 'inline-flex min-h-11 items-center rounded-full border border-campo bg-cartao px-5 font-semibold text-texto hover:bg-linha';

type Situacao = 'para_revisar' | 'tudo_aprovado' | 'nao_gerou' | 'nunca' | 'sem_modelos';
type Cartao = { situacao: Situacao; pendentes: number; planosPendentes: number; anamnesesPendentes: number };

/** A situação de uma área, para o selo e para as ações do cartão (a falha mais nova que o último pacote pronto vale mais). */
export function cartaoDaArea(s: SituacaoDaArea): Cartao {
  const p = s.pacote;
  const planosPendentes = p ? p.planos.total - p.planos.aprovados : 0;
  const anamnesesPendentes = p ? p.anamneses.total - p.anamneses.aprovadas : 0;
  const pendentes = planosPendentes + anamnesesPendentes;
  const falhouDepois = s.falhou !== null && (s.geradoEm === null || (s.falhouEm !== null && s.falhouEm > s.geradoEm));
  if (falhouDepois) return { situacao: 'nao_gerou', pendentes, planosPendentes, anamnesesPendentes };
  if (!p) return { situacao: 'nunca', pendentes: 0, planosPendentes: 0, anamnesesPendentes: 0 };
  // o pacote ficou pronto, mas a nutricionista excluiu os planos e arquivou a anamnese: nada a revisar, nada a usar
  if (p.planos.total + p.anamneses.total === 0) return { situacao: 'sem_modelos', pendentes: 0, planosPendentes: 0, anamnesesPendentes: 0 };
  return { situacao: pendentes > 0 ? 'para_revisar' : 'tudo_aprovado', pendentes, planosPendentes, anamnesesPendentes };
}

const SELO: Record<Situacao, { texto: string; classe: string }> = {
  para_revisar: { texto: MSG_MODELOS_IA.situacao.paraRevisar, classe: 'border border-aviso bg-aviso-fundo text-aviso' },
  tudo_aprovado: { texto: MSG_MODELOS_IA.situacao.tudoAprovado, classe: 'border border-ok bg-ok-fundo text-ok' },
  nao_gerou: { texto: MSG_MODELOS_IA.situacao.naoGerou, classe: 'border border-erro bg-erro-fundo text-erro' },
  nunca: { texto: MSG_MODELOS_IA.situacao.nuncaGerado, classe: 'border border-borda bg-linha text-suave' },
  sem_modelos: { texto: MSG_MODELOS_IA.situacao.semModelos, classe: 'border border-borda bg-linha text-suave' },
};

function AreaCartao({ area, s, fuso, bloqueio }: { area: AreaModelosIA; s: SituacaoDaArea; fuso: string; bloqueio: string | null }) {
  const rotulo = AREA_ROTULO[area];
  const c = cartaoDaArea(s);
  const p = s.pacote;
  const total = p ? p.planos.total + p.anamneses.total : 0;
  const temPlanos = (p?.planos.total ?? 0) > 0;
  const temAnamneses = (p?.anamneses.total ?? 0) > 0;
  // os modelos que esperam revisão aparecem também depois de uma falha: são do pacote anterior, e continuam esperando
  const mostraPendentes = c.pendentes > 0 && (c.situacao === 'para_revisar' || c.situacao === 'nao_gerou');
  const idTitulo = `modelos-ia-area-${area}`;
  return (
    <li>
      <article aria-labelledby={idTitulo} className="flex h-full flex-col gap-2 rounded-2xl border border-borda bg-cartao p-3">
        <header className="flex flex-wrap items-start justify-between gap-2">
          <h4 id={idTitulo} className="font-titulo text-base font-semibold">{rotulo}</h4>
          <span className={`rounded-full px-2 text-sm font-semibold ${SELO[c.situacao].classe}`}>{SELO[c.situacao].texto}</span>
        </header>
        {c.situacao === 'nao_gerou' && (
          <p>
            {MSG_MODELOS_IA.ultimaTentativa(s.falhouEm ? formatarDataHora(s.falhouEm, fuso) : 'data desconhecida')} {MSG_MODELOS_IA.motivo(s.falhou)}
          </p>
        )}
        {p && s.geradoEm && c.situacao !== 'nao_gerou' && <p>{MSG_MODELOS_IA.geradoEmCom(formatarDataNoFuso(s.geradoEm, fuso))}</p>}
        {p && s.geradoEm && c.situacao === 'nao_gerou' && <p className="text-suave">{`Último pacote pronto: ${formatarDataNoFuso(s.geradoEm, fuso)}.`}</p>}
        {mostraPendentes && (
          <p>
            <strong>{MSG_MODELOS_IA.esperamRevisao(c.pendentes, c.planosPendentes, c.anamnesesPendentes)}</strong>{' '}
            {total > c.pendentes && MSG_MODELOS_IA.aprovadosDe(total - c.pendentes, total)}
          </p>
        )}
        {c.situacao === 'tudo_aprovado' && <p>{MSG_MODELOS_IA.jaNaLista}</p>}
        {c.situacao === 'sem_modelos' && <p>{MSG_MODELOS_IA.semModelos}</p>}
        {c.situacao === 'nunca' && <p className="text-suave">{MSG_MODELOS_IA.nenhumDestaArea}</p>}
        <div className="mt-auto flex flex-wrap items-start gap-2 pt-1">
          {mostraPendentes ? (
            <>
              {c.planosPendentes > 0 && <Link className={LINK} href="/painel/planos/modelos" aria-label={MSG_MODELOS_IA.revisarPlanos(rotulo)}>Revisar os planos</Link>}
              {c.anamnesesPendentes > 0 && <Link className={LINK} href="/painel/anamnese/modelos" aria-label={MSG_MODELOS_IA.verAnamnese(rotulo)}>Ver a anamnese</Link>}
            </>
          ) : (
            (c.situacao === 'tudo_aprovado' || c.situacao === 'nao_gerou') && (
              <>
                {temPlanos && <Link className={LINK} href="/painel/planos/modelos" aria-label={MSG_MODELOS_IA.verPlanos(rotulo)}>Ver os planos</Link>}
                {temAnamneses && <Link className={LINK} href="/painel/anamnese/modelos" aria-label={MSG_MODELOS_IA.verAnamnese(rotulo)}>Ver a anamnese</Link>}
              </>
            )
          )}
          <GerarAreaForm
            area={area}
            rotulo={c.situacao === 'nunca' ? 'Gerar modelos' : c.situacao === 'nao_gerou' ? 'Tentar de novo' : 'Gerar de novo'}
            nome={c.situacao === 'nunca' ? MSG_MODELOS_IA.gerarArea(rotulo) : c.situacao === 'nao_gerou' ? MSG_MODELOS_IA.tentarDeNovo(rotulo) : MSG_MODELOS_IA.gerarDeNovo(rotulo)}
            principal={c.situacao === 'nunca' || c.situacao === 'nao_gerou' || c.situacao === 'sem_modelos'}
            desligado={bloqueio}
          />
        </div>
        {(c.situacao === 'para_revisar' || c.situacao === 'tudo_aprovado') && <p className="text-sm text-suave">{MSG_MODELOS_IA.gerarDeNovoAviso}</p>}
      </article>
    </li>
  );
}

/**
 * US-123 "Onde fica", reorganizado em 24/12/2026: um cartão por área (a situação dela, a falha só na área a que pertence,
 * quantos modelos do último pacote já foram aprovados e os atalhos para revisar), os três passos e o pacote em andamento
 * (acompanhado só pela situação, sem auditoria). Renderizado por `IaSecao` só com a IA ativa no consultório. `pedido`:
 * a página recebeu `?modelos=pedido` do `pedirModelosAction`; o foco vai para a confirmação "Gerando…".
 */
export async function ModelosIa({ ctx, fuso, pedido = false }: { ctx: TenantContext; fuso: string; pedido?: boolean }) {
  const s = await situacaoDasAreas(ctx);
  const andamento = AREAS_MODELOS_IA.find((a) => s[a].emAndamento);
  return (
    <section id="modelos-ia" aria-labelledby="modelos-ia-titulo" data-guia="modelos-ia" className="scroll-mt-24 space-y-3 border-t border-borda pt-3">
      <h3 id="modelos-ia-titulo" className="font-semibold">{MSG_MODELOS_IA.titulo}</h3>
      <p className="text-suave">{MSG_MODELOS_IA.explicacaoCurta}</p>
      <ol className="grid gap-2 sm:grid-cols-3" aria-label="Como funciona">
        {MSG_MODELOS_IA.passos.map((p, i) => (
          <li key={p.titulo} className="flex items-start gap-2 rounded-xl bg-linha p-2">
            <span aria-hidden="true" className="grid h-6 w-6 flex-none place-items-center rounded-full bg-destaque text-sm font-semibold text-white">{i + 1}</span>
            <span><strong>{p.titulo}.</strong> <span className="text-suave">{p.texto}</span></span>
          </li>
        ))}
      </ol>
      {andamento && (
        <GerandoModelos focar={pedido}>
          <Carregando /> {MSG_MODELOS_IA.gerando(AREA_ROTULO[andamento])}
          <EstadoTarefa url={`/api/painel/ia/geracoes/${s[andamento].emAndamento!.id}`} />
          <span className="block text-sm text-suave">{MSG_MODELOS_IA.continuarUsando}</span>
        </GerandoModelos>
      )}
      <ul className="grid gap-3 md:grid-cols-2">
        {AREAS_MODELOS_IA.map((a) => (
          <AreaCartao key={a} area={a} s={s[a]} fuso={fuso} bloqueio={andamento && andamento !== a ? MSG_MODELOS_IA.aguarde(AREA_ROTULO[andamento]) : andamento === a ? MSG_MODELOS_IA.aguarde(AREA_ROTULO[a]) : null} />
        ))}
      </ul>
    </section>
  );
}
