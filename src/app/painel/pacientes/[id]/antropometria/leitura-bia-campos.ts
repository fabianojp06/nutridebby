import { casasDecimais, formatarDecimal } from '@/lib/numero';
import { CAMPOS_BIA, MSG_ANTROPO, type CampoLidoPelaIa } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (T8, RN-649, RN-670): o que liga um id de `CAMPOS_LIDOS_PELA_IA` ao campo do formulário da avaliação — o `name`
 * do campo (`pesoKg`, `bia_<id>`), o rótulo e o texto com que o valor lido entra ("24,4"). Sem import de servidor (a tela e o
 * teste usam).
 */
export const nomeNoFormulario = (id: string): string => (id === 'peso_kg' ? 'pesoKg' : `bia_${id}`);
export const idDoNome = (nome: string): CampoLidoPelaIa | null => {
  if (nome === 'pesoKg') return 'peso_kg';
  const id = nome.startsWith('bia_') ? nome.slice(4) : '';
  return CAMPOS_BIA.some((c) => c.id === id && id !== 'jejum') ? (id as CampoLidoPelaIa) : null;
};
export const rotuloDoId = (id: string): string => (id === 'peso_kg' ? MSG_ANTROPO.colunas.peso : (CAMPOS_BIA.find((c) => c.id === id)?.rotulo ?? id));
/** O número lido, no texto do campo do formulário (vírgula decimal; o visceral e a idade sem casas inúteis). */
export const textoDoValor = (_id: string, valor: number): string => formatarDecimal(valor, casasDecimais(valor));
