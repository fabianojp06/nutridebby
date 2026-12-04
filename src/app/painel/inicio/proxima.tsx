import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { CINZA_SOBRE_DESTAQUE } from '@/lib/tema/marca-tema';
import { textoSemProxima, type ResumoDoDia } from '@/modules/agenda/inicio';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import { hora, LINK_CLARO, type PropsDoCartao } from './comum';

export function CartaoProxima({ dados: dia, fuso }: PropsDoCartao<ResumoDoDia>) {
  const p = dia.proxima;
  return (
    <Cartao id="proxima" titulo={MSG_INICIO_CARTOES.proxima} destaque className="md:col-span-2 md:row-span-2" data-guia="proxima-consulta">
        {p ? (
          <div className="space-y-4">
            <p className="font-titulo text-5xl font-extrabold">{hora(p.consulta.inicio, fuso)}</p>
            <p className="text-xl font-semibold">{p.consulta.paciente}</p>
            <p>
              {[p.consulta.modalidade === 'online' ? 'Online' : 'Presencial', `${p.numero}ª consulta`, p.consulta.confirmadaVia === 'link' ? 'Confirmada pelo link' : p.consulta.confirmadaVia === 'whatsapp' ? 'Confirmada pelo WhatsApp' : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <ul className="grid gap-2 sm:grid-cols-2">
              <li className="rounded-2xl p-3" style={{ background: CINZA_SOBRE_DESTAQUE }}>{p.diario7d === 1 ? 'Diário: 1 registro em 7 dias' : `Diário: ${p.diario7d} registros em 7 dias`}</li>
              <li className="rounded-2xl p-3" style={{ background: CINZA_SOBRE_DESTAQUE }}>{`Portal: ${p.portal7d} de 7 dias`}</li>
            </ul>
            <div className="flex flex-wrap gap-2">
              <Link href={`/painel/pacientes/${p.consulta.patientId}`} className={LINK_CLARO}>Abrir prontuário</Link>
              {p.consulta.modalidade === 'online' && p.consulta.linkOnline && (
                <a href={p.consulta.linkOnline} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full border border-white px-5 font-semibold text-white">Entrar na chamada</a>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p>{textoSemProxima(dia.hoje)}</p>
            <Link href="/painel/agenda/nova" className={LINK_CLARO}>Agendar</Link>
          </div>
        )}
      </Cartao>
  );
}
