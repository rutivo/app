// Tema Futurista (por defecto): solo cambia el aspecto. Las cifras son las de siempre,
// los botones y pestañas funcionan, se puede volver a Elegante o Clásico y los datos no cambian.
// Uso: node tests/e2e/tema-futurista.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const madrid = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
const now = Date.now();
const TODAY = madrid(now);
const STATE = {
  mov: [
    { id: 'a', f: TODAY, t: 'in', p: 'efectivo', i: 90, c: 'Taxímetro' },
    { id: 'b', f: TODAY, t: 'in', p: 'tarjeta', i: 45.5, c: 'Taxímetro' },
    { id: 'c', f: TODAY, t: 'out', p: 'tarjeta', i: 40, c: 'Gasolina: Repsol' },
  ],
  srv: [], gas: [{ id: 'g', mid: 'c', f: TODAY, i: 40, l: 25, p: 'tarjeta', s: 'Repsol' }], fac: [], prv: [], huc: [], cli: {},
  jor: [{ id: 'j', f: TODAY, ki: 1000, hi: '07:00' }],
  cfg: { nom: 'TAXI PRUEBA', objDia: 190, legal: { v: 1, at: '2026-11-01' } },
};
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message + ' @ ' + String(e.stack).split(String.fromCharCode(10)).slice(1, 3).join(' ')));
    await page.addInitScript((st) => { for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v); if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st)); }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    const data = () => page.evaluate(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); return JSON.stringify([d.mov, d.srv, d.gas, d.jor, d.fac]); });
    const before = await data();

    const fx = await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.fx]);
    ok('1 · por defecto, tema Futurista (sobre Elegante)', fx[0] === 'elegante' && fx[1] === 'neon', fx.join('/'));
    ok('2 · estado del día de Mi jornada: «En servicio desde las 07:00»', /En servicio/.test(await page.textContent('#fxst')) && /07:00/.test(await page.textContent('#fxst')));
    ok('3 · anillo con el objetivo diario real (95,50 € de 190 € = 50 %)', (await page.textContent('#mes .fx-ring')).includes('50 %'));
    ok('4 · la cifra del mes es la de siempre (ingresos − gastos)', /95,50/.test(await page.textContent('#mes .big')));
    ok('5 · gráfica y 8 cifras con icono', (await page.$('#mes .fx-spark')) !== null || TODAY.endsWith('-01') ? (await page.$$('#mes .grid > div')).length === 8 : false);
    ok('6 · sin desbordes a 360 px', (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);

    // Pestañas y botones siguen funcionando
    let tabsOk = true;
    for (const v of ['tr', 'ga', 'fa', 'pa', 'in', 'an', 'mas', 'hoy']) { await page.evaluate((x) => document.querySelector('[data-v="' + x + '"]').click(), v); tabsOk = tabsOk && (await page.isVisible('#v-' + v)); }
    ok('7 · las cinco pestañas abren su pantalla', tabsOk);
    await page.click('label[for="t2"]');
    await page.fill('#mi', '12');
    await page.fill('#mc', 'Peaje');
    await page.click('#fm button[type=submit]');
    await page.waitForTimeout(300);
    const added = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.some((m) => m.c === 'Peaje' && m.i === 12));
    ok('8 · guardar un movimiento funciona igual', added);
    ok('9 · y la tarjeta del mes se actualiza (95,50 − 12)', /83,50/.test(await page.textContent('#mes .big')));

    // Cambiar de tema: Elegante y Clásico vuelven tal cual
    await page.click('#acctbtn');
    await page.click('[data-theme-set="elegante"]');
    const el = await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.fx || '']);
    await page.click('#cuback');
    ok('10 · Elegante: sin piezas futuristas', el[0] === 'elegante' && el[1] === '' && !(await page.isVisible('#fxst')) && !(await page.isVisible('#mes .fx-ring')));
    await page.click('#acctbtn');
    await page.click('[data-theme-set="clasico"]');
    const cl = await page.evaluate(() => [document.documentElement.dataset.theme || '', document.documentElement.dataset.fx || '']);
    await page.click('[data-theme-set="futurista"]');
    const fu = await page.evaluate(() => document.documentElement.dataset.fx);
    ok('11 · Clásico y vuelta a Futurista', cl[0] === '' && cl[1] === '' && fu === 'neon');
    const after = JSON.parse(await data());
    const was = JSON.parse(before);
    ok('12 · los datos solo cambian por el movimiento añadido a mano', JSON.stringify(after.slice(1)) === JSON.stringify(was.slice(1)) && after[0].length === was[0].length + 1);
    ok('13 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.close && app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
