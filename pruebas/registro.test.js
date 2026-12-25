import test from 'node:test';
import assert from 'node:assert/strict';
import { ahora } from '../docs/js/fechas.js';
import {
  borrarCategoria, borrarMovimiento, categoriasDe, categoriaDesde, comerciosDe, cuentaDesde, guardarCategoria, guardarComercios, leerMonto, movimientoDesde, planDesde, quincenaConfirmada,
  reglasIniciales,
} from '../docs/js/registro.js';

const HOY = '2026-12-10';
const bac = { id: 'bac', clase: 'debito', moneda: 'CRC', saldoInicial: 100000, fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const estado = (extra = {}) => ({
  cuentas: [bac, visa], movimientos: [], planes: [], apartados: [],
  config: { quincena: { monto: 100000, moneda: 'CRC', cuentaId: 'bac' }, feriados: [], tasaRef: 500 }, ...extra,
});
const datos = (extra = {}) => ({ tipo: 'gasto', fecha: '2026-12-10T12:00', monto: 1000, moneda: 'CRC', cuentaId: 'bac', ...extra });
const uno = (cambios) => cambios.movimientos[0];

test('acepta los montos como los escribe el teclado del iPhone', () => {
  assert.equal(leerMonto('15000'), 1500000);
  assert.equal(leerMonto('15.000'), 1500000);
  assert.equal(leerMonto('15,50'), 1550);
  assert.equal(leerMonto('292.678,99'), 29267899);
  assert.equal(leerMonto('292,678.99'), 29267899);
  for (const malo of ['', '-1', 'abc', '1,2,3']) assert.throws(() => leerMonto(malo), /monto/, malo);
});

test('la hora de Costa Rica no depende del teléfono', () => {
  assert.equal(ahora(new Date('2026-12-25T05:30:00Z')), '2026-12-24T23:30');
});

test('un gasto de débito se guarda tal cual, con un id', () => {
  const m = uno(movimientoDesde(estado(), datos({ categoriaId: 'comida', subtipoId: 'antojos', descripcion: 'café' }), HOY));
  assert.match(m.id, /^[\w-]{36}$/);
  assert.deepEqual([m.estado, m.origen, m.descripcion, m.asignacion, m.planId], ['ok', 'manual', 'café', undefined, undefined]);
});

test('una compra a crédito que cabe se resta hoy; si no cabe, se reparte', () => {
  const cabe = uno(movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 100000 }), HOY));
  assert.deepEqual(cabe.asignacion, [{ fecha: HOY, monto: 100000 }]);
  const grande = uno(movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 300000 }), HOY));
  assert.deepEqual(grande.asignacion.map(({ fecha }) => fecha), ['2026-12-15', '2026-12-31']);
  const usd = uno(movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 300, moneda: 'USD' }), HOY));
  assert.deepEqual(usd.asignacion, [{ fecha: '2026-12-15', monto: 150 }, { fecha: '2026-12-31', monto: 150 }]);
});

test('una compra a cuotas crea su plan al mismo tiempo', () => {
  const r = movimientoDesde(estado(), datos({ cuentaId: 'visa', monto: 60000, cuotas: 6, descripcion: 'Tele' }), HOY);
  const [plan] = r.planes;
  assert.equal(uno(r).planId, plan.id);
  assert.equal(uno(r).asignacion, undefined);
  assert.deepEqual([plan.total, plan.plazo, plan.primerCorte, plan.cuotasPagadas, plan.cuentaId], [60000, 6, '2026-12-28', 0, 'visa']);
});

test('pagar la tarjeta es un traslado; en otra moneda pide lo debitado', () => {
  const crc = uno(movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'visa', monto: 5000 }), HOY));
  assert.deepEqual([crc.cuentaId, crc.destinoId, crc.monto, crc.montoDestino], ['bac', 'visa', 5000, undefined]);
  const usd = uno(movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'visa', monto: 100, moneda: 'USD', montoCuenta: 51000 }), HOY));
  assert.deepEqual([usd.monto, usd.moneda, usd.montoDestino, usd.monedaDestino], [51000, 'CRC', 100, 'USD']);
  assert.throws(() => movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'visa', moneda: 'USD' }), HOY), /CRC/);
});

test('un gasto en otra moneda desde débito pide lo cobrado', () => {
  assert.throws(() => movimientoDesde(estado(), datos({ moneda: 'USD' }), HOY), /CRC/);
  assert.equal(uno(movimientoDesde(estado(), datos({ moneda: 'USD', montoCuenta: 510000 }), HOY)).montoCuenta, 510000);
});

test('rechaza lo incompleto', () => {
  assert.throws(() => movimientoDesde(estado(), datos({ monto: 0 }), HOY), /monto/);
  assert.throws(() => movimientoDesde(estado(), datos({ cuentaId: 'x' }), HOY), /cuenta/);
  assert.throws(() => movimientoDesde(estado(), datos({ fecha: '' }), HOY), /fecha/);
  assert.throws(() => movimientoDesde(estado(), datos({ tipo: 'traslado', destinoId: 'bac' }), HOY), /destino/);
});

test('editar conserva lo que no cambiaste y marca editado', () => {
  const previo = { ...datos({ cuentaId: 'visa' }), id: 'm1', estado: 'por_revisar', origen: 'bac', comercio: 'Tienda', corte: '2027-01-28', asignacion: [{ fecha: '2026-12-31', monto: 1000 }] };
  const m = uno(movimientoDesde(estado({ movimientos: [previo] }), datos({ id: 'm1', cuentaId: 'visa', descripcion: 'x' }), HOY));
  assert.deepEqual([m.id, m.origen, m.comercio, m.corte, m.editado, m.estado], ['m1', 'bac', 'Tienda', '2027-01-28', true, 'ok']);
  assert.deepEqual(m.asignacion, previo.asignacion);
  const otro = uno(movimientoDesde(estado({ movimientos: [previo] }), datos({ id: 'm1', cuentaId: 'visa', monto: 2000 }), HOY));
  assert.deepEqual(otro.asignacion, [{ fecha: HOY, monto: 2000 }]);
});

test('editar una compra a cuotas actualiza el total del plan', () => {
  const e = estado();
  const creado = movimientoDesde(e, datos({ cuentaId: 'visa', monto: 60000, cuotas: 6 }), HOY);
  const r = movimientoDesde({ ...e, movimientos: creado.movimientos, planes: creado.planes },
    datos({ id: uno(creado).id, cuentaId: 'visa', monto: 72000 }), HOY);
  assert.deepEqual([r.planes[0].id, r.planes[0].total, uno(r).planId], [creado.planes[0].id, 72000, creado.planes[0].id]);
});

test('borrar una compra a cuotas borra también su plan', () => {
  const e = estado();
  const creado = movimientoDesde(e, datos({ cuentaId: 'visa', monto: 60000, cuotas: 6 }), HOY);
  const r = borrarMovimiento({ ...e, movimientos: creado.movimientos, planes: creado.planes }, uno(creado).id);
  assert.equal(uno(r).borrado, true);
  assert.equal(r.planes[0].borrado, true);
});

test('confirmar la quincena crea un solo ingreso con su fecha de pago', () => {
  const m = quincenaConfirmada(estado(), '2026-12-15', '2026-12-15T09:00');
  assert.deepEqual([m.tipo, m.monto, m.cuentaId, m.quincena, m.categoriaId], ['ingreso', 100000, 'bac', '2026-12-15', 'ingresos']);
});

test('la deuda inicial de la tarjeta queda en el corte cerrado y en el abierto', () => {
  const c = cuentaDesde({ nombre: 'Visa', clase: 'credito', diaCorte: '28', diaPago: '11', limite: '1,000,000', limiteMoneda: 'CRC', cerradoCRC: '5000', abiertoUSD: '10' }, undefined, '2026-12-10T10:00');
  assert.deepEqual(c.deudaInicial, [{ monto: 500000, moneda: 'CRC', corte: '2026-11-28' }, { monto: 1000, moneda: 'USD', corte: '2026-12-28' }]);
  assert.deepEqual([c.diaCorte, c.diaPago, c.fechaInicial, c.limite], [28, 11, '2026-12-10T10:00', { monto: 100000000, moneda: 'CRC' }]);
});

test('editar una cuenta no mueve su fecha inicial', () => {
  const c = cuentaDesde({ nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldo: '1000' }, bac, '2026-12-10T10:00');
  assert.deepEqual([c.id, c.fechaInicial, c.saldoInicial], ['bac', bac.fechaInicial, 100000]);
  assert.throws(() => cuentaDesde({ nombre: ' ', clase: 'debito', saldo: '1' }, undefined, '2026-12-10T10:00'), /nombre/);
});

test('un plan ya empezado calcula su primer corte', () => {
  const p = planDesde({ comercio: 'Tienda', total: '600', moneda: 'USD', plazo: '6', pagadas: '2', proximo: 'abierto' }, visa, HOY);
  assert.deepEqual([p.total, p.plazo, p.cuotasPagadas, p.primerCorte, p.cuentaId], [60000, 6, 2, '2026-10-28', 'visa']);
  assert.throws(() => planDesde({ total: '1', plazo: '6', pagadas: '6' }, visa, HOY), /cuotas/);
});

test('las categorías iniciales aparecen hasta que guardas las tuyas', () => {
  const iniciales = categoriasDe([]);
  assert.ok(iniciales.find(({ id }) => id === 'transporte').subtipos.some(({ id }) => id === 'uber'));
  assert.equal(categoriasDe([{ id: 'x', nombre: 'X', subtipos: [] }]).length, 1);
});

const TRANSPORTE = { id: 'transporte', nombre: 'Transporte', subtipos: [{ id: 'uber', nombre: 'Uber' }, { id: 'bus', nombre: 'Bus' }] };

test('una categoría guarda su aspecto y sus tipos, y renombrar un tipo conserva su identificador', () => {
  const c = categoriaDesde(TRANSPORTE, {
    nombre: ' Movilidad ', icono: 'bus', color: 'verde',
    tipos: [{ id: 'uber', nombre: 'Uber', monto: '10.000' }, { id: 'bus', nombre: 'Autobús', monto: '520', dias: [2, 4] }, { nombre: 'Taxi' }, { nombre: ' ' }],
  });
  const [, , taxi, ...resto] = c.subtipos;
  assert.equal(resto.length, 0);
  assert.ok(taxi.id);
  assert.deepEqual(c, {
    id: 'transporte', nombre: 'Movilidad', icono: 'bus', color: 'verde',
    subtipos: [{ id: 'uber', nombre: 'Uber', presupuesto: { monto: 1000000 } }, { id: 'bus', nombre: 'Autobús', presupuesto: { monto: 52000, dias: [2, 4] } }, { id: taxi.id, nombre: 'Taxi' }],
  });
});

test('el tope de toda la categoría se guarda solo si ningún tipo tiene uno', () => {
  const con = (tipos) => categoriaDesde(undefined, { nombre: 'Mascotas', monto: '5000', tipos }).presupuesto;
  assert.deepEqual(con([{ nombre: 'Comida' }]), { monto: 500000 });
  assert.equal(con([{ nombre: 'Comida', monto: '100' }]), undefined);
});

test('un monto puede ser de una vez al mes, en un tipo o en toda la categoría', () => {
  const c = categoriaDesde(undefined, { nombre: 'Casa', tipos: [{ nombre: 'Internet', monto: '25.000', alMes: 15 }] });
  assert.deepEqual(c.subtipos[0].presupuesto, { monto: 2500000, alMes: 15 });
  assert.deepEqual(categoriaDesde(undefined, { nombre: 'Casa', monto: '25.000', alMes: 30, tipos: [] }).presupuesto, { monto: 2500000, alMes: 30 });
  assert.equal(categoriaDesde(undefined, { nombre: 'Casa', tipos: [] }).presupuesto, undefined);
  assert.throws(() => categoriaDesde(undefined, { nombre: 'Casa', monto: '', tipos: [] }), /monto de Casa/);
});

test('una categoría incompleta dice qué falta', () => {
  const crear = (extra) => () => categoriaDesde(undefined, { nombre: 'Mascotas', tipos: [], ...extra });
  assert.throws(crear({ nombre: ' ' }), /nombre de la categoría/);
  assert.throws(crear({ tipos: [{ nombre: '', monto: '500' }] }), /nombre del tipo/);
  assert.throws(crear({ tipos: [{ id: 'x', nombre: '' }] }), /nombre del tipo/);
  assert.throws(crear({ tipos: [{ nombre: 'Bus', monto: '520', dias: [] }] }), /días de Bus/);
  assert.throws(crear({ tipos: [{ nombre: 'Bus', monto: '0' }] }), /monto de Bus/);
  assert.throws(crear({ tipos: [{ nombre: 'Bus', monto: '' }] }), /monto de Bus/);
});

test('borrar una categoría pasa sus movimientos y reglas a otra', () => {
  const mascotas = { id: 'mascotas', nombre: 'Mascotas', subtipos: [{ id: 'comida-perro', nombre: 'Comida' }] };
  const movimientos = [
    { id: 'a', tipo: 'gasto', categoriaId: 'mascotas', subtipoId: 'comida-perro' }, { id: 'b', tipo: 'gasto', categoriaId: 'transporte', subtipoId: 'uber' },
  ];
  const config = { id: 'config', reglasCategoria: { VETE: { categoriaId: 'mascotas', subtipoId: 'comida-perro' }, DIDI: { categoriaId: 'transporte' } }, palabras: { perro: { accion: 'gasto', categoriaId: 'mascotas' } } };
  const conUso = { ...estado({ movimientos }), categorias: [TRANSPORTE, mascotas], config };
  assert.throws(() => borrarCategoria(conUso, 'mascotas'), /A cuál categoría/);
  assert.deepEqual(borrarCategoria(conUso, 'mascotas', 'transporte'), {
    categorias: [{ ...mascotas, borrado: true }],
    movimientos: [{ id: 'a', tipo: 'gasto', categoriaId: 'transporte' }],
    config: [{ id: 'config', reglasCategoria: { VETE: { categoriaId: 'transporte' }, DIDI: { categoriaId: 'transporte' } }, palabras: { perro: { accion: 'gasto', categoriaId: 'transporte' } } }],
  });
  assert.throws(() => borrarCategoria(conUso, 'transporte', 'mascotas'), /lector de correos/);
});

test('borrar o cambiar una categoría de fábrica guarda también las demás', () => {
  const vacio = { ...estado(), categorias: [] };
  const { categorias, movimientos } = borrarCategoria(vacio, 'salud');
  assert.equal(categorias.length, categoriasDe([]).length);
  assert.deepEqual(categorias.filter(({ borrado }) => borrado).map(({ id }) => id), ['salud']);
  assert.equal(movimientos, undefined);
  assert.equal(guardarCategoria(vacio, { id: 'nueva', nombre: 'Nueva', subtipos: [] }).categorias.length, categoriasDe([]).length + 1);
  assert.deepEqual(guardarCategoria({ ...vacio, categorias: [TRANSPORTE] }, TRANSPORTE), { categorias: [TRANSPORTE] });
});

test('la primera cuenta trae comercios conocidos, solo una vez y solo en categorías que existen', () => {
  const vacio = { ...estado(), cuentas: [], categorias: [], config: { feriados: [] } };
  const { config: [{ id, feriados, reglasCategoria }] } = reglasIniciales(vacio);
  assert.deepEqual([id, feriados], ['config', []]);
  const nombres = Object.keys(reglasCategoria);
  const conocida = ({ categoriaId, subtipoId }) => categoriasDe([]).some((c) => c.id === categoriaId && (!subtipoId || c.subtipos.some((s) => s.id === subtipoId)));
  for (const nombre of nombres) assert.ok(conocida(reglasCategoria[nombre]), nombre);
  assert.equal(new Set(nombres.map((nombre) => nombre.toLowerCase())).size, nombres.length);
  assert.deepEqual(reglasCategoria.Walmart, { categoriaId: 'comida', subtipoId: 'supermercado' });
  assert.deepEqual(reglasIniciales({ ...vacio, cuentas: [visa] }), {});
  assert.deepEqual(reglasIniciales({ ...vacio, config: { reglasCategoria: {} } }), {});
  const propias = reglasIniciales({ ...vacio, categorias: [{ id: 'comida', nombre: 'Comida', subtipos: [] }] }).config[0].reglasCategoria;
  assert.deepEqual([propias.Walmart, propias.Netflix], [{ categoriaId: 'comida' }, undefined]);
});

test('los comercios de un tipo se ven, se agregan y se quitan sin tocar los demás', () => {
  const reglasCategoria = {
    'SUPER EJEMPLO': { categoriaId: 'mascotas', subtipoId: 'perro' }, 'VETE, S.A.': { categoriaId: 'mascotas', subtipoId: 'perro' },
    General: { categoriaId: 'mascotas' }, Ajena: { categoriaId: 'comida' }, Suelta: { categoriaId: 'mascotas', subtipoId: 'gato' },
  };
  const con = { config: { tasaRef: 500, reglasCategoria } };
  assert.equal(comerciosDe(con, 'mascotas', 'perro'), 'SUPER EJEMPLO, VETE S.A.');
  assert.equal(comerciosDe(con, 'mascotas'), 'General');
  assert.equal(comerciosDe({ config: {} }, 'mascotas'), '');
  const mascotas = { id: 'mascotas', nombre: 'Mascotas', subtipos: [{ id: 'perro', nombre: 'Perro' }, { id: 'nuevo', nombre: 'Pez' }] };
  const guardar = (...tipos) => guardarComercios(con, mascotas, tipos);
  assert.deepEqual(guardar({ comercios: 'General' }, { id: 'perro', nombre: 'Can', comercios: 'VETE S.A.,  AJENA, , ***' }, { nombre: ' Pez ', comercios: 'Acuario' }), {
    config: [{ id: 'config', tasaRef: 500, reglasCategoria: {
      Suelta: { categoriaId: 'mascotas', subtipoId: 'gato' }, General: { categoriaId: 'mascotas' },
      'VETE S.A.': { categoriaId: 'mascotas', subtipoId: 'perro' }, AJENA: { categoriaId: 'mascotas', subtipoId: 'perro' }, Acuario: { categoriaId: 'mascotas', subtipoId: 'nuevo' },
    } }],
  });
  assert.deepEqual(guardarComercios({ config: {} }, mascotas, [{ comercios: ' ' }]), {});
  assert.deepEqual(guardar({ comercios: 'General' }), {});
  assert.throws(() => categoriaDesde(undefined, { nombre: 'Mascotas', tipos: [{ nombre: '', comercios: 'Acuario' }] }), /nombre del tipo/);
});

test('los últimos 4 dígitos se escriben seguidos o separados', () => {
  const con = (ultimos4, previa) => cuentaDesde({ nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldo: '0', ultimos4 }, previa, '2026-12-24T08:00').ultimos4;
  assert.deepEqual(con('11112222'), ['1111', '2222']);
  assert.deepEqual(con('1111, 2222'), ['1111', '2222']);
  assert.deepEqual(con(''), []);
  assert.deepEqual(con(undefined, { ultimos4: ['3333'] }), ['3333']);
  assert.throws(() => con('111'), /4 dígitos/);
});
