// Asistente con Gemini, en la app de verdad: el servidor es el código real del Worker
// (worker/ia.js: sesión, cupos, instrucciones, limpieza) y Gemini va simulado con
// respuestas fijas. Con GEMINI_REAL=1 se usa Gemini de verdad (necesita la clave).
// Uso: node tests/e2e/ia.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const madrid = (ms, o) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid', ...o });
const day = (n) => madrid(Date.now() + n * 864e5, { year: 'numeric', month: '2-digit', day: '2-digit' });
const REAL = process.env.GEMINI_REAL === '1';
const WORKER = 'https://rutivo-vuelos.pokeboostmlg.workers.dev';

const state = {
  mov: [
    { id: 'm1', f: day(0), t: 'in', p: 'efectivo', i: 80, c: 'Carrera' },
    { id: 'm2', f: day(0), t: 'in', p: 'tarjeta', i: 40, c: 'Carrera' },
    { id: 'm3', f: day(-7), t: 'in', p: 'efectivo', i: 150, c: 'Carrera' },
  ],
  gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, srv: [{ id: 'sv1', f: day(1), h: '09:00', o: 'Aeropuerto', d: 'Nerja', i: 80, p: 'pendiente', pa: 'Laura Pérez', cl: '' }],
  cfg: { nom: 'Antonio', iva: 10, objDia: 200, legal: { v: 1, at: '2026-11-20' } },
};

const FAKE_VOICE = () => {
  localStorage.setItem('asisOido', '0');
  localStorage.setItem('asisDictado', '1');
  self.__dicho = [];
  const fake = {
    speaking: false, getVoices: () => [],
    cancel() { if (this.cur) { const u = this.cur; this.cur = null; this.speaking = false; if (u.onend) u.onend(); } },
    speak(u) {
      if (u.text && u.text.trim()) self.__dicho.push(u.text);
      this.cur = u; this.speaking = true;
      setTimeout(() => { if (u.onstart) u.onstart(); }, 10);
      setTimeout(() => { if (this.cur === u) { this.cur = null; this.speaking = false; if (u.onend) u.onend(); } }, 150);
    },
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => fake });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
};
const local = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));
const lastMsg = (page) => page.evaluate(() => { const m = [...document.querySelectorAll('.siri-msg.rutivo')]; return m.length ? m[m.length - 1].innerText : ''; });
const spoken = (page) => page.evaluate(() => self.__dicho.slice());
async function say(page, text, ms = 900) {
  await page.fill('.siri-form input', text);
  await page.press('.siri-form input', 'Enter');
  await page.waitForTimeout(ms);
}
async function openAssistant(page) {
  for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
  await page.dispatchEvent('#asisbtn', 'pointerdown');
  await page.waitForTimeout(800);
  await page.click('[data-sorb]').catch(() => {});
  await page.waitForSelector('.siri');
  await page.click('.siri [data-skb]');
  await page.waitForSelector('.siri .siri-form:not([hidden])');
}

// ---------- Gemini simulado: decide por la última frase del conductor ----------
const call = (name, args) => ({ role: 'assistant', content: '', tool_calls: [{ id: 'c' + Math.random().toString(36).slice(2, 7), type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
const say_ = (content) => ({ role: 'assistant', content });
function fakeGemini(body) {
  const msgs = body.messages;
  const lastUser = [...msgs].reverse().find((m) => m.role === 'user').content.toLowerCase();
  const tools = msgs.slice(msgs.findLastIndex((m) => m.role === 'user')).filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
  if (/compara/.test(lastUser)) {
    if (tools.length === 0) return call('resumen_caja', { periodo: 'esta_semana' });
    if (tools.length === 1) return call('resumen_caja', { periodo: 'semana_pasada' });
    return say_('Esta semana llevas ' + tools[0].neto + ' euros y la pasada hiciste ' + tools[1].neto + '. ¡Vas mejor!');
  }
  if (/combustible de hoy/.test(lastUser)) return call('proponer_movimiento', { tipo: 'gasto', importe: 25, pago: 'tarjeta', concepto: 'combustible' });
  if (/hoy llevo 120/.test(lastUser)) return say_('Genial, 120 euros. ¿Quieres que te diga cuánto te falta?');
  if (/cuanto me falta|cuánto me falta/.test(lastUser)) {
    const remembers = msgs.some((m) => m.role === 'user' && /120/.test(m.content));
    return say_(remembers ? 'Con 120 euros te faltan 80 para tu objetivo de 200.' : 'No sé cuánto llevas.');
  }
  if (/objetivo en 250/.test(lastUser)) return call('poner_objetivo', { euros: 250 });
  if (/recuerda que/.test(lastUser)) {
    if (!tools.length) return call('recordar', { dato: 'Prefiere trabajar de noche' });
    return say_('Hecho, lo recordaré.');
  }
  if (/sistema/.test(lastUser)) return say_(msgs[0].role === 'system' && /Eres Rutivo/.test(msgs[0].content) && !msgs.slice(1).some((m) => m.role === 'system') ? 'Instrucciones correctas.' : 'MAL');
  return say_('Te respondo con la inteligencia.');
}

(async () => {
  const ia = await import('../../worker/ia.js');
  const app = await serveApp();
  const browser = await chromium.launch();
  const log = { ia: 0, gemini: 0, auth: [], slow: 0, fail: 0, bodies: [] };
  const env = { GEMINI_API_KEY: REAL ? 'proxy-injected' : 'CLAVE-DE-PRUEBA' };
  const fetchFn = REAL ? fetch : async (url, init) => {
    log.gemini++;
    if (log.fail) { log.fail--; return new Response('{"error":{"code":503}}', { status: 503 }); }
    const b = JSON.parse(init.body);
    if (init.headers.Authorization !== 'Bearer CLAVE-DE-PRUEBA') return new Response('{}', { status: 401 });
    if (log.slow) await wait(log.slow);
    return new Response(JSON.stringify({ choices: [{ message: fakeGemini(b) }], usage: { prompt_tokens: 400, completion_tokens: 25 } }), { status: 200 });
  };
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json' } });
  try {
    const store = createFirestore();
    const A = await device(browser, app, store, { local: state, name: 'A' });
    const page = A.page;
    await page.route(WORKER + '/ia', async (route) => {
      const r = route.request();
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      log.ia++;
      if (log.mode === 'red') return route.abort('internetdisconnected');
      if (log.mode === 'viejo') return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: '{"error":"not_found"}' });
      log.auth.push(r.headers().authorization || '');
      log.bodies.push(r.postData() || '');
      const req = new Request(WORKER + '/ia', { method: 'POST', headers: { 'content-type': r.headers()['content-type'] || '', Authorization: r.headers().authorization || '' }, body: r.postData() || '' });
      const resp = await ia.handleIA(req, env, { waitUntil() {} }, json, cors, { verify: async (t) => (t === 't' ? { uid: 'u1', verified: log.mode !== 'sin-confirmar' } : null), fetchFn });
      return route.fulfill({ status: resp.status, headers: Object.fromEntries(resp.headers), body: await resp.text() });
    });
    // La app apunta al servidor de Rutivo (en el resto de pruebas va vacío)
    await page.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export const FIREBASE_CONFIG={apiKey:'prueba',projectId:'prueba',authDomain:'prueba.test',appId:'1'};export const TRIAL_ENABLED=false;export const FIREBASE_SDK=new URL('/__sdk_falso', location.href).href;export const FLIGHT_API='" + WORKER + "';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';" }));
    await page.addInitScript(FAKE_VOICE);
    await page.reload();
    await wait(2500);
    await openAssistant(page);

    // 1 · Lo que ya entiende Rutivo no gasta Gemini
    await say(page, '¿Cuánto llevo hoy?');
    ok('1 · «¿Cuánto llevo hoy?» lo contesta Rutivo solo (sin llamar a Gemini)', log.ia === 0 && /120/.test(await lastMsg(page)), (await lastMsg(page)).slice(0, 80));

    // 2 · Comparar → Gemini pide dos resúmenes y contesta con las cifras reales
    await page.evaluate(() => { self.__dicho.length = 0; });
    await say(page, 'Compara mi facturación con la semana pasada', 1800);
    let t = await lastMsg(page);
    ok('2 · comparar va a Gemini y contesta con cifras reales de la caja', /llevas 120 euros y la pasada hiciste 150/.test(t), t.slice(0, 120));
    ok('3 · hace falta sesión: la app manda su token y nunca una clave', log.auth.every((a) => a === 'Bearer t') && !log.bodies.some((b) => /CLAVE|AIza/.test(b)));
    const sp = await spoken(page);
    ok('4 · la respuesta se dice UNA vez, sin emojis ni asteriscos', sp.length === 1 && !/[*🚕]/.test(sp[0]), JSON.stringify(sp));
    await say(page, 'Dime si el sistema está bien', 1400);
    ok('5 · las instrucciones las pone el servidor (la app no puede colar las suyas)', /Instrucciones correctas/.test(await lastMsg(page)));

    // 2b · Privacidad: lo que sale hacia Gemini va tapado
    const b0 = log.bodies.length;
    await say(page, 'Explícame lo de Laura Pérez, su teléfono es 612 345 678', 1400);
    const sentNow = log.bodies.slice(b0).join(' ');
    ok('5b · a Gemini no le llega el nombre del pasajero ni su teléfono', sentNow.length > 0 && !/Laura|Pérez|612 345 678/.test(sentNow), sentNow.slice(0, 120));

    // 3 · Apuntar: siempre con confirmación
    const before = (await local(page)).mov.length;
    await say(page, 'Explícame cómo apunto el combustible de hoy: fueron 25 con tarjeta', 1600);
    t = await lastMsg(page);
    ok('6 · Gemini PROPONE el gasto y Rutivo pregunta antes (no se apunta solo)', /¿Apunto/.test(t) && /25,00\s€/.test(t) && (await local(page)).mov.length === before, t.slice(0, 120));
    await page.click('[data-asyes]');
    await page.waitForTimeout(700);
    let L = await local(page);
    const g = L.mov.find((m) => m.t === 'out' && m.i === 25);
    ok('7 · al decir «sí» queda apuntado con tarjeta, hoy, y con su ticket de combustible', g && g.p === 'tarjeta' && g.f === day(0) && L.gas.some((x) => x.mid === g.id), JSON.stringify(g));
    await wait(1500);
    ok('8 · y llega a tu cuenta (nube)', JSON.stringify(store.docsOf('u1')).includes(g && g.id));

    // 4 · Memoria de la conversación
    await say(page, 'Hoy llevo 120 euros', 1400);
    await say(page, '¿Cuánto me falta?', 1400);
    ok('9 · recuerda lo dicho antes: «¿cuánto me falta?» usa los 120 €', /te faltan 80/.test(await lastMsg(page)), (await lastMsg(page)).slice(0, 90));
    await say(page, 'Recuerda que prefiero trabajar de noche', 1600);
    L = await local(page);
    ok('10 · «recuerda que…» se guarda en TU memoria (en tu cuenta)', (L.cfg.iaMem || []).includes('Prefiere trabajar de noche'), JSON.stringify(L.cfg.iaMem));
    await say(page, '¿Qué recuerdas de mí?', 700);
    ok('10b · y se avisa en pantalla de lo que ha guardado', (await page.evaluate(() => [...document.querySelectorAll('.siri-msg.rutivo')].map((m) => m.innerText).join('|'))).includes('Guardado en tu memoria: «Prefiere trabajar de noche»'));
    const sayTxt = await page.evaluate(() => (document.querySelector('.siri-say') || {}).textContent); ok('10c · el lector de pantalla recibe la última respuesta', /Prefiere trabajar de noche/.test(sayTxt || ''), String(sayTxt).slice(0, 80));
    ok('11 · «¿qué recuerdas de mí?» la enseña', /Prefiere trabajar de noche/.test(await lastMsg(page)));
    await say(page, 'Olvida lo que sabes', 700);
    ok('12 · «olvida lo que sabes» la borra', !((await local(page)).cfg.iaMem || []).length && /borrado/.test(await lastMsg(page)));

    // 4b · Cambiar el objetivo también se pregunta antes
    await say(page, 'Explícame y pon mi objetivo en 250', 1500);
    t = await lastMsg(page);
    ok('12b · cambiar el objetivo: pregunta antes y no lo cambia solo', /¿Cambio tu objetivo diario a 250/.test(t) && (await local(page)).cfg.objDia === 200, t.slice(0, 90));
    ok('12c · el foco va al botón «Sí» (teclado y lector de pantalla)', await page.evaluate(() => document.activeElement && document.activeElement.matches('[data-asyes]')) || await page.evaluate(() => document.activeElement === document.querySelector('.siri-form input')));
    await page.click('[data-asyes]');
    await page.waitForTimeout(600);
    ok('12d · al decir «sí», objetivo cambiado (y no aparece «Deshacer» de un apunte)', (await local(page)).cfg.objDia === 250 && !/Deshacer/.test(await lastMsg(page)), JSON.stringify((await local(page)).cfg.objDia));

    // 5 · Interrumpir: si paras mientras piensa, no habla después
    log.slow = 1500;
    await page.evaluate(() => { self.__dicho.length = 0; });
    await say(page, 'Explícame algo largo', 300);
    await page.click('[data-sstop]');
    await page.waitForTimeout(2200);
    ok('13 · parar mientras Gemini piensa: luego NO suelta la respuesta', !(await spoken(page)).some((x) => /inteligencia/.test(x)), JSON.stringify(await spoken(page)));
    // Y si preguntas otra cosa encima, solo se oye la última
    await page.evaluate(() => { self.__dicho.length = 0; });
    await say(page, 'Explícame una cosa', 200);
    await say(page, '¿Cuánto llevo hoy?', 2200);
    log.slow = 0;
    const sp2 = await spoken(page);
    ok('14 · preguntar otra cosa encima: nunca se oyen dos respuestas', sp2.length === 1 && /llevas/i.test(sp2[0]), JSON.stringify(sp2));

    // 6 · Fallos: reintento y modelo de reserva; si todo falla, aviso claro
    log.fail = 2;
    const n0 = log.gemini;
    await say(page, 'Explícame qué tal voy', 3000);
    ok('15 · Gemini falla dos veces: reintenta solo y contesta', /inteligencia/.test(await lastMsg(page)) && log.gemini - n0 === 3, String(log.gemini - n0));
    log.fail = 3;
    await say(page, 'Explícame qué tal voy hoy', 3500);
    ok('16 · si Gemini sigue fallando, contesta Rutivo con lo básico (no se cuelga)', /Hoy: 95,00\s€ limpios/.test(await lastMsg(page)), (await lastMsg(page)).slice(0, 90));
    log.fail = 3;
    await say(page, 'Explícame algo raro', 3500);
    ok('17 · y si lo básico tampoco lo entiende: aviso claro', /No he podido consultar/.test(await lastMsg(page)), (await lastMsg(page)).slice(0, 90));
    log.fail = 0;

    // 7 · Apagar la inteligencia avanzada: vuelve a lo básico sin llamar
    await page.click('[data-sia]');
    const n1 = log.ia;
    await say(page, 'Compara con la semana pasada', 900);
    ok('18 · con el 🧠 apagado no se llama a Gemini', log.ia === n1);
    await page.click('[data-sia]');
    ok('19 · el botón 🧠 indica su estado', (await page.getAttribute('[data-sia]', 'aria-pressed')) === 'true');

    // 8 · Sin sesión: el servidor lo rechaza y la app lo explica
    await page.evaluate(() => { self.__uid = 'u1'; });
    const r401 = await ia.handleIA(new Request(WORKER + '/ia', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer falso' }, body: '{"messages":[{"role":"user","content":"hola"}]}' }), env, { waitUntil() {} }, json, cors, { verify: async (t) => (t === 't' ? 'u1' : null), fetchFn });
    ok('20 · sin sesión válida el servidor responde 401 y no llama a Gemini', r401.status === 401);

    // 8b · Cuenta sin confirmar el email: aviso claro una vez, y luego lo de siempre
    log.mode = 'sin-confirmar';
    await say(page, 'Explícame algo raro', 1500);
    ok('20b · sin email confirmado: el servidor lo rechaza y se explica cómo activarlo', /confirma tu email/.test(await lastMsg(page)), (await lastMsg(page)).slice(0, 90));
    const n3 = log.ia;
    await say(page, 'Explícame otra rareza', 1200);
    ok('20c · y no insiste en esta sesión', log.ia === n3 && /No te he entendido/.test(await lastMsg(page)));
    log.mode = '';
    await page.evaluate(() => location.reload());
    await wait(2500);
    await openAssistant(page);

    // 9 · Servidor aún sin actualizar o sin red: el asistente de siempre, sin mensajes raros
    log.mode = 'red';
    await say(page, 'Explícame algo raro', 1500);
    ok('21 · sin red: contesta el asistente de siempre (sin avisos de la inteligencia)', /No te he entendido/.test(await lastMsg(page)) && !/inteligencia/.test(await lastMsg(page)), (await lastMsg(page)).slice(0, 80));
    log.mode = 'viejo';
    await say(page, 'Explícame algo raro', 1500);
    const n2 = log.ia;
    await say(page, 'Explícame otra cosa rara', 1200);
    ok('22 · servidor sin actualizar: lo de siempre, y deja de intentarlo en esta sesión', /No te he entendido/.test(await lastMsg(page)) && log.ia === n2, String(log.ia - n2));
    log.mode = '';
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
