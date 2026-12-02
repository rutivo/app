// Seguridad del móvil (prueba de ataque autorizada): tras «Cerrar sesión», en el móvil NO puede quedar
// nada privado del conductor (ni en el almacenamiento, ni en IndexedDB, ni en las cachés), para que la
// siguiente persona que use ese móvil no vea nada. Datos «trampa» con palabras únicas que se buscan después.
// Uso: node tests/e2e/fortaleza.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const TRAMPAS = ['ZZSECRETO', 'Pasajerotrampa', 'NIFTRAMPA9', 'Calletrampa', '9876.54', 'ConceptoTrampa', 'NotaTrampa', 'RutiTrampa'];
const STATE = {
  mov: [{ id: 'm1', f: TODAY, t: 'in', p: 'efectivo', i: 9876.54, c: 'ConceptoTrampa' }],
  srv: [{ id: 's1', f: TODAY, h: '23:50', cl: 'ZZSECRETO', pa: 'Pasajerotrampa', o: 'Calletrampa 1', d: 'Aeropuerto', i: 95, p: 'pendiente', no: 'NotaTrampa' }],
  gas: [], huc: [], prv: [{ id: 'p1', nom: 'ZZSECRETO', nif: 'NIFTRAMPA9', dir: 'Calletrampa 2' }], jor: [], fac: [], cli: {},
  cfg: { nom: 'Antonio', nif: 'NIFTRAMPA9', iva: 10, legal: { v: 1, at: '2026-11-20' }, cp: { name: 'RutiTrampa' } },
};

/** Todo lo que guarda la web en el móvil, como texto: localStorage, sessionStorage, IndexedDB y cachés. */
const dump = (page) => page.evaluate(async () => {
  const out = { ls: {}, ss: {}, idb: {}, caches: {} };
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out.ls[k] = localStorage.getItem(k); }
  for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); out.ss[k] = sessionStorage.getItem(k); }
  for (const { name } of (await indexedDB.databases())) {
    const db = await new Promise((r, j) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); q.onerror = j; });
    for (const st of db.objectStoreNames) {
      const all = await new Promise((r) => { const tx = db.transaction(st, 'readonly'); const q = tx.objectStore(st).getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r([]); });
      out.idb[name + '/' + st] = JSON.stringify(all);
    }
    db.close();
  }
  for (const k of await caches.keys()) {
    const c = await caches.open(k);
    for (const req of await c.keys()) {
      const body = await (await c.match(req)).text().catch(() => '');
      if (!/\.(js|css|woff2|png|svg|wasm)$/.test(new URL(req.url).pathname)) out.caches[k + ' ' + req.url] = body.slice(0, 200000);
      else out.caches[k + ' ' + req.url] = ''; // archivos de la app: no llevan datos del conductor
    }
  }
  return out;
});
const leaks = (d) => { const txt = JSON.stringify(d); return TRAMPAS.filter((w) => txt.includes(w)); };

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const store = createFirestore();
    const A = await device(browser, app, store, { local: STATE, name: 'A' });
    const page = A.page;
    await A.ctx.addInitScript(() => { self.__salidaReal = true; });
    await page.reload();
    await page.waitForTimeout(3000);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    // Usa la app: asistente (con su memoria), pantallas con los datos
    await page.evaluate(async () => (await import('/js/views/asistente.js')).openAssistant(undefined, true));
    await page.waitForSelector('.siri');
    if (await page.locator('.siri-form').evaluate((el) => el.hidden)) await page.evaluate(() => document.querySelector('[data-skb]').click());
    await page.fill('.siri-form input', '¿Cuál es mi próximo servicio?');
    await page.press('.siri-form input', 'Enter');
    await page.waitForTimeout(1500);
    await page.evaluate(async () => (await import('/js/views/asistente.js')).closeAssistant());
    const before = await dump(page);
    ok('1 · con la sesión abierta, los datos están en el móvil (la prueba busca bien)', leaks(before).length >= 5, leaks(before).join(','));
    // Cerrar sesión (dos toques, como en el iPhone)
    await page.click('#acctbtn'); await page.waitForTimeout(600);
    await page.evaluate(() => document.querySelector('#alo').click()); await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelector('#alo').click());
    await page.waitForTimeout(7000);
    const after = await dump(page);
    const left = leaks(after);
    const where = Object.entries({ ...after.ls, ...after.ss, ...after.idb, ...after.caches }).filter(([, v]) => TRAMPAS.some((w) => String(v).includes(w))).map(([k]) => k);
    ok('2 · tras cerrar sesión NO queda ningún dato privado en el móvil', left.length === 0, left.join(',') + ' en ' + where.join(' | '));
    ok('3 · y no queda la sesión de Firebase guardada', !Object.keys(after.idb).some((k) => /firebaseLocalStorage/.test(k) && after.idb[k].length > 2) && !Object.keys(after.ls).some((k) => /^firebase:authUser/.test(k)), Object.keys(after.idb).join(','));
    ok('4 · la pantalla de entrar no enseña nada del anterior', !(await page.evaluate((t) => t.some((w) => document.body.innerText.includes(w)), TRAMPAS)));
    ok('5 · sin errores en la página', page.errors.length === 0, page.errors.join(' | ').slice(0, 160));
    await A.ctx.close();
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
