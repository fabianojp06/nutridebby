'use client';
import { useActionState, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { seguraFalhaDeRede } from '@/components/mensagens/rede';
import { Botao } from '@/components/ui/botao';
import { MSG_MENSAGENS, MSG_PORTAL_MENSAGENS, MSG_RECADOS, RECADO_MAX } from '@/modules/mensagens/constantes';
import { textoDoFormulario } from '@/modules/mensagens/texto';
import { ComLinkDoPerfil } from '../[patientId]/link-do-perfil';
import { recadoAction, type EstadoDoRecado } from './actions';

const N = MSG_RECADOS.novo;
const CAMPO = 'block w-full resize-y rounded-xl border border-campo bg-cartao p-2 text-texto';
/** Rodada da T10 (I3): o contador conta como o servidor (validarRecado): a quebra do formulário é 1, sem o inválido e as pontas. */
export const contarRecado = (t: string): number => [...textoDoFormulario(t)].length;
const nada = () => () => undefined;
/** Verdadeiro só depois da hidratação: com JS, a action embrulhada devolve o estado; sem JS, o formulário posta na própria. */
const useComJs = () => useSyncExternalStore(nada, () => true, () => false);
const marcaNova = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export const ESTADO_INICIAL: EstadoDoRecado = { marca: 'inicial', passo: 'editar', texto: '', para: 'todos', etiquetas: [], erro: null };

/**
 * Rodada da T10 (revisor-interface I2): a rede caiu na Server Action — o que foi escrito e escolhido volta. No "Revisar"
 * (ou no "Voltar e editar"), a edição com o erro genérico; no "Enviar recado", não dá para saber se o recado foi gravado:
 * a revisão volta sem "Enviar recado", com o aviso para conferir em Recados antes de tentar de novo (CH-D83, provisório).
 */
export function estadoDaFalhaDeRede(dados: FormData): EstadoDoRecado {
  const texto = typeof dados.get('texto') === 'string' ? (dados.get('texto') as string) : '';
  const para = dados.get('para') === 'etiquetas' ? 'etiquetas' : 'todos';
  const etiquetas = dados.getAll('etiquetas').filter((x): x is string => typeof x === 'string');
  const base = { marca: marcaNova(), texto, para, etiquetas } as const;
  return dados.get('intent') === 'enviar'
    ? { ...base, etiquetas, passo: 'revisao', erro: null, podeEnviar: false, aviso: MSG_RECADOS.erros.conferirEnvio }
    : { ...base, etiquetas, passo: 'editar', erro: MSG_MENSAGENS.erros.falha, campoDoErro: null };
}

/** Rodada da T10 (I1): o segundo toque com o envio em andamento não manda de novo; o toque marca qual botão foi. */
const tocar = (pendente: boolean, aoTocar: () => void) => (e: MouseEvent<HTMLButtonElement>) => {
  if (pendente) {
    e.preventDefault();
    return;
  }
  aoTocar();
};

/**
 * CH-D83 (Minors finais do PR 3, interface M2): no aviso de envio não confirmado, "Recados" abre o histórico em nova aba
 * (o rascunho da revisão fica), com "(abre em nova aba)" no nome acessível. A frase não muda.
 */
export function ComLinkDosRecados({ texto }: { texto: string }) {
  const [antes, ...resto] = texto.split('Recados');
  if (resto.length === 0) return <>{texto}</>;
  return (
    <>
      {antes}
      <a href="/painel/mensagens/recados" target="_blank" rel="noopener noreferrer" className="text-link underline">
        Recados
        <span className="sr-only"> ({MSG_MENSAGENS.duvida.abreEmNovaAba})</span>
      </a>
      {resto.join('Recados')}
    </>
  );
}

/**
 * US-448 (§6.2 "Novo recado", §7 item 4): o passo de edição — "Para quem" (rádios, `defaultChecked`), as etiquetas (caixas,
 * `defaultChecked`; o grupo some com "Todos os pacientes com app" marcado, só por CSS, e sem JS fica à vista), "Recado" com
 * a ajuda (CH-D18: aviso do consultório, não campanha) e o contador "{n}/1.000", e "Revisar". O erro fica junto ao campo
 * (`aria-describedby`, `aria-invalid`) e o foco vai a ele; voltando da revisão, o foco vai ao texto.
 */
function Edicao({
  estado,
  etiquetas,
  acao,
  pendente,
  aoTocar,
}: {
  estado: EstadoDoRecado;
  etiquetas: { id: string; nome: string }[];
  acao: (f: FormData) => void;
  pendente: boolean;
  aoTocar: (intent: string) => void;
}) {
  const [n, setN] = useState(contarRecado(estado.texto));
  const texto = useRef<HTMLTextAreaElement>(null);
  const grupo = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    if (estado.marca === ESTADO_INICIAL.marca) return;
    if (estado.campoDoErro === 'etiquetas') grupo.current?.querySelector<HTMLInputElement>('input')?.focus();
    else texto.current?.focus();
  }, [estado]);
  const erroNo = (campo: 'texto' | 'etiquetas') => (estado.erro && estado.campoDoErro === campo ? 'erro-recado' : undefined);
  const erro = estado.erro && (
    <p id="erro-recado" role="alert" className="text-erro">
      {estado.erro}
    </p>
  );
  return (
    <form action={acao} className="group space-y-5" aria-busy={pendente || undefined}>
      <fieldset data-guia="recado-para-quem" className="space-y-2">
        <legend className="font-medium">{N.paraQuem}</legend>
        <label className="flex min-h-11 items-center gap-2">
          <input type="radio" name="para" value="todos" id="para-todos" defaultChecked={estado.para === 'todos'} className="h-5 w-5" />
          {N.opcoes.todos}
        </label>
        {etiquetas.length > 0 && (
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="para" value="etiquetas" id="para-etiquetas" defaultChecked={estado.para === 'etiquetas'} className="h-5 w-5" />
            {N.opcoes.etiquetas}
          </label>
        )}
      </fieldset>
      {etiquetas.length > 0 && (
        <fieldset
          ref={grupo}
          aria-describedby={erroNo('etiquetas')}
          aria-invalid={erroNo('etiquetas') ? true : undefined}
          className="space-y-1 group-has-[#para-todos:checked]:hidden"
        >
          <legend className="font-medium">{N.etiquetas}</legend>
          <ul className="flex flex-wrap gap-x-4">
            {etiquetas.map((e) => (
              <li key={e.id}>
                <label className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" name="etiquetas" value={e.id} defaultChecked={estado.etiquetas.includes(e.id)} className="h-5 w-5" />
                  {e.nome}
                </label>
              </li>
            ))}
          </ul>
          {erroNo('etiquetas') && erro}
        </fieldset>
      )}
      <div className="space-y-1">
        <label htmlFor="texto-recado" className="block font-medium">
          {N.campo}
        </label>
        <textarea
          ref={texto}
          id="texto-recado"
          name="texto"
          rows={5}
          defaultValue={estado.texto}
          onInput={(e) => setN(contarRecado(e.currentTarget.value))}
          aria-describedby={['ajuda-recado', 'contador-recado', erroNo('texto')].filter(Boolean).join(' ')}
          aria-invalid={erroNo('texto') ? true : undefined}
          data-guia="recado-campo"
          className={CAMPO}
        />
        <p id="ajuda-recado" className="text-sm text-suave">
          {N.ajuda}
        </p>
        <p id="contador-recado" className={`text-sm ${n > RECADO_MAX ? 'text-erro' : 'text-suave'}`}>
          {N.contador(n)}
        </p>
        {erroNo('texto') && erro}
      </div>
      {/* rodada da T10 (M7): o erro sem campo (a falha do "Revisar") fica junto ao botão */}
      {estado.erro && !estado.campoDoErro && erro}
      <Botao
        type="submit"
        name="intent"
        value="revisar"
        data-guia="recado-revisar"
        aria-disabled={pendente || undefined}
        onClick={tocar(pendente, () => aoTocar('revisar'))}
        className="aria-disabled:opacity-60"
      >
        {N.revisar}
      </Botao>
    </form>
  );
}

/**
 * US-448: a revisão é a confirmação — o alcance ("Vai para {n} pacientes no app.", "{m} … sem acesso ao app não
 * recebe(m).", com os singulares), o texto como o paciente vê (com o rótulo do recado e o carimbo, RN-463), "Depois de
 * enviado, o recado não pode ser apagado.", "Enviar recado" (só com alguém a receber e até 500) e "Voltar e editar" (o
 * texto e as etiquetas voltam marcados). O que vai está em campos escondidos. O foco vai ao alcance (ou ao aviso).
 */
function Revisao({
  estado,
  carimbo,
  acao,
  pendente,
  aoTocar,
}: {
  estado: EstadoDoRecado;
  carimbo: { nome: string; crn: string };
  acao: (f: FormData) => void;
  pendente: boolean;
  aoTocar: (intent: string) => void;
}) {
  const topo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    topo.current?.focus();
  }, [estado]);
  return (
    <form action={acao} className="space-y-4" aria-busy={pendente || undefined}>
      <input type="hidden" name="texto" value={estado.texto} />
      <input type="hidden" name="para" value={estado.para} />
      {estado.para === 'etiquetas' && estado.etiquetas.map((id) => <input key={id} type="hidden" name="etiquetas" value={id} />)}
      <div ref={topo} tabIndex={-1} className="space-y-1 focus-visible:outline-offset-2">
        {estado.alcance && estado.alcance.comApp > 0 && <p className="font-semibold">{N.vaiPara(estado.alcance.comApp)}</p>}
        {estado.alcance && estado.alcance.semApp > 0 && <p>{N.semAcesso(estado.alcance.semApp)}</p>}
        {/* onda final do PR 3 (M7): sem `role="alert"` — o foco já vai a este `div`, e o aviso seria lido duas vezes */}
        {estado.aviso && (
          <p className="text-erro">
            {/* rodada da T10 (M7): sem o carimbo, "Configurações" leva ao Perfil */}
            {estado.aviso === MSG_RECADOS.erros.semCarimbo ? (
              <ComLinkDoPerfil texto={estado.aviso} />
            ) : estado.aviso === MSG_RECADOS.erros.conferirEnvio ? (
              <ComLinkDosRecados texto={estado.aviso} />
            ) : (
              estado.aviso
            )}
          </p>
        )}
      </div>
      <div className="space-y-1 rounded-2xl border-2 border-marca bg-cartao p-3">
        <p className="text-sm font-semibold">{MSG_PORTAL_MENSAGENS.carimboRecado(carimbo.nome, carimbo.crn)}</p>
        <p className="wrap-break-word whitespace-pre-line">{estado.texto}</p>
      </div>
      {estado.podeEnviar && <p>{N.naoPodeApagar}</p>}
      <div className="flex flex-wrap gap-3">
        {estado.podeEnviar && (
          <Botao type="submit" name="intent" value="enviar" aria-disabled={pendente || undefined} onClick={tocar(pendente, () => aoTocar('enviar'))} className="aria-disabled:opacity-60">
            {N.enviar}
          </Botao>
        )}
        <Botao type="submit" name="intent" value="voltar" variante="secundario" aria-disabled={pendente || undefined} onClick={tocar(pendente, () => aoTocar('voltar'))} className="aria-disabled:opacity-60">
          {N.voltarEEditar}
        </Botao>
      </div>
    </form>
  );
}

/**
 * US-448: "Novo recado" em dois passos na mesma rota, numa Server Action só (funciona sem JS: o botão tocado vai como
 * `intent`). Cada resposta remonta o passo (`key={estado.marca}`): os campos voltam pelo `defaultValue`/`defaultChecked`
 * (SUS-108: nada de `checked`/`value` controlado), e o texto digitado nunca se perde. Rodada da T10: sem JS, o formulário
 * posta na própria Server Action; com JS, na mesma action embrulhada por `seguraFalhaDeRede` (I2: a rede caída devolve o
 * passo com o que foi escrito); o segundo toque durante o envio não manda de novo, e "Enviando…" fica numa região de status
 * sempre montada (I1), vazia sem margem (M4).
 */
export function RecadoForm({ etiquetas, carimbo, inicial = ESTADO_INICIAL }: { etiquetas: { id: string; nome: string }[]; carimbo: { nome: string; crn: string }; inicial?: EstadoDoRecado }) {
  const [estadoSemJs, acaoSemJs] = useActionState<EstadoDoRecado, FormData>(recadoAction, inicial);
  const [estadoComJs, acaoComJs, pendente] = useActionState<EstadoDoRecado | null, FormData>(seguraFalhaDeRede(recadoAction, estadoDaFalhaDeRede), null);
  const comJs = useComJs();
  const [intent, setIntent] = useState<string | null>(null);
  const estado = estadoComJs ?? estadoSemJs;
  const acao = comJs ? acaoComJs : acaoSemJs;
  return (
    <>
      {estado.passo === 'revisao' ? (
        <Revisao key={estado.marca} estado={estado} carimbo={carimbo} acao={acao} pendente={pendente} aoTocar={setIntent} />
      ) : (
        <Edicao key={estado.marca} estado={estado} etiquetas={etiquetas} acao={acao} pendente={pendente} aoTocar={setIntent} />
      )}
      <p role="status" className="text-sm text-suave empty:m-0">
        {pendente && intent === 'enviar' ? MSG_MENSAGENS.conversa.enviando : ''}
      </p>
    </>
  );
}
