// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Intelligence · Pestaña «Zonas» del centro de operaciones: mapa de zonas calientes,
// «¿Dónde me conviene trabajar?», ¿me muevo o espero?, próximas oportunidades, mejores horarios,
// historial de zonas, calendario, informe del día y aprendizaje. Todo con tus datos reales;
// lo estimado se dice. Coste 0 €: cálculo en el móvil + mapa de OpenStreetMap.
import { $, onClick, readFlag, toast } from '../dom.js';
import { loadLeaflet, TILES, TILES_BACKUP } from '../flight.js';
import { WEEKDAYS } from '../graficas.js';
import { AGP, AIRPORT_RE, currentPosition, geocode } from '../ruta.js';
import { S, save } from '../store.js';
import { esc, eur, today } from '../utils.js';
import { addrKey, alertOf, bestHours, dailyReport, hm, weekCalendar } from '../zonas.js';
import { holidayOf } from '../calendario.js';
import { runSwarmNow, swarmEngine, swarmPos } from './enjambre.js';
import { cachedDatos, loadDatos } from '../datosFuera.js';
import { distKm, freshness, stations, stationStatus, stationText, TRAIN_STALE_H } from '../oportunidades.js';

const COLORS = { verde: '#22c55e', naranja: '#f59e0b', rojo: '#ef4444' };
const MALAGA = [36.7213, -4.4214];

const cfg = () => { S.cfg.zon = S.cfg.zon || {}; return S.cfg.zon; };
const missed = new Set(); // direcciones que OpenStreetMap no encontró (no se repiten en esta sesión)
let map = null;
let layer = null;
let lastTop = null;
let openSec = null; // sección abierta (solo en esta sesión)
let trainLayer = null;
let trainTimer = 0;
let trainHour = '';

/** Coordenadas de las recogidas de tus transfers (90 días). Como mucho 5 direcciones nuevas por análisis. */
async function geocodeTransfers() {
  const from = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const todayS = today();
  const geo = {};
  let cache = {};
  try { cache = JSON.parse(readFlag('geoCache') || '{}'); } catch { cache = {}; }
  let added = 0;
  let error = false;
  const seen = new Set();
  for (const s of S.srv || []) {
    const q = String((s && s.o) || '').trim();
    if (!q || s.f < from || s.f > todayS || seen.has(addrKey(q))) continue;
    seen.add(addrKey(q));
    const cached = cache[q.toLowerCase()] || (AIRPORT_RE.test(q) ? true : null);
    if (!cached && (missed.has(addrKey(q)) || added >= 5 || error)) continue;
    try {
      if (!cached && added) await new Promise((r) => setTimeout(r, 1100)); // 1 consulta por segundo (normas de OpenStreetMap)
      const p = await geocode(q);
      if (!cached) added += 1;
      if (p) geo[addrKey(q)] = { lat: p.lat, lon: p.lon }; else missed.add(addrKey(q));
    } catch {
      error = true;
    }
  }
  return { geo, added, error };
}

/** Direcciones de Transfer ya localizadas (sin conexión: solo la caché del móvil). */
export function cachedGeo() {
  let cache = {};
  try { cache = JSON.parse(readFlag('geoCache') || '{}'); } catch { cache = {}; }
  const geo = {};
  for (const s of S.srv || []) {
    const q = String((s && s.o) || '').trim();
    if (!q) continue;
    const p = cache[q.toLowerCase()] || (AIRPORT_RE.test(q) && !/sevilla|granada|almer|jerez|gibraltar/i.test(q) ? AGP : null);
    if (p && Number.isFinite(p.lat)) geo[addrKey(q)] = { lat: p.lat, lon: p.lon };
  }
  return geo;
}

/** Resultado de Zonas a partir del último análisis del enjambre (un solo motor para todo). */
function zoneView() {
  const sw = swarmEngine.sw;
  const r = sw.results;
  if (!r || !r.zonas) return null;
  return { at: sw.lastRun, obs: r.zonas.obs, cov: r.zonas.cov, zones: r.zonas.zones, move: r.zonas.move, preds: r.predictor ? r.predictor.preds : [], check: r.predictor ? r.predictor.check : null, cost: r.rentabilidad ? r.rentabilidad.cost : { real: false }, final: r.final, pos: swarmPos() };
}

/** «¿Dónde me conviene trabajar?»: el enjambre entero analiza ya (localiza direcciones nuevas de Transfer). */
export async function analyzeZones(force = true) {
  await runSwarmNow({ force, geocode: force ? geocodeTransfers : null, reason: force ? 'pedido desde Zonas' : 'automático' });
  const res = zoneView();
  if (res && force && res.final && res.final.target && res.final.target.score > 0) {
    const c = cfg();
    c.recs = [...(c.recs || []), { f: today(), h: new Date().getHours() + new Date().getMinutes() / 60, k: res.final.target.k, name: res.final.target.name, d: res.final.decision }].slice(-30);
    save();
  }
  afterZones(false);
  return res;
}

/** Tras cada análisis: aviso si una zona mejora claramente (solo análisis automáticos y con Zonas activado). */
export function afterZones(auto = true) {
  const res = zoneView();
  if (!res) return;
  if (auto && cfg().on) {
    const a = alertOf(lastTop, res.zones);
    if (a) toast(a.text);
  }
  lastTop = res.zones.find((z) => z.score > 0) || null;
  if ($('#znfinal')) paintZonas();
}

// ---------- pintado ----------
export function zonasHTML() {
  const c = cfg();
  return '<div class="zn">' +
    '<label class="zn-sw"><input type="checkbox" id="znon"' + (c.on ? ' checked' : '') + '><span><b>Guardar zona y hora de mis cobros</b><small>Con tu permiso de ubicación. Zona aproximada (~200 m), solo en tu cuenta. Sin esto el mapa solo usa tus transfers.</small></span></label>' +
    '<button type="button" class="zn-ask" id="znask">¿DÓNDE ME CONVIENE TRABAJAR?</button>' +
    '<div id="znfinal"></div>' +
    '<div class="zn-mapw"><div id="znmap" class="zn-map" role="img" aria-label="Mapa de zonas calientes"></div>' +
    '<div class="zn-leg"><span><i style="background:' + COLORS.verde + '"></i>Interesante</span><span><i style="background:' + COLORS.naranja + '"></i>Moderada</span><span><i style="background:' + COLORS.rojo + '"></i>Elevada</span><span><i class="me"></i>Tú</span></div>' +
    '<div class="zn-leg zn-legtr"><span><b class="zn-tri ahora">🚆</b>llegan trenes ahora</span><span><b class="zn-tri pronto">🚆</b>en la próxima hora</span><span><b class="zn-tri nada">🚆</b>sin llegadas</span></div>' +
    '<small class="zn-note">Actividad <b>estimada</b> con tus trabajos pasados a esta hora: no son pasajeros esperando.</small></div>' +
    '<div id="zntools"></div></div>';
}

const conf = (c) => '<span class="zn-c ' + c + '">confianza ' + c + '</span>';
const km = (v) => String(v).replace('.', ',') + ' km';

function paintFinal(res) {
  const box = $('#znfinal');
  if (!box) return;
  if (!res || !res.final) { box.innerHTML = ''; return; }
  const f = res.final;
  const t = f.target;
  const opt = res.move.options && t ? res.move.options.find((o) => o.k === t.k) : null;
  box.innerHTML = '<div class="zn-final ' + f.decision + '"><b>' + esc(f.headline) + '</b>' +
    '<div>Motivo: ' + esc(f.reason) + '</div>' +
    (opt ? '<div>Distancia: ' + km(opt.km) + ' · ≈ ' + opt.min + ' min · coste ≈ ' + eur(opt.cost) + (res.cost.real ? '' : ' (referencia)') + '</div>' : !res.pos ? '<div class="zn-mut">Sin tu ubicación: no calculo distancia. Activa la ubicación para comparar.</div>' : '') +
    '<div>' + conf(f.confidence) + '</div>' +
    (f.alternative ? '<div>Alternativa: ' + esc(f.alternative) + '</div>' : '') +
    (f.notes.length ? '<ul class="zn-notes">' + f.notes.map((n) => '<li>' + esc(n) + '</li>').join('') + '</ul>' : '') +
    '<small>Actualizado a las ' + hm(new Date(res.at)) + ' · ' + res.cov.obs + ' trabajo(s) con lugar y hora</small></div>';
}

function tools(res) {
  const c = cfg();
  const sec = (id, title, html) => '<details class="zn-sec"' + (openSec === id ? ' open' : '') + ' data-znsec="' + id + '"><summary>' + title + '</summary>' + html + '</details>';
  const out = [];
  // 1 · ¿Me muevo o espero?
  if (res) {
    const o = (res.move.options || []).slice(0, 3);
    out.push(sec('mover', '🚕 ¿Me muevo o espero?', '<p>' + esc(res.move.text || '') + '</p>' + (o.length ? '<table class="zn-t"><tr><th>Zona</th><th>Km</th><th>Min</th><th>Coste</th><th>Media</th></tr>' + o.map((x) => '<tr><td>' + esc(x.name) + '</td><td>' + String(x.km).replace('.', ',') + '</td><td>' + x.min + '</td><td>' + eur(x.cost) + '</td><td>' + eur(x.avg) + '</td></tr>').join('') + '</table><small>Media = lo que te dejó de media un servicio allí a esta hora (dato real). Km y minutos estimados.</small>' : '')));
    // 2 · Próxima oportunidad
    out.push(sec('proxima', '📈 Próxima oportunidad', res.preds.map((p) => '<div class="zn-p"><b>' + p.minutes + ' min (' + p.at + ')</b> ' + (p.zones.length ? p.zones.map((z) => esc(z.name) + ' ' + (z.trend === 'sube' || z.trend === 'nueva' ? '↗' : z.trend === 'baja' ? '↘' : '→') + ' ' + conf(z.confidence)).join(' · ') : '<span class="zn-mut">sin datos</span>') + '<small>' + esc(p.basis) + '</small></div>').join('')));
  }
  // 2b · Trenes que llegan (estaciones de la provincia; el color cambia con la hora)
  out.push(sec('trenes', '🚆 Trenes que llegan', '<div id="zntr">' + trainsHTML(res) + '</div>'));
  // 3 · Mejores horarios
  const bh = bestHours(S).slice(0, 5);
  out.push(sec('horas', '🕒 Mejores horarios', bh.length ? '<table class="zn-t"><tr><th>Franja</th><th>€ por día</th><th>Días</th></tr>' + bh.map((b) => '<tr><td>' + b.label + '</td><td>' + eur(b.perDay) + '</td><td>' + b.days + '</td></tr>').join('') + '</table><small>Solo cobros con hora (se guarda desde que activas Zonas).</small>' : '<p class="zn-mut">Aún no hay cobros con hora. Activa «Guardar zona y hora de mis cobros»: los cobros antiguos no tienen hora.</p>'));
  // 4 · Historial de zonas
  if (res) {
    const hist = [...res.zones].sort((a, b) => b.total - a.total).slice(0, 8);
    out.push(sec('historial', '🗺️ Historial de zonas', hist.length ? '<table class="zn-t"><tr><th>Zona</th><th>Trabajos</th><th>Total</th><th>Media</th></tr>' + hist.map((z) => '<tr><td>' + esc(z.name) + '</td><td>' + z.all + '</td><td>' + eur(z.total) + '</td><td>' + eur(z.all ? z.total / z.all : 0) + '</td></tr>').join('') + '</table>' : '<p class="zn-mut">Sin trabajos con lugar todavía.</p>'));
  }
  // 5 · Calendario predictivo
  const cal = weekCalendar(S);
  out.push(sec('calendario', '📅 Calendario predictivo', '<ul class="zn-cal">' + cal.days.map((d) => '<li class="' + d.tag.replace(' ', '-') + (holidayOf(d.f) ? ' fest' : '') + '" title="' + esc(holidayOf(d.f) ? holidayOf(d.f).name : '') + '"><b>' + WEEKDAYS[d.wd].slice(0, 3) + ' ' + d.f.slice(8) + (holidayOf(d.f) ? ' 🎉' : '') + '</b><span>' + (d.avg === null ? '—' : eur(d.avg)) + '</span><small>' + d.tag + '</small></li>').join('') + '</ul><small>Estimación: lo que sueles ingresar ese día de la semana (Caja, últimas 8 semanas). 🎉 = festivo oficial.</small>'));
  // 6 · Informe del día
  if (res) {
    const rep = dailyReport(c.recs, res.obs, today());
    out.push(sec('informe', '🧾 Informe de hoy', rep.length ? '<ul class="zn-list">' + rep.map((r) => '<li>' + hm(new Date(new Date().setHours(0, r.h * 60, 0, 0))) + ' · ' + esc(r.name) + ' → ' + (r.there ? r.there + ' cobro(s) allí (' + eur(r.eur) + ')' : r.worked ? 'cobraste en otra zona' : 'sin cobros con zona después') + '</li>').join('') + '</ul>' : '<p class="zn-mut">Hoy no has pedido recomendaciones todavía.</p>'));
  }
  // 7 · Aprendizaje personalizado
  const ml = c.ml;
  const pred = (c.pred || []).filter((x) => x.r).slice(-8).reverse();
  const chk = res && res.check;
  const predHtml = '<h4>Historial de predicciones</h4>' + (pred.length ? '<p>' + (chk && chk.checked ? 'Últimas 4 semanas: acertó ' + chk.hits + ' de ' + chk.checked + ' (' + Math.round(chk.rate * 100) + ' %).' : 'Aún sin predicciones comprobables (hacen falta cobros con zona en esa hora).') + '</p><table class="zn-t"><tr><th>Día</th><th>Hora</th><th>Zona</th><th>Resultado</th></tr>' + pred.map((x) => '<tr><td>' + x.f.slice(8) + '/' + x.f.slice(5, 7) + '</td><td>' + (x.h + 1) + '–' + (x.h + 2) + ' h</td><td>' + esc(x.name) + '</td><td>' + (x.r === 'acierto' ? '✅ acierto' : x.r === 'fallo' ? '❌ fallo' : '— sin datos') + '</td></tr>').join('') + '</table>' : '<p class="zn-mut">Todavía no hay predicciones comprobadas. Solo se anotan las de confianza media o alta.</p>');
  out.push(sec('aprende', '🧠 Aprendizaje', predHtml + (ml && ml.tested ? '<p>' + esc(ml.note) + '</p><p>Zonas ajustadas: ' + Object.keys(ml.f || {}).length + ' · última comprobación ' + new Date(ml.at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</p><small>Cómo aprende: para cada trabajo reciente predice con los datos de antes y mira si acertó; las zonas que aciertan suben y las que fallan bajan.</small>' : '<p class="zn-mut">Todavía no ha aprendido nada: necesita al menos 8 trabajos con lugar y hora anteriores para comprobar sus predicciones.</p>')));
  // 8 · Ajustes
  out.push(sec('ajustes', '⚙️ Privacidad', '<small>Todo se calcula en tu móvil (0 €). Solo se conecta a OpenStreetMap para el mapa y para localizar direcciones de transfers (cada una una vez, al pulsar el botón). Ningún agente apunta, cobra ni compra nada. La frecuencia de análisis se cambia en Equipo.</small>'));
  return out.join('');
}

/** Estaciones con su estado de ahora; con tu ubicación, las más cercanas primero. */
function trainList(res, now = new Date()) {
  const pos = res && res.pos;
  return stations(cachedDatos()).map((st) => ({ st, s: stationStatus(st, now), km: pos ? distKm(pos, st) : null }))
    .sort((a, b) => (a.km == null || b.km == null ? 0 : a.km - b.km));
}
function trainsHTML(res) {
  const d = cachedDatos();
  const list = trainList(res);
  if (!list.length) return '<p class="zn-mut">Aún no han llegado los horarios de trenes (hace falta conexión una vez).</p>';
  const fr = freshness(d, new Date(), TRAIN_STALE_H);
  return '<ul class="zn-tr">' + list.map(({ st, s, km: k }) => '<li class="' + s.level + (s.pico ? ' pico' : '') + '"><b class="zn-tri ' + s.level + '">🚆</b><span><b>' + esc(st.nombre) + '</b>' + (k != null ? ' · ' + km(Math.round(k * 10) / 10) : '') + '<small>' + esc(stationText(s)) + '</small></span></li>').join('') + '</ul>' +
    '<small>Horario oficial de Renfe (larga y media distancia), por horas; no incluye retrasos. Llegada de viajeros: no es demanda confirmada de taxis. Horarios ' + esc(fr.text) + '.</small>';
}
/** Iconos de tren en el mapa, del color de su estado. */
function paintTrains(res) {
  const L = window.L;
  if (!map || !L || !trainLayer) return;
  trainLayer.clearLayers();
  for (const { st, s } of trainList(res)) {
    L.marker([st.lat, st.lon], { keyboard: false, icon: L.divIcon({ className: 'zn-train ' + s.level + (s.pico ? ' pico' : ''), html: '🚆', iconSize: [30, 30], iconAnchor: [15, 15] }) })
      .bindTooltip(esc(st.nombre) + ' · ' + esc(stationText(s))).addTo(trainLayer);
  }
}
/** Cada minuto: si ha cambiado la hora, cambia el color de las estaciones (sin mover el mapa). */
function tickTrains() {
  const n = new Date();
  const key = n.toDateString() + n.getHours();
  if (key === trainHour) return;
  trainHour = key;
  const res = zoneView();
  paintTrains(res);
  const box = $('#zntr');
  if (box) box.innerHTML = trainsHTML(res);
}

function paintMap(res) {
  const L = window.L;
  if (!map || !L || !layer) return;
  layer.clearLayers();
  const pts = [];
  const zones = res ? res.zones.filter((z) => z.score > 0) : [];
  const max = Math.max(0.01, ...zones.map((z) => z.score));
  for (const z of zones) {
    L.circle([z.lat, z.lon], { radius: 260, stroke: false, fillColor: COLORS[z.level], fillOpacity: 0.25 + 0.4 * (z.score / max) }).bindTooltip(esc(z.name) + ' · ' + z.n + ' trabajo(s) parecidos · ' + eur(z.avg) + ' de media').addTo(layer);
    pts.push([z.lat, z.lon]);
  }
  const t = res && res.final && res.final.target;
  if (t) L.circle([t.lat, t.lon], { radius: 380, color: '#fff', weight: 2, dashArray: '5 6', fill: false }).addTo(layer);
  if (res && res.pos) {
    L.circleMarker([res.pos.lat, res.pos.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#2f81ff', fillOpacity: 1 }).addTo(layer);
    pts.push([res.pos.lat, res.pos.lon]);
  }
  if (pts.length > 1) map.fitBounds(pts, { padding: [24, 24], maxZoom: 14 });
  else if (pts.length) map.setView(pts[0], 13);
}

async function mountMap() {
  const box = $('#znmap');
  if (!box || map) return;
  try { await loadLeaflet(); } catch { box.innerHTML = '<div class="zn-mut zn-off">Sin conexión: no se puede cargar el mapa. El análisis funciona igual.</div>'; return; }
  const L = window.L;
  if (!L || !box.isConnected || map) return;
  map = L.map(box, { zoomControl: true, attributionControl: true, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false }).setView(MALAGA, 12);
  map.attributionControl.setPrefix(false);
  const osm = L.tileLayer(TILES, { maxZoom: 17, attribution: '© OpenStreetMap', className: 'zn-tiles' }).addTo(map);
  let errors = 0;
  osm.on('tileerror', () => {
    if (++errors !== 3 || !map) return;
    map.removeLayer(osm);
    L.tileLayer(TILES_BACKUP, { maxZoom: 17, attribution: '© Esri · © OpenStreetMap', className: 'zn-tiles' }).addTo(map);
  });
  layer = L.layerGroup().addTo(map);
  trainLayer = L.layerGroup().addTo(map);
  paintMap(zoneView());
  trainHour = '';
  tickTrains();
  clearInterval(trainTimer);
  trainTimer = setInterval(tickTrains, 60e3);
  loadDatos().then(() => { trainHour = ''; tickTrains(); });
}

/** Pinta lo que cambia (sin tocar el interruptor ni el mapa ya montado). */
export function paintZonas() {
  const res = zoneView();
  paintFinal(res);
  const tl = $('#zntools');
  if (tl) tl.innerHTML = tools(res);
  if ($('#znmap')) { if (!map) mountMap(); else paintMap(res); }
}

/** Al salir de la pestaña o cerrar el centro: se quita el mapa (memoria). */
export function leaveZonas() {
  if (map) { try { map.remove(); } catch { /* ya no estaba */ } }
  map = null;
  layer = null;
  trainLayer = null;
  clearInterval(trainTimer);
  trainTimer = 0;
}

/** Respuesta corta para el asistente («¿dónde me conviene trabajar?»). */
export async function zonesAnswer() {
  const res = await analyzeZones(true);
  const f = res && res.final;
  if (!f) return { text: '⚠️ No he podido analizar las zonas ahora. Inténtalo en un momento.', speech: 'No he podido analizar las zonas.' };
  const opt = res.move.options && f.target ? res.move.options.find((o) => o.k === f.target.k) : null;
  return {
    text: '🗺️ **' + f.headline + '**\n' + f.reason + (opt ? '\nDistancia: ' + km(opt.km) + ' (≈ ' + opt.min + ' min)' : '') + '\nConfianza: ' + f.confidence + (f.alternative ? '\nAlternativa: ' + f.alternative : '') + (f.notes.length ? '\nℹ️ ' + f.notes[0] : ''),
    speech: f.headline + '. Confianza ' + f.confidence + '.',
    open: 'zonas',
  };
}

export function initZonas() {
  onClick('#znask', () => analyzeZones(true));
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'znon') {
      const c = cfg();
      if (e.target.checked) {
        const p = await currentPosition(true, 1).catch(() => null);
        c.on = true;
        save();
        toast(p ? '📍 Activado: desde ahora tus cobros guardan zona y hora.' : '🕒 Activado sin ubicación: solo se guardará la hora (da permiso de ubicación para las zonas).');
      } else {
        c.on = false;
        save();
        toast('Desactivado: los cobros ya no guardan zona ni hora.');
      }
    }
  });
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d && d.dataset && d.dataset.znsec) openSec = d.open ? d.dataset.znsec : openSec === d.dataset.znsec ? null : openSec;
  }, true);
}
