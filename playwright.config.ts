import { defineConfig, devices } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

// SUS-101: fora do CI, só as chaves de que o config e os helpers do E2E precisam vêm do .env.local do worktree (a porta
// da APP_URL, o banco do e2e/whatsapp.ts, o segredo do webhook, o Mailpit). O resto fica com o carregador do próprio
// Next no `next start`: copiar o arquivo inteiro levaria o NODE_ENV=development do .env.local ao build de produção
// (o CI roda com NODE_ENV=production). Variável já exportada no shell vence, como no `tsx --env-file-if-exists`.
const ENV_LOCAL = fileURLToPath(new URL('./.env.local', import.meta.url));
const DO_ENV_LOCAL = ['APP_URL', 'DATABASE_URL', 'EVOLUTION_WEBHOOK_SECRET', 'MAILPIT_URL'] as const;
if (!process.env.CI && existsSync(ENV_LOCAL)) {
  const arquivo = parseEnv(readFileSync(ENV_LOCAL, 'utf8'));
  for (const nome of DO_ENV_LOCAL) if (process.env[nome] === undefined && arquivo[nome] !== undefined) process.env[nome] = arquivo[nome];
}

// O início da execução, antes dos webServers: o e-mail que o worker desta execução envia nasce depois dele (o convite da
// recepção da semente, e2e/equipe-primeiro-acesso.spec.ts). O processo principal define; os workers do Playwright herdam o
// ambiente e o `??=` não sobrescreve ao recarregar o config.
process.env.E2E_INICIO ??= new Date().toISOString();

// PF-N16: 3000 é o painel do Easypanel na VPS; 3100 em dev/E2E local, 3000 em CI/containers.
const baseURL = process.env.APP_URL ?? (process.env.CI ? 'http://localhost:3000' : 'http://localhost:3100');

// Plano 29 (T10b, TN-D54, TN-D65): o "Google" falso do E2E (e2e/google-falso.ts) e as variáveis que apontam o app e o worker para
// ele. O ID e o segredo são só de teste (nenhuma credencial do Google existe aqui); `GOOGLE_BASE_TESTE` é recusada em produção.
const googlePorta = process.env.GOOGLE_FALSO_PORTA ?? '4599';
const GOOGLE_DO_E2E = { GOOGLE_OAUTH_CLIENT_ID: 'e2e', GOOGLE_OAUTH_CLIENT_SECRET: 'e2e-segredo', GOOGLE_BASE_TESTE: `http://127.0.0.1:${googlePorta}`, GOOGLE_FALSO_PORTA: googlePorta };

// Entrega 3 (E3-01): o "Asaas" falso do E2E (e2e/asaas-falso.ts, o simulador em HTTP) e as variáveis que apontam o app e o worker
// para ele. A chave e o token são só de teste (nenhuma credencial do Asaas existe aqui); `ASAAS_BASE_TESTE` é recusada em produção.
// O token do webhook é só do app; o falso o usa para mandar o webhook de `/teste/pagar`.
const asaasPorta = process.env.ASAAS_FALSO_PORTA ?? '4598';
const ASAAS_DO_E2E = { ASAAS_AMBIENTE: 'sandbox', ASAAS_API_KEY: '$aact_hmlg_e2e-do-nutrideby-sem-valor-real', ASAAS_BASE_TESTE: `http://127.0.0.1:${asaasPorta}/v3` };
const ASAAS_WEBHOOK_TOKEN_DO_E2E = 'e2e-token-do-webhook-do-asaas-com-mais-de-32-caracteres';

// SUS-117: os specs do portal do paciente que rodam também no WebKit (Safari do iPhone). Lista explícita, por arquivo:
// entra o spec cujo assunto é o portal (entrar, Hoje, diário, plano, PWA e offline); os do painel ficam só no Chromium.
// Fora, de propósito: `lembretes.spec.ts` (3 dos 4 testes são o axe do painel, com o tema da conta da nutricionista),
// `exames-enviados.spec.ts` e `ia-nutri-paciente.spec.ts` (o lado do paciente não se separa da revisão no painel, em
// testes `serial`). Nesses specs, a nutricionista entra com `painelNoComputador` (e2e/helpers.ts): o painel em tela de
// computador, no mesmo navegador. O job `e2e-webkit` do ci.yml roda este projeto num banco só dele.
const SPECS_DO_PORTAL = [
  'portal.spec.ts',
  'sessao-portal.spec.ts',
  'app-paciente.spec.ts',
  'nada-some.spec.ts',
  'sus-112-recarregar-ao-voltar.spec.ts',
  'fontes-portal.spec.ts',
  // Os próximos (questionário e metas do Plano 27, mensagens do Plano 25) entram aqui no PR que os traz, com a
  // nutricionista por `painelNoComputador` — nunca antes, para não rodarem no WebKit sem esse ajuste.
];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  // Runner próprio: o contêiner do job enxerga os 8 núcleos da VPS, mas a slice do CI limita a 4 (o padrão do Playwright,
  // metade dos núcleos vistos, daria 4 workers e estouraria prazos). 2, como no runner hospedado de 4 vCPU.
  workers: process.env.CI ? 2 : undefined,
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: /acessibilidade(-painel(-[a-z0-9]+)?)?\.spec\.ts/ },
    // RNF-09 / RNF-10: as telas do PWA no tamanho de um Android (Chrome) — o Safari do iOS, no projeto `webkit` abaixo
    { name: 'celular', use: { ...devices['Pixel 7'] }, testMatch: /acessibilidade\.spec\.ts/ },
    // D25 (Plano 08): o painel da nutricionista, em tela de computador, nos modos claro, escuro e "igual ao aparelho".
    // SUS-125: em duas partes (acessibilidade-painel-base.spec.ts e acessibilidade-painel.spec.ts), que os 2 workers rodam juntas
    { name: 'painel', use: { ...devices['Desktop Chrome'] }, testMatch: /acessibilidade-painel(-[a-z0-9]+)?\.spec\.ts/ },
    // SUS-117 (RNF-09): o portal do paciente no WebKit do Playwright, como o Safari do iPhone (o mais novo da 1.63). O que
    // o Playwright não faz no WebKit (CDP, app instalado) sai por `test.skip(browserName === 'webkit', …)` só no teste.
    // O aparelho de verdade continua no runbook para instalar, push, VoiceOver e foto HEIC (docs/operacao/go-live.md).
    // Só com E2E_WEBKIT=1 (o job `e2e-webkit` do ci.yml a define): o host da VPS não tem as dependências de sistema do
    // WebKit, e assim nem o `pnpm test:e2e` local das sessões nem o job `e2e` precisam de lista de projetos.
    // Prazo base de 60 s (o dobro do padrão) e até 2 repetições no CI, só aqui: na noturna de 09/12 o WebKit estourou os 30 s
    // padrão em testes que cadastram paciente, esperam o convite e navegam pelo painel e pelo portal (portal.spec.ts:389), e o
    // `beforeAll` de login estourou os mesmos 30 s em 07/12 — a VPS perde CPU para o hipervisor (steal, SUS-97) e o WebKit é o
    // mais lento a carregar. O job é informativo e o prazo maior não toca em asserção; o `expect.timeout` segue o padrão.
    ...(process.env.E2E_WEBKIT
      ? [{ name: 'webkit', use: { ...devices['iPhone 17'] }, testMatch: SPECS_DO_PORTAL, timeout: 60_000, retries: process.env.CI ? 2 : 0 }]
      : []),
  ],
  webServer: [
    {
      command: `node_modules/.bin/next start -p ${new URL(baseURL).port || 3000}`,
      url: `${baseURL}/entrar`,
      // P12-14: prazos curtos da sessão da equipe (60 s) só para o contexto com o cookie nd_sessao_teste
      // (e2e/sessao-equipe.spec.ts); as outras specs seguem com os 30 min. Recusada em produção (src/env.ts).
      // Plano 14A (A-D4): retenção zero só no E2E/dev, com o sandbox (também no worker, abaixo: app e worker iguais)
      // IA_PROVEDOR=sandbox aqui também (R9, manual técnico 10.10): fora do CI, o .env.local não traz a IA — sem ela, a IA Nutri
      // fica `ausente` e /p/plano/ia/autorizar volta ao plano (o beforeAll do acessibilidade e do acessibilidade-painel)
      env: { SESSAO_TESTE_MS: '60000', IA_PROVEDOR: 'sandbox', IA_RETENCAO_ZERO: '1', ...GOOGLE_DO_E2E, ...ASAAS_DO_E2E, ASAAS_WEBHOOK_TOKEN: ASAAS_WEBHOOK_TOKEN_DO_E2E },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // e-mails (Mailpit) são enviados pelo worker
      command: 'pnpm worker',
      env: { IA_PROVEDOR: 'sandbox', IA_RETENCAO_ZERO: '1', ...GOOGLE_DO_E2E, ...ASAAS_DO_E2E },
      wait: { stdout: /worker iniciado/ },
      reuseExistingServer: false,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      // Plano 29 (T10b): o Google falso, em memória; sobe antes de os dois acima serem usados pelo spec do Google Agenda
      command: 'node_modules/.bin/tsx e2e/google-falso.ts',
      env: { GOOGLE_FALSO_PORTA: googlePorta },
      url: `http://127.0.0.1:${googlePorta}/teste/estado`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      // Entrega 3 (E3-01): o Asaas falso, em memória; `/teste/pagar/{id}` manda o webhook ao app com o token do E2E
      command: 'node_modules/.bin/tsx e2e/asaas-falso.ts',
      env: {
        ASAAS_FALSO_PORTA: asaasPorta,
        ASAAS_API_KEY: ASAAS_DO_E2E.ASAAS_API_KEY,
        ASAAS_WEBHOOK_TOKEN: ASAAS_WEBHOOK_TOKEN_DO_E2E,
        ASAAS_WEBHOOK_URL: `${baseURL}/api/webhooks/asaas`,
      },
      url: `http://127.0.0.1:${asaasPorta}/teste/estado`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
