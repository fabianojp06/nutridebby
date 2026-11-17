import { formatarDecimal } from '@/lib/numero';
import { MSG_ANTROPO, type MetodoComposicao } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21 (T5): o texto das medidas na lista e no detalhe — peso com 2 casas e altura com 1 (como são gravados), com
 * "(estimado)" quando a medida foi estimada (RN-340), e o método do %G (RN-338: o método chega pelo helper).
 */
const SEM_VALOR = '—';
const comMarca = (texto: string, estimado: boolean) => (estimado ? `${texto} ${MSG_ANTROPO.estimado}` : texto);

export const pesoNaTela = (a: { pesoKg: number; pesoEstimado: boolean }) => comMarca(`${formatarDecimal(a.pesoKg, 2)} kg`, a.pesoEstimado);
export const alturaNaTela = (a: { alturaCm: number; alturaEstimada: boolean }) => comMarca(`${formatarDecimal(a.alturaCm, 1)} cm`, a.alturaEstimada);
export const decimalOuTraco = (v: number | null | undefined, casas: number) => (typeof v === 'number' ? formatarDecimal(v, casas) : SEM_VALOR);
export const metodoNaTela = (m: MetodoComposicao) => (m === 'nenhum' ? SEM_VALOR : MSG_ANTROPO.metodos[m]);

const MB = 1024 * 1024;
/** Plano 21 (T6, §6.2): o tamanho de uma foto ou anexo em MB com 1 casa ("1,2"); um arquivo pequeno aparece como 0,1. */
export const mbNaTela = (bytes: number) => formatarDecimal(bytes > 0 ? Math.max(0.1, Math.round((bytes / MB) * 10) / 10) : 0, 1);
