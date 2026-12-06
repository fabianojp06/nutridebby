import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { AvisoDoQuestionario } from '@/components/questionario/aviso-do-questionario';
import { TEXTO_LIVRE } from '@/components/questionario/texto-da-resposta';
import { Aviso } from '@/components/ui/aviso';
import { getEnv } from '@/env';
import { clientIp, clientIpDoLimite } from '@/lib/ip';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import { dataEHora } from '@/modules/questionarios/envios';
import { abrirPeloLink, type EstadoDoLink } from '@/modules/questionarios/link';
import { FormularioLink } from './formulario-link';

export const dynamic = 'force-dynamic';
// RN-528 (QP-D40): o <title> é fixo (nunca o nome do modelo, que pode dizer uma condição); o token está na URL — nunca como
// Referer (o next.config também manda o cabeçalho e o no-store em /questionario/*), e a página não vai a buscadores
export const metadata: Metadata = { title: M.tituloDaPagina, robots: { index: false, follow: false }, referrer: 'no-referrer' };

const FECHADO: Record<Exclude<EstadoDoLink['estado'], 'aberto'>, string> = { invalido: M.invalido, respondido: M.respondido, fechado: M.fechado, limite: M.limite };

/**
 * US-524 / RN-528: a resposta pelo link do e-mail, sem login. Sempre no claro (QP-D40: `<main className="bg-fundo …">` sem
 * `data-tema`; o `:root` é claro e a cor do consultório só chega dentro de `[data-tema]`), com o nome do consultório em texto.
 * Mostra a data da consulta, a abertura e as perguntas do snapshot — nunca o nome do paciente, o nome do modelo nem resposta.
 * O aviso termina com quem cuida dos dados e o termo do paciente em vigor num `details` (LGPD, art. 9º).
 */
export default async function QuestionarioPeloLink({ params }: PageProps<'/questionario/[token]'>) {
  const { token } = await params;
  const env = getEnv();
  const h = await headers();
  const estado = await abrirPeloLink(token, { ip: clientIp(h, env.TRUSTED_PROXIES), ipDoLimite: clientIpDoLimite(h, env.TRUSTED_PROXIES) });
  if (estado.estado !== 'aberto') {
    return (
      <main className="mx-auto min-h-dvh max-w-2xl space-y-4 bg-fundo p-4 font-sans text-texto sm:p-6">
        <h1 className="font-titulo text-2xl font-semibold">{M.tituloDaPagina}</h1>
        <Aviso tipo="aviso">{FECHADO[estado.estado]}</Aviso>
      </main>
    );
  }
  const { consultorio, formulario: f } = estado;
  const consulta = f.consultaInicio ? dataEHora(f.consultaInicio, estado.fuso) : null;
  return (
    <main className="mx-auto min-h-dvh max-w-2xl space-y-5 bg-fundo p-4 font-sans text-texto sm:p-6">
      <header className="space-y-1">
        <h1 className={`font-titulo text-2xl font-semibold ${TEXTO_LIVRE}`}>{M.link.titulo(consultorio)}</h1>
        {consulta && <p>{M.link.consulta(consulta.data, consulta.hora)}</p>}
      </header>
      {f.introducao && <p className={TEXTO_LIVRE}>{f.introducao}</p>}
      <AvisoDoQuestionario consultorio={consultorio} />
      <FormularioLink token={token} perguntas={f.perguntas} />
    </main>
  );
}
