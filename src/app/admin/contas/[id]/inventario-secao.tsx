import { Cartao } from '@/components/ui/cartao';
import { formatarBytes } from '@/lib/format';
import { MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';
import { desdeEmBrasilia } from './assinatura-form';

/**
 * Planos e Cobrança, Entrega 2 (E2-07; Decisão 9): na conta encerrada, o inventário do que seria eliminado (só contagens,
 * gravado pelo motor em `tenants.eliminacao_inventario`), a data e o aviso de que a eliminação entra numa entrega própria.
 * Sem botão: nesta entrega nada é eliminado. Lê só a linha de `tenants` que a página já trouxe (§4.1: nenhuma tabela 🔒).
 */
export function InventarioSecao({ estado, encerradaEm, inventario }: { estado: string; encerradaEm: Date; inventario: Record<string, number> | null }) {
  if (estado !== 'encerrada') return null;
  const n = (k: string) => inventario?.[k] ?? 0;
  return (
    <Cartao id="conta-encerrada" titulo="Conta encerrada">
      <div className="space-y-2 text-sm">
        {inventario && (
          <p>
            {preencher(MSG_ASSINATURA.inventarioLinha, {
              pacientes: n('pacientes'),
              consultas: n('consultas'),
              arquivos: n('arquivos'),
              tamanho: formatarBytes(n('bytes')),
              lancamentos: n('lancamentos'),
            })}
          </p>
        )}
        <p>{preencher(MSG_ASSINATURA.encerradaEm, { data: desdeEmBrasilia(encerradaEm) })}</p>
        <p className="text-suave">{MSG_ASSINATURA.eliminacaoEntregaPropria}</p>
      </div>
    </Cartao>
  );
}
