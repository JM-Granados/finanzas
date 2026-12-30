import test from 'node:test';
import assert from 'node:assert/strict';
import { actualizarSaldo, ahorroDe, aporteDesde, totalAhorrado } from '../docs/js/ahorros.js';
import { gastosDe, ingresosDe } from '../docs/js/analisis.js';
import { automaticos } from '../docs/js/automaticos.js';
import { avisoDe } from '../docs/js/avisos.js';
import { avanzar, fijosPendientes, saltar } from '../docs/js/deudas.js';
import { resumenTexto } from '../docs/js/exportar.js';
import { resumen, saldoBanco } from '../docs/js/motor.js';
import { borrarMovimiento, cuentaDesde, fijoDesde, movimientoDesde, pagarFijo } from '../docs/js/registro.js';
import { clasificar, guardarRegla, pendientes, sePuedeDividir, tipoDeRegla } from '../docs/js/revision.js';
import { servidor } from './servidor-falso.js';

const HOY = '2026-12-20';
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 50000000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, deudaInicial: [], fechaInicial: '2026-12-01T08:00' };
const multi = { id: 'multi', nombre: 'Multimoney', clase: 'ahorro', moneda: 'CRC', saldoInicial: 10000000, fechaInicial: '2026-12-10T08:00' };
const aporte = (extra) => ({
  id: 'ap', nombre: 'Multimoney', monto: 2000000, moneda: 'CRC', dia: 31, cadaMeses: 1, quincenal: true, proximo: '2026-12-31', cuentaId: 'bac', destinoId: 'multi', ...extra,
});
const hacer = (extra) => ({
  cuentas: [bac, visa, multi], movimientos: [], planes: [], deudas: [], fijos: [], apartados: [], categorias: [], correos: [], config: { tasaRef: 500, feriados: [] }, ...extra,
});
const traslado = (extra) => ({ id: 't', tipo: 'traslado', monto: 3000000, moneda: 'CRC', cuentaId: 'bac', destinoId: 'multi', fecha: '2026-12-15T10:00', estado: 'ok', origen: 'manual', ...extra });
const con = (estado, cambios) => ({
  ...estado, ...Object.fromEntries(Object.entries(cambios).map(([tabla, lista]) => [tabla,
    [...estado[tabla].filter(({ id }) => !lista.some((nuevo) => nuevo.id === id)), ...lista].filter(({ borrado }) => !borrado)])),
});

test('la plata ahorrada no cuenta en el banco ni en el disponible', () => {
  const sin = resumen(hacer({ cuentas: [bac, visa] }), HOY);
  const r = resumen(hacer(), HOY);
  assert.deepEqual([r.banco, r.disponible], [sin.banco, sin.disponible]);
});

test('ahorrar baja el disponible, sacar lo sube, y ninguno es gasto ni ingreso', () => {
  for (const [m, cambio] of [[traslado(), -3000000], [traslado({ cuentaId: 'multi', destinoId: 'bac' }), 3000000]]) {
    const estado = hacer({ movimientos: [m] });
    assert.equal(resumen(estado, HOY).disponible, 50000000 + cambio);
    assert.equal(saldoBanco(multi, estado.movimientos, HOY), 10000000 - cambio);
    assert.deepEqual([gastosDe(estado, '2026-12-01', HOY), ingresosDe(estado, '2026-12-01', HOY)], [[], []]);
  }
});

test('la cuenta de ahorro guarda la meta, y editarla no toca el saldo', () => {
  const datos = { nombre: ' Viaje ', clase: 'ahorro', moneda: 'CRC', saldo: '100.000', meta: '500.000', metaFecha: '2027-12-15' };
  const nueva = cuentaDesde(datos, undefined, '2026-12-20T09:00');
  assert.deepEqual(nueva, { nombre: 'Viaje', clase: 'ahorro', fechaInicial: '2026-12-20T09:00', moneda: 'CRC', saldoInicial: 10000000, meta: { monto: 50000000, fecha: '2027-12-15' } });
  const editada = cuentaDesde({ nombre: 'Playa', clase: 'ahorro', meta: '', metaFecha: '' }, { ...nueva, id: 'x', ultimos4: ['4444'] }, '2027-01-01T09:00');
  assert.deepEqual(editada, { id: 'x', nombre: 'Playa', clase: 'ahorro', fechaInicial: '2026-12-20T09:00', moneda: 'CRC', saldoInicial: 10000000, ultimos4: ['4444'] });
});

test('cada quincena va del 15 al fin de mes y de vuelta', () => {
  const pasos = (proximo, veces) => avanzar(aporte({ proximo }), veces).proximo;
  assert.deepEqual([1, 2, 3, 4, 5].map((veces) => pasos('2026-12-31', veces)), ['2027-01-15', '2027-01-31', '2027-02-15', '2027-02-28', '2027-03-15']);
  assert.deepEqual([1, 2, 3].map((veces) => pasos('2027-01-15', veces)), ['2027-01-31', '2027-02-15', '2027-02-28']);
  assert.deepEqual([-1, -2, -3].map((veces) => pasos('2027-01-15', veces)), ['2026-12-31', '2026-12-15', '2026-11-30']);
  assert.equal(pasos('2026-12-30', 1), '2027-01-15');
  assert.equal(pasos('2026-12-14', 1), '2026-12-31');
});

test('el aporte se aparta antes y anotarlo no baja el disponible otra vez', () => {
  const estado = hacer({ fijos: [aporte()] });
  assert.equal(resumen(estado, HOY).quincenas[0].comprometido, 2000000);
  const { cambios, estado: despues } = automaticos(estado, '2026-12-31');
  assert.deepEqual(cambios, {
    fijos: [aporte({ proximo: '2027-01-15' })],
    movimientos: [{
      id: 'fijo-ap-2026-12-31', tipo: 'traslado', fecha: '2026-12-31T23:59', monto: 2000000, moneda: 'CRC', cuentaId: 'bac', destinoId: 'multi', fijoId: 'ap', estado: 'ok', origen: 'manual',
    }],
  });
  assert.equal(resumen(despues, '2026-12-31').disponible, resumen(estado, '2026-12-31').disponible);
  assert.equal(saldoBanco(multi, despues.movimientos, '2026-12-31'), 12000000);
});

test('abrir la app dos veces no duplica el aporte y antes de su día no hace nada', () => {
  const estado = hacer({ fijos: [aporte()] });
  assert.deepEqual(automaticos(estado, '2026-12-30').cambios, { fijos: [], movimientos: [] });
  const una = automaticos(estado, '2026-12-31').estado;
  assert.deepEqual(automaticos(una, '2026-12-31').cambios, { fijos: [], movimientos: [] });
  const otroAparato = automaticos(con(una, { fijos: [aporte()] }), '2026-12-31');
  assert.deepEqual(otroAparato.cambios, { fijos: [aporte({ proximo: '2027-01-15' })], movimientos: [] });
});

test('tres quincenas sin abrir la app crean tres aportes', () => {
  const { cambios } = automaticos(hacer({ fijos: [aporte()] }), '2027-02-10');
  assert.deepEqual(cambios.movimientos.map(({ id }) => id), ['fijo-ap-2026-12-31', 'fijo-ap-2027-01-15', 'fijo-ap-2027-01-31']);
  assert.deepEqual(cambios.fijos.map(({ proximo }) => proximo), ['2027-02-15']);
});

test('borrar un aporte anotado solo no lo vuelve a crear', () => {
  const estado = automaticos(hacer({ fijos: [aporte()] }), '2026-12-31').estado;
  const borrado = borrarMovimiento(estado, 'fijo-ap-2026-12-31');
  assert.equal(borrado.fijos, undefined);
  const despues = automaticos(con(estado, borrado), '2027-01-01');
  assert.deepEqual([despues.cambios.movimientos, despues.estado.movimientos], [[], []]);
});

test('sin la cuenta de origen o la de ahorro, el aporte espera', () => {
  for (const cuentas of [[bac], [multi]]) assert.deepEqual(automaticos(hacer({ cuentas, fijos: [aporte()] }), '2027-02-10').cambios.movimientos, []);
});

const HOY_COBRO = '2027-01-08';
const spotify = (extra) => ({ id: 'sp', nombre: 'Spotify', monto: 350000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05', ...extra });
const cobro = (extra) => ({
  id: 'c2', tipo: 'gasto', monto: 350000, moneda: 'CRC', cuentaId: 'visa', comercio: 'SPOTIFY', fecha: '2027-01-05T03:00', estado: 'por_revisar', origen: 'bac', ...extra,
});
const anterior = (extra) => cobro({ id: 'c1', fecha: '2026-12-05T03:00', estado: 'ok', fijoId: 'sp', categoriaId: 'entretenimiento', subtipoId: 'suscripciones', ...extra });
const cobrar = (movimientos, fijos = [spotify()], hoy = HOY_COBRO) => automaticos(hacer({ movimientos, fijos }), hoy);

test('el primer cobro se confirma y los siguientes se enlazan solos, ya clasificados', () => {
  const primero = hacer({ movimientos: [cobro()], fijos: [spotify()] });
  assert.deepEqual(automaticos(primero, HOY_COBRO).cambios.movimientos, []);
  assert.equal(fijosPendientes(primero.fijos, primero.movimientos, HOY_COBRO)[0].posible.id, 'c2');
  const { cambios, estado } = cobrar([anterior(), cobro()]);
  const [m] = cambios.movimientos;
  assert.deepEqual([m.id, m.fijoId, m.estado, m.categoriaId, m.subtipoId, m.comercio], ['c2', 'sp', 'ok', 'entretenimiento', 'suscripciones', 'SPOTIFY']);
  assert.equal(cambios.fijos[0].proximo, '2027-02-05');
  assert.deepEqual(fijosPendientes(estado.fijos, estado.movimientos, HOY_COBRO), []);
  assert.deepEqual(automaticos(estado, HOY_COBRO).cambios.movimientos, []);
});

test('un cobro ya clasificado conserva su categoría', () => {
  const [m] = cobrar([anterior(), cobro({ estado: 'ok', categoriaId: 'casa' })]).cambios.movimientos;
  assert.deepEqual([m.categoriaId, m.subtipoId, m.fijoId], ['casa', undefined, 'sp']);
});

test('solo se enlaza si coinciden comercio, monto, moneda y fecha', () => {
  for (const otro of [{ monto: 390000 }, { comercio: 'OTRO' }, { moneda: 'USD' }, { fecha: '2026-12-28T10:00' }, { estado: 'ignorado' }, { cuentaId: undefined }, { cuentaId: undefined, ultimos4: '9999' }, { fijoId: 'x' }]) {
    assert.deepEqual(cobrar([anterior(), cobro(otro)]).cambios.movimientos, [], JSON.stringify(otro));
  }
});

test('otra compra en Apple de distinto monto no se toma como iCloud sin preguntar', () => {
  const icloud = spotify({ id: 'ic', nombre: 'iCloud', monto: 180000, proximo: '2027-01-07' });
  const apple = (extra) => cobro({ comercio: 'APPLE.COM/BILL', ...extra });
  const previo = apple({ id: 'c1', fecha: '2026-12-07T03:00', monto: 180000, estado: 'ok', fijoId: 'ic', categoriaId: 'entretenimiento' });
  const juego = apple({ id: 'juego', monto: 500000, fecha: '2027-01-06T10:00' });
  const ver = (movimientos, hoy) => {
    const { cambios, estado } = cobrar([previo, ...movimientos], [icloud], hoy);
    return [cambios.movimientos.map(({ id }) => id), fijosPendientes(estado.fijos, estado.movimientos, hoy).map(({ posible }) => posible?.id)];
  };
  assert.deepEqual(ver([juego], '2027-01-06'), [[], []]);
  assert.deepEqual(ver([juego], '2027-01-07'), [[], ['juego']]);
  assert.deepEqual(ver([juego, apple({ id: 'bueno', monto: 180000, fecha: '2027-01-07T03:00' })], '2027-01-07'), [['bueno'], []]);
});

test('si el precio cambió pregunta, y al confirmarlo queda el monto nuevo', () => {
  const caro = cobro({ monto: 390000 });
  const estado = hacer({ movimientos: [anterior(), caro], fijos: [spotify()] });
  const [{ fijo, posible }] = fijosPendientes(estado.fijos, estado.movimientos, HOY_COBRO);
  assert.equal(posible, caro);
  const { fijos } = pagarFijo(estado, { ...fijo, monto: posible.monto }, posible);
  assert.deepEqual([fijos[0].monto, fijos[0].proximo], [390000, '2027-02-05']);
});

test('si ya lo anotaste a mano, primero pregunta si es el mismo', () => {
  const aMano = cobro({ id: 'mano', origen: 'manual', comercio: undefined, estado: 'ok', categoriaId: 'casa', fecha: '2027-01-05T12:00' });
  assert.deepEqual(cobrar([anterior(), aMano, cobro()]).cambios.movimientos, []);
});

test('dos meses sin abrir la app enlazan cada cobro con su mes', () => {
  const { cambios } = cobrar([anterior(), cobro(), cobro({ id: 'c3', fecha: '2027-02-05T03:00' })], undefined, '2027-02-20');
  assert.deepEqual(cambios.movimientos.map(({ id }) => id), ['c2', 'c3']);
  assert.equal(cambios.fijos[0].proximo, '2027-03-05');
});

test('lo que se cobra solo no se recuerda; pregunta si pasan tres días sin el cobro', () => {
  const preguntas = (fijo, hoy) => fijosPendientes([fijo], [], hoy).length;
  assert.deepEqual(['2027-01-05', '2027-01-07', '2027-01-08'].map((hoy) => preguntas(spotify({ automatico: true }), hoy)), [0, 0, 1]);
  assert.equal(preguntas(aporte(), '2027-02-10'), 0);
  assert.equal(avisoDe(hacer({ fijos: [spotify()] }), '2027-01-05').titulo, 'Spotify vence hoy');
  assert.equal(avisoDe(hacer({ fijos: [spotify({ automatico: true }), aporte({ proximo: '2027-01-05' })] }), '2027-01-05'), null);
});

test('el formulario de un pago fijo guarda cada quincena y si se cobra solo', () => {
  const datos = { nombre: 'Spotify', monto: '3.500', moneda: 'CRC', proximo: '2027-01-15', cadaMeses: 'quincena', automatico: 'on' };
  const { id, ...fijo } = fijoDesde(datos);
  assert.deepEqual(fijo, { nombre: 'Spotify', monto: 350000, moneda: 'CRC', dia: 15, cadaMeses: 1, quincenal: true, automatico: true, proximo: '2027-01-15' });
  assert.deepEqual(fijoDesde({ ...datos, cadaMeses: '3', automatico: undefined }, { id, ...fijo }), { id, nombre: 'Spotify', monto: 350000, moneda: 'CRC', dia: 15, cadaMeses: 3, proximo: '2027-01-15' });
});

test('el formulario del aporte', () => {
  const datos = (extra) => ({ monto: '20.000', cuentaId: 'bac', proximo: '2026-12-31', cadaMeses: 'quincena', ...extra });
  assert.deepEqual(aporteDesde(hacer(), datos(), multi, aporte({ monto: 1 }), HOY), aporte());
  assert.throws(() => aporteDesde(hacer(), datos({ cuentaId: undefined }), multi, undefined, HOY), /de cuál cuenta sale/i);
  assert.throws(() => aporteDesde(hacer(), datos({ proximo: '2026-12-19' }), multi, undefined, HOY), /hoy en adelante/);
  assert.equal(saltar(aporte()).fijo.proximo, '2027-01-15');
});

test('actualizar el saldo anota solo la diferencia, y no es ingreso', () => {
  const nuevo = (real) => actualizarSaldo(hacer({ movimientos: [traslado()] }), multi, real, '2026-12-20T09:00');
  const { movimientos: [m] } = nuevo(13500000);
  assert.deepEqual(m, { tipo: 'ajuste_mas', monto: 500000, moneda: 'CRC', cuentaId: 'multi', fecha: '2026-12-20T09:00', estado: 'ok', origen: 'manual', descripcion: 'Rendimientos' });
  assert.deepEqual(ingresosDe(hacer({ movimientos: [m] }), '2026-12-01', HOY), []);
  assert.deepEqual([nuevo(12000000).movimientos[0].tipo, nuevo(12000000).movimientos[0].monto], ['ajuste_menos', 1000000]);
  assert.deepEqual(nuevo(13000000), { movimientos: [] });
});

test('la meta: cuánto falta y cuándo llegas con tu aporte', () => {
  const ver = (meta, extra = {}) => ahorroDe(hacer({ fijos: [aporte()], ...extra }), { ...multi, meta }, HOY);
  assert.deepEqual(ver({ monto: 15000000 }), { saldo: 10000000, aporte: aporte(), parte: 10000000 / 15000000, falta: 5000000, llega: '2027-01-31' });
  assert.deepEqual(ver({ monto: 15000000 }, { fijos: [] }), { saldo: 10000000, aporte: undefined, parte: 10000000 / 15000000, falta: 5000000 });
  assert.deepEqual(ver({ monto: 9000000 }), { saldo: 10000000, aporte: aporte(), parte: 10 / 9, falta: 0 });
  assert.deepEqual(ver(undefined), { saldo: 10000000, aporte: aporte() });
  assert.equal(ver({ monto: 900000000000 }).llega, undefined);
});

const sinpe = (extra) => ({
  id: 'sinpe-1', fecha: '2026-12-18T14:10', tipo: 'gasto', monto: 800000, moneda: 'CRC', cuentaId: 'bac', concepto: 'multi', origen: 'bac', estado: 'por_revisar', ...extra,
});

test('un SINPE a tu ahorro es un traslado y “Siempre igual” lo aprende', () => {
  const estado = hacer({ movimientos: [sinpe()] });
  const { movimientos: [m], config } = clasificar(estado, sinpe(), { tipo: 'ahorro', ahorroId: 'multi', categoriaId: 'casa', siempre: true }, HOY);
  assert.deepEqual([m.id, m.tipo, m.cuentaId, m.destinoId, m.estado, m.categoriaId, m.concepto], ['sinpe-1', 'traslado', 'bac', 'multi', 'ok', undefined, 'multi']);
  assert.deepEqual(config[0].palabras, { multi: { accion: 'ahorro', destinoId: 'multi' } });
  assert.equal(tipoDeRegla(config[0].palabras.multi), 'ahorro');
  assert.throws(() => clasificar(estado, sinpe(), { tipo: 'ahorro' }, HOY), /Elige la cuenta/);
  assert.throws(() => guardarRegla(estado, 'palabras', 'multi', { tipo: 'ahorro' }), /Elige la cuenta/);
});

test('un SINPE que viene de tu ahorro sale de esa cuenta', () => {
  const llega = sinpe({ tipo: 'ingreso' });
  const { movimientos: [m], config } = clasificar(hacer({ movimientos: [llega] }), llega, { tipo: 'ahorro', ahorroId: 'multi', siempre: true }, HOY);
  assert.deepEqual([m.tipo, m.cuentaId, m.destinoId, config], ['traslado', 'multi', 'bac', undefined]);
  assert.equal(resumen(hacer({ movimientos: [m] }), HOY).banco, 50800000);
});

test('lo que ya anotaste hacia o desde el ahorro se reconoce en el correo', () => {
  const aMano = (extra) => traslado({ monto: 800000, fecha: '2026-12-18T09:00', ...extra });
  const saco = aMano({ cuentaId: 'multi', destinoId: 'bac' });
  const pregunta = (m, otro) => pendientes(hacer({ movimientos: [m, otro] }))[0].pregunta;
  assert.equal(pregunta(sinpe(), aMano()), 'repetido');
  assert.equal(pregunta(sinpe({ tipo: 'ingreso' }), saco), 'repetido');
  assert.equal(pregunta(sinpe(), saco), 'clasificar');
  assert.equal(pregunta(sinpe({ tipo: 'ingreso' }), aMano()), 'clasificar');
});

test('con un ahorro en dólares pide cuánto entró, y lo que entra al ahorro se puede dividir', () => {
  const dolares = { ...multi, id: 'usd', moneda: 'USD', saldoInicial: 0 };
  const estado = hacer({ cuentas: [bac, dolares] });
  const datos = { tipo: 'traslado', monto: 5000000, moneda: 'CRC', cuentaId: 'bac', destinoId: 'usd', fecha: '2026-12-18T10:00' };
  assert.throws(() => movimientoDesde(estado, datos, HOY), /USD/);
  const { movimientos } = movimientoDesde(estado, { ...datos, montoCuenta: 10000 }, HOY);
  assert.equal(saldoBanco(dolares, movimientos, HOY), 10000);
  assert.throws(() => movimientoDesde(estado, { ...datos, tipo: 'gasto', cuentaId: 'usd' }, HOY), /USD/);
  assert.equal(sePuedeDividir(hacer(), { tipo: 'ingreso', cuentaId: 'multi' }), true);
});

test('la hoja acepta el ahorro, el aporte y la regla', () => {
  const estado = hacer({ fijos: [aporte()], movimientos: [sinpe()] });
  const sello = '2026-12-20T00:00:00.000Z';
  const s = servidor();
  const cuenta = cuentaDesde({ nombre: 'Multimoney', clase: 'ahorro', moneda: 'CRC', saldo: '1', meta: '2', metaFecha: '2027-12-15' }, undefined, '2026-12-20T09:00');
  const lotes = [
    { cuentas: [{ ...cuenta, id: 'multi' }], fijos: [aporteDesde(hacer(), { monto: '1', cuentaId: 'bac', proximo: HOY, cadaMeses: 'quincena' }, multi, undefined, HOY), { ...spotify({ automatico: true }) }] },
    automaticos(estado, '2027-02-10').cambios,
    clasificar(estado, sinpe(), { tipo: 'ahorro', ahorroId: 'multi', siempre: true }, HOY),
    { movimientos: actualizarSaldo(estado, multi, 1, '2026-12-20T09:00').movimientos.map((m) => ({ ...m, id: 'aj' })) },
  ];
  for (const cambios of lotes) {
    const conSello = Object.fromEntries(Object.entries(cambios).map(([tabla, lista]) => [tabla, lista.map((objeto) => ({ ...objeto, actualizado: sello }))]));
    assert.equal(s.pedir({ cambios: conSello }).ok, true, JSON.stringify(s.pedir({ cambios: conSello })));
  }
});

test('el resumen para tu IA dice los ahorros aparte', () => {
  const texto = resumenTexto(hacer({ cuentas: [bac, { ...multi, meta: { monto: 15000000 } }], fijos: [aporte(), spotify()] }), HOY);
  assert.match(texto, /Ahorros\n- Multimoney: ₡100\.000,00 de una meta de ₡150\.000,00/);
  assert.match(texto, /Pagos fijos\n- Traspaso a Multimoney: ₡20\.000,00 el 2026-12-31, cada quincena\n- Spotify: ₡3\.500,00 el 2027-01-05, cada mes, sin categoría/);
  assert.match(texto, /En el banco: ₡500\.000,00/);
});

test('el total ahorrado suma las cuentas y lo apartado para ahorro, cada moneda aparte', () => {
  const apartado = (estado, extra) => ({ id: estado, monto: 700000, moneda: 'CRC', estado, ...extra });
  const estado = hacer({
    cuentas: [bac, multi, { ...multi, id: 'usd', moneda: 'USD', saldoInicial: 5000 }], config: { feriados: [] },
    apartados: [apartado('ahorro'), apartado('activo'), apartado('liberado')],
  });
  assert.deepEqual(totalAhorrado(estado, HOY), { CRC: 10700000, USD: 5000 });
});
