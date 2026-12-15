import type { Metadata } from 'next';
import { PaginaLegalView } from '@/components/pagina-legal';
import { POLITICA_DE_PRIVACIDADE } from '@/modules/plataforma/textos-publicos';

export const metadata: Metadata = {
  title: POLITICA_DE_PRIVACIDADE.titulo,
  description: 'Como o NutriDebby trata dados pessoais, inclusive os dados do Google Agenda.',
};

/** A Política de Privacidade pública, sem login: o endereço que o Google pede na tela de permissão do app (Google Agenda). */
export default function PrivacidadePage() {
  return (
    <PaginaLegalView
      pagina={POLITICA_DE_PRIVACIDADE}
      relacionados={[
        { href: '/termos', rotulo: 'Termos de Uso' },
        { href: '/entrar', rotulo: 'Entrar no NutriDebby' },
      ]}
    />
  );
}
