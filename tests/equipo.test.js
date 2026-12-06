// EQUIPO: cifras de cada trabajador y del equipo, periodos, gráfica e invitaciones.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanWorker, inviteFromHash, inviteUrl, isInviteCode, monthsBetween, newInviteCode, shardKeys, stepFor, teamRange, teamSeries, teamSummary, workerStats } from '../js/equipo.js';

// Ana: 3 carreras (2 efectivo, 1 tarjeta) + 1 propina + gasolina; Luis: 2 carreras con tarjeta
const ANA = {
  id: 'w1', name: 'Ana García', on: true,
  mov: [
    { id: 'a1', f: '2026-12-01', t: 'in', p: 'efectivo', i: 50, c: 'Parada' },
    { id: 'a2', f: '2026-12-01', t: 'in', p: 'tarjeta', i: 30, c: 'App' },
    { id: 'a3', f: '2026-12-02', t: 'in', p: 'efectivo', i: 20, c: 'Emisora' },
    { id: 'a4', f: '2026-12-02', t: 'in', p: 'efectivo', i: 5, c: 'Propina' },
    { id: 'a5', f: '2026-12-02', t: 'out', p: 'tarjeta', i: 40, c: 'Gasolina' },
    { id: 'a6', f: '2026-11-30', t: 'in', p: 'efectivo', i: 999, c: 'Carrera' }, // otro mes
  ],
  jor: [{ f: '2026-12-01', ki: 1000, kf: 1150 }, { f: '2026-12-02', ki: 1150, kf: 1230 }],
};
const LUIS = {
  id: 'w2', name: 'Luis Pérez', on: true,
  mov: [{ id: 'b1', f: '2026-12-01', t: 'in', p: 'tarjeta', i: 60, c: 'Carrera' }, { id: 'b2', f: '2026-12-03', t: 'in', p: 'tarjeta', i: 90, c: 'Carrera' }],
  jor: [],
};

test('cifras de un trabajador: facturación, efectivo, tarjeta, servicios, km, gastos y beneficio', () => {
  const s = workerStats(ANA.mov, ANA.jor, '2026-12-01', '2026-12-31');
  assert.deepEqual(
    [s.inc, s.cash, s.card, s.tips, s.takings, s.count, s.km, s.out, s.ben, s.workDays],
    [105, 75, 30, 5, 100, 3, 230, 40, 65, 2],
  );
  assert.equal(workerStats(LUIS.mov, LUIS.jor, '2026-12-01', '2026-12-31').km, null, 'sin km apuntados: no se inventan');
});

test('equipo: cada uno lo suyo, el total es la suma y el que más factura', () => {
  const r = teamSummary([ANA, LUIS], '2026-12-01', '2026-12-31');
  assert.deepEqual(r.rows.map((x) => [x.name, x.inc, x.count]), [['Luis Pérez', 150, 2], ['Ana García', 105, 3]]);
  assert.deepEqual([r.total.inc, r.total.cash, r.total.card, r.total.count, r.total.km, r.total.ben], [255, 75, 180, 5, 230, 215]);
  assert.deepEqual(r.best, { id: 'w2', name: 'Luis Pérez', inc: 150 });
  // Nada se mezcla: los ingresos de cada fila son solo de su caja
  assert.equal(r.rows.find((x) => x.id === 'w1').inc + r.rows.find((x) => x.id === 'w2').inc, r.total.inc);
});

test('un trabajador inactivo o cuyos datos no se pueden leer no suma (y se dice por qué)', () => {
  const r = teamSummary([ANA, { ...LUIS, on: false }, { id: 'w3', name: 'Eva', on: true, error: 'sin permiso' }], '2026-12-01', '2026-12-31');
  assert.equal(r.total.inc, 105);
  assert.deepEqual(r.left.map((x) => [x.name, x.why]), [['Luis Pérez', 'inactivo'], ['Eva', 'sin permiso']]);
  assert.equal(teamSummary([], '2026-12-01', '2026-12-31').best, null);
});

test('periodos: hoy, semana (lunes a domingo), mes, año y fechas a elegir', () => {
  assert.deepEqual(teamRange('hoy', '2026-12-06'), { from: '2026-12-06', to: '2026-12-06' });
  assert.deepEqual(teamRange('semana', '2026-12-06'), { from: '2026-11-30', to: '2026-12-06' }, 'el 6 es domingo');
  assert.deepEqual(teamRange('mes', '2026-02-10'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(teamRange('anio', '2026-12-06'), { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(teamRange('fechas', '2026-12-06', '2026-12-10', '2026-11-01'), { from: '2026-11-01', to: '2026-12-10' });
});

test('solo se piden a la nube la caja y las jornadas de los meses que hacen falta (máximo 2 años)', () => {
  assert.deepEqual(monthsBetween('2026-11-20', '2027-01-05'), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(shardKeys('2026-12-01', '2026-12-31'), ['mov-2026-12', 'jor-2026-12']);
  assert.equal(monthsBetween('2020-01-01', '2026-12-31').length, 24);
  assert.ok(!shardKeys('2026-01-01', '2026-12-31').some((k) => /cfg|fac|srv/.test(k)));
});

test('gráfica de evolución: por días, semanas o meses según el rango', () => {
  assert.equal(stepFor('2026-12-01', '2026-12-31'), 'dia');
  assert.equal(stepFor('2026-10-01', '2026-12-31'), 'semana');
  assert.equal(stepFor('2026-01-01', '2026-12-31'), 'mes');
  const s = teamSeries([ANA, LUIS], '2026-12-01', '2026-12-03');
  assert.deepEqual(s.keys, ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual(s.series.map((x) => x.values), [[80, 25, 0], [60, 0, 90]]);
  assert.deepEqual(s.total, [140, 25, 90]);
  const m = teamSeries([ANA], '2026-11-01', '2026-12-31', 'mes');
  assert.deepEqual([m.keys, m.total], [['2026-11', '2026-12'], [999, 105]]);
});

test('invitaciones: código secreto, datos limpios y enlace', () => {
  const a = newInviteCode(); const b = newInviteCode();
  assert.ok(isInviteCode(a) && isInviteCode(b) && a !== b);
  assert.deepEqual(cleanWorker({ n: '  Ana ', a: 'García <b>', id: '12345678z', e: ' Ana@Ejemplo.COM ' }), { ok: true, data: { n: 'Ana', a: 'García b', id: '12345678Z', e: 'ana@ejemplo.com' } });
  assert.equal(cleanWorker({ n: '', e: 'a@b.es' }).ok, false);
  assert.equal(cleanWorker({ n: 'Ana', e: 'no-es-email' }).ok, false);
  assert.match(cleanWorker({ n: 'Yo', e: 'yo@b.es' }, 'YO@b.es').error, /tu email/);
  const code = 'AbCdEfGhIjKlMnOpQrStUvWx';
  assert.equal(inviteUrl('https://rutivo.github.io/app/#algo', code), 'https://rutivo.github.io/app/#equipo=' + code);
  // App instalada en la pantalla de inicio (se abre como index.html): antes salía «index.html/#…» → error 404
  assert.equal(inviteUrl('https://rutivo.github.io/app/index.html', code), 'https://rutivo.github.io/app/#equipo=' + code);
  assert.equal(inviteUrl('https://rutivo.github.io/app/index.html?source=pwa#x', code), 'https://rutivo.github.io/app/#equipo=' + code);
  assert.equal(inviteFromHash('#equipo=' + code), code);
  assert.equal(inviteFromHash('#equipo=corto'), '');
});

test('selector: desde la vista de un trabajador solo se sube lo NUEVO; lo suyo de antes no se borra ni se cambia', async () => {
  const { guestChanges, mergeRecords, groupByShard } = await import('../js/equipo.js');
  const snap = { mov: [{ id: 'a', f: '2026-12-01', t: 'in', i: 50 }, { id: 'b', f: '2026-12-01', t: 'in', i: 30 }], jor: [{ id: 'j', f: '2026-12-01', hi: '08:00' }] };
  const now = {
    mov: [{ id: 'a', f: '2026-12-01', t: 'in', i: 999 }, { id: 'n', f: '2026-12-02', t: 'in', i: 20 }], // a cambiado, b borrado, n nuevo
    jor: [{ id: 'j', f: '2026-12-01', hi: '08:00', hf: '16:00' }], // fin de jornada
  };
  const ch = guestChanges(snap, now);
  assert.deepEqual(ch.add.mov.map((x) => x.id), ['n']);
  assert.deepEqual(ch.add.jor.map((x) => x.hf), ['16:00'], 'cerrar su jornada sí');
  assert.deepEqual(ch.blocked.map((x) => x.id + ':' + x.why).sort(), ['a:cambiado', 'b:borrado']);
  // Lo apuntado en esta sesión (p. ej. la zona que llega luego) sí se puede volver a subir
  assert.deepEqual(guestChanges({ mov: [{ id: 'n', f: '2026-12-02', i: 20 }], jor: [] }, { mov: [{ id: 'n', f: '2026-12-02', i: 20, z: '36.7,-4.4' }], jor: [] }, new Set(['n'])).add.mov.length, 1);
  assert.deepEqual(mergeRecords([{ id: 'b', i: 1 }, { id: 'a', i: 1 }], [{ id: 'a', i: 2 }, { id: 'c', i: 3 }]), [{ id: 'a', i: 2 }, { id: 'b', i: 1 }, { id: 'c', i: 3 }]);
  assert.deepEqual(Object.keys(groupByShard({ mov: [{ id: 'x', f: '2026-12-05' }, { id: 'y', f: 'mal' }], jor: [{ id: 'z', f: '2026-11-30' }] })).sort(), ['jor-2026-11', 'mov-2026-12']);
});
