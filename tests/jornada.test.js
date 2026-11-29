import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareDay, dayStats, formatHours, hoursOf } from '../js/jornada.js';

const mov = (f, t, i) => ({ f, t, i, p: 'efectivo' });

test('horas trabajadas, también cruzando la medianoche', () => {
  assert.equal(hoursOf({ hi: '07:30', hf: '15:30' }), 8);
  assert.equal(hoursOf({ hi: '20:00', hf: '02:30' }), 6.5);
  assert.equal(hoursOf({ hi: '07:30' }), null);
  assert.equal(formatHours(8.0833), '8 h 05 min');
});

test('beneficio del día con todos los ingresos y gastos, por km y por hora', () => {
  const m = [mov('2026-11-19', 'in', 235), mov('2026-11-19', 'in', 60), mov('2026-11-19', 'out', 15), mov('2026-11-18', 'in', 999)];
  const s = dayStats(m, '2026-11-19', { ki: 20000, kf: 20140, hi: '07:30', hf: '15:30' });
  assert.deepEqual(s, { day: '2026-11-19', inc: 295, out: 15, ben: 280, km: 140, h: 8, perKm: 2, perH: 35, tips: 0, takings: 295, count: 2 });
});

test('sin km ni horas no hay €/km ni €/h', () => {
  const s = dayStats([mov('2026-11-19', 'in', 50)], '2026-11-19', undefined);
  assert.equal(s.perKm, null);
  assert.equal(s.perH, null);
});

test('comparación con la media, récord y objetivo', () => {
  const m = [];
  for (let d = 10; d <= 15; d++) m.push(mov('2026-11-' + d, 'in', 120), mov('2026-11-' + d, 'out', 20));
  m.push(mov('2026-11-19', 'in', 295), mov('2026-11-19', 'out', 15));
  const jor = [{ f: '2026-11-15', ki: 0, kf: 200 }, { f: '2026-11-19', ki: 0, kf: 140 }];
  const c = compareDay({ mov: m, jor }, '2026-11-19', 250);
  assert.equal(c.avgBen, 100);
  assert.equal(c.vsAvg, 180);
  assert.equal(c.avgPerKm, 0.5);
  assert.equal(c.kmVsAvg, 300);
  assert.equal(c.record, true);
  assert.equal(c.goalMet, true);
  assert.equal(c.pastDays, 6);
});

test('sin historial no hay récord ni comparación', () => {
  const c = compareDay({ mov: [mov('2026-11-19', 'in', 50)], jor: [] }, '2026-11-19');
  assert.equal(c.record, false);
  assert.equal(c.vsAvg, null);
});

// ---------- propinas, reparto y parte de turno ----------
import { isTip, shiftReport, splitDay } from '../js/jornada.js';
const D = '2026-11-23';
const mv = [
  { id: '1', f: D, t: 'in', p: 'efectivo', i: 60, c: 'Carrera' },
  { id: '2', f: D, t: 'in', p: 'tarjeta', i: 48, c: 'Carrera aeropuerto' },
  { id: '3', f: D, t: 'in', p: 'efectivo', i: 5, c: 'Propina' },
  { id: '4', f: D, t: 'out', p: 'tarjeta', i: 8, c: 'Gasolina' },
  { id: '5', f: '2026-11-22', t: 'in', p: 'efectivo', i: 99, c: 'Otro día' },
];
test('propinas: no cuentan como recaudación y se suman aparte', () => {
  const st = dayStats(mv, D, { ki: 100, kf: 310, hi: '07:00', hf: '15:30' });
  assert.equal(isTip(mv[2]), true);
  assert.equal(isTip({ t: 'out', c: 'propina' }), false);
  assert.equal(st.inc, 113); assert.equal(st.tips, 5); assert.equal(st.takings, 108); assert.equal(st.ben, 105);
});
test('reparto: % sobre (recaudación − gastos); las propinas son del conductor', () => {
  const st = dayStats(mv, D, null);
  assert.equal(splitDay(st, 0), null);
  assert.deepEqual(splitDay(st, 50), { pct: 50, base: 100, driver: 50, owner: 50, tips: 5, driverTotal: 55 });
  assert.equal(splitDay({ takings: 10, out: 30, tips: 0 }, 50).base, 0); // gastos mayores que la recaudación: nunca negativo
  assert.equal(splitDay(st, 150).pct, 100);
});
test('parte de turno: texto para WhatsApp con los datos del día', () => {
  const st = dayStats(mv, D, { ki: 100, kf: 310, hi: '07:00', hf: '15:30' });
  const t = shiftReport(st, { hi: '07:00', hf: '15:30' }, mv, 50);
  for (const x of ['Parte de turno · 23/11/2026', '07:00 – 15:30 (8 h 30 min)', '210 km', '2 carreras', 'Propinas', 'Balance del día', 'Reparto 50 %', '(incluye propinas)']) assert.ok(t.includes(x), x + '\n' + t);
  assert.ok(!t.includes('99'), 'no mezcla otros días');
  assert.ok(!shiftReport(dayStats(mv, D, null), null, mv, 0).includes('Reparto'));
});
