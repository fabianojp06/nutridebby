/**
 * P08-03 (D5): 50 consultórios × 300 pacientes ativos com conta (RNF-02), agenda do mês, acessos de 30 dias,
 * 100 conteúdos por consultório (Plano 07), um plano de 50 refeições por consultório (Plano 19, RN-249: segunda a sexta e
 * sábado e domingo, com a lista de substituição e a orientação ligadas) e as sessões dos usuários virtuais do k6. SÓ na
 * pilha de carga:
 * lê o .env.carga (o da pilha) e troca o host `db:5432` dele por 127.0.0.1:54339; recusa qualquer outro banco.
 * O .env.carga inteiro vale aqui: o e-mail e os avisos que a semente enfileira saem cifrados com a ENCRYPTION_KEY da
 * pilha (o worker dela decifra) e o produtor do pg-boss (`getBoss`) abre o banco por DATABASE_URL.
 * Uso, na raiz do repositório (no commit da imagem): pnpm tsx --env-file=.env.carga test/carga/seed.ts
 * Nunca importado pelo app nem pelo Vitest (não termina em `.test.ts`).
 * Plano 18 (P18-12b, CS-263): os pacientes ganham o cadastro complementar (`semearCadastro`) e o registro clínico que as
 * seções do Início leem (`semearRegistros`). Rodar de novo na mesma pilha (consultórios já semeados) refaz o cadastro, por
 * upsert, grava o registro clínico só no consultório que ainda não tem (pilha semeada antes da P18-12b) e mantém o
 * `.sessoes.json`; o resto da semente é de uma vez por pilha (recriada com `down -v`, roteiro passo 10).
 * Plano 29 (T5b, RNF-603, R-610): 2.000 tarefas e 50 notas por consultório (`semearTarefas`), para a lista de Tarefas e o
 * contador do menu (que roda no layout de toda página do painel); na segunda rodada, só no consultório que ainda não tem.
 * Plano 27 (T8, RNF-521, R-530): os 6 pacientes de sessão de cada consultório ganham 3 metas ativas (com o registro de hoje
 * e de ontem, pela sessão do paciente) e 1 questionário aberto (`semearMetasEQuestionario`) — os dois cards de Hoje leem na
 * transação da faixa. Uma vez por consultório (na segunda rodada, só onde ainda não há meta; o `.sessoes.json` antigo fica
 * sem os ids das metas e o k6 pula o registro).
 * Plano 28 (T11, CS-564, CS-565, RNF-560): opiniões sintéticas em todos os consultórios (30 `nova` e 10 `publicada`, pelo dono,
 * como a semente do teste: o gatilho opinioes_regras só aceita o contexto vazio) para o cartão "Opiniões novas" do Início; o
 * site publicado (com as opiniões ligadas) só no primeiro consultório (`carga-00`), que o cenário "site público com opiniões"
 * abre; e o consultório `carga-busca` com 3.000 pacientes (CARGA_PACIENTES_BUSCA) para o cenário "busca". Dado sintético,
 * nunca real; na segunda rodada tudo é refeito só onde falta (`on conflict do nothing`) e o `.sessoes.json` ganha `busca` e `site`.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@/db/schema';
import { account, accessEvents, anamneses, anamnesisTemplates, anthropometry, consents, consultations, energyCalcs, exams, metasPaciente, notas, patients, pushSubscriptions, tarefas, tenants, user } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { createAuth } from '@/lib/auth';
import { hashPassword } from '@/lib/password.server';
import { listarCategorias, salvarConfiguracoes } from '@/modules/financeiro/configuracoes';
import { agendarLembretes } from '@/modules/notificacoes/agendar';
import { registrarMeta } from '@/modules/metas/paciente';
import { garantirModeloPadrao } from '@/modules/pacientes/anamnese';
import { gravarCadastro, type CadastroComplementar } from '@/modules/pacientes/cadastro';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { cpfValido } from '@/modules/pacientes/cpf';
import { TERMO_PACIENTE } from '@/modules/pacientes/termo-paciente';
import { revisaoDoPlano } from '@/modules/plano-alimentar/carregar';
import { ligarConteudo, ligarLista } from '@/modules/plano-alimentar/ligados';
import { salvarLista } from '@/modules/plano-alimentar/listas';
import { publicarPlano } from '@/modules/plano-alimentar/publicacao';
import { criarRascunho, salvarRascunho } from '@/modules/plano-alimentar/rascunho';
import { DPA_VERSAO } from '@/modules/plataforma/dpa';
import { consultaDireta } from '../agenda';
import { novaEtiqueta, novoConteudo } from '../conteudos';
import { documentoNoBanco } from '../documentos';
import { envioNoBanco } from '../exames-enviados';
import type { TenantDeTeste } from '../pacientes';
import { envioDireto } from '../questionarios';
import { entrar, SENHA_TESTE } from '../sessao';

const DA_PILHA = 'http://localhost:3200'; // APP_URL que só o gerar-env.sh escreve
const u = URL.canParse(process.env.DATABASE_URL ?? '') ? new URL(process.env.DATABASE_URL!) : null;
if (process.env.APP_URL !== DA_PILHA || u?.hostname !== 'db' || u.port !== '5432') {
  throw new Error('seed de carga só roda com o .env.carga da pilha de carga: pnpm tsx --env-file=.env.carga test/carga/seed.ts');
}
u.hostname = '127.0.0.1'; // a porta do banco da pilha no host (docker-compose.carga.yml)
u.port = '54339';
const URL_DB = u.toString();
process.env.DATABASE_URL = URL_DB; // getBoss() (avisos e envios enfileirados na transação) usa o mesmo banco

const TENANTS = Number(process.env.CARGA_TENANTS ?? 50);
const PACIENTES = Number(process.env.CARGA_PACIENTES ?? 300);
const SESSOES_POR_TENANT = 6; // 300 pacientes com sessão no total (+ 50 com o plano de 50 refeições, Plano 19): os VUs do k6 se revezam entre eles
const pool = new Pool({ connectionString: URL_DB, max: 8 });
const db = drizzle({ client: pool, schema });
/**
 * Segurança (16/12/2026): a nutricionista só passa em evaluateSession com o 2FA. Entra pela senha com o 2FA desligado
 * (ligado, o Better Auth pediria o código e não abriria a sessão; a nutricionista da busca é reaproveitada entre as
 * rodadas) e liga depois, como em test/sessao.ts.
 */
async function entrarNutri(email: string, userId: string): Promise<string> {
  await db.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, userId));
  const cookie = await entrar(auth, email);
  await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, userId));
  return cookie;
}
// trustedProxies vazio: o `entrar` sorteia o IP em x-forwarded-for (limite de 5 logins por IP em 15 min)
const auth = createAuth(db, { baseURL: 'http://localhost:3000', trustedProxies: [], verificarTurnstile: async () => 'ok' });
const boss = await getBoss();
const hash = await hashPassword(SENHA_TESTE); // um hash para todas as contas (argon2 é lento de propósito)
const fuso = 'America/Sao_Paulo';
const agora = new Date();
type Inscricao = { endpoint: string; keys: { p256dh: string; auth: string } };
const sessoes: { pacientes: { cookie: string; conteudo: string; inscricao: Inscricao; metas: string[] }[]; busca?: { cookie: string; termos: string[] }; site?: { slug: string }; nutris: { cookie: string; pacientes: string[]; planos: { id: string; paciente: string }[] }[]; slugs: string[] } = { pacientes: [], nutris: [], slugs: [] };
const tenantIds: string[] = [];
let alimentos: string[] = []; // TACO (tenant_id nulo), lida na sessão do primeiro consultório (RLS de foods)
const slugDo = (t: number) => `carga-${String(t).padStart(2, '0')}`;

// Plano 18 (P18-12b, CS-263): cadastro complementar sintético, determinístico por (consultório, paciente) — a segunda
// rodada grava os mesmos valores. CPF fictício com os dígitos verificadores certos, único no consultório (índice
// patient_cadastro_cpf_unico) ou nulo; nunca impresso (regra 3). Variado como num consultório real: 1 em 5 sem linha
// (paciente antigo), metade sem endereço (nota "Cadastro incompleto"), 1 em 10 com nome social (lista e busca).
if (PACIENTES > 100_000) throw new Error('CARGA_PACIENTES acima de 100 mil: o CPF sintético repetiria');
const digito = (base: string) => {
  let soma = 0;
  for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (base.length + 1 - i);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
};
function cpfSintetico(t: number, p: number): string {
  const base = String(200_000_000 + t * 100_000 + p); // 9 dígitos, nunca todos iguais (2xx… até 204.999.999)
  const comPrimeiro = `${base}${digito(base)}`;
  const cpf = `${comPrimeiro}${digito(comPrimeiro)}`;
  if (!cpfValido(cpf)) throw new Error('CPF sintético inválido'); // sem o valor (regra 3)
  return cpf;
}
const IDENTIDADES = ['mulher', 'homem', 'nao_binario', 'prefere_nao_informar'] as const;
const ESTADOS = ['solteiro', 'casado', 'uniao_estavel', 'divorciado'] as const;
const ESCOLAS = ['medio_completo', 'superior_incompleto', 'superior_completo', 'pos_graduacao'] as const;
function cadastroSintetico(t: number, p: number): Partial<CadastroComplementar> | null {
  if (p % 5 === 4) return null;
  const endereco = p % 2 === 0;
  return {
    cpf: p % 3 === 0 ? null : cpfSintetico(t, p),
    nomeSocial: p % 10 === 1 ? `Social ${p} ${slugDo(t)}` : null,
    identidadeGenero: IDENTIDADES[p % IDENTIDADES.length],
    estadoCivil: p % 7 === 0 ? null : ESTADOS[p % ESTADOS.length],
    escolaridade: ESCOLAS[p % ESCOLAS.length],
    ocupacao: 'Analista de carga',
    nacionalidade: 'brasileira',
    naturalidade: 'São Paulo (SP)',
    telefoneFixo: `+5511${String(30_000_000 + t * 1_000 + p)}`,
    cep: endereco ? '01310100' : null,
    logradouro: endereco ? 'Avenida da Carga' : null,
    numero: endereco ? String(p + 1) : null,
    complemento: null,
    bairro: endereco ? 'Centro' : null,
    cidade: endereco ? 'São Paulo' : null,
    uf: endereco ? 'SP' : null,
    observacao: p % 4 === 0 ? 'Paciente sintético da pilha de carga.' : null,
  };
}
/**
 * Pelo `gravarCadastro` da tela (validação dos CHECKs e pré-checagem do CPF sob trava, D23), na sessão da nutricionista:
 * upsert em (tenant_id, patient_id), nunca DELETE (gatilho patient_cadastro_sem_apagar). `pacientes[p]` é o paciente `p`.
 */
async function semearCadastro(ctx: TenantContext, t: number, pacientes: string[]): Promise<number> {
  return withTenant(
    ctx,
    async (tx) => {
      let n = 0;
      for (const [p, patientId] of pacientes.entries()) {
        const valor = cadastroSintetico(t, p);
        if (!valor) continue;
        await gravarCadastro(tx, { tenantId: ctx.tenantId, patientId, valor, now: agora });
        n++;
      }
      return n;
    },
    db,
  );
}

// Plano 18 (CS-263, RNF-260, R-270): o registro clínico que as 8 seções do Início leem (antropometria, gasto energético,
// anamneses, atendimentos, exames, exames enviados e documentos; o plano alimentar vem dos planos publicados abaixo).
// Sem ele, 7 das 8 consultas iriam a tabelas vazias e o p95 do Início sairia baixo sem medir o risco. Determinístico por
// paciente: os 50 da sessão da nutricionista (os que o k6 abre) com o histórico de um acompanhamento — 1 em 10 sem nenhum
// registro (paciente novo, seções vazias) —, e metade dos outros 250 com pouco, para os índices
// (`anthropometry_paciente_data_idx`, `consultations_paciente_data_idx` e equivalentes) trabalharem com o consultório cheio.
const NA_SESSAO = 50; // ids.slice(0, 50) de `sessoes.nutris[].pacientes`
const diaAntes = (dias: number) => new Date(agora.getTime() - dias * 86_400_000).toISOString().slice(0, 10);
const meioDia = (dia: string) => new Date(`${dia}T15:00:00Z`);
const FORMULAS = ['mifflin', 'harris_benedict', 'fao_oms'] as const;
const EXAMES = ['Hemograma', 'Glicemia de jejum', 'Perfil lipídico', 'TSH'] as const;
function registrosDe(p: number) {
  if (p < NA_SESSAO) {
    if (p % 10 === 9) return { antropometria: 0, atendimentos: 0, gasto: 0, anamneses: 0, exames: 0, envios: 0, documentos: 0 };
    return { antropometria: 4 + (p % 9), atendimentos: 3 + (p % 6), gasto: 1 + (p % 3), anamneses: 1 + (p % 2), exames: 2 + (p % 4), envios: p % 3 === 0 ? 1 + (p % 2) : 0, documentos: p % 4 === 0 ? 1 : 0 };
  }
  const algum = p % 2 === 0;
  return { antropometria: algum ? 2 : 0, atendimentos: algum ? 1 : 0, gasto: 0, anamneses: 0, exames: p % 6 === 0 ? 1 : 0, envios: 0, documentos: 0 };
}
/**
 * Grava o registro clínico do consultório na sessão da nutricionista (as escritas passam pelo gatilho de auditoria, como
 * na tela). Envios do paciente pelo caminho legal das transições (`envioNoBanco`: "Recusado" pela nutricionista ou
 * "Expirado" pelo worker, sem arquivo) e documentos em rascunho (`documentoNoBanco`: sem PDF, nada em `stored_files`).
 * Uma vez por consultório: se já houver antropometria, não grava nada (segunda rodada da semente). Devolve as linhas gravadas.
 */
async function semearRegistros(ctx: TenantContext, pacientes: string[]): Promise<number> {
  const ja = await withTenant(ctx, async (tx) => (await tx.select({ id: anthropometry.id }).from(anthropometry).limit(1)).length > 0, db);
  if (ja) return 0;
  const tenantId = ctx.tenantId;
  const linhas = {
    antropometria: [] as (typeof anthropometry.$inferInsert)[],
    atendimentos: [] as (typeof consultations.$inferInsert)[],
    gasto: [] as (typeof energyCalcs.$inferInsert)[],
    anamneses: [] as (typeof anamneses.$inferInsert)[],
    exames: [] as (typeof exams.$inferInsert)[],
  };
  const extras: { patientId: string; p: number; envios: number; documentos: number }[] = [];
  for (const [p, patientId] of pacientes.entries()) {
    const r = registrosDe(p);
    const sexo = p % 2 ? 'F' : 'M'; // o mesmo do cadastro do paciente (insert de `patients` abaixo)
    for (let i = 0; i < r.antropometria; i++) {
      const data = diaAntes(i * 21 + (p % 5) + 1);
      linhas.antropometria.push({ tenantId, patientId, data, pesoKg: 60 + (p % 30) + i * 0.4, alturaCm: 150 + (p % 40), createdAt: meioDia(data) });
    }
    for (let i = 0; i < r.atendimentos; i++) {
      const data = diaAntes(i * 28 + (p % 3) + 1);
      linhas.atendimentos.push({ tenantId, patientId, data, orientacoesPaciente: 'Orientações sintéticas da pilha de carga.', createdAt: meioDia(data) });
    }
    for (let i = 0; i < r.gasto; i++) {
      const criado = meioDia(diaAntes(i * 60 + 2));
      linhas.gasto.push({ tenantId, patientId, formula: FORMULAS[(p + i) % FORMULAS.length], pesoKg: 70, alturaCm: 165, idade: 36, sexo, fatorAtividade: 1.4, tmb: 1450.5, get: 2030.7, createdAt: criado });
    }
    for (let i = 0; i < r.exames; i++) {
      const data = diaAntes(i * 45 + 3);
      linhas.exames.push({ tenantId, patientId, data, titulo: EXAMES[(p + i) % EXAMES.length], valores: [{ nome: 'Glicose', valor: 88 + (p % 10), unidade: 'mg/dL', referencia: '70 a 99' }], createdAt: meioDia(data) });
    }
    if (r.anamneses || r.envios || r.documentos) extras.push({ patientId, p, envios: r.envios, documentos: r.documentos });
  }
  const gravadas = await withTenant(
    ctx,
    async (tx) => {
      await garantirModeloPadrao(tx, tenantId); // o "Anamnese geral" que a tela usa (anamneses guardam o snapshot)
      const [modelo] = await tx.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.padrao, true), eq(anamnesisTemplates.finalidade, 'anamnese')));
      for (const e of extras) {
        for (let i = 0; i < registrosDe(e.p).anamneses; i++) {
          const data = diaAntes(i * 90 + 2);
          linhas.anamneses.push({ tenantId, patientId: e.patientId, templateId: modelo.id, templateSnapshot: { nome: modelo.nome, perguntas: modelo.schema.perguntas }, data, createdAt: meioDia(data) });
        }
      }
      let n = 0;
      const lote = async <T>(valores: T[], inserir: (parte: T[]) => Promise<unknown>) => {
        for (let i = 0; i < valores.length; i += 1000) await inserir(valores.slice(i, i + 1000));
        n += valores.length;
      };
      await lote(linhas.antropometria, (v) => tx.insert(anthropometry).values(v));
      await lote(linhas.atendimentos, (v) => tx.insert(consultations).values(v));
      await lote(linhas.gasto, (v) => tx.insert(energyCalcs).values(v));
      await lote(linhas.anamneses, (v) => tx.insert(anamneses).values(v));
      await lote(linhas.exames, (v) => tx.insert(exams).values(v));
      return n;
    },
    db,
  );
  let outras = 0;
  for (const e of extras) {
    for (let i = 0; i < e.envios; i++) {
      const recusado = (e.p + i) % 2 === 0;
      await envioNoBanco(db, ctx, e.patientId, {
        status: recusado ? 'recusado' : 'expirado',
        ...(recusado ? { motivoRecusa: 'ilegivel' } : {}),
        nome: EXAMES[(e.p + i) % EXAMES.length],
        dataColeta: diaAntes(i * 30 + 10),
        createdAt: meioDia(diaAntes(i * 30 + 8)),
      });
      outras++;
    }
    for (let i = 0; i < e.documentos; i++) {
      await documentoNoBanco(db, ctx, e.patientId, { status: 'rascunho', tipo: e.p % 8 === 0 ? 'parecer' : 'receita' });
      outras++;
    }
  }
  return gravadas + outras;
}
/**
 * Plano 29 (RNF-603, R-610): 2.000 tarefas e 50 notas por consultório (CARGA_TAREFAS e CARGA_NOTAS mudam), na sessão `nutri`
 * da conta do consultório (os gatilhos `tarefas_regras` e `notas_regras` recusam o `worker` e põem a autoria e a conclusão
 * pela sessão). Mistura de consultório que usa muito a ferramenta: ~60% ligadas a paciente (os 300, em rodízio), ~30%
 * concluídas (a conclusão leva o relógio do banco: `concluida_em` qualquer não nulo vira `clock_timestamp()`), e, das
 * abertas, prazos espalhados de 60 dias atrás a 60 dias à frente (atrasadas, hoje e futuras — as que o contador conta) e
 * ~1 em 5 sem prazo; títulos sintéticos, sem dado de saúde. 10 das notas fixadas (o limite). Em lotes de 500 (o gatilho
 * trava o paciente FOR KEY SHARE linha a linha). Devolve as tarefas gravadas (0 se o consultório já tinha).
 */
const TAREFAS_POR_TENANT = Number(process.env.CARGA_TAREFAS ?? 2000);
const NOTAS_POR_TENANT = Number(process.env.CARGA_NOTAS ?? 50);
async function semearTarefas(ctx: TenantContext, pacientes: string[]): Promise<number> {
  const ja = await withTenant(ctx, async (tx) => (await tx.select({ id: tarefas.id }).from(tarefas).limit(1)).length > 0, db);
  if (ja) return 0;
  const tenantId = ctx.tenantId;
  const autor = ctx.actorUserId!;
  const linhas: (typeof tarefas.$inferInsert)[] = [];
  for (let i = 0; i < TAREFAS_POR_TENANT; i++) {
    const concluida = i % 10 < 3;
    const semPrazo = i % 5 === 4;
    linhas.push({
      tenantId,
      patientId: i % 5 < 3 ? pacientes[i % pacientes.length] : null,
      titulo: `Tarefa de carga ${i}`,
      detalhes: i % 4 === 0 ? 'Detalhes sintéticos da pilha de carga.' : null,
      prazo: semPrazo ? null : diaAntes(60 - (i % 121)),
      concluidaEm: concluida ? agora : null,
      criadaPor: autor,
    });
  }
  const notasDoTenant = Array.from({ length: NOTAS_POR_TENANT }, (_, i) => ({
    tenantId,
    titulo: `Nota de carga ${i}`,
    texto: `Texto sintético da nota ${i} da pilha de carga.\nSegunda linha.`,
    fixada: i < 10,
    criadaPor: autor,
    atualizadaPor: autor,
  }));
  await withTenant(
    ctx,
    async (tx) => {
      for (let i = 0; i < linhas.length; i += 500) await tx.insert(tarefas).values(linhas.slice(i, i + 500));
      if (notasDoTenant.length) await tx.insert(notas).values(notasDoTenant);
    },
    db,
  );
  return linhas.length;
}

// Plano 26 (CS-483, RN-496): o cenário "relatórios" — 12 meses de agenda e de Financeiro antes da agenda do mês (que vai
// de 10 dias atrás a 20 dias à frente), para as seis seções agregarem um consultório cheio. Agenda: 6 consultas por dia útil
// dos dias 11 a 375 atrás (~1.560), 80% realizadas, 10% faltas, 10% canceladas (metade pelo paciente), 1 em 5 marcadas pelo
// paciente; atendimentos registrados em metade das realizadas. Financeiro: configurado (saldo há 13 meses) e ~2.000
// lançamentos nos 12 meses (entradas com paciente em 1 de 2, 85% pagos, 3% cancelados). Tudo pela sessão da nutricionista
// (gatilhos e auditoria de sempre), em INSERT … SELECT. Uma vez por consultório: com o Financeiro já configurado, nada.
// `on conflict do nothing` na agenda: numa segunda rodada dias depois, a agenda do mês da primeira pode cruzar o começo
// deste intervalo (EXCLUDE de horário).
async function semearRelatorios(ctx: TenantContext, pacientes: string[]): Promise<number> {
  const ja = await withTenant(ctx, async (tx) => (await tx.execute(sql`select 1 from fin_configuracoes limit 1`)).rows.length > 0, db);
  if (ja) return 0;
  const lista = sql`string_to_array(${pacientes.join(',')}, ',')::uuid[]`;
  const n = pacientes.length;
  const consultas = await withTenant(
    ctx,
    async (tx) => {
      const r = await tx.execute(sql`
        insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, status, cancelado_por, cancelada_em, presenca_em)
        select ${ctx.tenantId}, (${lista})[1 + (g * 7) % ${n}], x.inicio, x.inicio + interval '1 hour', 'presencial',
               case when g % 5 = 0 then 'paciente' else 'nutri' end, x.status,
               case when x.status = 'cancelada' then (case when g % 2 = 0 then 'paciente' else 'nutri' end) end,
               case when x.status = 'cancelada' then x.inicio - interval '1 day' end,
               case when x.status in ('realizada', 'faltou') then x.inicio + interval '1 hour' end
        from generate_series(0, 365 * 6 - 1) g,
             lateral (select (date_trunc('day', ${agora}::timestamptz) - make_interval(days => 11 + g / 6) + make_interval(hours => 11 + g % 6)) as inicio,
                             case when g % 10 = 8 then 'faltou' when g % 10 = 9 then 'cancelada' else 'realizada' end as status) x
        where extract(isodow from x.inicio) < 6
        on conflict do nothing`);
      await tx.execute(sql`
        insert into consultations (tenant_id, patient_id, data, appointment_id, orientacoes_paciente)
        select a.tenant_id, a.patient_id, (a.inicio at time zone ${fuso})::date, a.id, 'Orientações sintéticas da pilha de carga.'
        from appointments a
        where a.tenant_id = ${ctx.tenantId} and a.status = 'realizada' and a.inicio < ${agora}::timestamptz - interval '10 days'
          and not exists (select 1 from consultations c where c.appointment_id = a.id)
          and get_byte(uuid_send(a.id), 0) % 2 = 0`);
      return r.rowCount ?? 0;
    },
    db,
  );
  const umAnoAtras = new Date(agora.getTime() - 395 * 86_400_000).toISOString().slice(0, 10);
  await salvarConfiguracoes(ctx, { fuso }, { saldoInicialEm: umAnoAtras, saldoInicial: '10.000,00', valorConsulta: '250,00' }, { db, agora });
  const cats = await listarCategorias(ctx, { db });
  const entradas = cats.filter((c) => c.tipo === 'entrada').map((c) => c.id);
  const saidas = cats.filter((c) => c.tipo === 'saida').map((c) => c.id);
  const ids = (v: string[]) => sql`string_to_array(${v.join(',')}, ',')::uuid[]`;
  const hoje = hojeNoFuso(fuso, agora);
  const lancamentos = await withTenant(
    ctx,
    async (tx) => {
      const r = await tx.execute(sql`
        insert into fin_lancamentos (tenant_id, tipo, categoria_id, valor_centavos, vencimento, pago_em, forma_pagamento, patient_id, criado_por)
        select ${ctx.tenantId}, x.tipo,
               case when x.tipo = 'entrada' then (${ids(entradas)})[1 + g % ${entradas.length}] else (${ids(saidas)})[1 + g % ${saidas.length}] end,
               100 + (g * 7919) % 200000, x.vencimento,
               case when g % 20 < 17 then least(x.vencimento, ${hoje}::date) end,
               case when g % 20 < 17 then 'pix' end,
               case when x.tipo = 'entrada' and g % 4 = 0 then (${lista})[1 + (g / 4) % ${n}] end,
               ${ctx.actorUserId!}
        from generate_series(1, 2000) g,
             lateral (select case when g % 2 = 0 then 'entrada' else 'saida' end as tipo, ${hoje}::date - (g % 365) as vencimento) x`);
      await tx.execute(sql`
        update fin_lancamentos set cancelado_em = now(), motivo_cancelamento = 'Teste de carga'
        where id in (select id from fin_lancamentos where tenant_id = ${ctx.tenantId} order by id limit 60)`);
      return r.rowCount ?? 0;
    },
    db,
  );
  return consultas + lancamentos;
}

// Plano 27 (T8, RNF-521, R-530): Hoje com os dois cards novos — 3 metas ativas (uma terminando daqui a 10 dias, duas sem
// fim; o registro de hoje e o de ontem pela sessão do paciente, como o "Cumpri" do app) e 1 questionário aberto (avulso,
// vence em 7 dias). As metas pela sessão da nutricionista (o gatilho metas_paciente_regras grava a autora); o início vem do
// banco (`app_hoje_do_tenant() - n`). Uma vez por consultório: com alguma meta já gravada, não grava nada e devolve {}.
// Devolve os ids das metas por paciente (o k6 registra o dia em uma delas).
const TITULOS_DE_CARGA = ['Beber 2 L de água por dia', 'Caminhar 30 minutos', 'Comer uma fruta no lanche'] as const;
async function semearMetasEQuestionario(T: TenantDeTeste, pacientes: { id: string; userId: string }[]): Promise<Record<string, string[]>> {
  const ja = await withTenant(T.ctx, async (tx) => (await tx.select({ id: metasPaciente.id }).from(metasPaciente).limit(1)).length > 0, db);
  if (ja) return {};
  const porPaciente: Record<string, string[]> = {};
  for (const [i, x] of pacientes.entries()) {
    const ids = await withTenant(
      T.ctx,
      async (tx) =>
        (
          await tx
            .insert(metasPaciente)
            .values(
              TITULOS_DE_CARGA.map((titulo, k) => ({
                tenantId: T.tenantId,
                patientId: x.id,
                titulo,
                categoria: k === 0 ? ('agua' as const) : k === 1 ? ('atividade' as const) : ('alimentacao' as const),
                inicio: sql`app_hoje_do_tenant() - ${sql.raw(String(10 + k))}`,
                fim: k === 0 ? sql`app_hoje_do_tenant() + 10` : null,
                criadoPor: T.nutriId,
              })),
            )
            .returning({ id: metasPaciente.id })
        ).map((m) => m.id),
      db,
    );
    const ctxPaciente: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: x.id, actorUserId: x.userId, ip: '127.0.0.1' };
    for (const [k, metaId] of ids.entries()) {
      await registrarMeta(ctxPaciente, metaId, 'ontem', (i + k) % 2 === 0, { db });
      if (k < 2) await registrarMeta(ctxPaciente, metaId, 'hoje', true, { db });
    }
    await envioDireto(db, T, x.id);
    porPaciente[x.id] = ids;
  }
  return porPaciente;
}

// D20 do Plano 10A e D18 do Plano 12: documentos liberados e recebimento de exames ligado, para as 8 seções do Início
// serem consultadas (como num consultório que usa tudo); só a admin muda, então fora de withTenant, como o insert do tenant
const TUDO_LIGADO = { documentosLiberados: true, examesPacienteAtivadoEm: agora } as const;

// Plano 28 (T11, CS-564, RNF-560): as opiniões do cartão "Opiniões novas" do Início e do site público. Pelo dono (fora de
// `withTenant`), como a semente de `publico.test.ts`: o gatilho `opinioes_regras` devolve a linha no contexto vazio e recusa a
// equipe; a RLS é do paciente. Os ids vêm do chamador (nada de SELECT em `patients` fora do contexto). 40 por consultório: 30
// `nova` (o cartão conta) e 10 `publicada` e autorizada (a média só aparece com 5 notas e o site mostra até 6). Os pacientes da
// semente têm conta, nascimento em 1990 e status ativo (titulares com acesso, maiores de idade). Nenhum comentário real.
const OPINIOES_POR_TENANT = 40;
const PUBLICADAS_POR_TENANT = 10;
async function semearOpinioes(tenantId: string, pacientes: string[], comSite: boolean): Promise<number> {
  const linhas = pacientes.slice(0, OPINIOES_POR_TENANT).map((patient_id, i) => ({ patient_id, nota: 3 + (i % 3), publicada: i < PUBLICADAS_POR_TENANT, dias: i }));
  const r = await db.execute(sql`
    insert into opinioes (tenant_id, patient_id, nota, comentario, autorizou_publicar_em, autorizacao_versao, nome_no_site, situacao, moderada_em)
    select ${tenantId}, x.patient_id, x.nota, 'Atendimento sintético da pilha de carga.',
           case when x.publicada then now() end, case when x.publicada then 'opiniao-publicar-1.0' end, 'Paciente',
           case when x.publicada then 'publicada' else 'nova' end, case when x.publicada then now() - make_interval(days => x.dias) end
      from jsonb_to_recordset(${JSON.stringify(linhas)}::jsonb) as x(patient_id uuid, nota smallint, publicada boolean, dias int)
    on conflict (tenant_id, patient_id) do nothing`);
  if (comSite) {
    // RN-569/RN-570: o site só existe com o CRN e o nome profissional no Perfil (valores fictícios)
    await db.update(tenants).set({ crn: 'CRN-3 00000', nomeProfissional: 'Nutricionista de Carga' }).where(eq(tenants.id, tenantId));
    await db.execute(sql`
      insert into site_profissional (tenant_id, publicado_em, estilo, chamada, apresentacao, areas_atuacao, formacao, mostrar_locais, opinioes_ativas, opinioes_no_site, opinioes_aviso_lido_em)
      values (${tenantId}, now(), 'claro', 'Nutrição com acompanhamento', 'Texto sintético da pilha de carga: apresentação do consultório para o site público.',
              ${['Emagrecimento', 'Esporte']}::text[], ${['Graduação em Nutrição']}::text[], true, true, true, now())
      on conflict (tenant_id) do nothing`);
  }
  return r.rowCount ?? 0;
}

// Plano 28 (T11, CS-565): o consultório da busca — 3.000 pacientes (nome, nome social em 1 de 10, e-mail), todos ativos, sem
// conta no app (a busca não lê o usuário). Um consultório à parte para não encarecer a lista de pacientes dos outros cenários.
// Idempotente: com o consultório e os pacientes já gravados, só abre uma sessão nova.
const SLUG_BUSCA = 'carga-busca';
const PACIENTES_NA_BUSCA = Number(process.env.CARGA_PACIENTES_BUSCA ?? 3000);
async function semearBusca(): Promise<{ cookie: string; termos: string[] }> {
  const emailNutri = `nutri-${SLUG_BUSCA}@carga.test`;
  const [existente] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG_BUSCA));
  let tenantId: string;
  let nutriId: string;
  if (!existente) {
    [{ id: tenantId }] = await db.insert(tenants).values({ slug: SLUG_BUSCA, nomeExibicao: 'Consultório Carga Busca', dpaVersao: DPA_VERSAO, dpaAceitoEm: agora, ...TUDO_LIGADO }).returning({ id: tenants.id });
    nutriId = randomUUID();
    await db.insert(user).values({ id: nutriId, name: 'Nutri Busca', email: emailNutri, emailVerified: true, appRole: 'nutri', tenantId });
    await db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: hash });
  } else {
    tenantId = existente.id;
    const [n] = await db.select({ id: user.id }).from(user).where(eq(user.email, emailNutri));
    if (!n) throw new Error(`${SLUG_BUSCA} sem a nutricionista: recrie a pilha (down -v) e rode de novo`);
    nutriId = n.id;
  }
  const ctx: TenantContext = { tenantId, role: 'nutri', actorUserId: nutriId, ip: '127.0.0.1' };
  const ids = await withTenant(ctx, (tx) => tx.select({ id: patients.id, email: patients.email }).from(patients), db);
  let pacientes: string[];
  if (ids.length >= PACIENTES_NA_BUSCA) {
    pacientes = new Array<string>(PACIENTES_NA_BUSCA);
    for (const l of ids) {
      const m = new RegExp(`^b(\\d+)-${SLUG_BUSCA}@carga\\.test$`).exec(l.email);
      if (m && Number(m[1]) < PACIENTES_NA_BUSCA) pacientes[Number(m[1])] = l.id;
    }
  } else {
    pacientes = Array.from({ length: PACIENTES_NA_BUSCA }, () => randomUUID());
    await withTenant(
      ctx,
      async (tx) => {
        for (let i = 0; i < pacientes.length; i += 500) {
          await tx.insert(patients).values(
            pacientes.slice(i, i + 500).map((id, j) => ({ id, tenantId, nome: `Paciente ${i + j} ${SLUG_BUSCA}`, email: `b${i + j}-${SLUG_BUSCA}@carga.test`, dataNascimento: '1990-01-01', sexo: (i + j) % 2 ? 'F' : 'M' })),
          );
        }
      },
      db,
    );
  }
  const comCadastro = await semearCadastro(ctx, TENANTS, pacientes); // nome social em 1 de 10 (upsert, mesmos valores na segunda rodada)
  console.log(`${SLUG_BUSCA}: ${pacientes.length} pacientes (${comCadastro} com cadastro) para o cenário busca (Plano 28)`);
  // termos que o k6 digita: prefixo comum (casa quase todos, o pior caso do `limit`), parte do nome, nome social, sem resultado
  return { cookie: await entrarNutri(emailNutri, nutriId), termos: ['pac', 'paciente 29', 'paciente 2999', 'social 1', 'carga-busca', 'zzzz'] };
}

// Plano 28 (T11): o `.sessoes.json` da segunda rodada ganha `busca` e `site` (os cookies antigos ficam como estão)
function acrescentarSessoes(extra: { busca: { cookie: string; termos: string[] }; site: { slug: string } }): void {
  const arquivo = 'test/carga/.sessoes.json';
  if (!existsSync(arquivo)) return console.log('sem test/carga/.sessoes.json: rode a semente de uma pilha nova (down -v) para gerar as sessões');
  writeFileSync(arquivo, JSON.stringify({ ...JSON.parse(readFileSync(arquivo, 'utf8')), ...extra }), { mode: 0o600 });
}

// Segunda rodada na mesma pilha: o cadastro (upsert), pelos mesmos índices (o `p` do e-mail `p<p>-<slug>@carga.test`), e o
// registro clínico só se o consultório ainda não tiver (pilha semeada antes da P18-12b)
const [jaSemeado] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, slugDo(0)));
if (jaSemeado) {
  for (let t = 0; t < TENANTS; t++) {
    const slug = slugDo(t);
    const [tn] = await db.select({ id: tenants.id, documentosLiberados: tenants.documentosLiberados, examesPacienteAtivadoEm: tenants.examesPacienteAtivadoEm }).from(tenants).where(eq(tenants.slug, slug));
    const [nutri] = await db.select({ id: user.id }).from(user).where(eq(user.email, `nutri-${slug}@carga.test`));
    if (!tn || !nutri) throw new Error(`${slug} não está na pilha: semente incompleta, recrie a pilha (down -v) e rode de novo`);
    if (!tn.documentosLiberados || !tn.examesPacienteAtivadoEm) await db.update(tenants).set(TUDO_LIGADO).where(eq(tenants.id, tn.id));
    const ctx: TenantContext = { tenantId: tn.id, role: 'nutri', actorUserId: nutri.id, ip: '127.0.0.1' };
    const linhas = await withTenant(ctx, (tx) => tx.select({ id: patients.id, email: patients.email }).from(patients), db);
    const pacientes: string[] = [];
    for (const l of linhas) {
      const m = new RegExp(`^p(\\d+)-${slug}@carga\\.test$`).exec(l.email);
      if (m) pacientes[Number(m[1])] = l.id;
    }
    if (pacientes.length !== PACIENTES || Object.keys(pacientes).length !== PACIENTES) throw new Error(`${slug}: pacientes diferentes de CARGA_PACIENTES`);
    const comCadastro = await semearCadastro(ctx, t, pacientes);
    console.log(`${slug}: cadastro de ${comCadastro} pacientes (upsert), ${await semearRegistros(ctx, pacientes)} registros clínicos novos`);
    console.log(`${slug}: ${await semearTarefas(ctx, pacientes)} tarefas novas (Plano 29)`);
    console.log(`${slug}: ${await semearRelatorios(ctx, pacientes)} consultas e lançamentos novos do cenário relatórios (Plano 26)`);
    // Plano 27 (T8): as metas e o questionário dos 6 pacientes de sessão, se o consultório ainda não tiver meta
    const deSessao = await withTenant(ctx, (tx) => tx.select({ id: patients.id, userId: patients.userId }).from(patients).where(inArray(patients.id, pacientes.slice(0, SESSOES_POR_TENANT))), db);
    const T: TenantDeTeste = { tenantId: tn.id, nutriId: nutri.id, ctx, tenant: { fuso, nomeExibicao: slug } };
    const novas = await semearMetasEQuestionario(T, deSessao.map((x) => ({ id: x.id, userId: x.userId! })));
    console.log(`${slug}: metas e questionário em ${Object.keys(novas).length} pacientes de sessão (0 = já tinha)`);
    console.log(`${slug}: ${await semearOpinioes(tn.id, pacientes, t === 0)} opiniões novas (Plano 28)${t === 0 ? ' e o site publicado' : ''}`);
  }
  acrescentarSessoes({ busca: await semearBusca(), site: { slug: slugDo(0) } });
  await stopBoss();
  await pool.end();
  console.log('pronto: cadastro refeito e registro clínico conferido (a pilha já estava semeada; .sessoes.json mantido, com busca e site acrescentados)');
  process.exit(0);
}

for (let t = 0; t < TENANTS; t++) {
  const slug = slugDo(t);
  const [tn] = await db.insert(tenants).values({ slug, nomeExibicao: `Consultório Carga ${t}`, dpaVersao: DPA_VERSAO, dpaAceitoEm: agora, agendamentoPublicoAtivo: true, ...TUDO_LIGADO }).returning({ id: tenants.id });
  tenantIds.push(tn.id);
  const nutriId = randomUUID();
  const emailNutri = `nutri-${slug}@carga.test`;
  await db.insert(user).values({ id: nutriId, name: `Nutri ${t}`, email: emailNutri, emailVerified: true, appRole: 'nutri', tenantId: tn.id });
  await db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: hash });
  const ctx: TenantContext = { tenantId: tn.id, role: 'nutri', actorUserId: nutriId, ip: '127.0.0.1' };
  const T: TenantDeTeste = { tenantId: tn.id, nutriId, ctx, tenant: { fuso, nomeExibicao: `Consultório Carga ${t}` } };
  if (!alimentos.length) {
    alimentos = await withTenant(ctx, async (tx) => (await tx.execute<{ id: string }>(sql`select id from foods where tenant_id is null order by id limit 6`)).rows.map((r) => r.id), db);
    if (!alimentos.length) throw new Error('foods sem a TACO: as migrations não rodaram na pilha de carga');
  }

  // 300 pacientes ativos, todos com conta e o termo aceito
  const ids: { id: string; userId: string; email: string }[] = [];
  for (let p = 0; p < PACIENTES; p++) {
    const userId = randomUUID();
    const email = `p${p}-${slug}@carga.test`;
    ids.push({ id: randomUUID(), userId, email });
  }
  await db.insert(user).values(ids.map((x, i) => ({ id: x.userId, name: `Paciente ${i}`, email: x.email, emailVerified: true, appRole: 'paciente' })));
  await db.insert(account).values(ids.map((x) => ({ id: randomUUID(), userId: x.userId, accountId: x.userId, providerId: 'credential', password: hash })));
  await withTenant(ctx, (tx) => tx.insert(patients).values(ids.map((x, i) => ({ id: x.id, tenantId: tn.id, nome: `Paciente ${i} ${slug}`, email: x.email, userId: x.userId, dataNascimento: '1990-01-01', sexo: i % 2 ? 'F' : 'M' }))), db);
  await db.insert(consents).values(ids.map((x) => ({ userId: x.userId, tenantId: tn.id, termoVersao: TERMO_PACIENTE, ip: null })));
  const comCadastro = await semearCadastro(ctx, t, ids.map((x) => x.id));
  const registros = await semearRegistros(ctx, ids.map((x) => x.id));
  const doRelatorio = await semearRelatorios(ctx, ids.map((x) => x.id)); // Plano 26 (CS-483)

  // agenda do mês: 8 consultas por dia útil, espalhadas entre os pacientes (varredura de notificações, N9).
  // consultaDireta grava "sem regra, sem lembrete" (test/agenda.ts): as futuras ganham os lembretes pela função real
  // (agendarLembretes, a mesma da marcação) — senão `notifications` fica vazia e a meta da D4 não é medida
  for (let d = -10; d <= 20; d++) {
    const dia = new Date(agora.getTime() + d * 86_400_000);
    if ([0, 6].includes(dia.getUTCDay())) continue;
    for (let h = 0; h < 8; h++) {
      const inicio = new Date(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate(), 11 + h, 0));
      const patientId = ids[(d * 8 + h + 400) % PACIENTES].id;
      const appointmentId = await consultaDireta(db, ctx, patientId, inicio, 60, d < 0 ? { status: 'realizada' } : {});
      if (inicio > agora) await withTenant(ctx, (tx) => agendarLembretes(tx, { tenantId: tn.id, patientId, appointmentId, inicio }, fuso, agora), db);
    }
  }
  // acessos dos últimos 30 dias (CS-02): ~60% dos pacientes por dia
  const acessos: (typeof accessEvents.$inferInsert)[] = [];
  for (let d = 0; d < 30; d++) {
    const dia = new Date(agora.getTime() - d * 86_400_000).toISOString().slice(0, 10);
    for (const x of ids) if ((x.id.charCodeAt(0) + d) % 5 < 3) acessos.push({ tenantId: tn.id, patientId: x.id, dia });
  }
  for (let i = 0; i < acessos.length; i += 2000) await withTenant(ctx, (tx) => tx.insert(accessEvents).values(acessos.slice(i, i + 2000)).onConflictDoNothing(), db);

  // 100 conteúdos (Plano 07): 70 para todos, 20 por etiqueta de paciente, 10 para pacientes específicos (N20)
  const etiqueta = await novaEtiqueta(db, T, 'gestante', ids.slice(0, 60).map((x) => x.id));
  const conteudos: string[] = [];
  for (let c = 0; c < 100; c++) {
    const extra = c < 70 ? {} : c < 90 ? { visibilidade: 'etiquetas' as const, tags: [etiqueta] } : { visibilidade: 'pacientes' as const, pacientes: ids.slice(c, c + 20).map((x) => x.id) };
    const row = await novoConteudo(db, T, { titulo: `Conteúdo ${c} com aveia`, resumo: 'Receita sem lactose', etiquetas: ['sem lactose'], ...extra });
    if (c < 70) conteudos.push(row.id);
  }

  // Plano 27 (T8, RNF-521): 3 metas e 1 questionário aberto nos pacientes que o k6 usa (os cards de Hoje)
  const metasDe = await semearMetasEQuestionario(T, ids.slice(0, SESSOES_POR_TENANT));
  // planos publicados e sessões só para os pacientes que o k6 usa
  const planos: { id: string; paciente: string }[] = []; // a revisão do plano de paciente pede ?paciente= (D7)
  for (const x of ids.slice(0, SESSOES_POR_TENANT)) {
    const { id: planId } = await criarRascunho(ctx, x.id, { db });
    const revisao = (await revisaoDoPlano(ctx, planId, x.id, db)) ?? 0;
    const refeicao = randomUUID();
    await salvarRascunho(ctx, planId, {
      revisao, envio: randomUUID(), titulo: 'Plano de carga', metaKcal: '1800', mostrarCalorias: true, orientacoes: '',
      refeicoes: [{ id: refeicao, nome: 'Almoço', horario: '12:00', observacao: '', itens: alimentos.map((foodId) => ({ id: randomUUID(), foodId, quantidadeG: '100', medida: null, substituiItemId: null })) }],
    }, { db });
    await publicarPlano(ctx, x.id, planId, { db, boss });
    planos.push({ id: planId, paciente: x.id });
    // B-8: uma inscrição de push sintética (formato do Zod de push-inscricao.ts) já gravada, para o
    // POST /api/p/push?sincronizar=1 do k6 percorrer o app_soltar_endpoint_push com 50 tenants e responder 204
    const inscricao: Inscricao = {
      endpoint: `https://fcm.googleapis.com/fcm/send/carga-${randomUUID()}`,
      keys: { p256dh: randomBytes(65).toString('base64url'), auth: randomBytes(16).toString('base64url') },
    };
    const ctxPaciente: TenantContext = { tenantId: tn.id, role: 'paciente', patientId: x.id, actorUserId: x.userId, ip: '127.0.0.1' };
    await withTenant(ctxPaciente, (tx) => tx.insert(pushSubscriptions).values({ tenantId: tn.id, patientId: x.id, endpoint: inscricao.endpoint, p256dh: inscricao.keys.p256dh, auth: inscricao.keys.auth, userAgent: 'k6' }), db);
    sessoes.pacientes.push({ cookie: await entrar(auth, x.email), conteudo: conteudos[sessoes.pacientes.length % conteudos.length], inscricao, metas: metasDe[x.id] ?? [] });
  }
  // Plano 19 (RN-249, PM-PA9): mais um paciente com sessão, o seguinte aos de cima (sem plano até aqui), com o plano no
  // limite do editor — 50 refeições (25 de segunda a sexta e 25 de sábado e domingo, os 6 alimentos em cada uma: 300
  // itens) — e a lista de substituição e a orientação (fora da audiência dele) ligadas. Os planos de cima não mudam. A
  // semente cria consultórios novos a cada rodada: a lista (nome único no consultório) e o conteúdo nunca repetem.
  {
    const x = ids[SESSOES_POR_TENANT];
    const { id: listaId } = await salvarLista(ctx, null, {
      nome: 'Trocas do dia a dia', orientacao: 'Troque um alimento por outro do mesmo grupo.',
      grupos: [{ id: randomUUID(), nome: 'Carboidratos — 1 porção', itens: alimentos.map((foodId) => ({ id: randomUUID(), foodId, quantidadeG: '100', medida: null })) }],
    }, { db });
    const orientacao = await novoConteudo(db, T, { titulo: 'Como montar o prato', visibilidade: 'pacientes', pacientes: [ids[0].id] });
    const { id: planId } = await criarRascunho(ctx, x.id, { db });
    const revisao = (await revisaoDoPlano(ctx, planId, x.id, db)) ?? 0;
    const NOMES = ['Café da manhã', 'Lanche da manhã', 'Almoço', 'Lanche da tarde', 'Jantar'];
    await salvarRascunho(ctx, planId, {
      revisao, envio: randomUUID(), titulo: 'Plano de carga (50 refeições)', metaKcal: '1800', mostrarCalorias: true, orientacoes: '',
      refeicoes: Array.from({ length: 50 }, (_, k) => ({
        id: randomUUID(),
        nome: `${NOMES[k % NOMES.length]} ${Math.floor(k / 2) + 1}`,
        horario: `${String(6 + (Math.floor(k / 2) % 17)).padStart(2, '0')}:${k % 2 ? '30' : '00'}`,
        observacao: '',
        diasSemana: k % 2 ? [0, 6] : [1, 2, 3, 4, 5],
        itens: alimentos.map((foodId) => ({ id: randomUUID(), foodId, quantidadeG: '100', medida: null, substituiItemId: null })),
      })),
    }, { db });
    await ligarLista(ctx, { planId, patientId: x.id }, listaId, { db });
    await ligarConteudo(ctx, { planId, patientId: x.id }, orientacao.id, { db });
    const publicacao = await publicarPlano(ctx, x.id, planId, { db, boss });
    if (publicacao.avisos) throw new Error(`plano de 50 refeições não publicado: ${publicacao.avisos.join(' ')}`);
    planos.push({ id: planId, paciente: x.id });
    const inscricao: Inscricao = {
      endpoint: `https://fcm.googleapis.com/fcm/send/carga-${randomUUID()}`,
      keys: { p256dh: randomBytes(65).toString('base64url'), auth: randomBytes(16).toString('base64url') },
    };
    const ctxPaciente: TenantContext = { tenantId: tn.id, role: 'paciente', patientId: x.id, actorUserId: x.userId, ip: '127.0.0.1' };
    await withTenant(ctxPaciente, (tx) => tx.insert(pushSubscriptions).values({ tenantId: tn.id, patientId: x.id, endpoint: inscricao.endpoint, p256dh: inscricao.keys.p256dh, auth: inscricao.keys.auth, userAgent: 'k6' }), db);
    sessoes.pacientes.push({ cookie: await entrar(auth, x.email), conteudo: conteudos[sessoes.pacientes.length % conteudos.length], inscricao, metas: [] });
  }
  sessoes.nutris.push({ cookie: await entrarNutri(emailNutri, nutriId), pacientes: ids.slice(0, 50).map((x) => x.id), planos });
  sessoes.slugs.push(slug);
  console.log(`${slug}: ${PACIENTES} pacientes (${comCadastro} com cadastro), ${registros} registros clínicos, ${acessos.length} acessos, 100 conteúdos`);
  console.log(`${slug}: ${await semearTarefas(ctx, ids.map((x) => x.id))} tarefas e ${NOTAS_POR_TENANT} notas (Plano 29)`);
  console.log(`${slug}: ${doRelatorio} consultas e lançamentos dos 12 meses (relatórios, Plano 26)`);
  console.log(`${slug}: ${await semearOpinioes(tn.id, ids.map((x) => x.id), t === 0)} opiniões (Plano 28)${t === 0 ? ' e o site publicado' : ''}`);
}
sessoes.busca = await semearBusca(); // Plano 28 (CS-565)
sessoes.site = { slug: slugDo(0) }; // Plano 28 (RNF-560): o site publicado e com opiniões

// D4: parte dos lembretes vence DURANTE a rodada (o job `notificacoes` varre e envia de verdade, para o Mailpit).
// CARGA_VENCER_EM_MIN: minutos entre o fim da semente e o início da rodada; os vencimentos se espalham por 12 min.
const VENCER_EM_MIN = Number(process.env.CARGA_VENCER_EM_MIN ?? 20);
for (const tenantId of tenantIds) {
  await withTenant({ tenantId, role: 'worker' }, (tx) => tx.execute(sql`
    update notifications set agendada_para = now() + make_interval(mins => ${VENCER_EM_MIN}) + random() * interval '12 minutes'
    where id in (select id from notifications where status = 'pendente' order by random() limit 150)`), db);
}

// Plano 23 (CS-402, RNF-400): "Mês com marcadores" — a agenda do ano com 2.000 consultas por consultório (as do mês, acima,
// mais as do ano: realizadas nos ~10 meses de trás e agendadas nos 2 de frente, em horas que não cruzam as do mês), os
// aniversários espalhados pelo ano (o marcador "Aniversário" do Mês tem nomes em quase todo dia) e a previsão de retorno em
// 1 de cada 3 atendimentos (o marcador "Retorno previsto", quando a T9 o ligar). Só na pilha nova (a segunda rodada sai acima).
const CONSULTAS_NO_ANO = Number(process.env.CARGA_CONSULTAS_ANO ?? 2000);
for (const tenantId of tenantIds) {
  const [n] = await db.select({ id: user.id }).from(user).where(sql`${user.tenantId} = ${tenantId} and ${user.appRole} = 'nutri'`);
  const ctx: TenantContext = { tenantId, role: 'nutri', actorUserId: n.id, ip: '127.0.0.1' };
  await withTenant(ctx, async (tx) => {
    const ids = (await tx.select({ id: patients.id }).from(patients).orderBy(patients.id)).map((x) => x.id);
    await tx.execute(sql`update patients set data_nascimento = date '1990-01-01' + (abs(hashtext(id::text)) % 365) where tenant_id = ${tenantId}`);
    await tx.execute(sql`update consultations set retorno_previsto_em = data + 30 + (abs(hashtext(id::text)) % 60) where tenant_id = ${tenantId} and abs(hashtext(id::text)) % 3 = 0`);
    const ja = Number((await tx.execute<{ n: string }>(sql`select count(*) as n from appointments where tenant_id = ${tenantId}`)).rows[0].n);
    const linhas: { patient_id: string; inicio: string; status: string }[] = [];
    for (let d = -300; d <= 60 && ja + linhas.length < CONSULTAS_NO_ANO; d++) {
      const dia = new Date(agora.getTime() + d * 86_400_000);
      if ([0, 6].includes(dia.getUTCDay())) continue;
      for (const h of [7, 8, 9, 10, 19, 20, 21, 22]) {
        if (ja + linhas.length >= CONSULTAS_NO_ANO) break;
        const inicio = new Date(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate(), h, 0));
        linhas.push({ patient_id: ids[(linhas.length * 7) % ids.length], inicio: inicio.toISOString(), status: inicio < agora ? 'realizada' : 'agendada' });
      }
    }
    for (let i = 0; i < linhas.length; i += 500) {
      await tx.execute(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, status)
        select ${tenantId}, x.patient_id, x.inicio, x.inicio + interval '1 hour', 'presencial', 'nutri', x.status
          from jsonb_to_recordset(${JSON.stringify(linhas.slice(i, i + 500))}::jsonb) as x(patient_id uuid, inicio timestamptz, status text)`);
    }
  }, db);
}

writeFileSync('test/carga/.sessoes.json', JSON.stringify(sessoes), { mode: 0o600 }); // cookies de sessão: só o dono lê
await stopBoss();
await pool.end();
console.log('pronto: test/carga/.sessoes.json');
