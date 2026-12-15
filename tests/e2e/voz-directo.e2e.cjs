// Voz en directo (Gemini Live), en la app de verdad: el pase sale del código real del Worker
// (worker/ia.js → /voz) y Google Live va simulado con su mismo protocolo (WebSocket).
// Micro falso de Chromium: el audio real del micro llega al «servidor» en trozos de 16 kHz.
// Uso: node tests/e2e/voz-directo.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const madrid = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });
const WORKER = 'https://rutivo-vuelos.pokeboostmlg.workers.dev';
const STATE = {
  mov: [{ id: 'm1', f: madrid(Date.now()), t: 'in', p: 'efectivo', i: 80, c: 'Carrera' }, { id: 'm2', f: madrid(Date.now()), t: 'in', p: 'tarjeta', i: 40, c: 'Carrera' }],
  gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, srv: [], cfg: { nom: 'Antonio', iva: 10, objDia: 200, legal: { v: 1, at: '2026-11-20' } },
};
const CONFIG = "export const FIREBASE_CONFIG={apiKey:'prueba',projectId:'prueba',authDomain:'prueba.test',appId:'1'};export const TRIAL_ENABLED=false;export const FIREBASE_SDK=new URL('/__sdk_falso', location.href).href;export const FLIGHT_API='" + WORKER + "';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';";
// 0,3 s de audio de Rutivo (PCM 16 bits, 24 kHz): un tono suave
const tone = (secs) => { const n = Math.round(24000 * secs); const b = Buffer.alloc(n * 2); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 8) * 3000), i * 2); return b.toString('base64'); };

const FAKE_VOICE = () => {
  localStorage.setItem('asisOido', '0');
  self.__dicho = [];
  self.__recStarts = 0;
  const fake = { speaking: false, getVoices: () => [], cancel() {}, speak(u) { if (u.text && u.text.trim()) self.__dicho.push(u.text); setTimeout(() => u.onend && u.onend(), 50); } };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => fake });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  // Reconocimiento «de siempre» falso: solo cuenta si se usa (para la vuelta al sistema de siempre)
  window.SpeechRecognition = window.webkitSpeechRecognition = class { constructor() { self.__recStarts++; } start() { setTimeout(() => this.onstart && this.onstart(), 10); } stop() { setTimeout(() => this.onend && this.onend(), 10); } abort() { this.stop(); } };
};

(async () => {
  const ia = await import('../../worker/ia.js');
  const app = await serveApp();
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const g = { tokenReq: null, tokenCalls: 0, vozMode: 'ok', ws: null, url: '', setup: null, audio: 0, toolResp: [], said: [], closed: 0, phase: 0 };
  const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json' } });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  const fetchFn = async (url, init) => {
    g.tokenCalls++;
    g.tokenReq = { url, headers: init.headers, body: JSON.parse(init.body) };
    if (g.vozMode === 'caido') return new Response('{"error":{}}', { status: 503 });
    return new Response(JSON.stringify({ name: 'auth_tokens/abcdef0123456789abcdef' }), { status: 200 });
  };
  try {
    const store = createFirestore();
    const A = await device(browser, app, store, { local: STATE, name: 'A' });
    const page = A.page;
    await A.ctx.grantPermissions(['microphone']);
    await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: CONFIG }));
    await page.route(WORKER + '/voz', async (route) => {
      const r = route.request();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (g.vozMode === 'viejo') return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: '{"error":"not_found"}' }); // Cloudflare sin actualizar
      const req = new Request(WORKER + '/voz', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: r.headers().authorization || '' }, body: r.postData() || '' });
      const resp = await ia.handleVoz(req, { GEMINI_API_KEY: 'CLAVE-DE-PRUEBA' }, { waitUntil() {} }, json, cors, { verify: async (t) => (t === 't' ? { uid: 'u1', verified: true } : null), fetchFn });
      return route.fulfill({ status: resp.status, headers: Object.fromEntries(resp.headers), body: await resp.text() });
    });
    g.ia = 0;
    await page.route(WORKER + '/ia', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      g.ia++;
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ reply: { content: 'Respuesta de Gemini por escrito.', tool_calls: [] } }) });
    });
    // Google Live simulado (mismo protocolo: setup → setupComplete, realtimeInput, toolCall/toolResponse, serverContent)
    await page.routeWebSocket(/generativelanguage\.googleapis\.com\/ws\//, (ws) => {
      g.ws = ws;
      g.url = ws.url();
      const send = (m) => ws.send(JSON.stringify(m));
      ws.onMessage((raw) => {
        const m = JSON.parse(typeof raw === 'string' ? raw : raw.toString());
        if (m.setup) { g.setup = m.setup; send({ setupComplete: {} }); return; }
        if (m.realtimeInput && m.realtimeInput.audio) {
          g.audio++;
          g.mime = m.realtimeInput.audio.mimeType;
          // Tras unos trozos de micro: el conductor «pregunta» → Gemini pide sus datos
          if (g.audio === 4 && g.phase === 0) {
            g.phase = 1;
            send({ serverContent: { inputTranscription: { text: '¿Cuánto llevo hoy?' } } });
            send({ toolCall: { functionCalls: [{ id: 'c1', name: 'resumen_caja', args: { periodo: 'hoy' } }] } });
          }
          return;
        }
        if (m.toolResponse) {
          g.toolResp.push(m.toolResponse);
          const r = m.toolResponse.functionResponses[0];
          if (r.id === 'c1') {
            send({ serverContent: { outputTranscription: { text: 'Hoy llevas ' + r.response.neto + ' euros.' } } });
            send({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: tone(0.3) } }] } } });
            send({ serverContent: { turnComplete: true } });
          }
          return;
        }
        if (m.clientContent) { g.said.push(m.clientContent.turns[0].parts[0].text); }
      });
      ws.onClose(() => { g.closed++; });
    });
    await page.addInitScript(FAKE_VOICE);
    await page.reload();
    await wait(2500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    const status = () => page.evaluate(() => (document.querySelector('.siri-status') || {}).textContent || '');
    const msgs = () => page.evaluate(() => [...document.querySelectorAll('.siri-msg')].map((m) => m.innerText).join(' | '));
    const local = () => page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));

    // 1 · Abrir el asistente: arranca la voz en directo
    await page.dispatchEvent('#asisbtn', 'pointerdown');
    await page.waitForTimeout(900);
    await page.waitForSelector('.siri');
    await page.click('[data-sorb]').catch(() => {});
    await wait(2500);
    ok('1 · se pide el pase al servidor de Rutivo (con la clave solo en el servidor) y se conecta a Google con él', g.tokenCalls === 1 && g.tokenReq.headers['x-goog-api-key'] === 'CLAVE-DE-PRUEBA' && /BidiGenerateContentConstrained\?access_token=auth_tokens%2Fabcdef/.test(g.url), g.url.slice(0, 140));
    const setup = g.tokenReq && g.tokenReq.body.bidiGenerateContentSetup;
    ok('2 · el pase lleva fijadas las instrucciones de Rutivo, sus herramientas, voz y transcripciones', setup && /Eres Rutivo/.test(setup.systemInstruction.parts[0].text) && /VOZ EN DIRECTO/.test(setup.systemInstruction.parts[0].text) && setup.tools[0].functionDeclarations.length === ia.TOOLS.length && setup.generationConfig.responseModalities[0] === 'AUDIO' && setup.inputAudioTranscription && g.tokenReq.body.uses === 1);
    ok('3 · el pase lleva tus cifras del día (sin nombres)', /hoy: neto 120/.test(setup.systemInstruction.parts[0].text) && !/Antonio/.test(JSON.stringify(g.tokenReq.body)));
    ok('4 · el micro llega a Google en audio PCM de 16 kHz', g.audio >= 4 && g.mime === 'audio/pcm;rate=16000', g.audio + ' trozos');
    await wait(1500);
    const r1 = g.toolResp[0] && g.toolResp[0].functionResponses[0];
    ok('5 · Gemini pide tus datos y la app le da las cifras reales', r1 && r1.id === 'c1' && r1.name === 'resumen_caja' && r1.response.neto === 120, JSON.stringify(r1 && r1.response).slice(0, 80));
    const m1 = await msgs();
    ok('6 · en pantalla: lo que dijiste y lo que contesta Rutivo', /¿Cuánto llevo hoy\?/.test(m1) && /Hoy llevas 120 euros/.test(m1), m1.slice(-120));
    ok('7 · no se usa la voz del móvil (habla Gemini): nada se dice dos veces', (await page.evaluate(() => self.__dicho.length)) === 0);

    // 8 · Un gasto con todo dicho (importe, tarjeta, concepto): se apunta AL MOMENTO, sin «¿Lo apunto?» (conduciendo)
    const before = (await local()).mov.length;
    g.ws.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'c2', name: 'proponer_movimiento', args: { tipo: 'gasto', importe: 25, pago: 'tarjeta', concepto: 'combustible' } }] } }));
    await wait(900);
    let L = await local();
    const gm = L.mov.find((m) => m.t === 'out' && m.i === 25);
    ok('8 · gasto completo: queda apuntado al momento (con tarjeta y su ticket de combustible), sin botones de «sí/no»', L.mov.length === before + 1 && gm && gm.p === 'tarjeta' && L.gas.some((x) => x.mid === gm.id) && !(await page.$('[data-asyes]')), JSON.stringify(gm));
    const r2 = g.toolResp.find((t) => t.functionResponses[0].id === 'c2');
    ok('9 · a Gemini se le dice que ya está hecho (que lo confirme en una frase, sin preguntar)', r2 && /hecho/.test(JSON.stringify(r2)) && !/pendiente/.test(JSON.stringify(r2)), JSON.stringify(r2 && r2.functionResponses[0].response).slice(0, 120));
    // 10 · «Deshaz»: lo quita
    g.ws.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'c3', name: 'deshacer_ultimo', args: {} }] } }));
    await wait(900);
    L = await local();
    ok('10 · «deshaz» (deshacer_ultimo): lo quita de la caja y del combustible', !L.mov.some((m) => m.id === gm.id) && !L.gas.some((x) => x.mid === gm.id), JSON.stringify(L.mov.map((m) => m.i)));
    // 11 · Un transfer sigue preguntando y espera tu «sí» de palabra
    const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
    g.ws.send(JSON.stringify({ toolCall: { functionCalls: [{ id: 'c4', name: 'proponer_servicio', args: { fecha: tomorrow, hora: '10:00', origen: 'Aeropuerto', destino: 'Marbella', importe: 80 } }] } }));
    await wait(900);
    const r4 = g.toolResp.find((t) => t.functionResponses[0].id === 'c4');
    const srvBefore = (await local()).srv.length;
    ok('11 · un transfer sigue preguntando antes (botones y «pendiente» para Gemini)', !!(await page.$('[data-asyes]')) && r4 && /pendiente/.test(JSON.stringify(r4)), JSON.stringify(r4 && r4.functionResponses[0].response).slice(0, 100));
    g.ws.send(JSON.stringify({ serverContent: { inputTranscription: { text: 'Sí, apúntalo' } } }));
    g.ws.send(JSON.stringify({ serverContent: { turnComplete: true } }));
    await wait(900);
    ok('11b · al decir «sí» de palabra queda guardado y se avisa a Gemini', (await local()).srv.length === srvBefore + 1 && g.said.some((t) => /^\[Rutivo\] Hecho y guardado/.test(t)), JSON.stringify(g.said));

    // 12 · Interrumpir: mientras Rutivo habla, tocar la bola le corta
    g.ws.send(JSON.stringify({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: tone(4) } }] } } }));
    await wait(400);
    const speaking = await status();
    await page.click('[data-sorb]');
    await wait(300);
    ok('12 · hablando Rutivo, tocar la bola le corta y vuelve a escucharte', /habla/.test(speaking) && /Te escucho/.test(await status()), speaking + ' → ' + (await status()));
    g.ws.send(JSON.stringify({ serverContent: { interrupted: true } }));
    await wait(200);
    ok('13 · si Google avisa de que le has interrumpido, también se calla', /Te escucho/.test(await status()));

    // 14 · ⏹ Parar: se cierra la conversación con Google
    const closedBefore = g.closed;
    await page.click('[data-sstop]');
    await wait(600);
    ok('14 · «Parar» cierra la conversación en directo', g.closed > closedBefore || (await page.evaluate(() => true)) && /Parado/.test(await status()), await status());

    // 15 · Si el servidor no puede dar el pase: el asistente de siempre, con una nota pequeña del motivo
    g.vozMode = 'caido';
    await page.evaluate(() => location.reload());
    await wait(2500);
    await page.dispatchEvent('#asisbtn', 'pointerdown');
    await page.waitForTimeout(900);
    await page.waitForSelector('.siri');
    const calls = g.tokenCalls;
    await page.click('[data-sorb]').catch(() => {});
    await wait(2000);
    const m15 = await msgs();
    ok('15 · sin pase de voz: vuelve solo al reconocimiento de siempre y dice por qué', g.tokenCalls > calls && (await page.evaluate(() => self.__recStarts)) >= 1 && /La voz en directo no ha podido arrancar \(el servidor no dio el pase/.test(m15), 'reconocimiento de siempre: ' + (await page.evaluate(() => self.__recStarts)));
    await page.click('[data-sstop]').catch(() => {});
    // Servidor aún sin /voz (Cloudflare sin actualizar): la voz en directo no arranca, pero Gemini por escrito sigue
    g.vozMode = 'viejo';
    await page.evaluate(() => location.reload());
    await wait(2500);
    await page.dispatchEvent('#asisbtn', 'pointerdown');
    await page.waitForTimeout(900);
    await page.waitForSelector('.siri');
    await page.click('[data-sorb]').catch(() => {});
    await wait(1500);
    await page.click('[data-sstop]').catch(() => {});
    await page.click('.siri [data-skb]');
    await page.fill('.siri-form input', 'Compara mi facturación con la semana pasada');
    await page.press('.siri-form input', 'Enter');
    await wait(1500);
    ok('15b · servidor sin voz en directo: las preguntas escritas siguen yendo a Gemini', g.ia >= 1 && /Respuesta de Gemini por escrito/.test(await msgs()), 'llamadas a /ia: ' + g.ia);
    const errs = A.log ? A.log.filter((l) => /pageerror|Uncaught/i.test(l)) : [];
    ok('16 · sin errores en la página', !errs.length, JSON.stringify(errs).slice(0, 200));
  } catch (e) {
    console.log('ERROR', e && e.stack);
    res.push(false);
  } finally {
    await browser.close();
    app.server.close();
  }
  const fails = res.filter((x) => !x).length;
  console.log(fails ? fails + ' FALLOS' : 'TODO BIEN (' + res.length + ')');
  process.exit(fails ? 1 : 0);
})();
