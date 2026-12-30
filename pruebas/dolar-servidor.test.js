import test from 'node:test';
import assert from 'node:assert/strict';
import { servidor } from './servidor-falso.js';

const serie = (datos) => JSON.stringify({ datos: [{ codigoIndicador: 'x', nombreIndicador: 'x', series: Object.entries(datos).map(([fecha, valorDatoPorPeriodo]) => ({ fecha: `${fecha}T00:00:00`, valorDatoPorPeriodo })) }] });

function conBanco(compra, venta, { clave = ' Bearer abc.def ', codigo = 200 } = {}) {
  const s = servidor();
  if (clave) s.propiedades.set('bancoCentral', clave);
  s.apple.responder = ({ direccion }) => ({ codigo, texto: /\/3181\//.test(direccion) ? serie(compra) : serie(venta) });
  return s;
}
const guardados = (s) => (s.pedir({}).cambios.dolar ?? []).map(({ id, compra, venta }) => [id, compra, venta]);

test('lee la compra y la venta del BAC y guarda un precio por día', () => {
  const s = conBanco({ '2026-12-24': 442, '2026-12-28': 442.5 }, { '2026-12-24': 456, '2026-12-28': 456.5 });
  s.contexto.leerDolar();
  assert.deepEqual(guardados(s), [['2026-12-24', 442, 456], ['2026-12-28', 442.5, 456.5]]);
  const [{ direccion, headers, method }] = s.apple.pedidos;
  assert.match(direccion, /^https:\/\/apim\.bccr\.fi\.cr\/SDDE\/api\/Bccr\.GE\.SDDE\.Publico\.Indicadores\.API\/indicadoresEconomicos\/3181\/series\?fechaInicio=\d{4}\/\d{2}\/\d{2}&fechaFin=\d{4}\/\d{2}\/\d{2}&idioma=ES$/);
  assert.equal(headers.Authorization, 'Bearer abc.def');
  assert.equal(method, undefined);
  assert.equal(s.apple.pedidos.length, 2);
});

test('volver a leer lo mismo no escribe nada, y un precio corregido sí cambia', () => {
  const s = conBanco({ '2026-12-24': 442 }, { '2026-12-24': 456 });
  s.contexto.leerDolar();
  const { revision } = s.pedir({});
  s.contexto.leerDolar();
  assert.equal(s.pedir({}).revision, revision);
  s.apple.responder = ({ direccion }) => ({ codigo: 200, texto: serie({ '2026-12-24': /3181/.test(direccion) ? 443 : 457 }) });
  s.contexto.leerDolar();
  assert.deepEqual(guardados(s), [['2026-12-24', 443, 457]]);
});

test('un precio borrado al empezar de cero vuelve a guardarse', () => {
  const s = conBanco({ '2026-12-24': 442 }, { '2026-12-24': 456 });
  s.contexto.leerDolar();
  s.pedir({ cambios: { dolar: [{ id: '2026-12-24', compra: 442, venta: 456, borrado: true, actualizado: new Date().toISOString() }] } });
  s.contexto.leerDolar();
  assert.equal(s.pedir({}).cambios.dolar[0].borrado, undefined);
});

test('los días sin dato, en cero o con la compra mayor que la venta no se guardan', () => {
  const s = conBanco({ '2026-12-22': null, '2026-12-23': 0, '2026-12-24': 442, '2026-12-26': 470, '2026-12-28': 442 }, { '2026-12-22': 456, '2026-12-23': 456, '2026-12-24': 456, '2026-12-26': 456 });
  s.contexto.leerDolar();
  assert.deepEqual(guardados(s), [['2026-12-24', 442, 456]]);
});

test('si algo falla lo dice y no toca lo guardado', () => {
  assert.throws(() => conBanco({}, {}, { clave: '' }).contexto.leerDolar(), /bancoCentral/);
  assert.throws(() => conBanco({}, {}, { codigo: 401 }).contexto.leerDolar(), /no aceptó la clave/);
  assert.throws(() => conBanco({}, {}, { codigo: 403 }).contexto.leerDolar(), /no aceptó la clave/);
  assert.throws(() => conBanco({}, {}, { codigo: 500 }).contexto.leerDolar(), /500/);
  assert.throws(() => conBanco({}, {}).contexto.leerDolar(), /ningún precio/);
  const s = conBanco({}, {});
  s.apple.responder = () => ({ codigo: 200, texto: '{"otra":"cosa"}' });
  assert.throws(() => s.contexto.leerDolar(), /otra/);
  assert.deepEqual(guardados(s), []);
});

test('activarDolar deja una sola lectura al día', () => {
  const s = conBanco({ '2026-12-24': 442 }, { '2026-12-24': 456 });
  s.contexto.activarDolar();
  s.contexto.activarDolar();
  assert.deepEqual(s.disparadores.map((d) => [d.getHandlerFunction(), d.dias, d.hora]), [['leerDolar', 1, 9]]);
});

test('la clave del Banco Central nunca sale del servidor', () => {
  const s = conBanco({ '2026-12-24': 442 }, { '2026-12-24': 456 });
  s.contexto.leerDolar();
  assert.doesNotMatch(JSON.stringify([s.pedir({}), s.pedir({ accion: 'copia' }), s.pedir({ accion: 'ping' })]), /abc\.def/);
});

test('el precio del Banco Central manda sobre el escrito a mano, aunque el reloj del teléfono vaya adelantado', () => {
  const s = conBanco({ '2026-12-24': 442 }, { '2026-12-24': 456 });
  s.pedir({ cambios: { dolar: [{ id: '2026-12-24', compra: 400, venta: 410, actualizado: new Date(Date.now() + 60000).toISOString() }] } });
  s.contexto.leerDolar();
  assert.deepEqual(guardados(s), [['2026-12-24', 442, 456]]);
});
