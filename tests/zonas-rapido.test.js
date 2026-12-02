// El aprendizaje de Zonas, acelerado, tiene que dar EXACTAMENTE lo mismo que la forma original
// (rehacer el mapa entero con todo el historial en cada prueba), incluidos los desempates.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellOf, heatmap, learn, observations } from '../js/zonas.js';
import { r2 } from '../js/utils.js';

process.env.TZ = 'Europe/Madrid';
const isoDay = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/** La versión original, tal cual (referencia). */
function learnOriginal(obs, now, prev = {}) {
  const from = isoDay(new Date(now.getTime() - 21 * 864e5));
  const tests = obs.filter((o) => o.f >= from).slice(-60);
  const hits = {}; const tries = {}; let hit = 0; let n = 0;
  for (const t of tests) {
    const history = obs.filter((o) => o.f < t.f);
    if (history.length < 8) continue;
    const at = new Date(new Date(t.f + 'T00:00:00').getTime() + t.h * 36e5);
    const top = heatmap(history, at).filter((z) => z.score > 0).slice(0, 3);
    if (!top.length) continue;
    n += 1;
    const k = cellOf(t.lat, t.lon).k;
    if (top.some((z) => z.k === k)) hit += 1;
    for (const z of top) { tries[z.k] = (tries[z.k] || 0) + 1; if (z.k === k) hits[z.k] = (hits[z.k] || 0) + 1; }
  }
  if (!n) return { ...prev, tested: 0 };
  const factors = {};
  for (const k of Object.keys(tries)) factors[k] = Math.min(1.4, Math.max(0.6, r2(0.6 + (((hits[k] || 0) + 1) / (tries[k] + 2)) * 0.8)));
  return { tested: n, hit, rate: r2(hit / n), f: factors };
}

test('aprendizaje de zonas acelerado: mismo resultado que el original con 24 historiales al azar', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const base = new Date('2026-11-30T13:00:00').getTime();
  for (const days of [6, 12, 40, 120]) {
    for (let rep = 0; rep < 6; rep++) {
      const now = base - rep * 3.1e7;
      const S = { mov: [], srv: [], cfg: {} };
      for (let k = 0; k < days; k++) {
        const f = isoDay(new Date(now - k * 864e5));
        const m = 2 + Math.floor(rnd() * 12);
        for (let j = 0; j < m; j++) {
          const h = String(Math.floor(rnd() * 24)).padStart(2, '0') + ':' + String(Math.floor(rnd() * 60)).padStart(2, '0');
          // Pocas celdas y pocos importes distintos: así hay muchos empates que desempatar
          const z = (36.7 + Math.floor(rnd() * 4) * 0.004).toFixed(3) + ',' + (-4.44 + Math.floor(rnd() * 3) * 0.004).toFixed(3);
          S.mov.push({ id: k + '_' + j, f, t: 'in', p: 'efectivo', i: 10 + Math.floor(rnd() * 3) * 5, c: 'Taxímetro', h, z });
        }
      }
      const at = new Date(now);
      const obs = observations(S, {}, at);
      const fast = learn(obs, at, {});
      const ref = learnOriginal(obs, at, {});
      assert.deepEqual({ tested: fast.tested, hit: fast.hit, rate: fast.rate, f: fast.f }, { tested: ref.tested, hit: ref.hit, rate: ref.rate, f: ref.f }, days + ' días, caso ' + rep);
    }
  }
});
