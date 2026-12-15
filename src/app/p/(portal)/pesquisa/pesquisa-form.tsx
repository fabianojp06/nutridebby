'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { Botao } from '@/components/ui/botao';
import { semResetAutomatico } from '@/lib/form-sem-reset';
import { MOTIVO_MAX, MSG_NPS, NOTAS } from '@/modules/nps/constantes';
import { tamanhoDoMotivo } from '@/modules/nps/regras';
import { dispensarPesquisaAction, responderPesquisaAction, type PesquisaState } from './actions';

const M = MSG_NPS.paciente;
const CAMPO = 'w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
/**
 * RN-NPS-06 (acessibilidade): cada nota é um rádio nativo (`sr-only`, foco e seta do teclado de sempre) dentro de um rótulo de
 * 44 px (WCAG 2.5.8) com o número à vista e o nome "Nota n de 10". A nota escolhida não é marcada só pela cor (WCAG 1.4.1 e
 * 1.4.11): borda dupla na cor da marca do modo (`border-marca`, nunca a original: no escuro ficaria abaixo de 3:1), número em
 * negrito sublinhado e o "✓" à vista; o foco fica no contorno do rótulo.
 */
const NOTA =
  'group flex min-h-11 cursor-pointer items-center justify-center gap-0.5 rounded-xl border border-campo bg-cartao font-semibold tabular-nums has-[:checked]:border-2 has-[:checked]:border-marca has-[:checked]:font-extrabold has-[:checked]:underline has-[:checked]:decoration-2 has-[:checked]:underline-offset-4 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2';

/**
 * PD-135 (RN-NPS-05 a RN-NPS-08, §7.1 da spec): a pergunta com o grupo de 11 notas (rádios num `fieldset` com `legend` = a
 * pergunta; a escala "0 = nada provável" e "10 = com certeza" ligada por `aria-describedby`), o motivo opcional com o contador
 * "{n} de 500" (sem `maxLength`: nada é cortado em silêncio), o aviso de que a resposta é identificada, "Enviar" e "Agora não".
 * Os campos são controlados: na recusa, o que foi escrito fica; o foco vai ao primeiro campo com erro.
 */
export function PesquisaForm({ envioId, pergunta }: { envioId: string; pergunta: string }) {
  const [nota, setNota] = useState('');
  const [motivo, setMotivo] = useState('');
  const [estado, responder, enviando] = useActionState(responderPesquisaAction, {} as PesquisaState);
  const [estadoDispensa, dispensar, dispensando] = useActionState(dispensarPesquisaAction, {} as PesquisaState);
  const erros = { ...estadoDispensa.erros, ...estado.erros };
  const refNota = useRef<HTMLFieldSetElement>(null);
  const refMotivo = useRef<HTMLTextAreaElement>(null);
  const refGeral = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const e = estado.erros;
    if (!e) return;
    (e.nota ? refNota.current : e.motivo ? refMotivo.current : e.geral ? refGeral.current : null)?.focus();
  }, [estado]);
  useEffect(() => {
    if (estadoDispensa.erros?.geral) refGeral.current?.focus();
  }, [estadoDispensa]);
  const n = tamanhoDoMotivo(motivo);
  const acima = n > MOTIVO_MAX;
  const erroMotivo = acima ? M.motivoLongo : erros.motivo;
  const ocupado = enviando || dispensando;
  return (
    <div className="space-y-4">
      {erros.geral && (
        <p ref={refGeral} tabIndex={-1} role="alert" className="rounded-2xl border border-erro bg-erro-fundo p-3 text-erro">
          {erros.geral}
        </p>
      )}
      <form action={responder} ref={semResetAutomatico} className="space-y-4" noValidate>
        <input type="hidden" name="envioId" value={envioId} />
        <fieldset ref={refNota} tabIndex={-1} className="space-y-2" aria-describedby={`nps-escala${erros.nota ? ' nps-nota-erro' : ''}`} aria-invalid={erros.nota ? true : undefined}>
          <legend className="font-portal-titulo mb-2 text-lg font-bold">{pergunta}</legend>
          {/* a 360 px: 6 colunas de no mínimo 44 px com 6 px de vão cabem nos 296 px do cartão, sem rolagem lateral */}
          <div className="grid grid-cols-[repeat(6,minmax(2.75rem,1fr))] gap-1.5 sm:grid-cols-[repeat(11,minmax(2.75rem,1fr))]">
            {NOTAS.map((k) => (
              <label key={k} className={NOTA}>
                <input
                  type="radio"
                  name="nota"
                  value={String(k)}
                  checked={nota === String(k)}
                  onChange={() => setNota(String(k))}
                  aria-label={M.nomeDaNota(k)}
                  className="sr-only"
                />
                <span aria-hidden="true" className="hidden group-has-[:checked]:inline">
                  ✓
                </span>
                <span aria-hidden="true">{k}</span>
              </label>
            ))}
          </div>
          <p id="nps-escala" className="flex justify-between gap-2 text-sm text-suave">
            <span>{M.escala.minimo}</span>
            <span>{M.escala.maximo}</span>
          </p>
          {erros.nota && (
            <p id="nps-nota-erro" role="alert" className="text-sm text-erro">
              {erros.nota}
            </p>
          )}
        </fieldset>
        <div className="space-y-1">
          <label htmlFor="nps-motivo" className="block font-semibold">
            {M.motivo}
          </label>
          <textarea
            ref={refMotivo}
            id="nps-motivo"
            name="motivo"
            rows={4}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            aria-invalid={erroMotivo ? true : undefined}
            aria-describedby={`nps-contador${erroMotivo ? ' nps-motivo-erro' : ''}`}
            className={`${CAMPO} wrap-anywhere`}
          />
          <p id="nps-contador" className={`text-sm ${acima ? 'text-erro' : 'text-suave'}`}>
            {M.contador(n)}
          </p>
          {erroMotivo && (
            <p id="nps-motivo-erro" role="alert" className="text-sm text-erro">
              {erroMotivo}
            </p>
          )}
        </div>
        <p className="text-sm">{M.identificada}</p>
        <div className="flex flex-wrap gap-2">
          <Botao type="submit" disabled={ocupado || acima}>
            {enviando ? M.enviando : M.enviar}
          </Botao>
        </div>
      </form>
      <form action={dispensar} ref={semResetAutomatico}>
        <input type="hidden" name="envioId" value={envioId} />
        <Botao type="submit" variante="secundario" disabled={ocupado}>
          {M.agoraNao}
        </Botao>
      </form>
    </div>
  );
}
