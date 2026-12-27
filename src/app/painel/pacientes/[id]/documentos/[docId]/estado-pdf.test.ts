import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
vi.mock('./acompanhar-estado-pdf', () => ({ acompanharEstadoPdf: () => () => undefined }));

const { EstadoPdf } = await import('./estado-pdf');

describe('EstadoPdf: indicador de espera', () => {
  it('mostra o arco antes do texto, dentro do único role=status', () => {
    const h = renderToStaticMarkup(createElement(EstadoPdf, { docId: 'd1' }));
    expect(h).toMatch(/<p role="status"[^>]*><svg aria-hidden="true"[\s\S]*?<\/svg>Preparando o PDF…<\/p>/);
    expect((h.match(/role="status"/g) ?? []).length).toBe(1);
    expect(renderToStaticMarkup(createElement(EstadoPdf, { docId: 'd1', esperando: 'digitalizacao' }))).toContain('Montando o PDF digitalizado…');
  });
});
