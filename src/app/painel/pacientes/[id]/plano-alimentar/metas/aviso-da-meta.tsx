'use client';

import { useSearchParams } from 'next/navigation';
import { Aviso } from '@/components/ui/aviso';
import { avisoDaMeta } from './avisos';

/**
 * A mensagem de "Adicionar meta" e "Encerrar" no topo da seção Metas, pelo código `?meta=` da volta (a seção é um
 * componente da página do Plano alimentar, que não lê a URL).
 */
export function AvisoDaMeta() {
  const aviso = avisoDaMeta(useSearchParams().get('meta'));
  return aviso ? <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso> : null;
}
