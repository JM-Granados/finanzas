import test from 'node:test';
import assert from 'node:assert/strict';
import { cambiosDe } from '../docs/js/movimientos.js';

const cuenta = { id: 'bac', moneda: 'CRC', fechaInicial: '2026-12-01T12:00' };
const base = { id: 'm', fecha: '2026-12-05T10:00', tipo: 'gasto', monto: 100, moneda: 'CRC', cuentaId: 'bac', estado: 'ok' };
const cambios = (...movimientos) => cambiosDe(cuenta, movimientos.map((m) => ({ ...base, ...m })), '2026-12-10')
  .map(({ signo, monto, moneda }) => [signo * monto, moneda]);

test('cuenta lo dudoso, pero no lo ignorado ni lo borrado', () => {
  assert.deepEqual(cambios({ estado: 'por_revisar' }), [[-100, 'CRC']]);
  assert.deepEqual(cambios({ estado: 'ignorado' }, { borrado: true }), []);
});

test('solo cuenta desde el saldo inicial y hasta el día pedido', () => {
  assert.deepEqual(cambios({ fecha: '2026-12-01T11:59' }, { fecha: '2026-12-11T00:00' }), []);
  assert.deepEqual(cambios({ fecha: '2026-12-01T12:00' }, { fecha: '2026-12-10T23:59' }), [[-100, 'CRC'], [-100, 'CRC']]);
});

test('cada tipo suma o resta', () => {
  const suman = ['ingreso', 'de_paso_entrada', 'me_prestan', 'abono_recibido', 'ajuste_mas'];
  const restan = ['gasto', 'traslado', 'de_paso_salida', 'abono_mio', 'presto', 'ajuste_menos'];
  assert.deepEqual(cambios(...suman.map((tipo) => ({ tipo }))), suman.map(() => [100, 'CRC']));
  assert.deepEqual(cambios(...restan.map((tipo) => ({ tipo }))), restan.map(() => [-100, 'CRC']));
  assert.throws(() => cambios({ tipo: 'otro' }), /desconocido/);
});

test('un traslado llega con el monto y la moneda de destino', () => {
  const traslado = { tipo: 'traslado', cuentaId: 'usd', destinoId: 'bac', moneda: 'USD', monto: 12500 };
  assert.deepEqual(cambios({ ...traslado, montoDestino: 5534375, monedaDestino: 'CRC' }), [[5534375, 'CRC']]);
  assert.deepEqual(cambios({ ...traslado, moneda: 'CRC' }), [[12500, 'CRC']]);
});

test('una compra en otra moneda usa lo que se cobró de la cuenta', () => {
  assert.deepEqual(cambios({ moneda: 'USD', monto: 1000, montoCuenta: 450000 }), [[-450000, 'CRC']]);
});
