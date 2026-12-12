// Firebase simulado para pruebas en navegador (Playwright), sin tocar el proyecto real.
// - Firestore en memoria, compartido por todas las páginas (varios «móviles»).
// - Aplica lo mismo que el real y que firestore.rules: cada usuario solo lo suyo,
//   nombres de documento permitidos, campos j/ts, texto < 1.000.000 caracteres y
//   documento ≤ 1 MiB.
// - Permite simular sin conexión y rechazos de documentos concretos.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const SDK = '/__sdk_falso/'; // mismo origen que la app (la CSP ya no deja cargar Firebase de fuera)
const API = 'https://firestore.googleapis.com/__falso/';

const APP_JS = 'export const initializeApp = (c) => ({ c });';
const AUTH_JS = `
// Hora de entrada de la sesión (auth_time): la de este «móvil», guardada en su sessionStorage
const AT = () => +(sessionStorage.getItem('__at') || 1000);
const U = () => ({ uid: self.__uid || 'u1', email: self.__email || (self.__uid || 'u1') + '@prueba.test', emailVerified: !!self.__verificado, reload: async () => {}, getIdToken: async () => 't', getIdTokenResult: async () => ({ claims: { auth_time: AT() } }) });
const A = { get currentUser() { return U(); }, languageCode: '' };
export const getAuth = () => A;
export const onAuthStateChanged = (a, f) => setTimeout(() => f(sessionStorage.getItem('__fuera') ? null : U()));
export const createUserWithEmailAndPassword = async () => ({ user: U() });
export const signInWithEmailAndPassword = async () => ({ user: U() });
export const sendPasswordResetEmail = async () => {};
export const sendEmailVerification = async () => { self.__verifEnviados = (self.__verifEnviados || 0) + 1; };
export const signOut = async () => { if (self.__salidaReal) sessionStorage.setItem('__fuera', '1'); }; // __salidaReal: la sesión se cierra de verdad (si no, sigue dentro)
export const reauthenticateWithCredential = async (u, c) => { if (c && c.pw === 'mala') { const e = new Error('mala'); e.code = 'auth/invalid-credential'; throw e; } sessionStorage.setItem('__at', String(Math.floor(Date.now() / 1000))); };
export const deleteUser = async () => {};
export const EmailAuthProvider = { credential: (e, pw) => ({ pw }) };`;
const FS_JS = `
const H = '${API}';
export const getFirestore = () => ({});
export const Timestamp = { fromMillis: (ms) => ({ __ts: ms }) };
export const serverTimestamp = () => ({ __ts: Date.now() });
export const where = (f, op, v) => ({ where: [f, op, v] });
export const query = (col, ...c) => ({ path: col.path, where: (c.find((x) => x && x.where) || {}).where || null });
export const orderBy = () => null;
export const limit = () => null;
export const collection = (db, ...p) => ({ path: p.join('/') });
export const doc = (base, ...p) => { const path = base && base.path ? base.path + '/' + p.join('/') : p.join('/'); return { path, id: path.split('/').pop() }; };
async function call(op, p, body) {
  const mail = self.__verificado ? String(self.__email || (self.__uid || 'u1') + '@prueba.test').toLowerCase() : '';
  const r = await fetch(H + op + '?p=' + encodeURIComponent(p), { method: 'POST', headers: { 'content-type': 'application/json', 'x-uid': self.__uid || 'u1', 'x-email': mail, 'x-at': sessionStorage.getItem('__at') || '1000' }, body: JSON.stringify(body || null) });
  const j = await r.json();
  if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; }
  return j;
}
export async function getDocs(col) { const j = await call('list', col.path, col.where ? { where: col.where } : null); return { docs: j.docs.map((d) => ({ id: d.id, ref: { path: col.path + '/' + d.id }, data: () => d.data })) }; }
export const setDoc = async (ref, data, o) => call('set', ref.path, o && o.merge ? { ...((await getDoc(ref).catch(() => null))?.data() || {}), ...data } : data); // { merge: true }: junta con lo que había
export const deleteDoc = (ref) => call('del', ref.path);
export const updateDoc = (ref, data) => call('upd', ref.path, data);
export async function getDoc(ref) { const j = await call('get', ref.path); return { exists: () => j.data != null, data: () => j.data }; }
// Lote de escrituras (todo o nada, como Firestore)
export function writeBatch() {
  const ops = [];
  return {
    set(ref, data) { ops.push({ op: 'set', path: ref.path, data }); },
    delete(ref) { ops.push({ op: 'del', path: ref.path }); },
    commit: () => (ops.length ? call('commit', ops[0].path, { reads: [], ops }) : Promise.resolve()),
  };
}
// Transacción: lo leído se comprueba en el servidor al confirmar (como Firestore)
export async function runTransaction(db, fn) {
  const reads = [];
  const ops = [];
  const tx = {
    async get(ref) { const j = await call('get', ref.path); reads.push({ path: ref.path, data: j.data }); return { exists: () => j.data != null, data: () => j.data }; },
    set(ref, data) { ops.push({ op: 'set', path: ref.path, data }); },
    delete(ref) { ops.push({ op: 'del', path: ref.path }); },
  };
  const out = await fn(tx);
  if (ops.length) await call('commit', ops[0].path, { reads, ops });
  return out;
}`;

const NO = { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
/** Las mismas comprobaciones que firestore.rules (y el límite de tamaño de Firestore). */
function check(uid, op, p, body, at = 1000, db = new Map()) {
  const m = p.match(/^users\/([^/]+)\/(data|fotos|seg|sec)(?:\/([^/]+))?$/);
  // Equipo: su titular lee caja, jornadas y marca de versión de su trabajador activo; con el permiso «apuntar», escribe ahí
  if (m && m[1] !== uid && m[2] === 'data') {
    const mem = db.get('equipos/' + uid + '/miembros/' + m[1]) || {};
    const part = /^(mov|jor)-\d{4}-\d{2}$/.test(m[3] || '') || m[3] === 'meta';
    if (op === 'get' && mem.on === true && part) return null;
    const b = body || {};
    const cur = db.get(p);
    const yes = (db.get('users/' + m[1] + '/equipo/' + uid) || {}).ok === true; // el trabajador lo aceptó en su app
    if (op === 'set' && mem.on === true && (mem.pm || {}).apuntar === true && yes && part && Object.keys(b).every((k) => k === 'j' || k === 'ts') &&
      (!('j' in b) || (typeof b.j === 'string' && b.j.length < 1000000 && !(cur && typeof cur.j === 'string' && b.j.length < cur.j.length))) &&
      (!('ts' in b) || (typeof b.ts === 'number' && !(cur && typeof cur.ts === 'number' && b.ts <= cur.ts)))) return null; // solo añadir
    return NO;
  }
  if (!m || m[1] !== uid) return { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
  const [, , coll, id] = m;
  // «Cerrar sesión en todos»: una sesión anterior a «nb» ya no puede nada (salvo leer el estado)
  const st = db.get('users/' + uid + '/sec/estado');
  const fresh = !st || at >= st.nb;
  if (coll === 'sec') {
    if (op === 'get' || op === 'list') return null;
    if (!fresh) return NO;
    if (op === 'del') return null;
    const ok = id === 'estado' && Object.keys(body || {}).join() === 'nb' && Number.isInteger(body.nb) && body.nb <= at && body.nb <= Date.now() / 1000 + 5 && (!st || body.nb >= st.nb);
    return ok ? null : NO;
  }
  if (!fresh) return NO;
  if (coll === 'seg') {
    if (op !== 'set') return null;
    if (db.has(p)) return NO; // el historial no se cambia
    const b = body || {};
    const ok = /^[A-Za-z0-9_-]{8,40}$/.test(id) && Object.keys(b).every((k) => ['t', 'ev', 'd', 'k'].includes(k)) && b.t && b.t.__ts && Math.abs(b.t.__ts - Date.now()) < 5000 &&
      ['entrada', 'nuevo-dispositivo', 'cierre-global', 'cambio-clave', 'clave-olvidada', 'cuenta-creada'].includes(b.ev) && typeof b.d === 'string' && b.d.length <= 60 && /^[A-Za-z0-9]{8,16}$/.test(b.k || '');
    return ok ? null : NO;
  }
  if (op !== 'set') return null;
  const keys = Object.keys(body || {});
  if (coll === 'data') {
    if (!/^(meta|cfg|(mov|srv|gas|huc|jor|prv|fac)-[0-9a-z-]{3,7})$/.test(id)) return { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
    if (!keys.every((k) => k === 'j' || k === 'ts')) return { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
    if ('j' in body && !(typeof body.j === 'string' && body.j.length < 1000000)) return { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
    if ('ts' in body && typeof body.ts !== 'number') return { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
  }
  if (Buffer.byteLength(JSON.stringify(body)) > 1048576) return { code: 'invalid-argument', message: 'Document exceeds maximum size (1,048,576 bytes).' };
  return null;
}

const linkPath = (p) => /^enlaces\//.test(p) || /^users\/[^/]+\/enlaces(\/|$)/.test(p);
/** Las reglas de los enlaces (firestore.rules): `before`/`after` = la base antes y después del lote. */
function linkRule(uid, op, p, body, before, after) {
  // Reglas de antes (enlace con «o» = tu uid, sin marcas): para probar el paso de unas a otras
  if (linkRule.old) {
    if (/^users\//.test(p)) return NO;
    if (op === 'del') return (before.get(p) || {}).o === uid ? null : NO;
    if (op !== 'set' || (before.has(p) && before.get(p).o !== uid)) return NO;
    return body && body.o === uid ? null : NO;
  }
  const mark = p.match(/^users\/([^/]+)\/enlaces(?:\/([^/]+))?$/);
  if (mark) {
    if (mark[1] !== uid) return NO;
    if (op === 'get' || op === 'list' || op === 'del') return null;
    const id = mark[2];
    if (Object.keys(body || {}).length) return NO;
    if (!before.has(p)) { // crear la marca: solo para un código libre o un enlace antiguo tuyo
      const ln = before.get('enlaces/' + id);
      if (!/^[A-Za-z0-9]{20}$/.test(id) || (ln && ln.o !== uid)) return NO;
    }
    return null;
  }
  const id = p.slice(8);
  if (op === 'del') return before.has('users/' + uid + '/enlaces/' + id) || (before.get(p) || {}).o === uid ? null : NO;
  if (op !== 'set' || !/^[A-Za-z0-9]{20}$/.test(id) || !after.has('users/' + uid + '/enlaces/' + id)) return NO;
  const k = Object.keys(body || {});
  const okLink = k.every((x) => ['d', 'ph', 'exp', 'st'].includes(x)) && typeof body.d === 'string' && body.d.length < 4000 &&
    (!('ph' in body) || (typeof body.ph === 'string' && body.ph.length <= 200000)) && body.exp && typeof body.exp.__ts === 'number' && body.exp.__ts < Date.now() + 45 * 864e5;
  return okLink ? null : NO;
}

// ---------- EQUIPO: como firestore.rules (invitaciones, miembros y la marca del trabajador) ----------
const teamPath = (p) => /^(invitaciones|equipos)(\/|$)/.test(p) || /^users\/[^/]+\/equipo(\/|$)/.test(p);
const tsOf = (x) => (x && typeof x.__ts === 'number' ? x.__ts : null);
const person = (x) => typeof x.n === 'string' && x.n.length > 0 && x.n.length <= 60 && (!('a' in x) || (typeof x.a === 'string' && x.a.length <= 80)) && (!('id' in x) || (typeof x.id === 'string' && x.id.length <= 30));
function teamRule(uid, email, op, p, body, before, after) {
  const now = Date.now();
  let m;
  if ((m = /^invitaciones(?:\/([^/]+))?$/.exec(p))) {
    const code = m[1];
    if (op === 'list') return body && body.where && body.where[0] === 't' && body.where[2] === uid ? null : NO;
    const cur = before.get(p);
    const mine = cur && (cur.t === uid || (email && cur.e === email));
    if (op === 'get' || op === 'del') return mine ? null : NO;
    if (op !== 'set' || before.has(p)) return NO;
    const b = body || {};
    const ok = /^[A-Za-z0-9]{24}$/.test(code) && Object.keys(b).every((k) => ['t', 'tn', 'n', 'a', 'id', 'e', 'exp'].includes(k)) && b.t === uid && person(b) &&
      (!('tn' in b) || (typeof b.tn === 'string' && b.tn.length <= 60)) && typeof b.e === 'string' && b.e.length <= 120 && /^[^@ ]+@[^@ ]+[.][^@ ]+$/.test(b.e) &&
      b.e === b.e.toLowerCase() && b.e !== email && tsOf(b.exp) > now && tsOf(b.exp) < now + 15 * 864e5;
    return ok ? null : NO;
  }
  if ((m = /^equipos\/([^/]+)\/miembros(?:\/([^/]+))?$/.exec(p))) {
    const [, t, w] = m;
    if (op === 'list') return uid === t ? null : NO;
    if (op === 'get' || op === 'del') return uid === t || uid === w ? null : NO;
    const cur = before.get(p);
    if (op === 'upd') {
      if (!cur || uid !== t || !Object.keys(body || {}).every((k) => ['n', 'a', 'id', 'on', 'pm'].includes(k))) return NO;
      const next = { ...cur, ...body };
      const pmOk = !('pm' in next) || (next.pm && typeof next.pm === 'object' && Object.entries(next.pm).every(([k, v]) => ['apuntar', 'srv', 'fac', 'an'].includes(k) && typeof v === 'boolean'));
      return person(next) && typeof next.on === 'boolean' && pmOk ? null : NO;
    }
    if (op !== 'set' || cur) return NO;
    const b = body || {};
    const inv = before.get('invitaciones/' + b.inv);
    const ok = uid === w && w !== t && email && Object.keys(b).every((k) => ['n', 'a', 'id', 'e', 'on', 'desde', 'inv'].includes(k)) && /^[A-Za-z0-9]{24}$/.test(b.inv || '') &&
      inv && inv.t === t && inv.e === email && tsOf(inv.exp) > now && b.e === email && b.n === inv.n && (b.a || '') === (inv.a || '') && (b.id || '') === (inv.id || '') &&
      b.on === true && Math.abs(tsOf(b.desde) - now) < 5000 && !after.has('invitaciones/' + b.inv);
    return ok ? null : NO;
  }
  if ((m = /^users\/([^/]+)\/equipo(?:\/([^/]+))?$/.exec(p))) {
    const [, u, t] = m;
    if (u !== uid) return op === 'get' && t === uid && after.has('equipos/' + uid + '/miembros/' + u) ? null : NO; // su titular ve si lo aceptó
    if (op !== 'set') return null;
    const b = body || {};
    return after.has('equipos/' + t + '/miembros/' + uid) && Object.keys(b).every((k) => k === 'tn' || k === 'ok') && (!('ok' in b) || typeof b.ok === 'boolean') ? null : NO;
  }
  return NO;
}

function createFirestore() {
  const db = new Map(); // ruta completa → datos
  const state = { offline: false, reject: new Map(), writes: [], ops: {} };
  return {
    db, state,
    docsOf: (uid) => Object.fromEntries([...db].filter(([k]) => k.startsWith('users/' + uid + '/data/')).map(([k, v]) => [k.split('/').pop(), v])),
    async route(r) {
      const u = new URL(r.request().url());
      if (state.offline) return r.abort('internetdisconnected');
      const op = u.pathname.split('/').pop();
      state.ops[op] = (state.ops[op] || 0) + 1;
      const p = u.searchParams.get('p');
      const uid = r.request().headers()['x-uid'];
      const at = +(r.request().headers()['x-at'] || 1000);
      const body = JSON.parse(r.request().postData() || 'null');
      const email = r.request().headers()['x-email'] || '';
      const reply = (o) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
      const forced = state.reject.get(p.split('/').pop());
      if (forced && op === 'set') return reply({ error: forced });
      // Equipo: como firestore.rules
      if (teamPath(p) && op !== 'commit') {
        const err = teamRule(uid, email, op, p, body, db, op === 'set' ? new Map([...db, [p, body]]) : db);
        if (err) return reply({ error: err });
        if (op === 'list') return reply({ docs: [...db].filter(([k, v]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/') && (!body || !body.where || v[body.where[0]] === body.where[2])).map(([k, v]) => ({ id: k.split('/').pop(), data: v })) });
        if (op === 'get') return reply({ data: db.has(p) ? db.get(p) : null });
        if (op === 'set') { db.set(p, body); state.writes.push(p); return reply({ ok: true }); }
        if (op === 'upd') { db.set(p, { ...db.get(p), ...body }); return reply({ ok: true }); }
        if (op === 'del') { db.delete(p); return reply({ ok: true }); }
      }
      // Enlaces para el cliente y su marca de dueño: como firestore.rules
      if (linkPath(p) && op !== 'commit') {
        const err = linkRule(uid, op, p, body, db, op === 'set' ? new Map([...db, [p, body]]) : db);
        if (err) return reply({ error: err });
        if (op === 'list') return reply({ docs: [...db].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), data: v })) });
        if (op === 'get') return reply({ data: db.has(p) ? db.get(p) : null });
        if (op === 'set') { db.set(p, body); state.writes.push(p); return reply({ ok: true }); }
        if (op === 'del') { db.delete(p); return reply({ ok: true }); }
      }
      const err = op === 'commit' ? null : check(uid, op, p, body, at, db); // en un lote se comprueba cada escritura (abajo)
      if (err) return reply({ error: err });
      if (op === 'list') return reply({ docs: [...db].filter(([k]) => k.startsWith(p + '/') && !k.slice(p.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), data: v })) });
      if (op === 'get') return reply({ data: db.has(p) ? db.get(p) : null });
      if (op === 'set') { db.set(p, body); state.writes.push(p); return reply({ ok: true }); }
      if (op === 'commit') {
        // Si algo de lo leído ha cambiado desde entonces, se rechaza (como Firestore: «aborted»)
        if (state.beforeCommit) await state.beforeCommit(body);
        for (const rd of body.reads) if (JSON.stringify(db.has(rd.path) ? db.get(rd.path) : null) !== JSON.stringify(rd.data)) return reply({ error: { code: 'aborted', message: 'Transaction conflict.' } });
        const after = new Map(db);
        for (const o of body.ops) { if (o.op === 'set') after.set(o.path, o.data); else after.delete(o.path); }
        for (const o of body.ops) {
          const kind = o.op === 'set' ? 'set' : 'del';
          const e = teamPath(o.path) ? teamRule(uid, email, kind, o.path, o.data, db, after) : linkPath(o.path) ? linkRule(uid, kind, o.path, o.data, db, after) : check(uid, kind, o.path, o.data, at, db);
          if (e) return reply({ error: e });
        }
        // Si el lote incluye un documento rechazado, se rechaza todo el lote (como Firestore)
        const hit = body.ops.find((o) => state.reject.has(o.path.split('/').pop()));
        if (hit) return reply({ error: state.reject.get(hit.path.split('/').pop()) });
        for (const o of body.ops) { if (o.op === 'set') { db.set(o.path, o.data); state.writes.push(o.path); } else db.delete(o.path); }
        return reply({ ok: true });
      }
      if (op === 'del') { db.delete(p); return reply({ ok: true }); }
      return reply({ error: { code: 'unknown', message: op } });
    },
  };
}

/** Servidor de la app (archivos del repositorio) en un puerto libre. */
function serveApp() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/' })));
}

/**
 * Un «móvil»: contexto de navegador con su propio almacenamiento, conectado al
 * Firestore simulado como el usuario `uid`. `local`: datos que ya tenía el móvil.
 */
async function device(browser, app, store, { uid = 'u1', local = null, owner = true, name = '', email = '', verified = false, hash = '' } = {}) {
  const ctx = await browser.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid', viewport: { width: 400, height: 860 } });
  let off = false; // sin conexión SOLO este móvil
  const log = [];
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.endsWith('/js/config.js')) {
      return r.fulfill({ contentType: 'text/javascript', body: "export const FIREBASE_CONFIG={apiKey:'prueba',projectId:'prueba',authDomain:'prueba.test',appId:'1'};export const TRIAL_ENABLED=false;export const FIREBASE_SDK=new URL('" + SDK.slice(0, -1) + "', location.href).href;export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';" });
    }
    if (u.pathname.startsWith(SDK)) {
      const name = u.pathname.split('/').pop();
      const body = name === 'firebase-app.js' ? APP_JS : name === 'firebase-auth.js' ? AUTH_JS : FS_JS;
      return r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body });
    }
    if (r.request().url().startsWith(API)) {
      if (off) return r.abort('internetdisconnected');
      log.push(u.pathname.split('/').pop() + ' ' + decodeURIComponent(u.searchParams.get('p') || '').split('/').pop());
      return store.route(r);
    }
    if (u.hostname === '127.0.0.1') return r.continue();
    return r.abort();
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(([uid, local, owner, email, verified]) => {
    self.__uid = uid;
    if (email) self.__email = email;
    if (verified) self.__verificado = true;
    if (sessionStorage.getItem('__iniciado')) return; // solo la primera carga
    sessionStorage.setItem('__iniciado', '1');
    for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
    if (local) localStorage.setItem('cajaTransfer', JSON.stringify(local));
    if (owner) localStorage.setItem('cajaOwner', uid);
  }, [uid, local, owner, email, verified]);
  await page.goto(app.url + hash);
  /** Corta o devuelve la conexión de este móvil (como el modo avión). */
  const setOffline = async (v) => {
    off = v;
    await page.evaluate((v) => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !v }); window.dispatchEvent(new Event(v ? 'offline' : 'online')); }, v);
  };
  return { ctx, page, setOffline, log, name };
}

/**
 * La API REST de Firestore que usa la página del cliente (cliente.html), sin cuenta:
 * GET …/documents/enlaces/{código}. Como las reglas: solo ese documento y solo si no ha caducado.
 */
function restLinks(store) {
  return (r) => {
    const m = /\/documents\/enlaces\/([^/?]+)$/.exec(new URL(r.request().url()).pathname);
    const d = m && store.db.get('enlaces/' + m[1]);
    const head = { 'access-control-allow-origin': '*' };
    if (!m || !d || !(d.exp.__ts > Date.now())) return r.fulfill({ status: 403, contentType: 'application/json', headers: head, body: JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED' } }) });
    const fields = { d: { stringValue: d.d }, exp: { timestampValue: new Date(d.exp.__ts).toISOString() }, o: { stringValue: d.o } };
    if (d.ph) fields.ph = { stringValue: d.ph };
    if (d.st) fields.st = { stringValue: d.st };
    return r.fulfill({ contentType: 'application/json', headers: head, body: JSON.stringify({ name: 'enlaces/' + m[1], fields }) });
  };
}

module.exports = { createFirestore, serveApp, device, restLinks, linkRule };
