import Link from 'next/link';
import { Selo } from '@/components/ui/selo';
import { MSG_FICHA } from '@/modules/ficha/textos';
import { situacoesDoAcesso } from '@/modules/pacientes/convite-paciente';
import { hojeNoFuso, idadeEm } from '@/modules/pacientes/datas';
import { MSG_RECEPCAO } from '@/modules/plataforma/equipe-textos';
import { rotuloDoAcessoNaLista, seloDoPaciente } from '../../pacientes/valores';
import { carregarCadastro } from './carregar';

const ABAS = [
  { seg: '', rotulo: MSG_RECEPCAO.cadastro.abas[0] },
  { seg: '/consultas', rotulo: MSG_RECEPCAO.cadastro.abas[1] },
] as const;

/**
 * Plano 26 (RN-515, §7.3): o cabeçalho do cadastro da recepção — o nome exibido (o social, quando há) e o "Nome de registro",
 * a idade, a situação e o acesso ao app, "Marcar consulta" e as abas "Cadastro" e "Consultas". Sem medidas, sem sexo no
 * cabeçalho e sem nada do prontuário (RN-517). A página e o layout do prontuário não são usados aqui.
 */
export async function CabecalhoDoCadastro({ id, aba }: { id: string; aba: 'cadastro' | 'consultas' }) {
  const { ctx, tenant, paciente } = await carregarCadastro(id);
  const acesso = (await situacoesDoAcesso(ctx, [paciente])).get(paciente.id) ?? { estado: 'sem_convite' as const };
  const selo = seloDoPaciente({ ...paciente, origem: 'nutri' });
  const nomeExibido = paciente.nomeSocial ?? paciente.nome;
  const partes = [
    paciente.dataNascimento ? `${idadeEm(paciente.dataNascimento, hojeNoFuso(tenant.fuso))} anos` : 'Completar cadastro',
    paciente.status === 'ativo' ? 'Ativo' : paciente.status === 'arquivado' ? 'Arquivado' : null,
    `Acesso ao app: ${rotuloDoAcessoNaLista({ status: paciente.status, userId: paciente.userId, convite: acesso }).toLowerCase()}`,
  ].filter(Boolean);
  return (
    <header className="space-y-3">
      <p className="text-sm"><Link href="/painel/pacientes" className="text-link underline">Pacientes</Link></p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-titulo text-2xl font-semibold">{nomeExibido}</h1>
            {selo && selo !== 'Arquivado' && <Selo>{selo}</Selo>}
          </div>
          {paciente.nomeSocial && <p className="text-sm">{MSG_FICHA.cabecalho.nomeDeRegistro(paciente.nome)}</p>}
          <p className="text-sm text-suave">{partes.join(' · ')}</p>
        </div>
        {paciente.status === 'ativo' && (
          <Link href={`/painel/agenda/nova?paciente=${paciente.id}`} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95">
            {MSG_RECEPCAO.cadastro.marcarConsulta}
          </Link>
        )}
      </div>
      <nav aria-label="Seções do cadastro" data-guia="abas-cadastro">
        <ul className="flex">
          {ABAS.map((a, i) => {
            const atual = (i === 0) === (aba === 'cadastro');
            return (
              <li key={a.rotulo}>
                <Link
                  href={`/painel/cadastro/${id}${a.seg}`}
                  aria-current={atual ? 'page' : undefined}
                  className={`inline-flex min-h-11 items-center px-3 ${atual ? 'border-b-2 border-marca font-semibold' : 'text-suave'}`}
                >
                  {a.rotulo}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
