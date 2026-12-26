'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Botao } from '@/components/ui/botao';
import { Carregando } from '@/components/ui/carregando';
import { CONSULTA_AUTOMATICA } from '@/lib/consulta-automatica';
import { MSG_FORMULARIOS } from '@/modules/formularios/constantes';

/** 3 s × 20 ciclos = 60 s (spec §7): passado o teto, a linha diz que está demorando. */
const INTERVALO_MS = 3000;
const CICLOS = 20;

const semAssinatura = () => () => {};

/**
 * Plano 29 (spec §7, molde `AtualizarEnquanto` do PDF do plano): o texto da linha enquanto o PDF é gerado. O HTML do
 * servidor é o de quem está sem JavaScript ("Gerando o PDF… Atualize a página em alguns segundos."); ao montar, vira
 * "Gerando o PDF…" e consulta só a situação (`GET /api/painel/formularios/[id]`, rota leve e sem auditoria, com
 * `CONSULTA_AUTOMATICA`: polling não é uso da sessão, P12-14) a cada 3 s, por até 60 s. Quando a situação sai de `pendente`,
 * recarrega os dados da página uma vez. No teto, "Está demorando mais que o normal…" e o botão "Atualizar" (recarrega e
 * consulta por mais 60 s). O texto fica na região `role="status"` da linha (quem chama).
 */
export function AtualizarFormulario({ formularioId, linha }: { formularioId: string; linha: string }) {
  const router = useRouter();
  // falso no HTML do servidor (quem está sem JavaScript fica com o texto de "atualize"), verdadeiro depois de hidratar
  const comJs = useSyncExternalStore(semAssinatura, () => true, () => false);
  const [demora, setDemora] = useState(false);
  const [rodada, setRodada] = useState(0);
  useEffect(() => {
    let n = 0;
    let ativo = true; // falso depois de desmontar ou de pedir a recarga (consultas sobrepostas não recarregam duas vezes)
    const t = setInterval(async () => {
      if (++n >= CICLOS) {
        clearInterval(t);
        if (ativo) setDemora(true);
      }
      try {
        const r = await fetch(`/api/painel/formularios/${formularioId}`, CONSULTA_AUTOMATICA);
        if (!ativo || !r.ok) return;
        const { status } = (await r.json()) as { status: string };
        if (!ativo || status === 'pendente') return;
        ativo = false;
        clearInterval(t);
        router.refresh();
      } catch {
        // sem rede: tenta de novo no próximo ciclo
      }
    }, INTERVALO_MS);
    return () => {
      ativo = false;
      clearInterval(t);
    };
  }, [router, formularioId, rodada]);

  if (!comJs) return <span>{MSG_FORMULARIOS.estados.semJs}</span>;
  if (!demora) return <span><Carregando /> {MSG_FORMULARIOS.estados.pendente}</span>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span>{MSG_FORMULARIOS.estados.demora}</span>
      <Botao
        type="button"
        variante="secundario"
        aria-label={MSG_FORMULARIOS.nomeAcessivel(MSG_FORMULARIOS.acoes.atualizar, linha)}
        onClick={(e) => {
          // o botão some com a demora: o foco vai para a linha (tabIndex -1), não para o <body> (revisor-interface, T7)
          e.currentTarget.closest('li')?.focus();
          router.refresh();
          setDemora(false);
          setRodada((r) => r + 1);
        }}
      >
        {MSG_FORMULARIOS.acoes.atualizar}
      </Botao>
    </span>
  );
}
