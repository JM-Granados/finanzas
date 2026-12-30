import { almacenLocal } from './almacen.js';
import { tasaDeFlex } from './movimientos.js';

const DIRECCION = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const CLAVE = /^[0-9a-f]{64}$/;
export const TABLAS = ['cuentas', 'movimientos', 'planes', 'deudas', 'fijos', 'apartados', 'categorias', 'config', 'correos', 'dolar'];
const FERIADOS = ['01-01', '04-11', '05-01', '07-25', '08-02', '08-15', '08-31', '09-15', '12-01', '12-25'];
const ERRORES = {
  clave: 'La clave no es correcta.',
  accion: 'La app y el servidor tienen versiones distintas.',
  peticion: 'El servidor no entendió la petición.',
  interno: 'El servidor tuvo un error.',
  datos: 'El servidor no aceptó un dato',
  aviso: 'El aviso no salió',
};

const DOS_HORAS = 2 * 60 * 60 * 1000;
const CINCO_MINUTOS = 5 * 60 * 1000;

function seApagaron({ avisos, avisosPerdidos, registro, recibido, sincronizado }) {
  if (!avisos) return Boolean(avisosPerdidos);
  if (!registro) return false;
  if (registro.suscripcion !== avisos.datos.suscripcion) return true;
  const salio = Date.parse(registro.ultimo);
  return Date.parse(sincronizado) - salio > DOS_HORAS && salio - Date.parse(recibido ?? 0) > CINCO_MINUTOS;
}

export function validarConexion(direccion, clave) {
  const conexion = { direccion: direccion.trim(), clave: clave.trim() };
  if (!DIRECCION.test(conexion.direccion)) throw new Error('Esa dirección no es válida. Debe terminar en /exec.');
  if (!CLAVE.test(conexion.clave)) throw new Error('Esa clave no es válida. Debe tener 64 caracteres.');
  return conexion;
}

export function leerConexion() {
  return JSON.parse(localStorage.getItem('conexion'));
}

export function guardarConexion(conexion) {
  localStorage.setItem('conexion', JSON.stringify(conexion));
}

export async function llamar(accion, datos = {}, conexion = leerConexion(), red = fetch) {
  let texto;
  try {
    const respuesta = await red(conexion.direccion, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...datos, clave: conexion.clave, accion }),
      signal: AbortSignal.timeout(30000),
    });
    texto = await respuesta.text();
  } catch {
    throw new Error('No se pudo conectar. Revisa tu internet.');
  }
  let resultado;
  try {
    resultado = JSON.parse(texto);
  } catch {
    throw new Error('Google no respondió como se esperaba.');
  }
  if (!resultado.ok) {
    const mensaje = ERRORES[resultado.error] ?? 'Error desconocido.';
    throw new Error(resultado.detalle ? `${mensaje}: ${resultado.detalle}.` : mensaje);
  }
  return resultado;
}

export async function cargar(almacen = almacenLocal) {
  navigator.storage?.persist?.();
  const estado = Object.fromEntries(TABLAS.map((tabla) => [tabla, []]));
  await almacen((filas, meta) => {
    const { sincronizado, correo, avisos } = meta;
    for (const { tabla, objeto } of filas) if (!objeto.borrado) estado[tabla]?.push(objeto);
    estado.pendientes = filas.filter(({ pendiente }) => pendiente).length;
    estado.sincronizado = sincronizado;
    estado.correo = correo;
    estado.avisos = Boolean(avisos);
    estado.avisosApagados = seApagaron(meta);
  });
  return { ...estado, config: estado.config[0] ?? {} };
}

const CLASES = ['debito', 'efectivo', 'credito', 'ahorro'];
const lugar = ({ clase, efectivo }) => CLASES.indexOf(efectivo ? 'efectivo' : clase);
const enOrden = (a, b) => lugar(a) - lugar(b) || (a.moneda ?? '').localeCompare(b.moneda ?? '') || a.nombre.localeCompare(b.nombre, 'es');

export function completar(guardado) {
  const tasaRef = tasaDeFlex(guardado.movimientos) ?? guardado.config.tasaRef;
  return { ...guardado, guardado, cuentas: guardado.cuentas.toSorted(enOrden), dolar: (guardado.dolar ?? []).toSorted((a, b) => a.id.localeCompare(b.id)), config: { feriados: FERIADOS, ...guardado.config, ...(tasaRef && { tasaRef }) } };
}

export async function guardarLocal(cambios, almacen = almacenLocal) {
  const guardados = {};
  await almacen((filas) => {
    const previas = porClave(filas);
    for (const [tabla, objetos] of Object.entries(cambios)) {
      if (!TABLAS.includes(tabla)) throw new Error(`Tabla desconocida: ${tabla}`);
      guardados[tabla] = objetos.map((objeto) => {
        const id = objeto.id ?? crypto.randomUUID();
        const previo = previas.get(`${tabla}/${id}`)?.objeto.actualizado;
        const momento = Math.max(Date.now(), previo ? Date.parse(previo) + 1 : 0);
        return { ...objeto, id, actualizado: new Date(momento).toISOString() };
      });
    }
    return { filas: aFilas(guardados, true) };
  });
  return guardados;
}

let enCurso;

export function sincronizar(opciones) {
  enCurso ??= enviarPendientes(opciones).finally(() => { enCurso = undefined; });
  return enCurso;
}

async function enviarPendientes({ almacen = almacenLocal, enviar = (datos) => llamar('sincronizar', datos) } = {}) {
  try {
    let actualizado;
    let quedan = true;
    let rechazados = [];
    while (quedan) {
      const envio = { cambios: {}, parcial: true };
      await almacen((filas, { revision = 0 }) => {
        envio.desde = revision;
        for (const { tabla, objeto, pendiente } of filas) if (pendiente) (envio.cambios[tabla] ??= []).push(objeto);
      });
      const respuesta = await enviar(envio);
      rechazados = respuesta.rechazados ?? [];
      const malas = new Set(rechazados.map(({ tabla, id }) => `${tabla}/${id}`));
      await almacen((filas, meta) => {
        const finales = recibir(filas, envio, respuesta, malas);
        quedan = [...finales].some(([clave, { pendiente }]) => pendiente && !malas.has(clave));
        actualizado = new Date().toISOString();
        const guardadas = new Set(filas);
        return { filas: [...finales.values()].filter((fila) => !guardadas.has(fila)), meta: { ...meta, revision: respuesta.revision, sincronizado: actualizado, correo: respuesta.correo, registro: respuesta.avisos } };
      });
    }
    return { actualizado, ...(rechazados.length && { rechazado: rechazados[0].detalle }) };
  } catch (error) {
    return { error: error.message };
  }
}

function recibir(filas, envio, respuesta, malas) {
  const finales = porClave(filas);
  if (respuesta.revision < envio.desde) for (const [clave, fila] of finales) finales.set(clave, { ...fila, pendiente: true });
  for (const [clave, { objeto }] of porClave(aFilas(envio.cambios, false))) {
    const fila = finales.get(clave);
    if (fila.objeto.actualizado === objeto.actualizado && !malas.has(clave)) finales.set(clave, { ...fila, pendiente: false });
  }
  for (const [clave, nueva] of porClave(aFilas(respuesta.cambios, false))) {
    const fila = finales.get(clave);
    if (!fila?.pendiente || fila.objeto.actualizado <= nueva.objeto.actualizado) finales.set(clave, nueva);
  }
  return finales;
}

function aFilas(cambios, pendiente) {
  return Object.entries(cambios).flatMap(([tabla, objetos]) => objetos.map((objeto) => ({ tabla, id: objeto.id, objeto, pendiente })));
}

function porClave(filas) {
  return new Map(filas.map((fila) => [`${fila.tabla}/${fila.id}`, fila]));
}
