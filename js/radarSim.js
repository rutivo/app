// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Radar · Simulador (funciones puras). Trabaja sobre una COPIA de tus
// números de los últimos 90 días: nunca lee ni escribe el estado para guardar
// nada. Los precios del taxímetro no se tocan: ningún escenario cambia tarifas,
// solo gastos, horas, kilómetros, organización y ocupación.
import { addDays, categoryOf, cleanMovements, productivity } from './graficas.js';
import { metrics } from './radar.js';
import { r2 } from './utils.js';

const MONTH = 30.44;
const WEEKS_MONTH = MONTH / 7;

/** Tu situación media mensual (últimos 90 días, o menos si no hay tanto historial). */
export function baseline(state, today) {
  const mov = cleanMovements(state.mov);
  const first = mov.reduce((a, m) => (m.f < a ? m.f : a), today);
  const from90 = addDays(today, -89);
  const from = first > from90 ? first : from90;
  const days = Math.max(1, (new Date(today) - new Date(from)) / 864e5 + 1);
  const m = metrics(state, from, today);
  const k = MONTH / days;
  const maint = r2(mov.filter((x) => x.t === 'out' && x.f >= from && categoryOf(x.c) === 'mantenimiento').reduce((a, x) => a + x.i, 0) * k);
  const prod = productivity(state.mov, today, 90);
  return {
    from, to: today, days: Math.round(days),
    enough: days >= 21 && m.services >= 5,
    inc: r2(m.inc * k), fuel: r2(m.fuel * k), opex: r2(m.opex * k), maint, net: r2(m.net * k),
    services: r2(m.services * k), workedDays: r2(m.workedDays * k),
    hours: m.hourDays ? r2((m.hours / m.hourDays) * m.workedDays * k) : null, // horas al mes estimadas
    incPerHour: m.incPerHour, fuelPerKm: m.fuelPerKm,
    km: m.kmDays && m.kmCoverage >= 0.6 ? r2((m.km / m.kmDays) * m.workedDays * k) : null,
    fuelPerHour: m.hourDays && m.fuel && m.hours ? r2(m.fuel / (m.hours / m.hourDays * m.workedDays)) : null,
    best: prod.best, worst: prod.worst,
  };
}

export const DEFAULTS = { fuelPct: 0, kmPct: 0, hoursWeek: 0, hourYield: 80, moveDays: 0, occupancyPct: 0, opexPct: 0 };

/**
 * Escenario alternativo a partir de la situación base. Devuelve la situación
 * actual, la alternativa, la diferencia mensual y anual y las hipótesis usadas.
 */
export function simulate(base, params = {}) {
  const p = { ...DEFAULTS, ...params };
  const cur = { inc: base.inc, fuel: base.fuel, opex: base.opex };
  const alt = { ...cur };
  const hyp = [];
  const off = [];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));

  const fuelPct = clamp(p.fuelPct, 0, 50);
  if (fuelPct) { alt.fuel = r2(alt.fuel * (1 - fuelPct / 100)); hyp.push('Gasolina un ' + fuelPct + ' % más barata (mejor gasolinera o conducción más suave), con los mismos km.'); }

  const kmPct = clamp(p.kmPct, 0, 50);
  if (kmPct) {
    if (base.km && base.fuelPerKm) {
      const saveFuel = r2(base.km * (kmPct / 100) * base.fuelPerKm);
      const saveMaint = base.km ? r2(base.maint * (kmPct / 100)) : 0;
      alt.fuel = r2(alt.fuel - saveFuel);
      alt.opex = r2(alt.opex - saveMaint);
      hyp.push('Un ' + kmPct + ' % menos de km sin pasajero (' + Math.round(base.km * kmPct / 100) + ' km/mes) cobrando lo mismo: ahorra gasolina (' + base.fuelPerKm + ' €/km) y la parte proporcional del mantenimiento.');
    } else off.push('Km improductivos: faltan km en Jornada para calcularlo.');
  }

  const hw = clamp(p.hoursWeek, -20, 20);
  if (hw) {
    if (base.incPerHour) {
      const yieldPct = clamp(p.hourYield, 10, 120) / 100;
      const hMonth = hw * WEEKS_MONTH;
      const extraInc = r2(hMonth * base.incPerHour * (hw > 0 ? yieldPct : 1));
      const extraFuel = base.fuelPerHour ? r2(hMonth * base.fuelPerHour) : 0;
      alt.inc = r2(alt.inc + extraInc);
      alt.fuel = r2(alt.fuel + extraFuel);
      hyp.push((hw > 0 ? 'Trabajar ' + hw : 'Trabajar ' + Math.abs(hw) + ' menos') + ' h a la semana (' + Math.round(Math.abs(hMonth)) + ' h/mes). ' +
        (hw > 0 ? 'Cada hora extra rinde el ' + Math.round(yieldPct * 100) + ' % de tu media (' + base.incPerHour + ' €/h de ingresos): las horas extra suelen rendir menos.' : 'Las horas que quitas rendían tu media (' + base.incPerHour + ' €/h).') +
        (extraFuel ? ' Gasolina proporcional a las horas.' : ''));
    } else off.push('Horas: faltan jornadas con hora de inicio y fin.');
  }

  const md = clamp(p.moveDays, 0, 8);
  if (md) {
    if (base.best && base.worst) {
      const gain = r2(md * (base.best.avg - base.worst.avg));
      alt.inc = r2(alt.inc + gain);
      hyp.push('Cambiar ' + md + ' día(s) al mes de ' + base.worst.name.toLowerCase() + ' (media ' + base.worst.avg + ' € limpio) a ' + base.best.name.toLowerCase() + ' (media ' + base.best.avg + ' €), suponiendo que ese día siga rindiendo igual.');
    } else off.push('Reorganizar días: hacen falta más días trabajados para comparar.');
  }

  const occ = clamp(p.occupancyPct, 0, 30);
  if (occ) {
    alt.inc = r2(alt.inc + base.inc * (occ / 100));
    hyp.push('Un ' + occ + ' % más de tiempo con pasajero en las mismas horas (menos esperas, mejores zonas). Las tarifas del taxímetro son las mismas: solo aumenta el número de servicios.');
  }

  const opx = clamp(p.opexPct, 0, 50);
  if (opx) { alt.opex = r2(alt.opex * (1 - opx / 100)); hyp.push('Un ' + opx + ' % menos de gastos operativos (taller, lavados, seguros, gestoría…).'); }

  const net = (x) => r2(x.inc - x.fuel - x.opex);
  const current = { ...cur, net: net(cur) };
  const scenario = { ...alt, net: net(alt) };
  const diff = r2(scenario.net - current.net);
  return { current, scenario, diffMonth: diff, diffYear: r2(diff * 12), yearCurrent: r2(current.net * 12), yearScenario: r2(scenario.net * 12), hypotheses: hyp, unavailable: off, note: 'Estimación: no es un resultado garantizado. Tus datos reales no cambian.' };
}
