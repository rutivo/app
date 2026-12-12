// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Barra «👤 USUARIO ACTUAL: …» y selector de usuario (titular con equipo), y permisos en la app del
// trabajador (lo que su titular le deja ver: Servicios, Facturas, Análisis). Ver js/perfil.js.
import { accountsEnabled } from './cuenta.js';
import { $, bottomSheet, onClick, toast } from '../dom.js';
import { S } from '../store.js';
import { esc } from '../utils.js';
import { canWriteFor, currentProfile, enterProfile, exitProfile, onProfileChange, switching, updateProfile, waitsConsent } from '../perfil.js';

const MEMBERS = 'equipoMiembros'; // [{uid, n, a, on, pm}] de tu equipo (para pintar al momento)
const INVITES = 'equipoInvitaciones'; // [{n, a, e}] invitaciones aún sin aceptar (para decirlo en el selector)
const PERMS = 'equipoPermisos'; // en la app del trabajador: lo que su titular le ha quitado {srv, fac, an}
let go = () => {};
let fb = null;
let openWorkerBilling = () => {};

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } };
const name = (m) => (m.n + (m.a ? ' ' + m.a : '')).trim();
const me = () => (S.cfg && S.cfg.nom ? S.cfg.nom.trim().split(/\s+/)[0] : '') || 'Yo';

/** Guarda la lista de tu equipo (la llama Equipo al leerla de la nube). */
export function cacheMembers(list) {
  write(MEMBERS, (list || []).map((m) => ({ uid: m.uid, n: m.n, a: m.a || '', on: !!m.on, pm: m.pm || {}, ok: m.ok === undefined ? null : m.ok })));
  const p = currentProfile();
  const m = p && (list || []).find((x) => x.uid === p.uid);
  if (m && m.on) updateProfile(m);
  else if (p && !m) { exitProfile(); toast('Ese trabajador ya no está en tu equipo: vuelves a tu perfil.'); }
  paintBar();
}

/** Guarda tus invitaciones pendientes (las lee Equipo y el selector). */
export function cacheInvites(list) {
  write(INVITES, (list || []).filter((v) => !v.exp || v.exp > Date.now()).map((v) => ({ n: v.n, a: v.a || '', e: v.e })));
}

/** En la app del trabajador: oculta lo que su titular no le deja ver (si está en algún equipo activo). */
export function applyWorkerPerms(teams) {
  const off = { srv: false, fac: false, an: false };
  for (const t of teams || []) if (t.on && t.pm) for (const k of Object.keys(off)) if (t.pm[k] === false) off[k] = true;
  write(PERMS, off);
  paintPerms();
}
function paintPerms() {
  const off = read(PERMS, {});
  for (const k of ['srv', 'fac', 'an']) document.body.classList.toggle('sin-' + k, !!off[k]);
  const v = document.querySelector('.v.on');
  const hidden = (off.srv && v && /^v-(tr|pa)$/.test(v.id)) || (off.fac && v && v.id === 'v-fa') || (off.an && v && v.id === 'v-an');
  if (hidden) go('in');
}

/**
 * El selector está en Más («🔄 Cambiar de usuario», si tienes trabajadores). Arriba solo sale la barra
 * mientras ves a un trabajador (naranja, con su nombre y «Mi perfil»): así nunca te confundes de usuario.
 */
export function paintBar() {
  const bar = $('#perfilbar');
  if (!bar) return;
  const p = currentProfile();
  const members = read(MEMBERS, []);
  const item = $('#masperfil');
  if (item) {
    item.hidden = !p && !accountsEnabled(); // con cuenta, siempre a mano (aunque aún no tengas trabajadores)
    $('#masperfilsub').textContent = 'Usuario actual: ' + (p ? p.name : me() + ' (administrador)') + ' · ' +
      (members.length ? members.length + (members.length === 1 ? ' trabajador' : ' trabajadores') : 'aún sin trabajadores');
  }
  if (!p) { bar.hidden = true; return; }
  bar.hidden = false;
  bar.classList.toggle('otro', !!p);
  bar.innerHTML = '<button type="button" class="perfil-btn" id="perfilbtn" aria-haspopup="dialog">' +
    '<span class="pf-ico">' + (p ? '👤' : '👑') + '</span><span class="pf-txt"><small>USUARIO ACTUAL</small><b>' + esc((p ? p.name : me()).toUpperCase()) + '</b>' + (p ? '<i class="pf-tag">' + (p.can ? '✏️ puedes apuntar por él' : '👁️ solo ver') + '</i>' : '') + '</span>' +
    '<span class="pf-car">▾</span></button>' +
    (p ? '<button type="button" class="perfil-back" data-pf="">↩️ Mi perfil</button>' : '') +
    (switching() ? '<span class="pf-wait">⏳</span>' : '');
}

async function backend() { if (!fb) fb = await import('../backend/firebase.js'); return fb; }

/** Lee tu equipo y tus equipos de la nube (en segundo plano, al entrar). */
async function refresh() {
  if (!accountsEnabled()) return;
  try {
    await backend();
    const [members, teams, invites] = await Promise.all([fb.teamMembers().catch(() => null), fb.myTeams().catch(() => null), fb.teamInvites().catch(() => null)]);
    if (invites) cacheInvites(invites);
    if (members) cacheMembers(members);
    if (teams) applyWorkerPerms(teams);
  } catch { /* sin conexión o reglas antiguas: se queda lo guardado */ }
}

function openSheet() {
  const p = currentProfile();
  const members = read(MEMBERS, []);
  const item = (uid, label, sub, on, disabled) => '<button type="button" class="pf-item' + (on ? ' on' : '') + '" data-pf="' + esc(uid) + '"' + (disabled ? ' disabled' : '') + '><b>' + label + '</b><small>' + sub + '</small></button>';
  const sheet = bottomSheet('<h2>👥 Cambiar de usuario</h2><div class="pf-list">' +
    item('', '👑 ' + esc(me()), 'Administrador · tu perfil', !p, false) +
    members.map((m) => item(m.uid, '👤 ' + esc(name(m)), m.on ? (canWriteFor(m) ? 'Activo · puedes apuntar por él' : waitsConsent(m) ? 'Activo · solo ver (falta que acepte que apuntes por él)' : 'Activo · solo ver') : 'Inactivo · actívalo en Equipo', p && p.uid === m.uid, !m.on)).join('') +
    read(INVITES, []).map((v) => '<div class="pf-item pf-pend"><b>⏳ ' + esc(name(v)) + '</b><small>Invitación pendiente: saldrá aquí cuando la acepte (' + esc(v.e) + ')</small></div>').join('') +
    '</div>' + (members.length ? '' : '<p class="mut">Aún no tienes trabajadores en tu equipo. Añade uno: cuando acepte la invitación, podrás cambiar a su usuario desde aquí.</p>') + '<h3>Administrar</h3><div class="pf-admin">' +
    '<button type="button" class="sec" data-pfgo="add">➕ Añadir usuario</button>' +
    '<button type="button" class="sec" data-pfgo="edit">✏️ Editar, activar o desactivar</button>' +
    '<button type="button" class="sec" data-pfgo="perm">🔐 Gestionar permisos</button>' +
    '<button type="button" class="sec" data-pfgo="fact">📊 Facturación individual</button>' +
    (p ? '<button type="button" data-pf="">↩️ Volver a mi perfil de administrador</button>' : '') +
    '</div><button type="button" class="sec" data-close>Cerrar</button>');
  sheet.dataset.pfsheet = '1';
}
const closeSheet = () => { const s = document.querySelector('.bsheet[data-pfsheet] [data-close]'); if (s) s.click(); };

async function choose(uid) {
  closeSheet();
  if (!uid) { if (currentProfile()) { exitProfile(); toast('👑 De vuelta a tu perfil.'); } return; }
  const m = read(MEMBERS, []).find((x) => x.uid === uid);
  if (!m) return;
  try {
    await enterProfile(m);
    const v = document.querySelector('.v.on');
    if (!v || !/^v-(in|hoy|an|eq|mas)$/.test(v.id)) go('in');
    toast('👤 Ahora ves a ' + name(m) + (canWriteFor(m) ? ' (puedes apuntar por él).' : waitsConsent(m) ? ' (solo ver: aún no ha aceptado que apuntes por él).' : ' (solo ver).'));
  } catch (e) {
    toast(e && e.code === 'permission-denied' ? 'No puedes ver a ' + name(m) + ': está inactivo o ha salido del equipo.' : 'No se pudo cargar a ' + name(m) + '. Revisa la conexión.');
    refresh();
  }
}

export function initSelector(showView, workerBilling) {
  go = showView;
  openWorkerBilling = workerBilling;
  paintBar();
  paintPerms();
  onProfileChange(paintBar);
  let first = true;
  window.addEventListener('rutivo:sync', () => { if (first) { first = false; refresh(); } });
  onClick('#masperfil', () => { refresh(); openSheet(); });
  onClick('#perfilbtn', () => { refresh().then(() => { if (document.querySelector('.bsheet[data-pfsheet]')) { closeSheet(); openSheet(); } }); openSheet(); });
  onClick('[data-pf]', (el) => { if (!el.disabled) choose(el.dataset.pf); });
  onClick('[data-pfgo]', (el) => {
    const what = el.dataset.pfgo;
    closeSheet();
    const p = currentProfile();
    if (what === 'fact') { openWorkerBilling(p ? p.uid : ''); return; }
    go('eq');
    setTimeout(() => {
      if (what === 'add') { const d = $('#eqadd'); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); const n = $('#eqn'); if (n) n.focus(); } }
      else { const h = document.querySelector('#eq h2'); if (h) h.scrollIntoView({ block: 'start' }); if (what === 'perm') toast('Pulsa «🔐 Permisos» en el trabajador.'); }
    }, 700);
  });
}
