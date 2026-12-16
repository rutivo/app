// Rutivo Garage: el conductor elige su coche (taxi o VTC) o sube su foto, pone la matrícula y
// lo ve de fondo en el Inicio con «En servicio / Fuera de servicio». Sin coche elegido todo sigue
// como antes, y no se toca el dinero. Uso: node tests/e2e/garaje.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [{ id: 'i1', f: '2026-12-01', t: 'in', p: 'efectivo', i: 50, c: 'Taxímetro' }], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {},
  cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' }, coche: 'Seat Toledo gris', mat: '9999 zzz' } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;export const AGENTS_ENABLED=false;";
// Una foto de 160×90 (PNG) para «Subir foto de mi coche»
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAKAAAABaCAIAAACwpMoFAAAA60lEQVR4nO3RAQkAIBDAwE9iEiMa2hQijIMLMNisfQib7wU8ZXCcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcdwGkpIxvbhhrfgAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    const imgs = [];
    page.on('request', (r) => { if (r.url().includes('/img/garage/')) imgs.push(new URL(r.url()).pathname); });
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
    }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')));
    const money = JSON.stringify((await data()).mov);

    // 1. Sin coche: el Inicio como antes, con un botón para elegirlo
    const before = await page.evaluate(() => ({ hero: !!document.querySelector('#fxst .gr-hero'), st: !!document.querySelector('#fxst .fx-st'), btn: !!document.querySelector('#fxst [data-garaje]') }));
    ok('1 · sin coche elegido el Inicio se ve como siempre (y ofrece «Elige tu coche»)', !before.hero && before.st && before.btn, JSON.stringify(before));
    const b0 = await page.evaluate(() => ({ head: (document.querySelector('#brand .rv-head') || {}).textContent || '', user: !!document.querySelector('#brand .rv-user svg') }));
    ok('1b · arriba sale la marca Rutivo y, sin coche, el logo del conductor debajo como siempre', /Rutivo/.test(b0.head) && /Tu trabajo, en control/.test(b0.head) && b0.user, JSON.stringify(b0));
    ok('2 · no se descarga ninguna foto del Garage hasta abrirlo', imgs.length === 0, imgs.join(','));

    // 2. Abrir desde Más → Rutivo Garage
    await page.click('.tabs [data-v="mas"]');
    await page.click('.mas-list [data-garaje]');
    await page.waitForSelector('#garaje .gr-car');
    const g = await page.evaluate(() => ({ title: document.querySelector('#garaje .gr-head').textContent, taxis: document.querySelectorAll('#garaje [data-grcar]').length, up: !!document.querySelector('#garaje [data-grup]'), lazy: [...document.querySelectorAll('#garaje [data-grcar] img')].every((i) => i.loading === 'lazy' && i.src.includes('/min/')) }));
    ok('3 · Rutivo Garage se abre desde Más, con 12 taxis, «Subir foto» y miniaturas que cargan al verse', /RUTIVO GARAGE/.test(g.title) && g.taxis === 12 && g.up && g.lazy, JSON.stringify(g));
    await page.click('#garaje [data-grtab="vtc"]');
    const vtc = await page.$$eval('#garaje [data-grcar]', (e) => e.map((b) => b.dataset.grcar));
    ok('4 · la pestaña VTC enseña los 11 VTC (y ninguno de taxi)', vtc.length === 11 && vtc.every((id) => id.startsWith('vtc-')), vtc.join(','));

    // 3. Elegir el Mercedes Clase E VTC: el nombre que ya tenía no se pisa
    await page.click('#garaje [data-grcar="vtc-mercedes-clase-e"]');
    const nm = await page.inputValue('#grname');
    ok('5 · elegir un coche no borra el nombre que el conductor ya había escrito', nm === 'Seat Toledo gris', nm);
    await page.fill('#grname', '');
    await page.click('#garaje [data-grcar="vtc-bmw-serie-5"]');
    await page.click('#garaje [data-grcar="vtc-mercedes-clase-e"]');
    ok('6 · con el nombre vacío se rellena solo al elegir (y cambia si eliges otro)', (await page.inputValue('#grname')) === 'Mercedes-Benz Clase E negro', await page.inputValue('#grname'));
    await page.fill('#grmat', '1234 abc');
    await page.click('#garaje [data-grsave]');
    await page.waitForSelector('#garaje', { state: 'detached' });
    let d = await data();
    ok('7 · se guarda en el perfil: coche, nombre y matrícula (en mayúsculas)', d.cfg.veh && d.cfg.veh.id === 'vtc-mercedes-clase-e' && d.cfg.coche === 'Mercedes-Benz Clase E negro' && d.cfg.mat === '1234 ABC', JSON.stringify([d.cfg.veh, d.cfg.coche, d.cfg.mat]));

    // 3b. El enlace del cliente enseña la foto del coche
    const link = await page.evaluate(async () => { const m = await import('./js/enlace.js'); const st = JSON.parse(localStorage.getItem('cajaTransfer')); return 'cliente.html#' + m.encodeLink(m.linkData({ f: '2026-12-20', h: '10:00', o: 'Aeropuerto', d: 'Hotel', pa: 'John Smith' }, st.cfg, 'en')); });
    const cp = await ctx.newPage();
    await cp.goto(new URL(link, page.url()).href);
    await cp.waitForSelector('img.carph');
    await cp.waitForFunction(() => document.querySelector('img.carph').naturalWidth > 0, null, { timeout: 8000 }).catch(() => {});
    const cimg = await cp.evaluate(() => { const i = document.querySelector('img.carph'); return { src: i.getAttribute('src'), w: i.naturalWidth, txt: document.body.innerText.slice(0, 200) }; });
    ok('7b · el enlace del cliente enseña la foto del coche (con su nombre y matrícula)', cimg.src === 'img/garage/vtc-mercedes-clase-e.webp' && cimg.w > 0 && /1234 ABC/.test(cimg.txt), JSON.stringify(cimg));
    await cp.screenshot({ path: process.env.SHOT || '/tmp/cliente-coche.png' });
    await cp.close();

    // 4. El Inicio enseña la foto con el estado del día
    await page.click('.tabs [data-v="in"]');
    await page.waitForSelector('#fxst .gr-hero');
    const hero = await page.evaluate(() => {
      const h = document.querySelector('#fxst .gr-hero');
      return { vis: getComputedStyle(document.querySelector('#fxst')).display !== 'none', bg: getComputedStyle(h.querySelector('.gr-img')).backgroundImage, txt: h.textContent, st: h.querySelector('.gr-st').className, old: !!document.querySelector('#fxst .fx-st') };
    });
    ok('8 · el Inicio enseña la foto del coche, su nombre, VTC · matrícula y «Fuera de servicio»', hero.vis && /vtc-mercedes-clase-e\.webp/.test(hero.bg) && /Mercedes-Benz Clase E/.test(hero.txt) && /VTC · 1234 ABC/.test(hero.txt) && /Fuera de servicio/.test(hero.txt) && /off/.test(hero.st) && !hero.old, JSON.stringify(hero));
    const drv = await page.evaluate(() => ({ chip: (document.querySelector('#fxst .gr-drv') || {}).textContent || '', logo: !!document.querySelector('#fxst .gr-drv .gr-ava svg'), user: !!document.querySelector('#brand .rv-user'), head: !!document.querySelector('#brand .rv-head'), all: document.querySelector('#fxst .gr-hero').textContent }));
    ok('8b · con coche, el nombre del conductor y su logo van dentro de la foto (y arriba solo la marca Rutivo), sin botón «Cambiar»', /TAXI PRUEBA/.test(drv.chip) && drv.logo && !drv.user && drv.head && !/Cambiar/.test(drv.all), JSON.stringify(drv));
    const theme = await page.evaluate(() => { document.documentElement.removeAttribute('data-fx'); const v = getComputedStyle(document.querySelector('#fxst')).display; return v; });
    ok('9 · la foto del coche se ve también con los otros aspectos (no solo el futurista)', theme !== 'none', theme);

    // 5. Subir su propia foto
    await page.click('#fxst .gr-drv');
    await page.waitForSelector('#garaje .gr-car');
    ok('10 · al volver a abrirlo está marcado su coche y en su pestaña (VTC)', await page.evaluate(() => !!document.querySelector('#garaje [data-grcar="vtc-mercedes-clase-e"].on') && document.querySelector('#garaje [data-grtab="vtc"]').classList.contains('on')));
    await page.setInputFiles('#grfile', { name: 'coche.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#garaje .gr-up.on img');
    await page.fill('#grname', 'Mi Toyota');
    await page.click('#garaje [data-grsave]');
    await page.waitForSelector('#fxst .gr-hero');
    d = await data();
    const own = await page.evaluate(() => ({ ls: (localStorage.getItem('garajeFoto') || '').slice(0, 15), bg: getComputedStyle(document.querySelector('#fxst .gr-img')).backgroundImage.slice(0, 20), txt: document.querySelector('#fxst .gr-hero').textContent }));
    ok('11 · su propia foto se guarda en el móvil (no en la nube) y sale en el Inicio', d.cfg.veh.id === 'propia' && !JSON.stringify(d.cfg).includes('data:image') && /^data:image/.test(own.ls) && /data:image/.test(own.bg) && /Mi Toyota/.test(own.txt), JSON.stringify(own));

    // 6. Quitarlo: vuelve el Inicio de siempre
    await page.click('#fxst [data-garaje]');
    await page.click('#garaje [data-groff]');
    await page.waitForSelector('#fxst .fx-st', { state: 'attached' });
    d = await data();
    ok('12 · «Quitar la foto del Inicio» vuelve a como estaba, sin borrar nombre ni matrícula', !d.cfg.veh && d.cfg.coche === 'Mi Toyota' && d.cfg.mat === '1234 ABC' && !(await page.$('#fxst .gr-hero')));
    ok('13 · el dinero apuntado no cambia', JSON.stringify(d.mov) === money);
    ok('14 · sin errores de JavaScript', errs.length === 0, errs.join(' | '));
    await ctx.close();
  } finally {
    await browser.close();
    if (app.close) app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
