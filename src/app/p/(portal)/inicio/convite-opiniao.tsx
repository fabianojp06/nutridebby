'use client';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { CARTAO_OPINIAO, dispensado, dispensar } from '@/components/portal/cartoes-dispensados';
import { MSG_OPINIAO_PACIENTE } from '@/modules/site/constantes';

const semAssinatura = () => () => {};
const LINK = 'inline-flex min-h-11 items-center rounded-full border border-borda bg-cartao px-3 text-sm font-semibold text-link';

/**
 * O item em si (sem estado): o balão do app (autor visível "Aviso do app", RN-194, vindo do servidor), o texto impessoal
 * (C-197), "Dar minha opinião" e "Agora não". Mesmo visual dos outros avisos do mural (`ESTILO.consultorio` de mural-lista.tsx).
 */
export function ItemConviteOpiniao({ autor, texto, aoDispensar }: { autor: string; texto: string; aoDispensar: () => void }) {
  return (
    <li className="mr-8 space-y-2 rounded-2xl border border-borda bg-cartao p-3 wrap-break-word">
      <p className="text-sm text-suave">
        <span className="font-semibold text-texto">{autor}</span>
      </p>
      <p className="whitespace-pre-line">{texto}</p>
      <div className="flex flex-wrap items-start gap-2">
        <Link href="/p/opiniao" className={LINK}>
          {MSG_OPINIAO_PACIENTE.darOpiniao}
        </Link>
        <button type="button" onClick={aoDispensar} className="min-h-11 px-2 text-sm text-link underline">
          {MSG_OPINIAO_PACIENTE.agoraNao}
        </button>
      </div>
    </li>
  );
}

/**
 * Plano 28 (RN-578): o convite da opinião no mural de Hoje. "Agora não" esconde por 30 dias NESTE aparelho, chaveado pelo
 * vínculo (`dono` = patientId), no molde do convite da IA Nutri (`convite-ia-nutri.tsx`); nada é gravado no servidor.
 * No servidor e na hidratação, nada (o localStorage só existe no cliente). `lista` (interface M7): o convite sozinho em
 * Hoje traz a própria `<ol aria-label="Hoje">`, que some com ele — nunca uma lista vazia.
 */
export function ConviteOpiniao({ dono, autor, texto, lista }: { dono: string; autor: string; texto: string; lista?: string }) {
  const noCliente = useSyncExternalStore(semAssinatura, () => true, () => false);
  const [fechado, setFechado] = useState(false);
  if (!noCliente || fechado || dispensado(dono, CARTAO_OPINIAO)) return null;
  const item = (
    <ItemConviteOpiniao
      autor={autor}
      texto={texto}
      aoDispensar={() => {
        dispensar(dono, CARTAO_OPINIAO);
        setFechado(true);
        // o botão sai do DOM com o item: o foco vai ao próximo ponto estável do mural, nunca ao <body>
        document.getElementById('ver-todo-diario')?.focus();
      }}
    />
  );
  return lista ? (
    <ol aria-label={lista} className="space-y-2">
      {item}
    </ol>
  ) : (
    item
  );
}
