import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarServidor } from './cargar.js';

const Utilities = {
  newBlob: (bytes) => ({ getDataAsString: (juego) => new TextDecoder(juego).decode(Uint8Array.from(bytes)) }),
  base64DecodeWebSafe: (t) => [...Buffer.from(t, 'base64url')],
};
const s = cargarServidor(['correos.js'], { Utilities });

test('convierte HTML en texto legible', () => {
  const html = '<style>p{color:red}</style><table><tr><td>Comercio:</td><td><b>DIDI</b></td></tr><tr><td>Monto:</td><td>CRC&nbsp;2,280.00</td></tr></table><p>Transferencia &aacute; &#243; &amp; m&aacute;s</p>';
  assert.equal(s.textoDeHtml(html), 'Comercio:\nDIDI\nMonto:\nCRC 2,280.00\nTransferencia á ó & más');
});

test('prefiere HTML, respeta el juego de caracteres y encuentra partes anidadas', () => {
  const parte = (mimeType, juego, bytes) => ({ mimeType, headers: [{ name: 'Content-Type', value: `${mimeType}; charset=${juego}` }], body: { data: bytes } });
  const mensaje = {
    id: 'm1',
    internalDate: '1798143660000',
    payload: {
      mimeType: 'multipart/mixed',
      headers: [
        { name: 'From', value: 'BAC <a@baccredomatic.cr>' },
        { name: 'Subject', value: 'Aviso' },
        { name: 'Authentication-Results', value: 'mx.google.com; dkim=pass' },
        { name: 'Authentication-Results', value: 'falso.com; dkim=pass' },
      ],
      parts: [{ mimeType: 'multipart/alternative', headers: [], parts: [
        parte('text/plain', 'utf-8', [...Buffer.from('plano')]),
        parte('text/html', 'iso-8859-1', [...Buffer.from('<p>aplicó</p>', 'latin1')]),
      ] }],
    },
  };
  const r = s.convertirMensaje(mensaje);
  assert.equal(r.texto, 'aplicó');
  assert.equal(r.de, 'BAC <a@baccredomatic.cr>');
  assert.equal(r.autenticacion, 'mx.google.com; dkim=pass');
});

test('sin resultado de Google no hay autenticación', () => {
  const r = s.convertirMensaje({ id: 'm', internalDate: '0', payload: { mimeType: 'text/plain', headers: [{ name: 'Authentication-Results', value: 'falso.com; dkim=pass' }], body: { data: 'aG9sYQ' } } });
  assert.equal(r.autenticacion, '');
  assert.equal(r.texto, 'hola');
});

test('oculta datos personales y conserva montos, fechas y comercio', () => {
  const texto = 'Hola Estimado Cliente ANA MARIA PEREZ SOLIS:\nBAC le comunica que realizó una transferencia desde su cuenta: CR9901XXXXXXXXXXXX1111 al teléfono 7******2 por un monto de 10,000.00 Colones con el número de referencia 2026010100000000012345678, el 23/12/2026 a las 14:10.\nVISA:\n************2222\nAutorización:\n000123\nMonto:\nCRC 292,678.99\nCuenta CR99123456789012343333 ana@correo.com Ana';
  const r = s.anonimizar(texto);
  for (const dato of ['ANA', 'Ana', 'PEREZ', 'SOLIS', '1111', '2222', '000123', '2026010100000000012345678', '3333', 'ana@', '7******2']) {
    assert.ok(!r.includes(dato), dato);
  }
  for (const dato of ['10,000.00 Colones', '23/12/2026 a las 14:10', 'CRC 292,678.99', 'BAC le comunica']) {
    assert.ok(r.includes(dato), dato);
  }
});

test('corta los recibos de Uber antes de las direcciones', () => {
  const r = s.recortarUber('Total\nCRC 2,432.00\nPayments\nVisa ••••2222\nTrip details\nCalle Falsa 123');
  assert.ok(r.includes('CRC 2,432.00'));
  assert.ok(!r.includes('Calle Falsa'));
  assert.ok(s.recortarUber('x'.repeat(5000)).length <= 1500);
});
