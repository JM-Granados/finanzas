import test from 'node:test';
import assert from 'node:assert/strict';
import { resumenTexto } from '../docs/js/exportar.js';
import { patrimonio, patrimonioEnElTiempo } from '../docs/js/patrimonio.js';

const HOY = '2027-01-20';
const cuenta = (id, clase, moneda, saldoInicial, extra) => ({ id, nombre: id, clase, moneda, saldoInicial, fechaInicial: '2026-12-01T08:00', ...extra });
const CUENTAS = [
  cuenta('bac', 'debito', 'CRC', 1000000), cuenta('usd', 'debito', 'USD', 2000), cuenta('efectivo', 'debito', 'CRC', 50000, { efectivo: true }),
  cuenta('mm', 'ahorro', 'USD', 10000), { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' },
];
const hacer = (movimientos = [], extra) => ({
  cuentas: CUENTAS, movimientos, planes: [], deudas: [], fijos: [], apartados: [], categorias: [], correos: [], config: { feriados: [], tasaRef: 500 }, ...extra,
});
let n = 0;
const mov = (tipo, monto, fecha, extra) => ({ id: `m${n += 1}`, tipo, monto, moneda: 'CRC', cuentaId: 'bac', fecha: `${fecha}T10:00`, estado: 'ok', origen: 'manual', ...extra });
const total = (...movimientos) => patrimonio(hacer(movimientos), HOY).total;
const TODO = 1000000 + 1000000 + 50000 + 5000000;

test('lo que tienes es cuentas más ahorros menos lo que debes', () => {
  const estado = hacer([mov('gasto', 200000, '2027-01-10', { cuentaId: 'visa' })], { deudas: [
    { id: 'bn', clase: 'banco', persona: 'BN', moneda: 'CRC', saldo: 300000 }, { id: 'ana', clase: 'preste', persona: 'Ana', moneda: 'CRC', saldo: 40000 },
  ] });
  assert.deepEqual(patrimonio(estado, HOY), { cuentas: 2050000, ahorros: 5000000, debo: 500000, meDeben: 40000, aFavor: 0, total: TODO - 500000 });
});

test('mover plata entre tus cuentas no cambia el total', () => {
  assert.equal(total(), TODO);
  assert.equal(total(mov('traslado', 50000, '2027-01-10', { destinoId: 'mm', montoDestino: 100, monedaDestino: 'USD' })), TODO);
  assert.equal(total(mov('traslado', 20000, '2027-01-10', { destinoId: 'efectivo' })), TODO);
  assert.equal(total(mov('gasto', 200000, '2027-01-05', { cuentaId: 'visa' }), mov('traslado', 200000, '2027-01-10', { destinoId: 'visa' })), TODO - 200000);
  assert.equal(total(mov('traslado', 30000, '2027-01-10', { destinoId: 'visa' })), TODO, 'pagar de más la tarjeta deja plata a tu favor');
  assert.equal(total(mov('traslado', 100, '2027-01-10', { moneda: 'USD', cuentaId: 'usd', destinoId: 'visa' })), TODO, 'también en dólares');
  assert.equal(total(mov('gasto', 1000, '2027-01-10')), TODO - 1000);
  assert.equal(total(mov('gasto', 1000, '2027-01-25')), TODO, 'lo que tiene fecha de otro día todavía no cuenta');
});

test('lo apartado como ahorro ya está en tu banco y no se suma otra vez', () => {
  assert.equal(patrimonio(hacer([], { apartados: [{ id: 'a', monto: 70000, moneda: 'CRC', estado: 'ahorro' }] }), HOY).total, TODO);
});

test('que te presten no te hace tener más, y prestar sale aparte', () => {
  const con = (tipo, clase) => patrimonio(hacer([mov(tipo, 90000, '2027-01-10', { deudaId: 'ana' })], { deudas: [{ id: 'ana', clase, persona: 'Ana', moneda: 'CRC', saldo: 0 }] }), HOY);
  assert.equal(con('me_prestan', 'me_prestaron').total, TODO);
  assert.deepEqual([con('presto', 'preste').total, con('presto', 'preste').meDeben], [TODO - 90000, 90000]);
});

test('en el tiempo termina en lo de hoy, y cada punto usa solo lo de antes', () => {
  const estado = hacer([mov('gasto', 100000, '2026-12-10'), mov('ingreso', 400000, '2027-01-08'), mov('gasto', 5000, '2027-01-19', { cuentaId: 'visa' })]);
  const puntos = patrimonioEnElTiempo(estado, '2026-12-01', HOY);
  assert.deepEqual(puntos.map(({ fecha, monto }) => [fecha, monto]), [
    ['2026-12-01', TODO], ['2026-12-15', TODO - 100000], ['2026-12-31', TODO - 100000], ['2027-01-15', TODO + 300000], [HOY, TODO + 295000],
  ]);
  assert.equal(puntos.at(-1).monto, patrimonio(estado, HOY).total);
});

test('una compra a cuotas se debe desde el día en que la hiciste, no antes', () => {
  const estado = hacer([mov('gasto', 60000, '2027-01-08', { cuentaId: 'visa', planId: 'tv' })], {
    planes: [{ id: 'tv', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 6, primerCorte: '2027-01-28', cuotasPagadas: 0 }],
  });
  assert.deepEqual(patrimonioEnElTiempo(estado, '2026-12-31', HOY).map(({ monto }) => TODO - monto), [0, 60000, 60000]);
});

test('un préstamo sin nombre no aparece antes de que te lo dieran', () => {
  const estado = hacer([mov('me_prestan', 90000, '2027-01-08')]);
  assert.deepEqual(patrimonioEnElTiempo(estado, '2026-12-31', HOY).map(({ debo, monto }) => [debo, monto]), [[0, TODO], [90000, TODO], [90000, TODO]]);
});

test('un objetivo terminado sigue contando en el pasado y no hoy', () => {
  const cuentas = [CUENTAS[0], cuenta('viaje', 'ahorro', 'CRC', 60000, { vence: '2027-01-10', terminado: '2027-01-12' })];
  const estado = { ...hacer([mov('traslado', 60000, '2027-01-12', { cuentaId: 'viaje', destinoId: 'bac' })]), cuentas };
  assert.deepEqual(patrimonioEnElTiempo(estado, '2027-01-01', HOY).map(({ ahorros, monto }) => [ahorros, monto]), [[60000, 1060000], [0, 1060000], [0, 1060000]]);
});

test('el archivo para tu IA dice cuánto tienes en total', () => {
  assert.match(resumenTexto(hacer(), HOY), /En total, cuentas y ahorros menos lo que debo: ₡70\.500,00/);
});
