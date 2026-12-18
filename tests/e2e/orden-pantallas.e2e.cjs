// Orden de pantallas: con el equipo de agentes ESCONDIDO (js/config.js → AGENTS_ENABLED = false) el Inicio
// enseña una sola recomendación sin robots ni animaciones, «Ver análisis» lleva a la pestaña Análisis
// (donde están Zonas, gráficas y Radar), el detalle sigue a mano (sin perder el interruptor del análisis
// automático, la actividad ni las incidencias) y Ruti sigue respondiendo. Con true todo vuelve a ser como antes.
// Uso: node tests/e2e/orden-pantallas.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const madrid = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
const now = Date.now();
const STATE = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' }, objDia: 150 } };
for (let k = 1; k <= 30; k++) {
  const f = madrid(now - k * 864e5);
  STATE.mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: 160, c: 'Taxímetro' }, { id: 'o' + k, f, t: 'out', p: 'tarjeta', i: 20, c: 'Gasolina' });
}
const BASE = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

async function open(browser, app, agents) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
  const body = BASE + 'export const AGENTS_ENABLED=' + agents + ';';
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((st) => {
    for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
    if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
    if (self.speechSynthesis) self.speechSynthesis.speak = () => {};
  }, STATE);
  await page.goto(app.url);
  await page.waitForTimeout(1500);
  for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
  return { ctx, page, errs };
}

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    // ---------- Agentes escondidos ----------
    const { ctx, page, errs } = await open(browser, app, false);
    const money = () => page.evaluate(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); return JSON.stringify([d.mov, d.srv, d.gas, d.fac]); });
    const before = await money();
    await page.waitForSelector('#enj .enj-rec');
    await page.waitForFunction(() => !/Analizando/.test(document.querySelector('#enj .enj-rec').textContent), null, { timeout: 8000 }).catch(() => {});
    const home = await page.evaluate(() => ({
      recs: document.querySelectorAll('#v-in .enj-rec').length,
      robots: document.querySelectorAll('#v-in .en-g, #v-in .en-n').length,
      face: !!document.querySelector('#v-in .enj-face'),
      ring: document.querySelectorAll('#v-in .cp-ring').length,
      line: !!document.querySelector('#v-in .enj-line'),
      calm: document.querySelector('#enj').classList.contains('calm'),
      anim: getComputedStyle(document.querySelector('#enj'), '::after').animationName,
      talk: (document.querySelector('#enj .enj-talk') || {}).textContent || '',
      kpi: document.querySelectorAll('#enj .enj-kpi span').length,
    }));
    ok('1 · Inicio: una sola recomendación, sin robots ni estados de agentes; Ruti (cara y anillo) sí se ve', home.recs === 1 && home.robots === 0 && home.face && home.ring === 1 && !home.line, JSON.stringify(home));
    ok('2 · Inicio: tarjeta quieta (sin barrido de luz) y se mantienen semana y €/hora', home.calm && home.anim === 'none' && home.kpi === 2, JSON.stringify(home));
    ok('3 · Inicio: botón sencillo para hablar con Ruti', /Hablar con Ruti/.test(home.talk), home.talk);

    await page.click('#enj [data-enjgo="an"]');
    await page.waitForTimeout(400);
    const an = await page.evaluate(() => ({
      on: document.querySelector('#v-an').classList.contains('on'),
      zonas: !!document.querySelector('#v-an [data-ango="zonas"]:not([hidden])'),
      agentsBtn: document.querySelector('#v-an [data-ango="equipo"]').hidden,
      graf: !!document.querySelector('#v-an #graf'),
      radar: !!document.querySelector('#v-an #anradar #radar'),
      ops: !!document.querySelector('#enjops'),
    }));
    ok('4 · «Ver análisis» lleva a la pestaña Análisis: Zonas, gráficas y Radar; sin botón de agentes', an.on && an.zonas && an.agentsBtn && an.graf && an.radar && !an.ops, JSON.stringify(an));

    await page.click('#v-an [data-ango="zonas"]');
    await page.waitForSelector('#enjops .zn');
    const ops = await page.evaluate(() => ({
      graph: !!document.querySelector('#enjops .en-graph'),
      tabs: [...document.querySelectorAll('#enjops .en-tabs [data-entab]')].map((b) => b.textContent),
    }));
    ok('5 · Zonas se abre sin el dibujo de los robots; pestañas Zonas, Detalle y Comandos', !ops.graph && ops.tabs.join() === 'Zonas,Detalle,Comandos', JSON.stringify(ops));

    await page.click('#enjops [data-entab="equipo"]');
    await page.waitForSelector('#enjops #enauto');
    const det = await page.evaluate(() => ({ auto: !!document.querySelector('#enjops #enauto'), sums: [...document.querySelectorAll('#enjops .en-body details summary')].map((s) => s.textContent) }));
    ok('6 · Detalle conserva el análisis automático, la actividad y las incidencias', det.auto && det.sums.join() === 'Actividad,Incidencias', JSON.stringify(det));

    await page.click('#enjops [data-entab="analisis"]');
    await page.waitForTimeout(400);
    const back = await page.evaluate(() => ({ ops: !!document.querySelector('#enjops'), on: document.querySelector('#v-an').classList.contains('on'), radar: !!document.querySelector('#anradar #radar') }));
    ok('7 · «Ver todos los consejos» lleva al Radar de la pestaña Análisis (sin duplicarlo)', !back.ops && back.on && back.radar, JSON.stringify(back));

    await page.click('.tabs [data-v="in"]');
    await page.click('#enj .enj-talk');
    await page.waitForSelector('.siri');
    ok('8 · Ruti sigue abriéndose desde el Inicio', !!(await page.$('.siri')));

    ok('9 · ningún dato de la Caja cambia', (await money()) === before);
    ok('10 · sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    await ctx.close();

    // ---------- Agentes a la vista: todo como antes ----------
    const v = await open(browser, app, true);
    await v.page.waitForSelector('#enj .enj-face .cp-face');
    const old = await v.page.evaluate(() => ({ ring: document.querySelectorAll('#enj .cp-ring i').length, btn: !document.querySelector('#v-an [data-ango="equipo"]').hidden }));
    await v.page.click('#enj .enj-h');
    await v.page.waitForSelector('#enjops .en-graph');
    const robots = await v.page.$$eval('#enjops .en-graph .en-n', (e) => e.length);
    const tabs = await v.page.$$eval('#enjops .en-tabs [data-entab]', (e) => e.length);
    ok('11 · con AGENTS_ENABLED = true vuelven Ruti con su anillo, los 8 robots y las 6 pestañas', old.ring === 8 && old.btn && robots === 8 && tabs === 6, JSON.stringify({ ...old, robots, tabs }));
    ok('12 · sin errores de JavaScript (agentes a la vista)', v.errs.length === 0, v.errs.join(' | '));
    await v.ctx.close();
  } finally {
    await browser.close();
    if (app.close) app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
