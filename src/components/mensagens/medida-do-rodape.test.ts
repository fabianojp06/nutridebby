import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FOLGA_DO_RODAPE, observarRodape } from './medida-do-rodape';

/**
 * Onda final do PR 3 (revisor-interface I2): a margem de rolagem dos itens da conversa acompanha a altura real do rodapé
 * `sticky` (o erro, a faixa da dúvida, a prévia do anexo e o aviso de urgência o fazem crescer). O `ResizeObserver` no rodapé
 * grava `--rodape` no contêiner; os itens usam `scroll-mb-(--rodape)`; sem JS, a reserva generosa da classe do contêiner.
 */
function falsos(altura: { h: number }) {
  const setProperty = vi.fn();
  const removeProperty = vi.fn();
  const rodape = { getBoundingClientRect: () => ({ height: altura.h }) } as unknown as HTMLElement;
  const conteiner = { style: { setProperty, removeProperty } } as unknown as HTMLElement;
  const obs: { cb?: () => void; observado?: unknown; desligado: boolean } = { desligado: false };
  class Observador {
    constructor(cb: () => void) {
      obs.cb = cb;
    }
    observe(el: unknown) {
      obs.observado = el;
    }
    disconnect() {
      obs.desligado = true;
    }
  }
  return { rodape, conteiner, setProperty, removeProperty, obs, Observador: Observador as unknown as typeof ResizeObserver };
}

describe('observarRodape (onda final do PR 3, I2)', () => {
  it('grava a altura do rodapé (com a folga) no contêiner ao montar e a cada mudança de tamanho; ao sair, desliga e limpa', () => {
    const altura = { h: 180.4 };
    const f = falsos(altura);
    const parar = observarRodape(f.rodape, f.conteiner, f.Observador);
    expect(f.obs.observado).toBe(f.rodape);
    expect(f.setProperty).toHaveBeenLastCalledWith('--rodape', `${181 + FOLGA_DO_RODAPE}px`);
    altura.h = 320;
    f.obs.cb!();
    expect(f.setProperty).toHaveBeenLastCalledWith('--rodape', `${320 + FOLGA_DO_RODAPE}px`);
    parar();
    expect(f.obs.desligado).toBe(true);
    expect(f.removeProperty).toHaveBeenCalledWith('--rodape');
  });

  it('os itens da conversa (painel e app) e o socorro usam a variável, não a margem fixa', () => {
    for (const arq of ['src/app/painel/mensagens/[patientId]/lista-de-mensagens.tsx', 'src/app/p/(portal)/mensagens/lista.tsx', 'src/app/p/(portal)/mensagens/socorro.tsx']) {
      const f = readFileSync(arq, 'utf8');
      expect(f, arq).toContain('scroll-mb-(--rodape)');
      expect(f, arq).not.toMatch(/scroll-mb-\d/);
    }
  });

  it('as duas conversas medem o rodapé e o contêiner tem a reserva sem JS', () => {
    for (const arq of ['src/app/painel/mensagens/[patientId]/page.tsx', 'src/app/p/(portal)/mensagens/page.tsx']) {
      const f = readFileSync(arq, 'utf8');
      expect(f, arq).toMatch(/<main className="[^"]*\[--rodape:24rem\][^"]*">[\s\S]*id="rodape-da-conversa"/);
      expect(f, arq).toMatch(/id="rodape-da-conversa"[^>]*>\s*<MedidaDoRodape \/>/);
    }
  });
});
