// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Calendario de Málaga (funciones puras, sin conexión): festivos oficiales de fecha fija,
// Semana Santa calculada y comparación de tus días laborables, fines de semana y festivos.
//
// Solo fechas comprobables: nacionales de fecha fija, Andalucía (28 de febrero y Jueves Santo),
// Viernes Santo y los dos festivos locales de Málaga capital. NO se incluyen los traslados
// (cuando un festivo cae en domingo y la Junta lo pasa al lunes): cambian cada año.
import { addDays, cleanMovements, weekdayOf } from './graficas.js';
import { r2 } from './utils.js';

/** Domingo de Pascua (algoritmo gregoriano anónimo). */
export function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

const FIXED = [
  ['01-01', 'Año Nuevo', 'nacional'], ['01-06', 'Reyes', 'nacional'], ['02-28', 'Día de Andalucía', 'Andalucía'],
  ['05-01', 'Fiesta del Trabajo', 'nacional'], ['08-15', 'Asunción', 'nacional'], ['08-19', 'Incorporación de Málaga a Castilla', 'Málaga capital'],
  ['09-08', 'Virgen de la Victoria', 'Málaga capital'], ['10-12', 'Fiesta Nacional', 'nacional'], ['11-01', 'Todos los Santos', 'nacional'],
  ['12-06', 'Constitución', 'nacional'], ['12-08', 'Inmaculada', 'nacional'], ['12-25', 'Navidad', 'nacional'],
];

/** Festivos de un año: [{f, name, scope}] ordenados. */
export function holidays(year) {
  const e = easter(year);
  const list = FIXED.map(([md, name, scope]) => ({ f: year + '-' + md, name, scope }));
  list.push({ f: addDays(e, -3), name: 'Jueves Santo', scope: 'Andalucía' }, { f: addDays(e, -2), name: 'Viernes Santo', scope: 'nacional' });
  return list.sort((a, b) => a.f.localeCompare(b.f));
}
const cache = new Map();
export function holidayOf(f) {
  const y = +String(f).slice(0, 4);
  if (!cache.has(y)) cache.set(y, new Map(holidays(y).map((h) => [h.f, h])));
  return cache.get(y).get(f) || null;
}
/** Semana Santa (de Domingo de Ramos a Domingo de Resurrección): en Málaga cambia mucho el trabajo. */
export function holyWeek(f) {
  const e = easter(+String(f).slice(0, 4));
  return f >= addDays(e, -7) && f <= e;
}
/** Tipo de día: festivo, finde o laborable. */
export const dayKind = (f) => (holidayOf(f) ? 'festivo' : weekdayOf(f) >= 5 ? 'finde' : 'laborable');
export const KIND_NAME = { laborable: 'Laborables', finde: 'Fines de semana', festivo: 'Festivos' };

/**
 * Lo que ingresas de media por día trabajado según el tipo de día (Caja, `days` días).
 * Solo cuenta días con algún ingreso (días trabajados). Datos reales; ninguna estimación.
 */
export function dayTypeStats(state, today, days = 120) {
  const from = addDays(today, -(days - 1));
  const by = new Map();
  for (const m of cleanMovements(state.mov)) {
    if (m.f < from || m.f > today) continue;
    const d = by.get(m.f) || { inc: 0, out: 0 };
    if (m.t === 'in') d.inc += m.i; else d.out += m.i;
    by.set(m.f, d);
  }
  const out = { laborable: { days: 0, inc: 0, net: 0 }, finde: { days: 0, inc: 0, net: 0 }, festivo: { days: 0, inc: 0, net: 0 } };
  for (const [f, d] of by) {
    if (!(d.inc > 0)) continue;
    const k = out[dayKind(f)];
    k.days += 1;
    k.inc += d.inc;
    k.net += d.inc - d.out;
  }
  for (const k of Object.values(out)) { k.avgInc = k.days ? r2(k.inc / k.days) : null; k.avgNet = k.days ? r2(k.net / k.days) : null; k.inc = r2(k.inc); k.net = r2(k.net); }
  return out;
}

/** Festivos y Semana Santa de los próximos `n` días. */
export function upcoming(today, n = 14) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const f = addDays(today, i);
    const h = holidayOf(f);
    if (h) out.push({ ...h, in: i });
  }
  const e = easter(+today.slice(0, 4));
  const ramos = addDays(e, -7);
  if (ramos >= today && ramos <= addDays(today, n)) out.push({ f: ramos, name: 'Empieza la Semana Santa', scope: 'periodo', in: Math.round((new Date(ramos) - new Date(today)) / 864e5) });
  return out.sort((a, b) => a.f.localeCompare(b.f));
}
