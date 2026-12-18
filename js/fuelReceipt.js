// Lectura del texto de un ticket de gasolina (salida del OCR). Función pura.

const BRANDS = ['REPSOL', 'CEPSA', 'MOEVE', 'BP', 'SHELL', 'GALP', 'PETRONOR', 'PLENOIL', 'BALLENOIL', 'CARREFOUR', 'ALCAMPO',
  'ESSO', 'AVIA', 'DISA', 'PETROPRIX', 'GASEXPRESS', 'EROSKI', 'Q8', 'CAMPSA', 'MEROIL', 'TAMOIL', 'PLENERGY', 'PETROMIRALLES',
  'ESCLATOIL', 'BONAREA', 'VALCARCE', 'LECLERC', 'MAKRO', 'COSTCO', 'ZOLOIL', 'AGLA', 'ENI', 'GASOLINERAS LOW COST', 'IBERDROLA',
  'ENDESA', 'TESLA', 'ZUNDER', 'IONITY', 'WENEA', 'ELECTROMAPS', 'SIMON', 'GUEROIL'];
// Líneas que no son el nombre de la gasolinera
const NOT_NAME = /FACTURA|TICKET|SIMPLIFICADA|FECHA|HORA|CIF|NIF|N\.?I\.?F|TEL[EÉ]?F|TLF|C\/|CALLE|AVDA|AVENIDA|CTRA|CARRETERA|POL[IÍ]GONO|C\.?P\.?\s|WWW|HTTP|@|GRACIAS|BIENVENIDO|SURTIDOR|OPERACI[OÓ]N|TERMINAL|COPIA|NOMBRE|CLIENTE|RAZ[OÓ]N SOCIAL|DESTINATARIO|TITULAR|D\.?N\.?I|N\.?I\.?E|DOMICILIO|DIRECCI[OÓ]N|POBLACI[OÓ]N|PROVINCIA|MATR[IÍ]CULA|VEH[IÍ]CULO|CONDUCTOR|TARJETA|N[ºª°]|NUM\.|PAGINA|P[AÁ]GINA|TOTAL|IMPORTE|GAS[OÓ]LEO|GASOIL|DI[EÉ]SEL|SIN PLOMO|^GASOLINERA\s*$|^ESTACI[OÓ]N DE SERVICIO\s*$/;

/** "1.234,56" / "45,30" / "45.30" → número. */
function num(str) {
  let s = str.replace(/\s/g, '');
  if (/,\d{1,3}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

const NUMBER = '(\\d{1,4}(?:[.\\s]\\d{3})*[.,]\\d{2})';
// Litros y precio por litro: casi siempre con 3 decimales («32,456 L», «1,459 €/L»)
const QTY = '(\\d{1,3}[.,]\\d{2,3})(?!\\d)';
const title = (t) => t.toLowerCase().replace(/(^|[\s.\-/])([a-záéíóúñ])/g, (m, a, b) => a + b.toUpperCase());

export function parseFuelReceipt(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const up = lines.map((l) => l.toUpperCase());

  // Importe: línea de total; si no, el mayor importe con €.
  let amount = null;
  for (const l of up) {
    if (/SUBTOTAL|BASE|IVA|I\.V\.A|CAMBIO|ENTREGAD/.test(l)) continue;
    const m = l.match(new RegExp('(?:TOTAL|IMPORTE|A PAGAR|PAGADO)\\D{0,15}' + NUMBER));
    if (m) { amount = num(m[1]); break; }
  }
  if (amount === null) {
    const all = [...String(text).matchAll(new RegExp(NUMBER + '\\s*(?:€|EUR)', 'gi'))].map((m) => num(m[1])).filter(Boolean);
    if (all.length) amount = Math.max(...all);
  }

  // Litros
  let liters = null;
  const okL = (n) => n !== null && n >= 1 && n <= 200;
  for (const l of up) {
    if (/€\s*\/\s*L|EUR\s*\/\s*L|PRECIO|P\.\s*U|PVP/.test(l) && !/LITROS|VOLUMEN|CANTIDAD/.test(l)) continue; // línea del precio por litro
    const m = l.match(new RegExp(QTY + '\\s*(?:L\\b|LT\\b|LTS\\b|LTR\\b|LTRS\\b|LITROS|LITRES)')) ||
      l.match(new RegExp('(?:LITROS|LITRES|LTRS?\\b|LTS?\\b|VOLUMEN|CANTIDAD|CANT\\.)\\D{0,15}' + QTY));
    if (m && okL(num(m[1]))) { liters = num(m[1]); break; }
  }
  // Sin «L» escrita: importe ÷ precio por litro (el precio sale con 3 decimales, entre 0,90 y 3 €)
  if (liters === null && amount) {
    const price = [...up.join('\n').matchAll(/(?<![\d.,])([0-3][.,]\d{3,4})(?![\d])/g)].map((m) => num(m[1])).find((p) => p >= 0.9 && p <= 3);
    if (price) {
      const guess = amount / price;
      // si el ticket trae un número que cuadra con esa cuenta, se usa tal cual
      const nums = [...up.join('\n').matchAll(new RegExp(QTY, 'g'))].map((m) => num(m[1])).filter((n) => okL(n) && n !== price);
      // con IVA o sin él (en algunas facturas el precio por litro va sin IVA)
      const near = nums.find((n) => Math.abs(n - guess) <= 0.05) ?? nums.find((n) => Math.abs(n - guess / 1.21) <= 0.05);
      liters = near ?? (okL(guess) ? Math.round(guess * 100) / 100 : null);
    }
  }

  // Gasolinera
  const brandLine = up.find((l) => BRANDS.some((b) => new RegExp('\\b' + b + '\\b').test(l)));
  let station = brandLine ? title(BRANDS.find((b) => new RegExp('\\b' + b + '\\b').test(brandLine))) : '';
  if (!station) {
    // «E.S. Los Álamos», «Estación de servicio El Pinar»… o, si no, el nombre de la primera línea del ticket
    const es = lines.find((l) => /^\s*(E\.\s?S\.?|EE\.?\s?SS\.?|ESTACI[OÓ]N DE SERVICIO|[AÁ]REA DE SERVICIO|GASOLINERA)\s+\S/i.test(l));
    const cut = lines.findIndex((l) => /CLIENTE|NOMBRE|RAZ[OÓ]N SOCIAL|DESTINATARIO/i.test(l));
    const first = lines.slice(0, cut >= 0 ? Math.min(4, cut) : 4).find((l) => {
      const u = l.toUpperCase();
      return !NOT_NAME.test(u) && (u.match(/[A-ZÁÉÍÓÚÑ]/g) || []).length >= 4 && (u.match(/\d/g) || []).length <= 2;
    });
    const isCompany = (l) => l.length <= 60 && /[A-ZÁÉÍÓÚÑ]{3}/i.test(l) && /(,|\s)\s*(S\.?\s?L\.?(\s?U\.?)?|S\.?\s?A\.?(\s?U\.?)?|S\.?\s?COOP\.?)\s*$/i.test(l) && !NOT_NAME.test(l.toUpperCase());
    const company = lines.find(isCompany);
    const raw = (es || company || first || '').replace(/[^\wÁÉÍÓÚÑáéíóúñü .,&'\-]/g, ' ').replace(/\s+/g, ' ').trim();
    const name = title(raw.replace(/[\s,]+(S\.?\s?L\.?U?|S\.?\s?A\.?|S\.?\s?COOP\.?)\s*$/i, '')).replace(/ (De|Del|La|Las|Y) /g, (w) => w.toLowerCase());
    station = name.length >= 3 ? name.slice(0, 40) : '';
  }

  // Fecha
  let date = '';
  const dm = String(text).match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
  if (dm) {
    const y = dm[3].length === 2 ? '20' + dm[3] : dm[3];
    const mo = +dm[2];
    const d = +dm[1];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) date = y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  // Combustible: carga eléctrica (kWh), GLP/autogás, diésel (gasóleo, gasoil) o gasolina (sin plomo 95/98)
  const all = up.join(' ');
  const fuel = /\bKWH\b|RECARGA|CARGA EL[EÉ]CTRICA|PUNTO DE CARGA/.test(all) ? 'electrica'
    : /\bGLP\b|AUTOG[AÁ]S|\bLPG\b/.test(all) ? 'glp'
      : /GAS[OÓ]LEO|GASOIL|DI[EÉ]SEL|\bGOA\b/.test(all) ? 'diesel'
        : /SIN PLOMO|GASOLINA|\bS\.?\s?P\.?\s?9[58]\b|\bG9[58]\b|\b9[58] ?E(5|10)?\b/.test(all) ? 'gasolina' : '';
  // En una recarga, la cantidad son kWh (no litros)
  if (fuel === 'electrica') {
    liters = null;
    for (const l of up) { const m = l.match(new RegExp(NUMBER + '\\s*KWH')) || l.match(new RegExp('KWH\\D{0,12}' + NUMBER)); if (m) { liters = num(m[1]); break; } }
  }

  return { amount, liters, station, date, fuel };
}
