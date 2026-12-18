// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Primer uso guiado: a un conductor nuevo (sin ningún dato) le deja la app lista en 5 pasos:
// taxi o VTC → nombre y licencia → su coche y matrícula → objetivo diario → ¡listo!
// Guarda en los mismos campos de siempre (cfg.nom, cfg.lic, cfg.veh, cfg.coche, cfg.mat, cfg.objDia).
// Se puede saltar en cualquier paso y, si se cierra a medias, sigue donde lo dejó.
// Quien ya usa la app (tiene nombre o algún apunte) no lo ve nunca.

import { $, onClick, toast } from './dom.js';
import { CARS, carImg, openGarage } from './garaje.js';
import { S, hasLocalData, save } from './store.js';
import { LEGAL_VERSION } from './legal.js';
import { currentProfile } from './perfil.js';
import { esc } from './utils.js';

const DONE = 'primerUso';
const STEP = 'primerUsoPaso';
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };

let after = () => {};
let kind = 'taxi';

const R = '<svg viewBox="0 0 100 82" aria-hidden="true"><defs><linearGradient id="puR" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#bfe6ff"/><stop offset="1" stop-color="#5fb0ff"/></linearGradient></defs><path transform="skewX(-10) translate(12 0)" d="M16 6 H62 Q87 6 87 28 Q87 44 71 49.5 L90 74 H66 L50.5 52 H37 L32 74 H8 Z M41 21 L38 37 H60 Q68.5 37 68.5 28.5 Q68.5 21 60 21 Z" fill="url(#puR)" fill-rule="evenodd"/><path d="M4 70 L96 46" stroke="#22e3d3" stroke-width="3" stroke-linecap="round"/></svg>';

/** ¿Hay que enseñarlo? Solo a quien empieza de cero (y ya aceptó las condiciones). */
export function needsOnboarding() {
  if (get(DONE) || currentProfile() || hasLocalData()) return false;
  // En las pruebas automáticas (navegador controlado) no sale, salvo en la suya propia: así no tapa las demás
  if (navigator.webdriver && !get('primerUsoPrueba')) return false;
  return !!(S.cfg.legal && S.cfg.legal.v >= LEGAL_VERSION);
}

function step() {
  return Math.min(5, Math.max(1, +get(STEP) || 1));
}

function body(n) {
  const c = S.cfg;
  if (n === 1) {
    return '<div class="pu-hero"><span class="pu-tile pu-big">' + R + '</span><h1>Bienvenido a <b>Rutivo</b></h1><p>Tu caja, tus servicios y tu coche, en un solo sitio. Lo dejamos listo en 1 minuto.</p></div>' +
      '<p class="pu-q">¿Con qué trabajas?</p><div class="pu-two">' +
      [['taxi', '🚕', 'Taxi', 'Licencia de taxi'], ['vtc', '🚘', 'VTC', 'Vehículo con conductor']].map(([k, ic, t, s]) =>
        '<button type="button" class="pu-opt' + (kind === k ? ' on' : '') + '" data-pukind="' + k + '" aria-pressed="' + (kind === k) + '"><span>' + ic + '</span><b>' + t + '</b><small>' + s + '</small></button>').join('') + '</div>';
  }
  if (n === 2) {
    return '<p class="pu-h">Tus datos</p><p class="pu-sub">Así saldrás en tus facturas y en el enlace que le mandas al cliente.</p>' +
      '<label class="pu-l" for="punom">Nombre para las facturas</label><input id="punom" autocomplete="organization" placeholder="Ej.: TAXI MALAGA o tu nombre" value="' + esc(c.nom || '') + '">' +
      '<label class="pu-l" for="pulic">Licencia (opcional)</label><input id="pulic" placeholder="Ej.: LM1274" value="' + esc(c.lic || '') + '">';
  }
  if (n === 3) {
    const cur = c.veh && c.veh.id;
    return '<p class="pu-h">Elige tu coche</p><p class="pu-sub">Saldrá de fondo en tu Inicio y en el enlace del cliente.</p><div class="pu-grid">' +
      CARS.filter((x) => x.kind === kind).map((x) => '<button type="button" class="pu-car' + (cur === x.id ? ' on' : '') + '" data-pucar="' + x.id + '"><img src="' + carImg(x.id, true) + '" alt="" loading="lazy" decoding="async" width="480" height="270"><b>' + esc(x.name) + '</b></button>').join('') +
      '</div><button type="button" class="pu-link" data-puown>📷 Mi coche no está: subir foto</button>' +
      '<label class="pu-l" for="pumat">Matrícula</label><input id="pumat" autocapitalize="characters" placeholder="Ej.: 1234 ABC" value="' + esc(c.mat || '') + '">';
  }
  if (n === 4) {
    const g = +c.objDia || 0;
    return '<p class="pu-h">Tu objetivo diario</p><p class="pu-sub">Lo que quieres ganar limpio cada día. En el Inicio, un coche de neón avanzará hasta la meta.</p>' +
      '<div class="pu-chips">' + [100, 150, 200].map((v) => '<button type="button" data-pugoal="' + v + '" class="' + (g === v ? 'on' : '') + '">' + v + ' €</button>').join('') +
      '<button type="button" data-pugoal="otro" class="' + (g && ![100, 150, 200].includes(g) ? 'on' : '') + '">Otro</button></div>' +
      '<input id="pugoal" type="number" inputmode="numeric" min="1" placeholder="Escribe tu objetivo en €" value="' + (g && ![100, 150, 200].includes(g) ? g : '') + '"' + (g && ![100, 150, 200].includes(g) ? '' : ' hidden') + '>' +
      '<p class="pu-sub">Puedes cambiarlo cuando quieras.</p>';
  }
  return '<div class="pu-hero"><div class="pu-ok" aria-hidden="true">✓</div><h1>¡Todo listo!</h1><p>Tu Rutivo ya está preparado. Empieza cuando quieras.</p></div>' +
    '<div class="pu-two"><button type="button" class="pu-go g" data-pugo="turno">⏻ Iniciar turno</button><button type="button" class="pu-go b" data-pugo="apuntar">＋ Apuntar mi primer ingreso</button></div>' +
    '<button type="button" class="pu-link" data-pugo="">Ir a mi Inicio</button>';
}

function paint() {
  const n = step();
  let el = $('#primeruso');
  if (!el) {
    el = document.createElement('div');
    el.id = 'primeruso';
    el.className = 'pu';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Primeros pasos en Rutivo');
    document.body.appendChild(el);
  }
  el.innerHTML = '<div class="pu-top"><span class="pu-tile">' + R + '</span><div class="pu-dots" aria-label="Paso ' + n + ' de 5">' + [1, 2, 3, 4, 5].map((i) => '<i class="' + (i <= n ? 'on' : '') + '"></i>').join('') + '</div>' +
    (n < 5 ? '<button type="button" class="pu-skip" data-puskip>Saltar</button>' : '<span></span>') + '</div>' +
    '<div class="pu-body">' + body(n) + '</div>' +
    (n < 5 ? '<div class="pu-foot">' + (n > 1 ? '<button type="button" class="pu-back" data-puback>‹ Atrás</button>' : '<span></span>') + '<button type="button" class="pu-next" data-punext>' + (n === 4 ? 'Terminar' : 'Siguiente') + ' ›</button></div>' : '');
}

function close() {
  set(DONE, '1');
  set(STEP, null);
  const el = $('#primeruso');
  if (el) el.remove();
  after();
}

/** Guarda lo del paso actual; false si falta algo imprescindible. */
function keep(n) {
  if (n === 2) {
    const nom = ($('#punom').value || '').trim();
    if (!nom) { toast('Escribe tu nombre para las facturas'); $('#punom').focus(); return false; }
    S.cfg.nom = nom;
    S.cfg.lic = ($('#pulic').value || '').trim();
  }
  if (n === 3) S.cfg.mat = ($('#pumat').value || '').trim().toUpperCase();
  if (n === 4) {
    const o = $('#pugoal');
    if (o && !o.hidden) { const v = Math.round(+o.value); if (v > 0) S.cfg.objDia = v; }
  }
  save();
  return true;
}

/** Lo abre si toca (al arrancar y tras cada repintado). */
export function maybeOnboard() {
  if ($('#primeruso') || !needsOnboarding() && !get(STEP)) return;
  if (get(DONE)) return;
  const v = S.cfg.veh;
  if (v && v.k) kind = v.k;
  paint();
}

export function initOnboarding(rerender) {
  after = rerender || after;
  onClick('[data-pukind]', (el) => { kind = el.dataset.pukind; S.cfg.veh = { ...(S.cfg.veh || {}), k: kind }; save(); paint(); });
  onClick('[data-pucar]', (el) => {
    const c = CARS.find((x) => x.id === el.dataset.pucar);
    if (!c) return;
    S.cfg.veh = { id: c.id, k: c.kind };
    S.cfg.coche = c.name + ' ' + (c.kind === 'vtc' ? 'negro' : 'blanco');
    S.cfg.mat = ($('#pumat').value || '').trim().toUpperCase();
    save();
    paint();
  });
  onClick('[data-puown]', () => { S.cfg.mat = ($('#pumat').value || '').trim().toUpperCase(); save(); openGarage(); });
  onClick('[data-pugoal]', (el) => {
    const v = el.dataset.pugoal;
    if (v !== 'otro') { S.cfg.objDia = +v; save(); paint(); return; }
    $$on('[data-pugoal]', el);
    const o = $('#pugoal'); o.hidden = false; o.focus();
  });
  onClick('[data-punext]', () => { const n = step(); if (!keep(n)) return; set(STEP, String(n + 1)); paint(); });
  onClick('[data-puback]', () => { set(STEP, String(Math.max(1, step() - 1))); paint(); });
  onClick('[data-puskip]', () => { const n = step(); if (n === 2 || n === 3 || n === 4) keep(n === 2 && !($('#punom').value || '').trim() ? 0 : n); close(); });
  onClick('[data-pugo]', (el) => {
    const go = el.dataset.pugo;
    close();
    if (go) setTimeout(() => { const b = $(go === 'turno' ? '[data-inturno="inicio"]' : '[data-inadd]'); if (b) b.click(); }, 300);
  });
}

function $$on(sel, on) {
  document.querySelectorAll(sel).forEach((b) => b.classList.toggle('on', b === on));
}
