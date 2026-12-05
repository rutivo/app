// Caja · concepto rápido de un ingreso: botones Emisora, Parada, App y Propina (un toque, sin escribir).
// La propina sigue como siempre: suma al dinero del día pero no es carrera ni recaudación.
// Uso: node tests/e2e/concepto-rapido.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' } } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
    }, STATE);
    const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));
    const save = async () => { await page.evaluate(() => document.querySelector('#fm').requestSubmit()); await page.waitForTimeout(300); };
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    await page.click('.tabs button[data-v="hoy"]');
    await page.waitForTimeout(300);

    const chips = await page.$$eval('#mcq [data-mcq]', (b) => b.map((x) => x.textContent));
    ok('1 · con «Ingreso» salen los botones Emisora, Parada, App y Propina', chips.join('|') === '📻 Emisora|🚖 Parada|📱 App|🙌 Propina' && (await page.isVisible('#mcq')), chips.join('|'));

    await page.click('[data-mcq="Parada"]');
    ok('2 · un toque en «Parada» rellena el concepto y lo marca', (await page.inputValue('#mc')) === 'Parada' && (await page.getAttribute('[data-mcq="Parada"]', 'class')).includes('on'));
    ok('3 · y deja listo el importe para escribirlo', await page.evaluate(() => document.activeElement && document.activeElement.id === 'mi'));
    await page.fill('#mi', '15');
    await save();
    let d = await data();
    ok('4 · se guarda el ingreso «Parada» de 15 €', d.mov.length === 1 && d.mov[0].c === 'Parada' && d.mov[0].t === 'in' && d.mov[0].i === 15, JSON.stringify(d.mov));
    ok('5 · tras guardar, el concepto queda vacío y ningún botón marcado', (await page.inputValue('#mc')) === '' && (await page.$$('#mcq .on')).length === 0);

    await page.click('[data-mcq="Emisora"]');
    await page.click('[data-mcq="App"]');
    ok('6 · cambiar de botón cambia el concepto (App)', (await page.inputValue('#mc')) === 'App' && (await page.$$('#mcq .on')).length === 1);
    ok('7 · la nota de la propina no sale con otros conceptos', await page.isHidden('#mcqn'));
    await page.click('[data-mcq="Propina"]');
    ok('8 · con «Propina» sale la nota: no cuenta como carrera ni recaudación', await page.isVisible('#mcqn'));
    await page.fill('#mi', '5');
    await save();
    d = await data();
    ok('9 · la propina se guarda con su concepto', d.mov.length === 2 && d.mov[1].c === 'Propina' && d.mov[1].i === 5);
    const resumen = await page.textContent('#res');
    ok('10 · la propina sigue como siempre: suma al dinero del día (20 €)', /20,00\s€\s*Ingresos/.test(resumen), resumen.replace(/\s+/g, ' ').slice(0, 120));

    await page.fill('#mc', 'emisora');
    ok('11 · si lo escribes a mano, se marca el botón que coincide', (await page.getAttribute('[data-mcq="Emisora"]', 'class')).includes('on'));
    await page.evaluate(() => { document.querySelector('#t2').checked = true; document.querySelector('#t2').dispatchEvent(new Event('change', { bubbles: true })); });
    ok('12 · con «Gasto» los botones de ingreso se esconden', await page.isHidden('#mcq'));
    ok('13 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
