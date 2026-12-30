import { ConfirmarBotao } from '@/components/confirmar-botao';
import { classeDoBotao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';
import type { PreviaDaLigacao } from '@/modules/plataforma/cobranca';
import { desdeEmBrasilia } from './contas/[id]/assinatura-form';

/** As quatro listas da prévia da ligação (Decisão 3), com os nomes dos consultórios. */
const LISTAS: { chave: keyof PreviaDaLigacao; titulo: string }[] = [
  { chave: 'entramEmTeste', titulo: 'Entram hoje no teste de 30 dias' },
  { chave: 'isentasPelaAdmin', titulo: 'Isentas (marcadas pela administração)' },
  { chave: 'semConviteAceito', titulo: 'Sem convite aceito (entram no teste ao aceitar)' },
  { chave: 'suspensas', titulo: 'Suspensas (entram no teste na reativação)' },
];

/**
 * Planos e Cobrança, Entrega 2 (E2-08): a seção "Cobrança" do /admin. Desligada: o texto, a prévia e, (rev.) sem o pagamento
 * pelo NutriDeby, a frase no lugar do botão; com ele, "Ligar a cobrança" com a confirmação. Ligada: a data (Brasília) e o
 * bloqueio automático desligado (o botão do bloqueio é da Entrega 3). Servidor puro; o formulário funciona sem JS.
 */
export function CobrancaSecao({
  ligadaEm,
  previa,
  pagamentoDisponivel,
  acao,
}: {
  ligadaEm: Date | null;
  previa: PreviaDaLigacao;
  pagamentoDisponivel: boolean;
  acao: () => Promise<void>;
}) {
  if (ligadaEm)
    return (
      <Cartao id="cobranca" titulo="Cobrança">
        <p className="text-sm">{preencher(MSG_ASSINATURA.cobrancaLigada, { data: desdeEmBrasilia(ligadaEm) })}</p>
      </Cartao>
    );
  return (
    <Cartao id="cobranca" titulo="Cobrança">
      <div className="space-y-4 text-sm">
        <p>{MSG_ASSINATURA.cobrancaDesligada}</p>
        <div className="grid gap-4 md:grid-cols-2">
          {LISTAS.map((l) => (
            <div key={l.chave}>
              <h3 className="font-medium">{`${l.titulo}: ${previa[l.chave].length}`}</h3>
              {previa[l.chave].length ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {previa[l.chave].map((c) => <li key={c.id}>{c.nome}</li>)}
                </ul>
              ) : (
                <p className="mt-1 text-suave">Nenhum.</p>
              )}
            </div>
          ))}
        </div>
        {pagamentoDisponivel ? (
          <form action={acao}>
            <ConfirmarBotao
              className={classeDoBotao('secundario')}
              mensagem={preencher(MSG_ASSINATURA.cobrancaLigarConfirma, { n: previa.entramEmTeste.length, m: previa.isentasPelaAdmin.length })}
            >
              {MSG_ASSINATURA.cobrancaLigarBotao}
            </ConfirmarBotao>
          </form>
        ) : (
          <p className="text-suave">{MSG_ASSINATURA.cobrancaSemPagamento}</p>
        )}
      </div>
    </Cartao>
  );
}
