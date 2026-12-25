const firma = (dominio) => `mx.google.com;       dkim=pass header.i=@${dominio} header.s=x header.b="a/b";       spf=pass (google.com: domain of aviso@envios.${dominio} designates 192.0.2.1 as permitted sender) smtp.mailfrom="aviso@envios.${dominio}";       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=${dominio}`;

const correo = (nombre, direccion, asunto, lineas, extra) => ({
  id: 'm1',
  de: `${nombre} <${direccion}>`,
  asunto,
  fecha: '2026-03-10T16:26:47.000Z',
  autenticacion: firma(direccion.split('@')[1]),
  texto: lineas.join('\n'),
  ...extra,
});

const PIE_SINPE = [
  'Muchas gracias.',
  'Notas Importantes:',
  'En caso de que reciba un reporte de una transacción que usted no efectuó, favor llamar inmediatamente al teléfono 2222-0000.',
];

const sinpe = (frase, extra) => correo('BAC - SINPE', 'notificaciones@baccredomatic.cr', 'Notificación de Transferencia',
  ['Notificación de Transferencia SINPE', 'Hola Estimado Cliente ANA MARIA PEREZ SOLIS:', frase, ...PIE_SINPE], extra);

export const compra = ({
  comercio = 'SODA EJEMPLO', fecha = 'Mar 10, 2026, 10:26', marca = 'VISA', tarjeta = '************1111',
  autorizacion = '000123', referencia = '606900001234', tipo = 'COMPRA', monto = 'CRC 4,500.00',
} = {}, extra) => correo('"Notificación BAC"', 'NotificacionBAC@baccredomatic.cr', `Notificación de transacción ${comercio}`, [
  'Hola ANA MARIA PEREZ SOLIS', 'A continuación le detallamos la transacción realizada:',
  'Comercio:', comercio, 'Ciudad y país:', 'SAN JOSE, Costa Rica', 'Fecha:', fecha, `${marca}:`, tarjeta,
  'Autorización:', autorizacion, 'Referencia:', referencia, 'Tipo de Transacción:', tipo, 'Monto:', monto,
  '¿Tiene dudas sobre esta transacción?',
].filter(Boolean), extra);

export const sinpeEnviado = ({ concepto = 'Sin_descripción', monto = '8,000.00 Colones', referencia = '2026031000000000000000001', cuando = '10/03/2026 a las 14:10' } = {}, extra) =>
  sinpe(`BAC le comunica que realizó una transferencia SINPE Móvil desde su cuenta: CR9901XXXXXXXXXXXX3333 al teléfono 8******1 por un monto de ${monto} con el número de referencia ${referencia} por concepto de ${concepto}, la cual se aplicó correctamente el ${cuando}.`, extra);

export const sinpeRechazado = () =>
  sinpe('BAC le comunica que la transferencia SINPE MOVIL solicitada el dia el 10/03/2026 a las 14:09, desde su cuenta CR9901XXXXXXXXXXXX3333 al teléfono 8******1 con el número de referencia 2026031000000000000000002 bajo el concepto Sin_descripción por un monto de 8,000.00 Colones no se aplicó por motivo de rechazo: Problemas de comunicación con el destino.');

export const sinpeRecibido = ({ concepto = 'almuerzo', monto = '3,500.00 Colones' } = {}) =>
  sinpe(`BAC le comunica que recibió una transferencia SINPE MOVIL con el número de referencia 2026031000000000000000003 a su número de teléfono 8******2 por un monto de ${monto} por concepto ${concepto}, la cual se aplicó correctamente el 10/03/2026 a las 20:07.`);

export const sinpeTiempoReal = () =>
  sinpe('BAC Credomatic le comunica que recibió una transferencia SINPE con el número de referencia 2026031000000000000000004 a su cuenta IBAN CR9901XXXXXXXXXXXX3333 por un monto de 25,000.00 Colones por concepto CompraVenta de divisas, la cual se aplicó correctamente el día 10/03/2026 a las 4:29 PM.');

export const acreditada = ({ concepto = '_______________', cuando = '10/03/2026 02:08:51 p.m.' } = {}) =>
  sinpe(`BAC le comunica que la transferencia SINPE en tiempo real con el número de referencia 2026031000000000000000005, se acreditó en la cuenta IBAN CR9901XXXXXXXXXXXX3333 por un monto de 8,000.00 Colones, por concepto de ${concepto}.Día y hora ${cuando}`);

export const debitada = ({ monto = '50.00 Dolares', referencia = '2026031000000000000000006', cuando = '10/03/2026 04:28:57 p.m.' } = {}) =>
  sinpe(`BAC le comunica que la transferencia SINPE en tiempo real con el número de referencia ${referencia}, debitando su cuenta IBAN CR9901XXXXXXXXXXXX4444 por un monto de ${monto}. Día y hora: ${cuando} fue aplicada correctamente.`);

export const flex = (extra) => correo('"atencionalcliente@flexbct.com"', 'atencionalcliente@flexbct.com', 'Transacción completada con éxito', [
  'Estimado/a: ANA MARIA PEREZ SOLIS', 'Compra/Venta de divisas', 'Tipo de transacción:', 'Venta',
  'Número de transacción:', '20260310000000000001', 'Motivo de transacción:', 'Otro', 'Tipo de cambio:', '1 USD = 500.00 CRC',
  'Origen', 'Cuenta de origen:', 'CR99010000000000004444', 'Propietario de cuenta origen:', 'ANA MARIA PEREZ SOLIS',
  'Entidad de cuenta origen:', 'BAC San José S.A', 'Monto debitado:', '50.00 USD',
  'Destino', 'Cuenta de destino:', 'CR99010000000000003333', 'Propietario de cuenta destino:', 'ANA MARIA PEREZ SOLIS',
  'Entidad de cuenta destino:', 'BAC San José S.A', 'Monto acreditado:', '25,000.00 CRC',
  'Atentamente,', 'Equipo de FLEX',
], { fecha: '2026-03-10T22:29:16.000Z', ...extra });

export const uber = ({
  viaje = 'Mar 3, 2026 , 7:26 AM', total = 'CRC 2,100.00', servicio = 'riding', saludo = `Thanks for ${servicio}, ANA`, asunto = 'Your Tuesday morning trip with Uber',
  pagos = ['Visa ••••1111 (Cuenta)', 'CRC 2,100.00', '3/7/26 7:44 AM'],
} = {}, extra) => correo('Uber Receipts', 'noreply@uber.com', asunto, [
  viaje.split(' , ')[0], viaje.split(' , ')[1], viaje, saludo, 'We hope you enjoyed your ride this morning.',
  'Total', total, 'Trip fare', 'CRC 2,000.00', 'Booking Fee', 'CRC 100.00', 'Payments', ...pagos,
  'Want to switch your payment method?', 'Switch',
], extra);
