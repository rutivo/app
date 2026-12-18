// Factura de combustible en PDF digital (app de verdad): se lee el texto que lleva dentro el PDF
// (sin OCR) y se rellenan importe, litros y gasolinera; los datos del CLIENTE (su nombre) no se
// toman nunca por el nombre de la gasolinera. Uso: node tests/e2e/ticket-pdf.e2e.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const STATE = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' } } };
const CONFIG = "export const FIREBASE_CONFIG=null;export const FIREBASE_SDK='';export const FLIGHT_API='';export const PUSH_PUBLIC_KEY='';export const APP_CHECK_SITE_KEY='';export const ASSISTANT_ENABLED=true;";
const JSPDF = fs.readFileSync(path.join(__dirname, '../../vendor/jspdf-4.2.1.umd.min.js'), 'utf8');

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
    let ocr = 0;
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/js/config.js')) return r.fulfill({ contentType: 'text/javascript', body: CONFIG });
      if (/tesseract/i.test(u.href)) ocr++;
      return u.hostname === '127.0.0.1' ? r.continue() : r.abort();
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.addInitScript((st) => {
      for (const [k, v] of [['tipInstall', '1'], ['legalAcepta', '1'], ['lastBackup', String(Date.now())], ['oyeRutivo', '0']]) localStorage.setItem(k, v);
      if (!localStorage.getItem('cajaTransfer')) localStorage.setItem('cajaTransfer', JSON.stringify(st));
    }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    await page.evaluate(() => document.querySelector('[data-v="ga"]').click());
    await page.waitForTimeout(300);

    // Factura tipo de una gasolinera independiente (datos inventados), hecha con jsPDF dentro del navegador
    const pdfB64 = await page.evaluate((lib) => {
      (0, eval)(lib);
      const doc = new window.jspdf.jsPDF();
      const t = (s, x, y) => doc.text(s, x, y);
      t('CARBURANTES DEL SUR S.L.', 15, 15); t('CIF B29111111 - Ctra. de Cadiz km 3, Malaga', 15, 22);
      t('FACTURA N. T47022', 15, 34); t('Fecha: 18/12/2026', 140, 34);
      t('DATOS DEL CLIENTE', 15, 46); t('Nombre: Juan Perez Ruiz', 15, 53); t('NIF: 12345678Z', 15, 60);
      t('Producto', 15, 75); t('Litros', 90, 75); t('Precio', 120, 75); t('Importe', 160, 75);
      t('SIN PLOMO 95', 15, 83); t('34,99', 90, 83); t('1,529', 120, 83); t('53,50', 160, 83);
      t('Base imponible 44,21', 120, 100); t('IVA 21% 9,29', 120, 107); t('TOTAL 53,50 EUR', 120, 114);
      return doc.output('datauristring').split(',')[1];
    }, JSPDF);
    await page.setInputFiles('#gh', { name: 'factura.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfB64, 'base64') });
    await page.waitForFunction(() => /Leído|No he podido|No se pudo/.test(document.querySelector('#ocr').textContent), null, { timeout: 30000 });
    const f = await page.evaluate(() => ({ i: document.querySelector('#gi').value, l: document.querySelector('#gl').value, s: document.querySelector('#gs').value, d: document.querySelector('#gf').value, t: document.querySelector('#gt').value, msg: document.querySelector('#ocr').textContent }));
    ok('1 · importe 53,50 € leído del PDF', +f.i === 53.5, JSON.stringify(f));
    ok('2 · litros 34,99 leídos del PDF', +f.l === 34.99, f.l);
    ok('3 · gasolinera «Carburantes del Sur» (no el nombre del cliente)', f.s === 'Carburantes del Sur' && !/Juan|Perez/i.test(f.s), f.s);
    ok('4 · fecha y combustible (gasolina)', f.d === '2026-12-18' && f.t === 'gasolina', f.d + ' ' + f.t);
    ok('5 · PDF digital: se lee su texto directamente, sin descargar el lector de fotos (OCR)', ocr === 0, 'peticiones OCR: ' + ocr);
    ok('6 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
