import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecursoBloqueado } from './recurso-bloqueado';

describe('RecursoBloqueado', () => {
  it('diz o recurso, o plano que o inclui e o plano atual, com o link para o plano do consultório', () => {
    const h = renderToStaticMarkup(<RecursoBloqueado recurso="site_profissional" planoAtual="essencial" />);
    expect(h).toContain('Site profissional');
    expect(h).toContain('Este recurso faz parte do plano Consultório. O plano do seu consultório é o Essencial.');
    expect(h).toMatch(/<a[^>]*href="\/painel\/configuracoes\/plano"[^>]*>Ver o plano do consultório<\/a>/);
  });
  it('recurso do Completo e consultório sem plano efetivo', () => {
    const h = renderToStaticMarkup(<RecursoBloqueado recurso="recepcao" planoAtual={null} />);
    expect(h).toContain('Acesso da recepção');
    expect(h).toContain('Este recurso faz parte do plano Consultório Completo.');
    expect(h).not.toContain('O plano do seu consultório é o');
  });
});
