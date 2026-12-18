// Rutivo Radar · sincronización y aislamiento: lo aprendido por el Analista viaja
// con la cuenta (otro móvil de la misma cuenta lo ve) y nunca aparece en otra
// cuenta. Navegador real + Firestore simulado. Uso: node tests/e2e/radar-sync.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const local = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));
const sync = (page) => page.evaluate(async () => (await import('/js/cloud.js')).flush());
const day = (k) => new Date(Date.now() - k * 864e5).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);

// 60 días con lavados disparados al final → el Analista de gastos propone revisarlos
function data() {
  const mov = [];
  for (let k = 0; k < 60; k++) mov.push({ id: 'i' + k, f: day(k), t: 'in', p: 'efectivo', i: 120, c: 'Taxímetro' });
  for (let k = 0; k < 60; k += 20) mov.push({ id: 'b' + k, f: day(k + 40), t: 'out', p: 'tarjeta', i: 10, c: 'Lavado' });
  for (let k = 0; k < 4; k++) mov.push({ id: 'l' + k, f: day(k * 5), t: 'out', p: 'tarjeta', i: 30, c: 'Lavado completo' });
  return { mov, srv: [], gas: [], huc: [], prv: [], jor: [], cli: {}, fac: [], cfg: { nom: 'Antonio', iva: 10, legal: { v: 1, at: '2026-11-20' } }, ts: 1000 };
}

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const store = createFirestore();
    const A = await device(browser, app, store, { uid: 'u1', local: data(), name: 'A' });
    await wait(3000);
    const B = await device(browser, app, store, { uid: 'u1', local: null, owner: false, name: 'B' });
    await wait(3000);
    const C = await device(browser, app, store, { uid: 'u2', local: null, owner: false, name: 'C' });
    await wait(3000);

    // En A: Panel → Radar → Analista → «Lo aplico» en el primer consejo que lo permita
    for (const b of await A.page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    await A.page.click('#enj .enj-rec'); // (los «Próximos trenes» no abren nada)
    await A.page.click('[data-entab="analisis"]');
    await A.page.click('[data-rdsec="ana"]');
    await A.page.waitForSelector('[data-rdrec="aplico"]', { timeout: 10000 });
    const id = await A.page.$eval('[data-rdrec="aplico"]', (b) => b.dataset.id);
    await A.page.click('[data-rdrec="aplico"]');
    await wait(1500);
    await sync(A.page); await wait(1500); await sync(B.page); await sync(C.page); await wait(1500);

    const la = (await local(A.page)).cfg.radar;
    const lb = (await local(B.page)).cfg.radar;
    const lc = (await local(C.page) || { cfg: {} }).cfg.radar;
    ok('1 · A guarda lo aprendido en su cuenta', !!(la && la.r[id] && la.r[id].st === 'aplico'), id);
    ok('2 · B (mismo usuario, otro móvil) lo recibe', !!(lb && lb.r[id] && lb.r[id].st === 'aplico'));
    ok('3 · C (otro usuario) no ve nada de A', !lc || !lc.r || !lc.r[id]);
    const canon = (o) => JSON.stringify(Object.keys(o).sort().reduce((r, k) => ((r[k] = o[k]), r), {}));
    const norm = (l) => [...l].map(canon).sort().join('\n');
    const ma = (await local(A.page)).mov;
    const mb = (await local(B.page)).mov;
    ok('4 · los movimientos son los mismos en A y B, y los de siempre', norm(ma) === norm(mb) && norm(ma) === norm(data().mov), ma.length + '/' + mb.length + (norm(ma) === norm(mb) ? '' : ' · A≠B: ' + norm(ma).split('\n').filter((x) => !norm(mb).split('\n').includes(x)).slice(0, 2).join(' ')) + (norm(ma) === norm(data().mov) ? '' : ' · A≠original: ' + norm(ma).split('\n').filter((x) => !norm(data().mov).split('\n').includes(x)).slice(0, 2).join(' ')));
    const errs = [...A.page.errors, ...B.page.errors, ...C.page.errors];
    ok('5 · sin errores en las páginas', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.close && app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
