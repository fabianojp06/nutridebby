import Link from 'next/link';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { getEnv } from '@/env';
import { MSG_FINANCEIRO } from '@/modules/financeiro/constantes';
import { painelDaAutorizacao, secaoIaVisivel } from '@/modules/ia/autorizacao';
import { MSG_AUTORIZACAO } from '@/modules/ia/constantes';
import { configIA, estadoIaDoTenant } from '@/modules/ia/modo';
import { NOME_IA_NUTRI, RISCO_REVOGADO_MAX_DIAS } from '@/modules/ia/nutri-paciente/constantes';
import { responsavelDoTenant, textoDaAutorizacao, versaoDaAutorizacaoPara } from '@/modules/ia/textos-legais';
import { formatarData, formatarDataHora } from '@/modules/pacientes/datas';
import { exportacoesRecentes, MSG_EXPORTACAO } from '@/modules/pacientes/exportacao';
import { MSG_LGPD, PRAZO_GUARDA_ANOS } from '@/modules/pacientes/lgpd';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { carregarProntuario } from '../prontuario';
import {
  arquivarAction,
  atenderExclusaoAction,
  desarquivarAction,
  exportarAction,
} from './actions';
import { ExclusaoForm } from './exclusao-form';
import { UsoDeIa } from './uso-ia';

export const dynamic = 'force-dynamic';

export default async function PrivacidadePage({
  params,
  searchParams,
}: PageProps<'/painel/pacientes/[id]/privacidade'>) {
  const { id } = await params;
  const busca = await searchParams;
  const { ctx, tenant, paciente } = await carregarProntuario(id);
  const recentes = await exportacoesRecentes(ctx, paciente.id);
  // US-105: a seção aparece com IA_PROVEDOR e a IA liberada ou já ativada alguma vez, ou com registro do paciente — com a
  // IA bloqueada pela admin depois de ativada, a retirada continua registrável (D10)
  const ia = configIA(getEnv());
  const painel = ia.modo === 'ausente' ? null : await painelDaAutorizacao(ctx, paciente, ia.destino);
  const iaVisivel = !!painel && secaoIaVisivel(ia.modo, tenant, painel.temRegistro);
  const responsavel = responsavelDoTenant(tenant);
  const iaAtiva = estadoIaDoTenant(tenant, ia.modo) === 'ativa' && !!ia.destino;
  const texto = responsavel && ia.destino ? textoDaAutorizacao(versaoDaAutorizacaoPara(tenant).versao, { ...responsavel, destino: ia.destino, canal: 'link' }) : null;
  return (
    <div className="max-w-3xl space-y-8">
      <section aria-labelledby="arquivamento" className="space-y-2">
        <h2 id="arquivamento" className="text-lg font-semibold">
          Arquivamento
        </h2>
        {paciente.status === 'ativo' && (
          <>
            <p>
              O paciente arquivado perde o acesso ao portal e deixa de receber notificações. O
              prontuário é mantido e continua acessível para você.
            </p>
            <form action={arquivarAction.bind(null, paciente.id)}>
              <ConfirmarBotao mensagem="Arquivar este paciente?">Arquivar paciente</ConfirmarBotao>
            </form>
          </>
        )}
        {paciente.status === 'arquivado' && (
          <form action={desarquivarAction.bind(null, paciente.id)}>
            <button className="inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha">Desarquivar paciente</button>
          </form>
        )}
        {paciente.status === 'bloqueado' && (
          <p>Paciente bloqueado por pedido de exclusão: não pode ser desarquivado.</p>
        )}
      </section>

      <section aria-labelledby="exportacao" className="space-y-2">
        <h2 id="exportacao" className="text-lg font-semibold">
          Exportar dados (LGPD)
        </h2>
        {paciente.anonimizadoEm ? (
          <p>{MSG_EXPORTACAO.anonimizado}</p>
        ) : (
          <>
            <p>
              Gera um ZIP com dados.json, prontuario.pdf e os laudos dos exames, de todo o
              prontuário, sem as notas privadas e sem as etiquetas. O link chega por e-mail e vale
              por 24 horas.
            </p>
            <form action={exportarAction.bind(null, paciente.id)}>
              <button className="inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha">Exportar dados</button>
            </form>
          </>
        )}
        {recentes.length > 0 && (
          <ul className="text-sm">
            {recentes.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/painel/pacientes/${paciente.id}/exportacoes/${r.id}`}
                  className="text-link underline"
                >{`Pedida em ${formatarDataHora(r.createdAt, tenant.fuso)}`}</Link>
                {` · ${{ pendente: 'gerando', pronta: 'pronta', falhou: 'falhou', expirada: 'expirada' }[r.status] ?? r.status}`}
              </li>
            ))}
          </ul>
        )}
      </section>

      {iaVisivel && painel && (
        <UsoDeIa
          paciente={paciente}
          painel={painel}
          podePedir={iaAtiva && !!responsavel}
          motivoSemPedido={iaAtiva && !responsavel ? MSG_AUTORIZACAO.perfilIncompleto : null}
          texto={texto}
          fuso={tenant.fuso}
          aviso={busca.ia === 'papel' ? MSG_AUTORIZACAO.termoRegistrado : null}
        />
      )}

      <section aria-labelledby="exclusao" className="space-y-2">
        <h2 id="exclusao" className="text-lg font-semibold">
          Pedido de exclusão (LGPD, art. 18)
        </h2>
        {paciente.status === 'bloqueado' ? (
          <p role="status">
            {`Pedido atendido em ${paciente.bloqueadoEm ? formatarDataHora(paciente.bloqueadoEm, tenant.fuso) : '—'}. `}
            {paciente.anonimizadoEm
              ? 'Os dados de identificação já foram anonimizados.'
              : `Anonimização prevista para ${paciente.anonimizarApos ? formatarData(paciente.anonimizarApos) : '—'}.`}
          </p>
        ) : (
          <>
            <p>
              {`Durante o prazo de guarda do prontuário (${PRAZO_GUARDA_ANOS} anos contados da data do bloqueio, considerada o último registro do prontuário — Res. CFN 594/2017, art. 3º, VI, b), os dados clínicos ficam guardados, identificados e só para sua consulta. Na hora são apagadas as fotos do diário, os exames enviados pelo app que ainda não foram aceitos, as autorizações de WhatsApp, as notificações no app, os convites e as conversas com a ${NOME_IA_NUTRI} (salvo a mensagem com sinal de risco ainda não aberta, que fica guardada até ser aberta, por no máximo ${RISCO_REVOGADO_MAX_DIAS} dias, para a proteção do paciente); as consultas futuras são canceladas, o paciente perde o acesso ao portal deste acompanhamento e recebe um e-mail explicando. No fim do prazo, os dados de identificação são anonimizados.`}
            </p>
            {/* Plano 20 (US-307, spec §6.2; LGPD art. 18, § 4º, II): o Financeiro fica com o prontuário */}
            <p>{MSG_FINANCEIRO.lgpd.privacidadePainel}</p>
            {/* Plano 29 (RN-612): as tarefas ligadas ao paciente ficam com o prontuário — texto provisório (Plano 29, E-09 itens 24–26) */}
            <p>{MSG_TAREFAS.lgpd.privacidadePainel}</p>
            {/* Plano 18 (RN-266): com nome social, a instrução pede o nome de registro, que é o que atenderPedidoExclusao confere */}
            <ExclusaoForm
              acao={atenderExclusaoAction.bind(null, paciente.id)}
              instrucao={paciente.nomeSocial ? MSG_LGPD.confirmarNomeDeRegistro(paciente.nome) : undefined}
            />
          </>
        )}
      </section>
    </div>
  );
}
