// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Intelligence: seis agentes que trabajan de verdad sobre tus zonas y un coordinador.
//
// Coste: 0 €. Todo se calcula en el móvil. Lo único que sale a internet es convertir las
// direcciones de recogida de tus transfers en coordenadas (OpenStreetMap, gratis, con caché:
// cada dirección se pregunta una sola vez) y, al abrir el mapa, sus teselas.
// Los agentes solo se activan cuando hace falta: si nada ha cambiado (mismos datos, misma zona
// y misma franja de 10 minutos) se reutiliza el último resultado y nadie «trabaja».
// Los estados cambian solo cuando empieza o termina una tarea real. Nunca escribe en la Caja,
// los servicios ni los precios: lo único que guarda es lo aprendido (por `onLearn`).
import { coordinate, costPerKm, coverage, eventsOf, heatmap, learn, moveOrWait, observations, predict, cellOf } from './zonas.js';

export const IAGENTS = [
  { id: 'coordinador', name: 'Coordinador', role: 'Junta los análisis, quita duplicados y contradicciones y da la recomendación final' },
  { id: 'zonas', name: 'Zonas', role: 'Mapa de calor con tus trabajos reales por lugar, día y hora' },
  { id: 'predictor', name: 'Predictor', role: 'Zonas para dentro de 30, 60 y 120 minutos, con confianza' },
  { id: 'rentabilidad', name: 'Rentabilidad', role: 'Km, tiempo y coste del desplazamiento: ¿me muevo o espero?' },
  { id: 'eventos', name: 'Eventos', role: 'Conciertos, partidos, ferias, vuelos y trenes (si hay una fuente fiable)' },
  { id: 'aprendizaje', name: 'Aprendizaje', role: 'Compara predicciones con lo que pasó y ajusta cada zona' },
];
export const ISTATE = { reposo: 'En reposo', analizando: 'Analizando', aprendiendo: 'Aprendiendo', esperando: 'Esperando datos', lista: 'Recomendación lista', error: 'Error de conexión' };
const MAX_LOG = 60;

/** Fuente de eventos: todavía no hay ninguna conectada (no se inventan eventos). */
export const NO_EVENTS = { available: false, note: 'Eventos: sin fuente pública conectada todavía (no invento conciertos ni partidos).' };

export function createIntel({ onChange = () => {}, onLearn = () => {}, now = () => new Date(), tick = () => Promise.resolve() } = {}) {
  const it = {
    agents: Object.fromEntries(IAGENTS.map((a) => [a.id, { state: 'reposo', last: '', at: 0 }])),
    log: [],
    result: null,
    running: false,
    key: '',
    runs: 0,
    reused: 0,
    lastRun: 0,
  };
  const emit = () => onChange(it);
  const log = (id, text) => {
    it.log.push({ t: now().getTime(), id, text });
    if (it.log.length > MAX_LOG) it.log.splice(0, it.log.length - MAX_LOG);
  };
  async function step(id, state, fn, done = 'lista') {
    const a = it.agents[id];
    a.state = state;
    emit();
    await tick();
    try {
      const out = await fn();
      a.state = out && out.wait ? 'esperando' : done;
      a.last = (out && out.summary) || '';
      a.at = now().getTime();
      log(id, a.last);
      return out;
    } catch (e) {
      a.state = 'error';
      a.last = 'No ha podido terminar: ' + ((e && e.message) || 'error');
      log(id, a.last);
      return null;
    } finally {
      emit();
    }
  }

  /**
   * Analiza. `io` = { state, pos, geo, traffic, learned } ya preparados (sin red aquí dentro,
   * salvo `geocode`, que solo se llama con direcciones que aún no están en la caché).
   */
  async function run(io, { force = false } = {}) {
    if (it.running) return it.result;
    const t = now();
    const state = io.state;
    const geo = io.geo || {};
    const pos = io.pos || null;
    const key = [(state.mov || []).length, (state.srv || []).length, Object.keys(geo).length, pos ? cellOf(pos.lat, pos.lon).k : '-', Math.floor(t.getTime() / 6e5)].join('|');
    if (!force && key === it.key && it.result) { it.reused += 1; return it.result; }
    it.running = true;
    it.runs += 1;
    try {
      // Datos de zonas (y direcciones nuevas → coordenadas, solo las que faltan)
      let geoErr = false;
      if (io.geocode) {
        await step('zonas', 'analizando', async () => {
          const r = await io.geocode();
          geoErr = !!(r && r.error);
          if (geoErr) throw new Error('sin conexión para localizar direcciones de transfers');
          return { summary: r && r.added ? r.added + ' dirección(es) nuevas localizadas' : 'Direcciones ya localizadas (caché)' };
        });
      }
      const obs = observations(state, io.geo || geo, t);
      const cov = coverage(state, obs, t);
      const factors = (io.learned && io.learned.f) || {};
      const zones = (await step('zonas', 'analizando', () => {
        const z = heatmap(obs, t, factors);
        return { zones: z, wait: !obs.length, summary: obs.length ? z.length + ' zona(s) con ' + cov.obs + ' trabajo(s) reales (' + cov.days + ' día(s))' : 'Sin trabajos con lugar y hora todavía' };
      }, 'lista') || {}).zones || [];
      if (geoErr) it.agents.zonas.state = 'error';
      const preds = (await step('predictor', 'analizando', () => {
        const p = predict(obs, t, factors);
        const any = p.some((x) => x.zones.length);
        return { p, wait: !any, summary: any ? p.map((x) => x.minutes + ' min: ' + (x.zones[0] ? x.zones[0].name : '—')).join(' · ') : 'Sin trabajos parecidos en las próximas 2 h' };
      }) || {}).p || [];
      const cost = costPerKm(state, t);
      const move = (await step('rentabilidad', 'analizando', () => {
        const m = moveOrWait({ zones, pos, costKm: cost.eur, traffic: io.traffic || 1.1 });
        return { m, wait: m.decision === 'sin-datos' || m.decision === 'sin-ubicacion', summary: m.text };
      }) || {}).m || { decision: 'sin-datos', text: '' };
      // Eventos: llegadas de vuelos (si el servicio de vuelos las da); lo demás, sin fuente todavía
      let events = NO_EVENTS;
      await step('eventos', 'analizando', async () => {
        const arr = io.arrivals ? await io.arrivals() : null;
        events = eventsOf(arr);
        if (events.error) throw new Error(events.note);
        return { wait: !events.available, summary: events.note };
      });
      // Aprendizaje: solo si hay trabajos nuevos desde la última vez (no se repite por repetir)
      let learned = io.learned || {};
      if (obs.length !== (learned.obs || 0)) {
        const l = await step('aprendizaje', 'aprendiendo', () => {
          const r = learn(obs, t, learned);
          return { r, wait: !r.tested, summary: r.note + (r.changed ? ' Ajustes de zona actualizados.' : '') };
        });
        if (l && l.r) {
          learned = l.r;
          if (l.r.tested) onLearn(l.r);
        }
      } else {
        it.agents.aprendizaje.last = learned.note || 'Sin trabajos nuevos: nada que aprender todavía';
      }
      const fin = await step('coordinador', 'analizando', () => {
        const c = coordinate({ cov, zones, predictions: preds, move, cost, events });
        return { c, summary: c.headline + ' (confianza ' + c.confidence + ')' };
      });
      it.result = { at: t.getTime(), obs, cov, zones, preds, move, cost, learned, final: fin && fin.c, pos, events };
      it.key = key;
      it.lastRun = t.getTime();
      return it.result;
    } finally {
      it.running = false;
      for (const a of Object.values(it.agents)) if (a.state === 'analizando' || a.state === 'aprendiendo') a.state = 'reposo';
      emit();
    }
  }
  return { it, run };
}
