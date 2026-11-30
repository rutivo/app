// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Intelligence · Al cobrar, guarda la hora y la zona aproximada (~200 m) del cobro.
// Solo si el conductor ha activado «Guardar zona y hora de mis cobros» (S.cfg.zon.on).
// La ubicación solo se lee si el permiso ya está dado (nunca se pregunta aquí) y si es reciente.
// No cambia el importe ni nada más del cobro: añade `h` (hora) y `z` (zona).
import { currentPosition } from './ruta.js';
import { S, save } from './store.js';
import { today } from './utils.js';
import { hm, snapZone } from './zonas.js';

export const zonesOn = () => !!(S.cfg && S.cfg.zon && S.cfg.zon.on);

/** Marca un cobro recién apuntado (objeto ya dentro de S.mov). Devuelve una promesa (para pruebas). */
export function stampIncome(m) {
  if (!zonesOn() || !m || m.t !== 'in' || m.f !== today() || /^transfer:/i.test(String(m.c || ''))) return Promise.resolve(false);
  if (!m.h) m.h = hm(new Date());
  return currentPosition(false, 5).then((p) => {
    if (!p || Date.now() - p.at > 15 * 6e4) return false; // sin permiso o posición vieja: solo la hora
    const z = snapZone(p.lat, p.lon);
    if (!z || !S.mov.includes(m)) return false; // ya se borró el cobro
    m.z = z;
    save();
    return true;
  }).catch(() => false);
}
