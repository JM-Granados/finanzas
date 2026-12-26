import test from 'node:test';
import assert from 'node:assert/strict';
import { deudaEnElTiempo, gastosDe, porCategoria, porQuincena } from '../docs/js/analisis.js';
import { totales } from '../docs/js/deudas.js';
import { resumenTexto } from '../docs/js/exportar.js';

const HOY = '2027-02-20';
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 100000000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const hacer = (movimientos, extra) => ({
  cuentas: [bac, visa], movimientos, planes: [], deudas: [], fijos: [], apartados: [], categorias: [], config: { feriados: [], tasaRef: 500 }, ...extra,
});
let n = 0;
const mov = (tipo, monto, fecha, extra) => ({
  id: `m${n += 1}`, tipo, monto, moneda: 'CRC', cuentaId: 'bac', fecha: `${fecha}T10:00`, estado: 'ok', origen: 'manual', ...extra,
});
const en = (categoriaId, subtipoId) => ({ categoriaId, subtipoId });
const febrero = (estado) => porCategoria(estado, '2027-02-01', '2027-02-28');

test('Uber suma dentro de Transporte, de mayor a menor', () => {
  const estado = hacer([
    mov('gasto', 2000, '2027-02-02', en('transporte', 'uber')), mov('gasto', 3000, '2027-02-03', en('transporte', 'didi')),
    mov('gasto', 4000, '2027-02-04', en('transporte', 'uber')), mov('gasto', 10000, '2027-02-05', en('comida', 'antojos')),
    mov('gasto', 500, '2027-02-06', { categoriaId: 'comida' }), mov('gasto', 100, '2027-02-06'), mov('gasto', 9999, '2027-01-31', en('comida')),
  ]);
  assert.deepEqual(febrero(estado), {
    total: 19600,
    categorias: [
      { id: 'comida', monto: 10500, tipos: [{ id: 'antojos', monto: 10000 }, { id: undefined, monto: 500 }] },
      { id: 'transporte', monto: 9000, tipos: [{ id: 'uber', monto: 6000 }, { id: 'didi', monto: 3000 }] },
      { id: undefined, monto: 100, tipos: [{ id: undefined, monto: 100 }] },
    ],
  });
});

test('pagar la tarjeta, pasar plata, prestar y lo ignorado no son gasto', () => {
  const compra = mov('gasto', 7000, '2027-02-02', { cuentaId: 'visa', ...en('comida') });
  const otros = [
    mov('traslado', 7000, '2027-02-11', { destinoId: 'visa' }), mov('de_paso_salida', 1000, '2027-02-03'), mov('de_paso_entrada', 1000, '2027-02-03'),
    mov('presto', 2000, '2027-02-04'), mov('me_prestan', 2000, '2027-02-04'), mov('ajuste_menos', 300, '2027-02-05'),
    mov('gasto', 8000, '2027-02-05', { estado: 'ignorado' }),
  ];
  assert.deepEqual(febrero(hacer([compra, ...otros])), febrero(hacer([compra])));
  assert.equal(febrero(hacer([compra])).total, 7000);
});

test('una compra a tasa cero suma solo su cuota de cada mes, desde el día de la compra', () => {
  const estado = hacer([mov('gasto', 60001, '2027-01-31', { cuentaId: 'visa', planId: 'tv', ...en('compras', 'hogar') })], {
    planes: [{ id: 'tv', cuentaId: 'visa', total: 60001, moneda: 'CRC', plazo: 3, primerCorte: '2027-02-28', cuotasPagadas: 0 }],
  });
  const gastos = gastosDe(estado, '2027-01-01', '2027-12-31');
  assert.deepEqual(gastos.map(({ fecha, monto }) => [fecha, monto]), [['2027-01-31', 20000], ['2027-02-28', 20000], ['2027-03-31', 20001]]);
  assert.deepEqual(febrero(estado).categorias, [{ id: 'compras', monto: 20000, tipos: [{ id: 'hogar', monto: 20000 }] }]);
});

test('una compra a cuotas de antes de usar la app cuenta en cada corte que falta', () => {
  const estado = hacer([], { planes: [{ id: 'cel', cuentaId: 'visa', comercio: 'Tienda', total: 60000, moneda: 'USD', plazo: 6, primerCorte: '2026-10-28', cuotasPagadas: 3 }] });
  assert.deepEqual(gastosDe(estado, '2026-01-01', '2027-12-31').map(({ fecha, monto }) => [fecha, monto]),
    [['2027-01-28', 5000000], ['2027-02-28', 5000000], ['2027-03-28', 5000000]]);
});

test('un pago extra a tasa cero no cambia lo que costó la compra', () => {
  const planes = [{ id: 'tv', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 3, primerCorte: '2027-01-28', cuotasPagadas: 0 }];
  const compra = mov('gasto', 60000, '2027-01-05', { cuentaId: 'visa', planId: 'tv' });
  const extra = mov('traslado', 40000, '2027-01-20', { destinoId: 'visa', planId: 'tv' });
  assert.equal(gastosDe(hacer([compra, extra], { planes }), '2027-01-01', '2027-12-31').reduce((t, { monto }) => t + monto, 0), 60000);
});

test('de un préstamo solo cuentan los intereses, y los dólares van a colones', () => {
  const estado = hacer([
    mov('abono_mio', 10000000, '2027-02-05', { deudaId: 'banco' }), mov('gasto', 1000, '2027-02-06', { cuentaId: 'visa', moneda: 'USD' }),
    mov('gasto', 1000, '2027-02-06', { moneda: 'USD', montoCuenta: 510000 }),
  ], { deudas: [{ id: 'banco', clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 100000000, fecha: '2027-01-10T08:00', cuota: 10000000, diaPago: 5, proximo: '2027-02-05', tasaAnual: 12 }] });
  assert.deepEqual(febrero(estado).categorias.map(({ id, monto }) => [id, monto]), [[undefined, 1010000], ['finanzas', 1000000]]);
});

test('cada quincena va de un día de pago al siguiente, y la quincena cuenta en la suya', () => {
  const estado = hacer([
    mov('ingreso', 40000000, '2027-01-18', { quincena: '2027-01-15' }), mov('ingreso', 500, '2027-01-28'), mov('gasto', 900, '2027-01-14'),
    mov('gasto', 1000, '2027-01-15'), mov('gasto', 2000, '2027-01-28'), mov('gasto', 4000, '2027-01-29'), mov('de_paso_entrada', 77, '2027-01-20'),
  ]);
  assert.deepEqual(porQuincena(estado, '2027-01-15', '2027-02-14'), [
    { desde: '2027-01-15', hasta: '2027-01-28', entra: 40000500, sale: 3000 },
    { desde: '2027-01-29', hasta: '2027-02-14', entra: 0, sale: 4000 },
  ]);
});

test('una devolución de la tarjeta no es un ingreso', () => {
  const estado = hacer([mov('ingreso', 500, '2027-01-16'), mov('ingreso', 27500, '2027-01-17', { cuentaId: 'visa' })]);
  assert.equal(porQuincena(estado, '2027-01-15', '2027-02-14')[0].entra, 500);
});

test('la deuda en el tiempo termina en lo que dice Deudas y no salta por lo que ya debías', () => {
  const planes = [{ id: 'tv', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 3, primerCorte: '2027-01-28', cuotasPagadas: 0 }];
  const estado = hacer([
    mov('gasto', 60000, '2027-01-20', { cuentaId: 'visa', planId: 'tv' }), mov('gasto', 5000, '2027-01-05', { cuentaId: 'visa' }),
    mov('traslado', 25000, '2027-02-10', { destinoId: 'visa' }), mov('me_prestan', 3000, '2027-02-01', { deudaId: 'ana' }),
  ], { planes, deudas: [
    { id: 'ana', clase: 'me_prestaron', persona: 'Ana', moneda: 'CRC', saldo: 0 },
    { id: 'viejo', clase: 'me_prestaron', persona: 'Leo', moneda: 'CRC', saldo: 100000, fecha: '2027-02-15T08:00' },
  ] });
  assert.deepEqual(deudaEnElTiempo(estado, '2027-01-01', HOY), [
    { fecha: '2027-01-01', monto: 100000 }, { fecha: '2027-01-15', monto: 105000 }, { fecha: '2027-01-29', monto: 165000 },
    { fecha: '2027-02-15', monto: 143000 }, { fecha: '2027-02-20', monto: 143000 },
  ]);
  assert.equal(deudaEnElTiempo(estado, '2027-01-01', HOY).at(-1).monto, totales(estado, HOY).debo);
});

test('corregir el saldo de un préstamo no cambia lo que debías antes', () => {
  const deuda = { id: 'bn', clase: 'banco', persona: 'BN', moneda: 'CRC', saldo: 70000, fecha: '2027-02-16T08:00' };
  const estado = hacer([
    mov('abono_mio', 12000, '2027-01-29', { deudaId: 'bn', interes: 2000 }), mov('abono_mio', 20000, '2027-02-10', { deudaId: 'bn', interes: 0 }),
    mov('abono_mio', 5000, '2027-02-18', { deudaId: 'bn' }), mov('abono_mio', 900, '2027-02-11', { deudaId: 'bn', interes: 0, estado: 'ignorado' }),
  ], { deudas: [deuda] });
  assert.deepEqual(deudaEnElTiempo(estado, '2027-01-01', HOY).map(({ monto }) => monto), [100000, 100000, 90000, 70000, 65000]);
});

test('el archivo para tu IA trae el gasto de la quincena, con su tope', () => {
  const movimientos = [mov('gasto', 200000, '2027-02-16', en('transporte', 'uber')), mov('gasto', 100, '2027-02-02', en('comida'))];
  const texto = resumenTexto(hacer(movimientos), HOY);
  assert.ok(texto.includes('Gasto de esta quincena por categoría (del 2027-02-15 al 2027-02-25)\n- Transporte: ₡2.000,00 (Uber ₡2.000,00)\n\n'), texto);
  const conTope = resumenTexto(hacer(movimientos, { categorias: [{ id: 'transporte', nombre: 'Transporte', subtipos: [{ id: 'uber', nombre: 'Uber', presupuesto: { monto: 500000 } }] }] }), HOY);
  assert.ok(conTope.includes('- Transporte: ₡2.000,00 de un tope de ₡5.000,00 (Uber ₡2.000,00)'), conTope);
});
