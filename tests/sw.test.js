import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT, currentVersion, fingerprint, swFiles } from '../scripts/version-sw.mjs';

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test('la versión de sw.js corresponde a los archivos actuales (si falla: npm run version)', () => {
  assert.equal(currentVersion(), fingerprint());
});

test('todos los archivos de la app están en la lista de sw.js (abre sin conexión)', () => {
  const listed = new Set(swFiles());
  const own = [...walk(join(ROOT, 'js')), ...walk(join(ROOT, 'css')), ...walk(join(ROOT, 'fonts'))].map((f) => './' + relative(ROOT, f).replaceAll('\\', '/'));
  const missing = own.filter((f) => !listed.has(f));
  assert.deepEqual(missing, []);
});

test('todo lo que está en la lista existe', () => {
  for (const f of swFiles()) if (f !== './') assert.ok(existsSync(join(ROOT, f)), f);
});

test('las librerías con versión fija (motor de voz, lector de tickets) van a una caché que NO se borra al actualizar', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(join(ROOT, 'sw.js'), 'utf8');
  const LIBS = src.match(/const LIBS = '([^']+)'/)[1];
  const FIXED_LIB = new Function('return ' + src.match(/const FIXED_LIB = (\/.+\/i);/)[1])();
  const ours = new Function('CACHE', 'return ' + src.match(/const ours = (\(k\) => [^;]+);/)[1])('rutivo-nueva');
  assert.equal(ours(LIBS), false, 'la caché de librerías se conserva al actualizar');
  assert.equal(ours('transformers-cache'), false, 'los modelos de voz se conservan');
  assert.equal(ours('rutivo-vieja'), true, 'las versiones viejas de la app sí se borran');
  for (const u of ['https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2/dist/transformers.min.js', 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2/dist/ort-wasm-simd-threaded.jsep.wasm', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js', 'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.1.1/tesseract-core-simd-lstm.wasm.js']) assert.ok(FIXED_LIB.test(u), u);
  for (const u of ['https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/x.js', 'https://cdn.jsdelivr.net/npm/tesseract.js/dist/x.js', 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@latest/dist/x.js', 'https://example.com/npm/a@1.2.3/x.js']) assert.ok(!FIXED_LIB.test(u), 'sin versión exacta no se guarda para siempre: ' + u);
});

test('la huella de cada archivo (actualizaciones por partes) está al día (si falla: npm run version)', async () => {
  const { currentHashes, fileHashes } = await import('../scripts/version-sw.mjs');
  assert.deepEqual(currentHashes(), fileHashes());
});
