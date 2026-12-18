// Pantalla "Caja": resumen del mes, trimestres y movimientos del día.
import { stampIncome } from '../zonasCaptura.js';
import { $, onClick } from '../dom.js';
import { cashStats, baseOf } from '../money.js';
import { S, save } from '../store.js';
import { kmOf } from '../trips.js';
import { onWorkDay } from '../turno.js';
import { cap, esc, eur, monthName, quarterOf, r2, sum, today, uid } from '../utils.js';
import { sendQuarterToAccountant } from './gestor.js';
import { summary } from '../graficas.js';
import { renderCharts } from './graficas.js';
import { renderJornada } from './jornada.js';
import { renderUpcoming } from './proximos.js';
import { renderTips } from './tips.js';
import { tagNew } from '../turno.js';
import { myCar } from '../garaje.js';
import { markSvg } from '../logo.js';

const statsGrid = (cells) =>
  '<div class="grid">' + cells.map(([value, label, cls]) => '<div><b' + (cls ? ' class="' + cls + '"' : '') + '>' + value + '</b>' + label + '</div>').join('') + '</div>';

function monthStats(month) {
  const c = cashStats(S.mov.filter((x) => x.f.startsWith(month)));
  return {
    ...c,
    gas: sum(S.gas.filter((g) => g.f.startsWith(month)), (g) => g.i),
    services: S.srv.filter((x) => x.f.startsWith(month)).length,
    km: r2(sum((S.jor || []).filter((j) => j.f.startsWith(month)), (j) => kmOf(j) || 0)),
  };
}

// ---------- Tema Futurista: piezas solo visuales (se ocultan en los demás temas) ----------
// Usan datos que ya existen: objetivo diario de Mi jornada, comparación del mes (Estadísticas)
// y los apuntes del mes. No cambian ningún cálculo ni guardan nada.
const ICO_CAJA = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="14" rx="3"/><path d="M16 13h2M2 10h20M6 6V4h12v2"/></svg>';

/** Anillo: limpio de hoy frente al objetivo diario (solo si hay objetivo puesto). */
function fxRing() {
  const goal = +S.cfg.objDia || 0;
  if (!goal) return '';
  const hoy = today();
  const c = cashStats(onWorkDay(S, hoy));
  const net = r2(c.in - c.out);
  const pct = Math.max(0, Math.round((net / goal) * 100));
  const len = 2 * Math.PI * 44;
  const dash = (Math.min(100, pct) / 100) * len;
  return '<div class="fx-ring" role="img" aria-label="Hoy llevas el ' + pct + ' % de tu objetivo diario de ' + eur(goal) + '">' +
    '<svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="fxrg" x1="0" x2="1"><stop offset="0" stop-color="#1f6bff"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>' +
    '<circle cx="50" cy="50" r="44" class="fx-ring-bg"/><circle cx="50" cy="50" r="44" class="fx-ring-v" stroke-dasharray="' + dash.toFixed(1) + ' ' + len.toFixed(1) + '" transform="rotate(-90 50 50)"/>' +
    '<circle cx="50" cy="50" r="36" class="fx-ring-in"/></svg><div><b>' + pct + ' %</b><small>Objetivo hoy</small></div></div>';
}

/** Línea del limpio acumulado del mes, día a día. */
function fxSpark(month) {
  const t = today();
  const days = +t.slice(8, 10);
  if (days < 2) return '';
  let acc = 0;
  const pts = [];
  for (let d = 1; d <= days; d++) {
    const f = month + '-' + String(d).padStart(2, '0');
    for (const m of S.mov) if (m.f === f) acc += m.t === 'in' ? m.i : -m.i;
    pts.push(acc);
  }
  const lo = Math.min(0, ...pts);
  const hi = Math.max(1, ...pts);
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * 300, 54 - ((v - lo) / (hi - lo || 1)) * 46]);
  const line = xy.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
  const [ex, ey] = xy[xy.length - 1];
  return '<svg class="fx-spark" viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label="Evolución del limpio del mes">' +
    '<defs><linearGradient id="fxsp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22d3ee" stop-opacity=".35"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></linearGradient></defs>' +
    '<polygon points="0,60 ' + line + ' 300,60" fill="url(#fxsp)"/><polyline points="' + line + '" class="fx-spark-l" pathLength="1"/>' +
    '<circle cx="' + ex.toFixed(1) + '" cy="' + ey.toFixed(1) + '" r="3.5" class="fx-spark-d"/></svg>';
}

/** Estado del día según Mi jornada: en servicio, terminada o sin empezar. */
function fxStatus() {
  const box = $('#fxst');
  if (!box) return;
  const hoyJ = today();
  const j = (S.jor || []).find((x) => x.f === hoyJ);
  const st = j && j.hi && !j.hf ? ['on', 'En servicio', 'desde las ' + j.hi] : j && j.hf ? ['done', 'Jornada terminada', j.hi + ' – ' + j.hf] : ['off', 'Fuera de servicio', 'Empieza tu jornada abajo'];
  const car = myCar();
  box.classList.toggle('has-car', !!car);
  if (car) {
    // Rutivo Garage: la foto del coche elegido, con el estado del día encima
    const who = (S.cfg.ln || S.cfg.nom || 'Tu nombre').toUpperCase();
    const lic = S.cfg.ls || S.cfg.lic || '';
    box.innerHTML = '<div class="gr-hero"><div class="gr-img" style="background-image:url(&quot;' + esc(car.src) + '&quot;)"></div><div class="gr-shade"></div>' +
      '<div class="gr-route" aria-hidden="true"><svg viewBox="0 0 220 70" preserveAspectRatio="none"><defs><linearGradient id="grrt" x1="0" x2="1"><stop offset="0" stop-color="#2f7bff" stop-opacity="0"/><stop offset=".5" stop-color="#2f7bff"/><stop offset="1" stop-color="#22e3d3"/></linearGradient></defs>' +
      '<path d="M0 58 C50 64 90 40 130 50 S190 62 214 40" fill="none" stroke="url(#grrt)" stroke-width="3" stroke-linecap="round"/></svg>' +
      '<svg class="gr-pin" viewBox="0 0 24 30"><path d="M12 1c-6 0-10.5 4.5-10.5 10.2C1.5 19 12 29 12 29s10.5-10 10.5-17.8C22.5 5.5 18 1 12 1z" fill="#38bdf8"/><circle cx="12" cy="11" r="4" fill="#021026"/></svg></div>' +
      '<button type="button" class="gr-drv" data-garaje aria-label="' + esc(who) + ': cambiar de coche"><span class="gr-ava">' + markSvg(42) + '</span><span class="gr-who"><b>' + esc(who) + '</b><small>' + esc(lic) + '</small></span><span class="gr-chev" aria-hidden="true">›</span></button>' +
      '<button type="button" class="gr-car-l" data-garaje aria-label="Cambiar de coche"><b>' + esc(car.name) + '</b> · ' + (car.kind === 'vtc' ? 'VTC' : 'Taxi') + (S.cfg.mat ? ' · ' + esc(String(S.cfg.mat).toUpperCase()) : '') + ' <span aria-hidden="true">✎</span></button>' +
      '<div class="gr-st ' + st[0] + '"><i></i><div><b>' + st[1] + '</b><small>' + esc(st[2]) + '</small></div></div></div>';
    return;
  }
  box.innerHTML = '<div class="fx-st"><div><b><span class="fx-dot ' + st[0] + '"></span>' + st[1] + '</b><small>' + esc(st[2]) + '</small><button type="button" class="fx-garaje" data-garaje>🚗 Elige tu coche</button></div>' +
    '<svg viewBox="0 0 160 70" aria-hidden="true"><path class="fx-route" d="M4 58 C30 58 34 36 58 40 S88 54 104 30 S132 10 150 12" pathLength="1"/><circle cx="58" cy="40" r="3"/><circle cx="104" cy="30" r="3"/>' +
    '<path class="fx-pin" d="M150 2c-5 0-9 4-9 9 0 7 9 15 9 15s9-8 9-15c0-5-4-9-9-9z"/><circle cx="150" cy="11" r="3" fill="#021026"/></svg></div>';
}

function renderMonths() {
  const current = today().slice(0, 7);
  const months = [...new Set([current, ...[...S.mov, ...S.srv, ...S.gas].map((x) => x.f.slice(0, 7))])].sort().reverse();
  const c = monthStats(current);

  const change = summary(S.mov, today()).month.change;
  fxStatus();
  $('#mes').innerHTML =
    '<div class="fx-only fx-head"><span class="fx-ttl">' + ICO_CAJA + 'Caja diaria</span>' +
    (change === null || change === undefined ? '' : '<span class="fx-chip ' + (change >= 0 ? 'up' : 'down') + '" title="Frente al mismo tramo del mes pasado">' + (change >= 0 ? '▲ +' : '▼ ') + change + ' %</span>') + '</div>' +
    '<div class="mes-top">' + '<div class="fx-only fx-ringbox">' + fxRing() + '</div><div class="mes-amt">' +
    '<div class="mut">' + monthName(current) + ': lo que llevas</div>' +
    '<div class="big">' + eur(c.in - c.out) + '</div></div></div>' +
    '<div class="fx-only">' + fxSpark(current) + '</div>' +
    statsGrid([
      [eur(c.in), 'Ingresos', 'in'],
      [eur(c.out), 'Gastos', 'out'],
      [eur(c.gas), 'Combustible'],
      [c.services, 'Servicios Transfer'],
      [eur(c.netCash), 'Neto en efectivo'],
      [eur(c.netCard), 'Neto con tarjeta'],
      [c.km ? c.km.toLocaleString('es-ES') + ' km' : '—', 'Km del mes'],
      [c.km ? eur(r2((c.in - c.out) / c.km)) + '/km' : '—', 'Beneficio por km'],
    ]);

  $('#lmes').innerHTML = months
    .map((m) => {
      const s = monthStats(m);
      return (
        '<div class="it"><div>' + monthName(m) +
        '<small>' + eur(s.in) + ' ingresos · ' + eur(s.out) + ' gastos · ' + s.services + ' servicios</small></div>' +
        '<b>' + eur(s.in - s.out) + '</b></div>'
      );
    })
    .join('');
}

function renderQuarter() {
  const current = quarterOf(today());
  const select = $('#tq');
  const keep = select.value;
  const quarters = [...new Set([current, ...S.mov.map((m) => quarterOf(m.f))])].sort().reverse();
  select.innerHTML = quarters.map((k) => '<option value="' + k + '">T' + k.slice(-1) + ' ' + k.slice(0, 4) + '</option>').join('');
  select.value = quarters.includes(keep) ? keep : current;

  const q = select.value;
  const c = cashStats(S.mov.filter((m) => quarterOf(m.f) === q));
  const iva = S.cfg.iva || 0;
  const base = baseOf(c.in, iva);
  const gas = sum(S.gas.filter((g) => quarterOf(g.f) === q), (g) => g.i);

  $('#tres').innerHTML =
    '<div class="mut">Has facturado</div><div class="big">' + eur(c.in) + '</div>' +
    statsGrid([
      [eur(c.inCard), 'En tarjeta'],
      [eur(c.inCash), 'En efectivo'],
      [eur(base), 'Base sin IVA'],
      [eur(r2(c.in - base)), 'IVA (' + iva + '%)'],
      [eur(c.out), 'Gastos', 'out'],
      [eur(gas), 'Combustible'],
    ]);
}

export function renderCaja() {
  renderTips();
  renderUpcoming();
  renderMonths();
  renderCharts();
  renderQuarter();
  renderJornada();

  const day = $('#dia').value;
  const list = onWorkDay(S, day); // con lo de madrugada de su turno (y sin lo del turno de la noche anterior)
  const c = cashStats(list);

  $('#res').innerHTML =
    '<div class="mut">Balance del día</div><div class="big">' + eur(c.in - c.out) + '</div>' +
    statsGrid([
      [eur(c.in), 'Ingresos', 'in'],
      [eur(c.out), 'Gastos', 'out'],
      [eur(c.netCash), 'Neto en efectivo'],
      [eur(c.netCard), 'Neto con tarjeta'],
    ]);

  $('#lm').innerHTML = list.length
    ? list
        .map(
          (m) =>
            '<div class="it"><div>' + esc(m.c) + '<small>' + esc(cap(m.p)) + '</small></div>' +
            '<div><b class="' + (m.t === 'in' ? 'in' : 'out') + '">' + (m.t === 'in' ? '+' : '-') + eur(m.i) + '</b>' +
            '<button class="x" data-dm="' + esc(m.id) + '" aria-label="Borrar">×</button></div></div>',
        )
        .join('')
    : '<span class="mut">Aún no hay movimientos este día. Añade el primero arriba.</span>';
}

/** Botones de concepto: visibles con «Ingreso»; marcado el que coincide con lo escrito. */
function quickConcept() {
  const income = !!document.querySelector('#fm input[name=t][value=in]:checked');
  const c = $('#mc').value.trim().toLowerCase();
  $('#mcq').hidden = !income;
  for (const b of document.querySelectorAll('[data-mcq]')) b.classList.toggle('on', b.dataset.mcq.toLowerCase() === c);
  $('#mcqn').hidden = !income || c !== 'propina';
}

export function initCaja() {
  $('#dia').value = today();
  $('#dia').onchange = renderCaja;
  $('#tq').onchange = renderQuarter;
  $('#tqsend').onclick = () => sendQuarterToAccountant($('#tq').value);

  $('#fm').onsubmit = (e) => {
    e.preventDefault();
    const checked = (name) => document.querySelector('input[name=' + name + ']:checked').value;
    const m = { id: uid(), f: $('#dia').value, t: checked('t'), p: checked('p'), i: +$('#mi').value, c: $('#mc').value.trim() };
    S.mov.push(tagNew(S, m)); // turno abierto (aunque haya cambiado el día)
    stampIncome(m); // Zonas (si está activado): hora ya, zona cuando llegue la ubicación
    save();
    $('#mi').value = '';
    $('#mc').value = '';
    quickConcept();
    renderCaja();
  };

  // Concepto rápido de un ingreso: un toque y se rellena (sin escribir). Solo con «Ingreso».
  onClick('[data-mcq]', (el) => {
    $('#mc').value = el.dataset.mcq;
    quickConcept();
    if (!$('#mi').value) $('#mi').focus();
  });
  $('#mc').addEventListener('input', quickConcept);
  for (const r of document.querySelectorAll('#fm input[name=t]')) r.addEventListener('change', quickConcept);
  quickConcept();

  onClick('[data-dm]', (el) => {
    S.mov = S.mov.filter((m) => m.id !== el.dataset.dm);
    save();
    renderCaja();
  });
}
