'use client';

import { useActionState, useState } from 'react';
import { preencher } from '@/modules/assinatura/textos';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { CATALOGO, formatarPreco, PLANOS, type Plano } from '@/modules/planos/catalogo';
import type { EstadoDoPagamento } from './actions';

type Ciclo = 'mensal' | 'anual';
type Forma = 'cartao' | 'pix' | 'boleto';
const CICLOS: readonly Ciclo[] = ['mensal', 'anual'];
const FORMAS: readonly Forma[] = ['cartao', 'pix', 'boleto'];
const PARCELAS = [1, 2, 3] as const;

const preco = (plano: Plano, ciclo: Ciclo) => (ciclo === 'mensal' ? CATALOGO[plano].mensalCentavos : CATALOGO[plano].anualCentavos);
const daLista = <T extends string>(lista: readonly T[], v: string | undefined, padrao: T): T => (lista as readonly string[]).includes(v ?? '') ? (v as T) : padrao;

export type InicialDoFormulario = { plano: Plano; ciclo: Ciclo; forma: Forma; parcelas: number };

type Props = {
  /** SUS-128: a action chega pronta da página (servidor), nunca ligada aqui. */
  acao: (anterior: EstadoDoPagamento, dados: FormData) => Promise<EstadoDoPagamento>;
  /** `novo`: plano, ciclo e forma; `trocarForma` (rev. 7): só a forma e as parcelas, com o plano e o ciclo da renovação. */
  modo: 'novo' | 'trocarForma';
  inicial: InicialDoFormulario;
  /** Sem cliente do Asaas no ambiente: CPF/CNPJ e o nome para a nota (Decisão 6). */
  pedirDocumento: boolean;
  /** §12.8: o Essencial não cabe (mais de 30 ativos); a opção fica desabilitada. */
  essencialBloqueado: boolean;
  /** No teste: "Ao pagar agora, o plano começa hoje. Seu teste termina em {data}." */
  avisoDoTeste: string | null;
};

const CAMPO = 'w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

/**
 * E3-03: o formulário da tela de pagamento, que funciona sem JavaScript (`<select defaultValue>`; o servidor confere tudo).
 * Com JavaScript, as parcelas só aparecem no anual em cartão e os preços seguem o ciclo escolhido. A cada resposta da action
 * os campos remontam (`key` = versão) com os valores enviados, e o reset do React 19 não deixa a tela diferente do estado.
 */
export function FormularioDePagamento(props: Props) {
  const [s, enviar, enviando] = useActionState<EstadoDoPagamento, FormData>(props.acao, {});
  return <Campos key={s.versao ?? 0} {...props} estado={s} enviar={enviar} enviando={enviando} />;
}

function Campos({ modo, inicial, pedirDocumento, essencialBloqueado, avisoDoTeste, estado, enviar, enviando }: Props & { estado: EstadoDoPagamento; enviar: (f: FormData) => void; enviando: boolean }) {
  const v = estado.valores;
  const fixo = modo === 'trocarForma';
  const [plano, setPlano] = useState<Plano>(fixo ? inicial.plano : daLista(PLANOS, v?.plano, inicial.plano));
  const [ciclo, setCiclo] = useState<Ciclo>(fixo ? inicial.ciclo : daLista(CICLOS, v?.ciclo, inicial.ciclo));
  const [forma, setForma] = useState<Forma>(daLista(FORMAS, v?.forma, inicial.forma));
  const parcelasIniciais = PARCELAS.includes((v?.parcelas ?? inicial.parcelas) as 1) ? (v?.parcelas ?? inicial.parcelas) : 1;
  const comParcelas = ciclo === 'anual' && forma === 'cartao';
  const total = preco(plano, ciclo);
  const erroId = 'pagamento-erro';
  return (
    <form action={enviar} className="space-y-4" aria-describedby={estado.erro ? erroId : undefined}>
      {fixo ? (
        <>
          <input type="hidden" name="plano" value={inicial.plano} />
          <input type="hidden" name="ciclo" value={inicial.ciclo} />
        </>
      ) : (
        <>
          <div className="space-y-1">
            <label htmlFor="plano" className="block font-medium">
              {M.rotuloPlano}
            </label>
            <select id="plano" name="plano" defaultValue={plano} onChange={(e) => setPlano(e.target.value as Plano)} className={CAMPO}>
              {PLANOS.map((p) => (
                <option key={p} value={p} disabled={p === 'essencial' && essencialBloqueado}>
                  {`${CATALOGO[p].nome}: ${formatarPreco(preco(p, ciclo))}`}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="ciclo" className="block font-medium">
              {M.rotuloCiclo}
            </label>
            <select id="ciclo" name="ciclo" defaultValue={ciclo} onChange={(e) => setCiclo(e.target.value as Ciclo)} className={CAMPO}>
              {CICLOS.map((c) => (
                <option key={c} value={c}>
                  {M.ciclos[c]}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
      <div className="space-y-1">
        <label htmlFor="forma" className="block font-medium">
          {M.rotuloForma}
        </label>
        <select id="forma" name="forma" defaultValue={forma} onChange={(e) => setForma(e.target.value as Forma)} className={CAMPO}>
          {FORMAS.map((f) => (
            <option key={f} value={f}>
              {M.formas[f]}
            </option>
          ))}
        </select>
      </div>
      {comParcelas && (
        <div className="space-y-1">
          <label htmlFor="parcelas" className="block font-medium">
            {M.rotuloParcelas}
          </label>
          <select id="parcelas" name="parcelas" defaultValue={String(parcelasIniciais)} className={CAMPO}>
            {PARCELAS.map((n) => (
              <option key={n} value={String(n)}>
                {`${M.parcelas[n]} (${preencher(M.valorDaParcela, { n, valor: formatarPreco(Math.floor(total / n)) })})`}
              </option>
            ))}
          </select>
        </div>
      )}
      {pedirDocumento && (
        <>
          <div className="space-y-1">
            <label htmlFor="documento" className="block font-medium">
              {M.rotuloDocumento}
            </label>
            <input id="documento" name="documento" inputMode="numeric" autoComplete="off" maxLength={20} required className={CAMPO} />
          </div>
          <div className="space-y-1">
            <label htmlFor="nomeNaNota" className="block font-medium">
              {M.rotuloNomeNaNota}
            </label>
            <input id="nomeNaNota" name="nomeNaNota" autoComplete="organization" maxLength={120} defaultValue={v?.nomeNaNota ?? ''} className={CAMPO} />
          </div>
        </>
      )}
      {avisoDoTeste && <p>{avisoDoTeste}</p>}
      {estado.erro && (
        <p id={erroId} role="alert" className="text-erro">
          {estado.erro}
        </p>
      )}
      <button type="submit" disabled={enviando} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95 disabled:opacity-60">
        {fixo ? M.trocarForma : M.gerarCobranca}
      </button>
    </form>
  );
}
