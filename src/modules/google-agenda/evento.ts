import { createHash } from 'node:crypto';
import { urlDoApp } from '@/lib/url-do-app';
import type { StatusConsulta } from '@/modules/agenda/consultas';
import { MSG_GOOGLE } from './constantes';

/**
 * Plano 29 (RN-614, RN-615, RN-617, CS-600): o corpo do evento que vai ao Google, montado por LISTA FECHADA de chaves — nada
 * de `link_sala`, `link_online`, contato, motivo, observação, valor nem dado clínico. O nome do paciente só entra com a opção
 * ligada (e nunca no pedido `solicitada` nem no bloqueio). Módulo puro: sem banco e sem rede.
 */

/** Status que vão ao Google (RN-613, TN-D73): tudo menos `cancelada`. Com o Plano 23, inclui `solicitada`. */
export type StatusNoGoogle = Exclude<StatusConsulta, 'cancelada'>;

export type OrigemDoEvento =
  | {
      tipo: 'consulta';
      id: string;
      inicio: Date;
      fim: Date;
      modalidade: 'presencial' | 'online';
      status: StatusNoGoogle;
      local: { nome: string; endereco: string | null } | null;
      nomeDoPaciente: string | null;
    }
  | { tipo: 'bloqueio'; id: string; inicio: Date; fim: Date };

export type CorpoDoEvento = {
  id: string;
  summary: string;
  description: string;
  location?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  status: 'confirmed' | 'tentative';
  transparency: 'opaque';
  extendedProperties: { private: { nd: string } };
};

/** `nd` + `c`/`b` + o uuid sem hífens: só 0-9 e a-f, dentro de base32hex (0-9a-v) que a API aceita como id (RN-617). */
export function idDoEvento(o: { tipo: 'consulta' | 'bloqueio'; id: string }): string {
  return `nd${o.tipo === 'consulta' ? 'c' : 'b'}${o.id.replaceAll('-', '').toLowerCase()}`;
}

const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/** "Carla Souza" → "Carla S."; uma palavra só → ela mesma; partículas ("da", "de") não valem como sobrenome. */
export function primeiroNomeEInicial(nomeDeRegistro: string): string {
  const partes = nomeDeRegistro.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  const primeiro = partes[0]!;
  if (partes.length === 1) return primeiro;
  const sobrenome = [...partes.slice(1)].reverse().find((p) => !PARTICULAS.has(p.toLowerCase()));
  if (!sobrenome) return primeiro;
  return `${primeiro} ${[...sobrenome][0]!.toLocaleUpperCase('pt-BR')}.`;
}

/** Instante → "2026-12-05T14:00:00-03:00" no fuso do consultório. */
function comDeslocamento(d: Date, fuso: string): string {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const comoUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  const minutos = Math.round((comoUtc - Math.floor(d.getTime() / 1000) * 1000) / 60_000);
  const sinal = minutos < 0 ? '-' : '+';
  const abs = Math.abs(minutos);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${sinal}${hh}:${mm}`;
}

/** O título por status: `switch` exaustivo (TN-D73) — um status novo no tipo quebra o typecheck aqui. */
function tituloDoTipo(status: StatusNoGoogle, modalidade: 'presencial' | 'online'): string {
  switch (status) {
    case 'solicitada':
      return MSG_GOOGLE.evento.pedido;
    case 'agendada':
    case 'confirmada':
    case 'realizada':
    case 'faltou':
      return modalidade === 'online' ? MSG_GOOGLE.evento.online : MSG_GOOGLE.evento.consulta;
    default: {
      const _exaustivo: never = status;
      return _exaustivo;
    }
  }
}

export function montarEvento(
  o: OrigemDoEvento,
  c: { fuso: string; appUrl: string; enderecoDoPerfil: string | null; comNome: boolean },
): CorpoDoEvento {
  const base = {
    id: idDoEvento(o),
    start: { dateTime: comDeslocamento(o.inicio, c.fuso), timeZone: c.fuso },
    end: { dateTime: comDeslocamento(o.fim, c.fuso), timeZone: c.fuso },
    transparency: 'opaque' as const,
  };
  if (o.tipo === 'bloqueio') {
    return { ...base, summary: MSG_GOOGLE.evento.bloqueio, description: '', status: 'confirmed', extendedProperties: { private: { nd: `b:${o.id}` } } };
  }
  const partes = [tituloDoTipo(o.status, o.modalidade)];
  // RN-615: o nome só com a opção ligada e nunca no pedido (quem só pediu horário ainda não é paciente acompanhado)
  const nome = c.comNome && o.status !== 'solicitada' && o.nomeDoPaciente ? primeiroNomeEInicial(o.nomeDoPaciente) : '';
  if (nome) partes.push(nome);
  if (o.local) partes.push(o.local.nome);
  const endereco = o.modalidade === 'presencial' ? (o.local?.endereco ?? c.enderecoDoPerfil) : null;
  return {
    ...base,
    summary: partes.join(' · '),
    description: `Abra no NutriDebby: ${urlDoApp(c.appUrl, `/painel/agenda/consultas/${o.id}`)}`,
    ...(endereco ? { location: endereco } : {}),
    status: o.status === 'solicitada' ? 'tentative' : 'confirmed',
    extendedProperties: { private: { nd: `c:${o.id}` } },
  };
}

/** O que mudou, em uma chave curta: o hash do corpo inteiro (a ordem das chaves é a de `montarEvento`). */
export function hashDoEvento(c: CorpoDoEvento): string {
  return createHash('sha256').update(JSON.stringify(c), 'utf8').digest('base64url');
}

/** `true` se o corpo leva o nome do paciente (decide o `com_nome` da linha e o `exportar` da RN-632). */
export const corpoLevaNome = (o: OrigemDoEvento, comNome: boolean): boolean => o.tipo === 'consulta' && comNome && o.status !== 'solicitada' && !!o.nomeDoPaciente;
