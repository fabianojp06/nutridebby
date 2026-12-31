import Link from 'next/link';
import { requireNutri } from '@/lib/tenant-session';
import { EQUIPE_LIGADA, MSG_EQUIPE } from '@/modules/plataforma/equipe-textos';
import { MSG_GOOGLE } from '@/modules/google-agenda/constantes';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { ehTema } from '@/modules/plataforma/preferencias-tipos';
import { MSG_METAS } from '@/modules/metas/constantes';
import { MSG_QUESTIONARIO } from '@/modules/questionarios/constantes';
import { ExamesSecao } from './exames-secao';
import { IaSecao } from './ia-secao';
import { NpsSecao } from './nps-secao';
import { RETORNOS_IA_NUTRI } from './ia-nutri-secao';
import { TemaForm } from './tema-form';
import { MSG_ASSINATURA } from '@/modules/assinatura/textos';

export const dynamic = 'force-dynamic';

const CARTOES = [
  { href: '/painel/configuracoes/perfil', titulo: 'Perfil e marca', texto: 'Nome, CRN, logo, cor, regras da agenda e dados para documentos.' },
  { href: '/painel/agenda/horarios', titulo: 'Horários de atendimento', texto: 'Dias, horários e bloqueios da agenda.' },
  { href: '/painel/whatsapp', titulo: 'WhatsApp', texto: 'Conectar o número do consultório.' },
  { href: '/painel/alimentos', titulo: 'Alimentos', texto: 'TACO, USDA e os seus alimentos.' }, // Plano 19 (Tarefa 12, §5 da spec)
  { href: '/painel/planos/modelos', titulo: 'Modelos de plano', texto: 'Planos prontos para começar mais rápido.' },
  { href: '/painel/anamnese/modelos', titulo: 'Modelos de anamnese', texto: 'Perguntas da primeira consulta.' },
  { href: '/conta/seguranca', titulo: 'Segurança', texto: 'Senha e verificação em duas etapas.' },
  // Plano 19 (§4.6, US-232): a biblioteca do plano
  { href: '/painel/planos/referencias', titulo: 'Perfis de referência', texto: 'Metas de nutrientes, com a fonte, para comparar nos planos.' },
  { href: '/painel/planos/refeicoes', titulo: 'Minhas refeições', texto: 'Refeições prontas para carregar nos planos.' }, // US-237
  { href: '/painel/planos/listas', titulo: 'Listas de substituição', texto: 'Grupos de alimentos que se trocam entre si.' }, // US-238
  // Plano 22 (T3, EP-D33): no fim
  { href: '/painel/exames/catalogo', titulo: 'Exames', texto: 'Catálogo de exames, faixas do consultório e modelos de solicitação.' },
  { href: '/painel/configuracoes/mensagens', titulo: MSG_MENSAGENS.configuracao.hubTitulo, texto: MSG_MENSAGENS.configuracao.hubDescricao }, // Plano 25 (US-446)
  { href: '/painel/agenda/locais', titulo: 'Locais de atendimento', texto: 'Consultórios, salas de videoconferência e onde cada um aceita agendamento.' }, // Plano 23 (US-400)
  // Plano 22 (T10b, EP-D33, RN-398): no fim; só com os documentos liberados (o filtro abaixo)
  { href: '/painel/prescricao/itens', titulo: 'Prescrição', texto: 'Suplementos, fitoterápicos e modelos de prescrição.', soComDocumentos: true },
  // Plano 26 (§7.2, RE-D52): a Equipe, no fim, só com a constante ligada (T11b)
  ...(EQUIPE_LIGADA ? [{ href: '/painel/configuracoes/equipe', titulo: MSG_EQUIPE.cartao.titulo, texto: MSG_EQUIPE.cartao.texto }] : []),
  // Plano 27 (spec §6.2): "Questionários pré-consulta" e, a partir do PR 3, "Modelos de metas" (QP-D63)
  { href: '/painel/questionarios', titulo: MSG_QUESTIONARIO.titulo, texto: MSG_QUESTIONARIO.cartaoConfiguracoes },
  { href: '/painel/metas', titulo: MSG_METAS.configuracoes.titulo, texto: MSG_METAS.configuracoes.texto },
  // Plano 28 (T5, §4.1): no fim
  { href: '/painel/site', titulo: 'Site profissional', texto: 'Sua página com apresentação, foto e opiniões de pacientes.' },
  // Plano 29 (spec §4.1, §6.2): no fim
  { href: '/painel/configuracoes/formularios', titulo: 'Formulários para imprimir', texto: 'Anamnese e avaliação física em branco, em PDF.' },
  // Plano 29 (T8b, §4.1): no fim
  { href: '/painel/configuracoes/google-agenda', titulo: MSG_GOOGLE.cartao.titulo, texto: MSG_GOOGLE.cartao.texto },
  // Planos e Cobrança (E1-06): no fim
  { href: '/painel/configuracoes/plano', titulo: 'Plano e cobrança', texto: 'O plano do consultório e o que ele inclui.' },
  // Planos e Cobrança (E2-06): no fim
  { href: '/conta/exportacao-completa', titulo: MSG_ASSINATURA.exportacaoCartaoTitulo, texto: MSG_ASSINATURA.exportacaoCartaoDescricao },
];

/** D20: hub de Configurações. */
export default async function ConfiguracoesPage({ searchParams }: PageProps<'/painel/configuracoes'>) {
  const { data, tenant, ctx } = await requireNutri('/painel/configuracoes');
  const busca = await searchParams;
  const { ia, exames, modelos, nps } = busca;
  // Plano 15 (US-170): o retorno das actions da IA Nutri — lista fechada; outro valor (inclusive o antigo `revisao`) → nada
  const iaNutri = busca['ia-nutri'];
  const iaNutriRetorno = RETORNOS_IA_NUTRI.find((r) => r === iaNutri) ?? null;
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">Configurações</h1>
      <ul data-guia="cartoes-configuracoes" className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]">
        {CARTOES.filter((c) => !c.soComDocumentos || tenant.documentosLiberados).map((c) => (
          <li key={c.href}>
            <Link href={c.href} className="block h-full rounded-3xl border border-borda bg-cartao p-5 hover:border-campo">
              <span className="block font-titulo text-lg font-semibold">{c.titulo}</span>
              <span className="mt-1 block text-suave">{c.texto}</span>
            </Link>
          </li>
        ))}
      </ul>
      <section data-guia="tema-form" aria-labelledby="tema" className="max-w-lg rounded-3xl border border-borda bg-cartao p-5">
        <h2 id="tema" className="sr-only">Tema</h2>
        <TemaForm tema={ehTema(data.user.tema) ? data.user.tema : 'sistema'} />
      </section>
      <ExamesSecao ligado={!!tenant.examesPacienteAtivadoEm} salvo={exames === 'salvo'} />
      {/* PD-135 (RN-NPS-01): a pesquisa de satisfação, opt-in */}
      <NpsSecao ligado={!!tenant.npsAtivadoEm} salva={nps === 'salva'} />
      <IaSecao tenant={tenant} ctx={ctx} ativada={ia === 'ativada'} modelosPedido={modelos === 'pedido'} iaNutriRetorno={iaNutriRetorno} />
    </main>
  );
}
