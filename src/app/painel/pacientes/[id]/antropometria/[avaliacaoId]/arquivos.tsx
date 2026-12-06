'use client';

import { useActionState, useRef, useState } from 'react';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { BotaoLink, classeDoBotao } from '@/components/ui/botao';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import type { ExcluirArquivoState } from './actions';
import { IncluirArquivo } from './incluir-arquivo';

const M = MSG_ANTROPO;

/** Uma linha de "Fotos e anexos", com os textos já montados pelo servidor (sem URL de imagem nem caminho). */
export type LinhaDeArquivo = {
  id: string;
  foto: boolean;
  texto: string;
  /** Anexo e laudo: o link para a rota que audita e redireciona (a foto só se vê em "Ver fotos"). */
  abrir: { href: string; rotulo: string } | null;
  excluir: { rotulo: string; confirmar: string };
};

type Props = {
  patientId: string;
  avaliacaoId: string;
  /** `excluirArquivoAction` já ligada ao paciente e à avaliação por quem renderiza no servidor (SUS-128). */
  excluirAction: (anterior: ExcluirArquivoState, dados: FormData) => Promise<ExcluirArquivoState>;
  linhas: LinhaDeArquivo[];
  total: string;
  bloqueado: boolean;
  ocupadas: readonly string[];
  anexos: number;
  temLaudo: boolean;
  /** "Ver fotos", quando há foto. */
  verFotos: string | null;
};

/**
 * Plano 21 (US-338, spec §6.2, §7): a seção "Fotos e anexos" do detalhe. A lista sem miniatura ("Foto — Frente · 1,2 MB ·
 * incluída em …"), "Total: {x} de 8 MB", "Incluir foto" / "Incluir anexo" (somem com o paciente bloqueado; "Incluir anexo"
 * desabilitado com 5 anexos) e "Ver fotos". O `role="status"` é fixo na seção (o `router.refresh()` e a revalidação da action
 * não o desmontam) e mostra a mensagem mais recente — "Enviando…", a da inclusão ou a da exclusão; o bloqueio vai em
 * `role="alert"`. Excluir pede a confirmação da spec.
 */
export function ArquivosDaAvaliacao({ patientId, avaliacaoId, excluirAction, linhas, total, bloqueado, ocupadas, anexos, temLaudo, verFotos }: Props) {
  const [estado, excluir, excluindo] = useActionState<ExcluirArquivoState, FormData>(excluirAction, {});
  // a mensagem mais recente: a do envio (fetch) ou a da exclusão (action); o relógio do servidor não entra na conta
  const [ultima, setUltima] = useState<'inclusao' | 'exclusao' | null>(null);
  const [inclusao, setInclusao] = useState('');
  const [aberto, setAberto] = useState<'foto' | 'anexo' | null>(null);
  const botaoFoto = useRef<HTMLButtonElement>(null);
  const botaoAnexo = useRef<HTMLButtonElement>(null);
  const daExclusao = ultima === 'exclusao' && !excluindo;
  const status = ultima === 'inclusao' ? inclusao : daExclusao ? (estado.ok ?? '') : '';
  const erro = daExclusao && estado.erro ? estado.erro : null;
  const anexosNoMaximo = anexos >= 5;
  const fotosNoMaximo = ocupadas.length >= 5;

  const fechar = (tipo: 'foto' | 'anexo') => {
    setAberto(null);
    // o formulário sai da tela: o foco volta ao botão que o abriu
    setTimeout(() => (tipo === 'foto' ? botaoFoto : botaoAnexo).current?.focus(), 0);
  };

  return (
    <section aria-labelledby="avaliacao-arquivos" className="space-y-3">
      <h3 id="avaliacao-arquivos" className="font-semibold">
        {M.tituloFotosEAnexos}
      </h3>
      <p role="status">{status}</p>
      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {!bloqueado && (
          <button
            ref={botaoFoto}
            type="button"
            className={classeDoBotao('secundario')}
            aria-expanded={aberto === 'foto'}
            aria-controls={aberto === 'foto' ? 'incluir-foto' : undefined}
            disabled={fotosNoMaximo}
            onClick={() => setAberto(aberto === 'foto' ? null : 'foto')}
          >
            {M.incluirFoto}
          </button>
        )}
        {!bloqueado && (
          <button
            ref={botaoAnexo}
            type="button"
            className={classeDoBotao('secundario')}
            aria-expanded={aberto === 'anexo'}
            aria-controls={aberto === 'anexo' ? 'incluir-anexo' : undefined}
            aria-describedby={anexosNoMaximo ? 'anexos-no-maximo' : undefined}
            disabled={anexosNoMaximo}
            onClick={() => setAberto(aberto === 'anexo' ? null : 'anexo')}
          >
            {M.incluirAnexo}
          </button>
        )}
        {verFotos && (
          <BotaoLink href={verFotos} variante="secundario" prefetch={false}>
            {M.verFotos}
          </BotaoLink>
        )}
      </div>
      {!bloqueado && anexosNoMaximo && (
        <p id="anexos-no-maximo" className="text-sm">
          {M.anexosNoMaximo}
        </p>
      )}
      {!bloqueado && aberto && (
        <IncluirArquivo
          key={aberto}
          tipo={aberto}
          patientId={patientId}
          avaliacaoId={avaliacaoId}
          ocupadas={ocupadas}
          temLaudo={temLaudo}
          aoEnviar={() => {
            setUltima('inclusao');
            setInclusao(M.arquivos.enviando);
          }}
          aoTerminar={(mensagem) => {
            setInclusao(mensagem ?? '');
            if (mensagem) fechar(aberto);
          }}
          aoCancelar={() => fechar(aberto)}
        />
      )}
      {linhas.length === 0 ? (
        <p className="text-sm text-suave">{M.semArquivos}</p>
      ) : (
        <>
          <ul className="space-y-1">
            {linhas.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3">
                <span>{l.texto}</span>
                {l.abrir && (
                  <a href={l.abrir.href} aria-label={l.abrir.rotulo} className="inline-flex min-h-11 items-center text-link underline">
                    {M.abrir}
                  </a>
                )}
                {!bloqueado && (
                  <form action={excluir} onSubmit={() => setUltima('exclusao')}>
                    <input type="hidden" name="arquivoId" value={l.id} />
                    <input type="hidden" name="tipo" value={l.foto ? 'foto' : 'anexo'} />
                    <ConfirmarBotao mensagem={l.excluir.confirmar} rotulo={l.excluir.rotulo} className="inline-flex min-h-11 items-center text-link underline">
                      {M.excluir}
                    </ConfirmarBotao>
                  </form>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm">{total}</p>
        </>
      )}
    </section>
  );
}
