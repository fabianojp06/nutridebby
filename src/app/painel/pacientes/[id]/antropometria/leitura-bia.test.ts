import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RESPOSTA_SANDBOX_BIA } from '@/modules/ia/provedor-sandbox';
import { validarRespostaBia } from '@/modules/ia/bioimpedancia/resposta';
import type { IaNaLeituraBia } from '@/modules/ia/bioimpedancia/estado';
import { MSG_FALHA_BIA, MSG_IA } from '@/modules/ia/constantes';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { LeituraBia, type LeituraBiaHook } from './leitura-bia';
import { idDoNome, nomeNoFormulario, textoDoValor } from './leitura-bia-campos';

// Plano 21B (T8, §7.1 a §7.3): o painel por situação da tarefa, sem DOM (o repo não tem @testing-library: foco, polling e
// prévia ficam no E2E). O `b` é um retrato do estado; o que se confere é o que está no HTML.
vi.mock('./actions', () => ({}));

const sugestao = () => {
  const v = validarRespostaBia(JSON.parse(JSON.stringify(RESPOSTA_SANDBOX_BIA)), { hoje: '2026-12-06' });
  if (!v.ok) throw new Error('sandbox inválido');
  return v.resultado;
};
const nome = 'Ana Souza';
function hook(estado: IaNaLeituraBia, o: Partial<LeituraBiaHook> = {}): LeituraBiaHook {
  const base = {
    patientId: 'p1', nomePaciente: nome, estado, pesoAtual: 80 as number | null, pendente: estado.tipo === 'pendente' ? estado.pendente : null, tarefa: null, arquivo: null, previaUrl: null, enviando: false, ocupado: false, acaoEmCurso: '',
    status: '', alerta: '', erroDoArquivo: '', demorando: false, leitura: null, marcadas: {}, iaCampos: [], anexarMesmoAssim: false, mostrarRelatorio: true,
    comando: { n: 0, preencher: {}, limpar: [] }, marcarStatus: () => undefined, marcarTitulo: () => undefined, importacaoId: null,
    escolherArquivo: () => undefined, enviar: async () => undefined, retomar: () => undefined, verValores: () => undefined, alternarMarca: () => undefined, preencher: () => undefined,
    descartar: () => undefined, remover: () => undefined, lerDeNovo: () => undefined, editado: () => undefined, zerarTudo: () => undefined, aposRecusaDoSalvar: () => undefined,
    aoSairDaBioimpedancia: () => undefined, setAnexarMesmoAssim: () => undefined, setMostrarRelatorio: () => undefined,
  };
  return { ...base, ...o } as unknown as LeituraBiaHook;
}
// o HTML escapa & < > "; os textos da spec são comparados já escapados
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const html = (b: LeituraBiaHook, visivel = true) => renderToStaticMarkup(createElement(LeituraBia, { b, visivel }));
const ENVIO: IaNaLeituraBia = { tipo: 'envio', avisoDaCota: null };
const tarefa = (status: string, erro: string | null = null, comRelatorio = true) => ({ id: 't1', status, erro, comRelatorio }) as never;
const botoes = (h: string) => [...h.matchAll(/<button[^>]*>/g)].map((m) => m[0]);

describe('o contrato do painel dentro do formulário (RN-669)', () => {
  const estados: [string, LeituraBiaHook][] = [
    ['envio', hook(ENVIO)],
    ['envio com o arquivo escolhido', hook(ENVIO, { arquivo: new File(['x'], 'a.pdf', { type: 'application/pdf' }) })],
    ['lendo', hook(ENVIO, { tarefa: tarefa('processando') })],
    ['pronta', hook(ENVIO, { tarefa: tarefa('pronta') })],
    ['conferência aberta', hook(ENVIO, { tarefa: tarefa('pronta'), leitura: { tarefaId: 't1', resultado: sugestao(), formato: 'pdf', urlImagem: null, expiraEm: new Date() } })],
    ['falha repetível', hook(ENVIO, { tarefa: tarefa('falhou', 'provedor_indisponivel') })],
    ['falha de arquivo', hook(ENVIO, { tarefa: tarefa('falhou', 'documento_nao_reconhecido') })],
    ['descartada', hook(ENVIO, { tarefa: tarefa('descartada') })],
    ['pendente (retomar)', hook({ tipo: 'pendente', pendente: { tarefaId: 't1', criadoEm: '20/11/2026', status: 'falhou', motivo: 'recusa' } })],
  ];
  it.each(estados)('%s: todo botão é type="button"; arquivo e caixas sem name; nenhum <form> aninhado', (_n, b) => {
    const h = html(b);
    for (const x of botoes(h)) expect(x, x).toContain('type="button"');
    for (const x of [...h.matchAll(/<input[^>]*>/g)].map((m) => m[0])) expect(x, x).not.toMatch(/\sname=/);
    expect(h).not.toContain('<form');
  });
});

describe('o painel por estado e por situação da tarefa', () => {
  it('a função desligada ou o consultório sem IA: nada na tela; aviso do estado: só o texto', () => {
    expect(html(hook({ tipo: 'nada' }))).toBe('');
    const aviso = html(hook({ tipo: 'aviso', texto: MSG_LEITURA_BIA.semUsoBia }));
    expect(aviso).toContain(esc(MSG_LEITURA_BIA.semUsoBia));
    expect(aviso).not.toContain('type="file"');
    expect(aviso).not.toContain(MSG_LEITURA_BIA.enviar);
    const comLink = html(hook({ tipo: 'aviso', texto: MSG_LEITURA_BIA.aditivoBia, linkConfiguracoes: true }));
    expect(comLink).toContain(esc(MSG_LEITURA_BIA.abrirConfiguracoesIa));
  });
  it('envio: título h4 na section nomeada, explicação, campo com ajuda, aviso do que vai impresso e o botão; com outro método, hidden', () => {
    const h = html(hook(ENVIO));
    expect(h).toMatch(/<section aria-labelledby="leitura-bia-titulo"[^>]*>/);
    expect(h).toMatch(/<h4 id="leitura-bia-titulo"[^>]*>Ler o relatório da balança com IA<\/h4>/);
    for (const t of [MSG_LEITURA_BIA.explicacao, MSG_LEITURA_BIA.campoArquivo, MSG_LEITURA_BIA.ajudaArquivo, MSG_LEITURA_BIA.avisoEnvio, MSG_LEITURA_BIA.enviar]) expect(h).toContain(esc(t));
    expect(html(hook(ENVIO), false)).toMatch(/<section[^>]*\shidden=""/);
    expect(h).not.toMatch(/<section[^>]*\shidden/);
  });
  it('cota a 80%: o aviso fica acima do botão', () => {
    expect(html(hook({ tipo: 'envio', avisoDaCota: MSG_IA.aviso80 }))).toContain(MSG_IA.aviso80);
  });
  it('as regiões de status e de alerta ficam SEMPRE montadas (só o texto muda) e o status recebe foco (tabIndex -1)', () => {
    const vazio = html(hook(ENVIO));
    expect(vazio).toMatch(/<p role="status"[^>]*tabindex="-1"[^>]*><\/p>/);
    expect(vazio).toMatch(/<div role="alert"[^>]*><\/div>/);
    const cheio = html(hook(ENVIO, { status: MSG_LEITURA_BIA.lendo, alerta: 'erro x', tarefa: tarefa('processando') }));
    expect(cheio).toContain(MSG_LEITURA_BIA.lendo);
    expect(cheio).toMatch(/<div role="alert"[^>]*><p>erro x<\/p><\/div>/);
  });
  it('arquivo imagem: prévia com blob e alt; PDF: "PDF escolhido · tamanho"; os dois com "Confira se este é o relatório de {nome}."', () => {
    const img = html(hook(ENVIO, { arquivo: new File(['x'], 'a.jpg', { type: 'image/jpeg' }), previaUrl: 'blob:http://x/1' }));
    expect(img).toContain('src="blob:http://x/1"');
    expect(img).toContain(`alt="${MSG_LEITURA_BIA.altPrevia}"`);
    expect(img).toContain(MSG_LEITURA_BIA.confiraPaciente(nome));
    const pdf = html(hook(ENVIO, { arquivo: new File([new Uint8Array(400_000)], 'a.pdf', { type: 'application/pdf' }) }));
    expect(pdf).toContain('PDF escolhido · 0,4 MB');
    expect(pdf).toContain(MSG_LEITURA_BIA.confiraPaciente(nome));
    expect(html(hook(ENVIO))).not.toContain('Confira se este');
  });
  it('lendo: o texto, sem o botão de enviar; "demorando" só depois de 2 minutos', () => {
    const h = html(hook(ENVIO, { tarefa: tarefa('na_fila'), status: MSG_LEITURA_BIA.lendo }));
    expect(h).toContain(MSG_LEITURA_BIA.lendo);
    expect(h).not.toContain(MSG_LEITURA_BIA.enviar);
    expect(h).not.toContain(MSG_LEITURA_BIA.demorando);
    expect(html(hook(ENVIO, { tarefa: tarefa('processando'), demorando: true }))).toContain(MSG_LEITURA_BIA.demorando);
  });
  it('pronta: "Ver valores lidos" e "Remover o relatório"', () => {
    const h = html(hook(ENVIO, { tarefa: tarefa('pronta') }));
    expect(h).toContain(MSG_LEITURA_BIA.verValores);
    expect(h).toContain(MSG_LEITURA_BIA.remover);
  });
  it('falha por provedor: "Tentar de novo"; por recusa: só "Remover"; arquivo que não é relatório: a caixa "Anexar este arquivo" (desmarcada)', () => {
    const fora = html(hook(ENVIO, { tarefa: tarefa('falhou', 'provedor_indisponivel'), alerta: MSG_FALHA_BIA.provedor_indisponivel }));
    expect(fora).toContain(MSG_LEITURA_BIA.tentarDeNovo);
    expect(fora).toContain(MSG_LEITURA_BIA.remover);
    const recusa = html(hook(ENVIO, { tarefa: tarefa('falhou', 'recusa') }));
    expect(recusa).not.toContain(MSG_LEITURA_BIA.tentarDeNovo);
    expect(recusa).toContain(MSG_LEITURA_BIA.remover);
    const doc = html(hook(ENVIO, { tarefa: tarefa('falhou', 'documento_nao_reconhecido') }));
    expect(doc).toContain(MSG_LEITURA_BIA.anexarMesmoAssim);
    expect(doc).toMatch(/<input type="checkbox"[^>]*>/);
    expect(doc).not.toMatch(/<input type="checkbox"[^>]*checked/);
  });
  it('descartada e expirada com o relatório: "Ler de novo com IA" e "Remover o relatório"; o relatório será anexado ao salvar', () => {
    for (const status of ['descartada', 'expirada']) {
      const h = html(hook(ENVIO, { tarefa: tarefa(status) }));
      expect(h, status).toContain(MSG_LEITURA_BIA.lerDeNovo);
      expect(h, status).toContain(MSG_LEITURA_BIA.remover);
      expect(h, status).toContain(esc(MSG_LEITURA_BIA.anexoAoSalvar));
    }
  });
  it('situação final SEM o relatório (outra aba salvou ou removeu): relatorioIndisponivelPainel, sem "Ler de novo" nem "Remover"', () => {
    for (const status of ['descartada', 'cancelada', 'falhou']) {
      const h = html(hook(ENVIO, { tarefa: tarefa(status, status === 'falhou' ? 'provedor_indisponivel' : null, false) }));
      expect(h, status).toContain(MSG_LEITURA_BIA.relatorioIndisponivelPainel);
      expect(h, status).not.toContain(MSG_LEITURA_BIA.lerDeNovo);
      expect(h, status).not.toContain(MSG_LEITURA_BIA.remover);
    }
  });
  it('relatório pendente: a linha com a situação, "Retomar" e "Remover o relatório"', () => {
    const h = html(hook({ tipo: 'pendente', pendente: { tarefaId: 't1', criadoEm: '20/11/2026', status: 'pronta', motivo: null } }));
    expect(h).toContain('Há um relatório importado em 20/11/2026. Valores lidos aguardando conferência.');
    expect(h).toContain(MSG_LEITURA_BIA.retomar);
    expect(h).toContain(MSG_LEITURA_BIA.remover);
    expect(h).not.toContain('type="file"');
  });
});

describe('a conferência (US-641)', () => {
  const aberta = (o: Partial<LeituraBiaHook> = {}) => hook(ENVIO, { tarefa: tarefa('pronta'), leitura: { tarefaId: 't1', resultado: sugestao(), formato: 'pdf', urlImagem: null, expiraEm: new Date() }, ...o });
  it('faixa de IA, título com tabIndex -1, tabela com caption e th scope, uma linha por campo, nota do que não é lido; PDF: link para a rota', () => {
    const h = html(aberta());
    expect(h).toContain(esc(MSG_LEITURA_BIA.faixa));
    expect(h).toMatch(/<h5[^>]*tabindex="-1"[^>]*>Valores lidos do relatório<\/h5>/);
    expect(h).toContain('<caption class="sr-only">Valores lidos do relatório</caption>');
    expect([...h.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map((m) => m[1])).toEqual([...MSG_LEITURA_BIA.colunas]);
    expect(h).toContain('role="region"');
    expect(h).toContain(esc(MSG_LEITURA_BIA.naoLido));
    expect(h).toContain('rel="noopener"');
    expect(h).toContain('target="_blank"');
    expect(h).toContain('/api/painel/pacientes/p1/avaliacoes/importacoes/t1/relatorio');
    expect(h).not.toContain('<img');
    expect(h).toContain(MSG_LEITURA_BIA.abrirRelatorioOutraAba);
  });
  it('a linha ambígua é bloqueada sem caixa, com o motivo; a não encontrada diz "Não encontrado no relatório"', () => {
    const h = html(aberta());
    expect(h).toContain(MSG_LEITURA_BIA.ambiguo); // o peso residual "1.234"
    expect(h).toContain(MSG_LEITURA_BIA.naoEncontrado);
    expect(h).toContain('Usar % de gordura');
    expect(h).not.toContain('Usar Peso residual');
  });
  it('equipamento, peso e data lidos com as três caixas; o peso lido não vai para a tabela', () => {
    const h = html(aberta());
    expect(h).toContain(MSG_LEITURA_BIA.equipamentoLido('Balança fictícia B-100'));
    expect(h).toContain(MSG_LEITURA_BIA.usarEquipamento);
    expect(h).toContain(MSG_LEITURA_BIA.pesoLido('81,2'));
    expect(h).toContain(MSG_LEITURA_BIA.usarPeso);
    expect(h).toContain(MSG_LEITURA_BIA.dataLida('28/08/2026'));
    expect(h).toContain(MSG_LEITURA_BIA.usarData);
    expect(h).not.toContain('<th scope="row" class="px-2 py-1 font-normal max-md:block">Peso</th>');
  });
  it('as caixas começam desmarcadas e a massa acima do peso do formulário avisa', () => {
    const h = html(aberta({ pesoAtual: 50 }));
    expect(h).not.toMatch(/<input type="checkbox"[^>]*checked/);
    expect(h).toContain(MSG_LEITURA_BIA.massaAcimaDoPeso);
    expect(html(aberta({ pesoAtual: 100 }))).not.toContain(MSG_LEITURA_BIA.massaAcimaDoPeso);
  });
  it('imagem: <img> com a URL assinada, alt e "Mostrar o relatório"; botões "Preencher", "Descartar" e "Remover"', () => {
    const h = html(aberta({ leitura: { tarefaId: 't1', resultado: sugestao(), formato: 'png', urlImagem: '/arquivos/x?assinatura=1', expiraEm: new Date() } }));
    expect(h).toContain('src="/arquivos/x?assinatura=1"');
    expect(h).toContain(`alt="${MSG_LEITURA_BIA.altRelatorio}"`);
    expect(h).toContain(MSG_LEITURA_BIA.mostrarRelatorio);
    for (const t of [MSG_LEITURA_BIA.preencher, MSG_LEITURA_BIA.descartar, MSG_LEITURA_BIA.remover, MSG_LEITURA_BIA.anexoAoSalvar]) expect(h).toContain(esc(t));
  });
});

describe('o ponte entre o id da IA e o campo do formulário', () => {
  it('peso_kg ↔ pesoKg, o resto bia_<id>; jejum nunca; o número entra com vírgula', () => {
    expect(nomeNoFormulario('peso_kg')).toBe('pesoKg');
    expect(nomeNoFormulario('perc_gordura')).toBe('bia_perc_gordura');
    expect(idDoNome('pesoKg')).toBe('peso_kg');
    expect(idDoNome('bia_agua_kg')).toBe('agua_kg');
    expect(idDoNome('bia_jejum')).toBeNull();
    expect(idDoNome('alturaCm')).toBeNull();
    expect(textoDoValor('perc_gordura', 24.4)).toBe('24,4');
    expect(textoDoValor('gordura_visceral_nivel', 7)).toBe('7');
  });
});

describe('indicadores de espera (arco + texto) nos botões do painel', () => {
  const ARCO = '<svg aria-hidden="true"';
  it('enviando: o botão Enviar mostra o arco e "Enviando o relatório…", desligado e ocupado', () => {
    const h = html(hook(ENVIO, { enviando: true }));
    const b = botoes(h).find((x) => x.includes('aria-busy'));
    expect(b).toContain('disabled=""');
    expect(h).toContain(`${ARCO}`);
    expect(h).toContain(`${esc(MSG_LEITURA_BIA.enviando)}</button>`);
  });
  it('parado: sem arco nem aria-busy', () => {
    const h = html(hook(ENVIO));
    expect(h).not.toContain('<svg');
    expect(h).not.toContain('aria-busy');
  });
  it('lendo: o texto leva o arco', () => {
    expect(html(hook(ENVIO, { tarefa: tarefa('processando') }))).toMatch(/<p class="flex items-center gap-2 text-sm"><svg aria-hidden="true"[\s\S]*?<\/svg>Lendo o relatório/);
  });
  it('pronta com "Ver valores lidos" em curso: arco e "Abrindo…" no botão que disparou; os outros ficam desligados sem arco', () => {
    const h = html(hook(ENVIO, { tarefa: tarefa('pronta'), ocupado: true, acaoEmCurso: 'verValores' }));
    expect(h).toMatch(/aria-busy="true"[^>]*><svg aria-hidden="true"[\s\S]*?<\/svg>Abrindo…<\/button>/);
    for (const x of botoes(h)) expect(x, x).toContain('disabled=""');
    expect(h.match(/<svg/g)?.length).toBe(1);
  });
  it('pendente com "Retomar" em curso: "Retomando…"; ler de novo: "Lendo de novo…"', () => {
    const p = { tipo: 'pendente', pendente: { tarefaId: 't1', criadoEm: '20/11/2026', status: 'falhou', motivo: 'recusa' } } as const;
    expect(html(hook(p, { ocupado: true, acaoEmCurso: 'retomar' }))).toContain('Retomando…</button>');
    const d = html(hook(ENVIO, { tarefa: tarefa('descartada'), ocupado: true, acaoEmCurso: 'lerDeNovo' }));
    expect(d).toContain('Lendo de novo…</button>');
  });
});
