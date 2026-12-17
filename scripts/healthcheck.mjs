// HEALTHCHECK da imagem (Segurança, 16/12/2026: deploy sem queda). Com ele, o Swarm só tira o contêiner antigo do ar
// quando o novo já responde (o serviço usa "start-first"); sem ele, o antigo parava logo que o novo era criado, antes
// do `next start` ouvir na porta, e havia alguns segundos de 502 a cada deploy.
//
// É um teste de "está vivo", não de saúde do sistema: 200 e 503 do /api/health contam como vivo. O 503 quer dizer banco
// fora ou worker sem batimento; reiniciar o app não resolve nenhum dos dois, e o monitor externo já avisa desses casos.
// Só falha quando o app não responde (travado ou não subiu), e aí o Swarm o reinicia.
//
// O app e o worker usam a mesma imagem. O papel sai do processo 1 (o entrypoint troca o shell pelo `next start` ou pelo
// worker), e não do APP_ROLE, porque o modo também pode vir como argumento. Fora do app, sai 0.
import { readFileSync } from 'node:fs';

let processo1 = '';
try {
  processo1 = readFileSync('/proc/1/cmdline', 'utf8').split('\0').join(' ');
} catch {
  process.exit(0);
}
if (!/\bnext\b.*\bstart\b/.test(processo1)) process.exit(0);

const porta = process.env.PORT || '3000';
try {
  const resposta = await fetch(`http://127.0.0.1:${porta}/api/health`, { signal: AbortSignal.timeout(4000) });
  process.exit(resposta.status === 200 || resposta.status === 503 ? 0 : 1);
} catch {
  process.exit(1);
}
