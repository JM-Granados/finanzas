const DIRECCION_DE_APPLE = /^https:\/\/([\w-]+\.)+push\.apple\.com\/[\w.~%=\/-]{1,500}$/;
const UN_DIA = 24 * 60 * 60 * 1000;
const SEGUNDOS_DE_VIDA = 12 * 60 * 60;
const [CERO, UNO, DOS, TRES] = [0, 1, 2, 3].map((numero) => BigInt(numero));
const P256 = {
  p: deHex('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: deHex('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  g: [
    deHex('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
    deHex('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'),
  ],
};

function activarAvisos() {
  ScriptApp.getProjectTriggers()
    .filter((disparador) => disparador.getHandlerFunction() === 'avisarDeNoche')
    .forEach((disparador) => ScriptApp.deleteTrigger(disparador));
  ScriptApp.newTrigger('avisarDeNoche').timeBased().everyDays(1).atHour(20).create();
  llaveDeAvisos();
  console.log('Avisos listos. Ahora actívalos en tu iPhone, en Ajustes.');
}

function avisarDeNoche() {
  const propiedades = PropertiesService.getScriptProperties();
  const guardado = propiedades.getProperty('avisos');
  if (guardado && hayQueAvisar(JSON.parse(guardado), propiedades.getProperty('correoRevisado'))) empujarAviso();
}

function hayQueAvisar({ fechas }, correoRevisado) {
  const libro = SpreadsheetApp.getActive();
  const hoy = horaLocal(new Date().toISOString()).slice(0, 10);
  const sinLeer = Boolean(correoRevisado) && Date.now() - Date.parse(correoRevisado) > UN_DIA
    && leerTabla(libro, 'cuentas').some(({ borrado }) => !borrado);
  return sinLeer || fechas.includes(hoy)
    || leerTabla(libro, 'movimientos').some(({ estado, borrado }) => estado === 'por_revisar' && !borrado)
    || leerTabla(libro, 'correos').some(({ resultado, borrado }) => resultado === 'no_entendido' && !borrado);
}

function guardarAvisos({ suscripcion, fechas }) {
  exigir(typeof suscripcion === 'string' && DIRECCION_DE_APPLE.test(suscripcion), 'avisos.suscripcion');
  exigir(Array.isArray(fechas) && fechas.length <= 60 && fechas.every((fecha) => /^\d{4}-\d{2}-\d{2}$/.test(fecha)), 'avisos.fechas');
  PropertiesService.getScriptProperties().setProperty('avisos', JSON.stringify({ suscripcion, fechas }));
}

function estadoDeAvisos() {
  const propiedades = PropertiesService.getScriptProperties();
  const guardado = propiedades.getProperty('avisos');
  const ultimo = propiedades.getProperty('ultimoAviso');
  return { ...(guardado && { suscripcion: JSON.parse(guardado).suscripcion }), ...(ultimo && { ultimo }) };
}

function empujarAviso() {
  const propiedades = PropertiesService.getScriptProperties();
  const guardado = propiedades.getProperty('avisos');
  if (!guardado) throw Object.assign(new Error('este teléfono no está registrado'), { codigo: 'aviso' });
  const { suscripcion } = JSON.parse(guardado);
  const { privada, publica } = llaveDeAvisos();
  const datos = [
    { typ: 'JWT', alg: 'ES256' },
    { aud: suscripcion.split('/').slice(0, 3).join('/'), exp: Math.floor(Date.now() / 1000) + SEGUNDOS_DE_VIDA, sub: 'https://jm-granados.github.io/finanzas/' },
  ].map((parte) => enBase64(JSON.stringify(parte))).join('.');
  const respuesta = UrlFetchApp.fetch(suscripcion, {
    method: 'post',
    headers: { Authorization: `vapid t=${datos}.${enBase64(deHexABytes(firmar(datos, privada)))}, k=${publica}`, TTL: String(SEGUNDOS_DE_VIDA) },
    muteHttpExceptions: true,
  });
  const codigo = respuesta.getResponseCode();
  if (codigo === 404 || codigo === 410) propiedades.deleteProperty('avisos');
  if (codigo >= 300) throw Object.assign(new Error(`${codigo} ${respuesta.getContentText().slice(0, 200)}`), { codigo: 'aviso' });
  propiedades.setProperty('ultimoAviso', new Date().toISOString());
}

function llaveDeAvisos() {
  const propiedades = PropertiesService.getScriptProperties();
  const guardada = propiedades.getProperty('llaveDeAvisos');
  if (guardada) return JSON.parse(guardada);
  const privada = enHex(positivo(deHex(azarEnHex()), P256.n));
  const llave = { privada, publica: enBase64(deHexABytes(`04${multiplicar(deHex(privada)).map(enHex).join('')}`)) };
  propiedades.setProperty('llaveDeAvisos', JSON.stringify(llave));
  return llave;
}

function firmar(texto, privada) {
  const resumen = huellaEnHex(texto);
  const secreto = positivo(deHex(huellaEnHex(privada + resumen + azarEnHex())), P256.n);
  const r = positivo(multiplicar(secreto)[0], P256.n);
  const s = positivo(inverso(secreto, P256.n) * (deHex(resumen) + r * deHex(privada)), P256.n);
  return enHex(r) + enHex(s);
}

function multiplicar(veces) {
  let suma = null;
  let doble = P256.g;
  for (let resto = veces; resto > CERO; resto /= DOS) {
    if (resto % DOS === UNO) suma = suma ? sumarPuntos(suma, doble) : doble;
    doble = sumarPuntos(doble, doble);
  }
  return suma;
}

function sumarPuntos(a, b) {
  const pendiente = a === b
    ? TRES * (a[0] * a[0] - UNO) * inverso(DOS * a[1], P256.p)
    : (b[1] - a[1]) * inverso(b[0] - a[0], P256.p);
  const x = positivo(pendiente * pendiente - a[0] - b[0], P256.p);
  return [x, positivo(pendiente * (a[0] - x) - a[1], P256.p)];
}

function inverso(valor, modulo) {
  let [previo, actual, antes, ahora] = [modulo, positivo(valor, modulo), CERO, UNO];
  while (actual > CERO) {
    const veces = previo / actual;
    [previo, actual, antes, ahora] = [actual, previo - veces * actual, ahora, antes - veces * ahora];
  }
  return positivo(antes, modulo);
}

function positivo(valor, modulo) {
  return ((valor % modulo) + modulo) % modulo;
}

function deHex(texto) {
  return BigInt(`0x${texto}`);
}

function enHex(numero) {
  return numero.toString(16).padStart(64, '0');
}

function deHexABytes(texto) {
  return texto.match(/../g).map((par) => (parseInt(par, 16) << 24) >> 24);
}

function enBase64(datos) {
  return Utilities.base64EncodeWebSafe(datos).replace(/=+$/, '');
}
