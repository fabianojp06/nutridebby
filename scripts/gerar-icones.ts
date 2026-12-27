// D21 / P09-05: ícones do PWA a partir dos SVG (rodar com `pnpm icones` quando a arte mudar; os PNG ficam no repositório).
// Logo do sistema (modelo 5): icone.svg = símbolo branco sobre verde (app do paciente e favicon); painel.svg = símbolo colorido sobre creme (painel).
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const conjuntos: [string, [string, number][]][] = [
  ['public/icones/icone.svg', [
    ['public/icones/icone-192.png', 192],
    ['public/icones/icone-512.png', 512],
    ['public/icones/icone-maskable-512.png', 512],
    ['public/icones/apple-touch-icon.png', 180],
  ]],
  ['public/icones/painel.svg', [
    ['public/icones/painel-192.png', 192],
    ['public/icones/painel-512.png', 512],
    ['public/icones/painel-maskable-512.png', 512],
    ['public/icones/painel-apple-touch-icon.png', 180],
  ]],
];
let n = 0;
for (const [origem, saidas] of conjuntos) {
  const svg = await readFile(origem);
  for (const [arquivo, lado] of saidas) {
    await sharp(svg, { density: 384 }).resize(lado, lado).png({ compressionLevel: 9 }).toFile(arquivo);
    n++;
  }
}

// favicon.ico: um ICO com 3 imagens PNG (16, 32 e 48 px) do mesmo ícone do app; o sharp não grava .ico, então o contêiner é montado aqui
const lados = [16, 32, 48];
const svgIcone = await readFile('public/icones/icone.svg');
const pngs = await Promise.all(lados.map((l) => sharp(svgIcone, { density: 384 }).resize(l, l).png({ compressionLevel: 9 }).toBuffer()));
const cabeca = Buffer.alloc(6 + 16 * pngs.length);
cabeca.writeUInt16LE(0, 0); // reservado
cabeca.writeUInt16LE(1, 2); // tipo 1 = ícone
cabeca.writeUInt16LE(pngs.length, 4);
let deslocamento = cabeca.length;
pngs.forEach((png, i) => {
  const e = 6 + 16 * i;
  cabeca.writeUInt8(lados[i]!, e); // largura
  cabeca.writeUInt8(lados[i]!, e + 1); // altura
  cabeca.writeUInt16LE(1, e + 4); // planos
  cabeca.writeUInt16LE(32, e + 6); // bits por pixel
  cabeca.writeUInt32LE(png.length, e + 8);
  cabeca.writeUInt32LE(deslocamento, e + 12);
  deslocamento += png.length;
});
await writeFile('src/app/favicon.ico', Buffer.concat([cabeca, ...pngs]));
n++;
console.log(`ícones gerados: ${n}`);

