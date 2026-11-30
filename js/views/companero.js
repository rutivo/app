// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Ruti en pantalla: cara animada (SVG + CSS, sin WebGL ni librerías, ~3 KB) que refleja el estado
// REAL del asistente (reposo, escuchando, pensando, hablando, contento) y un anillo con los 8 agentes
// del enjambre. Solo existe dentro del centro de operaciones: no aparece en la pantalla principal.
// Las animaciones son CSS (las para el navegador si la pantalla no se ve) y respetan «reducir movimiento».
import { AGENTS } from '../enjambre.js';
import { nudge, prefs } from '../companero.js';
import { save, S } from '../store.js';
import { esc } from '../utils.js';

/** La cara: casco con visor, ojos que parpadean y miran, boca que habla, halo que escucha. */
export function faceSVG(cls = '') {
  return '<svg class="cp-face ' + cls + '" viewBox="0 0 200 200" aria-hidden="true">' +
    '<defs><radialGradient id="cpg" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#1d3b7a"/><stop offset="1" stop-color="#0a1633"/></radialGradient>' +
    '<linearGradient id="cpv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#03122a"/><stop offset="1" stop-color="#071d3f"/></linearGradient></defs>' +
    '<circle class="cp-halo" cx="100" cy="100" r="92"/><circle class="cp-halo h2" cx="100" cy="100" r="92"/>' +
    '<g class="cp-float">' +
    '<rect class="cp-head" x="34" y="38" width="132" height="124" rx="54" fill="url(#cpg)"/>' +
    '<rect class="cp-visor" x="50" y="68" width="100" height="58" rx="29" fill="url(#cpv)"/>' +
    '<g class="cp-eyes"><g class="cp-eye l"><rect x="68" y="84" width="22" height="26" rx="11"/><circle class="cp-glint" cx="83" cy="91" r="3"/></g>' +
    '<g class="cp-eye r"><rect x="110" y="84" width="22" height="26" rx="11"/><circle class="cp-glint" cx="125" cy="91" r="3"/></g></g>' +
    '<path class="cp-mouth m0" d="M84 140 Q100 148 116 140"/><path class="cp-mouth m1" d="M88 141 L112 141"/><path class="cp-mouth m2" d="M80 136 Q100 156 120 136"/>' +
    '<g class="cp-talk">' + [86, 93, 100, 107, 114].map((x, i) => '<rect x="' + (x - 2) + '" y="134" width="4" height="12" rx="2" style="--d:' + (i * 0.11).toFixed(2) + 's"/>').join('') + '</g>' +
    '<g class="cp-dots"><circle cx="150" cy="52" r="4"/><circle cx="162" cy="40" r="5"/><circle cx="176" cy="26" r="6"/></g>' +
    '<circle class="cp-ant" cx="100" cy="30" r="6"/><line class="cp-antl" x1="100" y1="36" x2="100" y2="40"/>' +
    '</g></svg>';
}

/** Anillo con los 8 agentes: cada punto con su estado real (trabajando, completado, esperando, error). */
export function ringHTML(sw) {
  return '<div class="cp-ring" aria-hidden="true">' + AGENTS.map((a, i) => {
    const st = sw && sw.agents[a.id] ? sw.agents[a.id].state : 'disponible';
    return '<i class="' + st + '" style="--a:' + (i * 45) + 'deg" title="' + esc(a.name) + '"></i>';
  }).join('') + '</div>';
}

/** Bloque de Ruti en el centro de operaciones (en lugar de los robots; se puede minimizar u ocultar). */
export function dockHTML(sw, busy, line, min = false) {
  const p = prefs(S.cfg);
  const mood = busy ? 'thinking' : 'idle';
  return '<div class="cp-dock' + (min ? ' min' : '') + '" data-state="' + mood + '">' +
    '<button type="button" class="cp-who" data-cptalk aria-label="Hablar con ' + esc(p.name) + '">' + faceSVG() + ringHTML(sw) + '</button>' +
    '<div class="cp-side"><b>' + esc(p.name) + '</b><small class="cp-line">' + esc(line) + '</small>' +
    '<div class="cp-btns"><button type="button" class="small-btn" data-cptalk>🎙️ Hablar con ' + esc(p.name) + '</button>' +
    '<button type="button" class="small-btn sec" data-cpmin aria-label="' + (min ? 'Ampliar' : 'Minimizar') + '">' + (min ? '⤢' : '⤡') + '</button>' +
    '<button type="button" class="small-btn sec" data-cphide aria-label="Ocultar a ' + esc(p.name) + '">Ocultar</button></div></div></div>';
}

/** Actualiza estado y anillo de un bloque ya pintado (sin rehacer la cara: no corta animaciones). */
export function syncDock(root, sw, busy, line) {
  const d = root && root.querySelector('.cp-dock');
  if (!d) return false;
  d.dataset.state = busy ? 'thinking' : 'idle';
  const ring = d.querySelector('.cp-ring');
  if (ring) AGENTS.forEach((a, i) => { const el = ring.children[i]; if (el) el.className = sw.agents[a.id].state; });
  const l = d.querySelector('.cp-line');
  if (l) l.textContent = line;
  // El nombre puede haber cambiado hablando con él («te voy a llamar…»)
  const name = prefs(S.cfg).name;
  const b = d.querySelector('.cp-side > b');
  if (b && b.textContent !== name) {
    b.textContent = name;
    const talk = d.querySelector('.cp-btns [data-cptalk]');
    if (talk) talk.textContent = '🎙️ Hablar con ' + name;
    for (const el of d.querySelectorAll('[data-cptalk]')) el.setAttribute('aria-label', 'Hablar con ' + name);
  }
  return true;
}

// ---------- iniciativa ----------
let lastNudge = 0;
/** Un aviso útil (o nada). Lo anota para no repetirlo hoy; conserva solo los avisos de hoy. */
export function takeNudge(approved, now = new Date()) {
  const n = nudge(S, now, approved, lastNudge);
  if (!n) return null;
  lastNudge = now.getTime();
  const old = (S.cfg.cp && S.cfg.cp.nudges) || {};
  const kept = Object.fromEntries(Object.entries(old).filter(([, d]) => d === localDay(now)));
  S.cfg.cp = { ...(S.cfg.cp || {}), nudges: { ...kept, [n.id]: localDay(now) } };
  save();
  return n;
}
const localDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/** Guarda preferencias del compañero (nombre, respuestas cortas, oculto…). */
export function setPrefs(patch) {
  S.cfg.cp = { ...(S.cfg.cp || {}), ...patch };
  save();
}
