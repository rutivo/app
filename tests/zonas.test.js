// Rutivo Intelligence: zonas calientes con datos reales, predicción, ¿me muevo o espero?, aprendizaje
// verificable y coordinador honesto (sin datos → lo dice; nunca toca importes ni precios).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createIntel, IAGENTS } from '../js/inteligencia.js';
import { swarmIntent, planSteps } from '../js/enjambreComandos.js';
import { addrKey, alertOf, bestHours, cellOf, coordinate, costPerKm, coverage, dailyReport, distKm, heatmap, learn, moveOrWait, observations, parseZone, predict, snapZone, weekCalendar } from '../js/zonas.js';

process.env.TZ = 'Europe/Madrid';
const NOW = new Date('2026-11-27T10:00:00'); // viernes
const ZAMBRANO = { lat: 36.7117, lon: -4.4321 };
const CENTRO = { lat: 36.7197, lon: -4.4213 };
const LEJOS = { lat: 36.5100, lon: -4.8800 }; // Marbella
const day = (k) => { const d = new Date(NOW.getTime() - k * 864e5); return d.toISOString().slice(0, 10); };

/** 5 semanas: por la mañana (9:30-10:30) mucho trabajo en María Zambrano; por la tarde en el centro. */
function data() {
  const mov = [];
  for (let k = 1; k <= 35; k++) {
    const f = day(k);
    mov.push({ id: 'a' + k, f, t: 'in', p: 'efectivo', i: 18, c: 'Taxímetro', h: '09:50', z: snapZone(ZAMBRANO.lat, ZAMBRANO.lon) });
    if (k % 2) mov.push({ id: 'b' + k, f, t: 'in', p: 'tarjeta', i: 14, c: 'Taxímetro', h: '10:20', z: snapZone(ZAMBRANO.lat + 0.0005, ZAMBRANO.lon) });
    mov.push({ id: 'c' + k, f, t: 'in', p: 'efectivo', i: 12, c: 'Taxímetro', h: '18:00', z: snapZone(CENTRO.lat, CENTRO.lon) });
    mov.push({ id: 'd' + k, f, t: 'in', p: 'efectivo', i: 30, c: 'Taxímetro' }); // cobro antiguo sin zona ni hora
    mov.push({ id: 'g' + k, f, t: 'out', p: 'tarjeta', i: 6, c: 'Gasolina' });
  }
  const jor = Array.from({ length: 35 }, (_, k) => ({ f: day(k + 1), ki: 1000 * k, kf: 1000 * k + 120 }));
  const srv = [{ id: 's1', f: day(3), h: '10:00', o: 'Hotel Riu', d: 'Aeropuerto', i: 40, p: 'efectivo' }, { id: 's2', f: day(1), h: '23:59', o: 'Sin localizar', i: 50, p: 'efectivo' }];
  return { mov, srv, gas: [], jor, fac: [], prv: [], huc: [], cli: {}, cfg: {} };
}
const GEO = { [addrKey('Hotel Riu')]: { lat: 36.508, lon: -4.882 } };

test('zona redondeada a ~200 m y lectura segura', () => {
  assert.equal(snapZone(36.71173, -4.43214), '36.712,-4.432');
  assert.deepEqual(parseZone('36.712,-4.432'), { lat: 36.712, lon: -4.432 });
  assert.equal(parseZone('basura'), null);
  assert.equal(parseZone('0.000,0.000'), null);
  assert.equal(snapZone(NaN, 1), '');
  assert.ok(Math.abs(distKm(ZAMBRANO, CENTRO) - 1.3) < 0.3);
});

test('observaciones: solo cobros con zona y hora, transfers por su recogida localizada, nada del futuro', () => {
  const S = data();
  const obs = observations(S, GEO, NOW);
  assert.ok(obs.every((o) => o.src === 'caja' || o.src === 'transfer'));
  assert.equal(obs.filter((o) => o.src === 'transfer').length, 1, 'el transfer sin dirección localizada no cuenta');
  assert.ok(!obs.some((o) => o.i === 30), 'los cobros sin zona no entran');
  const future = observations({ mov: [{ t: 'in', f: '2026-11-27', h: '11:00', z: '36.712,-4.432', i: 9 }] }, {}, NOW);
  assert.equal(future.length, 0, 'un cobro de dentro de una hora no es un dato real todavía');
  const cov = coverage(S, obs, NOW);
  assert.equal(cov.level, 'alta');
});

test('mapa de calor: por la mañana manda la estación; por la tarde el centro', () => {
  const obs = observations(data(), GEO, NOW);
  const morning = heatmap(obs, NOW);
  assert.equal(morning[0].name, 'Estación María Zambrano');
  assert.equal(morning[0].level, 'rojo');
  assert.equal(morning[0].confidence, 'alta');
  const evening = heatmap(obs, new Date('2026-11-27T18:00:00'));
  assert.equal(evening[0].name, 'Centro (calle Larios)');
  const zam = evening.find((z) => z.name === 'Estación María Zambrano');
  assert.equal(zam.score, 0, 'a las 18 h no hay trabajos parecidos en la estación');
  assert.equal(zam.level, 'sin');
});

test('predictor: 30, 60 y 120 minutos con tendencia y en qué se basa', () => {
  const p = predict(observations(data(), GEO, new Date('2026-11-27T16:30:00')), new Date('2026-11-27T16:30:00'));
  assert.deepEqual(p.map((x) => x.minutes), [30, 60, 120]);
  assert.equal(p[2].zones[0].name, 'Centro (calle Larios)');
  assert.ok(['sube', 'nueva'].includes(p[2].zones[0].trend));
  assert.match(p[0].basis, /día/);
});

test('coste por km con tus datos (gasolina ÷ km); sin datos, referencia marcada', () => {
  const c = costPerKm(data(), NOW);
  assert.equal(c.real, true);
  assert.equal(c.eur, 0.05);
  const r = costPerKm({ mov: [], jor: [] }, NOW);
  assert.deepEqual([r.real, r.eur], [false, 0.1]);
});

test('¿me muevo o espero?: muévete si compensa, quédate si ya estás bien, nunca a pérdidas', () => {
  const obs = observations(data(), GEO, NOW);
  const zones = heatmap(obs, NOW);
  const fromCentro = moveOrWait({ zones, pos: CENTRO, costKm: 0.1 });
  assert.equal(fromCentro.decision, 'moverse');
  assert.equal(fromCentro.best.name, 'Estación María Zambrano');
  assert.ok(fromCentro.best.km > 1 && fromCentro.best.km < 3);
  assert.equal(moveOrWait({ zones, pos: ZAMBRANO, costKm: 0.1 }).decision, 'quedarse');
  // Desde Marbella: demasiado lejos y el viaje costaría más que lo que deja un servicio
  assert.equal(moveOrWait({ zones, pos: LEJOS, costKm: 0.4 }).decision, 'quedarse');
  assert.equal(moveOrWait({ zones: [], pos: CENTRO, costKm: 0.1 }).decision, 'sin-datos');
  assert.equal(moveOrWait({ zones, pos: null, costKm: 0.1 }).decision, 'sin-ubicacion');
});

test('aprendizaje verificable: prueba predicciones con datos anteriores y ajusta zonas; sin datos no dice que aprende', () => {
  const obs = observations(data(), GEO, NOW);
  const l = learn(obs, NOW);
  assert.ok(l.tested >= 20);
  assert.ok(l.rate > 0.9, 'la rutina es muy regular: acierta casi siempre');
  const k = cellOf(ZAMBRANO.lat, ZAMBRANO.lon).k;
  assert.ok(l.f[k] > 1, 'la estación sube porque acierta');
  assert.equal(l.changed, true);
  assert.equal(learn(obs, NOW, l).changed, false, 'mismos datos → no cambia nada');
  const none = learn([], NOW);
  assert.equal(none.tested, 0);
  assert.equal(none.changed, false);
  // Si una zona falla (se predice y no aparece), baja
  const shifted = obs.map((o) => (o.f >= day(14) && o.h < 12 ? { ...o, lat: CENTRO.lat, lon: CENTRO.lon } : o));
  const l2 = learn(shifted, NOW);
  assert.ok(l2.f[k] < 1, 'la estación baja porque las últimas semanas falló');
});

test('mejores horarios, calendario y informe del día con datos reales', () => {
  const S = data();
  const bh = bestHours(S);
  assert.equal(bh[0].label, '08–10 h');
  assert.ok(bh.every((b) => b.days > 0));
  const cal = weekCalendar(S, NOW);
  assert.equal(cal.days.length, 7);
  assert.ok(cal.days.every((d) => d.avg > 0));
  const obs = [{ f: '2026-11-27', h: 10.2, lat: ZAMBRANO.lat, lon: ZAMBRANO.lon, i: 20 }];
  const rep = dailyReport([{ f: '2026-11-27', h: 9.9, k: cellOf(ZAMBRANO.lat, ZAMBRANO.lon).k, name: 'Estación' }], obs, '2026-11-27');
  assert.deepEqual([rep[0].there, rep[0].eur], [1, 20]);
});

test('coordinador: una recomendación clara, alternativa y avisos honestos', () => {
  const S = data();
  const obs = observations(S, GEO, NOW);
  const zones = heatmap(obs, NOW);
  const cov = coverage(S, obs, NOW);
  const preds = predict(obs, NOW);
  const move = moveOrWait({ zones, pos: CENTRO, costKm: 0.05 });
  const c = coordinate({ cov, zones, predictions: preds, move, cost: { eur: 0.05, real: true }, events: { available: false, note: 'Eventos: sin fuente' } });
  assert.equal(c.headline, 'Zona recomendada: Estación María Zambrano');
  assert.match(c.reason, /trabajo\(s\) parecidos/);
  assert.match(c.alternative, /Quedarte/);
  assert.ok(['alta', 'media'].includes(c.confidence));
  assert.ok(c.notes.some((n) => /Eventos/.test(n)));
  const empty = coordinate({ cov: coverage({ mov: [] }, [], NOW), zones: [], predictions: [], move: moveOrWait({ zones: [], pos: null, costKm: 0.1 }), cost: { real: false }, events: null });
  assert.equal(empty.headline, 'Aún no tengo datos para recomendarte una zona');
  assert.equal(empty.confidence, 'baja');
});

test('alertas: solo cuando otra zona pasa a ser la de más actividad con fuerza', () => {
  const obs = observations(data(), GEO, NOW);
  const morning = heatmap(obs, NOW);
  const evening = heatmap(obs, new Date('2026-11-27T18:00:00'));
  assert.equal(alertOf(null, morning), null);
  assert.equal(alertOf(morning[0], morning), null);
  assert.match(alertOf({ ...evening[0], score: 0.1 }, morning).text, /mejora/);
});

test('motor: seis agentes, solo trabajan cuando hay tarea, reutilizan y no aprenden sin datos nuevos', async () => {
  const states = [];
  let learnt = 0;
  const { it, run } = createIntel({ now: () => NOW, onLearn: () => { learnt += 1; }, onChange: (x) => states.push(x.agents.zonas.state) });
  assert.equal(IAGENTS.length, 6);
  assert.ok(Object.values(it.agents).every((a) => a.state === 'reposo'), 'en reposo hasta que hay trabajo');
  const S = data();
  const res = await run({ state: S, pos: CENTRO, geo: GEO, learned: {} });
  assert.ok(states.includes('analizando'));
  assert.equal(res.final.headline, 'Zona recomendada: Estación María Zambrano');
  assert.equal(it.agents.eventos.state, 'esperando', 'sin fuente de eventos: espera datos, no inventa');
  assert.equal(learnt, 1);
  assert.ok(!Object.values(it.agents).some((a) => a.state === 'analizando' || a.state === 'aprendiendo'), 'al terminar nadie aparenta trabajar');
  const again = await run({ state: S, pos: CENTRO, geo: GEO, learned: res.learned });
  assert.equal(again, res, 'mismos datos y misma franja → se reutiliza');
  assert.equal(it.reused, 1);
  await run({ state: S, pos: CENTRO, geo: GEO, learned: res.learned }, { force: true });
  assert.equal(learnt, 1, 'sin trabajos nuevos no vuelve a «aprender»');
  // Error de conexión al localizar direcciones: se marca, pero el resto funciona
  const { it: it2, run: run2 } = createIntel({ now: () => NOW });
  const r2 = await run2({ state: S, pos: CENTRO, geo: GEO, geocode: async () => ({ error: true }) });
  assert.equal(it2.agents.zonas.state, 'error');
  assert.ok(r2.final);
  // Sin nada: espera datos y lo dice
  const { it: it3, run: run3 } = createIntel({ now: () => NOW });
  const r3 = await run3({ state: { mov: [], srv: [], jor: [] }, pos: null, geo: {} });
  assert.equal(it3.agents.zonas.state, 'esperando');
  assert.equal(r3.final.headline, 'Aún no tengo datos para recomendarte una zona');
  // Nunca toca los datos
  assert.equal(JSON.stringify(S), JSON.stringify(data()));
});

test('el asistente entiende «¿dónde me conviene trabajar?» y se puede usar en comandos', () => {
  for (const t of ['¿Dónde me conviene trabajar?', 'me muevo o espero', 'zonas calientes', 'enséñame el mapa de calor', 'en qué zona hay más trabajo']) assert.equal((swarmIntent(t) || {}).id, 'zonas', t);
  assert.equal(swarmIntent('cuánto llevo hoy'), null);
  const S = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: {} };
  assert.equal(planSteps('dónde me conviene trabajar', S).steps.length, 1);
});

test('llegadas a Málaga: resumen real por media hora, sin cancelados ni repetidos, y lo que aporta al enjambre', async () => {
  const { simplifyArrivals, madridLocal } = await import('../worker/vuelos.js');
  const { eventsOf, hexagon } = await import('../js/zonas.js');
  const now = Date.parse('2026-11-30T09:00:00Z');
  const mk = (n, utc, status = 'Expected', extra = {}) => ({ number: n, status, movement: { airport: { municipalityName: 'London' }, scheduledTime: { utc: utc + 'Z' }, terminal: '3' }, ...extra });
  const data = { arrivals: [mk('FR 1', '2026-11-30 09:10'), mk('FR 1', '2026-11-30 09:10'), mk('U2 2', '2026-11-30 09:40'), mk('IB 3', '2026-11-30 09:45', 'Canceled'), mk('VY 4', '2026-11-30 12:30'), mk('LS 5', '2026-11-30 10:50')] };
  const a = simplifyArrivals(data, now);
  assert.equal(a.total, 3, 'sin repetidos, sin cancelados y solo las próximas 2 h');
  assert.deepEqual(a.slots.map((s) => s.n), [1, 1, 0, 1]);
  assert.equal(a.flights[0].n, 'FR1');
  assert.equal(madridLocal(now), '2026-11-30T10:00');
  const e = eventsOf(a);
  assert.equal(e.available, true);
  assert.match(e.note, /3 vuelo\(s\) aterrizan en Málaga/);
  assert.match(e.note, /no dice cuántos pasajeros/);
  assert.equal(eventsOf(null).available, false);
  assert.equal(eventsOf({ error: 'sin conexión' }).error, true);
  assert.equal(eventsOf({ night: true, total: null }).total, null);
  const h = hexagon(36.72, -4.42);
  assert.equal(h.length, 6);
  assert.ok(h.every(([la, lo]) => Math.abs(la - 36.72) < 0.003 && Math.abs(lo + 4.42) < 0.004));
});

test('motor: con llegadas, Eventos trabaja con el dato real; si falla, error de conexión y lo demás sigue', async () => {
  const S = data();
  const { it, run } = createIntel({ now: () => NOW });
  const r = await run({ state: S, pos: CENTRO, geo: GEO, arrivals: async () => ({ ok: true, total: 7, slots: [{ from: NOW.toISOString(), n: 4 }], flights: [] }) });
  assert.equal(it.agents.eventos.state, 'lista');
  assert.ok(r.final.notes.some((n) => /7 vuelo/.test(n)));
  const { it: it2, run: run2 } = createIntel({ now: () => NOW });
  const r2 = await run2({ state: S, pos: CENTRO, geo: GEO, arrivals: async () => ({ error: 'sin conexión' }) });
  assert.equal(it2.agents.eventos.state, 'error');
  assert.equal(r2.final.headline, 'Zona recomendada: Estación María Zambrano');
});
