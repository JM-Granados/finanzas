import { guardarConexion, leerConexion, llamar, validarConexion } from './datos.js';

const $ = (id) => document.getElementById(id);
const botones = document.querySelectorAll('button');

function mostrarEstado() {
  const conexion = leerConexion();
  const desdeIcono = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  $('estado').replaceChildren(...[
    desdeIcono ? '✓ Abierta desde el ícono' : '○ Abierta en el navegador',
    conexion ? '✓ Conexión guardada en este teléfono' : '○ Sin conexión guardada',
    navigator.onLine ? '✓ Con internet' : '○ Sin internet',
  ].map((texto) => Object.assign(document.createElement('li'), { textContent: texto })));
  $('diez').hidden = !conexion;
}

async function medir(veces, conexion) {
  const tiempos = [];
  botones.forEach((boton) => { boton.disabled = true; });
  try {
    for (let i = 1; i <= veces; i += 1) {
      $('resultado').textContent = `Probando ${i} de ${veces}…`;
      const inicio = performance.now();
      await llamar('ping', {}, conexion);
      tiempos.push(performance.now() - inicio);
    }
    const segundos = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
    $('resultado').textContent = veces === 1
      ? `Funciona. Respondió en ${segundos(tiempos[0])}.`
      : `Funcionó ${veces} de ${veces} veces.\nPromedio: ${segundos(tiempos.reduce((a, b) => a + b) / veces)}\nMás lenta: ${segundos(Math.max(...tiempos))}`;
    return true;
  } catch (error) {
    $('resultado').textContent = `${error.message}\nPruebas correctas: ${tiempos.length} de ${veces}.`;
    return false;
  } finally {
    botones.forEach((boton) => { boton.disabled = false; });
  }
}

$('conexion').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  let conexion;
  try {
    conexion = validarConexion($('direccion').value, $('clave').value);
  } catch (error) {
    $('resultado').textContent = error.message;
    return;
  }
  if (await medir(1, conexion)) {
    guardarConexion(conexion);
    $('conexion').reset();
    mostrarEstado();
  }
});

$('diez').addEventListener('click', () => medir(10, leerConexion()));
addEventListener('online', mostrarEstado);
addEventListener('offline', mostrarEstado);
mostrarEstado();
navigator.serviceWorker?.register('sw.js');
