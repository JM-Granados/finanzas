import test from 'node:test';
import assert from 'node:assert/strict';
import { eventosDe, fechaConocida, fechasSugeridas, noGastaEn } from '../docs/js/eventos.js';
import { resumen } from '../docs/js/motor.js';
import { compromisosEsperados, gastosEsperados, umbrales } from '../docs/js/presupuesto.js';
import { elegirPeriodo } from '../docs/js/periodos.js';
import { eventoDesde, movimientoDesde } from '../docs/js/registro.js';

const HOY = '2026-12-16';
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 20000000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const navidad = { id: 'navidad-2026', nombre: 'Navidad', monto: 10000000, moneda: 'CRC', fecha: '2026-12-24', estado: 'activo' };
const comida = { id: 'comida', nombre: 'Comida', subtipos: [], presupuesto: { monto: 5000000 } };
const hacer = (extra = {}) => ({
  cuentas: [bac, visa], movimientos: [], planes: [], deudas: [], fijos: [], apartados: [navidad], categorias: [comida], correos: [], dolar: [],
  config: { feriados: ['12-25', '01-01'], tasaRef: 500, quincena: { monto: 30000000, moneda: 'CRC', cuentaId: 'bac' } }, ...extra,
});
const gasto = (monto, extra) => ({
  id: `g${monto}`, tipo: 'gasto', monto, moneda: 'CRC', cuentaId: 'bac', fecha: '2026-12-16T10:00', estado: 'ok', origen: 'manual', categoriaId: 'comida', apartadoId: 'navidad-2026', ...extra,
});
const evento = (estado, hoy = HOY) => eventosDe(estado, hoy)[0];

test('las fechas que se mueven caen en su día cada año', () => {
  const dia = (id) => fechaConocida(id)?.fecha;
  assert.deepEqual(['2026', '2027', '2028', '2029', '2030', '2035', '2038', '2049'].map((anio) => dia(`semana-santa-${anio}`)),
    ['2026-04-02', '2027-03-25', '2028-04-13', '2029-03-29', '2030-04-18', '2035-03-22', '2038-04-22', '2049-04-15']);
  assert.deepEqual([dia('dia-del-padre-2026'), dia('dia-del-padre-2027'), dia('dia-del-padre-2031')], ['2026-06-21', '2027-06-20', '2031-06-15']);
  assert.deepEqual([dia('black-friday-2026'), dia('black-friday-2027'), dia('black-friday-2029')], ['2026-11-27', '2027-11-26', '2029-11-23']);
  assert.deepEqual([dia('dia-de-la-madre-2027'), dia('san-valentin-2027'), dia('fin-de-anio-2026')], ['2027-08-15', '2027-02-14', '2026-12-31']);
  assert.deepEqual([dia('otra-cosa-2026'), dia('navidad'), dia('nueva'), dia(undefined), dia('constructor-2026')], [undefined, undefined, undefined, undefined, undefined]);
});

test('sugiere la fecha más cercana del próximo mes, y no vuelve a preguntar', () => {
  const ve = (hoy, apartados = []) => fechasSugeridas({ apartados }, hoy)[0]?.id;
  assert.equal(ve('2026-10-27'), undefined);
  assert.equal(ve('2026-10-28'), 'black-friday-2026');
  assert.equal(ve('2026-11-27'), 'navidad-2026');
  assert.equal(ve('2026-12-23'), 'navidad-2026');
  assert.equal(ve('2026-12-24'), 'fin-de-anio-2026');
  assert.equal(ve('2026-12-31'), undefined);
  assert.equal(ve('2026-12-10', [navidad]), 'fin-de-anio-2026');
  const no = noGastaEn(fechasSugeridas({ apartados: [] }, '2026-12-10')[0]);
  assert.deepEqual(no, { id: 'navidad-2026', nombre: 'Navidad', fecha: '2026-12-24', monto: 0, moneda: 'CRC', estado: 'liberado' });
  assert.equal(ve('2026-12-10', [no]), 'fin-de-anio-2026');
  assert.equal(ve('2027-12-10', [no]), 'navidad-2027');
});

test('lo que compras para la fecha baja su presupuesto', () => {
  assert.deepEqual([evento(hacer()).gastado, evento(hacer()).queda], [0, 10000000]);
  const con = (...movimientos) => {
    const { gastado, queda } = evento(hacer({ movimientos }));
    return [gastado, queda];
  };
  assert.deepEqual(con(gasto(3000000), gasto(500000, { apartadoId: undefined })), [3000000, 7000000]);
  assert.deepEqual(con(gasto(2000, { moneda: 'USD', cuentaId: 'visa' })), [1000000, 9000000], 'en dólares');
  assert.deepEqual(con(gasto(3000000), gasto(1000000, { tipo: 'ingreso', apartadoId: undefined, devuelveId: 'g3000000' })), [2000000, 8000000], 'con devolución');
  assert.deepEqual(con(gasto(3000000, { cuentaId: 'visa', planId: 'p' })), [3000000, 7000000], 'a tasa cero cuenta completa');
  assert.deepEqual(con(gasto(3000000, { estado: 'ignorado' }), gasto(1000000, { fecha: '2026-12-20T10:00' })), [0, 10000000], 'ni ignorado ni del futuro');
  assert.deepEqual(con(gasto(12000000)), [12000000, 0], 'si te pasas no queda nada');
  assert.deepEqual(con(gasto(3000000, { borrado: true })), [0, 10000000], 'una compra borrada no cuenta');
  assert.equal(evento(hacer({ apartados: [{ ...navidad, monto: 20000, moneda: 'USD' }], movimientos: [gasto(3000000)] })).queda, 7000000, 'presupuesto en dólares');
  assert.equal(evento(hacer({ apartados: [{ ...navidad, borrado: true }] })), undefined);
});

test('la fecha se aparta con la quincena que la cubre, y se suelta sola al pasar', () => {
  const ver = (hoy, extra) => {
    const { comprometido, apartado, disponible, margen, proximos } = resumen(hacer(extra), hoy);
    return { comprometido, apartado, disponible, margen, sale: proximos.filter(({ clase }) => clase === 'evento').map(({ fecha, monto, id }) => [fecha, monto, id]) };
  };
  assert.deepEqual(ver(HOY), { comprometido: 10000000, apartado: 0, disponible: 10000000, margen: 10000000, sale: [['2026-12-24', -10000000, 'navidad-2026']] });
  assert.deepEqual(ver('2026-12-10'), { comprometido: 0, apartado: 0, disponible: 20000000, margen: 20000000, sale: [['2026-12-24', -10000000, 'navidad-2026']] });
  assert.equal(ver('2026-12-24').comprometido, 10000000);
  assert.deepEqual(ver('2026-12-25'), { comprometido: 0, apartado: 0, disponible: 20000000, margen: 20000000, sale: [] });
  assert.equal(ver(HOY, { apartados: [{ ...navidad, estado: 'liberado' }] }).disponible, 20000000);
  assert.equal(ver(HOY, { cuentas: [bac], config: { tasaRef: 500 } }).margen, 10000000, 'también sin quincena ni tarjeta');
  assert.equal(ver(HOY, { apartados: [{ ...navidad, fecha: undefined }] }).apartado, 10000000, 'uno sin fecha sigue igual');
});

test('comprar para la fecha no toca el disponible, con débito ni con crédito', () => {
  const estado = hacer({ cuentas: [{ ...bac, saldoInicial: 12000000 }, visa] });
  assert.equal(resumen(estado, HOY).disponible, 2000000);
  for (const cuentaId of ['bac', 'visa']) {
    const datos = { tipo: 'gasto', fecha: `${HOY}T10:00`, monto: 6000000, moneda: 'CRC', cuentaId, categoriaId: 'comida', apartadoId: 'navidad-2026' };
    const { movimientos } = movimientoDesde(estado, datos, HOY);
    assert.equal(movimientos[0].apartadoId, 'navidad-2026');
    assert.equal(resumen({ ...estado, movimientos }, HOY).disponible, 2000000, cuentaId);
  }
});

test('marcar después una compra que ya estaba repartida la vuelve a apartar completa', () => {
  const estado = hacer({ cuentas: [{ ...bac, saldoInicial: 12000000 }, visa] });
  const datos = { tipo: 'gasto', fecha: `${HOY}T10:00`, monto: 6000000, moneda: 'CRC', cuentaId: 'visa', categoriaId: 'comida' };
  const [normal] = movimientoDesde(estado, datos, HOY).movimientos;
  assert.ok(normal.asignacion.length > 0 && normal.asignacion[0].fecha > HOY, 'no cabía en el disponible');
  const con = { ...estado, movimientos: [normal] };
  const [igual] = movimientoDesde({ ...con, cuentas: [bac, visa] }, { ...normal, descripcion: 'Cena', apartadoId: '' }, HOY).movimientos;
  assert.deepEqual([igual.asignacion, 'apartadoId' in igual], [normal.asignacion, false], 'cambiar otra cosa no la reparte de nuevo');
  const [marcada] = movimientoDesde(con, { ...normal, apartadoId: 'navidad-2026' }, HOY).movimientos;
  assert.deepEqual(marcada.asignacion, [{ fecha: HOY, monto: 6000000 }]);
  assert.equal(resumen({ ...estado, movimientos: [marcada] }, HOY).disponible, 2000000);
});

test('editar no pierde para qué fecha era, y solo un gasto la lleva', () => {
  const previo = gasto(3000000);
  const estado = hacer({ movimientos: [previo] });
  const { apartadoId, ...datos } = previo;
  assert.equal(movimientoDesde(estado, { ...datos, monto: 100 }, HOY).movimientos[0].apartadoId, 'navidad-2026');
  assert.equal('apartadoId' in movimientoDesde(estado, { ...datos, apartadoId: undefined }, HOY).movimientos[0], false);
  assert.equal('apartadoId' in movimientoDesde(estado, { ...datos, tipo: 'ingreso' }, HOY).movimientos[0], false);
});

test('lo de una fecha no gasta el tope de su categoría, y se presupuesta aparte', () => {
  const estado = hacer({ movimientos: [gasto(4500000), gasto(1000000, { apartadoId: undefined })] });
  const ver = (hoy, modo = 'quincena') => compromisosEsperados(estado, elegirPeriodo(estado, modo, undefined, hoy).periodo, hoy);
  const { periodo } = elegirPeriodo(estado, 'quincena', undefined, HOY);
  const [suya] = gastosEsperados(estado, periodo, HOY).categorias;
  assert.deepEqual([suya.gastado, suya.queda], [1000000, 4000000]);
  assert.equal(umbrales(estado, periodo, HOY).some(({ resta }) => resta <= 0), false);
  const fila = { id: 'navidad-2026', nombre: 'Navidad', fecha: '2026-12-24' };
  assert.deepEqual(ver(HOY).fechas, [{ ...fila, gastado: 4500000, falta: 5500000, monto: 10000000 }]);
  assert.equal(ver(HOY).tope, 10000000);
  assert.deepEqual(ver('2026-12-26').fechas, [{ ...fila, gastado: 4500000, falta: 0, monto: 4500000 }], 'lo que no gastaste ya no cuenta');
  assert.deepEqual(ver('2027-01-02').fechas, []);
});

test('si quitas la fecha, sus compras vuelven al tope de su categoría', () => {
  for (const apartados of [[{ ...navidad, estado: 'liberado' }], []]) {
    const estado = hacer({ movimientos: [gasto(4500000)], apartados });
    const { periodo } = elegirPeriodo(estado, 'quincena', undefined, HOY);
    assert.equal(gastosEsperados(estado, periodo, HOY).categorias[0].gastado, 4500000);
    assert.deepEqual(compromisosEsperados(estado, periodo, HOY).fechas, []);
  }
});

test('comprar antes cuenta en la quincena en que compraste, sin repetirse', () => {
  const temprano = gasto(4000000, { fecha: '2026-12-10T10:00' });
  const estado = hacer({ movimientos: [temprano] });
  const en = (hoy) => compromisosEsperados(estado, elegirPeriodo(estado, 'quincena', undefined, hoy).periodo, hoy).fechas.map(({ gastado, falta }) => [gastado, falta]);
  assert.deepEqual(en('2026-12-12'), [[4000000, 0]]);
  assert.deepEqual(en(HOY), [[0, 6000000]]);
  const quincena = (desde, hasta) => compromisosEsperados(hacer({ movimientos: [gasto(4000000, { fecha: '2026-11-30T10:00' }), gasto(1000000)] }), { desde, hasta, quincenas: [{ desde, hasta }] }, HOY).fechas.map(({ gastado, falta }) => [gastado, falta]);
  assert.deepEqual(quincena('2026-11-30', '2026-12-14'), [[4000000, 0]], 'la pasada no cuenta lo de ahora');
  assert.deepEqual(quincena('2026-12-31', '2027-01-14'), [], 'ni la siguiente');
});

test('una fecha se guarda con su presupuesto, y revisa lo que escribes', () => {
  const datos = { nombre: ' Cumple de Ana ', monto: '25.000', moneda: 'CRC', fecha: '2027-01-20' };
  const { id, ...nueva } = eventoDesde(datos, undefined, HOY);
  assert.ok(id);
  assert.deepEqual(nueva, { nombre: 'Cumple de Ana', monto: 2500000, moneda: 'CRC', fecha: '2027-01-20', estado: 'activo' });
  assert.equal(eventoDesde(datos, fechaConocida('navidad-2026'), HOY).id, 'navidad-2026');
  assert.deepEqual(eventoDesde({ ...datos, monto: '1' }, { ...navidad, actualizado: 'x' }, HOY), { ...navidad, actualizado: 'x', nombre: 'Cumple de Ana', monto: 100, fecha: '2027-01-20' });
  assert.throws(() => eventoDesde({ ...datos, nombre: ' ' }, undefined, HOY), /nombre/);
  assert.throws(() => eventoDesde({ ...datos, monto: '0' }, undefined, HOY), /mayor que cero/);
  assert.throws(() => eventoDesde({ ...datos, fecha: '' }, undefined, HOY), /fecha/);
  assert.equal(eventoDesde({ ...datos, fecha: HOY }, undefined, HOY).fecha, HOY, 'puede ser hoy');
  assert.throws(() => eventoDesde({ ...datos, fecha: '2026-12-15' }, undefined, HOY), /ya pasó/);
  assert.equal(eventoDesde({ ...datos, fecha: '2026-12-24' }, navidad, '2026-12-26').fecha, '2026-12-24', 'una que ya pasó se puede corregir');
});
