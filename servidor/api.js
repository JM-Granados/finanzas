const ACCIONES = new Map([
  ['ping', () => ({ ahora: new Date().toISOString() })],
  ['sincronizar', (peticion) => {
    const correo = PropertiesService.getScriptProperties().getProperty('correoRevisado');
    return { ...sincronizar(peticion), ...(correo && { correo }), avisos: estadoDeAvisos() };
  }],
  ['revisarCorreo', () => revisarCorreo()],
  ['copia', () => hacerCopia()],
  ['llaveDeAvisos', () => ({ llave: llaveDeAvisos().publica })],
  ['guardarAvisos', (peticion) => guardarAvisos(peticion)],
  ['probarAviso', () => empujarAviso()],
]);

function doPost(e) {
  const respuesta = atender(e);
  return ContentService.createTextOutput(JSON.stringify(respuesta))
    .setMimeType(respuesta.tablas ? ContentService.MimeType.TEXT : ContentService.MimeType.JSON);
}

function atender(e) {
  let peticion;
  try {
    peticion = JSON.parse(e.postData.contents);
  } catch (error) {
    return { ok: false, error: 'peticion' };
  }
  const clave = PropertiesService.getScriptProperties().getProperty('clave');
  if (!clave || !peticion || peticion.clave !== clave) return { ok: false, error: 'clave' };
  const accion = ACCIONES.get(peticion.accion);
  if (!accion) return { ok: false, error: 'accion' };
  try {
    return { ok: true, ...accion(peticion) };
  } catch (error) {
    if (error.codigo) return { ok: false, error: error.codigo, detalle: error.message };
    console.error(error);
    return { ok: false, error: 'interno' };
  }
}

function crearClave() {
  const clave = azarEnHex();
  PropertiesService.getScriptProperties().setProperty('clave', clave);
  const libro = SpreadsheetApp.getActive();
  const hoja = libro.getSheetByName('conexion') || libro.insertSheet('conexion');
  hoja.getRange(2, 1, 1, 2).setNumberFormat('@').setValues([['Clave', clave]]);
}

function azarEnHex() {
  return huellaEnHex([1, 2, 3, 4].map(() => Utilities.getUuid()).join(''));
}

function huellaEnHex(texto) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto)
    .map((byte) => ((byte + 256) % 256).toString(16).padStart(2, '0'))
    .join('');
}
