// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Asistente de voz de Rutivo, al estilo Siri: pantalla completa, bola que escucha,
// lo que dices en grande y la respuesta hablada. Todo se calcula en el móvil.
import { ask, normalize, trimChatter, weatherText } from '../asistente.js';
import { findCommand, manageIntent, planSteps, swarmIntent, teachIntent, triggerProblem, usedCommand, withCommand, withoutCommand } from '../enjambreComandos.js';
import { openSwarm, swarmAnswer } from './enjambre.js';
import { bottomSheet, readFlag, writeFlag } from '../dom.js';
import { duringSystemSheet } from '../bloqueo.js';
import { cachedStatus, etaLine, openFlight } from '../flight.js';
import { initWake, pauseWake, resumeWake, toggleWake, wakeIsOn } from '../despertar.js';
import { audioNeedsReset, audioRunning, createMic, markAudioBroken, releaseAudio, resetAudio, stopSharedMic } from '../microfono.js';
import { currentPosition } from '../ruta.js';
import { leavePlanOf, scheduleReminders } from '../reminders.js';
import { leaveBody, leaveLine } from '../salida.js';
import { mapsUrl, serviceTime } from '../trips.js';
import { openWorth, quickWorth } from './compensa.js';
import { earLowMemory, earSupported, prepareEar, transcribe } from '../oido.js';
import { isGuest, save, S } from '../store.js';
import { esc, fd } from '../utils.js';
import { openClientLink } from './enlace.js';
import { openMessages } from './mensajes.js';
import { amend, execute, jornadaNow, undo as undoDone } from '../vozAcciones.js';
import { driverName } from '../welcome.js';
import { goView } from '../nav.js';
import { FLIGHT_API } from '../config.js';
import { askAI, contextFor, errorText, facts, knownNames, redact, runToolAsync, toSpeech, wantsAI } from '../ia.js';
import { liveSupported, startLive } from '../vozDirecto.js';
import { companionReply, prefs as cpPrefs } from '../companero.js';
import { faceSVG, ringHTML, setPrefs as cpSetPrefs, takeNudge } from './companero.js';
import { swarmEngine } from './enjambre.js';

const VOICE_KEY = 'asisVoz';
// Al dar una orden se hacen pausas («apúntame… treinta… en efectivo»): no cortar antes de tiempo
// Cierra antes tras una pausa, manteniendo margen para separar importe y forma de pago.
const COMMAND_MIC = { silenceMs: 600, shortMs: 180, follow: true };
const SUGGEST = ['¿Cuánto llevo hoy?', '¿Cuál es mi próximo servicio?', '¿Qué tengo mañana?', '¿Qué tiempo hace?', '¿Quién me debe?', 'Apunta 50 € en efectivo', '¿Cuánto gané este mes?', '¿Qué puedo decirte?'];
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const history = []; // conversación de esta sesión (solo en memoria; no se guarda audio ni texto) {from:'yo'|'rutivo', html, undo?}
const HISTORY_MAX = 60;
let ctx = {};
let lastDone = null; // lo último apuntado por voz (para «no, eran 45» o «borra lo último»)
let stopped = false; // se tocó «Parar»: lo que estuviera entendiendo ya no se hace
let emptyTries = 0; // veces seguidas que no se entendió nada
let deafRetry = false; // ya se reintentó tras quedarse mudo el micro
let micRecoveries = 0;
/** El hilo de la conversación con lo último apuntado (el asistente lo usa para corregir o quitar). */
const withDone = () => ({ ...ctx, done: lastDone });
let rerenderAll = () => {};
let ui = null;

const voiceOn = () => readFlag(VOICE_KEY) !== '0';
// Oído propio (micro de Rutivo + Whisper dentro del móvil). Si no se puede, el reconocimiento del navegador o el teclado.
const EAR_KEY = 'asisOido';
const useEar = () => earSupported() && readFlag(EAR_KEY) !== '0';
let mic = null;
let earReady = false;
let earLoading = null;
let earBusy = false;
let convo = false; // conversación por voz: tras contestar, vuelve a escuchar solo
// Inteligencia avanzada (Gemini por el Worker): conversación de esta sesión, solo en memoria
const IA_KEY = 'asisIA';
let aiHist = [];
let aiAt = 0;
let aiReq = 0; // cada pregunta nueva deja sin efecto la anterior (nunca dos respuestas habladas)
let aiCtl = null;
let aiOff = ''; // 'off' (sin activar en el servidor) · 'auth' (sin cuenta): no se insiste en esta sesión
const aiOn = () => readFlag(IA_KEY) !== '0';
const aiReady = () => !!FLIGHT_API && aiOn() && !aiOff && navigator.onLine !== false;
const aiCancel = () => { aiReq++; if (aiCtl) try { aiCtl.abort(); } catch { /* */ } aiCtl = null; };
async function aiToken() {
  try { const fb = await import('../backend/firebase.js'); return await fb.idToken(); } catch { return null; }
}
/** Lo que se habla con las reglas de siempre también cuenta como contexto para Gemini. */
function aiNote(q, said) {
  if (!q || !said) return;
  if (Date.now() - aiAt > 15 * 60e3) aiHist = [];
  aiHist.push({ role: 'user', content: String(q).slice(0, 500) }, { role: 'assistant', content: toSpeech(said).slice(0, 500) });
  aiHist = aiHist.slice(-16);
  aiAt = Date.now();
}
// ---------- Voz en directo (Gemini Live) ----------
let live = null; // conversación en directo en marcha
let liveOff = ''; // por qué no se usa en esta sesión (tras un fallo, lo de siempre hasta cerrar la app)
let liveConfirm = null; // propuesta de Gemini esperando tu «sí»
let liveUser = null; // burbuja de lo que vas diciendo
let liveModel = null; // burbuja de lo que va diciendo Rutivo
const LIVE_YES = /^(si|sí|vale|ok|okey|claro|venga|adelante|apuntalo|apúntalo|hazlo|correcto|eso es|perfecto|de acuerdo|si por favor|sí por favor)\b/;
const LIVE_NO = /^(no|nada|dejalo|déjalo|cancela|mejor no|olvidalo|olvídalo)\b/;
const liveWanted = () => aiReady() && !liveOff && liveSupported() && voiceOn() && !(ui && ui.form && !ui.form.hidden);
function liveStop() {
  if (live) { const l = live; live = null; l.stop(); }
  liveConfirm = null;
}
async function goLive() {
  unlockVoice();
  aiCancel();
  try { speechSynthesis.cancel(); } catch { /* */ }
  stopListening();
  if (mic) mic.cancel();
  setState('thinking', '🎙️ Conectando la voz…');
  let r = null;
  try {
    const tok = await aiToken();
    if (!tok) throw new Error('unauthenticated');
    const names = knownNames(S);
    const res = await fetch(FLIGHT_API.replace(/\/$/, '') + '/voz', {
      method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + tok },
      body: JSON.stringify({ ctx: contextFor(new Date(), true, S), mem: facts(S.cfg).map((f) => redact(f, names)) }),
    });
    r = await res.json().catch(() => null);
    if (!res.ok || !r || !r.token) throw new Error((r && r.error) || 'upstream');
  } catch (e) {
    const code = (e && e.message) || 'upstream';
    liveOff = code; // solo la voz en directo: Gemini por escrito sigue (el servidor puede no tener /voz todavía)
    if (code === 'unverified') { aiOff = 'unverified'; history.push({ from: 'rutivo', html: '⚠️ ' + esc(errorText('unverified')) }); paint(); }
    else liveFailNote('el servidor no dio el pase (' + code + ')');
    if (ui) listenClassic();
    return;
  }
  if (!ui) return;
  const session = startLive({ url: r.url, token: r.token, model: r.model }, liveHooks());
  live = session;
  try {
    await session.ready;
  } catch (e) {
    if (live === session) live = null;
    liveOff = 'fallo';
    liveFailNote((e && e.message) || 'desconocido');
    if (ui) listenClassic(); // no ha podido empezar: lo de siempre, sin que tengas que hacer nada
  }
}
/** Si la voz en directo no arranca, se dice por qué (una vez por sesión) y sigue la voz de siempre. */
function liveFailNote(why) {
  if (!ui) return;
  history.push({ from: 'rutivo', html: '<small>⚠️ La voz en directo no ha podido arrancar (' + esc(String(why).trim().slice(0, 180)) + '). Te atiendo con la voz de siempre.</small>' });
  paint();
}
function liveHooks() {
  return {
    onState: (st) => {
      if (!ui) return;
      if (st === 'escuchando') setState('listening', '🎙️ Te escucho (toca la bola para cortar a Rutivo)');
      else if (st === 'hablando') setState('speaking', 'Rutivo habla… (tócala para cortarle)');
      else if (st === 'pensando') setState('thinking', '🧠 Mirando tus datos…');
      else if (st === 'conectando') setState('thinking', '🎙️ Conectando la voz…');
    },
    onUser: (text, final) => {
      if (!text) return;
      if (!liveUser) { liveUser = { from: 'yo', html: '' }; history.push(liveUser); liveModel = null; }
      liveUser.html = esc(text);
      paint();
      if (final) {
        const t = normalize(text);
        if (liveConfirm && LIVE_YES.test(t)) liveDecide(true);
        else if (liveConfirm && LIVE_NO.test(t)) liveDecide(false);
        aiNote(text, ''); // contexto para las preguntas escritas
        liveUser = null;
      }
    },
    onModel: (text, final) => {
      if (!text) return;
      if (!liveModel) { liveModel = { from: 'rutivo', html: '' }; history.push(liveModel); liveUser = null; }
      liveModel.html = rich(text) + (liveModel.yn || '');
      paint();
      if (final) liveModel = null;
    },
    onTool: async (calls) => {
      const out = [];
      for (const c of calls) {
        if (c.name === 'deshacer_ultimo') {
          const i = history.findIndex((m) => m.undo && m.undo === lastDone);
          const okU = i >= 0 ? undoAt(i) : !!lastDone && undoDone(lastDone);
          if (okU) { lastDone = null; rerenderAll(); }
          history.push({ from: 'rutivo', html: okU ? '↩️ Hecho, lo he quitado.' : 'No he podido quitarlo (¿ya estaba borrado?).' });
          paint();
          out.push({ id: c.id, name: c.name, response: okU ? { hecho: 'Quitado lo último que se apuntó. Díselo en una frase.' } : { ok: false, motivo: 'No había nada reciente que quitar.' } });
          continue;
        }
        // Una sola propuesta pendiente por tanda: los botones siempre apuntan a lo que se ve
        if (liveConfirm && /^proponer_|^poner_objetivo$/.test(c.name)) { out.push({ id: c.id, name: c.name, response: { omitido: 'Primero el conductor tiene que confirmar lo anterior.' } }); continue; }
        let r = await runToolAsync(c.name, c.args, S, new Date(), { weather: weatherTool, search: searchTool });
        const guest = isGuest();
        if (guest && r.confirm && (r.confirm.action.list === 'cfg' || r.confirm.action.list === 'srv')) r = { result: { ok: false, motivo: 'Viendo el perfil de un trabajador: ni ajustes ni transfers desde aquí; solo ingresos y gastos.' } };
        if (guest && r.cfg) r = { result: { ok: false, motivo: 'Viendo el perfil de un trabajador: su memoria y ajustes no se cambian desde aquí.' } };
        // Ingreso o gasto con todo dicho (importe, efectivo/tarjeta y concepto): se apunta YA, sin «¿Lo apunto?»
        // (conduciendo no hay que contestar más). Se puede quitar con «deshaz» o con el botón.
        if (r.confirm && r.confirm.action && r.confirm.action.list === 'mov' && c.name === 'proponer_movimiento') {
          const d = execute(r.confirm.action);
          if (d) {
            if (!d.noUndo) lastDone = d;
            rerenderAll();
            history.push({ from: 'rutivo', html: rich(r.confirm.text), undo: d.noUndo ? undefined : d });
            paint();
            out.push({ id: c.id, name: c.name, response: { hecho: 'Ya está apuntado y guardado: ' + toSpeech(r.confirm.speech) + ' Díselo al conductor en una frase muy corta (no preguntes si lo apuntas). Si dice que está mal o «deshaz», usa deshacer_ultimo.' } });
          } else {
            history.push({ from: 'rutivo', html: '⚠️ No he podido guardarlo. <b>No está apuntado.</b>' });
            paint();
            out.push({ id: c.id, name: c.name, response: { ok: false, motivo: 'No se ha podido guardar. Díselo al conductor: no está apuntado.' } });
          }
          continue;
        }
        if (r.confirm) {
          liveConfirm = r.confirm;
          const yn = '<div class="siri-yn"><button type="button" data-asyes>' + (r.confirm.action.list === 'srv' ? '✅ Sí, apunta el transfer' : r.confirm.action.list === 'cfg' ? '✅ Sí, cámbialo' : '✅ Sí, apúntalo') + '</button><button type="button" class="sec" data-asno>❌ No</button></div>';
          history.push({ from: 'rutivo', html: rich(r.confirm.ask) + yn });
          paint();
          focusYes();
          out.push({ id: c.id, name: c.name, response: { pendiente: 'La app pregunta al conductor si lo apunta. Pregúntale «¿Lo apunto?» y espera; la app te avisará con «[Rutivo]».' } });
          continue;
        }
        if (r.cfg) {
          Object.assign(S.cfg, r.cfg); save(); rerenderAll();
          if (r.cfg.iaMem && r.cfg.iaMem.length) { history.push({ from: 'rutivo', html: '🧠 Guardado en tu memoria: «' + esc(r.cfg.iaMem[r.cfg.iaMem.length - 1]) + '». Para borrarlo, di «olvida lo que sabes».' }); paint(); }
        }
        out.push({ id: c.id, name: c.name, response: r.result || {} });
      }
      return out;
    },
    onEnd: (reason) => {
      live = null;
      liveConfirm = null;
      liveUser = null;
      liveModel = null;
      if (!ui) return;
      history.forEach((m) => { m.html = m.html.replace(/<div class="siri-yn">[\s\S]*?<\/div>/, ''); });
      paint();
      setState('idle', reason === 'tiempo' ? 'Voz en directo cerrada tras un minuto en silencio. Toca la bola para seguir.' : reason === 'error' || reason === 'cerrado' ? 'Se cortó la voz en directo. Toca la bola para seguir.' : 'Toca la bola y habla');
    },
  };
}
/** Tu «sí» o «no» a lo que propuso Gemini en directo: aquí se guarda (o no) y se le avisa. */
function liveDecide(yes) {
  const c = liveConfirm;
  if (!c) return;
  liveConfirm = null;
  history.forEach((m) => { m.html = m.html.replace(/<div class="siri-yn">[\s\S]*?<\/div>/, ''); });
  if (!yes) {
    history.push({ from: 'rutivo', html: 'Vale, no lo apunto.' });
    paint();
    if (live) live.say('[Rutivo] El conductor ha dicho que no: no se ha apuntado nada.');
    return;
  }
  const d = execute(c.action);
  if (d) {
    if (!d.noUndo) lastDone = d;
    rerenderAll();
    history.push({ from: 'rutivo', html: rich(c.text), undo: d.noUndo ? undefined : d });
    if (live) live.say('[Rutivo] Hecho y guardado: ' + toSpeech(c.speech) + ' Confírmaselo al conductor en una frase.');
  } else {
    history.push({ from: 'rutivo', html: '⚠️ No he podido guardarlo. <b>No está apuntado.</b>' });
    if (live) live.say('[Rutivo] No se ha podido guardar. Díselo al conductor: no está apuntado.');
  }
  paint();
}
const cpMem = { last: {} }; // Ruti: qué frase dijo la última vez para cada cosa (no se repite)
/** Ruti sonríe un momento cuando ha podido ayudar. */
function happy() { if (!ui || !ui.companion) return; ui.root.classList.add('cp-happy'); clearTimeout(happy.t); happy.t = setTimeout(() => ui && ui.root.classList.remove('cp-happy'), 2600); }
// Modo dictado: si el micro de la app no capta nada en este móvil, se usa el 🎤 del teclado (siempre funciona)
const DICT_KEY = 'asisDictado';
// Si el micro propio falla, se recuerda el dictado del teclado como alternativa estable.
const dictation = () => false; // El teclado solo se abre si el usuario pulsa expresamente el botón ⌨️.

// ---------- voz que habla ----------

let unlocked = false;
/** iOS solo deja hablar si la voz se arranca dentro de un toque: se "despierta" al tocar. */
function unlockVoice() {
  if (unlocked || !window.speechSynthesis) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
    unlocked = true;
  } catch {
    /* sin voz */
  }
}

function setSpeechAudioMode(mode) {
  try { if (navigator.audioSession && navigator.audioSession.type !== mode) navigator.audioSession.type = mode; } catch { /* navegador sin AudioSession */ }
}

function pickVoice() {
  const all = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  const es = all.filter((v) => /^es/i.test(v.lang));
  return es.find((v) => /es[-_]ES/i.test(v.lang) && /(Mónica|Monica|Marisol|Google|premium|enhanced|mejorad)/i.test(v.name)) ||
    es.find((v) => /es[-_]ES/i.test(v.lang)) || es[0] || null;
}

/** «No se le olvida escuchar»: en una conversación por voz, tras contestar vuelve a escuchar. */
function keepListening() {
  // En iPhone, tras hablar, el sistema tarda un poco en devolver el micro
  if (convo && ui && useEar() && !earBusy) setTimeout(() => { if (convo && ui && !earBusy) listenEar(true); }, isIOS ? 700 : 300);
}

function speak(text) {
  if (!voiceOn() || !window.speechSynthesis || !text) { setState('idle'); keepListening(); return; }
  try {
    setSpeechAudioMode('playback');
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'es-ES';
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = 1.0;
    u.volume = 1; // siempre a tope (el volumen real lo pone el botón del móvil)
    // Si el sistema no deja hablar (iPhone sin un toque antes) o no avisa al terminar, no quedarse colgado
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(guard); setSpeechAudioMode('play-and-record'); setState('idle'); keepListening(); };
    let guard = setTimeout(() => { if (!speechSynthesis.speaking) finish(); }, 1500);
    u.onstart = () => { clearTimeout(guard); guard = setTimeout(finish, Math.min(30000, 2500 + text.length * 90)); };
    u.onend = finish;
    u.onerror = finish;
    setState('speaking');
    speechSynthesis.speak(u);
  } catch {
    setState('idle');
    keepListening();
  }
}

// ---------- pantalla ----------

const rich = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');

function eta(s) {
  const line = etaLine(cachedStatus(s.vu, s.f));
  return line ? '(' + line.replace(/^\S+\s/, '') + ')' : '';
}

/** Lo último que se sabe del vuelo de un servicio («Llega 19:42 (+12 min)»), sin consultar. */
const flightLine = (s) => (s.vu ? (etaLine(cachedStatus(s.vu, s.f)) || '').replace(/<[^>]+>/g, '').replace(/^\S+\s/, '') : '');

/**
 * Abre en la app lo que has pedido para un servicio: el enlace, un mensaje, su vuelo,
 * llamar o la ruta. Se abre para que TÚ toques enviar/llamar (nunca se envía solo).
 */
function openFor(r) {
  const s = r.id ? S.srv.find((x) => x.id === r.id) : null;
  if (r.what === 'link' && s) return openClientLink(s);
  if (r.what === 'msg' && s) return openMessages(s, { id: r.tpl, min: r.min });
  if (r.what === 'flight' && s) return openFlight(s.vu, esc(s.pa || '') + (s.pa ? ' · ' : '') + fd(s.f) + ' ' + esc(s.h), s.f, s.h);
  if (r.what === 'call' && s && s.tl) {
    return bottomSheet('<h3>📞 Llamar a ' + esc(s.pa || s.cl || 'tu cliente') + '</h3><div class="mut">' + esc(s.tl) + '</div>' +
      '<a class="btn" href="tel:' + esc(s.tl.replace(/[^\d+]/g, '')) + '" data-close>📞 Llamar</a>' +
      '<a class="btn sec" target="_blank" rel="noopener noreferrer" href="https://wa.me/' + esc(s.tl.replace(/\D/g, '')) + '" data-close>💬 WhatsApp</a>' +
      '<button type="button" class="sec" data-close>Cancelar</button>');
  }
  if (r.what === 'route' && r.place) {
    return bottomSheet('<h3>📍 Llevarme</h3><div class="mut">Se abre Google Maps con la ruta en coche.</div>' +
      '<a class="btn" target="_blank" rel="noopener noreferrer" href="' + esc(mapsUrl(r.place)) + '" data-close>🧭 ' + esc(r.place) + '</a>' +
      '<button type="button" class="sec" data-close>Cancelar</button>');
  }
  return null;
}

const LABELS = { idle: 'Toca la bola y habla', listening: 'Te escucho… (con ruido, toca la bola al terminar)', thinking: 'Pensando…', speaking: 'Hablando… (toca la bola para hablar tú)', asking: 'Te escucho: contesta a la pregunta' };

function setState(state, label) {
  if (!ui) return;
  ui.root.dataset.state = state;
  const txt = label || LABELS[state] || '';
  // Con Ruti no hay bola: se le toca a él
  ui.status.textContent = ui.companion ? txt.replace(/\bla bola\b/g, 'a ' + cpPrefs(S.cfg).name) : txt;
}

function paint() {
  if (!ui) return;
  while (history.length > HISTORY_MAX) history.shift();
  ui.chat.innerHTML = history.length
    ? history.map((m, i) => '<div class="siri-msg ' + m.from + '">' + m.html + (m.undo ? '<button type="button" class="small-btn sec" data-asundo="' + i + '">↩️ Deshacer</button>' : '') + '</div>').join('')
    : '<div class="siri-hello">' + (driverName(S.cfg) ? 'Hola, ' + esc(driverName(S.cfg)) + '.<br>' : '') + '¿En qué te ayudo?</div>';
  ui.chat.scrollTop = ui.chat.scrollHeight;
  // Para el lector de pantalla: se anuncia la última respuesta (también si la voz está apagada)
  const last = history.length && history[history.length - 1];
  if (ui.say && last && last.from === 'rutivo') {
    const t = ui.chat.lastElementChild ? ui.chat.lastElementChild.textContent.replace(/↩️ Deshacer$/, '').trim() : '';
    if (t && t !== ui.say.textContent) ui.say.textContent = t;
  }
}

/** Tras «¿Lo apunto?», el foco va al «Sí» (teclado y lector de pantalla), salvo si estás escribiendo. */
function focusYes() {
  if (!ui || (ui.input && document.activeElement === ui.input)) return;
  const b = ui.chat.querySelector('.siri-msg:last-child [data-asyes]');
  if (b) try { b.focus({ preventScroll: true }); } catch { /* */ }
}

function undoAt(i) {
  const m = history[i];
  if (!m || !m.undo) return false;
  const d = m.undo;
  if (!undoDone(d)) {
    m.html += '<br><i>No se ha podido quitar (¿ya estaba borrado?)</i>';
    delete m.undo;
    return false;
  }
  rerenderAll();
  m.html += '<br><i>Quitado ✓</i>';
  delete m.undo;
  if (lastDone === d) lastDone = null;
  return true;
}

/** Ir a una pantalla de la app (Caja, Transfer, Gasolina, Facturas, Panel). */
function goTo(view) {
  goView(view); // «abre la gasolina», «llévame a facturas»… (las pantallas conservan su nombre)
}

/**
 * De varias transcripciones posibles (el móvil a veces duda: «bulla»/«falla»),
 * se queda con la primera que tiene sentido.
 */
function best(options, conf = 0) {
  const list = [...new Set(options.map((o) => String(o || '').trim()).filter(Boolean))];
  // Una orden completa vale más que una a medias, y esta más que algo que no se entiende.
  const score = (r) => (r.kind === 'action' || r.kind === 'confirm' || r.kind === 'undo' || r.kind === 'weather' || r.kind === 'worth' || r.kind === 'leave' || r.kind === 'open' ? 3 : /No te he entendido/.test(r.text || '') ? 0 : r.pending ? 1 : 2);
  let top = null;
  for (const q of list) {
    const r = ask(q, S, new Date(), { eta, flightLine, confidence: conf }, withDone());
    if (!top || score(r) > score(top.r)) top = { q, r };
  }
  return top;
}

// ---------- Enjambre: órdenes para los agentes y comandos aprendidos ----------
let swPending = null; // propuesta pendiente de confirmar: {op:'guardar'|'olvidar', trigger, steps, replace}
let runningCmd = false; // un comando aprendido en marcha (no se anidan)
const YES_SW = /^(si|vale|ok|okey|de acuerdo|guardalo|guarda|claro|adelante|hecho|confirmo|olvidalo si)\b/;
const NO_SW = /^(no|cancela|cancelar|dejalo|mejor no)\b/;
const ynSw = (yes) => '<div class="siri-yn"><button type="button" data-asyes>' + yes + '</button><button type="button" class="sec" data-asno>❌ No</button></div>';
const today10 = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

function sayRutivo(html, speech) {
  history.push({ from: 'rutivo', html });
  paint();
  if (speech) speak(speech);
}

/** Pregunta a un agente del enjambre y enseña su respuesta en la conversación. */
async function swarmReply(text, intent) {
  if (intent.id === 'abrir') { history.push({ from: 'rutivo', html: '🧭 Te abro el centro de operaciones del enjambre.' }); paint(); closeAssistant(); openSwarm(); return; }
  const entry = { from: 'rutivo', html: '⏳ El equipo lo está mirando…' };
  history.push(entry);
  paint();
  const r = await swarmAnswer(intent, text);
  entry.html = rich(r.text) + (r.open ? '<div class="siri-yn"><button type="button" data-enopen="' + r.open + '">Ver el detalle</button></div>' : '');
  paint();
  speak(r.speech);
}

/** Ejecuta un comando aprendido, paso a paso, con lo que el asistente ya sabe hacer. */
async function runCommand(cmd) {
  runningCmd = true;
  try {
    S.cfg.cmds = usedCommand(S.cfg.cmds, cmd.t, today10());
    save();
    sayRutivo('▶️ Comando «' + esc(cmd.o || cmd.t) + '»: ' + cmd.s.map(esc).join(' → '));
    for (const st of cmd.s) {
      const it = swarmIntent(st);
      if (it) { history.push({ from: 'yo', html: '↳ ' + esc(st) }); await swarmReply(st, it); }
      else handle(st);
    }
  } finally {
    runningCmd = false;
  }
}

/** Si la frase es para el enjambre o para enseñar/usar un comando, la atiende y devuelve true. */
function swarmTurn(text) {
  const t = normalize(text);
  if (swPending) {
    const p = swPending;
    if (YES_SW.test(t)) {
      swPending = null;
      history.push({ from: 'yo', html: esc(text) });
      if (p.op === 'olvidar') {
        S.cfg.cmds = withoutCommand(S.cfg.cmds, p.trigger);
        const ok = save();
        sayRutivo(ok ? '🗑️ Olvidado: ya no reaccionaré a «' + esc(p.trigger) + '».' : '⚠️ No he podido guardarlo. El comando sigue como estaba.', ok ? 'Olvidado.' : 'No he podido guardarlo.');
      } else {
        S.cfg.cmds = withCommand(S.cfg.cmds, p.trigger, p.steps, today10());
        const ok = save();
        sayRutivo(ok ? '✅ ' + (p.replace ? 'Actualizado' : 'Aprendido') + '. Cuando digas <b>«' + esc(p.trigger) + '»</b> haré: ' + p.steps.map((x) => esc(x.text)).join(' → ') + '. Lo tienes en el enjambre → Comandos.'
          : '⚠️ No he podido guardarlo (falta espacio). <b>No lo he aprendido.</b>', ok ? 'Aprendido.' : 'No he podido guardarlo.');
      }
      return true;
    }
    if (NO_SW.test(t)) {
      swPending = null;
      history.push({ from: 'yo', html: esc(text) });
      sayRutivo('Vale, no guardo nada.', 'Vale, no guardo nada.');
      return true;
    }
    swPending = null; // otra orden: la propuesta se descarta
  }
  const mg = manageIntent(text);
  if (mg) {
    history.push({ from: 'yo', html: esc(text) });
    const cur = findCommand(mg.trigger, S.cfg.cmds);
    if (!cur) { sayRutivo('No tengo ningún comando llamado «' + esc(mg.trigger) + '». Di «qué comandos tienes» para verlos.', 'No tengo ese comando.'); return true; }
    if (mg.op === 'olvidar') {
      swPending = { op: 'olvidar', trigger: cur.o || cur.t };
      sayRutivo('🗑️ ¿Olvido el comando «' + esc(cur.o || cur.t) + '»?' + ynSw('🗑️ Sí, olvídalo'), '¿Lo olvido?');
      return true;
    }
    const plan = planSteps(mg.instruction, S, (S.cfg.cmds || []).filter((c) => c.t !== cur.t));
    if (!plan.steps.length) { sayRutivo('No puedo cambiarlo así: ' + plan.problems.map(esc).join('; ') + '.', 'No puedo cambiarlo así.'); return true; }
    swPending = { op: 'guardar', trigger: cur.o || cur.t, steps: plan.steps, replace: true };
    sayRutivo('✏️ Así quedaría «' + esc(cur.o || cur.t) + '»: ' + plan.steps.map((x) => esc(x.text)).join(' → ') + (plan.problems.length ? '<br><small>No incluyo: ' + plan.problems.map(esc).join('; ') + '</small>' : '') + '. ¿Lo cambio?' + ynSw('✅ Sí, cámbialo'), '¿Lo cambio?');
    return true;
  }
  const teach = teachIntent(text);
  if (teach) {
    history.push({ from: 'yo', html: esc(text) });
    const bad = triggerProblem(teach.trigger, S);
    if (bad) { sayRutivo('🚫 ' + esc(bad) + '.', bad + '.'); return true; }
    const plan = planSteps(teach.instruction, S, S.cfg.cmds || []);
    if (!plan.steps.length) { sayRutivo('🤔 No puedo convertirlo en un comando: ' + plan.problems.map(esc).join('; ') + '.', 'No puedo convertirlo en un comando.'); return true; }
    const exists = findCommand(teach.trigger, S.cfg.cmds);
    swPending = { op: 'guardar', trigger: teach.trigger, steps: plan.steps, replace: !!exists };
    sayRutivo('📝 Entendido. Te propongo este comando' + (exists ? ' (sustituye al que ya tenías)' : '') + ':<br><b>«' + esc(teach.trigger) + '»</b> → ' + plan.steps.map((x, i) => (i + 1) + ') ' + esc(x.text)).join(' · ') +
      (plan.problems.length ? '<br><small>No incluyo: ' + plan.problems.map(esc).join('; ') + '</small>' : '') + '<br>¿Lo guardo?' + ynSw('✅ Sí, guárdalo'), '¿Guardo este comando?');
    return true;
  }
  if (!runningCmd) {
    const cmd = findCommand(text, S.cfg.cmds);
    if (cmd) { history.push({ from: 'yo', html: esc(text) }); runCommand(cmd); return true; }
  }
  const intent = swarmIntent(text);
  if (intent) { history.push({ from: 'yo', html: esc(text) }); swarmReply(text, intent); return true; }
  return false;
}

function handle(text, alternatives = [], conf = 0, opts = {}) {
  stopped = false;
  // Las preguntas «¿Lo apunto?» anteriores ya no se pueden contestar con botones
  history.forEach((m) => { m.html = m.html.replace(/<div class="siri-yn">[\s\S]*?<\/div>/, ''); });
  // Ruti (desde el panel del enjambre): charla y «¿cómo vamos?» con su personalidad; lo demás, el asistente de siempre
  if (ui && ui.companion && !(ctx && ctx.confirm)) {
    const cr = companionReply(text, S, new Date(), cpMem, driverName(S.cfg));
    if (cr) {
      history.push({ from: 'yo', html: esc(text) });
      if (cr.save) { cpSetPrefs(cr.save); if (ui.title) ui.title.textContent = cpPrefs(S.cfg).name; }
      history.push({ from: 'rutivo', html: rich(cr.text) });
      if (cr.mood === 'feliz') happy();
      paint();
      speak(cr.speech);
      return;
    }
  }
  if (swarmTurn(text)) { ctx = {}; return; }
  const pick = best([text, ...alternatives], conf);
  if (!pick) return;
  const q = pick.q;
  aiCancel(); // una frase nueva deja sin efecto la respuesta de Gemini que estuviera en camino
  if (memoryTurn(q)) return;
  // Inteligencia avanzada: solo si las reglas no lo entienden o se pide razonar (comparar, explicar…)
  if (!opts.noAI && aiReady() && !(ctx && (ctx.confirm || ctx.slot || ctx.payFor)) && wantsAI(q, pick.r)) { aiTurn(q, pick.r); return; }
  history.push({ from: 'yo', html: esc(q) });
  setState('thinking');
  const r = pick.r;
  ctx = r.ctx || {};
  let speech;
  if (r.kind === 'undo') {
    const i = history.findIndex((m) => m.undo && m.undo === lastDone);
    const ok = i >= 0 ? undoAt(i) : !!lastDone && undoDone(lastDone);
    if (ok) { lastDone = null; rerenderAll(); }
    history.push({ from: 'rutivo', html: ok ? '↩️ Hecho, lo he quitado.' : 'No he podido quitarlo (¿ya estaba borrado?).' });
    speech = ok ? 'Hecho, lo he quitado.' : 'No he podido quitarlo.';
  } else if (r.kind === 'amend') {
    const d = amend(lastDone, r.changes);
    if (d) {
      const old = history.find((m) => m.undo === lastDone);
      if (old) old.undo = d;
      lastDone = d;
      rerenderAll();
    }
    history.push({ from: 'rutivo', html: d ? rich(r.text) : 'No he podido corregirlo (¿ya estaba borrado?). No he cambiado nada.' });
    speech = d ? r.speech : 'No he podido corregirlo. No he cambiado nada.';
  } else if (r.kind === 'nav') {
    history.push({ from: 'rutivo', html: rich(r.text) });
    paint();
    closeAssistant();
    goTo(r.view);
    return;
  } else if (r.kind === 'stop') {
    history.push({ from: 'rutivo', html: rich(r.text) });
    closeAssistant();
    return;
  } else if (r.kind === 'open') {
    // Enlace, mensaje, vuelo, llamar o ruta: se cierra el asistente y se abre su panel
    history.push({ from: 'rutivo', html: rich(r.text) });
    paint();
    closeAssistant();
    openFor(r);
    return;
  } else if (r.kind === 'confirm') {
    const undoing = r.ctx && r.ctx.confirm && r.ctx.confirm.undo;
    history.push({ from: 'rutivo', html: rich(r.text) + '<div class="siri-yn"><button type="button" data-asyes>' + (undoing ? '🗑️ Sí, quítalo' : r.ctx.confirm.action && r.ctx.confirm.action.list === 'pay' ? '✅ Sí, márcalo cobrado' : '✅ Sí, apúntalo') + '</button><button type="button" class="sec" data-asno>❌ No</button></div>' });
    speech = r.speech;
    setTimeout(focusYes, 0);
  } else if (r.kind === 'worth') {
    const entry = { from: 'rutivo', html: rich(r.text) };
    history.push(entry);
    paint();
    worthAnswer(entry, r);
    return;
  } else if (r.kind === 'leave') {
    const entry = { from: 'rutivo', html: '🚗 Lo miro…' };
    history.push(entry);
    paint();
    leaveAnswer(entry);
    return;
  } else if (r.kind === 'weather') {
    const entry = { from: 'rutivo', html: rich(r.text) };
    history.push(entry);
    paint();
    weather(entry, r);
    return;
  } else {
    const entry = { from: 'rutivo', html: rich(r.text) };
    speech = r.speech;
    if (r.kind === 'jornada') {
      if (jornadaNow(r.set, r.hm)) rerenderAll();
      else { entry.html = '⚠️ No he podido guardar la hora de la jornada. Apúntala en la Caja, en «Mi jornada».'; speech = 'No he podido guardarlo. Apúntala en la caja.'; }
    }
    if (r.kind === 'action') {
      // Solo se dice «apuntado» si de verdad ha quedado guardado
      const d = execute(r.action);
      if (d) {
        if (!d.noUndo) { lastDone = d; entry.undo = d; }
        rerenderAll();
      } else {
        entry.html = '⚠️ No he podido guardarlo (falta espacio en el móvil). <b>No está apuntado.</b> Inténtalo otra vez o apúntalo a mano.';
        speech = 'No he podido guardarlo. No está apuntado.';
      }
    }
    history.push(entry);
    aiNote(q, speech || r.text);
  }
  paint();
  speak(speech);
}

/** «¿Qué recuerdas de mí?» y «olvida lo que sabes»: la memoria del asistente, a la vista y borrable. */
function memoryTurn(q) {
  const t = normalize(q);
  const list = facts(S.cfg);
  if (/^(que (recuerdas|sabes) de mi|que tienes (guardado|en (la|tu) memoria)|ensename tu memoria)/.test(t)) {
    history.push({ from: 'yo', html: esc(q) });
    const text = list.length ? '🧠 Recuerdo esto de ti:\n• ' + list.join('\n• ') + '\nPara borrarlo, dime «olvida lo que sabes».' : '🧠 No tengo nada guardado de ti. Solo recuerdo lo que me pidas.';
    history.push({ from: 'rutivo', html: rich(text) });
    paint();
    speak(list.length ? 'Recuerdo ' + list.length + (list.length === 1 ? ' cosa' : ' cosas') + ' de ti. Te las he puesto en pantalla.' : 'No tengo nada guardado de ti.');
    return true;
  }
  if (/^(olvida|borra|elimina) (todo )?(lo que (sabes|recuerdas)( de mi)?|tu memoria|la memoria)/.test(t)) {
    history.push({ from: 'yo', html: esc(q) });
    if (isGuest()) { history.push({ from: 'rutivo', html: 'Estás viendo la cuenta de otro conductor: su memoria no se borra desde aquí.' }); paint(); speak('Desde aquí no puedo borrar su memoria.'); return true; }
    S.cfg.iaMem = [];
    save();
    aiHist = [];
    history.push({ from: 'rutivo', html: '🧹 Hecho: he borrado mi memoria sobre ti.' });
    paint();
    speak('Hecho. He borrado mi memoria sobre ti.');
    return true;
  }
  return false;
}

/** Una pregunta a Gemini (por el Worker). Si falla, se contesta con las reglas de siempre. */
async function aiTurn(q, local) {
  history.push({ from: 'yo', html: esc(q) });
  const entry = { from: 'rutivo', html: '🧠 Pensando…' };
  history.push(entry);
  paint();
  setState('thinking', '🧠 Pensando…');
  if (Date.now() - aiAt > 15 * 60e3) aiHist = [];
  const my = ++aiReq;
  let memNote = '';
  aiCtl = typeof AbortController === 'function' ? new AbortController() : null;
  const r = await askAI(q, aiHist, {
    url: FLIGHT_API.replace(/\/$/, '') + '/ia', token: aiToken, state: S, now: new Date(), driving: convo, signal: aiCtl ? aiCtl.signal : undefined, lockCfg: isGuest(), weather: weatherTool, search: searchTool,
    onCfg: (cfg) => { Object.assign(S.cfg, cfg); save(); rerenderAll(); if (cfg.iaMem && cfg.iaMem.length) memNote = cfg.iaMem[cfg.iaMem.length - 1]; },
  });
  if (my !== aiReq || !ui) return; // ya se preguntó otra cosa, se paró o se cerró: no se dice nada
  aiCtl = null;
  if (r.kind === 'error') {
    if (r.code === 'aborted') return;
    // Servidor sin Gemini (aún sin activar o sin actualizar) o sin cuenta: en esta sesión, solo lo básico
    if (r.code === 'off' || r.code === 'not_found' || r.code === 'forbidden') aiOff = 'off';
    if (r.code === 'unauthenticated') aiOff = 'auth';
    if (r.code === 'unverified') aiOff = 'unverified';
    const understood = local && !(local.kind === 'answer' && /No te he entendido/.test(local.text || ''));
    history.splice(history.indexOf(entry) - 1, 2); // se quita «Pensando…» y se contesta con las reglas
    // Solo se avisa de lo que el conductor debe saber (cupo, saturación, fallo de Gemini, sin cuenta: una vez);
    // lo demás (sin conexión, servidor antiguo…) se contesta como siempre, sin mensajes raros
    if (understood || !['quota', 'busy', 'upstream', 'empty', 'unauthenticated', 'unverified'].includes(r.code)) return handle(q, [], 0, { noAI: true });
    history.push({ from: 'yo', html: esc(q) }, { from: 'rutivo', html: '⚠️ ' + esc(errorText(r.code)) });
    paint();
    return speak(errorText(r.code));
  }
  aiHist = r.history.slice(-16);
  while (aiHist.length && aiHist[0].role !== 'user') aiHist.shift();
  aiAt = Date.now();
  if (r.kind === 'confirm') {
    const c = r.confirm;
    ctx = { confirm: { action: c.action, text: c.text, speech: c.speech } };
    entry.html = rich(c.ask) + '<div class="siri-yn"><button type="button" data-asyes>' + (c.action.list === 'srv' ? '✅ Sí, apunta el transfer' : c.action.list === 'cfg' ? '✅ Sí, cámbialo' : '✅ Sí, apúntalo') + '</button><button type="button" class="sec" data-asno>❌ No</button></div>';
    paint();
    focusYes();
    return speak(c.askSpeech);
  }
  entry.html = rich(r.text);
  // Lo que guarda en la memoria se ve siempre (y se borra con «olvida lo que sabes»)
  if (memNote) history.push({ from: 'rutivo', html: '🧠 Guardado en tu memoria: «' + esc(memNote) + '». Para borrarlo, di «olvida lo que sabes».' });
  paint();
  speak(toSpeech(r.text));
}

// ---------- ¿me compensa? y ¿a qué hora salgo? ----------

async function worthAnswer(entry, r) {
  try {
    const { text } = await quickWorth(r);
    entry.html = '💶 ' + esc(text) + '<div class="siri-yn"><button type="button" data-asworth>Ver el detalle</button></div>';
    entry.worth = r;
    paint();
    speak(text);
  } catch (err) {
    const msg = err.message && err.message.startsWith('No ') ? err.message + '. Dímelo con el pueblo o la dirección.' : 'No puedo calcular la ruta ahora (¿sin conexión?).';
    entry.html = esc(msg);
    paint();
    speak(msg);
  }
}

async function leaveAnswer(entry) {
  await scheduleReminders();
  const now = Date.now();
  const next = S.srv.filter((s) => serviceTime(s) > now - 2 * 36e5 && serviceTime(s) < now + 24 * 36e5)
    .map((s) => ({ s, p: leavePlanOf(s.id) })).filter((x) => x.p && x.p.leave > now - 30 * 6e4)
    .sort((a, b) => a.p.leave - b.p.leave)[0];
  let text;
  if (!next) text = 'No tienes recogidas en las próximas horas.';
  else {
    const line = leaveLine(next.p, now).replace(/^🚗 /, '');
    text = line + '. ' + leaveBody(next.s, next.p).replace(/ · \d+ min de camino$/, '') + '.' + (next.p.guess ? ' (No sé dónde estás: cuento ' + next.p.travel + ' min de camino.)' : '');
  }
  entry.html = '🚗 ' + esc(text);
  paint();
  speak(text.replace(/\(.*?\)/g, '').replace(/·/g, ','));
}

// ---------- el tiempo ----------

const GEO_KEY = 'meteoGeo';
const HERE_KEY = 'meteoAqui';
const round2 = (v) => Math.round(v * 100) / 100; // ~1 km: a los servicios del tiempo no les llega tu posición exacta

/**
 * Dónde mirar el tiempo: el sitio que digas («en Sevilla»); si no, dónde estás
 * (GPS del móvil, pide permiso la primera vez); si no se puede, tu ciudad de los
 * datos de emisor o Málaga. `guess`: no se sabe dónde estás.
 */
async function weatherWhere(place) {
  if (place) return { ...(await cityCoords(place)), asked: true };
  const pos = await currentPosition(true, 30).catch(() => null);
  if (pos) {
    const lat = round2(pos.lat);
    const lon = round2(pos.lon);
    let name = '';
    try {
      const saved = JSON.parse(readFlag(HERE_KEY) || 'null');
      if (saved && saved.lat === lat && saved.lon === lon) name = saved.name;
    } catch { /* se busca otra vez */ }
    if (!name) {
      try {
        const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&accept-language=es&lat=' + lat + '&lon=' + lon);
        const a = (await r.json()).address || {};
        name = a.city || a.town || a.village || a.municipality || a.county || '';
        if (name) writeFlag(HERE_KEY, JSON.stringify({ lat, lon, name }));
      } catch { /* sin nombre: «tu zona» */ }
    }
    return { name: name || 'tu zona', lat, lon };
  }
  return { ...(await cityCoords()), guess: true };
}

/** Coordenadas de una ciudad (por defecto la de tus datos de emisor; si no hay, Málaga). Se guardan. */
async function cityCoords(wanted) {
  const city = (wanted || '').trim() || (S.cfg.loc || '').trim() || 'Málaga';
  try {
    const saved = JSON.parse(readFlag(GEO_KEY) || 'null');
    if (saved && saved.q === city) return saved;
  } catch {
    /* buscar otra vez */
  }
  const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&country=ES&name=' + encodeURIComponent(city));
  const d = await r.json();
  const p = d.results && d.results[0];
  const geo = p ? { q: city, name: p.name, lat: p.latitude, lon: p.longitude } : { q: city, name: 'Málaga', lat: 36.72, lon: -4.42 };
  writeFlag(GEO_KEY, JSON.stringify(geo));
  return geo;
}

/** Previsión de hoy o de mañana: {g: dónde, w: {text, speech}}. */
async function weatherFor(place, when, rain = false) {
  const g = await weatherWhere(place);
  const res = await fetch('https://api.open-meteo.com/v1/forecast?latitude=' + g.lat + '&longitude=' + g.lon +
    '&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2');
  if (!res.ok) throw new Error('meteo');
  return { g, w: weatherText(await res.json(), when, g.name, rain) };
}

/** Para Gemini (herramienta buscar_internet): el servidor busca en Google y devuelve una respuesta corta. */
async function searchTool(pregunta) {
  const tok = await aiToken();
  if (!tok) throw new Error('unauthenticated');
  const res = await fetch(FLIGHT_API.replace(/\/$/, '') + '/buscar', {
    method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify({ pregunta, fecha: new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10) }),
  });
  const r = await res.json().catch(() => null);
  if (!res.ok || !r || !r.respuesta) throw new Error((r && r.error) || 'upstream');
  return r.respuesta;
}

/** Para Gemini (herramienta consultar_tiempo): solo el sitio y la previsión, nunca la posición exacta. */
async function weatherTool({ lugar, cuando }) {
  const { g, w } = await weatherFor(lugar, cuando, true);
  return { lugar: g.name, prevision: w.speech, ...(g.guess ? { aviso: 'No se sabe dónde está el conductor (sin permiso de ubicación): es el tiempo de su ciudad.' } : {}) };
}

async function weather(entry, r) {
  try {
    const { g, w } = await weatherFor(r.place, r.when, r.rain);
    // Sin ubicación: se dice de dónde es el tiempo y cómo arreglarlo
    entry.html = rich(w.text) + (g.guess ? '<br><small>📍 No sé dónde estás (sin permiso de ubicación): es el tiempo de ' + esc(g.name) + '. Para el de donde estés: Ajustes → Privacidad → Localización → Safari → «Al usar la app». O dime «¿qué tiempo hace en Madrid?».</small>' : '');
    paint();
    speak(w.speech);
  } catch {
    entry.html = 'No he podido mirar el tiempo ahora. ¿Tienes internet?';
    paint();
    speak('No he podido mirar el tiempo ahora.');
  }
}

// ---------- oído propio (micro de Rutivo + Whisper) ----------

function earProgress(p) {
  if (earReady || !ui || !p.total || p.total < 5e6) return;
  const pct = Math.min(99, Math.round((p.loaded / p.total) * 100));
  const mb = p.mb || Math.round(p.total / 1048576);
  if (ui.root.dataset.state !== 'listening') setState('thinking', '⬇️ Descargando el oído de Rutivo… ' + pct + ' % (' + Math.round(p.loaded / 1048576) + ' de ~' + mb + ' MB, solo la primera vez; mejor con WiFi)');
}

/** Escucha con el micro propio. `auto`: viene de la conversación (sin toque). */
async function listenEar(auto = false) {
  if (earBusy) {
    // Tocar la bola mientras escucha = «ya he terminado»
    if (mic && ui && ui.root.dataset.state === 'listening') mic.stop();
    return;
  }
  earBusy = true;
  try {
    mic = mic || createMic(COMMAND_MIC);
    if (!earLoading) {
      earLoading = prepareEar(earProgress).then(() => { earReady = true; });
      earLoading.catch(() => { earLoading = null; });
    }
    setState('listening', earReady ? 'Te escucho…' : 'Te escucho… (la primera vez preparo el oído de Rutivo)');
    let audio;
    try {
      audio = await mic.listen((rms, speaking) => {
        if (!ui) return;
        ui.root.style.setProperty('--lvl', Math.min(1, rms * 9).toFixed(2));
        if (speaking && ui.status.textContent.startsWith('Te escucho')) ui.status.textContent = '🗣️ Te oigo… (toca la bola si has terminado)';
      });
    } catch (err) {
      earBusy = false;
      convo = false;
      if (ui) ui.root.style.setProperty('--lvl', '0');
      if (err && err.name === 'DeafMicError') {
        // El sistema dejó el micro mudo (en iPhone, tras hablar): se espera un poco y se reintenta solo una vez
        if (mic) { mic.close(); mic = null; }
        if (!deafRetry && ui) {
          deafRetry = true;
          convo = true;
          setState('thinking', '🎙️ Recuperando el micro…');
          setTimeout(() => { if (ui && convo) listenEar(true); }, 900);
          return;
        }
        deafRetry = false;
        markAudioBroken();
        if (micRecoveries < 2) { micRecoveries++; convo = true; resetAudio(); setState('thinking', 'Recuperando el micrófono…'); setTimeout(() => { if (ui && convo) listenEar(true); }, 900); return; }
        micRecoveries = 0;
        return setState('idle', 'El micrófono se ha interrumpido. Toca la bola para volver a escuchar.');
      }
      if (err && err.name === 'NotAllowedError') return setState('idle', 'Necesito permiso para el micrófono. Actívalo en Ajustes del iPhone y vuelve a tocar la bola.');
      return setState('idle', 'No he podido abrir el micrófono. Toca la bola para reintentarlo.');
    }
    if (ui) ui.root.style.setProperty('--lvl', '0');
    if (!ui) { earBusy = false; return; }
    if (!audio) {
      earBusy = false;
      convo = false; // si en la conversación ya no dices nada, deja de escuchar
      if ((mic && mic.lastPeak < 0.0008) || !audioRunning()) markAudioBroken(); // silencio absoluto o audio parado (iPhone interrumpido): el próximo toque rehace el audio
      if (micRecoveries < 2) { micRecoveries++; convo = true; if (mic) { mic.close(); mic = null; } resetAudio(); setState('thinking', 'Volviendo a conectar el micrófono…'); setTimeout(() => { if (ui && convo) listenEar(true); }, 800); return; }
      micRecoveries = 0;
      return setState('idle', 'No he captado la voz esta vez. Toca la bola y seguimos.');
    }
    setState('thinking', earReady ? 'Entendiendo…' : '⬇️ Preparando el oído de Rutivo (solo la primera vez)…');
    await earLoading;
    const text = await transcribe(audio);
    earBusy = false;
    if (!ui) return;
    if (stopped) return setState('idle', 'Parado. Toca la bola para hablar.');
    if (!text) {
      if (isIOS && micRecoveries < 2) { micRecoveries++; emptyTries = 0; convo = true; setState('thinking', 'No te he entendido; vuelvo a escucharte…'); setTimeout(() => { if (ui && convo) listenEar(true); }, 650); return; }
      micRecoveries = 0;
      // En plena conversación, una vez: lo vuelve a intentar solo (sin tener que tocar la bola)
      if ((auto || convo) && emptyTries < 1) {
        emptyTries++;
        convo = true; // al terminar de hablar, vuelve a escuchar
        speak('No te he entendido. Repítemelo.');
        return;
      }
      emptyTries = 0;
      convo = false;
      return setState('idle', 'No te he entendido. Toca la bola y repítelo.');
    }
    emptyTries = 0;
    micRecoveries = 0;
    convo = true;
    const clean = trimChatter(text);
    handle(clean, [], clean !== text ? 0.4 : undefined); // si había charla de fondo, pide confirmar
  } catch {
    earBusy = false;
    convo = false;
    if (ui) setState('idle', 'No he podido preparar el reconocimiento de voz. Comprueba la conexión y toca la bola para reintentar.');
  }
}

// ---------- oído del navegador (si no hay oído propio) ----------

let rec = null;
let misses = 0; // escuchas seguidas sin oír nada
let recLive = false; // el micro llegó a arrancar de verdad

/** Has terminado de hablar: cerrar el micro y procesar lo oído. */
function finishListening() {
  if (!rec) return;
  setState('thinking', 'Un momento…');
  try { rec.stop(); } catch { stopListening(); }
}

function stopListening() {
  if (rec) try { rec.abort(); } catch { /* */ }
  rec = null;
}

function micHelp(error) {
  if (!Recognition) return isIOS
    ? 'Aquí el iPhone no deja usar el micrófono directamente. Toca ⌨️ y luego el micrófono 🎤 del teclado para dictar.'
    : 'Este navegador no reconoce la voz. Toca ⌨️ y escribe, o usa el micrófono del teclado.';
  if (error === 'not-allowed') return 'No tengo permiso para el micrófono. Ve a Ajustes → Safari → Micrófono → Permitir, y vuelve a tocar la bola.';
  if (error === 'service-not-allowed') return isIOS ? 'Activa el dictado: Ajustes → General → Teclado → Activar dictado. Mientras, toca ⌨️ y usa el micrófono 🎤 del teclado.' : 'El reconocimiento de voz no está disponible. Toca ⌨️ para escribir.';
  if (error === 'no-speech') return 'No te he oído. Toca la bola y habla cerca del móvil.';
  if (error === 'audio-capture') return 'No encuentro el micrófono. ¿Lo está usando otra app (una llamada)?';
  if (error === 'network') return 'Para entender la voz hace falta internet. Toca ⌨️ para escribir.';
  return 'No he podido escucharte. Toca la bola para intentarlo otra vez, o ⌨️ para escribir.';
}

function showKeyboard(hint) {
  // Al pasar a escribir, detener la escucha activa sin cerrar la pista compartida:
  // evita que Rutivo siga grabando detrás del teclado y conserva el permiso concedido.
  convo = false;
  if (mic) mic.cancel();
  ui.form.hidden = false;
  setState('idle', hint || LABELS.idle);
  ui.input.focus(); // dentro del toque: el iPhone abre el teclado
  setTimeout(() => { if (ui) ui.input.focus(); }, 30); // si se ha cerrado entre medias, nada
}

/** Pasar al dictado del teclado (y recordarlo en este móvil). */
function useDictation(why) {
  // No abrir el teclado como sustituto automático: el usuario quiere hablar
  // directamente con Rutivo. Mantener el botón de teclado como opción manual.
  if (mic) { mic.close(); mic = null; }
  stopSharedMic();
  earBusy = false;
  convo = false;
  if (ui) ui.root.classList.add('voice-error');
  setState('idle', why || 'No he podido activar el micrófono de Rutivo. Toca la bola para reintentar.');

}

/** Empieza a escuchar. Se llama SIEMPRE desde un toque (lo exige el iPhone). */
/**
 * Tocar la bola. Con inteligencia avanzada: voz en directo (Gemini Live). Si no puede
 * empezar (sin red, sin cupo, el móvil no deja el audio…), el asistente de siempre.
 */
function listen() {
  if (live && !live.ended) { live.interrupt(); return; } // hablando en directo: tocar = que Rutivo se calle y te escuche
  if (liveWanted()) { goLive(); return; }
  listenClassic();
}

function listenClassic() {
  unlockVoice();
  aiCancel(); // si Gemini estaba contestando, ya no habla encima de ti
  // Tras una interrupción del iPhone (una notificación) o una escucha fallida: audio y micro de cero, dentro de este toque
  if (audioNeedsReset()) { resetAudio(); if (mic) { mic.close(); mic = null; } }
  try { speechSynthesis.cancel(); } catch { /* */ }
  // Prioridad: micrófono propio de Rutivo + reconocimiento Whisper local.
  // En iPhone SpeechRecognition no está disponible de forma fiable; no debemos
  // enviar al usuario al teclado por esa razón.
  if (useEar()) return listenEar();
  if (!Recognition) return setState('idle', 'El reconocimiento de voz no está disponible en este navegador.');
  // Tocar mientras escucha = parar. Si una escucha anterior se quedó colgada, se descarta y se empieza otra.
  if (rec && recLive && ui && ui.root.dataset.state === 'listening') { finishListening(); return; }
  stopListening();
  recLive = false;
  let started = false;
  let heard = false;
  let failed = '';
  let finals = [];
  const confs = []; // [[alternativa1, alternativa2…], …] por cada trozo de frase
  let interim = '';
  let silence = null;
  const r = new Recognition();
  rec = r;
  r.lang = 'es-ES';
  r.interimResults = true;
  r.continuous = !isIOS; // en iPhone el modo continuo a veces no termina nunca; allí, el normal
  r.maxAlternatives = 4;
  const quiet = (ms) => { clearTimeout(silence); silence = setTimeout(() => { if (rec === r) try { r.stop(); } catch { /* */ } }, ms); };
  r.onstart = () => { started = true; if (rec === r) recLive = true; setState('listening'); quiet(isIOS ? 9000 : 7000); };
  let sound = false;
  r.onaudiostart = () => {
    if (!heard) setState('listening', '🎙️ Micro abierto… habla');
    // Micro abierto pero sin ningún sonido en 5 s: el fallo del iPhone → al teclado, sin esperar más
    setTimeout(() => {
      if (rec === r && !sound && !heard && ui) {
        stopListening();
        setState('idle', 'El micrófono no ha captado voz. Toca la bola para reintentarlo.');
      }
    }, 5000);
  };
  r.onsoundstart = () => { sound = true; if (!heard) setState('listening', '🔊 Oigo sonido…'); };
  r.onspeechstart = () => { sound = true; if (!heard) setState('listening', '🗣️ Oigo voz…'); };
  r.onresult = (e) => {
    heard = true;
    sound = true;
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) { finals[i] = Array.from({ length: res.length }, (_, k) => res[k].transcript); confs[i] = res[0].confidence || 0; }
      else interim += res[0].transcript;
    }
    const said = finals.filter(Boolean).map((alts) => alts[0]).join(' ');
    if (ui) ui.live.textContent = (said + ' ' + interim).trim();
    quiet(1400); // 1,4 s sin hablar = has terminado
  };
  r.onerror = (e) => { failed = e.error || 'error'; };
  r.onend = () => {
    clearTimeout(silence);
    if (rec === r) { rec = null; recLive = false; }
    if (!ui) return;
    const parts = finals.filter(Boolean);
    const main = (parts.map((alts) => alts[0]).join(' ') + ' ' + interim).trim() || ui.live.textContent.trim();
    // Variantes: cambiar cada trozo por sus otras posibilidades
    const alts = [];
    parts.forEach((options, i) => options.slice(1).forEach((o) => alts.push(parts.map((x, j) => (j === i ? o : x[0])).join(' '))));
    ui.live.textContent = '';
    const known = confs.filter((c) => c > 0);
    const conf = known.length ? Math.min(...known) : 0;
    if (main) { misses = 0; return handle(main, alts, conf); }
    misses++;
    if (misses >= 2 && failed !== 'aborted') {
      misses = 0;
      return useDictation('El micro de la app no capta nada en este móvil. A partir de ahora: toca el 🎤 del teclado y habla (se envía solo).');
    }
    if (failed === 'aborted') return setState('idle');
    if (failed && failed !== 'no-speech') return setState('idle', micHelp(failed));
    setState('idle', heard ? LABELS.idle : micHelp('no-speech'));
  };
  setState('listening');
  try {
    // El permiso de voz del sistema puede tapar la app un momento: no es «salir» (no bloquea)
    duringSystemSheet(new Promise((ok) => {
      for (const ev of ['audiostart', 'error', 'end']) r.addEventListener(ev, ok, { once: true });
      setTimeout(ok, 30000);
    }));
    r.start();
  } catch {
    rec = null;
    setState('idle', micHelp('error'));
  }
  // Si el micro no arranca en 4 s, no quedarse en «Te escucho…»: abrir el teclado para dictar
  setTimeout(() => {
    if (rec === r && !started && !heard && ui) {
      stopListening();
      if (++misses >= 2) { misses = 0; return useDictation('El micro de la app no arranca en este móvil. A partir de ahora: toca el 🎤 del teclado y habla (se envía solo).'); }
      setState('idle', 'El micrófono no ha arrancado. Toca la bola para reintentarlo.');
    }
  }, 4000);
  // Por si el sistema no cierra solo
  setTimeout(() => { if (rec === r) { try { r.stop(); } catch { /* */ } setTimeout(() => { if (rec === r) { stopListening(); setState('idle'); } }, 1500); } }, 15000);
}

// ---------- abrir / cerrar ----------

/**
 * Abre el asistente. `cmd` (texto): viene de «Oye Rutivo»; si trae orden
 * («Oye Rutivo, apúntame 20 €») la hace; si no, pregunta «¿Sí?» y escucha.
 */
export function openAssistant(cmd, textOnly = false, opts = {}) {
  const fromWake = typeof cmd === 'string';
  pauseWake(); // el asistente usa su propio micro
  if (!fromWake) unlockVoice();
  if (ui) return fromWake && cmd ? handle(cmd) : listen();
  const root = document.createElement('div');
  root.className = 'siri';
  root.setAttribute('role', 'dialog');
  root.innerHTML =
    '<div class="siri-top"><button type="button" class="siri-x" data-sx aria-label="Cerrar">✕</button>' +
    '<b>Rutivo <span class="siri-mic" aria-hidden="true">● micro</span></b><span class="siri-tools"><button type="button" class="siri-voz" data-sclear aria-label="Borrar la conversación" title="Borrar la conversación">🗑️</button><button type="button" class="siri-voz" data-sia></button><button type="button" class="siri-voz" data-svoz></button></span></div>' +
    '<div class="siri-chat"></div>' +
    '<div class="siri-live" aria-live="polite"></div>' +
    '<div class="siri-say" aria-live="polite" role="status" style="position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0"></div>' +
    '<div class="siri-sug">' + SUGGEST.map((q) => '<button type="button" data-asq="' + esc(q) + '">' + esc(q) + '</button>').join('') + '</div>' +
    '<form class="siri-form" hidden><input autocomplete="off" enterkeyhint="send" placeholder="Escribe o dicta con el 🎤 del teclado"><button aria-label="Enviar">➤</button></form>' +
    '<div class="siri-status"></div>' +
    '<div class="siri-bottom"><button type="button" class="siri-kb" data-skb aria-label="Escribir">⌨️</button>' +
    '<button type="button" class="siri-orb" data-sorb aria-label="Hablar"><i></i><i></i><i></i><span class="siri-wave" aria-hidden="true">' + '<b></b>'.repeat(9) + '</span></button>' +
    '<button type="button" class="siri-kb siri-stop" data-sstop aria-label="Parar">⏹</button></div>';
  if (opts.companion) {
    // Ruti: la cara del enjambre en el centro; tocarla = hablar (o interrumpirle si está hablando)
    root.classList.add('cp-mode');
    root.querySelector('.siri-top b').firstChild.textContent = cpPrefs(S.cfg).name + ' ';
    root.querySelector('.siri-x').setAttribute('aria-label', 'Minimizar');
    root.querySelector('.siri-x').textContent = '⤡';
    root.querySelector('.siri-chat').insertAdjacentHTML('beforebegin', '<button type="button" class="cp-stage" data-sorb aria-label="Hablar con ' + esc(cpPrefs(S.cfg).name) + ' (tócale para hablar o para interrumpirle)">' + faceSVG('big') + ringHTML(swarmEngine.sw) + '</button>');
  }
  document.body.appendChild(root);
  ui = { root, companion: !!opts.companion, title: root.querySelector('.siri-top b').firstChild, chat: root.querySelector('.siri-chat'), live: root.querySelector('.siri-live'), status: root.querySelector('.siri-status'),
    form: root.querySelector('.siri-form'), input: root.querySelector('.siri-form input'), voz: root.querySelector('[data-svoz]'), say: root.querySelector('.siri-say') };
  const paintVoz = () => { ui.voz.textContent = voiceOn() ? '🔊' : '🔇'; ui.voz.title = voiceOn() ? 'Voz activada' : 'Sin voz'; };
  paintVoz();
  const iaBtn = root.querySelector('[data-sia]');
  const paintIA = () => {
    iaBtn.textContent = '🧠';
    // Apagado: gris y tachado (no solo más transparente), para que se distinga bien
    iaBtn.style.opacity = aiOn() ? '1' : '0.7';
    iaBtn.style.filter = aiOn() ? '' : 'grayscale(1)';
    iaBtn.style.textDecoration = aiOn() ? '' : 'line-through';
    iaBtn.setAttribute('aria-pressed', aiOn() ? 'true' : 'false');
    iaBtn.title = iaBtn.ariaLabel = aiOn() ? 'Inteligencia avanzada activada (toca para usar solo lo básico)' : 'Solo lo básico (toca para activar la inteligencia avanzada)';
    iaBtn.setAttribute('aria-label', iaBtn.title);
  };
  paintIA();
  root.addEventListener('click', (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    if (el.matches('[data-sx]')) return closeAssistant();
    if (el.matches('[data-sstop]')) return stopAll();
    if (el.matches('[data-sclear]')) { history.length = 0; ctx = {}; aiHist = []; aiCancel(); paint(); return setState('idle', 'Conversación borrada.'); }
    if (el.matches('[data-sia]')) { writeFlag(IA_KEY, aiOn() ? '0' : '1'); aiOff = ''; aiCancel(); paintIA(); return setState('idle', aiOn() ? '🧠 Inteligencia avanzada activada.' : 'Solo lo básico: sin inteligencia avanzada.'); }
    if (el.matches('[data-svoz]')) { writeFlag(VOICE_KEY, voiceOn() ? '0' : '1'); paintVoz(); try { speechSynthesis.cancel(); } catch { /* */ } return setState('idle'); }
    if (el.matches('[data-sorb]')) return listen(); // escuchar; si ya escucha, «he terminado»; si habla, se calla y te escucha
    if (el.matches('[data-enopen]')) { const t = el.dataset.enopen; closeAssistant(); return openSwarm(t); }
    if (el.matches('[data-asyes]')) { unlockVoice(); return liveConfirm ? liveDecide(true) : handle('sí'); }
    if (el.matches('[data-asno]')) { unlockVoice(); return liveConfirm ? liveDecide(false) : handle('no'); }
    if (el.matches('[data-skb]')) { if (ui.form.hidden) showKeyboard(); else ui.form.hidden = true; return; }
    if (el.matches('[data-asq]')) { unlockVoice(); convo = false; return handle(el.dataset.asq); }
    if (el.matches('[data-asundo]')) { undoAt(+el.dataset.asundo); paint(); }
    if (el.matches('[data-asworth]')) { const w = [...history].reverse().find((m) => m.worth); if (w) openWorth({ price: w.worth.price, from: w.worth.from, to: w.worth.to }); }
  });
  const send = () => {
    clearTimeout(autoSend);
    const v = ui.input.value;
    ui.input.value = '';
    handle(v);
  };
  let autoSend = null;
  ui.form.onsubmit = (e) => {
    e.preventDefault();
    unlockVoice();
    convo = false;
    send();
  };
  // El dictado del teclado va escribiendo; cuando deja de escribir 1,8 s, se envía solo
  ui.input.addEventListener('input', (e) => {
    clearTimeout(autoSend);
    if (!ui.input.value.trim()) return;
    if (e.inputType === 'insertText' && e.data && e.data.length === 1) return; // tecleando a mano: espera a «Enviar»
    setState('idle', '✍️ ' + ui.input.value.trim().slice(-60));
    autoSend = setTimeout(send, 1800);
  });
  ui.input.addEventListener('focus', unlockVoice);
  paint();
  setState('idle');
  if (fromWake && cmd) { convo = true; handle(cmd); } // «Oye Rutivo, apúntame…»: la orden directamente
  else if (fromWake && useEar()) { convo = true; speak('Dime, ¿en qué puedo ayudarte?'); } // contesta y se queda escuchando
  else if (opts.companion) {
    // Ruti saluda (o da el aviso útil que tenga) y se queda escuchando: conversación por voz
    convo = true;
    const n = takeNudge(swarmEngine.sw.approved);
    const hi = n ? n.speech : ['Aquí estoy. ¿Qué necesitas?', 'Dime, compañero.', 'Te escucho.'][Math.floor(Math.random() * 3)];
    history.push({ from: 'rutivo', html: n ? rich(n.text) : esc(hi) });
    paint();
    // El micro se abre ya, dentro del toque (en iPhone, abrirlo después de hablar puede no dejarse o volver a pedir permiso)
    listen();
  }
  else if (textOnly) { /* conversación por texto: NO abre el micrófono (el teclado ⌨️ y el orbe son explícitos) */ }
  else listen(); // al abrir ya escucha (el toque en el botón cuenta como permiso)
}

/** «Parar»: se calla, deja de escuchar y no hace lo que estuviera entendiendo. */
function stopAll() {
  stopped = true;
  aiCancel();
  liveStop();
  convo = false;
  try { speechSynthesis.cancel(); } catch { /* */ }
  stopListening();
  if (mic) mic.cancel();
  if (ui) ui.root.style.setProperty('--lvl', '0');
  setState('idle', 'Parado. Toca la bola para hablar.');
}

export function closeAssistant() {
  aiCancel();
  liveStop();
  stopListening();
  convo = false;
  if (mic) { mic.close(); mic = null; }
  earBusy = false;
  try { speechSynthesis.cancel(); } catch { /* */ }
  const wasCompanion = ui && ui.companion;
  if (ui) ui.root.remove();
  ui = null;
  resumeWake(); // vuelve a esperar «Oye Rutivo»
  if (!wakeIsOn()) releaseAudio(); // sin «Oye Rutivo» encendido: el audio se suelta y tu música puede seguir
  if (wasCompanion) document.dispatchEvent(new Event('rutivo-companero')); // el panel del enjambre se pone al día (nombre…)
}

export function initAssistant(rerender) {
  rerenderAll = rerender;
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'asisbtn';
  b.className = 'asis-fab';
  b.setAttribute('aria-label', 'Asistente de voz: apagado. Toca para activarlo');
  b.setAttribute('aria-pressed', 'false');
  b.dataset.wake = 'off';
  b.innerHTML = '<i></i>';
  document.body.appendChild(b);
  // Un mensaje corto junto al logo (se quita solo)
  let note = null;
  let noteTimer = 0;
  const say = (text) => {
    if (!note) { note = document.createElement('div'); note.className = 'ear-dl'; note.setAttribute('role', 'status'); document.body.appendChild(note); }
    note.textContent = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { if (note) { note.remove(); note = null; } }, 4200);
  };
  // UN toque = activar, OTRO toque = desactivar. Mantener pulsado = abrir la conversación por texto.
  let pressTimer = 0;
  let long = false;
  b.addEventListener('pointerdown', () => { long = false; clearTimeout(pressTimer); pressTimer = setTimeout(() => { long = true; openAssistant(undefined, true); }, 650); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => clearTimeout(pressTimer));
  b.onclick = async () => {
    if (long) { long = false; return; }
    const wasOn = wakeIsOn();
    b.dataset.anim = wasOn ? 'off' : 'on';
    setTimeout(() => { delete b.dataset.anim; }, 700);
    const ok = await toggleWake();
    if (wasOn) say('Asistente desactivado. El micrófono está apagado.');
    else if (ok) say('Asistente activado: di «Oye Rutivo». Toca el logo para apagarlo.');
  };
  // «Oye Rutivo»: el icono enseña si está escuchando (anillo) o si necesita un toque
  // Manos libres: «Oye Rutivo» habla contigo sin abrir esta pantalla
  // Mientras se descarga el reconocedor de voz (la primera vez, ~240 MB), se ve cuánto falta
  const files = new Map();
  let pill = null;
  const progress = (p) => {
    if (!p) { files.clear(); if (pill) { pill.remove(); pill = null; } return; }
    if (p.file && p.total) files.set(p.file, [p.loaded || 0, p.total]);
    let got = 0;
    let all = 0;
    for (const [l, t] of files.values()) { got += l; all += t; }
    if (!all || got >= all) return;
    if (!pill) { pill = document.createElement('div'); pill.className = 'ear-dl'; document.body.appendChild(pill); }
    pill.textContent = '⬇️ Preparando la voz de Rutivo… ' + Math.floor((got / all) * 100) + '% (solo la primera vez; mejor con WiFi)';
  };
  let hint = null;
  // «Oye Ruti» (o «Oye Rutivo»): se abre Ruti, contesta y te escucha (con la orden seguida, la hace ya)
  initWake((rest) => openAssistant(rest, false, { companion: true }), (state) => {
    b.dataset.wake = state;
    const on = ['starting', 'listening', 'paused', 'tap'].includes(state);
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Asistente de voz: activado. Toca para apagarlo' : 'Asistente de voz: apagado. Toca para activarlo');
    b.title = on ? 'Asistente activado · toca para apagarlo' : 'Asistente apagado · toca para activarlo';
    // Si el iPhone necesita un toque para dejar escuchar, se dice (antes no se veía nada)
    if (state === 'tap' && !hint && !pill) {
      hint = document.createElement('div');
      hint.className = 'ear-dl';
      hint.textContent = '👆 Toca la pantalla para que «Oye Rutivo» te escuche';
      document.body.appendChild(hint);
    } else if (state !== 'tap' && hint) { hint.remove(); hint = null; }
    if (state === 'denied') say('Sin permiso para el micrófono. Actívalo en Ajustes del móvil y toca el logo otra vez.');
    else if (state === 'unsupported') say(earLowMemory() ? 'Este móvil no tiene memoria suficiente para escuchar «Oye Rutivo» y se reiniciaba. Mantén pulsado el logo para hablar o escribir al asistente.' : 'Este navegador no deja usar el micrófono de Rutivo.');
    else if (state === 'error') say('No he podido abrir el micrófono. Inténtalo otra vez.');
  }, progress);
  if (window.speechSynthesis) try { speechSynthesis.getVoices(); } catch { /* */ }
}
