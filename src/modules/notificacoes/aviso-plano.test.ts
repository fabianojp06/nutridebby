import { describe, expect, it } from 'vitest';
import type { AppointmentRow, NotificationRow, PatientRow, TenantRow } from '@/db/schema';
import { JANELA_AVISO_PLANO_WHATSAPP_MS, motivoParaNaoAvisar, MSG_AVISO_PLANO_WHATSAPP, proximoAvisoEm, textoAvisoPlano, type CondicoesAvisoPlano } from './aviso-plano';
import { motivoParaIgnorar, type ContextoEnvio } from './enviar';
import { primeiroNome, textoWhatsapp } from './mensagens';
import { ROTULO_MOTIVO, situacaoDaNotificacao } from './tipos';
import { CONTA_COTA, contaCota, FORA_DA_COTA } from './whatsapp/cota';

const TENANT = '7f1c9a52-3b0e-4d7a-9c11-2a6b8e4f0d13';

describe('PD-134 (Opção A): o texto do aviso do plano por WhatsApp', () => {
  it('consultório, primeiro nome e o link do plano no app (com o consultório, sem token); nada do plano', () => {
    const t = textoAvisoPlano({ primeiroNome: primeiroNome('  Ana Maria Souza '), consultorio: 'Debby Silva Nutrição', appUrl: 'https://app.nutridebby.com.br/', tenantId: TENANT });
    expect(t).toBe(`Debby Silva Nutrição: olá, Ana! Seu plano alimentar foi atualizado. Abra no app: https://app.nutridebby.com.br/p/plano?v=${TENANT}`);
    // só o caminho do portal e o parâmetro do consultório: nenhum token, assinatura ou e-mail no link
    const link = new URL(t.slice(t.indexOf('https://')));
    expect(link.pathname).toBe('/p/plano');
    expect([...link.searchParams.keys()]).toEqual(['v']);
    expect(t).not.toMatch(/\d+\s?(g|kg|kcal)\b|peso|meta|refei|caf[ée]|almo[çc]o|jantar|token/i);
  });

  it('o mesmo texto no envio (textoWhatsapp) e só com o appUrl do motor; sem ele, nada sai', () => {
    const c = {
      n: { tipo: 'plano_novo', canal: 'whatsapp', conteudoSelado: null } as NotificationRow,
      paciente: { nome: 'Bruno Lima', userId: 'u', status: 'ativo', anonimizadoEm: null } as PatientRow,
      consulta: null,
      tenant: { id: TENANT, nomeExibicao: 'Debby Silva' } as TenantRow,
      agora: new Date(),
    } satisfies ContextoEnvio;
    expect(textoWhatsapp(c, { appUrl: 'http://localhost:3000' })).toBe(textoAvisoPlano({ primeiroNome: 'Bruno', consultorio: 'Debby Silva', appUrl: 'http://localhost:3000', tenantId: TENANT }));
    expect(textoWhatsapp(c)).toBeNull();
    // no motor: sem conta no app, o aviso vira "ignorada"/"sem_acesso_app"; o push do plano (canal push) não passa por aqui
    expect(motivoParaIgnorar({ ...c, paciente: { ...c.paciente, userId: null } })).toEqual({ status: 'ignorada', motivo: 'sem_acesso_app' });
    expect(motivoParaIgnorar(c)).toBeNull();
    expect(motivoParaIgnorar({ ...c, consulta: null as AppointmentRow | null, n: { ...c.n, canal: 'push' }, paciente: { ...c.paciente, userId: null } })).toBeNull();
  });

  it('mensagens da tela em constantes: o botão, o limite e um texto para cada motivo', () => {
    expect(MSG_AVISO_PLANO_WHATSAPP.botao).toBe('Avisar por WhatsApp');
    expect(MSG_AVISO_PLANO_WHATSAPP.limite('ter., 15/12/2026 às 16:00')).toBe('Este plano já foi avisado por WhatsApp há menos de 6 horas. Você pode avisar de novo a partir de ter., 15/12/2026 às 16:00.');
    expect(Object.keys(MSG_AVISO_PLANO_WHATSAPP.motivos).sort()).toEqual(['cota_esgotada', 'paciente_inativo', 'sem_acesso_app', 'sem_optin', 'sem_telefone', 'whatsapp_desconectado', 'whatsapp_desligado']);
    // o histórico do envio (motivo gravado pelo motor) também tem texto para o motivo novo
    expect(ROTULO_MOTIVO.sem_acesso_app).toBe('paciente sem acesso ao app');
    expect(situacaoDaNotificacao({ status: 'ignorada', motivoIgnorada: 'sem_acesso_app', agendadaPara: new Date(), enviadaEm: null }, 'America/Sao_Paulo')).toBe('Não enviado: paciente sem acesso ao app');
  });
});

describe('PD-134: os motivos de não avisar, na ordem do motor', () => {
  const ok: CondicoesAvisoPlano = {
    ligado: true,
    estado: 'conectada',
    paciente: { status: 'ativo', anonimizadoEm: null, userId: 'u', whatsappOptinEm: new Date(), whatsappOptoutEm: null, telefoneE164: '+5511912345678' },
    usadas: 10,
    cota: 500,
  };
  const p = (x: Partial<CondicoesAvisoPlano['paciente']>) => ({ ...ok, paciente: { ...ok.paciente, ...x } });

  it('tudo certo → null; cada falta → o seu motivo', () => {
    expect(motivoParaNaoAvisar(ok)).toBeNull();
    expect(motivoParaNaoAvisar({ ...ok, ligado: false })).toBe('whatsapp_desligado');
    expect(motivoParaNaoAvisar({ ...ok, estado: 'desconectada' })).toBe('whatsapp_desconectado');
    expect(motivoParaNaoAvisar({ ...ok, estado: null })).toBe('whatsapp_desconectado');
    expect(motivoParaNaoAvisar(p({ status: 'arquivado' }))).toBe('paciente_inativo');
    expect(motivoParaNaoAvisar(p({ anonimizadoEm: new Date() }))).toBe('paciente_inativo');
    expect(motivoParaNaoAvisar(p({ userId: null }))).toBe('sem_acesso_app');
    expect(motivoParaNaoAvisar(p({ whatsappOptinEm: null }))).toBe('sem_optin');
    expect(motivoParaNaoAvisar(p({ whatsappOptoutEm: new Date() }))).toBe('sem_optin');
    expect(motivoParaNaoAvisar(p({ telefoneE164: null }))).toBe('sem_telefone');
    expect(motivoParaNaoAvisar({ ...ok, usadas: 500 })).toBe('cota_esgotada');
    expect(motivoParaNaoAvisar({ ...ok, cota: 0, usadas: 0 })).toBe('cota_esgotada');
    // a plataforma vem antes do paciente: sem WhatsApp, não adianta pedir telefone
    expect(motivoParaNaoAvisar({ ...p({ telefoneE164: null }), ligado: false })).toBe('whatsapp_desligado');
  });

  it('o aviso do plano conta na cota do mês (e não é resposta fora da cota)', () => {
    expect(contaCota('plano_novo')).toBe(true);
    expect(CONTA_COTA).toContain('plano_novo');
    expect(FORA_DA_COTA as readonly string[]).not.toContain('plano_novo');
  });
});

describe('PD-134: o limite de 1 aviso por plano a cada 6 horas', () => {
  const agora = new Date('2026-12-15T15:00:00Z');
  it('sem aviso anterior → pode; dentro das 6 h → até quando; 6 h em ponto ou depois → pode', () => {
    expect(JANELA_AVISO_PLANO_WHATSAPP_MS).toBe(6 * 3_600_000);
    expect(proximoAvisoEm(null, agora)).toBeNull();
    expect(proximoAvisoEm(new Date('2026-12-15T10:00:00Z'), agora)).toEqual(new Date('2026-12-15T16:00:00Z'));
    expect(proximoAvisoEm(new Date('2026-12-15T09:00:00Z'), agora)).toBeNull();
    expect(proximoAvisoEm(new Date('2026-12-15T08:00:00Z'), agora)).toBeNull();
  });
});
