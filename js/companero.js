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
import { bestHours } from './zonas.js';
import { openShift, shiftStats } from './turno.js';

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
  // Turno abierto que empezó AYER (p. ej. 20:00 → madrugada): se cuenta el turno entero, no el día nuevo a cero
  const sh = openShift(state, now);
  if (sh && sh.f !== today) {
    const st = shiftStats(state, sh, now);
    const goal = +((state.cfg && state.cfg.objDia) || 0);
    return { inc: st.inc, out: st.out, net: st.ben, goal, left: goal ? r2(goal - st.ben) : null, hours: st.h, usual: null, weekday: WEEKDAYS[weekdayOf(sh.f)], hasData: st.inc > 0 || st.out > 0, shift: true };
  }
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
  animo: ['Ánimo{n}: los días flojos también pasan. Tú sigue, que yo llevo las cuentas.', 'Venga{n}, que lo estás haciendo bien. Una carrera buena cambia el día.', 'Cada carrera suma. Respira, bebe agua y a por la siguiente.'],
  casa: ['Buen trabajo hoy{n}. Descansa, que mañana seguimos.', 'Hasta mañana{n}. Conduce con cuidado hasta casa.', 'A descansar{n}, que te lo has ganado.'],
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
  const hTxt = (h) => String(Math.round(h * 10) / 10).replace('.', ',');
  // ¿Cuántas horas llevo?
  if (/\b(cuantas horas (llevo|voy|he hecho|he trabajado|tengo)|cuanto (tiempo|rato) llevo( trabajando| currando| de jornada)?)\b/.test(t)) {
    const d = dayStatus(state, now);
    if (d.hours === null) { const s = 'No tengo tu jornada de hoy: dale a «Empezar jornada» y te llevo la cuenta de las horas.'; return { text: s, speech: s, mood: 'tranquilo' }; }
    const ph = d.hours >= 0.5 && d.hasData ? r2(d.net / d.hours) : null;
    const text = '⏱️ Llevas ' + hTxt(d.hours) + ' h de jornada' + (ph !== null ? ', a ' + eurTxt(ph) + ' por hora' : '') + '.' + (d.hours >= 10 ? ' Ya es mucho: piensa en descansar.' : '');
    return { text, speech: 'Llevas ' + hTxt(d.hours) + ' horas' + (ph !== null ? ', a ' + eurVoz(ph) + ' la hora' : '') + '.' + (d.hours >= 10 ? ' Piensa en descansar.' : ''), mood: 'tranquilo' };
  }
  // ¿Cuál es mi mejor hora?
  if (/\b(mejor(es)? (hora|horas|franja|franjas|horario)|a que hora (gano|se gana|saco|facturo) mas|cuando (gano|saco|facturo) mas)\b/.test(t)) {
    const hs = bestHours({ mov: (state.mov || []).filter((x) => x && x.f >= addDays(isoDay(now), -90)) }).filter((b) => b.days >= 3).slice(0, 2);
    if (!hs.length) { const s = 'Aún no sé tus mejores horas: necesito cobros con su hora de al menos tres días distintos. Con unos días más te lo digo.'; return { text: s, speech: s, mood: 'tranquilo' }; }
    const text = '🕒 Tu mejor franja es de ' + hs[0].label + ' (' + eurTxt(hs[0].perDay) + ' de media cada día que trabajas a esa hora)' + (hs[1] ? '; después, ' + hs[1].label + ' (' + eurTxt(hs[1].perDay) + ')' : '') + '.';
    return { text, speech: 'Tu mejor franja es de ' + hs[0].label.replace('–', ' a ').replace(' h', ' horas') + '.', mood: 'feliz' };
  }
  // ¿Debería parar? / ¿Me compensa seguir? / ¿Sigo o paro?
  if (/\b(deberia (parar|irme|dejarlo)|paro ya|sigo o (paro|lo dejo)|me compensa seguir|merece la pena seguir|vale la pena seguir|lo dejo por hoy)\b/.test(t)) {
    const d = dayStatus(state, now);
    const out = [];
    let speech;
    if (d.hours !== null && d.hours >= 10) { out.push('Llevas ' + hTxt(d.hours) + ' h: por seguridad, yo pararía.'); speech = 'Llevas ' + hTxt(d.hours) + ' horas. Por seguridad, yo pararía.'; }
    else if (d.goal && d.left <= 0) { out.push('🎯 Objetivo cumplido (' + eurTxt(d.net) + ' de beneficio). Puedes irte tranquilo; si sigues, todo es extra.'); speech = 'Objetivo cumplido. Puedes irte tranquilo, y si sigues, todo es extra.'; }
    else if (d.goal && d.hasData) { out.push('Te faltan ' + eurTxt(d.left) + ' para tu objetivo de ' + eurTxt(d.goal) + '.'); speech = 'Te faltan ' + eurVoz(d.left) + ' para el objetivo.'; }
    else if (d.hasData) { out.push('Llevas ' + eurTxt(d.net) + ' de beneficio hoy' + (d.usual ? ' (un ' + d.weekday.toLowerCase() + ' normal: ' + eurTxt(d.usual) + ')' : '') + '.'); speech = 'Llevas ' + eurVoz(d.net) + ' de beneficio.'; }
    else { out.push('Hoy aún no hay nada apuntado.'); speech = 'Hoy aún no hay nada apuntado.'; }
    if (!(d.hours >= 10)) {
      const hr = now.getHours();
      const next = bestHours({ mov: (state.mov || []).filter((x) => x && x.f >= addDays(isoDay(now), -90)) }).filter((b) => b.days >= 3).slice(0, 3).find((b) => +b.label.slice(0, 2) + 2 > hr);
      if (next) out.push('Tu franja buena de ' + next.label + ' ' + (+next.label.slice(0, 2) <= hr ? 'es ahora.' : 'aún está por llegar.'));
      out.push('Tú decides: si estás cansado, descansar siempre es buena opción.');
    }
    return { text: out.join(' '), speech, mood: 'tranquilo' };
  }
  // ¿Cómo fue ayer?
  if (/^(que tal|como) (fue|me fue|estuvo|salio|nos fue) (el dia de )?ayer$|^que tal ayer$/.test(t)) {
    const y = addDays(isoDay(now), -1);
    const mov = cleanMovements(state.mov).filter((x) => x.f === y);
    if (!mov.length) { const s = 'Ayer no apuntaste nada: ¿día de descanso?'; return { text: s, speech: s, mood: 'tranquilo' }; }
    const inc = r2(mov.filter((x) => x.t === 'in').reduce((a, x) => a + x.i, 0));
    const net = r2(inc - mov.filter((x) => x.t === 'out').reduce((a, x) => a + x.i, 0));
    const bj = bestJourney(state, addDays(y, -1));
    const wd = WEEKDAYS[weekdayOf(y)];
    const usual = bj.enough ? (bj.weekdays.find((w) => w.name === wd) || {}).net : null;
    const cmp = usual ? (net >= usual * 1.1 ? ', mejor que un ' + wd.toLowerCase() + ' normal (' + eurTxt(usual) + ')' : net >= usual * 0.9 ? ', como un ' + wd.toLowerCase() + ' normal' : ', por debajo de un ' + wd.toLowerCase() + ' normal (' + eurTxt(usual) + ')') : '';
    return { text: 'Ayer: ' + eurTxt(net) + ' de beneficio (' + eurTxt(inc) + ' de ingresos)' + cmp + '.', speech: 'Ayer hiciste ' + eurVoz(net) + ' de beneficio' + (usual ? (net >= usual * 0.9 ? ', un buen día.' : ', algo flojo.') : '.'), mood: usual && net >= usual ? 'feliz' : 'tranquilo' };
  }
  // Anímame
  if (/\b(animame|dame (animos|fuerzas?)|necesito (animos|motivacion)|motivame|estoy (de bajon|desanimad[oa]|harto|harta)|vaya (dia|mierda de dia))\b/.test(t)) {
    const d = dayStatus(state, now);
    const bj = bestJourney(state, addDays(isoDay(now), -1));
    const extra = d.hasData && d.net > 0 ? ' Hoy ya llevas ' + eurTxt(d.net) + '.' : bj.enough && bj.best ? ' Recuerda: tu mejor día, el ' + bj.best.name.toLowerCase() + ', te deja ' + eurTxt(bj.best.net) + ' de media.' : '';
    const s = fill(vary(P.animo, 'animo', mem), o);
    return { text: '💪 ' + s + extra, speech: s, mood: 'feliz' };
  }
  // Me voy a casa / Termino por hoy: resumen del día
  if (/\b(me voy (a casa|para casa|ya)|termino (ya|por hoy)|he terminado|hemos terminado|me retiro|cierro (el dia|por hoy)|hasta manana|me piro)\b/.test(t)) {
    const d = dayStatus(state, now);
    const sum = d.hasData ? ' Hoy: ' + eurTxt(d.inc) + ' de ingresos, ' + eurTxt(d.out) + ' de gastos y ' + eurTxt(d.net) + ' de beneficio' + (d.hours ? ' en ' + hTxt(d.hours) + ' h' : '') + '.' + (d.goal ? (d.left <= 0 ? ' 🎯 Objetivo cumplido.' : '') : '') : '';
    const tip = (state.jor || []).some((x) => x && x.f === isoDay(now) && x.hi && !x.hf) ? ' No olvides darle a «Terminar jornada».' : '';
    const s = fill(vary(P.casa, 'casa', mem), o);
    return { text: '🏠 ' + s + sum + tip, speech: s + (d.hasData ? ' Hoy llevas ' + eurVoz(d.net) + ' de beneficio.' : ''), mood: 'feliz' };
  }
  // ¿Qué sabes hacer? (charla de Ruti; lo demás lo explica el asistente)
  if (/^(que (sabes|puedes) hacer|que me puedes decir|en que me (puedes )?ayudas?|que te puedo (preguntar|decir))( ruti| tu)?$/.test(t)) {
    const text = 'Pregúntame lo que quieras de tu día: **«¿Qué tal vamos?»**, **«¿Cuántas horas llevo?»**, **«¿Cuál es mi mejor hora?»**, **«¿Debería parar?»**, **«¿Cómo fue ayer?»**, **«Anímame»** o **«Me voy a casa»**. Y también todo lo de siempre: apuntar cobros, servicios, vuelos, zonas…';
    return { text, speech: 'Pregúntame cómo vamos, cuántas horas llevas, tu mejor hora, si deberías parar, cómo fue ayer, o dime que te vas a casa. Y todo lo de siempre, como apuntar cobros.', mood: 'feliz' };
  }
  // ¿Qué tal vamos hoy? / ¿Cómo voy? / ¿Cómo va el día?
  if (/^(que tal|como) (vamos|voy|va (el dia|la jornada|hoy)|llevo el dia|vamos hoy|voy hoy)( hoy)?$|^que tal (el dia|la jornada|hoy)$/.test(t)) {
    const d = dayStatus(state, now);
    if (!d.hasData) { const s = 'Todavía no hay nada apuntado hoy. En cuanto cobres algo, te voy contando.'; return { text: s, speech: s, mood: 'tranquilo' }; }
    const parts = ['Llevas ' + eurTxt(d.net) + ' de beneficio ' + (d.shift ? 'en este turno' : 'hoy')];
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
