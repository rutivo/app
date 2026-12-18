import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRealtime, trainList } from '../scripts/datos-malaga.mjs';
import { ADIF_MZ, liveFresh, nextTrains, trainsCardHTML } from '../js/trenes.js';
import { trainLive } from '../worker/vuelos.js';

const GT = {
  'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS1,1,1,1,1,1,1,1,20261201,20261231\n',
  'calendar_dates.txt': 'service_id,date,exception_type\nS1,20261219,2\n',
  'routes.txt': 'route_id,agency_id,route_short_name\nRA,1,AVE\nRB,1,AVANT\n',
  'stops.txt': 'stop_id,stop_name\n60000,Madrid-Puerta de Atocha-Almudena Grandes\n51003,Sevilla-Santa Justa\n54413,Málaga María Zambrano\n',
  'trips.txt': 'route_id,service_id,trip_id,trip_headsign,trip_short_name\nRA,S1,T1,,02072\nRB,S1,T2,,08075\nRA,S1,T3,,02212\n',
  'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\n' +
    'T1,07:00:00,07:00:00,60000,01\nT1,10:26:00,10:26:00,54413,05\n' +
    'T2,06:30:00,06:30:00,51003,01\nT2,8:21:00,8:21:00,54413,03\n' +
    'T3,21:30:00,21:30:00,60000,01\nT3,24:05:00,24:05:00,54413,04\n' +
    'T9,10:00:00,10:00:00,54413,01\n', // sale de Málaga: no es una llegada
};

test('próximos trenes: cada llegada a María Zambrano con hora, origen, tipo y número', () => {
  const l = trainList(GT, '2026-12-18', 2);
  assert.deepEqual(l.filter((x) => x.f === '2026-12-18').map((x) => [x.h, x.t, x.n, x.o]), [
    ['00:05', 'AVE', '02212', 'Madrid-Puerta de Atocha-Almudena Grandes'], // el nocturno del 17 llega el 18 a las 00:05
    ['08:21', 'AVANT', '08075', 'Sevilla-Santa Justa'],
    ['10:26', 'AVE', '02072', 'Madrid-Puerta de Atocha-Almudena Grandes'],
  ]);
  assert.equal(l.filter((x) => x.f === '2026-12-19').length, 1, 'el 19 no circula (excepción): solo llega el nocturno que salió el 18');
});

test('tiempo real de Renfe: cancelado o con retraso, solo en la próxima llegada de ese tren', () => {
  const l = trainList(GT, '2026-12-18', 2);
  const rt = { entity: [
    { tripUpdate: { trip: { tripId: 'T1', scheduleRelationship: 'CANCELED' } } },
    { tripUpdate: { trip: { tripId: 'T2' }, stopTimeUpdate: [{ stopId: '54413', arrival: { delay: 900 } }] } },
  ] };
  const r = applyRealtime(l, rt, '54413', '2026-12-18 08:00');
  const t1 = r.filter((x) => x.id === 'T1');
  assert.deepEqual(t1.map((x) => [x.f, !!x.c]), [['2026-12-18', true]], 'el T1 de hoy, cancelado');
  assert.equal(r.find((x) => x.id === 'T2').d, 15, 'el T2, 15 min tarde');
  assert.equal(applyRealtime(l, null).length, l.length, 'sin tiempo real, la lista sigue igual');
});

test('en el Inicio: los próximos con los minutos que faltan; cancelados y retrasos; cita a Renfe y enlace a Adif', () => {
  const d = { actualizado: '2026-12-18T07:00:00Z', llegadas: { rt: '2026-12-18T07:00:00Z', lista: [
    { f: '2026-12-18', h: '08:21', o: 'Sevilla-Santa Justa', t: 'AVANT', n: '08075', d: 15 },
    { f: '2026-12-18', h: '10:26', o: 'Madrid-Puerta de Atocha-Almudena Grandes', t: 'AVE', n: '02072', c: 1 },
    { f: '2026-12-18', h: '07:30', o: 'Granada', t: 'AVANT', n: '08915' }, // ya llegó
  ] } };
  const now = Date.parse('2026-12-18T08:00:00+01:00');
  const n = nextTrains(d, now);
  assert.deepEqual(n.map((x) => [x.h, x.t, x.o, x.mins, x.c]), [['08:21', 'Avant', 'Sevilla', 36, false], ['10:26', 'AVE', 'Madrid', 146, true]]);
  const html = trainsCardHTML(d, now);
  assert.match(html, /\+15 min · en 36 min/);
  assert.match(html, /Cancelado/);
  assert.match(html, /Origen de los datos: Renfe Operadora/);
  assert.ok(html.includes(ADIF_MZ) && /rel="noopener noreferrer"/.test(html));
  assert.match(trainsCardHTML(null, now), /hace falta conexión/);
  assert.match(trainsCardHTML({ llegadas: { lista: [{ f: '<x>', h: '<img>' }] } }, now), /No hay más llegadas/, 'datos raros: no se pintan');
});

test('con retraso, el orden es el de la llegada real', () => {
  const d = { llegadas: { lista: [
    { f: '2026-12-18', h: '10:26', o: 'Madrid', t: 'AVE', d: 12 },
    { f: '2026-12-18', h: '10:30', o: 'Sevilla', t: 'REGIONAL' },
  ] } };
  assert.deepEqual(nextTrains(d, Date.parse('2026-12-18T10:00:00+01:00')).map((x) => x.t), ['Regional', 'AVE']);
});

test('servidor /trenes: de todo el tiempo real de Renfe, solo cancelaciones y retrasos (en la estación pedida)', () => {
  const feed = { entity: [
    { tripUpdate: { trip: { tripId: 'A', scheduleRelationship: 'CANCELED' } } },
    { tripUpdate: { trip: { tripId: 'B' }, stopTimeUpdate: [{ stopId: '60000', arrival: { delay: 300 } }, { stopId: '54413', arrival: { delay: 720 } }] } },
    { tripUpdate: { trip: { tripId: 'C' }, delay: 30 } }, // medio minuto: a su hora
    { tripUpdate: { trip: { tripId: 'D' }, delay: 600 } },
    { tripUpdate: null }, { nada: 1 },
  ] };
  assert.deepEqual(trainLive(feed, '54413'), { A: { c: 1 }, B: { d: 12 }, D: { d: 10 } });
  assert.deepEqual(trainLive(null, '54413'), {});
});

test('en la app: el tiempo real (si es reciente) manda sobre lo guardado; viejo, no se usa', () => {
  const d = { llegadas: { lista: [
    { f: '2026-12-18', h: '10:26', o: 'Madrid', t: 'AVE', id: 'T1', d: 30 }, // retraso viejo del recolector
    { f: '2026-12-18', h: '10:40', o: 'Sevilla', t: 'AVANT', id: 'T2' },
    { f: '2026-12-19', h: '10:40', o: 'Sevilla', t: 'AVANT', id: 'T2' }, // mismo tren, otro día
  ] } };
  const now = Date.parse('2026-12-18T10:00:00+01:00');
  const live = { at: new Date(now - 6e4).toISOString(), t: { T2: { d: 5 } } };
  const n = nextTrains(d, now, 4, live);
  assert.deepEqual(n.map((x) => [x.h, x.d, x.mins]), [['10:26', 0, 26], ['10:40', 5, 45], ['10:40', 0, 1480]], 'T1 ya va a su hora; T2 de hoy +5; el de mañana, sin tocar');
  assert.match(trainsCardHTML(d, now, live), /en tiempo real · 18\/12, 09:59/);
  const old = { at: new Date(now - 20 * 6e4).toISOString(), t: {} };
  assert.equal(liveFresh(old, now), false);
  assert.equal(nextTrains(d, now, 4, old).find((x) => x.t === 'AVE').d, 30, 'tiempo real viejo: se queda lo guardado');
});
