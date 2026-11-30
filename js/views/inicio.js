// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Pantalla «Inicio»: el día de un vistazo. Solo lo esencial y con los datos de la Caja (S.mov):
//  - Hoy: ingresos, gastos y beneficio (ingresos − gastos), objetivo diario y botón para apuntar.
//  - Rutivo Predict, próximos servicios y la actividad reciente (las piezas que ya existían).
// No calcula nada nuevo: reutiliza homeSummary (el mismo de Predict) y no cambia ningún dato.
import { $, onClick } from '../dom.js';
import { homeSummary } from '../mejorJornada.js';
import { goView } from '../nav.js';
import { S } from '../store.js';
import { esc, eur, today } from '../utils.js';

const timeOf = (m) => (m.h ? m.h : '');

export function renderInicio() {
  const box = $('#inbal');
  if (!box) return;
  const d = today();
  const h = homeSummary(S, d);
  const goal = +S.cfg.objDia || 0;
  const pct = goal ? Math.max(0, Math.min(100, Math.round((h.today.net / goal) * 100))) : 0;
  box.innerHTML =
    '<div class="in-h"><b>Hoy</b><small>' + new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }) + '</small></div>' +
    '<div class="in-net"><small>Beneficio</small><b class="' + (h.today.net < 0 ? 'neg' : '') + '">' + eur(h.today.net) + '</b></div>' +
    '<div class="in-two"><span><small>Ingresos</small><b>' + eur(h.today.inc) + '</b></span><span><small>Gastos</small><b>' + eur(h.today.out) + '</b></span></div>' +
    (goal
      ? '<div class="in-goal" role="img" aria-label="Objetivo diario: ' + pct + ' %"><div class="in-bar"><i style="width:' + pct + '%"></i></div><small>' + (h.today.net >= goal ? '🎯 Objetivo de ' + eur(goal) + ' cumplido' : '🎯 ' + pct + ' % de tu objetivo · te faltan ' + eur(goal - h.today.net)) + '</small></div>'
      : '<button type="button" class="in-link" data-inobj>🎯 Ponte un objetivo diario</button>') +
    '<button type="button" class="in-add" data-inadd>＋ Apuntar ingreso o gasto</button>';

  const act = $('#inact');
  if (!act) return;
  const mov = (S.mov || []).filter((m) => m && m.f === d).slice(-5).reverse();
  act.innerHTML = '<div class="in-h"><b>Actividad de hoy</b><button type="button" class="in-link" data-gotab="hoy">Ver Caja ›</button></div>' +
    (mov.length ? '<ul class="in-list">' + mov.map((m) => '<li><span>' + (m.t === 'in' ? '⬆️' : '⬇️') + ' ' + esc(m.c || (m.t === 'in' ? 'Ingreso' : 'Gasto')) + (timeOf(m) ? ' <small>' + esc(timeOf(m)) + '</small>' : '') + '</span><b class="' + (m.t === 'in' ? 'pos' : 'neg') + '">' + (m.t === 'in' ? '+' : '−') + eur(m.i) + '</b></li>').join('') + '</ul>'
      : '<p class="mut">Todavía no has apuntado nada hoy.</p>');
}

export function initInicio() {
  // «Apuntar»: a la Caja, con el importe listo para escribir
  onClick('[data-inadd]', () => { goView('hoy'); setTimeout(() => { const i = $('#mi'); if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); } }, 80); });
  onClick('[data-inobj]', () => { goView('hoy'); setTimeout(() => { const j = $('#jor'); if (j) j.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 80); });
}
