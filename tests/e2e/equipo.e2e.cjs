// EQUIPO en la app de verdad (tres móviles con la nube simulada y las mismas reglas que firestore.rules):
// el titular invita a dos trabajadores por email, cada uno acepta en SU cuenta y apunta su facturación;
// el titular ve lo de cada uno y el total; cada trabajador solo lo suyo; desactivar, volver a entrar y
// eliminar. Uso: node tests/e2e/equipo.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const base = (nom) => ({ mov: [], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom, legal: { v: 1, at: '2026-11-20' } } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(150); } return false; };

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const store = createFirestore();
    const ready = async (d) => { await d.page.waitForTimeout(2500); for (const b of await d.page.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click(); };
    const toEquipo = async (page) => {
      await page.evaluate(() => document.querySelector('.tabs [data-v="mas"]').click());
      await page.waitForTimeout(200);
      await page.evaluate(() => document.querySelector('.mas-list [data-v="eq"]').click());
      await page.waitForFunction(() => { const t = document.querySelector('#eq').innerText; return t && !/Cargando/.test(t); }, null, { timeout: 8000 });
      await page.waitForTimeout(400);
    };
    const eqText = (page) => page.evaluate(() => document.querySelector('#eq').innerText.replace(/\s+/g, ' '));
    const invite = async (page, n, a, e) => {
      await page.evaluate(() => { const d = document.querySelector('#eqadd'); if (d) d.open = true; });
      await page.fill('#eqn', n); await page.fill('#eqap', a); await page.fill('#eqmail', e);
      await page.evaluate(() => document.querySelector('#eqform').requestSubmit());
      await page.waitForSelector('.bsheet #eqmailto', { timeout: 8000 });
      const mail = decodeURIComponent(await page.getAttribute('.bsheet #eqmailto', 'href'));
      for (const b of await page.$$('.bsheet [data-close]')) if (await b.isVisible()) await b.click();
      await page.waitForTimeout(500);
      return mail;
    };
    const cobra = async (page, euros, pago, concepto) => {
      await page.evaluate(() => document.querySelector('.tabs [data-v="hoy"]').click());
      await page.waitForTimeout(250);
      await page.evaluate((id) => { document.querySelector(id).checked = true; }, pago === 'tarjeta' ? '#p2' : '#p1');
      await page.fill('#mi', String(euros));
      await page.click('[data-mcq="' + concepto + '"]');
      await page.click('#fm button[type=submit]');
      await page.waitForTimeout(250);
    };

    // 1 · Cuenta principal (titular)
    const T = await device(browser, app, store, { uid: 'tit', email: 'titular@ejemplo.com', verified: true, local: base('Alejandro') });
    await ready(T);
    await toEquipo(T.page);
    ok('1 · el titular abre Más → Equipo (sin trabajadores todavía)', /Añade a tus trabajadores/.test(await eqText(T.page)) && (await T.page.isVisible('#eqform')));

    // 2 · Añade dos trabajadores (invitación por email)
    const mailAna = await invite(T.page, 'Ana', 'García', 'Ana@Ejemplo.com');
    const mailLuis = await invite(T.page, 'Luis', 'Pérez', 'luis@ejemplo.com');
    const codeOf = (m) => (/#equipo=([A-Za-z0-9]{24})/.exec(m) || [])[1];
    ok('2 · invitación por email: mensaje con el enlace, el email (en minúsculas) y la caducidad', /^mailto:ana@ejemplo\.com\?subject=Invitación/.test(mailAna) && !!codeOf(mailAna) && /Entra o crea tu cuenta con este email: ana@ejemplo\.com/.test(mailAna) && /caduca el/.test(mailAna), mailAna.slice(0, 160));
    let t = await eqText(T.page);
    ok('3 · las dos invitaciones salen como pendientes', /⏳ Ana García ana@ejemplo\.com · pendiente/.test(t) && /⏳ Luis Pérez luis@ejemplo\.com · pendiente/.test(t), t.slice(-300));
    ok('4 · en la nube: dos invitaciones del titular y nadie en el equipo aún', [...store.db.keys()].filter((k) => k.startsWith('invitaciones/')).length === 2 && ![...store.db.keys()].some((k) => k.startsWith('equipos/')));

    // 2b · «Cambiar de usuario» está en Más aunque nadie haya aceptado aún (y dice quién está pendiente)
    await T.page.evaluate(() => document.querySelector('.tabs [data-v="mas"]').click());
    await T.page.waitForTimeout(300);
    const masItem = await T.page.evaluate(() => { const b = document.querySelector('#masperfil'); return b && !b.hidden ? b.innerText.replace(/\s+/g, ' ') : ''; });
    ok('4b · en Más sale «Cambiar de usuario» aunque aún no haya trabajadores', /Cambiar de usuario/.test(masItem) && /aún sin trabajadores/.test(masItem), masItem);
    await T.page.click('#masperfil');
    await T.page.waitForSelector('.bsheet .pf-list');
    const sel = await T.page.evaluate(() => document.querySelector('.bsheet').innerText.replace(/\s+/g, ' '));
    ok('4c · el selector dice que Ana y Luis están pendientes de aceptar, y deja añadir', /Ana García Invitación pendiente/.test(sel) && /Luis Pérez Invitación pendiente/.test(sel) && /Añadir usuario/.test(sel), sel.slice(0, 260));
    await T.page.click('.bsheet [data-close]');

    // 3 · Cada trabajador, en SU móvil y con SU cuenta, abre el enlace y acepta
    const A = await device(browser, app, store, { uid: 'w1', email: 'ana@ejemplo.com', verified: true, local: base('Ana'), hash: '#equipo=' + codeOf(mailAna) });
    await ready(A);
    await A.page.waitForFunction(() => document.querySelector('#v-eq.on') && /te invita a su equipo/.test(document.querySelector('#eq').innerText), null, { timeout: 10000 }).catch(() => {});
    t = await eqText(A.page);
    ok('5 · Ana abre el enlace: la app la lleva a Equipo con la invitación (y qué verá el titular)', /Alejandro te invita a su equipo/.test(t) && /Como Ana García/.test(t) && /No verá tus facturas/.test(t), t.slice(0, 200));
    ok('6 · el enlace no se queda en la barra del navegador', !A.page.url().includes('equipo='));
    await A.page.click('[data-eq="aceptar"]');
    await until(async () => /Trabajas en el equipo de Alejandro/.test(await eqText(A.page)));
    ok('7 · Ana acepta: ya forma parte del equipo (y la invitación se gasta)', /Trabajas en el equipo de Alejandro/.test(await eqText(A.page)) && store.db.has('equipos/tit/miembros/w1') && !store.db.has('invitaciones/' + codeOf(mailAna)));

    // Luis entra primero y luego abre el enlace robado de Ana: no le sirve
    const L = await device(browser, app, store, { uid: 'w2', email: 'luis@ejemplo.com', verified: true, local: base('Luis'), hash: '#equipo=' + codeOf(mailAna) });
    await ready(L);
    await toEquipo(L.page);
    ok('8 · Luis NO puede usar la invitación de Ana', /Invitación no válida/.test(await eqText(L.page)) && !store.db.has('equipos/tit/miembros/w2'));
    await L.page.click('[data-eq="olvidar"]');
    await L.page.evaluate(() => document.querySelector('.tabs [data-v="in"]').click());
    await L.page.evaluate((c) => { location.hash = 'equipo=' + c; }, codeOf(mailLuis)); // abre SU enlace con la app abierta
    await until(async () => /te invita a su equipo/.test(await eqText(L.page)));
    await L.page.click('[data-eq="aceptar"]');
    await until(async () => store.db.has('equipos/tit/miembros/w2'));
    ok('9 · Luis acepta la suya', store.db.has('equipos/tit/miembros/w2'));

    // 4 · Cada uno apunta SU facturación en SU caja
    await cobra(A.page, 50, 'efectivo', 'Parada');
    await cobra(A.page, 30, 'tarjeta', 'App');
    await cobra(A.page, 5, 'efectivo', 'Propina');
    await cobra(L.page, 60, 'tarjeta', 'Emisora');
    const month = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 7);
    const cloudSum = (uid) => { const d = store.db.get('users/' + uid + '/data/mov-' + month); return d ? JSON.parse(d.j).reduce((s, m) => s + m.i, 0) : 0; };
    await until(() => cloudSum('w1') === 85 && cloudSum('w2') === 60, 15000);
    ok('10 · cada caja se guarda en la cuenta de su trabajador (Ana 85 €, Luis 60 €)', cloudSum('w1') === 85 && cloudSum('w2') === 60, cloudSum('w1') + ' / ' + cloudSum('w2'));

    // 5 · El titular ve a cada uno y el total
    await toEquipo(T.page);
    await T.page.click('[data-eq="actualizar"]');
    await until(async () => /Facturación del equipo/.test(await eqText(T.page)) && /85,00/.test(await eqText(T.page)));
    t = await eqText(T.page);
    ok('11 · el titular ve la facturación del equipo: 145 € (efectivo 55, tarjeta 90, 3 servicios)', /Facturación del equipo 145,00\s€/.test(t) && /55,00\s€ Efectivo/.test(t) && /90,00\s€ Tarjeta/.test(t) && /3 Servicios/.test(t), t.slice(0, 400));
    ok('12 · y la de cada uno, con el que más factura', /Ana García 85,00\s€/.test(t) && /Luis Pérez 60,00\s€/.test(t) && /Mayor facturación: Ana García · 85,00/.test(t));
    ok('13 · gráficas: comparativa (barras) y propinas aparte', (await T.page.$$('.eq-bar')).length === 2 && /5,00\s€ de propinas/.test(t));
    await T.page.selectOption('#eqwho', 'w2');
    await T.page.waitForTimeout(300);
    t = await eqText(T.page);
    ok('14 · filtrar por trabajador: solo Luis (60 €, 1 servicio)', /Facturación de Luis Pérez 60,00\s€/.test(t) && /1 Servicios/.test(t) && !/Ana García 85/.test(t), t.slice(0, 250));
    await T.page.selectOption('#eqwho', '');
    await T.page.click('[data-eqp="hoy"]');
    await until(async () => /Facturación del equipo 145,00/.test(await eqText(T.page)));
    ok('15 · filtro de fechas (Hoy) con el mismo total', /Facturación del equipo 145,00/.test(await eqText(T.page)));
    const own = await T.page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.length);
    ok('16 · nada se mezcla: la caja del titular sigue vacía (lo de sus trabajadores no entra en la suya)', own === 0);

    // 6 · Cada trabajador solo ve lo suyo
    const anaMov = await A.page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.map((m) => m.i).sort());
    ok('17 · Ana solo tiene sus apuntes (50, 30 y 5)', JSON.stringify(anaMov) === '[30,5,50]', JSON.stringify(anaMov));
    t = await eqText(A.page);
    ok('18 · en Equipo, Ana no ve la facturación del equipo ni a Luis', !/Facturación del equipo/.test(t) && !/Luis/.test(t));
    const spy = await A.page.evaluate(async (m) => {
      const fb = await import('/js/backend/firebase.js');
      const tries = [fb.teamWorkerData('w2', ['mov-' + m]), fb.teamMembers().then((x) => x.length ? x : Promise.reject(new Error('vacío'))), fb.teamUpdateMember('w2', { on: false })];
      return (await Promise.allSettled(tries)).map((r) => r.status);
    }, month);
    ok('19 · aunque lo intente por su cuenta (sin pantalla), Ana NO lee la caja de Luis, ni el equipo, ni lo cambia', spy.every((s) => s === 'rejected'), JSON.stringify(spy));
    const forge = await L.page.evaluate(async (m) => {
      const fs = await import('/__sdk_falso/firebase-firestore.js');
      const r = await Promise.allSettled([fs.setDoc(fs.doc({}, 'users', 'w1', 'data', 'mov-' + m), { j: '[]' }), fs.getDoc(fs.doc({}, 'users', 'tit', 'data', 'mov-' + m))]);
      return r.map((x) => x.status);
    }, month);
    ok('20 · Luis NO puede cambiar la caja de Ana ni leer la del titular', forge.every((s) => s === 'rejected') && cloudSum('w1') === 85, JSON.stringify(forge));

    // 7 · Desactivar y volver a activar
    await T.page.click('[data-eqon="w2"]');
    await until(async () => /Facturación del equipo 85,00/.test(await eqText(T.page)));
    t = await eqText(T.page);
    ok('21 · Luis desactivado: no suma y el titular ya no lee sus datos', /Facturación del equipo 85,00/.test(t) && /Luis Pérez \(inactivo\)/.test(t), t.slice(0, 300));
    await T.page.click('[data-eqon="w2"]');
    await until(async () => /Facturación del equipo 145,00/.test(await eqText(T.page)));
    ok('22 · activado otra vez: vuelve a sumar', /Facturación del equipo 145,00/.test(await eqText(T.page)));

    // 8 · Cerrar sesión y volver a entrar (otro móvil, sin nada guardado): todo sigue
    const T2 = await device(browser, app, store, { uid: 'tit', email: 'titular@ejemplo.com', verified: true, local: null, owner: false });
    await ready(T2);
    await toEquipo(T2.page);
    await until(async () => /Facturación del equipo 145,00/.test(await eqText(T2.page)), 10000);
    ok('23 · el titular vuelve a entrar: equipo y facturación siguen ahí (vienen de la nube)', /Facturación del equipo 145,00/.test(await eqText(T2.page)));
    const A2 = await device(browser, app, store, { uid: 'w1', email: 'ana@ejemplo.com', verified: true, local: null, owner: false });
    await ready(A2);
    await until(async () => (await A2.page.evaluate(() => (JSON.parse(localStorage.getItem('cajaTransfer') || '{"mov":[]}').mov || []).length)) === 3, 10000);
    ok('24 · Ana vuelve a entrar: sus 3 apuntes siguen (y solo los suyos)', (await A2.page.evaluate(() => JSON.parse(localStorage.getItem('cajaTransfer')).mov.length)) === 3);

    // 9 · Eliminar y salir
    const del = await T.page.$('[data-eqdel="w2"]');
    await del.click(); await del.click();
    await until(async () => !store.db.has('equipos/tit/miembros/w2'));
    ok('25 · el titular elimina a Luis (con confirmación); su caja sigue en su cuenta', !store.db.has('equipos/tit/miembros/w2') && cloudSum('w2') === 60);
    await L.page.click('[data-eq="actualizar"]').catch(() => {});
    await toEquipo(L.page);
    ok('26 · Luis ya no aparece en ningún equipo', !/Trabajas en el equipo/.test(await eqText(L.page)));
    await A.page.click('[data-eq="actualizar"]').catch(() => {});
    await toEquipo(A.page);
    const out = await A.page.$('[data-eqsalir="tit"]');
    await out.click(); await out.click();
    await until(async () => !store.db.has('equipos/tit/miembros/w1') && !store.db.has('users/w1/equipo/tit') && !/Trabajas en el equipo/.test(await eqText(A.page)));
    ok('27 · Ana sale del equipo por su cuenta', !store.db.has('equipos/tit/miembros/w1') && !store.db.has('users/w1/equipo/tit'), JSON.stringify([store.db.has('equipos/tit/miembros/w1'), store.db.has('users/w1/equipo/tit'), await eqText(A.page)]));
    ok('28 · sin errores en ninguna de las apps', ![T, A, L, T2, A2].some((d) => d.page.errors.length), [T, A, L, T2, A2].map((d) => d.page.errors.join(' | ')).join(' / '));
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
