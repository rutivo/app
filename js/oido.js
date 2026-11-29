// «Oído» de Rutivo: reconocimiento de voz Whisper dentro del móvil (gratis, sin
// enviar el audio a nadie). El modelo para las órdenes (~240 MB) se descarga la
// primera vez y queda guardado. Corre en un hilo aparte.

let worker = null;
let seq = 0;
const waiting = new Map();
let progressCb = () => {};

/**
 * Origen de descarga del reconocedor. Solo las pruebas automáticas (en
 * localhost) pueden cambiarlo; en la app publicada se ignora siempre.
 */
const earSrc = () => (['localhost', '127.0.0.1'].includes(location.hostname) && self.__rutivoEarSrc) || null;

function start() {
  if (worker) return worker;
  worker = new Worker(new URL('./oidoWorker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') return progressCb(m);
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error));
    else w.resolve(m.text);
  };
  worker.onerror = (e) => {
    for (const w of waiting.values()) w.reject(new Error(e.message || 'oido'));
    waiting.clear();
  };
  return worker;
}

const call = (type, payload, transfer) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    start().postMessage({ id, type, ...payload }, transfer || []);
  });

// Dos tamaños (ver oidoWorker.js): «small» para entender las órdenes y «base» para
// vigilar «Oye Rutivo» y de reserva. Si un móvil no puede con «small» (memoria),
// se usa «base» y la voz sigue funcionando.
const ready = { small: false, base: false };
const loading = {};

// Si el móvil se queda sin memoria con el reconocedor, el sistema reinicia la app (no hay error que
// capturar). Se apunta qué modelo estaba trabajando; si al abrir sigue apuntado, la app murió con él:
// desde entonces se usa el ligero (si muere dos veces con el ligero, «Oye Rutivo» se desactiva en ese móvil).
// En iPhone se usa siempre el ligero: con el grande el iPhone reinicia la app.
const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const mark = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const flag = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
if (flag('oidoEnCurso_small')) mark('oidoSoloLigero', '1');
else if (flag('oidoEnCurso_base')) mark('oidoSinMemoria', String((+flag('oidoSinMemoria') || 0) + 1));
const clearMarks = () => { mark('oidoEnCurso_small', null); mark('oidoEnCurso_base', null); };
clearMarks();
// Cerrar la app o pasarla al fondo NO es quedarse sin memoria: se borran las marcas
if (typeof addEventListener === 'function') {
  addEventListener('pagehide', clearMarks);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clearMarks(); });
}
const busy = { small: 0, base: 0 };
async function guarded(model, p) {
  busy[model]++;
  mark('oidoEnCurso_' + model, '1');
  try { return await p; } finally { if (--busy[model] === 0) mark('oidoEnCurso_' + model, null); }
}
let smallBroken = IOS || flag('oidoSoloLigero') === '1';

/** El tamaño que se usa para las órdenes ahora mismo. */
export const commandModel = () => (smallBroken ? 'base' : 'small');
export const earReadyFor = (model) => !!ready[model];

/**
 * Descarga/prepara un modelo (`small` por defecto). `onProgress({loaded, total})` mientras baja.
 * Si «small» no se puede cargar, prepara «base» en su lugar.
 */
export function prepareEar(onProgress = () => {}, model = commandModel()) {
  if (model === 'small' && smallBroken) model = 'base'; // este móvil no puede con el grande
  let last = Date.now();
  progressCb = (p) => { last = Date.now(); onProgress(p); };
  if (ready[model]) return Promise.resolve();
  if (!loading[model]) {
    loading[model] = guarded(model, call('load', { src: earSrc(), model })).then(() => { ready[model] = true; }).finally(() => { delete loading[model]; });
  }
  let ok = loading[model];
  if (model === 'small') {
    ok = ok.catch((err) => {
      if (String(err && err.message) === 'sin progreso') throw err;
      smallBroken = true; // este móvil no puede con el grande: el ligero
      return prepareEar(onProgress, 'base');
    });
  }
  // Si en 60 s no avanza nada (sin internet, bloqueado…), no quedarse esperando
  const stuck = new Promise((resolve, reject) => {
    const t = setInterval(() => { if (Date.now() - last > 60000) { clearInterval(t); reject(new Error('sin progreso')); } }, 5000);
    ok.then(() => clearInterval(t), () => clearInterval(t));
  });
  return Promise.race([ok, stuck]);
}

/** Frases que Whisper se inventa cuando solo hay ruido o silencio. */
const HALLUCINATIONS = /(subt[ií]tulos? (realizados?|por)|amara\.org|gracias por ver|suscr[ií]bete|www\.|¡?gracias!?$|^\s*\.+\s*$|m[uú]sica|\[.*\])/i;

/**
 * Texto de lo dicho (audio a 16 kHz), o '' si no se entendió nada. `model`: el tamaño
 * (por defecto, el de las órdenes). Si el grande aún no está listo (se está
 * descargando), se usa el ligero para no hacerte esperar.
 */
export async function transcribe(audio, timeoutMs = 45000, { maxTokens = 0, model = commandModel() } = {}) {
  let use = model === 'small' && smallBroken ? 'base' : model;
  if (use === 'small' && !ready.small) {
    if (!loading.small && !smallBroken) prepareEar(() => {}, 'small').catch(() => {});
    if (ready.base || !navigator.onLine) use = 'base';
  }
  let timer;
  const limit = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      // Colgado: se reinicia el oído para que la siguiente frase funcione
      if (worker) worker.terminate();
      worker = null;
      ready.small = false;
      ready.base = false;
      for (const w of waiting.values()) w.reject(new Error('tiempo'));
      waiting.clear();
      reject(new Error('tiempo'));
    }, timeoutMs);
  });
  const backup = use === 'small' ? audio.slice() : null; // por si hay que repetir con el ligero
  let raw;
  try {
    raw = await Promise.race([guarded(use, call('transcribe', { audio, src: earSrc(), max: maxTokens, model: use }, [audio.buffer])), limit]);
  } catch (err) {
    if (!backup || String(err && err.message) === 'tiempo') throw err;
    // El grande ha fallado (p. ej. sin memoria): el ligero, y desde ahora siempre el ligero
    smallBroken = true;
    raw = await Promise.race([guarded('base', call('transcribe', { audio: backup, src: earSrc(), max: maxTokens, model: 'base' }, [backup.buffer])), limit]);
  } finally {
    clearTimeout(timer);
  }
  const text = String(raw || '').trim();
  return HALLUCINATIONS.test(text) && text.split(' ').length < 6 ? '' : text;
}

/** ¿El móvil se reinició por falta de memoria incluso con el reconocedor ligero? */
export const earLowMemory = () => (+flag('oidoSinMemoria') || 0) >= 2; // dos reinicios incluso con el ligero
export const earSupported = () => typeof Worker !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && !earLowMemory();
