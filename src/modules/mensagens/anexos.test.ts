import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, type Db } from '@/db/client';
import { user } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { COTA_BYTES, resolverCaminho } from '@/modules/plataforma/armazenamento';
import { makeDb } from '../../../test/db';
import { anexoDoDono, consultorioDoChat, esperarBloqueio, mensagemDoDono, naSessao, pacienteDoChat } from '../../../test/mensagens';
import type { TenantDeTeste } from '../../../test/pacientes';
import { withTenant } from '@/db/tenant';
import { auditReadNaJanela } from '@/modules/plataforma/audit';
import { anexosEmProcessamento, caminhoDoAnexo, fotoDoAnexo, JANELA_AUDITORIA_FOTO_S, nomeDoAnexo, salvarAnexoDaNutri, salvarFotoDoPaciente } from './anexos';
import { ANEXO_NOME_MAX, LIMITE_ANEXOS_NUTRI_DIA, LIMITE_FOTOS_DIA, MSG_MENSAGENS, MSG_PORTAL_MENSAGENS } from './constantes';
import { pausarConversa } from './conversa';

/**
 * Plano 25, T8a (RN-447, RN-454, RN-470; CH-D7, CH-D60): o anexo da nutricionista — PDF pronto na hora, imagem em
 * processamento para o job — e a leitura do anexo pronto (`caminhoDoAnexo`, com auditRead). O gatilho chat_mensagens_regras
 * (0133) é a rede; o módulo confere antes e devolve os erros da §6.2, sem gravar nada.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-chat-anexo-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

const E = MSG_MENSAGENS.erros;
const deps = { db: app.db, dataDir };
const PDF = () => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2048, 7)]);
const SVG = () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
/** JPEG com EXIF e GPS (o original nunca é servido: só o JPEG convertido pelo job). */
const jpegComGps = () =>
  sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#4488aa' } })
    .withExif({ IFD0: { Copyright: 'Ana Souza no EXIF' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '23/1 33/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '46/1 38/1 0/1' } })
    .jpeg()
    .toBuffer();

const consultorio = () => consultorioDoChat(app.db, owner.pool);
type Linha = { id: string; texto: string | null; anexo_status: string; anexo_tipo: string | null; anexo_nome: string | null; anexo_bytes: number | null; anexo_path: string | null; anexo_original_path: string | null };
const mensagensDe = async (T: TenantDeTeste, p: string) =>
  (await naSessao(
    app.db,
    T.ctx,
    sql`select id, texto, anexo_status, anexo_tipo, anexo_nome, anexo_bytes, anexo_path, anexo_original_path from chat_mensagens where patient_id = ${p} order by criada_em, id`,
  )) as Linha[];
const arquivosDe = async (T: TenantDeTeste, p: string) =>
  (await naSessao(app.db, T.ctx, sql`select tipo, caminho, patient_id from stored_files where patient_id = ${p} order by tipo`)) as { tipo: string; caminho: string; patient_id: string }[];
const leituras = async (T: TenantDeTeste) =>
  (await naSessao(app.db, T.ctx, sql`select entidade, entidade_id, patient_id, actor_user_id from audit_log where tenant_id = ${T.tenantId} and acao = 'ler' order by criado_em`)) as {
    entidade: string;
    entidade_id: string | null;
    patient_id: string | null;
    actor_user_id: string | null;
  }[];
/** Outra nutricionista do mesmo consultório (a sessão dela). */
async function outraNutri(T: TenantDeTeste): Promise<TenantContext> {
  const id = randomUUID();
  await app.db.insert(user).values({ id, name: 'Bia Nutricionista', email: `nutri-${id.slice(0, 8)}@teste.dev`, appRole: 'nutri', tenantId: T.tenantId });
  return { ...T.ctx, actorUserId: id };
}
const semTransacao = () => {
  const transaction = vi.fn(() => {
    throw new Error('abriu transação');
  });
  return { db: { transaction } as unknown as Db, transaction };
};

describe('Plano 25 — nomeDoAnexo (RN-454)', () => {
  it('só o último segmento (sem a pasta, nas duas barras), sem NUL, cortado em 120 caracteres; vazio → null', () => {
    expect(nomeDoAnexo('C:\\fotos\\a.pdf')).toBe('a.pdf');
    expect(nomeDoAnexo('/home/ana/exames/laudo final.pdf')).toBe('laudo final.pdf');
    expect(nomeDoAnexo('  b\u0000.pdf ')).toBe('b.pdf');
    expect(nomeDoAnexo(`${'x'.repeat(200)}.pdf`)).toHaveLength(ANEXO_NOME_MAX);
    // contado como o Postgres conta (pontos de código, CHECK chat_mensagens_anexo_nome)
    expect([...(nomeDoAnexo('😀'.repeat(130)) ?? '')]).toHaveLength(ANEXO_NOME_MAX);
    for (const vazio of ['', 'C:\\fotos\\', '   ', undefined, 42]) expect(nomeDoAnexo(vazio)).toBeNull();
  });
  it('rodada da T9 (SUS-109): o surrogate sem par também sai do nome (semInvalidosNoBanco); o par válido fica', () => {
    expect(nomeDoAnexo('exame\ud800 final\udc00.pdf')).toBe('exame final.pdf');
    expect(nomeDoAnexo('\ud800\u0000')).toBeNull();
    expect(nomeDoAnexo('foto 😀.jpg')).toBe('foto 😀.jpg');
  });
});

describe('Plano 25 — salvarAnexoDaNutri (RN-447, RN-454)', () => {
  it('PDF: pronto na hora (chat_anexo do paciente), com o texto, o nome sem a pasta e o tamanho; nenhum original', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const r = await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'C:\\fotos\\a.pdf', texto: '  Segue o laudo. ' }, deps);
    expect(r).toEqual({ id: expect.any(String) });
    const [m] = await mensagensDe(T, c.p);
    expect(m).toMatchObject({ id: (r as { id: string }).id, texto: 'Segue o laudo.', anexo_status: 'pronto', anexo_tipo: 'pdf', anexo_nome: 'a.pdf', anexo_bytes: PDF().length, anexo_original_path: null });
    expect(m.anexo_path).toMatch(new RegExp(`^${T.tenantId}/chat_anexo/[0-9a-f-]{36}\\.pdf$`));
    expect(await arquivosDe(T, c.p)).toEqual([{ tipo: 'chat_anexo', caminho: m.anexo_path, patient_id: c.p }]);
    expect(existsSync(resolverCaminho(dataDir, m.anexo_path!))).toBe(true);
  });

  it('imagem (JPEG com EXIF e GPS): em processamento, com o original (chat_anexo_original) e o job `chat-anexo` na fila; sem texto, o anexo basta', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const r = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: await jpegComGps(), nome: 'IMG_0001.jpg' }, deps)) as { id: string };
    const [m] = await mensagensDe(T, c.p);
    expect(m).toMatchObject({ id: r.id, texto: null, anexo_status: 'processando', anexo_tipo: 'imagem', anexo_nome: 'IMG_0001.jpg', anexo_path: null });
    expect(m.anexo_original_path).toMatch(new RegExp(`^${T.tenantId}/chat_anexo_original/[0-9a-f-]{36}\\.jpg$`));
    expect(await arquivosDe(T, c.p)).toEqual([{ tipo: 'chat_anexo_original', caminho: m.anexo_original_path, patient_id: c.p }]);
    const jobs = await (await getBoss()).findJobs('chat-anexo', { data: { mensagemId: r.id } });
    expect(jobs.map((j) => j.data)).toEqual([{ tenantId: T.tenantId, mensagemId: r.id }]);
  });

  it('pelo conteúdo: SVG (mesmo com nome .pdf) e WebP → "Formato de arquivo não permitido."; 12 MB → "O arquivo passa de 10 MB."; nada gravado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    expect(await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: SVG(), nome: 'laudo.pdf' }, deps)).toEqual({ erro: 'formato', mensagem: E.formato });
    const webp = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).webp().toBuffer();
    expect(await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: webp, nome: 'a.webp' }, deps)).toEqual({ erro: 'formato', mensagem: E.formato });
    const grande = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(12 * 1024 * 1024)]);
    expect(await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: grande, nome: 'grande.pdf' }, deps)).toEqual({ erro: 'tamanho', mensagem: E.tamanho });
    expect(await mensagensDe(T, c.p)).toEqual([]);
    expect(await arquivosDe(T, c.p)).toEqual([]);
  });

  it('texto longo, conversa pausada ou não liberada, titular arquivado, sem carimbo e cota esgotada → o erro da §6.2 e nada gravado (nem no disco)', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    expect(await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'a.pdf', texto: 'a'.repeat(2001) }, deps)).toEqual({ erro: 'longo', mensagem: E.textoLongo });
    await pausarConversa(T.ctx, c.p, app.db);
    expect(await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)).toEqual({ erro: 'conversa', mensagem: E.conversaFechada });
    const naoLiberada = await pacienteDoChat(app.db, T, { liberar: false });
    expect(await salvarAnexoDaNutri(T.ctx, naoLiberada.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)).toEqual({ erro: 'conversa', mensagem: E.conversaFechada });
    const arquivado = await pacienteDoChat(app.db, T);
    await owner.pool.query("update patients set status = 'arquivado' where id = $1", [arquivado.p]);
    expect(await salvarAnexoDaNutri(T.ctx, arquivado.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)).toEqual({ erro: 'conversa', mensagem: E.conversaFechada });
    const cheia = await pacienteDoChat(app.db, T);
    await owner.pool.query('update tenants set armazenamento_bytes = $1 where id = $2', [COTA_BYTES, T.tenantId]);
    expect(await salvarAnexoDaNutri(T.ctx, cheia.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)).toEqual({ erro: 'cota', mensagem: E.cota });
    await owner.pool.query('update tenants set armazenamento_bytes = 0, crn = null where id = $1', [T.tenantId]);
    expect(await salvarAnexoDaNutri(T.ctx, cheia.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)).toEqual({ erro: 'carimbo', mensagem: E.semCarimbo });
    for (const x of [c, naoLiberada, arquivado, cheia]) {
      expect(await mensagensDe(T, x.p)).toEqual([]);
      expect(await arquivosDe(T, x.p)).toEqual([]);
    }
    const pasta = path.join(dataDir, T.tenantId, 'chat_anexo');
    expect(existsSync(pasta) ? (await import('node:fs')).readdirSync(pasta) : []).toEqual([]);
  });

  it('paciente de outro consultório → PacienteNaoEncontradoError; sessão que não é nutri → Error antes da transação', async () => {
    const T = await consultorio();
    const outro = await consultorio();
    const c = await pacienteDoChat(app.db, outro);
    await expect(salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    for (const ctx of [c.P, { tenantId: outro.tenantId, role: 'worker' as const }]) {
      const { db, transaction } = semTransacao();
      await expect(salvarAnexoDaNutri(ctx, c.p, { conteudo: PDF(), nome: 'a.pdf' }, { db, dataDir })).rejects.toThrow('mensagens: só a sessão nutri');
      expect(transaction).not.toHaveBeenCalled();
    }
  });

  it('100 anexos por dia no consultório, com duas nutricionistas ao mesmo tempo: a trava do consultório dentro do antesDaReserva — a 101ª é recusada, sem 40P01', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const B = await outraNutri(T);
    // 99 anexos de hoje (o dono grava sem gatilho) e um de ontem, que não conta; os de outro consultório também não
    await owner.pool.query(
      `insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, autor_nome, autor_crn, anexo_status, anexo_tipo, anexo_nome, anexo_bytes, criada_em)
       select $1, $2, 'nutri', $3, 'x', 'x', 'falhou', 'pdf', 'a.pdf', 10, clock_timestamp() from generate_series(1, $4)`,
      [T.tenantId, c.p, T.nutriId, LIMITE_ANEXOS_NUTRI_DIA - 1],
    );
    await owner.pool.query(
      `insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, autor_nome, autor_crn, anexo_status, anexo_tipo, anexo_nome, anexo_bytes, criada_em)
       values ($1, $2, 'nutri', $3, 'x', 'x', 'falhou', 'pdf', 'a.pdf', 10, now() - interval '2 days')`,
      [T.tenantId, c.p, T.nutriId],
    );
    // a primeira segura a trava (depois do INSERT, antes do commit) até a segunda ficar presa na trava do consultório
    const presa = async () => {
      for (let i = 0; i < 500; i++) {
        // R2 (revisor-rls): só a trava do consultório DESTE tenant (classid/objid são oid: o int4 do hashtext vai por ::oid)
        const r = await owner.pool.query(
          "select 1 from pg_locks where locktype = 'advisory' and not granted and objsubid = 2 and classid = hashtext('chat-anexos-tenant')::oid and objid = hashtext($1)::oid",
          [T.tenantId],
        );
        if (r.rowCount) return;
        await new Promise((ok) => setTimeout(ok, 10));
      }
      throw new Error('a segunda não ficou presa na trava do consultório');
    };
    let segunda!: Promise<unknown>;
    const primeira = salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'a.pdf' }, {
      ...deps,
      aposGravar: async () => {
        segunda = salvarAnexoDaNutri(B, c.p, { conteudo: PDF(), nome: 'b.pdf' }, deps);
        await presa();
      },
    });
    expect(await primeira).toEqual({ id: expect.any(String) });
    expect(await segunda).toEqual({ erro: 'limite', mensagem: E.limiteAnexos });
    // texto continua sem teto (RN-447)
    const contagem = await naSessao(app.db, T.ctx, sql`select count(*)::int as n from chat_mensagens where anexo_tipo is not null and criada_em > now() - interval '1 day'`);
    expect(contagem[0].n).toBe(LIMITE_ANEXOS_NUTRI_DIA);
    expect(await arquivosDe(T, c.p)).toHaveLength(1);
  });
});

describe('Plano 25 — caminhoDoAnexo (RN-454; RLS Minor 5)', () => {
  it('painel e portal: só o anexo pronto, com auditRead (entidade `chat`, a mensagem e o paciente da linha); o original em processamento nunca', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const pdf = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)) as { id: string };
    const img = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: await jpegComGps(), nome: 'b.jpg' }, deps)) as { id: string };
    const [m] = await mensagensDe(T, c.p);
    const antes = (await leituras(T)).length;
    expect(await caminhoDoAnexo(T.ctx, { patientId: c.p, mensagemId: pdf.id }, app.db)).toBe(m.anexo_path);
    expect(await caminhoDoAnexo(c.P, { mensagemId: pdf.id }, app.db)).toBe(m.anexo_path);
    // a imagem ainda processa: o original (EXIF/GPS) nunca é servido, e não há leitura a registrar
    expect(await caminhoDoAnexo(T.ctx, { patientId: c.p, mensagemId: img.id }, app.db)).toBeNull();
    expect(await caminhoDoAnexo(c.P, { mensagemId: img.id }, app.db)).toBeNull();
    const novas = (await leituras(T)).slice(antes);
    expect(novas).toEqual([
      { entidade: 'chat', entidade_id: pdf.id, patient_id: c.p, actor_user_id: T.nutriId },
      { entidade: 'chat', entidade_id: pdf.id, patient_id: c.p, actor_user_id: c.u },
    ]);
  });

  it('mensagem de outro paciente (do mesmo consultório) ou de outro consultório na URL → null, sem audit_log; id inválido → null', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(app.db, T);
    const bia = await pacienteDoChat(app.db, T, { nome: 'Bia Lima' });
    const daBia = (await salvarAnexoDaNutri(T.ctx, bia.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)) as { id: string };
    const outro = await consultorio();
    const deOutro = await pacienteDoChat(app.db, outro);
    const doOutro = (await salvarAnexoDaNutri(outro.ctx, deOutro.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)) as { id: string };
    const antes = (await leituras(T)).length;
    // painel: a mensagem da Bia pela conversa da Ana; portal: a Ana pedindo a da Bia
    expect(await caminhoDoAnexo(T.ctx, { patientId: ana.p, mensagemId: daBia.id }, app.db)).toBeNull();
    expect(await caminhoDoAnexo(ana.P, { patientId: bia.p, mensagemId: daBia.id }, app.db)).toBeNull();
    expect(await caminhoDoAnexo(T.ctx, { patientId: deOutro.p, mensagemId: doOutro.id }, app.db)).toBeNull();
    expect(await caminhoDoAnexo(T.ctx, { patientId: ana.p, mensagemId: 'abc' }, app.db)).toBeNull();
    expect(await caminhoDoAnexo(T.ctx, { patientId: 'abc', mensagemId: daBia.id }, app.db)).toBeNull();
    expect((await leituras(T)).length).toBe(antes);
    expect((await leituras(outro)).filter((l) => l.entidade_id === doOutro.id)).toEqual([]);
  });

  it('sessão que não é nutri nem paciente com conta → Error antes da transação', async () => {
    const T = await consultorio();
    const { db, transaction } = semTransacao();
    await expect(caminhoDoAnexo({ tenantId: T.tenantId, role: 'worker' }, { patientId: randomUUID(), mensagemId: randomUUID() }, db)).rejects.toThrow('mensagens:');
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('Spec 25 v0.5 (CH-D85) — fotoDoAnexo: só a imagem pronta, com a auditoria por janela', () => {
  /** As linhas `ler` da foto (entidade `chat`, a mensagem) — lidas pela sessão nutri, que lê audit_log. */
  const daFoto = async (T: TenantDeTeste, id: string) => (await leituras(T)).filter((l) => l.entidade === 'chat' && l.entidade_id === id);
  /** Erro do Postgres (o drizzle embrulha em `cause`). */
  const codigoDe = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      return (((e as { cause?: unknown }).cause ?? e) as { code?: string }).code ?? 'sem código';
    }
  };

  it('painel e portal: a foto pronta → o caminho do JPEG convertido (nunca o original), com uma linha `ler` de cada pessoa', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const foto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto_com_original');
    const [jpeg, original] = foto.caminhos;
    expect(await fotoDoAnexo(T.ctx, { patientId: c.p, mensagemId: foto.id }, app.db)).toBe(jpeg);
    expect(await fotoDoAnexo(c.P, { mensagemId: foto.id }, app.db)).toBe(jpeg);
    expect(jpeg).toContain('/chat_anexo/');
    expect(original).toContain('/chat_anexo_original/');
    expect(await daFoto(T, foto.id)).toEqual([
      { entidade: 'chat', entidade_id: foto.id, patient_id: c.p, actor_user_id: T.nutriId },
      { entidade: 'chat', entidade_id: foto.id, patient_id: c.p, actor_user_id: c.u },
    ]);
    expect(JANELA_AUDITORIA_FOTO_S).toBe(30 * 60);
  });

  it('PDF pronto, imagem em processamento, com falha ou removida → null e nenhum audit_log (nos dois lados)', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const pdf = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)) as { id: string };
    const processando = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    const falhou = await anexoDoDono(owner.pool, dataDir, T, c, 'falhou_com_original');
    const removida = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    await owner.pool.query("update chat_mensagens set anexo_status = 'removido', anexo_path = null where id = $1", [removida.id]);
    const antes = (await leituras(T)).length;
    for (const id of [pdf.id, processando.id, falhou.id, removida.id]) {
      expect(await fotoDoAnexo(T.ctx, { patientId: c.p, mensagemId: id }, app.db), id).toBeNull();
      expect(await fotoDoAnexo(c.P, { mensagemId: id }, app.db), id).toBeNull();
    }
    expect((await leituras(T)).length).toBe(antes);
  });

  it('outra conversa, outro consultório ou id inválido → null sem audit_log; no portal o patientId recebido é ignorado', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(app.db, T);
    const bia = await pacienteDoChat(app.db, T, { nome: 'Bia Lima' });
    const daBia = await anexoDoDono(owner.pool, dataDir, T, bia, 'pronto');
    const daAna = await anexoDoDono(owner.pool, dataDir, T, ana, 'pronto');
    const outro = await consultorio();
    const deOutro = await pacienteDoChat(app.db, outro);
    const doOutro = await anexoDoDono(owner.pool, dataDir, outro, deOutro, 'pronto');
    const antes = (await leituras(T)).length;
    expect(await fotoDoAnexo(T.ctx, { patientId: ana.p, mensagemId: daBia.id }, app.db)).toBeNull(); // a da Bia pela conversa da Ana
    expect(await fotoDoAnexo(ana.P, { patientId: bia.p, mensagemId: daBia.id }, app.db)).toBeNull(); // a Ana pedindo a da Bia
    expect(await fotoDoAnexo(T.ctx, { patientId: deOutro.p, mensagemId: doOutro.id }, app.db)).toBeNull();
    expect(await fotoDoAnexo(T.ctx, { patientId: ana.p, mensagemId: 'abc' }, app.db)).toBeNull();
    expect(await fotoDoAnexo(T.ctx, { patientId: 'abc', mensagemId: daAna.id }, app.db)).toBeNull();
    expect((await leituras(T)).length).toBe(antes);
    expect(await daFoto(outro, doOutro.id)).toEqual([]);
    // o patientId de outro paciente na chamada do portal não muda nada: vale o da sessão
    expect(await fotoDoAnexo(ana.P, { patientId: bia.p, mensagemId: daAna.id }, app.db)).toBe(daAna.caminhos[0]);
    expect(await daFoto(T, daAna.id)).toEqual([{ entidade: 'chat', entidade_id: daAna.id, patient_id: ana.p, actor_user_id: ana.u }]);
  });

  it('janela: a 1ª leitura grava 1; a 2ª dentro da janela, 0; outra pessoa grava a sua; depois da janela, 1 de novo', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const B = await outraNutri(T);
    const foto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    const abrir = (ctx: TenantContext) => fotoDoAnexo(ctx, { patientId: c.p, mensagemId: foto.id }, app.db);
    await abrir(T.ctx);
    expect(await daFoto(T, foto.id)).toHaveLength(1);
    await abrir(T.ctx);
    await abrir(T.ctx);
    expect(await daFoto(T, foto.id)).toHaveLength(1);
    await abrir(B); // outra nutricionista
    await abrir(c.P); // o paciente (a sessão dele não lê audit_log: a função deduplica por ele)
    await abrir(c.P);
    expect((await daFoto(T, foto.id)).map((l) => l.actor_user_id).sort()).toEqual([T.nutriId, B.actorUserId, c.u].sort());
    // a linha da nutricionista passa da janela (o dono envelhece a linha): a próxima abertura grava de novo, só a dela
    await owner.pool.query(
      `update audit_log set criado_em = criado_em - make_interval(secs => $3) where tenant_id = $1 and entidade_id = $2 and actor_user_id = $4`,
      [T.tenantId, foto.id, JANELA_AUDITORIA_FOTO_S + 1, T.nutriId],
    );
    await abrir(T.ctx);
    await abrir(c.P);
    const linhas = await daFoto(T, foto.id);
    expect(linhas).toHaveLength(4);
    expect(linhas.filter((l) => l.actor_user_id === T.nutriId)).toHaveLength(2);
    // a sessão de paciente segue sem ler audit_log (paciente_sem_leitura)
    expect(await naSessao(app.db, c.P, sql`select 1 from audit_log`)).toEqual([]);
  });

  it('duas buscas da mesma pessoa ao mesmo tempo gravam UMA linha: a segunda espera a trava da primeira e acha a linha dela', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const foto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    const presa = async () => {
      for (let i = 0; i < 500; i++) {
        const r = await owner.pool.query(
          "select 1 from pg_locks where locktype = 'advisory' and not granted and objsubid = 2 and classid = hashtext('audit-ler-na-janela')::oid",
        );
        if (r.rowCount) return;
        await new Promise((ok) => setTimeout(ok, 10));
      }
      throw new Error('a segunda não ficou presa na trava da janela');
    };
    let segunda!: Promise<string | null>;
    await withTenant(
      c.P,
      async (tx) => {
        await auditReadNaJanela(tx, { entidade: 'chat', entidadeId: foto.id, patientId: c.p }, JANELA_AUDITORIA_FOTO_S);
        segunda = fotoDoAnexo(c.P, { mensagemId: foto.id }, app.db);
        await presa();
      },
      app.db,
    );
    expect(await segunda).toBe(foto.caminhos[0]);
    expect(await daFoto(T, foto.id)).toEqual([{ entidade: 'chat', entidade_id: foto.id, patient_id: c.p, actor_user_id: c.u }]);
    // e sem a trava segurada: as duas ao mesmo tempo, uma linha
    const outra = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    await Promise.all([1, 2, 3].map(() => fotoDoAnexo(T.ctx, { patientId: c.p, mensagemId: outra.id }, app.db)));
    expect(await daFoto(T, outra.id)).toHaveLength(1);
  });

  it('a recepção (e o worker) → Error antes da transação; no banco, a função recusa a recepção, o worker, o paciente sem conta e o de outro paciente (42501)', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const bia = await pacienteDoChat(app.db, T, { nome: 'Bia Lima' });
    const foto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    const { db, transaction } = semTransacao();
    const recepcao: TenantContext = { tenantId: T.tenantId, role: 'recepcao', actorUserId: randomUUID() };
    await expect(fotoDoAnexo(recepcao, { patientId: c.p, mensagemId: foto.id }, db)).rejects.toThrow('mensagens:');
    await expect(fotoDoAnexo({ tenantId: T.tenantId, role: 'worker' }, { patientId: c.p, mensagemId: foto.id }, db)).rejects.toThrow('mensagens:');
    await expect(fotoDoAnexo({ tenantId: T.tenantId, role: 'paciente', patientId: c.p, semConta: true }, { mensagemId: foto.id }, db)).rejects.toThrow('mensagens:');
    expect(transaction).not.toHaveBeenCalled();
    const chamar = (ctx: TenantContext, patientId = c.p, entidade = 'chat') =>
      naSessao(app.db, ctx, sql`select app_audit_ler_na_janela(${entidade}, ${foto.id}, ${patientId}::uuid, 60)`);
    expect(await codigoDe(chamar(recepcao))).toBe('42501');
    expect(await codigoDe(chamar({ tenantId: T.tenantId, role: 'worker' }))).toBe('42501');
    expect(await codigoDe(chamar({ tenantId: T.tenantId, role: 'paciente', patientId: c.p, semConta: true }))).toBe('42501');
    expect(await codigoDe(chamar(bia.P, c.p))).toBe('42501'); // a Bia gravando como se lesse a foto da Ana
    expect(await codigoDe(chamar(T.ctx, c.p, 'patients'))).toBe('42501'); // só a entidade chat
    expect(await daFoto(T, foto.id)).toEqual([]);
  });
});

describe('Plano 25 — CH-D79: o contexto de paciente sem conta não chega ao nome original do anexo', () => {
  it('caminho gerado sem o nome; semConta lê 0 linhas de chat_mensagens e, em stored_files, só colunas técnicas sem o nome', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const r = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'exame_hiv.pdf' }, deps)) as { id: string };
    // (a) o caminho é só tenant, tipo e UUID — nada do nome original
    const [m] = await mensagensDe(T, c.p);
    expect(m.anexo_nome).toBe('exame_hiv.pdf');
    expect(m.anexo_path).toMatch(new RegExp(`^${T.tenantId}/chat_anexo/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.pdf$`));
    // (b) o paciente sem conta (link, WhatsApp, convite) não lê a conversa: paciente_com_conta
    const semConta: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: c.p, semConta: true };
    expect(await naSessao(app.db, semConta, sql`select id, anexo_nome from chat_mensagens where id = ${r.id}`)).toEqual([]);
    expect(await naSessao(app.db, semConta, sql`select count(*)::int as n from chat_mensagens`)).toEqual([{ n: 0 }]);
    // (c) em stored_files, só os metadados técnicos do próprio arquivo — nenhuma coluna traz o nome original
    const linhas = await naSessao(app.db, semConta, sql`select * from stored_files where patient_id = ${c.p}`);
    expect(linhas).toHaveLength(1);
    expect(Object.keys(linhas[0]).sort()).toEqual(['bytes', 'caminho', 'created_at', 'criado_por', 'id', 'mime', 'patient_id', 'tenant_id', 'tipo'].sort());
    // nenhuma coluna de nome: a única que poderia carregá-lo é o caminho, que é gerado (tenant, tipo e UUID)
    expect(linhas[0].caminho).toBe(m.anexo_path);
  });
});

describe('Plano 25, T8b — salvarFotoDoPaciente (RN-447, RN-455)', () => {
  it('foto (JPEG com EXIF e GPS) com texto: em processamento com o original do próprio paciente, sem nome de anexo, job na fila; risco no texto → textoFixo', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const r = await salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps(), texto: ' Meu almoço ' }, deps);
    expect(r).toEqual({ id: expect.any(String), textoFixo: null });
    const [m] = await mensagensDe(T, c.p);
    expect(m).toMatchObject({ texto: 'Meu almoço', anexo_status: 'processando', anexo_tipo: 'imagem', anexo_nome: null, anexo_path: null });
    expect(m.anexo_original_path).toMatch(new RegExp(`^${T.tenantId}/chat_anexo_original/`));
    expect(await arquivosDe(T, c.p)).toEqual([{ tipo: 'chat_anexo_original', caminho: m.anexo_original_path, patient_id: c.p }]);
    const id = (r as { id: string }).id;
    expect((await (await getBoss()).findJobs('chat-anexo', { data: { mensagemId: id } })).map((j) => j.data)).toEqual([{ tenantId: T.tenantId, mensagemId: id }]);
    expect(await salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps(), texto: 'meu peito dói' }, deps)).toMatchObject({ textoFixo: 'sintoma_agudo' });
    // sem texto, a foto basta
    expect(await salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps() }, deps)).toEqual({ id: expect.any(String), textoFixo: null });
  });

  it('PDF com nome .jpg (o conteúdo manda), SVG e 12 MB → erros do portal; conversa pausada, cota esgotada e muitas seguidas → idem; nada gravado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const EP = MSG_PORTAL_MENSAGENS.erros;
    expect(await salvarFotoDoPaciente(c.P, { conteudo: PDF() }, deps)).toEqual({ erro: 'formato', mensagem: EP.formato });
    expect(await salvarFotoDoPaciente(c.P, { conteudo: SVG() }, deps)).toEqual({ erro: 'formato', mensagem: EP.formato });
    const grande = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12 * 1024 * 1024)]);
    expect(await salvarFotoDoPaciente(c.P, { conteudo: grande }, deps)).toEqual({ erro: 'tamanho', mensagem: EP.tamanho });
    expect(await salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps(), texto: 'a'.repeat(2001) }, deps)).toEqual({ erro: 'longo', mensagem: EP.textoLongo });
    await owner.pool.query('update tenants set armazenamento_bytes = $1 where id = $2', [COTA_BYTES, T.tenantId]);
    expect(await salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps() }, deps)).toEqual({ erro: 'cota', mensagem: EP.cota });
    await owner.pool.query('update tenants set armazenamento_bytes = 0 where id = $1', [T.tenantId]);
    // 30 na última hora: "muitas", com o socorro do texto recusado (RN-449)
    for (let i = 0; i < 30; i++) await mensagemDoDono(owner.pool, T, c, { criadaEm: new Date(Date.now() - (i + 1) * 60_000).toISOString() });
    expect(await salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps(), texto: 'meu peito dói' }, deps)).toEqual({ erro: 'muitas', mensagem: EP.muitas, textoFixo: 'sintoma_agudo' });
    const pausada = await pacienteDoChat(app.db, T);
    await pausarConversa(T.ctx, pausada.p, app.db);
    expect(await salvarFotoDoPaciente(pausada.P, { conteudo: await jpegComGps() }, deps)).toEqual({ erro: 'conversa', mensagem: EP.pausadaNoEnvio });
    for (const x of [c, pausada]) {
      expect((await mensagensDe(T, x.p)).filter((m) => m.anexo_status !== 'sem_anexo')).toEqual([]);
      expect(await arquivosDe(T, x.p)).toEqual([]);
    }
  });

  it('20 fotos por dia, conferidas sob a trava do paciente: duas ao mesmo tempo com 19 já enviadas → uma grava, a outra "limite"', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    // 19 fotos de hoje (fora da última hora, para não contarem nas 30/h) e uma de anteontem
    await owner.pool.query(
      `insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, anexo_status, anexo_tipo, anexo_bytes, criada_em)
       select $1, $2, 'paciente', $3, 'falhou', 'imagem', 10, greatest(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo', now() - interval '2 hours')
         from generate_series(1, $4)`,
      [T.tenantId, c.p, c.u, LIMITE_FOTOS_DIA - 1],
    );
    await owner.pool.query(
      `insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, anexo_status, anexo_tipo, anexo_bytes, criada_em)
       values ($1, $2, 'paciente', $3, 'falhou', 'imagem', 10, now() - interval '2 days')`,
      [T.tenantId, c.p, c.u],
    );
    let segunda!: Promise<unknown>;
    const primeira = salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps() }, {
      ...deps,
      aposGravar: async (tx) => {
        const [{ pid }] = (await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).rows;
        segunda = salvarFotoDoPaciente(c.P, { conteudo: await jpegComGps() }, deps);
        await esperarBloqueio(owner.pool, pid);
      },
    });
    expect(await primeira).toEqual({ id: expect.any(String), textoFixo: null });
    expect(await segunda).toEqual({ erro: 'limite', mensagem: MSG_PORTAL_MENSAGENS.erros.limiteFotos });
    expect(await arquivosDe(T, c.p)).toHaveLength(1);
  });

  it('só a sessão de paciente com conta: nutri, worker e paciente sem conta → Error antes da transação', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    for (const ctx of [T.ctx, { tenantId: T.tenantId, role: 'worker' as const }, { tenantId: T.tenantId, role: 'paciente' as const, patientId: c.p, semConta: true as const }]) {
      const { db, transaction } = semTransacao();
      await expect(salvarFotoDoPaciente(ctx, { conteudo: PDF() }, { db, dataDir })).rejects.toThrow('mensagens: só a sessão de paciente com conta');
      expect(transaction).not.toHaveBeenCalled();
    }
  });
});

describe('Revisão da T8b (I9) — anexosEmProcessamento', () => {
  it('conta só os ids desta conversa ainda em processamento (painel pelo paciente da URL, app pelo da sessão); sem auditRead; ids inválidos ignorados', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(app.db, T);
    const bia = await pacienteDoChat(app.db, T, { nome: 'Bia Lima' });
    const processando = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: await jpegComGps(), nome: 'a.jpg' }, deps)) as { id: string };
    const pronto = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: PDF(), nome: 'a.pdf' }, deps)) as { id: string };
    const daBia = (await salvarAnexoDaNutri(T.ctx, bia.p, { conteudo: await jpegComGps(), nome: 'b.jpg' }, deps)) as { id: string };
    const antes = (await leituras(T)).length;
    const ids = [processando.id, pronto.id, daBia.id, 'abc'];
    expect(await anexosEmProcessamento(T.ctx, { patientId: ana.p, ids }, app.db)).toBe(1);
    expect(await anexosEmProcessamento(ana.P, { patientId: bia.p, ids }, app.db)).toBe(1); // o patientId do app é ignorado
    expect(await anexosEmProcessamento(bia.P, { ids }, app.db)).toBe(1);
    expect(await anexosEmProcessamento(T.ctx, { patientId: ana.p, ids: [] }, app.db)).toBe(0);
    expect(await anexosEmProcessamento(T.ctx, { patientId: 'abc', ids }, app.db)).toBe(0);
    expect((await leituras(T)).length).toBe(antes);
    const { db, transaction } = semTransacao();
    await expect(anexosEmProcessamento({ tenantId: T.tenantId, role: 'worker' }, { ids }, db)).rejects.toThrow('mensagens:');
    expect(transaction).not.toHaveBeenCalled();
  });
});
