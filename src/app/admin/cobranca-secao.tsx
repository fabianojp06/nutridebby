import { ConfirmarBotao } from '@/components/confirmar-botao';
import { classeDoBotao } from '@/components/ui/botao';
import { Cartao } from '@/components/ui/cartao';
import { MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';
import type { AmbienteAsaas } from '@/modules/cobranca/asaas/config';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';
import { bloqueioLiberadoEm, type ConfigDaCobranca, type PreviaDaLigacao } from '@/modules/plataforma/cobranca';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { DIAS_SO_AVISA, FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { desdeEmBrasilia } from './contas/[id]/assinatura-form';
import { NotaFiscalForm } from './nota-fiscal-form';

/** As quatro listas da prévia da ligação (Decisão 3), com os nomes dos consultórios. */
const LISTAS: { chave: keyof PreviaDaLigacao; titulo: string }[] = [
  { chave: 'entramEmTeste', titulo: 'Entram hoje no teste de 30 dias' },
  { chave: 'isentasPelaAdmin', titulo: 'Isentas (marcadas pela administração)' },
  { chave: 'semConviteAceito', titulo: 'Sem convite aceito (entram no teste ao aceitar)' },
  { chave: 'suspensas', titulo: 'Suspensas (entram no teste na reativação)' },
];

/** A primeira metade de `MSG_ASSINATURA.cobrancaLigada` (a segunda é o estado do bloqueio, que agora muda). */
const COBRANCA_LIGADA_EM = 'Cobrança ligada em {data}.';
const ASAAS = (a: AmbienteAsaas | null) => (a === 'producao' ? MSG_COBRANCA.admin.asaasProducao : a === 'sandbox' ? MSG_COBRANCA.admin.asaasSandbox : MSG_COBRANCA.admin.asaasNaoConfigurado);

type Props = {
  config: ConfigDaCobranca;
  previa: PreviaDaLigacao;
  pagamentoDisponivel: boolean;
  /** O ambiente do `ASAAS_AMBIENTE` do processo; nulo = não configurado. */
  asaasAmbiente: AmbienteAsaas | null;
  /** Todas as contas, para a lista de teste do sandbox (Decisão 28). */
  contasDeTeste: { id: string; nome: string }[];
  /** O instante de hoje (a tela decide o 7º dia pelo dia em Brasília). */
  hoje: Date;
  /** Quando o bloqueio foi ligado (a frase "ligado desde"). */
  bloqueioDesde?: Date | null;
  acao: () => Promise<void>;
  acaoBloqueio: (ligado: boolean) => Promise<void>;
  acaoNota: (form: FormData) => Promise<void>;
  acaoConsultorios: (form: FormData) => Promise<void>;
};

/**
 * Planos e Cobrança, Entrega 2 (E2-08) e 3 (E3-09a): a seção "Cobrança" do /admin. O ambiente do Asaas; desligada: o texto, a
 * prévia e, sem o pagamento pelo NutriDeby, a frase no lugar do botão; com ele, "Ligar a cobrança" com a confirmação. Ligada:
 * a data (Brasília) e o bloqueio automático (só avisa até o 7º dia; depois, o botão que liga e o que desliga). Sempre: o
 * formulário da nota fiscal e, com o sandbox, os consultórios de teste. Servidor puro; os formulários funcionam sem JS.
 */
export function CobrancaSecao({ config, previa, pagamentoDisponivel, asaasAmbiente, contasDeTeste, hoje, bloqueioDesde = null, acao, acaoBloqueio, acaoNota, acaoConsultorios }: Props) {
  const M = MSG_COBRANCA.admin;
  const { ligadaEm } = config;
  const ligada = () => {
    if (!ligadaEm) return null;
    const liberado = hojeNoFuso(FUSO_DA_COBRANCA, hoje) >= somarDias(hojeNoFuso(FUSO_DA_COBRANCA, ligadaEm), DIAS_SO_AVISA);
    if (config.bloqueioLigado)
      return (
        <div className="space-y-2">
          <p>{`${preencher(COBRANCA_LIGADA_EM, { data: desdeEmBrasilia(ligadaEm) })} ${preencher(M.bloqueioLigadoDesde, { data: desdeEmBrasilia(bloqueioDesde ?? ligadaEm) })}`}</p>
          <form action={acaoBloqueio.bind(null, false)}>
            <ConfirmarBotao className={classeDoBotao('secundario')} mensagem="O motor volta a só avisar: ninguém passa a só exportar até o bloqueio ser ligado de novo.">
              {M.desligarBloqueio}
            </ConfirmarBotao>
          </form>
        </div>
      );
    return (
      <div className="space-y-2">
        <p>{preencher(MSG_ASSINATURA.cobrancaLigada, { data: desdeEmBrasilia(ligadaEm) })}</p>
        {liberado ? (
          <form action={acaoBloqueio.bind(null, true)}>
            <ConfirmarBotao className={classeDoBotao('secundario')} mensagem={M.confirmarLigarBloqueio}>
              {M.ligarBloqueio}
            </ConfirmarBotao>
          </form>
        ) : (
          <p className="text-suave">{preencher(M.bloqueioPoderaLigarEm, { data: bloqueioLiberadoEm(ligadaEm) })}</p>
        )}
      </div>
    );
  };

  const desligada = () => {
    return (
      <div className="space-y-4">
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
    );
  };

  return (
    <Cartao id="cobranca" titulo="Cobrança">
      <div className="space-y-4 text-sm">
        <p className="font-medium">{ASAAS(asaasAmbiente)}</p>
        {ligadaEm ? ligada() : desligada()}
        <NotaFiscalForm config={config} acao={acaoNota} />
        {asaasAmbiente === 'sandbox' && (
          <form action={acaoConsultorios} className="space-y-2">
            <fieldset className="space-y-1">
              <legend className="font-medium">{M.consultoriosDeTeste}</legend>
              <p className="text-suave">{M.consultoriosDeTesteAjuda}</p>
              {contasDeTeste.map((c) => (
                <label key={c.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" name="consultorio" value={c.id} defaultChecked={config.consultoriosDeTeste.includes(c.id)} />
                  {c.nome}
                </label>
              ))}
            </fieldset>
            <button className={classeDoBotao('secundario')}>Salvar os consultórios de teste</button>
          </form>
        )}
      </div>
    </Cartao>
  );
}
