// Turnos que cruzan la medianoche: el cambio de fecha NO reinicia la caja del turno.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createdAt, crossesMidnight, forgottenShift, openShift, shiftForNew, shiftKey, shiftMovements, shiftOf, shiftStats } from '../js/turno.js';
import { dayStats } from '../js/jornada.js';

process.env.TZ = 'Europe/Madrid';
const at = (s) => new Date(s).getTime();
const id = (s, n = 'aa') => at(s).toString(36) + n; // como uid(): la hora de creación va en el código
// Tu ejemplo: empieza el día 1 a las 20:00 y termina el día 2 a las 02:00
function noche(extra = {}) {
  return {
    jor: [{ id: 'T1', f: '2026-12-01', hi: '20:00', ...extra }],
    mov: [
      { id: id('2026-12-01T21:10:00'), f: '2026-12-01', t: 'in', p: 'efectivo', i: 100, c: 'Carrera', tu: 'T1' },
      { id: id('2026-12-01T23:50:00'), f: '2026-12-01', t: 'in', p: 'tarjeta', i: 80, c: 'Carrera', tu: 'T1' }, // acumulado 180
      { id: id('2026-12-02T00:30:00'), f: '2026-12-02', t: 'in', p: 'efectivo', i: 40, c: 'Carrera', tu: 'T1' }, // 220
      { id: id('2026-12-02T01:59:00'), f: '2026-12-02', t: 'in', p: 'tarjeta', i: 40, c: 'Carrera', tu: 'T1' }, // 260
    ],
  };
}

test('tu ejemplo: 20:00 → 02:00 del día siguiente = UN turno de 260 € (no vuelve a 0 a medianoche)', () => {
  const S = noche();
  const t0030 = new Date('2026-12-02T00:31:00');
  assert.equal(openShift(S, t0030).id, 'T1', 'a las 00:31 el turno sigue abierto');
  const mid = shiftStats(S, S.jor[0], t0030);
  assert.equal(mid.inc, 260); // (los 4 apuntes ya están; a esa hora irían 220)
  S.jor[0].hf = '02:00';
  const end = new Date('2026-12-02T02:05:00');
  const st = shiftStats(S, S.jor[0], end);
  assert.deepEqual([st.inc, st.cash, st.card, st.count, st.h, st.open, st.crosses], [260, 140, 120, 4, 6, false, true]);
  assert.equal(openShift(S, end), null, 'al finalizar, ya no hay turno abierto');
  // Por calendario (día natural) se conserva: día 1 = 180 €, día 2 = 80 €
  assert.equal(dayStats(S.mov, '2026-12-01').inc, 180);
  assert.equal(dayStats(S.mov, '2026-12-02').inc, 80);
});

test('el acumulado del turno va creciendo con cada cobro, cruzando la medianoche', () => {
  const S = noche();
  const acum = (hasta) => shiftStats(S, S.jor[0], new Date(hasta), S.mov.filter((m) => createdAt(m) <= at(hasta))).inc;
  assert.deepEqual([acum('2026-12-01T20:00:00'), acum('2026-12-01T23:50:30'), acum('2026-12-02T00:30:30'), acum('2026-12-02T02:00:00')], [0, 180, 220, 260]);
});

test('apuntes antiguos (sin turno marcado): los de madrugada van al turno de la noche, por su hora real', () => {
  const S = noche({ hf: '02:00' });
  for (const m of S.mov) delete m.tu;
  assert.equal(shiftStats(S, S.jor[0]).inc, 260, 'los 40+40 € de madrugada cuentan en el turno del día 1');
  // Un día 2 con su propio turno de mañana no se queda los de madrugada (nada se cuenta dos veces)
  S.jor.push({ id: 'T2', f: '2026-12-02', hi: '09:00', hf: '15:00' });
  S.mov.push({ id: id('2026-12-02T10:00:00'), f: '2026-12-02', t: 'in', p: 'efectivo', i: 30, c: 'Carrera' });
  assert.equal(shiftStats(S, S.jor[0]).inc, 260);
  assert.equal(shiftStats(S, S.jor[1]).inc, 30);
  const total = S.mov.reduce((a, m) => a + m.i, 0);
  assert.equal(shiftStats(S, S.jor[0]).inc + shiftStats(S, S.jor[1]).inc, total, 'cada apunte, en un solo turno');
});

test('compatibilidad: un día con jornada normal (07:00–16:00) da lo mismo que antes', () => {
  const S = { jor: [{ id: 'D', f: '2026-11-30', hi: '07:00', hf: '16:00' }], mov: [{ id: 'x1', f: '2026-11-30', t: 'in', p: 'efectivo', i: 50, c: 'Carrera' }, { id: 'x2', f: '2026-11-30', t: 'out', p: 'tarjeta', i: 20, c: 'Gasolina' }] };
  const a = shiftStats(S, S.jor[0]);
  const b = dayStats(S.mov, '2026-11-30', S.jor[0]);
  assert.deepEqual([a.inc, a.out, a.ben, a.h, a.count], [b.inc, b.out, b.ben, b.h, b.count]);
  assert.equal(crossesMidnight(S.jor[0]), false);
});

test('los apuntes nuevos se marcan con el turno abierto (también el de ayer, de madrugada)', () => {
  const S = noche();
  assert.equal(shiftForNew(S, '2026-12-02', new Date('2026-12-02T01:00:00')), 'T1');
  assert.equal(shiftForNew(S, '2026-11-20', new Date('2026-12-02T01:00:00')), null, 'un apunte de otro día pasado no entra en el turno');
  S.jor[0].hf = '02:00';
  assert.equal(shiftForNew(S, '2026-12-02', new Date('2026-12-02T03:00:00')), null, 'cerrado el turno, ya no se marca');
});

test('cerrar la app o perder la conexión no cierra el turno; uno olvidado (>20 h) se detecta sin cerrarlo solo', () => {
  const S = noche();
  assert.equal(openShift(S, new Date('2026-12-02T10:00:00')).id, 'T1', '14 h después sigue abierto');
  assert.equal(openShift(S, new Date('2026-12-02T17:00:00')), null);
  assert.equal(forgottenShift(S, new Date('2026-12-02T17:00:00')).id, 'T1');
  assert.equal(S.jor[0].hf, undefined, 'nadie lo cierra por su cuenta');
});

test('una marca de turno que no existe (de otro conductor o borrada) no mete el apunte en otro turno', () => {
  const S = noche();
  S.mov.push({ id: id('2026-12-01T22:00:00'), f: '2026-12-01', t: 'in', p: 'efectivo', i: 999, c: 'X', tu: 'de-otro' });
  assert.equal(shiftOf(S, S.mov.at(-1)), 'T1', 'se asigna por su fecha y hora, como un apunte normal');
  assert.equal(shiftKey({ f: '2026-01-01' }), 'f:2026-01-01');
  assert.equal(shiftMovements(S, S.jor[0]).length, 5);
});

test('Ruti y el asistente, de madrugada: hablan del turno entero (no del día nuevo a cero)', async () => {
  const { companionReply } = await import('../js/companero.js');
  const { ask } = await import('../js/asistente.js');
  const S = { ...noche(), srv: [], gas: [], fac: [], prv: [], cli: {}, cfg: { objDia: 300 } };
  const t = new Date('2026-12-02T01:30:00');
  assert.match(companionReply('¿Qué tal vamos?', S, t).text, /Llevas 260,00\s€ de beneficio en este turno/);
  assert.match(companionReply('¿Qué tal vamos?', S, t).text, /te faltan 40,00\s€/);
  assert.match(ask('¿Cuántas horas llevo?', S, t).text, /5,5 h\*\* de jornada \(desde las 20:00\)/);
  assert.match(ask('Empieza la jornada', S, t).text, /Ya empezaste ayer a las \*\*20:00\*\* y el turno sigue abierto/);
  const fin = ask('Termina la jornada', S, t);
  assert.deepEqual([fin.kind, fin.set], ['jornada', 'hf']);
});

test('día de trabajo: tras cerrar el turno de noche, lo de madrugada cuenta en su día (no en el «Hoy» siguiente)', async () => {
  const { workDay, onWorkDay, byWorkDay } = await import('../js/turno.js');
  const { homeSummary } = await import('../js/mejorJornada.js');
  const S = noche({ hf: '02:00', ki: 1000, kf: 1100 });
  const now = new Date('2026-12-02T15:00:00');
  assert.equal(workDay(S, S.mov[2], now), '2026-12-01', 'el cobro de las 00:30 es del turno del día 1');
  assert.equal(S.mov[2].f, '2026-12-02', 'su fecha real no cambia (facturas, trimestres)');
  assert.equal(onWorkDay(S, '2026-12-02', now).length, 0, 'el «Hoy» del día 2 no lo cuenta otra vez');
  assert.equal(onWorkDay(S, '2026-12-01', now).length, 4, 'el día 1 tiene los 4 cobros del turno');
  const h = homeSummary({ ...S, mov: byWorkDay(S, now) }, '2026-12-02');
  assert.equal(h.today.inc, 0);
  // Un apunte de hoy fuera de ese turno sí cuenta hoy
  S.mov.push({ id: id('2026-12-02T14:00:00', 'zz'), f: '2026-12-02', t: 'in', p: 'efectivo', i: 25, c: 'Carrera' });
  assert.equal(onWorkDay(S, '2026-12-02', now).length, 1);
});
