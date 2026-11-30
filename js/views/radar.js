// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Radar dentro del Panel: Rentabilidad, Analista y Simulador.
// Solo lee los datos de la cuenta abierta (S). Lo único que escribe es el
// aprendizaje del Analista (S.cfg.radar) cuando el usuario marca un consejo o
// se comprueba uno aplicado. El simulador no escribe nada. Sin librerías ni IA de pago.
import { $, confirmTapTimed, onClick, toast } from '../dom.js';
import { splitDay } from '../jornada.js';
import { profitability, rangeOf, RANGES } from '../radar.js';
import { AGENTS, cacheKey, coordinate, evaluateLearning, learningOf, markRecommendation, metricValue } from '../radarAnalista.js';
import { baseline, DEFAULTS, simulate } from '../radarSim.js';
import { save, S } from '../store.js';
import { esc, eur, fd, r2, today } from '../utils.js';
import { bestJourney } from '../mejorJornada.js';

let sec = 'rent'; // 'rent' | 'ana' | 'sim'
let range = '30d';
let sel = null; // columna elegida en la gráfica
let simP = { ...DEFAULTS };
const cache = { key: '', data: null, rkey: '', prof: null };

const eur0 = (v) => (v === null || v === undefined ? '—' : eur(v).replace(/,00(?=\s?€)/, ''));
const num = (v, d = 2) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: d }));

/** ▲ / ▼ con texto (nunca solo color). `costUp`: si sube es malo (gastos). */
function delta(ch, costUp = false) {
  if (ch === null || ch === undefined) return '<span class="rd-d flat">sin dato anterior</span>';
  const good = costUp ? ch <= 0 : ch >= 0;
  return '<span class="rd-d ' + (good ? 'up' : 'down') + '">' + (ch >= 0 ? '▲ +' : '▼ ') + ch + ' %</span>';
}

/** Cálculo con caché: no se repite si no han cambiado los datos, el día, el rango ni el aprendizaje. */
function compute() {
  const day = today();
  const learn = learningOf(S.cfg);
  const key = cacheKey(S, day, learn);
  // Analista y simulador no dependen del periodo elegido: solo se recalculan si cambian los datos
  if (cache.key !== key) { cache.key = key; cache.data = { day, ana: coordinate(S, day, learn), base: baseline(S, day), learn }; cache.rkey = ''; }
  if (cache.rkey !== range) { cache.rkey = range; cache.prof = profitability(S, day, range); }
  return { ...cache.data, prof: cache.prof };
}

/** Comprueba en silencio las recomendaciones aplicadas (solo guarda si algo cambió). */
function checkLearning(day) {
  const learn = learningOf(S.cfg);
  if (learn.on === false || !Object.keys(learn.r).length) return;
  const ev = evaluateLearning(learn, S, day);
  if (ev.changed) { S.cfg.radar = ev.learn; save(); }
}

// ---------- Rentabilidad ----------
function kpi(label, value, ch, sub, opts = {}) {
  return '<div class="rd-kpi' + (opts.big ? ' big' : '') + '"><small>' + label + '</small><b class="' + (opts.cls || '') + '">' + value + '</b>' +
    (ch !== undefined ? delta(ch, opts.cost) : '') + (sub ? '<span class="rd-sub">' + sub + '</span>' : '') + '</div>';
}

function chart(rows) {
  const n = rows.length;
  // Una sola escala para barras y línea: así se leen juntas (el cero sube si hay días en pérdidas)
  const hi = Math.max(1, ...rows.map((r) => Math.max(r.inc, r.out, r.net)));
  const lo = Math.min(0, ...rows.map((r) => r.net));
  const span = hi - lo || 1;
  const zero = (-lo / span) * 100;
  const hgt = (v) => ((v / span) * 100).toFixed(1);
  const y = (v) => 100 - ((v - lo) / span) * 100;
  const pts = rows.map((r, i) => ((i + 0.5) * (100 / n)).toFixed(2) + ',' + y(r.net).toFixed(2)).join(' ');
  const s = sel !== null && sel < n ? sel : n - 1;
  const r = rows[s];
  return '<div class="rd-chart" role="group" aria-label="Evolución de ingresos, gastos y beneficio">' +
    '<div class="rd-cols">' + rows.map((x, i) => '<button type="button" class="rd-col' + (i === s ? ' on' : '') + '" data-rdcol="' + i + '" aria-label="' + esc(x.long + ': ingresos ' + eur0(x.inc) + ', gastos ' + eur0(x.out) + ', beneficio ' + eur0(x.net)) + '">' +
      '<i class="rd-bi" style="bottom:' + zero.toFixed(1) + '%;height:' + hgt(x.inc) + '%;--d:' + i * 18 + 'ms"></i><i class="rd-bo" style="bottom:' + zero.toFixed(1) + '%;height:' + hgt(x.out) + '%;--d:' + i * 18 + 'ms"></i></button>').join('') +
    (lo < 0 ? '<i class="rd-zero" style="bottom:' + zero.toFixed(1) + '%"></i>' : '') + '</div>' +
    '<svg class="rd-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + pts + '" vector-effect="non-scaling-stroke"/></svg>' +
    '<div class="rd-axis"><span>' + esc(rows[0].label) + '</span><span>' + esc(rows[n - 1].label) + '</span></div></div>' +
    '<div class="rd-tip"><b>' + esc(r.long) + '</b> · <span class="rd-in">Ingresos ' + eur0(r.inc) + '</span> · <span class="rd-out">Gastos ' + eur0(r.out) + '</span> · <span class="' + (r.net >= 0 ? 'rd-pos' : 'rd-neg') + '">Beneficio ' + eur0(r.net) + '</span></div>' +
    '<div class="rd-legend"><span class="li"></span>Ingresos <span class="lo"></span>Gastos <span class="ln"></span>Beneficio</div>';
}

function rentabilidad(d) {
  const p = d.prof;
  const c = p.cur;
  const f = p.forecast;
  let h = '<div class="rd-kpis">' +
    kpi('Beneficio neto', eur0(c.net), p.change.net, 'Ingresos − gastos de la Caja', { big: true, cls: c.net >= 0 ? 'rd-pos' : 'rd-neg' }) +
    kpi('Ingresos', eur0(c.inc), p.change.inc) +
    kpi('Gastos', eur0(c.out), p.change.out, '', { cost: true }) +
    kpi('Por servicio', eur0(c.perService), p.change.perService, c.services + ' cobros') +
    kpi('Por hora', c.perHour === null ? '—' : eur0(c.perHour) + '/h', c.perHour === null ? undefined : p.change.perHour, c.hourDays ? num(c.hours, 1) + ' h en ' + c.hourDays + ' jornadas' : 'Sin horas en Jornada') +
    kpi('Por km', c.perKm === null ? '—' : num(c.perKm) + ' €/km', c.perKm === null ? undefined : p.change.perKm, c.kmDays ? num(c.km, 0) + ' km' : 'Sin km en Jornada') +
    kpi('Combustible', eur0(c.fuel), p.change.fuel, c.l100 ? c.l100 + ' l/100 km' : c.pricePerLiter ? c.pricePerLiter.toFixed(3) + ' €/l' : '', { cost: true }) +
    kpi('Gastos operativos', eur0(c.opex), p.change.opex, 'Sin gasolina', { cost: true }) + '</div>';
  // Conductor con reparto pactado (Mi jornada): su parte, con la misma regla que el parte de turno
  const sp = splitDay({ takings: r2(c.inc - c.tips), out: c.out, tips: c.tips }, S.cfg.repChofer);
  if (sp) h += '<div class="rd-card"><div class="rd-h"><h3>🤝 Tu parte con el reparto del ' + sp.pct + ' %</h3><span class="rd-mut">misma regla que el parte de turno</span></div>' +
    '<div class="rd-base"><span>Tu parte <b class="rd-pos">' + eur0(sp.driverTotal) + '</b></span><span>Titular <b>' + eur0(sp.owner) + '</b></span>' + (sp.tips ? '<span>Propinas (tuyas) <b>' + eur0(sp.tips) + '</b></span>' : '') + '</div>' +
    '<div class="rd-mut">Cálculo del periodo entero (recaudación sin propinas − gastos, × ' + sp.pct + ' %). El beneficio de arriba es el del coche completo.</div></div>';
  h += '<div class="rd-card"><div class="rd-h"><h3>Evolución</h3><span class="rd-mut">frente al periodo anterior (' + fd(p.prev.from) + ' – ' + fd(p.prev.to) + ')</span></div>' + chart(p.series) + '</div>';
  h += '<div class="rd-card rd-fc"><div class="rd-h"><h3>Previsión de cierre del mes</h3>' + (f.confidence ? '<span class="rd-pill ' + f.confidence + '">confianza ' + f.confidence + '</span>' : '') + '</div>' +
    (f.available
      ? '<div class="rd-fcn"><b class="' + (f.net >= 0 ? 'rd-pos' : 'rd-neg') + '">' + eur0(f.net) + '</b><span>entre ' + eur0(f.low) + ' y ' + eur0(f.high) + '</span></div>' +
        '<div class="rd-bar"><i style="width:' + Math.max(0, Math.min(100, f.net > 0 ? (f.soFar.net / f.net) * 100 : 0)).toFixed(1) + '%"></i></div>' +
        '<div class="rd-mut">Llevas ' + eur0(f.soFar.net) + ' · ' + (f.remainingDays === 1 ? 'queda 1 día' : 'quedan ' + f.remainingDays + ' días') + '. ' + esc(f.note) + '</div>'
      : '<div class="rd-mut">' + esc(f.note) + '</div>') + '</div>';
  const sr = p.services;
  if (sr.count) {
    const line = (s) => '<li><span>' + fd(s.f) + (s.h ? ' ' + esc(s.h) : '') + ' · ' + esc(s.cl || 'Servicio') + '<small>' + esc(s.route) + (s.pending ? ' · pendiente de cobro' : '') + '</small></span><b>' + eur0(s.i) + '</b></li>';
    h += '<div class="rd-card"><div class="rd-h"><h3>Servicios de Transfer</h3><span class="rd-mut">' + sr.count + ' en el periodo · importes tal cual (taxímetro/acordado)</span></div>' +
      '<div class="rd-two"><div><h4>Mayor importe</h4><ul class="rd-list">' + sr.best.map(line).join('') + '</ul></div>' +
      (sr.worst.length ? '<div><h4>Menor importe</h4><ul class="rd-list">' + sr.worst.map(line).join('') + '</ul></div>' : '') + '</div>' +
      '<h4>Por proveedor</h4><ul class="rd-list">' + sr.providers.slice(0, 6).map((x) => '<li><span>' + esc(x.name) + '<small>' + x.n + ' servicios' + (x.pending ? ' · te debe ' + eur0(x.pending) : '') + '</small></span><b>' + eur0(x.avg) + ' <small>de media</small></b></li>').join('') + '</ul>' +
      '<h4>Por franja horaria</h4><div class="rd-bands">' + sr.bands.map((b) => '<div><small>' + esc(b.name) + '</small><b>' + (b.n ? eur0(b.avg) : '—') + '</b><span>' + b.n + ' serv.</span></div>').join('') + '</div></div>';
  } else {
    h += '<div class="rd-card rd-mut">Sin servicios de Transfer en este periodo. Los cobros del taxímetro de la Caja sí cuentan en todas las cifras.</div>';
  }
  const issues = d.ana.audit;
  if (issues.length) h += '<details class="rd-card rd-audit"><summary>🔎 Calidad de los datos · ' + issues.length + ' aviso(s)</summary><ul>' + issues.map((i) => '<li class="' + i.level + '"><b>' + esc(i.area) + ':</b> ' + esc(i.text) + (i.examples ? '<small>' + i.examples.map(esc).join(' · ') + '</small>' : '') + '</li>').join('') + '</ul></details>';
  return h;
}

// ---------- Analista ----------
const AGENT_ICON = { financiero: '💶', combustible: '⛽', productividad: '⏱️', gastos: '🧾', patrones: '📈', auditor: '🔎' };
const AGENT_SHORT = { financiero: 'Financiero', combustible: 'Combustible', productividad: 'Productividad', gastos: 'Gastos', patrones: 'Patrones', auditor: 'Auditor' };
function recCard(r, learn) {
  const x = learn.r[r.id];
  const imp = r.impact && r.impact.eur
    ? '<div class="rd-imp ' + (r.impact.kind === 'ahorro' ? 'save' : '') + '">Potencial estimado: <b>' + eur0(r.impact.eur) + (r.impact.once ? '' : '/mes') + '</b>' + (r.impact.once ? '' : ' · ' + eur0(r.impact.eur * 12) + '/año') + '<small>' + esc(r.impact.note || 'Estimación con tus datos, no un beneficio confirmado.') + '</small></div>'
    : r.kind === 'falta' || r.kind === 'datos' || r.kind === 'logro' ? '' : '<div class="rd-imp none">Sin estimación económica fiable con los datos actuales.</div>';
  const st = x && x.st === 'aplico' ? '<div class="rd-st">✔ Lo estás aplicando desde el ' + fd(x.d) + '. Compruebo el resultado a partir del ' + fd(addDaysIso(x.d, 28)) + '.</div>' : '';
  const kindCls = r.kind === 'logro' ? ' logro' : r.kind === 'falta' ? ' falta' : r.kind === 'datos' ? ' datos' : '';
  return '<article class="rd-rec' + kindCls + '"><div class="rd-rh"><span class="rd-ag">' + (AGENT_ICON[r.agent] || '•') + ' ' + esc((AGENTS.find((a) => a.id === r.agent) || {}).name || '') + '</span>' +
    '<span class="rd-pill ' + r.confidence + '">confianza ' + r.confidence + '</span></div>' +
    '<h4>' + esc(r.title) + '</h4><p><b>Qué he detectado:</b> ' + esc(r.detected) + '</p>' +
    (r.evidence.length ? '<details><summary>Datos que lo respaldan (' + r.evidence.length + ')</summary><ul>' + r.evidence.map((e) => '<li>' + esc(e) + '</li>').join('') + '</ul></details>' : '') +
    imp + '<p class="rd-act"><b>Qué te recomiendo:</b> ' + esc(r.action) + '</p>' + (r.note ? '<small class="rd-mut">' + esc(r.note) + '</small>' : '') + st +
    (r.kind === 'falta' || r.kind === 'logro' ? '' : '<div class="rd-btns">' +
      (r.metric && !(x && x.st === 'aplico') ? '<button type="button" class="sec" data-rdrec="aplico" data-id="' + esc(r.id) + '">Lo aplico</button>' : '') +
      (x && x.u ? '<span class="rd-mut">Marcado como útil</span>' : '<button type="button" class="sec" data-rdrec="util" data-id="' + esc(r.id) + '">Útil</button>') +
      '<button type="button" class="sec" data-rdrec="descartar" data-id="' + esc(r.id) + '">Descartar</button></div>') + '</article>';
}
const addDaysIso = (d, k) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + k); return x.toISOString().slice(0, 10); };

function analista(d) {
  const a = d.ana;
  let h = '<div class="rd-agents">' + a.agents.map((g) => '<div class="rd-agent" title="Usa: ' + esc(g.needs) + '"><span>' + (AGENT_ICON[g.id] || '•') + '</span><b>' + esc(AGENT_SHORT[g.id] || g.name) + '</b><small>' + (g.found ? g.found + ' hallazgo' + (g.found > 1 ? 's' : '') : 'sin novedades') + '</small></div>').join('') +
    '<div class="rd-agent coord"><span>🧭</span><b>Coordinador</b><small>' + a.recommendations.length + ' consejos</small></div></div>';
  h += '<div class="rd-mut rd-note">Análisis local en tu móvil con tus datos: sin coste y sin enviar nada a ninguna IA. Las cifras «potencial» son estimaciones, no beneficios confirmados.</div>';
  if (!a.recommendations.length) h += '<div class="rd-card rd-mut">Sin consejos por ahora: con más días apuntados (Caja, Jornada y Gasolina) el analista tendrá más que estudiar.</div>';
  h += a.recommendations.map((r) => recCard(r, d.learn)).join('');
  if (a.discarded.length) h += '<details class="rd-card"><summary>🧭 Contradicciones resueltas por el coordinador (' + a.discarded.length + ')</summary><ul>' + a.discarded.map((x) => '<li>' + esc(x.title) + ' — ' + esc(x.why) + '</li>').join('') + '</ul></details>';
  // Aprendizaje: transparente y controlable
  const res = a.results;
  h += '<div class="rd-card rd-learn"><div class="rd-h"><h3>🧠 Aprendizaje</h3><label class="rd-sw"><input type="checkbox" id="rdlearn"' + (a.learningOn ? ' checked' : '') + '> activado</label></div>' +
    '<div class="rd-mut">Cuando marcas «Lo aplico», el Radar guarda cómo estaba esa cifra y a los 28 días comprueba si ha mejorado. Lo descartado no se repite en 60 días y lo que no funcionó en 90. Se guarda solo en tu cuenta.</div>' +
    (res.length ? '<ul class="rd-list">' + res.map((x) => '<li><span>' + esc(x.id) + '<small>aplicado el ' + fd(x.d) + ' · comprobado el ' + fd(x.e) + '</small></span><b class="' + (x.st === 'funciono' ? 'rd-pos' : 'rd-warn') + '">' + (x.st === 'funciono' ? 'Funcionó ✓' : 'No mejoró') + '</b></li>').join('') + '</ul>' : '<div class="rd-mut">Aún no hay resultados comprobados.</div>') +
    (a.hidden.length ? '<details><summary>Consejos ocultos (' + a.hidden.length + ')</summary><ul>' + a.hidden.map((x) => '<li>' + esc(x.title) + ' — ' + esc(x.why) + ' <button type="button" class="link" data-rdrec="olvidar" data-id="' + esc(x.id) + '">volver a mostrar</button></li>').join('') + '</ul></details>' : '') +
    (Object.keys(d.learn.r).length ? '<button type="button" class="sec danger" id="rdforget">Borrar lo aprendido</button>' : '') + '</div>';
  return h;
}

// ---------- Simulador ----------
const SLIDERS = [
  { k: 'fuelPct', label: 'Reducir el gasto de gasolina', min: 0, max: 30, step: 1, unit: '%' },
  { k: 'kmPct', label: 'Reducir km sin pasajero', min: 0, max: 40, step: 1, unit: '%' },
  { k: 'hoursWeek', label: 'Horas por semana (más o menos)', min: -15, max: 15, step: 1, unit: ' h' },
  { k: 'hourYield', label: 'Rendimiento de cada hora extra', min: 40, max: 100, step: 5, unit: '% de tu media' },
  { k: 'moveDays', label: 'Días al mes que pasas de tu peor a tu mejor día', min: 0, max: 8, step: 1, unit: ' días' },
  { k: 'occupancyPct', label: 'Mejorar la ocupación (menos esperas)', min: 0, max: 20, step: 1, unit: '%' },
  { k: 'opexPct', label: 'Reducir gastos operativos', min: 0, max: 30, step: 1, unit: '%' },
];
function simResult(b) {
  const r = simulate(b, simP);
  const row = (l, a, c, cost) => '<tr><th>' + l + '</th><td>' + eur0(a) + '</td><td class="' + (c === a ? '' : (cost ? c < a : c > a) ? 'rd-pos' : 'rd-neg') + '">' + eur0(c) + '</td></tr>';
  return '<div class="rd-simres"><div class="rd-diff ' + (r.diffMonth > 0 ? 'pos' : r.diffMonth < 0 ? 'neg' : '') + '"><small>Diferencia estimada</small><b>' + (r.diffMonth > 0 ? '+' : '') + eur0(r.diffMonth) + '/mes</b><span>' + (r.diffYear > 0 ? '+' : '') + eur0(r.diffYear) + ' al año</span></div>' +
    '<table class="rd-tab"><thead><tr><th></th><th>Ahora</th><th>Escenario</th></tr></thead><tbody>' +
    row('Ingresos/mes', r.current.inc, r.scenario.inc) + row('Gasolina/mes', r.current.fuel, r.scenario.fuel, true) + row('Otros gastos/mes', r.current.opex, r.scenario.opex, true) +
    row('Beneficio/mes', r.current.net, r.scenario.net) + row('Beneficio/año', r.yearCurrent, r.yearScenario) + '</tbody></table>' +
    '<h4>Hipótesis usadas</h4>' + (r.hypotheses.length ? '<ul class="rd-hyp">' + r.hypotheses.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<div class="rd-mut">Mueve algún control para crear un escenario.</div>') +
    (r.unavailable.length ? '<ul class="rd-hyp off">' + r.unavailable.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
    '<div class="rd-mut">' + esc(r.note) + ' Los precios del taxímetro no cambian en ningún escenario.</div></div>';
}
function simulador(d) {
  const b = d.base;
  if (!b.enough) return '<div class="rd-card rd-mut">El simulador necesita al menos 3 semanas de apuntes en la Caja (y 5 cobros) para tener una base fiable. Lleva ' + b.days + ' días.</div>';
  return '<div class="rd-card"><div class="rd-h"><h3>Tu base</h3><span class="rd-mut">media mensual de ' + fd(b.from) + ' a ' + fd(b.to) + '</span></div>' +
    '<div class="rd-base"><span>Ingresos <b>' + eur0(b.inc) + '</b></span><span>Gasolina <b>' + eur0(b.fuel) + '</b></span><span>Otros gastos <b>' + eur0(b.opex) + '</b></span><span>Beneficio <b>' + eur0(b.net) + '</b></span>' +
    (b.hours ? '<span>Horas <b>' + Math.round(b.hours) + ' h</b></span>' : '') + (b.km ? '<span>Km <b>' + Math.round(b.km) + '</b></span>' : '') + '</div></div>' +
    '<div class="rd-card rd-sliders">' + SLIDERS.map((s) => '<label><span>' + s.label + '<b id="rdv-' + s.k + '">' + (simP[s.k] > 0 && s.k === 'hoursWeek' ? '+' : '') + simP[s.k] + s.unit + '</b></span>' +
      '<input type="range" data-rdsim="' + s.k + '" min="' + s.min + '" max="' + s.max + '" step="' + s.step + '" value="' + simP[s.k] + '" aria-label="' + esc(s.label) + '"></label>').join('') +
    '<button type="button" class="sec" id="rdsimreset">Volver a la situación actual</button></div>' +
    '<div class="rd-card" id="rdsimout">' + simResult(b) + '</div>';
}

// ---------- pintar ----------
/** Pinta el Panel en su vista elegida (Servicios o Radar). */
// El Radar ya no es una sección del Panel: vive en la pestaña «Análisis» del centro de operaciones
// del enjambre (views/enjambre.js), que le da un hueco #radar cuando está a la vista.
// ---------- Mi mejor jornada ----------
const barTxt = (v) => (Math.abs(v) >= 1000 ? (v / 1000).toFixed(1).replace('.', ',') + 'k' : String(Math.round(v))) + ' €';
const bars = (rows, key, fmt = barTxt) => {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r[key] || 0)));
  return '<div class="mj-bars">' + rows.map((r) => '<div class="mj-b' + (r.top ? ' top' : '') + (r[key] < 0 ? ' neg' : '') + '"><i style="height:' + Math.max(3, Math.round((Math.abs(r[key] || 0) / max) * 100)) + '%"></i><b>' + (r[key] === null ? '—' : fmt(r[key])) + '</b><small>' + esc(r.label) + '</small></div>').join('') + '</div>';
};
function mejorJornada(d) {
  const b = bestJourney(S, d.day);
  if (!b.enough) return '<div class="rd-card"><h3>🏆 Mi mejor jornada</h3><p class="rd-mut">Todavía no hay información suficiente: llevas ' + b.worked + ' día(s) trabajados en 90 días y hacen falta al menos ' + b.need + '. Sigue apuntando en la Caja.</p></div>';
  const goalNow = +S.cfg.objDia || 0;
  let h = '<div class="rd-card"><div class="rd-h"><h3>🏆 Tu día tipo</h3><span class="rd-mut">media por día trabajado · ' + b.worked + ' días (90)</span></div>' +
    '<div class="mj-kpis"><div><small>Facturación</small><b>' + eur(b.avgDay.inc) + '</b></div><div><small>Gastos</small><b>' + eur(b.avgDay.out) + '</b><em>' + (b.avgDay.fuel ? 'gasolina ' + eur(b.avgDay.fuel) : '') + '</em></div><div class="ok"><small>Beneficio</small><b>' + eur(b.avgDay.net) + '</b></div></div>' +
    '<small class="rd-mut">Facturación = lo que cobras. Beneficio = facturación − gastos (lo que de verdad ganas). Datos de tu Caja.</small></div>';
  h += '<div class="rd-card"><div class="rd-h"><h3>📅 Tus mejores días</h3>' + (b.best ? '<span class="rd-pill alta">mejor: ' + esc(b.best.name.toLowerCase()) + '</span>' : '') + '</div>' +
    bars(b.weekdays.map((w) => ({ label: w.name.slice(0, 2), net: w.n >= 2 ? w.net : null, top: b.best && w.name === b.best.name })), 'net') +
    '<small class="rd-mut">Beneficio medio por día trabajado' + (b.best && b.worst ? ' · ' + esc(b.best.name) + ' ' + eur(b.best.net) + ' frente a ' + esc(b.worst.name.toLowerCase()) + ' ' + eur(b.worst.net) : '') + '. Días con menos de 2 jornadas: —.</small></div>';
  h += '<div class="rd-card"><div class="rd-h"><h3>🕒 Tus mejores horas</h3></div>' + (b.hours.length ? '<ul class="mj-list">' + b.hours.map((x, i) => '<li>' + (i ? '' : '⭐ ') + '<b>' + esc(x.label) + '</b> · ' + eur(x.perDay) + ' por día (' + x.days + ' días)</li>').join('') + '</ul>' : '<p class="rd-mut">Aún no hay cobros con hora. Se guarda al activar «Guardar zona y hora de mis cobros» en Zonas.</p>') + '</div>';
  h += '<div class="rd-card"><div class="rd-h"><h3>📈 Evolución del beneficio</h3><span class="rd-mut">últimas 8 semanas</span></div>' +
    bars(b.weeks.map((w, i) => ({ label: i === 7 ? 'esta' : fd(w.from).slice(0, 5), net: w.net, top: i === 7 })), 'net') +
    '<small class="rd-mut">Beneficio por semana (lunes a domingo). La de esta semana va hasta hoy.</small></div>';
  h += '<div class="rd-card"><div class="rd-h"><h3>⚠️ Jornadas menos rentables</h3></div><ul class="mj-list">' + b.weakest.map((x) => '<li>' + fd(x.f) + ' · beneficio ' + eur(x.net) + (x.ph !== null ? ' en ' + x.h + ' h (' + eur(x.ph) + '/h)' : '') + ' · facturación ' + eur(x.inc) + '</li>').join('') + '</ul>' +
    '<small class="rd-mut">' + (b.perHourDays >= 5 ? 'Ordenadas por beneficio por hora (Jornada).' : 'Ordenadas por beneficio: apunta horas en Jornada para compararlas por hora.') + '</small></div>';
  if (b.goal) {
    h += '<div class="rd-card"><div class="rd-h"><h3>🎯 Objetivo alcanzable</h3></div><p><b>' + eur(b.goal.eur) + ' de beneficio al día</b>: lo superaste ' + b.goal.hit + ' de ' + b.goal.of + ' días. Es exigente pero realista con tus datos.</p>' +
      (goalNow === b.goal.eur ? '<p class="rd-mut">✔ Ya es tu objetivo diario.</p>' : '<button type="button" class="sec" data-mjgoal="' + b.goal.eur + '">Usarlo como objetivo diario' + (goalNow ? ' (ahora ' + eur(goalNow) + ')' : '') + '</button>') + '</div>';
  }
  return h;
}

export function renderRadar() {
  const box = $('#radar');
  if (!box || !box.isConnected || box.hidden) return;
  const view = box.closest('.v');
  if (view && !view.classList.contains('on')) return; // en la pestaña Análisis: solo si se está viendo
  const d = compute();
  checkLearning(d.day);
  const tabs = [['mejor', '🏆 Mi mejor jornada'], ['rent', '📊 Rentabilidad'], ['ana', '🧠 Analista'], ['sim', '🎛️ Simulador']];
  box.innerHTML = '<div class="rd">' +
    '<div class="rd-top"><div class="rd-radar" aria-hidden="true"><i></i></div><div><b>Análisis del enjambre</b><small>Datos de tu cuenta · calculado en el móvil · ' + fd(d.day) + '</small></div></div>' +
    '<div class="rd-tabs" role="tablist">' + tabs.map(([k, l]) => '<button type="button" role="tab" data-rdsec="' + k + '" aria-selected="' + (sec === k) + '" class="' + (sec === k ? 'on' : '') + '">' + l + '</button>').join('') + '</div>' +
    (sec === 'rent' ? '<div class="rd-ranges">' + RANGES.map((r) => '<button type="button" data-rdrange="' + r.id + '" class="' + (range === r.id ? 'on' : '') + '" aria-pressed="' + (range === r.id) + '">' + r.label + '</button>').join('') + '</div>' : '') +
    '<div class="rd-body">' + (sec === 'mejor' ? mejorJornada(d) : sec === 'rent' ? rentabilidad(d) : sec === 'ana' ? analista(d) : simulador(d)) + '</div></div>';
}

function saveLearning(learn) {
  S.cfg.radar = learn;
  save();
  cache.key = '';
  renderRadar();
}

export function initRadar() {
  onClick('[data-rdsec]', (el) => { sec = el.dataset.rdsec; renderRadar(); });
  onClick('[data-rdrange]', (el) => { range = rangeOf(el.dataset.rdrange).id; sel = null; renderRadar(); });
  onClick('[data-rdcol]', (el) => { sel = +el.dataset.rdcol; renderRadar(); });
  onClick('[data-rdrec]', (el) => {
    const d = compute();
    const id = el.dataset.id;
    const r = d.ana.recommendations.find((x) => x.id === id) || { id };
    const act = el.dataset.rdrec;
    const value = act === 'aplico' && r.metric ? metricValue(S, d.day, r.metric.key) : null;
    saveLearning(markRecommendation(learningOf(S.cfg), r, act, d.day, value));
    toast(act === 'aplico' ? 'Anotado: compruebo el resultado dentro de 28 días' : act === 'descartar' ? 'Descartado: no lo repetiré en 60 días' : act === 'util' ? 'Gracias, anotado' : 'Vuelve a mostrarse');
  });
  onClick('#rdforget', (el) => {
    if (!confirmTapTimed(el, '¿Seguro? Toca otra vez', 'Se borra solo lo aprendido por el Radar; tus datos no se tocan.')) return;
    saveLearning({ v: 1, on: learningOf(S.cfg).on !== false, r: {} });
  });
  onClick('[data-mjgoal]', (el) => {
    S.cfg.objDia = +el.dataset.mjgoal;
    save();
    toast('🎯 Objetivo diario: ' + eur(S.cfg.objDia));
    renderRadar();
  });
  onClick('#rdsimreset', () => { simP = { ...DEFAULTS }; renderRadar(); });
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'rdlearn') saveLearning({ ...learningOf(S.cfg), on: e.target.checked });
  });
  // Simulador: solo se repinta el resultado (rápido, sin tocar los datos)
  document.addEventListener('input', (e) => {
    const k = e.target && e.target.dataset && e.target.dataset.rdsim;
    if (!k) return;
    simP[k] = +e.target.value;
    const s = SLIDERS.find((x) => x.k === k);
    const v = $('#rdv-' + k);
    if (v) v.textContent = (simP[k] > 0 && k === 'hoursWeek' ? '+' : '') + simP[k] + s.unit;
    const out = $('#rdsimout');
    if (out) out.innerHTML = simResult(compute().base);
  });
}
