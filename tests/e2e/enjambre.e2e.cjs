// Enjambre en la app de verdad: mini-enjambre en la Caja, centro de operaciones con trabajo real,
// órdenes al equipo desde el asistente y comandos aprendidos (con confirmación, seguros y que se conservan).
// Uso: node tests/e2e/enjambre.e2e.cjs
const { chromium } = require('playwright');
const { serveApp } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const madrid = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
const now = Date.now();
const STATE = { mov: [], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: { nom: 'TAXI PRUEBA', legal: { v: 1, at: '2026-11-01' } } };
for (let k = 0; k < 45; k++) {
  const f = madrid(now - k * 864e5);
  STATE.mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: 120 + (k % 5) * 10, c: 'Taxímetro' });
  if (k % 3 === 0) { STATE.gas.push({ id: 'g' + k, mid: 'o' + k, f, i: 50, l: 32, p: 'tarjeta', s: k % 2 ? 'Repsol' : 'Ballenoil' }); STATE.mov.push({ id: 'o' + k, f, t: 'out', p: 'tarjeta', i: 50, c: 'Gasolina' }); }
  if (k % 4 === 0) { const s = { id: 's' + k, f, h: k % 8 ? '09:00' : '21:00', cl: k % 8 ? 'Hotel Riu' : 'SunTours', o: 'Aeropuerto', d: 'Marbella', i: k % 8 ? 70 : 110, p: 'efectivo', mid: 'm' + k }; STATE.srv.push(s); STATE.mov.push({ id: s.mid, f, t: 'in', p: 'efectivo', i: s.i, c: 'Transfer: ' + s.cl }); }
}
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
      self.speechSynthesis && (self.speechSynthesis.speak = () => {}); // sin voz en la prueba
    }, STATE);
    await page.goto(app.url);
    await page.waitForTimeout(1200);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    const data = () => page.evaluate(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); return JSON.stringify([d.mov, d.srv, d.gas, d.jor, d.fac]); });
    const before = await data();

    // 1 · Mini-enjambre en la pantalla principal, con el resultado del análisis real
    await page.waitForFunction(() => /consejo/.test((document.querySelector('#enj .enj-line') || {}).textContent || ''), null, { timeout: 15000 });
    const mini = await page.evaluate(() => { const r = document.querySelector('#enj').getBoundingClientRect(); const tr = document.querySelector('#enj .enj-tr'); return { h: r.height - (tr ? tr.getBoundingClientRect().height + 8 : 0), nodes: document.querySelectorAll('#enj .cp-ring i').length, ruti: !!document.querySelector('#enj .enj-face .cp-face'), title: document.querySelector('#enj .enj-h b').textContent, kpis: document.querySelectorAll('#enj .enj-kpi span').length, go: document.querySelectorAll('#enj [data-enjgo]').length, rec: (document.querySelector('#enj .enj-rec') || {}).textContent || '' }; });
    ok('1 · inicio: Rutivo Predict compacto con Ruti y sus 8 agentes, recomendación, 2 cifras y 2 accesos', mini.ruti && mini.nodes === 8 && mini.title === 'RUTIVO PREDICT' && mini.kpis === 2 && mini.go === 2 && mini.rec.length > 5 && mini.h < 340, JSON.stringify(mini));
    await page.click('#enj [data-enjgo="zonas"]');
    ok('1b · «Mapa de zonas» abre directamente la pestaña Zonas', !!(await page.waitForSelector('#znask', { timeout: 5000 }).catch(() => null)));
    await page.click('#enjops [data-close]');

    // 2 · Centro de operaciones: estados y trabajo reales
    await page.click('#enj .enj-rec'); // los «Próximos trenes» no abren nada (a propósito)
    await page.waitForSelector('#enjops .en-card');
    const cards = await page.$$eval('#enjops .en-card', (els) => els.map((e) => e.className));
    const done = cards.filter((c) => /terminado/.test(c)).length;
    const approved = await page.$$eval('#enjops .en-ok li', (els) => els.length);
    ok('2 · ocho agentes con estado real (ninguno «trabajando» al acabar) y conclusiones aprobadas (máx. 3)', cards.length === 8 && done >= 6 && cards.every((c) => /terminado|esperando/.test(c)) && approved >= 1 && approved <= 3, done + ' completados · ' + approved + ' aprobadas');
    ok('3 · Datos ha verificado que Caja y análisis coinciden', /Cálculos verificados/.test(await page.textContent('#enjops')));
    await page.click('[data-entab="actividad"]');
    const act = await page.textContent('#enjops .en-log');
    ok('4 · historial comprensible con los mensajes entre agentes', /Datos → Rentabilidad/.test(act) && /Supervisión → Coordinador/.test(act) && /Coordinador/.test(act));
    await page.click('[data-entab="incidencias"]');
    ok('5 · pestaña de incidencias', (await page.textContent('#enjops .en-body')).length > 10);
    await page.click('#enrun');
    await page.waitForTimeout(800);
    ok('6 · «Analizar ahora» vuelve a trabajar de verdad', /Último análisis/.test(await page.textContent('#enjops .en-status')));
    await page.click('#enjops [data-close]');

    // 7 · El asistente delega en el equipo
    await page.evaluate(async () => (await import('/js/views/asistente.js')).openAssistant(undefined, true));
    await page.waitForSelector('.siri');
    const say = async (text, expect) => {
      if (await page.locator('.siri-form').evaluate((el) => el.hidden)) await page.click('[data-skb]');
      await page.fill('.siri-form input', text);
      await page.press('.siri-form input', 'Enter');
      await page.waitForFunction((re) => new RegExp(re).test(document.querySelector('.siri').innerText), expect, { timeout: 8000 }).catch(() => {});
      return page.evaluate(() => document.querySelector('.siri').innerText);
    };
    let txt = await say('Comprueba qué servicios me han resultado más rentables', 'importe medio');
    ok('7 · «servicios más rentables» → agente de Servicios con datos reales', /SunTours/.test(txt) && /Hotel Riu/.test(txt) && /importe medio/.test(txt));
    txt = await say('Revisa mis servicios y dime dónde estoy perdiendo dinero', 'escapa dinero|pérdidas claras');
    ok('8 · «dónde pierdo dinero» → consejos del equipo', /escapa dinero|pérdidas claras/.test(txt));

    txt = await say('¿Cómo va mi semana?', 'Esta semana');
    ok('8b · «¿Cómo va mi semana?» → facturación, gastos y beneficio', /Esta semana/.test(txt) && /beneficio/.test(txt));
    txt = await say('¿Qué día me resulta más rentable?', 'día más rentable|información suficiente');
    ok('8c · «¿Qué día me resulta más rentable?» → su mejor día con datos', /Tu día más rentable: (lunes|martes|miércoles|jueves|viernes|sábado|domingo)/.test(txt));
    txt = await say('¿Qué me recomiendas?', 'recomienda Rutivo Predict|recomendación fiable');
    ok('8d · «¿Qué me recomiendas?» → lo que aprobó el coordinador', /recomienda Rutivo Predict/.test(txt));

    // 9 · Enseñar un comando: propuesta → confirmación → guardado en la cuenta
    txt = await say('Aprende: cuando diga "resumen del turno", dime cuánto llevo hoy y luego mis servicios más rentables', 'Te propongo');
    ok('9 · propone el comando y pide confirmación', /Te propongo/.test(txt) && /resumen del turno/.test(txt) && /¿Lo guardo\?/.test(txt));
    let cmds = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg.cmds || []);
    ok('10 · no guarda nada antes de confirmar', cmds.length === 0);
    await page.click('[data-asyes]');
    await page.waitForFunction(() => /Aprendido/.test(document.querySelector('.siri').innerText), null, { timeout: 5000 }).catch(() => {});
    cmds = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg.cmds || []);
    ok('11 · confirmado: guardado de verdad en la cuenta', cmds.length === 1 && cmds[0].t === 'resumen del turno' && cmds[0].s.length === 2);

    // 12 · Usarlo
    txt = await say('resumen del turno', 'importe medio');
    ok('12 · al decirlo ejecuta los dos pasos', /Comando «resumen del turno»/.test(txt) && /Hoy/.test(txt) && /importe medio/.test(txt));

    // 13 · Seguridad: no aprende comandos que cambien datos
    txt = await say('Aprende: cuando diga "gasolina rápida", apunta 20 euros de gasolina', 'cambiaría datos|No puedo');
    cmds = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg.cmds || []);
    ok('13 · rechaza un comando que apuntaría dinero', /cambiaría datos/.test(txt) && cmds.length === 1);

    // 14 · Los datos de la caja no han cambiado por nada de esto
    ok('14 · Caja, servicios, gasolina, jornada y facturas intactos', (await data()) === before);

    // 15 · Se conserva tras recargar y se ve en el enjambre
    await page.reload();
    await page.waitForTimeout(1500);
    for (const b of await page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click();
    await page.click('#enj .enj-rec'); // (los «Próximos trenes» no abren nada)
    await page.click('[data-entab="comandos"]');
    ok('15 · tras recargar, el comando sigue en Enjambre → Comandos', /resumen del turno/.test(await page.textContent('#enjops .en-body')));

    // 15b · Enseñar escribiendo en Comandos: revisar, confirmar y guardar (y lo peligroso no se guarda)
    await page.fill('#enctrig', 'cierre del día');
    await page.click('[data-encidea="cuánto llevo hoy"]');
    await page.click('[data-encidea="dónde pierdo dinero"]');
    ok('15b · las ideas se añaden en orden', (await page.inputValue('#encinstr')) === 'cuánto llevo hoy y luego dónde pierdo dinero');
    await page.click('#encreview');
    let prop = await page.textContent('#encprop');
    cmds = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg.cmds || []);
    ok('15c · enseña la propuesta y no guarda sin confirmar', /cierre del día/.test(prop) && /dónde pierdo dinero/.test(prop) && cmds.length === 1);
    await page.click('#encsave');
    await page.waitForTimeout(300);
    cmds = await page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).cfg.cmds || []);
    const nuevo = cmds.find((c) => c.o === 'cierre del día');
    ok('15d · tras «Sí, guárdalo» queda guardado con sus dos pasos y aparece en la lista', nuevo && nuevo.s.length === 2 && /cierre del día/.test(await page.textContent('#encmdlist')) && (await page.inputValue('#enctrig')) === '');
    await page.fill('#enctrig', 'gasolina rápida');
    await page.fill('#encinstr', 'apunta 20 euros de gasolina');
    await page.click('#encreview');
    prop = await page.textContent('#encprop');
    ok('15e · escrito tampoco aprende algo que apuntaría dinero', /cambiaría datos/.test(prop) && !(await page.$('#encsave')));
    await page.click('[data-entab="equipo"]');
    await page.click('[data-entab="comandos"]');
    ok('15f · lo escrito se conserva al cambiar de pestaña', (await page.inputValue('#enctrig')) === 'gasolina rápida');
    ok('15g · Caja intacta tras enseñar escribiendo', (await data()) === before);
    await page.click('#enjops [data-close]');

    // 16 · El icono del asistente sigue ahí y no escucha si no se activa
    const fab = await page.evaluate(() => { const b = document.querySelector('#asisbtn'); return b && [b.getAttribute('aria-pressed'), b.dataset.wake]; });
    ok('16 · icono del asistente presente y apagado por defecto (no escucha)', fab && fab[0] === 'false' && fab[1] === 'off', JSON.stringify(fab));
    ok('17 · sin errores en la página', errs.length === 0, errs.join(' | '));
  } finally {
    await browser.close();
    app.close && app.close();
  }
  const pass = res.filter(Boolean).length;
  console.log(pass + '/' + res.length + ' passed');
  process.exit(pass === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
