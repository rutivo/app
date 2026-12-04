// Predictor con datos de fuera: solo datos reales con su fuente y hora; lo viejo se marca; nada se promete.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventsNear, freshness, nextOpportunity, rainSoon, stationStatus, stationText, trainWindows } from '../js/oportunidades.js';
import { validDatos } from '../js/datosFuera.js';
import { agendaEvents, juntaEvents, mergeEvents, parseCsv, STATIONS, trainArrivals } from '../scripts/datos-malaga.mjs';
import { shiftsSummary } from '../js/turno.js';

process.env.TZ = 'Europe/Madrid';
const NOW = new Date('2026-12-04T18:20:00');
const DATOS = {
  actualizado: '2026-12-04T15:00:00Z',
  trenes: { estacion: 'Málaga María Zambrano', lat: 36.7113, lon: -4.4314, dias: { '2026-12-04': [[18, 1], [19, 5], [20, 1], [21, 3]] } },
  eventos: [
    { id: 'a', nombre: 'Concierto en el Martín Carpena', categoria: 'Música', lugar: 'Palacio de Deportes', inicio: '2026-12-04', fin: '2026-12-04', hora: '21:30', lat: 36.7065, lon: -4.4682 },
    { id: 'b', nombre: 'Taller de cerámica', categoria: 'Cursos y talleres', inicio: '2026-12-04', fin: '2026-12-04', hora: '19:00' },
    { id: 'c', nombre: 'Feria de mañana', categoria: 'Ferias, Exposiciones y Museos', inicio: '2026-12-05', fin: '2026-12-05', hora: '11:00' },
  ],
};

test('llegadas de trenes de las próximas horas (horario oficial) y su frescura', () => {
  assert.deepEqual(trainWindows(DATOS, NOW, 4).map((w) => [w.h, w.n]), [[18, 1], [19, 5], [20, 1], [21, 3]]);
  assert.equal(freshness(DATOS, NOW).stale, false);
  assert.match(freshness(DATOS, new Date('2026-12-05T10:00:00')).text, /desactualizado/);
  assert.equal(freshness(null, NOW).stale, true);
  assert.equal(freshness(DATOS, new Date('2026-12-05T10:00:00'), 48).stale, false, 'los horarios de tren valen días: con 19 h no son viejos');
  assert.equal(freshness(DATOS, new Date('2026-12-07T10:00:00'), 48).stale, true);
});

test('eventos de hoy y mañana con distancia e impacto ESTIMADO por tipo', () => {
  const ev = eventsNear(DATOS, NOW, { lat: 36.7197, lon: -4.4213 });
  assert.deepEqual(ev.map((e) => [e.id, e.cuando, e.impacto]), [['b', 'hoy', 'bajo'], ['a', 'hoy', 'alto'], ['c', 'mañana', 'medio']]);
  assert.ok(ev.find((e) => e.id === 'a').km > 3 && ev.find((e) => e.id === 'a').km < 6, 'distancia en línea recta al Carpena');
});

test('próxima oportunidad: ordenada por hora, con fuente, confianza y sin prometer ingresos', () => {
  const best = [{ label: '22–24 h', perDay: 64.5, days: 9 }];
  const r = nextOpportunity({ datos: DATOS, now: NOW, pos: { lat: 36.7197, lon: -4.4213 }, best });
  assert.deepEqual(r.items.map((i) => i.kind), ['trenes', 'trenes', 'evento', 'historial']);
  assert.match(r.top.title, /Llegan 5 trenes .* \(19:00–20:00\)/);
  assert.match(r.top.why, /no es demanda confirmada/);
  assert.equal(r.top.source, 'Renfe (datos abiertos)');
  assert.ok(r.top.km > 0);
  const ev = r.items.find((i) => i.kind === 'evento');
  assert.match(ev.why, /estimación/);
  assert.equal(ev.conf, 'baja');
  assert.ok(!r.items.some((i) => /cerámica/.test(i.title)), 'un taller no es oportunidad');
  assert.ok(!r.items.some((i) => /garantiza|seguro que|ganarás/i.test(i.title + i.why)));
});

test('sin datos: lo reconoce y explica qué falta (no se inventa nada)', () => {
  const r = nextOpportunity({ datos: null, now: NOW, pos: null, best: [] });
  assert.equal(r.top, null);
  assert.equal(r.items.length, 0);
  assert.equal(r.missing.length, 3);
});

test('lluvia prevista (Open-Meteo)', () => {
  const m = { hourly: { time: ['2026-12-04T18:00', '2026-12-04T19:00', '2026-12-04T20:00'], precipitation: [0, 0, 1.2], precipitation_probability: [10, 30, 80] } };
  assert.deepEqual(rainSoon(m, NOW), { at: '20:00', mm: 1.2, prob: 80 });
  assert.deepEqual(rainSoon({ hourly: { time: ['2026-12-04T18:00'], precipitation: [0], precipitation_probability: [5] } }, NOW), { none: true });
});

test('recolector: lee el CSV de la agenda y el GTFS de Renfe tal cual vienen', () => {
  const csv = '"ID_ACTIVIDAD","NOMBRE","CATEGORIA","F_INICIO","F_FIN","HORARIO","EQP_DESCRIPCION","EQP_NOMBRECALLE","OTROS_LUGARES","DIRECCION_WEB"\n' +
    '1,"<b>Gran concierto</b>","Música","05/12/2026 00:00:00","05/12/2026 00:00:00","Horarios: 21:30 horas","Auditorio","Calle X 1","",""\n' +
    '2,"Exposición de todo el año","Ferias, Exposiciones y Museos","01/01/2026 00:00:00","31/12/2026 00:00:00","","Museo","","",""\n' +
    '3,"Taller","Cursos y talleres","05/12/2026 00:00:00","05/12/2026 00:00:00","","","","",""\n';
  const ev = agendaEvents(parseCsv(csv), '2026-12-04');
  assert.deepEqual(ev.map((e) => [e.nombre, e.inicio, e.hora, e.lugar]), [['Gran concierto', '2026-12-05', '21:30', 'Auditorio']]);
  const gt = {
    'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS1,1,1,1,1,1,1,1,20261201,20261231\n',
    'calendar_dates.txt': 'service_id,date,exception_type\nS1,20261205,2\n',
    'trips.txt': 'route_id,service_id,trip_id\nR,S1,T1\nR,S1,T2\n',
    'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nT1,08:00:00,08:00:00,60000,1\nT1,19:10:00,19:10:00,54413,5\nT2,23:00:00,23:00:00,60000,1\nT2,24:30:00,24:30:00,54413,4\n',
  };
  const d = trainArrivals(gt, '2026-12-04', 3);
  assert.deepEqual(d['2026-12-04'], [[0, 1], [19, 1]], 'el de 24:30 que salió el día 3 llega el 4 a las 00:30');
  assert.deepEqual(d['2026-12-05'], [[0, 1]], 'el 5 no circula (excepción), pero el que salió el 4 llega a las 00:30');
  assert.deepEqual(d['2026-12-06'], [[19, 1]], 'el nocturno del 5 no circuló: el 6 no hay llegada de las 00:30');
});

test('turnos para el predictor: noches frente a días y la mejor noche', () => {
  const jor = []; const mov = [];
  const add = (f, hi, hf, euros, n) => { const id = 'J' + jor.length; jor.push({ id, f, hi, hf }); for (let k = 0; k < n; k++) mov.push({ id: id + k, f, t: 'in', p: 'efectivo', i: euros / n, c: 'Carrera', tu: id }); };
  add('2026-11-27', '20:00', '02:00', 240, 4); // viernes noche: 40 €/h
  add('2026-11-20', '20:00', '02:00', 300, 5); // viernes noche: 50 €/h
  add('2026-11-24', '08:00', '14:00', 120, 4); // martes día: 20 €/h
  add('2026-11-17', '08:00', '14:00', 120, 4);
  const s = shiftsSummary({ jor, mov }, new Date('2026-12-04T12:00:00'));
  assert.deepEqual([s.night.n, s.night.perH, s.day.n, s.day.perH], [2, 45, 2, 20]);
  assert.equal(s.bestNight.name, 'viernes');
});

test('toda la provincia: agenda de la Junta (Benalmádena, Antequera…), sin repetir eventos y sin lo que no mueve gente', () => {
  const junta = [
    { id: '1', title: 'Concierto de la Orquesta en Benalmádena', province: [{ province: 'Málaga' }], location: 'Benalmádena', address: '<p>Auditorio Municipal</p>', schedule: '20:30 h', date_registration: [{ start_date_registration: '2026-12-05', end_date_registration: '2026-12-05' }] },
    { id: '2', title: 'Club de lectura', province: [{ province: 'Málaga' }], date_registration: [{ start_date_registration: '2026-12-05', end_date_registration: '2026-12-05' }] },
    { id: '3', title: 'Concierto en Sevilla', province: [{ province: 'Sevilla' }], date_registration: [{ start_date_registration: '2026-12-05', end_date_registration: '2026-12-05' }] },
    { id: '4', title: 'Congreso en FYCMA', province: [{ province: 'Málaga' }], address: '<p>FYCMA. Av. de José Ortega y Gasset 201. 29006 Málaga</p>', schedule: 'De 9h a 18h', date_registration: [{ start_date_registration: '2026-12-09', end_date_registration: '2026-12-10' }] },
    { id: '5', title: 'Exposición de feria todo el año', province: [{ province: 'Málaga' }], date_registration: [{ start_date_registration: '2026-01-01', end_date_registration: '2026-12-31' }] },
    { id: '6', title: 'Gran concierto', province: [{ province: 'Málaga' }], location: 'Málaga', date_registration: [{ start_date_registration: '2026-12-05', end_date_registration: '2026-12-05' }] },
  ];
  const ev = juntaEvents(junta, '2026-12-04');
  assert.deepEqual(ev.map((e) => [e.nombre, e.municipio, e.categoria, e.hora]), [
    ['Concierto de la Orquesta en Benalmádena', 'Benalmádena', 'Música', '20:30'],
    ['Congreso en FYCMA', 'Málaga', 'Congresos, conferencias y festivales', '09:00'],
    ['Gran concierto', 'Málaga', 'Música', ''],
  ]);
  const ayto = [{ id: 'a', fuente: 'ayto', municipio: 'Málaga', nombre: 'Gran Concierto', inicio: '2026-12-05', hora: '21:30' }];
  const all = mergeEvents(ayto, ev);
  assert.equal(all.filter((e) => /gran concierto/i.test(e.nombre)).length, 1, 'el mismo evento en las dos agendas sale una vez');
  assert.ok(STATIONS.some((s) => s.nombre === 'Ronda') && STATIONS.some((s) => /Antequera/.test(s.nombre)));
});

test('conductor en Ronda: le avisa de los trenes de Ronda y de lo cercano, no de María Zambrano (a 60 km)', () => {
  const datos = {
    actualizado: '2026-12-04T15:00:00Z',
    trenes: [
      { id: '54413', nombre: 'Málaga María Zambrano', lat: 36.7113, lon: -4.4314, min: 3, dias: { '2026-12-04': [[19, 6]] } },
      { id: '55007', nombre: 'Ronda', lat: 36.7484, lon: -5.162, min: 2, dias: { '2026-12-04': [[19, 2]] } },
    ],
    eventos: [
      { id: 'r', fuente: 'junta', municipio: 'Ronda', nombre: 'Concierto en la Plaza', categoria: 'Música', lugar: 'Plaza de toros', inicio: '2026-12-04', fin: '2026-12-04', hora: '21:00', lat: 36.7423, lon: -5.1666 },
      { id: 'm', fuente: 'ayto', municipio: 'Málaga', nombre: 'Partido en Málaga', categoria: 'Deportes', inicio: '2026-12-04', fin: '2026-12-04', hora: '21:00', lat: 36.7065, lon: -4.4682 },
    ],
  };
  const ronda = { lat: 36.7419, lon: -5.1653 };
  const r = nextOpportunity({ datos, now: NOW, pos: ronda, best: [] });
  assert.deepEqual(r.items.map((i) => i.title.slice(0, 40)), ['Llegan 2 trenes de larga distancia a Ron', 'Concierto en la Plaza · 21:00 · Plaza de']);
  assert.match(r.items[1].title, /\(Ronda\)/);
  assert.equal(r.items[1].source, 'Junta de Andalucía (datos abiertos)');
  assert.ok(r.items.every((i) => i.km < 5));
  // Sin ubicación: no sabe dónde estás, así que enseña todo lo de la provincia
  assert.equal(nextOpportunity({ datos, now: NOW, pos: null, best: [] }).items.length, 4);
});

test('color de cada estación según la hora: verde llegan ahora · naranja la próxima hora · gris nada', () => {
  const st = { nombre: 'Málaga María Zambrano', lat: 36.7, lon: -4.4, min: 3, dias: { '2026-12-04': [[18, 1], [19, 5], [22, 1]], '2026-12-05': [[0, 1], [8, 2]] } };
  const at = (s) => stationStatus(st, new Date(s));
  assert.deepEqual([at('2026-12-04T18:20:00').level, at('2026-12-04T18:20:00').pico], ['ahora', false]);
  assert.deepEqual([at('2026-12-04T19:05:00').level, at('2026-12-04T19:05:00').pico], ['ahora', true], 'a las 19 llegan 5: verde y destacado');
  assert.equal(at('2026-12-04T21:59:00').level, 'pronto', 'a las 21:59 aún no, pero a las 22 sí: naranja');
  assert.equal(at('2026-12-04T22:00:00').level, 'ahora', 'al dar las 22 cambia a verde');
  assert.equal(at('2026-12-04T23:30:00').level, 'pronto', 'a las 23:30 el de las 00 h (del día siguiente) ya cuenta');
  assert.equal(at('2026-12-05T02:00:00').level, 'nada');
  assert.match(stationText(at('2026-12-05T02:00:00')), /Próxima llegada: 08–09 h \(2 trenes\)/);
  assert.match(stationText(at('2026-12-04T19:05:00')), /Llegan 5 trenes ahora \(19–20 h\)/);
  assert.equal(at('2026-12-09T10:00:00').level, 'sin', 'sin horario de ese día no se inventa nada');
  assert.equal(stationText(at('2026-12-09T10:00:00')), 'Sin horario de hoy (faltan datos)');
});

test('solo se usan datos con la forma correcta', () => {
  const good = { v: 1, actualizado: '2026-12-04T15:00:00Z', trenes: [{ nombre: 'Ronda', lat: 36.7, lon: -5.1, dias: {} }], eventos: [] };
  assert.equal(validDatos(good), true);
  assert.equal(validDatos({ ...good, v: 2 }), false);
  assert.equal(validDatos({ ...good, trenes: [{ nombre: 'X', lat: 'a', lon: 1, dias: {} }] }), false);
  assert.equal(validDatos({ ...good, actualizado: 'ayer' }), false);
  assert.equal(validDatos(null), false);
});
