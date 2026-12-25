import test from 'node:test';
import assert from 'node:assert/strict';
import { gastosDe } from '../docs/js/analisis.js';
import { elegirPeriodo, periodosDe } from '../docs/js/periodos.js';
import { gastosEsperados, ingresosEsperados, presupuestos, topeDe, umbrales } from '../docs/js/presupuesto.js';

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
    gastado: 452000, tope: 1260000, queda: 808000, fijos: 0, deudas: 0,
  });
});

test('lo que pasa una vez al mes cuenta entero en su quincena y una sola vez en el mes', () => {
  const INTERNET = { monto: 2500000, alMes: 15 };
  const RENTA = { monto: 9000000, alMes: 30 };
  const quincenas = periodosDe(hacer(), 'quincena', '2027-12-31').filter(({ desde }) => desde < '2028');
  for (const { desde, quincenas: suyas } of quincenas) {
    const esDel15 = Number(desde.slice(8)) <= 15;
    assert.deepEqual([topeDe(INTERNET, suyas), topeDe(RENTA, suyas)], [{ monto: esDel15 ? 2500000 : 0 }, { monto: esDel15 ? 0 : 9000000 }], desde);
  }
  const meses = periodosDe(hacer(), 'mes', '2027-12-30');
  assert.equal(meses.length, 13);
  for (const { desde, quincenas: suyas } of meses) assert.deepEqual([topeDe(INTERNET, suyas).monto, topeDe(RENTA, suyas).monto], [2500000, 9000000], desde);
});

const casa = { id: 'casa', nombre: 'Casa', subtipos: [{ id: 'internet', nombre: 'Internet', presupuesto: { monto: 2500000, alMes: 30 } }, { id: 'servicios', nombre: 'Servicios' }] };
const enCasa = (subtipoId, extra) => ({ categoriaId: 'casa', subtipoId, ...extra });
const ver = (funcion, estado, modo, hoy) => funcion(estado, elegirPeriodo(estado, modo, undefined, hoy).periodo, hoy);

test('en la quincena que no le toca no hay tope del que pasarse', () => {
  const ids = (movimientos) => ver(presupuestos, hacer(movimientos, { categorias: [transporte, casa] }), 'quincena', '2026-12-24').categorias.map(({ id, tope, queda }) => [id, tope, queda]);
  assert.deepEqual(ids([]), [['transporte', 1260000, 1260000]]);
  assert.deepEqual(ids([gasto(700, '2026-12-16', undefined, enCasa('servicios'))]), [['transporte', 1260000, 1260000]]);
});

test('un pago fijo sí gasta lo que esperabas pagar una vez al mes', () => {
  const estado = hacer([gasto(2400000, '2027-01-04', undefined, enCasa('internet', { fijoId: 'f1' })), gasto(800000, '2027-01-05', undefined, enCasa('servicios', { fijoId: 'f2' }))], { categorias: [casa] });
  const r = ver(presupuestos, estado, 'quincena', '2027-01-10');
  assert.deepEqual([r.gastado, r.tope, r.queda, r.fijos], [2400000, 2500000, 100000, 800000]);
  const suelta = { id: 'casa', nombre: 'Casa', presupuesto: { monto: 2500000, alMes: 30 }, subtipos: casa.subtipos.map(({ id, nombre }) => ({ id, nombre })) };
  assert.equal(ver(presupuestos, { ...estado, categorias: [suelta] }, 'quincena', '2027-01-10').gastado, 3200000);
});

test('las deudas no entran al presupuesto', () => {
  const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01' };
  const banco = { id: 'banco', clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 100000000, cuota: 6000000, diaPago: 20, proximo: '2026-12-20' };
  const con = (id) => ({ id, nombre: id, presupuesto: { monto: 5000000 }, subtipos: [] });
  const estado = hacer([
    gasto(6000000, '2026-12-16', undefined, { categoriaId: 'compras', cuentaId: 'visa', planId: 'tv' }), gasto(40000, '2026-12-17', undefined, { categoriaId: 'compras', cuentaId: 'visa' }),
    gasto(9000000, '2026-12-18', undefined, { tipo: 'traslado', categoriaId: undefined, destinoId: 'visa' }),
    gasto(6000000, '2026-12-20', undefined, { tipo: 'abono_mio', categoriaId: undefined, deudaId: 'banco', interes: 1000000 }), gasto(30000, '2026-12-21', undefined, { categoriaId: 'finanzas', deudaId: 'ana' }),
    gasto(700, '2026-12-21', undefined, { categoriaId: 'finanzas' }),
  ], {
    cuentas: [bac, visa], deudas: [banco], categorias: [con('compras'), con('finanzas')],
    planes: [{ id: 'tv', cuentaId: 'visa', total: 6000000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }],
  });
  const r = ver(presupuestos, estado, 'quincena', '2026-12-24');
  assert.deepEqual(r.categorias.map(({ id, gastado }) => [id, gastado]), [['compras', 40000], ['finanzas', 700]]);
  assert.equal(r.deudas, 1000000 + 1000000 + 30000);
  assert.equal(r.gastado + r.deudas + r.fijos, gastosDe(estado, '2026-12-15', '2026-12-24').reduce((t, { monto }) => t + monto, 0));
});

test('los gastos esperados traen todas las categorías en su orden, sin los ingresos', () => {
  const ingresos = { id: 'ingresos', nombre: 'Ingresos', subtipos: [{ id: 'extra', nombre: 'Extra', presupuesto: { monto: 99 } }] };
  const estado = hacer([gasto(500, '2026-12-16', undefined, { categoriaId: 'comida' })], { categorias: [{ id: 'comida', nombre: 'Comida', subtipos: [] }, ingresos, transporte, casa] });
  const r = ver(gastosEsperados, estado, 'quincena', '2026-12-24');
  assert.deepEqual(r.categorias.map(({ id, gastado, tope }) => [id, gastado, tope]), [['comida', 500, undefined], ['transporte', 0, 1260000], ['casa', 0, 0]]);
  assert.equal(r.tope, 1260000);
  assert.equal(ver(gastosEsperados, estado, 'mes', '2026-12-24').tope, 1000000 * 2 + 52000 * 9 + 2500000);
  assert.equal(ver(presupuestos, estado, 'quincena', '2026-12-24').categorias.some(({ id }) => id === 'ingresos'), false);
});

const INGRESOS = {
  id: 'ingresos', nombre: 'Ingresos',
  subtipos: [{ id: 'quincena', nombre: 'Salario' }, { id: 'renta', nombre: 'Alquiler', presupuesto: { monto: 9000000, alMes: 15 } }, { id: 'extra', nombre: 'Extra' }],
};
const SALARIO = { feriados: FERIADOS, tasaRef: 500, quincena: { monto: 80000, moneda: 'USD', cuentaId: 'bac' } };
const entrada = (monto, fecha, subtipoId, extra) => gasto(monto, fecha, subtipoId, { tipo: 'ingreso', categoriaId: 'ingresos', ...extra });

test('los ingresos esperados suman el salario de Ajustes y lo que entra una vez al mes', () => {
  const movimientos = [
    entrada(41000000, '2026-12-14', 'quincena', { quincena: '2026-12-15' }), entrada(5000000, '2026-12-18', 'renta'), entrada(200, '2026-12-19', 'extra'), entrada(7, '2026-12-20', undefined, { categoriaId: undefined }),
    entrada(1300000, '2026-12-20', undefined, { tipo: 'de_paso_entrada' }), entrada(999, '2026-12-14', 'renta'),
  ];
  const estado = hacer(movimientos, { categorias: [transporte, INGRESOS], config: SALARIO });
  assert.deepEqual(ver(ingresosEsperados, estado, 'quincena', '2026-12-24'), {
    tipos: [
      { id: 'quincena', nombre: 'Salario', entro: 41000000, tope: 40000000 }, { id: 'renta', nombre: 'Alquiler', entro: 5000000, tope: 9000000 },
      { id: 'extra', nombre: 'Extra', entro: 200 }, { nombre: 'Sin tipo', entro: 7 },
    ],
    entro: 46000207, tope: 49000000,
  });
  const mes = ver(ingresosEsperados, estado, 'mes', '2026-12-24');
  assert.deepEqual([mes.tope, mes.entro], [80000000 + 9000000, 46000207 + 999]);
  const enero = ver(ingresosEsperados, estado, 'quincena', '2027-01-05');
  assert.deepEqual([enero.tope, enero.tipos.map(({ tope }) => tope)], [40000000, [40000000, 0, undefined]]);
});

test('sin quincena en Ajustes el salario queda sin monto, y si quitaste el tipo igual cuenta', () => {
  const sin = ver(ingresosEsperados, hacer([], { categorias: [INGRESOS] }), 'quincena', '2026-12-24');
  assert.deepEqual([sin.tope, sin.tipos[0]], [9000000, { id: 'quincena', nombre: 'Salario', entro: 0 }]);
  const quitado = hacer([], { categorias: [{ ...INGRESOS, subtipos: [] }], config: SALARIO });
  assert.deepEqual(ver(ingresosEsperados, quitado, 'quincena', '2026-12-24'), { tipos: [{ id: 'quincena', nombre: 'Salario', entro: 0, tope: 40000000 }], entro: 0, tope: 40000000 });
});

test('lo que está más cerca del tope sale primero', () => {
  const con = (id, monto) => ({ id, nombre: id, presupuesto: { monto }, subtipos: [] });
  const estado = hacer([gasto(900, '2026-12-16', undefined, { categoriaId: 'a' }), gasto(500, '2026-12-16', undefined, { categoriaId: 'b' }), gasto(5, '2026-12-16', undefined, { categoriaId: 'c' })], {
    categorias: [con('a', 100000), con('b', 1000), con('c', 1), con('d', 5000)],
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

const FIJO = { monto: 1000000 };
const QUINCENA = elegirPeriodo(hacer(), 'quincena', undefined, '2026-12-24').periodo;
const cruzados = (categoria, ...gastos) => umbrales(hacer(gastos.map(([monto, tipo]) => gasto(monto, '2026-12-20', tipo)), { categorias: [categoria] }), QUINCENA, '2026-12-24')
  .filter(({ resta }) => resta <= 0).map(({ categoriaId, subtipoId, nivel }) => [subtipoId ?? categoriaId, nivel]);
const conTipos = (...presupuestosDe) => ({ id: 'transporte', nombre: 'Transporte', subtipos: presupuestosDe.map((presupuesto, i) => ({ id: `t${i}`, nombre: `T${i}`, presupuesto })) });

test('un tope por quincena marca el 80 % y el 100 %, justo al llegar', () => {
  const directa = { id: 'transporte', nombre: 'Transporte', subtipos: [], presupuesto: FIJO };
  assert.deepEqual(cruzados(directa), []);
  assert.deepEqual(cruzados(directa, [799999]), []);
  assert.deepEqual(cruzados(directa, [800000]), [['transporte', 80]]);
  assert.deepEqual(cruzados(directa, [999999]), [['transporte', 80]]);
  assert.deepEqual(cruzados(directa, [1000000]), [['transporte', 80], ['transporte', 100]]);
});

test('lo que se gasta completo a propósito, por días o una vez al mes, solo marca si te pasas', () => {
  const bus = conTipos(BUS);
  assert.deepEqual(cruzados(bus, [260000, 't0']), []);
  assert.deepEqual(cruzados(bus, [260001, 't0']), [['transporte', 100]]);
  const alquiler = conTipos({ monto: 1000000, alMes: 15 });
  assert.deepEqual(cruzados(alquiler, [1000000, 't0']), []);
  assert.deepEqual(cruzados(alquiler, [1000001, 't0']), [['transporte', 100]]);
  assert.deepEqual(cruzados(conTipos({ monto: 1000000, alMes: 30 }), [5000, 't0']), [], 'en la quincena que no le toca no hay tope');
});

test('con varios tipos marca cada uno y la suma, y con uno solo no se repite', () => {
  assert.deepEqual(cruzados(conTipos(FIJO, FIJO), [900000, 't0']), [['t0', 80]]);
  assert.deepEqual(cruzados(conTipos(FIJO, FIJO), [900000, 't0'], [900000, 't1']), [['transporte', 80], ['t0', 80], ['t1', 80]]);
  assert.deepEqual(cruzados(conTipos(FIJO, undefined), [900000, 't0']), [['transporte', 80]]);
  assert.deepEqual(cruzados(conTipos(FIJO, BUS), [1000000, 't0'], [260000, 't1']), [['t0', 80], ['t0', 100]], 'una suma con bus solo marca si se pasa');
  assert.deepEqual(cruzados(conTipos(FIJO, BUS), [1000000, 't0'], [260001, 't1']), [['transporte', 100], ['t0', 80], ['t0', 100], ['t1', 100]]);
});
