// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Voz en directo con Gemini Live: hablas y Rutivo contesta con su voz, al momento.
//
// - El servidor de Rutivo da un pase temporal (/voz) con las instrucciones y herramientas
//   fijadas; la clave nunca llega al móvil. El audio va del móvil a Google con ese pase.
// - Micro: el mismo que ya usa la app (sin volver a pedir permiso), convertido a 16 kHz.
// - Rutivo contesta en audio (24 kHz); si le interrumpes, se calla al momento.
// - En iPhone el micro va sin cancelación de eco: mientras Rutivo habla no se envía el
//   micro (si no, se oiría a sí mismo). Para cortarle, se toca la bola.
// - Si algo falla al empezar, quien lo usa vuelve al asistente de siempre.
import { acquireStream, audioCtx, releaseStream } from './microfono.js';

const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** ¿Puede este navegador hablar en directo? */
export function liveSupported() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    return !!(AC && window.AudioWorkletNode && window.WebSocket && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  } catch {
    return false;
  }
}

const b64 = (buf) => {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const rateOf = (mime) => +((/rate=(\d+)/.exec(mime || '') || [])[1]) || 24000;

/**
 * Empieza una conversación. `hooks`:
 *  onState(s)            'conectando' | 'escuchando' | 'hablando' | 'pensando'
 *  onUser(text, final)   lo que va entendiendo de ti (transcripción)
 *  onModel(text, final)  lo que va diciendo Rutivo (transcripción de su voz)
 *  onTool(calls) → Promise<[{id, name, response}]>   herramientas pedidas
 *  onEnd(reason)         la conversación ha terminado (reason: 'parado' | 'error' | 'cerrado' | 'tiempo')
 * Devuelve {stop(), say(text), interrupt(), ready: Promise} — `ready` falla si no llega a empezar.
 */
export function startLive({ url, token, model }, hooks = {}) {
  const on = (k, ...a) => { try { if (hooks[k]) return hooks[k](...a); } catch { /* */ } return undefined; };
  let ws = null;
  let node = null;
  let src = null;
  let stream = null;
  let ended = false;
  let playing = 0; // fuentes de audio sonando
  let playAt = 0;
  const sources = new Set();
  let userText = '';
  let modelText = '';
  let idle = null;
  const ctx = audioCtx();
  const out = ctx.createGain();
  out.connect(ctx.destination);

  const end = (reason) => {
    if (ended) return;
    ended = true;
    clearTimeout(idle);
    stopPlayback();
    try { if (node) { node.port.onmessage = null; node.disconnect(); } } catch { /* */ }
    try { if (src) src.disconnect(); } catch { /* */ }
    try { out.disconnect(); } catch { /* */ }
    if (stream) releaseStream();
    try { if (ws && ws.readyState <= 1) ws.close(1000, reason); } catch { /* */ }
    on('onEnd', reason);
  };
  // Sin hablar ni oír nada en 60 s: se cierra (no gasta cupo ni batería)
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => end('tiempo'), 60e3); };

  function stopPlayback() {
    for (const s of sources) { try { s.onended = null; s.stop(); } catch { /* */ } }
    sources.clear();
    playing = 0;
    playAt = 0;
    if (node) node.port.postMessage({ on: true });
  }

  function play(data, mime) {
    const pcm = unb64(data);
    const n = pcm.length >> 1;
    if (!n) return;
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    const buf = ctx.createBuffer(1, n, rateOf(mime));
    const ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = view.getInt16(i * 2, true) / 0x8000;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(out);
    const t = Math.max(ctx.currentTime + 0.03, playAt);
    s.start(t);
    playAt = t + buf.duration;
    sources.add(s);
    playing++;
    if (IOS && node) node.port.postMessage({ on: false }); // iPhone: el micro se calla mientras habla Rutivo
    on('onState', 'hablando');
    s.onended = () => {
      sources.delete(s);
      playing = Math.max(0, playing - 1);
      if (!playing && !ended) {
        playAt = 0;
        if (node) node.port.postMessage({ on: true });
        on('onState', 'escuchando');
      }
    };
  }

  const send = (msg) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); };

  async function onMessage(raw) {
    let text = raw;
    if (typeof raw !== 'string') text = raw instanceof Blob ? await raw.text() : new TextDecoder().decode(raw);
    let m;
    try { m = JSON.parse(text); } catch { return; }
    touch();
    if (m.setupComplete) return 'setup';
    const sc = m.serverContent;
    if (sc) {
      if (sc.interrupted) { stopPlayback(); on('onState', 'escuchando'); }
      if (sc.inputTranscription && sc.inputTranscription.text) { userText += sc.inputTranscription.text; on('onUser', userText.trim(), false); }
      if (sc.outputTranscription && sc.outputTranscription.text) {
        if (userText) { on('onUser', userText.trim(), true); userText = ''; }
        modelText += sc.outputTranscription.text;
        on('onModel', modelText.trim(), false);
      }
      for (const p of (sc.modelTurn && sc.modelTurn.parts) || []) {
        if (p.inlineData && /^audio\//.test(p.inlineData.mimeType || '') && p.inlineData.data) play(p.inlineData.data, p.inlineData.mimeType);
      }
      if (sc.turnComplete || sc.generationComplete) {
        if (userText) { on('onUser', userText.trim(), true); userText = ''; }
        if (modelText) { on('onModel', modelText.trim(), true); modelText = ''; }
        if (!playing) on('onState', 'escuchando');
      }
    }
    if (m.toolCall && Array.isArray(m.toolCall.functionCalls) && m.toolCall.functionCalls.length) {
      if (userText) { on('onUser', userText.trim(), true); userText = ''; }
      on('onState', 'pensando');
      const res = await on('onTool', m.toolCall.functionCalls.map((c) => ({ id: c.id, name: c.name, args: c.args || {} })));
      if (!ended && Array.isArray(res) && res.length) send({ toolResponse: { functionResponses: res } });
    }
    if (m.goAway) end('cerrado'); // Google avisa de que corta la sesión
    return null;
  }

  const ready = new Promise((resolve, reject) => {
    let ok = false;
    const fail = (why) => { if (!ok) reject(new Error(why)); end('error'); };
    const timer = setTimeout(() => fail('sin respuesta'), 9000);
    (async () => {
      on('onState', 'conectando');
      if (ctx.state !== 'running') { try { await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]); } catch { /* */ } }
      if (ctx.state !== 'running') throw new Error('audio parado');
      await ctx.audioWorklet.addModule(new URL('./vozWorklet.js', import.meta.url).href);
      stream = await acquireStream();
      if (ended) return;
      src = ctx.createMediaStreamSource(stream);
      node = new AudioWorkletNode(ctx, 'rutivo-pcm16');
      node.port.onmessage = (e) => {
        if (!ok || ended || !e.data || !e.data.pcm) return;
        send({ realtimeInput: { audio: { data: b64(e.data.pcm), mimeType: 'audio/pcm;rate=16000' } } });
      };
      src.connect(node);
      ws = new WebSocket(url + '?access_token=' + encodeURIComponent(token));
      ws.onopen = () => send({ setup: model ? { model: 'models/' + String(model).replace(/^models\//, '') } : {} }); // el resto va fijado dentro del pase
      ws.onmessage = async (e) => {
        const r = await onMessage(e.data);
        if (r === 'setup' && !ok) { ok = true; clearTimeout(timer); touch(); on('onState', 'escuchando'); resolve(); }
      };
      ws.onerror = () => fail('conexión');
      // Google dice por qué cierra (código y motivo): se guarda para enseñarlo si no ha podido empezar
      ws.onclose = (ev) => { if (!ok) fail('cerrada ' + ((ev && ev.code) || '') + ' ' + String((ev && ev.reason) || '').replace(/[^\w .,:;()/-]/g, ' ').slice(0, 160)); else end('cerrado'); };
    })().catch((e) => { clearTimeout(timer); fail((e && e.message) || 'error'); });
  });
  ready.catch(() => {});

  return {
    ready,
    stop: () => end('parado'),
    /** Corta a Rutivo mientras habla (al tocar la bola). */
    interrupt: () => { stopPlayback(); on('onState', 'escuchando'); },
    /** Un aviso de la app para Gemini (p. ej. «[Rutivo] Apuntado…»): lo dice en voz alta. */
    say: (text) => send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }),
    get ended() { return ended; },
  };
}
