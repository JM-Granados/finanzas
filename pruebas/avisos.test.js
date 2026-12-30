import test from 'node:test';
import assert from 'node:assert/strict';
import { activarAvisos, avisar as avisarCon, avisoDe, fechasDeAviso, novedades, renovarAvisos } from '../docs/js/avisos.js';
import { cargar, completar, guardarLocal, sincronizar } from '../docs/js/datos.js';
import { ahora, sumarDias } from '../docs/js/fechas.js';
import { almacenFalso } from './almacen-falso.js';

const HOY = '2027-01-09';
const CONEXION = { direccion: 'https://script.google.com/macros/s/x/exec', clave: 'a'.repeat(64) };
const vacio = {
  cuentas: [], movimientos: [], planes: [], deudas: [], fijos: [], apartados: [{ id: 'san-valentin-2027', nombre: 'San Valentín', fecha: '2027-02-14', monto: 0, moneda: 'CRC', estado: 'liberado' }],
  categorias: [], correos: [], config: { feriados: [] },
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
    'Pago de Visa venció ayer', 'Pago de Visa venció hace 2 días', 'Pago de Visa venció hace 3 días', 'Mira cómo te fue en la quincena']);
  const pago = { id: 'p', fecha: '2027-01-08T10:00', tipo: 'traslado', monto: 4500000, moneda: 'CRC', cuentaId: 'bac', destinoId: 'visa', montoDestino: 4500000, monedaDestino: 'CRC', estado: 'ok' };
  assert.equal(avisoDe({ ...estado, movimientos: [pago] }, HOY), null);
});

test('avisa un mes antes de una fecha importante, una sola vez', () => {
  const dias = (extra) => ['2027-01-14', '2027-01-15', '2027-01-16', '2027-02-14'].filter((dia) => {
    const { titulo, cuerpo } = avisoDe({ ...vacio, cuentas: [banco], ...extra }, dia) ?? {};
    return `${titulo} ${cuerpo}`.includes('Se viene San Valentín: ¿vas a gastar algo?');
  });
  assert.deepEqual(dias({ apartados: [] }), ['2027-01-15']);
  assert.deepEqual(dias({}), [], 'ya contestó que no');
  assert.equal(avisoDe({ ...vacio, apartados: [], cuentas: [] }, '2027-01-15'), null, 'sin cuentas no pregunta');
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
  assert.deepEqual(fechasDeAviso(estado, '2027-01-01'), ['2027-01-09', '2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15', '2027-01-29', '2027-01-30', '2027-01-31']);
  assert.deepEqual(fechasDeAviso(con({ movimientos: [suelto('a')] }), HOY), ['2027-01-15', '2027-01-29', '2027-02-15']);
});

function telefono({ suscrito = true, viejos = 0 } = {}) {
  const visto = { avisos: [], cerrados: 0 };
  const registro = {
    pushManager: { getSubscription: async () => (suscrito ? { endpoint: 'https://web.push.apple.com/x' } : null) },
    getNotifications: async () => Array.from({ length: viejos }, (_, i) => ({ data: i % 2 ? 'editar/viejo' : 'revisar', close() { visto.cerrados += 1; } })),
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

test('al llegar el aviso trae la compra nueva, la muestra una vez y no quita lo que aún no viste', async () => {
  const { almacen, enviar, envios } = await conMovimientoNuevo();
  const { registro, visto } = telefono({ viejos: 4 });
  await avisar(registro, { almacen, enviar });
  assert.deepEqual(visto, { cerrados: 0, avisos: [{ titulo: 'Gasto · ₡1', body: 'Guardado, falta que lo revises.', data: 'revisar/nuevo' }] });
  assert.deepEqual([envios[0][0], envios[0][2]], ['sincronizar', CONEXION]);
  await avisar(registro, { almacen, enviar });
  assert.deepEqual([visto.avisos.length, visto.avisos[1].titulo], [2, '1 movimiento por revisar']);
  assert.equal(visto.cerrados, 2, 'el recordatorio nuevo solo quita los recordatorios viejos');
});

test('el aviso de un objetivo vencido también reemplaza a los recordatorios viejos', async () => {
  const almacen = almacenFalso();
  const vence = sumarDias(ahora().slice(0, 10), -1);
  await guardarLocal({ cuentas: [{ id: 'ob', nombre: 'Viaje', clase: 'ahorro', moneda: 'USD', saldoInicial: 0, fechaInicial: '2026-01-01T00:00', vence }] }, almacen);
  const { registro, visto } = telefono({ viejos: 4 });
  await avisar(registro, { almacen, enviar: async () => ({ revision: 1, cambios: {} }) });
  assert.deepEqual([visto.avisos[0].data, visto.cerrados], ['ahorros', 2]);
});

const comida = { id: 'comida', nombre: 'Comida', subtipos: [], presupuesto: { monto: 1000000 } };
const soda = (id, monto, extra) => ({ ...suelto(id), comercio: 'SODA EJEMPLO', monto, categoriaId: 'comida', estado: 'ok', ...extra });
const llega = (antes, nuevos, datos) => novedades(con({ movimientos: antes, ...datos }), con({ movimientos: [...antes, ...nuevos], ...datos }), HOY);

test('cada compra guardada dice qué fue, cuánto y dónde quedó', () => {
  assert.deepEqual(llega([], [soda('a', 450000)]), [{ titulo: 'SODA EJEMPLO · ₡4.500', cuerpo: 'Guardado en Comida.', destino: 'editar/a' }]);
  assert.deepEqual(llega([], [soda('a', 450000, { categoriaId: undefined, estado: 'por_revisar' })]),
    [{ titulo: 'SODA EJEMPLO · ₡4.500', cuerpo: 'Guardado, falta que lo revises.', destino: 'revisar/a' }]);
  assert.deepEqual(llega([], [{ ...suelto('sinpe-1'), tipo: 'ingreso', monto: 800000 }]),
    [{ titulo: 'SINPE recibido · +₡8.000', cuerpo: 'Guardado, falta que lo revises.', destino: 'revisar/sinpe-1' }]);
  assert.deepEqual(llega([], [soda('a', 1250, { moneda: 'USD', montoCuenta: 625000 })])[0].titulo, 'SODA EJEMPLO · $12,50');
});

test('un traspaso que entra solo se puede corregir, y el que falta confirmar pregunta', () => {
  const mm = { id: 'mm', nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD', saldoInicial: 0, fechaInicial: '2026-12-20T08:00' };
  const usd = { ...banco, id: 'usd', nombre: 'BAC $', moneda: 'USD' };
  const cuentas = [banco, usd, mm];
  const config = { feriados: [], tasaRef: 500 };
  const directo = (extra) => ({ ...suelto('sinpe-1'), monto: 5000, moneda: 'USD', cuentaId: 'usd', directo: true, ...extra });
  assert.deepEqual(llega([], [directo({ tipo: 'traslado', destinoId: 'mm', estado: 'ok' })], { cuentas, config }),
    [{ titulo: 'Traspaso a Multimoney · $50', cuerpo: 'Si no fue eso, tócalo.', destino: 'editar/sinpe-1' }]);
  assert.deepEqual(llega([], [directo()], { cuentas, config }), [{ titulo: '¿Lo pasaste a Multimoney?', cuerpo: 'Transferencia enviada · $50.', destino: 'revisar/sinpe-1' }]);
  assert.equal(llega([], [directo({ tipo: 'traslado', destinoId: 'mm', estado: 'ok', directo: undefined })], { cuentas, config })[0].cuerpo, 'Guardado.');
  assert.equal(llega([], [directo({ estado: 'ok', categoriaId: 'comida' })], { cuentas, config })[0].cuerpo, 'Guardado en Comida.');
  assert.equal(llega([], [directo()], { config, cuentas: [...cuentas, { ...mm, id: 'otra' }] })[0].titulo, '¿A cuál de tus cuentas lo pasaste?');
});

test('lo que estaba esperando avisa cuando deja de estar ignorado', () => {
  const espera = soda('a', 450000, { estado: 'ignorado' });
  const ver = (estado) => novedades(con({ movimientos: [espera] }), con({ movimientos: [{ ...espera, estado }] }), HOY).map(({ destino }) => destino);
  assert.deepEqual([ver('ok'), ver('por_revisar'), ver('ignorado')], [['editar/a'], ['revisar/a'], []]);
});

test('varias a la vez van en un solo aviso', () => {
  const cinco = [1, 2, 3, 4, 5].map((i) => soda(`c${i}`, i * 100000));
  assert.deepEqual(llega([], cinco.slice(0, 2)), [{ titulo: '2 movimientos guardados', cuerpo: 'SODA EJEMPLO · ₡1.000 y SODA EJEMPLO · ₡2.000.', destino: 'movimientos' }]);
  assert.equal(llega([], cinco)[0].cuerpo, 'SODA EJEMPLO · ₡1.000, SODA EJEMPLO · ₡2.000, SODA EJEMPLO · ₡3.000 y 2 más.');
});

test('no avisa de lo que anotaste tú, lo ignorado ni lo que ya estaba', () => {
  assert.deepEqual(llega([soda('a', 100)], [soda('b', 100, { origen: 'manual' }), soda('c', 100, { estado: 'ignorado' })]), []);
});

test('al cruzar el 80 % o el 100 % sale otro aviso, una sola vez por cada nivel', () => {
  const datos = { categorias: [comida] };
  const tope = (antes, nuevos) => llega(antes, nuevos, datos)[1];
  assert.equal(tope([], [soda('a', 799900)]), undefined);
  assert.deepEqual(tope([soda('a', 700000)], [soda('b', 150000)]), { titulo: 'Ya vas por el 85\u00a0% de Comida', cuerpo: 'Te quedan ₡1.500 hasta el 14 ene.', destino: 'analisis/2026-12-31/comida' });
  assert.equal(tope([soda('a', 850000)], [soda('b', 100000)]), undefined);
  assert.deepEqual(tope([soda('a', 850000)], [soda('b', 150000)]), { titulo: 'Llegaste al tope de Comida', cuerpo: 'Es lo que pusiste hasta el 14 ene.', destino: 'analisis/2026-12-31/comida' });
  assert.deepEqual(tope([soda('a', 700000)], [soda('b', 500000)]), { titulo: 'Te pasaste en Comida', cuerpo: 'Vas ₡2.000 por encima del tope.', destino: 'analisis/2026-12-31/comida' });
  assert.equal(tope([soda('a', 1200000)], [soda('b', 500000)]), undefined);
  assert.equal(tope([soda('a', 700000)], [soda('b', 500000, { fecha: '2026-12-29T10:00' })]), undefined, 'lo de la quincena pasada no cuenta en esta');
  assert.equal(tope([soda('a', 700000)], [soda('b', 500000, { estado: 'por_revisar', categoriaId: undefined })]), undefined, 'sin categoría todavía no se sabe');
});

test('dos topes cruzados por la misma compra dan un solo aviso, con el más grave primero', () => {
  const transporte = { id: 'transporte', nombre: 'Transporte', subtipos: [
    { id: 'uber', nombre: 'Uber', presupuesto: { monto: 500000 } }, { id: 'didi', nombre: 'Didi', presupuesto: { monto: 250000 } }] };
  const viaje = (id, monto) => soda(id, monto, { categoriaId: 'transporte', subtipoId: 'uber' });
  const [, tope, ...otros] = llega([viaje('a', 100000)], [viaje('b', 520000)], { categorias: [transporte] });
  assert.deepEqual(tope, { titulo: 'Te pasaste en Uber', cuerpo: 'Vas ₡1.200 por encima del tope. Ya vas por el 82\u00a0% de Transporte.', destino: 'analisis/2026-12-31/transporte' });
  assert.deepEqual(otros, []);
});

test('un pago fijo que se enlaza solo no gasta el tope', () => {
  const fijos = [{ id: 'sp', nombre: 'Spotify', monto: 350000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-08' }];
  const cobro = (id, extra) => soda(id, 350000, { comercio: 'SPOTIFY', ...extra });
  const previo = cobro('viejo', { fecha: '2026-12-08T03:00', fijoId: 'sp' });
  const datos = { categorias: [comida], fijos };
  assert.deepEqual(llega([previo, soda('a', 700000)], [cobro('nuevo')], datos).map(({ titulo }) => titulo), ['SPOTIFY · ₡3.500']);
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
  assert.deepEqual(visto.avisos, [{ titulo: 'Te aviso al guardar cada movimiento', body: undefined, data: 'inicio' }]);
});

test('si el cobro ya llegó por correo, de noche no dice que vence', async () => {
  const { almacen } = await conMovimientoNuevo();
  const hoy = ahora().slice(0, 10);
  const actualizado = '2026-12-24T00:00:00.000Z';
  const cobro = (extra) => ({ ...suelto('cobro'), tipo: 'gasto', comercio: 'SPOTIFY', monto: 350000, categoriaId: 'casa', estado: 'ok', fecha: `${hoy}T03:00`, actualizado, ...extra });
  const fijos = [{ id: 'sp', nombre: 'Spotify', monto: 350000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: hoy, actualizado }];
  const titulo = async (movimientos) => {
    const enviar = async () => ({ revision: 2, cambios: { fijos, movimientos } });
    await sincronizar({ almacen, enviar });
    const { registro, visto } = telefono();
    await avisar(registro, { almacen, enviar });
    return visto.avisos[0].titulo;
  };
  const anterior = cobro({ id: 'anterior', fecha: `${sumarDias(hoy, -31)}T03:00`, fijoId: 'sp' });
  assert.equal(await titulo([anterior]), 'Spotify vence hoy');
  assert.equal(await titulo([anterior, cobro()]), 'Te aviso al guardar cada movimiento');
});

test('al día siguiente del corte recuerda cuadrar la tarjeta, hasta que se cuadra', () => {
  const pagada = { ...visa, deudaInicial: [] };
  const titulo = (hoy, extra) => avisoDe(con({ cuentas: [banco, { ...pagada, ...extra }] }), hoy);
  assert.equal(titulo('2026-12-28'), null);
  assert.deepEqual(titulo('2026-12-29'), { titulo: 'Cerró el corte de Visa: cuádralo', destino: 'cuadre' });
  assert.equal(titulo('2026-12-31', {}).destino, 'cuadre');
  assert.equal(titulo('2027-01-01'), null);
  assert.equal(titulo('2026-12-29', { cuadrado: '2026-12-28' }), null);
  assert.ok(fechasDeAviso(con({ cuentas: [banco, pagada] }), '2026-12-24').includes('2026-12-29'));
});

test('la noche del día de pago invita a ver cómo te fue, si la quincena estuvo completa', () => {
  assert.equal(avisoDe(con({}), '2027-01-14'), null);
  assert.deepEqual(avisoDe(con({}), '2027-01-15'), { titulo: 'Mira cómo te fue en la quincena', destino: 'cierre' });
  assert.equal(avisoDe(con({}), '2027-01-16'), null);
  assert.equal(avisoDe(con({ cuentas: [{ ...banco, fechaInicial: '2027-01-03T08:00' }] }), '2027-01-15'), null);
});

test('un cobro que parece doble se avisa como pregunta, con lo que se cobró', () => {
  const cobro = (id, extra) => ({ ...suelto(id), comercio: 'SODA EJEMPLO', estado: 'ok', categoriaId: 'comida', ...extra });
  const antes = con({ movimientos: [cobro('a')] });
  const [aviso] = novedades(antes, con({ movimientos: [cobro('a'), cobro('b')] }), HOY);
  assert.deepEqual(aviso, { titulo: '¿Te cobraron dos veces?', cuerpo: 'SODA EJEMPLO · ₡1.', destino: 'revisar/b' });
});

const APARATO = 'https://web.push.apple.com/x';
const hace = (minutos) => new Date(Date.now() - minutos * 60000).toISOString();
async function conRegistro(avisos, { recibido } = {}) {
  const almacen = almacenFalso();
  await renovarAvisos(telefono().registro, con({}), HOY, CONEXION, { almacen, enviar: async () => {} });
  if (recibido) await almacen((_, meta) => ({ meta: { ...meta, recibido } }));
  await sincronizar({ almacen, enviar: async () => ({ revision: 1, cambios: {}, avisos }) });
  return (await cargar(almacen)).avisosApagados;
}

test('dice que los avisos se apagaron si el servidor ya no conoce este teléfono', async () => {
  assert.equal(await conRegistro({ suscripcion: APARATO }), false);
  assert.equal(await conRegistro({}), true);
  assert.equal(await conRegistro({ suscripcion: 'https://web.push.apple.com/otro' }), true);
  assert.equal(await conRegistro(undefined), false);
});

test('o si salió uno hace más de dos horas y nunca llegó', async () => {
  const salio = (minutos, recibido) => conRegistro({ suscripcion: APARATO, ultimo: hace(minutos) }, { recibido });
  assert.equal(await salio(119), false);
  assert.equal(await salio(121), true);
  assert.equal(await salio(121, hace(300)), true);
  assert.equal(await salio(121, hace(120)), false);
  assert.equal(await salio(121, hace(123)), false);
});

test('si el iPhone quitó el registro, se nota; al encenderlos de nuevo deja de decirlo', async () => {
  const almacen = almacenFalso();
  const apagados = async () => (await cargar(almacen)).avisosApagados;
  const enviar = async () => {};
  assert.equal(await apagados(), false);
  await renovarAvisos(telefono({ suscrito: false }).registro, con({}), HOY, CONEXION, { almacen, enviar });
  assert.equal(await apagados(), false);
  await renovarAvisos(telefono().registro, con({}), HOY, CONEXION, { almacen, enviar });
  await sincronizar({ almacen, enviar: async () => ({ revision: 1, cambios: {}, avisos: {} }) });
  assert.equal(await apagados(), true);
  await renovarAvisos(telefono({ suscrito: false }).registro, con({}), HOY, CONEXION, { almacen, enviar });
  assert.equal(await apagados(), true);
  await renovarAvisos(telefono().registro, con({}), HOY, CONEXION, { almacen, enviar, siempre: true });
  assert.equal(await apagados(), false);
});

test('al recibir un aviso el teléfono anota cuándo llegó, aunque no haya red', async () => {
  const { almacen } = await conMovimientoNuevo();
  await avisar(telefono().registro, { almacen, enviar: async () => { throw new Error('sin red'); } });
  assert.ok(Date.now() - Date.parse((await metaDe(almacen)).recibido) < 5000);
});

test('encender los avisos bota el registro viejo antes de pedir otro', async (t) => {
  const pasos = [];
  const viejo = { endpoint: 'https://web.push.apple.com/viejo', unsubscribe: async () => { pasos.push('cancelar'); } };
  let actual = viejo;
  const registro = { pushManager: {
    getSubscription: async () => actual,
    subscribe: async (opciones) => { pasos.push(['pedir', opciones]); actual = { endpoint: APARATO }; return actual; },
  } };
  const enviar = async (accion, datos) => { pasos.push([accion, datos?.suscripcion]); return { llave: 'L' }; };
  globalThis.Notification = { requestPermission: async () => 'granted' };
  t.after(() => { delete globalThis.Notification; });
  await activarAvisos(con({}), HOY, { registro, conexion: CONEXION, almacen: almacenFalso(), enviar });
  assert.deepEqual(pasos, [['llaveDeAvisos', undefined], 'cancelar', ['pedir', { userVisibleOnly: true, applicationServerKey: 'L' }], ['guardarAvisos', APARATO], ['probarAviso', undefined]]);
});
