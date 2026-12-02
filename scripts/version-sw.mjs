// Calcula la huella de la versión (todos los archivos de FILES en sw.js) y la
// escribe en sw.js. Uso: npm run version   ·   --check: solo comprueba.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SW = join(ROOT, 'sw.js');

export function swFiles(src = readFileSync(SW, 'utf8')) {
  const list = src.match(/const FILES = \[([\s\S]*?)\];/)[1];
  return [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

export function fingerprint(files = swFiles()) {
  const h = createHash('sha256');
  for (const f of [...files].sort()) {
    const path = f === './' ? 'index.html' : f.replace(/^\.\//, '');
    h.update(f + '\0');
    h.update(readFileSync(join(ROOT, path)));
    h.update('\0');
  }
  return h.digest('hex').slice(0, 12);
}

export const currentVersion = (src = readFileSync(SW, 'utf8')) => (src.match(/const VERSION = '([^']*)';/) || [])[1];

/** Huella de cada archivo (para que al actualizar el móvil baje solo lo que ha cambiado). */
export function fileHashes(files = swFiles()) {
  const out = {};
  for (const f of [...files].sort()) {
    const path = f === './' ? 'index.html' : f.replace(/^\.\//, '');
    out[f] = createHash('sha256').update(readFileSync(join(ROOT, path))).digest('hex').slice(0, 16);
  }
  return out;
}
export const currentHashes = (src = readFileSync(SW, 'utf8')) => { const m = src.match(/const HASHES = (\{[^\n]*\});/); return m ? JSON.parse(m[1]) : null; };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const src = readFileSync(SW, 'utf8');
  const want = fingerprint(swFiles(src));
  if (process.argv.includes('--check')) {
    const ok = currentVersion(src) === want && JSON.stringify(currentHashes(src)) === JSON.stringify(fileHashes(swFiles(src)));
    console.log(ok ? 'Versión al día: ' + want : 'Falta actualizar la versión: npm run version');
    process.exit(ok ? 0 : 1);
  }
  writeFileSync(SW, src.replace(/const VERSION = '[^']*';/, "const VERSION = '" + want + "';").replace(/const HASHES = \{[^\n]*\};/, () => 'const HASHES = ' + JSON.stringify(fileHashes(swFiles(src))) + ';'));
  console.log('Versión: ' + want);
}
