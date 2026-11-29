// Enjambre: los siete agentes trabajan de verdad, coordinados, y los comandos aprendidos son seguros.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../js/graficas.js';
import { AGENTS, createSwarm, swarmLine } from '../js/enjambre.js';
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

test('un ciclo: los siete agentes, en orden, con mensajes reales entre ellos', async () => {
  const learned = [];
  const { sw, run } = make({ onLearn: (l) => learned.push(l) });
  const out = await run(() => data(), TODAY);
  assert.ok(out.ok);
  for (const id of ['coordinador', 'datos', 'rentabilidad', 'servicios', 'aprendizaje', 'supervision']) assert.equal(sw.agents[id].state, 'terminado', id);
  assert.equal(sw.agents.asistencia.state, 'disponible'); // no ha recibido ninguna orden
  const starts = sw.log.filter((e) => e.kind === 'start').map((e) => e.from);
  assert.deepEqual(starts, ['coordinador', 'datos', 'rentabilidad', 'servicios', 'aprendizaje', 'supervision', 'coordinador']);
  assert.ok(sw.log.some((e) => e.kind === 'msg' && e.from === 'datos' && e.to === 'rentabilidad'));
  assert.equal(sw.results.datos.ok, true); // Caja y análisis dan lo mismo
  assert.equal(sw.results.rentabilidad.p.cur.net, 30 * 115);
  assert.equal(sw.results.servicios.owed, 80);
  assert.deepEqual(sw.results.supervision.problems, []);
  assert.equal(learned.length, 0); // nada que aprender: no guarda nada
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

test('Asistencia registra la orden del conductor y quién la atiende', async () => {
  const { sw, assist } = make();
  await assist('dónde pierdo dinero', 'aprendizaje', () => ({ summary: 'Respuesta lista' }));
  assert.equal(sw.agents.asistencia.state, 'terminado');
  assert.ok(sw.log.some((e) => e.kind === 'msg' && e.from === 'asistencia' && e.to === 'aprendizaje' && /pierdo dinero/.test(e.text)));
  assert.equal(AGENTS.length, 7);
});

// ---------- órdenes y comandos aprendidos ----------
const S = { mov: [{ id: 'a', f: TODAY, t: 'in', p: 'efectivo', i: 50, c: 'x' }], srv: [], gas: [], jor: [], fac: [], prv: [], huc: [], cli: {}, cfg: {} };

test('órdenes del enjambre: los ejemplos del conductor van al agente correcto', () => {
  assert.equal(swarmIntent('Comprueba qué servicios me han resultado más rentables').agent, 'servicios');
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
