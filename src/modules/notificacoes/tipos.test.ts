import { describe, expect, it } from 'vitest';
import { ROTULO_TIPO, situacaoDaNotificacao } from './tipos';

const SP = 'America/Sao_Paulo';
const base = { agendadaPara: new Date('2026-10-15T17:00:00Z'), enviadaEm: null, motivoIgnorada: null };

describe('situação do lembrete em texto', () => {
  it('agendado, enviado, entregue, lido, falhou e os motivos de não envio', () => {
    expect(situacaoDaNotificacao({ ...base, status: 'pendente' }, SP)).toBe('Agendado para qui., 15/10/2026 às 14:00');
    expect(situacaoDaNotificacao({ ...base, status: 'enviada', enviadaEm: new Date('2026-10-15T17:00:30Z') }, SP)).toBe('Enviado em qui., 15/10/2026 às 14:00');
    expect(situacaoDaNotificacao({ ...base, status: 'lida' }, SP)).toBe('Lido');
    expect(situacaoDaNotificacao({ ...base, status: 'ignorada', motivoIgnorada: 'horario_silencioso' }, SP)).toBe('Não enviado: horário silencioso (21h–8h)');
    expect(situacaoDaNotificacao({ ...base, status: 'ignorada', motivoIgnorada: 'cota_esgotada' }, SP)).toBe('Não enviado: cota de WhatsApp do mês esgotada');
    expect(situacaoDaNotificacao({ ...base, status: 'ignorada', motivoIgnorada: 'consulta_remarcada' }, SP)).toBe('Não enviado: consulta remarcada');
    expect(situacaoDaNotificacao({ ...base, status: 'ignorada', motivoIgnorada: 'convite_aceito' }, SP)).toBe('Não enviado: convite já aceito');
  });
});

describe('ROTULO_TIPO (W-1)', () => {
  it('tem rótulo para todo tipo do CHECK de notifications', () => {
    for (const t of ['lembrete_24h', 'lembrete_2h', 'consulta_marcada', 'consulta_cancelada', 'convite_paciente', 'resposta_confirmacao', 'resposta_remarcar', 'push_teste', 'comentario_diario', 'plano_novo', 'conteudo_novo', 'documento_novo', 'documento_atualizado', 'exame_revisado', 'exame_expirado', 'duvida_vista', 'chat_mensagem', 'recado', 'aniversario', 'pedido_nao_confirmado'])
      expect(ROTULO_TIPO[t as keyof typeof ROTULO_TIPO], t).toBeTruthy();
  });
});

describe('Plano 25 (§6.2 "ROTULO_TIPO e motivo")', () => {
  it('rótulos dos avisos do chat e do motivo "mensagem já lida"', () => {
    expect(ROTULO_TIPO.chat_mensagem).toBe('Mensagem no app');
    expect(ROTULO_TIPO.recado).toBe('Recado');
    expect(situacaoDaNotificacao({ ...base, status: 'ignorada', motivoIgnorada: 'mensagem_lida' }, SP)).toBe('Não enviado: mensagem já lida');
  });
});

describe('Plano 23 (T6b, §6.2): rótulos dos tipos e motivos novos', () => {
  it('"Mensagem de aniversário" e "Pedido de consulta não confirmado"; os motivos sem_autorizacao e consulta_nao_aceita', () => {
    expect([ROTULO_TIPO.aniversario, ROTULO_TIPO.pedido_nao_confirmado]).toEqual(['Mensagem de aniversário', 'Pedido de consulta não confirmado']);
    expect(situacaoDaNotificacao({ ...base, status: 'ignorada', motivoIgnorada: 'consulta_nao_aceita' }, SP)).toBe('Não enviado: pedido de consulta ainda não aceito');
    expect(situacaoDaNotificacao({ ...base, status: 'ignorada', motivoIgnorada: 'sem_autorizacao' }, SP)).toBe('Não enviado: sem autorização de mensagem de aniversário');
  });
});
