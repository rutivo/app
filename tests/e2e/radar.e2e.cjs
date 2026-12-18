// Rutivo Radar (Panel → Radar): las tres pantallas con datos realistas de 4 meses,
// cifras iguales a las de la Caja, datos reales intactos (simulador y analista),
// aprendizaje guardado en la cuenta, móvil sin desbordes, sin conexión y capturas.
// Uso: node tests/e2e/radar.e2e.cjs [carpeta-capturas]
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const SHOTS = process.argv[2] || '';
const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const madrid = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });

// Datos de 4 meses, deterministas (sin Math.random)
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const now = Date.now();
const STATE = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'Alejandro', legal: { v: 1, at: '2026-11-01' } } };
const PROV = ['Hotel Riu', 'Viajes Costa', 'SunTours'];
const ST = ['Repsol Centro', 'Ballenoil Polígono'];
let km = 120000;
for (let k = 120; k >= 0; k--) {
  const f = madrid(now - k * 864e5);
  const wd = new Date(f + 'T12:00:00').getDay(); // 0 domingo
  if (wd === 0 && k % 2) continue; // algunos domingos libres
  const boost = wd === 5 || wd === 6 ? 1.35 : wd === 1 ? 0.7 : 1;
  const n = 4 + Math.floor(rnd() * 5);
  for (let i = 0; i < n; i++) STATE.mov.push({ id: 'i' + k + '_' + i, f, t: 'in', p: rnd() > 0.5 ? 'efectivo' : 'tarjeta', i: Math.round((14 + rnd() * 22) * boost * 100) / 100, c: 'Taxímetro' });
  if (k % 3 === 0) {
    const s = { id: 's' + k, f, h: ['06:30', '10:15', '16:40', '21:10'][k % 4], cl: PROV[k % 3], o: 'Aeropuerto', d: ['Marbella', 'Torremolinos', 'Ronda'][k % 3], i: [65, 40, 120][k % 3], p: k < 5 ? 'pendiente' : 'efectivo', pa: 'Cliente ' + k };
    if (s.p !== 'pendiente') { s.mid = 'm' + k; STATE.mov.push({ id: s.mid, f, t: 'in', p: 'efectivo', i: s.i, c: 'Transfer: ' + s.cl }); }
    STATE.srv.push(s);
  }
  if (k % 3 === 1) {
    const st = ST[k % 2];
    const l = 30 + Math.round(rnd() * 15);
    const ppl = st.startsWith('Repsol') ? 1.62 : 1.49;
    const g = { id: 'g' + k, mid: 'gm' + k, f, i: Math.round(l * ppl * 100) / 100, l, p: 'tarjeta', s: st };
    STATE.gas.push(g);
    STATE.mov.push({ id: g.mid, f, t: 'out', p: 'tarjeta', i: g.i, c: 'Gasolina: ' + st });
  }
  if (k % 17 === 0) STATE.mov.push({ id: 'x' + k, f, t: 'out', p: 'tarjeta', i: 12, c: 'Lavado' });
  if (k === 40) STATE.mov.push({ id: 'taller', f, t: 'out', p: 'tarjeta', i: 180, c: 'Taller: revisión y aceite' });
  if (k < 25 && k % 6 === 0) STATE.mov.push({ id: 'lv' + k, f, t: 'out', p: 'tarjeta', i: 18, c: 'Lavado completo' });
  const dkm = 180 + Math.round(rnd() * 90);
  STATE.jor.push({ id: 'j' + k, f, ki: km, kf: km + dkm, hi: '07:00', hf: wd === 6 ? '17:30' : '16:00' });
  km += dkm + 5;
}
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";
const DATA_KEYS = ['mov', 'srv', 'gas', 'jor', 'fac'];

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, locale: 'es-ES', timezoneId: 'Europe/Madrid', colorScheme: 'light' });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((st) => { for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v); if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st)); }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    const closeDialogs = async () => { for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click(); };
    await closeDialogs();
    const stored = () => page.evaluate((keys) => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); return JSON.stringify(keys.map((k) => d[k])); }, DATA_KEYS);
    const before = await stored();

    // 1 · Panel: por defecto, los servicios como siempre; el Radar a un toque
    await page.evaluate(() => document.querySelector('[data-v=\"pa\"]').click());
    await closeDialogs();
    ok('1 · el Panel es solo de servicios (sin botón Radar)', await page.isVisible('#panel') && !(await page.$('[data-pav]')) && (await page.textContent('#v-pa h1')) === 'Panel Transfer');
    // El Radar vive ahora en el enjambre: Caja → mini-enjambre → pestaña Análisis
    await page.click('.tabs button[data-v="in"]');
    await page.click('#enj .enj-rec'); // (los «Próximos trenes» no abren nada)
    await page.click('[data-entab="analisis"]');
    await page.waitForSelector('.rd-kpis');
    ok('2 · Enjambre → Análisis: el Radar completo (cuatro apartados con Mi mejor jornada, y cuatro periodos)', /Tu análisis/.test(await page.textContent('#radar')) && !/enjambre/i.test(await page.textContent('#radar .rd-top')) && (await page.$$('[data-rdsec]')).length === 4 && (await page.$$('[data-rdrange]')).length === 4);
    await page.click('[data-rdsec="mejor"]');
    const mj = await page.textContent('#radar .rd-body');
    ok('2b · Mi mejor jornada: facturación, gastos y beneficio separados, mejores días y evolución', /Facturación/.test(mj) && /Gastos/.test(mj) && /Beneficio/.test(mj) && /Tus mejores días/.test(mj) && /Evolución del beneficio/.test(mj) && /mejor: (sábado|viernes)/.test(mj), mj.slice(0, 160));
    await page.click('[data-rdsec="rent"]');
    await page.waitForSelector('.rd-kpis');

    // 3 · Cifras = las de la Caja (30 días), sin contar dos veces gasolina ni servicios
    const expected = await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('cajaTransfer'));
      const t = new Date(); const iso = (x) => x.toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
      const to = iso(t); const from = iso(new Date(t.getTime() - 29 * 864e5));
      let inc = 0; let out = 0;
      for (const m of d.mov) if (m.f >= from && m.f <= to) { if (m.t === 'in') inc += m.i; else out += m.i; }
      return Math.round((inc - out) * 100) / 100;
    });
    const shown = await page.textContent('.rd-kpi.big b');
    const val = Number(shown.replace(/[^\d,-]/g, '').replace(',', '.'));
    ok('3 · beneficio neto de 30 días = ingresos − gastos de la Caja', Math.abs(val - expected) < 1, shown + ' vs ' + expected);
    if (SHOTS) { await page.waitForTimeout(1200); await page.screenshot({ path: SHOTS + '/radar-1-rentabilidad.png', fullPage: true }); }

    // 4 · Periodos: 7 días, 3 meses y 12 meses cambian la gráfica
    const cols = async (id) => { await page.click('[data-rdrange="' + id + '"]'); await page.waitForTimeout(150); return (await page.$$('.rd-col')).length; };
    const c7 = await cols('7d'); const c3 = await cols('3m'); const c12 = await cols('12m'); await cols('30d');
    ok('4 · gráfica por periodo (7 días · 3 meses · 12 meses)', c7 === 7 && c3 >= 13 && c3 <= 14 && c12 === 12, [c7, c3, c12].join('/'));
    await page.click('.rd-col:nth-child(3)');
    ok('5 · tocar una barra enseña sus cifras', /Ingresos .*Gastos .*Beneficio/.test(await page.textContent('.rd-tip')));
    ok('6 · previsión del mes con su confianza', /confianza/.test(await page.textContent('.rd-fc')));

    // 7 · Analista
    await page.click('[data-rdsec="ana"]');
    await page.waitForSelector('.rd-rec');
    const recs = await page.$$eval('.rd-rec', (els) => els.map((e) => e.innerText));
    ok('7 · el analista da consejos con lo detectado, la acción y la confianza', recs.length >= 2 && recs.every((t) => /Qué he detectado/.test(t) && /Qué te recomiendo/.test(t) && /confianza/.test(t)), recs.length + ' consejos');
    ok('8 · ningún consejo propone tocar precios o tarifas', recs.every((t) => !/sub(e|ir) (el|los|tus) precio|cambia(r)? (la|las) tarifa/i.test(t)));
    ok('9 · ve la gasolinera más barata con tus tickets', recs.some((t) => /Ballenoil/.test(t)));
    if (SHOTS) await page.screenshot({ path: SHOTS + '/radar-2-analista.png', fullPage: true });
    const applyBtn = await page.$('[data-rdrec="aplico"]');
    await applyBtn.click();
    await page.waitForTimeout(300);
    const learn = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg.radar);
    ok('10 · «Lo aplico» se guarda en la cuenta (aprendizaje)', learn && Object.values(learn.r).some((x) => x.st === 'aplico' && x.b !== undefined));
    ok('11 · y los datos de Caja, Transfer, Gasolina, Jornada y Facturas no cambian', (await stored()) === before);

    // 12 · Simulador
    await page.click('[data-rdsec="sim"]');
    await page.waitForSelector('[data-rdsim="fuelPct"]');
    const setRange = (k, v) => page.$eval('[data-rdsim="' + k + '"]', (el, val) => { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    await setRange('fuelPct', 10);
    await setRange('kmPct', 10);
    await setRange('hoursWeek', 2);
    await page.waitForTimeout(200);
    const sim = await page.textContent('#rdsimout');
    ok('12 · el escenario muestra diferencia mensual, anual e hipótesis', /\+[\d.,]+\s?€\/mes/.test(sim) && /al año/.test(sim) && /Hipótesis usadas/.test(sim) && /taxímetro no cambian/.test(sim));
    if (SHOTS) await page.screenshot({ path: SHOTS + '/radar-3-simulador.png', fullPage: true });
    ok('13 · simular no toca ningún dato real', (await stored()) === before);

    // 14 · Móvil: nada se sale de la pantalla (390 y 360 px)
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const o390 = await overflow();
    await page.setViewportSize({ width: 360, height: 740 });
    await page.click('[data-rdsec="rent"]');
    const o360 = await overflow();
    ok('14 · sin desbordes en 390 y 360 px', o390 <= 0 && o360 <= 0, o390 + '/' + o360);

    // 15 · Sin conexión: el Radar sigue funcionando (todo es local + service worker).
    // Contexto aparte sin sustituir config.js (como arranque.e2e): si se sustituye, el service worker no se instala.
    const off = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    await off.route('**/*', (r) => (new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort()));
    const op = await off.newPage();
    await op.addInitScript((st) => { if (location.protocol === 'about:' || localStorage.getItem('cajaTransfer')) return; for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0'], ['cajaTransfer', JSON.stringify(st)]]) localStorage.setItem(k, v); }, STATE);
    await op.goto(app.url);
    const swOk = await op.evaluate(async () => {
      for (let i = 0; i < 60; i++) {
        const r = await navigator.serviceWorker.getRegistration();
        if (r && r.active && r.active.state === 'activated' && (await caches.keys()).length) return true;
        await new Promise((ok) => setTimeout(ok, 500));
      }
      return false;
    });
    const cached = swOk ? await op.evaluate(async () => {
      const names = await caches.keys();
      const urls = [];
      for (const n of names) for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname);
      return ['/js/radar.js', '/js/radarAnalista.js', '/js/radarSim.js', '/js/views/radar.js'].filter((f) => urls.some((u) => u.endsWith(f))).length;
    }) : 0;
    ok('15 · el service worker guarda el Radar para usarlo sin conexión', swOk && cached === 4, cached + '/4 archivos en caché');
    await off.close();
    // Con la app abierta y SIN red: el Radar entero funciona y no pide nada a internet
    await ctx.setOffline(true);
    const reqs = [];
    const onReq = (r) => reqs.push(r.url());
    page.on('request', onReq);
    await page.click('[data-rdsec="ana"]'); await page.waitForSelector('.rd-rec');
    await page.click('[data-rdsec="sim"]'); await page.waitForSelector('#rdsimout');
    await page.click('[data-rdsec="rent"]'); await page.click('[data-rdrange="12m"]');
    const offlineOk = (await page.$$('.rd-col')).length === 12;
    page.off('request', onReq);
    await ctx.setOffline(false);
    ok('15b · sin conexión, las tres pantallas funcionan sin pedir nada a internet', offlineOk && reqs.length === 0, reqs.length + ' peticiones');

    // 16 · Volver a Servicios deja el Panel como estaba
    await page.click('#enjops [data-close]');
    ok('16 · cerrar el centro de operaciones (vuelve al Inicio, desde donde se abrió)', !(await page.$('#enjops')) && (await page.isVisible('#v-in')));
    ok('17 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.close && app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
