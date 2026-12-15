import { Botao } from '@/components/ui/botao';
import type { OpcoesDeLocal } from '@/modules/agenda/locais';
import { MSG_NPS } from '@/modules/nps/constantes';
import { MSG_RELATORIOS, secaoTemLocal, type RankingPor, type Secao } from '@/modules/relatorios/constantes';
import { mesPorExtenso, textoMostrando, type ErroDoPeriodo, type Periodo } from '@/modules/relatorios/periodo';
import { FocoNoAviso } from './foco';
import { ROTA_DA_SECAO } from './url';

const F = MSG_RELATORIOS.filtros;
const ID_MOSTRANDO = 'periodo-mostrando';
const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

type Campo = 'de' | 'ate';

function SelecaoDeMes({ id, rotulo, opcoes, valor, erro }: { id: Campo; rotulo: string; opcoes: string[]; valor: string; erro: string | null }) {
  const idErro = `${id}-erro`;
  return (
    <div className="min-w-48 space-y-1">
      <label htmlFor={id} className="block font-medium">
        {rotulo}
      </label>
      <select
        id={id}
        name={id}
        defaultValue={valor}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? `${idErro} ${ID_MOSTRANDO}` : undefined}
        className={CAMPO}
      >
        {opcoes.map((m) => (
          <option key={m} value={m}>
            {mesPorExtenso(m)}
          </option>
        ))}
      </select>
      {erro && (
        // sem role="alert": numa página renderizada no servidor ele não é anunciado; o foco vem por script (FocoNoAviso)
        <p id={idErro} tabIndex={-1} className="text-sm text-erro">
          {erro}
        </p>
      )}
    </div>
  );
}

/**
 * §4.1 / RN-481: o formulário GET do período (funciona sem JavaScript): "De" e "Até" como `<select>` de meses (o Firefox
 * desktop não tem `<input type="month">`) e "Aplicar", de volta à própria seção. Os `<select>` mostram o que veio na URL
 * quando o mês está nas opções; senão, o período dos números. Período inválido: o erro da §6.2 junto do campo
 * (`aria-invalid` + `aria-describedby`, com o "Mostrando …"), e o foco vai ao aviso. No Ranking, o critério segue num
 * campo oculto. T11a (RN-482): o filtro "Local" ao lado, só com mais de um local.
 */
export function FiltrosDoPeriodo({
  secao,
  opcoes,
  periodo,
  escolhido,
  erro,
  por,
  locais,
  local,
}: {
  secao: Secao;
  opcoes: string[];
  periodo: Periodo;
  escolhido: { de: string | null; ate: string | null };
  erro: ErroDoPeriodo | null;
  por: RankingPor;
  /** T11a (RN-482): as opções do filtro "Local" — só com o Plano 23 e mais de um local, contando os arquivados (senão, nulo). */
  locais: OpcoesDeLocal | null;
  /** O local escolhido, se for uma das opções. */
  local: string | null;
}) {
  const valor = (c: Campo) => {
    const v = escolhido[c];
    return v !== null && opcoes.includes(v) ? v : periodo[c];
  };
  // o erro fica junto do "Até" só quando o "De" que veio é um mês da lista e o "Até" não é; senão, junto do "De"
  const campoDoErro: Campo = erro === 'invalido' && escolhido.de !== null && opcoes.includes(escolhido.de) && (escolhido.ate === null || !opcoes.includes(escolhido.ate)) ? 'ate' : 'de';
  const texto = erro ? MSG_RELATORIOS.erros[erro] : null;
  return (
    <div className="space-y-2">
      <form method="get" action={ROTA_DA_SECAO[secao]} data-guia="filtro-periodo" className="flex flex-wrap items-start gap-3">
        {secao === 'ranking' && por !== 'consultas' && <input type="hidden" name="por" value={por} />}
        <SelecaoDeMes id="de" rotulo={F.de} opcoes={opcoes} valor={valor('de')} erro={campoDoErro === 'de' ? texto : null} />
        <SelecaoDeMes id="ate" rotulo={F.ate} opcoes={opcoes} valor={valor('ate')} erro={campoDoErro === 'ate' ? texto : null} />
        {locais && (
          <div className="min-w-48 space-y-1">
            <label htmlFor="local" className="block font-medium">
              {F.local}
            </label>
            {/* Planos alimentares (e, PD-135, a pesquisa de satisfação) não têm local (RN-482): o campo fica desligado, com a nota */}
            <select id="local" name="local" defaultValue={secaoTemLocal(secao) ? (local ?? '') : ''} disabled={!secaoTemLocal(secao)} aria-describedby={secaoTemLocal(secao) ? undefined : 'local-nota'} className={CAMPO}>
              <option value="">{F.todosOsLocais}</option>
              {locais.ativos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                </option>
              ))}
              {locais.arquivados.map((l) => (
                <option key={l.id} value={l.id}>{`${l.nome} (arquivado)`}</option>
              ))}
            </select>
            {!secaoTemLocal(secao) && (
              <p id="local-nota" className="text-sm text-suave">
                {secao === 'nps' ? MSG_NPS.relatorio.notas.semLocal : MSG_RELATORIOS.planos.notas.semLocal}
              </p>
            )}
          </div>
        )}
        <Botao variante="secundario" className="mt-7">
          {F.aplicar}
        </Botao>
      </form>
      {erro && (
        <>
          <p id={ID_MOSTRANDO} className="text-sm">
            {textoMostrando(periodo)}
          </p>
          <FocoNoAviso key={`${erro}-${escolhido.de}-${escolhido.ate}`} id={`${campoDoErro}-erro`} />
        </>
      )}
    </div>
  );
}
