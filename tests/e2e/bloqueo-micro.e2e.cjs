// iPhone con bloqueo «al momento»: al activar el asistente sale el permiso del micrófono, que
// tapa la app un instante. Eso NO es salir: no debe bloquear ni pedir otra vez la clave.
// Salir de verdad sí bloquea. Uso: node tests/e2e/bloqueo-micro.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [{ id: 'm1', f: '2026-11-20', t: 'in', p: 'efectivo', i: 55, c: 'Carrera' }], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', legal: { v: 1, at: '2026-11-20' } } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const TRIAL_ENABLED=false;export const ASSISTANT_ENABLED=false;";
const locked = (p) => p.evaluate(() => !!document.querySelector('#lock'));

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 } });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
      let vis = 'visible';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
      const set = (v) => { vis = v; document.dispatchEvent(new Event('visibilitychange')); };
      window.__vis = set;
      // Como en iPhone: el aviso del permiso tapa la app (oculta) y al aceptarlo vuelve (visible)
      window.__quedaFuera = false;
      navigator.mediaDevices.getUserMedia = async () => {
        set('hidden');
        await new Promise((r) => setTimeout(r, 800));
        if (!window.__quedaFuera) set('visible');
        const ac = new AudioContext();
        return ac.createMediaStreamDestination().stream;
      };
    }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    await page.click('#acctbtn'); await page.waitForTimeout(400);
    await page.fill('#lknew', '2468'); await page.fill('#lkrep', '2468'); await page.click('#lkon'); await page.waitForTimeout(800);
    await page.evaluate(async () => (await import('/js/bloqueo.js')).setLockMinutes(0));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);

    // 1 · Activar el micro (lo que hace el asistente): sale el permiso y NO se bloquea
    await page.evaluate(async () => { const m = await import('/js/microfono.js'); await m.acquireStream(true); m.releaseStream(); });
    await page.waitForTimeout(3200);
    ok('1 · el permiso del micrófono no bloquea la app ni pide la clave', !(await locked(page)));

    // 2 · Salir de verdad con «al momento»: se bloquea
    await page.evaluate(() => { window.__vis('hidden'); });
    await page.waitForTimeout(300);
    ok('2 · salir de verdad sigue bloqueando al momento', await locked(page));
    await page.evaluate(() => window.__vis('visible'));
    for (const d of '2468') await page.click('#lock [data-lk="' + d + '"]');
    await page.waitForTimeout(1200);
    ok('3 · con la clave se vuelve a entrar', !(await locked(page)));

    // 4 · Se va a otra app mientras sale el permiso (y no vuelve): se bloquea al terminar el margen
    await page.evaluate(async () => { window.__quedaFuera = true; const m = await import('/js/microfono.js'); await m.acquireStream(true); m.releaseStream(); });
    await page.waitForTimeout(3200);
    ok('4 · si de verdad se fue durante el aviso, se bloquea igual', await locked(page));
    ok('5 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.close && app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
