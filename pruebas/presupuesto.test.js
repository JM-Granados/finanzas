import test from 'node:test';
import assert from 'node:assert/strict';
import { gastosDe } from '../docs/js/analisis.js';
import { elegirPeriodo, periodosDe } from '../docs/js/periodos.js';
import { presupuestos, topeDe } from '../docs/js/presupuesto.js';

const FERIADOS = ['01-01', '04-11', '05-01', '07-25', '08-02', '08-15', '08-31', '09-15', '12-01', '12-25'];
const BUS = { monto: 52000, dias: [2, 4] };
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 0, fechaInicial: '2026-12-15T08:00' };
const transporte = {
  id: 'transporte', nombre: 'Transporte',
  subtipos: [{ id: 'uber', nombre: 'Uber', presupuesto: { monto: 1000000 } }, { id: 'bus', nombre: 'Bus', presupuesto: BUS }, { id: 'gasolina', nombre: 'Gasolina' }],
};
const hacer = (movimientos = [], extra) => ({
  cuentas: [bac], movimientos, planes: [], deudas: [], fijos: [], apartados: [], categorias: [transporte, { id: 'comida', nombre: 'Comida', subtipos: [] }],
  config: { feriados: FERIADOS, tasaRef: 500 }, ...extra,
});
let n = 0;
const gasto = (monto, fecha, subtipoId, extra) => ({
  id: `g${n += 1}`, tipo: 'gasto', monto, moneda: 'CRC', cuentaId: 'bac', fecha: `${fecha}T10:00`, estado: 'ok', origen: 'manual', categoriaId: 'transporte', subtipoId, ...extra,
});

test('las quincenas van de pago a pago, con sus feriados', () => {
  const lista = periodosDe(hacer(), 'quincena', '2027-03-01');
  assert.deepEqual(lista.map(({ id, desde, hasta }) => [id, desde, hasta]), [
    ['2026-12-15', '2026-12-15', '2026-12-30'], ['2026-12-31', '2026-12-31', '2027-01-14'], ['2027-01-15', '2027-01-15', '2027-01-28'],
    ['2027-01-29', '2027-01-29', '2027-02-14'], ['2027-02-15', '2027-02-15', '2027-02-25'], ['2027-02-26', '2027-02-26', '2027-03-14'],
  ]);
});

test('un mes son dos quincenas seguidas, desde el pago de fin de mes', () => {
  const lista = periodosDe(hacer(), 'mes', '2027-01-20');
  assert.deepEqual(lista.map(({ desde, hasta }) => [desde, hasta]), [['2026-11-30', '2026-12-30'], ['2026-12-31', '2027-01-28']]);
  assert.deepEqual(lista[1].quincenas, [{ desde: '2026-12-31', hasta: '2027-01-14' }, { desde: '2027-01-15', hasta: '2027-01-28' }]);
  for (const modo of ['quincena', 'mes']) {
    for (const hoy of ['2026-12-15', '2026-12-30', '2026-12-31', '2027-01-14', '2027-01-15', '2027-02-28']) {
      const { desde, hasta } = periodosDe(hacer(), modo, hoy).at(-1);
      assert.ok(desde <= hoy && hoy <= hasta, `${modo} ${hoy}`);
    }
  }
});

test('el período en curso se compara con los mismos días del anterior, y solo si el anterior está completo', () => {
  const elegir = (modo, pedido, hoy) => elegirPeriodo(hacer(), modo, pedido, hoy);
  const actual = elegir('quincena', undefined, '2027-01-02');
  assert.deepEqual([actual.periodo.id, actual.hasta, actual.anterior], ['2026-12-31', '2027-01-02', ['2026-12-15', '2026-12-17']]);
  assert.deepEqual([actual.previo.id, actual.siguiente], ['2026-12-15', undefined]);
  const cerrada = elegir('quincena', '2027-01-29', '2027-03-01');
  assert.deepEqual([cerrada.hasta, cerrada.anterior, cerrada.siguiente.id], ['2027-02-14', ['2027-01-15', '2027-01-28'], '2027-02-15']);
  assert.deepEqual(elegir('quincena', undefined, '2027-02-14').anterior, ['2027-01-15', '2027-01-28']);
  assert.equal(elegir('quincena', '2026-12-15', '2027-01-02').anterior, null);
  assert.equal(elegir('mes', undefined, '2027-01-02').anterior, null);
  assert.equal(elegir('quincena', '1999-01-01', '2027-01-02').periodo.id, '2026-12-31');
});

test('el bus cuenta sus martes y jueves de verdad: 16 quincenas de 4 y 10 de 5', () => {
  const quincenas = periodosDe(hacer(), 'quincena', '2027-12-31').filter(({ desde }) => desde < '2028');
  assert.equal(quincenas.length, 26);
  const montos = Map.groupBy(quincenas, (periodo) => topeDe(BUS, periodo.quincenas).monto);
  assert.deepEqual([...montos].map(([monto, lista]) => [monto, lista.length]).sort(([a], [b]) => a - b), [[208000, 16], [260000, 10]]);
  assert.deepEqual(topeDe(BUS, quincenas[0].quincenas), { monto: 260000, dias: 5 });
  assert.deepEqual(topeDe(BUS, quincenas[2].quincenas), { monto: 208000, dias: 4 });
});

test('un monto fijo vale igual en cada quincena, y el doble en el mes', () => {
  const [mes] = periodosDe(hacer(), 'mes', '2027-01-20').slice(-1);
  assert.deepEqual(topeDe({ monto: 1000000 }, mes.quincenas), { monto: 2000000 });
  assert.deepEqual(topeDe(BUS, mes.quincenas), { monto: 468000, dias: 9 });
  assert.equal(topeDe(undefined, mes.quincenas), null);
});

test('el tope de la categoría es la suma de sus tipos, y todo lo gastado en ella cuenta', () => {
  const estado = hacer([gasto(300000, '2026-12-16', 'uber'), gasto(52000, '2026-12-17', 'bus'), gasto(100000, '2026-12-18', 'gasolina'), gasto(7, '2026-12-14', 'uber')]);
  const { periodo } = elegirPeriodo(estado, 'quincena', undefined, '2026-12-24');
  assert.deepEqual(presupuestos(estado, periodo, '2026-12-24'), {
    categorias: [{
      id: 'transporte', gastado: 452000, tope: 1260000, queda: 808000,
      tipos: [
        { id: 'uber', gastado: 300000, tope: 1000000, queda: 700000 },
        { id: 'bus', gastado: 52000, tope: 260000, queda: 208000, dias: 5, precio: 52000 },
        { id: 'gasolina', gastado: 100000 },
      ],
    }],
    gastado: 452000, tope: 1260000, queda: 808000, fijos: 0,
  });
});

test('lo que está más cerca del tope sale primero', () => {
  const con = (id, monto) => ({ id, nombre: id, presupuesto: { monto }, subtipos: [] });
  const estado = hacer([gasto(900, '2026-12-16', undefined, { categoriaId: 'a' }), gasto(500, '2026-12-16', undefined, { categoriaId: 'b' }), gasto(5, '2026-12-16', undefined, { categoriaId: 'c' })], {
    categorias: [con('a', 100000), con('b', 1000), { ...con('c'), presupuesto: { monto: 100, dias: [] } }, con('d', 5000)],
  });
  assert.deepEqual(presupuestos(estado, elegirPeriodo(estado, 'quincena', undefined, '2026-12-24').periodo, '2026-12-24').categorias.map(({ id }) => id), ['c', 'b', 'a', 'd']);
});

test('el mes es la suma exacta de sus dos quincenas, en gasto y en tope', () => {
  const estado = hacer([gasto(300000, '2026-12-31', 'uber'), gasto(52000, '2027-01-14', 'bus'), gasto(900000, '2027-01-15', 'uber'), gasto(5, '2027-01-28', 'gasolina')]);
  const hoy = '2027-03-01';
  const de = (modo, id) => presupuestos(estado, periodosDe(estado, modo, hoy).find((periodo) => periodo.id === id), hoy);
  const [mes, una, otra] = [de('mes', '2026-12-31'), de('quincena', '2026-12-31'), de('quincena', '2027-01-15')];
  for (const campo of ['gastado', 'tope', 'queda']) assert.equal(mes[campo], una[campo] + otra[campo], campo);
  assert.deepEqual([una.queda, otra.queda], [1260000 - 352000, 1208000 - 900005]);
});

test('un pago fijo no gasta tope, y se ve aparte', () => {
  const estado = hacer([gasto(300000, '2026-12-16', 'uber'), gasto(400000, '2026-12-17', 'uber', { fijoId: 'f1' }), gasto(9000, '2026-12-17', undefined, { categoriaId: 'comida', fijoId: 'f2' })]);
  const { periodo } = elegirPeriodo(estado, 'quincena', undefined, '2026-12-24');
  const r = presupuestos(estado, periodo, '2026-12-24');
  assert.deepEqual([r.gastado, r.queda, r.fijos], [300000, 960000, 409000]);
  assert.equal(gastosDe(estado, periodo.desde, '2026-12-24').reduce((t, { monto }) => t + monto, 0), 709000);
});

test('el tope de toda la categoría solo se usa si ningún tipo tiene uno, y pasarse queda en negativo', () => {
  const comida = { id: 'comida', nombre: 'Comida', presupuesto: { monto: 500000 }, subtipos: [{ id: 'antojos', nombre: 'Antojos' }] };
  const con = (categoria) => {
    const estado = hacer([gasto(600000, '2026-12-16', 'antojos', { categoriaId: 'comida' })], { categorias: [categoria] });
    return presupuestos(estado, elegirPeriodo(estado, 'quincena', undefined, '2026-12-24').periodo, '2026-12-24').categorias[0];
  };
  assert.deepEqual([con(comida).tope, con(comida).queda], [500000, -100000]);
  assert.equal(con({ ...comida, subtipos: [{ ...comida.subtipos[0], presupuesto: { monto: 700000 } }] }).tope, 700000);
  assert.equal(con({ ...comida, presupuesto: undefined }), undefined);
});
