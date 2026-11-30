// Ruti: personalidad con datos reales, sin repetirse, memoria pequeña y avisos con mesura.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from '../js/graficas.js';
import { companionReply, dayStatus, nudge, prefs, vary } from '../js/companero.js';

process.env.TZ = 'Europe/Madrid';
const NOW = new Date('2026-11-30T13:00:00'); // lunes
const TODAY = '2026-11-30';
function data(extra = {}) {
  const mov = [];
  for (let k = 1; k <= 40; k++) {
    const f = addDays(TODAY, -k);
    mov.push({ id: 'i' + k, f, t: 'in', p: 'efectivo', i: 160, c: 'Taxímetro' }, { id: 'o' + k, f, t: 'out', p: 'tarjeta', i: 20, c: 'Gasolina' });
  }
  mov.push({ id: 'h1', f: TODAY, t: 'in', p: 'efectivo', i: 120, c: 'Taxímetro' });
  return { mov, srv: [], jor: [{ f: TODAY, hi: '06:00' }], cfg: { objDia: 150 }, ...extra };
}

test('nombre por defecto Ruti, configurable y guardado como preferencia', () => {
  assert.equal(prefs({}).name, 'Ruti');
  const r = companionReply('Te voy a llamar Max', data());
  assert.deepEqual(r.save, { name: 'Max' });
  assert.equal(prefs({ cp: { name: 'Max' } }).name, 'Max');
  assert.match(companionReply('¿Cómo te llamas?', { ...data(), cfg: { cp: { name: 'Max' } } }).text, /Max/);
});

test('«¿Qué tal vamos hoy?» con datos reales: beneficio, comparación con un lunes normal, objetivo y horas', () => {
  const d = dayStatus(data(), NOW);
  assert.deepEqual([d.net, d.goal, d.left, d.hours], [120, 150, 30, 7]);
  assert.equal(d.usual, 140, 'lunes normal: 160 − 20');
  const r = companionReply('¿Qué tal vamos hoy?', data(), NOW);
  assert.match(r.text, /Llevas 120,00 € de beneficio hoy/);
  assert.match(r.text, /por debajo de un lunes normal/);
  assert.match(r.text, /te faltan 30,00 € para tu objetivo/);
  assert.match(r.speech, /120 euros/);
  const short = companionReply('¿Cómo vamos?', { ...data(), cfg: { objDia: 150, cp: { short: true } } }, NOW);
  assert.equal(short.speech, 'Llevas 120 euros de beneficio.', 'respuestas cortas si lo prefiere');
  const none = companionReply('¿Qué tal vamos?', { mov: [], jor: [], cfg: {} }, NOW);
  assert.match(none.text, /Todavía no hay nada apuntado hoy/, 'sin datos no inventa');
});

test('cansado: descanso en lugar seguro, con las horas reales de jornada', () => {
  const r = companionReply('Estoy cansado', data(), NOW);
  assert.match(r.text, /segur/);
  assert.match(r.text, /Llevas 7 horas de jornada/);
});

test('no se repite y no finge conciencia; lo que no es charla pasa al asistente', () => {
  const mem = { last: {} };
  const seq = [0, 0.5, 0.99, 0].map((x) => vary(['a', 'b', 'c'], 'k', mem, () => x));
  for (let i = 1; i < seq.length; i++) assert.notEqual(seq[i], seq[i - 1]);
  assert.match(companionReply('¿Tienes conciencia?', data()).text, /no tengo conciencia/);
  assert.equal(companionReply('¿Cuánto llevo esta semana?', data()), null);
  assert.equal(companionReply('Apunta 20 euros de gasolina', data()), null, 'las acciones las hace el asistente, con su confirmación');
  assert.deepEqual(companionReply('Háblame menos', data()).save, { short: true });
});

test('iniciativa: objetivo cumplido, muchas horas y gasto raro, una vez al día y con 45 min entre avisos', () => {
  const S = data();
  S.mov.push({ id: 'h2', f: TODAY, t: 'in', p: 'efectivo', i: 60, c: 'Taxímetro' });
  let n = nudge(S, NOW);
  assert.equal(n.id, 'obj');
  S.cfg.cp = { nudges: { obj: TODAY } };
  assert.equal(nudge(S, NOW), null, 'ni horas (7 h) ni gasto raro todavía');
  S.mov.push({ id: 'taller', f: TODAY, t: 'out', p: 'tarjeta', i: 240, c: 'Taller' });
  n = nudge(S, NOW);
  assert.equal(n.id, 'gasto-taller');
  assert.equal(nudge(S, NOW, [], NOW.getTime() - 10 * 6e4), null, 'menos de 45 min desde el último aviso');
  const late = new Date('2026-11-30T16:00:00');
  S.cfg.cp.nudges['gasto-taller'] = TODAY;
  assert.equal(nudge(S, late).id, 'horas');
  S.cfg.cp.nudges.horas = TODAY;
  assert.equal(nudge(S, late, [{ from: 'zonas', text: 'Zona recomendada: Estación', conf: 'media' }]).id, 'zona-16');
  assert.equal(nudge(S, late, [{ from: 'zonas', text: 'x', conf: 'baja' }]), null, 'con confianza baja no avisa');
});

test('«Cuéntame algo»: un dato real de su trabajo o una frase ligera, sin repetirse', () => {
  const mem = { last: {} };
  const a = companionReply('Cuéntame algo', data(), NOW, mem, '', () => 0);
  assert.ok(a && a.text.length > 10);
  const b = companionReply('Cuéntame algo', data(), NOW, mem);
  assert.notEqual(a.text, b.text, 'no repite la misma frase seguida');
  const seen = new Set();
  for (let i = 0; i < 12; i++) seen.add(companionReply('Cuéntame algo', data(), NOW, mem).text);
  assert.ok([...seen].some((x) => /Un dato tuyo/.test(x)), 'a veces cuenta un dato real suyo');
});

test('frases nuevas de Ruti con datos reales: horas, mejor hora, ¿paro?, ayer, ánimo, me voy a casa y qué sabe hacer', () => {
  // Horas y € por hora (jornada desde las 06:00, 120 € de beneficio)
  const h = companionReply('¿Cuántas horas llevo?', data(), NOW);
  assert.match(h.text, /Llevas 7 h de jornada, a 17,14 € por hora/);
  assert.match(companionReply('¿Cuántas horas llevo?', { ...data(), jor: [] }, NOW).text, /Empezar jornada/, 'sin jornada no inventa');
  // Mejor hora: cobros con hora en varios días
  const mov = [];
  for (let k = 1; k <= 5; k++) mov.push({ id: 'a' + k, f: addDays(TODAY, -k), t: 'in', p: 'efectivo', i: 50, c: 'Taxímetro', h: '18:30' }, { id: 'b' + k, f: addDays(TODAY, -k), t: 'in', p: 'efectivo', i: 10, c: 'Taxímetro', h: '09:10' });
  const best = companionReply('¿Cuál es mi mejor hora?', { mov, jor: [], cfg: {} }, NOW);
  assert.match(best.text, /Tu mejor franja es de 18–20 h \(50,00 €/);
  assert.match(best.text, /después, 08–10 h/);
  assert.match(companionReply('¿A qué hora gano más?', { mov: [], jor: [], cfg: {} }, NOW).text, /Aún no sé tus mejores horas/);
  // ¿Debería parar?
  const p1 = companionReply('¿Debería parar?', data(), NOW);
  assert.match(p1.text, /Te faltan 30,00 € para tu objetivo/);
  assert.match(p1.text, /Tú decides/);
  const p2 = companionReply('¿Sigo o paro?', { ...data(), jor: [{ f: TODAY, hi: '02:00' }] }, NOW);
  assert.match(p2.text, /Llevas 11 h: por seguridad, yo pararía/);
  const p3 = companionReply('¿Me compensa seguir?', { ...data(), cfg: { objDia: 100 } }, NOW);
  assert.match(p3.text, /Objetivo cumplido/);
  const p4 = companionReply('¿Debería parar?', { mov: data().mov.concat(mov), jor: [], cfg: {} }, NOW);
  assert.match(p4.text, /Tu franja buena de 18–20 h aún está por llegar/);
  // Ayer (domingo): 140 € de beneficio, igual que un domingo normal
  assert.match(companionReply('¿Qué tal fue ayer?', data(), NOW).text, /Ayer: 140,00 € de beneficio \(160,00 € de ingresos\), como un domingo normal/);
  assert.match(companionReply('¿Cómo fue ayer?', { mov: [], jor: [], cfg: {} }, NOW).text, /no apuntaste nada/);
  // Ánimo, me voy a casa, qué sabes hacer
  assert.match(companionReply('Anímame', data(), NOW).text, /Hoy ya llevas 120,00 €/);
  const casa = companionReply('Me voy a casa', data(), NOW);
  assert.match(casa.text, /Hoy: 120,00 € de ingresos, 0,00 € de gastos y 120,00 € de beneficio en 7 h/);
  assert.match(casa.text, /Terminar jornada/, 'recuerda cerrar la jornada abierta');
  assert.match(companionReply('¿Qué sabes hacer?', data(), NOW).text, /¿Cuántas horas llevo\?/);
  // Lo que no es suyo sigue yendo al asistente de siempre
  assert.equal(companionReply('¿Me compensa un servicio de 60 euros a Marbella?', data(), NOW), null);
  assert.equal(companionReply('¿Cuánto gané ayer?', data(), NOW), null);
});
