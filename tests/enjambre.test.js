// Enjambre: los siete agentes trabajan de verdad, coordinados, y los comandos aprendidos son seguros.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../js/graficas.js';
import { AGENTS, approve, createSwarm, swarmLine } from '../js/enjambre.js';
import { findCommand, manageIntent, MAX_CMDS, planSteps, swarmIntent, teachIntent, triggerProblem, usedCommand, withCommand, withoutCommand } from '../js/enjambreComandos.js';

process.env.TZ = 'Europe/Madrid';
const TODAY = '2026-11-20';
function data() {
  const mov = [];
  for (let k = 0; k < 40; k++) {
    const f = addDays(TODAY, -k);
    mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: 140, c: 'Taxímetro' }, { id: 'o' + k, f, t: 'out', p: 'tarjeta', i: 25, c: 'Gasolina' });
  }
  return { mov, srv: [{ id: 's', f: TODAY, h: '10:00', cl: 'Hotel', o: 'A', d: 'B', i: 80, p: 'pendiente' }], gas: [], jor: [], fac: [], cfg: {} };
}
const make = (opts = {}) => { let t = 1000; return createSwarm({ now: () => (t += 5), ...opts }); };

test('un ciclo: los ocho agentes, en orden, con mensajes reales entre ellos', async () => {
  const learned = [];
  const { sw, run } = make({ onLearn: (l) => learned.push(l) });
  const out = await run(() => data(), TODAY);
  assert.ok(out.ok);
  for (const id of ['coordinador', 'datos', 'rentabilidad', 'eventos', 'aprendizaje', 'supervision']) assert.equal(sw.agents[id].state, 'terminado', id);
  // Sin cobros con zona y hora: Zonas y Predictor esperan datos (no aparentan trabajo)
  assert.equal(sw.agents.zonas.state, 'esperando');
  assert.equal(sw.agents.predictor.state, 'esperando');
  const starts = sw.log.filter((e) => e.kind === 'start').map((e) => e.from);
  assert.deepEqual(starts, ['coordinador', 'datos', 'rentabilidad', 'zonas', 'predictor', 'eventos', 'aprendizaje', 'supervision', 'coordinador']);
  assert.ok(sw.log.some((e) => e.kind === 'msg' && e.from === 'datos' && e.to === 'rentabilidad'));
  assert.equal(sw.results.datos.ok, true); // Caja y análisis dan lo mismo
  assert.equal(sw.results.rentabilidad.p.cur.net, 30 * 115);
  assert.equal(sw.results.rentabilidad.owed, 80); // servicios Transfer: ahora dentro de Rentabilidad
  assert.deepEqual(sw.results.supervision.problems, []);
  assert.equal(learned.length, 0); // nada que aprender: no guarda nada
  assert.ok(sw.approved.length >= 1 && sw.approved.length <= 3, 'el coordinador aprueba como mucho 3 conclusiones');
  assert.match(swarmLine(sw), /consejo/);
});

test('sin cambios en los datos no se repite el trabajo; forzado sí', async () => {
  const { sw, run } = make();
  const st = data();
  await run(() => st, TODAY);
  assert.equal((await run(() => st, TODAY)).skipped, 'sin cambios');
  assert.equal(sw.runs, 1);
  await run(() => st, TODAY, { force: true });
  assert.equal(sw.runs, 2);
});

test('si un agente falla: queda en error y Supervisión lo detecta (los demás siguen)', async () => {
  const { sw, run } = make();
  const st = data();
  Object.defineProperty(st, 'jor', { get() { throw new Error('jornada rota'); }, enumerable: true });
  await run(() => st, TODAY);
  assert.equal(sw.agents.datos.state, 'error');
  assert.equal(sw.agents.supervision.state, 'terminado');
  assert.ok(sw.results.supervision.problems.some((p) => /Datos falló/.test(p)));
  assert.ok(sw.issues.some((i) => i.from === 'supervision'));
});

test('Datos detecta apuntes no válidos y los avisa (no los toca)', async () => {
  const { sw, run } = make();
  const st = data();
  st.mov.push({ id: 'x', f: 'mal', t: 'in', i: 10 });
  const before = JSON.stringify(st.mov);
  await run(() => st, TODAY);
  assert.equal(sw.results.datos.bad, 1);
  assert.ok(sw.issues.some((i) => /no válidos/.test(i.text)));
  assert.equal(JSON.stringify(st.mov), before);
});

test('una orden del conductor: el coordinador la pasa al agente que toca y queda registrada', async () => {
  const { sw, assist } = make();
  const out = await assist('dónde pierdo dinero', 'aprendizaje', () => ({ summary: 'Respuesta lista' }));
  assert.equal(out.summary, 'Respuesta lista');
  assert.ok(sw.log.some((e) => e.kind === 'msg' && e.from === 'coordinador' && e.to === 'aprendizaje' && /pierdo dinero/.test(e.text)));
  assert.ok(!Object.values(sw.agents).some((a) => a.state === 'trabajando'));
  assert.equal(AGENTS.length, 8);
});

// ---------- órdenes y comandos aprendidos ----------
const S = { mov: [{ id: 'a', f: TODAY, t: 'in', p: 'efectivo', i: 50, c: 'x' }], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: {} };

test('órdenes del enjambre: los ejemplos del conductor van al agente correcto', () => {
  assert.equal(swarmIntent('Comprueba qué servicios me han resultado más rentables').agent, 'rentabilidad');
  assert.equal(swarmIntent('Enséñame cómo puedo reducir mis gastos').id, 'ahorro');
  assert.equal(swarmIntent('Revisa mis servicios y dime dónde estoy perdiendo dinero').id, 'perdidas');
  assert.equal(swarmIntent('Cuando registre gasolina, actualiza mis estadísticas').id, 'auto');
  assert.equal(swarmIntent('abre el enjambre').id, 'abrir');
  assert.equal(swarmIntent('apunta 20 euros'), null); // lo de siempre sigue en el asistente
  assert.equal(swarmIntent('cuánto llevo hoy'), null);
});

test('enseñar: comillas, comas, dos puntos y dictado sin signos', () => {
  assert.deepEqual(teachIntent('Aprende: cuando diga "resumen del turno", dime cuánto llevo hoy y luego mis servicios más rentables'), { trigger: 'resumen del turno', instruction: 'dime cuanto llevo hoy y luego mis servicios mas rentables' });
  assert.deepEqual(teachIntent('Cuando te diga cierre, analiza todo'), { trigger: 'cierre', instruction: 'analiza todo' });
  assert.deepEqual(teachIntent('aprende cuando te diga cierre de turno dime cuánto llevo hoy'), { trigger: 'cierre de turno', instruction: 'dime cuanto llevo hoy' });
  assert.equal(teachIntent('cuánto llevo hoy'), null);
  assert.deepEqual(manageIntent('Olvida el comando cierre'), { op: 'olvidar', trigger: 'cierre' });
  assert.equal(manageIntent('Cambia el comando cierre por cuánto llevo hoy').instruction, 'cuanto llevo hoy');
});

test('seguridad: un comando nunca puede apuntar, borrar ni suplantar «apunta»', () => {
  const p = planSteps('apunta 20 euros de gasolina y luego dime cuánto llevo hoy', S);
  assert.equal(p.steps.length, 1);
  assert.equal(p.steps[0].text, 'dime cuánto llevo hoy');
  assert.match(p.problems[0], /cambiaría datos/);
  assert.ok(triggerProblem('apunta 20 euros', S));
  assert.ok(triggerProblem('ok', S));
  assert.equal(triggerProblem('resumen del turno', S), null);
  const nested = planSteps('cierre', S, [{ t: 'cierre', s: ['analiza todo'] }]);
  assert.match(nested.problems[0], /otro comando/);
});

test('guardar, encontrar, usar y olvidar comandos (como mucho 30)', () => {
  let cmds = withCommand([], 'Resumen del turno', [{ text: 'cuánto llevo hoy' }, { text: 'mis servicios más rentables' }], TODAY);
  assert.equal(findCommand('resumen del turno', cmds).s.length, 2);
  assert.equal(findCommand('¡Resumen del TURNO!', cmds).o, 'Resumen del turno');
  assert.equal(findCommand('resumen', cmds), null);
  cmds = usedCommand(cmds, 'resumen del turno', TODAY);
  assert.equal(cmds[0].n, 1);
  cmds = withCommand(cmds, 'resumen del turno', [{ text: 'analiza todo' }], addDays(TODAY, 1));
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0].s, ['analiza todo']);
  assert.equal(cmds[0].n, 1); // conserva sus usos al corregirlo
  for (let k = 0; k < 40; k++) cmds = withCommand(cmds, 'orden ' + k, [{ text: 'analiza todo' }], TODAY);
  assert.equal(cmds.length, MAX_CMDS);
  assert.ok(findCommand('resumen del turno', cmds), 'el más usado no se pierde');
  assert.equal(withoutCommand(cmds, 'Resumen del turno').length, MAX_CMDS - 1);
});

test('el coordinador aprueba como mucho 3 conclusiones, sin repetir tema, y avisa si falta información', () => {
  const rec = (id, topic, extra = {}) => ({ id, topic, title: id, detected: 'dato', action: 'a', confidence: 'media', ...extra });
  const res = { aprendizaje: { ana: { recommendations: [rec('prod-dias', 'organizacion'), rec('pat-dias', 'organizacion'), rec('fuel', 'gasolina'), rec('baja', 'horas', { confidence: 'baja' }), rec('falta', 'datos', { kind: 'falta' }), rec('gastos', 'limpio')] } }, zonas: { cov: { level: 'sin datos', obs: 0 } } };
  const a = approve(res, []);
  assert.deepEqual(a.map((x) => x.id || x.from), ['prod-dias', 'fuel', 'gastos'], 'un consejo por tema; nada de confianza baja ni «faltan datos»');
  const b = approve({ aprendizaje: { ana: { recommendations: [rec('fuel', 'gasolina')] } }, zonas: { cov: { level: 'baja', obs: 3 } } }, [{ from: 'datos', level: 'error', text: 'La Caja y el análisis no coinciden' }]);
  assert.equal(b[0].text, 'Revisa tus datos antes de fiarte de los análisis');
  assert.match(b[2].text, /poca información/);
  assert.equal(b.length, 3);
});

test('voz: semana, mejor día, recomendaciones y zonas con oportunidades', () => {
  const cases = { '¿Cómo va mi semana?': 'semana', 'qué tal llevo... cómo voy esta semana': 'semana', '¿Qué día me resulta más rentable?': 'dia', '¿Cuál es mi mejor día?': 'dia', '¿Qué recomienda Predict?': 'recomendacion', '¿Qué me recomiendas?': 'recomendacion', '¿Qué zonas tienen mejores oportunidades?': 'zonas', '¿Dónde me recomiendas ir?': 'zonas', '¿A dónde tiro ahora?': 'zonas' };
  for (const [q, id] of Object.entries(cases)) assert.equal((swarmIntent(q) || {}).id, id, q);
  assert.equal(swarmIntent('¿Cuánto llevo ganado?'), null);
  assert.equal(swarmIntent('¿Cuánto he gastado hoy?'), null);
  assert.equal(swarmIntent('¿Cuánto me falta para mi objetivo?'), null);
  assert.equal(swarmIntent('Comprueba qué servicios me han resultado más rentables').id, 'rentables', 'servicios Transfer siguen siendo servicios');
});

test('coordinador: con datos suficientes pero sin trabajo a esta hora, lo dice (no se queda sin conclusión)', () => {
  const out = approve({ final: { target: { score: 0 }, confidence: 'media', headline: 'x' }, zonas: { cov: { level: 'media', obs: 12 } }, aprendizaje: { ana: { recommendations: [] } } }, []);
  assert.equal(out.length, 1);
  assert.match(out[0].text, /A esta hora no veo zonas con trabajo habitual/);
  assert.match(out[0].why, /12 trabajo/);
});
