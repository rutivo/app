// Música del móvil (también por CarPlay): abrir Rutivo y usarla NO toma el audio; solo el asistente,
// y al cerrarlo lo suelta (el iPhone vuelve al modo normal y la música puede seguir).
// Uso: node tests/e2e/musica.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: 'es-ES' });
    await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG }); return u.hostname === '127.0.0.1' ? r.continue() : r.abort(); });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript(() => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      localStorage.setItem('cajaTransfer', JSON.stringify({ mov: [], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', legal: { v: 1, at: '2026-11-20' } } }));
      // Como en el iPhone: la sesión de audio (auto = la música sigue) y cuántas veces se crea el audio de la app
      self.__ctx = 0;
      Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' }, configurable: true });
      const Real = window.AudioContext;
      self.__ctxs = [];
      window.AudioContext = window.webkitAudioContext = class extends Real { constructor(...a) { super(...a); self.__ctx++; self.__ctxs.push(this); } };
      window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => this.onstart && this.onstart(), 10); } stop() { setTimeout(() => this.onend && this.onend(), 10); } abort() { this.stop(); } };
    });
    await page.goto(app.url);
    await page.waitForTimeout(1500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    const st = () => page.evaluate(() => ({ ctx: self.__ctx, type: navigator.audioSession.type }));
    // Usar la app con normalidad: pestañas, botones, escribir
    for (const v of ['hoy', 'sv', 'an', 'mas', 'in']) { await page.click('.tabs [data-v="' + v + '"]'); await page.waitForTimeout(250); }
    await page.click('.tabs [data-v="hoy"]'); await page.fill('#mi', '12'); await page.waitForTimeout(200);
    let s = await st();
    ok('1 · abrir y usar Rutivo (pestañas, tocar, escribir) no toma el audio: la música sigue', s.ctx === 0 && s.type === 'auto', JSON.stringify(s));
    // Abrir el asistente (mantener pulsado el logo = conversación)
    await page.dispatchEvent('#asisbtn', 'pointerdown');
    await page.waitForTimeout(900);
    await page.waitForSelector('.siri');
    await page.click('.siri [data-skb]').catch(() => {});
    await page.waitForTimeout(300);
    s = await st();
    ok('2 · al usar el asistente sí se prepara el micro y el altavoz', s.type === 'play-and-record', JSON.stringify(s));
    await page.click('.siri [data-close], .siri .siri-x, .siri button[aria-label="Cerrar"]').catch(() => page.keyboard.press('Escape'));
    await page.waitForTimeout(500);
    s = await st();
    const closed = await page.evaluate(() => self.__ctxs.every((c) => c.state === 'closed'));
    ok('3 · al cerrar el asistente se suelta el audio del todo (cerrado y modo «auto»: el iPhone puede devolver la música)', !(await page.$('.siri')) && s.type === 'auto' && closed, JSON.stringify(s) + ' cerrado=' + closed);
    await page.click('.tabs [data-v="sv"]'); await page.waitForTimeout(300);
    s = await st();
    ok('4 · después, seguir usando la app no lo vuelve a tomar', s.type === 'auto', JSON.stringify(s));
    ok('5 · sin errores', !errs.length, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
