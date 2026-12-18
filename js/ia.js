// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Inteligencia del asistente (Gemini), lado de la app.
//
// Rutivo entiende primero con sus reglas (gratis, sin internet, al momento).
// Solo cuando no entiende la frase, o se pide comparar/explicar/aconsejar, la
// conversación va a Gemini a través del Worker (la clave nunca está en la app).
// Gemini PIDE herramientas; aquí se comprueban y se ejecutan con los datos del
// propio conductor (S). Para apuntar algo nunca se guarda directamente: se
// devuelve una confirmación («¿Lo apunto?») que resuelve el asistente de siempre.
import { ask, periodOf } from './asistente.js';
import { isTip, hoursOf } from './jornada.js';
import { openShift, shiftStats, workDay } from './turno.js';
import { r2, sum } from './utils.js';

const PHRASE = {
  hoy: 'hoy', ayer: 'ayer', esta_semana: 'esta semana', semana_pasada: 'semana pasada', este_mes: 'este mes', mes_pasado: 'mes pasado',
  este_trimestre: 'trimestre', trimestre_pasado: 'trimestre pasado', este_ano: 'este ano', ano_pasado: 'ano pasado',
};
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const hm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Periodo pedido por Gemini → {from, to, label}. Si no es uno conocido, hoy. */
export function periodRange(name, now = new Date()) {
  return periodOf(PHRASE[name] || 'hoy', iso(now), 'hoy');
}

/** ¿Merece la pena preguntar a Gemini? Si las reglas no lo entienden, o se pide razonar. */
export function wantsAI(text, local) {
  const t = norm(text);
  if (!t.trim()) return false;
  if (/\b(compara|comparame|comparado|explica|explicame|por que|analiza|aconseja|aconsejame|consejo|recomiendas|que opinas|mejores dias|peores dias|rentable|rentabilidad|tendencia)\b/.test(t)) return true;
  // Frases que las reglas «entienden» a medias: dar una cifra de cómo vas, «¿cuánto me falta?», «¿qué día…más?»
  if (/^(pues |oye |mira )?(hoy )?(llevo|voy por) (unos |ya )?\d/.test(t) && !/\b(apunta|anota|mete|ingresa|registra|suma)/.test(t)) return true;
  if (/\bcuanto me (falta|queda)\b/.test(t) && !/\b(objetivo|meta)\b/.test(t)) return true;
  if (/\bque dia (he|e|ha) (trabajado|ganado|facturado|hecho) mas\b|\bmejor dia\b|\bpeor dia\b/.test(t)) return true;
  if (!local) return true;
  if (local.kind === 'answer' && /No te he entendido/.test(local.text || '')) return true;
  return false;
}

// ---------- Memoria del conductor (en su cuenta, borrable) ----------
export const MAX_FACTS = 12;
/** Teléfonos, emails, DNI/NIE, IBAN, tarjetas o matrículas: no se guardan. */
export const sensitive = (t) => /\S+@\S+\.\S+|\b\d{8}[a-z]\b|\b[xyz]\d{7}[a-z]\b|\b[a-z]{2}\d{2}(?:\s?\d{4}){3,}|\b(?:\d[\s-]?){9,}\b|\b\d{4}\s?[bcdfghjklmnprstvwxyz]{3}\b/i.test(String(t));
export const facts = (cfg) => (Array.isArray(cfg && cfg.iaMem) ? cfg.iaMem.filter((x) => typeof x === 'string').slice(-MAX_FACTS) : []);
/** Añade un dato a la memoria. Devuelve la lista nueva, o null si no se debe guardar. */
export function addFact(cfg, text) {
  const f = clip(text, 140);
  if (f.length < 3 || sensitive(f)) return null;
  const list = facts(cfg).filter((x) => norm(x) !== norm(f));
  list.push(f);
  return list.slice(-MAX_FACTS);
}

// ---------- Herramientas (datos REALES del conductor) ----------
const money = (list) => {
  const ins = list.filter((m) => m.t === 'in');
  const inc = r2(sum(ins, (m) => +m.i || 0));
  const out = r2(sum(list.filter((m) => m.t === 'out'), (m) => +m.i || 0));
  return {
    ingresos: inc, efectivo: r2(sum(ins.filter((m) => m.p === 'efectivo'), (m) => +m.i || 0)), tarjeta: r2(sum(ins.filter((m) => m.p === 'tarjeta'), (m) => +m.i || 0)),
    propinas: r2(sum(ins.filter(isTip), (m) => +m.i || 0)), gastos: out, neto: r2(inc - out), cobros: ins.filter((m) => !isTip(m)).length,
  };
};
const kmOfJ = (j) => (j && +j.kf > +j.ki && +j.ki >= 0 ? +j.kf - +j.ki : 0);

function resumen(state, args, now) {
  const p = periodRange(args.periodo, now);
  const wd = (m) => workDay(state, m, now) || m.f; // día de trabajo (lo de madrugada, con su turno)
  const list = (state.mov || []).filter((m) => m && wd(m) >= p.from && wd(m) <= p.to);
  const jor = (state.jor || []).filter((j) => j.f >= p.from && j.f <= p.to);
  const horas = r2(sum(jor, (j) => +hoursOf(j) || 0));
  const km = sum(jor, kmOfJ);
  return { periodo: p.label, desde: p.from, hasta: p.to, ...money(list), dias_trabajados: new Set(list.map((m) => m.f)).size, horas: horas || null, km: km || null, euros_hora: horas ? r2(money(list).neto / horas) : null };
}

function mejores(state, args, now) {
  const p = periodRange(args.periodo, now);
  const by = new Map();
  for (const m of state.mov || []) { const f = m && (workDay(state, m, now) || m.f); if (f && f >= p.from && f <= p.to) by.set(f, r2((by.get(f) || 0) + (m.t === 'in' ? +m.i || 0 : -(+m.i || 0)))); }
  const n = Math.max(1, Math.min(10, Math.floor(+args.cuantos || 3)));
  const list = [...by].map(([f, neto]) => ({ dia: f, semana: DIAS[new Date(f + 'T12:00:00').getDay()], neto })).sort((a, b) => (args.orden === 'peores' ? a.neto - b.neto : b.neto - a.neto));
  return { periodo: p.label, dias_con_datos: list.length, dias: list.slice(0, n) };
}

function turno(state, now) {
  const day = iso(now);
  const j = openShift(state, now);
  const hoy = money((state.mov || []).filter((m) => m && (workDay(state, m, now) || m.f) === day));
  const objetivo = +((state.cfg && state.cfg.objDia) || 0) || null;
  const out = { abierto: !!j, neto_hoy: hoy.neto, ingresos_hoy: hoy.ingresos, objetivo_diario: objetivo, falta_para_objetivo: objetivo ? Math.max(0, r2(objetivo - hoy.neto)) : null };
  if (j) {
    const st = shiftStats(state, j, now);
    Object.assign(out, { inicio: j.hi || null, horas: st.h, facturado_turno: st.inc, gastos_turno: st.out, cobros_turno: st.count, efectivo_turno: st.cash, tarjeta_turno: st.card });
  }
  return out;
}

function gastosConcepto(state, args, now) {
  const p = periodRange(args.periodo, now);
  const by = new Map();
  for (const m of state.mov || []) if (m.t === 'out' && m.f >= p.from && m.f <= p.to) { const c = clip(m.c || 'Sin concepto', 40); by.set(c, r2((by.get(c) || 0) + (+m.i || 0))); }
  return { periodo: p.label, total: r2(sum([...by.values()], (x) => x)), conceptos: [...by].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([concepto, euros]) => ({ concepto, euros })) };
}

function agenda(state, args, now) {
  const from = iso(now);
  const d = new Date(now); d.setDate(d.getDate() + Math.max(1, Math.min(60, Math.floor(+args.dias || 1))) - 1);
  const to = iso(d);
  const byTime = (a, b) => (a.f + (a.h || '')).localeCompare(b.f + (b.h || ''));
  const list = (state.srv || []).filter((s) => s.f >= from && s.f <= to).sort(byTime).slice(0, 15);
  // Sin nombres de pasajeros ni de clientes: a Gemini solo le llegan horas, lugares e importes
  const one = (s) => ({ fecha: s.f, hora: s.h || '', origen: clip(s.o, 40), destino: clip(s.d, 40), importe: +s.i || 0, cobrado: s.p !== 'pendiente', vuelo: s.vu ? 'sí' : 'no' });
  // El siguiente servicio, esté cuando esté (como el asistente de siempre): «¿cuál es mi próximo transfer?» nunca dice «ninguno» si lo hay
  const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const next = (state.srv || []).filter((s) => typeof s.f === 'string' && (s.f > from || (s.f === from && (!s.h || s.h >= hm)))).sort(byTime)[0];
  return { desde: from, hasta: to, servicios: list.map(one), proximo: next ? one(next) : null };
}

const spoken = (n) => { const e = Math.floor(n); const c = Math.round((n - e) * 100); return e + (e === 1 ? ' euro' : ' euros') + (c ? ' con ' + c : ''); };
const eur = (n) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

/** proponer_movimiento → la misma acción que crearía el asistente de siempre (conceptos, combustible…). */
export function proposeMovement(state, args, now) {
  const tipo = args.tipo === 'gasto' ? 'gasto' : args.tipo === 'ingreso' ? 'ingreso' : null;
  const pago = ['efectivo', 'tarjeta'].includes(args.pago) ? args.pago : null;
  const importe = r2(+args.importe);
  const concepto = clip(args.concepto, 40).replace(/[^\p{L}\p{N} .,'()-]/gu, '');
  if (!tipo) return { error: 'Falta si es ingreso o gasto.' };
  if (!(importe > 0 && importe <= 5000)) return { error: 'Importe no válido (entre 0,01 y 5.000 €).' };
  if (!pago) return { error: 'Falta si es en efectivo o con tarjeta. Pregúntaselo al conductor.' };
  const day = new Date(now);
  if (args.dia === 'ayer') day.setDate(day.getDate() - 1);
  const f = iso(day);
  // Primero, como si lo dijera el conductor: así se usan sus conceptos y el combustible va también a su pantalla
  const phrase = 'apunta ' + String(importe).replace('.', ',') + ' euros de ' + tipo + ' de ' + (concepto || (tipo === 'gasto' ? 'gasto' : 'carrera')) + ' ' + (pago === 'tarjeta' ? 'con tarjeta' : 'en efectivo');
  let action = null;
  try {
    const r = ask(phrase, state, now, { noConfirm: true }, {});
    if (r && r.kind === 'action' && r.action && r.action.list === 'mov') {
      const items = r.action.items || [r.action.item];
      const total = r2(sum(items, (x) => +x.i || 0));
      if (Math.abs(total - importe) < 0.005 && items.every((x) => x.t === (tipo === 'gasto' ? 'out' : 'in'))) action = r.action;
    }
  } catch { /* se construye a mano */ }
  if (!action) action = { list: 'mov', item: { f, t: tipo === 'gasto' ? 'out' : 'in', p: pago, i: importe, c: concepto || (tipo === 'gasto' ? 'Gasto' : 'Carrera') } };
  for (const it of action.items || [action.item]) it.f = f;
  const it = action.item;
  const what = eur(importe) + (tipo === 'gasto' ? ' de gasto (' : ' (') + it.c + ')' + (pago === 'tarjeta' ? ' con tarjeta' : ' en efectivo') + (args.dia === 'ayer' ? ', con fecha de ayer' : '');
  return {
    confirm: {
      action, text: (tipo === 'gasto' ? '🧾 Gasto apuntado: **' : '💶 Apuntado: **') + eur(importe) + '** · ' + pago + ' · ' + it.c,
      speech: (tipo === 'gasto' ? 'Gasto apuntado: ' : 'Apuntado: ') + spoken(importe) + (pago === 'tarjeta' ? ' con tarjeta' : ' en efectivo') + '.',
      ask: '🤔 ¿Apunto **' + what + '**?', askSpeech: '¿Apunto ' + spoken(importe) + (tipo === 'gasto' ? ' de gasto, ' : ', ') + it.c + (pago === 'tarjeta' ? ', con tarjeta?' : ', en efectivo?'),
    },
  };
}

/** proponer_servicio → un transfer pendiente de cobro, como al apuntarlo en Transfer. */
export function proposeService(state, args, now) {
  const f = String(args.fecha || '');
  const h = String(args.hora || '');
  // Fecha que existe de verdad (2026-02-31 no: el calendario la convertiría en otro día)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f + 'T12:00:00')) || iso(new Date(f + 'T12:00:00')) !== f) return { error: 'Fecha no válida (AAAA-MM-DD).' };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) return { error: 'Hora no válida (HH:MM).' };
  const ahead = (Date.parse(f + 'T12:00:00') - now.getTime()) / 864e5;
  if (ahead < -2 || ahead > 400) return { error: 'La fecha debe ser de hoy en adelante (o como mucho de ayer).' };
  const i = r2(Math.max(0, Math.min(5000, +args.importe || 0)));
  const vu = clip(args.vuelo, 10).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const item = { f, h, o: clip(args.origen, 60), d: clip(args.destino, 60), i, p: 'pendiente', cl: '', n: '', pa: clip(args.pasajero, 60).replace(/\[[a-zé]+\]/gi, '').trim(), vu: /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(vu) ? vu : '', tl: '', sv: '' };
  const fd = f.split('-').reverse().join('/');
  const route = (item.o ? ' de ' + item.o : '') + (item.d ? ' a ' + item.d : '');
  return {
    confirm: {
      action: { list: 'srv', item },
      text: '🚖 Transfer apuntado: **' + fd + ' ' + h + '**' + route + (i ? ' · ' + eur(i) : '') + (item.pa ? ' · ' + item.pa : ''),
      speech: 'Transfer apuntado para el ' + fd + ' a las ' + h + '.',
      ask: '🤔 ¿Apunto el transfer del **' + fd + ' a las ' + h + '**' + route + (i ? ' por ' + eur(i) : '') + (item.pa ? ' (' + item.pa + ')' : '') + '?',
      askSpeech: '¿Apunto el transfer del ' + fd + ' a las ' + h + route + (i ? ' por ' + spoken(i) : '') + '?',
    },
  };
}

/**
 * Ejecuta lo que pide Gemini. Devuelve {result} (se le devuelve a Gemini),
 * {confirm} (se pregunta al conductor antes de guardar) o {cfg} (ajuste a guardar).
 */
export function runTool(name, args, state, now = new Date()) {
  const a = args && typeof args === 'object' ? args : {};
  try {
    switch (name) {
      case 'resumen_caja': return { result: resumen(state, a, now) };
      case 'mejores_dias': return { result: mejores(state, a, now) };
      case 'turno_actual': return { result: turno(state, now) };
      case 'gastos_por_concepto': return { result: gastosConcepto(state, a, now) };
      case 'agenda_servicios': return { result: agenda(state, a, now) };
      case 'proponer_movimiento': { const r = proposeMovement(state, a, now); return r.error ? { result: { error: r.error } } : r; }
      case 'proponer_servicio': { const r = proposeService(state, a, now); return r.error ? { result: { error: r.error } } : r; }
      case 'poner_objetivo': {
        const e = Math.round(+a.euros);
        if (!(e >= 1 && e <= 2000)) return { result: { error: 'Objetivo no válido (1 a 2.000 €).' } };
        // Un ajuste también se pregunta antes (lo que lea Gemini no puede cambiarlo a escondidas)
        return { confirm: {
          action: { list: 'cfg', cfg: { objDia: e } },
          text: '🎯 Objetivo diario: **' + e + ' €**.', speech: 'Hecho. Tu objetivo diario es de ' + e + ' euros.',
          ask: '🎯 ¿Cambio tu objetivo diario a **' + e + ' €**?', askSpeech: '¿Cambio tu objetivo diario a ' + e + ' euros?',
        } };
      }
      case 'recordar': {
        const list = addFact(state.cfg, a.dato);
        return list ? { cfg: { iaMem: list }, result: { ok: true } } : { result: { ok: false, motivo: 'No se guarda: vacío o parece un dato sensible.' } };
      }
      default: return { result: { error: 'Herramienta desconocida.' } };
    }
  } catch {
    return { result: { error: 'No se ha podido consultar.' } };
  }
}

/**
 * Como runTool, más las herramientas que necesitan internet (el tiempo). `extra.weather(args)` → datos o error.
 * Los datos del tiempo no son del conductor: solo el sitio y la previsión.
 */
export async function runToolAsync(name, args, state, now = new Date(), extra = {}) {
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'buscar_internet') {
    const q = typeof a.pregunta === 'string' ? redact(a.pregunta.trim().slice(0, 300), knownNames(state)) : '';
    if (!q) return { result: { error: 'Falta qué buscar.' } };
    if (!extra.search) return { result: { error: 'La búsqueda en internet no está disponible ahora.' } };
    try { return { result: { respuesta: await extra.search(q) } }; } catch { return { result: { error: 'No se ha podido buscar en internet ahora.' } }; }
  }
  if (name !== 'consultar_tiempo') return runTool(name, args, state, now);
  if (!extra.weather) return { result: { error: 'El tiempo no está disponible ahora.' } };
  try {
    const lugar = typeof a.lugar === 'string' ? a.lugar.trim().slice(0, 60) : '';
    return { result: await extra.weather({ lugar, cuando: a.cuando === 'manana' ? 'manana' : 'hoy' }) };
  } catch {
    return { result: { error: 'No se ha podido mirar el tiempo ahora (¿sin internet?).' } };
  }
}

// ---------- Lo que nunca sale hacia Gemini ----------
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Nombres conocidos del conductor (pasajeros, clientes, agencias y el suyo propio), para taparlos. */
export function knownNames(state) {
  const set = new Set();
  const add = (n, full = true, words = true) => {
    const t = String(n || '').trim();
    if (t.length < 3) return;
    if (full) set.add(t);
    if (words) for (const w of t.split(/[\s,.;:/()-]+/)) if (w.length >= 4) set.add(w);
  };
  // Pasajeros: nombre completo y cada palabra («John»). Agencias/clientes: solo el nombre completo
  // (sus palabras sueltas pueden ser lugares: «Viajes Costa» no debe tapar «Costa del Sol»)
  for (const sv of state.srv || []) { add(sv.pa); add(sv.cl, true, false); }
  for (const k of Object.keys(state.cli || {})) add(k, true, false);
  if (state.cfg) add(state.cfg.nom);
  return [...set].sort((a, b) => b.length - a.length);
}
/** Tapa teléfonos, emails, DNI/NIE, cuentas y los nombres conocidos antes de enviar una frase. */
export function redact(text, names = []) {
  let t = String(text || '')
    .replace(/\S+@\S+\.\S+/g, '[email]')
    .replace(/\b[a-z]{2}\d{2}(?:\s?\d{4}){3,}\b/gi, '[cuenta]')
    .replace(/\b\d{8}[a-z]\b|\b[xyz]\d{7}[a-z]\b/gi, '[documento]')
    .replace(/\+?\d[\d\s.-]{7,}\d/g, (m) => (m.replace(/\D/g, '').length >= 9 ? '[teléfono]' : m));
  for (const n of names) t = t.replace(new RegExp('(^|[^\\p{L}\\p{N}])' + escRe(n) + '(?=$|[^\\p{L}\\p{N}])', 'giu'), '$1[cliente]');
  return t;
}
/** La conversación tal como sale hacia el servidor: frases tapadas (las herramientas ya no llevan nombres). */
export function outgoing(msgs, state) {
  const names = knownNames(state);
  // También los resultados de las herramientas (un concepto de gasto puede llevar el nombre de un cliente)
  return msgs.map((m) => (typeof m.content !== 'string' ? m : { ...m, content: redact(m.content, names) }));
}

/** El contexto que se manda con cada pregunta (sin nombre ni email). */
export const contextFor = (now = new Date(), driving = false, state = null) => {
  const c = { fecha: iso(now), hora: hm(now), dia: DIAS[now.getDay()], conduciendo: !!driving };
  if (state) c.cifras = quickFigures(state, now);
  return c;
};

/**
 * Cifras ya calculadas de los periodos más preguntados (solo números). Van con la pregunta para que
 * Gemini conteste a la primera, sin una vuelta más pidiendo herramientas: la respuesta llega antes.
 */
export function quickFigures(state, now = new Date()) {
  const out = {};
  for (const p of ['hoy', 'ayer', 'esta_semana', 'semana_pasada', 'este_mes', 'mes_pasado']) {
    const r = resumen(state, { periodo: p }, now);
    out[p] = { neto: r.neto, ingresos: r.ingresos, efectivo: r.efectivo, tarjeta: r.tarjeta, propinas: r.propinas, gastos: r.gastos, cobros: r.cobros, dias: r.dias_trabajados };
  }
  const t = turno(state, now);
  out.turno = { abierto: t.abierto, horas: t.horas ?? null, objetivo: t.objetivo_diario, falta: t.falta_para_objetivo };
  return out;
}

/** Para hablar: sin markdown ni emojis. */
export const toSpeech = (t) => String(t || '').replace(/\*\*?|__|`|#+\s/g, '').replace(/[\p{Extended_Pictographic}‍️]/gu, '').replace(/\s+/g, ' ').trim();

const ERRORS = {
  quota: 'Por hoy he llegado al límite de preguntas a la inteligencia. Te sigo atendiendo con lo básico.',
  unauthenticated: 'Para las preguntas avanzadas necesitas entrar con tu cuenta de Rutivo.',
  unverified: 'Para usar la inteligencia avanzada, confirma tu email (Más → Cuenta). Mientras, te atiendo con lo básico.',
  off: 'La inteligencia avanzada aún no está activada.',
  offline: 'Ahora no tengo conexión. Te atiendo con lo básico.',
  busy: 'La inteligencia está muy ocupada ahora mismo. Inténtalo en un momento.',
  upstream: 'No he podido consultar la inteligencia ahora. Inténtalo otra vez.',
};
export const errorText = (code) => ERRORS[code] || ERRORS.upstream;

/**
 * Una vuelta de conversación con Gemini. `history`: mensajes previos (formato
 * user/assistant/tool). Ejecuta las herramientas de consulta y vuelve a preguntar
 * (máximo 4 vueltas). Devuelve:
 *  {kind:'answer', text, history, stats} · {kind:'confirm', confirm, history, stats}
 *  {kind:'error', code} — `deps`: {url, token(), fetchFn, state, now, driving, onCfg(cfg), lockCfg, signal}
 *  (lockCfg = se está viendo el perfil de un trabajador: ni ajustes, ni memoria, ni transfers)
 */
export async function askAI(userText, history, deps) {
  const { url, token, fetchFn = fetch, state, now = new Date(), driving = false, onCfg = () => {}, signal, lockCfg = false, weather = null, search = null } = deps;
  const msgs = [...history, { role: 'user', content: clip(userText, 1500) }];
  const stats = { calls: 0, ms: 0, in: 0, out: 0, model: '', cache: false };
  for (let round = 0; round < 4; round++) {
    let tok;
    try { tok = await token(); } catch { tok = null; }
    if (!tok) return { kind: 'error', code: 'unauthenticated' };
    let res;
    const t0 = Date.now();
    try {
      res = await fetchFn(url, {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + tok },
        body: JSON.stringify({ messages: outgoing(trimHistory(msgs), state), mem: facts(state.cfg).map((f) => redact(f, knownNames(state))), ctx: contextFor(now, driving, state) }),
      });
    } catch (e) {
      if (e && e.name === 'AbortError') return { kind: 'error', code: 'aborted' };
      return { kind: 'error', code: 'offline' };
    }
    let body = null;
    try { body = await res.json(); } catch { /* */ }
    stats.calls++; stats.ms += Date.now() - t0;
    if (!res.ok || !body || !body.reply) return { kind: 'error', code: (body && body.error) || 'upstream' };
    stats.in += (body.usage && body.usage.in) || 0; stats.out += (body.usage && body.usage.out) || 0; stats.model = body.model || ''; stats.cache = stats.cache || !!body.cache;
    const { content, tool_calls: calls } = body.reply;
    if (!calls || !calls.length) {
      msgs.push({ role: 'assistant', content });
      return { kind: 'answer', text: content, history: msgs, stats };
    }
    msgs.push({ role: 'assistant', content: content || '', tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args || {}) }, ...(c.sig ? { extra_content: { google: { thought_signature: c.sig } } } : {}) })) });
    let pending = null;
    for (const c of calls) {
      // Cada herramienta pedida recibe su respuesta (Gemini exige todas las de la tanda en la vuelta siguiente)
      if (pending) { msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify({ omitido: 'Primero el conductor tiene que confirmar lo anterior.' }) }); continue; }
      const r = await runToolAsync(c.name, c.args, state, now, { weather, search });
      if (r.confirm && lockCfg && r.confirm.action.list === 'cfg') {
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify({ ok: false, motivo: 'Se está viendo la cuenta de otro conductor: sus ajustes no se cambian desde aquí.' }) });
        continue;
      }
      // En el perfil de un trabajador solo se guardan ingresos, gastos y jornadas: un transfer se perdería
      if (r.confirm && lockCfg && r.confirm.action.list === 'srv') {
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify({ ok: false, motivo: 'En el perfil de un trabajador no se apuntan transfers; solo ingresos y gastos. Que lo apunte desde «Mi perfil».' }) });
        continue;
      }
      if (r.confirm) {
        // El conductor confirma con «sí» (o los botones) y lo guarda el asistente de siempre
        msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify({ pendiente: 'La app ha preguntado al conductor si lo apunta.' }) });
        pending = r.confirm;
        continue;
      }
      if (r.cfg && lockCfg) r.result = { ok: false, motivo: 'Se está viendo la cuenta de otro conductor: sus ajustes y su memoria no se cambian desde aquí.' };
      else if (r.cfg) onCfg(r.cfg);
      msgs.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(r.result || {}) });
    }
    if (pending) {
      msgs.push({ role: 'assistant', content: toSpeech(pending.askSpeech) });
      return { kind: 'confirm', confirm: pending, history: msgs, stats };
    }
  }
  return { kind: 'error', code: 'upstream' };
}

/** Últimos mensajes (empezando por una frase del conductor) para no gastar de más. */
export function trimHistory(msgs, max = 20) {
  let out = msgs.slice(-max);
  while (out.length && out[0].role !== 'user') out = out.slice(1);
  return out.length ? out : msgs.slice(-1);
}
