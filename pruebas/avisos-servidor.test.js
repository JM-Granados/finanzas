import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { servidor } from './servidor-falso.js';

const APARATO = 'https://web.push.apple.com/QABC-def_123';
const HORA = 60 * 60 * 1000;
const hoy = new Date(Date.now() - 6 * HORA).toISOString().slice(0, 10);
const actualizado = '2026-12-01T00:00:00.000Z';
const compra = (datos) => ({
  id: 'c1', actualizado, fecha: '2026-12-01T10:00', tipo: 'gasto', monto: 100, moneda: 'CRC', estado: 'por_revisar', ...datos,
});

const cuenta = { id: 'bac', actualizado, nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 0, fechaInicial: '2026-12-01T08:00' };

function conAvisos({ fechas = [], movimientos = [], correos = [], cuentas = [cuenta], leido = Date.now() } = {}) {
  const s = servidor();
  s.propiedades.set('correoRevisado', new Date(leido).toISOString());
  assert.deepEqual(s.pedir({ accion: 'guardarAvisos', suscripcion: APARATO, fechas }), { ok: true });
  s.pedir({ cambios: { cuentas, ...(movimientos.length && { movimientos }), ...(correos.length && { correos }) } });
  return s;
}

const deBase64 = (texto) => Buffer.from(texto, 'base64url');

function revisarFirma({ headers }, llave) {
  const [, jwt, k] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(headers.Authorization);
  assert.equal(k, llave);
  const punto = deBase64(k);
  assert.equal(punto.length, 65);
  assert.equal(punto[0], 4);
  const [cabeza, cuerpo, firma] = jwt.split('.');
  const publica = createPublicKey({ format: 'jwk', key: {
    kty: 'EC', crv: 'P-256', x: punto.subarray(1, 33).toString('base64url'), y: punto.subarray(33).toString('base64url'),
  } });
  assert.ok(verify('sha256', Buffer.from(`${cabeza}.${cuerpo}`), { key: publica, dsaEncoding: 'ieee-p1363' }, deBase64(firma)), 'la firma no vale');
  return { cabeza: JSON.parse(deBase64(cabeza)), cuerpo: JSON.parse(deBase64(cuerpo)) };
}

test('la llave pública es siempre la misma y la privada no sale del servidor', () => {
  const s = servidor();
  const primera = s.pedir({ accion: 'llaveDeAvisos' });
  assert.deepEqual(Object.keys(primera), ['ok', 'llave']);
  assert.deepEqual(s.pedir({ accion: 'llaveDeAvisos' }), primera);
  const { privada } = JSON.parse(s.propiedades.get('llaveDeAvisos'));
  assert.match(privada, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(primera).includes(privada));
});

test('el envío va firmado como pide Apple, sin contenido ni datos personales', () => {
  for (let vuelta = 0; vuelta < 5; vuelta += 1) {
    const s = conAvisos();
    const { llave } = s.pedir({ accion: 'llaveDeAvisos' });
    assert.deepEqual(s.pedir({ accion: 'probarAviso' }), { ok: true });
    const [pedido] = s.apple.pedidos;
    assert.equal(pedido.direccion, APARATO);
    assert.equal(pedido.method, 'post');
    assert.equal(pedido.payload, undefined);
    assert.ok(Number(pedido.headers.TTL) > 0);
    const { cabeza, cuerpo } = revisarFirma(pedido, llave);
    assert.deepEqual(cabeza, { typ: 'JWT', alg: 'ES256' });
    assert.equal(cuerpo.aud, 'https://web.push.apple.com');
    assert.equal(cuerpo.sub, 'https://jm-granados.github.io/finanzas/');
    const falta = cuerpo.exp - Date.now() / 1000;
    assert.ok(falta > 0 && falta <= 24 * 60 * 60);
  }
});

test('solo acepta direcciones de Apple y fechas', () => {
  const s = servidor();
  const probar = (datos) => s.pedir({ accion: 'guardarAvisos', suscripcion: APARATO, fechas: [], ...datos }).error;
  for (const suscripcion of ['http://web.push.apple.com/x', 'https://push.apple.com.malo.com/x', 'https://malo.com/https://web.push.apple.com/x',
    'https://web.push.apple.com@malo.com/x', 'https://web.push.apple.com', '', null, 7]) assert.equal(probar({ suscripcion }), 'datos', String(suscripcion));
  for (const fechas of [undefined, 'x', ['mañana'], [7], Array(100).fill(hoy)]) assert.equal(probar({ fechas: fechas ?? null }), 'datos');
  assert.equal(probar({}), undefined);
  assert.equal(s.pedir({ accion: 'guardarAvisos', clave: 'x', suscripcion: APARATO, fechas: [] }).error, 'clave');
});

test('de noche no avisa si no hay nada', () => {
  const s = conAvisos({ fechas: ['2020-01-01'], movimientos: [compra({ estado: 'ok' }), compra({ id: 'c2', borrado: true })] });
  s.contexto.avisarDeNoche();
  assert.equal(s.apple.pedidos.length, 0);
});

test('de noche avisa una vez por cada motivo', () => {
  const motivos = {
    fecha: { fechas: ['2020-01-01', hoy] },
    revisar: { movimientos: [compra()] },
    raro: { correos: [{ id: 'x1', actualizado, fecha: '2026-12-01T10:00', resultado: 'no_entendido' }] },
    sinLeer: { leido: Date.now() - 25 * HORA },
    varios: { fechas: [hoy], movimientos: [compra(), compra({ id: 'c2' })] },
  };
  for (const [nombre, datos] of Object.entries(motivos)) {
    const s = conAvisos(datos);
    s.contexto.avisarDeNoche();
    assert.equal(s.apple.pedidos.length, 1, nombre);
  }
});

test('sin cuentas no hay correos que leer, así que de noche no dice que no se leen', () => {
  const s = conAvisos({ cuentas: [{ ...cuenta, borrado: true }], leido: Date.now() - 25 * HORA });
  s.contexto.avisarDeNoche();
  assert.equal(s.apple.pedidos.length, 0);
});

test('sin teléfono registrado, de noche no hace nada y la prueba lo explica', () => {
  const s = servidor();
  s.contexto.avisarDeNoche();
  assert.equal(s.apple.pedidos.length, 0);
  assert.equal(s.pedir({ accion: 'probarAviso' }).error, 'aviso');
});

test('si Apple lo rechaza se dice por qué, y solo se olvida un teléfono que ya no existe', () => {
  const s = conAvisos();
  Object.assign(s.apple, { codigo: 403, texto: '{"reason":"BadJwtToken"}' });
  const rechazo = s.pedir({ accion: 'probarAviso' });
  assert.equal(rechazo.error, 'aviso');
  assert.match(rechazo.detalle, /403.*BadJwtToken/);
  assert.ok(s.propiedades.has('avisos'));
  s.apple.codigo = 410;
  assert.equal(s.pedir({ accion: 'probarAviso' }).error, 'aviso');
  assert.ok(!s.propiedades.has('avisos'));
});

test('activarAvisos deja un solo disparador de noche y no toca el de los correos', () => {
  const s = servidor();
  s.contexto.activarCorreo();
  s.contexto.activarAvisos();
  s.contexto.activarAvisos();
  assert.deepEqual(s.disparadores.map(({ getHandlerFunction, ...cuando }) => [getHandlerFunction(), cuando]), [
    ['revisarCorreo', { minutos: 5 }], ['avisarDeNoche', { dias: 1, hora: 20 }],
  ]);
});

test('al sincronizar dice a qué teléfono avisa y cuándo salió el último, sin contar los que Apple rechazó', () => {
  const s = conAvisos();
  assert.deepEqual(s.pedir({}).avisos, { suscripcion: APARATO });
  s.apple.codigo = 500;
  s.pedir({ accion: 'probarAviso' });
  assert.equal(s.pedir({}).avisos.ultimo, undefined);
  s.apple.codigo = 201;
  s.pedir({ accion: 'probarAviso' });
  assert.ok(Date.now() - Date.parse(s.pedir({}).avisos.ultimo) < 5000);
  s.apple.codigo = 410;
  s.pedir({ accion: 'probarAviso' });
  assert.equal(s.pedir({}).avisos.suscripcion, undefined);
  assert.deepEqual(servidor().pedir({}).avisos, {});
});
