import test from 'node:test';
import assert from 'node:assert/strict';
import { DEUDAS, deudaEnElTiempo, gastosDe, nombreDeDeuda, porCategoria, porQuincena } from '../docs/js/analisis.js';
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

test('una compra a tasa cero no es gasto al comprarla, sino cuando pagas cada cuota', () => {
  const compra = mov('gasto', 60001, '2027-01-31', { cuentaId: 'visa', planId: 'tv', ...en('compras', 'hogar') });
  const otra = mov('gasto', 7000, '2027-02-02', { cuentaId: 'visa', ...en('comida') });
  const planes = [{ id: 'tv', cuentaId: 'visa', total: 60001, moneda: 'CRC', plazo: 3, primerCorte: '2027-02-28', cuotasPagadas: 0 }];
  const con = (...pagos) => hacer([compra, otra, ...pagos.map(([monto, fecha]) => mov('traslado', monto, fecha, { destinoId: 'visa' }))], { planes });
  assert.equal(febrero(con()).total, 7000);
  const estado = con([27000, '2027-02-26'], [20000, '2027-04-10']);
  assert.deepEqual(gastosDe(estado, '2027-01-01', '2027-12-31').map(({ fecha, monto, numero, categoriaId }) => [fecha, monto, numero, categoriaId]),
    [['2027-02-02', 7000, undefined, 'comida'], ['2027-02-26', 20000, 1, DEUDAS], ['2027-04-10', 20000, 2, DEUDAS]]);
  assert.deepEqual(febrero(estado), {
    total: 27000, categorias: [{ id: DEUDAS, monto: 20000, tipos: [{ id: 'tv', monto: 20000 }] }, { id: 'comida', monto: 7000, tipos: [{ id: undefined, monto: 7000 }] }],
  });
  assert.equal(febrero(con([27000, '2027-01-31'])).total, 7000, 'pagada en enero, no suma en febrero');
});

test('lo pagado de una compra a cuotas suma lo que costó, ni más ni menos, y en dólares va a colones', () => {
  const planes = [{ id: 'cel', cuentaId: 'visa', comercio: 'Tienda', total: 60000, moneda: 'USD', plazo: 6, primerCorte: '2026-10-28', cuotasPagadas: 3 }];
  const pagar = (monto, fecha, extra) => mov('traslado', monto * 500, fecha, { destinoId: 'visa', montoDestino: monto, monedaDestino: 'USD', ...extra });
  assert.deepEqual(gastosDe(hacer([], { planes }), '2026-01-01', '2027-12-31'), []);
  const estado = hacer([pagar(12000, '2027-01-10'), pagar(5000, '2027-01-20', { planId: 'cel' }), pagar(30000, '2027-02-08')], { planes });
  const gastos = gastosDe(estado, '2026-01-01', '2027-12-31');
  assert.equal(gastos.reduce((t, { monto }) => t + monto, 0), 30000 * 500);
  assert.equal(porCategoria(estado, '2027-01-01', '2027-01-31').total, 17000 * 500);
});

test('un préstamo cuenta todo lo que pagas, el día en que lo pagas, y los dólares van a colones', () => {
  const estado = hacer([
    mov('abono_mio', 10000000, '2027-02-05', { deudaId: 'banco' }), mov('abono_mio', 300, '2027-02-07', { deudaId: 'banco', extra: true }), mov('abono_mio', 50, '2027-02-08'),
    mov('gasto', 1000, '2027-02-06', { cuentaId: 'visa', moneda: 'USD' }), mov('gasto', 1000, '2027-02-06', { moneda: 'USD', montoCuenta: 510000 }),
    mov('abono_mio', 77, '2027-02-09', { deudaId: 'banco', estado: 'ignorado' }), mov('abono_recibido', 88, '2027-02-09', { deudaId: 'ana' }),
  ], { deudas: [{ id: 'banco', clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 100000000, fecha: '2027-01-10T08:00', cuota: 10000000, diaPago: 5, proximo: '2027-02-05', tasaAnual: 12 }] });
  assert.deepEqual(febrero(estado).categorias, [
    { id: DEUDAS, monto: 10000350, tipos: [{ id: 'banco', monto: 10000300 }, { id: undefined, monto: 50 }] },
    { id: undefined, monto: 1010000, tipos: [{ id: undefined, monto: 1010000 }] },
  ]);
});

test('cada deuda sale con su nombre', () => {
  const estado = { planes: [{ id: 'tv', comercio: 'Televisor' }, { id: 'x' }], deudas: [{ id: 'banco', persona: 'Banco' }] };
  assert.deepEqual(['tv', 'x', 'banco', undefined].map((id) => nombreDeDeuda(estado, id)), ['Televisor', 'Compra a cuotas', 'Banco', 'Préstamo sin nombre']);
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
  const deudas = [{ id: 'bn', clase: 'banco', persona: 'Banco 1234', moneda: 'CRC', saldo: 9000000 }];
  const conDeuda = resumenTexto(hacer([...movimientos, mov('abono_mio', 500000, '2027-02-17', { deudaId: 'bn' })], { deudas }), HOY);
  assert.ok(conDeuda.includes('- Cuotas y préstamos: ₡5.000,00 (Banco '), conDeuda);
  assert.ok(!conDeuda.includes('1234'));
});
