// Trenes en Zonas (app de verdad, reloj simulado): cada estación de la provincia sale en el mapa con un
// icono que cambia de color con la hora de las llegadas (verde: llegan ahora · naranja: en la próxima
// hora · gris: nada), también sin conexión con la última copia. Uso: node tests/e2e/trenes-zonas.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [{ id: 'm1', f: '2026-12-03', t: 'in', p: 'efectivo', i: 25, c: 'Carrera' }], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' } } };
const RARO = '<img src=x onerror="document.title=1">';
const DATOS = {
  v: 1, actualizado: '2026-12-04T15:00:00Z', fuentes: [], errores: [], eventos: [],
  trenes: [
    { id: '54413', nombre: 'Málaga María Zambrano', lat: 36.7113, lon: -4.4314, min: 3, dias: { '2026-12-04': [[17, 2], [19, 5], [21, 1]] } },
    { id: '55007', nombre: 'Ronda', lat: 36.7484, lon: -5.162, min: 2, dias: { '2026-12-04': [[9, 1]] } },
    { id: 'x', nombre: RARO, lat: 37.03, lon: -4.56, min: 2, dias: { '2026-12-04': [] } },
  ],
};
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  let fetches = 0;
  let down = false;
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
      if (u.href === 'https://raw.githubusercontent.com/rutivo/app/datos/malaga.json') { fetches++; if (down) return r.abort('internetdisconnected'); return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(DATOS) }); }
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.clock.install({ time: new Date('2026-12-04T18:55:00+01:00') });
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
      self.speechSynthesis && (self.speechSynthesis.speak = () => {});
    }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    const before = await page.evaluate(() => localStorage.getItem('cajaTransfer'));
    const open = async () => { await page.click('#enj .enj-rec'); await page.click('[data-entab="zonas"]'); await page.waitForSelector('#znask'); };
    const markers = () => page.$$eval('#znmap .zn-train', (els) => els.map((e) => [...e.classList].filter((c) => !c.startsWith('leaflet')).join(' ')));
    const section = async () => {
      await page.evaluate(() => { const d = document.querySelector('[data-znsec="trenes"]'); if (d) d.open = true; });
      return page.evaluate(() => (document.querySelector('#zntr') || {}).innerText || '');
    };

    await open();
    await page.waitForSelector('#znmap .zn-train', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(300);
    let m = await markers();
    ok('1 · las estaciones salen en el mapa con su icono de tren', m.length === 3, JSON.stringify(m));
    ok('2 · 18:55: María Zambrano en NARANJA (llegan 5 trenes en la próxima hora)', m[0] === 'zn-train pronto', m[0]);
    ok('3 · Ronda en GRIS (hoy ya no llegan más)', m[1] === 'zn-train nada', m[1]);
    let t = await section();
    ok('4 · sección «Trenes que llegan» con lo que viene, la fuente y la hora de los datos', /María Zambrano/.test(t) && /Llegan 5 trenes en la próxima hora \(19–20 h\)/.test(t) && /Horario oficial de Renfe/.test(t) && /no incluye retrasos/.test(t) && /Horarios actualizado el 0?4\/12, 16:00/.test(t), t.replace(/\s+/g, ' ').slice(-200));
    ok('5 · un nombre con código raro se enseña como texto (no se ejecuta)', t.includes('<img src=x') && !(await page.$('#zntr img')) && (await page.title()) !== '1');

    // Dan las 19:00 → cambia a verde (y destacado: 5 trenes en esa hora) sin tocar nada
    await page.clock.runFor(6 * 60e3);
    m = await markers();
    ok('6 · al dar las 19:00 María Zambrano pasa a VERDE y destacado (llegan 5 ahora)', m[0] === 'zn-train ahora pico', m[0]);
    t = await section();
    ok('7 · y el texto cambia solo: «Llegan 5 trenes ahora (19–20 h)»', /Llegan 5 trenes ahora \(19–20 h\)/.test(t), t.replace(/\s+/g, ' ').slice(0, 200));
    await page.clock.runFor(61 * 60e3); // 20:01
    m = await markers();
    ok('8 · a las 20:01 vuelve a NARANJA (a las 21 llega otro)', m[0] === 'zn-train pronto', m[0]);

    // Sin conexión con los datos: se usa la última copia guardada en el móvil
    const fetched = fetches;
    down = true;
    await page.reload(); await page.waitForTimeout(1200);
    await open();
    await page.waitForSelector('#znmap .zn-train', { timeout: 8000 }).catch(() => {});
    m = await markers();
    ok('9 · si los datos no se pueden descargar, siguen saliendo las estaciones (última copia guardada)', m.length === 3 && fetches > fetched, JSON.stringify(m) + ' descargas ' + fetches);
    down = false;
    ok('10 · no descarga más de la cuenta (una vez por apertura, aunque pasen horas)', fetched === 1, String(fetched));
    ok('11 · la Caja no cambia', (await page.evaluate(() => localStorage.getItem('cajaTransfer'))) === before);
    ok('12 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
