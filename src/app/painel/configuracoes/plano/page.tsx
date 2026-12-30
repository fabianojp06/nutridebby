import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { CATALOGO, formatarPreco } from '@/modules/planos/catalogo';
import { limiteDePacientes, planoEfetivo } from '@/modules/planos/recursos';
import { pacientesAtivos } from '@/modules/planos/limite';
import { withTenant } from '@/db/tenant';
import { requireNutri } from '@/lib/tenant-session';
import { FUSO_DA_COBRANCA, diasRestantesDoTeste } from '@/modules/assinatura/maquina';
import { MSG_ASSINATURA, preencher, ultimoDiaDoTeste } from '@/modules/assinatura/textos';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';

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
 * inclui, o uso (pacientes ativos, com o teto do Essencial) e, só para quem paga, o preço do plano. Sem botão de pagar nesta entrega.
 */
export default async function PlanoECobrancaPage() {
  const { tenant, ctx } = await requireNutri('/painel/configuracoes/plano');
  const plano = planoEfetivo(tenant);
  const limite = limiteDePacientes(tenant);
  const ativos = await withTenant(ctx, (tx) => pacientesAtivos(tx, ctx.tenantId));
  const estado = tenant.assinaturaEstado as EstadoAssinatura;
  const catalogo = plano ? CATALOGO[plano] : null;
  const noTeste =
    estado === 'teste'
      ? preencher(MSG_ASSINATURA.planoTeste, {
          data: formatarData(ultimoDiaDoTeste(tenant.assinaturaEstadoEm)),
          n: diasRestantesDoTeste(tenant.assinaturaEstadoEm, hojeNoFuso(FUSO_DA_COBRANCA)),
        })
      : null;
  const comPreco = catalogo !== null && ESTADOS_COM_PRECO.includes(estado);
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
        {estado === 'isenta' ? null : <p>Para mudar de plano, fale com o suporte do NutriDeby.</p>}
      </section>
      {catalogo ? (
        <section aria-labelledby="inclui" className="max-w-lg rounded-3xl border border-borda bg-cartao p-5">
          <h2 id="inclui" className="font-titulo text-lg font-semibold">
            O que o plano inclui
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {catalogo.inclui.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
