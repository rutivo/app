// Micrófono siempre activo con la app abierta (js/microfono.js).
// Navegador real con un micrófono simulado; el reloj se adelanta para no esperar.
// Uso: node tests/e2e/micro.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ locale: 'es-ES', permissions: ['microphone'] });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';" });
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.clock.install();
    await page.addInitScript(() => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      // Cuenta las veces que se pide el micro (en iPhone, cada una puede volver a preguntar)
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.__pedidos = 0;
      navigator.mediaDevices.getUserMedia = (c) => { window.__pedidos++; return real(c); };
      // Para simular la app en segundo plano
      window.__visible = 'visible';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__visible });
    });
    await page.goto(app.url);
    await page.clock.runFor(1500);
    const mic = () => page.evaluate(async () => { const m = await import('/js/microfono.js'); return { live: m.sharedLive(), pedidos: window.__pedidos }; });
    const use = () => page.evaluate(async () => {
      const { createMic } = await import('/js/microfono.js');
      const m = createMic();
      await m.open();
      m.close(); // como el asistente al cerrarse
    });
    const hide = (v) => page.evaluate((v) => { window.__visible = v; document.dispatchEvent(new Event('visibilitychange')); }, v);

    await use();
    ok('1 · se abre el micro (una petición)', (await mic()).live && (await mic()).pedidos === 1);
    await page.clock.runFor(10 * 60e3); // 10 minutos sin usarlo, con la app abierta
    let m = await mic();
    ok('2 · con la app abierta y sin usarlo 10 min: sigue activo (antes se apagaba a los 3 min)', m.live, JSON.stringify(m));
    await use(); await use(); await use();
    m = await mic();
    ok('3 · usarlo otras 3 veces no vuelve a pedir el micro', m.pedidos === 1, m.pedidos + ' petición(es)');
    await hide('hidden'); await page.clock.runFor(5 * 60e3); await hide('visible');
    m = await mic();
    ok('4 · en segundo plano un rato corto (5 min): al volver sigue activo, sin pedirlo otra vez', m.live && m.pedidos === 1, JSON.stringify(m));
    await hide('hidden'); await page.clock.runFor(16 * 60e3);
    m = await mic();
    ok('5 · en segundo plano mucho rato (16 min): la app ya NO lo apaga', m.live, JSON.stringify(m));
    await hide('visible');
    await use();
    m = await mic();
    ok('6 · al volver y usarlo, sigue el mismo micro: no se vuelve a pedir el permiso', m.live && m.pedidos === 1, JSON.stringify(m));
    // El sistema corta el micro (llamada, otra app…): se vuelve a abrir solo al usarlo
    await page.evaluate(async () => { const s = await navigator.mediaDevices.enumerateDevices(); return s.length; });
    await page.evaluate(async () => { const { acquireStream, releaseStream } = await import('/js/microfono.js'); const s = await acquireStream(); s.getTracks().forEach((t) => t.stop()); releaseStream(); });
    await use();
    m = await mic();
    ok('7 · si el sistema corta el micro, al usarlo se vuelve a abrir', m.live && m.pedidos === 2, JSON.stringify(m));
    ok('8 · sin errores', !errs.length, errs.join(' | '));
    await ctx.close();

    // ---------- Micro «mudo»: abierto pero solo llega silencio (iPhone tras hablar el asistente o volver) ----------
    const ctx2 = await browser.newContext({ locale: 'es-ES', permissions: ['microphone'] });
    await ctx2.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';" });
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    p2.on('pageerror', (e) => errs2.push(e.message));
    await p2.addInitScript(() => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.__pedidos = 0;
      window.__mudos = 1; // cuántas veces seguidas el sistema da un micro mudo
      navigator.mediaDevices.getUserMedia = async (c) => {
        window.__pedidos++;
        if (window.__mudos-- > 0) { const ac = new AudioContext(); return ac.createMediaStreamDestination().stream; } // solo silencio absoluto
        return real(c);
      };
    });
    await p2.goto(app.url);
    await p2.waitForTimeout(1000);
    const listenOnce = () => p2.evaluate(async () => {
      const { createMic } = await import('/js/microfono.js');
      const m = createMic({ maxMs: 4000 });
      const t = Date.now();
      try {
        const audio = await Promise.race([m.listen(), new Promise((_, rej) => setTimeout(() => rej(new Error('colgado')), 20000))]);
        return { ok: true, secs: (Date.now() - t) / 1000, pedidos: window.__pedidos, audio: !!audio };
      } catch (e) {
        return { ok: false, err: e.name || e.message, secs: (Date.now() - t) / 1000, pedidos: window.__pedidos };
      } finally { m.close(); }
    });
    let r = await listenOnce();
    ok('9 · micro mudo: se nota y se abre otro solo; sigue escuchando (antes: escuchaba silencio para siempre)', r.ok && r.pedidos === 2, JSON.stringify(r));
    await p2.evaluate(async () => { const { acquireStream, releaseStream } = await import('/js/microfono.js'); (await acquireStream()).getTracks().forEach((t) => t.stop()); releaseStream(); window.__mudos = 5; });
    r = await listenOnce();
    ok('10 · si sigue mudo: avisa (no se queda colgado escuchando silencio)', !r.ok && r.err === 'DeafMicError' && r.secs < 10, JSON.stringify(r));
    ok('11 · sin errores', !errs2.length, errs2.join(' | '));
    await ctx2.close();

    // ---------- Como en iPhone: el audio solo arranca si se activa DENTRO de un toque ----------
    // «Oye Rutivo» escucha sin que toques nada; el asistente se abre con un toque.
    const ctx3 = await browser.newContext({ locale: 'es-ES', permissions: ['microphone'] });
    await ctx3.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';" });
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const p3 = await ctx3.newPage();
    const errs3 = [];
    p3.on('pageerror', (e) => errs3.push(e.message));
    await p3.addInitScript(() => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      // Regla de Safari en iPhone: el audio solo se pone en marcha dentro de un toque
      let inGesture = false;
      for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, () => { inGesture = true; setTimeout(() => { inGesture = false; }, 0); }, { capture: true });
      const Real = window.AudioContext;
      window.AudioContext = class extends Real {
        constructor(...a) { super(...a); if (!inGesture) super.suspend(); }
        resume() { return inGesture ? super.resume() : new Promise(() => {}); } // sin toque, nunca arranca
      };
    });
    await p3.goto(app.url);
    await p3.waitForTimeout(800);
    const hear = () => p3.evaluate(async () => {
      const { createMic } = await import('/js/microfono.js');
      const m = createMic({ maxMs: 3000 });
      try {
        await Promise.race([m.listen(), new Promise((_, rej) => setTimeout(() => rej(new Error('colgado')), 15000))]);
        return 'oye';
      } catch (e) { return 'no oye (' + (e.name || e.message) + ')'; } finally { m.close(); }
    });
    let h = await hear();
    ok('12 · sin haber tocado nunca la app, el iPhone no deja: avisa (no se cuelga)', h.startsWith('no oye (DeafMicError'), h);
    // Con «Oye Rutivo» encendido (escucha siempre): un toque cualquiera prepara el micro. Apagado, solo el asistente (ver musica.e2e.cjs)
    await p3.evaluate(async () => { (await import('/js/microfono.js')).setAnyTapUnlock(true); });
    await p3.mouse.click(200, 400); // un toque cualquiera en la app
    await p3.waitForTimeout(1200);
    h = await hear(); // «Oye Rutivo» escuchando él solo, fuera del toque
    ok('13 · con «Oye Rutivo» encendido, tras un toque cualquiera oye sin tocar nada más', h === 'oye', h);
    h = await hear();
    ok('14 · y sigue oyendo después (cerrar y abrir el micro no lo vuelve a bloquear)', h === 'oye', h);
    ok('15 · sin errores', !errs3.length, errs3.join(' | '));
    await ctx3.close();
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
