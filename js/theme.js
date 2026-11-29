// Apariencia de la app: "futurista" (cristal oscuro y luces de neón, por defecto), "elegante"
// (azul marino) o "clasico" (claro, sigue el modo del móvil). Futurista se monta SOBRE Elegante
// (data-theme="elegante" + data-fx="neon"): todo lo que funciona en oscuro sigue igual.
import { $, readFlag, writeFlag } from './dom.js';

const KEY = 'tema';
export const DEFAULT_THEME = 'futurista';
const THEMES = {
  futurista: { label: 'Futurista', sub: 'Cristal oscuro y luces de neón', swatch: 'radial-gradient(circle at 70% 20%,#1d6bff,#06122e 60%,#02050f)' },
  elegante: { label: 'Elegante', sub: 'Azul marino, sobrio', swatch: 'linear-gradient(160deg,#163563,#0a1426)' },
  clasico: { label: 'Clásico', sub: 'Claro (oscuro si el móvil está en modo oscuro)', swatch: 'linear-gradient(120deg,#e4ecfa,#f8faff)' },
};

export const currentTheme = () => (THEMES[readFlag(KEY)] ? readFlag(KEY) : DEFAULT_THEME);

export function applyTheme(theme = currentTheme()) {
  const root = document.documentElement;
  if (theme === 'elegante' || theme === 'futurista') root.dataset.theme = 'elegante';
  else delete root.dataset.theme;
  if (theme === 'futurista') root.dataset.fx = 'neon';
  else delete root.dataset.fx;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta && theme === 'futurista') meta.content = '#030817';
}

export function renderThemeChoice() {
  const box = $('#tema');
  if (!box) return;
  const cur = currentTheme();
  box.innerHTML = Object.entries(THEMES)
    .map(
      ([key, t]) =>
        '<button class="row-btn" type="button" data-theme-set="' + key + '">' +
        '<span class="theme-swatch" style="background:' + t.swatch + '"></span>' +
        '<span class="txt"><b>' + t.label + '</b><small>' + t.sub + '</small></span>' +
        '<span class="chev" aria-hidden="true">' + (cur === key ? '✓' : '') + '</span></button>',
    )
    .join('');
}

export function initTheme() {
  applyTheme();
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-set]');
    if (!b) return;
    writeFlag(KEY, b.dataset.themeSet);
    applyTheme(b.dataset.themeSet);
    renderThemeChoice();
  });
}
