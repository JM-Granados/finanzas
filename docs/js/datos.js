const DIRECCION = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
const CLAVE = /^[0-9a-f]{64}$/;
const ERRORES = {
  clave: 'La clave no es correcta.',
  accion: 'La app y el servidor tienen versiones distintas.',
  peticion: 'El servidor no entendió la petición.',
  interno: 'El servidor tuvo un error.',
};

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
  if (!resultado.ok) throw new Error(ERRORES[resultado.error] ?? 'Error desconocido.');
  return resultado;
}
