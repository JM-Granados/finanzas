import test from 'node:test';
import assert from 'node:assert/strict';
import { calendario } from '../docs/js/calendario.js';
import { resumen } from '../docs/js/motor.js';

const HOY = '2026-12-20';
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 1000000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const mm = { id: 'mm', nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD', saldoInicial: 0, fechaInicial: '2026-12-01T08:00' };
const viaje = { ...mm, id: 'viaje', nombre: 'Viaje', vence: '2027-02-01' };
const internet = { id: 'net', nombre: 'Internet', monto: 250000, moneda: 'CRC', dia: 3, cadaMeses: 1, proximo: '2027-01-03' };
const aporte = { id: 'ap', nombre: 'Multimoney', monto: 1000, moneda: 'USD', dia: 15, cadaMeses: 1, proximo: '2027-01-15', cuentaId: 'bac', destinoId: 'mm' };
const banco = { id: 'bn', clase: 'banco', persona: 'BN', moneda: 'CRC', saldo: 90000000, cuota: 300000, diaPago: 5, proximo: '2027-01-05', fecha: '2026-12-01T08:00' };
const compra = (extra) => ({ id: 'c', tipo: 'gasto', monto: 200000, moneda: 'CRC', cuentaId: 'visa', fecha: '2026-12-10T10:00', estado: 'ok', origen: 'bac', ...extra });
const hacer = (extra) => ({
  cuentas: [bac, visa, mm, viaje], movimientos: [compra()], planes: [], deudas: [banco], fijos: [internet, aporte], apartados: [], categorias: [], correos: [],
  config: { quincena: { monto: 500000, moneda: 'CRC', cuentaId: 'bac' }, feriados: [], tasaRef: 500 }, ...extra,
});
const ver = ({ proximos }) => proximos.map(({ fecha, clase, nombre, monto, queda }) => [fecha, clase, nombre, monto, queda]);

test('el calendario pone todo lo que viene en orden, con lo que queda después de cada cosa', () => {
  assert.deepEqual(ver(calendario(hacer(), HOY)), [
    ['2026-12-31', 'quincena', 'Quincena', 500000, 1500000],
    ['2027-01-03', 'fijo', 'Internet', -250000, 1250000],
    ['2027-01-05', 'cuota', 'BN', -300000, 950000],
    ['2027-01-11', 'tarjeta', 'Visa', -200000, 750000],
    ['2027-01-15', 'quincena', 'Quincena', 500000, 1250000],
    ['2027-01-15', 'aporte', 'Multimoney', -500000, 750000],
    ['2027-01-29', 'quincena', 'Quincena', 500000, 1250000],
    ['2027-02-01', 'objetivo', 'Viaje', undefined, undefined],
    ['2027-02-03', 'fijo', 'Internet', -250000, 1000000],
    ['2027-02-05', 'cuota', 'BN', -300000, 700000],
  ]);
});

test('el punto más bajo es lo mismo que Puedes gastar en Inicio', () => {
  const bajo = calendario(hacer(), HOY).masBajo;
  assert.deepEqual([bajo.queda, bajo.fecha, bajo.nombre], [700000, '2027-02-05', 'BN']);
  assert.equal(bajo.queda, resumen(hacer(), HOY).margen);
  const sobrado = hacer({ fijos: [], deudas: [], movimientos: [] });
  assert.deepEqual(calendario(sobrado, HOY).masBajo, { queda: 1000000, fecha: HOY });
  const corto = hacer({ cuentas: [{ ...bac, saldoInicial: 0 }, visa, mm], fijos: [{ ...internet, monto: 600000 }] });
  assert.deepEqual([calendario(corto, HOY).masBajo.queda, resumen(corto, HOY).margen], [-600000, -600000]);
});

test('lo apartado ya no cuenta como plata que queda', () => {
  const estado = hacer({ apartados: [{ id: 'a', monto: 100000, moneda: 'CRC', estado: 'activo' }] });
  assert.equal(calendario(estado, HOY).proximos[0].queda, 1400000);
});

test('lo que ya venció sale de primero y se resta', () => {
  const { proximos } = calendario(hacer({ fijos: [{ ...internet, proximo: '2026-12-18', dia: 18 }] }), HOY);
  assert.deepEqual([proximos[0].fecha, proximos[0].nombre, proximos[0].queda], ['2026-12-18', 'Internet', 750000]);
});

test('una tarjeta con dos monedas dice cuánto en cada una, y lo ya pagado no sale', () => {
  const estado = hacer({ movimientos: [compra(), compra({ id: 'd', monto: 1000, moneda: 'USD' })] });
  const { montos, monto, cuentaId } = calendario(estado, HOY).proximos.find(({ clase }) => clase === 'tarjeta');
  assert.deepEqual([montos, monto, cuentaId], [{ CRC: 200000, USD: 1000 }, -700000, 'visa']);
  assert.deepEqual(calendario(hacer(), HOY).proximos.find(({ clase }) => clase === 'aporte').montos, { USD: 1000 });
  assert.deepEqual(calendario(hacer(), HOY).proximos[0].montos, { CRC: 500000 });
  const pagada = hacer({ movimientos: [compra(), { ...compra(), id: 'p', tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa', fecha: '2026-12-12T10:00' }] });
  assert.equal(calendario(pagada, HOY).proximos.some(({ clase }) => clase === 'tarjeta'), false);
});

test('una quincena confirmada antes no se repite, y sin quincena configurada no se inventa', () => {
  const entro = { id: 'q', tipo: 'ingreso', monto: 500000, moneda: 'CRC', cuentaId: 'bac', fecha: '2026-12-19T10:00', quincena: '2026-12-31', estado: 'ok' };
  const quincenas = (estado) => calendario(estado, HOY).proximos.filter(({ clase }) => clase === 'quincena').map(({ fecha }) => fecha);
  assert.deepEqual(quincenas(hacer({ movimientos: [entro] })), ['2027-01-15', '2027-01-29']);
  assert.deepEqual(quincenas(hacer({ config: { feriados: [], tasaRef: 500 } })), []);
});

test('con solo tu cuenta y tu quincena, el calendario cubre un mes', () => {
  const estado = hacer({ cuentas: [bac], fijos: [], deudas: [], movimientos: [] });
  assert.deepEqual(ver(calendario(estado, HOY)).map(([fecha]) => fecha), ['2026-12-31', '2027-01-15', '2027-01-29']);
});

test('lo que vence el último día del calendario también sale', () => {
  const { hasta } = resumen(hacer(), HOY);
  const estado = hacer({ cuentas: [bac, visa, mm, { ...viaje, vence: hasta }], fijos: [{ ...internet, proximo: hasta, dia: Number(hasta.slice(8)) }], deudas: [] });
  assert.deepEqual(calendario(estado, HOY).proximos.filter(({ fecha }) => fecha === hasta).map(({ clase }) => clase), ['fijo', 'objetivo']);
});

test('un objetivo vencido o ya terminado no sale como algo que viene', () => {
  const estado = hacer({ cuentas: [bac, { ...viaje, vence: HOY }, { ...viaje, id: 'v2', terminado: '2026-12-19' }, { ...viaje, id: 'v3', vence: '2027-06-01' }] });
  assert.equal(calendario(estado, HOY).proximos.some(({ clase }) => clase === 'objetivo'), false);
});
