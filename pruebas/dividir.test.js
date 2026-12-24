import test from 'node:test';
import assert from 'node:assert/strict';
import { gastosDe, ingresosDe, porQuincena } from '../docs/js/analisis.js';
import { aCSV } from '../docs/js/exportar.js';
import { resumen, saldoBanco } from '../docs/js/motor.js';
import { partesDe } from '../docs/js/movimientos.js';
import { presupuestos } from '../docs/js/presupuesto.js';
import { borrarCategoria, movimientoDesde, usosDeCategoria } from '../docs/js/registro.js';
import { dividir, pendientes, quitarDivision, sugerirDivision } from '../docs/js/revision.js';
import { resumenTarjeta } from '../docs/js/tarjeta.js';

const HOY = '2026-12-24';
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 10000000, fechaInicial: '2026-12-01T08:00' };
const dolares = { id: 'dolares', nombre: 'BAC $', clase: 'debito', moneda: 'USD', saldoInicial: 100000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const hacer = (movimientos, extra) => ({
  cuentas: [bac, dolares, visa], movimientos, planes: [], deudas: [], fijos: [], apartados: [], categorias: [], correos: [], config: { tasaRef: 500, feriados: [] }, ...extra,
});
const entrada = (extra) => ({
  id: 'sinpe-entra', tipo: 'ingreso', fecha: '2026-12-22T10:05', monto: 1300000, moneda: 'CRC', cuentaId: 'bac', origen: 'bac', estado: 'por_revisar', ...extra,
});
const salida = (extra) => ({
  id: 'sinpe-sale', tipo: 'gasto', fecha: '2026-12-22T18:40', monto: 1600000, moneda: 'CRC', cuentaId: 'bac', origen: 'bac', estado: 'por_revisar', ...extra,
});
const PARTES = [{ tipo: 'de_paso_salida', monto: 1300000 }, { tipo: 'gasto', monto: 300000, categoriaId: 'casa', descripcion: 'césped' }];
const aplicar = (estado, { movimientos = [], ...cambios }) => ({
  ...estado, ...cambios, movimientos: [...estado.movimientos.filter(({ id }) => !movimientos.some((nuevo) => nuevo.id === id)), ...movimientos],
});
const sumar = (lista) => lista.reduce((total, { monto }) => total + monto, 0);
const quien = (estado, id) => estado.movimientos.find((m) => m.id === id);

test('entran 13 mil, salen 16 mil: el banco baja 3 mil, el gasto es 3 mil y no hay ingreso', () => {
  const antes = hacer([entrada(), salida()]);
  const estado = aplicar(antes, dividir(antes, quien(antes, 'sinpe-sale'), PARTES, HOY));
  assert.equal(saldoBanco(bac, estado.movimientos, HOY), 10000000 - 300000);
  assert.equal(saldoBanco(bac, estado.movimientos, HOY), saldoBanco(bac, antes.movimientos, HOY));
  assert.equal(sumar(gastosDe(estado, '2026-12-01', HOY)), 300000);
  assert.equal(sumar(ingresosDe(estado, '2026-12-01', HOY)), 0);
  assert.deepEqual(pendientes(estado), []);
  assert.equal(resumen(estado, HOY).banco, resumen(antes, HOY).banco);
});

test('un movimiento sin dividir es su única parte', () => {
  const m = salida();
  assert.deepEqual(partesDe(m), [m]);
});

test('cada parte trae lo suyo y conserva la cuenta, la fecha y el id del movimiento', () => {
  const [paso, propio] = partesDe(salida({ partes: PARTES, categoriaId: 'vieja', descripcion: 'SINPE a mami' }));
  assert.deepEqual([paso.id, paso.tipo, paso.monto, paso.categoriaId, paso.descripcion, paso.partes], ['sinpe-sale', 'de_paso_salida', 1300000, undefined, 'SINPE a mami', undefined]);
  assert.deepEqual([propio.tipo, propio.monto, propio.categoriaId, propio.descripcion, propio.cuentaId], ['gasto', 300000, 'casa', 'césped', 'bac']);
});

test('lo cobrado en la otra moneda se reparte en proporción y siempre suma exacto', () => {
  const partir = (montoCuenta, ...montos) => partesDe({
    tipo: 'gasto', monto: sumar(montos.map((monto) => ({ monto }))), moneda: 'CRC', montoCuenta, partes: montos.map((monto) => ({ tipo: 'gasto', monto })),
  }).map((parte) => parte.montoCuenta);
  assert.deepEqual(partir(1000, 1, 1, 1), [333, 334, 333]);
  assert.deepEqual(partir(3200, 1300000, 300000), [2600, 600]);
  let semilla = 7;
  const azar = (n) => { semilla = (semilla * 48271) % 2147483647; return 1 + (semilla % n); };
  for (let i = 0; i < 2000; i += 1) {
    const total = azar(100000);
    const partes = partir(total, ...Array.from({ length: 1 + azar(5) }, () => azar(1000)));
    assert.equal(partes.reduce((a, b) => a + b, 0), total);
    assert.ok(partes.every((monto) => monto >= 0));
  }
});

test('un gasto dividido entre dos categorías baja los dos presupuestos', () => {
  const categorias = [
    { id: 'comida', nombre: 'Comida', presupuesto: { monto: 1000000 }, subtipos: [] },
    { id: 'casa', nombre: 'Casa', subtipos: [{ id: 'aseo', nombre: 'Aseo', presupuesto: { monto: 500000 } }] },
    { id: 'ingresos', nombre: 'Ingresos', subtipos: [] },
  ];
  const estado = hacer([salida({ estado: 'ok', monto: 700000, partes: [
    { tipo: 'gasto', monto: 500000, categoriaId: 'comida' }, { tipo: 'gasto', monto: 200000, categoriaId: 'casa', subtipoId: 'aseo' }] })], { categorias });
  const quincena = { desde: '2026-12-15', hasta: '2026-12-30' };
  const { categorias: suyas, gastado } = presupuestos(estado, { ...quincena, quincenas: [quincena] }, HOY);
  assert.deepEqual(Object.fromEntries(suyas.map(({ id, gastado: usado }) => [id, usado])), { comida: 500000, casa: 200000 });
  assert.equal(gastado, 700000);
});

test('de lo que entra, solo cuenta como ingreso la parte tuya', () => {
  const antes = hacer([entrada({ tipo: 'de_paso_entrada' })]);
  const estado = aplicar(antes, dividir(antes, antes.movimientos[0], [
    { tipo: 'de_paso_entrada', monto: 1000000 }, { tipo: 'ingreso', monto: 300000, categoriaId: 'ingresos', subtipoId: 'extra' }], HOY));
  assert.equal(quien(estado, 'sinpe-entra').tipo, 'ingreso');
  assert.equal(sumar(porQuincena(estado, '2026-12-15', HOY).map(({ entra }) => ({ monto: entra }))), 300000);
  assert.equal(saldoBanco(bac, estado.movimientos, HOY), 10000000 + 1300000);
});

test('dividir una compra con tarjeta no cambia lo que se debe', () => {
  const compra = { ...salida({ id: 'bac-1', cuentaId: 'visa', comercio: 'SODA EJEMPLO' }) };
  const antes = hacer([compra]);
  const estado = aplicar(antes, dividir(antes, compra, PARTES, HOY));
  const debo = ({ movimientos }) => resumenTarjeta({ cuenta: visa, movimientos, planes: [], hoy: HOY, tasa: 500 }).cortes.map(({ corte, pendiente }) => [corte, pendiente]);
  assert.deepEqual(debo(estado), debo(antes));
  assert.equal(quien(estado, 'bac-1').asignacion.reduce((total, { monto }) => total + monto, 0), 1600000);
});

test('las partes tienen que ser válidas y sumar exacto', () => {
  const estado = hacer([salida()]);
  const probar = (partes, m = estado.movimientos[0]) => () => dividir(estado, m, partes, HOY);
  const propio = { tipo: 'gasto', categoriaId: 'casa' };
  assert.throws(probar([{ ...propio, monto: 1300000 }, { ...propio, monto: 200000 }]), /Faltan ₡1\.000/);
  assert.throws(probar([{ ...propio, monto: 1300000 }, { ...propio, monto: 400000 }]), /Sobran ₡1\.000/);
  assert.throws(probar([{ ...propio, monto: 1600000 }]), /dos partes/);
  assert.throws(probar([{ ...propio, monto: 1600000 }, { ...propio, monto: 0 }]), /mayor que cero/);
  assert.throws(probar([{ tipo: 'gasto', monto: 300000 }, PARTES[0]]), /categoría/);
  assert.throws(probar([{ ...propio, monto: 300000 }, { tipo: 'presto', monto: 1300000 }]), /De paso/);
  assert.throws(probar([{ ...propio, monto: 300000 }, { tipo: 'de_paso_entrada', monto: 1300000 }]), /De paso/);
  const aCuotas = hacer([salida({ cuentaId: 'visa', planId: 'tv' })], { planes: [{ id: 'tv', cuentaId: 'visa', total: 1600000, moneda: 'CRC', plazo: 3, primerCorte: '2026-12-28', cuotasPagadas: 0 }] });
  assert.throws(() => dividir(aCuotas, aCuotas.movimientos[0], PARTES, HOY), /cuotas/);
  const enTarjeta = hacer([entrada({ id: 'devolucion-1', cuentaId: 'visa' })]);
  assert.throws(() => dividir(enTarjeta, enTarjeta.movimientos[0], PARTES, HOY), /devoluciones de la tarjeta/);
});

test('editar la descripción conserva las partes; cambiar el monto o el tipo pide dividir de nuevo', () => {
  const estado = hacer([salida({ estado: 'ok', partes: PARTES })]);
  const editar = (extra) => movimientoDesde(estado, { ...salida(), categoriaId: undefined, ...extra }, HOY).movimientos[0];
  assert.deepEqual(editar({ descripcion: 'mami y césped' }).partes, PARTES);
  assert.throws(() => editar({ monto: 1700000 }), /quita la división/i);
  assert.throws(() => editar({ tipo: 'traslado', destinoId: 'visa' }), /quita la división/i);
  assert.throws(() => editar({ tipo: 'ingreso' }), /quita la división/i);
});

test('quitar la división lo devuelve a Por revisar con su monto completo', () => {
  const estado = hacer([salida({ estado: 'ok', editado: true, partes: PARTES })]);
  const { movimientos: [m] } = quitarDivision(estado.movimientos[0]);
  assert.deepEqual([m.partes, m.monto, m.estado, m.tipo, m.editado], [undefined, 1600000, 'por_revisar', 'gasto', true]);
  assert.equal(pendientes(hacer([m]))[0].pregunta, 'clasificar');
});

test('sugiere dividir si horas antes entró una plata menor que todavía no salió', () => {
  const sugerida = (...movimientos) => sugerirDivision(hacer(movimientos), movimientos.at(-1))?.id;
  assert.equal(sugerida(entrada(), salida()), 'sinpe-entra');
  assert.equal(sugerida(entrada({ tipo: 'de_paso_entrada', estado: 'ok' }), salida({ tipo: 'de_paso_salida' })), 'sinpe-entra');
  assert.equal(sugerida(entrada({ fecha: '2026-12-21T18:40' }), salida()), 'sinpe-entra');
  assert.equal(sugerida(entrada({ fecha: '2026-12-21T18:39' }), salida()), undefined);
  assert.equal(sugerida(entrada({ fecha: '2026-12-22T18:41' }), salida()), undefined);
  assert.equal(sugerida(entrada({ monto: 1600000 }), salida()), undefined);
  assert.equal(sugerida(entrada({ monto: 1700000 }), salida()), undefined);
  assert.equal(sugerida(entrada({ moneda: 'USD' }), salida()), undefined);
  assert.equal(sugerida(entrada({ estado: 'ignorado' }), salida()), undefined);
  assert.equal(sugerida(entrada({ cuentaId: undefined }), salida()), undefined);
  assert.equal(sugerida(entrada({ estado: 'ok', categoriaId: 'ingresos' }), salida()), undefined);
  assert.equal(sugerida(entrada(), salida({ id: 'bac-1' })), undefined);
  assert.equal(sugerida(entrada(), salida({ id: 'otra', monto: 1300000, fecha: '2026-12-22T12:00' }), salida()), undefined);
  assert.equal(sugerida(entrada(), salida({ id: 'otra', monto: 2000000, partes: [PARTES[0], { ...PARTES[1], monto: 700000 }] }), salida()), undefined);
  assert.equal(sugerida(entrada(), entrada({ id: 'sinpe-2', fecha: '2026-12-22T17:00', monto: 500000 }), salida()), 'sinpe-2');
});

test('al aceptar la sugerencia, la plata que entró queda de paso; si no la usas, queda como estaba', () => {
  const estado = hacer([entrada({ categoriaId: 'ingresos' }), salida()]);
  const con = dividir(estado, estado.movimientos[1], PARTES, HOY);
  const [, entro] = con.movimientos;
  assert.deepEqual([entro.id, entro.tipo, entro.estado, entro.editado, entro.categoriaId], ['sinpe-entra', 'de_paso_entrada', 'ok', true, undefined]);
  const sin = dividir(estado, estado.movimientos[1], [{ tipo: 'gasto', monto: 1000000, categoriaId: 'casa' }, { tipo: 'gasto', monto: 600000, categoriaId: 'comida' }], HOY);
  assert.equal(sin.movimientos.length, 1);
});

test('borrar una categoría también mueve las partes que la usan', () => {
  const categorias = ['plantas', 'casa', 'ingresos'].map((id) => ({ id, nombre: id, subtipos: [] }));
  const partes = [PARTES[0], { tipo: 'gasto', monto: 300000, categoriaId: 'plantas', subtipoId: 'macetas', descripcion: 'césped' }];
  const estado = hacer([salida({ estado: 'ok', partes })], { categorias });
  assert.equal(usosDeCategoria(estado, 'plantas'), 1);
  assert.throws(() => borrarCategoria(estado, 'plantas'), /pasamos/);
  assert.deepEqual(borrarCategoria(estado, 'plantas', 'casa').movimientos[0].partes, [PARTES[0], { tipo: 'gasto', monto: 300000, categoriaId: 'casa', descripcion: 'césped' }]);
});

test('en el CSV cada parte va en su fila y juntas suman el movimiento', () => {
  const [columnas, ...filas] = aCSV(hacer([salida({ estado: 'ok', partes: PARTES })])).split('\n').map((fila) => fila.split(','));
  const ver = (nombre) => filas.map((fila) => fila[columnas.indexOf(nombre)]);
  assert.deepEqual(ver('monto'), ['13000.00', '3000.00']);
  assert.deepEqual(ver('movimiento'), ['De paso', 'Gasto']);
  assert.deepEqual(ver('categoria'), ['', 'Casa']);
  assert.deepEqual(ver('descripcion'), ['', 'césped']);
});
