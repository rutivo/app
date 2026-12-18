// © 2026 Alejandro Antonio Fernández Moyano. Todos los derechos reservados. Ver LICENSE.
// pdf.js (lector de PDF), versión fija y servida desde la app. Se carga solo al
// abrir un PDF (no al arrancar). pdf.js 6 solo existe como módulo; se usa la
// versión «legacy» para que funcione también en iPhone con iOS algo antiguo.
import './pdfCompat.js';

const VERSION = '6.4.299';
const BASE = new URL('../vendor/pdfjs-' + VERSION + '/', import.meta.url);

let lib = null;

/** El módulo de pdf.js, ya configurado (con su proceso aparte para leer). */
export async function loadPdfjs() {
  if (!lib) {
    const mod = await import(new URL('pdf.min.mjs', BASE).href);
    // El proceso aparte carga primero la compatibilidad (ver pdfWorker.mjs)
    mod.GlobalWorkerOptions.workerSrc = new URL('./pdfWorker.mjs', import.meta.url).href;
    lib = mod;
  }
  return lib;
}

/**
 * Abre un PDF elegido por el usuario. Opciones seguras: sin evaluar código,
 * sin formularios XFA ni scripts del PDF. `wasmUrl`: descodificadores de imágenes
 * escaneadas (JBIG2, JPEG 2000) para que los tickets escaneados no salgan en blanco.
 */
export async function openPdf(file) {
  const pdfjs = await loadPdfjs();
  return pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    wasmUrl: new URL('wasm/', BASE).href,
    isEvalSupported: false,
    enableXfa: false,
    enableScripting: false,
  }).promise;
}

/** Primera página de un PDF dibujada en un lienzo de `width` píxeles de ancho. */
export async function firstPageCanvas(file, width) {
  const pdf = await openPdf(file);
  try {
    const page = await pdf.getPage(1);
    const v0 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / v0.width });
    const c = document.createElement('canvas');
    c.width = Math.round(viewport.width);
    c.height = Math.round(viewport.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport }).promise;
    return c;
  } finally {
    pdf.loadingTask.destroy();
  }
}

/**
 * Texto que lleva dentro el PDF (las facturas digitales lo traen; los escaneados no), por líneas
 * y en orden de lectura. Más exacto que leer una foto de la página. Primeras `maxPages` páginas.
 */
export async function pdfText(file, maxPages = 2) {
  const pdf = await openPdf(file);
  try {
    const out = [];
    for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const rows = [];
      for (const it of items) {
        const str = String(it.str || '').trim();
        if (!str) continue;
        const x = it.transform[4];
        const y = it.transform[5];
        let row = rows.find((r) => Math.abs(r.y - y) <= 3);
        if (!row) { row = { y, parts: [] }; rows.push(row); }
        row.parts.push({ x, str });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) out.push(r.parts.sort((a, b) => a.x - b.x).map((q) => q.str).join('  '));
    }
    return out.join('\n');
  } finally {
    pdf.loadingTask.destroy();
  }
}
