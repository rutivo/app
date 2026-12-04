// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Datos públicos de la provincia (trenes de Renfe y agendas de eventos) que recoge GitHub cada 6 horas
// (scripts/datos-malaga.mjs → rama «datos»). Se guarda la última copia buena para usarla sin conexión;
// si es vieja, la pantalla lo dice (ver freshness en oportunidades.js). Nunca se inventa nada.
export const DATOS_URL = 'https://raw.githubusercontent.com/rutivo/app/datos/malaga.json';
const KEY = 'datosMalaga';
const EVERY = 30 * 6e4; // como mucho una descarga cada 30 min
let mem = null;
let last = 0;
let inflight = null;

/** ¿Tiene la forma esperada? (lo que no la tenga no se usa) */
export function validDatos(d) {
  return !!d && d.v === 1 && typeof d.actualizado === 'string' && !isNaN(new Date(d.actualizado)) &&
    (d.trenes === null || Array.isArray(d.trenes)) && Array.isArray(d.eventos) &&
    (d.trenes || []).every((s) => s && typeof s.nombre === 'string' && Number.isFinite(s.lat) && Number.isFinite(s.lon) && s.dias && typeof s.dias === 'object');
}

/** La última copia buena (memoria o este móvil), o null. */
export function cachedDatos() {
  if (mem) return mem;
  try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (validDatos(d)) mem = d; } catch { /* sin copia */ }
  return mem;
}

/** Descarga los datos nuevos (si toca) y devuelve los mejores que haya. Sin conexión: la copia guardada. */
export function loadDatos(force = false) {
  if (inflight) return inflight;
  if (!force && Date.now() - last < EVERY) return Promise.resolve(cachedDatos());
  last = Date.now();
  inflight = (async () => {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const r = await fetch(DATOS_URL, { cache: 'no-cache', signal: ctl.signal, credentials: 'omit' });
      clearTimeout(t);
      if (r.ok) {
        const d = await r.json();
        const old = cachedDatos();
        if (validDatos(d) && (!old || d.actualizado >= old.actualizado)) {
          mem = d;
          try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* sin espacio: vale la memoria */ }
        }
      }
    } catch { /* sin conexión: se usa la copia */ }
    inflight = null;
    return cachedDatos();
  })();
  return inflight;
}
