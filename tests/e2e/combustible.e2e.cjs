// Gasolina: se puede elegir Gasolina o Diésel al guardar el ticket (app de verdad).
// Se guarda en el ticket, sale en la lista y en la Caja, se recuerda para la próxima vez y los
// tickets antiguos (sin combustible) siguen igual. Uso: node tests/e2e/combustible.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const day = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
const STATE = {
  mov: [{ id: 'old-m', f: day, t: 'out', p: 'tarjeta', i: 40, c: 'Gasolina: Cepsa' }],
  srv: [], gas: [{ id: 'old-g', mid: 'old-m', f: day, i: 40, l: 25, p: 'tarjeta', s: 'Cepsa' }],
  jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' } },
};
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
    const toGas = async () => { await page.evaluate(() => document.querySelector('[data-v="ga"]').click()); await page.waitForTimeout(300); };
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    await toGas();

    const opts = await page.$$eval('#gt option', (o) => o.map((x) => x.value + ':' + x.textContent));
    ok('1 · hay un selector de combustible con Gasolina, Diésel, GLP y Carga eléctrica', opts.join('|') === 'gasolina:⛽ Gasolina|diesel:🛢️ Diésel|glp:🔥 GLP (autogás)|electrica:⚡ Carga eléctrica', opts.join('|'));
    const names = await page.evaluate(() => [document.querySelector('.segnav [data-v="ga"]').textContent, document.querySelector('#v-ga h1').textContent]);
    ok('1b · la pestaña y la pantalla se llaman «Combustible»', names[0] === '⛽ Combustible' && names[1] === 'Combustible del vehículo', JSON.stringify(names));
    ok('2 · por defecto, Gasolina', (await page.inputValue('#gt')) === 'gasolina');
    let list = await page.textContent('#lg');
    ok('3 · un ticket antiguo (sin combustible) se ve igual que antes', /Cepsa/.test(list) && !/Diésel|Gasolina ·/.test(list), list.replace(/\s+/g, ' ').slice(0, 120));

    await page.selectOption('#gt', 'diesel');
    await page.fill('#gi', '50');
    await page.fill('#gl', '30');
    await page.fill('#gs', 'Repsol');
    await page.evaluate(() => document.querySelector('#fg').requestSubmit());
    await page.waitForTimeout(400);
    let d = await data();
    const g = d.gas.find((x) => x.s === 'Repsol');
    ok('4 · el ticket se guarda como diésel', g && g.ty === 'diesel' && g.i === 50 && g.l === 30, JSON.stringify(g));
    const m = d.mov.find((x) => g && x.id === g.mid);
    ok('5 · y en la Caja sale como gasto «Combustible (diésel): Repsol» de 50 €', m && m.c === 'Combustible (diésel): Repsol' && m.t === 'out' && m.i === 50, JSON.stringify(m));
    list = await page.textContent('#lg');
    ok('6 · en la lista pone «Diésel»', /Repsol[\s\S]*Diésel · 30 L/.test(list), list.replace(/\s+/g, ' ').slice(0, 160));
    ok('7 · el selector se queda en Diésel para el siguiente ticket', (await page.inputValue('#gt')) === 'diesel');
    const sum = await page.textContent('#gres');
    ok('8 · el total del mes suma los dos tickets (90 €)', /90,00/.test(sum), sum.replace(/\s+/g, ' '));

    await page.selectOption('#gt', 'gasolina');
    await page.fill('#gi', '20');
    await page.evaluate(() => document.querySelector('#fg').requestSubmit());
    await page.waitForTimeout(400);
    d = await data();
    const g2 = d.gas.find((x) => x.i === 20);
    ok('9 · un ticket de gasolina se guarda como gasolina («Combustible (gasolina)» en la Caja)', g2 && g2.ty === 'gasolina' && d.mov.find((x) => x.id === g2.mid).c === 'Combustible (gasolina)', JSON.stringify(g2));
    const sum2 = await page.textContent('#gres');
    ok('10 · con los dos tipos en el mes, el resumen los separa', /gasolina 20,00\s€ · diésel 50,00\s€/.test(sum2), sum2.replace(/\s+/g, ' '));

    await page.reload(); await page.waitForTimeout(1200);
    await toGas();
    ok('11 · tras cerrar y abrir la app, recuerda el último combustible (Gasolina)', (await page.inputValue('#gt')) === 'gasolina');
    // Carga eléctrica: en kWh (no litros) y aparte en el resumen
    await page.selectOption('#gt', 'electrica');
    ok('11b · con «Carga eléctrica» la casilla pasa de Litros a kWh', (await page.textContent('#gllab')) === 'kWh');
    await page.fill('#gi', '12'); await page.fill('#gl', '30'); await page.fill('#gs', 'Iberdrola');
    await page.evaluate(() => document.querySelector('#fg').requestSubmit());
    await page.waitForTimeout(400);
    d = await data();
    const ev = d.gas.find((x) => x.s === 'Iberdrola');
    ok('11c · la recarga se guarda como eléctrica, con sus kWh y su gasto «Combustible (carga eléctrica): Iberdrola»', ev && ev.ty === 'electrica' && ev.l === 30 && d.mov.find((x) => x.id === ev.mid).c === 'Combustible (carga eléctrica): Iberdrola', JSON.stringify(ev));
    const sum3 = (await page.textContent('#gres')).replace(/\s+/g, ' ');
    ok('11d · el resumen suma litros y kWh por separado (55 L · 30 kWh) y cada tipo su dinero', /55\.0 litros · 30\.0 kWh/.test(sum3) && /carga eléctrica 12,00\s€/.test(sum3), sum3);
    ok('11e · en la lista pone «30 kWh»', /Iberdrola[\s\S]*Carga eléctrica · 30 kWh/.test(await page.textContent('#lg')));
    await page.selectOption('#gt', 'glp');
    ok('11f · con GLP vuelve a «Litros»', (await page.textContent('#gllab')) === 'Litros');
    ok('12 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
