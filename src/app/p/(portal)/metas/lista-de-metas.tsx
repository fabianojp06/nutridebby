'use client';
import { IconeDoDia } from '@/components/metas/icone-do-dia';
import { MSG_METAS, ROTULO_DIA } from '@/modules/metas/constantes';
import type { MinhaMeta } from '@/modules/metas/paciente';
import { formatarData } from '@/modules/pacientes/datas';
import { AvisosDoRegistro, BotoesDoDia, useRegistroDoDia, valoresIniciais, type Quando } from './registro-do-dia';

const M = MSG_METAS.portal;
const TEXTO_LIVRE = 'whitespace-pre-line wrap-break-word';

/**
 * US-529 / RN-548 ("Minhas metas"): por meta, o título (h2), o "Como fazer", hoje e ontem com "Cumpri"/"Não cumpri" (um
 * `role="group"` por dia, com o nome da meta e do dia) e os 5 dias anteriores só em leitura. Ontem antes do início: "Antes
 * do início", sem botões. As regiões de erro e de status de cada meta ficam dentro do item dela, logo depois dos dois dias
 * (perto do botão tocado: a 360 px, um aviso no fim da tela ficaria abaixo da dobra). Estado local, sem `router.refresh`;
 * `hoje` é o dia que o servidor leu (a página dá a `key` de `chaveDoRegistro`, T8d).
 */
export function ListaDeMetas({ metas, hoje }: { metas: MinhaMeta[]; hoje: string }) {
  const { valor, registrar, aviso, pendente } = useRegistroDoDia(valoresIniciais(metas), '/p/metas', hoje);
  const dia = (m: MinhaMeta, quando: Quando) => (
    <div role="group" aria-labelledby={`meta-${m.id} meta-${m.id}-${quando}`} className="space-y-2">
      <p id={`meta-${m.id}-${quando}`} className="font-medium">{quando === 'hoje' ? M.hoje : M.ontem}</p>
      <BotoesDoDia valor={valor(m.id, quando)} pendente={pendente(m.id, quando)} aoTocar={(c) => void registrar(m.id, quando, c)} />
    </div>
  );
  return (
    <ul className="space-y-4">
      {metas.map((m) => (
        <li key={m.id} className="space-y-3 rounded-2xl border border-borda bg-cartao p-4">
          <h2 id={`meta-${m.id}`} className={`font-portal-titulo text-lg font-extrabold ${TEXTO_LIVRE}`}>{m.titulo}</h2>
          {m.comoFazer && <p className={`text-sm ${TEXTO_LIVRE}`}>{m.comoFazer}</p>}
          {dia(m, 'hoje')}
          {m.ontemAntesDoInicio ? (
            <p>
              <span className="font-medium">{M.ontem}</span>
              {`: ${M.antesDoInicio}`}
            </p>
          ) : (
            dia(m, 'ontem')
          )}
          <AvisosDoRegistro aviso={aviso(m.id)} />
          <ol aria-label={M.anteriores} className="flex flex-wrap gap-2">
            {m.anteriores.map((d) => (
              <li key={d.dia} className="rounded-full border border-borda px-3 py-1 text-sm">
                <IconeDoDia estado={d.estado} />
                {`${formatarData(d.dia).slice(0, 5)}: ${ROTULO_DIA[d.estado]}`}
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ul>
  );
}
