import type { LinhaParaRelatorio } from '@/modules/pacientes/relatorio-composicao-regras';

let n = 0;
/** Uma avaliação de bioimpedância (o método e a fase são gravados, como no serviço novo). */
export function linha(o: Partial<LinhaParaRelatorio> & { data: string }): LinhaParaRelatorio {
  n++;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    createdAt: new Date(`2026-01-01T00:00:${String(n % 60).padStart(2, '0')}Z`),
    pesoKg: 70,
    pesoEstimado: false,
    percGordura: 30,
    circunferencias: {},
    bioimpedancia: {},
    metodoComposicao: 'bioimpedancia',
    protocolo: 'nenhum',
    fase: 'adulto',
    ...o,
  };
}
