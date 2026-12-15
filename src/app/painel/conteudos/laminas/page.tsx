import { requireNutri } from '@/lib/tenant-session';
import { Galeria } from './galeria';

export const dynamic = 'force-dynamic';

/** Lâminas com a marca (PD-136, fase 1): a galeria dos 7 modelos prontos. Só a nutricionista (a recepção é negada). */
export default async function GaleriaDeLaminas() {
  await requireNutri('/painel/conteudos/laminas');
  return <Galeria />;
}
