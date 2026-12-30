import test from 'node:test';
import assert from 'node:assert/strict';
import { porCategoria, porQuincena } from '../docs/js/analisis.js';
import { cierreDe, cierreReciente } from '../docs/js/cierre.js';
import { presupuestos } from '../docs/js/presupuesto.js';

const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 0, fechaInicial: '2026-12-15T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-15T08:00' };
const categorias = [
  { id: 'comida', nombre: 'Comida', subtipos: [], presupuesto: { monto: 10000 } },
  { id: 'transporte', nombre: 'Transporte', subtipos: [], presupuesto: { monto: 5000 } },
];
let n = 0;
const mov = (tipo, monto, fecha, extra) => ({ id: `m${n += 1}`, tipo, monto, moneda: 'CRC', cuentaId: 'bac', fecha: `${fecha}T10:00`, estado: 'ok', origen: 'manual', ...extra });
const hacer = (movimientos, extra) => ({
  cuentas: [bac, visa], movimientos, planes: [], deudas: [], fijos: [], apartados: [], categorias, config: { feriados: [], tasaRef: 500 }, ...extra,
});
const estado = hacer([
  mov('ingreso', 40000, '2026-12-15', { quincena: '2026-12-15' }), mov('gasto', 6000, '2026-12-18', { categoriaId: 'comida' }),
  mov('ingreso', 40000, '2026-12-31', { quincena: '2026-12-31' }), mov('gasto', 12000, '2027-01-04', { categoriaId: 'comida', cuentaId: 'visa' }),
  mov('gasto', 3000, '2027-01-05', { categoriaId: 'transporte' }), mov('traslado', 2000, '2027-01-06', { destinoId: 'visa' }),
  mov('gasto', 900, '2027-01-15', { categoriaId: 'comida' }),
]);

test('el resumen de una quincena dice lo mismo que Análisis', () => {
  const c = cierreDe(estado, '2026-12-31', '2027-01-16');
  const { desde, hasta } = c.periodo;
  assert.deepEqual([desde, hasta, c.cerrado], ['2026-12-31', '2027-01-14', true]);
  assert.equal(c.gasto, porCategoria(estado, desde, hasta).total);
  const [{ entra, sale }] = porQuincena(estado, desde, hasta);
  assert.deepEqual([c.entro, c.gasto], [entra, sale]);
  assert.deepEqual([c.entro, c.gasto, c.antes], [40000, 15000, 6000]);
  assert.deepEqual(c.pasadas, presupuestos(estado, c.periodo, '2027-01-16').categorias.filter(({ queda }) => queda < 0));
  assert.deepEqual(c.pasadas.map(({ id, queda }) => [id, queda]), [['comida', -2000]]);
  assert.equal(c.conTope, true);
  const justo = cierreDe({ ...estado, movimientos: [...estado.movimientos, mov('gasto', 2000, '2027-01-05', { categoriaId: 'transporte' })] }, '2026-12-31', '2027-01-16');
  assert.deepEqual(justo.pasadas.map(({ id }) => id), ['comida']);
  assert.equal(cierreDe(estado, '2026-12-31', '2027-01-14').cerrado, false);
});

test('dice cuánto cambió lo que debes, desde el día antes de empezar', () => {
  const con = (extra) => cierreDe({ ...estado, movimientos: [...estado.movimientos, mov('gasto', 7000, '2026-12-20', { cuentaId: 'visa' }), ...extra] }, '2026-12-31', '2027-01-16').deuda;
  assert.deepEqual(con([]), { antes: 7000, despues: 17000 });
  assert.deepEqual(con([mov('gasto', 500, '2026-12-31', { cuentaId: 'visa' })]), { antes: 7000, despues: 17500 });
  assert.deepEqual(con([mov('traslado', 15000, '2027-01-14', { destinoId: 'visa' })]), { antes: 7000, despues: 2000 });
  assert.deepEqual(con([mov('traslado', 15000, '2027-01-15', { destinoId: 'visa' })]), { antes: 7000, despues: 17000 });
});

test('sin pedir una, muestra la última que terminó', () => {
  assert.equal(cierreDe(estado, undefined, '2027-01-16').periodo.id, '2026-12-31');
  assert.equal(cierreDe(estado, undefined, '2026-12-16').cerrado, false);
  assert.equal(cierreDe(hacer([]), '2026-12-31', '2027-01-16').conTope, true);
  assert.equal(cierreDe(hacer([], { categorias: [] }), '2026-12-31', '2027-01-16').conTope, false);
  const soloFijos = hacer([mov('gasto', 900, '2027-01-05', { categoriaId: 'casa', fijoId: 'f' }), mov('gasto', 500, '2027-01-05', { categoriaId: 'casa' })], { categorias: [{ id: 'casa', nombre: 'Casa', subtipos: [] }] });
  const { conTope, pasadas } = cierreDe(soloFijos, '2026-12-31', '2027-01-16');
  assert.deepEqual([conTope, pasadas], [false, []], 'un pago fijo no es un tope');
});

test('la primera quincena no se compara con una que no existe', () => {
  assert.equal(cierreDe(estado, '2026-12-15', '2027-01-16').antes, null);
});

test('se ofrece los cinco días siguientes, y solo si la quincena está completa', () => {
  const cuando = (hoy, e = estado) => cierreReciente(e, hoy)?.id;
  assert.equal(cuando('2027-01-14'), undefined);
  assert.deepEqual(['2027-01-15', '2027-01-19'].map((hoy) => cuando(hoy)), ['2026-12-31', '2026-12-31']);
  assert.equal(cuando('2027-01-20'), undefined);
  const tarde = { ...estado, cuentas: [{ ...bac, fechaInicial: '2027-01-02T08:00' }] };
  assert.equal(cuando('2027-01-15', tarde), undefined);
});
