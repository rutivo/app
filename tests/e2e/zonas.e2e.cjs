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
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid', geolocation: CENTRO, permissions: ['geolocation'] });
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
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
    await page.click('#enj .enj-rec'); // (los «Próximos trenes» no abren nada)
    await page.click('[data-entab="zonas"]');
    await page.waitForSelector('#znask');
    const one = await page.evaluate(() => ({ strip: !!document.querySelector('#znag'), nodes: document.querySelectorAll('#enjops .en-graph .en-n').length }));
    ok('1 · un solo enjambre: Zonas no repite robots; arriba los 8 robots del equipo', !one.strip && one.nodes === 8, JSON.stringify(one));
    ok('2 · interruptor de privacidad apagado por defecto', !(await page.isChecked('#znon')));

    // 3 · ¿Dónde me conviene trabajar?
    await page.click('#znask');
    await page.waitForSelector('#znfinal .zn-final', { timeout: 10000 });
    const fin = await page.textContent('#znfinal');
    ok('3 · recomendación real: estación María Zambrano, con distancia, confianza y alternativa', /Zona recomendada: Estación María Zambrano/.test(fin) && /Distancia: [\d,]+ km/.test(fin) && /confianza (alta|media)/.test(fin) && /Alternativa/.test(fin), fin.slice(0, 200));
    await page.click('[data-entab="equipo"]');
    // Esperar a que estén las 8 tarjetas y ninguna trabajando (con el ordenador cargado, el pintado puede tardar)
    await page.waitForFunction(() => document.querySelectorAll('#enjops .en-card').length === 8 && !document.querySelector('#enjops .en-card.trabajando'), null, { timeout: 10000 }).catch(() => {});
    const st =await page.$$eval('#enjops .en-card', (els) => Object.fromEntries(els.map((e) => [e.querySelector('b').textContent, e.className.replace('en-card ', '')])));
    await page.click('[data-entab="zonas"]');
    await page.waitForSelector('#znfinal .zn-final');
    ok('4 · estados reales: todos completados (Eventos con el calendario), nadie trabajando de mentira', ['Coordinador', 'Datos', 'Zonas', 'Predictor', 'Rentabilidad', 'Eventos', 'Aprendizaje', 'Supervisión'].every((n) => st[n] === 'terminado'), ['Coordinador', 'Datos', 'Zonas', 'Predictor', 'Rentabilidad', 'Eventos', 'Aprendizaje', 'Supervisión'].filter((n) => st[n] !== 'terminado').map((n) => n + '=' + JSON.stringify(st[n])).join(','));
    await page.waitForSelector('#znmap path.leaflet-interactive', { timeout: 8000 }).catch(() => {});
    const shapes = await page.$$eval('#znmap path.leaflet-interactive', (els) => els.length);
    ok('5 · mapa con la zona caliente, tu posición y la recomendada', shapes >= 3, shapes + ' figuras');
    ok('6 · aprendizaje verificable guardado (predicciones comprobadas) y recomendación anotada', await page.evaluate(() => { const z = JSON.parse(localStorage.getItem('cajaTransfer')).cfg.zon; return !!(z && z.ml && z.ml.tested > 0 && z.recs && z.recs.length === 1); }));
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
    await page.click('.tabs button[data-v="hoy"]');
    await page.fill('#mi', '12.5');
    await page.fill('#mc', 'Carrera');
    await page.click('#fm button[type=submit]');
    await page.waitForFunction(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); const m = d.mov.find((x) => x.c === 'Carrera'); return m && m.z; }, null, { timeout: 8000 }).catch(() => {});
    const m = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.find((x) => x.c === 'Carrera'));
    ok('11 · el cobro guarda hora y zona aproximada; importe intacto', m && /^\d\d:\d\d$/.test(m.h) && m.z === '36.720,-4.422' && m.i === 12.5, JSON.stringify(m));

    // 12 · El asistente
    await page.evaluate(async () => (await import('/js/views/asistente.js')).openAssistant(undefined, true));
    await page.waitForSelector('.siri');
    if (await page.locator('.siri-form').evaluate((el) => el.hidden)) await page.click('[data-skb]');
    await page.fill('.siri-form input', '¿Dónde me conviene trabajar?');
    await page.press('.siri-form input', 'Enter');
    await page.waitForFunction(() => /Confianza/.test(document.querySelector('.siri').innerText), null, { timeout: 10000 }).catch(() => {});
    const said = await page.evaluate(() => document.querySelector('.siri').innerText);
    ok('12 · «¿Dónde me conviene trabajar?» por el asistente', /Estación María Zambrano|Quédate/.test(said) && /Confianza/.test(said), said.slice(-200));

    // 12b · Sin conexión: el análisis y la recomendación siguen funcionando (todo se calcula en el móvil)
    await page.evaluate(async () => (await import('/js/views/asistente.js')).closeAssistant());
    await ctx.setOffline(true);
    await page.click('.tabs button[data-v="in"]'); // Rutivo Predict está en Inicio
    await page.click('#enj .enj-rec'); // (los «Próximos trenes» no abren nada)
    await page.click('[data-entab="zonas"]');
    await page.click('#znask');
    await page.waitForFunction(() => /Estación María Zambrano|Quédate/.test((document.querySelector('#znfinal') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    ok('12b · sin conexión sigue analizando y recomendando', /Estación María Zambrano|Quédate/.test(await page.textContent('#znfinal')));
    await ctx.setOffline(false);
    await page.click('#enjops [data-close]');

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
