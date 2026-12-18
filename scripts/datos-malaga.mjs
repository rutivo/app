// Recolector de datos PÚBLICOS y OFICIALES de Málaga para el predictor de Rutivo (lo ejecuta GitHub Actions
// cada 6 horas; también a mano: `node scripts/datos-malaga.mjs <salida.json> [caché-de-lugares.json]`).
// - Trenes: Renfe, horarios oficiales de Alta Velocidad / Larga y Media Distancia (GTFS, datos abiertos).
//   Se cuentan las LLEGADAS programadas por hora, de hoy a 7 días, en las estaciones de la provincia con
//   trenes de verdad: Málaga María Zambrano, Antequera-Santa Ana, Antequera AV, Ronda y Álora.
// - Eventos de la capital: Ayuntamiento de Málaga, Agenda (datos abiertos, CSV). Solo tipos que mueven gente
//   (espectáculos, música, fiestas, deportes, congresos, ferias) y de como mucho 3 días (no exposiciones
//   de todo el año). Sin afluencia: la fuente no la da (en la app se marca como estimación).
// - Eventos de TODA la provincia: Junta de Andalucía, Agenda de eventos (datos abiertos, JSON diario):
//   Marbella, Benalmádena, Mijas, Antequera, Ronda… Los mismos filtros (tipo y como mucho 3 días).
// (La Diputación y Turismo Costa del Sol no dejan leer su agenda de forma automática: no se usan.)
// - Ubicación de los eventos: OpenStreetMap (Nominatim), con caché y como mucho 1 consulta por segundo.
// No inventa nada: si una fuente falla, se deja constancia del error y se conserva lo demás.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = process.argv[2] || 'malaga.json';
const CACHE = process.argv[3] || '';
const UA = 'Rutivo-datos/1.0 (+https://rutivo.github.io/app/)';
const RENFE = 'https://ssl.renfe.com/gtransit/Fichero_AV_LD/google_transit.zip';
// Tiempo real oficial de Renfe (AV/LD/MD): cancelaciones y retrasos. Licencia: data.renfe.com/legal (cita «Renfe Operadora»).
const RENFE_RT = 'https://gtfsrt.renfe.com/trip_updates_LD.json';
const AGENDA = (y) => 'https://datosabiertos.malaga.eu/recursos/cultura/agenda/' + y + '.csv';
const JUNTA = 'https://datos.juntadeandalucia.es/api/v0/schedule/all?format=json';
const MZ = { id: '54413', nombre: 'Málaga María Zambrano', lat: 36.7113, lon: -4.4314, min: 3 };
// Estaciones de la provincia con trenes de larga/media distancia. `min`: llegadas en una hora para avisar.
export const STATIONS = [MZ,
  { id: '02003', nombre: 'Antequera-Santa Ana', lat: 37.0699, lon: -4.7190, min: 2 },
  { id: '02030', nombre: 'Antequera AV', lat: 37.0334, lon: -4.5613, min: 2 },
  { id: '55007', nombre: 'Ronda', lat: 36.7484, lon: -5.1620, min: 2 },
  { id: '54405', nombre: 'Álora', lat: 36.8199, lon: -4.6996, min: 2 },
];
const CATS = new Set(['Espectaculos', 'Música', 'Fiestas populares', 'Deportes', 'Congresos, conferencias y festivales', 'Ferias, Exposiciones y Museos']);
const madrid = (d) => new Date(d).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
const addDays = (f, k) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** CSV sencillo con comillas (RFC 4180). */
export function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = (rows.shift() || []).map((h) => h.replace(/^﻿/, '').trim());
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}

/** Llegadas programadas a una estación (María Zambrano por defecto) por día y hora (GTFS de Renfe). */
export function trainArrivals(files, from, days = 7, stopId = MZ.id) {
  const cal = Object.fromEntries(parseCsv(files['calendar.txt']).map((r) => [r.service_id, r]));
  const extra = parseCsv(files['calendar_dates.txt'] || '');
  const trips = Object.fromEntries(parseCsv(files['trips.txt']).map((r) => [r.trip_id, r]));
  const st = parseCsv(files['stop_times.txt']).filter((r) => r.stop_id === stopId && +r.stop_sequence > 1); // > 1: llega (no sale de aquí)
  const W = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const active = (sid, f) => {
    const ymd = f.replace(/-/g, '');
    const ex = extra.find((e) => e.service_id === sid && e.date === ymd);
    if (ex) return ex.exception_type === '1';
    const c = cal[sid];
    return !!c && c.start_date <= ymd && ymd <= c.end_date && c[W[new Date(f + 'T12:00:00Z').getUTCDay()]] === '1';
  };
  const by = {};
  for (let k = -1; k < days; k++) { // desde ayer: sus trenes de pasada la medianoche llegan hoy
    const f = addDays(from, k);
    for (const r of st) {
      const t = trips[r.trip_id];
      if (!t || !active(t.service_id, f)) continue;
      const hh = +r.arrival_time.split(':')[0]; // GTFS: 24:30 = 00:30 del día SIGUIENTE
      const day = hh >= 24 ? addDays(f, 1) : f;
      const h = hh % 24;
      if (day < from || day > addDays(from, days - 1)) continue;
      (by[day] = by[day] || {})[h] = (by[day][h] || 0) + 1;
    }
  }
  const out = {};
  for (let k = 0; k < days; k++) { const f = addDays(from, k); out[f] = Object.entries(by[f] || {}).map(([h, n]) => [+h, n]).sort((a, b) => a[0] - b[0]); }
  return out;
}

/**
 * Cada tren que llega a una estación (María Zambrano por defecto) en los próximos `days` días:
 * fecha, hora, de dónde viene, tipo (AVE, Avlo, Alvia, MD…) y número. Para la lista «Próximos trenes».
 */
export function trainList(files, from, days = 2, stopId = MZ.id) {
  const cal = Object.fromEntries(parseCsv(files['calendar.txt']).map((r) => [r.service_id, r]));
  const extra = parseCsv(files['calendar_dates.txt'] || '');
  const trips = Object.fromEntries(parseCsv(files['trips.txt']).map((r) => [r.trip_id, r]));
  const routes = Object.fromEntries(parseCsv(files['routes.txt'] || '').map((r) => [r.route_id, r]));
  const stops = Object.fromEntries(parseCsv(files['stops.txt'] || '').map((r) => [r.stop_id, r.stop_name]));
  const all = parseCsv(files['stop_times.txt']);
  const first = {};
  for (const r of all) if (!first[r.trip_id] || +r.stop_sequence < +first[r.trip_id].stop_sequence) first[r.trip_id] = r;
  const W = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const active = (sid, f) => {
    const ymd = f.replace(/-/g, '');
    const ex = extra.find((e) => e.service_id === sid && e.date === ymd);
    if (ex) return ex.exception_type === '1';
    const c = cal[sid];
    return !!c && c.start_date <= ymd && ymd <= c.end_date && c[W[new Date(f + 'T12:00:00Z').getUTCDay()]] === '1';
  };
  const out = [];
  const seen = new Set();
  for (const r of all) {
    if (r.stop_id !== stopId || +r.stop_sequence <= 1) continue; // llega (no sale de aquí)
    const t = trips[r.trip_id];
    if (!t) continue;
    for (let k = -1; k < days; k++) {
      const f = addDays(from, k);
      if (!active(t.service_id, f)) continue;
      const [hh, mm] = r.arrival_time.split(':').map(Number);
      const day = hh >= 24 ? addDays(f, 1) : f; // GTFS: 24:30 = 00:30 del día siguiente
      if (day < from || day > addDays(from, days - 1)) continue;
      const key = r.trip_id + day;
      if (seen.has(key)) continue;
      seen.add(key);
      const o = first[r.trip_id];
      const route = routes[t.route_id] || {};
      out.push({ f: day, h: String(hh % 24).padStart(2, '0') + ':' + String(mm).padStart(2, '0'), o: (o && stops[o.stop_id]) || '', t: (route.route_short_name || '').trim(), n: (t.trip_short_name || '').trim(), id: r.trip_id });
    }
  }
  return out.sort((a, b) => (a.f + a.h).localeCompare(b.f + b.h));
}

/**
 * Marca en la lista los trenes cancelados (c: 1) o con retraso en esa estación (d: minutos), según el tiempo
 * real de Renfe. Un mismo código de tren circula varios días: se marca solo su próxima llegada (desde `nowHM`,
 * «AAAA-MM-DD HH:MM» de Madrid, menos 1 hora), que es la que cuenta el tiempo real.
 */
export function applyRealtime(list, rt, stopId = MZ.id, nowHM = '') {
  const by = {};
  for (const e of (rt && rt.entity) || []) {
    const u = e.tripUpdate;
    if (!u || !u.trip || !u.trip.tripId) continue;
    const info = {};
    if (u.trip.scheduleRelationship === 'CANCELED') info.c = 1;
    const st = (u.stopTimeUpdate || []).find((x) => x.stopId === stopId) || (u.stopTimeUpdate || [])[0];
    const delay = st && st.arrival && Number(st.arrival.delay);
    if (Number.isFinite(delay) && delay >= 60) info.d = Math.round(delay / 60);
    if (u.delay >= 60 && !info.d) info.d = Math.round(u.delay / 60);
    by[u.trip.tripId] = info;
  }
  const from = nowHM ? new Date(new Date(nowHM.replace(' ', 'T') + ':00Z').getTime() - 36e5).toISOString().slice(0, 16).replace('T', ' ') : '';
  const done = new Set();
  return list.map((x) => {
    if (!by[x.id] || done.has(x.id) || x.f + ' ' + x.h < from) return x;
    done.add(x.id);
    return { ...x, ...by[x.id] };
  });
}

const dmy = (s) => { const m = /^(\d\d)\/(\d\d)\/(\d{4})/.exec(s || ''); return m ? m[3] + '-' + m[2] + '-' + m[1] : ''; };
/** Eventos que mueven gente en los próximos `days` días (Agenda del Ayuntamiento). */
export function agendaEvents(rows, from, days = 14) {
  const to = addDays(from, days);
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const ini = dmy(r.F_INICIO);
    const fin = dmy(r.F_FIN) || ini;
    if (!ini || !CATS.has(r.CATEGORIA) || fin < from || ini > to) continue;
    if ((new Date(fin) - new Date(ini)) / 864e5 > 3) continue; // de todo el mes o el año: no es un pico de gente
    const key = r.ID_ACTIVIDAD || r.NOMBRE + ini;
    if (seen.has(key)) continue;
    seen.add(key);
    const hm = /(\d{1,2})[:.](\d\d)\s*(?:h|horas)?/.exec(r.HORARIO || '');
    out.push({
      id: key, fuente: 'ayto', municipio: 'Málaga', nombre: r.NOMBRE.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120), categoria: r.CATEGORIA,
      lugar: (r.EQP_DESCRIPCION || r.OTROS_LUGARES || '').slice(0, 100), direccion: (r.EQP_NOMBRECALLE || '').slice(0, 100),
      inicio: ini, fin, hora: hm ? String(hm[1]).padStart(2, '0') + ':' + hm[2] : '', horario: (r.HORARIO || '').replace(/^Horarios?:\s*/i, '').slice(0, 140),
      url: /^(https?:\/\/|www\.)/.test(r.DIRECCION_WEB) ? (r.DIRECCION_WEB.startsWith('http') ? r.DIRECCION_WEB : 'https://' + r.DIRECCION_WEB) : '',
    });
  }
  return out.sort((a, b) => (a.inicio + a.hora).localeCompare(b.inicio + b.hora)).slice(0, 60);
}

const clean = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;?/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// Tipo de la agenda de la Junta → los mismos tipos que la del Ayuntamiento (el resto no se recoge)
function juntaType(e) {
  const t = (clean(e.title) + ' ' + JSON.stringify(e.matter || '') + ' ' + JSON.stringify(e.themes || '')).toLowerCase();
  if (/concierto|m[uú]sica|orquesta|festival de m/.test(t)) return 'Música';
  if (/deport|partido|marat[oó]n|carrera popular|torneo/.test(t)) return 'Deportes';
  if (/congreso|fycma|feria|expo |sal[oó]n |cumbre|summit|foro /.test(t)) return 'Congresos, conferencias y festivales';
  if (/teatro|espect[aá]culo|danza|flamenco|cine/.test(t)) return 'Espectaculos';
  if (/fiesta|romer[ií]a|carnaval|cabalgata|navidad|feria de /.test(t)) return 'Fiestas populares';
  return '';
}
/** Eventos de la provincia de Málaga en la agenda de la Junta de Andalucía (próximos `days` días). */
export function juntaEvents(list, from, days = 14) {
  const to = addDays(from, days);
  const out = [];
  for (const e of Array.isArray(list) ? list : []) {
    if (!JSON.stringify(e.province || '').includes('Málaga')) continue;
    const cat = juntaType(e);
    if (!cat) continue;
    for (const d of e.date_registration || []) {
      const ini = (d && d.start_date_registration) || '';
      const fin = (d && d.end_date_registration) || ini;
      if (!/^\d{4}-\d\d-\d\d/.test(ini) || fin < from || ini > to) continue;
      if ((new Date(fin) - new Date(ini)) / 864e5 > 3) continue;
      const lugar = clean(e.address).slice(0, 100);
      const cp = /\b29\d{3}\s+([A-ZÁÉÍÓÚÑ][\p{L} .'-]+)/u.exec(lugar); // «29601 Marbella»
      const hm = /(\d{1,2})[:.](\d\d)|(\d{1,2})\s*h\b/.exec(String(e.schedule || ''));
      out.push({
        id: 'junta-' + e.id + '-' + ini.slice(0, 10), fuente: 'junta', municipio: clean(e.location) || (cp ? cp[1].trim() : ''),
        nombre: clean(e.title).slice(0, 120), categoria: cat, lugar, direccion: '', inicio: ini.slice(0, 10), fin: fin.slice(0, 10),
        hora: hm ? String(hm[1] || hm[3]).padStart(2, '0') + ':' + (hm[2] || '00') : '', horario: clean(e.schedule).slice(0, 140),
        url: 'https://www.juntadeandalucia.es/organismos/agenda/detalle/' + e.id + '.html',
      });
      break;
    }
  }
  return out;
}
/** Junta las agendas sin repetir un mismo evento (mismo nombre y día). */
export function mergeEvents(...lists) {
  const key = (e) => e.inicio + '|' + e.nombre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '').slice(0, 40);
  const seen = new Set();
  return lists.flat().filter((e) => (seen.has(key(e)) ? false : seen.add(key(e)))).sort((a, b) => (a.inicio + a.hora).localeCompare(b.inicio + b.hora)).slice(0, 80);
}

async function get(url, as = 'text') {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(url + ' → ' + r.status);
  return as === 'buf' ? Buffer.from(await r.arrayBuffer()) : r.text();
}

async function geocode(events, cache) {
  let asked = 0;
  for (const e of events) {
    // Se prueba de lo más concreto a lo más general: el sitio, su calle y, si no, nada (nunca el centro del pueblo)
    const tries = [[e.lugar, e.municipio], [e.direccion, e.municipio], [e.lugar, e.direccion, e.municipio]]
      .filter((t) => t[0]).map((t) => t.filter(Boolean).join(', '));
    for (const q of [...new Set(tries)]) {
      if (!(q in cache) && asked < 40) {
        asked++;
        try {
          const j = JSON.parse(await get('https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=es&viewbox=-5.62,37.30,-3.75,36.30&bounded=1&q=' + encodeURIComponent(q)));
          cache[q] = j[0] ? [+(+j[0].lat).toFixed(4), +(+j[0].lon).toFixed(4)] : null;
        } catch { /* se reintenta la próxima vez */ }
        await sleep(1100); // norma de uso de Nominatim: 1 consulta por segundo
      }
      if (cache[q]) { [e.lat, e.lon] = cache[q]; break; }
    }
  }
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const now = new Date();
  const today = madrid(now);
  const data = { v: 1, actualizado: now.toISOString(), fuentes: [], errores: [], trenes: null, eventos: [] };
  try {
    const dir = mkdtempSync(join(tmpdir(), 'renfe-'));
    writeFileSync(join(dir, 'g.zip'), await get(RENFE, 'buf'));
    execFileSync('unzip', ['-o', '-q', join(dir, 'g.zip'), '-d', dir]);
    const files = Object.fromEntries(['calendar.txt', 'calendar_dates.txt', 'trips.txt', 'stop_times.txt', 'routes.txt', 'stops.txt'].map((f) => [f, existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '']));
    data.trenes = STATIONS.map((s) => ({ ...s, dias: trainArrivals(files, today, 7, s.id) }));
    // Próximos trenes de María Zambrano (2 días), con cancelaciones y retrasos si Renfe los publica
    let list = trainList(files, today, 2, MZ.id);
    let rtAt = null;
    try { list = applyRealtime(list, JSON.parse(await get(RENFE_RT)), MZ.id, new Date(now).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 16)); rtAt = now.toISOString(); } catch (e) { data.errores.push('Renfe tiempo real: ' + e.message); }
    data.llegadas = { id: MZ.id, nombre: MZ.nombre, lista: list, rt: rtAt };
    data.fuentes.push({ id: 'renfe', nombre: 'Renfe · horarios oficiales de Alta Velocidad y Larga/Media Distancia (datos abiertos)', url: 'https://data.renfe.com', leido: now.toISOString() });
  } catch (e) { data.errores.push('Renfe: ' + e.message); }
  try {
    const y = today.slice(0, 4);
    let rows = parseCsv(await get(AGENDA(y)));
    if (today > y + '-12-15') try { rows = rows.concat(parseCsv(await get(AGENDA(+y + 1)))); } catch { /* aún no publicada */ }
    data.eventos = agendaEvents(rows, today);
    data.fuentes.push({ id: 'agenda', nombre: 'Ayuntamiento de Málaga · Agenda (datos abiertos)', url: 'https://datosabiertos.malaga.eu', leido: now.toISOString() });
  } catch (e) { data.errores.push('Agenda: ' + e.message); }
  try {
    const junta = juntaEvents(JSON.parse(await get(JUNTA)), today);
    data.eventos = mergeEvents(data.eventos, junta);
    data.fuentes.push({ id: 'junta', nombre: 'Junta de Andalucía · Agenda de eventos, provincia de Málaga (datos abiertos)', url: 'https://www.juntadeandalucia.es/datosabiertos/portal/dataset/agenda-de-eventos-organizados-por-la-junta-de-andalucia', leido: now.toISOString() });
  } catch (e) { data.errores.push('Junta: ' + e.message); }
  try {
    let cache = {};
    try { cache = CACHE && existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {}; } catch { cache = {}; }
    if (!process.env.SIN_UBICACION) await geocode(data.eventos, cache);
    if (CACHE) writeFileSync(CACHE, JSON.stringify(cache));
  } catch (e) { data.errores.push('Ubicaciones: ' + e.message); }
  writeFileSync(OUT, JSON.stringify(data));
  console.log('estaciones:', data.trenes ? data.trenes.map((s) => s.nombre + ' ' + Object.values(s.dias).flat().reduce((a, x) => a + x[1], 0)).join(', ') : 'no', '· municipios:', [...new Set(data.eventos.map((e) => e.municipio))].join(', '), '· eventos:', data.eventos.length, '· con ubicación:', data.eventos.filter((e) => e.lat).length, '· errores:', data.errores.length ? data.errores : 'ninguno');
}
