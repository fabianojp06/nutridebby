import { describe, expect, it } from 'vitest';
import { ABAS_DO_ADMIN, abaAtual } from './navegacao';

describe('abas do admin (P16-17)', () => {
  it('"Contas" na lista e nas páginas de conta; "Servidor" e "Segurança" e "Biblioteca" nas próprias páginas', () => {
    expect(abaAtual('/admin')).toBe('/admin');
    expect(abaAtual('/admin/contas/nova')).toBe('/admin');
    expect(abaAtual('/admin/contas/7d1f0e9a-0000-4000-8000-000000000000')).toBe('/admin');
    expect(abaAtual('/admin/servidor')).toBe('/admin/servidor');
    expect(abaAtual('/admin/seguranca')).toBe('/admin/seguranca');
    expect(abaAtual('/admin/biblioteca')).toBe('/admin/biblioteca');
    expect(ABAS_DO_ADMIN.map((a) => a.rotulo)).toEqual(['Contas', 'Servidor', 'Segurança', 'Biblioteca']);
    expect(abaAtual('/admin/servidores')).toBeNull();
    expect(abaAtual('/painel')).toBeNull();
  });
});
