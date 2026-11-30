// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Intelligence · Pestaña «Zonas» del centro de operaciones: mapa de zonas calientes,
// «¿Dónde me conviene trabajar?», ¿me muevo o espero?, próximas oportunidades, mejores horarios,
// historial de zonas, calendario, informe del día y aprendizaje. Todo con tus datos reales;
// lo estimado se dice. Coste 0 €: cálculo en el móvil + mapa de OpenStreetMap.
import { FLIGHT_API } from '../config.js';
import { $, onClick, readFlag, toast, writeFlag } from '../dom.js';
import { loadLeaflet, TILES, TILES_BACKUP } from '../flight.js';
import { WEEKDAYS } from '../graficas.js';
import { createIntel, IAGENTS, ISTATE } from '../inteligencia.js';
import { AGP, AIRPORT_RE, currentPosition, geocode, trafficFactor } from '../ruta.js';
import { S, save } from '../store.js';
import { esc, eur, today } from '../utils.js';
import { addrKey, alertOf, bestHours, dailyReport, hexagon, hm, weekCalendar } from '../zonas.js';
import { ROBOT } from './enjambre.js';

const COLORS = { verde: '#22c55e', naranja: '#f59e0b', rojo: '#ef4444' };
const ACC = { coordinador: '#a78bfa', zonas: '#38bdf8', predictor: '#22d3ee', rentabilidad: '#34d399', eventos: '#fbbf24', aprendizaje: '#f472b6' };
// Estados del motor → aspecto del robot (mismas clases que el enjambre: solo «trabaja» si hay tarea)
const LOOK = { reposo: 'disponible', analizando: 'trabajando', aprendiendo: 'trabajando', esperando: 'esperando', lista: 'terminado', error: 'error' };
const FREQS = [[0, 'Solo cuando lo pida'], [15, 'Cada 15 min (con la app abierta)'], [30, 'Cada 30 min (con la app abierta)'], [60, 'Cada hora (con la app abierta)']];
const MALAGA = [36.7213, -4.4214];

const cfg = () => { S.cfg.zon = S.cfg.zon || {}; return S.cfg.zon; };
const missed = new Set(); // direcciones que OpenStreetMap no encontró (no se repiten en esta sesión)
let map = null;
let layer = null;
let lastTop = null;
let timer = null;
let openSec = null; // sección abierta (solo en esta sesión)

const engine = createIntel({
  onChange: () => paintAgents(),
  onLearn: (r) => { cfg().ml = { at: r.at, tested: r.tested, hit: r.hit, rate: r.rate, f: r.f, obs: r.obs, note: r.note }; save(); },
  tick: () => new Promise((r) => setTimeout(r, 0)),
});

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

/**
 * Llegadas a Málaga de las próximas 2 h (servicio de vuelos de Rutivo). Se guardan 30 min en el móvil:
 * repetir el análisis no gasta consultas. null si no hay servicio de vuelos; {error} si falla.
 */
async function fetchArrivals() {
  if (!FLIGHT_API) return null;
  try {
    const c = JSON.parse(readFlag('zonLlegadas') || 'null');
    if (c && Date.now() - c.got < 30 * 6e4) return c.data;
  } catch { /* caché rota: se vuelve a pedir */ }
  try {
    const r = await fetch(FLIGHT_API.replace(/\/$/, '') + '/llegadas', { referrerPolicy: 'no-referrer' });
    if (r.status === 404) return { error: 'el servicio de vuelos aún no tiene esta función' };
    if (!r.ok) return { error: r.status === 503 || r.status === 429 ? 'muchas consultas, en un rato' : 'error ' + r.status };
    const data = await r.json();
    writeFlag('zonLlegadas', JSON.stringify({ got: Date.now(), data }));
    return data;
  } catch {
    return { error: 'sin conexión' };
  }
}

/** Lanza el análisis (con los datos que haya). `force` = el conductor lo ha pedido. */
export async function analyzeZones(force = false) {
  let geo = {};
  const io = {
    state: S,
    pos: await currentPosition(false, 5).catch(() => null),
    traffic: trafficFactor(new Date()),
    learned: cfg().ml || {},
    arrivals: fetchArrivals,
    geocode: async () => { const r = await geocodeTransfers(); geo = r.geo; io.geo = geo; return r; },
  };
  const res = await engine.run(io, { force });
  if (res && force && res.final && res.final.target && res.final.target.score > 0) {
    const c = cfg();
    c.recs = [...(c.recs || []), { f: today(), h: new Date().getHours() + new Date().getMinutes() / 60, k: res.final.target.k, name: res.final.target.name, d: res.final.decision }].slice(-30);
    save();
  }
  if (res && !force) {
    const a = alertOf(lastTop, res.zones);
    if (a) toast(a.text);
  }
  if (res) lastTop = res.zones.find((z) => z.score > 0) || null;
  paintZonas();
  return res;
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
    '<small class="zn-note">Cada hexágono: lo que te dejó de media un servicio allí a esta hora. Actividad <b>estimada</b> con tus trabajos pasados, no pasajeros esperando. ✈️ = llegadas reales al aeropuerto.</small></div>' +
    '<div class="zn-ag" id="znag"></div>' +
    '<div id="zntools"></div></div>';
}

function paintAgents() {
  const box = $('#znag');
  if (!box) return;
  const it = engine.it;
  const busy = IAGENTS.find((a) => ['analizando', 'aprendiendo'].includes(it.agents[a.id].state));
  const w = 340 / IAGENTS.length;
  const nodes = IAGENTS.map((a, i) => {
    const st = it.agents[a.id].state;
    const x = w / 2 + i * w;
    return '<g class="en-n ' + LOOK[st] + '" transform="translate(' + x.toFixed(1) + ' 24)" style="--ac:' + ACC[a.id] + '"><g class="en-f" style="animation-delay:-' + (i * 0.6).toFixed(1) + 's"><circle class="en-halo" r="13"/><g transform="scale(.95)">' + ROBOT + '</g>' +
      (a.id === 'aprendizaje' && cfg().ml && cfg().ml.tested ? '<circle class="zn-learn" cx="9" cy="-10" r="2.6"/>' : '') + '<text y="22">' + esc(a.name) + '</text></g></g>';
  });
  const links = IAGENTS.slice(1).map((a, i) => '<line class="' + (busy && (busy.id === a.id || busy.id === 'coordinador') ? 'live' : '') + '" x1="' + (w / 2).toFixed(1) + '" y1="24" x2="' + (w / 2 + (i + 1) * w).toFixed(1) + '" y2="24"/>').join('');
  const line = busy ? busy.name + ': ' + ISTATE[it.agents[busy.id].state].toLowerCase() + '…' : it.runs ? 'Último análisis ' + hm(new Date(it.lastRun)) + (it.reused ? ' · ' + it.reused + ' reutilizado(s) sin repetir cálculos' : '') : 'En reposo: pulsa el botón para analizar';
  box.innerHTML = '<svg class="en-g zn-g" viewBox="0 0 340 52" aria-hidden="true"><g class="en-links">' + links + '</g>' + nodes.join('') + '</svg>' +
    '<ul class="zn-st">' + IAGENTS.map((a) => { const s = it.agents[a.id]; return '<li class="' + s.state + '" title="' + esc(a.role) + '"><b>' + esc(a.name) + '</b> ' + ISTATE[s.state] + (s.last ? '<small>' + esc(s.last) + '</small>' : '') + '</li>'; }).join('') + '</ul>' +
    '<div class="zn-line">' + esc(line) + '</div>';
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
  // Llegadas al aeropuerto (dato real)
  const ev = res && res.events;
  if (ev && (ev.flights || ev.error || ev.total === null)) {
    out.push(sec('vuelos', '✈️ Llegadas al aeropuerto', '<p>' + esc(ev.note) + '</p>' + (ev.flights && ev.flights.length ? '<table class="zn-t"><tr><th>Hora</th><th>Vuelo</th><th>Desde</th><th>T</th></tr>' + ev.flights.map((x) => '<tr><td>' + hm(new Date(x.at)) + '</td><td>' + esc(x.n) + '</td><td>' + esc(x.from) + '</td><td>' + esc(x.t) + '</td></tr>').join('') + '</table>' : '')));
  }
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
  out.push(sec('calendario', '📅 Calendario predictivo', '<ul class="zn-cal">' + cal.days.map((d) => '<li class="' + d.tag.replace(' ', '-') + '"><b>' + WEEKDAYS[d.wd].slice(0, 3) + ' ' + d.f.slice(8) + '</b><span>' + (d.avg === null ? '—' : eur(d.avg)) + '</span><small>' + d.tag + '</small></li>').join('') + '</ul><small>Estimación: lo que sueles ingresar ese día de la semana (Caja, últimas 8 semanas). No incluye eventos.</small>'));
  // 6 · Informe del día
  if (res) {
    const rep = dailyReport(c.recs, res.obs, today());
    out.push(sec('informe', '🧾 Informe de hoy', rep.length ? '<ul class="zn-list">' + rep.map((r) => '<li>' + hm(new Date(new Date().setHours(0, r.h * 60, 0, 0))) + ' · ' + esc(r.name) + ' → ' + (r.there ? r.there + ' cobro(s) allí (' + eur(r.eur) + ')' : r.worked ? 'cobraste en otra zona' : 'sin cobros con zona después') + '</li>').join('') + '</ul>' : '<p class="zn-mut">Hoy no has pedido recomendaciones todavía.</p>'));
  }
  // 7 · Aprendizaje personalizado
  const ml = c.ml;
  out.push(sec('aprende', '🧠 Aprendizaje', ml && ml.tested ? '<p>' + esc(ml.note) + '</p><p>Zonas ajustadas: ' + Object.keys(ml.f || {}).length + ' · última comprobación ' + new Date(ml.at).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + '</p><small>Cómo aprende: para cada trabajo reciente predice con los datos de antes y mira si acertó; las zonas que aciertan suben y las que fallan bajan.</small>' : '<p class="zn-mut">Todavía no ha aprendido nada: necesita al menos 8 trabajos con lugar y hora anteriores para comprobar sus predicciones.</p>'));
  // 8 · Ajustes
  out.push(sec('ajustes', '⚙️ Frecuencia y privacidad', '<label class="zn-f">Analizar automáticamente<select id="znfreq">' + FREQS.map(([v, l]) => '<option value="' + v + '"' + ((c.freq || 0) === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>' +
    '<small>Todo se calcula en tu móvil (0 €). Solo se conecta a OpenStreetMap para el mapa y para localizar direcciones de transfers (cada una una vez). Ningún agente apunta, cobra ni compra nada. Vuelos: llegadas a Málaga (se guardan 30 min). Conciertos y partidos: sin fuente conectada todavía.</small>'));
  return out.join('');
}

function paintMap(res) {
  const L = window.L;
  if (!map || !L || !layer) return;
  layer.clearLayers();
  const pts = [];
  const zones = res ? res.zones.filter((z) => z.score > 0) : [];
  const max = Math.max(0.01, ...zones.map((z) => z.score));
  // Estilo «mapa de demanda»: hexágonos de color con lo que te deja cada zona a esta hora
  for (const z of res ? res.zones.filter((x) => !x.score) : []) L.polygon(hexagon(z.lat, z.lon), { weight: 1, color: 'rgba(120,150,200,.35)', fillColor: '#64748b', fillOpacity: 0.12 }).bindTooltip(z.name + ' · ' + z.all + ' trabajo(s) en otras horas').addTo(layer);
  zones.forEach((z, i) => {
    const hx = L.polygon(hexagon(z.lat, z.lon), { weight: 1.5, color: COLORS[z.level], fillColor: COLORS[z.level], fillOpacity: 0.28 + 0.42 * (z.score / max) }).addTo(layer);
    if (i < 6) hx.bindTooltip(eur(z.avg), { permanent: true, direction: 'center', className: 'zn-hexlbl' });
    else hx.bindTooltip(z.name + ' · ' + eur(z.avg) + ' de media');
    pts.push([z.lat, z.lon]);
  });
  const ev = res && res.events;
  if (ev && ev.available && ev.total !== null && ev.total !== undefined) {
    L.marker([AGP.lat, AGP.lon], { icon: L.divIcon({ className: 'zn-plane', html: '✈️ ' + ev.total, iconSize: [52, 24], iconAnchor: [26, 40] }), zIndexOffset: 1000 }).bindTooltip(ev.total + ' llegadas en 2 h').addTo(layer);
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
  paintMap(engine.it.result);
}

/** Pinta lo que cambia (sin tocar el interruptor ni el mapa ya montado). */
export function paintZonas() {
  const res = engine.it.result;
  paintAgents();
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
    } else if (e.target.id === 'znfreq') {
      cfg().freq = +e.target.value || 0;
      save();
      schedule();
    }
  });
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d && d.dataset && d.dataset.znsec) openSec = d.open ? d.dataset.znsec : openSec === d.dataset.znsec ? null : openSec;
  }, true);
  schedule();
}

/** Análisis automático según la frecuencia elegida, solo con la app a la vista. */
function schedule() {
  clearInterval(timer);
  const min = cfg().freq || 0;
  if (!min) return;
  timer = setInterval(() => {
    if (document.visibilityState !== 'visible' || engine.it.running) return;
    if (Date.now() - (engine.it.lastRun || 0) < min * 6e4 - 5000) return;
    analyzeZones(false);
  }, 60e3);
}

export { engine as intelEngine };
