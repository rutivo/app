// Pruebas de las reglas REALES de Firestore (firestore.rules) con el emulador oficial.
// No toca el proyecto real (proyecto «demo-»). Uso (desde la raíz):
//   npx firebase emulators:exec --config tests/rules/firebase.json --project demo-rutivo "node tests/rules/reglas.test.mjs"
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, setDoc, where, writeBatch } from 'firebase/firestore';
import { readFileSync } from 'node:fs';

const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const env = await initializeTestEnvironment({ projectId: 'demo-rutivo', firestore: { rules, host: '127.0.0.1', port: 8085 } });
const res = [];
const t = async (name, p) => { try { await p; res.push(true); console.log('PASS ' + name); } catch (e) { res.push(false); console.log('FAIL ' + name + ' — ' + e.message); } };

const u1 = env.authenticatedContext('u1').firestore();
const u2 = env.authenticatedContext('u2').firestore();
const anon = env.unauthenticatedContext().firestore();
const d = (db, ...p) => doc(db, 'users', ...p);

// Datos de u1 (escritos saltándose las reglas, como si ya existieran)
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users/u1/data/mov-2026-11'), { j: '[]' });
  await setDoc(doc(db, 'users/u1/data/meta'), { ts: 1 });
  await setDoc(doc(db, 'users/u1/fotos/g1'), { d: 'data:image/jpeg;base64,AAAA' });
});

// ---- Cada usuario: lo suyo sí ----
await t('u1 lee sus datos', assertSucceeds(getDoc(d(u1, 'u1', 'data', 'mov-2026-11'))));
await t('u1 lista su colección', assertSucceeds(getDocs(collection(u1, 'users/u1/data'))));
await t('u1 guarda un mes', assertSucceeds(setDoc(d(u1, 'u1', 'data', 'mov-2026-12'), { j: '[{"id":"a"}]' })));
await t('u1 guarda facturas repartidas (fac-2026-1)', assertSucceeds(setDoc(d(u1, 'u1', 'data', 'fac-2026-1'), { j: '[]' })));
await t('u1 guarda la marca de versión', assertSucceeds(setDoc(d(u1, 'u1', 'data', 'meta'), { ts: 2 })));
await t('u1: transacción documentos + marca (sincronización nueva)', assertSucceeds(runTransaction(u1, async (tx) => {
  await tx.get(d(u1, 'u1', 'data', 'meta'));
  tx.set(d(u1, 'u1', 'data', 'srv-2026-11'), { j: '[]' });
  tx.set(d(u1, 'u1', 'data', 'meta'), { ts: 3 });
})));
await t('u1 borra un mes suyo', assertSucceeds(deleteDoc(d(u1, 'u1', 'data', 'mov-2026-12'))));
await t('u1 guarda una foto suya', assertSucceeds(setDoc(d(u1, 'u1', 'fotos', 'g2'), { d: 'data:image/jpeg;base64,BBBB' })));

// ---- Aislamiento: lo de otro, nunca ----
await t('u2 NO lee los datos de u1', assertFails(getDoc(d(u2, 'u1', 'data', 'mov-2026-11'))));
await t('u2 NO lista los datos de u1', assertFails(getDocs(collection(u2, 'users/u1/data'))));
await t('u2 NO escribe en u1', assertFails(setDoc(d(u2, 'u1', 'data', 'mov-2026-11'), { j: '[]' })));
await t('u2 NO borra datos de u1', assertFails(deleteDoc(d(u2, 'u1', 'data', 'meta'))));
await t('u2 NO lee las fotos de u1', assertFails(getDoc(d(u2, 'u1', 'fotos', 'g1'))));
await t('u2 NO transacciona sobre u1', assertFails(runTransaction(u2, async (tx) => { tx.set(d(u2, 'u1', 'data', 'meta'), { ts: 9 }); })));
await t('sin sesión: no lee', assertFails(getDoc(d(anon, 'u1', 'data', 'meta'))));
await t('sin sesión: no escribe', assertFails(setDoc(d(anon, 'u1', 'data', 'meta'), { ts: 9 })));

// ---- Forma y tamaño ----
await t('nombre de documento no permitido', assertFails(setDoc(d(u1, 'u1', 'data', 'malicioso'), { j: '[]' })));
await t('nombre demasiado largo (fac-2026-100)', assertFails(setDoc(d(u1, 'u1', 'data', 'fac-2026-100'), { j: '[]' })));
await t('campos extra no permitidos', assertFails(setDoc(d(u1, 'u1', 'data', 'mov-2026-10'), { j: '[]', admin: true })));
await t('«j» que no es texto', assertFails(setDoc(d(u1, 'u1', 'data', 'mov-2026-10'), { j: 5 })));
await t('«j» de 1.000.000 caracteres o más', assertFails(setDoc(d(u1, 'u1', 'data', 'mov-2026-10'), { j: 'x'.repeat(1000000) })));
await t('«ts» que no es número', assertFails(setDoc(d(u1, 'u1', 'data', 'meta'), { ts: 'mañana' })));
await t('foto con id raro (espacios y símbolos)', assertFails(setDoc(d(u1, 'u1', 'fotos', 'foto mala!'), { d: 'a' })));
await t('foto con id demasiado largo', assertFails(setDoc(d(u1, 'u1', 'fotos', 'x'.repeat(41)), { d: 'a' })));
await t('foto de 1 MB o más', assertFails(setDoc(d(u1, 'u1', 'fotos', 'g3'), { d: 'x'.repeat(1000000) })));
await t('otras rutas: el documento raíz del usuario', assertFails(setDoc(doc(u1, 'users/u1'), { a: 1 })));
await t('otras rutas: colecciones nuevas', assertFails(setDoc(doc(u1, 'otros/x'), { a: 1 })));
await t('otras rutas: subcolecciones nuevas', assertFails(setDoc(doc(u1, 'users/u1/admin/x'), { a: 1 })));

// ---- Enlaces para el cliente (enlaces/{código}) y la marca del dueño (users/{uid}/enlaces/{código}) ----
const ID = 'AbCdEfGhIjKlMnOpQrSt';
const ID2 = 'ZyXwVuTsRqPoNmLkJiHg';
const OLD = 'OldOldOldOldOldOldOl';
const soon = () => Timestamp.fromMillis(Date.now() + 2 * 864e5);
const link = (extra = {}) => ({ d: '{"v":1,"n":"John"}', exp: soon(), ...extra });
/** Como la app: la marca «es mío» y el enlace, a la vez. */
const put = (db, uid, id, data) => { const b = writeBatch(db); b.set(doc(db, 'users', uid, 'enlaces', id), {}); b.set(doc(db, 'enlaces', id), data); return b.commit(); };
await t('enlace: el conductor crea el suyo (con foto de buena calidad)', assertSucceeds(put(u1, 'u1', ID, link({ ph: '/9j/' + 'A'.repeat(199990) }))));
await t('enlace: lo actualiza (p. ej. el estado «ya estoy»)', assertSucceeds(put(u1, 'u1', ID, link({ st: 'aqui' }))));
await t('enlace: el cliente lo abre SIN cuenta con el código', assertSucceeds(getDoc(doc(anon, 'enlaces', ID))));
const seen = (await getDoc(doc(anon, 'enlaces', ID))).data(); // lo que ve el cliente
await t('enlace: NO dice de quién es (sin el uid del conductor)', Promise.resolve().then(() => { if ('o' in seen || JSON.stringify(seen).includes('u1')) throw new Error(JSON.stringify(Object.keys(seen))); }));
await t('enlace: NO se pueden listar (ni sin cuenta ni con cuenta)', assertFails(getDocs(collection(anon, 'enlaces'))));
await t('enlace: NO se pueden listar con cuenta', assertFails(getDocs(collection(u2, 'enlaces'))));
await t('enlace: la marca de dueño solo la ve su dueño', assertFails(getDoc(doc(u2, 'users', 'u1', 'enlaces', ID))));
await t('enlace: el dueño ve sus marcas (para borrarlas con la cuenta)', assertSucceeds(getDocs(collection(u1, 'users/u1/enlaces'))));
await t('enlace: otro conductor NO lo cambia', assertFails(setDoc(doc(u2, 'enlaces', ID), link())));
await t('enlace: otro conductor NO se adueña de él (marca + cambio)', assertFails(put(u2, 'u2', ID, link({ d: '{"v":1,"n":"Hack"}' }))));
await t('enlace: otro conductor NO crea la marca de un enlace ajeno', assertFails(setDoc(doc(u2, 'users', 'u2', 'enlaces', ID), {})));
await t('enlace: otro conductor NO lo borra', assertFails(deleteDoc(doc(u2, 'enlaces', ID))));
await t('enlace: sin la marca de dueño NO se crea', assertFails(setDoc(doc(u1, 'enlaces', ID2), link())));
await t('enlace: sin cuenta NO se crea', assertFails(setDoc(doc(anon, 'enlaces', ID2), link())));
await t('enlace: con el uid dentro (formato antiguo), ya no', assertFails(put(u1, 'u1', ID2, link({ o: 'u1' }))));
await t('enlace: código corto o con símbolos, no', assertFails(put(u1, 'u1', 'corto', link())));
await t('enlace: la marca con datos, no', assertFails(setDoc(doc(u1, 'users', 'u1', 'enlaces', ID2), { x: 1 })));
await t('enlace: campos extra, no', assertFails(put(u1, 'u1', ID2, link({ precio: 95 }))));
await t('enlace: datos demasiado grandes, no', assertFails(put(u1, 'u1', ID2, link({ d: 'x'.repeat(4000) }))));
await t('enlace: foto demasiado grande, no', assertFails(put(u1, 'u1', ID2, link({ ph: 'x'.repeat(200001) }))));
await t('enlace: caducidad de más de 45 días, no', assertFails(put(u1, 'u1', ID2, link({ exp: Timestamp.fromMillis(Date.now() + 50 * 864e5) }))));
await t('enlace: caducidad que no es fecha, no', assertFails(put(u1, 'u1', ID2, link({ exp: 123 }))));
// Enlaces antiguos (con «o»): su dueño los pasa al formato nuevo o los borra; otro, no
await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'enlaces', OLD), { ...link(), o: 'u1' }); });
await t('enlace antiguo: otro conductor NO se adueña', assertFails(put(u2, 'u2', OLD, link())));
await t('enlace antiguo: su dueño lo pasa al formato nuevo (sin su uid)', assertSucceeds(put(u1, 'u1', OLD, link())));
await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'enlaces', ID2), { ...link(), o: 'u1' }); });
await t('enlace antiguo: su dueño lo borra', assertSucceeds(deleteDoc(doc(u1, 'enlaces', ID2))));
await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'enlaces', ID2), link({ exp: Timestamp.fromMillis(Date.now() - 6e4) })); });
await t('enlace: caducado, el cliente ya NO lo puede abrir', assertFails(getDoc(doc(anon, 'enlaces', ID2))));
await t('enlace: el conductor borra el suyo', assertSucceeds(deleteDoc(doc(u1, 'enlaces', ID))));
await t('enlace: y su marca', assertSucceeds(deleteDoc(doc(u1, 'users', 'u1', 'enlaces', ID))));
await t('enlace: borrado, ya no se abre', assertFails(getDoc(doc(anon, 'enlaces', ID))));

// ---------- Cerrar sesión en todos los dispositivos (auth_time) ----------
const now = Math.floor(Date.now() / 1000);
const ses = (uid, at) => env.authenticatedContext(uid, { auth_time: at }).firestore();
const viejo = ses('u3', now - 3600); // el móvil perdido: entró hace una hora
const nuevo = ses('u3', now - 5); // el conductor vuelve a escribir su contraseña ahora
const ajeno = ses('u4', now);
const sec = (db, uid = 'u3') => doc(db, 'users', uid, 'sec', 'estado');
const ev = (extra = {}) => ({ t: serverTimestamp(), ev: 'entrada', d: 'iPhone · Safari', k: 'abcd1234', ...extra });
await t('seguridad: antes del cierre, cualquier sesión suya lee sus datos', assertSucceeds(getDocs(collection(viejo, 'users', 'u3', 'data'))));
await t('seguridad: guarda una entrada en su historial', assertSucceeds(setDoc(doc(viejo, 'users', 'u3', 'seg', 'e0000001'), ev())));
await t('seguridad: NO se puede poner una hora futura en el cierre', assertFails(setDoc(sec(nuevo), { nb: now + 3600 })));
await t('seguridad: NO un cierre posterior a tu propia entrada (te dejaría fuera)', assertFails(setDoc(sec(viejo), { nb: now - 5 })));
await t('seguridad: otro conductor NO cierra tus sesiones', assertFails(setDoc(sec(ajeno, 'u3'), { nb: now - 5 })));
await t('seguridad: el conductor cierra todas las sesiones anteriores', assertSucceeds(setDoc(sec(nuevo), { nb: now - 5 })));
await t('seguridad: la sesión vieja ya NO lee sus datos', assertFails(getDocs(collection(viejo, 'users', 'u3', 'data'))));
await t('seguridad: ni escribe', assertFails(setDoc(doc(viejo, 'users', 'u3', 'data', 'meta'), { ts: 1 })));
await t('seguridad: ni ve sus fotos', assertFails(getDocs(collection(viejo, 'users', 'u3', 'fotos'))));
await t('seguridad: ni crea enlaces para clientes', assertFails(setDoc(doc(viejo, 'users', 'u3', 'enlaces', 'ZZZZZZZZZZZZZZZZZZZ1'), {})));
await t('seguridad: ni lee el historial', assertFails(getDocs(collection(viejo, 'users', 'u3', 'seg'))));
await t('seguridad: ni deshace el cierre', assertFails(setDoc(sec(viejo), { nb: now - 7200 })));
await t('seguridad: ni lo borra', assertFails(deleteDoc(sec(viejo))));
await t('seguridad: la sesión vieja SÍ puede leer el estado (para saber que está cerrada y salir)', assertSucceeds(getDoc(sec(viejo))));
await t('seguridad: la sesión nueva lo lee y escribe todo como siempre', assertSucceeds(setDoc(doc(nuevo, 'users', 'u3', 'data', 'meta'), { ts: 2 })));
await t('seguridad: el cierre no se puede echar atrás ni con la sesión nueva', assertFails(setDoc(sec(nuevo), { nb: now - 7200 })));
await t('seguridad: el historial NO se puede modificar', assertFails(setDoc(doc(nuevo, 'users', 'u3', 'seg', 'e0000001'), ev({ d: 'falso' }))));
await t('seguridad: el historial NO admite horas inventadas', assertFails(setDoc(doc(nuevo, 'users', 'u3', 'seg', 'e0000002'), ev({ t: Timestamp.fromMillis(Date.now() - 864e5) }))));
await t('seguridad: ni tipos de evento desconocidos', assertFails(setDoc(doc(nuevo, 'users', 'u3', 'seg', 'e0000003'), ev({ ev: 'admin' }))));
await t('seguridad: ni campos extra (p. ej. contraseñas o tokens)', assertFails(setDoc(doc(nuevo, 'users', 'u3', 'seg', 'e0000004'), ev({ token: 'x' }))));
await t('seguridad: otro conductor NO lee tu historial', assertFails(getDocs(collection(ajeno, 'users', 'u3', 'seg'))));
await t('seguridad: otro conductor NO escribe en tu historial', assertFails(setDoc(doc(ajeno, 'users', 'u3', 'seg', 'e0000005'), ev())));
await t('seguridad: otro conductor NO lee tu estado', assertFails(getDoc(sec(ajeno, 'u3'))));
await t('seguridad: los conductores sin cierre siguen igual (u1)', assertSucceeds(getDocs(collection(u1, 'users', 'u1', 'data'))));

// ---------- EQUIPO: titular (T) y dos trabajadores (W1, W2) ----------
const who = (uid, email, verified = true) => env.authenticatedContext(uid, { email, email_verified: verified }).firestore();
const T = who('tit', 'titular@ejemplo.com');
const W1 = who('w1', 'ana@ejemplo.com');
const W2 = who('w2', 'luis@ejemplo.com');
const W1sin = who('w1', 'ana@ejemplo.com', false); // email sin confirmar
const FALSO = who('w9', 'ana@ejemplo.com'.toUpperCase()); // mismo email en mayúsculas, otra cuenta (no confirmada aparte)
const I1 = 'Inv1Inv1Inv1Inv1Inv1Inv1';
const I2 = 'Inv2Inv2Inv2Inv2Inv2Inv2';
const I3 = 'Inv3Inv3Inv3Inv3Inv3Inv3';
const in7 = () => Timestamp.fromMillis(Date.now() + 7 * 864e5);
const inv = (extra = {}) => ({ t: 'tit', tn: 'Alejandro', n: 'Ana', a: 'García', e: 'ana@ejemplo.com', exp: in7(), ...extra });
const accept = (db, w, code, data = {}) => {
  const b = writeBatch(db);
  b.set(doc(db, 'equipos', 'tit', 'miembros', w), { n: 'Ana', a: 'García', e: 'ana@ejemplo.com', on: true, desde: serverTimestamp(), inv: code, ...data });
  b.delete(doc(db, 'invitaciones', code));
  b.set(doc(db, 'users', w, 'equipo', 'tit'), { tn: 'Alejandro' });
  return b.commit();
};
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  for (const [w, j] of [['w1', '[{"id":"a","i":100}]'], ['w2', '[{"id":"b","i":40}]']]) {
    await setDoc(doc(db, 'users/' + w + '/data/mov-2026-12'), { j });
    await setDoc(doc(db, 'users/' + w + '/data/jor-2026-12'), { j: '[]' });
    await setDoc(doc(db, 'users/' + w + '/data/cfg'), { j: '{"cfg":{"nif":"12345678Z"}}' });
    await setDoc(doc(db, 'users/' + w + '/data/fac-2026'), { j: '[]' });
  }
});
// Invitar
await t('equipo: el titular invita a Ana (su email)', assertSucceeds(setDoc(doc(T, 'invitaciones', I1), inv())));
await t('equipo: NO se invita en nombre de otro titular', assertFails(setDoc(doc(W2, 'invitaciones', I2), inv({ t: 'tit' }))));
await t('equipo: NO una invitación de más de 15 días', assertFails(setDoc(doc(T, 'invitaciones', I2), inv({ exp: Timestamp.fromMillis(Date.now() + 20 * 864e5) }))));
await t('equipo: NO un email mal escrito o con mayúsculas', assertFails(setDoc(doc(T, 'invitaciones', I2), inv({ e: 'Ana@Ejemplo.com' }))));
await t('equipo: NO campos de más en la invitación', assertFails(setDoc(doc(T, 'invitaciones', I2), inv({ rol: 'admin' }))));
await t('equipo: el titular ve sus invitaciones', assertSucceeds(getDocs(query(collection(T, 'invitaciones'), where('t', '==', 'tit')))));
await t('equipo: otro NO lista las invitaciones del titular', assertFails(getDocs(query(collection(W2, 'invitaciones'), where('t', '==', 'tit')))));
await t('equipo: Ana (email confirmado) ve SU invitación', assertSucceeds(getDoc(doc(W1, 'invitaciones', I1))));
await t('equipo: Luis NO ve la invitación de Ana', assertFails(getDoc(doc(W2, 'invitaciones', I1))));
await t('equipo: con el email sin confirmar, NO', assertFails(getDoc(doc(W1sin, 'invitaciones', I1))));
// Aceptar
await t('equipo: Luis NO acepta la invitación de Ana', assertFails(accept(W2, 'w2', I1, { e: 'luis@ejemplo.com' })));
await t('equipo: Ana NO acepta cambiando su nombre o su email', assertFails(accept(W1, 'w1', I1, { n: 'Jefa' })));
await t('equipo: NO se entra sin gastar la invitación', assertFails(setDoc(doc(W1, 'equipos', 'tit', 'miembros', 'w1'), { n: 'Ana', a: 'García', e: 'ana@ejemplo.com', on: true, desde: serverTimestamp(), inv: I1 })));
await t('equipo: NO se mete a otro (Ana no puede dar de alta a Luis)', assertFails(accept(W1, 'w2', I1)));
await t('equipo: Ana acepta (entra, gasta la invitación y se apunta en su zona)', assertSucceeds(accept(W1, 'w1', I1)));
await t('equipo: la invitación ya NO sirve otra vez', assertFails(accept(FALSO, 'w9', I1)));
await t('equipo: Luis: invitación y aceptación', assertSucceeds(setDoc(doc(T, 'invitaciones', I2), inv({ n: 'Luis', a: 'Pérez', e: 'luis@ejemplo.com' }))));
await t('equipo: Luis entra', assertSucceeds(accept(W2, 'w2', I2, { n: 'Luis', a: 'Pérez', e: 'luis@ejemplo.com' })));
// Lo que ve cada uno
await t('equipo: el titular lee la caja de Ana', assertSucceeds(getDoc(doc(T, 'users', 'w1', 'data', 'mov-2026-12'))));
await t('equipo: el titular lee las jornadas de Luis', assertSucceeds(getDoc(doc(T, 'users', 'w2', 'data', 'jor-2026-12'))));
await t('equipo: el titular NO lee los ajustes (NIF…) de Ana', assertFails(getDoc(doc(T, 'users', 'w1', 'data', 'cfg'))));
await t('equipo: el titular NO lee las facturas de Ana', assertFails(getDoc(doc(T, 'users', 'w1', 'data', 'fac-2026'))));
await t('equipo: el titular NO lista toda la zona de Ana', assertFails(getDocs(collection(T, 'users', 'w1', 'data'))));
await t('equipo: el titular NO cambia la facturación de Ana', assertFails(setDoc(doc(T, 'users', 'w1', 'data', 'mov-2026-12'), { j: '[]' })));
await t('equipo: el titular NO borra la caja de Ana', assertFails(deleteDoc(doc(T, 'users', 'w1', 'data', 'mov-2026-12'))));
await t('equipo: Ana NO lee la caja de Luis', assertFails(getDoc(doc(W1, 'users', 'w2', 'data', 'mov-2026-12'))));
await t('equipo: Ana NO cambia la caja de Luis', assertFails(setDoc(doc(W1, 'users', 'w2', 'data', 'mov-2026-12'), { j: '[]' })));
await t('equipo: Ana NO ve la lista del equipo', assertFails(getDocs(collection(W1, 'equipos', 'tit', 'miembros'))));
await t('equipo: Ana NO ve la ficha de Luis', assertFails(getDoc(doc(W1, 'equipos', 'tit', 'miembros', 'w2'))));
await t('equipo: Ana ve SU ficha', assertSucceeds(getDoc(doc(W1, 'equipos', 'tit', 'miembros', 'w1'))));
await t('equipo: Ana NO se reactiva ni se cambia sus datos', assertFails(setDoc(doc(W1, 'equipos', 'tit', 'miembros', 'w1'), { n: 'Ana', a: 'García', e: 'ana@ejemplo.com', on: true, inv: I1 }, { merge: true })));
await t('equipo: Ana NO lee las jornadas del titular', assertFails(getDoc(doc(W1, 'users', 'tit', 'data', 'mov-2026-12'))));
await t('equipo: el titular lista su equipo', assertSucceeds(getDocs(collection(T, 'equipos', 'tit', 'miembros'))));
await t('equipo: otro titular NO lee a Ana', assertFails(getDoc(doc(u1, 'users', 'w1', 'data', 'mov-2026-12'))));
// Desactivar, cambiar, eliminar, salir
await t('equipo: el titular desactiva a Luis', assertSucceeds(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w2'), { on: false }, { merge: true })));
await t('equipo: desactivado, el titular YA NO lee su caja', assertFails(getDoc(doc(T, 'users', 'w2', 'data', 'mov-2026-12'))));
await t('equipo: el titular lo vuelve a activar y cambia sus apellidos', assertSucceeds(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w2'), { on: true, a: 'Pérez Ruiz' }, { merge: true })));
await t('equipo: el titular NO cambia el email de Ana', assertFails(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w1'), { e: 'otro@ejemplo.com' }, { merge: true })));
await t('equipo: Luis sale del equipo', assertSucceeds(deleteDoc(doc(W2, 'equipos', 'tit', 'miembros', 'w2'))));
await t('equipo: fuera del equipo, el titular YA NO lee a Luis', assertFails(getDoc(doc(T, 'users', 'w2', 'data', 'mov-2026-12'))));
await t('equipo: el titular elimina a Ana', assertSucceeds(deleteDoc(doc(T, 'equipos', 'tit', 'miembros', 'w1'))));
await t('equipo: eliminada, el titular YA NO lee a Ana', assertFails(getDoc(doc(T, 'users', 'w1', 'data', 'mov-2026-12'))));
await t('equipo: NO apuntarse «en el equipo de» sin estarlo', assertFails(setDoc(doc(W2, 'users', 'w2', 'equipo', 'otro'), { tn: 'X' })));
await t('equipo: el titular cancela una invitación', assertSucceeds(setDoc(doc(T, 'invitaciones', I3), inv()).then(() => deleteDoc(doc(T, 'invitaciones', I3)))));

// ---------- SELECTOR DE USUARIO: el titular apunta por su trabajador solo con permiso ----------
const W5 = who('w5', 'eva@ejemplo.com');
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'equipos/tit/miembros/w5'), { n: 'Eva', e: 'eva@ejemplo.com', on: true, inv: I3 });
  await setDoc(doc(db, 'users/w5/data/mov-2026-12'), { j: '[]' });
  await setDoc(doc(db, 'users/w5/data/meta'), { ts: 1 });
  await setDoc(doc(db, 'users/w5/data/cfg'), { j: '{}' });
});
const evaMov = (db) => doc(db, 'users', 'w5', 'data', 'mov-2026-12');
await t('selector: el titular lee la marca de versión de Eva', assertSucceeds(getDoc(doc(T, 'users', 'w5', 'data', 'meta'))));
await t('selector: SIN permiso, el titular NO apunta en la caja de Eva', assertFails(setDoc(evaMov(T), { j: '[{"id":"x","i":20}]' })));
await t('selector: el titular le da (y se da) el permiso «apuntar»', assertSucceeds(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w5'), { pm: { apuntar: true, fac: false } }, { merge: true })));
await t('selector: NO permisos inventados', assertFails(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w5'), { pm: { admin: true } }, { merge: true })));
await t('selector: NO permisos que no sean sí/no', assertFails(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w5'), { pm: { apuntar: 'si' } }, { merge: true })));
await t('selector: Eva NO se cambia los permisos', assertFails(setDoc(doc(W5, 'equipos', 'tit', 'miembros', 'w5'), { pm: { fac: true } }, { merge: true })));
await t('selector: con el permiso pero SIN el «sí» de Eva, el titular NO apunta', assertFails(setDoc(evaMov(T), { j: '[{"id":"x","i":20}]' })));
await t('selector: el titular NO puede poner el «sí» por Eva', assertFails(setDoc(doc(T, 'users', 'w5', 'equipo', 'tit'), { ok: true })));
await t('selector: el titular ve si Eva lo ha aceptado', assertSucceeds(getDoc(doc(T, 'users', 'w5', 'equipo', 'tit'))));
await t('selector: otro conductor NO ve el «sí» de Eva', assertFails(getDoc(doc(u1, 'users', 'w5', 'equipo', 'tit'))));
await t('selector: NO un «sí» que no sea sí/no', assertFails(setDoc(doc(W5, 'users', 'w5', 'equipo', 'tit'), { ok: 'si' })));
await t('selector: NO un «sí» para un titular que no es el suyo', assertFails(setDoc(doc(W5, 'users', 'w5', 'equipo', 'otro'), { ok: true })));
await t('selector: Eva acepta en su app que su titular apunte por ella', assertSucceeds(setDoc(doc(W5, 'users', 'w5', 'equipo', 'tit'), { ok: true }, { merge: true })));
await t('selector: con permiso, el titular apunta en la caja de Eva (transacción con la marca de versión)', assertSucceeds(runTransaction(T, async (tx) => {
  await tx.get(doc(T, 'users', 'w5', 'data', 'meta'));
  await tx.get(evaMov(T));
  tx.set(evaMov(T), { j: '[{"id":"x","i":20}]' });
  tx.set(doc(T, 'users', 'w5', 'data', 'meta'), { ts: 2 });
})));
await t('selector: …y en su jornada de un mes', assertSucceeds(setDoc(doc(T, 'users', 'w5', 'data', 'jor-2026-12'), { j: '[]' })));
await t('selector: NUNCA en sus ajustes', assertFails(setDoc(doc(T, 'users', 'w5', 'data', 'cfg'), { j: '{}' })));
await t('selector: NUNCA en sus facturas', assertFails(setDoc(doc(T, 'users', 'w5', 'data', 'fac-2026'), { j: '[]' })));
await t('selector: NUNCA borrar su caja', assertFails(deleteDoc(evaMov(T))));
await t('selector: NUNCA vaciar o recortar su caja saltándose la app (solo añadir)', assertFails(setDoc(evaMov(T), { j: '[]' })));
await t('selector: NUNCA hacer retroceder su marca de versión', assertFails(setDoc(doc(T, 'users', 'w5', 'data', 'meta'), { ts: 1 })));
await t('selector: añadir otro apunte sí', assertSucceeds(setDoc(evaMov(T), { j: '[{"id":"x","i":20},{"id":"y","i":5}]' })));
await t('selector: NUNCA campos raros', assertFails(setDoc(evaMov(T), { j: '[]', otro: 1 })));
await t('selector: otro conductor NO apunta en la caja de Eva', assertFails(setDoc(evaMov(u1), { j: '[]' })));
await t('selector: desactivada, el titular ya NO apunta', assertSucceeds(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w5'), { on: false }, { merge: true })).then(() => assertFails(setDoc(evaMov(T), { j: '[]' }))));
await t('selector: quitado el permiso (y activa), ya NO apunta', assertSucceeds(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w5'), { on: true, pm: { apuntar: false } }, { merge: true })).then(() => assertFails(setDoc(evaMov(T), { j: '[]' }))));
await t('selector: con permiso otra vez, apunta', assertSucceeds(setDoc(doc(T, 'equipos', 'tit', 'miembros', 'w5'), { pm: { apuntar: true } }, { merge: true })).then(() => assertSucceeds(setDoc(evaMov(T), { j: '[{"id":"x","i":20},{"id":"y","i":5},{"id":"z","i":1}]' }))));
await t('selector: Eva quita su «sí» y el titular ya NO apunta', assertSucceeds(setDoc(doc(W5, 'users', 'w5', 'equipo', 'tit'), { ok: false }, { merge: true })).then(() => assertFails(setDoc(evaMov(T), { j: '[{"id":"x","i":20},{"id":"y","i":5},{"id":"z","i":1},{"id":"w","i":2}]' }))));
await t('selector: Eva sigue con su caja (la de verdad)', assertSucceeds(setDoc(evaMov(W5), { j: '[{"id":"x","i":20}]' })));

await env.cleanup();
console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
process.exit(res.every(Boolean) ? 0 : 1);
