// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Intelligence · Zonas calientes (funciones puras, sin pantalla, sin IA de pago, 0 €).
//
// De dónde salen los datos (solo reales, de tu cuenta):
//  - Cobros de la Caja con zona y hora (`z` y `h`): se guardan al cobrar solo si activas
//    «Zonas» y das permiso de ubicación. La zona va redondeada (~200 m), nunca la posición exacta.
//  - Transfers con dirección de recogida (`o`) ya convertida en coordenadas (caché del móvil).
// Lo que sale de aquí es una ESTIMACIÓN de dónde has tenido trabajo a esa hora, no pasajeros
// esperando. Nunca se toca el taxímetro ni sus precios: los importes se leen tal cual.
import { weekdayOf } from './graficas.js';
import { metrics } from './radar.js';
import { r2 } from './utils.js';

export const SNAP = 0.002; // ~200 m: precisión con la que se guarda la zona de un cobro
export const CELL = 0.004; // ~450 m: tamaño de cada zona del mapa
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const WINDOWS = [30, 60, 120];

/** Puntos de referencia de Málaga (solo para poner nombre a las zonas: no aportan demanda). */
export const PLACES = [
  { name: 'Aeropuerto', lat: 36.6749, lon: -4.4991 },
  { name: 'Estación María Zambrano', lat: 36.7117, lon: -4.4321 },
  { name: 'Centro (calle Larios)', lat: 36.7197, lon: -4.4213 },
  { name: 'Puerto / Muelle Uno', lat: 36.7175, lon: -4.4145 },
];

// ---------- utilidades geográficas ----------
const round = (v, step) => Math.round(v / step) * step;
const valid = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);

/** Zona redondeada para guardar en un cobro: «36.720,-4.422». */
export function snapZone(lat, lon) {
  if (!valid(lat, lon)) return '';
  return round(lat, SNAP).toFixed(3) + ',' + round(lon, SNAP).toFixed(3);
}
export function parseZone(z) {
  const m = String(z || '').match(/^(-?\d{1,2}\.\d{1,4}),(-?\d{1,3}\.\d{1,4})$/);
  if (!m) return null;
  const lat = +m[1];
  const lon = +m[2];
  return valid(lat, lon) ? { lat, lon } : null;
}
/** Zona del mapa a la que pertenece un punto (clave y centro). */
export function cellOf(lat, lon) {
  const i = Math.round(lat / CELL);
  const j = Math.round(lon / CELL);
  return { k: i + ':' + j, lat: r2c(i * CELL), lon: r2c(j * CELL) };
}
const r2c = (v) => Math.round(v * 1e5) / 1e5;
/** Distancia en línea recta (km). */
export function distKm(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
const kmTxt = (v) => String(v).replace('.', ',') + ' km';
const hoursOfHM = (h) => { const [a, b] = h.split(':').map(Number); return a + b / 60; };
export const hm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const addrKey = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

// ---------- agente Datos de zonas: observaciones reales ----------
/**
 * Trabajos con lugar y hora: cobros de la Caja con zona y transfers con recogida localizada.
 * `geo` = { [addrKey(dirección)]: {lat, lon} } (caché de direcciones). Solo hasta `now`.
 */
export function observations(state, geo = {}, now = new Date()) {
  const out = [];
  const todayS = isoDay(now);
  const nowH = now.getHours() + now.getMinutes() / 60;
  const past = (f, h) => f < todayS || (f === todayS && h <= nowH);
  for (const m of state.mov || []) {
    if (!m || m.t !== 'in' || !DAY_RE.test(String(m.f)) || !HM_RE.test(String(m.h || '')) || !(Number(m.i) > 0)) continue;
    if (/^transfer:/i.test(String(m.c || ''))) continue; // los transfers se cuentan por su recogida, no por dónde se cobraron
    const p = parseZone(m.z);
    const h = hoursOfHM(m.h);
    if (!p || !past(m.f, h)) continue;
    out.push({ f: m.f, h, lat: p.lat, lon: p.lon, i: Number(m.i), src: 'caja' });
  }
  for (const s of state.srv || []) {
    if (!s || !DAY_RE.test(String(s.f)) || !HM_RE.test(String(s.h || ''))) continue;
    const p = geo[addrKey(s.o)];
    const h = hoursOfHM(s.h);
    if (!p || !valid(p.lat, p.lon) || !past(s.f, h)) continue;
    out.push({ f: s.f, h, lat: p.lat, lon: p.lon, i: Number(s.i) > 0 ? Number(s.i) : 0, src: 'transfer', o: String(s.o || '').slice(0, 60) });
  }
  return out;
}

/** Datos que tiene el sistema (para decir con honestidad si puede predecir o no). */
export function coverage(state, obs, now = new Date()) {
  const from = isoDay(new Date(now.getTime() - 90 * 864e5));
  const incomes = (state.mov || []).filter((m) => m && m.t === 'in' && m.f >= from && !/^transfer:/i.test(String(m.c || '')));
  const withZone = incomes.filter((m) => parseZone(m.z) && HM_RE.test(String(m.h || ''))).length;
  const days = new Set(obs.map((o) => o.f)).size;
  const level = obs.length >= 40 && days >= 14 ? 'alta' : obs.length >= 12 && days >= 5 ? 'media' : obs.length ? 'baja' : 'sin datos';
  return { obs: obs.length, days, incomes90: incomes.length, withZone, transfers: obs.filter((o) => o.src === 'transfer').length, level };
}

// ---------- agente Analista de zonas + Predictor ----------
const dayType = (wd) => (wd >= 5 ? 'finde' : wd === 4 ? 'viernes' : 'lab');
/** Cuánto pesa un trabajo pasado para estimar el momento `at` (misma franja, mismo día, reciente). */
// Lo que no cambia de cada trabajo (día de la semana, mediodía, celda) se calcula una sola vez:
// el aprendizaje vuelve a pintar el mapa decenas de veces con los mismos trabajos.
const FIXED = new WeakMap();
function fixed(o) {
  let x = FIXED.get(o);
  if (!x || x.f !== o.f || x.lat !== o.lat || x.lon !== o.lon) {
    x = { f: o.f, lat: o.lat, lon: o.lon, wd: weekdayOf(o.f), noon: new Date(o.f + 'T12:00:00').getTime(), cell: cellOf(o.lat, o.lon) };
    FIXED.set(o, x);
  }
  return x;
}
function weight(o, at) {
  const wd = (at.getDay() + 6) % 7;
  const fx = fixed(o);
  const owd = fx.wd;
  const dw = owd === wd ? 1 : dayType(owd) === dayType(wd) ? 0.6 : 0.15;
  let dh = Math.abs(o.h - (at.getHours() + at.getMinutes() / 60));
  if (dh > 12) dh = 24 - dh;
  if (dh > 2) return 0;
  const tw = Math.exp(-(dh * dh) / (2 * 0.75 * 0.75));
  const age = Math.max(0, (at.getTime() - fixed(o).noon) / 864e5);
  return dw * tw * 0.5 ** (age / 42);
}

/**
 * Mapa de zonas para el momento `at`: cada zona con su puntuación, nivel (verde/naranja/rojo),
 * importe medio, nº de trabajos parecidos, días distintos y confianza.
 * `factors` = ajustes aprendidos por zona (aprendizaje verificable, entre 0,6 y 1,4).
 */
export function heatmap(obs, at = new Date(), factors = {}) {
  const cells = new Map();
  for (const o of obs) {
    const w = weight(o, at);
    const c = fixed(o).cell;
    const z = cells.get(c.k) || { k: c.k, lat: c.lat, lon: c.lon, score: 0, wsum: 0, isum: 0, n: 0, days: new Set(), total: 0, all: 0, names: {} };
    z.all += 1;
    z.total += o.i;
    if (o.o) z.names[o.o] = (z.names[o.o] || 0) + 1;
    if (w > 0.05) {
      z.score += w;
      z.wsum += w;
      z.isum += w * o.i;
      z.n += 1;
      z.days.add(o.f);
    }
    cells.set(c.k, z);
  }
  const list = [...cells.values()].map((z) => {
    const f = factors[z.k] || 1;
    return { k: z.k, lat: z.lat, lon: z.lon, score: r2(z.score * f), avg: z.wsum ? r2(z.isum / z.wsum) : z.all ? r2(z.total / z.all) : 0, n: z.n, days: z.days.size, all: z.all, total: r2(z.total), factor: f, name: nameOf(z) };
  });
  const max = Math.max(0, ...list.map((z) => z.score));
  for (const z of list) {
    z.level = !z.score ? 'sin' : z.score >= max * 0.66 ? 'rojo' : z.score >= max * 0.33 ? 'naranja' : 'verde';
    z.confidence = z.days >= 6 ? 'alta' : z.days >= 3 ? 'media' : 'baja';
  }
  return list.sort((a, b) => b.score - a.score || b.all - a.all);
}

function nameOf(z) {
  let best = null;
  for (const p of PLACES) { const d = distKm(z, p); if (d < 0.7 && (!best || d < best.d)) best = { d, name: p.name }; }
  if (best) return best.name;
  const top = Object.entries(z.names).sort((a, b) => b[1] - a[1])[0];
  return top ? 'Zona de ' + top[0] : 'Zona ' + z.lat.toFixed(3) + ', ' + z.lon.toFixed(3);
}

/** Predictor: las mejores zonas dentro de 30, 60 y 120 minutos, con tendencia y en qué se basa. */
export function predict(obs, now = new Date(), factors = {}) {
  const base = new Map(heatmap(obs, now, factors).map((z) => [z.k, z.score]));
  return WINDOWS.map((w) => {
    const at = new Date(now.getTime() + w * 6e4);
    const zones = heatmap(obs, at, factors).filter((z) => z.score > 0).slice(0, 3).map((z) => {
      const before = base.get(z.k) || 0;
      return { ...z, trend: before === 0 ? 'nueva' : z.score >= before * 1.3 ? 'sube' : z.score <= before * 0.7 ? 'baja' : 'estable' };
    });
    return { minutes: w, at: hm(at), zones, basis: zones.length ? 'Trabajos tuyos de ' + zones.reduce((a, z) => a + z.days, 0) + ' día(s) en esa franja (±2 h), con más peso los mismos días de la semana y las últimas semanas' : 'Sin trabajos tuyos en esa franja' };
  });
}

// ---------- agente Rentabilidad: ¿me muevo o espero? ----------
/**
 * Coste de gasolina por km con tus datos: el mismo cálculo que el Radar (gasolina de la Caja de 90 días
 * ÷ km de Jornada escalados a todos los días trabajados; solo si hay km en la mayoría de los días).
 * Si no hay datos suficientes, una referencia de 0,10 €/km marcada como estimada.
 */
export function costPerKm(state, now = new Date()) {
  const to = isoDay(now);
  const m = metrics(state, isoDay(new Date(now.getTime() - 89 * 864e5)), to);
  if (m.fuelPerKm && m.fuelPerKm > 0.02 && m.fuelPerKm < 0.5) return { eur: r2(m.fuelPerKm), real: true, basis: r2(m.kmEstimated) + ' km y ' + r2(m.fuel) + ' € de gasolina (90 días)' };
  return { eur: 0.1, real: false, basis: 'Referencia: apunta km en Jornada la mayoría de los días y la gasolina en la Caja para calcular el tuyo' };
}

/** Velocidad media en ciudad según la hora (con el mismo factor de tráfico que «Sal ya»). */
export const cityKmh = (factor = 1.1) => r2(30 / factor);

/**
 * Compara quedarse con desplazarse a la mejor zona. Nunca recomienda moverse si:
 * no hay datos suficientes, la confianza es baja, el viaje cuesta más de lo que suele dejar
 * un servicio allí, o está a más de `maxKm`.
 */
export function moveOrWait({ zones, pos, costKm, traffic = 1.1, maxKm = 12 }) {
  const ranked = zones.filter((z) => z.score > 0);
  if (!ranked.length) return { decision: 'sin-datos', text: 'Todavía no hay trabajos tuyos con lugar y hora en esta franja: no puedo comparar.' };
  if (!pos) return { decision: 'sin-ubicacion', best: ranked[0], text: 'Sin tu ubicación no puedo calcular la distancia: la mejor zona en esta franja es ' + ranked[0].name + '.' };
  const here = cellOf(pos.lat, pos.lon).k;
  const stay = ranked.find((z) => z.k === here || distKm(z, pos) < 0.6) || null;
  const kmh = cityKmh(traffic);
  const options = ranked.slice(0, 6).map((z) => {
    const km = r2(distKm(pos, z) * 1.35); // la carretera nunca es línea recta
    const min = Math.max(1, Math.round((km / kmh) * 60));
    const cost = r2(km * costKm);
    return { ...z, km, min, cost, net: r2(z.avg - cost) };
  });
  const best = options.filter((o) => o.km <= maxKm && o.net > 0 && o.confidence !== 'baja').sort((a, b) => b.score - a.score)[0];
  const stayScore = stay ? stay.score : 0;
  if (!best || (stay && best.k === stay.k)) {
    return { decision: 'quedarse', stay, options, text: stay ? 'Quédate: tu zona actual es de las mejores en esta franja.' : 'Quédate o trabaja como siempre: ninguna zona compensa el desplazamiento con confianza suficiente.' };
  }
  if (best.score < Math.max(stayScore * 1.5, 0.01)) {
    return { decision: 'quedarse', stay, best, options, text: 'Quédate: ' + best.name + ' no es claramente mejor que donde estás (no compensa ' + kmTxt(best.km) + ').' };
  }
  return { decision: 'moverse', stay, best, options, text: 'Muévete a ' + best.name + ': ' + kmTxt(best.km) + ' (≈ ' + best.min + ' min, ≈ ' + best.cost.toFixed(2).replace('.', ',') + ' € de coste).' };
}

// ---------- agente Aprendizaje: comprobar predicciones con lo que pasó de verdad ----------
/**
 * Prueba honesta: para cada uno de tus últimos trabajos (de los 21 días anteriores a `now`),
 * se predice con SOLO los datos anteriores a ese día y se mira si su zona estaba entre las 3 mejores.
 * Con eso se ajusta cada zona: si acierta más de lo esperado, sube; si falla, baja (0,6 – 1,4).
 */
/**
 * Las `n` zonas con más puntuación en `at` (lo mismo que `heatmap(obs, at).filter(score > 0).slice(0, n)`,
 * mismo orden y desempates), pero sin calcular nombres, días ni medias: el aprendizaje lo llama
 * decenas de veces seguidas y solo necesita saber qué zonas salían arriba.
 */
export function topCells(obs, at, n, allBy = null) {
  const cells = new Map();
  for (const o of obs) {
    const w = weight(o, at);
    const k = fixed(o).cell.k;
    const z = cells.get(k) || { k, score: 0, all: 0 };
    z.all += 1;
    if (w > 0.05) z.score += w;
    cells.set(k, z);
  }
  const list = [];
  let i = 0;
  for (const z of cells.values()) {
    const score = r2(z.score);
    const c = allBy && allBy.get(z.k);
    if (score > 0) list.push({ k: z.k, score, all: c ? c[0] : z.all, first: c ? c[1] : i });
    i += 1;
  }
  return list.sort((a, b) => b.score - a.score || b.all - a.all || a.first - b.first).slice(0, n);
}

export function learn(obs, now = new Date(), prev = {}) {
  const from = isoDay(new Date(now.getTime() - 21 * 864e5));
  const tests = obs.filter((o) => o.f >= from).slice(-60);
  const hits = {};
  const tries = {};
  let hit = 0;
  let n = 0;
  // Más rápido, mismo resultado: un trabajo a más de 2 h de la hora probada pesa 0, así que solo se
  // repasan los de las franjas cercanas (en su orden original); el total por zona, que desempata,
  // se lleva aparte. Antes se rehacía el mapa entero con todo el historial en cada prueba.
  const idx = new Map(obs.map((o, i) => [o, i]));
  const byHour = Array.from({ length: 24 }, () => []);
  for (const o of obs) byHour[((Math.floor(o.h) % 24) + 24) % 24].push(o);
  const perDay = new Map(); // trabajos anteriores a cada día probado (y su total por zona): uno por día, no por prueba
  for (const t of tests) {
    let day = perDay.get(t.f);
    if (!day) {
      const history = obs.filter((o) => o.f < t.f);
      const all = new Map(); // zona → [total, orden en que apareció] (desempates igual que el mapa)
      for (const o of history) { const k = fixed(o).cell.k; const c = all.get(k); if (c) c[0] += 1; else all.set(k, [1, all.size]); }
      day = { n: history.length, all };
      perDay.set(t.f, day);
    }
    if (day.n < 8) continue;
    const at = new Date(new Date(t.f + 'T00:00:00').getTime() + t.h * 36e5);
    const hr = at.getHours();
    const near = [];
    for (let d = -3; d <= 3; d++) for (const o of byHour[(hr + d + 24) % 24]) if (o.f < t.f) near.push(o);
    near.sort((x, y) => idx.get(x) - idx.get(y));
    const top = topCells(near, at, 3, day.all);
    if (!top.length) continue;
    n += 1;
    const k = cellOf(t.lat, t.lon).k;
    const ok = top.some((z) => z.k === k);
    if (ok) hit += 1;
    for (const z of top) { tries[z.k] = (tries[z.k] || 0) + 1; if (z.k === k) hits[z.k] = (hits[z.k] || 0) + 1; }
  }
  if (!n) return { ...prev, tested: 0, changed: false, note: 'Faltan trabajos con lugar y hora para comprobar predicciones (mínimo 8 anteriores).' };
  const factors = {};
  for (const k of Object.keys(tries)) {
    const rate = ((hits[k] || 0) + 1) / (tries[k] + 2); // con prudencia: pocos casos → cerca de 1
    factors[k] = Math.min(1.4, Math.max(0.6, r2(0.6 + rate * 0.8))) // 50 % de acierto → 1 (sin cambio);
  }
  const changed = JSON.stringify(factors) !== JSON.stringify(prev.f || {});
  return { at: now.getTime(), tested: n, hit, rate: r2(hit / n), f: factors, obs: obs.length, changed, note: 'Comprobadas ' + n + ' predicciones con datos reales: acertó ' + hit + ' (' + Math.round((hit / n) * 100) + ' %).' };
}

// ---------- mejores horarios, calendario, historial ----------
/** Ingresos de la Caja por franja de 2 h (solo cobros con hora: se apuntan al activar Zonas). */
export function bestHours(state) {
  const by = new Map();
  for (const m of state.mov || []) {
    if (!m || m.t !== 'in' || !HM_RE.test(String(m.h || '')) || !DAY_RE.test(String(m.f))) continue;
    const b = Math.floor(hoursOfHM(m.h) / 2) * 2;
    const x = by.get(b) || { from: b, sum: 0, n: 0, days: new Set() };
    x.sum += Number(m.i) || 0;
    x.n += 1;
    x.days.add(m.f);
    by.set(b, x);
  }
  return [...by.values()].map((x) => ({ label: String(x.from).padStart(2, '0') + '–' + String(x.from + 2).padStart(2, '0') + ' h', sum: r2(x.sum), n: x.n, days: x.days.size, perDay: r2(x.sum / x.days.size) }))
    .sort((a, b) => b.perDay - a.perDay);
}

/** Calendario: lo que sueles ingresar cada día de la semana (Caja, últimas 8 semanas) y los próximos 7 días. */
export function weekCalendar(state, now = new Date()) {
  const from = isoDay(new Date(now.getTime() - 56 * 864e5));
  const todayS = isoDay(now);
  const byDay = new Map();
  for (const m of state.mov || []) if (m && m.t === 'in' && DAY_RE.test(String(m.f)) && m.f >= from && m.f < todayS) byDay.set(m.f, (byDay.get(m.f) || 0) + (Number(m.i) || 0));
  const wd = Array.from({ length: 7 }, () => ({ sum: 0, n: 0 }));
  for (const [f, v] of byDay) { const w = wd[weekdayOf(f)]; w.sum += v; w.n += 1; }
  const avg = wd.map((w) => (w.n ? r2(w.sum / w.n) : null));
  const known = avg.filter((v) => v !== null);
  const mean = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
  const days = [];
  for (let d = 1; d <= 7; d++) {
    const at = new Date(now.getTime() + d * 864e5);
    const f = isoDay(at);
    const w = weekdayOf(f);
    const v = avg[w];
    days.push({ f, wd: w, avg: v, samples: wd[w].n, tag: v === null || wd[w].n < 3 ? 'sin datos' : v >= mean * 1.15 ? 'bueno' : v <= mean * 0.85 ? 'flojo' : 'normal' });
  }
  return { avg, days };
}

// ---------- agente Coordinador ----------
/**
 * Junta lo de todos: quita zonas repetidas, avisa de contradicciones (p. ej. la mejor zona
 * ahora baja en la próxima hora) y da UNA recomendación clara con su confianza.
 */
export function coordinate({ cov, zones, predictions, move, cost, events }) {
  const notes = [];
  if (cov.level === 'sin datos' || cov.level === 'baja') notes.push('Pocos datos todavía (' + cov.obs + ' trabajos con lugar y hora): las recomendaciones son orientativas.');
  if (!cost.real) notes.push('Coste por km de referencia (0,10 €/km): apunta km en Jornada para usar el tuyo.');
  if (events && !events.available) notes.push(events.note);
  const p60 = predictions.find((p) => p.minutes === 60);
  const target = move.best || (zones[0] && zones[0].score > 0 ? zones[0] : null);
  if (target && p60 && p60.zones.length && !p60.zones.some((z) => z.k === target.k)) notes.push('Ojo: en la próxima hora ' + target.name + ' pierde fuerza; sube ' + p60.zones[0].name + '.');
  const seen = new Set();
  const next = [];
  for (const p of predictions) for (const z of p.zones) if (!seen.has(z.k) && (!target || z.k !== target.k) && (z.trend === 'sube' || z.trend === 'nueva')) { seen.add(z.k); next.push({ ...z, at: p.at, minutes: p.minutes }); }
  const confidence = !target ? 'baja' : cov.level === 'alta' && target.confidence === 'alta' ? 'alta' : cov.level === 'sin datos' || cov.level === 'baja' || target.confidence === 'baja' ? 'baja' : 'media';
  let headline;
  if (move.decision === 'moverse') headline = 'Zona recomendada: ' + move.best.name;
  else if (move.decision === 'quedarse') headline = move.stay ? 'Quédate donde estás' : 'Sin un desplazamiento claro: trabaja como siempre';
  else if (move.decision === 'sin-ubicacion' && target) headline = 'Mejor zona en esta franja: ' + target.name;
  else headline = 'Aún no tengo datos para recomendarte una zona';
  const reason = target && target.score > 0 ? 'Actividad tuya en esta franja: ' + target.n + ' trabajo(s) parecidos en ' + target.days + ' día(s), ' + target.avg.toFixed(2).replace('.', ',') + ' € de media.' : 'Activa «Guardar zona y hora de mis cobros» y en unos días tendré tu historial.';
  return { headline, reason, decision: move.decision, target, alternative: move.decision === 'moverse' ? (move.stay ? 'Quedarte donde estás (' + move.stay.name + ')' : 'Quedarte donde estás') : next[0] ? 'Atento a ' + next[0].name + ' hacia las ' + next[0].at : null, confidence, next: next.slice(0, 3), notes };
}

/** ¿Merece un aviso? (una zona pasa a «rojo» o sube con fuerza respecto al análisis anterior). */
export function alertOf(prevTop, zones) {
  const top = zones.find((z) => z.score > 0);
  if (!top || top.confidence === 'baja') return null;
  if (!prevTop) return null;
  if (top.k !== prevTop.k && top.level === 'rojo' && top.score >= (prevTop.score || 0) * 1.3) return { k: top.k, text: '📈 ' + top.name + ' mejora: ahora es la zona con más actividad estimada.' };
  return null;
}

/** Recomendaciones del día y si luego cobraste en esa zona (para el informe diario). */
export function dailyReport(recs, obs, day) {
  const today = (recs || []).filter((r) => r && r.f === day);
  const mine = obs.filter((o) => o.f === day);
  return today.map((r) => {
    const after = mine.filter((o) => o.h >= r.h && o.h <= r.h + 2);
    const there = after.filter((o) => cellOf(o.lat, o.lon).k === r.k);
    return { ...r, worked: after.length, there: there.length, eur: r2(there.reduce((a, o) => a + o.i, 0)) };
  });
}

// ---------- memoria del Predictor: cada predicción y su resultado real ----------
export const PRED_MAX = 80;
/**
 * Anota la predicción de la próxima hora (una por franja de una hora y zona, sin repetir).
 * Solo si tiene confianza media o alta: las de confianza baja no se cuentan como predicción.
 */
export function rememberPrediction(mem, pred, now = new Date()) {
  const list = Array.isArray(mem) ? mem : [];
  const p60 = (pred || []).find((p) => p.minutes === 60);
  const z = p60 && p60.zones[0];
  if (!z || z.confidence === 'baja') return { mem: list, changed: false };
  const f = isoDay(now);
  const h = now.getHours();
  if (list.some((x) => x.f === f && x.h === h)) return { mem: list, changed: false };
  const item = { f, h, w: 60, k: z.k, name: z.name, c: z.confidence, at: now.getTime(), r: null };
  return { mem: [...list, item].slice(-PRED_MAX), changed: true };
}

/**
 * Comprueba las predicciones cuya hora ya pasó con tus cobros con zona: acierto si cobraste en esa zona
 * (o pegada) en esa hora; fallo si cobraste solo en otras; «sin datos» si no hubo cobros con zona
 * (no cuenta ni a favor ni en contra). Devuelve también el acierto de las últimas 4 semanas.
 */
export function checkPredictions(mem, obs, now = new Date()) {
  const list = (Array.isArray(mem) ? mem : []).map((x) => ({ ...x }));
  let changed = false;
  const todayS = isoDay(now);
  const nowH = now.getHours() + now.getMinutes() / 60;
  for (const x of list) {
    if (x.r) continue;
    const ended = x.f < todayS || (x.f === todayS && nowH >= x.h + 1 + x.w / 60);
    if (!ended) continue;
    const near = (o) => { const [i, j] = x.k.split(':').map(Number); const c = cellOf(o.lat, o.lon).k.split(':').map(Number); return Math.abs(c[0] - i) <= 1 && Math.abs(c[1] - j) <= 1; };
    const inWin = obs.filter((o) => o.src === 'caja' && o.f === x.f && o.h >= x.h + 1 && o.h < x.h + 1 + x.w / 60);
    x.r = !inWin.length ? 'sin datos' : inWin.some(near) ? 'acierto' : 'fallo';
    changed = true;
  }
  const from = isoDay(new Date(now.getTime() - 28 * 864e5));
  const recent = list.filter((x) => x.f >= from && (x.r === 'acierto' || x.r === 'fallo'));
  const hits = recent.filter((x) => x.r === 'acierto').length;
  return { mem: list, changed, checked: recent.length, hits, rate: recent.length ? r2(hits / recent.length) : null };
}
