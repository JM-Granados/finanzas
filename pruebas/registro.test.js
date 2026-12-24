import test from 'node:test';
import assert from 'node:assert/strict';
import { ahora } from '../docs/js/fechas.js';
import {
  borrarMovimiento, categoriasDe, categoriaDesde, cuentaDesde, leerMonto, movimientoDesde, planDesde, quincenaConfirmada,
} from '../docs/js/registro.js';

const HOY = '2026-12-10';
const bac = { id: 'bac', clase: 'debito', moneda: 'CRC', saldoInicial: 100000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const estado = (extra = {}) => ({
  cuentas: [bac, visa], movimientos: [], planes: [], apartados: [],
  config: { quincena: { monto: 100000, moneda: 'CRC', cuentaId: 'bac' }, feriados: [], tasaRef: 500 }, ...extra,
});
const datos = (extra = {}) => ({ tipo: 'gasto', fecha: '2026-12-10T12:00', monto: 1000, moneda: 'CRC', cuentaId: 'bac', ...extra });
const uno = (cambios) => cambios.movimientos[0];

test('acepta los montos como los escribe el teclado del iPhone', () => {
  assert.equal(leerMonto('15000'), 1500000);
  assert.equal(leerMonto('15.000'), 1500000);
  assert.equal(leerMonto('15,50'), 1550);
  assert.equal(leerMonto('292.678,99'), 29267899);
  assert.equal(leerMonto('292,678.99'), 29267899);
  for (const malo of ['', '-1', 'abc', '1,2,3']) assert.throws(() => leerMonto(malo), /monto/, malo);
});

test('la hora de Costa Rica no depende del teléfono', () => {
  assert.equal(ahora(new Date('2026-12-25T05:30:00Z')), '2026-12-24T23:30');
});

test('un gasto de débito se guarda tal cual, con un id', () => {
  const m = uno(movimientoDesde(estado(), datos({ categoriaId: 'comida', subtipoId: 'antojos', descripcion: 'café' }), HOY));
  assert.match(m.id, /^[\w-]{36}$/);
  assert.deepEqual([m.estado, m.origen, m.descripcion, m.asignacion, m.planId], ['ok', 'manual', 'café', undefined, undefined]);
});

test('una compra a crédito que cabe se resta hoy; si no cabe, se reparte', () => {
  const cabe = uno(movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 100000 }), HOY));
  assert.deepEqual(cabe.asignacion, [{ fecha: HOY, monto: 100000 }]);
  const grande = uno(movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 300000 }), HOY));
  assert.deepEqual(grande.asignacion.map(({ fecha }) => fecha), ['2026-12-15', '2026-12-31']);
  const usd = uno(movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 300, moneda: 'USD' }), HOY));
  assert.deepEqual(usd.asignacion, [{ fecha: '2026-12-15', monto: 150 }, { fecha: '2026-12-31', monto: 150 }]);
});

test('una compra a cuotas crea su plan al mismo tiempo', () => {
  const r = movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 60000, cuotas: 6, descripcion: 'Tele' }), HOY);
  const [plan] = r.planes;
  assert.equal(uno(r).planId, plan.id);
  assert.equal(uno(r).asignacion, undefined);
  assert.deepEqual([plan.total, plan.plazo, plan.primerCorte, plan.cuotasPagadas, plan.cuentaId], [60000, 6, '2026-12-28', 0, 'visa']);
});

test('pagar la tarjeta es un traslado; en otra moneda pide lo debitado', () => {
  const crc = uno(movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'visa', monto: 5000 }), HOY));
  assert.deepEqual([crc.cuentaId, crc.destinoId, crc.monto, crc.montoDestino], ['bac', 'visa', 5000, undefined]);
  const usd = uno(movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'visa', monto: 100, moneda: 'USD', montoCuenta: 51000 }), HOY));
  assert.deepEqual([usd.monto, usd.moneda, usd.montoDestino, usd.monedaDestino], [51000, 'CRC', 100, 'USD']);
  assert.throws(() => movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'visa', moneda: 'USD' }), HOY), /CRC/);
});

test('un gasto en otra moneda desde débito pide lo cobrado', () => {
  assert.throws(() => movimientoDesde(estado(), datos({ moneda: 'USD' }), HOY), /CRC/);
  assert.equal(uno(movimientoDesde(estado(), datos({ moneda: 'USD', montoCuenta: 510000 }), HOY)).montoCuenta, 510000);
});

test('rechaza lo incompleto', () => {
  assert.throws(() => movimientoDesde(estado(), datos({ monto: 0 }), HOY), /monto/);
  assert.throws(() => movimientoDesde(estado(), datos({ cuentaId: 'x' }), HOY), /cuenta/);
  assert.throws(() => movimientoDesde(estado(), datos({ fecha: '' }), HOY), /fecha/);
  assert.throws(() => movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'bac' }), HOY), /destino/);
});

test('editar conserva lo que no cambiaste y marca editado', () => {
  const previo = { ...datos({ cuentaId: 'visa' }), id: 'm1', estado: 'por_revisar', origen: 'bac', comercio: 'Tienda', corte: '2027-01-28', asignacion: [{ fecha: '2026-12-31', monto: 1000 }] };
  const m = uno(movimientoDesde(estado({ movimientos: [previo] }), datos({ id: 'm1', cuentaId: 'visa', descripcion: 'x' }), HOY));
  assert.deepEqual([m.id, m.origen, m.comercio, m.corte, m.editado, m.estado], ['m1', 'bac', 'Tienda', '2027-01-28', true, 'ok']);
  assert.deepEqual(m.asignacion, previo.asignacion);
  const otro = uno(movimientoDesde(estado({ movimientos: [previo] }), datos({ id: 'm1', cuentaId: 'visa', monto: 2000 }), HOY));
  assert.deepEqual(otro.asignacion, [{ fecha: HOY, monto: 2000 }]);
});

test('editar una compra a cuotas actualiza el total del plan', () => {
  const e = estado();
  const creado = movimientoDesde(e, datos({ cuentaId: 'visa', monto: 60000, cuotas: 6 }), HOY);
  const r = movimientoDesde({ ...e, movimientos: creado.movimientos, planes: creado.planes },
    datos({ id: uno(creado).id, cuentaId: 'visa', monto: 72000 }), HOY);
  assert.deepEqual([r.planes[0].id, r.planes[0].total, uno(r).planId], [creado.planes[0].id, 72000, creado.planes[0].id]);
});

test('borrar una compra a cuotas borra también su plan', () => {
  const e = estado();
  const creado = movimientoDesde(e, datos({ cuentaId: 'visa', monto: 60000, cuotas: 6 }), HOY);
  const r = borrarMovimiento({ ...e, movimientos: creado.movimientos, planes: creado.planes }, uno(creado).id);
  assert.equal(uno(r).borrado, true);
  assert.equal(r.planes[0].borrado, true);
});

test('confirmar la quincena crea un solo ingreso con su fecha de pago', () => {
  const m = quincenaConfirmada(estado(), '2026-12-15', '2026-12-15T09:00');
  assert.deepEqual([m.tipo, m.monto, m.cuentaId, m.quincena, m.categoriaId], ['ingreso', 100000, 'bac', '2026-12-15', 'ingresos']);
});

test('la deuda inicial de la tarjeta queda en el corte cerrado y en el abierto', () => {
  const c = cuentaDesde({ nombre: 'Visa', clase: 'credito', diaCorte: '28', diaPago: '11', limite: '1,000,000', limiteMoneda: 'CRC', cerradoCRC: '5000', abiertoUSD: '10' }, undefined, '2026-12-10T10:00');
  assert.deepEqual(c.deudaInicial, [{ monto: 500000, moneda: 'CRC', corte: '2026-11-28' }, { monto: 1000, moneda: 'USD', corte: '2026-12-28' }]);
  assert.deepEqual([c.diaCorte, c.diaPago, c.fechaInicial, c.limite], [28, 11, '2026-12-10T10:00', { monto: 100000000, moneda: 'CRC' }]);
});

test('editar una cuenta no mueve su fecha inicial', () => {
  const c = cuentaDesde({ nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldo: '1000' }, bac, '2026-12-10T10:00');
  assert.deepEqual([c.id, c.fechaInicial, c.saldoInicial], ['bac', bac.fechaInicial, 100000]);
  assert.throws(() => cuentaDesde({ nombre: ' ', clase: 'debito', saldo: '1' }, undefined, '2026-12-10T10:00'), /nombre/);
});

test('un plan ya empezado calcula su primer corte', () => {
  const p = planDesde({ comercio: 'Tienda', total: '600', moneda: 'USD', plazo: '6', pagadas: '2', proximo: 'abierto' }, visa, HOY);
  assert.deepEqual([p.total, p.plazo, p.cuotasPagadas, p.primerCorte, p.cuentaId], [60000, 6, 2, '2026-10-28', 'visa']);
  assert.throws(() => planDesde({ total: '1', plazo: '6', pagadas: '6' }, visa, HOY), /cuotas/);
});

test('las categorías iniciales aparecen hasta que guardas las tuyas', () => {
  const iniciales = categoriasDe([]);
  assert.ok(iniciales.find(({ id }) => id === 'transporte').subtipos.some(({ id }) => id === 'uber'));
  assert.equal(categoriasDe([{ id: 'x', nombre: 'X', subtipos: [] }]).length, 1);
});

test('renombrar un tipo conserva su identificador', () => {
  const previa = { id: 'transporte', nombre: 'Transporte', subtipos: [{ id: 'uber', nombre: 'Uber' }, { id: 'bus', nombre: 'Bus' }] };
  const c = categoriaDesde(previa, 'Movilidad', 'Uber, Autobús, Taxi');
  assert.equal(c.nombre, 'Movilidad');
  assert.deepEqual(c.subtipos.slice(0, 2), [{ id: 'uber', nombre: 'Uber' }, { id: 'bus', nombre: 'Autobús' }]);
  assert.equal(c.subtipos[2].nombre, 'Taxi');
});

test('los tipos de una categoría se separan por coma o por línea', () => {
  assert.deepEqual(categoriaDesde(undefined, 'Mascotas', 'Comida, Veterinario\nJuguetes').subtipos.map((s) => s.nombre), ['Comida', 'Veterinario', 'Juguetes']);
});

test('los últimos 4 dígitos se escriben seguidos o separados', () => {
  const con = (ultimos4, previa) => cuentaDesde({ nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldo: '0', ultimos4 }, previa, '2026-12-24T08:00').ultimos4;
  assert.deepEqual(con('11112222'), ['1111', '2222']);
  assert.deepEqual(con('1111, 2222'), ['1111', '2222']);
  assert.deepEqual(con(''), []);
  assert.deepEqual(con(undefined, { ultimos4: ['3333'] }), ['3333']);
  assert.throws(() => con('111'), /4 dígitos/);
});
