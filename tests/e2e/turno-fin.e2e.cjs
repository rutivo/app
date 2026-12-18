// «Finalizar turno» desde el Inicio (turno del mismo día): para el reloj y lleva del tirón a «Km al terminar»;
// al apuntarlos sale el resumen y no se pierde nada. Si los km ya estaban, el resumen sale directo.
// Uso: node tests/e2e/turno-fin.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', objDia: 150, legal: { v: 1, at: '2026-11-20' } } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid', viewport: { width: 400, height: 860 } });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.clock.install({ time: new Date('2026-12-03T07:58:00+01:00') });
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
    }, STATE);
    const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));
    const at = async (iso) => { await page.clock.setSystemTime(new Date(iso)); };
    const inicio = async () => { await page.click('.tabs button[data-v="in"]'); await page.waitForTimeout(250); return page.textContent('#inbal'); };
    const cobra = async (euros) => {
      await page.click('.tabs button[data-v="hoy"]'); await page.waitForTimeout(250);
      await page.evaluate(() => { document.querySelector('#p1').checked = true; });
      await page.fill('#mi', String(euros)); await page.fill('#mc', 'Carrera');
      await page.evaluate(() => document.querySelector('#fm').requestSubmit());
      await page.waitForTimeout(250);
    };
    const closeSheet = async () => { for (const b of await page.$$('.bsheet [data-close]')) if (await b.isVisible()) await b.click(); await page.waitForTimeout(200); };
    await page.goto(app.url); await page.waitForTimeout(1500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();

    // 1) Turno de 08:00 a 14:00 sin km del final
    await at('2026-12-03T08:00:00+01:00');
    await inicio(); await page.click('[data-inturno="inicio"]'); await page.waitForTimeout(400);
    await page.fill('#jki', '200000'); await page.dispatchEvent('#jki', 'change'); await page.waitForTimeout(200);
    await at('2026-12-03T10:00:00+01:00'); await cobra(45);
    await at('2026-12-03T14:00:00+01:00');
    await inicio(); await page.click('[data-inturno="fin"]'); await page.waitForTimeout(600);
    const fin = await page.evaluate(() => ({ caja: !!document.querySelector('#v-hoy.on'), hora: document.querySelector('#jhf').value, foco: document.activeElement && document.activeElement.id, hoja: !!document.querySelector('.bsheet') }));
    ok('1 · «Finalizar turno»: reloj parado a las 14:00 y del tirón a «Km al terminar» (sin resumen aún)', fin.caja && fin.hora === '14:00' && fin.foco === 'jkf' && !fin.hoja, JSON.stringify(fin));
    let t = await page.evaluate(() => document.querySelector('#inbal').textContent);
    ok('2 · el turno ya no está activo (el reloj no sigue contando)', !/Turno activo/.test(t), t.slice(0, 80));
    await page.click('.tabs button[data-v="hoy"]'); await page.waitForTimeout(250);
    await page.fill('#jkf', '200150'); await page.dispatchEvent('#jkf', 'change'); await page.waitForTimeout(600);
    const sheet = await page.evaluate(() => (document.querySelector('.bsheet') || {}).innerText || '');
    ok('3 · al apuntar los km sale el resumen del turno (45 €, 150 km, 6 h)', /45,00/.test(sheet) && /150 km/.test(sheet) && /6 h 00 min/.test(sheet), sheet.replace(/\s+/g, ' ').slice(0, 220));
    await closeSheet();
    let d = await data();
    let j = d.jor.find((x) => x.f === '2026-12-03');
    ok('4 · todo guardado: 08:00-14:00, km 200000 → 200150', j && j.hi === '08:00' && j.hf === '14:00' && +j.ki === 200000 && +j.kf === 200150, JSON.stringify(d.jor));

    // 2) Km mal puestos (menos que al empezar): no sale el resumen ni se guardan
    await page.fill('#jkf', '199000'); await page.dispatchEvent('#jkf', 'change'); await page.waitForTimeout(400);
    d = await data(); j = d.jor.find((x) => x.f === '2026-12-03');
    ok('5 · km del final menores que los del principio: no se guardan ni sale resumen', +j.kf === 200150 && !(await page.$('.bsheet')), JSON.stringify(j));
    await page.fill('#jkf', '200150'); await page.dispatchEvent('#jkf', 'change'); await page.waitForTimeout(300);

    // 3) Otro turno con los km del final ya puestos antes de finalizar: resumen directo, como antes
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('cajaTransfer')); s.jor = [{ id: 'jx', f: '2026-12-04', hi: '08:00', ki: 300000, kf: 300090 }]; localStorage.setItem('cajaTransfer', JSON.stringify(s)); });
    await at('2026-12-04T13:00:00+01:00');
    await page.reload(); await page.waitForTimeout(1500);
    await inicio(); await page.click('[data-inturno="fin"]'); await page.waitForTimeout(600);
    const s2 = await page.evaluate(() => (document.querySelector('.bsheet') || {}).innerText || '');
    ok('6 · con los km ya puestos: «Finalizar turno» enseña el resumen directo', /Cierre del/.test(s2) && /90 km/.test(s2), s2.replace(/\s+/g, ' ').slice(0, 160));
    ok('7 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
