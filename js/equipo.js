// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// EQUIPO · un titular y sus trabajadores (funciones puras, sin pantalla ni nube).
// Cada trabajador tiene SU cuenta de Rutivo (su caja, sus jornadas, su historial). El titular, con su
// permiso (invitación aceptada), LEE su caja y sus jornadas y aquí se calculan las cifras de cada uno y
// del equipo. Mismas cuentas que el resto de la app: el dinero sale solo de la caja (mov) y una propina
// no es una carrera ni recaudación. Nada se modifica: solo se lee y se suma.
import { isTip } from './jornada.js';
import { stable } from './sync/merge.js';
import { kmOf } from './trips.js';
import { r2, sum } from './utils.js';

export const TEAM_PERIODS = [['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['anio', 'Este año'], ['fechas', 'Elegir fechas…']];
export const MAX_MONTHS = 24; // como mucho 2 años de una vez (cada mes es una lectura por trabajador)

const iso = (d) => d.toISOString().slice(0, 10);
const at = (f) => new Date(f + 'T12:00:00Z');
const addDays = (f, k) => { const d = at(f); d.setUTCDate(d.getUTCDate() + k); return iso(d); };

/** Fechas {from, to} de un periodo contado desde `day` (semana de lunes a domingo). */
export function teamRange(kind, day, a = '', b = '') {
  if (kind === 'hoy') return { from: day, to: day };
  if (kind === 'semana') { const wd = (at(day).getUTCDay() + 6) % 7; const from = addDays(day, -wd); return { from, to: addDays(from, 6) }; }
  if (kind === 'mes') { const from = day.slice(0, 8) + '01'; const n = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7), 0)).getUTCDate(); return { from, to: day.slice(0, 8) + String(n).padStart(2, '0') }; }
  if (kind === 'anio') return { from: day.slice(0, 4) + '-01-01', to: day.slice(0, 4) + '-12-31' };
  const x = a || day; const y = b || x;
  return x <= y ? { from: x, to: y } : { from: y, to: x };
}

/** Meses («AAAA-MM») que toca un rango (los más recientes si pasa de MAX_MONTHS). */
export function monthsBetween(from, to) {
  const out = [];
  let y = +from.slice(0, 4); let m = +from.slice(5, 7);
  const ey = +to.slice(0, 4); const em = +to.slice(5, 7);
  while (y < ey || (y === ey && m <= em)) {
    out.push(y + '-' + String(m).padStart(2, '0'));
    if (++m > 12) { m = 1; y++; }
  }
  return out.slice(-MAX_MONTHS);
}

/** Documentos de la nube que hay que leer de cada trabajador para ese rango (solo caja y jornadas). */
export const shardKeys = (from, to) => monthsBetween(from, to).flatMap((ym) => ['mov-' + ym, 'jor-' + ym]);

/** Cifras de UN trabajador entre dos fechas (incluidas). */
export function workerStats(mov = [], jor = [], from, to) {
  const list = mov.filter((m) => m && m.f >= from && m.f <= to);
  const ins = list.filter((m) => m.t === 'in');
  const inc = r2(sum(ins, (m) => +m.i || 0));
  const out = r2(sum(list.filter((m) => m.t === 'out'), (m) => +m.i || 0));
  const tips = r2(sum(ins.filter(isTip), (m) => +m.i || 0));
  const days = jor.filter((j) => j && j.f >= from && j.f <= to);
  const kms = days.map(kmOf).filter((k) => k !== null);
  return {
    inc, out, ben: r2(inc - out), tips, takings: r2(inc - tips),
    cash: r2(sum(ins.filter((m) => m.p === 'efectivo'), (m) => +m.i || 0)),
    card: r2(sum(ins.filter((m) => m.p === 'tarjeta'), (m) => +m.i || 0)),
    count: ins.filter((m) => !isTip(m)).length, // una propina no es un servicio
    km: kms.length ? r2(sum(kms, (k) => k)) : null,
    workDays: new Set(list.map((m) => m.f).concat(days.map((j) => j.f))).size,
  };
}

const KEYS = ['inc', 'out', 'ben', 'tips', 'takings', 'cash', 'card', 'count', 'workDays'];
/**
 * Resumen del equipo: una fila por trabajador (los inactivos o sin datos legibles van aparte) y el
 * total. `workers` = [{id, name, on, mov, jor, error?}]. Devuelve {rows, total, best, left}.
 */
export function teamSummary(workers, from, to) {
  const rows = [];
  const left = [];
  for (const w of workers || []) {
    if (!w.on || w.error) { left.push({ id: w.id, name: w.name, why: !w.on ? 'inactivo' : w.error }); continue; }
    rows.push({ id: w.id, name: w.name, ...workerStats(w.mov, w.jor, from, to) });
  }
  const total = Object.fromEntries(KEYS.map((k) => [k, r2(sum(rows, (r) => r[k]))]));
  const kms = rows.map((r) => r.km).filter((k) => k !== null);
  total.km = kms.length ? r2(sum(kms, (k) => k)) : null;
  total.count = Math.round(total.count);
  const best = rows.filter((r) => r.inc > 0).sort((a, b) => b.inc - a.inc)[0] || null;
  rows.sort((a, b) => b.inc - a.inc || String(a.name).localeCompare(String(b.name)));
  return { rows, total, best: best && { id: best.id, name: best.name, inc: best.inc }, left };
}

/** Clave del tramo de una fecha: día, semana (su lunes) o mes. */
function bucketOf(f, step) {
  if (step === 'mes') return f.slice(0, 7);
  if (step === 'semana') return addDays(f, -((at(f).getUTCDay() + 6) % 7));
  return f;
}
/** Paso de la gráfica según lo largo que sea el rango. */
export const stepFor = (from, to) => { const d = (at(to) - at(from)) / 864e5 + 1; return d <= 31 ? 'dia' : d <= 140 ? 'semana' : 'mes'; };

/**
 * Evolución de la facturación (ingresos) por tramos, de cada trabajador activo y del total.
 * Devuelve {step, keys, series: [{id, name, values}], total}.
 */
export function teamSeries(workers, from, to, step = stepFor(from, to)) {
  const keys = [];
  for (let f = from; f <= to; f = addDays(f, 1)) { const k = bucketOf(f, step); if (keys[keys.length - 1] !== k) keys.push(k); }
  const pos = new Map(keys.map((k, i) => [k, i]));
  const series = (workers || []).filter((w) => w.on && !w.error).map((w) => {
    const values = keys.map(() => 0);
    for (const m of w.mov || []) if (m && m.t === 'in' && m.f >= from && m.f <= to) values[pos.get(bucketOf(m.f, step))] += +m.i || 0;
    return { id: w.id, name: w.name, values: values.map(r2) };
  });
  const total = keys.map((_, i) => r2(sum(series, (s) => s.values[i])));
  return { step, keys, series, total };
}

// ---------- invitaciones ----------
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
/** Código secreto de una invitación: 24 letras/números al azar (imposible de adivinar). */
export function newInviteCode(rand = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  let out = '';
  while (out.length < 24) for (const b of rand(32)) if (b < 248 && out.length < 24) out += ALNUM[b % 62];
  return out;
}
export const isInviteCode = (c) => /^[A-Za-z0-9]{24}$/.test(String(c || ''));

/**
 * Comprueba y limpia los datos de un trabajador antes de invitarlo. Devuelve {ok, data} o {ok:false, error}.
 * `mine` = tu email (no te puedes invitar a ti mismo).
 */
export function cleanWorker({ n = '', a = '', id = '', e = '' } = {}, mine = '') {
  const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const data = { n: clean(n, 60), a: clean(a, 80), id: clean(id, 30).toUpperCase(), e: String(e || '').trim().toLowerCase() };
  if (!data.n) return { ok: false, error: 'Escribe el nombre del trabajador.' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data.e) || data.e.length > 120) return { ok: false, error: 'El email no es válido.' };
  if (mine && data.e === String(mine).toLowerCase()) return { ok: false, error: 'Ese es tu email: invita al email de tu trabajador.' };
  if (!data.a) delete data.a;
  if (!data.id) delete data.id;
  return { ok: true, data };
}

/** Enlace de invitación (se abre la app y acepta quien tenga ese email). */
// La carpeta de la app, aunque se abra como «…/index.html?…» (app instalada en la pantalla de inicio)
export const inviteUrl = (base, code) => new URL('./', base.replace(/[#?].*$/, '')).href + '#equipo=' + code;
/** Código de invitación de una dirección («…#equipo=CÓDIGO»), o ''. */
export const inviteFromHash = (hash) => { const m = /(?:^#?|&)equipo=([A-Za-z0-9]{24})(?:&|$)/.exec(String(hash || '').replace(/^#/, '')); return m ? m[1] : ''; };

// ---------- selector de usuario: apuntar en la cuenta de un trabajador ----------
const withId = (l) => (l || []).filter((x) => x && typeof x === 'object' && x.id != null);
/**
 * Qué ha cambiado en la vista de un trabajador desde que se leyó de su cuenta (`snap`) hasta ahora (`now`).
 * - add: lo NUEVO (y, en jornadas o en lo apuntado en esta sesión —`mine`—, lo cambiado): se puede subir.
 * - blocked: lo que ya tenía y se ha borrado o cambiado: eso solo lo puede hacer el trabajador.
 */
export function guestChanges(snap, now, mine = new Set()) {
  const out = { add: { mov: [], jor: [] }, blocked: [] };
  for (const k of ['mov', 'jor']) {
    const before = new Map(withId(snap[k]).map((x) => [x.id, stable(x)]));
    const cur = new Map(withId(now[k]).map((x) => [x.id, x]));
    for (const id of before.keys()) if (!cur.has(id)) out.blocked.push({ k, id, why: 'borrado' });
    for (const [id, x] of cur) {
      if (!before.has(id)) out.add[k].push(x);
      else if (before.get(id) !== stable(x)) {
        if (k === 'jor' || mine.has(id)) out.add[k].push(x);
        else out.blocked.push({ k, id, why: 'cambiado' });
      }
    }
  }
  return out;
}
/** Junta registros en una lista por su id (los nuevos se añaden, los que ya estaban se sustituyen). */
export function mergeRecords(list, items) {
  const m = new Map(withId(list).map((x) => [x.id, x]));
  for (const x of withId(items)) m.set(x.id, x);
  return [...m.values()].sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
}
/** Documentos de la nube a los que va cada registro («mov-2026-12», «jor-2026-12»). */
export function groupByShard(add) {
  const g = {};
  for (const k of ['mov', 'jor']) for (const x of withId(add[k])) { const ym = String(x.f || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(ym)) (g[k + '-' + ym] ||= []).push(x); }
  return g;
}
export { stable };
