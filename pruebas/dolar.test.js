import test from 'node:test';
import assert from 'node:assert/strict';
import { gastosDe, porCategoria } from '../docs/js/analisis.js';
import { avisoDe } from '../docs/js/avisos.js';
import { cuadrar, cuadrarCorte } from '../docs/js/cuadre.js';
import { completar } from '../docs/js/datos.js';
import { comoLoCobran, pagosPorVencer, totales } from '../docs/js/deudas.js';
import { tasaDel } from '../docs/js/dinero.js';
import { resumenTexto } from '../docs/js/exportar.js';
import { enCero, resumen } from '../docs/js/motor.js';
import { costoDe } from '../docs/js/movimientos.js';
import { patrimonio } from '../docs/js/patrimonio.js';
import { elegirPeriodo } from '../docs/js/periodos.js';
import { compromisosEsperados, gastosEsperados } from '../docs/js/presupuesto.js';
import { corregirPlan, dolarDesde, fijoDesde, movimientoDesde, pagarFijo } from '../docs/js/registro.js';
import { cobradaEnColones, cobradaEnDolares, historialDeCuotas, planesPorPagar, resumenTarjeta } from '../docs/js/tarjeta.js';

const HOY = '2026-12-29';
const dolar = [
  { id: '2026-11-27', compra: 400, venta: 414 },
  { id: '2026-12-24', compra: 410, venta: 424 },
  { id: '2026-12-29', compra: 412.5, venta: 426 },
];
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 27, diaPago: 11, fechaInicial: '2026-11-01T00:00', limite: { monto: 100000, moneda: 'USD' } };
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 50000000, fechaInicial: '2026-11-01T00:00' };
const viaje = { id: 'viaje', cuentaId: 'visa', comercio: 'Viaje', total: 60000, moneda: 'USD', plazo: 6, primerCorte: '2026-11-27', cuotasPagadas: 0 };
const mov = (id, datos) => ({ id, tipo: 'gasto', cuentaId: 'visa', fecha: '2026-12-01T10:00', monto: 1000000, moneda: 'CRC', estado: 'ok', origen: 'manual', ...datos });
const pago = (monto, fecha, datos) => mov(`pago-${fecha}`, { tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa', fecha: `${fecha}T09:00`, monto, ...datos });
const estado = (extra = {}) => ({
  cuentas: [bac, visa], movimientos: [], planes: [viaje], deudas: [], fijos: [], apartados: [], categorias: [], correos: [], dolar,
  config: { quincena: { monto: 30000000, moneda: 'CRC', cuentaId: 'bac' }, feriados: ['12-25', '01-01'], tasaRef: 415 }, ...extra,
});
const enTarjeta = (extra) => resumenTarjeta({ ...estado(extra), cuenta: visa, hoy: HOY, tasa: 415 });

test('el dólar de un día es el último que se conoce hasta ese día', () => {
  assert.equal(tasaDel(dolar, '2026-11-28').compra, 400);
  assert.equal(tasaDel(dolar, '2026-12-24').compra, 410);
  assert.equal(tasaDel(dolar, '2026-12-28').compra, 410);
  assert.equal(tasaDel(dolar, '2027-05-01').compra, 412.5, 'lo que viene va al último precio');
  assert.equal(tasaDel(dolar, '2026-01-01').compra, 400, 'antes del primero vale el primero');
  assert.equal(tasaDel([], HOY), undefined);
  assert.equal(tasaDel(undefined, HOY), undefined);
});

test('la app ordena los precios del dólar al abrir, y sin precios sigue igual', () => {
  const guardado = { ...estado(), dolar: dolar.toReversed() };
  assert.deepEqual(completar(guardado).dolar.map(({ id }) => id), ['2026-11-27', '2026-12-24', '2026-12-29']);
  assert.deepEqual(completar({ ...guardado, dolar: undefined }).dolar, []);
});

test('una cuota en dólares se debe en colones, al precio del día del corte', () => {
  const cuotas = enTarjeta().cortes.map(({ corte, cuotas: suyas, pendiente }) => [corte, suyas.CRC, pendiente.CRC, pendiente.USD]);
  assert.deepEqual(cuotas.slice(0, 3), [
    ['2026-11-27', 4000000, 4000000, 0],
    ['2026-12-27', 4100000, 4100000, 0],
    ['2027-01-27', 4125000, 4125000, 0],
  ]);
  const [suyo] = enTarjeta().planes;
  assert.deepEqual([suyo.moneda, suyo.saldo, suyo.restantes], ['CRC', 4000000 + 4100000 + 4 * 4125000, 6]);
  assert.equal(Math.round(suyo.saldo / suyo.tasa), 60000, 'y se puede volver a ver en dólares exactos');
  assert.deepEqual(suyo.cuotas.map(({ tasa }) => tasa), [400, 410, 412.5, 412.5, 412.5, 412.5]);
});

test('sin precio del BAC, una compra a cuotas en dólares se sigue debiendo en dólares', () => {
  const { cortes, planes: [suyo], cupo } = enTarjeta({ dolar: [] });
  assert.deepEqual([cortes[0].pendiente, suyo.moneda, suyo.saldo, suyo.tasa], [{ CRC: 0, USD: 10000 }, 'USD', 60000, undefined]);
  assert.equal(cupo, 40000);
});

test('el cupo usa la compra del BAC y no el dólar de Flex', () => {
  const compras = { planes: [], movimientos: [mov('super', { monto: 4125000 })] };
  assert.equal(enTarjeta(compras).cupo, 100000 - 10000);
  assert.equal(enTarjeta({ ...compras, dolar: [] }).cupo, 100000 - Math.round(4125000 / 415));
  assert.equal(resumenTarjeta({ ...estado(compras), cuenta: visa, hoy: '2026-12-26', tasa: 415 }).cupo, 100000 - Math.round(4125000 / 410), 'con el precio de ese día');
});

test('pagar en colones cubre la cuota, y un precio nuevo no toca lo ya cobrado', () => {
  const pagado = { movimientos: [pago(4000000, '2026-11-30'), pago(4100000, '2026-12-28')] };
  const cuotas = historialDeCuotas({ ...estado(pagado), cuenta: visa, hoy: HOY });
  assert.deepEqual(cuotas.map(({ falta }) => falta), [0, 0, 4125000, 4125000, 4125000, 4125000]);
  assert.deepEqual(cuotas[1].hechos, [{ fecha: '2026-12-28', monto: 4100000 }]);
  assert.deepEqual([cuotas[1].moneda, cuotas[1].tasa], ['CRC', 410]);
  const manana = historialDeCuotas({ ...estado({ ...pagado, dolar: [...dolar, { id: '2026-12-30', compra: 420, venta: 434 }] }), cuenta: visa, hoy: '2026-12-30' });
  assert.deepEqual(manana.map(({ falta }) => falta), [0, 0, 4200000, 4200000, 4200000, 4200000]);
  assert.deepEqual(planesPorPagar({ ...estado(pagado), cuenta: visa, hoy: HOY }).map(({ saldo, moneda, tasa }) => [saldo, moneda, tasa]), [[4 * 4125000, 'CRC', 412.5]]);
});

test('una cuota pagada recuerda su dólar, para verla en las dos monedas', () => {
  const movimientos = [pago(4000000, '2026-11-30')];
  const [suya] = gastosDe(estado({ movimientos }), '2026-11-01', HOY);
  assert.deepEqual([suya.monto, suya.tasa], [4000000, 400]);
  const [sinPrecio] = gastosDe(estado({ movimientos: [pago(4150000, '2026-11-30', { montoDestino: 10000, monedaDestino: 'USD' })], dolar: [] }), '2026-11-01', HOY);
  assert.deepEqual([sinPrecio.monto, sinPrecio.tasa], [4150000, 415], 'sin precio del BAC, el de los totales');
  const [enColones] = gastosDe(estado({ movimientos, planes: [{ ...viaje, total: 24000000, moneda: 'CRC' }] }), '2026-11-01', HOY);
  assert.equal(enColones.tasa, undefined);
});

test('un abono extraordinario en dólares baja las últimas cuotas', () => {
  const abono = pago(8300000, '2026-12-20', { montoDestino: 20000, monedaDestino: 'USD', planId: 'viaje' });
  const [suyo] = enTarjeta({ movimientos: [abono] }).planes;
  assert.deepEqual([suyo.restantes, suyo.saldo], [4, 4000000 + 4100000 + 2 * 4125000]);
});

test('en toda la app, la compra en dólares pesa lo mismo que si estuviera en colones', () => {
  const fijo = [{ id: '2026-11-01', compra: 400, venta: 414 }];
  const movimientos = [mov('super'), pago(4000000, '2026-11-30'), pago(3000000, '2026-12-28')];
  const enDolares = estado({ dolar: fijo, movimientos });
  const enColones = estado({ dolar: fijo, movimientos, planes: [{ ...viaje, total: 24000000, moneda: 'CRC' }] });
  const { periodo } = elegirPeriodo(enDolares, 'mes', undefined, HOY);
  const sinTasa = (filas) => filas.map(({ tasa, ...fila }) => fila);
  const medidas = {
    resumen: (e) => { const r = resumen(e, HOY); return { ...r, separado: r.separado.map((parte) => ({ ...parte, planes: sinTasa(parte.planes) })) }; },
    totales: (e) => totales(e, HOY),
    patrimonio: (e) => patrimonio(e, HOY),
    enCero: (e) => enCero(e, visa, HOY),
    gastos: (e) => porCategoria(e, '2026-11-01', HOY),
    compromisos: (e) => { const { cuotas, ...resto } = compromisosEsperados(e, periodo, HOY); return { ...resto, cuotas: sinTasa(cuotas) }; },
    cuadrar: (e) => cuadrar({ estado: e, cuentaId: 'bac', saldoReal: 50000000 - 7000000 - 6100000, hoy: HOY }),
    corte: (e) => cuadrarCorte({ estado: e, cuentaId: 'visa', corte: '2026-12-27', banco: { CRC: 100, USD: 0 } }),
    aviso: (e) => avisoDe(e, '2027-01-10'),
  };
  for (const [nombre, medir] of Object.entries(medidas)) assert.deepEqual(medir(enDolares), medir(enColones), nombre);
  assert.equal(totales(enDolares, HOY).debo, 24000000 + 1000000 - 7000000);
  assert.match(resumenTexto(enDolares, HOY), /Debo: ₡180\.000,00/);
});

test('una compra en dólares que el BAC cobró en colones se debe en colones', () => {
  const seguro = mov('seguro', { monto: 370, moneda: 'USD', montoCuenta: 156880 });
  assert.deepEqual(costoDe([bac, visa], seguro), { monto: 156880, moneda: 'CRC' });
  const { cortes } = enTarjeta({ planes: [], movimientos: [seguro] });
  assert.deepEqual(cortes[0].pendiente, { CRC: 156880, USD: 0 });
});

test('al anotar una compra en dólares se guarda lo que cobraron en colones, y se aparta en colones', () => {
  const datos = { tipo: 'gasto', fecha: '2026-12-29T10:00', monto: 370, moneda: 'USD', cuentaId: 'visa' };
  const [con] = movimientoDesde(estado({ planes: [] }), { ...datos, montoCuenta: 157620 }, HOY).movimientos;
  assert.deepEqual([con.monto, con.moneda, con.montoCuenta, con.asignacion], [370, 'USD', 157620, [{ fecha: HOY, monto: 157620 }]]);
  const [sin] = movimientoDesde(estado({ planes: [] }), datos, HOY).movimientos;
  assert.deepEqual([sin.montoCuenta, sin.asignacion], [undefined, [{ fecha: HOY, monto: 370 }]]);
  const guardado = estado({ planes: [], movimientos: [con] });
  const [otra] = movimientoDesde(guardado, { ...datos, id: con.id, montoCuenta: 160000 }, HOY).movimientos;
  assert.deepEqual(otra.asignacion, [{ fecha: HOY, monto: 160000 }], 'si cambia lo cobrado, cambia lo apartado');
  const [quitada] = movimientoDesde(guardado, { ...datos, id: con.id }, HOY).movimientos;
  assert.deepEqual([quitada.montoCuenta, quitada.asignacion], [undefined, [{ fecha: HOY, monto: 370 }]]);
  const { movimientos: [aCuotas], planes: [plan] } = movimientoDesde(estado({ planes: [] }), { ...datos, montoCuenta: 157620, cuotas: 3 }, HOY);
  assert.deepEqual([aCuotas.montoCuenta, plan.moneda], [undefined, 'USD'], 'a cuotas cuenta el plan');
  const [colones] = movimientoDesde(estado({ planes: [] }), { ...datos, monto: 5000, moneda: 'CRC', montoCuenta: 157620 }, HOY).movimientos;
  assert.deepEqual([colones.montoCuenta, colones.asignacion], [undefined, [{ fecha: HOY, monto: 5000 }]], 'en colones no hay nada que cambiar');
});

test('un pago fijo que el BAC cobra en colones va con la venta del día', () => {
  const fijo = fijoDesde({ nombre: 'Seguro', monto: '3,70', moneda: 'USD', proximo: '2026-12-28', cadaMeses: '1', enColones: 'on' });
  assert.equal(fijo.enColones, true);
  assert.equal(fijoDesde({ nombre: 'Seguro', monto: '3,70', moneda: 'CRC', proximo: '2026-12-28', cadaMeses: '1', enColones: 'on' }).enColones, undefined, 'solo si está en dólares');
  const pagos = pagosPorVencer({ ...estado(), fijos: [fijo] }, HOY, '2027-01-31');
  assert.deepEqual(pagos.map(({ vence, monto, moneda, tasa }) => [vence, monto, moneda, tasa]), [['2026-12-28', 156880, 'CRC', 424], ['2027-01-28', 157620, 'CRC', 426]]);
  assert.deepEqual(pagosPorVencer({ ...estado({ dolar: [] }), fijos: [fijo] }, HOY, '2026-12-31').map(({ monto, moneda }) => [monto, moneda]), [[370, 'USD']]);
  const conFijo = estado({ planes: [], fijos: [fijo] });
  assert.equal(resumen(conFijo, HOY).comprometido, 156880);
  assert.equal(gastosEsperados(conFijo, elegirPeriodo(conFijo, 'quincena', undefined, HOY).periodo, HOY).porPagar, 156880);
  const correo = mov('seguro', { monto: 370, moneda: 'USD', fecha: '2026-12-28T08:00' });
  assert.equal(pagarFijo(conFijo, fijo, correo).movimientos[0].montoCuenta, 156880);
  assert.equal(pagarFijo(conFijo, fijo, { ...correo, montoCuenta: 160000 }).movimientos[0].montoCuenta, 160000, 'lo que tú escribes manda');
  assert.equal(pagarFijo(conFijo, { ...fijo, enColones: undefined }, correo).movimientos[0].montoCuenta, undefined);
  assert.equal(pagarFijo(conFijo, fijo, { ...correo, cuentaId: 'bac' }).movimientos[0].montoCuenta, undefined, 'solo la tarjeta lo pasa a colones');
  assert.deepEqual(comoLoCobran({ monto: 5000, moneda: 'CRC', enColones: true }, dolar, HOY), { monto: 5000, moneda: 'CRC' });
  const viene = resumen(conFijo, HOY).proximos.filter(({ clase }) => clase === 'fijo');
  assert.deepEqual(viene.slice(0, 2).map(({ monto, tasa }) => [monto, tasa]), [[-156880, 424], [-157620, 426]], 'Lo que viene sabe su dólar');
  assert.equal(pagarFijo(conFijo, fijo, { ...correo, cuentaId: 'bac', moneda: 'CRC' }).movimientos[0].montoCuenta, undefined);
});

test('el dólar del BAC también se puede escribir a mano', () => {
  assert.deepEqual(dolarDesde({ compra: '442', venta: '456,5' }, HOY), { dolar: [{ id: HOY, compra: 442, venta: 456.5 }] });
  for (const malo of [{ compra: '', venta: '456' }, { compra: '442', venta: '' }, { compra: '456', venta: '442' }, { compra: '0', venta: '0' }]) {
    assert.throws(() => dolarDesde(malo, HOY), /los dos precios/, JSON.stringify(malo));
  }
});

test('corregir una compra a cuotas a dólares deja igual sus cortes y lo que ya pagaste', () => {
  const enColones = { ...viaje, total: 24720000, moneda: 'CRC', cuotasPagadas: 2, comercio: 'Viaje' };
  assert.deepEqual(corregirPlan(enColones, { total: '600', moneda: 'USD' }), { planes: [{ ...enColones, total: 60000, moneda: 'USD' }] });
  assert.throws(() => corregirPlan(enColones, { total: '0', moneda: 'USD' }), /total/);
  const [plan] = corregirPlan(enColones, { total: '600', moneda: 'USD' }).planes;
  const { cuotas } = resumenTarjeta({ cuenta: visa, movimientos: [], planes: [plan], hoy: HOY, tasa: 500, dolar }).planes[0];
  assert.deepEqual(cuotas.map(({ corte, monto }) => [corte, monto]), [['2027-01-27', 4125000], ['2027-02-27', 4125000], ['2027-03-27', 4125000], ['2027-04-27', 4125000]]);
});

test('pasar una compra a colones y devolverla a dólares deja lo apartado como estaba', () => {
  const compra = mov('juego', { monto: 1000, moneda: 'USD', asignacion: [{ fecha: '2026-12-15', monto: 600 }, { fecha: '2026-12-31', monto: 400 }] });
  const cobrada = cobradaEnColones(compra, 424);
  assert.deepEqual([cobrada.montoCuenta, cobrada.asignacion.map(({ monto }) => monto)], [424000, [254400, 169600]]);
  assert.deepEqual(cobradaEnDolares(cobrada), compra);
  assert.equal('asignacion' in cobradaEnColones(mov('otra', { monto: 1000, moneda: 'USD' }), 424), false);
});

test('una cuota en dólares pagada en colones queda pagada en toda la app', () => {
  const corto = { ...viaje, total: 20000, plazo: 2 };
  const pagada = estado({ planes: [corto], movimientos: [pago(4000000, '2026-11-30'), pago(4100000, '2026-12-28')] });
  assert.equal(enCero(pagada, visa, HOY), true);
  assert.doesNotMatch(JSON.stringify(avisoDe(pagada, '2027-01-10')), /Pago de Visa/);
  const debe = estado({ planes: [corto], movimientos: [pago(4000000, '2026-11-30')] });
  assert.equal(enCero(debe, visa, HOY), false);
  assert.match(JSON.stringify(avisoDe(debe, '2027-01-10')), /Pago de Visa/);
  const saldo = 50000000 - 4000000;
  assert.deepEqual(cuadrar({ estado: debe, cuentaId: 'bac', saldoReal: saldo - 4100000, hoy: HOY }).pistas.map(({ tipo }) => tipo), ['pago_tarjeta']);
});

test('una cuota en dólares lleva su dólar a Categorías', () => {
  const e = estado({ movimientos: [pago(4000000, '2026-11-30')] });
  const [cuota] = compromisosEsperados(e, elegirPeriodo(e, 'mes', undefined, HOY).periodo, HOY).cuotas;
  assert.deepEqual([cuota.moneda, cuota.tasa > 0], ['CRC', true]);
});
