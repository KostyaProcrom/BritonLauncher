import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const buildDir = path.join(root, 'build');
const publicDir = path.join(root, 'public');

const svg = await fs.readFile(path.join(publicDir, 'logo.svg'), 'utf8');

// The app icon uses the full-bleed tile; slightly larger corner radius reads better at small sizes.
function iconSvg(size) {
  return svg.replace('width="64" height="64"', `width="${size}" height="${size}"`);
}

await fs.mkdir(buildDir, { recursive: true });

const icon512 = await sharp(Buffer.from(iconSvg(512))).resize(512, 512).png().toBuffer();
await fs.writeFile(path.join(buildDir, 'icon.png'), icon512);

const icoBuffers = [];
for (const size of [16, 24, 32, 48, 64, 128, 256]) {
  const png = await sharp(Buffer.from(iconSvg(size)), { density: 600 }).resize(size, size).png().toBuffer();
  icoBuffers.push(png);
}
const ico = await pngToIco(icoBuffers);
await fs.writeFile(path.join(buildDir, 'icon.ico'), ico);

// Friendly sizes for README / docs.
await sharp(Buffer.from(iconSvg(512)), { density: 600 }).resize(256, 256).png().toFile(path.join(buildDir, 'icon-256.png'));
await sharp(Buffer.from(iconSvg(512)), { density: 600 }).resize(64, 64).png().toFile(path.join(publicDir, 'favicon.png'));

console.log('Icons generated: build/icon.png, build/icon.ico, public/favicon.png');
