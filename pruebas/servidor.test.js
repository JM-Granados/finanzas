import test from 'node:test';
import assert from 'node:assert/strict';
import { cargar, guardarLocal, sincronizar } from '../docs/js/datos.js';
import { SIN_PROCESAR } from '../docs/js/tarjeta.js';
import { almacenFalso } from './almacen-falso.js';
import { servidor } from './servidor-falso.js';

const mov = (extra = {}) => ({
  id: 'm1', actualizado: '2026-12-24T10:00:00.000Z', fecha: '2026-12-24T04:00', tipo: 'gasto', monto: 150000,
  moneda: 'CRC', cuentaId: 'bac', estado: 'ok', ...extra,
});
const enviar = (s, ...movimientos) => s.pedir({ cambios: { movimientos } });

test('lo guardado vuelve igual, con sus tipos', () => {
  const s = servidor();
  const completo = mov({ concepto: '=1+1', comercio: '00123', editado: true, asignacion: [{ fecha: '2026-12-31', monto: 150000 }] });
  assert.deepEqual(enviar(s, completo), { ok: true, revision: 1, cambios: { movimientos: [completo] }, avisos: {} });
  assert.deepEqual(s.pedir({}).cambios.movimientos, [completo]);
});

test('el servidor que ya está publicado guarda una compra sin procesar', () => {
  const s = servidor();
  const compra = mov({ fechaCargo: SIN_PROCESAR });
  assert.deepEqual(enviar(s, compra).cambios.movimientos, [compra]);
  assert.deepEqual(s.pedir({}).cambios.movimientos, [compra]);
});

test('guarda topes, partes, ahorros y pagos automáticos', () => {
  const s = servidor();
  const sello = '2026-12-24T10:00:00.000Z';
  const cambios = {
    categorias: [{
      id: 'transporte', actualizado: sello, nombre: 'Transporte', icono: 'car', color: 'azul', presupuesto: { monto: 500000, alMes: 15 },
      subtipos: [{ id: 'bus', nombre: 'Bus', presupuesto: { monto: 52000, dias: [2, 4] } }],
    }],
    movimientos: [mov({ partes: [{ monto: 100000, tipo: 'de_paso_salida' }, { monto: 50000, tipo: 'gasto', categoriaId: 'casa' }] }), mov({ id: 'm2', tipo: 'ingreso', devuelveId: 'm1' })],
    cuentas: [{ id: 'multi', actualizado: sello, nombre: 'Ahorro', clase: 'ahorro', moneda: 'CRC', saldoInicial: 0, fechaInicial: '2026-12-24', meta: { monto: 100000, fecha: '2027-12-24' } }],
    fijos: [{
      id: 'f1', actualizado: sello, nombre: 'Ahorro', monto: 1000, moneda: 'CRC', dia: 15, cadaMeses: 1, proximo: '2026-12-31', quincenal: true, automatico: true,
      destinoId: 'multi', cuentaId: 'bac', categoriaId: 'casa', subtipoId: 'x', comercio: 'EJEMPLO',
    }],
  };
  assert.deepEqual(s.pedir({ cambios }), { ok: true, revision: 1, cambios, avisos: {} });
  assert.deepEqual(s.pedir({}).cambios, cambios);
  const mala = { ...cambios.categorias[0], subtipos: [{ id: 'bus', nombre: 'Bus', presupuesto: { monto: 520.5 } }] };
  assert.deepEqual(s.pedir({ cambios: { categorias: [mala] } }), { ok: false, error: 'datos', detalle: 'categorias.subtipos' });
});

test('cada dato queda en su columna, como texto', () => {
  const s = servidor();
  enviar(s, mov({ concepto: '=1+1' }));
  const [titulos, fila] = s.hojas.get('movimientos').celdas;
  assert.equal(fila[titulos.indexOf('concepto')], '=1+1');
  assert.equal(fila[titulos.indexOf('monto')], '150000');
  assert.equal(fila[titulos.indexOf('comercio')], '');
});

test('enviar lo mismo dos veces deja una sola fila y no reescribe', () => {
  const s = servidor();
  enviar(s, mov());
  const { escrituras } = s.registro;
  assert.equal(enviar(s, mov()).revision, 1);
  assert.equal(s.registro.escrituras, escrituras);
  assert.equal(s.hojas.get('movimientos').celdas.length, 2);
});

test('gana el cambio más reciente, y quien envió el viejo recibe el nuevo', () => {
  const s = servidor();
  const nuevo = mov({ monto: 2, actualizado: '2026-12-24T11:00:00.000Z' });
  enviar(s, nuevo);
  const respuesta = s.pedir({ desde: 1, cambios: { movimientos: [mov({ monto: 1 })] } });
  assert.deepEqual(respuesta, { ok: true, revision: 1, cambios: { movimientos: [nuevo] }, avisos: {} });
});

test('dos versiones del mismo movimiento en un envío dejan la más reciente', () => {
  const s = servidor();
  const nuevo = mov({ monto: 2, actualizado: '2026-12-24T11:00:00.000Z' });
  assert.deepEqual(enviar(s, nuevo, mov({ monto: 1 })).cambios.movimientos, [nuevo]);
});

test('lo borrado se conserva como borrado', () => {
  const s = servidor();
  enviar(s, mov());
  const borrado = mov({ borrado: true, actualizado: '2026-12-24T11:00:00.000Z' });
  enviar(s, borrado);
  assert.deepEqual(s.pedir({}).cambios.movimientos, [borrado]);
});

test('solo devuelve lo que cambió desde la última revisión', () => {
  const s = servidor();
  enviar(s, mov());
  const otro = mov({ id: 'm2' });
  assert.equal(enviar(s, otro).revision, 2);
  assert.deepEqual(s.pedir({ desde: 1 }), { ok: true, revision: 2, cambios: { movimientos: [otro] }, avisos: {} });
  assert.deepEqual(s.pedir({ desde: 2 }), { ok: true, revision: 2, cambios: {}, avisos: {} });
});

test('si el teléfono viene de otra hoja, recibe todo', () => {
  const s = servidor();
  enviar(s, mov());
  assert.deepEqual(s.pedir({ desde: 500 }), { ok: true, revision: 1, cambios: { movimientos: [mov()] }, avisos: {} });
});

test('guarda varias tablas con más de mil filas', () => {
  const s = servidor();
  const movimientos = Array.from({ length: 1500 }, (_, i) => mov({ id: `m${i}` }));
  const categorias = [{ id: 'c', actualizado: mov().actualizado, nombre: 'Transporte', subtipos: [{ id: 'u', nombre: 'Uber' }] }];
  const r = s.pedir({ cambios: { movimientos, categorias } });
  assert.equal(r.cambios.movimientos.length, 1500);
  assert.deepEqual(r.cambios.categorias, categorias);
});

test('acepta columnas nuevas sin perder las filas anteriores', () => {
  const s = servidor();
  enviar(s, mov({ concepto: 'bus' }));
  const { celdas } = s.hojas.get('movimientos');
  const quitar = celdas[0].indexOf('descripcion');
  celdas.forEach((fila) => fila.splice(quitar, 1));
  const otro = mov({ id: 'm2', descripcion: 'Al aeropuerto' });
  enviar(s, otro);
  assert.deepEqual(s.pedir({}).cambios.movimientos, [mov({ concepto: 'bus' }), otro]);
});

test('rechaza datos inválidos sin escribir nada', () => {
  const malos = {
    'tabla desconocida': { cambios: { otra: [mov()] } },
    'nombre especial': { cambios: { constructor: [mov()] } },
    'monto con decimales': { cambios: { movimientos: [mov({ monto: 1.5 })] } },
    'monto negativo': { cambios: { movimientos: [mov({ monto: -1 })] } },
    'monto como texto': { cambios: { movimientos: [mov({ monto: '100' })] } },
    'monto interno': { cambios: { movimientos: [mov({ asignacion: [{ fecha: '2026-12-31', monto: 0.5 }] })] } },
    'tipo desconocido': { cambios: { movimientos: [mov({ tipo: 'otro' })] } },
    'moneda desconocida': { cambios: { movimientos: [mov({ moneda: 'EUR' })] } },
    'fecha inválida': { cambios: { movimientos: [mov({ fecha: '24/12/2026' })] } },
    'falta la fecha': { cambios: { movimientos: [mov({ fecha: undefined })] } },
    'campo desconocido': { cambios: { movimientos: [mov({ recibido: 9 })] } },
    'sin id': { cambios: { movimientos: [mov({ id: '' })] } },
    'sin hora de cambio': { cambios: { movimientos: [mov({ actualizado: 'ayer' })] } },
    'texto enorme': { cambios: { movimientos: [mov({ concepto: 'x'.repeat(50001) })] } },
    'uno bueno y uno malo': { cambios: { movimientos: [mov(), mov({ id: 'm2', monto: 1.5 })] } },
    'lista que no es lista': { cambios: { movimientos: mov() } },
    'nulo en la lista': { cambios: { movimientos: [null] } },
    'cambios nulos': { cambios: null },
    'desde inválido': { desde: 'x' },
  };
  for (const [nombre, datos] of Object.entries(malos)) {
    const s = servidor();
    const respuesta = s.pedir(datos);
    assert.deepEqual([respuesta.ok, respuesta.error], [false, 'datos'], nombre);
    assert.equal(s.registro.escrituras, 0, nombre);
    assert.equal(s.hojas.size, 0, nombre);
  }
});

test('un dato malo no frena a los buenos cuando el teléfono lo sabe manejar', () => {
  const s = servidor();
  const malo = mov({ id: 'malo', monto: 1.5 });
  const cambios = { movimientos: [mov(), malo, mov({ id: 'm3' })], otra: [{ id: 'x' }], cuentas: [null] };
  const respuesta = s.pedir({ cambios, parcial: true });
  assert.equal(respuesta.ok, true);
  assert.deepEqual(respuesta.rechazados, [
    { tabla: 'movimientos', id: 'malo', detalle: 'movimientos.monto' }, { tabla: 'otra', id: 'x', detalle: 'otra' }, { tabla: 'cuentas', detalle: 'cuentas' },
  ]);
  assert.deepEqual(s.pedir({}).cambios, { movimientos: [mov(), mov({ id: 'm3' })] });
  assert.equal(s.pedir({ cambios: { movimientos: mov() }, parcial: true }).error, 'datos');
  assert.deepEqual(s.pedir({ cambios: { movimientos: [malo] } }), { ok: false, error: 'datos', detalle: 'movimientos.monto' });
  assert.equal('rechazados' in s.pedir({ cambios: { movimientos: [mov({ id: 'm4' })] }, parcial: true }), false);
});

test('sin la clave no se lee ni se escribe', () => {
  const s = servidor();
  assert.deepEqual(s.pedir({ clave: 'x', cambios: { movimientos: [mov()] } }), { ok: false, error: 'clave' });
  assert.deepEqual([s.registro.candados, s.hojas.size], [0, 0]);
});

test('siempre suelta el candado, aunque falle', () => {
  const s = servidor();
  enviar(s, mov());
  s.hojas.get('movimientos').getDataRange = () => { throw new Error('Google falló'); };
  assert.equal(enviar(s, mov({ id: 'm2' })).error, 'interno');
  assert.equal(s.registro.abiertos, 0);
});

test('la app y la hoja se entienden: dos teléfonos terminan iguales', async () => {
  const s = servidor();
  const uno = almacenFalso();
  const dos = almacenFalso();
  const sincronizarCon = async (almacen) => assert.equal((await sincronizar({
    almacen,
    enviar: async (datos) => {
      const respuesta = s.pedir(datos);
      if (!respuesta.ok) throw new Error(`${respuesta.error} ${respuesta.detalle}`);
      return respuesta;
    },
  })).error, undefined);
  const { id, actualizado, ...nuevo } = mov();
  await guardarLocal({
    cuentas: [
      { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: -500, fechaInicial: '2026-12-24T08:00', ultimos4: ['0000'], cuadrado: '2026-12-24' },
      { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-24T08:00', limite: { monto: 60000, moneda: 'USD' }, deudaInicial: [{ monto: 100, moneda: 'CRC', corte: '2026-12-28' }] },
    ],
    movimientos: [nuevo],
    planes: [{ cuentaId: 'visa', comercio: 'Tienda', total: 31456789, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }],
    deudas: [{ clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 100, fecha: '2026-12-24T08:00', cuota: 10, diaPago: 5, proximo: '2027-01-05', tasaAnual: 12.5 }],
    fijos: [{ nombre: 'Internet', monto: 100, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05' }],
    apartados: [{ fijoId: 'f', nombre: 'Internet', monto: 100, moneda: 'CRC', estado: 'activo' }, { id: 'navidad-2026', nombre: 'Navidad', monto: 0, moneda: 'CRC', fecha: '2026-12-24', estado: 'liberado' }],
    categorias: [{ nombre: 'Transporte', subtipos: [{ id: 'bus', nombre: 'Bus' }] }],
    config: [{ id: 'config', quincena: { monto: 40000, moneda: 'CRC', cuentaId: 'bac', ideal: 5000, minimo: 2000 }, feriados: ['01-01'], tasaRef: 442.75, palabras: {}, reglasCategoria: {}, noSonFijos: ['tienda-ejemplo'], digitosAjenos: ['9999'] }],
  }, uno);
  await sincronizarCon(uno);
  await sincronizarCon(dos);
  const [original] = (await cargar(dos)).movimientos;
  await guardarLocal({ movimientos: [{ ...original, monto: 1, editado: true }] }, dos);
  await guardarLocal({ movimientos: [{ ...nuevo, monto: 2 }] }, uno);
  for (const almacen of [uno, dos, uno]) await sincronizarCon(almacen);
  const sinHora = async (almacen) => {
    const { sincronizado, ...estado } = await cargar(almacen);
    for (const lista of Object.values(estado)) if (Array.isArray(lista)) lista.sort((a, b) => a.id.localeCompare(b.id));
    return estado;
  };
  const final = await sinHora(uno);
  assert.deepEqual(final, await sinHora(dos));
  assert.deepEqual(final.movimientos.map(({ monto }) => monto).sort(), [1, 2]);
  assert.equal(final.config.tasaRef, 442.75);
  assert.deepEqual(final.config.quincena, { monto: 40000, moneda: 'CRC', cuentaId: 'bac', ideal: 5000, minimo: 2000 });
  assert.deepEqual(final.config.noSonFijos, ['tienda-ejemplo']);
  assert.deepEqual(final.config.digitosAjenos, ['9999']);
  assert.equal(final.pendientes, 0);
});

test('un texto que parece fórmula se guarda como texto', () => {
  const s = servidor();
  const textos = ['=1+1', '+1+1', '-1+1', '=IMPORTXML("x")', "'hola", '+506', '00123'];
  const movimientos = textos.map((concepto, i) => mov({ id: `m${i}`, concepto }));
  s.pedir({ cambios: { movimientos } });
  assert.deepEqual(s.pedir({}).cambios.movimientos.map(({ concepto }) => concepto), textos);
});

test('el servidor guarda si un cobro fue automático', () => {
  const s = servidor();
  s.pedir({ cambios: { movimientos: [mov({ id: 'auto', automatico: true })] } });
  assert.equal(s.pedir({}).cambios.movimientos[0].automatico, true);
});

test('el servidor guarda para qué fecha es una compra', () => {
  const s = servidor();
  s.pedir({ cambios: { movimientos: [mov({ apartadoId: 'navidad-2026' })] } });
  assert.equal(s.pedir({}).cambios.movimientos[0].apartadoId, 'navidad-2026');
});
