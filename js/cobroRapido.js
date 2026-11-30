// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Cobro rápido (funciones puras): los importes que más cobras, para apuntarlos de un toque.
// Solo salen de tus cobros reales (últimos 60 días); si no hay al menos dos iguales, no se inventa ninguno.
import { r2 } from './utils.js';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Hasta `n` importes repetidos (de menor a mayor) con el concepto que sueles poner. */
export function quickAmounts(mov, today, n = 4) {
  const from = new Date(new Date(today + 'T12:00:00').getTime() - 60 * 864e5).toISOString().slice(0, 10);
  const by = new Map();
  for (const m of mov || []) {
    if (!m || m.t !== 'in' || !DAY_RE.test(String(m.f)) || m.f < from || m.f > today) continue;
    if (/^transfer:/i.test(String(m.c || ''))) continue;
    const i = r2(Number(m.i));
    if (!(i > 0) || i > 500) continue;
    const x = by.get(i) || { i, n: 0, last: '', concepts: {} };
    x.n += 1;
    if (m.f > x.last) x.last = m.f;
    const c = String(m.c || '').trim().slice(0, 40) || 'Taxímetro';
    x.concepts[c] = (x.concepts[c] || 0) + 1;
    by.set(i, x);
  }
  return [...by.values()].filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n || b.last.localeCompare(a.last) || a.i - b.i)
    .slice(0, n)
    .map((x) => ({ i: x.i, n: x.n, c: Object.entries(x.concepts).sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => a.i - b.i);
}
