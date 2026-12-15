import { describe, expect, it } from 'vitest';
import { NOME_DA_AGENDA, ESCOPOS } from '@/modules/google-agenda/constantes';
import { DPA_PARAGRAFOS } from './dpa';
import { EMAIL_PRIVACIDADE } from './privacidade';
import { FRASE_USO_LIMITADO, OPERADORA_CNPJ, OPERADORA_NOME, POLITICA_DE_PRIVACIDADE, TERMOS_DE_USO, TEXTOS_PUBLICOS_DATA, TEXTOS_PUBLICOS_VERSAO } from './textos-publicos';
import { TERMO_PACIENTE_PARAGRAFOS } from '@/modules/pacientes/termo-paciente-textos';

const todo = (p: { introducao: readonly string[]; secoes: readonly { titulo: string; paragrafos: readonly string[] }[] }) =>
  [...p.introducao, ...p.secoes.flatMap((s) => [s.titulo, ...s.paragrafos])].join('\n');

describe('textos públicos: /privacidade e /termos', () => {
  const privacidade = todo(POLITICA_DE_PRIVACIDADE);
  const termos = todo(TERMOS_DE_USO);

  it('dizem quem é a operadora e o canal de privacidade, como o termo do paciente e o DPA', () => {
    for (const t of [privacidade, termos]) {
      expect(t).toContain(OPERADORA_NOME);
      expect(t).toContain(OPERADORA_CNPJ);
      expect(t).toContain(EMAIL_PRIVACIDADE);
    }
    // a operadora e o CNPJ são os que os textos aceitos dentro do sistema já trazem
    expect(DPA_PARAGRAFOS.join('\n')).toContain(`${OPERADORA_NOME}, CNPJ ${OPERADORA_CNPJ}`);
    expect(TERMO_PACIENTE_PARAGRAFOS.join('\n')).toContain(`${OPERADORA_NOME}, CNPJ ${OPERADORA_CNPJ}`);
  });

  it('a seção do Google Agenda cita os três escopos pedidos, a agenda criada e a frase do Uso Limitado', () => {
    const secao = POLITICA_DE_PRIVACIDADE.secoes.find((s) => s.titulo.includes('Google Agenda'));
    expect(secao).toBeDefined();
    const texto = secao!.paragrafos.join('\n');
    for (const escopo of ESCOPOS) expect(texto, escopo).toContain(escopo);
    expect(texto).toContain(NOME_DA_AGENDA);
    expect(texto).toContain(FRASE_USO_LIMITADO);
    expect(FRASE_USO_LIMITADO).toContain('Limited Use');
    expect(FRASE_USO_LIMITADO).toContain('https://developers.google.com/terms/api-services-user-data-policy');
    // o que o Google quer ver dito: não vende, não repassa, não usa para publicidade nem para treinar IA, como encerrar
    expect(texto).toMatch(/não são vendidos/);
    expect(texto).toMatch(/treinar inteligência artificial/);
    expect(texto).toContain('Desconectar');
    expect(texto).toContain('https://myaccount.google.com/permissions');
  });

  it('a seção do Google não promete o que o código não faz: nenhum dado de saúde vai ao Google e o nome do paciente é opcional', () => {
    const texto = POLITICA_DE_PRIVACIDADE.secoes.find((s) => s.titulo.includes('Google Agenda'))!.paragrafos.join('\n');
    expect(texto).toContain('Nenhum dado de saúde é enviado');
    expect(texto).toContain('por padrão, não vai');
  });

  it('a lista de empresas é a do termo do paciente e a do DPA', () => {
    const doTermo = TERMO_PACIENTE_PARAGRAFOS.join('\n');
    const doDpa = DPA_PARAGRAFOS.join('\n');
    for (const empresa of ['Hostinger', 'Resend', 'Cloudflare', 'Backblaze']) {
      expect(privacidade, empresa).toContain(empresa);
      expect(doTermo, empresa).toContain(empresa);
      expect(doDpa, empresa).toContain(empresa);
    }
  });

  it('os prazos repetidos são os do termo do paciente: 400 dias de registro, 20 anos de bloqueio, 15 dias de resposta', () => {
    const doTermo = TERMO_PACIENTE_PARAGRAFOS.join('\n');
    for (const trecho of ['400 dias', '20 anos', 'até 15 dias']) {
      expect(privacidade, trecho).toContain(trecho);
      expect(doTermo, trecho).toContain(trecho);
    }
  });

  it('nada de promessa a mais: sem prazo de disponibilidade, sem valor, sem limite de indenização', () => {
    expect(termos).not.toMatch(/\d+\s*%/);
    expect(termos).not.toMatch(/R\$/);
    expect(termos.toLowerCase()).not.toContain('indenização');
    expect(termos.toLowerCase()).not.toContain('garantimos');
  });

  it('as duas páginas têm a versão e a data, e o título é único por seção', () => {
    for (const p of [POLITICA_DE_PRIVACIDADE, TERMOS_DE_USO]) {
      expect(p.versao).toBe(TEXTOS_PUBLICOS_VERSAO);
      expect(p.data).toBe(TEXTOS_PUBLICOS_DATA);
      const titulos = p.secoes.map((s) => s.titulo);
      expect(new Set(titulos).size).toBe(titulos.length);
      expect(todo(p)).toContain(`Versão ${TEXTOS_PUBLICOS_VERSAO}, de ${TEXTOS_PUBLICOS_DATA.split('-').reverse().join('/')}.`);
    }
  });
});
