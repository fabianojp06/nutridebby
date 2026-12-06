import Link from 'next/link';
import { Aviso } from '@/components/ui/aviso';
import { BotaoLink } from '@/components/ui/botao';
import { formatarBytes } from '@/lib/format';
import { requireEquipe } from '@/lib/tenant-session';
import { lerInicio } from '@/modules/agenda/inicio';
import { primeiroNome } from '@/modules/notificacoes/mensagens';
import { provedorDoApp } from '@/modules/notificacoes/whatsapp/conexao';
import { MSG_COTA } from '@/modules/notificacoes/whatsapp/cota';
import { COTA_BYTES, MSG_COTA_ESGOTADA, nivelDeUso } from '@/modules/plataforma/armazenamento';
import { InicioDaRecepcao } from './inicio-recepcao';
import { MAPA_DE_CARTOES } from './inicio/mapa';

export const dynamic = 'force-dynamic';


export default async function PainelHome() {
  const { data, tenant, ctx, papel } = await requireEquipe('/painel');
  // Plano 26 (RN-514, RE-D63): a recepção tem o Início dela (o trabalho do dia, inicio-recepcao.tsx). Nada do Início da
  // nutricionista (indicadores, armazenamento, WhatsApp, IA, exames, diários, documentos) é lido na sessão dela: o espião de
  // leituras negadas de page.test.ts falha se este ramo chamar algum (R-482).
  if (papel === 'recepcao') return <InicioDaRecepcao nome={data.user.name} ctx={ctx} tenant={tenant} />;
  const agora = new Date();
  // tudo numa transação só: com leituras em paralelo, o Início de duas nutricionistas ocupava o pool (achado 3). Plano 28
  // (T1): os cartões vêm do registro `CARTOES_DO_INICIO`; esta página só desenha os avisos e o mapa de componentes
  const { whatsapp, cota, cartoes } = await lerInicio(ctx, tenant, agora, { whatsappLigado: provedorDoApp() !== null });
  const uso = nivelDeUso(tenant.armazenamentoBytes);
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-titulo text-3xl font-extrabold">{`Seu dia, ${primeiroNome(data.user.name)}`}</h1>
        <div className="flex flex-wrap gap-2" data-guia="atalhos-topo">
          <BotaoLink href="/painel/pacientes/novo" variante="secundario">Novo paciente</BotaoLink>
          <BotaoLink href="/painel/agenda/nova">Agendar</BotaoLink>
        </div>
      </div>

      {uso.nivel === 'esgotado' && <Aviso tipo="erro">{MSG_COTA_ESGOTADA}</Aviso>}
      {uso.nivel === 'aviso' && (
        <Aviso tipo="aviso">{`Você já usou ${uso.percentual}% do espaço de armazenamento (${formatarBytes(tenant.armazenamentoBytes)} de ${formatarBytes(COTA_BYTES)}).`}</Aviso>
      )}
      {whatsapp.ligado && whatsapp.conectadaAntes && whatsapp.estado === 'desconectada' && (
        <Aviso tipo="aviso" papel="alert">
          WhatsApp desconectado. Os lembretes estão saindo só por e-mail e notificação no app. <Link href="/painel/whatsapp" className="underline">Conectar de novo</Link>
        </Aviso>
      )}
      {cota?.nivel === 'aviso' && <Aviso tipo="aviso">{MSG_COTA.aviso}</Aviso>}
      {cota?.nivel === 'esgotada' && <Aviso tipo="erro">{MSG_COTA.esgotada}</Aviso>}

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
        {cartoes.map(({ id, dados }) => {
          const Componente = MAPA_DE_CARTOES[id];
          return <Componente key={id} dados={dados} fuso={tenant.fuso} />;
        })}
      </div>
    </main>
  );
}
