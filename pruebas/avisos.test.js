import test from 'node:test';
import assert from 'node:assert/strict';
import { avisar as avisarCon, avisoDe, fechasDeAviso, renovarAvisos } from '../docs/js/avisos.js';
import { cargar, completar, guardarLocal, sincronizar } from '../docs/js/datos.js';
import { ahora, sumarDias } from '../docs/js/fechas.js';
import { almacenFalso } from './almacen-falso.js';

const HOY = '2027-01-09';
const CONEXION = { direccion: 'https://script.google.com/macros/s/x/exec', clave: 'a'.repeat(64) };
const vacio = {
  cuentas: [], movimientos: [], planes: [], deudas: [], fijos: [], apartados: [], categorias: [], correos: [], config: { feriados: [] },
};
const banco = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: 0, fechaInicial: '2026-12-20T08:00' };
const visa = {
  id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-20T08:00',
  deudaInicial: [{ monto: 4500000, moneda: 'CRC', corte: '2026-12-28' }],
};
const internet = { id: 'int', nombre: 'Internet', monto: 2500000, moneda: 'CRC', dia: 10, cadaMeses: 1, proximo: '2027-01-10' };
const banca = { id: 'pr', clase: 'banco', persona: 'Banco Ejemplo', moneda: 'CRC', saldo: 90000000, cuota: 4000000, diaPago: 9, proximo: '2027-01-09', fecha: '2026-12-20T08:00' };
const suelto = (id) => ({ id, fecha: '2027-01-08T10:00', tipo: 'gasto', monto: 100, moneda: 'CRC', cuentaId: 'bac', origen: 'bac', estado: 'por_revisar' });
const avisar = (registro, opciones) => avisarCon(registro, { espera: 200, ...opciones });
const con = (datos) => ({ ...vacio, cuentas: [banco], ...datos });

test('sin nada que atender no hay aviso', () => {
  assert.equal(avisoDe(con({}), HOY), null);
  assert.equal(avisoDe(vacio, HOY), null);
});

test('un solo asunto va en una sola línea, porque el iPhone ya agrega el nombre de la app', () => {
  assert.deepEqual(avisoDe(con({ movimientos: [suelto('a'), suelto('b'), suelto('c')] }), HOY), {
    titulo: '3 movimientos por revisar', destino: 'revisar',
  });
  assert.equal(avisoDe(con({ movimientos: [suelto('a')] }), HOY).titulo, '1 movimiento por revisar');
});

test('varios asuntos: primero lo que vence antes, luego lo demás', () => {
  const estado = con({ cuentas: [banco, visa], fijos: [internet], deudas: [banca], movimientos: [suelto('a'), suelto('b')] });
  assert.deepEqual(avisoDe(estado, HOY), {
    titulo: 'Cuota de Banco Ejemplo vence hoy',
    cuerpo: 'Internet vence mañana. Pago de Visa vence en 2 días. 2 movimientos por revisar.',
    destino: 'deudas',
  });
});

test('avisa desde 2 días antes hasta 3 después, y deja de avisar al pagar', () => {
  const estado = con({ cuentas: [banco, visa] });
  const titulos = [-3, -2, -1, 0, 1, 2, 3, 4].map((dias) => avisoDe(estado, sumarDias('2027-01-11', dias))?.titulo);
  assert.deepEqual(titulos, [undefined, 'Pago de Visa vence en 2 días', 'Pago de Visa vence mañana', 'Pago de Visa vence hoy',
    'Pago de Visa venció ayer', 'Pago de Visa venció hace 2 días', 'Pago de Visa venció hace 3 días', undefined]);
  const pago = { id: 'p', fecha: '2027-01-08T10:00', tipo: 'traslado', monto: 4500000, moneda: 'CRC', cuentaId: 'bac', destinoId: 'visa', montoDestino: 4500000, monedaDestino: 'CRC', estado: 'ok' };
  assert.equal(avisoDe({ ...estado, movimientos: [pago] }, HOY), null);
});

test('pregunta por la quincena con las mismas palabras que Inicio', () => {
  const estado = con({ config: { feriados: [], quincena: { monto: 100, moneda: 'CRC', cuentaId: 'bac' } }, cuentas: [{ ...banco, fechaInicial: '2027-01-10T08:00' }] });
  assert.equal(avisoDe(estado, '2027-01-14'), null);
  assert.deepEqual(avisoDe(estado, '2027-01-15'), { titulo: '¿Ya entró tu quincena?', destino: 'inicio' });
  const entro = { id: 'q', fecha: '2027-01-15T09:00', tipo: 'ingreso', monto: 100, moneda: 'CRC', cuentaId: 'bac', estado: 'ok', quincena: '2027-01-15' };
  assert.equal(avisoDe({ ...estado, movimientos: [entro] }, '2027-01-15'), null);
});

test('dice si los correos dejaron de leerse', () => {
  const estado = con({ correo: '2027-01-08T12:00:00.000Z', sincronizado: '2027-01-09T20:00:00.000Z' });
  assert.equal(avisoDe(estado, HOY).titulo, 'No se están leyendo tus correos');
});

test('nunca escribe montos', () => {
  const estado = con({ cuentas: [banco, visa], fijos: [internet], deudas: [banca], movimientos: [suelto('a')] });
  const { titulo, cuerpo } = avisoDe(estado, HOY);
  assert.ok(cuerpo);
  assert.doesNotMatch(titulo + cuerpo, /[₡$]|\d{3}/);
});

test('las fechas para el servidor son justo las que tendrían aviso por fecha', () => {
  const estado = con({ cuentas: [banco, visa], movimientos: [suelto('a')] });
  assert.deepEqual(fechasDeAviso(estado, '2027-01-01'), ['2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14']);
  assert.deepEqual(fechasDeAviso(con({ movimientos: [suelto('a')] }), HOY), []);
});

function telefono({ suscrito = true, viejos = 0 } = {}) {
  const visto = { avisos: [], cerrados: 0 };
  const registro = {
    pushManager: { getSubscription: async () => (suscrito ? { endpoint: 'https://web.push.apple.com/x' } : null) },
    getNotifications: async () => Array.from({ length: viejos }, () => ({ close() { visto.cerrados += 1; } })),
    showNotification: async (titulo, { body, data }) => { visto.avisos.push({ titulo, body, data }); },
  };
  return { registro, visto };
}

const metaDe = async (almacen) => {
  let copia;
  await almacen((_, meta) => { copia = meta; });
  return copia;
};

test('manda las fechas al servidor solo cuando cambian', async () => {
  const almacen = almacenFalso();
  const { registro } = telefono();
  const envios = [];
  const enviar = async (...datos) => { envios.push(datos); };
  const estado = con({ cuentas: [banco, visa] });
  await renovarAvisos(registro, estado, HOY, CONEXION, { almacen, enviar });
  await renovarAvisos(registro, estado, HOY, CONEXION, { almacen, enviar });
  assert.deepEqual(envios, [['guardarAvisos', { suscripcion: 'https://web.push.apple.com/x', fechas: fechasDeAviso(estado, HOY) }, CONEXION]]);
  await renovarAvisos(registro, con({}), HOY, CONEXION, { almacen, enviar });
  assert.equal(envios.length, 2);
  await renovarAvisos(registro, con({}), HOY, CONEXION, { almacen, enviar, siempre: true });
  assert.equal(envios.length, 3);
  assert.equal((await cargar(almacen)).avisos, true);
});

test('si el envío falla, lo intenta la próxima vez', async () => {
  const almacen = almacenFalso();
  const { registro } = telefono();
  await assert.rejects(renovarAvisos(registro, con({}), HOY, CONEXION, { almacen, enviar: async () => { throw new Error('sin red'); } }), /sin red/);
  assert.equal((await cargar(almacen)).avisos, false);
});

test('si el iPhone quitó el permiso, la app deja de darlos por activados', async () => {
  const almacen = almacenFalso();
  await renovarAvisos(telefono().registro, con({}), HOY, CONEXION, { almacen, enviar: async () => {} });
  await renovarAvisos(telefono({ suscrito: false }).registro, con({}), HOY, CONEXION, { almacen, enviar: async () => assert.fail('no debía enviar') });
  assert.equal((await cargar(almacen)).avisos, false);
  await renovarAvisos(undefined, con({}), HOY, CONEXION, { almacen, enviar: async () => assert.fail('no debía enviar') });
});

test('sincronizar no borra los avisos activados', async () => {
  const almacen = almacenFalso();
  await renovarAvisos(telefono().registro, con({}), HOY, CONEXION, { almacen, enviar: async () => {} });
  await sincronizar({ almacen, enviar: async () => ({ revision: 4, cambios: {}, correo: '2027-01-01T00:00:00.000Z' }) });
  const { avisos, revision, correo } = await metaDe(almacen);
  assert.deepEqual([avisos.conexion, revision, correo], [CONEXION, 4, '2027-01-01T00:00:00.000Z']);
});

async function conMovimientoNuevo() {
  const almacen = almacenFalso();
  const actualizado = '2026-12-24T00:00:00.000Z';
  const hoy = ahora().slice(0, 10);
  await guardarLocal({ cuentas: [banco] }, almacen);
  await sincronizar({ almacen, enviar: async () => ({ revision: 1, cambios: {} }) });
  await renovarAvisos(telefono().registro, completar(await cargar(almacen)), hoy, CONEXION, { almacen, enviar: async () => {} });
  const envios = [];
  const enviar = async (...datos) => {
    envios.push(datos);
    return { revision: 2, cambios: { movimientos: [{ ...suelto('nuevo'), fecha: `${hoy}T10:00`, actualizado }] } };
  };
  return { almacen, enviar, envios };
}

test('al llegar el aviso trae lo nuevo, lo muestra y quita el de anoche', async () => {
  const { almacen, enviar, envios } = await conMovimientoNuevo();
  const { registro, visto } = telefono({ viejos: 2 });
  await avisar(registro, { almacen, enviar });
  assert.deepEqual(visto, { cerrados: 2, avisos: [{ titulo: '1 movimiento por revisar', body: undefined, data: 'revisar' }] });
  assert.deepEqual([envios[0][0], envios[0][2]], ['sincronizar', CONEXION]);
});

test('siempre muestra algo: sin red, con red lenta o con los datos dañados', async () => {
  const titulo = async (almacen, enviar) => {
    const { registro, visto } = telefono();
    await avisar(registro, { almacen, enviar, espera: 20 });
    assert.equal(visto.avisos.length, 1);
    return visto.avisos[0].titulo;
  };
  const { almacen } = await conMovimientoNuevo();
  assert.equal(await titulo(almacen, async () => { throw new Error('sin red'); }), 'Tienes algo por ver');
  let soltar;
  assert.equal(await titulo(almacen, () => new Promise((resolver) => { soltar = resolver; })), 'Tienes algo por ver');
  soltar({ revision: 1, cambios: {} });
  await sincronizar();
  assert.equal(await titulo(async () => { throw new Error('dañado'); }, async () => {}), 'Tienes algo por ver');
});

test('sin red usa lo que ya está en el teléfono', async () => {
  const { almacen, enviar } = await conMovimientoNuevo();
  await avisar(telefono().registro, { almacen, enviar });
  const { registro, visto } = telefono();
  await avisar(registro, { almacen, enviar: async () => { throw new Error('sin red'); } });
  assert.equal(visto.avisos[0].titulo, '1 movimiento por revisar');
});

test('si ya no queda nada, lo dice', async () => {
  const { almacen } = await conMovimientoNuevo();
  const { registro, visto } = telefono();
  await avisar(registro, { almacen, enviar: async () => ({ revision: 2, cambios: {} }) });
  assert.deepEqual(visto.avisos, [{ titulo: 'Te aviso de noche solo si hace falta', body: undefined, data: 'inicio' }]);
});

test('si el cobro ya llegó por correo, de noche no dice que vence', async () => {
  const { almacen } = await conMovimientoNuevo();
  const hoy = ahora().slice(0, 10);
  const actualizado = '2026-12-24T00:00:00.000Z';
  const cobro = (extra) => ({ ...suelto('cobro'), tipo: 'gasto', comercio: 'SPOTIFY', monto: 350000, categoriaId: 'casa', estado: 'ok', fecha: `${hoy}T03:00`, actualizado, ...extra });
  const fijos = [{ id: 'sp', nombre: 'Spotify', monto: 350000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: hoy, actualizado }];
  const titulo = async (movimientos) => {
    const { registro, visto } = telefono();
    await avisar(registro, { almacen, enviar: async () => ({ revision: 2, cambios: { fijos, movimientos } }) });
    return visto.avisos[0].titulo;
  };
  const anterior = cobro({ id: 'anterior', fecha: `${sumarDias(hoy, -31)}T03:00`, fijoId: 'sp' });
  assert.equal(await titulo([anterior]), 'Spotify vence hoy');
  assert.equal(await titulo([anterior, cobro()]), 'Te aviso de noche solo si hace falta');
});
