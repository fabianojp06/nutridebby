'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Botao } from '@/components/ui/botao';
import { Carregando } from '@/components/ui/carregando';
import { maxLengthPorCaracteres } from '@/lib/text';
import { FOTO_DIARIO_MAX_BYTES, MSG_DIARIO, REFEICOES_DO_DIARIO, ROTULO_RESPOSTA, TEXTO_DIARIO_MAX } from '@/modules/portal/diario-constantes';
import { linkDaRecusa, recusaDoPortal } from '../../recusa-api';

type Erros = Partial<Record<'refeicao' | 'texto' | 'foto' | 'geral', string>>;

/** true só no cliente depois da hidratação (no servidor e na hidratação, false) — sem setState em efeito. */
const semInscricao = () => () => {};

type Props = { refeicaoDoPlano?: { id: string; rotulo: string } | null; resposta?: 'outra_coisa' | null; foto?: boolean };

/** O botão de enviar: com o envio real em curso mostra o arco e o texto de espera (data-carga-propria tira o arco global, que não sabe das validações locais). */
export function BotaoRegistrar({ enviando, comFoto, hidratado }: { enviando: boolean; comFoto: boolean; hidratado: boolean }) {
  return (
    <Botao disabled={enviando || !hidratado} data-carga-propria aria-busy={enviando || undefined}>
      {enviando ? (
        <>
          <Carregando />
          {comFoto ? 'Enviando a foto…' : 'Enviando…'}
        </>
      ) : (
        'Registrar'
      )}
    </Botao>
  );
}

/**
 * US-042: envia por fetch (multipart) e mostra a miniatura local na hora, antes de o worker converter a foto.
 * Plano 16 (US-192): com a refeição do plano, a refeição já vem escolhida e "Como foi?" grava a resposta.
 */
export function DiarioForm({ refeicaoDoPlano = null, resposta = null, foto: comCamera = false }: Props) {
  const router = useRouter();
  const [erros, setErros] = useState<Erros>({});
  const [ok, setOk] = useState<string | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [comFoto, setComFoto] = useState(false);
  /**
   * P09-04: antes da hidratação, "Registrar" faria o envio nativo do formulário (GET com o texto do diário na URL — dado
   * de saúde no log de acesso e no Referer). O botão nasce desabilitado e habilita quando o onSubmit já está ligado.
   */
  const hidratado = useSyncExternalStore(semInscricao, () => true, () => false);
  /**
   * Recusa da sessão: o link do login (401) ou da escolha do consultório (403 de vínculo a escolher, S-4) fica junto da
   * mensagem e o formulário NÃO é apagado (o texto não se perde).
   */
  const [link, setLink] = useState<{ href: string; texto: string } | null>(null);
  useEffect(
    () => () => {
      if (previa) URL.revokeObjectURL(previa);
    },
    [previa],
  );
  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const dados = new FormData(form);
    const foto = dados.get('foto');
    if (foto instanceof File && foto.size > FOTO_DIARIO_MAX_BYTES) {
      setOk(null); // o "Registro salvo." do envio anterior não fica na tela junto com o erro
      return setErros({ foto: MSG_DIARIO.foto });
    }
    // "Comi outra coisa" sem texto nem foto: o servidor também recusa
    if (dados.get('resposta') === 'outra_coisa' && !String(dados.get('texto') ?? '').trim() && !(foto instanceof File && foto.size > 0)) {
      setOk(null);
      return setErros({ geral: MSG_DIARIO.vazio });
    }
    setComFoto(foto instanceof File && foto.size > 0);
    setEnviando(true);
    setErros({});
    setOk(null);
    setLink(null);
    try {
      const r = await fetch('/api/p/diario', { method: 'POST', body: dados });
      const corpo = (await r.json().catch(() => ({}))) as { erros?: Erros; mensagem?: string };
      if (!r.ok) {
        // recusa da sessão ({ erro }: 401 expirada, 403 termo/indisponível/escolher) — não é erro de campo
        const recusa = recusaDoPortal(r.status, corpo, '/p/diario');
        if (recusa) {
          setLink(linkDaRecusa(recusa));
          return setErros({ geral: recusa.mensagem });
        }
        return setErros(corpo.erros ?? { geral: MSG_DIARIO.ocupado });
      }
      // R9: com a cota esgotada, a mensagem traz também "Espaço de armazenamento esgotado. Fale com o suporte."
      setOk(corpo.mensagem ?? MSG_DIARIO.salvo);
      form.reset();
      setPrevia(null);
      router.refresh();
    } catch {
      setErros({ geral: MSG_DIARIO.ocupado });
    } finally {
      setEnviando(false);
    }
  };
  const campoErro = (id: keyof Erros) => (erros[id] ? { 'aria-invalid': true, 'aria-describedby': `${id}-erro` } : {});
  return (
    <form method="post" onSubmit={enviar} className="space-y-3" noValidate>
      {refeicaoDoPlano ? (
        <>
          <input type="hidden" name="refeicaoId" value={refeicaoDoPlano.id} />
          <p className="font-medium">{`Refeição: ${refeicaoDoPlano.rotulo}`}</p>
          <fieldset className="space-y-1">
            <legend className="font-medium">Como foi?</legend>
            {(['como_no_plano', 'outra_coisa'] as const).map((r) => (
              <p key={r} className="flex min-h-11 items-center gap-2">
                <input id={`resposta-${r}`} type="radio" name="resposta" value={r} defaultChecked={resposta === r} className="size-5" />
                <label htmlFor={`resposta-${r}`}>{ROTULO_RESPOSTA[r]}</label>
              </p>
            ))}
          </fieldset>
        </>
      ) : (
        <div className="space-y-1">
          <label htmlFor="refeicao" className="block font-medium">Refeição</label>
          <select id="refeicao" name="refeicao" defaultValue="" className="min-h-11 w-full rounded-xl border border-campo bg-cartao text-texto p-2" {...campoErro('refeicao')}>
            <option value="" disabled>Escolha a refeição</option>
            {REFEICOES_DO_DIARIO.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
          {erros.refeicao && <p id="refeicao-erro" role="alert" className="text-sm text-erro">{erros.refeicao}</p>}
        </div>
      )}
      <div className="space-y-1">
        <label htmlFor="texto" className="block font-medium">O que você comeu?</label>
        <textarea id="texto" name="texto" maxLength={maxLengthPorCaracteres(TEXTO_DIARIO_MAX)} rows={3} className="w-full rounded-xl border border-campo bg-cartao text-texto p-2" {...campoErro('texto')} />
        {erros.texto && <p id="texto-erro" role="alert" className="text-sm text-erro">{erros.texto}</p>}
      </div>
      <div className="space-y-1">
        <label htmlFor="foto" className="block font-medium">Foto (opcional)</label>
        <input
          id="foto"
          name="foto"
          type="file"
          accept="image/jpeg,image/png,image/heic,image/heif"
          capture={comCamera ? 'environment' : undefined}
          onChange={(e) => {
            const f = e.target.files?.[0];
            setPrevia(f ? URL.createObjectURL(f) : null);
          }}
          className="block min-h-11 w-full max-w-full"
          {...campoErro('foto')}
        />
        {erros.foto && <p id="foto-erro" role="alert" className="text-sm text-erro">{erros.foto}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura local (blob:), antes de enviar */}
        {previa && <img src={previa} alt="Miniatura da foto escolhida" className="h-24 w-24 rounded object-cover" />}
      </div>
      {erros.geral && (
        <p role="alert" className="text-erro">
          {erros.geral}
          {link && (
            <>
              {' '}
              <a href={link.href} className="inline-flex min-h-11 items-center underline">{link.texto}</a>
            </>
          )}
        </p>
      )}
      {ok && <p role="status" className="rounded-2xl border border-ok bg-ok-fundo p-3">{ok}</p>}
      <BotaoRegistrar enviando={enviando} comFoto={comFoto} hidratado={hidratado} />
    </form>
  );
}
