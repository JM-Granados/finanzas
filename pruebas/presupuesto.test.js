import test from 'node:test';
import assert from 'node:assert/strict';
import { DEUDAS, gastosDe } from '../docs/js/analisis.js';
import { elegirPeriodo, periodosDe } from '../docs/js/periodos.js';
import { compromisosEsperados, gastosEsperados, ingresosEsperados, presupuestos, topeDe, umbrales } from '../docs/js/presupuesto.js';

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
  assert.deepEqual([r.gastado, r.tope, r.queda, r.fijos], [3200000, 3300000, 100000, 0]);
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
  const gastos = gastosDe(estado, '2026-12-15', '2026-12-24');
  assert.deepEqual(gastos.filter(({ categoriaId }) => categoriaId === DEUDAS).map(({ subtipoId, monto }) => [subtipoId, monto]), [['tv', 1000000], ['tv', 1000000], ['tv', 1000000], ['tv', 1000000], ['tv', 1000000], ['tv', 1000000], ['banco', 6000000]]);
  assert.equal(r.gastado + 12000000 + 30000, gastos.reduce((t, { monto }) => t + monto, 0));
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

const fijo = (id, monto, proximo, extra) => ({ id, nombre: id, monto, moneda: 'CRC', dia: Number(proximo.slice(8)), cadaMeses: 1, proximo, ...extra });
const sinTopes = (id, ...tipos) => ({ id, nombre: id, subtipos: tipos.map((tipo) => ({ id: tipo, nombre: tipo })) });
const categoriaEn = (r, id) => r.categorias.find((suya) => suya.id === id);

test('un pago fijo sube el presupuesto de su categoría, y lo que puedes gastar no se mueve ni antes ni después de pagarlo', () => {
  const uber = gasto(300000, '2026-12-16', 'uber');
  const viajes = fijo('viajes', 600000, '2026-12-28', { categoriaId: 'transporte', subtipoId: 'gasolina' });
  const con = (movimientos, fijos) => ver(gastosEsperados, hacer(movimientos, { fijos }), 'quincena', '2026-12-24');
  const tres = (r) => ['tope', 'gastado', 'porPagar', 'queda'].map((campo) => categoriaEn(r, 'transporte')[campo]);
  assert.deepEqual(tres(con([uber], [])), [1260000, 300000, undefined, 960000]);
  assert.deepEqual(tres(con([uber], [viajes])), [1860000, 300000, 600000, 960000]);
  const pagado = con([uber, gasto(600000, '2026-12-20', 'gasolina', { fijoId: 'viajes' })], [{ ...viajes, proximo: '2027-01-28' }]);
  assert.deepEqual(tres(pagado), [1860000, 900000, 0, 960000]);
  assert.equal(pagado.tope, 1860000);
  assert.deepEqual(categoriaEn(pagado, 'transporte').tipos[2], { id: 'gasolina', gastado: 600000, tope: 600000, porPagar: 0 });
});

test('una categoría que solo tiene pagos fijos trae su presupuesto, pero no un tope del que pasarse', () => {
  const casas = sinTopes('casa', 'renta', 'cosas');
  const renta = fijo('renta', 5000000, '2026-12-28', { quincenal: true, categoriaId: 'casa', subtipoId: 'renta' });
  const estado = (movimientos = []) => hacer(movimientos, { categorias: [casas], fijos: [renta] });
  assert.deepEqual(categoriaEn(ver(gastosEsperados, estado(), 'quincena', '2026-12-24'), 'casa'), {
    id: 'casa', gastado: 0, tope: 5000000, porPagar: 5000000, tipos: [{ id: 'renta', gastado: 0, tope: 5000000, porPagar: 5000000 }, { id: 'cosas', gastado: 0 }],
  });
  const conLampara = ver(presupuestos, estado([gasto(900000, '2026-12-17', 'cosas', { categoriaId: 'casa' })]), 'quincena', '2026-12-24');
  assert.deepEqual([conLampara.categorias[0].gastado, conLampara.categorias[0].queda, conLampara.queda], [900000, undefined, 0]);
});

test('si donde cae el pago fijo ya hay un tope, cuenta el mayor de los dos y no la suma', () => {
  const de = (categoria, monto, extra) => categoriaEn(ver(gastosEsperados, hacer([], {
    categorias: [categoria], fijos: [fijo('f', monto, '2027-01-05', { categoriaId: 'casa', subtipoId: 'renta', ...extra })],
  }), 'quincena', '2027-01-02'), 'casa');
  const conTope = (presupuesto) => ({ id: 'casa', nombre: 'Casa', subtipos: [{ id: 'renta', nombre: 'Renta', presupuesto }, { id: 'cosas', nombre: 'Cosas' }] });
  const dos = ({ tope, queda }) => [tope, queda];
  assert.deepEqual(dos(de(conTope({ monto: 5000000 }), 5000000)), [5000000, 0]);
  assert.deepEqual(dos(de(conTope({ monto: 5000000 }), 3000000)), [5000000, 2000000]);
  assert.deepEqual(dos(de(conTope({ monto: 5000000 }), 6000000)), [6000000, 0]);
  assert.deepEqual(dos(de(conTope({ monto: 5000000 }), 3000000, { subtipoId: 'cosas' })), [8000000, 5000000]);
  assert.deepEqual(dos(de(conTope({ monto: 5000000 }), 3000000, { subtipoId: 'uno que quitaste' })), [8000000, 5000000]);
  assert.deepEqual(dos(de(conTope({ monto: 5000000, alMes: 15 }), 3000000)), [3000000, undefined], 'su tope va en la otra quincena');
  const general = (presupuesto) => ({ ...sinTopes('casa', 'renta'), presupuesto });
  assert.deepEqual(dos(de(general({ monto: 5000000, alMes: 30 }), 3000000)), [5000000, 2000000]);
  assert.deepEqual(dos(de(general({ monto: 5000000 }), 3000000)), [8000000, 5000000]);
  assert.deepEqual([de(general({ monto: 5000000 }), 3000000).propio, de(conTope({ monto: 5000000 }), 6000000).propio], [5000000, 5000000], 'recuerda el tope que pusiste tú');
});

test('cada pago fijo cuenta en la quincena en que toca, y si venció sigue en la actual', () => {
  const casas = sinTopes('casa', 'renta');
  const tope = (suyo, modo, hoy) => ver(gastosEsperados, hacer([], { categorias: [casas], fijos: [{ ...suyo, categoriaId: 'casa' }] }), modo, hoy).tope;
  const mensual = fijo('m', 100, '2027-01-20');
  assert.deepEqual([tope(mensual, 'quincena', '2027-01-04'), tope(mensual, 'mes', '2027-01-04'), tope(mensual, 'quincena', '2027-01-16')], [0, 100, 100]);
  const quincenal = fijo('q', 100, '2026-12-31', { quincenal: true });
  assert.deepEqual([tope(quincenal, 'quincena', '2026-12-31'), tope(quincenal, 'mes', '2026-12-31')], [100, 200]);
  const bimestral = fijo('b', 100, '2027-02-10', { cadaMeses: 2 });
  assert.deepEqual([tope(bimestral, 'mes', '2027-01-04'), tope(bimestral, 'quincena', '2027-02-01'), tope({ ...bimestral, proximo: '2027-04-10' }, 'mes', '2027-03-01')], [0, 100, 0]);
  assert.equal(tope(fijo('v', 100, '2026-12-29'), 'quincena', '2027-01-04'), 100);
  const viejo = hacer([gasto(700, '2026-12-16', 'renta', { categoriaId: 'casa', fijoId: 'v' })], { categorias: [casas], fijos: [{ ...fijo('v', 100, '2026-12-29'), categoriaId: 'casa' }] });
  const [pasada] = periodosDe(viejo, 'quincena', '2027-01-04');
  assert.equal(gastosEsperados(viejo, pasada, '2027-01-04').tope, 700, 'en una quincena cerrada solo cuenta lo que pagaste');
});

test('un pago fijo guardado sin categoría toma la de su último pago, y sin pagos sale aparte pero suma', () => {
  const casas = sinTopes('casa', 'renta');
  const suyo = fijo('f', 5000, '2027-01-05');
  const pago = (id, fecha, categoriaId, extra) => gasto(4000, fecha, undefined, { id, categoriaId, fijoId: 'f', ...extra });
  const con = (movimientos, fijos = [suyo]) => ver(gastosEsperados, hacer(movimientos, { categorias: [casas, sinTopes('otra')], fijos }), 'quincena', '2027-01-02');
  assert.equal(categoriaEn(con([pago('b', '2026-12-16', 'casa'), pago('a', '2026-12-15', 'otra')]), 'casa').tope, 5000);
  assert.equal(categoriaEn(con([pago('b', '2026-12-16', 'casa')], [{ ...suyo, categoriaId: 'otra' }]), 'otra').tope, 5000, 'la que eliges gana');
  assert.equal(categoriaEn(con([pago('a', '2026-12-15', 'casa'), pago('b', '2026-12-16', 'otra', { estado: 'ignorado' })]), 'casa').tope, 5000);
  const nunca = con([]);
  assert.deepEqual([nunca.tope, nunca.porPagar, nunca.fijos], [5000, 5000, 0]);
  assert.equal(con([pago('a', '2026-12-16', 'casa', { fijoId: undefined }), pago('b', '2026-12-16', 'casa', { fijoId: 'otro' })]).porPagar, 5000, 'un gasto que no es suyo no le da categoría');
  const pagado = con([pago('a', '2027-01-01', undefined)], [{ ...suyo, proximo: '2027-02-05' }]);
  assert.deepEqual([pagado.tope, pagado.porPagar, pagado.fijos], [4000, 0, 4000]);
  const dolares = con([], [{ ...suyo, moneda: 'USD', monto: 1199 }]);
  assert.equal(dolares.porPagar, 599500);
});

test('lo gastado donde no hay tope se dice aparte, porque no está en el presupuesto', () => {
  const estado = hacer([
    gasto(300, '2026-12-16', 'uber'), gasto(40, '2026-12-16', undefined, { categoriaId: 'comida' }), gasto(5, '2026-12-16', undefined, { categoriaId: undefined }),
    gasto(7000, '2026-12-16', undefined, { categoriaId: 'comida', fijoId: 'f' }), gasto(1, '2026-12-16', undefined, { categoriaId: 'casa' }),
  ], { categorias: [transporte, sinTopes('comida'), casa] });
  assert.equal(ver(gastosEsperados, estado, 'quincena', '2026-12-24').sinTope, 46);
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

test('pagar un pago fijo no dispara avisos de tope', () => {
  const directa = { id: 'transporte', nombre: 'Transporte', subtipos: [], presupuesto: FIJO };
  const pagado = (categoria) => umbrales(hacer([gasto(5000000, '2026-12-20', 't0', { fijoId: 'f' })], { categorias: [categoria], fijos: [fijo('g', 5000000, '2026-12-28', { categoriaId: 'transporte', subtipoId: 't0' })] }), QUINCENA, '2026-12-24')
    .filter(({ resta }) => resta <= 0);
  assert.deepEqual([pagado(directa), pagado(conTipos(FIJO)), pagado(conTipos(FIJO, FIJO))], [[], [], []]);
  assert.deepEqual(pagado(conTipos({ ...FIJO, alMes: 15 })).map(({ nivel, resta }) => [nivel, resta]), [[100, 1000001 - 5000000]], 'lo que esperabas una vez al mes sí avisa si te cobran de más');
});

const tarjetaVisa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 27, diaPago: 11, fechaInicial: '2026-12-01' };
const tele = { id: 'tele', cuentaId: 'visa', comercio: 'Televisor', total: 12000000, moneda: 'CRC', plazo: 12, primerCorte: '2026-09-27', cuotasPagadas: 3 };
const banco = { id: 'bn', clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 50000000, cuota: 2000000, diaPago: 5, proximo: '2027-01-05', fecha: '2026-12-15T08:00' };
const pagar = (monto, fecha, extra) => gasto(monto, fecha, undefined, { tipo: 'traslado', categoriaId: undefined, destinoId: 'visa', ...extra });
const abono = (monto, fecha, extra) => gasto(monto, fecha, undefined, { tipo: 'abono_mio', categoriaId: undefined, deudaId: 'bn', ...extra });
const conDeudas = (movimientos = [], extra) => hacer(movimientos, { cuentas: [bac, tarjetaVisa], planes: [tele], deudas: [banco], ...extra });
const cuotasEn = (estado, modo, hoy) => ver(compromisosEsperados, estado, modo, hoy);
const enFila = ({ nombre, numero, vence, monto, falta, enPeriodo }) => [nombre, numero, vence, monto, falta, enPeriodo];

test('cada cuota sale en su fila y solo suma en el periodo en que vence', () => {
  const quincena = cuotasEn(conDeudas(), 'quincena', '2027-01-02');
  assert.deepEqual(quincena.cuotas.map(enFila), [['Televisor', 4, '2027-01-11', 1000000, 1000000, true], ['Banco', undefined, '2027-01-05', 2000000, 2000000, true]]);
  assert.deepEqual([quincena.tope, quincena.alMes], [3000000, 3000000]);
  const otra = cuotasEn(conDeudas([pagar(1000000, '2027-01-10'), abono(2000000, '2027-01-05')]), 'quincena', '2027-01-16');
  assert.deepEqual(otra.cuotas.map(enFila), [['Televisor', 5, '2027-02-11', 1000000, 0, false], ['Banco', undefined, '2027-02-05', 2000000, 0, false]]);
  assert.deepEqual([otra.tope, otra.alMes], [0, 3000000]);
  assert.equal(cuotasEn(conDeudas(), 'mes', '2027-01-02').tope, 3000000);
});

test('una cuota cuenta en la quincena en que la pagas, aunque venza en otra, y ahí ya no se cuenta', () => {
  const pagos = [pagar(1000000, '2026-12-20'), abono(2000000, '2026-12-30')];
  const alPagar = cuotasEn(conDeudas(pagos), 'quincena', '2026-12-30');
  assert.deepEqual(alPagar.cuotas.map(({ nombre, numero, monto, pagado, falta, completas, enPeriodo }) => [nombre, numero, monto, pagado, falta, completas, enPeriodo]),
    [['Televisor', 4, 1000000, 1000000, 0, 1, true], ['Banco', undefined, 2000000, 2000000, 0, 1, true]]);
  assert.deepEqual([alPagar.tope, alPagar.falta, alPagar.alMes], [3000000, 0, 3000000]);
  const alVencer = cuotasEn(conDeudas(pagos), 'quincena', '2027-01-02');
  assert.deepEqual(alVencer.cuotas.map(enFila), [['Televisor', 5, '2027-02-11', 1000000, 0, false], ['Banco', undefined, '2027-02-05', 2000000, 0, false]]);
  assert.deepEqual([alVencer.tope, alVencer.falta], [0, 0]);
  const mitad = cuotasEn(conDeudas([pagar(400000, '2027-01-01'), abono(500000, '2027-01-01')]), 'quincena', '2027-01-02');
  assert.deepEqual(mitad.cuotas.map(({ monto, pagado, falta, completas }) => [monto, pagado, falta, completas]), [[1000000, 400000, 600000, 0], [2000000, 500000, 1500000, 1]]);
  assert.deepEqual([mitad.tope, mitad.falta, mitad.alMes], [3000000, 2100000, 3000000]);
});

test('pagada una parte en cada quincena, cada una cuenta la suya', () => {
  const estado = conDeudas([pagar(400000, '2026-12-20'), pagar(600000, '2027-01-05')], { deudas: [] });
  const ver = (hoy) => cuotasEn(estado, 'quincena', hoy).cuotas.map(({ numero, monto, pagado, falta }) => [numero, monto, pagado, falta]);
  assert.deepEqual([ver('2026-12-24'), ver('2027-01-02'), ver('2027-01-06')], [[[4, 400000, 400000, 0]], [[4, 600000, 0, 600000]], [[4, 600000, 600000, 0]]]);
});

test('pagar varias cuotas de una vez las cuenta todas ese día', () => {
  const { cuotas: [fila], tope, alMes } = cuotasEn(conDeudas([pagar(3000000, '2027-01-02')], { deudas: [] }), 'quincena', '2027-01-02');
  assert.deepEqual([fila.numero, fila.completas, fila.monto, fila.falta, tope, alMes], [6, 3, 3000000, 0, 3000000, 1000000]);
  const todas = cuotasEn(conDeudas([pagar(9000000, '2027-01-02')], { deudas: [] }), 'quincena', '2027-01-02');
  assert.deepEqual([todas.cuotas[0].completas, todas.tope, todas.alMes], [9, 9000000, 1000000], 'la quincena en que la terminas todavía sale');
});

test('si pagaste una cuota y falta otra, la fila habla de la que falta', () => {
  const { cuotas: [fila] } = cuotasEn(conDeudas([pagar(1000000, '2027-02-02')], { deudas: [] }), 'mes', '2027-02-02');
  assert.deepEqual([fila.numero, fila.vence, fila.pagado, fila.falta], [5, '2027-02-11', 1000000, 1000000]);
  const { cuotas: [ultima] } = cuotasEn(conDeudas([pagar(400000, '2026-12-20', { planId: 'tele' })], { deudas: [] }), 'quincena', '2026-12-24');
  assert.deepEqual([ultima.numero, ultima.pagado, ultima.completas], [12, 400000, 0], 'un abono extra adelanta la última');
});

test('lo que tiene fecha de otro día no cuenta antes de tiempo ni en otra quincena', () => {
  const estado = conDeudas([abono(2000000, '2027-01-05'), abono(700000, '2027-01-12')], { planes: [] });
  const pagado = (hoy, periodo) => compromisosEsperados(estado, periodo, hoy).cuotas[0].pagado;
  const [quincena, anterior] = ['2027-01-06', '2026-12-24'].map((hoy) => elegirPeriodo(estado, 'quincena', undefined, hoy).periodo);
  assert.deepEqual([pagado('2027-01-06', quincena), pagado('2027-01-12', quincena), pagado('2027-01-12', anterior)], [2000000, 2700000, 0]);
});

test('recibir un préstamo no es pagarlo', () => {
  const recibido = gasto(5000, '2027-01-02', undefined, { tipo: 'me_prestaron', categoriaId: undefined, deudaId: 'luis' });
  const deudas = [{ id: 'luis', clase: 'me_prestaron', persona: 'Luis', moneda: 'CRC', saldo: 5000 }];
  assert.deepEqual(cuotasEn(conDeudas([recibido], { planes: [], deudas }), 'quincena', '2027-01-02').cuotas, []);
});

test('un pago de préstamo sin decir de cuál no se cuela en los topes', () => {
  const suelto = conDeudas([abono(1000, '2027-01-02', { deudaId: undefined })], { planes: [], deudas: [] });
  const { categorias, sinTope } = ver(gastosEsperados, suelto, 'quincena', '2027-01-02');
  assert.deepEqual([categorias.map(({ id, gastado }) => [id, gastado]), sinTope], [[['transporte', 0], ['comida', 0]], 0]);
});

test('una cuota vencida sin pagar sigue sumando, solo con lo que falta', () => {
  const { cuotas, tope, alMes } = cuotasEn(conDeudas([pagar(400000, '2027-01-10')]), 'quincena', '2027-01-16');
  assert.deepEqual(cuotas.map(enFila), [['Televisor', 4, '2027-01-11', 600000, 600000, true], ['Banco', undefined, '2027-01-05', 2000000, 2000000, true]]);
  assert.deepEqual([tope, alMes], [2600000, 3000000]);
});

test('si se juntan dos cuotas en un mes suma las dos, y al mes sigue contando una', () => {
  const { cuotas, tope, alMes } = cuotasEn(conDeudas([], { deudas: [] }), 'mes', '2027-02-02');
  assert.deepEqual(cuotas.map(enFila), [['Televisor', 4, '2027-01-11', 2000000, 2000000, true]]);
  assert.deepEqual([tope, alMes], [2000000, 1000000]);
  const alDia = cuotasEn(conDeudas([pagar(1000000, '2027-02-01')], { deudas: [{ ...banco, proximo: '2027-01-29', diaPago: 29 }] }), 'mes', '2027-01-29').cuotas;
  assert.deepEqual(alDia.map(({ vence, enPeriodo }) => [vence, enPeriodo]), [['2027-01-11', true], ['2027-01-29', true]]);
});

test('una cuota que vence el último día de la quincena cuenta en ella, y la del día de pago en la que empieza', () => {
  const vence = (dia, hoy) => cuotasEn(conDeudas([], { planes: [], deudas: [{ ...banco, proximo: dia, diaPago: Number(dia.slice(8)) }] }), 'quincena', hoy).tope;
  assert.deepEqual([vence('2027-01-14', '2027-01-02'), vence('2027-01-15', '2027-01-02'), vence('2027-01-15', '2027-01-15')], [2000000, 0, 2000000]);
});

test('dos compras a cuotas en la misma tarjeta no se mezclan, aunque una no tenga nombre', () => {
  const { cuotas, tope } = cuotasEn(conDeudas([], { planes: [tele, { ...tele, id: 'tel', comercio: undefined, total: 600000, cuotasPagadas: 0, primerCorte: '2026-12-27' }], deudas: [] }), 'quincena', '2027-01-02');
  assert.deepEqual(cuotas.map(enFila), [['Televisor', 4, '2027-01-11', 1000000, 1000000, true], ['Compra a cuotas', 1, '2027-01-11', 50000, 50000, true]]);
  assert.equal(tope, 1050000);
});

test('al terminar una deuda ya no sale, y un abono extra cuenta cuando lo haces', () => {
  const extra = (monto) => conDeudas([pagar(monto, '2026-12-20', { planId: 'tele' }), abono(3000000, '2026-12-20', { extra: true })]);
  assert.deepEqual(cuotasEn(extra(1000000), 'quincena', '2027-01-02').cuotas.map(({ monto, falta }) => [monto, falta]), [[1000000, 1000000], [2000000, 2000000]]);
  assert.deepEqual(cuotasEn(extra(9000000), 'quincena', '2027-01-02').cuotas.map(({ nombre }) => nombre), ['Banco']);
  assert.deepEqual(cuotasEn(extra(1500000), 'quincena', '2026-12-24').cuotas.map(({ numero, completas, pagado, falta }) => [numero, completas, pagado, falta]), [[12, 1, 1500000, 0], [undefined, 1, 3000000, 0]]);
  const ultima = conDeudas([abono(2000000, '2027-01-04')], { planes: [], deudas: [{ ...banco, saldo: 2000000 }] });
  assert.deepEqual(cuotasEn(ultima, 'quincena', '2027-01-06').cuotas.map(({ monto, falta, enPeriodo }) => [monto, falta, enPeriodo]), [[2000000, 0, true]]);
  assert.deepEqual(cuotasEn(ultima, 'quincena', '2027-01-16').cuotas, []);
  assert.deepEqual(cuotasEn(ultima, 'mes', '2027-02-02').cuotas, []);
});

test('lo que te deben y lo que debes sin cuota no salen; un préstamo nuevo sale solo', () => {
  const deudas = [{ ...banco, id: 'ana', clase: 'preste' }, { id: 'luis', clase: 'me_prestaron', persona: 'Luis', moneda: 'CRC', saldo: 5000 }];
  assert.deepEqual(cuotasEn(conDeudas([], { planes: [], deudas }), 'quincena', '2027-01-02').cuotas, []);
  const conAbono = cuotasEn(conDeudas([abono(1000, '2027-01-02', { deudaId: 'luis' }), abono(70, '2027-01-02', { deudaId: 'luis', estado: 'ignorado' })], { planes: [], deudas }), 'quincena', '2027-01-02');
  assert.deepEqual([conAbono.cuotas.map(({ nombre, pagado, falta }) => [nombre, pagado, falta]), conAbono.tope, conAbono.alMes], [[['Luis', 1000, 0]], 1000, 0]);
  const nuevo = { ...banco, id: 'nuevo', clase: 'me_prestaron', persona: 'Tía', moneda: 'USD', cuota: 10000, saldo: 50000 };
  const { cuotas: [fila], tope } = cuotasEn(conDeudas([], { planes: [], deudas: [...deudas, nuevo] }), 'quincena', '2027-01-02');
  assert.deepEqual([fila.nombre, fila.moneda, fila.monto, tope], ['Tía', 'USD', 10000, 5000000]);
});

test('el pago de la tarjeta no suma en ningún lado, y una compra a tasa cero no gasta tope', () => {
  const compra = gasto(12000000, '2026-12-20', undefined, { cuentaId: 'visa', categoriaId: 'comida', planId: 'tele' });
  const estado = (movimientos) => conDeudas([compra, ...movimientos], { planes: [{ ...tele, primerCorte: '2026-12-27', cuotasPagadas: 0 }], deudas: [] });
  const sale = (suyo, hoy) => cuotasEn(suyo, 'quincena', hoy).tope + ver(gastosEsperados, suyo, 'quincena', hoy).tope;
  assert.equal(sale(estado([]), '2027-01-02'), 1000000 + 1000000 + 52000 * 5);
  assert.equal(sale(estado([pagar(1000000, '2027-01-02')]), '2027-01-02'), 1000000 + 1000000 + 52000 * 5);
  assert.equal(ver(gastosEsperados, estado([]), 'quincena', '2026-12-24').sinTope, 0);
});

test('lo que pasas a tus ahorros cada mes sale aparte, hecho o por hacer', () => {
  const viaje = { id: 'viaje', nombre: 'Viaje', clase: 'ahorro', moneda: 'USD', saldoInicial: 0, fechaInicial: '2026-12-01' };
  const cuota = fijo('ap', 1000, '2027-01-05', { nombre: 'Viaje', moneda: 'USD', cuentaId: 'bac', destinoId: 'viaje' });
  const con = (movimientos, extra) => cuotasEn(hacer(movimientos, { cuentas: [bac, viaje], fijos: [{ ...cuota, ...extra }] }), 'quincena', '2027-01-06');
  const uno = (r) => [r.ahorros.map(enFila), r.tope];
  assert.deepEqual(uno(con([], { proximo: '2027-01-10' })), [[['Viaje', undefined, '2027-01-10', 1000, 1000, true]], 500000]);
  const hecho = gasto(500000, '2027-01-05', undefined, { tipo: 'traslado', categoriaId: undefined, destinoId: 'viaje', fijoId: 'ap', montoDestino: 1000, monedaDestino: 'USD' });
  assert.deepEqual(uno(con([hecho], { proximo: '2027-02-05' })), [[['Viaje', undefined, '2027-01-05', 1000, 0, true]], 500000]);
  assert.deepEqual(uno(con([], { proximo: '2027-02-05' })), [[['Viaje', undefined, '2027-02-05', 1000, 0, false]], 0]);
  assert.deepEqual(con([], { destinoId: undefined }).ahorros, []);
  assert.deepEqual(uno(con([{ ...hecho, estado: 'ignorado' }], { proximo: '2027-01-10' })), uno(con([], { proximo: '2027-01-10' })));
  const cumplido = hacer([], { cuentas: [bac, { ...viaje, vence: '2027-01-08' }], fijos: [{ ...cuota, proximo: '2027-01-10' }] });
  assert.deepEqual(cuotasEn(cumplido, 'quincena', '2027-01-06').ahorros, [], 'un objetivo que ya venció no pide más');
  assert.equal(ver(gastosEsperados, cumplido, 'quincena', '2027-01-06').porPagar, 0);
  assert.equal(ver(gastosEsperados, hacer([], { cuentas: [bac, viaje], fijos: [{ ...cuota, proximo: '2027-01-10' }] }), 'quincena', '2027-01-06').porPagar, 0, 'ahorrar no es un gasto');
});
