// Ruti, el compañero, en la app de verdad: solo en el centro de operaciones, cara con estados reales,
// anillo con los 8 agentes, minimizar/ocultar, conversación con datos reales, nombre configurable,
// el resto de preguntas las sigue contestando el asistente de siempre y nada de la Caja cambia.
// Uso: node tests/e2e/companero.e2e.cjs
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
STATE.mov.push({ id: 'hoy', f: madrid(now), t: 'in', p: 'efectivo', i: 90, c: 'Taxímetro' });
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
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
    const money = () => page.evaluate(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); return JSON.stringify([d.mov, d.srv, d.gas, d.jor, d.fac]); });
    const before = await money();

    ok('1 · Ruti no aparece en la pantalla principal', !(await page.$('#v-hoy .cp-face')));
    await page.click('#enj');
    await page.waitForSelector('#enjops .cp-dock');
    const dock = await page.evaluate(() => ({ face: !!document.querySelector('#enjops .cp-dock .cp-face'), dots: document.querySelectorAll('#enjops .cp-ring i').length, name: document.querySelector('#enjops .cp-side b').textContent, robots: !!document.querySelector('#enjops .en-graph .en-g') }));
    ok('2 · en el centro de operaciones: cara de Ruti con el anillo de los 8 agentes (sin los robots)', dock.face && dock.dots === 8 && dock.name === 'Ruti' && !dock.robots, JSON.stringify(dock));
    await page.waitForFunction(() => !document.querySelector('#enjops .cp-ring i.trabajando'), null, { timeout: 8000 }).catch(() => {});
    const ring = await page.$$eval('#enjops .cp-ring i', (els) => els.map((e) => e.className));
    ok('3 · los puntos del anillo muestran estados reales (completado / esperando)', ring.every((c) => /terminado|esperando/.test(c)), ring.join(','));
    await page.click('[data-cpmin]');
    ok('4 · se minimiza', !!(await page.$('#enjops .cp-dock.min')));
    await page.click('[data-cpmin]');
    ok('5 · y se amplía', !!(await page.$('#enjops .cp-dock:not(.min)')));
    await page.click('[data-cphide]');
    ok('6 · se oculta (vuelven los robots y un botón para mostrarlo)', !(await page.$('#enjops .cp-dock')) && !!(await page.$('#enjops .en-graph .en-g')) && !!(await page.$('[data-cpshow]')));
    await page.click('[data-cpshow]');
    ok('7 · se vuelve a mostrar', !!(await page.$('#enjops .cp-dock')));

    // Conversación (aquí escrita: en el móvil es por voz con el mismo asistente)
    await page.click('#enjops .cp-btns [data-cptalk]');
    await page.waitForSelector('.siri.cp-mode .cp-stage .cp-face');
    const open = await page.evaluate(() => ({ title: document.querySelector('.siri-top b').firstChild.textContent.trim(), state: document.querySelector('.siri').dataset.state, hello: document.querySelector('.siri-chat').innerText }));
    ok('8 · al hablar con Ruti: su cara en el centro, su nombre, saludo y estado real del asistente', open.title === 'Ruti' && /listening|idle|thinking/.test(open.state) && open.hello.length > 3, JSON.stringify(open));
    const say = async (text, expect) => {
      if (await page.locator('.siri-form').evaluate((el) => el.hidden)) await page.click('[data-skb]');
      await page.fill('.siri-form input', text);
      await page.press('.siri-form input', 'Enter');
      await page.waitForFunction((re) => new RegExp(re).test(document.querySelector('.siri-chat').innerText), expect, { timeout: 8000 }).catch(() => {});
      return page.evaluate(() => document.querySelector('.siri-chat').innerText);
    };
    let txt = await say('¿Qué tal vamos hoy?', 'de beneficio hoy');
    ok('9 · «¿Qué tal vamos hoy?» → beneficio real de hoy y lo que falta para el objetivo', /Llevas 90,00 € de beneficio hoy/.test(txt) && /te faltan 60,00 € para tu objetivo/.test(txt), txt.slice(-160));
    txt = await say('Gracias', 'mandar|Para eso|De nada|Siempre');
    ok('10 · contesta con su personalidad y sonríe', /mandar|Para eso|De nada|Siempre/.test(txt) && (await page.evaluate(() => document.querySelector('.siri').classList.contains('cp-happy'))));
    txt = await say('Te voy a llamar Max', 'me llamo Max');
    const name = await page.evaluate(() => [document.querySelector('.siri-top b').firstChild.textContent.trim(), JSON.parse(localStorage.getItem('cajaTransfer')).cfg.cp.name]);
    ok('11 · nombre configurable y recordado en la cuenta', name[0] === 'Max' && name[1] === 'Max', JSON.stringify(name));
    txt = await say('¿Cuánto he gastado hoy?', 'Gastos hoy|gastos');
    ok('12 · lo demás lo sigue respondiendo el asistente de siempre (con datos reales)', /Gastos hoy|no has apuntado gastos|0,00/.test(txt), txt.slice(-120));
    txt = await say('Estoy cansado', 'seguro|seguridad');
    ok('13 · cansado: le aconseja parar en un sitio seguro', /segur/.test(txt));
    // 13b · Con una conversación larga, la barra de abajo (sugerencias, estado, botones) no se corta ni se mueve
    for (const q of ['Cuéntame algo', '¿Cómo estás?', 'Bien', 'Cuéntame algo', '¿Qué tal vamos?']) await say(q, '.');
    const fits = async () => page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const sug = r('.siri-sug'); const st = r('.siri-status'); const bot = r('.siri-bottom'); const chat = r('.siri-chat');
      return { sugInside: sug.top >= chat.bottom - 1 && sug.bottom <= st.top + 1, bottomVisible: bot.bottom <= window.innerHeight + 1, sugH: Math.round(sug.height) };
    });
    let f = await fits();
    ok('13b · conversación larga: la barra de abajo entera y en su sitio (iPhone normal)', f.sugInside && f.bottomVisible && f.sugH >= 30, JSON.stringify(f));
    await page.setViewportSize({ width: 375, height: 667 });
    await page.waitForTimeout(300);
    f = await fits();
    ok('13c · y en un iPhone pequeño', f.sugInside && f.bottomVisible && f.sugH >= 30, JSON.stringify(f));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('.siri [data-sx]');
    ok('14 · «minimizar» vuelve al centro de operaciones con Ruti', !(await page.$('.siri')) && !!(await page.$('#enjops .cp-dock')) && (await page.textContent('#enjops .cp-side b')) === 'Max');

    ok('15 · la Caja y los demás datos no han cambiado', (await money()) === before);
    ok('16 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    if (app.close) app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
