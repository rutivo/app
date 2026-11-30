// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Predict · «Mi mejor jornada» y resumen de la pantalla principal (funciones puras, 0 €).
//
// Fuente única del dinero: la Caja (S.mov), como el Radar: la gasolina y los transfers cobrados ya
// tienen su apunte en la Caja, así que no se suman otra vez. Se distingue siempre:
//   facturación (ingresos) · gastos · beneficio (limpio = ingresos − gastos).
// Nada de aquí cambia datos ni precios. Sin datos suficientes, lo dice (no inventa).
import { addDays, categoryOf, cleanMovements, weekdayOf, WEEKDAYS } from './graficas.js';
import { cleanJornadas } from './radar.js';
import { r2 } from './utils.js';
import { bestHours } from './zonas.js';

const byDay = (mov, from, to) => {
  const m = new Map();
  for (const x of mov) {
    if (x.f < from || x.f > to) continue;
    const d = m.get(x.f) || { f: x.f, inc: 0, out: 0, fuel: 0 };
    if (x.t === 'in') d.inc += x.i;
    else { d.out += x.i; if (categoryOf(x.c) === 'gasolina') d.fuel += x.i; }
    m.set(x.f, d);
  }
  return m;
};
const tot = (list) => { const inc = r2(list.reduce((a, d) => a + d.inc, 0)); const out = r2(list.reduce((a, d) => a + d.out, 0)); return { inc, out, net: r2(inc - out) }; };
/** Lunes de la semana de `day`. */
export const mondayOf = (day) => addDays(day, -weekdayOf(day));

/** Pantalla principal: hoy y esta semana (lunes → hoy), frente al mismo tramo de la semana pasada. */
export function homeSummary(state, today) {
  const mov = cleanMovements(state.mov);
  const mon = mondayOf(today);
  const days = byDay(mov, addDays(mon, -7), today);
  const range = (a, b) => [...days.values()].filter((d) => d.f >= a && d.f <= b);
  const week = tot(range(mon, today));
  const prev = tot(range(addDays(mon, -7), addDays(today, -7)));
  return { today: tot(range(today, today)), week, prevWeek: prev, weekChange: prev.net > 0 ? Math.round(((week.net - prev.net) / prev.net) * 100) : null };
}

/**
 * Mi mejor jornada (últimos 90 días): días de la semana, franjas, gastos medios, jornadas flojas,
 * evolución semanal del beneficio y un objetivo diario alcanzable con tus datos.
 */
export function bestJourney(state, today, days = 90) {
  const mov = cleanMovements(state.mov);
  const from = addDays(today, -(days - 1));
  const dm = byDay(mov, from, today);
  const worked = [...dm.values()].filter((d) => d.inc > 0);
  if (worked.length < 7) return { enough: false, worked: worked.length, need: 7 };
  // Días de la semana: facturación y beneficio medios por día trabajado
  const wd = WEEKDAYS.map((name) => ({ name, n: 0, inc: 0, net: 0 }));
  for (const d of worked) { const w = wd[weekdayOf(d.f)]; w.n++; w.inc += d.inc; w.net += d.inc - d.out; }
  const weekdays = wd.map((w) => ({ name: w.name, n: w.n, inc: w.n ? r2(w.inc / w.n) : null, net: w.n ? r2(w.net / w.n) : null }));
  const ranked = weekdays.filter((w) => w.n >= 2).sort((a, b) => b.net - a.net);
  // Gastos medios por día trabajado (y cuánto es gasolina)
  const t = tot(worked);
  const fuel = r2(worked.reduce((a, d) => a + d.fuel, 0));
  // Horas (Jornada): beneficio por hora de cada día y las jornadas menos rentables
  const hours = new Map(cleanJornadas(state.jor).filter((j) => j.h && j.f >= from && j.f <= today).map((j) => [j.f, j.h]));
  const perDay = worked.map((d) => ({ f: d.f, inc: r2(d.inc), out: r2(d.out), net: r2(d.inc - d.out), h: hours.get(d.f) || null })).map((d) => ({ ...d, ph: d.h ? r2(d.net / d.h) : null }));
  const withH = perDay.filter((d) => d.ph !== null);
  const weakest = (withH.length >= 5 ? [...withH].sort((a, b) => a.ph - b.ph) : [...perDay].sort((a, b) => a.net - b.net)).slice(0, 3);
  // Evolución: beneficio de las últimas 8 semanas (lunes a domingo)
  const mon = mondayOf(today);
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const a = addDays(mon, -7 * i);
    const b = i ? addDays(a, 6) : today;
    weeks.push({ from: a, ...tot([...byDay(mov, a, b).values()]) });
  }
  // Objetivo alcanzable: el beneficio que superas en el 40 % de tus días (redondeado a 5 €)
  const nets = perDay.map((d) => d.net).sort((a, b) => a - b);
  const p60 = nets[Math.floor(nets.length * 0.6)];
  const goal = worked.length >= 10 && p60 > 0 ? Math.round(p60 / 5) * 5 : null;
  const hit = goal ? nets.filter((v) => v >= goal).length : 0;
  return {
    enough: true,
    worked: worked.length,
    from,
    totals: t,
    avgDay: { inc: r2(t.inc / worked.length), out: r2(t.out / worked.length), net: r2(t.net / worked.length), fuel: r2(fuel / worked.length) },
    weekdays,
    best: ranked[0] || null,
    worst: ranked.length > 1 ? ranked[ranked.length - 1] : null,
    hours: bestHours({ mov: (state.mov || []).filter((m) => m && m.f >= from && m.f <= today) }).filter((b) => b.days >= 3).slice(0, 3),
    weakest,
    perHourDays: withH.length,
    weeks,
    goal: goal ? { eur: goal, hit, of: nets.length } : null,
  };
}
