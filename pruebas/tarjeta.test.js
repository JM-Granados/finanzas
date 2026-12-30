import test from 'node:test';
import assert from 'node:assert/strict';
import { aplicarPago, corteDeMovimiento, cuotasDe, loQueDebes, resumenTarjeta } from '../docs/js/tarjeta.js';

const cuenta = { id: 'visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-11-01' };
const plan = { id: 'p', cuentaId: 'visa', total: 60000, moneda: 'USD', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 };
const compra = (monto, extra = {}) => ({
  id: `c${monto}`, tipo: 'gasto', cuentaId: 'visa', fecha: '2026-12-01T10:00', monto, moneda: 'CRC', estado: 'ok', ...extra,
});
const pago = (monto, extra = {}) => ({
  id: `t${monto}`, tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa', fecha: '2026-12-20T10:00', monto, moneda: 'CRC', estado: 'ok', ...extra,
});
const ver = (movimientos, planes = [], extra = {}) => resumenTarjeta({
  cuenta: { ...cuenta, ...extra }, movimientos, planes, hoy: '2026-12-24', tasa: 500,
});
const corteDic = (resumen) => resumen.cortes.find(({ corte }) => corte === '2026-12-28');

const sinDetalle = (planes) => planes.map(({ cuotas, ...plan }) => plan);
const planCRC = { ...plan, total: 30000000, moneda: 'CRC' };
const compraYCuota = [compra(8000000)];

test('un corte suma compras normales y la cuota del mes', () => {
  const dic = corteDic(ver(compraYCuota, [planCRC]));
  assert.equal(dic.vence, '2027-01-11');
  assert.deepEqual(dic.compras, { CRC: 8000000, USD: 0 });
  assert.deepEqual(dic.cuotas, { CRC: 5000000, USD: 0 });
  assert.deepEqual(dic.pendiente, { CRC: 13000000, USD: 0 });
});

test('un solo pago exacto cubre compras y cuota, y baja la tasa cero', () => {
  const antes = ver(compraYCuota, [planCRC]);
  assert.deepEqual(sinDetalle(antes.planes), [{ id: 'p', saldo: 30000000, restantes: 6 }]);
  assert.deepEqual(aplicarPago([corteDic(antes)], 13000000, 'CRC'),
    { aplicado: [{ corte: '2026-12-28', monto: 13000000 }], sobrante: 0 });
  const despues = ver([...compraYCuota, pago(13000000)], [planCRC]);
  assert.equal(corteDic(despues).pendiente.CRC, 0);
  assert.deepEqual(sinDetalle(despues.planes), [{ id: 'p', saldo: 25000000, restantes: 5 }]);
});

test('pagar de más deja un sobrante que adelanta el corte siguiente', () => {
  assert.equal(aplicarPago([corteDic(ver(compraYCuota, [planCRC]))], 15000000, 'CRC').sobrante, 2000000);
  const enero = ver([...compraYCuota, pago(15000000)], [planCRC]).cortes[1];
  assert.equal(enero.corte, '2027-01-28');
  assert.equal(enero.pagado.CRC, 2000000);
  assert.equal(enero.pendiente.CRC, 3000000);
});

test('pagar de menos deja lo que falta', () => {
  assert.equal(corteDic(ver([...compraYCuota, pago(10000000)], [planCRC])).pendiente.CRC, 3000000);
});

test('lo pagado sin ninguna deuda queda a favor', () => {
  assert.deepEqual(ver([compra(1000), pago(1500)]).aFavor, { CRC: 500, USD: 0 });
});

test('el pago va primero a lo que vence antes', () => {
  const viejo = compra(1000, { fecha: '2026-11-10T10:00' });
  assert.deepEqual(ver([compra(2000), viejo, pago(1500)]).cortes.map(({ corte, pendiente }) => [corte, pendiente.CRC]),
    [['2026-11-28', 0], ['2026-12-28', 1500]]);
});

test('un pago extraordinario acorta el final y mantiene la cuota', () => {
  const montos = (extras) => cuotasDe({ ...plan, cuotasPagadas: 1 }, extras).map(({ monto }) => monto);
  assert.deepEqual(montos(5000), [10000, 10000, 10000, 10000, 5000]);
  assert.deepEqual(montos(10000), [10000, 10000, 10000, 10000]);
  const abono = pago(2500000, { planId: 'p', montoDestino: 5000, monedaDestino: 'USD' });
  const { planes, cortes } = ver([abono], [plan]);
  assert.deepEqual(sinDetalle(planes), [{ id: 'p', saldo: 55000, restantes: 6 }]);
  assert.equal(cortes[0].pendiente.USD, 10000);
  assert.equal(cortes.at(-1).pendiente.USD, 5000);
});

test('un pago extraordinario mayor que el saldo no se pierde', () => {
  const abono = pago(70000, { planId: 'p', moneda: 'USD' });
  const { planes, aFavor } = ver([abono], [plan]);
  assert.deepEqual(sinDetalle(planes), [{ id: 'p', saldo: 0, restantes: 0 }]);
  assert.equal(aFavor.USD, 10000);
});

test('un plan empezado antes de usar la app solo debe lo que falta', () => {
  const { planes, cortes } = ver([], [{ ...plan, cuotasPagadas: 2 }]);
  assert.deepEqual(sinDetalle(planes), [{ id: 'p', saldo: 40000, restantes: 4 }]);
  assert.equal(cortes[0].corte, '2027-02-28');
});

test('sin tipo de cambio el cupo no se sabe, pero la tarjeta sigue calculando', () => {
  const sinTasa = (movimientos, limite) => resumenTarjeta({ cuenta: { ...cuenta, limite }, movimientos, planes: [], hoy: '2026-12-24' });
  const enDolares = { monto: 60000, moneda: 'USD' };
  assert.equal(sinTasa([compra(500000)], enDolares).cupo, undefined);
  assert.equal(sinTasa([compra(500000)], enDolares).cortes[0].pendiente.CRC, 500000);
  assert.equal(sinTasa([compra(1000, { moneda: 'USD' })], enDolares).cupo, 59000);
  assert.equal(sinTasa([compra(1000, { moneda: 'USD' })], { monto: 1000000, moneda: 'CRC' }).cupo, undefined);
});

test('el cupo descuenta todo el saldo a tasa cero', () => {
  const limite = { limite: { monto: 60000, moneda: 'USD' } };
  assert.equal(ver([], [plan], limite).cupo, 0);
  assert.equal(ver([pago(10000, { moneda: 'USD' })], [plan], limite).cupo, 10000);
  assert.equal(ver([compra(500000)], [], limite).cupo, 59000);
  assert.equal(ver([compra(1000, { moneda: 'USD' })], [], { limite: { monto: 1000000, moneda: 'CRC' } }).cupo, 500000);
  assert.equal(ver([], [plan]).cupo, null);
});

test('una compra se puede mover al corte siguiente', () => {
  const { cortes } = ver([compra(1000, { fecha: '2026-11-27T10:00', corte: '2026-12-28' })]);
  assert.deepEqual(cortes.map(({ corte }) => corte), ['2026-12-28']);
});

test('el corte usa la fecha del cobro, no la del viaje', () => {
  const { cortes } = ver([compra(1000, { fecha: '2026-11-27T10:00', fechaCargo: '2026-11-30T10:00' })]);
  assert.deepEqual(cortes.map(({ corte }) => corte), ['2026-12-28']);
});

test('los dólares no se mezclan con los colones', () => {
  const dic = corteDic(ver([compra(1000), compra(4988, { moneda: 'USD' }), pago(1000)]));
  assert.deepEqual(dic.compras, { CRC: 1000, USD: 4988 });
  assert.deepEqual(dic.pendiente, { CRC: 0, USD: 4988 });
});

test('una compra a tasa cero no se cobra dos veces', () => {
  const dic = corteDic(ver([compra(60000, { moneda: 'USD', planId: 'p' })], [plan]));
  assert.deepEqual(dic.pendiente, { CRC: 0, USD: 10000 });
});

test('si falta el plan, la compra cuenta completa en vez de desaparecer', () => {
  assert.equal(corteDic(ver([compra(60000, { planId: 'p' })])).pendiente.CRC, 60000);
});

test('una devolución baja la deuda', () => {
  assert.equal(corteDic(ver([compra(1000), compra(400, { tipo: 'ingreso' })])).pendiente.CRC, 600);
});

test('una devolución no baja lo que ya cerró, solo su corte y los siguientes', () => {
  const vieja = compra(1000, { fecha: '2026-11-10T10:00' });
  const devuelto = (monto) => compra(monto, { tipo: 'ingreso', fecha: '2026-12-20T10:00' });
  const pendientes = ({ cortes }) => cortes.map(({ pendiente }) => pendiente.CRC);
  assert.deepEqual(pendientes(ver([vieja, compra(300), devuelto(200)])), [1000, 100]);
  const deMas = ver([vieja, compra(300), devuelto(400)]);
  assert.deepEqual([pendientes(deMas), deMas.aFavor.CRC], [[1000, 0], 100]);
  const sinCompras = ver([vieja, devuelto(400), pago(900)]);
  assert.deepEqual([pendientes(sinCompras), sinCompras.aFavor.CRC], [[100], 400]);
  const conCuotas = ver([vieja, devuelto(6000000)], [planCRC]);
  assert.deepEqual(pendientes(conCuotas), [1000, 0, 4000000, 5000000, 5000000, 5000000, 5000000]);
});

test('la deuda que ya existía entra en su corte', () => {
  const { cortes } = ver([], [], { deudaInicial: [{ monto: 7000, moneda: 'CRC', corte: '2026-11-28' }] });
  assert.equal(cortes[0].vence, '2026-12-11');
  assert.equal(cortes[0].pendiente.CRC, 7000);
});

test('rechaza un pago extraordinario en otra moneda', () => {
  assert.throws(() => ver([pago(100, { planId: 'p' })], [plan]), /moneda/);
});

test('cambiar el día de corte no deja las compras movidas en un corte aparte', () => {
  const movidas = [compra(100000, { fecha: '2026-12-05T10:00', corte: '2027-01-28' }), compra(200000, { fecha: '2026-12-29T10:00' })];
  const cortes = (diaCorte) => resumenTarjeta({ cuenta: { ...cuenta, diaCorte }, movimientos: movidas, planes: [planCRC], hoy: '2026-12-30', tasa: 500 })
    .cortes.slice(0, 2).map(({ corte, compras }) => [corte, compras.CRC]);
  assert.deepEqual(cortes(28), [['2026-12-28', 0], ['2027-01-28', 300000]]);
  assert.deepEqual(cortes(27), [['2026-12-27', 0], ['2027-01-27', 300000]]);
  assert.deepEqual(cortes(31), [['2026-12-31', 200000], ['2027-01-31', 100000]]);
});

test('el corte de un movimiento es el suyo, o el que le toca por su fecha', () => {
  assert.equal(corteDeMovimiento(compra(1, { fecha: '2026-12-27T23:59' }), cuenta), '2026-12-28');
  assert.equal(corteDeMovimiento(compra(1, { fecha: '2026-12-28T10:00', fechaCargo: '2026-12-29' }), cuenta), '2027-01-28');
  assert.equal(corteDeMovimiento(compra(1, { corte: '2027-02-28' }), { ...cuenta, diaCorte: 31 }), '2027-02-28');
});

test('lo que debes hoy llega hasta el corte abierto, y lo demás son cuotas de los próximos meses', () => {
  const tarjeta = (movimientos) => ver([compra(300000, { fecha: '2026-11-10T10:00' }), compra(100000), ...movimientos], [planCRC]);
  const suma = ({ cortes }) => cortes.reduce((total, { pendiente }) => total + pendiente.CRC, 0);
  const debes = (resumen) => {
    const { hoy, despues } = loQueDebes(resumen.cortes, '2026-12-28');
    assert.equal(hoy.CRC + despues.CRC, suma(resumen));
    return [hoy.CRC, despues.CRC];
  };
  assert.deepEqual(debes(tarjeta([])), [5400000, 25000000]);
  const movida = compra(20000, { corte: '2027-01-28' });
  assert.deepEqual(debes(tarjeta([movida])), [5420000, 25000000]);
  assert.deepEqual(debes(tarjeta([movida, pago(5420000)])), [0, 25000000]);
  assert.deepEqual(debes(tarjeta([movida, pago(5430000)])), [0, 24990000]);
  assert.deepEqual(loQueDebes(ver([compra(700, { moneda: 'USD' })]).cortes, '2026-12-28'), { hoy: { CRC: 0, USD: 700 }, despues: { CRC: 0, USD: 0 } });
});
