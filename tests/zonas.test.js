// Rutivo Intelligence: zonas calientes con datos reales, predicción, ¿me muevo o espero?, aprendizaje
// verificable y coordinador honesto (sin datos → lo dice; nunca toca importes ni precios).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AGENTS, createSwarm } from '../js/enjambre.js';
import { swarmIntent, planSteps } from '../js/enjambreComandos.js';
import { addrKey, alertOf, bestHours, cellOf, checkPredictions, coordinate, costPerKm, coverage, dailyReport, distKm, heatmap, learn, moveOrWait, observations, parseZone, predict, rememberPrediction, snapZone, weekCalendar } from '../js/zonas.js';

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

test('memoria del Predictor: anota una por hora, comprueba con cobros reales y calcula el acierto', () => {
  const obs = observations(data(), GEO, NOW);
  const at = new Date('2026-11-26T08:40:00'); // jueves: la rutina dice estación a las 9:50
  const preds = predict(obs.filter((o) => o.f < '2026-11-26'), at);
  let r = rememberPrediction([], preds, at);
  assert.equal(r.changed, true);
  assert.equal(r.mem[0].name, 'Estación María Zambrano');
  assert.equal(rememberPrediction(r.mem, preds, new Date('2026-11-26T08:55:00')).changed, false, 'una por hora');
  // Aún no ha pasado la hora: no se comprueba
  assert.equal(checkPredictions(r.mem, obs, new Date('2026-11-26T09:30:00')).changed, false);
  // Pasada: el 26 cobró en la estación a las 9:50 → acierto
  let c = checkPredictions(r.mem, obs, NOW);
  assert.equal(c.mem[0].r, 'acierto');
  assert.deepEqual([c.checked, c.hits, c.rate], [1, 1, 1]);
  // Si cobró solo en otra zona → fallo; sin cobros con zona → sin datos (no cuenta)
  const other = obs.map((o) => (o.f === '2026-11-26' && o.h < 12 ? { ...o, lat: 36.75, lon: -4.36 } : o));
  assert.equal(checkPredictions(r.mem, other, NOW).mem[0].r, 'fallo');
  const none = obs.filter((o) => o.f !== '2026-11-26');
  c = checkPredictions(r.mem, none, NOW);
  assert.equal(c.mem[0].r, 'sin datos');
  assert.equal(c.checked, 0);
  // Confianza baja: no se anota como predicción
  assert.equal(rememberPrediction([], [{ minutes: 60, zones: [{ k: '1:1', name: 'x', confidence: 'baja' }] }], at).changed, false);
});

test('un solo enjambre de 8 agentes: zonas, predictor y eventos dentro; memoria guardada; sin tocar datos', async () => {
  assert.deepEqual(AGENTS.map((a) => a.id), ['coordinador', 'datos', 'zonas', 'predictor', 'rentabilidad', 'eventos', 'aprendizaje', 'supervision']);
  assert.ok(AGENTS.every((a) => a.uses && a.role));
  const S = data();
  const mem = [];
  const { sw, run } = createSwarm({ onMemory: (p) => mem.push(p), now: () => NOW.getTime() });
  const r = await run(() => S, '2026-11-27', { zones: { pos: CENTRO, geo: GEO, at: NOW.getTime() } });
  assert.ok(r.ok);
  assert.equal(r.res.final.headline, 'Zona recomendada: Estación María Zambrano');
  assert.equal(sw.agents.zonas.state, 'terminado');
  assert.equal(sw.agents.eventos.state, 'terminado', 'Eventos hace un trabajo real: calendario');
  assert.ok(mem.some((p) => p.ml && p.ml.tested > 0), 'aprendizaje de zonas guardado');
  assert.ok(mem.some((p) => p.pred && p.pred.length === 1), 'predicción anotada');
  assert.ok(sw.approved.length >= 1 && sw.approved.length <= 3);
  assert.equal(sw.approved.find((c) => c.from === 'zonas').text, 'Zona recomendada: Estación María Zambrano');
  assert.ok(!Object.values(sw.agents).some((a) => a.state === 'trabajando'));
  // Misma media hora y mismos datos → no repite
  assert.equal((await run(() => S, '2026-11-27', { zones: { pos: CENTRO, geo: GEO, at: NOW.getTime() } })).skipped, 'sin cambios');
  // Sin trabajos localizados: Zonas y Predictor esperan datos y el coordinador lo dice
  const empty = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: {} };
  const e = createSwarm({ now: () => NOW.getTime() });
  await e.run(() => empty, '2026-11-27', { zones: { at: NOW.getTime() } });
  assert.equal(e.sw.agents.zonas.state, 'esperando');
  assert.equal(e.sw.agents.predictor.state, 'esperando');
  assert.ok(e.sw.approved.some((c) => /poca información/.test(c.text)));
  // Sin conexión al localizar direcciones: aviso informativo, el resto sigue
  const g = createSwarm({ now: () => NOW.getTime() });
  const rg = await g.run(() => S, '2026-11-27', { zones: { pos: CENTRO, geo: GEO, at: NOW.getTime(), geocode: async () => ({ error: true }) } });
  assert.ok(rg.ok && g.sw.issues.some((i) => /Sin conexión/.test(i.text)));
  assert.equal(JSON.stringify(S), JSON.stringify(data()), 'nunca toca los datos');
});

test('el asistente entiende «¿dónde me conviene trabajar?» y se puede usar en comandos', () => {
  for (const t of ['¿Dónde me conviene trabajar?', 'me muevo o espero', 'zonas calientes', 'enséñame el mapa de calor', 'en qué zona hay más trabajo']) assert.equal((swarmIntent(t) || {}).id, 'zonas', t);
  assert.equal(swarmIntent('cuánto llevo hoy'), null);
  const S = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: {} };
  assert.equal(planSteps('dónde me conviene trabajar', S).steps.length, 1);
});

test('un análisis pedido mientras corre el automático espera y se hace con tu ubicación', async () => {
  const S = data();
  const { run } = createSwarm({ now: () => NOW.getTime(), tick: () => new Promise((r) => setTimeout(r, 2)) });
  const auto = run(() => S, '2026-11-27', { zones: { pos: null, geo: GEO, at: NOW.getTime() } });
  const asked = run(() => S, '2026-11-27', { force: true, zones: { pos: CENTRO, geo: GEO, at: NOW.getTime() } });
  const [a, b] = await Promise.all([auto, asked]);
  assert.ok(a.ok);
  assert.ok(b.ok, 'no se salta la petición del conductor');
  assert.equal(b.res.final.headline, 'Zona recomendada: Estación María Zambrano');
  assert.ok(b.res.zonas.move.best, 'con distancia calculada desde tu posición');
});
