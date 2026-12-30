'use client';

import { useActionState, useState } from 'react';
import { preencher } from '@/modules/assinatura/textos';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { formatarPreco } from '@/modules/planos/catalogo';
import type { EstadoDaTroca } from './troca-actions';

type Ciclo = 'mensal' | 'anual';
type Forma = 'cartao' | 'pix' | 'boleto';
const CICLOS: readonly Ciclo[] = ['mensal', 'anual'];
const FORMAS: readonly Forma[] = ['cartao', 'pix', 'boleto'];
const PARCELAS = [1, 2, 3] as const;
const CAMPO = 'w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
const BOTAO = 'inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95 disabled:opacity-60';

type Props = {
  /** SUS-128: a action chega pronta da seção (servidor), nunca ligada aqui. */
  acao: (anterior: EstadoDaTroca, dados: FormData) => Promise<EstadoDaTroca>;
  /** Prefixo dos ids (um formulário por plano na mesma tela). */
  id: string;
  botao: string;
  /** O plano da troca, num campo escondido (subir e descer). */
  plano?: string;
  /** Subir com cobrança: a forma da diferença e, no cartão, as parcelas (com o valor de cada uma). */
  diferenca?: { valorCentavos: number; forma: Forma };
  /** "Mudar o ciclo ou a forma na renovação": os dois campos, com o valor de agora (ou o agendado). */
  cicloEForma?: { ciclo: Ciclo; forma: Forma };
  desabilitado?: boolean;
};

/**
 * E3-05: os formulários da seção "Trocar de plano". Funcionam sem JavaScript (`<select defaultValue>`; o servidor confere
 * tudo); com JavaScript, as parcelas só aparecem no cartão. A cada resposta da action os campos remontam (`key` = versão).
 */
export function FormularioDaTroca(props: Props) {
  const [s, enviar, enviando] = useActionState<EstadoDaTroca, FormData>(props.acao, {});
  return <Campos key={s.versao ?? 0} {...props} estado={s} enviar={enviar} enviando={enviando} />;
}

function Campos({ id, botao, plano, diferenca, cicloEForma, desabilitado, estado, enviar, enviando }: Props & { estado: EstadoDaTroca; enviar: (f: FormData) => void; enviando: boolean }) {
  const [forma, setForma] = useState<Forma>(diferenca?.forma ?? 'pix');
  const erroId = `${id}-erro`;
  return (
    <form action={enviar} className="space-y-3" aria-describedby={estado.erro ? erroId : undefined}>
      {plano && <input type="hidden" name="plano" value={plano} />}
      {diferenca && (
        <>
          <div className="space-y-1">
            <label htmlFor={`${id}-forma`} className="block font-medium">
              {M.rotuloForma}
            </label>
            <select id={`${id}-forma`} name="forma" defaultValue={diferenca.forma} onChange={(e) => setForma(e.target.value as Forma)} className={CAMPO}>
              {FORMAS.map((f) => (
                <option key={f} value={f}>
                  {M.formas[f]}
                </option>
              ))}
            </select>
          </div>
          {forma === 'cartao' && (
            <div className="space-y-1">
              <label htmlFor={`${id}-parcelas`} className="block font-medium">
                {M.rotuloParcelas}
              </label>
              <select id={`${id}-parcelas`} name="parcelas" defaultValue="1" className={CAMPO}>
                {PARCELAS.map((n) => (
                  <option key={n} value={String(n)}>
                    {`${M.parcelas[n]} (${preencher(M.valorDaParcela, { n, valor: formatarPreco(Math.floor(diferenca.valorCentavos / n)) })})`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      )}
      {cicloEForma && (
        <>
          <div className="space-y-1">
            <label htmlFor={`${id}-ciclo`} className="block font-medium">
              {M.rotuloCiclo}
            </label>
            <select id={`${id}-ciclo`} name="ciclo" defaultValue={cicloEForma.ciclo} className={CAMPO}>
              {CICLOS.map((c) => (
                <option key={c} value={c}>
                  {M.ciclos[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-forma`} className="block font-medium">
              {M.rotuloForma}
            </label>
            <select id={`${id}-forma`} name="forma" defaultValue={cicloEForma.forma} className={CAMPO}>
              {FORMAS.map((f) => (
                <option key={f} value={f}>
                  {M.formas[f]}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
      {estado.erro && (
        <p id={erroId} role="alert" className="text-erro">
          {estado.erro}
        </p>
      )}
      <button type="submit" disabled={enviando || desabilitado} className={BOTAO}>
        {botao}
      </button>
    </form>
  );
}
