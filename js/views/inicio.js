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
  if (open) { box.innerHTML = shiftPanel(open); renderActivity(shiftStats(S, open).list, 'Actividad del turno'); return; }
  const d = today();
  const h = homeSummary({ ...S, mov: byWorkDay(S) }, d); // lo de madrugada de un turno de ayer cuenta ayer
  const goal = +S.cfg.objDia || 0;
  const pct = goal ? Math.max(0, Math.min(100, Math.round((h.today.net / goal) * 100))) : 0;
  box.innerHTML =
    '<div class="in-h"><b>Hoy</b><small>' + new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }) + '</small></div>' +
    '<div class="in-net"><small>Beneficio</small><b class="' + (h.today.net < 0 ? 'neg' : '') + '">' + eur(h.today.net) + '</b></div>' +
    '<div class="in-two"><span><small>Ingresos</small><b>' + eur(h.today.inc) + '</b></span><span><small>Gastos</small><b>' + eur(h.today.out) + '</b></span></div>' +
    (goal
      ? '<div class="in-goal" role="img" aria-label="Objetivo diario: ' + pct + ' %"><div class="in-bar"><i style="width:' + pct + '%"></i></div><small>' + (h.today.net >= goal ? '🎯 Objetivo de ' + eur(goal) + ' cumplido' : '🎯 ' + pct + ' % de tu objetivo · te faltan ' + eur(goal - h.today.net)) + '</small></div>'
      : '<button type="button" class="in-link" data-inobj>🎯 Ponte un objetivo diario</button>') +
    '<button type="button" class="in-add" data-inadd>＋ Apuntar ingreso o gasto</button>' +
    (forgottenShift(S) ? '<div class="in-night">⚠️ Tienes un turno sin finalizar del ' + esc(forgottenShift(S).f.split('-').reverse().join('/')) + '. Ponle la hora de terminar en Caja → Mi jornada.</div>' : '') +
    '<button type="button" class="in-start" data-inturno="inicio">▶️ Iniciar turno</button>';
  renderActivity(onWorkDay(S, d), 'Actividad de hoy');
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
