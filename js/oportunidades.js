// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Predictor · oportunidades con datos de FUERA (funciones puras, sin pantalla).
// Fuentes (las recoge scripts/datos-malaga.mjs cada 6 h; ver README de datos):
//  - Renfe: llegadas PROGRAMADAS a las estaciones de la provincia (María Zambrano, Antequera, Ronda, Álora;
//    horario oficial: los retrasos no están).
//  - Agendas de eventos: Ayuntamiento de Málaga (capital) y Junta de Andalucía (toda la provincia).
//    Sin afluencia: el impacto es una ESTIMACIÓN por tipo.
//  - Open-Meteo: lluvia prevista (la app lo pide directamente).
// Reglas: nada se inventa; cada dato dice su fuente y su hora; lo viejo se marca; afluencia ≠ demanda.
import { r2 } from './utils.js';

export const STALE_H = 12; // datos de fuera con más de 12 h: «desactualizados»
export const TRAIN_STALE_H = 48; // los horarios de tren son de 7 días: solo se avisa si tienen más de 2 días
export const NEAR_KM = 35; // con tu ubicación, solo se avisa de lo que tienes a menos de 35 km
const SOURCES = { ayto: 'Ayuntamiento de Málaga (datos abiertos)', junta: 'Junta de Andalucía (datos abiertos)' };
/** Estaciones con sus llegadas (admite el formato antiguo de una sola estación). */
export function stations(datos) {
  const t = datos && datos.trenes;
  if (!t) return [];
  return (Array.isArray(t) ? t : [{ nombre: t.estacion, lat: t.lat, lon: t.lon, dias: t.dias, min: 3 }]).filter((s) => s && s.dias);
}
const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = (f, k) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + k); return isoDay(d); };
const RAD = Math.PI / 180;
export function distKm(a, b) {
  const dLat = (b.lat - a.lat) * RAD; const dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return r2(12742 * Math.asin(Math.sqrt(h)));
}

/** ¿Cómo de recientes son los datos de fuera? {h, stale, text} */
export function freshness(datos, now = new Date(), limit = STALE_H) {
  if (!datos || !datos.actualizado) return { h: null, stale: true, text: 'sin datos de fuera' };
  const h = r2((now - new Date(datos.actualizado)) / 36e5);
  const when = new Date(datos.actualizado).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return { h, stale: h > limit, text: (h > limit ? '⚠️ desactualizado · ' : '') + 'actualizado el ' + when };
}

/** Llegadas de trenes a una estación (la primera: María Zambrano) en las próximas `hours` horas. */
export function trainWindows(datos, now = new Date(), hours = 4, station = null) {
  const t = station || stations(datos)[0];
  if (!t || !t.dias) return [];
  const out = [];
  for (let k = 0; k < hours; k++) {
    const d = new Date(now.getTime() + k * 36e5);
    const f = isoDay(d);
    const h = d.getHours();
    const n = ((t.dias[f] || []).find((x) => x[0] === h) || [h, 0])[1];
    if (n) out.push({ f, h, n, label: String(h).padStart(2, '0') + ':00–' + String((h + 1) % 24).padStart(2, '0') + ':00', at: new Date(f + 'T' + String(h).padStart(2, '0') + ':00:00') });
  }
  return out;
}
/** La hora con más llegadas de un día (para compararla). */
export function trainPeak(datos, f, station = null) {
  const t = station || stations(datos)[0];
  const d = t && t.dias && t.dias[f];
  return d && d.length ? d.reduce((a, b) => (b[1] > a[1] ? b : a)) : null;
}

// Impacto POSIBLE en la demanda de taxis, por tipo de evento (estimación: la fuente no da afluencia)
const IMPACT = { Deportes: 'alto', 'Música': 'alto', 'Fiestas populares': 'alto', Espectaculos: 'medio', 'Congresos, conferencias y festivales': 'medio', 'Ferias, Exposiciones y Museos': 'medio' };
/** Eventos de hoy y mañana (toda la provincia), con distancia si hay ubicación del conductor y del evento. */
export function eventsNear(datos, now = new Date(), pos = null, days = 2) {
  const from = isoDay(now);
  const to = addDays(from, days - 1);
  return ((datos && datos.eventos) || [])
    .filter((e) => e.inicio <= to && (e.fin || e.inicio) >= from)
    .map((e) => ({
      ...e,
      cuando: e.inicio <= from ? 'hoy' : 'mañana',
      km: pos && e.lat != null ? distKm(pos, { lat: e.lat, lon: e.lon }) : null,
      impacto: IMPACT[e.categoria] || 'bajo',
      fuenteNombre: SOURCES[e.fuente] || SOURCES.ayto,
    }))
    .sort((a, b) => (a.inicio + (a.hora || '99')).localeCompare(b.inicio + (b.hora || '99')));
}

/** Lluvia en las próximas horas (respuesta de Open-Meteo). */
export function rainSoon(meteo, now = new Date(), hours = 4) {
  const h = meteo && meteo.hourly;
  if (!h || !h.time) return null;
  const nowIso = isoDay(now) + 'T' + String(now.getHours()).padStart(2, '0') + ':00';
  const i0 = h.time.indexOf(nowIso);
  if (i0 < 0) return null;
  for (let i = i0; i < Math.min(h.time.length, i0 + hours); i++) {
    if ((h.precipitation && h.precipitation[i] >= 0.3) || (h.precipitation_probability && h.precipitation_probability[i] >= 60)) {
      return { at: h.time[i].slice(11, 16), mm: h.precipitation ? h.precipitation[i] : null, prob: h.precipitation_probability ? h.precipitation_probability[i] : null };
    }
  }
  return { none: true };
}

/**
 * ¿Cuál es mi próxima oportunidad? Junta lo que viene en las próximas horas: llegadas de trenes (horario
 * oficial), eventos que empiezan y tus franjas buenas (tu historial). Nunca promete ingresos.
 * `best` = bestHours(state) (tus franjas de 2 h). Devuelve {items, top, missing}.
 */
export function nextOpportunity({ datos = null, meteo = null, now = new Date(), pos = null, best = [] } = {}) {
  const items = [];
  const fr = freshness(datos, now);
  const trainFr = freshness(datos, now, TRAIN_STALE_H);
  for (const st of stations(datos)) {
    const km = pos && st.lat != null ? distKm(pos, st) : null;
    if (km != null && km > NEAR_KM) continue; // en la otra punta de la provincia: no es tu oportunidad
    for (const w of trainWindows(datos, now, 4, st)) {
      if (w.n < (st.min || 3)) continue; // una hora normal no es una «oportunidad»
      items.push({ kind: 'trenes', at: w.at, title: 'Llegan ' + w.n + ' trenes de larga distancia a ' + st.nombre + ' (' + w.label + ')', why: 'Horario oficial de Renfe; no incluye retrasos. Llegada de viajeros: no es demanda confirmada de taxis.', km, conf: trainFr.stale ? 'baja' : 'media', source: 'Renfe (datos abiertos)', updated: trainFr.text });
    }
  }
  for (const e of eventsNear(datos, now, pos, 1)) {
    if (e.impacto === 'bajo' || !e.hora || (e.km != null && e.km > NEAR_KM)) continue;
    const at = new Date(e.inicio + 'T' + e.hora + ':00');
    if (at < now - 30 * 6e4 || at - now > 6 * 36e5) continue;
    items.push({ kind: 'evento', at, title: e.nombre + ' · ' + e.hora + (e.lugar ? ' · ' + e.lugar : '') + (e.municipio && e.municipio !== 'Málaga' ? ' (' + e.municipio + ')' : ''), why: 'Evento en la agenda ' + (e.fuente === 'junta' ? 'de la Junta de Andalucía' : 'municipal') + '. Impacto ' + e.impacto + ' en taxis: estimación por el tipo de evento (no hay datos de afluencia). La hora de fin no se publica.', km: e.km, conf: 'baja', source: e.fuenteNombre, updated: fr.text });
  }
  for (const b of best.filter((x) => x.days >= 3).slice(0, 3)) {
    const h0 = parseInt(b.label, 10);
    const at = new Date(now); at.setHours(h0, 0, 0, 0);
    if (at < now - 2 * 36e5) at.setDate(at.getDate() + 1);
    if (at - now > 4 * 36e5) continue;
    items.push({ kind: 'historial', at, title: 'Tu franja de ' + b.label + ': ' + r2(b.perDay).toLocaleString('es-ES') + ' € de media los días que trabajas a esa hora', why: 'Tus cobros reales con hora (' + b.days + ' días). Es tu historial, no una garantía.', km: null, conf: b.days >= 8 ? 'alta' : 'media', source: 'Tu historial', updated: 'con tus datos de hoy' });
  }
  items.sort((a, b) => a.at - b.at);
  const missing = [];
  if (!datos) missing.push('los datos de la provincia (trenes y eventos) no han llegado: sin conexión o aún no publicados');
  else if (fr.stale) missing.push('los datos de la provincia tienen más de ' + STALE_H + ' h');
  if (!best.some((x) => x.days >= 3)) missing.push('cobros con hora de al menos 3 días (se guardan al activar «Guardar zona y hora de mis cobros»)');
  if (!pos) missing.push('tu ubicación (para las distancias)');
  const rain = rainSoon(meteo, now);
  return { items, top: items[0] || null, missing, rain, fresh: fr };
}

/**
 * Estado de una estación AHORA, para el color del mapa (los datos van por horas, sin minutos):
 *  - 'ahora'  (verde):   llegan trenes en esta hora
 *  - 'pronto' (naranja): no llegan en esta hora, sí en la siguiente
 *  - 'nada'   (gris):    nada en esta hora ni en la siguiente
 *  - 'sin'    (gris):    no hay horario para hoy (datos viejos o sin descargar)
 * `pico`: en esta hora llegan al menos `min` trenes (más que una hora normal).
 */
export function stationStatus(st, now = new Date()) {
  const slot = (k) => {
    const d = new Date(now.getTime() + k * 36e5);
    const f = isoDay(d); const h = d.getHours();
    const day = st && st.dias && st.dias[f];
    return { f, h, known: !!day, n: day ? ((day.find((x) => x[0] === h) || [h, 0])[1]) : 0, label: String(h).padStart(2, '0') + '–' + String((h + 1) % 24).padStart(2, '0') + ' h' };
  };
  const cur = slot(0); const nx = slot(1);
  if (!cur.known) return { level: 'sin', cur, nx, next: null, pico: false };
  let next = null;
  for (let k = 0; k < 24 && !next; k++) { const w = slot(k); if (w.known && w.n) next = w; }
  const level = cur.n ? 'ahora' : nx.n ? 'pronto' : 'nada';
  return { level, cur, nx, next, pico: cur.n >= ((st && st.min) || 3) };
}
const trenes = (n) => n + (n === 1 ? ' tren' : ' trenes');
/** Frase corta del estado de una estación. */
export function stationText(s) {
  if (s.level === 'sin') return 'Sin horario de hoy (faltan datos)';
  if (s.level === 'ahora') return 'Llegan ' + trenes(s.cur.n) + ' ahora (' + s.cur.label + ')' + (s.nx.n ? ' · luego ' + trenes(s.nx.n) + ' (' + s.nx.label + ')' : '');
  if (s.level === 'pronto') return 'Llegan ' + trenes(s.nx.n) + ' en la próxima hora (' + s.nx.label + ')';
  return s.next ? 'Próxima llegada: ' + s.next.label + ' (' + trenes(s.next.n) + ')' : 'Sin llegadas en las próximas 24 h';
}
