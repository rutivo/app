// Calendario (festivos de Málaga) y los nuevos analistas económicos: jornada larga, franjas y tipo de día.
// Todo con datos reales de la Caja/Jornada; ningún importe se cambia ni se cuenta dos veces.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayKind, dayTypeStats, easter, holidayOf, holidays, holyWeek, upcoming } from '../js/calendario.js';
import { addDays } from '../js/graficas.js';
import { calendarAgent, hoursAgent, workloadAgent } from '../js/radarAnalista.js';

process.env.TZ = 'Europe/Madrid';

test('Pascua y festivos oficiales (sin traslados)', () => {
  assert.equal(easter(2026), '2026-04-05');
  assert.equal(easter(2027), '2027-03-28');
  assert.equal(easter(2024), '2024-03-31');
  const h = holidays(2026).map((x) => x.f);
  for (const f of ['2026-01-01', '2026-01-06', '2026-02-28', '2026-04-02', '2026-04-03', '2026-05-01', '2026-08-15', '2026-08-19', '2026-09-08', '2026-10-12', '2026-11-01', '2026-12-06', '2026-12-08', '2026-12-25']) assert.ok(h.includes(f), f);
  assert.equal(h.length, 14);
  assert.equal(holidayOf('2026-12-08').name, 'Inmaculada');
  assert.equal(dayKind('2026-12-08'), 'festivo');
  assert.equal(dayKind('2026-12-05'), 'finde');
  assert.equal(dayKind('2026-12-09'), 'laborable');
  assert.ok(holyWeek('2026-03-30') && !holyWeek('2026-04-06'));
  const up = upcoming('2026-11-30', 14);
  assert.deepEqual(up.map((u) => u.f), ['2026-12-06', '2026-12-08']);
});

/** 120 días: laborables 150 €, fines de semana 220 €, festivos 260 € (ingresos); gasolina 20 € cada día. */
function caja(today) {
  const mov = [];
  for (let k = 1; k <= 120; k++) {
    const f = addDays(today, -k);
    const kind = dayKind(f);
    mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: kind === 'festivo' ? 260 : kind === 'finde' ? 220 : 150, c: 'Taxímetro' });
    mov.push({ id: 'g' + k, f, t: 'out', p: 'tarjeta', i: 20, c: 'Gasolina' });
  }
  return { mov, srv: [], gas: [], jor: [], cfg: {} };
}

test('tipo de día con la Caja: medias reales por día trabajado, gasolina contada una vez', () => {
  const st = dayTypeStats(caja('2026-11-30'), '2026-11-30', 120);
  assert.equal(st.laborable.avgInc, 150);
  assert.equal(st.finde.avgInc, 220);
  assert.equal(st.festivo.avgInc, 260);
  assert.equal(st.laborable.avgNet, 130, 'ingresos − gasolina, una sola vez');
  assert.equal(st.laborable.days + st.finde.days + st.festivo.days, 119, 'ventana de 120 días contando hoy');
});

test('analista de calendario: fines de semana y festivos frente a laborables, y aviso del próximo festivo', () => {
  const recs = calendarAgent(caja('2026-11-30'), '2026-12-03');
  const finde = recs.find((r) => r.id === 'cal-finde');
  assert.match(finde.title, /47 % más/);
  const fest = recs.find((r) => r.id === 'cal-festivo');
  assert.ok(fest, 'festivos con datos suficientes');
  const next = recs.find((r) => /^cal-prox-/.test(r.id));
  assert.match(next.title, /Constitución|Inmaculada/);
  assert.match(next.action, /trabájalo/);
  assert.deepEqual(calendarAgent({ mov: [] }, '2026-12-03'), [], 'sin datos no dice nada');
});

test('analista de jornada: detecta cuándo trabajas demasiado para lo que sacas', () => {
  const today = '2026-11-30';
  const mov = [];
  const jor = [];
  for (let k = 1; k <= 30; k++) {
    const f = addDays(today, -k);
    const long = k % 2 === 0;
    // Normales: 8 h y 200 € limpios (25 €/h). Largas: 12 h y 230 € (19,2 €/h)
    mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: long ? 250 : 220, c: 'Taxímetro' }, { id: 'o' + k, f, t: 'out', p: 'tarjeta', i: 20, c: 'Gasolina' });
    jor.push({ f, hi: '07:00', hf: long ? '19:00' : '15:00' });
  }
  const [r] = workloadAgent({ mov, jor }, today);
  assert.equal(r.id, 'jor-larga');
  assert.match(r.detected, /19,17 €\/h.*25,00 €\/h/);
  assert.equal(r.confidence, 'media');
  // Si las largas rinden igual, no hay consejo
  const even = mov.map((m) => (m.t === 'in' && jor.find((j) => j.f === m.f).hf === '19:00' ? { ...m, i: 320 } : m));
  assert.deepEqual(workloadAgent({ mov: even, jor }, today), []);
});

test('analista de franjas: solo con cobros que guardan la hora y suficientes días', () => {
  const today = '2026-11-30';
  const mov = [];
  for (let k = 1; k <= 20; k++) {
    const f = addDays(today, -k);
    mov.push({ f, t: 'in', i: 60, h: '19:10', c: 'T' }, { f, t: 'in', i: 15, h: '10:00', c: 'T' }, { f, t: 'in', i: 20, h: '13:30', c: 'T' }, { f, t: 'in', i: 18, h: '16:00', c: 'T' });
  }
  const [r] = hoursAgent({ mov }, today);
  assert.equal(r.title, 'Tu mejor franja histórica es de 18–20 h');
  assert.equal(hoursAgent({ mov: mov.map(({ h, ...m }) => m) }, today).length, 0, 'sin hora no inventa franjas');
});
