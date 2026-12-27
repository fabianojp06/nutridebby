'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { esquecerComprasDoAparelho } from '@/app/p/(portal)/compras/marcacao';
import { esquecerPlanoGuardado } from '@/app/sw-regras';
import { esquecerCartoesDoAparelho } from '@/components/portal/cartoes-dispensados';
import { Carregando } from '@/components/ui/carregando';
import { authClient } from '@/lib/auth-client';
import { safeReturnPath } from '@/lib/safe-return';
import { ehMotivoDoFim, MSG_FIM_DA_SESSAO } from '@/lib/session-rules';

/** P12-14: o motivo da saída automática da equipe (inatividade, limite de 8 h) vence o aviso genérico de sessão expirada. */
function avisoInicial(params: URLSearchParams): string {
  const motivo = params.get('motivo');
  if (ehMotivoDoFim(motivo)) return MSG_FIM_DA_SESSAO[motivo];
  return params.get('expirada') ? 'Sua sessão expirou. Entre de novo.' : '';
}

function Form() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [erro, setErro] = useState(() => avisoInicial(params));
  const [enviando, setEnviando] = useState(false);
  // D6 / Review Focus 4: aqui chegam a sessão vencida e o "Sair", e por aqui outra pessoa entra no mesmo aparelho —
  // o plano guardado offline, as marcações da lista de compras e os cartões dispensados (RN-201) saem antes de qualquer login
  useEffect(() => {
    void esquecerPlanoGuardado();
    esquecerComprasDoAparelho();
    esquecerCartoesDoAparelho();
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    setEnviando(true);
    const { data, error } = await authClient.signIn.email({ email, password });
    if (error) {
      setEnviando(false);
      if (error.code === 'CONTA_SUSPENSA') return router.push('/indisponivel');
      return setErro(error.status === 429 ? 'Muitas tentativas. Tente novamente em 15 minutos.' : 'E-mail ou senha incorretos.');
    }
    if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect) return; // onTwoFactorRedirect cuida
    // sem setEnviando(false): o botão segue ocupado durante a navegação até a página trocar
    router.push(safeReturnPath(params.get('volta')) ?? '/inicio');
  }

  return (
    <form method="post" onSubmit={entrar} className="space-y-3">
      <label htmlFor="email" className="block">E-mail</label>
      <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded border p-2" />
      <label htmlFor="password" className="block">Senha</label>
      <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded border p-2" />
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
      <button disabled={enviando} aria-busy={enviando} className="inline-flex w-full items-center justify-center gap-2 rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-60">
        {enviando ? (<><Carregando />Entrando…</>) : 'Entrar'}
      </button>
      <a href="/esqueci-senha" className="block text-sm underline">Esqueci minha senha</a>
    </form>
  );
}

export default function EntrarPage() {
  return (
    <main className="mx-auto max-w-sm p-6 space-y-4">
      {/* logo do sistema (modelo 5): arquivo estático, sem otimização do Next (SVG); o nome vem no alt */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/marca/logo-cor.svg" alt="NutriDeby" width={640} height={120} className="h-auto w-56 max-w-full" data-logo-nutridebby="completa" />
      <h1 className="text-2xl font-semibold">Entrar</h1>
      <Suspense><Form /></Suspense>
      <nav aria-label="Textos legais" className="flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-sm">
        <a href="/privacidade" className="inline-flex min-h-11 items-center underline">Política de Privacidade</a>
        <a href="/termos" className="inline-flex min-h-11 items-center underline">Termos de Uso</a>
      </nav>
    </main>
  );
}
