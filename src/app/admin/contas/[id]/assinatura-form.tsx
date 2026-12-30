import { classeDoBotao } from '@/components/ui/botao';
import { MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';
import { ESTADOS_DA_ADMIN, MANTER_A_SITUACAO, nomeDoEstado } from '@/modules/plataforma/assinatura';
import { CATALOGO, PLANOS } from '@/modules/planos/catalogo';

const SITUACOES = [
  { valor: 'isenta', nome: 'Isenta' },
  { valor: 'ativa', nome: 'Ativa' },
  { valor: 'pausada', nome: 'Pausada' },
] as const;

const CAMPO = 'min-h-11 rounded-xl border border-campo bg-cartao px-3';

/** "Desde 29/12/2026", no fuso de Brasília. */
export const desdeEmBrasilia = (d: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);

/**
 * Estado da assinatura da conta: servidor puro, `<select defaultValue>` e a action já ligada pela página (funciona sem JS).
 * E2-08: a linha "Pacientes ativos" e, na conta pausada com o ciclo guardado, o botão "Retomar o ciclo" (outro formulário).
 * E2-09: numa conta do ciclo (teste, em atraso, só exportar, encerrada), a opção "<estado> (manter)" vem selecionada (o
 * servidor só troca o plano); sem ela o navegador mostraria "Isenta" e um "Salvar" tiraria a conta do ciclo.
 */
export function AssinaturaForm({
  tenantId,
  acao,
  estado,
  plano,
  desde,
  conta,
  pacientesAtivos,
  pausa,
  retomar,
}: {
  tenantId: string;
  acao: (dados: FormData) => Promise<void>;
  estado: string;
  plano: string | null;
  desde: Date;
  conta: string;
  pacientesAtivos?: number;
  pausa?: { de: string | null; dias: number | null };
  retomar?: () => Promise<void>;
}) {
  const idEstado = `assinatura-estado-${tenantId}`;
  const idPlano = `assinatura-plano-${tenantId}`;
  const daAdmin = (ESTADOS_DA_ADMIN as readonly string[]).includes(estado);
  return (
    <>
      <form action={acao} className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={idEstado} className="text-sm font-medium">Situação<span className="sr-only">{` de ${conta}`}</span></label>
          <select id={idEstado} name="estado" defaultValue={daAdmin ? estado : MANTER_A_SITUACAO} className={CAMPO}>
            {!daAdmin && <option value={MANTER_A_SITUACAO}>{`${nomeDoEstado(estado)} (manter)`}</option>}
            {SITUACOES.map((s) => <option key={s.valor} value={s.valor}>{s.nome}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={idPlano} className="text-sm font-medium">Plano<span className="sr-only">{` de ${conta}`}</span></label>
          <select id={idPlano} name="plano" defaultValue={plano ?? ''} className={CAMPO}>
            <option value="">Nenhum</option>
            {PLANOS.map((p) => <option key={p} value={p}>{CATALOGO[p].nome}</option>)}
          </select>
        </div>
        <button className={classeDoBotao('secundario')}>Salvar plano e assinatura<span className="sr-only">{` de ${conta}`}</span></button>
        <p className="w-full text-sm text-suave">{`Desde ${desdeEmBrasilia(desde)}`}</p>
        {pacientesAtivos !== undefined && <p className="w-full text-sm">{preencher(MSG_ASSINATURA.pacientesAtivos, { n: pacientesAtivos })}</p>}
      </form>
      {estado === 'pausada' && pausa?.de && pausa.dias !== null && retomar && (
        <form action={retomar}>
          <button className={classeDoBotao('secundario')}>
            {preencher(MSG_ASSINATURA.retomarBotao, { estado: nomeDoEstado(pausa.de), n: pausa.dias })}<span className="sr-only">{` de ${conta}`}</span>
          </button>
        </form>
      )}
    </>
  );
}
