import { classeDoBotao } from '@/components/ui/botao';
import { CATALOGO, PLANOS } from '@/modules/planos/catalogo';

const SITUACOES = [
  { valor: 'isenta', nome: 'Isenta' },
  { valor: 'ativa', nome: 'Ativa' },
  { valor: 'pausada', nome: 'Pausada' },
] as const;

const CAMPO = 'min-h-11 rounded-xl border border-campo bg-cartao px-3';

/** "Desde 29/12/2026", no fuso de Brasília. */
export const desdeEmBrasilia = (d: Date) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);

/** Estado da assinatura da conta: servidor puro, `<select defaultValue>` e a action já ligada pela página (funciona sem JS). */
export function AssinaturaForm({
  tenantId,
  acao,
  estado,
  plano,
  desde,
  conta,
}: {
  tenantId: string;
  acao: (dados: FormData) => Promise<void>;
  estado: string;
  plano: string | null;
  desde: Date;
  conta: string;
}) {
  const idEstado = `assinatura-estado-${tenantId}`;
  const idPlano = `assinatura-plano-${tenantId}`;
  return (
    <form action={acao} className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1">
        <label htmlFor={idEstado} className="text-sm font-medium">Situação<span className="sr-only">{` de ${conta}`}</span></label>
        <select id={idEstado} name="estado" defaultValue={estado} className={CAMPO}>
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
    </form>
  );
}
