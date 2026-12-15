import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { paginasDoPdf, textoDoPdf, textosPorPagina } from '../../../test/pdf';
import { frase, laminaDe, larga, marcaDeTeste, valoresNoLimite } from '../../../test/laminas';
import { contraste } from '@/lib/tema/contraste';
import { MODELOS_DE_LAMINA, modeloPorId, RESSALVA_LAMINA, valoresPadrao } from './lamina-modelos';
import { inflateSync } from 'node:zlib';
import { coresDaLamina, desenharLamina, ESCALAS, iniciais, LETRA_MINIMA, paginasDoPdfGerado, renderizarLamina } from './lamina-pdf';

/** Os tamanhos de letra (operador `Tf`) de todos os content streams do PDF. */
function tamanhosDeLetra(pdf: Buffer): number[] {
  const out: number[] = [];
  for (const m of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\nendstream/g)) {
    let c: string;
    try {
      c = inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const t of c.matchAll(/([\d.]+)\s+Tf\b/g)) out.push(Number(t[1]));
  }
  return out;
}
const textos = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(textos) : v && typeof v === 'object' ? Object.values(v).flatMap(textos) : []);
/** O texto extraído do PDF sem quebras (o @react-pdf parte as linhas e hifeniza: comparar pedaços curtos). */
const plano = (pdf: Buffer) => textoDoPdf(pdf).replace(/\s+/g, ' ');

describe('PDF da lâmina com a marca (PD-136)', () => {
  it('os 7 modelos com o texto padrão: 1 folha A4 na letra cheia, marca, ressalva e textos-chave, sem NaN/undefined', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const m of MODELOS_DE_LAMINA) {
      const lamina = laminaDe(m);
      const r = await renderizarLamina({ lamina, marca: marcaDeTeste() });
      expect(r, m.id).not.toBeNull();
      expect(r!.escala, m.id).toBe(1);
      expect(paginasDoPdf(r!.pdf), m.id).toBe(1);
      const t = plano(r!.pdf);
      for (const s of ['Consultório Debby', 'Débora Silva', 'CRN-4 12345', 'Em caso de dúvida', RESSALVA_LAMINA, lamina.titulo]) expect(t, `${m.id}: ${s}`).toContain(s);
      // o primeiro pedaço de cada texto do modelo (antes de qualquer quebra de linha) está na folha
      for (const s of textos(valoresPadrao(m)).filter(Boolean)) expect(t, `${m.id}: ${s}`).toContain(s.slice(0, 12));
      expect(t).not.toMatch(/NaN|undefined|null|\?\?/);
    }
    expect(aviso).not.toHaveBeenCalled();
    aviso.mockRestore();
  });

  it('pior caso de cada modelo (todo campo no limite, texto de verdade): cabe em 1 folha, com a letra reduzida se preciso, sem encostar no rodapé', async () => {
    for (const m of MODELOS_DE_LAMINA) {
      const valores = valoresNoLimite(m);
      valores.rodape = { texto: frase(200, 'Rodapezinho ') }; // um texto que se reconhece, para separar o rodapé do corpo
      const lamina = laminaDe(m, valores);
      const marca = marcaDeTeste({ nome: 'Clínica de Nutrição Esportiva e Funcional Dra. Débora Cristina', nutricionista: 'Débora Cristina Albuquerque da Silva', crn: 'CRN-4 1234567/P' });
      const r = await renderizarLamina({ lamina, marca });
      expect(r, `${m.id} não coube`).not.toBeNull();
      expect(paginasDoPdf(r!.pdf), m.id).toBe(1);
      expect(ESCALAS).toContain(r!.escala);
      const [pagina] = textosPorPagina(r!.pdf);
      for (const x of pagina) expect(x.y, `${m.id}: ${x.texto}`).toBeGreaterThan(20); // nada abaixo da margem
      for (const x of pagina) expect(x.y, `${m.id}: ${x.texto}`).toBeLessThan(842); // nem fora da folha
      const doRodape = (t: string) => /Rodapezinho|Clínica de Nutrição Esportiva|Orientações gerais|^[\s·]*(Débora|CRN|Cristina|Dra\.|Silva)/.test(t);
      const rodape = pagina.filter((x) => doRodape(x.texto) && x.y < 200); // o rodapé fica embaixo (a faixa do cabeçalho também tem o nome)
      const corpo = pagina.filter((x) => !rodape.includes(x) && x.y < 760); // abaixo da faixa do cabeçalho
      expect(rodape.length, m.id).toBeGreaterThanOrEqual(3);
      // a linha mais baixa do corpo fica acima da primeira do rodapé, com folga (a altura da letra do rodapé e o filete)
      expect(Math.min(...corpo.map((x) => x.y)) - Math.max(...rodape.map((x) => x.y)), m.id).toBeGreaterThan(14);
      // piso de legibilidade: nenhuma letra abaixo de 7 pt, nem na escala mínima (tabela e grade inclusive)
      expect(Math.min(...tamanhosDeLetra(r!.pdf)), m.id).toBeGreaterThanOrEqual(LETRA_MINIMA);
    }
  });

  it('piso de legibilidade também no pior caso de letras largas da grade (a escala desce, a letra não passa de 7 pt)', async () => {
    const m = modeloPorId('rotina-da-semana')!;
    for (const e of ESCALAS) {
      const pdf = await desenharLamina({ lamina: laminaDe(m, valoresNoLimite(m, larga)), marca: marcaDeTeste() }, e);
      expect(Math.min(...tamanhosDeLetra(pdf)), String(e)).toBeGreaterThanOrEqual(LETRA_MINIMA);
    }
  });

  it('cabeçalho: nome de consultório com 80 caracteres quebra a linha na coluna dele (não passa por baixo do ícone); sigla sem a pontuação da frente', async () => {
    const nome = 'Clínica Integrada de Nutrição Clínica, Esportiva e Funcional Dra. Débora Cristina'.slice(0, 80);
    const r = await renderizarLamina({ lamina: laminaDe(modeloPorId('hidratacao')!), marca: marcaDeTeste({ nome }) });
    const [pagina] = textosPorPagina(r!.pdf);
    const doNome = pagina.filter((x) => x.y > 780 && /Clínica|Integrada|Funcional|Débora|Cristin|Esportiva/.test(x.texto) && !x.texto.includes('CRN'));
    expect(doNome.length).toBeGreaterThanOrEqual(2); // quebrou em duas linhas
    expect(iniciais('“Clínica Bem Viver”')).toBe('CB');
    expect(iniciais('Nutri 360')).toBe('N3');
    expect(iniciais('  ')).toBe('N');
  });

  it('nunca uma 2ª folha: texto que não cabe nem na letra mínima → null (o job recusa com "não coube")', async () => {
    const m = modeloPorId('orientacao-geral')!;
    const lamina = laminaDe(m, valoresNoLimite(m, larga));
    expect(paginasDoPdfGerado(await desenharLamina({ lamina, marca: marcaDeTeste() }, ESCALAS.at(-1)!))).toBeGreaterThan(1);
    expect(await renderizarLamina({ lamina, marca: marcaDeTeste() })).toBeNull();
  });

  it('com logo: a imagem entra; sem logo: a sigla do consultório', async () => {
    const logo = await sharp({ create: { width: 200, height: 80, channels: 4, background: { r: 200, g: 30, b: 90, alpha: 1 } } }).png().toBuffer();
    const m = modeloPorId('hidratacao')!;
    const com = (await renderizarLamina({ lamina: laminaDe(m), marca: marcaDeTeste({ logo }) }))!.pdf;
    expect(com.toString('latin1')).toMatch(/\/Subtype\s*\/Image/);
    const sem = (await renderizarLamina({ lamina: laminaDe(m), marca: marcaDeTeste() }))!.pdf;
    expect(sem.toString('latin1')).not.toMatch(/\/Subtype\s*\/Image/);
    expect(plano(sem)).toContain('CD');
  });

  it('cores: texto da faixa pela luminância (branco na escura, escuro na clara); título sempre ≥ 4,5:1 sobre o branco', () => {
    const escura = coresDaLamina('#1d6b5a');
    expect(escura.sobreFaixa).toBe('#ffffff');
    expect(escura.titulo).toBe('#1d6b5a');
    const clara = coresDaLamina('#f6d55c');
    expect(clara.sobreFaixa).not.toBe('#ffffff');
    expect(contraste(clara.cor, clara.sobreFaixa)).toBeGreaterThanOrEqual(4.5);
    for (const cor of ['#f6d55c', '#ffffff', '#a0e0ff', '#ff8800', '#1d6b5a', '#000000']) {
      const c = coresDaLamina(cor);
      expect(contraste(c.titulo, '#ffffff'), cor).toBeGreaterThanOrEqual(4.5);
      expect(contraste(c.detalhe, '#ffffff'), cor).toBeGreaterThanOrEqual(3);
      expect(contraste(c.cor, c.sobreFaixa), cor).toBeGreaterThanOrEqual(4.5);
    }
    expect(coresDaLamina('azul').cor).toBe('#1d6b5a');
  });

  it('cor clara do consultório: a lâmina sai em 1 folha e legível', async () => {
    const r = await renderizarLamina({ lamina: laminaDe(modeloPorId('rotina-da-semana')!), marca: marcaDeTeste({ cor: '#f6d55c', nutricionista: null, crn: null }) });
    expect(paginasDoPdf(r!.pdf)).toBe(1);
    const t = plano(r!.pdf);
    expect(t).toContain('Seg');
    expect(t).toContain('Dom');
    expect(t).not.toContain('·  ·');
  });
});
