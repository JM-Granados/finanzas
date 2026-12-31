import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticos } from '../docs/js/automaticos.js';
import { avisoDe } from '../docs/js/avisos.js';
import { conviene, tramosDe } from '../docs/js/conviene.js';
import { conSuPrecio, fijosPendientes, saltar } from '../docs/js/deudas.js';
import { alDia, deDonde, eventosDe, fijosAlDia, fuenteDeCategoria, fuentesDe, rebajasDe } from '../docs/js/eventos.js';
import { aCSV, resumenTexto } from '../docs/js/exportar.js';
import { resumen } from '../docs/js/motor.js';
import { elegirPeriodo } from '../docs/js/periodos.js';
import { gastosEsperados, umbrales } from '../docs/js/presupuesto.js';
import { borrarMovimiento, fijoDesde, movimientoDesde, pagarFijo } from '../docs/js/registro.js';
import { clasificar, dividir, fijoSugerido } from '../docs/js/revision.js';

const HOY = '2026-12-16';
const mil = (miles) => miles * 100000;
const bac = { id: 'bac', nombre: 'BAC', clase: 'debito', moneda: 'CRC', saldoInicial: mil(200), fechaInicial: '2026-12-01T08:00' };
const visa = { id: 'visa', nombre: 'Visa', clase: 'credito', diaCorte: 28, diaPago: 11, fechaInicial: '2026-12-01T08:00' };
const alquiler = { id: 'alq', nombre: 'Alquiler', monto: mil(60), moneda: 'CRC', dia: 31, cadaMeses: 1, quincenal: true, proximo: '2026-12-31', categoriaId: 'casa' };
const paseo = { id: 'paseo', nombre: 'Paseo', monto: mil(30), moneda: 'CRC', fecha: '2026-12-28', estado: 'activo' };
const CATEGORIAS = [
  { id: 'casa', nombre: 'Casa', subtipos: [] }, { id: 'comida', nombre: 'Comida', subtipos: [], presupuesto: { monto: mil(50) } },
  { id: 'transporte', nombre: 'Transporte', subtipos: [{ id: 'gasolina', nombre: 'Gasolina', presupuesto: { monto: mil(20) } }] },
];
const hacer = (extra = {}) => ({
  cuentas: [bac, visa], movimientos: [], planes: [], deudas: [], fijos: [alquiler], apartados: [paseo], categorias: CATEGORIAS, correos: [], dolar: [],
  config: { feriados: ['12-25', '01-01'], tasaRef: 500, quincena: { monto: mil(300), moneda: 'CRC', cuentaId: 'bac' } }, ...extra,
});
const DEL_31 = 'fijo-alq-2026-12-31';
const gasto = (miles, extra) => ({
  id: `g${miles}`, tipo: 'gasto', monto: mil(miles), moneda: 'CRC', cuentaId: 'bac', fecha: '2026-12-16T10:00', estado: 'ok', origen: 'manual', categoriaId: 'casa', apartadoId: DEL_31, ...extra,
});
const dividido = (extra) => gasto(80, {
  apartadoId: undefined, categoriaId: undefined,
  partes: [{ tipo: 'gasto', monto: mil(40), categoriaId: 'casa', apartadoId: DEL_31 }, { tipo: 'gasto', monto: mil(40), categoriaId: 'comida', apartadoId: 'paseo' }], ...extra,
});
const falta = (extra, hoy = HOY) => {
  const estado = hacer(extra);
  const { proximo, monto, lleva = 0 } = alDia(estado, estado.fijos[0], hoy);
  return [proximo, (monto - lleva) / 100000];
};
const con = (...movimientos) => falta({ movimientos });
const quincenaDe = (estado, hoy = HOY) => elegirPeriodo(estado, 'quincena', undefined, hoy).periodo;

test('lo que pagas por su cuenta baja el próximo pago fijo', () => {
  assert.deepEqual(con(), ['2026-12-31', 60]);
  assert.deepEqual(con(gasto(40)), ['2026-12-31', 20]);
  assert.deepEqual(con(gasto(40), gasto(10, { categoriaId: 'transporte', subtipoId: 'gasolina' })), ['2026-12-31', 10], 'de cualquier categoría');
  assert.deepEqual(con(dividido()), ['2026-12-31', 20], 'solo la parte suya');
  assert.deepEqual(con(gasto(40, { apartadoId: undefined }), gasto(5, { apartadoId: 'fijo-otro-2026-12-31' }), gasto(6, { apartadoId: 'fijo-alq-b-2026-12-31' }), gasto(7, { apartadoId: 'paseo' })), ['2026-12-31', 60], 'ni lo normal ni lo de otros');
  assert.deepEqual(con(gasto(40, { estado: 'ignorado' }), gasto(41, { borrado: true }), gasto(42, { fecha: '2026-12-17T10:00' })), ['2026-12-31', 60], 'ni ignorado, ni borrado, ni del futuro');
  assert.deepEqual(con(gasto(40), gasto(15, { tipo: 'ingreso', apartadoId: undefined, devuelveId: 'g40' })), ['2026-12-31', 35], 'lo que te devuelven vuelve a deberse');
  assert.deepEqual(con(gasto(40, { cuentaId: 'visa', moneda: 'USD', monto: 4000 })), ['2026-12-31', 40], 'en dólares');
  assert.deepEqual(con(gasto(40, { cuentaId: 'visa', planId: 'p' })), ['2026-12-31', 20], 'a tasa cero cuenta completa');
});

test('un pago fijo en dólares baja en dólares', () => {
  const seguro = { ...alquiler, moneda: 'USD', monto: 12000 };
  assert.deepEqual(falta({ fijos: [seguro], movimientos: [gasto(40)] }), ['2026-12-31', 0.04]);
  assert.equal(alDia(hacer({ fijos: [seguro], movimientos: [gasto(1, { monto: 3333, moneda: 'USD', cuentaId: 'visa' })] }), seguro, HOY).lleva, 3333);
});

test('si gastas de más, el resto baja el siguiente', () => {
  assert.deepEqual(con(gasto(60)), ['2027-01-15', 60]);
  assert.deepEqual(con(gasto(80)), ['2027-01-15', 40]);
  assert.deepEqual(con(gasto(80), gasto(50, { apartadoId: 'fijo-alq-2027-01-15' })), ['2027-01-31', 50]);
  assert.deepEqual(con(gasto(30), gasto(31, { apartadoId: 'fijo-alq-2027-01-15' })), ['2027-01-15', 59], 'si uno se borra, los otros cubren primero lo que vence antes');
  assert.deepEqual(falta({ fijos: [{ ...alquiler, monto: 0 }], movimientos: [gasto(5)] })[0], '2026-12-31', 'un monto en cero no da vueltas sin fin');
});

test('el banco y lo que viene cuadran igual: gastar por su cuenta no cambia lo que te queda', () => {
  const antes = resumen(hacer(), HOY);
  assert.equal(antes.margen, mil(170));
  for (const cuentaId of ['bac', 'visa']) {
    const { movimientos } = movimientoDesde(hacer(), { ...gasto(40), id: undefined, cuentaId }, HOY);
    assert.equal(movimientos[0].apartadoId, DEL_31);
    const estado = hacer({ movimientos });
    const r = resumen(estado, HOY);
    assert.deepEqual([r.quincenas.at(-1).queda, r.disponible], [antes.quincenas.at(-1).queda, antes.disponible - mil(40)], cuentaId);
    assert.deepEqual(r.proximos.filter(({ clase }) => clase === 'fijo').slice(0, 2).map(({ fecha, monto }) => [fecha, monto]), [['2026-12-31', -mil(20)], ['2027-01-15', -mil(60)]]);
  }
});

test('la compra dividida baja la fecha y el pago, cada parte lo suyo', () => {
  const estado = hacer({ movimientos: [dividido({ partes: [{ tipo: 'gasto', monto: mil(55), categoriaId: 'casa', apartadoId: DEL_31 }, { tipo: 'gasto', monto: mil(25), categoriaId: 'comida', apartadoId: 'paseo' }] })] });
  assert.deepEqual(falta(estado), ['2026-12-31', 5]);
  assert.deepEqual(eventosDe(estado, HOY).map(({ gastado, queda }) => [gastado, queda]), [[mil(25), mil(5)]]);
  assert.deepEqual(rebajasDe(estado, alquiler, HOY).map(({ m, monto }) => [m.id, m.monto, monto]), [['g80', mil(55), mil(55)]]);
});

test('al pagarlo te propone lo que falta, y el pago fijo sigue igual', () => {
  const estado = hacer({ movimientos: [gasto(40)] });
  const [fijo] = fijosAlDia(estado, HOY);
  const pago = gasto(20, { apartadoId: undefined, fecha: '2026-12-31T09:00' });
  const cambios = pagarFijo(estado, fijo, pago);
  assert.deepEqual(cambios.fijos, [{ ...alquiler, proximo: '2027-01-15' }]);
  const pagado = { ...estado, movimientos: [...estado.movimientos, ...cambios.movimientos], fijos: cambios.fijos };
  assert.deepEqual(falta(pagado, '2026-12-31'), ['2027-01-15', 60], 'lo de antes no baja el siguiente');
  const sinPago = { ...pagado, fijos: borrarMovimiento(pagado, 'g20').fijos, movimientos: estado.movimientos };
  assert.deepEqual(falta(sinPago, '2026-12-31'), ['2026-12-31', 20], 'si borras el pago vuelve a faltar lo mismo');
});

test('borrar el pago devuelve también lo que venía de más', () => {
  for (const [miles, queda] of [[80, 40], [130, 50]]) {
    const estado = hacer({ movimientos: [gasto(miles)] });
    const [fijo] = fijosAlDia(estado, HOY);
    const { movimientos: [pago], fijos } = pagarFijo(estado, fijo, gasto(queda, { apartadoId: undefined, fecha: '2027-01-15T09:00' }));
    const pagado = { ...estado, movimientos: [...estado.movimientos, pago], fijos };
    const vuelve = { ...estado, fijos: borrarMovimiento(pagado, pago.id).fijos };
    assert.deepEqual(falta(vuelve, '2027-01-15'), [fijo.proximo, queda], `${miles}`);
  }
  const estado = hacer({ movimientos: [gasto(72), gasto(61, { monto: mil(60), apartadoId: 'fijo-alq-2027-01-15', fecha: '2027-01-02T09:00' })] });
  const [fijo] = fijosAlDia(estado, '2027-01-28');
  const { movimientos: [pago], fijos } = pagarFijo(estado, fijo, gasto(48, { apartadoId: undefined, fecha: '2027-01-28T09:00' }));
  const { fijos: vuelve } = borrarMovimiento({ ...estado, movimientos: [...estado.movimientos, pago], fijos }, pago.id);
  assert.deepEqual(falta({ ...estado, fijos: vuelve }, '2027-01-28'), [fijo.proximo, 48], 'aunque viniera de dos pagos atrás');
});

test('cambiarle la fecha al pago no pierde lo que ya llevas, y pasarlo al siguiente sí', () => {
  const datos = { nombre: 'Alquiler', monto: '60.000', moneda: 'CRC', categoriaId: 'casa' };
  const alCambiar = (previo, cambios) => falta({ fijos: [fijoDesde({ ...datos, cadaMeses: previo.quincenal ? 'quincena' : '1', ...cambios }, previo)], movimientos: [gasto(40)] });
  assert.deepEqual(alCambiar(alquiler, { proximo: '2026-12-30' }), ['2026-12-30', 20]);
  assert.deepEqual(alCambiar(alquiler, { proximo: '2027-01-15' }), ['2027-01-15', 60]);
  const alMes = { ...alquiler, quincenal: undefined };
  assert.deepEqual(alCambiar(alMes, { proximo: '2027-01-05' }), ['2027-01-05', 20]);
  assert.deepEqual(alCambiar(alMes, { proximo: '2027-01-31' }), ['2027-01-31', 60]);
  assert.deepEqual(alCambiar(alquiler, { proximo: '2026-12-31', monto: '45.000' }), ['2026-12-31', 5], 'ni cambiarle el monto');
});

test('reconoce el pago por lo que falta, sin tomar una compra que ya lo bajó', () => {
  const estado = hacer({ movimientos: [gasto(40), gasto(20, { id: 'pago', apartadoId: undefined }), gasto(20, { id: 'compra', apartadoId: 'paseo' })] });
  const preguntar = (hoy) => fijosPendientes(fijosAlDia(estado, hoy), estado.movimientos, hoy);
  assert.deepEqual(preguntar('2026-12-30'), [], 'lo poco que falta se parece a cualquier compra: no pregunta antes de tiempo');
  const [{ fijo, posible }] = preguntar('2026-12-31');
  assert.equal(posible.id, 'pago');
  assert.equal(conSuPrecio(fijo, posible).monto, mil(60));
  assert.equal(conSuPrecio(fijo, { monto: mil(25) }).monto, mil(65), 'si subió, guarda el precio completo');
  assert.equal(conSuPrecio(alquiler, { monto: mil(70) }).monto, mil(70));
  const cubierto = hacer({ movimientos: [gasto(60), gasto(60, { id: 'parte', apartadoId: undefined, partes: [{ tipo: 'gasto', monto: mil(60), categoriaId: 'casa', apartadoId: DEL_31 }] })] });
  assert.deepEqual(fijosPendientes(cubierto.fijos, cubierto.movimientos, HOY), []);
  assert.deepEqual(fijosPendientes(fijosAlDia(hacer({ movimientos: [gasto(60)] }), '2026-12-31'), [gasto(60)], '2026-12-31'), [], 'cubierto, ya no pregunta');
});

test('el cobro que se anota solo tampoco toma una compra que ya dice de qué sale', () => {
  const club = { ...alquiler, automatico: true };
  const cobro = (id, extra) => gasto(60, { id, comercio: 'CLUB', apartadoId: undefined, ...extra });
  const anterior = cobro('antes', { fecha: '2026-12-15T10:00', fijoId: 'alq' });
  const ver = (hoy, ...nuevos) => automaticos(hacer({ fijos: [club], movimientos: [anterior, ...nuevos] }), hoy).cambios;
  assert.equal(ver('2026-12-31', cobro('hoy', { fecha: '2026-12-31T10:00' })).movimientos[0].id, 'hoy');
  assert.deepEqual(ver('2026-12-31', cobro('hoy', { fecha: '2026-12-31T10:00', apartadoId: 'paseo' })).movimientos, []);
  const conRebaja = ver('2026-12-31', gasto(40), cobro('hoy', { monto: mil(20), fecha: '2026-12-31T10:00' }));
  assert.deepEqual([conRebaja.movimientos[0].id, conRebaja.fijos], ['hoy', [{ ...club, proximo: '2027-01-15' }]]);
});

test('un cobro por lo que falta es ese pago, no uno nuevo por agregar', () => {
  const cobro = gasto(20, { apartadoId: undefined, origen: 'bac', comercio: 'EJEMPLO', automatico: true, fecha: '2026-12-15T10:00' });
  const pago = { ...alquiler, proximo: '2026-12-15', quincenal: undefined, dia: 15 };
  const yaLleva = gasto(40, { apartadoId: 'fijo-alq-2026-12-15', fecha: '2026-12-10T10:00' });
  assert.equal(fijoSugerido(hacer({ fijos: [pago], movimientos: [cobro] }), HOY)?.m.id, 'g20');
  assert.equal(fijoSugerido(hacer({ fijos: [pago], movimientos: [cobro, yaLleva] }), HOY), undefined);
});

test('si te lo saltas, solo se aparta lo que faltaba', () => {
  const [fijo] = fijosAlDia(hacer({ movimientos: [gasto(40)] }), HOY);
  const { fijo: siguiente, apartado } = saltar(fijo);
  assert.equal(apartado.monto, mil(20));
  assert.deepEqual(siguiente, { ...alquiler, proximo: '2027-01-15' });
});

test('no te recuerda un pago que ya cubriste', () => {
  const aviso = (...movimientos) => avisoDe(hacer({ config: { feriados: [] }, apartados: [], movimientos }), '2026-12-31')?.titulo;
  assert.equal(aviso(gasto(40)), 'Alquiler vence hoy');
  assert.notEqual(aviso(gasto(60)), 'Alquiler vence hoy');
});

test('en Categorías cuenta como parte del pago fijo, y no gasta otro tope', () => {
  const ver = (movimientos, hoy = HOY, extra) => {
    const estado = hacer({ fijos: [{ ...alquiler, proximo: '2026-12-29', quincenal: undefined, dia: 29 }], apartados: [], movimientos, ...extra });
    const { categorias, tope, sinTope } = gastosEsperados(estado, quincenaDe(estado, hoy), hoy);
    return { ...Object.fromEntries(categorias.map((suya) => [suya.id, [suya.tope, suya.gastado, suya.porPagar, suya.queda].map((monto) => monto && monto / 100000)])), tope: tope / 100000, sinTope };
  };
  const suyo = (miles, extra) => gasto(miles, { apartadoId: 'fijo-alq-2026-12-29', ...extra });
  assert.deepEqual(ver([]), { casa: [60, 0, 60, undefined], comida: [50, 0, undefined, 50], transporte: [20, 0, undefined, 20], tope: 130, sinTope: 0 });
  assert.deepEqual(ver([suyo(40)]), { casa: [60, 40, 20, undefined], comida: [50, 0, undefined, 50], transporte: [20, 0, undefined, 20], tope: 130, sinTope: 0 });
  const gasolina = ver([suyo(10, { categoriaId: 'transporte', subtipoId: 'gasolina' })]);
  assert.deepEqual([gasolina.casa, gasolina.transporte, gasolina.tope], [[50, 0, 50, undefined], [30, 10, 0, 20], 130], 'su gasolina no gasta la tuya');
  assert.deepEqual(ver([suyo(10, { categoriaId: 'comida' })]).comida, [60, 10, 0, 50]);
  const seguro = { id: 'seg', nombre: 'Seguro', monto: mil(15), moneda: 'CRC', dia: 28, cadaMeses: 1, proximo: '2026-12-28', categoriaId: 'transporte', subtipoId: 'gasolina' };
  const juntos = ver([suyo(10, { categoriaId: 'transporte', subtipoId: 'gasolina' })], HOY, { fijos: [{ ...alquiler, proximo: '2026-12-29', quincenal: undefined, dia: 29 }, seguro] });
  assert.deepEqual(juntos.transporte, [30, 10, 15, 5], 'lo ajeno se suma, su propio pago va dentro del tope');
  const unaVez = { categorias: CATEGORIAS.map((suya) => (suya.id === 'comida' ? { ...suya, presupuesto: { monto: mil(50), alMes: 15 } } : suya)) };
  assert.deepEqual(ver([suyo(10, { categoriaId: 'comida' })], HOY, unaVez).comida, [60, 10, 0, 50], 'también con un tope de una vez al mes');
  const dentro = { categorias: CATEGORIAS.map((suya) => (suya.id === 'casa' ? { ...suya, presupuesto: { monto: mil(70), alMes: 15 } } : suya)) };
  assert.deepEqual(ver([suyo(40)], HOY, dentro).casa, [70, 40, 20, 10], 'si el tope ya incluye el pago, no se suma dos veces');
  assert.deepEqual(ver([suyo(10, { categoriaId: 'casa' }), gasto(5, { apartadoId: undefined })], HOY, { fijos: [] }).sinTope, mil(15), 'sin ese pago fijo es un gasto normal');
});

test('pagar algo por su cuenta no dispara el aviso de tope', () => {
  const cruza = (movimientos, categorias = CATEGORIAS) => {
    const estado = hacer({ movimientos, categorias });
    return umbrales(estado, quincenaDe(estado), HOY).filter(({ resta }) => resta <= 0).map(({ categoriaId }) => categoriaId);
  };
  const gasolina = { categoriaId: 'transporte', subtipoId: 'gasolina' };
  assert.deepEqual(cruza([gasto(20, { ...gasolina, apartadoId: undefined })]), ['transporte', 'transporte']);
  assert.deepEqual(cruza([gasto(20, gasolina)]), []);
  const unaVez = CATEGORIAS.map((suya) => (['casa', 'transporte'].includes(suya.id) ? { ...suya, subtipos: [], presupuesto: { monto: mil(20), alMes: 15 } } : suya));
  assert.deepEqual(cruza([gasto(30)], unaVez), ['casa'], 'el tope que ya incluye ese pago sí lo cuenta');
  assert.deepEqual(cruza([gasto(30, gasolina)], unaVez), []);
});

test('las opciones son tus fechas y tus pagos pendientes, con lo que queda de cada uno', () => {
  const extra = {
    fijos: [alquiler, { ...alquiler, id: 'musica', nombre: 'Música', automatico: true }, { ...alquiler, id: 'viaje', nombre: 'Viaje', destinoId: 'ahorro' }, { ...alquiler, id: 'agua', nombre: 'Agua', proximo: '2026-12-20', moneda: 'USD', monto: 1000 }],
    apartados: [paseo, { ...paseo, id: 'pasada', nombre: 'Pasada', fecha: '2026-12-12' }], movimientos: [gasto(40), gasto(25, { apartadoId: 'paseo' })],
  };
  const ver = (opciones) => fuentesDe(hacer(extra), HOY, opciones).map(({ id, monto, moneda }) => [id, monto, moneda]);
  const fijas = [['fijo-agua-2026-12-20', 1000, 'USD'], [DEL_31, mil(20), 'CRC']];
  assert.deepEqual(ver(), [['paseo', mil(5), 'CRC'], ...fijas]);
  assert.deepEqual(ver({ desde: '2026-12-09' }).slice(0, 2), [['pasada', mil(30), 'CRC'], ['paseo', mil(5), 'CRC']]);
  assert.deepEqual(ver({ suya: 'pasada' })[0][0], 'pasada');
  assert.deepEqual(ver({ suya: 'fijo-musica-2026-12-31' }).map(([id]) => id), ['paseo', 'fijo-agua-2026-12-20', DEL_31, 'fijo-musica-2026-12-31'], 'la que ya tenía no se pierde');
});

test('una compra vieja conserva el pago que bajó, y ofrece el que viene', () => {
  const pagado = hacer({ fijos: [{ ...alquiler, proximo: '2027-01-15' }] });
  const ids = (estado, suya) => fuentesDe(estado, HOY, { suya }).filter(({ id }) => id.startsWith('fijo')).map(({ id, fecha }) => [id, fecha]);
  assert.deepEqual(ids(pagado, DEL_31), [[DEL_31, '2026-12-31'], ['fijo-alq-2027-01-15', '2027-01-15']]);
  assert.deepEqual(ids(hacer({ fijos: [{ ...alquiler, proximo: '2026-12-30' }] }), DEL_31), [[DEL_31, '2026-12-30']], 'si solo cambió la fecha es el mismo');
  assert.equal(deDonde(pagado, DEL_31).nombre, 'Alquiler');
  assert.equal(deDonde(pagado, 'paseo').nombre, 'Paseo');
  assert.equal(deDonde(pagado, undefined), undefined);
  assert.equal(deDonde(pagado, 'fijo-borrado-2026-12-31'), undefined);
});

test('al elegir la categoría a mano propone su pago fijo, solo si no hay duda', () => {
  const ver = (fijos, elegida) => {
    const estado = hacer({ fijos });
    return fuenteDeCategoria(estado, fuentesDe(estado, HOY), elegida);
  };
  assert.equal(ver([alquiler], { categoriaId: 'casa' }), DEL_31);
  assert.equal(ver([alquiler], { categoriaId: 'casa', subtipoId: 'renta' }), DEL_31, 'si el pago no tiene tipo, sirve cualquiera');
  assert.equal(ver([alquiler], { categoriaId: 'comida' }), '');
  assert.equal(ver([alquiler], {}), '');
  assert.equal(ver([{ ...alquiler, categoriaId: undefined }], {}), '');
  assert.equal(ver([alquiler, { ...alquiler, id: 'agua' }], { categoriaId: 'casa' }), '');
  const conTipo = { ...alquiler, subtipoId: 'renta' };
  assert.deepEqual([ver([conTipo], { categoriaId: 'casa' }), ver([conTipo], { categoriaId: 'casa', subtipoId: 'renta' })], ['', DEL_31]);
});

test('dividir pasa de qué sale a cada parte, y volver a repartir la compra', () => {
  const estado = hacer({ cuentas: [{ ...bac, saldoInicial: mil(50) }, visa] });
  const [normal] = movimientoDesde(estado, { ...gasto(80), id: undefined, cuentaId: 'visa', apartadoId: '' }, HOY).movimientos;
  assert.ok(normal.asignacion[0].fecha > HOY, 'no cabía en el disponible');
  const guardado = { ...estado, movimientos: [{ ...normal, apartadoId: 'paseo' }] };
  const partes = [{ tipo: 'gasto', monto: mil(50), categoriaId: 'casa', apartadoId: DEL_31 }, { tipo: 'gasto', monto: mil(30), categoriaId: 'comida' }];
  const [m] = dividir(guardado, guardado.movimientos[0], partes, HOY).movimientos;
  assert.deepEqual([m.partes, 'apartadoId' in m], [partes, false]);
  const conPartes = (apartadoId) => [{ ...partes[0], monto: mil(40), apartadoId }, { ...partes[1], monto: mil(40), apartadoId: 'paseo' }];
  const [sinMarcar] = dividir({ ...estado, movimientos: [normal] }, normal, conPartes(undefined).map(({ apartadoId, ...parte }) => parte), HOY).movimientos;
  assert.deepEqual(sinMarcar.asignacion, normal.asignacion, 'dividir sin marcar no la reparte de nuevo');
  const holgado = { ...estado, cuentas: [{ ...bac, saldoInicial: mil(85) }, visa], movimientos: [sinMarcar] };
  assert.deepEqual(dividir(holgado, sinMarcar, conPartes(DEL_31), HOY).movimientos[0].asignacion, [{ fecha: HOY, monto: mil(80) }]);
});

test('una compra en dólares que el banco cobra en colones también se puede marcar', () => {
  const datos = { tipo: 'gasto', fecha: `${HOY}T10:00`, monto: 2000, moneda: 'USD', montoCuenta: mil(9), cuentaId: 'visa', categoriaId: 'casa' };
  for (const [apartadoId, queda] of [['paseo', 21], [DEL_31, 51]]) {
    const estado = hacer({ movimientos: movimientoDesde(hacer(), { ...datos, apartadoId }, HOY).movimientos });
    assert.equal(estado.movimientos[0].montoCuenta, mil(9));
    assert.equal(fuentesDe(estado, HOY).find(({ id }) => id === apartadoId).monto, mil(queda));
  }
});

test('por revisar lo pasa solo a esa compra, no a las iguales ni a la regla', () => {
  const correo = (id) => gasto(5, { id, apartadoId: undefined, categoriaId: undefined, comercio: 'FERRETERIA SOL', origen: 'bac', estado: 'por_revisar', fecha: `2026-12-1${id}T10:00` });
  const estado = hacer({ movimientos: [correo('3'), correo('5')] });
  const { movimientos, config } = clasificar(estado, estado.movimientos[1], { categoriaId: 'casa', apartadoId: DEL_31, siempre: true }, HOY);
  assert.deepEqual(movimientos.map(({ id, apartadoId }) => [id, apartadoId]), [['5', DEL_31], ['3', undefined]]);
  assert.equal(JSON.stringify(config).includes('fijo-'), false);
  assert.equal('apartadoId' in clasificar(estado, estado.movimientos[1], { tipo: 'de_paso_salida', apartadoId: DEL_31 }, HOY).movimientos[0], false);
});

test('¿Me conviene? sabe que sale de un pago fijo, igual que si ya la hubieras hecho', () => {
  const estado = hacer({ cuentas: [bac], apartados: [] });
  for (const miles of [40, 60, 80, 130]) {
    const compra = { monto: mil(miles), moneda: 'CRC', apartadoId: DEL_31, categoriaId: 'comida' };
    const { ahora } = conviene(estado, HOY, compra);
    const luego = tramosDe({ ...estado, movimientos: [gasto(miles)] }, HOY).tramos;
    assert.deepEqual(ahora.camino.map(({ queda }) => queda), luego.map(({ queda }) => queda), `${miles} mil`);
    assert.deepEqual([ahora.tope, ahora.extra], [mil(60), mil(Math.max(0, miles - 60))]);
  }
  const enDolares = hacer({ cuentas: [bac], apartados: [], fijos: [{ ...alquiler, moneda: 'USD', monto: 12000 }] });
  assert.equal(conviene(enDolares, HOY, { monto: mil(40), moneda: 'CRC', apartadoId: DEL_31 }).ahora.tope, mil(60), 'un pago en dólares se compara en colones');
  const vencido = hacer({ cuentas: [bac], apartados: [], fijos: [{ ...alquiler, proximo: '2026-12-14', quincenal: undefined, dia: 14 }] });
  assert.equal(conviene(vencido, HOY, { monto: mil(40), moneda: 'CRC', apartadoId: 'fijo-alq-2026-12-14' }).ahora.compra, 0, 'aunque esté vencido');
});

test('tu IA ve de qué salió cada compra y cuánto falta del pago', () => {
  const estado = hacer({ movimientos: [dividido()] });
  const filas = aCSV(estado).split('\n').slice(1).map((fila) => fila.split(',').at(-2));
  assert.deepEqual(filas, ['Alquiler', 'Paseo']);
  const texto = resumenTexto(estado, HOY);
  assert.match(texto, /Alquiler: ₡20\.000,00 el 2026-12-31, cada quincena, va en Casa, ya llevo ₡40\.000,00 de ₡60\.000,00/);
  assert.match(texto, /2026-12-31: pago fijo Alquiler ₡20\.000,00/);
});
