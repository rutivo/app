// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Rutivo Garage: el conductor elige su coche (taxi o VTC) de una colección de fotos,
// o sube la suya, y pone la matrícula. Se ve de fondo en el Inicio.
//
// Qué se guarda (en S.cfg, que ya va a la nube con lo demás):
//   veh   { id } del catálogo, o { id: 'propia' } si usa su foto
//   coche nombre del coche (el mismo campo que usan los mensajes y el enlace del cliente)
//   mat   matrícula (el mismo campo de siempre)
// La foto propia se queda solo en este móvil (localStorage), reducida para no ocupar.
// Sin coche elegido, todo se ve como antes.

import { $, onClick, toast } from './dom.js';
import { S, save } from './store.js';
import { esc } from './utils.js';

export const CARS = [
  ['taxi-dacia-jogger', 'Dacia Jogger', 'taxi'],
  ['taxi-dacia-lodgy', 'Dacia Lodgy', 'taxi'],
  ['taxi-ford-kuga', 'Ford Kuga', 'taxi'],
  ['taxi-ford-tourneo-custom', 'Ford Tourneo Custom', 'taxi'],
  ['taxi-hyundai-ioniq', 'Hyundai IONIQ', 'taxi'],
  ['taxi-kia-carens', 'Kia Carens', 'taxi'],
  ['taxi-mercedes-vito', 'Mercedes-Benz Vito', 'taxi'],
  ['taxi-tesla-model-y', 'Tesla Model Y', 'taxi'],
  ['taxi-toyota-corolla-sedan', 'Toyota Corolla Sedán', 'taxi'],
  ['taxi-toyota-corolla-touring', 'Toyota Corolla Touring Sports', 'taxi'],
  ['taxi-toyota-prius-plus', 'Toyota Prius+', 'taxi'],
  ['taxi-toyota-rav4', 'Toyota RAV4', 'taxi'],
  ['vtc-audi-a6', 'Audi A6', 'vtc'],
  ['vtc-bmw-serie-5', 'BMW Serie 5', 'vtc'],
  ['vtc-ford-mondeo', 'Ford Mondeo', 'vtc'],
  ['vtc-ford-tourneo-custom', 'Ford Tourneo Custom', 'vtc'],
  ['vtc-mercedes-clase-e', 'Mercedes-Benz Clase E', 'vtc'],
  ['vtc-mercedes-clase-v', 'Mercedes-Benz Clase V', 'vtc'],
  ['vtc-skoda-superb', 'Škoda Superb', 'vtc'],
  ['vtc-tesla-model-3', 'Tesla Model 3', 'vtc'],
  ['vtc-tesla-model-y', 'Tesla Model Y', 'vtc'],
  ['vtc-toyota-rav4', 'Toyota RAV4', 'vtc'],
  ['vtc-volkswagen-caravelle', 'Volkswagen Caravelle', 'vtc'],
].map(([id, name, kind]) => ({ id, name, kind }));

const OWN = 'garajeFoto';
export const carImg = (id, small) => 'img/garage/' + (small ? 'min/' : '') + id + '.webp';
const byId = (id) => CARS.find((c) => c.id === id);
const color = (kind) => (kind === 'vtc' ? 'negro' : 'blanco');

function ownPhoto() {
  try {
    return localStorage.getItem(OWN) || '';
  } catch {
    return '';
  }
}

/** El coche elegido, listo para pintar; null si no hay (se ve como siempre). */
export function myCar() {
  const v = S.cfg && S.cfg.veh;
  if (!v || !v.id) return null;
  if (v.id === 'propia') {
    const src = ownPhoto();
    return src ? { id: 'propia', name: (S.cfg.coche || 'Mi coche').trim(), kind: v.k === 'vtc' ? 'vtc' : 'taxi', src } : null;
  }
  const c = byId(v.id);
  return c ? { ...c, src: carImg(c.id) } : null;
}

/** Reduce la foto del móvil (16:9, ~1280 px) para guardarla sin llenar la memoria. */
function shrink(file) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const W = 1280, H = 720;
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const s = Math.max(W / im.width, H / im.height);
      const w = im.width * s, h = im.height * s;
      c.getContext('2d').drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
      URL.revokeObjectURL(url);
      let out = c.toDataURL('image/webp', 0.72);
      if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', 0.75);
      ok(out);
    };
    im.onerror = () => { URL.revokeObjectURL(url); ko(new Error('foto')); };
    im.src = url;
  });
}

let after = () => {};
let pick = null; // { id, kind, src? }
let tab = 'taxi';

function grid() {
  const cur = pick && pick.id;
  return CARS.filter((c) => c.kind === tab).map((c) =>
    '<button type="button" class="gr-car' + (cur === c.id ? ' on' : '') + '" data-grcar="' + c.id + '" aria-pressed="' + (cur === c.id) + '">' +
    '<img src="' + carImg(c.id, true) + '" alt="" loading="lazy" decoding="async" width="480" height="270"><b>' + esc(c.name) + '</b></button>').join('') +
    '<button type="button" class="gr-car gr-up' + (cur === 'propia' ? ' on' : '') + '" data-grup>' +
    (cur === 'propia' && pick.src ? '<img src="' + pick.src + '" alt="">' : '<span>📷</span>') + '<b>' + (cur === 'propia' ? 'Mi foto' : 'Subir foto de mi coche') + '</b></button>';
}

function paint() {
  const sh = $('#garaje');
  if (!sh) return;
  sh.querySelectorAll('[data-grtab]').forEach((b) => { b.classList.toggle('on', b.dataset.grtab === tab); b.setAttribute('aria-selected', b.dataset.grtab === tab); });
  sh.querySelector('.gr-grid').innerHTML = grid();
  const prev = sh.querySelector('.gr-prev');
  const src = pick ? (pick.id === 'propia' ? pick.src : carImg(pick.id)) : '';
  prev.hidden = !src;
  if (src) prev.style.backgroundImage = 'url("' + src + '")';
}

/** Abre Rutivo Garage. */
export function openGarage() {
  if ($('#garaje')) return;
  const car = myCar();
  pick = car ? { id: car.id, kind: car.kind, src: car.id === 'propia' ? car.src : '' } : null;
  tab = car ? car.kind : S.cfg.veh && S.cfg.veh.k === 'vtc' ? 'vtc' : 'taxi';
  const sh = document.createElement('div');
  sh.id = 'garaje';
  sh.className = 'gr-sheet';
  sh.setAttribute('role', 'dialog');
  sh.setAttribute('aria-modal', 'true');
  sh.setAttribute('aria-label', 'Rutivo Garage: elige tu coche');
  sh.innerHTML = '<div class="gr-box"><div class="gr-grip"></div>' +
    '<div class="gr-head"><div><small>RUTIVO GARAGE</small><h2>Elige tu coche</h2></div><button type="button" class="gr-x" data-grclose aria-label="Cerrar">✕</button></div>' +
    '<div class="gr-prev" hidden></div>' +
    '<div class="gr-tabs" role="tablist"><button type="button" role="tab" data-grtab="taxi">🚕 Taxi</button><button type="button" role="tab" data-grtab="vtc">🚘 VTC</button></div>' +
    '<div class="gr-grid"></div>' +
    '<input type="file" accept="image/*" id="grfile" hidden>' +
    '<div class="row gr-fields"><div><label class="f" for="grname">Nombre del coche</label><input id="grname" placeholder="Ej.: Toyota RAV4 blanco" value="' + esc(S.cfg.coche || '') + '"></div>' +
    '<div><label class="f" for="grmat">Matrícula</label><input id="grmat" placeholder="Ej.: 1234 ABC" autocapitalize="characters" value="' + esc(S.cfg.mat || '') + '"></div></div>' +
    '<button type="button" class="gr-ok" data-grsave>Guardar mi coche</button>' +
    (car ? '<button type="button" class="sec gr-off" data-groff>Quitar la foto del Inicio</button>' : '') + '</div>';
  document.body.appendChild(sh);
  paint();
}

function close() {
  const sh = $('#garaje');
  if (sh) sh.remove();
}

/** Botones del Garage. `rerender` repinta la app tras guardar. */
export function initGarage(rerender) {
  after = rerender || after;
  onClick('[data-garaje]', () => openGarage());
  onClick('[data-grclose]', close);
  onClick('#garaje', (el, e) => { if (e.target === el) close(); });
  onClick('[data-grtab]', (el) => { tab = el.dataset.grtab; paint(); });
  onClick('[data-grcar]', (el) => {
    const c = byId(el.dataset.grcar);
    if (!c) return;
    const name = $('#grname');
    const was = pick && pick.id !== 'propia' ? byId(pick.id) : null;
    // El nombre se rellena solo si estaba vacío o era el del coche anterior del catálogo
    if (name && (!name.value.trim() || (was && name.value.trim() === was.name + ' ' + color(was.kind)))) name.value = c.name + ' ' + color(c.kind);
    pick = { id: c.id, kind: c.kind };
    paint();
  });
  onClick('[data-grup]', () => $('#grfile') && $('#grfile').click());
  document.addEventListener('change', async (e) => {
    if (e.target.id !== 'grfile' || !e.target.files || !e.target.files[0]) return;
    try {
      pick = { id: 'propia', kind: tab, src: await shrink(e.target.files[0]) };
      paint();
    } catch {
      toast('No se pudo leer la foto. Prueba con otra.');
    }
  });
  onClick('[data-grsave]', () => {
    if (!pick) { toast('Elige un coche o sube tu foto'); return; }
    if (pick.id === 'propia') {
      try {
        if (pick.src) localStorage.setItem(OWN, pick.src);
      } catch {
        toast('No hay espacio en el móvil para guardar la foto');
        return;
      }
    }
    S.cfg.veh = { id: pick.id, k: pick.kind };
    S.cfg.coche = ($('#grname').value || '').trim();
    S.cfg.mat = ($('#grmat').value || '').trim().toUpperCase();
    save();
    close();
    toast('🚗 Coche guardado');
    after();
  });
  onClick('[data-groff]', () => {
    delete S.cfg.veh;
    save();
    close();
    toast('Listo: el Inicio vuelve a verse como antes');
    after();
  });
}
