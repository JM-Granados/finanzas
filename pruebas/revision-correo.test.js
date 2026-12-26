import test from 'node:test';
import assert from 'node:assert/strict';
import { gmailFalso, servidor } from './servidor-falso.js';
import { acreditada, compra, debitada, flex, sinpeEnviado, sinpeRechazado, sinpeTiempoReal, uber } from './correos-falsos.js';

const SELLO = '2026-03-01T00:00:00.000Z';
const CUENTAS = [
  { id: 'colones', actualizado: SELLO, nombre: 'BAC', clase: 'debito', moneda: 'CRC', ultimos4: ['3333', '1111'], saldoInicial: 0, fechaInicial: '2026-03-01T08:00' },
  { id: 'dolares', actualizado: SELLO, nombre: 'BAC $', clase: 'debito', moneda: 'USD', ultimos4: ['4444'], saldoInicial: 0, fechaInicial: '2026-03-02T08:00' },
];
const conIds = (correos) => correos.map((correo, i) => ({ ...correo, id: `c${i}` }));

function preparar(correos, cuentas = CUENTAS) {
  const gmail = gmailFalso(conIds(correos));
  const s = servidor(gmail);
  s.pedir({ cambios: { cuentas } });
  const todo = () => s.pedir({}).cambios;
  const llega = (correo, id) => {
    gmail.correos.push({ ...correo, id });
    s.propiedades.delete('correoRevisado');
  };
  return { ...s, gmail, todo, llega, revisar: () => structuredClone(s.contexto.revisarCorreo()), movimientos: () => todo().movimientos ?? [] };
}

test('lee los correos nuevos una sola vez', () => {
  const s = preparar([compra({ comercio: 'DIDI' }), sinpeRechazado(), compra({ tipo: 'ANULACION' }, { asunto: 'Notificación DIDI' })]);
  assert.deepEqual(s.revisar(), { nuevos: 3, quedan: false });
  const [m, ...otros] = s.movimientos();
  assert.equal(otros.length, 0);
  assert.deepEqual([m.comercio, m.cuentaId, m.subtipoId, m.estado], ['DIDI', 'colones', 'didi', 'ok']);
  assert.deepEqual(s.todo().correos.map(({ id, resultado, motivo, asunto }) => [id, resultado, motivo, id === 'c2' ? asunto : '']).sort(), [
    ['c0', 'movimiento', undefined, ''], ['c1', 'ignorado', 'rechazado', ''], ['c2', 'no_entendido', undefined, 'Notificación DIDI'],
  ]);
  const { escrituras } = s.registro;
  assert.deepEqual(s.revisar(), { nuevos: 0, quedan: false });
  assert.equal(s.registro.escrituras, escrituras, 'sin nada nuevo no escribe');
});

test('busca por remitente, también en spam y papelera, desde que empezaste a usar la app', () => {
  const s = preparar([]);
  s.revisar();
  const [{ usuario, q, includeSpamTrash }] = s.gmail.consultas;
  assert.deepEqual([usuario, includeSpamTrash], ['me', true]);
  assert.equal(q, `from:(notificacionbac@baccredomatic.cr OR notificaciones@baccredomatic.cr OR atencionalcliente@flexbct.com OR noreply@uber.com) after:${Date.parse('2026-03-01T00:00:00-06:00') / 1000}`);
});

test('después busca desde dos días antes de la última revisión', () => {
  const s = preparar([]);
  s.propiedades.set('correoRevisado', '2026-03-20T12:00:00.000Z');
  s.revisar();
  assert.ok(s.gmail.consultas[0].q.endsWith(`after:${Date.parse('2026-03-18T12:00:00.000Z') / 1000}`));
});

test('sin cuentas no lee nada', () => {
  const s = preparar([compra()], []);
  assert.deepEqual(s.revisar(), { nuevos: 0, quedan: false });
  assert.deepEqual([s.gmail.consultas.length, s.propiedades.has('correoRevisado')], [0, false]);
});

test('lo anterior a la app no se guarda', () => {
  const s = preparar([compra({ fecha: 'Mar 1, 2026, 07:59' }), compra({ fecha: 'Mar 1, 2026, 08:01' })]);
  s.revisar();
  assert.deepEqual(s.movimientos().map(({ fecha }) => fecha), ['2026-03-01T08:01']);
  assert.equal(s.todo().correos.find(({ id }) => id === 'c0').motivo, 'anterior');
});

test('si no se puede guardar, el correo se vuelve a leer', () => {
  const s = preparar([compra()]);
  s.revisar();
  s.llega(compra({ autorizacion: '000999' }), 'nuevo');
  const hoja = s.hojas.get('movimientos');
  const { getRange } = hoja;
  hoja.getRange = () => { throw new Error('Google falló'); };
  assert.throws(() => s.contexto.revisarCorreo(), /Google falló/);
  assert.equal(s.registro.abiertos, 0);
  hoja.getRange = getRange;
  assert.equal(s.revisar().nuevos, 1);
  assert.equal(s.movimientos().length, 2);
});

test('muchos correos se leen por partes, del más viejo al más nuevo', () => {
  const correos = Array.from({ length: 60 }, (_, i) => {
    const minuto = String(i).padStart(2, '0');
    return compra({ autorizacion: `a${i}`, fecha: `Mar 10, 2026, 10:${minuto}` }, { fecha: `2026-03-10T16:${minuto}:00.000Z` });
  });
  const s = preparar(correos);
  assert.deepEqual(s.revisar(), { nuevos: 50, quedan: true });
  assert.equal(s.propiedades.has('correoRevisado'), false);
  assert.equal(s.movimientos().at(-1).fecha, '2026-03-10T10:49');
  assert.deepEqual(s.revisar(), { nuevos: 10, quedan: false });
  assert.equal(s.propiedades.has('correoRevisado'), true);
  assert.equal(s.movimientos().length, 60);
});

test('un correo que hace fallar al lector no detiene a los demás', () => {
  const s = preparar([compra({ comercio: 'MALO' }), compra({ autorizacion: '000999' })]);
  const { interpretar } = s.contexto;
  s.contexto.interpretar = (correo) => {
    if (correo.texto.includes('MALO')) throw new Error('raro');
    return interpretar(correo);
  };
  s.revisar();
  assert.equal(s.movimientos().length, 1);
  assert.equal(s.todo().correos.find(({ id }) => id === 'c0').resultado, 'no_entendido');
});

test('un correo que no se puede abrir queda anotado y no detiene a los demás', () => {
  const s = preparar([
    compra({}, { asunto: 'Letra imposible', contenido: 'text/html', texto: '<p>&#99999999;</p>' }),
    compra({}, { asunto: 'Alfabeto raro', contenido: 'text/plain; charset=x-raro' }),
    compra({ autorizacion: '000999' }),
  ]);
  assert.deepEqual(s.revisar(), { nuevos: 3, quedan: false });
  assert.equal(s.movimientos().length, 1);
  assert.deepEqual(s.todo().correos.filter(({ resultado }) => resultado === 'no_entendido').map(({ asunto }) => asunto).sort(), ['Alfabeto raro', 'Letra imposible']);
  assert.deepEqual(s.revisar(), { nuevos: 0, quedan: false });
});

test('al registrar los dígitos, lo pendiente encuentra su cuenta sin correos nuevos', () => {
  const s = preparar([compra({ comercio: 'DIDI', tarjeta: '************9999' })]);
  s.revisar();
  assert.deepEqual([s.movimientos()[0].cuentaId, s.movimientos()[0].estado], [undefined, 'por_revisar']);
  s.pedir({ cambios: { cuentas: [{ ...CUENTAS[0], ultimos4: ['9999'], actualizado: '2026-03-10T00:00:00.000Z' }] } });
  assert.equal(s.revisar().nuevos, 0);
  assert.deepEqual([s.movimientos()[0].cuentaId, s.movimientos()[0].estado], ['colones', 'ok']);
});

test('lo que editaste o borraste gana, aunque el servidor lo haya tocado después', () => {
  for (const cambio of [{ editado: true, tipo: 'presto' }, { borrado: true }]) {
    const s = preparar([sinpeEnviado()]);
    s.revisar();
    const [visto] = s.movimientos();
    s.llega(acreditada(), 'entrada');
    s.revisar();
    const tuyo = { ...visto, ...cambio, actualizado: new Date(Date.parse(visto.actualizado) + 1).toISOString() };
    s.pedir({ cambios: { movimientos: [tuyo] } });
    s.revisar();
    const final = s.movimientos().find(({ id }) => id === visto.id);
    assert.deepEqual([final.tipo, final.editado, final.borrado], [tuyo.tipo, tuyo.editado, tuyo.borrado]);
  }
});

test('Flex llega después y sus avisos quedan ignorados', () => {
  const s = preparar([debitada(), sinpeTiempoReal()]);
  s.revisar();
  s.llega(flex(), 'flex');
  s.revisar();
  assert.deepEqual(s.movimientos().map(({ estado }) => estado).sort(), ['ignorado', 'ignorado', 'ok']);
});

test('una propina de Uber actualiza el viaje, o avisa si ya lo editaste', () => {
  const propina = { ...uber({ total: 'CRC 2,600.00', pagos: ['Visa ••••1111', 'CRC 2,600.00', '3/7/26 7:44 AM'] }), fecha: '2026-03-11T00:00:00.000Z' };
  const normal = preparar([uber()]);
  normal.revisar();
  normal.llega(propina, 'propina');
  normal.revisar();
  assert.deepEqual(normal.movimientos().map(({ monto }) => monto), [260000]);

  const editado = preparar([uber()]);
  editado.revisar();
  const [viaje] = editado.movimientos();
  editado.pedir({ cambios: { movimientos: [{ ...viaje, editado: true, descripcion: 'Aeropuerto', actualizado: '2099-01-01T00:00:00.000Z' }] } });
  editado.llega(propina, 'propina');
  editado.revisar();
  assert.deepEqual(editado.movimientos().map(({ monto, descripcion }) => [monto, descripcion]), [[210000, 'Aeropuerto']]);
  assert.equal(editado.todo().correos.find(({ id }) => id === 'propina').resultado, 'no_entendido');
});

test('la app puede pedir la revisión y saber cuándo fue la última', () => {
  const s = preparar([compra()]);
  assert.equal('correo' in s.pedir({}), false);
  assert.deepEqual(s.pedir({ accion: 'revisarCorreo' }), { ok: true, nuevos: 1, quedan: false });
  assert.ok(Date.now() - Date.parse(s.pedir({}).correo) < 5000);
  assert.deepEqual(s.pedir({ accion: 'revisarCorreo', clave: 'x' }), { ok: false, error: 'clave' });
});

test('activarCorreo deja un solo disparador cada 5 minutos', () => {
  const s = preparar([compra()]);
  s.contexto.activarCorreo();
  s.contexto.activarCorreo();
  assert.deepEqual(s.disparadores.map((d) => [d.getHandlerFunction(), d.minutos]), [['revisarCorreo', 5]]);
  assert.equal(s.movimientos().length, 1);
});

const RELOJ = { triggerUid: '1' };
const conTelefono = (correos) => {
  const s = preparar(correos);
  s.pedir({ accion: 'guardarAvisos', suscripcion: 'https://web.push.apple.com/x', fechas: [] });
  return s;
};

test('al guardar algo nuevo avisa al teléfono una vez, y no repite', () => {
  const s = conTelefono([compra(), compra({ autorizacion: '000999' })]);
  s.contexto.revisarCorreo(RELOJ);
  assert.equal(s.apple.pedidos.length, 1, 'dos compras juntas, un solo envío');
  s.contexto.revisarCorreo(RELOJ);
  assert.equal(s.apple.pedidos.length, 1);
  s.llega(sinpeEnviado(), 'sinpe');
  s.contexto.revisarCorreo(RELOJ);
  assert.equal(s.apple.pedidos.length, 2);
});

test('no avisa si no se guardó nada nuevo que ver', () => {
  const casos = { rechazado: [sinpeRechazado()], raro: [compra({ tipo: 'ANULACION' })], anterior: [compra({ fecha: 'Feb 1, 2026, 07:59' })], nada: [] };
  for (const [nombre, correos] of Object.entries(casos)) {
    const s = conTelefono(correos);
    s.contexto.revisarCorreo(RELOJ);
    assert.equal(s.apple.pedidos.length, 0, nombre);
  }
  const s = conTelefono([uber()]);
  s.contexto.revisarCorreo(RELOJ);
  s.llega({ ...uber({ total: 'CRC 2,600.00', pagos: ['Visa ••••1111', 'CRC 2,600.00', '3/7/26 7:44 AM'] }), fecha: '2026-03-11T00:00:00.000Z' }, 'propina');
  s.contexto.revisarCorreo(RELOJ);
  assert.equal(s.apple.pedidos.length, 1, 'la propina cambia el viaje, no es otra compra');
});

test('los tres correos de un cambio en Flex dan un solo aviso', () => {
  const s = conTelefono([debitada(), sinpeTiempoReal(), flex()]);
  s.contexto.revisarCorreo(RELOJ);
  assert.equal(s.apple.pedidos.length, 1);

  const tarde = conTelefono([flex()]);
  tarde.contexto.revisarCorreo(RELOJ);
  tarde.llega(debitada(), 'debitada');
  tarde.contexto.revisarCorreo(RELOJ);
  assert.equal(tarde.apple.pedidos.length, 1, 'el aviso del banco que llega después se ignora y no suena');
});

const enCostaRica = (haceMinutos) => {
  const [fecha, hora] = new Date(Date.now() - 6 * 60 * 60 * 1000 - haceMinutos * 60 * 1000).toISOString().split('T');
  return `${fecha.split('-').reverse().join('/')} ${hora.slice(0, 5)}`;
};

test('un débito directo avisa cuando termina la espera, una sola vez', () => {
  const s = conTelefono([debitada({ cuando: enCostaRica(5) })]);
  s.contexto.revisarCorreo(RELOJ);
  assert.deepEqual([s.movimientos()[0].estado, s.apple.pedidos.length], ['ignorado', 0]);
  const [m] = s.movimientos();
  s.pedir({ cambios: { movimientos: [{ ...m, fecha: '2026-03-10T09:00', actualizado: new Date(Date.parse(m.actualizado) + 1).toISOString() }] } });
  s.contexto.revisarCorreo(RELOJ);
  assert.deepEqual([s.movimientos()[0].estado, s.apple.pedidos.length], ['por_revisar', 1]);
  s.contexto.revisarCorreo(RELOJ);
  assert.equal(s.apple.pedidos.length, 1);
});

test('si la app pide leer los correos no avisa, porque ya la tienes abierta', () => {
  const s = conTelefono([compra()]);
  assert.deepEqual(s.pedir({ accion: 'revisarCorreo' }), { ok: true, nuevos: 1, quedan: false });
  s.contexto.activarCorreo();
  assert.equal(s.apple.pedidos.length, 0);
});

test('sin teléfono, o si el aviso falla, los correos se guardan igual', () => {
  const sin = preparar([compra()]);
  sin.contexto.revisarCorreo(RELOJ);
  const mal = conTelefono([compra()]);
  mal.apple.codigo = 500;
  mal.contexto.revisarCorreo(RELOJ);
  for (const s of [sin, mal]) {
    assert.equal(s.movimientos().length, 1);
    assert.ok(s.propiedades.has('correoRevisado'));
  }
  assert.deepEqual([sin.apple.pedidos.length, mal.apple.pedidos.length], [0, 1]);
});
