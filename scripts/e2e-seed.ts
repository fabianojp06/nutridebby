import { randomUUID } from 'node:crypto';
import { symmetricEncrypt } from 'better-auth/crypto';
import { and, eq, inArray, isNotNull, isNull, like, notInArray, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { closeDb, getDb } from '@/db/client';
import {
  account,
  anthropometry,
  appointments,
  consents,
  contents,
  examesCatalogo,
  equipeMembros,
  examesModelosSolicitacao,
  finCategorias,
  finConfiguracoes,
  formulariosImpressao,
  iaNutriConsentimentos,
  iaNutriMensagens,
  iaNutriParticipacoes,
  iaAutorizacoes,
  lembretesRotina,
  locaisAtendimento,
  mealPlans,
  notas,
  opinioes,
  patientCadastro,
  patientTagLinks,
  patientTags,
  patients,
  rateLimit,
  tarefas,
  siteProfissional,
  tenants,
  twoFactor,
  user,
  exams,
  prescricaoItensSalvos,
  prescricaoModelos,
} from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getEnv } from '@/env';
import { stopBoss } from '@/jobs/boss';
import { hashPassword } from '@/lib/password.server';
// Plano 26 (T7): o convite da recepção do primeiro acesso, criado pelo módulo da Equipe
import { convidarRecepcao } from '@/modules/plataforma/equipe';
import { SIGILO_EQUIPE_TERMO } from '@/modules/plataforma/textos-versionados';
import { chaveDoLimite, liberarLimite } from '@/modules/agenda/limite-ip';
import { idTaco } from '@/modules/alimentos/taco';
import { GUIAS } from '@/modules/ajuda/conteudo';
import { criarConteudo, publicarConteudo } from '@/modules/conteudo/conteudos';
import { CATEGORIAS_INICIAIS } from '@/modules/financeiro/constantes';
import { chaveAtual, marcaNaTransacao, modeloDoFormulario } from '@/modules/formularios/formularios';
import { configIA } from '@/modules/ia/modo';
import { LIMITE_DIA, RETENCAO_DIAS } from '@/modules/ia/nutri-paciente/constantes';
import { consentimentoVigente, ultimoEvento } from '@/modules/ia/nutri-paciente/estado';
import { AUTORIZACAO_IA_USOS, AUTORIZACAO_IA_USOS_1_2, AUTORIZACAO_IA_VERSAO, IA_ADITIVO_VERSAO, IA_BIA_ADITIVO_VERSAO, IA_NUTRI_TERMO_VERSAO } from '@/modules/ia/textos-legais';
import { ligarConteudo, ligarLista } from '@/modules/plano-alimentar/ligados';
import { listarListas, salvarLista } from '@/modules/plano-alimentar/listas';
import { publicarPlano } from '@/modules/plano-alimentar/publicacao';
import { criarRascunho, salvarRascunho } from '@/modules/plano-alimentar/rascunho';
import { salvarModelo } from '@/modules/pacientes/anamnese';
import { cpfValido } from '@/modules/pacientes/cpf';
import { TERMO_PACIENTE } from '@/modules/pacientes/termo-paciente';
import { DPA_VERSAO } from '@/modules/plataforma/dpa';
import { TERMO_FITOTERAPIA } from '@/modules/documentos/perfil-profissional';
import { validarItem, validarItensDoModelo } from '@/modules/documentos/prescricao';
import { AUTORIZACAO_OPINIAO_VERSAO } from '@/modules/site/constantes';
import { removerFotoDoSite } from '@/modules/site/foto';
import { aprovar, carregarBiblioteca, planoFicticioA, planoFicticioB } from '../test/biblioteca';

export const E2E_ADMIN = { email: 'admin-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_NUTRI = { email: 'nutri-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_RECUPERA = { email: 'recupera-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_MULTI = { email: 'multi-e2e@nutridebby.test', password: 'Multi2026segura' };
export const E2E_MANUAL = { email: 'manual-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_ADMIN_PLATAFORMA = { email: 'admin-plataforma-e2e@nutridebby.test', password: 'Nutri2026segura' };
/**
 * Plano 10A (T16): assinar exige 2FA (RN-145). Conta só do fluxo de documentos, no mesmo consultório, com o 2FA já ativo:
 * ativá-lo na `E2E_NUTRI` compartilhada mandaria todo login dela para o desafio e quebraria as outras specs. `totp` é o
 * segredo como o Better Auth guarda (texto puro, a chave do HMAC em UTF-8; a URI do app leva o base32 dele): fixo e
 * fictício, só do E2E. As specs copiam a credencial (importar este arquivo roda o seed).
 */
export const E2E_DOCS = { email: 'docs-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' };
/**
 * Plano 15 (T13): as duas pacientes da IA Nutri do paciente (ia-nutri-paciente.spec e o preparo do axe do painel,
 * e2e/painel.ts `IA_NUTRI_2`). O nome da segunda não contém o da primeira (a linha da fila é achada pelo nome). As specs
 * copiam a credencial (importar este arquivo roda o seed).
 */
export const E2E_IA_NUTRI_1 = { email: 'ia-nutri-1-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente IA Nutri Um' };
export const E2E_IA_NUTRI_2 = { email: 'ia-nutri-2-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente IA Nutri Dois' };
/**
 * Plano 19 (T11): a paciente do plano por dia da semana — com conta e o termo aceito, e um plano publicado em texto livre
 * com "Almoço" de segunda a sexta e "Almoço" de sábado e domingo, a lista de substituição "Trocas do dia a dia (seed
 * E2E)" e a orientação "Como montar o prato (seed E2E)" (fora da audiência dela) ligadas. Publicado uma vez (o banco do
 * E2E persiste); os planos das outras pacientes fixas não mudam. O acessibilidade.spec audita /p/plano com ela (dois
 * perfis de dia, a lista inline e o conteúdo ligado; o texto da nutricionista com um link longo a 320 px).
 */
export const E2E_PLANO_DIAS = { email: 'plano-dias-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente Plano por Dia' };
/** Plano 19: o link longo (sem espaço, maior que 320 px) do texto livre e da orientação da lista da E2E_PLANO_DIAS. */
export const LINK_LONGO_PLANO_DIAS = 'https://exemplo.com.br/receitas/marmita-da-semana-com-legumes-assados-e-graos-integrais-variados';
/**
 * Plano 20 (spec §9.5, revisão do plano §18): o primeiro acesso do Financeiro repetível no banco de dev reaproveitado. A linha
 * de fin_configuracoes não se apaga (DELETE/TRUNCATE revogados), então cada execução cria dois consultórios NOVOS, sem
 * Financeiro, e aponta para eles estas contas: `E2E_FIN_NOVO` (o financeiro.spec configura) e `E2E_FIN_AXE` (o axe do estado
 * "não configurado", que nunca configura). Os consultórios das execuções anteriores ficam no banco (sem conta).
 */
export const E2E_FIN_NOVO = { email: 'fin-novo-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_FIN_AXE = { email: 'fin-axe-e2e@nutridebby.test', password: 'Nutri2026segura' };
/**
 * SUS-125 (re-revisão): a nutricionista da parte "base" do axe do painel (e2e/acessibilidade-painel-base.spec.ts), no
 * consultório do E2E. O tema é da conta (D17): com a `E2E_NUTRI`, que o acessibilidade-painel.spec usa ao mesmo tempo, as
 * duas partes regravariam o tema uma da outra a cada tela. A spec copia a credencial (importar este arquivo roda o seed).
 */
export const E2E_NUTRI_BASE_AXE = { email: 'nutri-base-axe-e2e@nutridebby.test', password: 'Nutri2026segura' };
/**
 * Plano 18 (T12a): as duas pacientes do cadastro complementar (cadastro.spec e o axe do Início, do Perfil e do "No app" no
 * acessibilidade-painel.spec). A COMPLETA tem conta (o "No app" só conta com o acesso ativo), o cadastro inteiro com nome
 * social, o CPF fixo (o "CPF repetido" do cadastro.spec; válido pelo dígito verificador, fictício) e uma avaliação (o selo
 * "No app" do Início). A INCOMPLETA, sem conta, tem o cadastro sem estado civil e sem endereço (a nota "Cadastro incompleto:
 * faltam estado civil e endereço."). Os nomes não contêm o de outra paciente do seed. As specs copiam os dados (importar
 * este arquivo roda o seed).
 */
export const E2E_CADASTRO_COMPLETO = {
  email: 'cadastro-completo-e2e@nutridebby.test',
  password: 'Nutri2026segura',
  nome: 'João Cadastro Semente',
  nomeSocial: 'Joana Cadastro Semente',
  cpf: '18018018006',
};
export const E2E_CADASTRO_INCOMPLETO = { email: 'cadastro-incompleto-e2e@nutridebby.test', nome: 'Iris Cadastro Incompleto' };
/**
 * Plano 28 (SP-D72, T4c): o consultório `e2e-site` (/n/e2e-site), com a nutricionista `E2E_SITE`, o site publicado mostrando
 * opiniões e um paciente com conta por estado do portal da spec §7.4 (/p/opiniao): `formulario` (elegível, sem opinião),
 * `publicada` (opinião publicada, sem resposta), `respondida` (publicada e com resposta) e os três não elegíveis
 * (`semAtendimento`, `menor` — 16 anos —, `semNascimento`). Mais cinco pacientes com opinião (`E2E_SITE_MEDIA`, sem login),
 * para a média do site aparecer (5 notas ou mais, RN-582). O estado "opiniões não abertas" usa um paciente do
 * `e2e-consultorio`, que fica sem site. As specs copiam as credenciais (importar este arquivo roda o seed).
 */
export const E2E_SITE = { email: 'site-e2e@nutridebby.test', password: 'Nutri2026segura' };
const pacienteDoSite = (chave: string, nome: string) => ({ email: `site-${chave}-e2e@nutridebby.test`, password: 'Nutri2026segura', nome });
export const E2E_SITE_PACIENTES = {
  formulario: pacienteDoSite('formulario', 'Paciente Site Formulário'),
  publicada: pacienteDoSite('publicada', 'Paciente Site Publicada'),
  respondida: pacienteDoSite('respondida', 'Paciente Site Respondida'),
  semAtendimento: pacienteDoSite('sem-atendimento', 'Paciente Site Sem Atendimento'),
  menor: pacienteDoSite('menor', 'Paciente Site Menor'),
  semNascimento: pacienteDoSite('sem-nascimento', 'Paciente Site Sem Nascimento'),
} as const;
/**
 * Plano 28 (T9c): um segundo consultório de site, `e2e-site-portal` (/n/e2e-site-portal), só para o fluxo do paciente novo que
 * opina, tem a opinião publicada, altera, retira a autorização e apaga (e2e/site-opinioes-portal.spec.ts). Fica à parte do
 * `e2e-site` porque a publicação da opinião aparece no site público, e as contagens das outras specs (duas opiniões no site,
 * "5 de 5") rodam em paralelo com ele. Um só paciente (elegível, sem opinião) e a nutricionista que publica.
 */
export const E2E_SITE_PORTAL = {
  slug: 'e2e-site-portal',
  nomeProfissional: 'Nutri Portal E2E da Silva',
  nutri: { email: 'site-portal-nutri-e2e@nutridebby.test', password: 'Nutri2026segura' },
  paciente: pacienteDoSite('portal', 'Paciente Portal Opinião'),
};
export const E2E_SITE_MEDIA = [1, 2, 3, 4, 5].map((n) => pacienteDoSite(`media-${n}`, `Paciente Site Média ${n}`));

/**
 * Biblioteca NutriDeby (BB-13): contas só do e2e/biblioteca.spec.ts. A nutricionista fica no consultório do E2E, com o tema em
 * "Igual ao aparelho" que ninguém troca (o axe da spec alterna claro e escuro pelo aparelho); o admin já vem com o 2FA ativo (o
 * segredo da E2E_DOCS), para a spec rodar de novo sem passar pela ativação. As specs copiam as credenciais.
 */
export const E2E_NUTRI_BIBLIOTECA = { email: 'nutri-biblioteca-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_ADMIN_BIBLIOTECA = { email: 'admin-biblioteca-e2e@nutridebby.test', password: 'Nutri2026segura' };

const db = getDb();

// Consultório das nutricionistas do E2E, já com o DPA aceito (US-002) e a página pública /n/e2e-consultorio ligada (Plano 05)
const AGENDA_PUBLICA = { linkOnlinePadrao: 'https://meet.example.test/e2e', enderecoConsultorio: 'Rua E2E, 100', agendamentoPublicoAtivo: true };
// Plano 10A: documentos assinados liberados pelo admin (D20) e o perfil profissional completo (carimbo da receita)
const DOCUMENTOS = {
  documentosLiberados: true,
  crn: 'CRN-3 12345',
  nomeProfissional: 'Nutri E2E da Silva',
  contatoEmail: 'contato-e2e@nutridebby.test',
  contatoTelefoneE164: '+5511912345678',
  // Plano 22 (T12, CS-372): a habilitação em Fitoterapia autodeclarada (D6 do 10A), para o modelo de prescrição da semente
  // com o fitoterápico e a fórmula magistral fitoterápica passar pelas conferências de novo ao carregar (RN-392, RN-394)
  fitoterapiaRegistro: 'CRN-3 12345 (Fitoterapia)',
  fitoterapiaDeclaradaEm: new Date('2026-11-01T12:00:00Z'),
  fitoterapiaTermoVersao: TERMO_FITOTERAPIA.versao,
};
// Plano 11: a IA liberada pela admin e ativada com o aditivo no consultório do E2E (o CI roda com IA_PROVEDOR=sandbox).
// Plano 14A: o aditivo atual (IA_ADITIVO_VERSAO, 1.2 desde o Plano 15) e o perfil de DOCUMENTOS, que o texto da autorização cita.
// Plano 15 (T13): a IA Nutri do paciente ativada pela nutricionista (★ DO-1 = não: a linha de ia_nutri_pausa nasce não
// pausada e o seed não a toca). O consentimento cita a responsável (DOCUMENTOS: nome, CRN e contato).
const IA = { iaLiberada: true, iaAtivadaEm: new Date(), iaAditivoVersao: IA_ADITIVO_VERSAO, iaCotaMensalUsd: 15, iaNutriAtivadaEm: new Date() };
// Plano 12 (D18 = a): o recebimento de exames pelo app ligado no consultório do E2E (o axe passa por /p/exames com o formulário)
const EXAMES_APP = { examesPacienteAtivadoEm: new Date(), examesAvisoEm: null };
// Plano 23 (RN-420): a confirmação dos pedidos começa desligada a cada execução (a spec das solicitações liga e desliga)
const PEDIDOS = { agendaConfirmarPedidos: false };
const [consultorio] = await db
  .insert(tenants)
  .values({ slug: 'e2e-consultorio', nomeExibicao: 'Consultório E2E', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), ...AGENDA_PUBLICA, ...DOCUMENTOS, ...IA, ...EXAMES_APP, ...PEDIDOS })
  .onConflictDoUpdate({
    target: tenants.slug,
    set: { status: 'ativa', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), corPrimaria: null, logoPath: null, armazenamentoBytes: 0, ...AGENDA_PUBLICA, ...DOCUMENTOS, ...IA, ...EXAMES_APP, ...PEDIDOS },
  })
  .returning({ id: tenants.id });

// Plano 28 (SP-D72, T5): a foto do site sai por removerFotoDoSite (regra 9), na sessão `nutri`, antes de a linha do site ser
// apagada abaixo (a linha com foto não se apaga: gatilho site_profissional_sem_apagar_com_foto). O ator é um id avulso
// (`actorUserId` sem FK): a limpeza não depende de a nutricionista da
// execução anterior existir (revisão de banco da T5, M4). Sem linha ou sem foto, nada a remover.
await removerFotoDoSite({ tenantId: consultorio.id, role: 'nutri', actorUserId: randomUUID() }, { db });

// Plano 05: o consultório do E2E começa com a agenda vazia a cada execução (filhas antes das mães)
const AGENDA_E2E = ['whatsapp_conexoes', 'public_booking_requests', 'notifications', 'appointments', 'availability_blocks', 'availability_rules'];
await withTenant({ tenantId: consultorio.id, role: 'worker' }, async (tx) => {
  // Tarefa 15: atendimentos iniciados pela agenda apontam para a consulta (FK NO ACTION): soltar antes de apagar
  await tx.execute(sql`update consultations set appointment_id = null where appointment_id is not null`);
  // Plano 20 (spec §9.5): a cobrança aponta para a consulta (FK NO ACTION), fin_lancamentos não se apaga (DELETE revogado) e o
  // appointment_id é fixo. A consulta com lançamento fica, cancelada pelo sistema (o EXCLUDE ignora as canceladas e libera o
  // horário) e sem `remarcada_de` (a consulta de origem é apagada abaixo); as outras saem. Os lançamentos antigos ficam: o E2E
  // do Financeiro confere só os valores do paciente que ele cria.
  // Plano 27 (spec §13, rls I6): o envio de questionário da consulta também aponta para ela (FK NO ACTION, DELETE revogado e
  // appointment_id só muda em `enviado`): a consulta com envio fica, como a com lançamento.
  const comVinculo = sql`(exists (select 1 from fin_lancamentos f where f.tenant_id = appointments.tenant_id and f.appointment_id = appointments.id)
    or exists (select 1 from questionario_envios q where q.tenant_id = appointments.tenant_id and q.appointment_id = appointments.id))`;
  for (const t of AGENDA_E2E) {
    if (t !== 'appointments') {
      await tx.execute(sql`delete from ${sql.identifier(t)}`);
      continue;
    }
    await tx.execute(sql`update appointments set remarcada_de = null where remarcada_de is not null and ${comVinculo}`);
    await tx.execute(
      sql`update appointments set status = 'cancelada', cancelado_por = 'sistema', cancelada_em = now(), updated_at = now() where status <> 'cancelada' and ${comVinculo}`,
    );
    await tx.execute(sql`delete from appointments where not ${comVinculo}`);
  }
  // Plano 28 (SP-D72): /n/e2e-consultorio fica sem site (o agenda.spec da mesma rodada vê a página de agendamento de hoje).
  // A linha com foto não se apaga (gatilho site_profissional_sem_apagar_com_foto): a foto já saiu acima, por
  // removerFotoDoSite (regra 9).
  await tx.delete(siteProfissional).where(eq(siteProfissional.tenantId, consultorio.id));
  // Os pacientes ativos das execuções anteriores vão para "arquivado": a lista de pacientes da nova consulta tem teto
  // (LIMITE_LISTA, por nome) e, no banco de dev reaproveitado, o paciente criado agora ficava fora dela (portal.spec, agenda)
  await tx.execute(sql`update patients set status = 'arquivado', updated_at = now() where status = 'ativo'`);
  // Plano 12 (R-D5): o feed de diários lista primeiro os não vistos e corta em 50 (feedDeDiarios); no banco de dev
  // reaproveitado, os registros das execuções anteriores empurravam o recém-comentado ("Visto") para fora da lista
  // (portal.spec, US-043). Os antigos entram como vistos; o limite do feed não muda.
  await tx.execute(sql`update diary_entries set visto_pela_nutri_em = now() where visto_pela_nutri_em is null`);
}, db);
// Plano 23 (AG-D59): os três locais do consultório do E2E, achados pelo nome e reaproveitados — nunca apagados: as consultas com
// lançamento (Plano 20) ficam no banco e prendem o local pela FK NO ACTION. A cada execução voltam ao estado de partida (ativos,
// o "Consultório E2E" como principal, todos aceitando agendamento pelo paciente) e os locais que as specs criaram são
// arquivados. A agenda começa vazia (acima), sem consulta da semente: as specs do Plano 23 marcam nos próprios horários.
const LOCAIS_E2E = [
  { nome: 'Consultório E2E', tipo: 'presencial', endereco: AGENDA_PUBLICA.enderecoConsultorio, cidade: 'São Paulo', mostrarEndereco: true, linkSala: null, principal: true },
  { nome: 'Clínica Centro E2E', tipo: 'presencial', endereco: 'Avenida Central E2E, 500', cidade: 'Campinas', mostrarEndereco: true, linkSala: null, principal: false },
  { nome: 'Videoconferência E2E', tipo: 'online', endereco: null, cidade: null, mostrarEndereco: false, linkSala: AGENDA_PUBLICA.linkOnlinePadrao, principal: false },
];
await withTenant({ tenantId: consultorio.id, role: 'worker' }, async (tx) => {
  const agora = new Date();
  const nomes = LOCAIS_E2E.map((l) => l.nome);
  await tx
    .update(locaisAtendimento)
    .set({ principal: false, agendamentoOnline: false, arquivadoEm: agora, updatedAt: agora })
    .where(and(isNull(locaisAtendimento.arquivadoEm), notInArray(locaisAtendimento.nome, nomes)));
  await tx.update(locaisAtendimento).set({ principal: false, updatedAt: agora }).where(eq(locaisAtendimento.principal, true));
  for (const { tipo, ...l } of LOCAIS_E2E) {
    const [existente] = await tx
      .select({ id: locaisAtendimento.id })
      .from(locaisAtendimento)
      .where(eq(locaisAtendimento.nome, l.nome))
      .orderBy(sql`${locaisAtendimento.arquivadoEm} is null desc`, locaisAtendimento.createdAt)
      .limit(1);
    const estado = { ...l, agendamentoOnline: true, arquivadoEm: null, updatedAt: agora };
    if (existente) await tx.update(locaisAtendimento).set(estado).where(eq(locaisAtendimento.id, existente.id));
    else await tx.insert(locaisAtendimento).values({ tenantId: consultorio.id, tipo, ...estado });
  }
}, db);
// Plano 23 (T11, revisão da interface I-2): um local ativo com o nome no limite de 60 caracteres, para o axe e a rolagem a
// 360 px dos filtros "Local" de Pacientes e de Lançamentos (acessibilidade-painel.spec). Sem agendamento pelo paciente (não
// aparece no portal nem na página pública); achado pelo nome e reaproveitado, como os de cima.
const LOCAL_LONGO_E2E = 'Centro Integrado de Nutrição Clínica e Esportiva Sala E2E 60';
await withTenant({ tenantId: consultorio.id, role: 'worker' }, async (tx) => {
  const agora = new Date();
  const [existente] = await tx.select({ id: locaisAtendimento.id }).from(locaisAtendimento).where(eq(locaisAtendimento.nome, LOCAL_LONGO_E2E)).limit(1);
  const estado = { nome: LOCAL_LONGO_E2E, endereco: null, cidade: null, mostrarEndereco: false, linkSala: null, principal: false, agendamentoOnline: false, arquivadoEm: null, updatedAt: agora };
  if (existente) await tx.update(locaisAtendimento).set(estado).where(eq(locaisAtendimento.id, existente.id));
  else await tx.insert(locaisAtendimento).values({ tenantId: consultorio.id, tipo: 'presencial', ...estado });
}, db);
// RN-16: o visitante da página pública no E2E (agenda.spec, 10.9.8.50) começa cada execução com o limite por IP zerado
await liberarLimite(db, chaveDoLimite('ip', '10.9.8.50'));
// P09-04: o seed zera os limites de login do Better Auth dos IPs do E2E (chave "<ip>|<caminho>", só a faixa 10.9.x.x):
// rodar o E2E várias vezes seguidas não esbarra nas 5 tentativas por 15 min
await db.delete(rateLimit).where(like(rateLimit.key, '10.9.%'));

await db.delete(user).where(eq(user.email, E2E_ADMIN.email));
const adminId = randomUUID();
await db.insert(user).values({ id: adminId, name: 'Admin E2E', email: E2E_ADMIN.email, emailVerified: true, appRole: 'admin' });
await db.insert(account).values({ id: randomUUID(), userId: adminId, accountId: adminId, providerId: 'credential', password: await hashPassword(E2E_ADMIN.password) });

await db.delete(user).where(eq(user.email, E2E_NUTRI.email));
const nutriId = randomUUID();
await db.insert(user).values({ id: nutriId, name: 'Nutri E2E', email: E2E_NUTRI.email, emailVerified: true, appRole: 'nutri', tenantId: consultorio.id });
await db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: await hashPassword(E2E_NUTRI.password) });

await db.delete(user).where(eq(user.email, E2E_NUTRI_BASE_AXE.email));
const nutriBaseAxeId = randomUUID();
await db.insert(user).values({ id: nutriBaseAxeId, name: 'Nutri Base Axe E2E', email: E2E_NUTRI_BASE_AXE.email, emailVerified: true, appRole: 'nutri', tenantId: consultorio.id });
await db.insert(account).values({ id: randomUUID(), userId: nutriBaseAxeId, accountId: nutriBaseAxeId, providerId: 'credential', password: await hashPassword(E2E_NUTRI_BASE_AXE.password) });

await db.delete(user).where(eq(user.email, E2E_RECUPERA.email));
const recuperaId = randomUUID();
await db.insert(user).values({ id: recuperaId, name: 'Recupera E2E', email: E2E_RECUPERA.email, emailVerified: true, appRole: 'nutri', tenantId: consultorio.id });
await db.insert(account).values({ id: randomUUID(), userId: recuperaId, accountId: recuperaId, providerId: 'credential', password: await hashPassword(E2E_RECUPERA.password) });

await db.delete(user).where(eq(user.email, E2E_DOCS.email));
const docsId = randomUUID();
await db.insert(user).values({ id: docsId, name: 'Docs E2E', email: E2E_DOCS.email, emailVerified: true, appRole: 'nutri', tenantId: consultorio.id, twoFactorEnabled: true });
await db.insert(account).values({ id: randomUUID(), userId: docsId, accountId: docsId, providerId: 'credential', password: await hashPassword(E2E_DOCS.password) });
// como o enableTwoFactor do Better Auth 1.7.6 grava (plugins/two-factor/index.mjs): symmetricEncrypt com o `secretConfig`,
// que é a própria AUTH_SECRET (sem BETTER_AUTH_SECRETS, a rotação de segredos, em auth.ts e no .env)
const chave = getEnv().AUTH_SECRET;
await db.insert(twoFactor).values({
  id: randomUUID(),
  userId: docsId,
  verified: true,
  secret: await symmetricEncrypt({ key: chave, data: E2E_DOCS.totp }),
  backupCodes: await symmetricEncrypt({ key: chave, data: JSON.stringify([]) }),
});
for (const [cred, nome, appRole] of [
  [E2E_NUTRI_BIBLIOTECA, 'Nutri Biblioteca E2E', 'nutri'],
  [E2E_ADMIN_BIBLIOTECA, 'Admin Biblioteca E2E', 'admin'],
] as const) {
  await db.delete(user).where(eq(user.email, cred.email));
  const id = randomUUID();
  await db.insert(user).values({ id, name: nome, email: cred.email, emailVerified: true, appRole, tenantId: appRole === 'nutri' ? consultorio.id : null, twoFactorEnabled: appRole === 'admin' });
  await db.insert(account).values({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: await hashPassword(cred.password) });
  // o da nutricionista é ativado no fim do seed, com o de todas as contas `nutri`
  if (appRole === 'admin') {
    await db.insert(twoFactor).values({ id: randomUUID(), userId: id, verified: true, secret: await symmetricEncrypt({ key: chave, data: E2E_DOCS.totp }), backupCodes: await symmetricEncrypt({ key: chave, data: JSON.stringify([]) }) });
  }
}
// RN-156: as consultas da verificação pública do E2E (documentos.spec e acessibilidade.spec, 10.9.14.77 a .80; parecer.spec, 10.9.17.48)
// começam zeradas
for (const ip of ['10.9.14.77', '10.9.14.78', '10.9.14.79', '10.9.14.80', '10.9.17.48']) await liberarLimite(db, chaveDoLimite('verificacao-ip', ip));

// P08-10 (D27): as contas do E2E não esbarram no tour nem no aviso "Primeira vez aqui?"; a conta do manual.spec começa zerada
const TUDO_VISTO = Object.fromEntries(GUIAS.map((g) => [g.id, { v: g.versao, estado: 'concluido' as const }]));
await db.update(user).set({ guia: TUDO_VISTO, tema: 'sistema' }).where(inArray(user.email, [E2E_NUTRI.email, E2E_RECUPERA.email, E2E_DOCS.email, E2E_NUTRI_BASE_AXE.email, E2E_NUTRI_BIBLIOTECA.email]));
await db.delete(user).where(eq(user.email, E2E_MANUAL.email));
const manualId = randomUUID();
await db.insert(user).values({ id: manualId, name: 'Manual E2E', email: E2E_MANUAL.email, emailVerified: true, appRole: 'nutri', tenantId: consultorio.id });
await db.insert(account).values({ id: randomUUID(), userId: manualId, accountId: manualId, providerId: 'credential', password: await hashPassword(E2E_MANUAL.password) });

// Plano 20: o consultório do E2E sai com o Financeiro configurado — saldo de R$ 1.000,00 no dia 1º do mês corrente (no fuso do
// consultório), consulta a R$ 250,00 e as categorias iniciais da RN-302 (CATEGORIAS_INICIAIS, a mesma lista do módulo). Tudo com
// ON CONFLICT DO NOTHING: a linha de configuração e as categorias das execuções anteriores ficam como estão.
await withTenant({ tenantId: consultorio.id, role: 'worker' }, async (tx) => {
  await tx
    .insert(finConfiguracoes)
    .values({
      tenantId: consultorio.id,
      saldoInicialCentavos: 100_000,
      saldoInicialEm: sql`date_trunc('month', now() at time zone (select fuso from tenants where id = ${consultorio.id}))::date`,
      valorConsultaCentavos: 25_000,
    })
    .onConflictDoNothing();
  await tx
    .insert(finCategorias)
    .values(CATEGORIAS_INICIAIS.map((c) => ({ tenantId: consultorio.id, ...c })))
    .onConflictDoNothing();
}, db);

// Plano 22 (T5b, CS-371): o catálogo de exames do consultório do E2E — o painel "Hemograma completo" com 20 componentes
// (cada um também no catálogo, com a unidade: "Adicionar do catálogo" monta as 20 linhas com nome e unidade) e "Ferritina"
// com uma faixa do consultório. Repetível: o nome é único no consultório (ON CONFLICT DO NOTHING)
const COMPONENTES_DO_HEMOGRAMA: [string, string][] = [
  ['Hemácias', 'milhões/µL'],
  ['Hemoglobina', 'g/dL'],
  ['Hematócrito', '%'],
  ['VCM', 'fL'],
  ['HCM', 'pg'],
  ['CHCM', 'g/dL'],
  ['RDW', '%'],
  ['Leucócitos', '/µL'],
  ['Promielócitos', '/µL'],
  ['Mielócitos', '/µL'],
  ['Metamielócitos', '/µL'],
  ['Bastonetes', '/µL'],
  ['Segmentados', '/µL'],
  ['Neutrófilos', '/µL'],
  ['Eosinófilos', '/µL'],
  ['Basófilos', '/µL'],
  ['Linfócitos', '/µL'],
  ['Monócitos', '/µL'],
  ['Plaquetas', '/µL'],
  ['VPM', 'fL'],
];
await withTenant({ tenantId: consultorio.id, role: 'worker' }, async (tx) => {
  await tx
    .insert(examesCatalogo)
    .values([
      { tenantId: consultorio.id, nome: 'Hemograma completo', unidade: null, componentes: COMPONENTES_DO_HEMOGRAMA.map(([nome]) => nome) },
      ...COMPONENTES_DO_HEMOGRAMA.map(([nome, unidade]) => ({ tenantId: consultorio.id, nome, unidade })),
      {
        tenantId: consultorio.id,
        nome: 'Ferritina',
        unidade: 'ng/mL',
        sinonimos: ['Ferritina sérica'],
        faixas: [{ sexo: null, idadeMin: 18, idadeMax: null, aPartirDe: null, abaixoDe: 15, categoria: 'Baixo', fonte: 'Laboratório do E2E, 2026', atualizadaEm: '2026-11-01' }],
      },
    ])
    .onConflictDoNothing();
}, db);
// Plano 22 (T8, CS-370): o modelo de solicitação que o e2e/solicitacao-exames.spec.ts carrega ("Carregar modelo"); o
// painel conta como um exame na solicitação e vira uma linha por componente no "Lançar resultados"
await withTenant({ tenantId: consultorio.id, role: 'worker' }, (tx) =>
  tx
    .insert(examesModelosSolicitacao)
    .values({ tenantId: consultorio.id, nome: 'Check-up E2E', exames: [{ nome: 'Hemograma completo', painel: true }, { nome: 'Ferritina' }], orientacoes: 'Jejum de 8 horas.' })
    .onConflictDoNothing(),
db);
// Plano 22 (T12, CS-372, US-379): o modelo de prescrição de 5 itens que o e2e/solicitacao-exames.spec.ts carrega em 1 clique
// ("Carregar modelo" → "Acrescentar aos itens") — os cinco tipos de item, com o fitoterápico e a fórmula magistral
// fitoterápica (exigem a habilitação de DOCUMENTOS) — e dois itens salvos ("Adicionar item salvo", o axe dos diálogos da
// receita). Passam pelo mesmo Zod da receita (`validarItensDoModelo`, `validarItem`): a semente nunca grava um item que a
// tela recusaria. Repetível: ON CONFLICT DO NOTHING pelo nome (único sem diferença de maiúsculas no consultório).
const E2E_MODELO_PRESCRICAO = validarItensDoModelo(
  {
    itens: [
      { tipo: 'suplemento', categoria: 'nutriente', composicao: [{ nome: 'Vitamina D3', quantidade: '2000', unidade: 'UI' }], forma: 'Cápsula', via: 'oral', posologia: '1 cápsula ao dia, no almoço' },
      { tipo: 'suplemento', categoria: 'probiotico', composicao: [{ nome: 'Lactobacillus acidophilus', quantidade: '1.000.000.000', unidade: 'UFC' }], forma: 'Sachê', via: 'oral', posologia: '1 sachê ao dia, em jejum', duracao: '30 dias' },
      { tipo: 'planta_cha', nomenclatura: 'Matricaria chamomilla L.', parte: 'Flores', modoPreparo: 'infusao', formaUso: '1 colher de sopa em 200 mL de água fervente, por 5 minutos', posologia: '1 xícara à noite', nomePopular: 'Camomila' },
      { tipo: 'fitoterapico', nomenclatura: 'Curcuma longa L.', parte: 'Rizoma', extracao: 'Extrato seco', formaFarmaceutica: 'Cápsula', dose: '500 mg', via: 'oral', posologia: '1 cápsula 2 vezes ao dia', padronizacao: '95% de curcuminoides' },
      {
        tipo: 'formula_fitoterapica',
        compostos: [
          { nomenclatura: 'Passiflora incarnata L.', parte: 'Partes aéreas', extracao: 'Extrato seco', quantidade: '200', unidade: 'mg' },
          { nomenclatura: 'Valeriana officinalis L.', parte: 'Raiz', extracao: 'Extrato seco', quantidade: '100', unidade: 'mg' },
        ],
        formaFarmaceutica: 'Cápsula',
        via: 'oral',
        posologia: '1 cápsula à noite',
      },
    ],
    orientacoes: 'Tome os suplementos **junto das refeições**.',
  },
  { habilitada: true },
);
const E2E_ITENS_SALVOS = [
  { nome: 'Magnésio E2E', item: validarItem({ tipo: 'suplemento', categoria: 'nutriente', composicao: [{ nome: 'Magnésio', quantidade: '300', unidade: 'mg' }], forma: 'Cápsula', via: 'oral', posologia: '1 cápsula ao dia' }, { habilitada: true }) },
  {
    nome: 'Fórmula calmante E2E',
    item: validarItem(
      {
        tipo: 'formula_fitoterapica',
        compostos: [
          { nomenclatura: 'Melissa officinalis L.', parte: 'Folhas', extracao: 'Extrato seco', quantidade: '150', unidade: 'mg' },
          { nomenclatura: 'Passiflora incarnata L.', parte: 'Partes aéreas', extracao: 'Extrato seco', quantidade: '150', unidade: 'mg' },
        ],
        formaFarmaceutica: 'Cápsula',
        via: 'oral',
        posologia: '1 cápsula à noite',
      },
      { habilitada: true },
    ),
  },
];
await withTenant({ tenantId: consultorio.id, role: 'worker' }, async (tx) => {
  await tx.insert(prescricaoModelos).values({ tenantId: consultorio.id, nome: 'Rotina E2E', itens: E2E_MODELO_PRESCRICAO.itens, orientacoes: E2E_MODELO_PRESCRICAO.orientacoes }).onConflictDoNothing();
  await tx
    .insert(prescricaoItensSalvos)
    .values(E2E_ITENS_SALVOS.map(({ nome, item }) => ({ tenantId: consultorio.id, nome, tipo: item.tipo, item })))
    .onConflictDoNothing();
}, db);

// Plano 20: os dois consultórios do primeiro acesso desta execução (sem linha em fin_configuracoes) e as contas que apontam
// para eles, recriadas como a E2E_NUTRI
const sufixo = Date.now();
for (const [cred, slug, nome] of [
  [E2E_FIN_NOVO, `e2e-fin-novo-${sufixo}`, 'Fin Novo E2E'],
  [E2E_FIN_AXE, `e2e-fin-axe-${sufixo}`, 'Fin Axe E2E'],
] as const) {
  const [t] = await db.insert(tenants).values({ slug, nomeExibicao: `Consultório ${nome}`, dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() }).returning({ id: tenants.id });
  await db.delete(user).where(eq(user.email, cred.email));
  const id = randomUUID();
  await db.insert(user).values({ id, name: nome, email: cred.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: await hashPassword(cred.password) });
}

await db.delete(user).where(eq(user.email, E2E_ADMIN_PLATAFORMA.email));
const admin2Id = randomUUID();
await db.insert(user).values({ id: admin2Id, name: 'Admin Plataforma E2E', email: E2E_ADMIN_PLATAFORMA.email, emailVerified: true, appRole: 'admin' });
await db.insert(account).values({ id: randomUUID(), userId: admin2Id, accountId: admin2Id, providerId: 'credential', password: await hashPassword(E2E_ADMIN_PLATAFORMA.password) });

// Plano 06 (T13, R12): conta de paciente com três vínculos — o consultório do E2E e o "2" (termo aceito) e o "3" (sem o
// aceite do termo, que o E2E nunca aceita) —, para o acessibilidade.spec cobrir /p/escolher, /p/termo e a troca de
// nutricionista. `consents` é append-only (0009): a conta não é apagada (o aceite impede), só ganha a senha de novo.
const outros = [];
for (const [slug, nomeExibicao] of [['e2e-consultorio-2', 'Consultório E2E 2'], ['e2e-consultorio-3', 'Consultório E2E 3']]) {
  const [t] = await db
    .insert(tenants)
    .values({ slug, nomeExibicao, crn: 'CRN-3 54321', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() })
    .onConflictDoUpdate({ target: tenants.slug, set: { status: 'ativa', nomeExibicao } })
    .returning({ id: tenants.id });
  outros.push(t.id);
}
const senhaMulti = await hashPassword(E2E_MULTI.password);
const [existente] = await db.select({ id: user.id }).from(user).where(eq(user.email, E2E_MULTI.email));
const multiId = existente?.id ?? randomUUID();
if (existente) {
  await db.update(account).set({ password: senhaMulti }).where(eq(account.userId, multiId));
} else {
  await db.insert(user).values({ id: multiId, name: 'Multi E2E', email: E2E_MULTI.email, emailVerified: true, appRole: 'paciente' });
  await db.insert(account).values({ id: randomUUID(), userId: multiId, accountId: multiId, providerId: 'credential', password: senhaMulti });
}
for (const tenantId of [consultorio.id, ...outros]) {
  await withTenant({ tenantId, role: 'worker' }, async (tx) => {
    await tx
      .insert(patients)
      .values({ tenantId, userId: multiId, nome: 'Multi E2E', dataNascimento: '1990-01-01', sexo: 'F', email: E2E_MULTI.email })
      .onConflictDoUpdate({ target: [patients.tenantId, patients.email], set: { userId: multiId, status: 'ativo', updatedAt: new Date() } });
  }, db);
}
for (const tenantId of [consultorio.id, outros[0]]) {
  await db.insert(consents).values({ userId: multiId, tenantId, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
}

// Plano 15 (T13): as duas pacientes da IA Nutri, com conta e o termo do app aceito (`consents` é só de inclusão: as contas
// ficam, como a MULTI), liberadas e com o plano "Lanche da tarde (16:00): Banana prata" e a substituição "Maçã" (publicado
// uma vez pelos serviços de verdade; o banco do E2E persiste). A cada execução o estado delas volta ao começo: (a) a
// conversa apagada (o worker só apaga com o marcador da revogação, local à transação — gatilho ia_nutri_mensagens_sem_apagar),
// (b) a liberação de volta (sem `bloqueada_em`: a variante do passo 6 bloqueia a primeira), (c) a primeira SEM consentimento
// (revogação com o marcador, se o último evento for o aceite — ia_nutri_consentimentos é só de inclusão), (d) a segunda COM
// o consentimento (o aceite só pela sessão dela; o gatilho recusa os outros papéis) e (e) as 10 perguntas de hoje da
// segunda (o limite do dia, passo 6b). O preparo do axe do painel e o passo 6b somam 2 dúvidas diretas abertas: abaixo de 3.
const destinoIa = configIA(getEnv()).destino ?? 'teste'; // o E2E roda com IA_PROVEDOR=sandbox (destino `teste`)
const ctxNutri: TenantContext = { tenantId: consultorio.id, role: 'nutri', actorUserId: nutriId };
const iaNutri: { userId: string; patientId: string }[] = [];
for (const cred of [E2E_IA_NUTRI_1, E2E_IA_NUTRI_2]) {
  const senha = await hashPassword(cred.password);
  const [ja] = await db.select({ id: user.id }).from(user).where(eq(user.email, cred.email));
  const userId = ja?.id ?? randomUUID();
  if (ja) {
    await db.update(account).set({ password: senha }).where(eq(account.userId, userId));
  } else {
    await db.insert(user).values({ id: userId, name: cred.nome, email: cred.email, emailVerified: true, appRole: 'paciente' });
    await db.insert(account).values({ id: randomUUID(), userId, accountId: userId, providerId: 'credential', password: senha });
  }
  await db.insert(consents).values({ userId, tenantId: consultorio.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
  const [p] = await withTenant(
    { tenantId: consultorio.id, role: 'worker' },
    (tx) =>
      tx
        .insert(patients)
        .values({ tenantId: consultorio.id, userId, nome: cred.nome, dataNascimento: '1990-01-01', sexo: 'F', email: cred.email })
        .onConflictDoUpdate({ target: [patients.tenantId, patients.email], set: { userId, nome: cred.nome, status: 'ativo', updatedAt: new Date() } })
        .returning({ id: patients.id }),
    db,
  );
  iaNutri.push({ userId, patientId: p.id });
  const [publicado] = await withTenant(
    { tenantId: consultorio.id, role: 'worker' },
    (tx) => tx.select({ id: mealPlans.id }).from(mealPlans).where(and(eq(mealPlans.patientId, p.id), eq(mealPlans.status, 'publicado'))),
    db,
  );
  if (!publicado) {
    const { id: planId } = await criarRascunho(ctxNutri, p.id, { db });
    const [r] = await withTenant(ctxNutri, (tx) => tx.select({ revisao: mealPlans.revisao }).from(mealPlans).where(eq(mealPlans.id, planId)), db);
    const [banana, maca] = [randomUUID(), randomUUID()];
    const lanche = {
      id: randomUUID(), nome: 'Lanche da tarde', horario: '16:00', observacao: '',
      itens: [
        { id: banana, foodId: idTaco(182), quantidadeG: '86', medida: null, substituiItemId: null }, // Banana, prata, crua
        { id: maca, foodId: idTaco(222), quantidadeG: '130', medida: null, substituiItemId: banana }, // Maçã, Fuji, com casca, crua
      ],
    };
    await salvarRascunho(ctxNutri, planId, { revisao: r.revisao, envio: randomUUID(), titulo: 'Plano da IA Nutri', metaKcal: '', mostrarCalorias: false, orientacoes: '', refeicoes: [lanche] }, { db });
    await publicarPlano(ctxNutri, p.id, planId, { db });
  }
}
const [um, dois] = iaNutri;
await withTenant(
  { tenantId: consultorio.id, role: 'worker' },
  async (tx) => {
    await tx.execute(sql`select set_config('app.ia_nutri_revogando', '1', true)`);
    await tx.delete(iaNutriMensagens).where(inArray(iaNutriMensagens.patientId, [um.patientId, dois.patientId])); // (a)
    for (const { patientId } of iaNutri) {
      await tx
        .insert(iaNutriParticipacoes)
        .values({ tenantId: consultorio.id, patientId, liberadaEm: new Date(), liberadaPor: nutriId })
        .onConflictDoUpdate({ target: [iaNutriParticipacoes.tenantId, iaNutriParticipacoes.patientId], set: { liberadaEm: new Date(), liberadaPor: nutriId, bloqueadaEm: null, updatedAt: new Date() } }); // (b)
    }
    if ((await ultimoEvento(tx, um.patientId))?.evento === 'aceite') {
      await tx.insert(iaNutriConsentimentos).values({ tenantId: consultorio.id, patientId: um.patientId, evento: 'revogacao', canal: 'app', registradoPor: um.userId }); // (c)
    }
    const agora = new Date();
    await tx.insert(iaNutriMensagens).values(
      Array.from({ length: LIMITE_DIA }, (_, k) => ({
        tenantId: consultorio.id, patientId: dois.patientId, sessaoInicio: agora, autor: 'paciente', texto: `Pergunta de teste ${k + 1}`, status: 'respondida',
        contouNoLimite: true, expiraEm: new Date(agora.getTime() + RETENCAO_DIAS * 86_400_000), createdAt: agora,
      })),
    ); // (e)
  },
  db,
);
const vigente = await withTenant({ tenantId: consultorio.id, role: 'worker' }, async (tx) => consentimentoVigente(await ultimoEvento(tx, dois.patientId), destinoIa), db);
if (!vigente) {
  await withTenant(
    { tenantId: consultorio.id, role: 'paciente', patientId: dois.patientId, actorUserId: dois.userId },
    (tx) => tx.insert(iaNutriConsentimentos).values({ tenantId: consultorio.id, patientId: dois.patientId, evento: 'aceite', versao: IA_NUTRI_TERMO_VERSAO, destino: destinoIa, canal: 'app', registradoPor: dois.userId }),
    db,
  ); // (d)
}

// Plano 17 (P17-08): as pacientes fixas do seed (as duas da IA Nutri e a MULTI) começam cada execução sem lembretes de
// rotina e sem a pausa geral, como no banco novo do CI — no banco de dev reaproveitado, um lembrete deixado por uma
// verificação manual punha a seção "Lembretes" em Eu e mudava o cartão de notificações de Hoje. O contexto `worker` apaga
// também o que o paciente desligou (gatilho lembretes_rotina_sem_apagar, 0120) e limpa a pausa (0119); a marca de envio sai
// pela FK em cascata. As pacientes criadas pelas specs são sempre novas (sem lembrete).
await withTenant(
  { tenantId: consultorio.id, role: 'worker' },
  async (tx) => {
    const fixas = await tx.select({ id: patients.id }).from(patients).where(inArray(patients.userId, [multiId, um.userId, dois.userId]));
    const ids = fixas.map((f) => f.id);
    await tx.delete(lembretesRotina).where(inArray(lembretesRotina.patientId, ids));
    await tx.update(patients).set({ lembretesPausadosEm: null }).where(and(inArray(patients.id, ids), isNotNull(patients.lembretesPausadosEm)));
  },
  db,
);

// Plano 18 (T12a): as pacientes do cadastro complementar (E2E_CADASTRO_COMPLETO e E2E_CADASTRO_INCOMPLETO). Idempotente no
// banco de dev reaproveitado: cada uma é achada pelo e-mail (upsert em patients), a conta da completa é reaproveitada (como a
// MULTI) e o cadastro é upsert em (tenant_id, patient_id) com todos os campos — nunca DELETE: o gatilho
// patient_cadastro_sem_apagar só deixa apagar na anonimização. A avaliação só entra se a completa não tiver nenhuma.
if (!cpfValido(E2E_CADASTRO_COMPLETO.cpf)) throw new Error('CPF da semente do cadastro inválido');
const VAZIO_DO_CADASTRO = {
  cpf: null, nomeSocial: null, identidadeGenero: null, estadoCivil: null, escolaridade: null, ocupacao: null, nacionalidade: null, naturalidade: null,
  telefoneFixoE164: null, cep: null, logradouro: null, numero: null, complemento: null, bairro: null, cidade: null, uf: null, observacao: null,
};
const senhaCompleta = await hashPassword(E2E_CADASTRO_COMPLETO.password);
const [jaCompleta] = await db.select({ id: user.id }).from(user).where(eq(user.email, E2E_CADASTRO_COMPLETO.email));
const completaUserId = jaCompleta?.id ?? randomUUID();
if (jaCompleta) {
  await db.update(account).set({ password: senhaCompleta }).where(eq(account.userId, completaUserId));
} else {
  await db.insert(user).values({ id: completaUserId, name: E2E_CADASTRO_COMPLETO.nome, email: E2E_CADASTRO_COMPLETO.email, emailVerified: true, appRole: 'paciente' });
  await db.insert(account).values({ id: randomUUID(), userId: completaUserId, accountId: completaUserId, providerId: 'credential', password: senhaCompleta });
}
await db.insert(consents).values({ userId: completaUserId, tenantId: consultorio.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
const pacientesDoCadastro = [
  {
    userId: completaUserId,
    email: E2E_CADASTRO_COMPLETO.email,
    nome: E2E_CADASTRO_COMPLETO.nome,
    dataNascimento: '1985-05-17',
    sexo: 'M' as const,
    cadastro: {
      ...VAZIO_DO_CADASTRO,
      cpf: E2E_CADASTRO_COMPLETO.cpf,
      nomeSocial: E2E_CADASTRO_COMPLETO.nomeSocial,
      identidadeGenero: 'mulher',
      estadoCivil: 'casado',
      escolaridade: 'superior_completo',
      ocupacao: 'Professora',
      nacionalidade: 'brasileira',
      naturalidade: 'Campinas (SP)',
      telefoneFixoE164: '+551131234567',
      cep: '13015904',
      logradouro: 'Rua da Semente',
      numero: '18',
      complemento: 'Sala 2',
      bairro: 'Centro',
      cidade: 'Campinas',
      uf: 'SP',
      observacao: 'Paciente fictícia do E2E.',
    },
  },
  {
    userId: null,
    email: E2E_CADASTRO_INCOMPLETO.email,
    nome: E2E_CADASTRO_INCOMPLETO.nome,
    dataNascimento: '1992-08-03',
    sexo: 'F' as const,
    // sem estado civil e sem endereço; o telefone conta pelo fixo
    cadastro: { ...VAZIO_DO_CADASTRO, identidadeGenero: 'mulher', escolaridade: 'medio_completo', ocupacao: 'Analista', nacionalidade: 'brasileira', naturalidade: 'Santos (SP)', telefoneFixoE164: '+551332345678' },
  },
];
for (const p of pacientesDoCadastro) {
  const [linha] = await withTenant(
    { tenantId: consultorio.id, role: 'worker' },
    async (tx) => {
      const [paciente] = await tx
        .insert(patients)
        .values({ tenantId: consultorio.id, userId: p.userId, nome: p.nome, dataNascimento: p.dataNascimento, sexo: p.sexo, email: p.email })
        .onConflictDoUpdate({
          target: [patients.tenantId, patients.email],
          set: { userId: p.userId, nome: p.nome, dataNascimento: p.dataNascimento, sexo: p.sexo, status: 'ativo', pesoOcultoNoAppEm: null, updatedAt: new Date() },
        })
        .returning({ id: patients.id });
      await tx
        .insert(patientCadastro)
        .values({ tenantId: consultorio.id, patientId: paciente.id, ...p.cadastro })
        .onConflictDoUpdate({ target: [patientCadastro.tenantId, patientCadastro.patientId], set: { ...p.cadastro, updatedAt: new Date() } });
      return [paciente];
    },
    db,
  );
  if (p.userId) {
    await withTenant(
      ctxNutri,
      async (tx) => {
        const [ja] = await tx.select({ id: anthropometry.id }).from(anthropometry).where(eq(anthropometry.patientId, linha.id)).limit(1);
        if (!ja) await tx.insert(anthropometry).values({ tenantId: consultorio.id, patientId: linha.id, data: '2026-10-12', pesoKg: 72.4, alturaCm: 165 });
      },
      db,
    );
  }
}

/**
 * Plano 29 (T5b): Tarefas e Notas. (a) O consultório do E2E começa sem tarefas e sem notas a cada execução — a lista de
 * notas não pagina (T4) e o preparo do axe (`prepararTelasComId`) cria uma tarefa e uma nota por execução; o `worker` apaga
 * as duas (a RLS deixa; `tarefas_regras` deixa o `worker` apagar, e o DELETE das notas fica com a RLS). (b) Dois consultórios
 * NOVOS a cada execução, como os do Financeiro, para o menu "Tarefas (n)" e o limite de 10 notas fixadas não dependerem das
 * outras specs (as specs rodam em paralelo no mesmo consultório do E2E): `E2E_TAREFAS` (e2e/tarefas.spec.ts) e
 * `E2E_TAREFAS_AXE` (os estados do axe em e2e/acessibilidade-painel.spec.ts), este com 10 notas fixadas e uma solta (o
 * "Fixar no topo" dela mostra o limite). As notas são gravadas na sessão `nutri` da conta (o gatilho `notas_regras` recusa o
 * `worker` e põe a autoria pela sessão). As specs copiam a credencial (importar este arquivo roda o seed).
 */
export const E2E_TAREFAS = { email: 'tarefas-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_TAREFAS_AXE = { email: 'tarefas-axe-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const NOTA_SOLTA_AXE = 'Nota solta do axe';
await withTenant(
  { tenantId: consultorio.id, role: 'worker' },
  async (tx) => {
    await tx.delete(tarefas);
    await tx.delete(notas);
  },
  db,
);
for (const [cred, slug, nome] of [
  [E2E_TAREFAS, `e2e-tarefas-${sufixo}`, 'Tarefas E2E'],
  [E2E_TAREFAS_AXE, `e2e-tarefas-axe-${sufixo}`, 'Tarefas Axe E2E'],
] as const) {
  const [t] = await db.insert(tenants).values({ slug, nomeExibicao: `Consultório ${nome}`, dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() }).returning({ id: tenants.id });
  await db.delete(user).where(eq(user.email, cred.email));
  const id = randomUUID();
  await db.insert(user).values({ id, name: nome, email: cred.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: await hashPassword(cred.password) });
  if (cred !== E2E_TAREFAS_AXE) continue;
  await withTenant(
    { tenantId: t.id, role: 'nutri', actorUserId: id },
    (tx) =>
      tx.insert(notas).values([
        ...Array.from({ length: 10 }, (_, i) => ({
          tenantId: t.id,
          titulo: `Nota fixada ${i + 1}`,
          texto: `Lembrete do consultório número ${i + 1}.\nSegunda linha da nota.`,
          fixada: true,
          criadaPor: id,
          atualizadaPor: id,
        })),
        { tenantId: t.id, titulo: NOTA_SOLTA_AXE, texto: 'Fornecedor novo: ligar na segunda.', fixada: false, criadaPor: id, atualizadaPor: id },
      ]),
    db,
  );
}
/**
 * Plano 29 (T10b, TN-D54): Google Agenda. (a) O consultório principal do E2E começa sem conexão e sem eventos do Google a cada
 * execução, pelo caminho que o banco permite: a sessão `nutri` leva a conexão a `desconectando` e o `worker` apaga a conexão
 * (só nesse estado) e os eventos — rodar `pnpm e2e:seed` duas vezes seguidas não deixa "Este consultório já tem um Google
 * Agenda conectado." (b) Dois consultórios NOVOS a cada execução, como os de Tarefas, para o spec e o axe do Google não
 * dependerem das outras specs: `E2E_GOOGLE` (e2e/google-agenda.spec.ts, que conecta pelo Google falso) e `E2E_GOOGLE_AXE` (os
 * estados do axe). Nenhuma credencial do Google existe aqui: o servidor falso (e2e/google-falso.ts) responde a tudo.
 */
export const E2E_GOOGLE = { email: 'google-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_GOOGLE_AXE = { email: 'google-axe-e2e@nutridebby.test', password: 'Nutri2026segura' };
await withTenant(
  ctxNutri,
  (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando', motivo = null where tenant_id = ${consultorio.id} and estado in ('ativa', 'reconectar')`),
  db,
);
await withTenant(
  { tenantId: consultorio.id, role: 'worker' },
  async (tx) => {
    await tx.execute(sql`delete from google_agenda_conexoes where tenant_id = ${consultorio.id} and estado = 'desconectando'`);
    await tx.execute(sql`delete from google_agenda_eventos where tenant_id = ${consultorio.id}`);
  },
  db,
);
for (const [cred, slug, nome] of [
  [E2E_GOOGLE, `e2e-google-${sufixo}`, 'Google E2E'],
  [E2E_GOOGLE_AXE, `e2e-google-axe-${sufixo}`, 'Google Axe E2E'],
] as const) {
  const [t] = await db.insert(tenants).values({ slug, nomeExibicao: `Consultório ${nome}`, dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() }).returning({ id: tenants.id });
  await db.delete(user).where(eq(user.email, cred.email));
  const id = randomUUID();
  await db.insert(user).values({ id, name: nome, email: cred.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: await hashPassword(cred.password) });
  if (cred !== E2E_GOOGLE) continue;
  // o "Consultório" principal e os horários da semana inteira (07:00–19:00): o spec marca uma consulta sem aviso de "fora do horário"
  const { availabilityRules } = await import('@/db/schema');
  const ctxGoogle: TenantContext = { tenantId: t.id, role: 'nutri', actorUserId: id };
  const localId = await withTenant(
    ctxGoogle,
    async (tx) => {
      const [novo] = await tx
        .insert(locaisAtendimento)
        .values({ tenantId: t.id, nome: 'Consultório', tipo: 'presencial', endereco: 'Rua do Google E2E, 29', cidade: 'Recife', mostrarEndereco: true, principal: true, agendamentoOnline: true })
        .returning({ id: locaisAtendimento.id });
      return novo.id;
    },
    db,
  );
  await withTenant(ctxGoogle, (tx) => tx.insert(availabilityRules).values([0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({ tenantId: t.id, diaSemana, inicio: '07:00', fim: '19:00', duracaoMin: 60, modalidade: 'presencial', localId }))), db);
}
// Plano 22 (T6, US-375, PM-E14): um exame liberado no app ("Mostrar no app") da paciente MULTI no "Consultório E2E 2" —
// consultório sem o recebimento de exames pelo app e sem envio dela, para o app-paciente.spec ver "Resultados liberados" e
// o item "Exames" do menu só pelo exame liberado (RN-386). Uma linha fora da faixa do laudo ("Fora da referência") e uma
// referência longa (quebra a linha a 360 px). Idempotente pelo título; a marca é religada a cada execução. O spec copia
// o título (importar este arquivo roda o seed).
const E2E_EXAME_LIBERADO = { titulo: 'Exames de rotina da semente' };
const [consultorio2] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, 'e2e-consultorio-2'));
await withTenant(
  { tenantId: consultorio2.id, role: 'worker' },
  async (tx) => {
    const [multi] = await tx.select({ id: patients.id }).from(patients).where(and(eq(patients.tenantId, consultorio2.id), eq(patients.email, E2E_MULTI.email)));
    const [ja] = await tx.select({ id: exams.id }).from(exams).where(and(eq(exams.patientId, multi.id), eq(exams.titulo, E2E_EXAME_LIBERADO.titulo)));
    if (ja) {
      await tx.update(exams).set({ mostrarNoAppEm: new Date() }).where(and(eq(exams.id, ja.id), sql`${exams.mostrarNoAppEm} is null`));
      return;
    }
    await tx.insert(exams).values({
      tenantId: consultorio2.id,
      patientId: multi.id,
      data: '2026-10-20',
      titulo: E2E_EXAME_LIBERADO.titulo,
      valores: [
        { nome: 'Glicemia de jejum', valor: 105, unidade: 'mg/dL', referencia: '70 a 99 mg/dL', refMin: 70, refMax: 99 },
        { nome: 'Ferritina', valor: 80, unidade: 'ng/mL', referencia: 'Mulheres adultas: de 15 a 150 ng/mL, conforme o método do laboratório' },
      ],
      mostrarNoAppEm: new Date(),
    });
  },
  db,
);

// Plano 25 (T1c; T6, CH-D67, CH-D68): o consultório próprio do E2E do chat, NOVO a cada execução (os outros E2E não veem a
// conversa nem os recados), com o carimbo profissional (RN-475) — sem ele o gatilho recusa liberar, enviar e o recado. Tudo
// por withTenant com papel: a sessão `nutri` libera, escreve e manda o recado (o gatilho carimba, põe o relógio e confere o
// ator) e a sessão do paciente, com a conta dele, escreve a mensagem com sinal de risco — nunca sem papel (o gatilho
// devolveria NEW cedo e o carimbo ficaria por conta da semente). A conta do paciente é reaproveitada (consents é só de
// inclusão) e os vínculos dela com os consultórios do chat das execuções anteriores vão para "arquivado", para o portal abrir
// direto no consultório novo (RN-08: só o vínculo ativo dá acesso). Credenciais copiadas nas specs (importar o seed roda o seed).
export const E2E_CHAT_NUTRI = { email: 'chat-nutri-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_CHAT_PACIENTE = { email: 'chat-paciente-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente Chat E2E' };
const CARIMBO_CHAT = { nomeProfissional: 'Nutri Chat E2E da Silva', crn: 'CRN-3 25025' };
const [consultorioChat] = await db
  .insert(tenants)
  // T9: a IA Nutri ativada (o consentimento cita a responsável: nome, CRN e o e-mail de contato) — a paciente da dúvida, abaixo
  .values({ slug: `e2e-chat-${sufixo}`, nomeExibicao: 'Consultório Chat E2E', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), ...CARIMBO_CHAT, ...IA, contatoEmail: 'contato-chat-e2e@nutridebby.test' })
  .returning({ id: tenants.id });
await db.delete(user).where(eq(user.email, E2E_CHAT_NUTRI.email));
const chatNutriId = randomUUID();
await db.insert(user).values({ id: chatNutriId, name: 'Nutri Chat E2E', email: E2E_CHAT_NUTRI.email, emailVerified: true, appRole: 'nutri', tenantId: consultorioChat.id, guia: TUDO_VISTO, tema: 'sistema' });
await db.insert(account).values({ id: randomUUID(), userId: chatNutriId, accountId: chatNutriId, providerId: 'credential', password: await hashPassword(E2E_CHAT_NUTRI.password) });
// /code-review do PR 2 (I1): a segunda nutricionista do consultório do chat — o "Lida" de cada uma é o da própria mensagem
export const E2E_CHAT_NUTRI_2 = { email: 'chat-nutri-2-e2e@nutridebby.test', password: 'Nutri2026segura' };
await db.delete(user).where(eq(user.email, E2E_CHAT_NUTRI_2.email));
const chatNutri2Id = randomUUID();
await db.insert(user).values({ id: chatNutri2Id, name: 'Nutri Chat Dois E2E', email: E2E_CHAT_NUTRI_2.email, emailVerified: true, appRole: 'nutri', tenantId: consultorioChat.id, guia: TUDO_VISTO, tema: 'sistema' });
await db.insert(account).values({ id: randomUUID(), userId: chatNutri2Id, accountId: chatNutri2Id, providerId: 'credential', password: await hashPassword(E2E_CHAT_NUTRI_2.password) });
const senhaChat = await hashPassword(E2E_CHAT_PACIENTE.password);
const [jaChat] = await db.select({ id: user.id }).from(user).where(eq(user.email, E2E_CHAT_PACIENTE.email));
const chatPacienteUserId = jaChat?.id ?? randomUUID();
if (jaChat) {
  await db.update(account).set({ password: senhaChat }).where(eq(account.userId, chatPacienteUserId));
} else {
  await db.insert(user).values({ id: chatPacienteUserId, name: E2E_CHAT_PACIENTE.nome, email: E2E_CHAT_PACIENTE.email, emailVerified: true, appRole: 'paciente' });
  await db.insert(account).values({ id: randomUUID(), userId: chatPacienteUserId, accountId: chatPacienteUserId, providerId: 'credential', password: senhaChat });
}
const chatsAntigos = await db.select({ id: tenants.id }).from(tenants).where(and(like(tenants.slug, 'e2e-chat-%'), sql`${tenants.id} <> ${consultorioChat.id}`));
for (const { id: tenantId } of chatsAntigos) {
  await withTenant(
    { tenantId, role: 'worker' },
    (tx) => tx.update(patients).set({ status: 'arquivado', updatedAt: new Date() }).where(and(eq(patients.userId, chatPacienteUserId), eq(patients.status, 'ativo'))),
    db,
  );
}
await db.insert(consents).values({ userId: chatPacienteUserId, tenantId: consultorioChat.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
const ctxChatNutri: TenantContext = { tenantId: consultorioChat.id, role: 'nutri', actorUserId: chatNutriId };
const chatPacienteId = await withTenant(
  ctxChatNutri,
  async (tx) => {
    const [p] = await tx
      .insert(patients)
      .values({ tenantId: consultorioChat.id, userId: chatPacienteUserId, nome: E2E_CHAT_PACIENTE.nome, dataNascimento: '1990-04-12', sexo: 'F', email: E2E_CHAT_PACIENTE.email })
      .returning({ id: patients.id });
    // liberação com a forma do TCLE (CH-D3); o gatilho põe o relógio e confere a liberação em nome de quem libera
    await tx.execute(sql`insert into chat_conversas (tenant_id, patient_id, liberada_em, liberada_por, tcle_forma)
                         values (${consultorioChat.id}, ${p.id}, now(), ${chatNutriId}, 'aceite_escrito')`);
    await tx.execute(sql`insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto)
                         values (${consultorioChat.id}, ${p.id}, 'nutri', ${chatNutriId}, 'Olá! A partir de hoje você pode falar comigo por aqui.')`);
    return p.id;
  },
  db,
);
// a mensagem do paciente com o sinal de risco (o selo "Sinal de risco" na caixa e na conversa, para o axe)
await withTenant(
  { tenantId: consultorioChat.id, role: 'paciente', patientId: chatPacienteId, actorUserId: chatPacienteUserId },
  (tx) =>
    tx.execute(sql`insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto, risco)
                   values (${consultorioChat.id}, ${chatPacienteId}, 'paciente', ${chatPacienteUserId}, 'Estou com tontura e muita dor de cabeça desde ontem.', 'sintoma_agudo')`),
  db,
);
// o recado com a cópia na conversa (CH-D68: a conversa mostra o rótulo "Recado" e o carimbo desde o PR 2)
await withTenant(
  ctxChatNutri,
  async (tx) => {
    const r = await tx.execute(sql`insert into recados (tenant_id, texto, filtro, filtro_rotulo, destinatarios, autor_nome, autor_crn, criado_por)
                                   values (${consultorioChat.id}, 'O consultório não atende no feriado de sexta-feira.', '{"tipo":"todos"}', 'Todos os pacientes com app', 1,
                                           ${CARIMBO_CHAT.nomeProfissional}, ${CARIMBO_CHAT.crn}, ${chatNutriId}) returning id`);
    await tx.execute(sql`insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto, recado_id)
                         values (${consultorioChat.id}, ${chatPacienteId}, 'nutri', ${chatNutriId}, 'O consultório não atende no feriado de sexta-feira.', ${r.rows[0].id as string})`);
  },
  db,
);

// Plano 26 (PM-R10, RE-D46, RE-D69): as duas contas da recepção do consultório do E2E — `E2E_RECEPCAO` (sem a permissão do
// Financeiro) e `E2E_RECEPCAO_FIN` (com ela) —, criadas UMA vez e reaproveitadas: nunca `delete user` (equipe_membros tem o
// DELETE revogado e a FK NO ACTION para `user`; consents também aponta para a conta). A cada execução: a senha e o 2FA de
// teste de novo (o mesmo segredo da E2E_DOCS, `Secret.fromUTF8` no spec), a linha de equipe_membros ativa e com a permissão
// certa — gravada pela sessão `nutri` com ator (o gatilho equipe_membros_regras recusa `worker` e o contexto vazio) — e o
// aceite do termo de confidencialidade em vigor (`SIGILO_EQUIPE_TERMO`, sem o qual a sessão recusa). `E2E_RECEPCAO_FIN` começa com o manual
// guiado zerado (o tour dela no primeiro acesso, T8); `E2E_RECEPCAO`, com tudo visto. Copiadas nos specs: importar o seed
// roda o seed.
export const E2E_RECEPCAO = { email: 'recepcao-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', nome: 'Recepção E2E' };
export const E2E_RECEPCAO_FIN = { email: 'recepcao-fin-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', nome: 'Recepção Financeiro E2E' };
// `E2E_RECEPCAO_CONTRATO` (RN-501): a recepção de um consultório só dela, com o DPA numa versão antiga a cada execução —
// toda tela a leva a "Contrato do consultório pendente" (a nutricionista desse consultório não existe: ninguém aceita).
export const E2E_RECEPCAO_CONTRATO = { email: 'recepcao-contrato-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', nome: 'Recepção Contrato E2E' };
// Revisão final do PR 2 (RNF-481): as duas contas da recepção que só abrem /conta/acesso-desativado, num consultório só
// delas (com o DPA em vigor; a nutricionista desse consultório não existe, como no do contrato): `E2E_RECEPCAO_DESATIVADA`
// (linha de equipe_membros desativada a cada execução, com `desativada_em` pelo gatilho — RN-503) e
// `E2E_RECEPCAO_SEM_TERMO` (ativa, com o 2FA, sem o aceite do termo de confidencialidade, RN-500: desde o code review do
// PR 2, o formulário do aceite da versão em vigor; o axe nunca aceita — quem aceita é a `E2E_RECEPCAO_TERMO_NOVO`). Fora do
// consultório principal: não contam nas 3 ativas dele nem aparecem na tela Equipe da nutricionista do E2E.
export const E2E_RECEPCAO_DESATIVADA = { email: 'recepcao-desativada-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', nome: 'Recepção Desativada E2E' };
export const E2E_RECEPCAO_SEM_TERMO = { email: 'recepcao-sem-termo-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', nome: 'Recepção Sem Termo E2E' };
const [semAcesso] = await db
  .insert(tenants)
  .values({ slug: 'e2e-recepcao-sem-acesso', nomeExibicao: 'Consultório E2E Sem Acesso', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() })
  .onConflictDoUpdate({ target: tenants.slug, set: { status: 'ativa', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() } })
  .returning({ id: tenants.id });
const atorSemAcesso = randomUUID();
const [contratoPendente] = await db
  .insert(tenants)
  .values({ slug: 'e2e-contrato-pendente', nomeExibicao: 'Consultório E2E Contrato', dpaVersao: '0.1-provisorio', dpaAceitoEm: new Date() })
  .onConflictDoUpdate({ target: tenants.slug, set: { status: 'ativa', dpaVersao: '0.1-provisorio' } })
  .returning({ id: tenants.id });
for (const [cred, financeiro, tenantId, ator] of [
  [E2E_RECEPCAO, false, consultorio.id, nutriId],
  [E2E_RECEPCAO_FIN, true, consultorio.id, nutriId],
  [E2E_RECEPCAO_CONTRATO, false, contratoPendente.id, randomUUID()],
  [E2E_RECEPCAO_DESATIVADA, false, semAcesso.id, atorSemAcesso],
  [E2E_RECEPCAO_SEM_TERMO, false, semAcesso.id, atorSemAcesso],
] as const) {
  const senha = await hashPassword(cred.password);
  const [ja] = await db.select({ id: user.id }).from(user).where(eq(user.email, cred.email));
  const id = ja?.id ?? randomUUID();
  if (ja) {
    await db.update(user).set({ name: cred.nome, appRole: 'recepcao', tenantId, twoFactorEnabled: true, tema: 'sistema' }).where(eq(user.id, id));
    await db.update(account).set({ password: senha }).where(eq(account.userId, id));
    await db.delete(twoFactor).where(eq(twoFactor.userId, id));
  } else {
    await db.insert(user).values({ id, name: cred.nome, email: cred.email, emailVerified: true, appRole: 'recepcao', tenantId, twoFactorEnabled: true });
    await db.insert(account).values({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: senha });
  }
  await db.insert(twoFactor).values({
    id: randomUUID(),
    userId: id,
    verified: true,
    secret: await symmetricEncrypt({ key: chave, data: cred.totp }),
    backupCodes: await symmetricEncrypt({ key: chave, data: JSON.stringify([]) }),
  });
  await withTenant(
    { tenantId, role: 'nutri', actorUserId: ator },
    async (tx) => {
      await tx
        .insert(equipeMembros)
        .values({ tenantId, userId: id, papel: 'recepcao', financeiro, convidadaPor: ator })
        .onConflictDoUpdate({ target: equipeMembros.userId, set: { financeiro, desativadaEm: null, desativadaPor: null, updatedAt: new Date() } });
      // o gatilho equipe_membros_regras grava `desativada_em` (relógio do banco) e `desativada_por` (a usuária da sessão)
      if (cred === E2E_RECEPCAO_DESATIVADA)
        await tx.update(equipeMembros).set({ desativadaEm: new Date(), desativadaPor: ator, updatedAt: new Date() }).where(eq(equipeMembros.userId, id));
    },
    db,
  );
  // `E2E_RECEPCAO_SEM_TERMO` nunca recebe o aceite (consents não se apaga: a conta é só dela)
  if (cred !== E2E_RECEPCAO_SEM_TERMO)
    await db.insert(consents).values({ userId: id, tenantId, termoVersao: SIGILO_EQUIPE_TERMO, ip: null }).onConflictDoNothing();
  await db.update(user).set({ guia: cred === E2E_RECEPCAO_FIN ? {} : TUDO_VISTO }).where(eq(user.id, id));
}

// Code review do PR 2 do Plano 26 (RN-500): `E2E_RECEPCAO_TERMO_NOVO`, a recepção ativa, com o 2FA, que aceitou só uma
// versão ANTIGA do termo de confidencialidade (`sigilo-equipe-0.9`) e aceita a versão em vigor pelo formulário de
// /conta/acesso-desativado (e2e/recepcao.spec.ts). O aceite fica em `consents`, que é só de inclusão (0009: DELETE e UPDATE
// revogados) — a semente não tem como devolver a conta ao estado "sem termo". Por isso, a cada execução, uma conta NOVA com o
// mesmo e-mail num consultório NOVO (com o DPA em vigor; a nutricionista dele não existe, só o ator da linha de
// `equipe_membros`): a conta da execução anterior fica no banco com o e-mail trocado para um arquivado (`user` e
// `equipe_membros` não se apagam). `E2E_RECEPCAO_SEM_TERMO` continua como está (nunca aceita: o axe do formulário).
export const E2E_RECEPCAO_TERMO_NOVO = { email: 'recepcao-termo-novo-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', nome: 'Recepção Termo Novo E2E' };
{
  const cred = E2E_RECEPCAO_TERMO_NOVO;
  const [anterior] = await db.select({ id: user.id }).from(user).where(eq(user.email, cred.email));
  if (anterior) await db.update(user).set({ email: `recepcao-termo-novo-arquivada-${anterior.id}@nutridebby.test` }).where(eq(user.id, anterior.id));
  const [t] = await db
    .insert(tenants)
    .values({ slug: `e2e-termo-novo-${sufixo}`, nomeExibicao: 'Consultório E2E Termo Novo', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() })
    .returning({ id: tenants.id });
  const id = randomUUID();
  const ator = randomUUID();
  await db.insert(user).values({ id, name: cred.nome, email: cred.email, emailVerified: true, appRole: 'recepcao', tenantId: t.id, twoFactorEnabled: true, guia: TUDO_VISTO });
  await db.insert(account).values({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: await hashPassword(cred.password) });
  await db.insert(twoFactor).values({
    id: randomUUID(),
    userId: id,
    verified: true,
    secret: await symmetricEncrypt({ key: chave, data: cred.totp }),
    backupCodes: await symmetricEncrypt({ key: chave, data: JSON.stringify([]) }),
  });
  await withTenant(
    { tenantId: t.id, role: 'nutri', actorUserId: ator },
    (tx) => tx.insert(equipeMembros).values({ tenantId: t.id, userId: id, papel: 'recepcao', financeiro: false, convidadaPor: ator }),
    db,
  );
  await db.insert(consents).values({ userId: id, tenantId: t.id, termoVersao: 'sigilo-equipe-0.9', ip: null });
}

// Sessão da equipe (e2e/sessao-equipe.spec.ts, P12-14): contas PRÓPRIAS, num consultório NOVO por execução, para o spec do
// aviso de inatividade não depender de nenhuma outra spec (as outras 40 entram na `nutri-e2e` e a recepção principal é
// desativada/reiniciada por specs da Equipe: sessão revogada de fora, o prazo curto de 1 min deste spec não tem folga para
// isso). Mesma forma das contas arquivadas: `user` e `equipe_membros` não se apagam, então a execução anterior fica com o
// e-mail trocado por um arquivado. `E2E_SESSAO_RECEPCAO`: o 2FA de teste (o segredo da E2E_DOCS, `Secret.fromUTF8` no spec),
// a linha de equipe_membros ativa (gravada pela sessão `nutri` com o ator) e o aceite do termo em vigor. Copiadas no spec.
export const E2E_SESSAO_NUTRI = { email: 'sessao-nutri-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Nutri Sessão E2E' };
export const E2E_SESSAO_RECEPCAO = { email: 'sessao-recepcao-e2e@nutridebby.test', password: 'Nutri2026segura', totp: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', nome: 'Recepção Sessão E2E' };
{
  const [t] = await db
    .insert(tenants)
    .values({ slug: `e2e-sessao-${sufixo}`, nomeExibicao: 'Consultório Sessão E2E', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() })
    .returning({ id: tenants.id });
  for (const cred of [E2E_SESSAO_NUTRI, E2E_SESSAO_RECEPCAO]) {
    const [anterior] = await db.select({ id: user.id }).from(user).where(eq(user.email, cred.email));
    if (anterior) await db.update(user).set({ email: `sessao-arquivada-${anterior.id}@nutridebby.test` }).where(eq(user.id, anterior.id));
  }
  const nutriId = randomUUID();
  const recepcaoId = randomUUID();
  await db.insert(user).values({ id: nutriId, name: E2E_SESSAO_NUTRI.nome, email: E2E_SESSAO_NUTRI.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: await hashPassword(E2E_SESSAO_NUTRI.password) });
  await db.insert(user).values({ id: recepcaoId, name: E2E_SESSAO_RECEPCAO.nome, email: E2E_SESSAO_RECEPCAO.email, emailVerified: true, appRole: 'recepcao', tenantId: t.id, twoFactorEnabled: true, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: recepcaoId, accountId: recepcaoId, providerId: 'credential', password: await hashPassword(E2E_SESSAO_RECEPCAO.password) });
  await db.insert(twoFactor).values({
    id: randomUUID(),
    userId: recepcaoId,
    verified: true,
    secret: await symmetricEncrypt({ key: chave, data: E2E_SESSAO_RECEPCAO.totp }),
    backupCodes: await symmetricEncrypt({ key: chave, data: JSON.stringify([]) }),
  });
  await withTenant(
    { tenantId: t.id, role: 'nutri', actorUserId: nutriId },
    (tx) => tx.insert(equipeMembros).values({ tenantId: t.id, userId: recepcaoId, papel: 'recepcao', financeiro: false, convidadaPor: nutriId }),
    db,
  );
  await db.insert(consents).values({ userId: recepcaoId, tenantId: t.id, termoVersao: SIGILO_EQUIPE_TERMO, ip: null });
}

// Plano 26 (T7, RE-D69): o primeiro acesso da recepção (e2e/equipe-primeiro-acesso.spec.ts) num consultório NOVO por
// execução, com o DPA aceito e uma nutricionista sem senha (só o ator do convite), e o convite criado pelo módulo da Equipe
// (`convidarRecepcao`, a mesma transação da tela) para um e-mail novo por execução: com um e-mail fixo, a 2ª execução cairia
// em "Este e-mail já tem uma conta" (equipe_membros.user_id é NO ACTION, com o DELETE revogado), e o consultório principal
// já tem E2E_RECEPCAO e E2E_RECEPCAO_FIN. O spec acha o convite pelo assunto (o nome do consultório é fixo; o mais novo é o
// desta execução). Os consultórios das execuções anteriores ficam no banco, com as contas deles.
export const E2E_EQUIPE_NOVA = { consultorio: 'Consultório Equipe Nova E2E', nome: 'Recepção Nova E2E' };
{
  const [t] = await db
    .insert(tenants)
    .values({ slug: `e2e-equipe-nova-${sufixo}`, nomeExibicao: E2E_EQUIPE_NOVA.consultorio, dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date() })
    .returning({ id: tenants.id });
  const ator = randomUUID();
  await db.insert(user).values({ id: ator, name: 'Nutri Equipe Nova E2E', email: `e2e-equipe-nova-nutri-${sufixo}@nutridebby.test`, emailVerified: true, appRole: 'nutri', tenantId: t.id });
  await convidarRecepcao(
    { tenantId: t.id, role: 'nutri', actorUserId: ator, ip: null },
    { nome: E2E_EQUIPE_NOVA.nome, email: `recepcao-nova-${sufixo}@nutridebby.test`, financeiro: false },
    { db },
  );
}
// Plano 25 (T6b): a segunda paciente do chat, com conta e SEM a conversa liberada — o E2E libera pela tela ("Liberar
// conversa"), envia e vê o "Lida" depois que ela abre o app. Conta reaproveitada; os vínculos dos consultórios do chat das
// execuções anteriores vão para "arquivado", como os da primeira.
export const E2E_CHAT_PACIENTE_2 = { email: 'chat-paciente-2-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente Chat Dois E2E' };
const senhaChat2 = await hashPassword(E2E_CHAT_PACIENTE_2.password);
const [jaChat2] = await db.select({ id: user.id }).from(user).where(eq(user.email, E2E_CHAT_PACIENTE_2.email));
const chatPaciente2UserId = jaChat2?.id ?? randomUUID();
if (jaChat2) {
  await db.update(account).set({ password: senhaChat2 }).where(eq(account.userId, chatPaciente2UserId));
} else {
  await db.insert(user).values({ id: chatPaciente2UserId, name: E2E_CHAT_PACIENTE_2.nome, email: E2E_CHAT_PACIENTE_2.email, emailVerified: true, appRole: 'paciente' });
  await db.insert(account).values({ id: randomUUID(), userId: chatPaciente2UserId, accountId: chatPaciente2UserId, providerId: 'credential', password: senhaChat2 });
}
for (const { id: tenantId } of chatsAntigos) {
  await withTenant(
    { tenantId, role: 'worker' },
    (tx) => tx.update(patients).set({ status: 'arquivado', updatedAt: new Date() }).where(and(eq(patients.userId, chatPaciente2UserId), eq(patients.status, 'ativo'))),
    db,
  );
}
await db.insert(consents).values({ userId: chatPaciente2UserId, tenantId: consultorioChat.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
await withTenant(
  ctxChatNutri,
  (tx) =>
    tx
      .insert(patients)
      .values({ tenantId: consultorioChat.id, userId: chatPaciente2UserId, nome: E2E_CHAT_PACIENTE_2.nome, dataNascimento: '1988-09-03', sexo: 'M', email: E2E_CHAT_PACIENTE_2.email }),
  db,
);

// Plano 23 (T8, US-407 a US-409): os pedidos de consulta no E2E, em consultórios PRÓPRIOS — a chave "Confirmar os pedidos
// antes de marcar" vale para o consultório inteiro, e ligá-la no "Consultório E2E" faria as specs que rodam ao mesmo tempo
// (agenda.spec, portal.spec, acessibilidade) marcarem pedidos em vez de consultas. Dois consultórios, achados pelo slug e
// reaproveitados: `e2e-pedidos` (o agenda-2.spec liga a chave, pede, aceita, recusa e desiste) começa a cada execução com a
// chave DESLIGADA e sem pedido nem consulta; `e2e-pedidos-axe` (só leitura: o axe da fila, da recusa aberta, do portal com
// pedido e do link da pessoa nova) começa com a chave LIGADA, um pedido da paciente com conta e uma pessoa nova aguardando
// com o token fixo abaixo. Horários de domingo a sábado, 07:00–19:00, no "Consultório" de cada um. As specs copiam as
// credenciais e o token (importar este arquivo roda o seed). IPs do bloco 10.9.23.10–.29 com os limites zerados.
export const E2E_PEDIDOS = { email: 'pedidos-e2e@nutridebby.test', password: 'Nutri2026segura', slug: 'e2e-pedidos' };
export const E2E_PEDIDOS_PACIENTE = { email: 'pedidos-paciente-e2e@nutridebby.test', password: 'Paciente2026segura', nome: 'Paula Pedidos Semente' };
export const E2E_PEDIDOS_AXE = { email: 'pedidos-axe-e2e@nutridebby.test', password: 'Nutri2026segura', slug: 'e2e-pedidos-axe', token: 'e2ePedidoAxeTokenFixoDoLinkDeDesistencia012' };
export const E2E_PEDIDOS_AXE_PACIENTE = { email: 'pedidos-axe-paciente-e2e@nutridebby.test', password: 'Paciente2026segura', nome: 'Pia Pedido Semente' };
{
  const { appointments, availabilityRules, publicBookingRequests } = await import('@/db/schema');
  const { paraInstante } = await import('@/modules/agenda/fuso');
  const { hojeNoFuso, somarDias } = await import('@/modules/pacientes/datas');
  const { sha256 } = await import('@/lib/crypto');
  const SP = 'America/Sao_Paulo';
  for (const [cred, paciente, nomeExibicao, ligada] of [
    [E2E_PEDIDOS, E2E_PEDIDOS_PACIENTE, 'Consultório Pedidos E2E', false],
    [E2E_PEDIDOS_AXE, E2E_PEDIDOS_AXE_PACIENTE, 'Consultório Pedidos Axe E2E', true],
  ] as const) {
    const perfil = { dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), agendamentoPublicoAtivo: true, enderecoConsultorio: 'Rua dos Pedidos E2E, 23', crn: 'CRN-3 23023', nomeProfissional: `${nomeExibicao} Nutri`, antecedenciaMinH: 12, agendaConfirmarPedidos: false };
    const [t] = await db
      .insert(tenants)
      .values({ slug: cred.slug, nomeExibicao, ...perfil })
      .onConflictDoUpdate({ target: tenants.slug, set: { status: 'ativa', nomeExibicao, ...perfil } })
      .returning({ id: tenants.id });
    // a nutricionista, recriada como a E2E_NUTRI (manual visto, tema padrão)
    await db.delete(user).where(eq(user.email, cred.email));
    const nutriPedidosId = randomUUID();
    await db.insert(user).values({ id: nutriPedidosId, name: `Nutri ${nomeExibicao}`, email: cred.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
    await db.insert(account).values({ id: randomUUID(), userId: nutriPedidosId, accountId: nutriPedidosId, providerId: 'credential', password: await hashPassword(cred.password) });
    const ctxPedidos: TenantContext = { tenantId: t.id, role: 'nutri', actorUserId: nutriPedidosId };
    // a agenda vazia e os pacientes das execuções anteriores arquivados (filhas antes das mães; sem Financeiro aqui)
    await withTenant({ tenantId: t.id, role: 'worker' }, async (tx) => {
      await tx.execute(sql`update consultations set appointment_id = null where appointment_id is not null`);
      for (const tabela of ['public_booking_requests', 'notifications', 'appointments', 'availability_blocks', 'availability_rules']) await tx.execute(sql`delete from ${sql.identifier(tabela)}`);
      await tx.execute(sql`update patients set status = 'arquivado', updated_at = now() where status = 'ativo'`);
    }, db);
    // o "Consultório" principal (o primeiro acesso o criaria, AG-D45) e os horários da semana inteira nele
    const localId = await withTenant(ctxPedidos, async (tx) => {
      const [ja] = await tx.select({ id: locaisAtendimento.id }).from(locaisAtendimento).where(eq(locaisAtendimento.nome, 'Consultório')).limit(1);
      const estado = { nome: 'Consultório', endereco: perfil.enderecoConsultorio, cidade: 'Recife', mostrarEndereco: true, linkSala: null, principal: true, agendamentoOnline: true, arquivadoEm: null, updatedAt: new Date() };
      if (ja) {
        await tx.update(locaisAtendimento).set(estado).where(eq(locaisAtendimento.id, ja.id));
        return ja.id;
      }
      const [novo] = await tx.insert(locaisAtendimento).values({ tenantId: t.id, tipo: 'presencial', ...estado }).returning({ id: locaisAtendimento.id });
      return novo.id;
    }, db);
    await withTenant(ctxPedidos, (tx) =>
      tx.insert(availabilityRules).values([0, 1, 2, 3, 4, 5, 6].map((diaSemana) => ({ tenantId: t.id, diaSemana, inicio: '07:00', fim: '19:00', duracaoMin: 60, modalidade: 'presencial', localId }))),
    db);
    // a paciente com conta (o termo do app aceito: `consents` é só de inclusão, a conta fica e só ganha a senha de novo)
    const senha = await hashPassword(paciente.password);
    const [existe] = await db.select({ id: user.id }).from(user).where(eq(user.email, paciente.email));
    const pacienteUserId = existe?.id ?? randomUUID();
    if (existe) await db.update(account).set({ password: senha }).where(eq(account.userId, pacienteUserId));
    else {
      await db.insert(user).values({ id: pacienteUserId, name: paciente.nome, email: paciente.email, emailVerified: true, appRole: 'paciente' });
      await db.insert(account).values({ id: randomUUID(), userId: pacienteUserId, accountId: pacienteUserId, providerId: 'credential', password: senha });
    }
    const [linha] = await withTenant({ tenantId: t.id, role: 'worker' }, (tx) =>
      tx
        .insert(patients)
        .values({ tenantId: t.id, userId: pacienteUserId, nome: paciente.nome, dataNascimento: '1990-03-15', sexo: 'F', email: paciente.email })
        .onConflictDoUpdate({ target: [patients.tenantId, patients.email], set: { userId: pacienteUserId, nome: paciente.nome, status: 'ativo', updatedAt: new Date() } })
        .returning({ id: patients.id }),
    db);
    await db.insert(consents).values({ userId: pacienteUserId, tenantId: t.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
    if (!ligada) continue;
    // e2e-pedidos-axe: a chave ligada pela equipe (o gatilho só deixa a equipe e o contexto vazio), o pedido da paciente
    // (o gatilho o grava `solicitada`, na sessão dela) e a pessoa nova aguardando com o token fixo — daqui a 10 e 11 dias
    await withTenant(ctxPedidos, (tx) => tx.update(tenants).set({ agendaConfirmarPedidos: true }).where(eq(tenants.id, t.id)), db);
    const dia = (n: number) => somarDias(hojeNoFuso(SP), n);
    const inicioPedido = paraInstante(dia(10), '10:00', SP)!;
    const [pedido] = await withTenant({ tenantId: t.id, role: 'paciente', patientId: linha.id, actorUserId: pacienteUserId }, (tx) =>
      tx
        .insert(appointments)
        .values({ tenantId: t.id, patientId: linha.id, inicio: inicioPedido, fim: new Date(inicioPedido.getTime() + 3_600_000), modalidade: 'presencial', origem: 'paciente', localId })
        .returning({ status: appointments.status }),
    db);
    if (pedido.status !== 'solicitada') throw new Error('semente do E2E: o pedido da paciente não nasceu solicitada');
    const inicioNova = paraInstante(dia(11), '10:00', SP)!;
    const agora = new Date();
    await withTenant(ctxPedidos, (tx) =>
      tx.insert(publicBookingRequests).values({
        id: randomUUID(), tenantId: t.id, tokenHash: sha256(E2E_PEDIDOS_AXE.token), codigoHash: 'semente', email: 'nina-nova-axe-e2e@nutridebby.test', nome: 'Nina Nova Semente',
        inicio: inicioNova, fim: new Date(inicioNova.getTime() + 3_600_000), modalidade: 'presencial', localId, termoVersao: TERMO_PACIENTE,
        expiraEm: new Date(agora.getTime() + 10 * 60_000), verificadoEm: agora, aguardandoDesde: agora,
      }),
    db);
  }
  for (let i = 10; i <= 29; i++) {
    await liberarLimite(db, chaveDoLimite('ip', `10.9.23.${i}`));
    await liberarLimite(db, chaveDoLimite('pedido-link-ip', `10.9.23.${i}`));
  }
}

// Plano 23 (T10, US-412 a US-414): os aniversariantes no E2E, em consultórios PRÓPRIOS (a lista e o Início contam todo o
// consultório). `e2e-aniversario` (o agenda-2.spec: a paciente com conta autoriza no portal, a nutricionista manda, o e-mail
// chega ao Mailpit e a paciente sai pelo link): "Ana Aniversário Semente", com conta, faz aniversário HOJE (no fuso de São
// Paulo), sem mensagem do ano — a autorização fica como a execução anterior deixou (a tabela é só de inclusão; a spec
// retira antes, se precisar). `e2e-aniversario-axe` (só leitura: o axe da lista com a prévia aberta e o da página de saída):
// "Lara Saída Semente" (hoje, autorizada, com a mensagem do ano agendada para agora — o worker a manda e o axe abre o link do
// e-mail), "Caio Prévia Semente" (último dia do mês, autorizado, com telefone: "Pode receber" e "Abrir no WhatsApp"), "Duda
// Menor Semente" (hoje, 11 anos) e "Eva Sem Autorização Semente" (hoje). A cada execução: as mensagens apagadas e os
// pacientes de antes arquivados. IPs do bloco 10.9.23.30–.39 com os limites zerados; o balde de saída dos tokens também.
export const E2E_ANIVERSARIO = { email: 'aniversario-e2e@nutridebby.test', password: 'Nutri2026segura', slug: 'e2e-aniversario' };
export const E2E_ANIVERSARIO_PACIENTE = { email: 'aniversario-paciente-e2e@nutridebby.test', password: 'Paciente2026segura', nome: 'Ana Aniversário Semente' };
export const E2E_ANIVERSARIO_AXE = { email: 'aniversario-axe-e2e@nutridebby.test', password: 'Nutri2026segura', slug: 'e2e-aniversario-axe' };
export const E2E_ANIVERSARIO_AXE_SAIDA = { email: 'aniversario-saida-axe-e2e@nutridebby.test', nome: 'Lara Saída Semente' };
{
  const { aniversarioAutorizacoes, notifications } = await import('@/db/schema');
  const { assinarLinkDeSaida } = await import('@/modules/agenda/aniversario-link');
  const { hojeNoFuso: hojeSP } = await import('@/modules/pacientes/datas');
  const SP = 'America/Sao_Paulo';
  const hoje = hojeSP(SP);
  const md = hoje.slice(5);
  const [ano, mes] = hoje.split('-').map(Number);
  const fimDoMes = new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
  // 29/02 só existe em ano bissexto: o nascimento de quem faz aniversário hoje (ou no último dia de fevereiro) também
  const nascido = (anoBase: number, diaMes: string) => `${diaMes === '02-29' ? anoBase - (anoBase % 4) : anoBase}-${diaMes}`;
  for (const [cred, nomeExibicao, axe] of [
    [E2E_ANIVERSARIO, 'Consultório Aniversário E2E', false],
    [E2E_ANIVERSARIO_AXE, 'Consultório Aniversário Axe E2E', true],
  ] as const) {
    const perfil = { dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), enderecoConsultorio: 'Rua dos Aniversários E2E, 23', crn: 'CRN-3 23010', nomeProfissional: `Débora ${axe ? 'Axe' : 'Aniversário'} E2E` };
    const [t] = await db
      .insert(tenants)
      .values({ slug: cred.slug, nomeExibicao, ...perfil })
      .onConflictDoUpdate({ target: tenants.slug, set: { status: 'ativa', nomeExibicao, ...perfil } })
      .returning({ id: tenants.id });
    await db.delete(user).where(eq(user.email, cred.email));
    const nutriId = randomUUID();
    await db.insert(user).values({ id: nutriId, name: `Nutri ${nomeExibicao}`, email: cred.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
    await db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: await hashPassword(cred.password) });
    const ctxAniv: TenantContext = { tenantId: t.id, role: 'nutri', actorUserId: nutriId };
    // as mensagens apagadas (o ano livre de novo) e os pacientes das execuções anteriores arquivados
    await withTenant({ tenantId: t.id, role: 'worker' }, async (tx) => {
      await tx.delete(notifications);
      await tx.execute(sql`update patients set status = 'arquivado', updated_at = now() where status = 'ativo'`);
    }, db);
    const paciente = async (p: { nome: string; email: string; dataNascimento: string; telefoneE164?: string; userId?: string }) => {
      const [linha] = await withTenant({ tenantId: t.id, role: 'worker' }, (tx) =>
        tx
          .insert(patients)
          .values({ tenantId: t.id, sexo: 'F', ...p })
          .onConflictDoUpdate({ target: [patients.tenantId, patients.email], set: { nome: p.nome, dataNascimento: p.dataNascimento, telefoneE164: p.telefoneE164 ?? null, userId: p.userId ?? null, status: 'ativo', updatedAt: new Date() } })
          .returning({ id: patients.id }),
      db);
      return linha.id;
    };
    /** A autorização da nutricionista, se o último evento não for `autorizou` (a tabela é só de inclusão). */
    const autorizar = async (patientId: string) =>
      withTenant(ctxAniv, async (tx) => {
        const [ultimo] = await tx.select({ evento: aniversarioAutorizacoes.evento }).from(aniversarioAutorizacoes).where(eq(aniversarioAutorizacoes.patientId, patientId)).orderBy(sql`${aniversarioAutorizacoes.registradoEm} desc`).limit(1);
        if (ultimo?.evento !== 'autorizou') await tx.insert(aniversarioAutorizacoes).values({ tenantId: t.id, patientId, evento: 'autorizou', origem: 'nutri', forma: 'escrito', registradoPor: nutriId });
      }, db);
    const liberarSaida = (patientId: string) => liberarLimite(db, chaveDoLimite('aniversario-sair', assinarLinkDeSaida({ tenantId: t.id, patientId })));
    if (!axe) {
      // a paciente com conta (o termo do app aceito), como a dos pedidos
      const paci = E2E_ANIVERSARIO_PACIENTE;
      const senha = await hashPassword(paci.password);
      const [existe] = await db.select({ id: user.id }).from(user).where(eq(user.email, paci.email));
      const userId = existe?.id ?? randomUUID();
      if (existe) await db.update(account).set({ password: senha }).where(eq(account.userId, userId));
      else {
        await db.insert(user).values({ id: userId, name: paci.nome, email: paci.email, emailVerified: true, appRole: 'paciente' });
        await db.insert(account).values({ id: randomUUID(), userId, accountId: userId, providerId: 'credential', password: senha });
      }
      const ana = await paciente({ nome: paci.nome, email: paci.email, dataNascimento: nascido(1990, md), userId });
      await db.insert(consents).values({ userId, tenantId: t.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
      await liberarSaida(ana);
      continue;
    }
    const lara = await paciente({ nome: E2E_ANIVERSARIO_AXE_SAIDA.nome, email: E2E_ANIVERSARIO_AXE_SAIDA.email, dataNascimento: nascido(1985, md) });
    const caio = await paciente({ nome: 'Caio Prévia Semente', email: 'caio-previa-axe-e2e@nutridebby.test', dataNascimento: nascido(1988, fimDoMes.slice(5)), telefoneE164: '+5581988887777' });
    await paciente({ nome: 'Duda Menor Semente', email: 'duda-menor-axe-e2e@nutridebby.test', dataNascimento: nascido(ano - 11, md) });
    await paciente({ nome: 'Eva Sem Autorização Semente', email: 'eva-sem-axe-e2e@nutridebby.test', dataNascimento: nascido(1979, md) });
    for (const id of [lara, caio]) await autorizar(id);
    // a mensagem do ano da Lara, para agora: o worker a manda (RN-431 reconferida no envio) e o axe abre o link do e-mail
    await withTenant(ctxAniv, (tx) => tx.insert(notifications).values({ tenantId: t.id, patientId: lara, tipo: 'aniversario', canal: 'email', agendadaPara: new Date() }), db);
    await liberarSaida(lara);
  }
  for (let i = 30; i <= 39; i++) await liberarLimite(db, chaveDoLimite('ip', `10.9.23.${i}`));
}
// Plano 25 (T9, US-447; RLS Minor 10): a paciente da dúvida da IA Nutri, NOVA a cada execução no consultório novo do chat
// (reaproveitar um consultório deixaria a conversa liberada para sempre: DELETE revogado, liberação imutável). Conta
// reaproveitada (consents é só de inclusão; os vínculos das execuções anteriores vão para "arquivado", como os das outras).
// Tudo pelas sessões de sempre: a `nutri` libera a conversa (com a forma do TCLE) e a IA Nutri; a da paciente aceita o termo
// da IA Nutri; o `worker` grava as perguntas encaminhadas à nutricionista (como o job da IA Nutri e o mensagemNoBanco dos
// testes) — uma para o fluxo com JS, outra para o sem JS e, desde a rodada da T9, uma com sinal de risco (CH-D82).
export const E2E_CHAT_DUVIDA = { email: 'chat-duvida-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente Dúvida E2E' };
const senhaDuvida = await hashPassword(E2E_CHAT_DUVIDA.password);
const [jaDuvida] = await db.select({ id: user.id }).from(user).where(eq(user.email, E2E_CHAT_DUVIDA.email));
const duvidaUserId = jaDuvida?.id ?? randomUUID();
if (jaDuvida) {
  await db.update(account).set({ password: senhaDuvida }).where(eq(account.userId, duvidaUserId));
} else {
  await db.insert(user).values({ id: duvidaUserId, name: E2E_CHAT_DUVIDA.nome, email: E2E_CHAT_DUVIDA.email, emailVerified: true, appRole: 'paciente' });
  await db.insert(account).values({ id: randomUUID(), userId: duvidaUserId, accountId: duvidaUserId, providerId: 'credential', password: senhaDuvida });
}
for (const { id: tenantId } of chatsAntigos) {
  await withTenant(
    { tenantId, role: 'worker' },
    (tx) => tx.update(patients).set({ status: 'arquivado', updatedAt: new Date() }).where(and(eq(patients.userId, duvidaUserId), eq(patients.status, 'ativo'))),
    db,
  );
}
await db.insert(consents).values({ userId: duvidaUserId, tenantId: consultorioChat.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
const duvidaPacienteId = await withTenant(
  ctxChatNutri,
  async (tx) => {
    const [p] = await tx
      .insert(patients)
      .values({ tenantId: consultorioChat.id, userId: duvidaUserId, nome: E2E_CHAT_DUVIDA.nome, dataNascimento: '1992-02-20', sexo: 'F', email: E2E_CHAT_DUVIDA.email })
      .returning({ id: patients.id });
    await tx.execute(sql`insert into chat_conversas (tenant_id, patient_id, liberada_em, liberada_por, tcle_forma)
                         values (${consultorioChat.id}, ${p.id}, now(), ${chatNutriId}, 'termo_assinado')`);
    await tx.insert(iaNutriParticipacoes).values({ tenantId: consultorioChat.id, patientId: p.id, liberadaEm: new Date(), liberadaPor: chatNutriId });
    return p.id;
  },
  db,
);
await withTenant(
  { tenantId: consultorioChat.id, role: 'paciente', patientId: duvidaPacienteId, actorUserId: duvidaUserId },
  (tx) => tx.insert(iaNutriConsentimentos).values({ tenantId: consultorioChat.id, patientId: duvidaPacienteId, evento: 'aceite', versao: IA_NUTRI_TERMO_VERSAO, destino: destinoIa, canal: 'app', registradoPor: duvidaUserId }),
  db,
);
await withTenant(
  { tenantId: consultorioChat.id, role: 'worker' },
  async (tx) => {
    const agora = new Date();
    // rodada da T9 (CH-D82): a terceira, com o selo "Sinal de risco" (a resposta pela conversa não a tira da fila)
    const duvidas: { texto: string; risco?: 'transtorno_alimentar' }[] = [
      { texto: 'Posso trocar o arroz do almoço por batata-doce?' },
      { texto: 'Posso tomar café depois do jantar?' },
      { texto: 'Tenho vomitado depois de comer.', risco: 'transtorno_alimentar' },
    ];
    await tx.insert(iaNutriMensagens).values(
      duvidas.map(({ texto, risco }, k) => ({
        tenantId: consultorioChat.id, patientId: duvidaPacienteId, sessaoInicio: agora, autor: 'paciente', texto, status: 'respondida', risco: risco ?? null,
        encaminhadaEm: agora, contouNoLimite: true, expiraEm: new Date(agora.getTime() + RETENCAO_DIAS * 86_400_000), createdAt: new Date(agora.getTime() + k),
      })),
    );
  },
  db,
);

// Plano 25 (T10, US-448): a paciente do recado e um paciente sem app, os dois com a etiqueta "Avisos E2E", no consultório
// novo do chat (a cada execução: um recado não se apaga, e o teto é de 10 por dia por consultório). Conta reaproveitada, com
// os vínculos antigos arquivados, como as outras. O E2E manda o recado pela etiqueta: "Vai para 1 paciente no app." e
// "1 paciente sem acesso ao app não recebe.".
export const E2E_CHAT_RECADO = { email: 'chat-recado-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Paciente Recado E2E' };
const senhaRecado = await hashPassword(E2E_CHAT_RECADO.password);
const [jaRecado] = await db.select({ id: user.id }).from(user).where(eq(user.email, E2E_CHAT_RECADO.email));
const recadoUserId = jaRecado?.id ?? randomUUID();
if (jaRecado) {
  await db.update(account).set({ password: senhaRecado }).where(eq(account.userId, recadoUserId));
} else {
  await db.insert(user).values({ id: recadoUserId, name: E2E_CHAT_RECADO.nome, email: E2E_CHAT_RECADO.email, emailVerified: true, appRole: 'paciente' });
  await db.insert(account).values({ id: randomUUID(), userId: recadoUserId, accountId: recadoUserId, providerId: 'credential', password: senhaRecado });
}
for (const { id: tenantId } of chatsAntigos) {
  await withTenant(
    { tenantId, role: 'worker' },
    (tx) => tx.update(patients).set({ status: 'arquivado', updatedAt: new Date() }).where(and(eq(patients.userId, recadoUserId), eq(patients.status, 'ativo'))),
    db,
  );
}
await db.insert(consents).values({ userId: recadoUserId, tenantId: consultorioChat.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
await withTenant(
  ctxChatNutri,
  async (tx) => {
    const [comApp] = await tx
      .insert(patients)
      .values({ tenantId: consultorioChat.id, userId: recadoUserId, nome: E2E_CHAT_RECADO.nome, dataNascimento: '1987-07-07', sexo: 'F', email: E2E_CHAT_RECADO.email })
      .returning({ id: patients.id });
    const [semApp] = await tx
      .insert(patients)
      .values({ tenantId: consultorioChat.id, nome: 'Paciente Sem App E2E', dataNascimento: '1980-05-05', sexo: 'M', email: `sem-app-${sufixo}@nutridebby.test` })
      .returning({ id: patients.id });
    const [tag] = await tx.insert(patientTags).values({ tenantId: consultorioChat.id, nome: 'Avisos E2E' }).returning({ id: patientTags.id });
    await tx.insert(patientTagLinks).values([comApp.id, semApp.id].map((patientId) => ({ tenantId: consultorioChat.id, patientId, tagId: tag.id })));
  },
  db,
);
// Plano 28 (SP-D72, T4c): o consultório `e2e-site`, semeado pelas sessões de cada papel — a nutricionista grava o site, os
// pacientes, as consultas `realizada`, a publicação e a resposta; cada paciente dá a própria opinião (o gatilho
// opinioes_regras recusa o `worker`, e a sessão da aplicação não tem o contexto vazio). Repetível no banco de dev
// reaproveitado: o consultório e os pacientes são achados pelo slug e pelo e-mail; a linha do site volta ao estado de partida a
// cada execução (a foto sai antes, por removerFotoDoSite, regra 9); a consulta e a opinião só entram se o
// paciente ainda não tiver; a publicação e a resposta voltam ao estado de cada paciente.
const AUTORIZACAO_DA_SEMENTE = AUTORIZACAO_OPINIAO_VERSAO; // T7: a versão vigente do texto do módulo (o que a tela mostra)
const PERFIL_DO_SITE = { crn: 'CRN-3 28028', nomeProfissional: 'Nutri Site E2E da Silva', agendamentoPublicoAtivo: true, enderecoConsultorio: 'Rua do Site E2E, 28' };
const [consultorioSite] = await db
  .insert(tenants)
  .values({ slug: 'e2e-site', nomeExibicao: 'Consultório Site E2E', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), ...PERFIL_DO_SITE })
  .onConflictDoUpdate({ target: tenants.slug, set: { status: 'ativa', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), ...PERFIL_DO_SITE } })
  .returning({ id: tenants.id });
await db.delete(user).where(eq(user.email, E2E_SITE.email));
const siteNutriId = randomUUID();
await db.insert(user).values({ id: siteNutriId, name: 'Nutri Site E2E', email: E2E_SITE.email, emailVerified: true, appRole: 'nutri', tenantId: consultorioSite.id, guia: TUDO_VISTO, tema: 'sistema' });
await db.insert(account).values({ id: randomUUID(), userId: siteNutriId, accountId: siteNutriId, providerId: 'credential', password: await hashPassword(E2E_SITE.password) });
const ctxSite: TenantContext = { tenantId: consultorioSite.id, role: 'nutri', actorUserId: siteNutriId };
// T5: a foto que o E2E da T9b trocar sai antes de a linha voltar ao estado de partida (regra 9; a partida é sem foto)
await removerFotoDoSite(ctxSite, { db });
const agoraDoSite = new Date();
const SITE_DE_PARTIDA = {
  publicadoEm: agoraDoSite,
  indexavel: false,
  estilo: 'claro' as const,
  chamada: 'Nutrição sem complicação',
  apresentacao: 'Atendimento de nutrição para a rotina de cada paciente, no consultório e on-line.',
  areasAtuacao: ['Nutrição clínica', 'Reeducação alimentar'],
  formacao: ['Graduação em Nutrição'],
  linkInstagram: null, linkFacebook: null, linkTiktok: null, linkYoutube: null, linkLinkedin: null, linkSite: null,
  mostrarEmail: false, mostrarTelefone: false, mostrarWhatsapp: false, mostrarLocais: true,
  opinioesAtivas: true,
  opinioesNoSite: true,
  opinioesAvisoLidoEm: agoraDoSite,
  updatedAt: agoraDoSite,
};
await withTenant(
  ctxSite,
  (tx) => tx.insert(siteProfissional).values({ tenantId: consultorioSite.id, ...SITE_DE_PARTIDA }).onConflictDoUpdate({ target: siteProfissional.tenantId, set: SITE_DE_PARTIDA }),
  db,
);
type PacienteDoSite = { email: string; password: string; nome: string };
type EstadoDoSite = { nascimento: 'adulto' | 'menor' | 'nenhum'; atendimento: boolean; opiniao?: { nota: number; comentario: string | null; publicar: boolean; resposta: string | null } };
const PACIENTES_DO_SITE: [PacienteDoSite, EstadoDoSite][] = [
  [E2E_SITE_PACIENTES.formulario, { nascimento: 'adulto', atendimento: true }],
  [E2E_SITE_PACIENTES.publicada, { nascimento: 'adulto', atendimento: true, opiniao: { nota: 5, comentario: 'Atendimento atencioso e explicações claras.', publicar: true, resposta: null } }],
  [E2E_SITE_PACIENTES.respondida, { nascimento: 'adulto', atendimento: true, opiniao: { nota: 4, comentario: 'Gostei das orientações para a semana.', publicar: true, resposta: 'Obrigada pela confiança!' } }],
  [E2E_SITE_PACIENTES.semAtendimento, { nascimento: 'adulto', atendimento: false }],
  [E2E_SITE_PACIENTES.menor, { nascimento: 'menor', atendimento: true }],
  [E2E_SITE_PACIENTES.semNascimento, { nascimento: 'nenhum', atendimento: true }],
  ...E2E_SITE_MEDIA.map((m, k): [PacienteDoSite, EstadoDoSite] => [m, { nascimento: 'adulto', atendimento: true, opiniao: { nota: [5, 4, 5, 3, 4][k], comentario: null, publicar: false, resposta: null } }]),
];
for (const [k, [cred, estado]] of PACIENTES_DO_SITE.entries()) {
  const senha = await hashPassword(cred.password);
  const [ja] = await db.select({ id: user.id }).from(user).where(eq(user.email, cred.email));
  const userId = ja?.id ?? randomUUID();
  if (ja) {
    await db.update(account).set({ password: senha }).where(eq(account.userId, userId));
  } else {
    await db.insert(user).values({ id: userId, name: cred.nome, email: cred.email, emailVerified: true, appRole: 'paciente' });
    await db.insert(account).values({ id: randomUUID(), userId, accountId: userId, providerId: 'credential', password: senha });
  }
  await db.insert(consents).values({ userId, tenantId: consultorioSite.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
  // 16 anos no dia, no fuso do consultório (refeito a cada execução: o "menor" não fica maior com o banco reaproveitado)
  const nascimento =
    estado.nascimento === 'adulto'
      ? '1990-01-01'
      : estado.nascimento === 'menor'
        ? sql<string>`((now() at time zone (select fuso from tenants where id = ${consultorioSite.id}))::date - interval '16 years')::date`
        : null;
  // sem data de nascimento só com origem `agendamento_publico` (CHECK patients_nascimento_e_sexo)
  const origem = estado.nascimento === 'nenhum' ? 'agendamento_publico' : 'nutri';
  const patientId = await withTenant(
    ctxSite,
    async (tx) => {
      const [p] = await tx
        .insert(patients)
        .values({ tenantId: consultorioSite.id, userId, nome: cred.nome, dataNascimento: nascimento, sexo: 'F', email: cred.email, origem })
        .onConflictDoUpdate({ target: [patients.tenantId, patients.email], set: { userId, nome: cred.nome, dataNascimento: nascimento, status: 'ativo', updatedAt: new Date() } })
        .returning({ id: patients.id });
      if (estado.atendimento) {
        const [feita] = await tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.patientId, p.id), eq(appointments.status, 'realizada'))).limit(1);
        if (!feita) {
          // um dia por paciente, no passado recente (o convite do mural vale 14 dias depois da consulta, RN-578)
          const inicio = new Date(Date.UTC(agoraDoSite.getUTCFullYear(), agoraDoSite.getUTCMonth(), agoraDoSite.getUTCDate() - 2 - k, 13));
          await tx.insert(appointments).values({ tenantId: consultorioSite.id, patientId: p.id, inicio, fim: new Date(inicio.getTime() + 3_600_000), modalidade: 'presencial', origem: 'nutri', status: 'realizada', presencaEm: inicio });
        }
      }
      return p.id;
    },
    db,
  );
  if (!estado.opiniao) continue;
  const { nota, comentario, publicar, resposta } = estado.opiniao;
  const ctxPaciente: TenantContext = { tenantId: consultorioSite.id, role: 'paciente', patientId, actorUserId: userId };
  await withTenant(
    ctxPaciente,
    async (tx) => {
      const [tem] = await tx.select({ id: opinioes.id }).from(opinioes).where(eq(opinioes.patientId, patientId));
      if (!tem) {
        await tx.insert(opinioes).values({
          tenantId: consultorioSite.id, patientId, nota, comentario, mostrarComo: 'iniciais', nomeNoSite: cred.nome.split(' ')[0] + ' ' + cred.nome.split(' ').at(-1)![0] + '.',
          autorizacaoVersao: publicar ? AUTORIZACAO_DA_SEMENTE : null,
        });
      }
    },
    db,
  );
  await withTenant(
    ctxSite,
    async (tx) => {
      const [o] = await tx.select({ id: opinioes.id, situacao: opinioes.situacao, autorizada: opinioes.autorizouPublicarEm, resposta: opinioes.resposta }).from(opinioes).where(eq(opinioes.patientId, patientId));
      if (publicar && o.autorizada && o.situacao !== 'publicada') await tx.update(opinioes).set({ situacao: 'publicada' }).where(eq(opinioes.id, o.id));
      if (o.resposta !== resposta) await tx.update(opinioes).set({ resposta }).where(eq(opinioes.id, o.id));
    },
    db,
  );
}

// Plano 28 (T9c): o consultório `e2e-site-portal` (E2E_SITE_PORTAL), mesmo padrão do `e2e-site` acima, com um paciente
// elegível que ainda não opinou. Repetível: a opinião que sobrar de uma execução interrompida sai aqui (pela sessão do
// próprio paciente, como o "Apagar minha opinião").
const [consultorioPortal] = await db
  .insert(tenants)
  .values({ slug: E2E_SITE_PORTAL.slug, nomeExibicao: 'Consultório Site Portal E2E', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), ...PERFIL_DO_SITE, nomeProfissional: E2E_SITE_PORTAL.nomeProfissional, crn: 'CRN-3 28029' })
  .onConflictDoUpdate({ target: tenants.slug, set: { status: 'ativa', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), ...PERFIL_DO_SITE, nomeProfissional: E2E_SITE_PORTAL.nomeProfissional, crn: 'CRN-3 28029' } })
  .returning({ id: tenants.id });
await db.delete(user).where(eq(user.email, E2E_SITE_PORTAL.nutri.email));
const portalNutriId = randomUUID();
await db.insert(user).values({ id: portalNutriId, name: 'Nutri Portal E2E', email: E2E_SITE_PORTAL.nutri.email, emailVerified: true, appRole: 'nutri', tenantId: consultorioPortal.id, guia: TUDO_VISTO, tema: 'sistema' });
await db.insert(account).values({ id: randomUUID(), userId: portalNutriId, accountId: portalNutriId, providerId: 'credential', password: await hashPassword(E2E_SITE_PORTAL.nutri.password) });
const ctxPortal: TenantContext = { tenantId: consultorioPortal.id, role: 'nutri', actorUserId: portalNutriId };
await removerFotoDoSite(ctxPortal, { db });
await withTenant(
  ctxPortal,
  (tx) => tx.insert(siteProfissional).values({ tenantId: consultorioPortal.id, ...SITE_DE_PARTIDA }).onConflictDoUpdate({ target: siteProfissional.tenantId, set: SITE_DE_PARTIDA }),
  db,
);
{
  const cred = E2E_SITE_PORTAL.paciente;
  const senha = await hashPassword(cred.password);
  const [ja] = await db.select({ id: user.id }).from(user).where(eq(user.email, cred.email));
  const userId = ja?.id ?? randomUUID();
  if (ja) {
    await db.update(account).set({ password: senha }).where(eq(account.userId, userId));
  } else {
    await db.insert(user).values({ id: userId, name: cred.nome, email: cred.email, emailVerified: true, appRole: 'paciente' });
    await db.insert(account).values({ id: randomUUID(), userId, accountId: userId, providerId: 'credential', password: senha });
  }
  await db.insert(consents).values({ userId, tenantId: consultorioPortal.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
  const patientId = await withTenant(
    ctxPortal,
    async (tx) => {
      const [p] = await tx
        .insert(patients)
        .values({ tenantId: consultorioPortal.id, userId, nome: cred.nome, dataNascimento: '1990-01-01', sexo: 'F', email: cred.email, origem: 'nutri' })
        .onConflictDoUpdate({ target: [patients.tenantId, patients.email], set: { userId, nome: cred.nome, dataNascimento: '1990-01-01', status: 'ativo', updatedAt: new Date() } })
        .returning({ id: patients.id });
      const [feita] = await tx.select({ id: appointments.id }).from(appointments).where(and(eq(appointments.patientId, p.id), eq(appointments.status, 'realizada'))).limit(1);
      if (!feita) {
        const inicio = new Date(Date.UTC(agoraDoSite.getUTCFullYear(), agoraDoSite.getUTCMonth(), agoraDoSite.getUTCDate() - 2, 13));
        await tx.insert(appointments).values({ tenantId: consultorioPortal.id, patientId: p.id, inicio, fim: new Date(inicio.getTime() + 3_600_000), modalidade: 'presencial', origem: 'nutri', status: 'realizada', presencaEm: inicio });
      }
      return p.id;
    },
    db,
  );
  await withTenant({ tenantId: consultorioPortal.id, role: 'paciente', patientId, actorUserId: userId }, (tx) => tx.delete(opinioes).where(eq(opinioes.patientId, patientId)), db);
}

/**
 * Plano 29 (T7): Formulários para imprimir. Dois consultórios NOVOS a cada execução, como os de Tarefas: `E2E_FORMULARIOS`
 * (e2e/formularios.spec.ts: gera a anamnese padrão, baixa o PDF e chega pelo "Imprimir em branco" — a linha começa sempre em
 * "Gerar PDF") e `E2E_FORMULARIOS_AXE` (os estados do axe em e2e/acessibilidade-painel.spec.ts): o modelo "Retorno" em
 * `falhou`, o "Primeira consulta" em `sem_cota` e a folha de avaliação física em `pendente` sem job (fica "Gerando o PDF…"
 * até a expiração de 30 min; o axe adianta o relógio até a demora). Os pedidos nascem na sessão `nutri` (o gatilho
 * `formularios_impressao_regras` só deixa a nutricionista pedir, com a chave atual — senão a lista os mostraria como "nunca")
 * e o `worker` leva dois deles a `falhou`/`sem_cota`. Credenciais copiadas nas specs (importar este arquivo roda o seed).
 */
export const E2E_FORMULARIOS = { email: 'formularios-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_FORMULARIOS_AXE = { email: 'formularios-axe-e2e@nutridebby.test', password: 'Nutri2026segura' };
for (const [cred, slug, nome] of [
  [E2E_FORMULARIOS, `e2e-formularios-${sufixo}`, 'Formulários E2E'],
  [E2E_FORMULARIOS_AXE, `e2e-formularios-axe-${sufixo}`, 'Formulários Axe E2E'],
] as const) {
  const [t] = await db.insert(tenants).values({ slug, nomeExibicao: `Consultório ${nome}`, dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), crn: DOCUMENTOS.crn, nomeProfissional: DOCUMENTOS.nomeProfissional }).returning({ id: tenants.id });
  await db.delete(user).where(eq(user.email, cred.email));
  const id = randomUUID();
  await db.insert(user).values({ id, name: nome, email: cred.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: id, accountId: id, providerId: 'credential', password: await hashPassword(cred.password) });
  if (cred !== E2E_FORMULARIOS_AXE) continue;
  const ctxForm: TenantContext = { tenantId: t.id, role: 'nutri', actorUserId: id };
  const perguntasForm = [{ tipo: 'texto_curto', rotulo: 'Queixa principal', obrigatoria: true }];
  const retorno = await salvarModelo(ctxForm, null, { nome: 'Retorno', perguntas: perguntasForm }, db);
  const primeira = await salvarModelo(ctxForm, null, { nome: 'Primeira consulta', perguntas: perguntasForm }, db);
  const pedidosForm = await withTenant(
    ctxForm,
    async (tx) => {
      const marca = await marcaNaTransacao(tx, t.id);
      const pedir = async (tipo: 'anamnese' | 'avaliacao_fisica', modeloId: string | null) => {
        const alvo = await modeloDoFormulario(tx, tipo, modeloId);
        if (!alvo) throw new Error('seed: modelo do formulário indisponível');
        const [l] = await tx.insert(formulariosImpressao).values({ tenantId: t.id, tipo, modeloId, chave: chaveAtual(alvo.modelo, marca), status: 'pendente' }).returning({ id: formulariosImpressao.id });
        return l.id;
      };
      return { falhou: await pedir('anamnese', retorno), semCota: await pedir('anamnese', primeira), pendente: await pedir('avaliacao_fisica', null) };
    },
    db,
  );
  await withTenant(
    { tenantId: t.id, role: 'worker' },
    async (tx) => {
      await tx.update(formulariosImpressao).set({ status: 'falhou', updatedAt: new Date() }).where(eq(formulariosImpressao.id, pedidosForm.falhou));
      await tx.update(formulariosImpressao).set({ status: 'sem_cota', updatedAt: new Date() }).where(eq(formulariosImpressao.id, pedidosForm.semCota));
    },
    db,
  );
}

// Plano 19 (T11): a E2E_PLANO_DIAS (o comentário da constante). Tudo idempotente: a conta e o aceite como os da IA Nutri;
// a lista (nome único no consultório) e a orientação (pelo título) só são criadas se ainda não existem; o plano só é
// montado e publicado se a paciente ainda não tem um publicado (ligarLista/ligarConteudo devolvem a ligação que já existe
// num rascunho que sobrou de uma execução interrompida). A audiência da orientação é só a MULTI: a paciente a vê só pelo plano.
{
  const cred = E2E_PLANO_DIAS;
  const senha = await hashPassword(cred.password);
  const [ja] = await db.select({ id: user.id }).from(user).where(eq(user.email, cred.email));
  const userId = ja?.id ?? randomUUID();
  if (ja) {
    await db.update(account).set({ password: senha }).where(eq(account.userId, userId));
  } else {
    await db.insert(user).values({ id: userId, name: cred.nome, email: cred.email, emailVerified: true, appRole: 'paciente' });
    await db.insert(account).values({ id: randomUUID(), userId, accountId: userId, providerId: 'credential', password: senha });
  }
  await db.insert(consents).values({ userId, tenantId: consultorio.id, termoVersao: TERMO_PACIENTE, ip: null }).onConflictDoNothing();
  const [p] = await withTenant(
    { tenantId: consultorio.id, role: 'worker' },
    (tx) =>
      tx
        .insert(patients)
        .values({ tenantId: consultorio.id, userId, nome: cred.nome, dataNascimento: '1990-01-01', sexo: 'F', email: cred.email })
        .onConflictDoUpdate({ target: [patients.tenantId, patients.email], set: { userId, nome: cred.nome, status: 'ativo', updatedAt: new Date() } })
        .returning({ id: patients.id }),
    db,
  );
  const [publicado] = await withTenant(ctxNutri, (tx) => tx.select({ id: mealPlans.id }).from(mealPlans).where(and(eq(mealPlans.patientId, p.id), eq(mealPlans.status, 'publicado'))), db);
  if (!publicado) {
    const NOME_LISTA = 'Trocas do dia a dia (seed E2E)';
    const listaId =
      (await listarListas(ctxNutri, db)).find((l) => l.nome === NOME_LISTA)?.id ??
      (
        await salvarLista(ctxNutri, null, {
          nome: NOME_LISTA,
          orientacao: `Troque um alimento por outro do mesmo grupo. Veja ${LINK_LONGO_PLANO_DIAS}`,
          grupos: [
            {
              id: randomUUID(),
              nome: 'Frutas — 1 porção',
              itens: [
                { id: randomUUID(), foodId: idTaco(182), quantidadeG: '86', medida: null }, // Banana, prata, crua
                { id: randomUUID(), foodId: idTaco(222), quantidadeG: '130', medida: null }, // Maçã, Fuji, com casca, crua
              ],
            },
          ],
        }, { db })
      ).id;
    const TITULO_ORIENTACAO = 'Como montar o prato (seed E2E)';
    const [orientacao] = await withTenant(ctxNutri, (tx) => tx.select({ id: contents.id }).from(contents).where(and(eq(contents.titulo, TITULO_ORIENTACAO), eq(contents.tipo, 'orientacao'))), db);
    let conteudoId = orientacao?.id;
    if (!conteudoId) {
      const [multi] = await withTenant(ctxNutri, (tx) => tx.select({ id: patients.id }).from(patients).where(eq(patients.userId, multiId)), db);
      conteudoId = await criarConteudo(ctxNutri, 'orientacao', { titulo: TITULO_ORIENTACAO, resumo: '', etiquetas: '', visibilidade: 'pacientes', pacientes: [multi.id], corpo: '## O prato\n\nMetade do prato com legumes e verduras.' }, { db });
      await publicarConteudo(ctxNutri, conteudoId, { avisar: false }, { db });
    }
    const { id: planId } = await criarRascunho(ctxNutri, p.id, { db });
    const [r] = await withTenant(ctxNutri, (tx) => tx.select({ revisao: mealPlans.revisao }).from(mealPlans).where(eq(mealPlans.id, planId)), db);
    const almoco = (horario: string, diasSemana: number[], texto: string) => ({ id: randomUUID(), nome: 'Almoço', horario, observacao: '', diasSemana, descricaoLivre: texto, itens: [] });
    await salvarRascunho(ctxNutri, planId, {
      revisao: r.revisao, envio: randomUUID(), titulo: 'Plano por dia da semana', metaKcal: '1800', mostrarCalorias: false, orientacoes: '', modo: 'livre', macrosPrescritos: null,
      refeicoes: [
        almoco('12:00', [1, 2, 3, 4, 5], `Arroz, feijão, frango grelhado e salada. Receita da marmita: ${LINK_LONGO_PLANO_DIAS}`),
        almoco('13:00', [0, 6], 'Peixe assado com legumes e purê de batata.'),
      ],
    }, { db });
    await ligarLista(ctxNutri, { planId, patientId: p.id }, listaId, { db });
    await ligarConteudo(ctxNutri, { planId, patientId: p.id }, conteudoId, { db });
    const resultado = await publicarPlano(ctxNutri, p.id, planId, { db });
    if (resultado.avisos) throw new Error(`plano da ${cred.email} não publicado: ${resultado.avisos.join(' ')}`);
  }
}

// Plano 21B (T9, m10): o consultório e o paciente PRÓPRIOS da leitura do relatório da balança, NOVOS a cada execução — o
// aditivo 1.3 aceito e a autorização 1.2 (os 4 usos) ficam só aqui, para `autorizacao-ia.spec.ts` e `ia-laudos.spec.ts`
// continuarem vendo as versões de hoje nos consultórios compartilhados. A autorização é gravada pelo único caminho que a
// política `paciente_autorizacao_propria` aceita sem conta de login (sessão de paciente `semConta`). Credenciais copiadas nas specs.
export const E2E_BIA_NUTRI = { email: 'bia-nutri-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_BIA_PACIENTE = { nome: 'Paciente Balança E2E', nascimento: '1988-03-14' };
export const E2E_BIA_PACIENTE_ANTIGO = { nome: 'Paciente Autorização Antiga E2E', nascimento: '1985-07-02' };
// PR 4: a nutricionista e a paciente do axe do painel de leitura (e2e/acessibilidade-painel.spec.ts), no mesmo consultório e à
// parte da `bia-nutri-e2e` e da paciente do leitura-bia.spec: os dois specs rodam ao mesmo tempo (2 workers) e há UM relatório
// pendente por paciente; o tema também é da conta (D17), e o axe o troca.
export const E2E_BIA_NUTRI_AXE = { email: 'bia-nutri-axe-e2e@nutridebby.test', password: 'Nutri2026segura' };
export const E2E_BIA_PACIENTE_AXE = { nome: 'Paciente Balança Axe E2E', nascimento: '1990-09-21' };
const [consultorioBia] = await db
  .insert(tenants)
  .values({ slug: `e2e-bia-${sufixo}`, nomeExibicao: 'Consultório Balança E2E', dpaVersao: DPA_VERSAO, dpaAceitoEm: new Date(), ...IA, iaAditivoVersao: IA_BIA_ADITIVO_VERSAO })
  .returning({ id: tenants.id });
await db.delete(user).where(eq(user.email, E2E_BIA_NUTRI.email));
const biaNutriId = randomUUID();
await db.insert(user).values({ id: biaNutriId, name: 'Nutri Balança E2E', email: E2E_BIA_NUTRI.email, emailVerified: true, appRole: 'nutri', tenantId: consultorioBia.id, guia: TUDO_VISTO, tema: 'sistema' });
await db.insert(account).values({ id: randomUUID(), userId: biaNutriId, accountId: biaNutriId, providerId: 'credential', password: await hashPassword(E2E_BIA_NUTRI.password) });
const ctxBiaNutri: TenantContext = { tenantId: consultorioBia.id, role: 'nutri', actorUserId: biaNutriId };
await db.delete(user).where(eq(user.email, E2E_BIA_NUTRI_AXE.email));
const biaNutriAxeId = randomUUID();
await db.insert(user).values({ id: biaNutriAxeId, name: 'Nutri Balança Axe E2E', email: E2E_BIA_NUTRI_AXE.email, emailVerified: true, appRole: 'nutri', tenantId: consultorioBia.id, guia: TUDO_VISTO, tema: 'sistema' });
await db.insert(account).values({ id: randomUUID(), userId: biaNutriAxeId, accountId: biaNutriAxeId, providerId: 'credential', password: await hashPassword(E2E_BIA_NUTRI_AXE.password) });
for (const [paciente, versao, usos] of [
  [E2E_BIA_PACIENTE, '1.2', [...AUTORIZACAO_IA_USOS_1_2]],
  [E2E_BIA_PACIENTE_AXE, '1.2', [...AUTORIZACAO_IA_USOS_1_2]],
  // a autorização 1.1 vigente: sem o uso novo ("semUsoBia", CS-643)
  [E2E_BIA_PACIENTE_ANTIGO, AUTORIZACAO_IA_VERSAO, [...AUTORIZACAO_IA_USOS]],
] as const) {
  const [p] = await withTenant(
    ctxBiaNutri,
    (tx) => tx.insert(patients).values({ tenantId: consultorioBia.id, nome: paciente.nome, dataNascimento: paciente.nascimento, sexo: 'F', email: `bia-${randomUUID().slice(0, 8)}@nutridebby.test` }).returning({ id: patients.id }),
    db,
  );
  await withTenant(
    { tenantId: consultorioBia.id, role: 'paciente', patientId: p.id, semConta: true },
    (tx) => tx.insert(iaAutorizacoes).values({ tenantId: consultorioBia.id, patientId: p.id, evento: 'autorizou', canal: 'link', emailHmac: 'hmac-e2e', versao, usos: [...usos], destino: 'teste' }),
    db,
  );
}

// Planos e Cobrança (E2-06): a nutricionista de um consultório em "só exportar" (e2e/exportacao-completa.spec.ts), conta
// PRÓPRIA num consultório NOVO por execução (o estado da assinatura só muda no contexto vazio, como aqui); a execução anterior
// fica com o e-mail arquivado. O 2FA vem do laço abaixo (toda nutri `%e2e%`).
export const E2E_SO_EXPORTAR = { email: 'so-exportar-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Nutri Só Exportar E2E' };
{
  const [t] = await db
    .insert(tenants)
    .values({
      slug: `e2e-so-exportar-${sufixo}`,
      nomeExibicao: 'Consultório Só Exportar E2E',
      dpaVersao: DPA_VERSAO,
      dpaAceitoEm: new Date(),
      assinaturaEstado: 'so_exportar',
      assinaturaEstadoEm: new Date(),
    })
    .returning({ id: tenants.id });
  const [anterior] = await db.select({ id: user.id }).from(user).where(eq(user.email, E2E_SO_EXPORTAR.email));
  if (anterior) await db.update(user).set({ email: `so-exportar-arquivada-${anterior.id}@nutridebby.test` }).where(eq(user.id, anterior.id));
  const nutriId = randomUUID();
  await db.insert(user).values({ id: nutriId, name: E2E_SO_EXPORTAR.nome, email: E2E_SO_EXPORTAR.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: await hashPassword(E2E_SO_EXPORTAR.password) });
}

// Entrega 3 (E3-08, Task 11): as duas nutricionistas do e2e/pagamento.spec.ts, cada uma em consultório PRÓPRIO e novo por execução
// (pagar muda o estado e o ciclo, e as outras specs dependem dos consultórios acima intactos). `teste`: no dia 25 do teste (a
// faixa do painel aparece do dia 20 em diante); `so_exportar`: o estado em que o pagamento é a saída. O Asaas do E2E é o
// sandbox falso e o app roda com APP_URL local, então a tela está liberada sem a lista `consultorios_de_teste` (Decisão 28).
export const E2E_PAGAMENTO_TESTE = { email: 'pagamento-teste-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Nutri Pagamento Teste E2E' };
export const E2E_PAGAMENTO_SO_EXPORTAR = { email: 'pagamento-so-exportar-e2e@nutridebby.test', password: 'Nutri2026segura', nome: 'Nutri Pagamento Só Exportar E2E' };
for (const [conta, estado, slug, consultorio, diasAtras] of [
  [E2E_PAGAMENTO_TESTE, 'teste', 'e2e-pagamento-teste', 'Consultório Pagamento Teste E2E', 25],
  [E2E_PAGAMENTO_SO_EXPORTAR, 'so_exportar', 'e2e-pagamento-so-exportar', 'Consultório Pagamento Só Exportar E2E', 0],
] as const) {
  const [t] = await db
    .insert(tenants)
    .values({
      slug: `${slug}-${sufixo}`,
      nomeExibicao: consultorio,
      dpaVersao: DPA_VERSAO,
      dpaAceitoEm: new Date(),
      assinaturaEstado: estado,
      assinaturaEstadoEm: new Date(Date.now() - diasAtras * 86_400_000),
    })
    .returning({ id: tenants.id });
  const [anterior] = await db.select({ id: user.id }).from(user).where(eq(user.email, conta.email));
  if (anterior) await db.update(user).set({ email: `pagamento-arquivada-${anterior.id}@nutridebby.test` }).where(eq(user.id, anterior.id));
  const nutriId = randomUUID();
  await db.insert(user).values({ id: nutriId, name: conta.nome, email: conta.email, emailVerified: true, appRole: 'nutri', tenantId: t.id, guia: TUDO_VISTO, tema: 'sistema' });
  await db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: await hashPassword(conta.password) });
}

// Segurança (16/12/2026, decisão do dono): o 2FA é obrigatório para a nutricionista (session-rules.ts). Toda conta `nutri`
// do E2E sai daqui com o 2FA ativo e o segredo fictício da E2E_DOCS (o mesmo das recepções); o `entrarComo` de
// e2e/helpers.ts digita o código das contas de NUTRIS_COM_2FA. A conta que o próprio teste cria (o convite do admin, em
// plataforma.spec) ativa o 2FA pela tela, como o admin. O Better Auth não recusa o mesmo código em dois logins (sem
// anti-repetição no verify-totp do login): as specs em paralelo podem usar o mesmo segredo.
const nutrisSem2fa = await db
  .select({ id: user.id })
  .from(user)
  .where(and(eq(user.appRole, 'nutri'), like(user.email, '%e2e%@nutridebby.test'), sql`coalesce(${user.twoFactorEnabled}, false) = false`));
for (const { id } of nutrisSem2fa) {
  await db.delete(twoFactor).where(eq(twoFactor.userId, id));
  await db.insert(twoFactor).values({
    id: randomUUID(),
    userId: id,
    verified: true,
    secret: await symmetricEncrypt({ key: chave, data: E2E_DOCS.totp }),
    backupCodes: await symmetricEncrypt({ key: chave, data: JSON.stringify([]) }),
  });
  await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, id));
}

// Biblioteca NutriDeby (BB-13): planos FICTÍCIOS de test/biblioteca.ts (nunca os de conteudo/biblioteca), para o
// e2e/biblioteca.spec.ts e o axe verem as telas de verdade. A aplicação só lê essas tabelas: a carga é pelo dono do banco, como na
// migration. Só em banco local ou do CI (serviço "postgres"): conteúdo fictício nunca pode chegar a um banco de verdade. Repetível:
// o código é único (ON CONFLICT DO UPDATE) e as refeições são regravadas; o contador de usos das execuções anteriores fica.
const urlDoDono = process.env.DATABASE_URL_MIGRATOR;
if (!urlDoDono || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(urlDoDono).hostname)) {
  throw new Error('Seed E2E: DATABASE_URL_MIGRATOR de um banco local é obrigatória (carga dos planos fictícios da biblioteca)');
}
const dono = new Pool({ connectionString: urlDoDono, max: 1 });
try {
  await carregarBiblioteca(
    dono,
    [
      planoFicticioA(),
      planoFicticioB(),
      { ...planoFicticioA(), codigo: 'ficticio-teste-c', titulo: 'PLANO FICTÍCIO DE TESTE C (não usar)', objetivo: 'reeducacao' as const, condicao: 'hipertensao' as const },
    ].map(aprovar),
  );
} finally {
  await dono.end();
}

await stopBoss(); // a publicação do plano enfileira o PDF
await closeDb();
console.log('Seed E2E pronto.');
