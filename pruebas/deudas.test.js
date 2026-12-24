import test from 'node:test';
import assert from 'node:assert/strict';
import { abonar, interesesDe, saltar, totales, usarApartado, verDeuda } from '../docs/js/deudas.js';
import { resumen } from '../docs/js/motor.js';
import { deudaDesde, fijoDesde, movimientoDesde, pagarFijo, prestamoDesde, prestamoPerdido } from '../docs/js/registro.js';
import { cargarServidor } from './cargar.js';

const HOY = '2026-12-24';
const AHORA = '2026-12-24T10:00';
const bac = { id: 'bac', clase: 'debito', moneda: 'CRC', saldoInicial: 10000000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const hacer = (movimientos = [], deudas = [], extra = {}) => ({
  cuentas: [bac], movimientos, planes: [], deudas, fijos: [], apartados: [], config: { feriados: [], tasaRef: 500 }, ...extra,
});
const mov = (tipo, monto, fecha, extra) => ({
  id: `${tipo}${fecha}`, tipo, monto, moneda: 'CRC', cuentaId: 'bac', fecha, estado: 'ok', origen: 'manual', ...extra,
});
const ana = (clase, extra) => ({ id: 'ana', clase, persona: 'Ana', moneda: 'CRC', saldo: 0, ...extra });
const banco = (extra) => ({
  id: 'banco', clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 100000000, fecha: '2026-12-10T08:00', cuota: 10000000, diaPago: 5,
  proximo: '2027-01-05', tasaAnual: 12, ...extra,
});
const pago = (monto, fecha, extra) => mov('abono_mio', monto, fecha, { deudaId: 'banco', ...extra });

test('un abono al banco separa intereses y principal', () => {
  assert.deepEqual(abonar({ saldo: 100000000, tasaAnual: 12 }, 10000000), { saldo: 91000000, interes: 1000000, principal: 9000000 });
  assert.deepEqual(abonar({ saldo: 100000000 }, 10000000), { saldo: 90000000, interes: 0, principal: 10000000 });
});

test('me prestan: sube el banco y lo que debo, no los ingresos', () => {
  const estado = hacer([mov('me_prestan', 5000000, '2026-12-20T10:00', { deudaId: 'ana' })], [ana('me_prestaron')]);
  assert.equal(resumen(estado, HOY).banco, 15000000);
  assert.deepEqual(totales(estado, HOY), { debo: 5000000, meDeben: 0 });
});

test('presto y me pagan: la plata prestada no cuenta como disponible', () => {
  const estado = hacer([mov('presto', 5000000, '2026-12-20T10:00', { deudaId: 'ana' })], [ana('preste')]);
  assert.equal(resumen(estado, HOY).disponible, 5000000);
  assert.deepEqual(totales(estado, HOY), { debo: 0, meDeben: 5000000 });
  estado.movimientos.push(mov('abono_recibido', 2000000, '2026-12-22T10:00', { deudaId: 'ana' }));
  assert.equal(resumen(estado, HOY).disponible, 7000000);
  assert.deepEqual(totales(estado, HOY), { debo: 0, meDeben: 3000000 });
});

test('un préstamo perdido es gasto y no mueve el banco otra vez', () => {
  const deuda = ana('preste');
  const estado = hacer([mov('presto', 3000000, '2026-12-20T10:00', { deudaId: 'ana' })], [deuda]);
  const { banco: antes } = resumen(estado, HOY);
  const { movimientos: [perdido] } = prestamoPerdido(deuda, 3000000, AHORA);
  assert.deepEqual([perdido.tipo, perdido.monto, perdido.cuentaId], ['gasto', 3000000, undefined]);
  estado.movimientos.push(perdido);
  assert.equal(resumen(estado, HOY).banco, antes);
  assert.equal(totales(estado, HOY).meDeben, 0);
});

test('un préstamo sin nombre ya cuenta en los totales', () => {
  const estado = hacer([mov('presto', 500, '2026-12-20T10:00'), mov('me_prestan', 300, '2026-12-20T11:00'), mov('presto', 900, '2026-12-20T12:00', { estado: 'ignorado' })]);
  assert.deepEqual(totales(estado, HOY), { debo: 300, meDeben: 500 });
});

test('lo que debo incluye la tarjeta y la tasa cero una sola vez', () => {
  const estado = hacer([
    mov('gasto', 1000000, '2026-12-20T10:00', { cuentaId: 'visa' }),
    mov('gasto', 6000000, '2026-12-20T11:00', { cuentaId: 'visa', planId: 'tv' }),
  ], [ana('me_prestaron', { saldo: 200000 }), ana('me_prestaron', { id: 'usd', moneda: 'USD', saldo: 1000 })], {
    cuentas: [bac, visa],
    planes: [{ id: 'tv', cuentaId: 'visa', total: 6000000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }],
  });
  assert.equal(totales(estado, HOY).debo, 1000000 + 6000000 + 200000 + 500000);
});

test('editar o borrar un abono corrige el saldo solo', () => {
  const saldo = (...movimientos) => verDeuda(ana('preste', { saldo: 5000000 }), movimientos, HOY).saldo;
  const abono = mov('abono_recibido', 2000000, '2026-12-20T10:00', { deudaId: 'ana' });
  assert.equal(saldo(abono), 3000000);
  assert.equal(saldo({ ...abono, monto: 1000000 }), 4000000);
  assert.equal(saldo({ ...abono, borrado: true }), 5000000);
  assert.equal(saldo({ ...abono, estado: 'ignorado' }), 5000000);
  assert.equal(saldo({ ...abono, deudaId: 'otra' }), 5000000);
  assert.equal(saldo({ ...abono, fecha: '2026-12-25T10:00' }), 5000000);
});

test('lo anterior al día en que escribiste el saldo ya está incluido', () => {
  const deuda = ana('preste', { saldo: 5000000, fecha: '2026-12-20T10:00' });
  const abono = (fecha) => [mov('abono_recibido', 2000000, fecha, { deudaId: 'ana' })];
  assert.equal(verDeuda(deuda, abono('2026-12-20T09:59'), HOY).saldo, 5000000);
  assert.equal(verDeuda(deuda, abono('2026-12-20T10:00'), HOY).saldo, 3000000);
});

test('los intereses se cobran una vez por mes, aunque pagues tarde o de más', () => {
  const hoy = '2027-02-20';
  const ver = (...pagos) => {
    const { saldo, intereses } = verDeuda(banco(), pagos, hoy);
    return [saldo, [...intereses.values()]];
  };
  assert.deepEqual(ver(pago(10000000, '2027-01-05T09:00')), [91000000, [1000000]]);
  assert.deepEqual(ver(pago(10000000, '2027-01-08T09:00'), pago(10000000, '2027-02-04T09:00')), [81910000, [1000000, 910000]]);
  assert.deepEqual(ver(pago(10000000, '2027-01-05T09:00'), pago(1000000, '2027-01-09T09:00', { extra: true })), [90000000, [1000000, 0]]);
  assert.deepEqual(ver(pago(10000000, '2027-02-05T09:00')), [92000000, [2000000]]);
});

test('las cuotas pendientes: lo pagado cubre la que toca y un abono extra no la perdona', () => {
  const ver = (...pagos) => verDeuda(banco(), pagos, '2027-01-20', '2027-03-31').cuotas.map(({ vence, monto }) => `${vence} ${monto / 100000}`);
  assert.deepEqual(ver(), ['2027-01-05 100', '2027-02-05 100', '2027-03-05 100']);
  assert.deepEqual(ver(pago(10000000, '2027-01-04T09:00')), ['2027-02-05 100', '2027-03-05 100']);
  assert.deepEqual(ver(pago(4000000, '2027-01-04T09:00')), ['2027-01-05 60', '2027-02-05 100', '2027-03-05 100']);
  assert.deepEqual(ver(pago(10000000, '2027-01-08T09:00')), ['2027-02-05 100', '2027-03-05 100']);
  assert.deepEqual(ver(pago(50000000, '2027-01-04T09:00')), ['2027-02-05 100', '2027-03-05 100']);
  assert.deepEqual(ver(pago(50000000, '2027-01-04T09:00', { extra: true })), ['2027-01-05 100', '2027-02-05 100', '2027-03-05 100']);
});

test('la última cuota es solo lo que falta', () => {
  const cuotas = (extra) => verDeuda(banco(extra), [], HOY, '2027-06-30').cuotas.map(({ monto }) => monto);
  assert.deepEqual(cuotas({ saldo: 15000000, tasaAnual: 0 }), [10000000, 5000000]);
  assert.deepEqual(cuotas({ saldo: 10000000 }), [10000000, 101000]);
  assert.deepEqual(cuotas({ saldo: 0 }), []);
});

test('una cuota del 31 cae el último día de cada mes', () => {
  const { cuotas } = verDeuda(banco({ proximo: '2027-01-31', diaPago: 31 }), [], HOY, '2027-04-30');
  assert.deepEqual(cuotas.map(({ vence }) => vence), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

test('la cuota del préstamo se aparta en la quincena anterior y baja el margen', () => {
  const config = { feriados: [], tasaRef: 500, quincena: { monto: 20000000, moneda: 'CRC', cuentaId: 'bac' } };
  const r = resumen(hacer([], [banco({ cuota: 5000000 })], { config }), HOY);
  assert.deepEqual([r.banco, r.comprometido, r.disponible, r.margen], [10000000, 0, 10000000, 10000000]);
  assert.deepEqual(r.quincenas.map(({ fecha, comprometido }) => [fecha, comprometido]), [['2026-12-31', 5000000], ['2027-01-15', 0], ['2027-01-29', 5000000]]);
  const despues = resumen(hacer([], [banco({ cuota: 5000000 })], { config }), '2026-12-31');
  assert.equal(despues.comprometido, 5000000);
  assert.equal(resumen(hacer([], [banco({ cuota: 15000000 })]), HOY).margen, -5000000);
});

test('pagar la cuota no baja el disponible otra vez', () => {
  const deudas = [banco({ cuota: 5000000 })];
  const antes = resumen(hacer([], deudas), '2027-01-04');
  const despues = resumen(hacer([pago(5000000, '2027-01-04T09:00')], deudas), '2027-01-04');
  assert.deepEqual([antes.banco, antes.disponible], [10000000, 5000000]);
  assert.deepEqual([despues.banco, despues.disponible], [5000000, 5000000]);
});

test('lo que me deben no entra a los compromisos', () => {
  const r = resumen(hacer([], [ana('preste', { saldo: 5000000, cuota: 1000000, proximo: '2026-12-26', diaPago: 26 })]), HOY);
  assert.deepEqual([r.comprometido, r.margen], [0, 10000000]);
});

test('agregar un préstamo de antes valida lo que hace falta', () => {
  const datos = (extra) => ({ clase: 'banco', persona: ' Banco ', moneda: 'CRC', saldo: '1.000.000', cuota: '100.000', proximo: '2027-01-05', tasa: '12,5', ...extra });
  const crear = (extra) => deudaDesde(hacer(), datos(extra), undefined, AHORA).deudas[0];
  const { id, ...deuda } = crear();
  assert.match(id, /^[\w-]{36}$/);
  assert.deepEqual(deuda, { clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 100000000, fecha: AHORA, cuota: 10000000, proximo: '2027-01-05', diaPago: 5, tasaAnual: 12.5 });
  assert.throws(() => crear({ persona: ' ' }), /nombre/);
  assert.throws(() => crear({ cuota: '' }), /cuota/);
  assert.throws(() => crear({ proximo: '' }), /próxima/);
  assert.throws(() => crear({ tasa: 'doce' }), /tasa/);
  assert.throws(() => crear({ tasa: '101' }), /tasa/);
  const persona = crear({ clase: 'preste', cuota: '', proximo: '', tasa: '' });
  assert.deepEqual(Object.keys(persona).sort(), ['clase', 'fecha', 'id', 'moneda', 'persona', 'saldo']);
});

test('corregir el saldo no pierde los intereses ya pagados', () => {
  const pagado = pago(10000000, '2027-01-05T09:00');
  const estado = hacer([pagado], [banco()]);
  const momento = '2027-01-05T09:00';
  const datos = { persona: 'Banco', saldo: '910.500', cuota: '100.000', proximo: '2027-02-05', tasa: '12' };
  const { deudas: [deuda], movimientos } = deudaDesde(estado, datos, banco(), momento);
  assert.deepEqual([deuda.saldo, deuda.fecha, deuda.proximo], [91050000, momento, '2027-02-05']);
  assert.deepEqual(movimientos, [{ ...pagado, interes: 1000000 }]);
  const nuevo = hacer(movimientos, [deuda]);
  assert.equal(verDeuda(deuda, movimientos, '2027-01-06').saldo, 91050000);
  assert.deepEqual([...interesesDe(nuevo, '2027-01-06')], [[pagado.id, 1000000]]);
});

test('cambiar solo el nombre no toca el saldo ni los abonos', () => {
  const estado = hacer([pago(4000000, '2027-01-04T09:00')], [banco()]);
  const datos = { persona: 'BN', saldo: '970.000', cuota: '100.000', proximo: '2027-01-05', tasa: '12' };
  assert.deepEqual(deudaDesde(estado, datos, banco(), '2027-01-04T10:00'), { deudas: [{ ...banco(), persona: 'BN' }] });
});

test('anotar un préstamo crea a la persona una sola vez', () => {
  const datos = { tipo: 'presto', fecha: AHORA, monto: 5000, moneda: 'CRC', cuentaId: 'bac' };
  const estado = hacer();
  const { movimientos: [m] } = movimientoDesde(estado, datos, HOY);
  const primero = prestamoDesde(estado, m, { persona: ' Ana ' });
  const [deuda] = primero.deudas;
  assert.deepEqual([deuda.clase, deuda.persona, deuda.moneda, deuda.saldo, deuda.fecha], ['preste', 'Ana', 'CRC', 0, undefined]);
  assert.equal(primero.movimientos[0].deudaId, deuda.id);
  const segundo = prestamoDesde({ ...estado, deudas: [deuda] }, m, { persona: 'ana' });
  assert.equal(segundo.deudas, undefined);
  assert.equal(segundo.movimientos[0].deudaId, deuda.id);
  assert.throws(() => prestamoDesde(estado, m, { persona: '' }), /quién/);
  assert.throws(() => prestamoDesde(estado, { ...m, tipo: 'abono_recibido' }, { persona: 'Ana' }), /préstamo/);
  assert.throws(() => prestamoDesde({ ...estado, deudas: [ana('preste', { moneda: 'USD' })] }, m, { deudaId: 'ana' }), /dólares/);
});

test('un movimiento que deja de ser préstamo suelta la deuda', () => {
  const previo = mov('presto', 5000, '2026-12-20T10:00', { deudaId: 'ana', interes: 0 });
  const editar = (tipo) => movimientoDesde(hacer([previo]), { ...previo, tipo }, HOY).movimientos[0];
  assert.deepEqual([editar('gasto').deudaId, editar('gasto').interes], [undefined, undefined]);
  assert.deepEqual([editar('presto').deudaId, editar('presto').interes], ['ana', 0]);
});

test('la hoja acepta todo lo que guardan préstamos y pagos fijos', () => {
  const { validar } = cargarServidor(['hoja.js']);
  const sello = { actualizado: '2026-12-24T10:00:00.000Z' };
  const estado = hacer([pago(10000000, '2026-12-20T09:00', { id: 'p', extra: true })], [banco({ proximo: '2026-12-20', diaPago: 20 })], { fijos: [] });
  const m = movimientoDesde(estado, { tipo: 'presto', fecha: AHORA, monto: 5000, moneda: 'CRC', cuentaId: 'bac' }, HOY).movimientos[0];
  const fijo = fijoDesde({ nombre: 'Internet', monto: '25.000', moneda: 'CRC', proximo: '2027-01-05', cadaMeses: '1' });
  const { apartado } = saltar(fijo);
  const guardados = [
    deudaDesde(estado, { persona: 'BN', saldo: '10', cuota: '5', proximo: '2027-01-20', tasa: '' }, estado.deudas[0], AHORA),
    prestamoDesde(estado, m, { persona: 'Ana' }),
    prestamoPerdido(ana('preste'), 100, AHORA),
    pagarFijo({ apartados: [{ ...apartado, id: 'a' }] }, fijo, { ...m, tipo: 'gasto' }, true),
    { apartados: [{ ...usarApartado(apartado, 'ahorro'), id: 'b' }] },
  ];
  for (const cambios of guardados) {
    for (const [tabla, objetos] of Object.entries(cambios)) validar(tabla, objetos.map((objeto) => ({ ...objeto, ...sello })));
  }
  assert.throws(() => validar('fijos', [{ ...fijo, ...sello, cadaMeses: 0 }]));
});

test('marcar o quitar "abono extra" al editar', () => {
  const previo = pago(5000, '2026-12-20T10:00', { extra: true });
  const editar = (extra) => movimientoDesde(hacer([previo]), { ...previo, extra }, HOY).movimientos[0].extra;
  assert.deepEqual([editar(true), editar(false)], [true, undefined]);
});
