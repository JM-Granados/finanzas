import { cargar, guardarLocal, leerConexion, sincronizar } from './datos.js';
import { ahora } from './fechas.js';
import { ajustes } from './pantallas/ajustes.js';
import { cuadre } from './pantallas/cuadre.js';
import { inicio } from './pantallas/inicio.js';
import { editor, movimientos } from './pantallas/movimientos.js';
import { tarjeta } from './pantallas/tarjeta.js';
import { h } from './ui.js';

const FERIADOS = ['01-01', '04-11', '05-01', '07-25', '08-02', '08-15', '08-31', '09-15', '12-01', '12-25'];
const contenido = document.getElementById('contenido');
const estadoRed = document.getElementById('red');
let estado;
let tocado = false;

const PANTALLAS = {
  inicio,
  movimientos,
  tarjeta,
  cuadre,
  ajustes,
  nuevo: (ctx) => editor(ctx, {}),
  editar: (ctx, id) => editor(ctx, { id }),
  pagar: (ctx, destinoId, moneda, total) => editor(ctx, { destinoId, moneda, total: Number(total) }),
};

async function recargar() {
  estado = await cargar();
  estado.config = { feriados: FERIADOS, ...estado.config };
}

function contexto() {
  const momento = () => ahora();
  return {
    estado,
    hoy: momento().slice(0, 10),
    momento,
    pintar,
    sincronizarAhora,
    volver: () => history.back(),
    async guardar(cambios) {
      await guardarLocal(cambios);
      await recargar();
      tocado = false;
      if (!['nuevo', 'editar', 'pagar', 'ajustes'].includes(ruta()[0])) pintar();
      sincronizarAhora();
    },
  };
}

const ruta = () => (location.hash.slice(1) || 'inicio').split('/');

function pintar() {
  const [nombre, ...partes] = ruta();
  tocado = false;
  let nodos;
  try {
    nodos = (PANTALLAS[nombre] ?? inicio)(contexto(), ...partes);
  } catch (error) {
    nodos = [h('h1', null, 'No pude calcular esto'), h('p', { class: 'aviso' }, error.message), h('a', { class: 'boton', href: '#ajustes' }, 'Ir a Ajustes')];
  }
  contenido.replaceChildren(...nodos.flat(Infinity).filter(Boolean));
  document.querySelector('.nuevo').hidden = ['nuevo', 'editar', 'pagar'].includes(nombre);
  for (const enlace of document.querySelectorAll('nav a')) enlace.toggleAttribute('aria-current', enlace.hash === `#${nombre}`);
}

async function sincronizarAhora() {
  if (!leerConexion()) return;
  const resultado = await sincronizar();
  await recargar();
  estadoRed.textContent = resultado.error
    ? `Sin sincronizar: ${resultado.error}`
    : `Actualizado ${new Intl.DateTimeFormat('es-CR', { timeStyle: 'short' }).format(new Date(resultado.actualizado))}`;
  if (!tocado && !['nuevo', 'editar', 'pagar', 'ajustes'].includes(ruta()[0])) pintar();
}

contenido.addEventListener('input', () => { tocado = true; });
addEventListener('hashchange', () => { pintar(); scrollTo(0, 0); });
addEventListener('online', sincronizarAhora);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') sincronizarAhora();
});
navigator.serviceWorker?.register('sw.js');

await recargar();
pintar();
sincronizarAhora();
