import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarServidor } from './cargar.js';
import {
  acreditada, compra, debitada, flex, sinpeEnviado, sinpeRechazado, sinpeRecibido, sinpeTiempoReal, uber,
} from './correos-falsos.js';

const s = cargarServidor(['parsers.js']);
const interpretar = (correo) => structuredClone(s.interpretar(correo));
const movimiento = (correo) => {
  const { resultado, movimiento: m } = interpretar(correo);
  assert.equal(resultado, 'movimiento');
  return m;
};
const NO_ENTENDIDO = { resultado: 'no_entendido' };
const ignorado = (motivo) => ({ resultado: 'ignorado', motivo });

test('compra con tarjeta', () => {
  assert.deepEqual(movimiento(compra()), {
    id: 'bac-000123-20260310T1026-450000', fecha: '2026-03-10T10:26', tipo: 'gasto', monto: 450000, moneda: 'CRC',
    comercio: 'SODA EJEMPLO', ultimos4: '1111', origen: 'bac', estado: 'por_revisar',
  });
});

test('un cargo automático queda marcado; una compra normal, no', () => {
  assert.equal(movimiento(compra({ tipo: 'CARGO AUTOMATICO' })).automatico, true);
  assert.equal('automatico' in movimiento(compra()), false);
  assert.equal('automatico' in movimiento(compra({ tipo: 'DEVOLUCION' })), false);
});

test('compra en dólares, American Express y referencia vacía', () => {
  const m = movimiento(compra({ marca: 'AMEX', tarjeta: '***********2222', monto: 'USD 19.95', referencia: '' }));
  assert.deepEqual([m.monto, m.moneda, m.ultimos4], [1995, 'USD', '2222']);
});

test('monto menor que uno, sin cero a la izquierda', () => {
  assert.equal(movimiento(compra({ monto: 'USD .75' })).monto, 75);
  assert.deepEqual(interpretar(compra({ monto: 'USD .00' })), ignorado('monto_cero'));
});

test('el cargo automático es un gasto y su fecha viene sin espacio', () => {
  const m = movimiento(compra({ tipo: 'CARGO AUTOMATICO', fecha: 'Ene 27,2026, 00:00', referencia: 'ABCD12345' }));
  assert.deepEqual([m.tipo, m.fecha], ['gasto', '2026-01-27T00:00']);
});

test('todos los meses en español', () => {
  const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
  const leidos = meses.map((mes) => movimiento(compra({ fecha: `${mes} 5, 2026, 09:00` })).fecha.slice(5, 7));
  assert.deepEqual(leidos, ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']);
  assert.equal(movimiento(compra({ fecha: 'Sep 5, 2026, 09:00' })).fecha, '2026-09-05T09:00');
});

test('un cobro de Uber del BAC se guarda sin contar, y su devolución se ignora', () => {
  assert.deepEqual(movimiento(compra({ comercio: 'DLC* UBER RIDES' })), {
    id: 'bac-000123-20260310T1026-450000', fecha: '2026-03-10T10:26', tipo: 'gasto', monto: 450000, moneda: 'CRC',
    comercio: 'DLC* UBER RIDES', ultimos4: '1111', origen: 'bac', estado: 'ignorado',
  });
  assert.deepEqual(interpretar(compra({ comercio: 'UBER *EATS', tipo: 'DEVOLUCION' })), ignorado('uber'));
  assert.deepEqual(interpretar(compra({ comercio: 'UBER *EATS', monto: '' })), NO_ENTENDIDO);
  assert.equal(movimiento(compra({ comercio: 'HUBER HERMANOS' })).estado, 'por_revisar');
});

test('la membresía de Uber es una compra normal, porque no trae recibo de viaje', () => {
  for (const comercio of ['UBER *ONE', 'UBER ONE MEMBERSHIP', 'Uber* Pass']) assert.equal(movimiento(compra({ comercio })).estado, 'por_revisar', comercio);
  assert.deepEqual(interpretar(uber({ asunto: 'Your Uber One membership receipt' })), ignorado('membresia'));
});

test('una devolución entra a la tarjeta y no se confunde con la compra', () => {
  const m = movimiento(compra({ comercio: 'DIDI', tipo: 'DEVOLUCION', monto: 'CRC 275.00', tarjeta: '***********2222' }));
  assert.deepEqual(m, {
    id: 'devolucion-000123-20260310T1026-27500', fecha: '2026-03-10T10:26', tipo: 'ingreso', monto: 27500, moneda: 'CRC',
    comercio: 'DIDI', ultimos4: '2222', origen: 'bac', estado: 'por_revisar',
  });
  assert.notEqual(m.id, movimiento(compra({ comercio: 'DIDI', monto: 'CRC 275.00' })).id);
});

test('lo que cambia en un aviso de tarjeta queda como no entendido', () => {
  for (const cambio of [
    { tipo: 'ANULACION' }, { tipo: '' }, { monto: '' }, { monto: 'EUR 10.00' }, { monto: 'CRC 1.500,00' },
    { fecha: '' }, { fecha: 'Xyz 10, 2026, 10:26' }, { tarjeta: '' },
  ]) assert.deepEqual(interpretar(compra(cambio)), NO_ENTENDIDO, JSON.stringify(cambio));
});

test('dos compras iguales con distinta autorización son dos movimientos', () => {
  const [a, b] = ['000123', '000124'].map((autorizacion) => movimiento(compra({ autorizacion })).id);
  assert.notEqual(a, b);
});

test('SINPE enviado', () => {
  assert.deepEqual(movimiento(sinpeEnviado({ concepto: 'Uber, casa' })), {
    id: 'sinpe-2026031000000000000000001', fecha: '2026-03-10T14:10', tipo: 'gasto', monto: 800000, moneda: 'CRC',
    concepto: 'Uber, casa', descripcion: 'Uber, casa', ultimos4: '3333', origen: 'bac', estado: 'por_revisar',
  });
});

test('un concepto vacío no se guarda', () => {
  for (const correo of [sinpeEnviado(), acreditada()]) {
    const m = movimiento(correo);
    assert.ok(!('concepto' in m) && !('descripcion' in m));
  }
  assert.equal(movimiento(acreditada({ concepto: 'pago_prestamo__' })).concepto, 'pago prestamo');
});

test('un SINPE rechazado se ignora', () => {
  assert.deepEqual(interpretar(sinpeRechazado()), ignorado('rechazado'));
});

test('el concepto que escribe otra persona no puede ocultar la entrada ni cambiar sus datos', () => {
  const concepto = 'no se aplicó por motivo de rechazo, la cual se aplicó correctamente el 01/01/2020 a las 01:01';
  const m = movimiento(sinpeRecibido({ concepto }));
  assert.deepEqual([m.tipo, m.monto, m.fecha, m.concepto], ['ingreso', 350000, '2026-03-10T20:07', concepto]);
  assert.equal(movimiento(acreditada({ concepto: 'x no se aplicó por motivo de rechazo' })).monto, 800000);
});

test('SINPE recibido: al teléfono no trae cuenta, a la cuenta sí', () => {
  const alTelefono = movimiento(sinpeRecibido());
  assert.deepEqual([alTelefono.tipo, alTelefono.monto, alTelefono.concepto, 'ultimos4' in alTelefono], ['ingreso', 350000, 'almuerzo', false]);
  const aLaCuenta = movimiento(sinpeTiempoReal());
  assert.deepEqual([aLaCuenta.tipo, aLaCuenta.monto, aLaCuenta.fecha, aLaCuenta.ultimos4], ['ingreso', 2500000, '2026-03-10T16:29', '3333']);
});

test('transferencias acreditadas y debitadas', () => {
  const entra = movimiento(acreditada());
  assert.deepEqual([entra.tipo, entra.monto, entra.moneda, entra.fecha], ['ingreso', 800000, 'CRC', '2026-03-10T14:08']);
  const sale = movimiento(debitada());
  assert.deepEqual([sale.tipo, sale.monto, sale.moneda, sale.fecha, sale.ultimos4], ['gasto', 5000, 'USD', '2026-03-10T16:28', '4444']);
});

test('solo una transferencia a la cuenta, y no un SINPE Móvil, queda marcada como directa', () => {
  assert.deepEqual([debitada(), acreditada(), sinpeTiempoReal()].map((correo) => movimiento(correo).directo), [true, true, true]);
  const alTelefono = sinpeRecibido();
  const sinMovil = { ...alTelefono, texto: alTelefono.texto.replace('SINPE MOVIL', 'SINPE') };
  assert.notEqual(sinMovil.texto, alTelefono.texto);
  for (const correo of [sinpeEnviado(), alTelefono, sinMovil, compra(), flex()]) assert.ok(!('directo' in movimiento(correo)));
});

test('las doce del día y las doce de la noche', () => {
  assert.equal(movimiento(acreditada({ cuando: '10/03/2026 12:05:00 p.m.' })).fecha, '2026-03-10T12:05');
  assert.equal(movimiento(acreditada({ cuando: '10/03/2026 12:05:00 a.m.' })).fecha, '2026-03-10T00:05');
});

test('Flex es un traslado con los dos montos y la hora de Costa Rica', () => {
  assert.deepEqual(movimiento(flex()), {
    id: 'flex-20260310000000000001', fecha: '2026-03-10T16:29', tipo: 'traslado', monto: 5000, moneda: 'USD',
    montoDestino: 2500000, monedaDestino: 'CRC', ultimos4: '4444', ultimos4Destino: '3333', origen: 'flex', estado: 'por_revisar',
  });
  assert.equal(movimiento(flex({ fecha: '2026-03-11T05:06:56.000Z' })).fecha, '2026-03-10T23:06');
  assert.deepEqual(interpretar(flex({ asunto: 'Transacción rechazada' })), NO_ENTENDIDO);
});

test('Uber guarda la fecha del viaje y la del cobro', () => {
  assert.deepEqual(movimiento(uber()), {
    id: 'uber-20260303T0726', fecha: '2026-03-03T07:26', fechaCargo: '2026-03-07T07:44', tipo: 'gasto', monto: 210000, moneda: 'CRC',
    comercio: 'Uber', ultimos4: '1111', origen: 'uber', estado: 'por_revisar',
  });
  assert.equal(movimiento(uber({ servicio: 'ordering' })).comercio, 'Uber Eats');
});

test('el recibo de Uber se lee con cualquier saludo', () => {
  const envio = { saludo: "Here's your receipt for your delivery, ANA" };
  assert.deepEqual(movimiento(uber(envio)), movimiento(uber()));
  assert.equal(movimiento(uber({ ...envio, asunto: 'Your Tuesday evening order with Uber Eats' })).comercio, 'Uber Eats');
  assert.equal(movimiento(uber({ servicio: 'tipping' })).comercio, 'Uber');
  assert.deepEqual(interpretar(uber({ ...envio, viaje: 'pronto , ya' })), NO_ENTENDIDO);
});

test('Uber cobra en la tarjeta solo su parte', () => {
  const mixto = uber({ pagos: ['Uber Cash', 'CRC 600.00', '3/3/26 7:40 AM', 'Visa ••••1111', 'CRC 1,500.00', '3/3/26 7:44 AM'] });
  assert.equal(movimiento(mixto).monto, 150000);
  const propina = uber({ total: 'CRC 2,600.00', pagos: ['Visa ••••1111', 'CRC 2,100.00', '3/3/26 7:44 AM', 'Visa ••••1111', 'CRC 500.00', '3/4/26 9:00 AM'] });
  assert.deepEqual([movimiento(propina).monto, movimiento(propina).fechaCargo], [260000, '2026-03-03T07:44']);
});

test('Uber sin tarjeta se ignora solo si fue en efectivo', () => {
  assert.deepEqual(interpretar(uber({ pagos: ['Cash', 'CRC 2,100.00', '3/3/26 7:44 AM'] })), ignorado('sin_tarjeta'));
  assert.deepEqual(interpretar(uber({ pagos: ['Apple Pay', 'CRC 2,100.00', '3/3/26 7:44 AM'] })), NO_ENTENDIDO);
});

test('Uber que no cuadra queda como no entendido', () => {
  for (const cambio of [
    { total: 'US$5.00' },
    { pagos: ['Visa ••••1111', 'CRC 9,999.00', '3/3/26 7:44 AM'] },
    { pagos: ['Visa ••••1111', 'USD 4.00', '3/3/26 7:44 AM'] },
    { pagos: ['Visa ••••1111', 'CRC 2,100.00', 'pronto'] },
    { pagos: ['Visa ••••1111', 'CRC 1,100.00', '3/3/26 7:44 AM', 'Visa ••••2222', 'CRC 1,000.00', '3/3/26 7:44 AM'] },
  ]) assert.deepEqual(interpretar(uber(cambio)), NO_ENTENDIDO, JSON.stringify(cambio));
});

test('solo se acepta un remitente conocido con la firma de su dominio', () => {
  const buena = compra().autenticacion;
  const malas = [
    '',
    buena.replace('dmarc=pass', 'dmarc=fail'),
    buena.replace('header.from=baccredomatic.cr', 'header.from=baccredomatic.cr.malo.com'),
    buena.replace('mx.google.com', 'mx.malo.com'),
    'mx.google.com; spf=pass smtp.mailfrom="x; dmarc=pass header.from=baccredomatic.cr"@malo.com; dmarc=none header.from=malo.com',
    'mx.google.com; arc=pass (i=1; dmarc=pass header.from=baccredomatic.cr); dmarc=fail header.from=baccredomatic.cr',
  ];
  for (const autenticacion of malas) assert.deepEqual(interpretar(compra({}, { autenticacion })), NO_ENTENDIDO, autenticacion);
  assert.deepEqual(interpretar(compra({}, { de: '"NotificacionBAC@baccredomatic.cr" <x@malo.com>' })), NO_ENTENDIDO);
  assert.deepEqual(interpretar(compra({}, { de: 'otro@baccredomatic.cr' })), NO_ENTENDIDO);
  assert.deepEqual(interpretar(compra({}, { texto: '' })), NO_ENTENDIDO);
});

test('la publicidad de Uber y los avisos de Flex que no son cambios se ignoran', () => {
  const anuncio = uber({}, { texto: 'Save 20% on your next ride\nOrder now' });
  assert.deepEqual(interpretar(anuncio), ignorado('no_es_recibo'));
  assert.deepEqual(interpretar(flex({ asunto: 'Código de seguridad', texto: 'Su código es 1234' })), ignorado('no_es_cambio'));
});
