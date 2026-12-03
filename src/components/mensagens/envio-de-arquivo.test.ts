import { describe, expect, it, vi } from 'vitest';
import { ANEXO_MAX_BYTES } from '@/modules/mensagens/constantes';
import { arquivoDoFormulario, enviarArquivo, revalidarSemDerrubar } from './envio-de-arquivo';

describe('revalidarSemDerrubar (onda final do PR 3, revisor-interface M1)', () => {
  it('a falha da revalidação depois do upload que deu certo não vira falha do envio (resolve sem lançar)', async () => {
    const caiu = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(revalidarSemDerrubar(caiu)).resolves.toBeUndefined();
    expect(caiu).toHaveBeenCalledOnce();
  });
  it('aguarda a revalidação que deu certo', async () => {
    let feita = false;
    await revalidarSemDerrubar(async () => {
      await Promise.resolve();
      feita = true;
    });
    expect(feita).toBe(true);
  });
  it('o painel e o app usam o helper depois do upload (nunca a Server Action solta, que derrubaria o envio)', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['src/app/painel/mensagens/[patientId]/campo.tsx', 'src/app/p/(portal)/mensagens/conversa-portal.tsx']) {
      const fonte = readFileSync(f, 'utf8');
      expect(fonte, f).toMatch(/await revalidarSemDerrubar\(revalidarConversaAction\)/);
      expect(fonte, f).not.toMatch(/await revalidarConversaAction\(\)/);
    }
  });
});

/**
 * Rodada da T8a (I2, I5, M2) — o envio com arquivo pelo script, comum ao painel (anexo) e ao app (foto): o tamanho conferido
 * no aparelho antes de subir 10 MB, o 413 sem JSON, a lista fechada de erros e o arquivo escolhido antes da hidratação.
 */
const TEXTOS = { tamanho: 'O arquivo passa de 10 MB.', falha: 'Não foi possível enviar. Tente de novo.' };
const PERMITIDOS = ['Formato de arquivo não permitido.', 'O arquivo passa de 10 MB.'];
const arquivo = (bytes: number, nome = 'a.pdf') => new File([new Uint8Array(bytes)], nome, { type: 'application/pdf' });
const base = { url: '/api/x', campo: 'arquivo', texto: 'Oi', permitidos: PERMITIDOS, textos: TEXTOS };

describe('enviarArquivo (rodada da T8a)', () => {
  it('I2: acima de 10 MB → o erro de tamanho sem `fetch` (o texto fica com quem chamou)', async () => {
    const buscar = vi.fn();
    expect(await enviarArquivo({ ...base, arquivo: arquivo(ANEXO_MAX_BYTES + 1), buscar })).toEqual({ ok: false, erro: TEXTOS.tamanho, textoFixo: null });
    expect(buscar).not.toHaveBeenCalled();
  });

  it('I2: 413 sem corpo JSON (o proxy cortou) → o mesmo texto de tamanho', async () => {
    const buscar = vi.fn(async () => new Response('<html>Request Entity Too Large</html>', { status: 413 }));
    expect(await enviarArquivo({ ...base, arquivo: arquivo(10), buscar })).toEqual({ ok: false, erro: TEXTOS.tamanho, textoFixo: null });
  });

  it('M2: o `erro` da rota só aparece se estiver na lista fechada; fora dela, o genérico; o `textoFixo` vem junto', async () => {
    const fora = vi.fn(async () => Response.json({ erro: '<b>qualquer coisa</b>' }, { status: 400 }));
    expect(await enviarArquivo({ ...base, arquivo: arquivo(10), buscar: fora })).toEqual({ ok: false, erro: TEXTOS.falha, textoFixo: null });
    const dentro = vi.fn(async () => Response.json({ erro: PERMITIDOS[0], textoFixo: 'sintoma_agudo' }, { status: 415 }));
    expect(await enviarArquivo({ ...base, arquivo: arquivo(10), buscar: dentro })).toEqual({ ok: false, erro: PERMITIDOS[0], textoFixo: 'sintoma_agudo' });
  });

  it('gravou → ok com o `textoFixo`; o corpo leva texto, arquivo e js=1, e a URL `?js=1`', async () => {
    const buscar = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({ ok: true, id: 'x', textoFixo: null }));
    expect(await enviarArquivo({ ...base, arquivo: arquivo(10), buscar })).toEqual({ ok: true, textoFixo: null });
    const [url, init] = buscar.mock.calls[0];
    expect(url).toBe('/api/x?js=1');
    const corpo = init!.body as FormData;
    expect([corpo.get('texto'), corpo.get('js'), (corpo.get('arquivo') as File).name]).toEqual(['Oi', '1', 'a.pdf']);
  });

  it('a rede caída rejeita (quem chama embrulha em seguraFalhaDeRede)', async () => {
    const buscar = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(enviarArquivo({ ...base, arquivo: arquivo(10), buscar })).rejects.toThrow('Failed to fetch');
  });
});

describe('arquivoDoFormulario (rodada da T8a, I5: escolhido antes da hidratação)', () => {
  it('o File do campo com conteúdo; vazio, texto ou ausente → null', () => {
    const f = new FormData();
    expect(arquivoDoFormulario(f, 'arquivo')).toBeNull();
    f.set('arquivo', new File([], ''));
    expect(arquivoDoFormulario(f, 'arquivo')).toBeNull();
    f.set('arquivo', 'texto');
    expect(arquivoDoFormulario(f, 'arquivo')).toBeNull();
    const a = arquivo(5);
    f.set('arquivo', a);
    expect(arquivoDoFormulario(f, 'arquivo')?.name).toBe('a.pdf');
  });
});
