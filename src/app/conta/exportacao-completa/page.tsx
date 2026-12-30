import Link from 'next/link';
import { BotaoSair } from '@/components/botao-sair';
import { Aviso } from '@/components/ui/aviso';
import { Botao } from '@/components/ui/botao';
import { formatarBytes } from '@/lib/format';
import { requireNutri } from '@/lib/tenant-session';
import { acessoDoConsultorio, EXPORTACAO_COMPLETA_PATH, PAGAMENTO_PATH } from '@/modules/assinatura/acesso';
import { ultimaExportacaoCompleta } from '@/modules/assinatura/exportacao-completa';
import { ultimoDiaDaExportacao, ultimoDiaDoEstado, type SituacaoDoCiclo } from '@/modules/assinatura/maquina';
import { FRASE_DA_GUARDA, MSG_ASSINATURA, preencher } from '@/modules/assinatura/textos';
import { asaasDoApp, pagamentoLiberadoPara } from '@/modules/cobranca/pagamento';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';
import { formatarData } from '@/modules/pacientes/datas';
import { ehTema } from '@/modules/plataforma/preferencias-tipos';
import { gerarExportacaoCompletaAction } from './actions';

export const dynamic = 'force-dynamic';

const M = MSG_ASSINATURA;
const MSG_DA_PAGINA = {
  voltar: 'Voltar ao painel',
  indisponivel: 'A exportação completa não está disponível para este consultório.',
  falhou: 'A última exportação não pôde ser gerada. Gere de novo.',
  expirada: 'A última exportação já expirou. Gere uma nova.',
  arquivos: 'Arquivos da exportação',
  validoAte: 'Disponíveis até {data}.',
} as const;

/**
 * E2-06 (spec §9): a exportação completa do consultório, fora do layout do painel (o layout levaria a conta em "só
 * exportar" para cá de novo). Abre com o DPA pendente. Em "só exportar", o aviso com o último dia (o 29º do estado: a conta
 * é encerrada no dia 30, `ultimoDiaDoEstado`, E2-09) antes do texto e sem o "Voltar ao painel"; com o acesso aberto, o link
 * de volta. A lista: um link por arquivo, com o tamanho; o "Disponíveis até" não passa do último dia do "só exportar".
 * E3-03: em "só exportar", com o pagamento liberado para o consultório (Decisão 28), o link "Pagar para reabrir o acesso".
 */
export default async function ExportacaoCompletaPage({ searchParams }: PageProps<'/conta/exportacao-completa'>) {
  const { ctx, tenant, data } = await requireNutri(EXPORTACAO_COMPLETA_PATH, { permitirDpaPendente: true });
  const { erro } = await searchParams;
  const acesso = acessoDoConsultorio(tenant);
  const ultima = await ultimaExportacaoCompleta(ctx);
  const tema = ehTema(data.user.tema) ? data.user.tema : 'sistema';
  const soExportar: SituacaoDoCiclo | null =
    acesso === 'so_exportar' && tenant.assinaturaEstadoEm ? { estado: 'so_exportar', estadoEm: tenant.assinaturaEstadoEm, periodoFim: null, cicloRef: null, renovacaoCancelada: false } : null;
  const ultimoDia = soExportar ? ultimoDiaDoEstado(soExportar) : null;
  const ate = ultimoDia ? formatarData(ultimoDia) : null;
  const { cfg, emProducao } = asaasDoApp();
  const pagar = acesso === 'so_exportar' && (await pagamentoLiberadoPara(ctx.tenantId, { asaas: cfg, emProducao }));
  return (
    <div data-tema={tema} className="min-h-dvh bg-fundo font-sans text-texto">
      <main className="mx-auto max-w-lg space-y-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-titulo text-2xl font-semibold">{M.exportacaoTitulo}</h1>
          <BotaoSair className="inline-flex min-h-11 items-center rounded-full border border-campo px-4" />
        </div>
        {acesso === 'aberto' && (
          <p>
            <Link href="/painel" className="underline">
              {MSG_DA_PAGINA.voltar}
            </Link>
          </p>
        )}
        {ate && (
          <Aviso tipo="aviso" papel="status">
            {preencher(M.exportacaoSoExportar, { data: ate })}
          </Aviso>
        )}
        {pagar && (
          <p>
            <Link href={PAGAMENTO_PATH} className="underline">
              {MSG_COBRANCA.linkPagarParaReabrir}
            </Link>
          </p>
        )}
        {erro === 'indisponivel' && (
          <Aviso tipo="erro" papel="alert">
            {MSG_DA_PAGINA.indisponivel}
          </Aviso>
        )}
        <p>{M.exportacaoTexto}</p>
        <p className="text-sm text-suave">{FRASE_DA_GUARDA}</p>
        {ultima?.status === 'pendente' ? (
          <Aviso tipo="ok" papel="status">
            {M.exportacaoPendente}
          </Aviso>
        ) : (
          <>
            {ultima?.status === 'falhou' && <Aviso tipo="erro">{MSG_DA_PAGINA.falhou}</Aviso>}
            {ultima?.status === 'expirada' && <Aviso tipo="aviso">{MSG_DA_PAGINA.expirada}</Aviso>}
            <form action={gerarExportacaoCompletaAction}>
              <Botao type="submit">{M.exportacaoBotao}</Botao>
            </form>
          </>
        )}
        {ultima?.status === 'pronta' && ultima.arquivos && (
          <section aria-labelledby="arquivos-da-exportacao" className="space-y-2">
            <h2 id="arquivos-da-exportacao" className="font-titulo text-lg font-semibold">
              {MSG_DA_PAGINA.arquivos}
            </h2>
            {ultima.expiraEm && <p className="text-sm">{preencher(MSG_DA_PAGINA.validoAte, { data: formatarData(ultimoDiaDaExportacao(ultima.expiraEm, soExportar)) })}</p>}
            <ul className="space-y-1">
              {ultima.arquivos.map((a) => (
                <li key={a.nome}>
                  {/* download: navegação para a rota (a sessão e a auditoria são da rota) */}
                  <a href={`/api/painel/exportacao-completa/${ultima.id}/${a.nome}`} className="underline" download>
                    {a.nome}
                  </a>{' '}
                  <span className="text-sm">({formatarBytes(a.bytes)})</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
