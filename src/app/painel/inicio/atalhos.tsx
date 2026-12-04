import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import { LINK_PILULA } from './comum';

export function CartaoAtalhos() {
  return (
    <Cartao id="atalhos" titulo={MSG_INICIO_CARTOES.atalhos} className="border-transparent! bg-botao! text-botao-texto! [--nd-foco:var(--nd-botao-texto)]">
        <ul className="flex flex-wrap gap-2" data-guia="atalhos">
          <li><Link href="/painel/pacientes/novo" className={LINK_PILULA}>Novo paciente</Link></li>
          <li><Link href="/painel/agenda/nova" className={LINK_PILULA}>Agendar</Link></li>
          <li><Link href="/painel/conteudos/novo?tipo=video" className={LINK_PILULA}>Novo conteúdo</Link></li>
        </ul>
      </Cartao>
  );
}
