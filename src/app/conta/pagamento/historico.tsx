import type { ReactNode } from 'react';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { historicoDeCobrancas, type LinhaDoHistorico } from '@/modules/cobranca/historico';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { formatarPreco } from '@/modules/planos/catalogo';
import type { PropsDaSecao } from './secao';

/**
 * Histórico de cobranças e notas fiscais (E3-07, Task 9). A página `/conta/pagamento` (só da Task 5) o chama como função
 * (`await Historico(props)`). Sem o Asaas no app, ou com o pagamento não liberado ao consultório (Decisão 28), não aparece.
 */
export async function Historico(props: PropsDaSecao): Promise<ReactNode> {
  if (!props.ambiente || !props.liberado) return null;
  return <TabelaDoHistorico linhas={await historicoDeCobrancas(props.ctx, props.ambiente)} />;
}

const formaComParcelas = (l: LinhaDoHistorico) => (l.parcelas > 1 ? `${M.formas[l.forma]}, ${l.parcelas}x` : M.formas[l.forma]);

/** A tabela (ou o aviso de vazio). "Pagar" só na cobrança pendente; "Ver nota" só com a nota autorizada e o link do PDF. */
export function TabelaDoHistorico({ linhas }: { linhas: LinhaDoHistorico[] }) {
  const c = M.historicoColunas;
  return (
    <section aria-labelledby="historico-de-cobrancas" className="space-y-3">
      <h2 id="historico-de-cobrancas" className="font-titulo text-lg font-semibold">
        {M.historicoTitulo}
      </h2>
      {linhas.length === 0 ? (
        <p>{M.historicoVazio}</p>
      ) : (
        <div role="region" aria-labelledby="historico-de-cobrancas" tabIndex={0} className="overflow-x-auto p-2 focus-visible:outline-offset-[-3px]">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{M.historicoTitulo}</caption>
            <thead className="text-suave">
              <tr>
                <th scope="col">{c.data}</th>
                <th scope="col">{c.descricao}</th>
                <th scope="col">{c.forma}</th>
                <th scope="col">{c.valor}</th>
                <th scope="col">{c.situacao}</th>
                <th scope="col">{c.nota}</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id} className="border-t border-linha align-top">
                  <td className="py-2 pr-2">{formatarDataNoFuso(l.criadaEm, FUSO_DA_COBRANCA)}</td>
                  <td className="py-2 pr-2">{l.descricao}</td>
                  <td className="py-2 pr-2">{formaComParcelas(l)}</td>
                  <td className="py-2 pr-2">{formatarPreco(l.valorCentavos)}</td>
                  <td className="py-2 pr-2">
                    <span>{M.situacoes[l.status]}</span>
                    {l.status === 'pendente' && l.linkFatura && (
                      <>
                        {' '}
                        <a href={l.linkFatura} target="_blank" rel="noopener noreferrer" className="underline focus-visible:outline-offset-[-3px]">
                          {M.pagar}
                        </a>
                      </>
                    )}
                  </td>
                  <td className="py-2">
                    {l.notaStatus === 'autorizada' && l.notaUrl && (
                      <a href={l.notaUrl} target="_blank" rel="noopener noreferrer" className="underline focus-visible:outline-offset-[-3px]">
                        {M.verNota}
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
