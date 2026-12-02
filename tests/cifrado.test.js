// Copias cifradas: se recuperan exactas con la contraseña buena; con otra, o tocando el archivo, no.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupPasswordProblem, decryptBackup, encryptBackup, isEncryptedBackup } from '../js/cifrado.js';

const COPIA = JSON.stringify({ mov: [{ id: 'm1', f: '2026-12-02', t: 'in', p: 'efectivo', i: 24.5, c: 'Carrera aeropuerto ñ €' }], srv: [], cfg: { nom: 'Antonio', nif: '00000000T' } });

test('cifrar y descifrar devuelve la copia exacta (prueba de restauración)', async () => {
  const f = await encryptBackup(COPIA, 'Taxi2026segura', 100000);
  assert.ok(isEncryptedBackup(f));
  assert.ok(!f.includes('Antonio') && !f.includes('00000000T') && !f.includes('Carrera'), 'el archivo no deja ver nada');
  assert.equal(await decryptBackup(f, 'Taxi2026segura'), COPIA);
  assert.equal(isEncryptedBackup(COPIA), false, 'una copia normal no se toma por cifrada');
});

test('con otra contraseña, o con el archivo alterado, NO se restaura nada', async () => {
  const f = await encryptBackup(COPIA, 'Taxi2026segura', 100000);
  await assert.rejects(decryptBackup(f, 'taxi2026segura'), /contraseña/);
  const d = JSON.parse(f);
  const c = Buffer.from(d.c, 'base64'); c[5] ^= 1;
  await assert.rejects(decryptBackup(JSON.stringify({ ...d, c: c.toString('base64') }), 'Taxi2026segura'), /contraseña/, 'un byte cambiado se detecta');
  // Tocar las vueltas en el archivo no rebaja la protección: nunca menos de 100.000 (y con otro número no abre)
  const g = JSON.parse(await encryptBackup(COPIA, 'Taxi2026segura', 150000));
  await assert.rejects(decryptBackup(JSON.stringify({ ...g, it: 1 }), 'Taxi2026segura'), /contraseña/, 'no se puede rebajar la protección tocando el archivo');
});

test('misma copia y contraseña → archivos distintos (sal y vector al azar); por defecto 600.000 vueltas', async () => {
  const a = JSON.parse(await encryptBackup(COPIA, 'Taxi2026segura', 100000));
  const b = JSON.parse(await encryptBackup(COPIA, 'Taxi2026segura', 100000));
  assert.notEqual(a.c, b.c);
  assert.notEqual(a.s, b.s);
  const def = JSON.parse(await encryptBackup('x', 'Taxi2026segura'));
  assert.equal(def.it, 600000);
});

test('contraseña de la copia: mínimo 8, con letras y números', () => {
  assert.match(backupPasswordProblem('abc1'), /8/);
  assert.match(backupPasswordProblem('abcdefgh'), /letras y números/);
  assert.equal(backupPasswordProblem('taxi2026'), '');
});
