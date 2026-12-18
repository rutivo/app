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
import { askEndKm, closeDay } from './jornada.js';

const timeOf = (m) => (m.h ? m.h : '');

const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const dur = (h) => { const m = Math.round(h * 60); return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min'; };

const ICO = (d) => '<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg></i>';

/** Turno activo: lo acumulado desde que empezó, aunque haya pasado la medianoche. */
function shiftPanel(j) {
  const st = shiftStats(S, j);
  const goal = +S.cfg.objDia || 0;
  const pct = goal ? Math.max(0, Math.min(100, Math.round((st.ben / goal) * 100))) : 0;
  return '<div class="in-h"><b>🟢 Turno activo</b><small>desde las ' + esc(j.hi) + (j.f !== today() ? ' de ayer' : '') + ' · ' + dur(st.h || 0) + '</small></div>' +
    (st.crosses ? '<div class="in-night">🌙 Pasada la medianoche, el turno sigue: no vuelve a cero.</div>' : '') +
    (goal ? goalRoute(pct, goal) : '') +
    '<div class="in-net"><small>Acumulado del turno</small><b>' + eur(st.inc) + '</b></div>' +
    '<div class="in-two"><span class="in-chip cash">' + ICO('<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>') + '<small>Efectivo</small><b>' + eur(st.cash) + '</b></span><span class="in-chip card">' + ICO('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>') + '<small>Tarjeta</small><b>' + eur(st.card) + '</b></span></div>' +
    '<div class="in-two"><span class="in-chip srv">' + ICO('<path d="M5 17h14M6 17l1.5-6h9L18 17M8 11l1-3h6l1 3"/><circle cx="8" cy="17" r="1.6"/><circle cx="16" cy="17" r="1.6"/>') + '<small>Servicios</small><b>' + st.count + '</b></span><span class="in-chip up">' + ICO('<path d="M4 16l5-5 4 4 7-7"/><path d="M15 8h5v5"/>') + '<small>Beneficio</small><b class="' + (st.ben < 0 ? 'neg' : '') + '">' + eur(st.ben) + '</b></span></div>' +
    (goal ? '<div class="in-goal" role="img" aria-label="Objetivo: ' + pct + ' %"><small>' + (st.ben >= goal ? '🎯 Objetivo de ' + eur(goal) + ' cumplido' : '🎯 ' + pct + ' % de tu objetivo · te faltan ' + eur(goal - st.ben)) + '</small></div>' : '') +
    '<div class="in-btns"><button type="button" class="in-add" data-inadd>' + ICO('<path d="M12 5v14M5 12h14"/>') + '<span>Apuntar<small>ingreso o gasto</small></span></button>' +
    '<button type="button" class="in-end" data-inturno="fin">' + ICO('<path d="M5 21V4"/><path d="M5 4c3-2 6 2 9 0s4-1 5 0v8c-1-1-2-2-5 0s-6-2-9 0"/>') + '<span>Finalizar<small>cerrar turno</small></span></button></div>';
}

export function renderInicio() {
  const box = $('#inbal');
  if (!box) return;
  const open = openShift(S);
  box.classList.add('is-day'); // mismo estilo con y sin turno
  if (open) { box.innerHTML = shiftPanel(open); renderActivity(shiftStats(S, open).list, 'Actividad del turno'); return; }
  const d = today();
  const h = homeSummary({ ...S, mov: byWorkDay(S) }, d); // lo de madrugada de un turno de ayer cuenta ayer
  const goal = +S.cfg.objDia || 0;
  const pct = goal ? Math.max(0, Math.min(100, Math.round((h.today.net / goal) * 100))) : 0;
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
  // Coche de neón (solo contorno luminoso, sin distintivos: vale para taxi y VTC) con estela de velocidad
  const car = '<svg viewBox="0 0 124 34" aria-hidden="true"><defs>' +
    '<linearGradient id="inng" x1="0" x2="1"><stop offset="0" stop-color="#ff3cf0"/><stop offset=".45" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22e3d3"/></linearGradient>' +
    '<linearGradient id="insp" x1="0" x2="1"><stop offset="0" stop-color="#22e3d3" stop-opacity="0"/><stop offset="1" stop-color="#22e3d3" stop-opacity=".9"/></linearGradient>' +
    '<linearGradient id="inbm" x1="0" x2="1"><stop offset="0" stop-color="#bffcff" stop-opacity=".6"/><stop offset="1" stop-color="#bffcff" stop-opacity="0"/></linearGradient>' +
    '<filter id="ingl" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
    '<filter id="inub" x="-20%" y="-200%" width="140%" height="500%"><feGaussianBlur stdDeviation="2.5"/></filter></defs>' +
    '<path d="M2 13 H24 M8 18 H26 M0 23 H22" stroke="url(#insp)" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M86 16 L124 8 L124 26 Z" fill="url(#inbm)"/>' +
    '<ellipse cx="56" cy="30" rx="30" ry="2.2" fill="#22e3d3" opacity=".75" filter="url(#inub)"/>' +
    '<g filter="url(#ingl)"><path d="M27 24 L29 17.5 Q31 15.5 37 14.5 L45 8.5 Q48.5 6.5 54 6.5 L64 6.5 Q69 7 73.5 11.5 L78 13.5 Q84 14.5 85.5 18.5 L85.5 24 Z" fill="rgba(10,20,56,.55)" stroke="url(#inng)" stroke-width="1.8" stroke-linejoin="round"/>' +
    '<path d="M46.5 9.8 L54.5 8.3 L55 13.2 L42.8 13.2Z M57.3 8.3 L64.2 8.3 Q68 8.6 71.2 13.2 L57.8 13.2Z" fill="rgba(34,227,211,.12)" stroke="#7ff3ff" stroke-width="1" stroke-linejoin="round"/>' +
    '<path d="M31 19 H84" stroke="#8b5cf6" stroke-width=".8" opacity=".8"/>' +
    '<rect x="82.5" y="16" width="3.4" height="2.2" rx="1" fill="#eaffff"/><rect x="26.6" y="18" width="2.6" height="2.4" rx="1" fill="#ff3cf0"/>' +
    '<circle cx="40" cy="24" r="5" fill="#050b1a" stroke="#22e3d3" stroke-width="1.8"/><circle cx="40" cy="24" r="1.8" fill="#ff3cf0"/>' +
    '<circle cx="73" cy="24" r="5" fill="#050b1a" stroke="#22e3d3" stroke-width="1.8"/><circle cx="73" cy="24" r="1.8" fill="#ff3cf0"/></g></svg>';
  return '<div class="in-route" aria-hidden="true"><div class="in-road"><div class="in-trail" style="width:' + pos + '%"></div><div class="in-car" style="left:max(2px, calc(' + pos + '% - 78px))">' + car + '</div><div class="in-finish"><i></i><b>🏁</b></div></div>' +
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
      const j = (S.jor || []).find((x) => x.f === open.f) || {};
      if (j.kf !== undefined && j.kf !== '') { // ya tiene los km del final: resumen directo
        rerenderAll();
        toast('🏁 Turno finalizado a las ' + hm + '.');
        closeDay(open.f); // resumen del turno entero: total, efectivo, tarjeta, horas…
        return;
      }
      // Reloj parado; del tirón a Caja → Mi jornada, en «Km al terminar». Al apuntarlos sale el resumen.
      askEndKm(open.f);
      rerenderAll();
      goView('hoy');
      setTimeout(() => {
        const box = $('#jor');
        if (box) box.scrollIntoView({ block: 'start' });
        const k = $('#jkf');
        if (k) k.focus();
      }, 120);
      toast('🏁 Turno parado a las ' + hm + '. Apunta los km del cuentakilómetros y verás el resumen.');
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
