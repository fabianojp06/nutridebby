import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { CATALOGO, formatarPreco, ITEM_BIBLIOTECA } from '@/modules/planos/catalogo';
import { limiteDePacientes, planoEfetivo } from '@/modules/planos/recursos';
import { pacientesAtivos } from '@/modules/planos/limite';
import Link from 'next/link';
import { withTenant } from '@/db/tenant';
import { bibliotecaAberta } from '@/modules/biblioteca/consulta';
import { requireNutri } from '@/lib/tenant-session';
import { PAGAMENTO_PATH } from '@/modules/assinatura/acesso';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { textoDoPlanoNoTeste } from '@/modules/assinatura/textos';
import { asaasDoApp, pagamentoLiberadoPara } from '@/modules/cobranca/pagamento';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';
import { hojeNoFuso } from '@/modules/pacientes/datas';

export const dynamic = 'force-dynamic';

const ROTULO_DO_ESTADO: Record<EstadoAssinatura, string> = {
  teste: 'Em teste',
  ativa: 'Ativo',
  em_atraso: 'Em atraso',
  so_exportar: 'Somente exportar',
  encerrada: 'Encerrado',
  isenta: 'Isento de cobrança',
  pausada: 'Pausado',
};

/** Só estes estados cobram: a conta isenta, em teste ou pausada nunca vê preço. */
const ESTADOS_COM_PRECO: readonly EstadoAssinatura[] = ['ativa', 'em_atraso'];

const pacientes = (n: number) => `${n} ${n === 1 ? 'paciente ativo' : 'pacientes ativos'}`;

/**
 * Planos e Cobrança, E1-06 (spec §2 e §4): "Plano e cobrança", só leitura. O estado da assinatura, o plano efetivo e o que ele
 * inclui, o uso (pacientes ativos, com o teto do Essencial) e, só para quem paga, o preço do plano. E3-03: com o pagamento
 * liberado para o consultório (`pagamentoLiberado`, Decisão 28), o link "Pagar ou trocar de plano" para `/conta/pagamento`;
 * sem ele, "fale com o suporte".
 */
export default async function PlanoECobrancaPage() {
  const { tenant, ctx } = await requireNutri('/painel/configuracoes/plano');
  const plano = planoEfetivo(tenant);
  const limite = limiteDePacientes(tenant);
  const ativos = await withTenant(ctx, (tx) => pacientesAtivos(tx, ctx.tenantId));
  const estado = tenant.assinaturaEstado as EstadoAssinatura;
  const catalogo = plano ? CATALOGO[plano] : null;
  // BB-12: sem plano no ar, a biblioteca não é anunciada
  const semBiblioteca = catalogo?.inclui.includes(ITEM_BIBLIOTECA) && !(await bibliotecaAberta());
  const inclui = catalogo?.inclui.filter((item) => !(semBiblioteca && item === ITEM_BIBLIOTECA)) ?? [];
  const noTeste = estado === 'teste' ? textoDoPlanoNoTeste(tenant.assinaturaEstadoEm, hojeNoFuso(FUSO_DA_COBRANCA)) : null;
  const comPreco = catalogo !== null && ESTADOS_COM_PRECO.includes(estado);
  const { cfg, emProducao } = asaasDoApp();
  const liberado = estado !== 'isenta' && (await pagamentoLiberadoPara(ctx.tenantId, { asaas: cfg, emProducao }));
  return (
    <main className="mx-auto w-full max-w-[1360px] space-y-6 p-4 md:p-6">
      <h1 className="font-titulo text-2xl font-semibold">Plano e cobrança</h1>
      <section aria-labelledby="situacao" className="max-w-lg space-y-2 rounded-3xl border border-borda bg-cartao p-5">
        <h2 id="situacao" className="font-titulo text-lg font-semibold">
          {ROTULO_DO_ESTADO[estado] ?? 'Situação indisponível'}
        </h2>
        {noTeste ? <p>{noTeste}</p> : null}
        {estado === 'isenta' ? <p>Seu consultório não paga pelo NutriDeby.</p> : null}
        {catalogo ? (
          <p>
            Plano: <strong>{catalogo.nome}</strong>
          </p>
        ) : (
          <p>O plano não libera recursos neste estado.</p>
        )}
        {comPreco ? <p>{`${formatarPreco(catalogo.mensalCentavos)} por mês ou ${formatarPreco(catalogo.anualCentavos)} por ano`}</p> : null}
        <p>{limite === null ? pacientes(ativos) : `${ativos} de ${limite} pacientes ativos`}</p>
        {estado === 'isenta' ? null : liberado ? (
          <p>
            <Link href={PAGAMENTO_PATH} className="underline">
              {MSG_COBRANCA.linkPagarOuTrocar}
            </Link>
          </p>
        ) : (
          <p>Para mudar de plano, fale com o suporte do NutriDeby.</p>
        )}
      </section>
      {catalogo ? (
        <section aria-labelledby="inclui" className="max-w-lg rounded-3xl border border-borda bg-cartao p-5">
          <h2 id="inclui" className="font-titulo text-lg font-semibold">
            O que o plano inclui
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {inclui.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
