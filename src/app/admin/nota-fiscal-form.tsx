import { classeDoBotao } from '@/components/ui/botao';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';
import type { ConfigDaCobranca } from '@/modules/plataforma/cobranca';

const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao px-3';

/**
 * E3-09a (Decisão 20): os dados fiscais da nota de cada pagamento, na seção "Cobrança" do /admin. Servidor puro, sem JS: a
 * action já vem ligada pela página. O código do Asaas OU o municipal basta (o brief do §12.12); o contador informa os cinco.
 */
export function NotaFiscalForm({ config, acao }: { config: ConfigDaCobranca; acao: (form: FormData) => Promise<void> }) {
  const M = MSG_COBRANCA.admin;
  return (
    <form action={acao} className="space-y-3">
      <h3 className="font-medium">{M.notaTitulo}</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="nf-servico-id" className="block text-sm font-medium">{M.notaServicoId}</label>
          <input id="nf-servico-id" name="servicoId" maxLength={80} defaultValue={config.nfServicoId ?? ''} className={CAMPO} />
        </div>
        <div className="space-y-1">
          <label htmlFor="nf-servico-codigo" className="block text-sm font-medium">{M.notaServicoCodigo}</label>
          <input id="nf-servico-codigo" name="servicoCodigo" maxLength={40} defaultValue={config.nfServicoCodigo ?? ''} className={CAMPO} />
        </div>
        <div className="space-y-1">
          <label htmlFor="nf-servico-nome" className="block text-sm font-medium">{M.notaServicoNome}</label>
          <input id="nf-servico-nome" name="servicoNome" required maxLength={200} defaultValue={config.nfServicoNome ?? ''} className={CAMPO} />
        </div>
        <div className="space-y-1">
          <label htmlFor="nf-aliquota" className="block text-sm font-medium">{M.notaAliquota}</label>
          <input id="nf-aliquota" name="aliquotaIss" required inputMode="decimal" maxLength={5} defaultValue={config.nfAliquotaIss === null ? '' : String(config.nfAliquotaIss).replace('.', ',')} className={CAMPO} />
        </div>
      </div>
      <div className="space-y-1">
        <label htmlFor="nf-descricao" className="block text-sm font-medium">{M.notaDescricao}</label>
        <textarea id="nf-descricao" name="descricao" required rows={2} maxLength={500} defaultValue={config.nfDescricao ?? ''} className={`${CAMPO} py-2`} />
      </div>
      <button className={classeDoBotao('secundario')}>Salvar a nota fiscal</button>
    </form>
  );
}
