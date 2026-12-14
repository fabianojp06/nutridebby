'use client';
import { useActionState } from 'react';
import { CARTAO } from '@/components/portal/estilos';
import { MSG_ANIVERSARIO } from '@/modules/agenda/constantes';
import { autorizarAniversarioAction, retirarAniversarioAction, type PerfilState } from './actions';

const M = MSG_ANIVERSARIO.portal;
const BOTAO = 'min-h-11 rounded-xl border border-borda bg-cartao px-4 aria-disabled:opacity-60';

/** O que o bloco mostra, montado no servidor (page.tsx): a situação e a data já no fuso do consultório. */
export type AniversarioNaTela = { situacao: 'autorizado' | 'nao_autorizado' | 'menor'; autorizadoEm: string | null };

/**
 * Plano 23 (US-414, §6.2 "Portal: Perfil", C-410): o ponto de coleta da autorização de mensagens de aniversário — o h2,
 * a ajuda fixa (canal, dados, frequência e como retirar; LGPD arts. 8º e 9º), a situação e um botão explícito ("Autorizar"
 * ou "Retirar autorização"; nada marcado por padrão). Menor de 18: "Autorizar" desabilitado, com "Menor de idade". A
 * falha volta como "Não foi possível salvar. Tente de novo." (região de alerta); o sucesso recarrega Eu (a situação muda).
 * Revisão final do PR 3 (I-3): a situação é `role="status"` montada sempre (só troca o texto: a mudança é anunciada) e os
 * botões ficam `aria-disabled` com o envio barrado (`preventDefault`), nunca `disabled`: o foco não sai do botão no envio,
 * e o do menor continua focável, lendo "Menor de idade" pelo `aria-describedby`.
 */
export function Aniversario({ estado }: { estado: AniversarioNaTela }) {
  const [aut, autorizar, autorizando] = useActionState<PerfilState, FormData>(autorizarAniversarioAction, {});
  const [ret, retirar, retirando] = useActionState<PerfilState, FormData>(retirarAniversarioAction, {});
  const erro = aut.erro ?? ret.erro;
  const menor = estado.situacao === 'menor';
  const situacao = estado.situacao === 'autorizado' ? M.autorizadoEm(estado.autorizadoEm ?? '') : menor ? M.menor : M.naoAutorizado;
  return (
    <section aria-labelledby="eu-aniversario" className={CARTAO}>
      <h2 id="eu-aniversario" className="font-portal-titulo text-lg font-bold">{M.titulo}</h2>
      <p className="text-sm">{M.ajuda}</p>
      <p id="eu-aniversario-situacao" role="status" className="font-semibold">{situacao}</p>
      {estado.situacao === 'autorizado' ? (
        <form action={retirar}>
          <button type="submit" aria-disabled={retirando || undefined} onClick={(e) => retirando && e.preventDefault()} className={BOTAO}>{M.retirar}</button>
        </form>
      ) : (
        <form action={autorizar}>
          {/* menor de 18: desabilitado, e a situação ao lado diz "Menor de idade" (RN-431) */}
          <button
            type="submit"
            aria-disabled={autorizando || menor || undefined}
            onClick={(e) => (autorizando || menor) && e.preventDefault()}
            aria-describedby="eu-aniversario-situacao"
            className={BOTAO}
          >
            {M.autorizar}
          </button>
        </form>
      )}
      {erro && <p role="alert" className="text-erro">{erro}</p>}
    </section>
  );
}
