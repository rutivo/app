// Auditoría automática en cada prueba (y en GitHub Actions): que no se cuele ningún secreto en el código
// y que no se quiten las protecciones básicas. Si falla, NO se publica.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && !/^(vendor|node_modules)\//.test(f) && !/\.(png|jpg|jpeg|webp|woff2?|wav|pdf|ico|gz|zip)$/i.test(f));
const read = (f) => { try { return readFileSync(ROOT + f, 'utf8'); } catch { return ''; } };

const SECRETS = [
  [/-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/, 'clave privada'],
  [/"private_key_id"\s*:/, 'cuenta de servicio de Google'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'clave de AWS'],
  [/\bsk_live_[0-9a-zA-Z]{20,}/, 'clave de Stripe'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'token de GitHub'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'token de Slack'],
  [/["'](x-rapidapi-key|X-RapidAPI-Key)["']\s*:\s*["'][0-9a-f]{30,}["']/i, 'clave de RapidAPI escrita en el código'],
  [/\b(VAPID_PRIVATE|PRIVATE_KEY|SECRET_KEY|API_SECRET)\s*[:=]\s*["'][^"'\s]{16,}["']/, 'secreto escrito en el código'],
  [/"d"\s*:\s*"[A-Za-z0-9_-]{40,}"\s*,\s*"(crv|kty)"/, 'clave privada JWK'],
];

test('ningún secreto en el repositorio (claves privadas, tokens, cuentas de servicio)', () => {
  const found = [];
  for (const f of files) {
    const txt = read(f);
    for (const [re, what] of SECRETS) if (re.test(txt)) found.push(f + ': ' + what);
  }
  assert.deepEqual(found, []);
});

test('la única clave de Google es la pública de Firebase, en js/config.js (la protegen las reglas y el dominio)', () => {
  const where = files.filter((f) => /AIza[0-9A-Za-z_-]{35}/.test(read(f)));
  assert.deepEqual(where.filter((f) => f !== 'js/config.js'), []);
});

test('las protecciones básicas siguen puestas', () => {
  const html = read('index.html');
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  assert.ok(csp, 'hay política de seguridad de contenidos (CSP)');
  assert.ok(!/'unsafe-eval'/.test(csp), 'sin unsafe-eval');
  assert.match(csp, /script-src 'self'/, 'solo código propio (y librerías fijas)');
  assert.match(csp, /base-uri 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(html, /name="referrer" content="strict-origin-when-cross-origin"|name="referrer" content="no-referrer"/);
  assert.match(read('js/main.js'), /window\.top !== window\.self/, 'no se deja abrir dentro de otra web (clickjacking)');
  const rules = read('firestore.rules');
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/, 'todo lo no previsto está cerrado');
  assert.ok(!/allow (read|write)[^;]*: if true/.test(rules), 'ninguna regla abierta a todos');
  assert.match(rules, /function owner\(uid\)/, 'cada usuario solo lo suyo y con sesión válida');
  const worker = read('worker/vuelos.js');
  assert.match(worker, /ALLOWED_ORIGINS = \['https:\/\/rutivo\.github\.io', 'https:\/\/rutivo\.es', 'https:\/\/www\.rutivo\.es'\];/, 'el servidor solo responde a la app (su dirección de GitHub y rutivo.es)');
  assert.match(read('worker/todo-en-uno.js'), /ALLOWED_ORIGINS = \["https:\/\/rutivo\.github\.io", "https:\/\/rutivo\.es", "https:\/\/www\.rutivo\.es"\];/, 'y el servidor completo, igual');
});

test('los enlaces externos no dejan a la otra web controlar la nuestra (noopener)', () => {
  const bad = [];
  for (const f of files.filter((x) => /\.(html|js)$/.test(x) && !/^tests\//.test(x))) {
    for (const m of read(f).matchAll(/target=["']_blank["'][^>]{0,200}/g)) if (!/noopener/.test(m[0])) bad.push(f);
  }
  assert.deepEqual([...new Set(bad)], []);
});
