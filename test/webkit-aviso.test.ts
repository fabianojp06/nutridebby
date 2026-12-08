import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// SUS-117: o aviso da falha do WebKit noturno vive em workflow à parte. Um job com `issues: write` dentro do ci.yml
// (chamado pelo deploy.yml como workflow reutilizável só com leitura) derrubou o deploy (startup_failure, PR #94).
// Estas guardas leem os workflows como texto: são alarme contra engano, não barreira.
const PASTA = path.resolve('.github/workflows');
const semComentarios = (texto: string) =>
  texto
    .split('\n')
    .filter((linha) => !/^\s*#/.test(linha))
    .map((linha) => linha.replace(/\s+#.*$/, ''))
    .join('\n');
const ler = (nome: string) => semComentarios(readFileSync(path.join(PASTA, nome), 'utf8'));
const aviso = ler('webkit-aviso.yml');

describe('webkit-aviso.yml', () => {
  it('é o único workflow com issues: write', () => {
    expect(aviso).toMatch(/^\s*issues:\s*write\s*$/m);
    expect(ler('ci.yml')).not.toMatch(/issues:\s*write/);
    expect(ler('deploy.yml')).not.toMatch(/issues:\s*write/);
  });

  it('tem só as permissões mínimas', () => {
    const bloco = aviso.match(/^permissions:\n((?: {2}.+\n)+)/m)![1];
    const linhas = bloco
      .trim()
      .split('\n')
      .map((l) => l.trim())
      .sort();
    expect(linhas).toEqual(['actions: read', 'contents: read', 'issues: write']);
  });

  it('dispara por workflow_run do ci, só ao concluir, e só age no agendado da main com falha', () => {
    expect(aviso).toMatch(/workflow_run:\s*\n\s*workflows:\s*\[ci\]\s*\n\s*types:\s*\[completed\]/);
    expect(aviso).toContain("github.event.workflow_run.event == 'schedule'");
    expect(aviso).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(aviso).toContain("github.event.workflow_run.conclusion == 'failure'");
    expect(aviso).toContain('e2e-webkit');
    expect(readFileSync(path.join(PASTA, 'ci.yml'), 'utf8')).toMatch(/^name:\s*ci\s*$/m);
  });

  it('não usa pull_request_target, segredos, checkout nem o runner da VPS', () => {
    expect(aviso).not.toContain('pull_request_target');
    expect(aviso).not.toMatch(/secrets\./);
    expect(aviso).not.toMatch(/actions\/checkout/);
    expect(aviso).not.toContain('self-hosted');
    expect(aviso).toMatch(/runs-on:\s*ubuntu-latest/);
  });

  it('não interpola dados do evento direto no script (só em if: e em env:)', () => {
    const interpoladas = aviso.split('\n').filter((l) => /\$\{\{/.test(l));
    for (const linha of interpoladas) {
      expect(linha.trim(), linha).toMatch(/^([A-Z_]+:\s|github\.event\.workflow_run\.)/);
    }
  });

  it('o deploy não chama o workflow de aviso', () => {
    expect(ler('deploy.yml')).not.toContain('webkit-aviso');
    expect(ler('ci.yml')).not.toMatch(/uses:\s*\.\/\.github\/workflows\/webkit-aviso/);
  });
});
