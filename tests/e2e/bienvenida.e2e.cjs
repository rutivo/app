// Portada de rutivo.es: quien entra por primera vez ve la presentación (bienvenida.html); «Empieza gratis»
// abre la app y ya no se vuelve a enseñar. Quien ya usa la app, la app instalada y los enlaces con datos
// (invitaciones, etc.) van directos a la app. Uso: node tests/e2e/bienvenida.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  const errs = [];
  const fresh = async (init) => {
    const ctx = await browser.newContext({ locale: 'es-ES', viewport: { width: 390, height: 844 } });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    await ctx.addInitScript((extra) => { localStorage.setItem('portadaPrueba', '1'); for (const [k, v] of extra) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, init || []);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused/.test(m.text())) errs.push(m.text()); });
    return { ctx, page };
  };
  try {
    // 1) Visitante nuevo
    let { ctx, page } = await fresh();
    await page.goto(app.url); await page.waitForTimeout(1200);
    ok('1 · visitante nuevo en rutivo.es → ve la presentación', /bienvenida\.html$/.test(page.url()) && /Todo en control/.test(await page.textContent('h1')), page.url());
    const imgs = await page.evaluate(async () => { const all = [...document.images]; for (const i of all) { i.loading = 'eager'; } await new Promise((r) => setTimeout(r, 800)); return all.filter((i) => !i.complete || !i.naturalWidth).map((i) => i.getAttribute('src')); });
    ok('2 · todas las imágenes de la presentación cargan', imgs.length === 0, imgs.join(', '));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    ok('3 · en móvil no hay desplazamiento lateral', wide);
    await page.click('.hero .cta a.btn'); await page.waitForTimeout(1500);
    ok('4 · «Empieza gratis» abre la app (sin ?empezar en la dirección)', !/bienvenida|empezar/.test(page.url()) && !!(await page.$('.tabs, #legal, .legal, body')), page.url());
    await page.goto(app.url); await page.waitForTimeout(1000);
    ok('5 · al volver a entrar ya va directo a la app', !/bienvenida/.test(page.url()), page.url());
    await ctx.close();

    // 2) Quien ya usa la app en ese móvil
    ({ ctx, page } = await fresh([['legalAcepta', '1']]));
    await page.goto(app.url); await page.waitForTimeout(1000);
    ok('6 · quien ya usa la app no ve la presentación', !/bienvenida/.test(page.url()), page.url());
    await ctx.close();

    // 3) Enlace con datos (p. ej. invitación al equipo): directo a la app, sin perder el enlace
    ({ ctx, page } = await fresh());
    const nav = []; page.on('framenavigated', (f) => { if (f === page.mainFrame()) nav.push(f.url()); });
    await page.goto(app.url + '#equipo=ABCDEFGHIJKLMNOPQRSTUVWX'); await page.waitForTimeout(1000);
    ok('7 · un enlace con datos (invitación) va directo a la app, sin pasar por la presentación', nav.length > 0 && !nav.some((u) => /bienvenida/.test(u)) && /#equipo=/.test(nav[0]), nav.join(' → '));
    await ctx.close();

    // 4) Aviso legal desde el pie
    ({ ctx, page } = await fresh());
    await page.goto(app.url + 'bienvenida.html'); await page.waitForTimeout(600);
    await page.click('footer a[href="legal.html"]'); await page.waitForTimeout(600);
    ok('8 · el pie lleva al aviso legal', /legal\.html$/.test(page.url()), page.url());
    await ctx.close();
    ok('9 · sin errores ni bloqueos de seguridad en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
