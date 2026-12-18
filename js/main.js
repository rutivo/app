// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Punto de entrada: carga los datos, conecta las pantallas y pinta la app.
import { $, $$, onClick, toast } from './dom.js';
import { checkLegal } from './legal.js';
import { renderReminders, scheduleReminders } from './reminders.js';
import { loadLocal, migratePhotos, requestPersistentStorage } from './store.js';
import { initUpdates } from './actualizar.js';
import { initI18n, initLangChoice } from './i18n.js';
import { initTheme, renderThemeChoice } from './theme.js';
import { initLock, isLocked, renderLockSettings } from './bloqueo.js';
import { pauseWake, resumeWake } from './despertar.js';
import { initCaja, renderCaja } from './views/caja.js';
import { initCharts } from './views/graficas.js';
import { accountsEnabled, initAccount, renderAccount, signOutForgotPin } from './views/cuenta.js';
import { cloudEnabled } from './cloud.js';
import * as config from './config.js';
import { initFacturas, renderBrand, renderFacturas, saveBackupFile } from './views/facturas.js';
import { initGasolina, renderGasolina } from './views/gasolina.js';
import { initJornada } from './views/jornada.js';
import { renderPanel } from './views/panel.js';
import { initRadar, renderRadar } from './views/radar.js';
import { closeSwarm, initSwarm, openSwarm, renderSwarm } from './views/enjambre.js';
import { setNav, TAB_OF } from './nav.js';
import { initInicio, renderInicio } from './views/inicio.js';
import { initUpcoming } from './views/proximos.js';
import { closeAssistant, initAssistant } from './views/asistente.js';
import { initTips } from './views/tips.js';
import { initTransfer, renderTransfer } from './views/transfer.js';
import { initEquipo, renderEquipo, showWorkerBilling } from './views/equipo.js';
import { initSelector } from './views/selector.js';
import { initPerfil } from './perfil.js';
import { initGarage } from './garaje.js';
import { initOnboarding, maybeOnboard } from './primeruso.js';

// Seguridad: Rutivo no se deja abrir dentro de otra web (clickjacking: una página
// falsa encima que te hace tocar botones sin darte cuenta). GitHub Pages no deja
// poner la cabecera que lo impide, así que se hace aquí.
if (window.top !== window.self && !window.claude) {
  document.documentElement.innerHTML = '';
  try {
    window.top.location.replace(location.href);
  } catch {
    /* si no deja salir del marco, al menos no se ve nada */
  }
  throw new Error('Rutivo no se puede abrir dentro de otra página');
}

/** Vuelve a pintar todas las pantallas a partir del estado. */
function render() {
  renderBrand();
  renderInicio();
  renderCaja();
  renderTransfer();
  renderGasolina();
  renderFacturas();
  renderPanel();
  renderRadar();
  renderSwarm();
  renderAccount();
  renderThemeChoice();
  renderEquipo();
  renderReminders();
  if (cloudEnabled() || !accountsEnabled()) setTimeout(checkLegal, 800); // con cuenta: cuando ya están sus datos
  setTimeout(maybeOnboard, 1200); // conductor nuevo: primer uso guiado (tras aceptar las condiciones)
  scheduleReminders();
}

let lastTab = 'in';
let lastSv = 'pa'; // dentro de Servicios: la última que usaste (Próximos o Nuevo)

/** Muestra una pantalla ('in', 'hoy', 'ga', 'tr', 'pa', 'an', 'mas', 'fa', 'cu') o una pestaña ('sv' = Servicios). */
function showView(view) {
  if (view === 'sv') view = lastSv;
  if (!TAB_OF[view]) view = 'in';
  if (view === 'tr' || view === 'pa') lastSv = view;
  const tab = TAB_OF[view];
  $$('.tabs button').forEach((t) => t.classList.toggle('on', t.dataset.v === tab));
  $$('.v').forEach((v) => v.classList.toggle('on', v.id === 'v-' + view));
  // Selectores internos (Caja | Gasolina, Próximos | Nuevo): marca el de esta pantalla
  $$('.segnav button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
  $('#acctbtn').classList.toggle('hide', view === 'cu');
  if (view !== 'cu') lastTab = view;
  scrollTo(0, 0);
  render();
  if (view === 'cu') renderLockSettings($('#lockc'));
}

/** Atajos de «Más»: abren la pantalla de siempre en el apartado justo. */
function openMas(what) {
  const focus = (sel, open) => setTimeout(() => { const el = $(sel); if (!el) return; if (open) el.open = true; el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
  if (what === 'prv') { showView('tr'); focus('#pdet', true); return; }
  if (what === 'cmd') { openSwarm('comandos'); return; }
  showView('cu');
  if (what === 'seg') focus('#lockc');
  else if (what === 'logo') focus('#logoed', true);
  else if (what === 'bk') focus('#bkf');
  else if (what === 'legal') focus('#legalok');
}

function initTabs() {
  setNav(showView);
  onClick('.tabs button, .segnav button, .mas-list [data-v]', (el) => showView(el.dataset.v));
  onClick('[data-mas]', (el) => openMas(el.dataset.mas));
  onClick('[data-ango]', (el) => openSwarm(el.dataset.ango));
  $('#acctbtn').onclick = () => showView('cu');
  $('#cuback').onclick = () => showView(lastTab === 'cu' ? 'mas' : lastTab);
  $('#eqback').onclick = () => showView('mas');
  onClick('[data-gotab]', (el) => showView(el.dataset.gotab));
}

/** Icono Rutivo: mantiene sincronizados el icono de Safari y el de inicio. */
function drawFavicon() {
  const apple = new URL('../icon-192.png?v=6', import.meta.url).href;
  const icon = new URL('../rutivo-icon.svg?v=6', import.meta.url).href;
  for (const [rel, href] of [['apple-touch-icon', apple], ['icon', icon]]) {
    let link = document.querySelector('link[rel="' + rel + '"]');
    if (!link) { link = document.createElement('link'); link.rel = rel; document.head.appendChild(link); }
    link.href = href;
  }
}

// Bloqueo con PIN: lo primero, para que no se vea nada antes de desbloquear
initLock({
  onLock: () => { closeAssistant(); closeSwarm(); pauseWake(); },
  onUnlock: () => resumeWake(),
  onForgot: (before) => signOutForgotPin(before),
});
initTheme();
initI18n(); // en inglés, traduce la pantalla (y todo lo que vaya apareciendo)
initLangChoice();
loadLocal();
initTabs();
drawFavicon();
initCaja();
initInicio(render);
initCharts();
initTransfer(render);
initGasolina(render);
initJornada(render);
initFacturas(render);
initRadar();
initSwarm();
initTips(saveBackupFile);
initUpcoming();
// Asistente de voz escondido mientras se mejora (js/config.js → ASSISTANT_ENABLED)
if (config.ASSISTANT_ENABLED !== false) initAssistant(render);
if (isLocked()) pauseWake(); // bloqueada: «Oye Rutivo» no escucha hasta desbloquear
renderLockSettings($('#lockc'));
render();
requestPersistentStorage();
// Fotos antiguas de localStorage → almacén grande (copia primero; ver store.js)
setTimeout(() => migratePhotos().catch(() => {}), 1500);

initUpdates();
// Ordenador: Esc cierra lo que esté abierto encima (panel, factura o asistente)
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || isLocked()) return;
  const sheets = document.querySelectorAll('.bsheet, .pay-sheet, .cartel');
  const top = sheets[sheets.length - 1];
  if (top) { const c = top.querySelector('[data-close], button'); if (c) c.click(); else top.remove(); return; }
  if ($('#invwrap') && $('#invwrap').classList.contains('on')) { $('#cl').click(); return; }
  if (document.querySelector('.siri')) closeAssistant();
});
initEquipo(showView); // antes de la cuenta: una invitación abierta lleva a Equipo al entrar
initPerfil(render);
initGarage(render);
initOnboarding(render);
initSelector(showView, showWorkerBilling);
initAccount(render);
// Móvil sin espacio para guardar: avisar (como mucho una vez cada 10 minutos)
let lastFull = 0;
document.addEventListener('rutivo-sin-espacio', (e) => {
  if (Date.now() - lastFull < 6e5) return;
  lastFull = Date.now();
  toast(e.detail && e.detail.cloud
    ? '⚠️ El móvil no tiene espacio: lo último se guarda solo en tu cuenta. Libera espacio y no cierres la app sin conexión.'
    : '⚠️ El móvil no tiene espacio: lo último NO se ha podido guardar. Libera espacio o haz una copia de seguridad.');
});
