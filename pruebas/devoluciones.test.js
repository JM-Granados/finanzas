import test from 'node:test';
import assert from 'node:assert/strict';
import { gastosDe, ingresosDe, porCategoria } from '../docs/js/analisis.js';
import { aCSV } from '../docs/js/exportar.js';
import { saldoBanco } from '../docs/js/motor.js';
import { movimientoDesde } from '../docs/js/registro.js';
import { clasificar, gastosParaDevolver } from '../docs/js/revision.js';

const HOY = '2026-12-24';
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 10000000, fechaInicial: '2026-09-01T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-09-01T08:00' };
const hacer = (movimientos, extra) => ({
  cuentas: [bac, visa], movimientos, planes: [], deudas: [], fijos: [], apartados: [], categorias: [], correos: [], config: { tasaRef: 500, feriados: [] }, ...extra,
});
const cena = (extra) => ({
  id: 'cena', tipo: 'gasto', fecha: '2026-12-12T20:00', monto: 2000000, moneda: 'CRC', cuentaId: 'visa', comercio: 'SODA EJEMPLO',
  categoriaId: 'comida', subtipoId: 'restaurante', origen: 'bac', estado: 'ok', ...extra,
});
const vuelve = (extra) => ({
  id: 'sinpe-1', tipo: 'ingreso', fecha: '2026-12-20T09:00', monto: 500000, moneda: 'CRC', cuentaId: 'bac', origen: 'bac', estado: 'ok', devuelveId: 'cena', ...extra,
});
const total = (lista) => lista.reduce((suma, { monto }) => suma + monto, 0);
const gastado = (estado, desde = '2026-09-01', hasta = HOY) => total(gastosDe(estado, desde, hasta));
const ingresado = (estado) => total(ingresosDe(estado, '2026-09-01', HOY));

test('lo que te devuelven baja el gasto en su fecha y su categoría, y no es ingreso', () => {
  const estado = hacer([cena(), vuelve()]);
  assert.equal(gastado(estado, '2026-12-01', '2026-12-14'), 1500000);
  assert.equal(gastado(estado, '2026-12-15', HOY), 0);
  assert.deepEqual(porCategoria(estado, '2026-12-01', HOY).categorias, [{ id: 'comida', monto: 1500000, tipos: [{ id: 'restaurante', monto: 1500000 }] }]);
  assert.equal(ingresado(estado), 0);
  assert.equal(saldoBanco(bac, estado.movimientos, HOY), 10500000);
  assert.equal(gastosDe(estado, '2026-12-01', HOY)[0].devuelto, 500000);
});

test('una devolución de 275 en la tarjeta baja ese gasto en 275', () => {
  const viaje = cena({ id: 'viaje', monto: 180000, categoriaId: 'transporte', subtipoId: 'didi' });
  assert.equal(gastado(hacer([viaje, vuelve({ id: 'devolucion-1', cuentaId: 'visa', monto: 27500, devuelveId: 'viaje' })])), 152500);
});

test('varias devoluciones se suman, pero el gasto nunca baja de cero', () => {
  assert.equal(gastado(hacer([cena(), vuelve(), vuelve({ id: 'sinpe-2', monto: 700000 })])), 800000);
  assert.equal(gastado(hacer([cena(), vuelve({ monto: 2500000 })])), 0);
});

test('si el gasto está dividido, solo baja la parte tuya', () => {
  const partes = [{ tipo: 'de_paso_salida', monto: 1200000 }, { tipo: 'gasto', monto: 300000, categoriaId: 'casa' }, { tipo: 'gasto', monto: 500000, categoriaId: 'comida' }];
  const estado = hacer([cena({ categoriaId: undefined, partes }), vuelve()]);
  assert.deepEqual(gastosDe(estado, '2026-12-01', HOY).map(({ categoriaId, monto }) => [categoriaId, monto]), [['casa', 0], ['comida', 300000]]);
});

test('si el gasto ya no está o dejó de ser gasto, la plata vuelve a ser ingreso', () => {
  assert.equal(ingresado(hacer([vuelve()])), 500000);
  assert.equal(ingresado(hacer([cena({ estado: 'ignorado' }), vuelve()])), 500000);
  assert.equal(ingresado(hacer([cena({ tipo: 'de_paso_salida' }), vuelve()])), 500000);
  assert.equal(ingresado(hacer([vuelve({ cuentaId: 'visa' })])), 0);
});

test('una devolución ignorada no baja nada', () => {
  assert.equal(gastado(hacer([cena(), vuelve({ estado: 'ignorado' })])), 2000000);
});

test('ofrece los gastos de los últimos tres meses donde cabe la devolución, primero los del mismo comercio', () => {
  const ids = (estado, m) => gastosParaDevolver(estado, m).map(({ m: { id } }) => id);
  const m = vuelve({ estado: 'por_revisar', devuelveId: undefined, comercio: 'TIENDA EJEMPLO' });
  const estado = hacer([
    m, cena(), cena({ id: 'ropa', comercio: 'TIENDA EJEMPLO', fecha: '2026-11-02T10:00' }), cena({ id: 'chico', monto: 499999 }), cena({ id: 'justo', monto: 500000, fecha: '2026-12-19T10:00' }),
    cena({ id: 'viejo', fecha: '2026-09-10T10:00' }), cena({ id: 'despues', fecha: '2026-12-21T10:00' }), cena({ id: 'no', estado: 'ignorado' }),
    cena({ id: 'tv', planId: 'tv' }), cena({ id: 'perdido', cuentaId: undefined, deudaId: 'ana' }), cena({ id: 'paso', tipo: 'de_paso_salida' }),
    cena({ id: 'dolares', monto: 1000, moneda: 'USD', fecha: '2026-12-10T10:00' }),
  ]);
  assert.deepEqual(ids(estado, m), ['ropa', 'justo', 'cena', 'dolares']);
  assert.deepEqual(ids({ ...estado, config: { feriados: [] } }, m), ['ropa', 'justo', 'cena']);
  assert.deepEqual(ids({ ...estado, config: { feriados: [] } }, { ...m, moneda: 'USD' }), []);
});

test('un SINPE sin comercio ordena los gastos por fecha', () => {
  const m = vuelve({ estado: 'por_revisar', devuelveId: undefined });
  const estado = hacer([m, cena(), cena({ id: 'pago', comercio: undefined, fecha: '2026-12-02T10:00' })]);
  assert.deepEqual(gastosParaDevolver(estado, m).map(({ m: { id } }) => id), ['cena', 'pago']);
});

test('lo ya devuelto por otros deja menos por devolver, y el gasto elegido siempre aparece', () => {
  const otros = [vuelve({ id: 'a', monto: 800000 }), vuelve({ id: 'b', monto: 800000 })];
  const m = vuelve({ estado: 'por_revisar', devuelveId: undefined });
  assert.deepEqual(gastosParaDevolver(hacer([cena(), ...otros, m]), m), []);
  const elegida = vuelve({ monto: 9900000 });
  assert.deepEqual(gastosParaDevolver(hacer([cena(), elegida]), elegida).map(({ m: { id } }) => id), ['cena']);
});

test('al revisar, "me devuelven" pide el gasto y no pide categoría', () => {
  const m = vuelve({ estado: 'por_revisar', devuelveId: undefined });
  const estado = hacer([cena(), m]);
  assert.throws(() => clasificar(estado, m, { tipo: 'me_devuelven' }, HOY), /Elige el gasto/);
  const { movimientos: [listo] } = clasificar(estado, m, { tipo: 'me_devuelven', devuelveId: 'cena', categoriaId: 'ingresos' }, HOY);
  assert.deepEqual([listo.tipo, listo.devuelveId, listo.categoriaId, listo.estado], ['ingreso', 'cena', undefined, 'ok']);
  const { movimientos: [ingreso] } = clasificar(estado, m, { tipo: 'ingreso', devuelveId: '', categoriaId: 'ingresos' }, HOY);
  assert.deepEqual([ingreso.devuelveId, ingreso.categoriaId], [undefined, 'ingresos']);
});

test('editar la descripción conserva a cuál gasto devuelve; quitarlo o cambiar el tipo lo suelta', () => {
  const estado = hacer([cena(), vuelve()]);
  const editar = (extra) => movimientoDesde(estado, { ...vuelve(), devuelveId: undefined, ...extra }, HOY).movimientos[0].devuelveId;
  const { devuelveId, ...sinCampo } = vuelve();
  assert.equal(movimientoDesde(estado, { ...sinCampo, descripcion: 'Ana' }, HOY).movimientos[0].devuelveId, 'cena');
  assert.equal(editar({ devuelveId: 'cena' }), 'cena');
  assert.equal(editar({}), undefined);
  assert.equal(editar({ devuelveId: 'cena', tipo: 'de_paso_entrada' }), undefined);
});

test('en el CSV una devolución se llama así', () => {
  const [columnas, ...filas] = aCSV(hacer([cena(), vuelve()])).split('\n').map((fila) => fila.split(','));
  assert.deepEqual(filas.map((fila) => fila[columnas.indexOf('movimiento')]), ['Gasto', 'Devolución']);
});
