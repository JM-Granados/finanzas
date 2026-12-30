import test from 'node:test';
import assert from 'node:assert/strict';
import { ajusteDeCorte, cargoDeCorte, cortesCerrados, cuadrarCorte, tocaCuadrar } from '../docs/js/cuadre.js';
import { SIN_PROCESAR } from '../docs/js/tarjeta.js';

const CORTE = '2027-01-28';
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', ultimos4: ['2222'], diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-30T08:00' };
const bac = { id: 'bac', clase: 'debito', moneda: 'CRC', saldoInicial: 0, fechaInicial: '2026-12-30T08:00' };
const compra = (id, fecha, monto, extra) => ({
  id, tipo: 'gasto', cuentaId: 'visa', ultimos4: '2222', fecha: `${fecha}T10:00`, monto, moneda: 'CRC', estado: 'ok', origen: 'bac', comercio: `TIENDA ${id}`, ...extra,
});
const pago = (fecha, monto, extra) => ({ id: `p${fecha}`, tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa', fecha: `${fecha}T10:00`, monto, moneda: 'CRC', estado: 'ok', origen: 'manual', ...extra });
const devolucion = (id, fecha, monto, extra) => compra(id, fecha, monto, { tipo: 'ingreso', ...extra });
const hacer = (movimientos, extra) => ({ cuentas: [bac, visa], movimientos, planes: [], config: { feriados: [] }, ...extra });
const cuadrar = (estado, CRC, USD = 0) => cuadrarCorte({ estado, cuentaId: 'visa', corte: CORTE, banco: { CRC, USD } });
const colones = (estado, CRC) => cuadrar(estado, CRC)[0];
const pistas = (estado, CRC) => colones(estado, CRC).pistas.map(({ tipo, m, cambio }) => [tipo, m.id, cambio?.corte]);
const enElCorte = [compra('a', '2027-01-05', 5000), compra('b', '2027-01-20', 3000)];

test('el corte se compara en cada moneda por separado', () => {
  const estado = hacer([...enElCorte, compra('d', '2027-01-06', 1250, { moneda: 'USD' })]);
  assert.deepEqual(cuadrar(estado, 8000, 1000), [
    { moneda: 'CRC', app: 8000, banco: 8000, diferencia: 0, pistas: [] },
    { moneda: 'USD', app: 1250, banco: 1000, diferencia: -250, pistas: [] },
  ]);
});

test('lo que pasó después del corte no cambia su cuadre', () => {
  const antes = hacer(enElCorte);
  const despues = hacer([...enElCorte, pago('2027-02-10', 8000), compra('c', '2027-02-01', 700), devolucion('x', '2027-02-02', 5000)]);
  assert.deepEqual(cuadrar(despues, 8000), cuadrar(antes, 8000));
  assert.equal(colones(despues, 8000).diferencia, 0);
});

test('un pago antes del corte baja lo que se debía, y lo que sigue debiéndose de antes se suma', () => {
  const vieja = { ...visa, deudaInicial: [{ monto: 4000, moneda: 'CRC', corte: '2026-12-28' }] };
  const estado = (movimientos) => hacer([...enElCorte, ...movimientos], { cuentas: [bac, vieja] });
  assert.equal(colones(estado([]), 0).app, 12000);
  assert.equal(colones(estado([pago('2027-01-10', 4000)]), 0).app, 8000);
});

test('la cuota a tasa cero de ese corte cuenta, las siguientes no', () => {
  const planes = [{ id: 'tv', cuentaId: 'visa', total: 6000, moneda: 'CRC', plazo: 3, primerCorte: CORTE, cuotasPagadas: 0 }];
  assert.equal(colones(hacer(enElCorte, { planes }), 0).app, 10000);
});

test('los intereses anotados desde el cuadre lo dejan cuadrado, en ese corte y no en el siguiente', () => {
  const cargo = { id: 'i', ...cargoDeCorte(visa, CORTE, { monto: 450, moneda: 'CRC', cual: 'intereses' }) };
  assert.deepEqual(cargo, {
    id: 'i', tipo: 'gasto', monto: 450, moneda: 'CRC', cuentaId: 'visa', fecha: `${CORTE}T23:59`, corte: CORTE, estado: 'ok', origen: 'manual',
    categoriaId: 'finanzas', subtipoId: 'intereses', descripcion: 'Intereses de la tarjeta',
  });
  assert.equal(colones(hacer([...enElCorte, cargo]), 8450).diferencia, 0);
  const seguro = cargoDeCorte(visa, CORTE, { monto: 450, moneda: 'CRC', cual: 'seguro' });
  assert.deepEqual([seguro.categoriaId, seguro.subtipoId, seguro.descripcion], ['finanzas', undefined, 'Seguro de la tarjeta']);
  assert.throws(() => cargoDeCorte(visa, CORTE, { monto: 0, moneda: 'CRC', cual: 'seguro' }), /mayor que cero/);
});

test('el ajuste sin explicar cuadra hacia los dos lados', () => {
  for (const [banco, tipo] of [[8450, 'ajuste_menos'], [7100, 'ajuste_mas']]) {
    const { diferencia } = colones(hacer(enElCorte), banco);
    const ajuste = { id: 'j', ...ajusteDeCorte(visa, CORTE, 'CRC', diferencia) };
    assert.equal(ajuste.tipo, tipo);
    assert.equal(colones(hacer([...enElCorte, ajuste]), banco).diferencia, 0);
  }
});

test('si el banco cobra de más, señala la compra que la app puso en el corte siguiente y la trae', () => {
  const tarde = compra('t', '2027-01-29', 900);
  const estado = hacer([...enElCorte, tarde, compra('lejos', '2027-02-10', 900)]);
  assert.deepEqual(pistas(estado, 8900), [['mover', 't', CORTE]]);
  const [{ cambio }] = colones(estado, 8900).pistas;
  assert.equal(colones(hacer([...enElCorte, cambio]), 8900).diferencia, 0);
});

test('si cobra de menos, señala la compra de los últimos días y la pasa al corte siguiente', () => {
  const ultima = compra('u', '2027-01-27', 900);
  const estado = hacer([...enElCorte, ultima, compra('vieja', '2027-01-10', 900)]);
  assert.deepEqual(pistas(estado, 8900), [['mover', 'u', '2027-02-28']]);
  const [{ cambio }] = colones(estado, 8900).pistas;
  assert.equal(colones(hacer([...enElCorte, cambio, compra('vieja', '2027-01-10', 900)]), 8900).diferencia, 0);
});

test('una devolución o un pago de los últimos días también pudo entrar en el corte siguiente', () => {
  for (const m of [devolucion('dev', '2027-01-27', 1000), pago('2027-01-27', 1000)]) {
    const estado = hacer([...enElCorte, m]);
    assert.equal(colones(estado, 8000).app, 7000);
    assert.deepEqual(pistas(estado, 8000), [['mover', m.id, '2027-02-28']]);
    const [{ cambio }] = colones(estado, 8000).pistas;
    assert.equal(colones(hacer([...enElCorte, cambio]), 8000).diferencia, 0);
    assert.deepEqual(pistas(estado, 6000), []);
  }
});

test('una compra que ya estaba en el corte siguiente, a mano o porque se cobró después, también se puede traer', () => {
  for (const extra of [{ corte: '2027-02-28' }, { fechaCargo: '2027-01-30' }]) {
    const estado = hacer([...enElCorte, compra('t', '2027-01-27', 900, extra)]);
    assert.equal(colones(estado, 8900).app, 8000);
    assert.deepEqual(pistas(estado, 8900), [['mover', 't', CORTE]]);
    assert.equal(colones(estado, 8900).pistas[0].cambio.fechaCargo, extra.fechaCargo, 'el día en que la cobró el banco no se pierde');
  }
});

test('una compra sin procesar no está en el corte que cerró, y si el banco la cobró se puede traer', () => {
  const estado = hacer([...enElCorte, compra('f', '2027-01-20', 900, { fechaCargo: SIN_PROCESAR })]);
  assert.equal(colones(estado, 8000).diferencia, 0);
  assert.deepEqual(pistas(estado, 8900), [['mover', 'f', CORTE]]);
  const [{ cambio }] = colones(estado, 8900).pistas;
  assert.equal(cambio.fechaCargo, undefined);
  assert.equal(colones(hacer([...enElCorte, cambio]), 8900).diferencia, 0);
  assert.deepEqual(pistas(estado, 7100), []);
  assert.deepEqual(pistas(hacer([...enElCorte, compra('f', '2027-01-30', 900, { fechaCargo: SIN_PROCESAR })]), 8900), [], 'comprada después del corte no pudo entrar');
});

test('no propone mover una compra a tasa cero ni una en otra moneda', () => {
  const planes = [{ id: 'tv', cuentaId: 'visa', total: 900, moneda: 'CRC', plazo: 1, primerCorte: '2027-02-28', cuotasPagadas: 0 }];
  assert.deepEqual(pistas(hacer([...enElCorte, compra('tv', '2027-01-27', 900, { planId: 'tv' })], { planes }), 7100), []);
  assert.deepEqual(pistas(hacer([...enElCorte, compra('usd', '2027-01-27', 900, { moneda: 'USD' })]), 7100), []);
});

test('señala lo que no se está contando: sin cuenta, o un Uber sin recibo', () => {
  const sinCuenta = compra('s', '2027-01-12', 600, { cuentaId: undefined, ultimos4: '9999', estado: 'por_revisar' });
  const uber = compra('uber', '2027-01-12', 600, { cuentaId: undefined, estado: 'ignorado', comercio: 'UBER *TRIP' });
  const deOtra = compra('otra', '2027-01-12', 600, { cuentaId: undefined, ultimos4: '9999', estado: 'ignorado' });
  const enDolares = compra('usd', '2027-01-12', 600, { cuentaId: undefined, estado: 'por_revisar', moneda: 'USD' });
  const rechazada = compra('no', '2027-01-13', 600, { estado: 'ignorado' });
  const deNoviembre = compra('noviembre', '2026-11-12', 600, { cuentaId: undefined, estado: 'por_revisar' });
  const deMarzo = compra('marzo', '2027-03-12', 600, { cuentaId: undefined, estado: 'por_revisar' });
  assert.deepEqual(pistas(hacer([...enElCorte, sinCuenta, uber, deOtra, rechazada, enDolares, deNoviembre, deMarzo]), 8600),
    [['sin_contar', 's', undefined], ['sin_contar', 'uber', undefined], ['sin_contar', 'no', undefined]]);
  assert.deepEqual(pistas(hacer([...enElCorte, sinCuenta]), 7400), []);
});

test('si cobra de menos, señala una compra repetida', () => {
  const estado = hacer([...enElCorte, compra('b2', '2027-01-20', 3000, { comercio: 'TIENDA b' })]);
  assert.deepEqual(pistas(estado, 8000), [['repetido', 'b2', undefined]]);
  assert.deepEqual(pistas(estado, 14000), []);
});

test('no llama repetido a dos devoluciones, ni a dos compras de otro corte, ni repite una pista', () => {
  const dos = (hecho, fecha, monto) => ['1', '2'].map((id) => hecho(id, fecha, monto, { comercio: 'TIENDA' }));
  assert.deepEqual(pistas(hacer([...enElCorte, ...dos(devolucion, '2027-01-10', 1000)]), 5000), []);
  assert.deepEqual(pistas(hacer([...enElCorte, ...dos(compra, '2027-02-10', 1000)]), 7000), []);
  assert.deepEqual(pistas(hacer([...enElCorte, ...dos(compra, '2027-01-27', 1000)]), 9000), [['mover', '1', '2027-02-28'], ['mover', '2', '2027-02-28']]);
});

test('solo se cuadran cortes que cerraron después de empezar a usar la app', () => {
  assert.deepEqual(cortesCerrados(visa, '2027-01-28'), []);
  assert.deepEqual(cortesCerrados(visa, '2027-01-29'), ['2027-01-28']);
  assert.deepEqual(cortesCerrados({ ...visa, fechaInicial: '2027-01-28T08:00' }, '2027-01-29'), ['2027-01-28']);
  assert.deepEqual(cortesCerrados({ ...visa, fechaInicial: '2027-01-29T08:00' }, '2027-01-29'), []);
  assert.deepEqual(cortesCerrados(visa, '2027-06-01'), ['2027-05-28', '2027-04-28', '2027-03-28']);
  assert.deepEqual(cortesCerrados({ ...visa, diaCorte: 31 }, '2027-03-01'), ['2027-02-28', '2027-01-31', '2026-12-31']);
});

test('toca cuadrar desde el día siguiente al corte y hasta que se cuadra', () => {
  assert.equal(tocaCuadrar(visa, '2027-01-28'), undefined);
  assert.equal(tocaCuadrar(visa, '2027-01-29'), '2027-01-28');
  assert.equal(tocaCuadrar({ ...visa, cuadrado: '2027-01-28' }, '2027-02-20'), undefined);
  assert.equal(tocaCuadrar({ ...visa, cuadrado: '2027-01-28' }, '2027-03-01'), '2027-02-28');
  assert.equal(tocaCuadrar({ ...visa, terminado: '2027-01-20' }, '2027-01-29'), undefined, 'una tarjeta cerrada no se cuadra');
});

test('al cambiar el día de corte, lo que ya estaba movido sigue cuadrando en su mes', () => {
  const movidos = [compra('a', '2026-12-26', 5000, { corte: '2027-01-28' }), compra('b', '2027-01-20', 3000), devolucion('d', '2027-01-29', 1000, { corte: '2027-01-28' })];
  const con = (diaCorte, CRC) => {
    const estado = hacer(movidos, { cuentas: [bac, { ...visa, diaCorte, fechaInicial: '2026-12-20T08:00' }] });
    const [{ app, pistas: suyas }] = cuadrarCorte({ estado, cuentaId: 'visa', corte: `2027-01-${diaCorte}`, banco: { CRC } });
    return [app, suyas.map(({ tipo, m }) => [tipo, m.id])];
  };
  assert.deepEqual(con(28, 7000), [7000, []]);
  assert.deepEqual(con(27, 7000), [7000, []]);
  assert.deepEqual(con(27, 8000), [7000, [['mover', 'd']]]);
});
