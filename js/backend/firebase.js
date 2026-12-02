// Conexión con Firebase: cuentas (Authentication) y datos (Firestore).
// Se carga solo si hay FIREBASE_CONFIG, así la versión sin nube no descarga nada.
//
// Estructura en Firestore (ver firestore.rules):
//   users/{uid}/data/{trozo}   datos de la app, troceados por mes/año
//   users/{uid}/fotos/{id}     fotos de facturas de gasolina
//   enlaces/{código}           enlaces para el cliente (los abre sin cuenta quien tenga el código)
//   users/{uid}/enlaces/{código}  marca privada «este enlace es mío» (el enlace no dice de quién es)
import { APP_CHECK_SITE_KEY, FIREBASE_CONFIG, FIREBASE_SDK } from '../config.js';

let sdk = null;

async function load() {
  if (sdk) return sdk;
  const [app, auth, fs] = await Promise.all([
    import(FIREBASE_SDK + '/firebase-app.js'),
    import(FIREBASE_SDK + '/firebase-auth.js'),
    import(FIREBASE_SDK + '/firebase-firestore.js'),
  ]);
  const firebaseApp = app.initializeApp(FIREBASE_CONFIG);
  // App Check (preparado, APAGADO mientras APP_CHECK_SITE_KEY esté vacío): solo la
  // app real podrá usar Firebase. Para activarlo ver SEGURIDAD.md (clave reCAPTCHA
  // Enterprise + líneas de la CSP + «Aplicar» en la consola de Firebase).
  if (APP_CHECK_SITE_KEY) {
    // Si App Check no puede arrancar (sin conexión, reCAPTCHA bloqueado…), la app sigue igual:
    // mientras no se pulse «Aplicar» en Firebase, Firestore funciona sin el token.
    try {
      const ac = await import(FIREBASE_SDK + '/firebase-app-check.js');
      ac.initializeAppCheck(firebaseApp, { provider: new ac.ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
    } catch {
      /* sin App Check esta vez */
    }
  }
  const authInstance = auth.getAuth(firebaseApp);
  authInstance.languageCode = 'es';
  sdk = { auth, fs, authInstance, db: fs.getFirestore(firebaseApp) };
  return sdk;
}

/** Mensajes de error de Firebase en español. */
const ERRORS = {
  'auth/email-already-in-use': 'Ya hay una cuenta con ese email. Entra con tu contraseña.',
  'auth/invalid-email': 'El email no es válido.',
  'auth/missing-email': 'Escribe tu email.',
  'auth/weak-password': 'La contraseña es demasiado débil: mínimo 8 caracteres, con letras y números.',
  'auth/password-does-not-meet-requirements': 'La contraseña no cumple los requisitos: mínimo 8 caracteres, con letras y números.',
  'auth/too-many-requests-verify': 'Ya te hemos enviado el email hace poco. Espera unos minutos.',
  'auth/missing-password': 'Escribe tu contraseña.',
  'auth/invalid-credential': 'Email o contraseña incorrectos.',
  'auth/wrong-password': 'Email o contraseña incorrectos.',
  'auth/user-not-found': 'Email o contraseña incorrectos.',
  'auth/user-disabled': 'Esta cuenta está desactivada.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a probar.',
  'auth/network-request-failed': 'Sin conexión. Revisa internet e inténtalo otra vez.',
};
export const authErrorMessage = (err) => ERRORS[err && err.code] || 'No se pudo completar. Inténtalo otra vez.';

/**
 * Empieza a escuchar la sesión. `onChange(user|null)` se llama al arrancar y
 * cada vez que se entra o se sale. Lanza si no se puede cargar Firebase
 * (normalmente, por falta de conexión).
 */
export async function watchSession(onChange) {
  const { auth, authInstance } = await load();
  auth.onAuthStateChanged(authInstance, (u) => onChange(u ? { uid: u.uid, email: u.email, emailVerified: !!u.emailVerified } : null));
}

export async function register(email, password) {
  const { auth, authInstance } = await load();
  const cred = await auth.createUserWithEmailAndPassword(authInstance, email, password);
  // Email de confirmación (no bloquea: se puede usar la app mientras tanto)
  try {
    await auth.sendEmailVerification(cred.user);
  } catch {
    /* se podrá reenviar desde Cuenta */
  }
}

/** Vuelve a enviar el email de confirmación. */
export async function resendVerification() {
  const { auth, authInstance } = await load();
  if (authInstance.currentUser) await auth.sendEmailVerification(authInstance.currentUser);
}

/** ¿Ya confirmó el email? (lo pregunta al servidor) */
export async function refreshVerified() {
  const { authInstance } = await load();
  const u = authInstance.currentUser;
  if (!u) return false;
  await u.reload();
  return !!u.emailVerified;
}

export async function login(email, password) {
  const { auth, authInstance } = await load();
  await auth.signInWithEmailAndPassword(authInstance, email, password);
}

// ---------- seguridad de la cuenta ----------
const EVENTOS = ['entrada', 'nuevo-dispositivo', 'cierre-global', 'cambio-clave', 'clave-olvidada', 'cuenta-creada'];
const DEV_KEY = 'rutivoDispositivo';
const rid = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((x) => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[x % 57]).join(''); };
/** Este dispositivo: un código al azar (no dice quién eres) y una descripción corta («iPhone · Safari»). */
export function deviceInfo() {
  let k = null;
  try { k = localStorage.getItem(DEV_KEY); if (!/^[A-Za-z0-9]{8,16}$/.test(k || '')) { k = rid(12); localStorage.setItem(DEV_KEY, k); } } catch { k = k || rid(12); }
  const ua = navigator.userAgent || '';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Otro';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'navegador';
  const app = (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) || navigator.standalone ? ' (app)' : '';
  return { k, d: (os + ' · ' + br + app).slice(0, 60) };
}
/** Apunta un evento en el historial de seguridad de la cuenta (sin contraseñas, tokens ni ubicación). */
export async function logSecurity(ev) {
  if (!EVENTOS.includes(ev)) return false;
  const { fs, authInstance, db } = await load();
  const u = authInstance.currentUser;
  if (!u) return false;
  const { k, d } = deviceInfo();
  try {
    await fs.setDoc(fs.doc(db, 'users', u.uid, 'seg', Date.now().toString(36) + rid(6)), { t: fs.serverTimestamp(), ev, d, k });
    return true;
  } catch { return false; } // reglas antiguas o sin conexión: no impide nada
}
/** Las últimas entradas del historial de seguridad, de la más nueva a la más antigua. */
export async function securityLog(n = 20) {
  const { fs, authInstance, db } = await load();
  const u = authInstance.currentUser;
  if (!u) return [];
  const snap = await fs.getDocs(fs.query(fs.collection(db, 'users', u.uid, 'seg'), fs.orderBy('t', 'desc'), fs.limit(n)));
  const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : t && t.__ts ? t.__ts : +t || 0);
  return snap.docs.map((x) => { const v = x.data(); return { id: x.id, at: ms(v.t), ev: v.ev, d: v.d, k: v.k }; }).sort((a, b) => b.at - a.at).slice(0, n);
}
/** Al entrar con la contraseña: «entrada» o, si este dispositivo no había entrado nunca en esta cuenta, «nuevo-dispositivo». */
export async function noteSignIn(kind = 'entrada') {
  const { authInstance } = await load();
  const u = authInstance.currentUser;
  if (!u) return;
  const seen = 'rutivoDispVisto_' + u.uid;
  let known = false;
  try { known = localStorage.getItem(seen) === '1'; } catch { /* sin almacenamiento */ }
  const ok = await logSecurity(kind === 'cuenta-creada' ? kind : known ? 'entrada' : 'nuevo-dispositivo');
  if (ok) try { localStorage.setItem(seen, '1'); } catch { /* sin almacenamiento */ }
}
/**
 * «Cerrar sesión en todos los dispositivos»: pide la contraseña (Firebase la comprueba) y guarda
 * desde cuándo valen las sesiones. Las reglas rechazan desde ese momento cualquier sesión anterior;
 * esta (recién comprobada) sigue dentro.
 */
export async function signOutEverywhere(password) {
  const { auth, fs, authInstance, db } = await load();
  const user = authInstance.currentUser;
  await auth.reauthenticateWithCredential(user, auth.EmailAuthProvider.credential(user.email, password));
  const tok = await user.getIdTokenResult(true);
  const nb = Math.floor(Number(tok.claims.auth_time));
  if (!Number.isFinite(nb) || nb <= 0) throw Object.assign(new Error('sin hora de sesión'), { code: 'auth/internal-error' });
  await fs.setDoc(fs.doc(db, 'users', user.uid, 'sec', 'estado'), { nb });
  await logSecurity('cierre-global');
}
/** ¿Se cerró esta sesión desde otro dispositivo? (la sesión es anterior al último «cerrar en todos») */
export async function sessionRevoked() {
  const { fs, authInstance, db } = await load();
  const user = authInstance.currentUser;
  if (!user) return false;
  try {
    const snap = await fs.getDoc(fs.doc(db, 'users', user.uid, 'sec', 'estado'));
    if (!snap.exists()) return false;
    const tok = await user.getIdTokenResult();
    return Number(tok.claims.auth_time) < Number(snap.data().nb);
  } catch { return false; }
}

export async function resetPassword(email) {
  const { auth, authInstance } = await load();
  await auth.sendPasswordResetEmail(authInstance, email);
}

export async function logout() {
  const { auth, authInstance } = await load();
  await auth.signOut(authInstance);
}

/**
 * Borra la cuenta y todos sus datos en la nube. Pide la contraseña porque
 * Firebase exige haber entrado hace poco para borrar una cuenta.
 * `beforeDelete()` se llama tras comprobar la contraseña y antes de borrar.
 * `linkIds`: los enlaces para el cliente que creó (enlaces/{código}), que también se borran.
 */
export async function deleteAccount(password, beforeDelete, linkIds = []) {
  const { auth, fs, authInstance, db } = await load();
  const user = authInstance.currentUser;
  await auth.reauthenticateWithCredential(user, auth.EmailAuthProvider.credential(user.email, password));
  beforeDelete();
  // Sus enlaces para el cliente: los de sus marcas privadas y los que conoce este móvil.
  // Si alguno ya no existe (caducado y borrado, de otro móvil…), da igual: se sigue.
  const marks = await fs.getDocs(fs.collection(db, 'users', user.uid, 'enlaces')).catch(() => ({ docs: [] }));
  const ids = new Set([...linkIds, ...marks.docs.map((d) => d.id)].filter((id) => /^[A-Za-z0-9]{20}$/.test(id)));
  await Promise.allSettled([...ids].map((id) => fs.deleteDoc(fs.doc(db, 'enlaces', id))));
  for (const name of ['data', 'fotos', 'enlaces', 'seg', 'sec']) {
    // Las marcas de enlaces solo existen con las reglas nuevas: con las antiguas no se pueden
    // ni leer ni crear (no hay ninguna), así que ese «no» no debe impedir borrar la cuenta.
    // Datos y fotos, en cambio, se borran sí o sí: si falla, no se borra la cuenta.
    const snap = await fs.getDocs(fs.collection(db, 'users', user.uid, name))
      .catch((e) => { if ((name === 'enlaces' || name === 'seg' || name === 'sec') && e && e.code === 'permission-denied') return { docs: [] }; throw e; }); // reglas antiguas
    await Promise.all(snap.docs.map((d) => fs.deleteDoc(d.ref)));
  }
  await auth.deleteUser(user);
}

/**
 * Almacén remoto del usuario con la misma forma que usa cloud.js:
 * list() → [{id, data}], put(id, data), remove(id), y fotos.
 */
export function userStore(uid) {
  const { fs, db } = sdk;
  const data = () => fs.collection(db, 'users', uid, 'data');
  const photo = (id) => fs.doc(db, 'users', uid, 'fotos', id);
  return {
    async list() {
      const snap = await fs.getDocs(data());
      return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    },
    put: (id, value) => fs.setDoc(fs.doc(data(), id), value),
    remove: (id) => fs.deleteDoc(fs.doc(data(), id)),
    async get(id) {
      const snap = await fs.getDoc(fs.doc(data(), id));
      return snap.exists() ? snap.data() : null;
    },
    /**
     * Escribe varios documentos y la marca de versión en UNA transacción, solo si
     * la marca sigue siendo `expectTs` (nadie ha escrito desde que se leyó). Si
     * otro móvil escribió entre medias, falla con code 'stale' y no se escribe nada.
     */
    commit: ({ sets = {}, deletes = [], expectTs, newTs }) => fs.runTransaction(db, async (tx) => {
      const metaRef = fs.doc(data(), 'meta');
      const snap = await tx.get(metaRef);
      const cur = snap.exists() && typeof snap.data().ts === 'number' ? snap.data().ts : null;
      if (cur !== expectTs) throw Object.assign(new Error('stale'), { code: 'stale' });
      for (const [id, value] of Object.entries(sets)) tx.set(fs.doc(data(), id), value);
      for (const id of deletes) tx.delete(fs.doc(data(), id));
      tx.set(metaRef, { ts: newTs });
    }),
    putPhoto: (id, dataUrl) => fs.setDoc(photo(id), { d: dataUrl }),
    async getPhoto(id) {
      const snap = await fs.getDoc(photo(id));
      return snap.exists() ? snap.data().d : null;
    },
    removePhoto: (id) => fs.deleteDoc(photo(id)),
    /** Enlace para el cliente: `rec` = {d, ph?}; `exp` = hasta cuándo se puede abrir (ms). */
    // El enlace va sin tu uid; «es mío» se apunta en tu zona privada (las dos cosas a la vez)
    async putLink(id, rec, exp) {
      const b = fs.writeBatch(db);
      b.set(fs.doc(db, 'users', uid, 'enlaces', id), {});
      b.set(fs.doc(db, 'enlaces', id), { ...rec, exp: fs.Timestamp.fromMillis(exp) });
      try {
        await b.commit();
      } catch (err) {
        if (!err || err.code !== 'permission-denied') throw err;
        // Reglas de Firebase anteriores (aún no actualizadas): el formato de antes
        await fs.setDoc(fs.doc(db, 'enlaces', id), { ...rec, o: uid, exp: fs.Timestamp.fromMillis(exp) });
      }
    },
    async removeLink(id) {
      await fs.deleteDoc(fs.doc(db, 'enlaces', id)); // primero el enlace (para borrarlo hace falta la marca)
      await fs.deleteDoc(fs.doc(db, 'users', uid, 'enlaces', id)).catch(() => {});
    },
  };
}
