// Seguridad de la cuenta en la app de verdad (dos móviles con la misma cuenta, Firebase simulado con las
// mismas reglas): historial de actividad, aviso de entrada desde otro dispositivo y «Cerrar sesión en todos
// los dispositivos» (el otro móvil queda fuera y se borra; este sigue dentro). Uso: node tests/e2e/cuenta-segura.e2e.cjs
const { chromium } = require('playwright');
const { createFirestore, serveApp, device } = require('./firebase-falso.cjs');

const res = [];
const ok = (n, c, extra = '') => { res.push(!!c); console.log((c ? 'PASS ' : 'FAIL ') + n + (extra ? ' — ' + extra : '')); };
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const STATE = { mov: [{ id: 'm1', f: TODAY, t: 'in', p: 'efectivo', i: 30, c: 'Carrera' }], srv: [], gas: [], huc: [], prv: [], jor: [], fac: [], cli: {}, cfg: { nom: 'Antonio', iva: 10, legal: { v: 1, at: '2026-11-20' } } };
const fb = (page, fn, arg) => page.evaluate(async ([f, a]) => { const m = await import('/js/backend/firebase.js'); return m[f](a); }, [fn, arg]);
const closeSheets = async (p) => { for (const b of await p.$$('button:has-text("Entendido")')) if (await b.isVisible()) await b.click(); };
const toastText = (p) => p.evaluate(() => [...document.querySelectorAll('.toast, #toast, [role="status"]')].map((e) => e.textContent).join(' | '));

(async () => {
  const app = await serveApp();
  const browser = await chromium.launch();
  try {
    const store = createFirestore();
    const A = await device(browser, app, store, { local: STATE, name: 'A' });
    await A.page.waitForTimeout(2500); await closeSheets(A.page);
    // A ya entró antes (no es su primera vez): así puede avisar de entradas nuevas
    await fb(A.page, 'noteSignIn');
    await A.page.evaluate(() => localStorage.setItem('rutivoAvisoSeg_u1', String(Date.now() - 1000)));
    const B = await device(browser, app, store, { local: STATE, name: 'B' });
    await B.ctx.addInitScript(() => { self.__salidaReal = true; });
    await B.page.waitForTimeout(2500); await closeSheets(B.page);
    await fb(B.page, 'noteSignIn'); // alguien entra con la contraseña en otro móvil
    const segs = [...store.db.keys()].filter((k) => /\/seg\//.test(k));
    ok('1 · cada entrada queda en el historial, sin contraseñas ni tokens (solo hora, tipo, «iPhone · Safari» y un código del dispositivo)', segs.length === 2 && segs.every((k) => { const v = store.db.get(k); return Object.keys(v).sort().join() === 'd,ev,k,t'; }), segs.map((k) => JSON.stringify(store.db.get(k))).join(' '));
    ok('2 · el otro móvil se apunta como «dispositivo nuevo»', segs.some((k) => store.db.get(k).ev === 'nuevo-dispositivo'));

    // A vuelve a abrir la app: le avisa de la entrada desde otro dispositivo
    await A.page.reload(); await A.page.waitForTimeout(4200);
    const t1 = await A.page.evaluate(() => document.body.innerText);
    ok('3 · al abrir, avisa: «Nueva entrada en tu cuenta…» con qué dispositivo', /Nueva entrada en tu cuenta/.test(t1), t1.slice(-240));
    await A.page.reload(); await A.page.waitForTimeout(4200);
    ok('4 · y solo una vez (no molesta cada vez que abres)', !/Nueva entrada en tu cuenta/.test(await A.page.evaluate(() => document.body.innerText)));

    // Mi cuenta → Seguridad → Actividad
    await A.page.click('#acctbtn'); await A.page.waitForTimeout(600);
    await A.page.click('#asecact summary'); await A.page.waitForTimeout(800);
    const act = await A.page.textContent('#asecl');
    ok('5 · «Actividad de la cuenta» enseña las entradas, cuándo y desde qué dispositivo', /Entrada desde un dispositivo nuevo/.test(act) && /este dispositivo/.test(act), act.slice(0, 200));

    // Cerrar sesión en todos: con la contraseña mal, no
    await A.page.click('#asecall summary'); await A.page.waitForTimeout(300);
    await A.page.fill('#asecpw', 'mala');
    await A.page.click('#asecgo'); await A.page.click('#asecgo'); await A.page.waitForTimeout(700);
    ok('6 · con la contraseña incorrecta no hace nada', /incorrectos/.test(await A.page.textContent('#asecerr')) && !store.db.has('users/u1/sec/estado'));
    await A.page.fill('#asecpw', 'buena1234');
    await A.page.click('#asecgo'); await A.page.click('#asecgo'); await A.page.waitForTimeout(900);
    const st = store.db.get('users/u1/sec/estado');
    ok('7 · con la contraseña buena: queda anotado desde cuándo valen las sesiones', st && Number.isInteger(st.nb) && st.nb > 1000, JSON.stringify(st));

    // El móvil B (sesión anterior) ya no puede leer ni escribir nada en la nube
    const denied = await B.page.evaluate(async () => { const m = await import('/js/backend/firebase.js'); try { await m.userStore('u1').list(); return false; } catch (e) { return e.code; } });
    ok('8 · la sesión del otro móvil queda anulada EN EL SERVIDOR (no puede leer los datos)', denied === 'permission-denied', String(denied));
    // B abre la app: se da cuenta, sale y borra los datos del móvil
    await B.page.reload();
    const why = await B.page.waitForFunction(() => /Tu sesión se cerró desde otro dispositivo/.test(document.body.innerText), null, { timeout: 12000 }).then(() => true, () => false);
    await B.page.waitForTimeout(500);
    const bState = await B.page.evaluate(() => ({ wall: !!document.querySelector('.auth-wall'), mov: (JSON.parse(localStorage.getItem('cajaTransfer') || '{}').mov || []).length, txt: document.body.innerText }));
    bState.txt = why ? 'Tu sesión se cerró desde otro dispositivo' : bState.txt;
    ok('9 · el otro móvil sale solo y borra los datos del móvil', bState.wall && bState.mov === 0, JSON.stringify({ ...bState, txt: '' }));
    ok('10 · y explica por qué', /Tu sesión se cerró desde otro dispositivo/.test(bState.txt), bState.txt.slice(-200));

    // A sigue dentro y su sincronización funciona
    await A.page.evaluate(() => { const S = JSON.parse(localStorage.getItem('cajaTransfer')); return S; });
    await A.page.click('.tabs button[data-v="hoy"]');
    await A.page.fill('#mi', '12'); await A.page.fill('#mc', 'Tras el cierre');
    await A.page.evaluate(() => document.querySelector('#fm').requestSubmit());
    await A.page.waitForFunction(() => true, null, { timeout: 100 });
    await A.page.waitForTimeout(2500);
    const up = [...store.db.entries()].some(([k, v]) => /users\/u1\/data\/mov-/.test(k) && String(v.j || '').includes('Tras el cierre'));
    ok('11 · este móvil sigue dentro y lo nuevo se sube a la nube como siempre', up);
    ok('12 · el historial apunta el cierre en todos los dispositivos', [...store.db.keys()].some((k) => /\/seg\//.test(k) && store.db.get(k).ev === 'cierre-global'));
    ok('13 · sin errores en las páginas', !A.page.errors.length && !B.page.errors.length, [...A.page.errors, ...B.page.errors].join(' | ').slice(0, 200));
    await A.ctx.close(); await B.ctx.close();
  } finally {
    await browser.close();
    app.server.close();
  }
  console.log(res.filter(Boolean).length + '/' + res.length + ' passed');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
