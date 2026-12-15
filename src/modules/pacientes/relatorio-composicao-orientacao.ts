/**
 * A "Orientação da nutricionista" (texto livre de saúde) NÃO vai no payload do job: o pg-boss não tem RLS, auditoria nem
 * anonimização. Ela fica num `stored_files` do paciente (RLS, cota, anonimização, rede de limpeza) e o job leva só o id.
 * Sem migration, o tipo `avaliacao_laudo` e o formato PDF são os únicos aceitos: o arquivo é um "PDF" de verdade só no
 * cabeçalho (`%PDF-`, que a detecção de tipo exige) seguido de uma marca e do texto em UTF-8. NUNCA é servido: nenhuma URL
 * assinada o aponta (o `output` do job leva só o id do PDF do relatório); o job o lê e apaga ao terminar.
 */
const CABECALHO = '%PDF-1.7\n%nd-orientacao\n';

export const empacotarOrientacao = (texto: string): Buffer => Buffer.from(CABECALHO + texto, 'utf8');

export function lerOrientacaoEmpacotada(conteudo: Buffer): string | null {
  const s = conteudo.toString('utf8');
  return s.startsWith(CABECALHO) ? s.slice(CABECALHO.length) : null;
}
