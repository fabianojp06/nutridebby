import { Cartao } from '@/components/ui/cartao';
import { requireUser } from '@/lib/session';
import { totaisDaBiblioteca } from '@/modules/biblioteca/totais';

export const dynamic = 'force-dynamic';

/** BB-12: quantas vezes cada plano da Biblioteca NutriDeby foi usado, em todo o período. Só totais por plano. */
export default async function BibliotecaDoAdminPage() {
  await requireUser(['admin'], '/admin/biblioteca');
  const planos = await totaisDaBiblioteca();
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-6">
      <h1 className="font-titulo text-2xl font-semibold">Biblioteca NutriDeby</h1>
      <Cartao id="usos-da-biblioteca" titulo="Usos por plano" className="max-w-3xl">
        {planos.length === 0 ? (
          <p role="status">Nenhum plano na biblioteca.</p>
        ) : (
          <ul className="divide-y divide-linha">
            {planos.map((p) => (
              <li key={p.codigo} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                <div className="min-w-0 flex-1 basis-60 break-words">
                  <h3 className="font-semibold">{p.titulo}</h3>
                  <p className="text-sm text-suave">{`${p.energiaKcal} kcal · ${p.codigo}${p.retirado ? ' · Retirado' : ''}`}</p>
                </div>
                <dl className="flex gap-4 text-sm">
                  <div className="flex gap-1">
                    <dt>Em pacientes</dt> <dd className="font-medium">{p.paciente}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt>Em modelos</dt> <dd className="font-medium">{p.modelo}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </main>
  );
}
