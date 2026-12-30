/**
 * Planos e Cobrança, Entrega 2 (E2-09): simula o motor da assinatura no DEV, para o aceite "num consultório de teste"
 * (spec §11), com o Mailpit do dev.
 *
 * Uso: pnpm assinatura:simular <slug> <AAAA-MM-DD> [--ligar]
 *
 * - Recusa qualquer DATABASE_URL que não seja 127.0.0.1 ou localhost (nunca roda em produção), ANTES de abrir conexão.
 * - Roda `rodarMotor` com o relógio às 08:00 de Brasília da data e `enviarResumo` às 08:30, e imprime os resultados.
 * - `--ligar`: grava a cobrança ligada direto no banco do dev (`cobranca_config`, contexto vazio), já que a tela só liga na
 *   Entrega 3, com a data como o dia 0; o consultório do `slug` vai a `teste` nesse dia, se estiver isento.
 * Os e-mails saem pela fila do pg-boss do dev (o worker do dev os entrega ao Mailpit).
 */
const MSG_USO = 'Uso: pnpm assinatura:simular <slug> <AAAA-MM-DD> [--ligar]';
const HOSTS_LOCAIS = new Set(['127.0.0.1', 'localhost']);

/** O host da URL do banco, ou null se a URL não puder ser lida. */
export function hostDoBanco(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

async function principal(): Promise<void> {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const ligar = process.argv.includes('--ligar');
  const [slug, data] = args;
  if (!slug || !data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    console.error(MSG_USO);
    process.exit(1);
  }
  const host = hostDoBanco(process.env.DATABASE_URL);
  if (!host || !HOSTS_LOCAIS.has(host)) {
    console.error('Recusado: DATABASE_URL precisa apontar para 127.0.0.1 ou localhost (só o banco do dev).');
    process.exit(1);
  }

  const { eq, sql } = await import('drizzle-orm');
  const { closeDb, getDb } = await import('@/db/client');
  const { tenants } = await import('@/db/schema');
  const { stopBoss } = await import('@/jobs/boss');
  const { rodarMotor } = await import('@/modules/assinatura/motor');
  const { enviarResumo } = await import('@/modules/assinatura/resumo');
  const db = getDb();
  try {
    // 08:00 de Brasília (UTC-3, sem horário de verão desde 2019)
    const motorEm = new Date(`${data}T08:00:00-03:00`);
    const resumoEm = new Date(`${data}T08:30:00-03:00`);
    const [t] = await db.select({ id: tenants.id, nome: tenants.nomeExibicao, estado: tenants.assinaturaEstado }).from(tenants).where(eq(tenants.slug, slug));
    if (!t) {
      console.error(`Consultório não encontrado: ${slug}`);
      process.exitCode = 1;
      return;
    }
    if (ligar) {
      await db.execute(sql`update cobranca_config set ligada_em = ${motorEm.toISOString()}, bloqueio_ligado = true`);
      if (t.estado === 'isenta')
        await db.update(tenants).set({ assinaturaEstado: 'teste', assinaturaEstadoEm: motorEm, assinaturaCicloRef: data, updatedAt: motorEm }).where(eq(tenants.id, t.id));
      console.log(`Cobrança ligada no dia ${data} (bloqueio_ligado = true); ${t.nome} em teste.`);
    }
    const motor = await rodarMotor(db, motorEm);
    console.log('Motor:', JSON.stringify(motor, null, 2));
    const admins = await enviarResumo(db, resumoEm);
    console.log(`Resumo: ${admins} admin(s) receberam.`);
  } finally {
    await stopBoss();
    await closeDb();
  }
}

// Só roda como comando (o teste da recusa importa `hostDoBanco` sem disparar o script)
if (process.argv[1]?.endsWith('assinatura-simular.ts')) await principal();
