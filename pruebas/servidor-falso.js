import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cargarServidor } from './cargar.js';

const Utilities = {
  newBlob: (bytes) => ({ getDataAsString: (juego) => new TextDecoder(juego).decode(Uint8Array.from(bytes)) }),
  base64DecodeWebSafe: (texto) => [...Buffer.from(texto, 'base64url')],
  base64EncodeWebSafe(datos) {
    if (typeof datos !== 'string') assert.ok(datos.every((byte) => Number.isInteger(byte) && byte >= -128 && byte <= 127), 'Google solo acepta bytes con signo');
    const texto = Buffer.from(typeof datos === 'string' ? datos : Int8Array.from(datos)).toString('base64');
    return texto.replaceAll('+', '-').replaceAll('/', '_');
  },
  DigestAlgorithm: { SHA_256: 'sha256' },
  getUuid: () => randomUUID(),
  computeDigest: (algoritmo, texto) => [...new Int8Array(createHash(algoritmo).update(texto).digest())],
};

export function gmailFalso(correos = [], porPagina = 20) {
  const consultas = [];
  const ordenados = () => correos.toSorted((a, b) => b.fecha.localeCompare(a.fecha));
  return {
    correos,
    consultas,
    Users: { Messages: {
      list(usuario, { q, pageToken = '0', includeSpamTrash }) {
        consultas.push({ usuario, q, includeSpamTrash });
        const desde = Number(/after:(\d+)/.exec(q)[1]) * 1000;
        const hallados = ordenados().filter(({ fecha }) => Date.parse(fecha) >= desde);
        const inicio = Number(pageToken);
        const messages = hallados.slice(inicio, inicio + porPagina).map(({ id }) => ({ id }));
        return { ...(messages.length && { messages }), ...(hallados.length > inicio + porPagina && { nextPageToken: String(inicio + porPagina) }) };
      },
      get(usuario, id) {
        const { de, asunto, fecha, autenticacion, texto, contenido = 'text/plain' } = correos.find((correo) => correo.id === id);
        return { id, internalDate: String(Date.parse(fecha)), payload: {
          mimeType: contenido.split(';')[0],
          headers: [['From', de], ['Subject', asunto], ['Authentication-Results', autenticacion], ['Content-Type', contenido]].map(([name, value]) => ({ name, value })),
          body: { data: Buffer.from(texto).toString('base64url') },
        } };
      },
    } },
  };
}

export const CLAVE = 'a'.repeat(64);

const comoGoogle = (valor) => {
  if (valor.startsWith("'")) return valor.slice(1);
  return /^[=+-]/.test(valor) && /\d[+*\/-]\d/.test(valor.slice(1)) ? '#formula' : valor;
};

function hojaFalsa(registro) {
  let filas = 1000;
  let columnas = 26;
  const celdas = [];
  const formatos = new Set();
  return {
    celdas,
    getMaxRows: () => filas,
    getMaxColumns: () => columnas,
    insertRowsAfter: (_, n) => { filas += n; },
    insertColumnsAfter: (_, n) => { columnas += n; },
    getDataRange: () => ({ getDisplayValues: () => (celdas.length ? celdas.map((fila) => [...fila]) : [['']]) }),
    getRange(fila, columna, alto, ancho) {
      assert.ok(fila + alto - 1 <= filas && columna + ancho - 1 <= columnas, 'rango fuera de la hoja');
      return {
        setNumberFormat(formato) { formatos.add(`${formato} ${alto}x${ancho}`); return this; },
        setValues(valores) {
          assert.ok(formatos.has(`@ ${alto}x${ancho}`), 'falta el formato de texto');
          assert.equal(valores.length, alto);
          registro.escrituras += 1;
          valores.forEach((valoresFila, i) => {
            assert.equal(valoresFila.length, ancho);
            assert.ok(valoresFila.every((v) => typeof v === 'string'));
            celdas[fila - 1 + i] = valoresFila.map(comoGoogle);
          });
          return this;
        },
      };
    },
  };
}

export function servidor(gmail = gmailFalso()) {
  const propiedades = new Map([['clave', CLAVE]]);
  const hojas = new Map();
  const registro = { escrituras: 0, candados: 0, abiertos: 0 };
  const disparadores = [];
  const apple = { pedidos: [], codigo: 201, texto: '' };
  const contexto = cargarServidor(['api.js', 'avisos.js', 'correos.js', 'dolar.js', 'hoja.js', 'parsers.js', 'fusion.js'], {
    Gmail: gmail,
    Utilities,
    UrlFetchApp: { fetch(direccion, opciones) {
      apple.pedidos.push({ direccion, ...opciones });
      const { codigo, texto } = apple.responder?.({ direccion, ...opciones }) ?? apple;
      return { getResponseCode: () => codigo, getContentText: () => texto };
    } },
    ScriptApp: {
      getProjectTriggers: () => [...disparadores],
      deleteTrigger: (d) => disparadores.splice(disparadores.indexOf(d), 1),
      newTrigger: (nombre) => ({ timeBased: () => {
        const cuando = {};
        return {
          everyMinutes(minutos) { cuando.minutos = minutos; return this; },
          everyDays(dias) { cuando.dias = dias; return this; },
          atHour(hora) { cuando.hora = hora; return this; },
          create: () => disparadores.push({ ...cuando, getHandlerFunction: () => nombre }),
        };
      } }),
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => propiedades.get(k) ?? null,
      setProperty: (k, v) => propiedades.set(k, String(v)),
      deleteProperty: (k) => propiedades.delete(k),
    }) },
    ContentService: { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput: (texto) => ({ texto, tipo: 'text', setMimeType(tipo) { this.tipo = tipo; return this; } }) },
    LockService: { getScriptLock: () => ({
      waitLock() { registro.candados += 1; registro.abiertos += 1; },
      releaseLock() { registro.abiertos -= 1; },
    }) },
    SpreadsheetApp: {
      flush() { assert.equal(registro.abiertos, 1, 'se guarda antes de soltar el candado'); },
      getActive: () => ({
        getSheetByName: (nombre) => hojas.get(nombre) ?? null,
        insertSheet(nombre) { hojas.set(nombre, hojaFalsa(registro)); return hojas.get(nombre); },
      }),
    },
  });
  const pedir = (datos) => JSON.parse(contexto.doPost({
    postData: { contents: JSON.stringify({ clave: CLAVE, accion: 'sincronizar', desde: 0, cambios: {}, ...datos }) },
  }).texto);
  return { contexto, pedir, hojas, registro, propiedades, disparadores, apple };
}
