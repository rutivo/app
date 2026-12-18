import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sanitizeState } from '../js/store.js';
test('una copia manipulada no cuela claves peligrosas ni tipos raros', () => {
  const evil = JSON.parse('{"mov":[{"id":"a","f":"2026-12-01","i":5,"__proto__":{"admin":true}}],"srv":"no es lista","cfg":{"nom":"X","constructor":{"prototype":{"x":1}}},"fac":[1,"x",{"id":"f"}],"raro":1}');
  const s = sanitizeState(evil);
  assert.equal(s.mov.length, 1);
  assert.equal(Object.getPrototypeOf(s.mov[0]), Object.prototype);
  assert.equal(s.mov[0].admin, undefined);
  assert.deepEqual(s.srv, []);
  assert.equal(s.cfg.nom, 'X');
  assert.equal(Object.hasOwn(s.cfg, 'constructor'), false);
  assert.deepEqual(s.fac, [{ id: 'f' }]);
  assert.equal(s.raro, undefined);
  assert.equal({}.admin, undefined);
});

test('apuntes dañados (sin fecha de texto) se descartan; los buenos y las facturas siguen', () => {
  const s = sanitizeState({ mov: [{ id: 'bueno', f: '2026-12-01', t: 'in', i: 20 }, { id: 'x' }, { id: 'y', f: 20261201 }],
    jor: [{ id: 'j', f: '2026-12-01', ki: '123' }, { id: 'j2', ki: '<img src=x onerror=alert(1)>' }], fac: [{ id: 'f1', fecha: '2026-12-01' }], prv: [{ id: 'p', nom: 'A' }] });
  assert.deepEqual(s.mov.map((x) => x.id), ['bueno']);
  assert.deepEqual(s.jor.map((x) => x.id), ['j']);
  assert.equal(s.jor[0].ki, '123', 'los km guardados como texto no cambian');
  assert.equal(s.fac.length, 1);
  assert.equal(s.prv.length, 1);
});
