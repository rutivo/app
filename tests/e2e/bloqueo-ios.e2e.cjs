// iPhone: el aviso de Face ID / llave de acceso tapa la página (visibilitychange) y las
// actualizaciones recargan la app al abrirla. Ninguna de las dos cosas debe volver a
// bloquear ni repetir el Face ID. Uso: node tests/e2e/bloqueo-ios.e2e.cjs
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
      return u.hostname === 'localhost' ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    // iPhone: mientras sale el Face ID la página pasa a «oculta», y otra vez al cerrarse el aviso
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
      let vis = 'visible';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
      const set = (v) => { vis = v; document.dispatchEvent(new Event('visibilitychange')); };
      window.__gets = 0; window.__skew = 0; const D = Date.now.bind(Date); Date.now = () => D() + window.__skew; // para «pasar» minutos
      const orig = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = async (o) => {
        window.__gets++;
        if (window.__simula !== false) set('hidden');
        try { return await orig(o); } finally {
          if (window.__simula !== false) { set('visible'); setTimeout(() => { set('hidden'); setTimeout(() => set('visible'), 150); }, 300); } // el aviso se cierra con su animación
        }
      };
      window.__vis = set;
    }, STATE);
    await page.goto(app.url.replace('127.0.0.1', 'localhost'));
    await page.waitForTimeout(1200);
    await page.click('#acctbtn'); await page.waitForTimeout(400);
    await page.fill('#lknew', '2468'); await page.fill('#lkrep', '2468'); await page.click('#lkon'); await page.waitForTimeout(800);
    if (!(await page.$('#lkbio'))) throw new Error('sin Face ID virtual');
    await page.check('#lkbio'); await page.waitForTimeout(1500);

    // 1 · Abrir desde cero: UN solo Face ID y se queda abierta
    await page.evaluate(() => { window.__gets = 0; });
    await page.reload(); await page.waitForTimeout(4500);
    const g1 = await page.evaluate(() => window.__gets);
    ok('1 · al abrir, entra con Face ID una sola vez y no vuelve a bloquearse', !(await locked(page)) && g1 === 1, 'Face ID pedido ' + g1 + ' veces');

    // 2 · iOS manda un «visible» suelto (al cerrarse un aviso) minutos después: NO debe bloquear
    await page.evaluate(() => { window.__simula = false; window.__vis('hidden'); window.__vis('visible'); window.__skew += 5 * 60e3; window.__vis('visible'); });
    await page.waitForTimeout(100); // (a los 0,4 s el Face ID abriría solo)
    ok('2 · un aviso «visible» suelto, minutos después, no bloquea la app', !(await locked(page)));

    // 3 · Salir de verdad más de 1 min sí bloquea; el PIN a mano desbloquea
    await page.evaluate(() => { window.__vis('hidden'); window.__skew += 2 * 60e3; window.__vis('visible'); });
    await page.waitForTimeout(100);
    const dentro = await locked(page);
    for (const d of '2468') await page.click('#lock [data-lk="' + d + '"]');
    await page.waitForTimeout(900);
    ok('3 · salir de verdad >1 min bloquea (seguridad intacta) y el PIN a mano desbloquea', dentro && !(await locked(page)));

    // 3b · Con «Al momento»: el aviso de Face ID (oculta/visible) no re-bloquea ni repite el Face ID
    await page.click('#acctbtn'); await page.waitForTimeout(300);
    await page.selectOption('#lkmin', '0'); await page.waitForTimeout(300);
    await page.evaluate(() => { window.__simula = true; window.__gets = 0; });
    await page.reload(); await page.waitForTimeout(4500);
    const g2 = await page.evaluate(() => window.__gets);
    ok('3b · con «Al momento», entra con Face ID una vez y el aviso no lo re-bloquea', !(await locked(page)) && g2 === 1, 'Face ID pedido ' + g2 + ' veces');
    await page.evaluate(() => { window.__simula = false; window.__vis('hidden'); });
    await page.waitForTimeout(200);
    const alMomento = await locked(page);
    await page.evaluate(() => window.__vis('visible')); await page.waitForTimeout(1200); // el Face ID virtual lo abre solo
    if (await locked(page)) { for (const d of '2468') await page.click('#lock [data-lk="' + d + '"]'); await page.waitForTimeout(800); }
    ok('3c · con «Al momento», salir de la app bloquea al instante', alMomento);

    // 4 · Una versión nueva llega con la app BLOQUEADA: no recarga la página (se perdería el desbloqueo y se repetiría el Face ID)
    await page.evaluate(() => { window.__simula = false; });
    await page.reload(); await page.waitForTimeout(3600); // pasado el margen del aviso de Face ID
    await page.evaluate(() => { window.__marca = 1; window.__vis('hidden'); window.__vis('visible'); }); // «Al momento»: bloquea al salir
    const bloqueada = await locked(page);
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
    await page.waitForTimeout(1800);
    const marca = await page.evaluate(() => window.__marca);
    ok('4 · una actualización con la app bloqueada no recarga la página', bloqueada && marca === 1, 'bloqueada ' + bloqueada + ' · marca ' + marca);

    // 5 · Desbloqueada y recién abierta, SÍ se actualiza, pero la app sigue abierta (sin PIN ni Face ID otra vez)
    if (await locked(page)) { for (const d of '2468') await page.click('#lock [data-lk="' + d + '"]'); await page.waitForTimeout(500); }
    await page.evaluate(() => { window.__gets = 0; });
    const nav = page.waitForNavigation({ timeout: 8000 }).catch(() => null);
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
    await nav; await page.waitForTimeout(3500);
    const g5 = await page.evaluate(() => window.__gets);
    ok('5 · la actualización recarga y la app sigue abierta sin pedir Face ID ni PIN otra vez', !(await locked(page)) && g5 === 0, 'Face ID ' + g5);

    // 6 · Guardar un movimiento y volver a la pantalla principal
    await page.click('.tabs [data-v="hoy"]');
    await page.check('#t1'); await page.check('#p1').catch(() => {});
    await page.fill('#mi', '12'); await page.fill('#mc', 'Prueba'); await page.click('#fm button[type=submit]');
    await page.waitForTimeout(800);
    ok('6 · guardar un movimiento no bloquea', !(await locked(page)) && /Prueba/.test(await page.evaluate(() => document.body.innerText)));
    ok('7 · sin errores', !errs.length, errs.join(' | ').slice(0, 150));
    await ctx.close();
  } finally {
    await browser.close();
    app.server.close();
  }
  const n = res.filter(Boolean).length;
  console.log(n + '/' + res.length + ' passed');
  process.exit(n === res.length ? 0 : 1);
})();
