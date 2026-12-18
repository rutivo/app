// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Service worker: la app se abre al instante y funciona sin conexión.
//
// Estrategia «primero lo guardado»: cada versión de la app se guarda completa en
// el móvil (caché con el nombre de la versión) y se abre desde ahí, sin esperar a
// internet. Por detrás, el navegador mira si hay un sw.js nuevo; si lo hay, el
// nuevo descarga la versión entera, la activa y la página se recarga (si se
// acaba de abrir) o muestra «Nueva versión · Actualizar» (ver js/actualizar.js).
//
// VERSION es la huella de todos los archivos de FILES: si cambia cualquiera,
// hay que regenerarla con `npm run version` (las pruebas fallan si no).
const VERSION = '23c78ed978bc';
const CACHE = 'rutivo-' + VERSION;
// Huella de cada archivo (la genera `npm run version`): al actualizar, lo que no ha cambiado se
// reutiliza de la versión anterior guardada en el móvil y solo se descarga lo nuevo.
const HASHES = {"./":"caea6471cf266a5c","./bienvenida.html":"cf7c0659b39074e8","./cliente.html":"8eb6b1bfc36d3726","./css/styles.css":"de8a0c99cb1ef441","./fonts/manrope-latin-ext.woff2":"2f7335119075b207","./fonts/manrope-latin.woff2":"8c2def024c1bf31a","./icon-192.png":"6eccd8a04be2a4f2","./icon-512.png":"641d600b6af443a8","./icon-maskable-512.png":"72c02a84bf690f90","./img/fondo-noche.webp":"b38a1d0245bf6a46","./img/web/app-cliente.jpg":"34cc4ab1cf746990","./img/web/app-garage.jpg":"ff5d4b5430277a1e","./img/web/app-hoy.jpg":"5e5604c662b30f18","./img/web/app-inicio.jpg":"42b620e6920e4275","./img/web/compartir2.jpg":"42a92741e45bd7f5","./index.html":"caea6471cf266a5c","./js/actualizar.js":"b8b5188ceb0f9ad1","./js/agency.js":"9fb8966c4782f134","./js/asistente.js":"5261f56fbce04897","./js/backend/claude.js":"8c9f41dac0358311","./js/backend/firebase.js":"641ff1d6639157ca","./js/bloqueo.js":"34d444270f1928b7","./js/calendario.js":"ac0bea9a08fb0ffb","./js/cifrado.js":"def1f15c6d47a0f1","./js/cliente.js":"d48492ad66dae2e1","./js/cloud.js":"018aaadbce671341","./js/companero.js":"ec74bed01d3cb824","./js/compensa.js":"db7802cca5a38ace","./js/config.js":"fd3297518ea88fa2","./js/datosFuera.js":"1c60dbcf39c2fcd8","./js/despertar.js":"7a7e8fdab5d121d3","./js/dom.js":"d792ea54ad1196bf","./js/enjambre.js":"78433dfeec3cb2c0","./js/enjambreComandos.js":"369868e7ffbbb2f0","./js/enlace.js":"dd3e5b4843167224","./js/equipo.js":"543429ba5de21ae8","./js/facturaLegal.js":"d8ef87062d59e6ff","./js/flight.js":"bae4dd6afcaab8be","./js/flightStatus.js":"5b748bd5c689a723","./js/fotos.js":"e2a78064b4a86311","./js/fuelPack.js":"c084cddabe13ed19","./js/fuelReceipt.js":"dd4f968bc9487f60","./js/garaje.js":"ce409005db620436","./js/graficas.js":"2ef4f8ed7f85925c","./js/i18n.js":"3ee74899bbfd19ec","./js/ia.js":"153df24e8f2e48ef","./js/jornada.js":"4ad3e2dee8d0b89e","./js/kws.js":"0dd41d1bb6b9cbda","./js/legal.js":"6d41c1d4cb2c6481","./js/localDb.js":"e69ad6e752ad3cc9","./js/logo.js":"624581e528c5666f","./js/main.js":"af7896748d830b1d","./js/mejorJornada.js":"4711b7c52ac2b3a7","./js/mensajes.js":"e4fd02a4b7850546","./js/microfono.js":"1aca7b00cc0b517f","./js/money.js":"3051bc97ee4b9fcb","./js/nav.js":"bda8154effe05a9a","./js/ocr.js":"a6ce08a722a97ec3","./js/oido.js":"4adb7d5c9cd38dd0","./js/oidoWorker.js":"02439fc631e242d6","./js/oportunidades.js":"09717afc1bf7eb9c","./js/panel.js":"81a4c206c279355b","./js/pdfCompat.js":"bd308d4940e12a7f","./js/pdfLib.js":"f6335e3b3e30669a","./js/pdfWorker.mjs":"956c01772a27bed8","./js/perfil.js":"bf25bd0004f202ad","./js/portada.js":"ec496e02b3bdd6c4","./js/primeruso.js":"8edf9ca29e81081c","./js/providerReader.js":"9017bab9cfbca595","./js/push.js":"994cee9ce98c16a7","./js/radar.js":"2ab4b5440beee43e","./js/radarAnalista.js":"e07e82a5abdd4df7","./js/radarSim.js":"ce77382c6ee9fb6d","./js/reminders.js":"eac3ed197c51b776","./js/report.js":"0f2ec3b6d3eb982d","./js/ruta.js":"219c8c380a888106","./js/salida.js":"c57c518e8ebe0ae6","./js/serviceReader.js":"b3c2da668c1f79b3","./js/store.js":"3d50ae10e504b74c","./js/sync/merge.js":"f4a3e95d5143eab7","./js/sync/shards.js":"787258e097fcafff","./js/theme.js":"15a6a42bece1848a","./js/trenes.js":"dfde4ec701839d45","./js/trips.js":"525717f9264ad4ae","./js/turno.js":"ec47154a1e9e4287","./js/utils.js":"a9c71fed37aa6786","./js/views/asistente.js":"03061d4a1a819485","./js/views/bienvenida.js":"c5d9e34a821fc1b5","./js/views/caja.js":"8de576b2537f084c","./js/views/companero.js":"e13310a6dc7c723a","./js/views/compensa.js":"80dea4ef7ea8ee12","./js/views/cuenta.js":"f0215dc550656ce8","./js/views/enjambre.js":"45415dc68c3ee3fe","./js/views/enlace.js":"723023bde74f656c","./js/views/equipo.js":"1655e9aaac818c16","./js/views/facturas.js":"c720faf25b368199","./js/views/fuelPdf.js":"dac7066ec539ea21","./js/views/gasolina.js":"0b45c281f1fe8782","./js/views/gestor.js":"1b7959dcf8c58d84","./js/views/graficas.js":"64c77dff6c26ab6f","./js/views/inicio.js":"beb69cfe2a608821","./js/views/jornada.js":"82a8ed44c6a9285b","./js/views/mensajes.js":"e9690e0bdcf2ad28","./js/views/panel.js":"133e2b1fa687af71","./js/views/proximos.js":"39cbf81089dabaa5","./js/views/radar.js":"a54c2934c315561d","./js/views/selector.js":"dffcec728d05e581","./js/views/tips.js":"83c3513512c40694","./js/views/transfer.js":"109f0ccb4bf1dd20","./js/views/zonas.js":"a80b13bb6542599a","./js/vozAcciones.js":"69e00dbfdf1a7dc6","./js/vozDirecto.js":"acd7cb5e65a1aea0","./js/vozWorklet.js":"22d668068e8e0658","./js/welcome.js":"dcebe929cfd7e53a","./js/zonas.js":"c77f7de526201d9f","./js/zonasCaptura.js":"95b93863e9641c2f","./legal.html":"5342ad34d897d421","./manifest.webmanifest":"481495590c1f6bf0","./rutivo-icon.svg":"7f81c46818beae3e"};
const FILES = [
  './',
  './index.html',
  './legal.html',
  './cliente.html',
  './bienvenida.html',
  './js/portada.js',
  './img/web/app-inicio.jpg',
  './img/web/app-hoy.jpg',
  './img/web/app-garage.jpg',
  './img/web/app-cliente.jpg',
  './img/web/compartir2.jpg',
  './manifest.webmanifest',
  './icon-192.png',
  './img/fondo-noche.webp',
  './icon-512.png',
  './icon-maskable-512.png',
  './rutivo-icon.svg',
  './css/styles.css',
  './fonts/manrope-latin.woff2',
  './fonts/manrope-latin-ext.woff2',
  './js/main.js',
  './js/actualizar.js',
  './js/agency.js',
  './js/asistente.js', './js/ia.js', './js/vozDirecto.js', './js/vozWorklet.js',
  './js/backend/claude.js',
  './js/backend/firebase.js',
  './js/cifrado.js',
  './js/cloud.js',
  './js/cliente.js',
  './js/compensa.js',
  './js/config.js',
  './js/despertar.js',
  './js/dom.js',
  './js/enlace.js',
  './js/garaje.js',
  './js/primeruso.js',
  './js/facturaLegal.js',
  './js/flight.js',
  './js/fotos.js',
  './js/flightStatus.js',
  './js/fuelPack.js',
  './js/fuelReceipt.js',
  './js/i18n.js',
  './js/jornada.js',
  './js/kws.js',
  './js/legal.js',
  './js/localDb.js',
  './js/logo.js',
  './js/microfono.js',
  './js/money.js',
  './js/ocr.js',
  './js/oido.js',
  './js/oidoWorker.js',
  './js/pdfCompat.js',
  './js/pdfLib.js',
  './js/pdfWorker.mjs',
  './js/providerReader.js',
  './js/push.js',
  './js/reminders.js',
  './js/serviceReader.js',
  './js/report.js',
  './js/ruta.js',
  './js/salida.js',
  './js/store.js',
  './js/sync/merge.js',
  './js/sync/shards.js',
  './js/theme.js',
  './js/trips.js',
  './js/turno.js', './js/oportunidades.js', './js/datosFuera.js', './js/trenes.js', './js/equipo.js', './js/views/equipo.js', './js/perfil.js', './js/views/selector.js',
  './js/utils.js',
  './js/vozAcciones.js',
  './js/bloqueo.js',
  './js/views/asistente.js',
  './js/views/bienvenida.js',
  './js/views/caja.js',
  './js/views/compensa.js',
  './js/views/cuenta.js',
  './js/views/enlace.js',
  './js/views/facturas.js',
  './js/views/fuelPdf.js',
  './js/views/gasolina.js',
  './js/views/graficas.js',
  './js/graficas.js',
  './js/views/gestor.js',
  './js/views/jornada.js',
  './js/panel.js',
  './js/views/panel.js',
  './js/views/radar.js',
  './js/views/enjambre.js',
  './js/enjambre.js',
  './js/enjambreComandos.js',
  './js/zonas.js',
  './js/zonasCaptura.js',
  './js/calendario.js',
  './js/mejorJornada.js',
  './js/companero.js',
  './js/nav.js',
  './js/views/inicio.js',
  './js/views/companero.js',
  './js/views/zonas.js',
  './js/radar.js',
  './js/radarAnalista.js',
  './js/radarSim.js',
  './js/views/proximos.js',
  './js/views/tips.js',
  './js/views/transfer.js',
  './js/welcome.js',
  './js/mensajes.js',
  './js/views/mensajes.js',
];

const sha16 = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 16);

// Huella de los archivos descargados (la misma cuenta que scripts/version-sw.mjs)
async function fingerprint(entries) {
  const enc = new TextEncoder();
  const parts = [];
  for (const [f, buf] of [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) parts.push(enc.encode(f + '\0'), new Uint8Array(buf), enc.encode('\0'));
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', all));
  return [...hash].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

self.addEventListener('install', (e) => {
  // Se descarga la versión entera, saltándose la caché del navegador, y solo se
  // instala si TODO coincide con la huella (p. ej. no a mitad de una publicación).
  // Si algo falla, sigue la versión anterior y se reintenta en la próxima apertura.
  e.waitUntil((async () => {
    const net = async (f) => {
      const res = await fetch(new Request(f, { cache: 'reload' }));
      if (!res.ok) throw new Error('falta ' + f);
      return [f, res, await res.clone().arrayBuffer()];
    };
    // Versión anterior guardada en el móvil: lo que tenga idéntico (misma huella) no se vuelve a bajar
    const olds = await Promise.all((await caches.keys()).filter((k) => k !== CACHE && k.startsWith('rutivo-')).map((k) => caches.open(k)));
    const reuse = async (f) => {
      if (!HASHES[f]) return null;
      for (const c of olds) {
        const hit = await c.match(f);
        if (!hit || !hit.ok) continue;
        const buf = await hit.arrayBuffer();
        if ((await sha16(buf)) === HASHES[f]) return [f, new Response(buf, { status: 200, headers: hit.headers }), buf];
      }
      return null;
    };
    let got = await Promise.all(FILES.map(async (f) => (await reuse(f).catch(() => null)) || net(f)));
    let print = await fingerprint(got.map(([f, , buf]) => [f, buf]));
    // Si algo reutilizado no cuadrara, se descarga TODO como antes (nunca se instala una versión mezclada)
    if (print !== VERSION) { got = await Promise.all(FILES.map(net)); print = await fingerprint(got.map(([f, , buf]) => [f, buf])); }
    if (print !== VERSION) throw new Error('versión incompleta: ' + print + ' ≠ ' + VERSION);
    const c = await caches.open(CACHE);
    await Promise.all(got.map(([f, res]) => c.put(f, res)));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  // Se borran SOLO las versiones anteriores de la app («rutivo-…» y las antiguas «gestor-transfer-vN»).
  // Lo demás se respeta: p. ej. el reconocedor de voz (~240 MB + ~77 MB, «transformers-cache»),
  // que antes se borraba en cada actualización y había que volver a descargar.
  const ours = (k) => k !== CACHE && (k.startsWith('rutivo-') || k.startsWith('gestor-transfer-'));
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter(ours).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Solo se guardan los archivos de la app y las librerías (con su versión en la
// dirección: no cambian); los mapas y las consultas siempre van a la red.
const KEEP = [self.location.origin, 'https://cdn.jsdelivr.net/npm'];
// Librerías con versión EXACTA en la dirección (motor de voz ~20 MB, lector de tickets…): nunca
// cambian, así que van a una caché aparte que NO se borra al actualizar la app. Antes iban en la
// caché de cada versión y, tras cada actualización, había que volver a descargarlas.
const LIBS = 'librerias-fijas-1';
const FIXED_LIB = /^https:\/\/cdn\.jsdelivr\.net\/npm\/(@[a-z0-9._-]+\/)?[a-z0-9._-]+@v?\d+\.\d+\.\d+(-[a-z0-9.]+)?(_[a-z0-9_]+)?\//i;

async function fromCache(req) {
  const c = await caches.open(FIXED_LIB.test(req.url) ? LIBS : CACHE);
  // Las páginas (index.html, legal.html, './') se buscan sin «?…» (p. ej. ?source=pwa)
  const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    // Solo respuestas completas (200): una descarga cortada o parcial no se guarda
    if (res.status === 200 && (res.type === 'basic' || res.type === 'cors')) c.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    if (req.mode === 'navigate') {
      const page = await c.match('./index.html');
      if (page) return page;
    }
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (!KEEP.some((o) => e.request.url.startsWith(o + '/'))) return;
  if (new URL(e.request.url).pathname.endsWith('/sw.js')) return;
  e.respondWith(fromCache(e.request));
});

// ---------- Notificaciones con la app cerrada (Web Push) ----------
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: 'Rutivo', body: e.data ? e.data.text() : '' };
  }
  const title = String(d.title || 'Rutivo').slice(0, 90);
  e.waitUntil(
    self.registration.showNotification(title, {
      body: String(d.body || '').slice(0, 240),
      tag: String(d.tag || 'rutivo'),
      renotify: true,
      requireInteraction: /Sal ya|cancelado|desviado/.test(title),
      icon: 'icon-192.png',
      badge: 'icon-192.png',
      vibrate: [300, 120, 300, 120, 300],
      data: { url: './' },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope));
      return open ? open.focus() : self.clients.openWindow('./');
    }),
  );
});
