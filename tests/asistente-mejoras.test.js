// Frases normales que el asistente entendía mal (auditoría de diciembre de 2026).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask, serviceByPlace } from '../js/asistente.js';

process.env.TZ = 'Europe/Madrid';
const NOW = new Date('2026-12-02T13:00:00');
const state = (extra = {}) => ({
  mov: [{ id: 'a', f: '2026-12-02', t: 'in', p: 'efectivo', i: 40, c: 'Taxímetro' }, { id: 'b', f: '2026-12-02', t: 'out', p: 'tarjeta', i: 20, c: 'Gasolina' }],
  srv: [
    { id: 's1', f: '2026-12-02', h: '17:30', cl: 'Viajes Costa', o: 'Aeropuerto', d: 'Marbella', i: 95, p: 'pendiente', pa: 'John Smith', vu: 'FR1234' },
    { id: 's2', f: '2026-12-03', h: '09:00', cl: 'Hotel Sol', o: 'Hotel Sol', d: 'Aeropuerto', i: 40, p: 'pendiente' },
  ],
  gas: [], jor: [{ f: '2026-12-02', hi: '07:00' }], fac: [], prv: [], cli: {}, cfg: { objDia: 150 },
  ...extra,
});

test('«¿A qué hora es lo del aeropuerto?» → el servicio, no la hora actual', () => {
  const r = ask('¿A qué hora es lo del aeropuerto?', state(), NOW);
  assert.match(r.text, /John Smith.*hoy a las 17:30/);
  assert.match(ask('¿Cuánto es el de Marbella?', state(), NOW).text, /95,00/);
  assert.match(ask('¿Qué hora es?', state(), NOW).text, /Son las \*\*13:00\*\*/, 'la hora sigue funcionando');
  // «Llévame al aeropuerto» sigue siendo la ruta al aeropuerto (no a la recogida de otro servicio)
  const route = ask('Llévame al aeropuerto', state(), NOW);
  assert.equal(route.kind, 'open');
  assert.equal(route.place, 'Aeropuerto');
  assert.equal(serviceByPlace('llevame al aeropuerto', state(), NOW.getTime()), null, 'solo en preguntas');
});

test('«¿Cuántas horas llevo?» → las de hoy, con la jornada abierta; con periodo, el resumen de siempre', () => {
  assert.match(ask('¿Cuántas horas llevo?', state(), NOW).text, /Hoy llevas \*\*6 h\*\* de jornada \(desde las 07:00\) · 3,33\s€\/h/);
  assert.match(ask('¿Cuántas horas llevo?', state({ jor: [] }), NOW).text, /no tengo la hora de empezar/);
  assert.match(ask('¿Cuántas horas llevo este mes?', state(), NOW).text, /Este mes/);
});

test('«Empieza / termina la jornada» → como los botones «Ahora», sin pisar horas ya puestas', () => {
  const empezar = ask('Empieza la jornada', state({ jor: [] }), NOW);
  assert.deepEqual([empezar.kind, empezar.set, empezar.hm], ['jornada', 'hi', '13:00']);
  assert.match(ask('Empieza la jornada', state(), NOW).text, /Ya empezaste hoy a las \*\*07:00\*\*/);
  const terminar = ask('Termino de trabajar', state(), NOW);
  assert.deepEqual([terminar.kind, terminar.set], ['jornada', 'hf']);
  assert.match(ask('Termina la jornada', state({ jor: [{ f: '2026-12-02', hi: '07:00', hf: '12:00' }] }), NOW).text, /Ya terminaste/);
  assert.equal(ask('Abre la caja', state(), NOW).kind, 'nav', '«abre la caja» sigue abriendo la Caja');
});

test('«¿En qué me he gastado el dinero?» es una pregunta, no una orden de apuntar', () => {
  const r = ask('¿En qué me he gastado el dinero?', state(), NOW);
  assert.match(r.text, /Gastos/);
  assert.doesNotMatch(r.text, /¿De cuánto\?/);
  assert.equal(ask('Apunta 20 en efectivo', state(), NOW).kind, 'action', 'apuntar sigue igual');
});
