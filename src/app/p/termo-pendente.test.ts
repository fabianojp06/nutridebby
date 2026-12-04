import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Plano 28, normas I-2 da T7 (decisão da orquestradora, 24/11/2026: opção (a)): `permitirTermoPendente` (o portal sem o
 * termo do app aceito) vale SÓ para a própria tela do termo (`/p/termo`, página e ação, antes do Plano 28), para as ações
 * de retirar a autorização e de apagar a opinião e para a visão mínima `/p/termo/opiniao`. Nada mais do portal. Esta
 * guarda lista os usos em `src/` (fora de testes; `paciente-session.ts` é quem define a opção) e quebra com qualquer uso
 * novo — e, em `opiniao/actions.ts`, com o uso fora das duas ações.
 */
const semComentarios = (codigo: string) => codigo.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
const usos = (codigo: string) => semComentarios(codigo).split('permitirTermoPendente').length - 1;

const PERMITIDOS: Readonly<Record<string, number>> = {
  'src/lib/paciente-session.ts': 2, // a definição da opção
  'src/app/p/termo/page.tsx': 1,
  'src/app/p/termo/actions.ts': 1,
  // Plano 28 (normas I-2 da T7)
  'src/app/p/(portal)/opiniao/actions.ts': 2,
  'src/app/p/termo/opiniao/page.tsx': 1,
};

const fontes = (): string[] =>
  readdirSync(path.resolve('src'), { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && /\.tsx?$/.test(d.name) && !/\.test\.tsx?$/.test(d.name))
    .map((d) => path.relative(process.cwd(), path.join(d.parentPath, d.name)).split(path.sep).join('/'));

/** As funções exportadas de um arquivo de ações cujo corpo usa a opção. */
const funcoesQueUsam = (codigo: string): string[] =>
  [...semComentarios(codigo).matchAll(/export async function (\w+)\([\s\S]*?\n\}\n/g)].filter((m) => usos(m[0]) > 0).map((m) => m[1]);

describe('permitirTermoPendente só onde o termo pendente é permitido (normas I-2 da T7)', () => {
  it('os usos em src/ são exatamente os permitidos', () => {
    const todos = fontes();
    expect(todos.length).toBeGreaterThan(500);
    const achados = Object.fromEntries(todos.map((f) => [f, usos(readFileSync(f, 'utf8'))]).filter(([, n]) => (n as number) > 0));
    expect(achados).toEqual(PERMITIDOS);
  });

  it('em opiniao/actions.ts, só retirar e apagar (enviar e alterar exigem o termo aceito)', () => {
    const codigo = readFileSync('src/app/p/(portal)/opiniao/actions.ts', 'utf8');
    expect(funcoesQueUsam(codigo).sort()).toEqual(['apagarOpiniaoAction', 'retirarAutorizacaoAction']);
    const exportadas = [...codigo.matchAll(/export async function (\w+)/g)].map((m) => m[1]).sort();
    expect(exportadas).toEqual(['alterarOpiniaoAction', 'apagarOpiniaoAction', 'enviarOpiniaoAction', 'retirarAutorizacaoAction']);
  });

  it('a guarda acha um uso novo (controle negativo) e ignora o comentário', () => {
    const novo = "export async function enviarOpiniaoAction() {\n  const { ctx } = await requirePaciente(TELA, { permitirTermoPendente: true });\n}\n";
    expect(usos(novo)).toBe(1);
    expect(funcoesQueUsam(novo)).toEqual(['enviarOpiniaoAction']);
    expect(usos('// permitirTermoPendente\n/* permitirTermoPendente */')).toBe(0);
  });
});
