import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cargarServidor } from './cargar.js';

const CLAVE = 'a'.repeat(64);

function servidor(clave = CLAVE) {
  const propiedades = new Map(clave ? [['clave', clave]] : []);
  const celdas = [];
  const hoja = {
    getRange: () => ({ setNumberFormat() { return this; }, setValues(v) { celdas.push(...v); return this; } }),
  };
  const contexto = cargarServidor(['api.js'], {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => propiedades.get(k) ?? null,
        setProperty: (k, v) => propiedades.set(k, v),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (texto) => ({ texto, setMimeType() { return this; } }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      getUuid: () => randomUUID(),
      computeDigest: (a, t) => [...new Int8Array(createHash(a).update(t).digest())],
    },
    SpreadsheetApp: {
      getActive: () => ({ getSheetByName: () => null, insertSheet: () => hoja }),
    },
  });
  const pedir = (cuerpo) =>
    JSON.parse(contexto.doPost({ postData: { contents: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) } }).texto);
  return { contexto, pedir, propiedades, celdas };
}

test('ping responde con la clave correcta', () => {
  const r = servidor().pedir({ clave: CLAVE, accion: 'ping' });
  assert.equal(r.ok, true);
  assert.ok(!Number.isNaN(Date.parse(r.ahora)));
});

test('rechaza clave incorrecta, ausente o sin configurar', () => {
  assert.deepEqual(servidor().pedir({ clave: 'x', accion: 'ping' }), { ok: false, error: 'clave' });
  assert.deepEqual(servidor().pedir({ accion: 'ping' }), { ok: false, error: 'clave' });
  assert.deepEqual(servidor(null).pedir({ clave: null, accion: 'ping' }), { ok: false, error: 'clave' });
  assert.deepEqual(servidor().pedir('null'), { ok: false, error: 'clave' });
});

test('la clave se revisa antes que la acción', () => {
  assert.equal(servidor().pedir({ clave: 'x', accion: 'nada' }).error, 'clave');
  assert.equal(servidor().pedir({ clave: CLAVE, accion: 'nada' }).error, 'accion');
  assert.equal(servidor().pedir({ clave: CLAVE, accion: 'constructor' }).error, 'accion');
});

test('un cuerpo que no es JSON no rompe la respuesta', () => {
  assert.deepEqual(servidor().pedir('{'), { ok: false, error: 'peticion' });
});

test('crearClave guarda 64 hexadecimales distintos cada vez', () => {
  const s = servidor(null);
  s.contexto.crearClave();
  const primera = s.propiedades.get('clave');
  assert.match(primera, /^[0-9a-f]{64}$/);
  assert.ok(s.celdas.some((fila) => fila.includes(primera)));
  s.contexto.crearClave();
  assert.notEqual(s.propiedades.get('clave'), primera);
});

test('el manifiesto pide solo los permisos acordados, y a internet solo le deja hablar con Apple y el Banco Central', () => {
  const m = JSON.parse(readFileSync(new URL('../servidor/appsscript.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.oauthScopes.map((s) => s.split('/').pop()).sort(), ['gmail.readonly', 'script.external_request', 'script.scriptapp', 'spreadsheets']);
  assert.deepEqual(m.urlFetchWhitelist, ['https://*.push.apple.com/', 'https://apim.bccr.fi.cr/SDDE/api/']);
  assert.deepEqual(m.webapp, { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' });
  assert.equal(m.timeZone, 'America/Costa_Rica');
});
