// Propinas aparte, reparto con el titular y «Parte para WhatsApp» (Mi jornada).
// Uso: node tests/e2e/parte-turno.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const STATE = { mov: [
  { id: 'a', f: TODAY, t: 'in', p: 'efectivo', i: 60, c: 'Carrera' }, { id: 'b', f: TODAY, t: 'in', p: 'tarjeta', i: 48, c: 'Carrera aeropuerto' },
  { id: 'c', f: TODAY, t: 'in', p: 'efectivo', i: 5, c: 'Propina' }, { id: 'd', f: TODAY, t: 'out', p: 'tarjeta', i: 8, c: 'Gasolina' }],
  srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', legal: { v: 1, at: '2026-11-20' } } };
const jst = (p) => p.evaluate(() => document.querySelector('#jst').innerText);

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const A = await device(browser, app, createFirestore(), { local: STATE });
    const p = A.page;
    await p.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); window.__txt = ''; });
    await p.reload(); await p.waitForTimeout(2500);
    await p.click('.tabs button[data-v="hoy"]'); // la jornada se apunta en la Caja
    await p.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__txt = t; } }, configurable: true }); });
    let t = await jst(p);
    ok('1 · la propina se ve aparte y no entra en la recaudación', /Propinas:\s*5,00/.test(t) && !/Reparto del día/.test(t), t.replace(/\n/g, ' | ').slice(0, 130));
    ok('2 · el beneficio del día sigue contando todo (105,00 €)', /105,00/.test(t));
    await p.click('#jor details summary'); await p.fill('#jrep', '50'); await p.dispatchEvent('#jrep', 'change'); await p.waitForTimeout(500);
    t = await jst(p);
    ok('3 · con 50 % de reparto: para ti 55,00 € (con la propina) y para el titular 50,00 €', /Reparto del día \(50 %\)/.test(t) && /55,00/.test(t) && /50,00/.test(t), t.replace(/\n/g, ' | ').slice(-130));
    await p.click('#jparte'); await p.waitForTimeout(600);
    const txt = await p.evaluate(() => window.__txt);
    ok('4 · «Parte para WhatsApp» copia el resumen del día', /Parte de turno/.test(txt) && /Propinas: 5,00/.test(txt) && /Reparto 50 %/.test(txt) && /Balance del día: 105,00/.test(txt), txt.replace(/\n/g, ' | ').slice(0, 160));
    await p.reload(); await p.waitForTimeout(2000);
    await p.click('.tabs button[data-v="hoy"]'); // la jornada se apunta en la Caja
    ok('5 · el % pactado se recuerda al recargar', (await p.inputValue('#jrep')) === '50' && /Reparto del día/.test(await jst(p)));
    await p.click('#jor details summary'); await p.fill('#jrep', ''); await p.dispatchEvent('#jrep', 'change'); await p.waitForTimeout(400);
    ok('6 · quitando el % desaparece el reparto (trabajas por tu cuenta)', !/Reparto del día/.test(await jst(p)));
    // 6b · «Restablecer» del reloj en iPhone: vacía la hora avisando solo con «input» (sin «change»)
    const jorHoy = () => p.evaluate(() => { const d = JSON.parse(localStorage.getItem('cajaTransfer')); const t = new Date().toLocaleString('sv-SE').slice(0, 10); return (d.jor || []).find((j) => j.f === t) || {}; });
    await p.click('#jhin'); await p.click('#jhfn'); await p.waitForTimeout(300);
    const conHoras = await jorHoy();
    await p.reload(); await p.waitForTimeout(2000);
    await p.click('.tabs button[data-v="hoy"]');
    const fabrica = await p.evaluate(() => [document.querySelector('#jhi').defaultValue, document.querySelector('#jhf').defaultValue, document.querySelector('#jhf').value]);
    ok('6a · tras recargar se ven las horas, pero sin «valor de fábrica» (así «Restablecer» las vacía)', fabrica[0] === '' && fabrica[1] === '' && fabrica[2] === conHoras.hf, JSON.stringify(fabrica));
    // Igual que el iPhone: «Restablecer» vuelve al valor de fábrica y avisa solo con «input»
    await p.evaluate(() => { const el = document.querySelector('#jhf'); el.value = el.defaultValue; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.waitForTimeout(400);
    const sinFin = await jorHoy();
    ok('6b · «Restablecer» borra la hora de terminar y se guarda (sin tocar la de empezar)', !!conHoras.hf && !sinFin.hf && sinFin.hi === conHoras.hi && (await p.inputValue('#jhf')) === '', JSON.stringify([conHoras, sinFin]));
    await p.click('#jclose'); await p.waitForTimeout(800);
    ok('7 · «Cerrar el día» sigue funcionando y sin errores', !!(await p.$('.bsheet, .cartel, #jcard, [data-close]')) && !p.errors.length, p.errors.join(' | ').slice(0, 100));
    await A.ctx.close();
  } finally { await browser.close(); app.server.close(); }
  const n = res.filter(Boolean).length; console.log(n + '/' + res.length + ' passed'); process.exit(n === res.length ? 0 : 1);
})();
