/**
 * Plano 21 (spec §7, RNF-334): uma região viva pequena por resultado da prévia (IMC, % de gordura, classificação, RCQ…),
 * sempre montada — só o texto muda, e só o da região cujo resultado mudou, sem mover o foco. O texto vem das mesmas funções
 * puras que o servidor usa.
 */
export function Previa({ id, texto }: { id?: string; texto: string | null | undefined }) {
  return (
    <p id={id} aria-live="polite" className="text-sm">
      {texto ?? ''}
    </p>
  );
}
