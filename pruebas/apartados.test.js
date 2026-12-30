import test from 'node:test';
import assert from 'node:assert/strict';
import { avanzar, fijosPendientes, saltar, usarApartado } from '../docs/js/deudas.js';
import { resumen } from '../docs/js/motor.js';
import { borrarMovimiento, fijoDesde, pagarFijo } from '../docs/js/registro.js';

const HOY = '2027-01-05';
const bac = { id: 'bac', clase: 'debito', moneda: 'CRC', saldoInicial: 10000000, fechaInicial: '2026-12-01T08:00' };
const internet = (extra) => ({ id: 'internet', nombre: 'Internet', monto: 2500000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05', ...extra });
const gasto = (extra) => ({
  id: 'g', tipo: 'gasto', monto: 2500000, moneda: 'CRC', cuentaId: 'bac', fecha: '2027-01-04T10:00', estado: 'ok', origen: 'manual', ...extra,
});
const hacer = (extra) => ({
  cuentas: [bac], movimientos: [], planes: [], deudas: [], fijos: [internet()], apartados: [], config: { feriados: [], tasaRef: 500 }, ...extra,
});
const disponible = (extra, hoy = HOY) => resumen(hacer(extra), hoy).disponible;

test('un pago fijo se aparta en la quincena anterior a su día', () => {
  const r = resumen(hacer(), '2026-12-24');
  assert.deepEqual([r.comprometido, r.quincenas[0]], [0, { fecha: '2026-12-31', entra: 0, comprometido: 2500000, queda: 7500000 }]);
  assert.equal(disponible(), 7500000);
  assert.equal(resumen(hacer({ fijos: [internet({ monto: 12000000 })] }), HOY).margen, -2000000 - 12000000);
});

test('saltarlo no sube el disponible: queda apartado', () => {
  const { fijo, apartado } = saltar(internet());
  assert.equal(fijo.proximo, '2027-02-05');
  assert.deepEqual(apartado, { fijoId: 'internet', nombre: 'Internet', monto: 2500000, moneda: 'CRC', estado: 'activo' });
  assert.equal(disponible({ fijos: [fijo], apartados: [apartado] }), disponible());
});

test('usar lo apartado al pagar no baja el disponible otra vez', () => {
  const { fijo, apartado } = saltar(internet());
  const antes = { fijos: [fijo], apartados: [{ ...apartado, id: 'a' }] };
  const { movimientos, fijos, apartados } = pagarFijo(hacer(antes), fijo, gasto({ fecha: '2027-01-05T10:00' }), true);
  assert.equal(apartados[0].estado, 'usado');
  assert.equal(movimientos[0].fijoId, 'internet');
  assert.equal(fijos, undefined, 'el de febrero sigue pendiente');
  assert.equal(disponible({ movimientos, fijos: [fijo], apartados }), disponible(antes));
  assert.equal(pagarFijo(hacer({ fijos: [fijo] }), fijo, gasto(), true).fijos[0].proximo, '2027-03-05', 'sin nada apartado es un pago normal');
});

test('liberarlo sube el disponible y pasarlo a ahorro no', () => {
  const { fijo, apartado } = saltar(internet());
  const con = (destino) => disponible({ fijos: [fijo], apartados: [usarApartado(apartado, destino)] });
  assert.equal(con('liberar'), disponible() + 2500000);
  assert.equal(con('ahorro'), disponible());
  assert.equal(con('pago'), disponible() + 2500000);
});

test('pagar un fijo no baja el disponible otra vez', () => {
  const { movimientos, fijos, apartados } = pagarFijo(hacer(), internet(), gasto());
  assert.equal(apartados, undefined);
  assert.equal(disponible({ movimientos, fijos }), disponible());
});

test('pregunta por el fijo cuando llega su día o cuando ya parece pagado', () => {
  const ver = (movimientos, hoy, fijo = internet()) => fijosPendientes([fijo], movimientos, hoy).map(({ posible }) => posible?.id ?? null);
  assert.deepEqual(ver([], '2027-01-04'), []);
  assert.deepEqual(ver([], '2027-01-05'), [null]);
  assert.deepEqual(ver([gasto()], '2027-01-04'), ['g']);
  assert.deepEqual(ver([gasto({ fecha: '2026-12-15T10:00' })], '2027-01-04'), []);
  for (const otro of [{ monto: 2500001 }, { moneda: 'USD' }, { estado: 'ignorado' }, { fijoId: 'agua' }, { tipo: 'traslado' }]) {
    assert.deepEqual(ver([gasto(otro)], '2027-01-04'), [], JSON.stringify(otro));
  }
});

test('los fijos salen por fecha y luego por nombre', () => {
  const fijos = [internet({ nombre: 'Seguro' }), internet(), internet({ nombre: 'Agua', proximo: '2027-01-04' })];
  assert.deepEqual(fijosPendientes(fijos, [], HOY).map(({ fijo }) => fijo.nombre), ['Agua', 'Internet', 'Seguro']);
});

test('un pago tarde no se vuelve a proponer para el mes siguiente', () => {
  const { movimientos, fijos } = pagarFijo(hacer(), internet(), gasto({ fecha: '2027-01-25T10:00' }));
  assert.deepEqual(fijosPendientes(fijos, movimientos, '2027-01-26'), []);
});

test('el formulario de un pago fijo', () => {
  const datos = (extra) => ({ nombre: ' Internet ', monto: '25.000', moneda: 'CRC', proximo: '2027-01-31', cadaMeses: '2', ...extra });
  const { id, ...fijo } = fijoDesde(datos());
  assert.match(id, /^[\w-]{36}$/);
  assert.deepEqual(fijo, { nombre: 'Internet', monto: 2500000, moneda: 'CRC', proximo: '2027-01-31', dia: 31, cadaMeses: 2 });
  assert.equal(saltar(fijo).fijo.proximo, '2027-03-31');
  const febrero = { id, ...fijo, proximo: '2027-02-28' };
  assert.equal(fijoDesde(datos({ proximo: '2027-02-28', monto: '30.000' }), febrero).dia, 31);
  assert.equal(fijoDesde(datos({ proximo: '2027-02-27' }), febrero).dia, 27);
  assert.throws(() => fijoDesde(datos({ nombre: '' })), /nombre/);
  assert.throws(() => fijoDesde(datos({ monto: '0' })), /mayor que cero/);
  assert.throws(() => fijoDesde(datos({ proximo: '' })), /fecha/);
});

test('un pago fijo guarda la categoría que eliges, y la suelta si la quitas', () => {
  const datos = { nombre: 'Casa', monto: '50.000', moneda: 'CRC', proximo: '2027-01-31', cadaMeses: 'quincena' };
  const guardado = fijoDesde({ ...datos, categoriaId: 'casa', subtipoId: 'renta' });
  assert.deepEqual([guardado.categoriaId, guardado.subtipoId], ['casa', 'renta']);
  assert.deepEqual([avanzar(guardado).categoriaId, saltar(guardado).fijo.subtipoId], ['casa', 'renta']);
  assert.equal('subtipoId' in fijoDesde({ ...datos, categoriaId: 'comida' }, guardado), false);
});

test('borrar el pago de un fijo lo deja pendiente otra vez', () => {
  const { movimientos, fijos } = pagarFijo(hacer(), internet({ dia: 31, proximo: '2027-01-31' }), gasto());
  assert.equal(fijos[0].proximo, '2027-02-28');
  const cambios = borrarMovimiento(hacer({ movimientos, fijos }), 'g');
  assert.equal(cambios.fijos[0].proximo, '2027-01-31');
  assert.equal(borrarMovimiento(hacer({ movimientos: [gasto()] }), 'g').fijos, undefined);
});

test('borrar un pago viejo no devuelve el fijo, salvo que estuviera repetido', () => {
  const tras = (proximo, dias, borrado, extra) => {
    const movimientos = dias.map((dia, i) => gasto({ id: `p${i}`, fijoId: 'net', fecha: `${dia}T10:00` }));
    const { fijos } = borrarMovimiento(hacer({ movimientos, fijos: [internet({ id: 'net', dia: 5, proximo, ...extra })] }), `p${borrado}`);
    return fijos?.[0].proximo;
  };
  const tresMeses = ['2026-10-05', '2026-11-05', '2026-12-05'];
  assert.equal(tras('2027-01-05', tresMeses, 0), undefined);
  assert.equal(tras('2027-01-05', tresMeses, 2), '2026-12-05');
  assert.equal(tras('2027-02-05', ['2026-12-05', '2026-12-06'], 0), '2027-01-05');
  assert.equal(tras('2027-01-05', ['2026-10-05', '2026-10-06', '2026-11-05'], 0), '2026-12-05');
  assert.equal(tras('2026-12-05', ['2026-10-05', '2026-11-25'], 0), undefined);
  assert.equal(tras('2027-01-05', ['2026-12-06', '2026-12-06'], 0), '2026-12-05');
  const quincenal = { quincenal: true, dia: 15 };
  assert.equal(tras('2026-12-31', ['2026-11-30', '2026-12-15'], 0, quincenal), undefined);
  assert.equal(tras('2027-01-15', ['2026-12-15', '2026-12-16'], 0, quincenal), '2026-12-31');
  assert.equal(tras('2027-12-31', ['2025-12-30', '2026-11-02'], 0, { cadaMeses: 12, dia: 31 }), undefined);
  const pagos = ['ok', 'ignorado'].map((estado, i) => gasto({ id: `p${i}`, fijoId: 'net', fecha: `2026-12-0${5 + i}T10:00`, estado }));
  assert.equal(borrarMovimiento(hacer({ movimientos: pagos, fijos: [internet({ id: 'net', dia: 5, proximo: '2027-01-05' })] }), 'p0').fijos[0].proximo, '2026-12-05');
});
