// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Enjambre en pantalla: el mini-enjambre de la Caja y el centro de operaciones.
// Todo lo que se ve sale del motor (js/enjambre.js): estados, mensajes e historial reales.
// Las bolitas de luz solo viajan cuando un agente manda de verdad un mensaje a otro.
import { $, confirmTapTimed, onClick, toast } from '../dom.js';
import { AGENTS, createSwarm, swarmLine } from '../enjambre.js';
import { findCommand, planSteps, triggerProblem, withCommand, withoutCommand } from '../enjambreComandos.js';
import { save, S } from '../store.js';
import { esc, eur, fd, today } from '../utils.js';
import { renderRadar } from './radar.js';
import { faceSVG, ringHTML } from './companero.js';
import { prefs } from '../companero.js';
import { openAssistant } from './asistente.js';
import { bestJourney, homeSummary } from '../mejorJornada.js';
import { afterZones, cachedGeo, initZonas, leaveZonas, paintZonas, zonasHTML, zonesAnswer } from './zonas.js';
import { currentPosition, lastPosition, trafficFactor } from '../ruta.js';
import * as config from '../config.js';
import { goView } from '../nav.js';
import { cachedDatos, loadDatos } from '../datosFuera.js';
import { refreshLive, trainsCardHTML } from '../trenes.js';

// Equipo de agentes a la vista (js/config.js → AGENTS_ENABLED). Escondido: el motor sigue trabajando
// igual (recomendaciones, Zonas, Radar, Ruti), pero sin robots, estados de agentes ni animaciones.
const AGENTS_SHOWN = config.AGENTS_ENABLED !== false;
/** Con los agentes escondidos, el detalle del análisis vive en un solo sitio: la pestaña Análisis. */
function toAnalysis() {
  closeSwarm();
  goView('an');
  setTimeout(() => { const r = document.getElementById('anradar'); if (r && r.scrollIntoView) r.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 60);
}

// Posiciones en el dibujo (el Coordinador en el centro)
const POS = { coordinador: [170, 46], datos: [22, 28], zonas: [60, 64], predictor: [98, 24], rentabilidad: [132, 66], eventos: [210, 66], aprendizaje: [258, 26], supervision: [314, 60] };
const LINKS = [['coordinador', 'datos'], ['coordinador', 'zonas'], ['coordinador', 'predictor'], ['coordinador', 'rentabilidad'], ['coordinador', 'eventos'], ['coordinador', 'aprendizaje'], ['coordinador', 'supervision'],
  ['datos', 'zonas'], ['zonas', 'predictor'], ['predictor', 'aprendizaje'], ['aprendizaje', 'supervision'], ['datos', 'rentabilidad']];
const STATE_TXT = { disponible: 'En espera', trabajando: 'Trabajando', terminado: 'Completado', esperando: 'Esperando datos', error: 'Error', pausado: 'Pausado' };
const KIND_TAG = { datos: ['ok', '✔ comprobado'], rentabilidad: ['ok', '✔ datos reales'], zonas: ['ok', '✔ tus trabajos'], predictor: ['rec', '≈ estimación'], eventos: ['ok', '✔ calendario oficial'], aprendizaje: ['rec', '💡 comprobado'], supervision: ['ok', '✔ revisado'], coordinador: ['', ''] };

const tick = () => new Promise((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => setTimeout(r, 0)) : setTimeout(r, 0)));
const engine = createSwarm({
  onChange: () => paint(),
  onLearn: (learn) => { S.cfg.radar = learn; save(); },
  onMemory: (patch) => { S.cfg.zon = { ...(S.cfg.zon || {}), ...patch }; save(); },
  tick,
});
let lastPos = null;
/** Pausado = el conductor ha desactivado el análisis automático (sigue pudiendo pedirlo). */
export const swarmPaused = () => !!(S.cfg.enj && S.cfg.enj.auto === false);
const shown = (id) => { const st = sw.agents[id].state; return swarmPaused() && (st === 'disponible' || st === 'terminado') ? 'pausado' : st; };
export const swarmPos = () => lastPos;
const sw = engine.sw;
let tab = 'equipo';
let lastLogLen = 0;
let timer = null;
// Comando que se está escribiendo en «Comandos» (se conserva al cambiar de pestaña o al repintar)
const draft = { trig: '', instr: '' };
let proposal = null;
const IDEAS = ['cuánto llevo hoy', 'cuánto llevo esta semana', 'mis servicios más rentables', 'dónde pierdo dinero', 'cómo ahorrar en gasolina', 'cuánto me deben', 'qué servicios tengo mañana', 'analiza todo', 'qué tiempo hace'];

// ---------- dibujo del enjambre ----------
// Cada agente es un mini robot: el mismo modelo, con su color de identificación (pecho y antena).
const ACCENT = { coordinador: '#a78bfa', datos: '#38bdf8', zonas: '#60a5fa', predictor: '#22d3ee', rentabilidad: '#34d399', eventos: '#fbbf24', aprendizaje: '#f472b6', supervision: '#fb923c' };
export const ROBOT =
  '<line class="rb-ant" x1="0" y1="-9" x2="0" y2="-12.5"/><circle class="rb-tip" cy="-13.4" r="1.7"/>' +
  '<rect class="rb-ear" x="-10" y="-5.5" width="2.2" height="5" rx="1"/><rect class="rb-ear" x="7.8" y="-5.5" width="2.2" height="5" rx="1"/>' +
  '<rect class="en-core" x="-8" y="-9" width="16" height="11.5" rx="4"/>' +
  '<rect class="rb-visor" x="-5.8" y="-6.2" width="11.6" height="5.4" rx="2.7"/>' +
  '<g class="rb-eyes"><circle class="rb-eye" cx="-2.5" cy="-3.5" r="1.15"/><circle class="rb-eye" cx="2.5" cy="-3.5" r="1.15"/></g>' +
  '<rect class="rb-scan" x="-0.8" y="-5.6" width="1.6" height="4.2" rx=".8"/>' +
  '<rect class="rb-body" x="-6" y="3.5" width="12" height="7.5" rx="2.6"/><circle class="rb-chest" cy="7.2" r="1.5"/>';

function graph(big) {
  const busy = (id) => sw.agents[id].state === 'trabajando';
  const link = ([a, b]) => '<line class="' + (busy(a) || busy(b) ? 'live' : '') + '" x1="' + POS[a][0] + '" y1="' + POS[a][1] + '" x2="' + POS[b][0] + '" y2="' + POS[b][1] + '" data-l="' + a + '-' + b + '"/>';
  const node = (a, i) => {
    const [x, y] = POS[a.id];
    const st = shown(a.id);
    const boss = a.id === 'coordinador';
    const s = (boss ? 1.2 : 0.95) * (big ? 1.15 : 1);
    // .en-f: flotación suave en espera (cada agente a su ritmo). El trabajo real se ve con .trabajando
    return '<g class="en-n ' + st + '" data-ag="' + a.id + '" transform="translate(' + x + ' ' + y + ')" style="--ac:' + ACCENT[a.id] + '"><g class="en-f" style="animation-delay:-' + (i * 0.7).toFixed(1) + 's">' +
      (boss ? '<circle class="en-orbit" r="20"/>' : '') +
      '<circle class="en-halo" r="' + (boss ? 17 : 14) + '"/>' +
      '<g transform="scale(' + s + ')">' + ROBOT + '</g>' +
      (big ? '<text y="' + (boss ? 26 : 22) + '">' + esc(a.name) + '</text>' : '') + '</g></g>';
  };
  return '<svg class="en-g' + (big ? ' big' : '') + '" viewBox="0 0 340 ' + (big ? 94 : 80) + '" aria-hidden="true"><g class="en-links">' + LINKS.map(link).join('') + '</g><g class="en-packets"></g>' + AGENTS.map(node).join('') + '</svg>';
}

/** Una bolita de luz de un agente a otro, solo cuando hay un mensaje real. */
function packet(from, to) {
  if (!AGENTS_SHOWN || !POS[from] || !POS[to] || from === to) return;
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const g of document.querySelectorAll('.en-packets')) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const c = document.createElementNS(svgNS, 'circle');
    c.setAttribute('r', '2.6');
    c.setAttribute('class', 'en-p');
    const m = document.createElementNS(svgNS, 'animateMotion');
    m.setAttribute('dur', '0.8s');
    m.setAttribute('fill', 'freeze');
    m.setAttribute('path', 'M' + POS[from].join(',') + ' L' + POS[to].join(','));
    c.appendChild(m);
    g.appendChild(c);
    if (m.beginElement) try { m.beginElement(); } catch { /* sin SMIL: sin bolita */ }
    setTimeout(() => c.remove(), 900);
    const line = g.parentNode.querySelector('[data-l="' + from + '-' + to + '"],[data-l="' + to + '-' + from + '"]');
    if (line) { line.classList.add('hot'); setTimeout(() => line.classList.remove('hot'), 900); }
  }
}

/** Actualiza estados y conexiones de un dibujo ya pintado (sin cortar las bolitas en vuelo). */
function syncGraph(root) {
  for (const a of AGENTS) { const n = root.querySelector('[data-ag="' + a.id + '"]'); if (n) n.setAttribute('class', 'en-n ' + shown(a.id) + (n.classList.contains('just') ? ' just' : '')); }
  for (const [a, b] of LINKS) { const l = root.querySelector('[data-l="' + a + '-' + b + '"]'); if (l) l.classList.toggle('live', sw.agents[a].state === 'trabajando' || sw.agents[b].state === 'trabajando'); }
}

// Destello cuando un agente termina de verdad un trabajo
const prevState = {};
function flashDone() {
  for (const a of AGENTS) {
    const st = sw.agents[a.id].state;
    if (st === 'terminado' && prevState[a.id] === 'trabajando') {
      for (const n of document.querySelectorAll('.en-g [data-ag="' + a.id + '"]')) { n.classList.add('just'); setTimeout(() => n.classList.remove('just'), 900); }
    }
    prevState[a.id] = st;
  }
}

// ---------- Rutivo Predict en la pantalla principal (en el hueco del mini-enjambre) ----------
const eur0 = (v) => (Math.round(v * 100) / 100).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' €';
function recHTML() {
  const top = (sw.approved || [])[0];
  return top ? '<b>💡 ' + esc(top.text) + '</b><small>' + esc(top.why || '') + ' · confianza ' + esc(top.conf) + '</small>'
    : '<b>' + (sw.runs ? '💡 Aún no hay una recomendación fiable' : 'Analizando tus datos…') + '</b><small>' + (sw.runs ? 'Con más días apuntados el equipo podrá recomendarte.' : '') + '</small>';
}
function kpiHTML() {
  // El beneficio de hoy ya está en la tarjeta «Hoy» de arriba: aquí, la semana y el €/hora
  const sum = homeSummary(S, today());
  const ph = sw.results && sw.results.rentabilidad ? sw.results.rentabilidad.p.cur.perHour : null;
  const ch = sum.weekChange;
  return '<span><small>Semana (beneficio)</small><b>' + eur0(sum.week.net) + '</b>' + (ch === null ? '' : '<em class="' + (ch >= 0 ? 'up' : 'down') + '">' + (ch >= 0 ? '▲ ' : '▼ ') + Math.abs(ch) + ' % frente a la anterior</em>') + '</span>' +
    '<span><small>€/hora (30 días)</small><b>' + (ph ? eur0(ph) : '—') + '</b></span>';
}
/** Rutivo Predict sin agentes: una sola recomendación, la semana y el €/hora; el detalle, en Análisis. */
function paintCalm(b) {
  if (b.dataset.built !== 'calm') {
    // Ruti (su cara y el anillo de puntos) se queda: al titular le gusta; tocarla = hablar con Ruti
    b.innerHTML = '<div class="enj-h"><b>RUTIVO PREDICT</b></div>' +
      '<div class="enj-ruti"><button type="button" class="cp-who enj-face" data-cptalk data-state="idle">' + faceSVG() + ringHTML(sw) + '</button><div class="enj-rec"></div></div>' +
      (config.ASSISTANT_ENABLED !== false ? '<button type="button" class="sec enj-talk" data-cptalk></button>' : '') +
      '<div class="enj-tr" aria-live="polite"></div>' +
      '<div class="enj-kpi"></div>' +
      '<div class="enj-go"><button type="button" class="sec small-btn" data-enjgo="zonas">🗺️ Mapa de zonas</button><button type="button" class="sec small-btn" data-enjgo="an">Ver análisis</button></div>';
    b.dataset.built = 'calm';
    b.classList.add('calm');
    b.setAttribute('aria-label', 'Rutivo Predict: recomendación y resumen');
  }
  const talk = b.querySelector('.enj-talk');
  if (talk) talk.textContent = '💬 Hablar con ' + prefs(S.cfg).name;
  const face = b.querySelector('.enj-face');
  face.setAttribute('aria-label', 'Hablar con ' + prefs(S.cfg).name);
  const ring = face.querySelector('.cp-ring');
  if (ring) AGENTS.forEach((a, i) => { if (ring.children[i]) ring.children[i].className = sw.agents[a.id].state; });
  b.querySelector('.enj-rec').innerHTML = recHTML();
  b.querySelector('.enj-kpi').innerHTML = kpiHTML();
  paintTrains();
}

/** «Próximos trenes» de María Zambrano (Renfe), debajo de «Hablar con Ruti». */
function paintTrains() {
  const box = document.querySelector('#enj .enj-tr');
  if (box) box.innerHTML = trainsCardHTML(cachedDatos());
}

/** Rutivo Predict en el Inicio, con Ruti (su cara y el anillo de agentes) en lugar de los robots. */
function paintMini() {
  const b = $('#enj');
  if (!b) return;
  if (!AGENTS_SHOWN) { paintCalm(b); return; }
  const busy = AGENTS.some((a) => sw.agents[a.id].state === 'trabajando');
  const live = busy ? 'analizando' : swarmPaused() ? 'en pausa' : sw.runs ? 'al día' : '…';
  const name = prefs(S.cfg).name;
  if (b.dataset.built !== 'ruti') {
    // Se pinta una vez (para no cortar las animaciones de la cara) y luego solo se actualiza
    b.innerHTML = '<div class="enj-h"><b>RUTIVO PREDICT</b><span class="enj-live"></span></div>' +
      '<div class="enj-ruti"><button type="button" class="cp-who enj-face" data-cptalk aria-label="Hablar con ' + esc(name) + '">' + faceSVG() + ringHTML(sw) + '</button>' +
      '<div class="enj-rec"></div></div><div class="enj-line"></div>' +
      '<div class="enj-tr" aria-live="polite"></div>' +
      '<div class="enj-kpi"></div>' +
      '<div class="enj-go"><button type="button" class="sec small-btn" data-enjgo="zonas">🗺️ Mapa de zonas</button><button type="button" class="sec small-btn" data-enjgo="equipo">Ver análisis</button></div>';
    b.dataset.built = 'ruti';
  }
  const lv = b.querySelector('.enj-live');
  lv.classList.toggle('on', busy);
  lv.textContent = live;
  const face = b.querySelector('.enj-face');
  face.dataset.state = busy ? 'thinking' : 'idle';
  face.setAttribute('aria-label', 'Hablar con ' + name);
  const ring = face.querySelector('.cp-ring');
  if (ring) AGENTS.forEach((a, i) => { if (ring.children[i]) ring.children[i].className = sw.agents[a.id].state; });
  b.querySelector('.enj-rec').innerHTML = recHTML();
  b.querySelector('.enj-line').textContent = name + ' · ' + swarmLine(sw);
  b.querySelector('.enj-kpi').innerHTML = kpiHTML();
  paintTrains();
}

// ---------- centro de operaciones ----------
const hm = (t) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const nameOf = (id) => (AGENTS.find((a) => a.id === id) || {}).name || id;

function opsEquipo() {
  const f = sw.results && sw.results.rentabilidad ? sw.results.rentabilidad.f : null;
  const paused = swarmPaused();
  const approved = sw.approved || [];
  return '<h3>✅ Conclusiones aprobadas por el Coordinador</h3>' +
    (approved.length ? '<ul class="en-recs en-ok">' + approved.map((c) => '<li><b>' + esc(c.text) + '</b><small>' + esc(c.why || '') + ' · confianza ' + esc(c.conf) + ' · ' + esc(nameOf(c.from)) + '</small></li>').join('') + '</ul>'
      : '<div class="en-mut">' + (sw.runs ? 'Nada aprobado todavía: con más datos habrá conclusiones.' : 'Aún no ha terminado el primer análisis.') + '</div>') +
    '<button type="button" class="sec" data-entab="analisis">Ver todos los consejos y sus datos</button>' +
    '<div class="en-cards">' + AGENTS.map((a) => {
      const x = sw.agents[a.id];
      const st = shown(a.id);
      const tag = KIND_TAG[a.id] || ['', ''];
      const errs = sw.issues.filter((i) => i.from === a.id && i.level !== 'info');
      const pend = [a.pending, st === 'esperando' ? x.last : ''].filter(Boolean);
      return '<div class="en-card ' + st + '"><div class="en-ch"><span>' + a.icon + '</span><b>' + esc(a.name) + '</b><i class="en-st">' + STATE_TXT[st] + '</i></div>' +
        '<small>' + esc(a.role) + '</small>' +
        '<small class="en-uses">Usa: ' + esc(a.uses) + '</small>' +
        (x.task ? '<div class="en-task">' + (st === 'trabajando' ? '⏳ ' : '') + esc(x.task) + '</div>' : '') +
        (x.last && st !== 'esperando' ? '<div class="en-res">' + (tag[1] && x.state === 'terminado' ? '<em class="en-tag ' + tag[0] + '">' + tag[1] + '</em> ' : '') + esc(x.last) + (x.ms ? ' <span>· ' + x.ms + ' ms</span>' : '') + '</div>' : '') +
        (pend.length ? '<div class="en-pend">⏸ Pendiente: ' + pend.map(esc).join(' · ') + '</div>' : '') +
        (errs.length ? '<div class="en-err">⚠ ' + errs.map((i) => esc(i.text)).join('<br>⚠ ') + '</div>' : '') + '</div>';
    }).join('') + '</div>' +
    (f && f.available ? '<div class="en-box"><em class="en-tag est">≈ estimación</em> Previsión del cierre del mes: <b>' + eur(f.net) + '</b> (entre ' + eur(f.low) + ' y ' + eur(f.high) + ')</div>' : '') +
    '<label class="zn-sw en-auto"><input type="checkbox" id="enauto"' + (paused ? '' : ' checked') + '><span><b>Análisis automático</b><small>' + (paused ? 'Pausado: los agentes solo trabajan cuando pulsas «Analizar ahora» o se lo pides al asistente.' : 'Los agentes trabajan solo cuando cambian tus datos (o cada media hora para Zonas, con la app abierta). Todo en tu móvil, 0 €.') + '</small></span></label>';
}

function opsActividad() {
  if (!sw.log.length) return '<div class="en-mut">Aún no hay actividad.</div>';
  return '<ol class="en-log">' + sw.log.slice().reverse().map((e) => {
    const who = e.kind === 'msg' ? esc(nameOf(e.from)) + ' → ' + esc(nameOf(e.to)) : esc(nameOf(e.from));
    const ic = e.kind === 'start' ? '▶' : e.kind === 'done' ? '✔' : e.kind === 'error' ? '⚠' : '✉';
    return '<li class="' + e.kind + '"><time>' + hm(e.t) + '</time><span>' + ic + ' <b>' + who + '</b> ' + esc(e.kind === 'start' ? 'empieza: ' + e.text : e.text) + '</span></li>';
  }).join('') + '</ol>';
}

function opsIncidencias() {
  const list = sw.issues;
  if (!list.length) return '<div class="en-mut">✔ Sin incidencias en el último análisis.</div>';
  return '<ul class="en-iss">' + list.map((i) => '<li class="' + esc(i.level) + '"><b>' + esc(nameOf(i.from)) + '</b> ' + esc(i.text) + '</li>').join('') + '</ul>' +
    '<div class="en-mut">El enjambre solo señala: nunca cambia ni borra tus datos.</div>';
}

function cmdList() {
  const cmds = S.cfg.cmds || [];
  return cmds.length ? '<ul class="en-cmds">' + cmds.map((c) => '<li><div><b>«' + esc(c.o || c.t) + '»</b><small>' + c.s.map(esc).join(' → ') + '</small><small>' + (c.n ? 'usado ' + c.n + ' vez/veces' : 'sin usar todavía') + ' · desde ' + fd(c.c) + '</small></div><button type="button" class="sec small-btn" data-encmd="' + esc(c.t) + '">Olvidar</button></li>').join('') + '</ul>'
    : '<div class="en-box">Todavía no le has enseñado ningún comando.</div>';
}

function cmdProposal() {
  if (!proposal) return '';
  if (proposal.error) return '<div class="en-prop bad">🚫 ' + esc(proposal.error) + '</div>';
  return '<div class="en-prop">📝 ' + (proposal.replace ? 'Sustituye al que ya tenías. ' : '') + 'Cuando digas <b>«' + esc(proposal.trigger) + '»</b> haré:<ol>' + proposal.steps.map((x) => '<li>' + esc(x.text) + '</li>').join('') + '</ol>' +
    (proposal.problems.length ? '<small>No incluyo: ' + proposal.problems.map(esc).join('; ') + '</small>' : '') +
    '<div class="en-prop-b"><button type="button" id="encsave">✅ Sí, guárdalo</button><button type="button" class="sec" id="encno">Cancelar</button></div></div>';
}

function opsComandos() {
  return '<form class="en-form" id="encform" autocomplete="off"><b>✍️ Enseñar un comando nuevo</b>' +
    '<label>Cuando diga…<input id="enctrig" maxlength="60" placeholder="resumen del turno" value="' + esc(draft.trig) + '"></label>' +
    '<label>…haz esto (en orden, separado por «y luego»):<textarea id="encinstr" rows="3" maxlength="300" placeholder="cuánto llevo hoy y luego mis servicios más rentables">' + esc(draft.instr) + '</textarea></label>' +
    '<div class="en-ideas" aria-label="Ideas: toca para añadir">' + IDEAS.map((t) => '<button type="button" data-encidea="' + esc(t) + '">+ ' + esc(t) + '</button>').join('') + '</div>' +
    '<button type="submit" id="encreview">Revisar el comando</button><div id="encprop">' + cmdProposal() + '</div></form>' +
    '<div class="en-mut">También puedes decírselo con «Oye Rutivo»: «Aprende: cuando diga “cierre”, analiza todo». Siempre te pide confirmación antes de guardarlo. Solo puede consultar y analizar: nunca apuntar ni borrar.</div>' +
    '<div id="encmdlist">' + cmdList() + '</div>';
}

function reviewCommand() {
  const trig = draft.trig.trim();
  const instr = draft.instr.trim();
  if (!trig || !instr) { proposal = { error: !trig ? 'Escribe qué dirás para lanzar el comando' : 'Escribe qué tiene que hacer (o toca una idea)' }; return; }
  const bad = triggerProblem(trig, S);
  if (bad) { proposal = { error: bad }; return; }
  const exists = findCommand(trig, S.cfg.cmds);
  const plan = planSteps(instr, S, (S.cfg.cmds || []).filter((c) => c !== exists));
  if (!plan.steps.length) { proposal = { error: 'No puedo convertirlo en un comando: ' + plan.problems.join('; ') }; return; }
  proposal = { trigger: trig, steps: plan.steps, problems: plan.problems, replace: !!exists };
}

function paintOps() {
  const box = $('#enjops');
  if (!box) return;
  const head = box.querySelector('.en-graph');
  // El enjambre: los 8 agentes (Ruti vive en el Inicio; aquí se ve el equipo trabajando)
  if (head && !head.querySelector('.en-p')) head.innerHTML = graph(true);
  else if (head) syncGraph(head);
  const st = box.querySelector('.en-status');
  if (st) st.textContent = sw.running ? 'Analizando…' : sw.lastRun ? 'Último análisis: ' + hm(sw.lastRun) : 'Preparando…';
  for (const b of box.querySelectorAll('[data-entab]')) b.classList.toggle('on', b.dataset.entab === tab);
  const body = box.querySelector('.en-body');
  if (tab !== 'zonas') leaveZonas();
  if (tab !== 'analisis') radarHome();
  if (tab === 'zonas') {
    if (!body.querySelector('.zn')) { body.innerHTML = zonasHTML(); paintZonas(); }
  } else if (tab === 'analisis') {
    // El mismo Radar que la pestaña Análisis: se trae aquí (un solo elemento, sin duplicar)
    const r = document.getElementById('radar') || Object.assign(document.createElement('div'), { id: 'radar' });
    if (r.parentNode !== body) { body.innerHTML = ''; body.appendChild(r); }
    renderRadar();
  } else if (tab === 'comandos' && body.querySelector('#encform')) {
    // El formulario no se repinta: así no se pierde lo que estás escribiendo
    body.querySelector('#encmdlist').innerHTML = cmdList();
  } else if (!AGENTS_SHOWN && tab === 'equipo') {
    // Sin agentes a la vista: «Detalle» junta conclusiones, estado, previsión, el interruptor del análisis
    // automático, la actividad y las incidencias (nada se pierde; solo se agrupa)
    body.innerHTML = opsEquipo() + '<details class="card"><summary><b>Actividad</b></summary>' + opsActividad() + '</details>' +
      '<details class="card"><summary><b>Incidencias</b></summary>' + opsIncidencias() + '</details>';
  } else body.innerHTML = tab === 'equipo' ? opsEquipo() : tab === 'actividad' ? opsActividad() : tab === 'incidencias' ? opsIncidencias() : opsComandos();
}

export function openSwarm(which = 'equipo') {
  if (!AGENTS_SHOWN) {
    // El Radar ya está en la pestaña Análisis: se va allí en vez de duplicarlo aquí
    if (which === 'analisis' || which === 'an') { toAnalysis(); return; }
    if (which === 'actividad' || which === 'incidencias') which = 'equipo';
  }
  tab = which;
  let box = $('#enjops');
  if (!box) {
    box = document.createElement('div');
    box.id = 'enjops';
    box.className = 'en-ops';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', AGENTS_SHOWN ? 'Centro de operaciones del enjambre' : 'Zonas y detalle del análisis');
    const tabs = AGENTS_SHOWN ? [['zonas', 'Zonas'], ['equipo', 'Equipo'], ['actividad', 'Actividad'], ['analisis', 'Análisis'], ['incidencias', 'Incidencias'], ['comandos', 'Comandos']]
      : [['zonas', 'Zonas'], ['equipo', 'Detalle'], ['comandos', 'Comandos']];
    box.innerHTML = '<div class="en-top"><div><b>' + (AGENTS_SHOWN ? 'Centro de operaciones' : 'Análisis detallado') + '</b><small class="en-status"></small></div><button type="button" class="sec small-btn" id="enrun">Analizar ahora</button><button type="button" class="en-x" data-close aria-label="Cerrar">×</button></div>' +
      (AGENTS_SHOWN ? '<div class="en-graph"></div>' : '') +
      '<div class="en-tabs" role="tablist">' + tabs.map(([k, l]) => '<button type="button" role="tab" data-entab="' + k + '">' + l + '</button>').join('') + '</div>' +
      '<div class="en-body"></div>';
    document.body.appendChild(box);
    document.body.classList.add('en-open');
  }
  paintOps();
}

/** El Radar vuelve a la pestaña Análisis (si se había traído al centro de operaciones). */
function radarHome() {
  const r = document.getElementById('radar');
  const home = document.getElementById('anradar');
  if (r && home && r.parentNode !== home) home.appendChild(r);
}

export function closeSwarm() {
  leaveZonas();
  radarHome();
  const box = $('#enjops');
  if (box) box.remove();
  document.body.classList.remove('en-open');
}

function paint() {
  // Bolitas de luz para los mensajes nuevos (reales) del historial
  const fresh = sw.log.slice(lastLogLen);
  lastLogLen = sw.log.length;
  paintMini();
  if ($('#enjops')) paintOps();
  for (const e of fresh) if (e.kind === 'msg') packet(e.from, e.to);
  flashDone();
  const mini = $('#enj');
  if (mini && AGENTS_SHOWN) mini.classList.toggle('busy', AGENTS.some((a) => sw.agents[a.id].state === 'trabajando'));
  if (!$('#enjops') && tab === 'analisis') tab = 'equipo';
  // Anillo de agentes alrededor de Ruti (cuando está hablando contigo)
  const ring = document.querySelector('.siri.cp-mode .cp-ring');
  if (ring) AGENTS.forEach((a, i) => { if (ring.children[i]) ring.children[i].className = sw.agents[a.id].state; });
}

/**
 * Lo que Zonas necesita sin gastar nada: tu posición solo si YA diste permiso (nunca pregunta aquí;
 * vale una de hace 10 min) y las direcciones de Transfer ya localizadas (sin conexión).
 */
async function zonesIO(extra = {}) {
  const pos = await currentPosition(false, 10).catch(() => null);
  lastPos = pos || lastPosition();
  return { pos: lastPos, geo: cachedGeo(), traffic: trafficFactor(new Date()), at: Date.now(), ...extra };
}

/** Lanza el análisis cuando cambian los datos (con un respiro para no frenar la app). Pausado: no. */
export function scheduleSwarm(delay = 700) {
  clearTimeout(timer);
  if (swarmPaused()) { paintMini(); return; }
  timer = setTimeout(() => {
    const go = async () => {
      try { const r = await engine.run(() => S, today(), { zones: await zonesIO() }); if (r && r.ok) afterZones(true); } catch { /* cada agente informa de su error */ }
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 2000 }); else go();
  }, delay);
}

/** Análisis pedido por el conductor (o por Zonas): espera al automático si lo hay y localiza direcciones nuevas. */
export async function runSwarmNow({ force = true, geocode = null, reason = 'pedido por el conductor' } = {}) {
  return engine.run(() => S, today(), { reason, force, zones: await zonesIO(geocode ? { geocode } : {}) });
}

/** Para pintar el mini-enjambre con el resto de la app. */
export function renderSwarm() {
  paintMini();
  if ($('#enjops')) paintOps();
  scheduleSwarm();
}

// ---------- órdenes del conductor (Asistencia delega en el agente que toca) ----------
const recLine = (r) => '• ' + r.title + (r.impact && r.impact.eur ? ' (≈ ' + eur(r.impact.eur) + (r.impact.once ? '' : '/mes') + ', estimación)' : '');

/**
 * Responde a una orden del enjambre. Devuelve {text, speech}. Todo con datos de la cuenta:
 * si no hay datos suficientes, lo dice.
 */
export async function swarmAnswer(intent, said) {
  if (intent.id === 'zonas') return zonesAnswer();
  if (intent.id === 'semana') {
    const h = homeSummary(S, today());
    const ch = h.weekChange;
    return { text: '📅 **Esta semana** (desde el lunes): facturación ' + eur(h.week.inc) + ' · gastos ' + eur(h.week.out) + ' · **beneficio ' + eur(h.week.net) + '**' + (ch === null ? '' : '\n' + (ch >= 0 ? '▲ ' : '▼ ') + Math.abs(ch) + ' % frente al mismo tramo de la semana pasada (' + eur(h.prevWeek.net) + ').'),
      speech: 'Esta semana llevas ' + Math.round(h.week.net) + ' euros de beneficio' + (ch === null ? '.' : ', un ' + Math.abs(ch) + ' por ciento ' + (ch >= 0 ? 'más' : 'menos') + ' que la semana pasada a estas alturas.') };
  }
  if (intent.id === 'dia') {
    const b = bestJourney(S, today());
    if (!b.enough || !b.best) return { text: '📅 Todavía no hay información suficiente para saber tu mejor día (hacen falta al menos 7 días trabajados y 2 de cada día de la semana).', speech: 'Todavía no tengo datos suficientes para saber tu mejor día.' };
    return { text: '📅 **Tu día más rentable: ' + b.best.name.toLowerCase() + '** · beneficio medio ' + eur(b.best.net) + ' (facturación ' + eur(b.best.inc) + ', ' + b.best.n + ' días)' + (b.worst ? '\nEl más flojo: ' + b.worst.name.toLowerCase() + ' (' + eur(b.worst.net) + ').' : '') + '\nÚltimos 90 días, datos de tu Caja.',
      speech: 'Tu día más rentable es el ' + b.best.name.toLowerCase() + ', con ' + Math.round(b.best.net) + ' euros de beneficio de media.', open: 'analisis' };
  }
  if (intent.id === 'recomendacion') {
    if (!sw.runs || !sw.approved) await runSwarmNow({ force: false, reason: 'orden del conductor' });
    const a = sw.approved || [];
    if (!a.length) return { text: '💡 Ahora mismo no tengo ninguna recomendación fiable: con más días apuntados podré darte alguna.', speech: 'Ahora mismo no tengo ninguna recomendación fiable.' };
    return { text: '💡 **Lo que recomienda Rutivo Predict:**\n' + a.map((c) => '• ' + c.text + ' (confianza ' + c.conf + ')').join('\n'), speech: a[0].text + '.', open: 'equipo' };
  }
  if (intent.id === 'abrir') { openSwarm(); return { text: '🧭 Te abro el centro de operaciones del enjambre.', speech: 'Te abro el enjambre.' }; }
  if (intent.id === 'auto') {
    return { text: '✅ Ya lo hago siempre: cada vez que guardas algo (gasolina, cobros, gastos, jornada), el enjambre vuelve a analizar tus datos y actualiza las estadísticas y los consejos. No hace falta guardar ningún comando.', speech: 'Ya lo hago siempre: cada vez que guardas algo, el enjambre vuelve a analizar tus datos.' };
  }
  if (intent.id === 'lista') {
    const cmds = S.cfg.cmds || [];
    return cmds.length
      ? { text: '📚 Comandos que he aprendido:\n' + cmds.map((c) => '• «' + (c.o || c.t) + '» → ' + c.s.join(' → ')).join('\n'), speech: 'He aprendido ' + cmds.length + (cmds.length === 1 ? ' comando.' : ' comandos.') }
      : { text: 'Todavía no me has enseñado ningún comando. Prueba: «Aprende: cuando diga “cierre”, analiza todo».', speech: 'Todavía no me has enseñado ningún comando.' };
  }
  const out = await engine.assist(said, intent.agent, async () => {
    await engine.run(() => S, today(), { reason: 'orden del conductor', force: intent.id === 'analizar', zones: await zonesIO() });
    return { summary: 'Respuesta preparada con el agente ' + nameOf(intent.agent) };
  });
  const res = sw.results;
  if (!out || !res) return { text: '⚠️ El equipo no ha podido terminar el análisis. Inténtalo de nuevo en un momento.', speech: 'No he podido terminar el análisis.' };
  engine.say(intent.agent, 'coordinador', 'Resultado enviado al conductor');
  const recs = res.aprendizaje ? res.aprendizaje.ana.recommendations.filter((r) => r.kind !== 'falta' && r.kind !== 'logro') : [];
  if (intent.id === 'rentables') {
    const sr = res.rentabilidad && res.rentabilidad.sr;
    if (!sr || !sr.count) return { text: '🚖 No hay servicios de Transfer en los últimos 90 días: no puedo compararlos. Los cobros del taxímetro de la Caja no guardan proveedor ni trayecto.', speech: 'No hay servicios de Transfer en los últimos 90 días para comparar.' };
    const prov = sr.providers.filter((p) => p.n >= 1).slice(0, 3);
    const band = sr.bands.filter((b) => b.n >= 2).sort((a, b) => b.avg - a.avg)[0];
    return {
      text: '🚖 **Servicios con más importe medio** (90 días, ' + sr.count + ' servicios):\n' + prov.map((p) => '• ' + p.name + ': ' + eur(p.avg) + ' de media en ' + p.n + ' servicio(s)' + (p.pending ? ' · te debe ' + eur(p.pending) : '')).join('\n') +
        (band ? '\nMejor franja: ' + band.name.toLowerCase() + ' (' + eur(band.avg) + ' de media).' : '') + '\nℹ️ Datos comprobados. No hay coste por servicio apuntado, así que comparo por importe.',
      speech: 'El que más deja de media es ' + prov[0].name + ', con ' + Math.round(prov[0].avg) + ' euros por servicio.',
    };
  }
  if (intent.id === 'perdidas' || intent.id === 'ahorro') {
    const pick = intent.id === 'ahorro' ? recs.filter((r) => r.agent === 'combustible' || r.agent === 'gastos') : recs.filter((r) => ['gastos', 'combustible', 'productividad', 'financiero', 'auditor'].includes(r.agent));
    const issues = res.datos && res.datos.audit ? res.datos.audit.filter((i) => i.level === 'aviso') : [];
    if (!pick.length && !issues.length) {
      return { text: intent.id === 'ahorro' ? '🧾 Con tus datos actuales no veo un ahorro claro (gastos estables y gasolina sin alternativas más baratas en tus tickets). Apunta litros y gasolinera en cada repostaje y km en la jornada: así el equipo podrá comparar.' : '✅ No veo pérdidas claras con tus datos: gastos estables y servicios sin problemas. El equipo lo vuelve a revisar cada vez que apuntas algo.', speech: intent.id === 'ahorro' ? 'Con tus datos no veo un ahorro claro todavía.' : 'No veo pérdidas claras con tus datos.' };
    }
    return {
      text: (intent.id === 'ahorro' ? '💡 **Dónde puedes ahorrar** (recomendaciones con tus datos):\n' : '🔎 **Dónde se te escapa dinero**:\n') + pick.slice(0, 4).map(recLine).join('\n') + (issues.length ? '\n⚠️ Revisa también: ' + issues.map((i) => i.area).join(', ') + ' (datos que pueden falsear las cuentas).' : '') + '\nToca «Ver el detalle» para ver los datos de cada consejo.',
      speech: pick.length ? 'He encontrado ' + pick.length + (pick.length === 1 ? ' cosa' : ' cosas') + '. La primera: ' + pick[0].title + '.' : 'Revisa tus datos: hay apuntes que pueden falsear las cuentas.',
      open: 'analisis',
    };
  }
  // analizar: resumen del equipo
  const p = res.rentabilidad && res.rentabilidad.p;
  const f = res.rentabilidad && res.rentabilidad.f;
  return {
    text: '🧭 **Análisis del enjambre**\n• 30 días: ' + eur(p.cur.net) + ' limpio (ingresos ' + eur(p.cur.inc) + ', gastos ' + eur(p.cur.out) + ') — dato comprobado' +
      (f && f.available ? '\n• Cierre del mes: ≈ ' + eur(f.net) + ' (estimación)' : '') + '\n• ' + recs.length + ' consejo(s) · ' + sw.issues.filter((i) => i.level !== 'info').length + ' aviso(s) de datos' + (res.datos && res.datos.ok ? '\n• Cálculos verificados: Caja y análisis coinciden' : ''),
    speech: 'En treinta días llevas ' + Math.round(p.cur.net) + ' euros limpios. Tengo ' + recs.length + ' consejos.',
    open: 'equipo',
  };
}

export function initSwarm() {
  initZonas();
  onClick('#enj', (el, e) => {
    if (e.target.closest('[data-cptalk]') || e.target.closest('.enj-tr')) return; // los trenes (y el enlace a Adif) no abren Análisis
    const go = e.target.closest('[data-enjgo]');
    if (!AGENTS_SHOWN && (!go || go.dataset.enjgo === 'an')) { toAnalysis(); return; }
    openSwarm(go ? go.dataset.enjgo : 'equipo');
  });
  // Sin agentes a la vista, el botón «Ruti y los agentes» de Análisis no se enseña (su contenido está en «Detalle»)
  if (!AGENTS_SHOWN) for (const b of document.querySelectorAll('[data-ango="equipo"]')) b.hidden = true;
  onClick('#enjops [data-close]', () => closeSwarm());
  document.addEventListener('rutivo-companero', () => { paintMini(); if ($('#enjops')) paintOps(); }); // nombre nuevo de Ruti, al momento en el Inicio
  onClick('[data-cptalk]', () => openAssistant(undefined, false, { companion: true }));
  onClick('[data-entab]', (el) => {
    if (!AGENTS_SHOWN && el.dataset.entab === 'analisis') { toAnalysis(); return; }
    tab = el.dataset.entab; if (!$('#enjops')) openSwarm(tab); else paintOps(); });
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'enauto') return;
    S.cfg.enj = { ...(S.cfg.enj || {}), auto: e.target.checked };
    save();
    toast(e.target.checked ? 'Análisis automático activado' : 'Análisis automático pausado');
    paintOps();
    scheduleSwarm(0);
  });
  // Próximos trenes: los minutos que faltan se repintan cada minuto
  // y retrasos/cancelaciones en tiempo real de Renfe (por nuestro servidor), cada 2 min con el Inicio a la vista
  const onHome = () => document.visibilityState === 'visible' && !!document.querySelector('#v-in.on');
  loadDatos().then(paintTrains);
  refreshLive().then((n) => { if (n) paintTrains(); });
  setInterval(() => { if (document.visibilityState === 'visible') { paintTrains(); if (onHome()) refreshLive().then((n) => { if (n) paintTrains(); }); } }, 6e4);
  // Horarios: al abrir y al volver a la app (como mucho cada 30 min), no cada minuto
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadDatos().then(paintTrains); });
  // Zonas: con la app abierta y datos localizados, la predicción se renueva cada media hora (sin repetir si no cambia)
  setInterval(() => { if (typeof document !== 'undefined' && document.visibilityState === 'visible' && !swarmPaused()) scheduleSwarm(0); }, 5 * 6e4);
  onClick('#enrun', () => { runSwarmNow({ reason: 'pedido desde el panel' }); });
  const paintProp = () => { const b = $('#encprop'); if (b) b.innerHTML = cmdProposal(); };
  document.addEventListener('input', (e) => {
    if (e.target.id === 'enctrig' || e.target.id === 'encinstr') {
      draft[e.target.id === 'enctrig' ? 'trig' : 'instr'] = e.target.value;
      if (proposal) { proposal = null; paintProp(); } // lo revisado ya no vale: hay que revisarlo otra vez
    }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'encform') return;
    e.preventDefault();
    reviewCommand();
    paintProp();
  });
  onClick('[data-encidea]', (el) => {
    const ta = $('#encinstr');
    if (!ta) return;
    const add = el.dataset.encidea;
    draft.instr = draft.instr.trim() ? draft.instr.trim().replace(/[.,;]+$/, '') + ' y luego ' + add : add;
    ta.value = draft.instr;
    proposal = null;
    paintProp();
  });
  onClick('#encno', () => { proposal = null; paintProp(); });
  onClick('#encsave', () => {
    const p = proposal;
    if (!p || p.error) return;
    S.cfg.cmds = withCommand(S.cfg.cmds, p.trigger, p.steps, today());
    if (!save()) { toast('⚠️ No he podido guardarlo (falta espacio). No lo he aprendido.'); return; }
    toast((p.replace ? 'Comando actualizado' : 'Comando aprendido') + ': «' + p.trigger + '»');
    proposal = null;
    draft.trig = '';
    draft.instr = '';
    const b = $('#enjops .en-body');
    if (b) b.innerHTML = opsComandos();
  });
  onClick('[data-encmd]', (el) => {
    if (!confirmTapTimed(el, '¿Seguro?', 'Toca otra vez para olvidar el comando')) return;
    S.cfg.cmds = withoutCommand(S.cfg.cmds, el.dataset.encmd);
    save();
    toast('Comando olvidado');
    paintOps();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#enjops')) closeSwarm(); });
}

export { engine as swarmEngine };
