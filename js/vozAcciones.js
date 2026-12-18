// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Lo que el asistente de voz cambia en tus datos: apuntar, corregir y quitar.
//
// Todo pasa por aquí (la pantalla del asistente y el manos libres), con las
// mismas listas y el mismo guardado que la app (save → móvil y tu cuenta, con
// las reglas de Firebase: cada usuario solo escribe en lo suyo).
// Nunca se da por hecho: si no se ha podido guardar, se deshace y se dice.
import { S, save } from './store.js';
import { today, uid } from './utils.js';
import { stampIncome } from './zonasCaptura.js';
import { openShift, tagNew } from './turno.js';

const LISTS = new Set(['mov', 'huc', 'srv']);

/** Las partes de una acción del asistente (una, o dos si se cobró una parte en efectivo y otra con tarjeta). */
const itemsOf = (action) => (Array.isArray(action.items) && action.items.length ? action.items : [action.item]);

/**
 * Apunta lo que ha pedido el usuario. Devuelve `done` (para corregir o quitar
 * después) o null si no se ha podido guardar (y entonces no queda nada a medias).
 *  - mov: ingresos y gastos de la caja.
 *  - huc: la hucha.
 *  - srv: un transfer nuevo (pendiente de cobro), como al apuntarlo en Transfer.
 *  - pay: cobrar un servicio pendiente (igual que en Transfer: entra en la caja de hoy).
 *  - gasolina (action.gas): además del gasto en la caja, el ticket en Gasolina
 *    (igual que al apuntarla a mano: el ticket lleva `mid`, el gasto de la caja).
 */
export function execute(action) {
  if (action && action.list === 'pay') return payService(action);
  if (action && action.list === 'cfg') return setConfig(action.cfg);
  if (!action || !LISTS.has(action.list)) return null;
  const refs = [];
  const items = itemsOf(action).map((it) => ({ id: uid(), ...it }));
  for (const it of items) {
    S[action.list].push(action.list === 'mov' ? tagNew(S, it) : it); // turno abierto
    if (action.list === 'mov') stampIncome(it); // Zonas (si está activado)
    refs.push({ list: action.list, id: it.id });
    if (action.gas && action.list === 'mov') {
      const g = { id: uid(), mid: it.id, f: it.f, i: it.i, l: +action.gas.l || 0, p: it.p, s: String(action.gas.s || '').slice(0, 60) };
      if (['gasolina', 'diesel', 'glp', 'electrica'].includes(action.gas.ty)) g.ty = action.gas.ty;
      S.gas.push(g);
      refs.push({ list: 'gas', id: g.id });
    }
  }
  if (!save()) {
    // Ni en el móvil ni en la cuenta: se quita para no dar por apuntado algo que se perdería
    for (const r of refs) S[r.list] = S[r.list].filter((x) => x.id !== r.id);
    return null;
  }
  return { list: action.list, refs, items: items.map(({ id, ...x }) => x), gas: !!action.gas, at: Date.now() };
}

/** Ajustes que el asistente puede cambiar tras confirmar (solo el objetivo diario). No se «deshace» como un apunte. */
function setConfig(cfg) {
  const e = cfg && Math.round(+cfg.objDia);
  if (!(e >= 1 && e <= 2000)) return null;
  const prev = S.cfg.objDia;
  S.cfg.objDia = e;
  if (!save()) { S.cfg.objDia = prev; return null; }
  return { list: 'cfg', refs: [], items: [], noUndo: true, at: Date.now() };
}

/** Cobrar un servicio pendiente: queda cobrado y el cobro entra en la caja de hoy (como en Transfer). */
function payService({ id, p }) {
  const s = S.srv.find((x) => x.id === id);
  if (!s || s.p !== 'pendiente' || !['efectivo', 'tarjeta'].includes(p)) return null;
  const m = { id: uid(), f: today(), t: 'in', p, i: s.i, c: 'Transfer: ' + (s.cl || s.pa || '') };
  S.mov.push(tagNew(S, m));
  s.p = p;
  s.mid = m.id;
  if (!save()) {
    S.mov = S.mov.filter((x) => x.id !== m.id);
    s.p = 'pendiente';
    delete s.mid;
    return null;
  }
  return { list: 'pay', srv: id, refs: [{ list: 'mov', id: m.id }], items: [{ t: 'in', p, i: s.i, c: m.c }], at: Date.now() };
}

/** ¿Sigue existiendo lo apuntado? (puede haberse borrado a mano o desde otro móvil). */
export const stillThere = (done) => !!done && done.refs.every((r) => S[r.list].some((x) => x.id === r.id));

/**
 * Corrige lo último apuntado: importe (`i`) y/o forma de pago (`p`), o si era
 * ingreso o gasto (`t`). Solo cuando se apuntó una sola cosa. Devuelve el nuevo
 * `done` o null si no se pudo.
 */
export function amend(done, changes) {
  if (!stillThere(done) || done.items.length !== 1) return null;
  const before = done.refs.map((r) => ({ r, old: { ...S[r.list].find((x) => x.id === r.id) } }));
  if (done.list === 'srv') return null; // un transfer se corrige en su pantalla
  const sv = done.list === 'pay' && S.srv.find((x) => x.id === done.srv);
  const svOld = sv && { p: sv.p };
  for (const { r } of before) {
    const x = S[r.list].find((y) => y.id === r.id);
    if (changes.i != null && done.list !== 'pay') x.i = changes.i;
    if (changes.p) x.p = changes.p;
    if (changes.t && r.list === 'mov' && done.list !== 'pay') x.t = changes.t;
  }
  if (sv && changes.p) sv.p = changes.p; // «no, con tarjeta»: el servicio también
  if (!save()) {
    for (const { r, old } of before) {
      const k = S[r.list].findIndex((y) => y.id === r.id);
      if (k >= 0) S[r.list][k] = old;
    }
    if (sv) sv.p = svOld.p;
    return null;
  }
  return { ...done, items: [{ ...done.items[0], ...changes }], at: Date.now() };
}

/** Quita lo último apuntado (con todas sus partes). true si se ha quitado y guardado. */
export function undo(done) {
  if (!stillThere(done)) return false;
  const kept = {};
  for (const r of done.refs) {
    kept[r.list] = kept[r.list] || S[r.list];
    S[r.list] = S[r.list].filter((x) => x.id !== r.id);
  }
  // Deshacer un cobro: el servicio vuelve a «pendiente de cobro»
  const sv = done.list === 'pay' && S.srv.find((x) => x.id === done.srv);
  const svOld = sv && { p: sv.p, mid: sv.mid };
  if (sv) { sv.p = 'pendiente'; delete sv.mid; }
  if (!save()) {
    Object.assign(S, kept);
    if (sv) Object.assign(sv, svOld);
    return false;
  }
  return true;
}

/**
 * «Empieza / termina la jornada» por voz: lo mismo que los botones «Ahora» de Mi jornada
 * (hora de hoy en la jornada de hoy; la crea si no existe). `set` = 'hi' o 'hf'.
 * Nunca pisa una hora ya puesta. Devuelve la hora guardada, o null si no se pudo guardar.
 */
export function jornadaNow(set, hm, day = today()) {
  if (set !== 'hi' && set !== 'hf' || !/^\d\d:\d\d$/.test(String(hm))) return null;
  S.jor = S.jor || [];
  const open = openShift(S);
  if (set === 'hi' && open) return null; // ya hay un turno abierto (aunque empezara ayer)
  if (set === 'hf' && open) day = open.f; // terminar: el turno abierto, aunque empezara ayer
  let j = S.jor.find((x) => x && x.f === day);
  const created = !j;
  if (created) { j = { id: uid(), f: day }; S.jor.push(j); }
  if (j[set]) return null;
  j[set] = hm;
  if (!save()) { // sin espacio: se deshace para no dejarlo a medias
    delete j[set];
    if (created) S.jor.splice(S.jor.indexOf(j), 1);
    return null;
  }
  return hm;
}
