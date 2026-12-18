// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// SELECTOR DE USUARIO: el titular, sin salir de su cuenta, ve la app «como» uno de sus trabajadores.
// Cómo se evita mezclar datos:
//  1. Antes de cambiar, se sube lo tuyo y tu sincronización se pausa (cloud.js).
//  2. Lo tuyo se guarda aparte en memoria (stash) y en el móvil NO se toca (store.js no escribe nada).
//  3. S pasa a tener la caja y las jornadas del trabajador, leídas de SU cuenta (con permiso, por las reglas).
//  4. Cada «guardar» se revisa aquí: lo NUEVO se sube a la cuenta del trabajador si tienes el permiso
//     «apuntar»; lo que ya tenía no se borra ni se cambia (eso solo lo hace él). Sin permiso: solo ver.
//  5. Al volver a tu perfil, S vuelve a ser exactamente lo tuyo y tu sincronización sigue.
// No es suplantar a nadie: tu sesión sigue siendo la tuya y Firebase comprueba cada lectura y escritura.
import { S, setGuest } from './store.js';
import { flush, pauseSync, resumeSync } from './cloud.js';
import { guestChanges, mergeRecords, shardKeys } from './equipo.js';
import { toast } from './dom.js';
import { today } from './utils.js';

const LISTS = ['mov', 'srv', 'fac', 'gas', 'huc', 'prv', 'jor'];
const clone = (x) => JSON.parse(JSON.stringify(x));
let cur = null; // {uid, name, can, stash, snap:{mov,jor}, mine:Set}
let fb = null;
let rerender = () => {};
let busy = false;
const listeners = new Set();
const notify = () => { for (const f of listeners) try { f(currentProfile()); } catch { /* nada */ } };

/** Perfil a la vista: null = el tuyo (administrador); si no, {uid, name, can}. */
export const currentProfile = () => (cur ? { uid: cur.uid, name: cur.name, can: cur.can } : null);
export const onProfileChange = (fn) => listeners.add(fn);
export const switching = () => busy;

export function initPerfil(rr) { rerender = rr; }

/** Desde hace 2 años hasta hoy (lo que se lee del trabajador). */
function window2y() {
  const to = today();
  const d = new Date(to + 'T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - 23, 1);
  return { from: d.toISOString().slice(0, 10), to };
}

/**
 * Pasa a ver a un trabajador `m` ({uid, n, a, pm}). Lanza un error si no se pueden leer sus datos
 * (sin conexión, inactivo o sin permiso); entonces todo sigue como estaba.
 */
export async function enterProfile(m) {
  if (busy) return false;
  if (cur && cur.uid === m.uid) { updateProfile(m); return true; }
  busy = true;
  notify();
  try {
    fb = fb || (await import('./backend/firebase.js'));
    if (!cur) { await flush(); await pauseSync(); }
    let data;
    try {
      const { from, to } = window2y();
      data = await fb.teamWorkerData(m.uid, shardKeys(from, to));
    } catch (e) {
      if (!cur) resumeSync();
      throw e;
    }
    const stash = cur ? cur.stash : clone(S);
    cur = { uid: m.uid, name: (m.n + (m.a ? ' ' + m.a : '')).trim(), can: canWriteFor(m), wait: waitsConsent(m), stash, snap: clone(data), mine: new Set() };
    for (const k of LISTS) S[k] = [];
    S.mov = clone(data.mov);
    S.jor = clone(data.jor);
    S.cli = {};
    S.cfg = clone(stash.cfg);
    setGuest({ save: guestSave });
    document.body.classList.add('perfil-otro');
    return true;
  } finally {
    busy = false;
    rerender();
    notify();
  }
}

/** ¿Puedes apuntar por este trabajador? Con el permiso «apuntar» y su «sí» (ok: null = reglas antiguas, que no lo piden). */
export const canWriteFor = (m) => !!(m && m.pm && m.pm.apuntar) && m.ok !== false;
/** Le diste el permiso pero él aún no lo ha aceptado en su app. */
export const waitsConsent = (m) => !!(m && m.pm && m.pm.apuntar) && m.ok === false;

/** Cambiaron sus permisos o su nombre (Equipo): se aplican ya al perfil que estás viendo. */
export function updateProfile(m) {
  if (!cur || !m || cur.uid !== m.uid) return;
  const can = canWriteFor(m);
  const name = (m.n + (m.a ? ' ' + m.a : '')).trim();
  cur.wait = waitsConsent(m);
  if (can === cur.can && name === cur.name) return;
  cur.can = can;
  cur.name = name;
  notify();
}

/** Vuelve a tu perfil: lo tuyo, tal cual estaba, y tu sincronización sigue. */
export function exitProfile() {
  if (!cur) return;
  const { stash } = cur;
  cur = null;
  setGuest(null);
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, stash);
  document.body.classList.remove('perfil-otro');
  resumeSync();
  rerender();
  notify();
}

let queue = Promise.resolve();
/** Cada «guardar» mientras ves a un trabajador. */
function guestSave() {
  const c = cur;
  if (!c) return true;
  const ch = guestChanges(c.snap, S, c.mine);
  const any = ch.add.mov.length || ch.add.jor.length;
  const undo = () => { S.mov = clone(c.snap.mov); S.jor = clone(c.snap.jor); };
  if (!c.can) {
    if (any || ch.blocked.length) {
      undo();
      setTimeout(rerender);
      toast(c.wait ? '⏳ ' + c.name + ' aún no ha aceptado que apuntes por él. Lo acepta en su app, en Equipo.' : '👁️ Estás viendo a ' + c.name + ': solo ver. Para apuntar por él, actívalo en Equipo → Permisos.');
    }
    return true;
  }
  if (ch.blocked.length) {
    // Lo que ya tenía vuelve a estar como estaba (no se borra ni se cambia desde aquí)
    for (const b of ch.blocked) {
      const orig = c.snap[b.k].find((x) => x.id === b.id);
      S[b.k] = S[b.k].filter((x) => x.id !== b.id).concat(orig ? [clone(orig)] : []);
    }
    setTimeout(rerender);
    toast('Borrar o cambiar lo que ya tenía apuntado solo puede hacerlo ' + c.name + '.');
  }
  if (!any) return true;
  for (const k of ['mov', 'jor']) for (const x of ch.add[k]) c.mine.add(x.id);
  const add = clone(ch.add);
  queue = queue.then(async () => {
    try {
      await fb.teamWorkerWrite(c.uid, add);
      for (const k of ['mov', 'jor']) c.snap[k] = mergeRecords(c.snap[k], add[k]);
    } catch {
      if (cur !== c) return;
      const ids = new Set([...add.mov, ...add.jor].map((x) => x.id));
      for (const k of ['mov', 'jor']) S[k] = S[k].filter((x) => !ids.has(x.id) || c.snap[k].some((y) => y.id === x.id)).map((x) => (ids.has(x.id) ? clone(c.snap[k].find((y) => y.id === x.id)) : x));
      rerender();
      toast('⚠️ No se pudo apuntar en la cuenta de ' + c.name + ' (sin conexión o sin permiso). No se ha guardado.');
    }
  });
  return true;
}

/** Espera a que se suba lo apuntado por el trabajador (para pruebas y antes de volver). */
export const settled = () => queue;
