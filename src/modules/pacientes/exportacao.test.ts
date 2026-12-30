import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inject } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { consultaDireta, novoLocal, pedidoDireto } from '../../../test/agenda';
import { documentoNoBanco, pdfDeTeste } from '../../../test/documentos';
import { cobrancasDoPaciente } from '../../../test/financeiro';
import { relatorioPendente } from '../../../test/bia';
import { tarefaNoBanco } from '../../../test/ia';
import { mensagemNoBanco } from '../../../test/ia-nutri';
import { consultorioDoChat, pacienteDoChat } from '../../../test/mensagens';
import { novoConteudo } from '../../../test/conteudos';
import { makeDb } from '../../../test/db';
import { caminhoAte, fontesDe, grafoDeImports, raizesDoNext } from '../../../test/grafo-de-imports';
import { ctxPaciente, emailsNaFila, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { planoPublicado } from '../../../test/plano';
import { pacienteComConta } from '../../../test/portal';
import { metaNoBanco, registroNoBanco } from '../../../test/metas';
import { envioDireto, NOME_MARCADOR, PERGUNTAS, RESPOSTAS_OK, SNAPSHOT } from '../../../test/questionarios';
import { avaliacaoExportada } from '../../../test/exportacao';
import { textoDoPdf } from '../../../test/pdf';
import { varreduraSo } from '../../../test/varredura';
import { closeDb } from '@/db/client';
import { logger } from '@/lib/logger';
import * as schema from '@/db/schema';
import { anthropometry, appointments, auditLog, consents, energyCalcs, dataExports, diaryEntries, exams, foods, iaNutriConsentimentos, notifications, patients, planoListasSubstituicao, pushSubscriptions, referenciasNutrientes, storedFiles, tenants, user } from '@/db/schema';
import { idTaco } from '@/modules/alimentos/taco';
import { financeiroParaExportacao } from '@/modules/financeiro/titular';
import { concluirTarefa, criarTarefa } from '@/modules/tarefas/tarefas';
import { DESTINO_ROTULO } from '@/modules/ia/constantes';
import { MSG_IA_NUTRI } from '@/modules/ia/nutri-paciente/constantes';
import { enviarComoNutri, enviarComoPaciente } from '@/modules/mensagens/envio';
import { TEXTOS_FIXOS } from '@/modules/ia/nutri-paciente/textos';
import { despublicarConteudo, excluirConteudo } from '@/modules/conteudo/conteudos';
import { ligarConteudo, ligarLista } from '@/modules/plano-alimentar/ligados';
import { salvarLista } from '@/modules/plano-alimentar/listas';
import { editarPublicado, publicarPlano } from '@/modules/plano-alimentar/publicacao';
import { criarRascunho, salvarRascunho } from '@/modules/plano-alimentar/rascunho';
import { COTA_BYTES, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { withTenant } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { cancelarEnvio } from '@/modules/questionarios/envios';
import { salvarRecordatorio } from '@/modules/recordatorio/recordatorios';
import { responderQuestionario } from '@/modules/questionarios/paciente';
import { buscarModelo, preencherAnamnese, preencherAnamneseDoQuestionario, salvarModelo } from './anamnese';
import { gravarCadastro } from './cadastro';
import { editarAntropometria, entradaDoFormulario, registrarAntropometria } from './antropometria';
import { incluirArquivoDaAvaliacao } from './avaliacao-arquivos';
import { registrarAtendimento } from './atendimentos';
import { salvarEtiquetasDoPaciente } from './etiquetas';
import { editarExame, exameParaEditar, mostrarNoApp, retirarDoApp } from '@/modules/exames/edicao';
import { apagarNota, salvarNota } from '@/modules/exames/interpretacao';
import { criarExame } from './exames';
import {
  estadoDaExportacao,
  exportacoesRecentes,
  MSG_EXPORTACAO,
  solicitarExportacao,
} from './exportacao';
import {
  expirarExportacao,
  expirarExportacoesVencidas,
  gerarExportacao,
  montarDados,
} from './exportacao-job';
import { paraWinAnsi, renderizarProntuario } from './prontuario-pdf';
import { anexosDoPaciente } from './lgpd';
import { semDetalhe } from '@/worker/sem-detalhe';

// SUS-105: a varredura diária passa só pelo tenant do próprio teste (varreduraSo; implementação real por baixo)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

const app = makeDb(inject('appDatabaseUrl'));
const dono = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-export-'));
const now = new Date('2026-10-01T15:00:00Z');
const deps = { db: app.db, now, dataDir, appUrl: 'http://localhost:3000' };
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await dono.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

const NOTA = 'suspeita de compulsão';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);

/** O ZIP pronto do pedido, aberto: os arquivos e o dados.json. */
async function zipDoPedido(T: TenantDeTeste, exportId: string) {
  const [e] = await withTenant(T.ctx, (tx) => tx.select().from(dataExports).where(eq(dataExports.id, exportId)), app.db);
  if (!e?.arquivoPath) throw new Error(`pedido sem ZIP: ${e?.status}`);
  return unzipSync(readFileSync(path.join(dataDir, e.arquivoPath)));
}
const dadosDoZip = async (T: TenantDeTeste, exportId: string) => JSON.parse(strFromU8((await zipDoPedido(T, exportId))['dados.json']));
/** Tarefa 15: o que nunca sai no dados.json — o motivo que só a nutricionista vê e os dados técnicos de envio. */
const MOTIVO_DA_NUTRI = 'paciente difícil, cobrar antes';
const JID = '5511912345678@s.whatsapp.net';
const SELADO = 'conteudo-selado-de-teste';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/token-secreto-do-aparelho';

async function prontuarioCompleto() {
  const T = await novoTenant(app.db, 'Debby Silva');
  const p = await novoPaciente(app.db, T.ctx);
  const modelo = await salvarModelo(
    T.ctx,
    null,
    {
      nome: 'Consulta',
      perguntas: [{ tipo: 'texto_curto', rotulo: 'Alergias', obrigatoria: false }],
    },
    app.db,
  );
  const [pergunta] = (await buscarModelo(T.ctx, modelo, app.db))!.schema.perguntas;
  await preencherAnamnese(T.ctx, T.tenant, p.id, modelo, { [pergunta.id]: 'Lactose' }, deps);
  await registrarAntropometria(
    T.ctx,
    T.tenant,
    p.id,
    entradaDoFormulario({ data: '2026-09-01', pesoKg: '60', alturaCm: '165', protocolo: 'nenhum' }),
    deps,
  );
  await criarExame(
    T.ctx,
    T.tenant,
    p.id,
    {
      titulo: 'Rotina',
      data: '2026-09-01',
      valores: [{ nome: 'Glicemia de jejum', valor: '95', unidade: 'mg/dL' }],
      arquivo: null,
    },
    deps,
  );
  await registrarAtendimento(
    T.ctx,
    T.tenant,
    p.id,
    // Plano 23 (RN-438): a previsão de retorno vai ao dados.json (`atendimentos[].retornoPrevistoEm`)
    { data: '2026-09-01', notasPrivadas: NOTA, orientacoes: 'beber 2 L de água/dia', retornoPrevistoEm: '2026-10-13' },
    deps,
  );
  await salvarEtiquetasDoPaciente(T.ctx, p.id, { etiquetas: [], nova: 'etiqueta-secreta' }, app.db);
  return { T, p };
}

describe('exportar dados do paciente (US-018 "Exportar")', () => {
  it('pedir registra "exportar" no audit_log e põe o job na fila; pedir de novo enquanto gera não duplica', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    expect(await solicitarExportacao(T.ctx, p.id, deps)).toBe(id);
    const log = await withTenant(
      T.ctx,
      (tx) => tx.select().from(auditLog).where(eq(auditLog.acao, 'exportar')),
      app.db,
    );
    expect(log.filter((l) => l.patientId === p.id)).toHaveLength(1);
    expect(log.find((l) => l.patientId === p.id)).toMatchObject({
      entidade: 'patients',
      actorUserId: T.nutriId,
    });
    const jobs = await (
      await getBoss()
    ).findJobs<{ tenantId: string; exportId: string }>('exportacao-paciente');
    expect(jobs.filter((j) => j.data.exportId === id)).toHaveLength(1);
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, now)).toEqual({ estado: 'pendente' });
  });

  it('o job gera o ZIP com dados.json e prontuario.pdf — sem notas privadas nem etiquetas — e manda o link de 24 h por e-mail', async () => {
    const { T, p } = await prontuarioCompleto();
    const { id: planId } = await criarRascunho(T.ctx, p.id, { db: app.db });
    await salvarRascunho(T.ctx, planId, {
      revisao: 0, envio: randomUUID(), titulo: 'Plano alimentar', metaKcal: '', mostrarCalorias: false, orientacoes: '',
      refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', itens: [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null, substituiItemId: null }] }],
    }, { db: app.db });
    // Tarefa 15: agenda, lembretes, aceites do termo e dispositivos de push do titular
    const MSG_ID = `ID-DA-EVOLUTION-${randomUUID()}`; // rodada 1: provider_msg_id é UNIQUE no banco compartilhado pelos testes
    const inicio = new Date('2026-09-15T12:00:00Z');
    const consulta = await consultaDireta(app.db, T.ctx, p.id, inicio, 60, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: now, motivoCancelamento: MOTIVO_DA_NUTRI });
    // Plano 23 (RN-438): a consulta com local leva o nome dele; a antiga (sem local), null
    const centro = await novoLocal(app.db, T.ctx, { nome: 'Clínica Centro' });
    await consultaDireta(app.db, T.ctx, p.id, new Date('2026-09-20T12:00:00Z'), 60, { status: 'cancelada', canceladoPor: 'paciente', canceladaEm: now, motivoCancelamento: 'Remarcada pelo paciente', origem: 'paciente', localId: centro });
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({
      tenantId: T.tenantId, patientId: p.id, appointmentId: consulta, inicioConsulta: inicio, canal: 'whatsapp', tipo: 'lembrete_24h', status: 'enviada',
      agendadaPara: new Date('2026-09-14T12:00:00Z'), enviadaEm: new Date('2026-09-14T12:00:01Z'), providerJid: JID, providerMsgId: MSG_ID,
    }), app.db);
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: p.id, canal: 'whatsapp', tipo: 'convite_paciente', status: 'pendente', agendadaPara: now, conteudoSelado: SELADO }), app.db);
    const uid = randomUUID();
    const outroConsultorio = await novoTenant(app.db);
    await app.db.insert(user).values({ id: uid, name: 'Ana', email: `conta-${uid.slice(0, 8)}@ex.com`, appRole: 'paciente' });
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ userId: uid }).where(eq(patients.id, p.id)), app.db);
    await app.db.insert(consents).values([
      { tenantId: T.tenantId, patientId: p.id, termoVersao: 'termo-v1', aceitoEm: new Date('2026-09-01T12:00:00Z'), ip: '198.51.100.7' }, // página pública
      { userId: uid, tenantId: T.tenantId, termoVersao: 'termo-v0', aceitoEm: new Date('2026-08-01T12:00:00Z'), ip: null }, // pela conta, neste consultório
      { userId: uid, tenantId: outroConsultorio.tenantId, termoVersao: 'termo-v0', aceitoEm: new Date('2026-08-02T12:00:00Z'), ip: '198.51.100.99' }, // outro consultório: não sai
    ]);
    await withTenant(T.ctx, (tx) => tx.insert(pushSubscriptions).values({ tenantId: T.tenantId, patientId: p.id, endpoint: ENDPOINT, p256dh: 'P'.repeat(87), auth: 'A'.repeat(22), userAgent: 'Firefox 131', createdAt: new Date('2026-09-02T12:00:00Z') }), app.db);
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: id },
        { ...deps, ultimaTentativa: false },
      ),
    ).toBe('pronta');
    const estado = await estadoDaExportacao(T.ctx, p.id, id, app.db, now);
    if (estado.estado !== 'pronta') throw new Error(estado.estado);
    expect(estado.expiraEm.toISOString()).toBe('2026-10-02T15:00:00.000Z');
    const leituras = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .select()
          .from(auditLog)
          .where(
            and(
              eq(auditLog.acao, 'ler'),
              eq(auditLog.entidade, 'exportacoes'),
              eq(auditLog.entidadeId, id),
            ),
          ),
      app.db,
    );
    expect(leituras).toHaveLength(1); // abrir o link com o ZIP pronto fica no "Histórico de acessos" (regra 8)
    expect(estado.caminho).toMatch(new RegExp(`^${T.tenantId}/exportacao/[0-9a-f-]{36}\\.zip$`));
    const zip = unzipSync(readFileSync(path.join(dataDir, estado.caminho)));
    expect(Object.keys(zip).sort()).toEqual(['dados.json', 'prontuario.pdf']);
    expect(strFromU8(zip['prontuario.pdf'].subarray(0, 5))).toBe('%PDF-');
    const json = strFromU8(zip['dados.json']);
    const dados = JSON.parse(json);
    expect(dados.paciente).toMatchObject({ nome: 'Ana Souza', dataNascimento: '1991-03-10' });
    expect(dados.anamneses[0].respostas).toEqual([{ pergunta: 'Alergias', resposta: 'Lactose' }]);
    expect(dados.atendimentos).toEqual([
      { data: '2026-09-01', orientacoes: 'beber 2 L de água/dia', retornoPrevistoEm: '2026-10-13' },
    ]);
    expect(dados.exames[0].valores[0]).toMatchObject({ nome: 'Glicemia de jejum', valor: 95 });
    expect(dados.planos).toEqual([
      { versao: 1, status: 'rascunho', titulo: 'Plano alimentar', publicadoEm: null, metaKcal: null, orientacoes: '',
        modo: 'calculado', macrosPrescritos: null, referencia: null, nutrientesExibidos: [], listasSubstituicao: [], conteudosLigados: [],
        refeicoes: [{ nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: { rotulo: 'Todos os dias', numeros: [0, 1, 2, 3, 4, 5, 6] }, descricaoLivre: null, sugestaoDeReceita: null,
          itens: [{ alimento: 'Arroz, tipo 1, cozido', quantidadeG: 100, medida: null, substituiDe: null, fonte: 'taco', micros: null }] }] },
    ]);
    expect(dados.consultas).toEqual([
      { inicio: '2026-09-15T12:00:00.000Z', fim: '2026-09-15T13:00:00.000Z', modalidade: 'presencial', status: 'cancelada', origem: 'nutri', canceladoPor: 'nutri', motivoCancelamento: null, local: null },
      { inicio: '2026-09-20T12:00:00.000Z', fim: '2026-09-20T13:00:00.000Z', modalidade: 'presencial', status: 'cancelada', origem: 'paciente', canceladoPor: 'paciente', motivoCancelamento: 'Remarcada pelo paciente', local: 'Clínica Centro' },
    ]);
    expect(dados.lembretes).toEqual([
      { tipo: 'lembrete_24h', canal: 'whatsapp', status: 'enviada', agendadaPara: '2026-09-14T12:00:00.000Z', enviadaEm: '2026-09-14T12:00:01.000Z', motivoNaoEnviado: null },
      { tipo: 'convite_paciente', canal: 'whatsapp', status: 'pendente', agendadaPara: now.toISOString(), enviadaEm: null, motivoNaoEnviado: null },
    ]);
    expect(dados.aceitesDoTermo).toEqual([
      { termoVersao: 'termo-v0', aceitoEm: '2026-08-01T12:00:00.000Z', ip: null },
      { termoVersao: 'termo-v1', aceitoEm: '2026-09-01T12:00:00.000Z', ip: '198.51.100.7' },
    ]);
    expect(dados.dispositivosPush).toEqual([{ criadaEm: '2026-09-02T12:00:00.000Z', navegador: 'Firefox 131' }]);
    for (const segredo of ['198.51.100.99', MOTIVO_DA_NUTRI, JID, MSG_ID, SELADO, ENDPOINT, 'P'.repeat(87), 'A'.repeat(22)]) expect(json).not.toContain(segredo);
    expect(json).not.toContain(NOTA); // US-016
    expect(json).not.toContain('etiqueta-secreta'); // US-019
    const [nutri] = await app.db.select().from(user).where(eq(user.id, T.nutriId));
    const [msg] = await emailsNaFila('exportacao_pronta', nutri.email);
    expect(msg.link).toBe(`http://localhost:3000/painel/pacientes/${p.id}/exportacoes/${id}`);
    const expirar = (
      await (await getBoss()).findJobs<{ exportId: string }>('expirar-exportacao')
    ).filter((j) => j.data.exportId === id);
    expect(expirar).toHaveLength(1);
    expect(await withTenant(T.ctx, (tx) => anexosDoPaciente(tx, p.id), app.db)).toContain(
      estado.caminho,
    ); // a anonimização apaga
    // rodar de novo (retry do pg-boss) não gera outro ZIP
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: id },
        { ...deps, ultimaTentativa: false },
      ),
    ).toBe('ignorada');
    expect(
      await withTenant(
        T.ctx,
        (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'exportacao')),
        app.db,
      ),
    ).toHaveLength(1);
  });

  it('os laudos dos exames vão no ZIP, em laudos/, com o nome ligado ao exame no dados.json e no PDF', async () => {
    const { T, p } = await prontuarioCompleto();
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500, 7)]);
    await criarExame(
      T.ctx,
      T.tenant,
      p.id,
      { titulo: 'Hemograma', data: '2026-09-10', valores: [], arquivo: PDF },
      deps,
    );
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: id },
        { ...deps, ultimaTentativa: false },
      ),
    ).toBe('pronta');
    const estado = await estadoDaExportacao(T.ctx, p.id, id, app.db, now);
    if (estado.estado !== 'pronta') throw new Error(estado.estado);
    const zip = unzipSync(readFileSync(path.join(dataDir, estado.caminho)));
    expect(Object.keys(zip).sort()).toEqual([
      'dados.json',
      'laudos/2026-09-10-02.pdf',
      'prontuario.pdf',
    ]);
    expect(Buffer.from(zip['laudos/2026-09-10-02.pdf']).equals(PDF)).toBe(true);
    const dados = JSON.parse(strFromU8(zip['dados.json']));
    expect(
      dados.exames.map((e: { titulo: string; laudo: string | null }) => [e.titulo, e.laudo]),
    ).toEqual([
      ['Rotina', null],
      ['Hemograma', 'laudos/2026-09-10-02.pdf'],
    ]);
    expect(dados.laudosForaDoZip).toBe(false);
  });

  it('laudos acima do teto de memória ou sumidos do disco ficam de fora, com aviso — a exportação não falha', async () => {
    const { T, p } = await prontuarioCompleto();
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500)]);
    await criarExame(
      T.ctx,
      T.tenant,
      p.id,
      { titulo: 'Hemograma', data: '2026-09-10', valores: [], arquivo: PDF },
      deps,
    );
    await criarExame(
      T.ctx,
      T.tenant,
      p.id,
      { titulo: 'Lipidograma', data: '2026-09-20', valores: [], arquivo: PDF },
      deps,
    );
    const cabe = await solicitarExportacao(T.ctx, p.id, deps);
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: cabe },
        { ...deps, ultimaTentativa: false, limiteLaudosBytes: PDF.length + 10 },
      ),
    ).toBe('pronta');
    const e0 = await estadoDaExportacao(T.ctx, p.id, cabe, app.db, now);
    if (e0.estado !== 'pronta') throw new Error(e0.estado);
    const d0 = JSON.parse(
      strFromU8(unzipSync(readFileSync(path.join(dataDir, e0.caminho)))['dados.json']),
    );
    expect(d0.exames.map((e: { laudo: string | null }) => e.laudo)).toEqual([
      null,
      'laudos/2026-09-10-02.pdf',
      null,
    ]); // entram os que cabem, em ordem
    expect(d0.laudosForaDoZip).toBe(true);

    const grande = await solicitarExportacao(T.ctx, p.id, deps);
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: grande },
        { ...deps, ultimaTentativa: false, limiteLaudosBytes: 100 },
      ),
    ).toBe('pronta');
    const e1 = await estadoDaExportacao(T.ctx, p.id, grande, app.db, now);
    if (e1.estado !== 'pronta') throw new Error(e1.estado);
    const z1 = unzipSync(readFileSync(path.join(dataDir, e1.caminho)));
    expect(Object.keys(z1).sort()).toEqual(['dados.json', 'prontuario.pdf']);
    const d1 = JSON.parse(strFromU8(z1['dados.json']));
    expect(d1.laudosForaDoZip).toBe(true);
    expect(d1.exames[1]).toMatchObject({ titulo: 'Hemograma', temLaudo: true, laudo: null });

    const [exame] = await withTenant(
      T.ctx,
      (tx) => tx.select().from(exams).where(eq(exams.titulo, 'Hemograma')),
      app.db,
    );
    rmSync(path.join(dataDir, exame.arquivoPath!));
    const sumido = await solicitarExportacao(T.ctx, p.id, {
      ...deps,
      now: new Date(now.getTime() + 31 * 60_000),
    });
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: sumido },
        { ...deps, ultimaTentativa: false },
      ),
    ).toBe('pronta');
    const e2 = await estadoDaExportacao(T.ctx, p.id, sumido, app.db, now);
    if (e2.estado !== 'pronta') throw new Error(e2.estado);
    const d2 = JSON.parse(
      strFromU8(unzipSync(readFileSync(path.join(dataDir, e2.caminho)))['dados.json']),
    );
    expect(d2.exames[1]).toMatchObject({ temLaudo: true, laudo: null });
  });

  it('só um ZIP válido por paciente: o novo pronto apaga o anterior (e devolve a cota)', async () => {
    const { T, p } = await prontuarioCompleto();
    const primeiro = await solicitarExportacao(T.ctx, p.id, deps);
    await gerarExportacao(
      { tenantId: T.tenantId, exportId: primeiro },
      { ...deps, ultimaTentativa: false },
    );
    const segundo = await solicitarExportacao(T.ctx, p.id, deps);
    expect(segundo).not.toBe(primeiro);
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: segundo },
        { ...deps, ultimaTentativa: false },
      ),
    ).toBe('pronta');
    expect(await estadoDaExportacao(T.ctx, p.id, primeiro, app.db, now)).toEqual({
      estado: 'expirada',
    });
    expect((await estadoDaExportacao(T.ctx, p.id, segundo, app.db, now)).estado).toBe('pronta');
    expect(await exportacoesRecentes(T.ctx, p.id, app.db, now)).toHaveLength(2);
    const lista = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .select()
          .from(auditLog)
          .where(
            and(
              eq(auditLog.patientId, p.id),
              eq(auditLog.acao, 'ler'),
              eq(auditLog.entidade, 'exportacoes'),
            ),
          ),
      app.db,
    );
    expect(lista.filter((l) => l.entidadeId === null)).toHaveLength(1); // a lista da aba Privacidade também fica no histórico (regra 8)
    const zips = await withTenant(
      T.ctx,
      (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'exportacao')),
      app.db,
    );
    expect(zips).toHaveLength(1);
    expect(
      (await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0].armazenamentoBytes,
    ).toBe(zips[0].bytes);
  });

  it('cota esgotada não barra a exportação (obrigação legal, LGPD art. 18): o ZIP é gerado e conta na cota', async () => {
    const { T, p } = await prontuarioCompleto();
    await app.db
      .update(tenants)
      .set({ armazenamentoBytes: COTA_BYTES })
      .where(eq(tenants.id, T.tenantId));
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: id },
        { ...deps, ultimaTentativa: false },
      ),
    ).toBe('pronta');
    expect(
      (await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0].armazenamentoBytes,
    ).toBeGreaterThan(COTA_BYTES);
  });

  it('24 h depois o arquivo some e o link diz que expirou; a cota volta', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    await gerarExportacao(
      { tenantId: T.tenantId, exportId: id },
      { ...deps, ultimaTentativa: false },
    );
    expect(
      await estadoDaExportacao(T.ctx, p.id, id, app.db, new Date('2026-10-02T15:00:01Z')),
    ).toEqual({ estado: 'expirada' });
    expect((await exportacoesRecentes(T.ctx, p.id, app.db, now))[0].status).toBe('pronta');
    expect(
      (await exportacoesRecentes(T.ctx, p.id, app.db, new Date('2026-10-02T15:00:01Z')))[0].status,
    ).toBe('expirada'); // a lista diz o mesmo que a página
    await expirarExportacao({ tenantId: T.tenantId, exportId: id }, { db: app.db, dataDir });
    const [e] = await withTenant(
      T.ctx,
      (tx) => tx.select().from(dataExports).where(eq(dataExports.id, id)),
      app.db,
    );
    expect(e).toMatchObject({ status: 'expirada', arquivoPath: null });
    expect(readdirSync(path.join(dataDir, T.tenantId, 'exportacao'))).toEqual([]);
    expect(
      (await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0].armazenamentoBytes,
    ).toBe(0);
  });

  it('tenant suspenso: o job não gera nada (RN-15) e o pedido vira "falhou"; reativado, pedir de novo cria outro job', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    await app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T.tenantId));
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: id },
        { ...deps, ultimaTentativa: false },
      ),
    ).toBe('ignorada');
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, now)).toEqual({ estado: 'falhou' });
    expect(
      await withTenant(
        T.ctx,
        (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'exportacao')),
        app.db,
      ),
    ).toEqual([]);
    await app.db.update(tenants).set({ status: 'ativa' }).where(eq(tenants.id, T.tenantId));
    const novo = await solicitarExportacao(T.ctx, p.id, deps);
    expect(novo).not.toBe(id);
    const jobs = await (await getBoss()).findJobs<{ exportId: string }>('exportacao-paciente');
    expect(jobs.filter((j) => j.data.exportId === novo)).toHaveLength(1);
  });

  it('falha na última tentativa marca "falhou" e não deixa ZIP nem cota', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    const quebrado = {
      ...deps,
      ultimaTentativa: true,
      renderizar: async () => Promise.reject(new Error('pdf quebrou')),
    };
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: id }, quebrado)).toBe('falhou');
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, now)).toEqual({ estado: 'falhou' });
    expect(
      (await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0].armazenamentoBytes,
    ).toBe(0);
  });

  it('paciente anonimizado enquanto o job montava o ZIP: nada é gravado e o pedido vira "falhou"', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    const anonimizaNoMeio = async (...args: Parameters<typeof renderizarProntuario>) => {
      await withTenant(
        T.ctx,
        (tx) =>
          tx
            .update(patients)
            .set({ status: 'bloqueado', anonimizadoEm: now })
            .where(eq(patients.id, p.id)),
        app.db,
      );
      return renderizarProntuario(...args);
    };
    expect(
      await gerarExportacao(
        { tenantId: T.tenantId, exportId: id },
        { ...deps, ultimaTentativa: false, renderizar: anonimizaNoMeio },
      ),
    ).toBe('falhou');
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, now)).toEqual({ estado: 'falhou' });
    expect(
      await withTenant(
        T.ctx,
        (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'exportacao')),
        app.db,
      ),
    ).toEqual([]);
  });

  it('paciente já anonimizado: o pedido é recusado (não há identificação a devolver) e nada vai para a fila', async () => {
    const { T, p } = await prontuarioCompleto();
    await withTenant(
      T.ctx,
      (tx) =>
        tx
          .update(patients)
          .set({ status: 'bloqueado', anonimizadoEm: now })
          .where(eq(patients.id, p.id)),
      app.db,
    );
    await expect(solicitarExportacao(T.ctx, p.id, deps)).rejects.toThrow(
      MSG_EXPORTACAO.anonimizado,
    );
    expect(
      await withTenant(
        T.ctx,
        (tx) => tx.select().from(dataExports).where(eq(dataExports.patientId, p.id)),
        app.db,
      ),
    ).toEqual([]);
  });

  it('pendente há mais de 30 min (job perdido) não prende o paciente: pedir de novo cria outro', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    const depois = { ...deps, now: new Date(now.getTime() + 31 * 60_000) };
    const novo = await solicitarExportacao(T.ctx, p.id, depois);
    expect(novo).not.toBe(id);
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, depois.now)).toEqual({
      estado: 'falhou',
    });
  });

  it('varredura diária: pronta vencida perde o ZIP mesmo sem o job de expiração; pendente de ontem vira "falhou"', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    await gerarExportacao(
      { tenantId: T.tenantId, exportId: id },
      { ...deps, ultimaTentativa: false },
    );
    const esquecido = await solicitarExportacao(
      T.ctx,
      (await novoPaciente(app.db, T.ctx)).id,
      deps,
    );
    varreduraSo(T);
    const r = await expirarExportacoesVencidas(app.db, new Date('2026-10-02T15:00:01Z'), {
      dataDir,
    });
    expect(r.expiradas).toBe(1);
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, now)).toEqual({ estado: 'expirada' });
    expect(
      await withTenant(
        T.ctx,
        (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'exportacao')),
        app.db,
      ),
    ).toEqual([]);
    const [e] = await withTenant(
      T.ctx,
      (tx) => tx.select().from(dataExports).where(eq(dataExports.id, esquecido)),
      app.db,
    );
    expect(e.status).toBe('falhou');
  });

  it('PDF: anamnese e exame longos quebram entre páginas em vez de sumir além do A4', async () => {
    const respostas = Array.from({ length: 60 }, (_, i) => ({
      pergunta: `Pergunta ${i + 1}`,
      resposta: 'resposta longa '.repeat(8),
    }));
    const valores = Array.from({ length: 60 }, (_, i) => ({
      nome: `Marcador ${i + 1}`,
      valor: i,
      unidade: 'mg/dL',
      referencia: null,
    }));
    const pdf = await renderizarProntuario(
      {
        versao: 1,
        geradoEm: now.toISOString(),
        dataEmissao: '2026-10-01',
        paciente: {
          nome: 'Ana Souza',
          dataNascimento: '1991-03-10',
          sexo: 'F',
          email: 'ana@ex.com',
          telefone: null,
          status: 'ativo',
          cadastradoEm: now.toISOString(),
          autorizacoesIa: [],
          pesoOcultoNoAppEm: null,
          lembretesPausadosEm: null,
          cadastro: null,
        },
        anamneses: [{ data: '2026-09-01', modelo: 'Longa', respostas, origemQuestionario: null }],
        antropometria: [],
        gastoEnergetico: [],
        exames: [{ data: '2026-09-01', titulo: 'Painel', temLaudo: false, laudo: null, valores, versoesAnteriores: [], notaDeInterpretacao: null, mostradoNoAppEm: null }],
        atendimentos: [],
        planos: [],
        pedidosLgpd: [],
        consultas: [],
        lembretes: [],
        lembretesDeRotina: [],
        aceitesDoTermo: [],
        dispositivosPush: [],
        diario: [],
        conteudos: { vistos: [], favoritos: [] },
        documentos: [],
        ia: [],
        examesEnviados: [],
        iaNutri: { consentimentos: [], mensagens: [] },
        conversa: null, // Plano 25
        mensagens: [],
        laudosForaDoZip: false,
        aniversario: [],
        financeiro: [],
        tarefas: [],
        opinioes: [],
        pesquisasDeSatisfacao: [],
        questionarios: [],
        recordatorios: [],
        metas: [],
      },
      'Debby Silva',
    );
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('Plano 11: dados.json traz a seção "ia" com id, tipo, situação, datas, se o laudo saiu e para quem — nunca a sugestão; as linhas de exame mostram a origem', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const id = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'aplicada', linhasAplicadas: 1, encerradoEm: now, criadoEm: now, saiuEm: now });
    const naoSaiu = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'falhou', erro: 'laudo_longo', criadoEm: now });
    const pronta = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'pronta', criadoEm: now, resultado: { versao: 1, dataColeta: null, linhas: [{ nome: 'Glicose secreta', valorTexto: '92', unidade: 'mg/dL', referencia: null, pagina: 1 }], descartadas: 0 } });
    await withTenant(T.ctx, (tx) => tx.insert(exams).values({ tenantId: T.tenantId, patientId: p.id, data: '2026-09-01', titulo: 'Hemograma', valores: [{ nome: 'Glicemia de jejum', valor: 92, unidade: 'mg/dL', referencia: null, iaTarefaId: id }] }), app.db);
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.ia, escopo).toEqual(
        expect.arrayContaining([
          { id, tipo: 'leitura_exame', status: 'aplicada', criadoEm: now.toISOString(), encerradoEm: now.toISOString(), enviadoEm: now.toISOString(), provedor: DESTINO_ROTULO['anthropic-us'], destino: null },
          { id: pronta, tipo: 'leitura_exame', status: 'pronta', criadoEm: now.toISOString(), encerradoEm: null, enviadoEm: null, provedor: null, destino: null },
          { id: naoSaiu, tipo: 'leitura_exame', status: 'falhou', criadoEm: now.toISOString(), encerradoEm: null, enviadoEm: null, provedor: null, destino: null },
        ]),
      );
      expect(dados.ia, escopo).toHaveLength(3);
      expect(JSON.stringify(dados.ia), escopo).not.toMatch(/Glicose secreta|resultado/);
      expect(dados.exames[0].valores[0], escopo).toMatchObject({ iaTarefaId: id });
    }
    expect(pronta).toBeDefined();
  });

  it('RN-128 (Plano 14A): os campos legados da ciência saem só quando preenchidos', async () => {
    const T = await novoTenant(app.db);
    const informado = await novoPaciente(app.db, T.ctx);
    const nunca = await novoPaciente(app.db, T.ctx);
    // contexto vazio (o gatilho da T10 congela as colunas para qualquer sessão do app)
    await dono.db.update(patients).set({ iaAvisoVersao: '0.1-provisorio', iaAvisoEm: now, iaAvisoCanal: 'em_maos', iaRecusadaEm: now }).where(eq(patients.id, informado.id));
    for (const escopo of ['equipe', 'titular'] as const) {
      const a = await withTenant(T.ctx, (tx) => montarDados(tx, informado.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(a.dados.paciente, escopo).toMatchObject({ avisoIa: { versao: '0.1-provisorio', em: now.toISOString(), canal: 'em_maos' }, recusouIaEm: now.toISOString() });
      expect(a.dados.paciente, escopo).not.toHaveProperty('avisoIaEnviadoEm');
      const b = await withTenant(T.ctx, (tx) => montarDados(tx, nunca.id, now, 'America/Sao_Paulo', escopo), app.db);
      for (const campo of ['avisoIa', 'avisoIaEnviadoEm', 'recusouIaEm']) expect(b.dados.paciente, `${escopo} ${campo}`).not.toHaveProperty(campo);
    }
  });

  it('US-113: a seção ia traz o destino gravado no portão (antiga com saída e sem destino = Anthropic, EUA; sem saída, nenhum)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const eu = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'aplicada', linhasAplicadas: 1, encerradoEm: now, criadoEm: now, saiuEm: now, destino: 'bedrock-eu' });
    const antiga = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'aplicada', linhasAplicadas: 1, encerradoEm: now, criadoEm: now, saiuEm: now });
    const naoSaiu = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'falhou', erro: 'sem_autorizacao', criadoEm: now });
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.ia.find((t) => t.id === eu)).toMatchObject({ destino: 'bedrock-eu', provedor: 'Amazon Web Services (Claude), União Europeia', enviadoEm: now.toISOString() });
    expect(dados.ia.find((t) => t.id === antiga)).toMatchObject({ destino: null, provedor: 'Anthropic (Claude), Estados Unidos' });
    expect(dados.ia.find((t) => t.id === naoSaiu)).toMatchObject({ destino: null, provedor: null, enviadoEm: null });
  });

  it('US-113: autorizacoesIa (evento, versão, usos, destino com código e rótulo, canal, datas, IP e user-agent; nunca o HMAC) e o termo em papel no ZIP (autorizacao-ia/)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 0x20)]);
    const termo = await salvarArquivo(T.ctx, { tipo: 'ia_autorizacao_termo', conteudo: PDF, permitidos: ['pdf'], patientId: p.id }, { db: app.db, dataDir });
    const USOS = sql`array['leitura_laudos']::text[]`; // os usos da versão 0.1 (F2)
    await withTenant(T.ctx, async (tx) => {
      await tx.execute(sql`insert into ia_autorizacoes (tenant_id, patient_id, evento, versao, canal, registrado_por, email_hmac) values (${T.tenantId}, ${p.id}, 'pedido_email', '0.1-provisorio', 'link', ${T.nutriId}, 'hmac-secreto')`);
      await tx.execute(sql`insert into ia_autorizacoes (tenant_id, patient_id, evento, versao, usos, destino, canal, registrado_por, arquivo_path, em) values (${T.tenantId}, ${p.id}, 'autorizou', '0.1-provisorio', ${USOS}, 'bedrock-eu', 'papel', ${T.nutriId}, ${termo.caminho}, '2026-10-01T03:00:00Z')`);
    }, app.db);
    await withTenant(ctxPaciente(T.tenantId, p.id), (tx) => tx.execute(sql`insert into ia_autorizacoes (tenant_id, patient_id, evento, canal, registrado_por, ip, user_agent) values (${T.tenantId}, ${p.id}, 'retirou', 'app', app_current_user(), '203.0.113.7', 'Mozilla/5.0')`), app.db);
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.paciente.autorizacoesIa, escopo).toEqual([
        { evento: 'pedido_email', versao: '0.1-provisorio', usos: null, destino: null, canal: 'link', em: expect.any(String), registradoEm: expect.any(String), ip: null, userAgent: null, termo: null },
        { evento: 'autorizou', versao: '0.1-provisorio', usos: ['leitura_laudos'], destino: { codigo: 'bedrock-eu', rotulo: 'Amazon Web Services (Claude), União Europeia' }, canal: 'papel', em: '2026-10-01T03:00:00.000Z', registradoEm: expect.any(String), ip: null, userAgent: null, termo: null },
        { evento: 'retirou', versao: null, usos: null, destino: null, canal: 'app', em: expect.any(String), registradoEm: expect.any(String), ip: '203.0.113.7', userAgent: 'Mozilla/5.0', termo: null },
      ]);
      expect(JSON.stringify(dados), escopo).not.toContain('hmac-secreto');
    }
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false });
    const zip = await zipDoPedido(T, id);
    const nome = Object.keys(zip).find((n) => n.startsWith('autorizacao-ia/'));
    expect(nome).toBe('autorizacao-ia/2026-10-01-01.pdf');
    expect(Buffer.from(zip[nome!]).equals(PDF)).toBe(true);
    const dados = JSON.parse(strFromU8(zip['dados.json']));
    expect(dados.paciente.autorizacoesIa[1].termo).toBe('autorizacao-ia/2026-10-01-01.pdf');
  });

  it('apagar a conta de quem pediu a exportação não esbarra na auditoria (solicitado_por sem FK, como o ator do audit_log)', async () => {
    const { T, p } = await prontuarioCompleto();
    await solicitarExportacao(T.ctx, p.id, deps);
    await expect(app.db.delete(user).where(eq(user.id, T.nutriId))).resolves.toBeDefined();
  });

  it('dados.json: "Sim"/"Não" só nas perguntas sim/não — texto livre sai como foi digitado', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const modelo = await salvarModelo(
      T.ctx,
      null,
      {
        nome: 'Hábitos',
        perguntas: [
          { tipo: 'sim_nao', rotulo: 'Fuma', obrigatoria: false },
          { tipo: 'texto_curto', rotulo: 'Observação', obrigatoria: false },
          { tipo: 'numero', rotulo: 'Peso habitual', obrigatoria: false, unidade: 'kg' },
        ],
      },
      app.db,
    );
    const [fuma, obs, peso] = (await buscarModelo(T.ctx, modelo, app.db))!.schema.perguntas;
    await preencherAnamnese(
      T.ctx,
      T.tenant,
      p.id,
      modelo,
      { [fuma.id]: 'nao', [obs.id]: 'nao', [peso.id]: '70,5' },
      deps,
    );
    const { dados } = await withTenant(
      T.ctx,
      (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo'),
      app.db,
    );
    expect(dados.anamneses[0].respostas).toEqual([
      { pergunta: 'Fuma', resposta: 'Não' },
      { pergunta: 'Observação', resposta: 'nao' },
      { pergunta: 'Peso habitual', resposta: '70,5 kg' }, // número com a unidade da pergunta
    ]);
  });

  it('P-16 (b): no escopo do titular, o rascunho do plano fica fora; no da equipe, entra', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id: rascunho } = await criarRascunho(T.ctx, p.id, { db: app.db });
    const equipe = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo'), app.db);
    const titular = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(equipe.dados.planos.map((x) => x.status)).toContain('rascunho');
    expect(titular.dados.planos.map((x) => x.status)).not.toContain('rascunho');
    expect(rascunho).toBeTruthy();
  });

  it('D15 / US-054: o dados.json leva os conteúdos que o titular abriu e favoritou e a sugestão de receita da refeição (o título)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const rotulos = await novoConteudo(app.db, T); // "Como ler rótulos", para todos
    const panqueca = await novoConteudo(app.db, T, { tipo: 'receita', titulo: 'Panqueca de aveia', receita: { rendimento: 1000, porcao: 250, ingredientes: [{ foodId: idTaco(3), g: 200 }] } });
    await withTenant(T.ctx, (tx) => tx.execute(sql`insert into content_views (tenant_id, content_id, patient_id, visto_em) values (${T.tenantId}, ${rotulos.id}, ${p.id}, '2026-09-30T12:00:00Z')`), app.db);
    const { id: planId } = await criarRascunho(T.ctx, p.id, { db: app.db });
    await salvarRascunho(T.ctx, planId, {
      revisao: 0, envio: randomUUID(), titulo: 'Plano alimentar', metaKcal: '', mostrarCalorias: false, orientacoes: '',
      refeicoes: [{ id: randomUUID(), nome: 'Café da manhã', horario: '07:00', observacao: '', recipeContentId: panqueca.id, itens: [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null, substituiItemId: null }] }],
    }, { db: app.db });
    await publicarPlano(T.ctx, p.id, planId, deps);
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.conteudos).toEqual({ vistos: [{ titulo: 'Como ler rótulos', vistoEm: '2026-09-30T12:00:00.000Z' }], favoritos: [] });
    expect(dados.planos[0].refeicoes[0].sugestaoDeReceita).toBe('Panqueca de aveia');
    // despublicada e renomeada como rascunho interno: o titular não recebe o título (o portal também esconde); a equipe, sim
    await withTenant(T.ctx, (tx) => tx.execute(sql`update contents set status = 'rascunho', publicado_em = null, titulo = 'Panqueca – rever' where id = ${panqueca.id}`), app.db);
    const titular = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(titular.dados.planos[0].refeicoes[0].sugestaoDeReceita).toBeNull();
    const equipe = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    expect(equipe.dados.planos[0].refeicoes[0].sugestaoDeReceita).toBe('Panqueca – rever');
  });

  it('D04-1: as versões do plano saem em uma leitura de meal_items (sem N+1), na ordem, com os nomes e as substituições', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const principal = randomUUID();
    const { id: v1 } = await criarRascunho(T.ctx, p.id, { db: app.db });
    await salvarRascunho(T.ctx, v1, {
      revisao: 0, envio: randomUUID(), titulo: 'Plano alimentar', metaKcal: '', mostrarCalorias: false, orientacoes: '',
      refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', itens: [
        { id: principal, foodId: idTaco(3), quantidadeG: '100', medida: null, substituiItemId: null },
        { id: randomUUID(), foodId: idTaco(3), quantidadeG: '80', medida: null, substituiItemId: principal },
      ] }],
    }, { db: app.db });
    await publicarPlano(T.ctx, p.id, v1, deps);
    let atual = v1;
    for (let i = 0; i < 3; i++) {
      atual = (await editarPublicado(T.ctx, p.id, atual, deps)).id;
      if (i < 2) await publicarPlano(T.ctx, p.id, atual, deps); // a 4ª versão fica em rascunho
    }
    const consultas: string[] = [];
    const db = drizzle({ client: app.pool, schema, logger: { logQuery: (q) => void consultas.push(q) } });
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo'), db);
    expect(consultas.filter((q) => /from "meal_items"/.test(q))).toHaveLength(1);
    expect(dados.planos.map((x) => [x.versao, x.status])).toEqual([[1, 'arquivado'], [2, 'arquivado'], [3, 'publicado'], [4, 'rascunho']]);
    for (const pl of dados.planos)
      expect(pl.refeicoes).toEqual([{ nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: { rotulo: 'Todos os dias', numeros: [0, 1, 2, 3, 4, 5, 6] }, descricaoLivre: null, sugestaoDeReceita: null, itens: [
        { alimento: 'Arroz, tipo 1, cozido', quantidadeG: 100, medida: null, substituiDe: null, fonte: 'taco', micros: pl.status === 'rascunho' ? null : expect.any(Object) },
        { alimento: 'Arroz, tipo 1, cozido', quantidadeG: 80, medida: null, substituiDe: 'Arroz, tipo 1, cozido', fonte: 'taco', micros: pl.status === 'rascunho' ? null : expect.any(Object) },
      ] }]);
  });

  it('RN-257 (Plano 19): modo, macros, perfil congelado, nutrientes exibidos, dias, texto livre, fonte e micros dos itens, listas e conteúdos ligados — o titular só recebe conteúdo ligado que existe e está publicado', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const perfil = await withTenant(
      T.ctx,
      async (tx) => (await tx.insert(referenciasNutrientes).values({ tenantId: T.tenantId, nome: 'Mulher 19 a 50 anos', fonte: 'DRI/IOM 2006', valores: { ferro_mg: { meta: 18, maximo: 45 } } }).returning())[0],
      app.db,
    );
    const item = () => ({ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null, substituiItemId: null });
    const { id: planId } = await criarRascunho(T.ctx, p.id, { db: app.db });
    await salvarRascunho(T.ctx, planId, {
      revisao: 0, envio: randomUUID(), titulo: 'Plano alimentar', metaKcal: '2000', mostrarCalorias: false, orientacoes: '',
      referenciaId: perfil.id, nutrientesExibidos: ['ferro_mg', 'calcio_mg'],
      refeicoes: [
        { id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: [1, 2, 3, 4, 5], itens: [item()] },
        { id: randomUUID(), nome: 'Almoço', horario: '13:00', observacao: '', diasSemana: [0, 6], itens: [item()] },
      ],
    }, { db: app.db });
    const dono = { planId, patientId: p.id };
    const { id: listaId } = await salvarLista(T.ctx, null, { nome: 'Trocas do dia a dia', orientacao: 'Troque um item por outro do mesmo grupo.', grupos: [{ id: randomUUID(), nome: 'Carboidratos', itens: [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null }] }] }, { db: app.db });
    const lista = await ligarLista(T.ctx, dono, listaId, { db: app.db, now });
    const prato = await novoConteudo(app.db, T, { titulo: 'Como montar o prato' });
    const velho = await novoConteudo(app.db, T, { titulo: 'Material antigo' });
    const despublicado = await novoConteudo(app.db, T, { tipo: 'receita', titulo: 'Panqueca de aveia' });
    const emPreparo = await novoConteudo(app.db, T, { tipo: 'receita', titulo: 'Bolo em preparo', status: 'rascunho' });
    for (const c of [prato, velho, despublicado, emPreparo]) await ligarConteudo(T.ctx, dono, c.id, { db: app.db });
    await publicarPlano(T.ctx, p.id, planId, deps);
    await excluirConteudo(T.ctx, velho.id, { db: app.db });
    await despublicarConteudo(T.ctx, despublicado.id, { db: app.db });

    const [taco] = await withTenant(T.ctx, (tx) => tx.select({ micros: foods.micros }).from(foods).where(eq(foods.id, idTaco(3))), app.db);
    expect(Object.keys(taco.micros).length).toBeGreaterThan(0);
    const itemExportado = { alimento: 'Arroz, tipo 1, cozido', quantidadeG: 100, medida: null, substituiDe: null, fonte: 'taco', micros: taco.micros };
    const comum = {
      versao: 1, status: 'publicado', titulo: 'Plano alimentar', publicadoEm: expect.any(String), metaKcal: 2000, orientacoes: '',
      modo: 'calculado', macrosPrescritos: null, nutrientesExibidos: ['ferro_mg', 'calcio_mg'],
      referencia: { nome: 'Mulher 19 a 50 anos', fonte: 'DRI/IOM 2006', valores: { ferro_mg: { meta: 18, maximo: 45 } } },
      refeicoes: [
        { nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: { rotulo: 'Segunda a sexta', numeros: [1, 2, 3, 4, 5] }, descricaoLivre: null, sugestaoDeReceita: null, itens: [itemExportado] },
        { nome: 'Almoço', horario: '13:00', observacao: '', diasSemana: { rotulo: 'Sábado e domingo', numeros: [0, 6] }, descricaoLivre: null, sugestaoDeReceita: null, itens: [itemExportado] },
      ],
      listasSubstituicao: [{ nome: 'Trocas do dia a dia', orientacao: 'Troque um item por outro do mesmo grupo.', copiadaEm: now.toISOString(), grupos: lista.grupos }],
    };
    const equipe = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    const titular = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(equipe.dados.planos).toEqual([
      { ...comum, conteudosLigados: [
        { tipo: 'orientacao', titulo: 'Como montar o prato' },
        { tipo: null, titulo: 'Material antigo (excluído)' },
        { tipo: 'receita', titulo: 'Panqueca de aveia' },
        { tipo: 'receita', titulo: 'Bolo em preparo' },
      ] },
    ]);
    // o titular: só o conteúdo que existe e está publicado (o excluído, o despublicado e o rascunho ficam fora)
    expect(titular.dados.planos).toEqual([{ ...comum, conteudosLigados: [{ tipo: 'orientacao', titulo: 'Como montar o prato' }] }]);
    expect(JSON.stringify(titular.dados)).not.toMatch(/Material antigo|Panqueca de aveia|Bolo em preparo/);
  });

  it('RN-257: cópia da lista ligada fora do formato não derruba a exportação (sai com nome, orientação e data, sem grupos)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id: planId } = await criarRascunho(T.ctx, p.id, { db: app.db });
    await salvarRascunho(T.ctx, planId, {
      revisao: 0, envio: randomUUID(), titulo: 'Plano alimentar', metaKcal: '2000', mostrarCalorias: false, orientacoes: '',
      refeicoes: [{ id: randomUUID(), nome: 'Almoço', horario: '12:00', observacao: '', diasSemana: [0, 1, 2, 3, 4, 5, 6], itens: [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null, substituiItemId: null }] }],
    }, { db: app.db });
    const { id: listaId } = await salvarLista(T.ctx, null, { nome: 'Trocas', orientacao: 'Troque no mesmo grupo.', grupos: [{ id: randomUUID(), nome: 'Carboidratos', itens: [{ id: randomUUID(), foodId: idTaco(3), quantidadeG: '100', medida: null }] }] }, { db: app.db });
    await ligarLista(T.ctx, { planId, patientId: p.id }, listaId, { db: app.db, now });
    await publicarPlano(T.ctx, p.id, planId, deps);
    // a cópia estragada (objeto, para passar o CHECK da tabela, mas fora do esquema de lerCopiaDaLista)
    await dono.db.update(planoListasSubstituicao).set({ conteudo: { grupos: 'estragado' } }).where(eq(planoListasSubstituicao.planId, planId));

    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.planos[0].listasSubstituicao).toEqual([{ nome: 'Trocas', orientacao: 'Troque no mesmo grupo.', copiadaEm: now.toISOString(), grupos: [] }]);
  });

  it('RN-257: o plano em texto livre leva a descrição de cada refeição e os dias', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await planoPublicado(app.db, T, p.id, { modo: 'livre', refeicoes: [{ nome: 'Almoço', horario: '12:00', dias: [1, 3, 5], descricaoLivre: 'Arroz, feijão e salada.', itens: [] }] });
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.planos[0]).toMatchObject({ modo: 'livre', referencia: null, refeicoes: [{ diasSemana: { rotulo: 'Segunda, quarta e sexta', numeros: [1, 3, 5] }, descricaoLivre: 'Arroz, feijão e salada.', itens: [] }] });
  });

  it('US-046: pedida pelo titular, o e-mail vai para a conta dele com o link do portal; diário (texto e foto) no ZIP', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, email, userId } = await pacienteComConta(app.db, T);
    await withTenant(T.ctx, (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId: p.id, dataHora: new Date('2026-09-30T15:00:00Z'), refeicao: 'Almoço', texto: 'arroz', comentarioNutri: 'Ótimo!' }), app.db);
    const foto = await salvarArquivo(T.ctx, { tipo: 'diario_foto', conteudo: JPEG, permitidos: ['jpg'], patientId: p.id }, { db: app.db, dataDir });
    await withTenant(T.ctx, (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId: p.id, dataHora: new Date('2026-10-01T11:00:00Z'), refeicao: 'Café da manhã', fotoPath: foto.caminho, fotoStatus: 'pronta' }), app.db);
    const id = await solicitarExportacao({ ...ctxPaciente(T.tenantId, p.id), actorUserId: userId }, p.id, { db: app.db, escopo: 'titular' });
    await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { db: app.db, dataDir, appUrl: 'http://localhost:3000', ultimaTentativa: false });
    const [msg] = await emailsNaFila('exportacao_pronta', email);
    expect(msg).toMatchObject({ link: `http://localhost:3000/p/meus-dados/exportacoes/${id}?v=${T.tenantId}`, titular: true }); // ?v=: o consultório do pedido
    const dados = await dadosDoZip(T, id);
    expect(dados.diario).toEqual([
      expect.objectContaining({ refeicao: 'Almoço', texto: 'arroz', comentarioNutri: 'Ótimo!', foto: null }),
      expect.objectContaining({ refeicao: 'Café da manhã', texto: null, foto: 'diario/2026-10-01-2.jpg' }),
    ]);
    const zip = await zipDoPedido(T, id);
    expect(Buffer.from(zip['diario/2026-10-01-2.jpg']).equals(JPEG)).toBe(true); // o JPEG convertido; o original nunca vai
    expect(dados.laudosForaDoZip).toBe(false);
  });

  it('Plano 10A (US-150 base): o ZIP do titular traz o PDF assinado em documentos/ e não traz o rascunho nem a justificativa de outro paciente', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId } = await pacienteComConta(app.db, T);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const conteudo = { versao: 1, tipo: 'receita', itens: [], orientacoes: 'Tomar com água.' };
    const PDF = pdfDeTeste('receita assinada');
    const emitido = async (patientId: string) => {
      const d = await documentoNoBanco(app.db, T.ctx, patientId, { status: 'assinado', conteudo });
      mkdirSync(path.dirname(path.join(dataDir, d.pdfPath!)), { recursive: true });
      writeFileSync(path.join(dataDir, d.pdfPath!), PDF);
      return d;
    };
    const comJustificativa = async (patientId: string, j: string) => {
      const d = await documentoNoBanco(app.db, T.ctx, patientId, { conteudo: { ...conteudo, orientacoes: j } });
      await withTenant(T.ctx, (tx) => tx.execute(sql`insert into signed_document_notes (tenant_id, patient_id, documento_id, justificativa_uso) values (${T.tenantId}, ${patientId}, ${d.id}, ${j})`), app.db);
      return d;
    };
    const d = await emitido(p.id);
    await comJustificativa(p.id, 'J do rascunho');
    const deOutro = await emitido(outro.id);
    await comJustificativa(outro.id, 'J de outro paciente');

    const id = await solicitarExportacao({ ...ctxPaciente(T.tenantId, p.id), actorUserId: userId }, p.id, { db: app.db, escopo: 'titular' });
    await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { db: app.db, dataDir, appUrl: 'http://localhost:3000', ultimaTentativa: false });
    const dados = await dadosDoZip(T, id);
    expect(dados.documentos).toHaveLength(1);
    expect(dados.documentos[0]).toMatchObject({ tipo: 'Receita', situacao: 'Assinado', orientacoes: 'Tomar com água.', assinatura: 'Digitalizado', sha256: 'a'.repeat(64) });
    const nome = dados.documentos[0].pdf as string;
    expect(nome).toMatch(/^documentos\/\d{4}-\d{2}-\d{2}-01\.pdf$/);
    const zip = await zipDoPedido(T, id);
    expect(Buffer.from(zip[nome]).equals(PDF)).toBe(true);
    expect(Object.keys(zip).filter((k) => k.startsWith('documentos/'))).toEqual([nome]);
    const json = JSON.stringify(dados);
    for (const fora of ['J do rascunho', 'J de outro paciente', deOutro.codigo!.slice(0, 4) + '-' + deOutro.codigo!.slice(4, 8)]) expect(json).not.toContain(fora);
    expect(json).toContain(d.codigo!.slice(0, 4) + '-' + d.codigo!.slice(4, 8));

    // a equipe recebe também o rascunho, com a justificativa (D15)
    const equipe = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    expect(equipe.dados.documentos.map((x) => [x.situacao, 'justificativaDeUso' in x ? x.justificativaDeUso : undefined])).toEqual([['Assinado', null], ['Rascunho', 'J do rascunho']]);
    expect(equipe.laudos.filter((l) => l.tipo === 'documento').map((l) => l.caminho)).toEqual([d.pdfPath]);
  });

  it('Plano 22 (T8, RN-399, PM-E13): a solicitação de exames em `documentos` — exames, indicação e orientações; o titular só a emitida, sem justificativa de uso', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const solicitacao = {
      versao: 1, tipo: 'solicitacao_exames', exames: [{ nome: 'Hemograma completo', painel: true }, { nome: 'Glicemia de jejum' }],
      indicacaoClinica: 'Acompanhar a resposta à dieta.', orientacoes: 'Jejum de 8 horas.', orientacoesFormato: 'marcacao',
    };
    await documentoNoBanco(app.db, T.ctx, p.id, { status: 'assinado', tipo: 'solicitacao_exames', conteudo: solicitacao });
    await documentoNoBanco(app.db, T.ctx, p.id, { tipo: 'solicitacao_exames', conteudo: { ...solicitacao, exames: [{ nome: 'Ferritina' }], indicacaoClinica: 'Rascunho da equipe' } });
    const dados = async (escopo: 'titular' | 'equipe') => (await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db)).dados.documentos;
    const titular = await dados('titular');
    expect(titular).toEqual([
      expect.objectContaining({
        tipo: 'Solicitação de exames laboratoriais', situacao: 'Assinado',
        exames: [{ nome: 'Hemograma completo', painel: true }, { nome: 'Glicemia de jejum', painel: false }],
        indicacaoClinica: 'Acompanhar a resposta à dieta.', orientacoes: 'Jejum de 8 horas.',
      }),
    ]);
    expect(titular[0]).not.toHaveProperty('justificativaDeUso');
    expect(titular[0]).not.toHaveProperty('itens');
    expect(JSON.stringify(titular)).not.toContain('Rascunho da equipe');
    // controle positivo: a equipe recebe também o rascunho
    const equipe = await dados('equipe');
    expect(equipe.map((d) => [d.situacao, 'indicacaoClinica' in d ? d.indicacaoClinica : undefined]).sort()).toEqual([['Assinado', 'Acompanhar a resposta à dieta.'], ['Rascunho', 'Rascunho da equipe']]);
  });

  it('Plano 22 (T9, RN-392, PM-E13): a fórmula magistral fitoterápica descrita item a item em `documentos` (um composto por linha), com as orientações como foram escritas', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const formula = {
      tipo: 'formula_fitoterapica', formaFarmaceutica: 'Cápsula', via: 'oral', posologia: '1 cápsula à noite', duracao: '30 dias',
      compostos: [
        { nomenclatura: 'Passiflora incarnata L.', parte: 'Folhas', extracao: 'Extrato seco', padronizacao: '', quantidade: 200, unidade: 'mg' },
        { nomenclatura: 'Matricaria chamomilla L.', parte: 'Flores', extracao: 'Extrato seco', padronizacao: '1,2% de apigenina', quantidade: 150.5, unidade: 'mg' },
      ],
    };
    await documentoNoBanco(app.db, T.ctx, p.id, { status: 'assinado', conteudo: { versao: 1, tipo: 'receita', itens: [formula], orientacoes: '**Tomar à noite**', orientacoesFormato: 'marcacao' } });
    const docs = (await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db)).dados.documentos;
    expect(docs).toEqual([
      expect.objectContaining({
        tipo: 'Receita', situacao: 'Assinado', orientacoes: '**Tomar à noite**',
        itens: [{
          titulo: 'Fórmula magistral fitoterápica',
          linhas: [
            'Passiflora incarnata L. · Folhas · Extrato seco · 200 mg',
            'Matricaria chamomilla L. · Flores · Extrato seco · Padronização: 1,2% de apigenina · 150,5 mg',
            'Forma farmacêutica: Cápsula', 'Via: Oral', 'Posologia: 1 cápsula à noite', 'Duração: 30 dias',
          ],
        }],
      }),
    ]);
  });

  it('L-2: titular que deixou de ser ativo depois de pedir os dados — o pedido dele vira "falhou", sem ZIP e sem e-mail; o da equipe segue gerando', async () => {
    for (const status of ['bloqueado', 'arquivado'] as const) {
      const T = await novoTenant(app.db);
      const { paciente: p, email, userId } = await pacienteComConta(app.db, T);
      const doTitular = await solicitarExportacao({ ...ctxPaciente(T.tenantId, p.id), actorUserId: userId }, p.id, { db: app.db, escopo: 'titular' });
      await withTenant(T.ctx, (tx) => tx.update(patients).set({ status }).where(eq(patients.id, p.id)), app.db);
      // achado 8 do /code-review: desiste antes de montar o PDF (e o ZIP), não só na reserva
      const renderizar = vi.fn(renderizarProntuario);
      expect(await gerarExportacao({ tenantId: T.tenantId, exportId: doTitular }, { ...deps, ultimaTentativa: false, renderizar })).toBe('falhou');
      expect(renderizar).not.toHaveBeenCalled();
      expect(await estadoDaExportacao(T.ctx, p.id, doTitular, app.db, now)).toEqual({ estado: 'falhou' });
      expect(await emailsNaFila('exportacao_pronta', email)).toEqual([]); // o link cairia em /p/sem-acesso
      expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'exportacao')), app.db)).toEqual([]);
      // US-018: a nutricionista exporta o prontuário bloqueado ou arquivado normalmente
      const daEquipe = await solicitarExportacao(T.ctx, p.id, deps);
      expect(await gerarExportacao({ tenantId: T.tenantId, exportId: daEquipe }, { ...deps, ultimaTentativa: false })).toBe('pronta');
    }
  });

  it('L-3: pendente perdido (> 30 min) aparece como "falhou" na página do link e em "Exportações recentes" (o pedido novo já o trata assim)', async () => {
    const { T, p } = await prontuarioCompleto();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    const em30 = new Date(now.getTime() + 30 * 60_000);
    const em31 = new Date(now.getTime() + 31 * 60_000);
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, em30)).toEqual({ estado: 'pendente' });
    expect((await exportacoesRecentes(T.ctx, p.id, app.db, em30))[0].status).toBe('pendente');
    expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, em31)).toEqual({ estado: 'falhou' });
    expect((await exportacoesRecentes(T.ctx, p.id, app.db, em31))[0].status).toBe('falhou');
  });

  it('foto do diário no ZIP com a data no fuso do tenant: o registro das 23:30 de Brasília sai com o próprio dia', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const foto = await salvarArquivo(T.ctx, { tipo: 'diario_foto', conteudo: JPEG, permitidos: ['jpg'], patientId: p.id }, { db: app.db, dataDir });
    // 02:30 UTC do dia 2 = 23:30 do dia 1 em São Paulo
    await withTenant(T.ctx, (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId: p.id, dataHora: new Date('2026-10-02T02:30:00Z'), refeicao: 'Ceia', fotoPath: foto.caminho, fotoStatus: 'pronta' }), app.db);
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false });
    expect((await dadosDoZip(T, id)).diario).toEqual([expect.objectContaining({ refeicao: 'Ceia', foto: 'diario/2026-10-01-1.jpg' })]);
    expect(Object.keys(await zipDoPedido(T, id))).toContain('diario/2026-10-01-1.jpg');
  });

  it('RNF-11: a falha da exportação vai para o log só com o código do erro, nunca a mensagem (que num EACCES leva o caminho do arquivo)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      const disco = Object.assign(new Error(`EACCES: permission denied, open '/data/${T.tenantId}/diario/foto.jpg'`), { code: 'EACCES' });
      const r = await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: true, renderizar: async () => Promise.reject(disco) });
      expect(r).toBe('falhou');
      expect(erro).toHaveBeenCalledWith(expect.objectContaining({ motivo: 'EACCES', exportId: id }), 'falha ao gerar exportação');
      expect(JSON.stringify(erro.mock.calls)).not.toContain('/data/');
    } finally {
      erro.mockRestore();
    }
  });

  it('RNF-11 (achado 5 do /code-review): o erro relançado ao pg-boss (antes da última tentativa) sai do worker só com a fila e o código', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      const disco = Object.assign(new Error(`EACCES: permission denied, open '/data/${T.tenantId}/diario/foto.jpg'`), { code: 'EACCES', path: `/data/${T.tenantId}/diario/foto.jpg` });
      const job = semDetalhe('exportacao-paciente', gerarExportacao); // como o worker registra o job
      const err = await job({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false, renderizar: async () => Promise.reject(disco) }).catch((e: unknown) => e);
      expect((err as Error).message).toBe('falha no job exportacao-paciente (EACCES)');
      // o que o pg-boss guarda (serialize-error: message, stack e as propriedades próprias, como `path`)
      const serializado = JSON.stringify(err, Object.getOwnPropertyNames(err));
      for (const segredo of ['/data/', T.tenantId, p.id, id]) expect(serializado).not.toContain(segredo);
      expect(await estadoDaExportacao(T.ctx, p.id, id, app.db, now)).toEqual({ estado: 'pendente' }); // o pg-boss tenta de novo
    } finally {
      erro.mockRestore();
    }
  });

  it('fotos do diário acima do teto de memória ficam de fora com o aviso, como os laudos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const foto = await salvarArquivo(T.ctx, { tipo: 'diario_foto', conteudo: JPEG, permitidos: ['jpg'], patientId: p.id }, { db: app.db, dataDir });
    await withTenant(T.ctx, (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId: p.id, refeicao: 'Jantar', fotoPath: foto.caminho, fotoStatus: 'pronta' }), app.db);
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false, limiteLaudosBytes: 100 })).toBe('pronta');
    const dados = await dadosDoZip(T, id);
    expect(dados.diario).toEqual([expect.objectContaining({ refeicao: 'Jantar', foto: null })]);
    expect(dados.laudosForaDoZip).toBe(true);
    expect(Object.keys(await zipDoPedido(T, id)).sort()).toEqual(['dados.json', 'prontuario.pdf']);
  });

  it('D16: pedidos do titular e da equipe não se misturam — o pendente de um não é reaproveitado nem marcado "falhou" pelo outro', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId } = await pacienteComConta(app.db, T);
    const ctxTitular = ctxPaciente(T.tenantId, p.id, userId);
    const daEquipe = await solicitarExportacao(T.ctx, p.id, deps);
    const doTitular = await solicitarExportacao(ctxTitular, p.id, { ...deps, escopo: 'titular' });
    expect(doTitular).not.toBe(daEquipe);
    expect(await solicitarExportacao(T.ctx, p.id, deps)).toBe(daEquipe); // duplo clique da equipe: o mesmo
    expect(await solicitarExportacao(ctxTitular, p.id, { ...deps, escopo: 'titular' })).toBe(doTitular);
    // 31 min depois a equipe pede de novo: só o pendente DELA vira "falhou"; o do titular segue pendente
    const depois = { ...deps, now: new Date(now.getTime() + 31 * 60_000) };
    expect(await solicitarExportacao(T.ctx, p.id, depois)).not.toBe(daEquipe);
    expect(await estadoDaExportacao(T.ctx, p.id, daEquipe, app.db, depois.now)).toEqual({ estado: 'falhou' });
    // a linha do titular não foi tocada (na tela, com 31 min, ela também já aparece como "falhou" — L-3)
    const [linha] = await withTenant(T.ctx, (tx) => tx.select().from(dataExports).where(eq(dataExports.id, doTitular)), app.db);
    expect(linha).toMatchObject({ escopo: 'titular', solicitadoPor: userId, status: 'pendente' });
    // R14 (c): com o filtro de escopo, o pedido da equipe não existe para quem pede só os do titular
    expect(await estadoDaExportacao(T.ctx, p.id, daEquipe, app.db, depois.now, { escopo: 'titular' })).toEqual({ estado: 'inexistente' });
    expect(await estadoDaExportacao(T.ctx, p.id, doTitular, app.db, now, { escopo: 'titular' })).toEqual({ estado: 'pendente' });
  });

  it('D16: o ZIP do titular pronto não apaga o da equipe (um ZIP válido por paciente e escopo); cada e-mail vai para quem pediu', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId, email } = await pacienteComConta(app.db, T);
    const daEquipe = await solicitarExportacao(T.ctx, p.id, deps);
    await gerarExportacao({ tenantId: T.tenantId, exportId: daEquipe }, { ...deps, ultimaTentativa: false });
    const doTitular = await solicitarExportacao(ctxPaciente(T.tenantId, p.id, userId), p.id, { ...deps, escopo: 'titular' });
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: doTitular }, { ...deps, ultimaTentativa: false })).toBe('pronta');
    expect((await estadoDaExportacao(T.ctx, p.id, daEquipe, app.db, now)).estado).toBe('pronta');
    const [daNutri] = await emailsNaFila('exportacao_pronta', `nutri-${T.nutriId.slice(0, 8)}@teste.dev`);
    expect(daNutri.link).toBe(`http://localhost:3000/painel/pacientes/${p.id}/exportacoes/${daEquipe}`);
    expect(daNutri.titular).toBe(false);
    const [doPaciente] = await emailsNaFila('exportacao_pronta', email);
    expect(doPaciente).toMatchObject({ link: `http://localhost:3000/p/meus-dados/exportacoes/${doTitular}?v=${T.tenantId}`, titular: true });
    // um segundo pedido do titular, pronto, apaga o primeiro do titular — e o da equipe continua
    const outro = await solicitarExportacao(ctxPaciente(T.tenantId, p.id, userId), p.id, { ...deps, escopo: 'titular' });
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: outro }, { ...deps, ultimaTentativa: false })).toBe('pronta');
    expect((await estadoDaExportacao(T.ctx, p.id, doTitular, app.db, now)).estado).toBe('expirada');
    expect((await estadoDaExportacao(T.ctx, p.id, daEquipe, app.db, now)).estado).toBe('pronta');
  });

  it('PDF: circunferências, dobras com o protocolo e pedidos do titular aparecem; números no formato da tela, sem notação exponencial', async () => {
    const pdf = await renderizarProntuario(
      {
        versao: 1,
        geradoEm: now.toISOString(),
        dataEmissao: '2026-10-01',
        paciente: {
          nome: 'Ana Souza',
          dataNascimento: '1991-03-10',
          sexo: 'F',
          email: 'ana@ex.com',
          telefone: null,
          status: 'ativo',
          cadastradoEm: now.toISOString(),
          autorizacoesIa: [],
          pesoOcultoNoAppEm: null,
          lembretesPausadosEm: null,
          cadastro: null,
        },
        anamneses: [],
        antropometria: [
          avaliacaoExportada({
            percGordura: 24.44,
            metodoComposicao: 'dobras',
            protocolo: 'jp7',
            protocoloRotulo: 'Jackson, Pollock e Ward, 7 dobras (1980)',
            circunferencias: { coxa: 50, cintura: 80.5 },
            dobrasMm: { triceps: 12 },
          }),
        ],
        gastoEnergetico: [],
        exames: [
          {
            data: '2026-09-01',
            titulo: 'Traço',
            temLaudo: false,
            laudo: null,
            valores: [{ nome: 'Marcador', valor: 0.0000001, unidade: 'mg/L', referencia: null }],
            versoesAnteriores: [],
            notaDeInterpretacao: null,
            mostradoNoAppEm: null,
          },
        ],
        atendimentos: [],
        planos: [],
        pedidosLgpd: [
          {
            tipo: 'exportacao',
            status: 'concluido',
            prazo: '2026-10-16',
            concluidoEm: '2026-10-01T15:00:00.000Z',
          },
        ],
        consultas: [],
        lembretes: [],
        lembretesDeRotina: [],
        aceitesDoTermo: [],
        dispositivosPush: [],
        diario: [],
        conteudos: { vistos: [], favoritos: [] },
        documentos: [],
        ia: [],
        examesEnviados: [],
        iaNutri: { consentimentos: [], mensagens: [] },
        conversa: null, // Plano 25
        mensagens: [],
        laudosForaDoZip: false,
        aniversario: [],
        financeiro: [],
        tarefas: [],
        opinioes: [],
        pesquisasDeSatisfacao: [],
        questionarios: [],
        recordatorios: [],
        metas: [],
      },
      'Debby Silva',
    );
    const texto = textoDoPdf(pdf);
    for (const t of [
      'Jackson, Pollock e Ward, 7 dobras (1980)',
      // Plano 21: na ordem dos grupos (a cintura, do tronco) e a medida antiga no fim, pelo rótulo da fonte única
      'Cintura 80,5 cm · Coxa (medida antiga) 50 cm',
      'Tríceps 12 mm',
      'Pedidos do titular (LGPD)',
      'Exportação',
      'prazo 16/10/2026',
      'peso 60,50 kg',
    ])
      expect(texto).toContain(t);
    expect(texto).not.toMatch(/\de-\d/);
  });

  it('PDF: caracteres fora do WinAnsi da Helvetica viram equivalentes, nunca outro caractere em silêncio', () => {
    expect(paraWinAnsi('≥ 40 mg/dL · ≤ 99 · −3,2 kg')).toBe('>= 40 mg/dL · <= 99 · -3,2 kg');
    expect(paraWinAnsi('ação – “ok” 😀')).toBe('ação – “ok” ?');
  });

  it('o PDF e o ZIP ficam fora do grafo do Next: nada de src/app (nem proxy, instrumentation, next.config) alcança exportacao-job, prontuario-pdf, plano-pdf, documento-pdf, digitalizada-job ou @react-pdf, direta ou indiretamente', () => {
    // R11 (T13): o mesmo grafo transitivo da guarda do push (test/grafo-de-imports.ts), em vez da busca por texto nos imports diretos
    const g = grafoDeImports(raizesDoNext());
    expect(g.arquivos.has('src/modules/pacientes/exportacao.ts'), 'o grafo anda de verdade (a tela de privacidade pede a exportação)').toBe(true);
    // Plano 10A: o PDF preparado da receita e o da digitalizada (digitalizada-job nasce na T9; antes dela, passa por não existir)
    for (const proibido of [
      'src/modules/pacientes/exportacao-job.ts', 'src/modules/pacientes/prontuario-pdf.tsx', 'src/modules/plano-alimentar/plano-pdf.tsx', 'src/modules/plano-alimentar/plano-pdf-job.ts',
      'src/modules/documentos/documento-pdf.tsx', 'src/modules/documentos/documento-pdf-job.ts', 'src/modules/documentos/digitalizada-job.tsx',
      // Plano 25 (T8a): a conversão do anexo do chat (sharp e HEIC) só no worker
      'src/modules/mensagens/anexo-job.ts',
      // Plano 25 (T8b): a varredura dos anexos do chat (importa o anexo-job) só no worker
      'src/modules/mensagens/varredura.ts',
      // Plano 29 (RN-639): o PDF do formulário em branco, só no worker
      'src/modules/formularios/formulario-pdf.tsx', 'src/modules/formularios/formulario-pdf-job.ts',
      // Entrega 2 do relatório de composição corporal: o PDF só da nutricionista, só no worker
      'src/modules/pacientes/relatorio-composicao-pdf.tsx', 'src/modules/pacientes/relatorio-composicao-job.ts',
      // PD-136 (lâminas com a marca): a folha A4 e o job que a anexa à orientação, só no worker
      'src/modules/conteudo/lamina-pdf.tsx', 'src/modules/conteudo/lamina-job.ts',
      // Plano 29 (RN-639, T9 e T10a): a varredura e a desconexão do Google Agenda só no worker (desconectar-job nasce na T10a)
      'src/modules/google-agenda/sincronizar.ts', 'src/modules/google-agenda/desconectar-job.ts',
      // Planos e Cobrança (E2-06): a geração da exportação completa do consultório (ZIPs com o PDF), só no worker
      'src/modules/assinatura/exportacao-completa-job.ts',
    ]) {
      expect(g.arquivos.has(proibido), `${proibido} alcançado por: ${caminhoAte(g, proibido).join(' → ')}`).toBe(false);
    }
    for (const pacote of ['@react-pdf/renderer', 'fflate']) expect(g.pacotes.get(pacote), `${pacote} importado (no grafo do Next) por`).toBeUndefined();
  });

  it('PD-136: lamina-pdf.tsx e lamina-job.ts só são alcançados a partir de src/worker/** (o pedido, a tela e a rota não)', () => {
    const SO_WORKER = ['src/modules/conteudo/lamina-pdf.tsx', 'src/modules/conteudo/lamina-job.ts'];
    const raizes = fontesDe('src')
      .map((f) => path.relative(process.cwd(), f).split(path.sep).join('/'))
      .filter((f) => !f.startsWith('src/worker/') && !SO_WORKER.includes(f));
    const g = grafoDeImports(raizes);
    expect(g.arquivos.has('src/modules/conteudo/lamina-pedido.ts'), 'o grafo anda de verdade').toBe(true);
    for (const f of SO_WORKER) expect(g.arquivos.has(f), `${f} alcançado por: ${caminhoAte(g, f).join(' → ')}`).toBe(false);
    const doWorker = grafoDeImports(fontesDe('src/worker').map((f) => path.relative(process.cwd(), f).split(path.sep).join('/')));
    for (const f of SO_WORKER) expect(doWorker.arquivos.has(f), `${f} registrado no worker`).toBe(true);
  });

  it('Plano 29 (RN-639): formulario-pdf.tsx e formulario-pdf-job.ts só são alcançados a partir de src/worker/**', () => {
    const SO_WORKER = ['src/modules/formularios/formulario-pdf.tsx', 'src/modules/formularios/formulario-pdf-job.ts'];
    const raizes = fontesDe('src')
      .map((f) => path.relative(process.cwd(), f).split(path.sep).join('/'))
      .filter((f) => !f.startsWith('src/worker/') && !SO_WORKER.includes(f));
    const g = grafoDeImports(raizes);
    expect(g.arquivos.has('src/modules/formularios/formularios.ts'), 'o grafo anda de verdade').toBe(true);
    for (const f of SO_WORKER) expect(g.arquivos.has(f), `${f} alcançado por: ${caminhoAte(g, f).join(' → ')}`).toBe(false);
    const doWorker = grafoDeImports(fontesDe('src/worker').map((f) => path.relative(process.cwd(), f).split(path.sep).join('/')));
    for (const f of SO_WORKER) expect(doWorker.arquivos.has(f), `${f} registrado no worker`).toBe(true);
  });

  it('Plano 16 (§10, RN-204, D6 ★): resposta (código e rótulo) e refeição do plano no diário dos dois escopos; "Não mostrar peso no app" nos dois; o peso continua nos dois', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { pesoOcultoNoAppEm: now });
    await withTenant(ctxPaciente(T.tenantId, p.id), (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId: p.id, refeicao: 'Almoço', resposta: 'como_no_plano', refeicaoDoPlano: 'Almoço · 12:30', dataHora: now }), app.db);
    await withTenant(T.ctx, (tx) => tx.execute(sql`insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm) values (${T.tenantId}, ${p.id}, '2026-09-01', 81.37, 170)`), app.db);
    const equipe = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    const titular = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    for (const d of [equipe.dados, titular.dados]) {
      // LGPD art. 19, II e art. 9º: o texto que o paciente viu, não só o código interno (mesmo problema do P12-23 e)
      expect(d.diario).toEqual([expect.objectContaining({ refeicao: 'Almoço', resposta: 'como_no_plano', respostaRotulo: 'Comi assim', refeicaoDoPlano: 'Almoço · 12:30', texto: null })]);
      expect(d.antropometria.map((a) => a.pesoKg)).toEqual([81.37]); // RN-204: a opção não muda a exportação
      // D6 ★ revista: dado pessoal do titular (art. 5º, I; art. 18, II) — nos dois escopos até o parecer do advogado (E-09)
      expect(d.paciente.pesoOcultoNoAppEm).toBe(now.toISOString());
    }
  });

  it('Plano 17 (§5.5): dados.json traz lembretesDeRotina (sem ultimo_slot_em) e mantém lembretes das consultas; a pausa vai em paciente; nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const worker = { tenantId: T.tenantId, role: 'worker' as const };
    const AGUA = { inicio: '08:00', fim: '20:00', intervaloMin: 120, dias: [0, 1, 2, 3, 4, 5, 6] };
    const SUPLEMENTO = { horarios: ['08:00'], dias: [1, 3, 5] };
    const SLOT = new Date('2026-09-30T23:07:00Z');
    // o worker (e só ele) grava a marca do paciente com data fixa e a marca do envio
    const [agua, suplemento] = await withTenant(
      worker,
      (tx) =>
        tx
          .insert(schema.lembretesRotina)
          .values([
            { tenantId: T.tenantId, patientId: p.id, tipo: 'agua', config: AGUA, criadoPor: T.nutriId, createdAt: new Date('2026-09-01T12:00:00Z') },
            { tenantId: T.tenantId, patientId: p.id, tipo: 'suplemento', texto: 'Vitamina D', config: SUPLEMENTO, ligado: false, desligadoPeloPacienteEm: new Date('2026-09-05T12:00:00Z'), criadoPor: T.nutriId, createdAt: new Date('2026-09-02T12:00:00Z') },
            { tenantId: T.tenantId, patientId: outro.id, tipo: 'livre', texto: 'Lembrete de outra paciente', config: SUPLEMENTO, criadoPor: T.nutriId },
          ])
          .returning(),
      app.db,
    );
    await withTenant(worker, (tx) => tx.insert(schema.lembretesRotinaEnvios).values({ lembreteId: agua.id, tenantId: T.tenantId, patientId: p.id, ultimoSlotEm: SLOT }), app.db);
    await withTenant(ctxPaciente(T.tenantId, p.id), (tx) => tx.update(patients).set({ lembretesPausadosEm: new Date() }).where(eq(patients.id, p.id)), app.db);
    const [{ pausa }] = await withTenant(T.ctx, (tx) => tx.select({ pausa: patients.lembretesPausadosEm }).from(patients).where(eq(patients.id, p.id)), app.db);
    // os lembretes das consultas (Plano 05) continuam na chave `lembretes`
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: p.id, canal: 'whatsapp', tipo: 'lembrete_24h', status: 'enviada', agendadaPara: new Date('2026-09-14T12:00:00Z'), enviadaEm: new Date('2026-09-14T12:00:01Z') }), app.db);
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.lembretesDeRotina, escopo).toEqual([
        { tipo: 'agua', config: AGUA, texto: null, ligado: true, desligadoPeloPacienteEm: null, criadoEm: '2026-09-01T12:00:00.000Z' },
        { tipo: 'suplemento', config: SUPLEMENTO, texto: 'Vitamina D', ligado: false, desligadoPeloPacienteEm: '2026-09-05T12:00:00.000Z', criadoEm: '2026-09-02T12:00:00.000Z' },
      ]);
      expect(dados.lembretes, escopo).toEqual([
        { tipo: 'lembrete_24h', canal: 'whatsapp', status: 'enviada', agendadaPara: '2026-09-14T12:00:00.000Z', enviadaEm: '2026-09-14T12:00:01.000Z', motivoNaoEnviado: null },
      ]);
      expect(dados.paciente.lembretesPausadosEm, escopo).toBe(pausa!.toISOString());
      const json = JSON.stringify(dados);
      // a marca do envio é registro técnico do worker (STAFF_ONLY): nem a data do último slot nem o id do lembrete
      for (const segredo of [SLOT.toISOString(), 'ultimoSlot', 'ultimo_slot', agua.id, suplemento.id, 'Lembrete de outra paciente', T.nutriId]) expect(json, `${escopo} ${segredo}`).not.toContain(segredo);
    }
    const semNada = await withTenant(T.ctx, (tx) => montarDados(tx, outro.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(semNada.dados.paciente.lembretesPausadosEm).toBeNull();
  });
});

describe('Plano 15 (§7.6 "Exportação", US-018, US-046, RN-109) — a IA Nutri no dados.json', () => {
  it('iaNutri: consentimentos (evento, versão, destino com o rótulo, data, IP e user-agent) e mensagens (data ISO, autor, texto — o fixo traduzido —, categoria, risco, avaliação, nas enviadas ao provedor a data e o destino, nas enviadas à nutricionista a data e a situação da dúvida); nunca fontes, motivo técnico, modelo ou reserva; nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId } = await pacienteComConta(app.db, T);
    const ctxP = ctxPaciente(T.tenantId, p.id, userId);
    // Revisão da T10 (LGPD art. 19, § 3º): datas em ISO 8601 com a hora, como os outros blocos — a hora não se perde
    const noite = new Date('2026-10-02T01:30:00Z');
    const iso = (ms: number) => new Date(noite.getTime() + ms).toISOString();
    await withTenant(ctxP, (tx) => tx.insert(iaNutriConsentimentos).values({ tenantId: T.tenantId, patientId: p.id, evento: 'aceite', versao: '1.0', destino: 'anthropic-us', canal: 'app', registradoPor: userId, ip: '203.0.113.7', userAgent: 'Mozilla/5.0' }), app.db);
    const pergunta = await mensagemNoBanco(app.db, T.tenantId, p.id, {
      status: 'respondida', texto: 'Quanto de arroz no almoço?', createdAt: noite, enviadoEm: noite, saiuEm: noite, destino: 'anthropic-us',
      modelo: 'claude-haiku-5-5', promptVersao: 'conversa-v1', reservaMicroUsd: 1234,
    });
    await mensagemNoBanco(app.db, T.tenantId, p.id, {
      autor: 'ia', status: null, respondeA: pergunta, contouNoLimite: false, createdAt: new Date(noite.getTime() + 1000),
      texto: 'No seu plano: arroz, 100 g.', categoria: 'plano', tipoResposta: 'quantidade', fontes: ['#R1-1'], modelo: 'claude-haiku-5-5', avaliacao: 'ajudou',
    });
    const falhou = await mensagemNoBanco(app.db, T.tenantId, p.id, {
      status: 'falhou', texto: 'E o feijão?', motivoTecnico: 'invalida_fonte', createdAt: new Date(noite.getTime() + 2000),
      encaminhadaEm: new Date(noite.getTime() + 60_000), abertaPelaNutriEm: new Date(noite.getTime() + 120_000), resolvidaEm: new Date(noite.getTime() + 120_000), resolucao: 'vista',
    });
    await mensagemNoBanco(app.db, T.tenantId, p.id, { autor: 'ia', status: null, respondeA: falhou, contouNoLimite: false, texto: null, textoFixo: 'nao_encontrei', motivoTecnico: 'invalida_fonte', createdAt: new Date(noite.getTime() + 3000) });
    await mensagemNoBanco(app.db, T.tenantId, p.id, { status: 'respondida', texto: null, risco: 'modelo', contouNoLimite: false, revogadaEm: noite, encaminhadaEm: noite, createdAt: new Date(noite.getTime() + 4000) }); // aviso mínimo (D22)
    await mensagemNoBanco(app.db, T.tenantId, p.id, { status: 'cancelada', texto: null, createdAt: new Date(noite.getTime() + 5000) }); // esqueleto (D32): fora
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.iaNutri.consentimentos, escopo).toEqual([
        { evento: 'Autorizou', versao: '1.0', destino: DESTINO_ROTULO['anthropic-us'], data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/), ip: '203.0.113.7', userAgent: 'Mozilla/5.0' },
      ]); // registrado_em = relógio do banco
      expect(dados.iaNutri.mensagens, escopo).toEqual([
        { data: iso(0), autor: MSG_IA_NUTRI.autorPaciente, texto: 'Quanto de arroz no almoço?', categoria: null, risco: null, enviadaEm: iso(0), destino: DESTINO_ROTULO['anthropic-us'] },
        { data: iso(1000), autor: MSG_IA_NUTRI.autorIa, texto: 'No seu plano: arroz, 100 g.', categoria: 'Dúvida sobre o plano', risco: null, avaliacao: 'Ajudou' },
        { data: iso(2000), autor: MSG_IA_NUTRI.autorPaciente, texto: 'E o feijão?', categoria: null, risco: null, enviadaANutricionistaEm: iso(60_000), situacaoDaDuvida: 'Vista pela nutricionista' },
        { data: iso(3000), autor: MSG_IA_NUTRI.autorIa, texto: TEXTOS_FIXOS.nao_encontrei, categoria: null, risco: null },
        { data: iso(4000), autor: MSG_IA_NUTRI.autorPaciente, texto: null, categoria: null, risco: 'Sinal de risco (percebido pela IA)', enviadaANutricionistaEm: iso(0), situacaoDaDuvida: 'Aguardando a nutricionista' },
      ]);
      expect(MSG_IA_NUTRI.autorIa).toBe('IA Nutri — inteligência artificial'); // R8: o mesmo rótulo da conversa
      const json = JSON.stringify(dados.iaNutri);
      for (const proibido of ['#R1-1', 'fontes', 'invalida_fonte', 'motivo', 'claude-haiku', 'conversa-v1', '1234', 'reserva', 'quantidade']) expect(json, `${escopo} ${proibido}`).not.toContain(proibido);
    }
  });

  it('D22 (revisão final): a pergunta com risco de quem desativou a IA Nutri, ainda na fila — o titular recebe o texto; a equipe não (só o selo), e a exportação não abre nem apaga a dúvida', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p } = await pacienteComConta(app.db, T);
    const quando = new Date('2026-10-02T01:30:00Z');
    const id = await mensagemNoBanco(app.db, T.tenantId, p.id, {
      status: 'respondida', texto: 'Fico dias sem comer', risco: 'transtorno_alimentar', contouNoLimite: false, revogadaEm: quando, encaminhadaEm: quando, createdAt: quando,
    });
    const base = { data: quando.toISOString(), autor: MSG_IA_NUTRI.autorPaciente, categoria: null, risco: 'Sinal de risco (alimentação)', enviadaANutricionistaEm: quando.toISOString(), situacaoDaDuvida: 'Aguardando a nutricionista' };
    const equipe = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    expect(equipe.dados.iaNutri.mensagens).toEqual([{ ...base, texto: null, aviso: MSG_IA_NUTRI.riscoRevogadoNaFicha }]);
    expect(JSON.stringify(equipe.dados)).not.toContain('Fico dias sem comer');
    const titular = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(titular.dados.iaNutri.mensagens).toEqual([{ ...base, texto: 'Fico dias sem comer' }]);
    // a exportação não é a leitura única da D22: a linha continua com o texto, sem aberta_pela_nutri_em
    const [m] = (await withTenant(T.ctx, (tx) => tx.execute(sql`select texto, aberta_pela_nutri_em from ia_nutri_mensagens where id = ${id}`), app.db)).rows;
    expect(m).toEqual({ texto: 'Fico dias sem comer', aberta_pela_nutri_em: null });
  });

  it('paciente sem IA Nutri: iaNutri com as listas vazias', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.iaNutri).toEqual({ consentimentos: [], mensagens: [] });
  });

  it('Plano 20 (US-307, spec §10): dados.json traz a seção "financeiro" (a última) nos dois escopos, sem quem lançou nem quem cancelou; prontuario.pdf igual e nenhum arquivo novo no ZIP', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId } = await pacienteComConta(app.db, T);
    await cobrancasDoPaciente(app.db, T, p.id, now);
    const esperado = await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => financeiroParaExportacao(tx, p.id, '2026-10-01'), app.db);
    expect(esperado.map((l) => l.descricao)).toEqual(['Consulta de retorno', 'Cobrança em dobro', 'Pacote mensal']);
    const daEquipe = await solicitarExportacao(T.ctx, p.id, deps);
    const doTitular = await solicitarExportacao(ctxPaciente(T.tenantId, p.id, userId), p.id, { ...deps, escopo: 'titular' });
    for (const id of [daEquipe, doTitular]) {
      expect(await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false })).toBe('pronta');
      const zip = await zipDoPedido(T, id);
      expect(Object.keys(zip).sort(), id).toEqual(['dados.json', 'prontuario.pdf']);
      const dados = JSON.parse(strFromU8(zip['dados.json'])) as Awaited<ReturnType<typeof montarDados>>['dados'];
      // Plano 29 (RN-612): as tarefas vêm depois do Financeiro; Plano 27: depois delas, as seções do questionário (recordatórios e metas nas Tarefas 7 a 9)
      const chaves = Object.keys(dados);
      expect(chaves.slice(chaves.indexOf('financeiro'))).toEqual(expect.arrayContaining(['financeiro', 'tarefas']));
      expect(chaves.slice(chaves.indexOf('financeiro') + 1).filter((k) => !['tarefas', 'questionarios', 'recordatorios', 'metas', 'opinioes', 'pesquisasDeSatisfacao'].includes(k))).toEqual([]);
      expect(dados.financeiro).toEqual(esperado);
      expect(JSON.stringify(dados.financeiro)).not.toContain(T.nutriId);
      // a seção fica só no dados.json: o PDF é o mesmo de um paciente sem lançamentos
      const pdf = textoDoPdf(Buffer.from(zip['prontuario.pdf']));
      expect(pdf).toBe(textoDoPdf(await renderizarProntuario({ ...dados, financeiro: [] }, T.tenant.nomeExibicao)));
      expect(pdf).not.toContain('Pacote mensal');
    }
  });

  it('Plano 20 (US-307): a situação do lançamento é a do dia da exportação no fuso do consultório (23h em São Paulo ainda é o vencimento)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await cobrancasDoPaciente(app.db, T, p.id, now);
    const situacao = async (agora: Date) =>
      (await withTenant(T.ctx, (tx) => montarDados(tx, p.id, agora, 'America/Sao_Paulo', 'titular'), app.db)).dados.financeiro.find((l) => l.vencimento === '2026-09-20')!.situacao;
    expect(await situacao(new Date('2026-09-21T02:00:00Z'))).toBe('previsto'); // 20/09, 23h em São Paulo
    expect(await situacao(new Date('2026-09-21T03:00:00Z'))).toBe('em_atraso');
  });

  it('Plano 20: paciente sem lançamento: financeiro vazio', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.financeiro).toEqual([]);
  });

  it('Plano 29 (RN-612): dados.json traz a seção "tarefas" (logo depois do Financeiro) nos dois escopos, com as cinco chaves e sem quem criou; prontuario.pdf igual e nenhum arquivo novo no ZIP', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId } = await pacienteComConta(app.db, T);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    // o created_at vem do relógio injetado: um minuto entre as duas, para a ordem não depender do id
    const agora = new Date();
    const depois = new Date(agora.getTime() + 60_000);
    const aberta = await criarTarefa(T.ctx, { titulo: 'Ligar para remarcar', detalhes: 'Depois das 14h', paciente: p.id }, { db: app.db, agora });
    const concluida = await criarTarefa(T.ctx, { titulo: 'Enviar cardápio', paciente: p.id }, { db: app.db, agora: depois });
    await concluirTarefa(T.ctx, concluida.id, { db: app.db, agora: depois });
    await criarTarefa(T.ctx, { titulo: 'Da Bia', paciente: outro.id }, { db: app.db, agora });
    await criarTarefa(T.ctx, { titulo: 'Do consultório' }, { db: app.db, agora });
    expect(aberta.id).toBeTruthy();
    const daEquipe = await solicitarExportacao(T.ctx, p.id, deps);
    const doTitular = await solicitarExportacao(ctxPaciente(T.tenantId, p.id, userId), p.id, { ...deps, escopo: 'titular' });
    for (const id of [daEquipe, doTitular]) {
      expect(await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false })).toBe('pronta');
      const zip = await zipDoPedido(T, id);
      expect(Object.keys(zip).sort(), id).toEqual(['dados.json', 'prontuario.pdf']);
      const dados = JSON.parse(strFromU8(zip['dados.json'])) as Awaited<ReturnType<typeof montarDados>>['dados'];
      expect(Object.keys(dados).slice(Object.keys(dados).indexOf('financeiro'), Object.keys(dados).indexOf('financeiro') + 2)).toEqual(['financeiro', 'tarefas']); // Plano 27: as seções do questionário vêm depois
      expect(dados.tarefas.map((t) => Object.keys(t))).toEqual([
        ['titulo', 'detalhes', 'prazo', 'criadaEm', 'concluidaEm'],
        ['titulo', 'detalhes', 'prazo', 'criadaEm', 'concluidaEm'],
      ]);
      expect(dados.tarefas).toEqual([
        { titulo: 'Ligar para remarcar', detalhes: 'Depois das 14h', prazo: null, criadaEm: expect.any(String), concluidaEm: null },
        { titulo: 'Enviar cardápio', detalhes: null, prazo: null, criadaEm: expect.any(String), concluidaEm: expect.any(String) },
      ]);
      expect(JSON.stringify(dados.tarefas)).not.toContain(T.nutriId);
      // a seção fica só no dados.json: o PDF é o mesmo de um paciente sem tarefas
      const pdf = textoDoPdf(Buffer.from(zip['prontuario.pdf']));
      expect(pdf).toBe(textoDoPdf(await renderizarProntuario({ ...dados, tarefas: [] }, T.tenant.nomeExibicao)));
      expect(pdf).not.toContain('Ligar para remarcar');
    }
  });

  it('Plano 29 (RN-612): titular sem tarefa → tarefas vazia nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await criarTarefa(T.ctx, { titulo: 'Sem paciente' }, { db: app.db });
    for (const escopo of ['titular', 'equipe'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.tarefas, escopo).toEqual([]);
    }
  });
});

describe('Plano 29 (RN-631) — compartilhamentos com o Google no dados.json', () => {
  const worker = (T: { tenantId: string }) => ({ tenantId: T.tenantId, role: 'worker' as const });
  const dadosDoWorker = async (T: TenantDeTeste, patientId: string, escopo: 'titular' | 'equipe') =>
    (await withTenant(worker(T), (tx) => montarDados(tx, patientId, now, 'America/Sao_Paulo', escopo), app.db)).dados;
  const evento = (T: TenantDeTeste, consultaId: string, comNome: boolean) =>
    withTenant(worker(T), (tx) => tx.execute(sql`insert into google_agenda_eventos (tenant_id, origem, origem_id, calendario_id, google_event_id, conteudo_hash, com_nome) values (${T.tenantId}, 'consulta', ${consultaId}, 'cal', ${`ndc${consultaId.replaceAll('-', '')}`}, 'h', ${comNome})`), app.db);
  const ESPERADO = [{ destino: 'Google (agenda da conta Google da nutricionista)', dados: 'dia, hora, local, primeiro nome e inicial do sobrenome das consultas' }];

  it('sem envio com nome, a chave fica fora nos dois escopos (evento sem nome e evento de outro paciente não contam)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const minha = await consultaDireta(app.db, T.ctx, p.id, new Date('2026-12-07T13:00:00Z'));
    const dela = await consultaDireta(app.db, T.ctx, outro.id, new Date('2026-12-07T14:00:00Z'));
    await evento(T, minha, false);
    await evento(T, dela, true);
    for (const escopo of ['titular', 'equipe'] as const) expect(Object.keys(await dadosDoWorker(T, p.id, escopo)), escopo).not.toContain('compartilhamentos');
  });

  it('com o evento enviado com o primeiro nome, a entrada nomeia o Google e descreve tudo o que foi, nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await evento(T, await consultaDireta(app.db, T.ctx, p.id, new Date('2026-12-07T13:00:00Z')), true);
    for (const escopo of ['titular', 'equipe'] as const) expect((await dadosDoWorker(T, p.id, escopo)).compartilhamentos, escopo).toEqual(ESPERADO);
  });

  it('o registro do envio (exportar no histórico) basta, mesmo depois de a desconexão apagar os eventos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const c = await consultaDireta(app.db, T.ctx, p.id, new Date('2026-12-07T13:00:00Z'));
    await withTenant(worker(T), (tx) => tx.execute(sql`insert into audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, criado_em) values (${T.tenantId}, null, 'exportar', 'google_agenda', ${c}, ${p.id}, now())`), app.db);
    expect((await dadosDoWorker(T, p.id, 'titular')).compartilhamentos).toEqual(ESPERADO);
  });
});

describe('Plano 18 (§10, D7, D18, RN-262, RN-266) — o cadastro complementar no dados.json e no prontuario.pdf', () => {
  const CPF = '52998224725';
  const OBSERVACAO = 'Prefere atendimento pela manhã';
  const CADASTRO = {
    cpf: '529.982.247-25',
    nomeSocial: 'Joana Silva',
    identidadeGenero: 'mulher',
    estadoCivil: 'casado',
    escolaridade: 'superior_completo',
    ocupacao: 'Professora',
    nacionalidade: 'brasileira',
    naturalidade: 'Campinas (SP)',
    telefoneFixo: '(11) 3123-4567',
    cep: '01310-100',
    logradouro: 'Avenida Paulista',
    numero: '1000',
    complemento: 'apto 12',
    bairro: 'Bela Vista',
    cidade: 'São Paulo',
    uf: 'SP',
    observacao: OBSERVACAO,
  } as const;
  const comCadastro = async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { telefoneE164: '+5511912345678' });
    await withTenant(T.ctx, (tx) => gravarCadastro(tx, { tenantId: T.tenantId, patientId: p.id, valor: CADASTRO }), app.db);
    return { T, p };
  };

  it('dados.json dos dois escopos traz paciente.cadastro (CPF e fixo formatados, os três com o rótulo da tela); sem linha, cadastro: null', async () => {
    const { T, p } = await comCadastro();
    const semCadastro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.paciente.cadastro, escopo).toEqual({
        cpf: '529.982.247-25',
        nomeSocial: 'Joana Silva',
        identidadeDeGenero: 'Mulher',
        estadoCivil: 'Casado(a)',
        escolaridade: 'Ensino superior completo',
        ocupacao: 'Professora',
        nacionalidade: 'brasileira',
        naturalidade: 'Campinas (SP)',
        telefoneFixo: '(11) 3123-4567',
        endereco: { cep: '01310-100', rua: 'Avenida Paulista', numero: '1000', complemento: 'apto 12', bairro: 'Bela Vista', cidade: 'São Paulo', uf: 'SP' },
        observacao: OBSERVACAO,
      });
      // RN-262: no dados.json, só o formatado (o valor cru do banco não sai)
      expect(JSON.stringify(dados), escopo).not.toContain(CPF);
      const vazio = await withTenant(T.ctx, (tx) => montarDados(tx, semCadastro.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(vazio.dados.paciente.cadastro, escopo).toBeNull();
    }
  });

  it('cadastro com a linha toda vazia (esvaziado depois de nascer): os campos nulos, o endereço com as chaves nulas', async () => {
    const { T, p } = await comCadastro();
    const vazio = Object.fromEntries(Object.keys(CADASTRO).map((k) => [k, null]));
    await withTenant(T.ctx, (tx) => gravarCadastro(tx, { tenantId: T.tenantId, patientId: p.id, valor: vazio }), app.db);
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.paciente.cadastro).toEqual({
      cpf: null, nomeSocial: null, identidadeDeGenero: null, estadoCivil: null, escolaridade: null, ocupacao: null, nacionalidade: null,
      naturalidade: null, telefoneFixo: null, endereco: { cep: null, rua: null, numero: null, complemento: null, bairro: null, cidade: null, uf: null }, observacao: null,
    });
  });

  // Review Focus 5 (D7, RN-266; Res. CFN 594/2017, art. 4º, § 1º, I): o nome civil primeiro e "Nome social: …" logo depois
  it('prontuario.pdf: Identificação com o nome civil e "Nome social: …" logo depois e os campos da 594; sem CPF e sem a observação', async () => {
    const { T, p } = await comCadastro();
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    const texto = textoDoPdf(await renderizarProntuario(dados, 'Debby Silva'));
    const identificacao = texto.slice(texto.indexOf('Identificação'), texto.indexOf('Anamneses'));
    // textoDoPdf junta as linhas da página sem separador: o título da seção, o nome civil e, logo depois, o nome social
    expect(identificacao.startsWith('IdentificaçãoNome: Ana SouzaNome social: Joana Silva'), identificacao).toBe(true);
    expect(texto.indexOf('Ana Souza')).toBeLessThan(texto.indexOf('Nome social:'));
    for (const t of [
      'Identidade de gênero: Mulher',
      'Estado civil: Casado(a)',
      'Nacionalidade: brasileira',
      'Naturalidade: Campinas (SP)',
      'Escolaridade: Ensino superior completo',
      'Ocupação: Professora',
      'Endereço: Avenida Paulista, 1000, apto 12 · Bela Vista · São Paulo (SP) · CEP 01310-100',
      'Celular: (11) 91234-5678',
      'Telefone fixo: (11) 3123-4567',
    ])
      expect(identificacao).toContain(t);
    // RN-262: o CPF só no dados.json; a observação também fica só lá (§10)
    for (const fora of [CPF, '529.982.247-25', 'CPF', OBSERVACAO, 'Observação']) expect(texto, fora).not.toContain(fora);
  });

  it('prontuario.pdf sem cadastro complementar: sem "Nome social:", os campos da 594 com "-"', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    const texto = textoDoPdf(await renderizarProntuario(dados, 'Debby Silva'));
    expect(texto).toContain('Nome: Ana Souza');
    expect(texto).not.toContain('Nome social:');
    for (const t of ['Estado civil: -', 'Escolaridade: -', 'Endereço: -', 'Telefone fixo: -']) expect(texto).toContain(t);
  });

  it('o ZIP do job leva o cadastro no dados.json e o PDF sem o CPF', async () => {
    const { T, p } = await comCadastro();
    const id = await solicitarExportacao(T.ctx, p.id, deps);
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false })).toBe('pronta');
    const zip = await zipDoPedido(T, id);
    expect(JSON.parse(strFromU8(zip['dados.json'])).paciente.cadastro).toMatchObject({ cpf: '529.982.247-25', nomeSocial: 'Joana Silva' });
    const texto = textoDoPdf(Buffer.from(zip['prontuario.pdf']));
    expect(texto).toContain('Nome social: Joana Silva');
    expect(texto).not.toContain('529.982.247-25');
    expect(texto).not.toContain(CPF);
  });
});

describe('Plano 22 (T4, RN-376, RN-378, EP-D41; Review Focus 6) — faixa do laudo e versões anteriores no dados.json', () => {
  it('as linhas trazem refMin/refMax; versoesAnteriores (inclusão explícita de exam_versoes, staff_only) sai sem a justificativa e sem o autor, nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const exameId = await criarExame(
      T.ctx,
      T.tenant,
      p.id,
      { titulo: 'Rotina', data: '2026-09-01', valores: [{ nome: 'Glicemia de jejum', valor: '95', unidade: 'mg/dL', referencia: '', refMin: '70', refMax: '99' }], arquivo: null },
      deps,
    );
    const semVersao = await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Sem edição', data: '2026-08-01', valores: [], arquivo: null }, deps);
    const aberto = (await exameParaEditar(T.ctx, p.id, exameId, { db: app.db }))!;
    const linhas = aberto.valores.map((v, i) => ({ origem: i, nome: v.nome, valor: '105', unidade: v.unidade, referencia: v.referencia, refMin: '70', refMax: '99' }));
    const JUSTIFICATIVA = 'Valor digitado errado na consulta';
    await editarExame(T.ctx, T.tenant, p.id, exameId, { titulo: 'Rotina anual', data: '2026-09-01', linhas, justificativa: JUSTIFICATIVA, lidoEm: aberto.updatedAt }, { db: app.db });
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      const editado = dados.exames.find((e) => e.titulo === 'Rotina anual')!;
      expect(editado.valores, escopo).toEqual([{ nome: 'Glicemia de jejum', valor: 105, unidade: 'mg/dL', referencia: '70 a 99', refMin: 70, refMax: 99 }]);
      expect(editado.versoesAnteriores, escopo).toEqual([
        { versao: 1, titulo: 'Rotina', data: '2026-09-01', valores: [{ nome: 'Glicemia de jejum', valor: 95, unidade: 'mg/dL', referencia: '70 a 99', refMin: 70, refMax: 99 }], alteradoEm: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) },
      ]);
      expect(Object.keys(editado.versoesAnteriores[0]).sort(), escopo).toEqual(['alteradoEm', 'data', 'titulo', 'valores', 'versao']);
      expect(dados.exames.find((e) => e.titulo === 'Sem edição')!.versoesAnteriores, escopo).toEqual([]);
      const json = JSON.stringify(dados);
      expect(json, escopo).not.toContain(JUSTIFICATIVA);
      expect(json, escopo).not.toContain(T.nutriId);
    }
    expect(semVersao).toBeDefined();
  });
});

describe('Plano 22 (T5a, RN-383, RN-399, EP-D19; Review Focus 6) — nota de interpretação no dados.json', () => {
  it('titular: a nota em vigor (notaDeInterpretacao) e sem notasAnteriores; equipe: as duas; exame sem nota → null; nunca no prontuario.pdf', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const comNota = await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Com nota', data: '2026-09-01', valores: [], arquivo: null }, deps);
    const apagada = await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Nota apagada', data: '2026-08-15', valores: [], arquivo: null }, deps);
    await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Sem nota', data: '2026-08-01', valores: [], arquivo: null }, deps);
    const ANTIGA = 'Investigar a ingestão de ferro heme.';
    const ATUAL = 'Rever a ingestão de ferro e de vitamina C.';
    await salvarNota(T.ctx, p.id, comNota, ANTIGA, { db: app.db });
    await salvarNota(T.ctx, p.id, comNota, ATUAL, { db: app.db });
    await salvarNota(T.ctx, p.id, apagada, 'Texto que foi apagado depois.', { db: app.db });
    await apagarNota(T.ctx, p.id, apagada, { db: app.db });

    const titular = (await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db)).dados;
    const doTitular = (titulo: string) => titular.exames.find((e) => e.titulo === titulo)!;
    expect(doTitular('Com nota').notaDeInterpretacao).toBe(ATUAL);
    expect(doTitular('Nota apagada').notaDeInterpretacao).toBeNull();
    expect(doTitular('Sem nota').notaDeInterpretacao).toBeNull();
    for (const e of titular.exames) expect(Object.keys(e), e.titulo).not.toContain('notasAnteriores');
    expect(JSON.stringify(titular)).not.toContain(ANTIGA);
    expect(JSON.stringify(titular)).not.toContain(T.nutriId);

    const { dados: equipe } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    const daEquipe = (titulo: string) => equipe.exames.find((e) => e.titulo === titulo)!;
    expect(daEquipe('Com nota').notaDeInterpretacao).toBe(ATUAL);
    expect(daEquipe('Com nota').notasAnteriores).toEqual([{ versao: 1, texto: ANTIGA, criadoEm: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) }]);
    expect(daEquipe('Nota apagada').notaDeInterpretacao).toBeNull();
    expect(daEquipe('Nota apagada').notasAnteriores).toEqual([{ versao: 1, texto: 'Texto que foi apagado depois.', criadoEm: expect.any(String) }]);
    expect(daEquipe('Sem nota')).toMatchObject({ notaDeInterpretacao: null, notasAnteriores: [] });
    expect(JSON.stringify(equipe)).not.toContain(T.nutriId);

    // a nota nunca vai ao PDF do prontuário (EP-D19: só o dados.json)
    const pdf = textoDoPdf(await renderizarProntuario(equipe, 'Debby Silva'));
    expect(pdf).not.toContain('Rever a ingest');
    expect(pdf).not.toContain('Investigar a ingest');
  });
});

describe('Plano 22 (T6, RN-385, RN-399; Review Focus 6) — "Mostrar no app" no dados.json', () => {
  it('mostradoNoAppEm: o instante da liberação em ISO no exame liberado e null no não liberado (e no retirado), nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const liberado = await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Liberado', data: '2026-09-01', valores: [], arquivo: null }, deps);
    await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Nunca liberado', data: '2026-08-01', valores: [], arquivo: null }, deps);
    const retirado = await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Retirado', data: '2026-07-01', valores: [], arquivo: null }, deps);
    await mostrarNoApp(T.ctx, p.id, liberado, { db: app.db });
    await mostrarNoApp(T.ctx, p.id, retirado, { db: app.db });
    await retirarDoApp(T.ctx, p.id, retirado, { db: app.db });
    const [gravado] = await withTenant(T.ctx, (tx) => tx.select({ em: exams.mostrarNoAppEm }).from(exams).where(eq(exams.id, liberado)), app.db);
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      const de = (titulo: string) => dados.exames.find((e) => e.titulo === titulo)!;
      expect(de('Liberado').mostradoNoAppEm, escopo).toBe(gravado.em!.toISOString());
      expect(de('Nunca liberado').mostradoNoAppEm, escopo).toBeNull();
      expect(de('Retirado').mostradoNoAppEm, escopo).toBeNull();
    }
  });
});

describe('Plano 25 (RN-467; CH-D74) — a conversa por mensagens no dados.json', () => {
  it('conversa (liberação com nome e CRN, forma do TCLE) e mensagens nos dois escopos, também pelo job (worker); sem conversa, nula e vazia', async () => {
    const T = await consultorioDoChat(app.db, dono.pool);
    await dono.pool.query("update tenants set crn = 'CRN-4 54321' where id = $1", [T.tenantId]);
    const c = await pacienteDoChat(app.db, T);
    await enviarComoNutri(T.ctx, c.p, { texto: 'Bom dia, Ana!' }, app.db);
    await enviarComoPaciente(c.P, { texto: 'Posso trocar a banana?' }, app.db);
    const esperado = {
      conversa: { liberadaEm: expect.any(String), formaDoTcle: 'Aceite por escrito (mensagem ou e-mail)', liberadaPor: { nome: 'Débora Nutricionista', crn: 'CRN-4 54321', profissao: 'Nutricionista' }, pausadaEm: null, pausadaPor: null },
      mensagens: [
        { criadaEm: expect.any(String), autor: 'nutricionista', autorNome: 'Débora Nutricionista', autorCrn: 'CRN-4 54321', texto: 'Bom dia, Ana!', recado: false },
        { criadaEm: expect.any(String), autor: 'paciente', texto: 'Posso trocar a banana?', recado: false },
      ],
    };
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, c.p, now, 'America/Sao_Paulo', escopo), app.db);
      expect({ conversa: dados.conversa, mensagens: dados.mensagens }, escopo).toEqual(esperado);
    }
    const daEquipe = await solicitarExportacao(T.ctx, c.p, deps);
    const doTitular = await solicitarExportacao(c.P, c.p, { ...deps, escopo: 'titular' });
    for (const id of [daEquipe, doTitular]) {
      expect(await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false })).toBe('pronta');
      const dados = await dadosDoZip(T, id);
      expect({ conversa: dados.conversa, mensagens: dados.mensagens }, id).toEqual(esperado);
    }
    const semConversa = await novoPaciente(app.db, T.ctx);
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, semConversa.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect({ conversa: dados.conversa, mensagens: dados.mensagens }).toEqual({ conversa: null, mensagens: [] });
  });
});

describe('Plano 23 (T6, AG-D23): o motivo da recusa do pedido de consulta não chega ao titular', () => {
  it('pedido_recusado com motivo sai com motivoCancelamento: null nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const MOTIVO = 'Recusado: suspeita de transtorno alimentar';
    const id = await pedidoDireto(app.db, T, p.id, new Date('2026-09-22T12:00:00Z'));
    await withTenant(T.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'pedido_recusado', canceladaEm: now, motivoCancelamento: MOTIVO }).where(eq(appointments.id, id)), app.db);
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.consultas, escopo).toEqual([expect.objectContaining({ status: 'cancelada', canceladoPor: 'pedido_recusado', motivoCancelamento: null })]);
      expect(JSON.stringify(dados), escopo).not.toContain('transtorno');
    }
  });
});

describe('Plano 23 (T10, RN-438): a autorização de aniversário e as mensagens na exportação', () => {
  it('dados.json traz a seção `aniversario` (evento, origem, forma, data; nunca quem registrou) e as notificações `aniversario` e `pedido_nao_confirmado` em `lembretes`, nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId } = await pacienteComConta(app.db, T, { dataNascimento: '1990-11-20' });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const ins = (ctx: Parameters<typeof withTenant>[0], v: Omit<typeof schema.aniversarioAutorizacoes.$inferInsert, 'tenantId'>) =>
      withTenant(ctx, (tx) => tx.insert(schema.aniversarioAutorizacoes).values({ tenantId: T.tenantId, ...v }), app.db);
    await ins(T.ctx, { patientId: p.id, evento: 'autorizou', origem: 'nutri', forma: 'verbal', registradoPor: T.nutriId });
    await ins(ctxPaciente(T.tenantId, p.id, userId), { patientId: p.id, evento: 'retirou', origem: 'app', registradoPor: userId });
    await ins({ tenantId: T.tenantId, role: 'paciente', patientId: p.id, semConta: true }, { patientId: p.id, evento: 'retirou', origem: 'link' });
    await ins(T.ctx, { patientId: outro.id, evento: 'autorizou', origem: 'nutri', forma: 'escrito', registradoPor: T.nutriId });
    const linhas = await withTenant(T.ctx, (tx) => tx.select().from(schema.aniversarioAutorizacoes).where(eq(schema.aniversarioAutorizacoes.patientId, p.id)).orderBy(schema.aniversarioAutorizacoes.registradoEm), app.db);
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(notifications).values([
          { tenantId: T.tenantId, patientId: p.id, canal: 'email', tipo: 'aniversario', status: 'ignorada', motivoIgnorada: 'sem_autorizacao', agendadaPara: new Date('2026-11-20T12:00:00Z') },
          { tenantId: T.tenantId, patientId: p.id, canal: 'email', tipo: 'pedido_nao_confirmado', status: 'enviada', agendadaPara: new Date('2026-09-14T12:00:00Z'), enviadaEm: new Date('2026-09-14T12:00:01Z') },
        ]),
      app.db,
    );
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.aniversario, escopo).toEqual([
        { evento: 'autorizou', origem: 'nutri', forma: 'verbal', data: linhas[0].registradoEm.toISOString() },
        { evento: 'retirou', origem: 'app', forma: null, data: linhas[1].registradoEm.toISOString() },
        { evento: 'retirou', origem: 'link', forma: null, data: linhas[2].registradoEm.toISOString() },
      ]);
      expect(JSON.stringify(dados.aniversario)).not.toContain(T.nutriId);
      expect(JSON.stringify(dados.aniversario)).not.toContain(userId);
      expect(dados.lembretes.map((l) => [l.tipo, l.canal, l.status, l.motivoNaoEnviado])).toEqual([
        ['pedido_nao_confirmado', 'email', 'enviada', null],
        ['aniversario', 'email', 'ignorada', 'sem_autorizacao'],
      ]);
    }
    // sem autorização: seção vazia
    const sem = await novoPaciente(app.db, T.ctx);
    const { dados: d2 } = await withTenant(T.ctx, (tx) => montarDados(tx, sem.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(d2.aniversario).toEqual([]);
  });
});

describe('Plano 25, T8b (RN-467) — os anexos da conversa no ZIP', () => {
  it('anexo `pronto` em mensagens/<data>-<id da mensagem>.<ext> (nunca o anexo_nome) e marcado em `anexo.arquivo`; em processamento, fora do ZIP; o original nunca', async () => {
    const T = await consultorioDoChat(app.db, dono.pool);
    const c = await pacienteDoChat(app.db, T);
    const { salvarAnexoDaNutri } = await import('@/modules/mensagens/anexos');
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(700, 7)]);
    const pdf = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF, nome: 'C:\\exames\\exame_hiv.pdf', texto: 'Segue' }, { db: app.db, dataDir })) as { id: string };
    await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: JPEG, nome: 'foto-segredo.jpg' }, { db: app.db, dataDir });
    const id = await solicitarExportacao(c.P, c.p, { ...deps, escopo: 'titular' });
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: id }, { ...deps, ultimaTentativa: false })).toBe('pronta');
    const zip = await zipDoPedido(T, id);
    const dados = JSON.parse(strFromU8(zip['dados.json']));
    const nosDoChat = Object.keys(zip).filter((n) => n.startsWith('mensagens/'));
    // V6 (revisor-rls da T8b): o id completo da mensagem — dois anexos no mesmo dia nunca colidem no ZIP
    expect(nosDoChat).toEqual([expect.stringMatching(new RegExp(`^mensagens/\\d{4}-\\d{2}-\\d{2}-${pdf.id}\\.pdf$`))]);
    expect(Buffer.from(zip[nosDoChat[0]]).equals(PDF)).toBe(true);
    for (const n of Object.keys(zip)) expect(n).not.toMatch(/exame_hiv|segredo/);
    const [doPdf, daImagem] = dados.mensagens;
    // /code-review do PR 3 (nit 3): o `tipo` pelo rótulo da tela ("Arquivo PDF", "Imagem"), nunca o código interno; sem
    // `situacao` (não há rótulo para `pronto`/`removido`, e a RN-467 lista só `nome`, `tipo` e `arquivo`)
    expect(doPdf.anexo).toEqual({ nome: 'exame_hiv.pdf', tipo: 'Arquivo PDF', arquivo: nosDoChat[0] });
    expect(daImagem.anexo).toEqual({ nome: 'foto-segredo.jpg', tipo: 'Imagem', arquivo: null });
  });
});

describe('Plano 27 (US-531, RN-531, RN-553) — o questionário pré-consulta no dados.json e no prontuario.pdf', () => {
  /** Um respondido pelo app (copiado para uma anamnese), um aguardando e um cancelado pela nutricionista. */
  async function comQuestionarios() {
    const T = await novoTenant(app.db, 'Debby Silva');
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const respondido = await envioDireto(app.db, T, p.id);
    expect(await responderQuestionario(ctxPaciente(T.tenantId, p.id), respondido, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: true });
    const aguardando = await envioDireto(app.db, T, p.id);
    const cancelado = await envioDireto(app.db, T, p.id);
    await cancelarEnvio(T.ctx, p.id, cancelado, { db: app.db, appUrl: deps.appUrl });
    await envioDireto(app.db, T, outro.id, { snapshot: { ...SNAPSHOT, nome: 'Questionário de outra paciente' } });
    const anamneseId = await preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, respondido, RESPOSTAS_OK, deps);
    const linhas = await dono.db.select().from(schema.questionarioEnvios).where(eq(schema.questionarioEnvios.patientId, p.id));
    const linha = (id: string) => linhas.find((l) => l.id === id)!;
    return { T, p, anamneseId, r: linha(respondido), a: linha(aguardando), c: linha(cancelado) };
  }
  const PERGUNTAS_SEM_RESPOSTA = PERGUNTAS.map((q) => ({ pergunta: q.rotulo, resposta: null }));

  it('dados.json (titular e equipe): perguntas e respostas por rótulo, situação, datas, canal e consulta; enviado_por e cancelado_por só na equipe', async () => {
    const { T, p, r, a, c } = await comQuestionarios();
    const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
    for (const escopo of ['titular', 'equipe'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      const daEquipe = (x: typeof r) => (escopo === 'equipe' ? { enviadoPor: x.enviadoPor, canceladoPor: x.canceladoPor } : {});
      expect(dados.questionarios, escopo).toEqual([
        {
          modelo: NOME_MARCADOR,
          origem: 'nutri',
          situacao: 'respondido',
          consulta: null,
          enviadoEm: r.enviadoEm.toISOString(),
          expiraEm: r.expiraEm.toISOString(),
          respondidoEm: r.respondidoEm!.toISOString(),
          diaDaResposta: dia(r.respondidoEm!),
          respondidoVia: 'app',
          canceladoEm: null,
          canceladoMotivo: null,
          perguntas: [
            { pergunta: 'Qual é o principal motivo da consulta?', resposta: 'Emagrecer com saúde' },
            { pergunta: 'Usa algum medicamento?', resposta: 'Não' },
            { pergunta: 'Sente algum destes?', resposta: 'Azia' },
          ],
          ...daEquipe(r),
        },
        { modelo: NOME_MARCADOR, origem: 'nutri', situacao: 'enviado', consulta: null, enviadoEm: a.enviadoEm.toISOString(), expiraEm: a.expiraEm.toISOString(), respondidoEm: null, diaDaResposta: null, respondidoVia: null, canceladoEm: null, canceladoMotivo: null, perguntas: PERGUNTAS_SEM_RESPOSTA, ...daEquipe(a) },
        { modelo: NOME_MARCADOR, origem: 'nutri', situacao: 'cancelado', consulta: null, enviadoEm: c.enviadoEm.toISOString(), expiraEm: c.expiraEm.toISOString(), respondidoEm: null, diaDaResposta: null, respondidoVia: null, canceladoEm: c.canceladoEm!.toISOString(), canceladoMotivo: 'nutri', perguntas: PERGUNTAS_SEM_RESPOSTA, ...daEquipe(c) },
      ]);
      const json = JSON.stringify(dados);
      expect(json, escopo).not.toContain('Questionário de outra paciente');
      if (escopo === 'titular') for (const interno of ['enviadoPor', 'canceladoPor', T.nutriId]) expect(json, interno).not.toContain(interno);
      // a anamnese copiada leva a origem (a nota SIC do PDF); a anamnese não tem outro vínculo
      expect(dados.anamneses, escopo).toEqual([expect.objectContaining({ modelo: `${NOME_MARCADOR} (questionário)`, origemQuestionario: { respondidoEm: r.respondidoEm!.toISOString(), diaDaResposta: dia(r.respondidoEm!) } })]);
    }
  });

  it('a consulta do envio sai como o início (ISO); paciente sem questionário: lista vazia e a anamnese comum sem origem', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const inicio = new Date(Date.now() + 3 * 86_400_000);
    const consultaId = await consultaDireta(app.db, T.ctx, p.id, inicio, 60);
    await envioDireto(app.db, T, p.id, { appointmentId: consultaId, expiraEm: inicio });
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(dados.questionarios.map((q) => q.consulta)).toEqual([inicio.toISOString()]);
    const semNada = await prontuarioCompleto();
    const vazio = await withTenant(semNada.T.ctx, (tx) => montarDados(tx, semNada.p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(vazio.dados.questionarios).toEqual([]);
    expect(vazio.dados.anamneses.map((x) => x.origemQuestionario)).toEqual([null]);
  });

  it('prontuario.pdf: a seção "Questionários pré-consulta — informações dadas pelo paciente (SIC)" só com o respondido, e a nota SIC na anamnese copiada', async () => {
    const { T, p, r } = await comQuestionarios();
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    // textoDoPdf junta as linhas sem separador (a quebra de linha come o espaço) e lê o WinAnsi como latin1 ("—" = 0x97)
    const plano = (t: string) => t.replace(/\s+/g, '').replace(/—/g, '\x97');
    const texto = plano(textoDoPdf(await renderizarProntuario(dados, 'Debby Silva')));
    const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(r.respondidoEm!);
    const titulo = plano('Questionários pré-consulta — informações dadas pelo paciente (SIC)');
    expect(texto).toContain(titulo);
    expect(texto).toContain(plano(`Contém respostas do questionário respondido pelo paciente em ${data} (SIC — segundo informações coletadas).`));
    const secao = texto.slice(texto.indexOf(titulo));
    expect(secao).toContain(plano('Qual é o principal motivo da consulta?: Emagrecer com saúde'));
    // o aguardando e o cancelado não entram (só respondidos, RN-553): um questionário só na seção
    expect(secao.split(plano(NOME_MARCADOR)).length - 1).toBe(1);
  });
});

describe('Plano 27 (US-531, RN-553) — as metas no dados.json e no prontuario.pdf', () => {
  /** Uma alcançada (com registros) e uma ativa sem fim, do titular; uma de outro paciente. */
  async function comMetas() {
    const T = await novoTenant(app.db, 'Debby Silva');
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const alcancada = await metaNoBanco(dono.db, T, p.id, { inicio: '2026-09-01', fim: '2026-12-01', titulo: 'Beber 2 L de água por dia', comoFazer: 'Leve uma garrafa.', lembreteSugerido: 'agua' });
    await registroNoBanco(dono.db, T, p.id, alcancada, '2026-09-02', false);
    await registroNoBanco(dono.db, T, p.id, alcancada, '2026-09-01', true);
    await registroNoBanco(dono.db, T, p.id, alcancada, '2026-09-03', true);
    await dono.db.execute(sql`update metas_paciente set situacao = 'alcancada' where id = ${alcancada}`);
    await metaNoBanco(dono.db, T, p.id, { inicio: '2026-09-20', titulo: 'Dormir pelo menos 7 horas', categoria: 'sono' });
    await metaNoBanco(dono.db, T, outro.id, { inicio: '2026-09-01', titulo: 'Meta de outra paciente' });
    const [a] = await dono.db.select().from(schema.metasPaciente).where(eq(schema.metasPaciente.id, alcancada));
    return { T, p, a };
  }

  it('dados.json (titular e equipe): título, "Como fazer", categoria, lembrete, período, situação e os registros por dia; criado_por só na equipe', async () => {
    const { T, p, a } = await comMetas();
    const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
    for (const escopo of ['titular', 'equipe'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      const daEquipe = escopo === 'equipe' ? { criadoPor: T.nutriId } : {};
      expect(dados.metas, escopo).toEqual([
        {
          titulo: 'Beber 2 L de água por dia',
          comoFazer: 'Leve uma garrafa.',
          categoria: 'agua',
          lembreteSugerido: 'agua',
          inicio: '2026-09-01',
          fim: '2026-12-01',
          situacao: 'alcancada',
          encerradaEm: a.encerradaEm!.toISOString(),
          diaDoEncerramento: dia(a.encerradaEm!),
          registros: [
            { dia: '2026-09-01', cumprida: true },
            { dia: '2026-09-02', cumprida: false },
            { dia: '2026-09-03', cumprida: true },
          ],
          ...daEquipe,
        },
        { titulo: 'Dormir pelo menos 7 horas', comoFazer: null, categoria: 'sono', lembreteSugerido: null, inicio: '2026-09-20', fim: null, situacao: 'ativa', encerradaEm: null, diaDoEncerramento: null, registros: [], ...daEquipe },
      ]);
      const json = JSON.stringify(dados);
      expect(json, escopo).not.toContain('Meta de outra paciente');
      if (escopo === 'titular') for (const interno of ['criadoPor', T.nutriId]) expect(json, interno).not.toContain(interno);
    }
    const semNada = await prontuarioCompleto();
    const vazio = await withTenant(semNada.T.ctx, (tx) => montarDados(tx, semNada.p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(vazio.dados.metas).toEqual([]);
  });

  it('prontuario.pdf: a seção "Metas" com a situação, o "Como fazer", a adesão e os registros por dia', async () => {
    const { T, p, a } = await comMetas();
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    const plano = (t: string) => t.replace(/\s+/g, '');
    const texto = plano(textoDoPdf(await renderizarProntuario(dados, 'Debby Silva')));
    const secao = texto.slice(texto.indexOf(plano('Pedidos do titular')) - 2000, texto.indexOf(plano('Pedidos do titular')));
    const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(a.encerradaEm!);
    expect(texto).toContain(plano('Metas'));
    for (const t of [
      'Beber 2 L de água por dia · Água',
      `Alcançada em ${data}`,
      'Como fazer: Leve uma garrafa.',
      'Adesão: cumpriu em 2 de 3 dias registrados',
      'Registros: 01/09/2026 Cumpriu · 02/09/2026 Não cumpriu · 03/09/2026 Cumpriu',
      'Dormir pelo menos 7 horas · Sono',
      'Ativa · desde 20/09/2026',
      'Nenhum registro.',
    ])
      expect(secao, t).toContain(plano(t).replace(/·/g, '\xb7'));
    expect(texto).not.toContain(plano('Meta de outra paciente'));
  });
});

describe('Plano 21 (US-342, RN-353) — a avaliação física no dados.json e no ZIP', () => {
  const jpeg = () => sharp({ create: { width: 64, height: 48, channels: 3, background: '#88aa44' } }).jpeg().toBuffer();
  const PDF_DO_LAUDO = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(400, 0x20)]);
  const CAMPOS = {
    data: '2026-09-01',
    pesoKg: '70',
    pesoEstimado: 'true',
    alturaCm: '165',
    fase: 'adulto',
    metodo: 'bioimpedancia',
    bia_perc_gordura: '25',
    bia_massa_gorda_kg: '17',
    bia_equipamento: 'InBody 270',
    bia_jejum: 'sim',
    diam_punho: '6',
    diam_femur: '9',
    alturaJoelhoCm: '50',
    circ_cintura: '80',
    observacao: 'Linha 1\nLinha 2',
  };
  const ARQ = { db: app.db, dataDir };

  it('colunas novas, versões (a justificativa só na equipe) e arquivos nos dois escopos, também com o peso oculto; a pasta avaliacoes/AAAA-MM-DD_<n>/ no ZIP; nenhum "ler" das versões ou dos arquivos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { pesoOcultoNoAppEm: now });
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario(CAMPOS), deps);
    const [linha] = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, id)), app.db);
    await editarAntropometria(T.ctx, T.tenant, p.id, id, { ...entradaDoFormulario({ ...CAMPOS, pesoKg: '71' }), justificativa: 'Correção do peso medido', updatedAt: linha.updatedAt.toISOString() }, deps);
    await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'laudo_equipamento', conteudo: PDF_DO_LAUDO }, ARQ);
    await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: await jpeg() }, ARQ);
    // outra avaliação no mesmo dia (registrada depois): a pasta _2, com o anexo
    const outra = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '165', fase: 'adulto', metodo: 'nenhum' }), { ...deps, now: new Date(now.getTime() + 1000) });
    await incluirArquivoDaAvaliacao(T.ctx, p.id, outra.id, { tipo: 'anexo', conteudo: PDF_DO_LAUDO }, ARQ);
    // linha anterior ao Plano 21: método e fase pelos helpers, protocolo pelo rótulo da fonte única
    await withTenant(T.ctx, (tx) => tx.execute(sql`insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, protocolo, perc_gordura) values (${T.tenantId}, ${p.id}, '2026-08-01', 72, 165, 'jp3', 20)`), app.db);

    const equipe = (await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db)).dados;
    const { dados: titular, laudos } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(equipe.antropometria.map((a) => a.data)).toEqual(['2026-08-01', '2026-09-01', '2026-09-01']);
    expect(equipe.antropometria[0]).toMatchObject({ metodoComposicao: 'dobras', fase: 'adulto', protocolo: 'jp3', protocoloRotulo: 'Jackson, Pollock e Ward, 3 dobras (1980)', percGordura: 20, versoes: [], arquivos: [] });
    expect(equipe.antropometria[1]).toMatchObject({
      data: '2026-09-01',
      fase: 'adulto',
      pesoKg: 71,
      pesoEstimado: true,
      alturaCm: 165,
      alturaEstimada: false,
      idadeGestacionalDias: null,
      pesoPreGestacionalKg: null,
      metodoComposicao: 'bioimpedancia',
      protocolo: 'nenhum',
      protocoloRotulo: '—',
      densidade: null,
      percGordura: 25,
      versaoFormulas: 1,
      circunferencias: { cintura: 80 },
      dobrasMm: {},
      diametrosCm: { punho: 6, femur: 9 },
      bioimpedancia: expect.objectContaining({ perc_gordura: 25, massa_gorda_kg: 17, equipamento: 'InBody 270', jejum: true }),
      weltmanCm: {},
      alturaJoelhoCm: 50,
      observacao: 'Linha 1\nLinha 2',
    });
    const ISO = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(equipe.antropometria[1].versoes).toEqual([{ data: ISO, versao: 1, valores: expect.objectContaining({ peso_kg: 70, observacao: 'Linha 1\nLinha 2' }), justificativa: 'Correção do peso medido' }]);
    expect(titular.antropometria[1].versoes).toEqual([{ data: ISO, versao: 1, valores: expect.objectContaining({ peso_kg: 70 }) }]);
    // fotos na ordem das posições, depois o laudo e os anexos; o caminho no ZIP só depois da leitura (lerAnexos)
    expect(titular.antropometria[1].arquivos).toEqual([
      { data: ISO, tipo: 'foto', posicao: 'frente', formato: 'jpg', concordanciaEm: ISO, caminho: 'fora do ZIP' },
      { data: ISO, tipo: 'laudo_equipamento', posicao: null, formato: 'pdf', concordanciaEm: null, caminho: 'fora do ZIP' },
    ]);
    // RN-204: com o peso oculto, tudo igual nos dois escopos, menos a justificativa
    const semJustificativa = (d: typeof equipe) => d.antropometria.map((a) => ({ ...a, versoes: a.versoes.map(({ data, versao, valores }) => ({ data, versao, valores })) }));
    expect(semJustificativa(titular)).toEqual(semJustificativa(equipe));
    expect(JSON.stringify(titular)).not.toContain('Correção do peso medido');
    // depois de laudos, fotos do diário, envios, PDFs de documentos e termos
    expect(laudos.map((l) => [l.tipo, l.nome])).toEqual([
      ['avaliacao', 'avaliacoes/2026-09-01_1/frente.jpg'],
      ['avaliacao', 'avaliacoes/2026-09-01_1/laudo-equipamento.pdf'],
      ['avaliacao', 'avaliacoes/2026-09-01_2/anexo-1.pdf'],
    ]);

    const pedido = await solicitarExportacao(T.ctx, p.id, deps);
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: pedido }, { ...deps, ultimaTentativa: false })).toBe('pronta');
    const zip = await zipDoPedido(T, pedido);
    expect(Object.keys(zip).filter((k) => k.startsWith('avaliacoes/')).sort()).toEqual([
      'avaliacoes/2026-09-01_1/frente.jpg',
      'avaliacoes/2026-09-01_1/laudo-equipamento.pdf',
      'avaliacoes/2026-09-01_2/anexo-1.pdf',
    ]);
    expect(Buffer.from(zip['avaliacoes/2026-09-01_1/laudo-equipamento.pdf']).equals(PDF_DO_LAUDO)).toBe(true);
    expect([...zip['avaliacoes/2026-09-01_1/frente.jpg'].subarray(0, 2)]).toEqual([0xff, 0xd8]);
    const dados = JSON.parse(strFromU8(zip['dados.json']));
    expect(dados.antropometria[1].arquivos.map((a: { caminho: string }) => a.caminho)).toEqual(['avaliacoes/2026-09-01_1/frente.jpg', 'avaliacoes/2026-09-01_1/laudo-equipamento.pdf']);
    expect(dados.antropometria[2].arquivos.map((a: { caminho: string }) => a.caminho)).toEqual(['avaliacoes/2026-09-01_2/anexo-1.pdf']);
    expect(dados.laudosForaDoZip).toBe(false);
    // o registro é o "exportar" do pedido: as consultas próprias não gravam "ler" das versões nem dos arquivos (RN-367)
    const leituras = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'ler'))), app.db);
    expect(leituras.filter((l) => l.entidade === 'antropometria_versoes' || l.entidade === 'antropometria_arquivos')).toEqual([]);
  });

  it('Plano 21B (LB-D10, LB-D45, RN-660): a origem da IA (campos, conferidoEm, tarefaId; nunca quem conferiu) e o relatório pendente no ZIP e em relatoriosPendentes, nos dois escopos', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    // PR 2 (item 3 da revisão): a origem só vale para valores que a sugestão da tarefa traz (linhas `ok`)
    const sugestao = { tipo: 'bioimpedancia', versao: 1, equipamento: null, dataMedicao: null, linhas: [{ id: 'perc_gordura', situacao: 'ok', valor: 25, texto: '25', unidade: '%', pagina: 1 }, { id: 'massa_gorda_kg', situacao: 'ok', valor: 17, texto: '17', unidade: 'kg', pagina: 1 }] };
    const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, status: 'pronta', extra: { resultado: sugestao as never } });
    const [a] = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .insert(anthropometry)
          .values({
            tenantId: T.tenantId, patientId: p.id, data: '2026-09-01', pesoKg: 70, alturaCm: 165, metodoComposicao: 'bioimpedancia', fase: 'adulto', percGordura: 25,
            bioimpedancia: { perc_gordura: 25, massa_gorda_kg: 17 },
            biaIaTarefaId: r.tarefaId, biaIaCampos: ['perc_gordura', 'massa_gorda_kg'], biaIaConferidoPor: T.nutriId, biaIaConferidoEm: new Date(),
          })
          .returning(),
      app.db,
    );
    expect(a.biaIaConferidoPor, 'o gatilho grava quem conferiu (a sessão)').toBe(T.nutriId);
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados, laudos } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.antropometria[0].bioimpedanciaOrigem, escopo).toEqual({ campos: ['perc_gordura', 'massa_gorda_kg'], conferidoEm: expect.stringMatching(/^\d{4}-/), tarefaId: r.tarefaId });
      expect(JSON.stringify(dados), `${escopo}: nunca quem conferiu`).not.toContain(T.nutriId);
      expect(dados.relatoriosPendentes, escopo).toEqual([{ importadoEm: expect.stringMatching(/^\d{4}-/), formato: 'pdf', tarefaId: r.tarefaId, caminho: 'fora do ZIP' }]);
      expect(laudos.filter((l) => l.tipo === 'relatorio').map((l) => l.nome), escopo).toEqual([expect.stringMatching(/^avaliacoes\/relatorio-pendente-\d{4}-\d{2}-\d{2}\.pdf$/)]);
    }
    const pedido = await solicitarExportacao(T.ctx, p.id, deps);
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: pedido }, { ...deps, ultimaTentativa: false })).toBe('pronta');
    const zip = await zipDoPedido(T, pedido);
    const nome = Object.keys(zip).find((k) => k.startsWith('avaliacoes/relatorio-pendente-'))!;
    expect(nome).toMatch(/\.pdf$/);
    expect(Buffer.from(zip[nome]).length).toBeGreaterThan(100);
    const dados = JSON.parse(strFromU8(zip['dados.json']));
    expect(dados.relatoriosPendentes[0].caminho).toBe(nome);
    // sem relatório pendente (a tarefa o soltou), o ZIP e a lista não o trazem
    await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.update(schema.iaTarefas).set({ status: 'descartada', resultado: null, laudoPath: null }).where(eq(schema.iaTarefas.id, r.tarefaId)), app.db);
    const depois = (await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db)).dados;
    expect(depois.relatoriosPendentes).toEqual([]);
  });

  it('teto do ZIP baixo: o PDF assinado e o termo entram antes; as fotos ficam de fora, com laudosForaDoZip e "fora do ZIP" na lista', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const DOC = pdfDeTeste('receita assinada');
    const d = await documentoNoBanco(app.db, T.ctx, p.id, { status: 'assinado', conteudo: { versao: 1, tipo: 'receita', itens: [], orientacoes: 'Tomar com água.' } });
    mkdirSync(path.dirname(path.join(dataDir, d.pdfPath!)), { recursive: true });
    writeFileSync(path.join(dataDir, d.pdfPath!), DOC);
    const TERMO = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 0x20)]);
    const termo = await salvarArquivo(T.ctx, { tipo: 'ia_autorizacao_termo', conteudo: TERMO, permitidos: ['pdf'], patientId: p.id }, { db: app.db, dataDir });
    const USOS = sql`array['leitura_laudos']::text[]`;
    await withTenant(T.ctx, (tx) => tx.execute(sql`insert into ia_autorizacoes (tenant_id, patient_id, evento, versao, usos, destino, canal, registrado_por, arquivo_path, em) values (${T.tenantId}, ${p.id}, 'autorizou', '0.1-provisorio', ${USOS}, 'bedrock-eu', 'papel', ${T.nutriId}, ${termo.caminho}, '2026-10-01T03:00:00Z')`), app.db);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '165', fase: 'adulto', metodo: 'nenhum' }), deps);
    await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: await jpeg() }, ARQ);

    const { laudos } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'equipe'), app.db);
    expect(laudos.map((l) => l.tipo)).toEqual(['documento', 'termo', 'avaliacao']);
    const pedido = await solicitarExportacao(T.ctx, p.id, deps);
    expect(await gerarExportacao({ tenantId: T.tenantId, exportId: pedido }, { ...deps, ultimaTentativa: false, limiteLaudosBytes: DOC.length + TERMO.length })).toBe('pronta');
    const zip = await zipDoPedido(T, pedido);
    const nomes = Object.keys(zip);
    expect(nomes.filter((n) => n.startsWith('documentos/'))).toHaveLength(1);
    expect(nomes.filter((n) => n.startsWith('autorizacao-ia/'))).toHaveLength(1);
    expect(nomes.filter((n) => n.startsWith('avaliacoes/'))).toEqual([]);
    const dados = JSON.parse(strFromU8(zip['dados.json']));
    expect(dados.laudosForaDoZip).toBe(true);
    expect(dados.antropometria[0].arquivos).toEqual([expect.objectContaining({ tipo: 'foto', posicao: 'frente', caminho: 'fora do ZIP' })]);
  });
});

describe('Plano 21 (T10, RN-353, RN-354, §9.4): o gasto 2 na exportação e no PDF do prontuário', () => {
  it('gastoEnergetico com as colunas novas e o nome com o ano (nos dois escopos); no PDF, o EER sem TMB e sem fator, e nada de atividades, injúria ou objetivo', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const base = { tenantId: T.tenantId, patientId: p.id, pesoKg: 70, alturaCm: 165, idade: 35, sexo: 'F' };
    await withTenant(
      T.ctx,
      (tx) =>
        tx.insert(energyCalcs).values([
          {
            ...base,
            formula: 'mifflin',
            fatorAtividade: 1.2,
            tmb: 1395.25,
            get: 1828.871429,
            pesoEstimado: true,
            atividades: [{ id: 'caminhada_moderada', met: 3.5, minutosDia: 30, diasSemana: 5 }],
            fatorInjuria: 1.1,
            injuriaMotivo: 'cirurgia_eletiva',
            pesoDesejadoKg: 65,
            prazoDias: 90,
            energiaObjetivo: 1401.093651,
            createdAt: new Date('2026-09-01T15:00:00Z'),
          },
          { ...base, formula: 'eer_2005', fatorAtividade: null, tmb: null, get: 2233.4, nivelAtividade: 'ativo', fase: 'gestante', idadeGestacionalDias: 140, createdAt: new Date('2026-09-02T15:00:00Z') },
        ]),
      app.db,
    );
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.gastoEnergetico).toEqual([
        {
          data: '2026-09-01',
          formula: 'Mifflin-St Jeor (1990)',
          pesoKg: 70,
          alturaCm: 165,
          idade: 35,
          fatorAtividade: 1.2,
          tmbKcal: 1395,
          getKcal: 1829,
          nivelAtividade: null,
          mlgKg: null,
          mlgMetodo: null,
          pesoEstimado: true,
          alturaEstimada: false,
          atividades: [{ id: 'caminhada_moderada', met: 3.5, minutosDia: 30, diasSemana: 5 }],
          fatorInjuria: 1.1,
          injuriaMotivo: 'cirurgia_eletiva',
          fase: null,
          idadeGestacionalDias: null,
          pesoDesejadoKg: 65,
          prazoDias: 90,
          energiaObjetivoKcal: 1401,
          versaoFormula: 1,
        },
        expect.objectContaining({ data: '2026-09-02', formula: 'EER/IOM (2005)', fatorAtividade: null, tmbKcal: null, getKcal: 2233, nivelAtividade: 'ativo', fase: 'gestante', idadeGestacionalDias: 140 }),
      ]);
      const texto = textoDoPdf(await renderizarProntuario(dados, 'Debby Silva'));
      expect(texto).toContain('01/09/2026: Mifflin-St Jeor (1990) · fator 1,20 · TMB 1395 kcal · GET 1829 kcal');
      expect(texto).toContain('02/09/2026: EER/IOM (2005) · GET 2233 kcal');
      for (const x of ['undefined', 'null', 'caminhada', 'cirurgia', '1401', 'objetivo', 'injúria']) expect(texto, x).not.toContain(x);
    }
  });
});

describe('Plano 27 (US-531, RN-553) — os recordatórios 24 h no dados.json e no prontuario.pdf', () => {
  /** Dois recordatórios do titular (um com alimento TACO e um item sem cadastro), um de outro paciente. */
  async function comRecordatorios() {
    const T = await novoTenant(app.db, 'Debby Silva');
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const item = (foodId: string | null, extra: Record<string, unknown> = {}) => ({ id: randomUUID(), foodId, ...extra });
    const grava = async (patientId: string, dia: string, itens: unknown[], x: Record<string, unknown> = {}) =>
      salvarRecordatorio(T.ctx, patientId, null, { diaRelatado: dia, diaAtipico: false, observacao: '', refeicoes: [{ refeicao: 'Café da manhã', horario: '07:30', itens }], ...x }, { fuso: 'America/Sao_Paulo' }, { db: app.db, now: new Date('2026-10-02T15:00:00Z') });
    const a = await grava(p.id, '2026-10-01', [item(idTaco(3), { quantidadeG: '50', medida: null, preparo: 'na chapa' }), item(null, { descricao: 'Bolo da vizinha' })], { diaAtipico: true, observacao: 'Aniversário.' });
    await grava(p.id, '2026-09-30', [item(idTaco(5), { quantidadeG: '100', medida: null })]);
    await grava(outro.id, '2026-10-01', [item(null, { descricao: 'Recordatório de outra paciente' })]);
    return { T, p, a };
  }

  it('dados.json (titular e equipe): dia, dia fora do comum, observação, refeições com itens, quantidade, medida e nutrientes congelados com a fonte; criadoPor só na equipe', async () => {
    const { T, p } = await comRecordatorios();
    for (const escopo of ['titular', 'equipe'] as const) {
      const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', escopo), app.db);
      expect(dados.recordatorios.map((r) => r.diaRelatado), escopo).toEqual(['2026-09-30', '2026-10-01']);
      const r = dados.recordatorios[1];
      expect(r).toMatchObject({ diaAtipico: true, observacao: 'Aniversário.', refeicoes: [{ refeicao: 'Café da manhã', nome: null, horario: '07:30', local: null }] });
      const [com, sem] = r.refeicoes[0].itens;
      expect(com).toMatchObject({ quantidadeG: 50, descricao: 'na chapa', nutrientes: { fonte: 'taco' } });
      expect(com.alimento).toBeTruthy();
      expect(com.nutrientes!.kcal).toBeGreaterThan(0);
      expect(sem).toEqual({ alimento: null, quantidadeG: null, medida: null, descricao: 'Bolo da vizinha', nutrientes: null });
      expect('criadoPor' in r, escopo).toBe(escopo === 'equipe');
      const json = JSON.stringify(dados);
      expect(json, escopo).not.toContain('Recordatório de outra paciente');
      if (escopo === 'titular') expect(json).not.toContain(T.nutriId);
    }
    const semNada = await prontuarioCompleto();
    const vazio = await withTenant(semNada.T.ctx, (tx) => montarDados(tx, semNada.p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    expect(vazio.dados.recordatorios).toEqual([]);
  });

  it('prontuario.pdf: a seção "Recordatórios 24 h" com os itens, "Sem cálculo" no item sem cadastro e o total do dia', async () => {
    const { T, p } = await comRecordatorios();
    const { dados } = await withTenant(T.ctx, (tx) => montarDados(tx, p.id, now, 'America/Sao_Paulo', 'titular'), app.db);
    const plano = (t: string) => t.replace(/\s+/g, '').replace(/·/g, '\xb7');
    const texto = plano(textoDoPdf(await renderizarProntuario(dados, 'Debby Silva')));
    const secao = texto.slice(texto.indexOf(plano('Recordatórios 24 h')));
    for (const t of ['01/10/2026 · Dia fora do comum', 'Café da manhã · 07:30', 'Bolo da vizinha - Sem cálculo', 'Total do dia:', '1 item sem cálculo', 'Observação: Aniversário.', '30/09/2026'].map(plano)) expect(secao, t).toContain(t);
    expect(texto).not.toContain(plano('Recordatório de outra paciente'));
  });
});
