const MAXIMO_POR_CELDA = 50000;

const esObjeto = (valor) => typeof valor === 'object' && valor !== null;
const esMonto = (valor) => Number.isSafeInteger(valor) && valor >= 0;
const montosValidos = (valor) => Object.entries(valor).every(([nombre, interno]) =>
  (esObjeto(interno) ? montosValidos(interno) : nombre !== 'monto' || esMonto(interno)));

const opcion = (...valores) => ({ texto: true, vale: (valor) => valores.includes(valor) });
const TEXTO = { texto: true, vale: (valor) => typeof valor === 'string' };
const ID = { texto: true, vale: (valor) => /^[\w-]{1,80}$/.test(valor) };
const MOMENTO = { texto: true, vale: (valor) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(valor) };
const FECHA = { texto: true, vale: (valor) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(valor) };
const MONEDA = opcion('CRC', 'USD');
const MONTO = { vale: esMonto };
const ENTERO = { vale: Number.isSafeInteger };
const DIA = { vale: (valor) => Number.isInteger(valor) && valor >= 1 && valor <= 31 };
const PLAZO = { vale: (valor) => Number.isInteger(valor) && valor >= 1 && valor <= 120 };
const NUMERO = { vale: (valor) => Number.isFinite(valor) && valor >= 0 };
const SI_NO = { vale: (valor) => typeof valor === 'boolean' };
const OBJETO = { vale: (valor) => esObjeto(valor) && montosValidos(valor) };

const COMUNES = { id: ID, actualizado: MOMENTO, borrado: SI_NO };

const TABLAS = new Map(Object.entries({
  cuentas: {
    obligatorios: ['nombre', 'clase', 'fechaInicial'],
    campos: {
      nombre: TEXTO, clase: opcion('debito', 'credito', 'ahorro'), moneda: MONEDA, ultimos4: OBJETO, saldoInicial: ENTERO,
      fechaInicial: FECHA, diaCorte: DIA, diaPago: DIA, limite: OBJETO, deudaInicial: OBJETO, cuadrado: FECHA,
      meta: OBJETO, tasaAnual: NUMERO, efectivo: SI_NO, vence: FECHA, terminado: FECHA,
    },
  },
  movimientos: {
    obligatorios: ['fecha', 'tipo', 'monto', 'moneda', 'estado'],
    campos: {
      fecha: FECHA, fechaCargo: FECHA,
      tipo: opcion('gasto', 'ingreso', 'traslado', 'de_paso_entrada', 'de_paso_salida', 'me_prestan', 'abono_mio',
        'presto', 'abono_recibido', 'ajuste_mas', 'ajuste_menos'),
      monto: MONTO, moneda: MONEDA, cuentaId: ID, montoCuenta: MONTO, destinoId: ID, montoDestino: MONTO, monedaDestino: MONEDA,
      comercio: TEXTO, concepto: TEXTO, categoriaId: ID, subtipoId: ID, descripcion: TEXTO,
      estado: opcion('ok', 'por_revisar', 'ignorado'), planId: ID, deudaId: ID, corte: FECHA, quincena: FECHA,
      asignacion: OBJETO, origen: opcion('manual', 'bac', 'uber', 'flex'), editado: SI_NO,
      ultimos4: TEXTO, ultimos4Destino: TEXTO, fijoId: ID, extra: SI_NO, interes: MONTO,
      partes: OBJETO, devuelveId: ID, apartadoId: ID, directo: SI_NO, automatico: SI_NO,
    },
  },
  planes: {
    obligatorios: ['cuentaId', 'total', 'moneda', 'plazo', 'primerCorte'],
    campos: {
      cuentaId: ID, comercio: TEXTO, total: MONTO, moneda: MONEDA,
      plazo: PLAZO, primerCorte: FECHA, cuotasPagadas: MONTO,
    },
  },
  deudas: {
    obligatorios: ['clase', 'persona', 'moneda', 'saldo'],
    campos: {
      clase: opcion('banco', 'me_prestaron', 'preste'), persona: TEXTO, moneda: MONEDA, saldo: MONTO, fecha: FECHA, cuota: MONTO,
      diaPago: DIA, proximo: FECHA, tasaAnual: NUMERO,
    },
  },
  fijos: {
    obligatorios: ['nombre', 'monto', 'moneda', 'dia', 'cadaMeses', 'proximo'],
    campos: {
      nombre: TEXTO, monto: MONTO, moneda: MONEDA, dia: DIA, cadaMeses: PLAZO, proximo: FECHA, quincenal: SI_NO, automatico: SI_NO,
      destinoId: ID, cuentaId: ID, categoriaId: ID, subtipoId: ID, comercio: TEXTO, enColones: SI_NO,
    },
  },
  apartados: {
    obligatorios: ['monto', 'moneda', 'estado'],
    campos: { fijoId: ID, nombre: TEXTO, monto: MONTO, moneda: MONEDA, fecha: FECHA, estado: opcion('activo', 'usado', 'liberado', 'ahorro') },
  },
  categorias: {
    obligatorios: ['nombre'],
    campos: { nombre: TEXTO, subtipos: OBJETO, icono: ID, color: ID, presupuesto: OBJETO },
  },
  correos: {
    obligatorios: ['fecha', 'resultado'],
    campos: {
      fecha: FECHA, asunto: TEXTO, resultado: opcion('movimiento', 'ignorado', 'no_entendido', 'visto'), motivo: TEXTO,
    },
  },
  config: {
    obligatorios: [],
    campos: {
      quincena: OBJETO, feriados: OBJETO, tasaRef: NUMERO, palabras: OBJETO, reglasCategoria: OBJETO, noSonFijos: OBJETO, digitosAjenos: OBJETO,
    },
  },
  dolar: {
    obligatorios: ['compra', 'venta'],
    campos: { compra: NUMERO, venta: NUMERO },
  },
}));

function columnasDe(tabla) {
  return { ...COMUNES, recibido: ENTERO, ...TABLAS.get(tabla).campos };
}

function sincronizar({ desde, cambios, parcial }) {
  exigir(esMonto(desde), 'desde');
  exigir(esObjeto(cambios), 'cambios');
  const rechazados = [];
  const buenos = {};
  for (const [tabla, objetos] of Object.entries(cambios)) {
    if (!parcial) validar(tabla, objetos);
    exigir(Array.isArray(objetos), tabla);
    const validos = objetos.filter((objeto) => {
      const detalle = parcial && errorEn(tabla, objeto);
      if (detalle) rechazados.push({ tabla, ...(objeto && { id: objeto.id }), detalle });
      return !detalle;
    });
    if (validos.length) buenos[tabla] = validos;
  }
  return { ...conCandado(() => aplicar(desde, buenos)), ...(rechazados.length && { rechazados }) };
}

function errorEn(tabla, objeto) {
  try {
    validar(tabla, [objeto]);
    return '';
  } catch (error) {
    return error.message;
  }
}

function aplicar(desde, cambios) {
  const propiedades = PropertiesService.getScriptProperties();
  let revision = Number(propiedades.getProperty('revision') || 0);
  if (!Object.keys(cambios).length && desde === revision) return { revision, cambios: {} };

  const libro = SpreadsheetApp.getActive();
  const base = desde > revision ? 0 : desde;
  const siguiente = revision + 1;
  const respuesta = {};
  for (const tabla of TABLAS.keys()) {
    const enviados = cambios[tabla] || [];
    const actuales = leerTabla(libro, tabla);
    const filas = combinar(actuales, enviados.map((objeto) => ({ ...objeto, recibido: siguiente })));
    if (filas.some((fila, i) => fila !== actuales[i])) {
      if (revision !== siguiente) propiedades.setProperty('revision', String(siguiente));
      revision = siguiente;
      escribirTabla(libro, tabla, filas);
    }
    const ids = new Set(enviados.map(({ id }) => id));
    const nuevas = filas.filter(({ id, recibido }) => recibido > base || ids.has(id));
    if (nuevas.length) respuesta[tabla] = nuevas.map(({ recibido, ...objeto }) => objeto);
  }
  return { revision, cambios: respuesta };
}

function combinar(actuales, cambios) {
  const porId = new Map(actuales.map((objeto) => [objeto.id, objeto]));
  for (const cambio of cambios) {
    const previo = porId.get(cambio.id);
    const gana = !previo || cambio.actualizado > previo.actualizado || (tocado(cambio) && !tocado(previo));
    if (gana) porId.set(cambio.id, cambio);
  }
  return [...porId.values()];
}

function tocado({ editado, borrado }) {
  return Boolean(editado || borrado);
}

function conCandado(accion) {
  const candado = LockService.getScriptLock();
  candado.waitLock(20000);
  try {
    const resultado = accion();
    SpreadsheetApp.flush();
    return resultado;
  } finally {
    candado.releaseLock();
  }
}

function exigir(condicion, detalle) {
  if (!condicion) throw Object.assign(new Error(detalle), { codigo: 'datos' });
}

function validar(tabla, objetos) {
  exigir(TABLAS.has(tabla) && Array.isArray(objetos), tabla);
  const { campos, obligatorios } = TABLAS.get(tabla);
  const permitidos = new Map(Object.entries({ ...COMUNES, ...campos }));
  for (const objeto of objetos) {
    exigir(esObjeto(objeto), tabla);
    for (const nombre of ['id', 'actualizado', ...obligatorios]) exigir(objeto[nombre] !== undefined, `${tabla}.${nombre}`);
    for (const [nombre, valor] of Object.entries(objeto)) {
      exigir(permitidos.has(nombre) && permitidos.get(nombre).vale(valor), `${tabla}.${nombre}`);
      exigir(aCelda(valor).length <= MAXIMO_POR_CELDA, `${tabla}.${nombre}`);
    }
  }
}

function aCelda(valor) {
  if (valor === undefined) return '';
  return typeof valor === 'string' ? valor : JSON.stringify(valor);
}

function leerTabla(libro, tabla) {
  const hoja = libro.getSheetByName(tabla);
  if (!hoja) return [];
  const columnas = new Map(Object.entries(columnasDe(tabla)));
  const [titulos, ...filas] = hoja.getDataRange().getDisplayValues();
  return filas
    .map((fila) => Object.fromEntries(titulos.flatMap((titulo, i) => {
      if (!columnas.has(titulo) || fila[i] === '') return [];
      return [[titulo, columnas.get(titulo).texto ? fila[i] : JSON.parse(fila[i])]];
    })))
    .filter(({ id }) => id);
}

function escribirTabla(libro, tabla, objetos) {
  const titulos = Object.keys(columnasDe(tabla));
  const hoja = libro.getSheetByName(tabla) || libro.insertSheet(tabla);
  escribirTexto(hoja, [titulos, ...objetos.map((objeto) => titulos.map((titulo) => aCelda(objeto[titulo])))]);
}

function escribirTexto(hoja, valores) {
  const alto = valores.length;
  const ancho = valores[0].length;
  if (hoja.getMaxRows() < alto) hoja.insertRowsAfter(hoja.getMaxRows(), alto - hoja.getMaxRows());
  if (hoja.getMaxColumns() < ancho) hoja.insertColumnsAfter(hoja.getMaxColumns(), ancho - hoja.getMaxColumns());
  const literales = valores.map((fila) => fila.map((valor) => (/^['=+-]/.test(valor) ? `'${valor}` : valor)));
  return hoja.getRange(1, 1, alto, ancho).setNumberFormat('@').setValues(literales);
}

function hacerCopia() {
  const libro = SpreadsheetApp.getActive();
  const tablas = conCandado(() => Object.fromEntries([...TABLAS.keys()].map((tabla) => [tabla,
    leerTabla(libro, tabla).filter(({ borrado }) => !borrado).map(({ recibido, ...objeto }) => objeto)])));
  return { app: 'finanzas', version: 1, fecha: horaLocal(new Date().toISOString()).slice(0, 10), tablas, huella: huellaDe(JSON.stringify(tablas)) };
}

function huellaDe(texto) {
  let suma = 2166136261;
  for (let i = 0; i < texto.length; i += 1) suma = Math.imul(suma ^ texto.charCodeAt(i), 16777619);
  return suma >>> 0;
}
