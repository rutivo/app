// «Oye Rutivo» y la memoria del móvil: en iPhone se usa solo el reconocedor ligero (con el
// grande el iPhone reiniciaba la app), y si cualquier móvil se reinicia mientras reconoce,
// al volver se pasa solo al ligero (o se desactiva «Oye Rutivo» si ni el ligero cabe).
// El reconocedor se simula: se comprueba QUÉ modelo pide la app. Uso: node tests/e2e/oido-memoria.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', legal: { v: 1, at: '2026-11-20' } } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const TRIAL_ENABLED=false;export const ASSISTANT_ENABLED=true;";
// Reconocedor falso: apunta cada modelo que se le pide
const WORKER = "self.onmessage = (e) => { const { id, type, model } = e.data; self.postMessage({ type: 'progress', model, loaded: 1, total: 1 }); setTimeout(() => self.postMessage({ id, text: type === 'load' ? '' : 'hola' }), 50); self.postMessage({ type: 'progress', pedido: type + ':' + model }); };";
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

async function open(browser, app, ua, pre = {}, net = null) {
  const ctx = await browser.newContext({ locale: 'es-ES', userAgent: ua, viewport: { width: 390, height: 844 } });
  if (net) await ctx.addInitScript((n) => Object.defineProperty(navigator, 'connection', { value: n, configurable: true }), net);
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
    if (u.pathname.endsWith('/js/oidoWorker.js')) return r.fulfill({ contentType: 'text/javascript', body: WORKER });
    return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
  });
  const page = await ctx.newPage();
  page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(([st, pre]) => {
    if (sessionStorage.getItem('__hecho')) return;
    sessionStorage.setItem('__hecho', '1');
    for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0'], ...Object.entries(pre)]) localStorage.setItem(k, v);
    localStorage.setItem('cajaTransfer', JSON.stringify(st));
  }, [STATE, pre]);
  await page.goto(app.url);
  await page.waitForTimeout(1000);
  return { ctx, page };
}
// Qué modelos pide la app al preparar el oído y reconocer una frase
const models = (page) => page.evaluate(async () => {
  const o = await import('/js/oido.js');
  const asked = [];
  await o.prepareEar((p) => { if (p && p.pedido) asked.push(p.pedido); }, 'small').catch(() => {});
  await o.transcribe(new Float32Array(16000)).catch(() => {});
  await o.prepareEar((p) => { if (p && p.pedido) asked.push(p.pedido); }, 'base').catch(() => {});
  return { asked, cmd: o.commandModel(), supported: o.earSupported() };
});

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  const errs = [];
  try {
    // 1 · iPhone: nunca el grande
    let { ctx, page } = await open(browser, app, IPHONE);
    let m = await models(page);
    ok('1 · iPhone: usa solo el reconocedor ligero (el grande reiniciaba la app)', m.cmd === 'base' && !m.asked.some((x) => /small/.test(x)), JSON.stringify(m));
    errs.push(...page.errors); await ctx.close();

    // 2 · Android normal: sigue usando el grande para entender las órdenes
    ({ ctx, page } = await open(browser, app, ANDROID));
    m = await models(page);
    ok('2 · Android: sigue usando el grande para las órdenes', m.cmd === 'small' && m.asked.some((x) => /small/.test(x)), JSON.stringify(m));
    // 3b · cerrar la app mientras reconoce no cuenta como reinicio
    await page.evaluate(() => { localStorage.setItem('oidoEnCurso_small', '1'); dispatchEvent(new Event('pagehide')); });
    ok('3b · cerrar la app (pagehide) borra la marca: no se toma como falta de memoria', await page.evaluate(() => localStorage.getItem('oidoEnCurso_small') === null));
    // 3 · se apunta mientras trabaja y se borra al terminar (si no, se tomaría como reinicio)
    const left = await page.evaluate(() => [localStorage.getItem('oidoEnCurso_small'), localStorage.getItem('oidoEnCurso_base')]);
    ok('3 · al terminar no queda ninguna marca de «trabajando»', left.every((x) => x === null), JSON.stringify(left));
    errs.push(...page.errors); await ctx.close();

    // 4 · Android que se reinició mientras el grande trabajaba: al volver, el ligero
    ({ ctx, page } = await open(browser, app, ANDROID, { oidoEnCurso_small: '1' }));
    m = await models(page);
    ok('4 · tras un reinicio con el grande, pasa solo al ligero', m.cmd === 'base' && !m.asked.some((x) => /small/.test(x)) && m.supported, JSON.stringify(m));
    await page.reload(); await page.waitForTimeout(800);
    m = await models(page);
    ok('5 · y lo recuerda al volver a abrir', m.cmd === 'base', JSON.stringify(m));
    errs.push(...page.errors); await ctx.close();

    // 6 · Se reinició incluso con el ligero: «Oye Rutivo» se desactiva y se explica
    ({ ctx, page } = await open(browser, app, IPHONE, { oidoEnCurso_base: '1' }));
    ok('6a · un solo reinicio con el ligero aún no lo desactiva', (await models(page)).supported === true);
    errs.push(...page.errors); await ctx.close();
    ({ ctx, page } = await open(browser, app, IPHONE, { oidoEnCurso_base: '1', oidoSinMemoria: '1' })); // segundo reinicio
    m = await models(page);
    ok('6 · si ni el ligero cabe, «Oye Rutivo» se desactiva en ese móvil (sin reinicios)', m.supported === false, JSON.stringify(m));
    await page.click('#asisbtn'); await page.waitForTimeout(800);
    const txt = await page.evaluate(() => document.body.innerText);
    ok('7 · al tocar el logo explica por qué y cómo usar el asistente', /memoria suficiente/.test(txt));
    errs.push(...page.errors); await ctx.close();
    // 9-11 · Android con datos móviles: el grande (~240 MB) no se descarga sin permiso
    ({ ctx, page } = await open(browser, app, ANDROID, {}, { type: 'cellular', saveData: false }));
    m = await models(page);
    ok('9 · con datos móviles NO descarga el grande: las órdenes usan el ligero mientras tanto', m.cmd === 'base' && !m.asked.some((x) => /small/.test(x)) && m.supported, JSON.stringify(m));
    errs.push(...page.errors); await ctx.close();
    ({ ctx, page } = await open(browser, app, ANDROID, { oidoGrandeConDatos: '1' }, { type: 'cellular', saveData: false }));
    m = await models(page);
    ok('10 · si el conductor lo permite, sí lo descarga con datos', m.cmd === 'small' && m.asked.some((x) => /small/.test(x)), JSON.stringify(m));
    errs.push(...page.errors); await ctx.close();
    ({ ctx, page } = await open(browser, app, ANDROID, { oidoListo_small: '1' }, { type: 'cellular', saveData: false }));
    m = await models(page);
    ok('11 · si ya estaba descargado en el móvil, lo usa aunque vaya con datos (no gasta datos)', m.cmd === 'small' && m.asked.some((x) => /small/.test(x)), JSON.stringify(m));
    errs.push(...page.errors); await ctx.close();
    ({ ctx, page } = await open(browser, app, ANDROID, {}, { type: 'wifi', saveData: false }));
    m = await models(page);
    ok('12 · con WiFi, el grande como siempre (y queda apuntado que ya está en el móvil)', m.cmd === 'small' && m.asked.some((x) => /small/.test(x)) && (await page.evaluate(() => localStorage.getItem('oidoListo_small'))) === '1', JSON.stringify(m));
    errs.push(...page.errors); await ctx.close();
    ok('8 · sin errores en las páginas', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.close && app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
