// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Copias de seguridad cifradas con contraseña (funciones puras; WebCrypto del navegador, sin librerías).
// - AES-256-GCM: si alguien cambia un solo byte del archivo, no se descifra (no se restaura nada roto).
// - La clave sale de la contraseña con PBKDF2-SHA-256 y 600.000 vueltas (recomendación OWASP 2023),
//   con sal al azar: la misma contraseña da archivos distintos y probar contraseñas es muy lento.
// - La contraseña no se guarda en ningún sitio: si se olvida, la copia cifrada no se puede abrir.
const ITER = 600000;
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** ¿Es una copia cifrada de Rutivo? */
export function isEncryptedBackup(text) {
  try { const d = JSON.parse(String(text).trim()); return !!(d && d.rutivoCifrado === 1 && d.c && d.s && d.iv); } catch { return false; }
}

/** Requisitos mínimos de la contraseña de la copia (la ve solo el conductor; no se puede recuperar). */
export function backupPasswordProblem(pw) {
  const p = String(pw || '');
  if (p.length < 8) return 'Mínimo 8 caracteres.';
  if (!/[a-zA-ZñÑ]/.test(p) || !/\d/.test(p)) return 'Usa letras y números.';
  return '';
}

/** Cifra el texto de la copia. Devuelve el texto del archivo (JSON). */
export async function encryptBackup(text, password, iter = ITER) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt, iter);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('rutivo-copia-1') }, key, enc.encode(text)));
  return JSON.stringify({ rutivoCifrado: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', it: iter, s: b64(salt), iv: b64(iv), c: b64(c) });
}

/** Descifra el archivo. Lanza Error('contraseña') si la contraseña no es la buena o el archivo está alterado. */
export async function decryptBackup(fileText, password) {
  const d = JSON.parse(String(fileText).trim());
  if (d.rutivoCifrado !== 1) throw new Error('formato');
  const it = Math.min(5e6, Math.max(100000, +d.it || ITER)); // un archivo manipulado no puede pedir 0 vueltas ni bloquear el móvil
  try {
    const key = await keyFrom(password, unb64(d.s), it);
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv), additionalData: enc.encode('rutivo-copia-1') }, key, unb64(d.c)));
  } catch {
    throw new Error('contraseña');
  }
}
