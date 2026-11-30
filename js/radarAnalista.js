// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Radar · Analista inteligente (funciones puras, sin pantalla, sin IA de pago).
//
// Un «enjambre» de especialistas deterministas: cada uno mira SOLO los datos que
// necesita y devuelve hallazgos con qué detectó, en qué datos se basa, cuánto
// podría suponer (estimación, nunca beneficio confirmado), qué hacer y con qué
// confianza. El coordinador quita duplicados y contradicciones, baja la confianza
// si el auditor ve datos dudosos y aplica lo aprendido. Nunca se recomienda
// cambiar precios: el taxímetro es intocable.
import { addDays, categoryOf, CATEGORIES, cleanMovements, productivity, weekdayOf, WEEKDAYS } from './graficas.js';
import { cleanFuel, cleanJornadas, dataAudit, dayTotals, metrics, serviceRanking } from './radar.js';
import { r2 } from './utils.js';
import { dayKind, dayTypeStats, KIND_NAME, upcoming } from './calendario.js';
import { bestHours } from './zonas.js';

const MONTH = 30.44; // días por mes de media
const CONF = { alta: 3, media: 2, baja: 1 };
const eurTxt = (v) => (Math.round(v * 100) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

const rec = (o) => ({ impact: null, confidence: 'media', evidence: [], ...o });
/** Identificador estable de un nombre: sin acentos y con una pequeña huella para que no choquen. */
export function slugId(name) {
  const s = String(name);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) + '-' + h.toString(36).slice(0, 4);
}

// ---------- especialistas ----------
/** Analista financiero: evolución del limpio y servicios/proveedores de poca media. */
export function financialAgent(state, today) {
  const out = [];
  const cur = metrics(state, addDays(today, -29), today);
  const prev = metrics(state, addDays(today, -59), addDays(today, -30));
  if (cur.services >= 5 && prev.services >= 5 && prev.net > 0) {
    const ch = Math.round(((cur.net - prev.net) / prev.net) * 100);
    if (ch <= -15) {
      out.push(rec({
        id: 'fin-caida', agent: 'financiero', topic: 'limpio', title: 'Tu beneficio ha bajado un ' + Math.abs(ch) + ' %',
        detected: 'Los últimos 30 días dejan menos limpio que los 30 anteriores.',
        evidence: ['Últimos 30 días: ' + eurTxt(cur.net) + ' limpio (' + cur.services + ' cobros, gastos ' + eurTxt(cur.out) + ')', '30 días anteriores: ' + eurTxt(prev.net) + ' (' + prev.services + ' cobros, gastos ' + eurTxt(prev.out) + ')'],
        action: cur.out > prev.out * 1.15 ? 'Los gastos han subido: revisa el apartado de gastos del Analista.' : 'Los ingresos han bajado: revisa qué días y franjas rinden menos y concentra ahí tus horas.',
        confidence: cur.services >= 20 ? 'alta' : 'media', metric: { key: 'net30', better: 'higher', value: cur.net },
      }));
    } else if (ch >= 15) {
      out.push(rec({ id: 'fin-subida', agent: 'financiero', topic: 'limpio', kind: 'logro', title: 'Tu beneficio ha subido un ' + ch + ' %', detected: 'Los últimos 30 días dejan más limpio que los 30 anteriores.', evidence: ['Últimos 30 días: ' + eurTxt(cur.net), '30 días anteriores: ' + eurTxt(prev.net)], action: 'Mantén lo que estás haciendo: el Radar seguirá comprobándolo.', confidence: 'media' }));
    }
  }
  const sr = serviceRanking(state, addDays(today, -89), today);
  const prov = sr.providers.filter((p) => p.n >= 3);
  if (prov.length >= 2) {
    const overall = r2(prov.reduce((a, p) => a + p.total, 0) / prov.reduce((a, p) => a + p.n, 0));
    const low = prov.filter((p) => p.avg < overall * 0.75);
    const best = prov[0];
    for (const p of low.slice(0, 2)) {
      out.push(rec({
        id: 'fin-prov-' + slugId(p.name), agent: 'financiero', topic: 'proveedores',
        title: p.name + ': servicios de menor importe medio',
        detected: 'En 90 días, sus servicios dejan de media ' + eurTxt(p.avg) + ', por debajo de tu media de ' + eurTxt(overall) + '.',
        evidence: [p.n + ' servicios de ' + p.name + ' · ' + eurTxt(p.total) + ' en total', 'Media de todos tus proveedores: ' + eurTxt(overall) + ' · mejor: ' + best.name + ' (' + eurTxt(best.avg) + ')'],
        impact: null,
        action: 'Cuando tengas que elegir entre dos encargos a la misma hora, prioriza los proveedores con mejor media. (Los precios no se tocan: es solo a quién dar prioridad.)',
        confidence: p.n >= 8 ? 'media' : 'baja',
      }));
    }
    const owed = prov.filter((p) => p.pending > 0).sort((a, b) => b.pending - a.pending)[0];
    if (owed && owed.pending >= 50) out.push(rec({ id: 'fin-cobro-' + slugId(owed.name), agent: 'financiero', topic: 'cobros', title: owed.name + ' te debe ' + eurTxt(owed.pending), detected: 'Servicios de los últimos 90 días pendientes de cobro.', evidence: ['Pendiente con ' + owed.name + ': ' + eurTxt(owed.pending)], impact: { eur: owed.pending, kind: 'cobro', once: true }, action: 'Reclama el cobro: es dinero ya trabajado que aún no está en tu Caja.', confidence: 'alta' }));
  }
  return out;
}

/** Analista de combustible: consumo anómalo y gasolineras más caras de lo habitual. */
export function fuelAgent(state, today) {
  const out = [];
  const from = addDays(today, -179);
  const fuel = cleanFuel(state.gas).filter((g) => g.f >= from && g.l);
  if (fuel.length < 3) {
    return [rec({ id: 'gas-datos', agent: 'combustible', topic: 'datos', kind: 'falta', title: 'Faltan datos de combustible', detected: 'Hay ' + fuel.length + ' repostajes con litros en 6 meses.', evidence: ['Se necesitan al menos 3 repostajes con litros (en Gasolina) para analizar precio y consumo.'], action: 'Apunta los litros en cada repostaje.', confidence: 'alta' })];
  }
  // Precio por litro por gasolinera (con al menos 2 repostajes)
  const st = new Map();
  for (const g of fuel) { const k = g.s || 'Sin nombre'; const x = st.get(k) || { name: k, n: 0, eur: 0, l: 0 }; x.n++; x.eur += g.i; x.l += g.l; st.set(k, x); }
  const stations = [...st.values()].filter((x) => x.n >= 2).map((x) => ({ ...x, ppl: r2(x.eur / x.l) }));
  const totalL = fuel.reduce((a, g) => a + g.l, 0);
  const avgPpl = r2(fuel.reduce((a, g) => a + g.i, 0) / totalL);
  const months = Math.max(1, Math.min(6, (fuel.length ? (new Date(today) - new Date(fuel.reduce((a, g) => (g.f < a ? g.f : a), today))) / 864e5 : 0) / MONTH));
  if (stations.length >= 2) {
    const cheap = stations.reduce((a, b) => (b.ppl < a.ppl ? b : a));
    const litersMonth = totalL / months;
    const saving = r2((avgPpl - cheap.ppl) * litersMonth);
    if (saving >= 3) {
      out.push(rec({
        id: 'gas-gasolinera', agent: 'combustible', topic: 'gasolina', title: 'Repostar en ' + cheap.name + ' te saldría más barato',
        detected: 'Pagas de media ' + avgPpl.toFixed(3) + ' €/l; en ' + cheap.name + ' has pagado ' + cheap.ppl.toFixed(3) + ' €/l.',
        evidence: stations.sort((a, b) => a.ppl - b.ppl).slice(0, 4).map((x) => x.name + ': ' + x.ppl.toFixed(3) + ' €/l (' + x.n + ' repostajes)').concat(['Consumes unos ' + Math.round(litersMonth) + ' l al mes']),
        impact: { eur: saving, kind: 'ahorro' },
        action: 'Cuando te pille de camino, reposta en ' + cheap.name + '. Los precios cambian: el Radar lo vuelve a comprobar con tus próximos tickets.',
        confidence: cheap.n >= 4 ? 'media' : 'baja', metric: { key: 'ppl', better: 'lower', value: avgPpl },
      }));
    }
  }
  // Consumo L/100 km por mes (solo meses con km en casi todos los días trabajados)
  const rows = [];
  for (let k = 5; k >= 0; k--) {
    const d = new Date(+today.slice(0, 4), +today.slice(5, 7) - 1 - k, 1, 12);
    const f = d.toISOString().slice(0, 7) + '-01';
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12).toISOString().slice(0, 10);
    const m = metrics(state, f, last < today ? last : today);
    if (m.l100) rows.push({ month: f.slice(0, 7), l100: m.l100, km: m.km });
  }
  if (rows.length >= 3) {
    const sorted = rows.map((r) => r.l100).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const last = rows[rows.length - 1];
    if (last.l100 > median * 1.15) {
      out.push(rec({
        id: 'gas-consumo', agent: 'combustible', topic: 'consumo', title: 'Consumo más alto de lo normal: ' + last.l100 + ' l/100 km',
        detected: 'En ' + last.month + ' el coche ha gastado más que tu consumo habitual (' + median + ' l/100 km).',
        evidence: rows.map((r) => r.month + ': ' + r.l100 + ' l/100 km (' + Math.round(r.km) + ' km)'),
        impact: { eur: r2(((last.l100 - median) / 100) * last.km * avgPpl), kind: 'ahorro' },
        action: 'Revisa la presión de los neumáticos, el filtro de aire y si has tenido más atascos o trayectos cortos. Si sigue alto, pásalo por el taller.',
        confidence: rows.length >= 5 ? 'media' : 'baja', metric: { key: 'l100', better: 'lower', value: last.l100 },
      }));
    }
  } else {
    out.push(rec({ id: 'gas-consumo-datos', agent: 'combustible', topic: 'datos', kind: 'falta', title: 'No se puede medir tu consumo todavía', detected: 'Hacen falta al menos 3 meses con km de Jornada en la mayoría de los días trabajados.', evidence: ['Meses con datos suficientes: ' + rows.length], action: 'Apunta los km al empezar y al terminar en Jornada.', confidence: 'alta' }));
  }
  return out;
}

/** Analista de productividad: €/hora por día de la semana, horas poco productivas y franjas. */
export function productivityAgent(state, today) {
  const out = [];
  const from = addDays(today, -89);
  const mov = cleanMovements(state.mov);
  const jor = cleanJornadas(state.jor).filter((j) => j.f >= from && j.h);
  if (jor.length < 8) {
    out.push(rec({ id: 'prod-datos', agent: 'productividad', topic: 'datos', kind: 'falta', title: 'Faltan horas para medir tu productividad', detected: 'Solo ' + jor.length + ' jornadas con horas en 90 días.', evidence: ['Se necesitan al menos 8 jornadas con hora de inicio y fin.'], action: 'Usa «Empezar jornada» y «Terminar jornada» cada día.', confidence: 'alta' }));
  } else {
    const byDay = dayTotals(mov);
    const days = jor.map((j) => { const t = byDay.get(j.f) || { inc: 0, out: 0 }; const net = r2(t.inc - t.out); return { f: j.f, h: j.h, net, ph: r2(net / j.h) }; });
    const sorted = days.map((d) => d.ph).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const weak = days.filter((d) => d.ph < median * 0.5 && d.h >= 3);
    if (weak.length >= 3 && median > 0) {
      const lostHours = r2(weak.reduce((a, d) => a + d.h, 0));
      out.push(rec({
        id: 'prod-tiempo', agent: 'productividad', topic: 'horas', title: weak.length + ' jornadas con muy poco rendimiento por hora',
        detected: 'En ' + weak.length + ' días ganaste menos de la mitad de tu media por hora (' + eurTxt(median) + '/h).',
        evidence: weak.slice(-4).map((d) => d.f + ': ' + d.h + ' h · ' + eurTxt(d.net) + ' limpio (' + eurTxt(d.ph) + '/h)').concat(['Horas en esos días: ' + lostHours + ' h']),
        impact: null,
        action: 'Mira qué tienen en común esos días (día de la semana, zona, horario). Si se repite, recorta esas horas o cámbialas por tus mejores franjas.',
        confidence: weak.length >= 6 ? 'media' : 'baja', metric: { key: 'perHour', better: 'higher', value: median },
      }));
    }
    const byWd = WEEKDAYS.map((name) => ({ name, h: 0, net: 0, n: 0 }));
    for (const d of days) { const w = byWd[weekdayOf(d.f)]; w.h += d.h; w.net += d.net; w.n++; }
    const wd = byWd.filter((w) => w.n >= 2 && w.h > 0).map((w) => ({ ...w, ph: r2(w.net / w.h) }));
    if (wd.length >= 3) {
      const best = wd.reduce((a, b) => (b.ph > a.ph ? b : a));
      const worst = wd.reduce((a, b) => (b.ph < a.ph ? b : a));
      if (best.ph > worst.ph * 1.3 && worst.ph >= 0) {
        const avgH = r2(worst.h / worst.n);
        out.push(rec({
          id: 'prod-dias', agent: 'productividad', topic: 'organizacion', title: 'Rindes más por hora los ' + best.name.toLowerCase() + ' que los ' + worst.name.toLowerCase(),
          detected: best.name + ': ' + eurTxt(best.ph) + '/h · ' + worst.name + ': ' + eurTxt(worst.ph) + '/h (90 días).',
          evidence: wd.sort((a, b) => b.ph - a.ph).map((w) => w.name + ': ' + eurTxt(w.ph) + '/h en ' + w.n + ' jornadas'),
          impact: { eur: r2((best.ph - worst.ph) * avgH * 4.3 * 0.5), kind: 'mejora', note: 'Si movieras la mitad de las horas de ' + worst.name.toLowerCase() + ' a ' + best.name.toLowerCase() + ' y ese día siguiera rindiendo igual.' },
          action: 'Si puedes organizarte, recorta horas los ' + worst.name.toLowerCase() + ' (o haz ese día el taller y los papeleos) y dedícalas a los ' + best.name.toLowerCase() + '. Pruébalo un mes: el Radar comprobará si tu €/hora mejora.',
          confidence: Math.min(best.n, worst.n) >= 5 ? 'media' : 'baja', metric: { key: 'perHour', better: 'higher', value: median },
        }));
      }
    }
  }
  const bands = serviceRanking(state, from, today).bands.filter((b) => b.n >= 3);
  if (bands.length >= 2) {
    const best = bands.reduce((a, b) => (b.avg > a.avg ? b : a));
    const worst = bands.reduce((a, b) => (b.avg < a.avg ? b : a));
    if (best.avg > worst.avg * 1.25) out.push(rec({ id: 'prod-franjas', agent: 'productividad', topic: 'franjas', title: 'Los servicios de ' + best.name.split(' (')[0].toLowerCase() + ' dejan más', detected: 'Importe medio por servicio de Transfer por franja horaria (90 días).', evidence: bands.map((b) => b.name + ': ' + b.n + ' servicios, media ' + eurTxt(b.avg)), action: 'Cuando aceptes encargos de Transfer, da prioridad a la franja de ' + best.name.toLowerCase() + '.', confidence: Math.min(best.n, worst.n) >= 8 ? 'media' : 'baja' }));
  }
  return out;
}

/** Analista de gastos: categorías que suben. */
export function expenseAgent(state, today) {
  const out = [];
  const mov = cleanMovements(state.mov).filter((m) => m.t === 'out');
  const recentFrom = addDays(today, -29);
  const baseFrom = addDays(today, -119);
  const baseTo = addDays(today, -30);
  if (!mov.some((m) => m.f <= baseTo && m.f >= baseFrom)) return out;
  for (const c of CATEGORIES) {
    if (c.id === 'gasolina') continue; // lo estudia el analista de combustible
    const items = mov.filter((m) => categoryOf(m.c) === c.id);
    const recent = r2(items.filter((m) => m.f >= recentFrom).reduce((a, m) => a + m.i, 0));
    const base = r2(items.filter((m) => m.f >= baseFrom && m.f <= baseTo).reduce((a, m) => a + m.i, 0) / 3);
    if (recent >= 20 && recent > base * 1.4 && recent - base >= 15) {
      out.push(rec({
        id: 'gasto-' + c.id, agent: 'gastos', topic: 'gasto-' + c.id, title: c.name + ': gasto en aumento',
        detected: 'Últimos 30 días: ' + eurTxt(recent) + ' · media mensual de los 3 meses anteriores: ' + eurTxt(base) + '.',
        evidence: items.filter((m) => m.f >= recentFrom).slice(-5).map((m) => m.f + ' · ' + eurTxt(m.i) + ' · ' + (m.c || 'sin concepto')),
        impact: { eur: r2(recent - base), kind: 'ahorro', note: 'Lo que estás gastando por encima de tu media. Puede ser un gasto puntual (una avería) y no repetirse.' },
        action: c.id === 'mantenimiento' ? 'Comprueba si es una avería puntual o algo que se repite; pide presupuesto en otro taller para lo que no sea urgente.' : 'Revisa estos gastos: si alguno se repite cada mes, busca una alternativa más barata.',
        confidence: base > 0 ? 'media' : 'baja', metric: { key: 'cat-' + c.id, better: 'lower', value: recent },
      }));
    }
  }
  return out;
}

/** Analista de patrones: mejores y peores días y evolución personal (3 meses frente a 3 meses). */
export function patternAgent(state, today) {
  const out = [];
  const p = productivity(state.mov, today, 90);
  if (p.workedDays >= 15 && p.best && p.worst && p.best.avg > p.worst.avg * 1.3) {
    out.push(rec({ id: 'pat-dias', agent: 'patrones', topic: 'organizacion', title: 'Tus mejores días: ' + p.best.name.toLowerCase() + ' · los peores: ' + p.worst.name.toLowerCase(), detected: 'Limpio medio por día trabajado en 90 días.', evidence: p.list.filter((w) => w.worked).map((w) => w.name + ': ' + eurTxt(w.avg) + ' de media (' + w.worked + ' días)'), action: 'Organiza tu semana alrededor de tus mejores días y usa los peores para descansar, el taller o los papeleos.', confidence: p.workedDays >= 40 ? 'media' : 'baja' }));
  }
  const a = metrics(state, addDays(today, -89), today);
  const b = metrics(state, addDays(today, -179), addDays(today, -90));
  if (a.workedDays >= 15 && b.workedDays >= 15) {
    const perDayA = r2(a.net / a.workedDays);
    const perDayB = r2(b.net / b.workedDays);
    const ch = perDayB ? Math.round(((perDayA - perDayB) / Math.abs(perDayB)) * 100) : null;
    if (ch !== null && Math.abs(ch) >= 10) out.push(rec({ id: 'pat-evolucion', agent: 'patrones', topic: 'evolucion', kind: ch > 0 ? 'logro' : undefined, title: 'Tu limpio por día trabajado ' + (ch > 0 ? 'ha mejorado un ' : 'ha bajado un ') + Math.abs(ch) + ' %', detected: 'Últimos 3 meses frente a los 3 anteriores.', evidence: ['Últimos 3 meses: ' + eurTxt(perDayA) + ' por día (' + a.workedDays + ' días)', '3 meses anteriores: ' + eurTxt(perDayB) + ' por día (' + b.workedDays + ' días)'], action: ch > 0 ? 'Vas por buen camino.' : 'Mira el Analista de gastos y el de productividad para ver de dónde viene la bajada.', confidence: 'media', metric: { key: 'perDay', better: 'higher', value: perDayA } }));
  }
  return out;
}

/** Auditor de datos: lo que puede falsear los cálculos (no cambia nada). */
export function auditorAgent(state, today) {
  return dataAudit(state, today).filter((i) => i.level === 'aviso').map((i) => rec({
    id: 'dato-' + i.id, agent: 'auditor', topic: 'datos', kind: 'datos', title: 'Revisa tus datos: ' + i.area,
    detected: i.text, evidence: i.examples || [], action: 'Compruébalo en ' + i.area + '. El Radar no cambia ni borra nada por su cuenta.', confidence: 'alta',
  }));
}

/**
 * Analista de jornada: ¿trabajas demasiado para lo que sacas? Compara el limpio por hora de las
 * jornadas largas (10 h o más) con el de las normales (90 días, días con horas en Jornada).
 */
export function workloadAgent(state, today) {
  const from = addDays(today, -89);
  const byDay = dayTotals(cleanMovements(state.mov));
  const days = cleanJornadas(state.jor).filter((j) => j.f >= from && j.f <= today && j.h && j.h >= 3).map((j) => { const t = byDay.get(j.f) || { inc: 0, out: 0 }; return { f: j.f, h: j.h, net: t.inc - t.out }; }).filter((d) => d.net > 0);
  const long = days.filter((d) => d.h >= 10);
  const normal = days.filter((d) => d.h < 10);
  if (long.length < 4 || normal.length < 4) return [];
  const ph = (list) => r2(list.reduce((a, d) => a + d.net, 0) / list.reduce((a, d) => a + d.h, 0));
  const pl = ph(long);
  const pn = ph(normal);
  if (!(pn > 0) || pl >= pn * 0.85) return [];
  const extra = r2(long.reduce((a, d) => a + d.h - 9, 0) / long.length);
  return [rec({
    id: 'jor-larga', agent: 'jornada', topic: 'horas', title: 'Tus jornadas largas rinden menos por hora',
    detected: 'Jornadas de 10 h o más: ' + eurTxt(pl) + '/h limpio; jornadas normales: ' + eurTxt(pn) + '/h (' + Math.round((1 - pl / pn) * 100) + ' % menos).',
    evidence: [long.length + ' jornadas largas y ' + normal.length + ' normales con horas y cobros (90 días).', 'Las largas duran de media ' + r2(9 + extra) + ' h.'],
    action: 'Las últimas horas de las jornadas largas te dejan poco. Prueba a terminar antes o a mover esas horas a tu mejor franja.',
    confidence: Math.min(long.length, normal.length) >= 8 ? 'media' : 'baja', metric: { key: 'perHour', better: 'higher', value: pn },
  })];
}

/** Analista de franjas: tu mejor franja horaria con cobros que guardan la hora (desde que activas Zonas). */
export function hoursAgent(state, today) {
  const from = addDays(today, -89);
  const bh = bestHours({ mov: (state.mov || []).filter((m) => m && m.f >= from && m.f <= today) });
  const ok = bh.filter((b) => b.days >= 5);
  if (ok.length < 3) return [];
  const best = ok[0];
  const mid = ok[Math.floor(ok.length / 2)];
  if (!(best.perDay > mid.perDay * 1.2)) return [];
  return [rec({
    id: 'franja-' + best.label.slice(0, 2), agent: 'franjas', topic: 'franjas', title: 'Tu mejor franja histórica es de ' + best.label,
    detected: 'En esa franja ingresas de media ' + eurTxt(best.perDay) + ' por día trabajado (' + best.days + ' días).',
    evidence: ok.slice(0, 4).map((b) => b.label + ': ' + eurTxt(b.perDay) + '/día en ' + b.days + ' días'),
    action: 'Procura estar trabajando de ' + best.label + '. Si tienes que recortar horas, que no sean esas.',
    confidence: best.days >= 12 ? 'media' : 'baja',
  })];
}

/** Analista de calendario: laborables, fines de semana y festivos con tus datos, y el próximo festivo. */
export function calendarAgent(state, today) {
  const st = dayTypeStats(state, today, 365);
  const lab = st.laborable;
  const out = [];
  for (const k of ['finde', 'festivo']) {
    const x = st[k];
    if (x.days < (k === 'festivo' ? 2 : 6) || lab.days < 10 || !(lab.avgInc > 0)) continue;
    const diff = (x.avgInc - lab.avgInc) / lab.avgInc;
    if (Math.abs(diff) < 0.15) continue;
    out.push(rec({
      id: 'cal-' + k, agent: 'calendario', topic: 'dias', title: KIND_NAME[k] + ': ingresas un ' + Math.round(Math.abs(diff) * 100) + ' % ' + (diff > 0 ? 'más' : 'menos') + ' que en laborables',
      detected: KIND_NAME[k] + ' ' + eurTxt(x.avgInc) + ' por día trabajado (' + x.days + ' días); laborables ' + eurTxt(lab.avgInc) + ' (' + lab.days + ' días). Último año.',
      evidence: [KIND_NAME[k] + ': limpio medio ' + eurTxt(x.avgNet) + '/día', 'Laborables: limpio medio ' + eurTxt(lab.avgNet) + '/día'],
      action: diff > 0 ? 'Cuando puedas elegir, trabaja esos días y descansa un laborable flojo.' : 'Si necesitas descansar, esos días son los que menos te cuestan.',
      confidence: x.days >= (k === 'festivo' ? 5 : 15) ? 'media' : 'baja',
    }));
  }
  const next = upcoming(today, 7).find((u) => u.scope !== 'periodo' && dayKind(u.f) === 'festivo');
  if (next && st.festivo.days >= 2 && lab.avgInc > 0) {
    out.push(rec({
      id: 'cal-prox-' + next.f, agent: 'calendario', topic: 'dias', kind: 'aviso', title: 'Festivo ' + (next.in === 0 ? 'hoy' : next.in === 1 ? 'mañana' : 'el ' + next.f.slice(8) + '/' + next.f.slice(5, 7)) + ': ' + next.name,
      detected: 'Tus festivos dejan de media ' + eurTxt(st.festivo.avgInc) + ' por día trabajado (' + st.festivo.days + ' días), frente a ' + eurTxt(lab.avgInc) + ' en laborables.',
      evidence: ['Calendario oficial (' + next.scope + '). Los traslados de festivos en domingo no se incluyen.'],
      action: st.festivo.avgInc > lab.avgInc ? 'Si puedes, trabájalo.' : 'Suele ser flojo para ti: buen día para descansar.',
      confidence: st.festivo.days >= 5 ? 'media' : 'baja',
    }));
  }
  return out;
}

export const AGENTS = [
  { id: 'financiero', name: 'Analista financiero', fn: financialAgent, needs: 'Caja y servicios' },
  { id: 'combustible', name: 'Analista de combustible', fn: fuelAgent, needs: 'Gasolina (litros) y Jornada (km)' },
  { id: 'productividad', name: 'Analista de productividad', fn: productivityAgent, needs: 'Jornada (horas) y Caja' },
  { id: 'gastos', name: 'Analista de gastos', fn: expenseAgent, needs: 'Gastos de la Caja' },
  { id: 'patrones', name: 'Analista de patrones', fn: patternAgent, needs: 'Caja' },
  { id: 'jornada', name: 'Analista de jornada', fn: workloadAgent, needs: 'Jornada (horas) y Caja' },
  { id: 'franjas', name: 'Analista de franjas', fn: hoursAgent, needs: 'Cobros con hora (Zonas activado)' },
  { id: 'calendario', name: 'Analista de calendario', fn: calendarAgent, needs: 'Caja y calendario de festivos' },
  { id: 'auditor', name: 'Auditor de datos', fn: auditorAgent, needs: 'Todos los módulos' },
];

// ---------- aprendizaje ----------
const LEARN_DAYS = 28; // tiempo para comprobar si una recomendación aplicada ha funcionado
export const emptyLearning = () => ({ v: 1, on: true, r: {} });
/** Estado del aprendizaje (guardado en la configuración de la propia cuenta: nunca se mezcla con otros usuarios). */
export const learningOf = (cfg) => (cfg && cfg.radar && typeof cfg.radar === 'object' && cfg.radar.r ? cfg.radar : emptyLearning());

/** Valor actual de la métrica que mide una recomendación. */
export function metricValue(state, today, key) {
  const m30 = () => metrics(state, addDays(today, -29), today);
  if (key === 'net30') return m30().net;
  if (key === 'perHour') return m30().perHour;
  if (key === 'ppl') return metrics(state, addDays(today, -59), today).pricePerLiter;
  if (key === 'l100') return metrics(state, addDays(today, -29), today).l100;
  if (key === 'perDay') { const m = metrics(state, addDays(today, -89), today); return m.workedDays ? r2(m.net / m.workedDays) : null; }
  if (key && key.startsWith('cat-')) { const id = key.slice(4); return r2(cleanMovements(state.mov).filter((m) => m.t === 'out' && m.f >= addDays(today, -29) && categoryOf(m.c) === id).reduce((a, m) => a + m.i, 0)); }
  return null;
}

/**
 * Marca del usuario sobre una recomendación: 'aplico' (la va a probar),
 * 'descartar' (no le sirve) o 'util'. Devuelve el aprendizaje nuevo (copia).
 */
export function markRecommendation(learn, recommendation, action, today, value) {
  const L = JSON.parse(JSON.stringify(learn || emptyLearning()));
  const cur = L.r[recommendation.id] || {};
  if (action === 'aplico') L.r[recommendation.id] = { ...cur, st: 'aplico', d: today, k: recommendation.metric ? recommendation.metric.key : null, b: value ?? null, bt: recommendation.metric ? recommendation.metric.better : null };
  else if (action === 'descartar') L.r[recommendation.id] = { ...cur, st: 'descartada', d: today };
  else if (action === 'util') L.r[recommendation.id] = { ...cur, u: 1 };
  else if (action === 'olvidar') delete L.r[recommendation.id];
  return pruneLearning(L, today);
}

/**
 * Comprueba las recomendaciones aplicadas hace ≥ 28 días: compara la métrica de
 * entonces con la de ahora. Devuelve {learn, changed}.
 */
export function evaluateLearning(learn, state, today) {
  const L = JSON.parse(JSON.stringify(learn || emptyLearning()));
  let changed = false;
  for (const [id, x] of Object.entries(L.r)) {
    if (x.st !== 'aplico' || !x.k || x.b === null || x.b === undefined) continue;
    if ((new Date(today) - new Date(x.d)) / 864e5 < LEARN_DAYS) continue;
    const now = metricValue(state, today, x.k);
    if (now === null || now === undefined) continue;
    const delta = x.bt === 'lower' ? x.b - now : now - x.b;
    const rel = x.b ? delta / Math.abs(x.b) : delta > 0 ? 1 : 0;
    L.r[id] = { ...x, st: rel > 0.03 ? 'funciono' : 'no-funciono', a: now, e: today };
    changed = true;
  }
  const pruned = pruneLearning(L, today);
  if (Object.keys(pruned.r).length !== Object.keys(L.r).length) changed = true;
  return { learn: pruned, changed };
}

const daysSince = (today, d) => (d ? (new Date(today) - new Date(d)) / 864e5 : Infinity);
export const LEARN_MAX = 50;
/** Limpia lo caducado (descartadas > 60 días, no funcionó > 90 días) y deja como mucho 50, los más recientes. */
export function pruneLearning(learn, today) {
  const L = { ...learn, r: { ...learn.r } };
  for (const [id, x] of Object.entries(L.r)) {
    if ((x.st === 'descartada' && daysSince(today, x.d) >= 60) || (x.st === 'no-funciono' && daysSince(today, x.e) >= 90)) delete L.r[id];
  }
  const ids = Object.keys(L.r).sort((a, b) => String(L.r[b].e || L.r[b].d || '').localeCompare(String(L.r[a].e || L.r[a].d || '')));
  for (const id of ids.slice(LEARN_MAX)) delete L.r[id];
  return L;
}

// ---------- coordinador ----------
/**
 * Reúne a los especialistas, quita duplicados y contradicciones, ajusta la
 * confianza según el auditor y lo aprendido, y ordena por utilidad.
 * Cada especialista recibe solo el estado que necesita (sin datos de otros usuarios).
 */
export function coordinate(state, today, learnIn = emptyLearning()) {
  const learn = learnIn && learnIn.r ? learnIn : emptyLearning();
  const audit = dataAudit(state, today);
  const raw = [];
  const ran = [];
  for (const a of AGENTS) {
    const part = a.id === 'combustible' ? { gas: state.gas, mov: state.mov, jor: state.jor }
      : a.id === 'gastos' || a.id === 'patrones' ? { mov: state.mov, jor: state.jor }
        : a.id === 'productividad' ? { mov: state.mov, jor: state.jor, srv: state.srv }
          : state;
    const found = a.fn(part, today);
    ran.push({ id: a.id, name: a.name, needs: a.needs, found: found.length });
    for (const f of found) raw.push(f);
  }
  // Duplicados: mismo id → el primero
  const seen = new Set();
  let list = raw.filter((r) => (seen.has(r.id) ? false : seen.add(r.id)));
  // Contradicciones: dos consejos del mismo tema de organización → se queda el de más confianza y datos
  const discarded = [];
  const byTopic = new Map();
  for (const r of list) if (r.topic === 'organizacion') byTopic.set(r.topic, [...(byTopic.get(r.topic) || []), r]);
  for (const group of byTopic.values()) {
    if (group.length < 2) continue;
    const keep = group.reduce((a, b) => (CONF[b.confidence] * 10 + b.evidence.length > CONF[a.confidence] * 10 + a.evidence.length ? b : a));
    for (const r of group) if (r !== keep && conflicts(keep, r)) { discarded.push({ id: r.id, title: r.title, why: 'Contradice a «' + keep.title + '», que tiene más datos.' }); }
  }
  list = list.filter((r) => !discarded.some((d) => d.id === r.id));
  // Datos dudosos: baja un nivel la confianza de lo que depende del dinero de la Caja
  const shaky = audit.some((i) => i.level === 'aviso');
  if (shaky) list = list.map((r) => (r.agent !== 'auditor' && r.confidence !== 'baja' && r.kind !== 'falta' ? { ...r, confidence: r.confidence === 'alta' ? 'media' : 'baja', note: 'Confianza rebajada: el auditor ha visto datos que revisar.' } : r));
  // Aprendizaje: descartadas (60 días) y las que no funcionaron (90 días) no se repiten
  const hidden = [];
  if (learn.on !== false) {
    list = list.filter((r) => {
      const x = learn.r[r.id];
      if (!x) return true;
      if (x.st === 'descartada' && daysSince(today, x.d) < 60) { hidden.push({ id: r.id, title: r.title, why: 'La descartaste' }); return false; }
      if (x.st === 'no-funciono' && daysSince(today, x.e) < 90) { hidden.push({ id: r.id, title: r.title, why: 'La probaste y no mejoró' }); return false; }
      return true;
    }).map((r) => ({ ...r, status: learn.r[r.id] ? learn.r[r.id].st : null }));
  }
  const score = (r) => (r.kind === 'datos' ? 1e6 : 0) + (r.kind === 'falta' ? -1e6 : 0) + (r.kind === 'logro' ? -5e5 : 0) + CONF[r.confidence] * 100 + (r.impact && r.impact.eur ? Math.min(r.impact.eur, 500) : 0);
  list.sort((a, b) => score(b) - score(a));
  const results = Object.entries(learn.r).filter(([, x]) => x.st === 'funciono' || x.st === 'no-funciono').map(([id, x]) => ({ id, ...x }));
  return { recommendations: list, discarded, hidden, agents: ran, audit, results, learningOn: learn.on !== false };
}

/** Dos consejos de organización se contradicen si uno recomienda trabajar el día que el otro manda descansar. */
function conflicts(a, b) {
  const days = (r) => WEEKDAYS.map((d) => d.toLowerCase()).filter((d) => (r.title + ' ' + r.action).toLowerCase().includes(d));
  const da = days(a);
  const db = days(b);
  return da.length && db.length && da.join() !== db.join();
}

/** Clave de caché: cambia solo si cambian los datos, el día o el aprendizaje. */
export const cacheKey = (state, today, learn) => [state.ts || 0, (state.mov || []).length, (state.gas || []).length, (state.jor || []).length, (state.srv || []).length, today, JSON.stringify(learn || {})].join('|');
