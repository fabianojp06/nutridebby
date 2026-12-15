import type { Metadata } from 'next';
import { PaginaLegalView } from '@/components/pagina-legal';
import { TERMOS_DE_USO } from '@/modules/plataforma/textos-publicos';

export const metadata: Metadata = {
  title: TERMOS_DE_USO.titulo,
  description: 'As regras de uso do NutriDebby, plataforma de gestão de consultórios de nutrição.',
};

/** Os Termos de Uso públicos, sem login (`/termos/sigilo-equipe` é a cópia do termo da recepção). */
export default function TermosPage() {
  return (
    <PaginaLegalView
      pagina={TERMOS_DE_USO}
      relacionados={[
        { href: '/privacidade', rotulo: 'Política de Privacidade' },
        { href: '/termos/sigilo-equipe', rotulo: 'Termo de confidencialidade da equipe' },
        { href: '/entrar', rotulo: 'Entrar no NutriDebby' },
      ]}
    />
  );
}
