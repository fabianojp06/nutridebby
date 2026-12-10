import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant } from '../../../../test/pacientes';
import { relatorioPendente, tarefaDe } from '../../../../test/bia';
import { autorizacaoNoBanco, fotoDeTeste, IA_TESTE, iaPronta, pdfDeTeste } from '../../../../test/ia';
import { comLeituraBiaDesligada, comLeituraBiaLiberada } from '../../../../test/liberar-bia';
import { auditLog, iaTarefas, iaUso, patients } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { carregarPacienteParaEscrita } from '@/modules/pacientes/base';
import { AUTORIZACAO_IA_USOS_1_2 } from '../textos-legais';
import { registrarRetiradaPelaNutri } from '../autorizacao';
import { reservar } from '../cota';
import { processarTarefaIA, RepetirIaError, type DepsJobIA } from '../leitura-job';
import { custoMaximoDoArquivo, reservaDaLeituraBia } from '../precos';
import { ErroProvedor, type ProvedorIA } from '../provedor';
import { cenarioBia, provedorFake, respostaOk } from '../provedor-fake';
import { RESPOSTA_SANDBOX_BIA } from '../provedor-sandbox';
import { encerrarImportacao, travarImportacao } from './conferencia';
import { MAX_TOKENS_BIA } from './instrucoes';

/**
 * Plano 21B (T5, RN-645, RN-664): o job da leitura do relatório da balança, com o provedor fake. A tarefa nasce pela fábrica
 * (o pedido real é o da T6); o portão exige a função liberada, o aditivo >= 1.3 e a autorização 1.2 (revisão do PR 1, item 1).
 */
const app = makeDb(inject('appDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-bia-job-'));
afterAll(async () => {
  await app.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});
const agora = new Date(Math.floor(Date.now() / 1000) * 1000);
const alertas = () => ({ credencial: vi.fn(async () => 0), teto: vi.fn(async () => 0) });
const deps = (provedor: ProvedorIA | null, extra: Partial<DepsJobIA> = {}): DepsJobIA => ({
  db: app.db, dataDir, modo: 'fake', provedor, geo: 'us', destino: 'teste', retencao: 'zero', tetoGlobalMicroUsd: IA_TESTE.tetoGlobalMicroUsd, appUrl: 'https://x', agora: () => agora, ultimaTentativa: false, alertas: alertas(), ...extra,
});

async function cena(o: { conteudo?: Buffer; ext?: 'pdf' | 'jpg' | 'png'; aditivo?: string; autorizacao?: '1.2' | '1.1' | 'nenhuma' } = {}) {
  const T = await novoTenant(app.db);
  await iaPronta(app.db, T.tenantId, { aditivo: o.aditivo ?? '1.3' });
  const p = await novoPaciente(app.db, T.ctx, { nascimento: '1990-01-01' } as never);
  if (o.autorizacao !== 'nenhuma') await autorizacaoNoBanco(app.db, T.tenantId, p.id, o.autorizacao === '1.1' ? {} : { versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2] });
  const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, conteudo: o.conteudo ?? (await pdfDeTeste({ paginas: 1 })), ext: o.ext });
  const microUsd = reservaDaLeituraBia('claude-opus-5-5', 'us', 'pdf');
  await withTenant(T.ctx, (tx) => reservar(tx, { tenantId: T.tenantId, tarefaId: r.tarefaId, tipo: 'leitura_bioimpedancia', modelo: 'claude-opus-5-5', promptVersao: 'teste', microUsd, agora, tetoGlobalMicroUsd: IA_TESTE.tetoGlobalMicroUsd }), app.db);
  await withTenant(T.ctx, (tx) => tx.update(iaTarefas).set({ reservaMicroUsd: microUsd }).where(eq(iaTarefas.id, r.tarefaId)), app.db);
  return { T, p, ...r, d: { tenantId: T.tenantId, tarefaId: r.tarefaId } };
}
type Cena = Awaited<ReturnType<typeof cena>>;
const tarefa = (C: Cena) => tarefaDe(app.db, C.T.ctx, C.tarefaId);
const usoDe = async (C: Cena) => (await withTenant(C.T.ctx, (tx) => tx.select().from(iaUso).where(eq(iaUso.tarefaId, C.tarefaId)), app.db))[0];
const saidas = (C: Cena) => withTenant(C.T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'ia'), eq(auditLog.acao, 'exportar'), eq(auditLog.entidadeId, C.tarefaId))), app.db);
const rodar = (C: Cena, provedor: ProvedorIA | null, extra: Partial<DepsJobIA> = {}) => comLeituraBiaLiberada(() => processarTarefaIA(C.d, deps(provedor, extra)));

describe('roteador por tipo', () => {
  it('a tarefa leitura_bioimpedancia vai ao job novo e a do exame segue o caminho de hoje (os testes de leitura-job.test.ts seguem intactos)', async () => {
    const C = await cena();
    const f = provedorFake({ ler: [cenarioBia.ok()] });
    expect(await rodar(C, f)).toBe('pronta');
    expect(f.chamadas.ler[0].finalidade).toBe('bioimpedancia');
  });
});

describe('caminho feliz', () => {
  it('saída marcada e auditada antes da chamada, reserva reduzida às páginas reais, arquivo em base64, resultado pronto por 7 dias', async () => {
    const C = await cena();
    const f = provedorFake({ ler: [cenarioBia.ok()] });
    const teto = custoMaximoDoArquivo('claude-opus-5-5', 'us', { tipo: 'pdf', paginas: 1 }, MAX_TOKENS_BIA);
    const original = f.lerDocumento.bind(f);
    f.lerDocumento = async (p) => {
      const t = await tarefa(C);
      expect(t.enviadoEm).not.toBeNull();
      expect(t.saiuEm).not.toBeNull();
      expect(t.destino).toBe('teste');
      expect((await usoDe(C)).custoMicroUsd).toBe(teto);
      expect(await saidas(C)).toHaveLength(1);
      return original(p);
    };
    expect(await rodar(C, f)).toBe('pronta');
    const pedido = f.chamadas.ler[0];
    expect(pedido.arquivo.tipo).toBe('pdf');
    expect(pedido.arquivo.base64.length).toBeGreaterThan(10);
    expect(pedido.sistema).toContain('Transcrever, sem interpretar');
    expect(JSON.stringify(pedido.schema)).not.toContain('file_id');
    const t = await tarefa(C);
    expect(t.status).toBe('pronta');
    expect(t.laudoPath).toBe(C.caminho);
    expect(t.resultado).toMatchObject({ tipo: 'bioimpedancia', versao: 1 });
    expect((t.expiraEm!.getTime() - agora.getTime()) / 86_400_000).toBeCloseTo(7, 0);
    expect((await usoDe(C)).situacao).toBe('confirmado');
  });
  it('JPEG sem EXIF e imagem de até 2.576 px', async () => {
    const C = await cena({ conteudo: await fotoDeTeste({ largura: 4000, altura: 3000, copyright: 'SEGREDO' }), ext: 'jpg' });
    const f = provedorFake({ ler: [cenarioBia.ok()] });
    expect(await rodar(C, f)).toBe('pronta');
    const img = Buffer.from(f.chamadas.ler[0].arquivo.base64, 'base64');
    expect(img.includes(Buffer.from('SEGREDO'))).toBe(false);
    expect(f.chamadas.ler[0].arquivo.tipo).toBe('imagem');
  });
});

describe('preparo', () => {
  it('PDF de 3 páginas → relatorio_longo, nada sai, estorno', async () => {
    const C = await cena({ conteudo: await pdfDeTeste({ paginas: 3 }) });
    const f = provedorFake();
    expect(await rodar(C, f)).toBe('falhou');
    expect(f.chamadas.ler).toHaveLength(0);
    expect(await saidas(C)).toHaveLength(0);
    expect(await tarefa(C)).toMatchObject({ status: 'falhou', erro: 'relatorio_longo', laudoPath: C.caminho });
    expect((await usoDe(C)).situacao).toBe('estornado');
  });
  it('arquivo que não é PDF nem imagem → arquivo_invalido; o ponteiro continua (RN-668)', async () => {
    const C = await cena({ conteudo: Buffer.from('%PDF-1.7\nlixo') });
    expect(await rodar(C, provedorFake())).toBe('falhou');
    expect((await tarefa(C)).erro).toBe('arquivo_invalido');
  });
});

describe('portão: função, aditivo, autorização (revisão do PR 1, item 1)', () => {
  it('função desligada (constante false): nada sai', async () => {
    const C = await cena();
    const f = provedorFake();
    expect(await comLeituraBiaDesligada(() => processarTarefaIA(C.d, deps(f)))).toBe('falhou');
    expect(f.chamadas.ler).toHaveLength(0);
    expect((await tarefa(C)).erro).toBe('ia_desligada');
    expect((await usoDe(C)).situacao).toBe('estornado');
  });
  it('aditivo do consultório abaixo de 1.3: nada sai', async () => {
    const C = await cena({ aditivo: '1.2' });
    const f = provedorFake();
    expect(await rodar(C, f)).toBe('falhou');
    expect(f.chamadas.ler).toHaveLength(0);
    expect((await tarefa(C)).erro).toBe('ia_desligada');
  });
  it('autorização 1.1 (sem o uso novo): nada sai', async () => {
    const C = await cena({ autorizacao: '1.1' });
    const f = provedorFake();
    expect(await rodar(C, f)).toBe('falhou');
    expect(f.chamadas.ler).toHaveLength(0);
    expect((await tarefa(C)).erro).toBe('sem_autorizacao');
  });
  it('sem autorização nenhuma: nada sai', async () => {
    const C = await cena({ autorizacao: 'nenhuma' });
    expect(await rodar(C, provedorFake())).toBe('falhou');
    expect((await tarefa(C)).erro).toBe('sem_autorizacao');
  });
  it('autorização retirada depois do pedido, entre o preparo e o portão: nada sai, estorno', async () => {
    const C = await cena();
    const f = provedorFake();
    const r = await rodar(C, f, { depoisDoPreparo: async () => void (await registrarRetiradaPelaNutri(C.T.ctx, C.p.id, { db: app.db, agora })) });
    expect(r).toBe('falhou');
    expect(f.chamadas.ler).toHaveLength(0);
    expect(await saidas(C)).toHaveLength(0);
    expect((await tarefa(C)).erro).toBe('sem_autorizacao');
  });
  it('paciente bloqueado: nada sai', async () => {
    const C = await cena();
    await withTenant(C.T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: agora, anonimizarApos: '2099-01-01' }).where(eq(patients.id, C.p.id)), app.db);
    const f = provedorFake();
    expect(await rodar(C, f)).toBe('falhou');
    expect(f.chamadas.ler).toHaveLength(0);
    expect((await tarefa(C)).erro).toBe('paciente_indisponivel');
  });
  it('o ponteiro mudou entre o preparo e o portão (tarefa encerrada por Remover/Salvar): ignorada, nada sai, nenhum exportar', async () => {
    const C = await cena();
    const f = provedorFake();
    const r = await rodar(C, f, {
      depoisDoPreparo: async () => {
        await withTenant(
          C.T.ctx,
          async (tx) => {
            await carregarPacienteParaEscrita(tx, C.p.id);
            const t = await travarImportacao(tx, { tenantId: C.T.tenantId, patientId: C.p.id, tarefaId: C.tarefaId });
            await encerrarImportacao(tx, t!, { agora, por: C.T.nutriId });
          },
          app.db,
        );
      },
    });
    expect(r).toBe('ignorada');
    expect(f.chamadas.ler).toHaveLength(0);
    expect(await saidas(C)).toHaveLength(0);
    expect(await tarefa(C)).toMatchObject({ status: 'cancelada', laudoPath: null });
    expect((await usoDe(C)).situacao).toBe('estornado');
  });
  it('tarefa já encerrada antes do job: ignorada', async () => {
    const C = await cena();
    await withTenant(
      C.T.ctx,
      async (tx) => {
        await carregarPacienteParaEscrita(tx, C.p.id);
        const t = await travarImportacao(tx, { tenantId: C.T.tenantId, patientId: C.p.id, tarefaId: C.tarefaId });
        await encerrarImportacao(tx, t!, { agora, por: null });
      },
      app.db,
    );
    const f = provedorFake();
    expect(await rodar(C, f)).toBe('ignorada');
    expect(f.chamadas.ler).toHaveLength(0);
  });
  it('arquivo apagado do disco: exame_indisponivel', async () => {
    const C = await cena();
    rmSync(path.join(dataDir, C.caminho));
    expect(await rodar(C, provedorFake())).toBe('falhou');
    expect((await tarefa(C)).erro).toBe('exame_indisponivel');
  });
  it('já enviada (nova tentativa depois do envio): resultado incerto, nunca reenvia', async () => {
    const C = await cena();
    await withTenant(C.T.ctx, (tx) => tx.update(iaTarefas).set({ status: 'processando', enviadoEm: agora, saiuEm: agora, destino: 'teste' }).where(eq(iaTarefas.id, C.tarefaId)), app.db);
    const f = provedorFake();
    expect(await rodar(C, f)).toBe('falhou');
    expect(f.chamadas.ler).toHaveLength(0);
    expect((await tarefa(C)).erro).toBe('resultado_incerto');
    expect((await usoDe(C)).situacao).toBe('incerto');
  });
});

describe('gravação do resultado', () => {
  it('tarefa encerrada durante a chamada: resultado descartado, nada gravado, custo acertado', async () => {
    const C = await cena();
    const f = provedorFake({ ler: [cenarioBia.ok()] });
    const original = f.lerDocumento.bind(f);
    f.lerDocumento = async (p) => {
      await withTenant(
        C.T.ctx,
        async (tx) => {
          await carregarPacienteParaEscrita(tx, C.p.id);
          const t = await travarImportacao(tx, { tenantId: C.T.tenantId, patientId: C.p.id, tarefaId: C.tarefaId });
          await encerrarImportacao(tx, t!, { agora, por: C.T.nutriId });
        },
        app.db,
      );
      return original(p);
    };
    await rodar(C, f);
    expect(await tarefa(C)).toMatchObject({ status: 'cancelada', resultado: null, laudoPath: null });
    expect((await usoDe(C)).situacao).toBe('incerto');
  });
  it('autorização retirada durante a chamada: não grava', async () => {
    const C = await cena();
    const f = provedorFake({ ler: [cenarioBia.ok()] });
    const original = f.lerDocumento.bind(f);
    f.lerDocumento = async (p) => {
      await registrarRetiradaPelaNutri(C.T.ctx, C.p.id, { db: app.db, agora });
      return original(p);
    };
    await rodar(C, f);
    const t = await tarefa(C);
    expect(t.resultado).toBeNull();
    expect(t.status).not.toBe('pronta');
  });
  it.each([
    ['resposta fora do schema', cenarioBia.invalida(), 'resposta_invalida'],
    ['nada encontrado', cenarioBia.nadaEncontrado(), 'nada_encontrado'],
    ['documento não reconhecido', cenarioBia.naoReconhecido(), 'documento_nao_reconhecido'],
    ['recusa', cenarioBia.recusa(), 'recusa'],
    ['texto que não é JSON', respostaOk('isto não é json'), 'resposta_invalida'],
  ] as const)('%s → falhou com o motivo, o relatório continua com a tarefa', async (_n, resposta, motivo) => {
    const C = await cena();
    expect(await rodar(C, provedorFake({ ler: [resposta] }))).toBe('falhou');
    expect(await tarefa(C)).toMatchObject({ status: 'falhou', erro: motivo, resultado: null, laudoPath: C.caminho });
  });
  it('unidade em libras vira linha bloqueada, sem conversão', async () => {
    const C = await cena();
    expect(await rodar(C, provedorFake({ ler: [cenarioBia.unidadeEmLibras()] }))).toBe('pronta');
    const r = (await tarefa(C)).resultado as { linhas: { id: string; situacao: string }[] };
    expect(r.linhas.find((l) => l.id === 'peso_kg')?.situacao).toBe('unidade_diferente');
  });
  it('provedor fora (nao_enviado): repete; na última tentativa, provedor_indisponivel; incerto: reserva incerta', async () => {
    const C = await cena();
    await expect(rodar(C, provedorFake({ ler: [new ErroProvedor('nao_enviado', null, null)] }))).rejects.toBeInstanceOf(RepetirIaError);
    expect(await rodar(C, provedorFake({ ler: [new ErroProvedor('nao_enviado', null, null)] }), { ultimaTentativa: true })).toBe('falhou');
    expect((await tarefa(C)).erro).toBe('provedor_indisponivel');
    const D = await cena();
    expect(await rodar(D, provedorFake({ ler: [new ErroProvedor('incerto', null, null)] }))).toBe('falhou');
    expect((await tarefa(D)).erro).toBe('resultado_incerto');
    expect((await usoDe(D)).situacao).toBe('incerto');
  });
});

describe('log (RN-662)', () => {
  it('erro forçado e resultado: nenhum valor, equipamento, texto nem nome de arquivo chega ao logger', async () => {
    const espioes = (['info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(logger, n));
    try {
      for (const resposta of [cenarioBia.ok(), cenarioBia.recusa(), new ErroProvedor('incerto', 500, 'req-1')]) {
        const C = await cena();
        await rodar(C, provedorFake({ ler: [resposta] }));
      }
      const saida = JSON.stringify(espioes.flatMap((e) => e.mock.calls));
      for (const marca of [RESPOSTA_SANDBOX_BIA.equipamento, '24,4', '81,2', '19,8', '.pdf']) expect(saida, marca).not.toContain(marca);
    } finally {
      espioes.forEach((e) => e.mockRestore());
    }
  });
});
