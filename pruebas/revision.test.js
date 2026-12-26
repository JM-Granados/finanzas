import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticos } from '../docs/js/automaticos.js';
import { resumen } from '../docs/js/motor.js';
import { tasaDeFlex } from '../docs/js/movimientos.js';
import {
  asignarDigitos, borrarRegla, clasificar, correoAtrasado, descartarDigitos, digitosSinCuenta, faltanPorRevisar, guardarRegla, pendientes, personaDe, responderDePaso, responderDoble, responderPrestamo, responderRepetido,
  aceptarFijo, cuentasDeTraspaso, noEsFijo, nombreDeRegla, sePuedeRecordar, sinRecibo, tipoDeRegla, fijoSugerido,
} from '../docs/js/revision.js';

const HOY = '2026-03-12';
const CUENTAS = [
  { id: 'colones', nombre: 'BAC', clase: 'debito', moneda: 'CRC', ultimos4: ['3333'], saldoInicial: 10000000, fechaInicial: '2026-03-01T08:00' },
  { id: 'dolares', nombre: 'BAC $', clase: 'debito', moneda: 'USD', saldoInicial: 0, fechaInicial: '2026-03-01T08:00' },
  { id: 'visa', nombre: 'Visa', clase: 'credito', ultimos4: ['2222'], diaCorte: 28, diaPago: 11, fechaInicial: '2026-03-01T08:00' },
];
const hacer = (movimientos, extra) => ({
  cuentas: CUENTAS, movimientos, planes: [], deudas: [], fijos: [], apartados: [], categorias: [], correos: [], config: { tasaRef: 500, feriados: [] }, ...extra,
});
const compra = (extra) => ({
  id: 'bac-1', fecha: '2026-03-10T10:26', tipo: 'gasto', monto: 450000, moneda: 'CRC', cuentaId: 'visa', ultimos4: '2222',
  comercio: 'SODA EJEMPLO', origen: 'bac', estado: 'por_revisar', ...extra,
});
const sinpe = (extra) => ({
  id: 'sinpe-1', fecha: '2026-03-10T14:10', tipo: 'gasto', monto: 800000, moneda: 'CRC', cuentaId: 'colones', ultimos4: '3333',
  origen: 'bac', estado: 'por_revisar', ...extra,
});
const aMano = (extra) => ({
  id: 'x', fecha: '2026-03-11T08:00', tipo: 'gasto', monto: 450000, moneda: 'CRC', cuentaId: 'visa', categoriaId: 'comida', origen: 'manual', estado: 'ok', ...extra,
});
const preguntas = (estado) => pendientes(estado).map(({ m, pregunta }) => `${m.id} ${pregunta}`);

test('pregunta por lo pendiente, lo más nuevo primero', () => {
  const estado = hacer([compra(), sinpe(), compra({ id: 'listo', comercio: 'OTRA', estado: 'ok' }), compra({ id: 'no', estado: 'ignorado' })]);
  assert.deepEqual(preguntas(estado), ['sinpe-1 clasificar', 'bac-1 clasificar']);
});

test('una compra a crédito grande pregunta también por las cuotas', () => {
  const cuotas = (extra, config) => pendientes(hacer([compra(extra)], config && { config }))[0].cuotas;
  assert.equal(cuotas({ monto: 5000000 }), true);
  assert.equal(cuotas({ monto: 4999999 }), false);
  assert.equal(cuotas({ monto: 10000, moneda: 'USD' }), true);
  assert.equal(cuotas({ monto: 100, moneda: 'USD' }), false);
  assert.equal(cuotas({ monto: 100, moneda: 'USD' }, {}), true);
  assert.equal(cuotas({ monto: 5000000, cuentaId: 'colones' }), false);
});

const MULTIMONEY = { id: 'mm', nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD', saldoInicial: 0, fechaInicial: '2026-03-01T08:00' };
const directo = (extra) => sinpe({ cuentaId: 'dolares', ultimos4: '4444', monto: 5000, moneda: 'USD', directo: true, ...extra });

test('un débito directo pregunta si lo pasaste a tu cuenta de afuera', () => {
  const ver = (m, cuentas = [...CUENTAS, MULTIMONEY]) => pendientes(hacer([m], { cuentas })).map(({ pregunta, posibles }) => [pregunta, posibles?.map(({ id }) => id)])[0];
  assert.deepEqual(ver(directo()), ['traspaso', ['mm']]);
  assert.deepEqual(ver(directo(), [...CUENTAS, MULTIMONEY, { ...MULTIMONEY, id: 'otra' }]), ['traspaso', ['mm', 'otra']]);
  for (const extra of [{ vence: '2027-01-01' }, { terminado: '2026-03-01' }, { moneda: 'CRC' }]) assert.deepEqual(ver(directo(), [...CUENTAS, { ...MULTIMONEY, ...extra }]), ['clasificar', undefined]);
  assert.equal(ver(directo(), [...CUENTAS, { ...MULTIMONEY, id: 'otro-banco', clase: 'debito' }])[0], 'clasificar');
  assert.equal(ver(directo({ directo: undefined }))[0], 'clasificar');
  assert.equal(ver(directo({ tipo: 'ingreso' }))[0], 'clasificar');
  assert.equal(ver(directo({ cuentaId: undefined }), [...CUENTAS.map((c) => ({ ...c, ultimos4: ['4444'] })), MULTIMONEY])[0], 'completar');
  assert.equal(ver(directo({ tipo: 'traslado', destinoId: 'mm', estado: 'ok' })), undefined);
});

test('decir que sí lo deja como traspaso, y decir que no pregunta qué fue', () => {
  const cuentas = [...CUENTAS, MULTIMONEY];
  const estado = hacer([directo()], { cuentas });
  const { movimientos: [si] } = clasificar(estado, directo(), { tipo: 'ahorro', ahorroId: 'mm' }, HOY);
  assert.deepEqual([si.tipo, si.cuentaId, si.destinoId, si.estado, si.editado, si.directo], ['traslado', 'dolares', 'mm', 'ok', true, true]);
  const { movimientos: [no] } = responderRepetido(directo(), false);
  assert.deepEqual(pendientes(hacer([no], { cuentas })).map(({ pregunta }) => pregunta), ['clasificar']);
});

test('un SINPE puede ser un traspaso a cualquier cuenta tuya, menos a la misma o a una tarjeta', () => {
  const cuentas = [...CUENTAS, MULTIMONEY, { ...MULTIMONEY, id: 'era-debito', clase: 'credito', moneda: 'CRC' }, { id: 'efectivo', nombre: 'Efectivo', clase: 'debito', moneda: 'CRC', efectivo: true }, { ...MULTIMONEY, id: 'viejo', moneda: 'CRC', terminado: '2026-03-01' }];
  const estado = hacer([sinpe()], { cuentas });
  assert.deepEqual(cuentasDeTraspaso(estado, sinpe()).map(({ id }) => id), ['efectivo']);
  assert.deepEqual(cuentasDeTraspaso(estado, directo()).map(({ id }) => id), ['mm']);
  assert.deepEqual(cuentasDeTraspaso(estado, {}).map(({ id }) => id), ['colones', 'dolares', 'mm', 'efectivo'], 'una regla sirve para cualquier moneda');
  const { movimientos: [m] } = clasificar(estado, sinpe(), { tipo: 'ahorro', ahorroId: 'efectivo' }, HOY);
  assert.deepEqual([m.tipo, m.destinoId], ['traslado', 'efectivo']);
  for (const ahorroId of ['colones', 'visa', 'mm', 'viejo', undefined]) assert.throws(() => clasificar(estado, sinpe(), { tipo: 'ahorro', ahorroId }, HOY), /Elige la cuenta/, ahorroId);
});

test('los dígitos desconocidos se preguntan una vez, no por cada movimiento', () => {
  const sinCuenta = { cuentaId: undefined, ultimos4: '9999' };
  const estado = hacer([compra(sinCuenta), compra({ ...sinCuenta, id: 'bac-2' }), sinpe()]);
  assert.deepEqual(digitosSinCuenta(estado).map(({ digitos, movimientos }) => [digitos, movimientos.length]), [['9999', 2]]);
  assert.deepEqual(preguntas(estado), ['sinpe-1 clasificar']);
  assert.equal(faltanPorRevisar(estado), 2);
});

test('al decir de qué cuenta son, los movimientos la reciben y el servidor aún puede clasificarlos', () => {
  const estado = hacer([
    compra({ cuentaId: undefined, ultimos4: '9999' }),
    compra({ id: 'bac-2', cuentaId: undefined, ultimos4: '9999', moneda: 'USD' }),
    compra({ id: 'bac-3', cuentaId: undefined, ultimos4: '8888' }),
  ]);
  const { cuentas, movimientos } = asignarDigitos(estado, '9999', 'colones');
  assert.deepEqual(cuentas[0].ultimos4, ['3333', '9999']);
  assert.deepEqual(movimientos.map(({ id, cuentaId, estado: e, editado }) => [id, cuentaId, e, editado]), [['bac-1', 'colones', 'por_revisar', undefined]]);
  assert.equal(asignarDigitos(estado, '9999', 'visa').movimientos.length, 2);
});

test('un cambio de Flex queda listo al conocer sus dos cuentas', () => {
  const flex = {
    id: 'flex-1', fecha: '2026-03-10T16:29', tipo: 'traslado', monto: 5000, moneda: 'USD', montoDestino: 2500000, monedaDestino: 'CRC',
    ultimos4: '4444', ultimos4Destino: '3333', destinoId: 'colones', origen: 'flex', estado: 'por_revisar',
  };
  const estado = hacer([flex]);
  assert.deepEqual(digitosSinCuenta(estado).map(({ digitos }) => digitos), ['4444']);
  assert.deepEqual(asignarDigitos(estado, '4444', 'dolares').movimientos.map((m) => [m.cuentaId, m.destinoId, m.estado]), [['dolares', 'colones', 'ok']]);
});

test('los dígitos que no son tuyos se ignoran', () => {
  const estado = hacer([compra({ cuentaId: undefined, ultimos4: '9999' }), sinpe()]);
  const { movimientos, config: [config] } = descartarDigitos(estado, '9999');
  assert.deepEqual(movimientos.map(({ id, estado: e, editado }) => [id, e, editado]), [['bac-1', 'ignorado', true]]);
  assert.deepEqual([config.id, config.tasaRef, config.digitosAjenos], ['config', 500, ['9999']]);
  assert.deepEqual(descartarDigitos({ ...estado, config: { digitosAjenos: ['8888'] } }, '9999').config[0].digitosAjenos, ['8888', '9999']);
});

test('los dígitos de una cuenta cerrada se vuelven a preguntar', () => {
  const cuentas = CUENTAS.map((cuenta) => (cuenta.id === 'visa' ? { ...cuenta, terminado: '2026-03-01' } : cuenta));
  assert.deepEqual(digitosSinCuenta(hacer([compra({ cuentaId: undefined })], { cuentas })).map(({ digitos }) => digitos), ['2222']);
  assert.deepEqual(digitosSinCuenta(hacer([compra({ cuentaId: undefined })])), []);
});

test('una compra en dólares con cuenta en colones se completa en el editor', () => {
  assert.deepEqual(preguntas(hacer([compra({ cuentaId: undefined, ultimos4: '3333', moneda: 'USD' })])), ['bac-1 completar']);
});

test('pregunta si es el mismo que anotaste a mano, aunque ya estuviera clasificado', () => {
  for (const estado of ['ok', 'por_revisar']) assert.deepEqual(preguntas(hacer([compra({ estado }), aMano()])), ['bac-1 repetido'], estado);
  const distintos = [{ monto: 450001 }, { moneda: 'USD' }, { fecha: '2026-03-12T00:01' }, { tipo: 'ingreso' }, { tipo: 'ajuste_menos' }, { origen: 'bac', editado: true }];
  for (const cambio of distintos) assert.deepEqual(preguntas(hacer([compra({ estado: 'ok' }), aMano(cambio)])), [], JSON.stringify(cambio));
  assert.deepEqual(preguntas(hacer([compra({ estado: 'ok', editado: true }), aMano()])), []);
});

test('si es el mismo queda uno solo; si son dos, no vuelve a preguntar', () => {
  const m = compra({ estado: 'ok', categoriaId: 'comida' });
  const despues = (esElMismo) => {
    const [respuesta] = responderRepetido(m, esElMismo).movimientos;
    const estado = hacer([respuesta, aMano()]);
    return [respuesta.estado, preguntas(estado).length, resumen(estado, HOY).comprometido];
  };
  assert.deepEqual(despues(true), ['ignorado', 0, 450000]);
  assert.deepEqual(despues(false), ['ok', 0, 900000]);
  assert.equal(responderRepetido(compra(), false).movimientos[0].estado, 'por_revisar');
});

test('de paso se pregunta una vez por las dos mitades', () => {
  const sale = sinpe({ tipo: 'de_paso_salida' });
  const entra = sinpe({ id: 'sinpe-2', tipo: 'de_paso_entrada', fecha: '2026-03-10T14:08' });
  const [{ m, pregunta, otro }, ...resto] = pendientes(hacer([entra, sale]));
  assert.deepEqual([m.id, pregunta, otro.id, resto.length], ['sinpe-1', 'de_paso', 'sinpe-2', 0]);
  const ver = (si) => responderDePaso(m, otro, si).movimientos.map((x) => `${x.id} ${x.tipo} ${x.estado} ${x.editado}`);
  assert.deepEqual(ver(true), ['sinpe-1 de_paso_salida ok true', 'sinpe-2 de_paso_entrada ok true']);
  assert.deepEqual(ver(false), ['sinpe-1 gasto por_revisar true', 'sinpe-2 ingreso por_revisar true']);
  assert.deepEqual(pendientes(hacer(responderDePaso(m, otro, false).movimientos)).map((p) => p.pregunta), ['clasificar', 'clasificar']);
  assert.equal(pendientes(hacer([sale]))[0].otro, undefined);
  assert.equal(responderDePaso(sale, undefined, true).movimientos.length, 1);
});

test('si a una mitad le falta la cuenta, primero se pregunta eso', () => {
  const sale = sinpe({ tipo: 'de_paso_salida' });
  const entra = sinpe({ id: 'sinpe-2', tipo: 'de_paso_entrada', cuentaId: undefined, ultimos4: undefined, fecha: '2026-03-10T14:08' });
  assert.deepEqual(preguntas(hacer([entra, sale])), ['sinpe-2 completar']);
});

test('clasificar una compra la deja lista y conserva lo que trajo el correo', () => {
  const estado = hacer([compra({ fechaCargo: '2026-03-10T11:00' })]);
  const { movimientos: [m], config, planes } = clasificar(estado, estado.movimientos[0], { categoriaId: 'comida', subtipoId: 'restaurante' }, HOY);
  assert.deepEqual([m.estado, m.editado, m.comercio, m.origen, m.categoriaId, m.fechaCargo], ['ok', true, 'SODA EJEMPLO', 'bac', 'comida', '2026-03-10T11:00']);
  assert.deepEqual([config, planes], [undefined, undefined]);
});

test('"siempre" guarda la regla y resuelve de una vez las otras del mismo comercio', () => {
  const estado = hacer([
    compra(), compra({ id: 'bac-2', fecha: '2026-03-09T10:00' }), compra({ id: 'bac-3', comercio: 'OTRA' }),
    compra({ id: 'bac-4', monto: 5000000 }), compra({ id: 'bac-5', estado: 'ok', categoriaId: 'casa' }),
  ], { config: { tasaRef: 500, reglasCategoria: { OTRA: { categoriaId: 'casa' } } } });
  const r = clasificar(estado, estado.movimientos[0], { categoriaId: 'comida', subtipoId: 'restaurante', siempre: true }, HOY);
  assert.deepEqual(r.config[0].reglasCategoria, { OTRA: { categoriaId: 'casa' }, 'SODA EJEMPLO': { categoriaId: 'comida', subtipoId: 'restaurante' } });
  assert.equal(r.config[0].id, 'config');
  assert.deepEqual(r.movimientos.map(({ id }) => id), ['bac-1', 'bac-2']);
});

test('"siempre" vale para todas las sucursales, sin tocar devoluciones ni otros comercios', () => {
  const estado = hacer([
    compra({ comercio: 'SUPER EJEMPLO 24' }), compra({ id: 'bac-2', comercio: 'Súper Ejemplo #7' }), compra({ id: 'bac-3', comercio: 'SUPER EJEMPLOS' }),
    compra({ id: 'devolucion-1', comercio: 'SUPER EJEMPLO 24', tipo: 'ingreso' }),
  ], { config: { reglasCategoria: { 'Super ejemplo': { categoriaId: 'casa' }, Otra: { categoriaId: 'casa' } } } });
  const r = clasificar(estado, estado.movimientos[0], { categoriaId: 'comida', siempre: true }, HOY);
  assert.deepEqual(r.config[0].reglasCategoria, { Otra: { categoriaId: 'casa' }, 'SUPER EJEMPLO': { categoriaId: 'comida' } });
  assert.deepEqual(r.movimientos.map(({ id }) => id), ['bac-1', 'bac-2']);
});

test('el nombre de la regla pierde el número de sucursal, menos si queda una palabra que usan todos', () => {
  const nombre = (comercio) => nombreDeRegla({ comercio });
  assert.equal(nombre('SUPER EJEMPLO 24'), 'SUPER EJEMPLO');
  assert.equal(nombre('EJEMPLO #12'), 'EJEMPLO');
  assert.equal(nombre('EJEMPLO - 003 '), 'EJEMPLO');
  assert.equal(nombre('EJEMPLO 24 HORAS'), 'EJEMPLO 24 HORAS');
  for (const comercio of ['SUPER 24', 'Farmacia 3', 'SODA #2', 'LA 27', '4X4 99', '1234']) assert.equal(nombre(comercio), comercio);
  assert.equal(nombreDeRegla({ concepto: 'clase 2' }), 'clase 2');
});

test('un cobro de Uber sin recibo se nota, no se recuerda, y se puede decir que no se cobró', () => {
  const m = compra({ comercio: 'UBER *TRIP' });
  assert.deepEqual([sinRecibo(m), sePuedeRecordar(m)], [true, false]);
  for (const otro of [{ comercio: 'UBER *ONE' }, { comercio: 'HUBER' }, { comercio: 'Uber', origen: 'uber' }, { comercio: undefined }]) {
    assert.equal(sinRecibo(compra(otro)), false, JSON.stringify(otro));
  }
  assert.deepEqual(preguntas(hacer(responderRepetido(m, true).movimientos)), []);
});

test('una devolución no enseña una regla para las compras de ese comercio', () => {
  const devuelto = compra({ id: 'devolucion-1', tipo: 'ingreso' });
  assert.equal(sePuedeRecordar(devuelto), false);
  assert.equal(sePuedeRecordar(compra()), true);
  assert.equal(clasificar(hacer([devuelto]), devuelto, { categoriaId: 'ingresos', siempre: true }, HOY).config, undefined);
});

test('en un SINPE enviado "siempre" recuerda la palabra', () => {
  const estado = hacer([sinpe({ concepto: 'Clases de inglés', descripcion: 'Clases de inglés' })]);
  const con = (datos) => clasificar(estado, estado.movimientos[0], { siempre: true, ...datos }, HOY);
  assert.deepEqual(con({ tipo: 'gasto', categoriaId: 'casa' }).config[0].palabras, { 'Clases de inglés': { accion: 'gasto', categoriaId: 'casa' } });
  assert.deepEqual(con({ tipo: 'presto' }).config[0].palabras, { 'Clases de inglés': { accion: 'prestamo' } });
  assert.deepEqual(con({ tipo: 'gasto', categoriaId: 'casa' }).movimientos[0].descripcion, 'Clases de inglés');
});

test('sin categoría no se guarda un gasto, y un préstamo no la necesita', () => {
  const estado = hacer([sinpe()]);
  assert.throws(() => clasificar(estado, estado.movimientos[0], { tipo: 'gasto' }, HOY), /categoría/);
  const [m] = clasificar(estado, estado.movimientos[0], { tipo: 'presto', categoriaId: 'comida' }, HOY).movimientos;
  assert.deepEqual([m.tipo, m.categoriaId, m.estado], ['presto', undefined, 'ok']);
});

test('pasar una compra a tasa cero crea su plan', () => {
  const estado = hacer([compra({ monto: 6000000 })]);
  const r = clasificar(estado, estado.movimientos[0], { categoriaId: 'comida', cuotas: 6 }, HOY);
  assert.deepEqual([r.planes[0].plazo, r.planes[0].total, r.planes[0].comercio, r.movimientos[0].planId], [6, 6000000, 'SODA EJEMPLO', r.planes[0].id]);
});

test('los correos no entendidos también cuentan', () => {
  assert.equal(faltanPorRevisar(hacer([], { correos: [{ id: 'a', resultado: 'no_entendido' }, { id: 'b', resultado: 'visto' }] })), 1);
});

test('avisa si los correos llevan más de dos horas sin revisarse', () => {
  const con = (correo, sincronizado = '2026-03-12T12:00:00.000Z') => correoAtrasado({ correo, sincronizado });
  assert.equal(con('2026-03-12T09:59:00.000Z'), true);
  assert.equal(con('2026-03-12T10:01:00.000Z'), false);
  assert.equal(con(undefined), false);
});

test('el dólar sale del último cambio de Flex', () => {
  const flex = { origen: 'flex', fecha: '2026-03-10T16:29', moneda: 'USD', monto: 3500, montoDestino: 1539125, monedaDestino: 'CRC' };
  assert.equal(tasaDeFlex([flex]), 439.75);
  const compraDeDolares = { ...flex, fecha: '2026-03-11T10:00', moneda: 'CRC', monto: 2250000, montoDestino: 5000, monedaDestino: 'USD' };
  assert.equal(tasaDeFlex([compraDeDolares, flex]), 450);
  assert.equal(tasaDeFlex([aMano()]), undefined);
});

test('un préstamo sin persona se pregunta, aunque el servidor lo haya dado por listo', () => {
  const presto = sinpe({ tipo: 'presto', estado: 'ok', concepto: 'Préstamo Ana' });
  assert.deepEqual(preguntas(hacer([presto])), ['sinpe-1 prestamo']);
  assert.deepEqual(preguntas(hacer([sinpe({ tipo: 'me_prestan' })])), ['sinpe-1 prestamo']);
  assert.deepEqual(preguntas(hacer([{ ...presto, deudaId: 'ana' }])), []);
  assert.deepEqual(preguntas(hacer([{ ...presto, estado: 'ignorado' }])), []);
  assert.deepEqual(preguntas(hacer([{ ...presto, estado: 'por_revisar', cuentaId: undefined, ultimos4: undefined }])), ['sinpe-1 completar']);
});

test('al responder un préstamo queda listo y con su persona', () => {
  const m = sinpe({ tipo: 'me_prestan', concepto: 'Préstamo' });
  const { movimientos: [listo], deudas: [deuda] } = responderPrestamo(hacer([m]), m, { persona: 'Ana' });
  assert.deepEqual([listo.estado, listo.editado, listo.deudaId, deuda.clase], ['ok', true, deuda.id, 'me_prestaron']);
  assert.deepEqual(preguntas(hacer([listo], { deudas: [deuda] })), []);
});

test('sugiere el nombre que escribiste en el SINPE', () => {
  const nombre = (concepto) => personaDe({ concepto });
  assert.equal(nombre('Préstamo Ana'), 'Ana');
  assert.equal(nombre('prestamo a Ana Rojas'), 'Ana Rojas');
  assert.equal(nombre('Pago del préstamo de Delia'), 'Delia');
  assert.equal(nombre('préstamo'), '');
  assert.equal(nombre(undefined), '');
});

test('un préstamo perdido no se confunde con un correo del mismo monto', () => {
  const perdido = aMano({ cuentaId: undefined, deudaId: 'ana', fecha: '2026-03-10T08:00' });
  assert.deepEqual(preguntas(hacer([compra({ estado: 'ok' }), perdido])), []);
});

test('una regla se puede cambiar o borrar sin tocar las demás ni el resto de la configuración', () => {
  const config = {
    tasaRef: 500, feriados: [], reglasCategoria: { 'SODA EJEMPLO': { categoriaId: 'comida', subtipoId: 'antojos' }, SUPER: { categoriaId: 'comida' } },
    palabras: { cesped: { accion: 'gasto', categoriaId: 'casa' } },
  };
  const estado = hacer([compra()], { config });
  const cambiada = guardarRegla(estado, 'reglasCategoria', 'SODA EJEMPLO', { categoriaId: 'salud' });
  assert.deepEqual(cambiada, { config: [{ ...config, id: 'config', reglasCategoria: { 'SODA EJEMPLO': { categoriaId: 'salud' }, SUPER: { categoriaId: 'comida' } } }] });
  assert.deepEqual(guardarRegla(estado, 'palabras', 'cesped', { tipo: 'de_paso_salida', categoriaId: 'casa' }).config[0].palabras, { cesped: { accion: 'de_paso' } });
  assert.throws(() => guardarRegla(estado, 'palabras', 'cesped', { tipo: 'gasto' }), /categoría/);
  assert.deepEqual(borrarRegla(estado, 'reglasCategoria', 'SODA EJEMPLO'), { config: [{ ...config, id: 'config', reglasCategoria: { SUPER: { categoriaId: 'comida' } } }] });
});

test('una regla se lee como el tipo de movimiento que produce', () => {
  assert.deepEqual([{ accion: 'gasto' }, { accion: 'de_paso' }, { accion: 'prestamo' }, { accion: 'pago_prestamo' }, { categoriaId: 'comida' }].map(tipoDeRegla),
    ['gasto', 'de_paso_salida', 'presto', 'abono_mio', 'gasto']);
});

test('dos cobros iguales en menos de dos horas preguntan una vez, aunque ya estuvieran clasificados', () => {
  const otra = (id, hora, extra) => compra({ id, fecha: `2026-03-10T${hora}`, estado: 'ok', categoriaId: 'comida', ...extra });
  const primera = otra('bac-1', '10:26');
  assert.deepEqual(preguntas(hacer([primera, otra('bac-2', '12:25')])), ['bac-2 doble']);
  assert.deepEqual(preguntas(hacer([otra('bac-2', '10:26'), primera])), ['bac-2 doble']);
  for (const distinta of [otra('bac-2', '12:26'), otra('bac-2', '10:40', { monto: 450001 }), otra('bac-2', '10:40', { comercio: 'OTRA' }), otra('bac-2', '10:40', { moneda: 'USD' }),
    otra('bac-2', '10:40', { cuentaId: 'colones' }), otra('bac-2', '10:40', { estado: 'ignorado' }), otra('bac-2', '10:40', { tipo: 'ingreso' }), otra('bac-2', '10:40', { editado: true })]) {
    assert.deepEqual(preguntas(hacer([primera, distinta])), [], JSON.stringify(distinta));
  }
  assert.deepEqual(preguntas(hacer([primera, otra('bac-2', '10:40', { origen: 'uber' })])), []);
  assert.deepEqual(preguntas(hacer([sinpe({ estado: 'ok' }), sinpe({ id: 'sinpe-2', estado: 'ok' })])), []);
});

test('un cobro doble queda marcado para reclamar y sigue contando; si eran dos compras no vuelve a preguntar', () => {
  const estado = hacer([compra({ estado: 'ok' }), compra({ id: 'bac-2', estado: 'ok' })]);
  const [{ m, otro }] = pendientes(estado);
  assert.equal(otro.id, 'bac-1');
  const { movimientos: [doble] } = responderDoble(m);
  assert.deepEqual([doble.descripcion, doble.estado, doble.editado], ['Cobro doble, por reclamar', 'ok', true]);
  for (const { movimientos: [resuelto] } of [responderDoble(m), responderRepetido(m, false)]) {
    assert.deepEqual(preguntas(hacer([otro, resuelto])), []);
  }
  const nueva = pendientes(hacer([compra(), compra({ id: 'bac-2' })]));
  assert.deepEqual(nueva.map(({ m: { id }, pregunta }) => `${id} ${pregunta}`), ['bac-1 clasificar', 'bac-2 doble']);
});

const cobro = (fecha, extra) => compra({ id: `bac-${fecha}`, fecha: `${fecha}T04:00`, comercio: 'STREAMING EJEMPLO', monto: 400000, estado: 'ok', categoriaId: 'entretenimiento', subtipoId: 'peliculas', ...extra });
const sugerido = (movimientos, extra) => fijoSugerido(hacer(movimientos, extra), HOY)?.m.id;

test('un cargo automático propone un pago fijo desde el primero', () => {
  assert.equal(sugerido([cobro('2026-03-10', { automatico: true })]), 'bac-2026-03-10');
  assert.equal(sugerido([cobro('2026-03-10')]), undefined);
  for (const extra of [{ estado: 'por_revisar' }, { estado: 'ignorado' }, { planId: 'p' }, { fijoId: 'f' }, { origen: 'uber' }, { tipo: 'ingreso' }, { comercio: undefined }]) {
    assert.equal(sugerido([cobro('2026-03-10', { automatico: true, ...extra })]), undefined, JSON.stringify(extra));
  }
  assert.equal(sugerido([cobro('2026-02-05', { automatico: true })]), 'bac-2026-02-05');
  assert.equal(sugerido([cobro('2026-02-04', { automatico: true })]), undefined, 'uno viejo ya no se propone');
});

test('dos cobros parecidos del mismo comercio, con un mes en medio, también lo proponen', () => {
  const dos = (antes, extra, ...otros) => sugerido([cobro(antes, extra), cobro('2026-03-10'), ...otros]);
  assert.equal(dos('2026-02-10'), 'bac-2026-03-10');
  assert.deepEqual([dos('2026-02-12'), dos('2026-02-13'), dos('2026-02-03'), dos('2026-02-02')], ['bac-2026-03-10', undefined, 'bac-2026-03-10', undefined]);
  assert.deepEqual([dos('2026-02-10', { monto: 320000 }), dos('2026-02-10', { monto: 319999 }), dos('2026-02-10', { monto: 500000 }), dos('2026-02-10', { monto: 500001 })], ['bac-2026-03-10', undefined, 'bac-2026-03-10', undefined]);
  assert.equal(dos('2026-02-10', { moneda: 'USD' }), undefined);
  assert.equal(dos('2026-02-10', { comercio: 'OTRO SITIO' }), undefined);
  assert.equal(dos('2026-02-10', {}, cobro('2026-02-25')), undefined, 'un lugar al que vas seguido no es un pago fijo');
  assert.equal(sugerido([cobro('2026-02-03'), cobro('2026-03-05'), cobro('2026-03-10')]), undefined, 'ni si dos de tus visitas quedaron a un mes');
  assert.equal(dos('2026-02-10', { comercio: 'STREAMING EJEMPLO 24' }), 'bac-2026-03-10');
});

test('no propone lo que ya es un pago fijo', () => {
  const nuevo = cobro('2026-03-10', { automatico: true });
  const fijo = { id: 'f', nombre: 'Mis series', monto: 400000, moneda: 'CRC', dia: 10, cadaMeses: 1, proximo: '2026-05-10', automatico: true };
  assert.equal(sugerido([cobro('2026-02-10', { fijoId: 'f' }), nuevo], { fijos: [fijo] }), undefined);
  assert.equal(sugerido([cobro('2026-02-10', { fijoId: 'f' }), nuevo]), undefined, 'si borraste el pago fijo, no insiste');
  assert.equal(sugerido([cobro('2026-02-10', { fijoId: 'f', monto: 1100000 }), nuevo], { fijos: [fijo] }), 'bac-2026-03-10', 'otra suscripción del mismo comercio sí');
  assert.equal(sugerido([nuevo], { fijos: [{ ...fijo, nombre: 'Streaming', monto: 390000 }] }), undefined, 'lo anotaste a mano antes del primer cobro');
  assert.equal(sugerido([nuevo], { fijos: [{ ...fijo, proximo: '2026-03-12' }] }), undefined, 'Inicio ya pregunta si ese cobro es el pago');
});

test('decir que sí lo crea, enlaza el cobro y el siguiente entra solo', () => {
  const nuevo = cobro('2026-03-10', { automatico: true, comercio: 'STREAMING EJEMPLO 24' });
  const estado = hacer([nuevo]);
  const { fijos: [{ id, ...fijo }], movimientos: [enlazado] } = aceptarFijo(estado, nuevo);
  assert.deepEqual(fijo, { nombre: 'STREAMING EJEMPLO', monto: 400000, moneda: 'CRC', dia: 10, cadaMeses: 1, proximo: '2026-04-10', automatico: true });
  assert.deepEqual(enlazado, { ...nuevo, fijoId: id });
  const despues = hacer([enlazado, cobro('2026-04-11', { comercio: 'STREAMING EJEMPLO 24', estado: 'por_revisar', categoriaId: undefined, subtipoId: undefined })], { fijos: [{ id, ...fijo }] });
  const { cambios } = automaticos(despues, '2026-04-12');
  assert.deepEqual([cambios.movimientos[0].fijoId, cambios.movimientos[0].categoriaId, cambios.fijos[0].proximo], [id, 'entretenimiento', '2026-05-10']);
  assert.equal(fijoSugerido(hacer([enlazado], { fijos: [{ id, ...fijo }] }), HOY), undefined);
  assert.equal('automatico' in aceptarFijo(estado, cobro('2026-03-10')).fijos[0], false, 'si no se cobra solo, te lo recuerdo');
  assert.equal(aceptarFijo(estado, cobro('2026-01-31')).fijos[0].dia, 31);
});

test('decir que no lo recuerda para todas sus sucursales', () => {
  const nuevo = cobro('2026-03-10', { automatico: true });
  const { config: [config] } = noEsFijo(hacer([nuevo], { config: { tasaRef: 500, feriados: [], noSonFijos: ['otro'] } }), nuevo);
  assert.deepEqual([config.id, config.noSonFijos, config.tasaRef], ['config', ['otro', 'streaming-ejemplo'], 500]);
  assert.equal(sugerido([nuevo], { config }), undefined);
  assert.equal(sugerido([{ ...nuevo, comercio: 'STREAMING EJEMPLO 31' }], { config }), undefined);
  assert.equal(sugerido([{ ...nuevo, comercio: 'GIMNASIO EJEMPLO' }], { config }), 'bac-2026-03-10');
});

test('clasificar un cargo automático no le quita la marca', () => {
  const nuevo = cobro('2026-03-10', { automatico: true, estado: 'por_revisar' });
  assert.equal(clasificar(hacer([nuevo]), nuevo, { categoriaId: 'casa' }, HOY).movimientos[0].automatico, true);
});
