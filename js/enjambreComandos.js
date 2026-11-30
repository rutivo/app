// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Órdenes del enjambre y comandos que el conductor le enseña al asistente (funciones puras).
//
// Seguridad:
//  - Un comando aprendido es solo una lista de frases que el asistente YA entiende. No es código.
//  - Solo puede consultar, analizar o abrir pantallas: nunca apuntar, cobrar, borrar ni cambiar nada.
//  - No puede usar como nombre una frase que el asistente entendería como «apuntar» (no se suplanta).
//  - Se guarda solo tras confirmarlo el conductor, en su cuenta (S.cfg.cmds), como mucho 30.
import { ask, isWrite, normalize } from './asistente.js';

export const MAX_CMDS = 30;
const SAFE = new Set(['answer', 'nav', 'worth', 'weather', 'leave', 'swarm']);
const WRITES = new Set(['action', 'confirm', 'undo', 'amend']);

/** Órdenes que resuelve el enjambre (con el agente que se encarga). */
export function swarmIntent(input) {
  const t = normalize(input);
  if (!t) return null;
  if (/^(cuando|cada vez que|siempre que) (registre|apunte|guarde|meta|anada|reposte)/.test(t) && /(actualiza|recalcula|revisa|analiza|estadistica)/.test(t)) return { id: 'auto', agent: 'coordinador' };
  if (/\b(que|cual|cuales) (dia|dias)\b.*\b(rentable|rentables|mejor|mejores|mas gano|mas dinero|mas saco)\b|\bmi mejor (dia|jornada)\b|\bmejor dia de la semana\b/.test(t)) return { id: 'dia', agent: 'rentabilidad' };
  if (/\b(que|como) (va|llevo|voy|vamos)( con)? (mi |la |esta )?semana\b|\bresumen de (la|mi) semana\b/.test(t)) return { id: 'semana', agent: 'rentabilidad' };
  if (/\b(donde|a donde|adonde)\b.*\b(recomiendas|aconsejas|me mandas|voy ahora|tiro|me muevo)\b/.test(t)) return { id: 'zonas', agent: 'coordinador' };
  if (/\b(que )?(me )?(recomienda|recomiendas|aconsejas)\b|\bpredict\b|\b(tu|tus|el|un) (consejo|consejos|recomendacion|recomendaciones)\b|\bque me sugieres\b/.test(t)) return { id: 'recomendacion', agent: 'coordinador' };
  if (/\bzonas?\b.*\b(oportunidad|oportunidades|mejores|mas trabajo)\b/.test(t)) return { id: 'zonas', agent: 'coordinador' };
  if (/\b(donde|en que zona|que zona)\b.*\b(me conviene|trabajo|trabajar|me pongo|me coloco|hay mas trabajo|hay trabajo)\b|\bme muevo o (espero|me quedo)\b|\bzonas? (calientes?|buenas?|con mas trabajo)\b|\bmapa de (calor|zonas)\b/.test(t)) return { id: 'zonas', agent: 'coordinador' };
  if (/\b(abre|abreme|ensename|muestrame|ver)\b.*\b(enjambre|agentes|centro de operaciones|radar)\b|^(enjambre|radar|centro de operaciones)$/.test(t)) return { id: 'abrir', agent: 'coordinador' };
  if (/(donde|en que|en que cosas|por donde)\b.*\b(pierdo|perdiendo|se me va|se va el dinero)|\bpoco rentable|\bno (me )?(son|es) rentable|\bme sale caro/.test(t)) return { id: 'perdidas', agent: 'aprendizaje' };
  if (/(reducir|bajar|recortar|ahorrar)\b.*\b(gasto|gastos|gasolina|combustible)|\bcomo (puedo )?ahorrar|\bahorro\b/.test(t)) return { id: 'ahorro', agent: 'aprendizaje' };
  if (/(servicio|servicios|proveedor|proveedores|agencia|agencias|cliente|clientes|franja|franjas|trayecto|trayectos)\b.*\b(rentable|rentables|mejor|mejores|mas dinero|mas me (dan|dejan))|\b(mas rentables?|mejores servicios)\b/.test(t)) return { id: 'rentables', agent: 'rentabilidad' };
  if (/\b(analiza|analizalo|estudia|revisa)\b.*\b(todo|mis datos|mi negocio|mi actividad)\b|\b(que dice|resumen del|informe del) (el )?enjambre\b|\bhaz (un|el) analisis\b/.test(t)) return { id: 'analizar', agent: 'coordinador' };
  if (/\b(que|cuales) (comandos|ordenes|rutinas) (tienes|has aprendido|te he ensenado|conoces)\b|\bmis comandos\b/.test(t)) return { id: 'lista', agent: 'coordinador' };
  return null;
}

// Para enseñar se mira la frase casi tal cual (sin acentos ni mayúsculas, con sus comillas y dos puntos)
const light = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const clean = (s) => String(s || '').replace(/^["«'\s]+|["»'\s.,]+$/g, '').trim();

/**
 * «Aprende: cuando diga "resumen del turno", dime cuánto llevo hoy y luego mis servicios más rentables»
 * «Cuando te diga cierre, analiza todo» · «Crea el comando cierre: analiza todo»
 */
export function teachIntent(input) {
  const t = light(input);
  let rest = null;
  let m = t.match(/^(?:rutivo,? )?(?:aprende|aprendete|ensena|recuerda|guarda|crea|anade)(?: (?:un|el|este|nuevo|un nuevo))?(?: (?:comando|orden|rutina))?:?\s*(?:que )?(?:cuando|si) (?:te )?digas? (.+)$/)
    || t.match(/^(?:rutivo,? )?(?:cuando|si) te digas? (.+)$/);
  if (m) rest = m[1];
  else {
    m = t.match(/^(?:rutivo,? )?(?:aprende|crea|guarda|anade)(?: el| un)? (?:comando|orden|rutina) (.+)$/);
    if (m && /:|^["«]/.test(m[1])) rest = m[1];
  }
  if (!rest) return null;
  let trigger;
  let instruction;
  const q = rest.match(/^["«](.+?)["»]\s*[,:]?\s*(.+)$/);
  if (q) { trigger = q[1]; instruction = q[2]; }
  else {
    // Sin comillas: el nombre llega hasta la coma o los dos puntos, o hasta el verbo de la orden (dictado sin signos)
    const sep = rest.match(/^(.+?)\s*[,:]\s*(.+)$/) || rest.match(/^(.+?)\s+((?:haz|hazme|dime|di|ensename|muestrame|abre|abreme|analiza|revisa|comprueba|quiero que|tienes que|debes|entonces)\b.+)$/);
    if (!sep) return null;
    trigger = sep[1];
    instruction = sep[2];
  }
  instruction = instruction.replace(/^(?:tienes que|debes|quiero que|entonces)\s+/, '');
  trigger = clean(trigger);
  instruction = clean(instruction);
  if (!trigger || !instruction) return null;
  return { trigger, instruction };
}

/** «Olvida el comando X» · «Corrige el comando X: Y» / «Cambia el comando X por Y» */
export function manageIntent(input) {
  const t = light(input);
  let m = t.match(/^(?:olvida|borra|elimina|quita)(?: el)? (?:comando|orden|rutina) ["«]?(.+?)["»]?$/);
  if (m) return { op: 'olvidar', trigger: clean(m[1]) };
  m = t.match(/^(?:corrige|cambia|modifica)(?: el)? (?:comando|orden|rutina) ["«]?(.+?)["»]?(?::| por| para que)\s*(.+)$/);
  if (m) return { op: 'corregir', trigger: clean(m[1]), instruction: clean(m[2]) };
  return null;
}

/**
 * Convierte la instrucción en pasos que el asistente ya sabe hacer, comprobando cada uno.
 * Devuelve {steps:[{text, kind}], problems:[texto]}.
 */
export function planSteps(instruction, state, cmds = [], now = new Date()) {
  const parts = String(instruction).split(/\s*(?:,?\s+y luego\s+|,?\s+y despues\s+|,?\s+despues\s+|;\s*|,?\s+y tambien\s+|,?\s+y ademas\s+)/i).map((s) => s.trim()).filter(Boolean);
  const steps = [];
  const problems = [];
  for (const p of parts.slice(0, 5)) {
    if (findCommand(p, cmds)) { problems.push('«' + p + '» ya es otro comando aprendido (no se pueden anidar)'); continue; }
    const sw = swarmIntent(p);
    if (sw && sw.id !== 'lista' && sw.id !== 'auto') { steps.push({ text: p, kind: 'swarm', agent: sw.agent }); continue; }
    const r = ask(p, state, now);
    if (WRITES.has(r.kind) || isWrite(normalize(p))) problems.push('«' + p + '» cambiaría datos: por seguridad, los comandos aprendidos solo consultan y analizan');
    else if (SAFE.has(r.kind) && !/No te he entendido/.test(r.text || '')) steps.push({ text: p, kind: r.kind });
    else problems.push('No sé hacer «' + p + '»');
  }
  if (parts.length > 5) problems.push('Como mucho 5 pasos por comando');
  return { steps, problems };
}

/** Comprueba si el nombre del comando sirve (no vacío, no suplanta «apuntar»). */
export function triggerProblem(trigger, state, now = new Date()) {
  const t = normalize(trigger);
  if (t.length < 3) return 'El nombre del comando es demasiado corto';
  if (t.split(' ').length > 8) return 'El nombre del comando es demasiado largo: usa pocas palabras';
  if (isWrite(t) || WRITES.has(ask(trigger, state, now).kind)) return 'Esa frase ya sirve para apuntar o cambiar datos: elige otro nombre';
  return null;
}

/** El comando aprendido que corresponde a lo que ha dicho el conductor (frase igual, sin acentos ni signos). */
export function findCommand(input, cmds = []) {
  const t = normalize(input).replace(/^(oye )?rutivo /, '');
  return (cmds || []).find((c) => c && c.t === t) || null;
}

/** Lista nueva de comandos con uno añadido o sustituido (copia; como mucho 30, se quitan los menos usados). */
export function withCommand(cmds, trigger, steps, today) {
  const t = normalize(trigger);
  const list = (cmds || []).filter((c) => c && c.t !== t).map((c) => ({ ...c }));
  const old = (cmds || []).find((c) => c && c.t === t);
  list.push({ t, o: trigger, s: steps.map((x) => x.text), c: old ? old.c : today, e: old ? today : undefined, n: old ? old.n || 0 : 0 });
  while (list.length > MAX_CMDS) {
    let k = 0;
    for (let i = 1; i < list.length - 1; i++) if ((list[i].n || 0) < (list[k].n || 0)) k = i;
    list.splice(k, 1);
  }
  return list;
}

export const withoutCommand = (cmds, trigger) => (cmds || []).filter((c) => c && c.t !== normalize(trigger));

/** Anota un uso (para saber cuáles sirven y cuáles sobran). */
export const usedCommand = (cmds, t, today) => (cmds || []).map((c) => (c.t === t ? { ...c, n: (c.n || 0) + 1, u: today } : c));
