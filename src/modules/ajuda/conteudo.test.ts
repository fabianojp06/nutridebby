import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ID_GUIA } from '@/modules/plataforma/preferencias-tipos';
import { EQUIPE_LIGADA } from '@/modules/plataforma/equipe-textos';
import { LEITURA_BIOIMPEDANCIA, MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { GUIAS, guiaDaRota, ITEM_GUIA_LEITURA_BIA, guiasDoPapel, ID_BOAS_VINDAS, ID_TOUR_DO_INICIO, papeisDoGuia, precisaDoGuia } from './conteudo';

// code review do PR 2 do Plano 26: o valor real de EQUIPE_LIGADA, salvo quando um teste liga (`equipe.ligada`)
const equipe = vi.hoisted(() => ({ ligada: null as boolean | null }));
vi.mock('@/modules/plataforma/equipe-textos', async (orig) => {
  const real = await orig<typeof import('@/modules/plataforma/equipe-textos')>();
  return {
    ...real,
    get EQUIPE_LIGADA() {
      return equipe.ligada ?? real.EQUIPE_LIGADA;
    },
  };
});
import { MSG_RECADOS } from '@/modules/mensagens/constantes';

const TSX = ['src/app/painel', 'src/app/conta', 'src/components']
  .flatMap((p) => readdirSync(path.resolve(p), { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith('.tsx')).map((d) => path.join(d.parentPath, d.name)))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

// Rótulos que vêm de módulos (opções da agenda, filtros): citados no manual, desenhados fora do .tsx
const TSX_FORA = ['src/modules/agenda', 'src/modules/conteudo', 'src/modules/documentos', 'src/modules/ia', 'src/modules/pacientes', 'src/modules/ficha', 'src/modules/financeiro', 'src/modules/exames', 'src/modules/tarefas', 'src/modules/questionarios', 'src/modules/recordatorio', 'src/modules/metas', 'src/modules/relatorios', 'src/modules/mensagens', 'src/modules/site', 'src/modules/formularios', 'src/modules/google-agenda', 'src/modules/busca', 'src/modules/inicio']
  .flatMap((p) => readdirSync(path.resolve(p), { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith('.ts') && !d.name.endsWith('.test.ts')).map((d) => path.join(d.parentPath, d.name)))
  // Plano 16: os rótulos da resposta do diário ("Comeu como no plano") vêm de uma constante do portal (sem import de servidor)
  .concat(path.resolve('src/modules/portal/diario-constantes.ts'))
  // Plano 19: os selos ("Meu alimento", "USDA (EUA)") saem de seloDaFonte (fontes.ts), não de um literal no .tsx
  .concat(path.resolve('src/modules/alimentos/fontes.ts'))
  // Fechamento do Plano 26: o rótulo da permissão do Financeiro vem de MSG_EQUIPE (equipe-textos.ts)
  .concat(path.resolve('src/modules/plataforma/equipe-textos.ts'))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

/** Páginas sem guia, com o motivo. */
const SEM_AJUDA: Record<string, string> = {
  '/painel/dpa': 'aceite do contrato: a nutricionista ainda não usa o painel',
  '/painel/ajuda': 'é o próprio manual',
  '/conta/outro-papel': 'aviso de aparelho conectado com outro papel (P09-03): uma frase e o botão Sair, sem fluxo para ensinar',
  '/painel/relatorios/imprimir': 'Plano 26 (RN-495): página de impressão, sem menu; o guia é o dos Relatórios, de onde se chega a ela',
  '/painel/sem-permissao': 'Plano 26 (RE-D47): tela de aviso, sem tarefa — uma frase e o "Voltar ao início"',
  '/painel/contrato-pendente': 'Plano 26 (RN-501): tela de aviso, sem tarefa — a recepção espera a nutricionista aceitar o contrato',
  '/conta/acesso-desativado':
    'Plano 26 (RN-503): tela de aviso, sem tarefa — uma frase e o "Sair"; com o termo de confidencialidade pendente (code review do PR 2, RN-500), o próprio termo, a caixa e o botão',
  '/painel/agenda/imprimir': 'Plano 23 (US-406): página de impressão, sem fluxo para ensinar',
  '/painel/cadastro/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b': 'Plano 26 (RN-515): só da recepção (guia recepcao-cadastro); a nutricionista é redirecionada ao Perfil do prontuário',
  '/painel/cadastro/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b/consultas': 'Plano 26 (RN-515): como o cadastro, só da recepção (guia recepcao-cadastro)',
  '/painel/busca': 'Plano 28 (T3): resultado de busca, sem fluxo para ensinar',
  '/conta/exportacao-completa': 'Planos e Cobrança E2-06: tela do consultório em "só exportar" (fora do painel), um botão e a lista de arquivos; o guia fica para a Entrega 3, com a tela de pagamento',
  '/conta/pagamento': 'Planos e Cobrança E3-03: tela fora do painel (também em "só exportar"), um formulário curto com o texto de cada passo na própria tela; o guia das duas telas de /conta da cobrança fica para quando as trilhas da Entrega 3 (troca, renovação e histórico) estiverem na página',
};
const UUID = '0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b';
const textosDoGuia = (g: (typeof GUIAS)[number]) => [g.titulo, g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => [s.titulo, ...s.itens]), ...g.passos.flatMap((p) => [p.titulo, p.texto])];
// D18 (Plano 10A): as páginas de /conta (Segurança) também têm guia, mostrado na própria tela (fora do layout do painel)
const PAGINAS = ['painel', 'conta'].flatMap((raiz) =>
  readdirSync(path.resolve('src/app', raiz), { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && d.name === 'page.tsx')
    .map((d) => `/${raiz}/${path.relative(path.resolve('src/app', raiz), d.parentPath).split(path.sep).join('/')}`.replace(/\/$/, '').replace(/\[[^\]]+\]/g, UUID)),
);

describe('conteúdo do manual (P08-10)', () => {
  it('ids únicos e no formato do progresso; versão ≥ 1; textos curtos e não vazios', () => {
    expect(new Set(GUIAS.map((g) => g.id)).size).toBe(GUIAS.length);
    for (const g of GUIAS) {
      expect(g.id, g.id).toMatch(ID_GUIA);
      expect(g.versao).toBeGreaterThanOrEqual(1);
      expect(g.passos.length, g.id).toBeGreaterThan(0);
      for (const p of g.passos) {
        expect(p.titulo.length, `${g.id}: ${p.titulo}`).toBeGreaterThan(0);
        expect(p.texto.length, `${g.id}: ${p.titulo}`).toBeLessThanOrEqual(300);
      }
    }
    expect(GUIAS[0].id).toBe(ID_BOAS_VINDAS);
  });
  it.each(GUIAS.flatMap((g) => g.passos.filter((p) => p.alvo).map((p) => [g.id, p.alvo!])))('%s: o alvo "%s" existe como data-guia numa tela', (_g, alvo) => {
    expect(TSX).toContain(`data-guia="${alvo}"`);
  });
  it.each(PAGINAS.map((p) => [p]))('%s tem guia ou está em SEM_AJUDA', (pagina) => {
    expect(guiaDaRota(pagina) !== null || pagina in SEM_AJUDA, pagina).toBe(true);
  });
  it('todo nome de botão ou opção citado entre aspas existe numa tela (o manual não manda usar o que não existe)', () => {
    const textos = GUIAS.flatMap((g) => [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)]);
    const citados = [...new Set(textos.flatMap((t) => [...t.matchAll(/"([^"]+)"/g)].map((m) => m[1])))];
    expect(citados.length).toBeGreaterThan(0);
    expect(citados.filter((c) => !TSX.includes(c) && !TSX_FORA.includes(c))).toEqual([]);
  });
  it('guiaDaRota: o plano alimentar tem guia próprio dentro do prontuário; o Início é o de boas-vindas', () => {
    expect(guiaDaRota('/painel')?.id).toBe(ID_BOAS_VINDAS);
    expect(guiaDaRota(`/painel/pacientes/${UUID}/plano-alimentar/${UUID}`)?.id).toBe('plano-alimentar');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/exames`)?.id).toBe('prontuario');
    expect(guiaDaRota('/painel/agenda/horarios')?.id).toBe('horarios');
    expect(guiaDaRota('/painel/agenda/aniversariantes')?.id).toBe('agenda'); // Plano 23 (T10, PL-06)
    expect(guiaDaRota(`/painel/pacientes/${UUID}/documentos`)?.id).toBe('documentos');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/documentos/${UUID}`)?.id).toBe('documentos');
  });
  it('D20 (Plano 10A): o guia do prontuário não cita a aba Documentos nem pede o tour de novo (a aba só aparece com o consultório liberado)', () => {
    const g = GUIAS.find((x) => x.id === 'prontuario')!;
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)];
    expect(textos.filter((t) => /documento/i.test(t))).toEqual([]);
    expect(g.versao).toBeGreaterThanOrEqual(3); // 2 no Plano 14A pela autorização de IA (item novo nas perguntas comuns), 3 no Plano 18 pelas abas Início e Perfil, 4 no Plano 22 (abaixo); nunca pela aba Documentos
  });
  it('Plano 12: o passo do menu do boas-vindas cita "Exames recebidos" e o guia subiu de versão (quem já viu o tour, vê de novo)', () => {
    const g = GUIAS.find((x) => x.id === ID_BOAS_VINDAS)!;
    expect(g.versao).toBeGreaterThanOrEqual(2); // 3 desde o Plano 15 (abaixo)
    expect(g.passos.find((p) => p.alvo === 'menu')?.texto).toContain('"Exames recebidos" aparece também');
    expect(guiaDaRota('/painel/exames-recebidos')?.id).toBe('exames-recebidos');
    expect(guiaDaRota(`/painel/exames-recebidos/${UUID}`)?.id).toBe('exames-recebidos');
  });
  it('Plano 23: o guia da agenda cita o Mês e o de horários pede o local da regra, com a versão nova (quem já viu o tour, vê de novo)', () => {
    const agenda = GUIAS.find((x) => x.id === 'agenda')!;
    expect(agenda.versao).toBeGreaterThanOrEqual(3); // 4 desde a T12 do Plano 23 (abaixo)
    expect(agenda.passos.find((p) => p.alvo === 'periodo-agenda')?.titulo).toBe('Dia, semana, mês ou lista');
    const horarios = GUIAS.find((x) => x.id === 'horarios')!;
    expect(horarios.versao).toBeGreaterThanOrEqual(2); // 3 desde a T12 do Plano 23 (abaixo)
    const textos = horarios.ajuda.secoes.flatMap((s) => s.itens).join(' ');
    expect(textos).toContain('Escolha o local e crie uma regra por dia da semana');
    expect(textos).not.toContain('modalidade');
  });
  it('Plano 13: o guia de documentos cita o parecer e a retificação e subiu de versão (quem já viu o tour, vê de novo)', () => {
    const g = GUIAS.find((x) => x.id === 'documentos')!;
    expect(g.versao).toBeGreaterThanOrEqual(2); // 3 desde o Plano 22 (a solicitação de exames, abaixo)
    expect(g.passos.map((p) => p.alvo)).toEqual(expect.arrayContaining(['novo-parecer', 'editor-parecer', 'retificar-documento']));
    expect(g.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('"Novo parecer nutricional"');
  });
  it('Plano 14B-1: os modelos sugeridos pela IA nos guias de Modelos e de Configurações, com a versão nova (quem já viu o tour, vê de novo)', () => {
    const modelos = GUIAS.find((x) => x.id === 'modelos')!;
    expect(modelos.versao).toBeGreaterThanOrEqual(2); // 3 desde o Plano 29 ("Imprimir em branco", abaixo)
    const textosModelos = [...modelos.ajuda.secoes.flatMap((s) => s.itens), ...modelos.passos.map((p) => p.texto)];
    expect(textosModelos).toContain('Modelos sugeridos pela IA chegam com a marca "Sugestão da IA — revise" e só podem ser usados com pacientes depois de "Aprovar modelo". O plano criado deles mostra o selo de IA ao paciente.');
    // revisão da T5F: o paciente nunca vê um modelo; aprovar só o libera para uso com pacientes
    expect(textosModelos.join(' ')).not.toMatch(/aparece\w* para os pacientes/);
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBeGreaterThanOrEqual(6); // 7 desde a 14B-2 (o aditivo 1.1, abaixo)
    expect(config.ajuda.secoes.find((s) => s.titulo === 'Inteligência artificial (IA)')?.itens).toContain(
      'Modelos sugeridos pela IA: cada área tem o seu cartão; ao gerar, a IA prepara 2 modelos de plano e 1 de anamnese com os alimentos da sua tabela, sem nenhum dado de paciente.',
    );
    // o alvo da seção (data-guia="modelos-ia", em ModelosIa) entra na lista conferida pelo teste dos alvos acima
    expect(config.passos.map((p) => p.alvo)).toContain('modelos-ia');
  });
  it('Plano 14B-2: o resumo no prontuário e o rascunho no plano alimentar sem subir a versão (dependem da IA liberada); o aditivo 1.1 em Configurações, com a versão nova', () => {
    const itens = (id: string) => GUIAS.find((x) => x.id === id)!.ajuda.secoes.flatMap((s) => s.itens);
    expect(itens('prontuario')).toContain(
      '"Resumo do histórico (IA)": um resumo do prontuário antes da consulta, com cada frase ligada ao registro de onde veio. Só com a autorização do paciente; as notas privadas só vão se você marcar "Incluir notas privadas".',
    );
    expect(GUIAS.find((x) => x.id === 'prontuario')!.versao).toBeGreaterThanOrEqual(3); // Plano 18: abas Início e Perfil; 4 desde o Plano 22 (abaixo)
    expect(itens('plano-alimentar')).toContain(
      '"Gerar rascunho com IA": informe a meta, os macronutrientes e as refeições; a IA escolhe alimentos da TACO e da sua tabela, e todas as contas são do sistema. O plano publicado leva o selo "Elaborado com apoio de IA e revisado pela nutricionista".',
    );
    expect(GUIAS.find((x) => x.id === 'plano-alimentar')!.versao).toBe(6); // 6 = a tela nova do editor (31/12/2026); 5 = BB-14 (a Biblioteca NutriDeby no ar); 2 = Plano 17 (a seção Lembretes no app, abaixo); 3 = Plano 19 (passos do modo e dos dias, abaixo); 4 = PD-134 (abaixo)
    // as telas novas ficam no guia do prontuário e no do plano alimentar
    expect(guiaDaRota(`/painel/pacientes/${UUID}/resumo-ia`)?.id).toBe('prontuario');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/plano-alimentar/rascunho-ia`)?.id).toBe('plano-alimentar');
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBeGreaterThanOrEqual(7); // 8 desde o Plano 15 (o aditivo 1.2, abaixo)
    const ia = itens('configuracoes').join(' ');
    expect(ia).toContain('"Aceitar a versão atual"');
    expect(ia).not.toMatch(/A leitura de laudos com IA só aparece/); // o texto da 1.0 saiu
  });
  it('Plano 15: o aditivo 1.2 e a IA Nutri em Configurações (versão 8, com o passo da subseção); a 1.2 não invalida autorização nenhuma', () => {
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBeGreaterThanOrEqual(9); // 9 = Plano 19 (a biblioteca do plano no resumo, abaixo; a 8 foi a do Plano 15); 15 = Plano 19 no rebase
    const ia = config.ajuda.secoes.find((s) => s.titulo === 'Inteligência artificial (IA)')!.itens;
    expect(ia).toContain(
      'O aditivo está na versão 1.2, que inclui o resumo do histórico, o rascunho de plano alimentar e a IA Nutri para pacientes. Quem aceitou a versão 1.1 continua usando a leitura de laudos, o resumo, o rascunho e os modelos; só a IA Nutri pede o aceite da 1.2 ("Aceitar a versão atual").',
    );
    expect(ia).toContain('IA Nutri para pacientes: ative em Configurações, libere paciente por paciente na ficha e acompanhe a fila "Dúvidas da IA Nutri".'); // Plano 25 (CH-D45): o nome novo da fila
    expect(ia.join(' ')).not.toContain('A autorização que o paciente deu na versão anterior também não vale mais');
    expect(ia.join(' ')).not.toContain('versão 1.1, que inclui');
    expect(config.passos.map((p) => p.alvo)).toContain('ia-nutri-secao');
  });
  it('Plano 15 (★ DO-6): a versão do boas-vindas subiu para 3 com o item das dúvidas no menu (o Plano 25 troca o item por "Mensagens", abaixo)', () => {
    const g = GUIAS.find((x) => x.id === ID_BOAS_VINDAS)!;
    expect(g.versao).toBeGreaterThanOrEqual(3); // 4 desde o Plano 20, 5 desde o Plano 26, 6 desde o Plano 25 (abaixo)
  });
  it('Plano 15: a fila "Dúvidas dos pacientes" e a aba "IA Nutri" da ficha têm guia próprio (a aba antes do guia do prontuário)', () => {
    expect(guiaDaRota('/painel/duvidas')?.id).toBe('duvidas');
    expect(guiaDaRota(`/painel/duvidas/${UUID}`)?.id).toBe('duvidas');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/ia-nutri`)?.id).toBe('ia-nutri');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/ia-nutri-x`)?.id).toBe('prontuario');
    expect(GUIAS.find((x) => x.id === 'duvidas')!.passos.map((p) => p.alvo)).toEqual(['fila-duvidas']);
  });
  it('Plano 17: a seção "Lembretes no app" no guia do plano alimentar (versão 2, 3 com o Plano 19; passo depois de Publicar e o limite nas perguntas comuns)', () => {
    const g = GUIAS.find((x) => x.id === 'plano-alimentar')!;
    expect(g.versao).toBe(6); // 6 = a tela nova do editor (31/12/2026); 5 = BB-14; 4 = PD-134 ("Avisar por WhatsApp", abaixo)
    expect(g.passos.map((p) => p.alvo)).toEqual(['editor-plano', 'modo-plano', 'dias-refeicao', 'publicar-plano', 'lembretes-app']);
    expect(g.passos.find((p) => p.alvo === 'lembretes-app')).toEqual({
      alvo: 'lembretes-app',
      titulo: 'Lembretes no app',
      texto: 'Configure água, avisos das refeições do plano, suplemento e lembrete livre. O paciente pode desligar qualquer um; o nome do suplemento e o texto livre aparecem só dentro do app.',
    });
    const perguntas = g.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')!.itens.join(' ');
    expect(perguntas).toContain('24 lembretes por dia');
    expect(perguntas).toContain('entre 6h e 22h');
  });
  it('Plano 20: o passo do menu do boas-vindas cita "Financeiro" e a versão sobe para 4 (quem já viu o tour, vê de novo)', () => {
    const g = GUIAS.find((x) => x.id === ID_BOAS_VINDAS)!;
    expect(g.versao).toBeGreaterThanOrEqual(4); // 5 desde o Plano 26, 6 desde o Plano 25 (abaixo)
    expect(g.passos.find((p) => p.alvo === 'menu')?.texto).toContain('Financeiro');
  });
  it('Plano 29 (T3): o passo do menu do boas-vindas cita "Tarefas", sem passo novo, e a versão sobe para 7 (+1 sobre a main)', () => {
    const g = GUIAS.find((x) => x.id === ID_BOAS_VINDAS)!;
    expect(g.versao).toBeGreaterThanOrEqual(7);
    expect(g.passos.find((p) => p.alvo === 'menu')?.texto).toContain('Agenda, Tarefas,');
    expect(g.passos).toHaveLength(8); // e2e/manual.spec.ts conta 7 cliques em "Próximo" (Plano 28, T3: o passo "Buscar")
  });
  it('PD-137: o guia de Conteúdos ensina a anexar a arte do Canva (PDF na orientação, PNG/JPG na capa) e as lâminas com a marca (versão 3)', () => {
    const g = GUIAS.find((x) => x.id === 'conteudos')!;
    expect(g.versao).toBe(3);
    expect(g.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('Criar lâmina com a marca');
    expect(g.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('Baixe como PDF (para orientação) ou PNG/JPG (para a capa)');
  });
  it('Plano 29 (T3): Tarefas tem guia próprio (versão 1), antes de "configuracoes", para a lista, a nova e a tela da tarefa', () => {
    const g = GUIAS.find((x) => x.id === 'tarefas')!;
    expect(g.versao).toBe(1);
    expect(GUIAS.findIndex((x) => x.id === 'tarefas')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'configuracoes'));
    for (const rota of ['/painel/tarefas', '/painel/tarefas/nova', `/painel/tarefas/${UUID}`, '/painel/tarefas/notas', `/painel/tarefas/notas/${UUID}`])
      expect(guiaDaRota(rota)?.id, rota).toBe('tarefas');
    expect(guiaDaRota('/painel/tarefasx')).toBeNull();
    // T4: o passo das Notas na mesma versão (o guia ainda não está na main)
    expect(g.passos.map((p) => p.alvo)).toEqual(['tarefas-filtros', 'tarefas-nova', 'tarefas-lista', 'tarefas-notas']);
    const notas = g.passos.find((p) => p.alvo === 'tarefas-notas')!;
    expect(notas.titulo).toBe('Notas');
    // as notas não ficam ligadas a paciente: o guia manda as anotações sobre um paciente para as notas privadas do atendimento
    expect([notas.texto, ...g.ajuda.secoes.flatMap((s) => s.itens)].join(' ')).toMatch(/notas privadas do atendimento/);
    expect(g.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('"Fixar no topo"');
    // o guia avisa para não pôr dado de saúde no título nem nos detalhes (RN-601, ajudas dos campos)
    expect([g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens)].join(' ')).toMatch(/dados de saúde/);
  });
  it('Plano 20 (T7): o guia da Agenda cita a cobrança criada ao marcar "Realizada" e a versão sobe para 2 (3 desde o Plano 23, a visão Mês)', () => {
    const g = GUIAS.find((x) => x.id === 'agenda')!;
    expect(g.versao).toBeGreaterThanOrEqual(2); // 3 desde o Plano 23 (acima)
    const passos = g.ajuda.secoes.find((s) => s.titulo === 'Passo a passo')!.itens.join(' ');
    expect(passos).toContain('Realizada');
    expect(passos).toContain('cobrança');
    expect(passos).toContain('Financeiro');
  });
  it('Plano 20: o Financeiro tem guia próprio (versão 1, último da lista), com os alvos do Resumo, das Configurações, dos Lançamentos, dos Pagamentos pendentes e dos Relatórios', () => {
    const g = GUIAS.find((x) => x.id === 'financeiro')!;
    expect(g.versao).toBeGreaterThanOrEqual(1); // 2 desde o Plano 23 (o filtro de local, abaixo)
    expect(GUIAS.at(-1)?.id).toBe('financeiro');
    for (const rota of ['/painel/financeiro', '/painel/financeiro/configuracoes', '/painel/financeiro/lancamentos/novo', `/painel/financeiro/lancamentos/${UUID}`, `/painel/financeiro/pendencias/${UUID}`, '/painel/financeiro/pendencias', '/painel/financeiro/relatorios'])
      expect(guiaDaRota(rota)?.id, rota).toBe('financeiro');
    expect(guiaDaRota('/painel/financeirox')).toBeNull();
    expect(g.passos.map((p) => p.alvo)).toEqual([
      'financeiro-secoes',
      'financeiro-cartoes',
      'financeiro-saldo',
      'financeiro-valor-consulta',
      'financeiro-categorias',
      'financeiro-filtros',
      'financeiro-novo',
      'financeiro-receber',
      'financeiro-cancelar',
      'financeiro-pendentes',
      'financeiro-relatorios',
      'financeiro-csv',
    ]);
    for (const rota of ['/painel/financeiro/lancamentos', `/painel/financeiro/lancamentos/${UUID}`]) expect(guiaDaRota(rota)?.id, rota).toBe('financeiro');
  });

  it('Plano 18 (§8.2): o guia do prontuário na versão 3, com o cabeçalho e as abas Início e Perfil; o resumo e o passo a passo citam os dois', () => {
    const g = GUIAS.find((x) => x.id === 'prontuario')!;
    expect(g.versao).toBeGreaterThanOrEqual(3); // 4 desde o Plano 22 (a aba Exames, abaixo)
    expect(g.passos.find((p) => p.alvo === 'cabecalho-paciente')?.texto).toBe(
      'Nome, idade, situação e as medidas da última avaliação, com a data. O selo mostra se o paciente está arquivado ou bloqueado.',
    );
    expect(g.passos.find((p) => p.alvo === 'abas-prontuario')?.texto).toBe(
      'Início reúne o que já foi feito; Perfil guarda o cadastro. Cada parte do acompanhamento tem a sua aba.',
    );
    expect(g.ajuda.resumo).toMatch(/Início.*Perfil/);
    const passoAPasso = g.ajuda.secoes.find((s) => s.titulo === 'Passo a passo')!.itens;
    expect(passoAPasso[0]).toMatch(/Início.*Perfil.*anamnese/);
  });
  it('Plano 18 (§8.1): o guia de Pacientes na versão 2 — busca com as abas, o passo novo "Ações" e as ajudas que ficariam falsas', () => {
    const g = GUIAS.find((x) => x.id === 'pacientes')!;
    expect(g.versao).toBeGreaterThanOrEqual(2); // 3 desde o Plano 23 (o filtro "Local", abaixo)
    expect(g.passos.map((p) => p.alvo)).toEqual(['novo-paciente', 'busca-pacientes', 'acoes-paciente', 'cadastro-paciente']);
    // Plano 23 (T12): o passo da busca ganhou o local das consultas; as abas e o "Ver bloqueados" continuam
    expect(g.passos.find((p) => p.alvo === 'busca-pacientes')?.texto).toBe(
      'Ache um paciente pelo nome ou pelo e-mail, ou pelo local das consultas. As abas separam ativos e arquivados; os bloqueados ficam em Ver bloqueados.',
    );
    expect(g.passos.find((p) => p.alvo === 'acoes-paciente')?.texto).toBe('Em Ações você abre a ficha, edita o cadastro, arquiva ou reativa o paciente sem sair da lista.');
    const itens = g.ajuda.secoes.flatMap((s) => s.itens);
    const texto = itens.join(' ');
    expect(texto).not.toContain('filtro de situação');
    expect(texto).toContain('ficam na aba Inativos');
    expect(itens).toContainEqual(expect.stringContaining('use "Reenviar convite" em "Acesso ao app", na aba Perfil da ficha.'));
    expect(texto).not.toContain('no prontuário');
    expect(g.passos.map((p) => p.texto).join(' ')).not.toContain('Reenviar convite');
  });
  it('Plano 18 (§8.3): o guia "Início do paciente" casa só o Início da ficha, vem antes do prontuário e traz os passos da spec', () => {
    const g = GUIAS.find((x) => x.id === 'inicio-paciente')!;
    expect(g.titulo).toBe('Início do paciente');
    expect(g.versao).toBe(4); // 4 no Plano 29: a seção Tarefas; 2 no PR 2 do Plano 18: o cartão No app e o selo; 3 no PR 2 do Plano 25: a seção "Mensagens"; o Plano 20 só acrescenta à gaveta (sem subir versão)
    expect(guiaDaRota(`/painel/pacientes/${UUID}`)?.id).toBe('inicio-paciente');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/perfil`)?.id).toBe('perfil-paciente'); // guia próprio desde a Tarefa 7a
    expect(guiaDaRota(`/painel/pacientes/${UUID}/app`)?.id).toBe('prontuario');
    expect(GUIAS.findIndex((x) => x.id === 'inicio-paciente')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'prontuario'));
    expect(g.passos.map((p) => p.alvo)).toEqual(['cabecalho-paciente', 'abas-prontuario', 'adicionar-prontuario', 'secoes-inicio', 'no-app-cartao']);
    const prontuario = GUIAS.find((x) => x.id === 'prontuario')!;
    for (const alvo of ['cabecalho-paciente', 'abas-prontuario']) expect(g.passos.find((p) => p.alvo === alvo)?.texto).toBe(prontuario.passos.find((p) => p.alvo === alvo)?.texto);
    // Plano 29 (RN-608): o passo do Adicionar cita as tarefas (abaixo)
    expect(g.passos.find((p) => p.alvo === 'adicionar-prontuario')?.texto).toMatch(/^Um botão só para registrar anamnese, medidas, exames, atendimentos/);
    // Tarefa 9 (PR 2, versao 2): a frase do selo volta ao passo das seções, e o passo do cartão entra (spec §8.3)
    // Plano 25, PR 2 (versao 3): a seção "Mensagens" conta as não lidas e põe "Enviar mensagem" em "Outros", no Adicionar (§4.4)
    expect(g.passos.find((p) => p.alvo === 'secoes-inicio')?.texto).toBe(
      'Cada seção mostra quantos registros há e os três mais recentes; a seção "Mensagens" mostra as não lidas, e "Enviar mensagem" fica em "Outros", no "Adicionar". O selo No app marca o que o paciente vê no app.',
    );
    expect(g.passos.find((p) => p.alvo === 'no-app-cartao')?.texto).toBe('O que o paciente enxerga no app, contado com as mesmas regras do app.');
    // a explicação da página "No app do paciente" fica nas ajudas deste guia (a página cai no guia `prontuario`)
    expect(g.ajuda.secoes.flatMap((s) => s.itens)).toContainEqual(expect.stringContaining('"No app do paciente"'));
    // os documentos só aparecem com a liberação no consultório (a linha some sem ela, §8.5); só a gaveta: sem subir versão
    expect(g.ajuda.secoes.flatMap((s) => s.itens)).toContainEqual(expect.stringContaining('os documentos (só quando liberados no consultório)'));
    // Plano 20 (US-308): a seção Financeiro só na gaveta, nas perguntas comuns (os passos do tour não mudam; versão 3, +1 sobre a main)
    expect(g.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')!.itens).toContain(
      'A seção Financeiro mostra os lançamentos do paciente, sem valores: "Ver todos" abre os lançamentos dele no Financeiro, e "Nova entrada", no "Adicionar", abre o formulário com o paciente já escolhido (se o Financeiro ainda não foi configurado, abre as Configurações, para informar o saldo do caixa). Abrir o Início de um paciente com lançamentos fica registrado no Histórico de acessos.',
    );
    expect(JSON.stringify(g.passos)).not.toContain('Financeiro');
  });
  it('Plano 29 (RN-608, TN-D63): "Início do paciente" sobe para 3 — o passo do Adicionar cita as tarefas e a gaveta explica a seção Tarefas e o "Tarefa" do Adicionar', () => {
    const g = GUIAS.find((x) => x.id === 'inicio-paciente')!;
    expect(g.versao).toBe(4);
    expect(g.passos.map((p) => p.alvo)).toEqual(['cabecalho-paciente', 'abas-prontuario', 'adicionar-prontuario', 'secoes-inicio', 'no-app-cartao']);
    expect(g.passos.find((p) => p.alvo === 'adicionar-prontuario')?.texto).toBe('Um botão só para registrar anamnese, medidas, exames, atendimentos, prescrições e tarefas.');
    const itens = g.ajuda.secoes.flatMap((s) => s.itens).join(' ');
    expect(itens).toContain('A seção Tarefas mostra as tarefas abertas do paciente, sem o título');
    expect(itens).toContain('"Tarefa", no "Adicionar", abre "Nova tarefa" com o paciente já escolhido');
    // T5b (Minor do revisor-interface da T5a): a ordem e a data da seção — só a gaveta, na mesma versão 3 (ainda fora da `main`)
    expect(itens).toContain('Na seção Tarefas ficam as três de prazo mais antigo (as atrasadas primeiro; as sem prazo, por último); a data é o prazo ou, sem prazo, o dia da criação.');
    expect(g.ajuda.resumo).toContain('com os três primeiros registros.');
  });
  it('Plano 18 (§8.4): o guia "Perfil do paciente" casa só o Perfil, vem antes do prontuário e traz o passo do cadastro em seções; o de Pacientes tem o mesmo passo (Novo paciente)', () => {
    const g = GUIAS.find((x) => x.id === 'perfil-paciente')!;
    expect(g.titulo).toBe('Perfil do paciente');
    expect(g.versao).toBe(1);
    expect(guiaDaRota(`/painel/pacientes/${UUID}/perfil`)?.id).toBe('perfil-paciente');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/perfil/x`)?.id).toBe('prontuario');
    expect(guiaDaRota(`/painel/pacientes/${UUID}`)?.id).toBe('inicio-paciente');
    expect(GUIAS.findIndex((x) => x.id === 'perfil-paciente')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'prontuario'));
    const passo = { alvo: 'cadastro-paciente', titulo: 'Cadastro do paciente', texto: 'O cadastro fica em seções. Só nome, nascimento, sexo e e-mail são obrigatórios; o resto completa o registro da primeira consulta.' };
    expect(g.passos).toContainEqual(passo);
    const pacientes = GUIAS.find((x) => x.id === 'pacientes')!;
    expect(guiaDaRota('/painel/pacientes/novo')?.id).toBe('pacientes');
    expect(pacientes.passos).toContainEqual(passo);
  });
  it('Plano 25 (CH-D55): o passo do menu do boas-vindas cita "Mensagens" (no lugar de "Dúvidas dos pacientes") e a versão sobe para 6 (+1 sobre a 5 do Plano 26); 7 no Plano 29 ("Tarefas")', () => {
    const g = GUIAS.find((x) => x.id === ID_BOAS_VINDAS)!;
    expect(g.versao).toBe(8); // 7 no Plano 29 ("Tarefas"), 8 no Plano 28 (o passo "Buscar")
    const menu = g.passos.find((p) => p.alvo === 'menu')!.texto;
    expect(menu).toContain('Mensagens');
    expect(menu).toContain('Agenda, Tarefas, Diários, Mensagens, Conteúdos, Financeiro, Relatórios e Configurações'); // a ordem do menu (navegacao.ts)
    expect(menu).not.toContain('Dúvidas dos pacientes');
    expect(menu).toContain('"Exames recebidos" aparece também'); // o do Plano 12 continua
  });
  it('Plano 25 (T6a): o guia "mensagens" vale para a caixa, a nova conversa e a conversa; passos da caixa e da nova conversa com alvo (a T6b acrescenta os da conversa, mesma versão)', () => {
    const g = GUIAS.find((x) => x.id === 'mensagens')!;
    expect(g.titulo).toBe('Mensagens');
    for (const r of ['/painel/mensagens', '/painel/mensagens/nova', `/painel/mensagens/${UUID}`]) expect(guiaDaRota(r)?.id, r).toBe('mensagens');
    expect(guiaDaRota('/painel/mensagensx')?.id).not.toBe('mensagens');
    expect(g.passos.map((p) => p.alvo)).toEqual(expect.arrayContaining(['mensagens-abas', 'mensagens-filtro', 'mensagens-caixa', 'nova-conversa', 'busca-nova-conversa']));
  });
  it('Plano 25 (T6b, CH-D55): o guia "mensagens" ganha a conversa, a liberação e a pausa; "Escolher o paciente" por último, dizendo a tela', () => {
    const g = GUIAS.find((x) => x.id === 'mensagens')!;
    const alvos = g.passos.map((p) => p.alvo);
    expect(alvos).toEqual(expect.arrayContaining(['conversa-mensagens', 'liberar-conversa', 'conversa-campo', 'pausar-conversa']));
    const ultimo = g.passos.at(-1)!;
    expect(ultimo.alvo).toBe('busca-nova-conversa');
    expect(ultimo.texto).toContain('Na tela "Nova conversa"');
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)].join(' ');
    expect(textos).toContain('TCLE de telenutrição');
    expect(textos).not.toMatch(/CRN CRN/);
  });
  it('Plano 25 (T10, CH-D55): o guia "mensagens" sobe para a versão 2 com Recados e Novo recado (o aviso do consultório, sem campanha — CH-D18) e vale para as telas de recados', () => {
    const g = GUIAS.find((x) => x.id === 'mensagens')!;
    expect(g.versao).toBe(3);
    for (const r of ['/painel/mensagens/recados', '/painel/mensagens/recados/novo']) expect(guiaDaRota(r)?.id, r).toBe('mensagens');
    expect(g.passos.map((p) => p.alvo)).toEqual(expect.arrayContaining(['recados-lista', 'novo-recado', 'recado-para-quem', 'recado-revisar']));
    expect(g.passos.at(-1)!.alvo).toBe('busca-nova-conversa');
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)].join(' ');
    expect(textos).toContain('"Lido por"');
    expect(textos).toContain('"Revisar"');
    expect(textos).toMatch(/não pode ser apagado/);
    expect(textos).toMatch(/promoç/);
  });
  it('rodada da T10 (revisão CFN M1/M3; revisor-interface I4/M1): "orientação de alimentação"; o recado não libera a conversa; a faixa da dúvida (com CH-D82) antes de "Escrever"; "Recados" nas abas; a versão é 3 (CH-D85)', () => {
    const g = GUIAS.find((x) => x.id === 'mensagens')!;
    expect(g.versao).toBe(3);
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)].join(' ');
    expect(textos).not.toContain('orientação de dieta');
    expect(textos).toContain('orientação de alimentação');
    expect(textos).toContain('O recado não libera a conversa: para conversar com o paciente, libere com o TCLE.');
    const alvos = g.passos.map((p) => p.alvo);
    expect(alvos.indexOf('conversa-duvida')).toBeGreaterThan(-1);
    expect(alvos.indexOf('conversa-duvida')).toBe(alvos.indexOf('conversa-campo') - 1);
    const faixa = g.passos.find((p) => p.alvo === 'conversa-duvida')!.texto;
    expect(faixa).toContain('entre aspas');
    expect(faixa).toMatch(/sinal de risco[^.]*continua na fila/);
    expect(g.passos.find((p) => p.alvo === 'mensagens-abas')!.texto).toContain('"Recados"');
    expect(g.passos.find((p) => p.alvo === 'recado-para-quem')!.texto).toContain('(aparece quando o consultório tem etiquetas)');
    expect(g.ajuda.secoes.flatMap((s) => s.itens).some((i) => i.includes('"Respondendo à dúvida de'))).toBe(true);
    expect(MSG_RECADOS.novo.ajuda).toContain('nem orientação de alimentação');
    expect(MSG_RECADOS.novo.ajuda).not.toContain('dieta');
  });
  it('onda final do PR 3 (revisor-interface I1): o guia "mensagens" fala do anexo com os rótulos da tela e de Documentos; a versão é 3 (CH-D85: a foto no balão, toque para ampliar)', () => {
    const g = GUIAS.find((x) => x.id === 'mensagens')!;
    expect(g.versao).toBe(3);
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)].join(' ');
    for (const rotulo of ['"Anexar arquivo"', '"Remover anexo"', '"Imagem em processamento…"', '"Abrir"', 'JPG, PNG, HEIC ou PDF', 'até 10 MB']) expect(textos).toContain(rotulo);
    expect(textos).toMatch(/[Rr]eceita, parecer e plano alimentar vão por Documentos/);
    expect(textos).toContain('toque nela para ampliar');
  });
  it('Plano 25 (T6c): o guia "configuracoes-mensagens" (versão 1) casa com a tela antes do genérico; "configuracoes" 9 → 10 cita o cartão e as mensagens', () => {
    const g = GUIAS.find((x) => x.id === 'configuracoes-mensagens')!;
    expect(g.versao).toBe(1);
    expect(g.titulo).toBe('Atendimento por mensagens');
    expect(guiaDaRota('/painel/configuracoes/mensagens')?.id).toBe('configuracoes-mensagens');
    expect(guiaDaRota('/painel/configuracoes')?.id).toBe('configuracoes');
    expect(guiaDaRota('/painel/configuracoes/perfil')?.id).toBe('configuracoes');
    expect(GUIAS.findIndex((x) => x.id === 'configuracoes-mensagens')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'configuracoes'));
    // rodada da T6c: na ordem da tela (horário, aviso por e-mail, faixas); o "24:00" junto do passo das faixas
    expect(g.passos.map((p) => p.alvo)).toEqual(['mensagens-horario', 'mensagens-aviso-email', 'mensagens-faixas']);
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)].join(' ');
    expect(textos).toContain('24:00');
    expect(textos).toContain('2 horas');
    expect(textos).not.toMatch(/próximo horário|em até \d/); // CH-D73: sem prometer prazo de leitura
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBeGreaterThanOrEqual(11); // 12 desde a T10b do Plano 22 (abaixo); 9 no Plano 22 (o cartão "Exames"); 10 = Plano 23 ("Locais de atendimento"); 11 = Plano 25 (+1 sobre a main)
    expect(config.passos.find((p) => p.alvo === 'cartoes-configuracoes')?.texto).toContain('"Atendimento por mensagens"');
    expect(config.ajuda.resumo).toContain('mensagens');
    expect(config.ajuda.resumo).toContain('"Dúvidas da IA Nutri"');
  });
  it('Plano 25 (CH-D45): nenhum guia nem o aviso de ativação da IA Nutri chamam a fila de "Dúvidas dos pacientes"', () => {
    const textos = GUIAS.flatMap((g) => [g.titulo, g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.flatMap((p) => [p.titulo, p.texto])]);
    expect(textos.filter((t) => t.includes('Dúvidas dos pacientes'))).toEqual([]);
    expect(readFileSync('src/modules/ia/nutri-paciente/constantes.ts', 'utf8')).not.toMatch(/fila "Dúvidas dos pacientes"/);
  });
  it('Plano 25 (CH-D45): o guia da fila de dúvidas com o nome "Dúvidas da IA Nutri"', () => {
    const g = GUIAS.find((x) => x.id === 'duvidas')!;
    expect(g.titulo).toBe('Dúvidas da IA Nutri');
    expect(g.passos.map((p) => p.titulo)).toEqual(['Dúvidas da IA Nutri']);
  });
  it('Plano 25, T9 (CH-D55, US-447): o guia da fila oferece "Responder na conversa" ao lado de "Marcar como vista" e sobe para a versão 2; some "A resposta você dá na consulta ou pelo canal que já usa"', () => {
    const g = GUIAS.find((x) => x.id === 'duvidas')!;
    expect(g.versao).toBeGreaterThanOrEqual(2);
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((x) => x.itens), ...g.passos.map((p) => p.texto)].join('\n');
    expect(textos).toContain('"Responder na conversa"');
    expect(textos).toContain('"Marcar como vista"');
    expect(textos).not.toContain('canal que já usa');
  });
  it('rodada da T9 (revisão CFN, DP-18): o guia da fila diz que, com risco, a resposta não tira a dúvida da fila — "Marcar como vista" e o registro no prontuário; a dica "entre aspas"; versão 2 (CH-D55)', () => {
    const g = GUIAS.find((x) => x.id === 'duvidas')!;
    expect(g.versao).toBe(2); // CH-D55: main (1) + 1 no PR 3
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((x) => x.itens), ...g.passos.map((p) => p.texto)].join('\n');
    expect(textos).toContain('toque em "Marcar como vista" e registre no prontuário o que foi combinado.');
    expect(textos).toContain('entre aspas');
  });
  it('Plano 27 (RNF-525): o guia "Questionários pré-consulta" cobre as três rotas, vem antes do prontuário e aponta os dois alvos da tela', () => {
    const g = GUIAS.find((x) => x.id === 'questionarios')!;
    expect(g.versao).toBe(1);
    for (const rota of ['/painel/questionarios', '/painel/questionarios/novo', `/painel/questionarios/${UUID}`]) expect(guiaDaRota(rota)?.id, rota).toBe('questionarios');
    expect(guiaDaRota('/painel/questionariosx')).toBeNull();
    expect(GUIAS.findIndex((x) => x.id === 'questionarios')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'prontuario'));
    expect(g.passos.map((p) => p.alvo)).toEqual(['questionarios-novo', 'questionarios-automatico']);
  });
  it('Plano 27 (T7a, RNF-525): o guia "Modelos de metas" cobre as três rotas, vem antes do prontuário e aponta os dois alvos da tela', () => {
    const g = GUIAS.find((x) => x.id === 'metas-modelos')!;
    expect(g.versao).toBe(1);
    expect(g.titulo).toBe('Modelos de metas');
    for (const rota of ['/painel/metas', '/painel/metas/novo', `/painel/metas/${UUID}`]) expect(guiaDaRota(rota)?.id, rota).toBe('metas-modelos');
    expect(guiaDaRota('/painel/metasx')).toBeNull();
    expect(GUIAS.findIndex((x) => x.id === 'metas-modelos')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'prontuario'));
    expect(g.passos.map((p) => p.alvo)).toEqual(['metas-novo', 'metas-incluir-sugestoes']);
    // a dica fixa da tela (normas: sugestões gerais, ajustar ao paciente) também está no guia
    expect([g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)].join(' ')).toContain('ajuste cada meta ao paciente');
  });
  it('Plano 27 (T7b, RN-549): o guia de metas só promete o atalho dos lembretes com a condição (sem lembrete ligado desse tipo)', () => {
    const g = GUIAS.find((x) => x.id === 'metas-modelos')!;
    const textos = [g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)];
    const doAtalho = textos.filter((t) => /atalho/.test(t));
    expect(doAtalho).toHaveLength(1);
    expect(doAtalho[0]).toContain('quando o paciente ainda não tem um lembrete ligado desse tipo');
  });
  it('Plano 27 (T7b): a seção Metas e o registro da meta ficam no guia do Plano alimentar', () => {
    for (const rota of [`/painel/pacientes/${UUID}/plano-alimentar`, `/painel/pacientes/${UUID}/plano-alimentar/metas/${UUID}`]) expect(guiaDaRota(rota)?.id, rota).toBe('plano-alimentar');
  });
  it('Plano 27 (T3): Anamnese › Questionários e a tela do envio ficam no guia do prontuário', () => {
    for (const rota of [`/painel/pacientes/${UUID}/anamnese/questionarios`, `/painel/pacientes/${UUID}/anamnese/questionarios/${UUID}`]) expect(guiaDaRota(rota)?.id, rota).toBe('prontuario');
  });
  it('Plano 27 (T9b, RNF-525): o guia "Recordatório 24 h" cobre lista, novo e edição, vem antes do prontuário e aponta os dois alvos da tela', () => {
    const g = GUIAS.find((x) => x.id === 'recordatorio')!;
    expect(g.versao).toBe(1);
    for (const sub of ['recordatorios', 'recordatorios/novo', `recordatorios/${UUID}`]) expect(guiaDaRota(`/painel/pacientes/${UUID}/anamnese/${sub}`)?.id, sub).toBe('recordatorio');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/anamnese/recordatoriosx`)?.id).toBe('prontuario');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/anamnese`)?.id).toBe('prontuario');
    expect(GUIAS.findIndex((x) => x.id === 'recordatorio')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'prontuario'));
    expect(g.passos.map((p) => p.alvo)).toEqual(['recordatorio-incluir-refeicao', 'recordatorio-total']);
  });
  it('Plano 21 (AF-D54): o guia "avaliacao-fisica" v2 vale para Antropometria, Gasto energético e Evolução (e subrotas), antes do prontuário, que fica na versão 3', () => {
    const g = GUIAS.find((x) => x.id === 'avaliacao-fisica')!;
    expect(g.versao).toBe(6); // 6 = relatório de composição corporal em PDF (Entrega 2, 14/12/2026; a Entrega 1 usa a 5); 4 = ligação da P-08 (13/12/2026: fórmulas de gasto, atividades e teto; +1 sobre a main); 3 = fechamento (T12); 2 = T11 (o gasto energético; só acrescenta)
    expect(GUIAS.findIndex((x) => x.id === 'avaliacao-fisica')).toBe(GUIAS.findIndex((x) => x.id === 'prontuario') - 1);
    for (const sub of ['antropometria', `antropometria/${UUID}`, `antropometria/${UUID}/editar`, `antropometria/${UUID}/versoes`, 'gasto-energetico', 'evolucao', 'composicao']) {
      expect(guiaDaRota(`/painel/pacientes/${UUID}/${sub}`)?.id, sub).toBe('avaliacao-fisica');
    }
    expect(guiaDaRota(`/painel/pacientes/${UUID}/antropometria-x`)?.id).toBe('prontuario');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/exames`)?.id).toBe('prontuario');
    expect(GUIAS.find((x) => x.id === 'prontuario')!.versao).toBeGreaterThanOrEqual(3);
    // os alvos das seções, do método, do "Editar" e das "Versões anteriores" (a existência nas telas é conferida acima)
    expect(g.passos.map((p) => p.alvo)).toEqual(['secoes-avaliacao', 'metodo-avaliacao', 'editar-avaliacao', 'versoes-avaliacao', 'filtro-gasto', 'comparacao-formulas']);
  });
  it('nenhum título de guia repetido (o manual completo lista um h2 por guia; "Início" é o de boas-vindas)', () => {
    expect(new Set(GUIAS.map((g) => g.titulo)).size).toBe(GUIAS.length);
  });
  it('Plano 19 (Tarefas 3 e 12): guia "Alimentos" na versão 3, resumo com as tabelas públicas e a USDA (sem "A tabela TACO"); a ordem da busca com a condição da RN-230', () => {
    const g = GUIAS.find((x) => x.id === 'alimentos')!;
    expect(g.versao).toBe(3); // 3 = Plano 19 T12 (USDA no resumo e no passo); 2 = Plano 19 T3 (tabelas públicas por fonte)
    expect(g.ajuda.resumo).toBe('As tabelas públicas de composição (TACO e USDA, com o nome traduzido do inglês) e os alimentos que você cadastrar ("Meu alimento"), com as medidas caseiras.');
    expect(g.ajuda.resumo).not.toContain('A tabela TACO');
    // RN-230/US-230: "antes dos da USDA" só vale entre os que começam com o termo (busca.ts); o filtro "Fonte" fica no diálogo do editor
    expect(g.passos.find((p) => p.alvo === 'busca-alimentos')?.texto).toBe(
      'Procure pelo nome, em português ou em inglês; entre os que começam com o termo, os seus alimentos e os da TACO aparecem antes dos da USDA. No plano alimentar, a busca de alimentos tem o filtro "Fonte".',
    );
  });
  it('D18 (Plano 10A): /conta/seguranca tem guia (o 2FA é exigido para assinar documentos)', () => {
    expect(guiaDaRota('/conta/seguranca')?.id).toBe('seguranca');
  });
  it('Plano 26 (PR 1): o passo do menu do boas-vindas cita "Relatórios" e a versão sobe para 5 (quem já viu o tour, vê de novo)', () => {
    const g = GUIAS.find((x) => x.id === ID_BOAS_VINDAS)!;
    expect(g.versao).toBeGreaterThanOrEqual(5); // 6 desde o Plano 25 (acima)
    expect(g.passos.find((p) => p.alvo === 'menu')?.texto).toContain('Financeiro, Relatórios e Configurações');
  });
  it('Plano 26 (PR 1 e T11): os Relatórios têm guia próprio (versão 2, com o local e a recepção) nas seis seções, com os passos da spec §6.2; a impressão fica em SEM_AJUDA', () => {
    const g = GUIAS.find((x) => x.id === 'relatorios')!;
    expect(g.versao).toBe(3); // 3 = PD-135 (a aba Satisfação (NPS))
    expect(g.papeis).toEqual(['nutri', 'recepcao']);
    expect(g.titulo).toBe('Relatórios');
    for (const rota of ['/painel/relatorios', '/painel/relatorios/atendimentos', '/painel/relatorios/planos', '/painel/relatorios/agenda', '/painel/relatorios/financeiro', '/painel/relatorios/ranking', '/painel/relatorios/nps'])
      expect(guiaDaRota(rota)?.id, rota).toBe('relatorios');
    for (const rota of ['/painel/relatorios/imprimir', '/painel/relatorios/outra', '/painel/relatoriosx']) expect(guiaDaRota(rota), rota).toBeNull();
    expect(g.passos).toEqual([
      { alvo: 'abas-relatorios', titulo: 'Seções dos relatórios', texto: 'Cada aba mostra um assunto. Os números são do consultório inteiro, sem abrir nenhum prontuário.' },
      // v2 (T11a): com a frase do local
      { alvo: 'filtro-periodo', titulo: 'Período', texto: 'Escolha até 12 meses. Com mais de um local, filtre por local.' },
      { alvo: 'exportar', titulo: 'Baixar ou imprimir', texto: 'Baixe em CSV para planilha ou imprima e salve em PDF.' },
    ]);
    expect([g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => s.itens)].join(' ')).toMatch(/Local/);
  });
  it('PD-135: a aba "Satisfação (NPS)" no guia dos Relatórios (só da nutricionista) e a pesquisa nas Configurações (item e passo)', () => {
    const rel = GUIAS.find((x) => x.id === 'relatorios')!;
    expect(rel.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('"Satisfação (NPS)" é só da nutricionista');
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('"Enviar pesquisa de satisfação (NPS)" vem desligado');
    expect(config.passos.find((p) => p.alvo === 'nps-config')?.titulo).toBe('Pesquisa de satisfação (NPS)');
  });
  it('precisaDoGuia: versão nova volta a pedir; concluído/dispensado na versão atual, não', () => {
    const g = GUIAS[0];
    expect(precisaDoGuia({}, g, ['concluido', 'dispensado'])).toBe(true);
    expect(precisaDoGuia({ [g.id]: { v: g.versao, estado: 'dispensado' } }, g, ['concluido', 'dispensado'])).toBe(false);
    expect(precisaDoGuia({ [g.id]: { v: g.versao - 1, estado: 'concluido' } }, g, ['concluido', 'dispensado'])).toBe(true);
  });

  it('Plano 19: os passos do modo e dos dias entre o editor e "Publicar", com a versão nova', () => {
    const g = GUIAS.find((x) => x.id === 'plano-alimentar')!;
    const alvos = g.passos.map((p) => p.alvo);
    const editor = alvos.indexOf('editor-plano');
    expect(alvos.slice(editor, editor + 4)).toEqual(['editor-plano', 'modo-plano', 'dias-refeicao', 'publicar-plano']);
    expect(g.versao).toBe(6); // 6 = a tela nova do editor (31/12/2026); 5 = BB-14; 2 = Plano 17 (Lembretes no app); 3 = Plano 19; 4 = PD-134 ("Avisar por WhatsApp")
  });

  it('Plano 19 (Tarefa 5): guia novo "biblioteca-do-plano" (versão 1) nas telas da biblioteca; o passo dos perfis diz que a plataforma não traz valores prontos', () => {
    for (const rota of ['/painel/planos/referencias', `/painel/planos/referencias/${UUID}`, '/painel/planos/referencias/novo', '/painel/planos/listas', `/painel/planos/listas/${UUID}`, '/painel/planos/refeicoes', `/painel/planos/refeicoes/${UUID}`])
      expect(guiaDaRota(rota)?.id, rota).toBe('biblioteca-do-plano');
    expect(guiaDaRota('/painel/planos/modelos')?.id).toBe('modelos');
    expect(guiaDaRota('/painel/planos/referenciasx')).toBeNull();
    const g = GUIAS.find((x) => x.id === 'biblioteca-do-plano')!;
    expect(g.versao).toBe(1);
    expect(g.passos.every((p) => p.alvo === undefined)).toBe(true);
    expect(g.passos.find((p) => p.titulo === 'Perfis de referência')?.texto).toContain('A plataforma não traz valores prontos');
  });

  it('Plano 19 (Tarefa 8): minhas refeições e listas no guia da biblioteca (ainda versão 1, no mesmo PR) e Configurações na versão 15 com a biblioteca no resumo', () => {
    const g = GUIAS.find((x) => x.id === 'biblioteca-do-plano')!;
    expect(g.versao).toBe(1);
    expect(g.passos.map((p) => p.titulo)).toEqual(['Perfis de referência', 'Minhas refeições', 'Listas de substituição']);
    expect(g.ajuda.secoes.map((s) => s.titulo)).toEqual(['Perfis de referência', 'Minhas refeições', 'Listas de substituição']);
    const textos = [...g.ajuda.secoes.flatMap((s) => s.itens), ...g.passos.map((p) => p.texto)].join(' ');
    expect(textos).toContain('"Incluir a observação"');
    expect(textos).toContain('"Sugerir equivalentes"');
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBe(19); // 19 = PD-135 (a pesquisa de satisfação); 18 = fechamento do Plano 26 (o cartão "Equipe"); 17 = Plano 19 T12 (USDA no resumo; +1 sobre a 16 do Google Agenda, Plano 29 PR 3)
    expect(config.ajuda.resumo).toContain('a biblioteca do plano (minhas refeições, listas de substituição e perfis de referência)');
    expect(config.ajuda.resumo).toContain('alimentos (TACO, USDA e os seus)');
  });
  it('Plano 22 (T3): o guia "exames-do-consultorio" cobre as telas de /painel/exames; "configuracoes" sobe (+1) e o passo dos cartões cita "Exames"', () => {
    const g = GUIAS.find((x) => x.id === 'exames-do-consultorio')!;
    expect(g.versao).toBe(1);
    for (const r of ['/painel/exames/catalogo', '/painel/exames/catalogo/novo', `/painel/exames/catalogo/${UUID}`, '/painel/exames/modelos', '/painel/exames/modelos/novo', `/painel/exames/modelos/${UUID}`]) {
      expect(guiaDaRota(r)?.id, r).toBe('exames-do-consultorio');
    }
    expect(guiaDaRota('/painel/exames-recebidos')?.id).toBe('exames-recebidos');
    expect(g.passos.map((p) => p.alvo)).toEqual(['secoes-exames', 'nomes-para-comecar', 'novo-exame-catalogo', 'faixas-consultorio', 'modelos-nota']);
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBeGreaterThanOrEqual(9); // 9 desde o Plano 22 (o cartão "Exames"); 10 desde o Plano 23; 11 desde o Plano 25; 12 desde a T10b do Plano 22 (abaixo); 14 desde o Plano 29
    expect(config.passos.find((p) => p.alvo === 'cartoes-configuracoes')?.texto).toContain('"Exames"');
  });

  it('Plano 22 (T4, EP-D52): o guia do prontuário cita "Adicionar do catálogo" e "Editar" na aba Exames e sobe para a versão 4; editar e versões ficam no guia do prontuário', () => {
    const g = GUIAS.find((x) => x.id === 'prontuario')!;
    expect(g.versao).toBeGreaterThanOrEqual(4); // 5 desde o Plano 23 (o retorno previsto, abaixo)
    const passo = g.ajuda.secoes.find((s) => s.titulo === 'Passo a passo')!.itens.join(' ');
    expect(passo).toContain('"Adicionar do catálogo"');
    expect(passo).toContain('"Editar"');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/exames/${UUID}/editar`)?.id).toBe('prontuario');
    expect(guiaDaRota(`/painel/pacientes/${UUID}/exames/${UUID}/versoes`)?.id).toBe('prontuario');
  });

  it('Plano 26 (RE-D20, revisão da P26-08): a recepção tem a Segurança dela (`recepcao-seguranca`, 2FA obrigatório); a da nutricionista fica como estava (v1, só dela)', () => {
    const g = GUIAS.find((x) => x.id === 'recepcao-seguranca')!;
    expect(g).toMatchObject({ versao: 1, papeis: ['recepcao'] });
    expect(g.ajuda.resumo).toContain('o painel só abre depois de ativá-la');
    expect(guiaDaRota('/conta/seguranca', 'recepcao')?.id).toBe('recepcao-seguranca');
    expect(guiaDaRota('/conta/seguranca', 'nutri')?.id).toBe('seguranca');
    const nutri = GUIAS.find((x) => x.id === 'seguranca')!;
    expect(nutri.versao).toBe(1);
    expect(papeisDoGuia(nutri)).toEqual(['nutri']);
    expect(textosDoGuia(nutri).join(' ')).not.toMatch(/recepção/i);
    expect(textosDoGuia(g).join(' ')).not.toMatch(/assin/i); // assinar documentos é da nutricionista
  });
  it('Plano 26 (T6): as telas de aviso da recepção ficam sem guia (SEM_AJUDA)', () => {
    for (const rota of ['/painel/sem-permissao', '/painel/contrato-pendente', '/conta/acesso-desativado']) {
      expect(guiaDaRota(rota), rota).toBeNull();
      expect(rota in SEM_AJUDA, rota).toBe(true);
    }
  });

  it('Plano 22 (T8, EP-D52): o guia de documentos cita "Nova solicitação de exames" e "Lançar resultados", tem o passo nova-solicitacao e sobe para a versão 3', () => {
    const g = GUIAS.find((x) => x.id === 'documentos')!;
    expect(g.versao).toBe(3);
    expect(g.passos.map((p) => p.alvo)).toContain('nova-solicitacao');
    expect(g.passos.map((p) => p.alvo)).toContain('editor-solicitacao');
    const itens = g.ajuda.secoes.flatMap((s) => s.itens).join(' ');
    expect(itens).toContain('"Nova solicitação de exames"');
    expect(itens).toContain('"Lançar resultados"');
    // o guia do prontuário continua sem a palavra "documento" (D20): a solicitação só aparece com os documentos liberados
    const pront = GUIAS.find((x) => x.id === 'prontuario')!;
    expect([pront.ajuda.resumo, ...pront.ajuda.secoes.flatMap((s) => s.itens), ...pront.passos.map((p) => p.texto)].filter((t) => /documento/i.test(t))).toEqual([]);
  });
  it('Plano 22 (T10b, EP-D52): o guia "prescricao" cobre as telas de /painel/prescricao; "configuracoes" sobe (+1) e o passo dos cartões cita "Prescrição"; o de documentos cita os diálogos da receita', () => {
    const g = GUIAS.find((x) => x.id === 'prescricao')!;
    expect(g.versao).toBe(1);
    for (const r of ['/painel/prescricao/itens', '/painel/prescricao/itens/novo', `/painel/prescricao/itens/${UUID}`, '/painel/prescricao/modelos', `/painel/prescricao/modelos/${UUID}`]) {
      expect(guiaDaRota(r)?.id, r).toBe('prescricao');
    }
    expect(g.passos.map((p) => p.alvo)).toEqual(['secoes-prescricao', 'novo-item-salvo']);
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBeGreaterThanOrEqual(12); // Plano 22 (T10b): o cartão "Prescrição" (+1 sobre a 11 do Plano 25, no rebase); 13 desde o Plano 28 (abaixo)
    expect(config.passos.find((p) => p.alvo === 'cartoes-configuracoes')?.texto).toContain('"Prescrição"');
    const docs = GUIAS.find((x) => x.id === 'documentos')!.ajuda.secoes.flatMap((s) => s.itens).join(' ');
    for (const b of ['"Salvar item"', '"Adicionar item salvo"', '"Salvar como modelo"', '"Carregar modelo"']) expect(docs, b).toContain(b);
  });

  // Plano 23 (T12): cada guia sobe UMA vez no PR, sobre a versão da main (58904ef): configuracoes 9→10 (AG-D55),
  // financeiro 1→2, pacientes 2→3 (filtro de local, T11) e prontuario 4→5 (retorno previsto, T9); agenda e horarios sobem
  // sobre as do PR 2 (#86: agenda 3, a visão Mês; horarios 2, o local da regra): agenda 3→4 e horarios 2→3. O boas-vindas
  // (5, Plano 26: "Relatórios" no menu) e o guia dos Relatórios (1, Plano 26 PR 1) não mudam no Plano 23.
  it('Plano 23: as versões sobem uma vez sobre a main (e sobre o PR 2), sem mexer nas do Plano 26', () => {
    const versao = (id: string) => GUIAS.find((x) => x.id === id)!.versao;
    expect({ agenda: versao('agenda'), horarios: versao('horarios'), configuracoes: versao('configuracoes'), financeiro: versao('financeiro'), pacientes: versao('pacientes'), prontuario: versao('prontuario'), boasVindas: versao(ID_BOAS_VINDAS), relatorios: versao('relatorios') }).toEqual({
      agenda: 5, // 5 = a tela nova da agenda (31/12/2026)
      horarios: 3,
      configuracoes: 19, // 19 = PD-135 (a pesquisa de satisfação); 18 no fechamento do Plano 26 (o cartão "Equipe"); 17 com 17 com a USDA no resumo do cartão "Alimentos" (Plano 19, seed, +1 sobre a main); 16 com o "Google Agenda" do Plano 29; 15 com a biblioteca do plano do Plano 19 (+1 sobre a main, no rebase); 14 com o "Formulários para imprimir" do Plano 29; 13 com o "Site profissional" do Plano 28; 10 no Plano 23; 11 com o cartão "Atendimento por mensagens" do Plano 25; 12 com o "Prescrição" do Plano 22
      financeiro: 3, // 3 no fechamento do Plano 26 (a permissão do Financeiro da recepção); 2 no Plano 23
      pacientes: 4, // 3 no Plano 23; 4 na T9 do Plano 26 (o convite enviado pela nutricionista, com o e-mail conferido)
      prontuario: 5,
      boasVindas: 8, // 7 no Plano 29 ("Tarefas"); 5 no Plano 26 ("Relatórios" no menu); 6 no Plano 25 ("Mensagens" no menu, no lugar de "Dúvidas dos pacientes")
      relatorios: 3, // 1 no PR 1; 2 na T11 (o filtro de local e a recepção); 3 = PD-135 (a aba Satisfação (NPS))
    });
  });
  it('Plano 23: o guia da Agenda — local na Nova consulta, filtros, legenda, abas, Solicitações com a ressalva da chave, Aniversariantes e Locais', () => {
    const g = GUIAS.find((x) => x.id === 'agenda')!;
    for (const r of ['/painel/agenda', '/painel/agenda/nova', '/painel/agenda/locais', '/painel/agenda/solicitacoes', '/painel/agenda/aniversariantes', '/painel/agenda/pendencias', `/painel/agenda/consultas/${UUID}`]) {
      expect(guiaDaRota(r)?.id, r).toBe('agenda');
    }
    expect(guiaDaRota('/painel/agenda/imprimir')).toBeNull(); // SEM_AJUDA
    expect(g.passos.map((p) => p.alvo)).toEqual(['periodo-agenda', 'nova-consulta', 'filtros-agenda', 'legenda-agenda', 'abas-agenda', 'fila-solicitacoes', 'lista-aniversariantes', 'locais-agenda', undefined]);
    expect(g.passos.find((p) => p.alvo === 'nova-consulta')?.texto).toContain('local');
    expect(g.passos.find((p) => p.alvo === 'nova-consulta')?.texto).not.toMatch(/presencial ou online/);
    // a aba "Solicitações" só aparece com a chave ligada (ou pedido pendente): todo texto que a cita traz a ressalva
    const RESSALVA = 'Se você ligar "Confirmar os pedidos antes de marcar" em Horários';
    for (const id of ['abas-agenda', 'fila-solicitacoes']) expect(g.passos.find((p) => p.alvo === id)?.texto, id).toContain(RESSALVA);
    const passoAPasso = g.ajuda.secoes.find((s) => s.titulo === 'Passo a passo')!.itens;
    expect(passoAPasso.find((i) => i.includes('"Solicitações"'))).toMatch(/^Se você ligar "Confirmar os pedidos antes de marcar" em Horários/);
    expect(passoAPasso.join(' ')).toContain('"Imprimir ou salvar em PDF"');
    expect(passoAPasso.join(' ')).toContain('"Aniversariantes"');
  });
  it('Plano 23: o guia de Horários fala do local (não mais da modalidade) e da chave dos pedidos, com o alvo novo', () => {
    const g = GUIAS.find((x) => x.id === 'horarios')!;
    expect(JSON.stringify(g)).not.toMatch(/modalidade/i);
    expect(g.passos.map((p) => p.alvo)).toEqual(['regras-horario', 'pedidos-consulta', 'bloqueios-horario']);
    expect(g.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('"Confirmar os pedidos antes de marcar"');
  });
  it('Plano 23: Configurações cita os locais de atendimento (resumo e cartões); Financeiro e Pacientes, o filtro de local; o prontuário, o retorno previsto', () => {
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.ajuda.resumo).toContain('locais de atendimento');
    expect(config.passos.find((p) => p.alvo === 'cartoes-configuracoes')?.texto).toContain('"Locais de atendimento"');
    const fin = GUIAS.find((x) => x.id === 'financeiro')!;
    expect(fin.passos.find((p) => p.alvo === 'financeiro-filtros')?.texto).toContain('local');
    expect(fin.passos.find((p) => p.alvo === 'financeiro-relatorios')?.texto).toContain('local');
    expect(fin.passos.find((p) => p.alvo === 'financeiro-csv')?.texto).toContain('"Local dos lançamentos"');
    expect(GUIAS.find((x) => x.id === 'pacientes')!.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('"Local"');
    expect(GUIAS.find((x) => x.id === 'prontuario')!.ajuda.secoes.flatMap((s) => s.itens).join(' ')).toContain('"Retorno previsto (opcional)"');
  });
});

describe('Plano 26 (T7): o guia da Equipe', () => {
  it('a Equipe tem guia próprio (`equipe`, v1), antes do de Configurações, com os dois passos da spec', () => {
    expect(guiaDaRota('/painel/configuracoes/equipe')?.id).toBe('equipe');
    expect(guiaDaRota('/painel/configuracoes')?.id).toBe('configuracoes');
    expect(guiaDaRota('/painel/configuracoes/perfil')?.id).toBe('configuracoes');
    const ids = GUIAS.map((g) => g.id);
    expect(ids.indexOf('equipe')).toBeLessThan(ids.indexOf('configuracoes'));
    const g = GUIAS.find((x) => x.id === 'equipe')!;
    expect(g.versao).toBe(1);
    expect(g.passos.map((p) => [p.alvo, p.texto])).toEqual([
      ['convidar', 'Convide a pessoa da recepção. Ela cuida da agenda e do cadastro e não vê dados de saúde.'],
      ['permissao-financeiro', 'Marque se ela também cuida do Financeiro.'],
    ]);
  });
});

describe('Plano 26 (RE-D52, T11b): o guia da Equipe volta ao manual com a Equipe ligada', () => {
  it.runIf(EQUIPE_LIGADA)('com EQUIPE_LIGADA = true: o guia está no manual da nutricionista, antes do de Configurações, e nunca no da recepção', () => {
    const ids = guiasDoPapel('nutri').map((g) => g.id);
    expect(ids).toContain('equipe');
    expect(ids.indexOf('equipe')).toBeLessThan(ids.indexOf('configuracoes'));
    expect(guiasDoPapel('recepcao').map((g) => g.id)).not.toContain('equipe');
  });
  it('desligada (o teste liga e desliga a constante), o guia sai de guiasDoPapel mas continua em GUIAS', () => {
    equipe.ligada = false;
    try {
      expect(guiasDoPapel('nutri').map((g) => g.id)).not.toContain('equipe');
      expect(GUIAS.map((g) => g.id)).toContain('equipe');
      expect(guiasDoPapel('nutri').map((g) => g.id)).toEqual(GUIAS.filter((g) => papeisDoGuia(g).includes('nutri') && g.id !== 'equipe').map((g) => g.id));
    } finally {
      equipe.ligada = null;
    }
  });
});

describe('Plano 26 (T8, RE-D42): manual guiado por papel', () => {
  const PROIBIDAS_NA_RECEPCAO = [/Configura[çc][õo]es/i, /Realizada/i, /Iniciar atendimento/i, /Ver bloqueados/i, /etiqueta/i, /\barquivar\b/i];
  const textosDe = (g: (typeof GUIAS)[number]) => [g.titulo, g.ajuda.resumo, ...g.ajuda.secoes.flatMap((s) => [s.titulo, ...s.itens]), ...g.passos.flatMap((p) => [p.titulo, p.texto])];
  const daRecepcao = GUIAS.filter((g) => papeisDoGuia(g).includes('recepcao'));

  it('sem `papeis`, o guia é só da nutricionista; o boas-vindas é só dela e o Início da recepção tem o tour próprio', () => {
    const boasVindas = GUIAS.find((g) => g.id === ID_BOAS_VINDAS)!;
    expect(papeisDoGuia(boasVindas)).toEqual(['nutri']);
    expect(guiaDaRota('/painel', 'nutri')?.id).toBe(ID_BOAS_VINDAS);
    expect(guiaDaRota('/painel')?.id).toBe(ID_BOAS_VINDAS); // padrão: a nutricionista
    expect(guiaDaRota('/painel', 'recepcao')?.id).toBe('recepcao-inicio');
    expect(ID_TOUR_DO_INICIO).toEqual({ nutri: ID_BOAS_VINDAS, recepcao: 'recepcao-inicio' });
    for (const g of GUIAS.filter((x) => !x.papeis)) expect(papeisDoGuia(g), g.id).toEqual(['nutri']);
  });
  it('o guia `recepcao-inicio` (v1, só da recepção, em /painel) aponta para alvos do Início dela e do cabeçalho', () => {
    const g = GUIAS.find((x) => x.id === 'recepcao-inicio')!;
    expect(g).toMatchObject({ versao: 2, papeis: ['recepcao'] }); // v2: + o passo "Buscar" (Plano 28, T10b)
    expect(g.padrao.test('/painel')).toBe(true);
    expect(g.padrao.test('/painel/agenda')).toBe(false);
    const alvos = g.passos.flatMap((p) => (p.alvo ? [p.alvo] : []));
    expect(alvos).toEqual(expect.arrayContaining(['menu', 'busca', 'agenda-hoje', 'presenca']));
    expect(alvos.filter((a) => !['menu', 'busca', 'agenda-hoje', 'presenca', 'tema', 'ajuda', 'conta'].includes(a))).toEqual([]);
    // T10b: o passo da recepção fala só do que ela acha (pacientes e telas), nunca de conteúdos nem modelos
    const busca = g.passos.find((p) => p.alvo === 'busca')!;
    expect(busca.texto).toMatch(/pacientes e telas/);
    expect(busca.texto).not.toMatch(/conte[úu]dos|modelos/i);
    expect(GUIAS.at(-1)?.id).toBe('financeiro'); // o Financeiro continua o último
  });
  it('a recepção não vê nenhum guia clínico nem da nutricionista: só os `recepcao-*` e o dos Relatórios (que é dos dois papéis, T11)', () => {
    const ids = guiasDoPapel('recepcao').map((g) => g.id);
    expect(ids).toEqual(['relatorios', 'recepcao-inicio', 'recepcao-pacientes', 'recepcao-cadastro', 'recepcao-agenda', 'recepcao-financeiro', 'recepcao-seguranca']); // o índice do manual dela, exato (T9: pacientes e cadastro; T10: agenda; T11b: Financeiro)
    expect(ids.filter((id) => !id.startsWith('recepcao-'))).toEqual(['relatorios']);
    expect(guiaDaRota('/painel/pacientes', 'recepcao')?.id).toBe('recepcao-pacientes');
    expect(guiaDaRota('/painel/pacientes/novo', 'recepcao')?.id).toBe('recepcao-pacientes');
    expect(guiaDaRota(`/painel/cadastro/${UUID}`, 'recepcao')?.id).toBe('recepcao-cadastro');
    expect(guiaDaRota(`/painel/cadastro/${UUID}/consultas`, 'recepcao')?.id).toBe('recepcao-cadastro');
    expect(guiaDaRota(`/painel/cadastro/${UUID}`)).toBeNull(); // a nutricionista: SEM_AJUDA
    for (const rota of ['/painel/agenda', '/painel/agenda/nova', '/painel/agenda/pendencias', '/painel/agenda/solicitacoes', '/painel/agenda/imprimir', `/painel/agenda/consultas/${UUID}`]) expect(guiaDaRota(rota, 'recepcao')?.id, rota).toBe('recepcao-agenda');
    for (const rota of ['/painel/agenda/horarios', '/painel/agenda/locais', '/painel/agenda/aniversariantes']) expect(guiaDaRota(rota, 'recepcao'), rota).toBeNull(); // só da nutricionista
    for (const rota of [`/painel/pacientes/${UUID}`, `/painel/pacientes/${UUID}/plano-alimentar`, '/painel/diarios', '/painel/configuracoes', '/painel/financeiro/configuracoes'])
      expect(guiaDaRota(rota, 'recepcao'), rota).toBeNull();
    for (const rota of ['/painel/financeiro', '/painel/financeiro/lancamentos', '/painel/financeiro/lancamentos/novo', `/painel/financeiro/lancamentos/${UUID}`, '/painel/financeiro/pendencias', `/painel/financeiro/pendencias/${UUID}`, '/painel/financeiro/relatorios'])
      expect(guiaDaRota(rota, 'recepcao')?.id, rota).toBe('recepcao-financeiro');
    for (const rota of ['/painel/relatorios', '/painel/relatorios/agenda', '/painel/relatorios/financeiro']) expect(guiaDaRota(rota, 'recepcao')?.id, rota).toBe('relatorios');
    expect(guiaDaRota('/conta/seguranca', 'recepcao')?.id).toBe('recepcao-seguranca');
    expect(guiasDoPapel('nutri').map((g) => g.id)).not.toContain('recepcao-inicio');
  });
  it.each(daRecepcao.map((g) => [g.id]))('o guia %s, que a recepção vê, não cita Configurações, Realizada, Iniciar atendimento, Ver bloqueados, Etiqueta nem Arquivar', (id) => {
    const textos = textosDe(GUIAS.find((g) => g.id === id)!);
    for (const p of PROIBIDAS_NA_RECEPCAO) expect(textos.filter((t) => p.test(t)), `${id}: ${p}`).toEqual([]);
  });
  it('todo chamador de guiaDaRota fora dos testes passa o papel da sessão (o padrão `nutri` é só para os testes antigos)', () => {
    const fontes = ['src', 'scripts']
      .flatMap((p) => readdirSync(path.resolve(p), { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && /\.tsx?$/.test(d.name) && !/\.test\.tsx?$/.test(d.name)).map((d) => path.join(d.parentPath, d.name)))
      .filter((f) => !f.endsWith(path.join('modules', 'ajuda', 'conteudo.ts')));
    const chamadas = fontes.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\bguiaDaRota\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].map((m) => ({ f: path.relative(process.cwd(), f), args: m[1] })));
    expect(chamadas.length).toBeGreaterThan(0);
    expect(chamadas.filter((c) => !c.args.includes(',')).map((c) => `${c.f}: guiaDaRota(${c.args})`)).toEqual([]);
  });
  it('Plano 28 (T5): o guia do site vale no editor e na prévia; Configurações sobe para 13 com o site profissional no resumo (14 com o Plano 29)', () => {
    expect(guiaDaRota('/painel/site')?.id).toBe('site');
    expect(guiaDaRota('/painel/site/previa')?.id).toBe('site');
    expect(guiaDaRota('/painel/sitex')).toBeNull();
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBeGreaterThanOrEqual(13); // 13 = +1 exato sobre a main (12) com o cartão "Site profissional"; 14 com o Plano 29
    expect(config.ajuda.resumo).toContain('site profissional');
    expect(GUIAS.find((x) => x.id === 'site')!.passos.map((p) => p.alvo)).toEqual(['site-situacao', 'site-foto', 'site-editor', 'site-publicar', 'site-abas']);
  });
  it('Plano 28 (T6b): na prévia os alvos do editor não existem e os passos abrem no centro — nenhum passo diz "aqui"', () => {
    const g = GUIAS.find((x) => x.id === 'site')!;
    expect(g.versao).toBe(1); // o guia ainda não está na main
    for (const p of g.passos) expect(p.texto).not.toMatch(/\baqui\b/i);
    expect(g.passos.find((p) => p.alvo === 'site-situacao')!.texto).toMatch(/^No topo do editor, /);
    expect(g.passos.find((p) => p.alvo === 'site-editor')!.texto).toMatch(/^No editor, /);
  });

  it('Plano 29 (T7): "Formulários para imprimir" tem guia próprio (versão 1, antes de "configuracoes") com a guarda do papel preenchido; "modelos" e "configuracoes" sobem (+1)', () => {
    const g = GUIAS.find((x) => x.id === 'formularios')!;
    expect(g.versao).toBe(1);
    expect(GUIAS.findIndex((x) => x.id === 'formularios')).toBeLessThan(GUIAS.findIndex((x) => x.id === 'configuracoes'));
    expect(guiaDaRota('/painel/configuracoes/formularios')?.id).toBe('formularios');
    expect(guiaDaRota('/painel/configuracoes/perfil')?.id).toBe('configuracoes');
    expect(g.passos.map((p) => p.alvo)).toEqual(['formularios-anamnese', 'formularios-avaliacao', undefined]);
    // provisório (revisão de normas da T6): a ficha preenchida faz parte do prontuário e o papel fica guardado
    const guarda = 'Guarde a ficha preenchida junto do prontuário: ela faz parte dele. Escanear não dispensa o papel.';
    expect(g.passos.map((p) => p.texto)).toContain(guarda);
    expect(g.ajuda.secoes.flatMap((s) => s.itens)).toContain(guarda);
    expect(g.ajuda.resumo).toContain('não levam nenhum dado de paciente');
    const modelos = GUIAS.find((x) => x.id === 'modelos')!;
    expect(modelos.versao).toBe(4); // 4 = BB-14 (a Biblioteca NutriDeby no ar)
    expect(modelos.passos.find((p) => p.alvo === 'imprimir-em-branco')?.texto).toContain('"Imprimir em branco"');
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.versao).toBe(19); // 19 = PD-135 (a pesquisa de satisfação); 18 = fechamento do Plano 26 (o cartão "Equipe"); +1 sobre a main (17 USDA, Plano 19 seed; Plano 28 fechou em 13; 14 "Formulários"; 15 Plano 19; 16 com o "Google Agenda")
    expect(config.passos.find((p) => p.alvo === 'cartoes-configuracoes')?.texto).toContain('"Formulários para imprimir"');
  });

  // Fechamento do Plano 21 (T12): o guia sobe UMA vez, sobre a versão da main (4b9aa0f5)
  it('Fechamento do Plano 21 (T12): "avaliacao-fisica" v3 cita fotos, anexos, "Comparar fotos" e "Energia para o objetivo", sem promessa de diagnóstico', () => {
    const af = textosDoGuia(GUIAS.find((x) => x.id === 'avaliacao-fisica')!).join(' ');
    for (const b of ['"Fotos e anexos"', '"Comparar fotos"', '"Energia para o objetivo"']) expect(af, b).toContain(b);
    expect(af).not.toMatch(/diagnóstic|laudo clínico|trata(r|mento) de/i);
  });
  // Ligação da P-08 (13/12/2026): o guia sobe UMA vez, sobre a versão da main (3), e diz o que a tela do gasto passou a trazer
  it('Ligação do gasto: "avaliacao-fisica" v4 lista as fórmulas liberadas e o que segue fora, sem promessa de conduta', () => {
    const af = textosDoGuia(GUIAS.find((x) => x.id === 'avaliacao-fisica')!).join(' ');
    for (const b of ['Katch-McArdle', 'EER (IOM 2005 e NASEM 2023)', 'Tinsley', '"Nível de atividade"', '"Atividades físicas"', '"Fator de injúria"']) expect(af, b).toContain(b);
    expect(af).not.toContain('Algumas fórmulas, atividades físicas, fatores e ferramentas só aparecem');
    expect(af).not.toMatch(/diagnóstic|recomend|\bideal\b/i);
  });
  // Aba Composição (14/12/2026): o guia sobe UMA vez, sobre a versão da main (4)
  it('Aba Composição: "avaliacao-fisica" v5 descreve a aba sem classificação nem promessa de conduta', () => {
    const af = textosDoGuia(GUIAS.find((x) => x.id === 'avaliacao-fisica')!).join(' ');
    expect(af).toContain('A aba Composição mostra');
    expect(af).toContain('sem classificação');
    expect(af).toContain('mesmo método e da mesma fase da vida');
    expect(af).not.toMatch(/diagnóstic|recomend|\bideal\b/i);
    expect(guiaDaRota(`/painel/pacientes/${UUID}/composicao`)?.id).toBe('avaliacao-fisica');
  });
  // Fechamento do Plano 26 (T12): cada guia sobe UMA vez, sobre a versão da main (4b9aa0f5)
  it('Fechamento do Plano 26 (T12): "configuracoes" v18 cita a "Equipe"; "financeiro" v3 cita a permissão da recepção; a Segurança da nutricionista não muda', () => {
    const config = GUIAS.find((x) => x.id === 'configuracoes')!;
    expect(config.ajuda.resumo).toContain('equipe (convite e acessos da recepção)');
    expect(config.passos.find((p) => p.alvo === 'cartoes-configuracoes')?.texto).toContain('"Equipe"');
    const fin = GUIAS.find((x) => x.id === 'financeiro')!;
    expect(fin.ajuda.resumo).toContain('Equipe');
    expect(textosDoGuia(fin).join(' ')).toContain('"Permitir acesso ao Controle Financeiro"');
    // a Segurança da nutricionista não muda (RE-D20): a recepção tem a dela
    expect(GUIAS.find((x) => x.id === 'seguranca')!.versao).toBe(1);
  });
});

describe('Plano 21B (T11, US-648, RN-666, LB-D31): o item da leitura do relatório da balança no guia avaliacao-fisica', () => {
  const guia = () => GUIAS.find((g) => g.id === 'avaliacao-fisica')!;
  const perguntas = () => guia().ajuda.secoes.find((x) => x.titulo === 'Perguntas comuns')!.itens;

  it('o item cita só nomes que existem na tela e não promete diagnóstico, meta nem conduta', () => {
    const citados = [...ITEM_GUIA_LEITURA_BIA.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(citados).toEqual(['Ler o relatório da balança com IA', 'Composição corporal', 'Bioimpedância', 'Laudo do equipamento']);
    const fonte = readFileSync('src/modules/pacientes/antropometria-constantes.ts', 'utf8');
    for (const c of citados) expect(fonte, c).toContain(c);
    expect(MSG_LEITURA_BIA.titulo).toBe(citados[0]);
    expect(ITEM_GUIA_LEITURA_BIA.length).toBeLessThanOrEqual(300);
    expect(ITEM_GUIA_LEITURA_BIA).not.toMatch(/diagn[óo]stic|recomend|\bideal\b|\bmeta\b/i);
  });

  it('ligada a função, o item entra em "Perguntas comuns" sem subir a versão por si (a 4 vem da ligação do gasto) e sem passo de tour para o painel', () => {
    expect(LEITURA_BIOIMPEDANCIA.liberada).toBe(true); // PR 4: ligada, e o guia diz o que a tela mostra
    expect(perguntas()).toContain(ITEM_GUIA_LEITURA_BIA);
    expect(guia().versao).toBe(6); // 3 do Plano 21 + 1 da ligação das fórmulas de gasto (13/12/2026) + a Entrega 1 (5) + o relatório de composição em PDF (6); o item da BIA não subiu a versão
    expect(guia().passos.map((p) => p.alvo)).not.toContain('leitura-bia');
  });
});


describe('PD-134 (Opção A, 15/12/2026): "Avisar por WhatsApp" no guia do plano alimentar', () => {
  it('versão 4, item novo em "Perguntas comuns" que cita o botão da tela, o limite de 6 h e a ausência de dado de saúde; sem passo novo', async () => {
    const { MSG_AVISO_PLANO_WHATSAPP } = await import('@/modules/notificacoes/aviso-plano');
    const g = GUIAS.find((x) => x.id === 'plano-alimentar')!;
    expect(g.versao).toBe(6); // 6 = a tela nova do editor (31/12/2026); 5 = BB-14
    const item = g.ajuda.secoes.find((s) => s.titulo === 'Perguntas comuns')!.itens.find((i) => i.startsWith('"Avisar por WhatsApp"'))!;
    expect(item).toBeTruthy();
    expect(item).toContain(`"${MSG_AVISO_PLANO_WHATSAPP.botao}"`);
    expect(item).toContain('6 horas');
    expect(item).toContain('sem nenhum dado de saúde');
    expect(g.passos.map((p) => p.alvo)).toEqual(['editor-plano', 'modo-plano', 'dias-refeicao', 'publicar-plano', 'lembretes-app']);
  });
});

describe('BB-12: a Biblioteca NutriDeby no manual guiado', () => {
  const secao = (id: string) => GUIAS.find((x) => x.id === id)!.ajuda.secoes.find((s) => s.titulo === 'Biblioteca NutriDeby')?.itens.join(' ') ?? '';

  it('as rotas da biblioteca caem nos guias que a explicam', () => {
    for (const r of ['/painel/planos/biblioteca', '/painel/planos/biblioteca/has-1800']) expect(guiaDaRota(r)?.id, r).toBe('modelos');
    for (const r of [`/painel/pacientes/${UUID}/plano-alimentar/biblioteca`, `/painel/pacientes/${UUID}/plano-alimentar/biblioteca/${UUID}`]) {
      expect(guiaDaRota(r)?.id, r).toBe('plano-alimentar');
    }
  });

  it('modelos: o primeiro passo do tour serve às duas abas (na biblioteca não se cria modelo "aqui")', () => {
    const passo = GUIAS.find((x) => x.id === 'modelos')!.passos[0].texto;
    expect(passo).toContain('"Meus modelos"');
    expect(passo).not.toMatch(/um modelo aqui/);
  });

  it('com os planos no ar (BB-14), a seção não fala mais em "quando tiver planos"', () => {
    for (const id of ['modelos', 'plano-alimentar']) expect(secao(id), id).not.toMatch(/tiver planos no ar/);
  });

  it('modelos: as abas, a prévia e a cópia', () => {
    for (const t of ['"Biblioteca NutriDeby"', '"Meus modelos"', '"Ver prévia"', '"Copiar para meus modelos"']) expect(secao('modelos')).toContain(t);
  });

  it('paciente: rascunho a adaptar, alergias sem comparação automática, selo de IA, meta do cálculo e ordem que não esconde', () => {
    const t = secao('plano-alimentar');
    for (const trecho of [
      '"Usar plano da biblioteca"',
      '"Usar neste paciente"',
      'sempre um rascunho: adapte ao paciente',
      'O sistema não compara alergias',
      '"Elaborado com apoio de IA e revisado pela nutricionista"',
      'A meta vem do último cálculo de energia do paciente',
      'ordena pela energia mais próxima da meta e não esconde nenhum plano',
    ]) expect(t).toContain(trecho);
  });

  it('paciente com rascunho ou bloqueado: o que a tela oferece no lugar de usar', () => {
    const t = secao('plano-alimentar');
    expect(t).toContain('Se o paciente já tem um rascunho, a prévia oferece "Continuar o rascunho" no lugar de "Usar neste paciente".');
    expect(t).toContain('Para paciente bloqueado, "Usar plano da biblioteca" não aparece.');
  });

  it('modelos: o plano de paciente criado da cópia leva o selo de IA', () => {
    expect(secao('modelos')).toContain('O plano de paciente criado dessa cópia leva o selo "Elaborado com apoio de IA e revisado pela nutricionista".');
  });
});
