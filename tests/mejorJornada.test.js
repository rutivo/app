// Mi mejor jornada y resumen de inicio: facturación, gastos y beneficio por separado, sin contar dos veces.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, weekdayOf } from '../js/graficas.js';
import { bestJourney, homeSummary, mondayOf } from '../js/mejorJornada.js';

process.env.TZ = 'Europe/Madrid';
const TODAY = '2026-11-30'; // lunes

/** 60 días: viernes 300 € de ingresos, el resto 150 €; gasolina 20 €/día; transfer cobrado (apunte de Caja + servicio). */
function data() {
  const mov = [];
  const jor = [];
  const srv = [];
  for (let k = 1; k <= 60; k++) {
    const f = addDays(TODAY, -k);
    const fri = weekdayOf(f) === 4;
    mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: fri ? 300 : 150, c: 'Taxímetro' });
    mov.push({ id: 'g' + k, f, t: 'out', p: 'tarjeta', i: 20, c: 'Gasolina' });
    jor.push({ f, hi: '07:00', hf: fri ? '17:00' : '15:00' });
  }
  // Transfer cobrado: su dinero ya está en la Caja (mid). El servicio NO se suma otra vez.
  srv.push({ id: 's', f: addDays(TODAY, -2), i: 80, p: 'efectivo', mid: 'm' });
  mov.push({ id: 'm', f: addDays(TODAY, -2), t: 'in', p: 'efectivo', i: 80, c: 'Transfer: Hotel' });
  return { mov, jor, srv, gas: [{ f: addDays(TODAY, -1), i: 20, mid: 'g1' }] };
}

test('inicio: hoy y semana (lunes → hoy) con facturación, gastos y beneficio', () => {
  const S = data();
  S.mov.push({ id: 'h1', f: TODAY, t: 'in', p: 'efectivo', i: 45, c: 'T' }, { id: 'h2', f: TODAY, t: 'out', p: 'tarjeta', i: 5, c: 'Peaje' });
  const h = homeSummary(S, TODAY);
  assert.deepEqual(h.today, { inc: 45, out: 5, net: 40 });
  assert.equal(mondayOf(TODAY), TODAY);
  assert.deepEqual(h.week, { inc: 45, out: 5, net: 40 });
  assert.deepEqual(h.prevWeek, { inc: 150, out: 20, net: 130 }, 'mismo tramo de la semana pasada: el lunes 23');
  assert.equal(h.weekChange, -69);
  const h2 = homeSummary(S, '2026-11-29'); // domingo
  assert.equal(h2.week.inc, 150 * 6 + 300 + 80, 'lunes 23 → domingo 29 (7 días), con el transfer una sola vez');
  assert.equal(h2.week.out, 20 * 7);
});

test('mi mejor jornada: viernes es el mejor día, gasto medio real, objetivo alcanzable y evolución', () => {
  const b = bestJourney(data(), TODAY);
  assert.equal(b.enough, true);
  assert.equal(b.worked, 60);
  assert.equal(b.best.name, 'Viernes');
  assert.equal(b.best.inc, 300);
  assert.equal(b.best.net, 280, 'beneficio = facturación − gastos');
  assert.equal(b.avgDay.out, 20);
  assert.equal(b.avgDay.fuel, 20);
  assert.equal(b.totals.inc, 150 * 51 + 300 * 9 + 80 - 0, 'transfer contado una vez (por su apunte de Caja)');
  assert.equal(b.weakest.length, 3);
  assert.ok(b.weakest.every((d) => d.ph !== null), 'con horas: las más flojas por €/hora');
  assert.equal(b.weeks.length, 8);
  assert.ok(b.goal && b.goal.eur === 130 && b.goal.hit >= 1, JSON.stringify(b.goal));
  assert.deepEqual(b.hours, [], 'sin cobros con hora no inventa franjas');
});

test('pocos datos: lo dice y no calcula nada', () => {
  const b = bestJourney({ mov: [{ f: TODAY, t: 'in', i: 50, c: 'T' }], jor: [] }, TODAY);
  assert.deepEqual(b, { enough: false, worked: 1, need: 7 });
});
