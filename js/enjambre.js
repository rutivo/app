// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Enjambre de Rutivo: siete agentes que trabajan de verdad, coordinados, en el móvil.
//
// Cada agente hace un trabajo real con funciones que ya existían (Radar, Estadísticas,
// Caja) y deja constancia en el historial. Los estados (trabajando, terminado, error)
// cambian solo cuando ese trabajo empieza y termina: no hay animaciones de relleno.
// Sin IA de pago ni conexión: 0 €. Nunca cambia datos de la caja, servicios ni precios.
// Lo único que puede guardar es el aprendizaje del Analista, a través de `onLearn`.
import { cleanMovements } from './graficas.js';
import { cashStats } from './money.js';
import { dataAudit, forecast, metrics, profitability, serviceRanking } from './radar.js';
import { cacheKey, coordinate, evaluateLearning, learningOf } from './radarAnalista.js';
import { r2 } from './utils.js';

export const AGENTS = [
  { id: 'coordinador', name: 'Coordinador', icon: '🧭', role: 'Dirige el equipo, reparte el trabajo e integra los resultados' },
  { id: 'datos', name: 'Datos', icon: '🗂️', role: 'Ordena la información y comprueba que los cálculos cuadran' },
  { id: 'rentabilidad', name: 'Rentabilidad', icon: '💶', role: 'Ingresos, gastos, costes y beneficio real' },
  { id: 'servicios', name: 'Servicios', icon: '🚖', role: 'Estudia los servicios, proveedores y franjas' },
  { id: 'aprendizaje', name: 'Aprendizaje', icon: '🧠', role: 'Patrones, consejos y comprobar qué funcionó' },
  { id: 'asistencia', name: 'Asistencia', icon: '🎙️', role: 'Habla con el conductor y ejecuta sus órdenes autorizadas' },
  { id: 'supervision', name: 'Supervisión', icon: '🛡️', role: 'Revisa el trabajo de los demás y detecta errores' },
];
const NAME = Object.fromEntries(AGENTS.map((a) => [a.id, a.name]));
const MAX_LOG = 120;

/** Estado del enjambre (en memoria; lo que se aprende va a la cuenta por `onLearn`). */
export function createSwarm({ onChange = () => {}, onLearn = () => {}, now = () => Date.now(), tick = () => Promise.resolve() } = {}) {
  const sw = {
    agents: Object.fromEntries(AGENTS.map((a) => [a.id, { state: 'disponible', task: '', last: '', at: 0, ms: 0 }])),
    log: [],
    results: null,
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

  /** Un paso de un agente: «trabajando» mientras se ejecuta de verdad; «terminado» o «error» después. */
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
      a.state = 'terminado';
      a.last = out && out.summary ? out.summary : 'Hecho';
      log(id, null, 'done', a.last);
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
   * Ciclo completo de análisis. `getState` devuelve los datos de la cuenta abierta;
   * `today` el día (AAAA-MM-DD). Si los datos no han cambiado y no es forzado, no repite.
   */
  async function run(getState, today, { reason = 'automático', force = false } = {}) {
    const state = getState();
    const learn = learningOf(state.cfg);
    // Con datos dañados la clave puede fallar: se sigue igual y cada agente informa de su error
    let key;
    try { key = cacheKey(state, today, learn); } catch { key = 'sin-clave-' + now(); }
    if (sw.running) return { skipped: 'en curso' };
    if (!force && key === sw.key) return { skipped: 'sin cambios' };
    sw.running = true;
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

      res.rentabilidad = await step('rentabilidad', 'Analizar ingresos, gastos y beneficio', () => {
        const p = profitability(state, today, '30d');
        const f = forecast(state, today);
        const ch = p.change.net;
        say('rentabilidad', 'coordinador', '30 días: ' + p.cur.net + ' € limpio' + (ch === null ? '' : ' (' + (ch >= 0 ? '+' : '') + ch + ' % frente a los 30 anteriores)'));
        return { summary: p.cur.net + ' € limpio en 30 días' + (f.available ? ' · previsión del mes ' + f.net + ' €' : ''), p, f };
      });

      res.servicios = await step('servicios', 'Estudiar servicios, proveedores y franjas', () => {
        const from = new Date(new Date(today + 'T12:00:00').getTime() - 89 * 864e5).toISOString().slice(0, 10);
        const sr = serviceRanking(state, from, today);
        const best = sr.providers[0];
        const owed = sr.providers.reduce((a, x) => a + x.pending, 0);
        if (sr.count) say('servicios', 'aprendizaje', sr.count + ' servicios en 90 días' + (best ? '; mejor media: ' + best.name + ' (' + best.avg + ' €)' : '') + (owed ? '; pendiente de cobro ' + r2(owed) + ' €' : ''));
        else say('servicios', 'coordinador', 'Sin servicios de Transfer en 90 días: nada que estudiar');
        return { summary: sr.count ? sr.count + ' servicios estudiados' + (owed ? ' · ' + r2(owed) + ' € por cobrar' : '') : 'Sin servicios en 90 días', sr, owed: r2(owed) };
      });

      res.aprendizaje = await step('aprendizaje', 'Buscar patrones, consejos y comprobar resultados', () => {
        const ev = evaluateLearning(learn, state, today);
        if (ev.changed) onLearn(ev.learn); // solo guarda si de verdad hay algo nuevo comprobado
        const ana = coordinate(state, today, ev.learn);
        const recs = ana.recommendations.filter((r) => r.kind !== 'falta');
        say('aprendizaje', 'supervision', recs.length + ' consejo(s) con sus datos' + (ana.results.length ? ' · ' + ana.results.length + ' resultado(s) comprobados' : ''));
        return { summary: recs.length + ' consejo(s)' + (ev.changed ? ' · aprendizaje actualizado' : ''), ana, learned: ev.changed };
      });

      res.supervision = await step('supervision', 'Revisar el trabajo del equipo', () => {
        const problems = [];
        for (const id of ['datos', 'rentabilidad', 'servicios', 'aprendizaje']) if (sw.agents[id].state === 'error') problems.push(NAME[id] + ' falló');
        const p = res.rentabilidad && res.rentabilidad.p;
        if (p && ![p.cur.inc, p.cur.out, p.cur.net].every(Number.isFinite)) problems.push('Rentabilidad devolvió cifras no válidas');
        if (p && Math.abs(p.cur.inc - p.cur.out - p.cur.net) > 0.011) problems.push('Rentabilidad: ingresos − gastos no da el limpio');
        const recs = res.aprendizaje ? res.aprendizaje.ana.recommendations : [];
        const incomplete = recs.filter((r) => !r.title || !r.detected || !r.action || !r.confidence).length;
        if (incomplete) problems.push(incomplete + ' consejo(s) sin todos sus datos');
        for (const t of problems) sw.issues.push({ from: 'supervision', level: 'error', text: t });
        say('supervision', 'coordinador', problems.length ? problems.length + ' problema(s): ' + problems.join('; ') : 'Todo el trabajo revisado: sin errores');
        return { summary: problems.length ? problems.length + ' problema(s)' : 'Sin errores', problems };
      });

      await step('coordinador', 'Integrar resultados', () => {
        const recs = res.aprendizaje ? res.aprendizaje.ana.recommendations.filter((r) => r.kind !== 'falta').length : 0;
        return { summary: 'Análisis listo: ' + recs + ' consejo(s), ' + sw.issues.filter((i) => i.level !== 'info').length + ' aviso(s)' };
      });
      sw.results = res;
      sw.key = key;
      sw.runs++;
      sw.lastRun = now();
      return { ok: true, res };
    } finally {
      sw.running = false;
      for (const a of Object.values(sw.agents)) if (a.state === 'trabajando') a.state = 'disponible';
      emit();
    }
  }

  /** Trabajo de Asistencia: una orden del conductor, con quién la resuelve. */
  async function assist(text, to, fn) {
    say('asistencia', to || 'coordinador', 'Orden del conductor: «' + text + '»');
    return step('asistencia', 'Atender: «' + text.slice(0, 60) + '»', fn);
  }

  return { sw, run, assist, say };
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
