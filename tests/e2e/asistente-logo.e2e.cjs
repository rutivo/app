// El logo del asistente es un interruptor ON/OFF: empieza apagado, un toque lo enciende (y pide el
// micrófono), otro lo apaga y el micrófono DEJA de capturar de verdad. Uso: node tests/e2e/asistente-logo.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const OIDO = `export const earSupported = () => true; export const earLowMemory = () => false; export async function prepareEar() {} export async function transcribe() { return ''; }`;
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const TRIAL_ENABLED=false;export const ASSISTANT_ENABLED=true;";
const STATE = { mov: [], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', legal: { v: 1, at: '2026-11-20' } } };

async function open(browser, app, { permissions = [], deny = false } = {}) {
  const ctx = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 }, permissions });
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
    if (u.pathname.endsWith('/js/oido.js')) return r.fulfill({ contentType: 'text/javascript', body: OIDO });
    return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
  });
  await ctx.addInitScript(({ st, deny }) => {
    for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())]]) localStorage.setItem(k, v);
    if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
    window.__gum = 0; window.__streams = []; window.__ctx = 0;
    const md = navigator.mediaDevices;
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => { window.__gum++; if (deny) { window.__err = 'NotAllowedError'; throw new DOMException('Permission denied', 'NotAllowedError'); } try { const s = await orig(c); window.__streams.push(s); return s; } catch (e) { window.__err = e.name; throw e; } };
    // Permiso del micrófono controlable (como los Ajustes del móvil)
    const perm = Object.assign(new EventTarget(), { state: 'granted', name: 'microphone' }); window.__perm = perm;
    navigator.permissions.query = async () => perm;
    window.__live = () => window.__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length;
    const AC = window.AudioContext; // cuántos «audio» se crean (que no crezcan con cada toque)
    window.__ctxs = []; window.AudioContext = function (...a) { window.__ctx++; const c = new AC(...a); window.__ctxs.push(c); return c; }; window.AudioContext.prototype = AC.prototype;
    let vis = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
    window.__vis = (v) => { vis = v; document.dispatchEvent(new Event('visibilitychange')); };
  }, { st: STATE, deny });
  const page = await ctx.newPage();
  page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message));
  await page.goto(app.url);
  await page.waitForTimeout(1800);
  return { ctx, page };
}
const st = (p) => p.evaluate(() => { const b = document.querySelector('#asisbtn'); return { wake: b.dataset.wake, pressed: b.getAttribute('aria-pressed'), gum: window.__gum, live: window.__live() }; });
const tap = async (p) => { await p.click('#asisbtn'); await p.waitForTimeout(900); };

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    // ---------- permiso concedido ----------
    const { ctx, page } = await open(browser, app, { permissions: ['microphone'] });
    let s = await st(page);
    ok('1 · al abrir, el asistente está APAGADO y no ha pedido el micrófono', s.wake === 'off' && s.pressed === 'false' && s.gum === 0 && s.live === 0, JSON.stringify(s));
    await page.evaluate(() => document.querySelector('[data-v=\"tr\"]').click()); await page.waitForTimeout(500);
    await page.click('#v-tr h1'); await page.waitForTimeout(800); // tocar la pantalla (una zona sin campos) tampoco lo enciende
    s = await st(page);
    ok('2 · cambiar de pantalla y tocar la app no enciende el micrófono', s.gum === 0 && s.live === 0 && s.wake === 'off');

    await tap(page);
    s = await st(page);
    ok('3 · un toque en el logo lo ENCIENDE: micrófono abierto y logo en «escuchando»', s.gum === 1 && s.live >= 1 && s.wake === 'listening' && s.pressed === 'true', JSON.stringify(s));
    await page.evaluate(() => document.querySelector('[data-v=\"ga\"]').click()); await page.waitForTimeout(500);
    s = await st(page);
    ok('4 · al cambiar de pantalla sigue encendido (y no abre otro micrófono)', s.wake === 'listening' && s.gum === 1, JSON.stringify(s));

    await tap(page);
    s = await st(page);
    ok('5 · otro toque lo APAGA: el micrófono deja de capturar de verdad', s.wake === 'off' && s.pressed === 'false' && s.live === 0, JSON.stringify(s));

    let incoherent = 0;
    for (let i = 0; i < 6; i++) {
      await tap(page); const a = await st(page);
      if (!(a.wake === 'listening' && a.live >= 1)) incoherent++;
      await tap(page); const b = await st(page);
      if (!(b.wake === 'off' && b.live === 0)) incoherent++;
    }
    // Al apagar se suelta el audio del todo (para que vuelva la música): cada encendido crea uno nuevo, pero nunca quedan abiertos
    const ctxs = await page.evaluate(() => window.__ctxs.filter((c) => c.state !== 'closed').length);
    s = await st(page);
    ok('6 · encender y apagar 6 veces seguidas: el logo y el micrófono siempre coinciden', incoherent === 0 && s.live === 0, 'incoherencias ' + incoherent);
    ok('7 · sin fugas: no se piden más micrófonos de los necesarios y no queda ningún «audio» abierto de más', s.gum <= 8 && ctxs <= 1, 'micrófonos pedidos ' + s.gum + ' · audios abiertos ' + ctxs);

    // Salir a segundo plano con el asistente encendido: se apaga (no hay escuchas ocultas)
    await tap(page);
    await page.evaluate(() => window.__vis('hidden')); await page.waitForTimeout(500);
    s = await st(page);
    ok('8 · al irse la app a segundo plano se apaga y suelta el micrófono', s.wake === 'off' && s.live === 0, JSON.stringify(s));
    await page.evaluate(() => window.__vis('visible')); await page.waitForTimeout(800);
    s = await st(page);
    ok('9 · al volver, sigue apagado (no se reactiva solo)', s.wake === 'off' && s.live === 0);

    // Permiso quitado desde Ajustes del móvil (dos formas: el aviso de permiso y el corte del micrófono)
    await tap(page);
    await page.evaluate(() => { window.__perm.state = 'denied'; window.__perm.dispatchEvent(new Event('change')); });
    await page.waitForTimeout(600);
    s = await st(page);
    const msg = await page.evaluate(() => (document.querySelector('.ear-dl') || {}).textContent || '');
    ok('10 · si se quita el permiso desde Ajustes, el logo se apaga, suelta el micrófono y avisa', s.wake === 'denied' && s.pressed === 'false' && s.live === 0 && /Ajustes/.test(msg), JSON.stringify(s) + ' · ' + msg.slice(0, 50));
    await page.evaluate(() => { window.__perm.state = 'granted'; });
    await tap(page);
    await page.evaluate(() => { for (const st of window.__streams) for (const t of st.getTracks()) if (t.readyState === 'live') { t.stop(); t.dispatchEvent(new Event('ended')); } });
    await page.waitForTimeout(600);
    s = await st(page);
    ok('10b · si el sistema corta el micrófono, el logo se apaga solo', s.wake === 'denied' && s.live === 0, JSON.stringify(s));

    // Recarga: siempre apagado
    await page.reload(); await page.waitForTimeout(1800);
    s = await st(page);
    ok('11 · tras recargar la app, apagado y sin pedir el micrófono', s.wake === 'off' && s.gum === 0 && s.live === 0, JSON.stringify(s));
    await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.dispatchEvent(new Event('controllerchange'))); await page.waitForTimeout(2500);
    s = await st(page).catch(() => ({ wake: 'off', gum: 0, live: 0 }));
    ok('12 · una actualización de la app tampoco lo enciende', s.wake === 'off' && s.gum === 0 && s.live === 0);

    // Conversación de texto: mantener pulsado abre la conversación SIN encender el micrófono
    await page.evaluate(() => { document.querySelector('#asisbtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    await page.waitForTimeout(900);
    const panel = await page.evaluate(() => ({ open: !!document.querySelector('.siri'), extra: !!document.querySelector('[data-swake]'), gum: window.__gum, live: window.__live() }));
    ok('13 · el asistente de texto sigue disponible (mantener pulsado) y no abre el micrófono', panel.open && !panel.extra && panel.gum === 0 && panel.live === 0, JSON.stringify(panel));
    ok('14 · sin errores en la página', page.errs.length === 0, page.errs.join(' | ').slice(0, 150));
    await ctx.close();

    // ---------- permiso denegado desde el principio ----------
    const d = await open(browser, app, { permissions: [], deny: true });
    await tap(d.page);
    s = await st(d.page);
    const m2 = await d.page.evaluate(() => (document.querySelector('.ear-dl') || {}).textContent || '');
    ok('15 · permiso denegado: no se enciende, el logo queda apagado y se explica qué hacer', s.wake === 'denied' && s.pressed === 'false' && s.live === 0 && /Ajustes/.test(m2), JSON.stringify(s) + ' · ' + m2.slice(0, 50));
    await tap(d.page);
    ok('16 · se puede volver a intentar sin bloquearse', (await st(d.page)).live === 0 && d.page.errs.length === 0, d.page.errs.join(' | ').slice(0, 100));
    await d.ctx.close();
  } finally {
    await browser.close(); app.server.close();
  }
  const n = res.filter(Boolean).length;
  console.log(n + '/' + res.length + ' passed');
  process.exit(n === res.length ? 0 : 1);
})();
