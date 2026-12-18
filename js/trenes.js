// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// «Próximos trenes» de Málaga María Zambrano en Rutivo Predict (Inicio). Horarios oficiales y avisos en
// tiempo real (cancelaciones y retrasos) de Renfe, que recoge GitHub cada 6 horas (scripts/datos-malaga.mjs).
// Licencia de Renfe Data (data.renfe.com/legal): reutilización libre citando «Origen de los datos: Renfe
// Operadora» y la fecha de actualización. Para ver los retrasos al momento: la web oficial de Adif.
import { spainTime } from './enlace.js';
import { esc } from './utils.js';

export const ADIF_MZ = 'https://www.adif.es/w/54413-m%C3%A1laga-m.-zambrano';

const TYPES = { AVE: 'AVE', AVLO: 'Avlo', AVANT: 'Avant', ALVIA: 'Alvia', MD: 'MD', REGIONAL: 'Regional', INTERCITY: 'Intercity', IRYO: 'Iryo', OUIGO: 'Ouigo' };
const typeName = (t) => TYPES[String(t || '').toUpperCase()] || String(t || '');
/** «Madrid-Puerta de Atocha-Almudena Grandes» → «Madrid». */
const city = (o) => String(o || '').split('-')[0].trim();

/** Los `k` próximos trenes (con los minutos que faltan; el retraso conocido ya sumado). */
export function nextTrains(d, now = Date.now(), k = 4) {
  const list = d && d.llegadas && Array.isArray(d.llegadas.lista) ? d.llegadas.lista : [];
  const out = [];
  for (const x of list) {
    if (!x || typeof x.f !== 'string' || !/^\d\d:\d\d$/.test(String(x.h))) continue;
    const at = spainTime(x.f, x.h);
    if (!at) continue;
    const late = Number.isFinite(x.d) && x.d > 0 ? x.d : 0;
    const real = at + late * 6e4;
    if (real < now - 2 * 6e4) continue; // ya llegó
    out.push({ h: x.h, o: city(x.o), t: typeName(x.t), n: String(x.n || ''), c: x.c === 1, d: late, at: real, mins: Math.max(0, Math.round((real - now) / 6e4)) });
  }
  // por la hora a la que llegan de verdad (con su retraso)
  return out.sort((a, b) => a.at - b.at).slice(0, k).map(({ at, ...x }) => x);
}

const when = (m) => (m < 1 ? 'llegando' : m < 60 ? 'en ' + m + ' min' : 'en ' + Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'));
const clock = (iso) => { const t = new Date(iso); return isNaN(t) ? '' : t.toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };

/** Bloque «Próximos trenes» para la tarjeta Rutivo Predict. */
export function trainsCardHTML(d, now = Date.now()) {
  const list = nextTrains(d, now);
  const rows = list.length
    ? list.map((x) => '<li class="' + (x.c ? 'cancel' : x.d ? 'late' : '') + '"><b>' + esc(x.h) + '</b><span>' + esc(x.t) + (x.o ? ' · ' + esc(x.o) : '') + '</span>' +
      '<em>' + (x.c ? 'Cancelado' : (x.d ? '+' + x.d + ' min · ' : '') + when(x.mins)) + '</em></li>').join('')
    : '<li class="none">' + (d && d.llegadas ? 'No hay más llegadas en las próximas horas.' : 'Aún no han llegado los horarios (hace falta conexión una vez).') + '</li>';
  const at = d && d.llegadas ? clock(d.llegadas.rt || d.actualizado) : '';
  return '<div class="enj-trh"><b>🚆 Próximos trenes</b><small>María Zambrano</small></div><ul class="enj-trl">' + rows + '</ul>' +
    '<a class="enj-adif" href="' + ADIF_MZ + '" target="_blank" rel="noopener noreferrer">Ver llegadas en directo en Adif ↗ <small>(toca «Llegadas»)</small></a>' +
    '<small class="enj-trsrc">Origen de los datos: Renfe Operadora' + (at ? ' · actualizado ' + esc(at) : '') + '</small>';
}
