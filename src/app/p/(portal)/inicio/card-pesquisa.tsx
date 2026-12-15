import { BotaoLink } from '@/components/ui/botao';
import { MSG_NPS, TELA_DA_PESQUISA } from '@/modules/nps/constantes';
import type { PesquisaAberta } from '@/modules/nps/paciente';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';

/**
 * PD-135 (RN-NPS-07): o cartão "Pesquisa de satisfação" de Hoje, logo depois do questionário — só com a pesquisa aberta, com o
 * prazo e "Responder" (a tela tem "Agora não"). Só id e data (sem `auditRead`); sem prefetch (molde do card do questionário).
 */
export function CardPesquisa({ pesquisa, fuso }: { pesquisa: PesquisaAberta | null; fuso: string }) {
  if (!pesquisa) return null;
  const M = MSG_NPS.paciente.card;
  return (
    <section aria-labelledby="card-pesquisa" className="space-y-3 rounded-2xl border-2 border-marca bg-cartao p-4">
      <h2 id="card-pesquisa" className="font-portal-titulo text-lg font-bold">
        {M.titulo}
      </h2>
      <p>{M.texto(formatarDataNoFuso(pesquisa.expiraEm, fuso))}</p>
      <BotaoLink href={TELA_DA_PESQUISA} prefetch={false}>
        {M.responder}
      </BotaoLink>
    </section>
  );
}
