import test from 'node:test';
import assert from 'node:assert/strict';
import { cuadrar, quincenasPendientes } from '../docs/js/cuadre.js';

const bac = { id: 'bac', clase: 'debito', moneda: 'CRC', saldoInicial: 1000000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const mov = (extra) => ({ id: 'm', tipo: 'gasto', monto: 5000, moneda: 'CRC', cuentaId: 'bac', fecha: '2026-12-05T10:00', estado: 'ok', comercio: 'Soda', ...extra });
const estado = (movimientos = [], config = {}) => ({ cuentas: [bac, visa], movimientos, planes: [], apartados: [], config: { feriados: [], ...config } });
const ver = (e, saldoReal, hoy = '2026-12-10') => cuadrar({ estado: e, cuentaId: 'bac', saldoReal, hoy });
const tipos = (r) => r.pistas.map(({ tipo, movimientoId }) => [tipo, movimientoId]);

test('si el saldo coincide no hay pistas', () => {
  assert.deepEqual(ver(estado([mov({ estado: 'por_revisar' })]), 995000), { diferencia: 0, pistas: [] });
});

test('señala un movimiento por revisar que explica la diferencia', () => {
  const r = ver(estado([mov({ estado: 'por_revisar' })]), 1000000);
  assert.equal(r.diferencia, 5000);
  assert.deepEqual(tipos(r), [['por_revisar', 'm']]);
  assert.deepEqual(ver(estado([mov({ estado: 'por_revisar' })]), 990000).pistas, []);
});

test('señala un posible duplicado en menos de 24 horas', () => {
  const dos = [mov({ id: 'a' }), mov({ id: 'b', fecha: '2026-12-06T09:00' })];
  assert.deepEqual(tipos(ver(estado(dos), 995000)), [['duplicado', 'b']]);
  const lejos = [mov({ id: 'a' }), mov({ id: 'b', fecha: '2026-12-07T11:00' })];
  assert.deepEqual(ver(estado(lejos), 995000).pistas, []);
  const otros = [mov({ id: 'a' }), mov({ id: 'b', comercio: 'Otro' })];
  assert.deepEqual(ver(estado(otros), 995000).pistas, []);
  const devuelta = [mov({ id: 'a' }), mov({ id: 'b', tipo: 'ingreso', fecha: '2026-12-05T12:00' })];
  assert.deepEqual(ver(estado(devuelta), 995000).pistas, []);
});

test('señala la quincena sin confirmar', () => {
  const config = { quincena: { monto: 400000, moneda: 'CRC', cuentaId: 'bac' } };
  assert.deepEqual(tipos(ver(estado([], config), 1400000, '2026-12-16')), [['quincena', undefined]]);
});

test('señala un pago de tarjeta sin registrar', () => {
  const compra = mov({ id: 'c', cuentaId: 'visa', monto: 70000 });
  assert.deepEqual(tipos(ver(estado([compra]), 930000)), [['pago_tarjeta', undefined]]);
});

test('lista las quincenas que ya llegaron y no se confirmaron', () => {
  const config = { quincena: { monto: 400000, moneda: 'CRC', cuentaId: 'bac' } };
  assert.deepEqual(quincenasPendientes(estado([], config), '2027-01-02'), ['2026-12-15', '2026-12-31']);
  const confirmada = mov({ tipo: 'ingreso', quincena: '2026-12-15' });
  assert.deepEqual(quincenasPendientes(estado([confirmada], config), '2027-01-02'), ['2026-12-31']);
  assert.deepEqual(quincenasPendientes(estado(), '2027-01-02'), []);
});
