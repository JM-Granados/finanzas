import test from 'node:test';
import assert from 'node:assert/strict';
import { categoriasDe, movimientoDesde, reglasIniciales } from '../docs/js/registro.js';
import { resumen } from '../docs/js/motor.js';
import { cargarServidor } from './cargar.js';
import { acreditada, compra, debitada, flex, sinpeTiempoReal, uber } from './correos-falsos.js';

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

test('un recibo de Uber cubre un solo cobro, y el que queda sin recibo pregunta', () => {
  const cobro = (id, fecha, monto, extra) => ({ ...leer(compra({ comercio: 'UBER *TRIP' })), id, fecha, monto, ...extra });
  const recibo = (id, fecha, monto, extra) => ({ ...leer(uber()), id, fecha, fechaCargo: undefined, monto, ...extra });
  const preguntan = (...movimientos) => fusionar(movimientos, { ahora: '2026-03-20T00:00' })
    .filter(({ origen, estado }) => origen === 'bac' && estado === 'por_revisar').map(({ id }) => id);
  const dia = '2026-03-10';
  assert.deepEqual(preguntan(cobro('a', `${dia}T08:00`, 200000), cobro('b', `${dia}T18:00`, 300000), recibo('r', `${dia}T18:20`, 300000)), ['a']);
  assert.deepEqual(preguntan(cobro('a', `${dia}T08:00`, 200000), cobro('b', `${dia}T18:00`, 300000), recibo('r', `${dia}T18:20`, 310000)), ['a']);
  assert.deepEqual(preguntan(cobro('a', '2026-03-08T08:00', 210000), cobro('b', `${dia}T18:00`, 210000), recibo('r', `${dia}T18:20`, 210000)), ['a']);
  assert.deepEqual(preguntan(cobro('a', `${dia}T08:00`, 200000), cobro('b', `${dia}T09:00`, 10000), recibo('r', `${dia}T08:30`, 210000)), []);
  assert.deepEqual(preguntan(cobro('a', `${dia}T08:00`, 200000), cobro('b', `${dia}T09:00`, 10001), recibo('r', `${dia}T08:30`, 210000)), ['b']);
  assert.deepEqual(preguntan(cobro('a', `${dia}T08:00`, 500, { moneda: 'USD' }), cobro('b', `${dia}T09:00`, 10000), recibo('r', `${dia}T08:30`, 210000)), ['b']);
  assert.deepEqual(preguntan(cobro('a', '2026-03-07T08:00', 210000), cobro('b', `${dia}T18:00`, 200000), recibo('r', `${dia}T18:20`, 210000)), ['b']);
  assert.deepEqual(preguntan(cobro('a', `${dia}T10:00`, 500000), cobro('b', `${dia}T13:00`, 350000), recibo('r', `${dia}T10:00`, 500000), recibo('s', `${dia}T11:00`, 300000)), []);
  const contado = cobro('a', `${dia}T08:00`, 210000, { editado: true, estado: 'ok' });
  assert.deepEqual(preguntan(contado, cobro('b', `${dia}T18:00`, 210000), recibo('r', `${dia}T08:05`, 210000)), []);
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

test('corregir el recibo de Uber no hace que el cobro del banco vuelva a preguntar', () => {
  const cobro = leer(compra({ comercio: 'UBER *TRIP', monto: 'CRC 3,000.00' }));
  const recibo = { ...leer(uber()), fecha: '2026-03-10T10:20' };
  const [, listo] = fusionar([cobro, recibo], { ahora: '2026-03-13T00:00' });
  const estado = { cuentas: CUENTAS, movimientos: [listo], planes: [], apartados: [], config: { feriados: [], tasaRef: 500 } };
  const { movimientos: [corregido] } = movimientoDesde(estado, { ...listo, descripcion: 'Al aeropuerto' }, '2026-03-13');
  assert.equal(corregido.ultimos4, recibo.ultimos4);
  assert.deepEqual(fusionar([cobro, corregido], { ahora: '2026-03-13T00:00' }).map(({ estado: cual }) => cual), ['ignorado', 'ok']);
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

test('una cuenta cerrada no recibe movimientos nuevos', () => {
  const cerrada = CUENTAS.map((cuenta) => (cuenta.id === 'colones' ? { ...cuenta, terminado: '2026-03-01' } : cuenta));
  assert.deepEqual(ver(una(leer(compra()), { cuentas: cerrada }), 'cuentaId', 'estado'), [undefined, 'por_revisar']);
  const reemplazo = [...cerrada, { id: 'nueva', clase: 'debito', moneda: 'CRC', ultimos4: ['1111'] }];
  assert.equal(una(leer(compra()), { cuentas: reemplazo }).cuentaId, 'nueva');
});

test('una tarjeta que dijiste que no es tuya no vuelve a preguntar', () => {
  const config = { reglasCategoria: REGLAS, tasaRef: 500, digitosAjenos: ['9999'] };
  const ajena = una(leer(compra({ tarjeta: '************9999' })), { config });
  assert.deepEqual(ver(ajena, 'cuentaId', 'estado'), [undefined, 'ignorado']);
  assert.equal(una(leer(compra({ tarjeta: '************8888' })), { config }).estado, 'por_revisar');
  assert.equal(una(leer(compra()), { config: { ...config, digitosAjenos: ['1111'] } }).cuentaId, 'colones');
  assert.equal(una(leer(compra({ monto: 'USD 19.95' })), { config: { ...config, digitosAjenos: ['1111'] } }).estado, 'por_revisar');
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

test('un préstamo con intereses sigue abierto hasta que lo pagas de verdad', () => {
  const deuda = { ...DEUDAS[0], saldo: 1000000, tasaAnual: 24, fecha: '2026-01-01T08:00' };
  const pago = (mes, monto) => ({
    id: `pago-${mes}`, tipo: 'abono_mio', monto, moneda: 'CRC', cuentaId: 'colones', fecha: `2026-0${mes}-02T08:00`, deudaId: 'd1', origen: 'manual', estado: 'ok',
  });
  const pagar = (...previos) => fusionar([...previos, sale('pago préstamo')], { deudas: [deuda] }).at(-1).deudaId;
  assert.equal(pagar(pago(2, 510000), pago(1, 510000)), 'd1');
  assert.equal(pagar(pago(1, 510000), pago(2, 520200)), undefined);
  assert.equal(pagar(pago(2, 520199), pago(1, 510000)), 'd1');
  assert.equal(pagar(pago(1, 5000), pago(2, 1020000)), undefined);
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

const MULTIMONEY = { id: 'mm', nombre: 'Multimoney', clase: 'ahorro', moneda: 'USD', saldoInicial: 0, fechaInicial: '2026-01-01T00:00' };
const CON_MULTIMONEY = [...CUENTAS, MULTIMONEY];
const DESPUES = '2026-03-10T16:58';
const debito = (extra) => ({ ...leer(debitada()), ...extra });
const decidido = (extra) => debito({ id: 'sinpe-antes', fecha: '2026-02-10T09:00', estado: 'ok', editado: true, tipo: 'traslado', cuentaId: 'dolares', destinoId: 'mm', ...extra });
const ultimo = (lista, opciones) => ver(fusionar(lista, { cuentas: CON_MULTIMONEY, ...opciones }).at(-1), 'tipo', 'cuentaId', 'destinoId', 'estado');
const PREGUNTA = ['gasto', 'dolares', undefined, 'por_revisar'];
const SOLO = ['traslado', 'dolares', 'mm', 'ok'];

test('un débito directo espera media hora por si llega Flex, y la primera vez pregunta', () => {
  assert.equal(ultimo([debito()], { ahora: '2026-03-10T16:57' })[3], 'ignorado');
  assert.deepEqual(ultimo([debito()], { ahora: DESPUES }), PREGUNTA);
  const esperando = fusionar([debito()], { cuentas: CON_MULTIMONEY, ahora: '2026-03-10T16:30' });
  assert.deepEqual(ultimo(esperando, { ahora: DESPUES }), PREGUNTA);
  assert.equal(una(leer(acreditada()), { ahora: '2026-03-10T14:09' }).estado, 'por_revisar', 'lo que entra no espera');
  for (const extra of [{ editado: true }, { borrado: true }]) assert.equal(una(debito({ estado: 'ignorado', ...extra }), { ahora: DESPUES }).estado, 'ignorado', 'lo que tocaste no vuelve');
});

test('después de decir que sí una vez, el siguiente débito directo entra solo como traspaso', () => {
  assert.deepEqual(ultimo([decidido(), debito()]), SOLO);
  assert.equal(ultimo([decidido(), debito()], { ahora: '2026-03-10T16:57' })[3], 'ignorado');
  const automatico = decidido();
  delete automatico.editado;
  assert.deepEqual(ultimo([automatico, debito()]), SOLO);
});

test('si corregiste o borraste el último, el siguiente vuelve a preguntar', () => {
  const viejo = decidido({ id: 'sinpe-viejo', fecha: '2026-01-10T09:00' });
  assert.deepEqual(ultimo([viejo, decidido({ tipo: 'gasto', categoriaId: 'compras', destinoId: undefined }), debito()]), PREGUNTA);
  assert.deepEqual(ultimo([viejo, decidido({ borrado: true }), debito()]), PREGUNTA);
  assert.deepEqual(ultimo([viejo, decidido({ borrado: true, editado: undefined, estado: 'por_revisar', tipo: 'gasto', destinoId: undefined }), debito()]), PREGUNTA);
  assert.deepEqual(ultimo([decidido({ tipo: 'gasto', destinoId: undefined }), viejo, debito()]), PREGUNTA, 'cuenta la fecha, no el orden de la hoja');
  assert.deepEqual(ultimo([viejo, decidido({ tipo: 'gasto', destinoId: undefined, estado: 'por_revisar' }), debito()]), PREGUNTA);
  assert.deepEqual(ultimo([viejo, decidido({ estado: 'ignorado', editado: undefined, tipo: 'gasto', destinoId: undefined }), debito()]), SOLO, 'uno que era de Flex no cuenta');
  assert.deepEqual(ultimo([viejo, decidido({ moneda: 'CRC', cuentaId: 'colones', tipo: 'gasto', destinoId: undefined }), debito()]), SOLO, 'otra moneda no cuenta');
});

test('sin una sola cuenta posible siempre pregunta', () => {
  assert.deepEqual(ultimo([decidido(), debito()], { cuentas: CUENTAS }), PREGUNTA);
  assert.deepEqual(ultimo([decidido(), debito()], { cuentas: [...CON_MULTIMONEY, { ...MULTIMONEY, id: 'otra' }] }), PREGUNTA);
  assert.deepEqual(ultimo([decidido(), debito()], { cuentas: [...CON_MULTIMONEY, { ...MULTIMONEY, id: 'objetivo', vence: '2026-12-01' }] }), SOLO, 'un objetivo del BAC no recibe transferencias');
  assert.deepEqual(ultimo([decidido(), debito()], { cuentas: [...CON_MULTIMONEY, { ...MULTIMONEY, id: 'cerrada', terminado: '2026-02-01' }] }), SOLO);
  assert.deepEqual(ultimo([decidido({ destinoId: 'cerrada' }), debito()], { cuentas: [...CON_MULTIMONEY, { ...MULTIMONEY, id: 'cerrada', terminado: '2026-02-01' }] }), PREGUNTA);
  assert.deepEqual(ultimo([decidido(), debito()], { cuentas: [...CON_MULTIMONEY, { ...MULTIMONEY, id: 'colones-mm', moneda: 'CRC' }] }), SOLO);
  assert.deepEqual(ultimo([decidido(), debito({ ultimos4: '9999' })]), ['gasto', undefined, undefined, 'por_revisar']);
});

test('un débito con Flex nunca queda también como traspaso, aunque Flex llegue después', () => {
  const cambio = leer(flex());
  const estados = (lista) => lista.map(({ estado }) => estado);
  const opciones = { cuentas: CON_MULTIMONEY };
  assert.deepEqual(estados(fusionar([decidido(), debito(), cambio], opciones)), ['ok', 'ignorado', 'ok']);
  const solo = fusionar([decidido(), debito()], opciones);
  assert.deepEqual(estados(solo), ['ok', 'ok']);
  assert.deepEqual(estados(fusionar([...solo, cambio], opciones)), ['ok', 'ignorado', 'ok']);
  const tuyo = solo.map((m) => ({ ...m, editado: true }));
  assert.deepEqual(estados(fusionar([...tuyo, cambio], opciones)), ['ok', 'ok', 'ok'], 'lo que tú confirmaste no se toca');
  assert.deepEqual(estados(fusionar([debito({ id: 'sinpe-otro', borrado: true, estado: 'por_revisar' }), debito(), cambio], opciones)), ['por_revisar', 'ignorado', 'ok'], 'uno que borraste no toma el lugar del otro');
  const borrado = fusionar([debito(), cambio], opciones).map((m) => (m.origen === 'flex' ? { ...m, borrado: true } : m));
  assert.deepEqual(estados(fusionar(borrado, opciones)), ['ignorado', 'ok'], 'si borras el cambio, su débito no regresa');
});

test('lo que vuelve de Multimoney es un traspaso; lo que manda otra persona, no', () => {
  const vuelve = (concepto, extra) => ({ ...leer(acreditada({ concepto })), moneda: 'USD', ultimos4: '4444', monto: 5000, ...extra });
  const visto = (m, cuentas = CON_MULTIMONEY) => ver(una(m, { cuentas }), 'tipo', 'cuentaId', 'destinoId', 'estado');
  assert.deepEqual(visto(vuelve('RETIRO MULTIMONEY')), ['traslado', 'mm', 'dolares', 'ok']);
  assert.deepEqual(visto(vuelve('Inversion Vista Smart Dol')), ['traslado', 'mm', 'dolares', 'ok']);
  const INGRESO = ['ingreso', 'dolares', undefined, 'por_revisar'];
  assert.deepEqual(visto(vuelve('almuerzo')), INGRESO);
  assert.deepEqual(visto(vuelve('smartphone')), INGRESO);
  assert.deepEqual(visto(vuelve('multimoney', { directo: undefined })), INGRESO);
  assert.deepEqual(visto(vuelve('multimoney'), CUENTAS), INGRESO);
  assert.deepEqual(visto(vuelve('multimoney'), [CUENTAS[0], { ...MULTIMONEY, ultimos4: ['4444'] }]), ['ingreso', 'mm', undefined, 'por_revisar']);
  assert.deepEqual(visto(vuelve('multimoney', { ultimos4: '9999' })), ['ingreso', undefined, undefined, 'por_revisar']);
});

test('sacar de Multimoney no cambia si el siguiente envío entra solo', () => {
  const retiro = decidido({ id: 'sinpe-retiro', fecha: '2026-03-01T09:00', cuentaId: 'mm', destinoId: 'dolares' });
  assert.deepEqual(ultimo([decidido(), retiro, debito()]), SOLO);
});

test('lo que sale de una cuenta tuya y entra igual en otra tuya es un solo traspaso', () => {
  const cuentas = [...CUENTAS, { id: 'otra', clase: 'debito', moneda: 'CRC', ultimos4: ['7777'] }];
  const llega = (extra) => entra('', { fecha: '2026-03-10T14:12', ultimos4: '7777', ...extra });
  const vistos = (...lista) => fusionar(lista, { cuentas }).map((m) => ver(m, 'tipo', 'cuentaId', 'destinoId', 'estado'));
  assert.deepEqual(vistos(sale(''), llega()), [['traslado', 'colones', 'otra', 'ok'], ['ingreso', 'otra', undefined, 'ignorado']]);
  assert.deepEqual(vistos(sale(''), llega({ fecha: '2026-03-10T14:09' }))[0], ['traslado', 'colones', 'otra', 'ok']);
  const SUELTO = ['gasto', 'colones', undefined, 'por_revisar'];
  assert.deepEqual(vistos(sale(''), llega({ fecha: '2026-03-10T14:21' }))[0], SUELTO);
  assert.deepEqual(vistos(sale(''), llega({ fecha: '2026-03-10T13:59' }))[0].slice(1), SUELTO.slice(1));
  assert.deepEqual(vistos(sale(''), llega({ monto: 800001 }))[0], SUELTO);
  assert.deepEqual(vistos(sale(''), llega({ ultimos4: '3333' }))[0], SUELTO);
  assert.deepEqual(vistos(sale(''), llega({ moneda: 'USD', ultimos4: '4444' }))[0], SUELTO);
  assert.deepEqual(vistos(sale(''), sale(''), llega()).map(([tipo]) => tipo), ['traslado', 'gasto', 'ingreso']);
  assert.equal(vistos(sale('bus'), llega())[0][0], 'gasto');
  assert.equal(vistos(sale(''), llega(), llega()).filter(([, , , estado]) => estado === 'ignorado').length, 1);
});

test('un débito directo nunca se propone como de paso', () => {
  const recibido = entra('', { fecha: '2026-03-10T14:08', moneda: 'USD', monto: 5000, ultimos4: '4444' });
  assert.deepEqual(fusionar([recibido, debito()]).map(({ tipo }) => tipo), ['ingreso', 'gasto']);
});

test('el efectivo nunca recibe un SINPE', () => {
  const m = entra('almuerzo');
  delete m.ultimos4;
  const cuentas = [...CUENTAS, { id: 'efectivo', clase: 'debito', moneda: 'CRC', efectivo: true }];
  assert.equal(una(m, { cuentas }).cuentaId, 'colones');
  assert.equal(una(m, { cuentas: cuentas.slice(1) }).cuentaId, undefined);
});

test('una palabra puede llevar a cualquier cuenta tuya, menos a la misma de donde sale', () => {
  const config = { palabras: { billetera: { accion: 'ahorro', destinoId: 'efectivo' }, colones: { accion: 'ahorro', destinoId: 'colones' }, vieja: { accion: 'ahorro', destinoId: 'cerrada' } } };
  const cuentas = [...CUENTAS, { id: 'efectivo', clase: 'debito', moneda: 'CRC', efectivo: true }, { ...MULTI, id: 'cerrada', terminado: '2026-02-01' }];
  const visto = (concepto) => ver(una(sale(concepto), { cuentas, config }), 'tipo', 'destinoId', 'estado');
  assert.deepEqual(visto('billetera'), ['traslado', 'efectivo', 'ok']);
  assert.deepEqual(visto('colones'), ['gasto', undefined, 'por_revisar']);
  assert.deepEqual(visto('vieja'), ['gasto', undefined, 'por_revisar']);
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
