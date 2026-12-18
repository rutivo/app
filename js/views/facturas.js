// Pantalla "Facturas": datos del emisor, logo, emisión de facturas, PDF y copia de seguridad.
import { goView } from '../nav.js';
import { myCar } from '../garaje.js';
import { $, $$, confirmTapTimed, disarm, downloadBlob, loadScript, onClick, saveFile, toast } from '../dom.js';
import { COLORS, ICON_NAMES, ICONS, accentColor, iconSvg, logoSvg } from '../logo.js';
import { cloudEnabled, problemText, syncNow, syncProblems } from '../cloud.js';
import { clientProblems, duplicateNumbers, fingerprint, isoWithZone, issuerProblems, lastHash, nextRectNumber, recordString } from '../facturaLegal.js';
import { baseOf, invoiceTotals, nextInvoiceNumber } from '../money.js';
import { S, exportBackup, exportBackupFull, importBackup, markBackupDone, save } from '../store.js';
import { backupPasswordProblem, decryptBackup, encryptBackup, isEncryptedBackup } from '../cifrado.js';
import { csvCell, esc, eur, fd, r2, slug, today, uid } from '../utils.js';
import { isEn } from '../i18n.js';

/** Factura bilingüe con la app en inglés: «Factura / Invoice» (en España debe poder leerse en castellano). */
const bi = (es, en) => (isEn() ? es + ' / ' + en : es);

const HTML2CANVAS = 'vendor/html2canvas-1.4.1.min.js';
const JSPDF = 'vendor/jspdf-4.2.1.umd.min.js';
const A4_PX = 794; // ancho de A4 a 96 ppp

let rerenderAll = () => {};
let currentInvoice = null;

const lastIssued = () => (S.cfg.ult === undefined ? 0 : S.cfg.ult);

// ---------- marca (cabecera de la app) ----------

const RUTIVO_HEAD = '<div class="rv-head"><span class="rv-tile" aria-hidden="true"><svg viewBox="0 0 100 82"><defs><linearGradient id="rvR" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#bfe6ff"/><stop offset="1" stop-color="#5fb0ff"/></linearGradient></defs>' +
  '<path transform="skewX(-10) translate(12 0)" d="M16 6 H62 Q87 6 87 28 Q87 44 71 49.5 L90 74 H66 L50.5 52 H37 L32 74 H8 Z M41 21 L38 37 H60 Q68.5 37 68.5 28.5 Q68.5 21 60 21 Z" fill="url(#rvR)" fill-rule="evenodd"/>' +
  '<path d="M4 70 L96 46" stroke="#22e3d3" stroke-width="3" stroke-linecap="round"/></svg></span>' +
  '<span class="rv-wm"><b>Rutivo</b><small>Tu trabajo, en control</small></span></div>';

export function renderBrand() {
  // Marca Rutivo arriba. El logo del cliente (nombre y licencia) sigue debajo; si eligió coche en
  // Rutivo Garage, va dentro de la foto del coche (views/caja.js) y aquí solo queda la marca.
  $('#brand').innerHTML = RUTIVO_HEAD + (myCar() ? '' : '<div class="rv-user">' + logoSvg(190, 'var(--ink)') + '</div>');
  $('#lpv').innerHTML = logoSvg(220, 'var(--ink)');
  const color = accentColor();
  document.documentElement.style.setProperty('--acc', color);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = document.documentElement.dataset.fx === 'neon' ? '#030817' : color; // tema Futurista: barra del móvil oscura

  $('#wl').innerHTML = S.cfg.nom
    ? ''
    : '<div class="card"><b>Bienvenido a Rutivo</b>' +
      '<div class="mut" style="margin:6px 0">Empieza eligiendo tu icono y escribiendo tus datos de facturación.</div>' +
      '<button id="gofa" style="margin-top:6px">Poner mis datos</button></div>';
}

// ---------- editor de logo ----------

function renderLogoEditor() {
  const color = accentColor();
  const icon = S.cfg.ico || 'taxi';
  const type = S.cfg.lt || 'icono';
  $('#lt').value = type;
  $('#lf').value = S.cfg.lf || 'circulo';
  $('#ln').value = S.cfg.ln || '';
  $('#lsub').value = S.cfg.ls || '';
  $('#l3').value = S.cfg.l3 || '';
  $('#icobox').style.display = type === 'icono' ? 'block' : 'none';
  $('#imgbox').style.display = type === 'imagen' ? 'block' : 'none';
  $('#lpv').innerHTML = logoSvg(220, 'var(--ink)');

  $('#icg').innerHTML = Object.keys(ICONS)
    .map(
      (k) =>
        '<button type="button" data-ic="' + k + '" aria-label="' + ICON_NAMES[k] + '"' + (icon === k ? ' class="on"' : '') + '>' +
        '<svg viewBox="0 0 90 90" width="100%"><circle cx="45" cy="45" r="40" fill="' + color + '"/>' + iconSvg(k, color) + '</svg></button>',
    )
    .join('');
  $('#cog').innerHTML = Object.keys(COLORS)
    .map(
      (k) =>
        '<button type="button" data-co="' + k + '" aria-label="' + k + '" style="background:' + COLORS[k] + '"' +
        ((S.cfg.col || 'azul') === k ? ' class="on"' : '') + '></button>',
    )
    .join('');
}

/** Reduce el logo subido a 256 px; PNG si cabe, si no JPEG. */
const shrinkLogo = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const k = Math.min(1, 256 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        let url = c.toDataURL('image/png');
        if (url.length > 180000) url = c.toDataURL('image/jpeg', 0.8);
        resolve(url);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

// ---------- datos del emisor ----------

const ISSUER_FIELDS = {
  // id del campo → clave en cfg
  en: 'nom', enif: 'nif', ed: 'dir', ecp: 'cp', eloc: 'loc', eib: 'iban',
  lic: 'lic', echof: 'chof', epunto: 'punto', ln: 'ln', lsub: 'ls', l3: 'l3', egest: 'gestor', ivamot: 'ivaMot',
};

function renderIssuer() {
  for (const [id, key] of Object.entries(ISSUER_FIELDS)) {
    if (!['ln', 'lsub', 'l3'].includes(id)) $('#' + id).value = S.cfg[key] || '';
  }
  $('#iva').value = S.cfg.iva;
  $('#ivamotbox').style.display = S.cfg.iva > 0 ? 'none' : 'block';
  $('#eul').value = lastIssued();
  renderLogoEditor();
}

function readIssuer() {
  const cfg = { ...S.cfg };
  for (const [id, key] of Object.entries(ISSUER_FIELDS)) cfg[key] = $('#' + id).value;
  cfg.iva = +$('#iva').value || 0;
  cfg.nif = String(cfg.nif || '').toUpperCase().replace(/[\s.-]/g, '');
  $('#ivamotbox').style.display = cfg.iva > 0 ? 'none' : 'block';
  S.cfg = cfg;
  save();
  renderBrand();
}

// ---------- emisión ----------

function renderPending() {
  const client = $('#fc').value;
  const list = S.srv.filter((s) => !s.fid && s.cl === client);
  const known = S.cli[client] || {};
  $('#cnif').value = known.nif || '';
  $('#cdir').value = known.dir || '';
  $('#cpart').checked = !!known.part;
  $('#cnifbox').style.display = known.part ? 'none' : 'block';
  $('#mkerr').textContent = '';
  $('#cd').style.display = client ? 'block' : 'none';
  $('#mk').style.display = client ? 'block' : 'none';
  $('#pk').innerHTML = list.length
    ? list
        .map(
          (s) =>
            '<label class="chk"><input type="checkbox" class="pick" value="' + esc(s.id) + '" checked><span>' +
            fd(s.f) + ' · ' + esc(s.o) + ' a ' + esc(s.d) +
            '<small class="mut">' + eur(s.i) + (s.n ? ' · ' + esc(s.n) : '') + '</small></span></label>',
        )
        .join('')
    : '<span class="mut">Cuando registres servicios en Transfer, aparecerán aquí.</span>';
}

/** «Crear facturas» es un extra: activado si lo eliges o si ya tienes facturas. */
export const invoicesOn = () => (S.cfg.facOn == null ? S.fac.length > 0 : !!S.cfg.facOn);

const LEGAL_NOTE = 'Rutivo te prepara la factura con tus datos. Revísala antes de enviarla: su contenido es responsabilidad de quien la emite.';

function renderInvoices() {
  const on = invoicesOn();
  $('#faoff').hidden = on;
  $$('.fa-x').forEach((el) => { el.hidden = !on; });
  if (!on) return;
  $('#falegal').textContent = LEGAL_NOTE;
  const clients = [...new Set(S.srv.filter((s) => !s.fid).map((s) => s.cl))];
  const select = $('#fc');
  const current = select.value;
  select.innerHTML = clients.length
    ? clients.map((x) => '<option>' + esc(x) + '</option>').join('')
    : '<option value="">Sin servicios pendientes</option>';
  if (clients.includes(current)) select.value = current;
  renderPending();

  // Avisos de sincronización de facturas (nunca se pierden: siguen en el móvil)
  const facIssues = syncProblems().filter((p) => p.kind === 'invoice-too-big' || String(p.key).startsWith('fac-'));
  const box = $('#facsync');
  if (box) {
    box.hidden = !facIssues.length;
    box.innerHTML = facIssues.length
      ? '<b>Facturas sin sincronizar con tu cuenta</b>' + facIssues.map((p) => '<div class="mt8">' + esc(problemText(p)) + '</div>').join('') +
        '<div class="mut mt8">No se ha borrado nada: siguen en este móvil y en la copia de seguridad. Haz una copia (Cuenta → Copia de seguridad) por si acaso.</div>'
      : '';
  }
  // Números repetidos (dos móviles sin conexión a la vez): se dice claramente cómo arreglarlo
  const dups = duplicateNumbers(S.fac);
  const dupIds = new Set(dups.flatMap((d) => d.ids));
  const dupBox = $('#facdup');
  if (dupBox) {
    dupBox.hidden = !dups.length;
    dupBox.innerHTML = dups.length
      ? '<b>⚠️ Hay facturas con el número repetido</b>' + dups.map((d) => '<div class="mt8">Nº ' + esc(d.num) + ': ' + d.ids.length + ' facturas (se hicieron a la vez en dos móviles sin conexión).</div>').join('') +
        '<div class="mut mt8">Abre la más reciente, toca «Anular» y vuelve a emitirla: tendrá un número nuevo. Las facturas no se pueden borrar ni cambiar de número.</div>'
      : '';
  }
  const unsynced = (f) => facIssues.some((p) => (p.num && p.num === f.num && p.fecha === f.fecha) || (!p.num && String(p.key).startsWith('fac-' + String(f.fecha).slice(0, 4))));
  $('#lfac').innerHTML = S.fac.length
    ? [...S.fac]
        .reverse()
        .map((f) => {
          const rect = f.tipo && f.tipo !== 'F1';
          const tag = f.anulada ? ' <span class="tag pend">Anulada (' + esc(f.anulada) + ')</span>' : rect ? ' <span class="tag">Rectificativa de ' + esc(f.rect.num) + '</span>' : '';
          const dupTag = dupIds.has(f.id) && !f.anulada ? ' <span class="tag pend">⚠️ Número repetido</span>' : '';
          // Las facturas emitidas no se borran (numeración correlativa): se anulan con una rectificativa
          return '<div class="it" data-of="' + esc(f.id) + '"><div><b>' + esc(f.num) + '</b>' + tag + dupTag + (unsynced(f) ? ' <span class="tag pend">⚠️ Sin sincronizar</span>' : '') + '<small>' + esc(f.cl.nom) + ' · ' + fd(f.fecha) + '</small></div>' +
            '<div><b>' + eur(invoiceTotals(f).t) + '</b></div></div>';
        })
        .join('')
    : '<span class="mut">Todavía no has emitido facturas.</span>';
}

/** Datos del emisor que se copian en cada factura (y ya no cambian). */
const issuerSnapshot = (c) => ({ nom: c.nom || '', nif: c.nif || '', dir: c.dir || '', cp: c.cp || '', loc: c.loc || '', lic: c.lic || '', iban: c.iban || '', ivaMot: c.iva > 0 ? '' : c.ivaMot || '' });

/** Añade la factura a la cadena con su huella (registro inalterable). */
async function seal(invoice) {
  invoice.gen = isoWithZone();
  invoice.prev = lastHash(S.fac);
  invoice.huella = await fingerprint(recordString(invoice, invoiceTotals(invoice), invoice.prev, invoice.gen));
}

let creating = false;
async function createInvoice() {
  if (creating) return;
  const ids = $$('.pick:checked').map((x) => x.value);
  const err = (t) => { $('#mkerr').textContent = t; };
  if (!ids.length) return err('Marca al menos un servicio para facturar.');
  const client = $('#fc').value;
  const part = $('#cpart').checked;
  const nif = part ? '' : $('#cnif').value.toUpperCase().replace(/[\s.-]/g, '');
  const dir = $('#cdir').value.trim();
  const cl = { nom: client, nif, dir, part };
  // Si falta algo, se avisa una vez; tocando otra vez se crea igualmente
  const missing = [...issuerProblems(S.cfg), ...clientProblems(cl)];
  if (missing.length && !confirmTapTimed($('#mk'), 'Crear igualmente', null, 8000)) {
    return err('Ojo, falta: ' + missing.join(', ') + '. Puedes completarlo o tocar «Crear igualmente».');
  }
  err('');
  S.cli[client] = { nif, dir, part };
  creating = true;
  try {
    // Con cuenta: antes de dar número, se trae lo último de la nube (otro móvil puede
    // haber emitido una factura). Sin conexión se crea igual y, si se repitiera, se avisa.
    if (cloudEnabled()) {
      err('Comprobando el último número en tu cuenta…');
      const ok = await Promise.race([syncNow(), new Promise((r) => setTimeout(() => r(false), 8000))]);
      err(ok ? '' : 'Sin conexión: se usa el último número de este móvil. Si otro móvil emitió a la vez, te avisaré.');
    }
    const invoice = {
      id: uid(),
      tipo: 'F1',
      num: nextInvoiceNumber(lastIssued(), S.fac.filter((f) => !f.tipo || f.tipo === 'F1')),
      fecha: today(),
      iva: S.cfg.iva,
      em: issuerSnapshot(S.cfg),
      cl,
      items: S.srv.filter((s) => ids.includes(s.id)).map((s) => ({ f: s.f, h: s.h, o: s.o, d: s.d, i: s.i, p: s.p, n: s.n })),
    };
    await seal(invoice);
    S.srv.forEach((s) => {
      if (ids.includes(s.id)) s.fid = invoice.id;
    });
    S.fac.push(invoice);
    save();
    rerenderAll();
    showInvoice(invoice);
  } finally {
    creating = false;
  }
}

/** Anular = emitir una factura rectificativa con los importes en negativo (la original no se borra). */
let annulling = false;
async function annulInvoice(button) {
  if (annulling) return; // nunca dos rectificativas por la misma factura
  if (!confirmTapTimed(button, '¿Anular?', 'Toca otra vez: se creará una factura rectificativa que la anula.', 8000)) return;
  const f = S.fac.find((x) => x.id === button.dataset.af);
  if (!f || f.anulada) return;
  annulling = true;
  try {
    await annulNow(f);
  } finally {
    annulling = false;
  }
}

async function annulNow(f) {
  const rect = {
    id: uid(),
    tipo: 'R4',
    num: nextRectNumber(S.fac),
    fecha: today(),
    iva: f.iva,
    em: f.em && f.em.nif ? f.em : issuerSnapshot(S.cfg),
    cl: f.cl,
    rect: { num: f.num, fecha: f.fecha, motivo: 'Anulación total de la factura ' + f.num },
    items: f.items.map((x) => ({ ...x, i: -x.i })),
  };
  await seal(rect);
  f.anulada = rect.num;
  S.srv.forEach((s) => {
    if (s.fid === f.id) delete s.fid;
  });
  S.fac.push(rect);
  save();
  rerenderAll();
  $('#invwrap').classList.remove('on');
  toast('Factura ' + f.num + ' anulada con la rectificativa ' + rect.num + '. Sus servicios vuelven a «Sin facturar».');
  showInvoice(rect);
}

/** Registro de facturas (para tu gestor o si Hacienda lo pide). */
function exportRegister() {
  const rows = S.fac.map((f) => {
    const t = invoiceTotals(f);
    return { numero: f.num, tipo: f.tipo || 'F1', fecha: f.fecha, cliente: f.cl.nom, nifCliente: f.cl.nif || '', base: t.b, iva: f.iva, cuota: t.v, total: t.t,
      anuladaPor: f.anulada || '', rectificaA: f.rect ? f.rect.num : '', generada: f.gen || '', huellaAnterior: f.prev || '', huella: f.huella || '' };
  });
  const head = Object.keys(rows[0] || { numero: '' });
  const csv = [head.join(';'), ...rows.map((r) => head.map((k) => csvCell(r[k])).join(';'))].join('\r\n');
  downloadBlob(new Blob(['﻿' + csv], { type: 'text/csv' }), 'Registro-facturas-' + today() + '.csv');
}


// ---------- hoja de factura ----------

const formatIban = (iban) => iban.replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim();

function fitSheet() {
  $('#sheet').style.zoom = Math.min(1, (innerWidth - 24) / A4_PX);
}

function showInvoice(f) {
  currentInvoice = f;
  const totals = invoiceTotals(f);
  const iva = f.iva;
  // Una factura emitida no cambia: se usan los datos guardados al emitirla
  // (los actuales solo rellenan lo que faltara en facturas antiguas).
  const em = { ...issuerSnapshot(S.cfg), ...Object.fromEntries(Object.entries(f.em || {}).filter(([, v]) => v !== '' && v != null)) };
  const cl = { ...(S.cli[f.cl.nom] || {}), ...Object.fromEntries(Object.entries(f.cl).filter(([, v]) => v !== '' && v != null)) };
  const rect = f.tipo && f.tipo !== 'F1';
  const lic = em.lic || '';
  const place = [em.cp ? 'CP ' + em.cp : '', em.loc].filter(Boolean).join(' · ');

  const rows = f.items
    .map((item) => {
      const base = baseOf(item.i, iva);
      return (
        '<tr><td>' + fd(item.f) + '</td>' +
        '<td><b>' + bi('Servicio Transfer', 'Transfer service') + (lic ? ' ' + esc(lic) : '') + ' – ' + esc(item.d) + '</b><br>' +
        '<small>' + bi('Recogida en', 'Pickup at') + ' ' + esc(item.o) + (item.h ? ', ' + esc(item.h) + ' h' : '') + (item.n ? ' · ' + esc(item.n) : '') + '</small></td>' +
        '<td class="r">' + eur(base) + '</td><td class="r">' + eur(r2(item.i - base)) + '</td><td class="r">' + eur(item.i) + '</td></tr>'
      );
    })
    .join('');

  $('#sheet').innerHTML =
    '<div class="hd">' + logoSvg(170, '#14202b') +
    '<div class="em"><div><b>' + esc(em.nom) + '</b></div>' +
    '<div><small>' + bi('NIF', 'Tax ID') + '</small> ' + esc(em.nif) + (lic ? ' · <small>' + bi('Licencia', 'Licence') + '</small> <span class="nw">' + esc(lic) + '</span>' : '') + '</div>' +
    (em.dir ? '<div>' + esc(em.dir) + '</div>' : '') +
    (place ? '<div>' + esc(place) + '</div>' : '') +
    '</div></div>' +
    '<h3>' + (rect ? bi('Factura rectificativa', 'Corrective invoice') : bi('Factura', 'Invoice')) + (f.anulada ? ' <span class="anulada">' + bi('ANULADA por', 'CANCELLED by') + ' ' + esc(f.anulada) + '</span>' : '') + '</h3>' +
    '<div class="meta">' +
    '<div class="box"><small>' + bi('Cliente', 'Client') + '</small><b>' + esc(cl.nom) + '</b>' + (cl.nif ? '<br>' + bi('NIF', 'Tax ID') + ': ' + esc(cl.nif) : '') + (cl.dir ? '<br>' + esc(cl.dir) : '') + '</div>' +
    '<div class="box"><small>' + bi('Datos de la factura', 'Invoice details') + '</small>' + bi('Número', 'No.') + ': <b>' + esc(f.num) + '</b><br>' + bi('Fecha de expedición', 'Issue date') + ': ' + fd(f.fecha) +
    (rect ? '<br>' + bi('Rectifica a la factura', 'Corrects invoice') + ' <b>' + esc(f.rect.num) + '</b> ' + bi('de', 'of') + ' ' + fd(f.rect.fecha) + '<br>' + bi('Motivo', 'Reason') + ': ' + esc(f.rect.motivo) : '') + '</div>' +
    '</div>' +
    '<table><tr><th>' + bi('Fecha', 'Date') + '</th><th>' + bi('Concepto', 'Description') + '</th><th class="r">Base</th><th class="r">' + bi('IVA', 'VAT') + ' ' + esc(iva) + '%</th><th class="r">Total</th></tr>' + rows + '</table>' +
    '<div class="tot">' +
    '<div><span>' + bi('Base imponible', 'Tax base') + '</span><span>' + eur(totals.b) + '</span></div>' +
    '<div><span>' + bi('IVA', 'VAT') + ' (' + esc(iva) + '%)</span><span>' + eur(totals.v) + '</span></div>' +
    '<div class="g"><span>' + bi('Total factura', 'Invoice total') + '</span><span>' + eur(totals.t) + '</span></div></div>' +
    (!(iva > 0) && em.ivaMot ? '<div class="legal-mention">' + esc(em.ivaMot) + '</div>' : '') +

    '<div class="ft"><div><div>' + esc(em.nom) + (lic ? ' · ' + bi('Licencia', 'Licence') + ' ' + esc(lic) : '') + (em.loc ? ' · ' + esc(em.loc) : '') + '</div>' +
    (em.iban ? '<div>' + bi('Número de cuenta (IBAN)', 'Bank account (IBAN)') + ': <b class="nw">' + esc(formatIban(em.iban)) + '</b></div>' : '') +
    '</div><span>' + bi('Factura', 'Invoice') + ' ' + esc(f.num) + '</span></div>';

  $('#invanul').hidden = !!(rect || f.anulada);
  $('#invanul').dataset.af = f.id;
  $('#invwrap').classList.add('on');
  fitSheet();
}

/** Renderiza la hoja de factura a PDF A4 (carga las librerías al usarlo). */
async function invoicePdf() {
  await loadScript(HTML2CANVAS);
  await loadScript(JSPDF);
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + A4_PX + 'px;background:#fff';
  const sheet = $('#sheet').cloneNode(true);
  sheet.removeAttribute('id');
  Object.assign(sheet.style, { zoom: '1', boxShadow: 'none', margin: '0', width: A4_PX + 'px', minHeight: '1123px' });
  box.appendChild(sheet);
  document.body.appendChild(box);
  try {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const canvas = await window.html2canvas(sheet, { scale: 2, backgroundColor: '#ffffff', useCORS: true, width: A4_PX, windowWidth: A4_PX });
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pageW = 210;
    const pageH = 297;
    const imgH = (canvas.height * pageW) / canvas.width;
    const img = canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(img, 'JPEG', 0, 0, pageW, imgH);
    for (let y = pageH; imgH - y > 2; y += pageH) {
      pdf.addPage();
      pdf.addImage(img, 'JPEG', 0, -y, pageW, imgH);
    }
    return pdf.output('blob');
  } finally {
    box.remove();
  }
}

async function exportPdf() {
  const button = $('#pr');
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparando PDF…';
  try {
    const blob = await invoicePdf();
    const f = currentInvoice;
    const filename = 'Factura-' + (f ? f.num : '') + (f && f.cl && f.cl.nom ? '-' + slug(f.cl.nom) : '') + '.pdf';
    const result = await saveFile(blob, filename, 'application/pdf');
    if (result === 'saved') toast('PDF listo ✓');
    if (result === 'unavailable') downloadBlob(blob, filename);
  } catch {
    toast('No se pudo crear el PDF. Revisa la conexión e inténtalo otra vez.');
  }
  button.disabled = false;
  button.textContent = label;
}

// ---------- copia de seguridad ----------

async function copyBackup() {
  const text = exportBackup();
  $('#bk').value = text;
  $('#bk').select();
  markBackupDone();
  try {
    await navigator.clipboard.writeText(text);
    toast('Copia hecha. Pégala donde quieras restaurarla.');
  } catch {
    toast('Mantén pulsado el texto de la caja, elige Copiar y pégalo en el otro sitio.');
  }
}

const isValidBackup = (text) => {
  try {
    const d = JSON.parse(text.trim());
    return !!(d && d.mov && d.srv && d.cfg);
  } catch {
    return false;
  }
};

async function applyBackup(text) {
  const ok = await importBackup(text);
  rerenderAll();
  toast(ok ? 'Datos restaurados.' : 'Se restauraron, pero no se pudieron guardar en este dispositivo.');
}

function restoreBackup() {
  const text = $('#bk').value;
  if (!isValidBackup(text)) {
    toast('La copia no es válida. Pégala completa en la caja.');
    return;
  }
  if (!confirmTapTimed($('#bkr'), 'Toca otra vez para confirmar', 'Esto sustituye los datos de este dispositivo.')) return;
  applyBackup(text);
}

/** Guarda la copia como archivo .json (compartir en el móvil o descarga). */
export async function saveBackupFile() {
  const blob = new Blob([await exportBackupFull()], { type: 'application/json' }); // con las fotos de los tickets
  const filename = 'rutivo-copia-' + today() + '.json';
  const result = await saveFile(blob, filename, 'application/json');
  if (result === 'cancelled') return;
  if (result === 'unavailable') downloadBlob(blob, filename);
  markBackupDone();
  rerenderAll();
  toast('Copia guardada ✓ Guárdala en un sitio seguro.');
}

/** Copia cifrada con contraseña (AES-256-GCM): igual que la de archivo, pero solo se abre con la contraseña. */
async function saveEncryptedBackup() {
  const pw = $('#bkpw1').value;
  const err = (t) => ($('#bkcerr').textContent = t);
  const bad = backupPasswordProblem(pw);
  if (bad) return err(bad);
  if (pw !== $('#bkpw2').value) return err('Las dos contraseñas no coinciden.');
  err('');
  const go = $('#bkcgo');
  go.disabled = true;
  try {
    const blob = new Blob([await encryptBackup(await exportBackupFull(), pw)], { type: 'application/json' });
    const filename = 'rutivo-copia-cifrada-' + today() + '.json';
    const result = await saveFile(blob, filename, 'application/json');
    if (result === 'cancelled') return;
    if (result === 'unavailable') downloadBlob(blob, filename);
    $('#bkpw1').value = ''; $('#bkpw2').value = '';
    markBackupDone();
    rerenderAll();
    toast('Copia cifrada guardada ✓ Sin la contraseña no se puede abrir: no la olvides.');
  } catch {
    err('No se pudo cifrar la copia en este navegador.');
  } finally {
    go.disabled = false;
  }
}

let pendingEncrypted = null; // archivo cifrado elegido, a la espera de la contraseña
function askBackupPassword(text) {
  pendingEncrypted = text;
  const box = $('#bkdec');
  box.hidden = false;
  $('#bkderr').textContent = '';
  $('#bkdpw').value = '';
  box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setTimeout(() => $('#bkdpw').focus(), 300);
}
async function decryptAndRestore() {
  const err = (t) => ($('#bkderr').textContent = t);
  if (!pendingEncrypted) return;
  let plain;
  const go = $('#bkdgo');
  go.disabled = true;
  try {
    plain = await decryptBackup(pendingEncrypted, $('#bkdpw').value);
  } catch {
    go.disabled = false;
    return err('Contraseña incorrecta (o el archivo está dañado). No se ha cambiado nada.');
  }
  go.disabled = false;
  if (!isValidBackup(plain)) return err('El archivo se abrió, pero no es una copia de Rutivo.');
  if (!confirmTapTimed(go, 'Toca otra vez para restaurar (sustituye tus datos)', 'Esto sustituye los datos actuales por los de la copia.', 10000)) return;
  pendingEncrypted = null;
  $('#bkdpw').value = '';
  $('#bkdec').hidden = true;
  applyBackup(plain);
}

let pendingRestore = null; // texto del archivo elegido, a la espera de confirmar

function restoreFromFile() {
  const button = $('#bko');
  if (pendingRestore && button.dataset.arm === '1') {
    disarm(button);
    const text = pendingRestore;
    pendingRestore = null;
    applyBackup(text);
    return;
  }
  $('#bkfile').click();
}

async function fileChosen() {
  const file = $('#bkfile').files[0];
  $('#bkfile').value = '';
  if (!file) return;
  const text = await file.text();
  if (isEncryptedBackup(text)) return askBackupPassword(text);
  if (!isValidBackup(text)) {
    toast('Ese archivo no es una copia de Rutivo.');
    return;
  }
  pendingRestore = text;
  confirmTapTimed($('#bko'), 'Toca otra vez para restaurar (sustituye tus datos)', 'Esto sustituye los datos actuales por los de la copia.', 10000);
  setTimeout(() => (pendingRestore = null), 10000);
}

// ---------- arranque ----------

export function renderFacturas() {
  renderIssuer();
  renderInvoices();
}

export function initFacturas(rerender) {
  rerenderAll = rerender;

  for (const id of [...Object.keys(ISSUER_FIELDS), 'iva']) $('#' + id).oninput = readIssuer;
  $('#eul').oninput = () => {
    S.cfg.ult = +$('#eul').value || 0;
    save();
  };

  $('#lt').onchange = () => {
    S.cfg.lt = $('#lt').value;
    save();
    renderBrand();
    renderLogoEditor();
  };
  $('#lf').onchange = () => {
    S.cfg.lf = $('#lf').value;
    save();
    renderBrand();
  };
  $('#lim').onchange = async () => {
    const file = $('#lim').files[0];
    if (!file) return;
    try {
      S.cfg.limg = await shrinkLogo(file);
      S.cfg.lt = 'imagen';
      save();
      renderBrand();
      renderLogoEditor();
      toast('Imagen guardada ✓');
    } catch {
      toast('No se pudo leer la imagen.');
    }
    $('#lim').value = '';
  };
  $('#lreset').onclick = () => {
    if (!confirmTapTimed($('#lreset'), 'Toca otra vez para volver al logo por defecto')) return;
    for (const k of ['lt', 'ico', 'col', 'lf', 'ln', 'ls', 'l3', 'limg']) delete S.cfg[k];
    save();
    renderBrand();
    renderLogoEditor();
    toast('Logo por defecto restablecido ✓');
  };
  $('#limx').onclick = () => {
    delete S.cfg.limg;
    save();
    renderBrand();
    toast('Imagen quitada.');
  };
  onClick('[data-ic],[data-co]', (el) => {
    if (el.dataset.ic) S.cfg.ico = el.dataset.ic;
    if (el.dataset.co) S.cfg.col = el.dataset.co;
    save();
    renderBrand();
    renderLogoEditor();
  });
  onClick('#gofa', () => {
    goView('fa');
    $('#emisor').open = true;
  });

  $('#fc').onchange = renderPending;
  $('#mk').onclick = createInvoice;
  onClick('[data-af]', annulInvoice);
  $('#faon').onclick = () => { S.cfg.facOn = 1; save(); rerenderAll(); };
  window.addEventListener('rutivo:sync', () => renderInvoices());
  $('#fanoff').onclick = () => { S.cfg.facOn = 0; save(); rerenderAll(); toast('«Crear facturas» oculto. Tus facturas siguen guardadas.'); };
  $('#faexp').onclick = exportRegister;
  $('#cpart').onchange = () => { $('#cnifbox').style.display = $('#cpart').checked ? 'none' : 'block'; };
  onClick('[data-of]', (el, e) => {
    if (e.target.closest('[data-af]')) return; // los botones no abren la factura
    const f = S.fac.find((x) => x.id === el.dataset.of);
    if (f) showInvoice(f);
  });
  $('#cl').onclick = () => $('#invwrap').classList.remove('on');
  $('#pr').onclick = exportPdf;
  addEventListener('resize', fitSheet);

  $('#bkc').onclick = copyBackup;
  $('#bkr').onclick = restoreBackup;
  $('#bkf').onclick = saveBackupFile;
  $('#bko').onclick = restoreFromFile;
  $('#bkfile').onchange = fileChosen;
  $('#bkcgo').onclick = saveEncryptedBackup;
  $('#bkdgo').onclick = decryptAndRestore;
  $('#bkdno').onclick = () => { pendingEncrypted = null; $('#bkdpw').value = ''; $('#bkdec').hidden = true; };
}
