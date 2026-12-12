// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Turnos que cruzan la medianoche (funciones puras, sin pantalla).
//
// El turno ES la jornada que ya existía (S.jor: {id, f, hi, hf, ki, kf}): empieza al pulsar «Ahora»
// en «Empecé» (o «Iniciar turno») y sigue ABIERTO aunque cambie el día, hasta «Terminé» / «Finalizar
// turno». Su fecha `f` es la del inicio (jornada operativa).
// - Cada apunte conserva su fecha y hora REALES (las estadísticas por día natural no cambian).
// - Los apuntes nuevos llevan `tu` = el turno abierto al crearlos. Los antiguos (sin `tu`) se asignan
//   igual que antes (por su fecha) y, si son de madrugada, al turno de la noche anterior que seguía
//   abierto cuando se crearon (la hora sale del propio código del apunte).
// - Un apunte pertenece a UN solo turno: nada se cuenta dos veces.
import { isTip, hoursOf } from './jornada.js';
import { kmOf } from './trips.js';
import { r2, sum } from './utils.js';

const MAX_OPEN_H = 20; // un turno abierto hace más de 20 h se considera olvidado (no se cierra solo: se avisa)

const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = (f, k) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + k); return isoDay(d); };
const HM = /^\d\d:\d\d$/;

/** Clave del turno (las jornadas muy antiguas no tenían id). */
export const shiftKey = (j) => (j && (j.id || 'f:' + j.f)) || null;
/** Inicio del turno (fecha local), o null. */
export function shiftStart(j) {
  if (!j || !j.hi || !HM.test(j.hi)) return null;
  const d = new Date(j.f + 'T' + j.hi + ':00');
  return Number.isNaN(d.getTime()) ? null : d;
}
/** Fin del turno (si termina «antes» de empezar, es del día siguiente), o null si sigue abierto. */
export function shiftEnd(j) {
  const s = shiftStart(j);
  if (!s || !j.hf || !HM.test(j.hf)) return null;
  const e = new Date(j.f + 'T' + j.hf + ':00');
  if (e <= s) e.setDate(e.getDate() + 1);
  return e;
}
/** ¿El turno pasa de un día a otro? */
export const crossesMidnight = (j, now = new Date()) => { const s = shiftStart(j); const e = shiftEnd(j) || now; return !!s && isoDay(e) !== j.f; };

/** Cuándo se creó un apunte: `ts` si lo tiene, o la hora escrita en su código (uid = Date.now en base 36). */
export function createdAt(m) {
  if (m && Number.isFinite(m.ts)) return m.ts;
  const t = parseInt(String((m && m.id) || '').slice(0, 8), 36);
  return t > 1.5e12 && t < 4.1e12 ? t : null;
}

/** El turno abierto ahora (empezado hace menos de 20 h y sin terminar), o null. */
export function openShift(state, now = new Date()) {
  let best = null;
  for (const j of state.jor || []) {
    if (!j || j.hf) continue;
    const s = shiftStart(j);
    if (!s) continue;
    const age = now - s;
    if (age < -5 * 6e4 || age > MAX_OPEN_H * 36e5) continue;
    if (!best || s > shiftStart(best)) best = j;
  }
  return best;
}
/** Un turno que se quedó abierto (más de 20 h): para preguntar si se olvidó cerrarlo. */
export function forgottenShift(state, now = new Date()) {
  return (state.jor || []).find((j) => j && !j.hf && shiftStart(j) && now - shiftStart(j) > MAX_OPEN_H * 36e5 && now - shiftStart(j) < 4 * 864e5) || null;
}

/** A qué turno pertenece un apunte (clave), o null si a ninguno. */
export function shiftOf(state, m, now = new Date()) {
  if (!m) return null;
  const jor = state.jor || [];
  if (m.tu && jor.some((j) => shiftKey(j) === m.tu)) return m.tu;
  const same = jor.find((j) => j && j.f === m.f && j.hi);
  // De madrugada: ¿era del turno de la noche anterior, abierto cuando se creó?
  const prev = jor.find((j) => j && j.f === addDays(m.f, -1) && j.hi && crossesMidnight(j, now));
  const at = createdAt(m);
  if (prev && at) {
    const s = shiftStart(prev);
    const e = shiftEnd(prev) || now;
    if (at >= s.getTime() && at <= e.getTime() + 15 * 6e4 && (!same || at < (shiftStart(same) || now).getTime())) return shiftKey(prev);
  }
  return same ? shiftKey(same) : null;
}

/**
 * Día de trabajo de un apunte: el del turno al que pertenece. Un cobro a las 00:30 de un turno que
 * empezó ayer cuenta en AYER (no en el «Hoy» del día siguiente), aunque conserve su fecha real
 * (la que vale para facturas, trimestres e informes por fecha).
 */
export function workDay(state, m, now = new Date()) {
  if (!m || !m.f) return m && m.f;
  const k = shiftOf(state, m, now);
  if (!k) return m.f;
  const j = (state.jor || []).find((x) => x && shiftKey(x) === k);
  return j && j.f && j.f < m.f ? j.f : m.f;
}

/** Los apuntes que cuentan en el día de trabajo `day` (los de madrugada de su turno incluidos). */
export function onWorkDay(state, day, now = new Date()) {
  const next = addDays(day, 1);
  return (state.mov || []).filter((m) => m && (m.f === day || m.f === next) && workDay(state, m, now) === day);
}

/** Los apuntes con la fecha cambiada a su día de trabajo (copias; los demás, tal cual). */
export function byWorkDay(state, now = new Date()) {
  return (state.mov || []).map((m) => {
    const d = m && m.f ? workDay(state, m, now) : null;
    return d && d !== m.f ? { ...m, f: d } : m;
  });
}

/** Los apuntes del turno (de su día y, si cruza la medianoche, los de madrugada). */
export function shiftMovements(state, j, now = new Date()) {
  const k = shiftKey(j);
  const from = j.f;
  const to = addDays(j.f, 2);
  return (state.mov || []).filter((m) => m && m.f >= from && m.f <= to && shiftOf(state, m, now) === k);
}

/**
 * Cifras del turno: ingresos, gastos, beneficio, efectivo y tarjeta (por separado), propinas,
 * carreras, horas (hasta ahora si sigue abierto), km y por hora / km. Mismo formato que dayStats.
 */
export function shiftStats(state, j, now = new Date(), list = shiftMovements(state, j, now)) {
  const ins = list.filter((m) => m.t === 'in');
  const inc = r2(sum(ins, (m) => m.i));
  const out = r2(sum(list.filter((m) => m.t === 'out'), (m) => m.i));
  const tips = r2(sum(list.filter(isTip), (m) => m.i));
  const ben = r2(inc - out);
  const s = shiftStart(j);
  const e = shiftEnd(j);
  const h = e ? hoursOf(j) : s && now - s <= MAX_OPEN_H * 36e5 ? r2(Math.max(0, now - s) / 36e5) : null; // olvidado abierto: sin horas
  const km = kmOf(j);
  return {
    day: j.f, list, inc, out, ben, tips, takings: r2(inc - tips), km, h,
    cash: r2(sum(ins.filter((m) => m.p === 'efectivo'), (m) => m.i)),
    card: r2(sum(ins.filter((m) => m.p === 'tarjeta'), (m) => m.i)),
    perKm: km ? r2(ben / km) : null,
    perH: h ? r2(ben / h) : null,
    count: ins.filter((m) => !isTip(m)).length,
    open: !e, start: s, end: e, crosses: crossesMidnight(j, now),
  };
}

/** Turno al que hay que apuntar un movimiento nuevo de fecha `f` (el abierto, si es de hoy o de su día). */
export function shiftForNew(state, f, now = new Date()) {
  const j = openShift(state, now);
  return j && (f === isoDay(now) || f === j.f) ? shiftKey(j) : null;
}

/** Marca un apunte NUEVO con el turno abierto (si toca). Devuelve el mismo apunte. */
export function tagNew(state, m, now = new Date()) {
  if (m && !m.tu) { const k = shiftForNew(state, m.f, now); if (k) m.tu = k; }
  return m;
}

/**
 * Para el predictor: tus turnos cerrados de los últimos `days` días, separando NOCHE (empiezan a las 18:00
 * o más tarde, o cruzan la medianoche) y DÍA, con su beneficio por hora y la noche de la semana que mejor te va.
 */
export function shiftsSummary(state, now = new Date(), days = 90) {
  const from = new Date(now.getTime() - days * 864e5);
  const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const done = (state.jor || []).filter((j) => j && j.hi && j.hf && shiftStart(j) >= from && shiftEnd(j) <= now).map((j) => {
    const st = shiftStats(state, j, now);
    const s = shiftStart(j);
    return { j, st, night: s.getHours() >= 18 || st.crosses, wd: s.getDay() };
  }).filter((x) => x.st.h > 0);
  const agg = (list) => { const h = sum(list, (x) => x.st.h); const ben = sum(list, (x) => x.st.ben); return { n: list.length, h: r2(h), ben: r2(ben), perH: h ? r2(ben / h) : null }; };
  const night = agg(done.filter((x) => x.night));
  const day = agg(done.filter((x) => !x.night));
  const byWd = DAYS.map((name, wd) => ({ name, ...agg(done.filter((x) => x.night && x.wd === wd)) })).filter((x) => x.n >= 2).sort((a, b) => b.perH - a.perH);
  return { night, day, bestNight: byWd[0] || null, total: done.length };
}
