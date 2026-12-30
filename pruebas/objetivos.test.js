import test from 'node:test';
import assert from 'node:assert/strict';
import { ahorroDe, ahorrosDe, aporteDesde, debitosPara, historialDe, terminadosDe, totalAhorrado } from '../docs/js/ahorros.js';
import { gastosDe, ingresosDe } from '../docs/js/analisis.js';
import { automaticos } from '../docs/js/automaticos.js';
import { avisoDe, fechasDeAviso } from '../docs/js/avisos.js';
import { siguePagandose } from '../docs/js/deudas.js';
import { resumenTexto } from '../docs/js/exportar.js';
import { resumen, saldoBanco } from '../docs/js/motor.js';
import { alVencer, comisionDe, objetivoDesde, objetivosVencidos, otroIgual, sacarAntes, terminarObjetivo } from '../docs/js/objetivos.js';
import { cuentaDesde } from '../docs/js/registro.js';
import { servidor } from './servidor-falso.js';

const HOY = '2026-12-20';
const MOMENTO = `${HOY}T09:00`;
const colones = { id: 'crc', nombre: 'BAC colones', clase: 'debito', moneda: 'CRC', saldoInicial: 50000000, fechaInicial: '2026-12-01T08:00' };
const dolares = { id: 'usd', nombre: 'BAC dólares', clase: 'debito', moneda: 'USD', saldoInicial: 20000, fechaInicial: '2026-12-01T08:00' };
const viaje = { id: 'ob', nombre: 'Viaje', clase: 'ahorro', moneda: 'USD', saldoInicial: 3000, fechaInicial: '2026-12-01T08:00', vence: '2027-03-15' };
const cuota = (extra) => ({ id: 'cu', nombre: 'Viaje', monto: 1000, moneda: 'USD', dia: 15, cadaMeses: 1, proximo: '2027-01-15', cuentaId: 'usd', destinoId: 'ob', ...extra });
const hacer = (extra) => ({
  cuentas: [colones, dolares, viaje], movimientos: [], planes: [], deudas: [], fijos: [cuota()], apartados: [], categorias: [], correos: [], config: { tasaRef: 500, feriados: [] }, ...extra,
});
let numero = 0;
const con = (estado, cambios) => ({
  ...estado, ...Object.fromEntries(Object.entries(cambios).map(([tabla, lista]) => [tabla,
    [...estado[tabla].filter(({ id }) => !lista.some((nuevo) => nuevo.id === id)), ...lista.map((objeto) => ({ id: `n${numero += 1}`, ...objeto }))].filter(({ borrado }) => !borrado)])),
});
const datos = (extra) => ({ nombre: ' Viaje ', moneda: 'USD', saldo: '30', monto: '10', cadaMeses: '1', cuentaId: 'usd', proximo: '2027-01-15', vence: '2027-03-15', ...extra });

test('un objetivo nuevo crea su cuenta y su cuota', () => {
  const { cuentas: [cuenta], fijos: [fijo] } = objetivoDesde(hacer(), datos(), MOMENTO);
  assert.deepEqual(cuenta, { ...viaje, id: cuenta.id, fechaInicial: MOMENTO });
  assert.deepEqual(fijo, cuota({ id: fijo.id, destinoId: cuenta.id }));
  assert.equal(objetivoDesde(hacer(), datos({ saldo: '' }), MOMENTO).cuentas[0].saldoInicial, 0);
  assert.equal(objetivoDesde(hacer(), datos({ cadaMeses: 'quincena' }), MOMENTO).fijos[0].quincenal, true);
  assert.throws(() => objetivoDesde(hacer(), datos({ vence: '' }), MOMENTO), /cuándo vence/);
  assert.throws(() => objetivoDesde(hacer(), datos({ vence: HOY }), MOMENTO), /después de hoy/);
  assert.throws(() => objetivoDesde(hacer(), datos({ proximo: '2027-03-15' }), MOMENTO), /antes de que venza/);
  assert.throws(() => objetivoDesde(hacer(), datos({ monto: '' }), MOMENTO));
});

test('la cuota se anota en su fecha y no sigue después de vencer', () => {
  const { cambios, estado } = automaticos(hacer(), '2027-06-30');
  assert.deepEqual(cambios.movimientos.map(({ fecha }) => fecha.slice(0, 10)), ['2027-01-15', '2027-02-15']);
  assert.equal(cambios.fijos[0].proximo, '2027-03-15');
  assert.equal(saldoBanco(viaje, estado.movimientos, '2027-06-30'), 5000);
  assert.equal(saldoBanco(dolares, estado.movimientos, '2027-06-30'), 18000);
  assert.deepEqual(automaticos(estado, '2027-06-30').cambios.movimientos, []);
  assert.equal(siguePagandose(estado.fijos[0], estado.cuentas), false);
  assert.equal(siguePagandose(cuota({ proximo: '2027-03-14' }), estado.cuentas), true);
  assert.equal(siguePagandose(cuota({ destinoId: undefined }), estado.cuentas), true);
});

test('si alargas la fecha, la cuota sigue', () => {
  const antes = automaticos(hacer(), '2027-03-10').estado;
  const largo = con(antes, { cuentas: [cuentaDesde({ nombre: 'Viaje', clase: 'ahorro', vence: '2027-05-15' }, viaje, '2027-03-10T09:00')] });
  assert.deepEqual(automaticos(largo, '2027-06-30').cambios.movimientos.map(({ fecha }) => fecha.slice(0, 10)), ['2027-03-15', '2027-04-15']);
  assert.throws(() => cuentaDesde({ nombre: 'Viaje', clase: 'ahorro', vence: '2027-03-10' }, viaje, '2027-03-10T09:00'), /después de hoy/);
  assert.equal(cuentaDesde({ nombre: 'Otro', clase: 'ahorro', vence: '2027-03-15' }, viaje, '2027-04-01T09:00').nombre, 'Otro', 'cambiar el nombre no exige otra fecha');
});

test('diez dólares desde colones usan el dólar y no rompen los saldos', () => {
  const estado = hacer({ fijos: [cuota({ cuentaId: 'crc' })] });
  const { movimientos: [m] } = automaticos(estado, '2027-01-15').cambios;
  assert.deepEqual([m.monto, m.moneda, m.montoDestino, m.monedaDestino, m.cuentaId, m.destinoId], [500000, 'CRC', 1000, 'USD', 'crc', 'ob']);
  assert.deepEqual([saldoBanco(colones, [m], '2027-01-15'), saldoBanco(viaje, [m], '2027-01-15')], [49500000, 4000]);
  const enColones = { ...viaje, id: 'casa', moneda: 'CRC', saldoInicial: 0 };
  const alReves = automaticos(hacer({ cuentas: [colones, dolares, enColones], fijos: [cuota({ destinoId: 'casa', monto: 500000, moneda: 'CRC' })] }), '2027-01-15').cambios.movimientos[0];
  assert.deepEqual([alReves.monto, alReves.moneda, alReves.montoDestino, alReves.monedaDestino], [1000, 'USD', 500000, 'CRC']);
  assert.deepEqual(automaticos({ ...estado, config: { feriados: [] } }, '2027-01-15').cambios.movimientos, [], 'sin precio del dólar espera');
});

test('la cuenta de donde sale o a donde vuelve empieza por la misma moneda, y nunca es el efectivo', () => {
  const estado = hacer({ cuentas: [{ ...colones, id: 'ef', efectivo: true }, colones, dolares, viaje, { id: 'visa', clase: 'credito' }] });
  assert.deepEqual(['USD', 'CRC'].map((moneda) => debitosPara(estado, moneda).map(({ id }) => id)), [['usd', 'crc'], ['crc', 'usd']]);
  const cerrada = { ...estado, cuentas: estado.cuentas.map((cuenta) => (cuenta.id === 'usd' ? { ...cuenta, terminado: '2026-12-24' } : cuenta)) };
  assert.deepEqual([debitosPara(cerrada, 'USD').map(({ id }) => id), terminadosDe(cerrada)], [['crc'], []]);
});

test('una cuota desde otra moneda pide antes el precio del dólar', () => {
  const pedir = (config, cuentaId = 'crc') => () => aporteDesde(hacer({ config }), { monto: '10', cuentaId, proximo: '2027-01-15', cadaMeses: '1' }, viaje, undefined, HOY);
  assert.throws(pedir({ feriados: [] }), /precio del dólar en Ajustes/);
  assert.doesNotThrow(pedir({ feriados: [], tasaRef: 500 }));
  assert.doesNotThrow(pedir({ feriados: [] }, 'usd'));
});

test('lo que viene no aparta cuotas de un objetivo vencido', () => {
  const comprometido = (hoy) => resumen(automaticos(hacer({ cuentas: [colones, dolares, { ...viaje, vence: '2027-01-31' }] }), hoy).estado, hoy);
  const suma = ({ comprometido: ya, quincenas }) => ya + quincenas.reduce((total, q) => total + q.comprometido, 0);
  assert.equal(suma(comprometido(HOY)), 500000);
  assert.equal(suma(comprometido('2027-01-16')), 0);
});

test('dice cuánto tendrás al vencer, sin inventar intereses', () => {
  assert.equal(alVencer(hacer(), viaje, HOY), 5000);
  assert.equal(alVencer(hacer({ fijos: [cuota({ quincenal: true, dia: 31, proximo: '2026-12-31' })] }), viaje, HOY), 8000);
  assert.equal(alVencer(hacer({ fijos: [] }), viaje, HOY), 3000);
});

test('al vencer avisa cuatro días y sigue en Inicio hasta que lo pases', () => {
  const estado = automaticos(hacer(), '2027-03-15').estado;
  const aviso = (dia) => avisoDe(estado, dia);
  assert.deepEqual([aviso('2027-03-15').titulo, aviso('2027-03-15').destino], ['Venció tu objetivo Viaje: pásalo a tu cuenta', 'ahorros']);
  assert.deepEqual(['2027-03-14', '2027-03-18', '2027-03-19'].map((dia) => Boolean(aviso(dia))), [false, true, false]);
  assert.ok(fechasDeAviso(estado, '2027-03-01').includes('2027-03-15'));
  assert.deepEqual(['2027-03-14', '2027-03-15', '2027-09-01'].map((dia) => objetivosVencidos(estado, dia).length), [0, 1, 1]);
});

test('terminar uno pasa la plata, anota lo que ganó y lo saca de la lista', () => {
  const hoy = '2027-03-16';
  const vencido = automaticos(hacer(), hoy).estado;
  const cambios = terminarObjetivo(vencido, viaje, { real: 5120, destinoId: 'usd' }, `${hoy}T10:00`);
  const estado = con(vencido, cambios);
  assert.deepEqual([saldoBanco(viaje, estado.movimientos, hoy), saldoBanco(dolares, estado.movimientos, hoy)], [0, 23120]);
  assert.deepEqual([gastosDe(estado, '2026-12-01', hoy), ingresosDe(estado, '2026-12-01', hoy)], [[], []]);
  assert.deepEqual([ahorrosDe(estado), estado.fijos, objetivosVencidos(estado, hoy)], [[], [], []]);
  assert.deepEqual(terminadosDe(estado).map(({ id, terminado }) => [id, terminado]), [['ob', hoy]]);
  assert.deepEqual(historialDe(estado, terminadosDe(estado)[0], hoy), { guardado: 5000, ganado: 120 });
  assert.equal(avisoDe(estado, hoy), null);
  assert.deepEqual(totalAhorrado(estado, hoy), { CRC: 0, USD: 0 });
  const menos = con(vencido, terminarObjetivo(vencido, viaje, { real: 4900, destinoId: 'usd' }, `${hoy}T10:00`));
  assert.deepEqual([saldoBanco(viaje, menos.movimientos, hoy), saldoBanco(dolares, menos.movimientos, hoy)], [0, 22900]);
  assert.throws(() => terminarObjetivo(vencido, viaje, { real: 5120 }, `${hoy}T10:00`), /a cuál cuenta/i);
  const vacio = hacer({ cuentas: [dolares, { ...viaje, saldoInicial: 0 }], fijos: [] });
  assert.deepEqual(terminarObjetivo(vacio, vacio.cuentas[1], { real: 0, destinoId: 'usd' }, MOMENTO).movimientos, []);
});

test('crear otro igual trae sus datos y no mezcla los saldos', () => {
  const hoy = '2027-03-16';
  const vencido = automaticos(hacer(), hoy).estado;
  const estado = con(vencido, terminarObjetivo(vencido, viaje, { real: 5120, destinoId: 'usd' }, `${hoy}T10:00`));
  const viejo = terminadosDe(estado)[0];
  assert.deepEqual(otroIgual(estado, viejo), { nombre: 'Viaje', moneda: 'USD', monto: 1000, cuentaId: 'usd', cadaMeses: '1' });
  const nuevo = objetivoDesde(estado, datos({ saldo: '', proximo: '2027-04-15', vence: '2027-08-15' }), `${hoy}T10:01`);
  const despues = automaticos(con(estado, nuevo), '2027-05-01').estado;
  assert.deepEqual([saldoBanco(viejo, despues.movimientos, '2027-05-01'), saldoBanco(nuevo.cuentas[0], despues.movimientos, '2027-05-01')], [0, 1000]);
  const quincenal = automaticos(hacer({ fijos: [cuota({ quincenal: true, dia: 31, proximo: '2026-12-31', cuentaId: 'crc' })] }), '2027-02-01').estado;
  assert.deepEqual(otroIgual(quincenal, viaje), { nombre: 'Viaje', moneda: 'USD', monto: 1000, cuentaId: 'crc', cadaMeses: 'quincena' });
  const extra = { id: 'extra', tipo: 'traslado', monto: 9000, moneda: 'USD', cuentaId: 'usd', destinoId: 'ob', fecha: '2027-02-01T10:00', estado: 'ok' };
  assert.equal(otroIgual({ ...quincenal, movimientos: [...quincenal.movimientos, extra] }, viaje).monto, 1000);
  assert.deepEqual(otroIgual(hacer(), viaje), { nombre: 'Viaje', moneda: 'USD', monto: undefined, cuentaId: undefined, cadaMeses: '1' });
});

test('la comisión por sacar antes es la del BAC', () => {
  assert.deepEqual([[10000000, 'CRC'], [30000000, 'CRC'], [1000, 'USD'], [500000, 'USD']].map(([monto, moneda]) => comisionDe(monto, moneda)), [300000, 450000, 600, 2000]);
});

test('sacar una parte cobra la comisión y el objetivo sigue', () => {
  const cambios = sacarAntes(hacer(), viaje, { monto: 2000, comision: 600, destinoId: 'usd' }, MOMENTO);
  const estado = con(hacer(), cambios);
  assert.deepEqual([saldoBanco(viaje, estado.movimientos, HOY), saldoBanco(dolares, estado.movimientos, HOY)], [1000, 21400]);
  assert.deepEqual(gastosDe(estado, '2026-12-01', HOY).map(({ monto, m }) => [monto, m.categoriaId, m.subtipoId, m.descripcion]), [[300000, 'finanzas', 'comisiones', 'Comisión de Viaje']]);
  assert.deepEqual([ahorrosDe(estado).length, estado.fijos.length], [1, 1]);
  assert.equal(sacarAntes(hacer(), viaje, { monto: 2000, comision: 0, destinoId: 'usd' }, MOMENTO).movimientos.length, 1);
});

test('sacar todo lo termina y quita su cuota', () => {
  const estado = con(hacer(), sacarAntes(hacer(), viaje, { monto: 3000, comision: 600, destinoId: 'usd' }, MOMENTO));
  assert.deepEqual([saldoBanco(viaje, estado.movimientos, HOY), saldoBanco(dolares, estado.movimientos, HOY)], [0, 22400]);
  assert.deepEqual([ahorrosDe(estado), estado.fijos, terminadosDe(estado)[0].terminado], [[], [], HOY]);
});

test('no deja sacar más de lo que hay ni una comisión más grande que el retiro', () => {
  const sacar = (extra) => () => sacarAntes(hacer(), viaje, { monto: 2000, comision: 600, destinoId: 'usd', ...extra }, MOMENTO);
  assert.throws(sacar({ monto: 3001 }), /Tienes \$30,00/);
  assert.throws(sacar({ monto: 0 }), /cuánto vas a sacar/);
  assert.throws(sacar({ comision: 2000 }), /comisión/);
  assert.throws(sacar({ destinoId: undefined }), /a cuál cuenta/i);
});

test('la hoja acepta un objetivo de punta a punta', () => {
  const s = servidor();
  const sello = (cambios) => Object.fromEntries(Object.entries(cambios).map(([tabla, lista]) => [tabla, lista.map((objeto) => ({ id: `s${numero += 1}`, ...objeto, actualizado: '2026-12-20T00:00:00.000Z' }))]));
  const vencido = automaticos(hacer(), '2027-03-16').estado;
  for (const cambios of [
    objetivoDesde(hacer(), datos(), MOMENTO), automaticos(hacer({ fijos: [cuota({ cuentaId: 'crc' })] }), '2027-02-01').cambios,
    terminarObjetivo(vencido, viaje, { real: 5120, destinoId: 'usd' }, '2027-03-16T10:00'), sacarAntes(hacer(), viaje, { monto: 2000, comision: 600, destinoId: 'usd' }, MOMENTO),
    { cuentas: [cuentaDesde({ nombre: 'Efectivo', clase: 'efectivo', moneda: 'CRC', saldo: '12.000' }, undefined, MOMENTO), cuentaDesde({ nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD', saldo: '1', tasa: '4,5' }, undefined, MOMENTO)] },
    { movimientos: [{ fecha: MOMENTO, tipo: 'traslado', monto: 1, moneda: 'USD', estado: 'ok', directo: true }] },
  ]) assert.deepEqual(s.pedir({ cambios: sello(cambios) }).error, undefined);
});

test('el resumen para tu IA dice cuándo vence y no lista cuotas vencidas', () => {
  const texto = resumenTexto(hacer(), HOY);
  assert.match(texto, /- Viaje: \$30,00 \(₡[\d.,]+\), vence el 2027-03-15/);
  assert.match(texto, /- Traspaso a Viaje: \$10,00 \(₡[\d.,]+\) el 2027-01-15, cada mes/);
  assert.doesNotMatch(resumenTexto(automaticos(hacer(), '2027-04-01').estado, '2027-04-01'), /Traspaso a Viaje/);
});

test('el interés de un ahorro se estima, y adelanta la fecha de la meta', () => {
  const mm = { id: 'mm', nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD', saldoInicial: 100000, fechaInicial: '2026-12-01T08:00', tasaAnual: 6 };
  const fijos = [cuota({ destinoId: 'mm', monto: 10000 })];
  const ver = (extra, estado) => ahorroDe(hacer({ cuentas: [dolares, mm], fijos, ...estado }), { ...mm, ...extra }, HOY);
  assert.equal(ver().alMes, 500);
  assert.equal('alMes' in ver({ tasaAnual: undefined }), false);
  const meta = { monto: 190500 };
  assert.deepEqual([ver({ meta, tasaAnual: undefined }).llega, ver({ meta }).llega], ['2027-10-15', '2027-09-15']);
  const meta2 = { monto: 200000 };
  const cada = (extra) => ver({ meta: meta2 }, { fijos: [cuota({ destinoId: 'mm', monto: 5000, ...extra })] }).llega;
  assert.equal(cada({ quincenal: true, dia: 31, proximo: '2026-12-31' }), '2027-09-30');
  assert.equal(cada({ cadaMeses: 3 }), '2030-07-15');
  const ganancias = [{ id: 'a', tipo: 'ajuste_mas', monto: 700 }, { id: 'b', tipo: 'ajuste_menos', monto: 200 }].map((m) => ({ ...m, moneda: 'USD', cuentaId: 'mm', fecha: '2026-12-10T10:00', estado: 'ok' }));
  assert.deepEqual(historialDe(hacer({ movimientos: ganancias }), mm, HOY), { guardado: 100000, ganado: 500 });
});

test('un ahorro guarda su interés anual, y el efectivo es una cuenta aparte de los correos', () => {
  const nuevo = (tasa) => cuentaDesde({ nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD', saldo: '1', tasa }, undefined, MOMENTO);
  assert.equal(nuevo('4,5').tasaAnual, 4.5);
  assert.equal('tasaAnual' in nuevo(''), false);
  assert.throws(() => nuevo('-1'), /tasa/);
  assert.equal('tasaAnual' in cuentaDesde({ nombre: 'Multimoney', clase: 'ahorro', tasa: '' }, nuevo('4'), MOMENTO), false);
  assert.throws(() => nuevo('101'), /0 a 100/);
  assert.throws(() => nuevo('x'), /0 a 100/);
  assert.deepEqual(cuentaDesde({ nombre: 'Efectivo', clase: 'efectivo', moneda: 'CRC', saldo: '12.000', ultimos4: '1234' }, undefined, MOMENTO),
    { nombre: 'Efectivo', clase: 'debito', efectivo: true, moneda: 'CRC', saldoInicial: 1200000, fechaInicial: MOMENTO });
});

test('retirar efectivo no cambia el disponible ni es un gasto', () => {
  const efectivo = { ...colones, id: 'ef', nombre: 'Efectivo', efectivo: true, saldoInicial: 0 };
  const retiro = { id: 'r', tipo: 'traslado', monto: 2000000, moneda: 'CRC', cuentaId: 'crc', destinoId: 'ef', fecha: MOMENTO, estado: 'ok' };
  const antes = hacer({ cuentas: [colones, efectivo], fijos: [] });
  const despues = { ...antes, movimientos: [retiro] };
  assert.equal(resumen(despues, HOY).disponible, resumen(antes, HOY).disponible);
  assert.equal(saldoBanco(efectivo, [retiro], HOY), 2000000);
  assert.deepEqual(gastosDe(despues, '2026-12-01', HOY), []);
});
