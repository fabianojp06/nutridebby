'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { MSG_METAS } from '@/modules/metas/constantes';
import type { MetaDeHoje } from '@/modules/metas/paciente';
import { useAvisarMetas } from './painel-do-dia';
import { AlertaDoRegistro, BotoesDoDia, StatusDoRegistro, useRegistroDoDia, valoresIniciais } from '../metas/registro-do-dia';

const M = MSG_METAS.portal;

/**
 * US-529 (§4.7, §6.2): o card "Metas de hoje", depois dos cartões do aparelho, só com alguma meta que o app mostra. Um
 * `role="group"` por meta, com o nome dado pelo título (`aria-labelledby`), e os botões "Cumpri"/"Não cumpri" de hoje
 * (`aria-pressed`); o erro de cada meta (`role="alert"`) fica no item dela, logo depois dos botões (junto do campo, RNF-520:
 * com até 8 metas, o fim do card sai da tela a 360 px), e a região de status fica fixa no fim do card (§6.2). Estado local,
 * sem `router.refresh` (o foco fica no botão). "Ver minhas metas" leva a uma tela que grava a leitura: sem prefetch. O título da meta é texto livre da nutricionista.
 * `hoje`: o dia que a página leu (vai em cada pedido, a guarda da virada; a página dá a `key` de `chaveDoRegistro`, T8d).
 */
export function CardMetas({ metas, hoje }: { metas: MetaDeHoje[]; hoje: string }) {
  const { valor, registrar, aviso, pendente, ultimo } = useRegistroDoDia(valoresIniciais(metas), '/p/inicio', hoje);
  // Proposta B: o anel e o atalho "Metas" de Hoje acompanham o toque (só dois números; o foco não sai do botão)
  const avisar = useAvisarMetas();
  const feitas = metas.filter((m) => valor(m.id, 'hoje') === true).length;
  const registradas = metas.filter((m) => valor(m.id, 'hoje') !== null).length;
  useEffect(() => avisar({ feitas, registradas }), [avisar, feitas, registradas]);
  if (metas.length === 0) return null;
  return (
    <section aria-labelledby="card-metas" className="space-y-3 rounded-2xl border border-borda bg-cartao p-4">
      <h2 id="card-metas" className="font-portal-titulo text-lg font-bold">{M.card}</h2>
      <ul className="space-y-3">
        {metas.map((m) => (
          <li key={m.id}>
            <div role="group" aria-labelledby={`meta-hoje-${m.id}`} className="space-y-2">
              <p id={`meta-hoje-${m.id}`} className="font-semibold whitespace-pre-line wrap-break-word">{m.titulo}</p>
              <BotoesDoDia valor={valor(m.id, 'hoje')} pendente={pendente(m.id, 'hoje')} aoTocar={(c) => void registrar(m.id, 'hoje', c)} />
            </div>
            <AlertaDoRegistro aviso={aviso(m.id)} className="mt-2 empty:mt-0" />
          </li>
        ))}
      </ul>
      <p>
        <Link href="/p/metas" prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-link underline">{M.verMinhas}</Link>
      </p>
      <StatusDoRegistro aviso={ultimo} />
    </section>
  );
}
