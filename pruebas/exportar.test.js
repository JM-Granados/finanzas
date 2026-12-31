import test from 'node:test';
import assert from 'node:assert/strict';
import { cargar, guardarLocal, sincronizar, TABLAS } from '../docs/js/datos.js';
import { aCopia, aCSV, cambiosDeCopia, deCopia, paraVaciar, resumenTexto } from '../docs/js/exportar.js';
import { resumen } from '../docs/js/motor.js';
import { almacenFalso } from './almacen-falso.js';
import { compra } from './correos-falsos.js';
import { CLAVE, gmailFalso, servidor } from './servidor-falso.js';

const HOY = '2026-12-24';
const SELLO = '2026-12-20T10:00:00.000Z';
const mov = (extra) => ({
  id: 'sinpe-2026122455501234', actualizado: SELLO, fecha: '2026-12-22T14:10', tipo: 'gasto', monto: 1234567, moneda: 'CRC', cuentaId: 'bac',
  ultimos4: '3333', origen: 'bac', estado: 'ok', categoriaId: 'comida', subtipoId: 'antojos', ...extra,
});
const estado = (extra) => ({
  cuentas: [
    { id: 'bac', actualizado: SELLO, nombre: 'BAC 3333', clase: 'debito', moneda: 'CRC', ultimos4: ['3333', '1111'], saldoInicial: 30000000, fechaInicial: '2026-12-01T08:00' },
    { id: 'usd', actualizado: SELLO, nombre: 'BAC $', clase: 'debito', moneda: 'USD', saldoInicial: 10000, fechaInicial: '2026-12-01T08:00' },
    { id: 'visa', actualizado: SELLO, nombre: 'Visa', clase: 'credito', ultimos4: ['2222'], diaCorte: 28, diaPago: 11, deudaInicial: [{ monto: 4500000, moneda: 'CRC', corte: '2026-12-28' }], fechaInicial: '2026-12-01T08:00' },
  ],
  movimientos: [mov()], planes: [], deudas: [{ id: 'ana', actualizado: SELLO, clase: 'preste', persona: 'Ana', moneda: 'CRC', saldo: 5000000 }],
  fijos: [{ id: 'f', actualizado: SELLO, nombre: 'Internet', monto: 2500000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05' }],
  apartados: [], categorias: [], correos: [], dolar: [], config: { id: 'config', actualizado: SELLO, feriados: [], tasaRef: 500 }, ...extra,
});
const filasDe = (...movimientos) => aCSV(estado({ movimientos })).split('\n');

test('el CSV trae cada movimiento con nombres, no con códigos', () => {
  assert.deepEqual(filasDe(mov({ comercio: 'SODA EJEMPLO', descripcion: 'Almuerzo' })), [
    'fecha,movimiento,efecto,monto,moneda,monto_cuenta,cuenta,destino,monto_destino,moneda_destino,categoria,tipo,comercio,descripcion,persona,para,estado',
    '2026-12-22 14:10,Gasto,sale,12345.67,CRC,,BAC ····,,,,Comida,Antojos,SODA EJEMPLO,Almuerzo,,,listo',
  ]);
  const [, flex] = filasDe(mov({ tipo: 'traslado', monto: 1500, moneda: 'USD', cuentaId: 'usd', destinoId: 'bac', montoDestino: 660375, monedaDestino: 'CRC', categoriaId: undefined }));
  assert.equal(flex, '2026-12-22 14:10,Traspaso,sale,15.00,USD,,BAC $,BAC ····,6603.75,CRC,,,,,,,listo');
  const [, perdido] = filasDe(mov({ cuentaId: undefined, deudaId: 'ana', descripcion: 'Préstamo perdido', monto: 5, estado: 'por_revisar' }));
  assert.equal(perdido, '2026-12-22 14:10,Gasto,sin cuenta,0.05,CRC,,,,,,Comida,Antojos,,Préstamo perdido,Ana,,por revisar');
});

test('el CSV va del más viejo al más nuevo y sin los ignorados', () => {
  const filas = filasDe(mov({ fecha: '2026-12-23T08:00' }), mov({ fecha: '2026-12-21T08:00' }), mov({ estado: 'ignorado' }));
  assert.deepEqual(filas.slice(1).map((fila) => fila.slice(0, 10)), ['2026-12-21', '2026-12-23']);
});

test('un texto con comas, comillas, saltos o que parece fórmula queda como texto', () => {
  const descripcion = (texto) => filasDe(mov({ descripcion: texto })).slice(1).join('\n').split('Antojos,,')[1].replace(/,,,listo$/, '');
  assert.equal(descripcion('pan, queso'), '"pan, queso"');
  assert.equal(descripcion('dijo "hola"'), '"dijo ""hola"""');
  assert.equal(descripcion('uno\ndos'), '"uno\ndos"');
  for (const peligro of ['=1+1', '+suma', '-resta', '@algo', '\tx']) assert.equal(descripcion(peligro), `'${peligro}`);
  assert.equal(descripcion('=A(1,2)'), '"\'=A(1,2)"');
});

test('lo que se comparte no lleva cuentas, tarjetas, teléfonos ni referencias', () => {
  const secretos = ['3333', '1111', '2222', '88887777', '8888-7777', '8888 7777', '2026122455501234', '05015202001234567890'];
  const datos = estado({
    movimientos: secretos.flatMap((secreto, i) => [
      mov({ id: `sinpe-${secreto}-${i}`, descripcion: `Pago a ${secreto}`, comercio: `TIENDA${secreto}`, concepto: secreto }),
    ]),
    deudas: [{ id: 'ana', clase: 'preste', persona: 'Ana 8888-7777', moneda: 'CRC', saldo: 5000000 }],
    fijos: [{ id: 'f', nombre: 'Internet 88887777', monto: 2500000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05' }],
    apartados: [{ id: 'a', nombre: 'Internet 88887777', monto: 100, moneda: 'CRC', estado: 'activo' }],
    planes: [{ id: 'p', cuentaId: 'visa', comercio: 'TV 2222', total: 6000000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }],
    categorias: [{ id: 'comida', nombre: 'Comida 88887777', subtipos: [{ id: 'antojos', nombre: 'Antojos 1111' }] }],
  });
  for (const [nombre, texto] of [['csv', aCSV(datos)], ['resumen', resumenTexto(datos, HOY)]]) {
    for (const secreto of secretos) assert.ok(!texto.includes(secreto), `${nombre} trae ${secreto}`);
  }
  assert.ok(aCSV(datos).includes('Pago a ····'));
});

test('el resumen trae los mismos números que Inicio y Deudas', () => {
  const texto = resumenTexto(estado(), HOY);
  for (const parte of [
    '24 de diciembre de 2026', 'Dólar: ₡500,00', 'En el banco: ₡337.654,33', 'Comprometido: ₡45.000,00', 'Si pago hoy todo lo comprometido me queda: ₡292.654,33', 'Puedo gastar: ₡242.654,33',
    'BAC $: $100,00 (₡50.000,00)', '₡45.000,00 vence el 2027-01-11', 'Me deben: ₡50.000,00', 'Ana me debe ₡50.000,00', 'Internet: ₡25.000,00 el 2027-01-05, cada mes', 'fecha,movimiento,',
  ]) assert.ok(texto.includes(parte), `falta "${parte}" en\n${texto}`);
});

test('si pagar todo hoy no alcanza pero la quincena llega antes, no dice que me falta', () => {
  const con = (quincena) => resumenTexto(estado({
    movimientos: [], deudas: [], fijos: [], cuentas: estado().cuentas.filter(({ id }) => id !== 'usd').map((cuenta) => (cuenta.id === 'bac' ? { ...cuenta, saldoInicial: 2000000 } : cuenta)),
    config: { ...estado().config, ...(quincena && { quincena: { monto: 40000000, moneda: 'CRC', cuentaId: 'bac' } }) },
  }), HOY);
  assert.match(con(true), /me queda: -₡25\.000,00\n.*Puedo gastar: ₡20\.000,00/);
  assert.doesNotMatch(con(true), /Me faltan/);
  assert.match(con(false), /me queda: -₡25\.000,00\n.*Me faltan para pagar a tiempo: ₡25\.000,00/);
});

test('una compra a cuotas sale en el resumen con lo que falta, y ya pagada no sale', () => {
  const con = (monto) => resumenTexto(estado({
    planes: [{ id: 'p', cuentaId: 'visa', comercio: 'Televisor', total: 6000000, moneda: 'CRC', plazo: 6, primerCorte: '2026-12-28', cuotasPagadas: 0 }],
    movimientos: [mov({ id: 'abono', tipo: 'traslado', cuentaId: 'bac', destinoId: 'visa', planId: 'p', categoriaId: undefined, monto })],
  }), HOY);
  assert.match(con(1000000), /Tasa cero de Televisor: debo ₡50\.000,00, cuota de ₡10\.000,00, faltan 5 de 6 cuotas, sin intereses, termino en mayo de 2027/);
  assert.doesNotMatch(con(6000000), /Tasa cero de Televisor/);
});

const paraIA = () => estado({
  cuentas: [
    { ...estado().cuentas[0], nombre: 'BAC', saldoInicial: 60000000 },
    { ...estado().cuentas[2], diaCorte: 27, limite: { monto: 100000, moneda: 'USD' }, deudaInicial: [] },
    { id: 'viaje', nombre: 'Viaje', clase: 'ahorro', moneda: 'USD', saldoInicial: 15000, fechaInicial: '2026-12-01T08:00', meta: { monto: 25000, fecha: '2027-12-01' } },
  ],
  dolar: [{ id: '2026-12-23', compra: 440, venta: 455 }],
  config: { id: 'config', feriados: [], tasaRef: 500, quincena: { monto: 40000000, moneda: 'CRC', cuentaId: 'bac' } },
  categorias: [
    { id: 'comida', nombre: 'Comida', presupuesto: { monto: 6000000 }, subtipos: [{ id: 'super', nombre: 'Supermercado' }, { id: 'soda', nombre: 'Soda' }] },
    { id: 'casa', nombre: 'Casa', subtipos: [{ id: 'internet', nombre: 'Internet' }] },
    { id: 'transporte', nombre: 'Transporte', subtipos: [{ id: 'bus', nombre: 'Bus', presupuesto: { monto: 50000, dias: [2, 4] } }] },
    { id: 'ingresos', nombre: 'Ingresos', subtipos: [{ id: 'quincena', nombre: 'Salario' }, { id: 'extra', nombre: 'Clases', presupuesto: { monto: 2000000, alMes: 15 } }] },
  ],
  planes: [
    { id: 'tele', cuentaId: 'visa', comercio: 'Televisor', total: 12000000, moneda: 'CRC', plazo: 12, primerCorte: '2026-12-27', cuotasPagadas: 0 },
    { id: 'viaje', cuentaId: 'visa', comercio: 'Vuelo', total: 60000, moneda: 'USD', plazo: 6, primerCorte: '2026-12-27', cuotasPagadas: 0 },
  ],
  deudas: [
    { id: 'banco', clase: 'banco', persona: 'Banco', moneda: 'CRC', saldo: 12000000, cuota: 2000000, diaPago: 5, proximo: '2027-01-05', tasaAnual: 12, fecha: '2026-12-01T08:00' },
    { id: 'leo', clase: 'me_prestaron', persona: 'Leo', moneda: 'CRC', saldo: 3000000, fecha: '2026-12-01T08:00' },
  ],
  fijos: [
    { id: 'net', nombre: 'Internet', monto: 2500000, moneda: 'CRC', dia: 5, cadaMeses: 1, proximo: '2027-01-05', categoriaId: 'casa', subtipoId: 'internet', automatico: true },
    { id: 'seguro', nombre: 'Seguro', monto: 1000, moneda: 'USD', enColones: true, dia: 29, cadaMeses: 1, proximo: '2026-12-29' },
    { id: 'aporte', nombre: 'Viaje', monto: 5000, moneda: 'USD', dia: 15, cadaMeses: 1, proximo: '2027-01-15', cuentaId: 'bac', destinoId: 'viaje' },
  ],
  movimientos: [
    mov({ id: 'q', tipo: 'ingreso', monto: 40000000, fecha: '2026-12-15T06:00', categoriaId: 'ingresos', subtipoId: 'quincena', quincena: '2026-12-15' }),
    mov({ id: 'v', monto: 700000, fecha: '2026-12-03T10:00', subtipoId: 'super' }),
    mov({ id: 's', monto: 3000000, fecha: '2026-12-20T10:00', subtipoId: 'super', cuentaId: 'visa' }),
  ],
});

test('la IA sabe cuánto me entra, cuándo termino cada deuda y en qué gasto', () => {
  const texto = resumenTexto(paraIA(), HOY);
  for (const parte of [
    'Salario: ₡400.000,00 cada quincena',
    'Clases: ₡20.000,00 una vez al mes, en la quincena del 15',
    'Del 2026-12-15 al 2026-12-30: entró ₡400.000,00, salió ₡30.000,00',
    'Dólar del BAC el 2026-12-23: compra ₡440,00, venta ₡455,00',
    'Comida: tope ₡60.000,00, gastado ₡30.000,00, quedan ₡30.000,00',
    '  - Sin tope ni gasto: Soda\n',
    'Bus: tope ₡2.500,00 (5 días de ₡500,00), gastado ₡0,00',
    'Visa: corta el 27, se paga el 11, límite $1.000,00',
    'Tasa cero de Televisor: debo ₡120.000,00, cuota de ₡10.000,00, faltan 12 de 12 cuotas, sin intereses, termino en diciembre de 2027',
    'Tasa cero de Vuelo: debo ₡264.000,00 ($600,00), cuota de ₡44.000,00 ($100,00), faltan 6 de 6 cuotas, sin intereses, termino en junio de 2027',
    'Le debo a Leo ₡30.000,00, sin cuota fija: no tiene fecha para terminar',
    'Internet: ₡25.000,00 el 2027-01-05, cada mes, va en Casa, Internet, se cobra solo',
    'Seguro: ₡4.550,00 ($10,00) el 2026-12-29, cada mes, sin categoría',
    'Viaje: $150,00 (₡75.000,00) de una meta de $250,00 (₡125.000,00) para el 2027-12-01, le paso $50,00 (₡25.000,00) cada mes, llego a la meta en febrero de 2027',
    '2027-01-11: pago de Visa',
  ]) assert.ok(texto.includes(parte), `falta "${parte}" en\n${texto}`);
  assert.match(texto, /Le debo a Banco ₡120\.000,00, cuota de ₡20\.000,00 cada mes, la próxima el 2027-01-05, al 12 % anual, faltan 7 cuotas, termino en julio de 2027, con ₡[\d.,]+ de intereses/);
  assert.match(texto, /Diciembre 2026 \(del [^)]+\): ₡37\.000,00\n {2}- Comida: ₡37\.000,00 \(Supermercado ₡37\.000,00\)/);
});

test('el comprometido de la IA dice de qué está hecho y suma lo mismo', () => {
  const datos = paraIA();
  const [, dentro] = /Comprometido: (₡[^\n]+\n(?: {2}- [^\n]+\n)+)/.exec(resumenTexto(datos, HOY));
  const [suma, ...partes] = dentro.trim().split('\n').map((linea) => Number(/₡([\d.]+,\d\d)/.exec(linea)[1].replaceAll('.', '').replace(',', '')));
  assert.equal(partes.reduce((total, parte) => total + parte, 0), suma);
  assert.equal(suma, resumen(datos, HOY).comprometido);
});

test('un préstamo cuya cuota no alcanza lo dice, en vez de inventar una fecha', () => {
  const [banco] = paraIA().deudas;
  const texto = resumenTexto(estado({ deudas: [{ ...banco, cuota: 100000 }] }), HOY);
  assert.match(texto, /Le debo a Banco ₡120\.000,00, cuota de ₡1\.000,00 cada mes, la próxima el 2027-01-05, al 12 % anual, con esa cuota no termino de pagarlo/);
});

test('una cuenta cerrada no sale en el resumen', () => {
  const con = (extra) => estado({ cuentas: [...estado().cuentas, { id: 'vieja', nombre: 'Coope', fechaInicial: '2026-12-01T08:00', ...extra }] });
  for (const cuenta of [{ clase: 'debito', moneda: 'CRC', saldoInicial: 0 }, { clase: 'credito', diaCorte: 28, diaPago: 11, limite: { monto: 100000, moneda: 'CRC' } }]) {
    assert.match(resumenTexto(con(cuenta), HOY), /Coope/);
    assert.doesNotMatch(resumenTexto(con({ ...cuenta, terminado: HOY }), HOY), /Coope/);
  }
});

test('una copia devuelve exactamente lo mismo', () => {
  const original = estado();
  const { fecha, tablas } = deCopia(aCopia(original, HOY));
  assert.equal(fecha, HOY);
  assert.deepEqual(tablas, { ...original, config: [original.config] });
});

test('una copia dañada, ajena o de una versión más nueva se rechaza', () => {
  const copia = aCopia(estado(), HOY);
  assert.throws(() => deCopia(copia.slice(0, -40)), /dañado/);
  assert.throws(() => deCopia(copia.replace('1234567', '1234568')), /dañado/);
  for (const ajeno of ['', 'hola', '[]', 'null', '{"a":1}']) assert.throws(() => deCopia(ajeno), /no es una copia/, ajeno);
  assert.throws(() => deCopia(copia.replace('"version":1', '"version":2')), /más nueva/);
});

test('cargar una copia solo toca lo que falta o es distinto, y nunca borra', () => {
  const copia = deCopia(aCopia(estado(), HOY));
  assert.deepEqual(cambiosDeCopia(estado(), copia), { cambios: {}, faltan: 0, distintos: 0 });
  const [m] = estado().movimientos;
  const reordenado = Object.fromEntries(Object.entries({ ...m, actualizado: '2026-12-25T00:00:00.000Z' }).reverse());
  assert.equal(cambiosDeCopia(estado({ movimientos: [reordenado] }), copia).distintos, 0);
  const ahora = estado({ movimientos: [{ ...m, monto: 1 }, mov({ id: 'nuevo' })], deudas: [] });
  const { cambios, faltan, distintos } = cambiosDeCopia(ahora, copia);
  assert.deepEqual([faltan, distintos], [1, 1]);
  assert.deepEqual(cambios, { movimientos: [m], deudas: estado().deudas });
});

test('lo que recuperas de una copia no vuelve a desaparecer al sincronizar', async () => {
  const s = servidor();
  const almacen = almacenFalso();
  const sincronizarYa = async () => assert.equal((await sincronizar({
    almacen,
    enviar: async (datos) => {
      const respuesta = s.pedir(datos);
      if (!respuesta.ok) throw new Error(`${respuesta.error} ${respuesta.detalle}`);
      return respuesta;
    },
  })).error, undefined);
  await guardarLocal({ ...estado(), config: [estado().config] }, almacen);
  await sincronizarYa();
  const copia = aCopia(await cargar(almacen), HOY);
  const { movimientos: [m], deudas: [deuda] } = await cargar(almacen);
  await guardarLocal({ movimientos: [{ ...m, borrado: true }], deudas: [{ ...deuda, borrado: true }] }, almacen);
  await sincronizarYa();
  assert.deepEqual((await cargar(almacen)).movimientos, []);
  const { cambios, faltan } = cambiosDeCopia(await cargar(almacen), deCopia(copia));
  assert.equal(faltan, 2);
  await guardarLocal(cambios, almacen);
  await sincronizarYa();
  const final = await cargar(almacen);
  assert.deepEqual([final.movimientos.map(({ monto }) => monto), final.deudas.map(({ persona }) => persona)], [[1234567], ['Ana']]);
});

test('una copia hecha antes de configurar no borra tu configuración', () => {
  const copia = deCopia(aCopia(estado({ config: {} }), HOY));
  assert.deepEqual(cambiosDeCopia(estado(), copia).cambios, {});
});

test('la copia que entrega el servidor se carga igual que la de la app', async () => {
  const s = servidor();
  const almacen = almacenFalso();
  await guardarLocal({ ...estado({ movimientos: [mov({ descripcion: '' }), mov({ id: 'm2', borrado: true, comercio: '=1+1' })] }), config: [estado().config] }, almacen);
  await sincronizar({ almacen, enviar: async (datos) => s.pedir(datos) });
  const respuesta = s.contexto.doPost({ postData: { contents: JSON.stringify({ clave: CLAVE, accion: 'copia' }) } });
  assert.equal(respuesta.tipo, 'text');
  assert.ok(respuesta.texto.indexOf('"huella"') > respuesta.texto.indexOf('"tablas"'), 'la huella va al final');
  const copia = deCopia(respuesta.texto);
  assert.match(copia.fecha, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(copia.tablas.movimientos.length, 1);
  assert.deepEqual(cambiosDeCopia(await cargar(almacen), copia).cambios, {});
  assert.equal(cambiosDeCopia(await cargar(almacenFalso()), copia).faltan, 7);
});

test('la copia del servidor pide la clave', () => {
  const s = servidor();
  s.pedir({ cambios: { movimientos: [mov()] } });
  const { texto } = s.contexto.doPost({ postData: { contents: JSON.stringify({ clave: 'otra', accion: 'copia' }) } });
  assert.deepEqual(JSON.parse(texto), { ok: false, error: 'clave' });
});

test('empezar de cero borra todo, los correos viejos no regresan y la copia lo recupera', async () => {
  const correos = [];
  const s = servidor(gmailFalso(correos));
  const almacen = almacenFalso();
  const sincronizarYa = async () => assert.equal((await sincronizar({ almacen, enviar: async (datos) => s.pedir(datos) })).error, undefined);
  const hoy = new Date().toISOString().slice(0, 10);
  const cuenta = { nombre: 'Visa', clase: 'credito', ultimos4: ['1111'], diaCorte: 28, diaPago: 11, fechaInicial: '2026-01-01T00:00' };
  const llega = (id) => {
    correos.push(compra({ comercio: 'SODA EJEMPLO', autorizacion: id }, { id, fecha: new Date().toISOString() }));
    s.contexto.revisarCorreo();
  };
  await guardarLocal({
    cuentas: [cuenta], categorias: [{ id: 'mia', nombre: 'Mía', subtipos: [], presupuesto: { monto: 100 } }],
    config: [{ id: 'config', tasaRef: 500, reglasCategoria: { 'Soda Ejemplo': { categoriaId: 'mia' } } }],
  }, almacen);
  await sincronizarYa();
  llega('000001');
  await sincronizarYa();
  const lleno = await cargar(almacen);
  assert.deepEqual(lleno.movimientos.map(({ categoriaId, estado }) => [categoriaId, estado]), [['mia', 'ok']]);
  const copia = aCopia(lleno, hoy);

  await guardarLocal(paraVaciar(lleno), almacen);
  await sincronizarYa();
  s.contexto.revisarCorreo();
  await sincronizarYa();
  const limpio = await cargar(almacen);
  assert.deepEqual(TABLAS.filter((tabla) => tabla !== 'config').flatMap((tabla) => limpio[tabla]), []);
  assert.deepEqual(limpio.config, {});
  assert.deepEqual(paraVaciar(limpio), {});
  const otro = almacenFalso();
  await sincronizar({ almacen: otro, enviar: async (datos) => s.pedir(datos) });
  assert.deepEqual((await cargar(otro)).cuentas, []);

  await guardarLocal({ cuentas: [cuenta] }, almacen);
  await sincronizarYa();
  llega('000002');
  await sincronizarYa();
  const nuevo = await cargar(almacen);
  assert.deepEqual(nuevo.movimientos.map(({ categoriaId, estado, cuentaId }) => [categoriaId, estado, cuentaId]), [[undefined, 'por_revisar', nuevo.cuentas[0].id]]);

  await guardarLocal(cambiosDeCopia(nuevo, deCopia(copia)).cambios, almacen);
  await sincronizarYa();
  const recuperado = await cargar(almacen);
  assert.deepEqual([recuperado.categorias[0].nombre, recuperado.config.tasaRef, recuperado.movimientos.length], ['Mía', 500, 2]);
});

test('las fechas importantes van en el resumen y en cada compra', () => {
  const navidad = { id: 'navidad-2026', nombre: 'Navidad 88887777', monto: 10000000, moneda: 'CRC', fecha: '2026-12-26', estado: 'activo' };
  const quincena = { quincena: { monto: 100, moneda: 'CRC', cuentaId: 'bac' } };
  const datos = estado({ apartados: [navidad, { ...navidad, id: 'fin-de-anio-2026', nombre: 'Fin de año', estado: 'liberado', monto: 0 }], movimientos: [mov({ apartadoId: 'navidad-2026', monto: 3000000 })], config: { feriados: [], tasaRef: 500, ...quincena } });
  const texto = resumenTexto(datos, HOY);
  for (const parte of [
    '## Fechas importantes\n- Navidad ····, el 2026-12-26: presupuesto ₡100.000,00, llevo ₡30.000,00, me quedan ₡70.000,00',
    '\n  - Para Navidad ····, el 2026-12-26: ₡70.000,00', '2026-12-26: para Navidad ···· ₡70.000,00', '- Fechas importantes\n  - Navidad ····: gastado ₡30.000,00, falta ₡70.000,00',
    'Una fecha importante', 'Antojos,,,,Navidad ····,listo',
  ]) assert.ok(texto.includes(parte), parte);
  assert.doesNotMatch(texto, /## Apartados|Fin de año|undefined/);
  assert.match(resumenTexto(datos, '2026-12-26'), /presupuesto ₡100.000,00, llevo ₡30.000,00/);
  assert.match(resumenTexto(datos, '2026-12-28'), /el 2026-12-26: presupuesto ₡100.000,00, gasté ₡30.000,00/);
});

test('la IA sabe con cuánto quieres terminar cada quincena', () => {
  const con = (extra) => resumenTexto(estado({ config: { feriados: [], tasaRef: 500, quincena: { monto: 10000000, moneda: 'CRC', cuentaId: 'bac', ...extra } } }), HOY);
  assert.match(con({ ideal: 3000000, minimo: 1200000 }), /- Quiero que me quede al final de cada quincena: ideal ₡30\.000,00, mínimo ₡12\.000,00\n/);
  assert.match(con({ minimo: 1200000 }), /al final de cada quincena: mínimo ₡12\.000,00\n/);
  assert.doesNotMatch(con({}), /al final de cada quincena|undefined/);
});
