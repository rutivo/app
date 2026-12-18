// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Enjambre de Rutivo: ocho especialistas que trabajan de verdad, con un coordinador común.
//
// Un solo motor (antes había dos: Enjambre y Zonas). Cada agente hace un trabajo concreto con
// funciones puras que ya existían (Radar, Zonas, Caja) y solo con los datos que necesita;
// deja constancia en el historial; su estado cambia solo cuando su trabajo empieza y termina:
//   trabajando → completado | esperando (le faltan datos) | error.   «Pausado» lo pone la pantalla.
// Sin IA de pago ni conexión: 0 €. Nunca cambia datos de la Caja, servicios ni precios.
// Lo único que guarda es memoria verificable: aprendizaje del Radar (`onLearn`) y de Zonas (`onMemory`).
import { upcoming as nextHolidays, dayTypeStats } from './calendario.js';
import { cleanMovements } from './graficas.js';
import { cashStats } from './money.js';
import { dataAudit, forecast, metrics, profitability, serviceRanking } from './radar.js';
import { cacheKey, coordinate as radarCoordinate, evaluateLearning, learningOf } from './radarAnalista.js';
import { r2 } from './utils.js';
import { cellOf, checkPredictions, coordinate as zonesCoordinate, costPerKm, coverage, heatmap, learn as learnZones, moveOrWait, observations, predict, rememberPrediction } from './zonas.js';

export const AGENTS = [
  { id: 'coordinador', name: 'Coordinador', icon: '🧭', role: 'Reparte el trabajo, quita duplicados y aprueba las conclusiones finales', uses: 'Los resultados de los demás agentes' },
  { id: 'datos', name: 'Datos', icon: '🗂️', role: 'Comprueba que los datos son correctos y que los cálculos cuadran', uses: 'Caja, Gasolina, Jornada y Transfer (solo lectura)' },
  { id: 'zonas', name: 'Zonas', icon: '🗺️', role: 'Dónde y a qué hora has tenido trabajo; ¿me muevo o espero?', uses: 'Cobros con zona y hora · recogidas de Transfer · tu ubicación (con permiso)' },
  { id: 'predictor', name: 'Predictor', icon: '📈', role: 'Próximas 2 horas y cuánto acierta con lo que pasa de verdad', uses: 'Trabajos con lugar y hora · sus predicciones anteriores' },
  { id: 'rentabilidad', name: 'Rentabilidad', icon: '💶', role: 'Beneficio por hora, km, servicio y jornada; servicios Transfer', uses: 'Caja, Gasolina, Jornada (horas y km) y Transfer' },
  { id: 'eventos', name: 'Eventos', icon: '📅', role: 'Festivos, fines de semana y Semana Santa con tus datos', uses: 'Calendario oficial de festivos · tu Caja por tipo de día', pending: 'Conciertos, partidos y ferias: sin fuente fiable conectada' },
  { id: 'aprendizaje', name: 'Aprendizaje', icon: '🧠', role: 'Comprueba qué consejos y predicciones funcionaron y ajusta', uses: 'Consejos aplicados o descartados · predicciones comprobadas' },
  { id: 'supervision', name: 'Supervisión', icon: '🛡️', role: 'Revisa el trabajo de todos: errores y contradicciones', uses: 'Los resultados de todos los agentes' },
];
const NAME = Object.fromEntries(AGENTS.map((a) => [a.id, a.name]));
const MAX_LOG = 160;
const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/** Estado del enjambre (en memoria; lo verificable va a la cuenta por `onLearn` y `onMemory`). */
export function createSwarm({ onChange = () => {}, onLearn = () => {}, onMemory = () => {}, now = () => Date.now(), tick = () => Promise.resolve() } = {}) {
  const sw = {
    agents: Object.fromEntries(AGENTS.map((a) => [a.id, { state: 'disponible', task: '', last: '', at: 0, ms: 0 }])),
    log: [],
    results: null,
    approved: [],
    running: false,
    key: '',
    runs: 0,
    lastRun: 0,
    issues: [],
  };
  const emit = () => onChange(sw);
  const log = (from, to, kind, text) => {
    sw.log.push({ t: now(), from, to, kind, text });
    if (sw.log.length > MAX_LOG) sw.log.splice(0, sw.log.length - MAX_LOG);
  };
  const say = (from, to, text) => { log(from, to, 'msg', text); emit(); };
  let current = null; // el análisis en marcha (para que uno pedido espere al automático)

  /** Un paso de un agente: «trabajando» mientras se ejecuta de verdad; después completado, esperando o error. */
  async function step(id, task, fn) {
    const a = sw.agents[id];
    a.state = 'trabajando';
    a.task = task;
    a.at = now();
    log(id, null, 'start', task);
    emit();
    await tick(); // deja pintar el estado antes de calcular
    const t0 = now();
    try {
      const out = await fn();
      a.ms = now() - t0;
      a.state = out && out.wait ? 'esperando' : 'terminado';
      a.last = out && out.summary ? out.summary : 'Hecho';
      log(id, null, out && out.wait ? 'wait' : 'done', a.last);
      emit();
      return out;
    } catch (e) {
      a.ms = now() - t0;
      a.state = 'error';
      a.last = 'Error: ' + (e && e.message ? e.message : String(e));
      log(id, null, 'error', a.last);
      emit();
      return null;
    }
  }

  /**
   * Ciclo completo. `getState` = datos de la cuenta; `today` = AAAA-MM-DD.
   * `zones` = { pos, geo, traffic, at, geocode? } para Zonas (sin red salvo `geocode`, que solo se pasa
   * cuando el conductor lo pide). Si nada ha cambiado y no es forzado, no repite (caché).
   */
  async function run(getState, today, { reason = 'automático', force = false, zones = {} } = {}) {
    const state = getState();
    const learn = learningOf(state.cfg);
    const at = zones.at ? new Date(zones.at) : new Date(now());
    const zcfg = (state.cfg && state.cfg.zon) || {};
    let obs0 = [];
    try { obs0 = observations(state, zones.geo || {}, at); } catch { obs0 = []; }
    // Con datos dañados la clave puede fallar: se sigue igual y cada agente informa de su error
    let key;
    try {
      key = cacheKey(state, today, learn) + '|' + (zones.pos ? cellOf(zones.pos.lat, zones.pos.lon).k : '-') + '|' + Object.keys(zones.geo || {}).length +
        // Con trabajos localizados, la predicción depende de la hora: se renueva cada media hora
        '|' + (obs0.length ? Math.floor(at.getTime() / 18e5) : '');
    } catch { key = 'sin-clave-' + now(); }
    // Si ya hay un análisis en marcha: uno automático se salta; uno pedido espera a que acabe y se hace
    if (sw.running) {
      if (!force || !current) return { skipped: 'en curso' };
      for (let i = 0; i < 5 && sw.running && current; i++) await current.catch(() => {});
      if (sw.running) return { skipped: 'en curso' };
    }
    if (!force && key === sw.key) return { skipped: 'sin cambios' };
    sw.running = true;
    let release;
    current = new Promise((r) => { release = r; });
    sw.issues = [];
    const res = {};
    try {
      await step('coordinador', 'Planificar el análisis (' + reason + ')', () => {
        const n = (state.mov || []).length + (state.srv || []).length + (state.gas || []).length + (state.jor || []).length;
        say('coordinador', 'datos', 'Revisa los ' + n + ' registros de la cuenta antes de calcular');
        return { summary: n + ' registros a estudiar' };
      });

      res.datos = await step('datos', 'Ordenar datos y comprobar cálculos', () => {
        const mov = state.mov || [];
        const valid = cleanMovements(mov);
        const bad = mov.length - valid.length;
        const month = today.slice(0, 7);
        // Mismo dinero calculado de dos formas: la de la Caja y la del Radar. Deben coincidir.
        const caja = cashStats(valid.filter((m) => String(m.f).startsWith(month)));
        const radar = metrics(state, month + '-01', today);
        const cajaNet = r2(caja.in - caja.out);
        const ok = Math.abs(cajaNet - radar.net) < 0.011;
        const audit = dataAudit(state, today);
        if (bad) sw.issues.push({ from: 'datos', level: 'aviso', text: bad + ' apunte(s) de la Caja con fecha o importe no válidos: no cuentan en ningún cálculo.' });
        if (!ok) sw.issues.push({ from: 'datos', level: 'error', text: 'La Caja (' + cajaNet + ' €) y el análisis (' + radar.net + ' €) no coinciden este mes.' });
        for (const i of audit) sw.issues.push({ from: 'datos', level: i.level, text: i.area + ': ' + i.text });
        say('datos', 'rentabilidad', ok ? 'Cálculos verificados: Caja y análisis coinciden (' + cajaNet + ' € este mes)' : 'Ojo: hay una diferencia en los cálculos del mes');
        return { summary: (ok ? 'Cálculos verificados' : 'Diferencia detectada') + (audit.length ? ' · ' + audit.length + ' aviso(s) de datos' : ''), ok, bad, audit, cajaNet };
      });

      res.rentabilidad = await step('rentabilidad', 'Beneficio por hora, km, servicio y Transfer', () => {
        const p = profitability(state, today, '30d');
        const f = forecast(state, today);
        const from = new Date(new Date(today + 'T12:00:00').getTime() - 89 * 864e5).toISOString().slice(0, 10);
        const sr = serviceRanking(state, from, today);
        const owed = r2(sr.providers.reduce((a, x) => a + x.pending, 0));
        const cost = costPerKm(state, at);
        const ch = p.change.net;
        say('rentabilidad', 'coordinador', '30 días: ' + p.cur.net + ' € limpio' + (ch === null ? '' : ' (' + (ch >= 0 ? '+' : '') + ch + ' % frente a los 30 anteriores)') +
          (p.cur.perHour ? ' · ' + p.cur.perHour + ' €/h' : '') + (sr.count ? ' · ' + sr.count + ' servicios Transfer' : ''));
        return { summary: p.cur.net + ' € limpio en 30 días' + (f.available ? ' · previsión del mes ' + f.net + ' € (estimación)' : '') + (owed ? ' · ' + owed + ' € por cobrar' : ''), p, f, sr, owed, cost };
      });

      const obs = obs0;
      const cov = coverage(state, obs, at);
      const factors = (zcfg.ml && zcfg.ml.f) || {};
      res.zonas = await step('zonas', 'Mapa de zonas para esta hora', async () => {
        if (zones.geocode) {
          const g = await zones.geocode();
          if (g && g.error) sw.issues.push({ from: 'zonas', level: 'info', text: 'Sin conexión para localizar direcciones de Transfer nuevas: se usan las ya conocidas.' });
          if (g && g.geo) zones.geo = g.geo;
        }
        const o = zones.geocode ? observations(state, zones.geo || {}, at) : obs;
        const z = heatmap(o, at, factors);
        const cost = res.rentabilidad ? res.rentabilidad.cost : costPerKm(state, at);
        const move = moveOrWait({ zones: z, pos: zones.pos || null, costKm: cost.eur, traffic: zones.traffic || 1.1 });
        if (o.length) say('zonas', 'predictor', z.filter((x) => x.score > 0).length + ' zona(s) con actividad a esta hora · ' + move.text);
        return { wait: !o.length, summary: o.length ? cov.obs + ' trabajo(s) con lugar y hora en ' + cov.days + ' día(s)' : 'Sin cobros con zona y hora todavía (actívalo en Zonas)', obs: o, zones: z, move, cov: o === obs ? cov : coverage(state, o, at) };
      });
      const zObs = res.zonas ? res.zonas.obs : obs;

      res.predictor = await step('predictor', 'Próximas 2 horas y comprobar predicciones', () => {
        const preds = predict(zObs, at, factors);
        let mem = zcfg.pred || [];
        const chk = checkPredictions(mem, zObs, at);
        mem = chk.mem;
        const rem = rememberPrediction(mem, preds, at);
        if (chk.changed || rem.changed) onMemory({ pred: rem.mem });
        const any = preds.some((p) => p.zones.length);
        if (chk.checked) say('predictor', 'aprendizaje', 'Últimas 4 semanas: acerté ' + chk.hits + ' de ' + chk.checked + ' predicciones comprobables');
        return { wait: !any, summary: any ? preds.map((p) => p.minutes + ' min: ' + (p.zones[0] ? p.zones[0].name : '—')).join(' · ') + (chk.checked ? ' · acierto ' + Math.round(chk.rate * 100) + ' %' : '') : 'Sin trabajos parecidos en las próximas 2 h', preds, mem: rem.mem, check: chk };
      });

      res.eventos = await step('eventos', 'Festivos y tipo de día', () => {
        const st = dayTypeStats(state, today, 365);
        const next = nextHolidays(today, 14);
        const parts = [];
        if (next.length) parts.push('Próximo: ' + next[0].name + ' (' + next[0].f.slice(8) + '/' + next[0].f.slice(5, 7) + ')');
        if (st.festivo.days) parts.push(st.festivo.days + ' festivo(s) trabajados');
        if (next.length) say('eventos', 'coordinador', parts.join(' · '));
        return { summary: (parts.join(' · ') || 'Sin festivos en las próximas 2 semanas') + '. Conciertos y partidos: sin fuente', st, next };
      });

      res.aprendizaje = await step('aprendizaje', 'Comprobar consejos y predicciones; buscar patrones', () => {
        const ev = evaluateLearning(learn, state, today);
        if (ev.changed) onLearn(ev.learn); // solo guarda si de verdad hay algo nuevo comprobado
        const ana = radarCoordinate(state, today, ev.learn);
        const recs = ana.recommendations.filter((r) => r.kind !== 'falta');
        // Zonas: se prueba con datos de antes de cada día; solo si hay trabajos nuevos
        let zl = zcfg.ml || null;
        if (zObs.length && zObs.length !== ((zl && zl.obs) || 0)) {
          const r = learnZones(zObs, at, zl || {});
          if (r.tested) { zl = { at: r.at, tested: r.tested, hit: r.hit, rate: r.rate, f: r.f, obs: r.obs, note: r.note }; onMemory({ ml: zl }); }
        }
        say('aprendizaje', 'supervision', recs.length + ' consejo(s) con sus datos' + (ana.results.length ? ' · ' + ana.results.length + ' resultado(s) comprobados' : '') + (zl && zl.tested ? ' · zonas: ' + zl.note : ''));
        return { summary: recs.length + ' consejo(s)' + (ev.changed ? ' · aprendizaje actualizado' : '') + (zl && zl.tested ? ' · zonas: acierto ' + Math.round(zl.rate * 100) + ' %' : ''), ana, learned: ev.changed, zl };
      });

      res.supervision = await step('supervision', 'Revisar el trabajo del equipo', () => {
        const problems = [];
        for (const id of ['datos', 'rentabilidad', 'zonas', 'predictor', 'eventos', 'aprendizaje']) if (sw.agents[id].state === 'error') problems.push(NAME[id] + ' falló');
        const p = res.rentabilidad && res.rentabilidad.p;
        if (p && ![p.cur.inc, p.cur.out, p.cur.net].every(Number.isFinite)) problems.push('Rentabilidad devolvió cifras no válidas');
        if (p && Math.abs(p.cur.inc - p.cur.out - p.cur.net) > 0.011) problems.push('Rentabilidad: ingresos − gastos no da el limpio');
        const recs = res.aprendizaje ? res.aprendizaje.ana.recommendations : [];
        const incomplete = recs.filter((r) => !r.title || !r.detected || !r.action || !r.confidence).length;
        if (incomplete) problems.push(incomplete + ' consejo(s) sin todos sus datos');
        // Contradicción: Zonas manda moverse, pero el predictor ve que esa zona se apaga en la próxima hora
        const mv = res.zonas && res.zonas.move;
        const p60 = res.predictor && res.predictor.preds.find((x) => x.minutes === 60);
        if (mv && mv.decision === 'moverse' && p60 && p60.zones.length && !p60.zones.some((z) => z.k === mv.best.k)) {
          sw.issues.push({ from: 'supervision', level: 'aviso', text: 'Zonas recomienda ' + mv.best.name + ', pero en la próxima hora esa zona pierde fuerza: confianza rebajada.' });
          mv.lowered = true;
        }
        for (const t of problems) sw.issues.push({ from: 'supervision', level: 'error', text: t });
        say('supervision', 'coordinador', problems.length ? problems.length + ' problema(s): ' + problems.join('; ') : 'Todo el trabajo revisado: sin errores' + (mv && mv.lowered ? ' (una contradicción resuelta)' : ''));
        return { summary: problems.length ? problems.length + ' problema(s)' : 'Sin errores' + (mv && mv.lowered ? ' · 1 contradicción resuelta' : ''), problems };
      });

      await step('coordinador', 'Aprobar conclusiones', () => {
        const z = res.zonas || { zones: [], move: { decision: 'sin-datos' }, cov: coverage(state, [], at) };
        res.final = zonesCoordinate({ cov: z.cov, zones: z.zones, predictions: res.predictor ? res.predictor.preds : [], move: z.move, cost: res.rentabilidad ? res.rentabilidad.cost : { real: false }, events: null });
        if (z.move.lowered && res.final.confidence === 'alta') res.final.confidence = 'media';
        if (z.move.lowered && res.final.confidence === 'media') res.final.confidence = 'baja';
        sw.approved = approve(res, sw.issues);
        return { summary: sw.approved.length + ' conclusión(es) aprobada(s) · ' + sw.issues.filter((i) => i.level !== 'info').length + ' aviso(s)' };
      });
      sw.results = res;
      sw.key = key;
      sw.runs++;
      sw.lastRun = now();
      return { ok: true, res };
    } finally {
      sw.running = false;
      for (const a of Object.values(sw.agents)) if (a.state === 'trabajando') a.state = 'disponible';
      release();
      emit();
    }
  }

  /** Una orden del conductor (asistente): el coordinador se la pasa al agente que toca y este responde. */
  async function assist(text, to, fn) {
    const who = to && NAME[to] ? to : 'coordinador';
    say('coordinador', who, 'Orden del conductor: «' + text + '»');
    try {
      const out = await fn();
      return out || { ok: true };
    } catch (e) {
      log(who, null, 'error', 'No ha podido atender la orden: ' + ((e && e.message) || e));
      emit();
      return null;
    }
  }

  return { sw, run, assist, say };
}

/**
 * Conclusiones que aprueba el coordinador (como mucho 3): breves, con su motivo y su confianza.
 * Orden: errores de datos → zona (si hay datos) → consejos económicos → falta de información.
 */
export function approve(res, issues = []) {
  const out = [];
  const err = issues.find((i) => i.level === 'error');
  if (err) out.push({ from: err.from, text: 'Revisa tus datos antes de fiarte de los análisis', why: err.text, conf: 'alta' });
  const fin = res.final;
  const cov = res.zonas && res.zonas.cov;
  if (fin && fin.target && fin.target.score > 0 && cov && cov.level !== 'baja' && cov.level !== 'sin datos' && fin.confidence !== 'baja') {
    out.push({ from: 'zonas', text: fin.headline, why: fin.reason, conf: fin.confidence });
  }
  const recs = res.aprendizaje ? res.aprendizaje.ana.recommendations.filter((r) => r.kind !== 'falta' && r.kind !== 'logro' && r.confidence !== 'baja') : [];
  // Un consejo por tema (días, horas, gasolina…): dos que dicen lo mismo con otras palabras no se aprueban juntos
  const topics = new Set();
  for (const r of recs) {
    if (out.length >= 3) break;
    const t = r.topic === 'organizacion' ? 'dias' : r.topic || r.id;
    if (topics.has(t)) continue;
    topics.add(t);
    out.push({ from: 'rentabilidad', id: r.id, text: r.title, why: r.detected, conf: r.confidence });
  }
  if (out.length < 3 && (!cov || cov.level === 'sin datos' || cov.level === 'baja')) {
    out.push({ from: 'coordinador', text: 'Tengo poca información para predecir zonas con fiabilidad', why: cov && cov.obs ? 'Solo ' + cov.obs + ' trabajo(s) con lugar y hora.' : 'Activa «Guardar zona y hora de mis cobros» en Zonas.', conf: 'alta' });
  }
  // Con datos suficientes pero sin trabajo habitual a esta hora (de madrugada, por ejemplo): se dice, en vez de callar
  if (!out.length && cov && (cov.level === 'media' || cov.level === 'alta')) {
    out.push({ from: 'coordinador', text: 'A esta hora no veo zonas con trabajo habitual', why: 'Tus ' + cov.obs + ' trabajo(s) con lugar y hora son de otras franjas. Vuelve a mirarlo en un rato.', conf: 'media' });
  }
  return out.slice(0, 3);
}

/** Resumen corto para la línea del mini-enjambre. */
export function swarmLine(sw) {
  const busy = AGENTS.find((a) => sw.agents[a.id].state === 'trabajando');
  if (busy) return busy.name + ': ' + sw.agents[busy.id].task.toLowerCase();
  if (!sw.runs) return 'Preparando el primer análisis…';
  const recs = sw.results && sw.results.aprendizaje ? sw.results.aprendizaje.ana.recommendations.filter((r) => r.kind !== 'falta').length : 0;
  const issues = sw.issues.filter((i) => i.level !== 'info').length;
  return recs + ' consejo(s) · ' + (issues ? issues + ' aviso(s)' : 'datos correctos');
}

export { isoDay };
