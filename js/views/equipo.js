// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Pantalla «👥 Equipo» (Más → Equipo).
//  - Titular: invita a sus trabajadores por email, los activa, desactiva o elimina y ve la facturación de
//    cada uno y del equipo (filtros por fechas y por trabajador, comparativa y evolución).
//  - Trabajador: acepta (o rechaza) la invitación y puede salir del equipo cuando quiera.
// Cada trabajador sigue con SU cuenta: lo suyo solo lo cambia él. El titular solo LEE su caja y sus
// jornadas (lo garantizan las reglas de Firebase, no solo esta pantalla).
import { accountsEnabled } from './cuenta.js';
import { $, bottomSheet, confirmTapTimed, onClick, toast } from '../dom.js';
import { S } from '../store.js';
import { esc, eur, fd, today } from '../utils.js';
import { applyWorkerPerms, cacheInvites, cacheMembers } from './selector.js';
import { waitsConsent } from '../perfil.js';
import { TEAM_PERIODS, cleanWorker, inviteFromHash, inviteUrl, newInviteCode, shardKeys, stepFor, teamRange, teamSeries, teamSummary } from '../equipo.js';

const PENDING = 'equipoInv'; // invitación abierta en este móvil, pendiente de aceptar
const FRESH_MS = 2 * 6e4; // los datos de cada trabajador se vuelven a leer como mucho cada 2 min
const COLORS = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6', '#fb923c', '#60a5fa', '#f87171'];
let fb = null;
let go = () => {};
let loading = false;
let loadedAt = 0;
const ui = { kind: 'mes', a: '', b: '', who: '', bar: null };
let st = { me: null, members: [], invites: [], teams: [], pending: null, data: new Map(), error: '', rulesOld: false };

const readPending = () => { try { return localStorage.getItem(PENDING) || ''; } catch { return ''; } };
const setPending = (c) => { try { if (c) localStorage.setItem(PENDING, c); else localStorage.removeItem(PENDING); } catch { /* sin almacenamiento */ } };
const fullName = (m) => (m.n + (m.a ? ' ' + m.a : '')).trim();
const denied = (e) => e && (e.code === 'permission-denied' || /permission/i.test(e.message || ''));

/** Guarda la invitación de la dirección («…#equipo=CÓDIGO») y la quita de la barra. */
export function catchInviteFromUrl() {
  const code = inviteFromHash(location.hash);
  if (!code) return false;
  setPending(code);
  try { history.replaceState(null, '', location.pathname + location.search); } catch { /* da igual */ }
  return true;
}

async function backend() {
  if (!fb) fb = await import('../backend/firebase.js');
  return fb;
}

/** Lee de la nube todo lo del equipo (y la facturación de los trabajadores activos para el rango). */
async function load(force = false) {
  if (loading) return;
  loading = true;
  paint();
  try {
    await backend();
    const me = await fb.whoAmI();
    st = { ...st, me, error: '', rulesOld: false };
    if (!me) return;
    const code = readPending();
    st.pending = null;
    if (code) st.pending = !me.verified ? { unverified: true } : (await fb.readInvite(code)) || { invalid: true };
    try {
      [st.teams, st.members, st.invites] = await Promise.all([fb.myTeams(), fb.teamMembers(), fb.teamInvites()]);
      cacheInvites(st.invites);
      cacheMembers(st.members); // para el selector de usuario
      applyWorkerPerms(st.teams); // lo que tu titular te deja ver (si trabajas para alguien)
    } catch (e) {
      if (!denied(e)) throw e;
      st.rulesOld = true; // las reglas de Firebase aún no tienen «equipo»
      st.teams = []; st.members = []; st.invites = [];
    }
    const { from, to } = range();
    const keys = shardKeys(from, to);
    await Promise.all(st.members.filter((m) => m.on).map(async (m) => {
      const key = m.uid + '|' + keys.join(',');
      const old = st.data.get(m.uid);
      if (!force && old && old.key === key && Date.now() - old.at < FRESH_MS) return;
      try { st.data.set(m.uid, { key, at: Date.now(), ...(await fb.teamWorkerData(m.uid, keys)) }); }
      catch (e) { st.data.set(m.uid, { key, at: Date.now(), mov: [], jor: [], error: denied(e) ? 'sin permiso' : 'sin conexión' }); }
    }));
    loadedAt = Date.now();
  } catch {
    st.error = 'Sin conexión con tu cuenta. Inténtalo otra vez en un momento.';
  } finally {
    loading = false;
    paint();
  }
}

const range = () => teamRange(ui.kind, today(), ui.a, ui.b);

/** Trabajadores con sus datos, filtrados por el selector. */
function workers() {
  return st.members
    .filter((m) => !ui.who || m.uid === ui.who)
    .map((m) => { const d = st.data.get(m.uid) || {}; return { id: m.uid, name: fullName(m), on: m.on, mov: d.mov || [], jor: d.jor || [], error: m.on ? d.error || (d.mov ? '' : 'cargando') : '' }; });
}

const grid = (cells) => '<div class="grid">' + cells.map(([v, l, c]) => '<div><b' + (c ? ' class="' + c + '"' : '') + '>' + v + '</b>' + l + '</div>').join('') + '</div>';
const km = (v) => (v === null ? '—' : v.toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' km');
const stepName = { dia: 'por días', semana: 'por semanas', mes: 'por meses' };
const keyLabel = (k, step) => (step === 'mes' ? ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][+k.slice(5, 7) - 1] + ' ' + k.slice(2, 4) : (step === 'semana' ? 'sem. ' : '') + k.slice(8, 10) + '/' + k.slice(5, 7));

function inviteCard() {
  const p = st.pending;
  if (!p) return '';
  if (p.unverified) return '<div class="card eq-inv"><b>📩 Tienes una invitación a un equipo</b><p class="mut">Para aceptarla, confirma antes tu email (Más → Mi cuenta).</p></div>';
  if (p.invalid) return '<div class="card eq-inv"><b>📩 Invitación no válida</b><p class="mut">Esta invitación no es para tu email, ya se usó o ha caducado. Pide a tu titular que te envíe otra al email con el que entras en Rutivo.</p><button type="button" class="sec" data-eq="olvidar">Cerrar</button></div>';
  return '<div class="card eq-inv"><b>📩 ' + esc(p.tn || 'Un titular') + ' te invita a su equipo</b>' +
    '<p>Como <b>' + esc(fullName(p)) + '</b> (' + esc(p.e) + ').</p>' +
    '<p class="mut">Si aceptas, podrá <b>ver</b> tu caja (ingresos, gastos, efectivo y tarjeta) y tus jornadas. No verá tus facturas, clientes ni ajustes, y no podrá cambiar nada. Puedes salir cuando quieras.</p>' +
    '<div class="row2"><button type="button" data-eq="aceptar">✅ Aceptar</button><button type="button" class="sec" data-eq="rechazar">Rechazar</button></div></div>';
}

function teamsCard() {
  if (!st.teams.length) return '';
  return st.teams.map((t) => '<div class="card"><b>🤝 Trabajas en el equipo de ' + esc(t.tn || 'tu titular') + '</b>' +
    '<p class="mut">' + (t.on ? 'Tu titular ve tu caja y tus jornadas' + (t.pm && t.pm.apuntar && t.ok ? ' y puede apuntar cobros y jornadas por ti (no borrar ni cambiar lo tuyo).' : ' (solo verlas).') + ' Lo demás es solo tuyo.' : 'Tu titular te tiene en pausa: ahora no ve tus datos.') + '</p>' +
    (t.pm && t.pm.apuntar && !t.ok ? '<p><b>✍️ Tu titular te pide permiso para apuntar cobros y jornadas por ti.</b> Solo podrá añadir; lo tuyo no lo borra ni lo cambia. Puedes quitarlo cuando quieras.</p>' +
      '<button type="button" data-eqok="' + esc(t.t) + '">✅ Permitir</button>' : '') +
    (t.pm && t.pm.apuntar && t.ok ? '<button type="button" class="sec" data-eqno="' + esc(t.t) + '">Quitar permiso para apuntar por mí</button>' : '') +
    (t.on && t.pm && ['srv', 'fac', 'an'].some((k) => t.pm[k] === false) ? '<p class="mut">Tu titular ha ocultado: ' + [['srv', 'Servicios'], ['fac', 'Facturas'], ['an', 'Análisis']].filter(([k]) => t.pm[k] === false).map(([, l]) => l).join(', ') + '.</p>' : '') +
    '<button type="button" class="sec" data-eqsalir="' + esc(t.t) + '">Salir del equipo</button></div>').join('');
}

function filters() {
  const { from, to } = range();
  return '<div class="card eq-f">' +
    '<div class="eq-chips" role="group" aria-label="Periodo">' + TEAM_PERIODS.map(([k, l]) => '<button type="button" class="sec small-btn' + (ui.kind === k ? ' on' : '') + '" data-eqp="' + k + '">' + l + '</button>').join('') + '</div>' +
    (ui.kind === 'fechas' ? '<div class="row"><div><label class="f" for="eqa">Desde</label><input type="date" id="eqa" value="' + from + '"></div><div><label class="f" for="eqb">Hasta</label><input type="date" id="eqb" value="' + to + '"></div></div>' : '') +
    '<label class="f" for="eqwho">Trabajador</label><select id="eqwho"><option value="">Todos (' + st.members.length + ')</option>' +
    st.members.map((m) => '<option value="' + esc(m.uid) + '"' + (ui.who === m.uid ? ' selected' : '') + '>' + esc(fullName(m)) + (m.on ? '' : ' (inactivo)') + '</option>').join('') + '</select>' +
    '<small class="mut">Del ' + fd(from) + ' al ' + fd(to) + (loadedAt ? ' · actualizado a las ' + new Date(loadedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '') + '</small>' +
    '<button type="button" class="sec small-btn" data-eq="actualizar">🔄 Actualizar</button></div>';
}

function results() {
  const { from, to } = range();
  const ws = workers();
  const r = teamSummary(ws, from, to);
  const one = !!ui.who;
  const t = r.total;
  let html = '<div class="card"><div class="mut">' + (one ? 'Facturación de ' + esc((r.rows[0] || ws[0] || {}).name || '') : 'Facturación del equipo') + '</div>' +
    '<div class="big">' + eur(t.inc) + '</div>' +
    grid([[eur(t.cash), 'Efectivo'], [eur(t.card), 'Tarjeta'], [String(t.count), 'Servicios'], [km(t.km), 'Kilómetros'], [eur(t.out), 'Gastos', 'out'], [eur(t.ben), 'Beneficio', 'in']]) +
    (t.tips ? '<small class="mut">Incluye ' + eur(t.tips) + ' de propinas (no cuentan como servicios).</small>' : '') +
    (!one && r.best ? '<div class="eq-best">🏆 Mayor facturación: <b>' + esc(r.best.name) + '</b> · ' + eur(r.best.inc) + '</div>' : '') +
    (r.left.length ? '<small class="mut">No suman: ' + r.left.map((x) => esc(x.name) + ' (' + esc(x.why) + ')').join(', ') + '.</small>' : '') + '</div>';
  // Comparativa (toca un trabajador para ver solo lo suyo)
  if (!one && r.rows.length) {
    const max = Math.max(1, ...r.rows.map((x) => x.inc));
    html += '<div class="card"><b>Comparativa</b><div class="eq-bars">' + r.rows.map((x, i) =>
      '<button type="button" class="eq-bar" data-eqwho="' + esc(x.id) + '" aria-label="' + esc(x.name) + ': ' + eur(x.inc) + '"><span>' + esc(x.name) + '</span><i style="width:' + Math.max(2, Math.round((x.inc / max) * 100)) + '%;background:' + COLORS[st.members.findIndex((m) => m.uid === x.id) % COLORS.length] + '"></i><b>' + eur(x.inc) + '</b></button>').join('') +
      '</div><small class="mut">Toca un trabajador para ver solo sus resultados.</small></div>';
  }
  // Evolución
  const s = teamSeries(ws, from, to, stepFor(from, to));
  if (s.series.length && s.keys.length > 1) html += '<div class="card"><b>Evolución ' + stepName[s.step] + '</b>' + chart(s) + '<div id="eqbarinfo" class="mut" role="status">' + barInfo(s) + '</div></div>';
  // Tabla
  if (r.rows.length) {
    html += '<div class="card eq-tw"><table class="zn-t eq-t"><tr><th>Trabajador</th><th>Facturación</th><th>Efectivo</th><th>Tarjeta</th><th>Serv.</th><th>Km</th><th>Beneficio</th></tr>' +
      r.rows.map((x) => '<tr><td>' + esc(x.name) + '</td><td><b>' + eur(x.inc) + '</b></td><td>' + eur(x.cash) + '</td><td>' + eur(x.card) + '</td><td>' + x.count + '</td><td>' + km(x.km) + '</td><td>' + eur(x.ben) + '</td></tr>').join('') +
      (r.rows.length > 1 ? '<tr class="tot"><td>Total</td><td><b>' + eur(t.inc) + '</b></td><td>' + eur(t.cash) + '</td><td>' + eur(t.card) + '</td><td>' + t.count + '</td><td>' + km(t.km) + '</td><td>' + eur(t.ben) + '</td></tr>' : '') +
      '</table></div>';
  }
  return html;
}

/** Barras apiladas (una por tramo, un color por trabajador). Se toca una barra para ver su detalle. */
function chart(s) {
  const W = 320; const H = 150; const n = s.keys.length;
  const max = Math.max(1, ...s.total);
  const bw = W / n;
  let bars = '';
  s.keys.forEach((k, i) => {
    let y = H;
    s.series.forEach((w) => {
      const v = w.values[i];
      if (!v) return;
      const h = (v / max) * (H - 8);
      y -= h;
      const c = COLORS[st.members.findIndex((m) => m.uid === w.id) % COLORS.length];
      bars += '<rect x="' + (i * bw + bw * 0.15).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw * 0.7).toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + c + '" rx="1.5"><title>' + keyLabel(k, s.step) + ' · ' + esc(w.name) + ': ' + eur(v) + '</title></rect>';
    });
    bars += '<rect class="eq-hit' + (ui.bar === i ? ' on' : '') + '" data-eqbar="' + i + '" x="' + (i * bw).toFixed(1) + '" y="0" width="' + bw.toFixed(1) + '" height="' + H + '" fill="transparent"></rect>';
  });
  const lab = (i) => '<text x="' + (i === 0 ? 1 : i === n - 1 ? W - 1 : i * bw + bw / 2).toFixed(1) + '" y="' + (H + 13) + '" text-anchor="' + (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') + '">' + keyLabel(s.keys[i], s.step) + '</text>';
  const ticks = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i);
  const legend = s.series.map((w) => '<span><i style="background:' + COLORS[st.members.findIndex((m) => m.uid === w.id) % COLORS.length] + '"></i>' + esc(w.name) + '</span>').join('');
  return '<svg class="eq-chart" viewBox="0 0 ' + W + ' ' + (H + 18) + '" role="img" aria-label="Facturación ' + stepName[s.step] + '">' + bars + ticks.map(lab).join('') + '</svg><div class="zn-leg">' + legend + '</div>';
}
function barInfo(s) {
  const i = ui.bar !== null && ui.bar < s.keys.length ? ui.bar : s.total.reduce((b, v, k) => (v > s.total[b] ? k : b), 0);
  return (ui.bar === null ? 'Mejor tramo: ' : '') + '<b>' + keyLabel(s.keys[i], s.step) + '</b> · ' + s.series.filter((w) => w.values[i]).map((w) => esc(w.name) + ' ' + eur(w.values[i])).join(' · ') + ' · total <b>' + eur(s.total[i]) + '</b>';
}

function manage() {
  const list = st.members.map((m) => '<div class="it"><div>' + esc(fullName(m)) +
    '<small>' + esc(m.e) + (m.id ? ' · ' + esc(m.id) : '') + (m.desde ? ' · desde el ' + fd(new Date(m.desde).toISOString().slice(0, 10)) : '') + '</small>' +
    '<span class="tag' + (m.on ? ' ok' : '') + '">' + (m.on ? 'Activo' : 'Inactivo') + '</span>' +
    '<div><button type="button" class="small-btn sec" data-eqed="' + esc(m.uid) + '">✏️ Editar</button>' +
    '<button type="button" class="small-btn sec" data-eqpm="' + esc(m.uid) + '">🔐 Permisos</button>' +
    '<button type="button" class="small-btn sec" data-eqon="' + esc(m.uid) + '">' + (m.on ? '🔴 Desactivar' : '🟢 Activar') + '</button>' +
    '<button type="button" class="small-btn sec" data-eqdel="' + esc(m.uid) + '">🗑 Eliminar</button></div></div></div>').join('');
  const inv = st.invites.map((v) => '<div class="it"><div>⏳ ' + esc(fullName(v)) + '<small>' + esc(v.e) + ' · ' + (v.exp > Date.now() ? 'pendiente, caduca el ' + fd(new Date(v.exp).toISOString().slice(0, 10)) : 'caducada') + '</small>' +
    '<div>' + (v.exp > Date.now() ? '<button type="button" class="small-btn sec" data-eqsend="' + esc(v.code) + '">✉️ Reenviar</button>' : '') +
    '<button type="button" class="small-btn sec" data-eqcancel="' + esc(v.code) + '">Cancelar</button></div></div></div>').join('');
  return '<h2>Trabajadores <button type="button" class="sec small-btn" data-eq="actualizar" aria-label="Actualizar">🔄</button></h2><div class="card">' + (list || inv ? list + inv : '<span class="mut">Aún no has añadido a nadie.</span>') + '</div>' +
    '<details class="card" id="eqadd"' + (st.members.length || st.invites.length ? '' : ' open') + '><summary><b>➕ Añadir trabajador</b></summary>' +
    '<p class="mut">Le llega un enlace. Entra (o crea su cuenta) en Rutivo con ese email y acepta. Cada trabajador tiene su propio acceso y sus datos.</p>' +
    '<form id="eqform"><div class="row"><div><label class="f" for="eqn">Nombre</label><input id="eqn" required maxlength="60" autocomplete="off"></div><div><label class="f" for="eqap">Apellidos</label><input id="eqap" maxlength="80" autocomplete="off"></div></div>' +
    '<div class="row"><div><label class="f" for="eqdni">DNI / NIE (opcional)</label><input id="eqdni" maxlength="30" autocomplete="off"></div><div><label class="f" for="eqmail">Email</label><input id="eqmail" type="email" required maxlength="120" autocomplete="off" inputmode="email"></div></div>' +
    '<div id="eqformerr" class="mut" role="status"></div><button type="submit">Crear invitación</button></form></details>';
}

function paint() {
  const box = $('#eq');
  if (!box) return;
  if (!accountsEnabled()) { box.innerHTML = '<div class="card"><p>El equipo necesita la versión con cuenta (en la nube): cada trabajador entra con la suya.</p></div>'; return; }
  if (!st.me) { box.innerHTML = '<div class="card"><p class="mut">' + (loading ? '⏳ Cargando tu equipo…' : st.error || 'Entra con tu cuenta (Más → Mi cuenta) para usar el equipo.') + '</p></div>'; return; }
  let html = inviteCard() + teamsCard();
  if (st.error) html += '<div class="card"><p class="mut">⚠️ ' + esc(st.error) + '</p></div>';
  if (st.rulesOld) {
    html += '<div class="card eq-inv"><b>⚙️ Falta un paso en Firebase</b><p class="mut">Para usar el equipo hay que pegar las reglas nuevas de seguridad en Firebase (CONFIGURAR-NUBE.md, «Reglas»). Hasta entonces no se puede invitar ni ver a nadie.</p></div>';
    box.innerHTML = html;
    return;
  }
  if (!st.members.length && !st.invites.length && !st.teams.length) html += '<div class="card"><p>Añade a tus trabajadores: cada uno usa Rutivo con su propia cuenta (su caja, sus jornadas, su historial) y tú ves aquí la facturación de cada uno y la del equipo.</p></div>';
  if (st.members.length) html += filters() + (loading && !loadedAt ? '<div class="card mut">⏳ Leyendo la facturación…</div>' : results());
  html += manage();
  box.innerHTML = html;
}

/** Se llama al pintar la app: solo trabaja si la pantalla Equipo está a la vista. */
let visible = false;
export function renderEquipo() {
  const v = $('#v-eq');
  const on = !!(v && v.classList.contains('on'));
  const opened = on && !visible;
  visible = on;
  if (!on) return;
  // Al abrir la pantalla: trabajadores e invitaciones al día (la facturación de cada uno, como mucho cada 2 min)
  if (!loading && (opened || Date.now() - loadedAt > FRESH_MS)) load();
  else paint();
}

function shareInvite(v) {
  const url = inviteUrl(location.href, v.code);
  const until = fd(new Date(v.exp).toISOString().slice(0, 10));
  const who = (S.cfg.nom || '').trim();
  const text = 'Hola ' + v.n + ', ' + (who ? 'soy ' + who + '. ' : '') + 'Te invito a mi equipo en Rutivo.\n\n1) Abre este enlace: ' + url + '\n2) Entra o crea tu cuenta con este email: ' + v.e + '\n3) Pulsa «Aceptar».\n\nLa invitación caduca el ' + until + '.';
  const sheet = bottomSheet('<h2>✉️ Invitación lista</h2><p>Para <b>' + esc(fullName(v)) + '</b> (' + esc(v.e) + '). Caduca el ' + until + '.</p>' +
    '<a class="btn" id="eqmailto" href="mailto:' + encodeURIComponent(v.e) + '?subject=' + encodeURIComponent('Invitación a mi equipo en Rutivo') + '&body=' + encodeURIComponent(text) + '">✉️ Enviar por email</a>' +
    '<a class="btn sec" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=' + encodeURIComponent(text) + '">💬 Enviar por WhatsApp</a>' +
    '<button type="button" class="sec" id="eqcopy">📋 Copiar enlace</button>' +
    '<small class="mut">Solo la puede aceptar quien entre en Rutivo con ese email (confirmado).</small><button type="button" class="sec" data-close>Cerrar</button>');
  sheet.querySelector('#eqcopy').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Enlace copiado ✓'); } catch { toast(url); } };
}

/** Permisos de un trabajador: si puedes apuntar por él (selector de usuario) y qué ve en su app. */
function permsMember(m) {
  const pm = { apuntar: false, srv: true, fac: true, an: true, ...(m.pm || {}) };
  const sw = (k, t, sub) => '<label class="zn-sw"><input type="checkbox" data-pmk="' + k + '"' + (pm[k] ? ' checked' : '') + '><span><b>' + t + '</b><small>' + sub + '</small></span></label>';
  const sheet = bottomSheet('<h2>🔐 Permisos de ' + esc(fullName(m)) + '</h2>' +
    sw('apuntar', 'Puedo apuntar por él', 'Desde el selector de usuario, apuntar cobros y jornadas en SU cuenta. Nunca borrar ni cambiar lo suyo. Él tiene que aceptarlo en su app (Equipo).' + (waitsConsent(m) ? ' <b>⏳ Aún no lo ha aceptado.</b>' : '')) +
    '<h3>Qué ve en su app</h3>' +
    sw('srv', 'Servicios y transfers', 'Panel Transfer, próximos y lista de servicios.') +
    sw('fac', 'Facturas', 'Crear y enviar facturas.') +
    sw('an', 'Análisis', 'Gráficas, zonas y agentes.') +
    '<small class="mut">Caja, jornada e inicio los tiene siempre.</small><button type="button" id="eqpmsave">Guardar permisos</button><button type="button" class="sec" data-close>Cerrar</button>');
  sheet.querySelector('#eqpmsave').onclick = async () => {
    const next = {};
    sheet.querySelectorAll('[data-pmk]').forEach((i) => { next[i.dataset.pmk] = i.checked; });
    try { await fb.teamUpdateMember(m.uid, { pm: next }); toast('🔐 Permisos de ' + m.n + ' guardados.'); sheet.querySelector('[data-close]').click(); load(true); }
    catch { toast('No se pudo guardar. Revisa la conexión (o faltan las reglas nuevas de Firebase).'); }
  };
}

/** Abre Equipo con la facturación de un trabajador (desde el selector). */
export function showWorkerBilling(uid) {
  ui.who = uid || '';
  ui.bar = null;
  go('eq');
  load(true);
}

function editMember(m) {
  const sheet = bottomSheet('<h2>✏️ ' + esc(fullName(m)) + '</h2><form id="eqedit">' +
    '<label class="f" for="eqen">Nombre</label><input id="eqen" required maxlength="60" value="' + esc(m.n) + '">' +
    '<label class="f" for="eqea">Apellidos</label><input id="eqea" maxlength="80" value="' + esc(m.a) + '">' +
    '<label class="f" for="eqei">DNI / NIE</label><input id="eqei" maxlength="30" value="' + esc(m.id) + '">' +
    '<small class="mut">El email (' + esc(m.e) + ') no se cambia: es su acceso.</small><button type="submit">Guardar</button></form><button type="button" class="sec" data-close>Cerrar</button>');
  sheet.querySelector('#eqedit').onsubmit = async (e) => {
    e.preventDefault();
    const c = cleanWorker({ n: sheet.querySelector('#eqen').value, a: sheet.querySelector('#eqea').value, id: sheet.querySelector('#eqei').value, e: m.e });
    if (!c.ok) return toast(c.error);
    try {
      await fb.teamUpdateMember(m.uid, { n: c.data.n, a: c.data.a || '', id: c.data.id || '' });
      toast('Guardado ✓');
      sheet.querySelector('[data-close]').click();
      load(true);
    } catch { toast('No se pudo guardar. Revisa la conexión.'); }
  };
}

export function initEquipo(showView) {
  go = showView;
  // Abrieron la app con una invitación: en cuanto haya sesión, a la pantalla Equipo
  const opened = catchInviteFromUrl();
  let shown = false;
  if (opened || readPending()) {
    window.addEventListener('rutivo:sync', () => { if (!shown && readPending()) { shown = true; go('eq'); } });
  }
  // Enlace de invitación abierto con la app ya abierta
  window.addEventListener('hashchange', () => { if (catchInviteFromUrl()) { shown = true; go('eq'); load(true); } });
  onClick('[data-eqp]', (el) => { ui.kind = el.dataset.eqp; ui.bar = null; load(); });
  onClick('[data-eqwho]', (el) => { ui.who = el.dataset.eqwho; ui.bar = null; paint(); });
  onClick('[data-eqbar]', (el) => { ui.bar = +el.dataset.eqbar; paint(); });
  onClick('[data-eq]', async (el) => {
    const what = el.dataset.eq;
    if (what === 'actualizar') return load(true);
    if (what === 'olvidar') { setPending(''); st.pending = null; return paint(); }
    const p = st.pending;
    if (!p || !p.code) return;
    el.disabled = true;
    try {
      if (what === 'aceptar') { await fb.acceptInvite(p); toast('✅ Ya formas parte del equipo de ' + (p.tn || 'tu titular') + '.'); }
      else { await fb.declineInvite(p.code); toast('Invitación rechazada.'); }
      setPending('');
      load(true);
    } catch { el.disabled = false; toast('No se pudo completar. Revisa la conexión o pide otra invitación.'); }
  });
  onClick('[data-eqsalir]', async (el) => {
    if (!confirmTapTimed(el, '¿Seguro? Toca otra vez para salir', 'Tu titular dejará de ver tus datos.')) return;
    try { await fb.leaveTeam(el.dataset.eqsalir); toast('Has salido del equipo.'); load(true); } catch { toast('No se pudo. Revisa la conexión.'); }
  });
  onClick('[data-eqok]', async (el) => {
    el.disabled = true;
    try { await fb.teamConsent(el.dataset.eqok, true); toast('✅ Listo: tu titular ya puede apuntar por ti.'); load(true); }
    catch { el.disabled = false; toast('No se pudo guardar. Revisa la conexión (o faltan las reglas nuevas de Firebase).'); }
  });
  onClick('[data-eqno]', async (el) => {
    if (!confirmTapTimed(el, '¿Seguro? Toca otra vez para quitarlo', 'Tu titular podrá ver, pero ya no apuntar por ti.')) return;
    try { await fb.teamConsent(el.dataset.eqno, false); toast('Permiso quitado: tu titular ya no puede apuntar por ti.'); load(true); }
    catch { toast('No se pudo. Revisa la conexión.'); }
  });
  onClick('[data-eqpm]', (el) => { const m = st.members.find((x) => x.uid === el.dataset.eqpm); if (m) permsMember(m); });
  onClick('[data-eqed]', (el) => { const m = st.members.find((x) => x.uid === el.dataset.eqed); if (m) editMember(m); });
  onClick('[data-eqon]', async (el) => {
    const m = st.members.find((x) => x.uid === el.dataset.eqon);
    if (!m) return;
    try { await fb.teamUpdateMember(m.uid, { on: !m.on }); toast(m.on ? '🔴 ' + m.n + ' desactivado: ya no ves sus datos ni suma en el equipo.' : '▶️ ' + m.n + ' activado.'); load(true); } catch { toast('No se pudo. Revisa la conexión.'); }
  });
  onClick('[data-eqdel]', async (el) => {
    const m = st.members.find((x) => x.uid === el.dataset.eqdel);
    if (!m || !confirmTapTimed(el, '¿Eliminar? Toca otra vez', 'Sale del equipo. Sus datos siguen en su cuenta.')) return;
    try { await fb.teamRemoveMember(m.uid); if (ui.who === m.uid) ui.who = ''; st.data.delete(m.uid); toast('🗑 ' + m.n + ' ya no está en tu equipo.'); load(true); } catch { toast('No se pudo. Revisa la conexión.'); }
  });
  onClick('[data-eqsend]', (el) => { const v = st.invites.find((x) => x.code === el.dataset.eqsend); if (v) shareInvite(v); });
  onClick('[data-eqcancel]', async (el) => {
    try { await fb.teamCancelInvite(el.dataset.eqcancel); toast('Invitación cancelada.'); load(true); } catch { toast('No se pudo. Revisa la conexión.'); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'eqwho') { ui.who = e.target.value; ui.bar = null; paint(); }
    if (e.target.id === 'eqa' || e.target.id === 'eqb') { ui.a = ($('#eqa') || {}).value || ''; ui.b = ($('#eqb') || {}).value || ''; load(); }
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'eqform') return;
    e.preventDefault();
    const err = $('#eqformerr');
    const c = cleanWorker({ n: $('#eqn').value, a: $('#eqap').value, id: $('#eqdni').value, e: $('#eqmail').value }, st.me && st.me.email);
    if (!c.ok) { err.textContent = c.error; return; }
    if (st.members.some((m) => m.e === c.data.e)) { err.textContent = 'Ese email ya está en tu equipo.'; return; }
    err.textContent = '⏳ Creando la invitación…';
    try {
      const { code, exp } = await fb.teamInvite(newInviteCode(), c.data, S.cfg.nom || '');
      err.textContent = '';
      e.target.reset();
      shareInvite({ code, exp, ...c.data });
      load(true);
    } catch (x) { err.textContent = denied(x) ? 'Firebase no deja crear invitaciones: faltan las reglas nuevas (CONFIGURAR-NUBE.md).' : 'No se pudo crear. Revisa la conexión.'; }
  });
}
