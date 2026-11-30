// Rutivo Radar: rentabilidad, analista, aprendizaje y simulador. Sobre todo:
// que el dinero no se cuente dos veces y que nada toque los datos reales.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../js/graficas.js';
import { dataAudit, forecast, metrics, profitability, serviceRanking } from '../js/radar.js';
import { coordinate, evaluateLearning, fuelAgent, learningOf, markRecommendation, metricValue } from '../js/radarAnalista.js';
import { baseline, simulate } from '../js/radarSim.js';

process.env.TZ = 'Europe/Madrid';
const TODAY = '2026-11-20';
const freeze = (o) => { if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) freeze(v); } return o; };

/** Caja con un servicio de Transfer cobrado y un repostaje, enlazados como hace la app. */
function linkedState() {
  return {
    mov: [
      { id: 'm1', f: TODAY, t: 'in', p: 'efectivo', i: 100, c: 'Transfer: Hotel' },
      { id: 'm2', f: TODAY, t: 'out', p: 'tarjeta', i: 50, c: 'Gasolina: Repsol' },
      { id: 'm3', f: TODAY, t: 'out', p: 'tarjeta', i: 20, c: 'Lavado' },
      { id: 'm4', f: TODAY, t: 'in', p: 'tarjeta', i: 30, c: 'Taxímetro' },
    ],
    srv: [
      { id: 's1', f: TODAY, h: '09:00', cl: 'Hotel', o: 'A', d: 'B', i: 100, p: 'efectivo', mid: 'm1' },
      { id: 's2', f: TODAY, h: '18:00', cl: 'Hotel', o: 'A', d: 'C', i: 80, p: 'pendiente' },
    ],
    gas: [{ id: 'g1', mid: 'm2', f: TODAY, i: 50, l: 40, p: 'tarjeta', s: 'Repsol' }],
    jor: [{ id: 'j1', f: TODAY, ki: 1000, kf: 1200, hi: '08:00', hf: '16:00' }],
    cfg: {},
  };
}

test('el dinero sale solo de la Caja: ni la gasolina ni los servicios se cuentan dos veces', () => {
  const m = metrics(freeze(linkedState()), TODAY, TODAY);
  assert.equal(m.inc, 130); // 100 del servicio cobrado + 30 del taxímetro (el pendiente no)
  assert.equal(m.out, 70); // 50 gasolina + 20 lavado (S.gas no se suma otra vez)
  assert.equal(m.net, 60);
  assert.equal(m.fuel, 50);
  assert.equal(m.opex, 20);
  assert.equal(m.fuel + m.opex, m.out);
  assert.equal(m.services, 2);
  assert.equal(m.perService, 30);
});

test('€/hora, €/km, consumo y precio por litro con la Jornada y los litros', () => {
  const m = metrics(linkedState(), TODAY, TODAY);
  assert.equal(m.hours, 8);
  assert.equal(m.perHour, 7.5); // 60 € limpio / 8 h
  assert.equal(m.km, 200);
  assert.equal(m.perKm, 0.3);
  assert.equal(m.l100, 20); // 40 l / 200 km
  assert.equal(m.pricePerLiter, 1.25);
  assert.equal(m.fuelPerKm, 0.25);
});

test('sin Jornada no se inventan horas ni km', () => {
  const s = { ...linkedState(), jor: [] };
  const m = metrics(s, TODAY, TODAY);
  assert.equal(m.perHour, null);
  assert.equal(m.perKm, null);
  assert.equal(m.l100, null);
});

/** 120 días seguidos: 150 € de ingresos y 30 € de gasolina cada día, 8 h y 200 km. */
function steadyState(days = 120) {
  const mov = [];
  const gas = [];
  const jor = [];
  for (let k = 0; k < days; k++) {
    const f = addDays(TODAY, -k);
    mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: 150, c: 'Taxímetro' }, { id: 'o' + k, f, t: 'out', p: 'tarjeta', i: 30, c: 'Gasolina' });
    gas.push({ id: 'g' + k, mid: 'o' + k, f, i: 30, l: 20, s: k % 2 ? 'Cara' : 'Barata' });
    jor.push({ id: 'j' + k, f, ki: 10000 + k * 300, kf: 10200 + k * 300, hi: '08:00', hf: '16:00' });
  }
  return { mov, gas, jor, srv: [], cfg: {} };
}

test('rangos y comparación con el periodo anterior de la misma duración', () => {
  const p = profitability(steadyState(), TODAY, '30d');
  assert.equal(p.cur.from, addDays(TODAY, -29));
  assert.equal(p.cur.inc, 4500);
  assert.equal(p.prev.inc, 4500);
  assert.equal(p.change.net, 0);
  assert.equal(p.series.length, 30);
  assert.equal(profitability(steadyState(), TODAY, '12m').series.length, 12);
  assert.ok([13, 14].includes(profitability(steadyState(), TODAY, '3m').series.length));
  assert.equal(profitability(steadyState(), TODAY, '7d').cur.net, 840);
});

test('previsión del cierre de mes: lo que llevas + la media de los días que quedan', () => {
  const f = forecast(steadyState(), TODAY);
  assert.equal(f.available, true);
  assert.equal(f.soFar.net, 20 * 120); // 1–20 de noviembre
  assert.equal(f.remainingDays, 10);
  assert.equal(f.net, 30 * 120);
  assert.equal(f.confidence, 'alta');
  const poor = forecast(steadyState(5), TODAY);
  assert.equal(poor.available, false);
  assert.equal(poor.net, null);
  assert.match(poor.note, /Faltan datos/);
});

test('ranking de servicios: importes tal cual, por proveedor y franja; pendientes señalados', () => {
  const r = serviceRanking(linkedState(), TODAY, TODAY);
  assert.equal(r.count, 2);
  assert.equal(r.best[0].i, 100);
  assert.equal(r.providers[0].pending, 80);
  assert.equal(r.bands.find((b) => b.id === 'manana').n, 1);
  assert.equal(r.bands.find((b) => b.id === 'noche').n, 1);
});

test('el auditor señala duplicados y huecos, sin cambiar nada', () => {
  const s = linkedState();
  s.mov.push({ id: 'dup', f: TODAY, t: 'out', p: 'tarjeta', i: 20, c: 'Lavado' });
  s.srv.push({ id: 's3', f: TODAY, i: 40, p: 'tarjeta' }); // cobrado sin apunte en Caja
  s.gas.push({ id: 'g2', f: TODAY, i: 30, l: 20 }); // repostaje sin apunte
  const frozen = freeze(JSON.parse(JSON.stringify(s)));
  const ids = dataAudit(frozen, TODAY).map((i) => i.id);
  assert.ok(ids.includes('dup') && ids.includes('srvcaja') && ids.includes('gascaja'));
});

test('analista: cada consejo trae qué detectó, datos, acción y confianza; nunca subir precios', () => {
  const s = steadyState();
  // Últimos 30 días: lavados disparados
  for (let k = 0; k < 4; k++) s.mov.push({ id: 'l' + k, f: addDays(TODAY, -k * 5), t: 'out', p: 'tarjeta', i: 25, c: 'Lavado' });
  const out = coordinate(freeze(s), TODAY);
  assert.ok(out.recommendations.length > 0);
  for (const r of out.recommendations) {
    assert.ok(r.title && r.detected && r.action && Array.isArray(r.evidence), r.id);
    assert.ok(['alta', 'media', 'baja'].includes(r.confidence), r.id);
    assert.doesNotMatch((r.title + r.action).toLowerCase(), /sube (el|los) precio|subir (el|los|tus) precio|cambia(r)? (la|las) tarifa/);
  }
  assert.ok(out.recommendations.some((r) => r.id === 'gasto-lavados'));
  assert.equal(out.agents.length, 9);
});

test('combustible: ahorro por gasolinera calculado con tus litros reales', () => {
  const s = steadyState(60);
  s.gas = s.gas.map((g, k) => ({ ...g, i: k % 2 ? 30 : 28 })); // Cara 1,50 €/l · Barata 1,40 €/l
  const r = fuelAgent(s, TODAY).find((x) => x.id === 'gas-gasolinera');
  assert.ok(r, 'debe proponer la gasolinera barata');
  assert.match(r.title, /Barata/);
  // media 1,45 €/l − 1,40 €/l = 0,05 €/l × ~20 l/día × 30,44 días ≈ 30 €/mes
  assert.ok(r.impact.eur > 25 && r.impact.eur < 35, String(r.impact.eur));
});

test('aprendizaje: descartar oculta 60 días; aplicar se comprueba a los 28 días', () => {
  const s = steadyState();
  for (let k = 0; k < 4; k++) s.mov.push({ id: 'l' + k, f: addDays(TODAY, -k * 5), t: 'out', p: 'tarjeta', i: 25, c: 'Lavado' });
  const first = coordinate(s, TODAY);
  const r = first.recommendations.find((x) => x.id === 'gasto-lavados');
  let L = markRecommendation(learningOf({}), r, 'descartar', TODAY);
  const hiddenNow = coordinate(s, TODAY, L);
  assert.ok(!hiddenNow.recommendations.some((x) => x.id === r.id));
  assert.equal(hiddenNow.hidden.find((x) => x.id === r.id).why, 'La descartaste');
  const off = coordinate(s, TODAY, { ...L, on: false }); // aprendizaje desactivado: vuelve a salir
  assert.ok(off.recommendations.some((x) => x.id === r.id));
  // Aplicada: a los 28 días los lavados ya no están → ha funcionado
  L = markRecommendation(learningOf({}), r, 'aplico', TODAY, metricValue(s, TODAY, r.metric.key));
  const later = addDays(TODAY, 30);
  const s2 = { ...s, mov: s.mov.concat(Array.from({ length: 30 }, (_, k) => ({ id: 'n' + k, f: addDays(TODAY, k + 1), t: 'in', i: 150, c: 'Taxímetro' }))) };
  const ev = evaluateLearning(L, s2, later);
  assert.equal(ev.changed, true);
  assert.equal(ev.learn.r[r.id].st, 'funciono');
  assert.equal(learningOf({ radar: ev.learn }).r[r.id].st, 'funciono');
});

test('simulador: sin cambios = situación actual; cada palanca hace lo que dice; datos intactos', () => {
  const s = freeze(steadyState());
  const before = JSON.stringify(s);
  const b = baseline(s, TODAY);
  const zero = simulate(b, {});
  assert.equal(zero.diffMonth, 0);
  assert.equal(zero.current.net, zero.scenario.net);
  const fuel = simulate(b, { fuelPct: 10 });
  assert.equal(fuel.scenario.fuel, Math.round(b.fuel * 0.9 * 100) / 100);
  assert.ok(fuel.diffMonth > 0 && fuel.diffYear === Math.round(fuel.diffMonth * 12 * 100) / 100);
  const occ = simulate(b, { occupancyPct: 10 });
  assert.equal(occ.scenario.inc, Math.round((b.inc * 1.1) * 100) / 100);
  assert.match(occ.hypotheses.join(' '), /tarifas del taxímetro son las mismas/);
  const less = simulate(b, { hoursWeek: -5 });
  assert.ok(less.diffMonth < 0);
  assert.equal(JSON.stringify(s), before);
});

test('simulador sin Jornada: las palancas que la necesitan se desactivan y lo dice', () => {
  const s = steadyState();
  s.jor = [];
  const r = simulate(baseline(s, TODAY), { kmPct: 20, hoursWeek: 5 });
  assert.equal(r.diffMonth, 0);
  assert.equal(r.unavailable.length, 2);
});

// ---------- correcciones de la auditoría independiente ----------
import { cleanJornadas, series } from '../js/radar.js';
import { pruneLearning, slugId, LEARN_MAX } from '../js/radarAnalista.js';

test('consumo con km en solo parte de los días: se escalan los km (no sale inflado)', () => {
  const mov = [];
  const jor = [];
  const gas = [];
  for (let k = 0; k < 10; k++) {
    const f = addDays(TODAY, -k);
    mov.push({ id: 'i' + k, f, t: 'in', i: 150, c: 'Taxímetro' });
    if (k < 6) jor.push({ id: 'j' + k, f, ki: 1000 * k, kf: 1000 * k + 200 }); // 6 de 10 días con km
  }
  gas.push({ id: 'g', mid: 'o', f: TODAY, i: 196, l: 140 });
  mov.push({ id: 'o', f: TODAY, t: 'out', i: 196, c: 'Gasolina' });
  const m = metrics({ mov, jor, gas }, addDays(TODAY, -9), TODAY);
  assert.equal(m.kmCoverage, 0.6);
  assert.equal(m.kmEstimated, 2000);
  assert.equal(m.l100, 7); // 140 l / 2000 km (antes salía 11,67)
});

test('jornadas de 24 h o más no cuentan; la de hoy en curso no es «incompleta»', () => {
  assert.equal(cleanJornadas([{ f: TODAY, hi: '08:00', hf: '08:00' }])[0].h, null);
  const issues = dataAudit({ mov: [], srv: [], gas: [], jor: [{ f: TODAY, hi: '08:00' }] }, TODAY);
  assert.ok(!issues.some((i) => i.id === 'jornada'));
  const old = dataAudit({ mov: [], srv: [], gas: [], jor: [{ f: addDays(TODAY, -2), hi: '08:00' }] }, TODAY);
  assert.ok(old.some((i) => i.id === 'jornada'));
});

test('la gráfica cubre exactamente el periodo elegido', () => {
  const s = steadyState();
  const w = series(s, TODAY, { days: 91 });
  assert.equal(w[0].from, addDays(TODAY, -90));
  assert.equal(w.reduce((a, x) => a + x.inc, 0), 91 * 150);
  const y = series(s, TODAY, { days: 365 });
  assert.ok(y[0].from >= addDays(TODAY, -364));
});

test('identificadores de proveedor sin choques por acentos', () => {
  assert.notEqual(slugId('Ñandú'), slugId('Andú'));
  assert.equal(slugId('Ñandú'), slugId('Ñandú'));
  assert.match(slugId('Hotel Riu'), /^hotel-riu-/);
});

test('lo aprendido no crece sin límite: caduca y como mucho 50', () => {
  const r = {};
  for (let k = 0; k < 80; k++) r['x' + k] = { st: 'aplico', d: addDays(TODAY, -k) };
  r.viejo = { st: 'descartada', d: addDays(TODAY, -61) };
  r.fallo = { st: 'no-funciono', d: addDays(TODAY, -200), e: addDays(TODAY, -91) };
  const L = pruneLearning({ v: 1, on: true, r }, TODAY);
  assert.equal(Object.keys(L.r).length, LEARN_MAX);
  assert.ok(!L.r.viejo && !L.r.fallo && L.r.x0 && !L.r.x79);
});

test('rápido con muchos datos: 10.000 apuntes en menos de 1,5 s (todo el Radar)', () => {
  const s = steadyState(730);
  for (let k = 0; k < 9000; k++) s.mov.push({ id: 'e' + k, f: addDays(TODAY, -(k % 700)), t: 'in', i: 20, c: 'Taxímetro' });
  const t0 = performance.now();
  profitability(s, TODAY, '12m');
  coordinate(s, TODAY);
  baseline(s, TODAY);
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, Math.round(ms) + ' ms');
});

test('las propinas cuentan como ingreso pero no como servicio (igual que Mi jornada)', () => {
  const s = linkedState();
  s.mov.push({ id: 'p1', f: TODAY, t: 'in', p: 'efectivo', i: 5, c: 'Propina' });
  const m = metrics(s, TODAY, TODAY);
  assert.equal(m.inc, 135);
  assert.equal(m.services, 2);
  assert.equal(m.tips, 5);
  assert.equal(m.perService, 32.5); // 65 € limpio / 2 servicios
});
