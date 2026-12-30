import test from 'node:test';
import assert from 'node:assert/strict';
import { resumen } from '../docs/js/motor.js';
import { loDeTarjeta, otroPago } from '../docs/js/pantallas/comprometido.js';
import { SIN_PROCESAR } from '../docs/js/tarjeta.js';
import { verTotalesEn } from '../docs/js/ui.js';

const HOY = '2026-12-31';
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 27, diaPago: 11, fechaInicial: '2026-11-01T00:00' };
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 50000000, fechaInicial: '2026-11-01T00:00' };
const plan = (id, total, plazo) => ({ id, cuentaId: 'visa', comercio: id, total, moneda: 'CRC', plazo, primerCorte: '2026-12-27', cuotasPagadas: 0 });
const compra = (id, monto, datos) => ({ id, tipo: 'gasto', cuentaId: 'visa', fecha: '2026-12-20T10:00', monto, moneda: 'CRC', estado: 'ok', ...datos });
const pago = (monto) => ({ id: 'pago', tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa', fecha: `${HOY}T09:00`, monto, moneda: 'CRC', estado: 'ok' });
const ver = (extra, hoy = HOY) => resumen({
  cuentas: [bac, visa], movimientos: [], planes: [], deudas: [], fijos: [], apartados: [], dolar: [],
  config: { quincena: { monto: 30000000, moneda: 'CRC', cuentaId: 'bac' }, feriados: ['12-25', '01-01'], tasaRef: 500 }, ...extra,
}, hoy);
const suma = (separado) => separado.reduce((total, { monto }) => total + monto, 0);

test('el comprometido dice de qué está hecho, y siempre suma lo mismo', () => {
  const r = ver({
    movimientos: [compra('super', 3000000), compra('ropa', 1000, { moneda: 'USD', fecha: '2026-12-29T10:00' })],
    planes: [plan('tele', 6000000, 6), plan('silla', 900000, 3)],
    deudas: [{ id: 'banco', clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 50000000, fecha: '2026-11-01T00:00', cuota: 4000000, proximo: '2027-01-05', diaPago: 5 }],
    fijos: [{ id: 'luz', nombre: 'Luz', monto: 2000000, moneda: 'CRC', dia: 10, cadaMeses: 1, proximo: '2027-01-10' },
      { id: 'cable', nombre: 'Cable', monto: 2000, moneda: 'USD', dia: 20, cadaMeses: 1, proximo: '2027-01-20' }],
  });
  assert.deepEqual(r.separado.map(({ clase, nombre, vence, monto, compras, cuotas, planes }) => ({ clase, nombre, vence, monto, compras, cuotas, planes })), [
    { clase: 'tarjeta', nombre: 'Visa', vence: '2027-01-11', monto: 4300000, compras: 3000000, cuotas: 1300000, planes: [{ id: 'tele', monto: 1000000 }, { id: 'silla', monto: 300000 }] },
    { clase: 'tarjeta', nombre: 'Visa', vence: '2027-02-11', monto: 1800000, compras: 500000, cuotas: 1300000, planes: [{ id: 'tele', monto: 1000000 }, { id: 'silla', monto: 300000 }] },
    { clase: 'cuota', nombre: 'Banco', vence: '2027-01-05', monto: 4000000, compras: undefined, cuotas: undefined, planes: undefined },
    { clase: 'fijo', nombre: 'Luz', vence: '2027-01-10', monto: 2000000, compras: undefined, cuotas: undefined, planes: undefined },
  ]);
  assert.equal(r.comprometido, suma(r.separado));
});

test('si pagaste lo procesado, lo que queda es la compra sin procesar y no una cuota', () => {
  const cortaEl16 = { ...visa, diaCorte: 16, diaPago: 29 };
  const movimientos = [compra('super', 3000000, { fecha: '2026-12-10T10:00' }), compra('cena', 700000, { fecha: '2026-12-11T10:00', fechaCargo: SIN_PROCESAR }), { ...pago(4000000), fecha: '2026-12-16T09:00' }];
  const { separado, comprometido } = ver({ cuentas: [bac, cortaEl16], movimientos, planes: [{ ...plan('tele', 6000000, 6), primerCorte: '2026-12-16' }] }, '2026-12-16');
  assert.deepEqual(separado.map(({ vence, monto, compras, cuotas, planes }) => [vence, monto, compras, cuotas, planes]), [['2026-12-29', 700000, 700000, 0, []]]);
  assert.equal(comprometido, 700000);
});

test('si pagaste una parte, primero se cubren las compras y lo que falta es cuota', () => {
  const movimientos = [compra('super', 3000000), pago(3500000)];
  const { separado } = ver({ movimientos, planes: [plan('tele', 6000000, 6)] });
  assert.deepEqual(separado.map(({ monto, compras, cuotas, planes }) => [monto, compras, cuotas, planes]), [[500000, 0, 500000, [{ id: 'tele', monto: 500000 }]], [1000000, 0, 1000000, [{ id: 'tele', monto: 1000000 }]]]);
  const dos = ver({ movimientos, planes: [plan('tele', 1800000, 6), plan('silla', 2100000, 3)] }).separado[0];
  assert.deepEqual([dos.monto, dos.planes], [500000, [{ id: 'silla', monto: 500000 }]], 'igual que en la pantalla de la tarjeta');
});

test('lo apartado para otra quincena no está comprometido todavía', () => {
  const movimientos = [compra('super', 3000000, { asignacion: [{ fecha: '2027-01-15', monto: 3000000 }], fecha: '2026-12-30T10:00' })];
  assert.deepEqual(ver({ movimientos }).separado, []);
  assert.equal(ver({ movimientos }).comprometido, 0);
});

test('la pantalla dice cada cosa en la moneda elegida, y al lado la suya', () => {
  const estado = {
    movimientos: [compra('super', 3000000)], dolar: [{ id: '2026-12-24', compra: 440, venta: 455 }],
    planes: [plan('tele', 6000000, 6), { ...plan('juego', 60000, 6), moneda: 'USD' }],
    fijos: [{ id: 'cable', nombre: 'Cable', monto: 2000, moneda: 'USD', dia: 10, cadaMeses: 1, proximo: '2027-01-10' },
      { id: 'seguro', nombre: 'Seguro', monto: 1000, moneda: 'USD', enColones: true, dia: 9, cadaMeses: 1, proximo: '2027-01-09' }],
  };
  const { separado } = ver(estado);
  const filas = () => separado.flatMap((parte) => (parte.clase === 'tarjeta' ? loDeTarjeta(estado, parte) : [otroPago(parte, HOY)])).map(({ titulo, detalle, otra, valor, href }) => [titulo, detalle, otra, valor, href]);
  try {
    verTotalesEn('CRC', 500);
    assert.deepEqual(filas(), [
      ['Compras', undefined, undefined, '₡30.000', '#tarjeta/visa'],
      ['tele', 'Cuota a tasa cero', undefined, '₡10.000', '#tarjeta/visa'],
      ['juego', 'Cuota a tasa cero', '$100', '₡44.000', '#tarjeta/visa'],
      ['tele', 'Cuota a tasa cero', undefined, '₡10.000', '#tarjeta/visa'],
      ['juego', 'Cuota a tasa cero', '$100', '₡44.000', '#tarjeta/visa'],
      ['Seguro', 'Vence el 9 ene', '$10', '₡4.550', '#deudas'],
      ['Cable', 'Vence el 10 ene', '$20', '₡10.000', '#deudas'],
    ]);
    verTotalesEn('USD', 500);
    assert.deepEqual(filas().map(([titulo, , otra, valor]) => [titulo, otra, valor]), [
      ['Compras', '₡30.000', '$60'], ['tele', '₡10.000', '$20'], ['juego', '₡44.000', '$88'], ['tele', '₡10.000', '$20'], ['juego', '₡44.000', '$88'], ['Seguro', '₡4.550', '$9,10'], ['Cable', undefined, '$20'],
    ], 'en dólares suma lo mismo que en Inicio');
  } finally {
    verTotalesEn('CRC');
  }
});

test('sin el dólar del BAC, las cuotas en dólares se suman con el de los totales y nada queda en negativo', () => {
  const enDolares = (id) => ({ ...plan(id, 101, 1), moneda: 'USD' });
  const { separado: [parte] } = ver({ planes: [enDolares('a'), enDolares('b')], config: { quincena: { monto: 30000000, moneda: 'CRC', cuentaId: 'bac' }, feriados: ['12-25', '01-01'], tasaRef: 505.55 } });
  assert.deepEqual([parte.monto, parte.compras, parte.cuotas], [102121, 0, 102121]);
  assert.deepEqual(parte.planes, [{ id: 'a', monto: 51061, tasa: 505.55 }, { id: 'b', monto: 51060, tasa: 505.55 }]);
});

test('un pago que ya pasó dice Venció', () => {
  const pago = { clase: 'fijo', nombre: 'Cable', vence: '2026-12-20', montos: { CRC: 100000 }, monto: 100000 };
  assert.equal(otroPago(pago, HOY).detalle, 'Venció el 20 dic');
  assert.equal(otroPago({ ...pago, vence: HOY }, HOY).detalle, `Vence el ${Number(HOY.slice(8))} dic`);
});

test('lo de una fecha importante sale con su día y lleva a ella', () => {
  const [parte] = ver({ apartados: [{ id: 'cumple', nombre: 'Cumpleaños', fecha: '2027-01-09', monto: 2500000, moneda: 'CRC', estado: 'activo' }] }).separado;
  const { titulo, detalle, valor, href, icono } = otroPago(parte, HOY);
  assert.deepEqual([titulo, detalle, valor, href, icono], ['Cumpleaños', 'Es el 9 ene', '₡25.000', '#fecha/cumple', 'gift']);
});
