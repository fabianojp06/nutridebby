import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { comItem } from '../../../../../../test/formulas';
import { GRUPOS_DE_CIRCUNFERENCIA, IDS_DE_CIRCUNFERENCIA, MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { REFERENCIAS } from '@/modules/pacientes/ferramentas-avaliacao';
import { DOBRAS, PROTOCOLOS, WELTMAN, type Sexo } from '@/modules/pacientes/formulas-composicao';
import type { IaNaLeituraBia } from '@/modules/ia/bioimpedancia/estado';
import { AntropometriaForm } from './antropometria-form';
import { legadosDaAvaliacao, SECOES } from './valores-do-formulario';

// Plano 21 (T5, spec §7): a estrutura do formulário em seções — sem DOM (o repo não tem @testing-library): o foco, a prévia
// no blur e o teclado (CS-330) ficam no E2E. O arquivo é .test.ts (o vitest só inclui *.test.ts), com createElement.
vi.mock('./actions', () => ({}));

const PERFIL = '/painel/pacientes/00000000-0000-4000-8000-0000000000a1/perfil';
type Extra = { sexo?: Sexo | null; dataNascimento?: string | null; modo?: 'nova' | 'edicao'; inicial?: Record<string, string>; legados?: ReturnType<typeof legadosDaAvaliacao> };
const html = (o: Extra = {}) =>
  renderToStaticMarkup(
    createElement(AntropometriaForm, {
      acao: async () => ({}),
      modo: o.modo ?? 'nova',
      hoje: '2026-11-17',
      sexo: o.sexo === undefined ? 'F' : o.sexo,
      dataNascimento: o.dataNascimento === undefined ? '1991-03-10' : o.dataNascimento,
      perfilHref: PERFIL,
      somenteLeitura: false,
      inicial: o.inicial,
      legados: o.legados,
    }),
  );
const comDobras = (extra: Record<string, string> = {}) => ({ data: '2026-11-17', fase: 'adulto', metodo: 'dobras', protocolo: 'jp3', pesoEstimado: 'false', alturaEstimada: 'false', ...extra });
const summaries = (h: string) => [...h.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>/g)].map((m) => m[1]);
const nomes = (h: string, prefixo: string) => [...h.matchAll(new RegExp(`name="(${prefixo}[^"]*)"`, 'g'))].map((m) => m[1]);
const radiosDe = (h: string, nome: string) => [...h.matchAll(new RegExp(`<input[^>]*name="${nome}"[^>]*>`, 'g'))].map((m) => m[0]);

describe('formulário da avaliação em seções (spec §7)', () => {
  it('as seções na ordem da spec, "Medidas básicas" aberta e as outras fechadas na avaliação nova', () => {
    const h = html();
    const titulos = summaries(h).map((s) => /<h3[^>]*>([^<]*)<\/h3>/.exec(s)?.[1]);
    expect(titulos).toEqual(['Medidas básicas', 'Fase da vida', 'Circunferências', 'Diâmetros ósseos', 'Composição corporal', 'Ferramentas', 'Observação']);
    expect(SECOES.map((s) => s.titulo)).toEqual(titulos);
    const details = [...h.matchAll(/<details([^>]*)>/g)].map((m) => /\sopen=""/.test(m[1]));
    expect(details).toEqual([true, false, false, false, false, false, false]);
  });

  it('nada interativo dentro do <summary> (o h3 e a seta em SVG); os atalhos "Ir para …" ficam no conteúdo de "Circunferências"', () => {
    const h = html();
    for (const s of summaries(h)) expect(s).not.toMatch(/<(a|button|input|select|textarea)\b/);
    for (const g of GRUPOS_DE_CIRCUNFERENCIA) {
      expect(h).toContain(`href="#grupo-${g.grupo}"`);
      expect(h).toContain(`>Ir para ${g.rotulo}</a>`);
      // o alvo do atalho: o legend do grupo, focável por script
      expect(h).toMatch(new RegExp(`<legend id="grupo-${g.grupo}" tabindex="-1"[^>]*>${g.rotulo}</legend>`));
    }
  });

  it('os grupos na ordem (membros superiores, tronco, membros inferiores) e os 20 campos de circunferência com os names de IDS_DE_CIRCUNFERENCIA', () => {
    const h = html();
    expect([...h.matchAll(/<legend id="grupo-([a-z_]+)"/g)].map((m) => m[1])).toEqual(['membros_superiores', 'tronco', 'membros_inferiores']);
    const circ = nomes(h, 'circ_');
    expect(circ).toEqual(IDS_DE_CIRCUNFERENCIA.map((id) => `circ_${id}`));
    expect(circ).toHaveLength(20);
    // os ids antigos (RN-331) não existem no formulário novo
    for (const antigo of ['circ_braco', 'circ_coxa', 'circ_panturrilha']) expect(h).not.toContain(`name="${antigo}"`);
    for (const id of IDS_DE_CIRCUNFERENCIA) expect(h).toMatch(new RegExp(`<input[^>]*name="circ_${id}"[^>]*inputMode="decimal"|<input[^>]*inputMode="decimal"[^>]*name="circ_${id}"`));
  });

  it('cada medida com lado é um fieldset com legend e "Direito"/"Esquerdo" lado a lado (grid de 2 colunas, também a 360 px)', () => {
    const h = html();
    for (const g of GRUPOS_DE_CIRCUNFERENCIA) {
      for (const m of g.medidas.filter((x) => x.comLado)) {
        const bloco = new RegExp(`<fieldset[^>]*><legend[^>]*>${m.rotulo}</legend><div class="grid grid-cols-2 gap-2">([\\s\\S]*?)</div></fieldset>`).exec(h);
        expect(bloco, m.rotulo).not.toBeNull();
        expect(bloco![1]).toContain(`<label for="circ_${m.prefixo}_d" class="block text-sm">Direito</label>`);
        expect(bloco![1]).toContain(`<label for="circ_${m.prefixo}_e" class="block text-sm">Esquerdo</label>`);
      }
    }
  });

  it('método em radiogroup com "Nenhum", "Dobras cutâneas" e "Bioimpedância" (o Weltman só validado) e o role="status" sempre montado', async () => {
    const h = html();
    expect(h).toMatch(/<fieldset role="radiogroup" data-guia="metodo-avaliacao"[^>]*><legend[^>]*>Método<\/legend>/);
    expect(radiosDe(h, 'metodo').map((r) => /value="([^"]+)"/.exec(r)![1])).toEqual(['nenhum', 'dobras', 'bioimpedancia', 'weltman']);
    // desligado, o Weltman some do seletor
    await comItem([WELTMAN], 'weltman', { validada: false }, () => {
      expect(radiosDe(html(), 'metodo').map((r) => /value="([^"]+)"/.exec(r)![1])).toEqual(['nenhum', 'dobras', 'bioimpedancia']);
    });
    expect(h).toContain(MSG_ANTROPO.metodoUnico);
    // o da troca de método (vazio) e o do sucesso do formulário (vazio)
    expect(h.match(/<p role="status"[^>]*><\/p>/g)).toHaveLength(2);
  });

  it('protocolos: só os validados, com o rótulo por sexo; as 9 dobras sempre visíveis, com "usada neste protocolo" nas do protocolo', async () => {
    const h = html({ inicial: comDobras() });
    expect(radiosDe(h, 'protocolo').map((r) => /value="([^"]+)"/.exec(r)![1])).toEqual(PROTOCOLOS.filter((p) => p.validada).map((p) => p.id));
    expect(h).toContain('Jackson, Pollock e Ward, 3 dobras (1980)');
    expect(h).not.toContain('Petroski'); // Petroski segue desligado (a equação da mulher diverge das reproduções publicadas)
    expect(nomes(h, 'dobra_')).toEqual(DOBRAS.map((d) => `dobra_${d.id}`));
    expect(h.match(/>usada neste protocolo</g)).toHaveLength(3); // JP 3 da mulher: tríceps, supra-ilíaca e coxa
    expect(h).toMatch(/aria-describedby="dobra_triceps-usada"/);
    expect(h).toContain(MSG_ANTROPO.conversao);
    await comItem(PROTOCOLOS, 'petroski4', { validada: true }, () => {
      expect(radiosDe(html({ inicial: comDobras() }), 'protocolo').map((r) => /value="([^"]+)"/.exec(r)![1])).toContain('petroski4');
    });
  });

  it('sem sexo ou nascimento: semCadastro acima do seletor de método, com o link para o Perfil; protocolos desabilitados sem o rótulo por sexo; fase Adulto', () => {
    for (const o of [{ sexo: null }, { dataNascimento: null }] as const) {
      const h = html({ ...o, inicial: comDobras() });
      const i = h.indexOf(MSG_ANTROPO.semCadastro);
      expect(i).toBeGreaterThan(-1);
      expect(i).toBeLessThan(h.indexOf('data-guia="metodo-avaliacao"'));
      expect(h).toContain(`href="${PERFIL}"`);
      for (const r of radiosDe(h, 'protocolo')) {
        expect(r).toMatch(/\sdisabled=""/);
        expect(r).toContain('aria-describedby="sem-cadastro"');
      }
      expect(h).not.toContain('(1978)');
      expect(h).not.toContain('(1980)');
      expect(h).toContain('Jackson-Pollock, 3 dobras');
    }
    // a avaliação nova sem nascimento começa em Adulto
    const nova = html({ dataNascimento: null });
    expect(radiosDe(nova, 'fase').find((r) => r.includes('value="adulto"'))).toMatch(/\schecked=""/);
  });

  it('revisão (T5-01): avaliação NOVA sem cadastro: "Dobras cutâneas" desabilitada com aria-describedby="sem-cadastro"', () => {
    for (const o of [{ sexo: null }, { dataNascimento: null }] as const) {
      const dobras = radiosDe(html(o), 'metodo').find((r) => r.includes('value="dobras"'))!;
      expect(dobras).toMatch(/\sdisabled=""/);
      expect(dobras).toContain('aria-describedby="sem-cadastro"');
      expect(radiosDe(html(o), 'metodo').find((r) => r.includes('value="bioimpedancia"'))).not.toMatch(/\sdisabled=""/);
    }
    expect(radiosDe(html(), 'metodo').find((r) => r.includes('value="dobras"'))).not.toMatch(/\sdisabled=""/);
  });

  it('revisão (T5-01): EDIÇÃO sem cadastro com dobras: o método fica, o protocolo gravado vai oculto e o legend do protocolo recebe o foco do erro', () => {
    const inicial = comDobras({ pesoKg: '70', alturaCm: '175', updatedAt: '2026-09-01T12:00:00.000Z' });
    const h = html({ modo: 'edicao', dataNascimento: null, inicial });
    expect(radiosDe(h, 'metodo').find((r) => r.includes('value="dobras"'))).not.toMatch(/\sdisabled=""/);
    expect(h).toContain('<input type="hidden" name="protocolo" value="jp3"/>');
    for (const r of radiosDe(h, 'protocolo').filter((x) => !x.includes('type="hidden"'))) expect(r).toMatch(/\sdisabled=""/);
    expect(h).toMatch(/<legend id="protocolo-legenda" tabindex="-1"[^>]*>Protocolo<\/legend>/);
    // com cadastro, nada oculto (o radio marcado é enviado)
    expect(html({ modo: 'edicao', inicial })).not.toContain('type="hidden" name="protocolo"');
  });

  it('revisão (T5, adiado para a T8): EDIÇÃO sem cadastro de avaliação que não é de dobras: "Dobras cutâneas" desabilitada com o motivo (sem protocolo gravado, ficaria presa em "Protocolo indisponível.")', () => {
    const inicial = { data: '2026-11-17', fase: 'adulto', metodo: 'bioimpedancia', pesoEstimado: 'false', alturaEstimada: 'false', pesoKg: '70', alturaCm: '175', updatedAt: '2026-09-01T12:00:00.000Z' };
    for (const o of [{ sexo: null }, { dataNascimento: null }] as const) {
      const h = html({ ...o, modo: 'edicao', inicial });
      const dobras = radiosDe(h, 'metodo').find((r) => r.includes('value="dobras"'))!;
      expect(dobras).toMatch(/\sdisabled=""/);
      expect(dobras).toContain('sem-cadastro');
      expect(radiosDe(h, 'metodo').find((r) => r.includes('value="bioimpedancia"'))).not.toMatch(/\sdisabled=""/);
      expect(h).not.toContain('type="hidden" name="protocolo"');
    }
    // com cadastro, a edição oferece Dobras
    expect(radiosDe(html({ modo: 'edicao', inicial }), 'metodo').find((r) => r.includes('value="dobras"'))).not.toMatch(/\sdisabled=""/);
  });

  it('"Gestante": some com sexo M; desabilitada com o motivo sem sexo; com sexo F, habilitada (C-331, patients.sexo)', () => {
    expect(radiosDe(html({ sexo: 'M' }), 'fase').map((r) => /value="([^"]+)"/.exec(r)![1])).toEqual(['adulto', 'idoso']);
    const semSexo = radiosDe(html({ sexo: null }), 'fase').find((r) => r.includes('value="gestante"'))!;
    expect(semSexo).toMatch(/\sdisabled=""/);
    expect(semSexo).toContain('aria-describedby="fase-gestante-motivo"');
    expect(html({ sexo: null })).toContain(MSG_ANTROPO.gestanteSemSexo);
    expect(radiosDe(html(), 'fase').find((r) => r.includes('value="gestante"'))).not.toMatch(/\sdisabled=""/);
  });

  it('gestante: idade gestacional, a DUM sem name (não é enviada) e o peso antes da gestação; dobras desabilitadas com o motivo', () => {
    const h = html({ inicial: { data: '2026-11-17', fase: 'gestante', metodo: 'nenhum' } });
    expect(h).toContain('name="igSemanas"');
    expect(h).toContain('name="igDias"');
    expect(h).toContain('name="pesoPreGestacionalKg"');
    expect(h).toMatch(/<input id="dum" type="date"(?![^>]*name=)[^>]*>/);
    const dobras = radiosDe(h, 'metodo').find((r) => r.includes('value="dobras"'))!;
    expect(dobras).toMatch(/\sdisabled=""/);
    expect(dobras).toContain('aria-describedby="metodo-gestante"');
    expect(h).toContain(MSG_ANTROPO.gestanteSemDobras);
  });

  it('ferramentas: sem referência validada, nenhuma (e nada de "Estimar"); validadas, "Estimar altura"/"Estimar peso" com os campos estimativa_* e "Usar valor estimado"', async () => {
    const lista = Object.values(REFERENCIAS);
    // IMC, Lipschitz, RCQ, faixa de peso e Mosteller foram ligados na P-08 (13/12/2026): para ver "nenhuma", desliga-se as cinco
    const desligar = (ids: string[], fn: () => void): void | Promise<void> => (ids.length ? comItem(lista, ids[0]!, { validada: false }, () => desligar(ids.slice(1), fn)) : fn());
    await desligar(['imc_oms', 'imc_lipschitz', 'rcq_oms', 'faixa_peso', 'mosteller'], () => {
      const h = html();
      expect(h).toContain(MSG_ANTROPO.tela.semFerramentas);
      expect(h).not.toContain(MSG_ANTROPO.estimarAltura);
    });
    expect(html()).not.toContain(MSG_ANTROPO.tela.semFerramentas);
    await comItem(lista, 'chumlea_altura', { validada: true }, () =>
      comItem(lista, 'chumlea_peso', { validada: true }, () => {
        const v = html();
        expect(v).toContain(`>${MSG_ANTROPO.estimarAltura}</legend>`);
        expect(v).toContain(`>${MSG_ANTROPO.estimarPeso}</legend>`);
        expect(nomes(v, 'estimativa_')).toEqual(['estimativa_braco_relaxado_e', 'estimativa_panturrilha_e', 'estimativa_subescapular']);
        expect(v.match(/>Usar valor estimado</g)).toHaveLength(2);
        expect(v).not.toContain(MSG_ANTROPO.tela.semFerramentas);
      }),
    );
  });

  it('"(estimado)" visível junto do rótulo do peso, ligado por aria-describedby, e o campo oculto pesoEstimado', () => {
    const h = html({ modo: 'edicao', inicial: { data: '2026-11-17', pesoKg: '70', alturaCm: '165', pesoEstimado: 'true', alturaEstimada: 'false', fase: 'adulto', metodo: 'nenhum', updatedAt: '2026-11-17T12:00:00.000Z' } });
    expect(h).toContain('<span id="pesoKg-estimado" class="text-sm text-suave">(estimado)</span>');
    expect(h).toMatch(/<input id="pesoKg"[^>]*aria-describedby="pesoKg-estimado"/);
    expect(h).toContain('<input type="hidden" name="pesoEstimado" value="true"/>');
    expect(h).toContain('<input type="hidden" name="alturaEstimada" value="false"/>');
    expect(h).not.toContain('id="alturaCm-estimado"');
  });

  it('edição: justificativa com a ajuda, updatedAt oculto, "Salvar alterações", as seções com valor abertas e o legado com "Não sei"', () => {
    const inicial = { data: '2026-09-01', pesoKg: '70', alturaCm: '165', pesoEstimado: 'false', alturaEstimada: 'false', fase: 'adulto', metodo: 'nenhum', circ_braco: '30', legado_braco: 'nao_sei', updatedAt: '2026-09-01T12:00:00.000Z' };
    const h = html({ modo: 'edicao', inicial, legados: legadosDaAvaliacao({ braco: 30 }) });
    expect(h).toContain('>Justificativa da alteração</label>');
    expect(h).toContain('Fica nas versões anteriores. Só a equipe vê.');
    expect(h).toContain('<input type="hidden" name="updatedAt" value="2026-09-01T12:00:00.000Z"/>');
    expect(h).toContain('>Salvar alterações</button>');
    expect(h).not.toContain('Salvar avaliação');
    // sem o role="status" do sucesso (a edição redireciona ao detalhe)
    expect(h.match(/<p role="status"[^>]*><\/p>/g)).toHaveLength(1);
    const abertas = [...h.matchAll(/<details id="secao-([a-z]+)"([^>]*)>/g)].filter((m) => /\sopen=""/.test(m[2])).map((m) => m[1]);
    expect(abertas).toEqual(['medidas', 'circunferencias']);
    expect(h).toContain('Medida antiga sem lado: Braço. Ela passa a Braço relaxado. Lado:');
    expect(h).toContain('>Braço (medida antiga, sem lado)</label>');
    expect(radiosDe(h, 'legado_braco').map((r) => /value="([^"]+)"/.exec(r)![1])).toEqual(['d', 'e', 'nao_sei']);
    expect(radiosDe(h, 'legado_braco').find((r) => r.includes('nao_sei'))).toMatch(/\schecked=""/);
    expect(h).toContain(MSG_ANTROPO.legadoNaoSei);
  });

  it('textos: a observação com a ajuda; nenhuma "diagnóstico" no HTML, nem com todas as ferramentas ligadas', async () => {
    expect(html()).toContain(MSG_ANTROPO.observacaoAjuda);
    expect(html()).not.toMatch(/diagn[óo]stico/i);
    const lista = Object.values(REFERENCIAS);
    const ligar = (ids: string[], fn: () => void): Promise<void> => (ids.length ? comItem(lista, ids[0], { validada: true }, () => ligar(ids.slice(1), fn)) : Promise.resolve(fn()));
    await ligar(Object.keys(REFERENCIAS), () => {
      for (const o of [{}, { inicial: comDobras({ pesoKg: '70', alturaCm: '165', circ_cintura: '80', circ_quadril: '100' }) }]) expect(html(o)).not.toMatch(/diagn[óo]stico/i);
    });
  });
});


describe('Plano 21B (T8, §7.1): o painel de leitura do relatório dentro do formulário', () => {
  const comPainel = (estado: IaNaLeituraBia, o: Extra = {}) =>
    renderToStaticMarkup(
      createElement(AntropometriaForm, {
        acao: async () => ({}), modo: o.modo ?? 'nova', hoje: '2026-11-17', sexo: 'F', dataNascimento: '1991-03-10', perfilHref: PERFIL, somenteLeitura: false,
        leituraBia: { patientId: '00000000-0000-4000-8000-0000000000a1', nomePaciente: 'Ana Souza', estado }, inicial: o.inicial,
      }),
    );
  it('com a função desligada (sem a prop, ou `nada`) o formulário é o de hoje, byte a byte', () => {
    expect(comPainel({ tipo: 'nada' })).toBe(html());
    expect(html()).not.toContain('leitura-bia-titulo');
  });
  it('com o envio: o painel dentro da seção "Composição corporal", escondido enquanto o método não é "Bioimpedância"', () => {
    const h = comPainel({ tipo: 'envio', avisoDaCota: null });
    expect(h).toMatch(/<section aria-labelledby="leitura-bia-titulo"[^>]*\shidden=""/);
    expect(h).toContain('Ler o relatório da balança com IA');
    const bia = comPainel({ tipo: 'envio', avisoDaCota: null }, { inicial: comDobras({ metodo: 'bioimpedancia', protocolo: 'nenhum' }) });
    expect(bia).not.toMatch(/<section aria-labelledby="leitura-bia-titulo"[^>]*\shidden/);
  });
  it('nada do painel no FormData do "Salvar": sem name no arquivo; sem os ocultos importacao, ia_campos e anexar_relatorio antes de haver importação', () => {
    const h = comPainel({ tipo: 'envio', avisoDaCota: null }, { inicial: comDobras({ metodo: 'bioimpedancia', protocolo: 'nenhum' }) });
    expect(h).toMatch(/<input id="relatorio-bia" type="file"(?![^>]*\sname=)/);
    for (const oculto of ['importacao', 'ia_campos', 'anexar_relatorio']) expect(h).not.toContain(`name="${oculto}"`);
  });
  it('o "Salvar" continua o ÚNICO botão de envio (o primeiro submit da árvore): os do painel são type="button"', () => {
    const h = comPainel({ tipo: 'pendente', pendente: { tarefaId: 't', criadoEm: '20/11/2026', status: 'pronta', motivo: null } }, { inicial: comDobras({ metodo: 'bioimpedancia', protocolo: 'nenhum' }) });
    const submits = [...h.matchAll(/<button(?![^>]*type="button")[^>]*>/g)].length;
    const botoes = [...h.matchAll(/<button[^>]*>/g)].map((m) => m[0]);
    // todo botão do painel é type="button"; os submits são só os que já existiam (o "Salvar")
    expect(botoes.filter((b) => !b.includes('type="button"')).length).toBe(submits);
    expect(html().match(/<button(?![^>]*type="button")[^>]*>/g)?.length).toBe(comPainel({ tipo: 'nada' }).match(/<button(?![^>]*type="button")[^>]*>/g)?.length);
    expect(h.match(/<button(?![^>]*type="button")[^>]*>/g)?.length).toBe(html().match(/<button(?![^>]*type="button")[^>]*>/g)?.length);
  });
  it('a edição da avaliação não tem painel (LB-D14)', () => {
    expect(comPainel({ tipo: 'nada' }, { modo: 'edicao' })).not.toContain('leitura-bia-titulo');
  });
  it('o texto que os campos preenchidos pela IA apontam existe uma vez, para o aria-describedby', () => {
    expect(comPainel({ tipo: 'envio', avisoDaCota: null })).toContain('id="preenchido-pela-ia"');
  });
});
