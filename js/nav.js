// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// Navegación de Rutivo: 5 pestañas (Inicio · Caja · Servicios · Análisis · Más). Las pantallas de
// siempre conservan su nombre ('hoy', 'tr', 'ga', 'fa', 'pa', 'cu'); cada una cuelga de una pestaña.
// Cualquier parte de la app (el asistente, botones…) puede ir a una pantalla con goView().
export const TAB_OF = { in: 'in', hoy: 'hoy', ga: 'hoy', tr: 'sv', pa: 'sv', an: 'an', mas: 'mas', fa: 'mas', cu: 'mas', eq: 'mas' };
let impl = () => {};
/** La registra main.js al arrancar. */
export function setNav(fn) { impl = fn; }
/** Ir a una pantalla ('in', 'hoy', 'ga', 'tr', 'pa', 'an', 'mas', 'fa', 'cu') o a una pestaña ('sv'). */
export const goView = (view) => impl(view);
