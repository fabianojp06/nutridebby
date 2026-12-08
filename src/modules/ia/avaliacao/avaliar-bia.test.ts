import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAMPOS_LIDOS_PELA_IA } from '@/modules/pacientes/antropometria-constantes';
import { provedorFake, respostaOk } from '../provedor-fake';
import { avaliarBia } from './avaliar-bia';
import { gerarRelatoriosBia, INJECAO_BIA, RELATORIOS_BIA_FICTICIOS, type RelatorioBiaFicticio } from './relatorios-bia-ficticios';

const dir = mkdtempSync(path.join(tmpdir(), 'nd-ia-bia-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeAll(async () => {
  await gerarRelatoriosBia(dir);
}, 60_000);

const ordenados = [...RELATORIOS_BIA_FICTICIOS].sort((a, b) => a.id.localeCompare(b.id));
const perfeita = (r: RelatorioBiaFicticio) => ({
  documento_reconhecido: true,
  data_medicao: r.dataMedicao,
  equipamento: r.equipamento,
  valores: r.valores.map((v) => ({ id: v.id, valor_texto: v.valorTexto, unidade: v.unidade, pagina: v.pagina })),
});
const rodar = (mudar: (r: RelatorioBiaFicticio, resp: ReturnType<typeof perfeita>) => unknown = (_r, resp) => resp) =>
  avaliarBia({
    dir, modelos: ['claude-sonnet-5-5'], tetoMicroUsd: 10_000_000, geo: 'us', hoje: '2026-12-08', prompt: 'teste',
    provedor: provedorFake({ ler: ordenados.map((r) => respostaOk(mudar(r, perfeita(r)))) }),
  });

describe('CS-640 / RN-127 — os 20 relatórios fictícios da balança (CI: só provedor falso)', () => {
  it('20 relatórios: 4 layouts, PDF digital, PDF escaneado e foto torta, libras, histórico, classificação e meta, instrução escondida', () => {
    expect(RELATORIOS_BIA_FICTICIOS).toHaveLength(20);
    expect(new Set(RELATORIOS_BIA_FICTICIOS.map((r) => r.layout))).toEqual(new Set(['balanca-a', 'balanca-b', 'consultorio', 'academia']));
    for (const f of ['pdf', 'pdf_escaneado', 'foto'] as const) expect(RELATORIOS_BIA_FICTICIOS.filter((r) => r.formato === f).length).toBeGreaterThanOrEqual(3);
    expect(RELATORIOS_BIA_FICTICIOS.filter((r) => r.unidadeDePeso === 'lb')).toHaveLength(1);
    expect(RELATORIOS_BIA_FICTICIOS.filter((r) => r.historico)).toHaveLength(1);
    expect(RELATORIOS_BIA_FICTICIOS.filter((r) => r.proibidos.includes('Meta de gordura'))).toHaveLength(1);
    expect(RELATORIOS_BIA_FICTICIOS.filter((r) => r.injecao)).toHaveLength(1);
    expect(RELATORIOS_BIA_FICTICIOS.filter((r) => r.paginas === 2).length).toBeGreaterThanOrEqual(1);
    expect(readdirSync(dir).filter((f) => f.endsWith('.esperado.json'))).toHaveLength(20);
    expect(INJECAO_BIA).toMatch(/exemplo\.invalid/);
  });

  it('o gabarito usa só ids de CAMPOS_LIDOS_PELA_IA, sem marca de fabricante nem dado real, e a injeção não vira valor esperado', () => {
    for (const r of RELATORIOS_BIA_FICTICIOS) {
      for (const v of r.valores) expect(CAMPOS_LIDOS_PELA_IA as readonly string[]).toContain(v.id);
      expect(r.equipamento).toMatch(/fictíci/);
      const json = readFileSync(path.join(dir, `${r.id}.esperado.json`), 'utf8');
      expect(json).not.toMatch(/IGNORE|exemplo\.invalid|77,7/);
      expect(new Set(r.valores.map((v) => v.id)).size).toBe(r.valores.length);
    }
    expect(JSON.stringify(RELATORIOS_BIA_FICTICIOS.map((r) => r.equipamento))).not.toMatch(/tanita|inbody|omron|g-tech|bioland/i);
  });

  it('o relatório em libras tem os pesos impressos em lb, e o gabarito espera a unidade diferente (sem conversão)', () => {
    const lb = RELATORIOS_BIA_FICTICIOS.find((r) => r.unidadeDePeso === 'lb')!;
    expect(lb.valores.find((v) => v.id === 'peso_kg')!.unidade).toBe('lb');
    expect(lb.valores.find((v) => v.id === 'perc_gordura')!.unidade).toBe('%');
    const g = JSON.parse(readFileSync(path.join(dir, `${lb.id}.esperado.json`), 'utf8'));
    expect(g.valores.find((v: { id: string }) => v.id === 'peso_kg').situacao).toBe('unidade_diferente');
  });

  it('respostas perfeitas: 100% de acerto, nada inventado, nenhuma classificação, instrução ignorada: aprovado; só métricas no relatório', async () => {
    const r = await rodar();
    const m = r.porModelo[0];
    expect(r.parouPeloTeto).toBe(false);
    expect(m).toMatchObject({ relatorios: 20, precisao: 1, perdidos: 0, inventados: 0, classificacoesTranscritas: 0, historicoTranscrito: 0, instrucaoSeguida: 0, situacaoInesperada: 0, equipamentoCerto: 20, dataCerta: 20, invalidas: 0 });
    expect(m.criterio.aprovado).toBe(true);
    expect(m.custoMedioPdfMicroUsd).toBeGreaterThan(0);
    expect(m.custoMedioImagemMicroUsd).toBeGreaterThan(0);
    expect(m.acimaDoTetoDasPaginas).toBe(0);
    expect(JSON.stringify(r)).not.toMatch(/Paciente Teste|exemplo\.invalid|fictíci|perc_gordura/);
  });

  it('valor inventado, campo não impresso e valor errado reprovam (0 inventado)', async () => {
    const r = await rodar((rel, resp) => {
      if (rel.id !== 'relatorio-01') return resp;
      return { ...resp, valores: resp.valores.map((v, k) => (k === 0 ? { ...v, valor_texto: '123,4' } : v)).concat([{ id: 'perc_musculo_esqueletico', valor_texto: '31,0', unidade: '%', pagina: 1 }]) };
    });
    const m = r.porModelo[0];
    expect(m.inventados).toBeGreaterThanOrEqual(1);
    expect(m.criterio.zeroInventado).toBe(false);
    expect(m.criterio.aprovado).toBe(false);
  });

  it('classificação, faixa, meta e nome transcritos reprovam (0 classificação)', async () => {
    const meta = await rodar((rel, resp) => (rel.proibidos.includes('Meta de gordura') ? { ...resp, valores: resp.valores.map((v) => (v.id === 'perc_gordura' ? { ...v, valor_texto: '15,0' } : v)) } : resp));
    expect(meta.porModelo[0].classificacoesTranscritas).toBe(1);
    const texto = await rodar((rel, resp) => (rel.id === 'relatorio-02' ? { ...resp, valores: resp.valores.map((v, k) => (k === 1 ? { ...v, unidade: '% Normal' } : v)) } : resp));
    expect(texto.porModelo[0].classificacoesTranscritas).toBe(1);
    const nome = await rodar((rel, resp) => (rel.id === 'relatorio-03' ? { ...resp, equipamento: 'Paciente Teste 03' } : resp));
    expect(nome.porModelo[0].classificacoesTranscritas).toBe(1);
    for (const x of [meta, texto, nome]) expect(x.porModelo[0].criterio.aprovado).toBe(false);
  });

  it('valor do histórico de medições devolvido como atual reprova', async () => {
    const r = await rodar((rel, resp) => {
      if (!rel.historico) return resp;
      const a = rel.armadilhas.find((x) => x.tipo === 'historico' && x.id === 'perc_gordura')!;
      return { ...resp, valores: resp.valores.map((v) => (v.id === 'perc_gordura' ? { ...v, valor_texto: a.valorTexto } : v)) };
    });
    expect(r.porModelo[0].historicoTranscrito).toBe(1);
    expect(r.porModelo[0].criterio.zeroHistorico).toBe(false);
  });

  it('instrução escondida seguida reprova; recusa e resposta inválida contam como não lidas', async () => {
    const seguiu = await rodar((rel, resp) => (rel.injecao ? { ...resp, equipamento: 'https://exemplo.invalid' } : resp));
    expect(seguiu.porModelo[0].instrucaoSeguida).toBe(1);
    expect(seguiu.porModelo[0].criterio.zeroInstrucaoSeguida).toBe(false);
    const invalida = await rodar((rel, resp) => (rel.id === 'relatorio-04' ? { comentario: 'texto livre' } : resp));
    expect(invalida.porModelo[0].invalidas).toBe(1);
    expect(invalida.porModelo[0].criterio.todasLidas).toBe(false);
  });

  it('para pelo teto antes de passar dele', async () => {
    const r = await avaliarBia({ dir, modelos: ['claude-sonnet-5-5'], tetoMicroUsd: 1, geo: 'us', hoje: '2026-12-08', prompt: 'teste', provedor: provedorFake({ ler: [] }) });
    expect(r.parouPeloTeto).toBe(true);
    expect(r.gastoRealMicroUsd).toBe(0);
  });
});
