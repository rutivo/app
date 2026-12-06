// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Radar · Rentabilidad (funciones puras, sin pantalla).
//
// Fuente única del dinero: la Caja (S.mov). La gasolina y los servicios cobrados
// ya crean su apunte en la Caja (enlazados con `mid`), así que NUNCA se suman
// S.gas ni S.srv al dinero: se contarían dos veces. S.gas solo aporta litros y
// gasolinera; S.srv solo aporta hora, proveedor y ruta; S.jor aporta horas y km.
// Los importes del taxímetro se leen tal cual: aquí no se cambia ningún precio.
import { addDays, categoryOf, cleanMovements, daysBetween, MONTHS_SHORT, pct, totalsIn, weekdayOf, WEEKDAYS, workedDays } from './graficas.js';
import { hoursOf, isTip } from './jornada.js';
import { kmOf } from './trips.js';
import { r2 } from './utils.js';

export const RANGES = [
  { id: '7d', days: 7, label: '7 días' },
  { id: '30d', days: 30, label: '30 días' },
  { id: '3m', days: 91, label: '3 meses' },
  { id: '12m', days: 365, label: '12 meses' },
];
export const rangeOf = (id) => RANGES.find((r) => r.id === id) || RANGES[1];

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Ingresos y gastos por día en un solo recorrido (rápido con miles de apuntes). */
export function dayTotals(mov) {
  const map = new Map();
  for (const m of mov) {
    const d = map.get(m.f) || { inc: 0, out: 0 };
    if (m.t === 'in') d.inc += m.i; else d.out += m.i;
    map.set(m.f, d);
  }
  return map;
}
const dayOf = (map, d) => map.get(d) || { inc: 0, out: 0 };
const ratio = (a, b) => (b ? r2(a / b) : null);
const inRange = (f, from, to) => f >= from && f <= to;

/** Jornadas válidas (fecha correcta) con sus horas y km (null si faltan datos). */
export function cleanJornadas(jor) {
  const byDay = new Map();
  for (const j of jor || []) {
    if (!j || !DAY_RE.test(String(j.f))) continue;
    const h = hoursOf(j);
    const km = kmOf(j);
    byDay.set(j.f, { f: j.f, h: h && h > 0 && h < 24 ? h : null, km: km && km < 2000 ? km : null });
  }
  return [...byDay.values()];
}

/** Gasolina con litros válidos (solo para consumo y precio por litro, nunca para el dinero). */
export function cleanFuel(gas) {
  return (gas || []).filter((g) => g && DAY_RE.test(String(g.f)) && Number(g.i) > 0)
    .map((g) => ({ f: g.f, i: Number(g.i), l: Number(g.l) > 0 && g.ty !== 'electrica' ? Number(g.l) : null, s: String(g.s || '').trim(), mid: g.mid })); // recargas: kWh, no litros
}

/** Cifras de un periodo [from, to]. */
export function metrics(state, from, to) {
  const mov = cleanMovements(state.mov).filter((m) => inRange(m.f, from, to));
  const t = totalsIn(mov, from, to);
  let fuel = 0;
  for (const m of mov) if (m.t === 'out' && categoryOf(m.c) === 'gasolina') fuel += m.i;
  fuel = r2(fuel);
  const opex = r2(t.out - fuel);
  // Las propinas son ingreso, pero no un servicio (igual que en Mi jornada)
  const services = mov.filter((m) => m.t === 'in' && !isTip(m)).length;
  const tips = r2(mov.filter((m) => m.t === 'in' && isTip(m)).reduce((a, m) => a + m.i, 0));
  const worked = workedDays(mov, from, to);
  const jor = cleanJornadas(state.jor).filter((j) => inRange(j.f, from, to));
  // €/hora y €/km: solo con los días que tienen esas medidas (y su propio limpio)
  const byDay = dayTotals(mov);
  const netOfDay = (d) => { const x = dayOf(byDay, d); return x.inc - x.out; };
  const hDays = jor.filter((j) => j.h);
  const kDays = jor.filter((j) => j.km);
  const hours = r2(hDays.reduce((a, j) => a + j.h, 0));
  const km = r2(kDays.reduce((a, j) => a + j.km, 0));
  const netH = r2(hDays.reduce((a, j) => a + netOfDay(j.f), 0));
  const netK = r2(kDays.reduce((a, j) => a + netOfDay(j.f), 0));
  const incH = r2(hDays.reduce((a, j) => a + dayOf(byDay, j.f).inc, 0));
  const fuelList = cleanFuel(state.gas).filter((g) => inRange(g.f, from, to));
  const liters = r2(fuelList.reduce((a, g) => a + (g.l || 0), 0));
  const workedN = worked.size;
  // Consumo y gasolina por km solo si hay km en la mayoría de los días trabajados del periodo
  const kmCoverage = workedN ? Math.min(1, kDays.length / workedN) : 0;
  const reliableKm = km > 0 && kmCoverage >= 0.6;
  // La gasolina comprada cubre todos los días; los km medidos solo una parte: se escalan
  const kmAll = reliableKm ? km / kmCoverage : 0;
  return {
    from, to,
    inc: t.inc, out: t.out, net: t.net,
    services, tips, fuel, opex,
    perService: services ? r2(t.net / services) : null,
    incPerService: services ? r2(t.inc / services) : null,
    workedDays: workedN,
    hours, hourDays: hDays.length, perHour: ratio(netH, hours), incPerHour: ratio(incH, hours),
    km, kmDays: kDays.length, perKm: ratio(netK, km), kmCoverage: r2(kmCoverage),
    liters, kmEstimated: reliableKm ? r2(kmAll) : null, fuelPerKm: reliableKm ? ratio(fuel, kmAll) : null,
    l100: reliableKm && liters ? r2((liters / kmAll) * 100) : null,
    pricePerLiter: liters ? ratio(r2(fuelList.filter((g) => g.l).reduce((a, g) => a + g.i, 0)), liters) : null,
  };
}

const COMPARE = ['inc', 'out', 'net', 'services', 'perService', 'perHour', 'perKm', 'fuel', 'opex'];

/** Cifras del periodo elegido y comparación con el periodo anterior de la misma duración. */
export function profitability(state, today, rangeId = '30d') {
  const r = rangeOf(rangeId);
  const from = addDays(today, -(r.days - 1));
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(r.days - 1));
  const cur = metrics(state, from, today);
  const prev = metrics(state, prevFrom, prevTo);
  const change = {};
  for (const k of COMPARE) change[k] = cur[k] === null || prev[k] === null ? null : pct(cur[k], prev[k]);
  return { range: r, cur, prev, change, series: series(state, today, r), forecast: forecast(state, today), services: serviceRanking(state, from, today) };
}

/** Evolución para la gráfica: días (7 y 30 días), semanas (3 meses) o meses (12 meses). */
export function series(state, today, r) {
  const mov = cleanMovements(state.mov);
  const out = [];
  const start = addDays(today, -(r.days - 1));
  const byDay = dayTotals(mov);
  const push = (fromRaw, to, label, long) => {
    const from = fromRaw < start ? start : fromRaw; // la gráfica cubre exactamente el periodo elegido
    let inc = 0;
    let exp = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) { const x = dayOf(byDay, d); inc += x.inc; exp += x.out; }
    out.push({ from, to, label, long, inc: r2(inc), out: r2(exp), net: r2(inc - exp) });
  };
  if (r.days <= 31) {
    for (let k = r.days - 1; k >= 0; k--) { const d = addDays(today, -k); push(d, d, String(+d.slice(8)), +d.slice(8) + ' ' + MONTHS_SHORT[+d.slice(5, 7) - 1]); }
  } else if (r.days <= 120) {
    const monday = addDays(today, -weekdayOf(today));
    const weeks = Math.ceil(daysBetween(start, monday) / 7); // las necesarias para cubrir todo el periodo
    for (let k = weeks; k >= 0; k--) { const f = addDays(monday, -7 * k); const to = k ? addDays(f, 6) : today; push(f, to, +f.slice(8) + '/' + +f.slice(5, 7), 'Semana del ' + +f.slice(8) + ' ' + MONTHS_SHORT[+f.slice(5, 7) - 1]); }
  } else {
    const y = +today.slice(0, 4);
    const m = +today.slice(5, 7) - 1;
    for (let k = 11; k >= 0; k--) {
      const d = new Date(y, m - k, 1, 12);
      const from = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);
      const to = k ? last.getFullYear() + '-' + String(last.getMonth() + 1).padStart(2, '0') + '-' + String(last.getDate()).padStart(2, '0') : today;
      push(from, to, MONTHS_SHORT[d.getMonth()], MONTHS_SHORT[d.getMonth()] + ' ' + d.getFullYear());
    }
  }
  return out;
}

/**
 * Previsión del cierre del mes: lo que llevas + lo esperable en los días que
 * quedan, con la media de cada día de la semana en las 8 semanas anteriores
 * (contando también los días sin trabajar). Es una estimación, no un resultado.
 */
export function forecast(state, today) {
  const mov = cleanMovements(state.mov);
  const monthStart = today.slice(0, 8) + '01';
  const y = +today.slice(0, 4);
  const m = +today.slice(5, 7);
  const monthEnd = monthStart.slice(0, 8) + String(new Date(y, m, 0).getDate()).padStart(2, '0');
  const mtd = totalsIn(mov, monthStart, today);
  const histFrom = addDays(today, -56);
  const histTo = addDays(today, -1);
  const firstDay = mov.reduce((a, x) => (x.f < a ? x.f : a), today);
  const histDays = Math.max(0, daysBetween(firstDay > histFrom ? firstDay : histFrom, histTo) + 1);
  const byWd = WEEKDAYS.map(() => ({ inc: [], out: [] }));
  const byDay = dayTotals(mov);
  for (let d = histFrom; d <= histTo; d = addDays(d, 1)) {
    if (d < firstDay) continue;
    const t = dayOf(byDay, d);
    byWd[weekdayOf(d)].inc.push(t.inc);
    byWd[weekdayOf(d)].out.push(t.out);
  }
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  let inc = 0;
  let out = 0;
  let varSum = 0;
  let remaining = 0;
  for (let d = addDays(today, 1); d <= monthEnd; d = addDays(d, 1)) {
    const w = byWd[weekdayOf(d)];
    const nets = w.inc.map((v, i) => v - w.out[i]);
    const mu = avg(nets);
    varSum += nets.length > 1 ? nets.reduce((s, x) => s + (x - mu) ** 2, 0) / (nets.length - 1) : 0;
    inc += avg(w.inc);
    out += avg(w.out);
    remaining++;
  }
  const enough = histDays >= 14;
  const confidence = histDays >= 42 ? 'alta' : histDays >= 21 ? 'media' : 'baja';
  const spread = Math.sqrt(varSum);
  const net = r2(mtd.net + inc - out);
  return {
    month: monthStart.slice(0, 7), soFar: mtd, remainingDays: remaining, historyDays: histDays,
    available: enough,
    inc: enough ? r2(mtd.inc + inc) : null,
    out: enough ? r2(mtd.out + out) : null,
    net: enough ? net : null,
    low: enough ? r2(net - spread) : null,
    high: enough ? r2(net + spread) : null,
    confidence: enough ? confidence : null,
    note: enough ? 'Estimación con la media de cada día de la semana de las últimas 8 semanas. No es un resultado confirmado.'
      : 'Faltan datos: hacen falta al menos 2 semanas de apuntes en la Caja para estimar el cierre del mes.',
  };
}

/**
 * Servicios de Transfer del periodo (los importes son los cobrados, sin tocar),
 * por proveedor y por franja horaria. Solo informativo: no altera ningún precio.
 */
export function serviceRanking(state, from, to) {
  const list = (state.srv || []).filter((s) => s && DAY_RE.test(String(s.f)) && inRange(s.f, from, to) && Number(s.i) > 0);
  const byProv = new Map();
  for (const s of list) {
    const k = String(s.cl || 'Sin proveedor').trim() || 'Sin proveedor';
    const p = byProv.get(k) || { name: k, n: 0, total: 0, pending: 0 };
    p.n++;
    p.total = r2(p.total + Number(s.i));
    if (s.p === 'pendiente') p.pending = r2(p.pending + Number(s.i));
    byProv.set(k, p);
  }
  const providers = [...byProv.values()].map((p) => ({ ...p, avg: r2(p.total / p.n) })).sort((a, b) => b.avg - a.avg);
  const sorted = [...list].sort((a, b) => Number(b.i) - Number(a.i));
  const view = (s) => ({ id: s.id, f: s.f, h: s.h || '', cl: s.cl || '', route: (s.o || '?') + ' → ' + (s.d || '?'), i: Number(s.i), pending: s.p === 'pendiente' });
  return {
    count: list.length,
    best: sorted.slice(0, 3).map(view),
    worst: sorted.length > 3 ? sorted.slice(-3).reverse().map(view) : [],
    providers,
    bands: timeBands(list),
  };
}

export const BANDS = [
  { id: 'madrugada', name: 'Madrugada (0–6 h)', from: 0, to: 6 },
  { id: 'manana', name: 'Mañana (6–12 h)', from: 6, to: 12 },
  { id: 'tarde', name: 'Tarde (12–18 h)', from: 12, to: 18 },
  { id: 'noche', name: 'Noche (18–24 h)', from: 18, to: 24 },
];
/** Servicios e importe por franja horaria (solo servicios con hora). */
export function timeBands(services) {
  return BANDS.map((b) => {
    const ss = services.filter((s) => /^\d{1,2}:\d{2}$/.test(String(s.h || '')) && +s.h.split(':')[0] >= b.from && +s.h.split(':')[0] < b.to);
    const total = r2(ss.reduce((a, s) => a + Number(s.i), 0));
    return { ...b, n: ss.length, total, avg: ss.length ? r2(total / ss.length) : null };
  });
}

/**
 * Auditor de datos: posibles errores que falsearían las cifras. Solo los
 * señala; nunca cambia ni borra nada.
 */
export function dataAudit(state, today) {
  const issues = [];
  const mov = cleanMovements(state.mov);
  const from = addDays(today, -365);
  const keyOf = (m) => m.f + '|' + m.t + '|' + m.i + '|' + String(m.c || '').trim().toLowerCase();
  const groups = new Map();
  for (const m of mov) if (m.f >= from) { const k = keyOf(m); groups.set(k, [...(groups.get(k) || []), m]); }
  // Gastos repetidos (mismo día, importe y concepto) son sospechosos; cobros iguales no
  // (en el taxi es normal cobrar el mismo importe varias veces al día: tarifas fijas).
  const dups = [...groups.values()].filter((g) => g.length > 1 && g[0].t === 'out');
  if (dups.length) {
    issues.push({ id: 'dup', level: 'aviso', area: 'Caja', n: dups.length, text: dups.length + (dups.length === 1 ? ' gasto repetido' : ' gastos repetidos') + ' (mismo día, importe y concepto). Puede ser correcto (dos lavados) o un apunte duplicado que infla tus gastos.', examples: dups.slice(0, 3).map((g) => g[0].f + ' · ' + g[0].i + ' € · ' + (g[0].c || 'sin concepto') + ' ×' + g.length) });
  }
  const movIds = new Set((state.mov || []).map((m) => m && m.id));
  const paidNoCash = (state.srv || []).filter((s) => s && s.p && s.p !== 'pendiente' && Number(s.i) > 0 && (!s.mid || !movIds.has(s.mid)));
  if (paidNoCash.length) issues.push({ id: 'srvcaja', level: 'aviso', area: 'Transfer', n: paidNoCash.length, text: paidNoCash.length + ' servicio(s) marcados como cobrados sin su ingreso en la Caja: ese dinero no cuenta en el Radar.' });
  const fuelNoCash = (state.gas || []).filter((g) => g && Number(g.i) > 0 && (!g.mid || !movIds.has(g.mid)));
  if (fuelNoCash.length) issues.push({ id: 'gascaja', level: 'aviso', area: 'Combustible', n: fuelNoCash.length, text: fuelNoCash.length + ' repostaje(s) sin su gasto en la Caja: ese gasto no cuenta en el Radar.' });
  const noLiters = (state.gas || []).filter((g) => g && g.f >= from && g.ty !== 'electrica' && Number(g.i) > 0 && !(Number(g.l) > 0)).length;
  if (noLiters) issues.push({ id: 'litros', level: 'info', area: 'Combustible', n: noLiters, text: noLiters + ' repostaje(s) sin litros: no se puede calcular el consumo con ellos.' });
  const badJor = (state.jor || []).filter((j) => j && j.f >= from && j.f < today && ((j.ki !== undefined && j.ki !== '' && j.kf !== undefined && j.kf !== '' && !(+j.kf > +j.ki)) || (j.hi && !j.hf))).length;
  if (badJor) issues.push({ id: 'jornada', level: 'info', area: 'Jornada', n: badJor, text: badJor + ' jornada(s) incompletas (sin hora de fin o km al terminar menores que al empezar).' });
  const worked = workedDays(mov, addDays(today, -89), today).size;
  const jorDays = cleanJornadas(state.jor).filter((j) => j.f >= addDays(today, -89) && (j.h || j.km)).length;
  if (worked >= 5 && jorDays / worked < 0.5) issues.push({ id: 'sinjornada', level: 'info', area: 'Jornada', n: worked - jorDays, text: 'Solo ' + jorDays + ' de ' + worked + ' días trabajados (90 días) tienen horas o km en Jornada: €/hora y €/km son poco fiables.' });
  return issues;
}
