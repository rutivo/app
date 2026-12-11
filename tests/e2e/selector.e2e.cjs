// SELECTOR DE USUARIO en la app de verdad (nube simulada con las mismas reglas que firestore.rules):
// el titular cambia entre su perfil y el de sus trabajadores sin salir de su cuenta; cada uno conserva
// su información, nada se mezcla y solo se apunta por un trabajador con permiso.
// Uso: node tests/e2e/selector.e2e.cjs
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
    // Equipo ya formado: Ana (solo ver), Luis (puede apuntar), Eva (inactiva). Cada uno con SU caja en SU cuenta.
    const put = (uid, list) => { store.db.set('users/' + uid + '/data/mov-' + MONTH, { j: JSON.stringify(list) }); store.db.set('users/' + uid + '/data/meta', { ts: 1 }); };
    put('w1', [inc('a1', 50, 'efectivo', 'Parada'), inc('a2', 35, 'tarjeta', 'App')]);
    put('w2', [inc('b1', 60, 'tarjeta', 'Emisora')]);
    put('w5', [inc('e1', 10, 'efectivo', 'Parada')]);
    const member = (n, a, e, on, pm) => ({ n, a, e, on, pm, desde: { __ts: Date.now() - 864e5 }, inv: 'x' });
    store.db.set('equipos/tit/miembros/w1', member('Ana', 'García', 'ana@ejemplo.com', true, { apuntar: false }));
    store.db.set('equipos/tit/miembros/w2', member('Luis', 'Pérez', 'luis@ejemplo.com', true, { apuntar: true }));
    store.db.set('equipos/tit/miembros/w5', member('Eva', 'Ruiz', 'eva@ejemplo.com', false, {}));
    store.db.set('users/w1/equipo/tit', { tn: 'Alejandro', ok: true }); // Ana ya aceptó en su app que apunte por ella (aunque aún no tenga el permiso)
    store.db.set('users/w2/equipo/tit', { tn: 'Alejandro', ok: true }); // Luis aceptó en su app que el titular apunte por él

    const ready = async (d) => { await d.page.waitForTimeout(2500); for (const b of await d.page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click(); };
    const T = await device(browser, app, store, { uid: 'tit', email: 'titular@ejemplo.com', verified: true, local: base('Alejandro', [inc('t1', 100, 'efectivo', 'Carrera')]) });
    const p = T.page;
    await ready(T);
    const bar = () => p.evaluate(() => { const b = document.querySelector('#perfilbar'); return b && !b.hidden ? b.innerText.replace(/\s+/g, ' ') : ''; });
    const caja = async () => { await p.evaluate(() => document.querySelector('.tabs [data-v="hoy"]').click()); await p.waitForTimeout(300); return p.evaluate(() => document.querySelector('#lm').innerText.replace(/\s+/g, ' ') + ' | ' + document.querySelector('#res').innerText.replace(/\s+/g, ' ')); };
    // El selector: en Más («Cambiar de usuario»); viendo a un trabajador, también en la barra de arriba
    const openSel = async () => {
      if (await p.isVisible('#perfilbtn')) await p.click('#perfilbtn');
      else { await p.evaluate(() => document.querySelector('.tabs [data-v="mas"]').click()); await p.waitForTimeout(250); await p.click('#masperfil'); }
    };
    const pick = async (uid) => {
      await openSel();
      await p.waitForSelector('.bsheet [data-pf]', { timeout: 5000 });
      await p.click('.bsheet [data-pf="' + uid + '"]');
      await p.waitForTimeout(1200);
    };
    const mine0 = await p.evaluate(() => localStorage.getItem('cajaTransfer'));
    const cloudOf = (uid) => { const d = store.db.get('users/' + uid + '/data/mov-' + MONTH); return d ? JSON.parse(d.j) : []; };

    // 1 · La barra con el usuario actual
    await p.evaluate(() => document.querySelector('.tabs [data-v="mas"]').click());
    await until(() => p.isVisible('#masperfil'));
    const item = await p.evaluate(() => document.querySelector('#masperfil').innerText.replace(/\s+/g, ' '));
    ok('1 · en Más sale «Cambiar de usuario · Usuario actual: Alejandro (administrador) · 3 trabajadores»; arriba nada', /Cambiar de usuario/.test(item) && /Usuario actual: Alejandro \(administrador\) · 3 trabajadores/.test(item) && (await bar()) === '', item);
    await p.click('#masperfil');
    await p.waitForSelector('.bsheet [data-pf]');
    const list = await p.evaluate(() => [...document.querySelectorAll('.bsheet .pf-item')].map((b) => b.innerText.replace(/\s+/g, ' ') + (b.disabled ? ' [no]' : '')));
    ok('2 · el selector lista: Alejandro (Administrador), Ana, Luis y Eva (inactiva, no se puede elegir)', list.length === 4 && /Alejandro.*Administrador/.test(list[0]) && list.some((x) => /Ana García.*solo ver/.test(x)) && list.some((x) => /Luis Pérez.*puedes apuntar/.test(x)) && list.some((x) => /Eva Ruiz.*Inactivo.*\[no\]/.test(x)), JSON.stringify(list));
    const admin = await p.evaluate(() => [...document.querySelectorAll('.bsheet [data-pfgo]')].map((b) => b.innerText));
    ok('3 · y desde ahí: añadir, editar/activar, permisos y facturación individual', admin.length === 4, admin.join(' · '));
    await p.click('.bsheet [data-close]');
    let c = await caja();
    ok('4 · en mi perfil, mi caja: 100 € (lo mío)', /Carrera/.test(c) && /100,00/.test(c) && !/Parada|Emisora/.test(c), c.slice(0, 160));

    // 2 · Cambio a Ana (solo ver): sus datos, sin recargar
    const navs = await p.evaluate(() => performance.getEntriesByType('navigation').length);
    await pick('w1');
    ok('5 · «USUARIO ACTUAL: ANA GARCÍA · solo ver» y botón para volver', /USUARIO ACTUAL ANA GARCÍA 👁️ solo ver/.test(await bar()) && /Mi perfil/.test(await bar()), await bar());
    c = await caja();
    ok('6 · la caja es la de Ana (85 €: 50 efectivo + 35 tarjeta) y nada mío', /Parada/.test(c) && /App/.test(c) && /85,00\s€\s*Ingresos/.test(c) && !/Carrera/.test(c) && !/100,00/.test(c), c.slice(0, 220));
    ok('7 · sin recargar la app', (await p.evaluate(() => performance.getEntriesByType('navigation').length)) === navs && !(await p.evaluate(() => performance.getEntriesByType('navigation')[0].type === 'reload')));
    const hidden = await p.evaluate(() => ['.tabs [data-v="sv"]', '#acctbtn'].map((s) => getComputedStyle(document.querySelector(s)).display));
    ok('8 · viendo a un trabajador se esconde lo que es mío (Servicios, mi cuenta)', hidden.every((d) => d === 'none'), JSON.stringify(hidden));
    // Intenta apuntar sin permiso
    await p.fill('#mi', '15'); await p.click('[data-mcq="Parada"]'); await p.click('#fm button[type=submit]');
    await p.waitForTimeout(800);
    c = await caja();
    ok('9 · sin permiso NO se apunta nada en la caja de Ana (y lo dice)', !/15,00/.test(c) && cloudOf('w1').length === 2 && /solo ver/.test(await p.evaluate(() => document.body.innerText)), c.slice(0, 160));

    // 3 · Cambio directo a Luis (puede apuntar)
    await pick('w2');
    c = await caja();
    ok('10 · ahora Luis: su caja (60 €) y nada de Ana', /USUARIO ACTUAL LUIS PÉREZ ✏️ puedes apuntar por él/.test(await bar()) && /Emisora/.test(c) && /60,00\s€\s*Ingresos/.test(c) && !/Parada|App/.test(c), c.slice(0, 200));
    await p.fill('#mi', '20'); await p.click('[data-mcq="Parada"]'); await p.click('#fm button[type=submit]');
    await until(() => cloudOf('w2').length === 2);
    c = await caja();
    ok('11 · con permiso, apunto 20 € por Luis: va a SU cuenta', cloudOf('w2').some((m) => m.i === 20 && m.c === 'Parada') && /80,00\s€\s*Ingresos/.test(c), JSON.stringify(cloudOf('w2').map((m) => m.i)));
    ok('12 · …y su marca de versión cambia (su app lo recogerá)', store.db.get('users/w2/data/meta').ts > 1);
    // Intenta borrar lo que Luis ya tenía
    await p.evaluate(() => { const x = [...document.querySelectorAll('#lm .it')].find((d) => /Emisora/.test(d.innerText)); x.querySelector('[data-dm]').click(); });
    await p.waitForTimeout(800);
    c = await caja();
    ok('13 · lo que Luis ya tenía NO se borra desde aquí (solo él puede)', /Emisora/.test(c) && cloudOf('w2').some((m) => m.id === 'b1'), c.slice(0, 160));

    // 4 · Volver a mi perfil: lo mío intacto
    await p.click('#perfilbar [data-pf=""]');
    await p.waitForTimeout(800);
    c = await caja();
    ok('14 · «Mi perfil»: vuelvo a lo mío (la barra naranja desaparece) con mis 100 € (ni Ana ni Luis)', (await bar()) === '' && /100,00/.test(c) && !/Parada|Emisora/.test(c), c.slice(0, 160));
    ok('15 · lo mío en el móvil, exactamente igual que antes de cambiar', JSON.parse(await p.evaluate(() => localStorage.getItem('cajaTransfer'))).mov.map((m) => m.id).join() === JSON.parse(mine0).mov.map((m) => m.id).join());
    await sleep(2500);
    const myCloud = cloudOf('tit');
    ok('16 · y en mi cuenta de la nube solo lo mío (nada de los trabajadores)', myCloud.length === 1 && myCloud[0].id === 't1', JSON.stringify(myCloud.map((m) => m.id)));
    ok('17 · Ana sigue con lo suyo (2 apuntes, sin los 15 € que no se apuntaron)', cloudOf('w1').length === 2);

    // 5 · Varias vueltas seguidas: cada uno conserva lo suyo
    const seen = [];
    for (const u of ['w1', 'w2', '', 'w1', '']) {
      await pick(u);
      const t = await caja();
      seen.push((/85,00\s€\s*Ingresos/.test(t) ? 'Ana' : /80,00\s€\s*Ingresos/.test(t) ? 'Luis' : /100,00\s€\s*Ingresos/.test(t) ? 'Yo' : '?'));
    }
    ok('18 · cambiando varias veces (Ana, Luis, yo, Ana, yo) cada uno conserva sus cifras', seen.join() === 'Ana,Luis,Yo,Ana,Yo', seen.join());

    // 6 · Luis, en su móvil, ve lo que apunté por él (junto con lo suyo)
    const L = await device(browser, app, store, { uid: 'w2', email: 'luis@ejemplo.com', verified: true, local: base('Luis', [inc('b1', 60, 'tarjeta', 'Emisora')]) });
    await ready(L);
    await until(async () => (await L.page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.length)) === 2, 10000);
    ok('19 · en el móvil de Luis aparecen sus 60 € y los 20 € apuntados por el titular', (await L.page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.map((m) => m.i).sort((a, b) => a - b).join())) === '20,60');
    ok('20 · Luis (trabajador) no tiene selector: solo es él', !(await L.page.evaluate(() => { const b = document.querySelector('#perfilbar'); return b && !b.hidden; })));

    // 7 · Permisos de lo que ve el trabajador en su app (desde el selector → Gestionar permisos)
    await openSel();
    await p.waitForSelector('.bsheet [data-pfgo="perm"]');
    await p.click('.bsheet [data-pfgo="perm"]');
    await p.waitForSelector('#eq [data-eqpm="w1"]', { timeout: 10000 });
    await p.click('#eq [data-eqpm="w1"]');
    await p.waitForSelector('.bsheet [data-pmk="fac"]');
    await p.uncheck('.bsheet [data-pmk="fac"]');
    await p.click('#eqpmsave');
    await until(() => (store.db.get('equipos/tit/miembros/w1').pm || {}).fac === false);
    ok('21 · el titular quita «Facturas» a Ana', store.db.get('equipos/tit/miembros/w1').pm.fac === false && store.db.get('equipos/tit/miembros/w1').pm.apuntar === false);
    const A = await device(browser, app, store, { uid: 'w1', email: 'ana@ejemplo.com', verified: true, local: base('Ana', [inc('a1', 50, 'efectivo', 'Parada'), inc('a2', 35, 'tarjeta', 'App')]) });
    await ready(A);
    await until(() => A.page.evaluate(() => document.body.classList.contains('sin-fac')), 8000);
    const fa = await A.page.evaluate(() => getComputedStyle(document.querySelector('.mas-list [data-v="fa"]')).display);
    ok('22 · en la app de Ana ya no sale Facturas; lo demás sí', fa === 'none' && (await A.page.evaluate(() => getComputedStyle(document.querySelector('.tabs [data-v="hoy"]')).display)) !== 'none');

    // 7b · Le doy el permiso MIENTRAS le estoy viendo: se aplica al momento (sin volver a elegirle)
    await pick('w1');
    ok('22b · viendo a Ana: «solo ver»', /ANA GARCÍA 👁️ solo ver/.test(await bar()), await bar());
    await p.click('#perfilbtn'); await p.waitForSelector('.bsheet [data-pfgo="perm"]'); await p.click('.bsheet [data-pfgo="perm"]');
    await p.waitForSelector('#eq [data-eqpm="w1"]', { timeout: 10000 });
    await p.click('#eq [data-eqpm="w1"]');
    await p.waitForSelector('.bsheet [data-pmk="apuntar"]');
    await p.check('.bsheet [data-pmk="apuntar"]', { force: true });
    await p.click('#eqpmsave');
    await until(async () => /ANA GARCÍA ✏️ puedes apuntar por él/.test(await bar()));
    ok('22c · al guardar el permiso, la barra pasa a «puedes apuntar» sin volver a elegirla', /ANA GARCÍA ✏️ puedes apuntar por él/.test(await bar()), await bar());
    await caja();
    await p.fill('#mi', '15'); await p.click('[data-mcq="App"]'); await p.click('#fm button[type=submit]');
    await until(() => cloudOf('w1').length === 3);
    ok('22d · y ya apunta en la caja de Ana', cloudOf('w1').some((m) => m.i === 15 && m.c === 'App'), JSON.stringify(cloudOf('w1').map((m) => m.i)));
    await p.click('#perfilbar [data-pf=""]');
    await p.waitForTimeout(600);

    // 8 · Cerrar y abrir la app del titular: todo en su sitio
    await p.reload(); await p.waitForTimeout(2500);
    c = await caja();
    ok('23 · al volver a abrir, el titular está en SU perfil con sus datos', (await bar()) === '' && /100,00/.test(c));
    ok('24 · sin errores en ninguna app', ![T, L, A].some((d) => d.page.errors.length), [T, L, A].map((d) => d.page.errors.join(' | ')).join(' / '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
