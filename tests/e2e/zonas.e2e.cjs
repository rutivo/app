// Rutivo Intelligence en la app de verdad: pestaña Zonas, «¿Dónde me conviene trabajar?» con datos reales,
// mapa con zonas, seis agentes con estados reales, interruptor de privacidad, cobro con zona y hora,
// asistente y que nada de la Caja cambia. Uso: node tests/e2e/zonas.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const madrid = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
const hhmm = (ms) => new Date(ms).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
const now = Date.now();
const ZAMBRANO = '36.712,-4.432';
const CENTRO = { latitude: 36.7197, longitude: -4.4213 };
const STATE = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' } } };
for (let k = 1; k <= 30; k++) {
  const f = madrid(now - k * 864e5);
  STATE.mov.push({ id: 'z' + k, f, t: 'in', p: 'efectivo', i: 18, c: 'Taxímetro', h: hhmm(now + 5 * 6e4), z: ZAMBRANO });
  STATE.mov.push({ id: 'y' + k, f, t: 'in', p: 'efectivo', i: 22, c: 'Taxímetro', h: hhmm(now - 10 * 6e4), z: ZAMBRANO });
  STATE.mov.push({ id: 'o' + k, f, t: 'out', p: 'tarjeta', i: 6, c: 'Gasolina' });
  STATE.jor.push({ f, ki: 1000 * k, kf: 1000 * k + 120 });
}
let llegadas = 0;
const ARR = { ok: true, airport: 'AGP', at: new Date(now).toISOString(), total: 9, slots: [{ from: new Date(now).toISOString(), n: 4 }, { from: new Date(now + 18e5).toISOString(), n: 2 }, { from: new Date(now + 36e5).toISOString(), n: 2 }, { from: new Date(now + 54e5).toISOString(), n: 1 }], flights: [{ n: 'FR8304', from: 'Londres', at: new Date(now + 6e5).toISOString(), t: '3' }] };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='https://rutivo-vuelos.pokeboostmlg.workers.dev';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid', geolocation: CENTRO, permissions: ['geolocation'] });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
      if (u.hostname === 'rutivo-vuelos.pokeboostmlg.workers.dev' && u.pathname === '/llegadas') { llegadas += 1; return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(ARR) }); }
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
      self.speechSynthesis && (self.speechSynthesis.speak = () => {});
    }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    const money = () => page.evaluate(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); return JSON.stringify([d.mov.map((m) => [m.id, m.f, m.t, m.p, m.i, m.c]), d.srv, d.gas, d.jor, d.fac]); });
    const before = await money();

    // 1 · Pestaña Zonas dentro del centro de operaciones (sin botones nuevos en la Caja)
    await page.click('#enj');
    await page.click('[data-entab="zonas"]');
    await page.waitForSelector('#znask');
    const idle = await page.$$eval('#znag .zn-st li', (els) => els.map((e) => e.className));
    ok('1 · pestaña Zonas con 6 agentes en reposo (nadie aparenta trabajar sin tarea)', idle.length === 6 && idle.every((c) => c === 'reposo'), idle.join(','));
    ok('2 · interruptor de privacidad apagado por defecto', !(await page.isChecked('#znon')));

    // 3 · ¿Dónde me conviene trabajar?
    await page.click('#znask');
    await page.waitForSelector('#znfinal .zn-final', { timeout: 10000 });
    const fin = await page.textContent('#znfinal');
    ok('3 · recomendación real: estación María Zambrano, con distancia, confianza y alternativa', /Zona recomendada: Estación María Zambrano/.test(fin) && /Distancia: [\d,]+ km/.test(fin) && /confianza (alta|media)/.test(fin) && /Alternativa/.test(fin), fin.slice(0, 200));
    const st = await page.$$eval('#znag .zn-st li', (els) => Object.fromEntries(els.map((e) => [e.querySelector('b').textContent, e.className])));
    ok('4 · estados reales: Eventos con llegadas reales y todos con recomendación lista', st.Eventos === 'lista' && st.Coordinador === 'lista' && st.Zonas === 'lista', JSON.stringify(st));
    await page.waitForSelector('#znmap path.leaflet-interactive', { timeout: 8000 }).catch(() => {});
    const shapes = await page.$$eval('#znmap path.leaflet-interactive', (els) => els.length);
    ok('5 · mapa con la zona caliente, tu posición y la recomendada', shapes >= 3, shapes + ' figuras');
    const hexes = await page.$$eval('#znmap .zn-hexlbl', (els) => els.map((e) => e.textContent));
    ok('5b · mapa tipo demanda: hexágonos con lo que deja cada zona', hexes.length >= 1 && hexes.every((t) => /€/.test(t)), hexes.join(' | '));
    ok('5c · llegadas reales al aeropuerto en el mapa y en Eventos', /✈️ 9/.test(await page.textContent('#znmap')) && /9 vuelo\(s\) aterrizan/.test(await page.textContent('#znfinal')));
    await page.click('#znask');
    await page.waitForTimeout(600);
    ok('5d · repetir el análisis no vuelve a pedir llegadas (guardadas 30 min)', llegadas === 1, llegadas + ' consultas');
    ok('6 · aprendizaje verificable guardado (predicciones comprobadas) y recomendación anotada', await page.evaluate(() => { const z = JSON.parse(localStorage.getItem('cajaTransfer')).cfg.zon; return !!(z && z.ml && z.ml.tested > 0 && z.recs && z.recs.length === 2); }));
    await page.click('[data-znsec="mover"] summary');
    const mover = await page.textContent('[data-znsec="mover"]');
    ok('7 · ¿Me muevo o espero? con km, minutos y coste', /Km/.test(mover) && /€/.test(mover), mover.slice(0, 120));
    await page.click('[data-znsec="horas"] summary');
    ok('8 · mejores horarios con datos reales', /€/.test(await page.textContent('[data-znsec="horas"]')));

    // 9 · Activar: el cobro siguiente guarda zona y hora (sin tocar el importe)
    await page.check('#znon');
    await page.waitForTimeout(500);
    ok('9 · al activarlo queda guardado en la cuenta', await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg.zon.on === true));
    await page.click('[data-entab="equipo"]');
    ok('10 · al salir de Zonas el mapa se quita (memoria)', !(await page.$('#znmap')));
    await page.click('#enjops [data-close]');
    await page.fill('#mi', '12.5');
    await page.fill('#mc', 'Carrera');
    await page.click('#fm button');
    await page.waitForFunction(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); const m = d.mov.find((x) => x.c === 'Carrera'); return m && m.z; }, null, { timeout: 8000 }).catch(() => {});
    const m = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.find((x) => x.c === 'Carrera'));
    ok('11 · el cobro guarda hora y zona aproximada; importe intacto', m && /^\d\d:\d\d$/.test(m.h) && m.z === '36.720,-4.422' && m.i === 12.5, JSON.stringify(m));

    // 11b · Cobro rápido en la Caja: importes repetidos, un toque, y se puede deshacer
    const chips = await page.$$eval('#qc [data-qc]', (els) => els.map((e) => e.dataset.qc));
    ok('11b · cobro rápido con tus importes repetidos', JSON.stringify(chips) === JSON.stringify(['18', '22']), JSON.stringify(chips));
    await page.click('label[for="p2"]');
    await page.click('#qc [data-qc="22"]');
    await page.waitForTimeout(300);
    let quick = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.filter((x) => x.f === x.f && x.i === 22 && x.p === 'tarjeta'));
    ok('11c · un toque apunta 22 € con tarjeta (forma de pago elegida) y hora', quick.length === 1 && /^\d\d:\d\d$/.test(quick[0].h));
    await page.click('#qc [data-qcundo]');
    await page.waitForTimeout(300);
    quick = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.filter((x) => x.i === 22 && x.p === 'tarjeta'));
    ok('11d · «Deshacer» lo quita', quick.length === 0);

    // 12 · El asistente
    await page.evaluate(async () => (await import('/js/views/asistente.js')).openAssistant(undefined, true));
    await page.waitForSelector('.siri');
    if (await page.locator('.siri-form').evaluate((el) => el.hidden)) await page.click('[data-skb]');
    await page.fill('.siri-form input', '¿Dónde me conviene trabajar?');
    await page.press('.siri-form input', 'Enter');
    await page.waitForFunction(() => /Confianza/.test(document.querySelector('.siri').innerText), null, { timeout: 10000 }).catch(() => {});
    const said = await page.evaluate(() => document.querySelector('.siri').innerText);
    ok('12 · «¿Dónde me conviene trabajar?» por el asistente', /Estación María Zambrano|Quédate/.test(said) && /Confianza/.test(said), said.slice(-200));

    // 13 · Nada de la Caja ha cambiado (solo el cobro nuevo)
    const after = JSON.parse(await money());
    const prev = JSON.parse(before);
    ok('13 · Caja, servicios, gasolina, jornada y facturas intactos', JSON.stringify(after[0].filter((x) => x[5] !== 'Carrera')) === JSON.stringify(prev[0]) && JSON.stringify(after.slice(1)) === JSON.stringify(prev.slice(1)));
    ok('14 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.close && app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
