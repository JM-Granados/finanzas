const TIPOS_DE_MUESTRA = [
  ['compra_bac', 'from:NotificacionBAC@baccredomatic.cr COMPRA'],
  ['compra_bac_usd', 'from:NotificacionBAC@baccredomatic.cr USD'],
  ['tarjeta_no_compra', 'from:NotificacionBAC@baccredomatic.cr -COMPRA'],
  ['sinpe_enviado', 'from:notificaciones@baccredomatic.cr "realizó una transferencia SINPE"'],
  ['sinpe_recibido', 'from:notificaciones@baccredomatic.cr "recibió una transferencia SINPE"'],
  ['sinpe_rechazado', 'from:notificaciones@baccredomatic.cr "no se aplicó"'],
  ['transferencia_acreditada', 'from:notificaciones@baccredomatic.cr "se acreditó en la cuenta"'],
  ['transferencia_debitada', 'from:notificaciones@baccredomatic.cr "debitando su cuenta"'],
  ['flex', '"Compra/Venta de divisas" "Monto acreditado"'],
  ['uber', 'from:noreply@uber.com "Thanks for riding"'],
  ['uber_eats', 'from:noreply@uber.com "Thanks for ordering"'],
];

const ENTIDADES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", bull: '•', middot: '·',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  iquest: '¿', iexcl: '¡', cent: '¢',
};

const CORREOS_POR_VEZ = 50;
const DOS_DIAS = 2 * 24 * 60 * 60 * 1000;

function revisarCorreo(reloj) {
  const empezo = new Date().toISOString();
  const libro = SpreadsheetApp.getActive();
  const propiedades = PropertiesService.getScriptProperties();
  const [inicio] = leerTabla(libro, 'cuentas').filter(({ borrado }) => !borrado).map(({ fechaInicial }) => fechaInicial).sort();
  if (!inicio) return { nuevos: 0, quedan: false };
  const ultima = propiedades.getProperty('correoRevisado');
  const desde = Math.max(Date.parse(`${inicio.slice(0, 10)}T00:00:00-06:00`), ultima ? Date.parse(ultima) - DOS_DIAS : 0);
  const vistos = new Set(leerTabla(libro, 'correos').map(({ id }) => id));
  const faltan = listarCorreos(`from:(${[...LECTORES.keys()].join(' OR ')}) after:${Math.floor(desde / 1000)}`)
    .filter((id) => !vistos.has(id)).reverse();
  const leidos = faltan.slice(0, CORREOS_POR_VEZ)
    .map((id) => convertirMensaje(Gmail.Users.Messages.get('me', id, { format: 'full' })))
    .sort((a, b) => Date.parse(a.fecha) - Date.parse(b.fecha))
    .map((correo) => ({ correo, ...entender(correo, inicio) }));
  const hayNuevos = conCandado(() => guardarLeidos(libro, leidos));
  const quedan = faltan.length > CORREOS_POR_VEZ;
  if (!quedan) propiedades.setProperty('correoRevisado', empezo);
  if (reloj && hayNuevos && propiedades.getProperty('avisos')) avisarSinFallar();
  return { nuevos: leidos.length, quedan };
}

function avisarSinFallar() {
  try {
    empujarAviso();
  } catch (error) {
    console.error(error);
  }
}

function activarCorreo() {
  ScriptApp.getProjectTriggers()
    .filter((disparador) => disparador.getHandlerFunction() === 'revisarCorreo')
    .forEach((disparador) => ScriptApp.deleteTrigger(disparador));
  ScriptApp.newTrigger('revisarCorreo').timeBased().everyMinutes(5).create();
  const { nuevos } = revisarCorreo();
  console.log(`Lectura activada. Correos leídos ahora: ${nuevos}.`);
}

function listarCorreos(consulta) {
  const ids = [];
  let pageToken;
  do {
    const pagina = Gmail.Users.Messages.list('me', {
      q: consulta, includeSpamTrash: true, maxResults: 500, ...(pageToken && { pageToken }),
    });
    ids.push(...(pagina.messages || []).map(({ id }) => id));
    pageToken = pagina.nextPageToken;
  } while (pageToken);
  return ids;
}

function entender(correo, inicio) {
  try {
    const leido = interpretar(correo);
    if (!leido.movimiento) return leido;
    validar('movimientos', [{ ...leido.movimiento, actualizado: correo.fecha }]);
    return leido.movimiento.fecha < inicio ? { resultado: 'ignorado', motivo: 'anterior' } : leido;
  } catch (error) {
    console.error(error);
    return { resultado: 'no_entendido' };
  }
}

function guardarLeidos(libro, leidos) {
  const [previos, cuentas, deudas, [config = {}]] = ['movimientos', 'cuentas', 'deudas', 'config'].map((tabla) => leerTabla(libro, tabla));
  const porId = new Map(previos.map((m) => [m.id, m]));
  const ahora = Date.now();
  const sellar = (objeto, previo) => ({
    ...objeto, actualizado: new Date(Math.max(ahora, previo ? Date.parse(previo.actualizado) + 1 : 0)).toISOString(),
  });
  const columnas = Object.keys(columnasDe('movimientos'));
  const igual = (a, b) => b && columnas.every((columna) => aCelda(a[columna]) === aCelda(b[columna]));

  const movimientos = fusionar([...previos, ...leidos.flatMap(({ movimiento }) => movimiento || [])], cuentas, deudas, config)
    .filter((m) => !igual(m, porId.get(m.id)))
    .map((m) => sellar(m, porId.get(m.id)));
  const correos = leidos.map(({ correo, resultado, motivo, movimiento }) => {
    const editado = movimiento && porId.get(movimiento.id);
    const cambioDeMonto = editado && editado.editado && editado.monto !== movimiento.monto;
    return sellar({
      id: correo.id, fecha: horaLocal(correo.fecha), asunto: correo.asunto.slice(0, 200),
      resultado: cambioDeMonto ? 'no_entendido' : resultado, ...(motivo && { motivo }),
    });
  });
  if (movimientos.length || correos.length) {
    aplicar(0, { ...(movimientos.length && { movimientos }), ...(correos.length && { correos }) });
  }
  return movimientos.some(({ id, estado }) => estado !== 'ignorado' && (!porId.has(id) || porId.get(id).estado === 'ignorado'));
}

function leerCorreos(consulta, maximo) {
  const lista = Gmail.Users.Messages.list('me', {
    q: `${consulta} -in:trash`,
    includeSpamTrash: true,
    maxResults: maximo,
  });
  return (lista.messages || []).map(({ id }) =>
    convertirMensaje(Gmail.Users.Messages.get('me', id, { format: 'full' })));
}

function convertirMensaje(mensaje) {
  const { payload } = mensaje;
  const html = buscarParte(payload, 'text/html');
  const plano = buscarParte(payload, 'text/plain');
  return {
    id: mensaje.id,
    de: encabezado(payload, 'From'),
    asunto: encabezado(payload, 'Subject'),
    fecha: new Date(Number(mensaje.internalDate)).toISOString(),
    texto: html ? textoDeHtml(contenido(html)) : plano ? contenido(plano).trim() : '',
    autenticacion: payload.headers
      .filter(({ name }) => name.toLowerCase() === 'authentication-results')
      .map(({ value }) => value)
      .find((value) => value.startsWith('mx.google.com;')) || '',
  };
}

function encabezado(parte, nombre) {
  const encontrado = (parte.headers || []).find(({ name }) => name.toLowerCase() === nombre.toLowerCase());
  return encontrado ? encontrado.value : '';
}

function buscarParte(parte, tipo) {
  if (parte.mimeType === tipo && parte.body && parte.body.data) return parte;
  for (const hija of parte.parts || []) {
    const encontrada = buscarParte(hija, tipo);
    if (encontrada) return encontrada;
  }
  return null;
}

function contenido(parte) {
  const { data } = parte.body;
  const bytes = typeof data === 'string' ? Utilities.base64DecodeWebSafe(data) : data;
  const juego = /charset="?([^\s;"]+)/i.exec(encabezado(parte, 'Content-Type'));
  return Utilities.newBlob(bytes).getDataAsString(juego ? juego[1] : 'UTF-8');
}

function textoDeHtml(html) {
  return html
    .replace(/<!--[\s\S]*?-->|<(style|script|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|td|th|tr|table|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+);/g, (todo, nombre) => ENTIDADES[nombre] ?? todo)
    .replace(/[\u200b-\u200f\u034f\ufeff\u00ad]/g, '')
    .replace(/[ \u00a0]+/g, ' ')
    .split('\n').map((linea) => linea.trim()).filter(Boolean).join('\n');
}

function anonimizar(texto) {
  const saludo = /(?:Hola:?(?: Estimado Cliente)?|Estimado\/a:|Thanks for (?:riding|ordering),)\s+([\p{L} ]{2,80})/iu.exec(texto);
  const nombres = saludo ? saludo[1].split(' ').filter((palabra) => palabra.length > 2) : [];
  const sinNombres = nombres.reduce(
    (resultado, nombre) => resultado.replace(new RegExp(`(?<!\\p{L})${nombre}(?!\\p{L})`, 'giu'), 'NOMBRE'), texto);
  return sinNombres
    .replace(/[\w.+=-]+@/g, 'correo@')
    .replace(/\bCR\d{2}[\dX*]{4,}/g, (cuenta) => cuenta.replace(/\d/g, '0'))
    .replace(/\d\*+\d/g, (telefono) => telefono.replace(/\d/g, '0'))
    .replace(/[*•]+\s?\d+/g, (tarjeta) => tarjeta.replace(/\d/g, '0'))
    .replace(/\b\d{5,}\b(?![.,]\d)/g, (numero) => '0'.repeat(numero.length));
}

function recortarUber(texto) {
  const corte = texto.search(/Trip details|Order details|Delivered to|Pickup|Dropoff/i);
  return texto.slice(0, Math.min(corte < 0 ? 1500 : corte, 1500));
}

function muestrear() {
  const filas = TIPOS_DE_MUESTRA.flatMap(([tipo, consulta]) => {
    const correos = leerCorreos(consulta, 3);
    if (!correos.length) return [[tipo, '', '', '', '', 'SIN RESULTADOS']];
    return correos.map(({ de, asunto, fecha, texto, autenticacion }) => {
      const visible = tipo.startsWith('uber') ? recortarUber(texto) : texto;
      return [tipo, de, anonimizar(asunto), fecha, anonimizar(autenticacion), anonimizar(visible).slice(0, 40000)];
    });
  });
  const libro = SpreadsheetApp.getActive();
  const hoja = libro.getSheetByName('muestras') || libro.insertSheet('muestras');
  hoja.clear();
  const datos = [['tipo', 'de', 'asunto', 'fecha', 'autenticacion', 'texto'], ...filas];
  escribirTexto(hoja, datos);
}
