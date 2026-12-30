import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { planoEfetivo } from '@/modules/planos/recursos';

/**
 * E2-05 (Task 6, rev.): a lista fechada de cada arquivo de `src/` (fora de testes) que decide pelo status do consultório —
 * chama `tenantIsActive`/`getTenantStatus`, lê o status direto ou já usa o acesso — com a decisão diante do "só exportar". Arquivo novo na
 * busca ou sem decisão quebra este teste; o motivo fica escrito ao lado.
 *
 * - `acesso`: decide por `acessoDoConsultorio`/`getAcessoDoConsultorio`/`tenantEmUso` (o uso fecha para todos, spec §6).
 * - `status`: fica no `tenants.status` de propósito (o motivo diz por quê).
 * - `misto`: as duas coisas, cada uma num ponto (o motivo diz qual).
 * - `sessao`: só é alcançado por uma sessão (nutri, recepção, paciente) ou por um fluxo que já recusa antes; o status ali é
 *   defesa da suspensão.
 * - `plano`: o recurso pago já é recusado em "só exportar" e encerrada (`planoEfetivo` nulo, conferido abaixo).
 * - `nao_e_do_tenant`: o `t.status` é de outra linha (a tarefa da IA), não do consultório.
 * - `definicao`: onde as funções do status e do acesso moram, ou o motor da assinatura.
 */
type Decisao = 'acesso' | 'status' | 'misto' | 'sessao' | 'plano' | 'nao_e_do_tenant' | 'definicao';

const DECISOES: Record<string, { decisao: Decisao; motivo: string }> = {
  // sessões e login
  'src/lib/auth.ts': { decisao: 'acesso', motivo: 'sessão nova: fechado recusa todos; "só exportar" recusa quem não é a nutricionista (CONTA_SUSPENSA)' },
  'src/lib/session.ts': { decisao: 'acesso', motivo: 'requireUser: "só exportar" leva a nutricionista à exportação completa' },
  'src/lib/api-auth.ts': { decisao: 'acesso', motivo: 'rotas de API: 403 com MSG_ASSINATURA.soExportarApi fora da exportação' },
  'src/lib/paciente-session.ts': { decisao: 'acesso', motivo: 'portal: defesa depois da escolha de vínculo' },
  'src/modules/portal/vinculos.ts': { decisao: 'acesso', motivo: 'tenantStatus = ativa só com o acesso aberto (portal e escolha de vínculo recusam)' },
  'src/lib/password-links.ts': { decisao: 'status', motivo: 'a nutricionista em "só exportar" precisa redefinir a senha para entrar na exportação' },
  // jobs que agem por conta própria para o paciente ou a equipe
  'src/modules/conteudo/lamina-job.ts': { decisao: 'acesso', motivo: 'job da lâmina com a marca: o uso fecha para todos' },
  'src/modules/plano-alimentar/plano-pdf-job.ts': { decisao: 'acesso', motivo: 'PDF do plano alimentar gerado pelo worker' },
  'src/modules/documentos/documento-pdf-job.ts': { decisao: 'acesso', motivo: 'PDF do documento assinado gerado pelo worker' },
  'src/modules/documentos/digitalizada-job.tsx': { decisao: 'acesso', motivo: 'como documento-pdf-job: não assina nem publica a verificação fora de uso' },
  'src/modules/formularios/formulario-pdf-job.ts': { decisao: 'acesso', motivo: 'PDF do formulário gerado pelo worker' },
  'src/modules/pacientes/relatorio-composicao-job.ts': { decisao: 'acesso', motivo: 'relatório de composição corporal gerado pelo worker' },
  'src/modules/google-agenda/sincronizar.ts': { decisao: 'acesso', motivo: 'varredura do Google Agenda: não enfileira consultório fora de uso' },
  'src/modules/lembretes/envio.ts': { decisao: 'acesso', motivo: 'lembretes de rotina ao paciente (push): nada sai fora de uso, relido sob a trava' },
  'src/modules/nps/envio-job.ts': { decisao: 'acesso', motivo: 'pesquisa NPS ao paciente' },
  'src/modules/questionarios/automatico-job.ts': { decisao: 'acesso', motivo: 'questionário automático ao paciente (o plano também recusa, mas o acesso é a regra)' },
  'src/modules/notificacoes/whatsapp/webhook.ts': { decisao: 'acesso', motivo: 'resposta do paciente pelo WhatsApp (confirmar, remarcar), como o link da consulta' },
  'src/modules/notificacoes/enviar.ts': {
    decisao: 'misto',
    motivo: 'suspensa: ignora os pendentes ("tenant_suspenso", RN-15); fora de uso: não envia e o pendente fica pendente, para o pagamento reabrir',
  },
  'src/modules/notificacoes/agendar.ts': {
    decisao: 'status',
    motivo: 'ignorarPendentesDoTenant e reagendarTenantReativado são a saída e a volta da suspensão; o "só exportar" segura em enviar.ts sem ignorar',
  },
  'src/worker/index.ts': {
    decisao: 'misto',
    motivo: 'e-mail no status (os avisos do ciclo e do DPA saem em só exportar e encerrada, Global Constraints); handler google-agenda no acesso',
  },
  'src/modules/pacientes/exportacao-job.ts': { decisao: 'status', motivo: 'exportação do titular pedida antes (LGPD): termina mesmo com o consultório fora de uso' },
  // E3-04 (Task 6): a renovação e a conciliação da cobrança (worker)
  'src/modules/cobranca/renovacao.ts': { decisao: 'status', motivo: 'só o status: a cobrança e a conciliação continuam em só exportar e encerrada, para o pagamento reabrir a conta' },
  'src/modules/cobranca/conciliacao.ts': { decisao: 'status', motivo: 'só o status: a cobrança e a conciliação continuam em só exportar e encerrada, para o pagamento reabrir a conta' },
  // fluxos de paciente e públicos que leem o status direto
  'src/modules/documentos/link-documento.ts': { decisao: 'acesso', motivo: 'link do documento pelo e-mail (paciente sem login)' },
  'src/modules/questionarios/paciente.ts': { decisao: 'acesso', motivo: 'questionário do paciente, no app e pelo link (RN-527)' },
  'src/modules/agenda/acoes-link.ts': { decisao: 'acesso', motivo: 'link da consulta pelo e-mail (paciente sem login)' },
  'src/modules/agenda/agendamento-publico.ts': { decisao: 'acesso', motivo: 'página pública /n/[slug] e o POST direto (código, confirmação, outro horário)' },
  'src/modules/agenda/agendamento-paciente.ts': { decisao: 'sessao', motivo: 'portal: a escolha de vínculo já recusa o consultório fora de uso' },
  'src/modules/agenda/cancelamento.ts': { decisao: 'sessao', motivo: 'portal (escolha de vínculo) e link da consulta (acoes-link) já recusam antes' },
  'src/modules/site/publico.ts': { decisao: 'plano', motivo: 'podeUsar(site_profissional) já é falso em só exportar e encerrada' },
  // painel da nutricionista (a sessão já recusa fora das rotas da exportação)
  'src/modules/ia/ativacao.ts': { decisao: 'sessao', motivo: 'ativação da IA pela nutricionista no painel' },
  'src/modules/ia/tarefas.ts': { decisao: 'sessao', motivo: 'pedido de tarefa da IA pela nutricionista (o t.status da tarefa é outra coisa)' },
  'src/modules/ia/modelos-sugeridos.ts': { decisao: 'sessao', motivo: 'pedido de modelos sugeridos pela nutricionista' },
  'src/modules/plataforma/equipe.ts': { decisao: 'sessao', motivo: 'convite da recepção pela nutricionista (o plano também recusa)' },
  // admin
  'src/modules/plataforma/contas.ts': { decisao: 'status', motivo: 'ações do admin: a suspensão manual (RN-15) é dela; a assinatura não trava o admin' },
  'src/modules/plataforma/cobranca.ts': { decisao: 'status', motivo: 'ação da admin (ligar a cobrança): a conta suspensa manualmente (RN-15) não entra em teste e aparece na prévia como suspensa (Decisão 3)' },
  // o t.status é da tarefa da IA, não do consultório
  'src/modules/ia/bioimpedancia/conferencia.ts': { decisao: 'nao_e_do_tenant', motivo: 't.status da tarefa' },
  'src/modules/ia/bioimpedancia/job.ts': { decisao: 'nao_e_do_tenant', motivo: 't.status da tarefa' },
  'src/modules/ia/cancelar.ts': { decisao: 'nao_e_do_tenant', motivo: 't.status da tarefa' },
  'src/modules/ia/leitura-job.ts': { decisao: 'nao_e_do_tenant', motivo: 't.status da tarefa' },
  'src/modules/ia/rascunho-job.ts': { decisao: 'nao_e_do_tenant', motivo: 't.status da tarefa' },
  'src/modules/ia/resumo-job.ts': { decisao: 'nao_e_do_tenant', motivo: 't.status da tarefa' },
  // definições
  'src/modules/assinatura/acesso.ts': { decisao: 'definicao', motivo: 'acessoDoConsultorio e as rotas do "só exportar"' },
  'src/modules/plataforma/tenant-status.ts': { decisao: 'definicao', motivo: 'tenantIsActive, getTenantStatus, getAcessoDoConsultorio e tenantEmUso' },
  'src/modules/assinatura/motor.ts': { decisao: 'definicao', motivo: 'o motor pula a conta suspensa (Decisão 7) e decide pela assinatura' },
  // E2-06: a exportação completa do consultório (aberto e "só exportar" pedem e baixam; fechado não)
  'src/modules/assinatura/exportacao-completa.ts': { decisao: 'acesso', motivo: 'pedido e download recusados com o acesso fechado' },
  'src/modules/assinatura/exportacao-completa-job.ts': { decisao: 'acesso', motivo: 'a geração com o acesso fechado vira "falhou", sem e-mail' },
  'src/app/conta/exportacao-completa/page.tsx': { decisao: 'acesso', motivo: 'o aviso do "só exportar" e o "Voltar ao painel" só com o acesso aberto' },
  // E3-03: a tela de pagamento (aberto e "só exportar" pagam; a sessão já recusa o fechado)
  'src/app/conta/pagamento/page.tsx': { decisao: 'acesso', motivo: 'o "Voltar ao painel" só com o acesso aberto' },
};

const LE_STATUS = [
  /\btenantIsActive\b/,
  /\bgetTenantStatus\b/,
  /status: tenants\.status\b/,
  /tenant\.status (!|=)== 'ativa'/,
];
/** `t.status` só conta em arquivo que lê `tenants` (consulta ou busca da linha). */
const T_STATUS = /\bt\.status\b/;
const LE_TENANTS = /\.(from|innerJoin|leftJoin)\(tenants\b|\bbuscarTenant(PorSlug)?\(/;
const USA_ACESSO = /\b(acessoDoConsultorio|getAcessoDoConsultorio|tenantEmUso)\(|= tenantEmUso\b/;

function arquivosDeSrc(): string[] {
  return (readdirSync('src', { recursive: true }) as string[])
    .map((f) => join('src', f).split('\\').join('/'))
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f));
}

function encontrados(): string[] {
  return arquivosDeSrc()
    .filter((f) => {
      const texto = readFileSync(f, 'utf8');
      return LE_STATUS.some((r) => r.test(texto)) || (T_STATUS.test(texto) && LE_TENANTS.test(texto)) || USA_ACESSO.test(texto);
    })
    .sort();
}

describe('guarda do acesso do consultório (E2-05)', () => {
  it('a lista confere com a busca: nenhum arquivo novo sem decisão, nenhuma decisão de arquivo que saiu', () => {
    expect(encontrados()).toEqual(Object.keys(DECISOES).sort());
  });

  it('cada decisão tem motivo, e quem decide pelo acesso usa a função do acesso', () => {
    for (const [arquivo, { decisao, motivo }] of Object.entries(DECISOES)) {
      expect(motivo.length, arquivo).toBeGreaterThan(5);
      const texto = readFileSync(arquivo, 'utf8');
      if (decisao === 'acesso' || decisao === 'misto') expect(USA_ACESSO.test(texto), `${arquivo} usa o acesso`).toBe(true);
      if (decisao === 'status') expect(USA_ACESSO.test(texto), `${arquivo} fica no status`).toBe(false);
    }
  });

  it('o e-mail continua decidindo pelo status (Global Constraints): o worker passa tenantIsActive ao job de e-mail', () => {
    const worker = readFileSync('src/worker/index.ts', 'utf8');
    expect(worker).toMatch(/tenantAtivo: \(tenantId\) => tenantIsActive\(getDb\(\), tenantId\)/);
    expect(readFileSync('src/email/job.ts', 'utf8')).not.toMatch(/acessoDoConsultorio|tenantEmUso|assinatura/);
  });

  it('"plano": o recurso pago não vale em só exportar nem em encerrada', () => {
    for (const assinaturaEstado of ['so_exportar', 'encerrada']) expect(planoEfetivo({ plano: 'completo', assinaturaEstado }), assinaturaEstado).toBeNull();
  });
});
