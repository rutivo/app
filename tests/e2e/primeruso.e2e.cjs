// Primer uso guiado: un conductor nuevo deja la app lista en 5 pasos (taxi/VTC, datos, coche, objetivo,
// listo). Quien ya usa la app no lo ve; se puede saltar y no vuelve a salir. Uso: node tests/e2e/primeruso.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";
const EMPTY = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { legal: { v: 1, at: '2026-12-01' } } };

async function open(browser, app, state) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript((st) => {
    for (const [k, v] of [['primerUsoPrueba', '1'], ['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
    if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
  }, state);
  await page.goto(app.url);
  await page.waitForTimeout(2200);
  return { ctx, page, errs };
}

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    // 1. Conductor nuevo: lo recorre entero
    const { ctx, page, errs } = await open(browser, app, EMPTY);
    ok('1 · un conductor nuevo ve el primer uso guiado (paso 1 de 5)', await page.isVisible('#primeruso') && /Bienvenido a Rutivo/.test(await page.textContent('#primeruso')));
    await page.click('[data-pukind="vtc"]');
    await page.click('[data-punext]');
    await page.click('[data-punext]');
    ok('2 · sin nombre no deja seguir', await page.isVisible('#punom'));
    await page.fill('#punom', 'VTC SOL');
    await page.fill('#pulic', 'VTC-77');
    await page.click('[data-punext]');
    const ids = await page.$$eval('[data-pucar]', (e) => e.map((b) => b.dataset.pucar));
    ok('3 · en «Elige tu coche» salen solo los VTC (porque eligió VTC)', ids.length === 11 && ids.every((i) => i.startsWith('vtc-')), ids.length + '');
    await page.fill('#pumat', '5555 kkk');
    await page.click('[data-pucar="vtc-audi-a6"]');
    await page.click('[data-punext]');
    await page.click('[data-pugoal="150"]');
    await page.click('[data-punext]');
    ok('4 · paso 5: «¡Todo listo!» con «Iniciar turno» y «Apuntar mi primer ingreso»', /Todo listo/.test(await page.textContent('#primeruso')) && !!(await page.$('[data-pugo="turno"]')) && !!(await page.$('[data-pugo="apuntar"]')));
    await page.click('[data-pugo=""]');
    await page.waitForSelector('#primeruso', { state: 'detached' });
    const d = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg);
    ok('5 · se guarda en tu perfil: nombre, licencia, coche, matrícula y objetivo', d.nom === 'VTC SOL' && d.lic === 'VTC-77' && d.veh.id === 'vtc-audi-a6' && d.veh.k === 'vtc' && d.mat === '5555 KKK' && d.objDia === 150 && /Audi A6/.test(d.coche), JSON.stringify(d));
    await page.waitForSelector('#fxst .gr-hero');
    ok('6 · al terminar, el Inicio ya enseña su coche y su nombre', /VTC SOL/.test(await page.textContent('#fxst .gr-hero')) && /Audi A6/.test(await page.textContent('#fxst .gr-hero')));
    await page.reload(); await page.waitForTimeout(2200);
    ok('7 · no vuelve a salir al abrir otra vez', !(await page.isVisible('#primeruso').catch(() => false)));
    ok('8 · sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    await ctx.close();

    // 2. Saltar: se cierra y no vuelve
    const s = await open(browser, app, EMPTY);
    await s.page.click('[data-puskip]');
    await s.page.waitForSelector('#primeruso', { state: 'detached' });
    await s.page.reload(); await s.page.waitForTimeout(2200);
    ok('9 · «Saltar» lo cierra y no vuelve a salir', !(await s.page.isVisible('#primeruso').catch(() => false)));
    await s.ctx.close();

    // 3. A medias: sigue donde lo dejó
    const m = await open(browser, app, EMPTY);
    await m.page.click('[data-punext]');
    await m.page.fill('#punom', 'TAXI LUNA');
    await m.page.click('[data-punext]');
    await m.page.reload(); await m.page.waitForTimeout(2200);
    ok('10 · si se cierra a medias, sigue en el mismo paso (Elige tu coche)', await m.page.isVisible('#primeruso') && !!(await m.page.$('[data-pucar]')));
    await m.ctx.close();

    // 4. Quien ya usa la app no lo ve
    const o = await open(browser, app, { ...EMPTY, cfg: { ...EMPTY.cfg, nom: 'TAXI MALAGA' } });
    ok('11 · quien ya tiene sus datos no lo ve nunca', !(await o.page.isVisible('#primeruso').catch(() => false)));
    await o.ctx.close();
  } finally {
    await browser.close();
    if (app.close) app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
