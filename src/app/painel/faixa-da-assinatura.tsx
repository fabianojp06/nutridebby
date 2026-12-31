import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { textoDaFaixa } from '@/modules/assinatura/textos';
import { hojeNoFuso } from '@/modules/pacientes/datas';

type Props = {
  papel: string;
  tenant: { assinaturaEstado: string; assinaturaEstadoEm: Date; assinaturaPeriodoFim: string | null };
  agora?: Date;
};

const CLASSE = {
  aviso: 'border-b border-aviso bg-aviso-fundo px-4 py-2 text-sm font-medium text-aviso',
  alerta: 'border-b border-erro bg-erro-fundo px-4 py-2 text-sm font-medium text-erro',
} as const;

/** E2-03: a faixa da assinatura no topo do painel, só para a nutricionista (a recepção não vê). Server component, sem estado. */
export function FaixaDaAssinatura({ papel, tenant, agora = new Date() }: Props) {
  if (papel !== 'nutri') return null;
  const faixa = textoDaFaixa(tenant, hojeNoFuso(FUSO_DA_COBRANCA, agora));
  if (!faixa) return null;
  return (
    <div role="status" className={CLASSE[faixa.tom]}>
      {faixa.texto}
    </div>
  );
}
