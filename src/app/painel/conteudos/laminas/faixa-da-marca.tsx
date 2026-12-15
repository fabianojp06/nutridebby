import { contraste } from '@/lib/tema/contraste';
import { COR_PADRAO } from '@/modules/plataforma/marca-constantes';
import { MSG_LAMINA } from '@/modules/conteudo/lamina-modelos';

/**
 * A prévia da faixa do cabeçalho da lâmina: a cor do consultório com o texto branco ou escuro pela luminância (a mesma
 * conta do PDF). A cor é do DOCUMENTO (estilo inline, como no PDF), não do tema do app.
 */
export function FaixaDaMarca({ nome, nutricionista, crn, cor, temLogo }: { nome: string; nutricionista: string | null; crn: string | null; cor: string | null; temLogo: boolean }) {
  const fundo = cor && /^#[0-9a-fA-F]{6}$/.test(cor) ? cor : COR_PADRAO;
  const texto = contraste(fundo, '#ffffff') >= contraste(fundo, '#1b2420') ? '#ffffff' : '#1b2420';
  const profissional = [nutricionista, crn].filter(Boolean).join(' · ');
  return (
    <section aria-labelledby="lamina-marca" className="space-y-2">
      <h2 id="lamina-marca" className="font-semibold">
        Cabeçalho da lâmina
      </h2>
      <div className="max-w-xl rounded-xl px-4 py-3" style={{ backgroundColor: fundo, color: texto }}>
        <p className="font-semibold">{nome}</p>
        {profissional ? <p className="text-sm">{profissional}</p> : null}
      </div>
      <p className="text-sm text-suave">{`${temLogo ? 'Com o logo do consultório.' : 'Sem logo: sai a sigla do consultório.'} ${MSG_LAMINA.marcaAjuda}`}</p>
    </section>
  );
}
