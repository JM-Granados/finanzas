import test from 'node:test';
import assert from 'node:assert/strict';
import { contraLimite, contraTope, efectoDeAbonar, gastoDelDia, ingresoDe, iconoDeCategoria, loQueMueve, nombreDeFuente, preguntaDeFijo, rangoDe, resumenDeCorreos, rotulo } from '../docs/js/pantallas/comunes.js';
import { corto, cuantoFue, escala } from '../docs/js/pantallas/analisis.js';
import { loQueViene, masBajoEn } from '../docs/js/pantallas/calendario.js';
import { avance, cuandoToca } from '../docs/js/pantallas/categorias.js';
import { comoVaLaFecha, cuandoEs } from '../docs/js/pantallas/eventos.js';
import { sumarMeses } from '../docs/js/fechas.js';
import { SIN_PROCESAR } from '../docs/js/tarjeta.js';
import { leerMonto } from '../docs/js/registro.js';
import { comoTexto, dinero, elDia, enLaOtra, enLasDos, momentoLocal, monedaElegida, total, ver, verMontos, verTotalesEn } from '../docs/js/ui.js';

test('un monto escrito en un campo se vuelve a leer igual', () => {
  assert.equal(comoTexto(1500000), '15.000');
  assert.equal(comoTexto(31456789), '314.567,89');
  assert.equal(comoTexto(undefined), '');
  for (const monto of [1, 50, 99, 100, 45000, 99999, 100000, 1500000, 31456789, 123456789012]) {
    assert.equal(leerMonto(comoTexto(monto)), monto);
  }
});

test('los céntimos solo se ven cuando existen', () => {
  assert.equal(dinero(1500000), '₡15.000');
  assert.equal(dinero(1500050), '₡15.000,50');
  assert.equal(dinero(-10000, 'USD'), '−$100');
  assert.equal(dinero(0), '₡0');
});

test('los totales se ven en la moneda que elegiste', () => {
  try {
    assert.deepEqual([monedaElegida(), total(5050050)], ['CRC', '₡50.500,50']);
    verTotalesEn('USD', 505.5);
    assert.deepEqual([monedaElegida(), total(5055000), total(-5055000), total(0), total(-1)], ['USD', '$100', '−$100', '$0', '$0']);
    assert.deepEqual([dinero(1500000), dinero(1000, 'USD')], ['₡15.000', '$10']);
    assert.equal(contraTope({ gastado: 505500, tope: 1011000, queda: 505500 }).detalle, 'Quedan $10 de $20');
    assert.match(loQueViene({ fecha: '2026-12-26', clase: 'fijo', nombre: 'Internet', montos: { CRC: 2500000 }, monto: -2500000, queda: 5055000 }, '2026-12-24').detalle, /quedan \$100/);
    assert.equal(loQueViene({ fecha: '2026-12-26', clase: 'fijo', nombre: 'Internet', montos: { CRC: 2527500 }, monto: -2527500, queda: 5055000 }, '2026-12-24').valor, '$50');
    for (const [moneda, tasa] of [['USD', undefined], ['USD', 0], [null, 505.5], ['CRC', 505.5]]) {
      verTotalesEn(moneda, tasa);
      assert.deepEqual([monedaElegida(), total(5055000)], ['CRC', '₡50.550'], `${moneda} ${tasa}`);
    }
  } finally {
    verTotalesEn('CRC');
  }
});

test('lo que está en otra moneda se ve en la que elegiste, y al lado dice la suya', () => {
  try {
    verTotalesEn('CRC', 500);
    assert.deepEqual([ver(1000, 'USD'), enLaOtra(1000, 'USD')], ['₡5.000', '$10']);
    assert.deepEqual([ver(500000, 'CRC'), enLaOtra(500000, 'CRC')], ['₡5.000', false]);
    assert.deepEqual([ver(4400000, 'CRC', 440), enLaOtra(4400000, 'CRC', 440)], ['₡44.000', '$100'], 'una cuota en dólares');
    assert.deepEqual([verMontos({ CRC: 1000000, USD: 1000 }), enLasDos({ CRC: 1000000, USD: 1000 })], ['₡15.000', '₡10.000 + $10']);
    assert.deepEqual([verMontos({ CRC: 1000000, USD: 0 }), enLasDos({ CRC: 1000000, USD: 0 })], ['₡10.000', false]);
    verTotalesEn('USD', 500);
    assert.deepEqual([ver(1000, 'USD'), enLaOtra(1000, 'USD')], ['$10', false]);
    assert.deepEqual([ver(500000, 'CRC'), enLaOtra(500000, 'CRC')], ['$10', '₡5.000']);
    assert.deepEqual([ver(4400000, 'CRC', 440), enLaOtra(4400000, 'CRC', 440)], ['$100', '₡44.000'], 'exacta, no con el otro dólar');
    assert.deepEqual([verMontos({ CRC: 1000000, USD: 1000 }), enLasDos({ CRC: 1000000, USD: 1000 })], ['$30', '₡10.000 + $10']);
    assert.deepEqual([verMontos({ CRC: 0, USD: 1000 }), enLasDos({ CRC: 0, USD: 1000 })], ['$10', false]);
    assert.deepEqual([verMontos({ CRC: 0, USD: 0 }), enLasDos({ CRC: 0, USD: 0 })], ['$0', false]);
    verTotalesEn('CRC');
    assert.deepEqual([ver(1000, 'USD'), enLaOtra(1000, 'USD'), verMontos({ CRC: 1000000, USD: 1000 }), enLasDos({ CRC: 1000000, USD: 1000 })], ['$10', false, '₡10.000 + $10', false], 'sin el precio del dólar no se inventa');
  } finally {
    verTotalesEn('CRC');
  }
});

test('un movimiento en dólares se ve en la moneda elegida, con lo que cobró el banco si se sabe', () => {
  const enDolares = { tipo: 'gasto', cuentaId: 'visa', monto: 370, moneda: 'USD' };
  const cobrado = { ...enDolares, montoCuenta: 168720 };
  const mirar = (m, cuenta) => { const { valor, otra } = loQueMueve(m, cuenta); return [valor, otra]; };
  try {
    verTotalesEn('CRC', 400);
    assert.deepEqual([mirar(enDolares), mirar(cobrado)], [['₡1.480', '$3,70'], ['₡1.687,20', '$3,70']]);
    assert.deepEqual(mirar({ tipo: 'ingreso', cuentaId: 'usd', monto: 1000, moneda: 'USD' }), ['+₡4.000', '$10']);
    verTotalesEn('USD', 400);
    assert.deepEqual([mirar(enDolares), mirar(cobrado)], [['$3,70', false], ['$3,70', '₡1.687,20']]);
    assert.deepEqual(mirar({ tipo: 'gasto', cuentaId: 'visa', monto: 400000, moneda: 'CRC' }), ['$10', '₡4.000']);
  } finally {
    verTotalesEn('CRC');
  }
});

test('en lo gastado, cada fila suma lo mismo que el total y al lado dice la otra moneda', () => {
  const enDolares = { tipo: 'gasto', cuentaId: 'visa', monto: 370, moneda: 'USD' };
  const enColones = { tipo: 'gasto', cuentaId: 'bac', monto: 400000, moneda: 'CRC' };
  const mirar = (gasto) => { const { valor, otra } = cuantoFue(gasto); return [valor, otra]; };
  try {
    verTotalesEn('CRC', 400);
    assert.deepEqual(mirar({ m: enDolares, monto: 148000 }), ['₡1.480', '$3,70']);
    assert.deepEqual(mirar({ m: { ...enDolares, montoCuenta: 168720 }, monto: 168720 }), ['₡1.687,20', '$3,70']);
    assert.deepEqual(mirar({ m: enColones, monto: 400000 }), ['₡4.000', false]);
    assert.deepEqual(mirar({ plan: {}, monto: 4400000, tasa: 440 }), ['₡44.000', '$100']);
    assert.deepEqual(mirar({ plan: {}, monto: 4400000 }), ['₡44.000', false]);
    assert.deepEqual(mirar({ m: enDolares, monto: 100000, devuelto: 48000 }), ['₡1.000', false], 'con una devolución ya no es su monto');
    verTotalesEn('USD', 400);
    assert.deepEqual(mirar({ m: enColones, monto: 400000 }), ['$10', '₡4.000']);
    assert.deepEqual(mirar({ m: enDolares, monto: 148000 }), ['$3,70', false]);
    assert.deepEqual(mirar({ plan: {}, monto: 4400000 }), ['$110', '₡44.000']);
    assert.deepEqual(mirar({ plan: {}, monto: 4400000, tasa: 440 }), ['$110', '₡44.000']);
    assert.deepEqual(mirar({ m: enColones, monto: 300000, devuelto: 100000 }), ['$7,50', '₡3.000']);
  } finally {
    verTotalesEn('CRC');
  }
});

const estado = {
  cuentas: [{ id: 'visa', nombre: 'Visa', clase: 'credito' }, { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC' }],
  categorias: [], config: { tasaRef: 500 },
};

test('una categoría usa su ícono y color, o los de fábrica', () => {
  assert.deepEqual(iconoDeCategoria({ id: 'transporte' }), ['car', 'azul']);
  assert.deepEqual(iconoDeCategoria({ id: 'transporte', icono: 'bus', color: 'verde' }), ['bus', 'verde']);
  assert.deepEqual(iconoDeCategoria({ id: 'mia', color: 'rosa' }), ['tag', 'rosa']);
  assert.deepEqual(iconoDeCategoria(undefined), ['tag', 'gris']);
  const propias = { ...estado, categorias: [{ id: 'mia', nombre: 'Mascotas', icono: 'paw-print', color: 'rosa', subtipos: [] }] };
  assert.deepEqual([rotulo(propias, { tipo: 'gasto', categoriaId: 'mia' }).icono, rotulo(propias, { tipo: 'gasto', categoriaId: 'mia' }).color], ['paw-print', 'rosa']);
});

test('un tope dice cuánto queda, y el último bus no asusta', () => {
  const ver = (gastado, tope, extra) => {
    const { detalle, color, clase } = contraTope({ gastado, tope, queda: tope - gastado, ...extra });
    return [detalle, color, clase];
  };
  assert.deepEqual(ver(100000, 1000000), ['Quedan ₡9.000 de ₡10.000', 'menta', '']);
  assert.deepEqual(ver(800000, 1000000), ['Quedan ₡2.000 de ₡10.000', 'amarillo', '']);
  assert.deepEqual(ver(1000000, 1000000), ['Llegaste al tope', 'amarillo', '']);
  assert.deepEqual(ver(1050000, 1000000), ['Te pasaste por ₡500', 'rojo', 'mal']);
  assert.deepEqual(ver(208000, 260000, { dias: 5, precio: 52000 }), ['Quedan ₡520 de ₡2.600 · 5 días × ₡520', 'menta', '']);
  assert.deepEqual(ver(260000, 260000, { dias: 5, precio: 52000 }), ['Llegaste al tope · 5 días × ₡520', 'menta', '']);
  assert.deepEqual(ver(52000, 0, { dias: 0, precio: 52000 }), ['Te pasaste por ₡520 · 0 días × ₡520', 'rojo', 'mal']);
  assert.equal(contraTope({ gastado: 5 }).detalle, 'Sin tope');
  assert.equal(contraTope({ gastado: 100, tope: 1100, queda: 1000 }, true).detalle, 'Sobraron ₡10 de ₡11');
});

test('lo que viene de cada tarjeta abre esa tarjeta', () => {
  const pago = (extra) => loQueViene({ fecha: '2027-01-11', clase: 'tarjeta', nombre: 'Visa', cuentaId: 'visa', montos: { CRC: 100 }, monto: -100, queda: 0, ...extra }, '2026-12-24').href;
  assert.equal(pago(), '#tarjeta/visa');
  assert.equal(pago({ clase: 'fijo', cuentaId: undefined }), '#deudas');
  assert.equal(pago({ clase: 'quincena', cuentaId: undefined }), undefined);
});

test('un presupuesto con pagos fijos dice qué falta pagar, y no asusta por lo que ya sabías', () => {
  const ver = (datos) => {
    const { detalle, color, clase } = contraTope(datos);
    return [detalle, color, clase];
  };
  assert.deepEqual(ver({ gastado: 300000, tope: 1600000, porPagar: 600000, queda: 700000, propio: 1000000 }), ['Quedan ₡7.000 de ₡16.000 · Falta pagar ₡6.000', 'menta', '']);
  assert.deepEqual(ver({ gastado: 7000000, tope: 8000000, porPagar: 0, queda: 1000000, propio: 1000000 }), ['Quedan ₡10.000 de ₡80.000', 'menta', '']);
  assert.deepEqual(ver({ gastado: 7850000, tope: 8000000, porPagar: 0, queda: 150000, propio: 1000000 }), ['Quedan ₡1.500 de ₡80.000', 'amarillo', '']);
  assert.deepEqual(ver({ gastado: 0, tope: 5000000, porPagar: 5000000, queda: 0, propio: 5000000 }), ['Falta pagar ₡50.000', 'menta', '']);
  assert.deepEqual(ver({ gastado: 0, tope: 5000000, porPagar: 5000000 }), ['Falta pagar ₡50.000', 'menta', '']);
  assert.deepEqual(ver({ gastado: 5900000, tope: 5000000, porPagar: 0 }), ['Ya pagaste lo fijo', 'menta', '']);
  assert.deepEqual(ver({ gastado: 1200000, tope: 1600000, porPagar: 600000, queda: -200000, propio: 1000000 }), ['Te pasaste por ₡2.000 · Falta pagar ₡6.000', 'rojo', 'mal']);
});

test('en Categorías cada fila dice cuánto llevas y qué pago fijo falta', () => {
  assert.equal(avance('Llevas', { hecho: 800000, tope: 2000000 }), 'Llevas ₡8.000');
  assert.equal(avance('Llevas', { hecho: 0, tope: 5000000, porPagar: 5000000 }), 'Falta pagar ₡50.000');
  assert.equal(avance('Llevas', { hecho: 800000, tope: 2000000, porPagar: 600000 }), 'Llevas ₡8.000 · falta pagar ₡6.000');
  assert.equal(avance('Llevas', { hecho: 0, vacio: 'Sin tope' }), 'Sin tope');
  assert.equal(avance('Llevas', { hecho: 100, vacio: 'Sin tope' }), 'Llevas ₡1 · sin tope');
  assert.equal(avance('Llevas', { hecho: 0, tope: 0, vacio: 'Sin tope' }), 'Va en la otra quincena');
});

test('cada cuota dice cuál es y cuándo toca', () => {
  const ver = (extra, modo = 'quincena') => cuandoToca({ numero: 4, plazo: 12, moneda: 'CRC', vence: '2027-01-11', monto: 1000000, falta: 1000000, pagado: 0, completas: 0, enPeriodo: true, ...extra }, modo, '2027-01-02');
  assert.equal(ver(), 'Cuota 4 de 12 · vence el 11 ene');
  assert.equal(ver({ vence: '2027-01-02' }), 'Cuota 4 de 12 · vence hoy');
  assert.equal(ver({ vence: '2026-12-29' }), 'Cuota 4 de 12 · venció el 29 dic');
  assert.equal(ver({ falta: 0, pagado: 1000000, completas: 1 }), 'Cuota 4 de 12 · ya la pagaste');
  assert.equal(ver({ falta: 0, pagado: 3000000, completas: 3 }), '3 cuotas de 12 · ya las pagaste');
  assert.equal(ver({ numero: undefined, plazo: undefined, falta: 0, pagado: 3000000, completas: 3 }), 'Ya pagaste');
  assert.equal(ver({ falta: 0, pagado: 200000, numero: 5 }), 'Adelantaste parte de la cuota 5 de 12');
  assert.equal(ver({ falta: 0, pagado: 500000, numero: undefined, plazo: undefined, completas: 1 }), 'Ya pagaste');
  assert.equal(ver({ falta: 400000, pagado: 600000 }), 'Cuota 4 de 12 · vence el 11 ene · pagaste ₡6.000 · faltan ₡4.000');
  assert.equal(ver({ falta: 0, enPeriodo: false, vence: '2027-02-11' }), 'Cuota 4 de 12 · va el 11 feb, en otra quincena');
  assert.equal(ver({ falta: 0, enPeriodo: false, vence: '2027-02-11', numero: undefined }, 'mes'), 'Va el 11 feb, en otro mes');
  assert.equal(cuandoToca({ falta: 0, pagado: 5000, completas: 1, enPeriodo: true }, 'quincena', '2027-01-02', 'ya lo pasaste'), 'Ya lo pasaste');
});

test('una tarjeta dice cuánto le queda de su límite', () => {
  const limite = { monto: 120000, moneda: 'USD' };
  const ver = (cupo, extra = { limite }) => {
    const { valor, detalle, color, clase, parte, href } = contraLimite({ id: 'visa', ...extra }, cupo);
    return [valor, detalle, color, clase, parte && Math.round(parte * 100), href];
  };
  assert.deepEqual(ver(120000), ['$1.200', 'Disponibles de $1.200', 'menta', '', 0, '#tarjeta/visa']);
  assert.deepEqual(ver(24001), ['$240,01', 'Disponibles de $1.200', 'menta', '', 80, '#tarjeta/visa']);
  assert.deepEqual(ver(24000), ['$240', 'Disponibles de $1.200', 'amarillo', '', 80, '#tarjeta/visa']);
  assert.deepEqual(ver(0), ['$0', 'Disponibles de $1.200', 'amarillo', '', 100, '#tarjeta/visa']);
  assert.deepEqual(ver(-500), ['$5', 'Te pasaste del límite de $1.200', 'rojo', 'mal', 100, '#tarjeta/visa']);
  assert.deepEqual(ver(null, {}), [undefined, 'Ponle su límite para ver cuánto te queda', undefined, undefined, undefined, '#ajustes']);
  assert.deepEqual(ver(undefined), [undefined, 'Escribe el tipo de cambio en Ajustes', undefined, undefined, undefined, '#ajustes']);
});

test('una quincena se nombra por sus días', () => {
  assert.equal(rangoDe({ desde: '2026-12-15', hasta: '2026-12-30' }), '15 al 30 dic');
  assert.equal(rangoDe({ desde: '2026-12-31', hasta: '2027-01-14' }), '31 dic al 14 ene');
});

test('cada movimiento se titula con lo más concreto que se sabe', () => {
  const base = { tipo: 'gasto', cuentaId: 'visa', categoriaId: 'transporte', subtipoId: 'uber' };
  assert.deepEqual(rotulo(estado, base), { titulo: 'Uber', detalle: 'Transporte · Visa', icono: 'car', color: 'azul' });
  assert.equal(rotulo(estado, { ...base, descripcion: 'Aeropuerto' }).titulo, 'Aeropuerto');
  assert.equal(rotulo(estado, { ...base, descripcion: 'Aeropuerto' }).detalle, 'Transporte · Uber · Visa');
  assert.deepEqual([rotulo(estado, { ...base, subtipoId: undefined }).titulo, rotulo(estado, { ...base, subtipoId: undefined }).detalle], ['Transporte', 'Visa']);
  assert.equal(rotulo(estado, { tipo: 'gasto', cuentaId: 'bac' }).titulo, 'Gasto');
  assert.equal(rotulo(estado, { tipo: 'ajuste_menos', cuentaId: 'bac', descripcion: 'Ajuste sin explicar' }).detalle, 'Ajuste · BAC');
  assert.equal(rotulo(estado, { tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa' }).titulo, 'Pago de Visa');
  assert.equal(rotulo(estado, { tipo: 'traslado', cuentaId: 'visa', destinoId: 'bac' }).titulo, 'Traspaso a BAC');
  assert.equal(rotulo(estado, { ...base, estado: 'por_revisar' }).detalle, 'Transporte · Visa · por revisar');
});

test('una categoría creada por la persona también tiene icono', () => {
  const propia = { ...estado, categorias: [{ id: 'x1', nombre: 'Mascotas', subtipos: [] }] };
  assert.deepEqual(rotulo(propia, { tipo: 'gasto', cuentaId: 'bac', categoriaId: 'x1' }), { titulo: 'Mascotas', detalle: 'BAC', icono: 'tag', color: 'gris' });
});

test('el gasto del día suma solo gastos y convierte los dólares', () => {
  const dia = [
    { tipo: 'gasto', monto: 1000, moneda: 'CRC', cuentaId: 'bac' },
    { tipo: 'gasto', monto: 200, moneda: 'USD', cuentaId: 'visa' },
    { tipo: 'gasto', monto: 200, moneda: 'USD', cuentaId: 'bac', montoCuenta: 101000 },
    { tipo: 'gasto', monto: 9000, moneda: 'CRC', cuentaId: 'bac', estado: 'ignorado' },
    { tipo: 'ingreso', monto: 7000, moneda: 'CRC', cuentaId: 'bac' },
    { tipo: 'traslado', monto: 5000, moneda: 'CRC', cuentaId: 'bac', destinoId: 'visa' },
  ];
  assert.equal(gastoDelDia(estado, dia), 1000 + 100000 + 101000);
  assert.equal(gastoDelDia({ ...estado, config: {} }, [dia[1]]), null);
  assert.equal(gastoDelDia(estado, [dia[4]]), 0);
});

test('un SINPE sin concepto dice hacia dónde fue', () => {
  assert.equal(rotulo(estado, { id: 'sinpe-1', tipo: 'gasto', cuentaId: 'bac' }).titulo, 'SINPE enviado');
  assert.equal(rotulo(estado, { id: 'sinpe-1', tipo: 'ingreso', cuentaId: 'bac', descripcion: 'almuerzo' }).detalle, 'SINPE recibido · BAC');
  assert.equal(rotulo(estado, { id: 'sinpe-1', tipo: 'presto', cuentaId: 'bac' }).titulo, 'Presté');
});

test('una compra sin procesar lo dice en su fila', () => {
  const detalle = (fechaCargo) => rotulo(estado, { id: 'x', tipo: 'gasto', cuentaId: 'bac', comercio: 'SODA', fechaCargo }).detalle;
  assert.deepEqual([detalle(SIN_PROCESAR), detalle('2026-12-24')], ['Gasto · BAC · sin procesar', 'Gasto · BAC']);
});

test('la hora de los correos sale en hora local', () => {
  assert.match(momentoLocal('2026-12-24T03:10:00.000Z'), /^23 dic\.?, 9:10/);
});

test('un préstamo muestra a la persona, y lo que pagas cuenta como gasto del día', () => {
  const conDeudas = { ...estado, deudas: [{ id: 'ana', persona: 'Ana' }] };
  const abono = { id: 'a', tipo: 'abono_mio', monto: 1000, moneda: 'CRC', cuentaId: 'bac', deudaId: 'ana' };
  assert.deepEqual([rotulo(conDeudas, abono).titulo, rotulo(conDeudas, abono).detalle], ['Ana', 'Pagué un préstamo · BAC']);
  assert.equal(rotulo(conDeudas, { ...abono, tipo: 'gasto', cuentaId: undefined, categoriaId: 'finanzas', descripcion: 'Préstamo perdido' }).titulo, 'Ana');
  assert.equal(gastoDelDia(conDeudas, [abono]), 1000);
  assert.equal(gastoDelDia(conDeudas, [abono], 'finanzas'), 0);
  assert.equal(gastoDelDia(conDeudas, [{ ...abono, estado: 'ignorado' }]), 0);
  assert.equal(gastoDelDia(conDeudas, [{ ...abono, tipo: 'abono_recibido' }]), 0);
});

test('Inicio siempre dice cómo va la lectura de correos', () => {
  const ver = (extra, conectada = true) => {
    const { titulo, detalle, href, color } = resumenDeCorreos({ movimientos: [], correos: [], cuentas: [], deudas: [], config: {}, ...extra }, conectada);
    return [titulo, detalle, href, color];
  };
  const correo = '2026-12-24T17:15:00.000Z';
  assert.deepEqual(ver({}, false), ['Sin conexión con tu hoja', 'No se leen correos ni se guarda copia', '#ajustes', 'naranja']);
  assert.deepEqual(ver({}), ['Correos sin leer todavía', 'Toca para leerlos ahora', '#revisar', 'naranja']);
  const [titulo, detalle, , color] = ver({ correo, sincronizado: correo });
  assert.deepEqual([titulo, color], ['Nada por revisar', 'menta']);
  assert.match(detalle, /^Correos leídos: 24 dic/);
  assert.match(ver({ correo, sincronizado: '2026-12-24T20:15:00.000Z' })[1], /^Los correos no se leen desde/);
  const raro = [{ id: 'c', resultado: 'no_entendido' }];
  assert.deepEqual(ver({ correos: raro, correo, sincronizado: correo }).slice(0, 1), ['1 por revisar']);
  assert.deepEqual(ver({ correos: raro }).slice(0, 2), ['1 por revisar', 'Correos sin leer todavía']);
});

test('un movimiento dividido dice en cuántas partes y cuánto es tuyo', () => {
  const partes = [{ tipo: 'de_paso_salida', monto: 1300000 }, { tipo: 'gasto', monto: 300000, categoriaId: 'comida' }];
  const m = { id: 'sinpe-1', tipo: 'gasto', monto: 1600000, moneda: 'CRC', cuentaId: 'bac', partes };
  assert.deepEqual([rotulo(estado, m).titulo, rotulo(estado, m).detalle], ['SINPE enviado', 'Dividido en 2, ₡3.000 tuyos · BAC']);
  assert.equal(rotulo(estado, m).icono, 'scissors');
  const propias = [{ ...partes[1], monto: 1300000 }, partes[1]];
  assert.equal(rotulo(estado, { ...m, partes: propias }).detalle, 'Dividido en 2 · BAC');
  assert.equal(gastoDelDia(estado, [m]), 300000);
  assert.equal(gastoDelDia(estado, [{ ...m, partes: [{ ...partes[1], monto: 1300000, categoriaId: 'casa' }, partes[1]] }], 'comida'), 300000);
});

test('una devolución dice de cuál gasto es, y el día de ese gasto baja', () => {
  const gasto = { id: 'cena', tipo: 'gasto', monto: 2000000, moneda: 'CRC', cuentaId: 'visa', comercio: 'SODA EJEMPLO', categoriaId: 'comida', fecha: '2026-12-12T20:00' };
  const vuelve = { id: 'sinpe-1', tipo: 'ingreso', monto: 500000, moneda: 'CRC', cuentaId: 'bac', devuelveId: 'cena', fecha: '2026-12-20T09:00' };
  const con = { ...estado, movimientos: [gasto, vuelve] };
  assert.equal(rotulo(con, vuelve).titulo, 'Devolución de SODA EJEMPLO');
  assert.equal(rotulo(con, { ...vuelve, descripcion: 'Ana' }).detalle, 'Devolución de SODA EJEMPLO · BAC');
  assert.equal(rotulo({ ...con, movimientos: [vuelve] }, vuelve).titulo, 'SINPE recibido');
  assert.equal(gastoDelDia(con, [gasto]), 1500000);
  assert.deepEqual([ingresoDe(con, [vuelve]), ingresoDe({ ...con, movimientos: [vuelve] }, [vuelve])], [0, 500000]);
});

test('sin tipo de cambio, un total con dólares no se inventa', () => {
  const m = { id: 'a', tipo: 'ingreso', monto: 100, moneda: 'USD', cuentaId: 'bac', categoriaId: 'ingresos', fecha: '2026-12-20T09:00' };
  assert.equal(ingresoDe({ ...estado, config: {} }, [m]), null);
  assert.equal(ingresoDe(estado, [m]), 50000);
  assert.equal(ingresoDe(estado, [m], 'comida'), 0);
});

test('lo que va y viene del ahorro se lee por su nombre, y dice si se anotó solo', () => {
  const estado = { cuentas: [{ id: 'bac', nombre: 'BAC', clase: 'debito' }, { id: 'multi', nombre: 'Multimoney', clase: 'ahorro' }], categorias: [] };
  const ver = (m) => rotulo(estado, { tipo: 'traslado', monto: 100, moneda: 'CRC', estado: 'ok', ...m });
  assert.deepEqual(ver({ id: 'fijo-a-2026-12-31', cuentaId: 'bac', destinoId: 'multi' }), { titulo: 'Traspaso a Multimoney', detalle: 'BAC · anotado solo', icono: 'piggy-bank', color: 'verde' });
  assert.deepEqual(ver({ id: 'x', cuentaId: 'multi', destinoId: 'bac' }), { titulo: 'Traspaso desde Multimoney', detalle: 'BAC', icono: 'piggy-bank', color: 'verde' });
});

test('en una cuenta se ve lo que salió y lo que entró; en la lista general, como siempre', () => {
  const [bac, mm] = [{ id: 'usd', moneda: 'USD' }, { id: 'mm', moneda: 'USD' }];
  const pase = { tipo: 'traslado', cuentaId: 'usd', destinoId: 'mm', monto: 5000, moneda: 'USD' };
  assert.deepEqual([loQueMueve(pase, bac), loQueMueve(pase, mm), loQueMueve(pase)], [{ valor: '−$50', otra: false, clase: '' }, { valor: '+$50', otra: false, clase: 'entra' }, { valor: '$50', otra: false, clase: '' }]);
  const deColones = { ...pase, cuentaId: 'crc', monto: 2500000, moneda: 'CRC', montoDestino: 5000, monedaDestino: 'USD' };
  assert.deepEqual([loQueMueve(deColones, { id: 'crc', moneda: 'CRC' }), loQueMueve(deColones, mm)], [{ valor: '−₡25.000', otra: '$50', clase: '' }, { valor: '+₡25.000', otra: '$50', clase: 'entra' }]);
  assert.equal(loQueMueve({ tipo: 'gasto', cuentaId: 'crc', monto: 1000, moneda: 'USD', montoCuenta: 450000 }, { id: 'crc', moneda: 'CRC' }).valor, '−₡4.500');
  assert.deepEqual(loQueMueve({ tipo: 'ingreso', cuentaId: 'usd', monto: 100, moneda: 'USD' }), { valor: '+$1', otra: false, clase: 'entra' });
});

test('una transferencia a la cuenta no se llama igual que un SINPE Móvil', () => {
  const ver = (tipo, directo) => rotulo(estado, { id: 'sinpe-1', tipo, cuentaId: 'bac', directo }).titulo;
  assert.deepEqual([ver('gasto'), ver('gasto', true), ver('ingreso'), ver('ingreso', true)], ['SINPE enviado', 'Transferencia enviada', 'SINPE recibido', 'Transferencia recibida']);
});

test('el simulador dice cuánto antes terminas, cuánto queda y cuánto ahorras', () => {
  const terminaEn = (meses) => sumarMeses('2027-01-05', meses - 1, 5);
  const ver = (prestamo, extra, cada) => efectoDeAbonar(prestamo, { extra, cada, moneda: 'CRC', terminaEn }).map(({ titulo, detalle, valor }) => [titulo, detalle, valor]);
  const banco = { saldo: 100000000, tasaAnual: 12, cuota: 10000000 };
  assert.deepEqual(ver(banco, 20000000, 'una'), [
    ['Terminas 2 meses antes', 'En septiembre de 2027, no en noviembre de 2027', undefined],
    ['Cuotas que te faltarían', 'Sin abonar son 11', '9'],
    ['Quedarías debiendo', undefined, '₡800.000'],
    ['Ahorras en intereses', 'Estimado', '₡20.889'],
  ]);
  assert.deepEqual(ver({ saldo: 60000, cuota: 10000 }, 5000, 'mes'), [
    ['Terminas 2 meses antes', 'En abril de 2027, no en junio de 2027', undefined], ['Cuotas que te faltarían', 'Sin abonar son 6', '4'],
  ]);
  assert.deepEqual(ver({ saldo: 60000, cuota: 10000 }, 100, 'una'), [
    ['Terminas en el mismo mes', 'En junio de 2027', undefined], ['Quedarías debiendo', undefined, '₡599'],
  ]);
  assert.equal(ver({ saldo: 1500000, cuota: 10000 }, 10000, 'quincena')[0][0], 'Terminas 8 años y 4 meses antes');
  assert.equal(ver({ saldo: 260000, cuota: 10000 }, 10000, 'mes')[0][0], 'Terminas 1 año y 1 mes antes');
  assert.deepEqual(ver(banco, 150000000, 'una'), [['Lo pagas completo hoy', 'Te bastan ₡1.000.000', undefined], ['Ahorras en intereses', 'Estimado', '₡58.985']]);
  assert.equal(ver(banco, 100000000, 'una')[0][1], undefined, 'si es justo lo que debes no dice que basta menos');
  const corto = { ...banco, cuota: 900000 };
  assert.deepEqual(ver(corto, 100000, 'mes'), [['Así no terminas de pagarlo', 'La cuota no alcanza para bajar la deuda. Revisa la cuota y el interés.', undefined]]);
  assert.deepEqual(ver(corto, 50000000, 'mes'), [['Terminas en 2 meses', 'En febrero de 2027. Solo con la cuota no terminas.', undefined]]);
});

test('una fecha dentro de una frase dice hoy, ayer o el día', () => {
  assert.equal(elDia('2026-12-25', '2026-12-25'), 'hoy');
  assert.equal(elDia('2026-12-24', '2026-12-25'), 'ayer');
  assert.equal(elDia('2026-12-31', '2027-01-01'), 'ayer');
  assert.match(elDia('2026-12-20', '2026-12-25'), /^el 20 dic/);
  assert.match(elDia('2027-07-13', '2026-12-25'), /^el 13 jul.* 2027$/);
});

test('cada cosa que viene dice cuándo es y cuánto quedaría', () => {
  const ver = (extra) => {
    const { titulo, detalle, valor, clase } = loQueViene({ fecha: '2027-01-03', clase: 'fijo', nombre: 'Internet', montos: { CRC: 2500000 }, monto: -2500000, queda: 9000000, ...extra }, '2026-12-25');
    return [titulo, detalle.replaceAll('.', ''), valor, clase];
  };
  assert.deepEqual(ver(), ['Internet', '3 ene · quedan ₡90000', '₡25.000', '']);
  assert.equal(ver({ queda: 0 })[1], '3 ene · quedan ₡0');
  assert.deepEqual(ver({ queda: -500000 }), ['Internet', '3 ene · faltan ₡5000', '₡25.000', 'mal']);
  assert.deepEqual(ver({ clase: 'quincena', nombre: 'Quincena', monto: 2500000 }).toSpliced(1, 1), ['Quincena', '+₡25.000', 'entra']);
  assert.deepEqual(ver({ clase: 'tarjeta', nombre: 'Visa', montos: { CRC: 100000, USD: 1000 } }).toSpliced(1, 1), ['Pago de Visa', '₡1.000 + $10', '']);
  assert.equal(ver({ clase: 'cuota', nombre: 'BN' })[0], 'Cuota de BN');
  assert.equal(ver({ clase: 'aporte', nombre: 'Multimoney' })[0], 'Traspaso a Multimoney');
  assert.deepEqual(ver({ clase: 'objetivo', nombre: 'Viaje', montos: undefined, monto: undefined, queda: undefined }), ['Vence tu objetivo Viaje', '3 ene · pásalo a tu cuenta', undefined, '']);
  assert.match(ver({ fecha: '2026-12-25' })[1], /^Hoy · /);
  assert.match(ver({ fecha: '2026-12-24' })[1], /^Venció ayer · /);
  assert.match(ver({ fecha: '2026-12-20' })[1], /^Venció el 20 dic · /);
});

test('el punto más bajo explica de qué día es', () => {
  const ver = (extra) => masBajoEn({ queda: 100, fecha: '2027-01-11', clase: 'tarjeta', nombre: 'Visa', ...extra }, '2026-12-25').replaceAll('.', '');
  assert.equal(ver(), 'El 11 ene, después de pagar Visa');
  assert.equal(ver({ clase: 'aporte', nombre: 'Multimoney' }), 'El 11 ene, después del traspaso a Multimoney');
  assert.equal(ver({ fecha: '2026-12-20', nombre: 'Internet', clase: 'fijo' }), 'Hoy, después de pagar Internet');
  assert.equal(ver({ fecha: '2026-12-25', nombre: 'Internet', clase: 'fijo' }), 'Hoy, después de pagar Internet');
  assert.equal(ver({ fecha: '2026-12-25', clase: undefined, nombre: undefined }), 'Es lo que tienes hoy');
});

test('la pregunta de pago fijo dice por qué lo cree', () => {
  const m = { fecha: '2026-12-20T04:00', comercio: 'STREAMING EJEMPLO 24', monto: 400000, moneda: 'CRC' };
  const { titulo, detalle, valor } = preguntaDeFijo({ m: { ...m, automatico: true } }, '2026-12-25');
  assert.deepEqual([titulo, detalle.replaceAll('.', ''), valor], ['¿Es fijo STREAMING EJEMPLO?', 'Se cobró solo el 20 dic', '₡4.000']);
  const { detalle: dos } = preguntaDeFijo({ m, previo: { ...m, fecha: '2026-11-19T04:00' } }, '2026-12-25');
  assert.equal(dos.replaceAll('.', ''), 'Te cobró el 19 nov y el 20 dic');
  assert.equal(preguntaDeFijo({ m: { ...m, automatico: true }, previo: { ...m, fecha: '2026-11-19T04:00' } }, '2026-12-25').detalle.replaceAll('.', ''), 'Se cobró solo el 20 dic');
});

test('la escala de la gráfica cabe con montos negativos y deja el cero a la vista', () => {
  const lineas = (...datos) => escala(...datos).lineas;
  assert.deepEqual(lineas(300), [0, 200, 400]);
  assert.deepEqual(lineas(100, -50), [-50, 0, 50, 100]);
  assert.deepEqual(lineas(0, -300), [-400, -200, 0]);
  assert.deepEqual(lineas(1000, -10), [-500, 0, 500, 1000]);
  const montos = [0, 1, 3, 7, 10, 95, 150, 700, 12345, 999999, 1450000, 29000000, 450000000];
  for (const [mayor, menor] of montos.flatMap((mayor) => montos.map((menor) => [mayor, -menor])).filter(([mayor, menor]) => mayor || menor)) {
    const { lineas: suyas, y } = escala(mayor, menor);
    assert.ok(suyas.length <= 4 && suyas.includes(0) && suyas[0] <= menor && suyas.at(-1) >= mayor, `${mayor} ${menor}`);
    assert.ok(y(mayor) >= 10 && y(menor) <= 144 && y(mayor) <= y(menor), `${mayor} ${menor}`);
  }
  assert.deepEqual([1500000, -1500000, -2500, 0].map(corto), ['1,5 M', '−1,5 M', '−2,5 mil', '0']);
});

test('una fecha importante se ve en lo que viene y en lo más bajo', () => {
  const navidad = { fecha: '2026-12-24', clase: 'evento', nombre: 'Navidad', id: 'navidad-2026', montos: { CRC: 2500000 }, monto: -2500000, queda: 1000000 };
  const fila = loQueViene(navidad, '2026-12-20');
  assert.deepEqual([fila.titulo, fila.valor, fila.href, fila.icono], ['Navidad', '₡25.000', '#fecha/navidad-2026', 'gift']);
  assert.match(fila.detalle, /quedan ₡10\.000/);
  assert.equal(masBajoEn(navidad, '2026-12-20'), 'El 24 dic, después de Navidad');
});

test('una compra dice para qué fecha es', () => {
  const estado = { cuentas: [], categorias: [], apartados: [{ id: 'navidad-2026', nombre: 'Navidad', estado: 'activo', fecha: '2026-12-24' }] };
  const m = { tipo: 'gasto', comercio: 'Juguetería', apartadoId: 'navidad-2026' };
  assert.match(rotulo(estado, m).detalle, /para Navidad/);
  assert.doesNotMatch(rotulo({ ...estado, apartados: [{ ...estado.apartados[0], estado: 'liberado' }] }, m).detalle, /para/);
  assert.doesNotMatch(rotulo({ cuentas: [], categorias: [] }, m).detalle, /para/);
});

test('una compra dice qué pago fijo baja, y cada opción cuánto queda', () => {
  const estado = { cuentas: [], categorias: [], fijos: [{ id: 'alq', nombre: 'Alquiler' }] };
  const m = { tipo: 'gasto', comercio: 'Ferretería', apartadoId: 'fijo-alq-2026-12-31' };
  assert.match(rotulo(estado, m).detalle, /^Gasto · baja Alquiler$/);
  assert.doesNotMatch(rotulo({ ...estado, fijos: [] }, m).detalle, /baja/);
  const ver = (extra) => nombreDeFuente({ id: 'fijo-alq-2026-12-31', nombre: 'Alquiler', fecha: '2026-12-31', monto: 2000000, moneda: 'CRC', ...extra });
  assert.equal(ver(), 'Alquiler del 31 dic · quedan ₡20.000');
  assert.equal(ver({ monto: 0 }), 'Alquiler del 31 dic · ya pagado');
  assert.equal(ver({ id: 'paseo', nombre: 'Paseo' }), 'Paseo · quedan ₡20.000');
  assert.equal(ver({ id: 'paseo', nombre: 'Paseo', monto: 0 }), 'Paseo · ya no queda nada');
});

test('cada fecha dice cómo va', () => {
  const navidad = { id: 'navidad-2026', nombre: 'Navidad', fecha: '2026-12-24', monto: 10000000, moneda: 'CRC', gastado: 3000000, queda: 7000000 };
  const ver = (extra, hoy = '2026-12-20') => {
    const { detalle, valor, parte, color, clase } = comoVaLaFecha({ ...navidad, ...extra }, hoy, 500);
    return [detalle, valor, parte, color, clase];
  };
  assert.deepEqual(ver({}), ['24 dic · llevas ₡30.000', '₡100.000', 0.3, 'menta', '']);
  assert.deepEqual(ver({ gastado: 0, queda: 10000000 }), ['24 dic · todavía nada', '₡100.000', 0, 'menta', '']);
  assert.deepEqual(ver({ gastado: 12000000, queda: 0 }), ['24 dic · te pasaste por ₡20.000', '₡100.000', 1.2, 'rojo', 'mal']);
  assert.deepEqual(ver({}, '2026-12-26'), ['Fue el 24 dic · gastaste ₡30.000', '₡100.000', 0.3, 'menta', '']);
  assert.deepEqual(ver({ gastado: 10000000, queda: 0 }), ['24 dic · llevas ₡100.000', '₡100.000', 1, 'menta', ''], 'justo no es pasarse');
  assert.equal(ver({}, '2026-12-24')[0], '24 dic · llevas ₡30.000', 'ese día todavía cuenta');
  assert.equal(ver({ monto: 20000, moneda: 'USD' })[2], 0.3, 'en dólares');
});

test('en Categorías cada fecha dice cuándo es y cuánto falta', () => {
  const hoy = '2026-12-20';
  assert.equal(cuandoEs({ fecha: '2026-12-24', gastado: 0, falta: 10000000 }, hoy), 'Es el 24 dic', 'sin gastar, lo que queda ya es el monto');
  assert.equal(cuandoEs({ fecha: '2027-01-09', gastado: 0, falta: 10000000 }, hoy), 'Es el 9 ene');
  assert.equal(cuandoEs({ fecha: '2026-12-24', gastado: 3000000, falta: 7000000 }, hoy), 'Es el 24 dic · llevas ₡30.000 · quedan ₡70.000');
  assert.equal(cuandoEs({ fecha: '2026-12-15', gastado: 3000000, falta: 0 }, hoy), 'Fue el 15 dic · llevas ₡30.000');
  assert.equal(cuandoEs({ fecha: hoy, gastado: 100, falta: 100 }, hoy), 'Es hoy · llevas ₡1 · quedan ₡1');
});
