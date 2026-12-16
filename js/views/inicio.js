// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Pantalla «Inicio»: el día de un vistazo. Solo lo esencial y con los datos de la Caja (S.mov):
//  - Hoy: ingresos, gastos y beneficio (ingresos − gastos), objetivo diario y botón para apuntar.
//  - Rutivo Predict, próximos servicios y la actividad reciente (las piezas que ya existían).
// No calcula nada nuevo: reutiliza homeSummary (el mismo de Predict) y no cambia ningún dato.
import { $, onClick, toast } from '../dom.js';
import { homeSummary } from '../mejorJornada.js';
import { goView } from '../nav.js';
import { S } from '../store.js';
import { esc, eur, today } from '../utils.js';
import { byWorkDay, forgottenShift, onWorkDay, openShift, shiftStats } from '../turno.js';
import { jornadaNow } from '../vozAcciones.js';
import { closeDay } from './jornada.js';

const timeOf = (m) => (m.h ? m.h : '');

const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const dur = (h) => { const m = Math.round(h * 60); return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min'; };

/** Turno activo: lo acumulado desde que empezó, aunque haya pasado la medianoche. */
function shiftPanel(j) {
  const st = shiftStats(S, j);
  const goal = +S.cfg.objDia || 0;
  const pct = goal ? Math.max(0, Math.min(100, Math.round((st.ben / goal) * 100))) : 0;
  return '<div class="in-h"><b>🟢 Turno activo</b><small>desde las ' + esc(j.hi) + (j.f !== today() ? ' de ayer' : '') + ' · ' + dur(st.h || 0) + '</small></div>' +
    (st.crosses ? '<div class="in-night">🌙 Pasada la medianoche, el turno sigue: no vuelve a cero.</div>' : '') +
    '<div class="in-net"><small>Acumulado del turno</small><b>' + eur(st.inc) + '</b></div>' +
    '<div class="in-two"><span><small>Efectivo</small><b>' + eur(st.cash) + '</b></span><span><small>Tarjeta</small><b>' + eur(st.card) + '</b></span></div>' +
    '<div class="in-two"><span><small>Servicios</small><b>' + st.count + '</b></span><span><small>Beneficio (− gastos)</small><b class="' + (st.ben < 0 ? 'neg' : '') + '">' + eur(st.ben) + '</b></span></div>' +
    (goal ? '<div class="in-goal" role="img" aria-label="Objetivo: ' + pct + ' %"><div class="in-bar"><i style="width:' + pct + '%"></i></div><small>' + (st.ben >= goal ? '🎯 Objetivo de ' + eur(goal) + ' cumplido' : '🎯 ' + pct + ' % de tu objetivo · te faltan ' + eur(goal - st.ben)) + '</small></div>' : '') +
    '<button type="button" class="in-add" data-inadd>＋ Apuntar ingreso o gasto</button>' +
    '<button type="button" class="in-end" data-inturno="fin">🏁 Finalizar turno</button>';
}

export function renderInicio() {
  const box = $('#inbal');
  if (!box) return;
  const open = openShift(S);
  box.classList.toggle('is-day', !open);
  if (open) { box.innerHTML = shiftPanel(open); renderActivity(shiftStats(S, open).list, 'Actividad del turno'); return; }
  const d = today();
  const h = homeSummary({ ...S, mov: byWorkDay(S) }, d); // lo de madrugada de un turno de ayer cuenta ayer
  const goal = +S.cfg.objDia || 0;
  const pct = goal ? Math.max(0, Math.min(100, Math.round((h.today.net / goal) * 100))) : 0;
  const ICO = (d) => '<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg></i>';
  box.innerHTML =
    '<div class="in-h"><b>Hoy</b><small>' + new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }) + '</small></div>' +
    (goal ? goalRoute(pct, goal) : '') +
    '<div class="in-net"><small>Beneficio</small><b class="' + (h.today.net < 0 ? 'neg' : '') + '">' + eur(h.today.net) + '</b></div>' +
    '<div class="in-two"><span class="in-chip up">' + ICO('<path d="M12 19V5M6 11l6-6 6 6"/>') + '<small>Ingresos</small><b>' + eur(h.today.inc) + '</b></span><span class="in-chip down">' + ICO('<path d="M12 5v14M6 13l6 6 6-6"/>') + '<small>Gastos</small><b>' + eur(h.today.out) + '</b></span></div>' +
    (goal
      ? '<div class="in-goal" role="img" aria-label="Objetivo diario: ' + pct + ' %"><small>' + (h.today.net >= goal ? '🎯 Objetivo de ' + eur(goal) + ' cumplido' : '🎯 ' + pct + ' % de tu objetivo · te faltan ' + eur(goal - h.today.net)) + '</small></div>'
      : '<button type="button" class="in-link" data-inobj>🎯 Ponte un objetivo diario</button>') +
    (forgottenShift(S) ? '<div class="in-night">⚠️ Tienes un turno sin finalizar del ' + esc(forgottenShift(S).f.split('-').reverse().join('/')) + '. Ponle la hora de terminar en Caja → Mi jornada.</div>' : '') +
    '<div class="in-btns"><button type="button" class="in-add" data-inadd>' + ICO('<path d="M12 5v14M5 12h14"/>') + '<span>Apuntar<small>ingreso o gasto</small></span></button>' +
    '<button type="button" class="in-start" data-inturno="inicio">' + ICO('<path d="M12 3v8"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/>') + '<span>Iniciar turno<small>empezar jornada</small></span></button></div>';
  renderActivity(onWorkDay(S, d), 'Actividad de hoy');
}

/** Ruta al objetivo: un coche (sin distintivos: vale para taxi y VTC) avanza de la salida a la meta. */
function goalRoute(pct, goal) {
  const pos = Math.min(Math.max(pct, 4), 90);
  const car = '<svg viewBox="0 0 96 30" aria-hidden="true"><defs><linearGradient id="inrb" x1="0" x2="1"><stop offset="0" stop-color="#9ff6ff" stop-opacity=".55"/><stop offset="1" stop-color="#9ff6ff" stop-opacity="0"/></linearGradient><linearGradient id="inrc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#c9d8ee"/></linearGradient></defs>' +
    '<path d="M61 13 L96 5 L96 23 Z" fill="url(#inrb)"/><path d="M3 21 L5 14.5 Q7 12.5 13 11.5 L21 5.5 Q24.5 3.5 30 3.5 L40 3.5 Q45 4 49.5 8.5 L54 10.5 Q60 11.5 61.5 15.5 L61.5 21 Z" fill="url(#inrc)" stroke="#22e3d3" stroke-width="1.1" stroke-linejoin="round"/>' +
    '<path d="M22.5 6.8 L30.5 5.3 L31 10.2 L18.8 10.2Z M33.3 5.3 L40.2 5.3 Q44 5.6 47.2 10.2 L33.8 10.2Z" fill="#0b1a3a"/><rect x="58.5" y="13" width="3" height="2.2" rx="1" fill="#eaffff"/><rect x="2.8" y="15" width="2.4" height="2.4" rx="1" fill="#ff3b5c"/>' +
    '<circle cx="16" cy="21" r="5" fill="#0a1330" stroke="#22e3d3" stroke-width="1.6"/><circle cx="16" cy="21" r="1.8" fill="#9ff6ff"/><circle cx="49" cy="21" r="5" fill="#0a1330" stroke="#22e3d3" stroke-width="1.6"/><circle cx="49" cy="21" r="1.8" fill="#9ff6ff"/></svg>';
  return '<div class="in-route" aria-hidden="true"><div class="in-road"><div class="in-trail" style="width:' + pos + '%"></div><div class="in-car" style="left:max(6px, calc(' + pos + '% - 62px))">' + car + '</div><div class="in-finish"><i></i><b>🏁</b></div></div>' +
    '<div class="in-rl"><span>Salida</span><span class="in-pct">' + pct + ' %</span><span>Meta · ' + eur(goal) + '</span></div></div>';
}

function renderActivity(list, title) {
  const act = $('#inact');
  if (!act) return;
  const mov = list.slice(-5).reverse();
  act.innerHTML = '<div class="in-h"><b>' + title + '</b><button type="button" class="in-link" data-gotab="hoy">Ver Caja ›</button></div>' +
    (mov.length ? '<ul class="in-list">' + mov.map((m) => '<li><span>' + (m.t === 'in' ? '⬆️' : '⬇️') + ' ' + esc(m.c || (m.t === 'in' ? 'Ingreso' : 'Gasto')) + (timeOf(m) ? ' <small>' + esc(timeOf(m)) + '</small>' : '') + '</span><b class="' + (m.t === 'in' ? 'pos' : 'neg') + '">' + (m.t === 'in' ? '+' : '−') + eur(m.i) + '</b></li>').join('') + '</ul>'
      : '<p class="mut">Todavía no has apuntado nada hoy.</p>');
}

let rerenderAll = () => {};
export function initInicio(rerender) {
  if (rerender) rerenderAll = rerender;
  onClick('[data-inturno]', (el) => {
    const fin = el.dataset.inturno === 'fin';
    const open = openShift(S);
    const hm = hhmm(new Date());
    if (fin) {
      if (!open || !jornadaNow('hf', hm)) return toast('No se pudo finalizar el turno. Prueba en Caja → Mi jornada.');
      rerenderAll();
      toast('🏁 Turno finalizado a las ' + hm + '.');
      closeDay(open.f); // resumen del turno entero: total, efectivo, tarjeta, horas…
      return;
    }
    if (!jornadaNow('hi', hm)) return toast(open ? 'Ya tienes un turno abierto.' : 'No se pudo iniciar el turno.');
    rerenderAll();
    // Del tirón: a Caja → Mi jornada, con la hora ya puesta (se puede cambiar) y listo para escribir los km
    goView('hoy');
    setTimeout(() => {
      const j = $('#jor');
      if (j) j.scrollIntoView({ block: 'start' });
      const k = $('#jki');
      if (k && !k.value) k.focus();
    }, 120);
    toast('▶️ Turno iniciado a las ' + hm + '. Apunta los km del cuentakilómetros (y cambia la hora si empezaste antes).');
  });
  // Con un turno abierto, el tiempo trabajado se va actualizando
  setInterval(() => { if (document.visibilityState === 'visible' && openShift(S) && document.querySelector('#v-in.on')) renderInicio(); }, 60000);
  // «Apuntar»: a la Caja, con el importe listo para escribir
  onClick('[data-inadd]', () => { goView('hoy'); setTimeout(() => { const i = $('#mi'); if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); } }, 80); });
  onClick('[data-inobj]', () => { goView('hoy'); setTimeout(() => { const j = $('#jor'); if (j) j.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 80); });
}
