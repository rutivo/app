// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Portada: quien entra en rutivo.es por primera vez (sin datos, sin cuenta en este móvil,
// sin la app instalada y sin un enlace especial) ve antes la presentación (bienvenida.html).
// Al pulsar «Empieza gratis» vuelve aquí con ?empezar=1 y ya no se le enseña más.
// Script clásico y síncrono en el <head>: decide antes de que cargue la app.
(function () {
  try {
    var q = location.search;
    if (/[?&]empezar=1\b/.test(q)) {
      localStorage.setItem('webVista', '1');
      history.replaceState(null, '', location.pathname + location.hash);
      return;
    }
    if (navigator.webdriver && !localStorage.getItem('portadaPrueba')) return; // pruebas automáticas
    var app = window.matchMedia && matchMedia('(display-mode: standalone)').matches;
    if (app || navigator.standalone || q || location.hash) return; // app instalada o enlace con datos
    var conocido = ['webVista', 'legalAcepta', 'cajaTransfer', 'primerUso'].some(function (k) { return localStorage.getItem(k) !== null; });
    if (!conocido) location.replace('bienvenida.html');
  } catch (e) { /* sin almacenamiento: se abre la app directamente */ }
})();
