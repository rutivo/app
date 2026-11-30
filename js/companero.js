// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Ruti, el compañero del taxista (funciones puras, sin pantalla, sin IA de pago, 0 €).
//
// Es una capa de personalidad sobre el asistente que ya existe: si la frase es de charla o de
// «¿cómo vamos?», contesta Ruti con tus datos reales; si no, sigue el asistente de siempre.
// - Una sola personalidad: cercana, tranquila, breve (pensada para quien conduce).
// - No se repite: elige una frase distinta de la última que dijo para lo mismo.
// - Memoria autorizada y pequeña, en tu cuenta (S.cfg.cp): nombre, si prefieres respuestas
//   cortas y qué avisos ya te dio hoy. Nada de audio ni conversaciones guardadas.
// - No finge conciencia: si se lo preguntas, lo dice claro.
// - Iniciativa con datos reales y con mesura: como mucho un aviso cada 45 minutos.
import { addDays, cleanMovements, weekdayOf, WEEKDAYS } from './graficas.js';
import { hoursOf } from './jornada.js';
import { bestJourney } from './mejorJornada.js';
import { r2 } from './utils.js';

export const DEFAULT_NAME = 'Ruti';
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿?¡!.,;:]/g, ' ').replace(/\s+/g, ' ').trim();
const eurTxt = (v) => (Math.round(v * 100) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const eurVoz = (v) => Math.round(v) + ' euros';
const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/** Preferencias del compañero (con valores por defecto). */
export function prefs(cfg = {}) {
  const c = (cfg && cfg.cp) || {};
  const name = String(c.name || '').trim().slice(0, 20);
  return { name: name || DEFAULT_NAME, short: !!c.short, hidden: !!c.hidden, nudges: c.nudges || {}, last: c.last || {} };
}

/** Elige una frase de `list` distinta de la última que se usó para `key` (memoria en `mem.last`). */
export function vary(list, key, mem = { last: {} }, rnd = Math.random) {
  const prev = mem.last[key];
  const pool = list.length > 1 ? list.filter((_, i) => i !== prev) : list;
  const pick = pool[Math.floor(rnd() * pool.length) % pool.length];
  mem.last[key] = list.indexOf(pick);
  return pick;
}

/** Cómo va el día: beneficio de hoy, frente a lo normal ese día de la semana, objetivo y horas. Datos reales. */
export function dayStatus(state, now = new Date()) {
  const today = isoDay(now);
  const mov = cleanMovements(state.mov).filter((m) => m.f === today);
  const inc = r2(mov.filter((m) => m.t === 'in').reduce((a, m) => a + m.i, 0));
  const out = r2(mov.filter((m) => m.t === 'out').reduce((a, m) => a + m.i, 0));
  const net = r2(inc - out);
  const goal = +((state.cfg && state.cfg.objDia) || 0);
  const j = (state.jor || []).find((x) => x && x.f === today);
  let hours = null;
  if (j && j.hi) hours = j.hf ? hoursOf(j) : r2(Math.max(0, (now.getHours() * 60 + now.getMinutes() - (+j.hi.slice(0, 2) * 60 + +j.hi.slice(3, 5))) / 60));
  const bj = bestJourney(state, addDays(today, -1)); // «un día normal»: solo días ya terminados
  const wd = WEEKDAYS[weekdayOf(today)];
  const usual = bj.enough ? (bj.weekdays.find((w) => w.name === wd) || {}).net : null;
  return { inc, out, net, goal, left: goal ? r2(goal - net) : null, hours, usual: usual || null, weekday: wd, hasData: inc > 0 || out > 0 };
}

const P = {
  hola: ['¡Hola{n}! Aquí estoy. ¿Cómo va la jornada?', '¡Buenas{n}! ¿Qué tal vamos?', 'Hola{n}. Yo listo, ¿y tú?'],
  gracias: ['¡A mandar!', 'Para eso estoy.', 'De nada, compañero.', '¡Siempre!'],
  bien: ['¡Así me gusta! Si necesitas algo, aquí estoy.', 'Me alegro. Seguimos.', 'Genial. Yo vigilo los números.'],
  cansado: ['Si puedes, busca un sitio seguro y descansa un rato.{h}', 'Para un momento en un lugar seguro, aunque sean diez minutos.{h}', 'Descansar también es trabajar bien. Busca dónde parar con seguridad.{h}'],
  quien: ['Soy {name}, tu compañero en Rutivo. Me sé tu caja, tus servicios y cómo va tu jornada.', 'Me llamo {name}. Llevo tus números y te aviso de lo importante.'],
  vivo: ['No, no tengo conciencia: soy un programa que usa tus datos y algo de memoria que tú autorizas. Pero aquí estoy para ayudarte.'],
  solo: ['No vas solo: yo estoy pendiente de tus números y de tu jornada. ¿Te cuento cómo vamos?', 'Aquí estamos los dos. ¿Repasamos cómo va el día?'],
};
const fill = (s, o) => s.replace('{n}', o.driver ? ', ' + o.driver : '').replace('{name}', o.name).replace('{h}', o.hours ? ' Llevas ' + o.hours + ' horas de jornada.' : '');

/**
 * Respuesta de Ruti, o null si no es charla suya (entonces contesta el asistente de siempre).
 * Devuelve {text, speech, mood, save?} — `save` = cambios de preferencias que hay que guardar.
 */
export function companionReply(input, state, now = new Date(), mem = { last: {} }, driver = '') {
  const t = norm(input);
  if (!t) return null;
  const p = prefs(state.cfg);
  const o = { name: p.name, driver };
  // Cambiar el nombre: «te voy a llamar Max» / «llámate Max»
  let m = t.match(/^(?:te (?:voy a )?llamar(?:e)?|llamate|quiero que te llames|a partir de ahora te llamas) ([a-zñ]{2,20})$/);
  if (m) { const n = m[1].charAt(0).toUpperCase() + m[1].slice(1); return { text: '¡Hecho! Desde ahora me llamo **' + n + '**.', speech: 'Hecho. Desde ahora me llamo ' + n + '.', mood: 'feliz', save: { name: n } }; }
  if (/\b(habla(me)? menos|respuestas (mas )?cortas|se mas breve|no te enrolles)\b/.test(t)) return { text: 'Entendido: seré breve.', speech: 'Entendido, seré breve.', mood: 'feliz', save: { short: true } };
  if (/\b(habla(me)? mas|explicate mas|respuestas (mas )?largas|con mas detalle)\b/.test(t)) return { text: 'Vale, te lo contaré con más detalle.', speech: 'Vale, con más detalle.', mood: 'feliz', save: { short: false } };
  if (/^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que pasa|holi)( (ruti|rutivo|compi|companero))?$/.test(t) || (p.name && t === 'hola ' + norm(p.name))) {
    const s = fill(vary(P.hola, 'hola', mem), o);
    return { text: s, speech: s, mood: 'feliz' };
  }
  if (/^(muchas )?gracias\b|^te lo agradezco|^gracias (ruti|compi|companero)/.test(t)) { const s = vary(P.gracias, 'gracias', mem); return { text: s, speech: s, mood: 'feliz' }; }
  if (/^(bien|muy bien|genial|todo bien|de lujo|tirando|aqui andamos)( y tu)?$/.test(t)) { const s = vary(P.bien, 'bien', mem); return { text: s, speech: s, mood: 'feliz' }; }
  if (/\b(como te llamas|quien eres|tu nombre|que eres)\b/.test(t)) { const s = fill(vary(P.quien, 'quien', mem), o); return { text: s, speech: s, mood: 'feliz' }; }
  if (/\b(estas vivo|tienes conciencia|eres (una )?persona|eres real|sientes)\b/.test(t)) { const s = P.vivo[0]; return { text: s, speech: s, mood: 'tranquilo' }; }
  if (/^(cuentame|dime|hablame|explicame) (algo|una cosa|algo interesante|algo bueno)$|^que me cuentas$|^alegrame el dia$/.test(t)) {
    const bj = bestJourney(state, addDays(isoDay(now), -1));
    const mine = bj.enough && bj.best ? ['Un dato tuyo: tu mejor día es el ' + bj.best.name.toLowerCase() + ', con ' + eurTxt(bj.best.net) + ' de beneficio de media.', 'Un dato tuyo: un día normal te deja ' + eurTxt(bj.avgDay.net) + ' de beneficio, después de ' + eurTxt(bj.avgDay.out) + ' de gastos.'] : [];
    const s = vary([...mine, 'Llevo la cuenta de todos tus cobros: conmigo no se pierde ni una carrera.', 'Un taxista puede hacer al año casi tantos kilómetros como una vuelta al mundo. ¿Cuántos llevas tú este mes?', 'Te cuento un secreto: los días que apuntas los km en la jornada, mis cuentas por hora y por kilómetro salen mucho más finas.'], 'algo', mem);
    return { text: s, speech: s, mood: 'feliz' };
  }
  if (/\b(me siento solo|estoy solo|me aburro|que aburrimiento)\b/.test(t)) { const s = vary(P.solo, 'solo', mem); return { text: s, speech: s, mood: 'tranquilo' }; }
  if (/\b(estoy|ando|voy) (muy )?(cansad[oa]|reventad[oa]|agotad[oa]|muert[oa]|hecho polvo)\b|\btengo (mucho )?sueno\b|\bme duermo\b/.test(t)) {
    const d = dayStatus(state, now);
    const s = fill(vary(P.cansado, 'cansado', mem), { ...o, hours: d.hours && d.hours >= 1 ? String(Math.round(d.hours * 10) / 10).replace('.', ',') : null });
    return { text: '😴 ' + s, speech: s, mood: 'tranquilo' };
  }
  // ¿Qué tal vamos hoy? / ¿Cómo voy? / ¿Cómo va el día?
  if (/^(que tal|como) (vamos|voy|va (el dia|la jornada|hoy)|llevo el dia|vamos hoy|voy hoy)( hoy)?$|^que tal (el dia|la jornada|hoy)$/.test(t)) {
    const d = dayStatus(state, now);
    if (!d.hasData) { const s = 'Todavía no hay nada apuntado hoy. En cuanto cobres algo, te voy contando.'; return { text: s, speech: s, mood: 'tranquilo' }; }
    const parts = ['Llevas ' + eurTxt(d.net) + ' de beneficio hoy'];
    const v = ['Llevas ' + eurVoz(d.net) + ' de beneficio'];
    let mood = 'tranquilo';
    if (d.usual) {
      const r = d.net / d.usual;
      const cmp = r >= 1.1 ? 'por encima de un ' + d.weekday.toLowerCase() + ' normal (' + eurTxt(d.usual) + ')' : r >= 0.9 ? 'como un ' + d.weekday.toLowerCase() + ' normal' : 'por debajo de un ' + d.weekday.toLowerCase() + ' normal (' + eurTxt(d.usual) + '), aunque el día sigue';
      parts.push(cmp);
      v.push(r >= 1.1 ? 'por encima de lo normal' : r >= 0.9 ? 'como un día normal' : 'algo por debajo de lo normal, pero queda jornada');
      if (r >= 1) mood = 'feliz';
    }
    if (d.goal) {
      if (d.left <= 0) { parts.push('🎯 objetivo de ' + eurTxt(d.goal) + ' cumplido'); v.push('y el objetivo ya está cumplido'); mood = 'feliz'; } else { parts.push('te faltan ' + eurTxt(d.left) + ' para tu objetivo'); v.push('te faltan ' + eurVoz(d.left) + ' para el objetivo'); }
    }
    if (d.hours && d.hours >= 1) parts.push(String(Math.round(d.hours * 10) / 10).replace('.', ',') + ' h de jornada');
    const text = parts.join(' · ') + '.';
    return { text, speech: p.short ? v[0] + '.' : v.join(', ') + '.', mood };
  }
  return null;
}

/**
 * Iniciativa: como mucho UN aviso útil, con datos reales, y solo si no se dio ya hoy.
 * `last` = cuándo fue el último aviso (ms). Devuelve {id, text, speech} o null.
 */
export function nudge(state, now = new Date(), approved = [], last = 0) {
  if (now.getTime() - last < 45 * 6e4) return null;
  const p = prefs(state.cfg);
  const today = isoDay(now);
  const given = (id) => p.nudges[id] === today;
  const d = dayStatus(state, now);
  if (d.goal && d.left !== null && d.left <= 0 && !given('obj')) return { id: 'obj', text: '🎯 ¡Objetivo del día cumplido! Llevas ' + eurTxt(d.net) + ' de beneficio.', speech: 'Objetivo del día cumplido. Buen trabajo.' };
  if (d.hours && d.hours >= 9 && !given('horas')) return { id: 'horas', text: '⏱️ Llevas ' + String(Math.round(d.hours * 10) / 10).replace('.', ',') + ' horas de jornada. Si puedes, haz una pausa en un sitio seguro.', speech: 'Llevas muchas horas. Si puedes, haz una pausa en un sitio seguro.' };
  // Gasto raro hoy: más del triple de tu gasto medio por apunte (90 días) y más de 50 €
  const outs = cleanMovements(state.mov).filter((m) => m.t === 'out');
  if (outs.length >= 10) {
    const avg = outs.reduce((a, m) => a + m.i, 0) / outs.length;
    const odd = outs.find((m) => m.f === today && m.i > 50 && m.i > avg * 3 && !given('gasto-' + m.id));
    if (odd) return { id: 'gasto-' + odd.id, text: '🧾 Hoy hay un gasto alto: ' + eurTxt(odd.i) + ' (' + (odd.c || 'sin concepto') + '). Tu gasto medio por apunte es ' + eurTxt(avg) + '. ¿Es correcto?', speech: 'Hoy hay un gasto más alto de lo normal. Revísalo cuando puedas.' };
  }
  const z = (approved || []).find((c) => c.from === 'zonas' && c.conf !== 'baja');
  if (z && !given('zona-' + now.getHours())) return { id: 'zona-' + now.getHours(), text: '🗺️ Por zonas, a esta hora: ' + z.text.charAt(0).toLowerCase() + z.text.slice(1) + ' (estimación con tus datos de otros días).', speech: 'Por zonas, a esta hora: ' + z.text + '.' };
  return null;
}
