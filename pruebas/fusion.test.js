import test from 'node:test';
import assert from 'node:assert/strict';
import { categoriasDe, reglasIniciales } from '../docs/js/registro.js';
import { resumen } from '../docs/js/motor.js';
import { cargarServidor } from './cargar.js';
import { compra, debitada, flex, sinpeTiempoReal, uber } from './correos-falsos.js';

const s = cargarServidor(['api.js', 'hoja.js', 'correos.js', 'parsers.js', 'fusion.js']);

const CUENTAS = [
  { id: 'colones', clase: 'debito', moneda: 'CRC', ultimos4: ['3333', '1111'], saldoInicial: 0, fechaInicial: '2026-01-01T00:00' },
  { id: 'dolares', clase: 'debito', moneda: 'USD', ultimos4: ['4444'], saldoInicial: 0, fechaInicial: '2026-01-01T00:00' },
  { id: 'credito', clase: 'credito', ultimos4: ['2222'], diaCorte: 28, diaPago: 11, fechaInicial: '2026-01-01T00:00' },
];
const REGLAS = { 'Soda Ejemplo': { categoriaId: 'comida', subtipoId: 'restaurante' } };

const fusionar = (movimientos, { cuentas = CUENTAS, deudas = [], config = { reglasCategoria: REGLAS, tasaRef: 500 }, ahora = '2026-03-10T23:59' } = {}) => {
  const entrada = structuredClone(movimientos);
  const una = structuredClone(s.fusionar(movimientos, cuentas, deudas, config, ahora));
  assert.deepEqual(movimientos, entrada, 'no cambia lo que recibe');
  assert.deepEqual(structuredClone(s.fusionar(una, cuentas, deudas, config, ahora)), una, 'repetir da lo mismo');
  return una;
};
const una = (movimiento, opciones) => fusionar([movimiento], opciones)[0];
const leer = (correo) => structuredClone(s.interpretar(correo).movimiento);

let numero = 0;
const sinpe = (tipo, concepto, extra) => ({
  id: `sinpe-${numero += 1}`, fecha: '2026-03-10T14:10', tipo, monto: 800000, moneda: 'CRC', ultimos4: '3333', origen: 'bac', estado: 'por_revisar',
  ...(concepto && { concepto, descripcion: concepto }), ...extra,
});
const sale = (concepto, extra) => sinpe('gasto', concepto, extra);
const entra = (concepto, extra) => sinpe('ingreso', concepto, { fecha: '2026-03-10T14:08', ...extra });
const ver = (m, ...campos) => campos.map((campo) => m[campo]);

test('una compra con regla queda lista; sin regla, por revisar', () => {
  const m = una(leer(compra()));
  assert.deepEqual(ver(m, 'cuentaId', 'categoriaId', 'subtipoId', 'estado'), ['colones', 'comida', 'restaurante', 'ok']);
  const otra = una(leer(compra({ comercio: 'TIENDA NUEVA' })));
  assert.deepEqual(ver(otra, 'cuentaId', 'categoriaId', 'estado'), ['colones', undefined, 'por_revisar']);
});

test('Uber, Uber Eats y DiDi ya traen su categoría', () => {
  assert.deepEqual(ver(una(leer(uber())), 'categoriaId', 'subtipoId', 'estado'), ['transporte', 'uber', 'ok']);
  assert.deepEqual(ver(una(leer(uber({ servicio: 'ordering' }))), 'categoriaId', 'subtipoId', 'estado'), ['comida', 'uber-eats', 'ok']);
  assert.deepEqual(ver(una(leer(compra({ comercio: 'DIDI' }))), 'categoriaId', 'subtipoId', 'estado'), ['transporte', 'didi', 'ok']);
});

test('la regla de un comercio vale para todas sus sucursales, y gana la más larga', () => {
  const reglasCategoria = { Ejemplo: { categoriaId: 'compras' }, 'Súper Ejemplo': { categoriaId: 'comida' }, 'SUPER EJEMPLO CAFE': { categoriaId: 'salidas' } };
  const categoria = (comercio) => una(leer(compra({ comercio })), { config: { reglasCategoria } }).categoriaId;
  assert.equal(categoria('SUPER EJEMPLO 24'), 'comida');
  assert.equal(categoria('DLC*SUPER EJEMPLO ESCAZU'), 'comida');
  assert.equal(categoria('SUPER EJEMPLO CAFE 3'), 'salidas');
  assert.equal(categoria('SUPEREJEMPLO'), undefined);
  assert.equal(una(leer(compra({ comercio: '***' })), { config: { reglasCategoria: { '-': { categoriaId: 'compras' } } } }).estado, 'por_revisar');
});

test('los comercios conocidos clasifican desde el primer día, y tu regla gana', () => {
  const [config] = reglasIniciales({ cuentas: [], categorias: [], config: {} }).config;
  assert.doesNotThrow(() => s.validar('config', [{ ...config, actualizado: '2026-03-10T20:00:00.000Z' }]));
  const lugar = (comercio, extra) => {
    const m = una(leer(compra({ comercio })), { config: { ...config, reglasCategoria: { ...config.reglasCategoria, ...extra } } });
    return [m.categoriaId, m.subtipoId, m.estado].join(' ');
  };
  assert.equal(lugar('MAXI PALI EJEMPLO 12'), 'comida supermercado ok');
  assert.equal(lugar('MAS X MENOS EJEMPLO'), 'comida supermercado ok');
  assert.equal(lugar("MCDONALD'S 7"), 'comida restaurante ok');
  assert.equal(lugar('NETFLIX.COM'), 'entretenimiento suscripciones ok');
  assert.equal(lugar('AMAZON PRIME*AB1'), 'entretenimiento suscripciones ok');
  assert.equal(lugar('FARMACIA WALMART'), 'salud farmacia ok');
  assert.equal(lugar('UBER *ONE'), 'entretenimiento suscripciones ok');
  assert.equal(lugar('TIENDA NUEVA'), '  por_revisar');
  assert.equal(lugar('WALMART EJEMPLO', { 'WALMART EJEMPLO': { categoriaId: 'casa' } }), 'casa  ok');
});

test('un cobro de Uber del BAC no cuenta mientras llega el recibo, y pregunta a las 48 horas', () => {
  const cobro = leer(compra({ comercio: 'UBER *TRIP' }));
  const estados = (ahora, ...recibos) => fusionar([cobro, ...recibos], { ahora }).map(({ estado }) => estado);
  assert.deepEqual(estados('2026-03-12T10:25'), ['ignorado']);
  assert.deepEqual(estados('2026-03-12T10:26'), ['por_revisar']);
  const [m] = fusionar([cobro], { ahora: '2026-03-12T10:26' });
  assert.deepEqual(ver(m, 'cuentaId', 'categoriaId', 'subtipoId'), ['colones', 'transporte', 'uber']);
  const recibo = (extra) => ({ ...leer(uber()), id: 'uber-x', fecha: '2026-03-10T10:20', fechaCargo: '2026-03-10T10:40', ...extra });
  const llegó = (extra) => estados('2026-03-20T00:00', recibo(extra))[0] === 'ignorado';
  assert.ok(llegó());
  assert.ok(llegó({ borrado: true }));
  assert.ok(llegó({ fecha: '2026-03-08T07:00', fechaCargo: '2026-03-11T10:26' }));
  assert.ok(!llegó({ fecha: '2026-03-08T07:00', fechaCargo: '2026-03-11T10:27' }));
  assert.ok(!llegó({ ultimos4: '2222' }));
  const lejos = { ultimos4: '2222', monto: 450000, fechaCargo: undefined };
  assert.ok(llegó({ ...lejos, fecha: '2026-03-17T10:26' }));
  assert.ok(!llegó({ ...lejos, fecha: '2026-03-17T10:27' }));
  assert.ok(!llegó({ ...lejos, fecha: '2026-03-12T10:26', moneda: 'USD' }));
});

test('si el recibo de Uber llega tarde, el cobro deja de preguntar; lo que decidiste se queda', () => {
  const cobro = leer(compra({ comercio: 'UBER *TRIP' }));
  const tarde = { ahora: '2026-03-13T00:00' };
  const [m] = fusionar([cobro], tarde);
  const recibo = { ...leer(uber()), fecha: '2026-03-10T10:20' };
  assert.deepEqual(fusionar([m, recibo], tarde).map(({ estado }) => estado), ['ignorado', 'ok']);
  const decidido = [{ ...m, editado: true, estado: 'ok' }, { ...m, id: 'b', editado: true, estado: 'ignorado' }, { ...m, id: 'c', borrado: true, estado: 'ignorado' }];
  assert.deepEqual(fusionar(decidido, tarde), decidido);
});

test('la membresía de Uber usa su propia regla y no espera recibo', () => {
  const config = { reglasCategoria: { 'Uber One': { categoriaId: 'entretenimiento', subtipoId: 'suscripciones' } } };
  const m = una(leer(compra({ comercio: 'UBER *ONE' })), { config });
  assert.deepEqual(ver(m, 'categoriaId', 'subtipoId', 'estado'), ['entretenimiento', 'suscripciones', 'ok']);
});

test('las categorías que usa el servidor existen en la app', () => {
  const existe = ({ categoriaId, subtipoId }) => categoriasDe([]).find(({ id }) => id === categoriaId)?.subtipos.some(({ id }) => id === subtipoId);
  for (const concepto of ['uber', 'uber eats', 'didi', 'indriver', 'indrive', 'bus']) assert.ok(existe(una(sale(concepto))), concepto);
});

test('una tarjeta sin registrar no adivina la cuenta', () => {
  const m = una(leer(compra({ tarjeta: '************9999' })));
  assert.deepEqual(ver(m, 'cuentaId', 'ultimos4', 'estado'), [undefined, '9999', 'por_revisar']);
  assert.equal(una(m, { cuentas: [...CUENTAS, { id: 'nueva', clase: 'debito', moneda: 'CRC', ultimos4: ['9999'] }] }).cuentaId, 'nueva');
  const dos = [...CUENTAS, { id: 'copia', clase: 'debito', moneda: 'CRC', ultimos4: ['1111'] }];
  assert.equal(una(leer(compra()), { cuentas: dos }).cuentaId, undefined);
});

test('una compra en dólares no entra a una cuenta en colones, y la app sigue calculando', () => {
  const m = una(leer(compra({ monto: 'USD 19.95' })));
  assert.deepEqual(ver(m, 'cuentaId', 'estado'), [undefined, 'por_revisar']);
  const estado = { cuentas: CUENTAS, movimientos: [m], planes: [], apartados: [], config: { tasaRef: 500 } };
  assert.equal(resumen(estado, '2026-03-12').disponible, 0);
});

test('una compra a crédito grande pregunta por tasa cero', () => {
  const comprar = (monto, tarjeta, config) => una(leer(compra({ monto, tarjeta })), { config: { reglasCategoria: REGLAS, tasaRef: 500, ...config } });
  const grande = comprar('CRC 50,000.00', '************2222');
  assert.deepEqual(ver(grande, 'categoriaId', 'estado'), ['comida', 'por_revisar']);
  assert.equal(comprar('CRC 49,999.99', '************2222').estado, 'ok');
  assert.equal(comprar('USD 100.00', '************2222').estado, 'por_revisar');
  assert.equal(comprar('USD 99.99', '************2222').estado, 'ok');
  assert.equal(comprar('USD 5.00', '************2222', { tasaRef: undefined }).estado, 'por_revisar');
  assert.equal(comprar('CRC 50,000.00', '************1111').estado, 'ok');
  assert.equal(comprar('CRC 50,000.00', '************2222', { umbralTasaCero: 10000000 }).estado, 'ok');
});

test('las palabras del SINPE enviado deciden el gasto', () => {
  const casos = [['Uber', 'transporte', 'uber'], ['DIDI', 'transporte', 'didi'], ['indriver al aeropuerto', 'transporte', 'indrive'], ['uber eats', 'comida', 'uber-eats'], ['el bus', 'transporte', 'bus']];
  for (const [concepto, ...esperado] of casos) {
    assert.deepEqual(ver(una(sale(concepto)), 'tipo', 'categoriaId', 'subtipoId', 'estado'), ['gasto', ...esperado, 'ok'], concepto);
  }
});

test('solo cuentan palabras completas, y sin concepto queda por revisar', () => {
  for (const concepto of ['autobuses', 'uberto', '']) {
    assert.deepEqual(ver(una(sale(concepto)), 'tipo', 'categoriaId', 'estado'), ['gasto', undefined, 'por_revisar'], concepto);
  }
});

test('lo que escribe otra persona solo propone', () => {
  assert.deepEqual(ver(una(entra('uber')), 'tipo', 'categoriaId', 'estado'), ['ingreso', undefined, 'por_revisar']);
  assert.deepEqual(ver(una(entra('préstamo')), 'tipo', 'estado'), ['me_prestan', 'por_revisar']);
  assert.deepEqual(ver(una(entra('pago prestamo')), 'tipo', 'estado'), ['abono_recibido', 'por_revisar']);
});

test('tus palabras guardadas se suman a las de fábrica y pueden cambiarlas', () => {
  const config = { palabras: { 'Clases de inglés': { accion: 'gasto', categoriaId: 'c1', subtipoId: 's1' }, uber: { accion: 'gasto', categoriaId: 'c2' } } };
  assert.deepEqual(ver(una(sale('clases de ingles marzo'), { config }), 'categoriaId', 'subtipoId', 'estado'), ['c1', 's1', 'ok']);
  assert.deepEqual(ver(una(sale('uber'), { config }), 'categoriaId', 'subtipoId'), ['c2', undefined]);
  assert.equal(una(sale('didi'), { config }).subtipoId, 'didi');
});

test('un SINPE al teléfono usa la única cuenta en esa moneda', () => {
  const m = entra('almuerzo', { ultimos4: undefined });
  delete m.ultimos4;
  assert.equal(una(m).cuentaId, 'colones');
  assert.equal(una(m, { cuentas: [...CUENTAS, { id: 'otra', clase: 'debito', moneda: 'CRC' }] }).cuentaId, undefined);
});

const MULTI = { id: 'multi', nombre: 'Ahorro', clase: 'ahorro', moneda: 'CRC', saldoInicial: 0, fechaInicial: '2026-01-01T00:00' };

test('agregar una cuenta de ahorro no cambia a qué cuenta va un SINPE', () => {
  const m = entra('almuerzo');
  delete m.ultimos4;
  const cuentas = [...CUENTAS, MULTI];
  assert.equal(una(m, { cuentas }).cuentaId, 'colones');
  assert.equal(una(sale('bus'), { cuentas }).cuentaId, 'colones');
  assert.equal(una(sale('bus', { ultimos4: '8888' }), { cuentas: [...CUENTAS, { ...MULTI, ultimos4: ['8888'] }] }).cuentaId, 'multi');
});

test('una palabra guardada como ahorro es un traslado a esa cuenta, solo al salir y en su moneda', () => {
  const config = { palabras: { 'para ahorrar': { accion: 'ahorro', destinoId: 'multi' } } };
  const cuentas = [...CUENTAS, MULTI];
  assert.deepEqual(ver(una(sale('para ahorrar'), { cuentas, config }), 'tipo', 'cuentaId', 'destinoId', 'estado'), ['traslado', 'colones', 'multi', 'ok']);
  assert.deepEqual(ver(una(entra('para ahorrar'), { cuentas, config }), 'tipo', 'destinoId', 'estado'), ['ingreso', undefined, 'por_revisar']);
  assert.deepEqual(ver(una(sale('para ahorrar'), { config }), 'tipo', 'destinoId', 'estado'), ['gasto', undefined, 'por_revisar']);
  const enDolares = sale('para ahorrar', { moneda: 'USD', ultimos4: '4444' });
  assert.deepEqual(ver(una(enDolares, { cuentas, config }), 'tipo', 'destinoId', 'estado'), ['gasto', undefined, 'por_revisar']);
});

test('una devolución siempre pregunta, aunque el comercio tenga regla', () => {
  const m = una(leer(compra({ tipo: 'DEVOLUCION', tarjeta: '************2222' })));
  assert.deepEqual(ver(m, 'tipo', 'cuentaId', 'categoriaId', 'estado'), ['ingreso', 'credito', undefined, 'por_revisar']);
});

const DEUDAS = [
  { id: 'd1', clase: 'me_prestaron', persona: 'Ana Rojas', moneda: 'CRC', saldo: 5000000 },
  { id: 'd2', clase: 'banco', persona: 'Préstamo carro', moneda: 'CRC', saldo: 9000000 },
];

test('préstamo enviado y pagos de préstamo', () => {
  assert.deepEqual(ver(una(sale('Préstamo')), 'tipo', 'estado'), ['presto', 'ok']);
  const pagar = (concepto, deudas) => ver(una(sale(concepto), { deudas }), 'tipo', 'deudaId', 'estado');
  for (const concepto of ['pago préstamo', 'Pago de prestamo', 'pago del préstamo', 'abono préstamo']) {
    assert.deepEqual(pagar(concepto, [DEUDAS[0]]), ['abono_mio', 'd1', 'ok'], concepto);
  }
  assert.deepEqual(pagar('pago préstamo', DEUDAS), ['abono_mio', undefined, 'por_revisar']);
  assert.deepEqual(pagar('pago préstamo Ana', DEUDAS), ['abono_mio', 'd1', 'ok']);
  assert.deepEqual(pagar('pago préstamo carro', DEUDAS), ['abono_mio', 'd2', 'ok']);
  assert.deepEqual(pagar('pago préstamo', []), ['abono_mio', undefined, 'por_revisar']);
});

test('no cuentan las deudas cerradas, borradas, a tu favor o en otra moneda', () => {
  const cerradas = [
    { ...DEUDAS[1], saldo: 0 }, { ...DEUDAS[1], borrado: true }, { ...DEUDAS[1], clase: 'preste' }, { ...DEUDAS[1], moneda: 'USD' },
  ];
  assert.equal(una(sale('pago préstamo'), { deudas: [...cerradas, DEUDAS[0]] }).deudaId, 'd1');
  assert.equal(una(sale('pago préstamo'), { deudas: cerradas }).estado, 'por_revisar');
});

test('una deuda sigue abierta según sus movimientos, no según el saldo que se escribió', () => {
  const deuda = { ...DEUDAS[0], saldo: 0, fecha: '2026-03-01T08:00' };
  const mov = (tipo, monto, extra) => ({
    id: `m-${tipo}-${monto}`, tipo, monto, moneda: 'CRC', cuentaId: 'colones', fecha: '2026-03-02T08:00', deudaId: 'd1', origen: 'manual', estado: 'ok', ...extra,
  });
  const pagar = (...previos) => fusionar([...previos, sale('pago préstamo')], { deudas: [deuda] }).at(-1).deudaId;
  assert.equal(pagar(mov('me_prestan', 900000)), 'd1');
  assert.equal(pagar(mov('me_prestan', 900000), mov('abono_mio', 900000)), undefined);
  assert.equal(pagar(mov('me_prestan', 900000), mov('abono_mio', 900000, { borrado: true })), 'd1');
  assert.equal(pagar(mov('me_prestan', 900000, { fecha: '2026-02-20T08:00' })), undefined);
  assert.equal(pagar(mov('me_prestan', 900000), mov('abono_mio', 900000, { interes: 0 })), 'd1');
});

test('un pago sin cuenta conocida conserva su deuda al repetir', () => {
  const m = una(sale('pago préstamo', { ultimos4: '7777' }), { deudas: [{ ...DEUDAS[0], saldo: 800000 }] });
  assert.deepEqual([m.deudaId, m.estado], ['d1', 'por_revisar']);
});

test('un pago ya asignado no se mueve a otra deuda después', () => {
  const [m] = fusionar([sale('pago préstamo')], { deudas: [DEUDAS[0]] });
  assert.equal(una(m, { deudas: [{ ...DEUDAS[0], saldo: 0 }, DEUDAS[1]] }).deudaId, 'd1');
});

test('Flex se queda y sus dos avisos del BAC se ignoran, en cualquier orden', () => {
  const [cambio, aviso, credito] = [flex(), debitada(), sinpeTiempoReal()].map(leer);
  for (const orden of [[cambio, aviso, credito], [aviso, credito, cambio]]) {
    const porId = new Map(fusionar(orden).map((m) => [m.id, m]));
    assert.deepEqual(ver(porId.get(cambio.id), 'cuentaId', 'destinoId', 'estado'), ['dolares', 'colones', 'ok']);
    assert.deepEqual([porId.get(aviso.id).estado, porId.get(credito.id).estado], ['ignorado', 'ignorado']);
  }
  const despues = fusionar([...fusionar([aviso, credito]), cambio]);
  assert.deepEqual(despues.map(({ estado }) => estado), ['ignorado', 'ignorado', 'ok']);
});

test('cada Flex usa un solo aviso, y solo si es del mismo monto y casi la misma hora', () => {
  const cambio = leer(flex());
  const aviso = leer(debitada());
  const estados = (...avisos) => fusionar([cambio, ...avisos]).slice(1).map(({ estado }) => estado);
  assert.deepEqual(estados({ ...aviso, id: 'sinpe-a', fecha: '2026-03-10T15:00' }, { ...aviso, id: 'sinpe-b' }), ['por_revisar', 'ignorado']);
  assert.deepEqual(estados({ ...aviso, monto: 5001 }), ['por_revisar']);
  assert.deepEqual(estados({ ...aviso, fecha: '2026-03-10T10:00' }), ['por_revisar']);
  assert.deepEqual(estados({ ...aviso, tipo: 'ingreso' }), ['por_revisar']);
  assert.deepEqual(estados({ ...aviso, editado: true, estado: 'ok' }), ['ok']);
});

test('un segundo Flex igual no se queda sin su aviso', () => {
  const cambio = leer(flex());
  const aviso = leer(debitada());
  const primero = fusionar([cambio, aviso]);
  const todos = fusionar([...primero, { ...aviso, id: 'sinpe-b', fecha: '2026-03-10T17:00' }, { ...cambio, id: 'flex-2', fecha: '2026-03-10T17:01' }]);
  assert.deepEqual(todos.map(({ estado }) => estado), ['ok', 'ignorado', 'ignorado', 'ok']);
});

test('de paso: entra y sale lo mismo con "mami"', () => {
  const tipos = (lista) => lista.map((m) => `${m.tipo} ${m.estado}`);
  assert.deepEqual(tipos(fusionar([entra(''), sale('mami')])), ['de_paso_entrada ok', 'de_paso_salida ok']);
  assert.deepEqual(tipos(fusionar([sale(''), entra('Mami')])), ['de_paso_salida ok', 'de_paso_entrada ok']);
  assert.deepEqual(tipos(fusionar([entra('', { fecha: '2026-03-10T14:10' }), sale('mami')])), ['de_paso_entrada ok', 'de_paso_salida ok']);
});

test('de paso sin concepto se propone y pregunta', () => {
  const lista = fusionar([entra(''), sale('')]);
  assert.deepEqual(lista.map((m) => `${m.tipo} ${m.estado}`), ['de_paso_entrada por_revisar', 'de_paso_salida por_revisar']);
});

test('de paso no une montos, horas ni conceptos que no corresponden', () => {
  const tipos = (...lista) => fusionar(lista).map((m) => `${m.tipo} ${m.estado}`);
  assert.deepEqual(tipos(entra('', { fecha: '2026-03-09T13:10' }), sale('mami')), ['ingreso por_revisar', 'de_paso_salida por_revisar']);
  assert.deepEqual(tipos(entra('', { fecha: '2026-03-10T14:11' }), sale('')), ['ingreso por_revisar', 'gasto por_revisar']);
  assert.deepEqual(tipos(entra('', { monto: 800001 }), sale('')), ['ingreso por_revisar', 'gasto por_revisar']);
  assert.deepEqual(tipos(entra('almuerzo'), sale('')), ['ingreso por_revisar', 'gasto por_revisar']);
  assert.deepEqual(tipos(entra(''), sale('uber')), ['ingreso por_revisar', 'gasto ok']);
  assert.deepEqual(tipos(entra(''), sale(''), sale('mami')), ['de_paso_entrada ok', 'gasto por_revisar', 'de_paso_salida ok']);
});

test('de paso espera a que las dos cuentas estén registradas', () => {
  const lista = fusionar([entra('', { ultimos4: '9999' }), sale('mami')]);
  assert.deepEqual(lista.map((m) => `${m.tipo} ${m.estado}`), ['de_paso_entrada por_revisar', 'de_paso_salida por_revisar']);
  const cuentas = [...CUENTAS, { id: 'nueva', clase: 'debito', moneda: 'CRC', ultimos4: ['9999'] }];
  assert.deepEqual(fusionar(lista, { cuentas }).map(({ estado }) => estado), ['ok', 'ok']);
});

test('un recibo de Uber repetido cambia el monto y conserva lo que ya decidiste', () => {
  const [guardado] = fusionar([leer(uber())]);
  const nuevo = leer(uber({ total: 'CRC 2,600.00', pagos: ['Visa ••••1111', 'CRC 2,600.00', '3/7/26 7:44 AM'] }));
  const conPlan = { ...guardado, asignacion: [{ fecha: '2026-03-13', monto: 210000 }] };
  const [m, ...resto] = fusionar([conPlan, nuevo]);
  assert.equal(resto.length, 0);
  assert.deepEqual(ver(m, 'monto', 'estado', 'asignacion'), [260000, 'ok', conPlan.asignacion]);
  assert.equal(fusionar([{ ...guardado, editado: true }, nuevo])[0].monto, 210000);
  assert.equal(fusionar([{ ...guardado, borrado: true }, nuevo])[0].borrado, true);
});

test('el mismo aviso del BAC dos veces es un solo movimiento', () => {
  assert.equal(fusionar([leer(compra()), leer(compra())]).length, 1);
});

test('lo que editaste, borraste o anotaste a mano no se toca', () => {
  const intactos = [
    sale('uber', { editado: true, estado: 'por_revisar', descripcion: 'Regalo' }),
    sale('uber', { borrado: true }),
    { id: 'x', fecha: '2026-03-10', tipo: 'gasto', monto: 1, moneda: 'CRC', cuentaId: 'colones', origen: 'manual', estado: 'por_revisar' },
  ];
  assert.deepEqual(fusionar(intactos), intactos);
  assert.equal(una(sale('uber', { descripcion: 'Al aeropuerto' })).descripcion, 'Al aeropuerto');
});

test('la hoja acepta todo lo que produce el lector', () => {
  const lista = fusionar([compra(), compra({ tarjeta: '************9999', autorizacion: 'A 1/2' }), compra({ tipo: 'DEVOLUCION' }), uber(), flex(), debitada(), sinpeTiempoReal()].map(leer));
  assert.doesNotThrow(() => s.validar('movimientos', lista.map((m) => ({ ...m, actualizado: '2026-03-10T20:00:00.000Z' }))));
});

test('el dólar se toma del último cambio en Flex', () => {
  const cara = leer(compra({ monto: 'USD 60.00', tarjeta: '************2222' }));
  const cambio = { ...leer(flex()), montoDestino: 5000000 };
  const con = (...lista) => fusionar(lista, { config: { reglasCategoria: REGLAS, tasaRef: 500 } })[0].estado;
  assert.equal(con(cara), 'ok');
  assert.equal(con(cara, cambio), 'por_revisar');
  assert.equal(con(cara, cambio, { ...cambio, id: 'flex-9', fecha: '2026-03-11T00:00', montoDestino: 2500000 }), 'ok');
});
