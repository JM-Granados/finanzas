const LECTORES = new Map(Object.entries({
  'notificacionbac@baccredomatic.cr': leerCompra,
  'notificaciones@baccredomatic.cr': leerSinpe,
  'atencionalcliente@flexbct.com': leerFlex,
  'noreply@uber.com': leerUber,
}));

const TIPOS_DE_AVISO = new Map([['COMPRA', 'gasto'], ['CARGO AUTOMATICO', 'gasto'], ['DEVOLUCION', 'ingreso']]);
const MEMBRESIA = /\buber\W+(?:one|pass)\b/i;
const MONEDAS = { CRC: 'CRC', USD: 'USD', COLONES: 'CRC', DOLARES: 'USD', DÓLARES: 'USD' };
const MESES = {
  ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7,
  ago: 8, aug: 8, set: 9, sep: 9, oct: 10, nov: 11, dic: 12, dec: 12,
};
const HORA_LOCAL = -6 * 60 * 60 * 1000;

const BAC = '^BAC(?: Credomatic)? le comunica que';
const IBAN = 'CR\\d+X+(?<ultimos4>\\d{4})';
const REFERENCIA = 'con el número de referencia (?<referencia>\\d+)';
const IMPORTE = 'por un monto de (?<importe>[\\d.,]+ \\p{L}+)';
const CUANDO = '(?<dia>\\d{1,2})/(?<mes>\\d{1,2})/(?<anio>\\d{4}) (?:a las )?(?<hora>\\d{1,2}):(?<minuto>\\d{2})(?::\\d{2})?(?: (?<periodo>[ap])\\.?m\\b)?';
const APLICADA = `(?<concepto>.*), la cual se aplicó correctamente el (?:día )?${CUANDO}`;
const EN_TIEMPO_REAL = `${BAC} la transferencia SINPE en tiempo real ${REFERENCIA},`;

const SINPES = [
  ['gasto', `${BAC} realizó una transferencia SINPE M[oó]vil desde su cuenta: ?${IBAN} al teléfono \\S+ ${IMPORTE} ${REFERENCIA} por concepto de ${APLICADA}`],
  ['ingreso', `${BAC} recibió una transferencia SINPE(?: M[oó]vil)? ${REFERENCIA} a su (?:cuenta IBAN ${IBAN}|número de teléfono \\S+) ${IMPORTE} por concepto ${APLICADA}`],
  ['ingreso', `${EN_TIEMPO_REAL} se acreditó en la cuenta IBAN ${IBAN} ${IMPORTE}, por concepto de (?<concepto>.*)\\. ?Día y hora:? ${CUANDO}`],
  ['gasto', `${EN_TIEMPO_REAL} debitando su cuenta IBAN ${IBAN} ${IMPORTE}\\. Día y hora:? ${CUANDO}\\.? fue aplicada correctamente`],
].map(([tipo, patron]) => [tipo, new RegExp(patron, 'imu')]);
const SINPE_RECHAZADO = new RegExp(`${BAC} la transferencia SINPE(?: M[oó]vil)? solicitada .* no se aplicó por motivo de rechazo`, 'imu');

function interpretar(correo) {
  const direccion = (/<([^<>]+)>\s*$/.exec(correo.de) || ['', correo.de])[1].trim().toLowerCase();
  const leer = LECTORES.get(direccion);
  if (!leer || dominioVerificado(correo.autenticacion) !== direccion.split('@')[1]) return { resultado: 'no_entendido' };
  const leido = leer(correo);
  if (!leido) return { resultado: 'no_entendido' };
  if (leido.motivo) return { resultado: 'ignorado', motivo: leido.motivo };
  if (!leido.monto) return { resultado: 'ignorado', motivo: 'monto_cero' };
  return { resultado: 'movimiento', movimiento: { estado: 'por_revisar', ...leido } };
}

function dominioVerificado(autenticacion) {
  const [servidor, ...pruebas] = autenticacion
    .replace(/"(?:\\.|[^"\\])*"/g, '')
    .replace(/\([^()]*\)/g, '')
    .split(';').map((parte) => parte.trim());
  const dmarc = pruebas.filter((parte) => parte.startsWith('dmarc='));
  const aprobada = dmarc.length === 1 && /^dmarc=pass\s+header\.from=([\w.-]+)$/.exec(dmarc[0]);
  return servidor === 'mx.google.com' && aprobada ? aprobada[1].toLowerCase() : '';
}

function leerCompra({ texto }) {
  const lineas = texto.split('\n');
  const comercio = valorDe(lineas, 'Comercio:');
  const importe = leerImporte(valorDe(lineas, 'Monto:'));
  const fecha = fechaConMes(valorDe(lineas, 'Fecha:'));
  const tarjeta = /^\*{4,} ?(\d{4})$/m.exec(texto);
  const aviso = valorDe(lineas, 'Tipo de Transacción:');
  const tipo = TIPOS_DE_AVISO.get(aviso);
  if (!importe || !fecha || !tarjeta || !tipo) return null;
  const deUber = esperaRecibo(comercio);
  if (deUber && tipo === 'ingreso') return { motivo: 'uber' };
  return {
    id: `${tipo === 'gasto' ? 'bac' : 'devolucion'}-${valorDe(lineas, 'Autorización:').replace(/\W/g, '')}-${compacta(fecha)}-${importe.monto}`,
    fecha, tipo, ...importe, comercio, ultimos4: tarjeta[1], origen: 'bac',
    ...(aviso === 'CARGO AUTOMATICO' && { automatico: true }), ...(deUber && { estado: 'ignorado' }),
  };
}

function esperaRecibo(comercio = '') {
  return /\buber\b/i.test(comercio) && !MEMBRESIA.test(comercio);
}

function leerSinpe({ texto }) {
  if (SINPE_RECHAZADO.test(texto)) return { motivo: 'rechazado' };
  for (const [tipo, patron] of SINPES) {
    const hallado = patron.exec(texto);
    if (!hallado) continue;
    const { referencia, importe, ultimos4, concepto = '', ...cuando } = hallado.groups;
    const leido = leerImporte(importe);
    const limpio = concepto.replace(/_+/g, ' ').trim();
    return leido && {
      id: `sinpe-${referencia}`, fecha: armarFecha(cuando), tipo, ...leido,
      ...(limpio && !/^sin descripci[oó]n$/i.test(limpio) && { concepto: limpio, descripcion: limpio }),
      ...(ultimos4 && { ultimos4 }),
      ...(ultimos4 && !/SINPE M[oó]vil/i.test(hallado[0]) && { directo: true }),
      origen: 'bac',
    };
  }
  return null;
}

function leerFlex({ asunto, fecha, texto }) {
  const lineas = texto.split('\n');
  const [numero, origen, destino] = ['Número de transacción:', 'Cuenta de origen:', 'Cuenta de destino:'].map((etiqueta) => valorDe(lineas, etiqueta));
  const sale = leerImporte(valorDe(lineas, 'Monto debitado:'));
  const entra = leerImporte(valorDe(lineas, 'Monto acreditado:'));
  if (!lineas.includes('Monto debitado:')) return { motivo: 'no_es_cambio' };
  if (!/completada con éxito/i.test(asunto) || !/^\d+$/.test(numero) || !sale || !entra) return null;
  return {
    id: `flex-${numero}`,
    fecha: horaLocal(fecha),
    tipo: 'traslado', ...sale, montoDestino: entra.monto, monedaDestino: entra.moneda,
    ultimos4: origen.slice(-4), ultimos4Destino: destino.slice(-4), origen: 'flex',
  };
}

function leerUber({ asunto, texto }) {
  const lineas = texto.split('\n');
  if (!lineas.includes('Payments')) return { motivo: 'no_es_recibo' };
  if (MEMBRESIA.test(asunto)) return { motivo: 'membresia' };
  const deComida = /\buber eats\b/i.test(asunto) || /^Thanks for ordering\b/m.test(texto);
  const fecha = lineas.map(fechaConMes).find(Boolean);
  const total = leerImporte(valorDe(lineas, 'Total'));
  if (!fecha || !total) return null;
  const pagos = lineas.flatMap((linea, i) => {
    const tarjeta = /•+ ?(\d{4})\b/.exec(linea);
    return tarjeta ? [{ ultimos4: tarjeta[1], ...leerImporte(lineas[i + 1] || ''), cobro: fechaDeCobro(lineas[i + 2] || '') }] : [];
  });
  if (!pagos.length) return /^(?:Uber )?Cash$/m.test(texto) ? { motivo: 'sin_tarjeta' } : null;
  const [{ ultimos4, cobro }] = pagos;
  const monto = pagos.reduce((suma, pago) => suma + pago.monto, 0);
  const claros = pagos.every((pago) => pago.cobro && pago.ultimos4 === ultimos4 && pago.moneda === total.moneda);
  if (!claros || monto > total.monto) return null;
  return {
    id: `uber-${compacta(fecha)}`, fecha, fechaCargo: cobro, tipo: 'gasto', monto, moneda: total.moneda,
    comercio: deComida ? 'Uber Eats' : 'Uber', ultimos4, origen: 'uber',
  };
}

function valorDe(lineas, etiqueta) {
  const posicion = lineas.indexOf(etiqueta);
  const valor = posicion < 0 ? '' : lineas[posicion + 1] || '';
  return valor.endsWith(':') ? '' : valor;
}

function leerImporte(texto) {
  const partes = /^(?:(CRC|USD) )?((?:\d{1,3}(?:,\d{3})+|\d*)\.\d{2})(?: (\p{L}+))?$/u.exec(texto);
  const moneda = partes && MONEDAS[(partes[1] || partes[3] || '').toUpperCase()];
  return moneda ? { monto: Number(partes[2].replace(/[.,]/g, '')), moneda } : null;
}

function fechaConMes(texto) {
  const partes = /^(\p{L}{3})\p{L}* (?<dia>\d{1,2}), ?(?<anio>\d{4}) ?, ?(?<hora>\d{1,2}):(?<minuto>\d{2})(?: (?<periodo>[AP])M)?$/u.exec(texto);
  const mes = partes && MESES[partes[1].toLowerCase()];
  return mes ? armarFecha({ ...partes.groups, mes }) : null;
}

function fechaDeCobro(texto) {
  const partes = /^(?<mes>\d{1,2})\/(?<dia>\d{1,2})\/(?<siglo>\d{2}) (?<hora>\d{1,2}):(?<minuto>\d{2}) (?<periodo>[AP])M$/.exec(texto);
  return partes && armarFecha({ ...partes.groups, anio: `20${partes.groups.siglo}` });
}

function armarFecha({ anio, mes, dia, hora, minuto, periodo }) {
  const enPunto = periodo ? (hora % 12) + (/p/i.test(periodo) ? 12 : 0) : hora;
  const [m, d, h] = [mes, dia, enPunto].map((parte) => String(parte).padStart(2, '0'));
  return `${anio}-${m}-${d}T${h}:${minuto}`;
}

function horaLocal(fecha) {
  return new Date(Date.parse(fecha) + HORA_LOCAL).toISOString().slice(0, 16);
}

function compacta(fecha) {
  return fecha.replace(/[-:]/g, '');
}
