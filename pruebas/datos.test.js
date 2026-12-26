import test from 'node:test';
import assert from 'node:assert/strict';
import { cargar, completar, guardarLocal, llamar, sincronizar, validarConexion } from '../docs/js/datos.js';
import { almacenFalso } from './almacen-falso.js';

const conexion = { direccion: 'https://script.google.com/macros/s/ABC_def-1/exec', clave: 'b'.repeat(64) };

test('valida dirección y clave, y limpia espacios al pegar', () => {
  assert.deepEqual(validarConexion(` ${conexion.direccion}\n`, ` ${conexion.clave} `), conexion);
  assert.throws(() => validarConexion('https://ejemplo.com/exec', conexion.clave), /dirección/);
  assert.throws(() => validarConexion(conexion.direccion.replace('/exec', '/dev'), conexion.clave), /dirección/);
  assert.throws(() => validarConexion(conexion.direccion, 'corta'), /clave/);
});

test('envía la clave en el cuerpo, como texto, y nunca en la dirección', async () => {
  let vista;
  const red = async (url, opciones) => {
    vista = { url, opciones };
    return new Response('{"ok":true,"ahora":"x"}');
  };
  assert.equal((await llamar('ping', {}, conexion, red)).ahora, 'x');
  assert.equal(vista.url, conexion.direccion);
  assert.match(vista.opciones.headers['Content-Type'], /^text\/plain/);
  assert.deepEqual(JSON.parse(vista.opciones.body), { clave: conexion.clave, accion: 'ping' });
});

test('explica los errores', async () => {
  const con = (texto) => async () => new Response(texto);
  await assert.rejects(llamar('ping', {}, conexion, con('{"ok":false,"error":"clave"}')), /clave/);
  await assert.rejects(llamar('ping', {}, conexion, con('<html>')), /no respondió como se esperaba/);
  await assert.rejects(llamar('ping', {}, conexion, async () => { throw new TypeError('x'); }), /conectar/);
});

test('dice qué dato rechazó el servidor', async () => {
  const red = async () => new Response('{"ok":false,"error":"datos","detalle":"movimientos.monto"}');
  await assert.rejects(llamar('sincronizar', {}, conexion, red), /movimientos\.monto/);
});

function servidorFalso() {
  const guardados = new Map();
  const vistos = [];
  let revision = 0;
  return {
    guardados,
    vistos,
    async enviar({ desde, cambios }) {
      vistos.push(structuredClone({ desde, cambios }));
      const listas = Object.entries(cambios);
      if (listas.length) revision += 1;
      for (const [tabla, objetos] of listas) {
        for (const objeto of objetos) {
          const clave = `${tabla}/${objeto.id}`;
          const previo = guardados.get(clave);
          if (!previo || objeto.actualizado > previo.objeto.actualizado) guardados.set(clave, { tabla, objeto, revision });
        }
      }
      const respuesta = {};
      for (const { tabla, objeto, revision: suya } of guardados.values()) {
        if (suya > (desde > revision ? 0 : desde)) (respuesta[tabla] ??= []).push(objeto);
      }
      return structuredClone({ ok: true, revision, cambios: respuesta });
    },
  };
}

const gasto = (extra = {}) => ({
  fecha: '2026-12-24T10:00', tipo: 'gasto', monto: 100, moneda: 'CRC', cuentaId: 'bac', estado: 'ok', ...extra,
});
const sinRed = async () => { throw new Error('No se pudo conectar.'); };

test('sin datos guardados, la app abre vacía', async () => {
  const estado = await cargar(almacenFalso());
  assert.deepEqual([estado.movimientos, estado.cuentas, estado.planes, estado.apartados, estado.config], [[], [], [], [], {}]);
  assert.equal(estado.pendientes, 0);
  assert.equal(estado.sincronizado, undefined);
});

test('lo que guardas aparece de inmediato, sin internet', async () => {
  const almacen = almacenFalso();
  const { movimientos: [guardado] } = await guardarLocal({ movimientos: [gasto()] }, almacen);
  assert.match(guardado.id, /^[\w-]{36}$/);
  assert.match(guardado.actualizado, /^\d{4}-.*\.\d{3}Z$/);
  assert.deepEqual(await sincronizar({ almacen, enviar: sinRed }), { error: 'No se pudo conectar.' });
  const estado = await cargar(almacen);
  assert.deepEqual(estado.movimientos, [guardado]);
  assert.equal(estado.pendientes, 1);
});

test('al volver el internet, se envía una sola vez', async () => {
  const almacen = almacenFalso();
  const servidor = servidorFalso();
  await guardarLocal({ movimientos: [gasto()] }, almacen);
  await sincronizar({ almacen, enviar: sinRed });
  const { actualizado } = await sincronizar({ almacen, enviar: servidor.enviar });
  await sincronizar({ almacen, enviar: servidor.enviar });
  assert.deepEqual(servidor.vistos.map(({ desde, cambios }) => [desde, cambios.movimientos?.length ?? 0]), [[0, 1], [1, 0]]);
  const estado = await cargar(almacen);
  assert.equal(estado.pendientes, 0);
  assert.ok(estado.sincronizado >= actualizado);
});

test('si se pierde la respuesta, el reintento no duplica', async () => {
  const almacen = almacenFalso();
  const servidor = servidorFalso();
  await guardarLocal({ movimientos: [gasto()] }, almacen);
  await sincronizar({ almacen, enviar: async (datos) => { await servidor.enviar(datos); return sinRed(); } });
  assert.equal((await cargar(almacen)).pendientes, 1);
  await sincronizar({ almacen, enviar: servidor.enviar });
  assert.equal(servidor.guardados.size, 1);
  const estado = await cargar(almacen);
  assert.deepEqual([estado.movimientos.length, estado.pendientes], [1, 0]);
});

test('un cambio hecho mientras sincroniza no se pierde', async () => {
  const almacen = almacenFalso();
  const servidor = servidorFalso();
  const { movimientos: [m] } = await guardarLocal({ movimientos: [gasto()] }, almacen);
  let editado = false;
  const enviar = async (datos) => {
    if (!editado) {
      editado = true;
      await guardarLocal({ movimientos: [{ ...m, monto: 999 }, gasto({ monto: 5 })] }, almacen);
    }
    return servidor.enviar(datos);
  };
  await sincronizar({ almacen, enviar });
  assert.deepEqual((await cargar(almacen)).movimientos.map(({ monto }) => monto).sort(), [5, 999]);
  assert.deepEqual([...servidor.guardados.values()].map(({ objeto }) => objeto.monto).sort(), [5, 999]);
  assert.equal((await cargar(almacen)).pendientes, 0);
});

test('dos sincronizaciones a la vez hacen un solo envío', async () => {
  const almacen = almacenFalso();
  const servidor = servidorFalso();
  await guardarLocal({ movimientos: [gasto()] }, almacen);
  await Promise.all([sincronizar({ almacen, enviar: servidor.enviar }), sincronizar({ almacen, enviar: servidor.enviar })]);
  assert.equal(servidor.vistos.length, 1);
});

test('recibe lo nuevo del servidor y oculta lo borrado', async () => {
  const almacen = almacenFalso();
  const cambios = { movimientos: [{ ...gasto(), id: 'a', actualizado: '2026-12-24T10:00:00.000Z' }], config: [{ id: 'config', actualizado: '2026-12-24T10:00:00.000Z', tasaRef: 442.75 }] };
  await sincronizar({ almacen, enviar: async () => ({ revision: 1, cambios }) });
  let estado = await cargar(almacen);
  assert.deepEqual([estado.movimientos.length, estado.config.tasaRef], [1, 442.75]);
  const borrado = { ...cambios.movimientos[0], borrado: true, actualizado: '2026-12-24T11:00:00.000Z' };
  await sincronizar({ almacen, enviar: async () => ({ revision: 2, cambios: { movimientos: [borrado] } }) });
  estado = await cargar(almacen);
  assert.deepEqual(estado.movimientos, []);
});

test('un dato que la hoja no acepta se queda en el teléfono, avisa y no frena a los demás', async () => {
  const almacen = almacenFalso();
  const servidor = servidorFalso();
  await guardarLocal({ movimientos: [gasto({ id: 'malo' }), gasto({ id: 'bueno' })] }, almacen);
  let envios = 0;
  const enviar = async ({ parcial, ...datos }) => {
    envios += 1;
    assert.equal(parcial, true);
    const { movimientos = [], ...otros } = datos.cambios;
    const respuesta = await servidor.enviar({ ...datos, cambios: { ...otros, movimientos: movimientos.filter(({ id }) => id !== 'malo') } });
    return { ...respuesta, rechazados: movimientos.filter(({ id }) => id === 'malo').map(({ id }) => ({ tabla: 'movimientos', id, detalle: 'movimientos.monto' })) };
  };
  const resultado = await sincronizar({ almacen, enviar });
  assert.deepEqual([resultado.error, resultado.rechazado, envios], [undefined, 'movimientos.monto', 1]);
  const estado = await cargar(almacen);
  assert.deepEqual([estado.movimientos.length, estado.pendientes, [...servidor.guardados.keys()]], [2, 1, ['movimientos/bueno']]);
  await sincronizar({ almacen, enviar: servidor.enviar });
  assert.equal((await cargar(almacen)).pendientes, 0);
  assert.equal('rechazado' in await sincronizar({ almacen, enviar: servidor.enviar }), false);
});

test('una edición tuya gana aunque el reloj del teléfono esté atrasado', async () => {
  const almacen = almacenFalso();
  const futuro = { ...gasto(), id: 'a', actualizado: '2099-01-01T00:00:00.000Z' };
  await sincronizar({ almacen, enviar: async () => ({ revision: 1, cambios: { movimientos: [futuro] } }) });
  const { movimientos: [editado] } = await guardarLocal({ movimientos: [{ ...futuro, monto: 7 }] }, almacen);
  assert.equal(editado.actualizado, '2099-01-01T00:00:00.001Z');
});

test('si la hoja es nueva, el teléfono vuelve a subir todo', async () => {
  const almacen = almacenFalso();
  const vieja = servidorFalso();
  await guardarLocal({ movimientos: [gasto()] }, almacen);
  await sincronizar({ almacen, enviar: vieja.enviar });
  await guardarLocal({ movimientos: [gasto()] }, almacen);
  await sincronizar({ almacen, enviar: vieja.enviar });
  const nueva = servidorFalso();
  await sincronizar({ almacen, enviar: nueva.enviar });
  assert.equal(nueva.guardados.size, 2);
  assert.equal((await cargar(almacen)).pendientes, 0);
});

test('no guarda en una tabla que no existe', async () => {
  const almacen = almacenFalso();
  await assert.rejects(guardarLocal({ otra: [gasto()] }, almacen), /otra/);
  assert.equal((await cargar(almacen)).pendientes, 0);
});

test('sincronizar sin novedades no reescribe lo guardado', async () => {
  const almacen = almacenFalso();
  const servidor = servidorFalso();
  await guardarLocal({ movimientos: [gasto(), gasto()] }, almacen);
  await sincronizar({ almacen, enviar: servidor.enviar });
  const { escritas } = almacen;
  await sincronizar({ almacen, enviar: servidor.enviar });
  assert.equal(almacen.escritas, escritas);
});

test('guarda cuándo se revisó el correo y no se cae con una tabla que no conoce', async () => {
  const almacen = almacenFalso();
  const actualizado = '2026-12-24T10:00:00.000Z';
  await sincronizar({ almacen, enviar: async () => ({ revision: 1, correo: actualizado, cambios: { futura: [{ id: 'a', actualizado }], correos: [{ id: 'c', actualizado, resultado: 'visto' }] } }) });
  const estado = await cargar(almacen);
  assert.deepEqual([estado.correo, estado.correos.length], [actualizado, 1]);
});

test('las cuentas salen en orden: banco, efectivo, tarjetas y ahorros', () => {
  const cuentas = [
    { id: '1', nombre: 'Efectivo', clase: 'debito', efectivo: true, moneda: 'CRC' },
    { id: '2', nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD' },
    { id: '3', nombre: 'Visa', clase: 'credito' },
    { id: '4', nombre: 'Ahorro en dólares', clase: 'debito', moneda: 'USD' },
    { id: '5', nombre: 'Amex', clase: 'credito' },
    { id: '6', nombre: 'BAC colones', clase: 'debito', moneda: 'CRC' },
  ];
  assert.deepEqual(completar({ cuentas, movimientos: [], config: {} }).cuentas.map(({ nombre }) => nombre),
    ['BAC colones', 'Ahorro en dólares', 'Efectivo', 'Amex', 'Visa', 'Multimoney']);
});
