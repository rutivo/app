// Cobro rápido: solo importes que de verdad repites (60 días), con su concepto; nunca transfers ni gastos.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quickAmounts } from '../js/cobroRapido.js';

test('los importes que más cobras, de menor a mayor, con el concepto habitual', () => {
  const mov = [];
  const add = (i, n, c = 'Taxímetro', f = '2026-11-20', t = 'in') => { for (let k = 0; k < n; k++) mov.push({ f, t, i, c, p: 'efectivo' }); };
  add(15, 6);
  add(12, 4, 'Carrera');
  add(20, 3);
  add(7.5, 2);
  add(33, 1); // una sola vez: no sale
  add(50, 9, 'Transfer: Hotel'); // transfers: no
  add(60, 9, 'Gasolina', '2026-11-20', 'out'); // gastos: no
  add(25, 9, 'Taxímetro', '2026-08-01'); // más de 60 días: no
  const q = quickAmounts(mov, '2026-11-30');
  assert.deepEqual(q.map((x) => x.i), [7.5, 12, 15, 20]);
  assert.equal(q.find((x) => x.i === 12).c, 'Carrera');
  assert.deepEqual(quickAmounts([], '2026-11-30'), [], 'sin historial no inventa importes');
  assert.equal(quickAmounts(mov, '2026-11-30', 2).length, 2);
});
