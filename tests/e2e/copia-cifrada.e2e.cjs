// Copia de seguridad cifrada con contraseña, en la app de verdad: se exporta, el archivo no deja ver nada,
// con la contraseña mal NO cambia nada y con la buena se restaura exacta (prueba de restauración).
// Uso: node tests/e2e/copia-cifrada.e2e.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const STATE = { mov: [{ id: 'm1', f: TODAY, t: 'in', p: 'efectivo', i: 24.5, c: 'CarreraSecreta' }], srv: [{ id: 's1', f: TODAY, h: '10:00', cl: 'ClienteSecreto', o: 'A', d: 'B', i: 95, p: 'pendiente' }], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', nif: '00000000T', legal: { v: 1, at: '2026-11-20' } } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid', viewport: { width: 400, height: 860 }, acceptDownloads: true });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
      navigator.canShare = () => false; // sin «compartir»: se descarga el archivo
    }, STATE);
    await page.goto(app.url); await page.waitForTimeout(1500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    await page.click('.tabs button[data-v="mas"]'); await page.click('[data-mas="bk"]'); await page.waitForTimeout(500);
    await page.click('#bkcif summary');
    await page.fill('#bkpw1', 'corta'); await page.click('#bkcgo');
    ok('1 · contraseña débil: no se exporta y se explica', /8 caracteres/.test(await page.textContent('#bkcerr')));
    await page.fill('#bkpw1', 'Taxi2026segura'); await page.fill('#bkpw2', 'Taxi2026otra'); await page.click('#bkcgo');
    ok('2 · si las dos no coinciden, tampoco', /no coinciden/.test(await page.textContent('#bkcerr')));
    await page.fill('#bkpw2', 'Taxi2026segura');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#bkcgo')]);
    const file = await dl.path();
    const txt = fs.readFileSync(file, 'utf8');
    ok('3 · se descarga un archivo cifrado (rutivo-copia-cifrada-…json) que no deja ver nada', /rutivo-copia-cifrada-/.test(dl.suggestedFilename()) && /"rutivoCifrado":1/.test(txt) && !/CarreraSecreta|ClienteSecreto|00000000T|Antonio/.test(txt), dl.suggestedFilename());
    // Se cambian los datos y se intenta restaurar la copia
    await page.evaluate(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); d.mov = []; d.srv = []; localStorage.setItem('cajaTransfer', JSON.stringify(d)); });
    await page.reload(); await page.waitForTimeout(1200);
    await page.click('.tabs button[data-v="mas"]'); await page.click('[data-mas="bk"]'); await page.waitForTimeout(500);
    await page.setInputFiles('#bkfile', file);
    await page.waitForSelector('#bkdec:not([hidden])', { timeout: 5000 });
    ok('4 · al importarla, la app reconoce que está cifrada y pide la contraseña', await page.isVisible('#bkdpw'));
    await page.fill('#bkdpw', 'Taxi2026mal'); await page.click('#bkdgo'); await page.waitForTimeout(1500);
    const still = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.length);
    ok('5 · con la contraseña mal NO cambia nada', /incorrecta/.test(await page.textContent('#bkderr')) && still === 0);
    await page.fill('#bkdpw', 'Taxi2026segura'); await page.click('#bkdgo'); await page.waitForTimeout(1500); await page.click('#bkdgo'); await page.waitForTimeout(1200);
    const back = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));
    ok('6 · con la buena se restaura exacta (caja, servicios y datos)', back.mov.length === 1 && back.mov[0].c === 'CarreraSecreta' && back.srv[0].cl === 'ClienteSecreto' && back.cfg.nif === '00000000T', JSON.stringify(back.mov));
    ok('7 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
