// Turno de noche en la app de verdad (reloj simulado): empieza el día 1 a las 20:00, cobros antes y después
// de medianoche, se cierra la app de madrugada, se pierde la conexión y se finaliza a las 02:00.
// El cambio de fecha NO reinicia la caja del turno. Uso: node tests/e2e/turno-noche.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', objDia: 300, legal: { v: 1, at: '2026-11-20' } } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ locale: 'es-ES', timezoneId: 'Europe/Madrid', viewport: { width: 400, height: 860 } });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.clock.install({ time: new Date('2026-12-01T19:58:00+01:00') });
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
    }, STATE);
    const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));
    const at = async (iso) => { await page.clock.setSystemTime(new Date(iso)); };
    const inicio = async () => { await page.click('.tabs button[data-v="in"]'); await page.waitForTimeout(250); return page.textContent('#inbal'); };
    const cobra = async (euros, pago) => {
      await page.click('.tabs button[data-v="hoy"]'); await page.waitForTimeout(250);
      await page.evaluate((id) => { document.querySelector(id).checked = true; }, pago === 'tarjeta' ? '#p2' : '#p1');
      await page.fill('#mi', String(euros)); await page.fill('#mc', 'Carrera');
      await page.evaluate(() => document.querySelector('#fm').requestSubmit());
      await page.waitForTimeout(250);
    };
    await page.goto(app.url); await page.waitForTimeout(1500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();

    // 20:00 · Iniciar turno
    await at('2026-12-01T20:00:00+01:00');
    await inicio();
    await page.click('[data-inturno="inicio"]'); await page.waitForTimeout(400);
    const del = await page.evaluate(() => ({ caja: !!document.querySelector('#v-hoy.on'), hora: document.querySelector('#jhi').value, foco: document.activeElement && document.activeElement.id }));
    ok('0 · «Iniciar turno» lleva del tirón a Caja → Mi jornada: hora puesta (20:00) y listo para escribir los km', del.caja && del.hora === '20:00' && del.foco === 'jki', JSON.stringify(del));
    await page.fill('#jki', '125300'); await page.dispatchEvent('#jki', 'change'); await page.waitForTimeout(200);
    let t = await inicio();
    ok('1 · «Iniciar turno» a las 20:00: panel de turno activo a 0 €', /Turno activo/.test(t) && /desde las 20:00/.test(t) && /Acumulado del turno\s*0,00/.test(t), t.slice(0, 160));
    await at('2026-12-01T21:10:00+01:00'); await cobra(100, 'efectivo');
    await at('2026-12-01T23:50:00+01:00'); await cobra(80, 'tarjeta');
    t = await inicio();
    ok('2 · 23:50: acumulado 180 € (100 efectivo · 80 tarjeta)', /Acumulado del turno\s*180,00/.test(t) && /Efectivo\s*100,00/.test(t) && /Tarjeta\s*80,00/.test(t), t.slice(0, 220));

    // Pasa la medianoche y se cierra la app (se vuelve a abrir a las 00:30)
    await at('2026-12-02T00:30:00+01:00');
    await page.reload(); await page.waitForTimeout(1500);
    t = await inicio();
    ok('3 · pasada la medianoche y tras cerrar la app: el turno sigue abierto con 180 € (no vuelve a 0)', /Turno activo/.test(t) && /de ayer/.test(t) && /Acumulado del turno\s*180,00/.test(t), t.slice(0, 200));
    ok('4 · y avisa de que el turno continúa', /no vuelve a cero/.test(t));
    await cobra(40, 'efectivo');
    t = await inicio();
    ok('5 · 00:30: acumulado 220 €', /Acumulado del turno\s*220,00/.test(t), t.slice(0, 200));
    await page.click('.tabs button[data-v="hoy"]'); await page.waitForTimeout(300);
    const jor = await page.textContent('#jor');
    ok('6 · en Caja → Mi jornada se ve el turno de ayer (sigue abierto) con sus 220 €', /Turno de ayer · sigue abierto/.test(jor) && /220,00/.test(jor) && (await page.inputValue('#jhi')) === '20:00', jor.slice(0, 200));

    // Sin conexión a la 01:59
    await ctx.setOffline(true);
    await at('2026-12-02T01:59:00+01:00'); await cobra(40, 'tarjeta');
    t = await inicio();
    ok('7 · sin conexión sigue sumando al mismo turno: 260 €', /Acumulado del turno\s*260,00/.test(t) && /Efectivo\s*140,00/.test(t) && /Tarjeta\s*120,00/.test(t) && /Servicios\s*4/.test(t), t.slice(0, 240));
    await ctx.setOffline(false);

    // 02:00 · Finalizar turno
    await at('2026-12-02T02:00:00+01:00');
    await page.click('[data-inturno="fin"]'); await page.waitForTimeout(600);
    const fin = await page.evaluate(() => ({ caja: !!document.querySelector('#v-hoy.on'), hora: document.querySelector('#jhf').value, foco: document.activeElement && document.activeElement.id, jor: document.querySelector('#jor').textContent }));
    ok('7b · «Finalizar turno» para el reloj (02:00) y lleva del tirón a «Km al terminar» del turno de ayer', fin.caja && fin.hora === '02:00' && fin.foco === 'jkf' && /Turno de ayer/.test(fin.jor) && !/sigue abierto/.test(fin.jor), JSON.stringify({ ...fin, jor: fin.jor.slice(0, 80) }));
    await page.fill('#jkf', '125480'); await page.dispatchEvent('#jkf', 'change'); await page.waitForTimeout(600);
    const sheet = await page.evaluate(() => (document.querySelector('.bsheet') || {}).innerText || '');
    ok('8 · al apuntar los km del final: resumen del turno entero (260 €, 6 h, 4 cobros)', /260,00/.test(sheet) && /4 cobros/.test(sheet) && /6 h 00 min/.test(sheet), sheet.replace(/\s+/g, ' ').slice(0, 220));
    for (const b of await page.$$('.bsheet [data-close]')) if (await b.isVisible()) await b.click();
    const d = await data();
    const j = d.jor.find((x) => x.f === '2026-12-01');
    ok('9 · queda guardado: turno del día 1, de 20:00 a 02:00, con los km del principio (su jornada operativa es el día de inicio)', j && j.hi === '20:00' && j.hf === '02:00' && +j.ki === 125300 && +j.kf === 125480 && d.jor.length === 1, JSON.stringify(d.jor));
    ok('10 · cada cobro con su fecha real y su turno; sin duplicados', d.mov.length === 4 && d.mov.every((m) => m.tu === j.id) && d.mov.filter((m) => m.f === '2026-12-01').length === 2 && d.mov.filter((m) => m.f === '2026-12-02').length === 2 && new Set(d.mov.map((m) => m.id)).size === 4, JSON.stringify(d.mov.map((m) => [m.f, m.i, m.tu])));
    t = await inicio();
    ok('11 · terminado el turno, el «Hoy» del día 2 NO vuelve a contar los 80 € de madrugada (son del turno del día 1) y sale «Iniciar turno»', /Hoy/.test(t) && /Ingresos\s*0,00/.test(t) && !!(await page.$('[data-inturno="inicio"]')), t.slice(0, 200));
    ok('12 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
