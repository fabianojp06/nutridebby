import type { ReactNode } from 'react';
import { BotaoLink } from '@/components/ui/botao';
import { MSG_FINANCEIRO } from '@/modules/financeiro/constantes';
import { MSG_RELATORIOS } from '@/modules/relatorios/constantes';
import { ID_TITULO } from './foco';
import { Mensagens } from './mensagens';
import { SecoesDoFinanceiro } from './secoes';

type ParametrosDaUrl = Record<string, string | string[] | undefined>;
/** RN-301: as ações de lançamento sem configuração levam às Configurações com `?aviso=informeSaldo`. */
const AVISOS = { informeSaldo: MSG_FINANCEIRO.informeSaldo } as const;

/** Só as chaves conhecidas viram texto (nada da URL vai para a tela como veio). */
function daLista<T extends Record<string, string>>(lista: T, chave: string | string[] | undefined): string {
  return typeof chave === 'string' && Object.hasOwn(lista, chave) ? lista[chave as keyof T] : '';
}

/**
 * `?envio=<n>` que a action põe junto do `?ok=` (muda a cada salvamento): só dígitos, usado como chave e marcador, nunca
 * como texto na tela.
 */
export function marcadorDoEnvio(envio: string | string[] | undefined): string {
  return typeof envio === 'string' && /^\d{1,20}$/.test(envio) ? envio : '';
}

/**
 * O topo de toda tela do Financeiro (§4.1, §7): h1 com `tabIndex={-1}` (recebe o foco com `ok=`), a navegação interna, as
 * ações da tela e a região de mensagens sempre montada (`?ok=` e `?aviso=`; o `?envio=` faz cada salvamento focar o h1 e
 * anunciar de novo, mesmo com a URL anterior igual a menos dele). `avisos`: os da própria tela (o `antes_do_saldo` da
 * lista leva a data do saldo), que vêm logo depois do texto do `ok=`, na mesma região (US-301).
 */
export function TopoDoFinanceiro({
  titulo,
  parametros,
  acoes,
  avisos,
  papel = 'nutri',
}: {
  titulo: string;
  parametros: ParametrosDaUrl;
  acoes?: ReactNode;
  avisos?: Record<string, string>;
  /** Plano 26 (T11b): a recepção não tem a seção Configurações. */
  papel?: 'nutri' | 'recepcao';
}) {
  const sucesso = daLista(MSG_FINANCEIRO.ok, parametros.ok);
  const aviso = daLista({ ...AVISOS, ...avisos }, parametros.aviso);
  return (
    <>
      <h1 id={ID_TITULO} tabIndex={-1} className="font-titulo text-2xl font-semibold">
        {titulo}
      </h1>
      <SecoesDoFinanceiro papel={papel} />
      {acoes && <div className="flex flex-wrap justify-end gap-2">{acoes}</div>}
      <Mensagens
        texto={[sucesso, aviso].filter(Boolean).join(' ')}
        tipo={sucesso ? 'ok' : 'aviso'}
        focar={!!sucesso}
        marcador={marcadorDoEnvio(parametros.envio)}
      />
    </>
  );
}

/**
 * Financeiro sem configuração (RN-301): "Configurar o Financeiro" para a nutricionista; para a recepção (que não tem as
 * Configurações, RE-D61), "Peça à nutricionista para configurar o Financeiro." (spec §6.2).
 */
export function ConfigurarOuPedir({ papel, rotulo }: { papel: 'nutri' | 'recepcao'; rotulo: string }) {
  return papel === 'recepcao' ? (
    <p className="mt-4">{MSG_RELATORIOS.financeiro.peca}</p>
  ) : (
    <BotaoLink href="/painel/financeiro/configuracoes" className="mt-4">
      {rotulo}
    </BotaoLink>
  );
}
