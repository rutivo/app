// Página del cliente: «aterrizado» aunque la aerolínea tarde en confirmarlo (10 min después de la hora de
// llegada, como en la app del conductor) y «Recogido» cuando el conductor pulsa «🙋 Cliente recogido»
// (la página se actualiza sola, sin recargar). Uso: node tests/e2e/recogido.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device, restLinks } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const madrid = (ms, o) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid', ...o });
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';
const STATE = {
  mov: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {},
  srv: [{ id: 's1', f: madrid(NOW, { year: 'numeric', month: '2-digit', day: '2-digit' }), h: madrid(NOW, { hour: '2-digit', minute: '2-digit' }), cl: 'Viajes Costa', o: 'Aeropuerto T3', d: 'Marbella', i: 95, p: 'pendiente', pa: 'MR JOHN SMITH', vu: 'FR2446', tl: '+44 7700 900123' }],
  cfg: { nom: 'Alejandro', punto: 'Llegadas, restaurante La Manon', coche: 'Dacia Jogger', mat: '1403MPT', tel: '+34 600 11 22 33', ml: 'en', legal: { v: 1, at: '2026-11-20' } },
};
// La aerolínea aún dice «en el aire», pero la hora de llegada (revisada) fue hace 15 minutos
const FLIGHT = { found: true, number: 'FR2446', status: 'EnRoute', airline: 'Ryanair', arr: { sched: iso(NOW - 28 * 6e4), revised: iso(NOW - 15 * 6e4), terminal: '3' } };

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const store = createFirestore();
    const A = await device(browser, app, store, { local: STATE, name: 'A' });
    const page = A.page;
    await page.waitForTimeout(2500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    await page.evaluate(() => document.querySelector('[data-v="pa"]').click());
    await page.waitForTimeout(500);
    const visible = async (sel) => { for (const b of await page.$$(sel)) if (await b.isVisible()) return b; return null; };

    // El conductor hace el enlace
    await (await visible('[data-lnk="s1"]')).click();
    await page.waitForFunction(() => !document.querySelector('#lksend').classList.contains('wait'), null, { timeout: 8000 });
    const url = (await page.getAttribute('#lkview', 'href')).replace('?vista=1', '');
    const id = url.split('#')[1];
    for (const b of await page.$$('.bsheet [data-close]')) if (await b.isVisible()) await b.click();
    await page.waitForTimeout(300);
    const rc = await visible('[data-rc="s1"]');
    ok('1 · en el transfer de hoy sale el botón «🙋 Cliente recogido»', rc && /Cliente recogido/.test(await rc.textContent()));

    // El cliente lo abre
    const cctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'Europe/London' });
    await cctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: "export const FIREBASE_CONFIG={apiKey:'prueba',projectId:'prueba'};export const FIREBASE_SDK='';export const FLIGHT_API='https://rutivo-vuelos.pokeboostmlg.workers.dev';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';" });
      if (u.hostname === 'firestore.googleapis.com') return restLinks(store)(r);
      if (u.hostname === 'rutivo-vuelos.pokeboostmlg.workers.dev') return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FLIGHT) });
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const c = await cctx.newPage();
    const cerrs = [];
    c.on('pageerror', (e) => cerrs.push(e.message));
    await c.clock.install();
    await c.goto(url);
    await c.waitForTimeout(1500);
    let text = await c.evaluate(() => document.body.innerText);
    const steps = () => c.$$eval('.steps > div', (d) => d.map((x) => x.className === 'on'));
    ok('2 · la aerolínea aún no lo confirma, pero pasaron 15 min de la llegada: la página dice «aterrizado»', /Your flight has landed/i.test(text) && /Landed around/.test(text), text.replace(/\s+/g, ' ').slice(0, 200));
    ok('3 · barra: Booked, In the air y Landed encendidos; Picked up aún no', JSON.stringify(await steps()) === '[true,true,true,false]', JSON.stringify(await steps()));

    // El conductor lo recoge
    await rc.click();
    await page.waitForTimeout(1200);
    const doc = store.db.get('enlaces/' + id);
    ok('4 · al pulsarlo, el enlace en la nube queda «recogido» (y el resto igual)', doc && doc.st === 'recogido' && /Dacia Jogger/.test(doc.d), doc && doc.st);
    const after = await visible('[data-rc="s1"]');
    ok('5 · y el botón pasa a «✅ Recogido hh:mm · deshacer»', after && /✅ Recogido \d\d:\d\d · deshacer/.test(await after.textContent()), after && await after.textContent());
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).srv[0].rc);
    ok('6 · queda guardado en el servicio (la hora de recogida)', typeof saved === 'number' && Math.abs(saved - Date.now()) < 60e3);

    // La página del cliente cambia sola (se vuelve a leer cada 3 minutos)
    await c.clock.runFor(3 * 60e3 + 1000);
    await c.waitForTimeout(800);
    text = await c.evaluate(() => document.body.innerText);
    ok('7 · sin recargar, la página del cliente pasa a «You\'re on your way»', /You're on your way/i.test(text) && /picked you up/.test(text), text.replace(/\s+/g, ' ').slice(0, 160));
    ok('8 · con los 4 pasos encendidos (Picked up)', JSON.stringify(await steps()) === '[true,true,true,true]', JSON.stringify(await steps()));

    // Deshacer (por si se pulsó sin querer)
    await after.click();
    await page.waitForTimeout(1200);
    ok('9 · «deshacer» lo quita del enlace', !('st' in store.db.get('enlaces/' + id)), JSON.stringify(store.db.get('enlaces/' + id).st));
    await c.clock.runFor(3 * 60e3 + 1000);
    await c.waitForTimeout(800);
    ok('10 · y la página del cliente vuelve a «aterrizado»', /Your flight has landed/i.test(await c.evaluate(() => document.body.innerText)));
    ok('11 · sin errores (app y página del cliente)', !cerrs.length && !page.errors.length, cerrs.concat(page.errors).join(' | '));
    await cctx.close();
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
