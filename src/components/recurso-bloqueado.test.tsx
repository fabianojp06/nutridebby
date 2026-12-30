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
  it('o nível do título acompanha a página (h1 quando o convite ocupa a tela) e o id é do recurso', () => {
    expect(renderToStaticMarkup(<RecursoBloqueado recurso="site_profissional" planoAtual="essencial" />)).toMatch(/<h2 id="recurso-bloqueado-site_profissional"/);
    expect(renderToStaticMarkup(<RecursoBloqueado recurso="site_profissional" planoAtual="essencial" nivel={1} />)).toMatch(/<h1 id="recurso-bloqueado-site_profissional"[^>]*tabindex="-1"/i);
    expect(renderToStaticMarkup(<RecursoBloqueado recurso="ia_nutri_paciente" planoAtual="essencial" nivel={3} />)).toMatch(/<h3 id="recurso-bloqueado-ia_nutri_paciente"/);
  });
  it('recurso do Completo e consultório sem plano efetivo', () => {
    const h = renderToStaticMarkup(<RecursoBloqueado recurso="recepcao" planoAtual={null} />);
    expect(h).toContain('Acesso da recepção');
    expect(h).toContain('Este recurso faz parte do plano Consultório Completo.');
    expect(h).not.toContain('O plano do seu consultório é o');
  });
});
