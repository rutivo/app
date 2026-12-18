// PERMISO PARA APUNTAR POR UN TRABAJADOR (nube simulada con las mismas reglas que firestore.rules):
// el titular activa «Puedo apuntar por él», pero solo apunta cuando el trabajador lo acepta en su app;
// el trabajador lo puede quitar. Y un apunte dañado en la nube no bloquea la app del trabajador.
// Uso: node tests/e2e/permiso-apuntar.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(150); } return false; };
const DAY = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
const MONTH = DAY.slice(0, 7);
const base = (nom, mov = []) => ({ mov, srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom, legal: { v: 1, at: '2026-11-20' } } });
const inc = (id, i, p, c) => ({ id, f: DAY, t: 'in', p, i, c });

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const store = createFirestore();
    // Ana: en el equipo, con el permiso «apuntar» que le dio el titular, pero sin haberlo aceptado.
    // En su nube hay además un apunte dañado (sin fecha) y un trozo ilegible.
    store.db.set('users/w1/data/mov-' + MONTH, { j: JSON.stringify([inc('a1', 50, 'efectivo', 'Parada'), { id: 'roto', i: 9 }]) });
    store.db.set('users/w1/data/mov-2020-01', { j: '{roto' });
    store.db.set('users/w1/data/meta', { ts: 1 });
    store.db.set('equipos/tit/miembros/w1', { n: 'Ana', a: 'García', e: 'ana@ejemplo.com', on: true, pm: { apuntar: true }, desde: { __ts: Date.now() - 864e5 }, inv: 'x' });
    store.db.set('users/w1/equipo/tit', { tn: 'Alejandro' });
    const cloudOf = () => JSON.parse(store.db.get('users/w1/data/mov-' + MONTH).j);

    const ready = async (d) => { await d.page.waitForTimeout(2500); for (const b of await d.page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click(); };
    const caja = async (pg) => { await pg.evaluate(() => document.querySelector('.tabs [data-v="hoy"]').click()); await pg.waitForTimeout(300); return pg.evaluate(() => document.querySelector('#lm').innerText.replace(/\s+/g, ' ')); };
    const toEquipo = async (pg) => {
      await pg.evaluate(() => document.querySelector('.tabs [data-v="mas"]').click());
      await pg.waitForTimeout(200);
      await pg.evaluate(() => document.querySelector('.mas-list [data-v="eq"]').click());
      await pg.waitForFunction(() => { const t = document.querySelector('#eq').innerText; return t && !/Cargando/.test(t); }, null, { timeout: 8000 });
      await pg.waitForTimeout(400);
    };
    const eqText = (pg) => pg.evaluate(() => document.querySelector('#eq').innerText.replace(/\s+/g, ' '));

    // 1 · Ana abre su app: el apunte dañado no la bloquea
    const errs = [];
    const A = await device(browser, app, store, { uid: 'w1', email: 'ana@ejemplo.com', verified: true, local: null, owner: false });
    A.page.on('pageerror', (e) => errs.push(String(e)));
    await ready(A);
    await until(async () => /Parada/.test(await caja(A.page)), 10000);
    const ca = await caja(A.page);
    ok('1 · Ana abre la app aunque en su nube haya un apunte dañado y un trozo ilegible: ve lo suyo', /Parada/.test(ca) && !errs.some((e) => /slice|undefined/.test(e)), ca.slice(0, 160) + ' ' + errs.join(' | '));

    // 2 · El titular: el permiso está puesto, pero Ana no lo ha aceptado
    const T = await device(browser, app, store, { uid: 'tit', email: 'titular@ejemplo.com', verified: true, local: base('Alejandro', [inc('t1', 100, 'efectivo', 'Carrera')]) });
    const p = T.page;
    await ready(T);
    const bar = () => p.evaluate(() => { const b = document.querySelector('#perfilbar'); return b && !b.hidden ? b.innerText.replace(/\s+/g, ' ') : ''; });
    const pick = async (uid) => {
      if (await p.isVisible('#perfilbtn')) await p.click('#perfilbtn');
      else { await p.evaluate(() => document.querySelector('.tabs [data-v="mas"]').click()); await p.waitForTimeout(250); await p.click('#masperfil'); }
      await p.waitForSelector('.bsheet [data-pf]', { timeout: 5000 });
      await p.waitForTimeout(1500); // el selector se actualiza con la nube
      const items = await p.evaluate(() => [...document.querySelectorAll('.bsheet .pf-item')].map((b) => b.innerText.replace(/\s+/g, ' ')));
      if (uid !== null) { await p.click('.bsheet [data-pf="' + uid + '"]'); await p.waitForTimeout(1200); }
      return items;
    };
    let items = await pick(null);
    await p.click('.bsheet [data-close]');
    ok('2 · el selector dice que Ana aún no ha aceptado que apuntes por ella', items.some((x) => /Ana García.*falta que acepte/.test(x)), items.join(' / '));
    await pick('w1');
    ok('3 · viendo a Ana: solo ver', /USUARIO ACTUAL ANA GARCÍA 👁️ solo ver/.test(await bar()), await bar());
    await caja(p);
    await p.fill('#mi', '15'); await p.click('[data-mcq="Parada"]'); await p.click('#fm button[type=submit]');
    await p.waitForTimeout(800);
    const body = await p.evaluate(() => document.body.innerText);
    ok('4 · sin su «sí» NO se apunta nada en la caja de Ana (y lo explica)', !cloudOf().some((m) => m.i === 15) && /no ha aceptado que apuntes/.test(body), JSON.stringify(cloudOf().map((m) => m.i)));
    const forge = await p.evaluate(async () => {
      const fs = await import('/__sdk_falso/firebase-firestore.js');
      return (await Promise.allSettled([fs.setDoc(fs.doc({}, 'users', 'w1', 'equipo', 'tit'), { tn: 'Alejandro', ok: true })])).map((r) => r.status);
    });
    ok('5 · el titular NO puede poner el «sí» por Ana', forge[0] === 'rejected' && store.db.get('users/w1/equipo/tit').ok !== true, JSON.stringify(forge));
    await p.click('#perfilbar [data-pf=""]');
    await p.waitForTimeout(800);

    // 3 · Ana lo ve en Equipo y lo acepta
    await toEquipo(A.page);
    let t = await eqText(A.page);
    ok('6 · Ana ve en Equipo que su titular le pide permiso para apuntar por ella', /te pide permiso para apuntar/.test(t) && /\(solo verlas\)/.test(t), t.slice(0, 300));
    await A.page.click('[data-eqok="tit"]');
    await until(() => (store.db.get('users/w1/equipo/tit') || {}).ok === true);
    ok('7 · Ana pulsa «Permitir»: queda guardado (y su equipo sigue igual)', store.db.get('users/w1/equipo/tit').ok === true && store.db.get('users/w1/equipo/tit').tn === 'Alejandro', JSON.stringify(store.db.get('users/w1/equipo/tit')));
    await until(async () => /Quitar permiso/.test(await eqText(A.page)));
    t = await eqText(A.page);
    ok('8 · ahora pone que puede apuntar por ella, con botón para quitarlo', /puede apuntar cobros y jornadas por ti/.test(t) && /Quitar permiso/.test(t), t.slice(0, 300));

    // 4 · El titular ya puede apuntar por Ana (el selector se pone al día con la nube al abrirlo)
    await pick(null);
    await p.click('.bsheet [data-close]');
    items = await pick('w1');
    ok('9 · el selector ya dice «puedes apuntar por él» y la barra «puedes apuntar»', items.some((x) => /Ana García.*puedes apuntar por él/.test(x)) && /✏️ puedes apuntar por él/.test(await bar()), items.join(' / ') + ' | ' + await bar());
    await caja(p);
    await p.fill('#mi', '20'); await p.click('[data-mcq="Parada"]'); await p.click('#fm button[type=submit]');
    await until(() => cloudOf().some((m) => m.i === 20));
    ok('10 · con su «sí», apunto 20 € por Ana: va a SU cuenta', cloudOf().some((m) => m.i === 20 && m.c === 'Parada'), JSON.stringify(cloudOf().map((m) => m.i)));
    await p.click('#perfilbar [data-pf=""]');
    await p.waitForTimeout(800);

    // 5 · Ana lo quita
    await toEquipo(A.page);
    await A.page.click('[data-eqno="tit"]');
    await A.page.waitForTimeout(300);
    await A.page.click('[data-eqno="tit"]');
    await until(() => (store.db.get('users/w1/equipo/tit') || {}).ok === false);
    ok('11 · Ana quita el permiso (tocando dos veces para confirmar)', store.db.get('users/w1/equipo/tit').ok === false);
    await pick('w1');
    await caja(p);
    await p.fill('#mi', '7'); await p.click('[data-mcq="Parada"]'); await p.click('#fm button[type=submit]');
    await p.waitForTimeout(1500);
    ok('12 · quitado su «sí», el titular ya NO apunta por ella', !cloudOf().some((m) => m.i === 7) && /solo ver/.test(await bar()), JSON.stringify(cloudOf().map((m) => m.i)) + ' ' + await bar());
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.length && res.every(Boolean) ? 0 : 1);
})();
