import test from 'node:test';
import assert from 'node:assert/strict';
import { llamar, validarConexion } from '../docs/js/datos.js';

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
