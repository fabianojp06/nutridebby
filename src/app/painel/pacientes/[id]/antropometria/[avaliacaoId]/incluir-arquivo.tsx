'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Botao } from '@/components/ui/botao';
import { MSG_ANTROPO, POSICOES_DE_FOTO } from '@/modules/pacientes/antropometria-constantes';

const M = MSG_ANTROPO;
const A = MSG_ANTROPO.arquivos;
// RN-347: o mesmo teto da rota; aqui só evita mandar 16 MB para ouvir o 413
const ENTRADA_MAX_BYTES = 15 * 1024 * 1024;
const CAMPO = 'block min-h-11 w-full rounded-xl border border-campo bg-cartao px-3 text-texto';

type Props = {
  tipo: 'foto' | 'anexo';
  patientId: string;
  avaliacaoId: string;
  /** As posições que já têm foto (desabilitadas, "já tem foto"). */
  ocupadas: readonly string[];
  temLaudo: boolean;
  /** "Enviando…" no `role="status"` da seção. */
  aoEnviar: () => void;
  /** O resultado: a mensagem de sucesso (e fecha o formulário) ou `null` (erro, mostrado aqui em `role="alert"`). */
  aoTerminar: (mensagem: string | null) => void;
  aoCancelar: () => void;
};

/**
 * Plano 21 (US-338, spec §7): "Incluir foto" / "Incluir anexo" na própria página do detalhe. O envio é um `fetch` para a rota
 * de upload (multipart: `arquivo`, `tipo`, `posicao`, `concordou`); "Enviando…" e o resultado vão ao `role="status"` fixo da
 * seção (`aoEnviar`/`aoTerminar`), e o `router.refresh()` traz a lista nova. Os erros ficam junto do campo em `role="alert"`,
 * com o foco no primeiro campo recusado. A caixa de concordância volta desmarcada a cada envio (nunca pré-marcada, RN-348).
 * O nome do arquivo escolhido não é mostrado nem guardado.
 */
export function IncluirArquivo({ tipo, patientId, avaliacaoId, ocupadas, temLaudo, aoEnviar, aoTerminar, aoCancelar }: Props) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  const [envio, setEnvio] = useState(0);
  const foto = tipo === 'foto';
  const p = `incluir-${tipo}`;
  const livre = POSICOES_DE_FOTO.find((x) => !ocupadas.includes(x));

  useEffect(() => {
    if (Object.keys(erros).length) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [erros]);

  async function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (enviando) return;
    const dados = new FormData(ev.currentTarget);
    const arquivo = dados.get('arquivo');
    if (!(arquivo instanceof File) || arquivo.size === 0) return setErros({ arquivo: A.escolhaArquivo });
    if (arquivo.size > ENTRADA_MAX_BYTES) return setErros({ arquivo: M.passaDe15Mb });
    if (!foto) {
      dados.set('tipo', dados.get('laudo') === 'on' ? 'laudo_equipamento' : 'anexo');
      dados.delete('laudo');
    }
    setErros({});
    setEnviando(true);
    aoEnviar();
    let ok = false;
    let corpo: { mensagem?: string; erros?: Record<string, string> } | null = null;
    try {
      const r = await fetch(`/api/painel/pacientes/${patientId}/avaliacoes/${avaliacaoId}/arquivos`, { method: 'POST', body: dados });
      ok = r.ok;
      corpo = await r.json().catch(() => null);
    } catch {
      corpo = null;
    }
    setEnviando(false);
    setEnvio((n) => n + 1); // a concordância volta desmarcada
    if (ok && corpo?.mensagem) {
      aoTerminar(corpo.mensagem);
      router.refresh();
      return;
    }
    aoTerminar(null);
    setErros(corpo?.erros && Object.keys(corpo.erros).length ? corpo.erros : { geral: A.falhaNoEnvio });
  }

  const erro = (campo: string) =>
    erros[campo] ? (
      <p id={`${p}-${campo}-erro`} role="alert" className="text-sm text-erro">
        {erros[campo]}
      </p>
    ) : null;
  const invalido = (campo: string, ajuda?: string) => ({
    'aria-invalid': erros[campo] ? true : undefined,
    'aria-describedby': [ajuda, erros[campo] ? `${p}-${campo}-erro` : null].filter(Boolean).join(' ') || undefined,
  });

  return (
    <form ref={form} id={p} method="post" onSubmit={enviar} noValidate className="space-y-3 rounded-2xl border border-borda p-4">
      {foto && <input type="hidden" name="tipo" value="foto" />}
      {foto && (
        <div className="space-y-1">
          <label htmlFor={`${p}-posicao`} className="block font-medium">
            {M.posicaoLegenda}
          </label>
          <select id={`${p}-posicao`} name="posicao" defaultValue={livre} className={CAMPO} {...invalido('posicao')}>
            {POSICOES_DE_FOTO.map((x) => (
              <option key={x} value={x} disabled={ocupadas.includes(x)}>
                {ocupadas.includes(x) ? A.jaTemFoto(M.posicoes[x]) : M.posicoes[x]}
              </option>
            ))}
          </select>
          {erro('posicao')}
        </div>
      )}
      <div className="space-y-1">
        <label htmlFor={`${p}-arquivo`} className="block font-medium">
          {foto ? A.arquivoFoto : A.arquivoAnexo}
        </label>
        <input
          id={`${p}-arquivo`}
          name="arquivo"
          type="file"
          accept={foto ? 'image/jpeg,image/png' : 'application/pdf,image/jpeg,image/png'}
          className="block min-h-11 w-full"
          {...invalido('arquivo', foto ? `${p}-enquadre` : undefined)}
        />
        {foto && (
          <p id={`${p}-enquadre`} className="text-sm text-suave">
            {M.enquadre}
          </p>
        )}
        {erro('arquivo')}
      </div>
      {foto ? (
        <div className="space-y-1">
          <div className="flex min-h-11 items-center gap-2">
            <input key={envio} id={`${p}-concordou`} name="concordou" type="checkbox" className="h-5 w-5" {...invalido('concordou')} />
            <label htmlFor={`${p}-concordou`}>{M.concordancia}</label>
          </div>
          {erro('concordou')}
        </div>
      ) : (
        <div className="space-y-1">
          <div className="flex min-h-11 items-center gap-2">
            <input key={envio} id={`${p}-laudo`} name="laudo" type="checkbox" disabled={temLaudo} className="h-5 w-5" aria-describedby={`${p}-laudo-ajuda`} />
            <label htmlFor={`${p}-laudo`}>{M.anexarLaudo}</label>
          </div>
          <p id={`${p}-laudo-ajuda`} className="text-sm text-suave">
            {temLaudo ? M.laudoDuplicado : M.laudoAjuda}
          </p>
        </div>
      )}
      {erro('geral')}
      <div className="flex flex-wrap gap-3">
        <Botao type="submit" disabled={enviando}>
          {enviando ? A.enviando : A.enviar}
        </Botao>
        <Botao type="button" variante="secundario" onClick={aoCancelar} disabled={enviando}>
          {A.cancelar}
        </Botao>
      </div>
    </form>
  );
}
