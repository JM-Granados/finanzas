import test from 'node:test';
import assert from 'node:assert/strict';
import { cargar, guardarLocal, sincronizar } from '../docs/js/datos.js';
import { almacenFalso } from './almacen-falso.js';
import { cargarServidor } from './cargar.js';

const CLAVE = 'a'.repeat(64);

const comoGoogle = (valor) => {
  if (valor.startsWith("'")) return valor.slice(1);
  return /^[=+-]/.test(valor) && /\d[+*\/-]\d/.test(valor.slice(1)) ? '#formula' : valor;
};

function hojaFalsa(registro) {
  let filas = 1000;
  let columnas = 26;
  const celdas = [];
  const formatos = new Set();
  return {
    celdas,
    getMaxRows: () => filas,
    getMaxColumns: () => columnas,
    insertRowsAfter: (_, n) => { filas += n; },
    insertColumnsAfter: (_, n) => { columnas += n; },
    getDataRange: () => ({ getDisplayValues: () => (celdas.length ? celdas.map((fila) => [...fila]) : [['']]) }),
    getRange(fila, columna, alto, ancho) {
      assert.ok(fila + alto - 1 <= filas && columna + ancho - 1 <= columnas, 'rango fuera de la hoja');
      return {
        setNumberFormat(formato) { formatos.add(`${formato} ${alto}x${ancho}`); return this; },
        setValues(valores) {
          assert.ok(formatos.has(`@ ${alto}x${ancho}`), 'falta el formato de texto');
          assert.equal(valores.length, alto);
          registro.escrituras += 1;
          valores.forEach((valoresFila, i) => {
            assert.equal(valoresFila.length, ancho);
            assert.ok(valoresFila.every((v) => typeof v === 'string'));
            celdas[fila - 1 + i] = valoresFila.map(comoGoogle);
          });
          return this;
        },
      };
    },
  };
}

function servidor() {
  const propiedades = new Map([['clave', CLAVE]]);
  const hojas = new Map();
  const registro = { escrituras: 0, candados: 0, abiertos: 0 };
  const contexto = cargarServidor(['api.js', 'correos.js', 'hoja.js'], {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => propiedades.get(k) ?? null,
      setProperty: (k, v) => propiedades.set(k, String(v)),
    }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (texto) => ({ texto, setMimeType() { return this; } }) },
    LockService: { getScriptLock: () => ({
      waitLock() { registro.candados += 1; registro.abiertos += 1; },
      releaseLock() { registro.abiertos -= 1; },
    }) },
    SpreadsheetApp: {
      flush() { assert.equal(registro.abiertos, 1, 'se guarda antes de soltar el candado'); },
      getActive: () => ({
        getSheetByName: (nombre) => hojas.get(nombre) ?? null,
        insertSheet(nombre) { hojas.set(nombre, hojaFalsa(registro)); return hojas.get(nombre); },
      }),
    },
  });
  const pedir = (datos) => JSON.parse(contexto.doPost({
    postData: { contents: JSON.stringify({ clave: CLAVE, accion: 'sincronizar', desde: 0, cambios: {}, ...datos }) },
  }).texto);
  return { contexto, pedir, hojas, registro, propiedades };
}

const mov = (extra = {}) => ({
  id: 'm1', actualizado: '2026-12-24T10:00:00.000Z', fecha: '2026-12-24T04:00', tipo: 'gasto', monto: 150000,
  moneda: 'CRC', cuentaId: 'bac', estado: 'ok', ...extra,
});
const enviar = (s, ...movimientos) => s.pedir({ cambios: { movimientos } });

test('lo guardado vuelve igual, con sus tipos', () => {
  const s = servidor();
  const completo = mov({ concepto: '=1+1', comercio: '00123', editado: true, asignacion: [{ fecha: '2026-12-31', monto: 150000 }] });
  assert.deepEqual(enviar(s, completo), { ok: true, revision: 1, cambios: { movimientos: [completo] } });
  assert.deepEqual(s.pedir({}).cambios.movimientos, [completo]);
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
  assert.deepEqual(respuesta, { ok: true, revision: 1, cambios: { movimientos: [nuevo] } });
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
  assert.deepEqual(s.pedir({ desde: 1 }), { ok: true, revision: 2, cambios: { movimientos: [otro] } });
  assert.deepEqual(s.pedir({ desde: 2 }), { ok: true, revision: 2, cambios: {} });
});

test('si el teléfono viene de otra hoja, recibe todo', () => {
  const s = servidor();
  enviar(s, mov());
  assert.deepEqual(s.pedir({ desde: 500 }), { ok: true, revision: 1, cambios: { movimientos: [mov()] } });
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
    planes: [{ cuentaId: 'visa', comercio: 'Tienda', total: 29267899, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }],
    deudas: [{ clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 100, cuota: 10, diaPago: 5, tasaAnual: 12.5 }],
    fijos: [{ nombre: 'Internet', monto: 100, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05' }],
    apartados: [{ monto: 100, moneda: 'CRC', estado: 'activo' }],
    categorias: [{ nombre: 'Transporte', subtipos: [{ id: 'bus', nombre: 'Bus' }] }],
    config: [{ id: 'config', quincena: { monto: 40000, moneda: 'CRC', cuentaId: 'bac' }, feriados: ['01-01'], tasaRef: 442.75, umbralTasaCero: 5000000, palabras: {}, reglasCategoria: {} }],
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
  assert.equal(final.pendientes, 0);
});

test('un texto que parece fórmula se guarda como texto', () => {
  const s = servidor();
  const textos = ['=1+1', '+1+1', '-1+1', '=IMPORTXML("x")', "'hola", '+506', '00123'];
  const movimientos = textos.map((concepto, i) => mov({ id: `m${i}`, concepto }));
  s.pedir({ cambios: { movimientos } });
  assert.deepEqual(s.pedir({}).cambios.movimientos.map(({ concepto }) => concepto), textos);
});
