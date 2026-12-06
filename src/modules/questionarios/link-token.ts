import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { encryptionKey } from '@/lib/crypto';
import { urlDoApp } from '@/lib/url-do-app';
import { normalizarEmailDoLink } from '@/modules/agenda/link-consulta';

/**
 * RN-527 (Plano 27): o link do questionário no e-mail, SEM ESTADO, no molde de `ia/autorizacao-token.ts`. Corpo: versão +
 * tenant + paciente + envio + emissão (segundos); MAC de 128 bits (HMAC-SHA256 truncado) com chave derivada própria
 * (HKDF de `ENCRYPTION_KEY`, `nutridebby:link-questionario:v1`) sobre o corpo e o **e-mail atual** do paciente — corrigido o
 * e-mail, o link morre. Sem código de 6 dígitos (QP-D6). Puro (sem banco): quem lê (`link.ts`, T4) carrega o paciente e o
 * envio no contexto dele e só então confere o MAC com o e-mail atual (`macDoLinkConfere`), antes de mostrar qualquer coisa.
 */
const VERSAO = 1;
const CORPO = 1 + 16 + 16 + 16 + 4; // 53 bytes
const TOKEN = CORPO + 16; // 69 bytes → 92 caracteres base64url, sem preenchimento
const FORMA = /^[A-Za-z0-9_-]{92}$/;

let chave: Buffer | undefined;
const chaveDoLink = () => (chave ??= Buffer.from(hkdfSync('sha256', encryptionKey(), Buffer.alloc(0), 'nutridebby:link-questionario:v1', 32)));
const uuidBytes = (u: string) => Buffer.from(u.replace(/-/g, ''), 'hex');
const bytesUuid = (b: Buffer) => {
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const mac = (corpo: Buffer, email: string) =>
  createHmac('sha256', chaveDoLink()).update(corpo).update(createHash('sha256').update(normalizarEmailDoLink(email), 'utf8').digest()).digest().subarray(0, 16);

function corpoDe(p: { tenantId: string; patientId: string; envioId: string; emitidoEmS: number }): Buffer {
  const corpo = Buffer.alloc(CORPO);
  corpo.writeUInt8(VERSAO, 0);
  uuidBytes(p.tenantId).copy(corpo, 1);
  uuidBytes(p.patientId).copy(corpo, 17);
  uuidBytes(p.envioId).copy(corpo, 33);
  corpo.writeUInt32BE(p.emitidoEmS, 49);
  return corpo;
}

export function assinarLink(p: { tenantId: string; patientId: string; envioId: string; email: string; emitidoEm: Date }): string {
  const corpo = corpoDe({ ...p, emitidoEmS: Math.floor(p.emitidoEm.getTime() / 1000) });
  return Buffer.concat([corpo, mac(corpo, p.email)]).toString('base64url');
}

export type LinkLido = { tenantId: string; patientId: string; envioId: string; emitidoEmS: number; mac: Buffer };

/**
 * Forma canônica (92 caracteres base64url que voltam iguais ao recodificar) e versão. Os ids devolvidos AINDA NÃO estão
 * autenticados: quem lê confere o MAC com o e-mail atual (`macDoLinkConfere`) antes de usar qualquer um deles.
 */
export function lerLink(token: string): LinkLido | null {
  if (typeof token !== 'string' || !FORMA.test(token)) return null;
  const b = Buffer.from(token, 'base64url');
  if (b.length !== TOKEN || b.toString('base64url') !== token || b.readUInt8(0) !== VERSAO) return null;
  return {
    tenantId: bytesUuid(b.subarray(1, 17)),
    patientId: bytesUuid(b.subarray(17, 33)),
    envioId: bytesUuid(b.subarray(33, 49)),
    emitidoEmS: b.readUInt32BE(49),
    mac: Buffer.from(b.subarray(CORPO)),
  };
}

/** O MAC do link com o e-mail ATUAL do paciente, em tempo constante (`timingSafeEqual`). E-mail vazio nunca confere. */
export function macDoLinkConfere(l: LinkLido, emailAtual: string | null | undefined): boolean {
  if (!emailAtual || !emailAtual.trim() || l.mac.length !== 16) return false;
  return timingSafeEqual(mac(corpoDe(l), emailAtual), l.mac);
}

/** RN-527: a página do link fica fora do `/p` (como `/documento/[token]` e `/autorizacao-ia/[token]`). */
export const urlDoLinkQuestionario = (appUrl: string, token: string) => urlDoApp(appUrl, `/questionario/${token}`);
