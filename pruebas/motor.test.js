import test from 'node:test';
import assert from 'node:assert/strict';
import { abiertas, asignacionInicial, resumen, saldoBanco } from '../docs/js/motor.js';
import { loQueDebes, resumenTarjeta, SIN_PROCESAR } from '../docs/js/tarjeta.js';

const FERIADOS = ['01-01', '12-01', '12-25'];
const debito = (saldoInicial, extra = {}) => ({
  id: 'bac', clase: 'debito', moneda: 'CRC', saldoInicial, fechaInicial: '2026-11-01', ...extra,
});
const visa = { id: 'visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-11-01' };
const estado = (saldo, movimientos = [], extra = {}) => ({
  cuentas: [debito(saldo), visa], movimientos, planes: [], apartados: [],
  config: { quincena: { monto: 40000, moneda: 'CRC', cuentaId: 'bac' }, feriados: FERIADOS, tasaRef: 500 }, ...extra,
});
const mov = (tipo, monto, fecha, extra = {}) => ({
  id: `${tipo}${fecha}`, tipo, monto, moneda: 'CRC', cuentaId: 'bac', fecha, estado: 'ok', ...extra,
});
const compra = (monto, fecha, asignacion, extra = {}) => mov('gasto', monto, fecha, { cuentaId: 'visa', asignacion, ...extra });
const quincena = (fecha, extra = {}) => mov('ingreso', 40000, fecha, { quincena: fecha.slice(0, 10), ...extra });
const tres = ['2026-11-30', '2026-12-15', '2026-12-31'];
const enTres = tres.map((fecha) => ({ fecha, monto: 40000 }));

test('una compra a crédito baja el disponible, pero no el banco', () => {
  const r = resumen(estado(30000000, [compra(1500000, '2026-11-29T10:00', [{ fecha: '2026-11-29', monto: 1500000 }])]), '2026-11-29');
  assert.equal(r.banco, 30000000);
  assert.equal(r.comprometido, 1500000);
  assert.equal(r.disponible, 28500000);
});

test('una compra sin asignar se resta de una vez', () => {
  assert.equal(resumen(estado(30000000, [compra(1500000, '2026-11-29T10:00')]), '2026-11-29').disponible, 28500000);
});

test('pagar la tarjeta baja el banco y no toca el disponible', () => {
  const r = resumen(estado(30000000, [
    compra(1500000, '2026-11-29T10:00'),
    mov('traslado', 1500000, '2026-11-29T11:00', { destinoId: 'visa' }),
  ]), '2026-11-29');
  assert.deepEqual([r.banco, r.comprometido, r.disponible], [28500000, 0, 28500000]);
});

test('ejemplo del diseño: una compra grande repartida en tres quincenas', () => {
  const asignacion = asignacionInicial({ monto: 120000, disponible: 40000, hoy: '2026-11-29', vence: '2027-01-11', pagos: tres });
  assert.deepEqual(asignacion, enTres);
  const r = resumen(estado(40000, [compra(120000, '2026-11-29T10:00', asignacion)]), '2026-11-29');
  assert.equal(r.disponible, 40000);
  assert.equal(r.margen, 40000);
  assert.deepEqual(r.quincenas.slice(0, 3),
    tres.map((fecha) => ({ fecha, entra: 40000, comprometido: 40000, queda: 40000 })));
});

test('dejarlo para después sube el disponible, pero no el margen', () => {
  const asignacion = [{ fecha: '2026-12-15', monto: 60000 }, { fecha: '2026-12-31', monto: 60000 }];
  const r = resumen(estado(40000, [compra(120000, '2026-11-29T10:00', asignacion), quincena('2026-11-30T08:00')]), '2026-11-30');
  assert.equal(r.disponible, 80000);
  assert.equal(r.margen, 40000);
});

test('la asignación cabe completa hoy, o se reparte solo antes del vencimiento', () => {
  const datos = { monto: 100, hoy: '2026-12-15', vence: '2027-01-11', pagos: [...tres, '2027-01-15'] };
  assert.deepEqual(asignacionInicial({ ...datos, disponible: 100 }), [{ fecha: '2026-12-15', monto: 100 }]);
  assert.deepEqual(asignacionInicial({ ...datos, disponible: 99 }), [{ fecha: '2026-12-31', monto: 100 }]);
});

test('si no cabe ni queda quincena antes de vencer, el margen es negativo', () => {
  const asignacion = asignacionInicial({ monto: 90000, disponible: 40000, hoy: '2027-01-05', vence: '2027-01-11', pagos: ['2027-01-15'] });
  assert.deepEqual(asignacion, [{ fecha: '2027-01-05', monto: 90000 }]);
  const r = resumen(estado(40000, [compra(90000, '2027-01-05T10:00', asignacion, { corte: '2026-12-28' })]), '2027-01-05');
  assert.equal(r.margen, -50000);
  assert.equal(r.disponible, -50000);
});

test('el margen incluye el corte que ya cerró y aún no vence', () => {
  const r = resumen(estado(40000, [compra(100000, '2026-11-20T10:00', enTres.slice(0, 1))]), '2026-11-29');
  assert.equal(r.margen, -20000);
});

test('una tarjeta vencida sin pagar se resta hoy', () => {
  assert.equal(resumen(estado(40000, [compra(10000, '2026-11-20T10:00')]), '2026-12-14').margen, 30000);
});

test('una cuenta cerrada deja de verse, salvo que vuelva a tener algo', () => {
  const cerrada = (extra) => debito(0, { id: 'vieja', terminado: '2026-11-10', ...extra });
  const ver = (cuentas, movimientos) => abiertas(estado(0, movimientos, { cuentas }), '2026-11-29').map(({ id }) => id);
  const tarjeta = { ...visa, terminado: '2026-11-10' };
  assert.deepEqual(ver([debito(0), cerrada(), visa, { id: 'mm', clase: 'ahorro' }]), ['bac', 'visa']);
  assert.deepEqual(ver([debito(0), cerrada({ saldoInicial: 5 }), tarjeta]), ['bac', 'vieja']);
  assert.deepEqual(ver([debito(0), tarjeta], [compra(100, '2026-11-20T10:00')]), ['bac', 'visa']);
});

test('la plata de paso no cambia el banco', () => {
  const r = resumen(estado(40000, [
    mov('de_paso_entrada', 1000000, '2026-11-29T08:00'), mov('de_paso_salida', 1000000, '2026-11-29T09:00'),
  ]), '2026-11-29');
  assert.equal(r.banco, 40000);
});

test('una quincena sin confirmar no suma, y al confirmarla suma una vez', () => {
  const sin = resumen(estado(40000), '2026-11-30');
  assert.deepEqual([sin.banco, sin.margen, sin.quincenas[0].fecha], [40000, 40000, '2026-12-15']);
  const con = resumen(estado(40000, [quincena('2026-11-30T08:00')]), '2026-11-30');
  assert.deepEqual([con.banco, con.margen, con.quincenas[0].queda], [80000, 80000, 120000]);
});

test('el día de pago cuenta la quincena aunque no la confirmes, pero no como plata que ya tienes', () => {
  const fijos = [{ id: 'luz', nombre: 'Luz', monto: 30000, moneda: 'CRC', dia: 30, cadaMeses: 1, proximo: '2026-11-30' }];
  const ver = (hoy, movimientos = [], extra = {}) => resumen(estado(10000, movimientos, { fijos, ...extra }), hoy);
  const cifras = ({ banco, comprometido, disponible, margen }) => [banco, comprometido, disponible, margen];
  const [antes, despues] = [ver('2026-11-30'), ver('2026-11-30', [quincena('2026-11-30T08:00')])];
  assert.deepEqual(cifras(antes), [10000, 30000, 20000, 10000]);
  assert.deepEqual(cifras(despues), [50000, 30000, 20000, 20000]);
  assert.deepEqual(antes.quincenas, despues.quincenas);
  assert.deepEqual(antes.proximos.slice(0, 2).map(({ fecha, clase, monto, queda }) => [fecha, clase, monto, queda]), [['2026-11-30', 'quincena', 40000, 50000], ['2026-11-30', 'fijo', -30000, 20000]]);
  assert.equal(despues.proximos.some(({ fecha, clase }) => fecha === '2026-11-30' && clase === 'quincena'), false);
  assert.deepEqual(cifras(ver('2026-12-01')), [10000, 30000, -20000, -20000], 'al día siguiente ya no la da por hecha');
  assert.deepEqual(cifras(ver('2026-11-30', [], { cuentas: [debito(10000, { fechaInicial: '2026-11-30T08:00' }), visa] })), [10000, 30000, -20000, -20000], 'si empezaste ese día, ya está en tu saldo');
  assert.deepEqual(cifras(ver('2026-11-30', [], { config: { feriados: FERIADOS, tasaRef: 500 } })), [10000, 30000, -20000, -80000], 'sin quincena no inventa una');
  const { config } = estado(0);
  assert.deepEqual(cifras(ver('2026-11-30', [], { config: { ...config, quincena: { monto: 200, moneda: 'USD', cuentaId: 'bac' } } })), [10000, 30000, 80000, 10000], 'en dólares, al cambio');
  const conFeriado = { config: { ...config, feriados: [...FERIADOS, '11-30'] } };
  assert.deepEqual([ver('2026-11-27', [], conFeriado).disponible, ver('2026-11-30', [], conFeriado).disponible], [20000, -20000], 'si el feriado lo adelanta, cuenta ese día');
});

test('una quincena que entró antes de su fecha no se cuenta dos veces', () => {
  const r = resumen(estado(40000, [quincena('2026-11-29T08:00', { quincena: '2026-11-30' })]), '2026-11-29');
  assert.equal(r.banco, 80000);
  assert.deepEqual(r.quincenas[0], { fecha: '2026-11-30', entra: 0, comprometido: 0, queda: 80000 });
});

test('la cuota a tasa cero se aparta con sus compras, hasta el corte abierto', () => {
  const plan = { id: 'p', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 };
  const e = estado(40000, [], { planes: [plan] });
  const ver = (hoy, extra) => { const r = resumen({ ...e, ...extra }, hoy); return [r.comprometido, r.quincenas.map(({ fecha, comprometido }) => [fecha, comprometido])]; };
  assert.deepEqual(ver('2026-11-28'), [0, [['2026-11-30', 0], ['2026-12-15', 0], ['2026-12-31', 10000]]], 'todavía es de un corte que no abre');
  assert.deepEqual(ver('2026-11-29'), [10000, [['2026-11-30', 0], ['2026-12-15', 0], ['2026-12-31', 0], ['2027-01-15', 0], ['2027-01-29', 10000]]]);
  assert.deepEqual(ver('2026-12-28')[0], 10000);
  assert.deepEqual(ver('2026-12-29')[0], 20000, 'al abrir el corte siguiente entra su cuota');
  assert.deepEqual(ver('2026-12-29', { movimientos: [mov('traslado', 20000, '2026-12-29T09:00', { destinoId: 'visa' })] })[0], 0);
});

test('pagar todo lo que debes hoy en la tarjeta no baja el disponible', () => {
  const planes = [{ id: 'p', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }];
  const movimientos = [compra(7000, '2026-12-20T10:00'), compra(3000, '2026-12-29T10:00')];
  const hoy = '2026-12-30';
  const debes = loQueDebes(resumenTarjeta({ cuenta: visa, movimientos, planes, hoy }).cortes, '2027-01-28').hoy.CRC;
  const antes = resumen(estado(90000, movimientos, { planes }), hoy);
  assert.deepEqual([debes, antes.comprometido, antes.disponible], [30000, 30000, 60000]);
  const despues = resumen(estado(90000, [...movimientos, mov('traslado', debes, `${hoy}T11:00`, { destinoId: 'visa' })], { planes }), hoy);
  assert.deepEqual([despues.banco, despues.comprometido, despues.disponible], [60000, 0, 60000]);
});

test('la cuota de hoy no adelanta la compra que apartaste para otra quincena', () => {
  const planes = [{ id: 'p', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }];
  const movimientos = [compra(25000, '2026-12-16T10:00', [{ fecha: '2026-12-31', monto: 25000 }])];
  const ver = (...mas) => { const r = resumen(estado(90000, [...movimientos, ...mas], { planes }), '2026-12-16'); return [r.comprometido, r.separado.map(({ compras, cuotas }) => [compras, cuotas]), r.quincenas[0].comprometido]; };
  assert.deepEqual(ver(), [10000, [[0, 10000]], 25000]);
  assert.deepEqual(ver(mov('traslado', 15000, '2026-12-16T11:00', { destinoId: 'visa' })), [0, [], 20000]);
});

test('la cuota de un corte que no abre espera su quincena, con el corte de cada tarjeta y los feriados', () => {
  const plan = { id: 'p', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 };
  const ver = (extra, hoy) => { const r = resumen(estado(90000, [], extra), hoy); return [r.comprometido, r.quincenas.filter(({ comprometido }) => comprometido).map(({ fecha, comprometido }) => [fecha, comprometido])]; };
  const otra = { cuentas: [debito(90000), { ...visa, diaCorte: 5, diaPago: 20 }], planes: [{ ...plan, primerCorte: '2027-01-05' }] };
  assert.deepEqual(ver(otra, '2026-12-10'), [10000, [['2027-02-15', 10000]]]);
  assert.deepEqual(ver(otra, '2026-12-05'), [0, [['2027-01-15', 10000]]]);
  const { config } = estado(0);
  assert.deepEqual(ver({ planes: [plan], config: { ...config, feriados: [...FERIADOS, '01-29'] } }, '2026-12-16'), [10000, [['2027-01-28', 10000]]]);
});

test('una compra del corte siguiente se separa hoy, y la cuota de ese corte no', () => {
  const planes = [{ id: 'p', cuentaId: 'visa', total: 60000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }];
  const r = resumen(estado(90000, [compra(7000, '2026-12-14T10:00', undefined, { corte: '2027-01-28' })], { planes }), '2026-12-16');
  assert.deepEqual(r.separado.map(({ corte, compras, cuotas, planes: suyos }) => [corte, compras, cuotas, suyos]),
    [['2026-12-28', 0, 10000, [{ id: 'p', monto: 10000 }]], ['2027-01-28', 7000, 0, []]]);
});

test('un pago parcial cubre primero lo apartado para antes', () => {
  const r = resumen(estado(40000, [
    compra(120000, '2026-11-29T10:00', enTres), quincena('2026-11-30T08:00'),
    mov('traslado', 50000, '2026-11-30T09:00', { destinoId: 'visa' }),
  ]), '2026-11-30');
  assert.deepEqual([r.banco, r.comprometido, r.quincenas[0].comprometido], [30000, 0, 30000]);
});

test('si cambia el monto de la compra, la diferencia no desaparece', () => {
  const partes = [{ fecha: '2026-11-30', monto: 5000 }, { fecha: '2026-12-15', monto: 5000 }];
  const subio = resumen(estado(40000, [compra(12000, '2026-11-29T10:00', partes)]), '2026-11-29');
  assert.equal(subio.comprometido, 2000);
  const bajo = resumen(estado(40000, [compra(6000, '2026-11-29T10:00', partes)]), '2026-11-29');
  assert.deepEqual(bajo.quincenas.slice(0, 2).map(({ comprometido }) => comprometido), [5000, 1000]);
});

test('lo apartado sale del disponible y del margen, pero no del banco', () => {
  const apartados = [
    { id: 'a', monto: 5000, moneda: 'CRC', estado: 'activo' },
    { id: 'b', monto: 7000, moneda: 'CRC', estado: 'usado' },
    { id: 'c', monto: 7000, moneda: 'CRC', estado: 'activo', borrado: true },
  ];
  const r = resumen(estado(40000, [], { apartados }), '2026-11-29');
  assert.deepEqual([r.banco, r.apartado, r.disponible, r.margen], [40000, 5000, 35000, 35000]);
});

test('los dólares se suman en colones', () => {
  const e = estado(40000, [compra(10, '2026-11-29T10:00', undefined, { moneda: 'USD' })]);
  e.cuentas.push(debito(100, { id: 'usd', moneda: 'USD' }));
  const r = resumen(e, '2026-11-29');
  assert.deepEqual([r.banco, r.comprometido, r.disponible], [90000, 5000, 85000]);
});

test('sin tarjeta ni quincena configuradas también funciona', () => {
  const r = resumen({ cuentas: [debito(40000)], movimientos: [], planes: [], apartados: [], config: {} }, '2026-11-29');
  assert.deepEqual(r, { banco: 40000, comprometido: 0, separado: [], apartado: 0, disponible: 40000, margen: 40000, quincenas: [], proximos: [], hasta: '2026-11-29' });
});

test('el saldo rechaza un monto en otra moneda sin su equivalente', () => {
  const m = mov('gasto', 1000, '2026-11-29T10:00', { moneda: 'USD' });
  assert.throws(() => saldoBanco(debito(40000), [m], '2026-11-29'), /USD/);
  assert.equal(saldoBanco(debito(40000), [{ ...m, montoCuenta: 5000 }], '2026-11-29'), 35000);
});

test('marcar una compra sin procesar no cambia el disponible ni lo que debes, solo cuándo vence', () => {
  const con = (extra, ...mas) => resumen(estado(30000000, [compra(1000000, '2026-11-20T10:00'), compra(850000, '2026-11-27T10:00', undefined, extra), ...mas]), '2026-11-29');
  const pagos = ({ proximos }) => proximos.filter(({ clase }) => clase === 'tarjeta').map(({ fecha, monto }) => [fecha, monto]);
  const [antes, despues] = [con({}), con({ fechaCargo: SIN_PROCESAR })];
  assert.deepEqual([despues.disponible, despues.comprometido, despues.banco], [antes.disponible, antes.comprometido, antes.banco]);
  assert.deepEqual([pagos(antes), pagos(despues)], [[['2026-12-11', -1850000]], [['2026-12-11', -1000000], ['2027-01-11', -850000]]]);
  const abono = mov('traslado', 1000000, '2026-11-29T09:00', { destinoId: 'visa' });
  assert.deepEqual(pagos(con({ fechaCargo: SIN_PROCESAR }, abono)), [['2027-01-11', -850000]]);
  assert.equal(con({ fechaCargo: SIN_PROCESAR }, abono).disponible, con({}, abono).disponible);
});
