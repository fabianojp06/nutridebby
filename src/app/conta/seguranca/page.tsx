import { BotaoSair } from '@/components/botao-sair';
import { requireUser } from '@/lib/session';
import { SECURITY_PATH } from '@/lib/session-rules';
import { MSG_RECEPCAO } from '@/modules/plataforma/equipe-textos';
import { ehTema } from '@/modules/plataforma/preferencias-tipos';
import { AjudaSeguranca } from './ajuda-seguranca';
import { Enable2fa } from './enable-2fa';
import { Aviso } from '@/components/ui/aviso';

export const dynamic = 'force-dynamic';

/**
 * Segurança (16/12/2026): a nutricionista também tem o 2FA obrigatório (session-rules.ts), com o aviso.
 * Plano 26 (RE-D45, RN-500): a recepção também — o 2FA é obrigatório para ela (RE-D20), com o aviso como o do admin; a
 * conta desativada não chega aqui (a sessão a leva a /conta/acesso-desativado).
 */
export default async function SegurancaPage() {
  const { user } = await requireUser(['admin', 'nutri', 'recepcao'], SECURITY_PATH);
  // D17: a nutricionista (e a recepção) vê o tema da conta, como no painel; o admin fica no claro, como a área do admin (sem tema)
  const tema = user.appRole === 'admin' ? 'claro' : ehTema(user.tema) ? user.tema : 'sistema';
  return (
    <div data-tema={tema} className="min-h-dvh bg-fundo font-sans text-texto">
      <main className="mx-auto max-w-lg space-y-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-titulo text-2xl font-semibold">Segurança da conta</h1>
          {/* quem cai aqui obrigado a ativar o 2FA precisa poder sair sem configurar */}
          <BotaoSair className="inline-flex min-h-11 items-center rounded-full border border-campo px-4" />
        </div>
        {/* Plano 26 (RE-D42): o guia do papel; o admin vê o da nutricionista, como antes */}
        <AjudaSeguranca papel={user.appRole === 'recepcao' ? 'recepcao' : 'nutri'} />
        {user.twoFactorEnabled ? (
          <p>A verificação em duas etapas está ativa.</p>
        ) : (
          <>
            {user.appRole === 'admin' && (
              <Aviso tipo="aviso" papel="alert">
                Para usar a administração, ative a verificação em duas etapas.
              </Aviso>
            )}
            {user.appRole === 'nutri' && (
              <Aviso tipo="aviso" papel="alert">
                Para proteger os prontuários, a verificação em duas etapas é obrigatória. Configure agora para continuar.
              </Aviso>
            )}
            {user.appRole === 'recepcao' && (
              <Aviso tipo="aviso" papel="alert">
                {MSG_RECEPCAO.doisFatoresObrigatorio}
              </Aviso>
            )}
            <Enable2fa />
          </>
        )}
      </main>
    </div>
  );
}
